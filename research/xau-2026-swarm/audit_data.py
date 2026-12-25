"""Export verified 2025-2026 MT5 XAUUSD + cross-asset bars to research/xau-2026-swarm/data/."""
import datetime as dt
import json
import pathlib
import sqlite3

import numpy as np

OUT_DIR = pathlib.Path("research/xau-2026-swarm/data")
OUT_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = pathlib.Path("data-mt5-utc120-local/market.sqlite")
UTC = dt.timezone.utc


def _last_sunday(year: int, month: int) -> dt.datetime:
    if month == 12:
        d = dt.datetime(year, 12, 31, tzinfo=UTC)
    else:
        d = dt.datetime(year, month + 1, 1, tzinfo=UTC) - dt.timedelta(days=1)
    return d - dt.timedelta(days=(d.weekday() + 1) % 7)


def _eu_dst_offset_for_utc(ts: int) -> int:
    """Europe/Athens offset in seconds (10800 in EEST summer, 7200 in EET winter) for a UTC epoch."""
    d = dt.datetime.fromtimestamp(ts, UTC)
    start = _last_sunday(d.year, 3).replace(hour=1)
    end = _last_sunday(d.year, 10).replace(hour=1)
    return 10800 if start <= d < end else 7200


def stored_to_true_utc(stored_times: np.ndarray) -> np.ndarray:
    """Convert fixed offset=7200 stored keys (MetaQuotes-Demo) to true UTC unix seconds.
    Matches lib/gold-history-clock.mjs (Europe/Athens seasonal EET/EEST DST)."""
    days = stored_times // 86400
    uniq_days = np.unique(days)
    day_shift = {}
    transition_days = set()
    for d in uniq_days:
        t0 = int(d) * 86400
        t1 = t0 + 86399
        o0 = _eu_dst_offset_for_utc(t0)
        o1 = _eu_dst_offset_for_utc(t1)
        if o0 == o1:
            day_shift[int(d)] = o0 - 7200
        else:
            transition_days.add(int(d))

    out = stored_times.copy()
    for d, shift in day_shift.items():
        if shift != 0:
            out[days == d] -= shift
    for d in transition_days:
        idxs = np.flatnonzero(days == d)
        for i in idxs:
            t = int(stored_times[i])
            broker_sec = t + 7200
            first = broker_sec - _eu_dst_offset_for_utc(t)
            out[i] = broker_sec - _eu_dst_offset_for_utc(first)
    return out


