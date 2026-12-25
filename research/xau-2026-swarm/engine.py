"""Strict, zero-leakage 1-minute execution & evaluation engine for XAUUSD ($5k, 0.10 lot, 4% cap, >=1:2 RR)."""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

DATA_DIR = Path(__file__).resolve().parent / "data"
UTC = dt.timezone.utc


@dataclass
class CostModel:
    name: str = "base"
    spread_floor_usd: float = 0.15     # Min bid-ask spread ($0.15 = 15 pts)
    spread_add_usd: float = 0.00       # Extra spread stress
    spread_cap_entry_usd: float = 0.65 # Skip entries if spread > $0.65
    slip_per_side_usd: float = 0.05    # Adverse slippage per fill
    commission_rt_usd: float = 0.70    # Round-turn commission per 0.10 lot ($7/lot ECN)


BASE_COST = CostModel(
    name="base", spread_floor_usd=0.15, spread_add_usd=0.00,
    spread_cap_entry_usd=0.65, slip_per_side_usd=0.05, commission_rt_usd=0.70,
)
STRESS_COST = CostModel(
    name="stress", spread_floor_usd=0.25, spread_add_usd=0.10,
    spread_cap_entry_usd=0.90, slip_per_side_usd=0.12, commission_rt_usd=1.00,
)
MT5_RAW_COST = CostModel(
    name="mt5_raw", spread_floor_usd=0.00, spread_add_usd=0.00,
    spread_cap_entry_usd=0.65, slip_per_side_usd=0.03, commission_rt_usd=0.00,
)


@dataclass
class AccountRules:
    initial_capital: float = 5000.0
    lot_size: float = 0.10
    usd_per_point_1lot: float = 100.0   # 100 oz per 1.00 lot => 0.10 lot = $10 per $1 move
    max_loss_pct: float = 0.04          # 4% = $200
    min_rr: float = 2.0                 # Minimum 1:2 RR
    max_rr: float = 6.0                 # Reasonable upper RR cap
    eod_flat_minute_utc: int = 20 * 60 + 45  # 20:45 UTC before rollover
    max_hold_bars: int = 480            # 8h max hold unless closed earlier
    cooldown_bars: int = 5              # Min M1 bars after exit before next entry
    allow_be_trail: bool = False        # Optional breakeven / profit lock if strategy specifies

    @property
    def dollar_per_move(self) -> float:
        return self.lot_size * self.usd_per_point_1lot  # $10.00 per $1.00 move

    @property
    def max_loss_usd(self) -> float:
        return self.initial_capital * self.max_loss_pct  # $200.00


