"""XAUUSD 2026 Champion Strategy: Quad-Engine Online-20D Self-Adaptive Intraday System.

Champion Configuration (`C4_Quad_Online20D_RR22_BE13`):
  - Account Risk Rules: $5,000 equity | 0.10 lot ($10 / $1.00 move) | Max 4% ($200) per-trade & daily cap
  - Reward-to-Risk    : Fixed 1:2.2 RR (with optional HiWR preset: 1:2.0 RR + BE @ 1.0R)
  - Profit Protection : Bar-close-only Breakeven Lock (+0.05R) once closed M1 reaches +1.3R
  - EOD Risk Control  : Flat before 20:45 UTC daily rollover, 5-bar M1 cooldown after exit, 1 position max
  - Zero Look-Ahead   : Strictly closed M1/M5/H1/H4/D1 bars, entry at next bar open; verified bit-for-bit
                        prefix-invariant on truncation.

Four Orthogonal Pure-Gold Sub-Engines:
  1. PB_EMA20  (M5): Pullback touching EMA20 + strong reclaim above EMA8, aligned with H1 trend,
                     intraday flow (Close > DayOpen & Close > Daily VWAP), Vol Expansion (ATR14/ATR288 >= 1.10),
                     and SL/Spread >= 8.0.
  2. VolExp_TV (M5): High tick-volume institutional impulse (TV z-score > 0.8, |body|/range > 0.55),
                     Vol Expansion (>= 1.15), H1 trend + intraday flow, SL/Spread >= 10.0.
  3. LonPD_BO  (M5): Institutional liquidity level breakout (London H/L during NY 12-16 UTC, or Prior Day H/L),
                     aligned with H1 trend + intraday flow, SL/Spread >= 10.0.
  4. M1_Sweep  (M1): 20-minute micro-sweep & reclaim into H1 trend + intraday flow (ATR ratio >= 1.00,
                     |M1 body| > 0.35), SL/Spread >= 10.0.

Causal 20-Day Online Regime Guard (`Online-20D`):
  - Computes rolling 20-day normalized intraday drift `drift_z20` strictly on closed UTC daily bars.
  - When `drift_z20 < -0.08` (bearish intraday regime), counter-drift Longs require H4 EMA(10) > EMA(30).
  - When `drift_z20 > +0.08` (bullish intraday regime), counter-drift Shorts require H4 EMA(10) < EMA(30).

Usage:
  Backtest & zero-lookahead audit:
    python research/xau-2026-swarm/champion_strategy.py --mode backtest
  High-Win-Rate preset (50.9% WR @ 1:2 RR):
    python research/xau-2026-swarm/champion_strategy.py --mode backtest --preset hiwr
  Live MT5 signal scanner (read-only paper monitor, requires .venv with MetaTrader5):
    .venv/Scripts/python.exe research/xau-2026-swarm/champion_strategy.py --mode live-scan
"""
from __future__ import annotations

import argparse
import datetime as dt
import math
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

SWARM_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SWARM_DIR))

import engine as E

UTC = dt.timezone.utc


@dataclass(frozen=True)
class ChampionConfig:
    name: str = "XAUUSD_2026_Champion_Quad_Online20D_RR22_BE13"
    rr: float = 2.2
    be_trigger_r: float = 1.3
    sl_cap_usd: float = 10.5
    dz_th: float = 0.08
    max_hold_bars: int = 420
    spread_floor_usd: float = 0.15
    lot_size: float = 0.10
    initial_capital: float = 5000.0
    max_loss_pct: float = 0.04


CHAMPION_DEFAULT = ChampionConfig()
CHAMPION_HIWR = ChampionConfig(
    name="XAUUSD_2026_HiWR_Quad_Online20D_RR20_BE10",
    rr=2.0,
    be_trigger_r=1.0,
    sl_cap_usd=10.5,
    dz_th=0.08,
)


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
    valid = cidx >= 0
    out[valid] = src[cidx[valid]]
    return out


