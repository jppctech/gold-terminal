"""Phase 4 Diagnostic & Multi-Archetype Discovery Scan (STRICTLY Train + Validation; Test LOCKED!)."""
from copy import deepcopy
import math
import numpy as np
from features import load_cache
from engine import StrategyConfig, run_backtest, compute_metrics


def diagnose_round1(md):
    print("=== PART A: DIAGNOSTIC AUDIT OF ROUND 1 (W_LON_NY, SetupB, Pure 3R) ===")
    cfg = StrategyConfig(
        use_session_filter=True, allowed_hours=(7, 8, 13, 14, 15, 16, 17),
        m15_mode="ema_stack", m15_use_ema150=True, m15_require_di=True, m15_min_adx=18.0,
        use_setup_b=True, entry_mode="m5_close", rr_target=3.0, use_spike_guard=True,
    )
    for split_name, s, e in [("TRAIN", 0, md.train_end), ("VAL", md.train_end, md.val_end)]:
        trades, m = run_backtest(md, cfg, s, e)
        print(f"\n[{split_name}] n={m['n']} WR={m['wr']}% PF={m['pf']} ShD={m['sharpe_daily']} DD={m['dd_pct']}% AvgR={m['avg_r']:+.4f}")
        sls = np.array([t.sl_dist for t in trades])
        costs = np.array([(md.eff_spread[t.entry_idx] + 0.10 + 0.07) for t in trades])
        cost_r = costs / sls
        holds = np.array([t.exit_idx - t.entry_idx for t in trades])
        reasons = {}
        for t in trades:
            reasons[t.reason] = reasons.get(t.reason, 0) + 1
        print(f"  SL$: p10=${np.percentile(sls,10):.2f} p50=${np.median(sls):.2f} p90=${np.percentile(sls,90):.2f} | Cost/SL (R): p50={np.median(cost_r):.3f}R p90={np.percentile(cost_r,90):.3f}R")
        print(f"  Hold min: p50={np.median(holds):.0f} p90={np.percentile(holds,90):.0f} | Reasons: {reasons}")
        # Check entry hour PnL
        hr_str = []
        for h in sorted(set(t.entry_hour for t in trades)):
            sub = [t for t in trades if t.entry_hour == h]
            rs = [t.r_mult for t in sub]
            hr_str.append(f"h{h:02d}(n={len(sub)},{np.mean(rs):+.2f}R)")
        print("  Hours:", " ".join(hr_str))
        # Check ADX bucket on trades
        adx_vals = np.array([md.m15_adx14[t.entry_idx - 1] for t in trades])
        chop_vals = np.array([md.m15_chop14[t.entry_idx - 1] for t in trades])
        for lo, hi in [(18, 25), (25, 35), (35, 50), (50, 100)]:
            msk = (adx_vals >= lo) & (adx_vals < hi)
            if msk.sum():
                print(f"  ADX[{lo},{hi}): n={msk.sum():3d} avgR={np.mean([trades[k].r_mult for k in np.where(msk)[0]]):+.3f}R")
        for lo, hi in [(0, 42), (42, 50), (50, 58), (58, 100)]:
            msk = (chop_vals >= lo) & (chop_vals < hi)
            if msk.sum():
                print(f"  CHOP[{lo},{hi}): n={msk.sum():3d} avgR={np.mean([trades[k].r_mult for k in np.where(msk)[0]]):+.3f}R")
        # Check monthly breakdown
        m_pnl = {}
        for t in trades:
            ym = str(t.day_key)[:6]
            m_pnl.setdefault(ym, []).append(t.r_mult)
        print("  Months:", " ".join(f"{ym}({len(v)},{np.sum(v):+.1f}R)" for ym, v in sorted(m_pnl.items())))
        # Sample 5 trades
        print("  Sample trades:", [(t.side, t.entry_hour, round(t.entry_price,2), round(t.sl_dist,2), round(t.r_mult,2), t.reason) for t in trades[:5]])


