"""Builds a standalone, zero-dependency, institutional-grade HTML dashboard (`dashboard.html`)
aggregating all 150+ XAUUSD 2026 swarm strategies, the apples-to-apples M1..H1 Timeframe Matrix,
Champion GPU Monte Carlo & 13-pt Plateau, Real MT5 Tick/Latency Audit, and 2026 Market Regime Anatomy.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

SWARM_DIR = Path(__file__).resolve().parent
RESULTS_DIR = SWARM_DIR / "results"
DATA_DIR = SWARM_DIR / "data"
OUT_HTML = SWARM_DIR / "dashboard.html"


def _infer_tf_and_desc(name: str, track: str) -> tuple[str, str, str]:
    """Return (execution_tf, htf_context, plain_english_rules) for any strategy name."""
    n = name
    # Certified Champions / Colab GPU Fusions / Adaptive
    if "CHAMP_C4" in n or "C4_PureRule" in n:
        return (
            "Multi-TF",
            "M1 + M5 + H1 + H4 + D1",
            "Certified #1 Champion: 4 orthogonal Gold engines (M5 EMA20 Pullback, M5 Volume Expansion, M5 London/PDHL Breakout, M1 20m Sweep) gated by causal 20-day intraday drift (Online-20D), H1 trend, DayOpen+VWAP flow, 1:2.2 RR, and bar-close BE lock at +1.3R.",
        )
    if "SISTER_C4" in n or "RR20_BE10" in n:
        return (
            "Multi-TF",
            "M1 + M5 + H1 + H4 + D1",
            "High-Win-Rate Sister Preset (50.9% WR @ 1:2.0 RR): Same 4 orthogonal Gold engines + Online-20D drift guard as Champion, using 1:2.0 RR and faster bar-close breakeven lock at +1.0R.",
        )
    if "C4_CNN" in n:
        return (
            "Multi-TF",
            "M1 + M5(24-bar Seq) + H1/H4",
            "5-Seed Walk-Forward PyTorch 1D-CNN + Tabular Meta-Labeler trained strictly out-of-sample (12 expanding monthly folds, 48h purge) filtering the Clean Core-4 Champion signals by predicted win probability.",
        )
    if "RUNNER_C5" in n:
        return (
            "Multi-TF",
            "M1 + M5 + H1 + H4 + D1",
            "Core-5 Pure-Gold Portfolio: Adds Session-Open Momentum (A2_S7A) to the 4 Champion engines under Online-20D drift guard, 1:2.2 RR, and BE @ 1.3R. Higher raw return (+$15.4k) with higher DD (18.3%).",
        )
    if "MULTI_M6" in n or "FV15m" in n and ("MA" in n or "Core5" in n):
        return (
            "Multi-TF",
            "M1 + M5 + M15 + Cross-Asset",
            "Multi-Asset Grand Fusion combining Pure-Gold Core engines with Cross-Asset 15m Fair-Value OLS Residual Reversion (Silver/FX/Equities). Strongest H2 2026 (+$6,019) at higher frequency & DD.",
        )
    if n.startswith("ML_"):
        return (
            "Multi-TF",
            "M5 24-Bar Tensor + 50 Features",
            "12-Fold Expanding Walk-Forward ML Meta-Labeler (48h purge) filtering the 12-engine multi-agent superset on Colab Tesla T4 GPU.",
        )
    if n.startswith("PG") or n.startswith("BASE_A4") or n.startswith("C6") or n.startswith("C5"):
        return (
            "Multi-TF",
            "M1 + M5 + H1 + H4 + D1",
            "Multi-engine Pure-Gold orthogonal portfolio combining M5 structural setups + M1 sweeps with H1/H4 trend alignment and optional Online-20D drift guard.",
        )
    if n.startswith("C1") or n.startswith("C2") or n.startswith("C3"):
        return (
            "M5",
            "H1 + H4 + Daily VWAP",
            "Regime-Adaptive M5 Pure-Gold engine using volatility expansion (ATR14/ATR288), H1 trend, DayOpen/VWAP institutional flow, and ATR-scaled stops.",
        )
    if "BASE_A2" in n or n.startswith("PORT_"):
        return (
            "Multi-TF",
            "M5 + M15 + H4",
            "Institutional Microstructure Portfolio combining Session-Open Momentum, Session VWAP Reclaim (Asia/NY), and M15 Kaufman Efficiency Ratio Momentum under H4 trend filter.",
        )

    # Cross-Asset strategies
    if track == "Cross-Asset":
        if "15m" in n or "FV15" in n or "M15" in n or "S7b" in n:
            tf = "M15"
            if "PORT" in n:
                tf = "Multi-TF"
            return (
                tf,
                "M15 Cross-Asset (XAG/FX/SPX/WTI)",
                "Cross-Asset 15-minute OLS Fair-Value / Gold-Silver Ratio residual mean reversion using rolling correlation gate across Silver, USDJPY, EURUSD, US500, and WTI.",
            )
        if "H1" in n:
            return (
                "M5",
                "M5 Cross-Asset + H1 Trend",
                "Cross-Asset M5 Lead-Lag / SMT Divergence filtered by H1 Gold trend using real-time Silver, DXY-proxy FX, and macro breadth.",
            )
        return (
            "M5",
            "M5 Cross-Asset (XAG/EUR/JPY)",
            "Cross-Asset 5-minute intermarket signal (Silver fast lead-lag, SMT divergence, OLS fair-value z-score, or 4-of-5 macro breadth).",
        )

    # Session & Microstructure strategies
    if track == "Session & Micro":
        if "M15" in n or n.startswith("S8A") or n.startswith("S8C") or n.startswith("S8D") or n.startswith("S8E"):
            return ("M15", "M15 + H4 Trend", "Institutional M15 Kaufman Efficiency Ratio / Turtle Soup / Volatility Squeeze strategy aligned with H4 trend.")
        if "H1" in n:
            return ("H1", "H1 + H4", "Hourly Kaufman Efficiency Ratio momentum continuation breakout.")
        if "M1" in n or "S2C" in n or "S7A" in n or "S7B" in n or "S7C" in n or "S7D" in n or "S7E" in n:
            return ("M1", "M1/M5 + Session Open", "Session-open (Tokyo/London/NY) opening momentum, London Fix fade, or M1 climax absorption microstructure signal.")
        return ("M5", "M5 + H4 + Session VWAP", "Institutional M5 microstructure setup (Session VWAP reclaim, Liquidity Cascade, Order-Flow surge, or Turtle Soup 2-bar sweep).")

    # YouTube Claims Audit
    if track == "YouTube Audit":
        if "M1Retest" in n:
            return ("M1", "M15 ORB + M1 Retest", "Viral 15-minute Opening Range Breakout waiting for a 1-minute pullback retest of the ORB boundary (London & NY opens).")
        if "M1" in n:
            return ("M1", "M1 Chart", "Viral YouTube 1-minute Gold scalping claim (ICT Killzone M1 FVG, EMA+VWAP M1, or Bollinger 2.2 + RSI M1).")
        if "M15" in n or "ORB15" in n:
            return ("M15", "M15 Chart", "Viral YouTube 15-minute Gold strategy (15m Opening Range Breakout, M15 Order Block, or M15 SuperTrend).")
        return ("M5", "M5 Chart", "Viral YouTube 5-minute Gold claim (ICT Killzone FVG, Asian Judas Swing, Asian Box Breakout, EMA+VWAP, SuperTrend, BB+RSI, VWAP 1.8SD, or PDHL Fade/Breakout).")

    return ("M5", "M5 + H1", "Quantitative Gold intraday strategy evaluated under $5k / 0.10 lot / 4% cap / >=1:2 RR.")


def _extract_slim_bench(d: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(d, dict) or "trades" not in d:
        return None
    out = {
        "t": int(d.get("trades", 0)),
        "tpd": round(float(d.get("trades_per_day", 0.0)), 2),
        "wr": round(float(d.get("win_rate", 0.0)), 2),
        "pf": round(min(99.0, float(d.get("profit_factor", 0.0))), 3),
        "net": round(float(d.get("net_usd", 0.0)), 2),
        "ret": round(float(d.get("return_pct", 0.0)), 1),
        "dd": round(float(d.get("max_dd_pct", 0.0)), 2),
        "sh": round(float(d.get("sharpe_daily", 0.0)), 2),
        "mo": int(d.get("profitable_months", 0)),
        "mt": int(d.get("total_months", 12)),
        "wd": round(float(d.get("worst_day_usd", 0.0)), 2),
        "mcl": int(d.get("max_consec_losses", 0)),
        "rr": round(float(d.get("realized_rr", 0.0)), 2),
        "prr": round(float(d.get("avg_planned_rr", 0.0)), 2),
        "exp": round(float(d.get("expectancy_usd", 0.0)), 2),
        "d1": round(float(d.get("pct_days_ge_1", 0.0)), 1),
        "d2": round(float(d.get("pct_days_ge_2", 0.0)), 1),
    }
    if "monthly" in d and isinstance(d["monthly"], dict) and d["monthly"]:
        out["monthly"] = {
            k: {
                "t": int(v.get("trades", 0)),
                "wr": round(float(v.get("wr", 0.0)), 1),
                "pf": round(min(99.0, float(v.get("pf", 0.0))), 2),
                "net": round(float(v.get("net_usd", 0.0)), 2),
            }
            for k, v in sorted(d["monthly"].items())
        }
    if "long" in d and isinstance(d["long"], dict) and d["long"]:
        out["long"] = {
            "t": int(d["long"].get("trades", 0)),
            "wr": round(float(d["long"].get("wr", 0.0)), 1),
            "pf": round(min(99.0, float(d["long"].get("pf", 0.0))), 2),
            "net": round(float(d["long"].get("net_usd", 0.0)), 2),
        }
    if "short" in d and isinstance(d["short"], dict) and d["short"]:
        out["short"] = {
            "t": int(d["short"].get("trades", 0)),
            "wr": round(float(d["short"].get("wr", 0.0)), 1),
            "pf": round(min(99.0, float(d["short"].get("pf", 0.0))), 2),
            "net": round(float(d["short"].get("net_usd", 0.0)), 2),
        }
    if "exits" in d and isinstance(d["exits"], dict) and d["exits"]:
        out["exits"] = {k: int(v) for k, v in d["exits"].items()}
    return out


def collect_all_data() -> dict[str, Any]:
    yt = json.loads((RESULTS_DIR / "youtube_results.json").read_text(encoding="utf-8"))
    sm = json.loads((RESULTS_DIR / "session_micro_results.json").read_text(encoding="utf-8"))
    ca = json.loads((RESULTS_DIR / "cross_asset_results.json").read_text(encoding="utf-8"))
    ad = json.loads((RESULTS_DIR / "adaptive_results.json").read_text(encoding="utf-8"))
    cg = json.loads((RESULTS_DIR / "colab_gpu_results.json").read_text(encoding="utf-8"))
    cc = json.loads((RESULTS_DIR / "champion_gpu_cert.json").read_text(encoding="utf-8"))
    rt = json.loads((RESULTS_DIR / "real_tick_verification.json").read_text(encoding="utf-8"))
    tm = json.loads((RESULTS_DIR / "timeframe_matrix.json").read_text(encoding="utf-8"))
    au = json.loads((DATA_DIR / "audit_2026.json").read_text(encoding="utf-8"))

    strategies: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    def add_strat(raw: dict[str, Any], track: str, badge: str = "", force_name: str | None = None):
        name = force_name or str(raw.get("name", "Unnamed"))
        if name in seen_names:
            return
        b26 = _extract_slim_bench(raw.get("2026_base"))
        if not b26 or b26["t"] <= 0:
            return
        seen_names.add(name)
        tf, htf, desc = _infer_tf_and_desc(name, track)
        s26 = _extract_slim_bench(raw.get("2026_stress"))
        h1 = _extract_slim_bench(raw.get("2026_h1"))
        h2 = _extract_slim_bench(raw.get("2026_h2"))
        y25 = _extract_slim_bench(raw.get("2025_base"))
        y24 = _extract_slim_bench(raw.get("2024_base"))

        # Check compliance flags
        meets_freq = b26["tpd"] >= 2.0
        meets_cap = b26["wd"] >= -201.0
        passes_stress = (s26 is not None and s26["pf"] >= 1.15 and s26["net"] > 0)
        all_3yr = (b26["net"] > 0 and (y25 is not None and y25["net"] > 0) and (y24 is not None and y24["net"] > 0))
        passes_all = meets_freq and meets_cap and b26["pf"] >= 1.20 and b26["dd"] <= 20.0 and passes_stress

        # Composite institutional rank score
        score = (
            b26["net"] / 100.0
            + 60.0 * (b26["pf"] - 1.0)
            + 12.0 * b26["sh"]
            + 3.0 * b26["mo"]
            - 2.2 * b26["dd"]
            + (25.0 if meets_freq else -25.0)
            + (15.0 if meets_cap else -40.0)
            + (30.0 * (s26["pf"] - 1.0) if s26 else 0.0)
            + (25.0 * (y25["pf"] - 1.0) if y25 else 0.0)
            + (15.0 * (y24["pf"] - 1.0) if y24 else 0.0)
        )

        rec: dict[str, Any] = {
            "id": re.sub(r"[^a-zA-Z0-9_]", "_", name),
            "name": name,
            "track": track,
            "badge": badge,
            "tf": tf,
            "htf": htf,
            "desc": desc,
            "b26": b26,
            "s26": s26,
            "h1": h1,
            "h2": h2,
            "y25": y25,
            "y24": y24,
            "flags": {
                "freq": meets_freq,
                "cap": meets_cap,
                "stress": passes_stress,
                "yr3": all_3yr,
                "elite": passes_all,
            },
            "score": round(score, 2),
        }
        if "mc_100k_2026_base" in raw:
            rec["mc"] = {
                "base": raw["mc_100k_2026_base"],
                "stress": raw.get("mc_100k_2026_stress"),
                "yr2": raw.get("mc_100k_2yr_2025_2026"),
            }
        if "2026_by_engine" in raw:
            rec["by_engine"] = raw["2026_by_engine"]
        strategies.append(rec)

    # 1. Certified Finalists (top priority so they keep full MC + engine attribution)
    badges = {
        "CHAMP_C4_Quad_Online20D_RR22_BE13": "CHAMPION #1",
        "SISTER_C4_Quad_Online20D_RR20_BE10": "HI-WR SISTER",
        "RUNNER_C5_Core5_Online20D_RR22_BE13": "MAX-RETURN",
        "MULTI_M6_Core5_FV15m_RR22_BE13": "MULTI-ASSET",
    }
    for k, v in cc["finalists"].items():
        add_strat(v, "Certified Finalists", badge=badges.get(k, "FINALIST"), force_name=k)

    # 2. Clean C4 Walk-Forward PyTorch 1D-CNN models
    for row in cc["clean_c4_walkforward_cnn"]["models"]:
        if row["name"] == "C4_PureRule_NoML":
            continue
        b_tag = "ML UPGRADE" if "KeepTop75" in row["name"] else "12/12 MO ML" if "KeepTop65" in row["name"] else "ML FILTER"
        add_strat(row, "Colab GPU / ML", badge=b_tag)

    # 3. Colab Run 1 Fusions & ML Models
    for row in cg["walkforward_ml"]["models"]:
        add_strat(row, "Colab GPU / ML")
    fus_list = list(cg["fusion_results"].values()) if isinstance(cg["fusion_results"], dict) else cg["fusion_results"]
    for row in fus_list:
        if row.get("name", "").startswith("BASE_"):
            continue
        add_strat(row, "Colab GPU / ML")

    # 4. Regime-Adaptive Agent
    ad_list = list(ad["candidates"].values()) if isinstance(ad["candidates"], dict) else ad["candidates"]
    for row in ad_list:
        add_strat(row, "Regime-Adaptive")

    # 5. Cross-Asset Intermarket Agent
    ca_list = list(ca["strategies"].values()) if isinstance(ca["strategies"], dict) else ca["strategies"]
    for row in ca_list:
        add_strat(row, "Cross-Asset")

    # 6. Session & Microstructure Agent
    for row in sm["results"]:
        add_strat(row, "Session & Micro")

    # 7. YouTube Claims Auditor
    for row in yt["leaderboard"]:
        add_strat(row, "YouTube Audit")

    # Sort default order: Certified Champion first, then by net/score cleanly
    strategies.sort(key=lambda x: (1 if x["badge"] == "CHAMPION #1" else 0, x["score"]), reverse=True)
    for idx, s in enumerate(strategies, 1):
        s["rank"] = idx

    # Build Champion Deep-Dive payload
    champ_full = cc["finalists"]["CHAMP_C4_Quad_Online20D_RR22_BE13"]
    hiwr_full = cc["finalists"]["SISTER_C4_Quad_Online20D_RR20_BE10"]
    cnn75 = next(m for m in cc["clean_c4_walkforward_cnn"]["models"] if m["name"] == "C4_CNN_KeepTop75")

    deep_dive = {
        "champion": {
            "name": "C4_Quad_Online20D_RR22_BE13",
            "label": "Champion #1 (Pure-Rule 1:2.2 RR / BE 1.3R)",
            "b26": _extract_slim_bench(champ_full["2026_base"]),
            "s26": _extract_slim_bench(champ_full["2026_stress"]),
            "y25": _extract_slim_bench(champ_full["2025_base"]),
            "y24": _extract_slim_bench(champ_full["2024_base"]),
            "h1": _extract_slim_bench(champ_full["2026_h1"]),
            "h2": _extract_slim_bench(champ_full["2026_h2"]),
            "y25_monthly": champ_full["2025_monthly"],
            "s26_monthly": champ_full["2026_stress_monthly"],
            "rt_ecn_monthly": rt["part_a_full_2026_tick_spreads"]["presets"]["champion_rr22_be13"]["RealTick_MeanSpread_ECN"]["monthly"],
            "by_engine": champ_full["2026_by_engine"],
            "mc_base": champ_full["mc_100k_2026_base"],
            "mc_stress": champ_full["mc_100k_2026_stress"],
            "mc_2yr": champ_full["mc_100k_2yr_2025_2026"],
            "plateau": cc["champion_plateau_13pt"]["rows"],
        },
        "hiwr": {
            "name": "C4_Quad_Online20D_RR20_BE10",
            "label": "High-Win-Rate Sister (50.9% WR @ 1:2.0 RR)",
            "b26": _extract_slim_bench(hiwr_full["2026_base"]),
            "s26": _extract_slim_bench(hiwr_full["2026_stress"]),
            "y25": _extract_slim_bench(hiwr_full["2025_base"]),
            "y24": _extract_slim_bench(hiwr_full["2024_base"]),
            "h1": _extract_slim_bench(hiwr_full["2026_h1"]),
            "h2": _extract_slim_bench(hiwr_full["2026_h2"]),
            "y25_monthly": hiwr_full["2025_monthly"],
            "s26_monthly": hiwr_full["2026_stress_monthly"],
            "rt_ecn_monthly": rt["part_a_full_2026_tick_spreads"]["presets"]["hiwr_rr20_be10"]["RealTick_MeanSpread_ECN"]["monthly"],
            "by_engine": hiwr_full["2026_by_engine"],
            "mc_base": hiwr_full["mc_100k_2026_base"],
            "mc_stress": hiwr_full["mc_100k_2026_stress"],
            "mc_2yr": hiwr_full["mc_100k_2yr_2025_2026"],
        },
        "cnn75": {
            "name": "C4_CNN_KeepTop75",
            "label": "Optional PyTorch 1D-CNN Upgrade (OOS PF 1.45)",
            "b26": _extract_slim_bench(cnn75["2026_base"]),
            "s26": _extract_slim_bench(cnn75["2026_stress"]),
            "h1": _extract_slim_bench(cnn75["2026_h1"]),
            "h2": _extract_slim_bench(cnn75["2026_h2"]),
            "mean_ic": cc["clean_c4_walkforward_cnn"]["mean_oos_ic"],
        },
        "real_ticks": {
            "part_a_stats": rt["part_a_full_2026_tick_spreads"]["spread_stats_usd"],
            "part_a_cov": rt["part_a_full_2026_tick_spreads"]["coverage_pct"],
            "part_a_champ": {
                k: {
                    "t": v["trades"], "tpd": v["trades_per_day"], "wr": v["win_rate"], "pf": v["profit_factor"],
                    "net": v["net_usd"], "dd": v["max_dd_pct"], "sh": v["sharpe_daily"], "mo": v["profitable_months"], "wd": v["worst_day_usd"]
                }
                for k, v in rt["part_a_full_2026_tick_spreads"]["presets"]["champion_rr22_be13"].items()
            },
            "part_a_hiwr": {
                k: {
                    "t": v["trades"], "tpd": v["trades_per_day"], "wr": v["win_rate"], "pf": v["profit_factor"],
                    "net": v["net_usd"], "dd": v["max_dd_pct"], "sh": v["sharpe_daily"], "mo": v["profitable_months"], "wd": v["worst_day_usd"]
                }
                for k, v in rt["part_a_full_2026_tick_spreads"]["presets"]["hiwr_rr20_be10"].items()
            },
            "part_b_total_ticks": rt["part_b_raw_mt5_ticks_latency"]["total_raw_ticks"],
            "part_b_m1_base": rt["part_b_raw_mt5_ticks_latency"]["m1_engine_baseline"],
            "part_b_ecn": rt["part_b_raw_mt5_ticks_latency"]["latency_tiers"]["ECN_0.70rt"],
        },
        "pine_verification": {
            "bars": 377670,
            "trades": 702,
            "wr": 46.72,
            "pf": 1.353,
            "net": 13581.24,
            "dd": 16.31,
            "wd": -200.00,
            "warnings": 0,
        },
    }

    return {
        "generated_utc": tm["generated_utc"],
        "total_strategies": len(strategies),
        "strategies": strategies,
        "timeframe_matrix": tm,
        "deep_dive": deep_dive,
        "market_2026": au["monthly"],
        "hourly_2026": au["hourly"],
    }


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>XAUUSD 2026 Quant Research — Strategy Leaderboard & Timeframe Matrix</title>
<style>
  :root {
    --bg: #0a0d13;
    --bg-elev: #111622;
    --bg-card: #151b29;
    --bg-hover: #1b2335;
    --bg-input: #0e131d;
    --border: rgba(255, 255, 255, 0.08);
    --border-strong: rgba(255, 255, 255, 0.14);
    --text: #edf2fa;
    --text-soft: #9aa7be;
    --text-muted: #68758d;
    --gold: #e6b84c;
    --gold-soft: rgba(230, 184, 76, 0.14);
    --gold-border: rgba(230, 184, 76, 0.35);
    --green: #22c55e;
    --green-soft: rgba(34, 197, 94, 0.13);
    --red: #f43f5e;
    --red-soft: rgba(244, 63, 94, 0.13);
    --blue: #38bdf8;
    --blue-soft: rgba(56, 189, 248, 0.13);
    --purple: #a78bfa;
    --purple-soft: rgba(167, 139, 250, 0.14);
    --amber: #f59e0b;
    --amber-soft: rgba(245, 158, 11, 0.14);
    --shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
    --radius: 12px;
    --radius-sm: 8px;
    --mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace;
    --sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }
  [data-theme="light"] {
    --bg: #f4f6fa;
    --bg-elev: #ffffff;
    --bg-card: #ffffff;
    --bg-hover: #f1f5f9;
    --bg-input: #f8fafc;
    --border: rgba(15, 23, 42, 0.09);
    --border-strong: rgba(15, 23, 42, 0.18);
    --text: #0f172a;
    --text-soft: #475569;
    --text-muted: #64748b;
    --gold: #b48316;
    --gold-soft: rgba(180, 131, 22, 0.11);
    --gold-border: rgba(180, 131, 22, 0.35);
    --green: #15803d;
    --green-soft: rgba(21, 128, 61, 0.10);
    --red: #be123c;
    --red-soft: rgba(190, 18, 60, 0.10);
    --blue: #0284c7;
    --blue-soft: rgba(2, 132, 199, 0.10);
    --purple: #6d28d9;
    --purple-soft: rgba(109, 40, 217, 0.10);
    --amber: #b45309;
    --amber-soft: rgba(180, 83, 9, 0.10);
    --shadow: 0 10px 28px rgba(15, 23, 42, 0.08);
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: var(--bg); color: var(--text); font-family: var(--sans); font-size: 14px; line-height: 1.5; -webkit-font-smoothing: antialiased; overflow-x: clip; }
  .num { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .pos { color: var(--green); }
  .neg { color: var(--red); }
  .gold { color: var(--gold); }
  .muted { color: var(--text-soft); }

  /* Sticky Top Header */
  header.topbar {
    position: sticky; top: 0; z-index: 40;
    background: color-mix(in srgb, var(--bg-elev) 90%, transparent);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1440px; margin: 0 auto; padding: 12px 24px;
    display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-mark {
    width: 34px; height: 34px; border-radius: 9px;
    background: linear-gradient(135deg, #f0c85c 0%, #b8831f 100%);
    color: #0b0e14; font-weight: 800; font-size: 13px; letter-spacing: -0.02em;
    display: grid; place-items: center; box-shadow: 0 4px 14px rgba(230, 184, 76, 0.28);
  }
  .brand-title { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
  .brand-sub { font-size: 11.5px; color: var(--text-soft); font-family: var(--mono); }

  nav.tabs {
    display: flex; flex-wrap: wrap; gap: 4px; background: var(--bg-input); padding: 4px;
    border-radius: 10px; border: 1px solid var(--border); max-width: 100%;
  }
  nav.tabs button {
    border: 0; background: transparent; color: var(--text-soft);
    padding: 7px 13px; border-radius: 7px; font-size: 12.5px; font-weight: 600;
    cursor: pointer; transition: all 0.15s ease; white-space: nowrap;
  }
  nav.tabs button:hover { color: var(--text); }
  nav.tabs button.active {
    background: var(--bg-card); color: var(--gold);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    border: 1px solid var(--gold-border);
  }

  .top-actions { display: flex; align-items: center; gap: 10px; }
  .theme-btn {
    border: 1px solid var(--border-strong); background: var(--bg-card); color: var(--text);
    padding: 6px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; gap: 6px;
  }
  .theme-btn:hover { border-color: var(--gold-border); color: var(--gold); }

  main.container { max-width: 1440px; margin: 0 auto; padding: 22px 24px 64px; }
  .view { display: none; animation: fadeIn 0.18s ease; }
  .view.active { display: block; }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }

  /* Hero Champion Banner */
  .hero {
    background: linear-gradient(135deg, color-mix(in srgb, var(--gold) 10%, var(--bg-card)) 0%, var(--bg-card) 60%);
    border: 1px solid var(--gold-border); border-radius: var(--radius);
    padding: 20px 24px; margin-bottom: 20px;
    display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap;
  }
  .hero-left { max-width: 680px; }
  .eyebrow {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em;
    color: var(--gold); background: var(--gold-soft); border: 1px solid var(--gold-border);
    padding: 3px 9px; border-radius: 999px; margin-bottom: 8px;
  }
  .hero h1 { font-size: 21px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 4px; }
  .hero p { font-size: 13px; color: var(--text-soft); }
  .hero-stats {
    display: grid; grid-template-columns: repeat(5, minmax(108px, 1fr));
    gap: 10px; flex: 1 1 560px; max-width: 660px;
  }
  @media (max-width: 720px) { .hero-stats { grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); flex: 1 1 100%; } }
  .mini-kpi {
    background: var(--bg-elev); border: 1px solid var(--border); border-radius: 10px;
    padding: 10px 12px;
  }
  .mini-kpi .k-lbl { font-size: 11px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .mini-kpi .k-val { font-size: 18px; font-weight: 700; margin-top: 2px; font-family: var(--mono); }
  .mini-kpi .k-sub { font-size: 11px; color: var(--text-soft); font-family: var(--mono); }

  /* Cards & Grids */
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 18px; }
  .grid-6 { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
  @media (max-width: 1200px) { .grid-6 { grid-template-columns: repeat(3, 1fr); } .grid-4 { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 820px) { .grid-3, .grid-2, .grid-6 { grid-template-columns: 1fr; } .grid-4 { grid-template-columns: 1fr 1fr; } }

  .card {
    background: var(--bg-card); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 18px 20px;
  }
  .card-head {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    margin-bottom: 14px; flex-wrap: wrap;
  }
  .card-title { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
  .card-sub { font-size: 12px; color: var(--text-soft); margin-top: 2px; }

  /* Filters & Toolbar */
  .toolbar {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 14px 16px; margin-bottom: 14px; display: flex; flex-direction: column; gap: 11px;
  }
  .toolbar-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .search-box {
    flex: 1; min-width: 240px; max-width: 420px; position: relative;
  }
  .search-box input {
    width: 100%; background: var(--bg-input); color: var(--text);
    border: 1px solid var(--border-strong); border-radius: 8px;
    padding: 8px 12px 8px 34px; font-size: 13px; outline: none;
  }
  .search-box input:focus { border-color: var(--gold); }
  .search-box .ico { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--text-muted); font-size: 13px; pointer-events: none; }

  .pill-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .pill-lbl { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); margin-right: 4px; }
  .pill {
    border: 1px solid var(--border); background: var(--bg-input); color: var(--text-soft);
    padding: 5px 10px; border-radius: 7px; font-size: 12px; font-weight: 600;
    cursor: pointer; transition: all 0.12s ease;
  }
  .pill:hover { border-color: var(--border-strong); color: var(--text); }
  .pill.active { background: var(--gold-soft); color: var(--gold); border-color: var(--gold-border); }
  .pill.toggle-on { background: var(--green-soft); color: var(--green); border-color: rgba(34, 197, 94, 0.35); }

  /* Badges */
  .badge {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px 7px; border-radius: 5px; font-size: 10.5px; font-weight: 700;
    letter-spacing: 0.03em; white-space: nowrap;
  }
  .b-gold { background: var(--gold-soft); color: var(--gold); border: 1px solid var(--gold-border); }
  .b-green { background: var(--green-soft); color: var(--green); }
  .b-red { background: var(--red-soft); color: var(--red); }
  .b-blue { background: var(--blue-soft); color: var(--blue); }
  .b-purple { background: var(--purple-soft); color: var(--purple); }
  .b-amber { background: var(--amber-soft); color: var(--amber); }
  .b-gray { background: rgba(148, 163, 184, 0.14); color: var(--text-soft); }

  /* Table */
  .table-wrap {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    overflow-x: auto;
  }
  table.lb { width: 100%; border-collapse: collapse; min-width: 1080px; }
  table.lb thead th {
    position: sticky; top: 0; background: var(--bg-elev);
    text-align: right; padding: 11px 10px; font-size: 11px; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);
    border-bottom: 1px solid var(--border-strong); cursor: pointer; user-select: none; white-space: nowrap;
  }
  table.lb thead th.left { text-align: left; }
  table.lb thead th:hover { color: var(--text); }
  table.lb thead th.sorted { color: var(--gold); }
  table.lb tbody tr {
    border-bottom: 1px solid var(--border); cursor: pointer; transition: background 0.1s ease;
  }
  table.lb tbody tr:hover { background: var(--bg-hover); }
  table.lb tbody tr.is-champ { background: color-mix(in srgb, var(--gold) 6%, transparent); }
  table.lb tbody tr.is-champ:hover { background: color-mix(in srgb, var(--gold) 11%, transparent); }
  table.lb tbody td { padding: 10px 10px; text-align: right; font-size: 12.5px; white-space: nowrap; }
  table.lb tbody td.left { text-align: left; white-space: normal; }
  .strat-name { font-weight: 600; color: var(--text); display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .strat-sub { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
  .pin-btn {
    border: 1px solid var(--border); background: transparent; color: var(--text-muted);
    border-radius: 5px; padding: 2px 6px; font-size: 11px; cursor: pointer;
  }
  .pin-btn:hover { border-color: var(--gold); color: var(--gold); }
  .pin-btn.pinned { background: var(--gold-soft); border-color: var(--gold-border); color: var(--gold); }

  /* Compare Bar */
  .compare-bar {
    display: none; background: var(--bg-card); border: 1px solid var(--gold-border);
    border-radius: var(--radius); padding: 16px 18px; margin-bottom: 14px;
  }
  .compare-bar.open { display: block; }
  .compare-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
  @media (max-width: 900px) { .compare-grid { grid-template-columns: 1fr; } }
  .cmp-card { background: var(--bg-elev); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }

  /* Timeframe Winner Cards */
  .tf-card {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 15px 16px; cursor: pointer; transition: all 0.14s ease; position: relative;
  }
  .tf-card:hover { border-color: var(--border-strong); transform: translateY(-2px); }
  .tf-card.selected { border-color: var(--gold); background: color-mix(in srgb, var(--gold) 7%, var(--bg-card)); }
  .tf-card .tf-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .tf-card .tf-big { font-size: 18px; font-weight: 800; font-family: var(--mono); }
  .tf-card .tf-win { font-size: 13px; font-weight: 700; color: var(--text); margin-bottom: 4px; }
  .tf-card .tf-metrics { font-size: 12px; font-family: var(--mono); display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
  .tf-card .tf-note { font-size: 11.5px; color: var(--text-soft); line-height: 1.4; }

  /* Heatmap Table */
  table.hm { width: 100%; border-collapse: separate; border-spacing: 6px; min-width: 780px; }
  table.hm th {
    font-size: 11.5px; font-weight: 700; color: var(--text-soft); text-transform: uppercase;
    letter-spacing: 0.04em; padding: 8px 6px; text-align: center;
  }
  table.hm th.row-h { text-align: left; width: 170px; }
  table.hm td.hm-cell {
    border-radius: 9px; padding: 10px 8px; text-align: center; cursor: pointer;
    border: 1px solid transparent; transition: transform 0.1s ease, border-color 0.1s ease;
  }
  table.hm td.hm-cell:hover { transform: scale(1.02); border-color: var(--gold); }
  table.hm td.hm-cell.active-cell { border-color: var(--gold); box-shadow: 0 0 0 1px var(--gold); }
  .hm-main { font-size: 14px; font-weight: 700; font-family: var(--mono); }
  .hm-sub { font-size: 10.5px; opacity: 0.85; font-family: var(--mono); margin-top: 2px; }

  /* Slide-Over Inspector Drawer */
  .drawer-backdrop {
    display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.56);
    z-index: 90; backdrop-filter: blur(3px);
  }
  .drawer-backdrop.open { display: block; }
  .drawer {
    position: fixed; top: 0; right: 0; bottom: 0; width: min(580px, 95vw);
    background: var(--bg-elev); border-left: 1px solid var(--border-strong);
    z-index: 100; transform: translateX(100%); transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    overflow-y: auto; padding: 22px 24px 40px; box-shadow: var(--shadow);
  }
  .drawer.open { transform: translateX(0); }
  .drawer-close {
    border: 1px solid var(--border-strong); background: var(--bg-card); color: var(--text);
    width: 32px; height: 32px; border-radius: 8px; font-size: 16px; cursor: pointer;
  }
  .drawer-close:hover { border-color: var(--gold); color: var(--gold); }

  .sec-lbl {
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--text-muted); margin: 18px 0 8px;
  }
  .mini-tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
  .mini-tbl th, .mini-tbl td { padding: 7px 8px; border-bottom: 1px solid var(--border); text-align: right; }
  .mini-tbl th { color: var(--text-muted); font-size: 10.5px; text-transform: uppercase; }
  .mini-tbl th:first-child, .mini-tbl td:first-child { text-align: left; }

  /* Bars & Charts */
  .bar-track { width: 100%; height: 8px; background: var(--bg-input); border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; }
  .svg-wrap { width: 100%; overflow-x: auto; }

  .callout {
    border-radius: 10px; padding: 13px 16px; font-size: 12.5px; line-height: 1.55;
    border: 1px solid var(--border); background: var(--bg-elev);
  }
  .callout.warn { border-color: rgba(244, 63, 94, 0.32); background: color-mix(in srgb, var(--red) 6%, var(--bg-elev)); }
  .callout.good { border-color: var(--gold-border); background: color-mix(in srgb, var(--gold) 6%, var(--bg-elev)); }

  .footer-note {
    margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--border);
    font-size: 11.5px; color: var(--text-muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;
  }
</style>
</head>
<body>

<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <div class="brand-mark">Au</div>
      <div>
        <div class="brand-title">XAUUSD 2026 Quant Strategy Terminal</div>
        <div class="brand-sub">$5,000 | 0.10 Lot ($10/$1) | &le;4% ($200) Daily Cap | &ge;1:2 RR | Zero Look-Ahead</div>
      </div>
    </div>

    <nav class="tabs" id="mainNav">
      <button class="active" data-tab="leaderboard">Leaderboard <span id="navCount" class="num"></span></button>
      <button data-tab="timeframes">Best by Timeframe</button>
      <button data-tab="champion">Champion Deep-Dive</button>
      <button data-tab="market">Regimes &amp; YouTube</button>
    </nav>

    <div class="top-actions">
      <button class="theme-btn" id="themeToggle" title="Toggle Dark/Light Theme">&#9681; Light Mode</button>
    </div>
  </div>
</header>

<main class="container">

  <!-- ═══════════════════ VIEW 1: FULL LEADERBOARD ═══════════════════ -->
  <section id="view-leaderboard" class="view active">
    <div class="hero">
      <div class="hero-left">
        <div class="eyebrow">&#9733; Undisputed #1 Champion &middot; Multi-TF Pure-Rule &middot; 13.54M Tick Verified</div>
        <h1>C4_Quad_Online20D_RR22_BE13</h1>
        <p>4 orthogonal Gold engines (M5 EMA20 Pullback, M5 Volume Impulse, M5 London/PDHL Breakout, M1 20m Sweep) + causal 20-day online drift guard. Profitable across all 3 years (2024–2026), 11/12 months in 2026, and verified at 0ms–1000ms raw MT5 tick latency.</p>
      </div>
      <div class="hero-stats">
        <div class="mini-kpi">
          <div class="k-lbl">2026 Net</div>
          <div class="k-val pos">+$14,118</div>
          <div class="k-sub">+282.4% / $5k</div>
        </div>
        <div class="mini-kpi">
          <div class="k-lbl">Profit Factor</div>
          <div class="k-val gold">1.363</div>
          <div class="k-sub">Stress: 1.305</div>
        </div>
        <div class="mini-kpi">
          <div class="k-lbl">Win Rate</div>
          <div class="k-val">46.3%</div>
          <div class="k-sub">at 1:2.2 RR</div>
        </div>
        <div class="mini-kpi">
          <div class="k-lbl">Max DD / Day</div>
          <div class="k-val pos">12.25%</div>
          <div class="k-sub">WD -$199.78</div>
        </div>
        <div class="mini-kpi">
          <div class="k-lbl">Trades / Day</div>
          <div class="k-val">2.82</div>
          <div class="k-sub">11/12 Mo+</div>
        </div>
      </div>
    </div>

    <div class="grid-4" id="lbSummaryCards"></div>

    <!-- Side-by-Side Compare Drawer -->
    <div class="compare-bar" id="compareBar">
      <div class="toolbar-row">
        <div>
          <span class="card-title">Side-by-Side Strategy Comparison</span>
          <span class="card-sub" style="margin-left:8px;">Pin up to 3 strategies from the table below</span>
        </div>
        <button class="pill" id="clearCompareBtn">Clear Comparison</button>
      </div>
      <div class="compare-grid" id="compareGrid"></div>
    </div>

    <!-- Interactive Filter Toolbar -->
    <div class="toolbar">
      <div class="toolbar-row">
        <div class="search-box">
          <span class="ico">&#128269;</span>
          <input type="text" id="searchInput" placeholder="Search strategies (e.g. Quad, ORB, ICT, Silver, VWAP, CNN, Sweep)..." />
        </div>
        <div class="pill-group" id="quickFilters">
          <span class="pill-lbl">Quick Filter:</span>
          <button class="pill" data-q="elite">Elite (All Rules)</button>
          <button class="pill" data-q="freq">&ge; 2.0 Trades/d</button>
          <button class="pill" data-q="yr3">3-Year Profitable</button>
          <button class="pill" data-q="wr45">WR &ge; 45%</button>
          <button class="pill" data-q="profit">Profitable Only</button>
        </div>
      </div>
      <div class="toolbar-row">
        <div class="pill-group" id="trackFilters">
          <span class="pill-lbl">Track:</span>
          <button class="pill active" data-track="ALL">All Tracks</button>
          <button class="pill" data-track="Certified Finalists">Certified Finalists</button>
          <button class="pill" data-track="Colab GPU / ML">Colab GPU / ML</button>
          <button class="pill" data-track="Regime-Adaptive">Regime-Adaptive</button>
          <button class="pill" data-track="Cross-Asset">Cross-Asset</button>
          <button class="pill" data-track="Session & Micro">Session &amp; Micro</button>
          <button class="pill" data-track="YouTube Audit">YouTube Audit</button>
        </div>
        <div class="pill-group" id="tfFilters">
          <span class="pill-lbl">Timeframe:</span>
          <button class="pill active" data-tf="ALL">All TFs</button>
          <button class="pill" data-tf="Multi-TF">Multi-TF</button>
          <button class="pill" data-tf="M1">M1</button>
          <button class="pill" data-tf="M5">M5</button>
          <button class="pill" data-tf="M15">M15</button>
          <button class="pill" data-tf="H1">H1</button>
        </div>
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding:0 2px;">
      <span class="card-sub" id="showingCount">Showing all strategies</span>
      <span class="card-sub">Click any row for full tearsheet, rules &amp; monthly chart</span>
    </div>

    <div class="table-wrap">
      <table class="lb" id="lbTable">
        <thead>
          <tr>
            <th class="left" data-sort="rank" style="width:44px;">#</th>
            <th class="left" data-sort="name" style="min-width:270px;">Strategy &amp; Track</th>
            <th class="left" data-sort="tf">TF</th>
            <th data-sort="tpd">T/Day</th>
            <th data-sort="wr">Win %</th>
            <th data-sort="pf">PF</th>
            <th data-sort="net">2026 Net $</th>
            <th data-sort="dd">Max DD</th>
            <th data-sort="sh">Sharpe</th>
            <th data-sort="mo">Mo+</th>
            <th data-sort="wd">Worst Day</th>
            <th data-sort="spf">Stress PF</th>
            <th data-sort="pf25">2025 PF</th>
            <th data-sort="pf24">2024 PF</th>
            <th style="width:52px;cursor:default;">Cmp</th>
          </tr>
        </thead>
        <tbody id="lbBody"></tbody>
      </table>
    </div>
  </section>

  <!-- ═══════════════════ VIEW 2: BEST BY TIMEFRAME ═══════════════════ -->
  <section id="view-timeframes" class="view">
    <div class="card" style="margin-bottom:18px;">
      <div class="card-head">
        <div>
          <div class="card-title">Which Strategy Works Best on Which Timeframe?</div>
          <div class="card-sub">Empirical proof across real 2026 &amp; 2025 MT5 XAUUSD data ($5k, 0.10 lot, &le;$200 cap, &ge;1:2 RR). Click any timeframe card to filter &amp; inspect.</div>
        </div>
      </div>
      <div class="grid-6" id="tfWinnerCards"></div>
      <div class="callout good" id="tfVerdictCallout"></div>
    </div>

    <div class="card" style="margin-bottom:18px;">
      <div class="card-head">
        <div>
          <div class="card-title">Apples-to-Apples Timeframe &times; Strategy Heatmap (M1 &rarr; H1 + Multi-TF)</div>
          <div class="card-sub">Identical strategy archetypes executed natively on 5 chart timeframes under identical spread, slippage &amp; 4% cap rules. Click any cell for details.</div>
        </div>
        <div class="pill-group" id="hmMetricPills">
          <button class="pill active" data-m="pf">Profit Factor</button>
          <button class="pill" data-m="net">Net USD</button>
          <button class="pill" data-m="wr">Win Rate %</button>
          <button class="pill" data-m="tpd">Trades / Day</button>
          <button class="pill" data-m="dd">Max DD %</button>
          <button class="pill" data-m="stress_pf">Stress 2x PF</button>
          <button class="pill" data-m="y25_pf">2025 OOS PF</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="hm" id="hmTable"></table>
      </div>
      <div id="hmCellDetail" style="margin-top:14px;"></div>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <div class="card-title" id="tfListTitle">Top Swarm Strategies on Selected Timeframe</div>
          <div class="card-sub">Ranked results from all 150+ tested strategies matching this timeframe. Click any row to open full tearsheet.</div>
        </div>
        <div class="pill-group" id="tfViewPills">
          <button class="pill active" data-vtf="Multi-TF">Multi-TF</button>
          <button class="pill" data-vtf="M5">M5</button>
          <button class="pill" data-vtf="M15">M15</button>
          <button class="pill" data-vtf="M30">M30</button>
          <button class="pill" data-vtf="H1">H1</button>
          <button class="pill" data-vtf="M1">M1</button>
        </div>
      </div>
      <div class="table-wrap" style="border:none;">
        <table class="lb" style="min-width:900px;">
          <thead>
            <tr>
              <th class="left">#</th>
              <th class="left">Strategy</th>
              <th class="left">Track</th>
              <th>T/Day</th>
              <th>Win %</th>
              <th>PF</th>
              <th>2026 Net $</th>
              <th>Max DD</th>
              <th>Stress PF</th>
              <th>2025 PF</th>
            </tr>
          </thead>
          <tbody id="tfStratBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- ═══════════════════ VIEW 3: CHAMPION DEEP-DIVE ═══════════════════ -->
  <section id="view-champion" class="view">
    <div class="toolbar-row" style="margin-bottom:16px;">
      <div>
        <h2 style="font-size:19px;font-weight:700;letter-spacing:-0.01em;">Champion Certification &amp; Real-Tick Audit</h2>
        <div class="card-sub">Zero-lookahead verification, 100,000-path Colab GPU Monte Carlo, 13-point parameter plateau, and 13.54M live raw MT5 tick replay.</div>
      </div>
      <div class="pill-group" id="presetToggle">
        <button class="pill active" data-preset="champion">Champion #1 (1:2.2 RR)</button>
        <button class="pill" data-preset="hiwr">HiWR Sister (50.9% WR)</button>
        <button class="pill" data-preset="cnn75">PyTorch 1D-CNN (PF 1.45)</button>
      </div>
    </div>

    <div class="grid-4" id="champKpis"></div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Monthly Net P&amp;L Consistency</div>
            <div class="card-sub" id="moChartSub">2026 Base ($14,118 total, 11/12 profitable months)</div>
          </div>
          <div class="pill-group" id="moSeriesToggle">
            <button class="pill active" data-ser="base">2026 Base</button>
            <button class="pill" data-ser="rt_ecn">Real-Tick ECN</button>
            <button class="pill" data-ser="stress">Stress 2x</button>
            <button class="pill" data-ser="y25">2025 OOS</button>
          </div>
        </div>
        <div class="svg-wrap" id="monthlyChart"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">4 Orthogonal Sub-Engines &amp; Adaptive Regime Flip</div>
            <div class="card-sub">Every single sub-engine is independently profitable; Online-20D auto-flips Long/Short bias across years.</div>
          </div>
        </div>
        <div id="engineBreakdown"></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Full-Year 2026 Real MT5 Tick-Spread Stress Audit</div>
            <div class="card-sub">100.00% bar coverage (332,477 M1 bars) using actual broker tk_sp_mean ($0.229 avg) and worst-tick tk_sp_max ($0.385 avg).</div>
          </div>
        </div>
        <div id="rtPartATable"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">13,537,306 Raw MT5 Ticks — Execution Latency (0ms &rarr; 1,000ms)</div>
            <div class="card-sub">Millisecond Bid/Ask tick replay across 5 regime weeks (Jan Boom, Mar Crash, Jun Trend, Oct Chop, Nov Trend). Median alignment = $0.000.</div>
          </div>
        </div>
        <div id="rtPartBTable"></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">100,000-Path Colab GPU Block-Bootstrap Monte Carlo</div>
            <div class="card-sub">5-day block resampling on Tesla T4 GPU preserving losing streaks &amp; volatility clusters.</div>
          </div>
        </div>
        <div id="mcSection"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">13-Point Parameter Plateau Audit (Zero Fragile Spikes)</div>
            <div class="card-sub">13/13 neighbors profitable across ALL THREE YEARS (2024, 2025, 2026 Base &amp; Stress).</div>
          </div>
        </div>
        <div id="plateauTable"></div>
      </div>
    </div>

    <div class="callout warn" style="margin-top:4px;">
      <strong>Brutal Quant Risk Disclosure:</strong> No real zero-lookahead strategy wins every week or month. October 2026 (lowest volatility $1.75/m + widest spread $0.227) lost <strong>-$802</strong> (Base) / <strong>-$1,091</strong> (Real-Tick ECN). 100k Monte Carlo puts 95th-percentile tail drawdown at <strong>30.8%</strong> and 8 consecutive losses occurred historically. Forward-test on MT5 Demo for 2–3 weeks and pause around Tier-1 CPI/NFP/FOMC releases before scaling to live capital.
    </div>
  </section>

  <!-- ═══════════════════ VIEW 4: 2026 MARKET & YOUTUBE AUDIT ═══════════════════ -->
  <section id="view-market" class="view">
    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">2026 XAUUSD Monthly Returns &amp; Structural Whiplash</div>
            <div class="card-sub">Gold surged $4,319 &rarr; $5,598 in Jan/Feb before crashing to $3,427 by Nov. Static trend bots broke.</div>
          </div>
        </div>
        <div class="svg-wrap" id="mktRetChart"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">2026 Volatility Collapse vs Broker Spread Surge</div>
            <div class="card-sub">Avg 1m candle range halved ($4.11 &rarr; $1.75) while recorded spread quadrupled ($0.045 &rarr; $0.227) in H2.</div>
          </div>
        </div>
        <div class="svg-wrap" id="mktVolSpChart"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <div class="card-title">Viral YouTube Claims Debunked (22 / 33 Lost Money in 2026)</div>
          <div class="card-sub">Tested under identical $5k / 0.10 lot / real Bid-Ask / SL-first / &ge;1:2 RR rules vs our Certified Champion.</div>
        </div>
      </div>
      <div id="ytDebunkChart"></div>
    </div>
  </section>

  <div class="footer-note">
    <div>Generated from verified MT5 XAUUSD data (2024–2026, 1,042,077 M1 bars + 13,537,306 raw ticks) &middot; Colab Pro Tesla T4 GPU &middot; Tickspire Pine v6 Verified (702t, 0 warnings)</div>
    <div class="num" id="genStamp"></div>
  </div>
</main>

<!-- Slide-Over Strategy Tearsheet Drawer -->
<div class="drawer-backdrop" id="drawerBackdrop"></div>
<aside class="drawer" id="strategyDrawer">
  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
    <div>
      <div id="drBadges" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;"></div>
      <h2 id="drTitle" style="font-size:18px;font-weight:700;word-break:break-word;"></h2>
      <div id="drSub" class="card-sub" style="margin-top:2px;"></div>
    </div>
    <button class="drawer-close" id="drawerClose" title="Close">&times;</button>
  </div>
  <div id="drBody" style="margin-top:14px;"></div>
</aside>

<script>
const DATA = __DASHBOARD_DATA__;

const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];

const fmtUsd = (v, sign = true) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = v >= 0 ? (sign ? '+$' : '$') : '-$';
  return s + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
};
const fmtUsd2 = (v) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return (v >= 0 ? '+$' : '-$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const fmtPf = (v) => (v === null || v === undefined ? '—' : v >= 99 ? '99+' : v.toFixed(2));
const fmtPct = (v) => (v === null || v === undefined ? '—' : v.toFixed(1) + '%');
const clsPn = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const clsPf = (v) => (v >= 1.3 ? 'pos' : v >= 1.05 ? 'gold' : v < 1.0 ? 'neg' : '');

const state = {
  tab: 'leaderboard',
  search: '',
  track: 'ALL',
  tf: 'ALL',
  quick: new Set(),
  sortKey: 'rank',
  sortDir: 1, // 1 asc for rank, -1 desc for metrics
  pinned: [],
  hmMetric: 'pf',
  selectedTf: 'Multi-TF',
  selectedCell: { arch: 'Quad_Fusion', tf: 'M5' },
  champPreset: 'champion',
  moSeries: 'base',
};

// ── Theme & Navigation ───────────────────────────────────────────────────────
$('#genStamp').textContent = 'Data snapshot: ' + DATA.generated_utc.slice(0, 19).replace('T', ' ') + ' UTC';
$('#navCount').textContent = '(' + DATA.total_strategies + ')';

$('#themeToggle').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  $('#themeToggle').innerHTML = next === 'dark' ? '&#9681; Light Mode' : '&#9790; Dark Mode';
});

$$('#mainNav button').forEach(btn => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    $$('#mainNav button').forEach(b => b.classList.toggle('active', b === btn));
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + state.tab));
  });
});

// ── Track Badges ─────────────────────────────────────────────────────────────
function trackBadge(track) {
  const m = {
    'Certified Finalists': 'b-gold',
    'Colab GPU / ML': 'b-purple',
    'Regime-Adaptive': 'b-green',
    'Cross-Asset': 'b-blue',
    'Session & Micro': 'b-amber',
    'YouTube Audit': 'b-red',
  };
  return `<span class="badge ${m[track] || 'b-gray'}">${track}</span>`;
}
function tfBadge(tf) {
  const c = tf === 'Multi-TF' ? 'b-gold' : tf === 'M5' ? 'b-green' : tf === 'M15' ? 'b-blue' : tf === 'M1' ? 'b-purple' : 'b-gray';
  return `<span class="badge ${c} num">${tf}</span>`;
}

// ── VIEW 1: LEADERBOARD ──────────────────────────────────────────────────────
function renderLbSummary() {
  const all = DATA.strategies;
  const prof = all.filter(s => s.b26.net > 0).length;
  const elite = all.filter(s => s.flags.elite).length;
  const yt = all.filter(s => s.track === 'YouTube Audit');
  const ytLose = yt.filter(s => s.b26.net < 0).length;
  const yr3 = all.filter(s => s.flags.yr3).length;

  $('#lbSummaryCards').innerHTML = `
    <div class="card">
      <div class="card-sub">Total Strategies Audited</div>
      <div class="num" style="font-size:24px;font-weight:800;margin:4px 0;">${all.length}</div>
      <div class="card-sub"><span class="pos num">${prof}</span> profitable &middot; <span class="neg num">${all.length - prof}</span> losers in 2026</div>
    </div>
    <div class="card">
      <div class="card-sub">Elite Constraint Passers</div>
      <div class="num gold" style="font-size:24px;font-weight:800;margin:4px 0;">${elite}</div>
      <div class="card-sub">&ge;2.0/d &middot; &le;$200 WD &middot; PF &ge;1.20 &middot; DD &le;20% &middot; Stress OK</div>
    </div>
    <div class="card">
      <div class="card-sub">3-Year OOS Survivors (2024–26)</div>
      <div class="num pos" style="font-size:24px;font-weight:800;margin:4px 0;">${yr3}</div>
      <div class="card-sub">Profitable across 2024, 2025 &amp; 2026 zero-retune</div>
    </div>
    <div class="card">
      <div class="card-sub">Viral YouTube Claims Failure Rate</div>
      <div class="num neg" style="font-size:24px;font-weight:800;margin:4px 0;">${Math.round(100 * ytLose / yt.length)}% (${ytLose}/${yt.length})</div>
      <div class="card-sub">Lost money in 2026 under realistic fills &amp; 1:2 RR</div>
    </div>
  `;
}

function getMetric(s, key) {
  switch (key) {
    case 'rank': return s.rank;
    case 'name': return s.name.toLowerCase();
    case 'tf': return s.tf;
    case 'tpd': return s.b26.tpd;
    case 'wr': return s.b26.wr;
    case 'pf': return s.b26.pf;
    case 'net': return s.b26.net;
    case 'dd': return s.b26.dd;
    case 'sh': return s.b26.sh;
    case 'mo': return s.b26.mo;
    case 'wd': return s.b26.wd;
    case 'spf': return s.s26 ? s.s26.pf : -1;
    case 'pf25': return s.y25 ? s.y25.pf : -1;
    case 'pf24': return s.y24 ? s.y24.pf : -1;
    default: return s.rank;
  }
}

function renderLeaderboard() {
  const q = state.search.trim().toLowerCase();
  let rows = DATA.strategies.filter(s => {
    if (state.track !== 'ALL' && s.track !== state.track) return false;
    if (state.tf !== 'ALL' && s.tf !== state.tf) return false;
    if (q && !(s.name.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q) || s.track.toLowerCase().includes(q) || s.tf.toLowerCase().includes(q))) return false;
    if (state.quick.has('elite') && !s.flags.elite) return false;
    if (state.quick.has('freq') && !s.flags.freq) return false;
    if (state.quick.has('yr3') && !s.flags.yr3) return false;
    if (state.quick.has('wr45') && s.b26.wr < 45) return false;
    if (state.quick.has('profit') && s.b26.net <= 0) return false;
    return true;
  });

  rows.sort((a, b) => {
    const va = getMetric(a, state.sortKey);
    const vb = getMetric(b, state.sortKey);
    if (typeof va === 'string') return va.localeCompare(vb) * state.sortDir;
    return (va - vb) * state.sortDir;
  });

  $('#showingCount').textContent = `Showing ${rows.length} of ${DATA.strategies.length} strategies`;

  $$('#lbTable thead th[data-sort]').forEach(th => {
    const active = th.dataset.sort === state.sortKey;
    th.classList.toggle('sorted', active);
    const base = th.textContent.replace(/ [▲▼]$/, '');
    th.textContent = active ? `${base} ${state.sortDir === 1 ? '▲' : '▼'}` : base;
  });

  $('#lbBody').innerHTML = rows.map(s => {
    const b = s.b26;
    const pinned = state.pinned.includes(s.id);
    const isChamp = s.badge === 'CHAMPION #1';
    return `
      <tr class="${isChamp ? 'is-champ' : ''}" data-id="${s.id}">
        <td class="left num muted">${s.rank}</td>
        <td class="left">
          <div class="strat-name">
            <span>${s.name}</span>
            ${s.badge ? `<span class="badge b-gold">${s.badge}</span>` : ''}
          </div>
          <div class="strat-sub">${trackBadge(s.track)} <span style="margin-left:5px;">${s.htf}</span></div>
        </td>
        <td class="left">${tfBadge(s.tf)}</td>
        <td class="num ${b.tpd >= 2.0 ? 'pos' : 'muted'}">${b.tpd.toFixed(2)}</td>
        <td class="num ${b.wr >= 45 ? 'pos' : ''}">${b.wr.toFixed(1)}%</td>
        <td class="num ${clsPf(b.pf)}" style="font-weight:700;">${fmtPf(b.pf)}</td>
        <td class="num ${clsPn(b.net)}" style="font-weight:700;">${fmtUsd(b.net)}</td>
        <td class="num ${b.dd <= 15 ? 'pos' : b.dd > 35 ? 'neg' : ''}">${b.dd.toFixed(1)}%</td>
        <td class="num">${b.sh.toFixed(2)}</td>
        <td class="num ${b.mo >= 10 ? 'pos' : b.mo <= 5 ? 'neg' : ''}">${b.mo}/${b.mt}</td>
        <td class="num ${b.wd < -201 ? 'neg' : 'muted'}">${fmtUsd(b.wd)}</td>
        <td class="num ${s.s26 ? clsPf(s.s26.pf) : 'muted'}">${s.s26 ? fmtPf(s.s26.pf) : '—'}</td>
        <td class="num ${s.y25 ? clsPf(s.y25.pf) : 'muted'}">${s.y25 ? fmtPf(s.y25.pf) : '—'}</td>
        <td class="num ${s.y24 ? clsPf(s.y24.pf) : 'muted'}">${s.y24 ? fmtPf(s.y24.pf) : '—'}</td>
        <td><button class="pin-btn ${pinned ? 'pinned' : ''}" data-pin="${s.id}" title="Pin to side-by-side compare">${pinned ? 'Pinned' : '+ Cmp'}</button></td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="15" style="text-align:center;padding:28px;color:var(--text-muted);">No strategies match these filters.</td></tr>`;
}

function renderCompareBar() {
  const bar = $('#compareBar');
  if (!state.pinned.length) { bar.classList.remove('open'); return; }
  bar.classList.add('open');
  const items = state.pinned.map(id => DATA.strategies.find(s => s.id === id)).filter(Boolean);
  $('#compareGrid').innerHTML = items.map(s => `
    <div class="cmp-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
        <strong style="font-size:13px;word-break:break-all;">${s.name}</strong>
        <button class="pin-btn" data-unpin="${s.id}">&times;</button>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:10px;">${tfBadge(s.tf)} ${trackBadge(s.track)}</div>
      <table class="mini-tbl">
        <tr><td>2026 Net</td><td class="num ${clsPn(s.b26.net)}"><strong>${fmtUsd2(s.b26.net)}</strong></td></tr>
        <tr><td>PF / Stress PF</td><td class="num">${fmtPf(s.b26.pf)} / ${s.s26 ? fmtPf(s.s26.pf) : '—'}</td></tr>
        <tr><td>Win Rate / T/Day</td><td class="num">${s.b26.wr.toFixed(1)}% / ${s.b26.tpd.toFixed(2)}</td></tr>
        <tr><td>Max DD / Worst Day</td><td class="num">${s.b26.dd.toFixed(1)}% / ${fmtUsd(s.b26.wd)}</td></tr>
        <tr><td>2025 / 2024 OOS PF</td><td class="num">${s.y25 ? fmtPf(s.y25.pf) : '—'} / ${s.y24 ? fmtPf(s.y24.pf) : '—'}</td></tr>
      </table>
    </div>
  `).join('');
}

// Events for Leaderboard
$('#searchInput').addEventListener('input', e => { state.search = e.target.value; renderLeaderboard(); });
$$('#trackFilters button').forEach(b => b.addEventListener('click', () => {
  state.track = b.dataset.track;
  $$('#trackFilters button').forEach(x => x.classList.toggle('active', x === b));
  renderLeaderboard();
}));
$$('#tfFilters button').forEach(b => b.addEventListener('click', () => {
  state.tf = b.dataset.tf;
  $$('#tfFilters button').forEach(x => x.classList.toggle('active', x === b));
  renderLeaderboard();
}));
$$('#quickFilters button').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.q;
  if (state.quick.has(k)) state.quick.delete(k); else state.quick.add(k);
  b.classList.toggle('toggle-on', state.quick.has(k));
  renderLeaderboard();
}));
$$('#lbTable thead th[data-sort]').forEach(th => th.addEventListener('click', () => {
  const k = th.dataset.sort;
  if (state.sortKey === k) state.sortDir *= -1;
  else {
    state.sortKey = k;
    state.sortDir = (k === 'rank' || k === 'name' || k === 'dd') ? 1 : -1;
  }
  renderLeaderboard();
}));
$('#lbBody').addEventListener('click', e => {
  const pBtn = e.target.closest('[data-pin]');
  if (pBtn) {
    e.stopPropagation();
    const id = pBtn.dataset.pin;
    if (state.pinned.includes(id)) state.pinned = state.pinned.filter(x => x !== id);
    else { if (state.pinned.length >= 3) state.pinned.shift(); state.pinned.push(id); }
    renderCompareBar(); renderLeaderboard();
    return;
  }
  const tr = e.target.closest('tr[data-id]');
  if (tr) openDrawer(tr.dataset.id);
});
$('#compareGrid').addEventListener('click', e => {
  const u = e.target.closest('[data-unpin]');
  if (u) { state.pinned = state.pinned.filter(x => x !== u.dataset.unpin); renderCompareBar(); renderLeaderboard(); }
});
$('#clearCompareBtn').addEventListener('click', () => { state.pinned = []; renderCompareBar(); renderLeaderboard(); });

// ── VIEW 2: TIMEFRAME MATRIX ─────────────────────────────────────────────────
const TF_CARDS_META = [
  {
    tf: 'Multi-TF', badge: 'OVERALL #1', winner: 'Quad Online-20D Champion',
    pf: 1.363, net: 14118, wr: 46.3, tpd: 2.82, dd: 12.25,
    note: 'Combines M5 structural engines + M1 sweep + H1/H4 trend + D1 drift. Lowest DD & highest edge.',
    verdict: '<strong>Multi-TF (M1 + M5 + H1 + H4 + D1) is the undisputed overall winner:</strong> Using H1/H4/D1 for regime direction, M5 for structural entries (EMA20 Pullback, Volume Impulse, London/PDHL Breakout), and M1 strictly for liquidity sweeps outperforms EVERY single-timeframe chart on both Net Profit (+$14,118) and Drawdown (12.25% vs 16.3% on M5-only).'
  },
  {
    tf: 'M5', badge: 'BEST SINGLE TF', winner: 'Quad Fusion / VolExp_TV',
    pf: 1.392, net: 13298, wr: 46.7, tpd: 2.50, dd: 16.3,
    note: 'Goldilocks intraday chart: candles ($4-$6) dwarf spread while catching moves early. All 4 engines thrive.',
    verdict: '<strong>M5 is the #1 single execution timeframe for XAUUSD intraday trading:</strong> Every institutional engine explodes in edge on M5 — Quad Fusion M5-only hits PF 1.392 (+$13,298, 11/12 mo, 2.50/d), VolExp_TV hits PF 1.400 (+$7,573), PB_EMA20 hits PF 1.297 (+$6,743), and M5 Liq_Sweep hits PF 1.901 (52.4% WR).'
  },
  {
    tf: 'M15', badge: 'CROSS-ASSET KING', winner: 'FV15m GSR / LonPD_BO',
    pf: 1.321, net: 8764, wr: 36.3, tpd: 1.99, dd: 25.6,
    note: 'Best TF for Cross-Asset Fair-Value OLS (H2 PF 1.55!) & clean London/PDHL breakouts. Too slow for M15 VolExp.',
    verdict: '<strong>M15 excels at Cross-Asset Fair-Value Reversion &amp; Session Breakouts:</strong> Cross-Asset S5d_FV15m_GSR_Corr (+$8,764, H2 2026 PF 1.551!) and pure-Gold LonPD_BO M15 (+$3,686, PF 1.232) &amp; PB_EMA20 M15 (51.4% WR, 2025 PF 1.346) perform cleanly, though pure-Gold frequency drops below 2/day.'
  },
  {
    tf: 'M30', badge: 'SWING BREAKOUT', winner: 'LonPD_BO / VWAP Reclaim',
    pf: 1.275, net: 4377, wr: 48.1, tpd: 0.84, dd: 29.3,
    note: 'Clean breakout & VWAP continuation (2025 PF 1.28) with lower noise, but too few trades (<1/day).',
    verdict: '<strong>M30 produces clean breakouts (LonPD_BO +$4,377, 48.1% WR, PF 1.275) and VWAP Reclaims (+$3,595, 8/12 mo),</strong> but drops to 0.84–1.21 trades/day — below your 2 trades/day target unless combined with faster triggers.'
  },
  {
    tf: 'H1', badge: 'MACRO FILTER', winner: 'VWAP Reclaim / SuperTrend',
    pf: 1.163, net: 2670, wr: 43.9, tpd: 0.98, dd: 32.5,
    note: 'ONLY timeframe where SuperTrend works across 2025–26 (PF 1.16), but too slow (<1/day). Best used as trend filter!',
    verdict: '<strong>H1 is best used as a directional filter, not a standalone scalper:</strong> VWAP_Reclaim H1 (+$2,670, 8/12 mo) and SuperTrend H1 (+$1,431, PF 1.163, 2025 PF 1.107 — the ONLY chart where SuperTrend beats both years!) prove H1 eliminates noise, but trade frequency falls to 0.11–0.98/day.'
  },
  {
    tf: 'M1', badge: 'SNIPER ONLY', winner: 'Liq_Sweep / ORB15 M1-Retest',
    pf: 1.205, net: 5544, wr: 35.8, tpd: 1.64, dd: 49.0,
    note: 'Pure M1 trend indicators bleed from spread/noise (SuperTrend -$4.7k). Use M1 ONLY for sweeps & retest entries!',
    verdict: '<strong>Warning on M1 standalone charts:</strong> Pure indicator trading on M1 gets shredded by spread &amp; micro-noise (SuperTrend M1 -$4,668, BB+RSI M1 -$5,335, EMA+VWAP M1 -$5,359). M1 ONLY adds edge for <em>liquidity sweep reclaims</em> (M1_Sweep +$2,839 inside Champion) and <em>retest entry timing</em> (ORB15 M1-Retest +$5,544).'
  },
];

const ARCH_LABELS = {
  Quad_Fusion: 'Quad-Engine Fusion',
  PB_EMA20: 'EMA20 Pullback',
  VolExp_TV: 'Volume Impulse',
  LonPD_BO: 'London / PDHL BO',
  Liq_Sweep: '20-Bar Liq Sweep',
  VWAP_Reclaim: 'VWAP Reclaim',
  SuperTrend: 'SuperTrend (YT)',
  BB_RSI_MR: 'BB + RSI MR (YT)',
};

function renderTimeframeCards() {
  $('#tfWinnerCards').innerHTML = TF_CARDS_META.map(c => `
    <div class="tf-card ${state.selectedTf === c.tf ? 'selected' : ''}" data-sel-tf="${c.tf}">
      <div class="tf-hdr">
        <span class="tf-big ${c.tf === 'Multi-TF' || c.tf === 'M5' ? 'gold' : ''}">${c.tf}</span>
        <span class="badge ${c.tf === 'Multi-TF' ? 'b-gold' : c.tf === 'M5' ? 'b-green' : c.tf === 'M1' ? 'b-red' : 'b-blue'}">${c.badge}</span>
      </div>
      <div class="tf-win">${c.winner}</div>
      <div class="tf-metrics">
        <span class="${clsPf(c.pf)}">PF ${c.pf.toFixed(2)}</span>
        <span class="pos">${fmtUsd(c.net)}</span>
        <span class="muted">${c.tpd.toFixed(2)}/d</span>
      </div>
      <div class="tf-note">${c.note}</div>
    </div>
  `).join('');

  const cur = TF_CARDS_META.find(x => x.tf === state.selectedTf) || TF_CARDS_META[0];
  $('#tfVerdictCallout').innerHTML = cur.verdict;
}

function cellColor(metric, cell) {
  if (!cell) return { bg: 'var(--bg-input)', fg: 'var(--text-muted)' };
  const b = cell['2026_base'];
  if (b.trades < 15) return { bg: 'rgba(148,163,184,0.08)', fg: 'var(--text-muted)' };
  let good = 0; // -1 bad .. +1 great
  if (metric === 'pf') good = (b.pf - 1.05) / 0.35;
  else if (metric === 'stress_pf') good = (cell['2026_stress'].pf - 1.02) / 0.33;
  else if (metric === 'y25_pf') good = (cell['2025_base'].pf - 1.02) / 0.28;
  else if (metric === 'net') good = b.net / 9000;
  else if (metric === 'wr') good = (b.wr - 38) / 14;
  else if (metric === 'tpd') good = b.tpd >= 2.0 ? 0.8 : b.tpd >= 1.0 ? 0.2 : -0.4;
  else if (metric === 'dd') good = (25 - b.dd) / 15;
  good = Math.max(-1, Math.min(1, good));
  if (good >= 0) {
    const a = (0.09 + 0.26 * good).toFixed(2);
    return { bg: `rgba(34, 197, 94, ${a})`, fg: 'var(--text)' };
  }
  const a = (0.09 + 0.26 * (-good)).toFixed(2);
  return { bg: `rgba(244, 63, 94, ${a})`, fg: 'var(--text)' };
}

function renderHeatmap() {
  const tm = DATA.timeframe_matrix;
  const tfs = tm.timeframes;
  const m = state.hmMetric;

  let html = `<thead><tr><th class="row-h">Strategy Archetype</th>${tfs.map(tf => `<th>${tf}</th>`).join('')}</tr></thead><tbody>`;
  for (const arch of tm.archetypes) {
    html += `<tr><th class="row-h" style="font-size:12.5px;color:var(--text);text-transform:none;">${ARCH_LABELS[arch] || arch}</th>`;
    for (const tf of tfs) {
      const cell = tm.matrix[arch]?.[tf];
      if (!cell) {
        html += `<td class="hm-cell" style="background:var(--bg-input);color:var(--text-muted);cursor:default;"><div class="hm-main">—</div><div class="hm-sub">Single-TF</div></td>`;
        continue;
      }
      const b = cell['2026_base'];
      const s = cell['2026_stress'];
      const y25 = cell['2025_base'];
      const col = cellColor(m, cell);
      let mainTxt = '', subTxt = '';
      if (m === 'pf') { mainTxt = b.trades < 15 ? `${fmtPf(b.pf)}*` : fmtPf(b.pf); subTxt = `${fmtUsd(b.net)} · ${b.tpd}/d`; }
      else if (m === 'net') { mainTxt = fmtUsd(b.net); subTxt = `PF ${fmtPf(b.pf)} · DD ${b.dd.toFixed(0)}%`; }
      else if (m === 'wr') { mainTxt = b.wr.toFixed(1) + '%'; subTxt = `${b.trades}t · PF ${fmtPf(b.pf)}`; }
      else if (m === 'tpd') { mainTxt = b.tpd.toFixed(2) + '/d'; subTxt = `${b.trades}t · ${fmtUsd(b.net)}`; }
      else if (m === 'dd') { mainTxt = b.dd.toFixed(1) + '%'; subTxt = `PF ${fmtPf(b.pf)} · ${fmtUsd(b.net)}`; }
      else if (m === 'stress_pf') { mainTxt = fmtPf(s.pf); subTxt = `2x Net ${fmtUsd(s.net)}`; }
      else if (m === 'y25_pf') { mainTxt = fmtPf(y25.pf); subTxt = `2025 ${fmtUsd(y25.net)}`; }
      const act = state.selectedCell.arch === arch && state.selectedCell.tf === tf;
      html += `<td class="hm-cell ${act ? 'active-cell' : ''}" data-arch="${arch}" data-tf="${tf}" style="background:${col.bg};color:${col.fg};">
        <div class="hm-main">${mainTxt}</div>
        <div class="hm-sub">${subTxt}</div>
      </td>`;
    }
    html += `</tr>`;
  }
  html += `</tbody>`;
  $('#hmTable').innerHTML = html;

  // Detail strip for clicked heatmap cell
  const sel = tm.matrix[state.selectedCell.arch]?.[state.selectedCell.tf];
  if (sel) {
    const b = sel['2026_base'], s = sel['2026_stress'], y25 = sel['2025_base'];
    $('#hmCellDetail').innerHTML = `
      <div class="callout" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
        <div>
          <span class="badge b-gold">${state.selectedCell.tf}</span>
          <strong style="margin-left:6px;font-size:13.5px;">${ARCH_LABELS[state.selectedCell.arch] || state.selectedCell.arch}</strong>
          ${b.trades < 15 ? '<span class="badge b-red" style="margin-left:6px;">LOW SAMPLE (&lt;15 trades)</span>' : ''}
        </div>
        <div class="num" style="display:flex;gap:16px;flex-wrap:wrap;font-size:12.5px;">
          <span>2026: <strong class="${clsPn(b.net)}">${fmtUsd(b.net)}</strong> (PF ${fmtPf(b.pf)}, WR ${b.wr}%, ${b.tpd}/d, DD ${b.dd}%, ${b.mo_pos}/12 mo)</span>
          <span>Stress 2x: <strong class="${clsPf(s.pf)}">PF ${fmtPf(s.pf)}</strong> (${fmtUsd(s.net)})</span>
          <span>2025 OOS: <strong class="${clsPf(y25.pf)}">PF ${fmtPf(y25.pf)}</strong> (${fmtUsd(y25.net)})</span>
        </div>
      </div>
    `;
  }
}

function renderTfStrategyList(vtf) {
  $('#tfListTitle').textContent = `All Evaluated Strategies on ${vtf}`;
  $$('#tfViewPills button').forEach(b => b.classList.toggle('active', b.dataset.vtf === vtf));
  const swarmList = DATA.strategies.filter(s => s.tf === vtf).map(s => ({
    id: s.id,
    name: s.name,
    badge: s.badge,
    track: s.track,
    tpd: s.b26.tpd,
    wr: s.b26.wr,
    pf: s.b26.pf,
    net: s.b26.net,
    dd: s.b26.dd,
    spf: s.s26 ? s.s26.pf : null,
    pf25: s.y25 ? s.y25.pf : null,
    clickable: true,
  }));
  // Include apples-to-apples matrix runs for single-TF views (especially M30 & H1)
  const matrixRows = [];
  if (vtf !== 'Multi-TF') {
    for (const arch of DATA.timeframe_matrix.archetypes) {
      const cell = DATA.timeframe_matrix.matrix[arch]?.[vtf];
      if (!cell) continue;
      const b = cell['2026_base'];
      matrixRows.push({
        id: '',
        name: `${ARCH_LABELS[arch] || arch} [${vtf} Matrix Benchmark]`,
        badge: b.trades < 15 ? 'LOW SAMPLE' : 'TF MATRIX',
        track: 'TF Benchmark',
        tpd: b.tpd,
        wr: b.wr,
        pf: b.pf,
        net: b.net,
        dd: b.dd,
        spf: cell['2026_stress']?.pf ?? null,
        pf25: cell['2025_base']?.pf ?? null,
        clickable: false,
      });
    }
  }
  const combined = [...swarmList, ...matrixRows].sort((a, b) => b.net - a.net);
  $('#tfStratBody').innerHTML = combined.map((s, i) => `
    <tr ${s.clickable ? `data-id="${s.id}"` : 'style="cursor:default;"'}>
      <td class="left num muted">${i + 1}</td>
      <td class="left"><strong>${s.name}</strong> ${s.badge ? `<span class="badge ${s.badge === 'LOW SAMPLE' ? 'b-red' : s.badge === 'TF MATRIX' ? 'b-blue' : 'b-gold'}">${s.badge}</span>` : ''}</td>
      <td class="left">${s.track === 'TF Benchmark' ? '<span class="badge b-blue">TF Matrix</span>' : trackBadge(s.track)}</td>
      <td class="num">${s.tpd.toFixed(2)}</td>
      <td class="num">${s.wr.toFixed(1)}%</td>
      <td class="num ${clsPf(s.pf)}" style="font-weight:700;">${fmtPf(s.pf)}</td>
      <td class="num ${clsPn(s.net)}" style="font-weight:700;">${fmtUsd(s.net)}</td>
      <td class="num">${s.dd.toFixed(1)}%</td>
      <td class="num ${s.spf !== null ? clsPf(s.spf) : 'muted'}">${s.spf !== null ? fmtPf(s.spf) : '—'}</td>
      <td class="num ${s.pf25 !== null ? clsPf(s.pf25) : 'muted'}">${s.pf25 !== null ? fmtPf(s.pf25) : '—'}</td>
    </tr>
  `).join('');
}

$('#tfWinnerCards').addEventListener('click', e => {
  const c = e.target.closest('[data-sel-tf]');
  if (!c) return;
  state.selectedTf = c.dataset.selTf;
  renderTimeframeCards();
  renderTfStrategyList(state.selectedTf);
});
$$('#hmMetricPills button').forEach(b => b.addEventListener('click', () => {
  state.hmMetric = b.dataset.m;
  $$('#hmMetricPills button').forEach(x => x.classList.toggle('active', x === b));
  renderHeatmap();
}));
$('#hmTable').addEventListener('click', e => {
  const td = e.target.closest('td[data-arch]');
  if (!td) return;
  state.selectedCell = { arch: td.dataset.arch, tf: td.dataset.tf };
  renderHeatmap();
});
$$('#tfViewPills button').forEach(b => b.addEventListener('click', () => {
  state.selectedTf = b.dataset.vtf;
  renderTimeframeCards();
  renderTfStrategyList(b.dataset.vtf);
}));
$('#tfStratBody').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) openDrawer(tr.dataset.id);
});

// ── SVG BAR CHART HELPER ─────────────────────────────────────────────────────
function svgBarChart(items, opts = {}) {
  const w = opts.width || 620, h = opts.height || 222;
  const padL = 52, padR = 14, padT = 22, padB = 38;
  const vals = items.map(d => d.val);
  const maxV = Math.max(100, ...vals.map(v => Math.max(0, v)));
  const minV = Math.min(0, ...vals);
  const span = (maxV - minV) || 1;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const yOf = v => padT + ((maxV - v) / span) * plotH;
  const y0 = yOf(0);
  const step = plotW / items.length;
  const bw = Math.max(12, step * 0.62);

  let bars = '';
  items.forEach((d, i) => {
    const x = padL + i * step + (step - bw) / 2;
    const y = d.val >= 0 ? yOf(d.val) : y0;
    const bh = Math.max(2, Math.abs(yOf(d.val) - y0));
    const fill = d.val >= 0 ? 'var(--green)' : 'var(--red)';
    const lblY = d.val >= 0 ? y - 5 : y + bh + 11;
    const shortVal = opts.pct ? `${d.val >= 0 ? '+' : ''}${d.val.toFixed(1)}%` : (Math.abs(d.val) >= 1000 ? `${d.val >= 0 ? '+' : '-'}${(Math.abs(d.val)/1000).toFixed(1)}k` : `${d.val >= 0 ? '+' : ''}${Math.round(d.val)}`);
    bars += `
      <g>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" opacity="0.88">
          <title>${d.title || d.lbl}: ${opts.pct ? d.val.toFixed(2) + '%' : fmtUsd2(d.val)}</title>
        </rect>
        <text x="${(x + bw / 2).toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-family="var(--mono)" fill="${fill}">${shortVal}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${h - 9}" text-anchor="middle" font-size="10.5" font-family="var(--mono)" fill="var(--text-muted)">${d.lbl}</text>
      </g>
    `;
  });

  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;">
    <line x1="${padL}" y1="${y0.toFixed(1)}" x2="${w - padR}" y2="${y0.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1" />
    <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="9.5" font-family="var(--mono)" fill="var(--text-muted)">${opts.pct ? maxV.toFixed(0)+'%' : fmtUsd(maxV,false)}</text>
    <text x="${padL - 6}" y="${y0 + 3}" text-anchor="end" font-size="9.5" font-family="var(--mono)" fill="var(--text-muted)">0</text>
    ${minV < 0 ? `<text x="${padL - 6}" y="${h - padB}" text-anchor="end" font-size="9.5" font-family="var(--mono)" fill="var(--text-muted)">${opts.pct ? minV.toFixed(0)+'%' : fmtUsd(minV,false)}</text>` : ''}
    ${bars}
  </svg>`;
}

// ── VIEW 3: CHAMPION DEEP-DIVE ───────────────────────────────────────────────
function renderChampionDeepDive() {
  const dd = DATA.deep_dive;
  const p = dd[state.champPreset];
  const b = p.b26, s = p.s26;

  $('#champKpis').innerHTML = `
    <div class="card">
      <div class="card-sub">2026 Base Net &amp; Return</div>
      <div class="num pos" style="font-size:23px;font-weight:800;margin:3px 0;">${fmtUsd2(b.net)}</div>
      <div class="card-sub num">+${b.ret}% &middot; PF ${fmtPf(b.pf)} &middot; Sh ${b.sh}</div>
    </div>
    <div class="card">
      <div class="card-sub">Win Rate &amp; Trade Quality</div>
      <div class="num gold" style="font-size:23px;font-weight:800;margin:3px 0;">${b.wr.toFixed(2)}%</div>
      <div class="card-sub num">${b.t} trades (${b.tpd}/d) &middot; Plan 1:${b.prr} RR</div>
    </div>
    <div class="card">
      <div class="card-sub">Drawdown &amp; Daily Risk Cap</div>
      <div class="num" style="font-size:23px;font-weight:800;margin:3px 0;">${b.dd.toFixed(2)}%</div>
      <div class="card-sub num">Worst Day ${fmtUsd2(b.wd)} &middot; MaxCL ${b.mcl}</div>
    </div>
    <div class="card">
      <div class="card-sub">2x Stress &amp; Multi-Year OOS</div>
      <div class="num pos" style="font-size:23px;font-weight:800;margin:3px 0;">PF ${fmtPf(s.pf)}</div>
      <div class="card-sub num">Stress ${fmtUsd(s.net)} ${p.y25 ? '&middot; 25 PF ' + fmtPf(p.y25.pf) : '&middot; OOS IC +' + (p.mean_ic||0).toFixed(3)}</div>
    </div>
  `;

  // Monthly Chart (auto-fallback & disable unavailable pills per preset)
  const avail = {
    base: !!b.monthly,
    rt_ecn: !!p.rt_ecn_monthly,
    stress: !!p.s26_monthly,
    y25: !!p.y25_monthly,
  };
  if (!avail[state.moSeries]) state.moSeries = 'base';
  $$('#moSeriesToggle button').forEach(btn => {
    const ok = !!avail[btn.dataset.ser];
    btn.disabled = !ok;
    btn.style.opacity = ok ? '1' : '0.35';
    btn.style.cursor = ok ? 'pointer' : 'not-allowed';
    btn.classList.toggle('active', btn.dataset.ser === state.moSeries);
  });

  const moNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let mObj = b.monthly;
  let subLbl = `${p.label} — 2026 Base (${fmtUsd2(b.net)}, ${b.mo}/${b.mt} profitable)`;
  if (state.moSeries === 'rt_ecn' && p.rt_ecn_monthly) {
    mObj = p.rt_ecn_monthly;
    const tot = Object.values(mObj).reduce((a, x) => a + (x.net_usd ?? x.net), 0);
    subLbl = `${p.name} — Real Broker Tick-Spreads ECN (${fmtUsd2(tot)}, 100% tick coverage)`;
  } else if (state.moSeries === 'stress' && p.s26_monthly) {
    mObj = p.s26_monthly;
    subLbl = `${p.name} — 2026 Stress 2x Cost (${fmtUsd2(s.net)}, ${s.mo}/12 profitable)`;
  } else if (state.moSeries === 'y25' && p.y25_monthly) {
    mObj = p.y25_monthly;
    subLbl = `${p.name} — 2025 Out-of-Sample Bull Year (${fmtUsd2(p.y25.net)}, ${p.y25.mo}/12 profitable)`;
  }
  $('#moChartSub').textContent = subLbl;
  const items = Object.keys(mObj || {}).sort().map((k, idx) => ({
    lbl: moNames[idx] || k.slice(4),
    val: mObj[k].net_usd ?? mObj[k].net ?? 0,
    title: `${k.slice(0,4)}-${k.slice(4)} (${mObj[k].trades ?? mObj[k].t} trades, WR ${mObj[k].wr}%)`
  }));
  $('#monthlyChart').innerHTML = svgBarChart(items);

  // Engine breakdown + Adaptive Long/Short flip (switches cleanly between Champion & HiWR)
  const ch = (state.champPreset === 'hiwr') ? dd.hiwr : dd.champion;
  const engRows = Object.entries(ch.by_engine).sort((a, b) => b[1].net_usd - a[1].net_usd);
  const maxEng = Math.max(...engRows.map(x => x[1].net_usd));
  const y25Tot = ch.y25.long.t + ch.y25.short.t;
  const b26Tot = ch.b26.long.t + ch.b26.short.t;
  $('#engineBreakdown').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;">
      ${engRows.map(([k, v]) => `
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;">
            <strong>${k.replace('A4_','')}</strong>
            <span class="num"><strong class="pos">${fmtUsd2(v.net_usd)}</strong> &middot; ${v.trades}t &middot; WR ${v.wr}% &middot; PF ${v.pf.toFixed(2)}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${(100*v.net_usd/maxEng).toFixed(1)}%;background:linear-gradient(90deg,var(--gold),var(--green));"></div></div>
        </div>
      `).join('')}
    </div>
    <div class="sec-lbl">Adaptive Long vs Short Regime Flip (${ch.name})</div>
    <table class="mini-tbl">
      <thead><tr><th>Year &amp; Side</th><th>Trades</th><th>Share</th><th>Win %</th><th>PF</th><th>Net USD</th></tr></thead>
      <tbody>
        <tr><td>2025 Bull OOS — Long</td><td class="num">${ch.y25.long.t}</td><td class="num">${(100*ch.y25.long.t/y25Tot).toFixed(1)}%</td><td class="num">${ch.y25.long.wr}%</td><td class="num pos">${ch.y25.long.pf}</td><td class="num pos">${fmtUsd(ch.y25.long.net)}</td></tr>
        <tr><td>2025 Bull OOS — Short</td><td class="num">${ch.y25.short.t}</td><td class="num">${(100*ch.y25.short.t/y25Tot).toFixed(1)}%</td><td class="num">${ch.y25.short.wr}%</td><td class="num pos">${ch.y25.short.pf}</td><td class="num pos">${fmtUsd(ch.y25.short.net)}</td></tr>
        <tr><td>2026 Chop/Bear — Long</td><td class="num">${ch.b26.long.t}</td><td class="num">${(100*ch.b26.long.t/b26Tot).toFixed(1)}%</td><td class="num">${ch.b26.long.wr}%</td><td class="num pos">${ch.b26.long.pf}</td><td class="num pos">${fmtUsd(ch.b26.long.net)}</td></tr>
        <tr><td>2026 Chop/Bear — Short</td><td class="num">${ch.b26.short.t}</td><td class="num">${(100*ch.b26.short.t/b26Tot).toFixed(1)}%</td><td class="num">${ch.b26.short.wr}%</td><td class="num pos">${ch.b26.short.pf}</td><td class="num pos">${fmtUsd(ch.b26.short.net)}</td></tr>
      </tbody>
    </table>
    <div style="margin-top:10px;font-size:11.5px;color:var(--text-soft);">
      <strong>Independent Tickspire Pine v6 Verification (377,670 M1 bars):</strong> <span class="num pos">${dd.pine_verification.trades} trades &middot; WR ${dd.pine_verification.wr}% &middot; PF ${dd.pine_verification.pf} &middot; ${fmtUsd2(dd.pine_verification.net)} &middot; WD -$200.00 &middot; 0 warnings</span>
    </div>
  `;

  // Real-Tick Part A (updates for Champion vs HiWR!)
  const rtA = (state.champPreset === 'hiwr') ? dd.real_ticks.part_a_hiwr : dd.real_ticks.part_a_champ;
  const rtLabels = {
    M1_Engine_BaseCost: 'M1 Engine Baseline (BaseCost)',
    RealTick_MeanSpread_RawBroker: 'Real Tick Mean Spread (Raw Broker)',
    RealTick_MeanSpread_ECN: 'Real Tick Mean Spread (ECN $0.70)',
    RealTick_MeanSpread_ECN_HeavySlip: 'Real Tick Mean + Heavy Slip ($0.10)',
    RealTick_MaxSpread_WorstTickECN: 'Brutal Worst-Tick-of-Min Spread',
    M1_Engine_Stress2x: 'M1 Engine 2x Stress Cost',
  };
  $('#rtPartATable').innerHTML = `
    <table class="mini-tbl">
      <thead><tr><th>2026 Scenario (332k M1 Bars)</th><th>Trades</th><th>WR</th><th>PF</th><th>Net $</th><th>DD</th><th>WD</th></tr></thead>
      <tbody>
        ${Object.entries(rtLabels).map(([k, lbl]) => {
          const r = rtA[k];
          return `<tr>
            <td>${k.includes('MeanSpread_ECN') && !k.includes('Heavy') ? '<strong class="gold">' + lbl + '</strong>' : lbl}</td>
            <td class="num">${r.t}</td><td class="num">${r.wr.toFixed(1)}%</td>
            <td class="num ${clsPf(r.pf)}"><strong>${r.pf.toFixed(3)}</strong></td>
            <td class="num pos"><strong>${fmtUsd(r.net)}</strong></td>
            <td class="num">${r.dd.toFixed(1)}%</td><td class="num">${fmtUsd(r.wd)}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
  `;

  // Real-Tick Part B (Latency)
  const rtB = dd.real_ticks.part_b_ecn;
  const m1b = dd.real_ticks.part_b_m1_base;
  $('#rtPartBTable').innerHTML = `
    <table class="mini-tbl">
      <thead><tr><th>Latency (5 Regime Weeks)</th><th>Trades</th><th>WR</th><th>PF</th><th>Net $</th><th>Lat Slip</th><th>SL Overrun</th><th>WD</th></tr></thead>
      <tbody>
        <tr style="opacity:0.8;"><td><em>M1 Engine Baseline</em></td><td class="num">${m1b.trades}</td><td class="num">${m1b.wr}%</td><td class="num">${m1b.pf}</td><td class="num pos">${fmtUsd(m1b.net_usd)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>
        ${['0ms','250ms','500ms','1000ms'].map(k => {
          const r = rtB[k];
          return `<tr>
            <td><strong>Raw MT5 Ticks @ ${k}</strong></td>
            <td class="num">${r.trades}</td><td class="num">${r.win_rate.toFixed(1)}%</td>
            <td class="num pos"><strong>${r.profit_factor.toFixed(3)}</strong></td>
            <td class="num pos"><strong>${fmtUsd(r.net_usd)}</strong></td>
            <td class="num">+$${r.mean_latency_slip_usd.toFixed(3)}</td>
            <td class="num">$${r.mean_sl_overrun_usd.toFixed(3)}</td>
            <td class="num">${fmtUsd(r.worst_day_usd)}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    <div style="margin-top:10px;font-size:11.5px;color:var(--text-soft);">
      5-Week Regime Split (0ms ECN): Jan Boom <span class="num pos">+$1,108</span> &middot; Mar Crash <span class="num pos">+$1,335</span> &middot; Jun Breakdown <span class="num pos">+$746</span> &middot; Oct Chop <span class="num neg">-$591</span> &middot; Nov Trend <span class="num pos">+$653</span>.
    </div>
  `;

  // Monte Carlo
  const mcs = [
    ['2026 Base (100k)', ch.mc_base],
    ['2026 Stress 2x (100k)', ch.mc_stress],
    ['2-Year 2025–26 (100k)', ch.mc_2yr],
  ];
  $('#mcSection').innerHTML = `
    <table class="mini-tbl">
      <thead><tr><th>Bootstrap Suite</th><th>P(Profit)</th><th>Net P05 / Med / P95</th><th>DD Med / P95</th><th>DSR (180)</th><th>Perm p</th></tr></thead>
      <tbody>
        ${mcs.map(([lbl, m]) => `<tr>
          <td><strong>${lbl}</strong></td>
          <td class="num pos"><strong>${(m.mc_prob_profitable * 100).toFixed(2)}%</strong></td>
          <td class="num">${fmtUsd(m.mc_net_p05)} / <strong>${fmtUsd(m.mc_net_median)}</strong> / ${fmtUsd(m.mc_net_p95)}</td>
          <td class="num">${m.mc_dd_pct_median.toFixed(1)}% / <span class="${m.mc_dd_pct_p95 > 35 ? 'neg' : 'gold'}">${m.mc_dd_pct_p95.toFixed(1)}%</span></td>
          <td class="num ${m.dsr_n160 >= 0.7 ? 'pos' : 'gold'}">${m.dsr_n160.toFixed(3)}</td>
          <td class="num pos">${m.perm_pval_10k.toFixed(4)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
    <div style="margin-top:12px;font-size:12px;color:var(--text-soft);">
      <strong>Key Takeaways:</strong> P(DD &lt; 20%) = <span class="num gold">75.0%</span> in 2026 Base. Deflated Sharpe Ratio across 180 tested trials reaches <span class="num pos">0.931</span> over 2025–2026 with permutation p-value <span class="num pos">0.0000</span>.
    </div>
  `;

  // 13-Point Parameter Plateau (always references Champion nominal sweep)
  $('#plateauTable').innerHTML = `
    <div style="max-height:260px;overflow-y:auto;">
      <table class="mini-tbl">
        <thead><tr><th>Perturbation</th><th>2026 PF</th><th>Net $</th><th>DD</th><th>Stress PF</th><th>2025 PF</th><th>2024 PF</th></tr></thead>
        <tbody>
          ${dd.champion.plateau.map(r => `<tr>
            <td>${r.perturbation.startsWith('Nominal') ? '<strong class="gold">' + r.perturbation + '</strong>' : r.perturbation}</td>
            <td class="num pos">${r.pf.toFixed(3)}</td>
            <td class="num pos">${fmtUsd(r.net)}</td>
            <td class="num ${r.dd <= 18 ? 'pos' : 'neg'}">${r.dd.toFixed(1)}%</td>
            <td class="num ${clsPf(r.stress_pf)}">${r.stress_pf.toFixed(3)}</td>
            <td class="num pos">${r.y25_pf.toFixed(3)}</td>
            <td class="num pos">${r.y24_pf.toFixed(3)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
}

$$('#presetToggle button').forEach(b => b.addEventListener('click', () => {
  state.champPreset = b.dataset.preset;
  $$('#presetToggle button').forEach(x => x.classList.toggle('active', x === b));
  renderChampionDeepDive();
}));
$$('#moSeriesToggle button').forEach(b => b.addEventListener('click', () => {
  state.moSeries = b.dataset.ser;
  $$('#moSeriesToggle button').forEach(x => x.classList.toggle('active', x === b));
  renderChampionDeepDive();
}));

// ── VIEW 4: 2026 MARKET & YOUTUBE AUDIT ──────────────────────────────────────
function renderMarketAndYoutube() {
  const mk = DATA.market_2026;
  const moLbl = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  $('#mktRetChart').innerHTML = svgBarChart(mk.map((m, i) => ({ lbl: moLbl[i], val: m.ret_pct, title: `${m.month}: $${m.open} → $${m.close}` })), { pct: true });

  // Dual metric SVG: Volatility (bars) + Spread (gold line)
  const w = 620, h = 215, padL = 44, padR = 44, padT = 22, padB = 30;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxVol = 4.6, maxSp = 0.26;
  const step = plotW / mk.length;
  const bw = step * 0.55;
  let volBars = '', spPts = [], spDots = '';
  mk.forEach((m, i) => {
    const cx = padL + i * step + step / 2;
    const vh = (m.avg_1m_rng / maxVol) * plotH;
    const vy = padT + plotH - vh;
    volBars += `<rect x="${(cx - bw/2).toFixed(1)}" y="${vy.toFixed(1)}" width="${bw.toFixed(1)}" height="${vh.toFixed(1)}" rx="3" fill="var(--blue)" opacity="0.45"><title>${m.month} Avg 1m Range: $${m.avg_1m_rng}</title></rect>`;
    volBars += `<text x="${cx.toFixed(1)}" y="${h - 9}" text-anchor="middle" font-size="10.5" font-family="var(--mono)" fill="var(--text-muted)">${moLbl[i]}</text>`;
    const sy = padT + plotH - (m.avg_spread_usd / maxSp) * plotH;
    spPts.push(`${cx.toFixed(1)},${sy.toFixed(1)}`);
    spDots += `<circle cx="${cx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4" fill="var(--gold)"><title>${m.month} Avg Spread: $${m.avg_spread_usd.toFixed(3)}</title></circle>`;
  });
  $('#mktVolSpChart').innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;">
    ${volBars}
    <polyline points="${spPts.join(' ')}" fill="none" stroke="var(--gold)" stroke-width="2.5" />
    ${spDots}
    <text x="${padL}" y="13" font-size="10.5" fill="var(--blue)" font-weight="600">&#9632; Avg 1m Range ($)</text>
    <text x="${w - padR}" y="13" text-anchor="end" font-size="10.5" fill="var(--gold)" font-weight="600">&#9679; Avg Spread ($)</text>
  </svg>`;

  // YouTube Debunk horizontal bar comparison vs Champion
  const champ = DATA.strategies.find(s => s.badge === 'CHAMPION #1');
  const ytAll = DATA.strategies.filter(s => s.track === 'YouTube Audit').sort((a, b) => b.b26.net - a.b26.net);
  const picks = [champ, ytAll[0], ytAll[2], ytAll[3], ytAll[14], ytAll[20], ytAll[27], ytAll[29], ytAll[30], ytAll[31], ytAll[32]].filter(Boolean);
  const maxAbs = Math.max(...picks.map(x => Math.abs(x.b26.net)));
  $('#ytDebunkChart').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:9px;">
      ${picks.map(s => {
        const pct = (100 * Math.abs(s.b26.net) / maxAbs).toFixed(1);
        const isC = s.badge === 'CHAMPION #1';
        return `<div style="display:grid;grid-template-columns:250px 1fr 170px;align-items:center;gap:12px;cursor:pointer;padding:4px 6px;border-radius:7px;" onclick="openDrawer('${s.id}')" onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background='transparent'">
          <div style="font-size:12.5px;${isC ? 'font-weight:700;color:var(--gold);' : ''}">${isC ? '&#9733; ' : ''}${s.name}</div>
          <div class="bar-track" style="height:10px;"><div class="bar-fill" style="width:${pct}%;background:${isC ? 'var(--gold)' : s.b26.net >= 0 ? 'var(--green)' : 'var(--red)'};"></div></div>
          <div class="num" style="text-align:right;font-size:12px;"><strong class="${clsPn(s.b26.net)}">${fmtUsd(s.b26.net)}</strong> <span class="muted">DD ${s.b26.dd.toFixed(0)}%</span></div>
        </div>`;
      }).join('')}
    </div>
  `;
}

// ── SLIDE-OVER INSPECTOR DRAWER ──────────────────────────────────────────────
window.openDrawer = function(id) {
  const s = DATA.strategies.find(x => x.id === id);
  if (!s) return;
  const b = s.b26;
  $('#drBadges').innerHTML = `${s.badge ? `<span class="badge b-gold">${s.badge}</span>` : ''} ${trackBadge(s.track)} ${tfBadge(s.tf)} <span class="badge b-gray num">Rank #${s.rank}</span>`;
  $('#drTitle').textContent = s.name;
  $('#drSub').textContent = `Execution: ${s.tf}  |  Context: ${s.htf}`;

  const chip = (ok, txt) => `<span class="badge ${ok ? 'b-green' : 'b-red'}">${ok ? '&#10003;' : '&times;'} ${txt}</span>`;
  const benchRows = [
    ['2026 Base', s.b26],
    ['2026 Stress (2x)', s.s26],
    ['2026 H1 (Jan–Jun)', s.h1],
    ['2026 H2 (Jul–Dec)', s.h2],
    ['2025 OOS (Base)', s.y25],
    ['2024 OOS (Base)', s.y24],
  ].filter(r => r[1]);

  let moHtml = '';
  if (b.monthly) {
    const moLbl = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const items = Object.keys(b.monthly).sort().map((k, i) => ({
      lbl: moLbl[i] || k.slice(4),
      val: b.monthly[k].net,
      title: `${k}: ${b.monthly[k].t} trades, WR ${b.monthly[k].wr}%, PF ${b.monthly[k].pf}`
    }));
    moHtml = `<div class="sec-lbl">2026 Monthly P&amp;L Breakdown (${b.mo}/${b.mt} Profitable)</div><div class="card" style="padding:10px;">${svgBarChart(items, { width: 510, height: 175 })}</div>`;
  }

  let sideHtml = '';
  if (b.long || b.short) {
    sideHtml = `
      <div class="sec-lbl">Directional Symmetry &amp; Exit Profile (2026 Base)</div>
      <div class="grid-2" style="gap:10px;margin-bottom:8px;">
        <div class="card" style="padding:10px 12px;">
          <div class="card-sub">Longs</div>
          <div class="num ${clsPn(b.long?.net||0)}" style="font-size:15px;font-weight:700;">${b.long ? fmtUsd(b.long.net) : '—'}</div>
          <div class="card-sub num">${b.long ? `${b.long.t}t · WR ${b.long.wr}% · PF ${b.long.pf}` : '—'}</div>
        </div>
        <div class="card" style="padding:10px 12px;">
          <div class="card-sub">Shorts</div>
          <div class="num ${clsPn(b.short?.net||0)}" style="font-size:15px;font-weight:700;">${b.short ? fmtUsd(b.short.net) : '—'}</div>
          <div class="card-sub num">${b.short ? `${b.short.t}t · WR ${b.short.wr}% · PF ${b.short.pf}` : '—'}</div>
        </div>
      </div>
      ${b.exits ? `<div class="card-sub num">Exits: ${Object.entries(b.exits).map(([k,v]) => `${k}: ${v}`).join(' &middot; ')}</div>` : ''}
    `;
  }

  $('#drBody').innerHTML = `
    <div class="callout" style="margin-bottom:12px;">${s.desc}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">
      ${chip(s.flags.freq, '>= 2.0/day (' + b.tpd + ')')}
      ${chip(s.flags.cap, 'Daily Cap <= $200 (' + fmtUsd(b.wd) + ')')}
      ${chip(s.flags.stress, 'Stress 2x PF >= 1.15')}
      ${chip(s.flags.yr3, '3-Year Profitable')}
    </div>
    <div class="sec-lbl">Multi-Period &amp; Cost Stress Performance</div>
    <table class="mini-tbl">
      <thead><tr><th>Benchmark</th><th>T/d</th><th>WR</th><th>PF</th><th>Net $</th><th>DD</th><th>Sh</th></tr></thead>
      <tbody>
        ${benchRows.map(([lbl, r]) => `<tr>
          <td><strong>${lbl}</strong></td>
          <td class="num">${r.tpd.toFixed(2)}</td>
          <td class="num">${r.wr.toFixed(1)}%</td>
          <td class="num ${clsPf(r.pf)}"><strong>${fmtPf(r.pf)}</strong></td>
          <td class="num ${clsPn(r.net)}"><strong>${fmtUsd(r.net)}</strong></td>
          <td class="num ${r.dd <= 15 ? 'pos' : r.dd > 35 ? 'neg' : ''}">${r.dd.toFixed(1)}%</td>
          <td class="num">${r.sh.toFixed(2)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
    ${moHtml}
    ${sideHtml}
  `;

  $('#drawerBackdrop').classList.add('open');
  $('#strategyDrawer').classList.add('open');
};

function closeDrawer() {
  $('#drawerBackdrop').classList.remove('open');
  $('#strategyDrawer').classList.remove('open');
}
$('#drawerClose').addEventListener('click', closeDrawer);
$('#drawerBackdrop').addEventListener('click', closeDrawer);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

// ── Initial Render ───────────────────────────────────────────────────────────
renderLbSummary();
renderLeaderboard();
renderTimeframeCards();
renderHeatmap();
renderTfStrategyList('Multi-TF');
renderChampionDeepDive();
renderMarketAndYoutube();
</script>
</body>
</html>
"""


def main():
    payload = collect_all_data()
    json_str = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    # Safely escape </script> if any string contains it
    json_str = json_str.replace("</", "<\\/")
    html = HTML_TEMPLATE.replace("__DASHBOARD_DATA__", json_str)
    OUT_HTML.write_text(html, encoding="utf-8")
    print(f"Built {OUT_HTML} ({len(html) / 1024:.1f} KB, {payload['total_strategies']} strategies embedded)")


if __name__ == "__main__":
    main()
