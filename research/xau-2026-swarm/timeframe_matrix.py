"""Zero-Leakage Apples-to-Apples Timeframe Matrix Benchmark (M1, M5, M15, M30, H1 + Multi-TF).

Evaluates 8 distinct XAUUSD strategy archetypes across 5 native execution timeframes
(M1, M5, M15, M30, H1) under identical $5k / 0.10 lot / 4% ($200) cap / >=1:2 RR rules,
saving structured JSON to `results/timeframe_matrix.json` for the interactive leaderboard UI.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

SWARM_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SWARM_DIR))

import engine as E
import champion_strategy as CS

UTC = dt.timezone.utc
OUT_JSON = SWARM_DIR / "results" / "timeframe_matrix.json"


def _shift1(arr: np.ndarray) -> np.ndarray:
    out = np.empty_like(arr, dtype=np.float64)
    out[0] = np.nan
    out[1:] = arr[:-1]
    return out


def _prev_max(arr: np.ndarray, w: int) -> np.ndarray:
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > w:
        out[w:] = sliding_window_view(arr[:-1], w).max(axis=1)
    return out


def _prev_min(arr: np.ndarray, w: int) -> np.ndarray:
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > w:
        out[w:] = sliding_window_view(arr[:-1], w).min(axis=1)
    return out


def _safe_map(src: np.ndarray, cidx: np.ndarray) -> np.ndarray:
    out = np.full(len(cidx), np.nan, dtype=np.float64)
    v = cidx >= 0
    out[v] = src[cidx[v]]
    return out


def _supertrend(high: np.ndarray, low: np.ndarray, close: np.ndarray, period: int = 10, mult: float = 3.0) -> np.ndarray:
    """Strictly causal SuperTrend direction (+1 bull, -1 bear)."""
    n = len(close)
    a = E.atr(high, low, close, period)
    hl2 = 0.5 * (high + low)
    up_raw = hl2 + mult * a
    dn_raw = hl2 - mult * a
    upper = np.full(n, np.nan)
    lower = np.full(n, np.nan)
    direction = np.zeros(n, dtype=np.int8)
    for i in range(period, n):
        if not math.isfinite(a[i]):
            continue
        if i == period or not math.isfinite(upper[i - 1]):
            upper[i] = up_raw[i]
            lower[i] = dn_raw[i]
            direction[i] = 1 if close[i] >= hl2[i] else -1
            continue
        upper[i] = up_raw[i] if (up_raw[i] < upper[i - 1] or close[i - 1] > upper[i - 1]) else upper[i - 1]
        lower[i] = dn_raw[i] if (dn_raw[i] > lower[i - 1] or close[i - 1] < lower[i - 1]) else lower[i - 1]
        if direction[i - 1] == -1 and close[i] > upper[i]:
            direction[i] = 1
        elif direction[i - 1] == 1 and close[i] < lower[i]:
            direction[i] = -1
        else:
            direction[i] = direction[i - 1]
    return direction


def _pack_sigs(ends: np.ndarray, cL: np.ndarray, cS: np.ndarray, sl_arr: np.ndarray, rr: float, be_r: float | None, tag: str) -> list[dict[str, Any]]:
    sigs: list[dict[str, Any]] = []
    for side, cond in [(1, cL), (-1, cS)]:
        for i in np.flatnonzero(cond):
            sd = float(sl_arr[i])
            if math.isfinite(sd) and 1.2 <= sd <= 18.5:
                s = {
                    "idx": int(ends[i]),
                    "side": side,
                    "sl_dist": sd,
                    "tp_dist": sd * rr,
                    "max_hold": 420,
                    "tag": tag,
                }
                if be_r is not None:
                    s["be_trigger_r"] = be_r
                sigs.append(s)
    return sigs


def build_tf_signals(data: E.MarketData, tf_min: int, h1: dict, h4: dict, d1: dict, vwap_m1: np.ndarray,
                     h1_e20_r: np.ndarray, h1_e50_r: np.ndarray, h4_e10_r: np.ndarray, h4_e30_r: np.ndarray,
                     d1_dz20_r: np.ndarray) -> dict[str, list[dict[str, Any]]]:
    """Generate 8 strategy families natively on execution timeframe `tf_min` (1, 5, 15, 30, 60)."""
    if tf_min == 1:
        o, h, l, c = data.open, data.high, data.low, data.close
        tv = data.tv.astype(np.float64)
        ends = np.arange(len(data.time), dtype=np.int64)
    else:
        b = data.resample(tf_min)
        o, h, l, c = b["open"], b["high"], b["low"], b["close"]
        tv = b["tv"].astype(np.float64)
        ends = b["ends"]

    n = len(c)
    day_id = data.day_id[ends]
    mod = data.min_of_day[ends]
    hr = (mod // 60).astype(np.int32)
    sp = np.maximum(data.spread_usd[ends], 0.15)
    vwap = vwap_m1[ends]

    # Lookback scaling so 24-hour ATR baseline and ~4h TV z-score stay physically equivalent across TFs
    bars_24h = max(24, min(600, int(round(1440 / tf_min))))
    bars_tv = max(20, min(120, int(round(240 / tf_min))))
    # Scale SL ATR multiplier gently for larger candles so stop stays realistic under $200 cap
    sl_atr_mult = {1: 3.5, 5: 2.0, 15: 1.5, 30: 1.25, 60: 1.0}[tf_min]
    sl_cap = {1: 8.5, 5: 10.5, 15: 14.0, 30: 16.0, 60: 18.0}[tf_min]

    atr14 = E.atr(h, l, c, 14)
    atr_base = E.atr(h, l, c, bars_24h)
    atrr = atr14 / np.maximum(atr_base, 1e-6)
    ema8 = E.ema(c, 8)
    ema20 = E.ema(c, 20)
    ema50 = E.ema(c, 50)
    rsi14 = E.rsi(c, 14)
    bb_mid = E.sma(c, 20)
    bb_sd = E.rolling_std(c, 20)
    bb_up = bb_mid + 2.2 * bb_sd
    bb_dn = bb_mid - 2.2 * bb_sd
    tv_z = (tv - E.sma(tv, bars_tv)) / np.maximum(E.rolling_std(tv, bars_tv), 1.0)
    rng = np.maximum(h - l, 1e-6)
    body = (c - o) / rng
    prev_c, prev_l, prev_h = _shift1(c), _shift1(l), _shift1(h)
    p20_h = _prev_max(h, 20)
    p20_l = _prev_min(l, 20)
    st_dir = _supertrend(h, l, c, 10, 3.0)
    prev_st = np.roll(st_dir, 1)
    prev_st[0] = 0

    # Strictly closed H1 / H4 / D1 alignment
    h1_e20 = _safe_map(h1_e20_r, h1["closed_idx"][ends])
    h1_e50 = _safe_map(h1_e50_r, h1["closed_idx"][ends])
    h1_dir = np.where(h1_e20 > h1_e50, 1, np.where(h1_e20 < h1_e50, -1, 0))
    h4_e10 = _safe_map(h4_e10_r, h4["closed_idx"][ends])
    h4_e30 = _safe_map(h4_e30_r, h4["closed_idx"][ends])
    h4_dir = np.where(h4_e10 > h4_e30, 1, np.where(h4_e10 < h4_e30, -1, 0))
    pdh = _safe_map(d1["high"], d1["closed_idx"][ends])
    pdl = _safe_map(d1["low"], d1["closed_idx"][ends])
    dz20 = _safe_map(d1_dz20_r, d1["closed_idx"][ends])

    # Causal DayOpen + London 07-12 UTC H/L
    d_ch = np.empty(n, dtype=bool)
    d_ch[0] = True
    d_ch[1:] = day_id[1:] != day_id[:-1]
    d_st = np.flatnonzero(d_ch)
    d_en = np.append(d_st[1:], n)
    day_open = np.full(n, np.nan)
    lon_h = np.full(n, np.nan)
    lon_l = np.full(n, np.nan)
    for s, e in zip(d_st, d_en):
        day_open[s:e] = o[s]
        mods = mod[s:e]
        lm = (mods >= 420) & (mods < 720)
        if np.any(lm):
            post = mods >= 720
            lon_h[s:e][post] = np.max(h[s:e][lm])
            lon_l[s:e][post] = np.min(l[s:e][lm])

    gate_L = (~(dz20 < -0.08)) | (h4_dir == 1)
    gate_S = (~(dz20 > 0.08)) | (h4_dir == -1)
    hr_ok = (hr >= 0) & (hr < 19)
    sl_std = np.clip(sl_atr_mult * atr14, 2.5, sl_cap)
    sp8 = (sl_std / sp) >= 8.0
    sp10 = (sl_std / sp) >= 10.0

    # 1. PB_EMA20 (Trend Pullback Reclaim)
    pb_L = hr_ok & sp8 & gate_L & (h1_dir == 1) & (c > day_open) & (c > vwap) & (atrr >= 1.05) & ((l <= ema20) | (prev_l <= ema20)) & (c > ema8) & (body > 0.45)
    pb_S = hr_ok & sp8 & gate_S & (h1_dir == -1) & (c < day_open) & (c < vwap) & (atrr >= 1.05) & ((h >= ema20) | (prev_h >= ema20)) & (c < ema8) & (body < -0.45)

    # 2. VolExp_TV (Volume + Volatility Impulse)
    ve_L = hr_ok & sp10 & gate_L & (h1_dir == 1) & (c > day_open) & (c > vwap) & (atrr >= 1.10) & (tv_z > 0.8) & (body > 0.55)
    ve_S = hr_ok & sp10 & gate_S & (h1_dir == -1) & (c < day_open) & (c < vwap) & (atrr >= 1.10) & (tv_z > 0.8) & (body < -0.55)

    # 3. LonPD_BO (London + Prior Day H/L Breakout)
    bo_L = hr_ok & sp10 & gate_L & (h1_dir == 1) & (c > day_open) & (c > vwap) & (((hr >= 12) & (hr <= 16) & (c > lon_h) & (prev_c <= lon_h)) | ((c > pdh) & (prev_c <= pdh)))
    bo_S = hr_ok & sp10 & gate_S & (h1_dir == -1) & (c < day_open) & (c < vwap) & (((hr >= 12) & (hr <= 16) & (c < lon_l) & (prev_c >= lon_l)) | ((c < pdl) & (prev_c >= pdl)))

    # 4. Liq_Sweep (20-Bar Micro/Macro Liquidity Sweep & Reclaim)
    sw_L = hr_ok & sp10 & gate_L & (h1_dir == 1) & (c > day_open) & (c > vwap) & (atrr >= 1.00) & (l < p20_l) & (c > p20_l) & (body > 0.35)
    sw_S = hr_ok & sp10 & gate_S & (h1_dir == -1) & (c < day_open) & (c < vwap) & (atrr >= 1.00) & (h > p20_h) & (c < p20_h) & (body < -0.35)

    # 5. VWAP_Reclaim (Institutional VWAP Cross & Reclaim into H4 Trend)
    vw_L = hr_ok & sp8 & (h4_dir == 1) & (c > vwap) & (prev_c <= vwap) & (c > ema20) & (body > 0.35)
    vw_S = hr_ok & sp8 & (h4_dir == -1) & (c < vwap) & (prev_c >= vwap) & (c < ema20) & (body < -0.35)

    # 6. SuperTrend Flip (Viral YouTube Benchmark)
    st_L = hr_ok & sp8 & (st_dir == 1) & (prev_st == -1) & (c > ema50)
    st_S = hr_ok & sp8 & (st_dir == -1) & (prev_st == 1) & (c < ema50)

    # 7. BB_RSI_MR (Bollinger 2.2 + RSI Mean Reversion Benchmark)
    mr_L = hr_ok & sp8 & (l <= bb_dn) & (c > bb_dn) & (rsi14 < 35.0) & (body > 0.20)
    mr_S = hr_ok & sp8 & (h >= bb_up) & (c < bb_up) & (rsi14 > 65.0) & (body < -0.20)

    out = {
        "PB_EMA20":     _pack_sigs(ends, pb_L, pb_S, sl_std, 2.2, 1.3, f"TF{tf_min}_PB"),
        "VolExp_TV":    _pack_sigs(ends, ve_L, ve_S, sl_std, 2.2, 1.3, f"TF{tf_min}_VE"),
        "LonPD_BO":     _pack_sigs(ends, bo_L, bo_S, sl_std, 2.2, 1.3, f"TF{tf_min}_BO"),
        "Liq_Sweep":    _pack_sigs(ends, sw_L, sw_S, sl_std, 2.2, 1.3, f"TF{tf_min}_SW"),
        "VWAP_Reclaim": _pack_sigs(ends, vw_L, vw_S, sl_std, 2.2, 1.3, f"TF{tf_min}_VW"),
        "SuperTrend":   _pack_sigs(ends, st_L, st_S, sl_std, 2.2, None, f"TF{tf_min}_ST"),
        "BB_RSI_MR":    _pack_sigs(ends, mr_L, mr_S, sl_std, 2.0, None, f"TF{tf_min}_MR"),
    }
    # 8. Single-TF Quad Fusion (all 4 Champion engines running on THIS single TF)
    quad = out["PB_EMA20"] + out["VolExp_TV"] + out["LonPD_BO"] + out["Liq_Sweep"]
    quad.sort(key=lambda s: s["idx"])
    out["Quad_Fusion"] = quad
    return out


def _slim(res: dict[str, Any]) -> dict[str, Any]:
    return {
        "trades": res["trades"],
        "tpd": res["trades_per_day"],
        "wr": res["win_rate"],
        "pf": res["profit_factor"],
        "net": res["net_usd"],
        "ret_pct": res["return_pct"],
        "dd": res["max_dd_pct"],
        "sharpe": res["sharpe_daily"],
        "mo_pos": res["profitable_months"],
        "mo_tot": res["total_months"],
        "wd": res["worst_day_usd"],
    }


def main():
    t0 = time.perf_counter()
    data = E.MarketData.load("xauusd_1m_2024_2026.npz")
    h1 = data.resample(60)
    h4 = data.resample(240)
    d1 = data.resample(1440)
    vwap_m1 = E.daily_vwap(data)

    h1_e20_r = E.ema(h1["close"], 20)
    h1_e50_r = E.ema(h1["close"], 50)
    h4_e10_r = E.ema(h4["close"], 10)
    h4_e30_r = E.ema(h4["close"], 30)
    d1_intra = d1["close"] - d1["open"]
    d1_vr20 = E.sma(np.maximum(d1["high"] - d1["low"], 1e-6), 20)
    d1_dz20_r = np.full(len(d1_intra), np.nan)
    for i in range(20, len(d1_intra)):
        d1_dz20_r[i] = float(np.mean(d1_intra[i - 19:i + 1])) / max(1e-6, float(d1_vr20[i]))

    ts = lambda y, m, d: int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())
    t26a, t26b = ts(2026, 1, 1), ts(2027, 1, 1)
    t25a, t25b = ts(2025, 1, 1), ts(2026, 1, 1)

    tfs = [(1, "M1"), (5, "M5"), (15, "M15"), (30, "M30"), (60, "H1")]
    archetypes = ["Quad_Fusion", "PB_EMA20", "VolExp_TV", "LonPD_BO", "Liq_Sweep", "VWAP_Reclaim", "SuperTrend", "BB_RSI_MR"]
    matrix: dict[str, dict[str, Any]] = {a: {} for a in archetypes}

    for tf_min, tf_lbl in tfs:
        sigs_map = build_tf_signals(data, tf_min, h1, h4, d1, vwap_m1, h1_e20_r, h1_e50_r, h4_e10_r, h4_e30_r, d1_dz20_r)
        print(f"\n=== TIMEFRAME: {tf_lbl} ===")
        for arch in archetypes:
            sigs = sigs_map[arch]
            r26 = E.simulate_signals(data, sigs, t26a, t26b, E.BASE_COST)
            r26s = E.simulate_signals(data, sigs, t26a, t26b, E.STRESS_COST)
            r25 = E.simulate_signals(data, sigs, t25a, t25b, E.BASE_COST)
            cell = {
                "2026_base": _slim(r26),
                "2026_stress": _slim(r26s),
                "2025_base": _slim(r25),
            }
            matrix[arch][tf_lbl] = cell
            b = cell["2026_base"]
            print(
                f"  {arch:14s} | T={b['trades']:4d} ({b['tpd']:4.2f}/d) | WR={b['wr']:5.1f}% | PF={b['pf']:5.3f} | "
                f"Net=${b['net']:+9.2f} | DD={b['dd']:5.1f}% | Mo={b['mo_pos']:2d}/12 | StrPF={cell['2026_stress']['pf']:5.3f} | 25PF={cell['2025_base']['pf']:5.3f}"
            )

    # Also evaluate Certified Multi-TF Champion (M1+M5+H1+H4) in the exact same structure
    champ_sigs = CS.generate_champion_signals(data, CS.CHAMPION_DEFAULT)
    c26 = E.simulate_signals(data, champ_sigs, t26a, t26b, E.BASE_COST)
    c26s = E.simulate_signals(data, champ_sigs, t26a, t26b, E.STRESS_COST)
    c25 = E.simulate_signals(data, champ_sigs, t25a, t25b, E.BASE_COST)
    matrix["Quad_Fusion"]["Multi-TF"] = {
        "2026_base": _slim(c26),
        "2026_stress": _slim(c26s),
        "2025_base": _slim(c25),
    }

    # Find best archetype per timeframe (requiring >= 25 trades to avoid 5-trade noise)
    best_by_tf = {}
    for _, tf_lbl in tfs:
        cands = []
        for arch in archetypes:
            b = matrix[arch][tf_lbl]["2026_base"]
            s = matrix[arch][tf_lbl]["2026_stress"]
            y25 = matrix[arch][tf_lbl]["2025_base"]
            if b["trades"] >= 25:
                # Composite score: Net + PF robustness + Stress + 2025 OOS - DD penalty
                score = b["net"] + 1500.0 * (b["pf"] - 1.0) + 1000.0 * (s["pf"] - 1.0) + 800.0 * (y25["pf"] - 1.0) - 80.0 * b["dd"]
                cands.append((score, arch, matrix[arch][tf_lbl]))
        cands.sort(key=lambda x: x[0], reverse=True)
        if cands:
            best_by_tf[tf_lbl] = {"best_archetype": cands[0][1], "runner_up": cands[1][1] if len(cands) > 1 else None, "metrics": cands[0][2]}

    out = {
        "generated_utc": dt.datetime.now(UTC).isoformat(),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "timeframes": ["M1", "M5", "M15", "M30", "H1", "Multi-TF"],
        "archetypes": archetypes,
        "matrix": matrix,
        "best_by_tf": best_by_tf,
    }
    OUT_JSON.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nSaved Timeframe Matrix -> {OUT_JSON} ({out['elapsed_sec']}s)")


if __name__ == "__main__":
    main()
