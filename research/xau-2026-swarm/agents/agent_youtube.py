"""
Agent 1: YouTube & Retail Strategy Claims Auditor
=================================================
Ruthless, zero-look-ahead audit of the 10 most famous/viral YouTube XAUUSD
strategies (and RR variants 2R / 2.5R / 3R) on real 2024-2026 MT5 M1 data.

Account & Risk Specs (enforced by engine.py):
  - Capital: $5,000 | Lot: 0.10 ($10/$1 move) | Max risk cap: 4% ($200/trade & /day)
  - ATR-normalized / structural SL capped <= $19.0 (fits $200 cap even under STRESS_COST)
  - Minimum RR >= 2.0 (tested across 2.0R, 2.5R, 3.0R)
  - Zero look-ahead: strictly closed M1/M5/M15/H1 bars; entry at signal_idx + 1 open.
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

SWARM_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SWARM_DIR))

import engine as E  # noqa: E402

RESULTS_PATH = SWARM_DIR / "results" / "youtube_results.json"
MAX_SL_USD = 19.0


# ─── Shared Causal Precomputations ───────────────────────────────────────────

def compute_daily_vwap_and_sd(md: E.MarketData) -> tuple[np.ndarray, np.ndarray]:
    """Strictly causal UTC-day rolling VWAP and volume-weighted std dev on M1 bars."""
    tp = (md.high + md.low + md.close) / 3.0
    v = np.maximum(1.0, md.tv.astype(np.float64))
    pv = tp * v
    pv2 = tp * tp * v
    n = len(tp)
    vwap = np.empty(n, dtype=np.float64)
    vsd = np.empty(n, dtype=np.float64)

    day_id = md.day_id
    change = np.empty(n, dtype=bool)
    change[0] = True
    change[1:] = day_id[1:] != day_id[:-1]
    starts = np.flatnonzero(change)
    ends = np.append(starts[1:], n)
    for s, e in zip(starts, ends):
        cv = np.cumsum(v[s:e])
        mu = np.cumsum(pv[s:e]) / cv
        e2 = np.cumsum(pv2[s:e]) / cv
        var = np.maximum(0.0, e2 - mu * mu)
        vwap[s:e] = mu
        vsd[s:e] = np.sqrt(var)
    return vwap, vsd


def compute_supertrend(
    high: np.ndarray,
    low: np.ndarray,
    close: np.ndarray,
    length: int = 10,
    mult: float = 3.0,
) -> tuple[np.ndarray, np.ndarray]:
    """Standard TradingView SuperTrend(length, mult), strictly causal."""
    n = len(close)
    a = E.atr(high, low, close, length)
    hl2 = 0.5 * (high + low)
    basic_ub = hl2 + mult * a
    basic_lb = hl2 - mult * a

    final_ub = np.full(n, np.nan, dtype=np.float64)
    final_lb = np.full(n, np.nan, dtype=np.float64)
    direction = np.zeros(n, dtype=np.int8)
    st_line = np.full(n, np.nan, dtype=np.float64)

    h_l = high.tolist()
    l_l = low.tolist()
    c_l = close.tolist()
    bub = basic_ub.tolist()
    blb = basic_lb.tolist()

    first = length - 1
    if first >= n:
        return direction, st_line

    fub = bub[first]
    flb = blb[first]
    d = 1
    final_ub[first] = fub
    final_lb[first] = flb
    direction[first] = d
    st_line[first] = flb

    for i in range(first + 1, n):
        bu = bub[i]
        bl = blb[i]
        pc = c_l[i - 1]
        ci = c_l[i]

        if not (math.isfinite(bu) and math.isfinite(bl)):
            direction[i] = d
            continue

        if bu < fub or pc > fub:
            fub = bu
        if bl > flb or pc < flb:
            flb = bl

        if d == -1 and ci > fub:
            d = 1
        elif d == 1 and ci < flb:
            d = -1

        final_ub[i] = fub
        final_lb[i] = flb
        direction[i] = d
        st_line[i] = flb if d == 1 else fub

    return direction, st_line


def compute_session_ranges_by_day(
    md: E.MarketData,
    start_min: int,
    end_min: int,
    min_bars: int = 5,
) -> dict[int, tuple[float, float]]:
    """
    For each day_id, compute (high, low) strictly over M1 bars with
    start_min <= min_of_day < end_min.
    Callers MUST only read this range at bars strictly >= end_min!
    """
    mask = (md.min_of_day >= start_min) & (md.min_of_day < end_min)
    idxs = np.flatnonzero(mask)
    if len(idxs) == 0:
        return {}
    d_sub = md.day_id[idxs]
    h_sub = md.high[idxs]
    l_sub = md.low[idxs]

    change = np.empty(len(d_sub), dtype=bool)
    change[0] = True
    change[1:] = d_sub[1:] != d_sub[:-1]
    starts = np.flatnonzero(change)
    ends = np.append(starts[1:], len(d_sub))

    hi_max = np.maximum.reduceat(h_sub, starts)
    lo_min = np.minimum.reduceat(l_sub, starts)
    counts = ends - starts
    days = d_sub[starts]

    out: dict[int, tuple[float, float]] = {}
    for d, hi, lo, cnt in zip(days.tolist(), hi_max.tolist(), lo_min.tolist(), counts.tolist()):
        if cnt >= min_bars and hi > lo:
            out[int(d)] = (float(hi), float(lo))
    return out


def compute_pdhl_by_day(md: E.MarketData, min_full_day_bars: int = 300) -> dict[int, tuple[float, float]]:
    """
    Strictly causal Previous Day High / Low mapping: day_id -> (PDH, PDL).
    Skips short Sunday/holiday stubs (< 300 M1 bars) so Monday uses Friday's full range.
    """
    day_id = md.day_id
    change = np.empty(len(day_id), dtype=bool)
    change[0] = True
    change[1:] = day_id[1:] != day_id[:-1]
    starts = np.flatnonzero(change)
    ends = np.append(starts[1:], len(day_id))

    hi_max = np.maximum.reduceat(md.high, starts)
    lo_min = np.minimum.reduceat(md.low, starts)
    counts = ends - starts
    days = day_id[starts]

    out: dict[int, tuple[float, float]] = {}
    prev_hl: tuple[float, float] | None = None
    for d, hi, lo, cnt in zip(days.tolist(), hi_max.tolist(), lo_min.tolist(), counts.tolist()):
        if prev_hl is not None:
            out[int(d)] = prev_hl
        if cnt >= min_full_day_bars and hi > lo:
            prev_hl = (float(hi), float(lo))
    return out


def causal_swings(high: np.ndarray, low: np.ndarray, left: int = 3, right: int = 2) -> tuple[np.ndarray, np.ndarray]:
    """
    Strictly causal swing high/low arrays on any timeframe.
    At bar j, swing_hi[j] holds the price of the swing high at pivot p = j - right
    IF p is confirmed at bar j (else NaN). Zero look-ahead!
    """
    n = len(high)
    sh = np.full(n, np.nan, dtype=np.float64)
    sl = np.full(n, np.nan, dtype=np.float64)
    h = high.tolist()
    l = low.tolist()
    for p in range(left, n - right):
        hp = h[p]
        is_hi = True
        for k in range(p - left, p + right + 1):
            if k == p:
                continue
            if k < p and h[k] >= hp:
                is_hi = False
                break
            if k > p and h[k] > hp:
                is_hi = False
                break
        if is_hi:
            sh[p + right] = hp

        lp = l[p]
        is_lo = True
        for k in range(p - left, p + right + 1):
            if k == p:
                continue
            if k < p and l[k] <= lp:
                is_lo = False
                break
            if k > p and l[k] < lp:
                is_lo = False
                break
        if is_lo:
            sl[p + right] = lp
    return sh, sl


def clamp_sl(raw_sl: float, min_sl: float, max_sl: float = MAX_SL_USD) -> float:
    return min(max(raw_sl, max(0.80, min_sl)), max_sl)


def make_rr_variants(base_signals: list[dict[str, Any]], rrs: list[float]) -> dict[float, list[dict[str, Any]]]:
    """Clone base signals (which store idx, side, sl_dist, tag) for multiple RR targets."""
    out: dict[float, list[dict[str, Any]]] = {}
    for rr in rrs:
        sigs = []
        for s in base_signals:
            sd = float(s["sl_dist"])
            sigs.append({
                "idx": s["idx"],
                "side": s["side"],
                "sl_dist": sd,
                "tp_dist": sd * rr,
                "tag": s.get("tag", ""),
            })
        out[rr] = sigs
    return out


# ─── Precomputed Feature Pack ────────────────────────────────────────────────

class FeaturePack:
    def __init__(self, md: E.MarketData):
        t0 = time.perf_counter()
        self.md = md
        self.m5 = md.resample(5)
        self.m15 = md.resample(15)
        self.h1 = md.resample(60)

        self.atr_m1 = E.atr(md.high, md.low, md.close, 14)
        self.atr_m5 = E.atr(self.m5["high"], self.m5["low"], self.m5["close"], 14)
        self.atr_m15 = E.atr(self.m15["high"], self.m15["low"], self.m15["close"], 14)

        self.vwap_m1, self.vwap_sd_m1 = compute_daily_vwap_and_sd(md)

        # M5 EMAs, RSI, BB, SuperTrend, Swings
        c5 = self.m5["close"]
        self.m5_ema9 = E.ema(c5, 9)
        self.m5_ema21 = E.ema(c5, 21)
        self.m5_ema50 = E.ema(c5, 50)
        self.m5_ema200 = E.ema(c5, 200)
        self.m5_rsi14 = E.rsi(c5, 14)
        self.m5_bb_mid = E.sma(c5, 20)
        self.m5_bb_sd = E.rolling_std(c5, 20)
        self.m5_st_dir, _ = compute_supertrend(self.m5["high"], self.m5["low"], c5, 10, 3.0)
        self.m5_sh, self.m5_sl = causal_swings(self.m5["high"], self.m5["low"], left=3, right=2)

        # M15 EMA200, RSI14, SuperTrend
        c15 = self.m15["close"]
        self.m15_ema200 = E.ema(c15, 200)
        self.m15_rsi14 = E.rsi(c15, 14)
        self.m15_st_dir, _ = compute_supertrend(self.m15["high"], self.m15["low"], c15, 10, 3.0)

        # H1 EMA50
        self.h1_ema50 = E.ema(self.h1["close"], 50)

        # M1 BB(20, 2.2) & RSI(14)
        self.m1_bb_mid = E.sma(md.close, 20)
        self.m1_bb_sd = E.rolling_std(md.close, 20)
        self.m1_rsi14 = E.rsi(md.close, 14)

        # Session Ranges & PDH/PDL (strictly causal by day_id)
        self.asian_range = compute_session_ranges_by_day(md, 0, 360, min_bars=120)
        self.orb_asia = compute_session_ranges_by_day(md, 60, 75, min_bars=10)     # 01:00-01:14 UTC
        self.orb_london = compute_session_ranges_by_day(md, 420, 435, min_bars=10) # 07:00-07:14 UTC
        self.orb_ny = compute_session_ranges_by_day(md, 810, 825, min_bars=10)     # 13:30-13:44 UTC
        self.pdhl = compute_pdhl_by_day(md, min_full_day_bars=300)

        print(f"[Precompute] Completed in {time.perf_counter() - t0:.2f}s "
              f"(M1={len(md.time):,}, M5={len(c5):,}, M15={len(c15):,}, H1={len(self.h1['close']):,})")


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 1: ICT Silver Bullet / Killzone Liquidity Sweep + MSS + FVG Retest
# ═════════════════════════════════════════════════════════════════════════════

def strat_01_ict_killzone_m1_fvg(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    Killzones: London (07:00-10:00 UTC) & NY (12:00-16:00 UTC).
    1) Price sweeps a confirmed prior M5 swing high/low (from last 24 M5 bars) or Asian H/L.
    2) Within next 20 M1 bars: M1 MSS (close breaks prior 6-bar M1 swing) +
       M1 displacement FVG (gap low[i] > high[i-2] with strong middle bar body >= 0.9*ATR_M1).
    3) Within next 15 M1 bars: pullback into FVG and rejection close back in signal direction.
    SL: beyond sweep extreme + 0.25*ATR_M5 (floored at 0.8*ATR_M5, capped <= $19).
    """
    md = fp.md
    n = len(md.time)
    o = md.open.tolist()
    h = md.high.tolist()
    l = md.low.tolist()
    c = md.close.tolist()
    mod = md.min_of_day.tolist()
    day = md.day_id.tolist()
    a1 = fp.atr_m1.tolist()
    a5 = fp.atr_m5.tolist()
    m5_cidx = fp.m5["closed_idx"].tolist()
    m5_sh = fp.m5_sh.tolist()
    m5_sl = fp.m5_sl.tolist()
    asian = fp.asian_range

    # Rolling active M5 swing levels (strictly causal: updated only when m5_cidx advances)
    swing_hi_pool: list[tuple[int, float]] = []  # (m5_bar, price)
    swing_lo_pool: list[tuple[int, float]] = []
    last_m5_j = -1

    # Sweep states: (expires_m1, sweep_extreme, mss_ref_level, kz_tag)
    bull_sweep = None  # swept low -> looking for bullish MSS + FVG
    bear_sweep = None  # swept high -> looking for bearish MSS + FVG
    # Armed FVG states: (expires_m1, fvg_lo, fvg_hi, sweep_extreme, kz_tag)
    bull_fvg = None
    bear_fvg = None

    signals: list[dict[str, Any]] = []
    last_sig_i = -100

    for i in range(30, n - 2):
        j = m5_cidx[i]
        if j > last_m5_j and j >= 0:
            # Ingest any newly confirmed M5 swings strictly at or before j
            for jj in range(max(0, last_m5_j + 1), j + 1):
                shv = m5_sh[jj]
                if not math.isnan(shv):
                    swing_hi_pool.append((jj, shv))
                slv = m5_sl[jj]
                if not math.isnan(slv):
                    swing_lo_pool.append((jj, slv))
            last_m5_j = j
            # Expire swings older than 24 M5 bars (2 hours)
            cutoff = j - 24
            if swing_hi_pool and swing_hi_pool[0][0] < cutoff:
                swing_hi_pool = [x for x in swing_hi_pool if x[0] >= cutoff]
            if swing_lo_pool and swing_lo_pool[0][0] < cutoff:
                swing_lo_pool = [x for x in swing_lo_pool if x[0] >= cutoff]

        m = mod[i]
        in_ldn = 420 <= m < 600   # 07:00-10:00 UTC
        in_ny = 720 <= m < 960    # 12:00-16:00 UTC
        if not (in_ldn or in_ny):
            bull_sweep = bear_sweep = bull_fvg = bear_fvg = None
            continue

        if j < 20:
            continue
        atr5 = a5[j]
        atr1 = a1[i]
        if not (math.isfinite(atr5) and math.isfinite(atr1) and atr5 > 0 and atr1 > 0):
            continue

        kz_tag = "LDN" if in_ldn else "NY"
        hi = h[i]
        lo = l[i]
        ci = c[i]
        oi = o[i]

        # ── Step 3: Check active FVG retests FIRST (entry trigger) ──
        if bull_fvg is not None:
            exp_i, f_lo, f_hi, sw_lo, tag = bull_fvg
            if i > exp_i or ci < sw_lo:
                bull_fvg = None
            elif lo <= f_hi and ci > f_lo and ci > oi and (i - last_sig_i) >= 15:
                sl_dist = clamp_sl((ci - sw_lo) + 0.25 * atr5, 0.8 * atr5)
                signals.append({"idx": i, "side": 1, "sl_dist": sl_dist, "tag": f"ICT_M1_{tag}"})
                last_sig_i = i
                bull_fvg = None
                bull_sweep = None

        if bear_fvg is not None:
            exp_i, f_lo, f_hi, sw_hi, tag = bear_fvg
            if i > exp_i or ci > sw_hi:
                bear_fvg = None
            elif hi >= f_lo and ci < f_hi and ci < oi and (i - last_sig_i) >= 15:
                sl_dist = clamp_sl((sw_hi - ci) + 0.25 * atr5, 0.8 * atr5)
                signals.append({"idx": i, "side": -1, "sl_dist": sl_dist, "tag": f"ICT_M1_{tag}"})
                last_sig_i = i
                bear_fvg = None
                bear_sweep = None

        # ── Step 2: Check MSS + Displacement FVG after sweep ──
        if bull_sweep is not None:
            exp_i, sw_lo, mss_hi, tag = bull_sweep
            if i > exp_i:
                bull_sweep = None
            else:
                if lo < sw_lo:
                    sw_lo = lo
                    bull_sweep = (exp_i, sw_lo, mss_hi, tag)
                # Bullish FVG on (i-2, i-1, i) + MSS break above mss_hi
                if lo > h[i - 2] and (c[i - 1] - o[i - 1]) >= 0.9 * atr1 and ci > mss_hi:
                    bull_fvg = (i + 15, h[i - 2], lo, sw_lo, tag)
                    bull_sweep = None

        if bear_sweep is not None:
            exp_i, sw_hi, mss_lo, tag = bear_sweep
            if i > exp_i:
                bear_sweep = None
            else:
                if hi > sw_hi:
                    sw_hi = hi
                    bear_sweep = (exp_i, sw_hi, mss_lo, tag)
                # Bearish FVG on (i-2, i-1, i) + MSS break below mss_lo
                if hi < l[i - 2] and (o[i - 1] - c[i - 1]) >= 0.9 * atr1 and ci < mss_lo:
                    bear_fvg = (i + 15, hi, l[i - 2], sw_hi, tag)
                    bear_sweep = None

        # ── Step 1: Detect Liquidity Sweep of prior M5 swing or Asian H/L ──
        d = day[i]
        ar = asian.get(d)
        # Check Low Sweep (Bullish setup)
        swept_lo = False
        if ar is not None and lo < ar[1] and l[i - 1] >= ar[1]:
            swept_lo = True
        elif swing_lo_pool:
            for k_idx in range(len(swing_lo_pool) - 1, -1, -1):
                lvl = swing_lo_pool[k_idx][1]
                if lo < lvl and l[i - 1] >= lvl:
                    swept_lo = True
                    del swing_lo_pool[k_idx]
                    break
        if swept_lo:
            mss_ref = max(h[i - 6:i])
            bull_sweep = (i + 20, lo, mss_ref, kz_tag)

        # Check High Sweep (Bearish setup)
        swept_hi = False
        if ar is not None and hi > ar[0] and h[i - 1] <= ar[0]:
            swept_hi = True
        elif swing_hi_pool:
            for k_idx in range(len(swing_hi_pool) - 1, -1, -1):
                lvl = swing_hi_pool[k_idx][1]
                if hi > lvl and h[i - 1] <= lvl:
                    swept_hi = True
                    del swing_hi_pool[k_idx]
                    break
        if swept_hi:
            mss_ref = min(l[i - 6:i])
            bear_sweep = (i + 20, hi, mss_ref, kz_tag)

    return signals


