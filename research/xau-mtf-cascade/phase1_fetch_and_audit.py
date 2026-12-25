"""Phase 1b: Verify MetaQuotes-Demo DST rule, download synchronized M1/M5/M15/H1 from MT5, audit gaps & OHLC."""
from datetime import datetime, timezone
import json
from pathlib import Path
from zoneinfo import ZoneInfo
import MetaTrader5 as mt5
import numpy as np

OUT_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR.mkdir(parents=True, exist_ok=True)

NY_TZ = ZoneInfo("America/New_York")
EU_TZ = ZoneInfo("Europe/Athens")


def broker_to_utc_array(broker_times: np.ndarray, tz: ZoneInfo) -> np.ndarray:
    """Convert MT5 broker wall-clock epoch seconds to true UTC epoch seconds using tz."""
    out = np.empty_like(broker_times)
    # Vectorized per hour-bucket cache for speed
    cache = {}
    for i, t in enumerate(broker_times):
        hkey = int(t) // 3600
        off = cache.get(hkey)
        if off is None:
            dt_naive = datetime.fromtimestamp(hkey * 3600, tz=timezone.utc).replace(tzinfo=tz)
            off = int(dt_naive.utcoffset().total_seconds())
            cache[hkey] = off
        out[i] = int(t) - off
    return out


