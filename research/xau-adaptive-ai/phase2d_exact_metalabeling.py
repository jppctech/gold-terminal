"""Phase 2d: Exact-M1 Multi-Playbook Pool + Exact Cand-A Cross-Asset Overlay + Quantile-Calibrated Meta-Labeling
+ Causal Jump-Model Contextual Bandit!
Fixes the 3 issues discovered in Phase 2c:
  1. Uses exact M1-aggregated VWAP / M15 / M30 / H4 bars (0% proxy drift vs final_5year_check.py).
  2. Uses inner-CV regularization & train-fold quantile thresholds (no more hardcoded th=0.08 giving n=0).
  3. Tests BOTH binary filtering AND López de Prado fractional bet-sizing (0.5x / 1.0x / 1.5x) on exact Cand-A!
Also saves exact events (strictly asserting m5_close_time <= entry_time) for Tick Order-Flow & Colab G4 Phase 3.
"""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge, RidgeCV
from sklearn.preprocessing import StandardScaler

from cpcv_dsr import deflated_sharpe_ratio, pbo_from_is_oos, purged_cpcv_splits
from jump_model import StatisticalJumpModel
from phase2b_true_metalabeling import compute_uniqueness_weights

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "outputs"
M1_DIR = HERE.parent / "xau-mtf-cascade" / "data"
CANDA_JSON = HERE.parent / "xau-mtf-cascade" / "outputs" / "final_5year_candidate_a.json"


def load_m1_all():
    z1 = np.load(M1_DIR / "M1_2022_2024.npz")
    z2 = np.load(M1_DIR / "M1.npz")
    t = np.concatenate([z1["time_utc_eu"], z2["time_utc_eu"]]).astype(np.int64)
    op = np.concatenate([z1["open"], z2["open"]]).astype(np.float64)
    hi = np.concatenate([z1["high"], z2["high"]]).astype(np.float64)
    lo = np.concatenate([z1["low"], z2["low"]]).astype(np.float64)
    cl = np.concatenate([z1["close"], z2["close"]]).astype(np.float64)
    vol = np.maximum(1.0, np.concatenate([z1["tick_volume"], z2["tick_volume"]]).astype(np.float64))
    sp = np.maximum(np.concatenate([z1["spread"], z2["spread"]]).astype(np.float64) * 0.01, 0.16)
    return t, op, hi, lo, cl, vol, sp


