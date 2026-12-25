"""Phase 2: Empirical Microstructure Discovery on MT5 XAUUSD (Zero Assumptions)."""
from datetime import datetime, timezone
import json
from pathlib import Path
import numpy as np

DATA_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR = Path(__file__).resolve().parent / "outputs"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def wilder_rma(x: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(x), np.nan, dtype=np.float64)
    if len(x) < length:
        return out
    seed = np.mean(x[:length])
    out[length - 1] = seed
    prev = seed
    alpha = 1.0 / length
    for i in range(length, len(x)):
        prev = prev + alpha * (x[i] - prev)
        out[i] = prev
    return out


def compute_atr(h: np.ndarray, l: np.ndarray, c: np.ndarray, length: int = 14) -> np.ndarray:
    tr = np.empty(len(c), dtype=np.float64)
    tr[0] = h[0] - l[0]
    pc = c[:-1]
    tr[1:] = np.maximum(h[1:] - l[1:], np.maximum(np.abs(h[1:] - pc), np.abs(l[1:] - pc)))
    return wilder_rma(tr, length)


def ema(x: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(x), np.nan, dtype=np.float64)
    if len(x) < length:
        return out
    seed = np.mean(x[:length])
    out[length - 1] = seed
    prev = seed
    alpha = 2.0 / (length + 1.0)
    for i in range(length, len(x)):
        prev = alpha * x[i] + (1.0 - alpha) * prev
        out[i] = prev
    return out


def compute_adx_di(h: np.ndarray, l: np.ndarray, c: np.ndarray, length: int = 14):
    n = len(c)
    tr = np.zeros(n)
    pdm = np.zeros(n)
    mdm = np.zeros(n)
    tr[0] = h[0] - l[0]
    for i in range(1, n):
        up = h[i] - h[i - 1]
        dn = l[i - 1] - l[i]
        pdm[i] = up if (up > dn and up > 0) else 0.0
        mdm[i] = dn if (dn > up and dn > 0) else 0.0
        tr[i] = max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
    atr = wilder_rma(tr, length)
    pdi = np.where(atr > 0, 100.0 * wilder_rma(pdm, length) / atr, np.nan)
    mdi = np.where(atr > 0, 100.0 * wilder_rma(mdm, length) / atr, np.nan)
    denom = pdi + mdi
    dx = np.where(denom > 0, 100.0 * np.abs(pdi - mdi) / denom, np.nan)
    adx = np.full(n, np.nan)
    valid = np.where(np.isfinite(dx))[0]
    if len(valid) >= length:
        s = valid[0]
        adx[s + length - 1] = np.mean(dx[s : s + length])
        prev = adx[s + length - 1]
        for i in range(s + length, n):
            prev = (prev * (length - 1) + dx[i]) / length
            adx[i] = prev
    return adx, pdi, mdi, atr


