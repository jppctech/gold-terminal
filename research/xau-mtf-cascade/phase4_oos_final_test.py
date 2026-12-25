"""Phase 4 SINGLE UNTOUCHED OUT-OF-SAMPLE TEST (2026-07-14 -> 2026-12-18).
Locked Winner selected STRICTLY on Train+Validation BEFORE opening Test:
  F6: VWAP_PB(LN 07-08,13-17) + BO12(NY 13-17) | M15+M30+DI+ADX<26 | M1 Retrace 20% + PrevBar Reclaim | 2-Stage Lock (+1.6R->+0.10R, +2.3R->+1.25R, TP 3.0R).
"""
from copy import deepcopy
from datetime import datetime, timezone
import json
from pathlib import Path
import numpy as np
from features import load_cache
from phase4_unified_ablation import UnifiedCfg, build_m30_arrays, run_unified

OUT_DIR = Path(__file__).resolve().parent / "outputs"


def full_breakdown(label: str, trades: list, metrics: dict, md, start_idx: int, end_idx: int):
    # Count weekdays inside slice for honest calendar-day frequency
    d_set = set()
    for i in range(max(start_idx, 300), min(end_idx, md.n), 30):
        if int(md.dow_pine[i]) in (2, 3, 4, 5, 6):
            d_set.add(int(md.day_key[i]))
    n_wk = max(1, len(d_set))
    t_wk = len(trades) / n_wk
    print(f"\n=== {label} ===")
    print(f"  Trades: {metrics['n']} | Active Trade Days: {metrics['act_d']} ({metrics['ad']:.2f}/active day) | Total Weekdays: {n_wk} ({t_wk:.2f}/weekday)")
    print(f"  Net Profit: {metrics['net']:+.2f}% (${metrics['net']*100:+,.2f} on $10,000) | PF: {metrics['pf']:.3f} | Payoff: {metrics['pay']:.2f} | WR: {metrics['wr']:.2f}%")
    print(f"  Avg R: {metrics['avg_r']:+.4f}R | Sharpe(daily): {metrics['sharpe_daily'] if 'sharpe_daily' in metrics else metrics['sh']:+.2f} | Sharpe(trade): {metrics['sh_t']:+.2f}")
    print(f"  Max DD (1% risk): {metrics['dd']:.2f}% | Max Consec Losses: {metrics['max_cl']}")
    # Long & Short detailed
    for sd, sname in [(1, "LONG "), (-1, "SHORT")]:
        sub = [t for t in trades if t["side"] == sd]
        if sub:
            pa = np.array([t["pnl"] for t in sub]); ra = np.array([t["r_mult"] for t in sub])
            gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
            print(f"  {sname}: n={len(sub):3d} WR={(pa>0).mean()*100:5.1f}% PF={gp/max(gl,1e-9):4.2f} Net=${pa.sum():+8.2f} AvgR={ra.mean():+.3f}R")
    # Setup breakdown
    for st in ("VWAP", "BO12"):
        sub = [t for t in trades if t["setup"] == st]
        if sub:
            pa = np.array([t["pnl"] for t in sub]); ra = np.array([t["r_mult"] for t in sub])
            gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
            print(f"  Setup {st:4s}: n={len(sub):3d} WR={(pa>0).mean()*100:5.1f}% PF={gp/max(gl,1e-9):4.2f} Net=${pa.sum():+8.2f} AvgR={ra.mean():+.3f}R")
    # Reason breakdown
    reasons = {}
    for t in trades:
        reasons[t["reason"]] = reasons.get(t["reason"], 0) + 1
    print(f"  Exit Reasons: {reasons}")
    # Commissions & SL cost ratio
    tot_comm = sum(t["comm"] for t in trades)
    sls = np.array([t["sl_dist"] for t in trades]) if trades else np.zeros(1)
    holds = np.array([t["hold_min"] for t in trades]) if trades else np.zeros(1)
    print(f"  Total Comm: ${tot_comm:.2f} | Median SL: ${np.median(sls):.2f} (p10=${np.percentile(sls,10):.2f}, p90=${np.percentile(sls,90):.2f}) | Median Hold: {np.median(holds):.0f}m")


