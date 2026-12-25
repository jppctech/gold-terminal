"""Final Colab T4 GPU Certification for XAUUSD 2026 Champion (`C4_Quad_Online20D_RR22_BE13`) & Finalists.

Runs on Colab CUDA GPU:
  1. Exact 2024, 2025, 2026 H1, 2026 H2, 2026 Base, 2026 Stress (2x), and all 12 monthly 2026 breakdowns
     for our Champion (`C4_Quad_Online20D_RR22_BE13`), HiWR Sister (`C4_Quad_Online20D_RR20_BE10`),
     Core5 Max-Return (`C5_Core5_Online20D_RR22_BE13`), and Multi-Asset (`M6_Core5_Plus_FV15m_RR22_BE13`).
  2. Clean 12-Fold Expanding Walk-Forward PyTorch 1D-CNN + Tabular Meta-Labeling test specifically on
     the clean Core-4 universe (`0,1,2,3`, Online20D + RR2.2/BE1.3) to verify whether ML adds genuine OOS value
     above the pure-rule Champion or if pure-rule wins cleanly.
  3. 100,000-Path 5-Day Block-Bootstrap Monte Carlo on GPU (both 2026 Base AND 2026 Stress 2x!).
  4. 20,000-Iteration Sign-Permutation Test on GPU + PSR + DSR (penalized for N=180 trials).
  5. 13-Point Parameter Perturbation Plateau Audit around `C4_Quad_Online20D_RR22_BE13` + CPCV PBO.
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
from scipy import stats
import torch
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent if "__file__" in globals() else Path("/content")
for p in [HERE, Path("/content"), Path.cwd()]:
    if (p / "engine.py").exists():
        sys.path.insert(0, str(p))
        break

import engine as E
import colab_gpu_pipeline as CGP

UTC = dt.timezone.utc


def ts(y: int, m: int, d: int) -> int:
    return int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())


def get_daily_and_trades(
    data: E.MarketData,
    sigs: list[dict[str, Any]],
    start_ts: int,
    end_ts: int,
    cost: E.CostModel,
) -> tuple[dict[str, Any], np.ndarray, np.ndarray]:
    r = E.simulate_signals(data, sigs, start_ts, end_ts, cost)
    m_span = (data.time >= start_ts) & (data.time < end_ts)
    u_days, cnts = np.unique(data.day_id[m_span], return_counts=True)
    real_days = [int(d) for d, c in zip(u_days, cnts) if int(c) >= 300]
    day_map = {d: i for i, d in enumerate(real_days)}
    dp = np.zeros(len(real_days), dtype=np.float64)
    tp = np.array([tr.pnl_usd for tr in r["trade_list"]], dtype=np.float64)
    for tr in r["trade_list"]:
        if tr.day_id in day_map:
            dp[day_map[tr.day_id]] += tr.pnl_usd
    return r, dp, tp


def main():
    t0 = time.perf_counter()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print("=" * 115)
    print(f"FINAL CHAMPION GPU CERTIFICATION | Device: {device} ({gpu_name})")
    print("=" * 115)

    data, b = CGP.load_bundle()
    t26s, t26e = ts(2026, 1, 1), ts(2027, 1, 1)
    t26m = ts(2026, 7, 1)
    t25s, t25e = ts(2025, 1, 1), ts(2026, 1, 1)
    t24s, t24e = ts(2024, 1, 1), ts(2025, 1, 1)

    finalists = {
        "CHAMP_C4_Quad_Online20D_RR22_BE13": dict(
            engine_ids=(0, 1, 2, 3), online_20d=True, dz_th=0.08,
            fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5,
        ),
        "SISTER_C4_Quad_Online20D_RR20_BE10": dict(
            engine_ids=(0, 1, 2, 3), online_20d=True, dz_th=0.08,
            fixed_rr=2.0, fixed_be=1.0, sl_cap_trend=10.5,
        ),
        "RUNNER_C5_Core5_Online20D_RR22_BE13": dict(
            engine_ids=(0, 1, 2, 3, 5), online_20d=True, dz_th=0.08,
            fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, a2_native_exits=False,
        ),
        "MULTI_M6_Core5_FV15m_RR22_BE13": dict(
            engine_ids=(0, 1, 2, 3, 5, 9), online_20d=True, dz_th=0.08,
            fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, sl_cap_cross=10.5,
            rr_cross=2.4, be_cross=1.3, a2_native_exits=False,
        ),
    }

    cert_summary: dict[str, Any] = {}
    for fname, kw in finalists.items():
        sigs = CGP.build_fusion_signals(b, **kw)
        suite = E.evaluate_suite(data, sigs, fname)
        r26_b, dp26_b, tp26_b = get_daily_and_trades(data, sigs, t26s, t26e, E.BASE_COST)
        r26_s, dp26_s, tp26_s = get_daily_and_trades(data, sigs, t26s, t26e, E.STRESS_COST)
        r25_b, dp25_b, tp25_b = get_daily_and_trades(data, sigs, t25s, t25e, E.BASE_COST)
        r24_b, dp24_b, tp24_b = get_daily_and_trades(data, sigs, t24s, t24e, E.BASE_COST)

        # Engine breakdown on 2026 Base
        by_eng: dict[str, dict[str, Any]] = {}
        for tr in r26_b["trade_list"]:
            d = by_eng.setdefault(tr.tag, {"trades": 0, "wins": 0, "net_usd": 0.0, "gross_win": 0.0, "gross_loss": 0.0})
            d["trades"] += 1
            d["net_usd"] += tr.pnl_usd
            if tr.pnl_usd > 0:
                d["wins"] += 1
                d["gross_win"] += tr.pnl_usd
            else:
                d["gross_loss"] += abs(tr.pnl_usd)
        for tg, d in by_eng.items():
            d["wr"] = round(100.0 * d["wins"] / d["trades"], 1)
            d["pf"] = round(d["gross_win"] / d["gross_loss"], 2) if d["gross_loss"] > 0 else 99.0
            d["net_usd"] = round(d["net_usd"], 2)
            del d["gross_win"], d["gross_loss"]

        # 100,000-Path GPU Block-Bootstrap Monte Carlo (Base + Stress + Combined 2025-2026!)
        mc_base = CGP.gpu_monte_carlo_and_stats(dp26_b, tp26_b, device=device, n_paths=100000, block_len=5, n_trials_deflation=180)
        mc_stress = CGP.gpu_monte_carlo_and_stats(dp26_s, tp26_s, device=device, n_paths=100000, block_len=5, n_trials_deflation=180)
        dp_2yr = np.concatenate([dp25_b, dp26_b])
        tp_2yr = np.concatenate([tp25_b, tp26_b])
        mc_2yr = CGP.gpu_monte_carlo_and_stats(dp_2yr, tp_2yr, device=device, n_paths=100000, block_len=5, n_trials_deflation=180)

        # Clean summary (drop raw trade_list)
        r25_monthly = r25_b["monthly"]
        r26_stress_monthly = r26_s["monthly"]
        suite["2025_monthly"] = r25_monthly
        suite["2026_stress_monthly"] = r26_stress_monthly
        suite["2026_by_engine"] = by_eng
        suite["mc_100k_2026_base"] = mc_base
        suite["mc_100k_2026_stress"] = mc_stress
        suite["mc_100k_2yr_2025_2026"] = mc_2yr
        cert_summary[fname] = suite

        b26 = suite["2026_base"]
        s26 = suite["2026_stress"]
        b25 = suite["2025_base"]
        b24 = suite["2024_base"]
        print(f"\n=== {fname} ===")
        print(f"  2026 Base   : T={b26['trades']} ({b26['trades_per_day']:.2f}/d) | %d>=1={b26['pct_days_ge_1']}% %d>=2={b26['pct_days_ge_2']}% | "
              f"WR={b26['win_rate']}% | PF={b26['profit_factor']} | Net=${b26['net_usd']:+.2f} ({b26['return_pct']:+.1f}%) | "
              f"MaxDD={b26['max_dd_pct']}% (${b26['max_dd_usd']:.0f}) | Sh={b26['sharpe_daily']} | Mo={b26['profitable_months']}/12 | "
              f"WD=${b26['worst_day_usd']:.2f} | MaxCL={b26['max_consec_losses']}")
        print(f"  2026 Stress : T={s26['trades']} ({s26['trades_per_day']:.2f}/d) | WR={s26['win_rate']}% | PF={s26['profit_factor']} | "
              f"Net=${s26['net_usd']:+.2f} | MaxDD={s26['max_dd_pct']}% | Sh={s26['sharpe_daily']} | Mo={s26['profitable_months']}/12 | WD=${s26['worst_day_usd']:.2f}")
        print(f"  2026 H1/H2  : H1=${suite['2026_h1']['net_usd']:+.0f} (PF {suite['2026_h1']['profit_factor']}, DD {suite['2026_h1']['max_dd_pct']}%) | "
              f"H2=${suite['2026_h2']['net_usd']:+.0f} (PF {suite['2026_h2']['profit_factor']}, DD {suite['2026_h2']['max_dd_pct']}%)")
        print(f"  2025 / 2024 : 2025 PF={b25['profit_factor']} (${b25['net_usd']:+.0f}, DD {b25['max_dd_pct']}%, {r25_b['profitable_months']}/12 mo) | "
              f"2024 PF={b24['profit_factor']} (${b24['net_usd']:+.0f}, DD {b24['max_dd_pct']}%)")
        print(f"  Long/Short  : Long={b26['long']} | Short={b26['short']} | Exits={b26['exits']}")
        print(f"  By Engine   : {by_eng}")
        ms = [f"{m[4:]}:${b26['monthly'][m]['net_usd']:+5.0f}({b26['monthly'][m]['trades']}t,{b26['monthly'][m]['wr']:.0f}%)" for m in sorted(b26["monthly"])]
        print("  2026 H1 Mo  : " + " | ".join(ms[:6]))
        print("  2026 H2 Mo  : " + " | ".join(ms[6:]))
        print(f"  MC100k Base : MedNet=${mc_base['mc_net_median']:+.0f} (P05=${mc_base['mc_net_p05']:+.0f}) | "
              f"DD Med={mc_base['mc_dd_pct_median']}% P95={mc_base['mc_dd_pct_p95']}% P99={mc_base['mc_dd_pct_p99']}% | "
              f"P(DD<15%)={mc_base['mc_prob_dd_lt_15']*100:.1f}% P(DD<20%)={mc_base['mc_prob_dd_lt_20']*100:.1f}% P(Prof)={mc_base['mc_prob_profitable']*100:.2f}% | "
              f"PSR={mc_base['psr_vs_zero']:.5f} DSR(180)={mc_base['dsr_n160']:.4f} PermP={mc_base['perm_pval_10k']:.5f}")
        print(f"  MC100k Strs : MedNet=${mc_stress['mc_net_median']:+.0f} (P05=${mc_stress['mc_net_p05']:+.0f}) | "
              f"DD Med={mc_stress['mc_dd_pct_median']}% P95={mc_stress['mc_dd_pct_p95']}% | P(Prof)={mc_stress['mc_prob_profitable']*100:.2f}%")
        print(f"  MC100k 2Yr  : 2-Yr Sharpe={mc_2yr['obs_sharpe_ann']} | PSR={mc_2yr['psr_vs_zero']:.5f} | DSR(180)={mc_2yr['dsr_n160']:.4f} | PermP={mc_2yr['perm_pval_10k']:.5f}")

    # ── 2. Clean Core-4 Walk-Forward PyTorch 1D-CNN Test (No Noisy Superset!) ─
    print("\n" + "=" * 115)
    print("CLEAN CORE-4 WALK-FORWARD PYTORCH 1D-CNN + TABULAR META-LABELING TEST (12 OOS FOLDS, 48H PURGE)")
    print("=" * 115)
    sig_eng = b["sig_eng"]
    sig_time = b["sig_time"]
    sig_sl = b["sig_sl"]
    y_r = b["y_r_22be13"].astype(np.float64)
    y_exit = b["y_exit_time"]
    X_tab = b["X_tab"].astype(np.float32)
    X_seq = b["X_seq"].astype(np.float32)

    # Strictly Core-4 engines (0,1,2,3)
    in_c4 = np.isin(sig_eng, (0, 1, 2, 3)) & (sig_sl <= 11.0)
    valid_lbl = np.isfinite(y_r)
    n_sig = len(sig_eng)
    pct_cnn = np.full(n_sig, np.nan, dtype=np.float64)
    purge_sec = 48 * 3600
    c4_folds = []

    def to_pct(vals: np.ndarray, ref: np.ndarray) -> np.ndarray:
        rs = np.sort(ref)
        return np.searchsorted(rs, vals, side="right") / max(1, len(rs))

    for mo in range(1, 13):
        fs = ts(2026, mo, 1)
        fe = ts(2026, mo + 1, 1) if mo < 12 else ts(2027, 1, 1)
        te_idx = np.flatnonzero(in_c4 & (sig_time >= fs) & (sig_time < fe))
        tr_idx = np.flatnonzero(in_c4 & valid_lbl & (y_exit < fs - purge_sec))
        split_pt = int(len(tr_idx) * 0.85)
        va_start_t = int(sig_time[tr_idx[split_pt]])
        fit_idx = tr_idx[y_exit[tr_idx] < va_start_t - purge_sec]
        va_idx = tr_idx[split_pt:]

        scaler = StandardScaler()
        Xt_fit = np.clip(scaler.fit_transform(X_tab[fit_idx]), -6.0, 6.0).astype(np.float32)
        Xt_va = np.clip(scaler.transform(X_tab[va_idx]), -6.0, 6.0).astype(np.float32)
        Xt_te = np.clip(scaler.transform(X_tab[te_idx]), -6.0, 6.0).astype(np.float32)

        yb_fit = (y_r[fit_idx] > 0.0).astype(np.float32)
        yb_va = (y_r[va_idx] > 0.0).astype(np.float32)

        p_va, p_te = CGP.train_pytorch_fold(
            Xt_fit, X_seq[fit_idx], yb_fit, y_r[fit_idx].astype(np.float32),
            Xt_va, X_seq[va_idx], yb_va, y_r[va_idx].astype(np.float32),
            Xt_te, X_seq[te_idx],
            device=device,
            seeds=(11, 29, 47, 73, 101),  # 5-seed ensemble on T4 GPU
        )
        pct_cnn[te_idx] = to_pct(p_te, p_va)
        te_ok = np.isfinite(y_r[te_idx])
        ic = float(stats.spearmanr(p_te[te_ok], y_r[te_idx][te_ok]).statistic) if np.sum(te_ok) > 15 else 0.0
        c4_folds.append({"month": 202600 + mo, "fit_n": int(len(fit_idx)), "test_n": int(len(te_idx)), "oos_ic": round(ic, 4)})
        print(f"  C4 Fold {202600+mo}: fit={len(fit_idx):4d} te={len(te_idx):3d} | 5-Seed CNN OOS IC = {ic:+.4f}")

    c4_ml_rows = []
    for label, cut in [("C4_PureRule_NoML", 0.0), ("C4_CNN_KeepTop85", 0.15), ("C4_CNN_KeepTop75", 0.25), ("C4_CNN_KeepTop65", 0.35)]:
        allow = None if cut == 0.0 else (np.isfinite(pct_cnn) & (pct_cnn >= cut))
        sigs = CGP.build_fusion_signals(
            b, engine_ids=(0, 1, 2, 3), online_20d=True, dz_th=0.08,
            fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=10.5, allow_mask=allow,
        )
        rb = E.simulate_signals(data, sigs, t26s, t26e, E.BASE_COST)
        rs = E.simulate_signals(data, sigs, t26s, t26e, E.STRESS_COST)
        rh1 = E.simulate_signals(data, sigs, t26s, t26m, E.BASE_COST)
        rh2 = E.simulate_signals(data, sigs, t26m, t26e, E.BASE_COST)
        for d in (rb, rs, rh1, rh2):
            d.pop("trade_list", None)
        c4_ml_rows.append({"name": label, "2026_base": rb, "2026_stress": rs, "2026_h1": rh1, "2026_h2": rh2})
        print(f"  {label:20s} | T/d={rb['trades_per_day']:4.2f} WR={rb['win_rate']:4.1f}% PF={rb['profit_factor']:4.2f} "
              f"Net=${rb['net_usd']:+7.0f} DD={rb['max_dd_pct']:4.1f}% Sh={rb['sharpe_daily']:4.2f} Mo={rb['profitable_months']:2d}/12 | "
              f"STR:PF={rs['profit_factor']:4.2f} ${rs['net_usd']:+6.0f} DD={rs['max_dd_pct']:4.1f}% | H1/H2=${rh1['net_usd']:+6.0f}/${rh2['net_usd']:+5.0f}")

    # ── 3. Comprehensive 13-Point Parameter Plateau Audit + CPCV PBO on Champion ─
    print("\n" + "=" * 115)
    print("13-POINT PARAMETER PLATEAU AUDIT & CPCV PBO AROUND CHAMPION (`C4_Quad_Online20D_RR22_BE13`)")
    print("=" * 115)
    base_kw = finalists["CHAMP_C4_Quad_Online20D_RR22_BE13"]
    plateau_grid = [
        ("Nominal_RR2.2_BE1.3_SL10.5", {}),
        ("SL_Cap_9.0 (-14%)", {"sl_cap_trend": 9.0}),
        ("SL_Cap_9.5 (-10%)", {"sl_cap_trend": 9.5}),
        ("SL_Cap_11.5 (+10%)", {"sl_cap_trend": 11.5}),
        ("SL_Cap_12.0 (+14%)", {"sl_cap_trend": 12.0}),
        ("RR_2.0 (-0.2)", {"fixed_rr": 2.0}),
        ("RR_2.1 (-0.1)", {"fixed_rr": 2.1}),
        ("RR_2.3 (+0.1)", {"fixed_rr": 2.3}),
        ("RR_2.5 (+0.3)", {"fixed_rr": 2.5}),
        ("BE_1.1 (-0.2)", {"fixed_be": 1.1}),
        ("BE_1.5 (+0.2)", {"fixed_be": 1.5}),
        ("DZ_Th_0.06 (-25%)", {"dz_th": 0.06}),
        ("DZ_Th_0.10 (+25%)", {"dz_th": 0.10}),
    ]
    p_rows = []
    m_mat_list = []
    months_26 = [f"2026{m:02d}" for m in range(1, 13)]
    n_pass = 0
    for plbl, ov in plateau_grid:
        kw = dict(base_kw)
        kw.update(ov)
        sigs = CGP.build_fusion_signals(b, **kw)
        ev = E.evaluate_suite(data, sigs, plbl)
        b26, s26, b25, b24 = ev["2026_base"], ev["2026_stress"], ev["2025_base"], ev["2024_base"]
        ok = (b26["profit_factor"] >= 1.25 and s26["profit_factor"] >= 1.18 and b25["profit_factor"] >= 1.12 and b26["trades_per_day"] >= 2.0 and b26["max_dd_pct"] <= 18.0)
        if ok:
            n_pass += 1
        m_mat_list.append([b26["monthly"].get(mk, {}).get("net_usd", 0.0) for mk in months_26])
        p_rows.append({
            "perturbation": plbl, "tpd": b26["trades_per_day"], "wr": b26["win_rate"],
            "pf": b26["profit_factor"], "net": b26["net_usd"], "dd": b26["max_dd_pct"],
            "sharpe": b26["sharpe_daily"], "months": f"{b26['profitable_months']}/12",
            "stress_pf": s26["profit_factor"], "stress_net": s26["net_usd"], "stress_dd": s26["max_dd_pct"],
            "y25_pf": b25["profit_factor"], "y24_pf": b24["profit_factor"], "pass": ok,
        })
        print(f"  {plbl:26s} | T/d={b26['trades_per_day']:4.2f} WR={b26['win_rate']:4.1f}% PF={b26['profit_factor']:4.2f} "
              f"Net=${b26['net_usd']:+7.0f} DD={b26['max_dd_pct']:4.1f}% Sh={b26['sharpe_daily']:4.2f} Mo={b26['profitable_months']:2d}/12 | "
              f"StrPF={s26['profit_factor']:4.2f} 25PF={b25['profit_factor']:4.2f} 24PF={b24['profit_factor']:4.2f} [{'PASS' if ok else 'WARN'}]")

    cpcv_champ = CGP.compute_cpcv_pbo(np.array(m_mat_list, dtype=np.float64))
    print(f"\n  Plateau Pass Rate: {n_pass}/{len(plateau_grid)} | CPCV PBO (13 plateau neighbors x 12 months): PBO={cpcv_champ['pbo']:.4f}")

    payload = {
        "generated_utc": dt.datetime.now(UTC).isoformat(),
        "device": f"{device} ({gpu_name})",
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "finalists": cert_summary,
        "clean_c4_walkforward_cnn": {
            "mean_oos_ic": round(float(np.mean([f["oos_ic"] for f in c4_folds])), 4),
            "folds": c4_folds,
            "models": c4_ml_rows,
        },
        "champion_plateau_13pt": {"passed": n_pass, "total": len(plateau_grid), "rows": p_rows},
        "champion_cpcv_pbo": cpcv_champ,
    }
    out_path = Path("/content/champion_gpu_cert.json") if Path("/content").exists() else (HERE / "results" / "champion_gpu_cert.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\n[DONE] Saved {out_path} ({out_path.stat().st_size:,} bytes) in {time.perf_counter() - t0:.2f}s!")


if __name__ == "__main__":
    main()
