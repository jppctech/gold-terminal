"""Phase 4: Systematic Ablation Study strictly on Train (60%) + Validation (20%).
The final 20% Out-of-Sample Test Set stays COMPLETELY LOCKED here."""
from copy import deepcopy
import json
from pathlib import Path
from features import load_cache
from engine import StrategyConfig, run_backtest

OUT_DIR = Path(__file__).resolve().parent / "outputs"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def fmt_row(label: str, tr_m: dict, va_m: dict) -> str:
    return (
        f"{label:38s} | "
        f"TR: n={tr_m['n']:4d} ({tr_m['trades_per_active_day']:.2f}/ad) WR={tr_m['wr']:4.1f}% PF={tr_m['pf']:5.2f} ShD={tr_m['sharpe_daily']:+5.2f} DD={tr_m['dd_pct']:4.1f}% Net={tr_m['net_pct']:+6.1f}% [L:{tr_m['long_pf']:.2f}/S:{tr_m['short_pf']:.2f}] | "
        f"VA: n={va_m['n']:4d} ({va_m['trades_per_active_day']:.2f}/ad) WR={va_m['wr']:4.1f}% PF={va_m['pf']:5.2f} ShD={va_m['sharpe_daily']:+5.2f} DD={va_m['dd_pct']:4.1f}% Net={va_m['net_pct']:+6.1f}% [L:{va_m['long_pf']:.2f}/S:{va_m['short_pf']:.2f}]"
    )


def eval_cfg(md, cfg: StrategyConfig, label: str, rows: list):
    _, tr_m = run_backtest(md, cfg, 0, md.train_end)
    _, va_m = run_backtest(md, cfg, md.train_end, md.val_end)
    print(fmt_row(label, tr_m, va_m), flush=True)
    rows.append({"label": label, "train": tr_m, "val": va_m})
    return tr_m, va_m