def strat_01_ict_killzone_m5_fvg(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    M5 FVG variant of ICT Killzone Sweep + Displacement FVG + Retest:
    Killzones: London (07-10) & NY (12-16 UTC).
    M5 sweeps prior confirmed M5 swing H/L (or Asian H/L) -> M5 displacement creates an M5 FVG ->
    subsequent M1/M5 pullback into M5 FVG with rejection close.
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    o5 = m5["open"].tolist()
    h5 = m5["high"].tolist()
    l5 = m5["low"].tolist()
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    sh5 = fp.m5_sh.tolist()
    sl5 = fp.m5_sl.tolist()
    mod = md.min_of_day
    day = md.day_id
    asian = fp.asian_range

    swing_hi_pool: list[tuple[int, float]] = []
    swing_lo_pool: list[tuple[int, float]] = []
    bull_sw = None  # (exp_j, sw_lo, tag)
    bear_sw = None
    bull_fvg = None  # (exp_j, f_lo, f_hi, sw_lo, tag)
    bear_fvg = None

    signals: list[dict[str, Any]] = []
    last_j = -20

    for j in range(30, n5 - 1):
        if not math.isnan(sh5[j]):
            swing_hi_pool.append((j, sh5[j]))
        if not math.isnan(sl5[j]):
            swing_lo_pool.append((j, sl5[j]))
        cutoff = j - 36
        if swing_hi_pool and swing_hi_pool[0][0] < cutoff:
            swing_hi_pool = [x for x in swing_hi_pool if x[0] >= cutoff]
        if swing_lo_pool and swing_lo_pool[0][0] < cutoff:
            swing_lo_pool = [x for x in swing_lo_pool if x[0] >= cutoff]

        m = int(mod[starts5[j]])
        in_ldn = 420 <= m < 600
        in_ny = 720 <= m < 960
        if not (in_ldn or in_ny):
            bull_sw = bear_sw = bull_fvg = bear_fvg = None
            continue

        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0):
            continue
        tag = "LDN" if in_ldn else "NY"

        # Step 3: M5 FVG retest
        if bull_fvg is not None:
            exp_j, f_lo, f_hi, sw_lo, tg = bull_fvg
            if j > exp_j or c5[j] < sw_lo:
                bull_fvg = None
            elif l5[j] <= f_hi and c5[j] > f_lo and c5[j] > o5[j] and (j - last_j) >= 3:
                sl_dist = clamp_sl((c5[j] - sw_lo) + 0.25 * atr, 0.8 * atr)
                signals.append({"idx": ends5[j], "side": 1, "sl_dist": sl_dist, "tag": f"ICT_M5_{tg}"})
                last_j = j
                bull_fvg = None

        if bear_fvg is not None:
            exp_j, f_lo, f_hi, sw_hi, tg = bear_fvg
            if j > exp_j or c5[j] > sw_hi:
                bear_fvg = None
            elif h5[j] >= f_lo and c5[j] < f_hi and c5[j] < o5[j] and (j - last_j) >= 3:
                sl_dist = clamp_sl((sw_hi - c5[j]) + 0.25 * atr, 0.8 * atr)
                signals.append({"idx": ends5[j], "side": -1, "sl_dist": sl_dist, "tag": f"ICT_M5_{tg}"})
                last_j = j
                bear_fvg = None

        # Step 2: M5 Displacement FVG
        if bull_sw is not None:
            exp_j, sw_lo, tg = bull_sw
            if j > exp_j:
                bull_sw = None
            else:
                sw_lo = min(sw_lo, l5[j])
                bull_sw = (exp_j, sw_lo, tg)
                if l5[j] > h5[j - 2] and (c5[j - 1] - o5[j - 1]) >= 0.8 * atr:
                    bull_fvg = (j + 10, h5[j - 2], l5[j], sw_lo, tg)
                    bull_sw = None

        if bear_sw is not None:
            exp_j, sw_hi, tg = bear_sw
            if j > exp_j:
                bear_sw = None
            else:
                sw_hi = max(sw_hi, h5[j])
                bear_sw = (exp_j, sw_hi, tg)
                if h5[j] < l5[j - 2] and (o5[j - 1] - c5[j - 1]) >= 0.8 * atr:
                    bear_fvg = (j + 10, h5[j], l5[j - 2], sw_hi, tg)
                    bear_sw = None

        # Step 1: M5 Liquidity Sweep
        d = int(day[ends5[j]])
        ar = asian.get(d)
        swept_lo = (ar is not None and l5[j] < ar[1] and l5[j - 1] >= ar[1])
        if not swept_lo and swing_lo_pool:
            for k_idx in range(len(swing_lo_pool) - 1, -1, -1):
                if l5[j] < swing_lo_pool[k_idx][1] and l5[j - 1] >= swing_lo_pool[k_idx][1]:
                    swept_lo = True
                    del swing_lo_pool[k_idx]
                    break
        if swept_lo:
            bull_sw = (j + 6, l5[j], tag)

        swept_hi = (ar is not None and h5[j] > ar[0] and h5[j - 1] <= ar[0])
        if not swept_hi and swing_hi_pool:
            for k_idx in range(len(swing_hi_pool) - 1, -1, -1):
                if h5[j] > swing_hi_pool[k_idx][1] and h5[j - 1] <= swing_hi_pool[k_idx][1]:
                    swept_hi = True
                    del swing_hi_pool[k_idx]
                    break
        if swept_hi:
            bear_sw = (j + 6, h5[j], tag)

    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 2: Asian Range Sweep ("Judas Swing") Reversal