def main():
    md = load_cache("utc_eu")
    m30 = build_m30_arrays(md)

    # LOCKED WINNER (selected BEFORE inspecting Test!)
    winner = UnifiedCfg(
        label="F6_LOCKED_WINNER",
        allowed_hours=(7, 8, 13, 14, 15, 16, 17),
        bo_allowed_hours=(13, 14, 15, 16, 17),
        use_vwap_pb=True,
        use_bo12=True,
        use_m15_ema=True,
        use_m30_ema=True,
        use_m15_di=True,
        adx_max=26.0,
        vwap_pb_tol=0.35,
        vwap_sl_mult=1.6,
        bo_sl_mult=1.8,
        bo_min_close_pos=0.60,
        vwap_m1_mode="retrace",
        bo_m1_mode="retrace",
        retrace_pct=0.20,
        m1_wait=8,
        m1_require_prev_brk=True,
        rr_target=3.0,
        use_lock=True,
        lock1_t=1.60,
        lock1_s=0.10,
        lock2_t=2.30,
        lock2_s=1.25,
        max_hold_m1=480,
        eod_utc_min=19 * 60 + 45,
        fri_cutoff_min=15 * 60,
        max_tr_day=4,
        max_ls_day=2,
        cooldown_m1=20,
        risk_pct=1.0,
        slip_per_side=0.05,
        comm_per_side=0.035,
    )

    tr_t, tr_m = run_unified(md, m30, winner, 0, md.train_end)
    va_t, va_m = run_unified(md, m30, winner, md.train_end, md.val_end)
    te_t, te_m = run_unified(md, m30, winner, md.val_end, md.n)
    al_t, al_m = run_unified(md, m30, winner, 0, md.n)

    print("######################################################################")
    print("# LOCKED WINNER F6 — SINGLE UNTOUCHED 20% OUT-OF-SAMPLE EVALUATION   #")
    print("######################################################################")
    full_breakdown("IN-SAMPLE TRAIN (60%: 2024-10-23 -> 2026-02-04)", tr_t, tr_m, md, 0, md.train_end)
    full_breakdown("VALIDATION      (20%: 2026-02-04 -> 2026-07-14)", va_t, va_m, md, md.train_end, md.val_end)
    full_breakdown("UNTOUCHED TEST  (20%: 2026-07-14 -> 2026-12-18)", te_t, te_m, md, md.val_end, md.n)
    full_breakdown("FULL 26 MONTHS (100%: 2024-10-23 -> 2026-12-18)", al_t, al_m, md, 0, md.n)

    # Monthly PnL across entire 26 months (highlighting split boundaries!)
    print("\n=== FULL 26-MONTH MONTHLY BREAKDOWN (F6, R-multiples & $) ===")
    ym_map = {}
    for t in al_t:
        ym_map.setdefault(str(t["day_key"])[:6], []).append(t)
    for ym in sorted(ym_map):
        ts = ym_map[ym]
        r_sum = sum(t["r_mult"] for t in ts)
        p_sum = sum(t["pnl"] for t in ts)
        wr = np.mean([t["pnl"] > 0 for t in ts]) * 100
        split_tag = "TR" if ym <= "202601" else ("TR/VA" if ym == "202602" else ("VA" if ym <= "202606" else ("VA/TE" if ym == "202607" else "OOS-TEST")))
        print(f"  {ym} [{split_tag:8s}]: n={len(ts):2d} WR={wr:5.1f}% NetR={r_sum:+6.2f}R Net$={p_sum:+9.2f}")

    # Hour-by-hour PnL across ALL trades & OOS separately
    print("\n=== HOUR-BY-HOUR PNL BREAKDOWN (UTC, F6) ===")
    for h in sorted(set(t["entry_hour"] for t in al_t)):
        sub = [t for t in al_t if t["entry_hour"] == h]
        sub_te = [t for t in te_t if t["entry_hour"] == h]
        pa = np.array([t["pnl"] for t in sub]); ra = np.array([t["r_mult"] for t in sub])
        gp = pa[pa > 0].sum(); gl = -pa[pa < 0].sum()
        te_r = float(np.mean([t["r_mult"] for t in sub_te])) if sub_te else 0.0
        print(f"  UTC {h:02d}: ALL n={len(sub):3d} WR={(pa>0).mean()*100:5.1f}% PF={gp/max(gl,1e-9):4.2f} AvgR={ra.mean():+.3f}R Net=${pa.sum():+8.2f} | OOS n={len(sub_te):2d} AvgR={te_r:+.3f}R")

    # Stress Tests on OOS Test & Full 26m!
    print("\n=== EXECUTION COST STRESS TESTS (F6) ===")
    for slbl, kw in [
        ("Base (clean floor ~$0.15, slip $0.05/s, comm $0.035/s)", dict()),
        ("Floor $0.25 spread, slip $0.05/s, comm $0.035/s", dict(spread_floor=0.25)),
        ("Floor $0.35 spread, slip $0.08/s, comm $0.05/s", dict(spread_floor=0.35, slip_per_side=0.08, comm_per_side=0.05)),
        ("2x Spread + 2x Slip ($0.10/s) + $0.05/s comm", dict(spread_mult=2.0, slip_per_side=0.10, comm_per_side=0.05)),
        ("Extreme $0.50 spread + $0.10/s slip + $0.05/s comm", dict(spread_floor=0.50, slip_per_side=0.10, comm_per_side=0.05)),
    ]:
        sc = deepcopy(winner)
        for k, v in kw.items(): setattr(sc, k, v)
        _, sm_te = run_unified(md, m30, sc, md.val_end, md.n)
        _, sm_al = run_unified(md, m30, sc, 0, md.n)
        print(f"  {slbl:54s} | OOS: PF={sm_te['pf']:.2f} Sh={sm_te['sh']:+.2f} DD={sm_te['dd']:.1f}% | ALL: PF={sm_al['pf']:.2f} Sh={sm_al['sh']:+.2f} DD={sm_al['dd']:.1f}%")

    # Risk Scaling Table (0.25%, 0.5%, 1.0%)
    print("\n=== RISK-PER-TRADE SIZING SCENARIO (F6, Base Cost) ===")
    for rp in [0.35, 0.50, 0.75, 1.00]:
        rc = deepcopy(winner); rc.risk_pct = rp
        _, rm_tr = run_unified(md, m30, rc, 0, md.train_end)
        _, rm_va = run_unified(md, m30, rc, md.train_end, md.val_end)
        _, rm_te = run_unified(md, m30, rc, md.val_end, md.n)
        _, rm_al = run_unified(md, m30, rc, 0, md.n)
        print(f"  risk={rp:.2f}%/trade | TR Net={rm_tr['net']:+5.1f}% DD={rm_tr['dd']:4.1f}% | VA Net={rm_va['net']:+5.1f}% DD={rm_va['dd']:4.1f}% | OOS Net={rm_te['net']:+5.1f}% DD={rm_te['dd']:4.1f}% | ALL Net={rm_al['net']:+6.1f}% DD={rm_al['dd']:4.1f}%")

    # Secondary Reference Check (strictly informational — NOT re-tuning!)
    print("\n=== SECONDARY REFERENCE VARIANTS ON OOS (INFORMATIONAL ONLY, NO RE-SELECTION!) ===")
    for rlbl, kw in [
        ("F2 (Pure 3.0R, ret20/ret20, no lock)", dict(use_lock=False)),
        ("F12 (rimm 20/20, Lock)", dict(vwap_m1_mode="retrace_imm", bo_m1_mode="retrace_imm")),
        ("F3 (rimm 20/20, Pure 3.0R)", dict(vwap_m1_mode="retrace_imm", bo_m1_mode="retrace_imm", use_lock=False)),
        ("F1 (VW none / BO ret20, Pure 3.0R)", dict(vwap_m1_mode="none", use_lock=False)),
        ("F7 (VW none / BO ret20, Lock)", dict(vwap_m1_mode="none")),
        ("No M1 sniper (VW none / BO none, Lock)", dict(vwap_m1_mode="none", bo_m1_mode="none")),
    ]:
        rc = deepcopy(winner)
        for k, v in kw.items(): setattr(rc, k, v)
        _, rm_te = run_unified(md, m30, rc, md.val_end, md.n)
        _, rm_al = run_unified(md, m30, rc, 0, md.n)
        print(f"  {rlbl:40s} | OOS: n={rm_te['n']:2d} WR={rm_te['wr']:4.1f}% PF={rm_te['pf']:.2f} Sh={rm_te['sh']:+.2f} DD={rm_te['dd']:4.1f}% [L:{rm_te['lpf']:.2f}/S:{rm_te['spf']:.2f}] | ALL: n={rm_al['n']:3d} WR={rm_al['wr']:4.1f}% PF={rm_al['pf']:.2f} Sh={rm_al['sh']:+.2f} DD={rm_al['dd']:4.1f}% [L:{rm_al['lpf']:.2f}/S:{rm_al['spf']:.2f}]")

    # Save JSON report & trade list
    out_obj = {
        "locked_winner": winner.__dict__,
        "train": tr_m,
        "val": va_m,
        "test": te_m,
        "all": al_m,
        "trades_all": al_t,
    }
    with open(OUT_DIR / "phase4_oos_report.json", "w") as f:
        json.dump(out_obj, f, indent=2)
    print(f"\nSaved {OUT_DIR / 'phase4_oos_report.json'}")


if __name__ == "__main__":
    main()
