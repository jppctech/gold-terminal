"""Inspect monthly 2026 breakdown & overlap of top candidates across Agents 1-4."""
import json
from pathlib import Path

RES = Path("research/xau-2026-swarm/results")


def load_suites(path: Path) -> dict:
    with open(path) as f:
        d = json.load(f)
    out = {}
    def walk(obj):
        if isinstance(obj, dict):
            if "name" in obj and "2026_base" in obj:
                out[obj["name"]] = obj
            else:
                for v in obj.values():
                    walk(v)
        elif isinstance(obj, list):
            for v in obj:
                walk(v)
    walk(d)
    return out


for fname, picks in [
    ("youtube_results.json", ["S03b_ORB15_M1Retest_2.5R", "S03a_ORB15_Direct_2.5R"]),
    ("session_micro_results.json", ["PORT_A_Core3_S7A_S4E_S8C", "PORT_B_Core3_2Lock_S7A_S4F_S8C", "PORT_D_HighFreq4_2.0pd", "S4F_SessVWAP_H4_AsiaNY_2Lock"]),
    ("cross_asset_results.json", ["S5c_FV15m_GSR_Corr_2.2R", "S5d_FV15m_GSR_Corr_2.5R", "S1b_XAG_Fast5mLead_2.2R", "S7c_PORT_FV15GSR+S1XAG5m"]),
    ("adaptive_results.json", ["C6b_Online20D_SelfAdaptive_Quad", "C5c_QuadEngine_Orthogonal_RR22_BE13", "C6a_Online20D_SelfAdaptive_Tri", "C3a_HiFreq_TrendReclaim_RR25_BE14", "C2_DualMode_Trend_Range_Switcher"]),
]:
    suites = load_suites(RES / fname)
    print(f"\n=== {fname} ===")
    for k in picks:
        s = suites.get(k)
        if not s:
            print("  MISSING:", k)
            continue
        b = s["2026_base"]
        st = s["2026_stress"]
        y25 = s["2025_base"]
        m = b.get("monthly", {})
        mstr = " ".join(f"{mo[-2:]}:{v['net_usd']:+.0f}" for mo, v in sorted(m.items()))
        print(
            f"  {k:38s} | T/d={b['trades_per_day']:4.2f} WR={b['win_rate']:4.1f}% PF={b['profit_factor']:4.2f} "
            f"Net=${b['net_usd']:+7.0f} DD={b['max_dd_pct']:4.1f}% Sh={b['sharpe_daily']:4.2f} "
            f"StrPF={st['profit_factor']:4.2f} 25PF={y25['profit_factor']:4.2f} "
            f"L={b['long']['pf']:.2f} S={b['short']['pf']:.2f}"
        )
        print(f"      Months ({b['profitable_months']}/{b['total_months']}): {mstr}")
