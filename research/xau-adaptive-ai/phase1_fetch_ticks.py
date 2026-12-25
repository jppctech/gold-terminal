"""Phase 1d: Fetch & featurize REAL MT5 XAUUSD tick-level microstructure (bid/ask/time_msc)
into strictly UTC (EU-DST adjusted) M5 and M1 feature tensors, cached monthly under data/ticks_agg/.
Uses ONLY genuine OTC quote-tick physics (signed mid-price tick delta, arrival burstiness,
1s realized variance, bipower variation / jump fraction, upside/downside semivariance,
skew, intra-bar KER, Kyle-lambda impact, sub-bucket VPIN toxicity, real spread stats).
Note: MetaQuotes-Demo reports last=0, volume=0 (OTC CFD quote stream), and broker clock = Europe/Athens.
"""
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import time
import MetaTrader5 as mt5
import numpy as np

HERE = Path(__file__).resolve().parent
OUT_DIR = HERE / "data" / "ticks_agg"
OUT_DIR.mkdir(parents=True, exist_ok=True)
SYMBOL = "XAUUSD"

# Exact EU DST boundaries (matches Europe/Athens: UTC+2 winter, UTC+3 summer)
def _last_sunday(year: int, month: int) -> int:
    # day of month of last Sunday in given year/month
    if month == 12:
        nxt = datetime(year + 1, 1, 1, tzinfo=timezone.utc)
    else:
        nxt = datetime(year, month + 1, 1, tzinfo=timezone.utc)
    last_day = (nxt - timedelta(days=1))
    offset = (last_day.weekday() + 1) % 7  # Sun=0..Sat=6
    return last_day.day - offset


def broker_to_utc_offset_sec(broker_sec: np.ndarray) -> np.ndarray:
    """Vectorized exact Europe/Athens offset (10800 in EU summer, 7200 in EU winter) for broker wall timestamps."""
    # Precompute yearly DST transition bounds in broker-wall epoch seconds (2024..2027)
    out = np.full(len(broker_sec), 7200, dtype=np.int64)
    for yr in range(2024, 2028):
        # Summer starts last Sun of Mar at 01:00 UTC == 03:00 EET (jumps to 04:00 EEST)
        t_start = int(datetime(yr, 3, _last_sunday(yr, 3), 3, 0, tzinfo=timezone.utc).timestamp())
        # Summer ends last Sun of Oct at 01:00 UTC == 04:00 EEST (falls back to 03:00 EET)
        t_end = int(datetime(yr, 10, _last_sunday(yr, 10), 4, 0, tzinfo=timezone.utc).timestamp())
        out[(broker_sec >= t_start) & (broker_sec < t_end)] = 10800
    return out


M5_COLS = [
    "tk_n", "tk_rate_std", "tk_rate_max1s", "tk_gap_p90_ms",
    "tk_sp_mean", "tk_sp_p90", "tk_sp_max", "tk_sp_std", "tk_sp_chg",
    "tk_delta", "tk_imbal", "tk_bid_up", "tk_ask_dn",
    "tk_rv_1s", "tk_bv_1s", "tk_jump_frac", "tk_rs_up", "tk_rs_dn", "tk_sv_imbal",
    "tk_skew_1s", "tk_ac1", "tk_path", "tk_ker", "tk_lambda", "tk_vpin_imb",
    "tk_mid_open", "tk_mid_close", "tk_mid_hi", "tk_mid_lo",
]
M1_COLS = [
    "tk_n", "tk_sp_mean", "tk_sp_max", "tk_delta", "tk_imbal",
    "tk_rv", "tk_rs_up", "tk_rs_dn", "tk_ker", "tk_vpin_imb", "tk_rate_max1s",
]