# ═════════════════════════════════════════════════════════════════════════════

def strat_02_asian_judas_sweep(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    Asian range 00:00-06:00 UTC. After 06:00 UTC (06:00-15:00 UTC London/early NY),
    price wicks above Asian High (or sweeps out for 1-3 M5 bars) and closes M5
    back inside the Asian range -> enter opposite direction.
    SL: beyond sweep wick + 0.25*ATR_M5 (floored 1.0*ATR_M5, capped <= $19).
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    h5 = m5["high"].tolist()
    l5 = m5["low"].tolist()
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    mod = md.min_of_day
    day = md.day_id
    asian = fp.asian_range

    signals: list[dict[str, Any]] = []
    cur_day = -1
    traded_hi = False
    traded_lo = False
    hi_sweep_active = False
    hi_sweep_ext = 0.0
    hi_sweep_bars = 0
    lo_sweep_active = False
    lo_sweep_ext = 0.0
    lo_sweep_bars = 0

    for j in range(20, n5 - 1):
        d = int(day[starts5[j]])
        if d != cur_day:
            cur_day = d
            traded_hi = traded_lo = False
            hi_sweep_active = lo_sweep_active = False

        m = int(mod[starts5[j]])
        if m < 360 or m >= 900:  # strictly 06:00-15:00 UTC (after Asian close)
            continue
        ar = asian.get(d)
        if ar is None:
            continue
        a_hi, a_lo = ar
        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0) or (a_hi - a_lo) < 1.5 * atr:
            continue

        # Upper sweep (Short fade)
        if not traded_hi:
            if h5[j] > a_hi + 0.15 * atr:
                if not hi_sweep_active:
                    hi_sweep_active = True
                    hi_sweep_ext = h5[j]
                    hi_sweep_bars = 1
                else:
                    hi_sweep_ext = max(hi_sweep_ext, h5[j])
                    hi_sweep_bars += 1
            elif hi_sweep_active:
                hi_sweep_bars += 1

            if hi_sweep_active:
                if c5[j] < a_hi and hi_sweep_bars <= 4:
                    sl_dist = clamp_sl((hi_sweep_ext - c5[j]) + 0.25 * atr, 1.0 * atr)
                    signals.append({"idx": ends5[j], "side": -1, "sl_dist": sl_dist, "tag": "JUDAS_HI"})
                    traded_hi = True
                    hi_sweep_active = False
                elif hi_sweep_bars > 4:
                    hi_sweep_active = False
                    traded_hi = True  # sustained breakout, not a quick Judas sweep

        # Lower sweep (Long fade)
        if not traded_lo:
            if l5[j] < a_lo - 0.15 * atr:
                if not lo_sweep_active:
                    lo_sweep_active = True
                    lo_sweep_ext = l5[j]
                    lo_sweep_bars = 1
                else:
                    lo_sweep_ext = min(lo_sweep_ext, l5[j])
                    lo_sweep_bars += 1
            elif lo_sweep_active:
                lo_sweep_bars += 1

            if lo_sweep_active:
                if c5[j] > a_lo and lo_sweep_bars <= 4:
                    sl_dist = clamp_sl((c5[j] - lo_sweep_ext) + 0.25 * atr, 1.0 * atr)
                    signals.append({"idx": ends5[j], "side": 1, "sl_dist": sl_dist, "tag": "JUDAS_LO"})
                    traded_lo = True
                    lo_sweep_active = False
                elif lo_sweep_bars > 4:
                    lo_sweep_active = False
                    traded_lo = True

    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 3: 15-Minute Opening Range Breakout (ORB) — Multi-Session