@dataclass
class MarketData:
    time: np.ndarray        # True UTC unix seconds (int64)
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    tv: np.ndarray          # tick_volume
    spread_usd: np.ndarray  # recorded spread in USD (spread_pts * 0.01)
    # Derived helper arrays (computed lazily / cached)
    day_id: np.ndarray      # time // 86400
    min_of_day: np.ndarray  # (time % 86400) // 60
    dow: np.ndarray         # 0=Mon .. 6=Sun
    month_key: np.ndarray   # YYYYMM int

    @classmethod
    def load(cls, filename: str = "xauusd_1m_2024_2026.npz") -> "MarketData":
        d = np.load(DATA_DIR / filename)
        t = d["time"].astype(np.int64)
        day_id = t // 86400
        min_of_day = ((t % 86400) // 60).astype(np.int32)
        # 1970-01-01 was Thursday (dow=3)
        dow = ((day_id + 3) % 7).astype(np.int8)
        # Fast vectorized YYYYMM via unique days
        uniq_days, inv = np.unique(day_id, return_inverse=True)
        day_months = np.empty(len(uniq_days), dtype=np.int32)
        for i, ud in enumerate(uniq_days):
            dd = dt.datetime.fromtimestamp(int(ud) * 86400, UTC)
            day_months[i] = dd.year * 100 + dd.month
        month_key = day_months[inv]
        return cls(
            time=t,
            open=d["open"].astype(np.float64),
            high=d["high"].astype(np.float64),
            low=d["low"].astype(np.float64),
            close=d["close"].astype(np.float64),
            tv=d["tick_volume"].astype(np.int64),
            spread_usd=d["spread_pts"].astype(np.float64) * 0.01,
            day_id=day_id,
            min_of_day=min_of_day,
            dow=dow,
            month_key=month_key,
        )

    def resample(self, minutes: int) -> dict[str, np.ndarray]:
        """Resample M1 into strictly aligned UTC multi-minute bars AND return m1->htf mapping.
        htf_closed_idx[i] = index of the MOST RECENTLY CLOSED HTF bar available at the CLOSE of M1 bar i (-1 if none).
        """
        sec = minutes * 60
        buckets = self.time // sec
        # Find bucket boundaries
        change = np.empty(len(buckets), dtype=bool)
        change[0] = True
        change[1:] = buckets[1:] != buckets[:-1]
        starts = np.flatnonzero(change)
        ends = np.empty_like(starts)
        ends[:-1] = starts[1:] - 1
        ends[-1] = len(buckets) - 1

        b_time = buckets[starts] * sec
        b_open = self.open[starts]
        b_close = self.close[ends]
        b_high = np.maximum.reduceat(self.high, starts)
        b_low = np.minimum.reduceat(self.low, starts)
        b_tv = np.add.reduceat(self.tv, starts)

        # At M1 bar i:
        # If i == ends[k], bar k just CLOSED at M1 bar i!
        # Otherwise, only bar k-1 is closed.
        bar_idx = np.searchsorted(starts, np.arange(len(buckets)), side="right") - 1
        is_bar_end = np.zeros(len(buckets), dtype=bool)
        is_bar_end[ends] = True
        closed_idx = np.where(is_bar_end, bar_idx, bar_idx - 1)

        return {
            "time": b_time,
            "open": b_open,
            "high": b_high,
            "low": b_low,
            "close": b_close,
            "tv": b_tv,
            "starts": starts,
            "ends": ends,
            "closed_idx": closed_idx,
            "is_bar_end": is_bar_end,
        }


# ─── Fast NumPy Indicator Primitives (Zero Look-Ahead) ───────────────────────

def ema(arr: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) < length:
        return out
    alpha = 2.0 / (length + 1.0)
    out[length - 1] = np.mean(arr[:length])
    for i in range(length, len(arr)):
        out[i] = alpha * arr[i] + (1.0 - alpha) * out[i - 1]
    return out


def sma(arr: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) < length:
        return out
    cs = np.cumsum(np.insert(arr, 0, 0.0))
    out[length - 1:] = (cs[length:] - cs[:-length]) / length
    return out


def rolling_std(arr: np.ndarray, length: int) -> np.ndarray:
    out = np.full(len(arr), np.nan, dtype=np.float64)
    if len(arr) < length:
        return out
    cs = np.cumsum(np.insert(arr, 0, 0.0))
    cs2 = np.cumsum(np.insert(arr * arr, 0, 0.0))
    mean = (cs[length:] - cs[:-length]) / length
    var = np.maximum(0.0, (cs2[length:] - cs2[:-length]) / length - mean * mean)
    out[length - 1:] = np.sqrt(var)
    return out


def atr(high: np.ndarray, low: np.ndarray, close: np.ndarray, length: int = 14) -> np.ndarray:
    n = len(close)
    tr = np.empty(n, dtype=np.float64)
    tr[0] = high[0] - low[0]
    prev_c = close[:-1]
    tr[1:] = np.maximum(high[1:] - low[1:], np.maximum(np.abs(high[1:] - prev_c), np.abs(low[1:] - prev_c)))
    out = np.full(n, np.nan, dtype=np.float64)
    if n <= length:
        return out
    out[length - 1] = np.mean(tr[:length])
    k = 1.0 / length
    for i in range(length, n):
        out[i] = out[i - 1] * (1.0 - k) + tr[i] * k
    return out


def rsi(close: np.ndarray, length: int = 14) -> np.ndarray:
    n = len(close)
    out = np.full(n, np.nan, dtype=np.float64)
    if n <= length:
        return out
    diff = np.diff(close, prepend=close[0])
    gain = np.where(diff > 0, diff, 0.0)
    loss = np.where(diff < 0, -diff, 0.0)
    avg_g = np.mean(gain[1:length + 1])
    avg_l = np.mean(loss[1:length + 1])
    out[length] = 100.0 if avg_l == 0 else 100.0 - 100.0 / (1.0 + avg_g / avg_l)
    for i in range(length + 1, n):
        avg_g = (avg_g * (length - 1) + gain[i]) / length
        avg_l = (avg_l * (length - 1) + loss[i]) / length
        out[i] = 100.0 if avg_l == 0 else 100.0 - 100.0 / (1.0 + avg_g / avg_l)
    return out


def adx_di(high: np.ndarray, low: np.ndarray, close: np.ndarray, length: int = 14):
    n = len(close)
    adx = np.full(n, np.nan)
    pdi = np.full(n, np.nan)
    mdi = np.full(n, np.nan)
    if n <= 2 * length + 1:
        return adx, pdi, mdi
    up = np.diff(high, prepend=high[0])
    dn = -np.diff(low, prepend=low[0])
    pdm = np.where((up > dn) & (up > 0), up, 0.0)
    mdm = np.where((dn > up) & (dn > 0), dn, 0.0)
    tr = np.empty(n)
    tr[0] = high[0] - low[0]
    tr[1:] = np.maximum(high[1:] - low[1:], np.maximum(np.abs(high[1:] - close[:-1]), np.abs(low[1:] - close[:-1])))
    s_tr = np.sum(tr[1:length + 1])
    s_p = np.sum(pdm[1:length + 1])
    s_m = np.sum(mdm[1:length + 1])
    dx = np.full(n, np.nan)
    for i in range(length, n):
        if i > length:
            s_tr = s_tr - s_tr / length + tr[i]
            s_p = s_p - s_p / length + pdm[i]
            s_m = s_m - s_m / length + mdm[i]
        if s_tr > 0:
            p = 100.0 * s_p / s_tr
            m = 100.0 * s_m / s_tr
            pdi[i] = p
            mdi[i] = m
            dx[i] = 100.0 * abs(p - m) / (p + m) if (p + m) > 0 else 0.0
    start = 2 * length - 1
    if start < n:
        adx[start] = np.nanmean(dx[length:start + 1])
        for i in range(start + 1, n):
            adx[i] = (adx[i - 1] * (length - 1) + (dx[i] if not np.isnan(dx[i]) else 0.0)) / length
    return adx, pdi, mdi


def daily_vwap(data: MarketData) -> np.ndarray:
    """UTC-day rolling VWAP computed strictly up to each closed M1 bar using typical price * tick_volume."""
    tp = (data.high + data.low + data.close) / 3.0
    v = np.maximum(1.0, data.tv.astype(np.float64))
    pv = tp * v
    out = np.empty(len(tp), dtype=np.float64)
    day_id = data.day_id
    change = np.empty(len(day_id), dtype=bool)
    change[0] = True
    change[1:] = day_id[1:] != day_id[:-1]
    starts = np.flatnonzero(change)
    ends = np.append(starts[1:], len(day_id))
    for s, e in zip(starts, ends):
        cpv = np.cumsum(pv[s:e])
        cv = np.cumsum(v[s:e])
        out[s:e] = cpv / cv
    return out


# ─── Trade Signal & Simulation Engine ────────────────────────────────────────

@dataclass
class Trade:
    signal_idx: int
    entry_idx: int
    exit_idx: int
    entry_time: int
    exit_time: int
    month: int
    day_id: int
    side: int               # +1 long, -1 short
    entry_price: float
    exit_price: float
    sl_price: float
    tp_price: float
    planned_risk_usd: float
    planned_rr: float
    pnl_usd: float
    r_mult: float
    exit_reason: str        # TP, SL, BE, TIME, EOD
    tag: str = ""
    mae_usd: float = 0.0    # Worst conservative floating adverse excursion (<= 0)


def simulate_signals(
    data: MarketData,
    signals: list[dict[str, Any]],
    start_ts: int,
    end_ts: int,
    cost: CostModel = BASE_COST,
    rules: AccountRules = AccountRules(),
) -> dict[str, Any]:
    """
    Simulate chronologically sorted candidate signals on 1m OHLC + recorded spread.
    Each signal dict must contain:
      - idx: int (index of the CLOSED M1 bar generating the signal; entry occurs at idx + 1 open!)
      - side: +1 (long) or -1 (short)
      - sl_dist: float (positive price distance from entry to SL, OR explicit sl_price)
      - tp_dist: float (positive price distance from entry to TP, OR explicit tp_price)
      Optional:
      - sl_price, tp_price: explicit chart BID/ASK reference prices (converted safely)
      - max_hold: int (override max_hold_bars)
      - be_trigger_r: float (optional: move SL to breakeven+0.05R once closed M1 reaches +R)
      - trail_trigger_r: float, trail_lock_r: float (optional 2nd lock on bar close)
      - tag: str
    """
    n = len(data.time)
    t_arr = data.time
    o_arr = data.open
    h_arr = data.high
    l_arr = data.low
    c_arr = data.close
    sp_arr = data.spread_usd
    day_arr = data.day_id
    mod_arr = data.min_of_day
    mo_arr = data.month_key

    # Filter & sort signals inside [start_ts, end_ts)
    sigs = [s for s in signals if 0 <= s["idx"] < n - 2 and start_ts <= t_arr[s["idx"] + 1] < end_ts]
    sigs.sort(key=lambda s: s["idx"])

    trades: list[Trade] = []
    equity = rules.initial_capital
    peak_equity = equity
    max_dd_usd = 0.0
    max_dd_pct = 0.0

    cur_day = -1
    daily_pnl = 0.0
    daily_trades = 0
    day_pnls: dict[int, float] = {}
    day_counts: dict[int, int] = {}
    blocked_until_idx = -1
    skipped_reasons: dict[str, int] = {}

    def skip(reason: str):
        skipped_reasons[reason] = skipped_reasons.get(reason, 0) + 1

    dpm = rules.dollar_per_move
    max_loss_cap = rules.max_loss_usd

    for sig in sigs:
        s_idx = int(sig["idx"])
        e_idx = s_idx + 1
        if e_idx <= blocked_until_idx:
            skip("in_trade_or_cooldown")
            continue
        if e_idx >= n - 1:
            break

        d_id = int(day_arr[e_idx])
        if d_id != cur_day:
            cur_day = d_id
            daily_pnl = 0.0
            daily_trades = 0

        # Do not open trades right before daily rollover / EOD flat
        if int(mod_arr[e_idx]) >= rules.eod_flat_minute_utc - 10:
            skip("near_eod")
            continue

        # Effective entry spread (using previous closed bar / entry bar spread with floor + stress)
        raw_sp = max(float(sp_arr[s_idx]), float(sp_arr[e_idx]))
        eff_sp = max(raw_sp, cost.spread_floor_usd) + cost.spread_add_usd
        if eff_sp > cost.spread_cap_entry_usd:
            skip("wide_spread")
            continue

        side = 1 if sig["side"] > 0 else -1
        bid_open = float(o_arr[e_idx])
        if side == 1:
            entry_px = bid_open + eff_sp + cost.slip_per_side_usd
        else:
            entry_px = bid_open - cost.slip_per_side_usd

        # Compute SL / TP
        if "sl_price" in sig and sig["sl_price"] is not None:
            sl_px = float(sig["sl_price"])
            sl_dist = (entry_px - sl_px) if side == 1 else (sl_px - entry_px)
        else:
            sl_dist = float(sig["sl_dist"])
            sl_px = entry_px - sl_dist if side == 1 else entry_px + sl_dist

        if "tp_price" in sig and sig["tp_price"] is not None:
            tp_px = float(sig["tp_price"])
            tp_dist = (tp_px - entry_px) if side == 1 else (entry_px - tp_px)
        else:
            tp_dist = float(sig["tp_dist"])
            tp_px = entry_px + tp_dist if side == 1 else entry_px - tp_dist

        if not (math.isfinite(sl_dist) and math.isfinite(tp_dist) and sl_dist > 0.30 and tp_dist > 0.60):
            skip("invalid_sl_tp")
            continue

        # Planned risk and RR check (include exit slippage + commission in risk check!)
        planned_loss_usd = (sl_dist + cost.slip_per_side_usd) * dpm + cost.commission_rt_usd
        planned_gain_usd = (tp_dist) * dpm - cost.commission_rt_usd
        gross_rr = tp_dist / sl_dist
        if gross_rr < rules.min_rr - 1e-6:
            skip("rr_below_2")
            continue
        if gross_rr > rules.max_rr + 1e-6:
            # Cap TP to max_rr * sl_dist
            tp_dist = sl_dist * rules.max_rr
            tp_px = entry_px + tp_dist if side == 1 else entry_px - tp_dist
            gross_rr = rules.max_rr
            planned_gain_usd = tp_dist * dpm - cost.commission_rt_usd

        if planned_loss_usd > max_loss_cap:
            skip("sl_exceeds_4pct")
            continue

        # Daily 4% ($200) loss budget guard: never allow planned risk to push realized daily loss below -$200
        if daily_pnl - planned_loss_usd < -max_loss_cap:
            skip("daily_4pct_cap")
            continue

        # Simulate forward bar-by-bar from e_idx
        max_hold = int(sig.get("max_hold", rules.max_hold_bars))
        be_trig = sig.get("be_trigger_r", None)
        lock2_trig = sig.get("trail_trigger_r", None)
        lock2_val = sig.get("trail_lock_r", None)

        cur_sl = sl_px
        sl_is_be = False
        exit_idx = e_idx
        exit_px = entry_px
        exit_reason = "TIME"
        mae_usd = 0.0

        end_k = min(n - 1, e_idx + max_hold)
        for k in range(e_idx, end_k + 1):
            k_sp = max(float(sp_arr[k]), cost.spread_floor_usd) + cost.spread_add_usd
            k_o = float(o_arr[k])
            k_h = float(h_arr[k])
            k_l = float(l_arr[k])
            k_c = float(c_arr[k])

            # EOD flat check (at bar open if day changed or minute >= eod_flat)
            if k > e_idx and (int(day_arr[k]) != d_id or int(mod_arr[k]) >= rules.eod_flat_minute_utc):
                exit_idx = k
                exit_px = (k_o - cost.slip_per_side_usd) if side == 1 else (k_o + k_sp + cost.slip_per_side_usd)
                exit_reason = "EOD"
                break

            if side == 1:
                # Conservative floating MAE on bid low
                fl_pnl = (k_l - entry_px) * dpm - cost.commission_rt_usd
                if fl_pnl < mae_usd:
                    mae_usd = fl_pnl
                hit_sl = k_l <= cur_sl
                hit_tp = k_h >= tp_px
                # Conservative: if both hit in same 1m bar, SL wins!
                if hit_sl:
                    fill_sl = min(k_o, cur_sl) if k > e_idx else cur_sl
                    exit_idx = k
                    exit_px = fill_sl - cost.slip_per_side_usd
                    exit_reason = "BE" if sl_is_be else "SL"
                    break
                if hit_tp:
                    exit_idx = k
                    exit_px = tp_px
                    exit_reason = "TP"
                    break
                # Optional bar-close-only profit lock (evaluated strictly AFTER bar k finishes)
                if be_trig is not None and not sl_is_be:
                    if (k_c - entry_px) >= be_trig * sl_dist:
                        cur_sl = max(cur_sl, entry_px + 0.05 * sl_dist)
                        sl_is_be = True
                if lock2_trig is not None and lock2_val is not None:
                    if (k_c - entry_px) >= lock2_trig * sl_dist:
                        cur_sl = max(cur_sl, entry_px + lock2_val * sl_dist)
                        sl_is_be = True
            else:
                # Short exits execute on ASK = bid + spread
                ask_o = k_o + k_sp
                ask_h = k_h + k_sp
                ask_l = k_l + k_sp
                ask_c = k_c + k_sp
                fl_pnl = (entry_px - ask_h) * dpm - cost.commission_rt_usd
                if fl_pnl < mae_usd:
                    mae_usd = fl_pnl
                hit_sl = ask_h >= cur_sl
                hit_tp = ask_l <= tp_px
                if hit_sl:
                    fill_sl = max(ask_o, cur_sl) if k > e_idx else cur_sl
                    exit_idx = k
                    exit_px = fill_sl + cost.slip_per_side_usd
                    exit_reason = "BE" if sl_is_be else "SL"
                    break
                if hit_tp:
                    exit_idx = k
                    exit_px = tp_px
                    exit_reason = "TP"
                    break
                if be_trig is not None and not sl_is_be:
                    if (entry_px - ask_c) >= be_trig * sl_dist:
                        cur_sl = min(cur_sl, entry_px - 0.05 * sl_dist)
                        sl_is_be = True
                if lock2_trig is not None and lock2_val is not None:
                    if (entry_px - ask_c) >= lock2_trig * sl_dist:
                        cur_sl = min(cur_sl, entry_px - lock2_val * sl_dist)
                        sl_is_be = True

            if k == end_k:
                exit_idx = k
                exit_px = (k_c - cost.slip_per_side_usd) if side == 1 else (k_c + k_sp + cost.slip_per_side_usd)
                exit_reason = "TIME"
                break

        raw_move = (exit_px - entry_px) if side == 1 else (entry_px - exit_px)
        pnl_usd = raw_move * dpm - cost.commission_rt_usd
        r_mult = pnl_usd / planned_loss_usd if planned_loss_usd > 0 else 0.0

        # Track conservative floating drawdown BEFORE closing
        worst_floating_eq = equity + min(mae_usd, pnl_usd)
        fl_dd = peak_equity - worst_floating_eq
        if fl_dd > max_dd_usd:
            max_dd_usd = fl_dd
        fl_dd_pct = 100.0 * fl_dd / max(rules.initial_capital, peak_equity)
        if fl_dd_pct > max_dd_pct:
            max_dd_pct = fl_dd_pct

        equity += pnl_usd
        if equity > peak_equity:
            peak_equity = equity
        cl_dd = peak_equity - equity
        if cl_dd > max_dd_usd:
            max_dd_usd = cl_dd
        cl_dd_pct = 100.0 * cl_dd / max(rules.initial_capital, peak_equity)
        if cl_dd_pct > max_dd_pct:
            max_dd_pct = cl_dd_pct

        daily_pnl += pnl_usd
        daily_trades += 1
        day_pnls[d_id] = day_pnls.get(d_id, 0.0) + pnl_usd
        day_counts[d_id] = day_counts.get(d_id, 0) + 1
        blocked_until_idx = exit_idx + rules.cooldown_bars

        trades.append(Trade(
            signal_idx=s_idx, entry_idx=e_idx, exit_idx=exit_idx,
            entry_time=int(t_arr[e_idx]), exit_time=int(t_arr[exit_idx]),
            month=int(mo_arr[e_idx]), day_id=d_id, side=side,
            entry_price=entry_px, exit_price=exit_px, sl_price=sl_px, tp_price=tp_px,
            planned_risk_usd=planned_loss_usd, planned_rr=gross_rr,
            pnl_usd=pnl_usd, r_mult=r_mult, exit_reason=exit_reason,
            tag=str(sig.get("tag", "")), mae_usd=mae_usd,
        ))

    # Active market trading days in [start_ts, end_ts) (vectorized)
    m_span = (t_arr >= start_ts) & (t_arr < end_ts)
    all_trading_days, counts = np.unique(day_arr[m_span], return_counts=True)
    real_days = [int(d) for d, c in zip(all_trading_days, counts) if int(c) >= 300]
    n_days = max(1, len(real_days))

    return summarize_trades(trades, n_days, real_days, day_pnls, day_counts, max_dd_usd, max_dd_pct, rules, cost, skipped_reasons)


def evaluate_suite(
    data: MarketData,
    signals: list[dict[str, Any]],
    name: str,
    rules: AccountRules | None = None,
) -> dict[str, Any]:
    """Run standardized zero-leakage multi-period & stress-cost evaluation."""
    rules = rules or AccountRules()
    ts = lambda y, m, d: int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())
    periods = {
        "2026_base": (ts(2026, 1, 1), ts(2027, 1, 1), BASE_COST),
        "2026_stress": (ts(2026, 1, 1), ts(2027, 1, 1), STRESS_COST),
        "2026_h1": (ts(2026, 1, 1), ts(2026, 7, 1), BASE_COST),
        "2026_h2": (ts(2026, 7, 1), ts(2027, 1, 1), BASE_COST),
        "2025_base": (ts(2025, 1, 1), ts(2026, 1, 1), BASE_COST),
        "2024_base": (ts(2024, 1, 1), ts(2025, 1, 1), BASE_COST),
    }
    out = {"name": name}
    for k, (a, b, cm) in periods.items():
        r = simulate_signals(data, signals, a, b, cm, rules)
        r.pop("trade_list", None)
        if k != "2026_base":
            r.pop("monthly", None)
            r.pop("skipped", None)
        out[k] = r
    return out