def main():
    con = sqlite3.connect(DB_PATH.resolve().as_uri() + "?mode=ro", uri=True)
    ident = con.execute("SELECT feed FROM mt5_identity WHERE id=1").fetchone()[0]
    print("DB Identity:", ident)

    # Pull 2024-01-01 through end of 2026 so we have full warmup + 2024/2025 OOS pre-training + full 2026!
    t_start = int(dt.datetime(2024, 1, 1, tzinfo=UTC).timestamp())
    t_end = int(dt.datetime(2027, 1, 1, tzinfo=UTC).timestamp())

    # Check if live MT5 has newer bars beyond DB max for 1m
    max_db_1m = con.execute("SELECT max(time) FROM mt5_bars WHERE frame='1m'").fetchone()[0]
    print("DB latest 1m (stored):", dt.datetime.fromtimestamp(max_db_1m, UTC).isoformat())

    extra_1m = []
    cross_assets = {}
    try:
        import MetaTrader5 as mt5
        if mt5.initialize(timeout=8000):
            # Grab any missing 1m bars after max_db_1m up to now
            # Broker time for max_db_1m is max_db_1m + 7200 (winter Dec 2026 is UTC+2 = 7200)
            from_dt = dt.datetime.fromtimestamp(max_db_1m + 7200 + 60, UTC)
            to_dt = dt.datetime.now(UTC) + dt.timedelta(hours=4)
            rates = mt5.copy_rates_range("XAUUSD", mt5.TIMEFRAME_M1, from_dt, to_dt)
            if rates is not None and len(rates):
                for r in rates:
                    st = int(r["time"]) - 7200
                    if st > max_db_1m:
                        extra_1m.append((
                            st, float(r["open"]), float(r["high"]), float(r["low"]),
                            float(r["close"]), int(r["tick_volume"]), int(r["spread"]), float(r["real_volume"])
                        ))
                print(f"Pulled {len(extra_1m)} fresh 1m bars from live MT5!")

            # Check cross-asset availability on MT5 (5m bars for 2025-2026)
            all_syms = {s.name for s in (mt5.symbols_get() or [])}
            wanted = ["EURUSD", "USDJPY", "GBPUSD", "USDCHF", "XAGUSD", "AUDUSD", "USDCAD", "BTCUSD"]
            present = [s for s in wanted if s in all_syms]
            print("Available cross-assets on MT5:", present)
            start_cross = dt.datetime(2024, 11, 1, tzinfo=UTC)
            for sym in present:
                mt5.symbol_select(sym, True)
                cr = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5, start_cross, to_dt)
                if cr is not None and len(cr) > 1000:
                    st_arr = cr["time"].astype(np.int64) - 7200
                    tu_arr = stored_to_true_utc(st_arr)
                    cross_assets[sym] = dict(
                        time=tu_arr,
                        close=cr["close"].astype(np.float64),
                        high=cr["high"].astype(np.float64),
                        low=cr["low"].astype(np.float64),
                    )
                    print(f"  Cross {sym}: {len(cr):,} M5 bars")
            mt5.shutdown()
    except Exception as exc:
        print("Live MT5 supplement skipped:", exc)

    # Export XAUUSD 1m bars (2024-2026)
    rows = con.execute(
        "SELECT time, open, high, low, close, tick_volume, spread, real_volume "
        "FROM mt5_bars WHERE frame='1m' AND time>=? AND time<? ORDER BY time",
        (t_start, t_end),
    ).fetchall()
    if extra_1m:
        rows.extend(extra_1m)

    arr = np.array(rows, dtype=np.float64)
    stored_t = arr[:, 0].astype(np.int64)
    # Deduplicate just in case
    _, uniq_idx = np.unique(stored_t, return_index=True)
    arr = arr[uniq_idx]
    stored_t = stored_t[uniq_idx]
    true_utc = stored_to_true_utc(stored_t)
    # Ensure monotonic true_utc (DST fall-back can create 1 overlapping hour once a year)
    order = np.argsort(true_utc, kind="mergesort")
    arr = arr[order]
    stored_t = stored_t[order]
    true_utc = true_utc[order]
    _, u2 = np.unique(true_utc, return_index=True)
    arr = arr[u2]
    stored_t = stored_t[u2]
    true_utc = true_utc[u2]

    np.savez_compressed(
        OUT_DIR / "xauusd_1m_2024_2026.npz",
        time=true_utc,
        stored_time=stored_t,
        open=arr[:, 1],
        high=arr[:, 2],
        low=arr[:, 3],
        close=arr[:, 4],
        tick_volume=arr[:, 5].astype(np.int64),
        spread_pts=arr[:, 6].astype(np.int64),
    )
    print(f"Saved xauusd_1m_2024_2026.npz: {len(true_utc):,} bars "
          f"[{dt.datetime.fromtimestamp(int(true_utc[0]), UTC)} .. {dt.datetime.fromtimestamp(int(true_utc[-1]), UTC)}]")

    # Also save 2026-only slice (with Dec 2025 warmup) for fast Colab upload!
    t_warm = int(dt.datetime(2025, 11, 15, tzinfo=UTC).timestamp())
    m_warm = true_utc >= t_warm
    np.savez_compressed(
        OUT_DIR / "xauusd_1m_2026_warm.npz",
        time=true_utc[m_warm],
        stored_time=stored_t[m_warm],
        open=arr[m_warm, 1],
        high=arr[m_warm, 2],
        low=arr[m_warm, 3],
        close=arr[m_warm, 4],
        tick_volume=arr[m_warm, 5].astype(np.int64),
        spread_pts=arr[m_warm, 6].astype(np.int64),
    )
    print(f"Saved xauusd_1m_2026_warm.npz: {int(m_warm.sum()):,} bars")

    if cross_assets:
        flat = {}
        for sym, d in cross_assets.items():
            for k, v in d.items():
                flat[f"{sym}_{k}"] = v
        np.savez_compressed(OUT_DIR / "cross_m5_2025_2026.npz", **flat)
        print(f"Saved cross_m5_2025_2026.npz with {len(cross_assets)} symbols")

    # Print detailed 2026 monthly microstructure profile
    t26_start = int(dt.datetime(2026, 1, 1, tzinfo=UTC).timestamp())
    m26 = true_utc >= t26_start
    t26 = true_utc[m26]
    o26, h26, l26, c26 = arr[m26, 1], arr[m26, 2], arr[m26, 3], arr[m26, 4]
    tv26, sp26 = arr[m26, 5], arr[m26, 6]

    print("\n=== 2026 Monthly XAUUSD Regime Profile (True UTC) ===")
    summary = []
    for mo in range(1, 13):
        a = int(dt.datetime(2026, mo, 1, tzinfo=UTC).timestamp())
        b = int(dt.datetime(2026, mo + 1, 1, tzinfo=UTC).timestamp()) if mo < 12 else t_end
        mm = (t26 >= a) & (t26 < b)
        if not mm.any():
            continue
        days = len(np.unique(t26[mm] // 86400))
        ret = (c26[mm][-1] / o26[mm][0] - 1.0) * 100.0
        rng1m = float(np.mean(h26[mm] - l26[mm]))
        p95_1m = float(np.percentile(h26[mm] - l26[mm], 95))
        spr_usd = float(np.mean(sp26[mm]) * 0.01)
        spr_med = float(np.median(sp26[mm]) * 0.01)
        row = dict(
            month=f"2026-{mo:02d}", days=int(days), bars=int(mm.sum()),
            open=round(float(o26[mm][0]), 2), close=round(float(c26[mm][-1]), 2),
            ret_pct=round(ret, 2), low=round(float(l26[mm].min()), 2), high=round(float(h26[mm].max()), 2),
            avg_1m_rng=round(rng1m, 2), p95_1m_rng=round(p95_1m, 2),
            avg_spread_usd=round(spr_usd, 3), med_spread_usd=round(spr_med, 3),
            avg_tv=round(float(np.mean(tv26[mm])), 1),
        )
        summary.append(row)
        print(
            f"{row['month']}: days={row['days']:2d} ret={row['ret_pct']:+6.2f}% "
            f"[{row['low']:7.1f}..{row['high']:7.1f}] 1m_rng=${row['avg_1m_rng']:4.2f} "
            f"(p95=${row['p95_1m_rng']:5.2f}) sprd=${row['avg_spread_usd']:.3f} (med=${row['med_spread_usd']:.3f})"
        )

    # Hourly UTC volatility & spread profile across 2026
    print("\n=== 2026 Hourly (True UTC) Activity Profile ===")
    hours = (t26 % 86400) // 3600
    hourly = []
    for hr in range(24):
        mh = hours == hr
        if not mh.any():
            continue
        hr_row = dict(
            hour_utc=hr,
            avg_1m_rng=round(float(np.mean(h26[mh] - l26[mh])), 2),
            avg_spread_usd=round(float(np.mean(sp26[mh]) * 0.01), 3),
            avg_tv=round(float(np.mean(tv26[mh])), 1),
        )
        hourly.append(hr_row)
        print(f"UTC {hr:02d}:00 | 1m_rng=${hr_row['avg_1m_rng']:4.2f} | sprd=${hr_row['avg_spread_usd']:.3f} | tv={hr_row['avg_tv']:5.1f}")

    with open(OUT_DIR / "audit_2026.json", "w", encoding="utf-8") as f:
        json.dump({"identity": ident, "monthly": summary, "hourly": hourly}, f, indent=2)


if __name__ == "__main__":
    main()