def audit_bars(name: str, arr, step_sec: int, time_utc: np.ndarray):
    t = arr["time"].astype(np.int64)
    o = arr["open"].astype(np.float64)
    h = arr["high"].astype(np.float64)
    l = arr["low"].astype(np.float64)
    c = arr["close"].astype(np.float64)
    v = arr["tick_volume"].astype(np.int64)
    sp = arr["spread"].astype(np.int64)

    diffs = np.diff(t)
    non_mono = int(np.sum(diffs <= 0))
    bad_ohlc = int(np.sum((l <= 0) | (h < l) | (h < np.maximum(o, c) - 1e-6) | (l > np.minimum(o, c) + 1e-6)))
    # Unexpected intraday gaps (> 3 * step and < 45 min? or > 2h excluding daily break 22:55-01:05 / 23:55-01:05)
    big_gaps = np.where(diffs > max(step_sec * 10, 3600))[0]
    intraday_gaps = []
    for idx in big_gaps:
        dt0 = datetime.fromtimestamp(int(t[idx]), tz=timezone.utc)
        dt1 = datetime.fromtimestamp(int(t[idx + 1]), tz=timezone.utc)
        gap_min = (t[idx + 1] - t[idx]) / 60.0
        # exclude normal daily rollover (hour 22/23 -> 01) and weekends (>24h)
        if gap_min < 24 * 60 and not (dt0.hour in (21, 22, 23) and dt1.hour in (0, 1)):
            intraday_gaps.append((dt0.strftime("%Y-%m-%d %H:%M"), dt1.strftime("%Y-%m-%d %H:%M"), round(gap_min, 1)))

    dt_u0 = datetime.fromtimestamp(int(time_utc[0]), tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    dt_u1 = datetime.fromtimestamp(int(time_utc[-1]), tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    print(f"[{name:3s}] n={len(t):7d} | {dt_u0} -> {dt_u1} | non_mono={non_mono} bad_ohlc={bad_ohlc} zero_sp={int(np.sum(sp==0))} ({np.mean(sp==0)*100:.1f}%) | unusual_gaps={len(intraday_gaps)}")
    for g in intraday_gaps[:8]:
        print(f"       gap: {g[0]} -> {g[1]} ({g[2]} min)")


def check_dst_transition(m1):
    """Compare 08:30 ET macro spike (US CPI/jobs/claims = 08:30 NY) during EU/US DST mismatch weeks."""
    times = m1["time"].astype(np.int64)
    rng = m1["high"] - m1["low"]
    dt = [datetime.fromtimestamp(int(t), tz=timezone.utc) for t in times]
    day_idx = {}
    for i, d in enumerate(dt):
        day_idx.setdefault(d.strftime("%Y-%m-%d"), []).append(i)
    print("=== DST MISMATCH WEEK CHECK (Broker time of 08:30 ET spike) ===")
    print("If US-DST (NY+7h): 08:30 ET ALWAYS = 15:30 broker. If EU-DST: shifts to 14:30 broker in Mar 9-29 & Oct 27-Nov 1!")
    # Key US/EU mismatch dates (Thu jobless claims / CPI / Wed releases)
    check_dates = [
        "2025-03-12", "2025-03-13", "2025-03-20", "2025-03-27",  # US DST on, EU DST off
        "2025-10-28", "2025-10-29", "2025-10-30",                # EU DST off, US DST on
        "2026-03-11", "2026-03-12", "2026-03-19", "2026-03-26",  # US DST on, EU DST off
        "2026-10-27", "2026-10-28", "2026-10-29",                # EU DST off, US DST on
    ]
    for ds in check_dates:
        idx = day_idx.get(ds)
        if not idx:
            continue
        win = [k for k in idx if (dt[k].hour == 14 and dt[k].minute in (29,30,31,32)) or (dt[k].hour == 15 and dt[k].minute in (29,30,31,32))]
        if not win:
            continue
        r1430 = max([rng[k] for k in win if dt[k].hour == 14], default=0.0)
        r1530 = max([rng[k] for k in win if dt[k].hour == 15], default=0.0)
        print(f"  {ds}: max_rng@14:30={r1430:6.2f}  max_rng@15:30={r1530:6.2f}  --> {'US-DST (15:30)' if r1530 > r1430 else 'EU-DST (14:30)'}")


def main():
    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
    try:
        info = mt5.symbol_info("XAUUSD")
        acc = mt5.account_info()
        # Exclude incomplete bar? Saturday market closed so pos=0 is final Friday 22:59 bar.
        reqs = [
            ("M1", mt5.TIMEFRAME_M1, 750000, 60),
            ("M5", mt5.TIMEFRAME_M5, 160000, 300),
            ("M15", mt5.TIMEFRAME_M15, 60000, 900),
            ("H1", mt5.TIMEFRAME_H1, 20000, 3600),
        ]
        raw_data = {}
        for name, tf, cnt, step in reqs:
            arr = mt5.copy_rates_from_pos("XAUUSD", tf, 0, cnt)
            if arr is None or len(arr) == 0:
                raise RuntimeError(f"Failed fetching {name}: {mt5.last_error()}")
            raw_data[name] = (arr, step)

        # Also check live tick spread profile across the cleanest recent week (Dec 7-18, 2026)
        t0 = datetime(2026, 12, 7, 0, 0, tzinfo=timezone.utc)
        t1 = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
        ticks = mt5.copy_ticks_range("XAUUSD", t0, t1, mt5.COPY_TICKS_ALL)
        tick_info = {}
        if ticks is not None and len(ticks):
            sp = ticks["ask"] - ticks["bid"]
            good = (sp > 0) & (sp < 20)
            tick_info = {
                "count": int(len(ticks)),
                "valid_count": int(good.sum()),
                "p50": float(np.percentile(sp[good], 50)),
                "p75": float(np.percentile(sp[good], 75)),
                "p90": float(np.percentile(sp[good], 90)),
                "p95": float(np.percentile(sp[good], 95)),
                "mean": float(np.mean(sp[good])),
            }
            print("Live tick spread (2026-12-07..18):", json.dumps(tick_info))

        # Check DST mismatch weeks on M1
        check_dst_transition(raw_data["M1"][0])

        # Save using NY+7h? We'll inspect check_dst_transition output right away and save both EU & US offsets just in case,
        # using NY_offset + 7h = MetaQuotes-Demo (or EU_TZ). Let's check NY_TZ first as broker wall clock = NY + 7h.
        # Note: time_studio = time_raw - 7200 matches Studio's data-mt5-utc120-local/market.sqlite!
        def ny_plus7_to_utc(broker_times):
            # broker wall = NY local + 7 hours -> subtract 7h to get NY local, convert NY local -> UTC
            out = np.empty_like(broker_times)
            cache = {}
            for i, bt in enumerate(broker_times):
                hkey = int(bt) // 3600
                off = cache.get(hkey)
                if off is None:
                    ny_wall = datetime.fromtimestamp(hkey * 3600 - 7 * 3600, tz=timezone.utc).replace(tzinfo=NY_TZ)
                    ny_utc_off = int(ny_wall.utcoffset().total_seconds())  # -18000 EST, -14400 EDT
                    off = 7 * 3600 + ny_utc_off  # +7200 EST, +10800 EDT
                    cache[hkey] = off
                out[i] = int(bt) - off
            return out

        print("\n=== DATASET AUDIT (UTC via NY+7h) ===")
        meta = {
            "broker_server": acc.server,
            "symbol": info.name,
            "digits": int(info.digits),
            "point": float(info.point),
            "spread_current_pts": int(info.spread),
            "contract_size": float(info.trade_contract_size),
            "tick_value": float(info.trade_tick_value),
            "tick_size": float(info.trade_tick_size),
            "volume_min": float(info.volume_min),
            "volume_step": float(info.volume_step),
            "swap_long": float(info.swap_long),
            "swap_short": float(info.swap_short),
            "tick_spread_2wk": tick_info,
            "frames": {},
        }
        for name, (arr, step) in raw_data.items():
            t_raw = arr["time"].astype(np.int64)
            t_utc = ny_plus7_to_utc(t_raw)
            t_studio = t_raw - 7200  # Exact match to .env.local MT5_TIME_OFFSET_MINUTES=120
            t_utc_eu = broker_to_utc_array(t_raw, EU_TZ)
            audit_bars(name, arr, step, t_utc)
            out_file = OUT_DIR / f"{name}.npz"
            np.savez_compressed(
                out_file,
                time_raw=t_raw,
                time_utc=t_utc,
                time_utc_eu=t_utc_eu,
                time_studio=t_studio,
                open=arr["open"].astype(np.float64),
                high=arr["high"].astype(np.float64),
                low=arr["low"].astype(np.float64),
                close=arr["close"].astype(np.float64),
                tick_volume=arr["tick_volume"].astype(np.int64),
                spread=arr["spread"].astype(np.int64),
            )
            meta["frames"][name] = {
                "count": int(len(arr)),
                "first_utc": datetime.fromtimestamp(int(t_utc[0]), tz=timezone.utc).isoformat(),
                "last_utc": datetime.fromtimestamp(int(t_utc[-1]), tz=timezone.utc).isoformat(),
                "first_studio": datetime.fromtimestamp(int(t_studio[0]), tz=timezone.utc).isoformat(),
                "last_studio": datetime.fromtimestamp(int(t_studio[-1]), tz=timezone.utc).isoformat(),
                "file": str(out_file.name),
            }

        # Verify M1 -> M5/M15 exact OHLC match on last 5000 bars
        m1 = raw_data["M1"][0]
        m5 = raw_data["M5"][0]
        m15 = raw_data["M15"][0]
        m1_by_b5 = {}
        for i in range(max(0, len(m1) - 10000), len(m1)):
            b = int(m1["time"][i]) // 300 * 300
            m1_by_b5.setdefault(b, []).append(i)
        m5_ok = m5_tot = 0
        max_diff = 0.0
        for j in range(len(m5) - 500, len(m5)):
            bt = int(m5["time"][j])
            idxs = m1_by_b5.get(bt)
            if not idxs or len(idxs) < 5:
                continue
            m5_tot += 1
            dh = abs(float(np.max(m1["high"][idxs])) - float(m5["high"][j]))
            dl = abs(float(np.min(m1["low"][idxs])) - float(m5["low"][j]))
            dc = abs(float(m1["close"][idxs[-1]]) - float(m5["close"][j]))
            d = max(dh, dl, dc)
            max_diff = max(max_diff, d)
            if d < 1e-4:
                m5_ok += 1
        print(f"\nM1->M5 sync check: {m5_ok}/{m5_tot} exact matches (max_diff=${max_diff:.5f})")

        with open(OUT_DIR / "meta.json", "w") as f:
            json.dump(meta, f, indent=2)
        print(f"Saved datasets to {OUT_DIR}")
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
