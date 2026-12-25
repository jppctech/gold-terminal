"""Phase 4 Deep Structural Discovery (STRICTLY Train + Validation; Test LOCKED!).
Tests structural hypotheses:
1. Early-Trend (ADX ceiling / rising ADX) vs Exhausted Trend across multiple archetypes.
2. Daily VWAP + M15/M30/H1 alignment + Volatility Expansion (ATR/24h_ATR).
3. M5/M15 Opening Range Breakouts (London 07:00, NY 13:00/13:30, Shanghai 01:00) & Pullback-Retests.
4. Combined multi-setup engines (e.g., VWAP PB + M5 BO + M5 Displacement) with M1 sniper timing.
5. Also checks 2025-Q1..Q4 & 2026-Q1..Q2 consistency (regime stability!).
"""
import math
import numpy as np
from features import load_cache


def seq_ema(x, length):
    out = np.full(len(x), np.nan)
    a = 2.0 / (length + 1.0)
    s = []; p = np.nan
    for k, v in enumerate(x):
        if np.isnan(v): continue
        if np.isnan(p):
            s.append(v)
            if len(s) >= length: p = sum(s) / length; out[k] = p
        else:
            p = a * v + (1.0 - a) * p; out[k] = p
    return out


def seq_rma(x, length):
    out = np.full(len(x), np.nan)
    s = []; p = np.nan
    for k, v in enumerate(x):
        if np.isnan(v): continue
        if np.isnan(p):
            s.append(v)
            if len(s) >= length: p = sum(s) / length; out[k] = p
        else:
            p = (p * (length - 1) + v) / length; out[k] = p
    return out


def seq_rsi(x, length):
    out = np.full(len(x), np.nan)
    gu = gd = np.nan; su, sd = [], []
    for k in range(1, len(x)):
        if np.isnan(x[k]) or np.isnan(x[k - 1]): continue
        chg = x[k] - x[k - 1]
        u = chg if chg > 0 else 0.0; d = -chg if chg < 0 else 0.0
        if np.isnan(gu):
            su.append(u); sd.append(d)
            if len(su) >= length:
                gu = sum(su) / length; gd = sum(sd) / length
                out[k] = 50.0 if (gu == 0 and gd == 0) else (100.0 if gd == 0 else 100.0 - 100.0 / (1 + gu / gd))
        else:
            gu = (gu * (length - 1) + u) / length; gd = (gd * (length - 1) + d) / length
            out[k] = 50.0 if (gu == 0 and gd == 0) else (100.0 if gd == 0 else 100.0 - 100.0 / (1 + gu / gd))
    return out


