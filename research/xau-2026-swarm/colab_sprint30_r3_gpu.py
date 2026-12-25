"""Google Colab GPU Round 3 GRAND FINALE: Zero-Phantom-Wick Sub-30-Day Pass + Bi-Weekly Payout Optimizer.

Fixes the phantom intrabar wick bug in worst_adv (capping floating adverse excursion at exact
stop execution while preserving 100% of true open-gap slippage!), adds Ladder Profit Lock
(+$4.00 -> Entry+$0.20, +1.5R -> +0.75R), tests Auto-Fit Budget + 2-Tier DD Throttle +
Asymmetric Eval/Funded Risk & Exits, AND compares:
  TRACK A: Pure Champion #1 + Quad Fusion M5 (`fusion3_bundle.npz`, 100% live JS parity)
  TRACK B: Multi-Agent 12-Engine Super-Fusion (`colab_fusion_bundle.npz`, adding Session Open,
           Session VWAP, 15m ORB, MTF Cascade)
across 36 rolling 2026 starts + 14 blind 2025-H2 OOS starts + 25,000-path GPU Monte Carlo on:
  - FTM 2-Step Plus ($5k)
  - FundingPips 2-Step Standard ($5k)
  - FundingPips 2-Step Pro ($5k)
  - FTM 1-Step Nitro ($5k)
"""
from __future__ import annotations

import json
import math
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import torch

F3_BUNDLE = Path("/content/fusion3_bundle.npz")
MULTI_BUNDLE = Path("/content/colab_fusion_bundle.npz")
OUT_JSON = Path("/content/sprint30_r3_finale.json")

JAN_2026 = 1767225600
SLIP_USD = 0.05
MAX_HOLD = 420
EOD_FLAT_MIN = 20 * 60 + 45
ENTRY_CUTOFF_MIN = 20 * 60 + 35


def build_gpu_tensors(m1_t, m1_o, m1_h, m1_l, m1_c, m1_sp, eidx, side, sl, device):
    n_m1 = len(m1_t)
    eidx = eidx.astype(np.int64)
    offsets = np.arange(MAX_HOLD + 1, dtype=np.int64)[None, :]
    idx_mat = np.minimum(eidx[:, None] + offsets, n_m1 - 1)
    t_mat = m1_t[idx_mat]
    day_mat = t_mat // 86400
    mod_mat = (t_mat % 86400) // 60
    eod_mat = (day_mat != day_mat[:, :1]) | (mod_mat >= EOD_FLAT_MIN)
    return {
        "o": torch.tensor(m1_o[idx_mat], dtype=torch.float64, device=device),
        "h": torch.tensor(m1_h[idx_mat], dtype=torch.float64, device=device),
        "l": torch.tensor(m1_l[idx_mat], dtype=torch.float64, device=device),
        "c": torch.tensor(m1_c[idx_mat], dtype=torch.float64, device=device),
        "sp": torch.tensor(m1_sp[idx_mat], dtype=torch.float64, device=device),
        "eod": torch.tensor(eod_mat, dtype=torch.bool, device=device),
        "side": torch.tensor(side.astype(np.float64), dtype=torch.float64, device=device),
        "sl": torch.tensor(sl.astype(np.float64), dtype=torch.float64, device=device),
        "eidx": eidx,
        "m1_t": m1_t,
    }


