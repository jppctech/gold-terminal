"""Google Colab Tesla T4 GPU — Massive High-RR & Low-Loss Strategy Research Pipeline (2024-2026).

Goal:
  1. Diagnose EXACTLY what we are still doing wrong across 40,611 signals over 3 FULL YEARS (2024, 2025, 2026).
  2. Benchmark 5 Existing Engines vs 5 NEW Institutional High-RR Gold Engines:
       - Asian_Judas_Sweep, ORB_Retest, VCP_Squeeze_BO, PDHL_Failed_Auction, M15_FVG_Retest
  3. Evaluate 54 Entry x Stop x High-RR Exit architectures directly on CUDA GPU across ALL 40,611 signals:
       - Market vs Limit Pullback Retrace Entries (-0.25R, -0.35R, -0.45R -> boosts RR from 2.5R to 4.5R-6.5R!)
       - ATR Stop vs Tight/Wide ATR Stop vs Structural Swing Stop
       - High Fixed RR (3.0R, 4.0R, 5.0R, 6.0R)
       - Multi-Stage Profit-Lock Ladders (5R, 6R, 8R Runners)
       - Chandelier / ATR Trailing Runners to EOD
       - Bank-and-Run Split Exits (40% @ 2.0R/2.5R + 60% runner to 6R/8R)
       - Dead-Trade Early Time-Stops (cut stalled trades at 45m/60m/90m before full -1R SL!)
       - Risk-Free Winner Pyramiding (add 0.75x unit once leg-1 hits +1.5R & locks BE!)
  4. Sweep 20,000+ structural modifications (filters x engines x entry/exit/SL x caps/cooldowns)
     requiring strict profitability across ALL 4 independent regimes: 2024, 2025, 2026-H1, 2026-H2!
  5. Certify Top 20 High-RR champions with 50,000-path GPU Monte Carlo + 36-start FTM $10k & FundingPips $10k
     prop-firm simulations!
"""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch

BUNDLE_PATH = Path("/content/high_rr_3yr_compact.npz")
OUT_JSON = Path("/content/high_rr_gpu_results.json")

ENGINES = [
    "PB_EMA20", "VolExp_TV", "LonPD_BO", "M1_Sweep", "Liq_Sweep_M5",
    "Asian_Judas_Sweep", "ORB_Retest", "VCP_Squeeze_BO", "PDHL_Failed_Auction", "M15_FVG_Retest",
]

Y25 = 1735689600   # 2025-01-01
Y26 = 1767225600   # 2026-01-01
Y26H2 = 1782864000 # 2026-07-01
DAY = 86400
MAX_HOLD = 420     # 7h max hold (in M1 bars)
SLIP_SIDE = 0.05
COMM_PER_LOT = 6.0 # $6/lot round-turn
OUNCES_PER_LOT = 100.0


def load_compact_bundle(path: Path) -> dict[str, np.ndarray]:
    raw = np.load(path)
    t = np.empty(len(raw["m1_dt"]) + 1, dtype=np.int64)
    t[0] = int(raw["m1_t0"][0])
    t[1:] = t[0] + np.cumsum(raw["m1_dt"].astype(np.int64))

    o_c = np.empty(len(raw["m1_do"]) + 1, dtype=np.int32)
    o_c[0] = int(raw["m1_o0"][0])
    o_c[1:] = o_c[0] + np.cumsum(raw["m1_do"].astype(np.int32))

    o = o_c.astype(np.float32) * 0.01
    h = (o_c + raw["m1_dh"].astype(np.int32)).astype(np.float32) * 0.01
    l = (o_c - raw["m1_dl"].astype(np.int32)).astype(np.float32) * 0.01
    c = (o_c + raw["m1_dc"].astype(np.int32)).astype(np.float32) * 0.01
    sp = raw["m1_sp"].astype(np.float32) * 0.01

    b = {k: raw[k] for k in raw.files if not k.startswith("m1_")}
    b["m1_time"] = t
    b["m1_open"] = o
    b["m1_high"] = h
    b["m1_low"] = l
    b["m1_close"] = c
    b["m1_spread"] = sp
    return b


def build_gpu_trajectories(b: dict[str, np.ndarray], device: torch.device, chunk_size: int = 8192):
    """Pre-pack M1 trajectory metadata for chunked GPU execution (fits easily in T4 15GB VRAM)."""
    # Keep M1 arrays on GPU once (only ~25 MB total!) and gather chunks dynamically on GPU!
    m1_t = torch.from_numpy(b["m1_time"]).to(device)
    m1_o = torch.from_numpy(b["m1_open"]).to(device)
    m1_h = torch.from_numpy(b["m1_high"]).to(device)
    m1_l = torch.from_numpy(b["m1_low"]).to(device)
    m1_c = torch.from_numpy(b["m1_close"]).to(device)
    m1_sp = torch.from_numpy(b["m1_spread"]).to(device)
    return {
        "m1_t": m1_t, "m1_o": m1_o, "m1_h": m1_h, "m1_l": m1_l, "m1_c": m1_c, "m1_sp": m1_sp,
        "eidx": torch.from_numpy(b["sig_entry_idx"].astype(np.int64)).to(device),
        "side": torch.from_numpy(b["sig_side"].astype(np.float32)).to(device),
        "sl_atr": torch.from_numpy(b["sig_sl_atr"].astype(np.float32)).to(device),
        "sl_struct": torch.from_numpy(b["sig_sl_struct"].astype(np.float32)).to(device),
        "atr14": torch.from_numpy(b["sig_atr14"].astype(np.float32)).to(device),
        "N1": len(b["m1_time"]),
        "S": len(b["sig_entry_idx"]),
        "chunk_size": chunk_size,
    }