# ═════════════════════════════════════════════════════════════════════════════

def strat_03_orb15_direct(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    Multi-Session 15m ORB:
      - Asia   01:00-01:15 UTC (trade 01:15-04:00)
      - London 07:00-07:15 UTC (trade 07:15-10:30)
      - NY     13:30-13:45 UTC (trade 13:45-17:00)
    First M5 bar closing strictly outside 15m ORB -> enter breakout direction.
    SL: distance to ORB midpoint + 0.2*ATR_M5 (floored 1.0*ATR_M5, capped <= $19).
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    mod = md.min_of_day
    day = md.day_id

    sessions = [
        ("ORB_ASIA", fp.orb_asia, 75, 240),
        ("ORB_LDN", fp.orb_london, 435, 630),
        ("ORB_NY", fp.orb_ny, 825, 1020),
    ]

    signals: list[dict[str, Any]] = []
    traded: set[tuple[int, str]] = set()

    for j in range(20, n5 - 1):
        m = int(mod[starts5[j]])
        d = int(day[starts5[j]])
        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0):
            continue
        cj = c5[j]
        for sname, rdict, w_start, w_end in sessions:
            if w_start <= m < w_end:
                key = (d, sname)
                if key in traded:
                    continue
                rng = rdict.get(d)
                if rng is None:
                    continue
                ohi, olo = rng
                omid = 0.5 * (ohi + olo)
                if cj > ohi:
                    sl_dist = clamp_sl((cj - omid) + 0.2 * atr, 1.0 * atr)
                    signals.append({"idx": ends5[j], "side": 1, "sl_dist": sl_dist, "tag": sname})
                    traded.add(key)
                elif cj < olo:
                    sl_dist = clamp_sl((omid - cj) + 0.2 * atr, 1.0 * atr)
                    signals.append({"idx": ends5[j], "side": -1, "sl_dist": sl_dist, "tag": sname})
                    traded.add(key)
    return signals


