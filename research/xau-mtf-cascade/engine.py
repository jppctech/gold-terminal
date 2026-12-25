"""Phase 3: Leak-free, event-driven M1 backtester mirroring lib/pine-engine.mjs execution semantics:
- process_orders_on_close = false (pendingEntry fills at next M1 bar open)
- Stop-first intrabar path: Long [open, low, high], Short [open, high, low]
- Real MT5 per-bar spread (floored to clean hourly median), slippage, and broker commission
- Bar-close confirmed 2-stage profit-lock (never trail_points)
"""
from dataclasses import dataclass, field
import math
from typing import Dict, List, Optional, Tuple
import numpy as np
from features import MarketData


@dataclass
class StrategyConfig:
    name: str = "baseline"
    # Session hours (UTC)
    allowed_hours: Tuple[int, ...] = tuple(range(24))
    eod_flat_utc_min: int = 19 * 60 + 45   # 19:45 UTC hard flat
    friday_cutoff_utc_min: int = 15 * 60   # no new entries Fri >= 15:00 UTC
    use_session_filter: bool = False
    # Layer 1 — M15 Bias & Regime
    m15_require_ema200: bool = False
    m15_use_ema150: bool = True
    m15_require_ema50_slope: bool = False
    m15_require_di: bool = False
    m15_min_adx: float = 0.0
    m15_max_chop: float = 100.0
    m15_min_ker: float = 0.0
    m15_ker_len: int = 10                  # 10 or 14
    m15_require_vwap: bool = False
    m15_mode: str = "ema_stack"            # "ema_stack", "ema21_50", "ema21_50_price"
    # Layer 2 — M5 Setup Qualification
    use_setup_a: bool = False              # Liquidity Sweep / Trap Reclaim
    use_setup_b: bool = True               # Calm Pullback + Momentum Reclaim
    setup_a_levels: str = "sw6"            # "sw6", "sw12", "ash_pdl", "all"
    setup_a_min_depth: float = 0.08
    setup_a_max_depth: float = 0.45
    setup_a_allow_no_bias: bool = False    # for JUDAS sweep reversals at ASH/ASL/PDH/PDL
    setup_a_min_conv: float = 0.55         # close position in bar range
    setup_b_pullback_tol: float = 0.30     # touch EMA21 within tol * ATR5
    setup_b_require_contraction: bool = False
    setup_b_max_pb_range: float = 1.6      # max prior pullback bar range in ATR5
    setup_b_break_prior: bool = True       # close5 > prevHigh5 (Long)
    setup_b_require_vwap_m5: bool = False
    use_wick_trap_filter: bool = False
    max_opp_wick_body: float = 0.90
    use_runway_guard: bool = False
    runway_atr_mult: float = 0.60
    use_spike_guard: bool = True
    max_bar_atr_mult: float = 2.8
    max_vol_ratio: float = 2.4             # current M5 ATR / 24h avg M5 ATR
    min_vol_ratio: float = 0.0             # skip dead holiday sessions
    # Layer 3 — M1 Execution
    entry_mode: str = "m5_close"           # "m5_close", "retrace", "m1_bos", "m1_ema9", "m1_reclaim_any"
    retrace_pct: float = 0.25
    max_wait_m1: int = 8
    m1_bos_len: int = 4
    m1_require_bull_bar: bool = True
    # Stop / TP / Profit Lock
    sl_min_atr5: float = 1.0
    sl_max_atr5: float = 3.0
    sl_spread_mult: float = 8.0
    sl_buf_atr5: float = 0.15
    sl_min_pct: float = 0.0005             # 0.05% of price minimum (regime safe)
    sl_max_pct: float = 0.0050             # 0.50% of price maximum
    rr_target: float = 3.0
    use_profit_lock: bool = False
    lock1_trigger_r: float = 1.60
    lock1_sl_r: float = 0.10
    lock2_trigger_r: float = 2.30
    lock2_sl_r: float = 1.25
    # Risk & Shields
    risk_pct: float = 1.0
    initial_capital: float = 10000.0
    max_trades_per_day: int = 4
    max_losses_per_day: int = 2
    cooldown_m1_bars: int = 20
    max_hold_m1_bars: int = 360            # safety flat after 6h
    # Cost model (realistic raw-spread ECN MT5)
    slip_per_side: float = 0.05            # $/oz per side
    comm_per_side: float = 0.035           # $/oz per side ($7/lot RT)
    spread_floor_override: float = 0.0     # for stress test
    spread_mult: float = 1.0               # for stress test
    skip_hours_extra: Tuple[int, ...] = ()
    allow_setup_b_trend_breakout: bool = False