def _agg_one_bar(t_ms, bid, ask, mid, sp, sgn, dm, sec_arr, full=True):
    nb = len(mid)
    if nb == 0:
        return None
    m0 = float(mid[0]); m1 = float(mid[-1])
    mh = float(mid.max()); ml = float(mid.min())
    net = m1 - m0
    abs_dm = np.abs(dm)
    path = float(abs_dm.sum())
    ker = abs(net) / path if path > 1e-9 else 0.0

    # Tick-rule signed delta (excluding first tick inside bar if len==1)
    buys = float(np.sum(sgn > 0))
    sells = float(np.sum(sgn < 0))
    delta = buys - sells
    tot_dir = buys + sells
    imbal = delta / tot_dir if tot_dir > 0 else 0.0

    # 1-second quote arrival burstiness
    u_sec, cnt_1s = np.unique(sec_arr, return_counts=True)
    rate_max = float(cnt_1s.max())
    # Realized variance on raw ticks (for M1 compact)
    r_tk = dm / np.maximum(mid[0], 1e-6)
    rv_tk = float(np.sum(r_tk * r_tk))
    rs_up_tk = float(np.sum(r_tk[r_tk > 0] ** 2))
    rs_dn_tk = float(np.sum(r_tk[r_tk < 0] ** 2))

    # 5-bucket VPIN-style order-flow toxicity
    if nb >= 10:
        bs = nb // 5
        vsum = 0.0
        for b in range(5):
            sl = sgn[b * bs : (b + 1) * bs]
            vsum += abs(float(sl.sum()))
        vpin = vsum / (5.0 * bs)
    else:
        vpin = abs(imbal)

    sp_mean = float(sp.mean())
    sp_max = float(sp.max())

    if not full:
        return (
            float(nb), sp_mean, sp_max, delta, imbal,
            rv_tk, rs_up_tk, rs_dn_tk, ker, vpin, rate_max,
        )

    # Full M5 econometrics
    n_sec_span = max(1, int(sec_arr[-1] - sec_arr[0]) + 1)
    # Pad zeros for silent seconds up to 300s
    mean_r = nb / min(300.0, float(n_sec_span))
    z_sec = max(0, min(300, int(n_sec_span)) - len(cnt_1s))
    var_r = (np.sum((cnt_1s - mean_r) ** 2) + z_sec * (mean_r ** 2)) / max(1, len(cnt_1s) + z_sec)
    rate_std = math.sqrt(float(var_r))

    if nb >= 2:
        gaps = np.diff(t_ms)
        gap_p90 = float(np.percentile(gaps, 90))
        dbid = np.diff(bid)
        dask = np.diff(ask)
        bid_up = float(np.sum(dbid > 0))
        ask_dn = float(np.sum(dask < 0))
    else:
        gap_p90 = 0.0; bid_up = 0.0; ask_dn = 0.0

    sp_p90 = float(np.percentile(sp, 90))
    sp_std = float(sp.std())
    sp_chg = float(sp[-1] - sp[0])

    # 1-second last-mid grid for bounce-reduced RV / BV / semivariance / skew
    if len(u_sec) >= 3:
        # indices of last tick per unique second
        last_idx = np.empty(len(u_sec), dtype=np.int64)
        last_idx[:-1] = np.cumsum(cnt_1s[:-1]) - 1
        last_idx[-1] = nb - 1
        m_1s = mid[last_idx]
        r1 = np.diff(np.log(np.maximum(m_1s, 1e-6)))
        rv1 = float(np.sum(r1 * r1))
        if len(r1) >= 2:
            bv1 = float((math.pi / 2.0) * np.sum(np.abs(r1[1:]) * np.abs(r1[:-1])))
        else:
            bv1 = rv1
        jump_f = max(0.0, rv1 - bv1) / rv1 if rv1 > 1e-18 else 0.0
        rs_u = float(np.sum(r1[r1 > 0] ** 2))
        rs_d = float(np.sum(r1[r1 < 0] ** 2))
        sv_i = (rs_u - rs_d) / rv1 if rv1 > 1e-18 else 0.0
        if len(r1) >= 4 and rv1 > 1e-18:
            sd1 = math.sqrt(rv1 / len(r1))
            sk1 = float(np.mean(((r1 - r1.mean()) / sd1) ** 3))
            sk1 = max(-6.0, min(6.0, sk1))
        else:
            sk1 = 0.0
    else:
        rv1 = rv_tk; bv1 = rv_tk; jump_f = 0.0
        rs_u = rs_up_tk; rs_d = rs_dn_tk
        sv_i = (rs_u - rs_d) / rv1 if rv1 > 1e-18 else 0.0
        sk1 = 0.0

    # Tick lag-1 autocorrelation (negative = absorption/bounce, positive = sweep)
    if nb >= 6:
        d0 = dm[1:-1]; d1 = dm[2:]
        s0 = float(d0.std()); s1 = float(d1.std())
        if s0 > 1e-12 and s1 > 1e-12:
            ac1 = float(np.dot(d0 - d0.mean(), d1 - d1.mean()) / (len(d0) * s0 * s1))
        else:
            ac1 = 0.0
    else:
        ac1 = 0.0

    lam = abs(net) / math.sqrt(float(nb))

    return (
        float(nb), rate_std, rate_max, gap_p90,
        sp_mean, sp_p90, sp_max, sp_std, sp_chg,
        delta, imbal, bid_up, ask_dn,
        rv1, bv1, jump_f, rs_u, rs_d, sv_i,
        sk1, ac1, path, ker, lam, vpin,
        m0, m1, mh, ml,
    )


