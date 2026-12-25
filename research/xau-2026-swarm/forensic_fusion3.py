"""Forensic Loss/Pass Diagnostics & $4 Breakeven A/B Testing for XAUUSD Strategy #3.

Uses the EXACT signals exported from production `lib/gold-champion-quad.mjs` (both
Champion #1 `multi` and Quad Fusion `m5`) over 2025-H2 and full 2026 MT5 M1 data,
builds a compact `.npz` bundle for Google Colab L4 GPU optimization, and outputs a
complete forensic report answering:
  1. When and WHY do Champion #1 and Quad Fusion M5 lose vs pass the most?
  2. After WHAT events (loss streaks, time since last trade, regime, engine, chase
     extension, H4 alignment, SL size) do they win/pass vs lose?
  3. Does moving SL to entry after +$4.00 favorable move give a REAL edge or hurt?
  4. What is the exact impact of capping at the first 3 trades/day combined?
  5. Practical $5,000 account & Prop Firm pass metrics (0.05 lot vs 0.10 lot vs 1% risk).
"""
from __future__ import annotations

import json
import math
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

SWARM_DIR = Path(__file__).resolve().parent
DATA_DIR = SWARM_DIR / "data"
RESULTS_DIR = SWARM_DIR / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)

BARS_JSON = DATA_DIR / "fusion3_m1_2025_2026.bin.json"
SIGS_JSON = DATA_DIR / "fusion3_signals_2025_2026.json"
BUNDLE_NPZ = DATA_DIR / "fusion3_bundle.npz"
FORENSIC_OUT = RESULTS_DIR / "fusion3_forensics.json"

ENGINES = ["PB_EMA20", "VolExp_TV", "LonPD_BO", "M1_Sweep", "Liq_Sweep"]
ENGINE_TO_ID = {e: i for i, e in enumerate(ENGINES)}
JAN_2026 = 1767225600  # 2026-01-01T00:00:00Z


