"""Fast unbuffered Phase 1a probe: check exact MT5 history depth for XAUUSD + cross-assets & ticks."""
from datetime import datetime, timezone
import json
from pathlib import Path
import MetaTrader5 as mt5

OUT_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SYMBOLS = [
    "XAUUSD", "XAGUSD", "XAUEUR", "XPTUSD", "XPDUSD",
    "EURUSD", "USDJPY", "GBPUSD", "USDCHF", "AUDUSD", "USDCAD",
    "UUP", "USDX", "GLD", "SLV", "GDX", "GDXJ",
    "TIP", "IEF", "TLT", "SHY", "SPY", "QQQ", "VXX", "US500",
]


def fmt_t(ts):
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d %H:%M")


def main():
    if not mt5.initialize(timeout=15000):
        raise RuntimeError(f"MT5 init failed: {mt5.last_error()}")
    try:
        report = {"symbols": {}, "xau_tick_depth": {}}
        print(f"{'Symbol':8s} | {'M5_cnt':>7} | {'M5_first':16s} | {'M5_last':16s} | {'H1_cnt':>6} | {'H1_first':10s} | {'sp_now':>6}", flush=True)
        print("-" * 88, flush=True)
        for sym in SYMBOLS:
            if not mt5.symbol_select(sym, True):
                print(f"{sym:8s} | SELECT FAILED", flush=True)
                continue
            info = mt5.symbol_info(sym)
            # Fast single-bar probes at offsets instead of pulling 200k bars on 25 symbols
            r_last = mt5.copy_rates_from_pos(sym, mt5.TIMEFRAME_M5, 0, 5)
            h_old = mt5.copy_rates_from_pos(sym, mt5.TIMEFRAME_H1, 20000, 1)
            r_m5 = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5,
                                        datetime(2022, 1, 1, tzinfo=timezone.utc),
                                        datetime(2022, 1, 10, tzinfo=timezone.utc))
            r_m5_24 = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5,
                                           datetime(2024, 1, 1, tzinfo=timezone.utc),
                                           datetime(2024, 1, 10, tzinfo=timezone.utc))
            r_m5_25 = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5,
                                           datetime(2025, 1, 1, tzinfo=timezone.utc),
                                           datetime(2025, 1, 10, tzinfo=timezone.utc))
            r_m5_26 = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5,
                                           datetime(2026, 1, 1, tzinfo=timezone.utc),
                                           datetime(2026, 1, 10, tzinfo=timezone.utc))
            has22 = r_m5 is not None and len(r_m5) > 0
            has24 = r_m5_24 is not None and len(r_m5_24) > 0
            has25 = r_m5_25 is not None and len(r_m5_25) > 0
            has26 = r_m5_26 is not None and len(r_m5_26) > 0
            earliest = "2022+" if has22 else ("2024+" if has24 else ("2025+" if has25 else ("2026+" if has26 else "recent")))
            m5_l = fmt_t(r_last[-1]["time"]) if (r_last is not None and len(r_last)) else "NONE"
            h_f = fmt_t(h_old[0]["time"])[:10] if (h_old is not None and len(h_old)) else "<20k"
            print(f"{sym:8s} | {earliest:>7s} | 22={int(has22)} 24={int(has24)} 25={int(has25)} 26={int(has26)} | {m5_l:16s} | h20k={h_f:10s} | sp={info.spread:4d} pt={info.point}", flush=True)
            report["symbols"][sym] = {
                "has_m5_2022": has22, "has_m5_2024": has24, "has_m5_2025": has25, "has_m5_2026": has26,
                "m5_last": m5_l, "h1_20k_date": h_f,
                "digits": int(info.digits), "point": float(info.point),
                "spread_now": int(info.spread), "path": info.path,
            }

        print("\n=== XAUUSD TICK HISTORY DEPTH PROBE ===", flush=True)
        for yr, mo in [(2026, 12), (2026, 6), (2026, 1), (2025, 6), (2025, 1), (2024, 6), (2023, 6), (2022, 6)]:
            t0 = datetime(yr, mo, 2, 12, 0, tzinfo=timezone.utc)
            t1 = datetime(yr, mo, 2, 13, 0, tzinfo=timezone.utc)
            tk = mt5.copy_ticks_range("XAUUSD", t0, t1, mt5.COPY_TICKS_ALL)
            cnt = len(tk) if tk is not None else 0
            print(f"  {yr}-{mo:02d}-02 12:00-13:00: ticks={cnt:,}", flush=True)
            report["xau_tick_depth"][f"{yr}-{mo:02d}"] = cnt

        with open(OUT_DIR / "phase1_cross_asset_audit.json", "w") as f:
            json.dump(report, f, indent=2)
        print(f"\nSaved {OUT_DIR / 'phase1_cross_asset_audit.json'}", flush=True)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