def main():
    md = load_cache("utc_eu")
    # Also compute true-causal higher-timeframe EMAs/DI directly from closed M15 sequence (M30=2x, H1=4x!)
    m15_idx = np.where(md.m15_is_new)[0]
    m15_c = md.m15_c[m15_idx]
    m15_h = md.m15_h[m15_idx]
    m15_l = md.m15_l[m15_idx]
    m15_adx = md.m15_adx14[m15_idx]
    m15_pdi = md.m15_pdi14[m15_idx]
    m15_mdi = md.m15_mdi14[m15_idx]

    e42 = seq_ema(m15_c, 42)     # ~M30 EMA21
    e100 = seq_ema(m15_c, 100)   # ~M30 EMA50
    e200 = seq_ema(m15_c, 200)   # ~H1 EMA50
    e400 = seq_ema(m15_c, 400)   # ~H1 EMA100 / M30 EMA200
    # M15 ADX slope (3 bars ago)
    adx_slope = np.full(len(m15_adx), np.nan)
    adx_slope[3:] = m15_adx[3:] - m15_adx[:-3]

    # Map causal M15 sequence arrays to M1 index
    m15_pos = np.searchsorted(m15_idx, np.arange(md.n), side="right") - 1
    p15 = np.maximum(m15_pos, 0)
    m30_e21 = np.where(m15_pos >= 0, e42[p15], np.nan)
    m30_e50 = np.where(m15_pos >= 0, e100[p15], np.nan)
    h1_e50 = np.where(m15_pos >= 0, e200[p15], np.nan)
    h1_e100 = np.where(m15_pos >= 0, e400[p15], np.nan)
    adx15_slp = np.where(m15_pos >= 0, adx_slope[p15], np.nan)

    # Also build exact causal M30 bars from M15 pairs (strictly closed every 30m!)
    m30_e21_real = np.full(md.n, np.nan)
    m30_e50_real = np.full(md.n, np.nan)
    m30_pdi_real = np.full(md.n, np.nan)
    m30_mdi_real = np.full(md.n, np.nan)
    m30_adx_real = np.full(md.n, np.nan)
    m30_slot_arr = md.day_key * 100 + md.hour_utc * 2 + (md.minute_utc // 30)
    prev_s30 = -1
    o30 = h30 = l30 = c30 = np.nan; pc30 = ph30 = pl30 = np.nan
    s30_e21, s30_e50, s30_atr, s30_pdm, s30_mdm, s30_dx = [], [], [], [], [], []
    ce21 = ce50 = catr = cpdm = cmdm = cadx = cpdi = cmdi = np.nan
    for i in range(md.n):
        sl = int(m30_slot_arr[i])
        if prev_s30 != -1 and sl != prev_s30:
            if math.isnan(pc30):
                tr = h30 - l30; pdm = 0.0; mdm = 0.0
            else:
                tr = max(h30 - l30, abs(h30 - pc30), abs(l30 - pc30))
                up = h30 - ph30; dn = pl30 - l30
                pdm = up if (up > dn and up > 0) else 0.0
                mdm = dn if (dn > up and dn > 0) else 0.0
            def _e(p, x, L, b):
                if math.isnan(p):
                    b.append(x)
                    return sum(b)/L if len(b) >= L else np.nan
                return (2/(L+1))*x + (1-2/(L+1))*p
            def _r(p, x, L, b):
                if math.isnan(p):
                    b.append(x)
                    return sum(b)/L if len(b) >= L else np.nan
                return (p*(L-1)+x)/L
            ce21 = _e(ce21, c30, 21, s30_e21)
            ce50 = _e(ce50, c30, 50, s30_e50)
            catr = _r(catr, tr, 14, s30_atr)
            cpdm = _r(cpdm, pdm, 14, s30_pdm)
            cmdm = _r(cmdm, mdm, 14, s30_mdm)
            if not math.isnan(catr) and catr > 0 and not math.isnan(cpdm):
                cpdi = 100.0 * cpdm / catr; cmdi = 100.0 * cmdm / catr
                dx = 100.0 * abs(cpdi - cmdi) / (cpdi + cmdi) if (cpdi + cmdi) > 0 else 0.0
                cadx = _r(cadx, dx, 14, s30_dx)
            pc30, ph30, pl30 = c30, h30, l30
        if sl != prev_s30:
            prev_s30 = sl; o30 = md.open[i]; h30 = md.high[i]; l30 = md.low[i]; c30 = md.close[i]
        else:
            if md.high[i] > h30: h30 = md.high[i]
            if md.low[i] < l30: l30 = md.low[i]
            c30 = md.close[i]
        m30_e21_real[i] = ce21; m30_e50_real[i] = ce50
        m30_pdi_real[i] = cpdi; m30_mdi_real[i] = cmdi; m30_adx_real[i] = cadx

    # M5 RSI(5), M5 12-bar/20-bar Donchian, M5 3-bar/2-bar high/low, rolling prev day close
    m5_idx = np.where(md.m5_is_new)[0]
    m5_c_seq = md.m5_c[m5_idx]
    m5_h_seq = md.m5_h[m5_idx]
    m5_l_seq = md.m5_l[m5_idx]
    m5_rsi5_seq = seq_rsi(m5_c_seq, 5)
    m5_pos = np.searchsorted(m5_idx, np.arange(md.n), side="right") - 1
    p5 = np.maximum(m5_pos, 0)
    m5_rsi5 = np.where(m5_pos >= 0, m5_rsi5_seq[p5], np.nan)
    m5_rsi5_p = np.where(m5_pos >= 1, m5_rsi5_seq[np.maximum(m5_pos - 1, 0)], np.nan)

    # Precompute daily Opening Ranges (00-06:59 Asia already in md.ash/asl; also London 07:00-07:29, PreNY 11:00-12:59, NY30 13:00-13:29)
    # Build causal dict per day
    lon_or_hi = np.full(md.n, np.nan); lon_or_lo = np.full(md.n, np.nan)
    ny_or_hi = np.full(md.n, np.nan); ny_or_lo = np.full(md.n, np.nan)
    pny_hi = np.full(md.n, np.nan); pny_lo = np.full(md.n, np.nan)
    cd = -1; lh = -1e18; ll = 1e18; nh = -1e18; nl = 1e18; ph = -1e18; pl = 1e18
    for i in range(md.n):
        d = int(md.day_key[i]); um = int(md.hour_utc[i]) * 60 + int(md.minute_utc[i])
        if d != cd:
            cd = d; lh = -1e18; ll = 1e18; nh = -1e18; nl = 1e18; ph = -1e18; pl = 1e18
        if 7*60 <= um < 7*60+30:
            if md.high[i] > lh: lh = md.high[i]
            if md.low[i] < ll: ll = md.low[i]
        elif um >= 7*60+30 and lh > -1e17:
            lon_or_hi[i] = lh; lon_or_lo[i] = ll
        if 11*60 <= um < 13*60:
            if md.high[i] > ph: ph = md.high[i]
            if md.low[i] < pl: pl = md.low[i]
        elif um >= 13*60 and ph > -1e17:
            pny_hi[i] = ph; pny_lo[i] = pl
        if 13*60 <= um < 13*60+30:
            if md.high[i] > nh: nh = md.high[i]
            if md.low[i] < nl: nl = md.low[i]
        elif um >= 13*60+30 and nh > -1e17:
            ny_or_hi[i] = nh; ny_or_lo[i] = nl

    # Fast causal simulator supporting M1 sniper entry modes too!
    op = md.open; hi = md.high; lo = md.low; cl = md.close
    hr = md.hour_utc; mn = md.minute_utc; dow = md.dow_pine; dk = md.day_key
    sp_arr = md.eff_spread
    m5_new = md.m5_is_new; m15_new = md.m15_is_new
    m5_o = md.m5_o; m5_h = md.m5_h; m5_l = md.m5_l; m5_c = md.m5_c
    m5_po = md.m5_po; m5_ph = md.m5_ph; m5_pl = md.m5_pl; m5_pc = md.m5_pc
    m5_e9 = md.m5_ema9; m5_e21 = md.m5_ema21; m5_e50 = md.m5_ema50
    m5_atr = md.m5_atr14; m5_atr288 = md.m5_atr288_med; m5_rsi = md.m5_rsi14
    m5_sw6_hi = md.m5_sw6_hi; m5_sw6_lo = md.m5_sw6_lo
    m5_sw12_hi = md.m5_sw12_hi; m5_sw12_lo = md.m5_sw12_lo
    m15_o = md.m15_o; m15_h = md.m15_h; m15_l = md.m15_l; m15_c = md.m15_c
    m15_e21 = md.m15_ema21; m15_e50 = md.m15_ema50; m15_e150 = md.m15_ema150
    m15_atr = md.m15_atr14; m15_adx_a = md.m15_adx14; m15_pdi_a = md.m15_pdi14; m15_mdi_a = md.m15_mdi14
    m15_chop = md.m15_chop14; m15_ker = md.m15_ker10; m15_rsi = md.m15_rsi14
    vwap = md.vwap_d; pdh = md.pdh; pdl = md.pdl; ash = md.ash; asl = md.asl
    ema9_1 = md.ema9_1; ema21_1 = md.ema21_1

    def eval_strat(label, sig_fn, trigger="m5", allowed_hrs=None, rr=3.0, use_lock=False,
                   l1_t=1.6, l1_s=0.10, l2_t=2.3, l2_s=1.25,
                   max_tr_day=3, max_ls_day=2, cooldown=20, max_hold=480,
                   eod_min=19*60+45, fri_min=15*60, m1_mode="none", retrace=0.2, wait=8):
        hr_mask = np.ones(24, dtype=bool)
        if allowed_hrs is not None:
            hr_mask[:] = False
            for hh in allowed_hrs: hr_mask[hh] = True
        slip = 0.05; comm_s = 0.035
        res = []
        for s_name, s0, e0 in [("TR", 300, md.train_end), ("VA", md.train_end, md.val_end)]:
            eq = 10000.0
            pos = 0; entry = 0.0; qty = 0.0; sl = 0.0; tp = 0.0; sld = 0.0
            e_idx = 0; e_comm = 0.0; e_day = 0; lock_st = 0; pend_close = False; pend_entry = None
            armed_d = 0; armed_exp = -1; armed_dist = 0.0; armed_tgt = 0.0; armed_hit = False; armed_slref = 0.0
            cur_d = -1; tr_d = 0; ls_d = 0; last_ex = -999999
            pnls = []; rs = []; sides = []; tr_days = {}; active_days = set()
            for i in range(s0, e0):
                d = int(dk[i]); h = int(hr[i]); m = int(mn[i]); umin = h * 60 + m; dw = int(dow[i])
                if d != cur_d:
                    cur_d = d; tr_d = 0; ls_d = 0; armed_d = 0
                if hr_mask[h] and dw in (2,3,4,5,6): active_days.add(d)
                oi = op[i]; hi_ = hi[i]; lo_ = lo[i]; ci = cl[i]
                if pend_close and pos != 0:
                    sp = sp_arr[i]; ex = (oi - slip) if pos == 1 else (oi + sp + slip)
                    pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
                    eq += pnl; pnls.append(pnl); rs.append(pnl / (sld * qty)); sides.append(pos)
                    tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
                    if pnl < 0: ls_d += 1
                    pos = 0; pend_close = False; last_ex = i
                if pend_entry is not None:
                    sd, dist = pend_entry; pend_entry = None
                    if pos == 0:
                        sp = sp_arr[i]; ex = (oi + sp + slip) if sd == 1 else (oi - slip)
                        dist = max(dist, 8.0 * sp, ex * 0.0005)
                        q = (eq * 0.01) / dist
                        pos = sd; entry = ex; qty = q; sld = dist
                        sl = ex - sd * dist; tp = ex + sd * dist * rr
                        e_idx = i; e_comm = q * comm_s; e_day = d; lock_st = 0; tr_d += 1
                if pos != 0:
                    sp = sp_arr[i]; hit = None
                    if pos == 1:
                        if oi <= sl: hit = oi
                        elif oi >= tp: hit = oi
                        elif lo_ <= sl: hit = sl
                        elif hi_ >= tp: hit = tp
                    else:
                        slb = sl - sp; tpb = tp - sp
                        if oi >= slb: hit = oi
                        elif oi <= tpb: hit = oi
                        elif hi_ >= slb: hit = slb
                        elif lo_ <= tpb: hit = tpb
                    if hit is not None:
                        ex = (hit - slip) if pos == 1 else (hit + sp + slip)
                        pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
                        eq += pnl; pnls.append(pnl); rs.append(pnl / (sld * qty)); sides.append(pos)
                        tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
                        if pnl < 0: ls_d += 1
                        pos = 0; last_ex = i; continue
                    if umin >= eod_min or (dw == 6 and umin >= eod_min - 30) or (i - e_idx >= max_hold):
                        pend_close = True
                    elif use_lock:
                        rn = pos * (ci - entry) / sld
                        if lock_st < 2 and rn >= l2_t:
                            ns = entry + pos * sld * l2_s
                            if pos * (ci - ns) > 0: sl = ns; lock_st = 2
                        elif lock_st < 1 and rn >= l1_t:
                            ns = entry + pos * sld * l1_s
                            if pos * (ci - ns) > 0: sl = ns; lock_st = 1
                    armed_d = 0; continue
                can = hr_mask[h] and dw in (2,3,4,5,6) and umin < eod_min - 15 and not (dw == 6 and umin >= fri_min) and tr_d < max_tr_day and ls_d < max_ls_day and (i - last_ex) >= cooldown
                if not can:
                    armed_d = 0; continue
                if (m5_new[i] if trigger == "m5" else m15_new[i]):
                    sig = sig_fn(i)
                    if sig is not None:
                        sd, dist = sig
                        if m1_mode == "none":
                            pend_entry = (sd, dist); armed_d = 0
                        else:
                            armed_d = sd; armed_dist = dist; armed_exp = i + wait; armed_hit = False
                            rng = (m5_h[i] - m5_l[i]) if trigger == "m5" else (m15_h[i] - m15_l[i])
                            bc = m5_c[i] if trigger == "m5" else m15_c[i]
                            armed_tgt = bc - sd * retrace * rng
                            armed_slref = bc - sd * dist
                if armed_d != 0 and i <= armed_exp and pend_entry is None:
                    if armed_d * (ci - armed_slref) <= 0:
                        armed_d = 0
                    elif m1_mode == "retrace":
                        if (armed_d == 1 and lo_ <= armed_tgt) or (armed_d == -1 and hi_ >= armed_tgt):
                            armed_hit = True
                        if armed_hit and ((armed_d == 1 and ci > oi and ci > hi[i-1]) or (armed_d == -1 and ci < oi and ci < lo[i-1])):
                            pend_entry = (armed_d, max(armed_dist * 0.75, abs(ci - armed_slref))); armed_d = 0
                    elif m1_mode == "ema9":
                        e9 = ema9_1[i]
                        if not math.isnan(e9):
                            if (armed_d == 1 and lo_ <= e9 and ci > oi and ci > e9) or (armed_d == -1 and hi_ >= e9 and ci < oi and ci < e9):
                                pend_entry = (armed_d, max(armed_dist * 0.75, abs(ci - armed_slref))); armed_d = 0
                    elif m1_mode == "break_m1":
                        if (armed_d == 1 and ci > oi and ci > hi[i-1]) or (armed_d == -1 and ci < oi and ci < lo[i-1]):
                            pend_entry = (armed_d, armed_dist); armed_d = 0
            pa = np.array(pnls) if pnls else np.zeros(0)
            sa = np.array(sides) if sides else np.zeros(0)
            if len(pa) == 0:
                res.append(dict(n=0, ad=0, wr=0, pf=0, sh=0, dd=0, lpf=0, spf=0, net=0, pay=0)); continue
            gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
            pf = gp / gl if gl > 0 else 99.9
            aw = pa[pa > 0].mean() if (pa > 0).any() else 0
            al = -pa[pa < 0].mean() if (pa < 0).any() else 1
            eqc = np.concatenate(([10000.0], 10000.0 + np.cumsum(pa)))
            dd = ((np.maximum.accumulate(eqc) - eqc) / np.maximum.accumulate(eqc) * 100).max()
            na = max(1, len(active_days)); rd = np.zeros(na); ce = 10000.0
            for k, dp in enumerate(list(tr_days.values())[:na]):
                rd[k] = dp / max(ce, 1.0); ce += dp
            sh = (rd.mean() / rd.std(ddof=1) * math.sqrt(252)) if (na > 1 and rd.std(ddof=1) > 0) else 0
            lm = sa == 1; sm = sa == -1
            lpf = pa[lm & (pa > 0)].sum() / max(1e-9, -pa[lm & (pa < 0)].sum()) if lm.any() else 0
            spf = pa[sm & (pa > 0)].sum() / max(1e-9, -pa[sm & (pa < 0)].sum()) if sm.any() else 0
            res.append(dict(n=len(pa), ad=len(pa)/max(1,len(tr_days)), wr=(pa>0).mean()*100, pf=pf, sh=sh, dd=dd, lpf=min(lpf,9.99), spf=min(spf,9.99), net=pa.sum()/100, pay=aw/max(al,1e-9)))
        tr, va = res
        mark = " ***" if (tr['pf'] >= 1.25 and va['pf'] >= 1.25) else (" *" if (tr['pf'] >= 1.15 and va['pf'] >= 1.15) else "")
        print(f"{label:44s} | TR:{tr['n']:3d}({tr['ad']:.2f}) WR={tr['wr']:4.1f}% PF={tr['pf']:4.2f} Sh={tr['sh']:+5.2f} DD={tr['dd']:4.1f}% [{tr['lpf']:.2f}/{tr['spf']:.2f}] | VA:{va['n']:3d}({va['ad']:.2f}) WR={va['wr']:4.1f}% PF={va['pf']:4.2f} Sh={va['sh']:+5.2f} DD={va['dd']:4.1f}% [{va['lpf']:.2f}/{va['spf']:.2f}]{mark}", flush=True)

    # Helper checks
    def is_spike(i):
        a = m5_atr[i]; a2 = m5_atr288[i]
        if math.isnan(a) or a <= 0: return True
        if not math.isnan(a2) and a2 > 0 and (a / a2 > 2.4 or a / a2 < 0.45): return True
        return (m5_h[i] - m5_l[i]) > 2.8 * a

    # 1. Early ADX test (ADX 12-25 vs >=18 vs >=20 vs no ADX) across multiple strategies!
    print("=== 1. EARLY-TREND HYPOTHESIS (ADX 12-25 vs >=25 vs NO ADX) ===")
    for lbl, adx_lo, adx_hi in [("ADX any", 0, 100), ("ADX [12,25)", 12, 25), ("ADX [14,26)", 14, 26), ("ADX [16,25)", 16, 25), ("ADX [18,25)", 18, 25), ("ADX >=25 (exhausted)", 25, 100)]:
        def make_pb(lo_a, hi_a):
            def f(i):
                if is_spike(i): return None
                a = m5_atr[i]; adx = m15_adx_a[i]
                if math.isnan(adx) or not (lo_a <= adx < hi_a): return None
                if math.isnan(m15_e150[i]) or math.isnan(m5_e21[i]) or math.isnan(m5_ph[i]): return None
                if m15_e21[i] > m15_e50[i] > m15_e150[i] and m15_pdi_a[i] > m15_mdi_a[i] and m5_pl[i] <= m5_e21[i] + 0.3*a and m5_c[i] > m5_o[i] and m5_c[i] > m5_ph[i]:
                    return (1, max(1.5*a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2*a))
                if m15_e21[i] < m15_e50[i] < m15_e150[i] and m15_mdi_a[i] > m15_pdi_a[i] and m5_ph[i] >= m5_e21[i] - 0.3*a and m5_c[i] < m5_o[i] and m5_c[i] < m5_pl[i]:
                    return (-1, max(1.5*a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2*a))
                return None
            return f
        eval_strat(f"M5_PB SLN {lbl}", make_pb(adx_lo, adx_hi), "m5", (1,2,3,6,7,8,13,14,15,16,17))

    # 2. Same Early-ADX check on Daily VWAP PB + M15 DI, M5 12-bar BO, M5 RSI5 PB!
    print("\n=== 2. DAILY VWAP & EARLY TREND & M30/H1 ANCHORS ===")
    def make_vwap_pb(hrs_tag, adx_lo=0, adx_hi=100, use_m30=False, use_di=True, sl_m=1.6, pb_tol=0.35):
        def f(i):
            if is_spike(i): return None
            a = m5_atr[i]; vw = vwap[i]; adx = m15_adx_a[i]
            if math.isnan(vw) or math.isnan(m5_ph[i]) or math.isnan(m15_pdi_a[i]): return None
            if adx_lo > 0 or adx_hi < 100:
                if math.isnan(adx) or not (adx_lo <= adx < adx_hi): return None
            up_ok = True; dn_ok = True
            if use_di:
                up_ok = up_ok and m15_pdi_a[i] > m15_mdi_a[i]
                dn_ok = dn_ok and m15_mdi_a[i] > m15_pdi_a[i]
            if use_m30:
                if math.isnan(m30_e50_real[i]): return None
                up_ok = up_ok and m30_e21_real[i] > m30_e50_real[i]
                dn_ok = dn_ok and m30_e21_real[i] < m30_e50_real[i]
            if up_ok and m5_c[i] > vw and m5_pl[i] <= vw + pb_tol*a and m5_c[i] > m5_o[i] and m5_c[i] > m5_ph[i]:
                return (1, max(sl_m*a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2*a))
            if dn_ok and m5_c[i] < vw and m5_ph[i] >= vw - pb_tol*a and m5_c[i] < m5_o[i] and m5_c[i] < m5_pl[i]:
                return (-1, max(sl_m*a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2*a))
            return None
        return f

    w_ln = (7,8,13,14,15,16,17)
    w_sln = (1,2,3,6,7,8,13,14,15,16,17)
    w_ny = (13,14,15,16,17)
    eval_strat("VWAP_PB LN DI anyADX", make_vwap_pb("LN"), "m5", w_ln)
    eval_strat("VWAP_PB LN DI ADX[12,26)", make_vwap_pb("LN", 12, 26), "m5", w_ln)
    eval_strat("VWAP_PB LN DI+M30 anyADX", make_vwap_pb("LN", 0, 100, True), "m5", w_ln)
    eval_strat("VWAP_PB LN DI+M30 ADX<26", make_vwap_pb("LN", 0, 26, True), "m5", w_ln)
    eval_strat("VWAP_PB SLN DI ADX<26", make_vwap_pb("SLN", 0, 26, False), "m5", w_sln)
    eval_strat("VWAP_PB NY DI ADX<26", make_vwap_pb("NY", 0, 26, False), "m5", w_ny)
    eval_strat("VWAP_PB 00-18 DI+M30", make_vwap_pb("ALL", 0, 100, True), "m5", tuple(range(19)))
    eval_strat("VWAP_PB 00-18 DI+M30 Lock", make_vwap_pb("ALL", 0, 100, True), "m5", tuple(range(19)), use_lock=True)

    # 3. M5 12-bar Breakout + M30/H1 + Early ADX!
    print("\n=== 3. BREAKOUT & OPENING RANGE (ORB) + EARLY TREND ===")
    def make_m5_bo(adx_hi=100, sl_m=1.8, req_di=True, req_vwap=False, req_h1=False):
        def f(i):
            if is_spike(i): return None
            a = m5_atr[i]; adx = m15_adx_a[i]
            if math.isnan(m30_e50_real[i]) or math.isnan(m5_sw12_hi[i]): return None
            if adx_hi < 100 and (math.isnan(adx) or adx >= adx_hi): return None
            rng = m5_h[i] - m5_l[i]
            if rng <= 0: return None
            up = m15_e21[i] > m15_e50[i] and m30_e21_real[i] > m30_e50_real[i]
            dn = m15_e21[i] < m15_e50[i] and m30_e21_real[i] < m30_e50_real[i]
            if req_di:
                up = up and m15_pdi_a[i] > m15_mdi_a[i]
                dn = dn and m15_mdi_a[i] > m15_pdi_a[i]
            if req_vwap and not math.isnan(vwap[i]):
                up = up and m5_c[i] > vwap[i]; dn = dn and m5_c[i] < vwap[i]
            if req_h1 and not math.isnan(h1_e50[i]):
                up = up and m5_c[i] > h1_e50[i]; dn = dn and m5_c[i] < h1_e50[i]
            if up and m5_c[i] > m5_sw12_hi[i] and m5_c[i] > m5_o[i] and (m5_c[i] - m5_l[i]) / rng >= 0.60:
                return (1, sl_m * a)
            if dn and m5_c[i] < m5_sw12_lo[i] and m5_c[i] < m5_o[i] and (m5_h[i] - m5_c[i]) / rng >= 0.60:
                return (-1, sl_m * a)
            return None
        return f

    eval_strat("M5_BO12 NY M15+M30+DI", make_m5_bo(100, 1.8, True), "m5", w_ny)
    eval_strat("M5_BO12 NY M15+M30+DI ADX<28", make_m5_bo(28, 1.8, True), "m5", w_ny)
    eval_strat("M5_BO12 LN M15+M30+DI+VWAP", make_m5_bo(100, 1.8, True, True), "m5", w_ln)
    eval_strat("M5_BO12 SLN M15+M30+DI+VWAP", make_m5_bo(100, 1.8, True, True), "m5", w_sln)
    eval_strat("M5_BO12 SLN M15+M30+DI+VWAP ADX<26", make_m5_bo(26, 1.8, True, True), "m5", w_sln)
    eval_strat("M5_BO12 SLN M15+M30+DI+VWAP SL=2.5", make_m5_bo(100, 2.5, True, True), "m5", w_sln)
    eval_strat("M5_BO12 NY M15+M30+DI+H1 SL=2.2", make_m5_bo(100, 2.2, True, False, True), "m5", w_ny)
    eval_strat("M5_BO12 SLN M15+M30+DI+H1+VWAP", make_m5_bo(100, 2.0, True, True, True), "m5", w_sln)
    eval_strat("M5_BO12 00-18 M15+M30+DI+VWAP", make_m5_bo(100, 2.0, True, True), "m5", tuple(range(19)))
    eval_strat("M5_BO12 00-18 M15+M30+DI+VWAP Lock", make_m5_bo(100, 2.0, True, True), "m5", tuple(range(19)), use_lock=True)

    # Opening Range Breakouts (Lon 07:00-07:30, NY 13:00-13:30, PreNY 11:00-13:00)
    def sig_orb_lon_ny(i):
        if is_spike(i): return None
        a = m5_atr[i]; h = hr[i]
        # London ORB (07:30-10:59)
        if 7 <= h <= 10 and not math.isnan(lon_or_hi[i]):
            if m5_pc[i] <= lon_or_hi[i] and m5_c[i] > lon_or_hi[i] and m5_c[i] > vwap[i]:
                return (1, max(1.8*a, min(4.0*a, m5_c[i] - lon_or_lo[i])))
            if m5_pc[i] >= lon_or_lo[i] and m5_c[i] < lon_or_lo[i] and m5_c[i] < vwap[i]:
                return (-1, max(1.8*a, min(4.0*a, lon_or_hi[i] - m5_c[i])))
        # NY ORB (13:30-16:59)
        if 13 <= h <= 16 and not math.isnan(ny_or_hi[i]):
            if m5_pc[i] <= ny_or_hi[i] and m5_c[i] > ny_or_hi[i] and m5_c[i] > vwap[i]:
                return (1, max(1.8*a, min(4.0*a, m5_c[i] - ny_or_lo[i])))
            if m5_pc[i] >= ny_or_lo[i] and m5_c[i] < ny_or_lo[i] and m5_c[i] < vwap[i]:
                return (-1, max(1.8*a, min(4.0*a, ny_or_hi[i] - m5_c[i])))
        return None

    def sig_pny_bo(i):
        if is_spike(i): return None
        a = m5_atr[i]
        if not math.isnan(pny_hi[i]):
            if m5_pc[i] <= pny_hi[i] and m5_c[i] > pny_hi[i] and m5_c[i] > m5_o[i]:
                return (1, max(1.8*a, min(3.5*a, m5_c[i] - m5_l[i] + 0.5*a)))
            if m5_pc[i] >= pny_lo[i] and m5_c[i] < pny_lo[i] and m5_c[i] < m5_o[i]:
                return (-1, max(1.8*a, min(3.5*a, m5_h[i] - m5_c[i] + 0.5*a)))
        return None

    eval_strat("ORB Lon(0730)+NY(1330) + VWAP", sig_orb_lon_ny, "m5", tuple(range(7, 18)))
    eval_strat("ORB PreNY(11-13) Breakout in NY", sig_pny_bo, "m5", (13, 14, 15, 16, 17))

    # 4. M15 Trend-Change / EMA Cross + M5 Continuation (TRUE fresh trend!)
    print("\n=== 4. FRESH TREND / M30-ALIGNED M15-M5 PULLBACK & MOMENTUM ===")
    def sig_m15_pb_vwap(i):
        a = m15_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m30_e50_real[i]) or math.isnan(vwap[i]): return None
        if m30_e21_real[i] > m30_e50_real[i] and m15_c[i] > vwap[i] and m15_l[i] <= m15_e21[i] + 0.3*a and m15_c[i] > m15_e21[i] and m15_c[i] > m15_o[i] and m15_pdi_a[i] > m15_mdi_a[i]:
            return (1, max(1.4*a, m15_c[i] - m15_l[i] + 0.2*a))
        if m30_e21_real[i] < m30_e50_real[i] and m15_c[i] < vwap[i] and m15_h[i] >= m15_e21[i] - 0.3*a and m15_c[i] < m15_e21[i] and m15_c[i] < m15_o[i] and m15_mdi_a[i] > m15_pdi_a[i]:
            return (-1, max(1.4*a, m15_h[i] - m15_c[i] + 0.2*a))
        return None

    def sig_m5_pullback_m30_real(i):
        if is_spike(i): return None
        a = m5_atr[i]
        if math.isnan(m30_e50_real[i]) or math.isnan(m30_pdi_real[i]) or math.isnan(m5_e21[i]) or math.isnan(m5_ph[i]): return None
        up = m30_e21_real[i] > m30_e50_real[i] and m30_pdi_real[i] > m30_mdi_real[i] and m30_adx_real[i] >= 16 and m30_adx_real[i] <= 35
        dn = m30_e21_real[i] < m30_e50_real[i] and m30_mdi_real[i] > m30_pdi_real[i] and m30_adx_real[i] >= 16 and m30_adx_real[i] <= 35
        if up and m5_pl[i] <= m5_e21[i] + 0.3*a and m5_c[i] > m5_o[i] and m5_c[i] > m5_ph[i] and m5_c[i] > vwap[i]:
            return (1, max(1.8*a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2*a))
        if dn and m5_ph[i] >= m5_e21[i] - 0.3*a and m5_c[i] < m5_o[i] and m5_c[i] < m5_pl[i] and m5_c[i] < vwap[i]:
            return (-1, max(1.8*a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2*a))
        return None

    # 5. M15 RSI / M5 RSI2-RSI5 Deep Dip Buy / Rip Sell inside M30/H1 Trend (NO lagging ADX!)
    def sig_m5_rsi5_m30(i):
        if is_spike(i): return None
        a = m5_atr[i]; r = m5_rsi5[i]; rp = m5_rsi5_p[i]
        if math.isnan(r) or math.isnan(rp) or math.isnan(m30_e50_real[i]) or math.isnan(vwap[i]): return None
        if m30_e21_real[i] > m30_e50_real[i] and m5_c[i] > vwap[i] and rp < 25 and r > rp and m5_c[i] > m5_o[i]:
            return (1, max(1.8*a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2*a))
        if m30_e21_real[i] < m30_e50_real[i] and m5_c[i] < vwap[i] and rp > 75 and r < rp and m5_c[i] < m5_o[i]:
            return (-1, max(1.8*a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2*a))
        return None

    # 6. Counter-trend / Mean-reversion when M15 ADX < 20 (true range regime) + Trend when M15 ADX >= 20?
    # Better: M5 Opening-Impulse Volatility Breakout: M5 range > 1.3 * ATR5 AND > 12-bar high/low AND expanding ATR!
    def sig_vol_exp_bo(i):
        if is_spike(i): return None
        a = m5_atr[i]; a2 = m5_atr288[i]
        if math.isnan(a2) or a2 <= 0 or math.isnan(m5_sw12_hi[i]): return None
        if a / a2 < 1.0: return None # only trade volatility expansion!
        rng = m5_h[i] - m5_l[i]; body = abs(m5_c[i] - m5_o[i])
        if rng <= 0 or body < 0.8 * a: return None
        if m5_c[i] > m5_sw12_hi[i] and m5_c[i] > vwap[i] and (m5_c[i] - m5_l[i]) / rng >= 0.70 and m5_c[i] > m15_e50[i]:
            return (1, 2.0 * a)
        if m5_c[i] < m5_sw12_lo[i] and m5_c[i] < vwap[i] and (m5_h[i] - m5_c[i]) / rng >= 0.70 and m5_c[i] < m15_e50[i]:
            return (-1, 2.0 * a)
        return None

    # 7. M15-ONLY direction + M5 VWAP mean-reversion/bounce (NO M15 EMA lag! Just price vs VWAP + M15 candle direction!)
    def sig_day_vwap_trend_bo(i):
        if is_spike(i): return None
        a = m5_atr[i]; vw = vwap[i]
        if math.isnan(vw) or math.isnan(m5_sw6_hi[i]) or math.isnan(m15_e50[i]): return None
        # Breakout of 6-bar M5 swing in direction of Daily VWAP + M15 EMA21
        if m5_c[i] > vw and m5_c[i] > m15_e21[i] and m5_c[i] > m5_sw6_hi[i] and m5_c[i] > m5_o[i]:
            return (1, 2.0 * a)
        if m5_c[i] < vw and m5_c[i] < m15_e21[i] and m5_c[i] < m5_sw6_lo[i] and m5_c[i] < m5_o[i]:
            return (-1, 2.0 * a)
        return None

    # 8. Simple 2-hour/4-hour intraday Trend Continuation (price vs prev-day HL midpoint / PDH / PDL / VWAP!)
    def sig_m15_vwap_di_bo(i):
        a = m15_atr[i]; vw = vwap[i]
        if math.isnan(a) or a <= 0 or math.isnan(vw) or math.isnan(md.m15_sw8_hi[i]): return None
        if m15_c[i] > vw and m15_pdi_a[i] > m15_mdi_a[i] and m15_c[i] > md.m15_sw8_hi[i]:
            return (1, 1.5 * a)
        if m15_c[i] < vw and m15_mdi_a[i] > m15_pdi_a[i] and m15_c[i] < md.m15_sw8_lo[i]:
            return (-1, 1.5 * a)
        return None

    eval_strat("M15_PB_VWAP (M30+DI) 00-18", sig_m15_pb_vwap, "m15", tuple(range(19)))
    eval_strat("M15_PB_VWAP (M30+DI) SLN", sig_m15_pb_vwap, "m15", w_sln)
    eval_strat("M15_PB_VWAP (M30+DI) NY", sig_m15_pb_vwap, "m15", w_ny)
    eval_strat("M5_PB (M30 ADX[16,35]+DI+VWAP) SLN", sig_m5_pullback_m30_real, "m5", w_sln)
    eval_strat("M5_PB (M30 ADX[16,35]+DI+VWAP) LN", sig_m5_pullback_m30_real, "m5", w_ln)
    eval_strat("M5_RSI5_PB (M30+VWAP) LN", sig_m5_rsi5_m30, "m5", w_ln)
    eval_strat("M5_RSI5_PB (M30+VWAP) SLN", sig_m5_rsi5_m30, "m5", w_sln)
    eval_strat("M5_RSI5_PB (M30+VWAP) 00-18", sig_m5_rsi5_m30, "m5", tuple(range(19)))
    eval_strat("M5_VolExp_BO12 (ATR>=avg) SLN", sig_vol_exp_bo, "m5", w_sln)
    eval_strat("M5_VolExp_BO12 (ATR>=avg) LN", sig_vol_exp_bo, "m5", w_ln)
    eval_strat("M5_VolExp_BO12 (ATR>=avg) 00-18", sig_vol_exp_bo, "m5", tuple(range(19)))
    eval_strat("M5_BO6 (VWAP+M15_E21) SLN", sig_day_vwap_trend_bo, "m5", w_sln)
    eval_strat("M5_BO6 (VWAP+M15_E21) NY", sig_day_vwap_trend_bo, "m5", w_ny)
    eval_strat("M15_BO8 (VWAP+DI) 00-18", sig_m15_vwap_di_bo, "m15", tuple(range(19)))
    eval_strat("M15_BO8 (VWAP+DI) SLN", sig_m15_vwap_di_bo, "m15", w_sln)

    # 5. Pure Price-Action: M5 Pullback + Reversal NO M15 EMA lag, ONLY H1/M30 slope & VWAP
    print("\n=== 5. TEST PURE M5/M15 MOMENTUM + M1 SNIPER ON BEST ARCHETYPES ===")
    eval_strat("M5_VolExp_BO12 00-18 Lock", sig_vol_exp_bo, "m5", tuple(range(19)), use_lock=True)
    eval_strat("M5_VolExp_BO12 00-18 M1_retrace20", sig_vol_exp_bo, "m5", tuple(range(19)), m1_mode="retrace", retrace=0.2)
    eval_strat("M5_VolExp_BO12 00-18 M1_ema9", sig_vol_exp_bo, "m5", tuple(range(19)), m1_mode="ema9")
    eval_strat("VWAP_PB LN M1_retrace20", make_vwap_pb("LN"), "m5", w_ln, m1_mode="retrace", retrace=0.2)
    eval_strat("VWAP_PB LN M1_ema9", make_vwap_pb("LN"), "m5", w_ln, m1_mode="ema9")
    eval_strat("VWAP_PB LN Lock", make_vwap_pb("LN"), "m5", w_ln, use_lock=True)
    eval_strat("M5_BO12 NY M1_retrace20", make_m5_bo(100, 2.0, True), "m5", w_ny, m1_mode="retrace", retrace=0.2)
    eval_strat("M5_BO12 NY Lock", make_m5_bo(100, 2.0, True), "m5", w_ny, use_lock=True)
    eval_strat("M15_BO8 (VWAP+DI) 00-18 M1_ema9", sig_m15_vwap_di_bo, "m15", tuple(range(19)), m1_mode="ema9")
    eval_strat("M15_BO8 (VWAP+DI) 00-18 Lock", sig_m15_vwap_di_bo, "m15", tuple(range(19)), use_lock=True)


if __name__ == "__main__":
    main()
