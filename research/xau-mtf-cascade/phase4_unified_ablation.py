"""Phase 4 Unified Cascade Ablation: VWAP Pullback + M5 12-Bar Breakout + M1 Sniper Entry.
STRICTLY Train (60%) + Validation (20%). Test (20%) stays LOCKED until ONE final winner is chosen!"""
from dataclasses import dataclass
import json
import math
from pathlib import Path
from typing import Tuple
import numpy as np
from features import load_cache

OUT_DIR = Path(__file__).resolve().parent / "outputs"


@dataclass
class UnifiedCfg:
    label: str = ""
    allowed_hours: Tuple[int, ...] = (7, 8, 13, 14, 15, 16, 17)
    bo_allowed_hours: Tuple[int, ...] = (13, 14, 15, 16, 17)  # optional separate hours for BO
    use_vwap_pb: bool = True
    use_bo12: bool = True
    use_m15_ema: bool = True
    use_m30_ema: bool = True
    use_m15_di: bool = True
    use_m30_di: bool = False
    use_vwap_gate_bo: bool = False
    adx_max: float = 28.0           # 100 = disabled
    adx_min: float = 0.0
    max_chop: float = 100.0
    min_ker: float = 0.0
    vwap_pb_tol: float = 0.35
    vwap_sl_mult: float = 1.6
    bo_sl_mult: float = 1.8
    bo_min_close_pos: float = 0.60
    use_wick_filter: bool = False
    max_opp_wick_body: float = 0.90
    use_runway_guard: bool = False
    runway_mult: float = 0.60
    use_spike_guard: bool = True
    max_vol_ratio: float = 2.4
    min_vol_ratio: float = 0.0
    # M1 Sniper
    vwap_m1_mode: str = "none"      # "none", "retrace", "ema9", "confirm"
    bo_m1_mode: str = "none"
    retrace_pct: float = 0.20
    m1_wait: int = 8
    m1_require_prev_brk: bool = True
    # Exit
    rr_target: float = 3.0
    use_lock: bool = False
    lock1_t: float = 1.60
    lock1_s: float = 0.10
    lock2_t: float = 2.30
    lock2_s: float = 1.25
    max_hold_m1: int = 480
    eod_utc_min: int = 19 * 60 + 45
    fri_cutoff_min: int = 15 * 60
    max_tr_day: int = 4
    max_ls_day: int = 2
    cooldown_m1: int = 20
    risk_pct: float = 1.0
    # Cost
    slip_per_side: float = 0.05
    comm_per_side: float = 0.035
    spread_floor: float = 0.0
    spread_mult: float = 1.0