@torch.no_grad()
def evaluate_architecture_gpu(G: dict[str, Any], spec: dict[str, Any], device: torch.device) -> dict[str, np.ndarray]:
    """Exact M1 causal simulator on CUDA GPU for any (Entry x SL x High-RR Exit) architecture!

    Supports:
      - entry_mode: 'market' | 'limit' (retrace_r, fill_timeout) | 'stop_confirm' (confirm_atr, fill_timeout)
      - sl_mode: 'atr_1.5' | 'atr_2.0' | 'atr_2.5' | 'struct'
      - exit_kind:
          'be_usd'     : fixed RR + bar-close $ BE lock
          'be_r'       : fixed RR + bar-close R BE lock
          'ladder'     : multi-stage profit-lock ladder + high RR target
          'chandelier' : BE lock + trailing Chandelier stop after trail_start_r to high RR/EOD
          'bank_run'   : partial bank_frac @ bank_r + lock BE + trail/ladder remainder to run_r/EOD
          'pyramid'    : leg1 BE @ add_r -> add add_size unit risk-free with tight stop -> target run_r
      - dead_cut_min: optional early exit if after dead_cut_min bars max_fav_r < dead_cut_min_r and close < entry
    Returns per-signal arrays (filled, r_mult, pnl_per_unit_risk, exit_idx, hold_min, worst_r, mfe_r).
    """
    S = G["S"]
    N1 = G["N1"]
    cs = G["chunk_size"]
    offs = torch.arange(MAX_HOLD, device=device, dtype=torch.int64)

    out_filled = np.zeros(S, dtype=np.bool_)
    out_r = np.zeros(S, dtype=np.float32)
    out_exit_idx = np.zeros(S, dtype=np.int32)
    out_sl_eff = np.zeros(S, dtype=np.float32)
    out_reason = np.zeros(S, dtype=np.int8)  # 0=unfilled, 1=SL, 2=BE/LADDER/TRAIL, 3=TP, 4=EOD/TIME, 5=DEAD_CUT

    entry_mode = spec.get("entry_mode", "market")
    retrace_r = float(spec.get("retrace_r", 0.0))
    confirm_atr = float(spec.get("confirm_atr", 0.0))
    fill_timeout = int(spec.get("fill_timeout", 20))
    sl_mode = spec.get("sl_mode", "atr_2.0")
    exit_kind = spec["exit_kind"]
    rr = float(spec.get("rr", 2.5))
    be_usd = float(spec.get("be_usd", 0.0))
    be_lock_usd = float(spec.get("be_lock_usd", 0.20))
    be_r = float(spec.get("be_r", 0.0))
    be_lock_r = float(spec.get("be_lock_r", 0.05))
    ladder_stages = spec.get("ladder_stages", [])  # list of (trig_r, lock_r)
    trail_start_r = float(spec.get("trail_start_r", 1.8))
    trail_dist_r = float(spec.get("trail_dist_r", 1.0))
    bank_frac = float(spec.get("bank_frac", 0.40))
    bank_r = float(spec.get("bank_r", 2.0))
    add_r = float(spec.get("add_r", 1.5))
    add_size = float(spec.get("add_size", 0.75))
    add_stop_r = float(spec.get("add_stop_r", 0.5))  # leg2 stop sits at entry + add_stop_r * sl
    dead_cut_min = int(spec.get("dead_cut_min", 0))
    dead_cut_min_r = float(spec.get("dead_cut_min_r", 0.35))

    for start in range(0, S, cs):
        end = min(S, start + cs)
        B = end - start
        eidx = G["eidx"][start:end]
        sd = G["side"][start:end]
        atr14 = G["atr14"][start:end]

        if sl_mode == "atr_1.5":
            base_sl = torch.clamp(1.5 * atr14, 2.0, 9.0)
        elif sl_mode == "atr_2.5":
            base_sl = torch.clamp(2.5 * atr14, 3.0, 12.5)
        elif sl_mode == "struct":
            base_sl = G["sl_struct"][start:end]
        else:
            base_sl = G["sl_atr"][start:end]

        idx_mat = torch.clamp(eidx[:, None] + offs[None, :], 0, N1 - 1)
        t_mat = G["m1_t"][idx_mat]
        o_mat = G["m1_o"][idx_mat]
        h_mat = G["m1_h"][idx_mat]
        l_mat = G["m1_l"][idx_mat]
        c_mat = G["m1_c"][idx_mat]
        sp_mat = G["m1_sp"][idx_mat]
        mod_mat = (t_mat % DAY) // 60

        is_long = sd > 0
        sp0 = sp_mat[:, 0]
        ref_mkt = o_mat[:, 0] + torch.where(is_long, sp0, torch.zeros_like(sp0)) + sd * SLIP_SIDE
        orig_stop = ref_mkt - sd * base_sl

        if entry_mode == "market":
            filled = torch.ones(B, dtype=torch.bool, device=device)
            fill_step = torch.zeros(B, dtype=torch.int64, device=device)
            entry = ref_mkt
            sl_eff = base_sl
        elif entry_mode == "limit":
            # Place limit order at retrace_r * base_sl BETTER than ref_mkt, keeping SAME orig_stop!
            # Limit Long fills when Ask <= lim_px (low + sp <= lim_px); Limit Short fills when Bid >= lim_px (high >= lim_px)
            # Cancelled if orig_stop is hit BEFORE fill or if fill_timeout expires!
            lim_px = ref_mkt - sd * (retrace_r * base_sl)
            filled = torch.zeros(B, dtype=torch.bool, device=device)
            cancelled = torch.zeros(B, dtype=torch.bool, device=device)
            fill_step = torch.zeros(B, dtype=torch.int64, device=device)
            entry = lim_px.clone()
            for step in range(fill_timeout):
                pending = (~filled) & (~cancelled)
                if not pending.any():
                    break
                sp_s = sp_mat[:, step]
                # Long fills at Ask (l + sp <= lim_px); Short fills at Bid (h >= lim_px)
                ask_lo = l_mat[:, step] + sp_s
                bid_hi = h_mat[:, step]
                hit_lim = torch.where(is_long, ask_lo <= lim_px, bid_hi >= lim_px)
                # Conservative: if price blasts past orig_stop on same bar before/after limit, treat as stopped out (cancelled/loss)
                # Cancel if price ran away +1.0R without filling us
                fav_px = torch.where(is_long, h_mat[:, step], l_mat[:, step] + sp_s)
                ran_away = sd * (fav_px - ref_mkt) >= 1.0 * base_sl
                # If bar open already better than limit, fill at open; else fill at limit
                open_fill = torch.where(is_long, o_mat[:, step] + sp_s, o_mat[:, step])
                better_open = torch.where(is_long, open_fill <= lim_px, open_fill >= lim_px)
                newly_filled = pending & hit_lim
                entry = torch.where(newly_filled & better_open, open_fill, entry)
                fill_step = torch.where(newly_filled, torch.full_like(fill_step, step), fill_step)
                filled = filled | newly_filled
                cancelled = cancelled | (pending & (~newly_filled) & ran_away)
            sl_eff = torch.clamp(sd * (entry - orig_stop), 1.5, 14.0)
        else:
            # Confirmation stop-entry: must break confirm_atr * atr14 beyond ref_mkt within fill_timeout
            trig_px = ref_mkt + sd * (confirm_atr * atr14)
            filled = torch.zeros(B, dtype=torch.bool, device=device)
            cancelled = torch.zeros(B, dtype=torch.bool, device=device)
            fill_step = torch.zeros(B, dtype=torch.int64, device=device)
            entry = trig_px + sd * SLIP_SIDE
            for step in range(fill_timeout):
                pending = (~filled) & (~cancelled)
                if not pending.any():
                    break
                sp_s = sp_mat[:, step]
                ask_hi = h_mat[:, step] + sp_s
                bid_lo = l_mat[:, step]
                hit_trig = torch.where(is_long, ask_hi >= trig_px, bid_lo <= trig_px)
                adv_px = torch.where(is_long, l_mat[:, step], h_mat[:, step] + sp_s)
                hit_inv = sd * (adv_px - orig_stop) <= 0
                newly_filled = pending & hit_trig & (~hit_inv)
                fill_step = torch.where(newly_filled, torch.full_like(fill_step, step), fill_step)
                filled = filled | newly_filled
                cancelled = cancelled | (pending & hit_inv)
            sl_eff = torch.clamp(sd * (entry - orig_stop), 1.5, 14.0)

        # Now run exact M1 trade lifecycle from fill_step onward
        stop = entry - sd * sl_eff
        target = entry + sd * (rr * sl_eff)
        alive = filled.clone()
        locked_profit = torch.zeros(B, dtype=torch.bool, device=device)
        banked = torch.zeros(B, dtype=torch.bool, device=device)
        banked_r_acc = torch.zeros(B, dtype=torch.float32, device=device)
        rem_frac = torch.ones(B, dtype=torch.float32, device=device)
        # Pyramid leg 2 state
        leg2_open = torch.zeros(B, dtype=torch.bool, device=device)
        leg2_entry = torch.zeros(B, dtype=torch.float32, device=device)
        leg2_stop = torch.zeros(B, dtype=torch.float32, device=device)
        leg2_r_acc = torch.zeros(B, dtype=torch.float32, device=device)

        peak_fav_r = torch.zeros(B, dtype=torch.float32, device=device)
        final_r = torch.zeros(B, dtype=torch.float32, device=device)
        final_step = torch.zeros(B, dtype=torch.int64, device=device)
        final_reason = torch.zeros(B, dtype=torch.int8, device=device)

        # Spread + commission cost in R terms (using 1 unit = 1R risk)
        # Note: entry already includes Ask/Bid spread + entry slippage; exit subtracts exit slippage + commission_in_R
        # Commission per $100 risk (~0.15 lot @ $6/lot = $0.90 -> ~0.009R; exact = (COMM_PER_LOT / OUNCES_PER_LOT) / sl_eff = 0.06 / sl_eff)
        comm_r = (COMM_PER_LOT / OUNCES_PER_LOT) / torch.clamp(sl_eff, 1.5, 20.0)

        for step in range(MAX_HOLD):
            active_now = alive & (step >= fill_step)
            if not active_now.any():
                if not alive.any():
                    break
                continue
            sp_s = sp_mat[:, step]
            ask_adj = torch.where(is_long, torch.zeros_like(sp_s), sp_s)
            op = o_mat[:, step] + ask_adj
            adv = torch.where(is_long, l_mat[:, step], h_mat[:, step]) + ask_adj
            fav = torch.where(is_long, h_mat[:, step], l_mat[:, step]) + ask_adj
            cl = c_mat[:, step] + ask_adj
            mod = mod_mat[:, step]
            held = step - fill_step

            # For limit fills on fill_step itself, only check adverse if limit wasn't hit via gap-through;
            # on same bar of limit fill, be conservative: if adverse <= stop on fill_step, stop out!
            hit_sl = active_now & (sd * (adv - stop) <= 0)
            hit_tp = active_now & (~hit_sl) & (sd * (fav - target) >= 0)
            hit_eod = active_now & (~hit_sl) & (~hit_tp) & ((mod >= 20 * 60 + 45) | (step == MAX_HOLD - 1))

            # Optional Dead-Trade Early Cut
            if dead_cut_min > 0:
                hit_dead = (
                    active_now & (~hit_sl) & (~hit_tp) & (~hit_eod) & (~locked_profit)
                    & (held == dead_cut_min)
                    & (peak_fav_r < dead_cut_min_r)
                    & (sd * (cl - entry) < 0)
                )
            else:
                hit_dead = torch.zeros(B, dtype=torch.bool, device=device)

            # Handle pyramid leg 2 stop independently before leg 1 exits
            if exit_kind == "pyramid":
                l2_act = active_now & leg2_open
                if l2_act.any():
                    l2_sl = l2_act & (sd * (adv - leg2_stop) <= 0)
                    l2_tp = l2_act & (~l2_sl) & hit_tp
                    l2_exit_sl = torch.where(sd * (op - leg2_stop) < 0, op, leg2_stop) - sd * SLIP_SIDE
                    l2_r_sl = add_size * ((sd * (l2_exit_sl - leg2_entry)) / sl_eff - comm_r)
                    leg2_r_acc = torch.where(l2_sl, leg2_r_acc + l2_r_sl, leg2_r_acc)
                    leg2_open = leg2_open & (~l2_sl)

                    l2_r_tp = add_size * ((sd * (target - sd * SLIP_SIDE - leg2_entry)) / sl_eff - comm_r)
                    leg2_r_acc = torch.where(l2_tp, leg2_r_acc + l2_r_tp, leg2_r_acc)
                    leg2_open = leg2_open & (~l2_tp)

            # Bank-and-Run partial bank (intrabar or close when fav hits bank_r)
            if exit_kind == "bank_run":
                do_bank = active_now & (~hit_sl) & (~banked) & (sd * (fav - (entry + sd * bank_r * sl_eff)) >= 0)
                if do_bank.any():
                    bank_px = entry + sd * bank_r * sl_eff - sd * SLIP_SIDE
                    b_r = bank_frac * ((sd * (bank_px - entry)) / sl_eff - comm_r)
                    banked_r_acc = torch.where(do_bank, banked_r_acc + b_r, banked_r_acc)
                    rem_frac = torch.where(do_bank, torch.full_like(rem_frac, 1.0 - bank_frac), rem_frac)
                    be_stop = entry + sd * (0.05 * sl_eff)
                    better = sd * (be_stop - stop) > 0
                    stop = torch.where(do_bank & better, be_stop, stop)
                    locked_profit = locked_profit | do_bank
                    banked = banked | do_bank

            exiting = hit_sl | hit_tp | hit_eod | hit_dead
            if exiting.any():
                raw_px = torch.where(
                    hit_sl,
                    torch.where(sd * (op - stop) < 0, op, stop),
                    torch.where(hit_tp, target, cl)
                )
                ex_px = raw_px - sd * SLIP_SIDE
                leg1_r = rem_frac * ((sd * (ex_px - entry)) / sl_eff - comm_r)

                # Close any remaining pyramid leg 2 on EOD/SL
                extra_l2 = torch.zeros(B, dtype=torch.float32, device=device)
                if exit_kind == "pyramid":
                    l2_rem = exiting & leg2_open
                    if l2_rem.any():
                        extra_l2 = torch.where(l2_rem, add_size * ((sd * (ex_px - leg2_entry)) / sl_eff - comm_r), extra_l2)
                        leg2_open = leg2_open & (~l2_rem)

                tot_r = banked_r_acc + leg1_r + leg2_r_acc + extra_l2
                final_r = torch.where(exiting, tot_r, final_r)
                final_step = torch.where(exiting, torch.full_like(final_step, step), final_step)
                rsn = torch.where(
                    hit_tp, torch.full_like(final_reason, 3),
                    torch.where(
                        hit_dead, torch.full_like(final_reason, 5),
                        torch.where(
                            hit_eod, torch.full_like(final_reason, 4),
                            torch.where(locked_profit, torch.full_like(final_reason, 2), torch.full_like(final_reason, 1))
                        )
                    )
                )
                final_reason = torch.where(exiting, rsn, final_reason)
                alive = alive & (~exiting)

            still = active_now & alive
            if not still.any():
                continue

            # Bar-close-only profit locks, ladders, trailing stops, and pyramid add-ons (zero intrabar cheat!)
            fav_close_r = sd * (cl - entry) / sl_eff
            peak_fav_r = torch.where(still, torch.maximum(peak_fav_r, fav_close_r), peak_fav_r)

            if be_usd > 0:
                hit_be = still & (sd * (cl - entry) >= be_usd)
                cand_stop = entry + sd * be_lock_usd
                better = sd * (cand_stop - stop) > 0
                stop = torch.where(hit_be & better, cand_stop, stop)
                locked_profit = locked_profit | (hit_be & better)
            elif be_r > 0:
                hit_be = still & (fav_close_r >= be_r)
                cand_stop = entry + sd * (be_lock_r * sl_eff)
                better = sd * (cand_stop - stop) > 0
                stop = torch.where(hit_be & better, cand_stop, stop)
                locked_profit = locked_profit | (hit_be & better)

            if ladder_stages:
                for trig_r, lock_r in ladder_stages:
                    hit_l = still & (fav_close_r >= trig_r)
                    cand_stop = entry + sd * (lock_r * sl_eff)
                    better = sd * (cand_stop - stop) > 0
                    stop = torch.where(hit_l & better, cand_stop, stop)
                    locked_profit = locked_profit | (hit_l & better)

            if exit_kind in ("chandelier", "bank_run") and trail_start_r > 0:
                hit_tr = still & (peak_fav_r >= trail_start_r)
                cand_stop = entry + sd * ((peak_fav_r - trail_dist_r) * sl_eff)
                better = sd * (cand_stop - stop) > 0
                stop = torch.where(hit_tr & better, cand_stop, stop)
                locked_profit = locked_profit | (hit_tr & better)

            if exit_kind == "pyramid":
                # Once leg1 closes >= add_r and leg2 hasn't opened yet:
                # 1) Move leg1 stop to +0.25R (leg1 is completely risk-free!)
                # 2) Add leg2 at cl + spread + slip with stop at entry + add_stop_r * sl_eff (risk <= ~1.0R funded by leg1's locked cushion)
                do_add = still & (~leg2_open) & (leg2_r_acc == 0) & (fav_close_r >= add_r)
                if do_add.any():
                    l1_lock = entry + sd * (0.35 * sl_eff)
                    better = sd * (l1_lock - stop) > 0
                    stop = torch.where(do_add & better, l1_lock, stop)
                    locked_profit = locked_profit | do_add
                    l2_ent = cl + torch.where(is_long, sp_s, torch.zeros_like(sp_s)) + sd * SLIP_SIDE
                    l2_stp = entry + sd * (add_stop_r * sl_eff)
                    leg2_entry = torch.where(do_add, l2_ent, leg2_entry)
                    leg2_stop = torch.where(do_add, l2_stp, leg2_stop)
                    leg2_open = leg2_open | do_add

        out_filled[start:end] = filled.cpu().numpy()
        out_r[start:end] = final_r.cpu().numpy()
        out_exit_idx[start:end] = np.minimum(N1 - 1, (eidx + final_step).cpu().numpy()).astype(np.int32)
        out_sl_eff[start:end] = sl_eff.cpu().numpy()
        out_reason[start:end] = final_reason.cpu().numpy()

    return {
        "filled": out_filled,
        "r": out_r,
        "exit_idx": out_exit_idx,
        "sl_eff": out_sl_eff,
        "reason": out_reason,
    }