def summarize_trades(
    trades: list[Trade],
    n_days: int,
    real_days: list[int],
    day_pnls: dict[int, float],
    day_counts: dict[int, int],
    max_dd_usd: float,
    max_dd_pct: float,
    rules: AccountRules,
    cost: CostModel,
    skipped_reasons: dict[str, int],
) -> dict[str, Any]:
    n_tr = len(trades)
    if n_tr == 0:
        return {
            "trades": 0, "trading_days": n_days, "trades_per_day": 0.0,
            "net_usd": 0.0, "return_pct": 0.0, "win_rate": 0.0, "profit_factor": 0.0,
            "expectancy_usd": 0.0, "expectancy_r": 0.0, "avg_win_usd": 0.0, "avg_loss_usd": 0.0,
            "realized_rr": 0.0, "max_dd_usd": 0.0, "max_dd_pct": 0.0,
            "worst_day_usd": 0.0, "worst_day_pct": 0.0, "max_consec_losses": 0,
            "profitable_months": 0, "total_months": 0, "monthly": {},
            "pct_days_ge_1": 0.0, "pct_days_ge_2": 0.0,
            "long": {}, "short": {}, "cost_model": cost.name, "skipped": skipped_reasons,
            "trade_list": trades,
        }

    pnls = np.array([tr.pnl_usd for tr in trades], dtype=np.float64)
    rs = np.array([tr.r_mult for tr in trades], dtype=np.float64)
    wins = pnls[pnls > 0]
    losses = pnls[pnls <= 0]
    gross_win = float(np.sum(wins))
    gross_loss = float(abs(np.sum(losses)))
    net_usd = float(np.sum(pnls))
    pf = gross_win / gross_loss if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
    wr = 100.0 * len(wins) / n_tr
    avg_win = float(np.mean(wins)) if len(wins) else 0.0
    avg_loss = float(abs(np.mean(losses))) if len(losses) else 0.0
    realized_rr = avg_win / avg_loss if avg_loss > 0 else 0.0

    # Max consecutive losses
    max_cl = cur_cl = 0
    for p in pnls:
        if p <= 0:
            cur_cl += 1
            if cur_cl > max_cl:
                max_cl = cur_cl
        else:
            cur_cl = 0

    # Daily stats
    daily_vec = np.array([day_pnls.get(d, 0.0) for d in real_days], dtype=np.float64)
    worst_day_usd = float(np.min(daily_vec)) if len(daily_vec) else 0.0
    sharpe_daily = float(np.mean(daily_vec) / np.std(daily_vec) * math.sqrt(252)) if np.std(daily_vec) > 0 else 0.0
    days_ge1 = sum(1 for d in real_days if day_counts.get(d, 0) >= 1)
    days_ge2 = sum(1 for d in real_days if day_counts.get(d, 0) >= 2)

    # Monthly breakdown
    monthly = {}
    for tr in trades:
        m = str(tr.month)
        b = monthly.setdefault(m, {"trades": 0, "wins": 0, "net_usd": 0.0, "gross_win": 0.0, "gross_loss": 0.0})
        b["trades"] += 1
        if tr.pnl_usd > 0:
            b["wins"] += 1
            b["gross_win"] += tr.pnl_usd
        else:
            b["gross_loss"] += abs(tr.pnl_usd)
        b["net_usd"] += tr.pnl_usd
    for m, b in monthly.items():
        b["wr"] = round(100.0 * b["wins"] / b["trades"], 1) if b["trades"] else 0.0
        b["pf"] = round(b["gross_win"] / b["gross_loss"], 2) if b["gross_loss"] > 0 else (99.0 if b["gross_win"] > 0 else 0.0)
        b["net_usd"] = round(b["net_usd"], 2)
        del b["gross_win"], b["gross_loss"]

    prof_months = sum(1 for b in monthly.values() if b["net_usd"] > 0)

    def side_stats(side_val: int):
        sub = [tr.pnl_usd for tr in trades if tr.side == side_val]
        if not sub:
            return {"trades": 0, "wr": 0.0, "pf": 0.0, "net_usd": 0.0}
        arr = np.array(sub)
        gw = float(arr[arr > 0].sum())
        gl = float(abs(arr[arr <= 0].sum()))
        return {
            "trades": len(sub),
            "wr": round(100.0 * np.sum(arr > 0) / len(sub), 2),
            "pf": round(gw / gl, 3) if gl > 0 else 99.0,
            "net_usd": round(float(arr.sum()), 2),
        }

    # Exit reasons
    exits = {}
    for tr in trades:
        exits[tr.exit_reason] = exits.get(tr.exit_reason, 0) + 1

    return {
        "trades": n_tr,
        "trading_days": n_days,
        "trades_per_day": round(n_tr / n_days, 2),
        "pct_days_ge_1": round(100.0 * days_ge1 / n_days, 1),
        "pct_days_ge_2": round(100.0 * days_ge2 / n_days, 1),
        "net_usd": round(net_usd, 2),
        "return_pct": round(100.0 * net_usd / rules.initial_capital, 2),
        "win_rate": round(wr, 2),
        "profit_factor": round(pf, 3),
        "expectancy_usd": round(net_usd / n_tr, 2),
        "expectancy_r": round(float(np.mean(rs)), 4),
        "avg_win_usd": round(avg_win, 2),
        "avg_loss_usd": round(avg_loss, 2),
        "realized_rr": round(realized_rr, 2),
        "avg_planned_risk_usd": round(float(np.mean([tr.planned_risk_usd for tr in trades])), 2),
        "avg_planned_rr": round(float(np.mean([tr.planned_rr for tr in trades])), 2),
        "max_dd_usd": round(max_dd_usd, 2),
        "max_dd_pct": round(max_dd_pct, 2),
        "worst_day_usd": round(worst_day_usd, 2),
        "worst_day_pct": round(100.0 * worst_day_usd / rules.initial_capital, 2),
        "max_consec_losses": max_cl,
        "sharpe_daily": round(sharpe_daily, 2),
        "profitable_months": prof_months,
        "total_months": len(monthly),
        "monthly": monthly,
        "long": side_stats(1),
        "short": side_stats(-1),
        "exits": exits,
        "cost_model": cost.name,
        "skipped": skipped_reasons,
        "trade_list": trades,
    }
