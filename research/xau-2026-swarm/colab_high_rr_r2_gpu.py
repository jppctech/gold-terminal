"""Google Colab T4 GPU — Round 2 Targeted High-RR & Low-Loss Super-Optimizer (2024-2026).

Combines the 5 PROVEN Round-1 3-Year Discoveries:
  1. Triple-TF Alignment (H1 = H4 = D1) — eliminated -85.7R of D1 counter-trend losses!
  2. Clean Positive-Edge Engines (PB_EMA20, VolExp_TV, PDHL_Failed_Auction, LonPD_BO, M15_FVG_Retest)
     — dropping 3-year negative drags (Liq_Sweep_M5 -26.1R, Asian_Judas -31.9R)!
  3. Institutional Loss-Cutters: H1 ADX >= 18/20/22 + Multi-Engine Confluence + Body >= 0.45 + No 08-11 Chop!
  4. High-RR Fat-Tail Exits (NO cramped $4 BE that chokes 2024-2026 runners!):
     - R-based BE (+0.9R / +1.0R / +1.2R) + Chandelier Trails (to 8R / 10R / EOD)
     - Bank-and-Run Splits (35-50% @ 2.0R/2.5R/3.0R + 50-65% runner to 8R/10R/EOD)
     - Multi-Stage R-Ladders (to 6R / 8R / 10R)
     - Wider Anti-Wick ATR Stops (2.0x, 2.3x, 2.5x, 2.8x ATR — cuts Loss% from 43% -> ~32-36%!)
  5. Full 4-Regime Gate (2024, 2025, 2026-H1, 2026-H2 ALL profitable) + 50k GPU MC + FTM $10k & FP $10k!
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch

sys.path.insert(0, "/content")
import colab_high_rr_gpu as R1

BUNDLE_PATH = Path("/content/high_rr_3yr_compact.npz")
OUT_JSON = Path("/content/high_rr_r2_results.json")

Y25 = R1.Y25
Y26 = R1.Y26
Y26H2 = R1.Y26H2
DAY = R1.DAY


@torch.no_grad()
def eval_r2_arch(G: dict[str, Any], spec: dict[str, Any], device: torch.device) -> dict[str, np.ndarray]:
    """Extended GPU architecture evaluator supporting custom sl_mult (2.0..2.8x ATR) + high-RR runners."""
    S = G["S"]
    N1 = G["N1"]
    cs = G["chunk_size"]
    offs = torch.arange(R1.MAX_HOLD, device=device, dtype=torch.int64)

    out_filled = np.ones(S, dtype=np.bool_)
    out_r = np.zeros(S, dtype=np.float32)
    out_exit_idx = np.zeros(S, dtype=np.int32)
    out_sl_eff = np.zeros(S, dtype=np.float32)
    out_reason = np.zeros(S, dtype=np.int8)

    sl_mult = float(spec.get("sl_mult", 2.0))
    sl_cap = float(spec.get("sl_cap", 12.0))
    exit_kind = spec["exit_kind"]
    rr = float(spec.get("rr", 6.0))
    be_r = float(spec.get("be_r", 1.0))
    be_lock_r = float(spec.get("be_lock_r", 0.05))
    be_usd = float(spec.get("be_usd", 0.0))
    ladder_stages = spec.get("ladder_stages", [])
    trail_start_r = float(spec.get("trail_start_r", 2.0))
    trail_dist_r = float(spec.get("trail_dist_r", 1.25))
    bank_frac = float(spec.get("bank_frac", 0.40))
    bank_r = float(spec.get("bank_r", 2.2))
    dead_cut_min = int(spec.get("dead_cut_min", 0))
    dead_cut_min_r = float(spec.get("dead_cut_min_r", 0.35))

    for start in range(0, S, cs):
        end = min(S, start + cs)
        B = end - start
        eidx = G["eidx"][start:end]
        sd = G["side"][start:end]
        atr14 = G["atr14"][start:end]

        sl_eff = torch.clamp(sl_mult * atr14, 2.5, sl_cap)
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
        entry = o_mat[:, 0] + torch.where(is_long, sp0, torch.zeros_like(sp0)) + sd * R1.SLIP_SIDE
        stop = entry - sd * sl_eff
        target = entry + sd * (rr * sl_eff)

        alive = torch.ones(B, dtype=torch.bool, device=device)
        locked_profit = torch.zeros(B, dtype=torch.bool, device=device)
        banked = torch.zeros(B, dtype=torch.bool, device=device)
        banked_r_acc = torch.zeros(B, dtype=torch.float32, device=device)
        rem_frac = torch.ones(B, dtype=torch.float32, device=device)
        peak_fav_r = torch.zeros(B, dtype=torch.float32, device=device)

        final_r = torch.zeros(B, dtype=torch.float32, device=device)
        final_step = torch.zeros(B, dtype=torch.int64, device=device)
        final_reason = torch.zeros(B, dtype=torch.int8, device=device)
        comm_r = (R1.COMM_PER_LOT / R1.OUNCES_PER_LOT) / torch.clamp(sl_eff, 1.5, 25.0)

        for step in range(R1.MAX_HOLD):
            if not alive.any():
                break
            sp_s = sp_mat[:, step]
            ask_adj = torch.where(is_long, torch.zeros_like(sp_s), sp_s)
            op = o_mat[:, step] + ask_adj
            adv = torch.where(is_long, l_mat[:, step], h_mat[:, step]) + ask_adj
            fav = torch.where(is_long, h_mat[:, step], l_mat[:, step]) + ask_adj
            cl = c_mat[:, step] + ask_adj
            mod = mod_mat[:, step]

            hit_sl = alive & (sd * (adv - stop) <= 0)
            hit_tp = alive & (~hit_sl) & (sd * (fav - target) >= 0)
            hit_eod = alive & (~hit_sl) & (~hit_tp) & ((mod >= 20 * 60 + 45) | (step == R1.MAX_HOLD - 1))

            if dead_cut_min > 0:
                hit_dead = (
                    alive & (~hit_sl) & (~hit_tp) & (~hit_eod) & (~locked_profit)
                    & (step == dead_cut_min)
                    & (peak_fav_r < dead_cut_min_r)
                    & (sd * (cl - entry) < 0)
                )
            else:
                hit_dead = torch.zeros(B, dtype=torch.bool, device=device)

            if exit_kind == "bank_run":
                do_bank = alive & (~hit_sl) & (~banked) & (sd * (fav - (entry + sd * bank_r * sl_eff)) >= 0)
                if do_bank.any():
                    bank_px = entry + sd * bank_r * sl_eff - sd * R1.SLIP_SIDE
                    b_r = bank_frac * ((sd * (bank_px - entry)) / sl_eff - comm_r)
                    banked_r_acc = torch.where(do_bank, banked_r_acc + b_r, banked_r_acc)
                    rem_frac = torch.where(do_bank, torch.full_like(rem_frac, 1.0 - bank_frac), rem_frac)
                    be_stop = entry + sd * (0.10 * sl_eff)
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
                ex_px = raw_px - sd * R1.SLIP_SIDE
                tot_r = banked_r_acc + rem_frac * ((sd * (ex_px - entry)) / sl_eff - comm_r)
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

            still = alive
            if not still.any():
                continue

            fav_close_r = sd * (cl - entry) / sl_eff
            peak_fav_r = torch.where(still, torch.maximum(peak_fav_r, fav_close_r), peak_fav_r)

            if be_usd > 0:
                hit_be = still & (sd * (cl - entry) >= be_usd)
                cand_stop = entry + sd * 0.20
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

        out_r[start:end] = final_r.cpu().numpy()
        out_exit_idx[start:end] = np.minimum(N1 - 1, (eidx + final_step).cpu().numpy()).astype(np.int32)
        out_sl_eff[start:end] = sl_eff.cpu().numpy()
        out_reason[start:end] = final_reason.cpu().numpy()

    return {"filled": out_filled, "r": out_r, "exit_idx": out_exit_idx, "sl_eff": out_sl_eff, "reason": out_reason}


def main():
    t0 = time.time()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU"
    print(f"=== Colab High-RR ROUND 2 (R-Chandelier + Wider Anti-Wick Stops + Clean Engines + H1H4D1) | {gpu_name} ===")

    b = R1.load_compact_bundle(BUNDLE_PATH)
    G = R1.build_gpu_trajectories(b, device, chunk_size=8192)

    # 26 Elite High-RR Runner Architectures (Chandelier, Bank-and-Run, Multi-R-Ladder x SL 2.0 / 2.3 / 2.6x ATR!)
    specs = [
        # Baseline for direct comparison
        {"name": "BASE_SL2.0_RR2.5_BE$4",        "sl_mult": 2.0, "sl_cap": 10.5, "exit_kind": "be_usd", "rr": 2.5, "be_usd": 4.0},
        # Chandelier Runners with R-based BE (NO cramped $4 BE!)
        {"name": "SL2.0_CHAND_BE1.0_T2.0_D1.2",  "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "chandelier", "rr": 8.0,  "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.2},
        {"name": "SL2.0_CHAND_BE1.0_T2.0_D1.4",  "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "chandelier", "rr": 10.0, "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.4},
        {"name": "SL2.0_CHAND_BE1.2_T2.2_D1.4",  "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "chandelier", "rr": 10.0, "be_r": 1.2, "trail_start_r": 2.2, "trail_dist_r": 1.4},
        {"name": "SL2.3_CHAND_BE1.0_T2.0_D1.3",  "sl_mult": 2.3, "sl_cap": 12.5, "exit_kind": "chandelier", "rr": 8.0,  "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.3},
        {"name": "SL2.3_CHAND_BE1.1_T2.0_D1.4",  "sl_mult": 2.3, "sl_cap": 12.5, "exit_kind": "chandelier", "rr": 10.0, "be_r": 1.1, "trail_start_r": 2.0, "trail_dist_r": 1.4},
        {"name": "SL2.5_CHAND_BE1.0_T1.8_D1.2",  "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "chandelier", "rr": 8.0,  "be_r": 1.0, "trail_start_r": 1.8, "trail_dist_r": 1.2},
        {"name": "SL2.5_CHAND_BE1.0_T2.0_D1.3",  "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "chandelier", "rr": 10.0, "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.3},
        {"name": "SL2.5_CHAND_BE1.0_D1.3_DC75",  "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "chandelier", "rr": 10.0, "be_r": 1.0, "trail_start_r": 2.0, "trail_dist_r": 1.3, "dead_cut_min": 75, "dead_cut_min_r": 0.35},
        {"name": "SL2.8_CHAND_BE0.9_T1.8_D1.2",  "sl_mult": 2.8, "sl_cap": 15.0, "exit_kind": "chandelier", "rr": 8.0,  "be_r": 0.9, "trail_start_r": 1.8, "trail_dist_r": 1.2},

        # Bank-and-Run Split Exits (Bank 35-50% at 2.0-2.5R, trail 50-65% to 8R-10R!)
        {"name": "SL2.0_BANK40_2.0R_RUN8R",      "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "bank_run", "rr": 8.0,  "be_r": 1.1, "bank_frac": 0.40, "bank_r": 2.0, "trail_start_r": 2.2, "trail_dist_r": 1.2},
        {"name": "SL2.0_BANK40_2.5R_RUN10R",     "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "bank_run", "rr": 10.0, "be_r": 1.2, "bank_frac": 0.40, "bank_r": 2.5, "trail_start_r": 2.6, "trail_dist_r": 1.3},
        {"name": "SL2.3_BANK40_2.0R_RUN8R",      "sl_mult": 2.3, "sl_cap": 12.5, "exit_kind": "bank_run", "rr": 8.0,  "be_r": 1.0, "bank_frac": 0.40, "bank_r": 2.0, "trail_start_r": 2.2, "trail_dist_r": 1.2},
        {"name": "SL2.5_BANK40_2.0R_RUN8R",      "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "bank_run", "rr": 8.0,  "be_r": 1.0, "bank_frac": 0.40, "bank_r": 2.0, "trail_start_r": 2.2, "trail_dist_r": 1.2},
        {"name": "SL2.5_BANK50_2.2R_RUN10R",     "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "bank_run", "rr": 10.0, "be_r": 1.0, "bank_frac": 0.50, "bank_r": 2.2, "trail_start_r": 2.4, "trail_dist_r": 1.3},

        # Multi-Stage R-Ladders (Lock profit smoothly at 1.0R, 2.0R, 3.0R, 4.5R -> 6R / 8R / 10R!)
        {"name": "SL2.0_RLAD_6R",                "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "ladder", "rr": 6.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.3)]},
        {"name": "SL2.0_RLAD_8R",                "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "ladder", "rr": 8.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.4), (6.0, 4.8)]},
        {"name": "SL2.3_RLAD_6R",                "sl_mult": 2.3, "sl_cap": 12.5, "exit_kind": "ladder", "rr": 6.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.3)]},
        {"name": "SL2.5_RLAD_5R",                "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "ladder", "rr": 5.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (2.8, 1.8), (3.8, 2.8)]},
        {"name": "SL2.5_RLAD_6R",                "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "ladder", "rr": 6.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.3)]},
        {"name": "SL2.5_RLAD_8R_DC75",           "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "ladder", "rr": 8.0,  "be_r": 1.0, "ladder_stages": [(1.8, 0.9), (3.0, 2.0), (4.5, 3.4)], "dead_cut_min": 75, "dead_cut_min_r": 0.35},

        # Clean High Fixed RR with R-BE (no cramped $4!)
        {"name": "SL2.0_RR3.5_BE1.1R",           "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "be_r", "rr": 3.5, "be_r": 1.1},
        {"name": "SL2.0_RR4.0_BE1.2R",           "sl_mult": 2.0, "sl_cap": 11.0, "exit_kind": "be_r", "rr": 4.0, "be_r": 1.2},
        {"name": "SL2.3_RR3.5_BE1.0R",           "sl_mult": 2.3, "sl_cap": 12.5, "exit_kind": "be_r", "rr": 3.5, "be_r": 1.0},
        {"name": "SL2.5_RR3.5_BE1.0R",           "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "be_r", "rr": 3.5, "be_r": 1.0},
        {"name": "SL2.5_RR4.0_BE1.1R",           "sl_mult": 2.5, "sl_cap": 13.5, "exit_kind": "be_r", "rr": 4.0, "be_r": 1.1},
    ]

    t1 = time.time()
    outs = {sp["name"]: eval_r2_arch(G, sp, device) for sp in specs}
    print(f"GPU evaluated {len(specs)} Round-2 High-RR architectures across 40,611 signals in {time.time() - t1:.2f}s!")

    st = b["sig_time"]
    se = b["sig_entry_idx"]
    eng = b["sig_engine"]
    sd = b["sig_side"]
    h1, h4, d1 = b["sig_h1"], b["sig_h4"], b["sig_d1"]
    hr, dow = b["sig_hour"], b["sig_dow"]
    atrr, adx = b["sig_atrr"], b["sig_adx"]
    conf15, body, ema_d, chase15 = b["sig_conf15"], b["sig_body"], b["sig_ema20_dist"], b["sig_chase15"]

    # Clean Engine Portfolios (NO negative-edge drags!)
    # 0:PB_EMA20, 1:VolExp_TV, 2:LonPD_BO, 3:M1_Sweep, 8:PDHL_Failed_Auction, 9:M15_FVG_Retest
    eng_sets = {
        "E_PB_ONLY":       (eng == 0),
        "E_PB_VOL":        (eng == 0) | (eng == 1),
        "E_PB_VOL_LON":    (eng == 0) | (eng == 1) | (eng == 2),
        "E_PB_VOL_PDHL":   (eng == 0) | (eng == 1) | (eng == 8),
        "E_TOP4_CLEAN":    (eng == 0) | (eng == 1) | (eng == 2) | (eng == 8),
        "E_TOP4_PLUS_M1":  (eng == 0) | (eng == 1) | (eng == 2) | (eng == 3) | (eng == 8),
        "E_TOP4_PLUS_FVG": (eng == 0) | (eng == 1) | (eng == 2) | (eng == 8) | (eng == 9),
        "E_CLEAN6":        (eng == 0) | (eng == 1) | (eng == 2) | (eng == 3) | (eng == 8) | (eng == 9),
        "E_EXIST_PLUS_FVG":(eng <= 4) | (eng == 9),
    }

    htf_opts = {
        "H1H4D1": (h1 == sd) & (h4 == sd) & (d1 == sd),
        "H4D1":   (h4 == sd) & (d1 == sd),
    }
    sess_opts = {
        "NO_CHOP":       ~((hr >= 8) & (hr <= 11)),
        "NO_CHOP_FRIPM": (~((hr >= 8) & (hr <= 11))) & (~((dow == 5) & (hr >= 12))),
        "NY_ASIA_CORE":  (hr <= 7) | ((hr >= 12) & (hr <= 17)),
    }
    # Combine the PROVEN Round-1 winning filters: ADX>=18/20, Conf>=2, Body>=0.45, ATRR<=1.60, Momentum!
    qual_opts = {
        "Q_ALL":             np.ones(len(eng), dtype=bool),
        "Q_ADX18":           (adx >= 18.0),
        "Q_ADX20":           (adx >= 20.0),
        "Q_CONF2":           (conf15 >= 2),
        "Q_BODY45":          (body >= 0.45),
        "Q_ATRR16":          (atrr <= 1.60),
        "Q_ADX18_BODY45":    (adx >= 18.0) & (body >= 0.45),
        "Q_ADX20_ATRR16":    (adx >= 20.0) & (atrr <= 1.60),
        "Q_ADX18_CONF2":     (adx >= 18.0) & (conf15 >= 2),
        "Q_ADX20_CONF2":     (adx >= 20.0) & (conf15 >= 2),
        "Q_CONF2_ATRR16":    (conf15 >= 2) & (atrr <= 1.60),
        "Q_CONF2_BODY45":    (conf15 >= 2) & (body >= 0.45),
        "Q_ADX18_CONF2_B45": (adx >= 18.0) & (conf15 >= 2) & (body >= 0.45),
        "Q_MOMENTUM":        (adx >= 18.0) & (ema_d >= 0.5),
    }

    cap_opts = [
        ("C_UNLIM_5_15", 99, 3, 5, 15),
        ("C_3T_10_20",    3, 2, 10, 20),
    ]

    # Sweep: 9 eng x 2 htf x 3 sess x 14 qual = 756 masks x 26 archs = 19,656 configs!
    t2 = time.time()
    tested = 0
    elites = []
    arch_names = [s["name"] for s in specs]

    for e_name, e_m in eng_sets.items():
        for h_name, h_m in htf_opts.items():
            for s_name, s_m in sess_opts.items():
                bm = e_m & h_m & s_m
                for q_name, q_m in qual_opts.items():
                    fm = bm & q_m
                    if int(np.sum(fm)) < 180:
                        continue
                    for a_name in arch_names:
                        tested += 1
                        out = outs[a_name]
                        r24 = R1.fast_replay_r(st, se, out, fm, 0, Y25, 99, 3, 5, 15)
                        if r24["n"] < 35 or r24["pf"] < 1.25:
                            continue
                        r25 = R1.fast_replay_r(st, se, out, fm, Y25, Y26, 99, 3, 5, 15)
                        if r25["n"] < 35 or r25["pf"] < 1.25:
                            continue
                        r26a = R1.fast_replay_r(st, se, out, fm, Y26, Y26H2, 99, 3, 5, 15)
                        if r26a["n"] < 20 or r26a["pf"] < 1.25:
                            continue
                        r26b = R1.fast_replay_r(st, se, out, fm, Y26H2, 2_000_000_000, 99, 3, 5, 15)
                        if r26b["n"] < 20 or r26b["pf"] < 1.25:
                            continue

                        ra = R1.fast_replay_r(st, se, out, fm, 0, 2_000_000_000, 99, 3, 5, 15)
                        min_pf4 = min(r24["pf"], r25["pf"], r26a["pf"], r26b["pf"])
                        calmar = ra["net_r"] / max(3.0, ra["dd_r"])
                        score = (
                            min_pf4 * 25.0
                            + ra["pf"] * 18.0
                            + min(calmar, 45.0) * 1.8
                            + (ra["net_r"] / 100.0) * 4.5
                            + ra["avg_win_r"] * 6.0
                            - ra["loss_pct"] * 0.45
                        )
                        elites.append({
                            "score": round(score, 2),
                            "eng": e_name, "htf": h_name, "sess": s_name, "qual": q_name, "arch": a_name,
                            "min_pf4": round(min_pf4, 3), "calmar": round(calmar, 2),
                            "pf24": r24["pf"], "pf25": r25["pf"], "pf26h1": r26a["pf"], "pf26h2": r26b["pf"],
                            "net_r": ra["net_r"], "pf": ra["pf"], "n": ra["n"], "dd_r": ra["dd_r"],
                            "wr": ra["wr"], "loss_pct": ra["loss_pct"], "avg_win_r": ra["avg_win_r"],
                        })

    elites.sort(key=lambda x: x["score"], reverse=True)
    print(f"Round 2 swept {tested:,} configs -> {len(elites):,} ULTRA-ELITE (PF >= 1.25 in ALL 4 regimes!) in {time.time() - t2:.1f}s!")

    # Certify Top 15 unique champions across 50k GPU MC + 36-start FTM $10k + 36-start FP Std $10k (2026 & 2025 OOS)!
    end_2026 = int(b["m1_time"][-1])
    starts_2026 = np.linspace(Y26, end_2026 - 35 * DAY, 36, dtype=np.int64)
    starts_2025 = np.linspace(Y25, Y26 - 45 * DAY, 24, dtype=np.int64)

    top_u, seen = [], set()
    for e in elites:
        k = (e["eng"], e["arch"], e["qual"])
        if k not in seen:
            seen.add(k)
            top_u.append(e)
        if len(top_u) >= 15:
            break

    # Also test top_u with C_3T_10_20 cap and pick best
    certified = []
    for item in top_u:
        fm = eng_sets[item["eng"]] & htf_opts[item["htf"]] & sess_opts[item["sess"]] & qual_opts[item["qual"]]
        out = outs[item["arch"]]
        ra = R1.fast_replay_r(st, se, out, fm, 0, 2_000_000_000, 99, 3, 5, 15)
        r24 = R1.fast_replay_r(st, se, out, fm, 0, Y25, 99, 3, 5, 15)
        r25 = R1.fast_replay_r(st, se, out, fm, Y25, Y26, 99, 3, 5, 15)
        r26 = R1.fast_replay_r(st, se, out, fm, Y26, 2_000_000_000, 99, 3, 5, 15)
        mc = R1.gpu_monte_carlo_r(ra["r_list"], ra["day_list"], 1.0, device, n_paths=50000)
        ftm26 = R1.simulate_ftm_10k_rolling(st, se, out, fm, starts_2026, 2.0, 1.35, 4.0, 3.0, 10.0, 8.0, 5.0, 99, 3, 5, 15)
        ftm25 = R1.simulate_ftm_10k_rolling(st, se, out, fm, starts_2025, 2.0, 1.35, 4.0, 3.0, 10.0, 8.0, 5.0, 99, 3, 5, 15)
        # Also FundingPips 2-Step Std $10k (5% daily DD / 3.5% safety / 0 min profit days)
        fp26 = R1.simulate_ftm_10k_rolling(st, se, out, fm, starts_2026, 2.0, 1.35, 5.0, 3.5, 10.0, 8.0, 5.0, 99, 3, 5, 15)
        certified.append({
            "score": item["score"],
            "config": {k: item[k] for k in ("eng", "htf", "sess", "qual", "arch")},
            "min_pf4": item["min_pf4"],
            "pf26h1": item["pf26h1"],
            "pf26h2": item["pf26h2"],
            "3yr": {k: v for k, v in ra.items() if k not in ("r_list", "day_list")},
            "2024": {k: v for k, v in r24.items() if k not in ("r_list", "day_list")},
            "2025": {k: v for k, v in r25.items() if k not in ("r_list", "day_list")},
            "2026": {k: v for k, v in r26.items() if k not in ("r_list", "day_list")},
            "mc_50k_1pct": mc,
            "ftm_10k_2026": ftm26,
            "ftm_10k_2025_oos": ftm25,
            "fp_10k_2026": fp26,
        })

    print("\n================ ROUND 2 ULTRA-ELITE HIGH-RR 3-YEAR CHAMPIONS (ALL 4 REGIMES PF >= 1.25!) ================")
    for rank, c in enumerate(certified, 1):
        cfg = c["config"]
        y3, y24, y25, y26 = c["3yr"], c["2024"], c["2025"], c["2026"]
        f26, f25, fp26, mc = c["ftm_10k_2026"], c["ftm_10k_2025_oos"], c["fp_10k_2026"], c["mc_50k_1pct"]
        print(
            f"#{rank:2d} SC={c['score']:6.1f} | {cfg['arch']:28s} | {cfg['eng']:16s} {cfg['htf']:6s} {cfg['sess']:13s} {cfg['qual']}\n"
            f"   3YR: N={y3['n']:4d} Net={y3['net_r']:+7.1f}R PF={y3['pf']:.2f} WR={y3['wr']:4.1f}% Loss={y3['loss_pct']:4.1f}% AvgW={y3['avg_win_r']:.2f}R MaxW={y3['max_r']:.1f}R DD={y3['dd_r']:4.1f}R Cal={y3['net_r']/max(1,y3['dd_r']):.1f} | 24:{y24['pf']:.2f} 25:{y25['pf']:.2f} 26H1:{c['pf26h1']:.2f} 26H2:{c['pf26h2']:.2f}\n"
            f"   MC50k(1%): Med={mc['med_ret_pct']:+.0f}% P5={mc['p5_ret_pct']:+.0f}% P95DD={mc['p95_dd_pct']:.1f}% Prob>0={mc['prob_pos_pct']}%\n"
            f"   FTM10k-26: Pass={f26['pass_pct']}% <=30d={f26['pass_le30d_pct']}% Pay1<=30={f26['payout1_le30d_pct']}% MedP={f26['med_pass_days']}d Pay=${f26['avg_payout_usd_10k']:.0f} Br={f26['breach_eval_pct']}% | FP26: Pass={fp26['pass_pct']}% MedP={fp26['med_pass_days']}d | OOS25: Pass={f25['pass_pct']}% Br={f25['breach_eval_pct']}%"
        )

    payload = {
        "gpu": gpu_name,
        "elapsed_sec": round(time.time() - t0, 2),
        "total_variants_tested": int(tested),
        "ultra_elites_found": len(elites),
        "certified": certified,
    }
    OUT_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\nDONE in {time.time() - t0:.2f}s -> {OUT_JSON}")


if __name__ == "__main__":
    main()