def aggregate_chunk(ticks, last_mid_prev=None, last_sgn_prev=0):
    t_b_sec = ticks["time"].astype(np.int64)
    off = broker_to_utc_offset_sec(t_b_sec)
    t_utc_sec = t_b_sec - off
    t_utc_ms = ticks["time_msc"].astype(np.int64) - off * 1000
    bid = ticks["bid"].astype(np.float64)
    ask = ticks["ask"].astype(np.float64)
    ok = (bid > 0) & (ask > 0) & (ask >= bid)
    if not np.all(ok):
        t_utc_sec = t_utc_sec[ok]; t_utc_ms = t_utc_ms[ok]
        bid = bid[ok]; ask = ask[ok]
    if len(bid) == 0:
        return [], [], [], [], last_mid_prev, last_sgn_prev

    mid = 0.5 * (bid + ask)
    sp = ask - bid
    dm = np.empty(len(mid), dtype=np.float64)
    dm[0] = (mid[0] - last_mid_prev) if (last_mid_prev is not None) else 0.0
    if len(mid) > 1:
        dm[1:] = np.diff(mid)

    # Tick-rule sign propagation (carry forward last nonzero sign)
    sgn = np.zeros(len(mid), dtype=np.int8)
    nz = np.where(dm != 0)[0]
    if len(nz) > 0:
        sgn[nz] = np.where(dm[nz] > 0, 1, -1).astype(np.int8)
        # Forward-fill zeros fast via numpy index propagation
        idx = np.where(sgn != 0, np.arange(len(sgn)), 0)
        np.maximum.accumulate(idx, out=idx)
        sgn = sgn[idx]
        if nz[0] > 0 and last_sgn_prev != 0:
            sgn[: nz[0]] = last_sgn_prev
    elif last_sgn_prev != 0:
        sgn[:] = last_sgn_prev

    # Ensure non-decreasing timestamps for split boundaries
    order = np.argsort(t_utc_ms, kind="mergesort")
    if not np.all(order == np.arange(len(order))):
        t_utc_sec = t_utc_sec[order]; t_utc_ms = t_utc_ms[order]
        bid = bid[order]; ask = ask[order]; mid = mid[order]; sp = sp[order]
        dm = dm[order]; sgn = sgn[order]

    # Group into M5 bars
    slot5 = t_utc_sec // 300
    cuts5 = np.flatnonzero(np.diff(slot5)) + 1
    starts5 = np.concatenate(([0], cuts5))
    ends5 = np.concatenate((cuts5, [len(slot5)]))
    t5_list = []; r5_list = []
    for a, b in zip(starts5, ends5):
        row = _agg_one_bar(t_utc_ms[a:b], bid[a:b], ask[a:b], mid[a:b], sp[a:b], sgn[a:b], dm[a:b], t_utc_sec[a:b], full=True)
        if row is not None:
            t5_list.append(int(slot5[a] * 300))
            r5_list.append(row)

    # Group into M1 bars
    slot1 = t_utc_sec // 60
    cuts1 = np.flatnonzero(np.diff(slot1)) + 1
    starts1 = np.concatenate(([0], cuts1))
    ends1 = np.concatenate((cuts1, [len(slot1)]))
    t1_list = []; r1_list = []
    for a, b in zip(starts1, ends1):
        row = _agg_one_bar(t_utc_ms[a:b], bid[a:b], ask[a:b], mid[a:b], sp[a:b], sgn[a:b], dm[a:b], t_utc_sec[a:b], full=False)
        if row is not None:
            t1_list.append(int(slot1[a] * 60))
            r1_list.append(row)

    return t5_list, r5_list, t1_list, r1_list, float(mid[-1]), int(sgn[-1])


