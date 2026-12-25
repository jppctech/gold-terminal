"""
Agent 2: Institutional Microstructure & Session Alpha Researcher
----------------------------------------------------------------
Designs, implements, and rigorously evaluates 8 original institutional/quantitative
intraday Gold (XAUUSD) strategy families + orthogonal multi-session portfolios
across 2024, 2025, and 2026 (Base, Stress 2x, H1, H2) using the strict
zero-lookahead 1-minute execution engine (`engine.py`).

Strict Constraints:
- $5,000 starting capital, 0.10 lot ($10/$1 move), 4% ($200) per-trade & daily loss cap
- Minimum RR >= 1:2 (2.0R - 3.0R), optional strictly bar-close profit lock (be_trigger_r)
- ZERO look-ahead bias (strictly closed HTF bars, strictly prior rolling windows,
  next-bar-open entry via `simulate_signals`, verified by truncation invariance test)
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

SWARM_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SWARM_DIR))

from engine import (  # noqa: E402
    AccountRules,
    MarketData,
    adx_di,
    atr,
    daily_vwap,
    ema,
    evaluate_suite,
    rolling_std,
    sma,
)

RESULTS_PATH = SWARM_DIR / "results" / "session_micro_results.json"


# ─── Fast Zero-Lookahead Primitives ──────────────────────────────────────────

def prior_rolling_max(arr: np.ndarray, window: int) -> np.ndarray:
    """Strictly prior N-bar rolling max: out[i] = max(arr[i-window : i])."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > window:
        out[window:] = sliding_window_view(arr, window)[:-1].max(axis=1)
    return out


def prior_rolling_min(arr: np.ndarray, window: int) -> np.ndarray:
    """Strictly prior N-bar rolling min: out[i] = min(arr[i-window : i])."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > window:
        out[window:] = sliding_window_view(arr, window)[:-1].min(axis=1)
    return out


def prior_rolling_mean(arr: np.ndarray, window: int) -> np.ndarray:
    """Strictly prior N-bar rolling mean: out[i] = mean(arr[i-window : i])."""
    m = sma(arr, window)
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > 1:
        out[1:] = m[:-1]
    return out


def prior_rolling_std(arr: np.ndarray, window: int) -> np.ndarray:
    """Strictly prior N-bar rolling std: out[i] = std(arr[i-window : i])."""
    s = rolling_std(arr, window)
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > 1:
        out[1:] = s[:-1]
    return out


def shift_1(arr: np.ndarray) -> np.ndarray:
    """Strictly causal lag-1 shift without circular wrap-around."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > 1:
        out[1:] = arr[:-1]
    return out


def shift_n(arr: np.ndarray, n: int) -> np.ndarray:
    """Strictly causal lag-N shift without circular wrap-around."""
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) > n:
        out[n:] = arr[:-n]
    return out


def efficiency_ratio(close: np.ndarray, length: int) -> np.ndarray:
    """Kaufman Efficiency Ratio ER(N) in [0, 1], strictly causal."""
    n = len(close)
    out = np.full(n, np.nan, dtype=np.float64)
    if n <= length:
        return out
    net_chg = np.abs(close[length:] - close[:-length])
    abs_step = np.abs(np.diff(close, prepend=close[0]))
    cs = np.cumsum(np.insert(abs_step, 0, 0.0))
    path_len = cs[length + 1:] - cs[1:-length]
    out[length:] = np.where(path_len > 1e-9, net_chg / path_len, 0.0)
    return out


def session_anchored_vwap(data: MarketData) -> tuple[np.ndarray, np.ndarray]:
    """
    True session-anchored VWAP resetting at:
      - 00:00 UTC (Asia / Shanghai session: 00:00 - 06:59)
      - 07:00 UTC (London session:          07:00 - 11:59)
      - 12:00 UTC (NY / Overlap session:    12:00 - 23:59)
    Returns (svwap, sess_bar_age) strictly causal up to each M1 bar.
    """
    n = len(data.time)
    mod = data.min_of_day
    sess_slot = np.where(mod < 420, 0, np.where(mod < 720, 1, 2))
    sess_key = data.day_id * 4 + sess_slot

    change = np.empty(n, dtype=bool)
    change[0] = True
    change[1:] = sess_key[1:] != sess_key[:-1]
    starts = np.flatnonzero(change)
    ends = np.append(starts[1:], n)

    tp = (data.high + data.low + data.close) / 3.0
    v = np.maximum(1.0, data.tv.astype(np.float64))
    pv = tp * v

    svwap = np.empty(n, dtype=np.float64)
    age = np.empty(n, dtype=np.int32)
    for s, e in zip(starts, ends):
        cpv = np.cumsum(pv[s:e])
        cv = np.cumsum(v[s:e])
        svwap[s:e] = cpv / cv
        age[s:e] = np.arange(e - s, dtype=np.int32)
    return svwap, age


def liquid_mask_min(mod: np.ndarray, dow: np.ndarray, fri_cut: int = 1020) -> np.ndarray:
    """
    3 primary Gold liquid windows (True UTC):
      Asia/Shanghai: 00:30 - 03:30 (30 .. 210)
      London:        06:30 - 11:00 (390 .. 660)
      NY/Overlap:    12:00 - 18:30 (720 .. 1110)
    Excludes weekends and late Friday after fri_cut (17:00 UTC).
    """
    in_sess = (
        ((mod >= 30) & (mod < 210))
        | ((mod >= 390) & (mod < 660))
        | ((mod >= 720) & (mod < 1110))
    )
    weekday = (dow >= 0) & (dow <= 4)
    not_late_fri = ~((dow == 4) & (mod >= fri_cut))
    return in_sess & weekday & not_late_fri


def bound_sl(raw_sl: float, atr5: float, min_atr_mult: float = 0.85, max_sl_usd: float = 17.5) -> float | None:
    """Enforce stop bounds above spread/slippage friction and safely inside 4% ($200) loss cap."""
    if not (math.isfinite(raw_sl) and math.isfinite(atr5) and atr5 > 0):
        return None
    min_sl = max(1.25, min_atr_mult * atr5)
    sl = max(min_sl, raw_sl)
    if sl > max_sl_usd:
        return None
    return sl


# ─── Shared Multi-Timeframe Precomputed Context ──────────────────────────────

