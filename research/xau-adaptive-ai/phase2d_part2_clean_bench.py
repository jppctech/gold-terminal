"""Phase 2d Part 2: Bernoulli LogReg Meta-Labeling (exact Cand-A + Clean Trend Pool + All-5 Pool),
15-split Purged CPCV + real empirical DSR/PSR/PBO, and Non-Absorbing Thompson/Softmax Contextual Bandit!
Reuses cached outputs/phase2d_broad_events.npz and outputs/phase2d_canda_events.npz (runs in ~5 seconds!).
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from cpcv_dsr import deflated_sharpe_ratio, pbo_from_is_oos, purged_cpcv_splits
from jump_model import StatisticalJumpModel
from phase2b_true_metalabeling import compute_uniqueness_weights
from phase2d_exact_metalabeling import fmt_yr, port_stats, sim_weighted_portfolio

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    feat_names = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
    X_all = z["X"]; t_m5c = z["time_close"]

    ev_ca = np.load(OUT_DIR / "phase2d_canda_events.npz")
    dfc = pd.DataFrame({k: ev_ca[k] for k in ev_ca.files})
    ev_br = np.load(OUT_DIR / "phase2d_broad_events.npz")
    dfb = pd.DataFrame({k: ev_br[k] for k in ev_br.files})

    ohlcv_c = ["h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
               "m15_chop14", "xau_vol_ratio_24h", "xau_sp_atr5", "xau_vr6_48",
               "xau_d_vwap_atr", "xau_d_pdh_atr", "xau_d_ash_atr", "xau_skew_48", "hr_sin", "hr_cos"]
    cross_c = ["dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
               "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
               "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48",
               "xaueur_ret_48", "curve_slope_48"]
    dir_set = {"h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_di_diff", "xau_d_vwap_atr",
               "dxy_ret_12", "dxy_ret_48", "xau_dxy_resid_12", "xau_minus_xag_48",
               "us500_ret_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48", "xaueur_ret_48"}

    def build_X(frame, cols, n_pb=5):
        m5i = frame["m5_idx"].to_numpy(); sd = frame["side"].to_numpy(dtype=np.float64)
        idx = [feat_names.index(k) for k in cols]
        M = X_all[m5i][:, idx].astype(np.float64).copy()
        for j, k in enumerate(cols):
            if k in dir_set: M[:, j] *= sd
        M = np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6.0, 6.0)
        return np.hstack([M, np.eye(n_pb)[frame["pb"].to_numpy()]]) if n_pb > 0 else M

    jm_cols = [feat_names.index(k) for k in ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    grid_idx = np.arange(0, len(X_jm_all), 12)
    t_grid = t_m5c[::12]

    def jm_wf_for(frame):
        out = {}
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            end_m5 = int(dfb.loc[dfb["t_exit"] < t0 - 86400, "m5_idx"].max())
            jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
            jm.fit(X_jm_all[500:end_m5:12], sort_col=0)
            st, pr = jm.predict_online(X_jm_all[::12])
            gp = np.clip(np.searchsorted(grid_idx, frame["m5_idx"].to_numpy(), side="right") - 1, 0, len(st) - 1)
            out[yr] = (st[gp], pr[gp])
        return out

    jm_ca = jm_wf_for(dfc)
    jm_br = jm_wf_for(dfb)

    print("=== 1) EXACT CAND-A + BERNOULLI LOGREG META-LABELER (2024-2026 WALK-FORWARD) ===")
    dfo_ca = dfc[dfc["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    rs0, sd0, _, ts0, dm0, _ = sim_weighted_portfolio(dfo_ca, np.ones(len(dfo_ca)), cooldown_sec=0)
    st0 = port_stats(rs0, sd0, dm0, 756)
    psr0 = deflated_sharpe_ratio(rs0, n_trials=1, var_sr_trials=0.0, periods_per_year=len(rs0)/3.0)
    print(f"  CandA BASELINE          | n={st0['n']:3d} WR={st0['wr']:4.1f}% PF={st0['pf']:4.2f} ShD={st0['sh_d']:+5.2f} DD={st0['dd']:4.1f}% SumR={st0['sum_r']:+5.1f} [{st0['lpf']:.2f}/{st0['spf']:.2f}] PSR={psr0['dsr_prob']:.3f} | {fmt_yr(ts0, rs0)}")
    ca_srs = []; ca_rows = []
    for lbl, cols, C in [
        ("CrossOnly-14 LogReg(.02)", cross_c, 0.02),
        ("CrossOnly-14 LogReg(.05)", cross_c, 0.05),
        ("Cross+OHLCV LogReg(.02)", cross_c + ohlcv_c, 0.02),
        ("Cross+OHLCV LogReg(.05)", cross_c + ohlcv_c, 0.05),
    ]:
        Xb = build_X(dfc, cols, n_pb=2)
        y_w = dfc["win"].to_numpy()
        p_all = []; q_all = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = (dfc["t_exit"].to_numpy() < t0 - 86400); te = (dfc["yr"].to_numpy() == yr)
            Xm = np.hstack([Xb, jm_ca[yr][1]])
            sc = StandardScaler().fit(Xm[tr])
            m = LogisticRegression(C=C, max_iter=300).fit(sc.transform(Xm[tr]), y_w[tr])
            pt = m.predict_proba(sc.transform(Xm[tr]))[:, 1]
            pe = m.predict_proba(sc.transform(Xm[te]))[:, 1]
            p_all.append(pe); q_all.append((float(np.quantile(pt, 0.25)), float(np.quantile(pt, 0.75))))
        sc_ca = np.concatenate(p_all)
        for mode in ["SIZE", ">q25"]:
            sz = np.ones(len(dfo_ca)); pos = 0
            for idx_y, yr in enumerate([2024, 2025, 2026]):
                mm = (dfo_ca["yr"].to_numpy() == yr); q25, q75 = q_all[idx_y]
                sy = sc_ca[pos : pos + int(mm.sum())]
                sz[mm] = np.where(sy <= q25, 0.4, np.where(sy >= q75, 1.4, 1.0)) if mode == "SIZE" else np.where(sy <= q25, 0.0, 1.0)
                pos += int(mm.sum())
            rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo_ca, sz, cooldown_sec=0)
            ca_srs.append(float(rs.mean() / rs.std(ddof=1)))
            ca_rows.append((f"{lbl} {mode}", rs, sds, ts, dm))
    v_ca = float(np.var(ca_srs, ddof=1))
    for nm, rs, sds, ts, dm in ca_rows:
        st = port_stats(rs, sds, dm, 756)
        psr = deflated_sharpe_ratio(rs, n_trials=1, var_sr_trials=0.0, periods_per_year=len(rs)/3.0)
        dsr = deflated_sharpe_ratio(rs, n_trials=len(ca_rows), var_sr_trials=v_ca, periods_per_year=len(rs)/3.0)
        print(f"  {nm:29s} | n={st['n']:3d} WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] PSR={psr['dsr_prob']:.3f} DSR={dsr['dsr_prob']:.3f} | {fmt_yr(ts, rs)}")

    print("\n=== 2) CLEAN TREND POOL (VWAP+BO12+EMA21, NO SWEEP_CT!) — NO HARDCODED H4 OR ADX<26! ===")
    df_tr = dfb[dfb["pb"].isin([0, 1, 4])].reset_index(drop=True)
    # Remap pb 4 -> 2 for one-hot
    df_tr["pb_oh"] = df_tr["pb"].map({0: 0, 1: 1, 4: 2})
    w_tr = compute_uniqueness_weights(df_tr["t_entry"].to_numpy(), df_tr["t_exit"].to_numpy())
    dfo_tr = df_tr[df_tr["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    rs_r, sd_r, _, ts_r, dm_r, _ = sim_weighted_portfolio(dfo_tr, np.ones(len(dfo_tr)))
    st_r = port_stats(rs_r, sd_r, dm_r, 756)
    print(f"  RAW Clean-3 (no AI)     | n={st_r['n']:4d}({st_r['ad']:.2f}) WR={st_r['wr']:4.1f}% PF={st_r['pf']:4.2f} ShD={st_r['sh_d']:+5.2f} DD={st_r['dd']:4.1f}% SumR={st_r['sum_r']:+5.1f} [{st_r['lpf']:.2f}/{st_r['spf']:.2f}] | {fmt_yr(ts_r, rs_r)}")
    # Recompute JM aligned to df_tr
    jm_tr = jm_wf_for(df_tr)
    tr_srs = []; tr_rows = []
    for lbl, cols, add_jm in [
        ("OHLCV-15 LogReg", ohlcv_c, False),
        ("CrossOnly-14+JM LogReg", cross_c, True),
        ("Cross+OHLCV+JM LogReg", cross_c + ohlcv_c, True),
    ]:
        m5i = df_tr["m5_idx"].to_numpy(); sd_ = df_tr["side"].to_numpy(dtype=np.float64)
        idx = [feat_names.index(k) for k in cols]
        M = X_all[m5i][:, idx].astype(np.float64).copy()
        for j, k in enumerate(cols):
            if k in dir_set: M[:, j] *= sd_
        Xb = np.hstack([np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6, 6), np.eye(3)[df_tr["pb_oh"].to_numpy()]])
        p_all = []; q_all = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr_m = (df_tr["t_exit"].to_numpy() < t0 - 86400); te_m = (df_tr["yr"].to_numpy() == yr)
            Xm = np.hstack([Xb, jm_tr[yr][1]]) if add_jm else Xb
            sc = StandardScaler().fit(Xm[tr_m])
            mdl = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xm[tr_m]), df_tr["win"].to_numpy()[tr_m], sample_weight=w_tr[tr_m])
            pt = mdl.predict_proba(sc.transform(Xm[tr_m]))[:, 1]
            pe = mdl.predict_proba(sc.transform(Xm[te_m]))[:, 1]
            p_all.append(pe); q_all.append({q: float(np.quantile(pt, q)) for q in (0.60, 0.70, 0.80)})
        sc_t = np.concatenate(p_all)
        for q in (0.60, 0.70, 0.80):
            sz = np.zeros(len(dfo_tr)); pos = 0
            for idx_y, yr in enumerate([2024, 2025, 2026]):
                mm = (dfo_tr["yr"].to_numpy() == yr)
                sy = sc_t[pos : pos + int(mm.sum())]
                sz[mm] = np.where(sy >= q_all[idx_y][q], 1.0, 0.0)
                pos += int(mm.sum())
            rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo_tr, sz)
            tr_srs.append(float(rs.mean() / rs.std(ddof=1)) if (len(rs) > 2 and rs.std(ddof=1) > 0) else 0.0)
            tr_rows.append((f"{lbl} q{int(q*100)}", rs, sds, ts, dm))
    v_tr = float(np.var(tr_srs, ddof=1))
    for nm, rs, sds, ts, dm in tr_rows:
        st = port_stats(rs, sds, dm, 756)
        psr = deflated_sharpe_ratio(rs, n_trials=1, var_sr_trials=0.0, periods_per_year=max(10, len(rs)/3.0))
        dsr = deflated_sharpe_ratio(rs, n_trials=len(tr_rows), var_sr_trials=v_tr, periods_per_year=max(10, len(rs)/3.0))
        print(f"  {nm:28s} | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] PSR={psr['dsr_prob']:.3f} DSR={dsr['dsr_prob']:.3f} | {fmt_yr(ts, rs)}")

    print("\n=== 3) SOFTMAX / THOMPSON CONTEXTUAL BANDIT (NON-ABSORBING, SHADOW-SAFE!) ON CLEAN-3 ===")
    # Continuous sizing weight in [0.25, 1.5] via Bayesian Normal-Gamma posterior over (JM_state, pb)
    # Updates STRICTLY on closed trades! Never gets trapped at 0!
    st_vec = jm_tr[2024][0].copy()
    for yr in [2025, 2026]:
        m_y = (df_tr["yr"].to_numpy() == yr)
        st_vec[m_y] = jm_tr[yr][0][m_y]
    for gamma, min_sz in [(0.96, 0.25), (0.92, 0.25)]:
        num = {}; den = {}; pending = []
        order = np.argsort(df_tr["t_entry"].to_numpy(), kind="mergesort")
        te_a = df_tr["t_entry"].to_numpy(); tx_a = df_tr["t_exit"].to_numpy()
        pb_a = df_tr["pb_oh"].to_numpy(); rv_a = df_tr["r"].to_numpy(); sd_a = df_tr["side"].to_numpy(); yr_a = df_tr["yr"].to_numpy()
        busy = -1; tr_d = {}; ls_d = {}
        rs, sds, ts = [], [], []; dmap = {}
        for k in order:
            te = int(te_a[k]); tx = int(tx_a[k]); s_ = int(st_vec[k]); p_ = int(pb_a[k])
            keep = []
            for p_tx, ps, pp, pr in pending:
                if p_tx <= te:
                    key = (ps, pp)
                    num[key] = gamma * num.get(key, 0.0) + pr
                    den[key] = gamma * den.get(key, 0.0) + 1.0
                else: keep.append((p_tx, ps, pp, pr))
            pending = keep
            if yr_a[k] < 2024:
                pending.append((tx, s_, p_, float(rv_a[k]))); continue
            if te < busy + 1200: continue
            dk = te // 86400
            if tr_d.get(dk, 0) >= 4 or ls_d.get(dk, 0) >= 2: continue
            # Shrinkage posterior mean (prior = 0.0 with strength 8 trades) -> smooth weight!
            mu = num.get((s_, p_), 0.0) / (den.get((s_, p_), 0.0) + 8.0)
            w = max(min_sz, min(1.5, 0.75 + 2.5 * mu))
            busy = tx; tr_d[dk] = tr_d.get(dk, 0) + 1
            r_k = float(rv_a[k]) * w
            if r_k < 0: ls_d[dk] = ls_d.get(dk, 0) + 1
            pending.append((tx, s_, p_, float(rv_a[k])))
            rs.append(r_k); sds.append(int(sd_a[k])); ts.append(te)
            dmap[dk] = dmap.get(dk, 0.0) + r_k
        rs = np.array(rs); sds = np.array(sds); ts = np.array(ts)
        st = port_stats(rs, sds, dmap, 756)
        psr = deflated_sharpe_ratio(rs, n_trials=1, var_sr_trials=0.0, periods_per_year=len(rs)/3.0)
        print(f"  SoftBandit(g={gamma},min={min_sz}) | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] PSR={psr['dsr_prob']:.3f} | {fmt_yr(ts, rs)}")

    print("\n=== 4) 15-SPLIT PURGED CPCV (24h embargo) ON CLEAN-3 & ALL-5 (REAL PBO!) ===")
    for pool_name, frame, n_pb, pb_col in [("ALL-5", dfb, 5, "pb"), ("CLEAN-3", df_tr, 3, "pb_oh")]:
        t_en = frame["t_entry"].to_numpy(); t_ex = frame["t_exit"].to_numpy()
        r_v = frame["r"].to_numpy(); w_y = frame["win"].to_numpy()
        w_u = compute_uniqueness_weights(t_en, t_ex)
        splits = list(purged_cpcv_splits(t_en, t_ex, n_groups=6, n_test_groups=2, embargo_sec=86400))
        cfgs = [("OHLCV-15", ohlcv_c, False), ("CrossOnly-14+JM", cross_c, True), ("Cross+OHLCV+JM", cross_c + ohlcv_c, True)]
        is_m = np.zeros((len(splits), len(cfgs))); oos_m = np.zeros((len(splits), len(cfgs)))
        for ci, (cname, cols, add_jm) in enumerate(cfgs):
            m5i = frame["m5_idx"].to_numpy(); sd_ = frame["side"].to_numpy(dtype=np.float64)
            idx = [feat_names.index(k) for k in cols]
            M = X_all[m5i][:, idx].astype(np.float64).copy()
            for j, k in enumerate(cols):
                if k in dir_set: M[:, j] *= sd_
            Xb = np.hstack([np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6, 6), np.eye(n_pb)[frame[pb_col].to_numpy()]])
            oos_r = []
            for si, (tr_i, te_i, _) in enumerate(splits):
                if add_jm:
                    te_days = set((t_en[te_i] // 86400).tolist())
                    te_pad = set(d + o for d in te_days for o in (-1, 0, 1))
                    gm = np.array([(int(tv) // 86400) not in te_pad for tv in t_grid], dtype=bool); gm[:42] = False
                    jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=2, max_iter=10, seed=42)
                    jm.fit(X_jm_all[::12][gm][::2], sort_col=0)
                    _, pr_ = jm.predict_online(X_jm_all[::12])
                    gp_tr = np.clip(np.searchsorted(grid_idx, m5i[tr_i], side="right") - 1, 0, len(pr_) - 1)
                    gp_te = np.clip(np.searchsorted(grid_idx, m5i[te_i], side="right") - 1, 0, len(pr_) - 1)
                    Xtr = np.hstack([Xb[tr_i], pr_[gp_tr]]); Xte = np.hstack([Xb[te_i], pr_[gp_te]])
                else:
                    Xtr = Xb[tr_i]; Xte = Xb[te_i]
                sc = StandardScaler().fit(Xtr)
                mdl = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xtr), w_y[tr_i], sample_weight=w_u[tr_i])
                p_tr = mdl.predict_proba(sc.transform(Xtr))[:, 1]; p_te = mdl.predict_proba(sc.transform(Xte))[:, 1]
                q = float(np.quantile(p_tr, 0.75))
                rt_ = r_v[tr_i][p_tr >= q]; re_ = r_v[te_i][p_te >= q]
                is_m[si, ci] = rt_.mean() / rt_.std(ddof=1) * math.sqrt(252) if (len(rt_) > 10 and rt_.std(ddof=1) > 0) else 0.0
                oos_m[si, ci] = re_.mean() / re_.std(ddof=1) * math.sqrt(252) if (len(re_) > 10 and re_.std(ddof=1) > 0) else 0.0
                oos_r.append(float(re_.mean()) if len(re_) else 0.0)
            print(f"  CPCV {pool_name:7s} {cname:16s} | IS_med={np.median(is_m[:,ci]):+5.2f} | OOS_med={np.median(oos_m[:,ci]):+5.2f} | OOS_avgR={np.mean(oos_r):+.4f}R | pos={sum(x>0 for x in oos_m[:,ci])}/{len(splits)}", flush=True)
        print(f"  CPCV {pool_name:7s} PBO:", pbo_from_is_oos(is_m, oos_m))

    # Print standardized LogReg coefficients on full 2022-2025 train for interpretability!
    print("\n=== TOP FEATURE DRIVERS (LogReg Cross+OHLCV+JM on CLEAN-3, 2022-2025) ===")
    cols_all = cross_c + ohlcv_c
    m5i = df_tr["m5_idx"].to_numpy(); sd_ = df_tr["side"].to_numpy(dtype=np.float64)
    M = X_all[m5i][:, [feat_names.index(k) for k in cols_all]].astype(np.float64).copy()
    for j, k in enumerate(cols_all):
        if k in dir_set: M[:, j] *= sd_
    Xb = np.hstack([np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6, 6), np.eye(3)[df_tr["pb_oh"].to_numpy()], jm_tr[2026][1]])
    f_lbls = cols_all + ["PB_VWAP", "PB_BO12", "PB_EMA21", "JM_low", "JM_mid", "JM_hi"]
    tr_m = df_tr["yr"].to_numpy() < 2026
    sc = StandardScaler().fit(Xb[tr_m])
    mdl = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xb[tr_m]), df_tr["win"].to_numpy()[tr_m], sample_weight=w_tr[tr_m])
    coefs = sorted(zip(mdl.coef_[0], f_lbls), key=lambda x: abs(x[0]), reverse=True)
    for w_, nm in coefs[:16]:
        print(f"  {nm:20s}: {w_:+.4f}")


if __name__ == "__main__":
    main()
