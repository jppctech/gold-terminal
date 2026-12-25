"""Build 3-Year (2024-2026) 10-Engine High-RR Master Bundle & Forensic Autopsy.

Strict Zero-Lookahead Guarantee:
  - Every M5, M15, H1, H4, D1 bar is only visible AFTER its close timestamp (`t_end <= confirmedAt`).
  - Every indicator (EMA, ATR, ADX, BB/KC squeeze, VWAP, Asian H/L, London H/L, PDH/PDL, FVG)
    is strictly causal.
  - Saves compact float32 bundle (< 11 MB) to `data/high_rr_3yr_bundle.npz` for fast Google Colab
    T4 GPU sweeps of 50,000+ strategy/entry/exit/filter modifications across ALL 3 years.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np

SWARM_DIR = Path(__file__).resolve().parent
DATA_DIR = SWARM_DIR / "data"
RESULTS_DIR = SWARM_DIR / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)

RAW_M1_NPZ = DATA_DIR / "xauusd_1m_2024_2026.npz"
OUT_BUNDLE = DATA_DIR / "high_rr_3yr_bundle.npz"
OUT_FORENSIC = RESULTS_DIR / "high_rr_forensic_autopsy.json"

ENGINES = [
    "PB_EMA20",            # 0: Existing M5 EMA20 Pullback
    "VolExp_TV",           # 1: Existing M5 Volume Impulse
    "LonPD_BO",            # 2: Existing M5 London/PDHL Breakout
    "M1_Sweep",            # 3: Existing M1 20-bar Sweep
    "Liq_Sweep_M5",        # 4: Existing M5 20-bar Sweep
    "Asian_Judas_Sweep",   # 5: NEW - London/NY sweep of Asian H/L + reclaim
    "ORB_Retest",          # 6: NEW - London/NY Opening Range Breakout + pullback
    "VCP_Squeeze_BO",      # 7: NEW - M5 Bollinger-inside-Keltner Squeeze Breakout
    "PDHL_Failed_Auction", # 8: NEW - Prior Day High/Low Turtle Soup / Failed Breakout
    "M15_FVG_Retest",      # 9: NEW - M15 Displacement Fair Value Gap Retest
]

MINUTE = 60
FIVE = 300
FIFTEEN = 900
HOUR = 3600
FOUR_H = 14400
DAY = 86400


def resample_ohlcv(t: np.ndarray, o: np.ndarray, h: np.ndarray, l: np.ndarray, c: np.ndarray, v: np.ndarray, bucket_sec: int):
    buckets = (t // bucket_sec) * bucket_sec
    change = np.empty(len(buckets), dtype=bool)
    change[0] = True
    change[1:] = buckets[1:] != buckets[:-1]
    starts = np.flatnonzero(change)
    ends = np.empty_like(starts)
    ends[:-1] = starts[1:] - 1
    ends[-1] = len(buckets) - 1

    rt = buckets[starts]
    ro = o[starts]
    rc = c[ends]
    rh = np.maximum.reduceat(h, starts)
    rl = np.minimum.reduceat(l, starts)
    rv = np.add.reduceat(v, starts)
    return rt, ro, rh, rl, rc, rv


def ema(arr: np.ndarray, span: int) -> np.ndarray:
    alpha = 2.0 / (span + 1.0)
    out = np.empty_like(arr, dtype=np.float64)
    out[0] = arr[0]
    for i in range(1, len(arr)):
        out[i] = alpha * arr[i] + (1.0 - alpha) * out[i - 1]
    return out


def atr_wilder(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int) -> np.ndarray:
    pc = np.empty_like(c)
    pc[0] = c[0]
    pc[1:] = c[:-1]
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))
    out = np.full_like(c, np.nan, dtype=np.float64)
    if len(c) <= n:
        return out
    val = float(np.mean(tr[:n]))
    out[n - 1] = val
    for i in range(n, len(c)):
        val = (val * (n - 1) + tr[i]) / n
        out[i] = val
    return out


def adx_wilder(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 14) -> np.ndarray:
    N = len(c)
    out = np.full(N, np.nan, dtype=np.float64)
    if N < n * 2 + 2:
        return out
    up = np.zeros(N)
    dn = np.zeros(N)
    up[1:] = h[1:] - h[:-1]
    dn[1:] = l[:-1] - l[1:]
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    pc = np.empty_like(c)
    pc[0] = c[0]
    pc[1:] = c[:-1]
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))

    sm_tr = np.sum(tr[1:n + 1])
    sm_p = np.sum(plus_dm[1:n + 1])
    sm_m = np.sum(minus_dm[1:n + 1])
    dx = np.zeros(N)
    for i in range(n + 1, N):
        sm_tr = sm_tr - sm_tr / n + tr[i]
        sm_p = sm_p - sm_p / n + plus_dm[i]
        sm_m = sm_m - sm_m / n + minus_dm[i]
        pdi = 100.0 * sm_p / sm_tr if sm_tr > 1e-9 else 0.0
        mdi = 100.0 * sm_m / sm_tr if sm_tr > 1e-9 else 0.0
        denom = pdi + mdi
        dx[i] = 100.0 * abs(pdi - mdi) / denom if denom > 1e-9 else 0.0
    val = float(np.mean(dx[n + 1:2 * n + 1]))
    out[2 * n] = val
    for i in range(2 * n + 1, N):
        val = (val * (n - 1) + dx[i]) / n
        out[i] = val
    return out


def rolling_mean_std(arr: np.ndarray, w: int):
    cs = np.concatenate(([0.0], np.cumsum(arr, dtype=np.float64)))
    cs2 = np.concatenate(([0.0], np.cumsum(arr * arr, dtype=np.float64)))
    mean = np.full(len(arr), np.nan, dtype=np.float64)
    std = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) >= w:
        m = (cs[w:] - cs[:-w]) / w
        v = np.maximum(0.0, (cs2[w:] - cs2[:-w]) / w - m * m)
        mean[w - 1:] = m
        std[w - 1:] = np.sqrt(v)
    return mean, std


def prev_window_extreme(arr: np.ndarray, w: int, is_max: bool) -> np.ndarray:
    """Strictly causal extreme over [i-w, i-1]."""
    from numpy.lib.stride_tricks import sliding_window_view
    N = len(arr)
    out = np.full(N, np.nan, dtype=np.float64)
    if N <= w:
        return out
    views = sliding_window_view(arr[:-1], w)
    out[w:] = views.max(axis=1) if is_max else views.min(axis=1)
    return out


def causal_lookup(htf_end_times: np.ndarray, values: np.ndarray, query_times: np.ndarray, default=np.nan):
    idx = np.searchsorted(htf_end_times, query_times, side="right") - 1
    out = np.full(len(query_times), default, dtype=values.dtype if not np.isnan(default) else np.float64)
    valid = idx >= 0
    out[valid] = values[idx[valid]]
    return out


def build_master_bundle():
    t0 = time.time()
    raw = np.load(RAW_M1_NPZ)
    m1_t = raw["time"].astype(np.int64)
    m1_o = raw["open"].astype(np.float64)
    m1_h = raw["high"].astype(np.float64)
    m1_l = raw["low"].astype(np.float64)
    m1_c = raw["close"].astype(np.float64)
    m1_v = np.maximum(1.0, raw["tick_volume"].astype(np.float64))
    m1_sp = np.maximum(0.15, raw["spread_pts"].astype(np.float64) * 0.01)
    N1 = len(m1_t)
    print(f"Loaded {N1:,} M1 bars ({time.time() - t0:.2f}s)")

    # Resample strictly causally to M5, M15, H1, H4, D1
    m5_t, m5_o, m5_h, m5_l, m5_c, m5_v = resample_ohlcv(m1_t, m1_o, m1_h, m1_l, m1_c, m1_v, FIVE)
    m15_t, m15_o, m15_h, m15_l, m15_c, m15_v = resample_ohlcv(m1_t, m1_o, m1_h, m1_l, m1_c, m1_v, FIFTEEN)
    h1_t, h1_o, h1_h, h1_l, h1_c, _ = resample_ohlcv(m1_t, m1_o, m1_h, m1_l, m1_c, m1_v, HOUR)
    h4_t, h4_o, h4_h, h4_l, h4_c, _ = resample_ohlcv(m1_t, m1_o, m1_h, m1_l, m1_c, m1_v, FOUR_H)
    d1_t, d1_o, d1_h, d1_l, d1_c, _ = resample_ohlcv(m1_t, m1_o, m1_h, m1_l, m1_c, m1_v, DAY)

    # HTF Causal Indicators (indexed by bar END time)
    h1_end = h1_t + HOUR
    h1_dir = np.where(ema(h1_c, 20) > ema(h1_c, 50), 1, -1).astype(np.int8)
    h1_adx = adx_wilder(h1_h, h1_l, h1_c, 14)

    h4_end = h4_t + FOUR_H
    h4_dir = np.where(ema(h4_c, 10) > ema(h4_c, 30), 1, -1).astype(np.int8)

    d1_end = d1_t + DAY
    d1_dir = np.where(ema(d1_c, 10) > ema(d1_c, 30), 1, -1).astype(np.int8)
    d1_ret = np.zeros(len(d1_c))
    d1_ret[1:] = (d1_c[1:] - d1_c[:-1]) / np.maximum(d1_c[:-1], 1e-6)
    d1_mu20, d1_sd20 = rolling_mean_std(d1_ret, 20)
    d1_dz20 = np.where(np.isfinite(d1_sd20) & (d1_sd20 > 1e-9), d1_mu20 / d1_sd20, 0.0)
    d1_rng = d1_h - d1_l
    d1_rng20, _ = rolling_mean_std(d1_rng, 20)
    d1_rng_ratio = np.where(np.isfinite(d1_rng20) & (d1_rng20 > 1e-6), d1_rng / d1_rng20, 1.0)

    # M5 Indicators
    N5 = len(m5_t)
    m5_end = m5_t + FIVE
    m5_ema8 = ema(m5_c, 8)
    m5_ema20 = ema(m5_c, 20)
    m5_atr14 = atr_wilder(m5_h, m5_l, m5_c, 14)
    m5_atr288 = atr_wilder(m5_h, m5_l, m5_c, 288)
    m5_atrr = np.where(np.isfinite(m5_atr14) & np.isfinite(m5_atr288) & (m5_atr288 > 1e-6), m5_atr14 / m5_atr288, np.nan)
    m5_tv_sma, m5_tv_std = rolling_mean_std(m5_v, 48)
    m5_p20_h = prev_window_extreme(m5_h, 20, True)
    m5_p20_l = prev_window_extreme(m5_l, 20, False)
    m5_p6_h = prev_window_extreme(m5_h, 6, True)
    m5_p6_l = prev_window_extreme(m5_l, 6, False)

    # Bollinger & Keltner Squeeze on M5 (20-bar)
    m5_bb_mid, m5_bb_std = rolling_mean_std(m5_c, 20)
    m5_bb_w = (4.0 * m5_bb_std) / np.maximum(m5_bb_mid, 1e-6)
    m5_bb_w_med, _ = rolling_mean_std(np.nan_to_num(m5_bb_w, nan=0.002), 288)
    m5_bb_pct = np.where(m5_bb_w_med > 1e-9, m5_bb_w / m5_bb_w_med, 1.0)
    m5_in_squeeze = (2.0 * m5_bb_std) < (1.5 * np.nan_to_num(m5_atr14, nan=999.0))
    # Count consecutive squeeze bars ending at i-1
    sq_run = np.zeros(N5, dtype=np.int16)
    for i in range(1, N5):
        sq_run[i] = sq_run[i - 1] + 1 if m5_in_squeeze[i - 1] else 0

    # Intraday causal state on M5: dayOpen, VWAP, Asian H/L (00-06 UTC), London H/L (07-11 UTC),
    # London ORB (07:00-07:30 UTC), NY ORB (12:30-13:00 UTC & 13:30-14:00 UTC)
    m5_day = m5_t // DAY
    m5_hr = ((m5_t % DAY) // HOUR).astype(np.int8)
    m5_min = ((m5_t % HOUR) // MINUTE).astype(np.int8)
    m5_dow = (((m5_t // DAY) + 4) % 7).astype(np.int8)  # 0=Sun..5=Fri

    m5_dopen = np.empty(N5)
    m5_vwap = np.empty(N5)
    m5_asia_h = np.full(N5, np.nan)
    m5_asia_l = np.full(N5, np.nan)
    m5_lon_h = np.full(N5, np.nan)
    m5_lon_l = np.full(N5, np.nan)
    m5_orb_h = np.full(N5, np.nan)
    m5_orb_l = np.full(N5, np.nan)

    cur_day = -1
    d_open = np.nan
    pv_sum = 0.0
    v_sum = 0.0
    ah, al = -np.inf, np.inf
    lh, ll = -np.inf, np.inf
    lorb_h, lorb_l = -np.inf, np.inf
    norb_h, norb_l = -np.inf, np.inf
    for i in range(N5):
        d = m5_day[i]
        if d != cur_day:
            cur_day = d
            d_open = m5_o[i]
            pv_sum = 0.0
            v_sum = 0.0
            ah, al = -np.inf, np.inf
            lh, ll = -np.inf, np.inf
            lorb_h, lorb_l = -np.inf, np.inf
            norb_h, norb_l = -np.inf, np.inf
        tp = (m5_h[i] + m5_l[i] + m5_c[i]) / 3.0
        pv_sum += tp * m5_v[i]
        v_sum += m5_v[i]
        m5_dopen[i] = d_open
        m5_vwap[i] = pv_sum / v_sum

        hr = m5_hr[i]
        mn = m5_min[i]
        if hr < 7:
            ah = max(ah, m5_h[i])
            al = min(al, m5_l[i])
        if 7 <= hr < 12:
            lh = max(lh, m5_h[i])
            ll = min(ll, m5_l[i])
        if hr == 7 and mn < 30:
            lorb_h = max(lorb_h, m5_h[i])
            lorb_l = min(lorb_l, m5_l[i])
        if (hr == 12 and mn >= 30) or (hr == 13 and mn < 0):
            norb_h = max(norb_h, m5_h[i])
            norb_l = min(norb_l, m5_l[i])
        if hr == 13 and mn < 30 and not np.isfinite(norb_h):
            norb_h = max(norb_h, m5_h[i])
            norb_l = min(norb_l, m5_l[i])

        if hr >= 7 and np.isfinite(ah):
            m5_asia_h[i] = ah
            m5_asia_l[i] = al
        if hr >= 12 and np.isfinite(lh):
            m5_lon_h[i] = lh
            m5_lon_l[i] = ll
        if 7 <= hr < 12 and not (hr == 7 and mn < 30) and np.isfinite(lorb_h):
            m5_orb_h[i] = lorb_h
            m5_orb_l[i] = lorb_l
        elif hr >= 13 and np.isfinite(norb_h):
            m5_orb_h[i] = norb_h
            m5_orb_l[i] = norb_l

    # Lookup HTF state at every M5 close
    m5_h1 = causal_lookup(h1_end, h1_dir, m5_end, default=0)
    m5_h1_adx = causal_lookup(h1_end, h1_adx, m5_end, default=np.nan)
    m5_h4 = causal_lookup(h4_end, h4_dir, m5_end, default=0)
    m5_d1 = causal_lookup(d1_end, d1_dir, m5_end, default=0)
    m5_dz = causal_lookup(d1_end, d1_dz20, m5_end, default=0.0)
    m5_pdh = causal_lookup(d1_end, d1_h, m5_end, default=np.nan)
    m5_pdl = causal_lookup(d1_end, d1_l, m5_end, default=np.nan)
    m5_prng = causal_lookup(d1_end, d1_rng_ratio, m5_end, default=1.0)

    # M15 Fair Value Gaps (strictly causal: FVG formed by M15 bars [k-2, k-1, k] known at m15_t[k]+900)
    N15 = len(m15_t)
    m15_atr14 = atr_wilder(m15_h, m15_l, m15_c, 14)
    m15_fvg_bull_hi = np.full(N15, np.nan)
    m15_fvg_bull_lo = np.full(N15, np.nan)
    m15_fvg_bear_hi = np.full(N15, np.nan)
    m15_fvg_bear_lo = np.full(N15, np.nan)
    last_bh, last_bl, last_bt = np.nan, np.nan, -1
    last_sh, last_sl, last_st = np.nan, np.nan, -1
    for k in range(2, N15):
        a15 = m15_atr14[k]
        if np.isfinite(a15) and a15 > 0.5:
            # Bullish FVG: low[k] > high[k-2] and displacement body[k-1] >= 0.8*ATR15
            if m15_l[k] > m15_h[k - 2] + 0.15 * a15 and (m15_c[k - 1] - m15_o[k - 1]) >= 0.7 * a15:
                last_bh, last_bl, last_bt = m15_l[k], m15_h[k - 2], m15_t[k] + FIFTEEN
            # Bearish FVG: high[k] < low[k-2]
            if m15_h[k] < m15_l[k - 2] - 0.15 * a15 and (m15_o[k - 1] - m15_c[k - 1]) >= 0.7 * a15:
                last_sh, last_sl, last_st = m15_l[k - 2], m15_h[k], m15_t[k] + FIFTEEN
        # Expire FVG after 8 hours
        if last_bt > 0 and (m15_t[k] + FIFTEEN - last_bt) <= 8 * HOUR:
            m15_fvg_bull_hi[k], m15_fvg_bull_lo[k] = last_bh, last_bl
        if last_st > 0 and (m15_t[k] + FIFTEEN - last_st) <= 8 * HOUR:
            m15_fvg_bear_hi[k], m15_fvg_bear_lo[k] = last_sh, last_sl

    m15_end = m15_t + FIFTEEN
    m5_fvg_bh = causal_lookup(m15_end, m15_fvg_bull_hi, m5_end, default=np.nan)
    m5_fvg_bl = causal_lookup(m15_end, m15_fvg_bull_lo, m5_end, default=np.nan)
    m5_fvg_sh = causal_lookup(m15_end, m15_fvg_bear_hi, m5_end, default=np.nan)
    m5_fvg_sl = causal_lookup(m15_end, m15_fvg_bear_lo, m5_end, default=np.nan)

    # Collect signals from all 9 M5-clocked engines + Engine 3 (M1_Sweep)
    raw_sigs = []  # list of tuples: (confirmedAt, side, eng_id, sl_atr, sl_struct, ref_m5_idx, ref_rng, ref_body)

    def add_m5_sig(i, side, eng_id, sl_struct_raw):
        atr14 = m5_atr14[i]
        sl_atr = float(np.clip(2.0 * atr14, 2.5, 10.5))
        sl_st = float(np.clip(sl_struct_raw, 2.0, 12.0)) if np.isfinite(sl_struct_raw) else sl_atr
        rng = m5_h[i] - m5_l[i]
        body = abs(m5_c[i] - m5_o[i]) / max(rng, 1e-6)
        raw_sigs.append((int(m5_end[i]), int(side), int(eng_id), sl_atr, sl_st, int(i), float(rng / max(atr14, 1e-6)), float(body)))

    for i in range(25, N5):
        hr = int(m5_hr[i])
        if hr < 0 or hr >= 19:
            continue
        atr14 = m5_atr14[i]
        atrr = m5_atrr[i]
        if not np.isfinite(atr14) or not np.isfinite(atrr):
            continue
        h1 = int(m5_h1[i])
        h4 = int(m5_h4[i])
        dz = float(m5_dz[i])
        gate_l = (not (dz < -0.08)) or (h4 == 1)
        gate_s = (not (dz > 0.08)) or (h4 == -1)

        c = m5_c[i]
        o = m5_o[i]
        h = m5_h[i]
        l = m5_l[i]
        pc = m5_c[i - 1]
        po = m5_o[i - 1]
        e8 = m5_ema8[i]
        e20 = m5_ema20[i]
        vw = m5_vwap[i]
        dop = m5_dopen[i]
        pdh = m5_pdh[i]
        pdl = m5_pdl[i]
        lh = m5_lon_h[i]
        ll = m5_lon_l[i]
        ah = m5_asia_h[i]
        al = m5_asia_l[i]

        # Structural SL distances
        st_l = (c - min(l, m5_p6_l[i])) + 0.25 * atr14
        st_s = (max(h, m5_p6_h[i]) - c) + 0.25 * atr14

        # --- Engine 0: PB_EMA20 ---
        if h1 != 0 and atrr >= 1.05:
            if h1 == 1 and gate_l and c > vw and c > dop and e8 > e20 and l <= e20 + 0.20 * atr14 and c > o and c > e8:
                add_m5_sig(i, 1, 0, c - l + 0.35 * atr14)
            elif h1 == -1 and gate_s and c < vw and c < dop and e8 < e20 and h >= e20 - 0.20 * atr14 and c < o and c < e8:
                add_m5_sig(i, -1, 0, h - c + 0.35 * atr14)

        # --- Engine 1: VolExp_TV ---
        tv_m = m5_tv_sma[i]
        tv_s = m5_tv_std[i]
        if h1 != 0 and atrr >= 1.10 and np.isfinite(tv_m) and np.isfinite(tv_s) and tv_s > 1e-6:
            z_tv = (m5_v[i] - tv_m) / tv_s
            rng = h - l
            if z_tv >= 1.5 and rng >= 1.2 * atr14 and abs(c - o) >= 0.55 * rng:
                if h1 == 1 and gate_l and c > o and c > vw:
                    add_m5_sig(i, 1, 1, c - l + 0.30 * atr14)
                elif h1 == -1 and gate_s and c < o and c < vw:
                    add_m5_sig(i, -1, 1, h - c + 0.30 * atr14)

        # --- Engine 2: LonPD_BO ---
        if h1 != 0 and 12 <= hr < 17 and np.isfinite(lh) and np.isfinite(pdh):
            ref_h = max(lh, pdh)
            ref_l = min(ll, pdl)
            if h1 == 1 and gate_l and c > ref_h and pc <= ref_h:
                add_m5_sig(i, 1, 2, st_l)
            elif h1 == -1 and gate_s and c < ref_l and pc >= ref_l:
                add_m5_sig(i, -1, 2, st_s)

        # --- Engine 4: Liq_Sweep_M5 ---
        p20h = m5_p20_h[i]
        p20l = m5_p20_l[i]
        if h1 != 0 and np.isfinite(p20h):
            if h1 == 1 and gate_l and l < p20l and c > p20l and c > o and c > vw:
                add_m5_sig(i, 1, 4, c - l + 0.30 * atr14)
            elif h1 == -1 and gate_s and h > p20h and c < p20h and c < o and c < vw:
                add_m5_sig(i, -1, 4, h - c + 0.30 * atr14)

        # --- Engine 5 (NEW): Asian_Judas_Sweep (London/NY sweep of Asian H/L + reclaim back inside!) ---
        if 7 <= hr < 16 and np.isfinite(ah) and (ah - al) >= 3.0:
            # Sweep Asian Low then close back above Asian Low (Bullish Judas)
            if l < al - 0.15 * atr14 and c > al and c > o and (c - o) >= 0.35 * (h - l):
                add_m5_sig(i, 1, 5, c - l + 0.35 * atr14)
            # Sweep Asian High then close back below Asian High (Bearish Judas)
            elif h > ah + 0.15 * atr14 and c < ah and c < o and (o - c) >= 0.35 * (h - l):
                add_m5_sig(i, -1, 5, h - c + 0.35 * atr14)

        # --- Engine 6 (NEW): ORB_Retest (London 07:30+ / NY 13:00+ Opening Range Breakout) ---
        oh = m5_orb_h[i]
        ol = m5_orb_l[i]
        if np.isfinite(oh) and (oh - ol) >= 2.0 and (oh - ol) <= 4.5 * atr14:
            # Fresh breakout or pullback retest of ORB boundary
            if c > oh and (pc <= oh or (l <= oh + 0.25 * atr14 and c > o and c > e8)):
                add_m5_sig(i, 1, 6, min(c - l, c - oh + atr14) + 0.35 * atr14)
            elif c < ol and (pc >= ol or (h >= ol - 0.25 * atr14 and c < o and c < e8)):
                add_m5_sig(i, -1, 6, min(h - c, ol - c + atr14) + 0.35 * atr14)

        # --- Engine 7 (NEW): VCP_Squeeze_BO (Bollinger-inside-Keltner Volatility Compression Release) ---
        if sq_run[i] >= 4 and not m5_in_squeeze[i]:
            rng = h - l
            if rng >= 1.0 * atr14 and abs(c - o) >= 0.50 * rng:
                if c > o and c > m5_p6_h[i] and c > vw:
                    add_m5_sig(i, 1, 7, c - m5_p6_l[i] + 0.25 * atr14)
                elif c < o and c < m5_p6_l[i] and c < vw:
                    add_m5_sig(i, -1, 7, m5_p6_h[i] - c + 0.25 * atr14)

        # --- Engine 8 (NEW): PDHL_Failed_Auction (Turtle Soup / Failed Breakout of PDH/PDL) ---
        if np.isfinite(pdh) and np.isfinite(pdl):
            if l < pdl - 0.20 * atr14 and c > pdl and c > o and (c - o) >= 0.40 * (h - l):
                add_m5_sig(i, 1, 8, c - l + 0.35 * atr14)
            elif h > pdh + 0.20 * atr14 and c < pdh and c < o and (o - c) >= 0.40 * (h - l):
                add_m5_sig(i, -1, 8, h - c + 0.35 * atr14)

        # --- Engine 9 (NEW): M15_FVG_Retest (Price dips into M15 FVG & closes out with momentum) ---
        fbh, fbl = m5_fvg_bh[i], m5_fvg_bl[i]
        fsh, fsl = m5_fvg_sh[i], m5_fvg_sl[i]
        if np.isfinite(fbh) and l <= fbh and l >= fbl - 0.25 * atr14 and c > fbh and c > o:
            add_m5_sig(i, 1, 9, c - min(l, fbl) + 0.30 * atr14)
        if np.isfinite(fsh) and h >= fsl and h <= fsh + 0.25 * atr14 and c < fsl and c < o:
            add_m5_sig(i, -1, 9, max(h, fsh) - c + 0.30 * atr14)

    # --- Engine 3: M1_Sweep (vectorized scan on M1) ---
    m1_end = m1_t + MINUTE
    m1_p20_h = prev_window_extreme(m1_h, 20, True)
    m1_p20_l = prev_window_extreme(m1_l, 20, False)
    m1_hr = ((m1_t % DAY) // HOUR).astype(np.int8)
    # Map each M1 bar to latest closed M5 index (strictly causal)
    m1_to_m5 = np.searchsorted(m5_end, m1_end, side="right") - 1
    valid_m1 = (m1_to_m5 >= 25) & (m1_hr >= 0) & (m1_hr < 19) & np.isfinite(m1_p20_h)
    idx_m1_cand = np.flatnonzero(
        valid_m1 & (
            ((m1_l < m1_p20_l) & (m1_c > m1_p20_l) & (m1_c > m1_o)) |
            ((m1_h > m1_p20_h) & (m1_c < m1_p20_h) & (m1_c < m1_o))
        )
    )
    for k in idx_m1_cand:
        j = int(m1_to_m5[k])
        atr14 = m5_atr14[j]
        if not np.isfinite(atr14):
            continue
        h1 = int(m5_h1[j])
        h4 = int(m5_h4[j])
        if h1 == 0:
            continue
        dz = float(m5_dz[j])
        vw = m5_vwap[j]
        if h1 == 1 and (not (dz < -0.08) or h4 == 1) and m1_l[k] < m1_p20_l[k] and m1_c[k] > m1_p20_l[k] and m1_c[k] > m1_o[k] and m1_c[k] > vw:
            sl_atr = float(np.clip(2.0 * atr14, 2.5, 10.5))
            sl_st = float(np.clip((m1_c[k] - m1_l[k]) + 0.5 * atr14, 2.0, 10.5))
            rng = (m1_h[k] - m1_l[k]) / max(atr14, 1e-6)
            body = abs(m1_c[k] - m1_o[k]) / max(m1_h[k] - m1_l[k], 1e-6)
            raw_sigs.append((int(m1_end[k]), 1, 3, sl_atr, sl_st, j, float(rng), float(body)))
        elif h1 == -1 and (not (dz > 0.08) or h4 == -1) and m1_h[k] > m1_p20_h[k] and m1_c[k] < m1_p20_h[k] and m1_c[k] < m1_o[k] and m1_c[k] < vw:
            sl_atr = float(np.clip(2.0 * atr14, 2.5, 10.5))
            sl_st = float(np.clip((m1_h[k] - m1_c[k]) + 0.5 * atr14, 2.0, 10.5))
            rng = (m1_h[k] - m1_l[k]) / max(atr14, 1e-6)
            body = abs(m1_c[k] - m1_o[k]) / max(m1_h[k] - m1_l[k], 1e-6)
            raw_sigs.append((int(m1_end[k]), -1, 3, sl_atr, sl_st, j, float(rng), float(body)))

    # Sort chronologically and deduplicate identical (time, side, engine)
    raw_sigs.sort(key=lambda x: (x[0], x[2], x[1]))
    dedup = []
    seen = set()
    for s in raw_sigs:
        k = (s[0], s[1], s[2])
        if k not in seen:
            seen.add(k)
            dedup.append(s)

    # Map each signal to its next M1 bar open (entry_idx)
    s_time = np.array([x[0] for x in dedup], dtype=np.int64)
    entry_idx = np.searchsorted(m1_t, s_time, side="left")
    ok = (entry_idx < N1 - 10)
    ok[ok] &= (m1_t[entry_idx[ok]] - s_time[ok]) <= 300
    dedup = [x for x, v in zip(dedup, ok) if v]
    entry_idx = entry_idx[ok].astype(np.int32)

    S = len(dedup)
    s_time = np.array([x[0] for x in dedup], dtype=np.int64)
    s_side = np.array([x[1] for x in dedup], dtype=np.int8)
    s_eng = np.array([x[2] for x in dedup], dtype=np.int8)
    s_sl_atr = np.array([x[3] for x in dedup], dtype=np.float32)
    s_sl_struct = np.array([x[4] for x in dedup], dtype=np.float32)
    s_m5i = np.array([x[5] for x in dedup], dtype=np.int32)
    s_rng_atr = np.array([x[6] for x in dedup], dtype=np.float32)
    s_body = np.array([x[7] for x in dedup], dtype=np.float32)

    # Compute rich causal institutional features for all S signals
    s_atr14 = m5_atr14[s_m5i].astype(np.float32)
    s_atrr = m5_atrr[s_m5i].astype(np.float32)
    s_sp = m1_sp[entry_idx].astype(np.float32)
    s_h1 = m5_h1[s_m5i].astype(np.int8)
    s_h4 = m5_h4[s_m5i].astype(np.int8)
    s_d1 = m5_d1[s_m5i].astype(np.int8)
    s_dz = m5_dz[s_m5i].astype(np.float32)
    s_adx = np.nan_to_num(m5_h1_adx[s_m5i], nan=20.0).astype(np.float32)
    s_bb_pct = np.nan_to_num(m5_bb_pct[s_m5i], nan=1.0).astype(np.float32)
    s_prng = m5_prng[s_m5i].astype(np.float32)
    s_hour = ((s_time % DAY) // HOUR).astype(np.int8)
    s_dow = (((s_time // DAY) + 4) % 7).astype(np.int8)

    ref_px = m1_o[entry_idx]
    s_vwap_dist = (s_side * (ref_px - m5_vwap[s_m5i]) / np.maximum(s_atr14, 0.5)).astype(np.float32)
    s_ema20_dist = (s_side * (ref_px - m5_ema20[s_m5i]) / np.maximum(s_atr14, 0.5)).astype(np.float32)
    s_dopen_dist = (s_side * (ref_px - m5_dopen[s_m5i]) / np.maximum(s_atr14, 0.5)).astype(np.float32)
    # 15-min prior chase move in signal direction (in ATRs)
    prev15_idx = np.maximum(0, entry_idx - 15)
    s_chase15 = (s_side * (ref_px - m1_o[prev15_idx]) / np.maximum(s_atr14, 0.5)).astype(np.float32)

    # Clear Runway to nearest opposing major liquidity obstacle (PDH/PDL, Asian H/L, London H/L) in ATRs
    s_runway = np.full(S, 10.0, dtype=np.float32)
    for idx_s in range(S):
        j = int(s_m5i[idx_s])
        px = float(ref_px[idx_s])
        sd = int(s_side[idx_s])
        a = max(float(s_atr14[idx_s]), 0.5)
        levels = [m5_pdh[j], m5_pdl[j], m5_asia_h[j], m5_asia_l[j], m5_lon_h[j], m5_lon_l[j]]
        best = 10.0 * a
        for lv in levels:
            if not np.isfinite(lv):
                continue
            dist = (lv - px) if sd == 1 else (px - lv)
            if 0.1 * a < dist < best:
                best = dist
        s_runway[idx_s] = float(best / a)

    # Multi-engine confluence: how many DISTINCT engines signaled same side within past 15 minutes
    s_conf15 = np.ones(S, dtype=np.int8)
    for idx_s in range(S):
        t_now = s_time[idx_s]
        sd = s_side[idx_s]
        seen_e = {int(s_eng[idx_s])}
        k = idx_s - 1
        while k >= 0 and (t_now - s_time[k]) <= 900:
            if s_side[k] == sd:
                seen_e.add(int(s_eng[k]))
            k -= 1
        s_conf15[idx_s] = min(10, len(seen_e))

    # Print engine counts across 2024, 2025, 2026
    Y25 = 1735689600  # 2025-01-01
    Y26 = 1767225600  # 2026-01-01
    print(f"\nTotal 3-Year Signals across 10 Engines: {S:,} ({time.time() - t0:.1f}s)")
    for eid, ename in enumerate(ENGINES):
        m = s_eng == eid
        n24 = int(np.sum(m & (s_time < Y25)))
        n25 = int(np.sum(m & (s_time >= Y25) & (s_time < Y26)))
        n26 = int(np.sum(m & (s_time >= Y26)))
        print(f"  [{eid}] {ename:20s}: Total={n24+n25+n26:5d} | 2024={n24:4d} | 2025={n25:4d} | 2026={n26:4d}")

    # Save compact float32 bundle for Colab GPU (<11 MB!)
    # Store M1 prices as float32 delta or float32 directly (float32 has ~0.0002 precision at 3600 = 0.02 cents!)
    np.savez_compressed(
        OUT_BUNDLE,
        m1_time=m1_t,
        m1_open=m1_o.astype(np.float32),
        m1_high=m1_h.astype(np.float32),
        m1_low=m1_l.astype(np.float32),
        m1_close=m1_c.astype(np.float32),
        m1_spread=m1_sp.astype(np.float32),
        sig_entry_idx=entry_idx,
        sig_time=s_time,
        sig_side=s_side,
        sig_engine=s_eng,
        sig_sl_atr=s_sl_atr,
        sig_sl_struct=s_sl_struct,
        sig_spread=s_sp,
        sig_atr14=s_atr14,
        sig_atrr=s_atrr,
        sig_h1=s_h1,
        sig_h4=s_h4,
        sig_d1=s_d1,
        sig_dz=s_dz,
        sig_adx=s_adx,
        sig_bb_pct=s_bb_pct,
        sig_prng=s_prng,
        sig_hour=s_hour,
        sig_dow=s_dow,
        sig_vwap_dist=s_vwap_dist,
        sig_ema20_dist=s_ema20_dist,
        sig_dopen_dist=s_dopen_dist,
        sig_chase15=s_chase15,
        sig_rng_atr=s_rng_atr,
        sig_body=s_body,
        sig_runway=s_runway,
        sig_conf15=s_conf15,
    )
    sz_mb = OUT_BUNDLE.stat().st_size / 1e6
    print(f"\nSaved compact 3-Year Master Bundle -> {OUT_BUNDLE.name} ({sz_mb:.2f} MB)")

    # =========================================================================
    # IMMEDIATE FORENSIC MFE / MAE AUTOPSY: "WHAT ARE WE STILL DOING WRONG?"
    # Measure true MFE (in R) before SL or EOD across existing engines (0..4)
    # =========================================================================
    print("\n=== FORENSIC AUTOPSY: HOW MUCH RR PROFIT ARE WE LEAVING ON THE TABLE? ===")
    existing_mask = (s_eng <= 4) & (s_h4 == s_side) & (~((s_hour >= 8) & (s_hour <= 11)))
    ex_idxs = np.flatnonzero(existing_mask)
    mfe_r = np.zeros(len(ex_idxs))
    mae_r_winners = []
    mae_before_win = []
    hit_3r = hit_4r = hit_5r = hit_6r = hit_22r = 0
    dead_losses_after_60m = 0
    total_losses_22r = 0
    winners_pulled_back_03r = 0
    winners_total = 0

    for ii, si in enumerate(ex_idxs):
        eidx = int(entry_idx[si])
        sd = int(s_side[si])
        sl = float(s_sl_atr[si])
        sp = float(s_sp[si])
        entry = float(m1_o[eidx]) + (sp if sd == 1 else 0.0) + sd * 0.05
        stop = entry - sd * sl
        max_fav = 0.0
        max_adv_before_22 = 0.0
        hit22 = False
        stopped = False
        fav_at_60m = 0.0
        for step in range(min(420, N1 - eidx)):
            k = eidx + step
            mod = (int(m1_t[k]) % DAY) // MINUTE
            ask_adj = float(m1_sp[k]) if sd == -1 else 0.0
            adv = (float(m1_l[k]) if sd == 1 else float(m1_h[k])) + ask_adj
            fav = (float(m1_h[k]) if sd == 1 else float(m1_l[k])) + ask_adj
            if sd * (adv - stop) <= 0:
                stopped = True
                break
            cur_fav_r = sd * (fav - entry) / sl
            cur_adv_r = sd * (entry - adv) / sl
            if cur_fav_r > max_fav:
                max_fav = cur_fav_r
            if not hit22:
                if cur_adv_r > max_adv_before_22:
                    max_adv_before_22 = cur_adv_r
                if cur_fav_r >= 2.2:
                    hit22 = True
            if step == 60:
                fav_at_60m = max_fav
            if mod >= 20 * 60 + 45:
                break
        mfe_r[ii] = max_fav
        if max_fav >= 2.2:
            hit_22r += 1
            winners_total += 1
            mae_before_win.append(max_adv_before_22)
            if max_adv_before_22 >= 0.30:
                winners_pulled_back_03r += 1
        elif stopped:
            total_losses_22r += 1
            if fav_at_60m < 0.35:
                dead_losses_after_60m += 1
        if max_fav >= 3.0:
            hit_3r += 1
        if max_fav >= 4.0:
            hit_4r += 1
        if max_fav >= 5.0:
            hit_5r += 1
        if max_fav >= 6.0:
            hit_6r += 1

    ntot = max(1, len(ex_idxs))
    autopsy = {
        "n_signals_3yr_existing_h4_nochop": int(len(ex_idxs)),
        "pct_reach_2_2R": round(100 * hit_22r / ntot, 2),
        "pct_reach_3_0R": round(100 * hit_3r / ntot, 2),
        "pct_reach_4_0R": round(100 * hit_4r / ntot, 2),
        "pct_reach_5_0R": round(100 * hit_5r / ntot, 2),
        "pct_reach_6_0R": round(100 * hit_6r / ntot, 2),
        "of_22R_winners_pct_reach_3R": round(100 * hit_3r / max(1, hit_22r), 1),
        "of_22R_winners_pct_reach_4R": round(100 * hit_4r / max(1, hit_22r), 1),
        "of_22R_winners_pct_reach_5R": round(100 * hit_5r / max(1, hit_22r), 1),
        "of_22R_winners_pct_reach_6R": round(100 * hit_6r / max(1, hit_22r), 1),
        "of_winners_pct_dip_ge_030R_first": round(100 * winners_pulled_back_03r / max(1, winners_total), 1),
        "median_mae_of_winners_R": round(float(np.median(mae_before_win)) if mae_before_win else 0.0, 3),
        "of_losers_pct_dead_under_035R_at_60m": round(100 * dead_losses_after_60m / max(1, total_losses_22r), 1),
    }
    OUT_FORENSIC.write_text(json.dumps(autopsy, indent=2), encoding="utf-8")
    print(json.dumps(autopsy, indent=2))


if __name__ == "__main__":
    build_master_bundle()