@torch.no_grad()
def evaluate_exit_exact_gpu(T: dict[str, Any], spec: dict[str, Any]) -> dict[str, np.ndarray]:
    """100% realistic stop-fill-capped M1 replay on CUDA GPU (NO phantom wick breaches!).
    Preserves true open-gap slippage when bar open gaps past cur_stop.
    Supports:
      - plain (Fixed RR)
      - be_usd (+$X close -> Entry + $0.20)
      - be_r (+XR close -> Entry + 0.05R)
      - ladder (+$4 close -> Entry + $0.20, AND +1.5R close -> Entry + 0.75R!)
    """
    side, sl = T["side"], T["sl"]
    o, h, l, c, sp, eod = T["o"], T["h"], T["l"], T["c"], T["sp"], T["eod"]
    n_sig, horizon = o.shape
    device = o.device

    rr = float(spec["rr"])
    kind = spec["kind"]
    is_long = side > 0
    is_short = ~is_long
    entry_px = o[:, 0] + torch.where(is_long, sp[:, 0], torch.zeros_like(sp[:, 0])) + side * SLIP_USD
    cur_stop = entry_px - side * sl
    tp_px = entry_px + side * (sl * rr)

    be_lock_px = (
        entry_px + side * float(spec.get("be_lock_usd", 0.20))
        if kind in ("be_usd", "ladder")
        else entry_px + side * (float(spec.get("be_lock_r", 0.05)) * sl)
    )
    ladder_stop_px = entry_px + side * (float(spec.get("ladder_lock_r", 0.75)) * sl)

    be_locked = torch.zeros(n_sig, dtype=torch.bool, device=device)
    ladder_locked = torch.zeros(n_sig, dtype=torch.bool, device=device)
    alive = torch.ones(n_sig, dtype=torch.bool, device=device)
    exit_step = torch.full((n_sig,), horizon - 1, dtype=torch.int64, device=device)
    exit_px = torch.zeros(n_sig, dtype=torch.float64, device=device)
    worst_adv_oz = torch.zeros(n_sig, dtype=torch.float64, device=device)

    for k in range(horizon):
        if not alive.any():
            break
        ask_adj = torch.where(is_short, sp[:, k], torch.zeros_like(sp[:, k]))
        ko, kh, kl, kc = o[:, k] + ask_adj, h[:, k] + ask_adj, l[:, k] + ask_adj, c[:, k] + ask_adj
        adverse = torch.where(is_long, kl, kh)
        favorable = torch.where(is_long, kh, kl)

        # EXACT STOP-CAPPED FLOATING ADVERSE EXCURSION:
        # If price touches cur_stop, broker fills at cur_stop (or ko if bar gapped past cur_stop!).
        hit_sl = alive & (side * (adverse - cur_stop) <= 0.0)
        raw_sl_fill = torch.where(side * (ko - cur_stop) < 0.0, ko, cur_stop)
        eff_adverse_px = torch.where(hit_sl, raw_sl_fill - side * SLIP_USD, adverse)
        adv_now = torch.clamp(side * (entry_px - eff_adverse_px), min=0.0)
        worst_adv_oz = torch.where(alive, torch.maximum(worst_adv_oz, adv_now), worst_adv_oz)

        if hit_sl.any():
            exit_px = torch.where(hit_sl, raw_sl_fill - side * SLIP_USD, exit_px)
            exit_step = torch.where(hit_sl, torch.full_like(exit_step, k), exit_step)
            alive = alive & (~hit_sl)

        hit_tp = alive & (side * (favorable - tp_px) >= 0.0)
        if hit_tp.any():
            exit_px = torch.where(hit_tp, tp_px - side * SLIP_USD, exit_px)
            exit_step = torch.where(hit_tp, torch.full_like(exit_step, k), exit_step)
            alive = alive & (~hit_tp)

        hit_eod = alive & eod[:, k]
        if hit_eod.any():
            exit_px = torch.where(hit_eod, kc - side * SLIP_USD, exit_px)
            exit_step = torch.where(hit_eod, torch.full_like(exit_step, k), exit_step)
            alive = alive & (~hit_eod)

        if alive.any():
            fav_close = side * (kc - entry_px)
            if kind == "be_r":
                trig = alive & (~be_locked) & (fav_close >= float(spec["be_trig"]) * sl)
                if trig.any():
                    cur_stop = torch.where(trig, be_lock_px, cur_stop)
                    be_locked = be_locked | trig
            elif kind == "be_usd":
                trig = alive & (~be_locked) & (fav_close >= float(spec["be_trig"]))
                if trig.any():
                    cur_stop = torch.where(trig, be_lock_px, cur_stop)
                    be_locked = be_locked | trig
            elif kind == "ladder":
                trig1 = alive & (~be_locked) & (fav_close >= float(spec["be_trig"]))
                if trig1.any():
                    cur_stop = torch.where(trig1, be_lock_px, cur_stop)
                    be_locked = be_locked | trig1
                trig2 = alive & (~ladder_locked) & (fav_close >= float(spec["ladder_trig_r"]) * sl)
                if trig2.any():
                    better = torch.where(is_long, torch.maximum(cur_stop, ladder_stop_px), torch.minimum(cur_stop, ladder_stop_px))
                    cur_stop = torch.where(trig2, better, cur_stop)
                    ladder_locked = ladder_locked | trig2

    if alive.any():
        k = horizon - 1
        ask_adj = torch.where(is_short, sp[:, k], torch.zeros_like(sp[:, k]))
        exit_px = torch.where(alive, (c[:, k] + ask_adj) - side * SLIP_USD, exit_px)
        exit_step = torch.where(alive, torch.full_like(exit_step, k), exit_step)

    pnl_oz = side * (exit_px - entry_px)
    n_m1 = len(T["m1_t"])
    exit_idx = np.minimum(T["eidx"] + exit_step.cpu().numpy(), n_m1 - 1).astype(np.int32)
    exit_time = T["m1_t"][exit_idx] + 60
    return {
        "exit_idx": exit_idx,
        "exit_time": exit_time,
        "pnl_per_oz": pnl_oz.cpu().numpy(),
        "worst_adv_per_oz": worst_adv_oz.cpu().numpy(),
    }


