"""Phase 1c: Build strictly causal 2022-2026 M5 cross-asset feature panel (~100 stationary features)
covering XAUUSD + Metals Complex + Synthetic DXY/FX + US Real Yields (TIP/IEF/TLT/SHY) + Miners/US500.
Every cross-asset series is merged with pd.merge_asof(..., direction='backward') on BAR CLOSE TIME!
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import numpy as np
import pandas as pd

DATA_DIR = Path(__file__).resolve().parent / "data"
PANEL_DIR = DATA_DIR / "panel_m5"
OUT_PATH = DATA_DIR / "xau_cross_asset_panel_m5.parquet"
NPZ_PATH = DATA_DIR / "xau_cross_asset_panel_m5.npz"


def wilder_rma(x: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(x), np.nan, dtype=np.float64)
    if len(x) < length:
        return out
    seed = float(np.nanmean(x[:length]))
    out[length - 1] = seed
    prev = seed
    for i in range(length, len(x)):
        xi = x[i]
        if not math.isfinite(xi):
            out[i] = prev
            continue
        prev = (prev * (length - 1) + xi) / length
        out[i] = prev
    return out


def ema_arr(x: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(x), np.nan, dtype=np.float64)
    if len(x) < length:
        return out
    a = 2.0 / (length + 1.0)
    valid = np.where(np.isfinite(x))[0]
    if len(valid) < length:
        return out
    s = valid[0]
    seed = float(np.mean(x[s : s + length]))
    out[s + length - 1] = seed
    prev = seed
    for i in range(s + length, len(x)):
        xi = x[i]
        if not math.isfinite(xi):
            out[i] = prev
            continue
        prev = a * xi + (1.0 - a) * prev
        out[i] = prev
    return out


def adx_di(h, l, c, length=14):
    n = len(c)
    tr = np.zeros(n); pdm = np.zeros(n); mdm = np.zeros(n)
    tr[0] = h[0] - l[0]
    for i in range(1, n):
        tr[i] = max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
        up = h[i] - h[i - 1]; dn = l[i - 1] - l[i]
        pdm[i] = up if (up > dn and up > 0) else 0.0
        mdm[i] = dn if (dn > up and dn > 0) else 0.0
    atr = wilder_rma(tr, length)
    pdi = np.where(atr > 0, 100.0 * wilder_rma(pdm, length) / atr, np.nan)
    mdi = np.where(atr > 0, 100.0 * wilder_rma(mdm, length) / atr, np.nan)
    denom = pdi + mdi
    dx = np.where(denom > 0, 100.0 * np.abs(pdi - mdi) / denom, 0.0)
    adx = wilder_rma(dx, length)
    return adx, pdi, mdi, atr


def rsi_arr(c, length=14):
    chg = np.diff(c, prepend=c[0])
    up = np.where(chg > 0, chg, 0.0)
    dn = np.where(chg < 0, -chg, 0.0)
    gu = wilder_rma(up, length)
    gd = wilder_rma(dn, length)
    return np.where(gd > 1e-12, 100.0 - 100.0 / (1.0 + gu / gd), np.where(gu > 0, 100.0, 50.0))


def log_ret(x, lag):
    out = np.full(len(x), np.nan, dtype=np.float64)
    out[lag:] = np.log(np.maximum(x[lag:], 1e-9) / np.maximum(x[:-lag], 1e-9))
    return out


def roll_z(x, win):
    s = pd.Series(x)
    m = s.rolling(win, min_periods=max(10, win // 3)).mean()
    sd = s.rolling(win, min_periods=max(10, win // 3)).std()
    return ((s - m) / sd.replace(0, np.nan)).clip(-6, 6).to_numpy()


def load_sym(sym: str) -> pd.DataFrame:
    z = np.load(PANEL_DIR / f"{sym}.npz")
    t_close = z["time_utc"].astype(np.int64) + 300  # strictly BAR CLOSE timestamp!
    return pd.DataFrame({
        "close_time": t_close,
        "close": z["close"].astype(np.float64),
        "high": z["high"].astype(np.float64),
        "low": z["low"].astype(np.float64),
        "open": z["open"].astype(np.float64),
        "vol": np.maximum(1.0, z["tick_volume"].astype(np.float64)),
        "spread": z["spread"].astype(np.float64),
    })


def build_panel():
    xau = load_sym("XAUUSD")
    t_c = xau["close_time"].to_numpy()
    t_o = t_c - 300
    o = xau["open"].to_numpy(); h = xau["high"].to_numpy()
    l = xau["low"].to_numpy(); c = xau["close"].to_numpy()
    v = xau["vol"].to_numpy(); sp = xau["spread"].to_numpy() * 0.01
    n = len(xau)
    print(f"Base XAUUSD M5: n={n:,} | {datetime.fromtimestamp(int(t_o[0]), tz=timezone.utc)} -> {datetime.fromtimestamp(int(t_o[-1]), tz=timezone.utc)}", flush=True)

    # Clean spread floor (from 2024-10..2025-11 clean hourly medians: ~$0.16)
    eff_sp = np.maximum(sp, 0.16)

    # Merge all cross-asset close prices & bar-close age strictly backward!
    cross_syms = [
        "XAGUSD", "XAUEUR", "XPTUSD", "XPDUSD",
        "EURUSD", "USDJPY", "GBPUSD", "USDCHF", "USDCAD", "AUDUSD",
        "TIP", "IEF", "TLT", "SHY", "GDX", "GLD", "SLV", "US500",
    ]
    base_df = pd.DataFrame({"close_time": t_c})
    px = {}
    age_min = {}
    for sym in cross_syms:
        sdf = load_sym(sym)[["close_time", "close"]].rename(columns={"close": sym, "close_time": "close_time"})
        sdf[f"{sym}_ct"] = sdf["close_time"]
        m = pd.merge_asof(base_df, sdf, on="close_time", direction="backward")
        # ZERO-LOOKAHEAD ASSERTION
        valid_mask = m[f"{sym}_ct"].notna().to_numpy()
        assert np.all(m[f"{sym}_ct"].to_numpy()[valid_mask] <= t_c[valid_mask]), f"LOOKAHEAD in {sym}!"
        px[sym] = m[sym].to_numpy(dtype=np.float64)
        age_min[sym] = ((t_c - m[f"{sym}_ct"].to_numpy(dtype=np.float64)) / 60.0)
    print(f"Merged {len(cross_syms)} cross-asset symbols with ZERO-LOOKAHEAD assertions passed!", flush=True)

    feats = {}
    # ── 1. XAUUSD Core Multi-Scale Price/Vol/Structure ──
    _, _, _, atr5 = adx_di(h, l, c, 14)
    atr5_pct = atr5 / np.maximum(c, 1e-6)
    atr288 = ema_arr(atr5, 288)
    feats["xau_atr5_pct"] = atr5_pct
    feats["xau_vol_ratio_24h"] = atr5 / np.maximum(atr288, 1e-6)
    feats["xau_sp_atr5"] = eff_sp / np.maximum(atr5, 1e-6)

    for lag in [1, 3, 6, 12, 24, 48, 96, 288]:
        r = log_ret(c, lag)
        feats[f"xau_ret_{lag}"] = r
        feats[f"xau_ret_atr_{lag}"] = (r * c) / np.maximum(atr5, 1e-6)

    # M5 EMAs & multi-horizon proxies (M15 = 3x, M30 = 6x, H1 = 12x, H4 = 48x on M5!)
    e9 = ema_arr(c, 9); e21 = ema_arr(c, 21); e50 = ema_arr(c, 50)
    e15_21 = ema_arr(c, 63); e15_50 = ema_arr(c, 150)
    e30_21 = ema_arr(c, 126); e30_50 = ema_arr(c, 300)
    eh4_50 = ema_arr(c, 2400)  # true ~H4 EMA50 (50 * 4h = 200h = 2400 M5 bars!)
    feats["m5_d_e21"] = (c - e21) / np.maximum(atr5, 1e-6)
    feats["m5_e9_e21"] = (e9 - e21) / np.maximum(atr5, 1e-6)
    feats["m5_e21_e50"] = (e21 - e50) / np.maximum(atr5, 1e-6)
    feats["m15_e21_e50"] = (e15_21 - e15_50) / np.maximum(atr5, 1e-6)
    feats["m30_e21_e50"] = (e30_21 - e30_50) / np.maximum(atr5, 1e-6)
    feats["h4_d_e50"] = (c - eh4_50) / np.maximum(atr5 * 6.9, 1e-6) # normalized by ~H4 ATR

    # True causal M15 aggregated ADX/+DI/-DI/CHOP/KER from M5 triplets
    adx15 = np.full(n, np.nan); pdi15 = np.full(n, np.nan); mdi15 = np.full(n, np.nan)
    chop15 = np.full(n, np.nan); ker15 = np.full(n, np.nan)
    log10_14 = math.log10(14.0)
    slot15 = t_o // 900
    prev_s15 = -1; bh = bl = bc = np.nan; ph15 = pl15 = pc15 = np.nan
    s_tr, s_pd, s_md, s_dx = [], [], [], []
    catr = cpd = cmd = cadx = cpdi = cmdi = cchop = cker = np.nan
    hh15, ll15, cc15, tr15_buf = [], [], [], []
    for i in range(n):
        sl = int(slot15[i])
        if prev_s15 != -1 and sl != prev_s15:
            if math.isnan(pc15):
                tr = bh - bl; pdm = 0.0; mdm = 0.0
            else:
                tr = max(bh - bl, abs(bh - pc15), abs(bl - pc15))
                up = bh - ph15; dn = pl15 - bl
                pdm = up if (up > dn and up > 0) else 0.0
                mdm = dn if (dn > up and dn > 0) else 0.0
            hh15.append(bh); ll15.append(bl); cc15.append(bc); tr15_buf.append(tr)
            if len(hh15) > 16: hh15.pop(0); ll15.pop(0); cc15.pop(0); tr15_buf.pop(0)
            if math.isnan(catr):
                s_tr.append(tr); s_pd.append(pdm); s_md.append(mdm)
                if len(s_tr) >= 14: catr = sum(s_tr)/14; cpd = sum(s_pd)/14; cmd = sum(s_md)/14
            else:
                catr = (catr*13+tr)/14; cpd = (cpd*13+pdm)/14; cmd = (cmd*13+mdm)/14
            if not math.isnan(catr) and catr > 0:
                cpdi = 100.0*cpd/catr; cmdi = 100.0*cmd/catr
                dx = 100.0*abs(cpdi-cmdi)/(cpdi+cmdi) if (cpdi+cmdi) > 0 else 0.0
                if math.isnan(cadx):
                    s_dx.append(dx)
                    if len(s_dx) >= 14: cadx = sum(s_dx)/14
                else:
                    cadx = (cadx*13+dx)/14
            if len(hh15) >= 14:
                rg = max(hh15[-14:]) - min(ll15[-14:]); st_ = sum(tr15_buf[-14:])
                cchop = 100.0*math.log10(st_/rg)/log10_14 if (rg > 0 and st_ > 0) else 50.0
            if len(cc15) >= 11:
                nt = abs(cc15[-1] - cc15[-11])
                pt_ = sum(abs(cc15[k] - cc15[k-1]) for k in range(len(cc15)-10, len(cc15)))
                cker = nt / pt_ if pt_ > 0 else 0.0
            ph15, pl15, pc15 = bh, bl, bc
        if sl != prev_s15:
            prev_s15 = sl; bh = h[i]; bl = l[i]; bc = c[i]
        else:
            if h[i] > bh: bh = h[i]
            if l[i] < bl: bl = l[i]
            bc = c[i]
        adx15[i] = cadx; pdi15[i] = cpdi; mdi15[i] = cmdi; chop15[i] = cchop; ker15[i] = cker

    feats["m15_adx14"] = adx15
    feats["m15_di_diff"] = pdi15 - mdi15
    feats["m15_chop14"] = chop15
    feats["m15_ker10"] = ker15
    feats["m5_rsi14"] = rsi_arr(c, 14)
    feats["m5_rsi5"] = rsi_arr(c, 5)

    # Candle anatomy & relative vol (ratio to rolling 288-bar median/mean handles Dec-2025 tick jump!)
    rng = np.maximum(h - l, 1e-6)
    feats["m5_rng_atr"] = (h - l) / np.maximum(atr5, 1e-6)
    feats["m5_body_frac"] = (c - o) / rng
    feats["m5_up_wick_frac"] = (h - np.maximum(o, c)) / rng
    feats["m5_lo_wick_frac"] = (np.minimum(o, c) - l) / rng
    feats["m5_close_pos"] = (c - l) / rng
    v_ema = ema_arr(v, 288)
    feats["m5_rvol_24h"] = np.clip(v / np.maximum(v_ema, 1.0), 0, 10)

    # Realized vol, skew, autocorrelation (statistically detects trend vs MR regime!)
    r1 = log_ret(c, 1)
    sr1 = pd.Series(r1)
    feats["xau_rvol_12"] = sr1.rolling(12, min_periods=6).std().to_numpy()
    feats["xau_rvol_48"] = sr1.rolling(48, min_periods=20).std().to_numpy()
    feats["xau_rvol_288"] = sr1.rolling(288, min_periods=100).std().to_numpy()
    feats["xau_vol_of_vol"] = feats["xau_rvol_12"] / np.maximum(feats["xau_rvol_288"], 1e-9)
    feats["xau_skew_48"] = sr1.rolling(48, min_periods=20).skew().clip(-5, 5).to_numpy()
    # Variance ratio VR(q) = var(r_q) / (q * var(r_1)) -> >1 trending, <1 mean-reverting!
    sr6 = pd.Series(log_ret(c, 6))
    sr12 = pd.Series(log_ret(c, 12))
    v1_48 = sr1.rolling(48, min_periods=24).var()
    feats["xau_vr6_48"] = (sr6.rolling(48, min_periods=24).var() / (6.0 * v1_48.replace(0, np.nan))).clip(0.1, 4.0).to_numpy()
    feats["xau_vr12_96"] = (sr12.rolling(96, min_periods=48).var() / (12.0 * sr1.rolling(96, min_periods=48).var().replace(0, np.nan))).clip(0.1, 4.0).to_numpy()
    # Return autocorrelation lag-1 over 48 bars
    feats["xau_ac1_48"] = sr1.rolling(48, min_periods=24).corr(sr1.shift(1)).clip(-1, 1).to_numpy()

    # Daily VWAP, PDH, PDL, ASH, ASL (strictly causal)
    day_e = t_o // 86400
    hr = ((t_o % 86400) // 3600).astype(np.int32)
    mn = ((t_o % 3600) // 60).astype(np.int32)
    dow = ((day_e + 4) % 7).astype(np.int32)  # 0=Sun..6=Sat

    vwap = np.full(n, np.nan); pdh = np.full(n, np.nan); pdl = np.full(n, np.nan)
    ash = np.full(n, np.nan); asl = np.full(n, np.nan)
    cd = -1; pv_ = vv_ = 0.0; dh = -1e18; dl = 1e18; prev_dh = prev_dl = np.nan
    ah = -1e18; al = 1e18; adone = False
    for i in range(n):
        d = int(day_e[i]); h_i = int(hr[i])
        if d != cd:
            if cd != -1 and dh > -1e17: prev_dh, prev_dl = dh, dl
            cd = d; pv_ = vv_ = 0.0; dh = h[i]; dl = l[i]; ah = -1e18; al = 1e18; adone = False
        pdh[i] = prev_dh; pdl[i] = prev_dl
        pv_ += ((h[i] + l[i] + c[i]) / 3.0) * v[i]; vv_ += v[i]
        vwap[i] = pv_ / vv_ if vv_ > 0 else c[i]
        if h_i < 7:
            if h[i] > ah: ah = h[i]
            if l[i] < al: al = l[i]
        elif not adone and ah > -1e17:
            adone = True
        if adone:
            ash[i] = ah; asl[i] = al
        if h[i] > dh: dh = h[i]
        if l[i] < dl: dl = l[i]

    feats["xau_d_vwap_atr"] = (c - vwap) / np.maximum(atr5, 1e-6)
    feats["xau_d_pdh_atr"] = (pdh - c) / np.maximum(atr5, 1e-6)
    feats["xau_d_pdl_atr"] = (c - pdl) / np.maximum(atr5, 1e-6)
    feats["xau_d_ash_atr"] = (ash - c) / np.maximum(atr5, 1e-6)
    feats["xau_d_asl_atr"] = (c - asl) / np.maximum(atr5, 1e-6)
    # 12-bar / 24-bar prior high/low distance (excluding current bar!)
    s_hi = pd.Series(h); s_lo = pd.Series(l)
    sw12_hi = s_hi.shift(1).rolling(12).max().to_numpy()
    sw12_lo = s_lo.shift(1).rolling(12).min().to_numpy()
    feats["xau_brk_sw12_hi"] = (c - sw12_hi) / np.maximum(atr5, 1e-6)
    feats["xau_brk_sw12_lo"] = (sw12_lo - c) / np.maximum(atr5, 1e-6)

    # Clock cyclical features
    ut_frac = (hr + mn / 60.0) / 24.0 * 2.0 * math.pi
    feats["hr_sin"] = np.sin(ut_frac); feats["hr_cos"] = np.cos(ut_frac)
    feats["hr_utc"] = hr.astype(np.float64)
    feats["dow"] = dow.astype(np.float64)

    # ── 2. Precious Metals Complex ──
    xag_r3 = log_ret(px["XAGUSD"], 3); xag_r12 = log_ret(px["XAGUSD"], 12); xag_r48 = log_ret(px["XAGUSD"], 48)
    feats["xag_ret_3"] = xag_r3; feats["xag_ret_12"] = xag_r12; feats["xag_ret_48"] = xag_r48
    feats["xau_minus_xag_12"] = feats["xau_ret_12"] - xag_r12
    feats["xau_minus_xag_48"] = feats["xau_ret_48"] - xag_r48
    gsr = np.log(np.maximum(c, 1e-6) / np.maximum(px["XAGUSD"], 1e-6))
    feats["gsr_z_96"] = roll_z(gsr, 96)
    feats["gsr_z_288"] = roll_z(gsr, 288)
    feats["xaueur_ret_3"] = log_ret(px["XAUEUR"], 3)
    feats["xaueur_ret_12"] = log_ret(px["XAUEUR"], 12)
    feats["xaueur_ret_48"] = log_ret(px["XAUEUR"], 48)
    feats["xau_usd_vs_eur_12"] = feats["xau_ret_12"] - feats["xaueur_ret_12"]  # pure EURUSD bullion component
    feats["xpt_minus_xau_12"] = log_ret(px["XPTUSD"], 12) - feats["xau_ret_12"]
    feats["xpd_minus_xau_12"] = log_ret(px["XPDUSD"], 12) - feats["xau_ret_12"]

    # ── 3. Synthetic ICE DXY Basket + FX Macro ──
    log_dxy = (
        -0.576 * np.log(np.maximum(px["EURUSD"], 1e-6))
        + 0.136 * np.log(np.maximum(px["USDJPY"], 1e-6))
        - 0.119 * np.log(np.maximum(px["GBPUSD"], 1e-6))
        + 0.091 * np.log(np.maximum(px["USDCAD"], 1e-6))
        + 0.036 * np.log(np.maximum(px["USDCHF"], 1e-6))
    )
    dxy_idx = np.exp(log_dxy)
    for lag in [1, 3, 6, 12, 48]:
        feats[f"dxy_ret_{lag}"] = log_ret(dxy_idx, lag)
    feats["dxy_z_96"] = roll_z(log_dxy, 96)
    # Gold-DXY rolling beta & residual (bullion strength NET of dollar moves!)
    sd1 = pd.Series(feats["dxy_ret_1"])
    cov_xd = sr1.rolling(96, min_periods=48).cov(sd1)
    var_d = sd1.rolling(96, min_periods=48).var().replace(0, np.nan)
    beta_xd = (cov_xd / var_d).clip(-6, 2).fillna(-1.0).to_numpy()
    feats["xau_dxy_beta_96"] = beta_xd
    feats["xau_dxy_corr_96"] = sr1.rolling(96, min_periods=48).corr(sd1).to_numpy()
    feats["xau_dxy_resid_12"] = feats["xau_ret_12"] - beta_xd * feats["dxy_ret_12"]
    feats["usdjpy_ret_12"] = log_ret(px["USDJPY"], 12)
    feats["usdjpy_ret_48"] = log_ret(px["USDJPY"], 48)
    feats["audusd_ret_12"] = log_ret(px["AUDUSD"], 12)
    feats["audusd_ret_48"] = log_ret(px["AUDUSD"], 48)

    # ── 4. US Real Yields & Rates Proxies (TIP, IEF, TLT, SHY) ──
    for sym in ["TIP", "IEF", "TLT", "SHY"]:
        for lag in [3, 12, 48]:
            feats[f"{sym.lower()}_ret_{lag}"] = log_ret(px[sym], lag)
    feats["breakeven_12"] = feats["tip_ret_12"] - feats["ief_ret_12"]
    feats["curve_slope_48"] = feats["tlt_ret_48"] - feats["shy_ret_48"]
    feats["tip_live"] = (age_min["TIP"] <= 15.0).astype(np.float64)
    feats["tip_age_hr"] = np.clip(age_min["TIP"] / 60.0, 0, 72)

    # ── 5. Gold Miners & Equity Risk Regime ──
    feats["us500_ret_3"] = log_ret(px["US500"], 3)
    feats["us500_ret_12"] = log_ret(px["US500"], 12)
    feats["us500_ret_48"] = log_ret(px["US500"], 48)
    feats["us500_rvol_48"] = pd.Series(log_ret(px["US500"], 1)).rolling(48, min_periods=20).std().to_numpy()
    feats["xau_us500_corr_48"] = sr1.rolling(48, min_periods=24).corr(pd.Series(log_ret(px["US500"], 1))).to_numpy()
    feats["gdx_minus_gld_12"] = log_ret(px["GDX"], 12) - log_ret(px["GLD"], 12)
    feats["gdx_minus_gld_48"] = log_ret(px["GDX"], 48) - log_ret(px["GLD"], 48)
    feats["slv_minus_gld_12"] = log_ret(px["SLV"], 12) - log_ret(px["GLD"], 12)
    feats["gdx_live"] = (age_min["GDX"] <= 15.0).astype(np.float64)

    # Pack feature matrix
    feat_names = sorted(feats.keys())
    X = np.column_stack([feats[k] for k in feat_names]).astype(np.float32)

    # Save compact .npz (zero extra deps like pyarrow needed!)
    np.savez_compressed(
        NPZ_PATH,
        time_open=t_o,
        time_close=t_c,
        open=o, high=h, low=l, close=c,
        vol=v, eff_spread=eff_sp,
        atr5=atr5, vwap=vwap,
        pdh=pdh, pdl=pdl, ash=ash, asl=asl,
        sw12_hi=sw12_hi, sw12_lo=sw12_lo,
        adx15=adx15, pdi15=pdi15, mdi15=mdi15, chop15=chop15, ker15=ker15,
        e15_21=e15_21, e15_50=e15_50, e30_21=e30_21, e30_50=e30_50, eh4_50=eh4_50,
        X=X,
    )
    with open(DATA_DIR / "xau_cross_asset_panel_features.json", "w") as f:
        json.dump({"n_rows": int(n), "n_features": len(feat_names), "features": feat_names}, f, indent=2)
    print(f"Saved {NPZ_PATH}: {n:,} rows x {len(feat_names)} strictly-causal features ({NPZ_PATH.stat().st_size/1e6:.1f} MB)", flush=True)


if __name__ == "__main__":
    build_panel()