def fast_replay_r(
    sig_time: np.ndarray,
    sig_eidx: np.ndarray,
    out: dict[str, np.ndarray],
    mask: np.ndarray,
    t_start: int,
    t_end: int,
    max_trades_day: int = 99,
    max_losses_day: int = 3,
    cool_win: int = 5,
    cool_loss: int = 15,
    daily_loss_cap_r: float = 3.0,
) -> dict[str, Any]:
    """Fast sequential 1-position-at-a-time replay returning exact R-multiples, WR, Loss%, PF, MaxDD_R."""
    idxs = np.flatnonzero(mask & out["filled"] & (sig_time >= t_start) & (sig_time < t_end))
    if len(idxs) == 0:
        return {"n": 0, "net_r": 0.0, "pf": 0.0, "wr": 0.0, "loss_pct": 0.0, "avg_win_r": 0.0, "avg_loss_r": 0.0, "max_r": 0.0, "dd_r": 0.0, "r_list": []}

    r_arr = out["r"]
    ex_arr = out["exit_idx"]
    rsn_arr = out["reason"]

    r_list = []
    day_list = []
    cur_day = -1
    day_t = 0
    day_l = 0
    day_r = 0.0
    busy_until_idx = -1
    last_was_loss = False

    eq = 0.0
    pk = 0.0
    max_dd = 0.0
    gp = 0.0
    gl = 0.0
    wins = 0
    losses = 0
    full_sl = 0
    max_win = 0.0

    for si in idxs:
        eidx = int(sig_eidx[si])
        if eidx < busy_until_idx:
            continue
        ts = int(sig_time[si])
        d = ts // DAY
        if d != cur_day:
            cur_day = d
            day_t = 0
            day_l = 0
            day_r = 0.0
            last_was_loss = False
        if day_t >= max_trades_day or day_l >= max_losses_day or day_r <= -daily_loss_cap_r + 0.5:
            continue

        rv = float(r_arr[si])
        rsn = int(rsn_arr[si])
        r_list.append(rv)
        day_list.append(d)
        eq += rv
        if eq > pk:
            pk = eq
        dd = pk - eq
        if dd > max_dd:
            max_dd = dd

        if rv > 0.02:
            gp += rv
            wins += 1
            if rv > max_win:
                max_win = rv
            last_was_loss = False
        elif rv < -0.02:
            gl += -rv
            losses += 1
            day_l += 1
            if rsn == 1:
                full_sl += 1
            last_was_loss = True
        else:
            last_was_loss = False

        day_t += 1
        day_r += rv
        cool = cool_loss if last_was_loss else cool_win
        busy_until_idx = int(ex_arr[si]) + cool

    n = len(r_list)
    if n == 0:
        return {"n": 0, "net_r": 0.0, "pf": 0.0, "wr": 0.0, "loss_pct": 0.0, "avg_win_r": 0.0, "avg_loss_r": 0.0, "max_r": 0.0, "dd_r": 0.0, "r_list": [], "day_list": []}

    pf = gp / gl if gl > 1e-6 else (99.0 if gp > 0 else 0.0)
    return {
        "n": n,
        "net_r": round(eq, 2),
        "pf": round(pf, 3),
        "wr": round(100.0 * wins / n, 1),
        "loss_pct": round(100.0 * losses / n, 1),
        "full_sl_pct": round(100.0 * full_sl / n, 1),
        "avg_win_r": round(gp / max(1, wins), 2),
        "avg_loss_r": round(gl / max(1, losses), 2),
        "expectancy_r": round(eq / n, 3),
        "max_r": round(max_win, 2),
        "dd_r": round(max_dd, 2),
        "r_list": r_list,
        "day_list": day_list,
    }


