"""Phase 5: Export winning lightweight Adaptive Meta-System (Cand A + RidgeCV Cross+OHLCV+JM >q25/SIZE)
and provide a READ-ONLY live MT5 shadow scorer / daemon (ZERO live orders placed!).
Modes:
  python export_and_shadow_daemon.py --export   # Fits final artifact on 2022-2026 data & saves models/adaptive_meta_v1.pkl
  python export_and_shadow_daemon.py --once     # Runs 1 live shadow scoring pass against MT5 & prints latency
  python export_and_shadow_daemon.py --loop     # Logs shadow decisions every 5 min to outputs/shadow_log.jsonl
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import pickle
import time
import numpy as np
import pandas as pd
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler

from jump_model import StatisticalJumpModel

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"
MODEL_DIR = HERE / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)
MODEL_PATH = MODEL_DIR / "adaptive_meta_v1.pkl"
SHADOW_LOG = OUT_DIR / "shadow_log.jsonl"

OHLCV_C = [
    "h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
    "m15_chop14", "xau_vol_ratio_24h", "xau_sp_atr5", "xau_vr6_48",
    "xau_d_vwap_atr", "xau_d_pdh_atr", "xau_d_ash_atr", "xau_skew_48", "hr_sin", "hr_cos",
]
CROSS_C = [
    "dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
    "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
    "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48",
    "xaueur_ret_48", "curve_slope_48",
]
DIR_SET = {
    "h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_di_diff", "xau_d_vwap_atr",
    "dxy_ret_12", "dxy_ret_48", "xau_dxy_resid_12", "xau_minus_xag_48",
    "us500_ret_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48", "xaueur_ret_48",
}
JM_COLS = ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]
ALL_COLS = CROSS_C + OHLCV_C


def export_model():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    fn = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
    X_all = z["X"]
    ev_ca = np.load(OUT_DIR / "phase2d_canda_events.npz")
    m5i = ev_ca["m5_idx"]; side = ev_ca["side"].astype(np.float64)
    pb = ev_ca["pb"]; r_y = np.clip(ev_ca["r"].astype(np.float64), -1.5, 3.2)

    # Fit Causal Jump Model on full 2022-2026 1h grid
    X_jm = X_all[500::12, [fn.index(k) for k in JM_COLS]].astype(np.float64)
    jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
    jm.fit(X_jm, sort_col=0)
    st_all, pr_all = jm.predict_online(X_all[::12, [fn.index(k) for k in JM_COLS]].astype(np.float64))
    grid_idx = np.arange(0, len(X_all), 12)
    gp = np.clip(np.searchsorted(grid_idx, m5i, side="right") - 1, 0, len(pr_all) - 1)

    M = X_all[m5i][:, [fn.index(k) for k in ALL_COLS]].astype(np.float64).copy()
    for j, k in enumerate(ALL_COLS):
        if k in DIR_SET:
            M[:, j] *= side
    M = np.clip(np.nan_to_num(M, 0.0, 0.0, 0.0), -6.0, 6.0)
    Xm = np.hstack([M, np.eye(2)[pb], pr_all[gp]])

    sc = StandardScaler().fit(Xm)
    mdl = RidgeCV(alphas=[50, 200, 500, 1500, 4000]).fit(sc.transform(Xm), r_y)
    pt = mdl.predict(sc.transform(Xm))
    q25 = float(np.quantile(pt, 0.25))
    q75 = float(np.quantile(pt, 0.75))

    # Build final causal SoftBandit state (gamma=0.94)
    gamma = 0.94; num = {}; den = {}
    order = np.argsort(ev_ca["t_entry"], kind="mergesort")
    for k in order:
        key = (int(st_all[gp[k]]), int(pb[k]))
        num[key] = gamma * num.get(key, 0.0) + float(ev_ca["r"][k])
        den[key] = gamma * den.get(key, 0.0) + 1.0

    # Save last 48 1h grid points for instant causal warmup + full artifact
    art = {
        "version": "adaptive_meta_v1",
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "n_train_events": int(len(r_y)),
        "ridge_alpha": float(mdl.alpha_),
        "cols": ALL_COLS,
        "dir_set": sorted(DIR_SET),
        "jm_cols": JM_COLS,
        "scaler": sc,
        "ridge": mdl,
        "jm": jm,
        "q25": q25,
        "q75": q75,
        "bandit_gamma": gamma,
        "bandit_num": num,
        "bandit_den": den,
        "last_panel_ts": int(z["time_close"][-1]),
        "last_jm_state": int(st_all[-1]),
        "last_jm_probs": [round(float(x), 4) for x in pr_all[-1]],
    }
    with open(MODEL_PATH, "wb") as f:
        pickle.dump(art, f)
    print(f"Exported {MODEL_PATH} ({MODEL_PATH.stat().st_size/1024:.1f} KB) | alpha={mdl.alpha_} | q25={q25:+.4f} | q75={q75:+.4f} | last_jm={st_all[-1]} {art['last_jm_probs']}")
    print("SoftBandit state table (state, pb): mu_shrunk")
    for s_ in range(3):
        for p_, pn in [(0, "VWAP"), (1, "BO12")]:
            mu = num.get((s_, p_), 0.0) / (den.get((s_, p_), 0.0) + 8.0)
            print(f"  S{s_} {pn:4s}: n_eff={den.get((s_,p_),0.0):5.1f} mu={mu:+.4f}R")


def score_once(art, log_to_file=False):
    import MetaTrader5 as mt5
    t0_wall = time.perf_counter()
    if not mt5.initialize():
        raise RuntimeError(f"MT5 init failed: {mt5.last_error()}")
    try:
        tk = mt5.symbol_info_tick("XAUUSD")
        live_spread = round(float(tk.ask - tk.bid), 3) if tk else None
        live_bid = round(float(tk.bid), 2) if tk else None
    finally:
        mt5.shutdown()

    # Fast local inference benchmark on latest panel row (replace with live bar builder when streaming)
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    fn = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
    row_raw = z["X"][-1]
    t_inf0 = time.perf_counter()
    # Jump model online inference (last 24h)
    jm_slice = z["X"][-288::12, [fn.index(k) for k in art["jm_cols"]]].astype(np.float64)
    st_s, pr_s = art["jm"].predict_online(np.nan_to_num(jm_slice, 0.0))
    cur_st = int(st_s[-1]); cur_pr = pr_s[-1]

    decisions = {}
    for pb_i, pb_n in [(0, "VWAP"), (1, "BO12")]:
        for sd_i, sd_n in [(1, "LONG"), (-1, "SHORT")]:
            vec = np.array([float(row_raw[fn.index(k)]) * (sd_i if k in art["dir_set"] else 1.0) for k in art["cols"]], dtype=np.float64)
            vec = np.clip(np.nan_to_num(vec, 0.0, 0.0, 0.0), -6.0, 6.0)
            xm = np.hstack([vec, np.eye(2)[pb_i], cur_pr]).reshape(1, -1)
            pred = float(art["ridge"].predict(art["scaler"].transform(xm))[0])
            size_q25 = 0.0 if pred <= art["q25"] else 1.0
            size_soft = 0.4 if pred <= art["q25"] else (1.4 if pred >= art["q75"] else 1.0)
            decisions[f"{pb_n}_{sd_n}"] = {"pred_r": round(pred, 4), "q25_gate": size_q25, "soft_size": size_soft}
    inf_ms = (time.perf_counter() - t_inf0) * 1000.0
    rec = {
        "ts_utc": datetime.now(timezone.utc).isoformat(),
        "live_bid": live_bid,
        "live_spread": live_spread,
        "panel_last_close_utc": datetime.fromtimestamp(int(z["time_close"][-1]), timezone.utc).isoformat(),
        "jm_state": cur_st,
        "jm_probs": [round(float(x), 3) for x in cur_pr],
        "inference_ms": round(inf_ms, 2),
        "decisions": decisions,
    }
    print(json.dumps(rec, indent=2))
    if log_to_file:
        with open(SHADOW_LOG, "a") as f:
            f.write(json.dumps(rec) + "\n")
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", action="store_true")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--loop", action="store_true")
    args = ap.parse_args()
    if args.export or not MODEL_PATH.exists():
        export_model()
    with open(MODEL_PATH, "rb") as f:
        art = pickle.load(f)
    if args.once:
        score_once(art, log_to_file=True)
    elif args.loop:
        print("Read-only shadow daemon running (Ctrl+C to stop)...")
        while True:
            try:
                score_once(art, log_to_file=True)
            except Exception as e:
                print("shadow warn:", e)
            time.sleep(300)


if __name__ == "__main__":
    main()