def load_and_pack_bundle() -> dict[str, np.ndarray]:
    t0 = time.time()
    bars = json.loads(BARS_JSON.read_text(encoding="utf-8"))
    sigs_doc = json.loads(SIGS_JSON.read_text(encoding="utf-8"))

    m1_time = np.asarray(bars["time"], dtype=np.int64)
    m1_open = np.asarray(bars["open"], dtype=np.float64)
    m1_high = np.asarray(bars["high"], dtype=np.float64)
    m1_low = np.asarray(bars["low"], dtype=np.float64)
    m1_close = np.asarray(bars["close"], dtype=np.float64)
    m1_spread = np.maximum(0.15, np.asarray(bars["spread"], dtype=np.float64) * 0.01)

    # Combine multi + m5 signals with source flag: 0=multi_only, 1=m5_only, 2=both_agreed
    # Deduplicate identical (confirmedAt, side) while preserving highest-priority engine
    by_key: dict[tuple[int, int], dict[str, Any]] = {}
    for s in sigs_doc["multi"]:
        key = (int(s["confirmedAt"]), int(s["side"]))
        item = dict(s)
        item["in_multi"] = 1
        item["in_m5"] = 0
        by_key[key] = item
    for s in sigs_doc["m5"]:
        key = (int(s["confirmedAt"]), int(s["side"]))
        if key in by_key:
            by_key[key]["in_m5"] = 1
            by_key[key]["bothAgreed"] = True
        else:
            item = dict(s)
            item["in_multi"] = 0
            item["in_m5"] = 1
            by_key[key] = item

    # Sort chronologically; if same timestamp has both sides (rare), deterministic order
    combined = sorted(by_key.values(), key=lambda x: (int(x["confirmedAt"]), int(x["side"])))

    # Map each signal's confirmedAt to first M1 bar index with m1_time >= confirmedAt (and <= confirmedAt + 300)
    sig_confirmed = np.asarray([int(s["confirmedAt"]) for s in combined], dtype=np.int64)
    entry_idx = np.searchsorted(m1_time, sig_confirmed, side="left")
    valid_mask = (entry_idx < len(m1_time) - 2)
    valid_mask[valid_mask] &= (m1_time[entry_idx[valid_mask]] - sig_confirmed[valid_mask]) <= 300

    combined = [s for s, v in zip(combined, valid_mask) if v]
    entry_idx = entry_idx[valid_mask].astype(np.int32)

    n_s = len(combined)
    sig_time = np.asarray([int(s["confirmedAt"]) for s in combined], dtype=np.int64)
    sig_side = np.asarray([int(s["side"]) for s in combined], dtype=np.int8)
    sig_engine = np.asarray([ENGINE_TO_ID[s["engine"]] for s in combined], dtype=np.int8)
    sig_in_multi = np.asarray([int(s["in_multi"]) for s in combined], dtype=np.int8)
    sig_in_m5 = np.asarray([int(s["in_m5"]) for s in combined], dtype=np.int8)
    sig_sl = np.asarray([float(s["slDist"]) for s in combined], dtype=np.float64)
    sig_spread = np.asarray([float(s["spreadUsd"]) for s in combined], dtype=np.float64)
    sig_atr14 = np.asarray([float(s["atr14"]) for s in combined], dtype=np.float64)
    sig_atrr = np.asarray([float(s["atrRatio"]) for s in combined], dtype=np.float64)
    sig_h1 = np.asarray([int(s["h1Dir"]) for s in combined], dtype=np.int8)
    sig_h4 = np.asarray([int(s["h4Dir"]) for s in combined], dtype=np.int8)
    sig_aligned_h4 = np.asarray([int(s["alignedH4"]) for s in combined], dtype=np.int8)
    sig_dz = np.asarray([float(s["driftZ20"]) for s in combined], dtype=np.float64)
    sig_hour = np.asarray([int(s["utcHour"]) for s in combined], dtype=np.int8)
    sig_min = np.asarray([int(s["utcMinute"]) for s in combined], dtype=np.int8)
    sig_dow = np.asarray([int(s["dayOfWeek"]) for s in combined], dtype=np.int8)
    sig_vwap_dist = np.asarray([float(s["vwapDistAtr"]) for s in combined], dtype=np.float64)
    sig_dopen_dist = np.asarray([float(s["dayOpenDistAtr"]) for s in combined], dtype=np.float64)
    sig_sl_sp = np.asarray([float(s["slToSpread"]) for s in combined], dtype=np.float64)
    sig_r15 = np.asarray([float(s["prev15RangeAtr"]) for s in combined], dtype=np.float64)
    sig_m10 = np.asarray([float(s["prev10MoveAtr"]) for s in combined], dtype=np.float64)
    sig_body = np.asarray([float(s["barBodyRatio"]) for s in combined], dtype=np.float64)
    sig_rng = np.asarray([float(s["barRangeAtr"]) for s in combined], dtype=np.float64)

    bundle = {
        "m1_time": m1_time,
        "m1_open": m1_open,
        "m1_high": m1_high,
        "m1_low": m1_low,
        "m1_close": m1_close,
        "m1_spread": m1_spread,
        "sig_entry_idx": entry_idx,
        "sig_time": sig_time,
        "sig_side": sig_side,
        "sig_engine": sig_engine,
        "sig_in_multi": sig_in_multi,
        "sig_in_m5": sig_in_m5,
        "sig_sl": sig_sl,
        "sig_spread": sig_spread,
        "sig_atr14": sig_atr14,
        "sig_atrr": sig_atrr,
        "sig_h1": sig_h1,
        "sig_h4": sig_h4,
        "sig_aligned_h4": sig_aligned_h4,
        "sig_dz": sig_dz,
        "sig_hour": sig_hour,
        "sig_min": sig_min,
        "sig_dow": sig_dow,
        "sig_vwap_dist": sig_vwap_dist,
        "sig_dopen_dist": sig_dopen_dist,
        "sig_sl_sp": sig_sl_sp,
        "sig_r15": sig_r15,
        "sig_m10": sig_m10,
        "sig_body": sig_body,
        "sig_rng": sig_rng,
    }
    np.savez_compressed(BUNDLE_NPZ, **bundle)
    print(f"Packed {BUNDLE_NPZ.name} ({BUNDLE_NPZ.stat().st_size / 1e6:.2f} MB) | M1={len(m1_time)} | Unique Combined Signals={n_s} in {time.time() - t0:.2f}s")
    return bundle


