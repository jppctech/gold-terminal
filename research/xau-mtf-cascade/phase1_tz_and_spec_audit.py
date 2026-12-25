"""Phase 1a: Audit MT5 XAUUSD broker specs, timezone/DST offset, gaps, and spread quality."""
from datetime import datetime, timezone
import json
from pathlib import Path
import MetaTrader5 as mt5
import numpy as np

OUT_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def main():
    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
    try:
        term = mt5.terminal_info()
        acc = mt5.account_info()
        info = mt5.symbol_info("XAUUSD")
        print("=== TERMINAL & SYMBOL SPECS ===")
        print(f"Company: {term.company} | Name: {term.name} | Connected: {term.connected}")
        print(f"Server: {acc.server} | Currency: {acc.currency} | Leverage: {acc.leverage}")
        spec = {
            "symbol": info.name,
            "digits": int(info.digits),
            "point": float(info.point),
            "spread_current_pts": int(info.spread),
            "spread_float": bool(info.spread_float),
            "trade_contract_size": float(info.trade_contract_size),
            "trade_tick_value": float(info.trade_tick_value),
            "trade_tick_size": float(info.trade_tick_size),
            "volume_min": float(info.volume_min),
            "volume_max": float(info.volume_max),
            "volume_step": float(info.volume_step),
            "swap_long": float(info.swap_long),
            "swap_short": float(info.swap_short),
            "chart_mode": int(info.chart_mode),
        }
        print(json.dumps(spec, indent=2))

        # Pull 750,000 M1 bars (~2+ years)
        m1 = mt5.copy_rates_from_pos("XAUUSD", mt5.TIMEFRAME_M1, 0, 750000)
        print(f"\nPulled M1 raw: n={len(m1)}")
        times = m1["time"].astype(np.int64)
        highs = m1["high"].astype(np.float64)
        lows = m1["low"].astype(np.float64)
        closes = m1["close"].astype(np.float64)
        rng = highs - lows
        vols = m1["tick_volume"].astype(np.int64)
        spreads = m1["spread"].astype(np.int64)

        dt = [datetime.fromtimestamp(int(t), tz=timezone.utc) for t in times]
        print(f"Raw broker time range: {dt[0]} -> {dt[-1]}")
        print(f"Price range: min={lows.min():.2f} max={highs.max():.2f} first_close={closes[0]:.2f} last_close={closes[-1]:.2f}")

        # Build date index
        day_to_indices = {}
        for i, d in enumerate(dt):
            key = d.strftime("%Y-%m-%d")
            day_to_indices.setdefault(key, []).append(i)

        print("\n=== DAILY BREAK BOUNDARIES (BROKER SERVER TIME) ACROSS MONTHS ===")
        seen_m = set()
        for key in sorted(day_to_indices):
            ym = key[:7]
            wd = datetime.strptime(key, "%Y-%m-%d").weekday()
            if wd in (1, 2, 3) and ym not in seen_m:
                seen_m.add(ym)
                idx = day_to_indices[key]
                gaps = []
                for a, b in zip(idx[:-1], idx[1:]):
                    if times[b] - times[a] > 600:
                        gaps.append(f"{dt[a].strftime('%H:%M')}->{dt[b].strftime('%H:%M')}")
                print(f"  {key} ({datetime.strptime(key,'%Y-%m-%d').strftime('%a')}): first={dt[idx[0]].strftime('%H:%M')} last={dt[idx[-1]].strftime('%H:%M')} gaps={gaps} p50_sp={np.median(spreads[idx]):.1f}")

        print("\n=== FIRST-FRIDAY NFP SPIKE MINUTE (BROKER SERVER TIME) ===")
        print("Expected real UTC: 12:30 UTC (US DST Mar-Nov) | 13:30 UTC (US EST Nov-Mar)")
        nfps = [
            "2025-01-10", "2025-02-07", "2025-03-07", "2025-04-04", "2025-05-02", "2025-06-06",
            "2025-07-03", "2025-08-01", "2025-09-05", "2025-10-03", "2025-11-07", "2025-12-05",
            "2026-01-09", "2026-02-06", "2026-03-06", "2026-04-03", "2026-05-01", "2026-06-05",
            "2026-07-03", "2026-08-07", "2026-09-04", "2026-10-02", "2026-11-06", "2026-12-04",
        ]
        for nfp in nfps:
            idx = day_to_indices.get(nfp)
            if not idx:
                continue
            win = [k for k in idx if 13 <= dt[k].hour <= 17]
            if not win:
                continue
            best = max(win, key=lambda k: rng[k])
            b_hm = dt[best].strftime("%H:%M")
            print(f"  {nfp}: max_rng_bar={b_hm} rng=${rng[best]:.2f} vol={vols[best]} sp={spreads[best]}")

        print("\n=== CHECK SPREAD DISTRIBUTION BY MONTH ===")
        month_to_idx = {}
        for i, d in enumerate(dt):
            month_to_idx.setdefault(d.strftime("%Y-%m"), []).append(i)
        for ym in sorted(month_to_idx):
            idx = np.array(month_to_idx[ym])
            sp = spreads[idx]
            zpct = float(np.mean(sp == 0) * 100)
            pos = sp[sp > 0]
            pos_med = float(np.median(pos)) if len(pos) else 0.0
            print(f"  {ym}: n={len(idx):6d} zero_sp={zpct:5.1f}% p10={np.percentile(sp,10):4.1f} p50={np.median(sp):4.1f} p90={np.percentile(sp,90):4.1f} p50_nz={pos_med:4.1f} px_med=${np.median(closes[idx]):7.2f}")

        print("\n=== RECENT LIVE TICKS (2026-12-14..2026-12-18) ===")
        t_start = datetime(2026, 12, 14, 0, 0, tzinfo=timezone.utc)
        t_end = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
        ticks = mt5.copy_ticks_range("XAUUSD", t_start, t_end, mt5.COPY_TICKS_ALL)
        if ticks is not None and len(ticks):
            sp = ticks["ask"] - ticks["bid"]
            good = (sp > 0) & (sp < 20)
            sp = sp[good]
            t_dt = ticks["time"][good]
            hrs = ((t_dt % 86400) // 3600).astype(int)
            print(f"Ticks total={len(ticks)} valid_sp={len(sp)} p10=${np.percentile(sp,10):.2f} p50=${np.percentile(sp,50):.2f} p75=${np.percentile(sp,75):.2f} p90=${np.percentile(sp,90):.2f} p99=${np.percentile(sp,99):.2f} mean=${np.mean(sp):.3f}")
            print("Tick spread by broker hour (Dec 14-18, 2026):")
            for h in range(24):
                m = hrs == h
                if m.sum() >= 50:
                    print(f"  broker_h={h:02d}: n={m.sum():7d} p50=${np.percentile(sp[m],50):.2f} p90=${np.percentile(sp[m],90):.2f} mean=${np.mean(sp[m]):.3f}")
        else:
            print("No ticks returned:", mt5.last_error())

        # Also check Friday close and Sunday open (broker server time)
        print("\n=== FRIDAY LAST BAR & MONDAY FIRST BAR (BROKER SERVER TIME) ===")
        for key in sorted(day_to_indices)[-30:]:
            wd = datetime.strptime(key, "%Y-%m-%d").weekday()
            if wd in (0, 4):
                idx = day_to_indices[key]
                lbl = "Fri" if wd == 4 else "Mon"
                print(f"  {key} ({lbl}): first={dt[idx[0]].strftime('%H:%M')} last={dt[idx[-1]].strftime('%H:%M')}")

        # Compare with data-mt5-utc120-local/market.sqlite
        print("\n=== CHECK EXISTING LOCAL SQLITE DB OFFSET ===")
        import sqlite3
        db_path = Path(__file__).resolve().parents[2] / "data-mt5-utc120-local" / "market.sqlite"
        if db_path.exists():
            con = sqlite3.connect(str(db_path))
            cur = con.cursor()
            tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
            print("sqlite tables:", tables)
            for t in tables:
                if "candle" in t.lower() or "bar" in t.lower():
                    cnt = cur.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
                    print(f"  {t}: {cnt} rows")
            con.close()
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