def scan_sl_and_adx(md):
    print("\n=== PART B: SL WIDTH & M15 ADX / CHOP REGIME INVERSION CHECK (TRAIN vs VAL) ===")
    for sl_min, sl_max in [(1.0, 3.0), (1.5, 4.0), (2.0, 5.0), (2.5, 6.0), (3.0, 7.0)]:
        cfg = StrategyConfig(
            use_session_filter=True, allowed_hours=(7, 8, 13, 14, 15, 16, 17),
            m15_mode="ema_stack", m15_use_ema150=True, m15_require_di=True, m15_min_adx=18.0,
            use_setup_b=True, sl_min_atr5=sl_min, sl_max_atr5=sl_max, rr_target=3.0,
            max_hold_m1_bars=600,
        )
        _, tr = run_backtest(md, cfg, 0, md.train_end)
        _, va = run_backtest(md, cfg, md.train_end, md.val_end)
        print(f"  SL=[{sl_min:.1f},{sl_max:.1f}] ATR5 | TR: n={tr['n']:3d} WR={tr['wr']:4.1f}% PF={tr['pf']:4.2f} ShD={tr['sharpe_daily']:+5.2f} | VA: n={va['n']:3d} WR={va['wr']:4.1f}% PF={va['pf']:4.2f} ShD={va['sharpe_daily']:+5.2f}")

    # Test broader M15 + M5 setup archetypes with a clean fast simulator
    print("\n=== PART C: MULTI-ARCHETYPE INTRADAY EDGE SCAN (TRAIN 60% vs VAL 20%, Test LOCKED) ===")
    print("All include REAL spread floor + $0.10 slip + $0.07 comm RT, conservative stop-first intrabar fills!")

    # Helper fast event sim taking precomputed signal array on M1 indices
    op = md.open; hi = md.high; lo = md.low; cl = md.close
    hr = md.hour_utc; mn = md.minute_utc; dow = md.dow_pine; dk = md.day_key
    sp_arr = md.eff_spread
    m5_new = md.m5_is_new; m15_new = md.m15_is_new
    m5_o = md.m5_o; m5_h = md.m5_h; m5_l = md.m5_l; m5_c = md.m5_c
    m5_po = md.m5_po; m5_ph = md.m5_ph; m5_pl = md.m5_pl; m5_pc = md.m5_pc
    m5_e9 = md.m5_ema9; m5_e21 = md.m5_ema21; m5_e50 = md.m5_ema50
    m5_atr = md.m5_atr14; m5_rsi = md.m5_rsi14; m5_atr288 = md.m5_atr288_med
    m5_sw6_hi = md.m5_sw6_hi; m5_sw6_lo = md.m5_sw6_lo
    m5_sw12_hi = md.m5_sw12_hi; m5_sw12_lo = md.m5_sw12_lo
    m5_pdi = md.m5_pdi14; m5_mdi = md.m5_mdi14; m5_adx = md.m5_adx14
    m15_o = md.m15_o; m15_h = md.m15_h; m15_l = md.m15_l; m15_c = md.m15_c
    m15_e21 = md.m15_ema21; m15_e50 = md.m15_ema50; m15_e150 = md.m15_ema150; m15_e200 = md.m15_ema200
    m15_atr = md.m15_atr14; m15_adx = md.m15_adx14; m15_pdi = md.m15_pdi14; m15_mdi = md.m15_mdi14
    m15_chop = md.m15_chop14; m15_ker = md.m15_ker10; m15_rsi = md.m15_rsi14
    m15_sw8_hi = md.m15_sw8_hi; m15_sw8_lo = md.m15_sw8_lo
    vwap = md.vwap_d; pdh = md.pdh; pdl = md.pdl; ash = md.ash; asl = md.asl

    # Precompute M15 prior bar values & M15 EMA21/50 + M5 rolling stats (strictly causal)
    # Build quick index arrays of closed M5 bars and closed M15 bars
    m5_idx_list = np.where(m5_new)[0]
    m15_idx_list = np.where(m15_new)[0]
    # Map each bar to previous closed M15 H/L/C/O and M15 20-bar high/low, M30 proxy (EMA42/100 on M15 = EMA21/50 on M30!)
    # Check: M30 EMA21 ≈ M15 EMA42, M30 EMA50 ≈ M15 EMA100, M30 EMA200 ≈ M15 EMA400!
    m15_c_seq = m15_c[m15_idx_list]
    m15_h_seq = m15_h[m15_idx_list]
    m15_l_seq = m15_l[m15_idx_list]
    def seq_ema(x, length):
        out = np.full(len(x), np.nan)
        a = 2.0 / (length + 1.0)
        s = []
        p = np.nan
        for k, v in enumerate(x):
            if np.isnan(v): continue
            if np.isnan(p):
                s.append(v)
                if len(s) >= length: p = sum(s) / length; out[k] = p
            else:
                p = a * v + (1 - a) * p; out[k] = p
        return out

    # M30 and H1 equivalent EMAs computed directly on M15 closed bars (100% causal!)
    e42_seq = seq_ema(m15_c_seq, 42)   # ~M30 EMA21
    e100_seq = seq_ema(m15_c_seq, 100) # ~M30 EMA50
    e200_seq = seq_ema(m15_c_seq, 200) # ~H1 EMA50

    m15_pos_of_m1 = np.searchsorted(m15_idx_list, np.arange(md.n), side="right") - 1
    m30_e21 = np.where(m15_pos_of_m1 >= 0, e42_seq[np.maximum(m15_pos_of_m1, 0)], np.nan)
    m30_e50 = np.where(m15_pos_of_m1 >= 0, e100_seq[np.maximum(m15_pos_of_m1, 0)], np.nan)
    h1_e50 = np.where(m15_pos_of_m1 >= 0, e200_seq[np.maximum(m15_pos_of_m1, 0)], np.nan)

    # Precompute M15 RSI prev & M5 RSI prev & M5 5-bar RSI (fast pullback oscillator)
    m5_c_seq = m5_c[m5_idx_list]
    m5_h_seq = m5_h[m5_idx_list]
    m5_l_seq = m5_l[m5_idx_list]
    def seq_rsi(x, length):
        out = np.full(len(x), np.nan)
        gu = gd = np.nan
        su, sd = [], []
        for k in range(1, len(x)):
            if np.isnan(x[k]) or np.isnan(x[k-1]): continue
            chg = x[k] - x[k-1]
            u = chg if chg > 0 else 0.0
            d = -chg if chg < 0 else 0.0
            if np.isnan(gu):
                su.append(u); sd.append(d)
                if len(su) >= length:
                    gu = sum(su) / length; gd = sum(sd) / length
                    out[k] = 50.0 if (gu == 0 and gd == 0) else (100.0 if gd == 0 else 100.0 - 100.0 / (1 + gu / gd))
            else:
                gu = (gu * (length - 1) + u) / length
                gd = (gd * (length - 1) + d) / length
                out[k] = 50.0 if (gu == 0 and gd == 0) else (100.0 if gd == 0 else 100.0 - 100.0 / (1 + gu / gd))
        return out

    def seq_bb(x, length=20, mult=2.0):
        mid = np.full(len(x), np.nan); up = np.full(len(x), np.nan); dn = np.full(len(x), np.nan)
        for k in range(length - 1, len(x)):
            w = x[k - length + 1 : k + 1]
            if np.any(np.isnan(w)): continue
            m = float(np.mean(w)); sd = float(np.std(w))
            mid[k] = m; up[k] = m + mult * sd; dn[k] = m - mult * sd
        return mid, up, dn

    m5_rsi5_seq = seq_rsi(m5_c_seq, 5)
    m5_bb_m, m5_bb_u, m5_bb_d = seq_bb(m5_c_seq, 20, 2.0)
    m5_pos_of_m1 = np.searchsorted(m5_idx_list, np.arange(md.n), side="right") - 1
    m5_rsi5 = np.where(m5_pos_of_m1 >= 0, m5_rsi5_seq[np.maximum(m5_pos_of_m1, 0)], np.nan)
    m5_rsi5_p = np.where(m5_pos_of_m1 >= 1, m5_rsi5_seq[np.maximum(m5_pos_of_m1 - 1, 0)], np.nan)
    m5_bbu = np.where(m5_pos_of_m1 >= 0, m5_bb_u[np.maximum(m5_pos_of_m1, 0)], np.nan)
    m5_bbd = np.where(m5_pos_of_m1 >= 0, m5_bb_d[np.maximum(m5_pos_of_m1, 0)], np.nan)
    m5_bbm = np.where(m5_pos_of_m1 >= 0, m5_bb_m[np.maximum(m5_pos_of_m1, 0)], np.nan)
    m5_p_bbu = np.where(m5_pos_of_m1 >= 1, m5_bb_u[np.maximum(m5_pos_of_m1 - 1, 0)], np.nan)
    m5_p_bbd = np.where(m5_pos_of_m1 >= 1, m5_bb_d[np.maximum(m5_pos_of_m1 - 1, 0)], np.nan)

    # Precompute daily opening ranges (NY 13:00-13:30 UTC, London 07:00-07:30 UTC, Asia 00:00-06:59 UTC)
    # Use strict causal dict inside fast runner
    def run_signals(name, sig_fn, trigger_on="m5", allowed_hrs=None, sl_mult=1.5, rr=3.0,
                    max_hold=480, max_tr_day=3, max_loss_day=2, cooldown=20, use_lock=False,
                    eod_min=19*60+45, fri_min=15*60):
        results = []
        hr_mask = np.ones(24, dtype=bool)
        if allowed_hrs is not None:
            hr_mask[:] = False
            for hh in allowed_hrs: hr_mask[hh] = True
        slip = 0.05; comm_s = 0.035
        for split_name, s0, e0 in [("TR", 300, md.train_end), ("VA", md.train_end, md.val_end)]:
            eq = 10000.0
            pos = 0; entry = 0.0; qty = 0.0; sl = 0.0; tp = 0.0; sld = 0.0
            e_idx = 0; e_comm = 0.0; e_day = 0; lock_st = 0; pend_close = False; pend_entry = None
            cur_d = -1; tr_d = 0; ls_d = 0; last_ex = -999999
            trades_r = []; trades_pnl = []; trades_side = []; tr_days = {}; active_days = set()
            # Track M5/M15 inside loop? Use index events directly!
            idxs = m5_idx_list if trigger_on == "m5" else m15_idx_list
            # Fast bar-by-bar over slice
            for i in range(s0, e0):
                d = int(dk[i]); h = int(hr[i]); m = int(mn[i]); umin = h * 60 + m; dw = int(dow[i])
                if d != cur_d:
                    cur_d = d; tr_d = 0; ls_d = 0
                if hr_mask[h] and dw in (2,3,4,5,6): active_days.add(d)
                oi = op[i]; hi_ = hi[i]; lo_ = lo[i]; ci = cl[i]
                if pend_close and pos != 0:
                    sp = sp_arr[i]
                    ex = (oi - slip) if pos == 1 else (oi + sp + slip)
                    pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
                    eq += pnl; trades_r.append(pnl / (sld * qty)); trades_pnl.append(pnl); trades_side.append(pos)
                    tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
                    if pnl < 0: ls_d += 1
                    pos = 0; pend_close = False; last_ex = i
                if pend_entry is not None:
                    sd, dist = pend_entry; pend_entry = None
                    if pos == 0:
                        sp = sp_arr[i]
                        ex = (oi + sp + slip) if sd == 1 else (oi - slip)
                        dist = max(dist, 8.0 * sp, ex * 0.0005)
                        q = (eq * 0.01) / dist
                        pos = sd; entry = ex; qty = q; sld = dist
                        sl = ex - sd * dist; tp = ex + sd * dist * rr
                        e_idx = i; e_comm = q * comm_s; e_day = d; lock_st = 0; tr_d += 1
                if pos != 0:
                    sp = sp_arr[i]
                    hit = None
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
                        eq += pnl; trades_r.append(pnl / (sld * qty)); trades_pnl.append(pnl); trades_side.append(pos)
                        tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
                        if pnl < 0: ls_d += 1
                        pos = 0; last_ex = i; continue
                    if umin >= eod_min or (dw == 6 and umin >= eod_min - 30) or (i - e_idx >= max_hold):
                        pend_close = True
                    elif use_lock:
                        rn = pos * (ci - entry) / sld
                        if lock_st < 2 and rn >= 2.30:
                            ns = entry + pos * sld * 1.25
                            if pos * (ci - ns) > 0: sl = ns; lock_st = 2
                        elif lock_st < 1 and rn >= 1.60:
                            ns = entry + pos * sld * 0.10
                            if pos * (ci - ns) > 0: sl = ns; lock_st = 1
                    continue
                if not ((m5_new[i] if trigger_on == "m5" else m15_new[i])):
                    continue
                if not (hr_mask[h] and dw in (2,3,4,5,6) and umin < eod_min - 15 and not (dw == 6 and umin >= fri_min)):
                    continue
                if tr_d >= max_tr_day or ls_d >= max_loss_day or (i - last_ex) < cooldown:
                    continue
                res = sig_fn(i)
                if res is not None:
                    pend_entry = res
            pnls = np.array(trades_pnl) if trades_pnl else np.zeros(0)
            rs = np.array(trades_r) if trades_r else np.zeros(0)
            sides = np.array(trades_side) if trades_side else np.zeros(0)
            if len(pnls) == 0:
                results.append(dict(n=0, wr=0, pf=0, sh=0, dd=0, ad=0, lpf=0, spf=0, net=0))
                continue
            gp = pnls[pnls > 0].sum(); gl = -pnls[pnls < 0].sum()
            pf = gp / gl if gl > 0 else 99.9
            wr = (pnls > 0).mean() * 100
            eqc = np.concatenate(([10000.0], 10000.0 + np.cumsum(pnls)))
            dd = ((np.maximum.accumulate(eqc) - eqc) / np.maximum.accumulate(eqc) * 100).max()
            # daily sharpe
            n_ad = max(1, len(active_days))
            rd = np.zeros(n_ad)
            ce = 10000.0
            for k, dp in enumerate(list(tr_days.values())[:n_ad]):
                rd[k] = dp / max(ce, 1.0); ce += dp
            sh = (rd.mean() / rd.std(ddof=1) * math.sqrt(252)) if (n_ad > 1 and rd.std(ddof=1) > 0) else 0
            lm = sides == 1; sm = sides == -1
            lpf = pnls[lm & (pnls>0)].sum() / max(1e-9, -pnls[lm & (pnls<0)].sum()) if lm.any() else 0
            spf = pnls[sm & (pnls>0)].sum() / max(1e-9, -pnls[sm & (pnls<0)].sum()) if sm.any() else 0
            results.append(dict(n=len(pnls), ad=len(pnls)/max(1,len(tr_days)), wr=wr, pf=pf, sh=sh, dd=dd, lpf=min(lpf,9.99), spf=min(spf,9.99), net=pnls.sum()/100))
        tr, va = results
        print(f"{name:42s} | TR: n={tr['n']:3d}({tr['ad']:.2f}) WR={tr['wr']:4.1f}% PF={tr['pf']:4.2f} Sh={tr['sh']:+5.2f} DD={tr['dd']:4.1f}% [{tr['lpf']:.2f}/{tr['spf']:.2f}] | VA: n={va['n']:3d}({va['ad']:.2f}) WR={va['wr']:4.1f}% PF={va['pf']:4.2f} Sh={va['sh']:+5.2f} DD={va['dd']:4.1f}% [{va['lpf']:.2f}/{va['spf']:.2f}]", flush=True)

    # Archetype 1: M5 RSI(5) deep pullback inside M15/M30 trend (buy fear / sell greed!)
    def sig_m5_rsi5_pb(i):
        a = m5_atr[i]; r = m5_rsi5[i]; rp = m5_rsi5_p[i]
        if math.isnan(a) or a <= 0 or math.isnan(r) or math.isnan(rp) or math.isnan(m15_e50[i]) or math.isnan(m15_e21[i]): return None
        if m15_e21[i] > m15_e50[i] and rp < 25 and r > rp and m5_c[i] > m5_o[i]:
            return (1, max(1.5 * a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2 * a))
        if m15_e21[i] < m15_e50[i] and rp > 75 and r < rp and m5_c[i] < m5_o[i]:
            return (-1, max(1.5 * a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2 * a))
        return None

    # Archetype 2: M5 BB(20,2) Reversion inside M30 trend (fade stretched extremes with trend!)
    def sig_m5_bb_rev_m30(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m30_e50[i]) or math.isnan(m5_bbd[i]) or math.isnan(m5_p_bbd[i]): return None
        if m30_e21[i] > m30_e50[i] and m5_pl[i] < m5_p_bbd[i] and m5_c[i] > m5_bbd[i] and m5_c[i] > m5_o[i]:
            return (1, max(1.5 * a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2 * a))
        if m30_e21[i] < m30_e50[i] and m5_ph[i] > m5_p_bbu[i] and m5_c[i] < m5_bbu[i] and m5_c[i] < m5_o[i]:
            return (-1, max(1.5 * a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2 * a))
        return None

    # Archetype 3: M5 BB(20,2) Pure Mean Reversion (no HTF trend gate)
    def sig_m5_bb_pure_mr(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m5_bbd[i]) or math.isnan(m5_p_bbd[i]): return None
        if m5_pl[i] < m5_p_bbd[i] and m5_c[i] > m5_bbd[i] and m5_c[i] > m5_o[i] and m5_rsi[i] < 45:
            return (1, max(1.5 * a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2 * a))
        if m5_ph[i] > m5_p_bbu[i] and m5_c[i] < m5_bbu[i] and m5_c[i] < m5_o[i] and m5_rsi[i] > 55:
            return (-1, max(1.5 * a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2 * a))
        return None

    # Archetype 4: M15 Momentum Breakout (12-bar M5 / 8-bar M15 high break WITH M30 EMA trend)
    def sig_m15_bo_m30(i):
        a = m15_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m30_e50[i]) or math.isnan(m15_sw8_hi[i]): return None
        if m30_e21[i] > m30_e50[i] and m15_c[i] > m15_sw8_hi[i] and m15_c[i] > m15_o[i] and m15_pdi[i] > m15_mdi[i]:
            return (1, 1.5 * a)
        if m30_e21[i] < m30_e50[i] and m15_c[i] < m15_sw8_lo[i] and m15_c[i] < m15_o[i] and m15_mdi[i] > m15_pdi[i]:
            return (-1, 1.5 * a)
        return None

    # Archetype 5: M15 Pullback Reclaim synced to M30 trend (exact cousin of the proven v4 15m/30m winner!)
    def sig_m15_pb_m30(i):
        a = m15_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m30_e50[i]) or math.isnan(m15_e21[i]): return None
        rng = m15_h[i] - m15_l[i]
        if rng <= 0: return None
        if m30_e21[i] > m30_e50[i] and m15_l[i] <= m15_e21[i] + 0.25 * a and m15_c[i] > m15_e21[i] and m15_c[i] > m15_o[i] and m15_pdi[i] > m15_mdi[i] and m15_adx[i] >= 18:
            return (1, max(1.2 * a, m15_c[i] - m15_l[i] + 0.2 * a))
        if m30_e21[i] < m30_e50[i] and m15_h[i] >= m15_e21[i] - 0.25 * a and m15_c[i] < m15_e21[i] and m15_c[i] < m15_o[i] and m15_mdi[i] > m15_pdi[i] and m15_adx[i] >= 18:
            return (-1, max(1.2 * a, m15_h[i] - m15_c[i] + 0.2 * a))
        return None

    # Archetype 6: M15 Breakout/Donchian Fade (Mean-reversion on M15 extremes when CHOP high!)
    def sig_m15_sw8_fade(i):
        a = m15_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m15_sw8_hi[i]): return None
        rng = m15_h[i] - m15_l[i]
        if rng <= 0: return None
        if m15_l[i] < m15_sw8_lo[i] and m15_c[i] > m15_sw8_lo[i] and (m15_c[i] - m15_l[i]) / rng >= 0.55 and m15_c[i] > m15_o[i]:
            return (1, max(1.2 * a, m15_c[i] - m15_l[i] + 0.2 * a))
        if m15_h[i] > m15_sw8_hi[i] and m15_c[i] < m15_sw8_hi[i] and (m15_h[i] - m15_c[i]) / rng >= 0.55 and m15_c[i] < m15_o[i]:
            return (-1, max(1.2 * a, m15_h[i] - m15_c[i] + 0.2 * a))
        return None

    # Archetype 7: M5 12-bar Swing Breakout WITH M15+M30 trend & low ADX (catch EARLY moves!)
    def sig_m5_early_bo(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m30_e50[i]) or math.isnan(m5_sw12_hi[i]): return None
        if m15_e21[i] > m15_e50[i] and m15_e50[i] > m30_e50[i] and m5_c[i] > m5_sw12_hi[i] and m5_c[i] > m5_o[i] and (m5_c[i] - m5_l[i]) > 0.65 * (m5_h[i] - m5_l[i]):
            return (1, 1.8 * a)
        if m15_e21[i] < m15_e50[i] and m15_e50[i] < m30_e50[i] and m5_c[i] < m5_sw12_lo[i] and m5_c[i] < m5_o[i] and (m5_h[i] - m5_c[i]) > 0.65 * (m5_h[i] - m5_l[i]):
            return (-1, 1.8 * a)
        return None

    # Archetype 8: M5 VWAP Pullback + DI (no EMA150/CHOP lag)
    def sig_m5_vwap_pb(i):
        a = m5_atr[i]; vw = vwap[i]
        if math.isnan(a) or a <= 0 or math.isnan(vw) or math.isnan(m15_pdi[i]): return None
        if m5_c[i] > vw and m5_pl[i] <= vw + 0.35 * a and m5_c[i] > m5_o[i] and m5_c[i] > m5_ph[i] and m15_pdi[i] > m15_mdi[i]:
            return (1, max(1.5 * a, m5_c[i] - min(m5_l[i], m5_pl[i]) + 0.2 * a))
        if m5_c[i] < vw and m5_ph[i] >= vw - 0.35 * a and m5_c[i] < m5_o[i] and m5_c[i] < m5_pl[i] and m15_mdi[i] > m15_pdi[i]:
            return (-1, max(1.5 * a, max(m5_h[i], m5_ph[i]) - m5_c[i] + 0.2 * a))
        return None

    # Archetype 9: M5 Asian Range (ASH/ASL) BREAKOUT & Continuation (not fade!)
    def sig_ash_bo(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(ash[i]) or math.isnan(m15_e50[i]): return None
        if m5_pc[i] <= ash[i] and m5_c[i] > ash[i] and m5_c[i] > m5_o[i] and m15_c[i] > m15_e50[i]:
            return (1, 1.8 * a)
        if m5_pc[i] >= asl[i] and m5_c[i] < asl[i] and m5_c[i] < m5_o[i] and m15_c[i] < m15_e50[i]:
            return (-1, 1.8 * a)
        return None

    # Archetype 10: M5 Displacement Candle Momentum (trade WITH real displacement, >1.4*ATR5 body!)
    def sig_m5_disp(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m15_e50[i]) or math.isnan(m30_e50[i]): return None
        body = abs(m5_c[i] - m5_o[i]); rng = m5_h[i] - m5_l[i]
        if rng <= 0 or body < 1.2 * a or body > 2.6 * a: return None
        if m5_c[i] > m5_o[i] and (m5_c[i] - m5_l[i]) / rng >= 0.75 and m15_c[i] > m15_e50[i] and m15_e50[i] > m30_e50[i]:
            return (1, 1.8 * a)
        if m5_c[i] < m5_o[i] and (m5_h[i] - m5_c[i]) / rng >= 0.75 and m15_c[i] < m15_e50[i] and m15_e50[i] < m30_e50[i]:
            return (-1, 1.8 * a)
        return None

    # Archetype 11: M5 Momentum Exhaustion Fade (fade >1.8*ATR5 freak spike candle inside high CHOP!)
    def sig_m5_climax_fade(i):
        a = m5_atr[i]
        if math.isnan(a) or a <= 0 or math.isnan(m5_e21[i]) or math.isnan(m15_chop[i]): return None
        rng = m5_h[i] - m5_l[i]
        if rng < 1.6 * a: return None
        if m5_c[i] < m5_o[i] and (m5_c[i] - m5_l[i]) / rng >= 0.45 and m5_l[i] < m5_e21[i] - 1.5 * a:
            return (1, max(1.5 * a, m5_c[i] - m5_l[i] + 0.2 * a))
        if m5_c[i] > m5_o[i] and (m5_h[i] - m5_c[i]) / rng >= 0.45 and m5_h[i] > m5_e21[i] + 1.5 * a:
            return (-1, max(1.5 * a, m5_h[i] - m5_c[i] + 0.2 * a))
        return None

    # Archetype 12: M15 EMA21/50 Trend + M5 RSI(14) crossover 50 (clean regime-independent momentum shift)
    def sig_m5_rsi50_m15(i):
        a = m5_atr[i]; r = m5_rsi[i]
        if math.isnan(a) or a <= 0 or math.isnan(r) or math.isnan(m15_e50[i]): return None
        # M5 pull-and-turn: m5_c crosses back over m5_e9 in direction of M15
        if math.isnan(m5_e9[i]) or math.isnan(m5_pc[i]): return None
        if m15_e21[i] > m15_e50[i] and m5_pc[i] <= m5_e9[i] and m5_c[i] > m5_e9[i] and m5_c[i] > m5_o[i] and 45 <= r <= 65:
            return (1, 1.8 * a)
        if m15_e21[i] < m15_e50[i] and m5_pc[i] >= m5_e9[i] and m5_c[i] < m5_e9[i] and m5_c[i] < m5_o[i] and 35 <= r <= 55:
            return (-1, 1.8 * a)
        return None

    # Run all archetypes on active windows AND 24h (excluding rollover 20-23)
    w_sge_lon_ny = (1, 2, 3, 6, 7, 8, 13, 14, 15, 16, 17)
    w_lon_ny = (7, 8, 13, 14, 15, 16, 17)
    w_ny = (13, 14, 15, 16, 17)
    w_no_roll = tuple(range(0, 19))

    run_signals("A1. M5 RSI5<25/>75 PB (M15 trend) SLN", sig_m5_rsi5_pb, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A1b. M5 RSI5<25/>75 PB (M15 trend) LN", sig_m5_rsi5_pb, "m5", w_lon_ny, rr=3.0)
    run_signals("A2. M5 BB(20,2) Rev (M30 trend) SLN", sig_m5_bb_rev_m30, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A2b. M5 BB(20,2) Rev (M30 trend) 00-18", sig_m5_bb_rev_m30, "m5", w_no_roll, rr=3.0)
    run_signals("A3. M5 BB(20,2) Pure MR SLN", sig_m5_bb_pure_mr, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A3b. M5 BB(20,2) Pure MR 00-18 (2R)", sig_m5_bb_pure_mr, "m5", w_no_roll, rr=2.0)
    run_signals("A4. M15 8-bar BO (M30 trend+DI) SLN", sig_m15_bo_m30, "m15", w_sge_lon_ny, rr=3.0)
    run_signals("A4b. M15 8-bar BO (M30 trend+DI) 00-18", sig_m15_bo_m30, "m15", w_no_roll, rr=3.0)
    run_signals("A5. M15 EMA21 PB (M30 trend+DI+ADX18) 00-18", sig_m15_pb_m30, "m15", w_no_roll, rr=3.0)
    run_signals("A5b. M15 EMA21 PB (M30+DI+ADX18) Lock", sig_m15_pb_m30, "m15", w_no_roll, rr=3.0, use_lock=True)
    run_signals("A6. M15 8-bar Sweep Fade 00-18", sig_m15_sw8_fade, "m15", w_no_roll, rr=3.0)
    run_signals("A6b. M15 8-bar Sweep Fade SLN", sig_m15_sw8_fade, "m15", w_sge_lon_ny, rr=3.0)
    run_signals("A7. M5 12-bar BO (M15+M30 trend) SLN", sig_m5_early_bo, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A7b. M5 12-bar BO (M15+M30 trend) NY", sig_m5_early_bo, "m5", w_ny, rr=3.0)
    run_signals("A8. M5 VWAP PB + M15 DI SLN", sig_m5_vwap_pb, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A8b. M5 VWAP PB + M15 DI LN", sig_m5_vwap_pb, "m5", w_lon_ny, rr=3.0)
    run_signals("A9. ASH/ASL Breakout (M15 EMA50) LN+NY", sig_ash_bo, "m5", w_lon_ny, rr=3.0)
    run_signals("A10. M5 Displacement (M15+M30) SLN", sig_m5_disp, "m5", w_sge_lon_ny, rr=3.0)
    run_signals("A10b. M5 Displacement (M15+M30) 00-18", sig_m5_disp, "m5", w_no_roll, rr=3.0)
    run_signals("A11. M5 Climax Fade 00-18", sig_m5_climax_fade, "m5", w_no_roll, rr=3.0)
    run_signals("A12. M5 EMA9 Cross (M15 trend) SLN", sig_m5_rsi50_m15, "m5", w_sge_lon_ny, rr=3.0)


if __name__ == "__main__":
    md = load_cache("utc_eu")
    diagnose_round1(md)
    scan_sl_and_adx(md)