def strat_03_orb15_m1_retest(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    Multi-Session 15m ORB + M1 Pullback/Retest confirmation:
    After first M5 breakout close outside 15m ORB, wait up to 30 M1 bars for M1
    to pull back to ORB boundary (without breaching midpoint) and close back outside.
    """
    direct_breaks = strat_03_orb15_direct(fp)
    md = fp.md
    n = len(md.time)
    o = md.open.tolist()
    h = md.high.tolist()
    l = md.low.tolist()
    c = md.close.tolist()
    day = md.day_id
    m5_cidx = fp.m5["closed_idx"]
    a5 = fp.atr_m5

    sess_map = {
        "ORB_ASIA": fp.orb_asia,
        "ORB_LDN": fp.orb_london,
        "ORB_NY": fp.orb_ny,
    }

    signals: list[dict[str, Any]] = []
    for br in direct_breaks:
        b_idx = br["idx"]
        side = br["side"]
        tag = br["tag"]
        d = int(day[b_idx])
        rng = sess_map[tag].get(d)
        if rng is None:
            continue
        ohi, olo = rng
        omid = 0.5 * (ohi + olo)

        end_scan = min(n - 2, b_idx + 30)
        for i in range(b_idx + 1, end_scan + 1):
            if int(day[i]) != d:
                break
            j = int(m5_cidx[i])
            atr = float(a5[j]) if j >= 0 else 2.0
            if not (math.isfinite(atr) and atr > 0):
                continue
            if side == 1:
                if c[i] < omid:
                    break
                if l[i] <= ohi + 0.20 * atr and c[i] > ohi and c[i] > o[i]:
                    sl_dist = clamp_sl((c[i] - omid) + 0.2 * atr, 1.0 * atr)
                    signals.append({"idx": i, "side": 1, "sl_dist": sl_dist, "tag": f"{tag}_RT"})
                    break
            else:
                if c[i] > omid:
                    break
                if h[i] >= olo - 0.20 * atr and c[i] < olo and c[i] < o[i]:
                    sl_dist = clamp_sl((omid - c[i]) + 0.2 * atr, 1.0 * atr)
                    signals.append({"idx": i, "side": -1, "sl_dist": sl_dist, "tag": f"{tag}_RT"})
                    break
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 4: Pure Mechanical Asian Range Breakout (London Open Breakout)
# ═════════════════════════════════════════════════════════════════════════════

def strat_04_asian_box_breakout(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    Classic YouTube "Asian Box Breakout":
    First M5 close above/below 00:00-06:00 UTC range during 06:00-12:00 UTC.
    SL: min(0.35 * box_rng, 2.0 * ATR_M5), floored 1.2 * ATR_M5, capped <= $19.
    (Note: in 2026 median Asian range is $48.5, so opposite-side SL violates 4% cap.)
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    mod = md.min_of_day
    day = md.day_id
    asian = fp.asian_range

    signals: list[dict[str, Any]] = []
    traded_days: set[int] = set()

    for j in range(20, n5 - 1):
        m = int(mod[starts5[j]])
        if not (360 <= m < 720):  # 06:00-12:00 UTC
            continue
        d = int(day[starts5[j]])
        if d in traded_days:
            continue
        ar = asian.get(d)
        if ar is None:
            continue
        a_hi, a_lo = ar
        box_rng = a_hi - a_lo
        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0) or box_rng < 1.0 * atr:
            continue

        raw_sl = min(0.35 * box_rng, 2.0 * atr)
        sl_dist = clamp_sl(raw_sl, 1.2 * atr)

        if c5[j] > a_hi:
            signals.append({"idx": ends5[j], "side": 1, "sl_dist": sl_dist, "tag": "ASIA_BO_L"})
            traded_days.add(d)
        elif c5[j] < a_lo:
            signals.append({"idx": ends5[j], "side": -1, "sl_dist": sl_dist, "tag": "ASIA_BO_S"})
            traded_days.add(d)

    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 5: EMA 9/21/50 + Daily VWAP Trend Pullback Scalper (5m & 1m)
# ═════════════════════════════════════════════════════════════════════════════

def strat_05_ema_vwap_m5(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    H1 close > H1 EMA50 + M5 EMA9 > EMA21 > EMA50 + close > Daily VWAP ->
    M5 pulls back to touch EMA21 or VWAP (stays above EMA50 - 0.5*ATR) and prints
    bullish rejection/engulfing candle closing above EMA21 & VWAP.
    SL = 1.5 * ATR_M5 (capped <= $19). Active hours: 01:00-19:30 UTC.
    """
    m5 = fp.m5
    md = fp.md
    o = m5["open"]
    h = m5["high"]
    l = m5["low"]
    c = m5["close"]
    ends5 = m5["ends"]
    starts5 = m5["starts"]
    a5 = fp.atr_m5
    e9 = fp.m5_ema9
    e21 = fp.m5_ema21
    e50 = fp.m5_ema50
    vwap5 = fp.vwap_m1[ends5]

    h1_idx = fp.h1["closed_idx"][ends5]
    valid_h1 = h1_idx >= 50
    h1_c = np.where(valid_h1, fp.h1["close"][np.maximum(0, h1_idx)], np.nan)
    h1_e50 = np.where(valid_h1, fp.h1_ema50[np.maximum(0, h1_idx)], np.nan)

    mod = md.min_of_day[starts5]
    in_sess = (mod >= 60) & (mod < 1170)

    rng = np.maximum(1e-9, h - l)
    body = np.abs(c - o)
    prev_o = np.roll(o, 1)
    prev_c = np.roll(c, 1)
    prev_h = np.roll(h, 1)
    prev_l = np.roll(l, 1)
    prev_body = np.abs(prev_c - prev_o)

    # Long pullback + rejection / engulfing
    l_trend = in_sess & (h1_c > h1_e50) & (e9 > e21) & (e21 > e50) & (c > vwap5) & (c > e21)
    l_touch = (l <= np.maximum(e21, vwap5) + 0.15 * a5) & (l >= e50 - 0.5 * a5)
    l_wick = (np.minimum(o, c) - l) >= 0.38 * rng
    l_eng = (prev_c < prev_o) & (c > prev_o) & (body > prev_body)
    l_rebound = (c > prev_h) & (c > e9)
    l_trig = l_trend & l_touch & (c > o) & (rng >= 0.5 * a5) & (l_wick | l_eng | l_rebound)

    # Short pullback + rejection / engulfing
    s_trend = in_sess & (h1_c < h1_e50) & (e9 < e21) & (e21 < e50) & (c < vwap5) & (c < e21)
    s_touch = (h >= np.minimum(e21, vwap5) - 0.15 * a5) & (h <= e50 + 0.5 * a5)
    s_wick = (h - np.maximum(o, c)) >= 0.38 * rng
    s_eng = (prev_c > prev_o) & (c < prev_o) & (body > prev_body)
    s_rebound = (c < prev_l) & (c < e9)
    s_trig = s_trend & s_touch & (c < o) & (rng >= 0.5 * a5) & (s_wick | s_eng | s_rebound)

    l_trig[:60] = False
    s_trig[:60] = False
    valid = np.isfinite(a5) & (a5 > 0)
    l_idx = np.flatnonzero(l_trig & valid)
    s_idx = np.flatnonzero(s_trig & valid)

    signals: list[dict[str, Any]] = []
    for j in l_idx.tolist():
        sl_dist = clamp_sl(1.5 * float(a5[j]), 1.0)
        signals.append({"idx": int(ends5[j]), "side": 1, "sl_dist": sl_dist, "tag": "EMA_VWAP_M5_L"})
    for j in s_idx.tolist():
        sl_dist = clamp_sl(1.5 * float(a5[j]), 1.0)
        signals.append({"idx": int(ends5[j]), "side": -1, "sl_dist": sl_dist, "tag": "EMA_VWAP_M5_S"})
    return signals


def strat_05_ema_vwap_m1(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    5m+1m Multi-TF version:
    H1 EMA50 + M5 EMA9/21/50 trend aligned + price on trend side of Daily VWAP ->
    M1 pulls back to M5 EMA21 or Daily VWAP and prints M1 rejection/engulfing candle.
    SL = 1.5 * ATR_M5 (capped <= $19).
    """
    md = fp.md
    m5_j = fp.m5["closed_idx"]
    h1_j = fp.h1["closed_idx"]
    valid = (m5_j >= 60) & (h1_j >= 50)
    m5_safe = np.maximum(0, m5_j)
    h1_safe = np.maximum(0, h1_j)

    e9 = fp.m5_ema9[m5_safe]
    e21 = fp.m5_ema21[m5_safe]
    e50 = fp.m5_ema50[m5_safe]
    a5 = fp.atr_m5[m5_safe]
    h1_c = fp.h1["close"][h1_safe]
    h1_e50 = fp.h1_ema50[h1_safe]
    vwap = fp.vwap_m1

    o, h, l, c = md.open, md.high, md.low, md.close
    in_sess = (md.min_of_day >= 60) & (md.min_of_day < 1170) & valid & np.isfinite(a5) & (a5 > 0)

    rng = np.maximum(1e-9, h - l)
    body = np.abs(c - o)
    prev_o = np.roll(o, 1)
    prev_c = np.roll(c, 1)
    prev_body = np.abs(prev_c - prev_o)

    l_trend = in_sess & (h1_c > h1_e50) & (e9 > e21) & (e21 > e50) & (c > vwap) & (c > e21)
    l_touch = (l <= np.maximum(e21, vwap) + 0.12 * a5) & (l >= e50 - 0.4 * a5)
    l_wick = (np.minimum(o, c) - l) >= 0.42 * rng
    l_eng = (prev_c < prev_o) & (c > prev_o) & (body > prev_body)
    l_trig = l_trend & l_touch & (c > o) & (rng >= 0.25 * a5) & (l_wick | l_eng)

    s_trend = in_sess & (h1_c < h1_e50) & (e9 < e21) & (e21 < e50) & (c < vwap) & (c < e21)
    s_touch = (h >= np.minimum(e21, vwap) - 0.12 * a5) & (h <= e50 + 0.4 * a5)
    s_wick = (h - np.maximum(o, c)) >= 0.42 * rng
    s_eng = (prev_c > prev_o) & (c < prev_o) & (body > prev_body)
    s_trig = s_trend & s_touch & (c < o) & (rng >= 0.25 * a5) & (s_wick | s_eng)

    l_trig[:100] = False
    s_trig[:100] = False

    signals: list[dict[str, Any]] = []
    for i in np.flatnonzero(l_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a5[i]), 1.0)
        signals.append({"idx": int(i), "side": 1, "sl_dist": sl_dist, "tag": "EMA_VWAP_M1_L"})
    for i in np.flatnonzero(s_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a5[i]), 1.0)
        signals.append({"idx": int(i), "side": -1, "sl_dist": sl_dist, "tag": "EMA_VWAP_M1_S"})
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 6: SuperTrend (10, 3) + EMA 200 + RSI(14) Momentum (M5 & M15)
# ═════════════════════════════════════════════════════════════════════════════

def strat_06_supertrend(fp: FeaturePack, tf: str = "M5") -> list[dict[str, Any]]:
    """
    Classic viral TradingView SuperTrend(10, 3) + EMA 200 + RSI(14):
    Long: ST flips -1 -> +1 AND close > EMA200 AND RSI(14) > 50
    Short: ST flips +1 -> -1 AND close < EMA200 AND RSI(14) < 50
    SL: 1.5 * ATR(14) on signal timeframe (capped <= $19).
    """
    if tf == "M5":
        bar = fp.m5
        st = fp.m5_st_dir
        e200 = fp.m5_ema200
        rsi = fp.m5_rsi14
        a = fp.atr_m5
        sl_mult = 2.0
    else:
        bar = fp.m15
        st = fp.m15_st_dir
        e200 = fp.m15_ema200
        rsi = fp.m15_rsi14
        a = fp.atr_m15
        sl_mult = 1.5

    c = bar["close"]
    ends = bar["ends"]
    prev_st = np.roll(st, 1)
    valid = np.isfinite(e200) & np.isfinite(rsi) & np.isfinite(a) & (a > 0)
    valid[:210] = False

    l_trig = valid & (st == 1) & (prev_st == -1) & (c > e200) & (rsi > 50.0)
    s_trig = valid & (st == -1) & (prev_st == 1) & (c < e200) & (rsi < 50.0)

    signals: list[dict[str, Any]] = []
    for j in np.flatnonzero(l_trig).tolist():
        sl_dist = clamp_sl(sl_mult * float(a[j]), 1.0)
        signals.append({"idx": int(ends[j]), "side": 1, "sl_dist": sl_dist, "tag": f"ST_{tf}_L"})
    for j in np.flatnonzero(s_trig).tolist():
        sl_dist = clamp_sl(sl_mult * float(a[j]), 1.0)
        signals.append({"idx": int(ends[j]), "side": -1, "sl_dist": sl_dist, "tag": f"ST_{tf}_S"})
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 7: M5/M15 Supply & Demand / Order Block Retest + M1 Confirmation
# ═════════════════════════════════════════════════════════════════════════════

def strat_07_order_block(fp: FeaturePack, tf: str = "M5") -> list[dict[str, Any]]:
    """
    Impulsive HTF departure bar (body > 1.8 * ATR breaking prior 3 bars' high/low)
    leaves the most recent opposite-color origin candle (in j-1..j-3) as fresh OB.
    Later revisit on M1 with rejection close back in trend direction -> enter.
    SL: beyond OB extreme + 0.25*ATR_M5 (floored 1.0*ATR_M5, capped <= $19).
    Strictly one-touch fresh OBs, invalidated if M1 closes through OB.
    """
    md = fp.md
    if tf == "M5":
        bar = fp.m5
        atr_htf = fp.atr_m5
        max_age_m1 = 240  # 4 hours
    else:
        bar = fp.m15
        atr_htf = fp.atr_m15
        max_age_m1 = 720  # 12 hours

    bo = bar["open"].tolist()
    bh = bar["high"].tolist()
    bl = bar["low"].tolist()
    bc = bar["close"].tolist()
    bends = bar["ends"].tolist()
    ba = atr_htf.tolist()
    nb = len(bc)

    # Pre-detect all HTF OBs indexed by their creation M1 bar (strictly causal: bends[j])
    obs_by_m1: dict[int, list[tuple[int, float, float]]] = {}
    for j in range(20, nb - 1):
        a = ba[j]
        if not (math.isfinite(a) and a > 0):
            continue
        body = bc[j] - bo[j]
        # Bullish impulsive departure
        if body > 1.8 * a and bc[j] > max(bh[j - 1], bh[j - 2], bh[j - 3]):
            for k in (j - 1, j - 2, j - 3):
                if bc[k] < bo[k]:  # opposite-color bearish origin candle
                    obs_by_m1.setdefault(bends[j], []).append((1, bl[k], bh[k]))
                    break
        # Bearish impulsive departure
        elif -body > 1.8 * a and bc[j] < min(bl[j - 1], bl[j - 2], bl[j - 3]):
            for k in (j - 1, j - 2, j - 3):
                if bc[k] > bo[k]:  # opposite-color bullish origin candle
                    obs_by_m1.setdefault(bends[j], []).append((-1, bl[k], bh[k]))
                    break

    n = len(md.time)
    o = md.open.tolist()
    h = md.high.tolist()
    l = md.low.tolist()
    c = md.close.tolist()
    mod = md.min_of_day.tolist()
    m5_cidx = fp.m5["closed_idx"].tolist()
    a5 = fp.atr_m5.tolist()

    # Active fresh OBs: [created_i, side, ob_lo, ob_hi]
    active_obs: list[tuple[int, int, float, float]] = []
    signals: list[dict[str, Any]] = []
    last_sig_i = -100

    for i in range(50, n - 2):
        # First check existing active OBs (created strictly BEFORE i - 2)
        if active_obs:
            hi = h[i]
            lo = l[i]
            ci = c[i]
            oi = o[i]
            rng = hi - lo
            m = mod[i]
            in_sess = 60 <= m < 1170
            j5 = m5_cidx[i]
            atr5 = a5[j5] if j5 >= 0 else 2.0
            if not (math.isfinite(atr5) and atr5 > 0):
                atr5 = 2.0

            next_obs: list[tuple[int, int, float, float]] = []
            triggered = False
            for cr_i, side, ob_lo, ob_hi in active_obs:
                if i - cr_i > max_age_m1:
                    continue
                if i < cr_i + 3:
                    next_obs.append((cr_i, side, ob_lo, ob_hi))
                    continue

                if side == 1:
                    if ci < ob_lo:
                        continue  # invalidated
                    if lo <= ob_hi:
                        # Price revisited demand OB
                        lower_wick = (min(oi, ci) - lo) >= 0.35 * rng if rng > 0 else False
                        conf = ci > oi and (ci > h[i - 1] or lower_wick) and ci > ob_lo + 0.3 * (ob_hi - ob_lo)
                        if conf and in_sess and not triggered and (i - last_sig_i) >= 10:
                            sl_dist = clamp_sl((ci - ob_lo) + 0.25 * atr5, 1.0 * atr5)
                            signals.append({"idx": i, "side": 1, "sl_dist": sl_dist, "tag": f"OB_{tf}_L"})
                            last_sig_i = i
                            triggered = True
                            continue  # consumed
                        # Still inside OB without rejection; keep until close breaks or rejects
                        next_obs.append((cr_i, side, ob_lo, ob_hi))
                    else:
                        next_obs.append((cr_i, side, ob_lo, ob_hi))
                else:
                    if ci > ob_hi:
                        continue  # invalidated
                    if hi >= ob_lo:
                        upper_wick = (hi - max(oi, ci)) >= 0.35 * rng if rng > 0 else False
                        conf = ci < oi and (ci < l[i - 1] or upper_wick) and ci < ob_hi - 0.3 * (ob_hi - ob_lo)
                        if conf and in_sess and not triggered and (i - last_sig_i) >= 10:
                            sl_dist = clamp_sl((ob_hi - ci) + 0.25 * atr5, 1.0 * atr5)
                            signals.append({"idx": i, "side": -1, "sl_dist": sl_dist, "tag": f"OB_{tf}_S"})
                            last_sig_i = i
                            triggered = True
                            continue  # consumed
                        next_obs.append((cr_i, side, ob_lo, ob_hi))
                    else:
                        next_obs.append((cr_i, side, ob_lo, ob_hi))
            active_obs = next_obs

        # Register any OB newly completed on bar i (available starting bar i+3)
        new_obs = obs_by_m1.get(i)
        if new_obs is not None:
            for side, ob_lo, ob_hi in new_obs:
                active_obs.append((i, side, ob_lo, ob_hi))
            if len(active_obs) > 8:
                active_obs = active_obs[-8:]

    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 8: Bollinger Bands (20, 2.2) + RSI(14) Exhaustion Mean-Reversion
# ═════════════════════════════════════════════════════════════════════════════

def strat_08_bb_rsi_meanrev(fp: FeaturePack, tf: str = "M5") -> list[dict[str, Any]]:
    """
    Classic YouTube "90% win rate" oversold/overbought reversal claim:
    Previous bar closed outside BB(20, 2.2) with RSI(14) < 28 (or > 72),
    current bar prints reversal candle closing back inside BB.
    SL = 1.5 * ATR (capped <= $19).
    """
    if tf == "M5":
        bar = fp.m5
        o, c = bar["open"], bar["close"]
        mid, sd = fp.m5_bb_mid, fp.m5_bb_sd
        rsi = fp.m5_rsi14
        a = fp.atr_m5
        ends = bar["ends"]
        mod = fp.md.min_of_day[bar["starts"]]
        min_sl_arr = np.full(len(c), 1.0)
    else:
        o, c = fp.md.open, fp.md.close
        mid, sd = fp.m1_bb_mid, fp.m1_bb_sd
        rsi = fp.m1_rsi14
        a = fp.atr_m1
        ends = np.arange(len(c), dtype=np.int64)
        mod = fp.md.min_of_day
        m5_safe = np.maximum(0, fp.m5["closed_idx"])
        min_sl_arr = np.maximum(1.0, 0.8 * np.nan_to_num(fp.atr_m5[m5_safe], nan=2.0))

    ub = mid + 2.2 * sd
    lb = mid - 2.2 * sd
    prev_c = np.roll(c, 1)
    prev_ub = np.roll(ub, 1)
    prev_lb = np.roll(lb, 1)
    prev_rsi = np.roll(rsi, 1)

    valid = (
        np.isfinite(ub) & np.isfinite(prev_ub) & np.isfinite(prev_rsi)
        & np.isfinite(a) & (a > 0) & (mod >= 60) & (mod < 1170)
    )
    valid[:30] = False

    l_trig = valid & (prev_c < prev_lb) & (prev_rsi < 28.0) & (c > lb) & (c > o)
    s_trig = valid & (prev_c > prev_ub) & (prev_rsi > 72.0) & (c < ub) & (c < o)

    signals: list[dict[str, Any]] = []
    for j in np.flatnonzero(l_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a[j]), float(min_sl_arr[j]))
        signals.append({"idx": int(ends[j]), "side": 1, "sl_dist": sl_dist, "tag": f"BB_RSI_{tf}_L"})
    for j in np.flatnonzero(s_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a[j]), float(min_sl_arr[j]))
        signals.append({"idx": int(ends[j]), "side": -1, "sl_dist": sl_dist, "tag": f"BB_RSI_{tf}_S"})
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 9: London/NY VWAP Band Rejection + Liquidity Sweep
# ═════════════════════════════════════════════════════════════════════════════

def strat_09_vwap_band_rejection(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    During 07:00-19:00 UTC:
    Price stretches > 1.8 std dev from Daily VWAP, sweeps prior 6 M5 bars' high/low,
    and prints strong wick rejection (>= 45% of bar range, bar range >= 0.8*ATR_M5)
    back toward VWAP. SL = 1.5 * ATR_M5 (capped <= $19).
    """
    m5 = fp.m5
    o, h, l, c = m5["open"], m5["high"], m5["low"], m5["close"]
    ends = m5["ends"]
    starts = m5["starts"]
    a5 = fp.atr_m5
    vwap = fp.vwap_m1[ends]
    vsd = fp.vwap_sd_m1[ends]
    mod = fp.md.min_of_day[starts]

    # Rolling prior 6 M5 high/low (strictly shifted by 1 bar)
    n5 = len(c)
    prev6_hi = np.full(n5, np.nan)
    prev6_lo = np.full(n5, np.nan)
    for lag in range(1, 7):
        sh_h = np.roll(h, lag)
        sh_l = np.roll(l, lag)
        if lag == 1:
            prev6_hi = sh_h.copy()
            prev6_lo = sh_l.copy()
        else:
            prev6_hi = np.maximum(prev6_hi, sh_h)
            prev6_lo = np.minimum(prev6_lo, sh_l)

    rng = np.maximum(1e-9, h - l)
    upper_wick = h - np.maximum(o, c)
    lower_wick = np.minimum(o, c) - l
    ub = vwap + 1.8 * vsd
    lb = vwap - 1.8 * vsd

    valid = (
        (mod >= 420) & (mod < 1140)  # 07:00-19:00 UTC
        & np.isfinite(a5) & (a5 > 0) & (vsd > 0.5 * a5)
        & (rng >= 0.8 * a5)
    )
    valid[:20] = False

    s_trig = valid & (h > ub) & (h > prev6_hi) & (upper_wick >= 0.45 * rng) & ((c < o) | (c < ub))
    l_trig = valid & (l < lb) & (l < prev6_lo) & (lower_wick >= 0.45 * rng) & ((c > o) | (c > lb))

    signals: list[dict[str, Any]] = []
    for j in np.flatnonzero(l_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a5[j]), 1.0)
        signals.append({"idx": int(ends[j]), "side": 1, "sl_dist": sl_dist, "tag": "VWAP_SD_L"})
    for j in np.flatnonzero(s_trig).tolist():
        sl_dist = clamp_sl(1.5 * float(a5[j]), 1.0)
        signals.append({"idx": int(ends[j]), "side": -1, "sl_dist": sl_dist, "tag": "VWAP_SD_S"})
    return signals


# ═════════════════════════════════════════════════════════════════════════════
# STRATEGY 10: Previous Day High/Low (PDH/PDL) Sweep Fade vs Breakout
# ═════════════════════════════════════════════════════════════════════════════

def strat_10_pdhl_sweep_fade(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    A/B Variant A (FADE):
    M5 sweeps beyond PDH/PDL (> 0.15*ATR_M5) and closes M5 back inside (within 1-3 M5 bars),
    followed by M1 confirmation close in fade direction within 10 M1 bars.
    SL: beyond sweep extreme + 0.25*ATR_M5 (floored 1.2*ATR_M5, capped <= $19).
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    h5 = m5["high"].tolist()
    l5 = m5["low"].tolist()
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    mod = md.min_of_day
    day = md.day_id
    pdhl = fp.pdhl

    o1 = md.open.tolist()
    c1 = md.close.tolist()
    h1 = md.high.tolist()
    l1 = md.low.tolist()
    n1 = len(c1)

    signals: list[dict[str, Any]] = []
    cur_day = -1
    hi_sw = False
    hi_ext = 0.0
    hi_bars = 0
    hi_cnt = 0
    lo_sw = False
    lo_ext = 0.0
    lo_bars = 0
    lo_cnt = 0

    for j in range(20, n5 - 1):
        d = int(day[starts5[j]])
        if d != cur_day:
            cur_day = d
            hi_sw = lo_sw = False
            hi_cnt = lo_cnt = 0

        m = int(mod[starts5[j]])
        if not (60 <= m < 1140):
            continue
        hl = pdhl.get(d)
        if hl is None:
            continue
        pdh, pdl = hl
        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0):
            continue

        # PDH Sweep & Reclaim -> Short
        if hi_cnt < 2:
            if h5[j] > pdh + 0.15 * atr:
                if not hi_sw:
                    hi_sw = True
                    hi_ext = h5[j]
                    hi_bars = 1
                else:
                    hi_ext = max(hi_ext, h5[j])
                    hi_bars += 1
            elif hi_sw:
                hi_bars += 1

            if hi_sw:
                if c5[j] < pdh and hi_bars <= 3:
                    # M1 confirmation starting at M5 close bar or next 10 M1 bars
                    m1_start = ends5[j]
                    for i in range(m1_start, min(n1 - 2, m1_start + 11)):
                        if int(day[i]) != d:
                            break
                        if c1[i] < o1[i] and c1[i] < pdh and (i == m1_start or c1[i] < l1[i - 1]):
                            sl_dist = clamp_sl((hi_ext - c1[i]) + 0.25 * atr, 1.2 * atr)
                            signals.append({"idx": i, "side": -1, "sl_dist": sl_dist, "tag": "PDH_FADE"})
                            hi_cnt += 1
                            break
                    hi_sw = False
                elif hi_bars > 3:
                    hi_sw = False

        # PDL Sweep & Reclaim -> Long
        if lo_cnt < 2:
            if l5[j] < pdl - 0.15 * atr:
                if not lo_sw:
                    lo_sw = True
                    lo_ext = l5[j]
                    lo_bars = 1
                else:
                    lo_ext = min(lo_ext, l5[j])
                    lo_bars += 1
            elif lo_sw:
                lo_bars += 1

            if lo_sw:
                if c5[j] > pdl and lo_bars <= 3:
                    m1_start = ends5[j]
                    for i in range(m1_start, min(n1 - 2, m1_start + 11)):
                        if int(day[i]) != d:
                            break
                        if c1[i] > o1[i] and c1[i] > pdl and (i == m1_start or c1[i] > h1[i - 1]):
                            sl_dist = clamp_sl((c1[i] - lo_ext) + 0.25 * atr, 1.2 * atr)
                            signals.append({"idx": i, "side": 1, "sl_dist": sl_dist, "tag": "PDL_FADE"})
                            lo_cnt += 1
                            break
                    lo_sw = False
                elif lo_bars > 3:
                    lo_sw = False

    return signals


def strat_10_pdhl_breakout(fp: FeaturePack) -> list[dict[str, Any]]:
    """
    A/B Variant B (BREAKOUT):
    M5 decisively closes beyond PDH/PDL (prior M5 close was inside, current M5 close
    > PDH + 0.1*ATR_M5 or < PDL - 0.1*ATR_M5), followed by M1 confirmation (either
    retest & bounce holding beyond level OR M1 close breaking M5 breakout bar extreme)
    within 15 M1 bars. SL = 1.5 * ATR_M5 (capped <= $19).
    """
    m5 = fp.m5
    md = fp.md
    n5 = len(m5["close"])
    o5 = m5["open"].tolist()
    h5 = m5["high"].tolist()
    l5 = m5["low"].tolist()
    c5 = m5["close"].tolist()
    ends5 = m5["ends"].tolist()
    starts5 = m5["starts"].tolist()
    a5 = fp.atr_m5.tolist()
    mod = md.min_of_day
    day = md.day_id
    pdhl = fp.pdhl

    o1 = md.open.tolist()
    h1 = md.high.tolist()
    l1 = md.low.tolist()
    c1 = md.close.tolist()
    n1 = len(c1)

    signals: list[dict[str, Any]] = []
    cur_day = -1
    hi_cnt = 0
    lo_cnt = 0

    for j in range(20, n5 - 1):
        d = int(day[starts5[j]])
        if d != cur_day:
            cur_day = d
            hi_cnt = lo_cnt = 0

        m = int(mod[starts5[j]])
        if not (60 <= m < 1140):
            continue
        hl = pdhl.get(d)
        if hl is None:
            continue
        pdh, pdl = hl
        atr = a5[j]
        if not (math.isfinite(atr) and atr > 0):
            continue

        # PDH Breakout -> Long
        if hi_cnt < 2 and c5[j - 1] <= pdh and c5[j] > pdh + 0.10 * atr and c5[j] > o5[j]:
            m1_start = ends5[j]
            brk_hi = h5[j]
            for i in range(m1_start + 1, min(n1 - 2, m1_start + 16)):
                if int(day[i]) != d or c1[i] < pdh - 0.5 * atr:
                    break
                retest_ok = (l1[i] <= pdh + 0.4 * atr) and (c1[i] > pdh) and (c1[i] > o1[i])
                cont_ok = (c1[i] > brk_hi) and (c1[i] > o1[i])
                if retest_ok or cont_ok:
                    sl_dist = clamp_sl(1.5 * atr, 1.0)
                    signals.append({"idx": i, "side": 1, "sl_dist": sl_dist, "tag": "PDH_BO"})
                    hi_cnt += 1
                    break

        # PDL Breakout -> Short
        if lo_cnt < 2 and c5[j - 1] >= pdl and c5[j] < pdl - 0.10 * atr and c5[j] < o5[j]:
            m1_start = ends5[j]
            brk_lo = l5[j]
            for i in range(m1_start + 1, min(n1 - 2, m1_start + 16)):
                if int(day[i]) != d or c1[i] > pdl + 0.5 * atr:
                    break
                retest_ok = (h1[i] >= pdl - 0.4 * atr) and (c1[i] < pdl) and (c1[i] < o1[i])
                cont_ok = (c1[i] < brk_lo) and (c1[i] < o1[i])
                if retest_ok or cont_ok:
                    sl_dist = clamp_sl(1.5 * atr, 1.0)
                    signals.append({"idx": i, "side": -1, "sl_dist": sl_dist, "tag": "PDL_BO"})
                    lo_cnt += 1
                    break

    return signals


# ─── Diagnostics: Per-Tag 2026 Breakdown ─────────────────────────────────────

def tag_breakdown_2026(md: E.MarketData, signals: list[dict[str, Any]]) -> dict[str, Any]:
    import datetime as dt
    ts0 = int(dt.datetime(2026, 1, 1, tzinfo=E.UTC).timestamp())
    ts1 = int(dt.datetime(2027, 1, 1, tzinfo=E.UTC).timestamp())
    r = E.simulate_signals(md, signals, ts0, ts1, E.BASE_COST)
    by_tag: dict[str, list[float]] = {}
    for tr in r["trade_list"]:
        by_tag.setdefault(tr.tag, []).append(tr.pnl_usd)
    out = {}
    for tg, pnls in sorted(by_tag.items()):
        arr = np.array(pnls, dtype=np.float64)
        gw = float(arr[arr > 0].sum())
        gl = float(abs(arr[arr <= 0].sum()))
        out[tg] = {
            "trades": len(pnls),
            "wr": round(100.0 * float(np.sum(arr > 0)) / len(pnls), 1),
            "pf": round(gw / gl, 3) if gl > 0 else (99.0 if gw > 0 else 0.0),
            "net_usd": round(float(arr.sum()), 2),
        }
    return out


# ─── Main Runner ─────────────────────────────────────────────────────────────

def main():
    t_all = time.perf_counter()
    print("=" * 110)
    print("AGENT 1: YOUTUBE & RETAIL XAUUSD STRATEGY CLAIMS AUDITOR (2024-2026 MT5 M1)")
    print("=" * 110)

    md = E.MarketData.load()
    fp = FeaturePack(md)

    # Build base signal lists for all 10 strategies + sub-variants
    strategy_specs: list[tuple[str, str, list[dict[str, Any]], list[float]]] = [
        ("S01a_ICT_KZ_M1FVG",    "1. ICT Killzone Sweep+MSS+M1 FVG",    strat_01_ict_killzone_m1_fvg(fp), [2.0, 3.0]),
        ("S01b_ICT_KZ_M5FVG",    "1b. ICT Killzone Sweep+M5 FVG",       strat_01_ict_killzone_m5_fvg(fp), [2.0, 3.0]),
        ("S02_Asian_Judas",      "2. Asian Range Sweep (Judas Swing)",  strat_02_asian_judas_sweep(fp),   [2.0, 3.0]),
        ("S03a_ORB15_Direct",    "3a. 15m ORB Multi-Session Direct M5", strat_03_orb15_direct(fp),        [2.0, 2.5]),
        ("S03b_ORB15_M1Retest",  "3b. 15m ORB Multi-Session M1 Retest", strat_03_orb15_m1_retest(fp),     [2.0, 2.5]),
        ("S04_Asian_Box_BO",     "4. Mechanical Asian Box Breakout",    strat_04_asian_box_breakout(fp),  [2.0, 2.5]),
        ("S05a_EMA_VWAP_M5",     "5a. EMA 9/21/50 + VWAP Pullback M5",  strat_05_ema_vwap_m5(fp),         [2.0, 2.5]),
        ("S05b_EMA_VWAP_M1",     "5b. EMA 9/21/50 + VWAP Pullback M1",  strat_05_ema_vwap_m1(fp),         [2.0, 2.5]),
        ("S06a_SuperTrend_M5",   "6a. SuperTrend(10,3)+EMA200+RSI M5",  strat_06_supertrend(fp, "M5"),    [2.0, 2.5]),
        ("S06b_SuperTrend_M15",  "6b. SuperTrend(10,3)+EMA200+RSI M15", strat_06_supertrend(fp, "M15"),   [2.0, 2.5]),
        ("S07a_OB_M5_M1Conf",    "7a. M5 Order Block + M1 Conf",        strat_07_order_block(fp, "M5"),   [2.0, 3.0]),
        ("S07b_OB_M15_M1Conf",   "7b. M15 Order Block + M1 Conf",       strat_07_order_block(fp, "M15"),  [2.0, 3.0]),
        ("S08a_BB22_RSI_M5",     "8a. BB(20,2.2)+RSI MeanRev M5",       strat_08_bb_rsi_meanrev(fp, "M5"),[2.0, 2.5]),
        ("S08b_BB22_RSI_M1",     "8b. BB(20,2.2)+RSI MeanRev M1",       strat_08_bb_rsi_meanrev(fp, "M1"),[2.0]),
        ("S09_VWAP_1.8SD_Rej",   "9. VWAP 1.8SD Sweep+Wick Rejection",  strat_09_vwap_band_rejection(fp), [2.0, 2.5]),
        ("S10a_PDHL_Fade",       "10a. PDH/PDL Sweep & Reclaim (Fade)", strat_10_pdhl_sweep_fade(fp),     [2.0, 3.0]),
        ("S10b_PDHL_Breakout",   "10b. PDH/PDL Breakout + M1 Conf",     strat_10_pdhl_breakout(fp),       [2.0, 3.0]),
    ]

    results: list[dict[str, Any]] = []
    session_diagnostics: dict[str, Any] = {}

    for code, desc, base_sigs, rrs in strategy_specs:
        rr_map = make_rr_variants(base_sigs, rrs)
        for rr in rrs:
            rr_str = f"{rr:g}R"
            name = f"{code}_{rr_str}"
            t1 = time.perf_counter()
            res = E.evaluate_suite(md, rr_map[rr], name)
            res["category"] = desc
            res["rr_target"] = rr
            res["raw_signal_count_all_years"] = len(base_sigs)

            # Collect tag diagnostics on the 2.0R variant for multi-session / directional insight
            if abs(rr - 2.0) < 1e-6 and code in {
                "S01a_ICT_KZ_M1FVG", "S01b_ICT_KZ_M5FVG", "S02_Asian_Judas",
                "S03a_ORB15_Direct", "S03b_ORB15_M1Retest", "S04_Asian_Box_BO",
                "S10a_PDHL_Fade", "S10b_PDHL_Breakout",
            }:
                session_diagnostics[name] = tag_breakdown_2026(md, rr_map[rr])

            results.append(res)
            b = res["2026_base"]
            s = res["2026_stress"]
            y25 = res["2025_base"]
            print(
                f"  {name:<26} | 26: {b['trades']:4d} ({b['trades_per_day']:4.2f}/d) "
                f"Net={b['net_usd']:+9.1f} WR={b['win_rate']:5.1f}% PF={b['profit_factor']:5.3f} "
                f"DD={b['max_dd_pct']:5.1f}% Mo={b['profitable_months']:2d}/{b['total_months']:2d} | "
                f"StrPF={s['profit_factor']:5.3f} | 25PF={y25['profit_factor']:5.3f} ({time.perf_counter()-t1:.2f}s)"
            )

    # Sort leaderboard by 2026 Net USD descending
    ranked = sorted(results, key=lambda r: (r["2026_base"]["net_usd"], r["2026_base"]["profit_factor"]), reverse=True)

    print("\n" + "=" * 138)
    print("LEADERBOARD — SORTED BY 2026 BASE NET USD (Account: $5,000 | 0.10 lot | 4% cap | >=1:2 RR)")
    print("=" * 138)
    hdr = (
        f"{'Rank':>4} {'Strategy':<26} {'Trd':>4} {'Tr/d':>5} {'Net26$':>9} {'Ret%':>7} "
        f"{'WR%':>5} {'PF26':>6} {'DD%':>5} {'Mo+':>5} | "
        f"{'H1PF':>6} {'H2PF':>6} {'StrPF':>6} | {'25PF':>6} {'24PF':>6}"
    )
    print(hdr)
    print("-" * 138)
    for idx, r in enumerate(ranked, 1):
        b = r["2026_base"]
        s = r["2026_stress"]
        h1 = r["2026_h1"]
        h2 = r["2026_h2"]
        y25 = r["2025_base"]
        y24 = r["2024_base"]
        mo_s = f"{b['profitable_months']:2d}/{b['total_months']:2d}"
        print(
            f"{idx:4d} {r['name']:<26} {b['trades']:4d} {b['trades_per_day']:5.2f} "
            f"{b['net_usd']:+9.1f} {b['return_pct']:+6.1f}% {b['win_rate']:5.1f} "
            f"{b['profit_factor']:6.3f} {b['max_dd_pct']:5.1f} {mo_s:>5} | "
            f"{h1['profit_factor']:6.3f} {h2['profit_factor']:6.3f} {s['profit_factor']:6.3f} | "
            f"{y25['profit_factor']:6.3f} {y24['profit_factor']:6.3f}"
        )

    print("\n" + "=" * 100)
    print("2026 SESSION / TAG DIAGNOSTICS (BASE COST, 2R VARIANTS)")
    print("=" * 100)
    for name, diag in session_diagnostics.items():
        parts = [f"{tg}: n={d['trades']} WR={d['wr']}% PF={d['pf']} Net=${d['net_usd']:+.0f}" for tg, d in diag.items()]
        print(f"  {name:<26} -> " + " | ".join(parts))

    # Save structured JSON
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "agent": "Agent 1: YouTube & Retail Strategy Claims Auditor",
        "runtime_sec": round(time.perf_counter() - t_all, 2),
        "n_variants": len(ranked),
        "leaderboard": ranked,
        "session_diagnostics_2026": session_diagnostics,
    }
    with open(RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(f"\nSaved full JSON results to: {RESULTS_PATH} (total runtime: {time.perf_counter() - t_all:.2f}s)")


if __name__ == "__main__":
    main()