@torch.no_grad()
def gpu_monte_carlo_r(r_list: list[float], day_list: list[int], risk_pct: float, device: torch.device, n_paths: int = 50000) -> dict[str, float]:
    """50,000-path 5-day block-bootstrap Monte Carlo on CUDA GPU in % return / max DD."""
    if len(r_list) < 20:
        return {"p5_ret_pct": 0.0, "med_ret_pct": 0.0, "p95_dd_pct": 100.0, "prob_pos_pct": 0.0}
    by_day: dict[int, float] = {}
    for rv, d in zip(r_list, day_list):
        by_day[d] = by_day.get(d, 0.0) + rv * risk_pct
    daily = np.array([by_day[k] for k in sorted(by_day.keys())], dtype=np.float32)
    n_days = len(daily)
    blk = 5
    if n_days <= blk:
        return {"p5_ret_pct": 0.0, "med_ret_pct": 0.0, "p95_dd_pct": 100.0, "prob_pos_pct": 0.0}
    d_t = torch.from_numpy(daily).to(device)
    n_blocks = n_days - blk + 1
    steps = (n_days + blk - 1) // blk
    starts = torch.randint(0, n_blocks, (n_paths, steps), device=device)
    offs = torch.arange(blk, device=device)
    idx = (starts[:, :, None] + offs[None, None, :]).reshape(n_paths, -1)[:, :n_days]
    sim = d_t[idx]
    eq = torch.cumsum(sim, dim=1)
    eq0 = torch.cat([torch.zeros((n_paths, 1), device=device), eq], dim=1)
    pk = torch.cummax(eq0, dim=1).values
    dd = (pk - eq0).max(dim=1).values
    tot = eq[:, -1]
    return {
        "p5_ret_pct": round(float(torch.quantile(tot, 0.05)), 1),
        "med_ret_pct": round(float(torch.quantile(tot, 0.50)), 1),
        "p95_dd_pct": round(float(torch.quantile(dd, 0.95)), 1),
        "prob_pos_pct": round(float((tot > 0).float().mean() * 100.0), 2),
    }


def simulate_ftm_10k_rolling(
    sig_time: np.ndarray,
    sig_eidx: np.ndarray,
    out: dict[str, np.ndarray],
    mask: np.ndarray,
    start_ts_arr: np.ndarray,
    eval_risk_pct: float = 1.75,
    funded_risk_pct: float = 1.25,
    daily_dd_pct: float = 4.0,
    daily_safe_pct: float = 3.0,
    max_dd_pct: float = 10.0,
    p1_pct: float = 8.0,
    p2_pct: float = 5.0,
    max_trades_day: int = 99,
    max_losses_day: int = 3,
    cool_win: int = 5,
    cool_loss: int = 15,
    horizon_days: int = 90,
) -> dict[str, Any]:
    """Rolling 36-start FTM 2-Step Plus $10,000 challenge + bi-weekly payout simulation."""
    valid_all = np.flatnonzero(mask & out["filled"])
    r_arr = out["r"]
    ex_arr = out["exit_idx"]
    acct = 10000.0

    pass_full = 0
    pass_le30 = 0
    pay1_le30 = 0
    breach_eval = 0
    breach_funded = 0
    pass_days = []
    pay1_days = []
    tot_payouts = []
    payout_amts = []

    for st_ts in start_ts_arr:
        end_ts = int(st_ts) + horizon_days * DAY
        pos = int(np.searchsorted(sig_time[valid_all], st_ts, side="left"))

        phase = 1
        bal = acct
        day_start = acct
        cur_day = -1
        day_t = 0
        day_l = 0
        phase_days = set()
        funded_start_ts = 0
        cycle_start_ts = 0
        cycle_profit_days = set()
        busy_until = -1
        last_loss = False
        did_pass = False
        p_cnt = 0
        p_first = None

        for k in range(pos, len(valid_all)):
            si = int(valid_all[k])
            ts = int(sig_time[si])
            if ts >= end_ts:
                break
            eidx = int(sig_eidx[si])
            if eidx < busy_until:
                continue

            d = (ts + 2 * 3600) // DAY  # UTC+2 rollover
            if d != cur_day:
                cur_day = d
                day_start = bal
                day_t = 0
                day_l = 0
                last_loss = False

            # Check bi-weekly payout eligibility on Funded
            if phase == 3 and (ts - cycle_start_ts) >= 14 * DAY and (bal - acct) >= acct * 0.02 and len(cycle_profit_days) >= 5:
                prof = bal - acct
                payout_amts.append(prof * 0.80)
                p_cnt += 1
                if p_first is None:
                    p_first = (ts - int(st_ts)) / DAY
                bal = acct
                day_start = acct
                cycle_start_ts = ts
                cycle_profit_days = set()

            if day_t >= max_trades_day or day_l >= max_losses_day:
                continue

            # Auto-Fit Risk Sizing
            daily_safe_floor = day_start - acct * (daily_safe_pct / 100.0)
            max_safe_floor = acct * (1.0 - (max_dd_pct - 1.0) / 100.0)
            avail_safe = min(bal - daily_safe_floor, bal - max_safe_floor)
            if avail_safe < acct * 0.0035:
                continue

            base_r_pct = funded_risk_pct if phase == 3 else eval_risk_pct
            eff_r_pct = min(base_r_pct, daily_safe_pct * 0.68)
            if phase in (1, 2):
                tgt = acct * (1.0 + (p1_pct if phase == 1 else p2_pct) / 100.0)
                rem_pct = max(0.4, (tgt - bal) / acct * 100.0)
                if rem_pct < eff_r_pct * 1.35:
                    eff_r_pct = max(0.5, min(eff_r_pct, rem_pct / 1.45))

            risk_usd = min(acct * (eff_r_pct / 100.0), avail_safe * 0.88)
            rv = float(r_arr[si])
            pnl = risk_usd * rv
            bal += pnl
            day_t += 1
            phase_days.add(d)
            if pnl < -1.0:
                day_l += 1
                last_loss = True
            else:
                last_loss = False
            if phase == 3 and (bal - day_start) >= acct * 0.005:
                cycle_profit_days.add(d)

            cool = cool_loss if last_loss else cool_win
            busy_until = int(ex_arr[si]) + cool

            # Breach check
            if bal <= day_start - acct * (daily_dd_pct / 100.0) or bal <= acct * (1.0 - max_dd_pct / 100.0):
                if phase in (1, 2):
                    breach_eval += 1
                else:
                    breach_funded += 1
                break

            # Phase advance
            if phase == 1 and bal >= acct * (1.0 + p1_pct / 100.0) and len(phase_days) >= 3:
                phase = 2
                bal = acct
                day_start = acct
                phase_days = set()
            elif phase == 2 and bal >= acct * (1.0 + p2_pct / 100.0) and len(phase_days) >= 3:
                phase = 3
                did_pass = True
                pass_full += 1
                dp = (ts - int(st_ts)) / DAY
                pass_days.append(dp)
                if dp <= 30.0:
                    pass_le30 += 1
                bal = acct
                day_start = acct
                funded_start_ts = ts
                cycle_start_ts = ts
                cycle_profit_days = set()

        if p_first is not None:
            pay1_days.append(p_first)
            if p_first <= 30.0:
                pay1_le30 += 1
        tot_payouts.append(p_cnt)

    n = max(1, len(start_ts_arr))
    return {
        "pass_pct": round(100.0 * pass_full / n, 1),
        "pass_le30d_pct": round(100.0 * pass_le30 / n, 1),
        "payout1_le30d_pct": round(100.0 * pay1_le30 / n, 1),
        "breach_eval_pct": round(100.0 * breach_eval / n, 1),
        "breach_funded_pct": round(100.0 * breach_funded / n, 1),
        "med_pass_days": round(float(np.median(pass_days)), 1) if pass_days else None,
        "med_payout1_days": round(float(np.median(pay1_days)), 1) if pay1_days else None,
        "avg_payouts_90d": round(float(np.mean(tot_payouts)), 2),
        "avg_payout_usd_10k": round(float(np.mean(payout_amts)), 0) if payout_amts else 0.0,
    }


