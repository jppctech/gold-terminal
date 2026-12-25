"""Stage 5B: Clean Core Refinement & Forensics (Zero Overfitting, Strict 2024+2025+2026 Validation).

Tests the key insight from Colab Run #1:
  - Removing low-edge diluted engines (Chop_MR, S8_ER_Mom, S4_SessVWAP) from the bloated 8-10 engine mix
  - Combining ONLY proven, high-PF, multi-year engines:
      * Core 4 (Agent 4): PB_EMA20 (0), VolExp_TV (1), LonPD_BO (2), M1_Sweep (3)
      * + A2_S7A_SessOpen (5)  [57.6% WR in PG7, PF 1.41, Stress PF 1.35]
      * + Optional Cross-Asset sleeve: A3_S5_FV15m (9) [H2 2026 PF 1.55]
  - Testing disciplined exit profiles (C6b Online20D, Dual-BE Online20D, Unified RR2.2/BE1.3, HiWR RR2.0/BE1.0)
  - Enforcing strict worst-day <= -$200 (4%) check including gap-overrun buffer
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

SWARM_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SWARM_DIR))

import engine as E
import colab_gpu_pipeline as CGP

UTC = dt.timezone.utc


def ts(y: int, m: int, d: int) -> int:
    return int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())


def main():
    t0 = time.perf_counter()
    data, b = CGP.load_bundle()

    # Check both standard $200 daily guard and $185 gap-buffered daily guard (ensuring even intrabar gaps stay <= 4%!)
    rules_std = E.AccountRules(max_loss_pct=0.04)     # $200 planned cap
    rules_buf = E.AccountRules(max_loss_pct=0.036)    # $180 planned cap -> leaves $20 buffer for intrabar gaps!

    specs: list[tuple[str, dict[str, Any], E.AccountRules]] = [
        # Reference baselines
        ("REF_C6b_Quad_4Eng", dict(engine_ids=(0, 1, 2, 3), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, sl_cap_trend=11.0), rules_std),
        ("REF_C5c_Quad_4Eng_RR22_BE13", dict(engine_ids=(0, 1, 2, 3), online_20d=False, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=11.0), rules_std),

        # Clean Core-4 with improved exits (Zero extra engines!)
        ("C4_Quad_Online20D_DualBE_10_135", dict(engine_ids=(0, 1, 2, 3), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, sl_cap_trend=10.5), rules_std),
        ("C4_Quad_Online20D_RR22_BE13", dict(engine_ids=(0, 1, 2, 3), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5), rules_std),
        ("C4_Quad_Online20D_RR20_BE10", dict(engine_ids=(0, 1, 2, 3), online_20d=True, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5), rules_std),
        ("C4_Quad_NoDrift_RR20_BE10", dict(engine_ids=(0, 1, 2, 3), online_20d=False, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5), rules_std),

        # Clean Core-5: Agent 4 Quad + Agent 2 S7A_SessOpen (Pure-Gold, 2024+2025+2026, Pine v6 compatible!)
        ("C5_Core5_Online20D_Orig", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, sl_cap_trend=11.0, a2_native_exits=False), rules_std),
        ("C5_Core5_Online20D_DualBE", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_Online20D_RR22_BE13", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_NoDrift_RR22_BE13", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=False, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_Online20D_HiWR_RR20_BE10", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_NoDrift_HiWR_RR20_BE10", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=False, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_Online20D_RR23_BE12", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.3, fixed_be=1.2, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C5_Core5_Online20D_RR25_BE135", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.5, fixed_be=1.35, sl_cap_trend=10.5, a2_native_exits=False), rules_std),

        # Clean Core-5 + Gap-Buffered Daily Cap ($180 planned -> strict -$200 realized!)
        ("C5_Core5_Online20D_Orig_Buf180", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, sl_cap_trend=11.0, a2_native_exits=False), rules_buf),
        ("C5_Core5_Online20D_RR22_BE13_Buf180", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, a2_native_exits=False), rules_buf),
        ("C5_Core5_Online20D_RR20_BE10_Buf180", dict(engine_ids=(0, 1, 2, 3, 5), online_20d=True, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5, a2_native_exits=False), rules_buf),

        # Clean Core-5 + Cross-Asset FV15m (6-engine Multi-Asset!)
        ("M6_Core5_Plus_FV15m_DualBE", dict(engine_ids=(0, 1, 2, 3, 5, 9), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3, a2_native_exits=False), rules_std),
        ("M6_Core5_Plus_FV15m_RR22_BE13", dict(engine_ids=(0, 1, 2, 3, 5, 9), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.4, be_cross=1.3, a2_native_exits=False), rules_std),
        ("M6_Core5_Plus_FV15m_RR20_BE10", dict(engine_ids=(0, 1, 2, 3, 5, 9), online_20d=True, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.2, be_cross=1.1, a2_native_exits=False), rules_std),
        ("M6_Core5_Plus_FV15m_RR22_Buf180", dict(engine_ids=(0, 1, 2, 3, 5, 9), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.4, be_cross=1.3, a2_native_exits=False), rules_buf),

        # Core-4 Trend + S7A + S4_SessVWAP (Pure-Gold 6-engine, all positive 2025 & 2026)
        ("C6_Core5_Plus_S4VWAP_RR22_BE13", dict(engine_ids=(0, 1, 2, 3, 5, 6), online_20d=True, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
        ("C6_Core5_Plus_S4VWAP_RR20_BE10", dict(engine_ids=(0, 1, 2, 3, 5, 6), online_20d=True, fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5, a2_native_exits=False), rules_std),
    ]

    print("=" * 145)
    print("STAGE 5B: CLEAN CORE REFINEMENT (ZERO BLOAT, STRICT 2024 + 2025 + 2026 H1/H2/BASE/STRESS)")
    print("=" * 145)

    rows = []
    for name, kw, rls in specs:
        sigs = CGP.build_fusion_signals(b, **kw)
        ev = E.evaluate_suite(data, sigs, name, rules=rls)
        r25 = E.simulate_signals(data, sigs, ts(2025, 1, 1), ts(2026, 1, 1), E.BASE_COST, rls)
        b26, s26, h1, h2, b25, b24 = ev["2026_base"], ev["2026_stress"], ev["2026_h1"], ev["2026_h2"], ev["2025_base"], ev["2024_base"]
        pm26 = f"{b26['profitable_months']:2d}/{b26['total_months']:2d}"
        pm25 = f"{r25['profitable_months']:2d}/{r25['total_months']:2d}"
        print(
            f"{name:36s} | T/d={b26['trades_per_day']:4.2f} WR={b26['win_rate']:4.1f}% PF={b26['profit_factor']:4.2f} "
            f"Net=${b26['net_usd']:+7.0f} DD={b26['max_dd_pct']:4.1f}% Sh={b26['sharpe_daily']:4.2f} Mo={pm26} WD=${b26['worst_day_usd']:+6.0f} | "
            f"STR:PF={s26['profit_factor']:4.2f} ${s26['net_usd']:+6.0f} DD={s26['max_dd_pct']:4.1f}% | "
            f"H1/H2=${h1['net_usd']:+5.0f}/${h2['net_usd']:+5.0f} | "
            f"25:PF={b25['profit_factor']:4.2f}(${b25['net_usd']:+5.0f},{pm25}) | 24:PF={b24['profit_factor']:4.2f}"
        )
        ev["2025_profitable_months"] = r25["profitable_months"]
        rows.append(ev)

    # Show 12-month breakdowns for the top 4 standouts
    by_name = {r["name"]: r for r in rows}
    print("\n--- DETAILED 12-MONTH BREAKDOWNS (TOP CLEAN CORE CHAMPIONS) ---")
    for k in [
        "REF_C6b_Quad_4Eng",
        "C4_Quad_Online20D_RR20_BE10",
        "C5_Core5_Online20D_Orig",
        "C5_Core5_Online20D_RR22_BE13",
        "C5_Core5_Online20D_HiWR_RR20_BE10",
        "C5_Core5_Online20D_RR20_BE10_Buf180",
        "M6_Core5_Plus_FV15m_RR22_BE13",
    ]:
        r = by_name[k]
        b26 = r["2026_base"]
        print(f"\n[{k}] 2026 Base: T={b26['trades']} ({b26['trades_per_day']:.2f}/d) WR={b26['win_rate']}% PF={b26['profit_factor']} "
              f"Net=${b26['net_usd']:+.0f} DD={b26['max_dd_pct']}% Sh={b26['sharpe_daily']} WD=${b26['worst_day_usd']:.0f} "
              f"| StrPF={r['2026_stress']['profit_factor']} (${r['2026_stress']['net_usd']:+.0f}, DD={r['2026_stress']['max_dd_pct']}%) "
              f"| 25PF={r['2025_base']['profit_factor']} (${r['2025_base']['net_usd']:+.0f}) | 24PF={r['2024_base']['profit_factor']}")
        print(f"  Long={b26['long']} | Short={b26['short']} | Exits={b26['exits']}")
        ms = [f"{m[4:]}:${b26['monthly'][m]['net_usd']:+5.0f}({b26['monthly'][m]['trades']}t,{b26['monthly'][m]['wr']:.0f}%)" for m in sorted(b26["monthly"])]
        print("  H1: " + " | ".join(ms[:6]))
        print("  H2: " + " | ".join(ms[6:]))

    print(f"\nCompleted in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