def main():
    md = load_cache("utc_eu")
    print(f"Loaded {md.total_bars:,} M1 bars | Train: [0, {md.train_end:,}) | Val: [{md.train_end:,}, {md.val_end:,}) | Test: LOCKED [{md.val_end:,}, {md.total_bars:,})")
    rows = []

    base = StrategyConfig(
        name="baseline",
        use_session_filter=False,
        m15_mode="ema_stack",
        m15_use_ema150=True,
        m15_require_di=False,
        m15_min_adx=0.0,
        m15_max_chop=100.0,
        m15_min_ker=0.0,
        m15_require_vwap=False,
        use_setup_a=False,
        use_setup_b=True,
        use_wick_trap_filter=False,
        use_runway_guard=False,
        use_spike_guard=True,
        entry_mode="m5_close",
        use_profit_lock=False,
        rr_target=3.0,
        max_trades_per_day=4,
        max_losses_per_day=2,
        cooldown_m1_bars=20,
    )

    print("\n=== STAGE 1: BASELINE & EMPIRICAL SESSION POWER WINDOWS ===")
    eval_cfg(md, base, "0. Baseline (24h, SetupB, Pure 3R)", rows)

    sessions = {
        "1a. W_PROMPT (07-08, 12-16 UTC)": (7, 8, 12, 13, 14, 15, 16),
        "1b. W_NY_PRIME (13-17 UTC)": (13, 14, 15, 16, 17),
        "1c. W_LON_NY (07-08, 13-17 UTC)": (7, 8, 13, 14, 15, 16, 17),
        "1d. W_SGE_NY (01-03, 13-17 UTC)": (1, 2, 3, 13, 14, 15, 16, 17),
        "1e. W_SGE_LON_NY (01-03,06-08,13-17)": (1, 2, 3, 6, 7, 8, 13, 14, 15, 16, 17),
        "1f. W_NO_LUNCH (01-03,06-08,12-17)": (1, 2, 3, 6, 7, 8, 12, 13, 14, 15, 16, 17),
        "1g. W_ALL_ACTIVE (01-03,07-08,13-16)": (1, 2, 3, 7, 8, 13, 14, 15, 16),
        "1h. W_CORE_12 (01-03,07-09,12-17)": (1, 2, 3, 7, 8, 9, 12, 13, 14, 15, 16, 17),
    }
    for lbl, hrs in sessions.items():
        c = deepcopy(base)
        c.use_session_filter = True
        c.allowed_hours = hrs
        eval_cfg(md, c, lbl, rows)

    print("\n=== STAGE 2: M15 TREND, +DI/-DI, ADX, CHOP, KER & VWAP (on W_SGE_LON_NY & W_LON_NY) ===")
    for s_tag, s_hrs in [("SLN", (1, 2, 3, 6, 7, 8, 13, 14, 15, 16, 17)), ("LN", (7, 8, 13, 14, 15, 16, 17))]:
        sb = deepcopy(base)
        sb.use_session_filter = True
        sb.allowed_hours = s_hrs
        print(f"--- Session: {s_tag} {s_hrs} ---")
        configs = [
            (f"2.{s_tag} +DI/-DI", dict(m15_require_di=True)),
            (f"2.{s_tag} +DI + ADX>=18", dict(m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +DI + ADX>=20", dict(m15_require_di=True, m15_min_adx=20.0)),
            (f"2.{s_tag} +DI + ADX>=22", dict(m15_require_di=True, m15_min_adx=22.0)),
            (f"2.{s_tag} +EMA21_50 + DI + ADX>=20", dict(m15_mode="ema21_50", m15_require_di=True, m15_min_adx=20.0)),
            (f"2.{s_tag} +EMA200 + DI + ADX>=20", dict(m15_require_ema200=True, m15_require_di=True, m15_min_adx=20.0)),
            (f"2.{s_tag} +EMA50slope + DI + ADX>=20", dict(m15_require_ema50_slope=True, m15_require_di=True, m15_min_adx=20.0)),
            (f"2.{s_tag} +VWAP + DI + ADX>=20", dict(m15_require_vwap=True, m15_require_di=True, m15_min_adx=20.0)),
            (f"2.{s_tag} +CHOP<=58 + DI + ADX>=18", dict(m15_max_chop=58.0, m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +CHOP<=55 + DI + ADX>=18", dict(m15_max_chop=55.0, m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +KER10>=0.20 + DI + ADX>=18", dict(m15_min_ker=0.20, m15_ker_len=10, m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +KER10>=0.25 + DI + ADX>=18", dict(m15_min_ker=0.25, m15_ker_len=10, m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +CHOP<=58+KER>=.20+VWAP+DI", dict(m15_max_chop=58.0, m15_min_ker=0.20, m15_require_vwap=True, m15_require_di=True, m15_min_adx=18.0)),
            (f"2.{s_tag} +CHOP<=60+KER>=.18+VWAP+DI+ADX20", dict(m15_max_chop=60.0, m15_min_ker=0.18, m15_require_vwap=True, m15_require_di=True, m15_min_adx=20.0)),
        ]
        for lbl, kw in configs:
            c = deepcopy(sb)
            for k, v in kw.items():
                setattr(c, k, v)
            eval_cfg(md, c, lbl, rows)

    print("\n=== STAGE 3: SETUP A (SWEEPS) vs SETUP B (PULLBACK) vs A+B + GUARDS (on W_SGE_LON_NY + DI+ADX20) ===")
    s3 = deepcopy(base)
    s3.use_session_filter = True
    s3.allowed_hours = (1, 2, 3, 6, 7, 8, 13, 14, 15, 16, 17)
    s3.m15_require_di = True
    s3.m15_min_adx = 20.0
    setup_tests = [
        ("3a. SetupB only (baseline)", dict(use_setup_a=False, use_setup_b=True)),
        ("3b. SetupB + contraction", dict(use_setup_a=False, use_setup_b=True, setup_b_require_contraction=True)),
        ("3c. SetupB + wickTrap(0.9)", dict(use_setup_a=False, use_setup_b=True, use_wick_trap_filter=True, max_opp_wick_body=0.90)),
        ("3d. SetupB + runway(0.6)", dict(use_setup_a=False, use_setup_b=True, use_runway_guard=True, runway_atr_mult=0.60)),
        ("3e. SetupB + noPriorBrk", dict(use_setup_a=False, use_setup_b=True, setup_b_break_prior=False)),
        ("3f. SetupA sw6 only (with bias)", dict(use_setup_a=True, use_setup_b=False, setup_a_levels="sw6")),
        ("3g. SetupA sw12 only (with bias)", dict(use_setup_a=True, use_setup_b=False, setup_a_levels="sw12")),
        ("3h. SetupA ash_pdl (with bias)", dict(use_setup_a=True, use_setup_b=False, setup_a_levels="ash_pdl")),
        ("3i. SetupA ash_pdl (no bias Judas)", dict(use_setup_a=True, use_setup_b=False, setup_a_levels="ash_pdl", setup_a_allow_no_bias=True)),
        ("3j. Setup A(sw6)+B", dict(use_setup_a=True, use_setup_b=True, setup_a_levels="sw6")),
        ("3k. Setup A(all)+B", dict(use_setup_a=True, use_setup_b=True, setup_a_levels="all")),
        ("3l. Setup A(sw6)+B + wick + runway", dict(use_setup_a=True, use_setup_b=True, setup_a_levels="sw6", use_wick_trap_filter=True, use_runway_guard=True)),
        ("3m. Setup A(all)+B + wick + runway", dict(use_setup_a=True, use_setup_b=True, setup_a_levels="all", use_wick_trap_filter=True, use_runway_guard=True)),
        ("3n. SetupB + M5_VWAP", dict(use_setup_a=False, use_setup_b=True, setup_b_require_vwap_m5=True)),
    ]
    for lbl, kw in setup_tests:
        c = deepcopy(s3)
        for k, v in kw.items():
            setattr(c, k, v)
        eval_cfg(md, c, lbl, rows)

    print("\n=== STAGE 4: M1 PRECISION SNIPER ENTRY MODES ===")
    entry_tests = [
        ("4a. Direct M5 close (next M1 open)", dict(entry_mode="m5_close")),
        ("4b. Retrace 20% + M1 bull reclaim", dict(entry_mode="retrace", retrace_pct=0.20, max_wait_m1=8)),
        ("4c. Retrace 30% + M1 bull reclaim", dict(entry_mode="retrace", retrace_pct=0.30, max_wait_m1=8)),
        ("4d. Retrace 40% + M1 bull reclaim", dict(entry_mode="retrace", retrace_pct=0.40, max_wait_m1=8)),
        ("4e. Retrace 50% + M1 bull reclaim", dict(entry_mode="retrace", retrace_pct=0.50, max_wait_m1=10)),
        ("4f. Retrace 25% any M1 strong close", dict(entry_mode="m1_reclaim_any", retrace_pct=0.25, max_wait_m1=8)),
        ("4g. M1 EMA9 touch + reclaim", dict(entry_mode="m1_ema9", max_wait_m1=8)),
        ("4h. M1 4-bar Micro-Sweep / BOS", dict(entry_mode="m1_bos", m1_bos_len=4, max_wait_m1=10)),
        ("4i. M1 3-bar Micro-Sweep / BOS", dict(entry_mode="m1_bos", m1_bos_len=3, max_wait_m1=8)),
    ]
    for lbl, kw in entry_tests:
        c = deepcopy(s3)
        c.use_setup_a = True; c.setup_a_levels = "sw6"
        for k, v in kw.items():
            setattr(c, k, v)
        eval_cfg(md, c, lbl, rows)

    print("\n=== STAGE 5: EXIT ARCHITECTURE (PURE 3R vs 2-STAGE BAR-CLOSE PROFIT LOCK) ===")
    exit_tests = [
        ("5a. Pure 1:3.0R", dict(use_profit_lock=False, rr_target=3.0)),
        ("5b. Lock (+1.5R->+0.10, +2.25R->+1.25)", dict(use_profit_lock=True, lock1_trigger_r=1.50, lock1_sl_r=0.10, lock2_trigger_r=2.25, lock2_sl_r=1.25, rr_target=3.0)),
        ("5c. Lock (+1.6R->+0.10, +2.30R->+1.25)", dict(use_profit_lock=True, lock1_trigger_r=1.60, lock1_sl_r=0.10, lock2_trigger_r=2.30, lock2_sl_r=1.25, rr_target=3.0)),
        ("5d. Lock (+1.7R->+0.10, +2.40R->+1.25)", dict(use_profit_lock=True, lock1_trigger_r=1.70, lock1_sl_r=0.10, lock2_trigger_r=2.40, lock2_sl_r=1.25, rr_target=3.0)),
        ("5e. Lock (+1.6R->+0.10, +2.30R->+1.25) 3.5R", dict(use_profit_lock=True, lock1_trigger_r=1.60, lock1_sl_r=0.10, lock2_trigger_r=2.30, lock2_sl_r=1.25, rr_target=3.5)),
        ("5f. Pure 1:3.5R", dict(use_profit_lock=False, rr_target=3.5)),
    ]
    for lbl, kw in exit_tests:
        c = deepcopy(s3)
        c.use_setup_a = True; c.setup_a_levels = "sw6"
        for k, v in kw.items():
            setattr(c, k, v)
        eval_cfg(md, c, lbl, rows)

    with open(OUT_DIR / "phase4_ablation_round1.json", "w") as f:
        json.dump(rows, f, indent=2)
    print(f"\nSaved {OUT_DIR / 'phase4_ablation_round1.json'}")


if __name__ == "__main__":
    main()
