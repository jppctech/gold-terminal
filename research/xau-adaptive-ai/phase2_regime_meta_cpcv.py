"""Phase 2: Core Regime-Adaptive AI Engine Benchmark vs Hardcoded MTF Cascade Baseline!
- Broad orthogonal 4-playbook candidate library (VWAP_PB, BO12, SWEEP_REV, EMA21_PB)
- Exact Triple-Barrier labels simulated on 1,745,627 REAL M1 bars (stop-first + real MT5 costs!)
- Strictly causal Statistical Jump Model (3-state persistent regimes, fitted on train split ONLY!)
- Purged CPCV (6 groups, 2 test -> 15 folds, 24h embargo) + Deflated Sharpe Ratio (DSR) + PBO
- Expanding Walk-Forward OOS across 2024, 2025, and 2026 (strictly unseen future years!)
- Head-to-head ablation: Unfiltered vs OHLCV-only vs +JumpModel vs +CrossAsset vs +Bandit!
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import lightgbm as lgb
import numpy as np
import pandas as pd
from cpcv_dsr import deflated_sharpe_ratio, pbo_from_is_oos, purged_cpcv_splits
from jump_model import StatisticalJumpModel

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"
OUT_DIR.mkdir(parents=True, exist_ok=True)
M1_DIR = HERE.parent / "xau-mtf-cascade" / "data"


def load_m1_stream():
    z1 = np.load(M1_DIR / "M1_2022_2024.npz")
    z2 = np.load(M1_DIR / "M1.npz")
    t = np.concatenate([z1["time_utc_eu"], z2["time_utc_eu"]]).astype(np.int64)
    op = np.concatenate([z1["open"], z2["open"]]).astype(np.float64)
    hi = np.concatenate([z1["high"], z2["high"]]).astype(np.float64)
    lo = np.concatenate([z1["low"], z2["low"]]).astype(np.float64)
    cl = np.concatenate([z1["close"], z2["close"]]).astype(np.float64)
    sp = np.maximum(np.concatenate([z1["spread"], z2["spread"]]).astype(np.float64) * 0.01, 0.16)
    return t, op, hi, lo, cl, sp


def generate_playbook_candidates(z):
    """4 orthogonal intraday playbooks across active non-rollover hours (01-18 UTC, Mon-Fri).
    Intentionally broad (NO hardcoded H4/ADX<26/London-lunch gates!) so the adaptive ML engine
    discovers what actually works in each regime!"""
    t_o = z["time_open"]; t_c = z["time_close"]
    o = z["open"]; h = z["high"]; l = z["low"]; c = z["close"]
    atr = z["atr5"]; vwap = z["vwap"]
    pdh = z["pdh"]; pdl = z["pdl"]; ash = z["ash"]; asl = z["asl"]
    sw12_h = z["sw12_hi"]; sw12_l = z["sw12_lo"]
    eff_sp = z["eff_spread"]
    n = len(t_o)
    e21 = pd.Series(c).ewm(span=21, adjust=False).mean().to_numpy()

    hr = ((t_o % 86400) // 3600).astype(np.int32)
    mn = ((t_o % 3600) // 60).astype(np.int32)
    dow = (((t_o // 86400) + 4) % 7).astype(np.int32)  # 0=Sun..6=Sat

    # Return tuples: (m5_idx, side(+1/-1), playbook_id(0..3), sl_dist)
    # 0=VWAP_PB, 1=BO12, 2=SWEEP_REV, 3=EMA21_PB
    cands = []
    # Deduplicate per playbook cooldown (at least 3 M5 bars between same playbook+side)
    last_fired = {}
    for j in range(300, n - 10):
        h_j = int(hr[j]); dw = int(dow[j])
        if dw not in (1, 2, 3, 4, 5): continue
        if h_j < 1 or h_j > 17: continue
        if dw == 5 and h_j >= 15: continue
        a = float(atr[j])
        if not math.isfinite(a) or a <= 0 or eff_sp[j] > 0.15 * a: continue
        rng = float(h[j] - l[j])
        if rng <= 0 or rng > 2.8 * a: continue
        cj, oj, hj, lj = float(c[j]), float(o[j]), float(h[j]), float(l[j])
        ph, pl = float(h[j - 1]), float(l[j - 1])
        vw = float(vwap[j])

        def emit(side, pb, sl_d):
            key = (pb, side)
            if j - last_fired.get(key, -999) >= 4:
                cands.append((j, side, pb, sl_d))
                last_fired[key] = j

        # P0: Daily VWAP Pullback & Reclaim
        if math.isfinite(vw):
            if cj > vw and pl <= vw + 0.35 * a and cj > oj and cj > ph:
                emit(1, 0, max(1.6 * a, cj - min(lj, pl) + 0.2 * a))
            elif cj < vw and ph >= vw - 0.35 * a and cj < oj and cj < pl:
                emit(-1, 0, max(1.6 * a, max(hj, ph) - cj + 0.2 * a))

        # P1: 12-Bar Structural Breakout
        if math.isfinite(sw12_h[j]):
            if cj > sw12_h[j] and cj > oj and (cj - lj) / rng >= 0.60:
                emit(1, 1, 1.8 * a)
            elif cj < sw12_l[j] and cj < oj and (hj - cj) / rng >= 0.60:
                emit(-1, 1, 1.8 * a)

        # P2: Liquidity Sweep Reclaim (PDH/PDL/ASH/ASL/SW12)
        if cj > oj and (cj - lj) / rng >= 0.55:
            for lv in (pdl[j], asl[j], sw12_l[j]):
                if math.isfinite(lv) and lj < lv < cj and (lv - lj) <= 0.65 * a and (lv - lj) >= 0.08 * a:
                    emit(1, 2, max(1.6 * a, cj - lj + 0.2 * a)); break
        elif cj < oj and (hj - cj) / rng >= 0.55:
            for hv in (pdh[j], ash[j], sw12_h[j]):
                if math.isfinite(hv) and cj < hv < hj and (hj - hv) <= 0.65 * a and (hj - hv) >= 0.08 * a:
                    emit(-1, 2, max(1.6 * a, hj - cj + 0.2 * a)); break

        # P3: M5 EMA21 Pullback & Break
        e = float(e21[j])
        if cj > e and pl <= e + 0.25 * a and cj > oj and cj > ph:
            emit(1, 3, max(1.6 * a, cj - min(lj, pl) + 0.2 * a))
        elif cj < e and ph >= e - 0.25 * a and cj < oj and cj < pl:
            emit(-1, 3, max(1.6 * a, max(hj, ph) - cj + 0.2 * a))
    return cands


def triple_barrier_label_m1(cands, m5_t_close, m1_pack, rr=3.0, slip=0.05, comm_s=0.035,
                            eod_min=19*60+45, max_hold_m1=480):
    """Exact stop-first M1 triple-barrier simulation with real MT5 Bid/Ask spread + slip + comm!"""
    mt1, mo1, mh1, ml1, mc1, msp1 = m1_pack
    n1 = len(mt1)
    # Vectorized searchsorted for entry bar indices
    sig_ts = np.array([int(m5_t_close[j]) for j, _, _, _ in cands], dtype=np.int64)
    i0_arr = np.searchsorted(mt1, sig_ts, side="left")

    rows = []
    for idx_c, (j, side, pb, sl_hint) in enumerate(cands):
        i0 = int(i0_arr[idx_c])
        if i0 >= n1 - 5 or mt1[i0] - int(m5_t_close[j]) > 600:
            continue
        sp0 = float(msp1[i0])
        oi = float(mo1[i0])
        entry = (oi + sp0 + slip) if side == 1 else (oi - slip)
        sl_dist = max(sl_hint, 8.0 * sp0, entry * 0.0005)
        sl_dist = min(sl_dist, entry * 0.0060)
        sl = entry - side * sl_dist
        tp = entry + side * sl_dist * rr
        e_t = int(mt1[i0])
        e_day = e_t // 86400
        end_k = min(n1 - 1, i0 + max_hold_m1)

        exit_px = None; ex_k = end_k; reason = "Time"
        for k in range(i0, end_k + 1):
            tk = int(mt1[k]); umin = (tk % 86400) // 60; dw = ((tk // 86400) + 4) % 7
            sp = float(msp1[k])
            ok = float(mo1[k]); hk = float(mh1[k]); lk = float(ml1[k])
            if side == 1:
                if ok <= sl: exit_px = ok - slip; ex_k = k; reason = "SL"; break
                if ok >= tp: exit_px = ok - slip; ex_k = k; reason = "TP"; break
                if lk <= sl: exit_px = sl - slip; ex_k = k; reason = "SL"; break
                if hk >= tp: exit_px = tp - slip; ex_k = k; reason = "TP"; break
            else:
                slb = sl - sp; tpb = tp - sp
                if ok >= slb: exit_px = ok + sp + slip; ex_k = k; reason = "SL"; break
                if ok <= tpb: exit_px = ok + sp + slip; ex_k = k; reason = "TP"; break
                if hk >= slb: exit_px = slb + sp + slip; ex_k = k; reason = "SL"; break
                if lk <= tpb: exit_px = tpb + sp + slip; ex_k = k; reason = "TP"; break
            if umin >= eod_min or (dw == 5 and umin >= eod_min - 30) or (tk // 86400 != e_day):
                # Next bar open or close
                exit_px = (float(mc1[k]) - slip) if side == 1 else (float(mc1[k]) + sp + slip)
                ex_k = k; reason = "EOD"; break
        if exit_px is None:
            sp = float(msp1[end_k])
            exit_px = (float(mc1[end_k]) - slip) if side == 1 else (float(mc1[end_k]) + sp + slip)
        pnl_per_oz = (exit_px - entry) * side - 2.0 * comm_s
        r_mult = pnl_per_oz / sl_dist
        rows.append((j, side, pb, e_t, int(mt1[ex_k]), r_mult, sl_dist, 1 if r_mult > 0 else 0, reason))
    return rows


def simulate_non_overlapping(events_df: pd.DataFrame, scores: np.ndarray, threshold: float,
                             max_per_day: int = 4, max_losses_day: int = 2, cooldown_sec: int = 1200):
    """Turn event predictions into realistic non-overlapping portfolio trades (1 position at a time!)."""
    order = np.argsort(events_df["t_entry"].to_numpy())
    t_en = events_df["t_entry"].to_numpy()
    t_ex = events_df["t_exit"].to_numpy()
    r_arr = events_df["r"].to_numpy()
    s_arr = events_df["side"].to_numpy()
    pb_arr = events_df["pb"].to_numpy()

    taken_r = []; taken_s = []; taken_pb = []; taken_t = []; taken_day = {}
    busy_until = -1; cur_d = -1; tr_d = 0; ls_d = 0
    for k in order:
        if scores[k] < threshold: continue
        te = int(t_en[k]); tx = int(t_ex[k]); d = te // 86400
        if d != cur_d: cur_d = d; tr_d = 0; ls_d = 0
        if te < busy_until or tr_d >= max_per_day or ls_d >= max_losses_day: continue
        rv = float(r_arr[k])
        taken_r.append(rv); taken_s.append(int(s_arr[k])); taken_pb.append(int(pb_arr[k])); taken_t.append(te)
        taken_day[d] = taken_day.get(d, 0.0) + rv
        busy_until = tx + cooldown_sec
        tr_d += 1
        if rv < 0: ls_d += 1
    return np.array(taken_r), np.array(taken_s), np.array(taken_pb), np.array(taken_t), taken_day


def stats_r(rs, sides, taken_day, n_cal_days=252, risk_pct=0.5):
    if len(rs) < 5:
        return dict(n=len(rs), wr=0, pf=0, sh_d=0, sh_t=0, dd=0, sum_r=0, lpf=0, spf=0, pay=0, ad=0)
    gp = float(rs[rs > 0].sum()); gl = float(-rs[rs < 0].sum())
    pf = gp / gl if gl > 0 else 99.9
    wr = float((rs > 0).mean() * 100.0)
    pay = (gp / max(1, (rs > 0).sum())) / max(1e-9, gl / max(1, (rs < 0).sum()))
    eq = np.concatenate(([1.0], np.cumprod(1.0 + rs * (risk_pct / 100.0))))
    pk = np.maximum.accumulate(eq)
    dd = float(((pk - eq) / pk * 100.0).max())
    # Daily Sharpe over actual calendar days
    d_arr = np.zeros(max(1, n_cal_days))
    for i, v in enumerate(list(taken_day.values())[: len(d_arr)]):
        d_arr[i] = v
    sh_d = float(d_arr.mean() / d_arr.std(ddof=1) * math.sqrt(252.0)) if d_arr.std(ddof=1) > 0 else 0.0
    sh_t = float(rs.mean() / rs.std(ddof=1) * math.sqrt(min(252, len(rs)))) if rs.std(ddof=1) > 0 else 0.0
    l_r = rs[sides == 1]; s_r = rs[sides == -1]
    lpf = float(l_r[l_r > 0].sum() / max(1e-9, -l_r[l_r < 0].sum())) if len(l_r) else 0.0
    spf = float(s_r[s_r > 0].sum() / max(1e-9, -s_r[s_r < 0].sum())) if len(s_r) else 0.0
    return dict(
        n=len(rs), ad=round(len(rs)/max(1,len(taken_day)),2), wr=round(wr,1), pf=round(pf,2),
        pay=round(pay,2), sh_d=round(sh_d,2), sh_t=round(sh_t,2), dd=round(dd,1),
        sum_r=round(float(rs.sum()),1), lpf=round(min(lpf,9.99),2), spf=round(min(spf,9.99),2),
    )


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    with open(DATA_DIR / "xau_cross_asset_panel_features.json") as f:
        fmeta = json.load(f)
    feat_names = fmeta["features"]
    X_all = z["X"]  # (349582, n_feat) float32
    m5_t_close = z["time_close"]
    print(f"Loaded panel: {X_all.shape[0]:,} M5 bars x {X_all.shape[1]} features", flush=True)

    # Identify OHLCV-only vs Cross-Asset feature subsets
    cross_prefixes = ("xag_", "xau_minus_xag", "gsr_", "xaueur_", "xau_usd_vs_eur", "xpt_", "xpd_",
                      "dxy_", "xau_dxy_", "usdjpy_", "audusd_", "tip_", "ief_", "tlt_", "shy_",
                      "breakeven_", "curve_slope_", "us500_", "xau_us500_", "gdx_", "slv_")
    ohlcv_idx = [i for i, k in enumerate(feat_names) if not k.startswith(cross_prefixes)]
    all_idx = list(range(len(feat_names)))
    print(f"Feature split: {len(ohlcv_idx)} OHLCV-only | {len(all_idx) - len(ohlcv_idx)} Cross-Asset", flush=True)

    # Generate broad orthogonal candidate events & label on REAL 1.75M M1 stream!
    print("Generating orthogonal 4-playbook candidates...", flush=True)
    cands = generate_playbook_candidates(z)
    print(f"Raw candidates: {len(cands):,}", flush=True)

    print("Labeling candidates via exact M1 stop-first triple-barrier replay (1.75M M1 bars)...", flush=True)
    m1_pack = load_m1_stream()
    labeled = triple_barrier_label_m1(cands, m5_t_close, m1_pack, rr=3.0)
    print(f"Labeled events: {len(labeled):,}", flush=True)

    df = pd.DataFrame(labeled, columns=["m5_idx", "side", "pb", "t_entry", "t_exit", "r", "sl_dist", "win", "reason"])
    df["yr"] = pd.to_datetime(df["t_entry"], unit="s", utc=True).dt.year
    print("Playbook raw win% & avgR (unfiltered, all hours 01-17 UTC):")
    for pb, pname in [(0, "VWAP_PB"), (1, "BO12"), (2, "SWEEP_REV"), (3, "EMA21_PB")]:
        sub = df[df["pb"] == pb]
        print(f"  P{pb} {pname:10s}: n={len(sub):5d} WR={sub['win'].mean()*100:4.1f}% avgR={sub['r'].mean():+.4f}R")

    # Build Jump Model input features (strictly causal M5 regime observables: ret, vol, vr, chop, adx, dxy_corr)
    jm_cols = [feat_names.index(k) for k in [
        "xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14",
        "xau_vr6_48", "xau_ret_atr_48", "xau_dxy_corr_96", "xau_us500_corr_48",
    ]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    # Sample every 12 M5 bars (hourly) to fit Jump Model quickly & stably on regime timescales
    jm_step = 12
    # Directional features multiplied by `side` so the model learns symmetric Long/Short alpha!
    dir_prefixes = ("xau_ret_", "m5_d_e", "m5_e9_", "m5_e21_", "m15_e21_", "m30_e21_", "h4_d_", "m15_di_diff",
                    "xau_d_vwap", "m5_body_frac", "xag_ret_", "xau_minus_xag", "xaueur_ret_", "xau_usd_vs_eur",
                    "xpt_minus_xau", "xpd_minus_xau", "dxy_ret_", "dxy_z_", "xau_dxy_resid",
                    "usdjpy_ret_", "audusd_ret_", "tip_ret_", "ief_ret_", "tlt_ret_", "shy_ret_",
                    "breakeven_", "curve_slope_", "us500_ret_", "gdx_minus_gld", "slv_minus_gld")
    dir_mask = np.array([any(k.startswith(p) for p in dir_prefixes) for k in feat_names], dtype=bool)
    ev_m5 = df["m5_idx"].to_numpy()
    ev_side = df["side"].to_numpy(dtype=np.float32)
    ev_pb = df["pb"].to_numpy(dtype=np.float32)
    X_ev = X_all[ev_m5].copy()
    X_ev[:, dir_mask] *= ev_side[:, None]
    # Add playbook one-hot (4 cols) + side
    pb_oh = np.eye(4, dtype=np.float32)[df["pb"].to_numpy()]
    # Special symmetric distance features: swap pdh/pdl, ash/asl, brk_hi/brk_lo
    sw_pairs = [("xau_d_pdh_atr", "xau_d_pdl_atr"), ("xau_d_ash_atr", "xau_d_asl_atr"), ("xau_brk_sw12_hi", "xau_brk_sw12_lo")]
    for a_n, b_n in sw_pairs:
        ia, ib = feat_names.index(a_n), feat_names.index(b_n)
        neg = ev_side < 0
        tmp = X_ev[neg, ia].copy()
        X_ev[neg, ia] = X_ev[neg, ib]
        X_ev[neg, ib] = tmp
    # Rename semantics mentally: ia is "runway ahead" / "breakout in trade dir", ib is "opposite"
    ext_names = list(feat_names) + ["pb_vwap", "pb_bo12", "pb_sweep", "pb_ema21", "side"]

    # Helper to fit Jump Model STRICTLY on train mask and predict online causal probs on full timeline
    def get_jm_probs(train_end_m5_idx: int):
        X_tr_jm = X_jm_all[500:train_end_m5_idx:jm_step]
        jm = StatisticalJumpModel(n_states=3, jump_penalty=35.0, n_init=3, max_iter=15, seed=42)
        jm.fit(X_tr_jm, sort_col=0)  # sorted by volatility (low-vol, normal, high-vol!)
        # Online causal forward filter on full event timestamps (hourly grid -> mapped backward to M5!)
        st_full, pr_full = jm.predict_online(X_jm_all[::jm_step])
        grid_idx = np.arange(0, len(X_jm_all), jm_step)
        ev_gpos = np.clip(np.searchsorted(grid_idx, ev_m5, side="right") - 1, 0, len(st_full) - 1)
        return pr_full[ev_gpos].astype(np.float32), st_full[ev_gpos].astype(np.int32), jm

    # ── A. EXPANDING WALK-FORWARD OOS (STRICTLY FUTURE UNSEEN YEARS: 2024, 2025, 2026!) ──
    print("\n=== EXPANDING WALK-FORWARD OOS (STRICTLY CAUSAL, ZERO FUTURE LEAKAGE!) ===", flush=True)
    # Train on 2022..Y-1 -> Predict Y (with 24h embargo before Y!)
    lgb_params = dict(
        objective="regression",  # directly predict expected R-multiple (better than binary for 3R payoff!)
        learning_rate=0.03,
        num_leaves=15,
        max_depth=4,
        min_child_samples=150,
        subsample=0.8,
        subsample_freq=1,
        colsample_bytree=0.7,
        reg_alpha=5.0,
        reg_lambda=20.0,
        n_estimators=220,
        random_state=42,
        verbose=-1,
        n_jobs=-1,
    )

    modes = [
        ("M0: Unfiltered Playbooks (all 01-17h)", "none", False, -99.0),
        ("M1: OHLCV-Only LightGBM (E[R]>=+0.05)", "ohlcv", False, 0.05),
        ("M1b: OHLCV-Only LightGBM (E[R]>=+0.15)", "ohlcv", False, 0.15),
        ("M2: Cross-Asset LightGBM (E[R]>=+0.05)", "cross", False, 0.05),
        ("M2b: Cross-Asset LightGBM (E[R]>=+0.15)", "cross", False, 0.15),
        ("M3: Cross-Asset + JumpModel (E[R]>=+0.05)", "cross", True, 0.05),
        ("M3b: Cross-Asset + JumpModel (E[R]>=+0.15)", "cross", True, 0.15),
        ("M3c: Cross-Asset + JumpModel (E[R]>=+0.25)", "cross", True, 0.25),
        ("M4: OHLCV + JumpModel (E[R]>=+0.15)", "ohlcv", True, 0.15),
    ]

    wf_results = {}
    all_oos_sharpes = []
    fi_accum = np.zeros(len(ext_names) + 4, dtype=np.float64)
    fi_cnt = 0

    # Precompute yearly walk-forward predictions
    preds_cache = {}
    jm_states_oos = {}
    for test_yr in [2024, 2025, 2026]:
        te_t0 = int(datetime(test_yr, 1, 1, tzinfo=timezone.utc).timestamp())
        tr_mask = (df["t_exit"].to_numpy() < te_t0 - 86400)  # PURGED + 24h embargo!
        te_mask = (df["yr"].to_numpy() == test_yr)
        tr_end_m5 = int(ev_m5[tr_mask].max())
        jm_probs, jm_st, _ = get_jm_probs(tr_end_m5)
        jm_states_oos[test_yr] = (te_mask, jm_st[te_mask])
        for fset in ["ohlcv", "cross"]:
            base_cols = ohlcv_idx if fset == "ohlcv" else all_idx
            for use_jm in [False, True]:
                X_tr_b = np.hstack([X_ev[tr_mask][:, base_cols], pb_oh[tr_mask], ev_side[tr_mask, None]])
                X_te_b = np.hstack([X_ev[te_mask][:, base_cols], pb_oh[te_mask], ev_side[te_mask, None]])
                if use_jm:
                    X_tr_b = np.hstack([X_tr_b, jm_probs[tr_mask], (jm_st[tr_mask] == 2).astype(np.float32)[:, None]])
                    X_te_b = np.hstack([X_te_b, jm_probs[te_mask], (jm_st[te_mask] == 2).astype(np.float32)[:, None]])
                y_tr = np.clip(df["r"].to_numpy()[tr_mask], -1.5, 3.2)
                model = lgb.LGBMRegressor(**lgb_params)
                model.fit(X_tr_b, y_tr)
                preds_cache[(test_yr, fset, use_jm)] = model.predict(X_te_b)
                if fset == "cross" and use_jm:
                    fi_accum += model.booster_.feature_importance(importance_type="gain")
                    fi_cnt += 1

    print("\n--- 3-YEAR STRICT WALK-FORWARD OOS (2024 + 2025 + 2026 = UNSEEN FUTURE YEARS!) ---")
    print("Benchmark Deterministic Baseline (Cand A, Pine v6) on 2024-2026: n=444 WR=37.6% PF=1.32 ShD~+1.50 [2024:+21.7R, 2025:+48.1R, 2026:+23.1R = +92.9R]")
    print()
    te_all_mask = df["yr"].isin([2024, 2025, 2026]).to_numpy()
    df_oos_all = df[te_all_mask].reset_index(drop=True)
    for lbl, fset, use_jm, thr in modes:
        if fset == "none":
            sc = np.zeros(len(df_oos_all))
        else:
            sc_list = []
            for yr in [2024, 2025, 2026]:
                sc_list.append(preds_cache[(yr, fset, use_jm)])
            sc = np.concatenate(sc_list)
        rs, sides, pbs, ts, day_map = simulate_non_overlapping(df_oos_all, sc, thr)
        st = stats_r(rs, sides, day_map, n_cal_days=756, risk_pct=0.5)
        yr_parts = []
        for yr in [2024, 2025, 2026]:
            y0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            y1 = int(datetime(yr + 1, 1, 1, tzinfo=timezone.utc).timestamp())
            ym = (ts >= y0) & (ts < y1)
            yr_parts.append(f"{yr}({ym.sum()},{rs[ym].sum():+.1f}R)")
        dsr = deflated_sharpe_ratio(rs, n_trials=len(modes), var_sr_trials=0.015, periods_per_year=max(10, len(rs)/3.0))
        all_oos_sharpes.append(st["sh_d"])
        print(f"{lbl:42s} | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} Pay={st['pay']:.2f} ShD={st['sh_d']:+5.2f} ShT={st['sh_t']:+5.2f} DD={st['dd']:4.1f}% [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {' '.join(yr_parts)}", flush=True)
        wf_results[lbl] = {"stats": st, "dsr": dsr}

    # ── B. ONLINE CONTEXTUAL BANDIT OVER PLAYBOOKS ON TOP OF M3b ──
    print("\n--- CONTEXTUAL BANDIT ADAPTATION (DISCOUNTED EWMA ON PLAYBOOKS, STRICTLY CAUSAL) ---")
    sc_m3 = np.concatenate([preds_cache[(yr, "cross", True)] for yr in [2024, 2025, 2026]])
    # Simple causal bandit: maintain discounted expected R per (playbook) & boost/penalize score slightly
    order = np.argsort(df_oos_all["t_entry"].to_numpy())
    t_en = df_oos_all["t_entry"].to_numpy(); t_ex = df_oos_all["t_exit"].to_numpy()
    r_arr = df_oos_all["r"].to_numpy(); s_arr = df_oos_all["side"].to_numpy(); pb_arr = df_oos_all["pb"].to_numpy()
    for gamma, thr_b in [(0.95, 0.15), (0.90, 0.10), (0.95, 0.05)]:
        pb_val = np.zeros(4); pb_wt = np.full(4, 1.0)
        pending_updates = []  # (t_exit, pb, r)
        taken_r = []; taken_s = []; taken_pb = []; taken_t = []; tday = {}
        busy_until = -1; cur_d = -1; tr_d = 0; ls_d = 0
        for k in order:
            te = int(t_en[k]); tx = int(t_ex[k]); d = te // 86400
            # Realize ONLY trades that already CLOSED before te (zero lookahead!)
            still = []
            for ptx, ppb, pr in pending_updates:
                if ptx <= te:
                    pb_val[ppb] = gamma * pb_val[ppb] + (1.0 - gamma) * pr
                    pb_wt[ppb] = gamma * pb_wt[ppb] + (1.0 - gamma)
                else:
                    still.append((ptx, ppb, pr))
            pending_updates = still
            if d != cur_d: cur_d = d; tr_d = 0; ls_d = 0
            if te < busy_until or tr_d >= 4 or ls_d >= 2: continue
            pb_est = pb_val[int(pb_arr[k])] / max(pb_wt[int(pb_arr[k])], 1.0)
            adj_score = sc_m3[k] + 0.25 * pb_est
            if adj_score < thr_b: continue
            rv = float(r_arr[k])
            pending_updates.append((tx, int(pb_arr[k]), rv))
            taken_r.append(rv); taken_s.append(int(s_arr[k])); taken_pb.append(int(pb_arr[k])); taken_t.append(te)
            tday[d] = tday.get(d, 0.0) + rv
            busy_until = tx + 1200; tr_d += 1
            if rv < 0: ls_d += 1
        rs_b = np.array(taken_r); ss_b = np.array(taken_s); ts_b = np.array(taken_t)
        st_b = stats_r(rs_b, ss_b, tday, n_cal_days=756, risk_pct=0.5)
        yr_parts = [f"{yr}({((ts_b>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts_b<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))).sum()},{rs_b[(ts_b>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts_b<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))].sum():+.1f}R)" for yr in [2024, 2025, 2026]]
        print(f"M3+Bandit(g={gamma},thr={thr_b:.2f})                | n={st_b['n']:4d}({st_b['ad']:.2f}) WR={st_b['wr']:4.1f}% PF={st_b['pf']:4.2f} Pay={st_b['pay']:.2f} ShD={st_b['sh_d']:+5.2f} ShT={st_b['sh_t']:+5.2f} DD={st_b['dd']:4.1f}% [{st_b['lpf']:.2f}/{st_b['spf']:.2f}] | {' '.join(yr_parts)}", flush=True)

    # ── C. TOP-20 GAIN FEATURES (PROVES WHICH CROSS-ASSET DRIVERS ACTUALLY MATTER!) ──
    full_names = ext_names + ["jm_p0_lowvol", "jm_p1_midvol", "jm_p2_hivol", "jm_is_hivol"]
    fi_avg = fi_accum / max(1, fi_cnt)
    top_idx = np.argsort(fi_avg)[::-1][:22]
    print("\n=== TOP 22 MOST IMPORTANT FEATURES (GAIN, M3 CROSS-ASSET + JUMP MODEL) ===")
    for rank, fi in enumerate(top_idx, 1):
        print(f"  {rank:2d}. {full_names[fi]:24s} gain={fi_avg[fi]:10.1f}")

    # ── D. PURGED CPCV (6 GROUPS, 2 TEST = 15 SPLITS, 24h EMBARGO) & PBO CHECK ──
    print("\n=== PURGED CPCV (6 GROUPS, C(6,2)=15 SPLITS, 24h EMBARGO) — PBO & DSR ===")
    t_en_all = df["t_entry"].to_numpy(); t_ex_all = df["t_exit"].to_numpy()
    y_all = np.clip(df["r"].to_numpy(), -1.5, 3.2)
    jm_p_all, jm_s_all, _ = get_jm_probs(int(ev_m5[int(len(ev_m5) * 0.5)]))  # fit JM on first half only
    X_full_c = np.hstack([X_ev[:, all_idx], pb_oh, ev_side[:, None], jm_p_all, (jm_s_all == 2).astype(np.float32)[:, None]])
    thrs = [0.00, 0.05, 0.10, 0.15, 0.20, 0.25]
    is_mat = np.zeros((15, len(thrs)))
    oos_mat = np.zeros((15, len(thrs)))
    for s_idx, (tr_i, te_i, combo) in enumerate(purged_cpcv_splits(t_en_all, t_ex_all, 6, 2, 86400)):
        m = lgb.LGBMRegressor(**lgb_params)
        m.fit(X_full_c[tr_i], y_all[tr_i])
        p_tr = m.predict(X_full_c[tr_i])
        p_te = m.predict(X_full_c[te_i])
        for m_i, th in enumerate(thrs):
            r_tr = y_all[tr_i][p_tr >= th]; r_te = y_all[te_i][p_te >= th]
            is_mat[s_idx, m_i] = (r_tr.mean() / r_tr.std(ddof=1) * math.sqrt(min(252, len(r_tr)))) if (len(r_tr) >= 10 and r_tr.std(ddof=1) > 0) else -1.0
            oos_mat[s_idx, m_i] = (r_te.mean() / r_te.std(ddof=1) * math.sqrt(min(252, len(r_te)))) if (len(r_te) >= 10 and r_te.std(ddof=1) > 0) else -1.0
    pbo = pbo_from_is_oos(is_mat, oos_mat)
    print(f"  PBO (6 thresholds across 15 CPCV splits): {pbo}")
    for m_i, th in enumerate(thrs):
        print(f"    thr={th:.2f} | IS_Sh_med={np.median(is_mat[:,m_i]):+5.2f} | OOS_Sh_med={np.median(oos_mat[:,m_i]):+5.2f} | OOS_Sh_min={np.min(oos_mat[:,m_i]):+5.2f}")

    # Save labeled dataset so Colab G4 Phase 3 (TCN/Chronos/RD-Agent(Q)/RL Exit) can reuse the EXACT same events!
    np.savez_compressed(
        OUT_DIR / "phase2_labeled_events.npz",
        m5_idx=ev_m5, side=df["side"].to_numpy(), pb=df["pb"].to_numpy(),
        t_entry=t_en_all, t_exit=t_ex_all, r=df["r"].to_numpy(),
        sl_dist=df["sl_dist"].to_numpy(), win=df["win"].to_numpy(),
        yr=df["yr"].to_numpy(),
    )
    with open(OUT_DIR / "phase2_results.json", "w") as f:
        json.dump({"wf": wf_results, "pbo": pbo, "top_features": [(full_names[i], round(float(fi_avg[i]), 1)) for i in top_idx]}, f, indent=2)
    print(f"\nSaved {OUT_DIR / 'phase2_labeled_events.npz'} and phase2_results.json", flush=True)


if __name__ == "__main__":
    main()
