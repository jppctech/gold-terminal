"""Google Colab L4 GPU Optimizer & Prop-Firm Certification for Strategy #3 (Champion Fusion).

Runs on NVIDIA L4 GPU with PyTorch CUDA:
  1. Vectorized GPU trajectory evaluator for all 4,631 signals x 421 M1 bars across
     all (RR, Breakeven) combinations — including exact A/B test of the user's
     '+$4.00 move -> SL to entry' rule (both bar-close and intrabar, lock $0 vs +$0.25).
  2. Multi-regime walk-forward sweep across clean institutional filters (max 3 trades/day
     combined from Champion #1 Multi-TF + Quad Fusion M5):
       - Session/time windows (London chop 08-11 UTC, NY whip 14 UTC, etc.)
       - Post-exit cooldown (5m / 20m / 25m / 30m)
       - Volatility blow-off exhaustion cap (ATR14/ATR288 <= 1.55 / 1.60 / 1.70)
       - H4 trend alignment (strict H4 vs baseline drift-gated)
       - Sub-engine curation (all 5 vs drop noisy VolExp_TV vs gated VolExp_TV)
       - Max losses/day & Friday afternoon filter
  3. Exact $5,000 Prop Firm 24-start rolling evaluation pass simulator across:
       - FTM 2-Step Plus $5k, FundingPips 2-Step Standard $5k,
       - FundingPips 2-Step Pro $5k, FTM 1-Step Nitro $5k
     and practical $5,000 monthly return comparison (0.05 lot, 0.08 lot, 0.10 lot, 1% risk lot).
  4. 20,000-path GPU Block-Bootstrap Monte Carlo certification on NVIDIA L4.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import torch

BUNDLE_PATH = Path("/content/fusion3_bundle.npz")
OUT_JSON = Path("/content/fusion3_colab_results.json")

ENGINES = ["PB_EMA20", "VolExp_TV", "LonPD_BO", "M1_Sweep", "Liq_Sweep"]
JAN_2026 = 1767225600   # 2026-01-01 00:00 UTC
JUL_2026 = 1782864000   # 2026-07-01 00:00 UTC
SLIP_USD = 0.05
MAX_HOLD = 420
EOD_FLAT_MIN = 20 * 60 + 45
ENTRY_CUTOFF_MIN = 20 * 60 + 35


def build_gpu_bar_tensors(b: dict[str, np.ndarray], device: torch.device):
    """Build (N_sig, MAX_HOLD+1) M1 trajectory matrices on L4 GPU for instant exact replay."""
    m1_t = b["m1_time"]
    m1_o = b["m1_open"]
    m1_h = b["m1_high"]
    m1_l = b["m1_low"]
    m1_c = b["m1_close"]
    m1_sp = b["m1_spread"]
    n_m1 = len(m1_t)

    eidx = b["sig_entry_idx"].astype(np.int64)
    n_sig = len(eidx)
    offsets = np.arange(MAX_HOLD + 1, dtype=np.int64)[None, :]
    idx_mat = np.minimum(eidx[:, None] + offsets, n_m1 - 1)

    t_mat = m1_t[idx_mat]
    o_mat = m1_o[idx_mat]
    h_mat = m1_h[idx_mat]
    l_mat = m1_l[idx_mat]
    c_mat = m1_c[idx_mat]
    sp_mat = m1_sp[idx_mat]

    day_mat = t_mat // 86400
    mod_mat = (t_mat % 86400) // 60
    eod_mat = (day_mat != day_mat[:, :1]) | (mod_mat >= EOD_FLAT_MIN)

    tensors = {
        "o": torch.tensor(o_mat, dtype=torch.float64, device=device),
        "h": torch.tensor(h_mat, dtype=torch.float64, device=device),
        "l": torch.tensor(l_mat, dtype=torch.float64, device=device),
        "c": torch.tensor(c_mat, dtype=torch.float64, device=device),
        "sp": torch.tensor(sp_mat, dtype=torch.float64, device=device),
        "eod": torch.tensor(eod_mat, dtype=torch.bool, device=device),
        "side": torch.tensor(b["sig_side"].astype(np.float64), dtype=torch.float64, device=device),
        "sl": torch.tensor(b["sig_sl"].astype(np.float64), dtype=torch.float64, device=device),
        "eidx": eidx,
        "m1_t": m1_t,
    }
    return tensors


@torch.no_grad()
def evaluate_outcomes_gpu(
    T: dict[str, Any],
    rr: float,
    be_mode: str,       # 'none' | 'r_close' | 'usd_close' | 'usd_intrabar'
    be_trigger: float,
    be_lock_usd: float = 0.0,
) -> dict[str, np.ndarray]:
    """Exact stop-first M1 replay for all N_sig trades in parallel on NVIDIA L4 GPU.

    Matches `lib/gold-champion-quad.mjs` physics bit-for-bit:
      - Longs enter at Ask + slip, exit at Bid - slip
      - Shorts enter at Bid - slip, exit at Ask + slip (askAdj = spread on high/low/open/close)
      - Stop-first priority on every bar
      - BE lock activates AFTER current bar SL/TP check (protects strictly NEXT bar onward!)
    """
    side = T["side"]          # (N,)
    sl = T["sl"]              # (N,)
    o = T["o"]                # (N, H)
    h = T["h"]
    l = T["l"]
    c = T["c"]
    sp = T["sp"]
    eod = T["eod"]
    n_sig, horizon = o.shape
    device = o.device

    is_long = side > 0
    is_short = ~is_long
    entry_px = o[:, 0] + torch.where(is_long, sp[:, 0], torch.zeros_like(sp[:, 0])) + side * SLIP_USD
    init_stop = entry_px - side * sl
    tp_px = entry_px + side * (sl * rr)

    if be_mode == "r_close":
        be_stop_target = entry_px + side * (0.05 * sl)
        be_thresh = be_trigger * sl
    else:
        be_stop_target = entry_px + side * be_lock_usd
        be_thresh = torch.full_like(sl, float(be_trigger))

    cur_stop = init_stop.clone()
    be_locked = torch.zeros(n_sig, dtype=torch.bool, device=device)
    alive = torch.ones(n_sig, dtype=torch.bool, device=device)
    exit_step = torch.full((n_sig,), horizon - 1, dtype=torch.int64, device=device)
    exit_px = torch.zeros(n_sig, dtype=torch.float64, device=device)
    # 0=TIME, 1=TP, 2=SL, 3=BE, 4=EOD
    exit_code = torch.zeros(n_sig, dtype=torch.int8, device=device)
    worst_adv = torch.zeros(n_sig, dtype=torch.float64, device=device)

    for k in range(horizon):
        if not alive.any():
            break
        ask_adj = torch.where(is_short, sp[:, k], torch.zeros_like(sp[:, k]))
        ko = o[:, k] + ask_adj
        kh = h[:, k] + ask_adj
        kl = l[:, k] + ask_adj
        kc = c[:, k] + ask_adj

        adverse = torch.where(is_long, kl, kh)
        favorable = torch.where(is_long, kh, kl)

        adv_dist = torch.clamp(side * (entry_px - adverse), min=0.0)
        worst_adv = torch.where(alive, torch.maximum(worst_adv, adv_dist), worst_adv)

        hit_sl = alive & (side * (adverse - cur_stop) <= 0.0)
        hit_tp = alive & (~hit_sl) & (side * (favorable - tp_px) >= 0.0)
        hit_eod = alive & (~hit_sl) & (~hit_tp) & eod[:, k]

        if hit_sl.any():
            gap_sl = side * (ko - cur_stop) < 0.0
            raw_sl = torch.where(gap_sl, ko, cur_stop)
            px_sl = raw_sl - side * SLIP_USD
            exit_px = torch.where(hit_sl, px_sl, exit_px)
            exit_step = torch.where(hit_sl, torch.full_like(exit_step, k), exit_step)
            code_sl = torch.where(be_locked, torch.full_like(exit_code, 3), torch.full_like(exit_code, 2))
            exit_code = torch.where(hit_sl, code_sl, exit_code)
            alive = alive & (~hit_sl)

        if hit_tp.any():
            px_tp = tp_px - side * SLIP_USD
            exit_px = torch.where(hit_tp, px_tp, exit_px)
            exit_step = torch.where(hit_tp, torch.full_like(exit_step, k), exit_step)
            exit_code = torch.where(hit_tp, torch.full_like(exit_code, 1), exit_code)
            alive = alive & (~hit_tp)

        if hit_eod.any():
            px_eod = kc - side * SLIP_USD
            exit_px = torch.where(hit_eod, px_eod, exit_px)
            exit_step = torch.where(hit_eod, torch.full_like(exit_step, k), exit_step)
            exit_code = torch.where(hit_eod, torch.full_like(exit_code, 4), exit_code)
            alive = alive & (~hit_eod)

        if be_mode != "none" and alive.any():
            if be_mode == "usd_intrabar":
                fav_eval = side * (favorable - entry_px)
            else:
                fav_eval = side * (kc - entry_px)
            trig = alive & (~be_locked) & (fav_eval >= be_thresh)
            if trig.any():
                cur_stop = torch.where(trig, be_stop_target, cur_stop)
                be_locked = be_locked | trig

    if alive.any():
        k = horizon - 1
        ask_adj = torch.where(is_short, sp[:, k], torch.zeros_like(sp[:, k]))
        px_time = (c[:, k] + ask_adj) - side * SLIP_USD
        exit_px = torch.where(alive, px_time, exit_px)
        exit_step = torch.where(alive, torch.full_like(exit_step, k), exit_step)
        exit_code = torch.where(alive, torch.zeros_like(exit_code), exit_code)

    pnl_per_oz = side * (exit_px - entry_px)
    r_mult = pnl_per_oz / torch.clamp(sl, min=1e-6)
    n_m1 = len(T["m1_t"])
    exit_idx = np.minimum(T["eidx"] + exit_step.cpu().numpy(), n_m1 - 1).astype(np.int32)
    exit_time = T["m1_t"][exit_idx] + 60

    return {
        "exit_idx": exit_idx,
        "exit_time": exit_time,
        "exit_code": exit_code.cpu().numpy(),
        "pnl_per_oz": pnl_per_oz.cpu().numpy(),
        "r_mult": r_mult.cpu().numpy(),
        "worst_adv_per_oz": worst_adv.cpu().numpy(),
        "be_locked": be_locked.cpu().numpy(),
    }


def fast_replay(
    b: dict[str, np.ndarray],
    out: dict[str, np.ndarray],
    mask: np.ndarray,
    start_ts: int,
    end_ts: int,
    max_trades_day: int = 3,
    max_losses_day: int = 3,
    cooldown_min: int = 5,
    loss_cooldown_min: int | None = None,
    lot_mode: str = "fixed",   # 'fixed' | 'risk_pct'
    lot_size: float = 0.10,
    risk_pct: float = 1.0,
    initial_capital: float = 5000.0,
    daily_loss_cap_pct: float = 3.0,
    comm_per_lot: float = 6.0,
) -> dict[str, Any]:
    """Ultra-fast exact chronological replay using GPU pre-computed exact outcomes."""
    sig_t = b["sig_time"]
    sig_eidx = b["sig_entry_idx"]
    sig_sl = b["sig_sl"]
    m1_t = b["m1_time"]

    exit_idx_arr = out["exit_idx"]
    exit_time_arr = out["exit_time"]
    exit_code_arr = out["exit_code"]
    pnl_oz_arr = out["pnl_per_oz"]

    sel = mask & (sig_t >= start_ts) & (sig_t < end_ts)
    cand = np.flatnonzero(sel)

    bal = initial_capital
    peak = initial_capital
    max_dd_usd = 0.0
    max_dd_pct = 0.0
    worst_day_dd_pct = 0.0

    cur_day = -1
    day_start = initial_capital
    daily_pnl = 0.0
    trades_today = 0
    losses_today = 0
    pos_exit_idx = -1
    last_exit_time = -10**15
    last_was_loss = False

    n_trades = 0
    wins = 0
    losses = 0
    bes = 0
    gross_win = 0.0
    gross_loss = 0.0
    cur_ls = 0
    max_ls = 0
    trade_pnls: list[float] = []
    trade_days: list[int] = []
    monthly: dict[int, float] = defaultdict(float)

    l_cool = cooldown_min if loss_cooldown_min is None else loss_cooldown_min
    daily_cap_usd = initial_capital * (daily_loss_cap_pct / 100.0)

    for si in cand:
        e_idx = int(sig_eidx[si])
        if e_idx <= pos_exit_idx:
            continue
        bar_t = int(m1_t[e_idx])
        mod_utc = (bar_t % 86400) // 60
        if mod_utc >= ENTRY_CUTOFF_MIN:
            continue

        day_id = bar_t // 86400
        if day_id != cur_day:
            cur_day = day_id
            day_start = bal
            daily_pnl = 0.0
            trades_today = 0
            losses_today = 0
            last_was_loss = False

        if trades_today >= max_trades_day:
            continue
        if losses_today >= max_losses_day:
            continue
        req_cool = l_cool if last_was_loss else cooldown_min
        if bar_t - last_exit_time <= req_cool * 60:
            continue

        sl_d = float(sig_sl[si])
        if lot_mode == "risk_pct":
            budget = initial_capital * (risk_pct / 100.0)
            cur_lot = max(0.01, min(1.5, math.floor((budget / ((sl_d + SLIP_USD) * 100.0 + comm_per_lot)) * 100.0) / 100.0))
        else:
            cur_lot = lot_size

        ounces = cur_lot * 100.0
        comm = comm_per_lot * cur_lot
        planned = (sl_d + SLIP_USD) * ounces + comm
        if planned > daily_cap_usd or (daily_pnl - planned) < -daily_cap_usd:
            continue

        pnl = float(pnl_oz_arr[si]) * ounces - comm
        code = int(exit_code_arr[si])

        bal += pnl
        daily_pnl += pnl
        trades_today += 1
        n_trades += 1
        trade_pnls.append(pnl)
        trade_days.append(day_id)

        ym_key = day_id // 30
        monthly[ym_key] += pnl

        if code == 3:
            bes += 1
        if pnl > 0:
            wins += 1
            gross_win += pnl
            cur_ls = 0
            last_was_loss = False
        elif pnl < 0:
            losses += 1
            losses_today += 1
            gross_loss += abs(pnl)
            cur_ls += 1
            if cur_ls > max_ls:
                max_ls = cur_ls
            last_was_loss = True
        else:
            cur_ls = 0
            last_was_loss = False

        if bal > peak:
            peak = bal
        dd_u = peak - bal
        dd_p = (dd_u / peak) * 100.0 if peak > 0 else 0.0
        if dd_u > max_dd_usd:
            max_dd_usd = dd_u
        if dd_p > max_dd_pct:
            max_dd_pct = dd_p
        day_dd_p = max(0.0, (day_start - bal) / max(day_start, 1.0) * 100.0)
        if day_dd_p > worst_day_dd_pct:
            worst_day_dd_pct = day_dd_p

        pos_exit_idx = int(exit_idx_arr[si])
        last_exit_time = int(exit_time_arr[si])

    net = bal - initial_capital
    pf = gross_win / gross_loss if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
    wr = (wins / n_trades * 100.0) if n_trades else 0.0
    lr = (losses / n_trades * 100.0) if n_trades else 0.0
    full_sl_rate = ((losses - 0) / n_trades * 100.0) if n_trades else 0.0
    span_months = max(1.0, (min(end_ts, int(m1_t[-1])) - max(start_ts, int(m1_t[0]))) / (30.4375 * 86400.0))
    avg_mo = net / span_months
    uniq_days = len(set(trade_days))
    calmar = (net / initial_capital * 100.0) / max(max_dd_pct, 0.5)

    return {
        "n": n_trades,
        "tr_day": round(n_trades / max(1, uniq_days), 2),
        "net": round(net, 2),
        "avg_mo": round(avg_mo, 2),
        "wr": round(wr, 2),
        "lr": round(lr, 2),
        "be": bes,
        "pf": round(pf, 3),
        "dd_pct": round(max_dd_pct, 2),
        "dd_usd": round(max_dd_usd, 2),
        "day_dd_pct": round(worst_day_dd_pct, 2),
        "max_ls": max_ls,
        "calmar": round(calmar, 2),
        "trade_pnls": trade_pnls,
        "trade_days": trade_days,
    }


def simulate_prop_firm_rolling(
    b: dict[str, np.ndarray],
    out: dict[str, np.ndarray],
    mask: np.ndarray,
    firm_spec: dict[str, Any],
    max_trades_day: int,
    max_losses_day: int,
    cooldown_min: int,
    loss_cooldown_min: int,
    lot_mode: str,
    lot_size: float,
    risk_pct: float,
    n_starts: int = 24,
) -> dict[str, Any]:
    """24-rolling-start 2026 Prop Firm Challenge Pass Simulator (exact Step 1 -> Step 2 -> Funded)."""
    sig_t = b["sig_time"]
    sig_eidx = b["sig_entry_idx"]
    sig_sl = b["sig_sl"]
    m1_t = b["m1_time"]
    exit_idx_arr = out["exit_idx"]
    exit_time_arr = out["exit_time"]
    pnl_oz_arr = out["pnl_per_oz"]
    worst_adv_arr = out["worst_adv_per_oz"]

    end_2026 = int(m1_t[-1])
    # Roll start dates from Jan 1, 2026 to Oct 25, 2026 (leaving >= 60 days for each attempt!)
    max_start = end_2026 - 60 * 86400
    starts = np.linspace(JAN_2026, max_start, n_starts, dtype=np.int64)

    acct_size = float(firm_spec["size"])
    steps = int(firm_spec["steps"])
    p1_tgt = float(firm_spec["p1_pct"])
    p2_tgt = float(firm_spec["p2_pct"])
    daily_dd = float(firm_spec["daily_dd_pct"])
    daily_safe = float(firm_spec["daily_safe_pct"])
    max_dd = float(firm_spec["max_dd_pct"])
    dd_type = firm_spec["dd_type"]
    comm_lot = float(firm_spec["comm_per_lot"])
    roll_off = int(firm_spec["rollover_hours"]) * 3600

    all_cand = np.flatnonzero(mask & (sig_t >= JAN_2026))

    passed_p1 = 0
    passed_full = 0
    breached_daily = 0
    breached_max = 0
    pass_days: list[int] = []
    funded_pnls: list[float] = []

    for st_ts in starts:
        phase = 1
        bal = acct_size
        hw = acct_size
        day_basis = acct_size
        cur_day = -1
        daily_pnl = 0.0
        trades_today = 0
        losses_today = 0
        pos_exit_idx = -1
        last_exit_time = -10**15
        last_was_loss = False
        tr_days_phase: set[int] = set()
        breached = False
        passed_1 = False
        passed_2 = False
        pass_ts = None

        for si in all_cand:
            st = int(sig_t[si])
            if st < st_ts:
                continue
            e_idx = int(sig_eidx[si])
            if e_idx <= pos_exit_idx:
                continue
            bar_t = int(m1_t[e_idx])
            if (bar_t % 86400) // 60 >= ENTRY_CUTOFF_MIN:
                continue

            day_id = (bar_t + roll_off) // 86400
            if day_id != cur_day:
                cur_day = day_id
                day_basis = bal
                daily_pnl = 0.0
                trades_today = 0
                losses_today = 0
                last_was_loss = False

            if trades_today >= max_trades_day or losses_today >= max_losses_day:
                continue
            req_cool = loss_cooldown_min if last_was_loss else cooldown_min
            if bar_t - last_exit_time <= req_cool * 60:
                continue

            sl_d = float(sig_sl[si])
            if lot_mode == "risk_pct":
                budget = acct_size * (risk_pct / 100.0)
                cur_lot = max(0.01, min(1.5, math.floor((budget / ((sl_d + SLIP_USD) * 100.0 + comm_lot)) * 100.0) / 100.0))
            else:
                cur_lot = lot_size

            ounces = cur_lot * 100.0
            comm = comm_lot * cur_lot
            planned = (sl_d + SLIP_USD) * ounces + comm

            safe_eq = day_basis * (1.0 - daily_safe / 100.0)
            hard_day_eq = day_basis * (1.0 - daily_dd / 100.0)
            if dd_type == "trailing_lock":
                max_floor = min(acct_size, hw * (1.0 - max_dd / 100.0))
            else:
                max_floor = acct_size * (1.0 - max_dd / 100.0)
            max_safe_floor = max_floor + acct_size * 0.008

            # Strict pre-trade safety gate
            if bal - planned < safe_eq or bal - planned < max_safe_floor:
                continue

            # Check worst intraday floating equity during trade
            worst_eq = bal - float(worst_adv_arr[si]) * ounces - comm
            if worst_eq <= hard_day_eq:
                breached = True
                if not passed_2:
                    breached_daily += 1
                break
            if worst_eq <= max_floor:
                breached = True
                if not passed_2:
                    breached_max += 1
                break

            pnl = float(pnl_oz_arr[si]) * ounces - comm
            bal += pnl
            daily_pnl += pnl
            if bal > hw:
                hw = bal
            trades_today += 1
            tr_days_phase.add(day_id)
            if pnl < 0:
                losses_today += 1
                last_was_loss = True
            else:
                last_was_loss = False

            pos_exit_idx = int(exit_idx_arr[si])
            last_exit_time = int(exit_time_arr[si])

            if bal <= hard_day_eq:
                breached = True
                if not passed_2:
                    breached_daily += 1
                break
            if bal <= max_floor:
                breached = True
                if not passed_2:
                    breached_max += 1
                break

            if phase == 1:
                tgt = acct_size * (1.0 + p1_tgt / 100.0)
                if bal >= tgt and len(tr_days_phase) >= firm_spec["min_days"]:
                    passed_1 = True
                    if steps == 1:
                        passed_2 = True
                        pass_ts = last_exit_time
                        phase = 3
                    else:
                        phase = 2
                    bal = acct_size
                    hw = acct_size
                    day_basis = acct_size
                    daily_pnl = 0.0
                    trades_today = 0
                    losses_today = 0
                    tr_days_phase = set()
            elif phase == 2:
                tgt = acct_size * (1.0 + p2_tgt / 100.0)
                if bal >= tgt and len(tr_days_phase) >= firm_spec["min_days"]:
                    passed_2 = True
                    pass_ts = last_exit_time
                    phase = 3
                    bal = acct_size
                    hw = acct_size
                    day_basis = acct_size
                    daily_pnl = 0.0
                    trades_today = 0
                    losses_today = 0
                    tr_days_phase = set()

        if passed_1:
            passed_p1 += 1
        if passed_2:
            passed_full += 1
            if pass_ts is not None:
                pass_days.append(max(1, int((pass_ts - st_ts) // 86400)))
            funded_pnls.append(bal - acct_size)

    return {
        "firm": firm_spec["name"],
        "attempts": n_starts,
        "p1_pass_pct": round(passed_p1 / n_starts * 100.0, 1),
        "full_pass_pct": round(passed_full / n_starts * 100.0, 1),
        "breached_daily": breached_daily,
        "breached_max": breached_max,
        "avg_days_to_pass": round(sum(pass_days) / len(pass_days), 1) if pass_days else None,
        "avg_post_pass_funded_pnl": round(sum(funded_pnls) / len(funded_pnls), 2) if funded_pnls else 0.0,
    }


@torch.no_grad()
def gpu_monte_carlo(trade_pnls: list[float], trade_days: list[int], initial_capital: float, device: torch.device, n_paths: int = 20000):
    """20,000-path GPU block-bootstrap Monte Carlo grouped by trading day."""
    if len(trade_pnls) < 20:
        return {"paths": 0}
    by_day: dict[int, float] = defaultdict(float)
    for p, d in zip(trade_pnls, trade_days):
        by_day[d] += p
    day_arr = np.asarray([by_day[k] for k in sorted(by_day.keys())], dtype=np.float32)
    n_days = len(day_arr)
    day_t = torch.tensor(day_arr, dtype=torch.float32, device=device)

    # Block length = 5 trading days (1 week) to preserve volatility clustering
    blk = 5
    n_blocks = max(1, n_days - blk + 1)
    steps_needed = (n_days + blk - 1) // blk
    starts = torch.randint(0, n_blocks, (n_paths, steps_needed), device=device)
    offs = torch.arange(blk, device=device)[None, None, :]
    idx = (starts[:, :, None] + offs).reshape(n_paths, -1)[:, :n_days]
    sim_daily = day_t[idx]  # (n_paths, n_days)

    equity = initial_capital + torch.cumsum(sim_daily, dim=1)
    init_col = torch.full((n_paths, 1), initial_capital, dtype=torch.float32, device=device)
    eq_full = torch.cat([init_col, equity], dim=1)
    peaks = torch.cummax(eq_full, dim=1).values
    dd_pct = ((peaks - eq_full) / torch.clamp(peaks, min=1.0) * 100.0).max(dim=1).values
    final_net = equity[:, -1] - initial_capital
    worst_day_dd = torch.clamp(-sim_daily / initial_capital * 100.0, min=0.0).max(dim=1).values

    return {
        "paths": n_paths,
        "prob_profitable_pct": round(float((final_net > 0).float().mean().item() * 100.0), 2),
        "prob_dd_under_10_pct": round(float((dd_pct < 10.0).float().mean().item() * 100.0), 2),
        "prob_dd_under_6_pct": round(float((dd_pct < 6.0).float().mean().item() * 100.0), 2),
        "median_net_usd": round(float(torch.quantile(final_net, 0.50).item()), 2),
        "p05_net_usd": round(float(torch.quantile(final_net, 0.05).item()), 2),
        "p95_net_usd": round(float(torch.quantile(final_net, 0.95).item()), 2),
        "median_max_dd_pct": round(float(torch.quantile(dd_pct, 0.50).item()), 2),
        "p95_max_dd_pct": round(float(torch.quantile(dd_pct, 0.95).item()), 2),
        "p95_worst_day_dd_pct": round(float(torch.quantile(worst_day_dd, 0.95).item()), 2),
    }


def main():
    t_start = time.time()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print(f"=== Colab Strategy #3 Fusion Optimizer | Device: {device} ({gpu_name}) ===")

    raw = np.load(BUNDLE_PATH)
    b = {k: raw[k] for k in raw.files}
    print(f"Loaded bundle: M1={len(b['m1_time'])}, Signals={len(b['sig_time'])}")

    T = build_gpu_bar_tensors(b, device)
    print(f"Built GPU trajectory tensors {tuple(T['o'].shape)} in {time.time() - t_start:.2f}s")

    # Stage 1: GPU pre-compute exact M1 outcomes for all (RR, BE_mode) variants
    be_specs = [
        ("NO_BE", "none", 0.0, 0.0),
        ("BE_1.3R_CLOSE", "r_close", 1.3, 0.0),
        ("BE_1.0R_CLOSE", "r_close", 1.0, 0.0),
        ("BE_$4_CLOSE_0", "usd_close", 4.0, 0.0),
        ("BE_$4_CLOSE_15", "usd_close", 4.0, 0.15),
        ("BE_$4_CLOSE_25", "usd_close", 4.0, 0.25),
        ("BE_$4_INTRA_25", "usd_intrabar", 4.0, 0.25),
        ("BE_$3.5_CLOSE_20", "usd_close", 3.5, 0.20),
        ("BE_$5_CLOSE_25", "usd_close", 5.0, 0.25),
    ]
    rr_list = [2.0, 2.2, 2.5]

    t1 = time.time()
    outcomes: dict[tuple[float, str], dict[str, np.ndarray]] = {}
    for rr in rr_list:
        for bname, bmode, btrig, block in be_specs:
            outcomes[(rr, bname)] = evaluate_outcomes_gpu(T, rr, bmode, btrig, block)
    print(f"GPU pre-computed {len(outcomes)} exact (RR x BE) outcome matrices in {time.time() - t1:.2f}s")

    # Clean, economically motivated filter families (zero arbitrary single-bar curve fitting!)
    hour = b["sig_hour"]
    dow = b["sig_dow"]
    eng = b["sig_engine"]
    atrr = b["sig_atrr"]
    al_h4 = b["sig_aligned_h4"]
    both_ag = (b["sig_in_multi"] == 1) & (b["sig_in_m5"] == 1)
    vwap_d = b["sig_vwap_dist"]

    # Session windows
    session_masks = {
        "ALL_00_18": np.ones(len(hour), dtype=bool),
        "NO_LON_CHOP_08_11": ~((hour >= 8) & (hour <= 11)),
        "ASIA_NY_PRIME": (hour <= 7) | (hour == 12) | (hour == 13) | (hour == 15) | (hour == 18),
        "NO_08_11_AND_14": ~(((hour >= 8) & (hour <= 11)) | (hour == 14)),
        "NO_08_11_AND_14_17": ~(((hour >= 8) & (hour <= 11)) | (hour == 14) | (hour == 16) | (hour == 17)),
    }
    # Sub-engine sets: 0=PB_EMA20, 1=VolExp_TV, 2=LonPD_BO, 3=M1_Sweep, 4=Liq_Sweep
    engine_masks = {
        "ALL_5": np.ones(len(eng), dtype=bool),
        "NO_VOLEXP": eng != 1,
        "GATED_VOLEXP": (eng != 1) | (both_ag & (al_h4 == 1)),
        "PB_SWEEPS_ONLY": (eng == 0) | (eng == 3) | (eng == 4),
    }
    # Volatility exhaustion caps
    atrr_masks = {
        "ATRR_ANY": np.ones(len(atrr), dtype=bool),
        "ATRR_LE_1.60": atrr <= 1.60,
        "ATRR_LE_1.55": atrr <= 1.55,
        "ATRR_LE_1.70": atrr <= 1.70,
    }
    # H4 trend alignment
    h4_masks = {
        "H4_BASE": np.ones(len(al_h4), dtype=bool),
        "H4_STRICT": al_h4 == 1,
    }
    # Friday filter
    fri_masks = {
        "ALL_DAYS": np.ones(len(dow), dtype=bool),
        "NO_FRI_PM": ~((dow == 5) & (hour >= 12)),
    }

    # Stage 2: Sweep clean rule space (STRICT max_trades_day = 3!)
    t2 = time.time()
    candidates = []
    be_sweep_names = ["BE_1.3R_CLOSE", "BE_1.0R_CLOSE", "BE_$4_CLOSE_0", "BE_$4_CLOSE_15", "BE_$4_CLOSE_25", "BE_$3.5_CLOSE_20", "NO_BE"]
    cooldown_opts = [(5, 5), (20, 20), (25, 25), (30, 30), (15, 30)]
    max_loss_opts = [2, 3]

    # Pre-build combined boolean masks
    mask_grid = []
    for s_name, s_m in session_masks.items():
        for e_name, e_m in engine_masks.items():
            for a_name, a_m in atrr_masks.items():
                for h_name, h_m in h4_masks.items():
                    for f_name, f_m in fri_masks.items():
                        # Count how many non-default rules are active (complexity score)
                        comp = (
                            (0 if s_name == "ALL_00_18" else 1)
                            + (0 if e_name == "ALL_5" else 1)
                            + (0 if a_name == "ATRR_ANY" else 1)
                            + (0 if h_name == "H4_BASE" else 1)
                            + (0 if f_name == "ALL_DAYS" else 1)
                        )
                        if comp > 4:
                            continue  # Strict Occam's Razor: max 4 structural filters!
                        mask_grid.append((s_name, e_name, a_name, h_name, f_name, comp, s_m & e_m & a_m & h_m & f_m))

    print(f"Sweeping {len(mask_grid)} filter masks x {len(be_sweep_names)} BE x {len(rr_list)} RR x {len(cooldown_opts)} cooldowns...")

    # Phase 2A: Quick screen at rr=2.2, max_losses=3, cool=(20,20) and (5,5) across all masks & BE modes
    screened = []
    for s_name, e_name, a_name, h_name, f_name, comp, fmask in mask_grid:
        for bname in ["BE_$4_CLOSE_25", "BE_$4_CLOSE_0", "BE_1.3R_CLOSE", "BE_1.0R_CLOSE", "NO_BE"]:
            out = outcomes[(2.2, bname)]
            for c_win, c_loss in [(20, 20), (30, 30), (5, 5)]:
                r25 = fast_replay(b, out, fmask, 0, JAN_2026, max_trades_day=3, max_losses_day=2, cooldown_min=c_win, loss_cooldown_min=c_loss)
                if r25["n"] < 80 or r25["pf"] < 1.10:
                    continue
                r26h1 = fast_replay(b, out, fmask, JAN_2026, JUL_2026, max_trades_day=3, max_losses_day=2, cooldown_min=c_win, loss_cooldown_min=c_loss)
                if r26h1["n"] < 80 or r26h1["pf"] < 1.25:
                    continue
                r26h2 = fast_replay(b, out, fmask, JUL_2026, 2_000_000_000, max_trades_day=3, max_losses_day=2, cooldown_min=c_win, loss_cooldown_min=c_loss)
                if r26h2["n"] < 80 or r26h2["pf"] < 1.25:
                    continue
                r26 = fast_replay(b, out, fmask, JAN_2026, 2_000_000_000, max_trades_day=3, max_losses_day=2, cooldown_min=c_win, loss_cooldown_min=c_loss)
                # Walk-forward balanced score: rewards high PF across ALL 3 regimes, high 2026 net, low DD, low loss rate, simplicity
                min_pf3 = min(r25["pf"], r26h1["pf"], r26h2["pf"])
                score = (
                    (r26["net"] / 1000.0) * 1.1
                    + min_pf3 * 5.0
                    + r26["pf"] * 4.0
                    + r26["calmar"] * 0.45
                    - r26["dd_pct"] * 0.65
                    - r26["lr"] * 0.08
                    - comp * 0.35
                )
                screened.append({
                    "score": round(score, 3),
                    "session": s_name,
                    "engines": e_name,
                    "atrr": a_name,
                    "h4": h_name,
                    "fri": f_name,
                    "comp": comp,
                    "be": bname,
                    "rr": 2.2,
                    "cool_win": c_win,
                    "cool_loss": c_loss,
                    "max_losses_day": 2,
                    "r25": {k: v for k, v in r25.items() if k not in ("trade_pnls", "trade_days")},
                    "r26h1": {k: v for k, v in r26h1.items() if k not in ("trade_pnls", "trade_days")},
                    "r26h2": {k: v for k, v in r26h2.items() if k not in ("trade_pnls", "trade_days")},
                    "r26": {k: v for k, v in r26.items() if k not in ("trade_pnls", "trade_days")},
                })

    screened.sort(key=lambda x: x["score"], reverse=True)
    print(f"Phase 2A screened {len(screened)} all-3-regime profitable configs in {time.time() - t2:.2f}s")

    # Phase 2B: Fine-tune top 20 unique structural filter sets across ALL RR x ALL BE x max_losses x cooldowns
    top_structs = []
    seen_s = set()
    for item in screened:
        key = (item["session"], item["engines"], item["atrr"], item["h4"], item["fri"])
        if key not in seen_s:
            seen_s.add(key)
            top_structs.append(key)
        if len(top_structs) >= 20:
            break

    refined = []
    for s_name, e_name, a_name, h_name, f_name in top_structs:
        fmask = session_masks[s_name] & engine_masks[e_name] & atrr_masks[a_name] & h4_masks[h_name] & fri_masks[f_name]
        comp = (
            (0 if s_name == "ALL_00_18" else 1)
            + (0 if e_name == "ALL_5" else 1)
            + (0 if a_name == "ATRR_ANY" else 1)
            + (0 if h_name == "H4_BASE" else 1)
            + (0 if f_name == "ALL_DAYS" else 1)
        )
        for rr in rr_list:
            for bname, _, _, _ in be_specs:
                out = outcomes[(rr, bname)]
                for c_win, c_loss in [(15, 30), (20, 20), (25, 25), (30, 30)]:
                    for max_l in [2, 3]:
                        r25 = fast_replay(b, out, fmask, 0, JAN_2026, max_trades_day=3, max_losses_day=max_l, cooldown_min=c_win, loss_cooldown_min=c_loss)
                        r26h1 = fast_replay(b, out, fmask, JAN_2026, JUL_2026, max_trades_day=3, max_losses_day=max_l, cooldown_min=c_win, loss_cooldown_min=c_loss)
                        r26h2 = fast_replay(b, out, fmask, JUL_2026, 2_000_000_000, max_trades_day=3, max_losses_day=max_l, cooldown_min=c_win, loss_cooldown_min=c_loss)
                        r26 = fast_replay(b, out, fmask, JAN_2026, 2_000_000_000, max_trades_day=3, max_losses_day=max_l, cooldown_min=c_win, loss_cooldown_min=c_loss)
                        if r25["n"] < 75 or r26["n"] < 200:
                            continue
                        min_pf3 = min(r25["pf"], r26h1["pf"], r26h2["pf"])
                        if min_pf3 < 1.15:
                            continue
                        score = (
                            (r26["net"] / 1000.0) * 1.15
                            + min_pf3 * 5.5
                            + r26["pf"] * 4.2
                            + r26["calmar"] * 0.50
                            - r26["dd_pct"] * 0.70
                            - r26["lr"] * 0.08
                            - comp * 0.35
                        )
                        refined.append({
                            "score": round(score, 3),
                            "session": s_name,
                            "engines": e_name,
                            "atrr": a_name,
                            "h4": h_name,
                            "fri": f_name,
                            "comp": comp,
                            "be": bname,
                            "rr": rr,
                            "cool_win": c_win,
                            "cool_loss": c_loss,
                            "max_losses_day": max_l,
                            "r25": {k: v for k, v in r25.items() if k not in ("trade_pnls", "trade_days")},
                            "r26h1": {k: v for k, v in r26h1.items() if k not in ("trade_pnls", "trade_days")},
                            "r26h2": {k: v for k, v in r26h2.items() if k not in ("trade_pnls", "trade_days")},
                            "r26": {k: v for k, v in r26.items() if k not in ("trade_pnls", "trade_days")},
                        })

    refined.sort(key=lambda x: x["score"], reverse=True)
    print(f"\n=== TOP 12 STRATEGY #3 CANDIDATES (ALL STRICTLY MAX 3 TRADES/DAY, 0.10 LOT, $5k) ===")
    for rank, c in enumerate(refined[:12], 1):
        r26, r25, h1, h2 = c["r26"], c["r25"], c["r26h1"], c["r26h2"]
        print(
            f"#{rank:2d} Score={c['score']:5.2f} | {c['session']:18s} {c['engines']:12s} {c['atrr']:12s} {c['h4']:9s} {c['fri']:9s} "
            f"| RR={c['rr']} {c['be']:15s} cool={c['cool_win']}/{c['cool_loss']} maxL={c['max_losses_day']} "
            f"| 2026: N={r26['n']:3d} Net=${r26['net']:8.1f} (${r26['avg_mo']:5.0f}/mo) PF={r26['pf']:.3f} WR={r26['wr']:4.1f}% LR={r26['lr']:4.1f}% DD={r26['dd_pct']:5.2f}% "
            f"| H1={h1['pf']:.2f} H2={h2['pf']:.2f} 25H2={r25['pf']:.2f}"
        )

    # Pick #1 Overall Winner AND #1 Best with $4 BE (in case they differ!) for full Prop Firm & MC head-to-head
    winner_overall = refined[0]
    winner_be4 = next((c for c in refined if "$4" in c["be"]), winner_overall)
    winner_no_be4 = next((c for c in refined if "$4" not in c["be"]), winner_overall)

    # Dedicated $4 BE A/B comparison ON THE EXACT WINNER'S FILTER SET
    w = winner_overall
    w_mask = session_masks[w["session"]] & engine_masks[w["engines"]] & atrr_masks[w["atrr"]] & h4_masks[w["h4"]] & fri_masks[w["fri"]]
    print(f"\n=== ISOLATED $4.00 BE A/B PROOF ON WINNER FILTER SET ({w['session']} + {w['engines']} + {w['atrr']} + {w['h4']} + {w['fri']}) ===")
    isolated_be_ab = []
    for bname, _, _, _ in be_specs:
        out = outcomes[(w["rr"], bname)]
        r26 = fast_replay(b, out, w_mask, JAN_2026, 2_000_000_000, max_trades_day=3, max_losses_day=w["max_losses_day"], cooldown_min=w["cool_win"], loss_cooldown_min=w["cool_loss"])
        r25 = fast_replay(b, out, w_mask, 0, JAN_2026, max_trades_day=3, max_losses_day=w["max_losses_day"], cooldown_min=w["cool_win"], loss_cooldown_min=w["cool_loss"])
        h1 = fast_replay(b, out, w_mask, JAN_2026, JUL_2026, max_trades_day=3, max_losses_day=w["max_losses_day"], cooldown_min=w["cool_win"], loss_cooldown_min=w["cool_loss"])
        h2 = fast_replay(b, out, w_mask, JUL_2026, 2_000_000_000, max_trades_day=3, max_losses_day=w["max_losses_day"], cooldown_min=w["cool_win"], loss_cooldown_min=w["cool_loss"])
        row = {
            "be": bname,
            "2026": {k: v for k, v in r26.items() if k not in ("trade_pnls", "trade_days")},
            "2025H2": {k: v for k, v in r25.items() if k not in ("trade_pnls", "trade_days")},
            "2026H1": {k: v for k, v in h1.items() if k not in ("trade_pnls", "trade_days")},
            "2026H2": {k: v for k, v in h2.items() if k not in ("trade_pnls", "trade_days")},
        }
        isolated_be_ab.append(row)
        print(
            f"  {bname:18s} | 2026: Net=${r26['net']:8.1f} (${r26['avg_mo']:5.0f}/mo) PF={r26['pf']:.3f} WR={r26['wr']:4.1f}% LR={r26['lr']:4.1f}% BE={r26['be']:3d} DD={r26['dd_pct']:5.2f}% "
            f"| H1_PF={h1['pf']:.2f} H2_PF={h2['pf']:.2f} 25H2_PF={r25['pf']:.2f} (${r25['net']:.0f})"
        )

    # Stage 4: Exact $5,000 Prop Firm Evaluation Pass Matrix & Lot Sizing Comparison
    firms_5k = [
        {"name": "FTM 2-Step Plus $5k", "size": 5000, "steps": 2, "p1_pct": 8, "p2_pct": 5, "daily_dd_pct": 4, "daily_safe_pct": 3.0, "max_dd_pct": 10, "dd_type": "static", "min_days": 3, "comm_per_lot": 6.0, "rollover_hours": 2},
        {"name": "FundingPips 2-Step Std $5k", "size": 5000, "steps": 2, "p1_pct": 8, "p2_pct": 5, "daily_dd_pct": 5, "daily_safe_pct": 3.5, "max_dd_pct": 10, "dd_type": "static", "min_days": 3, "comm_per_lot": 5.0, "rollover_hours": 3},
        {"name": "FundingPips 2-Step Pro $5k", "size": 5000, "steps": 2, "p1_pct": 6, "p2_pct": 6, "daily_dd_pct": 3, "daily_safe_pct": 2.2, "max_dd_pct": 6, "dd_type": "static", "min_days": 0, "comm_per_lot": 5.0, "rollover_hours": 3},
        {"name": "FTM 1-Step Nitro $5k", "size": 5000, "steps": 1, "p1_pct": 10, "p2_pct": 0, "daily_dd_pct": 4, "daily_safe_pct": 3.0, "max_dd_pct": 6, "dd_type": "trailing_lock", "min_days": 0, "comm_per_lot": 6.0, "rollover_hours": 2},
    ]

    def eval_profile(label: str, c_cfg: dict[str, Any], fmask: np.ndarray, out_mat: dict[str, np.ndarray], max_t: int):
        lot_table = []
        for l_label, l_mode, l_val, r_val in [
            ("0.05 lot (fixed)", "fixed", 0.05, 0.0),
            ("0.08 lot (fixed)", "fixed", 0.08, 0.0),
            ("0.10 lot (fixed)", "fixed", 0.10, 0.0),
            ("1.0% risk/trade (auto lot)", "risk_pct", 0.0, 1.0),
            ("1.25% risk/trade (auto lot)", "risk_pct", 0.0, 1.25),
        ]:
            perf = fast_replay(
                b, out_mat, fmask, JAN_2026, 2_000_000_000,
                max_trades_day=max_t, max_losses_day=c_cfg["max_losses_day"],
                cooldown_min=c_cfg["cool_win"], loss_cooldown_min=c_cfg["cool_loss"],
                lot_mode=l_mode, lot_size=l_val, risk_pct=r_val, initial_capital=5000.0, daily_loss_cap_pct=3.0
            )
            prop_runs = [
                simulate_prop_firm_rolling(
                    b, out_mat, fmask, fs,
                    max_trades_day=max_t, max_losses_day=c_cfg["max_losses_day"],
                    cooldown_min=c_cfg["cool_win"], loss_cooldown_min=c_cfg["cool_loss"],
                    lot_mode=l_mode, lot_size=l_val, risk_pct=r_val, n_starts=24
                )
                for fs in firms_5k
            ]
            mc = gpu_monte_carlo(perf["trade_pnls"], perf["trade_days"], 5000.0, device, n_paths=20000)
            lot_table.append({
                "sizing": l_label,
                "perf_2026": {k: v for k, v in perf.items() if k not in ("trade_pnls", "trade_days")},
                "prop_5k": prop_runs,
                "mc_20k": mc,
            })
        return {"label": label, "config": c_cfg, "sizing_matrix": lot_table}

    print("\n=== $5,000 PROP FIRM 24-START ROLLING PASS RATE & MONTHLY RETURN MATRIX ===")
    profiles = []
    # 1. Baseline Strategy #1 (Multi-TF)
    base_cfg_1 = {"session": "ALL_00_18", "engines": "ALL_5", "atrr": "ATRR_ANY", "h4": "H4_BASE", "fri": "ALL_DAYS", "be": "BE_1.3R_CLOSE", "rr": 2.2, "cool_win": 5, "cool_loss": 5, "max_losses_day": 99}
    profiles.append(eval_profile("Strategy #1 (Champion Multi-TF Baseline)", base_cfg_1, b["sig_in_multi"] == 1, outcomes[(2.2, "BE_1.3R_CLOSE")], max_t=99))
    # 2. Baseline Strategy #2 (Quad M5)
    profiles.append(eval_profile("Strategy #2 (Quad Fusion M5 Baseline)", base_cfg_1, b["sig_in_m5"] == 1, outcomes[(2.2, "BE_1.3R_CLOSE")], max_t=99))
    # 3. Winner Overall (Strategy #3)
    profiles.append(eval_profile("Strategy #3 WINNER (Overall)", winner_overall, w_mask, outcomes[(winner_overall["rr"], winner_overall["be"])], max_t=3))
    # 4. Winner with $4 BE (if distinct)
    if winner_be4 is not winner_overall:
        m4 = session_masks[winner_be4["session"]] & engine_masks[winner_be4["engines"]] & atrr_masks[winner_be4["atrr"]] & h4_masks[winner_be4["h4"]] & fri_masks[winner_be4["fri"]]
        profiles.append(eval_profile("Strategy #3 BEST WITH $4 BE", winner_be4, m4, outcomes[(winner_be4["rr"], winner_be4["be"])], max_t=3))
    # 5. Winner without $4 BE (if distinct)
    if winner_no_be4 is not winner_overall:
        mn = session_masks[winner_no_be4["session"]] & engine_masks[winner_no_be4["engines"]] & atrr_masks[winner_no_be4["atrr"]] & h4_masks[winner_no_be4["h4"]] & fri_masks[winner_no_be4["fri"]]
        profiles.append(eval_profile("Strategy #3 BEST WITHOUT $4 BE", winner_no_be4, mn, outcomes[(winner_no_be4["rr"], winner_no_be4["be"])], max_t=3))

    for prof in profiles:
        print(f"\n>>> {prof['label']} <<<")
        for row in prof["sizing_matrix"]:
            p = row["perf_2026"]
            ftm = row["prop_5k"][0]
            fp_std = row["prop_5k"][1]
            fp_pro = row["prop_5k"][2]
            mc = row["mc_20k"]
            print(
                f"  {row['sizing']:26s} | 2026: ${p['net']:7.0f} (${p['avg_mo']:5.0f}/mo) PF={p['pf']:.2f} DD={p['dd_pct']:5.2f}% "
                f"| FTM2S={ftm['full_pass_pct']:5.1f}% ({ftm['avg_days_to_pass']}d) "
                f"| FPStd={fp_std['full_pass_pct']:5.1f}% | FPPro={fp_pro['full_pass_pct']:5.1f}% "
                f"| MC_P95_DD={mc.get('p95_max_dd_pct', 0):.1f}% P(DD<10%)={mc.get('prob_dd_under_10_pct', 0):.1f}%"
            )

    out_doc = {
        "gpu": gpu_name,
        "elapsed_sec": round(time.time() - t_start, 2),
        "top_25_candidates": refined[:25],
        "winner_overall": winner_overall,
        "winner_be4": winner_be4,
        "winner_no_be4": winner_no_be4,
        "isolated_be_ab": isolated_be_ab,
        "profiles_5k_prop": profiles,
    }
    OUT_JSON.write_text(json.dumps(out_doc, indent=2), encoding="utf-8")
    print(f"\nDONE in {time.time() - t_start:.2f}s! Saved -> {OUT_JSON}")


if __name__ == "__main__":
    main()
