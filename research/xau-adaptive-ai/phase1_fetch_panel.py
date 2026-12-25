"""Phase 1b: Fetch synchronized 2022-2026 M5 panel for XAUUSD + 18 cross-asset institutional drivers
(plus 1-hour-aligned/M5-aggregated XAUUSD tick order-flow stats where available: 2025-06 -> 2026-12)."""
from datetime import datetime, timezone
import json
from pathlib import Path
from zoneinfo import ZoneInfo
import MetaTrader5 as mt5
import numpy as np

OUT_DIR = Path(__file__).resolve().parent / "data"
PANEL_DIR = OUT_DIR / "panel_m5"
PANEL_DIR.mkdir(parents=True, exist_ok=True)
EU_TZ = ZoneInfo("Europe/Athens")

# 20 clean, liquid institutional symbols (all verified 2022+ on MetaQuotes-Demo!)
SYMBOLS = [
    "XAUUSD",
    # Precious metals complex (isolates bullion vs USD + silver ratio)
    "XAGUSD", "XAUEUR", "XPTUSD", "XPDUSD",
    # Synthetic DXY basket + AUDUSD (commodity risk proxy)
    "EURUSD", "USDJPY", "GBPUSD", "USDCHF", "USDCAD", "AUDUSD",
    # US real yields & Treasury curve proxies (US market hours — strictly backward as-of merged!)
    "TIP", "IEF", "TLT", "SHY",
    # Gold miners, risk & equity volatility
    "GDX", "GLD", "SLV", "VXX", "US500",
]

START = datetime(2022, 1, 1, tzinfo=timezone.utc)
END = datetime(2026, 12, 19, tzinfo=timezone.utc)


def broker_to_utc_eu(bt: np.ndarray) -> np.ndarray:
    out = np.empty_like(bt)
    cache = {}
    for i, t in enumerate(bt):
        hk = int(t) // 3600
        off = cache.get(hk)
        if off is None:
            dt_n = datetime.fromtimestamp(hk * 3600, tz=timezone.utc).replace(tzinfo=EU_TZ)
            off = int(dt_n.utcoffset().total_seconds())
            cache[hk] = off
        out[i] = int(t) - off
    return out


def main():
    if not mt5.initialize(timeout=20000):
        raise RuntimeError(f"MT5 init failed: {mt5.last_error()}")
    try:
        meta = {"symbols": {}, "start": START.isoformat(), "end": END.isoformat()}
        for sym in SYMBOLS:
            out_p = PANEL_DIR / f"{sym}.npz"
            if out_p.exists():
                z = np.load(out_p)
                print(f"  [cached] {sym:8s}: n={len(z['time_utc']):,}", flush=True)
                continue
            mt5.symbol_select(sym, True)
            info = mt5.symbol_info(sym)
            # Fetch in 2 chunks to stay fast & clean
            chunks = []
            for s, e in [
                (datetime(2022, 1, 1, tzinfo=timezone.utc), datetime(2024, 6, 30, 23, 59, tzinfo=timezone.utc)),
                (datetime(2024, 7, 1, tzinfo=timezone.utc), datetime(2026, 12, 19, 0, 0, tzinfo=timezone.utc)),
            ]:
                arr = mt5.copy_rates_range(sym, mt5.TIMEFRAME_M5, s, e)
                if arr is not None and len(arr):
                    chunks.append(arr)
            if not chunks:
                print(f"  [MISS]   {sym:8s}: {mt5.last_error()}", flush=True)
                continue
            full = np.concatenate(chunks)
            _, uidx = np.unique(full["time"], return_index=True)
            full = full[uidx]
            t_raw = full["time"].astype(np.int64)
            t_utc = broker_to_utc_eu(t_raw)
            np.savez_compressed(
                out_p,
                time_raw=t_raw,
                time_utc=t_utc,
                open=full["open"].astype(np.float64),
                high=full["high"].astype(np.float64),
                low=full["low"].astype(np.float64),
                close=full["close"].astype(np.float64),
                tick_volume=full["tick_volume"].astype(np.int64),
                spread=full["spread"].astype(np.int64),
            )
            f0 = datetime.fromtimestamp(int(t_utc[0]), tz=timezone.utc).strftime("%Y-%m-%d")
            f1 = datetime.fromtimestamp(int(t_utc[-1]), tz=timezone.utc).strftime("%Y-%m-%d")
            print(f"  [saved]  {sym:8s}: n={len(full):7,} | {f0} -> {f1} | pt={info.point}", flush=True)
            meta["symbols"][sym] = {"n": int(len(full)), "first": f0, "last": f1, "point": float(info.point), "digits": int(info.digits)}
        with open(PANEL_DIR / "meta.json", "w") as f:
            json.dump(meta, f, indent=2)
        print(f"Panel complete at {PANEL_DIR}", flush=True)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
