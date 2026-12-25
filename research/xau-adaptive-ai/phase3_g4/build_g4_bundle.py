"""Build compact, strictly zero-lookahead Colab G4 dataset bundle (g4_dataset.npz, ~25-40 MB)!
Packs:
  - 10,481 exact M1-sniper events (2022-2026) + 708 exact Cand-A events
  - 107 causal cross-asset/OHLCV features at event close (strictly m5_close_time <= t_sig)
  - Rolling 48-bar (4-hour) multi-asset sequence tensor (N, 48, 24) float16 for TCN/Transformer
  - Forward 96-bar (8-hour) signed M5 excursion paths (high_R, low_R, close_R) + cost_R for GPU RL Exit & Quantile Barriers!
  - Tick microstructure features aligned strictly backward for 2025-05..2026-12 events
  - Exact M5 feature table names & Causal Jump Model input series (1h grid)
"""
from datetime import datetime, timezone
import json
from pathlib import Path
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
AI_DIR = HERE.parent
DATA_DIR = AI_DIR / "data"
OUT_DIR = AI_DIR / "outputs"
BUNDLE_DIR = HERE / "bundle"
BUNDLE_DIR.mkdir(parents=True, exist_ok=True)

SEQ_FEATS = [
    "xau_ret_1", "xau_ret_3", "xau_ret_atr_1", "xau_vol_ratio_24h", "xau_vr6_48",
    "m5_body_frac", "m5_rng_atr", "m5_rvol_24h", "m5_rsi14",
    "m15_e21_e50", "m15_adx14", "m15_di_diff", "m15_chop14",
    "xau_d_vwap_atr", "h4_d_e50",
    "dxy_ret_3", "dxy_ret_12", "xau_dxy_corr_96", "xau_dxy_resid_12",
    "xau_minus_xag_12", "gsr_z_96", "us500_ret_12", "breakeven_12", "gdx_minus_gld_12",
]
DIR_FEATS = {
    "xau_ret_1", "xau_ret_3", "xau_ret_atr_1", "m5_body_frac", "m15_e21_e50", "m15_di_diff",
    "xau_d_vwap_atr", "h4_d_e50", "dxy_ret_3", "dxy_ret_12", "xau_dxy_resid_12",
    "xau_minus_xag_12", "us500_ret_12", "breakeven_12", "gdx_minus_gld_12",
    "m30_e21_e50", "m5_e9_e21", "m5_e21_e50", "m5_d_e21",
    "dxy_ret_1", "dxy_ret_6", "dxy_ret_48", "us500_ret_3", "us500_ret_48",
    "tip_ret_3", "tip_ret_12", "tip_ret_48", "ief_ret_3", "ief_ret_12", "ief_ret_48",
    "tlt_ret_3", "tlt_ret_12", "tlt_ret_48", "shy_ret_3", "shy_ret_12", "shy_ret_48",
    "xaueur_ret_3", "xaueur_ret_12", "xaueur_ret_48", "xag_ret_3", "xag_ret_12", "xag_ret_48",
    "xau_minus_xag_48", "gdx_minus_gld_48", "slv_minus_gld_12", "xpt_minus_xau_12", "xpd_minus_xau_12",
    "audusd_ret_12", "audusd_ret_48", "usdjpy_ret_12", "usdjpy_ret_48", "xau_usd_vs_eur_12",
    "xau_ret_6", "xau_ret_12", "xau_ret_24", "xau_ret_48", "xau_ret_96", "xau_ret_288",
    "xau_ret_atr_3", "xau_ret_atr_6", "xau_ret_atr_12", "xau_ret_atr_24", "xau_ret_atr_48", "xau_ret_atr_96", "xau_ret_atr_288",
}


