"""
Agent 4: Regime-Adaptive & Statistical Edge Discovery Agent
===========================================================
Step 1: Causal Statistical Microstructure Edge Scan (2025 Discovery -> 2024, 2026 H1, 2026 H2 Validation)
Step 2: 6 Regime-Adaptive & Multi-Engine Portfolio Strategies (Zero Look-Ahead, Prefix-Invariance Audited)

Account & Risk Specs (enforced by engine.py):
  - Capital: $5,000 | Lot: 0.10 ($10/$1 move) | Max Loss Cap: 4% ($200/trade & daily)
  - Min RR >= 1:2 | Target >= 2.0 quality trades/day | Base & Stress Cost evaluation

Outputs:
  - research/xau-2026-swarm/results/adaptive_results.json
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

SWARM_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SWARM_DIR))
import engine

UTC = dt.timezone.utc
RESULTS_PATH = SWARM_DIR / "results" / "adaptive_results.json"


def ts(y: int, m: int, d: int) -> int:
    return int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())


def shift1(arr: np.ndarray) -> np.ndarray:
    out = np.empty_like(arr, dtype=np.float64)
    out[0] = np.nan
    out[1:] = arr[:-1]
    return out


def fast_prev_max(arr: np.ndarray, w: int) -> np.ndarray:
    """Strictly causal rolling max of the previous w bars (excludes current bar)."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > w:
        out[w:] = sliding_window_view(arr[:-1], w).max(axis=1)
    return out