def fetch_month(yr: int, mo: int):
    tag = f"{yr:04d}_{mo:02d}"
    p5 = OUT_DIR / f"{tag}_m5.npz"
    p1 = OUT_DIR / f"{tag}_m1.npz"
    if p5.exists() and p1.exists():
        z5 = np.load(p5)
        print(f"  [skip cached] {tag}: m5={len(z5['time_open']):,}", flush=True)
        return

    # Fetch day-by-day in broker-wall time (add 4h buffer at end of month for DST edge? No, iterate exact UTC days -> query broker +2/+3h)
    start_utc = datetime(yr, mo, 1, 0, 0, tzinfo=timezone.utc)
    if mo == 12:
        end_utc = datetime(yr + 1, 1, 1, 0, 0, tzinfo=timezone.utc)
    else:
        end_utc = datetime(yr, mo + 1, 1, 0, 0, tzinfo=timezone.utc)
    now_utc = datetime(2026, 12, 19, 0, 0, tzinfo=timezone.utc)
    if end_utc > now_utc:
        end_utc = now_utc

    t5_all = []; r5_all = []; t1_all = []; r1_all = []
    n_ticks = 0; last_mid = None; last_sgn = 0
    cur = start_utc
    t_wall0 = time.time()
    while cur < end_utc:
        nxt = min(cur + timedelta(days=1), end_utc)
        # Convert UTC query window to broker-wall naive-as-UTC timestamps for MT5
        off0 = 10800 if (datetime(cur.year, 3, _last_sunday(cur.year, 3), 1, 0, tzinfo=timezone.utc) <= cur < datetime(cur.year, 10, _last_sunday(cur.year, 10), 1, 0, tzinfo=timezone.utc)) else 7200
        off1 = 10800 if (datetime(nxt.year, 3, _last_sunday(nxt.year, 3), 1, 0, tzinfo=timezone.utc) <= nxt < datetime(nxt.year, 10, _last_sunday(nxt.year, 10), 1, 0, tzinfo=timezone.utc)) else 7200
        q0 = cur + timedelta(seconds=off0)
        q1 = nxt + timedelta(seconds=off1)
        ticks = mt5.copy_ticks_range(SYMBOL, q0, q1, mt5.COPY_TICKS_ALL)
        if ticks is not None and len(ticks) > 0:
            n_ticks += len(ticks)
            t5, r5, t1, r1, last_mid, last_sgn = aggregate_chunk(ticks, last_mid, last_sgn)
            t5_all.extend(t5); r5_all.extend(r5)
            t1_all.extend(t1); r1_all.extend(r1)
        cur = nxt

    if len(t5_all) == 0:
        print(f"  {tag}: 0 ticks ({time.time()-t_wall0:.1f}s)", flush=True)
        return

    # Deduplicate any boundary bar (sum/keep latest — shouldn't overlap across exact UTC day cuts, merge by max count)
    def pack(t_list, r_list, cols, path):
        ta = np.array(t_list, dtype=np.int64)
        ra = np.array(r_list, dtype=np.float32)
        order = np.argsort(ta, kind="mergesort")
        ta = ta[order]; ra = ra[order]
        # Keep bar with higher tk_n if duplicate slot
        keep = np.ones(len(ta), dtype=bool)
        for k in range(1, len(ta)):
            if ta[k] == ta[k - 1]:
                if ra[k, 0] >= ra[k - 1, 0]:
                    keep[k - 1] = False
                else:
                    keep[k] = False
        np.savez_compressed(path, time_open=ta[keep], X=ra[keep], cols=np.array(cols))

    pack(t5_all, r5_all, M5_COLS, p5)
    pack(t1_all, r1_all, M1_COLS, p1)
    print(f"  {tag}: ticks={n_ticks:>9,} | m5={len(t5_all):>5,} | m1={len(t1_all):>6,} | {time.time()-t_wall0:4.1f}s", flush=True)


def merge_all():
    f5 = sorted(OUT_DIR.glob("????_??_m5.npz"))
    f1 = sorted(OUT_DIR.glob("????_??_m1.npz"))
    t5 = np.concatenate([np.load(p)["time_open"] for p in f5])
    x5 = np.concatenate([np.load(p)["X"] for p in f5])
    o5 = np.argsort(t5, kind="mergesort")
    t5 = t5[o5]; x5 = x5[o5]
    _, u5 = np.unique(t5, return_index=True)
    t5 = t5[u5]; x5 = x5[u5]
    np.savez_compressed(OUT_DIR.parent / "xau_tick_m5.npz", time_open=t5, time_close=t5 + 300, X=x5, cols=np.array(M5_COLS))

    t1 = np.concatenate([np.load(p)["time_open"] for p in f1])
    x1 = np.concatenate([np.load(p)["X"] for p in f1])
    o1 = np.argsort(t1, kind="mergesort")
    t1 = t1[o1]; x1 = x1[o1]
    _, u1 = np.unique(t1, return_index=True)
    t1 = t1[u1]; x1 = x1[u1]
    np.savez_compressed(OUT_DIR.parent / "xau_tick_m1.npz", time_open=t1, time_close=t1 + 60, X=x1, cols=np.array(M1_COLS))

    meta = {
        "m5_rows": int(len(t5)),
        "m1_rows": int(len(t1)),
        "m5_cols": M5_COLS,
        "m1_cols": M1_COLS,
        "start_utc": str(datetime.fromtimestamp(int(t5[0]), timezone.utc)),
        "end_utc": str(datetime.fromtimestamp(int(t5[-1]), timezone.utc)),
        "total_ticks": int(x5[:, 0].sum()),
    }
    with open(OUT_DIR.parent / "xau_tick_meta.json", "w") as f:
        json.dump(meta, f, indent=2)
    print(f"MERGED: {meta}", flush=True)


def main():
    if not mt5.initialize():
        raise RuntimeError(f"MT5 init failed: {mt5.last_error()}")
    try:
        months = []
        for yr, mo in [(2025, m) for m in range(5, 13)] + [(2026, m) for m in range(1, 13)]:
            months.append((yr, mo))
        print(f"Fetching & featurizing {len(months)} months of {SYMBOL} real MT5 ticks...", flush=True)
        for yr, mo in months:
            fetch_month(yr, mo)
        merge_all()
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
