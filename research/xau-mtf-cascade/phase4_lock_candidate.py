"""Phase 4 Final Candidate Comparison (STRICTLY Train + Validation; Test STILL LOCKED!)."""
from features import load_cache
from phase4_unified_ablation import UnifiedCfg, build_m30_arrays, run_unified


def main():
    md = load_cache("utc_eu")
    m30 = build_m30_arrays(md)

    def show(lbl, cfg):
        tr_t, tr = run_unified(md, m30, cfg, 0, md.train_end)
        va_t, va = run_unified(md, m30, cfg, md.train_end, md.val_end)
        # Also print average trades per trading day (all active calendar days)
        # Train has ~335 weekdays, Val has ~115 weekdays
        print(
            f"{lbl:44s} | TR:{tr['n']:3d}({tr['ad']:.2f}/ad) WR={tr['wr']:4.1f}% PF={tr['pf']:4.2f} Pay={tr['pay']:.2f} Sh={tr['sh']:+5.2f} DD={tr['dd']:4.1f}% [{tr['lpf']:.2f}/{tr['spf']:.2f}] "
            f"| VA:{va['n']:3d}({va['ad']:.2f}/ad) WR={va['wr']:4.1f}% PF={va['pf']:4.2f} Pay={va['pay']:.2f} Sh={va['sh']:+5.2f} DD={va['dd']:4.1f}% [{va['lpf']:.2f}/{va['spf']:.2f}]",
            flush=True,
        )
        return tr, va

    print("=== FINALISTS (TRAIN 60% vs VAL 20%, Test LOCKED) ===")
    cands = [
        ("F1: VW(LN)+BO12(NY) ADX<26 ret(n/r20) 3R", UnifiedCfg(adx_max=26, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, rr_target=3.0)),
        ("F2: VW(LN)+BO12(NY) ADX<26 ret(r20/r20) 3R", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, rr_target=3.0)),
        ("F3: VW(LN)+BO12(NY) ADX<26 rimm(20/20) 3R", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace_imm", bo_m1_mode="retrace_imm", retrace_pct=0.20, rr_target=3.0)),
        ("F4: VW(LN)+BO12(NY) ADX<28 ret(r20/r20) 3R", UnifiedCfg(adx_max=28, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, rr_target=3.0)),
        ("F5: VW(LN)+BO12(NY) ADX<28 ret(n/r20) 3R", UnifiedCfg(adx_max=28, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, rr_target=3.0)),
        ("F6: VW(LN)+BO12(NY) ADX<26 ret(r20/r20) Lock", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, use_lock=True, lock1_t=1.6, lock1_s=0.10, lock2_t=2.3, lock2_s=1.25)),
        ("F7: VW(LN)+BO12(NY) ADX<26 ret(n/r20) Lock", UnifiedCfg(adx_max=26, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, use_lock=True, lock1_t=1.6, lock1_s=0.10, lock2_t=2.3, lock2_s=1.25)),
        ("F8: VW(LN)+BO12(NY) ADX<26 ret(r20/r20)+Wick", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, use_wick_filter=True)),
        ("F9: VW(LN)+BO12(NY) ADX<26 ret(n/r20)+Wick", UnifiedCfg(adx_max=26, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, use_wick_filter=True)),
        ("F10: VW(LN)+BO12(NY) ADX<26 ret(r20/r20)+CH60", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, max_chop=60)),
        ("F11: VW(LN)+BO12(NY) ADX<28 rimm(20/20) 3R", UnifiedCfg(adx_max=28, vwap_m1_mode="retrace_imm", bo_m1_mode="retrace_imm", retrace_pct=0.20)),
        ("F12: VW(LN)+BO12(NY) ADX<26 rimm(20/20) Lock", UnifiedCfg(adx_max=26, vwap_m1_mode="retrace_imm", bo_m1_mode="retrace_imm", retrace_pct=0.20, use_lock=True, lock1_t=1.6, lock1_s=0.10, lock2_t=2.3, lock2_s=1.25)),
        ("F13: VW(LN)+BO12(NY) ADX<26 ret(n/r20) CH60", UnifiedCfg(adx_max=26, vwap_m1_mode="none", bo_m1_mode="retrace", retrace_pct=0.20, max_chop=60)),
        ("F14: VW(LN)+BO12(LN+NY) ADX<26 ret(r20/r20)", UnifiedCfg(bo_allowed_hours=(7,8,13,14,15,16,17), adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20)),
        ("F15: VW(SLN)+BO12(NY) ADX<26 ret(r20/r20)", UnifiedCfg(allowed_hours=(1,2,3,6,7,8,13,14,15,16,17), adx_max=26, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20)),
        ("F16: VW(LN)+BO12(NY) ADX<30 ret(r20/r20) 3R", UnifiedCfg(adx_max=30, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20)),
        ("F17: VW(LN)+BO12(NY) ADX<28 ret(r20/r20) Lock", UnifiedCfg(adx_max=28, vwap_m1_mode="retrace", bo_m1_mode="retrace", retrace_pct=0.20, use_lock=True, lock1_t=1.6, lock1_s=0.10, lock2_t=2.3, lock2_s=1.25)),
    ]
    for lbl, cfg in cands:
        show(lbl, cfg)


if __name__ == "__main__":
    main()