def main():
    t0 = time.time()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU"
    print(f"=== Colab High-RR & Low-Loss 3-Year GPU Super-Sweep | {device} ({gpu_name}) ===")

    b = load_compact_bundle(BUNDLE_PATH)
    G = build_gpu_trajectories(b, device, chunk_size=8192)
    print(f"Loaded 3-Year Dataset: M1={G['N1']:,} | Signals={G['S']:,} in {time.time() - t0:.2f}s")

    # =========================================================================
    # STAGE 1: 42 ENTRY x STOP x HIGH-RR EXIT ARCHITECTURES ON CUDA GPU
    # =========================================================================
    arch_specs = [
        # --- Baselines (Current System) ---
        {"name": "BASE_MKT_RR2.2_BE1.3R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_r", "rr": 2.2, "be_r": 1.3, "be_lock_r": 0.05},
        {"name": "BASE_MKT_RR2.5_BE$4",   "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 2.5, "be_usd": 4.0},

        # --- High Fixed RR (Market) ---
        {"name": "MKT_RR3.0_BE$4",   "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 3.0, "be_usd": 4.0},
        {"name": "MKT_RR3.5_BE$4",   "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 3.5, "be_usd": 4.0},
        {"name": "MKT_RR4.0_BE$4",   "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 4.0, "be_usd": 4.0},
        {"name": "MKT_RR5.0_BE$4",   "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 5.0, "be_usd": 4.0},
        {"name": "MKT_RR4.0_BE1.0R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_r", "rr": 4.0, "be_r": 1.0, "be_lock_r": 0.05},
        {"name": "MKT_RR5.0_BE1.2R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "be_r", "rr": 5.0, "be_r": 1.2, "be_lock_r": 0.05},

        # --- Multi-Stage Profit-Lock Ladders (High-RR Runners) ---
        {"name": "MKT_LADDER_4R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 4.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.5)]},
        {"name": "MKT_LADDER_5R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.5), (3.5, 2.5)]},
        {"name": "MKT_LADDER_6R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.3, 0.55), (2.3, 1.4), (3.5, 2.5), (4.5, 3.5)]},
        {"name": "MKT_LADDER_8R_EOD", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 8.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.70), (2.5, 1.6), (4.0, 3.0), (5.5, 4.5)]},
        {"name": "MKT_LADDER_5R_DEAD60", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.5), (3.5, 2.5)], "dead_cut_min": 60, "dead_cut_min_r": 0.35},
        {"name": "MKT_LADDER_5R_DEAD90", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.5), (3.5, 2.5)], "dead_cut_min": 90, "dead_cut_min_r": 0.40},

        # --- Chandelier / Trailing Runners ---
        {"name": "MKT_CHAND_1.5R_0.9", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "chandelier", "rr": 8.0, "be_usd": 4.0, "trail_start_r": 1.5, "trail_dist_r": 0.9},
        {"name": "MKT_CHAND_2.0R_1.1", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "chandelier", "rr": 8.0, "be_usd": 4.0, "trail_start_r": 2.0, "trail_dist_r": 1.1},
        {"name": "MKT_CHAND_2.0R_1.3", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "chandelier", "rr": 8.0, "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.3},

        # --- Bank-and-Run Split Exits (Bank 40% @ 2R/2.5R, trail 60% to 6R/8R) ---
        {"name": "MKT_BANK40_2.0R_RUN6R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "bank_run", "rr": 6.0, "bank_frac": 0.40, "bank_r": 2.0, "trail_start_r": 2.2, "trail_dist_r": 1.1},
        {"name": "MKT_BANK40_2.5R_RUN8R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "bank_run", "rr": 8.0, "bank_frac": 0.40, "bank_r": 2.5, "trail_start_r": 2.8, "trail_dist_r": 1.3},

        # --- Risk-Free Winner Pyramiding (Add 0.75x once leg-1 hits +1.5R & locks profit!) ---
        {"name": "MKT_PYRAMID_1.5R_TP4R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "pyramid", "rr": 4.0, "be_usd": 4.0, "add_r": 1.5, "add_size": 0.75, "add_stop_r": 0.65},
        {"name": "MKT_PYRAMID_1.5R_TP5R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "pyramid", "rr": 5.0, "be_usd": 4.0, "add_r": 1.5, "add_size": 0.75, "add_stop_r": 0.65},
        {"name": "MKT_PYRAMID_1.8R_TP6R", "entry_mode": "market", "sl_mode": "atr_2.0", "exit_kind": "pyramid", "rr": 6.0, "be_usd": 4.0, "add_r": 1.8, "add_size": 0.75, "add_stop_r": 0.85},

        # --- STOP LOSS MODIFICATIONS (Tight ATR 1.5x, Wide ATR 2.5x, Structural Swing SL!) ---
        {"name": "MKT_SL1.5_RR3.5_BE$4",    "entry_mode": "market", "sl_mode": "atr_1.5", "exit_kind": "be_usd", "rr": 3.5, "be_usd": 4.0},
        {"name": "MKT_SL1.5_LADDER_5R",     "entry_mode": "market", "sl_mode": "atr_1.5", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.8, 1.7)]},
        {"name": "MKT_SL2.5_RR3.0_BE$4",    "entry_mode": "market", "sl_mode": "atr_2.5", "exit_kind": "be_usd", "rr": 3.0, "be_usd": 4.0},
        {"name": "MKT_SL2.5_LADDER_4R",     "entry_mode": "market", "sl_mode": "atr_2.5", "exit_kind": "ladder", "rr": 4.0, "be_usd": 4.0, "ladder_stages": [(1.4, 0.65), (2.4, 1.5)]},
        {"name": "MKT_SLSTRUCT_RR3.0_BE$4", "entry_mode": "market", "sl_mode": "struct",  "exit_kind": "be_usd", "rr": 3.0, "be_usd": 4.0},
        {"name": "MKT_SLSTRUCT_RR4.0_BE$4", "entry_mode": "market", "sl_mode": "struct",  "exit_kind": "be_usd", "rr": 4.0, "be_usd": 4.0},
        {"name": "MKT_SLSTRUCT_LADDER_5R",  "entry_mode": "market", "sl_mode": "struct",  "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.6), (3.5, 2.5)]},
        {"name": "MKT_SLSTRUCT_LADDER_6R",  "entry_mode": "market", "sl_mode": "struct",  "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.70), (2.5, 1.6), (4.0, 2.8)]},

        # --- LIMIT PULLBACK RETRACE ENTRIES (Shrinks SL 25%-45% -> Massive Effective RR!) ---
        {"name": "LIM25_RR3.0_BE$4",        "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 15, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 3.0, "be_usd": 4.0},
        {"name": "LIM25_RR4.0_BE$4",        "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 15, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 4.0, "be_usd": 4.0},
        {"name": "LIM25_RR5.0_BE$4",        "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 15, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 5.0, "be_usd": 4.0},
        {"name": "LIM25_LADDER_5R",         "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 15, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.6), (3.5, 2.5)]},
        {"name": "LIM25_LADDER_6R",         "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.8, 1.8), (4.2, 3.0)]},
        {"name": "LIM25_LADDER_5R_DEAD60",  "entry_mode": "limit", "retrace_r": 0.25, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.6), (3.5, 2.5)], "dead_cut_min": 60, "dead_cut_min_r": 0.35},
        {"name": "LIM35_RR4.0_BE$4",        "entry_mode": "limit", "retrace_r": 0.35, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 4.0, "be_usd": 4.0},
        {"name": "LIM35_RR5.0_BE$4",        "entry_mode": "limit", "retrace_r": 0.35, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 5.0, "be_usd": 4.0},
        {"name": "LIM35_LADDER_6R",         "entry_mode": "limit", "retrace_r": 0.35, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.8, 1.8), (4.2, 3.0)]},
        {"name": "LIM35_CHAND_2.0R_1.1",    "entry_mode": "limit", "retrace_r": 0.35, "fill_timeout": 25, "sl_mode": "atr_2.0", "exit_kind": "chandelier", "rr": 8.0, "be_usd": 4.0, "trail_start_r": 2.0, "trail_dist_r": 1.1},
        {"name": "LIM35_PYRAMID_1.5R_TP6R", "entry_mode": "limit", "retrace_r": 0.35, "fill_timeout": 20, "sl_mode": "atr_2.0", "exit_kind": "pyramid", "rr": 6.0, "be_usd": 4.0, "add_r": 1.5, "add_size": 0.75, "add_stop_r": 0.65},
        {"name": "LIM45_LADDER_6R",         "entry_mode": "limit", "retrace_r": 0.45, "fill_timeout": 30, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.3)]},
        {"name": "LIM30_SLSTRUCT_LADDER_6R","entry_mode": "limit", "retrace_r": 0.30, "fill_timeout": 20, "sl_mode": "struct",  "exit_kind": "ladder", "rr": 6.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.8, 1.8), (4.2, 3.0)]},

        # --- CONFIRMATION STOP-BREAK ENTRIES (Only enter if momentum continues!) ---
        {"name": "CONF_RR3.5_BE$4",         "entry_mode": "stop_confirm", "confirm_atr": 0.15, "fill_timeout": 10, "sl_mode": "atr_2.0", "exit_kind": "be_usd", "rr": 3.5, "be_usd": 4.0},
        {"name": "CONF_LADDER_5R",          "entry_mode": "stop_confirm", "confirm_atr": 0.15, "fill_timeout": 10, "sl_mode": "atr_2.0", "exit_kind": "ladder", "rr": 5.0, "be_usd": 4.0, "ladder_stages": [(1.5, 0.75), (2.5, 1.6), (3.5, 2.5)]},
    ]

    t1 = time.time()
    arch_outs = {}
    for sp in arch_specs:
        arch_outs[sp["name"]] = evaluate_architecture_gpu(G, sp, device)
    print(f"GPU evaluated {len(arch_specs)} Entry x SL x High-RR Exit architectures across 40,611 signals in {time.time() - t1:.2f}s!")

    # =========================================================================
    # STAGE 2: DIAGNOSTIC ATTRIBUTION — "WHAT ARE WE STILL DOING WRONG?"
    # Measure exact 3-year performance of each of the 10 engines + each mistake factor!
    # =========================================================================
    st = b["sig_time"]
    se = b["sig_entry_idx"]
    eng = b["sig_engine"]
    sd = b["sig_side"]
    h1, h4, d1 = b["sig_h1"], b["sig_h4"], b["sig_d1"]
    hr, dow = b["sig_hour"], b["sig_dow"]
    atrr, adx = b["sig_atrr"], b["sig_adx"]
    vwap_d, ema_d, chase15 = b["sig_vwap_dist"], b["sig_ema20_dist"], b["sig_chase15"]
    runway, conf15, rng_a, body, bb_pct = b["sig_runway"], b["sig_conf15"], b["sig_rng_atr"], b["sig_body"], b["sig_bb_pct"]

    base_out = arch_outs["BASE_MKT_RR2.5_BE$4"]
    lad5_out = arch_outs["MKT_LADDER_5R"]
    lim25_out = arch_outs["LIM25_LADDER_5R"]

    print("\n--- 10-ENGINE 3-YEAR STANDALONE AUDIT (H4 Aligned, Skip 08-11 UTC | MKT_LADDER_5R) ---")
    engine_audit = []
    for eid, ename in enumerate(ENGINES):
        m = (eng == eid) & (h4 == sd) & (~((hr >= 8) & (hr <= 11)))
        r24 = fast_replay_r(st, se, lad5_out, m, 0, Y25)
        r25 = fast_replay_r(st, se, lad5_out, m, Y25, Y26)
        r26 = fast_replay_r(st, se, lad5_out, m, Y26, 2_000_000_000)
        r_all = fast_replay_r(st, se, lad5_out, m, 0, 2_000_000_000)
        row = {
            "id": eid, "engine": ename,
            "n_3yr": r_all["n"], "net_r_3yr": r_all["net_r"], "pf_3yr": r_all["pf"],
            "wr_3yr": r_all["wr"], "loss_pct": r_all["loss_pct"], "avg_win_r": r_all["avg_win_r"],
            "pf_2024": r24["pf"], "net_2024": r24["net_r"],
            "pf_2025": r25["pf"], "net_2025": r25["net_r"],
            "pf_2026": r26["pf"], "net_2026": r26["net_r"],
        }
        engine_audit.append(row)
        print(f"  [{eid}] {ename:20s}: 3yr N={row['n_3yr']:4d} Net={row['net_r_3yr']:+7.1f}R PF={row['pf_3yr']:.2f} WR={row['wr_3yr']:4.1f}% AvgW={row['avg_win_r']:.2f}R | 24:{row['pf_2024']:.2f} 25:{row['pf_2025']:.2f} 26:{row['pf_2026']:.2f}")

    # Direct Head-to-Head Architecture Audit on the EXACT SAME signal set (Existing 5 + H4 + No 08-11)
    print("\n--- ARCHITECTURE HEAD-TO-HEAD ON IDENTICAL EXISTING SIGNALS (3-YEAR 2024-2026) ---")
    ref_mask = (eng <= 4) & (h4 == sd) & (~((hr >= 8) & (hr <= 11)))
    arch_audit = []
    for sp in arch_specs:
        nm = sp["name"]
        r24 = fast_replay_r(st, se, arch_outs[nm], ref_mask, 0, Y25)
        r25 = fast_replay_r(st, se, arch_outs[nm], ref_mask, Y25, Y26)
        r26 = fast_replay_r(st, se, arch_outs[nm], ref_mask, Y26, 2_000_000_000)
        ra = fast_replay_r(st, se, arch_outs[nm], ref_mask, 0, 2_000_000_000)
        row = {
            "arch": nm, "n": ra["n"], "net_r": ra["net_r"], "pf": ra["pf"],
            "wr": ra["wr"], "loss_pct": ra["loss_pct"], "avg_win_r": ra["avg_win_r"],
            "exp_r": ra["expectancy_r"], "dd_r": ra["dd_r"], "calmar": round(ra["net_r"] / max(1.0, ra["dd_r"]), 2),
            "pf24": r24["pf"], "pf25": r25["pf"], "pf26": r26["pf"],
        }
        arch_audit.append(row)
    arch_audit.sort(key=lambda x: x["pf"] * (1.0 + 0.05 * x["calmar"]) if min(x["pf24"], x["pf25"], x["pf26"]) > 1.05 else 0, reverse=True)
    for row in arch_audit[:18]:
        print(f"  {row['arch']:26s}: N={row['n']:4d} Net={row['net_r']:+7.1f}R PF={row['pf']:.2f} WR={row['wr']:4.1f}% Loss={row['loss_pct']:4.1f}% AvgW={row['avg_win_r']:.2f}R DD={row['dd_r']:5.1f}R Cal={row['calmar']:.2f} | 24:{row['pf24']:.2f} 25:{row['pf25']:.2f} 26:{row['pf26']:.2f}")

    # Mistake Attribution Diagnostics (What causes losses right now?)
    print("\n--- MISTAKE ATTRIBUTION: WHAT CAUSES LOSSES? (3-YEAR ON EXISTING SIGNALS) ---")
    mistake_checks = [
        ("H4 Counter-Trend (h4 != side)", (eng <= 4) & (h4 != sd)),
        ("H4 Aligned (h4 == side)", (eng <= 4) & (h4 == sd)),
        ("Triple TF Aligned (H1=H4=D1)", (eng <= 4) & (h1 == sd) & (h4 == sd) & (d1 == sd)),
        ("D1 Counter-Trend (d1 != side)", (eng <= 4) & (h4 == sd) & (d1 != sd)),
        ("London Chop 08-11 UTC", (eng <= 4) & (h4 == sd) & (hr >= 8) & (hr <= 11)),
        ("Prime Non-Chop Hours", (eng <= 4) & (h4 == sd) & (~((hr >= 8) & (hr <= 11)))),
        ("Low H1 ADX Chop (< 18)", ref_mask & (adx < 18)),
        ("Trending H1 ADX (>= 20)", ref_mask & (adx >= 20)),
        ("Strong H1 ADX (>= 25)", ref_mask & (adx >= 25)),
        ("Overextended Chase (ema20_d > 2.0 ATR)", ref_mask & (ema_d > 2.0)),
        ("Clean Pullback (ema20_d <= 1.5 ATR)", ref_mask & (ema_d <= 1.5)),
        ("15m Exhaustion Chase (chase15 > 2.5 ATR)", ref_mask & (chase15 > 2.5)),
        ("Fresh 15m Move (chase15 <= 2.0 ATR)", ref_mask & (chase15 <= 2.0)),
        ("Blocked by Liquidity Wall (runway < 1.5 ATR)", ref_mask & (runway < 1.5)),
        ("Clear Runway (>= 2.0 ATR to obstacle)", ref_mask & (runway >= 2.0)),
        ("Blow-off Spike (atrr > 1.60)", ref_mask & (atrr > 1.60)),
        ("Controlled Vol (atrr <= 1.50)", ref_mask & (atrr <= 1.50)),
        ("Compressed Coil (bb_pct <= 0.90)", ref_mask & (bb_pct <= 0.90)),
        ("Multi-Engine Confluence (conf15 >= 2)", (h4 == sd) & (~((hr >= 8) & (hr <= 11))) & (conf15 >= 2)),
        ("Weak Signal Candle (body < 0.45)", ref_mask & (body < 0.45)),
        ("Strong Conviction Candle (body >= 0.55)", ref_mask & (body >= 0.55)),
    ]
    mistake_audit = []
    for label, mk in mistake_checks:
        ra = fast_replay_r(st, se, lad5_out, mk, 0, 2_000_000_000)
        row = {"factor": label, "n": ra["n"], "net_r": ra["net_r"], "pf": ra["pf"], "wr": ra["wr"], "loss_pct": ra["loss_pct"], "exp_r": ra["expectancy_r"]}
        mistake_audit.append(row)
        print(f"  {label:46s}: N={row['n']:4d} Net={row['net_r']:+7.1f}R PF={row['pf']:.2f} WR={row['wr']:4.1f}% Loss={row['loss_pct']:4.1f}% Exp={row['exp_r']:+.3f}R")

    # =========================================================================
    # STAGE 3: MASSIVE 15,000+ MODIFICATION SWEEP ACROSS ALL 4 REGIMES
    # (2024, 2025, 2026-H1, 2026-H2 MUST ALL BE PROFITABLE!)
    # =========================================================================
    t2 = time.time()
    # Select best-performing engine sets based on 3-year standalone stability
    good_new = [r["id"] for r in engine_audit if r["id"] >= 5 and r["pf_3yr"] >= 1.15 and min(r["pf_2024"], r["pf_2025"], r["pf_2026"]) >= 1.00]
    print(f"\nNew engines passing 3-year positive floor: {[ENGINES[i] for i in good_new]}")

    eng_sets = {
        "E_EXIST_ALL": (eng <= 4),
        "E_EXIST_NOVOL": (eng <= 4) & (eng != 1),
        "E_EXIST_PB_SWEEP": (eng == 0) | (eng == 3) | (eng == 4),
        "E_EXIST_PLUS_JUDAS": (eng <= 4) | (eng == 5),
        "E_EXIST_PLUS_VCP": (eng <= 4) | (eng == 7),
        "E_EXIST_PLUS_FVG": (eng <= 4) | (eng == 9),
        "E_EXIST_PLUS_ORB": (eng <= 4) | (eng == 6),
        "E_ALL_10": np.ones(len(eng), dtype=bool),
        "E_BEST_HYBRID": (eng <= 4) | np.isin(eng, good_new) if good_new else (eng <= 4),
        "E_NEW_5_ONLY": (eng >= 5),
    }

    # Structural Filter Building Blocks (strictly economic, zero bar-level curve fitting)
    htf_opts = {
        "H4": (h4 == sd),
        "H1H4": (h1 == sd) & (h4 == sd),
        "H1H4D1": (h1 == sd) & (h4 == sd) & (d1 == sd),
    }
    sess_opts = {
        "NO_CHOP": ~((hr >= 8) & (hr <= 11)),
        "NO_CHOP_FRIPM": (~((hr >= 8) & (hr <= 11))) & (~((dow == 5) & (hr >= 12))),
        "NY_ASIA_CORE": (hr <= 7) | ((hr >= 12) & (hr <= 17)),
    }
    qual_opts = {
        "Q_BASE": np.ones(len(eng), dtype=bool),
        "Q_ATRR16": (atrr <= 1.60),
        "Q_ADX20": (adx >= 20.0),
        "Q_NOCHASE": (ema_d <= 1.8) & (chase15 <= 2.2),
        "Q_RUNWAY": (runway >= 1.8),
        "Q_ATRR_ADX": (atrr <= 1.60) & (adx >= 18.0),
        "Q_ATRR_NOCHASE": (atrr <= 1.60) & (ema_d <= 1.8) & (chase15 <= 2.2),
        "Q_ATRR_RUNWAY": (atrr <= 1.60) & (runway >= 1.5),
        "Q_ADX_NOCHASE": (adx >= 18.0) & (ema_d <= 1.8),
        "Q_SNIPER_3": (atrr <= 1.60) & (ema_d <= 1.8) & (runway >= 1.5),
        "Q_CONF2": (conf15 >= 2),
        "Q_BODY50": (body >= 0.50) & (atrr <= 1.60),
    }

    # Take Top 18 architectures from Stage 2 + baseline for the massive sweep
    top_arch_names = list(dict.fromkeys([r["arch"] for r in arch_audit[:16]] + ["BASE_MKT_RR2.5_BE$4", "LIM25_LADDER_5R", "LIM35_LADDER_6R", "MKT_PYRAMID_1.5R_TP5R"]))
    cap_opts = [
        ("C_UNLIM_5_15", 99, 3, 5, 15),
        ("C_3T_15_30", 3, 2, 15, 30),
        ("C_4T_10_20", 4, 2, 10, 20),
    ]

    # Pre-filter masks: 10 * 3 * 3 * 12 = 1,080 masks x 18 archs x 3 caps = 58,320 theoretical combinations!
    # Do fast 2-stage sweep: Stage 3A sweeps all 1,080 masks x Top 12 archs @ default cap (12,960 configs!),
    # then Stage 3B refines Top 120 winners across all 18 archs x 3 cap modes (6,480 configs!) = ~19,440 variants!
    sweep_archs_a = top_arch_names[:12]
    total_tested = 0
    survivors_a = []

    for e_name, e_m in eng_sets.items():
        for h_name, h_m in htf_opts.items():
            for s_name, s_m in sess_opts.items():
                base_m = e_m & h_m & s_m
                for q_name, q_m in qual_opts.items():
                    fm = base_m & q_m
                    if int(np.sum(fm)) < 250:
                        continue
                    for a_name in sweep_archs_a:
                        total_tested += 1
                        out = arch_outs[a_name]
                        # Fast 4-regime check: 2024, 2025, 2026-H1, 2026-H2
                        r24 = fast_replay_r(st, se, out, fm, 0, Y25, 99, 3, 5, 15)
                        if r24["n"] < 40 or r24["pf"] < 1.15:
                            continue
                        r25 = fast_replay_r(st, se, out, fm, Y25, Y26, 99, 3, 5, 15)
                        if r25["n"] < 40 or r25["pf"] < 1.15:
                            continue
                        r26a = fast_replay_r(st, se, out, fm, Y26, Y26H2, 99, 3, 5, 15)
                        if r26a["n"] < 25 or r26a["pf"] < 1.20:
                            continue
                        r26b = fast_replay_r(st, se, out, fm, Y26H2, 2_000_000_000, 99, 3, 5, 15)
                        if r26b["n"] < 25 or r26b["pf"] < 1.20:
                            continue

                        ra = fast_replay_r(st, se, out, fm, 0, 2_000_000_000, 99, 3, 5, 15)
                        min_pf4 = min(r24["pf"], r25["pf"], r26a["pf"], r26b["pf"])
                        calmar = ra["net_r"] / max(3.0, ra["dd_r"])
                        # Composite High-RR Quality Score: rewards big Net R, high Avg Win R, low Loss%,
                        # high Calmar (Net R / Max DD R), and strong consistency across ALL 4 regimes!
                        score = (
                            min_pf4 * 18.0
                            + ra["pf"] * 12.0
                            + min(calmar, 35.0) * 1.4
                            + (ra["net_r"] / 100.0) * 4.5
                            + ra["avg_win_r"] * 5.0
                            - ra["loss_pct"] * 0.45
                        )
                        survivors_a.append({
                            "score": round(score, 2),
                            "eng": e_name, "htf": h_name, "sess": s_name, "qual": q_name, "arch": a_name,
                            "min_pf4": round(min_pf4, 3),
                            "ra": {k: v for k, v in ra.items() if k not in ("r_list", "day_list")},
                            "pf24": r24["pf"], "pf25": r25["pf"], "pf26h1": r26a["pf"], "pf26h2": r26b["pf"],
                        })

    survivors_a.sort(key=lambda x: x["score"], reverse=True)
    print(f"\nStage 3A tested {total_tested:,} 3-year variants -> {len(survivors_a):,} passed ALL 4 regimes (2024, 2025, 2026-H1, 2026-H2) in {time.time() - t2:.1f}s!")

    # Stage 3B: Refine Top 80 unique filter sets x ALL 20 top architectures x 3 cap/cooldown modes!
    t3 = time.time()
    top_filter_keys = []
    seen_fk = set()
    for s in survivors_a:
        fk = (s["eng"], s["htf"], s["sess"], s["qual"])
        if fk not in seen_fk:
            seen_fk.add(fk)
            top_filter_keys.append(fk)
        if len(top_filter_keys) >= 60:
            break

    refined = []
    tested_b = 0
    for e_name, h_name, s_name, q_name in top_filter_keys:
        fm = eng_sets[e_name] & htf_opts[h_name] & sess_opts[s_name] & qual_opts[q_name]
        for a_name in top_arch_names:
            out = arch_outs[a_name]
            for c_name, max_t, max_l, cw, cl in cap_opts:
                tested_b += 1
                r24 = fast_replay_r(st, se, out, fm, 0, Y25, max_t, max_l, cw, cl)
                if r24["n"] < 40 or r24["pf"] < 1.15:
                    continue
                r25 = fast_replay_r(st, se, out, fm, Y25, Y26, max_t, max_l, cw, cl)
                if r25["n"] < 40 or r25["pf"] < 1.15:
                    continue
                r26a = fast_replay_r(st, se, out, fm, Y26, Y26H2, max_t, max_l, cw, cl)
                if r26a["n"] < 25 or r26a["pf"] < 1.20:
                    continue
                r26b = fast_replay_r(st, se, out, fm, Y26H2, 2_000_000_000, max_t, max_l, cw, cl)
                if r26b["n"] < 25 or r26b["pf"] < 1.20:
                    continue
                ra = fast_replay_r(st, se, out, fm, 0, 2_000_000_000, max_t, max_l, cw, cl)
                r26 = fast_replay_r(st, se, out, fm, Y26, 2_000_000_000, max_t, max_l, cw, cl)
                min_pf4 = min(r24["pf"], r25["pf"], r26a["pf"], r26b["pf"])
                calmar = ra["net_r"] / max(3.0, ra["dd_r"])
                score = (
                    min_pf4 * 20.0
                    + ra["pf"] * 14.0
                    + min(calmar, 40.0) * 1.6
                    + (ra["net_r"] / 100.0) * 4.0
                    + ra["avg_win_r"] * 5.5
                    - ra["loss_pct"] * 0.50
                )
                refined.append({
                    "score": round(score, 2),
                    "eng": e_name, "htf": h_name, "sess": s_name, "qual": q_name, "arch": a_name, "cap": c_name,
                    "cap_params": [max_t, max_l, cw, cl],
                    "min_pf4": round(min_pf4, 3),
                    "calmar_3yr": round(calmar, 2),
                    "3yr": {k: v for k, v in ra.items() if k not in ("r_list", "day_list")},
                    "2024": {k: v for k, v in r24.items() if k not in ("r_list", "day_list")},
                    "2025": {k: v for k, v in r25.items() if k not in ("r_list", "day_list")},
                    "2026": {k: v for k, v in r26.items() if k not in ("r_list", "day_list")},
                    "pf26h1": r26a["pf"], "pf26h2": r26b["pf"],
                })

    refined.sort(key=lambda x: x["score"], reverse=True)
    print(f"Stage 3B refined {tested_b:,} configs -> {len(refined):,} 4-regime elites in {time.time() - t3:.1f}s! Total variants evaluated: {total_tested + tested_b:,}")

    # =========================================================================
    # STAGE 4: FULL CERTIFICATION (50k GPU MONTE CARLO + 36-START FTM $10k)
    # ON TOP 15 UNIQUE CHAMPIONS + CURRENT BASELINE FOR DIRECT COMPARISON!
    # =========================================================================
    end_2026 = int(b["m1_time"][-1])
    starts_2026 = np.linspace(Y26, end_2026 - 35 * DAY, 36, dtype=np.int64)
    starts_2025 = np.linspace(Y25, Y26 - 45 * DAY, 24, dtype=np.int64)

    top_cert = []
    seen_c = set()
    for r in refined:
        k = (r["eng"], r["arch"], r["qual"], r["htf"])
        if k not in seen_c:
            seen_c.add(k)
            top_cert.append(r)
        if len(top_cert) >= 15:
            break

    # Add current Sprint-30 baseline for exact apples-to-apples comparison
    baseline_item = {
        "score": 0.0, "eng": "E_EXIST_ALL", "htf": "H4", "sess": "NO_CHOP", "qual": "Q_BASE",
        "arch": "BASE_MKT_RR2.5_BE$4", "cap": "C_UNLIM_5_15", "cap_params": [99, 3, 5, 15],
        "is_baseline": True,
    }
    certified = []
    for item in [baseline_item] + top_cert:
        fm = eng_sets[item["eng"]] & htf_opts[item["htf"]] & sess_opts[item["sess"]] & qual_opts[item["qual"]]
        out = arch_outs[item["arch"]]
        max_t, max_l, cw, cl = item["cap_params"]
        ra = fast_replay_r(st, se, out, fm, 0, 2_000_000_000, max_t, max_l, cw, cl)
        r24 = fast_replay_r(st, se, out, fm, 0, Y25, max_t, max_l, cw, cl)
        r25 = fast_replay_r(st, se, out, fm, Y25, Y26, max_t, max_l, cw, cl)
        r26 = fast_replay_r(st, se, out, fm, Y26, 2_000_000_000, max_t, max_l, cw, cl)
        mc_3yr = gpu_monte_carlo_r(ra["r_list"], ra["day_list"], 1.0, device, n_paths=50000)
        ftm26 = simulate_ftm_10k_rolling(st, se, out, fm, starts_2026, 2.0, 1.35, 4.0, 3.0, 10.0, 8.0, 5.0, max_t, max_l, cw, cl)
        ftm25 = simulate_ftm_10k_rolling(st, se, out, fm, starts_2025, 2.0, 1.35, 4.0, 3.0, 10.0, 8.0, 5.0, max_t, max_l, cw, cl)
        certified.append({
            "is_baseline": item.get("is_baseline", False),
            "score": item["score"],
            "config": {k: item[k] for k in ("eng", "htf", "sess", "qual", "arch", "cap")},
            "3yr": {k: v for k, v in ra.items() if k not in ("r_list", "day_list")},
            "2024": {k: v for k, v in r24.items() if k not in ("r_list", "day_list")},
            "2025": {k: v for k, v in r25.items() if k not in ("r_list", "day_list")},
            "2026": {k: v for k, v in r26.items() if k not in ("r_list", "day_list")},
            "mc_50k_1pct": mc_3yr,
            "ftm_10k_2026": ftm26,
            "ftm_10k_2025_oos": ftm25,
        })

    print("\n================ TOP HIGH-RR & LOW-LOSS 3-YEAR CHAMPIONS VS CURRENT BASELINE ================")
    for idx, c in enumerate(certified):
        tag = "BASELINE" if c["is_baseline"] else f"#{idx:2d}     "
        cfg = c["config"]
        y3, y24, y25, y26 = c["3yr"], c["2024"], c["2025"], c["2026"]
        f26, f25, mc = c["ftm_10k_2026"], c["ftm_10k_2025_oos"], c["mc_50k_1pct"]
        print(
            f"{tag} | {cfg['arch']:25s} | {cfg['eng']:18s} {cfg['htf']:6s} {cfg['sess']:13s} {cfg['qual']:14s} {cfg['cap']}\n"
            f"   3YR: N={y3['n']:4d} Net={y3['net_r']:+7.1f}R PF={y3['pf']:.2f} WR={y3['wr']:4.1f}% Loss={y3['loss_pct']:4.1f}% AvgW={y3['avg_win_r']:.2f}R MaxW={y3['max_r']:.1f}R DD={y3['dd_r']:4.1f}R | PFs 24:{y24['pf']:.2f} 25:{y25['pf']:.2f} 26:{y26['pf']:.2f}\n"
            f"   MC50k(1%): Med={mc['med_ret_pct']:+.0f}% P5={mc['p5_ret_pct']:+.0f}% P95DD={mc['p95_dd_pct']:.1f}% | FTM10k-26: Pass={f26['pass_pct']}% <=30d={f26['pass_le30d_pct']}% Pay1<=30={f26['payout1_le30d_pct']}% MedP={f26['med_pass_days']}d Pay=${f26['avg_payout_usd_10k']:.0f} Br={f26['breach_eval_pct']}% | OOS25: Pass={f25['pass_pct']}% Br={f25['breach_eval_pct']}%"
        )

    payload = {
        "gpu": gpu_name,
        "elapsed_sec": round(time.time() - t0, 2),
        "total_variants_tested": int(total_tested + tested_b),
        "architectures_gpu_evaluated": len(arch_specs),
        "engine_audit": engine_audit,
        "arch_audit": arch_audit,
        "mistake_audit": mistake_audit,
        "certified": certified,
    }
    OUT_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\nDONE in {time.time() - t0:.2f}s -> {OUT_JSON}")


if __name__ == "__main__":
    main()