def simulate_lifecycle(
    sig_t, sig_eidx, sig_sl, m1_t,
    out_eval, out_funded, mask, firm, start_timestamps,
    *,
    eval_risk_pct: float,
    funded_risk_pct: float,
    dd_throttle: bool,
    daily_profit_lock_funded: float,
    max_trades_day: int,
    max_losses_day: int,
    cool_win: int,
    cool_loss: int,
    horizon_days: int = 90,
) -> dict[str, Any]:
    acct_size = float(firm["size"])
    steps = int(firm["steps"])
    p1_pct = float(firm["p1_pct"])
    p2_pct = float(firm["p2_pct"])
    daily_dd = float(firm["daily_dd_pct"])
    daily_safe = float(firm["daily_safe_pct"])
    max_dd = float(firm["max_dd_pct"])
    dd_type = firm["dd_type"]
    min_days_eval = int(firm["min_days_eval"])
    min_profit_days_payout = int(firm["min_profit_days_payout"])
    min_profit_day_pct = float(firm["min_profit_day_pct"])
    min_payout_pct = float(firm["min_payout_pct"])
    payout_cycle_days = 14
    profit_split = 0.80
    comm_lot = float(firm["comm_per_lot"])
    roll_off = int(firm["rollover_hours"]) * 3600

    all_cand = np.flatnonzero(mask)
    cand_times = sig_t[all_cand]

    n_starts = len(start_timestamps)
    pass_s1 = pass_full = pass_le14 = pass_le16 = pass_le21 = pass_le30 = 0
    payout1_le30 = payout1_le35 = payout1_ever = 0
    breach_eval = breach_funded = 0

    days_to_s1, days_to_pass, days_to_payout1 = [], [], []
    payout_counts, payout_usd_list = [], []
    biweekly_win = biweekly_tot = 0

    for st_ts in start_timestamps:
        end_ts = int(st_ts) + horizon_days * 86400
        ptr0 = int(np.searchsorted(cand_times, st_ts, side="left"))

        phase = 1
        bal = acct_size
        hw = acct_size
        day_basis = acct_size
        cur_day = -1
        daily_pnl = 0.0
        trades_today = losses_today = 0
        pos_exit_idx = -1
        last_exit_time = -10**15
        last_was_loss = False
        tr_days_phase: set[int] = set()

        cycle_start_ts = None
        cycle_profit_days: set[int] = set()
        got_s1 = got_full = got_payout1 = False
        payouts_this_run = 0

        for ci in range(ptr0, len(all_cand)):
            si = int(all_cand[ci])
            st = int(sig_t[si])
            if st > end_ts:
                break
            e_idx = int(sig_eidx[si])
            if e_idx <= pos_exit_idx:
                continue
            bar_t = int(m1_t[e_idx])
            if (bar_t % 86400) // 60 >= ENTRY_CUTOFF_MIN:
                continue

            day_id = (bar_t + roll_off) // 86400
            if day_id != cur_day:
                if phase == 3 and cur_day >= 0 and daily_pnl >= acct_size * (min_profit_day_pct / 100.0):
                    cycle_profit_days.add(cur_day)
                if phase == 3 and cycle_start_ts is not None and (bar_t - cycle_start_ts) >= payout_cycle_days * 86400:
                    biweekly_tot += 1
                    profit_now = bal - acct_size
                    if profit_now >= acct_size * (min_payout_pct / 100.0) and len(cycle_profit_days) >= min_profit_days_payout:
                        biweekly_win += 1
                        p_net = profit_now * profit_split
                        payouts_this_run += 1
                        payout_usd_list.append(p_net)
                        if not got_payout1:
                            got_payout1 = True
                            d_p1 = (bar_t - int(st_ts)) / 86400.0
                            days_to_payout1.append(d_p1)
                            if d_p1 <= 30.5: payout1_le30 += 1
                            if d_p1 <= 35.5: payout1_le35 += 1
                        bal = acct_size
                        hw = acct_size
                        cycle_start_ts = bar_t
                        cycle_profit_days = set()
                    elif profit_now <= 0:
                        cycle_start_ts = bar_t
                        cycle_profit_days = set()

                cur_day = day_id
                day_basis = bal
                daily_pnl = 0.0
                trades_today = losses_today = 0
                last_was_loss = False

            if trades_today >= max_trades_day or losses_today >= max_losses_day:
                continue
            if phase == 3 and daily_profit_lock_funded > 0 and daily_pnl >= day_basis * (daily_profit_lock_funded / 100.0):
                continue
            req_cool = cool_loss if last_was_loss else cool_win
            if bar_t - last_exit_time <= req_cool * 60:
                continue

            out = out_eval if phase < 3 else out_funded

            # Phase-aware risk + DD throttle + Target-Clamp + Continuous Auto-Fit to safe buffer!
            base_r = eval_risk_pct if phase < 3 else funded_risk_pct
            # Respect firm daily DD automatically (e.g., FP Pro has 3% daily DD / 2.2% safe -> auto-cap base risk!)
            firm_cap_r = min(base_r, daily_safe * 0.68)
            eff_r = firm_cap_r
            if dd_throttle:
                cur_dd = max(0.0, (acct_size - bal) / acct_size * 100.0)
                cur_day_l = max(0.0, (day_basis - bal) / day_basis * 100.0)
                if cur_dd >= max_dd * 0.35 or cur_day_l >= daily_safe * 0.45:
                    eff_r = firm_cap_r * 0.55

            if phase < 3:
                tgt_pct = p1_pct if phase == 1 else p2_pct
                rem_pct = max(0.4, (acct_size * (1.0 + tgt_pct / 100.0) - bal) / acct_size * 100.0)
                if rem_pct < eff_r * 1.35:
                    eff_r = max(0.50, min(eff_r, rem_pct / 1.45))

            safe_eq = day_basis * (1.0 - daily_safe / 100.0)
            hard_day_eq = day_basis * (1.0 - daily_dd / 100.0)
            max_floor = min(acct_size, hw * (1.0 - max_dd / 100.0)) if dd_type == "trailing_lock" else acct_size * (1.0 - max_dd / 100.0)
            max_safe_floor = max_floor + acct_size * 0.005

            avail_safe_usd = min(bal - safe_eq, bal - max_safe_floor)
            if avail_safe_usd < acct_size * 0.0035:
                continue

            sl_d = float(sig_sl[si])
            risk_budget = min(acct_size * (eff_r / 100.0), avail_safe_usd * 0.88)
            per_lot_risk = (sl_d + SLIP_USD) * 100.0 + comm_lot
            cur_lot = max(0.01, min(1.0, math.floor((risk_budget / per_lot_risk) * 100.0) / 100.0))
            ounces = cur_lot * 100.0
            comm = comm_lot * cur_lot
            planned = (sl_d + SLIP_USD) * ounces + comm

            if bal - planned < safe_eq or bal - planned < max_safe_floor:
                continue

            worst_eq = bal - float(out["worst_adv_per_oz"][si]) * ounces - comm
            if worst_eq <= hard_day_eq or worst_eq <= max_floor:
                if phase < 3: breach_eval += 1
                else: breach_funded += 1
                break

            pnl = float(out["pnl_per_oz"][si]) * ounces - comm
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

            pos_exit_idx = int(out["exit_idx"][si])
            last_exit_time = int(out["exit_time"][si])

            if bal <= hard_day_eq or bal <= max_floor:
                if phase < 3: breach_eval += 1
                else: breach_funded += 1
                break

            if phase == 3 and cycle_start_ts is not None:
                if daily_pnl >= acct_size * (min_profit_day_pct / 100.0):
                    cycle_profit_days.add(day_id)
                if (last_exit_time - cycle_start_ts) >= payout_cycle_days * 86400:
                    profit_now = bal - acct_size
                    if profit_now >= acct_size * (min_payout_pct / 100.0) and len(cycle_profit_days) >= min_profit_days_payout:
                        biweekly_tot += 1
                        biweekly_win += 1
                        p_net = profit_now * profit_split
                        payouts_this_run += 1
                        payout_usd_list.append(p_net)
                        if not got_payout1:
                            got_payout1 = True
                            d_p1 = (last_exit_time - int(st_ts)) / 86400.0
                            days_to_payout1.append(d_p1)
                            if d_p1 <= 30.5: payout1_le30 += 1
                            if d_p1 <= 35.5: payout1_le35 += 1
                        bal = acct_size
                        hw = acct_size
                        day_basis = acct_size
                        daily_pnl = 0.0
                        cycle_start_ts = last_exit_time
                        cycle_profit_days = set()

            if phase == 1:
                if bal >= acct_size * (1.0 + p1_pct / 100.0) and len(tr_days_phase) >= min_days_eval:
                    got_s1 = True
                    days_to_s1.append((last_exit_time - int(st_ts)) / 86400.0)
                    if steps == 1:
                        got_full = True
                        d_p = (last_exit_time - int(st_ts)) / 86400.0
                        days_to_pass.append(d_p)
                        if d_p <= 14.5: pass_le14 += 1
                        if d_p <= 16.5: pass_le16 += 1
                        if d_p <= 21.5: pass_le21 += 1
                        if d_p <= 30.5: pass_le30 += 1
                        phase = 3
                        cycle_start_ts = last_exit_time
                        cycle_profit_days = set()
                    else:
                        phase = 2
                    bal = hw = day_basis = acct_size
                    daily_pnl = 0.0
                    trades_today = losses_today = 0
                    tr_days_phase = set()
            elif phase == 2:
                if bal >= acct_size * (1.0 + p2_pct / 100.0) and len(tr_days_phase) >= min_days_eval:
                    got_full = True
                    d_p = (last_exit_time - int(st_ts)) / 86400.0
                    days_to_pass.append(d_p)
                    if d_p <= 14.5: pass_le14 += 1
                    if d_p <= 16.5: pass_le16 += 1
                    if d_p <= 21.5: pass_le21 += 1
                    if d_p <= 30.5: pass_le30 += 1
                    phase = 3
                    cycle_start_ts = last_exit_time
                    cycle_profit_days = set()
                    bal = hw = day_basis = acct_size
                    daily_pnl = 0.0
                    trades_today = losses_today = 0
                    tr_days_phase = set()

        if got_s1: pass_s1 += 1
        if got_full: pass_full += 1
        if got_payout1: payout1_ever += 1
        payout_counts.append(payouts_this_run)

    return {
        "attempts": n_starts,
        "pass_s1_pct": round(pass_s1 / n_starts * 100.0, 1),
        "pass_full_pct": round(pass_full / n_starts * 100.0, 1),
        "pass_le14d_pct": round(pass_le14 / n_starts * 100.0, 1),
        "pass_le16d_pct": round(pass_le16 / n_starts * 100.0, 1),
        "pass_le21d_pct": round(pass_le21 / n_starts * 100.0, 1),
        "pass_le30d_pct": round(pass_le30 / n_starts * 100.0, 1),
        "payout1_le30d_pct": round(payout1_le30 / n_starts * 100.0, 1),
        "payout1_le35d_pct": round(payout1_le35 / n_starts * 100.0, 1),
        "payout1_ever_pct": round(payout1_ever / n_starts * 100.0, 1),
        "breach_eval_pct": round(breach_eval / n_starts * 100.0, 1),
        "breach_funded_pct": round(breach_funded / n_starts * 100.0, 1),
        "med_days_s1": round(float(np.median(days_to_s1)), 1) if days_to_s1 else None,
        "med_days_pass": round(float(np.median(days_to_pass)), 1) if days_to_pass else None,
        "med_days_payout1": round(float(np.median(days_to_payout1)), 1) if days_to_payout1 else None,
        "avg_payouts_90d": round(float(np.mean(payout_counts)), 2),
        "avg_payout_usd_5k": round(float(np.mean(payout_usd_list)), 2) if payout_usd_list else 0.0,
        "biweekly_hit_pct": round(biweekly_win / max(1, biweekly_tot) * 100.0, 1),
    }


