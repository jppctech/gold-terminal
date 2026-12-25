"""Fetch 2022-01-01 -> 2024-10-23 M1 from MT5 and run F6 UNTOUCHED across 2022-2024 + 2024-2026 (5 full years!)."""
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import math
import MetaTrader5 as mt5
import numpy as np

DATA_DIR = Path(__file__).resolve().parent / "data"
EU_TZ = ZoneInfo("Europe/Athens")


def broker_to_utc_eu(bt: np.ndarray) -> np.ndarray:
    out = np.empty_like(bt)
    cache = {}
    for i, t in enumerate(bt):
        hk = int(t) // 3600
        off = cache.get(hk)
        if off is None:
            dt_n = datetime.fromtimestamp(hk * 3600, tz=timezone.utc).replace(tzinfo=EU_TZ)
            off = int(dt_n.utcoffset().total_seconds())
            cache[hk] = off
        out[i] = int(t) - off
    return out


def fetch_2022_2024():
    p = DATA_DIR / "M1_2022_2024.npz"
    if p.exists():
        print(f"Already exists: {p}")
        return
    if not mt5.initialize():
        raise RuntimeError(f"MT5 init failed: {mt5.last_error()}")
    try:
        # Fetch in 2 chunks to stay well within MT5 copy limits
        chunks = []
        for s_dt, e_dt in [
            (datetime(2022, 1, 1, tzinfo=timezone.utc), datetime(2023, 6, 30, 23, 59, tzinfo=timezone.utc)),
            (datetime(2023, 7, 1, tzinfo=timezone.utc), datetime(2024, 10, 23, 23, 44, tzinfo=timezone.utc)),
        ]:
            arr = mt5.copy_rates_range("XAUUSD", mt5.TIMEFRAME_M1, s_dt, e_dt)
            if arr is None or len(arr) == 0:
                raise RuntimeError(f"Failed range {s_dt}->{e_dt}: {mt5.last_error()}")
            print(f"Fetched {s_dt.date()}->{e_dt.date()}: n={len(arr):,} zero_sp={int((arr['spread']==0).sum()):,}")
            chunks.append(arr)
        full = np.concatenate(chunks)
        # Deduplicate & sort
        _, uidx = np.unique(full["time"], return_index=True)
        full = full[uidx]
        t_raw = full["time"].astype(np.int64)
        t_utc = broker_to_utc_eu(t_raw)
        np.savez_compressed(
            p,
            time_raw=t_raw,
            time_utc_eu=t_utc,
            open=full["open"].astype(np.float64),
            high=full["high"].astype(np.float64),
            low=full["low"].astype(np.float64),
            close=full["close"].astype(np.float64),
            tick_volume=full["tick_volume"].astype(np.int64),
            spread=full["spread"].astype(np.int64),
        )
        print(f"Saved {p}: n={len(full):,}, {datetime.fromtimestamp(int(t_utc[0]), tz=timezone.utc).date()} -> {datetime.fromtimestamp(int(t_utc[-1]), tz=timezone.utc).date()}")
    finally:
        mt5.shutdown()


