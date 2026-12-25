"""Phase 3: Precompute strictly non-repainting M15 & M5 features directly from the M1 stream,
matching the exact Pine Script v6 UTC bucket aggregation pattern (zero request.security)."""
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import numpy as np

DATA_DIR = Path(__file__).resolve().parent / "data"


@dataclass
class MarketData:
    n: int
    t_utc: np.ndarray       # int64 Unix seconds UTC (Europe/Athens EET/EEST adjusted)
    t_studio: np.ndarray    # int64 Unix seconds (broker - 7200, matches Studio SQLite)
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    vol: np.ndarray
    spread_usd: np.ndarray  # raw MT5 spread * 0.01
    eff_spread: np.ndarray  # floored at clean hourly median to fix 2025-12..2026-07 0/4pt artifact
    hour_utc: np.ndarray
    minute_utc: np.ndarray
    dow_pine: np.ndarray    # Sun=1, Mon=2, ..., Fri=6, Sat=7
    day_key: np.ndarray     # YYYYMMDD UTC
    # M1-level indicators (closed M1 bar)
    ema9_1: np.ndarray
    ema21_1: np.ndarray
    atr14_1: np.ndarray
    vwap_d: np.ndarray
    # M1-mapped CLOSED M5 state (updated strictly when slot5 changes -> zero lookahead!)
    m5_closed_t: np.ndarray # close timestamp of latest closed M5 bar (assert <= t_utc)
    m5_is_new: np.ndarray   # bool: true on first M1 bar of a new M5 slot (i.e. prev M5 just closed)
    m5_o: np.ndarray
    m5_h: np.ndarray
    m5_l: np.ndarray
    m5_c: np.ndarray
    m5_v: np.ndarray
    m5_po: np.ndarray       # prior closed M5 bar
    m5_ph: np.ndarray
    m5_pl: np.ndarray
    m5_pc: np.ndarray
    m5_pv: np.ndarray
    m5_p2h: np.ndarray      # 2 bars ago closed M5
    m5_p2l: np.ndarray
    m5_p2c: np.ndarray
    m5_ema9: np.ndarray
    m5_ema21: np.ndarray
    m5_ema50: np.ndarray
    m5_atr14: np.ndarray
    m5_atr288_med: np.ndarray  # 24h rolling avg M5 ATR (for freak spike / dead day detection)
    m5_adx14: np.ndarray
    m5_pdi14: np.ndarray
    m5_mdi14: np.ndarray
    m5_rsi14: np.ndarray
    m5_vol_ema20: np.ndarray
    m5_sw6_hi: np.ndarray   # max high of prior 6 closed M5 bars (excluding just-closed bar)
    m5_sw6_lo: np.ndarray
    m5_sw12_hi: np.ndarray  # max high of prior 12 closed M5 bars (excluding just-closed bar)
    m5_sw12_lo: np.ndarray
    m5_p_sw6_hi: np.ndarray # prior bar's sw6 (for 2-bar sweep reclaim check)
    m5_p_sw6_lo: np.ndarray
    # M1-mapped CLOSED M15 state (updated strictly when slot15 changes -> zero lookahead!)
    m15_closed_t: np.ndarray
    m15_is_new: np.ndarray
    m15_o: np.ndarray
    m15_h: np.ndarray
    m15_l: np.ndarray
    m15_c: np.ndarray
    m15_ema21: np.ndarray
    m15_ema50: np.ndarray
    m15_ema50_prev: np.ndarray  # 1 closed M15 bar ago (slope)
    m15_ema150: np.ndarray
    m15_ema200: np.ndarray
    m15_atr14: np.ndarray
    m15_adx14: np.ndarray
    m15_pdi14: np.ndarray
    m15_mdi14: np.ndarray
    m15_chop14: np.ndarray
    m15_ker10: np.ndarray
    m15_ker14: np.ndarray
    m15_rsi14: np.ndarray
    m15_sw8_hi: np.ndarray
    m15_sw8_lo: np.ndarray
    # Session liquidity levels (strictly causal — updated on closed M1/M5 bars!)
    pdh: np.ndarray
    pdl: np.ndarray
    ash: np.ndarray         # 00:00-06:59 UTC high (valid once hour >= 7)
    asl: np.ndarray
    # Splits
    train_end: int
    val_end: int
    total_bars: int