class PrecomputedContext:
    """Builds and caches strictly causal M1/M5/M15/M30/H1/H4 arrays once."""

    def __init__(self, data: MarketData, verbose: bool = True):
        t0 = time.perf_counter()
        self.data = data
        self.n = len(data.time)

        self.m5 = data.resample(5)
        self.m15 = data.resample(15)
        self.m30 = data.resample(30)
        self.h1 = data.resample(60)
        self.h4 = data.resample(240)

        # M1 base indicators
        self.d_vwap = daily_vwap(data)
        self.s_vwap, self.s_age = session_anchored_vwap(data)
        self.m1_atr14 = atr(data.high, data.low, data.close, 14)
        self.m1_tv = data.tv.astype(np.float64)
        self.m1_tv_avg20 = prior_rolling_mean(self.m1_tv, 20)
        self.m1_tv_std20 = prior_rolling_std(self.m1_tv, 20)

        # M5 indicators
        m5 = self.m5
        self.n5 = len(m5["close"])
        self.c5 = m5["close"]
        self.o5 = m5["open"]
        self.h5 = m5["high"]
        self.l5 = m5["low"]
        self.tv5 = m5["tv"].astype(np.float64)
        self.ends5 = m5["ends"]
        self.mod5 = data.min_of_day[self.ends5]
        self.dow5 = data.dow[self.ends5]
        self.day5 = data.day_id[self.ends5]

        self.atr5 = atr(self.h5, self.l5, self.c5, 14)
        self.atr5_5 = atr(self.h5, self.l5, self.c5, 5)
        self.atr5_30 = atr(self.h5, self.l5, self.c5, 30)
        self.atr5_288 = ema(np.where(np.isfinite(self.atr5), self.atr5, 0.0), 288)
        self.ema5_9 = ema(self.c5, 9)
        self.ema5_20 = ema(self.c5, 20)
        self.ema5_50 = ema(self.c5, 50)
        self.std5_20 = rolling_std(self.c5, 20)
        self.sma5_20 = sma(self.c5, 20)
        self.atr5_20 = atr(self.h5, self.l5, self.c5, 20)

        self.tv5_avg20 = prior_rolling_mean(self.tv5, 20)
        self.tv5_std20 = prior_rolling_std(self.tv5, 20)
        self.rel_tv5 = self.tv5 / np.maximum(self.tv5_avg20, 1.0)
        self.rng5 = np.maximum(self.h5 - self.l5, 1e-9)
        self.clv5 = (2.0 * self.c5 - self.h5 - self.l5) / self.rng5
        self.sflow5 = self.clv5 * self.rel_tv5

        self.hi5_8 = prior_rolling_max(self.h5, 8)
        self.lo5_8 = prior_rolling_min(self.l5, 8)
        self.hi5_10 = prior_rolling_max(self.h5, 10)
        self.lo5_10 = prior_rolling_min(self.l5, 10)
        self.hi5_15 = prior_rolling_max(self.h5, 15)
        self.lo5_15 = prior_rolling_min(self.l5, 15)
        self.hi5_20 = prior_rolling_max(self.h5, 20)
        self.lo5_20 = prior_rolling_min(self.l5, 20)
        self.hi5_30 = prior_rolling_max(self.h5, 30)
        self.lo5_30 = prior_rolling_min(self.l5, 30)

        self.er5_20 = efficiency_ratio(self.c5, 20)
        self.d_vwap5 = self.d_vwap[self.ends5]
        self.s_vwap5 = self.s_vwap[self.ends5]
        self.s_age5 = self.s_age[self.ends5]

        # M15 indicators
        m15 = self.m15
        self.m15_e21 = ema(m15["close"], 21)
        self.m15_e50 = ema(m15["close"], 50)
        self.m15_adx, self.m15_pdi, self.m15_mdi = adx_di(m15["high"], m15["low"], m15["close"], 14)
        self.m15_atr14 = atr(m15["high"], m15["low"], m15["close"], 14)
        self.m15_atr5 = atr(m15["high"], m15["low"], m15["close"], 5)
        self.m15_atr30 = atr(m15["high"], m15["low"], m15["close"], 30)
        self.m15_er16 = efficiency_ratio(m15["close"], 16)
        self.m15_hi12 = prior_rolling_max(m15["high"], 12)
        self.m15_lo12 = prior_rolling_min(m15["low"], 12)

        # M30 / H1 / H4 indicators
        self.m30_e21 = ema(self.m30["close"], 21)
        self.m30_e50 = ema(self.m30["close"], 50)
        self.h1_e20 = ema(self.h1["close"], 20)
        self.h1_e50 = ema(self.h1["close"], 50)
        self.h1_er14 = efficiency_ratio(self.h1["close"], 14)
        self.h4_e50 = ema(self.h4["close"], 50)

        # Strictly closed HTF indices aligned to EVERY M5 bar close
        self.m15_ci5 = m15["closed_idx"][self.ends5]
        self.m30_ci5 = self.m30["closed_idx"][self.ends5]
        self.h1_ci5 = self.h1["closed_idx"][self.ends5]
        self.h4_ci5 = self.h4["closed_idx"][self.ends5]

        self._build_m5_htf_aligned()
        if verbose:
            print(f"[Context] Built M1/M5/M15/M30/H1/H4 causal features in {time.perf_counter() - t0:.2f}s "
                  f"(M1={self.n:,}, M5={self.n5:,})")

    def _safe_map(self, src: np.ndarray, ci: np.ndarray) -> np.ndarray:
        out = np.full(len(ci), np.nan, dtype=np.float64)
        v = ci >= 0
        out[v] = src[ci[v]]
        return out

    def _build_m5_htf_aligned(self):
        self.m15_e21_5 = self._safe_map(self.m15_e21, self.m15_ci5)
        self.m15_e50_5 = self._safe_map(self.m15_e50, self.m15_ci5)
        self.m15_adx_5 = self._safe_map(self.m15_adx, self.m15_ci5)
        self.m15_pdi_5 = self._safe_map(self.m15_pdi, self.m15_ci5)
        self.m15_mdi_5 = self._safe_map(self.m15_mdi, self.m15_ci5)
        self.m15_er_5 = self._safe_map(self.m15_er16, self.m15_ci5)
        self.m15_atr_ratio_5 = self._safe_map(
            self.m15_atr5 / np.maximum(self.m15_atr30, 1e-9), self.m15_ci5
        )
        self.m30_e21_5 = self._safe_map(self.m30_e21, self.m30_ci5)
        self.m30_e50_5 = self._safe_map(self.m30_e50, self.m30_ci5)
        self.h1_e20_5 = self._safe_map(self.h1_e20, self.h1_ci5)
        self.h1_e50_5 = self._safe_map(self.h1_e50, self.h1_ci5)
        self.h1_er_5 = self._safe_map(self.h1_er14, self.h1_ci5)
        self.h4_e50_5 = self._safe_map(self.h4_e50, self.h4_ci5)

        self.h1_up5 = (self.h1_e20_5 > self.h1_e50_5) & (self.c5 > self.h1_e50_5)
        self.h1_dn5 = (self.h1_e20_5 < self.h1_e50_5) & (self.c5 < self.h1_e50_5)
        self.h4_up5 = self.c5 > self.h4_e50_5
        self.h4_dn5 = self.c5 < self.h4_e50_5
        self.m15_up5 = (self.m15_e21_5 > self.m15_e50_5) & (self.m15_pdi_5 > self.m15_mdi_5)
        self.m15_dn5 = (self.m15_e21_5 < self.m15_e50_5) & (self.m15_mdi_5 > self.m15_pdi_5)
        self.m15_di_up5 = self.m15_pdi_5 > self.m15_mdi_5
        self.m15_di_dn5 = self.m15_mdi_5 > self.m15_pdi_5

        self.liq5 = liquid_mask_min(self.mod5, self.dow5)
        self.spike_ok5 = (
            np.isfinite(self.atr5)
            & (self.atr5 > 0)
            & (self.rng5 <= 2.8 * self.atr5)
            & (self.atr5 / np.maximum(self.atr5_288, 1e-9) <= 2.4)
        )


# ─── M1 Micro-Retrace Confirmation Helper (Zero Look-Ahead) ──────────────────

def m1_micro_retrace_entry(
    ctx: PrecomputedContext,
    m5_idx: int,
    side: int,
    retrace_pct: float,
    max_wait: int,
    sl_ref: float,
    min_sl_dist: float,
    rr: float,
    require_prev_brk: bool = False,
    be_trigger_r: float | None = None,
    lock2: tuple[float, float] | None = None,
    max_retrace_pct: float | None = None,
    tag: str = "",
) -> dict[str, Any] | None:
    """
    Given a closed M5 signal bar `m5_idx`, wait up to `max_wait` subsequent M1 bars
    for a controlled micro-retrace + M1 directional confirmation close.
    Returns signal dict at closed M1 bar `i` (engine enters at `i + 1` open), or None.
    """
    d = ctx.data
    e = int(ctx.ends5[m5_idx])
    if e + max_wait + 2 >= ctx.n:
        return None

    c5 = float(ctx.c5[m5_idx])
    rng5 = float(ctx.rng5[m5_idx])
    atr5_val = float(ctx.atr5[m5_idx])
    target = c5 - side * retrace_pct * rng5
    deep_limit = (c5 - side * max_retrace_pct * rng5) if max_retrace_pct is not None else None

    o_arr, h_arr, l_arr, c_arr = d.open, d.high, d.low, d.close
    hit = (retrace_pct <= 0.0)

    for step in range(1, max_wait + 1):
        i = e + step
        ci = float(c_arr[i])
        oi = float(o_arr[i])
        hi = float(h_arr[i])
        li = float(l_arr[i])

        if (side == 1 and ci <= sl_ref) or (side == -1 and ci >= sl_ref):
            return None
        if deep_limit is not None:
            if (side == 1 and li < deep_limit) or (side == -1 and hi > deep_limit):
                return None

        if not hit:
            if (side == 1 and li <= target) or (side == -1 and hi >= target):
                hit = True

        if hit:
            if require_prev_brk:
                ok = (side == 1 and ci > oi and ci > float(h_arr[i - 1])) or (
                    side == -1 and ci < oi and ci < float(l_arr[i - 1])
                )
            else:
                ok = (side == 1 and ci > oi) or (side == -1 and ci < oi)
            if ok:
                raw_sl = max(min_sl_dist, abs(ci - sl_ref))
                sl = bound_sl(raw_sl, atr5_val)
                if sl is None:
                    return None
                sig: dict[str, Any] = {
                    "idx": i,
                    "side": side,
                    "sl_dist": sl,
                    "tp_dist": sl * rr,
                    "tag": tag,
                }
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                if lock2 is not None:
                    sig["trail_trigger_r"], sig["trail_lock_r"] = lock2
                return sig
    return None


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 1: Upgraded MTF Cascade Multi-Session (Asia + London + NY)
# ═════════════════════════════════════════════════════════════════════════════