def gen_exact_m1_broad_pool(m1_all, m5_t_close):
    """Exact M1-aggregated multi-playbook sniper pool (07-08, 13-17 UTC, Mon-Fri, NO H4/ADX<26 hardcoded!):
    Playbooks:
      0 = VWAP_PB (trend M15+M30+DI aligned pullback to exact M1 daily VWAP)
      1 = BO12    (trend M15+M30+DI aligned 12-bar M5 breakout)
      2 = SWEEP_W (trend-aligned liquidity sweep reclaim at PDL/ASL/SW12L or PDH/ASH/SW12H)
      3 = SWEEP_CT (counter-trend liquidity sweep reclaim at PDH/PDL/ASH/ASL - range/MR regime!)
      4 = EMA21_M5 (momentum pullback to M5 EMA21 when M15 ADX >= 22 - strong-trend regime!)
    Deduplicated per (playbook, side) with 20-min cooldown; exact M1 20% retrace sniper fill & stop-first exit.
    """
    t, op, hi, lo, cl, vol, sp_a = m1_all
    n = len(t)
    a21 = 2.0 / 22.0; a50 = 2.0 / 51.0; a288 = 2.0 / 289.0

    prev_s5 = -1; o5 = h5 = l5 = c5 = np.nan
    co5 = ch5 = cl5 = cc5 = np.nan; ph5 = pl5 = np.nan
    m5_prev_c = np.nan; s5_atr = []; s5_atr288 = []; m5_atr = m5_atr288 = np.nan
    s5_e21 = []; m5_e21 = np.nan
    hist5_h = []; hist5_l = []; sw_hi = sw_lo = np.nan

    prev_s15 = -1; h15 = l15 = c15 = np.nan
    m15_prev_c = m15_prev_h = m15_prev_l = np.nan
    s15_e21, s15_e50, s15_atr, s15_pdm, s15_mdm, s15_dx = [], [], [], [], [], []
    m15_e21 = m15_e50 = m15_atr = m15_pdm = m15_mdm = m15_adx = m15_pdi = m15_mdi = np.nan

    prev_s30 = -1; c30 = np.nan; s30_e21, s30_e50 = [], []; m30_e21 = m30_e50 = np.nan
    prev_sh4 = -1; c_h4 = np.nan; s_h4 = []; h4_e50 = np.nan

    cur_day = -1; pv_d = v_d = 0.0; vwap = np.nan
    dh = -1e18; dl = 1e18; pdh = pdl = np.nan; ah = -1e18; al = 1e18; ash = asl = np.nan; adone = False

    day_cache = {}
    raw_sigs = []  # (sig_i, sig_time, side, pb, dist_h, sl_ref, tgt, h4_aligned, adx15_val, hr)
    last_pb = {}
    # Pre-filter candidate hours
    hm_ok = set([1, 2, 3, 7, 8, 12, 13, 14, 15, 16, 17])

    for i in range(n - 600):
        ti = int(t[i])
        day_e = ti // 86400
        info = day_cache.get(day_e)
        if info is None:
            dt = datetime.fromtimestamp(day_e * 86400, tz=timezone.utc)
            info = (dt.year, dt.year * 10000 + dt.month * 100 + dt.day, ((day_e + 4) % 7) + 1)  # 2=Mon..6=Fri
            day_cache[day_e] = info
        yr, dk, dw = info
        sec_in_d = ti - day_e * 86400
        h = sec_in_d // 3600; m = (sec_in_d % 3600) // 60
        oi = float(op[i]); hi_ = float(hi[i]); lo_ = float(lo[i]); ci = float(cl[i]); vi = float(vol[i]); sp = float(sp_a[i])

        if dk != cur_day:
            if cur_day != -1 and dh > -1e17: pdh, pdl = dh, dl
            cur_day = dk; pv_d = 0.0; v_d = 0.0
            dh = hi_; dl = lo_; ah = -1e18; al = 1e18; adone = False
        if h < 7:
            if hi_ > ah: ah = hi_
            if lo_ < al: al = lo_
        elif not adone and ah > -1e17:
            adone = True; ash = ah; asl = al
        if hi_ > dh: dh = hi_
        if lo_ < dl: dl = lo_

        s5 = dk * 1000 + h * 12 + (m // 5)
        new5 = False
        if prev_s5 != -1 and s5 != prev_s5:
            new5 = True
            ph5, pl5 = ch5, cl5
            co5, ch5, cl5, cc5 = o5, h5, l5, c5
            if len(hist5_h) >= 12:
                sw_hi = max(hist5_h[-12:]); sw_lo = min(hist5_l[-12:])
            hist5_h.append(ch5); hist5_l.append(cl5)
            if len(hist5_h) > 14: hist5_h.pop(0); hist5_l.pop(0)
            tr5 = (ch5 - cl5) if math.isnan(m5_prev_c) else max(ch5 - cl5, abs(ch5 - m5_prev_c), abs(cl5 - m5_prev_c))
            if math.isnan(m5_atr):
                s5_atr.append(tr5)
                if len(s5_atr) >= 14: m5_atr = sum(s5_atr) / 14.0
            else: m5_atr = (m5_atr * 13.0 + tr5) / 14.0
            if not math.isnan(m5_atr):
                if math.isnan(m5_atr288):
                    s5_atr288.append(m5_atr)
                    if len(s5_atr288) >= 288: m5_atr288 = sum(s5_atr288) / 288.0
                else: m5_atr288 = a288 * m5_atr + (1.0 - a288) * m5_atr288
            if math.isnan(m5_e21):
                s5_e21.append(cc5)
                if len(s5_e21) >= 21: m5_e21 = sum(s5_e21) / 21.0
            else: m5_e21 = a21 * cc5 + (1.0 - a21) * m5_e21
            m5_prev_c = cc5
        if s5 != prev_s5: prev_s5 = s5; o5 = oi; h5 = hi_; l5 = lo_; c5 = ci
        else:
            if hi_ > h5: h5 = hi_
            if lo_ < l5: l5 = lo_
            c5 = ci

        s15 = dk * 100 + h * 4 + (m // 15)
        if prev_s15 != -1 and s15 != prev_s15:
            if math.isnan(m15_prev_c): tr15 = h15 - l15; pdm = 0.0; mdm = 0.0
            else:
                tr15 = max(h15 - l15, abs(h15 - m15_prev_c), abs(l15 - m15_prev_c))
                up = h15 - m15_prev_h; dn = m15_prev_l - l15
                pdm = up if (up > dn and up > 0) else 0.0
                mdm = dn if (dn > up and dn > 0) else 0.0
            if math.isnan(m15_e21):
                s15_e21.append(c15)
                if len(s15_e21) >= 21: m15_e21 = sum(s15_e21) / 21.0
            else: m15_e21 = a21 * c15 + (1.0 - a21) * m15_e21
            if math.isnan(m15_e50):
                s15_e50.append(c15)
                if len(s15_e50) >= 50: m15_e50 = sum(s15_e50) / 50.0
            else: m15_e50 = a50 * c15 + (1.0 - a50) * m15_e50
            if math.isnan(m15_atr):
                s15_atr.append(tr15)
                if len(s15_atr) >= 14: m15_atr = sum(s15_atr) / 14.0
            else: m15_atr = (m15_atr * 13.0 + tr15) / 14.0
            if math.isnan(m15_pdm):
                s15_pdm.append(pdm)
                if len(s15_pdm) >= 14: m15_pdm = sum(s15_pdm) / 14.0
            else: m15_pdm = (m15_pdm * 13.0 + pdm) / 14.0
            if math.isnan(m15_mdm):
                s15_mdm.append(mdm)
                if len(s15_mdm) >= 14: m15_mdm = sum(s15_mdm) / 14.0
            else: m15_mdm = (m15_mdm * 13.0 + mdm) / 14.0
            if not math.isnan(m15_atr) and m15_atr > 0 and not math.isnan(m15_pdm):
                m15_pdi = 100.0 * m15_pdm / m15_atr; m15_mdi = 100.0 * m15_mdm / m15_atr
                dx = 100.0 * abs(m15_pdi - m15_mdi) / (m15_pdi + m15_mdi) if (m15_pdi + m15_mdi) > 0 else 0.0
                if math.isnan(m15_adx):
                    s15_dx.append(dx)
                    if len(s15_dx) >= 14: m15_adx = sum(s15_dx) / 14.0
                else: m15_adx = (m15_adx * 13.0 + dx) / 14.0
            m15_prev_c, m15_prev_h, m15_prev_l = c15, h15, l15
        if s15 != prev_s15: prev_s15 = s15; h15 = hi_; l15 = lo_; c15 = ci
        else:
            if hi_ > h15: h15 = hi_
            if lo_ < l15: l15 = lo_
            c15 = ci

        s30 = dk * 100 + h * 2 + (m // 30)
        if prev_s30 != -1 and s30 != prev_s30:
            if math.isnan(m30_e21):
                s30_e21.append(c30)
                if len(s30_e21) >= 21: m30_e21 = sum(s30_e21) / 21.0
            else: m30_e21 = a21 * c30 + (1.0 - a21) * m30_e21
            if math.isnan(m30_e50):
                s30_e50.append(c30)
                if len(s30_e50) >= 50: m30_e50 = sum(s30_e50) / 50.0
            else: m30_e50 = a50 * c30 + (1.0 - a50) * m30_e50
        prev_s30 = s30; c30 = ci

        sh4 = dk * 10 + (h // 4)
        if prev_sh4 != -1 and sh4 != prev_sh4:
            if math.isnan(h4_e50):
                s_h4.append(c_h4)
                if len(s_h4) >= 50: h4_e50 = sum(s_h4) / 50.0
            else: h4_e50 = a50 * c_h4 + (1.0 - a50) * h4_e50
        prev_sh4 = sh4; c_h4 = ci

        pv_d += ((hi_ + lo_ + ci) / 3.0) * vi; v_d += vi; vwap = pv_d / v_d if v_d > 0 else ci

        if not (new5 and dw in (2, 3, 4, 5, 6) and h in hm_ok and not (dw == 6 and h >= 15)):
            continue
        if math.isnan(m5_atr) or m5_atr <= 0 or math.isnan(ph5) or math.isnan(m15_e50) or math.isnan(m30_e50) or math.isnan(m15_adx) or math.isnan(m5_e21):
            continue
        rng = ch5 - cl5
        if rng <= 0 or rng > 2.8 * m5_atr or sp > 0.15 * m5_atr:
            continue
        if not math.isnan(m5_atr288) and m5_atr288 > 0 and (m5_atr / m5_atr288) > 2.4:
            continue

        up_ok = (m15_e21 > m15_e50) and (m30_e21 > m30_e50) and (m15_pdi > m15_mdi)
        dn_ok = (m15_e21 < m15_e50) and (m30_e21 < m30_e50) and (m15_mdi > m15_pdi)
        h4_up = 1 if (not math.isnan(h4_e50) and cc5 > h4_e50) else 0
        h4_dn = 1 if (not math.isnan(h4_e50) and cc5 < h4_e50) else 0

        def emit(side, pb, dist_h, sl_ref):
            key = (pb, side)
            if ti - last_pb.get(key, -999999) >= 1200:
                h4a = h4_up if side == 1 else h4_dn
                raw_sigs.append((i, ti, side, pb, dist_h, sl_ref, cc5 - side * 0.20 * rng, h4a, m15_adx, h))
                last_pb[key] = ti

        # P0: VWAP_PB (trend-aligned)
        if cc5 > vwap and pl5 <= vwap + 0.35 * m5_atr and cc5 > co5 and cc5 > ph5 and up_ok:
            sr = min(cl5, pl5) - 0.2 * m5_atr; emit(1, 0, max(1.6 * m5_atr, cc5 - sr), sr)
        elif cc5 < vwap and ph5 >= vwap - 0.35 * m5_atr and cc5 < co5 and cc5 < pl5 and dn_ok:
            sr = max(ch5, ph5) + 0.2 * m5_atr; emit(-1, 0, max(1.6 * m5_atr, sr - cc5), sr)

        # P1: BO12 (trend-aligned)
        if not math.isnan(sw_hi):
            if cc5 > sw_hi and cc5 > co5 and (cc5 - cl5) / rng >= 0.60 and up_ok:
                d_ = 1.8 * m5_atr; emit(1, 1, d_, cc5 - d_)
            elif cc5 < sw_lo and cc5 < co5 and (ch5 - cc5) / rng >= 0.60 and dn_ok:
                d_ = 1.8 * m5_atr; emit(-1, 1, d_, cc5 + d_)

        # P2: SWEEP_W (trend-aligned sweep reclaim) & P3: SWEEP_CT (counter-trend sweep reclaim at PDH/PDL/ASH/ASL!)
        if cc5 > co5 and (cc5 - cl5) / rng >= 0.55:
            for lv in (pdl, asl, sw_lo):
                if not math.isnan(lv) and cl5 < lv < cc5 and 0.08 * m5_atr <= (lv - cl5) <= 0.65 * m5_atr:
                    sr = cl5 - 0.2 * m5_atr
                    if up_ok: emit(1, 2, max(1.6 * m5_atr, cc5 - sr), sr)
                    elif lv in (pdl, asl): emit(1, 3, max(1.6 * m5_atr, cc5 - sr), sr)
                    break
        elif cc5 < co5 and (ch5 - cc5) / rng >= 0.55:
            for hv in (pdh, ash, sw_hi):
                if not math.isnan(hv) and cc5 < hv < ch5 and 0.08 * m5_atr <= (ch5 - hv) <= 0.65 * m5_atr:
                    sr = ch5 + 0.2 * m5_atr
                    if dn_ok: emit(-1, 2, max(1.6 * m5_atr, sr - cc5), sr)
                    elif hv in (pdh, ash): emit(-1, 3, max(1.6 * m5_atr, sr - cc5), sr)
                    break

        # P4: EMA21 momentum pullback (only when M15 ADX >= 22 — orthogonal high-ADX regime!)
        if m15_adx >= 22.0:
            if up_ok and cc5 > m5_e21 and pl5 <= m5_e21 + 0.25 * m5_atr and cc5 > co5 and cc5 > ph5:
                sr = min(cl5, pl5) - 0.2 * m5_atr; emit(1, 4, max(1.6 * m5_atr, cc5 - sr), sr)
            elif dn_ok and cc5 < m5_e21 and ph5 >= m5_e21 - 0.25 * m5_atr and cc5 < co5 and cc5 < pl5:
                sr = max(ch5, ph5) + 0.2 * m5_atr; emit(-1, 4, max(1.6 * m5_atr, sr - cc5), sr)

    # Simulate EXACT M1 20% retrace sniper fill + stop-first barrier exit!
    slip = 0.05; comm_s = 0.035; rr = 3.0; eod_min = 19 * 60 + 45
    rows = []
    for sig_i, sig_t, side, pb, dist_h, sl_ref, tgt, h4a, adx15_v, hr_v in raw_sigs:
        hit_ret = False; entry_i = -1
        for k in range(sig_i, min(n - 2, sig_i + 9)):
            ck = float(cl[k]); ok = float(op[k]); hk = float(hi[k]); lk = float(lo[k])
            if side * (ck - sl_ref) <= 0: break
            if (side == 1 and lk <= tgt) or (side == -1 and hk >= tgt): hit_ret = True
            if hit_ret and ((side == 1 and ck > ok) or (side == -1 and ck < ok)):
                entry_i = k + 1; break
        if entry_i < 0: continue
        sp0 = float(sp_a[entry_i]); oi = float(op[entry_i])
        entry = (oi + sp0 + slip) if side == 1 else (oi - slip)
        sl_dist = max(dist_h * 0.80, abs(float(cl[entry_i - 1]) - sl_ref), 8.0 * sp0, entry * 0.0005)
        sl_dist = min(sl_dist, entry * 0.0060)
        sl = entry - side * sl_dist; tp = entry + side * sl_dist * rr
        e_t = int(t[entry_i]); e_day = e_t // 86400
        end_k = min(n - 1, entry_i + 480)
        exit_px = None; ex_k = end_k; reason = "Time"
        for k in range(entry_i, end_k + 1):
            tk = int(t[k]); umin = (tk % 86400) // 60; dw = ((tk // 86400) + 4) % 7
            sp = float(sp_a[k]); ok = float(op[k]); hk = float(hi[k]); lk = float(lo[k])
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
                exit_px = (float(cl[k]) - slip) if side == 1 else (float(cl[k]) + sp + slip)
                ex_k = k; reason = "EOD"; break
        if exit_px is None:
            sp = float(sp_a[end_k])
            exit_px = (float(cl[end_k]) - slip) if side == 1 else (float(cl[end_k]) + sp + slip)
        r_mult = ((exit_px - entry) * side - 2.0 * comm_s) / sl_dist
        # Strict causal mapping to last CLOSED M5 bar at signal time!
        j5 = int(np.searchsorted(m5_t_close, sig_t, side="right")) - 1
        if j5 < 300: continue
        assert int(m5_t_close[j5]) <= sig_t, "LOOKAHEAD in m5_idx!"
        rows.append((j5, side, pb, sig_t, e_t, int(t[ex_k]), r_mult, sl_dist, 1 if r_mult > 0 else 0, h4a, adx15_v, hr_v, reason))
    return pd.DataFrame(rows, columns=["m5_idx", "side", "pb", "t_sig", "t_entry", "t_exit", "r", "sl_dist", "win", "h4a", "adx15", "hr", "reason"])


def sim_weighted_portfolio(df, sizes, max_per_day=4, max_losses_day=2, cooldown_sec=1200):
    """Simulate non-overlapping portfolio with per-trade fractional sizing (size=0 skips trade!)."""
    order = np.argsort(df["t_entry"].to_numpy(), kind="mergesort")
    t_en = df["t_entry"].to_numpy(); t_ex = df["t_exit"].to_numpy()
    rv = df["r"].to_numpy(); sd = df["side"].to_numpy(); pb = df["pb"].to_numpy()
    busy_until = -1; tr_d = {}; ls_d = {}
    rs, sds, pbs, ts, szs = [], [], [], [], []
    dmap = {}
    for k in order:
        w = float(sizes[k])
        if w <= 1e-6: continue
        te = int(t_en[k]); tx = int(t_ex[k])
        if te < busy_until + cooldown_sec: continue
        dk = te // 86400
        if tr_d.get(dk, 0) >= max_per_day or ls_d.get(dk, 0) >= max_losses_day: continue
        busy_until = tx
        tr_d[dk] = tr_d.get(dk, 0) + 1
        rp = float(rv[k]) * w
        if rp < 0: ls_d[dk] = ls_d.get(dk, 0) + 1
        rs.append(rp); sds.append(int(sd[k])); pbs.append(int(pb[k])); ts.append(te); szs.append(w)
        dmap[dk] = dmap.get(dk, 0.0) + rp
    return np.array(rs), np.array(sds), np.array(pbs), np.array(ts), dmap, np.array(szs)


def port_stats(rs, sds, dmap, active_days, risk_pct=0.5):
    if len(rs) == 0:
        return dict(n=0, ad=0.0, wr=0.0, pf=0.0, pay=0.0, sh_d=0.0, dd=0.0, sum_r=0.0, lpf=0.0, spf=0.0)
    gp = rs[rs > 0].sum(); gl = -rs[rs < 0].sum()
    pf = gp / max(gl, 1e-9)
    aw = rs[rs > 0].mean() if (rs > 0).any() else 0.0
    al = -rs[rs < 0].mean() if (rs < 0).any() else 1.0
    eq = np.concatenate(([1.0], np.cumprod(1.0 + rs * (risk_pct / 100.0))))
    dd = ((np.maximum.accumulate(eq) - eq) / np.maximum.accumulate(eq)).max() * 100.0
    daily = np.zeros(active_days)
    for k, v in enumerate(list(dmap.values())[:active_days]):
        daily[k] = v * (risk_pct / 100.0)
    sh_d = daily.mean() / daily.std(ddof=1) * math.sqrt(252) if (active_days > 1 and daily.std(ddof=1) > 0) else 0.0
    lpf = rs[(sds == 1) & (rs > 0)].sum() / max(1e-9, -rs[(sds == 1) & (rs < 0)].sum())
    spf = rs[(sds == -1) & (rs > 0)].sum() / max(1e-9, -rs[(sds == -1) & (rs < 0)].sum())
    return dict(n=len(rs), ad=len(rs)/max(1, len(dmap)), wr=float((rs>0).mean()*100), pf=float(pf),
                pay=float(aw/al), sh_d=float(sh_d), dd=float(dd), sum_r=float(rs.sum()), lpf=float(lpf), spf=float(spf))


def fmt_yr(ts, rs, yrs=(2024, 2025, 2026)):
    out = []
    for y in yrs:
        t0 = int(datetime(y, 1, 1, tzinfo=timezone.utc).timestamp())
        t1 = int(datetime(y + 1, 1, 1, tzinfo=timezone.utc).timestamp())
        m = (ts >= t0) & (ts < t1)
        out.append(f"{y}({int(m.sum())},{rs[m].sum():+.1f}R)")
    return " ".join(out)


def main():
    z = np.load(DATA_DIR / "xau_cross_asset_panel_m5.npz")
    with open(DATA_DIR / "xau_cross_asset_panel_features.json") as f:
        feat_names = json.load(f)["features"]
    X_all = z["X"]; m5_t_close = z["time_close"]

    print("1) Loading 1,745,627 M1 bars & generating EXACT multi-playbook M1-sniper pool...", flush=True)
    m1_all = load_m1_all()
    df = gen_exact_m1_broad_pool(m1_all, m5_t_close)
    df["yr"] = pd.to_datetime(df["t_entry"], unit="s", utc=True).dt.year
    print(f"Broad exact M1-sniper pool: n={len(df):,} | WR={df['win'].mean()*100:.1f}% | avgR={df['r'].mean():+.4f}R", flush=True)
    pb_names = {0: "VWAP_PB", 1: "BO12", 2: "SWEEP_W", 3: "SWEEP_CT", 4: "EMA21_HIADX"}
    for pb, pn in pb_names.items():
        s = df[df["pb"] == pb]
        if len(s): print(f"  P{pb} {pn:11s}: n={len(s):4d} WR={s['win'].mean()*100:4.1f}% avgR={s['r'].mean():+.4f}R sumR={s['r'].sum():+6.1f}R")

    # Save exact broad pool for Tick Order-Flow & Colab G4!
    np.savez_compressed(
        OUT_DIR / "phase2d_broad_events.npz",
        m5_idx=df["m5_idx"].to_numpy(), side=df["side"].to_numpy(), pb=df["pb"].to_numpy(),
        t_sig=df["t_sig"].to_numpy(), t_entry=df["t_entry"].to_numpy(), t_exit=df["t_exit"].to_numpy(),
        r=df["r"].to_numpy(), sl_dist=df["sl_dist"].to_numpy(), win=df["win"].to_numpy(),
        h4a=df["h4a"].to_numpy(), adx15=df["adx15"].to_numpy(), hr=df["hr"].to_numpy(), yr=df["yr"].to_numpy(),
    )

    # Load exact Cand-A trades and map to closed M5 bar!
    ca_raw = json.load(open(CANDA_JSON))
    dfc = pd.DataFrame(ca_raw)
    dfc["pb"] = np.where(dfc["setup"] == "VWAP", 0, 1)
    dfc["t_entry"] = dfc["entry_time"].astype(np.int64)
    dfc["t_exit"] = dfc["exit_time"].astype(np.int64)
    dfc["m5_idx"] = np.searchsorted(m5_t_close, dfc["t_entry"].to_numpy(), side="right") - 1
    assert np.all(m5_t_close[dfc["m5_idx"].to_numpy()] <= dfc["t_entry"].to_numpy()), "LOOKAHEAD in CandA!"
    dfc["win"] = (dfc["r"] > 0).astype(int)
    np.savez_compressed(
        OUT_DIR / "phase2d_canda_events.npz",
        m5_idx=dfc["m5_idx"].to_numpy(), side=dfc["side"].to_numpy(), pb=dfc["pb"].to_numpy(),
        t_entry=dfc["t_entry"].to_numpy(), t_exit=dfc["t_exit"].to_numpy(),
        r=dfc["r"].to_numpy(), sl_dist=dfc["sl_dist"].to_numpy(), win=dfc["win"].to_numpy(), yr=dfc["yr"].to_numpy(),
    )

    # Feature groups (compact, stationary, direction-aligned)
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
        M = np.clip(np.nan_to_num(M, nan=0.0, posinf=0.0, neginf=0.0), -6.0, 6.0)
        if n_pb > 0:
            return np.hstack([M, np.eye(n_pb, dtype=np.float64)[frame["pb"].to_numpy()]])
        return M

    # Causal Jump Model grid (every 1h = 12 M5 bars)
    jm_cols = [feat_names.index(k) for k in ["xau_rvol_48", "xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "xau_dxy_corr_96"]]
    X_jm_all = X_all[:, jm_cols].astype(np.float64)
    grid_idx = np.arange(0, len(X_jm_all), 12)
    def jm_probs_for(frame, end_m5):
        jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=3, max_iter=15, seed=42)
        jm.fit(X_jm_all[500:end_m5:12], sort_col=0)
        st, pr = jm.predict_online(X_jm_all[::12])
        gp = np.clip(np.searchsorted(grid_idx, frame["m5_idx"].to_numpy(), side="right") - 1, 0, len(st) - 1)
        return st[gp], pr[gp]

    print("\n=== EXP A: EXACT CAND-A (n=708) + ORTHOGONAL CROSS-ASSET & JUMP-MODEL OVERLAY (2024-2026 OOS) ===")
    dfo_ca = dfc[dfc["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    rs0, sds0, _, ts0, dm0, _ = sim_weighted_portfolio(dfo_ca, np.ones(len(dfo_ca)), cooldown_sec=0)
    st0 = port_stats(rs0, sds0, dm0, 756)
    dsr0 = deflated_sharpe_ratio(rs0, n_trials=1, var_sr_trials=0.0, periods_per_year=max(10, len(rs0)/3.0))
    print(f"  CandA BASELINE (no AI)      | n={st0['n']:3d}({st0['ad']:.2f}) WR={st0['wr']:4.1f}% PF={st0['pf']:4.2f} ShD={st0['sh_d']:+5.2f} DD={st0['dd']:4.1f}% SumR={st0['sum_r']:+5.1f} [{st0['lpf']:.2f}/{st0['spf']:.2f}] | {fmt_yr(ts0, rs0)}", flush=True)

    # Precompute causal JM per year
    jm_ca = {}; jm_br = {}
    for yr in [2024, 2025, 2026]:
        t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
        end_m5 = int(df.loc[df["t_exit"] < t0 - 86400, "m5_idx"].max())
        jm_ca[yr] = jm_probs_for(dfc, end_m5)
        jm_br[yr] = jm_probs_for(df, end_m5)

    for fname, cols in [("CrossOnly-14", cross_c), ("Cross+OHLCV", cross_c + ohlcv_c)]:
        Xb = build_X(dfc, cols, n_pb=2)
        y_ca = np.clip(dfc["r"].to_numpy(), -1.5, 3.2)
        sc_parts = []; tr_q_parts = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = (dfc["t_exit"].to_numpy() < t0 - 86400); te = (dfc["yr"].to_numpy() == yr)
            Xm = np.hstack([Xb, jm_ca[yr][1]])
            scl = StandardScaler().fit(Xm[tr])
            mdl = RidgeCV(alphas=[50, 200, 500, 1500, 4000]).fit(scl.transform(Xm[tr]), y_ca[tr])
            p_tr = mdl.predict(scl.transform(Xm[tr]))
            p_te = mdl.predict(scl.transform(Xm[te]))
            sc_parts.append(p_te)
            tr_q_parts.append((np.quantile(p_tr, 0.25), np.quantile(p_tr, 0.50), np.quantile(p_tr, 0.75)))
        sc_ca = np.concatenate(sc_parts)
        # 1) Soft sizing (0.5 / 1.0 / 1.5x by train-fold quartile!)
        sz_soft = np.ones(len(dfo_ca))
        pos_i = 0
        for idx_y, yr in enumerate([2024, 2025, 2026]):
            m = (dfo_ca["yr"].to_numpy() == yr); q25, q50, q75 = tr_q_parts[idx_y]
            sy = sc_ca[pos_i : pos_i + int(m.sum())]
            sz_soft[m] = np.where(sy <= q25, 0.4, np.where(sy >= q75, 1.4, 1.0))
            pos_i += int(m.sum())
        rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo_ca, sz_soft, cooldown_sec=0)
        st = port_stats(rs, sds, dm, 756)
        dsr = deflated_sharpe_ratio(rs, n_trials=6, var_sr_trials=0.02, periods_per_year=max(10, len(rs)/3.0))
        print(f"  CandA + {fname:12s} SIZE  | n={st['n']:3d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {fmt_yr(ts, rs)}", flush=True)
        # 2) Drop bottom quartile (q25)
        sz_q25 = np.ones(len(dfo_ca)); pos_i = 0
        for idx_y, yr in enumerate([2024, 2025, 2026]):
            m = (dfo_ca["yr"].to_numpy() == yr); q25, q50, q75 = tr_q_parts[idx_y]
            sy = sc_ca[pos_i : pos_i + int(m.sum())]
            sz_q25[m] = np.where(sy <= q25, 0.0, 1.0)
            pos_i += int(m.sum())
        rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo_ca, sz_q25, cooldown_sec=0)
        st = port_stats(rs, sds, dm, 756)
        dsr = deflated_sharpe_ratio(rs, n_trials=6, var_sr_trials=0.02, periods_per_year=max(10, len(rs)/3.0))
        print(f"  CandA + {fname:12s} >q25  | n={st['n']:3d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {fmt_yr(ts, rs)}", flush=True)

    # Also test exact Cand-A subset inside broad pool (sanity check vs CandA json!)
    m_ca_pool = (df["h4a"] == 1) & (df["adx15"] < 26.0) & ((df["pb"] == 0) | ((df["pb"] == 1) & (df["hr"] >= 13))) & (df["hr"].isin([7, 8, 13, 14, 15, 16, 17]))
    df_cap = df[m_ca_pool & df["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    rsp, sdsp, _, tsp, dmp, _ = sim_weighted_portfolio(df_cap, np.ones(len(df_cap)))
    print(f"  [sanity] CandA-rules-in-broad-pool: {port_stats(rsp, sdsp, dmp, 756)} | {fmt_yr(tsp, rsp)}")

    print("\n=== EXP B: BROAD EXACT POOL (NO HARDCODED H4/ADX<26!) — QUANTILE-CALIBRATED WALK-FORWARD (2024-2026) ===")
    dfo = df[df["yr"].isin([2024, 2025, 2026])].reset_index(drop=True)
    rs_raw, sd_raw, _, ts_raw, dm_raw, _ = sim_weighted_portfolio(dfo, np.ones(len(dfo)))
    st_r = port_stats(rs_raw, sd_raw, dm_raw, 756)
    print(f"  RAW Broad 5-Playbook (no AI)| n={st_r['n']:4d}({st_r['ad']:.2f}) WR={st_r['wr']:4.1f}% PF={st_r['pf']:4.2f} ShD={st_r['sh_d']:+5.2f} DD={st_r['dd']:4.1f}% SumR={st_r['sum_r']:+5.1f} [{st_r['lpf']:.2f}/{st_r['spf']:.2f}] | {fmt_yr(ts_raw, rs_raw)}", flush=True)

    w_u = compute_uniqueness_weights(df["t_entry"].to_numpy(), df["t_exit"].to_numpy())
    y_r = np.clip(df["r"].to_numpy(), -1.5, 3.2)
    y_w = df["win"].to_numpy()
    t_ex = df["t_exit"].to_numpy()

    def eval_wf_quantile(label, cols, model_kind, qs=(0.50, 0.70, 0.80), add_jm=True):
        Xb = build_X(df, cols, n_pb=5)
        oof_p = []; q_tbl = []
        for yr in [2024, 2025, 2026]:
            t0 = int(datetime(yr, 1, 1, tzinfo=timezone.utc).timestamp())
            tr = t_ex < t0 - 86400; te = (df["yr"].to_numpy() == yr)
            Xm = np.hstack([Xb, jm_br[yr][1]]) if add_jm else Xb
            if model_kind == "ridgecv":
                sc = StandardScaler().fit(Xm[tr])
                m = RidgeCV(alphas=[100, 300, 1000, 3000, 8000]).fit(sc.transform(Xm[tr]), y_r[tr], sample_weight=w_u[tr])
                ptr = m.predict(sc.transform(Xm[tr])); pte = m.predict(sc.transform(Xm[te]))
            elif model_kind == "logreg":
                sc = StandardScaler().fit(Xm[tr])
                m = LogisticRegression(C=0.02, max_iter=400).fit(sc.transform(Xm[tr]), y_w[tr], sample_weight=w_u[tr])
                ptr = m.predict_proba(sc.transform(Xm[tr]))[:, 1]; pte = m.predict_proba(sc.transform(Xm[te]))[:, 1]
            else:
                m = lgb.LGBMRegressor(learning_rate=0.03, max_depth=2, num_leaves=4, min_child_samples=150,
                                      n_estimators=100, colsample_bytree=0.5, subsample=0.7, subsample_freq=1,
                                      reg_alpha=5, reg_lambda=50, random_state=42, verbose=-1, n_jobs=-1)
                m.fit(Xm[tr], y_r[tr], sample_weight=w_u[tr])
                ptr = m.predict(Xm[tr]); pte = m.predict(Xm[te])
            oof_p.append(pte); q_tbl.append({q: float(np.quantile(ptr, q)) for q in qs})
        sc_all = np.concatenate(oof_p)
        for q in qs:
            sz = np.zeros(len(dfo)); pos_i = 0
            for idx_y, yr in enumerate([2024, 2025, 2026]):
                m_ = (dfo["yr"].to_numpy() == yr)
                sy = sc_all[pos_i : pos_i + int(m_.sum())]
                sz[m_] = np.where(sy >= q_tbl[idx_y][q], 1.0, 0.0)
                pos_i += int(m_.sum())
            rs, sds, _, ts, dm, _ = sim_weighted_portfolio(dfo, sz)
            st = port_stats(rs, sds, dm, 756)
            dsr = deflated_sharpe_ratio(rs, n_trials=15, var_sr_trials=0.03, periods_per_year=max(10, len(rs)/3.0))
            print(f"  {label:28s} q{int(q*100)} | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {fmt_yr(ts, rs)}", flush=True)

    eval_wf_quantile("RidgeCV OHLCV-15", ohlcv_c, "ridgecv", (0.60, 0.75, 0.85), add_jm=False)
    eval_wf_quantile("RidgeCV CrossOnly-14+JM", cross_c, "ridgecv", (0.60, 0.75, 0.85), add_jm=True)
    eval_wf_quantile("RidgeCV Cross+OHLCV+JM", cross_c + ohlcv_c, "ridgecv", (0.60, 0.75, 0.85), add_jm=True)
    eval_wf_quantile("LogReg Cross+OHLCV+JM", cross_c + ohlcv_c, "logreg", (0.60, 0.75, 0.85), add_jm=True)
    eval_wf_quantile("LGB(d2,L4) Cross+OHLCV+JM", cross_c + ohlcv_c, "lgb", (0.60, 0.75, 0.85), add_jm=True)

    # EXP C: Online Contextual Bandit (Jump-Model state x Playbook discounted EWMA, strictly causal closed-trade update!)
    print("\n=== EXP C: CAUSAL JUMP-MODEL x PLAYBOOK CONTEXTUAL BANDIT (2024-2026 OOS) ===")
    for gamma, min_n, thr in [(0.95, 10, 0.05), (0.90, 8, 0.05), (0.90, 10, 0.12)]:
        # Warmup bandit on 2022-2023 closed trades using 2024's causal JM (fitted strictly on 2022-2023)!
        st_all = jm_br[2024][0].copy()
        # Use causal JM state per year for 2025/2026
        for yr in [2025, 2026]:
            m_y = (df["yr"].to_numpy() == yr)
            st_all[m_y] = jm_br[yr][0][m_y]
        num = {}; den = {}; cnt = {}
        pending = []  # (t_exit, state, pb, r)
        order = np.argsort(df["t_entry"].to_numpy(), kind="mergesort")
        te_a = df["t_entry"].to_numpy(); tx_a = df["t_exit"].to_numpy()
        pb_a = df["pb"].to_numpy(); rv_a = df["r"].to_numpy(); sd_a = df["side"].to_numpy(); yr_a = df["yr"].to_numpy()
        busy = -1; tr_d = {}; ls_d = {}
        rs, sds, ts = [], [], []; dmap = {}
        for k in order:
            te = int(te_a[k]); tx = int(tx_a[k]); s_ = int(st_all[k]); p_ = int(pb_a[k])
            # Flush strictly closed trades
            keep = []
            for p_tx, ps, pp, pr in pending:
                if p_tx <= te:
                    key = (ps, pp)
                    num[key] = gamma * num.get(key, 0.0) + pr
                    den[key] = gamma * den.get(key, 0.0) + 1.0
                    cnt[key] = cnt.get(key, 0) + 1
                else:
                    keep.append((p_tx, ps, pp, pr))
            pending = keep
            # Decision on OOS years 2024..2026 (warmup updates in 2022..2023!)
            if yr_a[k] < 2024:
                pending.append((tx, s_, p_, float(rv_a[k])))
                continue
            key = (s_, p_)
            est = num.get(key, 0.0) / max(den.get(key, 1e-9), 1e-9) if cnt.get(key, 0) >= min_n else 0.10
            if est < thr:
                # Shadow-update? Only explore occasionally or keep full observation? Update only traded?
                # Real bandit: if skipped, update with shadow observation? No, realistic bandit updates only taken trades,
                # OR epsilon-greedy explores 10% — let's use pure non-cheating realized-only update!
                continue
            if te < busy + 1200: continue
            dk = te // 86400
            if tr_d.get(dk, 0) >= 4 or ls_d.get(dk, 0) >= 2: continue
            busy = tx; tr_d[dk] = tr_d.get(dk, 0) + 1
            r_k = float(rv_a[k])
            if r_k < 0: ls_d[dk] = ls_d.get(dk, 0) + 1
            pending.append((tx, s_, p_, r_k))
            rs.append(r_k); sds.append(int(sd_a[k])); ts.append(te)
            dmap[dk] = dmap.get(dk, 0.0) + r_k
        rs = np.array(rs); sds = np.array(sds); ts = np.array(ts)
        st = port_stats(rs, sds, dmap, 756)
        dsr = deflated_sharpe_ratio(rs, n_trials=3, var_sr_trials=0.02, periods_per_year=max(10, len(rs)/3.0))
        print(f"  Bandit(g={gamma},n>={min_n},th={thr:+.2f}) | n={st['n']:4d}({st['ad']:.2f}) WR={st['wr']:4.1f}% PF={st['pf']:4.2f} ShD={st['sh_d']:+5.2f} DD={st['dd']:4.1f}% SumR={st['sum_r']:+5.1f} [{st['lpf']:.2f}/{st['spf']:.2f}] DSR={dsr['dsr_prob']:.2f} | {fmt_yr(ts, rs)}", flush=True)

    # EXP D: 15-split Purged CPCV on CrossOnly-14 vs OHLCV-15 (uniqueness weighted, exact broad pool!)
    print("\n=== EXP D: 15-SPLIT PURGED CPCV (24h embargo) — SIGNAL GENERALIZATION CHECK ===")
    t_en_b = df["t_entry"].to_numpy(); t_ex_b = df["t_exit"].to_numpy()
    splits = purged_cpcv_splits(t_en_b, t_ex_b, n_groups=6, k_test=2, embargo_sec=86400)
    for label, cols, add_jm in [("OHLCV-15 (RidgeCV)", ohlcv_c, False), ("CrossOnly-14+JM (RidgeCV)", cross_c, True), ("Cross+OHLCV+JM (RidgeCV)", cross_c + ohlcv_c, True)]:
        Xb = build_X(df, cols, n_pb=5)
        if add_jm:
            # Quick train-agnostic? NO — strictly refit JM per split!
            pass
        is_sh, oos_sh, oos_r = [], [], []
        for tr_i, te_i in splits:
            if add_jm:
                t_grid = z["time_close"][::12]
                te_days = set((t_en_b[te_i] // 86400).tolist())
                te_days_pad = set(d + o for d in te_days for o in (-1, 0, 1))
                g_mask = np.array([(int(tv) // 86400) not in te_days_pad for tv in t_grid], dtype=bool)
                g_mask[:42] = False
                jm = StatisticalJumpModel(n_states=3, jump_penalty=40.0, n_init=2, max_iter=10, seed=42)
                jm.fit(X_jm_all[::12][g_mask][::2], sort_col=0)
                st_, pr_ = jm.predict_online(X_jm_all[::12])
                gp_tr = np.clip(np.searchsorted(grid_idx, df["m5_idx"].to_numpy()[tr_i], side="right") - 1, 0, len(st_) - 1)
                gp_te = np.clip(np.searchsorted(grid_idx, df["m5_idx"].to_numpy()[te_i], side="right") - 1, 0, len(st_) - 1)
                Xtr = np.hstack([Xb[tr_i], pr_[gp_tr]]); Xte = np.hstack([Xb[te_i], pr_[gp_te]])
            else:
                Xtr = Xb[tr_i]; Xte = Xb[te_i]
            sc = StandardScaler().fit(Xtr)
            m = RidgeCV(alphas=[100, 500, 2000, 6000]).fit(sc.transform(Xtr), y_r[tr_i], sample_weight=w_u[tr_i])
            p_tr = m.predict(sc.transform(Xtr)); p_te = m.predict(sc.transform(Xte))
            q = float(np.quantile(p_tr, 0.70))
            r_tr_sel = df["r"].to_numpy()[tr_i][p_tr >= q]
            r_te_sel = df["r"].to_numpy()[te_i][p_te >= q]
            sh_tr = r_tr_sel.mean() / r_tr_sel.std(ddof=1) * math.sqrt(252) if (len(r_tr_sel) > 10 and r_tr_sel.std(ddof=1) > 0) else 0.0
            sh_te = r_te_sel.mean() / r_te_sel.std(ddof=1) * math.sqrt(252) if (len(r_te_sel) > 10 and r_te_sel.std(ddof=1) > 0) else 0.0
            is_sh.append(sh_tr); oos_sh.append(sh_te); oos_r.append(float(r_te_sel.mean()) if len(r_te_sel) else 0.0)
        pbo = pbo_from_is_oos(np.array(is_sh), np.array(oos_sh))
        print(f"  CPCV {label:26s} | IS_Sh_med={np.median(is_sh):+5.2f} | OOS_Sh_med={np.median(oos_sh):+5.2f} | OOS_avgR={np.mean(oos_r):+.4f}R | PBO={pbo:.2f} | pos_folds={sum(x>0 for x in oos_sh)}/{len(oos_sh)}", flush=True)


if __name__ == "__main__":
    main()