def build_bundle():
    zp = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    feat_names = json.load(open(DATA_DIR / "xau_cross_asset_panel_features.json"))["features"]
    X_all = zp["X"].astype(np.float32)
    t_m5o = zp["time_open"].astype(np.int64)
    t_m5c = zp["time_close"].astype(np.int64)
    m5_h = zp["high"].astype(np.float64)
    m5_l = zp["low"].astype(np.float64)
    m5_c = zp["close"].astype(np.float64)
    m5_atr = zp["atr5"].astype(np.float64)
    n_m5 = len(t_m5c)

    ev = np.load(OUT_DIR / "phase2d_broad_events.npz")
    m5_i = ev["m5_idx"].astype(np.int64)
    side = ev["side"].astype(np.float32)
    pb = ev["pb"].astype(np.int32)
    t_sig = ev["t_sig"].astype(np.int64)
    t_en = ev["t_entry"].astype(np.int64)
    t_ex = ev["t_exit"].astype(np.int64)
    r_v = ev["r"].astype(np.float32)
    sl_d = ev["sl_dist"].astype(np.float64)
    win = ev["win"].astype(np.int8)
    yr = ev["yr"].astype(np.int32)
    n_ev = len(r_v)

    assert np.all(t_m5c[m5_i] <= t_sig), "LOOKAHEAD in event->M5 mapping!"

    # 1) Full 107 features at event close (raw + sign flag list stored for clean directional alignment)
    X_evt = np.nan_to_num(X_all[m5_i], nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)

    # 2) Rolling 48-bar sequence tensor (N, 48, 24) strictly causal ending at m5_i!
    L = 48
    s_idx = [feat_names.index(k) for k in SEQ_FEATS]
    X_sub = np.nan_to_num(X_all[:, s_idx], nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
    # Clip extreme tails before float16
    X_sub = np.clip(X_sub, -10.0, 10.0)
    dir_mask = np.array([1.0 if k in DIR_FEATS else 0.0 for k in SEQ_FEATS], dtype=np.float32)
    SEQ = np.zeros((n_ev, L, len(SEQ_FEATS)), dtype=np.float16)
    for k in range(n_ev):
        j = int(m5_i[k])
        j0 = j - L + 1
        if j0 >= 0:
            blk = X_sub[j0 : j + 1].copy()
        else:
            blk = np.zeros((L, len(SEQ_FEATS)), dtype=np.float32)
            blk[-j - 1 :] = X_sub[: j + 1]
        # Direction-align so TCN/Transformer learns symmetric Long/Short physics!
        blk = np.where(dir_mask[None, :] > 0.5, blk * side[k], blk)
        SEQ[k] = blk.astype(np.float16)

    # 3) Forward 96-bar (8h) M5 path after entry bar in signed R units (for RL exit & MAE/MFE quantile barriers!)
    H = 96
    e_m5 = np.searchsorted(t_m5o, t_en, side="right") - 1
    e_m5 = np.clip(e_m5, 0, n_m5 - 1)
    # Entry price approximation: close of signal M5 bar adjusted by side? Better: use real entry proxy
    # Since M5[e_m5] contains entry minute, start path at e_m5 + 1 strictly AFTER entry bar (or keep exact bar 0 = entry bar!)
    # Record close/high/low relative to close[m5_i] (wait: subtract 0.20*rng retrace proxy = ~0.0R start -> shift by side*cost!)
    PATH = np.zeros((n_ev, H, 3), dtype=np.float16)  # (fav_R, adv_R, close_R)
    eod_mask = np.zeros((n_ev, H), dtype=np.bool_)
    mae_2h = np.zeros(n_ev, dtype=np.float32)
    mfe_2h = np.zeros(n_ev, dtype=np.float32)
    mae_4h = np.zeros(n_ev, dtype=np.float32)
    mfe_4h = np.zeros(n_ev, dtype=np.float32)
    cost_r = (0.33 / np.maximum(sl_d, 0.5)).astype(np.float32)  # real MT5 ~$0.33/oz RT cost in R units!

    for k in range(n_ev):
        i0 = int(e_m5[k]) + 1
        ref_px = m5_c[int(m5_i[k])]
        sd_ = float(side[k]); sld_ = max(float(sl_d[k]), 0.5)
        e_day = int(t_en[k]) // 86400
        hi_r_best = 0.0; lo_r_best = 0.0
        for step in range(H):
            idx = i0 + step
            if idx >= n_m5:
                PATH[k, step:] = PATH[k, max(0, step - 1)]
                eod_mask[k, step:] = True
                break
            tk = int(t_m5o[idx])
            umin = (tk % 86400) // 60
            dw = ((tk // 86400) + 4) % 7
            if sd_ > 0:
                fav = (m5_h[idx] - ref_px) / sld_
                adv = (m5_l[idx] - ref_px) / sld_
                cls = (m5_c[idx] - ref_px) / sld_
            else:
                fav = (ref_px - m5_l[idx]) / sld_
                adv = (ref_px - m5_h[idx]) / sld_
                cls = (ref_px - m5_c[idx]) / sld_
            PATH[k, step, 0] = np.clip(fav, -8.0, 12.0)
            PATH[k, step, 1] = np.clip(adv, -8.0, 12.0)
            PATH[k, step, 2] = np.clip(cls, -8.0, 12.0)
            if umin >= 19 * 60 + 45 or (dw == 5 and umin >= 19 * 60 + 15) or (tk // 86400 != e_day):
                eod_mask[k, step] = True
            if step < 24:
                mfe_2h[k] = max(mfe_2h[k], fav); mae_2h[k] = min(mae_2h[k], adv)
            if step < 48:
                mfe_4h[k] = max(mfe_4h[k], fav); mae_4h[k] = min(mae_4h[k], adv)

    # 4) Causal Jump Model 1h grid
    jm_cols = ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]
    X_jm_grid = np.nan_to_num(X_all[::12, [feat_names.index(k) for k in jm_cols]], 0.0, 0.0, 0.0).astype(np.float32)
    t_jm_grid = t_m5c[::12].astype(np.int64)
    grid_m5_idx = np.arange(0, n_m5, 12, dtype=np.int64)

    # 5) Tick microstructure features aligned strictly backward (2025-05..2026-12; NaN before!)
    z5 = np.load(DATA_DIR / "xau_tick_m5.npz", allow_pickle=True)
    tk_cols = [str(x) for x in z5["cols"]]
    tk_t5c = z5["time_close"].astype(np.int64)
    tk_X = z5["X"].astype(np.float32)
    k5 = np.searchsorted(tk_t5c, t_sig, side="right") - 1
    tk_valid = (k5 >= 0) & (t_sig >= tk_t5c[0] + 86400) & ((t_sig - tk_t5c[np.maximum(k5, 0)]) <= 600)
    TK_evt = np.full((n_ev, len(tk_cols)), np.nan, dtype=np.float32)
    TK_evt[tk_valid] = tk_X[k5[tk_valid]]

    # 6) Exact Cand-A event indices & features
    ca = np.load(OUT_DIR / "phase2d_canda_events.npz")
    ca_m5 = ca["m5_idx"].astype(np.int64)
    ca_X = np.nan_to_num(X_all[ca_m5], 0.0, 0.0, 0.0).astype(np.float32)

    out_path = BUNDLE_DIR / "g4_dataset.npz"
    np.savez_compressed(
        out_path,
        # Broad events
        m5_idx=m5_i, side=side, pb=pb, t_sig=t_sig, t_entry=t_en, t_exit=t_ex,
        r=r_v, sl_dist=sl_d.astype(np.float32), win=win, yr=yr,
        atr5_evt=m5_atr[m5_i].astype(np.float32), cost_r=cost_r,
        X_evt=X_evt, feat_names=np.array(feat_names),
        dir_mask_all=np.array([1 if k in DIR_FEATS else 0 for k in feat_names], dtype=np.int8),
        # Rolling sequences & paths
        SEQ=SEQ, seq_feats=np.array(SEQ_FEATS),
        PATH=PATH, eod_mask=eod_mask,
        mae_2h=mae_2h, mfe_2h=mfe_2h, mae_4h=mae_4h, mfe_4h=mfe_4h,
        # Jump model 1h grid
        X_jm_grid=X_jm_grid, t_jm_grid=t_jm_grid, grid_m5_idx=grid_m5_idx,
        # Tick features
        TK_evt=TK_evt, tk_cols=np.array(tk_cols), tk_valid=tk_valid,
        # Exact Cand-A
        ca_m5=ca_m5, ca_side=ca["side"].astype(np.float32), ca_pb=ca["pb"].astype(np.int32),
        ca_t_entry=ca["t_entry"].astype(np.int64), ca_t_exit=ca["t_exit"].astype(np.int64),
        ca_r=ca["r"].astype(np.float32), ca_win=ca["win"].astype(np.int8), ca_yr=ca["yr"].astype(np.int32),
        ca_X=ca_X,
    )
    mb = out_path.stat().st_size / (1024 * 1024)
    print(f"Built {out_path} ({mb:.2f} MB) | n_ev={n_ev:,} | SEQ={SEQ.shape} | PATH={PATH.shape} | ca={len(ca_m5):,} | tk_valid={int(tk_valid.sum()):,}")


if __name__ == "__main__":
    build_bundle()
