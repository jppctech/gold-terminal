"""Final 5-year check of the 3 clean Pure-3R/Lock + H4 EMA50 candidates & export Studio-window reference trades."""
from datetime import datetime, timezone
import json
from pathlib import Path
import math
import numpy as np
from test_5year_regime import run_f6_on_stream

DATA_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR = Path(__file__).resolve().parent / "outputs"


def run_detailed(t_utc, op, hi, lo, cl, vol, sp_usd, mode="rimm", use_lock=False, use_h4=True,
                 sp_floor=0.16, slip=0.05, comm_s=0.035, risk_pct=0.5, export_after=0, label=""):
    n = len(t_utc)
    hm_vw = [h in (7, 8, 13, 14, 15, 16, 17) for h in range(24)]
    hm_bo = [h in (13, 14, 15, 16, 17) for h in range(24)]
    a21 = 2.0 / 22.0; a50 = 2.0 / 51.0; a288 = 2.0 / 289.0

    prev_s5 = -1; o5 = h5 = l5 = c5 = np.nan
    po5 = ph5 = pl5 = pc5 = np.nan; co5 = ch5 = cl5 = cc5 = np.nan
    m5_prev_c = np.nan; s5_atr = []; s5_atr288 = []; m5_atr = m5_atr288 = np.nan
    hist5_h = []; hist5_l = []; sw_hi = sw_lo = np.nan

    prev_s15 = -1; h15 = l15 = c15 = np.nan
    m15_prev_c = m15_prev_h = m15_prev_l = np.nan
    s15_e21, s15_e50, s15_atr, s15_pdm, s15_mdm, s15_dx = [], [], [], [], [], []
    m15_e21 = m15_e50 = m15_atr = m15_pdm = m15_mdm = m15_adx = m15_pdi = m15_mdi = np.nan

    prev_s30 = -1; c30 = np.nan; s30_e21, s30_e50 = [], []; m30_e21 = m30_e50 = np.nan
    prev_sh4 = -1; c_h4 = np.nan; s_h4 = []; h4_e50 = np.nan
    cur_day = -1; pv_d = v_d = 0.0; vwap = np.nan

    eq = 10000.0
    pos = 0; entry = 0.0; qty = 0.0; sl = 0.0; tp = 0.0; sld = 0.0
    e_idx = 0; e_time = 0; e_comm = 0.0; e_yr = 0; e_ym = 0; e_hr = 0; e_setup = ""; e_day = 0; lock_st = 0
    pend_close = None; pend_entry = None
    armed_d = 0; armed_setup = ""; armed_exp = -1; armed_dist = 0.0
    armed_tgt = 0.0; armed_hit = False; armed_slref = 0.0
    tr_d = 0; ls_d = 0; last_ex = -999999
    trades = []; tr_days = {}; active_days = set(); day_cache = {}
    eq_start_export = None

    for i in range(n):
        ti = int(t_utc[i])
        day_e = ti // 86400
        info = day_cache.get(day_e)
        if info is None:
            dt = datetime.fromtimestamp(day_e * 86400, tz=timezone.utc)
            info = (dt.year, dt.year * 100 + dt.month, dt.year * 10000 + dt.month * 100 + dt.day, ((day_e + 4) % 7) + 1)
            day_cache[day_e] = info
        yr, ym, dk, dw = info
        sec_in_d = ti - day_e * 86400
        h = sec_in_d // 3600; m = (sec_in_d % 3600) // 60; umin = h * 60 + m
        oi = float(op[i]); hi_ = float(hi[i]); lo_ = float(lo[i]); ci = float(cl[i]); vi = float(vol[i])
        sp = float(sp_usd[i])
        if sp < sp_floor: sp = sp_floor

        if dk != cur_day:
            cur_day = dk; pv_d = 0.0; v_d = 0.0; tr_d = 0; ls_d = 0; armed_d = 0
        if (hm_vw[h] or hm_bo[h]) and dw in (2, 3, 4, 5, 6):
            active_days.add(dk)

        s5 = dk * 1000 + h * 12 + (m // 5)
        new5 = False
        if prev_s5 != -1 and s5 != prev_s5:
            new5 = True
            po5, ph5, pl5, pc5 = co5, ch5, cl5, cc5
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

        if pend_close is not None and pos != 0:
            ex = (oi - slip) if pos == 1 else (oi + sp + slip)
            pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
            eq += pnl
            if e_time >= export_after:
                trades.append(dict(yr=e_yr, ym=e_ym, dk=e_day, hr=e_hr, side=pos, setup=e_setup,
                                   entry_time=e_time, exit_time=ti, entry_price=round(entry,2),
                                   exit_price=round(ex,2), sl_dist=round(sld,2), qty=round(qty,4),
                                   pnl=round(pnl,2), r=round(pnl/(sld*qty),4), reason=pend_close))
                tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
            if pnl < 0: ls_d += 1
            pos = 0; pend_close = None; last_ex = i
        if pend_entry is not None:
            sd, stp, dist_h = pend_entry; pend_entry = None
            if pos == 0:
                ex = (oi + sp + slip) if sd == 1 else (oi - slip)
                dist = max(dist_h, 8.0 * sp, ex * 0.0005)
                dist = min(dist, ex * 0.006)
                base_eq = eq if export_after == 0 else (eq if eq_start_export is not None else 10000.0)
                q = (eq * (risk_pct / 100.0)) / dist
                pos = sd; entry = ex; qty = q; sld = dist
                sl = ex - sd * dist; tp = ex + sd * dist * 3.0
                e_idx = i; e_time = ti; e_comm = q * comm_s; e_yr = yr; e_ym = ym; e_day = dk; e_hr = h; e_setup = stp; lock_st = 0; tr_d += 1
        if pos != 0:
            hit = None; reason = ""
            if pos == 1:
                if oi <= sl: hit = oi; reason = "SL" if lock_st == 0 else f"L{lock_st}"
                elif oi >= tp: hit = oi; reason = "TP"
                elif lo_ <= sl: hit = sl; reason = "SL" if lock_st == 0 else f"L{lock_st}"
                elif hi_ >= tp: hit = tp; reason = "TP"
            else:
                slb = sl - sp; tpb = tp - sp
                if oi >= slb: hit = oi; reason = "SL" if lock_st == 0 else f"L{lock_st}"
                elif oi <= tpb: hit = oi; reason = "TP"
                elif hi_ >= slb: hit = slb; reason = "SL" if lock_st == 0 else f"L{lock_st}"
                elif lo_ <= tpb: hit = tpb; reason = "TP"
            if hit is not None:
                ex = (hit - slip) if pos == 1 else (hit + sp + slip)
                pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
                eq += pnl
                if e_time >= export_after:
                    trades.append(dict(yr=e_yr, ym=e_ym, dk=e_day, hr=e_hr, side=pos, setup=e_setup,
                                       entry_time=e_time, exit_time=ti, entry_price=round(entry,2),
                                       exit_price=round(ex,2), sl_dist=round(sld,2), qty=round(qty,4),
                                       pnl=round(pnl,2), r=round(pnl/(sld*qty),4), reason=reason))
                    tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
                if pnl < 0: ls_d += 1
                pos = 0; last_ex = i; continue
            if umin >= 19 * 60 + 45 or (dw == 6 and umin >= 19 * 60 + 15) or (i - e_idx >= 480):
                pend_close = "EOD"
            elif use_lock:
                rn = pos * (ci - entry) / sld
                if lock_st < 2 and rn >= 2.30:
                    ns = entry + pos * sld * 1.25
                    if pos * (ci - ns) > 0: sl = ns; lock_st = 2
                elif lock_st < 1 and rn >= 1.60:
                    ns = entry + pos * sld * 0.10
                    if pos * (ci - ns) > 0: sl = ns; lock_st = 1
            armed_d = 0; continue

        if armed_d != 0 and (i > armed_exp or umin >= 19 * 60 + 30 or (dw == 6 and umin >= 15 * 60)):
            armed_d = 0
        can = (hm_vw[h] or hm_bo[h]) and dw in (2,3,4,5,6) and umin < 19*60+30 and not (dw == 6 and umin >= 15*60) and tr_d < 4 and ls_d < 2 and (i - last_ex) >= 20
        if not can: armed_d = 0; continue

        if new5 and not (math.isnan(m5_atr) or m5_atr <= 0 or math.isnan(ph5) or math.isnan(m15_e50) or math.isnan(m30_e50) or math.isnan(m15_adx)):
            rng = ch5 - cl5
            vol_ok = rng > 0 and rng <= 2.8 * m5_atr and sp <= 0.15 * m5_atr
            if vol_ok and not math.isnan(m5_atr288) and m5_atr288 > 0 and (m5_atr / m5_atr288) > 2.4:
                vol_ok = False
            if vol_ok and m15_adx < 26.0:
                up_ok = (m15_e21 > m15_e50) and (m30_e21 > m30_e50) and (m15_pdi > m15_mdi)
                dn_ok = (m15_e21 < m15_e50) and (m30_e21 < m30_e50) and (m15_mdi > m15_pdi)
                if use_h4 and not math.isnan(h4_e50):
                    up_ok = up_ok and (cc5 > h4_e50)
                    dn_ok = dn_ok and (cc5 < h4_e50)
                sig_d = 0; sig_s = ""; sig_dist = 0.0; sig_slref = 0.0
                if hm_vw[h]:
                    if up_ok and cc5 > vwap and pl5 <= vwap + 0.35 * m5_atr and cc5 > co5 and cc5 > ph5:
                        sig_d = 1; sig_s = "VWAP"; sig_slref = min(cl5, pl5) - 0.2 * m5_atr; sig_dist = max(1.6 * m5_atr, cc5 - sig_slref)
                    elif dn_ok and cc5 < vwap and ph5 >= vwap - 0.35 * m5_atr and cc5 < co5 and cc5 < pl5:
                        sig_d = -1; sig_s = "VWAP"; sig_slref = max(ch5, ph5) + 0.2 * m5_atr; sig_dist = max(1.6 * m5_atr, sig_slref - cc5)
                if sig_d == 0 and hm_bo[h] and not math.isnan(sw_hi):
                    if up_ok and cc5 > sw_hi and cc5 > co5 and (cc5 - cl5) / rng >= 0.60:
                        sig_d = 1; sig_s = "BO12"; sig_dist = 1.8 * m5_atr; sig_slref = cc5 - sig_dist
                    elif dn_ok and cc5 < sw_lo and cc5 < co5 and (ch5 - cc5) / rng >= 0.60:
                        sig_d = -1; sig_s = "BO12"; sig_dist = 1.8 * m5_atr; sig_slref = cc5 + sig_dist
                if sig_d != 0:
                    armed_d = sig_d; armed_setup = sig_s; armed_exp = i + 8
                    armed_dist = sig_dist; armed_slref = sig_slref
                    armed_tgt = cc5 - sig_d * 0.20 * rng; armed_hit = False

        if armed_d != 0 and i <= armed_exp and pend_entry is None:
            if armed_d * (ci - armed_slref) <= 0: armed_d = 0
            else:
                if (armed_d == 1 and lo_ <= armed_tgt) or (armed_d == -1 and hi_ >= armed_tgt):
                    armed_hit = True
                if armed_hit:
                    if mode == "rimm":
                        trig = (armed_d == 1 and ci > oi) or (armed_d == -1 and ci < oi)
                    else:
                        trig = (armed_d == 1 and ci > oi and ci > float(hi[i - 1])) or (armed_d == -1 and ci < oi and ci < float(lo[i - 1]))
                    if trig:
                        pend_entry = (armed_d, armed_setup, max(armed_dist * 0.80, abs(ci - armed_slref))); armed_d = 0

    pa = np.array([x["pnl"] for x in trades]); ra = np.array([x["r"] for x in trades]); sa = np.array([x["side"] for x in trades])
    gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum(); pf = gp / max(gl, 1e-9)
    aw = pa[pa > 0].mean() if (pa > 0).any() else 0; al = -pa[pa < 0].mean() if (pa < 0).any() else 1
    eqc = np.concatenate(([10000.0], 10000.0 + np.cumsum(pa)))
    dd = ((np.maximum.accumulate(eqc) - eqc) / np.maximum.accumulate(eqc) * 100).max()
    na = max(1, len(active_days)); rd = np.zeros(na); ce = 10000.0
    for k, dp in enumerate(list(tr_days.values())[:na]):
        rd[k] = dp / max(ce, 1.0); ce += dp
    sh = rd.mean() / rd.std(ddof=1) * math.sqrt(252) if (na > 1 and rd.std(ddof=1) > 0) else 0
    sh_t = ra.mean() / ra.std(ddof=1) * math.sqrt(min(252, len(ra))) if (len(ra) >= 2 and ra.std(ddof=1) > 0) else 0
    lpf = pa[(sa==1)&(pa>0)].sum() / max(1e-9, -pa[(sa==1)&(pa<0)].sum())
    spf = pa[(sa==-1)&(pa>0)].sum() / max(1e-9, -pa[(sa==-1)&(pa<0)].sum())
    max_cl = c = 0
    for p in pa:
        if p < 0: c += 1; max_cl = max(max_cl, c)
        else: c = 0
    yrs = {}
    for tr in trades:
        yrs.setdefault(tr["yr"], []).append(tr["r"])
    yr_str = " ".join(f"{y}({len(v)},{sum(v):+.1f}R)" for y, v in sorted(yrs.items()))
    print(f"{label:38s} | n={len(pa):3d} ({len(pa)/max(1,len(tr_days)):.2f}/ad) WR={(pa>0).mean()*100:4.1f}% PF={pf:4.2f} Pay={aw/al:.2f} ShD={sh:+5.2f} ShT={sh_t:+5.2f} DD={dd:4.1f}% CL={max_cl} [L:{lpf:.2f}/S:{spf:.2f}] Net={pa.sum()/100:+6.1f}% | {yr_str}", flush=True)
    return trades


def main():
    z1 = np.load(DATA_DIR / "M1_2022_2024.npz")
    z2 = np.load(DATA_DIR / "M1.npz")
    t = np.concatenate([z1["time_utc_eu"], z2["time_utc_eu"]])
    op = np.concatenate([z1["open"], z2["open"]])
    hi = np.concatenate([z1["high"], z2["high"]])
    lo = np.concatenate([z1["low"], z2["low"]])
    cl = np.concatenate([z1["close"], z2["close"]])
    vol = np.maximum(1.0, np.concatenate([z1["tick_volume"], z2["tick_volume"]]).astype(np.float64))
    sp = np.concatenate([z1["spread"], z2["spread"]]).astype(np.float64) * 0.01

    print("=== 5-YEAR (2022-2026) FINAL PRODUCTION CANDIDATE CHECK (1,745,627 M1 bars) ===")
    print("At 0.50% risk/trade (real MT5 $0.16 spread floor + $0.10 slip + $0.07 comm RT):")
    t_a = run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=False, use_h4=True, risk_pct=0.5, label="A: rimm20 Pure3R + H4_E50 (0.5%)")
    t_b = run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=True,  use_h4=True, risk_pct=0.5, label="B: rimm20 Lock   + H4_E50 (0.5%)")
    t_c = run_detailed(t, op, hi, lo, cl, vol, sp, mode="prev", use_lock=False, use_h4=True, risk_pct=0.5, label="C: prev20 Pure3R + H4_E50 (0.5%)")
    t_d = run_detailed(t, op, hi, lo, cl, vol, sp, mode="prev", use_lock=True,  use_h4=True, risk_pct=0.5, label="D: prev20 Lock   + H4_E50 (0.5%)")
    t_e = run_detailed(t, op, hi, lo, cl, vol, sp, mode="prev", use_lock=False, use_h4=False, risk_pct=0.5, label="E: F2 prev20 Pure3R noH4  (0.5%)")

    print("\n=== COST STRESS TEST ON WINNER CANDIDATE (A: rimm20 Pure3R + H4_E50, 0.5% risk) ===")
    run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=False, use_h4=True, sp_floor=0.25, slip=0.05, comm_s=0.035, risk_pct=0.5, label="Stress: $0.25 sp + $0.10 slip + $0.07")
    run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=False, use_h4=True, sp_floor=0.35, slip=0.08, comm_s=0.05,  risk_pct=0.5, label="Stress: $0.35 sp + $0.16 slip + $0.10")
    run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=False, use_h4=True, sp_floor=0.50, slip=0.10, comm_s=0.05,  risk_pct=0.5, label="Stress: $0.50 sp + $0.20 slip + $0.10")

    print("\n=== 1.00% RISK CHECK ON CANDIDATE A & B ===")
    run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=False, use_h4=True, risk_pct=1.0, label="A @ 1.0% risk")
    run_detailed(t, op, hi, lo, cl, vol, sp, mode="rimm", use_lock=True,  use_h4=True, risk_pct=1.0, label="B @ 1.0% risk")

    # Export A's trades & 2026-07-14..2026-12-18 slice summary
    te_start = int(datetime(2026, 7, 14, 6, 33, tzinfo=timezone.utc).timestamp())
    sub_te = [x for x in t_a if x["entry_time"] >= te_start]
    pa = np.array([x["pnl"] for x in sub_te])
    gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
    print(f"\nCandidate A specifically on 2026-07-14..2026-12-18: n={len(sub_te)} WR={(pa>0).mean()*100:.1f}% PF={gp/max(gl,1e-9):.2f} R={sum(x['r'] for x in sub_te):+.2f}R")
    sub_te_b = [x for x in t_b if x["entry_time"] >= te_start]
    pb = np.array([x["pnl"] for x in sub_te_b])
    print(f"Candidate B specifically on 2026-07-14..2026-12-18: n={len(sub_te_b)} WR={(pb>0).mean()*100:.1f}% PF={pb[pb>0].sum()/max(-pb[pb<0].sum(),1e-9):.2f} R={sum(x['r'] for x in sub_te_b):+.2f}R")

    # Breakdown of Candidate A by hour and setup across 5 full years
    print("\n=== CANDIDATE A: 5-YEAR HOUR & SETUP BREAKDOWN ===")
    for h in sorted(set(x["hr"] for x in t_a)):
        sub = [x for x in t_a if x["hr"] == h]
        ph = np.array([x["pnl"] for x in sub])
        print(f"  UTC {h:02d}: n={len(sub):3d} WR={(ph>0).mean()*100:5.1f}% PF={ph[ph>0].sum()/max(-ph[ph<0].sum(),1e-9):4.2f} SumR={sum(x['r'] for x in sub):+6.2f}R")
    for st in ("VWAP", "BO12"):
        sub = [x for x in t_a if x["setup"] == st]
        ps = np.array([x["pnl"] for x in sub])
        print(f"  Setup {st:4s}: n={len(sub):3d} WR={(ps>0).mean()*100:5.1f}% PF={ps[ps>0].sum()/max(-ps[ps<0].sum(),1e-9):4.2f} SumR={sum(x['r'] for x in sub):+6.2f}R")
    rsn = {}
    for x in t_a: rsn[x["reason"]] = rsn.get(x["reason"], 0) + 1
    print("  Reasons:", rsn)

    # Monthly PnL of Candidate A (last 18 months + summary across 60 months)
    ym_r = {}
    for x in t_a: ym_r.setdefault(x["ym"], []).append(x["r"])
    pos_m = sum(1 for v in ym_r.values() if sum(v) > 0)
    print(f"  Positive months: {pos_m}/{len(ym_r)} ({pos_m/len(ym_r)*100:.1f}%)")
    print("  2025-2026 months:", " ".join(f"{k}({len(v)},{sum(v):+.1f}R)" for k, v in sorted(ym_r.items()) if k >= 202501))

    with open(OUT_DIR / "final_5year_candidate_a.json", "w") as f:
        json.dump(t_a, f, indent=2)
    print(f"Saved {OUT_DIR / 'final_5year_candidate_a.json'}")


if __name__ == "__main__":
    main()