def generate_champion_signals(
    data: E.MarketData,
    cfg: ChampionConfig = CHAMPION_DEFAULT,
) -> list[dict[str, Any]]:
    """Generate strictly zero-lookahead chronological signals for the Champion strategy."""
    m5 = data.resample(5)
    h1 = data.resample(60)
    h4 = data.resample(240)
    d1 = data.resample(1440)
    vwap_m1 = E.daily_vwap(data)

    # M5 arrays
    m5_o, m5_h, m5_l, m5_c = m5["open"], m5["high"], m5["low"], m5["close"]
    m5_tv = m5["tv"].astype(np.float64)
    m5_ends = m5["ends"]
    m5_day = data.day_id[m5_ends]
    m5_mod = data.min_of_day[m5_ends]
    m5_hr = (m5_mod // 60).astype(np.int32)
    m5_sp = np.maximum(data.spread_usd[m5_ends], cfg.spread_floor_usd)
    m5_vwap = vwap_m1[m5_ends]

    m5_atr14 = E.atr(m5_h, m5_l, m5_c, 14)
    m5_atr288 = E.atr(m5_h, m5_l, m5_c, 288)
    m5_atrr = m5_atr14 / np.maximum(m5_atr288, 1e-6)
    m5_ema8 = E.ema(m5_c, 8)
    m5_ema20 = E.ema(m5_c, 20)
    m5_tv_z = (m5_tv - E.sma(m5_tv, 48)) / np.maximum(E.rolling_std(m5_tv, 48), 1.0)
    m5_rng = np.maximum(m5_h - m5_l, 1e-6)
    m5_body = (m5_c - m5_o) / m5_rng
    prev_c, prev_l, prev_h = _shift1(m5_c), _shift1(m5_l), _shift1(m5_h)

    # Strictly closed H1 / H4 / D1 indicators
    h1_e20_r = E.ema(h1["close"], 20)
    h1_e50_r = E.ema(h1["close"], 50)
    h4_e10_r = E.ema(h4["close"], 10)
    h4_e30_r = E.ema(h4["close"], 30)

    d1_intra = d1["close"] - d1["open"]
    d1_rng = np.maximum(d1["high"] - d1["low"], 1e-6)
    d1_vr20 = E.sma(d1_rng, 20)
    d1_dz20_r = np.full(len(d1_intra), np.nan, dtype=np.float64)
    for i in range(20, len(d1_intra)):
        d1_dz20_r[i] = float(np.mean(d1_intra[i - 19:i + 1])) / max(1e-6, float(d1_vr20[i]))

    # Align closed HTF to M5 closes
    h1_ci_m5 = h1["closed_idx"][m5_ends]
    h4_ci_m5 = h4["closed_idx"][m5_ends]
    d1_ci_m5 = d1["closed_idx"][m5_ends]

    h1_e20 = _safe_map(h1_e20_r, h1_ci_m5)
    h1_e50 = _safe_map(h1_e50_r, h1_ci_m5)
    h1_dir = np.where(h1_e20 > h1_e50, 1, np.where(h1_e20 < h1_e50, -1, 0))

    h4_e10 = _safe_map(h4_e10_r, h4_ci_m5)
    h4_e30 = _safe_map(h4_e30_r, h4_ci_m5)
    h4_dir = np.where(h4_e10 > h4_e30, 1, np.where(h4_e10 < h4_e30, -1, 0))

    pdh = _safe_map(d1["high"], d1_ci_m5)
    pdl = _safe_map(d1["low"], d1_ci_m5)
    drift_z20 = _safe_map(d1_dz20_r, d1_ci_m5)

    # Strictly causal intraday DayOpen and London Range (07:00-11:59 UTC, available only >= 12:00 UTC)
    d_ch = np.empty(len(m5_day), dtype=bool)
    d_ch[0] = True
    d_ch[1:] = m5_day[1:] != m5_day[:-1]
    d_st = np.flatnonzero(d_ch)
    d_en = np.append(d_st[1:], len(m5_day))

    day_open = np.full(len(m5_c), np.nan, dtype=np.float64)
    lon_h = np.full(len(m5_c), np.nan, dtype=np.float64)
    lon_l = np.full(len(m5_c), np.nan, dtype=np.float64)
    for s, e in zip(d_st, d_en):
        day_open[s:e] = m5_o[s]
        mods = m5_mod[s:e]
        lm = (mods >= 7 * 60) & (mods < 12 * 60)
        if np.any(lm):
            post_l = mods >= 12 * 60
            lon_h[s:e][post_l] = np.max(m5_h[s:e][lm])
            lon_l[s:e][post_l] = np.min(m5_l[s:e][lm])

    # Online 20D Causal Drift Guard on M5
    gate_L = (~(drift_z20 < -cfg.dz_th)) | (h4_dir == 1)
    gate_S = (~(drift_z20 > cfg.dz_th)) | (h4_dir == -1)
    hr_ok = (m5_hr >= 0) & (m5_hr < 19)

    # Engine 1: PB_EMA20 (M5)
    sl_A = np.clip(2.0 * m5_atr14, 2.5, cfg.sl_cap_usd)
    sp_A = (sl_A / m5_sp) >= 8.0
    cA_L = hr_ok & sp_A & gate_L & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (m5_atrr >= 1.10) & ((m5_l <= m5_ema20) | (prev_l <= m5_ema20)) & (m5_c > m5_ema8) & (m5_body > 0.45)
    cA_S = hr_ok & sp_A & gate_S & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (m5_atrr >= 1.10) & ((m5_h >= m5_ema20) | (prev_h >= m5_ema20)) & (m5_c < m5_ema8) & (m5_body < -0.45)

    # Engine 2: VolExp_TV (M5) — note SL base clip 11.0 for spread gate, final SL capped at cfg.sl_cap_usd
    sl_B_raw = np.clip(2.0 * m5_atr14, 2.5, 11.0)
    sp_B = (sl_B_raw / m5_sp) >= 10.0
    sl_B = np.minimum(sl_B_raw, cfg.sl_cap_usd)
    cB_L = hr_ok & sp_B & gate_L & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body > 0.55)
    cB_S = hr_ok & sp_B & gate_S & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (m5_atrr >= 1.15) & (m5_tv_z > 0.8) & (m5_body < -0.55)

    # Engine 3: LonPD_BO (M5)
    cC_L = hr_ok & sp_B & gate_L & (h1_dir == 1) & (m5_c > day_open) & (m5_c > m5_vwap) & (
        ((m5_hr >= 12) & (m5_hr <= 16) & (m5_c > lon_h) & (prev_c <= lon_h))
        | ((m5_c > pdh) & (prev_c <= pdh))
    )
    cC_S = hr_ok & sp_B & gate_S & (h1_dir == -1) & (m5_c < day_open) & (m5_c < m5_vwap) & (
        ((m5_hr >= 12) & (m5_hr <= 16) & (m5_c < lon_l) & (prev_c >= lon_l))
        | ((m5_c < pdl) & (prev_c >= pdl))
    )

    # Engine 4: M1_Sweep (M1 20-minute micro-sweep reclaim into H1 + Intraday Flow)
    m1_p20_h = _prev_max(data.high, 20)
    m1_p20_l = _prev_min(data.low, 20)
    m1_h1_e20 = _safe_map(h1_e20_r, h1["closed_idx"])
    m1_h1_e50 = _safe_map(h1_e50_r, h1["closed_idx"])
    m1_h1_dir = np.where(m1_h1_e20 > m1_h1_e50, 1, np.where(m1_h1_e20 < m1_h1_e50, -1, 0))
    m1_h4_e10 = _safe_map(h4_e10_r, h4["closed_idx"])
    m1_h4_e30 = _safe_map(h4_e30_r, h4["closed_idx"])
    m1_h4_dir = np.where(m1_h4_e10 > m1_h4_e30, 1, np.where(m1_h4_e10 < m1_h4_e30, -1, 0))
    m1_m5_atr = _safe_map(m5_atr14, m5["closed_idx"])
    m1_m5_atrr = _safe_map(m5_atrr, m5["closed_idx"])
    m1_dz20 = _safe_map(d1_dz20_r, d1["closed_idx"])
    m1_hr = (data.min_of_day // 60).astype(np.int32)
    m1_sp = np.maximum(data.spread_usd, cfg.spread_floor_usd)
    m1_body = (data.close - data.open) / np.maximum(data.high - data.low, 1e-6)

    m1_dch = np.empty(len(data.day_id), dtype=bool)
    m1_dch[0] = True
    m1_dch[1:] = data.day_id[1:] != data.day_id[:-1]
    m1_dst = np.flatnonzero(m1_dch)
    m1_den = np.append(m1_dst[1:], len(data.day_id))
    m1_day_open = np.empty(len(data.open), dtype=np.float64)
    for s, e in zip(m1_dst, m1_den):
        m1_day_open[s:e] = data.open[s]

    sl_M1 = np.clip(2.0 * m1_m5_atr, 2.5, cfg.sl_cap_usd)
    m1_ok = (m1_hr < 19) & ((sl_M1 / m1_sp) >= 10.0) & (m1_m5_atrr >= 1.00)
    m1_gL = (~(m1_dz20 < -cfg.dz_th)) | (m1_h4_dir == 1)
    m1_gS = (~(m1_dz20 > cfg.dz_th)) | (m1_h4_dir == -1)
    cM1_L = m1_ok & m1_gL & (m1_h1_dir == 1) & (data.close > m1_day_open) & (data.close > vwap_m1) & (data.low < m1_p20_l) & (data.close > m1_p20_l) & (m1_body > 0.35)
    cM1_S = m1_ok & m1_gS & (m1_h1_dir == -1) & (data.close < m1_day_open) & (data.close < vwap_m1) & (data.high > m1_p20_h) & (data.close < m1_p20_h) & (m1_body < -0.35)

    # Pack all 4 orthogonal streams in exact priority/chronological order
    signals: list[dict[str, Any]] = []
    for cL, cS, sl_arr, tag in [
        (cA_L, cA_S, sl_A, "A4_PB_EMA20"),
        (cB_L, cB_S, sl_B, "A4_VolExp_TV"),
        (cC_L, cC_S, sl_B, "A4_LonPD_BO"),
    ]:
        for side, cond in [(1, cL), (-1, cS)]:
            for i in np.flatnonzero(cond):
                sd = float(sl_arr[i])
                if math.isfinite(sd) and 1.2 <= sd <= 18.5:
                    signals.append({
                        "idx": int(m5_ends[i]),
                        "side": side,
                        "sl_dist": sd,
                        "tp_dist": sd * cfg.rr,
                        "max_hold": cfg.max_hold_bars,
                        "be_trigger_r": cfg.be_trigger_r,
                        "tag": tag,
                    })

    for side, cond in [(1, cM1_L), (-1, cM1_S)]:
        for idx in np.flatnonzero(cond):
            sd = float(sl_M1[idx])
            if math.isfinite(sd) and 1.2 <= sd <= 18.5:
                signals.append({
                    "idx": int(idx),
                    "side": side,
                    "sl_dist": sd,
                    "tp_dist": sd * cfg.rr,
                    "max_hold": cfg.max_hold_bars,
                    "be_trigger_r": cfg.be_trigger_r,
                    "tag": "A4_M1_Sweep",
                })

    # Stable deterministic sort matching engine/bundle order: (idx, engine_priority)
    eng_order = {"A4_PB_EMA20": 0, "A4_VolExp_TV": 1, "A4_LonPD_BO": 2, "A4_M1_Sweep": 3}
    signals.sort(key=lambda s: (s["idx"], eng_order.get(s["tag"], 9)))
    return signals


def verify_prefix_invariance(data: E.MarketData, cfg: ChampionConfig = CHAMPION_DEFAULT) -> bool:
    """Mathematical zero-lookahead proof: truncate at 2026-07-01 and assert bit-for-bit signal match."""
    cut_ts = int(dt.datetime(2026, 7, 1, tzinfo=UTC).timestamp())
    check_ts = int(dt.datetime(2026, 6, 30, tzinfo=UTC).timestamp())
    cut_n = int(np.searchsorted(data.time, cut_ts, side="left"))

    full_sigs = generate_champion_signals(data, cfg)
    trunc = E.MarketData(
        time=data.time[:cut_n], open=data.open[:cut_n], high=data.high[:cut_n],
        low=data.low[:cut_n], close=data.close[:cut_n], tv=data.tv[:cut_n],
        spread_usd=data.spread_usd[:cut_n], day_id=data.day_id[:cut_n],
        min_of_day=data.min_of_day[:cut_n], dow=data.dow[:cut_n], month_key=data.month_key[:cut_n],
    )
    trunc_sigs = generate_champion_signals(trunc, cfg)

    norm = lambda ss: [
        (s["idx"], s["side"], round(s["sl_dist"], 6), round(s["tp_dist"], 6), s["be_trigger_r"], s["tag"])
        for s in ss if data.time[s["idx"]] < check_ts
    ]
    a, b = norm(full_sigs), norm(trunc_sigs)
    assert a == b, f"PREFIX INVARIANCE FAILED: full={len(a)} vs trunc={len(b)}"
    return True


def _eu_dst_offset_for_broker_ts(broker_ts: int) -> int:
    """Convert MetaQuotes-Demo server timestamp (EET/EEST, Europe/Athens DST) -> True UTC seconds."""
    # Try standard UTC+3 (EEST) first, verify whether UTC falls in [last Sun Mar 01:00, last Sun Oct 01:00)
    def last_sunday_01utc(year: int, month: int) -> int:
        nxt = dt.datetime(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1, tzinfo=UTC)
        last_day = nxt - dt.timedelta(days=1)
        offset_days = (last_day.weekday() + 1) % 7
        sun = last_day - dt.timedelta(days=offset_days)
        return int(sun.replace(hour=1, minute=0, second=0).timestamp())

    utc_guess = broker_ts - 10800
    yr = dt.datetime.fromtimestamp(utc_guess, UTC).year
    dst_start = last_sunday_01utc(yr, 3)
    dst_end = last_sunday_01utc(yr, 10)
    if dst_start <= utc_guess < dst_end:
        return 10800
    return 7200


def run_live_mt5_scan(cfg: ChampionConfig = CHAMPION_DEFAULT, poll_seconds: int = 0) -> None:
    """Read-only live MT5 signal monitor for XAUUSD (does NOT place orders; prints live actionable alerts)."""
    try:
        import MetaTrader5 as mt5
    except ImportError as exc:
        raise RuntimeError("Live scan requires MetaTrader5 package (use .venv\\Scripts\\python.exe).") from exc

    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize() failed: {mt5.last_error()}")

    try:
        sym = "XAUUSD"
        info = mt5.symbol_info(sym)
        if info is None:
            raise RuntimeError(f"Symbol {sym} not found in MT5.")
        print(f"[MT5 LIVE SCAN] Connected | {sym} | Bid={info.bid:.2f} Ask={info.ask:.2f} Spread=${(info.ask - info.bid):.2f}")

        while True:
            # Pull ~35 trading days of M1 bars (~45,000 bars) so 20-day Online-20D + H4 EMA30 + ATR288 are fully warmed up
            rates = mt5.copy_rates_from_pos(sym, mt5.TIMEFRAME_M1, 1, 45000)  # pos=1 => strictly CLOSED bars!
            if rates is None or len(rates) < 5000:
                raise RuntimeError(f"Failed to fetch MT5 M1 history: {mt5.last_error()}")

            t_broker = rates["time"].astype(np.int64)
            t_utc = np.array([int(tb) - _eu_dst_offset_for_broker_ts(int(tb)) for tb in t_broker], dtype=np.int64)
            day_id = t_utc // 86400
            min_of_day = ((t_utc % 86400) // 60).astype(np.int32)
            dow = ((day_id + 3) % 7).astype(np.int8)
            uniq_days, inv = np.unique(day_id, return_inverse=True)
            d_mo = np.array([dt.datetime.fromtimestamp(int(u) * 86400, UTC).year * 100 + dt.datetime.fromtimestamp(int(u) * 86400, UTC).month for u in uniq_days], dtype=np.int32)
            md = E.MarketData(
                time=t_utc,
                open=rates["open"].astype(np.float64),
                high=rates["high"].astype(np.float64),
                low=rates["low"].astype(np.float64),
                close=rates["close"].astype(np.float64),
                tv=rates["tick_volume"].astype(np.int64),
                spread_usd=rates["spread"].astype(np.float64) * 0.01,
                day_id=day_id,
                min_of_day=min_of_day,
                dow=dow,
                month_key=d_mo[inv],
            )
            sigs = generate_champion_signals(md, cfg)
            last_idx = len(md.time) - 1
            last_t = dt.datetime.fromtimestamp(int(md.time[last_idx]), UTC)
            recent = [s for s in sigs if s["idx"] >= last_idx - 15]

            tick = mt5.symbol_info_tick(sym)
            live_sp = (tick.ask - tick.bid) if tick else float(md.spread_usd[-1])
            print(f"\n[{last_t.strftime('%Y-%m-%d %H:%M UTC')}] Last closed M1={md.close[-1]:.2f} | Live Bid/Ask={tick.bid:.2f}/{tick.ask:.2f} (Spread=${live_sp:.2f})")
            if recent:
                for s in recent[-5:]:
                    st = dt.datetime.fromtimestamp(int(md.time[s["idx"]]), UTC).strftime("%H:%M UTC")
                    direction = "BUY " if s["side"] == 1 else "SELL"
                    entry_est = tick.ask if s["side"] == 1 else tick.bid
                    sl_px = entry_est - s["sl_dist"] if s["side"] == 1 else entry_est + s["sl_dist"]
                    tp_px = entry_est + s["tp_dist"] if s["side"] == 1 else entry_est - s["tp_dist"]
                    be_px = entry_est + cfg.be_trigger_r * s["sl_dist"] * s["side"]
                    risk_usd = (s["sl_dist"] + 0.05) * 10.0 + 0.70
                    active_mark = "  <-- LIVE BAR SIGNAL!" if s["idx"] == last_idx else ""
                    print(
                        f"  {st} | {direction} | {s['tag']:12s} | EstEntry={entry_est:.2f} SL={sl_px:.2f} (-${s['sl_dist']:.2f}) "
                        f"TP={tp_px:.2f} (+${s['tp_dist']:.2f}, 1:{cfg.rr:.1f}) | BE_Trig={be_px:.2f} | Risk~${risk_usd:.1f}{active_mark}"
                    )
            else:
                print("  No signals in the last 15 closed M1 bars (strict quality/regime gate active).")

            if poll_seconds <= 0:
                break
            time.sleep(poll_seconds)
    finally:
        mt5.shutdown()


def main():
    ap = argparse.ArgumentParser(description="XAUUSD 2026 Champion Strategy Runner")
    ap.add_argument("--mode", choices=["backtest", "live-scan"], default="backtest")
    ap.add_argument("--preset", choices=["champion", "hiwr"], default="champion")
    ap.add_argument("--poll", type=int, default=0, help="Seconds between live scans (0 = single snapshot)")
    args = ap.parse_args()

    cfg = CHAMPION_DEFAULT if args.preset == "champion" else CHAMPION_HIWR
    if args.mode == "live-scan":
        run_live_mt5_scan(cfg, poll_seconds=args.poll)
        return

    t0 = time.perf_counter()
    data = E.MarketData.load("xauusd_1m_2024_2026.npz")
    verify_prefix_invariance(data, cfg)
    sigs = generate_champion_signals(data, cfg)
    ev = E.evaluate_suite(data, sigs, cfg.name)

    print("=" * 100)
    print(f"PRODUCTION BACKTEST & ZERO-LOOKAHEAD AUDIT: {cfg.name}")
    print("  Prefix-Invariance Truncation Audit (cutoff 2026-07-01): PASSED (bit-for-bit identical)")
    print("=" * 100)
    for k in ("2026_base", "2026_stress", "2026_h1", "2026_h2", "2025_base", "2024_base"):
        r = ev[k]
        print(
            f"  {k:12s} | T={r['trades']:4d} ({r['trades_per_day']:4.2f}/d) | WR={r['win_rate']:5.2f}% | "
            f"PF={r['profit_factor']:5.3f} | Net=${r['net_usd']:+9.2f} ({r['return_pct']:+6.1f}%) | "
            f"MaxDD={r['max_dd_pct']:5.2f}% | Sh={r['sharpe_daily']:5.2f} | Mo={r['profitable_months']:2d}/{r['total_months']:2d} | "
            f"WD=${r['worst_day_usd']:+7.2f}"
        )
    b26 = ev["2026_base"]
    print("\n  2026 Monthly Breakdown (Base):")
    for m in sorted(b26["monthly"]):
        bm = b26["monthly"][m]
        print(f"    {m[:4]}-{m[4:]}: {bm['trades']:2d} trades | WR={bm['wr']:5.1f}% | PF={bm['pf']:4.2f} | Net=${bm['net_usd']:+8.2f}")
    print(f"\nCompleted in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
