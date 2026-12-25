"""Stage 6: Real MT5 Tick-Spread & Raw Tick-by-Tick Execution Latency Audit.

Verifies the XAUUSD 2026 Champion Strategy (`C4_Quad_Online20D_RR22_BE13`) and its
High-Win-Rate Sister (`C4_Quad_Online20D_RR20_BE10`) against TWO independent real-tick datasets:

  PART A — Full-Year 2026 Real Broker Tick-Spread Replay (`xau_tick_m1.npz`, 2026-01-01..2026-12-18):
    Replays every 2026 trade using actual per-minute broker tick-level mean spread (`tk_sp_mean`)
    and brutal worst-tick-of-minute spread (`tk_sp_max`), comparing side-by-side against M1 Base/Stress.

  PART B — Live MT5 Raw Tick-by-Tick Millisecond Execution & Latency Replay (`mt5.copy_ticks_range`):
    Pulls millions of raw bid/ask ticks directly from MetaTrader 5 across 5 representative 2026 weeks
    spanning every market regime (Jan boom, Mar crash, Jun breakdown, Oct wide-spread chop, Nov trend),
    and replays entries, bar-close BE locks, real tick-ordered TP/SL fills, and real stop-overrun
    slippage at 0 ms, 250 ms, 500 ms, and 1,000 ms execution latency.

Must be run with `.venv\\Scripts\\python.exe` (which has MetaTrader5 + numpy).
"""
from __future__ import annotations

import datetime as dt
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

SWARM_DIR = Path(__file__).resolve().parent
REPO_DIR = SWARM_DIR.parent.parent
sys.path.insert(0, str(SWARM_DIR))

import engine as E
import champion_strategy as CS

UTC = dt.timezone.utc
TICK_NPZ = REPO_DIR / "research" / "xau-adaptive-ai" / "data" / "xau_tick_m1.npz"
OUT_JSON = SWARM_DIR / "results" / "real_tick_verification.json"


def _eu_dst_offset_for_utc_ts(utc_ts: int) -> int:
    """True UTC unix timestamp -> MetaQuotes-Demo broker server offset (+7200 EET or +10800 EEST)."""
    def last_sunday_01utc(year: int, month: int) -> int:
        nxt = dt.datetime(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1, tzinfo=UTC)
        last_day = nxt - dt.timedelta(days=1)
        offset_days = (last_day.weekday() + 1) % 7
        sun = last_day - dt.timedelta(days=offset_days)
        return int(sun.replace(hour=1, minute=0, second=0).timestamp())

    yr = dt.datetime.fromtimestamp(utc_ts, UTC).year
    if last_sunday_01utc(yr, 3) <= utc_ts < last_sunday_01utc(yr, 10):
        return 10800
    return 7200


def _replace_spreads(data: E.MarketData, sp_arr: np.ndarray) -> E.MarketData:
    return E.MarketData(
        time=data.time, open=data.open, high=data.high, low=data.low, close=data.close,
        tv=data.tv, spread_usd=sp_arr, day_id=data.day_id, min_of_day=data.min_of_day,
        dow=data.dow, month_key=data.month_key,
    )


