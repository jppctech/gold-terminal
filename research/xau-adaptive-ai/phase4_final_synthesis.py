"""Phase 4: Final Honest Head-to-Head Synthesis on Exact M1-Simulated 2022-2026 XAUUSD Data.
Tests ONLY the surviving evidence-backed components from Phases 2 & 3 (NO noise LLM ratios, NO TCN/PPO losers!):
  1. Exact Cand A Baseline (Pine v6 deterministic benchmark)
  2. Cand A + RidgeCV(Cross+OHLCV+JM) (SIZE & >q25)
  3. Cand A + Clean LLM-inspired features (xau_dxy_spread_12, xau_eff_12)
  4. Cand A + Non-Absorbing Bayesian SoftBandit (JM_state x playbook)
  5. Cand A + RidgeCV(Cross+OHLCV+JM) + SoftBandit (Hybrid Adaptive Meta-System!)
All strictly expanding Walk-Forward across 2024 + 2025 + 2026, with real MT5 costs ($0.33/oz RT).
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler

from cpcv_dsr import deflated_sharpe_ratio
from jump_model import StatisticalJumpModel
from phase2d_exact_metalabeling import fmt_yr, port_stats, sim_weighted_portfolio

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    fn = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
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

    def build_X(cols, add_llm_clean=False):
        m5i = dfc["m5_idx"].to_numpy(); sd = dfc["side"].to_numpy(dtype=np.float64)
        idx = [fn.index(k) for k in cols]
        M = X_all[m5i][:, idx].astype(np.float64).copy()
        for j, k in enumerate(cols):
            if k in dir_set: M[:, j] *= sd
        parts = [np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6.0, 6.0), np.eye(2)[dfc["pb"].to_numpy()]]
        if add_llm_clean:
            xr12 = X_all[m5i, fn.index("xau_ret_12")] * sd
            dr12 = X_all[m5i, fn.index("dxy_ret_12")] * sd
            xa12 = X_all[m5i, fn.index("xau_ret_atr_12")] * sd
            rv12 = np.maximum(X_all[m5i, fn.index("xau_rvol_12")], 1e-5)
            f1 = np.clip(np.nan_to_num(xr12 - dr12, 0.0), -6.0, 6.0)
            f2 = np.clip(np.nan_to_num(xa12 / rv12, 0.0), -6.0, 6.0)
            parts.append(np.column_stack([f1, f2]))
        return np.hstack(parts)

    # Causal JM states & probs per walk-forward year
    jm_cols = [fn.index(k) for k in ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    grid_idx = np.arange(0, len(X_jm_all), 12)
    jm_ca = {}
    for yr in [2024, 2025, 2026]:
        t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
        end_m5 = int(dfb.loc[dfb["t_exit"] < t0 - 86400, "m5_idx"].max())
        jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
        jm.fit(X_jm_all[500:end_m5:12], sort_col=0)
        st, pr = jm.predict_online(X_jm_all[::12])
        gp = np.clip(np.searchsorted(grid_idx, dfc["m5_idx"].to_numpy(), side="right") - 1, 0, len(st) - 1)
        jm_ca[yr] = (st[gp], pr[gp])

    dfo = dfc[dfc["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    y_r = np.clip(dfc["r"].to_numpy(), -1.5, 3.2)

    # SoftBandit weights aligned strictly causally on Cand A (warmup 2022-2023)
    st_vec = jm_ca[2024][0].copy()
    for yr in [2025, 2026]:
        m_y = (dfc["yr"].to_numpy() == yr)
        st_vec[m_y] = jm_ca[yr][0][m_y]
    order = np.argsort(dfc["t_entry"].to_numpy(), kind="mergesort")
    gamma = 0.94; num = {}; den = {}; pending = []
    sb_w_all = np.ones(len(dfc))
    for k in order:
        te = int(dfc["t_entry"].iloc[k]); tx = int(dfc["t_exit"].iloc[k])
        s_ = int(st_vec[k]); p_ = int(dfc["pb"].iloc[k])
        keep = []
        for p_tx, ps, pp, pr in pending:
            if p_tx <= te:
                num[(ps, pp)] = gamma * num.get((ps, pp), 0.0) + pr
                den[(ps, pp)] = gamma * den.get((ps, pp), 0.0) + 1.0
            else: keep.append((p_tx, ps, pp, pr))
        pending = keep
        mu = num.get((s_, p_), 0.0) / (den.get((s_, p_), 0.0) + 8.0)
        sb_w_all[k] = max(0.4, min(1.4, 0.85 + 2.0 * mu))
        pending.append((tx, s_, p_, float(dfc["r"].iloc[k])))
    te_mask = dfc["yr"].isin([2024, 2025, 2026]).to_numpy()
    sb_w = sb_w_all[te_mask]

    def ridge_wf_weights(add_llm=False):
        Xb = build_X(cross_c + ohlcv_c, add_llm_clean=add_llm)
        sc_p = []; qs = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = (dfc["t_exit"].to_numpy() < t0 - 86400); te = (dfc["yr"].to_numpy() == yr)
            Xm = np.hstack([Xb, jm_ca[yr][1]])
            sc = StandardScaler().fit(Xm[tr])
            mdl = RidgeCV(alphas=[50, 200, 500, 1500, 4000]).fit(sc.transform(Xm[tr]), y_r[tr])
            pt = mdl.predict(sc.transform(Xm[tr])); pe = mdl.predict(sc.transform(Xm[te]))
            sc_p.append(pe); qs.append((float(np.quantile(pt, 0.25)), float(np.quantile(pt, 0.75))))
        sc_cat = np.concatenate(sc_p)
        w_sz = np.ones(len(dfo)); w_q25 = np.ones(len(dfo)); pos = 0
        for iy, yr in enumerate([2024, 2025, 2026]):
            m = (dfo["yr"].to_numpy() == yr); q25, q75 = qs[iy]
            sy = sc_cat[pos : pos + int(m.sum())]
            w_sz[m] = np.where(sy <= q25, 0.4, np.where(sy >= q75, 1.4, 1.0))
            w_q25[m] = np.where(sy <= q25, 0.0, 1.0)
            pos += int(m.sum())
        return w_sz, w_q25

    w_sz, w_q25 = ridge_wf_weights(False)
    w_sz_l, w_q25_l = ridge_wf_weights(True)

    configs = [
        ("1. CandA Baseline (Pine v6)", np.ones(len(dfo))),
        ("2. CandA + SoftBandit (JM x pb)", sb_w),
        ("3. CandA + RidgeCV Cross+OHLCV+JM SIZE", w_sz),
        ("4. CandA + RidgeCV Cross+OHLCV+JM >q25", w_q25),
        ("5. CandA + RidgeCV + LLM_2feats   SIZE", w_sz_l),
        ("6. CandA + RidgeCV + LLM_2feats   >q25", w_q25_l),
        ("7. Hybrid: RidgeCV >q25 x SoftBandit", w_q25 * sb_w),
        ("8. Hybrid: RidgeCV SIZE x SoftBandit", w_sz * sb_w),
    ]
    print("=== PHASE 4 FINAL HEAD-TO-HEAD (EXACT M1 REPLAY, 2024-2026 OOS, REAL MT5 COSTS) ===")
    srs = []; rows = []
    for nm, wz in configs:
        rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo, wz, cooldown_sec=0)
        srs.append(float(rs.mean() / rs.std(ddof=1)))
        rows.append((nm, rs, sds, ts, dm))
    v_sr = float(np.var(srs, ddof=1))
    summary = {}
    for nm, rs, sds, ts, dm in rows:
        st = port_stats(rs, sds, dm, 756)
        psr = deflated_sharpe_ratio(rs, n_trials=1, var_sr_trials=0.0, periods_per_year=len(rs)/3.0)["dsr_prob"]
        dsr = deflated_sharpe_ratio(rs, n_trials=len(rows), var_sr_trials=v_sr, periods_per_year=len(rs)/3.0)["dsr_prob"]
        yr_s = fmt_yr(ts, rs)
        print(f"  {nm:39s} | n={st['n']:3d} WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] PSR={psr:.3f} DSR={dsr:.3f} | {yr_s}")
        summary[nm] = {"stats": st, "psr": psr, "dsr": dsr, "yearly": yr_s}

    with open(OUT_DIR / "phase4_final_synthesis.json", "w") as f:
        json.dump(summary, f, indent=2)


if __name__ == "__main__":
    main()