def main():
    m1 = np.load(DATA_DIR / "M1.npz")
    m5 = np.load(DATA_DIR / "M5.npz")
    m15 = np.load(DATA_DIR / "M15.npz")

    t1 = m1["time_utc_eu"]
    t1_st = m1["time_studio"]
    h1, l1, c1, o1 = m1["high"], m1["low"], m1["close"], m1["open"]
    v1 = m1["tick_volume"].astype(np.float64)
    sp1 = m1["spread"].astype(np.float64) * 0.01  # USD

    # Clean spread period mask: exclude 2025-12-01 through 2026-07-31 (MetaQuotes 4pt/0pt artifact)
    t_bad_start = int(datetime(2025, 12, 1, tzinfo=timezone.utc).timestamp())
    t_bad_end = int(datetime(2026, 8, 1, tzinfo=timezone.utc).timestamp())
    clean_sp_mask = ((t1 < t_bad_start) | (t1 >= t_bad_end)) & (sp1 > 0)

    atr1 = compute_atr(h1, l1, c1, 14)
    atr5 = compute_atr(m5["high"], m5["low"], m5["close"], 14)
    atr15 = compute_atr(m15["high"], m15["low"], m15["close"], 14)

    # Align closed M5/M15 ATR to M1 for exact ratio comparison
    t5 = m5["time_utc_eu"]
    t15 = m15["time_utc_eu"]
    idx5 = np.searchsorted(t5 + 300, t1, side="right") - 1
    idx15 = np.searchsorted(t15 + 900, t1, side="right") - 1
    valid = (idx5 >= 14) & (idx15 >= 14) & np.isfinite(atr1)

    hours_utc = ((t1 % 86400) // 3600).astype(np.int32)
    hours_st = ((t1_st % 86400) // 3600).astype(np.int32)

    m5_atr_on_m1 = np.where(idx5 >= 0, atr5[np.maximum(idx5, 0)], np.nan)
    m15_atr_on_m1 = np.where(idx15 >= 0, atr15[np.maximum(idx15, 0)], np.nan)

    # Compute overall 24h medians
    med_m5_all = float(np.nanmedian(m5_atr_on_m1[valid]))
    med_m1_all = float(np.nanmedian(atr1[valid]))

    # Compute pre-Dec2025 vs post-Dec2025 median volume ratio check
    pre_v = t1 < t_bad_start
    post_v = t1 >= t_bad_start

    print("=== 1. HOUR-BY-HOUR MICROSTRUCTURE TABLE (TRUE UTC via Europe/Athens EET/EEST) ===")
    print(f"Dataset: {len(t1):,} M1 bars | 24h Median M1 ATR=${med_m1_all:.2f} | 24h Median M5 ATR=${med_m5_all:.2f}")
    print(f"Clean spread rows: {clean_sp_mask.sum():,} ({clean_sp_mask.mean()*100:.1f}%) [excludes 2025-12..2026-07 0/4pt artifact]")
    print()
    hdr = f"{'UTC':>3} | {'nBars':>6} | {'M1_ATR':>6} | {'M5_ATR':>6} | {'M15_ATR':>7} | {'RelM5':>5} | {'SpP50':>5} | {'SpP90':>5} | {'Sp/M5%':>6} | {'Sp/M1%':>6} | {'VolPre':>6} | {'Vol26':>6} | Class"
    print(hdr)
    print("-" * len(hdr))
    hourly_rows = []
    for hr in range(24):
        m = valid & (hours_utc == hr)
        mc = m & clean_sp_mask
        if m.sum() < 100:
            print(f"{hr:02d}  | {m.sum():6d} |   --   |   --   |   --    |  --   |  --   |  --   |   --   |   --   |   --   |   --   | CLOSED")
            continue
        m1_med = float(np.nanmedian(atr1[m]))
        m5_med = float(np.nanmedian(m5_atr_on_m1[m]))
        m15_med = float(np.nanmedian(m15_atr_on_m1[m]))
        rel5 = m5_med / med_m5_all
        sp50 = float(np.median(sp1[mc])) if mc.sum() else np.nan
        sp90 = float(np.percentile(sp1[mc], 90)) if mc.sum() else np.nan
        sp_m5_pct = (sp50 / m5_med * 100.0) if np.isfinite(sp50) and m5_med > 0 else np.nan
        sp_m1_pct = (sp50 / m1_med * 100.0) if np.isfinite(sp50) and m1_med > 0 else np.nan
        vp = float(np.median(v1[m & pre_v])) if (m & pre_v).sum() else 0.0
        v26 = float(np.median(v1[m & post_v])) if (m & post_v).sum() else 0.0
        if hr in (21, 22, 23):
            cls = "ROLLOVER/DEAD"
        elif rel5 >= 1.25 and sp_m5_pct <= 4.5:
            cls = "TIER-1 PRIME"
        elif rel5 >= 0.98 and sp_m5_pct <= 5.5:
            cls = "TIER-2 ACTIVE"
        else:
            cls = "LOW-EFF/SKIP"
        print(f"{hr:02d}  | {m.sum():6d} | ${m1_med:5.2f} | ${m5_med:5.2f} | ${m15_med:6.2f} | {rel5:4.2f}x | ${sp50:4.2f} | ${sp90:4.2f} | {sp_m5_pct:5.2f}% | {sp_m1_pct:5.2f}% | {vp:6.0f} | {v26:6.0f} | {cls}")
        hourly_rows.append({
            "hour_utc": hr, "bars": int(m.sum()), "m1_atr_med": round(m1_med, 3),
            "m5_atr_med": round(m5_med, 3), "m15_atr_med": round(m15_med, 3),
            "rel_m5": round(rel5, 3), "sp_p50": round(sp50, 3), "sp_p90": round(sp90, 3),
            "sp_m5_pct": round(sp_m5_pct, 2), "sp_m1_pct": round(sp_m1_pct, 2),
            "vol_pre": round(vp, 1), "vol_26": round(v26, 1), "class": cls,
        })

    # Same quick check for Studio-clock (MT5 broker - 120 min)
    print("\n=== 1b. STUDIO CLOCK CHECK (offset=7200, matches data-mt5-utc120-local/market.sqlite) ===")
    for hr in range(24):
        m = valid & (hours_st == hr)
        if m.sum() < 100:
            continue
        m5_med = float(np.nanmedian(m5_atr_on_m1[m]))
        mc = m & clean_sp_mask
        sp50 = float(np.median(sp1[mc])) if mc.sum() else np.nan
        rel5 = m5_med / med_m5_all
        print(f"  ST_{hr:02d}: n={m.sum():6d} M5_ATR=${m5_med:5.2f} ({rel5:.2f}x) SpP50=${sp50:.2f} Sp/M5={sp50/m5_med*100:.2f}%")

    # Also print regime growth by quarter (price level & ATR drift)
    print("\n=== 1c. VOLATILITY DRIFT BY QUARTER (WHY ATR-NORMALIZED STOPS ARE MANDATORY) ===")
    q_labels = []
    for t in t1:
        d = datetime.fromtimestamp(int(t), tz=timezone.utc)
        q_labels.append(f"{d.year}-Q{(d.month - 1)//3 + 1}")
    q_arr = np.array(q_labels)
    for q in sorted(set(q_labels)):
        m = valid & (q_arr == q)
        if m.sum() < 1000:
            continue
        px = float(np.median(c1[m]))
        m5a = float(np.nanmedian(m5_atr_on_m1[m]))
        m5_pct = m5a / px * 100.0
        mc = m & clean_sp_mask
        sp50 = float(np.median(sp1[mc])) if mc.sum() else np.nan
        print(f"  {q}: px_med=${px:7.2f} | M5_ATR=${m5a:5.2f} ({m5_pct:.3f}% px) | M1_ATR=${np.nanmedian(atr1[m]):5.2f} | CleanSp=${sp50:.2f}")

    # =========================================================================
    # 2. M5 LIQUIDITY SWEEP STATISTICS (ONLY ON FIRST 80% = TRAIN+VAL?
    #    Let's do microstructure stats on full 2024-10..2026-12 descriptive, AND
    #    strictly avoid peeking at final 20% OOS when selecting rules in Phase 4!)
    # =========================================================================
    # Actually, to be 100% purist against ANY leakage into Phase 4 rule selection,
    # run Sweep & Retrace discovery strictly on the FIRST 80% (Train+Val)!
    cut80_t = t1[int(len(t1) * 0.80)]
    cut80_dt = datetime.fromtimestamp(int(cut80_t), tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    print(f"\n=== 2. SWEEP & RETRACE STATS (DISCOVERY ONLY: FIRST 80%, up to {cut80_dt}) ===")

    # Work on M5 bars up to cut80_t
    m5_keep = t5 + 300 <= cut80_t
    mt5 = t5[m5_keep]
    mo5 = m5["open"][m5_keep]
    mh5 = m5["high"][m5_keep]
    ml5 = m5["low"][m5_keep]
    mc5 = m5["close"][m5_keep]
    matr5 = atr5[m5_keep]
    mhr5 = ((mt5 % 86400) // 3600).astype(np.int32)
    mday5 = (mt5 // 86400).astype(np.int32)

    # M15 trend bias aligned to closed M5
    m15_o = m15["open"]; m15_h = m15["high"]; m15_l = m15["low"]; m15_c = m15["close"]
    e21_15 = ema(m15_c, 21)
    e50_15 = ema(m15_c, 50)
    adx15, pdi15, mdi15, _ = compute_adx_di(m15_h, m15_l, m15_c, 14)
    i15_on_5 = np.searchsorted(t15 + 900, mt5 + 300, side="right") - 1
    bias15_on_5 = np.zeros(len(mt5), dtype=np.int8)
    for j in range(len(mt5)):
        k = i15_on_5[j]
        if k >= 60 and np.isfinite(adx15[k]):
            if e21_15[k] > e50_15[k] and pdi15[k] > mdi15[k] and adx15[k] >= 18:
                bias15_on_5[j] = 1
            elif e21_15[k] < e50_15[k] and mdi15[k] > pdi15[k] and adx15[k] >= 18:
                bias15_on_5[j] = -1

    # Track PDH, PDL, ASH, ASL (00:00-06:59 UTC), and 6-bar / 12-bar M5 swings
    n5 = len(mt5)
    pdh = np.full(n5, np.nan); pdl = np.full(n5, np.nan)
    ash = np.full(n5, np.nan); asl = np.full(n5, np.nan)
    cur_day = -1
    day_h = -1e18; day_l = 1e18
    prev_dh = np.nan; prev_dl = np.nan
    asia_h = -1e18; asia_l = 1e18
    asia_done = False
    for j in range(n5):
        d = mday5[j]
        hr = mhr5[j]
        if d != cur_day:
            if cur_day != -1 and day_h > -1e17:
                prev_dh, prev_dl = day_h, day_l
            cur_day = d
            day_h = mh5[j]; day_l = ml5[j]
            asia_h = -1e18; asia_l = 1e18
            asia_done = False
        pdh[j] = prev_dh; pdl[j] = prev_dl
        if hr < 7:
            asia_h = max(asia_h, mh5[j])
            asia_l = min(asia_l, ml5[j])
        elif not asia_done and asia_h > -1e17:
            asia_done = True
        if asia_done:
            ash[j] = asia_h; asl[j] = asia_l
        day_h = max(day_h, mh5[j]); day_l = min(day_l, ml5[j])

    def analyze_sweeps(label, hi_lvl, lo_lvl):
        print(f"\n--- Sweep Reclaim vs Breakout: {label} (active hrs 07-17 UTC, fwd 6 M5 bars = 30m) ---")
        buckets = [(0.05, 0.15), (0.15, 0.25), (0.25, 0.40), (0.40, 0.80), (0.80, 3.0)]
        for lo_b, hi_b in buckets:
            rec_all = []; rec_htf = []; bo_all = []
            for j in range(20, n5 - 12):
                hr = mhr5[j]
                if hr < 7 or hr > 17 or not np.isfinite(matr5[j]) or matr5[j] <= 0:
                    continue
                atr = matr5[j]
                rng = mh5[j] - ml5[j]
                if rng <= 0:
                    continue
                # Low sweep (bullish reclaim candidate)
                lv = lo_lvl[j]
                if np.isfinite(lv) and ml5[j] < lv:
                    depth = (lv - ml5[j]) / atr
                    if lo_b <= depth < hi_b:
                        if mc5[j] > lv and (mc5[j] - ml5[j]) / rng >= 0.50:
                            fwd = (mc5[j + 6] - mc5[j]) / atr
                            # simple 3R vs 1R check over next 12 bars using risk = max(atr, mc5[j]-ml5[j])
                            rk = max(atr, mc5[j] - ml5[j] + 0.1 * atr)
                            tp = mc5[j] + 3.0 * rk; sl = mc5[j] - rk
                            out_r = 0.0
                            for q in range(j + 1, min(n5, j + 19)):
                                if ml5[q] <= sl: out_r = -1.0; break
                                if mh5[q] >= tp: out_r = 3.0; break
                            rec_all.append((fwd, out_r))
                            if bias15_on_5[j] == 1:
                                rec_htf.append((fwd, out_r))
                        elif mc5[j] < lv:
                            # Continuation breakout down
                            fwd_dn = (mc5[j] - mc5[j + 6]) / atr
                            bo_all.append(fwd_dn)
                # High sweep (bearish reclaim candidate)
                hv = hi_lvl[j]
                if np.isfinite(hv) and mh5[j] > hv:
                    depth = (mh5[j] - hv) / atr
                    if lo_b <= depth < hi_b:
                        if mc5[j] < hv and (mh5[j] - mc5[j]) / rng >= 0.50:
                            fwd = (mc5[j] - mc5[j + 6]) / atr
                            rk = max(atr, mh5[j] - mc5[j] + 0.1 * atr)
                            tp = mc5[j] - 3.0 * rk; sl = mc5[j] + rk
                            out_r = 0.0
                            for q in range(j + 1, min(n5, j + 19)):
                                if mh5[q] >= sl: out_r = -1.0; break
                                if ml5[q] <= tp: out_r = 3.0; break
                            rec_all.append((fwd, out_r))
                            if bias15_on_5[j] == -1:
                                rec_htf.append((fwd, out_r))
                        elif mc5[j] > hv:
                            fwd_up = (mc5[j + 6] - mc5[j]) / atr
                            bo_all.append(fwd_up)
            ra = np.array(rec_all) if rec_all else np.zeros((0, 2))
            rh = np.array(rec_htf) if rec_htf else np.zeros((0, 2))
            ba = np.array(bo_all) if bo_all else np.zeros(0)
            r_wr = np.mean(ra[:, 1] > 0) / max(1e-9, np.mean(ra[:, 1] != 0)) * 100 if len(ra) else 0
            h_wr = np.mean(rh[:, 1] > 0) / max(1e-9, np.mean(rh[:, 1] != 0)) * 100 if len(rh) else 0
            print(
                f"  depth [{lo_b:.2f},{hi_b:.2f}) ATR | Reclaim n={len(ra):4d} fwd30m={np.mean(ra[:,0]) if len(ra) else 0:+.3f}ATR 3R_WR={r_wr:4.1f}% "
                f"| +M15Bias n={len(rh):4d} fwd30m={np.mean(rh[:,0]) if len(rh) else 0:+.3f}ATR 3R_WR={h_wr:4.1f}% "
                f"| CloseOutside n={len(ba):4d} cont30m={np.mean(ba) if len(ba) else 0:+.3f}ATR"
            )

    sw6_hi = np.full(n5, np.nan); sw6_lo = np.full(n5, np.nan)
    sw12_hi = np.full(n5, np.nan); sw12_lo = np.full(n5, np.nan)
    for j in range(12, n5):
        sw6_hi[j] = np.max(mh5[j - 6 : j])
        sw6_lo[j] = np.min(ml5[j - 6 : j])
        sw12_hi[j] = np.max(mh5[j - 12 : j])
        sw12_lo[j] = np.min(ml5[j - 12 : j])

    analyze_sweeps("PDH / PDL", pdh, pdl)
    analyze_sweeps("ASH / ASL (00-06:59 UTC)", ash, asl)
    analyze_sweeps("M5 6-bar Swing", sw6_hi, sw6_lo)
    analyze_sweeps("M5 12-bar Swing", sw12_hi, sw12_lo)

    # =========================================================================
    # 3. M1 MICRO-RETRACE FILL RATE & ADVERSE SELECTION CHECK (FIRST 80%)
    # =========================================================================
    print("\n=== 3. M1 RETRACE VS IMMEDIATE M5 CLOSE ENTRY (DISCOVERY 80%, ACTIVE 07-08 & 12-16 UTC) ===")
    m1_keep = t1 <= cut80_t
    mt1 = t1[m1_keep]; mo1 = o1[m1_keep]; mh1 = h1[m1_keep]; ml1 = l1[m1_keep]; mc1 = c1[m1_keep]
    e21_5 = ema(mc5, 21)

    # Collect M5 pullback-reclaim confirmation signals in M15 trend
    signals = []
    for j in range(25, n5 - 1):
        hr = mhr5[j]
        if hr not in (7, 8, 12, 13, 14, 15, 16):
            continue
        atr = matr5[j]
        if not np.isfinite(atr) or atr <= 0 or bias15_on_5[j] == 0:
            continue
        rng = mh5[j] - ml5[j]
        if rng <= 0.2 * atr:
            continue
        d = bias15_on_5[j]
        # Pullback into EMA21 then rejection close beyond prior M5 bar extreme
        if d == 1 and ml5[j - 1] <= e21_5[j - 1] + 0.3 * atr and mc5[j] > mo5[j] and mc5[j] > mh5[j - 1]:
            sl_ref = min(ml5[j], ml5[j - 1]) - 0.15 * atr
            signals.append((mt5[j] + 300, 1, mc5[j], mh5[j], ml5[j], rng, atr, sl_ref))
        elif d == -1 and mh5[j - 1] >= e21_5[j - 1] - 0.3 * atr and mc5[j] < mo5[j] and mc5[j] < ml5[j - 1]:
            sl_ref = max(mh5[j], mh5[j - 1]) + 0.15 * atr
            signals.append((mt5[j] + 300, -1, mc5[j], mh5[j], ml5[j], rng, atr, sl_ref))

    active_days = len(set(mday5[np.isin(mhr5, [7, 8, 12, 13, 14, 15, 16])]))
    print(f"Raw M5 Pullback+Confirm signals (no CHOP/KER/wick/cap yet): {len(signals)} across {active_days} days = {len(signals)/max(1,active_days):.2f}/day")

    for retrace_pct in [0.0, 0.20, 0.35, 0.50]:
        for max_wait in ([1] if retrace_pct == 0.0 else [8]):
            filled = 0; wins = 0; losses = 0; r_list = []; imp_list = []
            for sig_t, d, c_sig, h_sig, l_sig, rng, atr, sl_ref in signals:
                i0 = int(np.searchsorted(mt1, sig_t, side="left"))
                if i0 >= len(mt1) - 180:
                    continue
                target_px = c_sig if retrace_pct == 0.0 else (c_sig - d * retrace_pct * rng)
                entry_i = -1
                entry_px = np.nan
                if retrace_pct == 0.0:
                    entry_i = i0
                    entry_px = mo1[i0]
                else:
                    for k in range(i0, min(len(mt1) - 120, i0 + max_wait)):
                        # Wait for micro-retrace touch then check close in direction
                        if d == 1 and ml1[k] <= target_px and mc1[k] > mo1[k] and mc1[k] > sl_ref:
                            entry_i = k + 1; entry_px = mo1[k + 1]; break
                        if d == -1 and mh1[k] >= target_px and mc1[k] < mo1[k] and mc1[k] < sl_ref:
                            entry_i = k + 1; entry_px = mo1[k + 1]; break
                if entry_i < 0:
                    continue
                filled += 1
                imp = d * (c_sig - entry_px) / atr
                imp_list.append(imp)
                sl_dist = max(1.0 * atr, d * (entry_px - sl_ref))
                if sl_dist > 3.5 * atr:
                    sl_dist = 3.5 * atr
                sl_px = entry_px - d * sl_dist
                tp_px = entry_px + d * 3.0 * sl_dist
                # Subtract $0.25 realistic round-trip cost as test proxy
                cost_r = 0.25 / sl_dist
                out_r = None
                end_i = min(len(mt1), entry_i + 180)
                for q in range(entry_i, end_i):
                    if d == 1:
                        if ml1[q] <= sl_px: out_r = -1.0 - cost_r; break
                        if mh1[q] >= tp_px: out_r = 3.0 - cost_r; break
                    else:
                        if mh1[q] >= sl_px: out_r = -1.0 - cost_r; break
                        if ml1[q] <= tp_px: out_r = 3.0 - cost_r; break
                if out_r is None:
                    out_r = d * (mc1[end_i - 1] - entry_px) / sl_dist - cost_r
                r_list.append(out_r)
                if out_r > 0: wins += 1
                else: losses += 1
            fr = filled / max(1, len(signals)) * 100
            wr = wins / max(1, filled) * 100
            avg_r = float(np.mean(r_list)) if r_list else 0.0
            avg_imp = float(np.mean(imp_list)) if imp_list else 0.0
            print(f"  retrace={retrace_pct*100:4.0f}% wait={max_wait} | fill={fr:5.1f}% (n={filled:4d}, {filled/max(1,active_days):.2f}/d) | px_impr={avg_imp:+.3f}ATR | 3R_WR={wr:5.1f}% | AvgR(net $0.25)={avg_r:+.4f}R")

    # Save hourly table
    with open(OUT_DIR / "phase2_hourly_utc.json", "w") as f:
        json.dump(hourly_rows, f, indent=2)
    print(f"\nSaved {OUT_DIR / 'phase2_hourly_utc.json'}")


if __name__ == "__main__":
    main()