def run_part_a_tick_spread_replay(data: E.MarketData) -> dict[str, Any]:
    print("=" * 100)
    print("PART A: FULL-YEAR 2026 REAL BROKER TICK-SPREAD REPLAY (xau_tick_m1.npz)")
    print("=" * 100)
    tk = np.load(TICK_NPZ)
    t_open = tk["time_open"].astype(np.int64)
    cols = tk["cols"].tolist()
    X = tk["X"]
    c_sp_mean = cols.index("tk_sp_mean")
    c_sp_max = cols.index("tk_sp_max")
    c_tk_n = cols.index("tk_n")

    t_start = int(dt.datetime(2026, 1, 1, tzinfo=UTC).timestamp())
    t_end = int(t_open[-1]) + 60  # inclusive of last tick-covered bar (2026-12-18 20:59 UTC)

    # Align tick spreads onto MarketData
    idx = np.searchsorted(data.time, t_open)
    valid = (idx < len(data.time)) & (data.time[np.minimum(idx, len(data.time) - 1)] == t_open)
    m_2026 = (data.time >= t_start) & (data.time < t_end)
    n_2026 = int(np.sum(m_2026))

    sp_mean_full = data.spread_usd.copy()
    sp_max_full = data.spread_usd.copy()
    matched_mask = np.zeros(len(data.time), dtype=bool)

    v_idx = idx[valid]
    sp_mean_full[v_idx] = np.where(np.isfinite(X[valid, c_sp_mean]), X[valid, c_sp_mean], sp_mean_full[v_idx])
    sp_max_full[v_idx] = np.where(np.isfinite(X[valid, c_sp_max]), X[valid, c_sp_max], sp_max_full[v_idx])
    matched_mask[v_idx] = True

    cov_2026 = float(np.sum(matched_mask & m_2026)) / max(1, n_2026)
    sp_2026_mean = sp_mean_full[m_2026 & matched_mask]
    sp_2026_max = sp_max_full[m_2026 & matched_mask]
    print(
        f"  Aligned coverage (2026-01-01..{dt.datetime.fromtimestamp(int(t_open[-1]), UTC).strftime('%Y-%m-%d %H:%M UTC')}): "
        f"{cov_2026*100:.2f}% ({int(np.sum(matched_mask & m_2026)):,}/{n_2026:,} M1 bars)"
    )
    print(
        f"  Real 2026 tick spread stats: tk_sp_mean median=${np.median(sp_2026_mean):.3f} mean=${np.mean(sp_2026_mean):.3f} "
        f"p95=${np.percentile(sp_2026_mean, 95):.3f} | tk_sp_max median=${np.median(sp_2026_max):.3f} p95=${np.percentile(sp_2026_max, 95):.3f}"
    )

    md_mean = _replace_spreads(data, sp_mean_full)
    md_max = _replace_spreads(data, sp_max_full)

    # Cost scenarios (apples-to-apples over exact tick-covered 2026 span)
    scenarios = [
        ("M1_Engine_BaseCost", data, E.BASE_COST),
        ("M1_Engine_Stress2x", data, E.STRESS_COST),
        (
            "RealTick_MeanSpread_RawBroker",
            md_mean,
            E.CostModel(name="real_tick_mean_raw", spread_floor_usd=0.0, spread_add_usd=0.0,
                        spread_cap_entry_usd=0.65, slip_per_side_usd=0.03, commission_rt_usd=0.00),
        ),
        (
            "RealTick_MeanSpread_ECN",
            md_mean,
            E.CostModel(name="real_tick_mean_ecn", spread_floor_usd=0.0, spread_add_usd=0.0,
                        spread_cap_entry_usd=0.65, slip_per_side_usd=0.05, commission_rt_usd=0.70),
        ),
        (
            "RealTick_MeanSpread_ECN_HeavySlip",
            md_mean,
            E.CostModel(name="real_tick_mean_heavy", spread_floor_usd=0.0, spread_add_usd=0.0,
                        spread_cap_entry_usd=0.75, slip_per_side_usd=0.10, commission_rt_usd=0.70),
        ),
        (
            "RealTick_MaxSpread_WorstTickECN",
            md_max,
            E.CostModel(name="real_tick_max_worst", spread_floor_usd=0.0, spread_add_usd=0.0,
                        spread_cap_entry_usd=0.90, slip_per_side_usd=0.08, commission_rt_usd=0.70),
        ),
    ]

    results: dict[str, Any] = {
        "window_utc": [
            dt.datetime.fromtimestamp(t_start, UTC).isoformat(),
            dt.datetime.fromtimestamp(t_end, UTC).isoformat(),
        ],
        "coverage_pct": round(cov_2026 * 100.0, 2),
        "spread_stats_usd": {
            "tk_sp_mean_median": round(float(np.median(sp_2026_mean)), 4),
            "tk_sp_mean_avg": round(float(np.mean(sp_2026_mean)), 4),
            "tk_sp_mean_p95": round(float(np.percentile(sp_2026_mean, 95)), 4),
            "tk_sp_max_median": round(float(np.median(sp_2026_max)), 4),
            "tk_sp_max_avg": round(float(np.mean(sp_2026_max)), 4),
            "tk_sp_max_p95": round(float(np.percentile(sp_2026_max, 95)), 4),
        },
        "presets": {},
    }

    for preset_key, cfg in [("champion_rr22_be13", CS.CHAMPION_DEFAULT), ("hiwr_rr20_be10", CS.CHAMPION_HIWR)]:
        print(f"\n  --- Preset: {cfg.name} ---")
        preset_out = {}
        # Cache signals per dataset variant (note: signal spread-ratio gate uses real spreads on md_mean/md_max!)
        sig_cache = {
            id(data): CS.generate_champion_signals(data, cfg),
            id(md_mean): CS.generate_champion_signals(md_mean, cfg),
            id(md_max): CS.generate_champion_signals(md_max, cfg),
        }
        for s_name, md_use, cm in scenarios:
            res = E.simulate_signals(md_use, sig_cache[id(md_use)], t_start, t_end, cm)
            res.pop("trade_list", None)
            preset_out[s_name] = res
            print(
                f"    {s_name:34s} | T={res['trades']:3d} ({res['trades_per_day']:4.2f}/d) | "
                f"WR={res['win_rate']:5.2f}% | PF={res['profit_factor']:5.3f} | "
                f"Net=${res['net_usd']:+9.2f} | DD={res['max_dd_pct']:5.2f}% | "
                f"Sh={res['sharpe_daily']:4.2f} | Mo={res['profitable_months']:2d}/{res['total_months']:2d} | "
                f"WD=${res['worst_day_usd']:+7.2f}"
            )
        results["presets"][preset_key] = preset_out
    return results


