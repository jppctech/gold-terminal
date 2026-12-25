"""Build unified, strictly zero-lookahead multi-agent signal + feature + sequence bundle for Colab L4 GPU.

Combines verified atomic signal streams from Agents 1, 2, 3, and 4, extracts 40 strictly causal
tabular features + (N, 24, 8) closed-M5 sequence tensors + exact training barrier labels,
verifies zero look-ahead and exact parity with Agent 4's C6b/C5c, and saves a compressed
bundle for Google Colab L4 GPU grand fusion, walk-forward meta-labeling, and Monte Carlo.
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

SWARM_DIR = Path(__file__).resolve().parent
AGENTS_DIR = SWARM_DIR / "agents"
DATA_DIR = SWARM_DIR / "data"
sys.path.insert(0, str(SWARM_DIR))
sys.path.insert(0, str(AGENTS_DIR))

import engine as E
import agent_adaptive as A4
import agent_session_micro as A2
import agent_cross_asset as A3
import agent_youtube as A1

UTC = dt.timezone.utc

ENGINE_NAMES = [
    "A4_PB_EMA20",      # 0: Agent 4 Trend Pullback EMA20->EMA8 + Flow + VolExp
    "A4_VolExp_TV",     # 1: Agent 4 High Tick-Volume Volatility Expansion + Flow
    "A4_LonPD_BO",      # 2: Agent 4 London H/L in NY & PDH/PDL Breakout + Flow
    "A4_M1_Sweep",      # 3: Agent 4 M1 20-min Micro-Sweep Reclaim + Flow
    "A4_Chop_MR",       # 4: Agent 4 Chop-Regime Bollinger Rejection MR
    "A2_S7A_SessOpen",  # 5: Agent 2 Shanghai/London/NY Open Momentum
    "A2_S4_SessVWAP",   # 6: Agent 2 Asia/NY Session-Anchored VWAP H4
    "A2_S8_ER_Mom",     # 7: Agent 2 M15 Efficiency Ratio + H4 Donchian Mom
    "A2_S1_BO10_H4",    # 8: Agent 2 MTF Cascade BO10 H4
    "A3_S5_FV15m",      # 9: Agent 3 4h OOS OLS Fair-Value Residual + GSR + corr>=0.65
    "A3_S1_XAG5m",      # 10: Agent 3 5m Silver Lead-Lag + corr>=0.65
    "A1_S03_ORB15",     # 11: Agent 1 Multi-Session 15m ORB M1 Retest
]


def compute_single_signal_outcome(
    data: E.MarketData,
    s_idx: int,
    side: int,
    sl_dist: float,
    rr: float,
    max_hold: int = 420,
    be_trig: float | None = None,
    cost: E.CostModel = E.BASE_COST,
) -> tuple[float, int]:
    """Exact single-signal outcome (r_mult, exit_idx) matching engine.py physics.
    Used STRICTLY to create causal walk-forward training labels (never replacing full chronological replay!).
    """
    n = len(data.time)
    e_idx = s_idx + 1
    if e_idx >= n - 1:
        return np.nan, e_idx
    if int(data.min_of_day[e_idx]) >= 20 * 60 + 35:
        return np.nan, e_idx

    raw_sp = max(float(data.spread_usd[s_idx]), float(data.spread_usd[e_idx]))
    eff_sp = max(raw_sp, cost.spread_floor_usd) + cost.spread_add_usd
    if eff_sp > cost.spread_cap_entry_usd:
        return np.nan, e_idx

    dpm = 10.0
    slip = cost.slip_per_side_usd
    comm = cost.commission_rt_usd
    planned_loss = (sl_dist + slip) * dpm + comm
    if planned_loss > 200.0 or sl_dist <= 0.30:
        return np.nan, e_idx

    bid_o = float(data.open[e_idx])
    entry_px = (bid_o + eff_sp + slip) if side == 1 else (bid_o - slip)
    sl_px = entry_px - sl_dist if side == 1 else entry_px + sl_dist
    tp_dist = sl_dist * rr
    tp_px = entry_px + tp_dist if side == 1 else entry_px - tp_dist

    cur_sl = sl_px
    sl_is_be = False
    d_id = int(data.day_id[e_idx])
    end_k = min(n - 1, e_idx + max_hold)
    exit_idx = end_k
    exit_px = entry_px

    o_arr, h_arr, l_arr, c_arr = data.open, data.high, data.low, data.close
    sp_arr, day_arr, mod_arr = data.spread_usd, data.day_id, data.min_of_day

    for k in range(e_idx, end_k + 1):
        k_sp = max(float(sp_arr[k]), cost.spread_floor_usd) + cost.spread_add_usd
        k_o = float(o_arr[k])
        k_h = float(h_arr[k])
        k_l = float(l_arr[k])
        k_c = float(c_arr[k])

        if k > e_idx and (int(day_arr[k]) != d_id or int(mod_arr[k]) >= 20 * 60 + 45):
            exit_idx = k
            exit_px = (k_o - slip) if side == 1 else (k_o + k_sp + slip)
            break

        if side == 1:
            if k_l <= cur_sl:
                fill_sl = min(k_o, cur_sl) if k > e_idx else cur_sl
                exit_idx = k
                exit_px = fill_sl - slip
                break
            if k_h >= tp_px:
                exit_idx = k
                exit_px = tp_px
                break
            if be_trig is not None and not sl_is_be and (k_c - entry_px) >= be_trig * sl_dist:
                cur_sl = max(cur_sl, entry_px + 0.05 * sl_dist)
                sl_is_be = True
        else:
            ask_o = k_o + k_sp
            ask_h = k_h + k_sp
            ask_l = k_l + k_sp
            ask_c = k_c + k_sp
            if ask_h >= cur_sl:
                fill_sl = max(ask_o, cur_sl) if k > e_idx else cur_sl
                exit_idx = k
                exit_px = fill_sl + slip
                break
            if ask_l <= tp_px:
                exit_idx = k
                exit_px = tp_px
                break
            if be_trig is not None and not sl_is_be and (entry_px - ask_c) >= be_trig * sl_dist:
                cur_sl = min(cur_sl, entry_px - 0.05 * sl_dist)
                sl_is_be = True

        if k == end_k:
            exit_idx = k
            exit_px = (k_c - slip) if side == 1 else (k_c + k_sp + slip)
            break

    raw_move = (exit_px - entry_px) if side == 1 else (entry_px - exit_px)
    pnl_usd = raw_move * dpm - comm
    return pnl_usd / planned_loss, exit_idx


def main():
    t0 = time.perf_counter()
    print("=" * 95)
    print("BUILDING UNIFIED MULTI-AGENT ZERO-LOOKAHEAD COLAB FUSION BUNDLE (2024-2026)")
    print("=" * 95)

    data = E.MarketData.load("xauusd_1m_2024_2026.npz")
    print(f"[1/6] Loaded {len(data.time):,} M1 bars ({time.perf_counter() - t0:.2f}s)")

    # Build all 4 agent feature contexts
    f4 = A4.compute_features(data)
    m4 = A4.build_core_masks(data, f4)
    ctx2 = A2.PrecomputedContext(data, verbose=False)
    panel3 = A3.CrossAssetPanel(data, apply_xag_dst_fix=True)
    fp1 = A1.FeaturePack(data)
    print(f"[2/6] Built all 4 agent causal contexts ({time.perf_counter() - t0:.2f}s)")

    # Collect raw atomic signal streams
    streams: dict[int, list[dict[str, Any]]] = {
        0: A4._pack_m5(f4, m4["cA_L"], m4["cA_S"], m4["sl_A"], rr=2.2, max_hold=420, tag="A4_PB_EMA20"),
        1: A4._pack_m5(f4, m4["cB_L"], m4["cB_S"], m4["sl_B"], rr=2.2, max_hold=420, tag="A4_VolExp_TV"),
        2: A4._pack_m5(f4, m4["cC_L"], m4["cC_S"], m4["sl_B"], rr=2.2, max_hold=420, tag="A4_LonPD_BO"),
        3: A4._pack_m1(m4["cM1_L"], m4["cM1_S"], m4["sl_M1"], rr=2.2, max_hold=420, tag="A4_M1_Sweep"),
        4: A4._pack_m5(f4, m4["cMR_L"], m4["cMR_S"], m4["sl_MR"], rr=2.0, max_hold=240, tag="A4_Chop_MR"),
        5: A2.strat_7_session_windows(ctx2, "open_mom", rr=2.5),
        6: A2.strat_4_session_vwap_pullback(ctx2, rr=3.0, sep_atr=0.75, use_h4=True, asia_ny_only=True, be_trigger_r=1.4, lock2=(2.2, 1.2)),
        7: A2.strat_8_er_regime(ctx2, "mom_only", er_tf="m15", er_min=0.32, use_h4=True, rr_mom=3.0, use_m1_retrace=True, be_trigger_r=1.5),
        8: A2.strat_1_mtf_cascade(ctx2, "bo10_h4", rr=3.0, use_m1_retrace=True, be_trigger_r=1.5),
        9: A3.strat5_fair_value_residual_mr(panel3, horizon="15m", z_thresh=2.2, rr=2.5, sl_atr_mult=1.5, gsr_thresh=0.3, corr_min=0.65),
        10: A3.strat1_xag_lead_lag(panel3, mode="fast_5m_lead", rr=3.0, z_thresh=1.8, diff_min=0.7, corr_min=0.65),
        11: A1.strat_03_orb15_m1_retest(fp1),
    }

    # Verify cross-asset zero-leakage strictly at runtime
    panel3.verify_zero_leakage(streams[9], "A3_S5_FV15m")
    panel3.verify_zero_leakage(streams[10], "A3_S1_XAG5m")
    print("[3/6] Verified Cross-Asset zero-leakage runtime assertions!")

    # Verify exact parity with Agent 4 C5c & C6b before packing
    ts_26s = int(dt.datetime(2026, 1, 1, tzinfo=UTC).timestamp())
    ts_27s = int(dt.datetime(2027, 1, 1, tzinfo=UTC).timestamp())
    c5c_check = []
    for eid in (0, 1, 2, 3):
        for s in streams[eid]:
            c5c_check.append({
                "idx": s["idx"], "side": s["side"], "sl_dist": s["sl_dist"],
                "tp_dist": s["sl_dist"] * 2.2, "max_hold": 420, "be_trigger_r": 1.3, "tag": ENGINE_NAMES[eid],
            })
    r_c5c = E.simulate_signals(data, c5c_check, ts_26s, ts_27s)
    print(f"      Parity Check C5c 2026_base: Net=${r_c5c['net_usd']:+.2f}, PF={r_c5c['profit_factor']:.3f}, "
          f"T={r_c5c['trades']}, WR={r_c5c['win_rate']}%, DD={r_c5c['max_dd_pct']}% (expected +$13,336)")
    assert abs(r_c5c["net_usd"] - 13336.0) < 5.0, f"C5c parity mismatch: {r_c5c['net_usd']}"

    # Flatten all atomic signals with engine_id
    flat_records: list[tuple[int, int, int, float, int]] = []  # (idx, engine_id, side, sl_dist, max_hold)
    for eid, sigs in streams.items():
        cnt_25_26 = 0
        for s in sigs:
            idx = int(s["idx"])
            if idx < 200 or idx >= len(data.time) - 2:
                continue
            sd = float(s["sl_dist"])
            if not (math.isfinite(sd) and 0.8 <= sd <= 19.0):
                continue
            mh = int(s.get("max_hold", 420 if eid <= 3 else (240 if eid in (4, 9) else 480)))
            flat_records.append((idx, eid, 1 if s["side"] > 0 else -1, sd, mh))
            if data.time[idx] >= int(dt.datetime(2025, 1, 1, tzinfo=UTC).timestamp()):
                cnt_25_26 += 1
        print(f"      Engine {eid:2d} ({ENGINE_NAMES[eid]:16s}): total={len(sigs):5d} | 2025-2026={cnt_25_26:5d}")

    flat_records.sort(key=lambda r: (r[0], r[1]))
    n_sig = len(flat_records)
    print(f"[4/6] Total atomic signals (2024-2026): {n_sig:,}")

    sig_idx = np.array([r[0] for r in flat_records], dtype=np.int32)
    sig_eng = np.array([r[1] for r in flat_records], dtype=np.int16)
    sig_side = np.array([r[2] for r in flat_records], dtype=np.int8)
    sig_sl = np.array([r[3] for r in flat_records], dtype=np.float64)
    sig_mh = np.array([r[4] for r in flat_records], dtype=np.int16)
    sig_time = data.time[sig_idx]
    sig_month = data.month_key[sig_idx]

    # Map each M1 signal strictly to its most recently CLOSED M5 bar
    m5_ci_all = f4["m5"]["closed_idx"]
    m5_k = m5_ci_all[sig_idx]
    # Verify STRICT zero-lookahead on M5 mapping:
    # M5 bar m5_k has strictly finished BEFORE or AT the open of entry bar sig_idx + 1!
    assert np.all(m5_k >= 25), "Signal occurred before 25 closed M5 bars!"
    m5_t_all = f4["m5"]["time"]
    assert np.all(m5_t_all[m5_k] + 300 <= data.time[sig_idx + 1]), "M5 LOOK-AHEAD VIOLATION!"

    # For Cross-Asset features, use panel3's even stricter m1_to_m5 (xau_t5[k] + 300 <= m1_time + 60)
    p3_k = panel3.m1_to_m5[sig_idx]
    assert np.all(p3_k >= 24), "Cross-asset M5 index < 24!"
    assert np.all(panel3.xau_t5[p3_k] + 300 <= data.time[sig_idx] + 60), "CROSS-ASSET M5 LOOK-AHEAD VIOLATION!"
    n_gap_bars = int(np.sum(m5_k != p3_k))
    print(f"      Zero-lookahead M5 check PASSED (missing-minute bucket edges handled conservatively: {n_gap_bars})")

    # Extract 40 strictly causal tabular features (float32) + online regime columns (exact float64)
    feat_names = [
        # Engine one-hot (0..11)
        *[f"eng_{nm}" for nm in ENGINE_NAMES],
        # Trade geometry & microstructure (12..17)
        "side",
        "sl_over_atr5",
        "sl_over_spread",
        "sl_usd",
        "eff_spread_usd",
        "spread_over_atr5",
        # Session & time (18..22)
        "sin_mod",
        "cos_mod",
        "is_asia",
        "is_london",
        "is_ny",
        # MTF trend & flow alignment (side-signed, 23..33)
        "align_m15",
        "align_h1",
        "align_h4",
        "align_d1",
        "dist_dayopen_atr",
        "dist_vwap_atr",
        "dist_ema20_atr",
        "m5_atr_ratio",
        "m15_adx",
        "m15_er",
        "h1_er",
        # Candle / volume / 20D online regime (34..40)
        "m5_bb_z_signed",
        "m5_tv_z",
        "m5_body_signed",
        "m5_z1_signed",
        "m5_z3_signed",
        "drift_z20_signed",
        "ac20",
        # Cross-asset intermarket (41..49)
        "has_cross",
        "fv_z15_signed",
        "fv_z5_signed",
        "gsr_z48_signed",
        "z_xag5_signed",
        "z_neg_dxy15_signed",
        "breadth5_15m_signed",
        "corr_xau_xag96",
        "corr_xau_dxy96",
    ]
    n_feat = len(feat_names)
    X_tab = np.zeros((n_sig, n_feat), dtype=np.float32)

    def clean(arr: np.ndarray, clip: float = 10.0) -> np.ndarray:
        return np.clip(np.where(np.isfinite(arr), arr, 0.0), -clip, clip)

    # Engine one-hot
    X_tab[np.arange(n_sig), sig_eng] = 1.0

    # Geometry & microstructure
    m5_atr = np.maximum(np.where(np.isfinite(f4["m5_atr14"][m5_k]), f4["m5_atr14"][m5_k], 2.0), 0.25)
    eff_sp = np.maximum(data.spread_usd[sig_idx], E.BASE_COST.spread_floor_usd)
    c_i = data.close[sig_idx]
    mod_i = data.min_of_day[sig_idx].astype(np.float64)
    s_f = sig_side.astype(np.float64)

    X_tab[:, 12] = s_f
    X_tab[:, 13] = clean(sig_sl / m5_atr, 10.0)
    X_tab[:, 14] = clean(sig_sl / np.maximum(eff_sp, 0.05), 100.0) / 10.0
    X_tab[:, 15] = clean(sig_sl, 20.0) / 10.0
    X_tab[:, 16] = clean(eff_sp, 2.0)
    X_tab[:, 17] = clean(eff_sp / m5_atr, 2.0)

    # Session & time
    ang = 2.0 * math.pi * mod_i / 1440.0
    X_tab[:, 18] = np.sin(ang)
    X_tab[:, 19] = np.cos(ang)
    X_tab[:, 20] = ((mod_i >= 0) & (mod_i < 360)).astype(np.float32)
    X_tab[:, 21] = ((mod_i >= 360) & (mod_i < 720)).astype(np.float32)
    X_tab[:, 22] = ((mod_i >= 720) & (mod_i < 1140)).astype(np.float32)

    # MTF alignment (use M1-level closed HTF arrays where available, M5-level otherwise)
    h1_dir_sig = f4["m1_h1_dir"][sig_idx].astype(np.float64)
    h4_dir_sig = f4["m1_h4_dir"][sig_idx].astype(np.float64)
    m15_dir_sig = f4["m15_dir"][m5_k].astype(np.float64)
    d1_dir_sig = f4["d1_dir"][m5_k].astype(np.float64)
    dz20_sig = f4["m1_dz20"][sig_idx]
    ac20_sig = f4["m1_ac20"][sig_idx]

    X_tab[:, 23] = s_f * m15_dir_sig
    X_tab[:, 24] = s_f * h1_dir_sig
    X_tab[:, 25] = s_f * h4_dir_sig
    X_tab[:, 26] = s_f * d1_dir_sig
    X_tab[:, 27] = clean(s_f * (c_i - f4["m1_day_open"][sig_idx]) / m5_atr, 12.0)
    X_tab[:, 28] = clean(s_f * (c_i - f4["vwap_m1"][sig_idx]) / m5_atr, 12.0)
    X_tab[:, 29] = clean(s_f * (c_i - f4["m5_ema20"][m5_k]) / m5_atr, 12.0)
    X_tab[:, 30] = clean(f4["m5_atr_ratio"][m5_k], 5.0)
    X_tab[:, 31] = clean(f4["m15_adx"][m5_k] / 50.0, 2.0)
    X_tab[:, 32] = clean(f4["m15_er"][m5_k], 1.0)
    X_tab[:, 33] = clean(f4["h1_er"][m5_k], 1.0)

    X_tab[:, 34] = clean(s_f * f4["m5_bb_z"][m5_k], 5.0)
    X_tab[:, 35] = clean(f4["m5_tv_z"][m5_k], 6.0)
    X_tab[:, 36] = clean(s_f * f4["m5_body"][m5_k], 1.0)
    X_tab[:, 37] = clean(s_f * f4["m5_z1"][m5_k], 6.0)
    X_tab[:, 38] = clean(s_f * f4["m5_z3"][m5_k], 8.0)
    X_tab[:, 39] = clean(s_f * dz20_sig, 2.0)
    X_tab[:, 40] = clean(ac20_sig, 1.0)

    # Cross-asset features (strictly indexed via p3_k)
    has_cross = np.isfinite(panel3.fv_z15[p3_k]) & np.isfinite(panel3.corr_xau_xag_96[p3_k])
    X_tab[:, 41] = has_cross.astype(np.float32)
    X_tab[:, 42] = clean(s_f * panel3.fv_z15[p3_k], 6.0)
    X_tab[:, 43] = clean(s_f * panel3.fv_z5[p3_k], 6.0)
    X_tab[:, 44] = clean(s_f * panel3.gsr_z48[p3_k], 6.0)
    X_tab[:, 45] = clean(s_f * panel3.z_xag_5[p3_k], 6.0)
    X_tab[:, 46] = clean(s_f * panel3.z_neg_dxy_15[p3_k], 6.0)
    X_tab[:, 47] = clean(s_f * panel3.breadth5_15m_mom[p3_k] / 5.0, 1.0)
    X_tab[:, 48] = clean(panel3.corr_xau_xag_96[p3_k], 1.0)
    X_tab[:, 49] = clean(panel3.corr_xau_dxy_96[p3_k], 1.0)

    # Build (N, 24, 8) strictly causal closed-M5 sequence tensor for PyTorch 1D-CNN on L4 GPU
    print(f"[5/6] Building ({n_sig:,}, 24, 8) causal closed-M5 sequence tensor & training labels...")
    seq_len = 24
    X_seq = np.zeros((n_sig, seq_len, 8), dtype=np.float32)
    m5_o = f4["m5_o"]
    m5_h = f4["m5_h"]
    m5_l = f4["m5_l"]
    m5_c = f4["m5_c"]
    m5_vw = f4["m5_vwap"]
    m5_clv = np.where(np.isfinite(ctx2.clv5), ctx2.clv5, 0.0)
    m5_rtv = np.log1p(np.clip(np.where(np.isfinite(ctx2.rel_tv5), ctx2.rel_tv5, 1.0), 0.0, 20.0))
    rxag = np.clip(np.where(np.isfinite(panel3.r_xag_5), panel3.r_xag_5 / 0.002, 0.0), -5.0, 5.0)
    rdxy = np.clip(np.where(np.isfinite(panel3.r_dxy_5), -panel3.r_dxy_5 / 0.001, 0.0), -5.0, 5.0)

    offsets = np.arange(-seq_len + 1, 1, dtype=np.int32)
    win_idx = m5_k[:, None] + offsets[None, :]  # (n_sig, 24), all <= m5_k
    win_p3 = p3_k[:, None] + offsets[None, :]   # strictly <= p3_k for cross-asset channels
    assert np.all(win_idx[:, -1] == m5_k)

    a_norm = m5_atr[:, None]
    s_col = s_f[:, None]
    ref_c = m5_c[m5_k][:, None]

    X_seq[:, :, 0] = np.clip(s_col * (m5_c[win_idx] - m5_o[win_idx]) / a_norm, -6.0, 6.0)
    X_seq[:, :, 1] = np.clip((m5_h[win_idx] - m5_l[win_idx]) / a_norm, 0.0, 8.0)
    X_seq[:, :, 2] = np.clip(s_col * (m5_c[win_idx] - ref_c) / a_norm, -12.0, 12.0)
    X_seq[:, :, 3] = m5_rtv[win_idx]
    X_seq[:, :, 4] = s_col * m5_clv[win_idx]
    X_seq[:, :, 5] = np.clip(s_col * (m5_c[win_idx] - m5_vw[win_idx]) / a_norm, -12.0, 12.0)
    X_seq[:, :, 6] = s_col * rxag[win_p3]
    X_seq[:, :, 7] = s_col * rdxy[win_p3]

    # Exact causal training labels (RR=2.2 + BE=1.3, RR=2.0 fixed, RR=2.5 + BE=1.4) + exit_time for strict 48h purge
    y_r_22be13 = np.full(n_sig, np.nan, dtype=np.float32)
    y_r_20 = np.full(n_sig, np.nan, dtype=np.float32)
    y_r_25be14 = np.full(n_sig, np.nan, dtype=np.float32)
    y_exit_time = np.zeros(n_sig, dtype=np.int64)

    for i in range(n_sig):
        idx = int(sig_idx[i])
        side = int(sig_side[i])
        sd = float(sig_sl[i])
        mh = int(sig_mh[i])
        r22, ex22 = compute_single_signal_outcome(data, idx, side, sd, rr=2.2, max_hold=mh, be_trig=1.3)
        r20, ex20 = compute_single_signal_outcome(data, idx, side, sd, rr=2.0, max_hold=mh, be_trig=None)
        r25, ex25 = compute_single_signal_outcome(data, idx, side, sd, rr=2.5, max_hold=mh, be_trig=1.4)
        y_r_22be13[i] = r22
        y_r_20[i] = r20
        y_r_25be14[i] = r25
        y_exit_time[i] = int(data.time[max(ex22, ex20, ex25)])

    # Exact auxiliary regime arrays needed for zero-ML Online20D rules
    # (note: Agent 4's C6b uses M5-level drift_z20/ac20/h4_dir for M5 engines 0,1,2 and M1-level for engine 3!)
    exact_dz20 = np.where(sig_eng == 3, f4["m1_dz20"][sig_idx], f4["drift_z20"][m5_k])
    exact_ac20 = np.where(sig_eng == 3, f4["m1_ac20"][sig_idx], f4["ac20"][m5_k])
    exact_h4_dir = np.where(sig_eng == 3, f4["m1_h4_dir"][sig_idx], f4["h4_dir"][m5_k]).astype(np.int8)
    exact_is_chop = m4["is_chop"][m5_k]
    exact_m5_atr = f4["m5_atr14"][m5_k]
    exact_m5_sp = np.maximum(data.spread_usd[sig_idx], E.BASE_COST.spread_floor_usd)
    exact_m5_atrr = f4["m5_atr_ratio"][m5_k]

    # Verify exact C6b parity from packed arrays!
    c6b_sigs = []
    for i in range(n_sig):
        eid = int(sig_eng[i])
        if eid not in (0, 1, 2, 3):
            continue
        side = int(sig_side[i])
        dz = float(exact_dz20[i])
        h4d = int(exact_h4_dir[i])
        if side == 1 and (np.isfinite(dz) and dz < -0.08) and h4d != 1:
            continue
        if side == -1 and (np.isfinite(dz) and dz > 0.08) and h4d != -1:
            continue
        ac = float(exact_ac20[i])
        trend20 = bool(np.isfinite(ac) and ac > 0.0)
        sd = float(sig_sl[i])
        d_sig: dict[str, Any] = {
            "idx": int(sig_idx[i]), "side": side,
            "sl_dist": sd, "tp_dist": sd * (2.5 if trend20 else 2.0),
            "max_hold": 420, "tag": ENGINE_NAMES[eid],
        }
        if trend20:
            d_sig["be_trigger_r"] = 1.4
        c6b_sigs.append(d_sig)
    r_c6b = E.simulate_signals(data, c6b_sigs, ts_26s, ts_27s)
    print(f"      Parity Check C6b 2026_base: Net=${r_c6b['net_usd']:+.2f}, PF={r_c6b['profit_factor']:.3f}, "
          f"T={r_c6b['trades']}, WR={r_c6b['win_rate']}%, DD={r_c6b['max_dd_pct']}% (expected +$13,756)")
    assert abs(r_c6b["net_usd"] - 13756.0) < 5.0, f"C6b parity mismatch: {r_c6b['net_usd']}"

    out_path = DATA_DIR / "colab_fusion_bundle.npz"
    np.savez_compressed(
        out_path,
        # MarketData M1 arrays (exact float64 OHLC + spread for bit-for-bit engine.simulate_signals replay)
        m1_time=data.time,
        m1_open=data.open,
        m1_high=data.high,
        m1_low=data.low,
        m1_close=data.close,
        m1_tv=data.tv,
        m1_spread_usd=data.spread_usd,
        m1_day_id=data.day_id,
        m1_min_of_day=data.min_of_day,
        m1_dow=data.dow,
        m1_month_key=data.month_key,
        # Atomic Signals
        engine_names=np.array(ENGINE_NAMES),
        feat_names=np.array(feat_names),
        sig_idx=sig_idx,
        sig_eng=sig_eng,
        sig_side=sig_side,
        sig_sl=sig_sl,
        sig_mh=sig_mh,
        sig_time=sig_time,
        sig_month=sig_month,
        # Online regime exact columns
        exact_dz20=exact_dz20,
        exact_ac20=exact_ac20,
        exact_h4_dir=exact_h4_dir,
        exact_is_chop=exact_is_chop,
        exact_m5_atr=exact_m5_atr,
        exact_m5_sp=exact_m5_sp,
        exact_m5_atrr=exact_m5_atrr,
        # ML Features & Sequence Tensor
        X_tab=X_tab,
        X_seq=X_seq,
        # Causal Labels & Purge Timestamps
        y_r_22be13=y_r_22be13,
        y_r_20=y_r_20,
        y_r_25be14=y_r_25be14,
        y_exit_time=y_exit_time,
    )
    mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[6/6] Saved {out_path} ({mb:.2f} MB) in {time.perf_counter() - t0:.2f}s!")


if __name__ == "__main__":
    main()