def _rma_step(prev: float, x: float, length: int, seed_buf: list) -> float:
    if np.isnan(prev):
        seed_buf.append(x)
        if len(seed_buf) >= length:
            return sum(seed_buf) / length
        return np.nan
    return (prev * (length - 1) + x) / length


def _ema_step(prev: float, x: float, length: int, seed_buf: list) -> float:
    if np.isnan(prev):
        seed_buf.append(x)
        if len(seed_buf) >= length:
            return sum(seed_buf) / length
        return np.nan
    a = 2.0 / (length + 1.0)
    return a * x + (1.0 - a) * prev


def build_market_data(clock: str = "utc_eu") -> MarketData:
    raw = np.load(DATA_DIR / "M1.npz")
    t_utc = raw["time_utc_eu"].astype(np.int64)
    t_studio = raw["time_studio"].astype(np.int64)
    t = t_utc if clock == "utc_eu" else t_studio
    op = raw["open"].astype(np.float64)
    hi = raw["high"].astype(np.float64)
    lo = raw["low"].astype(np.float64)
    cl = raw["close"].astype(np.float64)
    vol = np.maximum(1.0, raw["tick_volume"].astype(np.float64))
    sp_usd = raw["spread"].astype(np.float64) * 0.01
    n = len(t)

    # Clean hourly median spread floor (computed strictly on clean non-artifact months:
    # before 2025-12-01 and from 2026-08-01 onward, wait: to avoid peeking at Test for floor,
    # compute floor from clean Train period 2024-10..2025-11 only!)
    t_train_clean_end = int(datetime(2025, 12, 1, tzinfo=timezone.utc).timestamp())
    hour = ((t % 86400) // 3600).astype(np.int32)
    minute = ((t % 3600) // 60).astype(np.int32)
    # Pine dayofweek: Sun=1, Mon=2, ..., Sat=7; Unix epoch 1970-01-01 was Thursday (4 -> Pine 5)
    dow_pine = (((t // 86400 + 4) % 7) + 1).astype(np.int32)
    day_idx_epoch = (t // 86400).astype(np.int64)

    hr_sp_floor = np.full(24, 0.16, dtype=np.float64)
    for h in range(24):
        m = (t_utc < t_train_clean_end) & (hour == h) & (sp_usd > 0)
        if m.sum() >= 100:
            hr_sp_floor[h] = float(np.median(sp_usd[m]))
    eff_spread = np.maximum(sp_usd, hr_sp_floor[hour])

    # Convert day_idx_epoch -> YYYYMMDD quickly via cached lookup
    unique_days = np.unique(day_idx_epoch)
    day_map = {}
    for d in unique_days:
        dt = datetime.fromtimestamp(int(d) * 86400, tz=timezone.utc)
        day_map[int(d)] = dt.year * 10000 + dt.month * 100 + dt.day
    day_key = np.array([day_map[int(d)] for d in day_idx_epoch], dtype=np.int32)

    # Pre-allocate M1-level arrays
    ema9_1 = np.full(n, np.nan)
    ema21_1 = np.full(n, np.nan)
    atr14_1 = np.full(n, np.nan)
    vwap_d = np.full(n, np.nan)

    # M5 arrays (on M1 index)
    m5_closed_t = np.zeros(n, dtype=np.int64)
    m5_is_new = np.zeros(n, dtype=bool)
    m5_fields = {k: np.full(n, np.nan) for k in [
        "o", "h", "l", "c", "v", "po", "ph", "pl", "pc", "pv", "p2h", "p2l", "p2c",
        "ema9", "ema21", "ema50", "atr14", "atr288_avg", "adx14", "pdi14", "mdi14",
        "rsi14", "vol_ema20", "sw6_hi", "sw6_lo", "sw12_hi", "sw12_lo", "p_sw6_hi", "p_sw6_lo"
    ]}

    # M15 arrays (on M1 index)
    m15_closed_t = np.zeros(n, dtype=np.int64)
    m15_is_new = np.zeros(n, dtype=bool)
    m15_fields = {k: np.full(n, np.nan) for k in [
        "o", "h", "l", "c", "ema21", "ema50", "ema50_prev", "ema150", "ema200",
        "atr14", "adx14", "pdi14", "mdi14", "chop14", "ker10", "ker14", "rsi14",
        "sw8_hi", "sw8_lo"
    ]}

    pdh = np.full(n, np.nan)
    pdl = np.full(n, np.nan)
    ash = np.full(n, np.nan)
    asl = np.full(n, np.nan)

    # Streaming state identical to Pine Script v6 `var` variables
    s_e9_1, s_e21_1, s_atr_1 = [], [], []
    cur_e9_1 = cur_e21_1 = cur_atr_1 = np.nan

    # Daily VWAP + PDH/PDL + ASH/ASL state
    cur_day = -1
    pv_d = v_d = 0.0
    day_h = -1e18; day_l = 1e18
    prev_dh = prev_dl = np.nan
    asia_h = -1e18; asia_l = 1e18
    asia_done = False

    # M5 streaming state
    prev_slot5 = -1
    cur5_o = cur5_h = cur5_l = cur5_c = cur5_v = np.nan
    last5_t_end = 0
    hist5_h = []; hist5_l = []; hist5_c = []
    m5_prev_c = m5_prev_h = m5_prev_l = np.nan
    m5_st = {k: np.nan for k in ["o", "h", "l", "c", "v", "po", "ph", "pl", "pc", "pv", "p2h", "p2l", "p2c",
                                 "e9", "e21", "e50", "atr", "atr288", "pdi", "mdi", "adx", "rsi", "ve20",
                                 "sw6h", "sw6l", "sw12h", "sw12l", "psw6h", "psw6l", "sm_pdm", "sm_mdm"]}
    s5_e9, s5_e21, s5_e50, s5_atr, s5_atr288, s5_pdm, s5_mdm, s5_dx, s5_gu, s5_gd, s5_ve = [[] for _ in range(11)]
    m5_gu = m5_gd = np.nan
    cur5_slot_start = 0

    # M15 streaming state
    prev_slot15 = -1
    cur15_o = cur15_h = cur15_l = cur15_c = np.nan
    last15_t_end = 0
    hist15_h = []; hist15_l = []; hist15_c = []; hist15_tr = []
    m15_prev_c = m15_prev_h = m15_prev_l = np.nan
    m15_st = {k: np.nan for k in ["o", "h", "l", "c", "e21", "e50", "e50p", "e150", "e200",
                                  "atr", "pdi", "mdi", "adx", "chop", "ker10", "ker14", "rsi",
                                  "sw8h", "sw8l", "sm_pdm", "sm_mdm"]}
    s15_e21, s15_e50, s15_e150, s15_e200, s15_atr, s15_pdm, s15_mdm, s15_dx, s15_gu, s15_gd = [[] for _ in range(10)]
    m15_gu = m15_gd = np.nan
    cur15_slot_start = 0

    slot5_all = day_key * 1000 + hour * 12 + (minute // 5)
    slot15_all = day_key * 100 + hour * 4 + (minute // 15)

    import math
    log10_14 = math.log10(14.0)

    for i in range(n):
        ti = int(t[i])
        oi = float(op[i]); hi_ = float(hi[i]); lo_ = float(lo[i]); ci = float(cl[i]); vi = float(vol[i])
        hr = int(hour[i]); dk = int(day_key[i])

        # --- Day transition (PDH/PDL, ASH/ASL, VWAP reset) ---
        if dk != cur_day:
            if cur_day != -1 and day_h > -1e17:
                prev_dh, prev_dl = day_h, day_l
            cur_day = dk
            pv_d = 0.0; v_d = 0.0
            day_h = hi_; day_l = lo_
            asia_h = -1e18; asia_l = 1e18
            asia_done = False

        # --- M5 bucket close check (happens BEFORE processing bar i, so bar i only sees CLOSED prev M5!) ---
        sl5 = int(slot5_all[i])
        new5 = False
        if prev_slot5 != -1 and sl5 != prev_slot5:
            new5 = True
            # Finalize previous M5 bar [cur5_o, cur5_h, cur5_l, cur5_c, cur5_v]
            co, ch, cl_, cc, cv = cur5_o, cur5_h, cur5_l, cur5_c, cur5_v
            last5_t_end = cur5_slot_start + 300  # close time of that M5 bar (guaranteed <= ti)
            # Shift prior bar references
            m5_st["p2h"], m5_st["p2l"], m5_st["p2c"] = m5_st["ph"], m5_st["pl"], m5_st["pc"]
            m5_st["po"], m5_st["ph"], m5_st["pl"], m5_st["pc"], m5_st["pv"] = m5_st["o"], m5_st["h"], m5_st["l"], m5_st["c"], m5_st["v"]
            m5_st["o"], m5_st["h"], m5_st["l"], m5_st["c"], m5_st["v"] = co, ch, cl_, cc, cv
            m5_st["psw6h"], m5_st["psw6l"] = m5_st["sw6h"], m5_st["sw6l"]
            # Prior 6 / 12 closed M5 highs/lows (excluding the bar that just closed, i.e., hist5 before appending!)
            if len(hist5_h) >= 6:
                m5_st["sw6h"] = max(hist5_h[-6:])
                m5_st["sw6l"] = min(hist5_l[-6:])
            if len(hist5_h) >= 12:
                m5_st["sw12h"] = max(hist5_h[-12:])
                m5_st["sw12l"] = min(hist5_l[-12:])
            hist5_h.append(ch); hist5_l.append(cl_); hist5_c.append(cc)
            if len(hist5_h) > 16:
                hist5_h.pop(0); hist5_l.pop(0); hist5_c.pop(0)
            # Indicators on closed M5
            m5_st["e9"] = _ema_step(m5_st["e9"], cc, 9, s5_e9)
            m5_st["e21"] = _ema_step(m5_st["e21"], cc, 21, s5_e21)
            m5_st["e50"] = _ema_step(m5_st["e50"], cc, 50, s5_e50)
            m5_st["ve20"] = _ema_step(m5_st["ve20"], cv, 20, s5_ve)
            if np.isnan(m5_prev_c):
                tr5 = ch - cl_
                pdm5 = 0.0; mdm5 = 0.0
                chg5 = np.nan
            else:
                tr5 = max(ch - cl_, abs(ch - m5_prev_c), abs(cl_ - m5_prev_c))
                up5 = ch - m5_prev_h; dn5 = m5_prev_l - cl_
                pdm5 = up5 if (up5 > dn5 and up5 > 0) else 0.0
                mdm5 = dn5 if (dn5 > up5 and dn5 > 0) else 0.0
                chg5 = cc - m5_prev_c
            m5_st["atr"] = _rma_step(m5_st["atr"], tr5, 14, s5_atr)
            if not np.isnan(m5_st["atr"]):
                m5_st["atr288"] = _ema_step(m5_st["atr288"], m5_st["atr"], 288, s5_atr288)
            m5_st["sm_pdm"] = _rma_step(m5_st["sm_pdm"], pdm5, 14, s5_pdm)
            m5_st["sm_mdm"] = _rma_step(m5_st["sm_mdm"], mdm5, 14, s5_mdm)
            if not np.isnan(m5_st["atr"]) and m5_st["atr"] > 0 and not np.isnan(m5_st["sm_pdm"]):
                pdi5 = 100.0 * m5_st["sm_pdm"] / m5_st["atr"]
                mdi5 = 100.0 * m5_st["sm_mdm"] / m5_st["atr"]
                m5_st["pdi"] = pdi5; m5_st["mdi"] = mdi5
                dx5 = 100.0 * abs(pdi5 - mdi5) / (pdi5 + mdi5) if (pdi5 + mdi5) > 0 else 0.0
                m5_st["adx"] = _rma_step(m5_st["adx"], dx5, 14, s5_dx)
            if not np.isnan(chg5):
                m5_gu = _rma_step(m5_gu, chg5 if chg5 > 0 else 0.0, 14, s5_gu)
                m5_gd = _rma_step(m5_gd, -chg5 if chg5 < 0 else 0.0, 14, s5_gd)
                if not np.isnan(m5_gu) and not np.isnan(m5_gd):
                    m5_st["rsi"] = (50.0 if m5_gu == 0 else 100.0) if m5_gd == 0 else (100.0 - 100.0 / (1.0 + m5_gu / m5_gd))
            m5_prev_c, m5_prev_h, m5_prev_l = cc, ch, cl_

        if sl5 != prev_slot5:
            prev_slot5 = sl5
            cur5_slot_start = (ti // 300) * 300
            cur5_o = oi; cur5_h = hi_; cur5_l = lo_; cur5_c = ci; cur5_v = vi
        else:
            if hi_ > cur5_h: cur5_h = hi_
            if lo_ < cur5_l: cur5_l = lo_
            cur5_c = ci
            cur5_v += vi

        # --- M15 bucket close check (strictly closed M15!) ---
        sl15 = int(slot15_all[i])
        new15 = False
        if prev_slot15 != -1 and sl15 != prev_slot15:
            new15 = True
            co, ch, cl_, cc = cur15_o, cur15_h, cur15_l, cur15_c
            last15_t_end = cur15_slot_start + 900
            m15_st["o"], m15_st["h"], m15_st["l"], m15_st["c"] = co, ch, cl_, cc
            m15_st["e50p"] = m15_st["e50"]
            if len(hist15_h) >= 8:
                m15_st["sw8h"] = max(hist15_h[-8:])
                m15_st["sw8l"] = min(hist15_l[-8:])
            if np.isnan(m15_prev_c):
                tr15 = ch - cl_
                pdm15 = 0.0; mdm15 = 0.0
                chg15 = np.nan
            else:
                tr15 = max(ch - cl_, abs(ch - m15_prev_c), abs(cl_ - m15_prev_c))
                up15 = ch - m15_prev_h; dn15 = m15_prev_l - cl_
                pdm15 = up15 if (up15 > dn15 and up15 > 0) else 0.0
                mdm15 = dn15 if (dn15 > up15 and dn15 > 0) else 0.0
                chg15 = cc - m15_prev_c
            hist15_h.append(ch); hist15_l.append(cl_); hist15_c.append(cc); hist15_tr.append(tr15)
            if len(hist15_h) > 16:
                hist15_h.pop(0); hist15_l.pop(0); hist15_c.pop(0); hist15_tr.pop(0)
            m15_st["e21"] = _ema_step(m15_st["e21"], cc, 21, s15_e21)
            m15_st["e50"] = _ema_step(m15_st["e50"], cc, 50, s15_e50)
            m15_st["e150"] = _ema_step(m15_st["e150"], cc, 150, s15_e150)
            m15_st["e200"] = _ema_step(m15_st["e200"], cc, 200, s15_e200)
            m15_st["atr"] = _rma_step(m15_st["atr"], tr15, 14, s15_atr)
            m15_st["sm_pdm"] = _rma_step(m15_st["sm_pdm"], pdm15, 14, s15_pdm)
            m15_st["sm_mdm"] = _rma_step(m15_st["sm_mdm"], mdm15, 14, s15_mdm)
            if not np.isnan(m15_st["atr"]) and m15_st["atr"] > 0 and not np.isnan(m15_st["sm_pdm"]):
                pdi15 = 100.0 * m15_st["sm_pdm"] / m15_st["atr"]
                mdi15 = 100.0 * m15_st["sm_mdm"] / m15_st["atr"]
                m15_st["pdi"] = pdi15; m15_st["mdi"] = mdi15
                dx15 = 100.0 * abs(pdi15 - mdi15) / (pdi15 + mdi15) if (pdi15 + mdi15) > 0 else 0.0
                m15_st["adx"] = _rma_step(m15_st["adx"], dx15, 14, s15_dx)
            if not np.isnan(chg15):
                m15_gu = _rma_step(m15_gu, chg15 if chg15 > 0 else 0.0, 14, s15_gu)
                m15_gd = _rma_step(m15_gd, -chg15 if chg15 < 0 else 0.0, 14, s15_gd)
                if not np.isnan(m15_gu) and not np.isnan(m15_gd):
                    m15_st["rsi"] = (50.0 if m15_gu == 0 else 100.0) if m15_gd == 0 else (100.0 - 100.0 / (1.0 + m15_gu / m15_gd))
            # CHOP(14)
            if len(hist15_h) >= 14:
                rng14 = max(hist15_h[-14:]) - min(hist15_l[-14:])
                sumtr14 = sum(hist15_tr[-14:])
                m15_st["chop"] = 100.0 * math.log10(sumtr14 / rng14) / log10_14 if (rng14 > 0 and sumtr14 > 0) else 50.0
            # KER(10) and KER(14)
            if len(hist15_c) >= 11:
                net10 = abs(hist15_c[-1] - hist15_c[-11])
                path10 = sum(abs(hist15_c[k] - hist15_c[k - 1]) for k in range(len(hist15_c) - 10, len(hist15_c)))
                m15_st["ker10"] = net10 / path10 if path10 > 0 else 0.0
            if len(hist15_c) >= 15:
                net14 = abs(hist15_c[-1] - hist15_c[-15])
                path14 = sum(abs(hist15_c[k] - hist15_c[k - 1]) for k in range(len(hist15_c) - 14, len(hist15_c)))
                m15_st["ker14"] = net14 / path14 if path14 > 0 else 0.0
            m15_prev_c, m15_prev_h, m15_prev_l = cc, ch, cl_

        if sl15 != prev_slot15:
            prev_slot15 = sl15
            cur15_slot_start = (ti // 900) * 900
            cur15_o = oi; cur15_h = hi_; cur15_l = lo_; cur15_c = ci
        else:
            if hi_ > cur15_h: cur15_h = hi_
            if lo_ < cur15_l: cur15_l = lo_
            cur15_c = ci

        # --- Closed M1 indicators ---
        cur_e9_1 = _ema_step(cur_e9_1, ci, 9, s_e9_1)
        cur_e21_1 = _ema_step(cur_e21_1, ci, 21, s_e21_1)
        tr1 = (hi_ - lo_) if i == 0 else max(hi_ - lo_, abs(hi_ - float(cl[i - 1])), abs(lo_ - float(cl[i - 1])))
        cur_atr_1 = _rma_step(cur_atr_1, tr1, 14, s_atr_1)
        hlc3 = (hi_ + lo_ + ci) / 3.0
        pv_d += hlc3 * vi
        v_d += vi
        vwap_d[i] = pv_d / v_d if v_d > 0 else hlc3
        ema9_1[i] = cur_e9_1
        ema21_1[i] = cur_e21_1
        atr14_1[i] = cur_atr_1

        # Update causal session liquidity levels (after M1 bar i closes)
        if hr < 7:
            if hi_ > asia_h: asia_h = hi_
            if lo_ < asia_l: asia_l = lo_
        elif not asia_done and asia_h > -1e17:
            asia_done = True
        if hi_ > day_h: day_h = hi_
        if lo_ < day_l: day_l = lo_

        pdh[i] = prev_dh; pdl[i] = prev_dl
        if asia_done:
            ash[i] = asia_h; asl[i] = asia_l

        # Store M5/M15 snapshots visible at close of M1 bar i
        m5_closed_t[i] = last5_t_end
        m5_is_new[i] = new5
        m15_closed_t[i] = last15_t_end
        m15_is_new[i] = new15

        m5_fields["o"][i] = m5_st["o"]; m5_fields["h"][i] = m5_st["h"]; m5_fields["l"][i] = m5_st["l"]; m5_fields["c"][i] = m5_st["c"]; m5_fields["v"][i] = m5_st["v"]
        m5_fields["po"][i] = m5_st["po"]; m5_fields["ph"][i] = m5_st["ph"]; m5_fields["pl"][i] = m5_st["pl"]; m5_fields["pc"][i] = m5_st["pc"]; m5_fields["pv"][i] = m5_st["pv"]
        m5_fields["p2h"][i] = m5_st["p2h"]; m5_fields["p2l"][i] = m5_st["p2l"]; m5_fields["p2c"][i] = m5_st["p2c"]
        m5_fields["ema9"][i] = m5_st["e9"]; m5_fields["ema21"][i] = m5_st["e21"]; m5_fields["ema50"][i] = m5_st["e50"]
        m5_fields["atr14"][i] = m5_st["atr"]; m5_fields["atr288_avg"][i] = m5_st["atr288"]
        m5_fields["adx14"][i] = m5_st["adx"]; m5_fields["pdi14"][i] = m5_st["pdi"]; m5_fields["mdi14"][i] = m5_st["mdi"]
        m5_fields["rsi14"][i] = m5_st["rsi"]; m5_fields["vol_ema20"][i] = m5_st["ve20"]
        m5_fields["sw6_hi"][i] = m5_st["sw6h"]; m5_fields["sw6_lo"][i] = m5_st["sw6l"]
        m5_fields["sw12_hi"][i] = m5_st["sw12h"]; m5_fields["sw12_lo"][i] = m5_st["sw12l"]
        m5_fields["p_sw6_hi"][i] = m5_st["psw6h"]; m5_fields["p_sw6_lo"][i] = m5_st["psw6l"]

        m15_fields["o"][i] = m15_st["o"]; m15_fields["h"][i] = m15_st["h"]; m15_fields["l"][i] = m15_st["l"]; m15_fields["c"][i] = m15_st["c"]
        m15_fields["ema21"][i] = m15_st["e21"]; m15_fields["ema50"][i] = m15_st["e50"]; m15_fields["ema50_prev"][i] = m15_st["e50p"]
        m15_fields["ema150"][i] = m15_st["e150"]; m15_fields["ema200"][i] = m15_st["e200"]
        m15_fields["atr14"][i] = m15_st["atr"]; m15_fields["adx14"][i] = m15_st["adx"]
        m15_fields["pdi14"][i] = m15_st["pdi"]; m15_fields["mdi14"][i] = m15_st["mdi"]
        m15_fields["chop14"][i] = m15_st["chop"]; m15_fields["ker10"][i] = m15_st["ker10"]; m15_fields["ker14"][i] = m15_st["ker14"]
        m15_fields["rsi14"][i] = m15_st["rsi"]; m15_fields["sw8_hi"][i] = m15_st["sw8h"]; m15_fields["sw8_lo"][i] = m15_st["sw8l"]

    # Strict ZERO-LOOKAHEAD ASSERTIONS!
    assert np.all(m5_closed_t <= t), "LOOKAHEAD VIOLATION: m5_closed_t > m1_time!"
    assert np.all(m15_closed_t <= t), "LOOKAHEAD VIOLATION: m15_closed_t > m1_time!"

    train_end = int(n * 0.60)
    val_end = int(n * 0.80)

    return MarketData(
        n=n, t_utc=t_utc, t_studio=t_studio, open=op, high=hi, low=lo, close=cl, vol=vol,
        spread_usd=sp_usd, eff_spread=eff_spread, hour_utc=hour, minute_utc=minute,
        dow_pine=dow_pine, day_key=day_key,
        ema9_1=ema9_1, ema21_1=ema21_1, atr14_1=atr14_1, vwap_d=vwap_d,
        m5_closed_t=m5_closed_t, m5_is_new=m5_is_new,
        m5_o=m5_fields["o"], m5_h=m5_fields["h"], m5_l=m5_fields["l"], m5_c=m5_fields["c"], m5_v=m5_fields["v"],
        m5_po=m5_fields["po"], m5_ph=m5_fields["ph"], m5_pl=m5_fields["pl"], m5_pc=m5_fields["pc"], m5_pv=m5_fields["pv"],
        m5_p2h=m5_fields["p2h"], m5_p2l=m5_fields["p2l"], m5_p2c=m5_fields["p2c"],
        m5_ema9=m5_fields["ema9"], m5_ema21=m5_fields["ema21"], m5_ema50=m5_fields["ema50"],
        m5_atr14=m5_fields["atr14"], m5_atr288_med=m5_fields["atr288_avg"],
        m5_adx14=m5_fields["adx14"], m5_pdi14=m5_fields["pdi14"], m5_mdi14=m5_fields["mdi14"],
        m5_rsi14=m5_fields["rsi14"], m5_vol_ema20=m5_fields["vol_ema20"],
        m5_sw6_hi=m5_fields["sw6_hi"], m5_sw6_lo=m5_fields["sw6_lo"],
        m5_sw12_hi=m5_fields["sw12_hi"], m5_sw12_lo=m5_fields["sw12_lo"],
        m5_p_sw6_hi=m5_fields["p_sw6_hi"], m5_p_sw6_lo=m5_fields["p_sw6_lo"],
        m15_closed_t=m15_closed_t, m15_is_new=m15_is_new,
        m15_o=m15_fields["o"], m15_h=m15_fields["h"], m15_l=m15_fields["l"], m15_c=m15_fields["c"],
        m15_ema21=m15_fields["ema21"], m15_ema50=m15_fields["ema50"], m15_ema50_prev=m15_fields["ema50_prev"],
        m15_ema150=m15_fields["ema150"], m15_ema200=m15_fields["ema200"],
        m15_atr14=m15_fields["atr14"], m15_adx14=m15_fields["adx14"],
        m15_pdi14=m15_fields["pdi14"], m15_mdi14=m15_fields["mdi14"],
        m15_chop14=m15_fields["chop14"], m15_ker10=m15_fields["ker10"], m15_ker14=m15_fields["ker14"],
        m15_rsi14=m15_fields["rsi14"], m15_sw8_hi=m15_fields["sw8_hi"], m15_sw8_lo=m15_fields["sw8_lo"],
        pdh=pdh, pdl=pdl, ash=ash, asl=asl,
        train_end=train_end, val_end=val_end, total_bars=n,
    )


def save_cache(clock: str = "utc_eu") -> Path:
    md = build_market_data(clock=clock)
    out = DATA_DIR / f"features_{clock}.npz"
    np.savez(
        out,
        **{k: getattr(md, k) for k in md.__dataclass_fields__ if isinstance(getattr(md, k), np.ndarray)},
    )
    meta = {
        "clock": clock,
        "total_bars": md.total_bars,
        "train_end": md.train_end,
        "val_end": md.val_end,
        "train_range": [
            datetime.fromtimestamp(int(md.t_utc[0]), tz=timezone.utc).isoformat(),
            datetime.fromtimestamp(int(md.t_utc[md.train_end - 1]), tz=timezone.utc).isoformat(),
        ],
        "val_range": [
            datetime.fromtimestamp(int(md.t_utc[md.train_end]), tz=timezone.utc).isoformat(),
            datetime.fromtimestamp(int(md.t_utc[md.val_end - 1]), tz=timezone.utc).isoformat(),
        ],
        "test_range": [
            datetime.fromtimestamp(int(md.t_utc[md.val_end]), tz=timezone.utc).isoformat(),
            datetime.fromtimestamp(int(md.t_utc[-1]), tz=timezone.utc).isoformat(),
        ],
    }
    with open(DATA_DIR / f"features_{clock}_meta.json", "w") as f:
        json.dump(meta, f, indent=2)
    print(f"Built & verified ZERO-LOOKAHEAD cache: {out}")
    print(json.dumps(meta, indent=2))
    return out


def load_cache(clock: str = "utc_eu") -> MarketData:
    p = DATA_DIR / f"features_{clock}.npz"
    if not p.exists():
        save_cache(clock)
    z = np.load(p)
    with open(DATA_DIR / f"features_{clock}_meta.json") as f:
        meta = json.load(f)
    kwargs = {k: z[k] for k in z.files}
    kwargs["n"] = int(meta["total_bars"])
    kwargs["train_end"] = int(meta["train_end"])
    kwargs["val_end"] = int(meta["val_end"])
    kwargs["total_bars"] = int(meta["total_bars"])
    return MarketData(**kwargs)


if __name__ == "__main__":
    save_cache("utc_eu")