def _replay_week_raw_ticks(
    ticks: np.ndarray,
    data: E.MarketData,
    week_sigs: list[dict[str, Any]],
    week_start_utc: int,
    week_end_utc: int,
    latency_ms: int,
    commission_rt_usd: float,
    rules: E.AccountRules,
) -> dict[str, Any]:
    """Chronological raw-tick simulator on MetaTrader5 tick array (exact Bid/Ask, stop overruns, latency)."""
    t_msc = ticks["time_msc"].astype(np.int64)
    bids = ticks["bid"].astype(np.float64)
    asks = ticks["ask"].astype(np.float64)
    # Filter corrupted zero quotes if any
    good = (bids > 100.0) & (asks >= bids) & ((asks - bids) < 25.0)
    t_msc = t_msc[good]
    bids = bids[good]
    asks = asks[good]
    n_tk = len(t_msc)
    if n_tk == 0:
        return {"error": "no_ticks"}

    # Convert broker time_msc -> true UTC ms (offset is constant within any single non-DST-change week,
    # compute per-tick cleanly from week_start/week_end)
    off_s = _eu_dst_offset_for_utc_ts(week_start_utc)
    off_e = _eu_dst_offset_for_utc_ts(week_end_utc - 60)
    if off_s == off_e:
        utc_msc = t_msc - off_s * 1000
    else:
        # Rare DST week transition: compute exact offset per second
        sec_arr = t_msc // 1000
        offs = np.array([CS._eu_dst_offset_for_broker_ts(int(s)) for s in sec_arr], dtype=np.int64)
        utc_msc = t_msc - offs * 1000

    dpm = rules.dollar_per_move
    max_loss_cap = rules.max_loss_usd

    trades_out = []
    cur_day = -1
    daily_pnl = 0.0
    blocked_until_utc_ms = -1
    skipped: dict[str, int] = {}

    open_align_deltas = []
    entry_spreads = []
    entry_lat_slips = []
    sl_overruns = []

    for sig in week_sigs:
        s_idx = int(sig["idx"])
        e_idx = s_idx + 1
        e_utc_s = int(data.time[e_idx])
        if not (week_start_utc <= e_utc_s < week_end_utc):
            continue

        target_entry_ms = e_utc_s * 1000 + latency_ms
        if target_entry_ms <= blocked_until_utc_ms:
            skipped["in_trade_or_cooldown"] = skipped.get("in_trade_or_cooldown", 0) + 1
            continue

        d_id = int(data.day_id[e_idx])
        if d_id != cur_day:
            cur_day = d_id
            daily_pnl = 0.0

        if int(data.min_of_day[e_idx]) >= rules.eod_flat_minute_utc - 10:
            skipped["near_eod"] = skipped.get("near_eod", 0) + 1
            continue

        # Locate exact 0ms tick (for alignment/latency measurement) and actual latency tick
        i0 = int(np.searchsorted(utc_msc, e_utc_s * 1000, side="left"))
        ie = int(np.searchsorted(utc_msc, target_entry_ms, side="left"))
        if ie >= n_tk or i0 >= n_tk:
            skipped["no_tick_at_entry"] = skipped.get("no_tick_at_entry", 0) + 1
            continue
        # Ensure tick is within 60s of bar open (not across a weekend/gap)
        if utc_msc[ie] - e_utc_s * 1000 > 60_000:
            skipped["tick_gap_at_entry"] = skipped.get("tick_gap_at_entry", 0) + 1
            continue

        open_align_deltas.append(abs(float(bids[i0]) - float(data.open[e_idx])))
        sp_e = float(asks[ie] - bids[ie])
        if sp_e > 0.65:
            skipped["wide_spread"] = skipped.get("wide_spread", 0) + 1
            continue

        side = 1 if sig["side"] > 0 else -1
        entry_px = float(asks[ie]) if side == 1 else float(bids[ie])
        ref0_px = float(asks[i0]) if side == 1 else float(bids[i0])
        lat_slip = (entry_px - ref0_px) if side == 1 else (ref0_px - entry_px)

        sl_dist = float(sig["sl_dist"])
        tp_dist = float(sig["tp_dist"])
        sl_px = entry_px - sl_dist if side == 1 else entry_px + sl_dist
        tp_px = entry_px + tp_dist if side == 1 else entry_px - tp_dist

        planned_loss_usd = (sl_dist + 0.05) * dpm + commission_rt_usd
        if planned_loss_usd > max_loss_cap:
            skipped["sl_exceeds_4pct"] = skipped.get("sl_exceeds_4pct", 0) + 1
            continue
        if daily_pnl - planned_loss_usd < -max_loss_cap:
            skipped["daily_4pct_cap"] = skipped.get("daily_4pct_cap", 0) + 1
            continue

        entry_spreads.append(sp_e)
        entry_lat_slips.append(lat_slip)

        # Forward raw-tick walk
        max_hold_ms = int(sig.get("max_hold", rules.max_hold_bars)) * 60_000
        eod_utc_ms = (d_id * 86400 + rules.eod_flat_minute_utc * 60) * 1000
        deadline_ms = min(e_utc_s * 1000 + max_hold_ms, eod_utc_ms)
        be_trig = sig.get("be_trigger_r", None)

        cur_sl = sl_px
        sl_is_be = False
        next_m1_close_ms = (e_utc_s + 60) * 1000
        be_pending_activate_ms = -1
        be_pending_sl = cur_sl

        exit_ms = int(utc_msc[ie])
        exit_px = entry_px
        exit_reason = "TIME"

        # Fast scan over ticks in [ie+1, end_tick]
        i_end = int(np.searchsorted(utc_msc, deadline_ms + 60_000, side="right"))
        i_end = min(n_tk, max(ie + 1, i_end))

        last_bid = float(bids[ie])
        last_ask = float(asks[ie])
        for k in range(ie + 1, i_end):
            tk_t = int(utc_msc[k])
            tk_b = float(bids[k])
            tk_a = float(asks[k])

            # Check if an M1 bar just closed BEFORE this tick -> evaluate bar-close-only BE rule
            if be_trig is not None and not sl_is_be and be_pending_activate_ms < 0 and tk_t >= next_m1_close_ms:
                # Advance minute bucket(s) cleanly using the last observed price prior to M1 close
                while tk_t >= next_m1_close_ms:
                    if side == 1 and (last_bid - entry_px) >= be_trig * sl_dist:
                        be_pending_sl = max(cur_sl, entry_px + 0.05 * sl_dist)
                        be_pending_activate_ms = next_m1_close_ms + latency_ms
                        break
                    if side == -1 and (entry_px - last_ask) >= be_trig * sl_dist:
                        be_pending_sl = min(cur_sl, entry_px - 0.05 * sl_dist)
                        be_pending_activate_ms = next_m1_close_ms + latency_ms
                        break
                    next_m1_close_ms += 60_000

            if be_pending_activate_ms >= 0 and not sl_is_be and tk_t >= be_pending_activate_ms:
                cur_sl = be_pending_sl
                sl_is_be = True

            # EOD / Time deadline
            if tk_t >= deadline_ms:
                exit_ms = tk_t
                exit_px = tk_b if side == 1 else tk_a
                exit_reason = "EOD" if deadline_ms == eod_utc_ms else "TIME"
                break

            if side == 1:
                if tk_b <= cur_sl:
                    exit_ms = tk_t
                    exit_px = tk_b  # Exact market stop fill (includes any tick gap / overrun!)
                    overrun = max(0.0, cur_sl - tk_b)
                    sl_overruns.append(overrun)
                    exit_reason = "BE" if sl_is_be else "SL"
                    break
                if tk_b >= tp_px:
                    exit_ms = tk_t
                    exit_px = tp_px  # Limit TP fill (conservative: no positive slippage)
                    exit_reason = "TP"
                    break
            else:
                if tk_a >= cur_sl:
                    exit_ms = tk_t
                    exit_px = tk_a  # Exact market stop fill
                    overrun = max(0.0, tk_a - cur_sl)
                    sl_overruns.append(overrun)
                    exit_reason = "BE" if sl_is_be else "SL"
                    break
                if tk_a <= tp_px:
                    exit_ms = tk_t
                    exit_px = tp_px
                    exit_reason = "TP"
                    break

            last_bid = tk_b
            last_ask = tk_a
        else:
            # Reached end of week's tick buffer
            k_last = max(ie, i_end - 1)
            exit_ms = int(utc_msc[k_last])
            exit_px = float(bids[k_last]) if side == 1 else float(asks[k_last])
            exit_reason = "EOD"

        raw_move = (exit_px - entry_px) if side == 1 else (entry_px - exit_px)
        pnl_usd = raw_move * dpm - commission_rt_usd
        daily_pnl += pnl_usd
        # 5-bar cooldown matching M1 engine
        exit_m1_floor_ms = (exit_ms // 60_000) * 60_000
        blocked_until_utc_ms = exit_m1_floor_ms + (rules.cooldown_bars + 1) * 60_000 - 1

        trades_out.append({
            "entry_utc": dt.datetime.fromtimestamp(e_utc_s, UTC).strftime("%Y-%m-%d %H:%M"),
            "side": side,
            "tag": sig["tag"],
            "entry_px": round(entry_px, 2),
            "exit_px": round(exit_px, 2),
            "sl_dist": round(sl_dist, 2),
            "pnl_usd": round(pnl_usd, 2),
            "reason": exit_reason,
            "entry_spread": round(sp_e, 3),
            "lat_slip": round(lat_slip, 3),
        })

    return {
        "n_ticks": n_tk,
        "trades": trades_out,
        "skipped": skipped,
        "open_align_deltas": open_align_deltas,
        "entry_spreads": entry_spreads,
        "entry_lat_slips": entry_lat_slips,
        "sl_overruns": sl_overruns,
    }


def run_part_b_mt5_raw_tick_latency(data: E.MarketData) -> dict[str, Any]:
    print("\n" + "=" * 100)
    print("PART B: LIVE MT5 RAW TICK-BY-TICK EXECUTION & LATENCY REPLAY (5 REGIME WEEKS, 0ms..1000ms)")
    print("=" * 100)
    import MetaTrader5 as mt5

    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")

    weeks = [
        ("W1_Jan_Boom",       dt.datetime(2026, 1, 19, 0, 0, tzinfo=UTC), dt.datetime(2026, 1, 24, 0, 0, tzinfo=UTC)),
        ("W2_Mar_Crash",      dt.datetime(2026, 3,  9, 0, 0, tzinfo=UTC), dt.datetime(2026, 3, 14, 0, 0, tzinfo=UTC)),
        ("W3_Jun_Breakdown",  dt.datetime(2026, 6, 15, 0, 0, tzinfo=UTC), dt.datetime(2026, 6, 20, 0, 0, tzinfo=UTC)),
        ("W4_Oct_WideSpChop", dt.datetime(2026, 10, 12, 0, 0, tzinfo=UTC), dt.datetime(2026, 10, 17, 0, 0, tzinfo=UTC)),
        ("W5_Nov_Trend",      dt.datetime(2026, 11,  9, 0, 0, tzinfo=UTC), dt.datetime(2026, 11, 14, 0, 0, tzinfo=UTC)),
    ]

    cfg = CS.CHAMPION_DEFAULT
    sigs = CS.generate_champion_signals(data, cfg)
    rules = E.AccountRules()

    # Fetch raw ticks for all 5 weeks once
    week_ticks: dict[str, np.ndarray] = {}
    total_raw_ticks = 0
    try:
        for wname, dt_s, dt_e in weeks:
            utc_s = int(dt_s.timestamp())
            utc_e = int(dt_e.timestamp())
            # Convert true UTC to broker timestamps + small padding
            b_s = dt.datetime.fromtimestamp(utc_s + _eu_dst_offset_for_utc_ts(utc_s) - 120, UTC)
            b_e = dt.datetime.fromtimestamp(utc_e + _eu_dst_offset_for_utc_ts(utc_e) + 120, UTC)
            t0 = time.perf_counter()
            tks = mt5.copy_ticks_range("XAUUSD", b_s, b_e, mt5.COPY_TICKS_ALL)
            if tks is None or len(tks) == 0:
                raise RuntimeError(f"copy_ticks_range returned empty for {wname}: {mt5.last_error()}")
            week_ticks[wname] = tks
            total_raw_ticks += len(tks)
            print(f"  Fetched {wname:18s}: {len(tks):10,d} raw MT5 ticks ({time.perf_counter() - t0:.2f}s)")
    finally:
        mt5.shutdown()

    print(f"  Total raw MT5 ticks loaded across 5 regime weeks: {total_raw_ticks:,}\n")

    # Also compute M1 engine Base Cost baseline on the exact same 5 weeks for direct parity comparison
    m1_week_trades = 0
    m1_week_net = 0.0
    m1_week_gw = 0.0
    m1_week_gl = 0.0
    m1_week_wins = 0
    m1_by_week = {}
    for wname, dt_s, dt_e in weeks:
        r = E.simulate_signals(data, sigs, int(dt_s.timestamp()), int(dt_e.timestamp()), E.BASE_COST, rules)
        m1_by_week[wname] = {"trades": r["trades"], "wr": r["win_rate"], "pf": r["profit_factor"], "net_usd": r["net_usd"]}
        m1_week_trades += r["trades"]
        m1_week_net += r["net_usd"]
        for tr in r["trade_list"]:
            if tr.pnl_usd > 0:
                m1_week_wins += 1
                m1_week_gw += tr.pnl_usd
            else:
                m1_week_gl += abs(tr.pnl_usd)
    m1_agg = {
        "trades": m1_week_trades,
        "wr": round(100.0 * m1_week_wins / max(1, m1_week_trades), 2),
        "pf": round(m1_week_gw / max(1e-9, m1_week_gl), 3),
        "net_usd": round(m1_week_net, 2),
        "by_week": m1_by_week,
    }
    print(
        f"  M1 Engine Baseline (5 Weeks, BaseCost) | T={m1_agg['trades']:3d} | WR={m1_agg['wr']:5.2f}% | "
        f"PF={m1_agg['pf']:5.3f} | Net=${m1_agg['net_usd']:+8.2f}"
    )

    latency_results = {}
    for comm_label, comm_usd in [("ECN_0.70rt", 0.70), ("RawBroker_0comm", 0.00)]:
        print(f"\n  --- Commission Model: {comm_label} ---")
        tier_out = {}
        for lat_ms in (0, 250, 500, 1000):
            all_tr = []
            all_align = []
            all_sp = []
            all_lslip = []
            all_over = []
            by_w = {}
            for wname, dt_s, dt_e in weeks:
                utc_s = int(dt_s.timestamp())
                utc_e = int(dt_e.timestamp())
                wsigs = [s for s in sigs if utc_s <= int(data.time[s["idx"] + 1]) < utc_e]
                wres = _replay_week_raw_ticks(
                    week_ticks[wname], data, wsigs, utc_s, utc_e, lat_ms, comm_usd, rules
                )
                wtr = wres["trades"]
                wnet = sum(x["pnl_usd"] for x in wtr)
                wwin = sum(1 for x in wtr if x["pnl_usd"] > 0)
                wgw = sum(x["pnl_usd"] for x in wtr if x["pnl_usd"] > 0)
                wgl = sum(abs(x["pnl_usd"]) for x in wtr if x["pnl_usd"] <= 0)
                by_w[wname] = {
                    "trades": len(wtr),
                    "wr": round(100.0 * wwin / max(1, len(wtr)), 1),
                    "pf": round(wgw / wgl, 2) if wgl > 0 else (99.0 if wgw > 0 else 0.0),
                    "net_usd": round(wnet, 2),
                }
                all_tr.extend(wtr)
                all_align.extend(wres["open_align_deltas"])
                all_sp.extend(wres["entry_spreads"])
                all_lslip.extend(wres["entry_lat_slips"])
                all_over.extend(wres["sl_overruns"])

            pnls = np.array([x["pnl_usd"] for x in all_tr], dtype=np.float64)
            gw = float(pnls[pnls > 0].sum()) if len(pnls) else 0.0
            gl = float(abs(pnls[pnls <= 0].sum())) if len(pnls) else 0.0
            pf = gw / gl if gl > 0 else 0.0
            wr = 100.0 * float(np.sum(pnls > 0)) / max(1, len(pnls))
            net = float(pnls.sum()) if len(pnls) else 0.0

            # Track equity DD & worst day across the 5 weeks
            eq = 5000.0
            pk = 5000.0
            mdd_pct = 0.0
            day_map: dict[str, float] = {}
            exits: dict[str, int] = {}
            for x in all_tr:
                eq += x["pnl_usd"]
                if eq > pk:
                    pk = eq
                mdd_pct = max(mdd_pct, 100.0 * (pk - eq) / pk)
                d_str = x["entry_utc"][:10]
                day_map[d_str] = day_map.get(d_str, 0.0) + x["pnl_usd"]
                exits[x["reason"]] = exits.get(x["reason"], 0) + 1
            worst_day = min(day_map.values()) if day_map else 0.0

            rec = {
                "latency_ms": lat_ms,
                "trades": len(all_tr),
                "win_rate": round(wr, 2),
                "profit_factor": round(pf, 3),
                "net_usd": round(net, 2),
                "max_dd_pct": round(mdd_pct, 2),
                "worst_day_usd": round(worst_day, 2),
                "median_open_align_usd": round(float(np.median(all_align)), 4) if all_align else 0.0,
                "p95_open_align_usd": round(float(np.percentile(all_align, 95)), 4) if all_align else 0.0,
                "mean_entry_spread_usd": round(float(np.mean(all_sp)), 4) if all_sp else 0.0,
                "mean_latency_slip_usd": round(float(np.mean(all_lslip)), 4) if all_lslip else 0.0,
                "mean_sl_overrun_usd": round(float(np.mean(all_over)), 4) if all_over else 0.0,
                "p95_sl_overrun_usd": round(float(np.percentile(all_over, 95)), 4) if all_over else 0.0,
                "exits": exits,
                "by_week": by_w,
            }
            tier_out[f"{lat_ms}ms"] = rec
            print(
                f"    Lat={lat_ms:4d}ms | T={rec['trades']:3d} | WR={rec['win_rate']:5.2f}% | "
                f"PF={rec['profit_factor']:5.3f} | Net=${rec['net_usd']:+8.2f} | DD={rec['max_dd_pct']:5.2f}% | "
                f"WD=${rec['worst_day_usd']:+7.2f} | AvgSp=${rec['mean_entry_spread_usd']:.3f} | "
                f"LatSlip=${rec['mean_latency_slip_usd']:+.3f} | SLOver=${rec['mean_sl_overrun_usd']:.3f} "
                f"(AlignMed=${rec['median_open_align_usd']:.3f})"
            )
            if comm_label == "ECN_0.70rt" and lat_ms in (0, 500):
                for wn, wr_d in by_w.items():
                    print(f"       {wn:18s}: T={wr_d['trades']:2d} WR={wr_d['wr']:5.1f}% PF={wr_d['pf']:4.2f} Net=${wr_d['net_usd']:+7.2f}")
        latency_results[comm_label] = tier_out

    return {
        "total_raw_ticks": total_raw_ticks,
        "weeks": [w[0] for w in weeks],
        "m1_engine_baseline": m1_agg,
        "latency_tiers": latency_results,
    }


def main():
    t0 = time.perf_counter()
    data = E.MarketData.load("xauusd_1m_2024_2026.npz")
    part_a = run_part_a_tick_spread_replay(data)
    part_b = run_part_b_mt5_raw_tick_latency(data)

    out = {
        "generated_utc": dt.datetime.now(UTC).isoformat(),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "part_a_full_2026_tick_spreads": part_a,
        "part_b_raw_mt5_ticks_latency": part_b,
    }
    OUT_JSON.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nSaved Real Tick Verification -> {OUT_JSON} (elapsed {out['elapsed_sec']}s)")


if __name__ == "__main__":
    main()