def build_m30_arrays(md):
    """Exact causal M30 EMA21, EMA50, +DI, -DI, ADX computed directly from M1 UTC 30m buckets."""
    n = md.n
    e21 = np.full(n, np.nan); e50 = np.full(n, np.nan)
    pdi = np.full(n, np.nan); mdi = np.full(n, np.nan); adx = np.full(n, np.nan)
    slot_arr = md.day_key * 100 + md.hour_utc * 2 + (md.minute_utc // 30)
    prev_s = -1
    h = l = c = np.nan
    pc = ph = pl = np.nan
    se21, se50, satr, spdm, smdm, sdx = [], [], [], [], [], []
    ce21 = ce50 = catr = cpdm = cmdm = cadx = cpdi = cmdi = np.nan
    a21 = 2.0 / 22.0; a50 = 2.0 / 51.0
    for i in range(n):
        sl = int(slot_arr[i])
        if prev_s != -1 and sl != prev_s:
            if math.isnan(pc):
                tr = h - l; pdm = 0.0; mdm = 0.0
            else:
                tr = max(h - l, abs(h - pc), abs(l - pc))
                up = h - ph; dn = pl - l
                pdm = up if (up > dn and up > 0) else 0.0
                mdm = dn if (dn > up and dn > 0) else 0.0
            if math.isnan(ce21):
                se21.append(c)
                if len(se21) >= 21: ce21 = sum(se21) / 21.0
            else:
                ce21 = a21 * c + (1.0 - a21) * ce21
            if math.isnan(ce50):
                se50.append(c)
                if len(se50) >= 50: ce50 = sum(se50) / 50.0
            else:
                ce50 = a50 * c + (1.0 - a50) * ce50
            if math.isnan(catr):
                satr.append(tr)
                if len(satr) >= 14: catr = sum(satr) / 14.0
            else:
                catr = (catr * 13.0 + tr) / 14.0
            if math.isnan(cpdm):
                spdm.append(pdm)
                if len(spdm) >= 14: cpdm = sum(spdm) / 14.0
            else:
                cpdm = (cpdm * 13.0 + pdm) / 14.0
            if math.isnan(cmdm):
                smdm.append(mdm)
                if len(smdm) >= 14: cmdm = sum(smdm) / 14.0
            else:
                cmdm = (cmdm * 13.0 + mdm) / 14.0
            if not math.isnan(catr) and catr > 0 and not math.isnan(cpdm):
                cpdi = 100.0 * cpdm / catr; cmdi = 100.0 * cmdm / catr
                dx = 100.0 * abs(cpdi - cmdi) / (cpdi + cmdi) if (cpdi + cmdi) > 0 else 0.0
                if math.isnan(cadx):
                    sdx.append(dx)
                    if len(sdx) >= 14: cadx = sum(sdx) / 14.0
                else:
                    cadx = (cadx * 13.0 + dx) / 14.0
            pc, ph, pl = c, h, l
        if sl != prev_s:
            prev_s = sl; h = float(md.high[i]); l = float(md.low[i]); c = float(md.close[i])
        else:
            hi_ = float(md.high[i]); lo_ = float(md.low[i])
            if hi_ > h: h = hi_
            if lo_ < l: l = lo_
            c = float(md.close[i])
        e21[i] = ce21; e50[i] = ce50; pdi[i] = cpdi; mdi[i] = cmdi; adx[i] = cadx
    return e21, e50, pdi, mdi, adx


def run_unified(md, m30, cfg: UnifiedCfg, start_idx: int, end_idx: int):
    m30_e21, m30_e50, m30_pdi, m30_mdi, m30_adx = m30
    op = md.open; hi = md.high; lo = md.low; cl = md.close
    t_utc = md.t_utc; hr = md.hour_utc; mn = md.minute_utc; dow = md.dow_pine; dk = md.day_key
    sp_arr = md.eff_spread
    m5_new = md.m5_is_new
    m5_o = md.m5_o; m5_h = md.m5_h; m5_l = md.m5_l; m5_c = md.m5_c
    m5_ph = md.m5_ph; m5_pl = md.m5_pl
    m5_atr = md.m5_atr14; m5_atr288 = md.m5_atr288_med
    m5_sw12_hi = md.m5_sw12_hi; m5_sw12_lo = md.m5_sw12_lo
    m15_e21 = md.m15_ema21; m15_e50 = md.m15_ema50
    m15_adx = md.m15_adx14; m15_pdi = md.m15_pdi14; m15_mdi = md.m15_mdi14
    m15_chop = md.m15_chop14; m15_ker = md.m15_ker10
    vwap = md.vwap_d; pdh = md.pdh; pdl = md.pdl; ash = md.ash; asl = md.asl
    ema9_1 = md.ema9_1

    hm_vw = np.zeros(24, dtype=bool)
    hm_bo = np.zeros(24, dtype=bool)
    for hh in cfg.allowed_hours: hm_vw[hh] = True
    for hh in cfg.bo_allowed_hours: hm_bo[hh] = True
    hm_any = hm_vw | hm_bo

    slip = cfg.slip_per_side; comm_s = cfg.comm_per_side
    eq = 10000.0
    pos = 0; entry = 0.0; qty = 0.0; sl = 0.0; tp = 0.0; sld = 0.0
    e_idx = 0; e_time = 0; e_hr = 0; e_comm = 0.0; e_day = 0; e_setup = ""
    lock_st = 0; pend_close = None; pend_entry = None
    armed_d = 0; armed_setup = ""; armed_exp = -1; armed_dist = 0.0
    armed_tgt = 0.0; armed_hit = False; armed_slref = 0.0; armed_mode = "none"
    armed_bar_hi = 0.0; armed_bar_lo = 0.0; armed_atr = 0.0

    cur_d = -1; tr_d = 0; ls_d = 0; last_ex = -999999
    trades = []
    tr_days = {}; active_days = set()
    s0 = max(start_idx, 300); e0 = min(end_idx, md.n)

    def get_sp(k):
        s = sp_arr[k] * cfg.spread_mult
        return s if s > cfg.spread_floor else cfg.spread_floor

    def close_pos(idx, raw_px, reason):
        nonlocal eq, pos, pend_close, last_ex, ls_d
        sp = get_sp(idx)
        ex = (raw_px - slip) if pos == 1 else (raw_px + sp + slip)
        pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
        eq += pnl
        r_m = pnl / max(sld * qty, 1e-9)
        trades.append(dict(
            side=pos, setup=e_setup, entry_idx=e_idx, exit_idx=idx,
            entry_time=e_time, exit_time=int(t_utc[idx]), entry_hour=e_hr,
            entry_price=entry, exit_price=ex, qty=qty, sl_dist=sld,
            pnl=pnl, r_mult=r_m, reason=reason, day_key=e_day,
            comm=e_comm + qty * comm_s, hold_min=idx - e_idx,
        ))
        tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
        if pnl < 0: ls_d += 1
        pos = 0; pend_close = None; last_ex = idx

    for i in range(s0, e0):
        d = int(dk[i]); h = int(hr[i]); m = int(mn[i]); umin = h * 60 + m; dw = int(dow[i])
        if d != cur_d:
            cur_d = d; tr_d = 0; ls_d = 0; armed_d = 0
        if hm_any[h] and dw in (2, 3, 4, 5, 6):
            active_days.add(d)
        oi = op[i]; hi_ = hi[i]; lo_ = lo[i]; ci = cl[i]

        if pend_close is not None and pos != 0:
            close_pos(i, oi, pend_close)
        if pend_entry is not None:
            sd, stp, sl_dist_hint, sl_ref = pend_entry
            pend_entry = None
            if pos == 0:
                sp = get_sp(i)
                ex = (oi + sp + slip) if sd == 1 else (oi - slip)
                dist = max(sl_dist_hint, 8.0 * sp, ex * 0.0005)
                dist = min(dist, ex * 0.006)
                q = (eq * (cfg.risk_pct / 100.0)) / dist
                pos = sd; entry = ex; qty = q; sld = dist
                sl = ex - sd * dist; tp = ex + sd * dist * cfg.rr_target
                e_idx = i; e_time = int(t_utc[i]); e_hr = h; e_day = d; e_setup = stp
                e_comm = q * comm_s; lock_st = 0; tr_d += 1

        if pos != 0:
            sp = get_sp(i)
            if pos == 1:
                if oi <= sl: close_pos(i, oi, "SL" if lock_st == 0 else f"Lock{lock_st}")
                elif oi >= tp: close_pos(i, oi, "TP")
                elif lo_ <= sl: close_pos(i, sl, "SL" if lock_st == 0 else f"Lock{lock_st}")
                elif hi_ >= tp: close_pos(i, tp, "TP")
            else:
                slb = sl - sp; tpb = tp - sp
                if oi >= slb: close_pos(i, oi, "SL" if lock_st == 0 else f"Lock{lock_st}")
                elif oi <= tpb: close_pos(i, oi, "TP")
                elif hi_ >= slb: close_pos(i, slb, "SL" if lock_st == 0 else f"Lock{lock_st}")
                elif lo_ <= tpb: close_pos(i, tpb, "TP")
            if pos != 0:
                if umin >= cfg.eod_utc_min or (dw == 6 and umin >= cfg.eod_utc_min - 30):
                    pend_close = "EOD"
                elif i - e_idx >= cfg.max_hold_m1:
                    pend_close = "TimeExit"
                elif cfg.use_lock:
                    rn = pos * (ci - entry) / sld
                    if lock_st < 2 and rn >= cfg.lock2_t:
                        ns = entry + pos * sld * cfg.lock2_s
                        if pos * (ci - ns) > 0: sl = ns; lock_st = 2
                    elif lock_st < 1 and rn >= cfg.lock1_t:
                        ns = entry + pos * sld * cfg.lock1_s
                        if pos * (ci - ns) > 0: sl = ns; lock_st = 1
                armed_d = 0
                continue

        if armed_d != 0 and (i > armed_exp or umin >= cfg.eod_utc_min - 15 or (dw == 6 and umin >= cfg.fri_cutoff_min)):
            armed_d = 0

        can = (
            hm_any[h] and dw in (2, 3, 4, 5, 6)
            and umin < cfg.eod_utc_min - 15
            and not (dw == 6 and umin >= cfg.fri_cutoff_min)
            and tr_d < cfg.max_tr_day and ls_d < cfg.max_ls_day
            and (i - last_ex) >= cfg.cooldown_m1
        )
        if not can:
            armed_d = 0
            continue

        if m5_new[i]:
            a = m5_atr[i]; vw = vwap[i]; adx = m15_adx[i]
            if not (math.isnan(a) or a <= 0 or math.isnan(vw) or math.isnan(m5_ph[i])):
                vol_ok = True
                a2 = m5_atr288[i]
                if cfg.use_spike_guard and not math.isnan(a2) and a2 > 0:
                    vr = a / a2
                    if vr > cfg.max_vol_ratio or vr < cfg.min_vol_ratio:
                        vol_ok = False
                rng = m5_h[i] - m5_l[i]
                if cfg.use_spike_guard and rng > 2.8 * a:
                    vol_ok = False
                if get_sp(i) > 0.15 * max(a, 0.01):
                    vol_ok = False

                if vol_ok and rng > 0:
                    # Unified Layer 1 — M15 + M30 Emerging Trend Regime
                    up_ok = True; dn_ok = True
                    if cfg.use_m15_ema:
                        if math.isnan(m15_e50[i]): up_ok = dn_ok = False
                        else:
                            up_ok = up_ok and m15_e21[i] > m15_e50[i]
                            dn_ok = dn_ok and m15_e21[i] < m15_e50[i]
                    if cfg.use_m30_ema:
                        if math.isnan(m30_e50[i]): up_ok = dn_ok = False
                        else:
                            up_ok = up_ok and m30_e21[i] > m30_e50[i]
                            dn_ok = dn_ok and m30_e21[i] < m30_e50[i]
                    if cfg.use_m15_di:
                        if math.isnan(m15_pdi[i]): up_ok = dn_ok = False
                        else:
                            up_ok = up_ok and m15_pdi[i] > m15_mdi[i]
                            dn_ok = dn_ok and m15_mdi[i] > m15_pdi[i]
                    if cfg.use_m30_di:
                        if math.isnan(m30_pdi[i]): up_ok = dn_ok = False
                        else:
                            up_ok = up_ok and m30_pdi[i] > m30_mdi[i]
                            dn_ok = dn_ok and m30_mdi[i] < m30_pdi[i]
                    if cfg.adx_max < 99.0 or cfg.adx_min > 0.0:
                        if math.isnan(adx) or not (cfg.adx_min <= adx < cfg.adx_max):
                            up_ok = dn_ok = False
                    if cfg.max_chop < 99.0:
                        if math.isnan(m15_chop[i]) or m15_chop[i] > cfg.max_chop:
                            up_ok = dn_ok = False
                    if cfg.min_ker > 0.0:
                        if math.isnan(m15_ker[i]) or m15_ker[i] < cfg.min_ker:
                            up_ok = dn_ok = False

                    sig_d = 0; sig_s = ""; sig_dist = 0.0; sig_slref = 0.0; sig_mode = "none"
                    c5 = m5_c[i]; o5 = m5_o[i]; h5 = m5_h[i]; l5 = m5_l[i]

                    # Setup A: Daily VWAP Pullback & Reclaim
                    if cfg.use_vwap_pb and hm_vw[h]:
                        if up_ok and c5 > vw and m5_pl[i] <= vw + cfg.vwap_pb_tol * a and c5 > o5 and c5 > m5_ph[i]:
                            sig_d = 1; sig_s = "VWAP"
                            sig_slref = min(l5, m5_pl[i]) - 0.2 * a
                            sig_dist = max(cfg.vwap_sl_mult * a, c5 - sig_slref)
                            sig_mode = cfg.vwap_m1_mode
                        elif dn_ok and c5 < vw and m5_ph[i] >= vw - cfg.vwap_pb_tol * a and c5 < o5 and c5 < m5_pl[i]:
                            sig_d = -1; sig_s = "VWAP"
                            sig_slref = max(h5, m5_ph[i]) + 0.2 * a
                            sig_dist = max(cfg.vwap_sl_mult * a, sig_slref - c5)
                            sig_mode = cfg.vwap_m1_mode

                    # Setup B: M5 12-Bar Structural Breakout
                    if sig_d == 0 and cfg.use_bo12 and hm_bo[h] and not math.isnan(m5_sw12_hi[i]):
                        vw_up = (not cfg.use_vwap_gate_bo) or (c5 > vw)
                        vw_dn = (not cfg.use_vwap_gate_bo) or (c5 < vw)
                        if up_ok and vw_up and c5 > m5_sw12_hi[i] and c5 > o5 and (c5 - l5) / rng >= cfg.bo_min_close_pos:
                            sig_d = 1; sig_s = "BO12"
                            sig_dist = cfg.bo_sl_mult * a
                            sig_slref = c5 - sig_dist
                            sig_mode = cfg.bo_m1_mode
                        elif dn_ok and vw_dn and c5 < m5_sw12_lo[i] and c5 < o5 and (h5 - c5) / rng >= cfg.bo_min_close_pos:
                            sig_d = -1; sig_s = "BO12"
                            sig_dist = cfg.bo_sl_mult * a
                            sig_slref = c5 + sig_dist
                            sig_mode = cfg.bo_m1_mode

                    # Optional Wick Trap & Runway Guard
                    if sig_d != 0 and cfg.use_wick_filter:
                        body = max(abs(c5 - o5), 0.05 * a)
                        if sig_d == 1 and (h5 - max(c5, o5)) > body * cfg.max_opp_wick_body:
                            sig_d = 0
                        elif sig_d == -1 and (min(c5, o5) - l5) > body * cfg.max_opp_wick_body:
                            sig_d = 0
                    if sig_d != 0 and cfg.use_runway_guard:
                        if sig_d == 1:
                            for obs in (pdh[i], ash[i]):
                                if not math.isnan(obs) and 0 < (obs - c5) < cfg.runway_mult * a:
                                    sig_d = 0; break
                        else:
                            for obs in (pdl[i], asl[i]):
                                if not math.isnan(obs) and 0 < (c5 - obs) < cfg.runway_mult * a:
                                    sig_d = 0; break

                    if sig_d != 0:
                        if sig_mode == "none":
                            pend_entry = (sig_d, sig_s, sig_dist, sig_slref)
                            armed_d = 0
                        else:
                            armed_d = sig_d; armed_setup = sig_s; armed_exp = i + cfg.m1_wait
                            armed_dist = sig_dist; armed_slref = sig_slref; armed_mode = sig_mode
                            armed_tgt = c5 - sig_d * cfg.retrace_pct * rng
                            armed_hit = False; armed_bar_hi = h5; armed_bar_lo = l5; armed_atr = a

        # Layer 3 — M1 Precision Sniper Entry
        if armed_d != 0 and i <= armed_exp and pend_entry is None:
            if armed_d * (ci - armed_slref) <= 0:
                armed_d = 0
            else:
                trig = False
                if armed_mode == "retrace":
                    if (armed_d == 1 and lo_ <= armed_tgt) or (armed_d == -1 and hi_ >= armed_tgt):
                        armed_hit = True
                    if armed_hit:
                        if not cfg.m1_require_prev_brk:
                            if (armed_d == 1 and ci > oi) or (armed_d == -1 and ci < oi):
                                trig = True
                        else:
                            if (armed_d == 1 and ci > oi and ci > hi[i - 1]) or (armed_d == -1 and ci < oi and ci < lo[i - 1]):
                                trig = True
                elif armed_mode == "retrace_imm":
                    if (armed_d == 1 and lo_ <= armed_tgt and ci > oi) or (armed_d == -1 and hi_ >= armed_tgt and ci < oi):
                        trig = True
                elif armed_mode == "ema9":
                    e9 = ema9_1[i]
                    if not math.isnan(e9):
                        if (armed_d == 1 and lo_ <= e9 and ci > oi and ci > e9) or (armed_d == -1 and hi_ >= e9 and ci < oi and ci < e9):
                            trig = True
                elif armed_mode == "confirm":
                    if (armed_d == 1 and ci > oi and ci > hi[i - 1]) or (armed_d == -1 and ci < oi and ci < lo[i - 1]):
                        trig = True
                if trig:
                    d_use = max(armed_dist * 0.80, abs(ci - armed_slref)) if armed_mode in ("retrace", "retrace_imm", "ema9") else armed_dist
                    pend_entry = (armed_d, armed_setup, d_use, armed_slref)
                    armed_d = 0

    pa = np.array([t["pnl"] for t in trades]) if trades else np.zeros(0)
    ra = np.array([t["r_mult"] for t in trades]) if trades else np.zeros(0)
    sa = np.array([t["side"] for t in trades]) if trades else np.zeros(0)
    if len(pa) == 0:
        return trades, dict(n=0, ad=0, wr=0, pf=0, pay=0, sh=0, sh_t=0, dd=0, lpf=0, spf=0, net=0, max_cl=0, avg_r=0)
    gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
    pf = float(gp / gl) if gl > 0 else 99.9
    aw = float(pa[pa > 0].mean()) if (pa > 0).any() else 0.0
    al = float(-pa[pa < 0].mean()) if (pa < 0).any() else 1.0
    eqc = np.concatenate(([10000.0], 10000.0 + np.cumsum(pa)))
    pk = np.maximum.accumulate(eqc)
    dd = float(((pk - eqc) / np.maximum(pk, 1e-9) * 100.0).max())
    na = max(1, len(active_days))
    rd = np.zeros(na); ce = 10000.0
    for k, dp in enumerate(list(tr_days.values())[:na]):
        rd[k] = dp / max(ce, 1.0); ce += dp
    sh = float(rd.mean() / rd.std(ddof=1) * math.sqrt(252.0)) if (na > 1 and rd.std(ddof=1) > 0) else 0.0
    sh_t = float(ra.mean() / ra.std(ddof=1) * math.sqrt(min(252, len(ra)))) if (len(ra) >= 2 and ra.std(ddof=1) > 0) else 0.0
    max_cl = cl_c = 0
    for p in pa:
        if p < 0: cl_c += 1; max_cl = max(max_cl, cl_c)
        else: cl_c = 0
    lm = sa == 1; sm = sa == -1
    lpf = float(pa[lm & (pa > 0)].sum() / max(1e-9, -pa[lm & (pa < 0)].sum())) if lm.any() else 0.0
    spf = float(pa[sm & (pa > 0)].sum() / max(1e-9, -pa[sm & (pa < 0)].sum())) if sm.any() else 0.0
    return trades, dict(
        n=len(pa), act_d=len(tr_days), ad=round(len(pa)/max(1,len(tr_days)), 2),
        wr=round(float((pa>0).mean()*100), 1), pf=round(pf, 3), pay=round(aw/max(al,1e-9), 2),
        sh=round(sh, 2), sh_t=round(sh_t, 2), dd=round(dd, 1), max_cl=max_cl,
        avg_r=round(float(ra.mean()), 4),
        lpf=round(min(lpf,9.99), 2), spf=round(min(spf,9.99), 2),
        ln=int(lm.sum()), sn=int(sm.sum()),
        net=round(float(pa.sum()/100.0), 1),
    )


def main():
    md = load_cache("utc_eu")
    m30 = build_m30_arrays(md)

    def test(lbl, cfg):
        _, tr = run_unified(md, m30, cfg, 0, md.train_end)
        _, va = run_unified(md, m30, cfg, md.train_end, md.val_end)
        tag = " ***" if (tr["pf"] >= 1.30 and va["pf"] >= 1.35) else (" *" if (tr["pf"] >= 1.20 and va["pf"] >= 1.20) else "")
        print(f"{lbl:44s} | TR:{tr['n']:3d}({tr['ad']:.2f}) WR={tr['wr']:4.1f}% PF={tr['pf']:4.2f} Pay={tr['pay']:.2f} Sh={tr['sh']:+5.2f} DD={tr['dd']:4.1f}% [{tr['lpf']:.2f}/{tr['spf']:.2f}] | VA:{va['n']:3d}({va['ad']:.2f}) WR={va['wr']:4.1f}% PF={va['pf']:4.2f} Pay={va['pay']:.2f} Sh={va['sh']:+5.2f} DD={va['dd']:4.1f}% [{va['lpf']:.2f}/{va['spf']:.2f}]{tag}", flush=True)
        return tr, va

    print("=== A. UNIFIED M15+M30+DI LAYER 1 — ADX CEILING SENSITIVITY (NO CLIFF CHECK) ===")
    for ax in [22, 24, 26, 28, 30, 35, 100]:
        test(f"VWAP(LN)+BO12(NY) M15+M30+DI ADX<{ax}", UnifiedCfg(adx_max=ax))

    print("\n=== B. INDIVIDUAL vs COMBINED & LAYER 1 ABLATION (ADX<28) ===")
    test("Only VWAP_PB (LN) M15+M30+DI ADX<28", UnifiedCfg(use_bo12=False, adx_max=28))
    test("Only BO12 (NY) M15+M30+DI ADX<28", UnifiedCfg(use_vwap_pb=False, adx_max=28))
    test("VWAP+BO12 NO M15_EMA", UnifiedCfg(use_m15_ema=False, adx_max=28))
    test("VWAP+BO12 NO M30_EMA", UnifiedCfg(use_m30_ema=False, adx_max=28))
    test("VWAP+BO12 NO M15_DI", UnifiedCfg(use_m15_di=False, adx_max=28))
    test("VWAP+BO12 +M30_DI", UnifiedCfg(use_m30_di=True, adx_max=28))
    test("VWAP+BO12 +VWAP_gate_on_BO", UnifiedCfg(use_vwap_gate_bo=True, adx_max=28))
    test("VWAP+BO12 +CHOP<=60", UnifiedCfg(max_chop=60, adx_max=28))
    test("VWAP+BO12 +KER>=0.15", UnifiedCfg(min_ker=0.15, adx_max=28))
    test("VWAP+BO12 +WickTrap(0.9)", UnifiedCfg(use_wick_filter=True, adx_max=28))
    test("VWAP+BO12 +Runway(0.6)", UnifiedCfg(use_runway_guard=True, adx_max=28))
    test("VWAP+BO12 (BOTH LN+NY)", UnifiedCfg(bo_allowed_hours=(7,8,13,14,15,16,17), adx_max=28))
    test("VWAP+BO12 (BOTH SGE+LN+NY)", UnifiedCfg(allowed_hours=(1,2,3,6,7,8,13,14,15,16,17), bo_allowed_hours=(1,2,3,6,7,8,13,14,15,16,17), adx_max=28))
    test("VWAP(LN)+BO12(NY) w/o M15_EMA (M30+DI only)", UnifiedCfg(use_m15_ema=False, use_m30_ema=True, use_m15_di=True, adx_max=28))
    test("VWAP(LN)+BO12(LN+NY) ADX<26", UnifiedCfg(bo_allowed_hours=(7,8,13,14,15,16,17), adx_max=26))
    test("VWAP(LN)+BO12(NY) ADX<26", UnifiedCfg(adx_max=26))
    test("VWAP(07-17)+BO12(NY) ADX<26", UnifiedCfg(allowed_hours=tuple(range(7,18)), adx_max=26))

    print("\n=== C. M1 PRECISION SNIPER ENTRY ABLATION (VWAP LN + BO12 NY, ADX<26) ===")
    for vm, bm, rp in [
        ("none", "none", 0.20),
        ("none", "retrace", 0.20),
        ("none", "retrace", 0.25),
        ("retrace", "retrace", 0.20),
        ("retrace", "retrace", 0.15),
        ("retrace_imm", "retrace_imm", 0.20),
        ("ema9", "retrace", 0.20),
        ("ema9", "ema9", 0.20),
        ("none", "ema9", 0.20),
        ("confirm", "confirm", 0.20),
        ("none", "confirm", 0.20),
    ]:
        test(f"M1 vw={vm} bo={bm} ret={rp:.2f}", UnifiedCfg(vwap_m1_mode=vm, bo_m1_mode=bm, retrace_pct=rp, adx_max=26))

    print("\n=== D. EXIT ARCHITECTURE: PURE 3R vs 2-STAGE PROFIT LOCK & SL WIDTH ===")
    for lbl, kw in [
        ("Pure 3.0R (none/retrace20)", dict(vwap_m1_mode="none", bo_m1_mode="retrace", rr_target=3.0)),
        ("Pure 3.0R (ret20/ret20)", dict(vwap_m1_mode="retrace", bo_m1_mode="retrace", rr_target=3.0)),
        ("Pure 3.0R (none/none)", dict(vwap_m1_mode="none", bo_m1_mode="none", rr_target=3.0)),
        ("Lock +1.6/+2.3 -> +0.1/+1.25 (n/r20)", dict(vwap_m1_mode="none", bo_m1_mode="retrace", use_lock=True)),
        ("Lock +1.7/+2.4 -> +0.1/+1.25 (n/r20)", dict(vwap_m1_mode="none", bo_m1_mode="retrace", use_lock=True, lock1_t=1.7, lock2_t=2.4)),
        ("Lock +1.5/+2.25 -> +0.1/+1.25 (n/n)", dict(vwap_m1_mode="none", bo_m1_mode="none", use_lock=True, lock1_t=1.5, lock2_t=2.25)),
        ("Lock +1.6/+2.3 -> +0.1/+1.25 (n/n)", dict(vwap_m1_mode="none", bo_m1_mode="none", use_lock=True)),
        ("Pure 2.5R (n/r20)", dict(vwap_m1_mode="none", bo_m1_mode="retrace", rr_target=2.5)),
        ("Pure 3.5R (n/r20)", dict(vwap_m1_mode="none", bo_m1_mode="retrace", rr_target=3.5)),
        ("SL vwap=2.0 bo=2.2 (n/r20) 3R", dict(vwap_m1_mode="none", bo_m1_mode="retrace", vwap_sl_mult=2.0, bo_sl_mult=2.2)),
        ("SL vwap=2.0 bo=2.2 (n/n) 3R", dict(vwap_m1_mode="none", bo_m1_mode="none", vwap_sl_mult=2.0, bo_sl_mult=2.2)),
        ("SL vwap=1.8 bo=2.0 (n/r20) 3R", dict(vwap_m1_mode="none", bo_m1_mode="retrace", vwap_sl_mult=1.8, bo_sl_mult=2.0)),
        ("SL vwap=1.4 bo=1.6 (n/r20) 3R", dict(vwap_m1_mode="none", bo_m1_mode="retrace", vwap_sl_mult=1.4, bo_sl_mult=1.6)),
        ("MaxHold 720m (12h) (n/r20) 3R", dict(vwap_m1_mode="none", bo_m1_mode="retrace", max_hold_m1=720)),
        ("MaxHold 360m (6h) (n/r20) 3R", dict(vwap_m1_mode="none", bo_m1_mode="retrace", max_hold_m1=360)),
    ]:
        test(lbl, UnifiedCfg(adx_max=26, **kw))

    print("\n=== E. QUARTER-BY-QUARTER & SETUP BREAKDOWN FOR TOP CANDIDATE ===")
    cand = UnifiedCfg(adx_max=26, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, rr_target=3.0)
    tr_t, tr_m = run_unified(md, m30, cand, 0, md.train_end)
    va_t, va_m = run_unified(md, m30, cand, md.train_end, md.val_end)
    for tag, ts in [("TRAIN", tr_t), ("VAL", va_t)]:
        print(f"  [{tag}] Setup breakdown:")
        for st in ("VWAP", "BO12"):
            sub = [t for t in ts if t["setup"] == st]
            rs = [t["r_mult"] for t in sub]
            wr = np.mean([r > 0 for r in rs]) * 100 if rs else 0
            gp = sum(t["pnl"] for t in sub if t["pnl"] > 0)
            gl = -sum(t["pnl"] for t in sub if t["pnl"] < 0)
            print(f"    {st:4s}: n={len(sub):3d} WR={wr:4.1f}% PF={gp/max(gl,1e-9):.2f} avgR={np.mean(rs):+.3f}R")
        print(f"  [{tag}] Reasons:", {r: sum(1 for t in ts if t["reason"] == r) for r in set(t["reason"] for t in ts)})
        ym_map = {}
        for t in ts:
            ym_map.setdefault(str(t["day_key"])[:6], []).append(t["r_mult"])
        print(f"  [{tag}] Months:", " ".join(f"{k}({len(v)},{sum(v):+.1f}R)" for k, v in sorted(ym_map.items())))


if __name__ == "__main__":
    main()
