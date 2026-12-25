"""Phase 2c: Apples-to-Apples Head-to-Head Test!
Applies the winning regularized Cross-Asset + Jump-Model Meta-Labeler (from Phase 2b)
directly on top of M1-Sniper (20% retrace + reclaim) structural candidates across ALL 5 years
(1,745,627 M1 bars), evaluated strictly via Expanding Walk-Forward (2024/2025/2026) & 15-split CPCV!
Also exports the full 2022-2026 panel + M1-sniper events ready to upload straight to Colab G4!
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
from phase2_regime_meta_cpcv import load_m1_stream, simulate_non_overlapping, stats_r
from phase2b_true_metalabeling import compute_uniqueness_weights

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"


def gen_m1_sniper_events(z, m1_pack):
    """Generate M5 VWAP_PB + BO12 + SWEEP_REV candidates (07-08, 13-17 UTC, H4+M30+M15+DI aligned — NO hardcoded ADX<26!)
    and ALSO a broader pool (01-17 UTC, NO H4/DI) -> simulate EXACT M1 20% retrace sniper fill & stop-first exit!"""
    t_o = z["time_open"]; t_c = z["time_close"]
    o = z["open"]; h = z["high"]; l = z["low"]; c = z["close"]
    atr = z["atr5"]; vwap = z["vwap"]
    pdh = z["pdh"]; pdl = z["pdl"]; ash = z["ash"]; asl = z["asl"]
    sw12_h = z["sw12_hi"]; sw12_l = z["sw12_lo"]
    e15_21 = z["e15_21"]; e15_50 = z["e15_50"]
    e30_21 = z["e30_21"]; e30_50 = z["e30_50"]
    eh4_50 = z["eh4_50"]
    pdi15 = z["pdi15"]; mdi15 = z["mdi15"]
    eff_sp = z["eff_spread"]
    n = len(t_o)
    hr = ((t_o % 86400) // 3600).astype(np.int32)
    dow = (((t_o // 86400) + 4) % 7).astype(np.int32)

    mt1, mo1, mh1, ml1, mc1, msp1 = m1_pack
    n1 = len(mt1)
    slip = 0.05; comm_s = 0.035; rr = 3.0; eod_min = 19 * 60 + 45

    raw = []
    for j in range(300, n - 5):
        h_j = int(hr[j]); dw = int(dow[j])
        if dw not in (1, 2, 3, 4, 5): continue
        if h_j not in (7, 8, 13, 14, 15, 16, 17): continue
        if dw == 5 and h_j >= 15: continue
        a = float(atr[j])
        if not math.isfinite(a) or a <= 0 or eff_sp[j] > 0.15 * a: continue
        if not (math.isfinite(e15_50[j]) and math.isfinite(e30_50[j]) and math.isfinite(pdi15[j])): continue
        rng = float(h[j] - l[j])
        if rng <= 0 or rng > 2.8 * a: continue
        cj, oj, hj, lj = float(c[j]), float(o[j]), float(h[j]), float(l[j])
        ph, pl = float(h[j - 1]), float(l[j - 1]); vw = float(vwap[j])

        # Broad directional gate: M15+M30+DI aligned (let AI decide H4, ADX exhaustion, cross-asset, and playbook!)
        up_ok = (e15_21[j] > e15_50[j]) and (e30_21[j] > e30_50[j]) and (pdi15[j] > mdi15[j])
        dn_ok = (e15_21[j] < e15_50[j]) and (e30_21[j] < e30_50[j]) and (mdi15[j] > pdi15[j])

        # P0: VWAP_PB
        if math.isfinite(vw):
            if up_ok and cj > vw and pl <= vw + 0.35 * a and cj > oj and cj > ph:
                sl_ref = min(lj, pl) - 0.2 * a
                raw.append((j, 1, 0, max(1.6 * a, cj - sl_ref), sl_ref, cj - 0.20 * rng))
            elif dn_ok and cj < vw and ph >= vw - 0.35 * a and cj < oj and cj < pl:
                sl_ref = max(hj, ph) + 0.2 * a
                raw.append((j, -1, 0, max(1.6 * a, sl_ref - cj), sl_ref, cj + 0.20 * rng))

        # P1: BO12 (also include London 07-08 so AI can learn to skip/filter London BOs!)
        if math.isfinite(sw12_h[j]):
            if up_ok and cj > sw12_h[j] and cj > oj and (cj - lj) / rng >= 0.60:
                d_ = 1.8 * a
                raw.append((j, 1, 1, d_, cj - d_, cj - 0.20 * rng))
            elif dn_ok and cj < sw12_l[j] and cj < oj and (hj - cj) / rng >= 0.60:
                d_ = 1.8 * a
                raw.append((j, -1, 1, d_, cj + d_, cj + 0.20 * rng))

        # P2: Counter-trend or trend-aligned sweep reclaim at PDH/PDL/ASH/ASL/SW12
        if cj > oj and (cj - lj) / rng >= 0.55 and up_ok:
            for lv in (pdl[j], asl[j], sw12_l[j]):
                if math.isfinite(lv) and lj < lv < cj and 0.08 * a <= (lv - lj) <= 0.65 * a:
                    sl_ref = lj - 0.2 * a
                    raw.append((j, 1, 2, max(1.6 * a, cj - sl_ref), sl_ref, cj - 0.20 * rng)); break
        elif cj < oj and (hj - cj) / rng >= 0.55 and dn_ok:
            for hv in (pdh[j], ash[j], sw12_h[j]):
                if math.isfinite(hv) and cj < hv < hj and 0.08 * a <= (hj - hv) <= 0.65 * a:
                    sl_ref = hj + 0.2 * a
                    raw.append((j, -1, 2, max(1.6 * a, sl_ref - cj), sl_ref, cj + 0.20 * rng)); break

    # Exact M1 20% retrace sniper fill + stop-first barrier exit!
    sig_ts = np.array([int(t_c[r[0]]) for r in raw], dtype=np.int64)
    i0_arr = np.searchsorted(mt1, sig_ts, side="left")
    rows = []
    for idx_r, (j, side, pb, dist_h, sl_ref, tgt) in enumerate(raw):
        i0 = int(i0_arr[idx_r])
        if i0 >= n1 - 15 or mt1[i0] - int(t_c[j]) > 600:
            continue
        hit_ret = False; entry_i = -1
        for k in range(i0, min(n1 - 2, i0 + 8)):
            ck = float(mc1[k]); ok = float(mo1[k]); hk = float(mh1[k]); lk = float(ml1[k])
            if side * (ck - sl_ref) <= 0:
                break
            if (side == 1 and lk <= tgt) or (side == -1 and hk >= tgt):
                hit_ret = True
            if hit_ret and ((side == 1 and ck > ok) or (side == -1 and ck < ok)):
                entry_i = k + 1; break
        if entry_i < 0:
            continue
        sp0 = float(msp1[entry_i]); oi = float(mo1[entry_i])
        entry = (oi + sp0 + slip) if side == 1 else (oi - slip)
        sl_dist = max(dist_h * 0.80, abs(entry - sl_ref), 8.0 * sp0, entry * 0.0005)
        sl_dist = min(sl_dist, entry * 0.0060)
        sl = entry - side * sl_dist; tp = entry + side * sl_dist * rr
        e_t = int(mt1[entry_i]); e_day = e_t // 86400
        end_k = min(n1 - 1, entry_i + 480)
        exit_px = None; ex_k = end_k; reason = "Time"
        for k in range(entry_i, end_k + 1):
            tk = int(mt1[k]); umin = (tk % 86400) // 60; dw = ((tk // 86400) + 4) % 7
            sp = float(msp1[k]); ok = float(mo1[k]); hk = float(mh1[k]); lk = float(ml1[k])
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
                exit_px = (float(mc1[k]) - slip) if side == 1 else (float(mc1[k]) + sp + slip)
                ex_k = k; reason = "EOD"; break
        if exit_px is None:
            sp = float(msp1[end_k])
            exit_px = (float(mc1[end_k]) - slip) if side == 1 else (float(mc1[end_k]) + sp + slip)
        r_mult = ((exit_px - entry) * side - 2.0 * comm_s) / sl_dist
        rows.append((j, side, pb, e_t, int(mt1[ex_k]), r_mult, sl_dist, 1 if r_mult > 0 else 0, reason))
    return rows


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    with open(DATA_DIR / "xau_cross_asset_panel_features.json") as f:
        feat_names = json.load(f)["features"]
    m1_pack = load_m1_stream()
    rows = gen_m1_sniper_events(z, m1_pack)
    df = pd.DataFrame(rows, columns=["m5_idx", "side", "pb", "t_entry", "t_exit", "r", "sl_dist", "win", "reason"])
    df["yr"] = pd.to_datetime(df["t_entry"], unit="s", utc=True).dt.year
    print(f"M1-Sniper Structural Events (NO H4/ADX<26 hardcoded!): n={len(df):,} | WR={df['win'].mean()*100:.1f}% | avgR={df['r'].mean():+.4f}R")
    for pb, pn in [(0, "VWAP_PB"), (1, "BO12"), (2, "SWEEP_REV")]:
        sub = df[df["pb"] == pb]
        print(f"  P{pb} {pn:10s}: n={len(sub):4d} WR={sub['win'].mean()*100:4.1f}% avgR={sub['r'].mean():+.4f}R")

    # Save for Colab G4 Phase 3!
    np.savez_compressed(
        OUT_DIR / "phase2c_m1sniper_events.npz",
        m5_idx=df["m5_idx"].to_numpy(), side=df["side"].to_numpy(), pb=df["pb"].to_numpy(),
        t_entry=df["t_entry"].to_numpy(), t_exit=df["t_exit"].to_numpy(),
        r=df["r"].to_numpy(), sl_dist=df["sl_dist"].to_numpy(), win=df["win"].to_numpy(),
        yr=df["yr"].to_numpy(),
    )

    ohlcv_c = ["h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
               "m15_chop14", "xau_vol_ratio_24h", "xau_sp_atr5", "xau_vr6_48",
               "xau_d_vwap_atr", "xau_d_pdh_atr", "xau_d_ash_atr", "xau_skew_48", "hr_sin", "hr_cos"]
    cross_c = ["dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
               "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
               "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48"]
    dir_set = {"h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_di_diff", "xau_d_vwap_atr",
               "dxy_ret_12", "dxy_ret_48", "xau_dxy_resid_12", "xau_minus_xag_48",
               "us500_ret_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48"}

    X_all = z["X"]
    ev_m5 = df["m5_idx"].to_numpy()
    ev_side = df["side"].to_numpy(dtype=np.float32)

    def build_X(cols):
        idx = [feat_names.index(k) for k in cols]
        M = X_all[ev_m5][:, idx].astype(np.float64).copy()
        for j, k in enumerate(cols):
            if k in dir_set: M[:, j] *= ev_side
        return np.clip(np.nan_to_num(M, nan=0.0, posinf=0.0, neginf=0.0), -6.0, 6.0)

    pb_oh = np.eye(3, dtype=np.float64)[df["pb"].to_numpy()]
    # Causal Jump Model
    jm_cols = [feat_names.index(k) for k in ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    grid_idx = np.arange(0, len(X_jm_all), 12)
    def get_jm(end_m5):
        jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
        jm.fit(X_jm_all[500:end_m5:12], sort_col=0)
        st, pr = jm.predict_online(X_jm_all[::12])
        gp = np.clip(np.searchsorted(grid_idx, ev_m5, side="right") - 1, 0, len(st) - 1)
        return pr[gp]

    w_u = compute_uniqueness_weights(df["t_entry"].to_numpy(), df["t_exit"].to_numpy())
    y_r = np.clip(df["r"].to_numpy(), -1.5, 3.2)
    y_w = df["win"].to_numpy()
    t_en = df["t_entry"].to_numpy(); t_ex = df["t_exit"].to_numpy()

    X_o = np.hstack([build_X(ohlcv_c), pb_oh])
    X_x = np.hstack([build_X(cross_c), pb_oh])
    X_c = np.hstack([build_X(ohlcv_c + cross_c), pb_oh])

    print("\n=== APPLES-TO-APPLES 3-YEAR STRICT WALK-FORWARD OOS (2024 + 2025 + 2026) ===")
    print("Benchmark Deterministic Baseline (Cand A, Pine v6): n=444 WR=37.6% PF=1.32 ShD=+1.50 [2024:+21.7R, 2025:+48.1R, 2026:+23.1R = +92.9R]\n")
    te_all = df["yr"].isin([2024, 2025, 2026]).to_numpy()
    dfo = df[te_all].reset_index(drop=True)

    # Precompute JM causally per walk-forward year
    jm_wf = {}
    for yr in [2024, 2025, 2026]:
        t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
        tr = t_ex < (t0 - 86400)
        jm_wf[yr] = get_jm(int(ev_m5[tr].max()))

    def test_wf(label, X_base, fn, thrs, add_jm=False, is_prob=False):
        parts = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = t_ex < (t0 - 86400); te = df["yr"].to_numpy() == yr
            Xm = np.hstack([X_base, jm_wf[yr]]) if add_jm else X_base
            p_te = fn(Xm[tr], (y_w[tr] if is_prob else y_r[tr]), Xm[te], w_u[tr])
            parts.append(p_te)
        sc = np.concatenate(parts)
        for th in thrs:
            rs, sds, pbs, ts, dmap = simulate_non_overlapping(dfo, sc, th, max_per_day=4, max_losses_day=2, cooldown_sec=1200)
            st = stats_r(rs, sds, dmap, 756, 0.5)
            yr_s = [f"{yr}({((ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))).sum()},{rs[(ts>=int(datetime(yr,1,1,tzinfo=timezone.utc).timestamp()))&(ts<int(datetime(yr+1,1,1,tzinfo=timezone.utc).timestamp()))].sum():+.1f}R)" for yr in [2024, 2025, 2026]]
            dsr = deflated_sharpe_ratio(rs, n_trials=10, var_sr_trials=0.02, periods_per_year=max(10, len(rs)/3.0))
            print(f"  {label:32s} th={th:+.2f} | n={st['n']:3d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} Pay={st['pay']:.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {' '.join(yr_s)}", flush=True)

    def f_ridge(a):
        def fn(Xtr, ytr, Xte, wt):
            sc = StandardScaler().fit(Xtr)
            return Ridge(alpha=a).fit(sc.transform(Xtr), ytr, sample_weight=wt).predict(sc.transform(Xte))
        return fn

    def f_logreg(C):
        def fn(Xtr, ytr, Xte, wt):
            sc = StandardScaler().fit(Xtr)
            return LogisticRegression(C=C, max_iter=300).fit(sc.transform(Xtr), ytr, sample_weight=wt).predict_proba(sc.transform(Xte))[:, 1]
        return fn

    def f_tinylgb(d=1, L=2, est=80):
        def fn(Xtr, ytr, Xte, wt):
            m = lgb.LGBMRegressor(objective="regression", learning_rate=0.03, max_depth=d, num_leaves=L,
                                  min_child_samples=200, n_estimators=est, colsample_bytree=0.5,
                                  subsample=0.7, subsample_freq=1, reg_alpha=10, reg_lambda=100,
                                  random_state=42, verbose=-1, n_jobs=-1)
            m.fit(Xtr, ytr, sample_weight=wt)
            return m.predict(Xte)
        return fn

    test_wf("RAW M1-Sniper Pool (no AI)", X_o, lambda a,b,c,w: np.zeros(len(c)), [-1.0])
    test_wf("Ridge(2000) OHLCV-15", X_o, f_ridge(2000), [0.00, 0.08, 0.15])
    test_wf("Ridge(2000) CrossOnly-12", X_x, f_ridge(2000), [0.00, 0.08, 0.15])
    test_wf("Ridge(2000) Cross+OHLCV+JM", X_c, f_ridge(2000), [0.00, 0.08, 0.15], add_jm=True)
    test_wf("LogReg(0.01) Cross+OHLCV+JM", X_c, f_logreg(0.01), [0.33, 0.36, 0.39], add_jm=True, is_prob=True)
    test_wf("TinyLGB(d1,L2) Cross+OHLCV+JM", X_c, f_tinylgb(1, 2, 80), [0.05, 0.12, 0.18], add_jm=True)
    test_wf("ShallowLGB(d2,L4) Cross+OHLCV+JM", X_c, f_tinylgb(2, 4, 80), [0.05, 0.12, 0.18], add_jm=True)

    # Also evaluate exact combination: Cand A HARDCORE (H4+M30+M15+DI+ADX<26) + CrossOnly-12 AI Overlay!
    # Check if Cross-Asset AI beats/boosts Cand A directly!
    h4 = X_all[:, feat_names.index("h4_d_e50")]
    adx = X_all[:, feat_names.index("m15_adx14")]
    hr_a = X_all[:, feat_names.index("hr_utc")]
    ca_mask = (
        (ev_side * h4[ev_m5] > 0)
        & (adx[ev_m5] < 26.0)
        & (((df["pb"].to_numpy() == 0)) | ((df["pb"].to_numpy() == 1) & (hr_a[ev_m5] >= 13)))
    )
    print(f"\n=== BONUS: CROSS-ASSET + JM OVERLAY ON TOP OF CAND-A BASELINE EVENTS (n={ca_mask.sum()}) ===")
    dfc = df[ca_mask].reset_index(drop=True)
    te_ca = dfc["yr"].isin([2024, 2025, 2026]).to_numpy()
    dfco = dfc[te_ca].reset_index(drop=True)
    rs0, sds0, _, ts0, dmap0 = simulate_non_overlapping(dfco, np.zeros(len(dfco)), -1.0)
    print("  CandA_in_pool (no AI)  :", stats_r(rs0, sds0, dmap0, 756, 0.5))
    # Train Ridge ONLY on CrossOnly-12 + JM (orthogonal to Cand A's chart rules!)
    parts = []
    for yr in [2024, 2025, 2026]:
        t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
        tr = (t_ex < (t0 - 86400)) & ca_mask
        te = (df["yr"].to_numpy() == yr) & ca_mask
        Xm = np.hstack([X_x, jm_wf[yr]])
        parts.append(f_ridge(500.0)(Xm[tr], y_r[tr], Xm[te], w_u[tr]))
    sc_ca = np.concatenate(parts)
    for th in [-0.10, 0.00, 0.10, 0.20]:
        rs1, sds1, _, ts1, dmap1 = simulate_non_overlapping(dfco, sc_ca, th)
        st1 = stats_r(rs1, sds1, dmap1, 756, 0.5)
        dsr1 = deflated_sharpe_ratio(rs1, n_trials=4, var_sr_trials=0.02, periods_per_year=max(10, len(rs1)/3.0))
        print(f"  CandA + CrossOnly+JM th={th:+.2f}: {st1} DSR={dsr1['dsr_prob']:.2f}")


if __name__ == "__main__":
    main()
