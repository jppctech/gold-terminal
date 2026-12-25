"""Phase 2e: Empirical OTC Tick Microstructure & Order-Flow Discovery + Strict OOS Ablation (2025-05 -> 2026-12).
Tests whether real MT5 bid/ask/time_msc quote-flow features (tick delta, CVD, semivariance imbalance,
bipower jump fraction, VPIN toxicity, Kyle-lambda absorption, tick AC1, 1s skew, intra-bar KER, real spread spikes)
predict M1-Sniper XAUUSD trade outcomes strictly out-of-sample — separately & combined with Cross-Asset!
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.linear_model import LogisticRegression, RidgeCV
from sklearn.preprocessing import StandardScaler

from cpcv_dsr import deflated_sharpe_ratio, pbo_from_is_oos, purged_cpcv_splits
from phase2b_true_metalabeling import compute_uniqueness_weights
from phase2d_exact_metalabeling import port_stats, sim_weighted_portfolio

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"


def _roll_rel(arr, win=288):
    s = pd.Series(arr)
    m = s.rolling(win, min_periods=48).mean()
    return (s / m.replace(0, np.nan)).clip(0, 10).to_numpy(dtype=np.float64)


def _roll_mean(arr, win):
    return pd.Series(arr).rolling(win, min_periods=max(2, win // 2)).mean().to_numpy(dtype=np.float64)


def _roll_z(arr, win=288):
    s = pd.Series(arr)
    m = s.rolling(win, min_periods=48).mean()
    sd = s.rolling(win, min_periods=48).std()
    return ((s - m) / sd.replace(0, np.nan)).clip(-5, 5).to_numpy(dtype=np.float64)


def build_tick_features():
    z5 = np.load(DATA_DIR / "xau_tick_m5.npz", allow_pickle=True)
    cols5 = [str(x) for x in z5["cols"]]
    t5_c = z5["time_close"].astype(np.int64)
    X5 = z5["X"].astype(np.float64)
    d = {k: X5[:, i] for i, k in enumerate(cols5)}

    feats = {}
    # Stationary & density-normalized (immune to Dec-2025 6x tick-rate jump!)
    feats["tk_imbal"] = np.clip(d["tk_imbal"], -1, 1)
    feats["tk_imbal_3"] = _roll_mean(d["tk_imbal"], 3)
    feats["tk_imbal_12"] = _roll_mean(d["tk_imbal"], 12)
    feats["tk_bidask_asym"] = (d["tk_bid_up"] - d["tk_ask_dn"]) / np.maximum(d["tk_bid_up"] + d["tk_ask_dn"], 1.0)
    feats["tk_sv_imbal"] = np.clip(d["tk_sv_imbal"], -1, 1)
    feats["tk_sv_imbal_3"] = _roll_mean(feats["tk_sv_imbal"], 3)
    feats["tk_jump_frac"] = np.clip(d["tk_jump_frac"], 0, 1)
    feats["tk_jump_rel"] = _roll_rel(d["tk_jump_frac"], 288)
    feats["tk_rv_rel"] = _roll_rel(np.sqrt(np.maximum(d["tk_rv_1s"], 0.0)), 288)
    feats["tk_vpin_rel"] = _roll_rel(d["tk_vpin_imb"], 288)
    feats["tk_n_rel"] = _roll_rel(d["tk_n"], 288)
    feats["tk_burst_rel"] = _roll_rel(d["tk_rate_max1s"], 288)
    feats["tk_gap_rel"] = _roll_rel(d["tk_gap_p90_ms"], 288)
    feats["tk_lam_rel"] = _roll_rel(d["tk_lambda"], 288)
    feats["tk_ker"] = np.clip(d["tk_ker"], 0, 1)
    feats["tk_ac1"] = np.clip(d["tk_ac1"], -1, 1)
    feats["tk_skew_1s"] = np.clip(d["tk_skew_1s"], -5, 5)
    feats["tk_sp_rel"] = _roll_rel(d["tk_sp_mean"], 288)
    feats["tk_sp_spike"] = np.clip(d["tk_sp_max"] / np.maximum(d["tk_sp_mean"], 0.01), 1, 20)
    feats["tk_sp_chg_rel"] = d["tk_sp_chg"] / np.maximum(d["tk_sp_mean"], 0.01)

    # Price-vs-CVD divergence (absorption detector!): price move z minus tick-delta z
    ret3 = np.log(np.maximum(d["tk_mid_close"], 1e-6) / np.maximum(np.roll(d["tk_mid_close"], 3), 1e-6))
    ret3[:3] = 0.0
    feats["tk_abs_div3"] = _roll_z(ret3, 288) - _roll_z(feats["tk_imbal_3"], 288)
    feats["tk_abs_div1"] = _roll_z(d["tk_mid_close"] - d["tk_mid_open"], 288) - _roll_z(feats["tk_imbal"], 288)

    df5 = pd.DataFrame(feats)
    names5 = list(df5.columns)
    M5 = np.nan_to_num(df5.to_numpy(dtype=np.float64), nan=0.0, posinf=0.0, neginf=0.0)

    # Audit summary
    print("=== REAL MT5 TICK MICROSTRUCTURE AUDIT ===")
    hr = ((z5["time_open"] % 86400) // 3600).astype(int)
    print(f"M5 tick bars: {len(t5_c):,} | {datetime.fromtimestamp(int(t5_c[0]), timezone.utc)} -> {datetime.fromtimestamp(int(t5_c[-1]), timezone.utc)}")
    print(f"Total ticks: {int(d['tk_n'].sum()):,} | Global spread p50=${np.median(d['tk_sp_mean']):.3f}, p90=${np.percentile(d['tk_sp_mean'],90):.3f}, max=${d['tk_sp_max'].max():.2f}")
    print("Hourly real tick stats (UTC | tk_n p50 | sp_mean p50 | sp_max p95 | jump_frac p50 | vpin p50):")
    for h in range(24):
        m = (hr == h)
        if m.sum() < 50: continue
        print(f"  {h:02d}:00 | n={np.median(d['tk_n'][m]):6.0f} | sp=${np.median(d['tk_sp_mean'][m]):.3f} | spMax95=${np.percentile(d['tk_sp_max'][m],95):.3f} | jmp={np.median(d['tk_jump_frac'][m]):.3f} | vpin={np.median(d['tk_vpin_imb'][m]):.3f}")

    # M1 compact features
    z1 = np.load(DATA_DIR / "xau_tick_m1.npz", allow_pickle=True)
    cols1 = [str(x) for x in z1["cols"]]
    t1_c = z1["time_close"].astype(np.int64)
    X1 = z1["X"].astype(np.float64)
    d1 = {k: X1[:, i] for i, k in enumerate(cols1)}
    rv1 = np.maximum(d1["tk_rv"], 1e-18)
    m1_feats = {
        "m1_tk_imbal": np.clip(d1["tk_imbal"], -1, 1),
        "m1_tk_sv_imbal": np.clip((d1["tk_rs_up"] - d1["tk_rs_dn"]) / rv1, -1, 1),
        "m1_tk_ker": np.clip(d1["tk_ker"], 0, 1),
        "m1_tk_vpin": np.clip(d1["tk_vpin_imb"], 0, 1),
        "m1_tk_sp_spike": np.clip(d1["tk_sp_max"] / np.maximum(d1["tk_sp_mean"], 0.01), 1, 20),
    }
    names1 = list(m1_feats.keys())
    M1 = np.nan_to_num(pd.DataFrame(m1_feats).to_numpy(dtype=np.float64), nan=0.0, posinf=0.0, neginf=0.0)
    return t5_c, M5, names5, t1_c, M1, names1


def main():
    t5_c, M5, n5, t1_c, M1, n1 = build_tick_features()
    dir_tk = {"tk_imbal", "tk_imbal_3", "tk_imbal_12", "tk_bidask_asym", "tk_sv_imbal",
              "tk_sv_imbal_3", "tk_skew_1s", "tk_abs_div3", "tk_abs_div1",
              "m1_tk_imbal", "m1_tk_sv_imbal"}

    zp = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    p_cols = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
    Xp = zp["X"]
    t5_min = int(t5_c[0]) + 3600 * 24  # allow 1d rolling warmup

    for ev_name, fname in [("BROAD M1-SNIPER", "phase2d_broad_events.npz"), ("EXACT CAND-A", "phase2d_canda_events.npz")]:
        ev = np.load(OUT_DIR / fname)
        mask = (ev["t_entry"] >= t5_min)
        if "t_sig" in ev.files:
            t_sig = ev["t_sig"][mask]
        else:
            t_sig = ev["t_entry"][mask] - 60
        t_en = ev["t_entry"][mask]; t_ex = ev["t_exit"][mask]
        r = ev["r"][mask]; side = ev["side"][mask].astype(np.float64)
        pb = ev["pb"][mask]; m5_i = ev["m5_idx"][mask]
        # Strict ZERO-LOOKAHEAD mapping!
        k5 = np.searchsorted(t5_c, t_sig, side="right") - 1
        k1 = np.searchsorted(t1_c, t_en, side="right") - 1
        ok = (k5 >= 0) & (k1 >= 0) & ((t_sig - t5_c[np.maximum(k5, 0)]) <= 600) & ((t_en - t1_c[np.maximum(k1, 0)]) <= 180)
        k5, k1 = k5[ok], k1[ok]
        t_en, t_ex, r, side, pb, m5_i = t_en[ok], t_ex[ok], r[ok], side[ok], pb[ok], m5_i[ok]
        assert np.all(t5_c[k5] <= t_sig[ok]) and np.all(t1_c[k1] <= t_en), "LOOKAHEAD in tick align!"

        X_tk = np.hstack([M5[k5], M1[k1]]).copy()
        tk_names = n5 + n1
        for j, nm in enumerate(tk_names):
            if nm in dir_tk: X_tk[:, j] *= side

        print(f"\n=== {ev_name} TICK ORDER-FLOW IC (n={len(r):,}, WR={(r>0).mean()*100:.1f}%, avgR={r.mean():+.4f}R) ===")
        ics = []
        for j, nm in enumerate(tk_names):
            rho, pval = spearmanr(X_tk[:, j], r)
            if not math.isfinite(rho): continue
            q20 = np.quantile(X_tk[:, j], 0.25); q80 = np.quantile(X_tk[:, j], 0.75)
            lo_r = r[X_tk[:, j] <= q20].mean() if (X_tk[:, j] <= q20).any() else 0.0
            hi_r = r[X_tk[:, j] >= q80].mean() if (X_tk[:, j] >= q80).any() else 0.0
            ics.append((abs(rho), rho, pval, nm, lo_r, hi_r))
        ics.sort(reverse=True)
        for _, rho, pval, nm, lo_r, hi_r in ics[:12]:
            print(f"  {nm:16s} | rho={rho:+.4f} p={pval:.4f} | Q1={lo_r:+.3f}R vs Q4={hi_r:+.3f}R (spread={hi_r-lo_r:+.3f}R)")

        if ev_name == "BROAD M1-SNIPER":
            # Strict Purged CPCV (6 groups, 2 test -> 15 splits, 24h embargo) comparing OHLCV vs Cross vs Tick vs All!
            cross_c = ["dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
                       "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
                       "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48"]
            ohlcv_c = ["h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
                       "m15_chop14", "xau_vol_ratio_24h", "xau_vr6_48", "xau_d_vwap_atr", "xau_skew_48"]
            dir_p = {"h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_di_diff", "xau_d_vwap_atr",
                     "dxy_ret_12", "dxy_ret_48", "xau_dxy_resid_12", "xau_minus_xag_48",
                     "us500_ret_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48"}
            def get_p(cols):
                idx = [p_cols.index(c) for c in cols]
                M = Xp[m5_i][:, idx].astype(np.float64).copy()
                for j, c in enumerate(cols):
                    if c in dir_p: M[:, j] *= side
                return np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6, 6)

            pb_oh = np.eye(5)[pb]
            # Pick compact top-physics tick features (no peeking at IC rank!)
            tk_phys = ["tk_imbal", "tk_imbal_3", "tk_sv_imbal", "tk_jump_frac", "tk_vpin_rel",
                       "tk_lam_rel", "tk_ker", "tk_ac1", "tk_sp_rel", "tk_abs_div3", "m1_tk_imbal", "m1_tk_ker"]
            Xt_phys = X_tk[:, [tk_names.index(k) for k in tk_phys]]
            w_u = compute_uniqueness_weights(t_en, t_ex)
            y_r = np.clip(r, -1.5, 3.2)

            y_w = (r > 0).astype(int)
            splits = list(purged_cpcv_splits(t_en, t_ex, n_groups=6, n_test_groups=2, embargo_sec=86400))
            print("\n=== 15-SPLIT PURGED CPCV (2025-05 -> 2026-12): OHLCV vs CROSS vs TICK vs CROSS+TICK (LogReg P(Win)) ===")
            cfgs = [
                ("OHLCV-10", np.hstack([get_p(ohlcv_c), pb_oh])),
                ("CrossOnly-12", np.hstack([get_p(cross_c), pb_oh])),
                ("TickPhys-12", np.hstack([Xt_phys, pb_oh])),
                ("Cross-12 + TickPhys-12", np.hstack([get_p(cross_c), Xt_phys, pb_oh])),
                ("All (OHLCV+Cross+Tick)", np.hstack([get_p(ohlcv_c + cross_c), Xt_phys, pb_oh])),
            ]
            is_mat = np.zeros((len(splits), len(cfgs)))
            oos_mat = np.zeros((len(splits), len(cfgs)))
            for ci, (lbl, Xm) in enumerate(cfgs):
                oos_r = []
                for si, (tr_i, te_i, _) in enumerate(splits):
                    sc = StandardScaler().fit(Xm[tr_i])
                    mdl = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xm[tr_i]), y_w[tr_i], sample_weight=w_u[tr_i])
                    p_tr = mdl.predict_proba(sc.transform(Xm[tr_i]))[:, 1]
                    p_te = mdl.predict_proba(sc.transform(Xm[te_i]))[:, 1]
                    q = float(np.quantile(p_tr, 0.70))
                    rt_ = r[tr_i][p_tr >= q]; re_ = r[te_i][p_te >= q]
                    is_mat[si, ci] = rt_.mean() / rt_.std(ddof=1) * math.sqrt(252) if (len(rt_) > 10 and rt_.std(ddof=1) > 0) else 0.0
                    oos_mat[si, ci] = re_.mean() / re_.std(ddof=1) * math.sqrt(252) if (len(re_) > 10 and re_.std(ddof=1) > 0) else 0.0
                    oos_r.append(float(re_.mean()) if len(re_) else 0.0)
                print(f"  {lbl:24s} | IS_med={np.median(is_mat[:,ci]):+5.2f} | OOS_med={np.median(oos_mat[:,ci]):+5.2f} | OOS_avgR={np.mean(oos_r):+.4f}R | pos={sum(x>0 for x in oos_mat[:,ci])}/{len(splits)}", flush=True)
            print("  CPCV PBO across 5 feature sets:", pbo_from_is_oos(is_mat, oos_mat))

            # Strict Chronological 2025 train -> 2026 UNTOUCHED OOS!
            t26 = int(datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp())
            tr_c = (t_ex < t26 - 86400); te_c = (t_en >= t26)
            df_te = pd.DataFrame({"t_entry": t_en[te_c], "t_exit": t_ex[te_c], "r": r[te_c], "side": side[te_c].astype(int), "pb": pb[te_c]})
            print(f"\n=== STRICT CHRONOLOGICAL 2026 OOS (Train 2025-05..12 n={tr_c.sum()} -> Test 2026 n={te_c.sum()}) ===")
            rs_b, sd_b, _, _, dm_b, _ = sim_weighted_portfolio(df_te, np.ones(len(df_te)))
            print(f"  RAW 2026 Broad Pool       | {port_stats(rs_b, sd_b, dm_b, 252)}")
            sr_list = []
            res_rows = []
            for lbl, Xm in [
                ("OHLCV-10 q70", np.hstack([get_p(ohlcv_c), pb_oh])),
                ("CrossOnly-12 q70", np.hstack([get_p(cross_c), pb_oh])),
                ("TickPhys-12 q70", np.hstack([Xt_phys, pb_oh])),
                ("Cross+Tick q70", np.hstack([get_p(cross_c), Xt_phys, pb_oh])),
                ("All q70", np.hstack([get_p(ohlcv_c + cross_c), Xt_phys, pb_oh])),
            ]:
                sc = StandardScaler().fit(Xm[tr_c])
                mdl = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xm[tr_c]), y_w[tr_c], sample_weight=w_u[tr_c])
                q = float(np.quantile(mdl.predict_proba(sc.transform(Xm[tr_c]))[:, 1], 0.70))
                pe = mdl.predict_proba(sc.transform(Xm[te_c]))[:, 1]
                rs, sd, _, _, dm, _ = sim_weighted_portfolio(df_te, np.where(pe >= q, 1.0, 0.0))
                sr_o = float(rs.mean() / rs.std(ddof=1)) if (len(rs) > 2 and rs.std(ddof=1) > 0) else 0.0
                sr_list.append(sr_o); res_rows.append((lbl, rs, sd, dm))
            v_sr = float(np.var(sr_list, ddof=1)) if len(sr_list) > 1 else 0.0
            for lbl, rs, sd, dm in res_rows:
                psr = deflated_sharpe_ratio(rs, n_trials=1, var_sr_trials=0.0, periods_per_year=max(10, len(rs)))
                dsr = deflated_sharpe_ratio(rs, n_trials=len(res_rows), var_sr_trials=v_sr, periods_per_year=max(10, len(rs)))
                print(f"  {lbl:24s} | {port_stats(rs, sd, dm, 252)} | PSR={psr['dsr_prob']:.2f} DSR={dsr['dsr_prob']:.2f}")


if __name__ == "__main__":
    main()