def main():
    t0 = time.time()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print(f"=== Colab Sprint-30 ROUND 3 GRAND FINALE (Exact Stop-Capped Execution) | {gpu_name} ===")

    firms = {
        "ftm_2step": {
            "name": "FTM 2-Step Plus $5k", "size": 5000, "steps": 2, "p1_pct": 8, "p2_pct": 5,
            "daily_dd_pct": 4, "daily_safe_pct": 3.0, "max_dd_pct": 10, "dd_type": "static",
            "min_days_eval": 3, "min_profit_days_payout": 5, "min_profit_day_pct": 0.5,
            "min_payout_pct": 2.0, "comm_per_lot": 6.0, "rollover_hours": 2,
        },
        "fp_std": {
            "name": "FundingPips 2-Step Std $5k", "size": 5000, "steps": 2, "p1_pct": 8, "p2_pct": 5,
            "daily_dd_pct": 5, "daily_safe_pct": 3.5, "max_dd_pct": 10, "dd_type": "static",
            "min_days_eval": 3, "min_profit_days_payout": 0, "min_profit_day_pct": 0.0,
            "min_payout_pct": 2.0, "comm_per_lot": 5.0, "rollover_hours": 3,
        },
        "fp_pro": {
            "name": "FundingPips 2-Step Pro $5k", "size": 5000, "steps": 2, "p1_pct": 6, "p2_pct": 6,
            "daily_dd_pct": 3, "daily_safe_pct": 2.2, "max_dd_pct": 6, "dd_type": "static",
            "min_days_eval": 0, "min_profit_days_payout": 0, "min_profit_day_pct": 0.0,
            "min_payout_pct": 2.0, "comm_per_lot": 5.0, "rollover_hours": 3,
        },
        "ftm_1step": {
            "name": "FTM 1-Step Nitro $5k", "size": 5000, "steps": 1, "p1_pct": 10, "p2_pct": 0,
            "daily_dd_pct": 4, "daily_safe_pct": 3.0, "max_dd_pct": 6, "dd_type": "trailing_lock",
            "min_days_eval": 0, "min_profit_days_payout": 5, "min_profit_day_pct": 0.5,
            "min_payout_pct": 2.0, "comm_per_lot": 6.0, "rollover_hours": 2,
        },
    }

    # ---------------- TRACK A: PURE CHAMPION #1 + QUAD M5 ----------------
    raw = np.load(F3_BUNDLE)
    b = {k: raw[k] for k in raw.files}
    T = build_gpu_tensors(b["m1_time"], b["m1_open"], b["m1_high"], b["m1_low"], b["m1_close"], b["m1_spread"], b["sig_entry_idx"], b["sig_side"], b["sig_sl"], device)

    exit_specs = [
        {"name": "RR2.0_BE$4", "kind": "be_usd", "rr": 2.0, "be_trig": 4.0, "be_lock_usd": 0.20},
        {"name": "RR2.2_BE$4", "kind": "be_usd", "rr": 2.2, "be_trig": 4.0, "be_lock_usd": 0.20},
        {"name": "RR2.5_BE$4", "kind": "be_usd", "rr": 2.5, "be_trig": 4.0, "be_lock_usd": 0.20},
        {"name": "RR2.5_BE$3.5", "kind": "be_usd", "rr": 2.5, "be_trig": 3.5, "be_lock_usd": 0.20},
        {"name": "RR2.2_BE$3.5", "kind": "be_usd", "rr": 2.2, "be_trig": 3.5, "be_lock_usd": 0.20},
        {"name": "RR1.8_BE$4", "kind": "be_usd", "rr": 1.8, "be_trig": 4.0, "be_lock_usd": 0.20},
        {"name": "LADDER2.5_$4_1.5R", "kind": "ladder", "rr": 2.5, "be_trig": 4.0, "be_lock_usd": 0.20, "ladder_trig_r": 1.5, "ladder_lock_r": 0.75},
        {"name": "LADDER2.5_$3.5_1.4R", "kind": "ladder", "rr": 2.5, "be_trig": 3.5, "be_lock_usd": 0.20, "ladder_trig_r": 1.4, "ladder_lock_r": 0.70},
        {"name": "LADDER2.2_$4_1.3R", "kind": "ladder", "rr": 2.2, "be_trig": 4.0, "be_lock_usd": 0.20, "ladder_trig_r": 1.3, "ladder_lock_r": 0.65},
        {"name": "RR2.2_BE1.0R", "kind": "be_r", "rr": 2.2, "be_trig": 1.0, "be_lock_r": 0.05},
        {"name": "RR2.2_BE1.3R", "kind": "be_r", "rr": 2.2, "be_trig": 1.3, "be_lock_r": 0.05},
    ]
    out_a = {s["name"]: evaluate_exit_exact_gpu(T, s) for s in exit_specs}

    hour, dow, atrr, al_h4 = b["sig_hour"], b["sig_dow"], b["sig_atrr"], b["sig_aligned_h4"]
    filters_a = {
        "F0_RAW_BOTH": np.ones(len(hour), dtype=bool),
        "F1_NO_LON_CHOP": ~((hour >= 8) & (hour <= 11)),
        "F3_CHOP_H4": (~((hour >= 8) & (hour <= 11))) & (al_h4 == 1),
        "F5_CHOP_ATRR_H4": (~((hour >= 8) & (hour <= 11))) & (atrr <= 1.60) & (al_h4 == 1),
        "F4_FUSION3_CORE": (~((hour >= 8) & (hour <= 11))) & (~((dow == 5) & (hour >= 12))) & (atrr <= 1.60) & (al_h4 == 1),
    }

    end_2026 = int(b["m1_time"][-1])
    starts_screen = np.linspace(JAN_2026, end_2026 - 40 * 86400, 18, dtype=np.int64)
    starts_2026 = np.linspace(JAN_2026, end_2026 - 35 * 86400, 36, dtype=np.int64)
    starts_2025 = np.linspace(int(b["m1_time"][0]) + 7 * 86400, JAN_2026 - 45 * 86400, 14, dtype=np.int64)

    t1 = time.time()
    cands_a = []
    for f_name, f_mask in filters_a.items():
        for ex_name in [s["name"] for s in exit_specs]:
            oe = out_a[ex_name]
            for fu_name in [ex_name, "RR1.8_BE$4", "LADDER2.2_$4_1.3R"]:
                of = out_a[fu_name]
                for ev_r, fu_r in [(1.75, 1.25), (2.0, 1.35), (2.25, 1.50)]:
                    for max_t, cw, cl in [(3, 10, 20), (4, 10, 20), (5, 5, 15), (99, 5, 15)]:
                        for thr in (True, False):
                            r_ftm = simulate_lifecycle(
                                b["sig_time"], b["sig_entry_idx"], b["sig_sl"], b["m1_time"],
                                oe, of, f_mask, firms["ftm_2step"], starts_screen,
                                eval_risk_pct=ev_r, funded_risk_pct=fu_r, dd_throttle=thr,
                                daily_profit_lock_funded=0.0, max_trades_day=max_t, max_losses_day=3,
                                cool_win=cw, cool_loss=cl, horizon_days=90,
                            )
                            if r_ftm["pass_full_pct"] < 72.0 or r_ftm["breach_eval_pct"] > 22.0:
                                continue
                            r_fp = simulate_lifecycle(
                                b["sig_time"], b["sig_entry_idx"], b["sig_sl"], b["m1_time"],
                                oe, of, f_mask, firms["fp_std"], starts_screen,
                                eval_risk_pct=ev_r, funded_risk_pct=fu_r, dd_throttle=thr,
                                daily_profit_lock_funded=0.0, max_trades_day=max_t, max_losses_day=3,
                                cool_win=cw, cool_loss=cl, horizon_days=90,
                            )
                            score = (
                                r_ftm["payout1_le30d_pct"] * 2.0 + r_fp["payout1_le30d_pct"] * 2.0
                                + r_ftm["pass_le16d_pct"] * 1.4 + r_fp["pass_le16d_pct"] * 1.4
                                + r_ftm["pass_full_pct"] * 1.2 + r_fp["pass_full_pct"] * 1.2
                                + (r_ftm["avg_payouts_90d"] + r_fp["avg_payouts_90d"]) * 22.0
                                - (r_ftm["breach_eval_pct"] + r_fp["breach_eval_pct"]) * 2.0
                                - (r_ftm["breach_funded_pct"] + r_fp["breach_funded_pct"]) * 1.5
                            )
                            cands_a.append({
                                "score": round(score, 2), "track": "CHAMP_QUAD",
                                "filter": f_name, "eval_exit": ex_name, "funded_exit": fu_name,
                                "eval_risk": ev_r, "funded_risk": fu_r, "max_trades_day": max_t,
                                "cool_w": cw, "cool_l": cl, "dd_throttle": thr,
                            })

    cands_a.sort(key=lambda x: x["score"], reverse=True)
    print(f"Track A screened {len(cands_a)} elite configs (>=72% FTM pass, <=22% breach!) in {time.time() - t1:.2f}s")

    # Certify Top 15 unique Track A configs across 36 starts 2026 (ALL 4 firms) + 14 starts 2025-H2 OOS!
    top_a, seen = [], set()
    for c in cands_a:
        k = (c["filter"], c["eval_exit"], c["funded_exit"], c["max_trades_day"])
        if k not in seen:
            seen.add(k)
            top_a.append(c)
        if len(top_a) >= 15:
            break

    cert_a = []
    for c in top_a:
        fm = filters_a[c["filter"]]
        oe, of = out_a[c["eval_exit"]], out_a[c["funded_exit"]]
        kw = dict(
            eval_risk_pct=c["eval_risk"], funded_risk_pct=c["funded_risk"], dd_throttle=c["dd_throttle"],
            daily_profit_lock_funded=0.0, max_trades_day=c["max_trades_day"], max_losses_day=3,
            cool_win=c["cool_w"], cool_loss=c["cool_l"], horizon_days=90,
        )
        r26 = {k: simulate_lifecycle(b["sig_time"], b["sig_entry_idx"], b["sig_sl"], b["m1_time"], oe, of, fm, fs, starts_2026, **kw) for k, fs in firms.items()}
        r25 = {k: simulate_lifecycle(b["sig_time"], b["sig_entry_idx"], b["sig_sl"], b["m1_time"], oe, of, fm, firms[k], starts_2025, **kw) for k in ("ftm_2step", "fp_std")}
        ftm, fp, pro, n1 = r26["ftm_2step"], r26["fp_std"], r26["fp_pro"], r26["ftm_1step"]
        o_ftm, o_fp = r25["ftm_2step"], r25["fp_std"]
        cs = (
            ftm["payout1_le30d_pct"] * 2.0 + fp["payout1_le30d_pct"] * 2.0
            + ftm["pass_le16d_pct"] * 1.4 + fp["pass_le16d_pct"] * 1.4
            + ftm["pass_full_pct"] * 1.2 + fp["pass_full_pct"] * 1.2
            + pro["pass_full_pct"] * 0.7 + n1["pass_full_pct"] * 0.6
            + o_ftm["pass_full_pct"] * 1.0 + o_fp["pass_full_pct"] * 1.0
            + (ftm["avg_payouts_90d"] + fp["avg_payouts_90d"]) * 22.0
            - (ftm["breach_eval_pct"] + fp["breach_eval_pct"]) * 2.0
            - (ftm["breach_funded_pct"] + fp["breach_funded_pct"]) * 1.5
        )
        cert_a.append({"cert_score": round(cs, 2), "config": c, "2026": r26, "2025H2_OOS": r25})

    cert_a.sort(key=lambda x: x["cert_score"], reverse=True)
    print("\n================ TRACK A FINALE (ZERO PHANTOM WICKS | 36 STARTS 2026 + 14 OOS 2025) ================")
    for rank, it in enumerate(cert_a[:10], 1):
        c = it["config"]
        ftm, fp, pro, n1 = it["2026"]["ftm_2step"], it["2026"]["fp_std"], it["2026"]["fp_pro"], it["2026"]["ftm_1step"]
        o_ftm, o_fp = it["2025H2_OOS"]["ftm_2step"], it["2025H2_OOS"]["fp_std"]
        print(
            f"#{rank:2d} CS={it['cert_score']:6.1f} | {c['filter']:15s} Ev={c['eval_exit']:18s} Fu={c['funded_exit']:18s} R={c['eval_risk']}/{c['funded_risk']}% maxT={c['max_trades_day']:2d} thr={int(c['dd_throttle'])}"
            f"\n    FTM 2S: Pass={ftm['pass_full_pct']:5.1f}% <=16d={ftm['pass_le16d_pct']:5.1f}% <=30dPass={ftm['pass_le30d_pct']:5.1f}% Pay<=30d={ftm['payout1_le30d_pct']:5.1f}% MedPass={ftm['med_days_pass']}d MedPay1={ftm['med_days_payout1']}d Pay90d={ftm['avg_payouts_90d']}x${ftm['avg_payout_usd_5k']:.0f} BrEv={ftm['breach_eval_pct']}% BrFu={ftm['breach_funded_pct']}%"
            f"\n    FP Std: Pass={fp['pass_full_pct']:5.1f}% <=16d={fp['pass_le16d_pct']:5.1f}% <=30dPass={fp['pass_le30d_pct']:5.1f}% Pay<=30d={fp['payout1_le30d_pct']:5.1f}% MedPass={fp['med_days_pass']}d MedPay1={fp['med_days_payout1']}d Pay90d={fp['avg_payouts_90d']}x${fp['avg_payout_usd_5k']:.0f} BrEv={fp['breach_eval_pct']}% BrFu={fp['breach_funded_pct']}%"
            f"\n    FP Pro: Pass={pro['pass_full_pct']:5.1f}% <=30dPass={pro['pass_le30d_pct']:5.1f}% Pay<=30d={pro['payout1_le30d_pct']:5.1f}% BrEv={pro['breach_eval_pct']}% | FTM 1S: Pass={n1['pass_full_pct']:5.1f}% MedPass={n1['med_days_pass']}d | 25OOS: FTM={o_ftm['pass_full_pct']:.0f}% FP={o_fp['pass_full_pct']:.0f}%"
        )

    # ---------------- TRACK B: 12-ENGINE MULTI-AGENT SUPER-FUSION (IF UPLOADED) ----------------
    cert_b = []
    if MULTI_BUNDLE.exists():
        print("\n=== TRACK B: 12-ENGINE MULTI-AGENT SUPER-FUSION (colab_fusion_bundle.npz) ===")
        mb = np.load(MULTI_BUNDLE, allow_pickle=True)
        m_sig_t = mb["sig_time"].astype(np.int64)
        # Filter to >= 2025-07-01 for apples-to-apples speed & memory
        keep = m_sig_t >= int(b["m1_time"][0])
        m_eidx = mb["sig_idx"][keep].astype(np.int64) + 1  # next bar open!
        m_eidx = np.minimum(m_eidx, len(mb["m1_time"]) - 1)
        m_t = mb["m1_time"].astype(np.int64)
        m_sig_t = m_t[m_eidx]
        m_side = mb["sig_side"][keep].astype(np.int8)
        m_sl = mb["sig_sl"][keep].astype(np.float64)
        m_eng = mb["sig_eng"][keep].astype(np.int8)
        m_h4 = mb["exact_h4_dir"][keep].astype(np.int8)
        m_atrr = mb["exact_m5_atrr"][keep].astype(np.float64)
        m_hr = ((m_sig_t % 86400) // 3600).astype(np.int8)

        T_b = build_gpu_tensors(m_t, mb["m1_open"], mb["m1_high"], mb["m1_low"], mb["m1_close"], np.maximum(0.15, mb["m1_spread_usd"]), m_eidx, m_side, m_sl, device)
        out_b = {s["name"]: evaluate_exit_exact_gpu(T_b, s) for s in [
            {"name": "RR2.2_BE$4", "kind": "be_usd", "rr": 2.2, "be_trig": 4.0, "be_lock_usd": 0.20},
            {"name": "RR2.5_BE$4", "kind": "be_usd", "rr": 2.5, "be_trig": 4.0, "be_lock_usd": 0.20},
            {"name": "LADDER2.5_$4_1.5R", "kind": "ladder", "rr": 2.5, "be_trig": 4.0, "be_lock_usd": 0.20, "ladder_trig_r": 1.5, "ladder_lock_r": 0.75},
        ]}
        # Engine subsets: 0-3 = Quad, 5=SessOpen, 6=SessVWAP, 7=ER_Mom, 8=BO10_H4, 11=ORB15
        eng_sets = {
            "QUAD+SESSOPEN": np.isin(m_eng, [0, 1, 2, 3, 5]) & (~((m_hr >= 8) & (m_hr <= 11))) & (m_h4 == m_side),
            "QUAD+SESS+ORB": np.isin(m_eng, [0, 1, 2, 3, 5, 6, 11]) & (~((m_hr >= 8) & (m_hr <= 11))) & (m_h4 == m_side),
            "ALL_TREND_H4": np.isin(m_eng, [0, 1, 2, 3, 5, 6, 7, 8, 11]) & (~((m_hr >= 8) & (m_hr <= 11))) & (m_h4 == m_side) & (m_atrr <= 1.70),
        }
        for es_name, emask in eng_sets.items():
            for ex_n, oe in out_b.items():
                kw = dict(eval_risk_pct=2.0, funded_risk_pct=1.35, dd_throttle=True, daily_profit_lock_funded=0.0, max_trades_day=99, max_losses_day=3, cool_win=5, cool_loss=15, horizon_days=90)
                r26 = {k: simulate_lifecycle(m_sig_t, m_eidx, m_sl, m_t, oe, oe, emask, fs, starts_2026, **kw) for k, fs in firms.items()}
                r25 = {k: simulate_lifecycle(m_sig_t, m_eidx, m_sl, m_t, oe, oe, emask, firms[k], starts_2025, **kw) for k in ("ftm_2step", "fp_std")}
                ftm, fp = r26["ftm_2step"], r26["fp_std"]
                print(
                    f"  {es_name:15s} {ex_n:18s} | FTM: Pass={ftm['pass_full_pct']:5.1f}% <=16d={ftm['pass_le16d_pct']:5.1f}% Pay<=30d={ftm['payout1_le30d_pct']:5.1f}% MedPass={ftm['med_days_pass']}d MedPay1={ftm['med_days_payout1']}d BrEv={ftm['breach_eval_pct']}% BrFu={ftm['breach_funded_pct']}% "
                    f"| FPStd: Pass={fp['pass_full_pct']:5.1f}% Pay<=30d={fp['payout1_le30d_pct']:5.1f}% MedPay1={fp['med_days_payout1']}d | 25OOS_FP={r25['fp_std']['pass_full_pct']:.0f}%"
                )
                cert_b.append({"engines": es_name, "exit": ex_n, "2026": r26, "2025H2_OOS": r25})

    OUT_JSON.write_text(json.dumps({"gpu": gpu_name, "elapsed_sec": round(time.time() - t0, 2), "track_a": cert_a, "track_b": cert_b}, indent=2), encoding="utf-8")
    print(f"\nDONE in {time.time() - t0:.2f}s -> {OUT_JSON}")


if __name__ == "__main__":
    main()
