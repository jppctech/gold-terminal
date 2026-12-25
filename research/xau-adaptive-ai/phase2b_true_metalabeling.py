"""Phase 2b: Fix Episode Memorization (López de Prado True Meta-Labeling + Uniqueness Weights + Regularization).
Compares under the EXACT SAME 15-split Purged CPCV (PBO + DSR) & 3-Year Walk-Forward (2024/2025/2026):
  - 116-feat Deep LightGBM (failed CPCV PBO=0.47, OOS_Sh=+0.01)
  - 20-feat Uniqueness-Weighted Ridge/Logistic (Linear baseline!)
  - 20-feat Uniqueness-Weighted Ultra-Shallow LightGBM (max_depth=2, leaves=4, min_child=400)
  - Both on (A) ALL broad events (68k) AND (B) Structural H4/M30/M15+M1 Sniper events (~2k-4k!)
  - Plus checks whether Cross-Asset features (US500/DXY/XAG/TIP/GDX) improve OOS DSR & PBO over OHLCV-only!
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.preprocessing import StandardScaler
from cpcv_dsr import deflated_sharpe_ratio, pbo_from_is_oos, purged_cpcv_splits
from jump_model import StatisticalJumpModel
from phase2_regime_meta_cpcv import simulate_non_overlapping, stats_r

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"


def compute_uniqueness_weights(t_entry: np.ndarray, t_exit: np.ndarray) -> np.ndarray:
    """Approximate average uniqueness u_i = 1 / avg_concurrency(i) in O(n log n) via sweep-line!"""
    n = len(t_entry)
    ev = []
    for i in range(n):
        ev.append((int(t_entry[i]), 1))
        ev.append((int(t_exit[i]), -1))
    ev.sort(key=lambda x: (x[0], -x[1]))
    # Prefix lookup for concurrency at entry & midpoint
    times = np.empty(len(ev), dtype=np.int64)
    conc = np.empty(len(ev), dtype=np.float64)
    c = 0
    for k, (ts, delta) in enumerate(ev):
        c += delta
        times[k] = ts
        conc[k] = max(1, c)
    # Sample 3 points inside each label interval [t_entry, t_exit]
    w = np.zeros(n, dtype=np.float64)
    for frac in (0.15, 0.50, 0.85):
        pts = (t_entry + frac * (t_exit - t_entry)).astype(np.int64)
        idx = np.clip(np.searchsorted(times, pts, side="right") - 1, 0, len(conc) - 1)
        w += (1.0 / conc[idx]) / 3.0
    # Normalize mean weight to 1.0
    return (w / max(w.mean(), 1e-9)).astype(np.float32)


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    with open(DATA_DIR / "xau_cross_asset_panel_features.json") as f:
        feat_names = json.load(f)["features"]
    ev = np.load(OUT_DIR / "phase2_labeled_events.npz")

    df = pd.DataFrame({
        "m5_idx": ev["m5_idx"], "side": ev["side"], "pb": ev["pb"],
        "t_entry": ev["t_entry"], "t_exit": ev["t_exit"], "r": ev["r"],
        "sl_dist": ev["sl_dist"], "win": ev["win"], "yr": ev["yr"],
    })
    print(f"Loaded {len(df):,} events across {sorted(df['yr'].unique())}", flush=True)

    # Compact, orthogonal, economically grounded feature sets (NO raw episode fingerprinting!)
    ohlcv_compact = [
        "h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
        "m15_chop14", "xau_vol_ratio_24h", "xau_sp_atr5", "xau_vr6_48",
        "xau_d_vwap_atr", "xau_d_pdh_atr", "xau_d_pdl_atr", "xau_d_ash_atr",
        "xau_d_asl_atr", "xau_skew_48", "m5_rng_atr", "hr_sin", "hr_cos",
    ]
    cross_compact = [
        "dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
        "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
        "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48",
    ]
    dir_set = {
        "h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_di_diff", "xau_d_vwap_atr",
        "dxy_ret_12", "dxy_ret_48", "xau_dxy_resid_12", "xau_minus_xag_48",
        "us500_ret_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48",
    }

    X_all = z["X"]
    ev_m5 = df["m5_idx"].to_numpy()
    ev_side = df["side"].to_numpy(dtype=np.float32)

    def build_X(cols):
        idx = [feat_names.index(k) for k in cols]
        M = X_all[ev_m5][:, idx].astype(np.float64).copy()
        for j, k in enumerate(cols):
            if k in dir_set:
                M[:, j] *= ev_side
        # Swap runway symmetrically
        if "xau_d_pdh_atr" in cols and "xau_d_pdl_atr" in cols:
            ia, ib = cols.index("xau_d_pdh_atr"), cols.index("xau_d_pdl_atr")
            neg = ev_side < 0
            M[neg, ia], M[neg, ib] = M[neg, ib].copy(), M[neg, ia].copy()
        if "xau_d_ash_atr" in cols and "xau_d_asl_atr" in cols:
            ia, ib = cols.index("xau_d_ash_atr"), cols.index("xau_d_asl_atr")
            neg = ev_side < 0
            M[neg, ia], M[neg, ib] = M[neg, ib].copy(), M[neg, ia].copy()
        # Median-safe cleanup
        M = np.nan_to_num(M, nan=0.0, posinf=0.0, neginf=0.0)
        M = np.clip(M, -6.0, 6.0)
        return M

    pb_oh = np.eye(4, dtype=np.float64)[df["pb"].to_numpy()]
    X_o = np.hstack([build_X(ohlcv_compact), pb_oh])
    X_c = np.hstack([build_X(ohlcv_compact + cross_compact), pb_oh])
    X_xonly = np.hstack([build_X(cross_compact), pb_oh])

    # Uniqueness weights!
    w_uniq = compute_uniqueness_weights(df["t_entry"].to_numpy(), df["t_exit"].to_numpy())
    print(f"Uniqueness weights: min={w_uniq.min():.3f} p50={np.median(w_uniq):.3f} max={w_uniq.max():.3f}", flush=True)

    # Also build causal Jump Model states (hourly fit on first half for CPCV, per-year causal for WF!)
    jm_cols = [feat_names.index(k) for k in ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    jm_step = 12
    grid_idx = np.arange(0, len(X_jm_all), jm_step)

    def get_jm(train_end_m5):
        jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
        jm.fit(X_jm_all[500:train_end_m5:jm_step], sort_col=0)
        st, pr = jm.predict_online(X_jm_all[::jm_step])
        gp = np.clip(np.searchsorted(grid_idx, ev_m5, side="right") - 1, 0, len(st) - 1)
        return pr[gp], st[gp]

    y_r = np.clip(df["r"].to_numpy(), -1.5, 3.2)
    y_w = df["win"].to_numpy()
    t_en = df["t_entry"].to_numpy()
    t_ex = df["t_exit"].to_numpy()

    # ── TEST 1: PURGED CPCV (C(6,2)=15 SPLITS, 24h EMBARGO) COMPARING MODEL FAMILIES ──
    print("\n=== TEST 1: PURGED CPCV (15 SPLITS, 24h EMBARGO) — FIXING EPISODE MEMORIZATION ===")
    print("Goal: Close IS vs OOS gap AND push OOS_Sh_med > +1.0 with PBO < 0.30!")
    jm_pr0, _ = get_jm(int(ev_m5[int(len(ev_m5) * 0.5)]))
    X_o_jm = np.hstack([X_o, jm_pr0])
    X_c_jm = np.hstack([X_c, jm_pr0])

    def run_cpcv(label, X_mat, model_fn, use_weights=True, thrs=(0.0, 0.05, 0.10, 0.15, 0.20), is_prob=False):
        if is_prob:
            thrs = (0.28, 0.30, 0.32, 0.35, 0.38)
        is_m = np.zeros((15, len(thrs)))
        oos_m = np.zeros((15, len(thrs)))
        all_r_top = []
        for si, (tr_i, te_i, _) in enumerate(purged_cpcv_splits(t_en, t_ex, 6, 2, 86400)):
            wt = w_uniq[tr_i] if use_weights else None
            p_tr, p_te = model_fn(X_mat[tr_i], (y_w[tr_i] if is_prob else y_r[tr_i]), X_mat[te_i], wt)
            for mi, th in enumerate(thrs):
                r_tr = y_r[tr_i][p_tr >= th]; r_te = y_r[te_i][p_te >= th]
                is_m[si, mi] = (r_tr.mean() / r_tr.std(ddof=1) * math.sqrt(min(252, len(r_tr)))) if (len(r_tr) >= 30 and r_tr.std(ddof=1) > 0) else -1.0
                oos_m[si, mi] = (r_te.mean() / r_te.std(ddof=1) * math.sqrt(min(252, len(r_te)))) if (len(r_te) >= 30 and r_te.std(ddof=1) > 0) else -1.0
            # Collect middle threshold OOS average R
            mid_th = thrs[2]
            sel = y_r[te_i][p_te >= mid_th]
            if len(sel): all_r_top.append(float(sel.mean()))
        pbo = pbo_from_is_oos(is_m, oos_m)
        best_col = int(np.argmax(np.median(oos_m, axis=0)))
        print(f"  {label:42s} | IS_med={np.median(is_m[:,best_col]):+5.2f} OOS_med={np.median(oos_m[:,best_col]):+5.2f} OOS_min={np.min(oos_m[:,best_col]):+5.2f} (thr={thrs[best_col]:.2f}) | PBO={pbo['pbo']:.2f} | AvgR(mid)={np.mean(all_r_top) if all_r_top else 0:+.4f}R", flush=True)

    def m_ridge(alpha=5000.0):
        def f(Xtr, ytr, Xte, wt):
            sc = StandardScaler().fit(Xtr)
            m = Ridge(alpha=alpha).fit(sc.transform(Xtr), ytr, sample_weight=wt)
            return m.predict(sc.transform(Xtr)), m.predict(sc.transform(Xte))
        return f

    def m_logreg(C=0.01):
        def f(Xtr, ytr, Xte, wt):
            sc = StandardScaler().fit(Xtr)
            m = LogisticRegression(C=C, max_iter=300).fit(sc.transform(Xtr), ytr, sample_weight=wt)
            return m.predict_proba(sc.transform(Xtr))[:, 1], m.predict_proba(sc.transform(Xte))[:, 1]
        return f

    def m_lgb_shallow(depth=2, leaves=4, est=60, min_child=400, reg_l=100.0, col=0.5):
        def f(Xtr, ytr, Xte, wt):
            m = lgb.LGBMRegressor(
                objective="regression", learning_rate=0.03, max_depth=depth, num_leaves=leaves,
                min_child_samples=min_child, n_estimators=est, colsample_bytree=col,
                subsample=0.7, subsample_freq=1, reg_alpha=10.0, reg_lambda=reg_l,
                random_state=42, verbose=-1, n_jobs=-1,
            ).fit(Xtr, ytr, sample_weight=wt)
            return m.predict(Xtr), m.predict(Xte)
        return f

    run_cpcv("1. Ridge(5000) OHLCV-18 + UniqWt", X_o, m_ridge(5000), True)
    run_cpcv("2. Ridge(5000) CrossAsset-30 + UniqWt", X_c, m_ridge(5000), True)
    run_cpcv("3. Ridge(5000) CrossAsset-30 + JM", X_c_jm, m_ridge(5000), True)
    run_cpcv("4. Ridge(5000) CrossOnly-12 + UniqWt", X_xonly, m_ridge(5000), True)
    run_cpcv("5. LogReg(0.01) CrossAsset-30 + JM", X_c_jm, m_logreg(0.01), True, is_prob=True)
    run_cpcv("6. ShallowLGB(d2,L4) OHLCV-18 + UniqWt", X_o, m_lgb_shallow(), True)
    run_cpcv("7. ShallowLGB(d2,L4) Cross-30 + UniqWt", X_c, m_lgb_shallow(), True)
    run_cpcv("8. ShallowLGB(d2,L4) Cross-30 + JM", X_c_jm, m_lgb_shallow(), True)
    run_cpcv("9. TinyLGB(d1,L2,est=80) Cross-30 + JM", X_c_jm, m_lgb_shallow(depth=1, leaves=2, est=80, min_child=500, reg_l=200.0), True)

    # ── TEST 2: TRUE META-LABELING ON PRIMARY STRUCTURAL SETUPS (H4 + M30 + M15 + DI + ACTIVE HRS!) ──
    print("\n=== TEST 2: TRUE META-LABELING (PRIMARY = H4+M30+M15+DI ACTIVE HRS; SECONDARY = AI!) ===")
    h4 = z["h4_d_e50"] if "h4_d_e50" in z.files else X_all[:, feat_names.index("h4_d_e50")]
    e15d = X_all[:, feat_names.index("m15_e21_e50")]
    e30d = X_all[:, feat_names.index("m30_e21_e50")]
    did = X_all[:, feat_names.index("m15_di_diff")]
    hr_a = X_all[:, feat_names.index("hr_utc")]
    prim_mask = (
        (ev_side * h4[ev_m5] > 0)
        & (ev_side * e15d[ev_m5] > 0)
        & (ev_side * e30d[ev_m5] > 0)
        & (ev_side * did[ev_m5] > 0)
        & np.isin(hr_a[ev_m5].astype(int), [7, 8, 13, 14, 15, 16, 17])
        & np.isin(df["pb"].to_numpy(), [0, 1])  # VWAP_PB + BO12
    )
    df_p = df[prim_mask].reset_index(drop=True)
    print(f"Primary structural events: n={len(df_p):,} | raw WR={df_p['win'].mean()*100:.1f}% | raw avgR={df_p['r'].mean():+.4f}R")
    print("  (By year:", {int(y): (int((df_p['yr']==y).sum()), round(float(df_p[df_p['yr']==y]['r'].mean()), 4)) for y in sorted(df_p['yr'].unique())}, ")")

    # Test strict 3-year Walk-Forward (2024, 2025, 2026) of Secondary Meta-Labeler on Primary events!
    X_pc = X_c_jm[prim_mask]
    X_po = X_o[prim_mask]
    w_p = w_uniq[prim_mask]
    y_pr = np.clip(df_p["r"].to_numpy(), -1.5, 3.2)
    y_pw = df_p["win"].to_numpy()
    te_p = df_p["t_entry"].to_numpy()
    tx_p = df_p["t_exit"].to_numpy()

    def eval_wf_primary(label, X_mat, fn, thrs, is_prob=False):
        te_all = df_p["yr"].isin([2024, 2025, 2026]).to_numpy()
        dfo = df_p[te_all].reset_index(drop=True)
        sc_parts = []
        coef_sum = None
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = tx_p < (t0 - 86400)
            te = df_p["yr"].to_numpy() == yr
            _, p_te = fn(X_mat[tr], (y_pw[tr] if is_prob else y_pr[tr]), X_mat[te], w_p[tr])
            sc_parts.append(p_te)
        sc = np.concatenate(sc_parts)
        for th in thrs:
            rs, sds, pbs, ts, dmap = simulate_non_overlapping(dfo, sc, th, max_per_day=4, max_losses_day=2, cooldown_sec=1200)
            st = stats_r(rs, sds, dmap, 756, 0.5)
            yr_s = [f"{yr}({((ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))).sum()},{rs[(ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))].sum():+.1f}R)" for yr in [2024, 2025, 2026]]
            dsr = deflated_sharpe_ratio(rs, n_trials=6, var_sr_trials=0.02, periods_per_year=max(10, len(rs)/3.0))
            print(f"  {label:32s} thr={th:+.2f} | n={st['n']:3d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} Pay={st['pay']:.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {' '.join(yr_s)}", flush=True)

    eval_wf_primary("P_RAW (no meta filter)", X_po, lambda a,b,c,w: (np.zeros(len(a)), np.zeros(len(c))), [-1.0])
    eval_wf_primary("P + Ridge(500) OHLCV-18", X_po, m_ridge(500.0), [0.00, 0.08, 0.15])
    eval_wf_primary("P + Ridge(500) Cross30+JM", X_pc, m_ridge(500.0), [0.00, 0.08, 0.15])
    eval_wf_primary("P + LogReg(0.02) Cross30+JM", X_pc, m_logreg(0.02), [0.30, 0.34, 0.38], is_prob=True)
    eval_wf_primary("P + ShallowLGB(d2,L4) Cross30+JM", X_pc, m_lgb_shallow(2, 4, 60, 150, 50.0, 0.5), [0.00, 0.08, 0.15])
    eval_wf_primary("P + TinyLGB(d1,L2) Cross30+JM", X_pc, m_lgb_shallow(1, 2, 80, 150, 50.0, 0.5), [0.00, 0.08, 0.15])

    # Inspect standardized Ridge coefficients on full Primary data to see REAL linear edge drivers!
    print("\n=== RIDGE(500) STANDARDIZED COEFFICIENTS ON PRIMARY EVENTS (ALL 2022-2026, DIAGNOSTIC) ===")
    sc_d = StandardScaler().fit(X_pc)
    rg = Ridge(alpha=500.0).fit(sc_d.transform(X_pc), y_pr, sample_weight=w_p)
    c_names = ohlcv_compact + cross_compact + ["pb_vwap", "pb_bo12", "pb_sweep", "pb_ema21", "jm_p0_lo", "jm_p1_mid", "jm_p2_hi"]
    ord_c = np.argsort(np.abs(rg.coef_))[::-1]
    for k in ord_c[:20]:
        print(f"  {c_names[k]:22s}: {rg.coef_[k]:+.4f}")

    # Also test exact Cross-Asset-Only signal (standalone, NO M15/M30 rules — pure DXY+TIP+US500+XAG!)
    print("\n=== TEST 3: PURE LINEAR RIDGE CROSS-ASSET WALK-FORWARD (NO M15/M30 HARDCODED RULES AT ALL!) ===")
    te_all = df["yr"].isin([2024, 2025, 2026]).to_numpy()
    dfo = df[te_all].reset_index(drop=True)
    for lbl, X_mat, alpha in [
        ("Ridge(5000) Cross+JM on 68k", X_c_jm, 5000.0),
        ("Ridge(20000) Cross+JM on 68k", X_c_jm, 20000.0),
        ("Ridge(5000) OHLCV-18 on 68k", X_o, 5000.0),
        ("Ridge(5000) CrossOnly-12 on 68k", X_xonly, 5000.0),
    ]:
        parts = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = t_ex < (t0 - 86400); te = df["yr"].to_numpy() == yr
            _, p = m_ridge(alpha)(X_mat[tr], y_r[tr], X_mat[te], w_uniq[tr])
            parts.append(p)
        sc = np.concatenate(parts)
        for th in [0.05, 0.12]:
            rs, sds, pbs, ts, dmap = simulate_non_overlapping(dfo, sc, th, max_per_day=4, max_losses_day=2, cooldown_sec=1200)
            st = stats_r(rs, sds, dmap, 756, 0.5)
            yr_s = [f"{yr}({((ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))).sum()},{rs[(ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))].sum():+.1f}R)" for yr in [2024, 2025, 2026]]
            print(f"  {lbl:34s} thr={th:.2f} | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% [{st['lpf']:.2f}/{st['spf']:.2f}] | {' '.join(yr_s)}", flush=True)


if __name__ == "__main__":
    main()