@dataclass
class Trade:
    side: int               # +1 long, -1 short
    setup: str              # "A" or "B"
    entry_idx: int
    exit_idx: int
    entry_time: int
    exit_time: int
    entry_hour: int
    entry_price: float
    exit_price: float
    qty: float
    sl_dist: float
    pnl: float
    r_mult: float
    commission: float
    reason: str
    day_key: int


def compute_metrics(trades: List[Trade], initial_capital: float, active_days_total: int,
                    bar_days_start: int, bar_days_end: int) -> Dict:
    if not trades:
        return {
            "n": 0, "trades_per_active_day": 0.0, "trades_per_day": 0.0,
            "net_pnl": 0.0, "net_pct": 0.0, "pf": 0.0, "wr": 0.0,
            "payoff": 0.0, "avg_r": 0.0, "dd_pct": 0.0,
            "sharpe_daily": 0.0, "sharpe_trade": 0.0, "max_cl": 0,
            "long_n": 0, "long_wr": 0.0, "long_pf": 0.0, "long_pnl": 0.0,
            "short_n": 0, "short_wr": 0.0, "short_pf": 0.0, "short_pnl": 0.0,
            "total_comm": 0.0, "avg_hold_min": 0.0,
        }
    pnls = np.array([t.pnl for t in trades], dtype=np.float64)
    rs = np.array([t.r_mult for t in trades], dtype=np.float64)
    wins = pnls[pnls > 0]
    losses = pnls[pnls < 0]
    gp = float(wins.sum()) if len(wins) else 0.0
    gl = float(-losses.sum()) if len(losses) else 0.0
    pf = gp / gl if gl > 0 else (99.9 if gp > 0 else 0.0)
    wr = float(len(wins) / len(pnls) * 100.0)
    avg_w = float(wins.mean()) if len(wins) else 0.0
    avg_l = float(-losses.mean()) if len(losses) else 0.0
    payoff = avg_w / avg_l if avg_l > 0 else (99.9 if avg_w > 0 else 0.0)
    net_pnl = float(pnls.sum())
    net_pct = net_pnl / initial_capital * 100.0

    # Equity curve drawdown (trade-by-trade realized)
    eq = initial_capital + np.cumsum(pnls)
    eq_full = np.concatenate(([initial_capital], eq))
    peaks = np.maximum.accumulate(eq_full)
    dds = (peaks - eq_full) / np.maximum(peaks, 1e-9) * 100.0
    dd_pct = float(dds.max())

    # Max consecutive losses
    max_cl = cl = 0
    for p in pnls:
        if p < 0:
            cl += 1
            if cl > max_cl:
                max_cl = cl
        else:
            cl = 0

    # Daily equity returns Sharpe (over all trading days in the split)
    day_pnl = {}
    for t in trades:
        day_pnl[t.day_key] = day_pnl.get(t.day_key, 0.0) + t.pnl
    n_cal_days = max(1, active_days_total)
    # Build daily return series with 0 on flat days
    rets_d = np.zeros(n_cal_days, dtype=np.float64)
    vals = list(day_pnl.values())
    cur_eq = initial_capital
    for idx, dp in enumerate(vals[:n_cal_days]):
        rets_d[idx] = dp / max(cur_eq, 1.0)
        cur_eq += dp
    sd_d = float(np.std(rets_d, ddof=1)) if n_cal_days > 1 else 0.0
    sharpe_daily = float(np.mean(rets_d) / sd_d * math.sqrt(252.0)) if sd_d > 0 else 0.0

    # Trade-level Sharpe (matches lib/pine-engine.mjs spirit using % of capital or R)
    tr_rets = rs
    sd_t = float(np.std(tr_rets, ddof=1)) if len(tr_rets) >= 2 else 0.0
    sharpe_trade = float(np.mean(tr_rets) / sd_t * math.sqrt(min(252, len(tr_rets)))) if sd_t > 0 else 0.0

    def side_stats(sd):
        sub = [t for t in trades if t.side == sd]
        if not sub:
            return 0, 0.0, 0.0, 0.0
        sp = np.array([t.pnl for t in sub])
        sw = sp[sp > 0]; sl = sp[sp < 0]
        sgp = float(sw.sum()) if len(sw) else 0.0
        sgl = float(-sl.sum()) if len(sl) else 0.0
        return len(sub), float(len(sw) / len(sp) * 100.0), (sgp / sgl if sgl > 0 else 99.9 if sgp > 0 else 0.0), float(sp.sum())

    ln, lwr, lpf, lpnl = side_stats(1)
    sn, swr, spf, spnl = side_stats(-1)

    return {
        "n": len(trades),
        "active_days": len(day_pnl),
        "trades_per_active_day": round(len(trades) / max(1, len(day_pnl)), 2),
        "trades_per_day": round(len(trades) / max(1, active_days_total), 2),
        "net_pnl": round(net_pnl, 2),
        "net_pct": round(net_pct, 2),
        "pf": round(pf, 3),
        "wr": round(wr, 2),
        "payoff": round(payoff, 3),
        "avg_r": round(float(rs.mean()), 4),
        "dd_pct": round(dd_pct, 2),
        "sharpe_daily": round(sharpe_daily, 3),
        "sharpe_trade": round(sharpe_trade, 3),
        "max_cl": max_cl,
        "long_n": ln, "long_wr": round(lwr, 1), "long_pf": round(lpf, 2), "long_pnl": round(lpnl, 2),
        "short_n": sn, "short_wr": round(swr, 1), "short_pf": round(spf, 2), "short_pnl": round(spnl, 2),
        "total_comm": round(sum(t.commission for t in trades), 2),
        "avg_hold_min": round(float(np.mean([t.exit_idx - t.entry_idx for t in trades])), 1),
    }