def strat_1_mtf_cascade(
    ctx: PrecomputedContext,
    mode: str = "full",       # "full" (VWAP+BO10), "bo10_h4", "bo10_h4_lon", "relaxed_hf"
    rr: float = 2.2,
    use_m1_retrace: bool = True,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    c5, o5, h5, l5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5
    atr5, rng5 = ctx.atr5, ctx.rng5
    p_l5 = shift_1(l5)
    p_h5 = shift_1(h5)
    vwap5 = ctx.d_vwap5

    if mode == "full":
        sess = ctx.liq5
        adx_ok = ctx.m15_adx_5 < 28.0
        up_bias = ctx.h4_up5 & ctx.h1_up5 & ctx.m15_up5 & adx_ok
        dn_bias = ctx.h4_dn5 & ctx.h1_dn5 & ctx.m15_dn5 & adx_ok
        use_vwap, use_bo, use_ema_pb = True, True, False
        sl_mult_bo = 1.65
    elif mode in ("bo10_h4", "bo10_h4_lon"):
        weekday = (ctx.dow5 >= 0) & (ctx.dow5 <= 4)
        sess = ((ctx.mod5 >= 390) & (ctx.mod5 < 660) & weekday) if mode == "bo10_h4_lon" else ctx.liq5
        adx_ok = ctx.m15_adx_5 < 28.0
        up_bias = ctx.h4_up5 & ctx.h1_up5 & ctx.m15_up5 & adx_ok
        dn_bias = ctx.h4_dn5 & ctx.h1_dn5 & ctx.m15_dn5 & adx_ok
        use_vwap, use_bo, use_ema_pb = False, True, False
        sl_mult_bo = 1.65
    else:  # relaxed_hf
        sess = ctx.liq5
        adx_ok = ctx.m15_adx_5 < 32.0
        up_bias = ctx.h1_up5 & ctx.m15_di_up5 & adx_ok
        dn_bias = ctx.h1_dn5 & ctx.m15_di_dn5 & adx_ok
        use_vwap, use_bo, use_ema_pb = True, True, True
        sl_mult_bo = 1.55

    base = sess & ctx.spike_ok5 & np.isfinite(ctx.hi5_10)
    close_pos_u = (c5 - l5) / rng5
    close_pos_d = (h5 - c5) / rng5

    vw_u = base & up_bias & (c5 > vwap5) & (p_l5 <= vwap5 + 0.40 * atr5) & (c5 > o5) & (c5 > p_h5) if use_vwap else np.zeros(ctx.n5, bool)
    vw_d = base & dn_bias & (c5 < vwap5) & (p_h5 >= vwap5 - 0.40 * atr5) & (c5 < o5) & (c5 < p_l5) if use_vwap else np.zeros(ctx.n5, bool)
    bo_u = base & up_bias & (c5 > ctx.hi5_10) & (c5 > o5) & (close_pos_u >= 0.58) if use_bo else np.zeros(ctx.n5, bool)
    bo_d = base & dn_bias & (c5 < ctx.lo5_10) & (c5 < o5) & (close_pos_d >= 0.58) if use_bo else np.zeros(ctx.n5, bool)
    ep_u = base & up_bias & (c5 > vwap5) & (p_l5 <= ctx.ema5_20 + 0.15 * atr5) & (c5 > ctx.ema5_20) & (c5 > o5) & (c5 > p_h5) if use_ema_pb else np.zeros(ctx.n5, bool)
    ep_d = base & dn_bias & (c5 < vwap5) & (p_h5 >= ctx.ema5_20 - 0.15 * atr5) & (c5 < ctx.ema5_20) & (c5 < o5) & (c5 < p_l5) if use_ema_pb else np.zeros(ctx.n5, bool)

    signals: list[dict[str, Any]] = []
    for k in np.flatnonzero(vw_u | vw_d | bo_u | bo_d | ep_u | ep_d):
        if k < 2:
            continue
        if vw_u[k] or bo_u[k] or ep_u[k]:
            side = 1
            if vw_u[k]:
                sl_ref = min(l5[k], l5[k - 1]) - 0.20 * atr5[k]
                min_sl = 1.50 * atr5[k]
                tag = "S1_VWAP"
            elif bo_u[k]:
                min_sl = sl_mult_bo * atr5[k]
                sl_ref = c5[k] - min_sl
                tag = "S1_BO10"
            else:
                sl_ref = min(l5[k], l5[k - 1]) - 0.20 * atr5[k]
                min_sl = 1.45 * atr5[k]
                tag = "S1_EMAPB"
        else:
            side = -1
            if vw_d[k]:
                sl_ref = max(h5[k], h5[k - 1]) + 0.20 * atr5[k]
                min_sl = 1.50 * atr5[k]
                tag = "S1_VWAP"
            elif bo_d[k]:
                min_sl = sl_mult_bo * atr5[k]
                sl_ref = c5[k] + min_sl
                tag = "S1_BO10"
            else:
                sl_ref = max(h5[k], h5[k - 1]) + 0.20 * atr5[k]
                min_sl = 1.45 * atr5[k]
                tag = "S1_EMAPB"

        if use_m1_retrace:
            sig = m1_micro_retrace_entry(
                ctx, int(k), side, retrace_pct=0.20, max_wait=8,
                sl_ref=float(sl_ref), min_sl_dist=float(min_sl * 0.85),
                rr=rr, be_trigger_r=be_trigger_r, tag=tag,
            )
            if sig is not None:
                signals.append(sig)
        else:
            raw_sl = max(min_sl, abs(float(c5[k]) - float(sl_ref)))
            sl = bound_sl(raw_sl, float(atr5[k]))
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": tag}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 2: Tick-Volume Climax Absorption & Order-Flow Imbalance Proxy
# ═════════════════════════════════════════════════════════════════════════════

def strat_2a_orderflow_continuation(
    ctx: PrecomputedContext,
    rr: float = 2.2,
    delta_thresh: float = 1.8,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    """Setup 2A: Cumulative signed delta surge + low-volume counter-bar pullback -> M1 resumption."""
    c5, o5, h5, l5, atr5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5
    sflow = np.where(np.isfinite(ctx.sflow5), ctx.sflow5, 0.0)
    cs = np.cumsum(np.insert(sflow, 0, 0.0))
    cum4_prior = np.full(ctx.n5, np.nan, dtype=np.float64)
    cum4_prior[5:] = cs[5:-1] - cs[1:-5]

    base = ctx.liq5 & ctx.spike_ok5 & np.isfinite(cum4_prior)
    pb_u = (
        base & ctx.h1_up5 & (cum4_prior >= delta_thresh)
        & (c5 < o5) & (ctx.rel_tv5 <= 1.05) & ((o5 - c5) <= 0.9 * atr5)
        & (c5 > ctx.ema5_20 - 0.3 * atr5)
    )
    pb_d = (
        base & ctx.h1_dn5 & (cum4_prior <= -delta_thresh)
        & (c5 > o5) & (ctx.rel_tv5 <= 1.05) & ((c5 - o5) <= 0.9 * atr5)
        & (c5 < ctx.ema5_20 + 0.3 * atr5)
    )

    signals: list[dict[str, Any]] = []
    d = ctx.data
    o1, h1, l1, c1 = d.open, d.high, d.low, d.close
    for k in np.flatnonzero(pb_u | pb_d):
        side = 1 if pb_u[k] else -1
        e = int(ctx.ends5[k])
        if e + 8 >= ctx.n:
            continue
        a5 = float(atr5[k])
        sl_ref = (float(l5[k]) - 0.25 * a5) if side == 1 else (float(h5[k]) + 0.25 * a5)
        for step in range(1, 7):
            i = e + step
            ci = float(c1[i])
            if (side == 1 and ci <= sl_ref) or (side == -1 and ci >= sl_ref):
                break
            resumed = (side == 1 and ci > float(o1[i]) and ci > float(h1[i - 1])) or (
                side == -1 and ci < float(o1[i]) and ci < float(l1[i - 1])
            )
            if resumed:
                sl = bound_sl(max(1.45 * a5, abs(ci - sl_ref)), a5)
                if sl is not None:
                    sig: dict[str, Any] = {"idx": i, "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S2A_OF_CONT"}
                    if be_trigger_r is not None:
                        sig["be_trigger_r"] = be_trigger_r
                    signals.append(sig)
                break
    return signals


def strat_2b_climax_absorption(
    ctx: PrecomputedContext,
    tf: str = "m5",
    vol_mult: float = 1.55,
    rr: float = 2.2,
    require_vwap_stretch: bool = True,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    """Setup 2B: Tick-volume climax rejection wick at 30-bar swing extreme."""
    signals: list[dict[str, Any]] = []
    if tf == "m5":
        c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5
        body_ratio = np.abs(c5 - o5) / rng5
        tv_z = (ctx.tv5 - ctx.tv5_avg20) / np.maximum(ctx.tv5_std20, 1.0)
        vol_spike = (ctx.rel_tv5 >= vol_mult) | (tv_z >= 2.2)
        stretch_u = (h5 - ctx.d_vwap5 >= 0.8 * atr5) if require_vwap_stretch else np.ones(ctx.n5, bool)
        stretch_d = (ctx.d_vwap5 - l5 >= 0.8 * atr5) if require_vwap_stretch else np.ones(ctx.n5, bool)

        base = (
            ctx.liq5 & np.isfinite(atr5) & (atr5 > 0) & np.isfinite(ctx.hi5_30)
            & vol_spike & (body_ratio <= 0.38) & (rng5 >= 1.10 * atr5) & (rng5 <= 3.5 * atr5)
        )
        short_c = base & (h5 > ctx.hi5_30) & (ctx.clv5 <= -0.25) & stretch_u
        long_c = base & (l5 < ctx.lo5_30) & (ctx.clv5 >= 0.25) & stretch_d

        for k in np.flatnonzero(short_c | long_c):
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            wick_sl = (float(c5[k]) - float(l5[k]) + 0.25 * a5) if side == 1 else (float(h5[k]) - float(c5[k]) + 0.25 * a5)
            sl = bound_sl(max(1.25 * a5, wick_sl), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S2B_ABS_M5"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    else:
        d = ctx.data
        c1, o1, h1, l1 = d.close, d.open, d.high, d.low
        rng1 = np.maximum(h1 - l1, 1e-9)
        clv1 = (2.0 * c1 - h1 - l1) / rng1
        body1 = np.abs(c1 - o1) / rng1
        hi30 = prior_rolling_max(h1, 30)
        lo30 = prior_rolling_min(l1, 30)
        rel_tv1 = ctx.m1_tv / np.maximum(ctx.m1_tv_avg20, 1.0)
        tv1_z = (ctx.m1_tv - ctx.m1_tv_avg20) / np.maximum(ctx.m1_tv_std20, 1.0)
        liq1 = liquid_mask_min(d.min_of_day, d.dow)

        m5_ci = ctx.m5["closed_idx"]
        a5_on_m1 = np.full(ctx.n, np.nan, dtype=np.float64)
        vm = m5_ci >= 0
        a5_on_m1[vm] = ctx.atr5[m5_ci[vm]]

        stretch_u = (h1 - ctx.d_vwap >= 0.8 * a5_on_m1) if require_vwap_stretch else np.ones(ctx.n, bool)
        stretch_d = (ctx.d_vwap - l1 >= 0.8 * a5_on_m1) if require_vwap_stretch else np.ones(ctx.n, bool)

        base = (
            liq1 & np.isfinite(ctx.m1_atr14) & np.isfinite(a5_on_m1) & (a5_on_m1 > 0) & np.isfinite(hi30)
            & ((rel_tv1 >= vol_mult) | (tv1_z >= 2.5))
            & (body1 <= 0.35) & (rng1 >= 1.6 * ctx.m1_atr14) & (rng1 <= 4.5 * ctx.m1_atr14)
        )
        short_c = base & (h1 > hi30) & (clv1 <= -0.35) & stretch_u
        long_c = base & (l1 < lo30) & (clv1 >= 0.35) & stretch_d

        for i in np.flatnonzero(short_c | long_c):
            side = 1 if long_c[i] else -1
            a5 = float(a5_on_m1[i])
            wick_sl = (float(c1[i]) - float(l1[i]) + 0.30 * a5) if side == 1 else (float(h1[i]) - float(c1[i]) + 0.30 * a5)
            sl = bound_sl(max(1.25 * a5, wick_sl), a5)
            if sl is not None:
                sig = {"idx": int(i), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S2B_ABS_M1"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    return signals


def strat_2c_orderflow_surge_bo(
    ctx: PrecomputedContext,
    rr: float = 3.0,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    """Setup 2C: Institutional signed order-flow surge (3-bar CLV*rel_tv >= 1.4) + H4/H1 BO10 + M1 retrace."""
    c5, atr5 = ctx.c5, ctx.atr5
    sf = np.where(np.isfinite(ctx.sflow5), ctx.sflow5, 0.0)
    cs = np.cumsum(np.insert(sf, 0, 0.0))
    cum3 = np.full(ctx.n5, np.nan, dtype=np.float64)
    cum3[3:] = cs[4:] - cs[1:-3]  # strictly closed bars k-2, k-1, k

    base = ctx.liq5 & ctx.spike_ok5 & np.isfinite(ctx.hi5_10) & (ctx.m15_adx_5 < 32.0)
    bu = base & ctx.h4_up5 & ctx.h1_up5 & ctx.m15_di_up5 & (cum3 >= 1.4) & (ctx.clv5 >= 0.45) & (ctx.rel_tv5 >= 1.15) & (c5 > ctx.hi5_10)
    bd = base & ctx.h4_dn5 & ctx.h1_dn5 & ctx.m15_di_dn5 & (cum3 <= -1.4) & (ctx.clv5 <= -0.45) & (ctx.rel_tv5 >= 1.15) & (c5 < ctx.lo5_10)

    signals: list[dict[str, Any]] = []
    for k in np.flatnonzero(bu | bd):
        side = 1 if bu[k] else -1
        a5 = float(atr5[k])
        sl_ref = float(c5[k]) - side * 1.65 * a5
        sig = m1_micro_retrace_entry(
            ctx, int(k), side, retrace_pct=0.20, max_wait=7,
            sl_ref=sl_ref, min_sl_dist=1.40 * a5, rr=rr,
            be_trigger_r=be_trigger_r, tag="S2C_OF_SURGE",
        )
        if sig is not None:
            signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 3: Volatility Compression -> Expansion Breakout (Keltner / ATR Squeeze)
# ═════════════════════════════════════════════════════════════════════════════

def strat_3_vol_squeeze_breakout(
    ctx: PrecomputedContext,
    squeeze_mode: str = "atr_ratio",  # "atr_ratio", "bb_kc", "m15_atr"
    rr: float = 2.5,
    use_m1_retrace: bool = False,
    use_h4: bool = False,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5
    if squeeze_mode == "atr_ratio":
        ratio = ctx.atr5_5 / np.maximum(ctx.atr5_30, 1e-9)
        was_sq = prior_rolling_min(ratio, 3) < 0.72
        vol_min = 1.25
    elif squeeze_mode == "bb_kc":
        in_sq = (2.0 * ctx.std5_20 < 1.5 * ctx.atr5_20).astype(np.float64)
        was_sq = prior_rolling_mean(in_sq, 4) >= 0.50
        vol_min = 1.15
    else:  # m15_atr
        was_sq = ctx.m15_atr_ratio_5 < 0.80
        vol_min = 1.10

    close_pos_u = (c5 - l5) / rng5
    close_pos_d = (h5 - c5) / rng5

    base = (
        ctx.liq5 & ctx.spike_ok5 & was_sq & np.isfinite(ctx.hi5_10)
        & (ctx.rel_tv5 >= vol_min) & (ctx.m15_adx_5 < 32.0)
    )
    bo_u = base & ctx.h1_up5 & ctx.m15_di_up5 & (c5 > ctx.hi5_10) & (c5 > o5) & (close_pos_u >= 0.58)
    bo_d = base & ctx.h1_dn5 & ctx.m15_di_dn5 & (c5 < ctx.lo5_10) & (c5 < o5) & (close_pos_d >= 0.58)
    if use_h4:
        bo_u = bo_u & ctx.h4_up5
        bo_d = bo_d & ctx.h4_dn5

    signals: list[dict[str, Any]] = []
    for k in np.flatnonzero(bo_u | bo_d):
        side = 1 if bo_u[k] else -1
        a5 = float(atr5[k])
        box_dist = (float(c5[k]) - float(ctx.lo5_10[k])) if side == 1 else (float(ctx.hi5_10[k]) - float(c5[k]))
        raw_sl = max(1.45 * a5, min(box_dist + 0.15 * a5, 2.2 * a5))
        sl_ref = float(c5[k]) - side * raw_sl

        if use_m1_retrace:
            sig = m1_micro_retrace_entry(
                ctx, int(k), side, retrace_pct=0.20, max_wait=6,
                sl_ref=sl_ref, min_sl_dist=1.35 * a5, rr=rr,
                be_trigger_r=be_trigger_r, tag=f"S3_SQ_{squeeze_mode}",
            )
            if sig is not None:
                signals.append(sig)
        else:
            sl = bound_sl(raw_sl, a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": f"S3_SQ_{squeeze_mode}"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 4: Session-Anchored VWAP Pullback + Trend Continuation (3 Session VWAPs)
# ═════════════════════════════════════════════════════════════════════════════

def strat_4_session_vwap_pullback(
    ctx: PrecomputedContext,
    rr: float = 2.5,
    sep_atr: float = 0.75,
    use_h4: bool = False,
    asia_ny_only: bool = False,
    be_trigger_r: float | None = None,
    lock2: tuple[float, float] | None = None,
) -> list[dict[str, Any]]:
    """
    3 Session-Anchored VWAPs (Asia 00:00, London 07:00, NY 12:00 UTC).
    Requires prior clean separation (> sep_atr * M5 ATR from session VWAP),
    then first controlled pullback touching session VWAP with M1 confirmation.
    """
    c5, o5, h5, l5, atr5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5
    sv = ctx.s_vwap5
    max_sep_u = prior_rolling_max((h5 - sv) / np.maximum(atr5, 1e-9), 10)
    max_sep_d = prior_rolling_max((sv - l5) / np.maximum(atr5, 1e-9), 10)
    above_ratio = prior_rolling_mean((c5 > sv).astype(np.float64), 6)
    below_ratio = prior_rolling_mean((c5 < sv).astype(np.float64), 6)
    p_l5 = shift_1(l5)
    p_h5 = shift_1(h5)

    weekday = (ctx.dow5 >= 0) & (ctx.dow5 <= 4)
    if asia_ny_only:
        sess_ok = (
            (((ctx.mod5 >= 30) & (ctx.mod5 < 210)) | ((ctx.mod5 >= 720) & (ctx.mod5 < 1110)))
            & weekday & ~((ctx.dow5 == 4) & (ctx.mod5 >= 1020))
        )
    else:
        sess_ok = ctx.liq5

    base = sess_ok & ctx.spike_ok5 & (ctx.s_age5 >= 25) & np.isfinite(max_sep_u)
    touch_u = (
        base & ctx.h1_up5 & ctx.m15_up5
        & (max_sep_u >= sep_atr) & (above_ratio >= 0.65)
        & ((l5 <= sv + 0.30 * atr5) | (p_l5 <= sv + 0.30 * atr5))
        & (c5 >= sv - 0.10 * atr5) & (c5 > o5)
    )
    touch_d = (
        base & ctx.h1_dn5 & ctx.m15_dn5
        & (max_sep_d >= sep_atr) & (below_ratio >= 0.65)
        & ((h5 >= sv - 0.30 * atr5) | (p_h5 >= sv - 0.30 * atr5))
        & (c5 <= sv + 0.10 * atr5) & (c5 < o5)
    )
    if use_h4:
        touch_u = touch_u & ctx.h4_up5
        touch_d = touch_d & ctx.h4_dn5

    signals: list[dict[str, Any]] = []
    for k in np.flatnonzero(touch_u | touch_d):
        if k < 2:
            continue
        side = 1 if touch_u[k] else -1
        a5 = float(atr5[k])
        sl_ref = (min(float(l5[k]), float(l5[k - 1])) - 0.25 * a5) if side == 1 else (
            max(float(h5[k]), float(h5[k - 1])) + 0.25 * a5
        )
        sig = m1_micro_retrace_entry(
            ctx, int(k), side, retrace_pct=0.15, max_wait=6,
            sl_ref=sl_ref, min_sl_dist=1.45 * a5, rr=rr,
            be_trigger_r=be_trigger_r, lock2=lock2, tag="S4_SVWAP",
        )
        if sig is not None:
            signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 5: Intraday Momentum Ignition (First-Pullback Micro-Structure)
# ═════════════════════════════════════════════════════════════════════════════

def strat_5_momentum_ignition(
    ctx: PrecomputedContext,
    rr: float = 2.5,
    htf_aligned: bool = True,
    early_disp: bool = False,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    """Impulsive M5 displacement breaking 8-bar high/low -> M1 shallow 25-60% pullback confirm."""
    c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5
    close_pos_u = (c5 - l5) / rng5
    close_pos_d = (h5 - c5) / rng5
    body_r = np.abs(c5 - o5) / rng5

    if early_disp:
        base = (
            ctx.liq5 & np.isfinite(atr5) & (atr5 > 0) & np.isfinite(ctx.hi5_8)
            & (rng5 >= 1.15 * atr5) & (rng5 <= 2.30 * atr5) & (body_r >= 0.55)
            & (ctx.rel_tv5 >= 1.15) & (ctx.m15_adx_5 < 28.0)
        )
        imp_u = base & ctx.h4_up5 & ctx.h1_up5 & ctx.m15_di_up5 & (c5 > ctx.hi5_8) & (c5 > o5) & (close_pos_u >= 0.72)
        imp_d = base & ctx.h4_dn5 & ctx.h1_dn5 & ctx.m15_di_dn5 & (c5 < ctx.lo5_8) & (c5 < o5) & (close_pos_d >= 0.72)
    else:
        base = (
            ctx.liq5 & np.isfinite(atr5) & (atr5 > 0) & np.isfinite(ctx.hi5_8)
            & (rng5 >= 1.50 * atr5) & (rng5 <= 3.20 * atr5) & (ctx.rel_tv5 >= 1.30)
        )
        if htf_aligned:
            base = base & (ctx.m15_adx_5 < 30.0)
        imp_u = base & (c5 > ctx.hi5_8) & (c5 > o5) & (close_pos_u >= 0.75)
        imp_d = base & (c5 < ctx.lo5_8) & (c5 < o5) & (close_pos_d >= 0.75)
        if htf_aligned:
            imp_u = imp_u & ctx.h1_up5 & ctx.m15_di_up5
            imp_d = imp_d & ctx.h1_dn5 & ctx.m15_di_dn5

    signals: list[dict[str, Any]] = []
    for k in np.flatnonzero(imp_u | imp_d):
        side = 1 if imp_u[k] else -1
        a5 = float(atr5[k])
        base_dist = (1.60 * a5) if early_disp else min(float(rng5[k]) * 0.85, 2.2 * a5)
        sl_ref = (float(c5[k]) - base_dist) if side == 1 else (float(c5[k]) + base_dist)
        sig = m1_micro_retrace_entry(
            ctx, int(k), side, retrace_pct=0.25, max_retrace_pct=0.60, max_wait=6,
            sl_ref=sl_ref, min_sl_dist=1.40 * a5, rr=rr,
            be_trigger_r=be_trigger_r, tag="S5_IGNITE",
        )
        if sig is not None:
            signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 6: Failed Breakout / Liquidity Trap (Turtle Soup on M5 / M15)
# ═════════════════════════════════════════════════════════════════════════════

def strat_6_turtle_soup(
    ctx: PrecomputedContext,
    variant: str = "m5_1bar",  # "m5_1bar", "m5_2bar", "m5_2bar_h4", "m15_12bar"
    rr: float = 2.2,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    signals: list[dict[str, Any]] = []
    c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5

    if variant == "m5_1bar":
        base = ctx.liq5 & ctx.spike_ok5 & np.isfinite(ctx.hi5_20)
        short_c = base & (h5 >= ctx.hi5_20 + 0.25 * atr5) & (c5 < ctx.hi5_20) & ((h5 - c5) / rng5 >= 0.55) & ((h5 - ctx.d_vwap5) >= 0.60 * atr5)
        long_c = base & (l5 <= ctx.lo5_20 - 0.25 * atr5) & (c5 > ctx.lo5_20) & ((c5 - l5) / rng5 >= 0.55) & ((ctx.d_vwap5 - l5) >= 0.60 * atr5)
        for k in np.flatnonzero(short_c | long_c):
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            spike_dist = (float(c5[k]) - float(l5[k]) + 0.25 * a5) if side == 1 else (float(h5[k]) - float(c5[k]) + 0.25 * a5)
            sl = bound_sl(max(1.30 * a5, spike_dist), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S6_m5_1bar"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)

    elif variant in ("m5_2bar", "m5_2bar_h4"):
        p_c = shift_1(c5)
        p_h = shift_1(h5)
        p_l = shift_1(l5)
        p_hi20 = shift_1(ctx.hi5_20)
        p_lo20 = shift_1(ctx.lo5_20)
        base = ctx.liq5 & ctx.spike_ok5 & np.isfinite(p_hi20)

        if variant == "m5_2bar":
            short_c = base & (p_c > p_hi20) & (np.maximum(p_h, h5) >= p_hi20 + 0.20 * atr5) & (c5 < p_hi20) & (c5 < o5) & ((o5 - c5) >= 0.45 * rng5)
            long_c = base & (p_c < p_lo20) & (np.minimum(p_l, l5) <= p_lo20 - 0.20 * atr5) & (c5 > p_lo20) & (c5 > o5) & ((c5 - o5) >= 0.45 * rng5)
        else:
            # Smart-money stop hunt aligned with H4 + H1 macro trend
            short_c = base & ctx.h4_dn5 & ctx.h1_dn5 & (p_c > p_hi20) & (c5 < p_hi20) & (c5 < o5) & ((o5 - c5) >= 0.45 * rng5)
            long_c = base & ctx.h4_up5 & ctx.h1_up5 & (p_c < p_lo20) & (c5 > p_lo20) & (c5 > o5) & ((c5 - o5) >= 0.45 * rng5)

        for k in np.flatnonzero(short_c | long_c):
            if k < 2:
                continue
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            ext = min(float(l5[k]), float(l5[k - 1])) if side == 1 else max(float(h5[k]), float(h5[k - 1]))
            sl = bound_sl(max(1.40 * a5, abs(float(c5[k]) - ext) + 0.25 * a5), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": f"S6_{variant}"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)

    elif variant == "m15_12bar":
        m15 = ctx.m15
        c15, h15, l15 = m15["close"], m15["high"], m15["low"]
        a15 = ctx.m15_atr14
        rng15 = np.maximum(h15 - l15, 1e-9)
        ends15 = m15["ends"]
        liq15 = liquid_mask_min(ctx.data.min_of_day[ends15], ctx.data.dow[ends15])
        base = liq15 & np.isfinite(a15) & (a15 > 0) & np.isfinite(ctx.m15_hi12) & (rng15 <= 2.8 * a15)
        short_c = base & (h15 >= ctx.m15_hi12 + 0.20 * a15) & (c15 < ctx.m15_hi12) & ((h15 - c15) / rng15 >= 0.50)
        long_c = base & (l15 <= ctx.m15_lo12 - 0.20 * a15) & (c15 > ctx.m15_lo12) & ((c15 - l15) / rng15 >= 0.50)
        for j in np.flatnonzero(short_c | long_c):
            side = 1 if long_c[j] else -1
            a = float(a15[j])
            spike_dist = (float(c15[j]) - float(l15[j]) + 0.15 * a) if side == 1 else (float(h15[j]) - float(c15[j]) + 0.15 * a)
            sl = bound_sl(max(0.85 * a, spike_dist), a * 0.6)
            if sl is not None:
                sig = {"idx": int(ends15[j]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S6_m15_12bar"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 7: London AM/PM Fix & Shanghai Open Directional Drift / Reversal
# ═════════════════════════════════════════════════════════════════════════════

def strat_7_session_windows(
    ctx: PrecomputedContext,
    mode: str = "open_mom",   # "open_mom", "open_mom_h4", "open_sweep_reclaim", "fix_fade"
    rr: float = 2.5,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5
    mod5, dow5 = ctx.mod5, ctx.dow5
    weekday = (dow5 >= 0) & (dow5 <= 4)
    signals: list[dict[str, Any]] = []

    if mode in ("open_mom", "open_mom_h4"):
        # Structural opening impulse windows:
        # Shanghai Open: 01:00-01:25 | London Open: 07:00-08:15 | NY Cash Open: 13:30-14:25 UTC
        in_win = (
            ((mod5 >= 60) & (mod5 <= 85))
            | ((mod5 >= 420) & (mod5 <= 495))
            | ((mod5 >= 810) & (mod5 <= 865))
        ) & weekday

        ret15 = (c5 - shift_n(c5, 3)) / np.maximum(atr5, 1e-9)
        base = in_win & ctx.spike_ok5 & np.isfinite(ret15) & np.isfinite(ctx.hi5_8)
        long_c = base & ctx.h1_up5 & ctx.m15_di_up5 & (ret15 >= 0.55) & (c5 > o5) & (c5 > ctx.hi5_8)
        short_c = base & ctx.h1_dn5 & ctx.m15_di_dn5 & (ret15 <= -0.55) & (c5 < o5) & (c5 < ctx.lo5_8)
        if mode == "open_mom_h4":
            long_c = long_c & ctx.h4_up5
            short_c = short_c & ctx.h4_dn5

        for k in np.flatnonzero(long_c | short_c):
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            sl_ref = float(c5[k]) - side * 1.65 * a5
            sig = m1_micro_retrace_entry(
                ctx, int(k), side, retrace_pct=0.20, max_wait=6,
                sl_ref=sl_ref, min_sl_dist=1.45 * a5, rr=rr,
                be_trigger_r=be_trigger_r, tag=f"S7_{mode}",
            )
            if sig is not None:
                signals.append(sig)

    elif mode == "open_sweep_reclaim":
        in_win = (
            ((mod5 >= 55) & (mod5 <= 120))
            | ((mod5 >= 415) & (mod5 <= 510))
            | ((mod5 >= 800) & (mod5 <= 900))
        ) & weekday
        hi24 = prior_rolling_max(h5, 24)
        lo24 = prior_rolling_min(l5, 24)
        p_h, p_l = shift_1(h5), shift_1(l5)
        p_hi24, p_lo24 = shift_1(hi24), shift_1(lo24)
        base = in_win & ctx.spike_ok5 & np.isfinite(p_hi24)

        short_c = base & (((h5 >= hi24 + 0.15 * atr5) & (c5 < hi24)) | ((p_h >= p_hi24 + 0.15 * atr5) & (c5 < p_hi24))) & (c5 < o5) & ((h5 - c5) / rng5 >= 0.55)
        long_c = base & (((l5 <= lo24 - 0.15 * atr5) & (c5 > lo24)) | ((p_l <= p_lo24 - 0.15 * atr5) & (c5 > p_lo24))) & (c5 > o5) & ((c5 - l5) / rng5 >= 0.55)
        for k in np.flatnonzero(short_c | long_c):
            if k < 2:
                continue
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            ext = min(float(l5[k]), float(l5[k - 1])) if side == 1 else max(float(h5[k]), float(h5[k - 1]))
            sl = bound_sl(max(1.40 * a5, abs(float(c5[k]) - ext) + 0.25 * a5), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S7_JUDAS"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)

    elif mode == "fix_fade":
        in_win = (
            ((mod5 >= 90) & (mod5 <= 125))
            | ((mod5 >= 625) & (mod5 <= 665))
            | ((mod5 >= 895) & (mod5 <= 940))
        ) & weekday
        ret45 = (c5 - shift_n(c5, 9)) / np.maximum(atr5, 1e-9)
        base = in_win & ctx.spike_ok5 & np.isfinite(ret45)
        short_c = base & (ret45 >= 1.30) & (c5 < o5) & ((h5 - c5) / rng5 >= 0.60)
        long_c = base & (ret45 <= -1.30) & (c5 > o5) & ((c5 - l5) / rng5 >= 0.60)
        for k in np.flatnonzero(short_c | long_c):
            side = 1 if long_c[k] else -1
            a5 = float(atr5[k])
            wick = (float(c5[k]) - float(l5[k]) + 0.25 * a5) if side == 1 else (float(h5[k]) - float(c5[k]) + 0.25 * a5)
            sl = bound_sl(max(1.45 * a5, wick), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr, "tag": "S7_FIX_FADE"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 8: Micro-Regime Momentum Continuation (Donchian + Efficiency Ratio Gate)
# ═════════════════════════════════════════════════════════════════════════════

def strat_8_er_regime(
    ctx: PrecomputedContext,
    mode: str = "mom_only",   # "mom_only", "fade_only", "dual"
    er_tf: str = "m15",       # "m15" or "h1"
    er_min: float = 0.35,
    use_h4: bool = False,
    rr_mom: float = 2.5,
    rr_fade: float = 2.2,
    use_m1_retrace: bool = True,
    be_trigger_r: float | None = None,
) -> list[dict[str, Any]]:
    c5, o5, h5, l5, atr5, rng5 = ctx.c5, ctx.o5, ctx.h5, ctx.l5, ctx.atr5, ctx.rng5
    er = ctx.m15_er_5 if er_tf == "m15" else ctx.h1_er_5
    base = ctx.liq5 & ctx.spike_ok5 & np.isfinite(er) & np.isfinite(ctx.hi5_20)
    close_pos_u = (c5 - l5) / rng5
    close_pos_d = (h5 - c5) / rng5

    signals: list[dict[str, Any]] = []

    if mode in ("mom_only", "dual"):
        mom_gate = base & (er >= er_min) & (ctx.m15_adx_5 < 34.0)
        mom_u = mom_gate & ctx.h1_up5 & ctx.m15_di_up5 & (c5 > ctx.hi5_10) & (c5 > o5) & (close_pos_u >= 0.58)
        mom_d = mom_gate & ctx.h1_dn5 & ctx.m15_di_dn5 & (c5 < ctx.lo5_10) & (c5 < o5) & (close_pos_d >= 0.58)
        if use_h4:
            mom_u = mom_u & ctx.h4_up5
            mom_d = mom_d & ctx.h4_dn5

        for k in np.flatnonzero(mom_u | mom_d):
            side = 1 if mom_u[k] else -1
            a5 = float(atr5[k])
            sl_ref = float(c5[k]) - side * 1.65 * a5
            if use_m1_retrace:
                sig = m1_micro_retrace_entry(
                    ctx, int(k), side, retrace_pct=0.20, max_wait=7,
                    sl_ref=sl_ref, min_sl_dist=1.45 * a5, rr=rr_mom,
                    be_trigger_r=be_trigger_r, tag=f"S8_ER_MOM_{er_tf}",
                )
                if sig is not None:
                    signals.append(sig)
            else:
                sl = bound_sl(1.65 * a5, a5)
                if sl is not None:
                    sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr_mom, "tag": f"S8_ER_MOM_{er_tf}"}
                    if be_trigger_r is not None:
                        sig["be_trigger_r"] = be_trigger_r
                    signals.append(sig)

    if mode in ("fade_only", "dual"):
        fade_gate = base & (er <= 0.20) & (ctx.m15_adx_5 < 24.0)
        fade_short = fade_gate & (h5 >= ctx.hi5_15 + 0.15 * atr5) & (c5 < ctx.hi5_15) & ((h5 - c5) / rng5 >= 0.55) & ((h5 - ctx.ema5_20) >= 1.1 * atr5)
        fade_long = fade_gate & (l5 <= ctx.lo5_15 - 0.15 * atr5) & (c5 > ctx.lo5_15) & ((c5 - l5) / rng5 >= 0.55) & ((ctx.ema5_20 - l5) >= 1.1 * atr5)
        for k in np.flatnonzero(fade_short | fade_long):
            side = 1 if fade_long[k] else -1
            a5 = float(atr5[k])
            wick = (float(c5[k]) - float(l5[k]) + 0.25 * a5) if side == 1 else (float(h5[k]) - float(c5[k]) + 0.25 * a5)
            sl = bound_sl(max(1.35 * a5, wick), a5)
            if sl is not None:
                sig = {"idx": int(ctx.ends5[k]), "side": side, "sl_dist": sl, "tp_dist": sl * rr_fade, "tag": f"S8_ER_FADE_{er_tf}"}
                if be_trigger_r is not None:
                    sig["be_trigger_r"] = be_trigger_r
                signals.append(sig)

    signals.sort(key=lambda s: s["idx"])
    return signals


# ─── Zero-Lookahead Truncation Invariance Self-Test ──────────────────────────

def verify_zero_lookahead(data: MarketData, full_ctx: PrecomputedContext) -> dict[str, Any]:
    """
    Truncate MarketData strictly at 2026-07-15 14:00 UTC, rebuild PrecomputedContext from
    scratch, and assert bit-for-bit signal identity on all signals <= cutoff_idx - 20.
    """
    cutoff_ts = int(dt.datetime(2026, 7, 15, 14, 0, tzinfo=dt.timezone.utc).timestamp())
    cut_n = int(np.searchsorted(data.time, cutoff_ts, side="right"))
    trunc_data = MarketData(
        time=data.time[:cut_n],
        open=data.open[:cut_n],
        high=data.high[:cut_n],
        low=data.low[:cut_n],
        close=data.close[:cut_n],
        tv=data.tv[:cut_n],
        spread_usd=data.spread_usd[:cut_n],
        day_id=data.day_id[:cut_n],
        min_of_day=data.min_of_day[:cut_n],
        dow=data.dow[:cut_n],
        month_key=data.month_key[:cut_n],
    )
    trunc_ctx = PrecomputedContext(trunc_data, verbose=False)
    safe_lim = cut_n - 20

    checks = [
        ("S1I_Cascade_BO10_H4_3.0R_BE1.5", lambda c: strat_1_mtf_cascade(c, "bo10_h4", rr=3.0, be_trigger_r=1.5)),
        ("S4G_SessVWAP_H4_AsiaNY_3.0R_BE1.5", lambda c: strat_4_session_vwap_pullback(c, rr=3.0, sep_atr=0.75, use_h4=True, asia_ny_only=True, be_trigger_r=1.5)),
        ("S7A_SessOpen_Mom_2.5R", lambda c: strat_7_session_windows(c, "open_mom", rr=2.5)),
        ("S8G_ER_M15_H4_3.0R_BE1.5", lambda c: strat_8_er_regime(c, "mom_only", er_tf="m15", er_min=0.32, use_h4=True, rr_mom=3.0, be_trigger_r=1.5)),
    ]
    report: dict[str, Any] = {"cutoff_utc": "2026-07-15T14:00:00Z", "all_passed": True, "details": {}}
    for name, fn in checks:
        f_sigs = [(s["idx"], s["side"], round(s["sl_dist"], 6), round(s["tp_dist"], 6)) for s in fn(full_ctx) if s["idx"] <= safe_lim]
        t_sigs = [(s["idx"], s["side"], round(s["sl_dist"], 6), round(s["tp_dist"], 6)) for s in fn(trunc_ctx) if s["idx"] <= safe_lim]
        ok = (f_sigs == t_sigs)
        report["details"][name] = {"identical": ok, "signals_checked": len(f_sigs)}
        if not ok:
            report["all_passed"] = False
            raise RuntimeError(f"LOOKAHEAD DETECTED in {name}: full={len(f_sigs)} vs trunc={len(t_sigs)}")
    print(f"[Audit] Zero-Lookahead Truncation Invariance Test PASSED (4/4 core alphas, bit-for-bit identical up to {cutoff_ts})!")
    return report


# ─── Robustness Flags & Leaderboard ──────────────────────────────────────────

def robustness_flags(res: dict[str, Any]) -> dict[str, Any]:
    r26 = res["2026_base"]
    r26s = res["2026_stress"]
    h1 = res["2026_h1"]
    h2 = res["2026_h2"]
    r25 = res["2025_base"]
    r24 = res["2024_base"]

    pass_26_base = r26["net_usd"] > 0 and r26["profit_factor"] >= 1.05
    pass_26_stress = r26s["net_usd"] > 0 and r26s["profit_factor"] >= 1.02
    pass_h1_h2 = h1["net_usd"] > 0 and h2["net_usd"] > 0
    pass_25_oos = r25["net_usd"] > 0 and r25["profit_factor"] >= 1.02
    pass_24_oos = r24["net_usd"] > 0 and r24["profit_factor"] >= 1.00
    freq_ge_2 = r26["trades_per_day"] >= 2.0

    checks_passed = int(pass_26_base) + int(pass_26_stress) + int(pass_h1_h2) + int(pass_25_oos)
    return {
        "pass_26_base": pass_26_base,
        "pass_26_stress": pass_26_stress,
        "pass_h1_h2": pass_h1_h2,
        "pass_25_oos": pass_25_oos,
        "pass_24_oos": pass_24_oos,
        "freq_ge_2": freq_ge_2,
        "all_4_core": (checks_passed == 4),
        "all_5_incl_24": (checks_passed == 4 and pass_24_oos),
        "checks_passed": checks_passed,
    }


def print_leaderboard(results: list[dict[str, Any]]):
    hdr = (
        f"{'Strategy':36s} | {'T/d':>4s} | {'26Base $':>8s} {'PF':>5s} {'WR%':>5s} {'DD%':>5s} {'Sh':>5s} {'Mo':>5s} | "
        f"{'26Strs $':>8s} {'PF':>5s} | {'H1 $':>7s} {'H2 $':>7s} | {'25OOS $':>8s} {'PF':>5s} | {'24OOS $':>7s} | {'STATUS'}"
    )
    print("\n" + "=" * len(hdr))
    print(hdr)
    print("=" * len(hdr))

    ordered = sorted(
        results,
        key=lambda r: (
            r["flags"]["all_5_incl_24"],
            r["flags"]["all_4_core"],
            r["flags"]["checks_passed"],
            r["2026_stress"]["net_usd"],
        ),
        reverse=True,
    )
    for r in ordered:
        b = r["2026_base"]
        s = r["2026_stress"]
        h1 = r["2026_h1"]
        h2 = r["2026_h2"]
        y25 = r["2025_base"]
        y24 = r["2024_base"]
        f = r["flags"]
        mo = f"{b['profitable_months']}/{b['total_months']}"
        badge = "PASS5*" if f["all_5_incl_24"] else ("PASS4" if f["all_4_core"] else f"{f['checks_passed']}/4")
        print(
            f"{r['name'][:36]:36s} | {b['trades_per_day']:4.2f} | "
            f"{b['net_usd']:+8.0f} {b['profit_factor']:5.2f} {b['win_rate']:5.1f} {b['max_dd_pct']:5.1f} {b['sharpe_daily']:+5.2f} {mo:>5s} | "
            f"{s['net_usd']:+8.0f} {s['profit_factor']:5.2f} | "
            f"{h1['net_usd']:+7.0f} {h2['net_usd']:+7.0f} | "
            f"{y25['net_usd']:+8.0f} {y25['profit_factor']:5.2f} | "
            f"{y24['net_usd']:+7.0f} | {badge}"
        )
    print("=" * len(hdr))


def main():
    t_start = time.perf_counter()
    print("[Agent 2] Loading XAUUSD 1m 2024-2026 dataset...")
    data = MarketData.load()
    ctx = PrecomputedContext(data)
    rules = AccountRules()

    # Run mathematical zero-lookahead truncation audit first
    leakage_audit = verify_zero_lookahead(data, ctx)

    # Pre-build core winning component signals for clean reuse in portfolio combos
    sig_s1_bo10_h4 = strat_1_mtf_cascade(ctx, "bo10_h4", rr=3.0, use_m1_retrace=True, be_trigger_r=1.5)
    sig_s1_bo10_lon = strat_1_mtf_cascade(ctx, "bo10_h4_lon", rr=3.0, use_m1_retrace=True, be_trigger_r=1.5)
    sig_s4_svwap_h4_be = strat_4_session_vwap_pullback(ctx, rr=3.0, sep_atr=0.75, use_h4=True, asia_ny_only=True, be_trigger_r=1.5)
    sig_s4_svwap_h4_2lock = strat_4_session_vwap_pullback(ctx, rr=3.0, sep_atr=0.75, use_h4=True, asia_ny_only=True, be_trigger_r=1.4, lock2=(2.2, 1.2))
    sig_s7_open_mom = strat_7_session_windows(ctx, "open_mom", rr=2.5)
    sig_s8_er_h4_be = strat_8_er_regime(ctx, "mom_only", er_tf="m15", er_min=0.32, use_h4=True, rr_mom=3.0, use_m1_retrace=True, be_trigger_r=1.5)

    specs: list[tuple[str, str, list[dict[str, Any]], list[str] | None]] = [
        # ── 1. Upgraded MTF Cascade Multi-Session (Asia + London + NY) ──
        ("S1A_Cascade_Full_2.2R",            "1_MTF_Cascade", strat_1_mtf_cascade(ctx, "full", rr=2.2, use_m1_retrace=True), None),
        ("S1B_Cascade_Full_3.0R",            "1_MTF_Cascade", strat_1_mtf_cascade(ctx, "full", rr=3.0, use_m1_retrace=True), None),
        ("S1C_Cascade_BO10_H4_2.5R",         "1_MTF_Cascade", strat_1_mtf_cascade(ctx, "bo10_h4", rr=2.5, use_m1_retrace=True), None),
        ("S1D_Cascade_BO10_H4_3.0R_BE1.5",   "1_MTF_Cascade", sig_s1_bo10_h4, None),
        ("S1E_Cascade_RelaxHF_2.2R",         "1_MTF_Cascade", strat_1_mtf_cascade(ctx, "relaxed_hf", rr=2.2, use_m1_retrace=True), None),

        # ── 2. Tick-Volume Climax Absorption & Order-Flow Imbalance Proxy ──
        ("S2A_OrderFlow_Cont_2.2R",          "2_OrderFlow",   strat_2a_orderflow_continuation(ctx, rr=2.2, delta_thresh=1.8), None),
        ("S2B_ClimaxAbs_M5_2.2R",            "2_OrderFlow",   strat_2b_climax_absorption(ctx, tf="m5", vol_mult=1.55, rr=2.2), None),
        ("S2C_ClimaxAbs_M1_2.2R",            "2_OrderFlow",   strat_2b_climax_absorption(ctx, tf="m1", vol_mult=1.70, rr=2.2), None),
        ("S2D_OrderFlow_SurgeBO_H4_2.5R",    "2_OrderFlow",   strat_2c_orderflow_surge_bo(ctx, rr=2.5), None),
        ("S2E_OrderFlow_SurgeBO_H4_3.0R",    "2_OrderFlow",   strat_2c_orderflow_surge_bo(ctx, rr=3.0), None),

        # ── 3. Volatility Compression -> Expansion Breakout (Keltner / ATR Squeeze) ──
        ("S3A_VolSqueeze_ATR_2.5R",          "3_VolSqueeze",  strat_3_vol_squeeze_breakout(ctx, "atr_ratio", rr=2.5, use_m1_retrace=False), None),
        ("S3B_VolSqueeze_ATR_3.0R_M1r",      "3_VolSqueeze",  strat_3_vol_squeeze_breakout(ctx, "atr_ratio", rr=3.0, use_m1_retrace=True), None),
        ("S3C_VolSqueeze_BBKC_2.5R",         "3_VolSqueeze",  strat_3_vol_squeeze_breakout(ctx, "bb_kc", rr=2.5, use_m1_retrace=False), None),
        ("S3D_VolSqueeze_BBKC_H4_3.0_BE",    "3_VolSqueeze",  strat_3_vol_squeeze_breakout(ctx, "bb_kc", rr=3.0, use_m1_retrace=True, use_h4=True, be_trigger_r=1.5), None),
        ("S3E_VolSqueeze_M15_H4_2.5R",       "3_VolSqueeze",  strat_3_vol_squeeze_breakout(ctx, "m15_atr", rr=2.5, use_m1_retrace=True, use_h4=True), None),

        # ── 4. Session-Anchored VWAP Pullback + Trend Continuation (3 Session VWAPs) ──
        ("S4A_SessVWAP_3Sess_2.5R",          "4_SessVWAP",    strat_4_session_vwap_pullback(ctx, rr=2.5, sep_atr=0.80, use_h4=False, asia_ny_only=False), None),
        ("S4B_SessVWAP_3Sess_3.0R_BE1.5",    "4_SessVWAP",    strat_4_session_vwap_pullback(ctx, rr=3.0, sep_atr=0.80, use_h4=False, asia_ny_only=False, be_trigger_r=1.5), None),
        ("S4C_SessVWAP_H4_3Sess_3.0R_BE",    "4_SessVWAP",    strat_4_session_vwap_pullback(ctx, rr=3.0, sep_atr=0.75, use_h4=True, asia_ny_only=False, be_trigger_r=1.5), None),
        ("S4D_SessVWAP_H4_AsiaNY_2.5R",      "4_SessVWAP",    strat_4_session_vwap_pullback(ctx, rr=2.5, sep_atr=0.75, use_h4=True, asia_ny_only=True), None),
        ("S4E_SessVWAP_H4_AsiaNY_3.0_BE",    "4_SessVWAP",    sig_s4_svwap_h4_be, None),
        ("S4F_SessVWAP_H4_AsiaNY_2Lock",     "4_SessVWAP",    sig_s4_svwap_h4_2lock, None),

        # ── 5. Intraday Momentum Ignition (First-Pullback Micro-Structure) ──
        ("S5A_MomIgnite_HTF_2.2R",           "5_MomIgnite",   strat_5_momentum_ignition(ctx, rr=2.2, htf_aligned=True, early_disp=False), None),
        ("S5B_MomIgnite_HTF_3.0R_BE1.5",     "5_MomIgnite",   strat_5_momentum_ignition(ctx, rr=3.0, htf_aligned=True, early_disp=False, be_trigger_r=1.5), None),
        ("S5C_MomIgnite_Raw_2.5R",           "5_MomIgnite",   strat_5_momentum_ignition(ctx, rr=2.5, htf_aligned=False, early_disp=False), None),
        ("S5D_MomIgnite_EarlyDisp_H4_2.5",   "5_MomIgnite",   strat_5_momentum_ignition(ctx, rr=2.5, htf_aligned=True, early_disp=True), None),

        # ── 6. Failed Breakout / Liquidity Trap (Turtle Soup on M5 / M15) ──
        ("S6A_TurtleSoup_M5_1bar_2.2R",      "6_TurtleSoup",  strat_6_turtle_soup(ctx, "m5_1bar", rr=2.2), None),
        ("S6B_TurtleSoup_M5_2bar_2.2R",      "6_TurtleSoup",  strat_6_turtle_soup(ctx, "m5_2bar", rr=2.2), None),
        ("S6C_TurtleSoup_2bar_H4_2.5R",      "6_TurtleSoup",  strat_6_turtle_soup(ctx, "m5_2bar_h4", rr=2.5), None),
        ("S6D_TurtleSoup_M15_12bar_2.2R",    "6_TurtleSoup",  strat_6_turtle_soup(ctx, "m15_12bar", rr=2.2), None),

        # ── 7. London AM/PM Fix & Shanghai Open Directional Drift / Reversal ──
        ("S7A_SessOpen_Mom_2.5R",            "7_SessEvents",  sig_s7_open_mom, None),
        ("S7B_SessOpen_Mom_3.0R",            "7_SessEvents",  strat_7_session_windows(ctx, "open_mom", rr=3.0), None),
        ("S7C_SessOpen_Mom_H4_2.5R",         "7_SessEvents",  strat_7_session_windows(ctx, "open_mom_h4", rr=2.5), None),
        ("S7D_SessOpen_Judas_2.2R",          "7_SessEvents",  strat_7_session_windows(ctx, "open_sweep_reclaim", rr=2.2), None),
        ("S7E_FixFade_AM_PM_2.2R",           "7_SessEvents",  strat_7_session_windows(ctx, "fix_fade", rr=2.2), None),

        # ── 8. Micro-Regime Momentum Continuation (Donchian + Efficiency Ratio Gate) ──
        ("S8A_ER_M15_Mom_2.5R",              "8_ER_Regime",   strat_8_er_regime(ctx, "mom_only", er_tf="m15", er_min=0.35, use_h4=False, rr_mom=2.5), None),
        ("S8B_ER_H1_Mom_2.5R",               "8_ER_Regime",   strat_8_er_regime(ctx, "mom_only", er_tf="h1",  er_min=0.35, use_h4=False, rr_mom=2.5), None),
        ("S8C_ER_M15_H4_Mom_3.0R_BE1.5",     "8_ER_Regime",   sig_s8_er_h4_be, None),
        ("S8D_ER_M15_Fade_2.2R",             "8_ER_Regime",   strat_8_er_regime(ctx, "fade_only", er_tf="m15", rr_fade=2.2), None),
        ("S8E_ER_M15_Dual_2.5R_2.2R",        "8_ER_Regime",   strat_8_er_regime(ctx, "dual", er_tf="m15", er_min=0.35, rr_mom=2.5, rr_fade=2.2), None),

        # ── 9. Institutional Multi-Alpha Portfolios (Cross-Year Verified Components Only) ──
        (
            "PORT_A_Core3_S7A_S4E_S8C",
            "9_Portfolio",
            sorted(sig_s7_open_mom + sig_s4_svwap_h4_be + sig_s8_er_h4_be, key=lambda s: s["idx"]),
            ["S7A_SessOpen_Mom_2.5R", "S4E_SessVWAP_H4_AsiaNY_3.0_BE", "S8C_ER_M15_H4_Mom_3.0R_BE1.5"],
        ),
        (
            "PORT_B_Core3_2Lock_S7A_S4F_S8C",
            "9_Portfolio",
            sorted(sig_s7_open_mom + sig_s4_svwap_h4_2lock + sig_s8_er_h4_be, key=lambda s: s["idx"]),
            ["S7A_SessOpen_Mom_2.5R", "S4F_SessVWAP_H4_AsiaNY_2Lock", "S8C_ER_M15_H4_Mom_3.0R_BE1.5"],
        ),
        (
            "PORT_C_SlotSplit4_LonBO10",
            "9_Portfolio",
            sorted(sig_s7_open_mom + sig_s4_svwap_h4_be + sig_s8_er_h4_be + sig_s1_bo10_lon, key=lambda s: s["idx"]),
            ["S7A_SessOpen_Mom_2.5R", "S4E_SessVWAP_H4_AsiaNY_3.0_BE", "S8C_ER_M15_H4_Mom_3.0R_BE1.5", "S1_BO10_H4_LonOnly"],
        ),
        (
            "PORT_D_HighFreq4_2.0pd",
            "9_Portfolio",
            sorted(sig_s7_open_mom + sig_s4_svwap_h4_be + sig_s8_er_h4_be + sig_s1_bo10_h4, key=lambda s: s["idx"]),
            ["S7A_SessOpen_Mom_2.5R", "S4E_SessVWAP_H4_AsiaNY_3.0_BE", "S8C_ER_M15_H4_Mom_3.0R_BE1.5", "S1D_Cascade_BO10_H4_3.0R_BE1.5"],
        ),
    ]

    results: list[dict[str, Any]] = []
    for name, family, sigs, comps in specs:
        res = evaluate_suite(data, sigs, name, rules)
        res["family"] = family
        res["raw_signals_total"] = len(sigs)
        if comps is not None:
            res["components"] = comps
        res["flags"] = robustness_flags(res)
        results.append(res)

    print_leaderboard(results)

    # Print highlighted winners summary
    pass5 = [r for r in results if r["flags"]["all_5_incl_24"]]
    pass4 = [r for r in results if r["flags"]["all_4_core"] and not r["flags"]["all_5_incl_24"]]
    print(f"\n[Summary] Total Variants: {len(results)} | PASS5* (2024+2025+2026 Base/Stress/H1/H2): {len(pass5)} | PASS4 (2025+2026 Base/Stress/H1/H2): {len(pass4)}")
    print("\nTop PASS5* Institutional Strategies (Profitable Across 2024, 2025, 2026 Base, 2026 Stress 2x, 2026 H1 & H2):")
    for r in sorted(pass5, key=lambda x: x["2026_stress"]["net_usd"], reverse=True):
        b, s, h1, h2, y25, y24 = r["2026_base"], r["2026_stress"], r["2026_h1"], r["2026_h2"], r["2025_base"], r["2024_base"]
        print(
            f"  * {r['name']:32s} | {b['trades_per_day']:.2f}/d | 26Base: {b['net_usd']:+8.2f}$ (PF {b['profit_factor']:.2f}, Sh {b['sharpe_daily']:+.2f}, DD {b['max_dd_pct']:.1f}%) | "
            f"26Strs: {s['net_usd']:+8.2f}$ (PF {s['profit_factor']:.2f}) | H1/H2: {h1['net_usd']:+.0f}/{h2['net_usd']:+.0f} | "
            f"25OOS: {y25['net_usd']:+.0f}$ (PF {y25['profit_factor']:.2f}) | 24OOS: {y24['net_usd']:+.0f}$ (PF {y24['profit_factor']:.2f})"
        )

    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "agent": "Agent 2: Institutional Microstructure & Session Alpha Researcher",
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
        "zero_lookahead_audit": leakage_audit,
        "account_rules": {
            "initial_capital": rules.initial_capital,
            "lot_size": rules.lot_size,
            "max_loss_usd": rules.max_loss_usd,
            "min_rr": rules.min_rr,
            "max_rr": rules.max_rr,
            "cooldown_bars": rules.cooldown_bars,
        },
        "summary_counts": {
            "total_variants": len(results),
            "pass_5_incl_2024": len(pass5),
            "pass_4_core_2025_2026": len(pass5) + len(pass4),
            "freq_ge_2_and_pass5": sum(1 for r in pass5 if r["flags"]["freq_ge_2"]),
        },
        "results": results,
    }
    RESULTS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\n[Agent 2] Saved full JSON results -> {RESULTS_PATH} ({time.perf_counter() - t_start:.1f}s total)")


if __name__ == "__main__":
    main()