def fast_prev_min(arr: np.ndarray, w: int) -> np.ndarray:
    """Strictly causal rolling min of the previous w bars (excludes current bar)."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > w:
        out[w:] = sliding_window_view(arr[:-1], w).min(axis=1)
    return out


def kaufman_er(close: np.ndarray, length: int = 16) -> np.ndarray:
    """Strictly causal Kaufman Efficiency Ratio in [0, 1]."""
    n = len(close)
    out = np.full(n, np.nan, dtype=np.float64)
    if n <= length:
        return out
    diff = np.abs(np.diff(close, prepend=close[0]))
    cs = np.cumsum(np.insert(diff, 0, 0.0))
    vol = cs[length + 1:] - cs[1:-length]
    change = np.abs(close[length:] - close[:-length])
    out[length:] = np.where(vol > 1e-9, change / vol, 0.0)
    return out


def safe_htf_map(htf_arr: np.ndarray, closed_idx: np.ndarray, fill: float = np.nan) -> np.ndarray:
    """Map strictly closed HTF values to lower timeframe indices, setting unclosed (-1) to fill."""
    valid = closed_idx >= 0
    out = np.full(len(closed_idx), fill, dtype=np.float64)
    out[valid] = htf_arr[closed_idx[valid]]
    return out


# =============================================================================
# PRECOMPUTE ALL CAUSAL MULTI-TIMEFRAME FEATURES (ZERO LOOK-AHEAD)
# =============================================================================

def compute_features(data: engine.MarketData) -> dict[str, Any]:
    """Compute all strictly causal M1, M5, M15, H1, H4, D1, VWAP, and Session features."""
    m5 = data.resample(5)
    m15 = data.resample(15)
    h1 = data.resample(60)
    h4 = data.resample(240)
    d1 = data.resample(1440)
    vwap_m1 = engine.daily_vwap(data)

    # M5 core indicators
    m5_o, m5_h, m5_l, m5_c = m5["open"], m5["high"], m5["low"], m5["close"]
    m5_tv = m5["tv"].astype(np.float64)
    m5_ends = m5["ends"]
    m5_time = data.time[m5_ends]
    m5_day = data.day_id[m5_ends]
    m5_mod = data.min_of_day[m5_ends]
    m5_hr = (m5_mod // 60).astype(np.int32)
    m5_sp = np.maximum(data.spread_usd[m5_ends], engine.BASE_COST.spread_floor_usd)
    m5_vwap = vwap_m1[m5_ends]

    m5_atr14 = engine.atr(m5_h, m5_l, m5_c, 14)
    m5_atr288 = engine.atr(m5_h, m5_l, m5_c, 288)
    m5_atr_ratio = m5_atr14 / np.maximum(m5_atr288, 1e-6)
    m5_ema8 = engine.ema(m5_c, 8)
    m5_ema20 = engine.ema(m5_c, 20)
    m5_ema50 = engine.ema(m5_c, 50)
    m5_sma20 = engine.sma(m5_c, 20)
    m5_std20 = engine.rolling_std(m5_c, 20)
    m5_bb_z = (m5_c - m5_sma20) / np.maximum(m5_std20, 1e-6)
    m5_tv_ma = engine.sma(m5_tv, 48)
    m5_tv_sd = engine.rolling_std(m5_tv, 48)
    m5_tv_z = (m5_tv - m5_tv_ma) / np.maximum(m5_tv_sd, 1.0)
    m5_rng = np.maximum(m5_h - m5_l, 1e-6)
    m5_body = (m5_c - m5_o) / m5_rng
    m5_lwick = (np.minimum(m5_o, m5_c) - m5_l) / m5_rng
    m5_uwick = (m5_h - np.maximum(m5_o, m5_c)) / m5_rng
    m5_ret1 = np.diff(m5_c, prepend=m5_c[0])
    m5_z1 = m5_ret1 / np.maximum(m5_atr14, 1e-6)
    m5_ret3 = np.concatenate([[0.0, 0.0, 0.0], m5_c[3:] - m5_c[:-3]]) if len(m5_c) >= 3 else np.zeros_like(m5_c)
    m5_z3 = m5_ret3 / np.maximum(m5_atr14, 1e-6)

    prev_c = shift1(m5_c)
    prev_l = shift1(m5_l)
    prev_h = shift1(m5_h)
    m5_p12_h = fast_prev_max(m5_h, 12)
    m5_p12_l = fast_prev_min(m5_l, 12)
    m5_p24_h = fast_prev_max(m5_h, 24)
    m5_p24_l = fast_prev_min(m5_l, 24)

    # HTF raw series
    m15_e20_r = engine.ema(m15["close"], 20)
    m15_e50_r = engine.ema(m15["close"], 50)
    m15_adx_r, _, _ = engine.adx_di(m15["high"], m15["low"], m15["close"], 14)
    m15_er_r = kaufman_er(m15["close"], 16)

    h1_e20_r = engine.ema(h1["close"], 20)
    h1_e50_r = engine.ema(h1["close"], 50)
    h1_adx_r, _, _ = engine.adx_di(h1["high"], h1["low"], h1["close"], 14)
    h1_er_r = kaufman_er(h1["close"], 12)

    h4_e10_r = engine.ema(h4["close"], 10)
    h4_e30_r = engine.ema(h4["close"], 30)

    d1_e5_r = engine.ema(d1["close"], 5)
    d1_e20_r = engine.ema(d1["close"], 20)

    # Strictly causal 20-day rolling daily statistics (computed on CLOSED D1 bars)
    d1_intra = d1["close"] - d1["open"]
    d1_rng = np.maximum(d1["high"] - d1["low"], 1e-6)
    d1_vr20 = engine.sma(d1_rng, 20)
    d1_dz20_r = np.full(len(d1_intra), np.nan, dtype=np.float64)
    d1_ac20_r = np.full(len(d1_intra), np.nan, dtype=np.float64)
    for i in range(20, len(d1_intra)):
        w20 = d1_intra[i - 19:i + 1]
        d1_dz20_r[i] = np.mean(w20) / max(1e-6, d1_vr20[i])
        x, y = w20[:-1], w20[1:]
        if np.std(x) > 1e-6 and np.std(y) > 1e-6:
            d1_ac20_r[i] = np.corrcoef(x, y)[0, 1]

    # Map strictly closed HTF indicators onto M5 ends
    m15_ci_m5 = m15["closed_idx"][m5_ends]
    h1_ci_m5 = h1["closed_idx"][m5_ends]
    h4_ci_m5 = h4["closed_idx"][m5_ends]
    d1_ci_m5 = d1["closed_idx"][m5_ends]

    m15_e20 = safe_htf_map(m15_e20_r, m15_ci_m5)
    m15_e50 = safe_htf_map(m15_e50_r, m15_ci_m5)
    m15_adx = safe_htf_map(m15_adx_r, m15_ci_m5)
    m15_er = safe_htf_map(m15_er_r, m15_ci_m5)
    m15_dir = np.where(m15_e20 > m15_e50, 1, np.where(m15_e20 < m15_e50, -1, 0))

    h1_e20 = safe_htf_map(h1_e20_r, h1_ci_m5)
    h1_e50 = safe_htf_map(h1_e50_r, h1_ci_m5)
    h1_adx = safe_htf_map(h1_adx_r, h1_ci_m5)
    h1_er = safe_htf_map(h1_er_r, h1_ci_m5)
    h1_dir = np.where(h1_e20 > h1_e50, 1, np.where(h1_e20 < h1_e50, -1, 0))

    h4_e10 = safe_htf_map(h4_e10_r, h4_ci_m5)
    h4_e30 = safe_htf_map(h4_e30_r, h4_ci_m5)
    h4_dir = np.where(h4_e10 > h4_e30, 1, np.where(h4_e10 < h4_e30, -1, 0))

    d1_e5 = safe_htf_map(d1_e5_r, d1_ci_m5)
    d1_e20 = safe_htf_map(d1_e20_r, d1_ci_m5)
    d1_dir = np.where(d1_e5 > d1_e20, 1, np.where(d1_e5 < d1_e20, -1, 0))
    pdh = safe_htf_map(d1["high"], d1_ci_m5)
    pdl = safe_htf_map(d1["low"], d1_ci_m5)
    drift_z20 = safe_htf_map(d1_dz20_r, d1_ci_m5)
    ac20 = safe_htf_map(d1_ac20_r, d1_ci_m5)

    # Strictly causal intraday session levels on M5 (Day Open, Asia 00-06, London 07-11)
    d_ch = np.empty(len(m5_day), dtype=bool)
    d_ch[0] = True
    d_ch[1:] = m5_day[1:] != m5_day[:-1]
    d_st = np.flatnonzero(d_ch)
    d_en = np.append(d_st[1:], len(m5_day))

    day_open = np.full(len(m5_c), np.nan, dtype=np.float64)
    asia_h = np.full(len(m5_c), np.nan, dtype=np.float64)
    asia_l = np.full(len(m5_c), np.nan, dtype=np.float64)
    lon_h = np.full(len(m5_c), np.nan, dtype=np.float64)
    lon_l = np.full(len(m5_c), np.nan, dtype=np.float64)

    for s, e in zip(d_st, d_en):
        day_open[s:e] = m5_o[s]
        mods = m5_mod[s:e]
        am = mods < 7 * 60
        if np.any(am):
            post_a = mods >= 7 * 60
            asia_h[s:e][post_a] = np.max(m5_h[s:e][am])
            asia_l[s:e][post_a] = np.min(m5_l[s:e][am])
        lm = (mods >= 7 * 60) & (mods < 12 * 60)
        if np.any(lm):
            post_l = mods >= 12 * 60
            lon_h[s:e][post_l] = np.max(m5_h[s:e][lm])
            lon_l[s:e][post_l] = np.min(m5_l[s:e][lm])

    # Strictly causal M1 features for High-Freq Micro-Sweep Engine
    m1_p20_h = fast_prev_max(data.high, 20)
    m1_p20_l = fast_prev_min(data.low, 20)
    m1_m5_ci = m5["closed_idx"]
    m1_h1_ci = h1["closed_idx"]
    m1_h4_ci = h4["closed_idx"]
    m1_d1_ci = d1["closed_idx"]

    m1_h1_e20 = safe_htf_map(h1_e20_r, m1_h1_ci)
    m1_h1_e50 = safe_htf_map(h1_e50_r, m1_h1_ci)
    m1_h1_dir = np.where(m1_h1_e20 > m1_h1_e50, 1, np.where(m1_h1_e20 < m1_h1_e50, -1, 0))
    m1_h4_e10 = safe_htf_map(h4_e10_r, m1_h4_ci)
    m1_h4_e30 = safe_htf_map(h4_e30_r, m1_h4_ci)
    m1_h4_dir = np.where(m1_h4_e10 > m1_h4_e30, 1, np.where(m1_h4_e10 < m1_h4_e30, -1, 0))
    m1_m5_atr = safe_htf_map(m5_atr14, m1_m5_ci)
    m1_m5_atrr = safe_htf_map(m5_atr_ratio, m1_m5_ci)
    m1_dz20 = safe_htf_map(d1_dz20_r, m1_d1_ci)
    m1_ac20 = safe_htf_map(d1_ac20_r, m1_d1_ci)
    m1_hr = (data.min_of_day // 60).astype(np.int32)
    m1_sp = np.maximum(data.spread_usd, engine.BASE_COST.spread_floor_usd)
    m1_rng = np.maximum(data.high - data.low, 1e-6)
    m1_body = (data.close - data.open) / m1_rng

    m1_dch = np.empty(len(data.day_id), dtype=bool)
    m1_dch[0] = True
    m1_dch[1:] = data.day_id[1:] != data.day_id[:-1]
    m1_dst = np.flatnonzero(m1_dch)
    m1_den = np.append(m1_dst[1:], len(data.day_id))
    m1_day_open = np.empty(len(data.open), dtype=np.float64)
    for s, e in zip(m1_dst, m1_den):
        m1_day_open[s:e] = data.open[s]

    return {
        "m5": m5, "m15": m15, "h1": h1, "h4": h4, "d1": d1, "vwap_m1": vwap_m1,
        "m5_o": m5_o, "m5_h": m5_h, "m5_l": m5_l, "m5_c": m5_c, "m5_ends": m5_ends,
        "m5_time": m5_time, "m5_day": m5_day, "m5_mod": m5_mod, "m5_hr": m5_hr,
        "m5_sp": m5_sp, "m5_vwap": m5_vwap, "m5_atr14": m5_atr14, "m5_atr288": m5_atr288,
        "m5_atr_ratio": m5_atr_ratio, "m5_ema8": m5_ema8, "m5_ema20": m5_ema20, "m5_ema50": m5_ema50,
        "m5_bb_z": m5_bb_z, "m5_tv_z": m5_tv_z, "m5_rng": m5_rng, "m5_body": m5_body,
        "m5_lwick": m5_lwick, "m5_uwick": m5_uwick, "m5_z1": m5_z1, "m5_z3": m5_z3,
        "prev_c": prev_c, "prev_l": prev_l, "prev_h": prev_h,
        "m5_p12_h": m5_p12_h, "m5_p12_l": m5_p12_l, "m5_p24_h": m5_p24_h, "m5_p24_l": m5_p24_l,
        "m15_dir": m15_dir, "m15_adx": m15_adx, "m15_er": m15_er,
        "h1_dir": h1_dir, "h1_adx": h1_adx, "h1_er": h1_er,
        "h4_dir": h4_dir, "d1_dir": d1_dir, "pdh": pdh, "pdl": pdl,
        "drift_z20": drift_z20, "ac20": ac20,
        "day_open": day_open, "asia_h": asia_h, "asia_l": asia_l, "lon_h": lon_h, "lon_l": lon_l,
        "m1_p20_h": m1_p20_h, "m1_p20_l": m1_p20_l, "m1_h1_dir": m1_h1_dir, "m1_h4_dir": m1_h4_dir,
        "m1_m5_atr": m1_m5_atr, "m1_m5_atrr": m1_m5_atrr, "m1_dz20": m1_dz20, "m1_ac20": m1_ac20,
        "m1_hr": m1_hr, "m1_sp": m1_sp, "m1_body": m1_body, "m1_day_open": m1_day_open,
    }


# =============================================================================
# STEP 1: CAUSAL STATISTICAL MICROSTRUCTURE EDGE SCAN
# =============================================================================

def compute_barrier_outcomes(
    data: engine.MarketData,
    eval_m1_idx: np.ndarray,
    sl_dists: np.ndarray,
    rr: float = 2.0,
    max_hold: int = 360,
    cost: engine.CostModel = engine.BASE_COST,
):
    """Exact 1m barrier resolution matching engine.py (conservative SL-first, spread+slip+comm, EOD flat)."""
    n = len(data.time)
    m = len(eval_m1_idx)
    long_win = np.zeros(m, dtype=np.int8)
    short_win = np.zeros(m, dtype=np.int8)
    long_r = np.full(m, np.nan, dtype=np.float64)
    short_r = np.full(m, np.nan, dtype=np.float64)

    eff_sp_all = np.maximum(data.spread_usd, cost.spread_floor_usd) + cost.spread_add_usd
    slip = cost.slip_per_side_usd
    dpm = 10.0
    comm = cost.commission_rt_usd

    chunk = 4000
    offsets = np.arange(0, max_hold + 1, dtype=np.int64)

    for s0 in range(0, m, chunk):
        s1 = min(m, s0 + chunk)
        s_idx = eval_m1_idx[s0:s1]
        e_idx = s_idx + 1
        e_safe = np.minimum(e_idx, n - 1)
        sl_d = sl_dists[s0:s1]

        valid = (
            (e_idx < n - 2)
            & np.isfinite(sl_d)
            & (sl_d >= 1.0)
            & (sl_d <= 19.0)
            & (data.min_of_day[e_safe] < 20 * 60 + 35)
        )
        raw_sp = np.maximum(data.spread_usd[s_idx], data.spread_usd[e_safe])
        eff_sp = np.maximum(raw_sp, cost.spread_floor_usd) + cost.spread_add_usd
        valid &= (eff_sp <= cost.spread_cap_entry_usd)
        if not np.any(valid):
            continue

        vi = np.flatnonzero(valid)
        ev = e_idx[vi]
        sld = sl_d[vi]
        tpd = sld * rr
        esp = eff_sp[vi]
        d0 = data.day_id[ev]
        bid_o = data.open[ev]

        idx_mat = np.minimum(ev[:, None] + offsets[None, :], n - 1)
        H_mat = data.high[idx_mat]
        L_mat = data.low[idx_mat]
        O_mat = data.open[idx_mat]
        C_mat = data.close[idx_mat]
        SP_mat = eff_sp_all[idx_mat]
        DAY_mat = data.day_id[idx_mat]
        MOD_mat = data.min_of_day[idx_mat]

        eod_mask = (DAY_mat != d0[:, None]) | (MOD_mat >= 20 * 60 + 45)
        eod_mask[:, 0] = False
        any_eod = np.any(eod_mask, axis=1)
        first_eod = np.where(any_eod, np.argmax(eod_mask, axis=1), max_hold + 1)
        eod_k = np.minimum(first_eod, max_hold)
        row_idx = np.arange(len(vi))
        planned_loss = (sld + slip) * dpm + comm

        # LONG
        entry_L = bid_o + esp + slip
        sl_L = entry_L - sld
        tp_L = entry_L + tpd
        hit_sl_L = L_mat <= sl_L[:, None]
        hit_tp_L = H_mat >= tp_L[:, None]
        first_sl_L = np.where(np.any(hit_sl_L, axis=1), np.argmax(hit_sl_L, axis=1), max_hold + 2)
        first_tp_L = np.where(np.any(hit_tp_L, axis=1), np.argmax(hit_tp_L, axis=1), max_hold + 2)
        is_tp_L = (first_tp_L < first_sl_L) & (first_tp_L < first_eod)
        is_sl_L = (first_sl_L <= first_tp_L) & (first_sl_L < first_eod)
        is_eod_L = (~is_tp_L) & (~is_sl_L) & (first_eod <= max_hold)
        is_time_L = (~is_tp_L) & (~is_sl_L) & (~is_eod_L)

        pnl_L = np.empty(len(vi), dtype=np.float64)
        pnl_L[is_tp_L] = tpd[is_tp_L] * dpm - comm
        sl_o_L = O_mat[row_idx, np.minimum(first_sl_L, max_hold)]
        fill_sl_L = np.where(first_sl_L > 0, np.minimum(sl_o_L, sl_L), sl_L) - slip
        pnl_L[is_sl_L] = (fill_sl_L[is_sl_L] - entry_L[is_sl_L]) * dpm - comm
        pnl_L[is_eod_L] = (O_mat[row_idx, eod_k][is_eod_L] - slip - entry_L[is_eod_L]) * dpm - comm
        pnl_L[is_time_L] = (C_mat[:, -1][is_time_L] - slip - entry_L[is_time_L]) * dpm - comm
        long_win[s0 + vi] = (pnl_L > 0).astype(np.int8)
        long_r[s0 + vi] = pnl_L / planned_loss

        # SHORT
        entry_S = bid_o - slip
        sl_S = entry_S + sld
        tp_S = entry_S - tpd
        ask_H = H_mat + SP_mat
        ask_L = L_mat + SP_mat
        ask_O = O_mat + SP_mat
        ask_C = C_mat + SP_mat
        hit_sl_S = ask_H >= sl_S[:, None]
        hit_tp_S = ask_L <= tp_S[:, None]
        first_sl_S = np.where(np.any(hit_sl_S, axis=1), np.argmax(hit_sl_S, axis=1), max_hold + 2)
        first_tp_S = np.where(np.any(hit_tp_S, axis=1), np.argmax(hit_tp_S, axis=1), max_hold + 2)
        is_tp_S = (first_tp_S < first_sl_S) & (first_tp_S < first_eod)
        is_sl_S = (first_sl_S <= first_tp_S) & (first_sl_S < first_eod)
        is_eod_S = (~is_tp_S) & (~is_sl_S) & (first_eod <= max_hold)
        is_time_S = (~is_tp_S) & (~is_sl_S) & (~is_eod_S)

        pnl_S = np.empty(len(vi), dtype=np.float64)
        pnl_S[is_tp_S] = tpd[is_tp_S] * dpm - comm
        sl_ao_S = ask_O[row_idx, np.minimum(first_sl_S, max_hold)]
        fill_sl_S = np.where(first_sl_S > 0, np.maximum(sl_ao_S, sl_S), sl_S) + slip
        pnl_S[is_sl_S] = (entry_S[is_sl_S] - fill_sl_S[is_sl_S]) * dpm - comm
        pnl_S[is_eod_S] = (entry_S[is_eod_S] - (ask_O[row_idx, eod_k][is_eod_S] + slip)) * dpm - comm
        pnl_S[is_time_S] = (entry_S[is_time_S] - (ask_C[:, -1][is_time_S] + slip)) * dpm - comm
        short_win[s0 + vi] = (pnl_S > 0).astype(np.int8)
        short_r[s0 + vi] = pnl_S / planned_loss

    return long_win, long_r, short_win, short_r


def run_step1_edge_scan(data: engine.MarketData, f: dict[str, Any]) -> dict[str, Any]:
    """Run causal microstructure edge scan on 2025 discovery & compare with 2024, 2026 H1, 2026 H2."""
    periods = {
        "2024": (ts(2024, 1, 1), ts(2025, 1, 1)),
        "2025": (ts(2025, 1, 1), ts(2026, 1, 1)),
        "2026_H1": (ts(2026, 1, 1), ts(2026, 7, 1)),
        "2026_H2": (ts(2026, 7, 1), ts(2027, 1, 1)),
    }

    # 1. Market regime & intraday vs overnight decomposition
    regime_summary = {}
    uniq_days, d_st = np.unique(data.day_id, return_index=True)
    d_en = np.append(d_st[1:], len(data.time)) - 1
    for pname, (a, b) in periods.items():
        m = (data.time >= a) & (data.time < b)
        c = data.close[m]
        rng = data.high[m] - data.low[m]
        sp = data.spread_usd[m]
        intra_rets, over_rets = [], []
        prev_c_d = None
        for ds, de in zip(d_st, d_en):
            if not (a <= data.time[ds] < b):
                prev_c_d = data.close[de]
                continue
            if de - ds < 300:
                continue
            intra_rets.append(float(data.close[de] - data.open[ds]))
            if prev_c_d is not None:
                over_rets.append(float(data.open[ds] - prev_c_d))
            prev_c_d = data.close[de]
        regime_summary[pname] = {
            "open": round(float(c[0]), 2),
            "close": round(float(c[-1]), 2),
            "ret_pct": round(100.0 * float(c[-1] / c[0] - 1.0), 2),
            "avg_1m_rng_usd": round(float(np.mean(rng)), 3),
            "avg_spread_usd": round(float(np.mean(sp)), 3),
            "sum_intraday_usd": round(float(np.sum(intra_rets)), 1),
            "mean_intraday_usd": round(float(np.mean(intra_rets)), 2),
            "sum_overnight_usd": round(float(np.sum(over_rets)), 1),
        }

    # 2. Exact M1 barrier payoffs at every M5 close (SL = clip(2.0 * M5_ATR14, 2.5, 11.0), RR=2.0 & 2.5)
    sl_scan = np.clip(2.0 * f["m5_atr14"], 2.5, 11.0)
    lw20, lr20, sw20, sr20 = compute_barrier_outcomes(data, f["m5_ends"], sl_scan, rr=2.0, max_hold=360)
    lw25, lr25, sw25, sr25 = compute_barrier_outcomes(data, f["m5_ends"], sl_scan, rr=2.5, max_hold=360)

    m5_time = f["m5_time"]
    m5_hr = f["m5_hr"]
    h1_dir = f["h1_dir"]
    h4_dir = f["h4_dir"]
    d1_dir = f["d1_dir"]
    m5_c = f["m5_c"]
    m5_o = f["m5_o"]
    m5_h = f["m5_h"]
    m5_l = f["m5_l"]
    m5_vwap = f["m5_vwap"]
    day_open = f["day_open"]
    m5_atrr = f["m5_atr_ratio"]
    m5_body = f["m5_body"]
    m5_tv_z = f["m5_tv_z"]
    prev_c, prev_l, prev_h = f["prev_c"], f["prev_l"], f["prev_h"]
    all_ok = np.isfinite(m5_atrr) & (m5_hr < 19) & ((sl_scan / f["m5_sp"]) >= 8.0)

    def score_cond(mask: np.ndarray, side_arr: np.ndarray, rr: str = "2.0") -> dict[str, Any]:
        lr, sr = (lr20, sr20) if rr == "2.0" else (lr25, sr25)
        lw, sw = (lw20, sw20) if rr == "2.0" else (lw25, sw25)
        res_r = np.where(side_arr == 1, lr, np.where(side_arr == -1, sr, np.nan))
        res_w = np.where(side_arr == 1, lw, np.where(side_arr == -1, sw, 0))
        out = {}
        pos_periods = 0
        for pname, (a, b) in periods.items():
            pm = mask & (m5_time >= a) & (m5_time < b) & np.isfinite(res_r) & (side_arr != 0)
            cnt = int(np.sum(pm))
            if cnt < 20:
                out[pname] = {"n": cnt, "wr": None, "e_r": None}
            else:
                er = float(np.mean(res_r[pm]))
                if er > 0:
                    pos_periods += 1
                out[pname] = {"n": cnt, "wr": round(100.0 * float(np.mean(res_w[pm])), 1), "e_r": round(er, 4)}
        out["pos_periods"] = pos_periods
        return out

    # Volatility quartiles computed STRICTLY on 2025 (discovery year!)
    p25_m = all_ok & (m5_time >= ts(2025, 1, 1)) & (m5_time < ts(2026, 1, 1))
    q25, q50, q75 = [float(x) for x in np.nanpercentile(m5_atrr[p25_m], [25, 50, 75])]

    # Key composite anomaly definitions
    flow_dir = np.where((m5_c > day_open) & (m5_c > m5_vwap), 1, np.where((m5_c < day_open) & (m5_c < m5_vwap), -1, 0))
    pb_ema_side = np.where(
        (h1_dir == 1) & (flow_dir == 1) & (m5_atrr >= 1.10) & ((m5_l <= f["m5_ema20"]) | (prev_l <= f["m5_ema20"])) & (m5_c > f["m5_ema8"]) & (m5_body > 0.45), 1,
        np.where((h1_dir == -1) & (flow_dir == -1) & (m5_atrr >= 1.10) & ((m5_h >= f["m5_ema20"]) | (prev_h >= f["m5_ema20"])) & (m5_c < f["m5_ema8"]) & (m5_body < -0.45), -1, 0)
    )
    vol_tv_side = np.where(
        (h1_dir == 1) & (flow_dir == 1) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body > 0.55), 1,
        np.where((h1_dir == -1) & (flow_dir == -1) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body < -0.55), -1, 0)
    )
    lon_pd_side = np.where(
        (h1_dir == 1) & (((m5_hr >= 12) & (m5_hr <= 16) & (m5_c > f["lon_h"]) & (prev_c <= f["lon_h"])) | ((m5_c > f["pdh"]) & (prev_c <= f["pdh"]))), 1,
        np.where((h1_dir == -1) & (((m5_hr >= 12) & (m5_hr <= 16) & (m5_c < f["lon_l"]) & (prev_c >= f["lon_l"])) | ((m5_c < f["pdl"]) & (prev_c >= f["pdl"]))), -1, 0)
    )
    bo12_side = np.where(
        (h1_dir == 1) & (m5_atrr >= 1.15) & (m5_c > f["m5_p12_h"]) & (m5_body > 0.35), 1,
        np.where((h1_dir == -1) & (m5_atrr >= 1.15) & (m5_c < f["m5_p12_l"]) & (m5_body < -0.35), -1, 0)
    )
    chop_bb_side = np.where(
        (f["m15_er"] < 0.25) & (f["m15_adx"] < 22.0) & (f["m5_bb_z"] < -2.0) & (m5_c > m5_o), 1,
        np.where((f["m15_er"] < 0.25) & (f["m15_adx"] < 22.0) & (f["m5_bb_z"] > 2.0) & (m5_c < m5_o), -1, 0)
    )
    blind_fade_side = np.where(f["m5_bb_z"] > 2.2, -1, np.where(f["m5_bb_z"] < -2.2, 1, 0))
    pinbar_side = np.where((f["m5_lwick"] > 0.55) & (m5_c >= m5_o), 1, np.where((f["m5_uwick"] > 0.55) & (m5_c <= m5_o), -1, 0))

    structural_scan = {
        "Unconditional_LONG": score_cond(all_ok, np.ones_like(h1_dir)),
        "Unconditional_SHORT": score_cond(all_ok, -np.ones_like(h1_dir)),
        "With_H1_Trend": score_cond(all_ok, h1_dir),
        "Counter_H1_Trend": score_cond(all_ok, -h1_dir),
        "H1_H4_Aligned": score_cond(all_ok & (h1_dir == h4_dir), h1_dir),
        "H1_H4_Disagree_With_M15": score_cond(all_ok & (h1_dir != h4_dir), f["m15_dir"]),
        "H1_IntradayFlow_Aligned": score_cond(all_ok & (h1_dir == flow_dir), h1_dir),
        "VolQ1_LowVol_WithH1": score_cond(all_ok & (m5_atrr < q25), h1_dir),
        "VolQ2_MedLow_WithH1": score_cond(all_ok & (m5_atrr >= q25) & (m5_atrr < q50), h1_dir),
        "VolQ3_MedHigh_WithH1": score_cond(all_ok & (m5_atrr >= q50) & (m5_atrr < q75), h1_dir),
        "VolQ4_HighVol_WithH1": score_cond(all_ok & (m5_atrr >= q75), h1_dir),
        "VolQ4_HighVol_CounterH1": score_cond(all_ok & (m5_atrr >= q75), -h1_dir),
        "Pullback_EMA20_Flow_VolExp_RR20": score_cond(all_ok, pb_ema_side, "2.0"),
        "Pullback_EMA20_Flow_VolExp_RR25": score_cond(all_ok, pb_ema_side, "2.5"),
        "VolExp_HighTV_Body_Flow_RR20": score_cond(all_ok, vol_tv_side, "2.0"),
        "VolExp_HighTV_Body_Flow_RR25": score_cond(all_ok, vol_tv_side, "2.5"),
        "London_PDH_PDL_Breakout_H1_RR20": score_cond(all_ok, lon_pd_side, "2.0"),
        "HighVol_12bar_Breakout_H1_RR20": score_cond(all_ok, bo12_side, "2.0"),
        "ChopRegime_BB_Rejection_RR20": score_cond(all_ok, chop_bb_side, "2.0"),
        "Blind_BB_MeanReversion_RR20": score_cond(all_ok, blind_fade_side, "2.0"),
        "M5_Pinbar_WithH1_RR20": score_cond(all_ok & (pinbar_side == h1_dir), pinbar_side, "2.0"),
    }

    # Session-block × Trend vs Counter-Trend scan
    session_scan = {}
    for sname, h0, h1_end in [
        ("Asia_00_06_WITH_H1", 0, 6),
        ("Asia_00_06_CTR_H1", 0, 6),
        ("London_07_11_WITH_H1", 7, 11),
        ("London_07_11_CTR_H1", 7, 11),
        ("NY_Open_12_15_WITH_H1", 12, 15),
        ("NY_Open_12_15_CTR_H1", 12, 15),
        ("NY_Late_16_18_WITH_H1", 16, 18),
        ("NY_Late_16_18_CTR_H1", 16, 18),
    ]:
        side_v = h1_dir if "WITH_H1" in sname else -h1_dir
        session_scan[sname] = score_cond(all_ok & (m5_hr >= h0) & (m5_hr <= h1_end), side_v, "2.0")

    return {
        "regime_summary": regime_summary,
        "vol_quartiles_2025": {"q25": round(q25, 3), "q50": round(q50, 3), "q75": round(q75, 3)},
        "structural_scan": structural_scan,
        "session_scan": session_scan,
    }


# =============================================================================
# STEP 2: 6 REGIME-ADAPTIVE & MULTI-ENGINE SIGNAL GENERATORS (STRICTLY CAUSAL)
# =============================================================================

def _pack_m5(
    f: dict[str, Any],
    cL: np.ndarray,
    cS: np.ndarray,
    sl_arr: np.ndarray,
    rr: float = 2.0,
    max_hold: int = 420,
    be_r: float | None = None,
    tr_trig: float | None = None,
    tr_lock: float | None = None,
    tag: str = "",
) -> list[dict[str, Any]]:
    m5_ends = f["m5_ends"]
    sigs = []
    for side, cond in [(1, cL), (-1, cS)]:
        for i in np.flatnonzero(cond):
            sd = float(sl_arr[i])
            if np.isfinite(sd) and 1.2 <= sd <= 18.5:
                d: dict[str, Any] = {
                    "idx": int(m5_ends[i]), "side": side,
                    "sl_dist": sd, "tp_dist": sd * rr,
                    "max_hold": max_hold, "tag": tag,
                }
                if be_r is not None:
                    d["be_trigger_r"] = be_r
                if tr_trig is not None and tr_lock is not None:
                    d["trail_trigger_r"] = tr_trig
                    d["trail_lock_r"] = tr_lock
                sigs.append(d)
    return sigs


def _pack_m1(
    cL: np.ndarray,
    cS: np.ndarray,
    sl_arr: np.ndarray,
    rr: float = 2.0,
    max_hold: int = 420,
    be_r: float | None = None,
    tr_trig: float | None = None,
    tr_lock: float | None = None,
    tag: str = "",
) -> list[dict[str, Any]]:
    sigs = []
    for side, cond in [(1, cL), (-1, cS)]:
        for idx in np.flatnonzero(cond):
            sd = float(sl_arr[idx])
            if np.isfinite(sd) and 1.2 <= sd <= 18.5:
                d: dict[str, Any] = {
                    "idx": int(idx), "side": side,
                    "sl_dist": sd, "tp_dist": sd * rr,
                    "max_hold": max_hold, "tag": tag,
                }
                if be_r is not None:
                    d["be_trigger_r"] = be_r
                if tr_trig is not None and tr_lock is not None:
                    d["trail_trigger_r"] = tr_trig
                    d["trail_lock_r"] = tr_lock
                sigs.append(d)
    return sigs


def build_core_masks(data: engine.MarketData, f: dict[str, Any]) -> dict[str, Any]:
    """Build reusable, strictly causal masks for the 5 orthogonal sub-engines."""
    hr_ok = (f["m5_hr"] >= 0) & (f["m5_hr"] < 19)
    h1_dir = f["h1_dir"]
    m5_c, m5_o, m5_h, m5_l = f["m5_c"], f["m5_o"], f["m5_h"], f["m5_l"]
    m5_vwap, day_open = f["m5_vwap"], f["day_open"]
    m5_atr14, m5_atrr, m5_sp = f["m5_atr14"], f["m5_atr_ratio"], f["m5_sp"]
    m5_ema8, m5_ema20 = f["m5_ema8"], f["m5_ema20"]
    m5_body, m5_tv_z = f["m5_body"], f["m5_tv_z"]
    prev_c, prev_l, prev_h = f["prev_c"], f["prev_l"], f["prev_h"]

    # Sub-engine A: Volatility-Normalized Trend Pullback Reclaim (EMA20->EMA8 + Open + VWAP + VolExp)
    sl_A = np.clip(2.0 * m5_atr14, 2.5, 10.5)
    sp_A = (sl_A / m5_sp) >= 8.0
    cA_L = hr_ok & sp_A & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (m5_atrr >= 1.10) & ((m5_l <= m5_ema20) | (prev_l <= m5_ema20)) & (m5_c > m5_ema8) & (m5_body > 0.45)
    cA_S = hr_ok & sp_A & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (m5_atrr >= 1.10) & ((m5_h >= m5_ema20) | (prev_h >= m5_ema20)) & (m5_c < m5_ema8) & (m5_body < -0.45)

    # Higher-frequency Sub-engine A (for standalone >=2.0/d benchmark)
    sl_A_hf = np.clip(1.8 * m5_atr14, 2.5, 9.5)
    sp_A_hf = (sl_A_hf / m5_sp) >= 8.0
    cAhf_L = hr_ok & sp_A_hf & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (m5_atrr >= 1.10) & ((m5_l <= m5_ema20) | (prev_l <= m5_ema20)) & (m5_c > m5_ema8) & (m5_body > 0.45)
    cAhf_S = hr_ok & sp_A_hf & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (m5_atrr >= 1.10) & ((m5_h >= m5_ema20) | (prev_h >= m5_ema20)) & (m5_c < m5_ema8) & (m5_body < -0.45)

    # Sub-engine B: Volatility-Expansion + High Tick-Volume Institutional Impulse + Flow
    sl_B = np.clip(2.0 * m5_atr14, 2.5, 11.0)
    sp_B = (sl_B / m5_sp) >= 10.0
    cB_L = hr_ok & sp_B & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body > 0.55)
    cB_S = hr_ok & sp_B & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body < -0.55)

    # Sub-engine C: Institutional Liquidity Level Breakout (London H/L in NY + Prior Day H/L) + Flow
    cC_L = hr_ok & sp_B & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (
        ((f["m5_hr"] >= 12) & (f["m5_hr"] <= 16) & (m5_c > f["lon_h"]) & (prev_c <= f["lon_h"]))
        | ((m5_c > f["pdh"]) & (prev_c <= f["pdh"]))
    )
    cC_S = hr_ok & sp_B & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (
        ((f["m5_hr"] >= 12) & (f["m5_hr"] <= 16) & (m5_c < f["lon_l"]) & (prev_c >= f["lon_l"]))
        | ((m5_c < f["pdl"]) & (prev_c >= f["pdl"]))
    )

    # Sub-engine D: M1 20-Minute Micro-Sweep Reclaim into H1 + Intraday Flow
    sl_M1 = np.clip(2.0 * f["m1_m5_atr"], 2.5, 10.5)
    m1_ok = (f["m1_hr"] < 19) & ((sl_M1 / f["m1_sp"]) >= 10.0) & (f["m1_m5_atrr"] >= 1.00)
    cM1_L = m1_ok & (f["m1_h1_dir"] == 1) & (data.close > f["m1_day_open"]) & (data.close > f["vwap_m1"]) & (data.low < f["m1_p20_l"]) & (data.close > f["m1_p20_l"]) & (f["m1_body"] > 0.35)
    cM1_S = m1_ok & (f["m1_h1_dir"] == -1) & (data.close < f["m1_day_open"]) & (data.close < f["vwap_m1"]) & (data.high > f["m1_p20_h"]) & (data.close < f["m1_p20_h"]) & (f["m1_body"] < -0.35)

    # Sub-engine MR: Chop-Regime Bollinger Outer-Band Rejection Mean Reversion (M15 ER < 0.25 & ADX < 22)
    sl_MR = np.clip(1.8 * m5_atr14, 2.5, 9.0)
    sp_MR = (sl_MR / m5_sp) >= 10.0
    is_chop = (f["m15_er"] < 0.25) & (f["m15_adx"] < 22.0) & (m5_atrr < 1.15)
    cMR_L = hr_ok & sp_MR & is_chop & (f["m5_bb_z"] < -2.0) & (m5_c > m5_o)
    cMR_S = hr_ok & sp_MR & is_chop & (f["m5_bb_z"] > 2.0) & (m5_c < m5_o)

    return {
        "sl_A": sl_A, "cA_L": cA_L, "cA_S": cA_S,
        "sl_A_hf": sl_A_hf, "cAhf_L": cAhf_L, "cAhf_S": cAhf_S,
        "sl_B": sl_B, "cB_L": cB_L, "cB_S": cB_S,
        "cC_L": cC_L, "cC_S": cC_S,
        "sl_M1": sl_M1, "cM1_L": cM1_L, "cM1_S": cM1_S,
        "sl_MR": sl_MR, "is_chop": is_chop, "cMR_L": cMR_L, "cMR_S": cMR_S,
    }


def generate_all_candidates(data: engine.MarketData, f: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """Generate signals for all 6 required adaptive archetypes (+ ablation & key variants)."""
    m = build_core_masks(data, f)
    out: dict[str, list[dict[str, Any]]] = {}

    # 1. Volatility-Normalized Trend Pullback Engine (Adaptive ATR + Spread-Ratio Gate >= 8*spread)
    out["C1a_VolNorm_Pullback_HiFreq_RR20"] = _pack_m5(f, m["cAhf_L"], m["cAhf_S"], m["sl_A_hf"], rr=2.0, max_hold=360, tag="pb_hf")
    out["C1b_VolNorm_Pullback_RR22"] = _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.2, max_hold=420, tag="pb_22")
    out["C1c_VolExp_HighTV_Impulse_RR20"] = _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=2.0, max_hold=360, tag="vol_tv")

    # 2. Adaptive Dual-Mode Switcher (Causal M15 ER + ADX + ATR_ratio: Trend vs Range/Chop)
    is_trend = ~m["is_chop"]
    out["C2_DualMode_Trend_Range_Switcher"] = (
        _pack_m5(f, m["cA_L"] & is_trend, m["cA_S"] & is_trend, m["sl_A"], rr=2.2, max_hold=420, tag="dm_pb")
        + _pack_m5(f, m["cB_L"] & is_trend, m["cB_S"] & is_trend, m["sl_B"], rr=2.2, max_hold=420, tag="dm_vtv")
        + _pack_m5(f, m["cMR_L"], m["cMR_S"], m["sl_MR"], rr=2.0, max_hold=240, tag="dm_mr")
    )

    # 3. High-Frequency Quality Multi-Session Trend-Reclaim Engine (M5 Pullback + M1 20m Micro-Sweep)
    out["C3a_HiFreq_TrendReclaim_RR25_BE14"] = (
        _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.5, max_hold=420, be_r=1.4, tag="hf_pb")
        + _pack_m1(m["cM1_L"], m["cM1_S"], m["sl_M1"], rr=2.5, max_hold=420, be_r=1.4, tag="hf_m1sw")
    )
    out["C3b_HiFreq_TrendReclaim_RR22_Fast"] = (
        _pack_m5(f, m["cAhf_L"], m["cAhf_S"], m["sl_A_hf"], rr=2.2, max_hold=360, tag="hf_pb")
        + _pack_m1(m["cM1_L"], m["cM1_S"], m["sl_M1"], rr=2.2, max_hold=360, tag="hf_m1sw")
    )

    # 5. Multi-Engine Orthogonal Portfolio (3-Engine M5 & 4-Engine M5+M1 Unified Streams)
    out["C5a_TriEngine_Orthogonal_RR22_Fixed"] = (
        _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.2, max_hold=420, tag="pb")
        + _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=2.2, max_hold=420, tag="vtv")
        + _pack_m5(f, m["cC_L"], m["cC_S"], m["sl_B"], rr=2.2, max_hold=420, tag="lon_pd")
    )
    out["C5b_TriEngine_Orthogonal_RR22_BE13"] = (
        _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.2, max_hold=420, be_r=1.3, tag="pb")
        + _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=2.2, max_hold=420, be_r=1.3, tag="vtv")
        + _pack_m5(f, m["cC_L"], m["cC_S"], m["sl_B"], rr=2.2, max_hold=420, be_r=1.3, tag="lon_pd")
    )
    out["C5c_QuadEngine_Orthogonal_RR22_BE13"] = (
        _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.2, max_hold=420, be_r=1.3, tag="pb")
        + _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=2.2, max_hold=420, be_r=1.3, tag="vtv")
        + _pack_m5(f, m["cC_L"], m["cC_S"], m["sl_B"], rr=2.2, max_hold=420, be_r=1.3, tag="lon_pd")
        + _pack_m1(m["cM1_L"], m["cM1_S"], m["sl_M1"], rr=2.2, max_hold=420, be_r=1.3, tag="m1sw")
    )

    # 6. Online Self-Adaptive 20-Day Rolling Regime Engine (Strictly Causal Rolling 20-Day Drift + AC20)
    # Rule:
    #   (a) Directional Drift Guard: when rolling 20-day normalized intraday drift < -0.08, counter-drift longs
    #       require H4+H1 agreement; when > +0.08, counter-drift shorts require H4+H1 agreement.
    #   (b) Autocorrelation RR Adaptation: when rolling 20-day daily return autocorrelation > 0 (persistent
    #       trend regime), extend TP to 2.5R with BE=1.4R; when <= 0 (mean-reverting/choppy), take faster 2.0R!
    dz_th = 0.08
    gate_L = (~(f["drift_z20"] < -dz_th)) | (f["h4_dir"] == 1)
    gate_S = (~(f["drift_z20"] > dz_th)) | (f["h4_dir"] == -1)

    def build_online_20d(include_m1: bool) -> list[dict[str, Any]]:
        sigs = []
        for cL, cS, sl_arr, tag in [
            (m["cA_L"] & gate_L, m["cA_S"] & gate_S, m["sl_A"], "on_pb"),
            (m["cB_L"] & gate_L, m["cB_S"] & gate_S, m["sl_B"], "on_vtv"),
            (m["cC_L"] & gate_L, m["cC_S"] & gate_S, m["sl_B"], "on_lonpd"),
        ]:
            for side, cond in [(1, cL), (-1, cS)]:
                for i in np.flatnonzero(cond):
                    sd = float(sl_arr[i])
                    if np.isfinite(sd) and 1.2 <= sd <= 18.5:
                        trend20 = bool(np.isfinite(f["ac20"][i]) and f["ac20"][i] > 0.0)
                        rr_dyn = 2.5 if trend20 else 2.0
                        d: dict[str, Any] = {
                            "idx": int(f["m5_ends"][i]), "side": side,
                            "sl_dist": sd, "tp_dist": sd * rr_dyn,
                            "max_hold": 420, "tag": tag,
                        }
                        if trend20:
                            d["be_trigger_r"] = 1.4
                        sigs.append(d)
        if include_m1:
            m1_gL = m["cM1_L"] & ((~(f["m1_dz20"] < -dz_th)) | (f["m1_h4_dir"] == 1))
            m1_gS = m["cM1_S"] & ((~(f["m1_dz20"] > dz_th)) | (f["m1_h4_dir"] == -1))
            for side, cond in [(1, m1_gL), (-1, m1_gS)]:
                for idx in np.flatnonzero(cond):
                    sd = float(m["sl_M1"][idx])
                    if np.isfinite(sd) and 1.2 <= sd <= 18.5:
                        trend20 = bool(np.isfinite(f["m1_ac20"][idx]) and f["m1_ac20"][idx] > 0.0)
                        rr_dyn = 2.5 if trend20 else 2.0
                        d = {
                            "idx": int(idx), "side": side,
                            "sl_dist": sd, "tp_dist": sd * rr_dyn,
                            "max_hold": 420, "tag": "on_m1sw",
                        }
                        if trend20:
                            d["be_trigger_r"] = 1.4
                        sigs.append(d)
        return sigs

    out["C6a_Online20D_SelfAdaptive_Tri"] = build_online_20d(include_m1=False)
    out["C6b_Online20D_SelfAdaptive_Quad"] = build_online_20d(include_m1=True)

    return out


def run_candidate4_exit_ablation(data: engine.MarketData, f: dict[str, Any]) -> list[dict[str, Any]]:
    """Candidate 4: Controlled Bar-Close Breakeven & Dynamic Profit-Lock Ablation on Tri-Engine Base."""
    m = build_core_masks(data, f)
    configs = [
        ("Fixed_RR2.0", 2.0, None, None, None),
        ("Fixed_RR2.2", 2.2, None, None, None),
        ("Fixed_RR2.5", 2.5, None, None, None),
        ("Fixed_RR3.0", 3.0, None, None, None),
        ("RR2.0_BE1.0", 2.0, 1.0, None, None),
        ("RR2.0_BE1.2", 2.0, 1.2, None, None),
        ("RR2.2_BE1.3", 2.2, 1.3, None, None),
        ("RR2.5_BE1.4", 2.5, 1.4, None, None),
        ("RR2.5_BE1.2_Trail1.8_1.0", 2.5, 1.2, 1.8, 1.0),
        ("RR2.5_BE1.4_Trail2.0_1.0", 2.5, 1.4, 2.0, 1.0),
        ("RR3.0_BE1.3_Trail1.8_1.0", 3.0, 1.3, 1.8, 1.0),
    ]
    rows = []
    for cname, rr, be, tr_t, tr_l in configs:
        sigs = (
            _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=rr, max_hold=420, be_r=be, tr_trig=tr_t, tr_lock=tr_l, tag="pb")
            + _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=rr, max_hold=420, be_r=be, tr_trig=tr_t, tr_lock=tr_l, tag="vtv")
            + _pack_m5(f, m["cC_L"], m["cC_S"], m["sl_B"], rr=rr, max_hold=420, be_r=be, tr_trig=tr_t, tr_lock=tr_l, tag="lon_pd")
        )
        res = engine.evaluate_suite(data, sigs, f"C4_Ablation_{cname}")
        rows.append(res)
    return rows


def compute_orthogonality_matrix(data: engine.MarketData, f: dict[str, Any]) -> dict[str, Any]:
    """Compute pairwise daily PnL correlation across the 5 orthogonal sub-engines (2025-2026)."""
    m = build_core_masks(data, f)
    subs = {
        "PB_EMA20": _pack_m5(f, m["cA_L"], m["cA_S"], m["sl_A"], rr=2.2, max_hold=420, tag="pb"),
        "VolExp_TV": _pack_m5(f, m["cB_L"], m["cB_S"], m["sl_B"], rr=2.2, max_hold=420, tag="vtv"),
        "Lon_PDH_BO": _pack_m5(f, m["cC_L"], m["cC_S"], m["sl_B"], rr=2.2, max_hold=420, tag="lon_pd"),
        "M1_20m_Sweep": _pack_m1(m["cM1_L"], m["cM1_S"], m["sl_M1"], rr=2.2, max_hold=420, tag="m1sw"),
        "Chop_BB_MR": _pack_m5(f, m["cMR_L"], m["cMR_S"], m["sl_MR"], rr=2.0, max_hold=240, tag="mr"),
    }
    t_s, t_e = ts(2025, 1, 1), ts(2027, 1, 1)
    m_span = (data.time >= t_s) & (data.time < t_e)
    u_days, cnts = np.unique(data.day_id[m_span], return_counts=True)
    real_days = [int(d) for d, c in zip(u_days, cnts) if int(c) >= 300]
    day_to_i = {d: i for i, d in enumerate(real_days)}
    names = list(subs.keys())
    mat = np.zeros((len(names), len(real_days)), dtype=np.float64)
    standalone = {}
    for r_i, nm in enumerate(names):
        res = engine.simulate_signals(data, subs[nm], t_s, t_e)
        for tr in res["trade_list"]:
            if tr.day_id in day_to_i:
                mat[r_i, day_to_i[tr.day_id]] += tr.pnl_usd
        ev = engine.evaluate_suite(data, subs[nm], f"SubEngine_{nm}")
        standalone[nm] = {
            "2024_pf": ev["2024_base"]["profit_factor"],
            "2025_pf": ev["2025_base"]["profit_factor"],
            "2026_h1_pf": ev["2026_h1"]["profit_factor"],
            "2026_h2_pf": ev["2026_h2"]["profit_factor"],
            "2026_base_pf": ev["2026_base"]["profit_factor"],
            "2026_stress_pf": ev["2026_stress"]["profit_factor"],
            "2026_tpd": ev["2026_base"]["trades_per_day"],
            "2026_net": ev["2026_base"]["net_usd"],
        }
    corr = np.corrcoef(mat)
    corr_dict = {
        names[i]: {names[j]: round(float(corr[i, j]), 3) for j in range(len(names))}
        for i in range(len(names))
    }
    return {"names": names, "daily_pnl_corr_2025_2026": corr_dict, "sub_engine_standalone": standalone}


def audit_zero_lookahead(data: engine.MarketData, full_candidates: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """
    Mathematical prefix-invariance look-ahead audit:
    Truncate MarketData strictly at 2026-07-01 00:00 UTC, recompute ALL features & signals from scratch,
    and assert that EVERY signal before 2026-06-30 00:00 UTC matches the full-dataset signals bit-for-bit!
    """
    cut_ts = ts(2026, 7, 1)
    check_before_ts = ts(2026, 6, 30)
    cut_n = int(np.searchsorted(data.time, cut_ts, side="left"))
    trunc = engine.MarketData(
        time=data.time[:cut_n], open=data.open[:cut_n], high=data.high[:cut_n],
        low=data.low[:cut_n], close=data.close[:cut_n], tv=data.tv[:cut_n],
        spread_usd=data.spread_usd[:cut_n], day_id=data.day_id[:cut_n],
        min_of_day=data.min_of_day[:cut_n], dow=data.dow[:cut_n], month_key=data.month_key[:cut_n],
    )
    f_trunc = compute_features(trunc)
    trunc_candidates = generate_all_candidates(trunc, f_trunc)

    all_pass = True
    details = {}
    for name, full_sigs in full_candidates.items():
        def norm(sigs):
            items = [
                (s["idx"], s["side"], round(s["sl_dist"], 6), round(s["tp_dist"], 6), s.get("be_trigger_r"), s.get("tag", ""))
                for s in sigs
                if data.time[s["idx"]] < check_before_ts
            ]
            items.sort()
            return items

        a = norm(full_sigs)
        b = norm(trunc_candidates[name])
        ok = (a == b)
        if not ok:
            all_pass = False
        details[name] = {"checked_signals": len(a), "trunc_signals": len(b), "exact_match": ok}
    return {"passed": all_pass, "cutoff_utc": "2026-07-01", "details": details}


# =============================================================================
# DISPLAY & JSON SERIALIZATION
# =============================================================================

def to_builtin(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k): to_builtin(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [to_builtin(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    return obj


def print_row(r: dict[str, Any], label: str | None = None):
    lbl = label or r["name"]
    b24, b25 = r["2024_base"], r["2025_base"]
    h1, h2 = r["2026_h1"], r["2026_h2"]
    b26, s26 = r["2026_base"], r["2026_stress"]
    pm = f"{b26['profitable_months']:2d}/{b26['total_months']:2d}"
    print(
        f"{lbl:38s} | "
        f"24:{b24['profit_factor']:4.2f}({b24['net_usd']:+6.0f}) | "
        f"25:{b25['profit_factor']:4.2f}({b25['net_usd']:+6.0f},DD{b25['max_dd_pct']:4.1f}%) | "
        f"H1:{h1['profit_factor']:4.2f}({h1['net_usd']:+6.0f}) | "
        f"H2:{h2['profit_factor']:4.2f}({h2['net_usd']:+6.0f}) | "
        f"26:{b26['trades_per_day']:4.2f}/d WR{b26['win_rate']:4.1f}% PF{b26['profit_factor']:4.2f} ${b26['net_usd']:+7.0f} DD{b26['max_dd_pct']:4.1f}% {pm} | "
        f"STR:PF{s26['profit_factor']:4.2f} ${s26['net_usd']:+6.0f}"
    )


def main():
    t0 = time.time()
    print("=" * 120)
    print("AGENT 4: REGIME-ADAPTIVE & STATISTICAL EDGE DISCOVERY (XAUUSD 2024-2026, $5k / 0.10 lot / 4% Cap / >=1:2 RR)")
    print("=" * 120)

    data = engine.MarketData.load()
    print(f"Loaded {len(data.time):,} M1 bars (2024-01-01 .. 2026-12-22) in {time.time() - t0:.2f}s")

    f = compute_features(data)

    # ---- STEP 1: CAUSAL STATISTICAL MICROSTRUCTURE EDGE SCAN ----
    print("\n" + "=" * 120)
    print("STEP 1: CAUSAL STATISTICAL MICROSTRUCTURE EDGE SCAN (2025 Discovery -> 2024, 2026 H1, 2026 H2 Validation)")
    print("=" * 120)
    step1 = run_step1_edge_scan(data, f)

    print("\n[1A] Market Regime & Intraday vs Overnight Drift Decomposition:")
    for pname, reg in step1["regime_summary"].items():
        print(
            f"  {pname:8s}: {reg['open']:7.2f}->{reg['close']:7.2f} ({reg['ret_pct']:+6.2f}%) | "
            f"avg_1m_rng=${reg['avg_1m_rng_usd']:.2f} avg_sp=${reg['avg_spread_usd']:.3f} | "
            f"IntradaySum=${reg['sum_intraday_usd']:+7.1f} (mean=${reg['mean_intraday_usd']:+5.2f}/d) | OvernightSum=${reg['sum_overnight_usd']:+6.1f}"
        )

    print(f"\n[1B] Structural Edge Scan (SL=clip(2.0*M5_ATR, 2.5, 11.0), 2025 Vol Quartiles={step1['vol_quartiles_2025']}):")
    for k, v in step1["structural_scan"].items():
        parts = []
        for p in ["2024", "2025", "2026_H1", "2026_H2"]:
            s = v[p]
            parts.append(f"{p}:{s['wr']:4.1f}%({s['e_r']:+.3f}R)" if s["e_r"] is not None else f"{p}:N/A")
        mark = " ***" if v["pos_periods"] == 4 else (" **" if v["pos_periods"] == 3 else "")
        print(f"  {k:34s} | " + " | ".join(parts) + mark)

    print("\n[1C] Session Block x Trend vs Counter-Trend (RR=2.0):")
    for k, v in step1["session_scan"].items():
        parts = [f"{p}:{v[p]['wr']:4.1f}%({v[p]['e_r']:+.3f}R)" for p in ["2024", "2025", "2026_H1", "2026_H2"]]
        print(f"  {k:26s} | " + " | ".join(parts))

    # ---- STEP 2: EVALUATE ALL 6 CANDIDATE FAMILIES ----
    print("\n" + "=" * 120)
    print("STEP 2: FULL LEADERBOARD ACROSS 2024, 2025, 2026 H1, 2026 H2, 2026 BASE & 2026 STRESS")
    print("=" * 120)
    candidates = generate_all_candidates(data, f)
    results_list = []
    for name, sigs in candidates.items():
        res = engine.evaluate_suite(data, sigs, name)
        results_list.append(res)
        print_row(res)

    # Candidate 4: Controlled Bar-Close BE & Dynamic Profit-Lock Ablation
    print("\n--- CANDIDATE 4: BAR-CLOSE BREAKEVEN & DYNAMIC PROFIT-LOCK ABLATION (ON TRI-ENGINE BASE) ---")
    ablation_list = run_candidate4_exit_ablation(data, f)
    for res in ablation_list:
        print_row(res)

    # Orthogonality Matrix
    print("\n--- ORTHOGONALITY MATRIX: PAIRWISE DAILY PNL CORRELATION OF 5 SUB-ENGINES (2025-2026) ---")
    ortho = compute_orthogonality_matrix(data, f)
    names = ortho["names"]
    print("               " + " ".join(f"{n:>13s}" for n in names))
    for n1 in names:
        vals = " ".join(f"{ortho['daily_pnl_corr_2025_2026'][n1][n2]:+13.3f}" for n2 in names)
        print(f"  {n1:12s} {vals}")

    # Monthly Breakdown for Top 4 Strategies
    print("\n--- 2026 MONTHLY P&L & LONG/SHORT BREAKDOWN (TOP CANDIDATES) ---")
    by_name = {r["name"]: r for r in results_list}
    for top_k in [
        "C1a_VolNorm_Pullback_HiFreq_RR20",
        "C2_DualMode_Trend_Range_Switcher",
        "C3a_HiFreq_TrendReclaim_RR25_BE14",
        "C5b_TriEngine_Orthogonal_RR22_BE13",
        "C5c_QuadEngine_Orthogonal_RR22_BE13",
        "C6a_Online20D_SelfAdaptive_Tri",
        "C6b_Online20D_SelfAdaptive_Quad",
    ]:
        b26 = by_name[top_k]["2026_base"]
        print(
            f"\n[{top_k}] 2026 Base: T={b26['trades']} ({b26['trades_per_day']:.2f}/d) | WR={b26['win_rate']}% | "
            f"PF={b26['profit_factor']} | Net=${b26['net_usd']:+.2f} ({b26['return_pct']:+.1f}%) | "
            f"MaxDD={b26['max_dd_pct']}% | Sharpe={b26['sharpe_daily']} | Months={b26['profitable_months']}/{b26['total_months']} | "
            f"WorstDay=${b26['worst_day_usd']:.0f} | MaxCL={b26['max_consec_losses']}"
        )
        print(f"  Long : {b26['long']} | Short: {b26['short']} | Exits: {b26['exits']}")
        ms = [f"{m[4:]}:${b26['monthly'][m]['net_usd']:+5.0f}({b26['monthly'][m]['trades']}t,{b26['monthly'][m]['wr']:.0f}%)" for m in sorted(b26["monthly"])]
        print("  H1   : " + " | ".join(ms[:6]))
        print("  H2   : " + " | ".join(ms[6:]))

    # Zero-Look-Ahead Prefix-Invariance Audit
    print("\n--- ZERO LOOK-AHEAD PREFIX-INVARIANCE AUDIT (TRUNCATED @ 2026-07-01) ---")
    audit = audit_zero_lookahead(data, candidates)
    print(f"  ALL CANDIDATES PREFIX-INVARIANT (ZERO LOOK-AHEAD): {audit['passed']}")
    if not audit["passed"]:
        for k, v in audit["details"].items():
            if not v["exact_match"]:
                print(f"  FAIL: {k} -> {v}")
        raise RuntimeError("Zero-lookahead prefix invariance check FAILED!")

    # Save structured JSON
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = to_builtin({
        "agent": "agent_4_regime_adaptive",
        "generated_utc": dt.datetime.now(UTC).isoformat(),
        "step1_edge_scan": step1,
        "orthogonality": ortho,
        "candidates": results_list,
        "candidate4_exit_ablation": ablation_list,
        "zero_lookahead_audit": audit,
    })
    RESULTS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\nSaved structured results to {RESULTS_PATH} ({RESULTS_PATH.stat().st_size:,} bytes) in {time.time() - t0:.2f}s")


if __name__ == "__main__":
    main()