def simulate_trades(
    b: dict[str, np.ndarray],
    source_mode: str = "both",  # 'multi' | 'm5' | 'both'
    start_ts: int = JAN_2026,
    end_ts: int = 2_000_000_000,
    rr: float = 2.2,
    be_mode: str = "r_close",  # 'none' | 'r_close' | 'usd_close' | 'usd_intrabar'
    be_trigger: float = 1.3,   # R multiple if r_close, or $ move if usd_*
    be_lock_usd: float = 0.0,  # if usd_* lock entry + be_lock_usd; if r_close lock +0.05R
    max_trades_day: int = 999,
    max_losses_day: int = 999,
    cooldown_min: int = 5,
    lot_mode: str = "fixed",   # 'fixed' | 'risk_pct'
    lot_size: float = 0.10,
    risk_pct: float = 1.0,
    initial_capital: float = 5000.0,
    max_daily_loss_pct: float = 4.0,
    commission_per_lot: float = 6.0,
    slip_usd: float = 0.05,
    eod_flat_min: int = 20 * 60 + 45,
    entry_cutoff_min: int = 20 * 60 + 35,
    max_hold_min: int = 420,
    sig_mask: np.ndarray | None = None,
) -> dict[str, Any]:
    """Chronological zero-lookahead M1 replay matching lib/gold-champion-quad.mjs physics."""
    m1_t = b["m1_time"]
    m1_o = b["m1_open"]
    m1_h = b["m1_high"]
    m1_l = b["m1_low"]
    m1_c = b["m1_close"]
    m1_sp = b["m1_spread"]
    n_m1 = len(m1_t)

    sig_eidx = b["sig_entry_idx"]
    sig_t = b["sig_time"]
    sig_side = b["sig_side"]
    sig_eng = b["sig_engine"]
    sig_im = b["sig_in_multi"]
    sig_i5 = b["sig_in_m5"]
    sig_sl = b["sig_sl"]

    if source_mode == "multi":
        allow = (sig_im == 1)
    elif source_mode == "m5":
        allow = (sig_i5 == 1)
    else:
        allow = np.ones(len(sig_t), dtype=bool)
    allow &= (sig_t >= start_ts) & (sig_t < end_ts)
    if sig_mask is not None:
        allow &= sig_mask

    cand_indices = np.flatnonzero(allow)

    balance = initial_capital
    peak_balance = initial_capital
    max_dd_usd = 0.0
    max_dd_pct = 0.0
    worst_daily_dd_pct = 0.0

    cur_day = -1
    day_start_bal = initial_capital
    daily_pnl = 0.0
    trades_today = 0
    losses_today = 0
    consec_losses_today = 0
    last_exit_time = -10**15
    last_exit_reason = "NONE"
    last_exit_side = 0
    last_exit_pnl = 0.0
    last_trade_gap_min = 9999

    trades: list[dict[str, Any]] = []
    monthly_pnl: dict[str, float] = defaultdict(float)
    daily_pnls: dict[int, float] = defaultdict(float)

    pos_exit_idx = -1

    for si in cand_indices:
        e_idx = int(sig_eidx[si])
        if e_idx <= pos_exit_idx:
            continue  # 1 position at a time
        bar_t = int(m1_t[e_idx])
        day_id = bar_t // 86400
        mod_utc = (bar_t % 86400) // 60
        if mod_utc >= entry_cutoff_min:
            continue

        if day_id != cur_day:
            cur_day = day_id
            day_start_bal = balance
            daily_pnl = 0.0
            trades_today = 0
            losses_today = 0
            consec_losses_today = 0
            last_exit_reason = "NEW_DAY"
            last_exit_side = 0
            last_exit_pnl = 0.0

        if trades_today >= max_trades_day:
            continue
        if losses_today >= max_losses_day:
            continue
        if bar_t - last_exit_time <= cooldown_min * 60:
            continue

        side = int(sig_side[si])
        sl_dist = float(sig_sl[si])
        sp_entry = float(m1_sp[e_idx])

        if lot_mode == "risk_pct":
            risk_budget = initial_capital * (risk_pct / 100.0)
            raw_lot = risk_budget / ((sl_dist + slip_usd) * 100.0 + commission_per_lot)
            cur_lot = max(0.01, min(2.0, math.floor(raw_lot * 100.0) / 100.0))
        else:
            cur_lot = lot_size

        ounces = cur_lot * 100.0
        comm_rt = commission_per_lot * cur_lot
        planned_risk = (sl_dist + slip_usd) * ounces + comm_rt
        max_daily_loss_usd = initial_capital * (max_daily_loss_pct / 100.0)

        if planned_risk > max_daily_loss_usd:
            continue
        if daily_pnl - planned_risk < -max_daily_loss_usd:
            continue

        entry_px = float(m1_o[e_idx]) + (sp_entry if side == 1 else 0.0) + side * slip_usd
        stop_px = entry_px - side * sl_dist
        tp_px = entry_px + side * (sl_dist * rr)

        cur_stop = stop_px
        be_locked = False
        mfe_usd = 0.0
        mae_usd = 0.0
        exit_idx = min(n_m1 - 1, e_idx + max_hold_min)
        exit_px = entry_px
        exit_reason = "TIME"

        end_k = min(n_m1 - 1, e_idx + max_hold_min)
        for k in range(e_idx, end_k + 1):
            kt = int(m1_t[k])
            k_day = kt // 86400
            k_mod = (kt % 86400) // 60
            k_sp = float(m1_sp[k])
            ask_adj = k_sp if side == -1 else 0.0
            k_o = float(m1_o[k]) + ask_adj
            k_h = float(m1_h[k]) + ask_adj
            k_l = float(m1_l[k]) + ask_adj
            k_c = float(m1_c[k]) + ask_adj

            adverse = k_l if side == 1 else k_h
            favorable = k_h if side == 1 else k_l

            fav_move = side * (favorable - entry_px)
            adv_move = side * (entry_px - adverse)
            if fav_move > mfe_usd:
                mfe_usd = fav_move
            if adv_move > mae_usd:
                mae_usd = adv_move

            # Stop-first priority (strictly conservative)
            if side * (adverse - cur_stop) <= 0.0:
                raw_exit = k_o if side * (k_o - cur_stop) < 0.0 else cur_stop
                exit_px = raw_exit - side * slip_usd
                exit_reason = "BE" if be_locked else "SL"
                exit_idx = k
                break
            if side * (favorable - tp_px) >= 0.0:
                exit_px = tp_px - side * slip_usd
                exit_reason = "TP"
                exit_idx = k
                break
            if k_day != day_id or k_mod >= eod_flat_min:
                exit_px = k_c - side * slip_usd
                exit_reason = "EOD"
                exit_idx = k
                break

            # Evaluate Breakeven lock AFTER checking SL/TP on current bar (so intrabar BE only protects NEXT bar!)
            if not be_locked and be_mode != "none":
                if be_mode == "r_close":
                    fav_close = side * (k_c - entry_px)
                    if fav_close >= be_trigger * sl_dist:
                        cur_stop = entry_px + side * (0.05 * sl_dist)
                        be_locked = True
                elif be_mode == "usd_close":
                    fav_close = side * (k_c - entry_px)
                    if fav_close >= be_trigger:
                        cur_stop = entry_px + side * be_lock_usd
                        be_locked = True
                elif be_mode == "usd_intrabar":
                    if fav_move >= be_trigger:
                        cur_stop = entry_px + side * be_lock_usd
                        be_locked = True
        else:
            k_sp = float(m1_sp[end_k])
            ask_adj = k_sp if side == -1 else 0.0
            exit_px = float(m1_c[end_k]) + ask_adj - side * slip_usd
            exit_idx = end_k
            exit_reason = "TIME"

        pnl_usd = side * (exit_px - entry_px) * ounces - comm_rt
        r_mult = (side * (exit_px - entry_px)) / max(sl_dist, 1e-6)
        gap_min = int((bar_t - last_exit_time) // 60) if last_exit_time > 0 else 9999

        trades_today += 1
        prev_losses_today = losses_today
        prev_consec_losses = consec_losses_today
        prev_reason = last_exit_reason
        prev_same_side = 1 if (last_exit_side == side) else (-1 if last_exit_side == -side else 0)
        prev_daily_pnl = daily_pnl

        daily_pnl += pnl_usd
        balance += pnl_usd
        if pnl_usd < 0:
            losses_today += 1
            consec_losses_today += 1
        else:
            consec_losses_today = 0

        if balance > peak_balance:
            peak_balance = balance
        dd_usd = peak_balance - balance
        dd_pct = (dd_usd / peak_balance) * 100.0 if peak_balance > 0 else 0.0
        if dd_usd > max_dd_usd:
            max_dd_usd = dd_usd
        if dd_pct > max_dd_pct:
            max_dd_pct = dd_pct
        day_dd_pct = max(0.0, (day_start_bal - balance) / max(day_start_bal, 1.0) * 100.0)
        if day_dd_pct > worst_daily_dd_pct:
            worst_daily_dd_pct = day_dd_pct

        pos_exit_idx = exit_idx
        last_exit_time = int(m1_t[exit_idx]) + 60
        last_exit_reason = exit_reason
        last_exit_side = side
        last_exit_pnl = pnl_usd

        # Month key YYYY-MM
        import datetime as dt
        ym = dt.datetime.fromtimestamp(bar_t, tz=dt.timezone.utc).strftime("%Y-%m")
        monthly_pnl[ym] += pnl_usd
        daily_pnls[day_id] += pnl_usd

        trades.append({
            "si": int(si),
            "entry_time": bar_t,
            "exit_time": last_exit_time,
            "ym": ym,
            "day_id": day_id,
            "trade_num_day": trades_today,
            "side": side,
            "engine": ENGINES[int(sig_eng[si])],
            "in_multi": int(sig_im[si]),
            "in_m5": int(sig_i5[si]),
            "both_agreed": int(sig_im[si] == 1 and sig_i5[si] == 1),
            "hour": int(b["sig_hour"][si]),
            "dow": int(b["sig_dow"][si]),
            "sl_dist": sl_dist,
            "spread": sp_entry,
            "atrr": float(b["sig_atrr"][si]),
            "aligned_h4": int(b["sig_aligned_h4"][si]),
            "dz": float(b["sig_dz"][si]),
            "vwap_dist": float(b["sig_vwap_dist"][si]),
            "dopen_dist": float(b["sig_dopen_dist"][si]),
            "sl_sp": float(b["sig_sl_sp"][si]),
            "r15": float(b["sig_r15"][si]),
            "m10": float(b["sig_m10"][si]),
            "body": float(b["sig_body"][si]),
            "rng": float(b["sig_rng"][si]),
            "prev_reason": prev_reason,
            "prev_losses_today": prev_losses_today,
            "prev_consec_losses": prev_consec_losses,
            "prev_same_side": prev_same_side,
            "prev_daily_pnl": prev_daily_pnl,
            "gap_min": gap_min,
            "lot": cur_lot,
            "exit_reason": exit_reason,
            "pnl": pnl_usd,
            "r_mult": r_mult,
            "mfe": mfe_usd,
            "mae": mae_usd,
            "be_locked": int(be_locked),
        })

    n_tr = len(trades)
    gross_win = sum(t["pnl"] for t in trades if t["pnl"] > 0)
    gross_loss = abs(sum(t["pnl"] for t in trades if t["pnl"] < 0))
    net_pnl = balance - initial_capital
    pf = gross_win / gross_loss if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
    wins = sum(1 for t in trades if t["pnl"] > 0)
    losses = sum(1 for t in trades if t["pnl"] < 0)
    bes = sum(1 for t in trades if t["exit_reason"] == "BE")
    wr = (wins / n_tr * 100.0) if n_tr else 0.0
    loss_rate = (losses / n_tr * 100.0) if n_tr else 0.0

    # Streaks
    max_loss_streak = 0
    cur_ls = 0
    for t in trades:
        if t["pnl"] < 0:
            cur_ls += 1
            max_loss_streak = max(max_loss_streak, cur_ls)
        else:
            cur_ls = 0

    months = sorted(monthly_pnl.keys())
    pos_months = sum(1 for m in months if monthly_pnl[m] > 0)
    avg_monthly = net_pnl / max(1, len(months))
    worst_month = min((monthly_pnl[m] for m in months), default=0.0)

    return {
        "n_trades": n_tr,
        "trades_per_day": round(n_tr / max(1, len(daily_pnls)), 2),
        "net_pnl": round(net_pnl, 2),
        "avg_monthly_usd": round(avg_monthly, 2),
        "worst_month_usd": round(worst_month, 2),
        "pos_months": f"{pos_months}/{len(months)}",
        "win_rate": round(wr, 2),
        "loss_rate": round(loss_rate, 2),
        "be_count": bes,
        "pf": round(pf, 3),
        "max_dd_usd": round(max_dd_usd, 2),
        "max_dd_pct": round(max_dd_pct, 2),
        "worst_daily_dd_pct": round(worst_daily_dd_pct, 2),
        "max_loss_streak": max_loss_streak,
        "monthly": {m: round(monthly_pnl[m], 2) for m in months},
        "trades": trades,
    }


def summarize_group(trades: list[dict[str, Any]], key_fn) -> list[dict[str, Any]]:
    buckets: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for t in trades:
        buckets[key_fn(t)].append(t)
    rows = []
    for k, items in buckets.items():
        n = len(items)
        net = sum(x["pnl"] for x in items)
        gw = sum(x["pnl"] for x in items if x["pnl"] > 0)
        gl = abs(sum(x["pnl"] for x in items if x["pnl"] < 0))
        pf = gw / gl if gl > 0 else 99.0
        wr = sum(1 for x in items if x["pnl"] > 0) / n * 100.0
        lr = sum(1 for x in items if x["pnl"] < 0) / n * 100.0
        rows.append({
            "bucket": str(k),
            "n": n,
            "net_pnl": round(net, 2),
            "avg_pnl": round(net / n, 2),
            "wr": round(wr, 1),
            "loss_rate": round(lr, 1),
            "pf": round(pf, 3),
        })
    return sorted(rows, key=lambda r: r["bucket"])


def main():
    b = load_and_pack_bundle()

    print("\n================ BASELINES (2026 FULL YEAR | $5,000 | 0.10 LOT) ================")
    r_multi = simulate_trades(b, source_mode="multi", start_ts=JAN_2026, be_mode="r_close", be_trigger=1.3)
    r_m5 = simulate_trades(b, source_mode="m5", start_ts=JAN_2026, be_mode="r_close", be_trigger=1.3)
    r_both_all = simulate_trades(b, source_mode="both", start_ts=JAN_2026, be_mode="r_close", be_trigger=1.3)
    r_both_3t = simulate_trades(b, source_mode="both", start_ts=JAN_2026, be_mode="r_close", be_trigger=1.3, max_trades_day=3)

    for label, r in [
        ("Strategy #1 (Champion Multi-TF)", r_multi),
        ("Strategy #2 (Quad Fusion M5)", r_m5),
        ("Combined Raw (Multi + M5, unlimited/day)", r_both_all),
        ("Combined Raw (Multi + M5, MAX 3 TRADES/DAY)", r_both_3t),
    ]:
        print(
            f"{label:45s} | N={r['n_trades']:4d} ({r['trades_per_day']:.2f}/d) | Net=${r['net_pnl']:8.2f} "
            f"(${r['avg_monthly_usd']:6.1f}/mo) | WR={r['win_rate']:5.1f}% | LR={r['loss_rate']:5.1f}% | "
            f"PF={r['pf']:.3f} | MaxDD={r['max_dd_pct']:5.2f}% | Mo={r['pos_months']} | LStrk={r['max_loss_streak']}"
        )

    print("\n================ $4.00 BREAKEVEN A/B STUDY (COMBINED, MAX 3 TRADES/DAY, 2026) ================")
    be_tests = [
        ("NO_BE (pure SL / 2.2R TP)", "none", 0.0, 0.0),
        ("Baseline BE @ +1.3R close -> +0.05R", "r_close", 1.3, 0.0),
        ("BE @ +1.0R close -> +0.05R", "r_close", 1.0, 0.0),
        ("BE @ +0.8R close -> +0.05R", "r_close", 0.8, 0.0),
        ("USER RULE: +$4.00 close -> Entry (+$0.00)", "usd_close", 4.0, 0.0),
        ("USER RULE: +$4.00 close -> Entry +$0.25", "usd_close", 4.0, 0.25),
        ("USER RULE: +$4.00 intrabar -> Entry (+$0.00)", "usd_intrabar", 4.0, 0.0),
        ("USER RULE: +$4.00 intrabar -> Entry +$0.25", "usd_intrabar", 4.0, 0.25),
        ("BE @ +$3.00 close -> Entry +$0.15", "usd_close", 3.0, 0.15),
        ("BE @ +$5.00 close -> Entry +$0.25", "usd_close", 5.0, 0.25),
        ("BE @ +$6.00 close -> Entry +$0.25", "usd_close", 6.0, 0.25),
        ("BE @ +$7.50 close -> Entry +$0.25", "usd_close", 7.5, 0.25),
        ("BE @ +$9.00 close -> Entry +$0.25", "usd_close", 9.0, 0.25),
    ]
    be_results = []
    for label, bm, bt, bl in be_tests:
        r26 = simulate_trades(b, source_mode="both", start_ts=JAN_2026, be_mode=bm, be_trigger=bt, be_lock_usd=bl, max_trades_day=3)
        r25 = simulate_trades(b, source_mode="both", start_ts=0, end_ts=JAN_2026, be_mode=bm, be_trigger=bt, be_lock_usd=bl, max_trades_day=3)
        be_results.append({"label": label, "be_mode": bm, "be_trigger": bt, "be_lock": bl, "2026": {k: v for k, v in r26.items() if k != "trades"}, "2025H2": {k: v for k, v in r25.items() if k != "trades"}})
        print(
            f"{label:45s} | 2026: Net=${r26['net_pnl']:7.1f} PF={r26['pf']:.3f} WR={r26['win_rate']:4.1f}% LR={r26['loss_rate']:4.1f}% BE={r26['be_count']:3d} DD={r26['max_dd_pct']:5.2f}% "
            f"| 2025H2: Net=${r25['net_pnl']:7.1f} PF={r25['pf']:.3f}"
        )

    # Forensic breakdowns on Combined (unlimited & 3T)
    tr_all = r_both_all["trades"]
    tr_3t = r_both_3t["trades"]

    forensics = {
        "by_trade_num_day": summarize_group(tr_all, lambda t: f"Trade #{min(t['trade_num_day'], 6)}"),
        "by_hour_utc": summarize_group(tr_3t, lambda t: f"{t['hour']:02d}:00"),
        "by_dow": summarize_group(tr_3t, lambda t: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][t["dow"]]),
        "by_engine": summarize_group(tr_3t, lambda t: t["engine"]),
        "by_confluence": summarize_group(tr_3t, lambda t: "BOTH_AGREED" if t["both_agreed"] else ("MULTI_ONLY" if t["in_multi"] else "M5_ONLY")),
        "by_h4_align": summarize_group(tr_3t, lambda t: {1: "H4_ALIGNED", 0: "H4_NEUTRAL", -1: "H4_COUNTER"}[t["aligned_h4"]]),
        "by_prev_reason": summarize_group(tr_3t, lambda t: t["prev_reason"]),
        "by_prev_losses_today": summarize_group(tr_3t, lambda t: f"PrevLossesToday={t['prev_losses_today']}"),
        "by_prev_same_side": summarize_group(tr_3t, lambda t: f"PrevReason={t['prev_reason']}_SameSide={t['prev_same_side']}"),
        "by_sl_bucket": summarize_group(tr_3t, lambda t: (
            "1_SL_2.5-4.5" if t["sl_dist"] < 4.5 else
            "2_SL_4.5-6.5" if t["sl_dist"] < 6.5 else
            "3_SL_6.5-8.5" if t["sl_dist"] < 8.5 else
            "4_SL_8.5-10.5"
        )),
        "by_vwap_dist": summarize_group(tr_3t, lambda t: (
            "1_VWAP_<0.5ATR" if t["vwap_dist"] < 0.5 else
            "2_VWAP_0.5-1.5" if t["vwap_dist"] < 1.5 else
            "3_VWAP_1.5-3.0" if t["vwap_dist"] < 3.0 else
            "4_VWAP_>3.0ATR"
        )),
        "by_atrr": summarize_group(tr_3t, lambda t: (
            "1_ATRR_1.0-1.2" if t["atrr"] < 1.2 else
            "2_ATRR_1.2-1.6" if t["atrr"] < 1.6 else
            "3_ATRR_1.6-2.2" if t["atrr"] < 2.2 else
            "4_ATRR_>2.2"
        )),
        "by_r15_exhaustion": summarize_group(tr_3t, lambda t: (
            "1_R15_<1.5ATR" if t["r15"] < 1.5 else
            "2_R15_1.5-2.5" if t["r15"] < 2.5 else
            "3_R15_2.5-3.5" if t["r15"] < 3.5 else
            "4_R15_>3.5ATR"
        )),
        "by_gap_min": summarize_group(tr_3t, lambda t: (
            "1_GAP_5-20m" if t["gap_min"] <= 20 else
            "2_GAP_20-60m" if t["gap_min"] <= 60 else
            "3_GAP_60-180m" if t["gap_min"] <= 180 else
            "4_GAP_>180m_or_1st"
        )),
        "by_side": summarize_group(tr_3t, lambda t: "LONG" if t["side"] == 1 else "SHORT"),
        "by_drift_regime": summarize_group(tr_3t, lambda t: (
            "1_BEAR_DRIFT" if t["dz"] < -0.08 else
            "3_BULL_DRIFT" if t["dz"] > 0.08 else
            "2_NEUTRAL_DRIFT"
        )),
        "mfe_of_losers": {
            "total_sl_losses": sum(1 for t in tr_3t if t["exit_reason"] == "SL"),
            "losers_that_reached_4usd": sum(1 for t in tr_3t if t["exit_reason"] == "SL" and t["mfe"] >= 4.0),
            "winners_that_dipped_back_after_4usd": sum(1 for t in tr_3t if t["exit_reason"] == "TP" and t["mfe"] >= 4.0 and t["mae"] > 0.0),
        }
    }

    for section in [
        "by_trade_num_day", "by_hour_utc", "by_dow", "by_engine",
        "by_confluence", "by_h4_align", "by_prev_reason", "by_prev_losses_today",
        "by_sl_bucket", "by_vwap_dist", "by_atrr", "by_r15_exhaustion", "by_gap_min", "by_side", "by_drift_regime"
    ]:
        print(f"\n--- {section.upper()} ---")
        for row in forensics[section]:
            print(f"  {row['bucket']:24s} | N={row['n']:3d} | Net=${row['net_pnl']:8.2f} | Avg=${row['avg_pnl']:6.2f} | WR={row['wr']:5.1f}% | LR={row['loss_rate']:5.1f}% | PF={row['pf']:.3f}")

    print("\n--- MFE OF LOSERS ---")
    print(forensics["mfe_of_losers"])

    out_doc = {
        "baselines": {
            "multi": {k: v for k, v in r_multi.items() if k != "trades"},
            "m5": {k: v for k, v in r_m5.items() if k != "trades"},
            "both_all": {k: v for k, v in r_both_all.items() if k != "trades"},
            "both_3t": {k: v for k, v in r_both_3t.items() if k != "trades"},
        },
        "be_ab_study": be_results,
        "forensics": forensics,
    }
    FORENSIC_OUT.write_text(json.dumps(out_doc, indent=2), encoding="utf-8")
    print(f"\nSaved full forensic report -> {FORENSIC_OUT}")


if __name__ == "__main__":
    main()