def run_f6_on_stream(t_utc, op, hi, lo, cl, vol, sp_usd, label,
                     use_h4_filter=False, use_vwap=True, use_bo12=True,
                     use_lock=True, vwap_m1="retrace", bo_m1="retrace",
                     adx_max=26.0, allowed_vw=(7,8,13,14,15,16,17), allowed_bo=(13,14,15,16,17),
                     bo_sl=1.8, vw_sl=1.6, retrace_pct=0.20, rr=3.0,
                     slip=0.05, comm_s=0.035, sp_floor=0.16,
                     h1_filter=False, h4_ema_len=50, d1_filter=False,
                     vwap_dir_filter_bo=False, bo_len=12,
                     bo_allow_lon=False, m1_wait=8):
    """Streaming single-pass exact replica of F6 (plus optional H1/H4/D1 macro test) over any length M1 array."""
    n = len(t_utc)
    hm_vw = [h in allowed_vw for h in range(24)]
    hm_bo = [h in (allowed_vw if bo_allow_lon else allowed_bo) for h in range(24)]

    # M5 state
    prev_s5 = -1; o5 = h5 = l5 = c5 = np.nan
    po5 = ph5 = pl5 = pc5 = np.nan; co5 = ch5 = cl5 = cc5 = np.nan
    m5_prev_c = m5_prev_h = m5_prev_l = np.nan
    s5_atr, s5_atr288 = [], []
    m5_atr = np.nan; m5_atr288 = np.nan
    hist5_h = []; hist5_l = []
    sw_hi = np.nan; sw_lo = np.nan

    # M15 state
    prev_s15 = -1; h15 = l15 = c15 = np.nan
    m15_prev_c = m15_prev_h = m15_prev_l = np.nan
    s15_e21, s15_e50, s15_atr, s15_pdm, s15_mdm, s15_dx = [], [], [], [], [], []
    m15_e21 = m15_e50 = m15_atr = m15_pdm = m15_mdm = m15_adx = m15_pdi = m15_mdi = np.nan

    # M30 state
    prev_s30 = -1; h30 = l30 = c30 = np.nan
    s30_e21, s30_e50 = [], []
    m30_e21 = m30_e50 = np.nan

    # H1 / H4 / D1 state (causal macro filters)
    prev_sh1 = -1; c_h1 = np.nan; s_h1_21 = []; s_h1_50 = []; h1_e21 = h1_e50 = np.nan
    prev_sh4 = -1; c_h4 = np.nan; s_h4_f = []; s_h4_s = []; h4_ef = h4_es = np.nan
    prev_dc = np.nan; last_c_day = np.nan

    # Daily VWAP
    cur_day = -1; pv_d = 0.0; v_d = 0.0; vwap = np.nan

    # Broker
    eq = 10000.0
    pos = 0; entry = 0.0; qty = 0.0; sl = 0.0; tp = 0.0; sld = 0.0
    e_idx = 0; e_comm = 0.0; e_yr = 0; e_setup = ""; e_day = 0; lock_st = 0
    pend_close = None; pend_entry = None
    armed_d = 0; armed_setup = ""; armed_exp = -1; armed_dist = 0.0
    armed_tgt = 0.0; armed_hit = False; armed_slref = 0.0; armed_mode = "none"
    tr_d = 0; ls_d = 0; last_ex = -999999
    trades = []
    tr_days = {}
    day_cache = {}
    active_days = set()

    a21 = 2.0 / 22.0; a50 = 2.0 / 51.0; a288 = 2.0 / 289.0
    ah4s = 2.0 / (h4_ema_len + 1.0); ah4f = 2.0 / 22.0

    for i in range(n):
        ti = int(t_utc[i])
        day_e = ti // 86400
        info = day_cache.get(day_e)
        if info is None:
            dt = datetime.fromtimestamp(day_e * 86400, tz=timezone.utc)
            info = (dt.year, dt.year * 10000 + dt.month * 100 + dt.day, ((day_e + 4) % 7) + 1)
            day_cache[day_e] = info
        yr, dk, dw = info
        sec_in_d = ti - day_e * 86400
        h = sec_in_d // 3600
        m = (sec_in_d % 3600) // 60
        umin = h * 60 + m
        oi = float(op[i]); hi_ = float(hi[i]); lo_ = float(lo[i]); ci = float(cl[i]); vi = float(vol[i])
        sp = float(sp_usd[i])
        if sp < sp_floor: sp = sp_floor

        if dk != cur_day:
            if cur_day != -1:
                prev_dc = last_c_day
            cur_day = dk; pv_d = 0.0; v_d = 0.0
            tr_d = 0; ls_d = 0; armed_d = 0
        last_c_day = ci

        if (hm_vw[h] or hm_bo[h]) and dw in (2,3,4,5,6):
            active_days.add(dk)

        # M5 bucket
        s5 = dk * 1000 + h * 12 + (m // 5)
        new5 = False
        if prev_s5 != -1 and s5 != prev_s5:
            new5 = True
            po5, ph5, pl5, pc5 = co5, ch5, cl5, cc5
            co5, ch5, cl5, cc5 = o5, h5, l5, c5
            if len(hist5_h) >= bo_len:
                sw_hi = max(hist5_h[-bo_len:])
                sw_lo = min(hist5_l[-bo_len:])
            hist5_h.append(ch5); hist5_l.append(cl5)
            if len(hist5_h) > bo_len + 2:
                hist5_h.pop(0); hist5_l.pop(0)
            tr5 = (ch5 - cl5) if math.isnan(m5_prev_c) else max(ch5 - cl5, abs(ch5 - m5_prev_c), abs(cl5 - m5_prev_c))
            if math.isnan(m5_atr):
                s5_atr.append(tr5)
                if len(s5_atr) >= 14: m5_atr = sum(s5_atr) / 14.0
            else:
                m5_atr = (m5_atr * 13.0 + tr5) / 14.0
            if not math.isnan(m5_atr):
                if math.isnan(m5_atr288):
                    s5_atr288.append(m5_atr)
                    if len(s5_atr288) >= 288: m5_atr288 = sum(s5_atr288) / 288.0
                else:
                    m5_atr288 = a288 * m5_atr + (1.0 - a288) * m5_atr288
            m5_prev_c, m5_prev_h, m5_prev_l = cc5, ch5, cl5
        if s5 != prev_s5:
            prev_s5 = s5; o5 = oi; h5 = hi_; l5 = lo_; c5 = ci
        else:
            if hi_ > h5: h5 = hi_
            if lo_ < l5: l5 = lo_
            c5 = ci

        # M15 bucket
        s15 = dk * 100 + h * 4 + (m // 15)
        if prev_s15 != -1 and s15 != prev_s15:
            if math.isnan(m15_prev_c):
                tr15 = h15 - l15; pdm = 0.0; mdm = 0.0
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
        if s15 != prev_s15:
            prev_s15 = s15; h15 = hi_; l15 = lo_; c15 = ci
        else:
            if hi_ > h15: h15 = hi_
            if lo_ < l15: l15 = lo_
            c15 = ci

        # M30 bucket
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
        if s30 != prev_s30:
            prev_s30 = s30; h30 = hi_; l30 = lo_; c30 = ci
        else:
            if hi_ > h30: h30 = hi_
            if lo_ < l30: l30 = lo_
            c30 = ci

        # H1 & H4 buckets
        sh1 = dk * 100 + h
        if prev_sh1 != -1 and sh1 != prev_sh1:
            if math.isnan(h1_e21):
                s_h1_21.append(c_h1)
                if len(s_h1_21) >= 21: h1_e21 = sum(s_h1_21) / 21.0
            else: h1_e21 = a21 * c_h1 + (1.0 - a21) * h1_e21
            if math.isnan(h1_e50):
                s_h1_50.append(c_h1)
                if len(s_h1_50) >= 50: h1_e50 = sum(s_h1_50) / 50.0
            else: h1_e50 = a50 * c_h1 + (1.0 - a50) * h1_e50
        prev_sh1 = sh1; c_h1 = ci

        sh4 = dk * 10 + (h // 4)
        if prev_sh4 != -1 and sh4 != prev_sh4:
            if math.isnan(h4_ef):
                s_h4_f.append(c_h4)
                if len(s_h4_f) >= 21: h4_ef = sum(s_h4_f) / 21.0
            else: h4_ef = ah4f * c_h4 + (1.0 - ah4f) * h4_ef
            if math.isnan(h4_es):
                s_h4_s.append(c_h4)
                if len(s_h4_s) >= h4_ema_len: h4_es = sum(s_h4_s) / float(h4_ema_len)
            else: h4_es = ah4s * c_h4 + (1.0 - ah4s) * h4_es
        prev_sh4 = sh4; c_h4 = ci

        # VWAP
        pv_d += ((hi_ + lo_ + ci) / 3.0) * vi
        v_d += vi
        vwap = pv_d / v_d if v_d > 0 else ci

        # Broker fills
        if pend_close is not None and pos != 0:
            ex = (oi - slip) if pos == 1 else (oi + sp + slip)
            pnl = (ex - entry) * pos * qty - e_comm - qty * comm_s
            eq += pnl; trades.append((e_yr, pos, e_setup, pnl, pnl / (sld * qty), dk))
            tr_days[e_day] = tr_days.get(e_day, 0.0) + pnl
            if pnl < 0: ls_d += 1
            pos = 0; pend_close = None; last_ex = i
        if pend_entry is not None:
            sd, stp, dist_h = pend_entry; pend_entry = None
            if pos == 0:
                ex = (oi + sp + slip) if sd == 1 else (oi - slip)
                dist = max(dist_h, 8.0 * sp, ex * 0.0005)
                dist = min(dist, ex * 0.006)
                q = (eq * 0.01) / dist
                pos = sd; entry = ex; qty = q; sld = dist
                sl = ex - sd * dist; tp = ex + sd * dist * rr
                e_idx = i; e_comm = q * comm_s; e_yr = yr; e_day = dk; e_setup = stp; lock_st = 0; tr_d += 1
        if pos != 0:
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
                eq += pnl; trades.append((e_yr, pos, e_setup, pnl, pnl / (sld * qty), dk))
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
        if not can:
            armed_d = 0; continue

        if new5 and not (math.isnan(m5_atr) or m5_atr <= 0 or math.isnan(ph5) or math.isnan(m15_e50) or math.isnan(m30_e50) or math.isnan(m15_adx)):
            rng = ch5 - cl5
            vol_ok = rng > 0 and rng <= 2.8 * m5_atr and sp <= 0.15 * m5_atr
            if vol_ok and not math.isnan(m5_atr288) and m5_atr288 > 0 and (m5_atr / m5_atr288) > 2.4:
                vol_ok = False
            if vol_ok and m15_adx < adx_max:
                up_ok = (m15_e21 > m15_e50) and (m30_e21 > m30_e50) and (m15_pdi > m15_mdi)
                dn_ok = (m15_e21 < m15_e50) and (m30_e21 < m30_e50) and (m15_mdi > m15_pdi)
                if h1_filter and not math.isnan(h1_e50):
                    up_ok = up_ok and (h1_e21 > h1_e50)
                    dn_ok = dn_ok and (h1_e21 < h1_e50)
                if use_h4_filter and not math.isnan(h4_es):
                    up_ok = up_ok and (cc5 > h4_es)
                    dn_ok = dn_ok and (cc5 < h4_es)
                if d1_filter and not math.isnan(prev_dc):
                    up_ok = up_ok and (cc5 > prev_dc)
                    dn_ok = dn_ok and (cc5 < prev_dc)

                sig_d = 0; sig_s = ""; sig_dist = 0.0; sig_slref = 0.0; sig_mode = "none"
                if use_vwap and hm_vw[h]:
                    if up_ok and cc5 > vwap and pl5 <= vwap + 0.35 * m5_atr and cc5 > co5 and cc5 > ph5:
                        sig_d = 1; sig_s = "VWAP"; sig_slref = min(cl5, pl5) - 0.2 * m5_atr; sig_dist = max(vw_sl * m5_atr, cc5 - sig_slref); sig_mode = vwap_m1
                    elif dn_ok and cc5 < vwap and ph5 >= vwap - 0.35 * m5_atr and cc5 < co5 and cc5 < pl5:
                        sig_d = -1; sig_s = "VWAP"; sig_slref = max(ch5, ph5) + 0.2 * m5_atr; sig_dist = max(vw_sl * m5_atr, sig_slref - cc5); sig_mode = vwap_m1
                if sig_d == 0 and use_bo12 and hm_bo[h] and not math.isnan(sw_hi):
                    vu = (not vwap_dir_filter_bo) or (cc5 > vwap)
                    vd = (not vwap_dir_filter_bo) or (cc5 < vwap)
                    if up_ok and vu and cc5 > sw_hi and cc5 > co5 and (cc5 - cl5) / rng >= 0.60:
                        sig_d = 1; sig_s = "BO12"; sig_dist = bo_sl * m5_atr; sig_slref = cc5 - sig_dist; sig_mode = bo_m1
                    elif dn_ok and vd and cc5 < sw_lo and cc5 < co5 and (ch5 - cc5) / rng >= 0.60:
                        sig_d = -1; sig_s = "BO12"; sig_dist = bo_sl * m5_atr; sig_slref = cc5 + sig_dist; sig_mode = bo_m1
                if sig_d != 0:
                    if sig_mode == "none":
                        pend_entry = (sig_d, sig_s, sig_dist); armed_d = 0
                    else:
                        armed_d = sig_d; armed_setup = sig_s; armed_exp = i + m1_wait
                        armed_dist = sig_dist; armed_slref = sig_slref; armed_mode = sig_mode
                        armed_tgt = cc5 - sig_d * retrace_pct * rng; armed_hit = False

        if armed_d != 0 and i <= armed_exp and pend_entry is None:
            if armed_d * (ci - armed_slref) <= 0:
                armed_d = 0
            else:
                trig = False
                if (armed_d == 1 and lo_ <= armed_tgt) or (armed_d == -1 and hi_ >= armed_tgt):
                    armed_hit = True
                if armed_hit:
                    if armed_mode == "rimm":
                        if (armed_d == 1 and ci > oi) or (armed_d == -1 and ci < oi): trig = True
                    else:
                        if (armed_d == 1 and ci > oi and ci > float(hi[i - 1])) or (armed_d == -1 and ci < oi and ci < float(lo[i - 1])): trig = True
                if trig:
                    pend_entry = (armed_d, armed_setup, max(armed_dist * 0.80, abs(ci - armed_slref))); armed_d = 0

    pa = np.array([x[3] for x in trades]); ra = np.array([x[4] for x in trades]); sa = np.array([x[1] for x in trades])
    gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum(); pf = gp / max(gl, 1e-9)
    eqc = np.concatenate(([10000.0], 10000.0 + np.cumsum(pa)))
    dd = ((np.maximum.accumulate(eqc) - eqc) / np.maximum.accumulate(eqc) * 100).max()
    na = max(1, len(active_days)); rd = np.zeros(na); ce = 10000.0
    for k, dp in enumerate(list(tr_days.values())[:na]):
        rd[k] = dp / max(ce, 1.0); ce += dp
    sh = rd.mean() / rd.std(ddof=1) * math.sqrt(252) if (na > 1 and rd.std(ddof=1) > 0) else 0
    lpf = pa[(sa==1)&(pa>0)].sum() / max(1e-9, -pa[(sa==1)&(pa<0)].sum())
    spf = pa[(sa==-1)&(pa>0)].sum() / max(1e-9, -pa[(sa==-1)&(pa<0)].sum())
    vw_p = np.array([x[3] for x in trades if x[2]=="VWAP"])
    bo_p = np.array([x[3] for x in trades if x[2]=="BO12"])
    vpf = vw_p[vw_p>0].sum()/max(1e-9, -vw_p[vw_p<0].sum()) if len(vw_p) else 0
    bpf = bo_p[bo_p>0].sum()/max(1e-9, -bo_p[bo_p<0].sum()) if len(bo_p) else 0
    # Yearly R summary
    yrs = {}
    for yr, sd, st, pnl, r_m, dk in trades:
        yrs.setdefault(yr, []).append(r_m)
    yr_str = " ".join(f"{y}({len(v)},{sum(v):+.1f}R)" for y, v in sorted(yrs.items()))
    print(f"{label:34s} | n={len(pa):4d} WR={(pa>0).mean()*100:4.1f}% PF={pf:4.2f} Sh={sh:+5.2f} DD={dd:4.1f}% [L:{lpf:.2f}/S:{spf:.2f}] [VW:{vpf:.2f}/BO:{bpf:.2f}] | {yr_str}", flush=True)


def main():
    fetch_2022_2024()
    z1 = np.load(DATA_DIR / "M1_2022_2024.npz")
    z2 = np.load(DATA_DIR / "M1.npz")
    t = np.concatenate([z1["time_utc_eu"], z2["time_utc_eu"]])
    op = np.concatenate([z1["open"], z2["open"]])
    hi = np.concatenate([z1["high"], z2["high"]])
    lo = np.concatenate([z1["low"], z2["low"]])
    cl = np.concatenate([z1["close"], z2["close"]])
    vol = np.maximum(1.0, np.concatenate([z1["tick_volume"], z2["tick_volume"]]).astype(np.float64))
    sp = np.concatenate([z1["spread"], z2["spread"]]).astype(np.float64) * 0.01
    print(f"\nCOMBINED 5-YEAR M1 DATASET: {len(t):,} bars ({datetime.fromtimestamp(int(t[0]), tz=timezone.utc).date()} -> {datetime.fromtimestamp(int(t[-1]), tz=timezone.utc).date()})")
    print("Note: Clean $0.16 spread floor + $0.05/side slip + $0.035/side comm applied on ALL 5 years!\n")

    print("=== 5-YEAR REGIME TEST (2022-2026, UNTOUCHED F6 + STRUCTURAL MACRO COMPARISONS) ===")
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 UNTOUCHED (VW+BO, Lock)")
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F2 UNTOUCHED (VW+BO, Pure 3R)", use_lock=False)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F12 UNTOUCHED (rimm20, Lock)", vwap_m1="rimm", bo_m1="rimm")
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 ONLY VWAP_PB (Lock)", use_bo12=False)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 ONLY BO12 (Lock)", use_vwap=False)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F2 ONLY BO12 (Pure 3R)", use_vwap=False, use_lock=False)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 + H1 EMA21>50 Macro", h1_filter=True)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 + H4 EMA50 Price Macro", use_h4_filter=True, h4_ema_len=50)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 + D1 PrevClose Macro", d1_filter=True)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 ADX<100 (No ADX cap)", adx_max=100.0)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 BO12(LN+NY) + VWAP(LN+NY)", bo_allow_lon=True)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "BO12(LN+NY) ONLY Pure3R + H4_E50", use_vwap=False, use_lock=False, use_h4_filter=True, bo_allow_lon=True)
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F6 No M1 Sniper (direct M5)", vwap_m1="none", bo_m1="none")
    run_f6_on_stream(t, op, hi, lo, cl, vol, sp, "F12 + H4 EMA50 Macro", vwap_m1="rimm", bo_m1="rimm", use_h4_filter=True)


if __name__ == "__main__":
    main()