def run_backtest(md: MarketData, cfg: StrategyConfig, start_idx: int, end_idx: int,
                 fixed_qty: Optional[float] = None) -> Tuple[List[Trade], Dict]:
    """Run leak-free event-driven M1 backtest on [start_idx, end_idx).
    Note: Indicators warm up from bar 0 naturally (already precomputed strictly causally!)."""
    allowed_hr_mask = np.zeros(24, dtype=bool)
    if cfg.use_session_filter:
        for h in cfg.allowed_hours:
            if h not in cfg.skip_hours_extra:
                allowed_hr_mask[h] = True
    else:
        allowed_hr_mask[:] = True
        for h in cfg.skip_hours_extra:
            allowed_hr_mask[h] = False

    op = md.open; hi = md.high; lo = md.low; cl = md.close
    t_utc = md.t_utc
    hr_arr = md.hour_utc; min_arr = md.minute_utc; dow_arr = md.dow_pine; dk_arr = md.day_key
    eff_sp = md.eff_spread
    ema9_1 = md.ema9_1; ema21_1 = md.ema21_1; vwap_d = md.vwap_d

    m5_new = md.m5_is_new
    m5_o = md.m5_o; m5_h = md.m5_h; m5_l = md.m5_l; m5_c = md.m5_c; m5_v = md.m5_v
    m5_po = md.m5_po; m5_ph = md.m5_ph; m5_pl = md.m5_pl; m5_pc = md.m5_pc
    m5_p2h = md.m5_p2h; m5_p2l = md.m5_p2l
    m5_e21 = md.m5_ema21; m5_e50 = md.m5_ema50
    m5_atr = md.m5_atr14; m5_atr288 = md.m5_atr288_med
    m5_sw6_hi = md.m5_sw6_hi; m5_sw6_lo = md.m5_sw6_lo
    m5_sw12_hi = md.m5_sw12_hi; m5_sw12_lo = md.m5_sw12_lo
    m5_p_sw6_hi = md.m5_p_sw6_hi; m5_p_sw6_lo = md.m5_p_sw6_lo

    m15_e21 = md.m15_ema21; m15_e50 = md.m15_ema50; m15_e50p = md.m15_ema50_prev
    m15_e150 = md.m15_ema150; m15_e200 = md.m15_ema200
    m15_adx = md.m15_adx14; m15_pdi = md.m15_pdi14; m15_mdi = md.m15_mdi14
    m15_chop = md.m15_chop14
    m15_ker = md.m15_ker10 if cfg.m15_ker_len == 10 else md.m15_ker14
    pdh = md.pdh; pdl = md.pdl; ash = md.ash; asl = md.asl

    # Broker & strategy state
    equity = cfg.initial_capital
    pos_side = 0       # +1, -1, 0
    pos_entry = 0.0
    pos_qty = 0.0
    pos_sl = 0.0
    pos_tp = 0.0
    pos_sl_dist = 0.0
    pos_entry_idx = 0
    pos_entry_time = 0
    pos_entry_hour = 0
    pos_entry_comm = 0.0
    pos_entry_day = 0
    pos_setup = ""
    pos_lock_stage = 0

    pending_entry = None   # (side, setup, sl_ref, sl_dist_hint, atr5_sig, sp_sig)
    pending_close = None   # reason

    armed_dir = 0
    armed_setup = ""
    armed_expire = -1
    armed_stop_ref = 0.0
    armed_bar_hi = 0.0
    armed_bar_lo = 0.0
    armed_bar_c = 0.0
    armed_atr5 = 0.0
    armed_retrace_hit = False

    cur_day = -1
    trades_today = 0
    losses_today = 0
    last_exit_idx = -999999

    trades: List[Trade] = []
    slip = cfg.slip_per_side
    comm_s = cfg.comm_per_side
    sp_floor = cfg.spread_floor_override
    sp_mult = cfg.spread_mult

    def eff_sp_at(k: int) -> float:
        s = eff_sp[k] * sp_mult
        return s if s > sp_floor else sp_floor

    def close_pos(idx: int, raw_price: float, reason: str):
        nonlocal equity, pos_side, pos_qty, pos_entry, pos_sl, pos_tp, pos_sl_dist
        nonlocal pos_entry_comm, last_exit_idx, losses_today, pending_close
        sp = eff_sp_at(idx)
        if pos_side == 1:
            # Bid chart: Long exits at Bid - slip
            exec_px = raw_price - slip
        else:
            # Bid chart: Short exits at Ask + slip = raw_price + sp + slip
            exec_px = raw_price + sp + slip
        exit_comm = pos_qty * comm_s
        raw_pnl = (exec_px - pos_entry) * pos_side * pos_qty
        pnl = raw_pnl - pos_entry_comm - exit_comm
        equity += pnl
        risk_usd = pos_sl_dist * pos_qty
        r_mult = pnl / risk_usd if risk_usd > 0 else 0.0
        trades.append(Trade(
            side=pos_side, setup=pos_setup, entry_idx=pos_entry_idx, exit_idx=idx,
            entry_time=pos_entry_time, exit_time=int(t_utc[idx]), entry_hour=pos_entry_hour,
            entry_price=pos_entry, exit_price=exec_px, qty=pos_qty, sl_dist=pos_sl_dist,
            pnl=pnl, r_mult=r_mult, commission=pos_entry_comm + exit_comm,
            reason=reason, day_key=pos_entry_day,
        ))
        if pnl < 0:
            losses_today += 1
        pos_side = 0
        pos_qty = 0.0
        pos_entry_comm = 0.0
        pending_close = None
        last_exit_idx = idx

    # Count total trading days in slice
    trading_days_set = set()
    s0 = max(start_idx, 300)
    e0 = min(end_idx, md.n)

    for i in range(s0, e0):
        dk = int(dk_arr[i])
        hr = int(hr_arr[i])
        mn = int(min_arr[i])
        utc_min = hr * 60 + mn
        dow = int(dow_arr[i])
        if dk != cur_day:
            cur_day = dk
            trades_today = 0
            losses_today = 0
            armed_dir = 0
        if allowed_hr_mask[hr] and dow in (2, 3, 4, 5, 6):
            trading_days_set.add(dk)

        oi = op[i]; hi_ = hi[i]; lo_ = lo[i]; ci = cl[i]

        # 1) Fill pending orders at bar OPEN (matches lib/pine-engine.mjs fillAtOpen!)
        if pending_close is not None and pos_side != 0:
            close_pos(i, oi, pending_close)
        if pending_entry is not None:
            pe_side, pe_setup, pe_sl_ref, pe_atr5 = pending_entry
            pending_entry = None
            if pos_side == 0:
                sp_open = eff_sp_at(i)
                if pe_side == 1:
                    exec_px = oi + sp_open + slip
                else:
                    exec_px = oi - slip
                raw_sl_dist = pe_side * (exec_px - pe_sl_ref)
                min_sl = max(cfg.sl_min_atr5 * pe_atr5, cfg.sl_spread_mult * sp_open, exec_px * cfg.sl_min_pct)
                max_sl = min(cfg.sl_max_atr5 * pe_atr5, exec_px * cfg.sl_max_pct)
                if max_sl < min_sl:
                    max_sl = min_sl
                sl_dist = raw_sl_dist
                if sl_dist < min_sl:
                    sl_dist = min_sl
                elif sl_dist > max_sl:
                    sl_dist = max_sl
                if sl_dist > 0 and equity > 100.0:
                    qty = fixed_qty if fixed_qty is not None else (equity * (cfg.risk_pct / 100.0)) / sl_dist
                    if qty > 0:
                        pos_side = pe_side
                        pos_setup = pe_setup
                        pos_entry = exec_px
                        pos_qty = qty
                        pos_sl_dist = sl_dist
                        pos_sl = exec_px - pe_side * sl_dist
                        pos_tp = exec_px + pe_side * sl_dist * cfg.rr_target
                        pos_entry_idx = i
                        pos_entry_time = int(t_utc[i])
                        pos_entry_hour = hr
                        pos_entry_day = dk
                        pos_entry_comm = qty * comm_s
                        pos_lock_stage = 0
                        trades_today += 1

        # 2) Intrabar stop-first exits (matches lib/pine-engine.mjs checkIntrabarExits!)
        if pos_side != 0:
            sp_i = eff_sp_at(i)
            if pos_side == 1:
                # Long checks Bid path [open, low, high]
                if oi <= pos_sl:
                    close_pos(i, oi, "SL_gap" if pos_lock_stage == 0 else f"Lock{pos_lock_stage}_gap")
                elif oi >= pos_tp:
                    close_pos(i, oi, "TP_gap")
                elif lo_ <= pos_sl:
                    close_pos(i, pos_sl, "SL" if pos_lock_stage == 0 else f"Lock{pos_lock_stage}")
                elif hi_ >= pos_tp:
                    close_pos(i, pos_tp, "TP")
            else:
                # Short checks Ask path [open+sp, high+sp, low+sp] -> equivalent Bid >= pos_sl - sp
                sl_bid = pos_sl - sp_i
                tp_bid = pos_tp - sp_i
                if oi >= sl_bid:
                    close_pos(i, oi, "SL_gap" if pos_lock_stage == 0 else f"Lock{pos_lock_stage}_gap")
                elif oi <= tp_bid:
                    close_pos(i, oi, "TP_gap")
                elif hi_ >= sl_bid:
                    close_pos(i, sl_bid, "SL" if pos_lock_stage == 0 else f"Lock{pos_lock_stage}")
                elif lo_ <= tp_bid:
                    close_pos(i, tp_bid, "TP")

        # 3) Bar-close position management (EOD flat, max hold, 2-stage profit lock)
        if pos_side != 0:
            if utc_min >= cfg.eod_flat_utc_min or (dow == 6 and utc_min >= cfg.eod_flat_utc_min - 30):
                pending_close = "EOD"
            elif i - pos_entry_idx >= cfg.max_hold_m1_bars:
                pending_close = "TimeExit"
            elif cfg.use_profit_lock and pos_sl_dist > 0:
                if pos_side == 1:
                    r_now = (ci - pos_entry) / pos_sl_dist
                    if pos_lock_stage < 2 and r_now >= cfg.lock2_trigger_r:
                        new_sl = pos_entry + pos_sl_dist * cfg.lock2_sl_r
                        if ci > new_sl and new_sl > pos_sl:
                            pos_sl = new_sl; pos_lock_stage = 2
                    elif pos_lock_stage < 1 and r_now >= cfg.lock1_trigger_r:
                        new_sl = pos_entry + pos_sl_dist * cfg.lock1_sl_r
                        if ci > new_sl and new_sl > pos_sl:
                            pos_sl = new_sl; pos_lock_stage = 1
                else:
                    r_now = (pos_entry - ci) / pos_sl_dist
                    if pos_lock_stage < 2 and r_now >= cfg.lock2_trigger_r:
                        new_sl = pos_entry - pos_sl_dist * cfg.lock2_sl_r
                        if ci < new_sl and new_sl < pos_sl:
                            pos_sl = new_sl; pos_lock_stage = 2
                    elif pos_lock_stage < 1 and r_now >= cfg.lock1_trigger_r:
                        new_sl = pos_entry - pos_sl_dist * cfg.lock1_sl_r
                        if ci < new_sl and new_sl < pos_sl:
                            pos_sl = new_sl; pos_lock_stage = 1
            # Never arm while in a position
            armed_dir = 0
            continue

        # Cancel armed window if expired or outside allowed time
        if armed_dir != 0 and (i > armed_expire or not allowed_hr_mask[hr] or utc_min >= cfg.eod_flat_utc_min - 15 or (dow == 6 and utc_min >= cfg.friday_cutoff_utc_min)):
            armed_dir = 0

        can_trade = (
            allowed_hr_mask[hr]
            and dow in (2, 3, 4, 5, 6)
            and utc_min < cfg.eod_flat_utc_min - 15
            and not (dow == 6 and utc_min >= cfg.friday_cutoff_utc_min)
            and trades_today < cfg.max_trades_per_day
            and losses_today < cfg.max_losses_per_day
            and (i - last_exit_idx) >= cfg.cooldown_m1_bars
        )
        if not can_trade:
            armed_dir = 0
            continue

        # 4) Layer 1 + Layer 2: Evaluate ONLY on newly closed M5 bar!
        if m5_new[i]:
            atr5 = m5_atr[i]
            e21_15 = m15_e21[i]; e50_15 = m15_e50[i]; e50p_15 = m15_e50p[i]
            slow_15 = m15_e200[i] if cfg.m15_require_ema200 else m15_e150[i]
            if not (math.isnan(atr5) or atr5 <= 0 or math.isnan(e21_15) or math.isnan(e50_15)):
                # Volatility regime guards (skip news freak spikes & dead holidays)
                vol_ok = True
                atr288 = m5_atr288[i]
                if cfg.use_spike_guard and not math.isnan(atr288) and atr288 > 0:
                    vr = atr5 / atr288
                    if vr > cfg.max_vol_ratio or vr < cfg.min_vol_ratio:
                        vol_ok = False
                c5 = m5_c[i]; o5 = m5_o[i]; h5 = m5_h[i]; l5 = m5_l[i]
                rng5 = h5 - l5
                if cfg.use_spike_guard and rng5 > cfg.max_bar_atr_mult * atr5:
                    vol_ok = False
                # Live spread guard
                sp_now = eff_sp_at(i)
                if sp_now > 0.15 * max(atr5, 0.01):
                    vol_ok = False

                if vol_ok and rng5 > 0:
                    # --- LAYER 1: M15 BIAS & REGIME ---
                    bias = 0
                    if cfg.m15_mode == "ema_stack":
                        bull_stack = e21_15 > e50_15 and (not math.isnan(slow_15) and e50_15 > slow_15)
                        bear_stack = e21_15 < e50_15 and (not math.isnan(slow_15) and e50_15 < slow_15)
                    elif cfg.m15_mode == "ema21_50":
                        bull_stack = e21_15 > e50_15
                        bear_stack = e21_15 < e50_15
                    else:
                        bull_stack = e21_15 > e50_15 and ci > e21_15
                        bear_stack = e21_15 < e50_15 and ci < e21_15

                    if cfg.m15_require_ema50_slope and not math.isnan(e50p_15):
                        bull_stack = bull_stack and e50_15 > e50p_15
                        bear_stack = bear_stack and e50_15 < e50p_15

                    pdi = m15_pdi[i]; mdi = m15_mdi[i]; adx = m15_adx[i]
                    if cfg.m15_require_di and not (math.isnan(pdi) or math.isnan(mdi)):
                        bull_stack = bull_stack and pdi > mdi
                        bear_stack = bear_stack and mdi > pdi
                    if cfg.m15_min_adx > 0:
                        adx_ok = (not math.isnan(adx)) and adx >= cfg.m15_min_adx
                        bull_stack = bull_stack and adx_ok
                        bear_stack = bear_stack and adx_ok

                    chp = m15_chop[i]; ker = m15_ker[i]
                    reg_ok = True
                    if cfg.m15_max_chop < 99.0:
                        reg_ok = reg_ok and (not math.isnan(chp)) and chp <= cfg.m15_max_chop
                    if cfg.m15_min_ker > 0.0:
                        reg_ok = reg_ok and (not math.isnan(ker)) and ker >= cfg.m15_min_ker

                    vw = vwap_d[i]
                    if cfg.m15_require_vwap and not math.isnan(vw):
                        bull_stack = bull_stack and c5 > vw
                        bear_stack = bear_stack and c5 < vw

                    if reg_ok:
                        if bull_stack: bias = 1
                        elif bear_stack: bias = -1

                    # --- LAYER 2: M5 SETUP QUALIFICATION ---
                    ph5 = m5_ph[i]; pl5 = m5_pl[i]; po5 = m5_po[i]; pc5 = m5_pc[i]
                    e21_5 = m5_e21[i]
                    body5 = abs(c5 - o5)
                    up_wick = h5 - (c5 if c5 > o5 else o5)
                    lo_wick = (o5 if c5 > o5 else c5) - l5
                    close_pos_bull = (c5 - l5) / rng5
                    close_pos_bear = (h5 - c5) / rng5

                    sig_dir = 0
                    sig_setup = ""
                    sl_ref = 0.0

                    # Setup A: Liquidity Sweep / Trap Reclaim
                    if cfg.use_setup_a and not math.isnan(ph5):
                        lvl_lo_list = []
                        lvl_hi_list = []
                        if cfg.setup_a_levels in ("sw6", "all") and not math.isnan(m5_sw6_lo[i]):
                            lvl_lo_list.append(m5_sw6_lo[i]); lvl_hi_list.append(m5_sw6_hi[i])
                        if cfg.setup_a_levels in ("sw12", "all") and not math.isnan(m5_sw12_lo[i]):
                            lvl_lo_list.append(m5_sw12_lo[i]); lvl_hi_list.append(m5_sw12_hi[i])
                        if cfg.setup_a_levels in ("ash_pdl", "all"):
                            if not math.isnan(asl[i]): lvl_lo_list.append(asl[i])
                            if not math.isnan(ash[i]): lvl_hi_list.append(ash[i])
                            if not math.isnan(pdl[i]): lvl_lo_list.append(pdl[i])
                            if not math.isnan(pdh[i]): lvl_hi_list.append(pdh[i])

                        allow_bull_a = (bias == 1) or (cfg.setup_a_allow_no_bias and cfg.setup_a_levels in ("ash_pdl", "all"))
                        allow_bear_a = (bias == -1) or (cfg.setup_a_allow_no_bias and cfg.setup_a_levels in ("ash_pdl", "all"))

                        if allow_bull_a and close_pos_bull >= cfg.setup_a_min_conv and c5 > o5:
                            for lv in lvl_lo_list:
                                depth = (lv - l5) / atr5
                                if cfg.setup_a_min_depth <= depth <= cfg.setup_a_max_depth and c5 > lv:
                                    sig_dir = 1; sig_setup = "A"; sl_ref = l5 - cfg.sl_buf_atr5 * atr5; break
                        if sig_dir == 0 and allow_bear_a and close_pos_bear >= cfg.setup_a_min_conv and c5 < o5:
                            for hv in lvl_hi_list:
                                depth = (h5 - hv) / atr5
                                if cfg.setup_a_min_depth <= depth <= cfg.setup_a_max_depth and c5 < hv:
                                    sig_dir = -1; sig_setup = "A"; sl_ref = h5 + cfg.sl_buf_atr5 * atr5; break

                    # Setup B: Calm Pullback + Momentum Reclaim
                    if sig_dir == 0 and cfg.use_setup_b and bias != 0 and not math.isnan(e21_5) and not math.isnan(ph5):
                        prng5 = ph5 - pl5
                        pb_calm_ok = (not cfg.setup_b_require_contraction) or (prng5 <= cfg.setup_b_max_pb_range * atr5)
                        if bias == 1 and pb_calm_ok:
                            touched = (pl5 <= e21_5 + cfg.setup_b_pullback_tol * atr5) or (l5 <= e21_5 + cfg.setup_b_pullback_tol * atr5)
                            brk = (c5 > ph5) if cfg.setup_b_break_prior else (c5 > o5 and close_pos_bull >= 0.55)
                            vw_ok = (not cfg.setup_b_require_vwap_m5) or math.isnan(vw) or (c5 > vw)
                            if touched and c5 > o5 and brk and vw_ok:
                                sig_dir = 1; sig_setup = "B"
                                sl_ref = min(l5, pl5) - cfg.sl_buf_atr5 * atr5
                        elif bias == -1 and pb_calm_ok:
                            touched = (ph5 >= e21_5 - cfg.setup_b_pullback_tol * atr5) or (h5 >= e21_5 - cfg.setup_b_pullback_tol * atr5)
                            brk = (c5 < pl5) if cfg.setup_b_break_prior else (c5 < o5 and close_pos_bear >= 0.55)
                            vw_ok = (not cfg.setup_b_require_vwap_m5) or math.isnan(vw) or (c5 < vw)
                            if touched and c5 < o5 and brk and vw_ok:
                                sig_dir = -1; sig_setup = "B"
                                sl_ref = max(h5, ph5) + cfg.sl_buf_atr5 * atr5

                    # Anti-Trap Wick Filter
                    if sig_dir == 1 and cfg.use_wick_trap_filter and up_wick > max(body5, 0.05 * atr5) * cfg.max_opp_wick_body:
                        sig_dir = 0
                    elif sig_dir == -1 and cfg.use_wick_trap_filter and lo_wick > max(body5, 0.05 * atr5) * cfg.max_opp_wick_body:
                        sig_dir = 0

                    # Opposing Liquidity Runway Guard (PDH/ASH for Longs, PDL/ASL for Shorts)
                    if sig_dir == 1 and cfg.use_runway_guard:
                        for obs in (pdh[i], ash[i]):
                            if not math.isnan(obs) and 0 < (obs - c5) < cfg.runway_atr_mult * atr5:
                                sig_dir = 0; break
                    elif sig_dir == -1 and cfg.use_runway_guard:
                        for obs in (pdl[i], asl[i]):
                            if not math.isnan(obs) and 0 < (c5 - obs) < cfg.runway_atr_mult * atr5:
                                sig_dir = 0; break

                    if sig_dir != 0:
                        if cfg.entry_mode == "m5_close":
                            pending_entry = (sig_dir, sig_setup, sl_ref, atr5)
                            armed_dir = 0
                        else:
                            armed_dir = sig_dir
                            armed_setup = sig_setup
                            armed_expire = i + cfg.max_wait_m1
                            armed_stop_ref = sl_ref
                            armed_bar_hi = h5
                            armed_bar_lo = l5
                            armed_bar_c = c5
                            armed_atr5 = atr5
                            armed_retrace_hit = False

        # 5) Layer 3: M1 Precision Sniper Entry
        if armed_dir != 0 and i <= armed_expire and pending_entry is None:
            # Invalidate if price breaches protected M5 stop level before entry
            if (armed_dir == 1 and ci <= armed_stop_ref) or (armed_dir == -1 and ci >= armed_stop_ref):
                armed_dir = 0
            else:
                trigger = False
                bar_rng = armed_bar_hi - armed_bar_lo
                if cfg.entry_mode == "retrace":
                    tgt = armed_bar_c - armed_dir * cfg.retrace_pct * bar_rng
                    if (armed_dir == 1 and lo_ <= tgt) or (armed_dir == -1 and hi_ >= tgt):
                        armed_retrace_hit = True
                    if armed_retrace_hit:
                        if not cfg.m1_require_bull_bar:
                            trigger = True
                        elif armed_dir == 1 and ci > oi and ci > hi[i - 1]:
                            trigger = True
                        elif armed_dir == -1 and ci < oi and ci < lo[i - 1]:
                            trigger = True
                elif cfg.entry_mode == "m1_reclaim_any":
                    tgt = armed_bar_c - armed_dir * cfg.retrace_pct * bar_rng
                    if (armed_dir == 1 and lo_ <= tgt and ci > oi and (ci - lo_) >= 0.55 * max(hi_ - lo_, 1e-9)):
                        trigger = True
                    elif (armed_dir == -1 and hi_ >= tgt and ci < oi and (hi_ - ci) >= 0.55 * max(hi_ - lo_, 1e-9)):
                        trigger = True
                elif cfg.entry_mode == "m1_ema9":
                    e9 = ema9_1[i]
                    if not math.isnan(e9):
                        if armed_dir == 1 and lo_ <= e9 and ci > oi and ci > e9:
                            trigger = True
                        elif armed_dir == -1 and hi_ >= e9 and ci < oi and ci < e9:
                            trigger = True
                elif cfg.entry_mode == "m1_bos":
                    lb = cfg.m1_bos_len
                    if i > lb:
                        if armed_dir == 1:
                            p_lo = float(np.min(lo[i - lb : i]))
                            if lo_ < p_lo and ci > p_lo and ci > oi:
                                trigger = True
                        else:
                            p_hi = float(np.max(hi[i - lb : i]))
                            if hi_ > p_hi and ci < p_hi and ci < oi:
                                trigger = True
                if trigger:
                    sl_use = min(armed_stop_ref, lo_ - cfg.sl_buf_atr5 * armed_atr5 * 0.5) if armed_dir == 1 else max(armed_stop_ref, hi_ + cfg.sl_buf_atr5 * armed_atr5 * 0.5)
                    pending_entry = (armed_dir, armed_setup, sl_use, armed_atr5)
                    armed_dir = 0

    metrics = compute_metrics(trades, cfg.initial_capital, len(trading_days_set), s0, e0)
    return trades, metrics
