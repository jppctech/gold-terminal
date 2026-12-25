"""Google Colab L4 GPU Grand Fusion, 12-Fold Walk-Forward Meta-Labeling & 50,000-Path Monte Carlo Pipeline.

Designed to run strictly zero-leakage on Colab L4/T4 GPU using `colab_fusion_bundle.npz` and `engine.py`.
Outputs `colab_gpu_results.json` with full metrics across 2024, 2025, 2026 H1, 2026 H2, 2026 Base,
2026 Stress (2x), 12 monthly 2026 breakdowns, 50k GPU Monte Carlo, DSR/PSR/PBO, and plateau checks.
"""
from __future__ import annotations

import datetime as dt
import itertools
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from scipy import stats

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, TensorDataset

from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

try:
    import lightgbm as lgb
    HAS_LGB = True
except ImportError:
    HAS_LGB = False

# Allow running either from Colab /content (Jupyter kernel has no __file__) or locally
HERE = Path(__file__).resolve().parent if "__file__" in globals() else Path("/content")
for p in [HERE, Path("/content"), Path.cwd()]:
    if (p / "engine.py").exists():
        sys.path.insert(0, str(p))
        break

import engine as E

UTC = dt.timezone.utc


def ts(y: int, m: int, d: int) -> int:
    return int(dt.datetime(y, m, d, tzinfo=UTC).timestamp())


def load_bundle() -> tuple[E.MarketData, dict[str, np.ndarray]]:
    # Auto-reassemble chunked upload on Colab if needed
    colab_out = Path("/content/colab_fusion_bundle.npz")
    if Path("/content/_bundle_p0.bin").exists() and not colab_out.exists():
        parts = sorted(Path("/content").glob("_bundle_p*.bin"), key=lambda p: int(p.stem.split("_p")[-1]))
        colab_out.write_bytes(b"".join(p.read_bytes() for p in parts))
        print(f"[Load] Reassembled {len(parts)} chunks -> {colab_out} ({colab_out.stat().st_size:,} bytes)")
    candidates = [
        colab_out,
        HERE / "data" / "colab_fusion_bundle.npz",
        Path("colab_fusion_bundle.npz"),
    ]
    bpath = next((p for p in candidates if p.exists()), None)
    if bpath is None:
        raise FileNotFoundError("Could not find colab_fusion_bundle.npz!")
    print(f"[Load] Reading {bpath} ({bpath.stat().st_size / 1e6:.2f} MB)...")
    z = np.load(bpath, allow_pickle=False)
    data = E.MarketData(
        time=z["m1_time"],
        open=z["m1_open"],
        high=z["m1_high"],
        low=z["m1_low"],
        close=z["m1_close"],
        tv=z["m1_tv"],
        spread_usd=z["m1_spread_usd"],
        day_id=z["m1_day_id"],
        min_of_day=z["m1_min_of_day"],
        dow=z["m1_dow"],
        month_key=z["m1_month_key"],
    )
    b = {k: z[k] for k in z.files if not k.startswith("m1_")}
    return data, b


# =============================================================================
# SIGNAL BUILDER FROM ATOMIC BUNDLE (STRICTLY ZERO LOOK-AHEAD)
# =============================================================================

def build_fusion_signals(
    b: dict[str, np.ndarray],
    engine_ids: tuple[int, ...],
    *,
    online_20d: bool = True,
    dz_th: float = 0.08,
    rr_trend: float = 2.5,
    be_trend: float | None = 1.4,
    rr_chop: float = 2.0,
    be_chop: float | None = None,
    fixed_rr: float | None = None,
    fixed_be: float | None = None,
    sl_cap_trend: float = 11.0,
    sl_cap_cross: float = 10.5,
    rr_cross: float = 2.4,
    be_cross: float | None = 1.3,
    rr_mr: float = 2.0,
    be_mr: float | None = 1.0,
    min_sl_sp_ratio: float = 0.0,
    a2_native_exits: bool = True,
    allow_mask: np.ndarray | None = None,
    prob_arr: np.ndarray | None = None,
    prob_rr_hi: float | None = None,
) -> list[dict[str, Any]]:
    """Construct chronological signal dicts from the atomic multi-agent bundle."""
    sig_idx = b["sig_idx"]
    sig_eng = b["sig_eng"]
    sig_side = b["sig_side"]
    sig_sl = b["sig_sl"]
    sig_mh = b["sig_mh"]
    dz20 = b["exact_dz20"]
    ac20 = b["exact_ac20"]
    h4_dir = b["exact_h4_dir"]
    m5_sp = b["exact_m5_sp"]
    eng_names = [str(x) for x in b["engine_names"]]

    eng_set = set(engine_ids)
    n_sig = len(sig_idx)
    sigs: list[dict[str, Any]] = []

    for i in range(n_sig):
        eid = int(sig_eng[i])
        if eid not in eng_set:
            continue
        if allow_mask is not None and not allow_mask[i]:
            continue

        side = int(sig_side[i])
        sd = float(sig_sl[i])
        sp = float(m5_sp[i])
        mh = int(sig_mh[i])

        # Spread-to-stop quality gate (protects low-vol / wide-spread regimes like Oct 2026)
        if min_sl_sp_ratio > 0.0 and (sd / max(sp, 0.05)) < min_sl_sp_ratio:
            continue

        # Engine-group specific causal rules
        if eid == 4:
            # Chop-regime Bollinger MR (counter-trend strictly during chop)
            if sd > sl_cap_trend:
                sd = sl_cap_trend
            d: dict[str, Any] = {
                "idx": int(sig_idx[i]), "side": side,
                "sl_dist": sd, "tp_dist": sd * rr_mr,
                "max_hold": 240, "tag": eng_names[eid],
            }
            if be_mr is not None:
                d["be_trigger_r"] = be_mr
            sigs.append(d)
            continue

        if eid in (9, 10):
            # Cross-Asset sleeves (S5_FV15m, S1_XAG5m)
            if sd > sl_cap_cross:
                # Cap overly wide stops to preserve >=2 bullets/day under 4% ($200) budget
                continue
            d = {
                "idx": int(sig_idx[i]), "side": side,
                "sl_dist": sd, "tp_dist": sd * rr_cross,
                "max_hold": 240 if eid == 9 else 360,
                "tag": eng_names[eid],
            }
            if be_cross is not None:
                d["be_trigger_r"] = be_cross
            sigs.append(d)
            continue

        # Trend / Breakout / Session engines (0,1,2,3, 5,6,7,8, 11)
        if sd > sl_cap_trend:
            if eid in (0, 1, 2, 3):
                sd = sl_cap_trend
            else:
                continue

        # Online 20-Day Causal Drift Guard (applies to trend engines)
        if online_20d:
            dz = float(dz20[i])
            h4d = int(h4_dir[i])
            if side == 1 and (math.isfinite(dz) and dz < -dz_th) and h4d != 1:
                continue
            if side == -1 and (math.isfinite(dz) and dz > dz_th) and h4d != -1:
                continue

        if eid in (5, 6, 7, 8) and a2_native_exits and fixed_rr is None:
            if eid == 5:
                rr_use, be_use, lock2 = 2.5, be_chop, None
            elif eid == 6:
                rr_use, be_use, lock2 = 3.0, 1.4, (2.2, 1.2)
            else:
                rr_use, be_use, lock2 = 3.0, 1.5, None
            d = {
                "idx": int(sig_idx[i]), "side": side,
                "sl_dist": sd, "tp_dist": sd * rr_use,
                "max_hold": mh, "tag": eng_names[eid],
            }
            if be_use is not None:
                d["be_trigger_r"] = be_use
            if lock2 is not None:
                d["trail_trigger_r"], d["trail_lock_r"] = lock2
            sigs.append(d)
            continue

        # Determine RR & BE
        if fixed_rr is not None:
            rr_use = fixed_rr
            be_use = fixed_be
        elif online_20d:
            ac = float(ac20[i])
            trend20 = bool(math.isfinite(ac) and ac > 0.0)
            rr_use = rr_trend if trend20 else rr_chop
            be_use = be_trend if trend20 else be_chop
        else:
            rr_use = rr_trend
            be_use = be_trend

        # Optional probability-adaptive RR boost (for ML Track C)
        if prob_arr is not None and prob_rr_hi is not None and prob_arr[i] >= prob_rr_hi:
            rr_use = max(rr_use, 2.6)
            if be_use is None:
                be_use = 1.35

        d = {
            "idx": int(sig_idx[i]), "side": side,
            "sl_dist": sd, "tp_dist": sd * rr_use,
            "max_hold": mh, "tag": eng_names[eid],
        }
        if be_use is not None:
            d["be_trigger_r"] = be_use
        sigs.append(d)

    return sigs


def evaluate_full_with_daily(
    data: E.MarketData,
    sigs: list[dict[str, Any]],
    name: str,
) -> tuple[dict[str, Any], np.ndarray, np.ndarray]:
    """Run full 6-period evaluation AND return 2026 Base daily PnL vector + per-trade PnLs for GPU Monte Carlo."""
    suite = E.evaluate_suite(data, sigs, name)
    # Extract 2026 Base trade list & daily PnL vector
    t26s, t26e = ts(2026, 1, 1), ts(2027, 1, 1)
    r26 = E.simulate_signals(data, sigs, t26s, t26e, E.BASE_COST)
    m_span = (data.time >= t26s) & (data.time < t26e)
    u_days, cnts = np.unique(data.day_id[m_span], return_counts=True)
    real_days = [int(d) for d, c in zip(u_days, cnts) if int(c) >= 300]
    day_map = {d: i for i, d in enumerate(real_days)}
    daily_pnl = np.zeros(len(real_days), dtype=np.float64)
    trade_pnls = np.array([tr.pnl_usd for tr in r26["trade_list"]], dtype=np.float64)
    for tr in r26["trade_list"]:
        if tr.day_id in day_map:
            daily_pnl[day_map[tr.day_id]] += tr.pnl_usd
    # Also attach 2025 monthly summary for robustness audit
    r25 = E.simulate_signals(data, sigs, ts(2025, 1, 1), ts(2026, 1, 1), E.BASE_COST)
    suite["2025_profitable_months"] = r25["profitable_months"]
    suite["2025_total_months"] = r25["total_months"]
    suite["2026_stress_full"] = {
        k: suite["2026_stress"][k]
        for k in ("trades", "trades_per_day", "net_usd", "win_rate", "profit_factor", "max_dd_pct", "sharpe_daily", "profitable_months", "total_months")
    }
    # Compute engine contribution breakdown on 2026 Base
    by_tag: dict[str, dict[str, float]] = {}
    for tr in r26["trade_list"]:
        bt = by_tag.setdefault(tr.tag, {"trades": 0, "wins": 0, "net_usd": 0.0})
        bt["trades"] += 1
        if tr.pnl_usd > 0:
            bt["wins"] += 1
        bt["net_usd"] += tr.pnl_usd
    for tg, bt in by_tag.items():
        bt["wr"] = round(100.0 * bt["wins"] / bt["trades"], 1) if bt["trades"] else 0.0
        bt["net_usd"] = round(bt["net_usd"], 2)
    suite["2026_by_engine"] = by_tag
    return suite, daily_pnl, trade_pnls


def print_row(r: dict[str, Any]):
    b24, b25 = r["2024_base"], r["2025_base"]
    h1, h2 = r["2026_h1"], r["2026_h2"]
    b26, s26 = r["2026_base"], r["2026_stress"]
    pm = f"{b26['profitable_months']:2d}/{b26['total_months']:2d}"
    pm25 = f"{r.get('2025_profitable_months', 0):2d}/{r.get('2025_total_months', 0):2d}"
    print(
        f"{r['name'][:36]:36s} | "
        f"T/d={b26['trades_per_day']:4.2f} WR={b26['win_rate']:4.1f}% PF={b26['profit_factor']:4.2f} "
        f"Net=${b26['net_usd']:+7.0f} DD={b26['max_dd_pct']:4.1f}% Sh={b26['sharpe_daily']:4.2f} Mo={pm} | "
        f"STR:PF={s26['profit_factor']:4.2f} ${s26['net_usd']:+6.0f} DD={s26['max_dd_pct']:4.1f}% | "
        f"H1/H2=${h1['net_usd']:+6.0f}/${h2['net_usd']:+6.0f} | "
        f"25:PF={b25['profit_factor']:4.2f}(${b25['net_usd']:+6.0f},{pm25}) | "
        f"24:PF={b24['profit_factor']:4.2f}"
    )


# =============================================================================
# PART 2: PYTORCH CUDA RESIDUAL TABULAR + 1D-CNN SEQUENCE FUSION NETWORK
# =============================================================================

class TabSeqFusionNet(nn.Module):
    """Compact, heavily regularized dual-branch PyTorch architecture for Colab L4 GPU."""
    def __init__(self, n_tab: int, seq_channels: int = 8):
        super().__init__()
        self.cnn = nn.Sequential(
            nn.Conv1d(seq_channels, 32, kernel_size=3, padding=1),
            nn.BatchNorm1d(32),
            nn.SiLU(),
            nn.Dropout(0.25),
            nn.Conv1d(32, 32, kernel_size=3, padding=1),
            nn.BatchNorm1d(32),
            nn.SiLU(),
        )
        self.tab_net = nn.Sequential(
            nn.Linear(n_tab, 64),
            nn.LayerNorm(64),
            nn.SiLU(),
            nn.Dropout(0.35),
            nn.Linear(64, 32),
            nn.LayerNorm(32),
            nn.SiLU(),
        )
        self.head = nn.Sequential(
            nn.Linear(32 + 64, 32),
            nn.LayerNorm(32),
            nn.SiLU(),
            nn.Dropout(0.35),
            nn.Linear(32, 2),  # logit_win, pred_r
        )

    def forward(self, x_tab: torch.Tensor, x_seq: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        # x_seq: (B, L, C) -> (B, C, L)
        h_seq = self.cnn(x_seq.transpose(1, 2))
        h_pool = torch.cat([h_seq.mean(dim=-1), h_seq.amax(dim=-1)], dim=-1)  # (B, 64)
        h_tab = self.tab_net(x_tab)  # (B, 32)
        out = self.head(torch.cat([h_tab, h_pool], dim=-1))
        return out[:, 0], out[:, 1]


def train_pytorch_fold(
    X_tab_tr: np.ndarray, X_seq_tr: np.ndarray, y_bin_tr: np.ndarray, y_r_tr: np.ndarray,
    X_tab_va: np.ndarray, X_seq_va: np.ndarray, y_bin_va: np.ndarray, y_r_va: np.ndarray,
    X_tab_te: np.ndarray, X_seq_te: np.ndarray,
    device: torch.device,
    seeds: tuple[int, ...] = (11, 29, 47),
) -> tuple[np.ndarray, np.ndarray]:
    """Train 3-seed PyTorch TabSeqFusionNet on GPU; return ensemble val & test EV scores."""
    va_preds = np.zeros(len(X_tab_va), dtype=np.float64)
    te_preds = np.zeros(len(X_tab_te), dtype=np.float64)

    xt_tr = torch.tensor(X_tab_tr, dtype=torch.float32, device=device)
    xs_tr = torch.tensor(X_seq_tr, dtype=torch.float32, device=device)
    yb_tr = torch.tensor(y_bin_tr, dtype=torch.float32, device=device)
    yr_tr = torch.tensor(np.clip(y_r_tr, -1.5, 3.0), dtype=torch.float32, device=device)

    xt_va = torch.tensor(X_tab_va, dtype=torch.float32, device=device)
    xs_va = torch.tensor(X_seq_va, dtype=torch.float32, device=device)
    xt_te = torch.tensor(X_tab_te, dtype=torch.float32, device=device)
    xs_te = torch.tensor(X_seq_te, dtype=torch.float32, device=device)

    ds = TensorDataset(xt_tr, xs_tr, yb_tr, yr_tr)

    for sd in seeds:
        torch.manual_seed(sd)
        np.random.seed(sd)
        model = TabSeqFusionNet(X_tab_tr.shape[1], X_seq_tr.shape[2]).to(device)
        opt = torch.optim.AdamW(model.parameters(), lr=1.2e-3, weight_decay=2.5e-2)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=22)
        bce = nn.BCEWithLogitsLoss()
        huber = nn.SmoothL1Loss()

        loader = DataLoader(ds, batch_size=256, shuffle=True)
        best_loss = float("inf")
        best_state = None
        patience = 5
        bad = 0

        for ep in range(22):
            model.train()
            for bt, bs, byb, byr in loader:
                opt.zero_grad(set_to_none=True)
                lg, pr = model(bt, bs)
                loss = bce(lg, byb) + 0.35 * huber(pr, byr)
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                opt.step()
            sched.step()

            model.eval()
            with torch.no_grad():
                v_lg, v_pr = model(xt_va, xs_va)
                v_loss = float(
                    bce(v_lg, torch.tensor(y_bin_va, dtype=torch.float32, device=device)).item()
                    + 0.35 * huber(v_pr, torch.tensor(np.clip(y_r_va, -1.5, 3.0), dtype=torch.float32, device=device)).item()
                )
            if v_loss < best_loss - 1e-4:
                best_loss = v_loss
                best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
                bad = 0
            else:
                bad += 1
                if bad >= patience:
                    break

        if best_state is not None:
            model.load_state_dict(best_state)
        model.eval()
        with torch.no_grad():
            v_lg, v_pr = model(xt_va, xs_va)
            t_lg, t_pr = model(xt_te, xs_te)
            # Combine calibrated win probability and predicted R into a smooth score
            vp = torch.sigmoid(v_lg).cpu().numpy() * 0.6 + np.clip((v_pr.cpu().numpy() + 1.0) / 3.5, 0.0, 1.0) * 0.4
            tp = torch.sigmoid(t_lg).cpu().numpy() * 0.6 + np.clip((t_pr.cpu().numpy() + 1.0) / 3.5, 0.0, 1.0) * 0.4
            va_preds += vp / len(seeds)
            te_preds += tp / len(seeds)

    return va_preds, te_preds


def run_walkforward_meta_labeling(
    data: E.MarketData,
    b: dict[str, np.ndarray],
    device: torch.device,
    candidate_engines: tuple[int, ...] = (0, 1, 2, 3, 4, 5, 6, 7, 9, 10),
) -> dict[str, Any]:
    """12-Fold Expanding Monthly OOS Walk-Forward Meta-Labeling across Jan-Dec 2026 with strict 48h purge."""
    print("\n" + "=" * 115)
    print(f"PART 2: 12-FOLD EXPANDING WALK-FORWARD META-LABELING ON {device} (STRICT 48H PURGE, 2026 OOS)")
    print("=" * 115)

    sig_eng = b["sig_eng"]
    sig_time = b["sig_time"]
    sig_month = b["sig_month"]
    sig_sl = b["sig_sl"]
    y_r = b["y_r_22be13"].astype(np.float64)
    y_exit = b["y_exit_time"]
    X_tab = b["X_tab"].astype(np.float32)
    X_seq = b["X_seq"].astype(np.float32)

    in_uni = np.isin(sig_eng, candidate_engines) & (sig_sl <= 11.0)
    valid_lbl = np.isfinite(y_r)
    n_sig = len(sig_eng)

    # Store strictly OOS 2026 scores and training-calibrated quantiles
    score_lr = np.full(n_sig, np.nan, dtype=np.float64)
    score_lgb = np.full(n_sig, np.nan, dtype=np.float64)
    score_nn = np.full(n_sig, np.nan, dtype=np.float64)
    score_ens = np.full(n_sig, np.nan, dtype=np.float64)

    # Also store per-fold rank-percentile relative to training validation distribution (strictly causal!)
    pct_lr = np.full(n_sig, np.nan, dtype=np.float64)
    pct_lgb = np.full(n_sig, np.nan, dtype=np.float64)
    pct_nn = np.full(n_sig, np.nan, dtype=np.float64)
    pct_ens = np.full(n_sig, np.nan, dtype=np.float64)

    purge_sec = 48 * 3600
    fold_stats = []

    def to_ref_pct(vals: np.ndarray, ref: np.ndarray) -> np.ndarray:
        ref_s = np.sort(ref)
        return np.searchsorted(ref_s, vals, side="right") / max(1, len(ref_s))

    for mo in range(1, 13):
        m_key = 202600 + mo
        fold_start = ts(2026, mo, 1)
        fold_end = ts(2026, mo + 1, 1) if mo < 12 else ts(2027, 1, 1)

        te_mask = in_uni & (sig_time >= fold_start) & (sig_time < fold_end)
        # Strict causal training set: ALL exits completed >= 48 hours BEFORE fold_start!
        tr_all_mask = in_uni & valid_lbl & (y_exit < fold_start - purge_sec)
        tr_idx = np.flatnonzero(tr_all_mask)
        te_idx = np.flatnonzero(te_mask)

        if len(tr_idx) < 400 or len(te_idx) == 0:
            continue

        # Split tr_idx chronologically into 85% fit / 15% internal val (with 48h purge between fit & val!)
        split_pt = int(len(tr_idx) * 0.85)
        va_start_t = int(sig_time[tr_idx[split_pt]])
        fit_idx = tr_idx[y_exit[tr_idx] < va_start_t - purge_sec]
        va_idx = tr_idx[split_pt:]

        scaler = StandardScaler()
        Xt_fit = scaler.fit_transform(X_tab[fit_idx]).astype(np.float32)
        Xt_va = scaler.transform(X_tab[va_idx]).astype(np.float32)
        Xt_te = scaler.transform(X_tab[te_idx]).astype(np.float32)
        Xt_fit = np.clip(Xt_fit, -6.0, 6.0)
        Xt_va = np.clip(Xt_va, -6.0, 6.0)
        Xt_te = np.clip(Xt_te, -6.0, 6.0)

        yb_fit = (y_r[fit_idx] > 0.0).astype(np.int32)
        yb_va = (y_r[va_idx] > 0.0).astype(np.int32)
        yr_fit = y_r[fit_idx]
        yr_va = y_r[va_idx]

        # 1. L2 Logistic Regression
        lr = LogisticRegression(C=0.05, max_iter=500, class_weight=None)
        lr.fit(Xt_fit, yb_fit)
        p_lr_va = lr.predict_proba(Xt_va)[:, 1]
        p_lr_te = lr.predict_proba(Xt_te)[:, 1]

        # 2. Shallow Heavily Regularized LightGBM
        if HAS_LGB:
            gbm = lgb.LGBMClassifier(
                n_estimators=180,
                learning_rate=0.03,
                max_depth=3,
                num_leaves=7,
                min_child_samples=80,
                subsample=0.70,
                subsample_freq=1,
                colsample_bytree=0.50,
                reg_alpha=5.0,
                reg_lambda=20.0,
                random_state=42 + mo,
                verbose=-1,
            )
            gbm.fit(
                Xt_fit, yb_fit,
                eval_set=[(Xt_va, yb_va)],
                callbacks=[lgb.early_stopping(25, verbose=False)],
            )
            p_lgb_va = gbm.predict_proba(Xt_va)[:, 1]
            p_lgb_te = gbm.predict_proba(Xt_te)[:, 1]
        else:
            p_lgb_va, p_lgb_te = p_lr_va.copy(), p_lr_te.copy()

        # 3. PyTorch CUDA Residual Tabular + 1D-CNN Sequence Net (3 seeds on L4 GPU)
        p_nn_va, p_nn_te = train_pytorch_fold(
            Xt_fit, X_seq[fit_idx], yb_fit.astype(np.float32), yr_fit.astype(np.float32),
            Xt_va, X_seq[va_idx], yb_va.astype(np.float32), yr_va.astype(np.float32),
            Xt_te, X_seq[te_idx],
            device=device,
        )

        # Normalize to validation-calibrated percentiles so ensemble weights are scale-invariant
        r_lr_va = to_ref_pct(p_lr_va, p_lr_va)
        r_lgb_va = to_ref_pct(p_lgb_va, p_lgb_va)
        r_nn_va = to_ref_pct(p_nn_va, p_nn_va)
        r_ens_va = 0.30 * r_lr_va + 0.35 * r_lgb_va + 0.35 * r_nn_va

        r_lr_te = to_ref_pct(p_lr_te, p_lr_va)
        r_lgb_te = to_ref_pct(p_lgb_te, p_lgb_va)
        r_nn_te = to_ref_pct(p_nn_te, p_nn_va)
        r_ens_te = 0.30 * r_lr_te + 0.35 * r_lgb_te + 0.35 * r_nn_te

        score_lr[te_idx] = p_lr_te
        score_lgb[te_idx] = p_lgb_te
        score_nn[te_idx] = p_nn_te
        score_ens[te_idx] = r_ens_te

        pct_lr[te_idx] = r_lr_te
        pct_lgb[te_idx] = r_lgb_te
        pct_nn[te_idx] = r_nn_te
        pct_ens[te_idx] = to_ref_pct(r_ens_te, r_ens_va)

        # Quick OOS Spearman IC on month's labeled candidates
        te_ok = np.isfinite(y_r[te_idx])
        ic_ens = float(stats.spearmanr(r_ens_te[te_ok], y_r[te_idx][te_ok]).statistic) if np.sum(te_ok) > 20 else 0.0
        ic_nn = float(stats.spearmanr(p_nn_te[te_ok], y_r[te_idx][te_ok]).statistic) if np.sum(te_ok) > 20 else 0.0
        ic_lgb = float(stats.spearmanr(p_lgb_te[te_ok], y_r[te_idx][te_ok]).statistic) if np.sum(te_ok) > 20 else 0.0
        fold_stats.append({
            "month": m_key, "train_n": int(len(fit_idx)), "val_n": int(len(va_idx)), "test_n": int(len(te_idx)),
            "oos_ic_lr": round(float(stats.spearmanr(p_lr_te[te_ok], y_r[te_idx][te_ok]).statistic), 4) if np.sum(te_ok) > 20 else 0.0,
            "oos_ic_lgb": round(ic_lgb, 4), "oos_ic_nn": round(ic_nn, 4), "oos_ic_ens": round(ic_ens, 4),
        })
        print(f"  Fold {m_key}: fit={len(fit_idx):5d} val={len(va_idx):4d} te={len(te_idx):4d} | "
              f"OOS IC: LR={fold_stats[-1]['oos_ic_lr']:+.3f} LGB={ic_lgb:+.3f} CNN={ic_nn:+.3f} ENS={ic_ens:+.3f}")

    # Evaluate OOS 2026 chronological simulations via engine.simulate_signals
    t26s, t26e = ts(2026, 1, 1), ts(2027, 1, 1)
    t26m = ts(2026, 7, 1)
    ml_results = []

    configs = [
        ("ML_0_Unfiltered_Superset", None, 0.0, None),
        ("ML_1_LogReg_KeepTop70", pct_lr, 0.30, None),
        ("ML_2_LGBM_KeepTop70", pct_lgb, 0.30, None),
        ("ML_3_PyTorchCNN_KeepTop70", pct_nn, 0.30, None),
        ("ML_4_Ensemble_KeepTop75", pct_ens, 0.25, None),
        ("ML_5_Ensemble_KeepTop65", pct_ens, 0.35, None),
        ("ML_6_Ensemble_KeepTop55", pct_ens, 0.45, None),
        ("ML_7_Ensemble_KeepTop65_DynRR", pct_ens, 0.35, 0.72),
    ]

    print("\n--- STRICT OOS 2026 WALK-FORWARD CHRONOLOGICAL REPLAY (engine.simulate_signals) ---")
    ml_daily_map: dict[str, np.ndarray] = {}
    ml_trade_map: dict[str, np.ndarray] = {}

    m_span = (data.time >= t26s) & (data.time < t26e)
    u_days, cnts = np.unique(data.day_id[m_span], return_counts=True)
    real_days = [int(d) for d, c in zip(u_days, cnts) if int(c) >= 300]
    day_map = {d: i for i, d in enumerate(real_days)}

    for cname, pct_arr, cut, hi_thr in configs:
        if pct_arr is None:
            allow = np.ones(n_sig, dtype=bool)
        else:
            allow = np.isfinite(pct_arr) & (pct_arr >= cut)
        sigs = build_fusion_signals(
            b, candidate_engines,
            online_20d=True, dz_th=0.08,
            rr_trend=2.5, be_trend=1.35,
            rr_chop=2.0, be_chop=1.0,
            sl_cap_trend=10.5, sl_cap_cross=10.5,
            rr_cross=2.4, be_cross=1.3,
            rr_mr=2.0, be_mr=1.0,
            min_sl_sp_ratio=8.0,
            a2_native_exits=True,
            allow_mask=allow,
            prob_arr=pct_arr,
            prob_rr_hi=hi_thr,
        )
        r_base = E.simulate_signals(data, sigs, t26s, t26e, E.BASE_COST)
        r_str = E.simulate_signals(data, sigs, t26s, t26e, E.STRESS_COST)
        r_h1 = E.simulate_signals(data, sigs, t26s, t26m, E.BASE_COST)
        r_h2 = E.simulate_signals(data, sigs, t26m, t26e, E.BASE_COST)

        dp = np.zeros(len(real_days), dtype=np.float64)
        tp = np.array([tr.pnl_usd for tr in r_base["trade_list"]], dtype=np.float64)
        for tr in r_base["trade_list"]:
            if tr.day_id in day_map:
                dp[day_map[tr.day_id]] += tr.pnl_usd
        ml_daily_map[cname] = dp
        ml_trade_map[cname] = tp

        for rd in (r_base, r_str, r_h1, r_h2):
            rd.pop("trade_list", None)
        entry = {
            "name": cname,
            "2026_base": r_base,
            "2026_stress": r_str,
            "2026_h1": r_h1,
            "2026_h2": r_h2,
        }
        ml_results.append(entry)
        pm = f"{r_base['profitable_months']:2d}/{r_base['total_months']:2d}"
        print(
            f"  {cname:32s} | T/d={r_base['trades_per_day']:4.2f} WR={r_base['win_rate']:4.1f}% "
            f"PF={r_base['profit_factor']:4.2f} Net=${r_base['net_usd']:+7.0f} DD={r_base['max_dd_pct']:4.1f}% "
            f"Sh={r_base['sharpe_daily']:4.2f} Mo={pm} | STR:PF={r_str['profit_factor']:4.2f} ${r_str['net_usd']:+6.0f} "
            f"DD={r_str['max_dd_pct']:4.1f}% | H1/H2=${r_h1['net_usd']:+6.0f}/${r_h2['net_usd']:+6.0f}"
        )

    return {
        "fold_stats": fold_stats,
        "mean_oos_ic": {
            "lr": round(float(np.mean([f["oos_ic_lr"] for f in fold_stats])), 4),
            "lgb": round(float(np.mean([f["oos_ic_lgb"] for f in fold_stats])), 4),
            "cnn": round(float(np.mean([f["oos_ic_nn"] for f in fold_stats])), 4),
            "ens": round(float(np.mean([f["oos_ic_ens"] for f in fold_stats])), 4),
        },
        "models": ml_results,
        "_daily_map": ml_daily_map,
        "_trade_map": ml_trade_map,
    }


# =============================================================================
# PART 3: GPU 50,000-PATH BLOCK-BOOTSTRAP MONTE CARLO, PERMUTATION, DSR & CPCV PBO
# =============================================================================

def gpu_monte_carlo_and_stats(
    daily_pnl: np.ndarray,
    trade_pnls: np.ndarray,
    device: torch.device,
    n_paths: int = 50000,
    block_len: int = 5,
    n_trials_deflation: int = 160,
    initial_capital: float = 5000.0,
) -> dict[str, Any]:
    """50,000-path 5-day block-bootstrap Monte Carlo + 10k sign-permutation + PSR/DSR on CUDA GPU."""
    n_days = len(daily_pnl)
    n_blocks = math.ceil(n_days / block_len)

    # Build overlapping 5-day circular blocks on GPU
    d_t = torch.tensor(daily_pnl, dtype=torch.float32, device=device)
    starts = torch.randint(0, n_days, (n_paths, n_blocks), device=device)
    offsets = torch.arange(block_len, device=device)
    idx = (starts.unsqueeze(-1) + offsets.view(1, 1, -1)) % n_days
    idx = idx.reshape(n_paths, -1)[:, :n_days]  # (n_paths, n_days)

    sim_daily = d_t[idx]  # (n_paths, n_days)
    eq = initial_capital + torch.cumsum(sim_daily, dim=1)
    eq_with_start = torch.cat([torch.full((n_paths, 1), initial_capital, device=device), eq], dim=1)
    run_peak = torch.cummax(eq_with_start, dim=1).values
    dd_usd = run_peak - eq_with_start
    dd_pct = 100.0 * dd_usd / torch.clamp(run_peak, min=initial_capital)
    max_dd_pct = dd_pct.amax(dim=1)
    max_dd_usd = dd_usd.amax(dim=1)
    final_net = eq[:, -1] - initial_capital

    # 10,000-iteration trade-sign permutation test on GPU (exact empirical p-value)
    tp_t = torch.tensor(trade_pnls, dtype=torch.float32, device=device)
    obs_net = float(tp_t.sum().item())
    n_perm = 10000
    signs = torch.where(torch.rand((n_perm, len(trade_pnls)), device=device) > 0.5, 1.0, -1.0)
    perm_nets = (signs * tp_t.unsqueeze(0)).sum(dim=1)
    perm_pval = float((perm_nets >= obs_net).float().mean().item())

    # Probabilistic Sharpe Ratio (PSR) & Deflated Sharpe Ratio (DSR) (Bailey & Lopez de Prado 2014)
    mu = float(np.mean(daily_pnl))
    sd = float(np.std(daily_pnl, ddof=1))
    sr_daily = mu / sd if sd > 0 else 0.0
    sr_ann = sr_daily * math.sqrt(252.0)
    skew = float(stats.skew(daily_pnl)) if sd > 0 else 0.0
    kurt = float(stats.kurtosis(daily_pnl, fisher=False)) if sd > 0 else 3.0  # Pearson kurtosis (normal=3)

    # Expected maximum daily SR under null for N independent trials
    em = 0.5772156649
    z1 = stats.norm.ppf(1.0 - 1.0 / n_trials_deflation)
    z2 = stats.norm.ppf(1.0 - 1.0 / (n_trials_deflation * math.e))
    sr0_null_daily = ((1.0 - em) * z1 + em * z2) / math.sqrt(max(1, n_days - 1))

    denom = math.sqrt(max(1e-12, 1.0 - skew * sr_daily + ((kurt - 1.0) / 4.0) * (sr_daily ** 2)))
    psr = float(stats.norm.cdf((sr_daily - 0.0) * math.sqrt(max(1, n_days - 1)) / denom))
    dsr = float(stats.norm.cdf((sr_daily - sr0_null_daily) * math.sqrt(max(1, n_days - 1)) / denom))

    def q(t: torch.Tensor, p: float) -> float:
        return round(float(torch.quantile(t, p).item()), 2)

    return {
        "n_paths": n_paths,
        "block_len_days": block_len,
        "obs_net_usd": round(obs_net, 2),
        "obs_sharpe_ann": round(sr_ann, 2),
        "daily_skew": round(skew, 3),
        "daily_kurtosis": round(kurt, 3),
        "psr_vs_zero": round(psr, 5),
        "dsr_n160": round(dsr, 5),
        "perm_pval_10k": round(perm_pval, 5),
        "mc_net_p05": q(final_net, 0.05),
        "mc_net_p25": q(final_net, 0.25),
        "mc_net_median": q(final_net, 0.50),
        "mc_net_p75": q(final_net, 0.75),
        "mc_net_p95": q(final_net, 0.95),
        "mc_prob_profitable": round(float((final_net > 0).float().mean().item()), 4),
        "mc_dd_pct_median": q(max_dd_pct, 0.50),
        "mc_dd_pct_p90": q(max_dd_pct, 0.90),
        "mc_dd_pct_p95": q(max_dd_pct, 0.95),
        "mc_dd_pct_p99": q(max_dd_pct, 0.99),
        "mc_dd_usd_p95": q(max_dd_usd, 0.95),
        "mc_prob_dd_lt_10": round(float((max_dd_pct < 10.0).float().mean().item()), 4),
        "mc_prob_dd_lt_15": round(float((max_dd_pct < 15.0).float().mean().item()), 4),
        "mc_prob_dd_lt_20": round(float((max_dd_pct < 20.0).float().mean().item()), 4),
        "mc_prob_dd_gt_30": round(float((max_dd_pct > 30.0).float().mean().item()), 4),
    }


def compute_cpcv_pbo(monthly_net_matrix: np.ndarray) -> dict[str, Any]:
    """Combinatorial Purged Cross-Validation PBO across S=12 monthly blocks (all C(12,6)=924 splits).
    monthly_net_matrix: shape (n_strategies, 12) monthly net PnLs (or Sharpe proxies).
    """
    n_strats, n_blocks = monthly_net_matrix.shape
    half = n_blocks // 2
    all_idx = list(range(n_blocks))
    logits = []
    oos_win_top = 0
    total_splits = 0

    for train_idx in itertools.combinations(all_idx, half):
        train_set = set(train_idx)
        test_idx = [j for j in all_idx if j not in train_set]
        tr_scores = monthly_net_matrix[:, list(train_idx)].mean(axis=1) / (
            monthly_net_matrix[:, list(train_idx)].std(axis=1) + 1e-6
        )
        te_scores = monthly_net_matrix[:, test_idx].mean(axis=1) / (
            monthly_net_matrix[:, test_idx].std(axis=1) + 1e-6
        )
        best_is = int(np.argmax(tr_scores))
        # Rank of IS winner in OOS (1..n_strats, higher is better)
        rank_oos = int(np.sum(te_scores <= te_scores[best_is]))
        w = rank_oos / (n_strats + 1.0)
        w = min(max(w, 1e-4), 1.0 - 1e-4)
        logits.append(math.log(w / (1.0 - w)))
        if te_scores[best_is] >= np.median(te_scores):
            oos_win_top += 1
        total_splits += 1

    logits_arr = np.array(logits)
    pbo = float(np.mean(logits_arr < 0.0))
    return {
        "n_strategies": n_strats,
        "n_blocks": n_blocks,
        "n_splits": total_splits,
        "pbo": round(pbo, 4),
        "prob_is_winner_above_oos_median": round(oos_win_top / max(1, total_splits), 4),
        "median_logit": round(float(np.median(logits_arr)), 3),
    }


def main():
    t0 = time.perf_counter()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print("=" * 115)
    print(f"COLAB GPU GRAND FUSION & VALIDATION PIPELINE | Device: {device} ({gpu_name})")
    print("=" * 115)

    data, b = load_bundle()
    eng_names = [str(x) for x in b["engine_names"]]

    # ── 0. Full 12-Engine Orthogonality Matrix (2025-2026) ───────────────────
    print("\n[0/4] Computing 12-Engine Orthogonality Matrix (2025-2026 Daily PnL Correlations)...")
    t25s, t26e = ts(2025, 1, 1), ts(2027, 1, 1)
    m_span2526 = (data.time >= t25s) & (data.time < t26e)
    u_d, cnt_d = np.unique(data.day_id[m_span2526], return_counts=True)
    real_d2526 = [int(d) for d, c in zip(u_d, cnt_d) if int(c) >= 300]
    d2i = {d: i for i, d in enumerate(real_d2526)}
    mat_eng = np.zeros((len(eng_names), len(real_d2526)), dtype=np.float64)
    eng_standalone = {}
    for eid, nm in enumerate(eng_names):
        sigs = build_fusion_signals(b, (eid,), online_20d=False, fixed_rr=2.2 if eid != 4 else None, fixed_be=1.3 if eid != 4 else None, sl_cap_trend=11.0, sl_cap_cross=10.5)
        res = E.simulate_signals(data, sigs, t25s, t26e, E.BASE_COST)
        for tr in res["trade_list"]:
            if tr.day_id in d2i:
                mat_eng[eid, d2i[tr.day_id]] += tr.pnl_usd
        ev = E.evaluate_suite(data, sigs, nm)
        eng_standalone[nm] = {
            "2025_pf": ev["2025_base"]["profit_factor"],
            "2025_net": ev["2025_base"]["net_usd"],
            "2026_base_pf": ev["2026_base"]["profit_factor"],
            "2026_base_net": ev["2026_base"]["net_usd"],
            "2026_stress_pf": ev["2026_stress"]["profit_factor"],
            "2026_tpd": ev["2026_base"]["trades_per_day"],
            "2026_oct_net": ev["2026_base"]["monthly"].get("202610", {}).get("net_usd", 0.0),
        }
    corr_eng = np.corrcoef(mat_eng)
    corr_dict = {
        eng_names[i]: {eng_names[j]: round(float(corr_eng[i, j]), 3) for j in range(len(eng_names))}
        for i in range(len(eng_names))
    }
    print("  Engine Standalone Summary (SL<=11.0 / Cross<=10.5):")
    for nm, st in eng_standalone.items():
        print(f"    {nm:16s} | 25PF={st['2025_pf']:4.2f} (${st['2025_net']:+6.0f}) | "
              f"26PF={st['2026_base_pf']:4.2f} (${st['2026_base_net']:+6.0f}) | "
              f"26StrPF={st['2026_stress_pf']:4.2f} | T/d={st['2026_tpd']:4.2f} | Oct26=${st['2026_oct_net']:+5.0f}")

    # ── 1. PART 1: PURE-RULE GRAND FUSION & EXIT FRONTIER (TRACK A & TRACK B) ─
    print("\n" + "=" * 115)
    print("PART 1: ZERO-ML GRAND FUSION ARCHITECTURES (TRACK A: PURE-GOLD | TRACK B: MULTI-ASSET)")
    print("=" * 115)

    fusion_specs: list[tuple[str, str, dict[str, Any]]] = [
        # Baselines
        ("BASE_A4_C6b_Quad", "baseline", dict(engine_ids=(0, 1, 2, 3), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, sl_cap_trend=11.0)),
        ("BASE_A4_C5c_Quad_BE13", "baseline", dict(engine_ids=(0, 1, 2, 3), online_20d=False, fixed_rr=2.2, fixed_be=1.3, sl_cap_trend=11.0)),
        ("BASE_A2_PORT_B", "baseline", dict(engine_ids=(5, 6, 7), online_20d=False, sl_cap_trend=18.0, a2_native_exits=True)),
        ("BASE_A3_S5_FV15m_Cap105", "baseline", dict(engine_ids=(9,), online_20d=False, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3)),

        # Track A: Pure-Gold Multi-Agent Grand Fusions (2024 + 2025 + 2026, Pine v6 compatible!)
        ("PG1_C6b_Plus_ChopMR", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, rr_mr=2.0, be_mr=1.0, sl_cap_trend=11.0)),
        ("PG2_C6b_DualBE_Plus_ChopMR", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5)),
        ("PG3_C5c_Plus_ChopMR_RR22_BE13", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4), online_20d=False, fixed_rr=2.2, fixed_be=1.3, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5)),
        ("PG4_C6b_DualBE_Plus_A2Core", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 5, 6, 7), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, sl_cap_trend=10.5, a2_native_exits=True)),
        ("PG5_PureGold8_DualBE_ChopMR", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, a2_native_exits=True)),
        ("PG6_PureGold8_Unified_RR22_BE13", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7), online_20d=True, fixed_rr=2.2, fixed_be=1.3, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, a2_native_exits=False)),
        ("PG7_PureGold8_HiWR_RR20_BE10", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7), online_20d=True, fixed_rr=2.0, fixed_be=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, a2_native_exits=False)),
        ("PG8_PureGold8_DualBE_SpGate9", "pure_gold", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, min_sl_sp_ratio=9.0, a2_native_exits=True)),

        # Track B: Multi-Asset Grand Fusions (Pure-Gold + Cross-Asset S5_FV15m & S1_XAG5m)
        ("MA1_C6b_Plus_FV15m", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 9), online_20d=True, rr_trend=2.5, be_trend=1.4, rr_chop=2.0, be_chop=None, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3)),
        ("MA2_C6b_DualBE_ChopMR_FV15m", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 9), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3)),
        ("MA3_C5c_ChopMR_FV15m_RR22_BE13", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 9), online_20d=False, fixed_rr=2.2, fixed_be=1.3, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.4, be_cross=1.3)),
        ("MA4_Grand9_PG8_Plus_FV15m", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3, a2_native_exits=True)),
        ("MA5_Grand10_PG8_FV15m_XAG5m", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9, 10), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3, a2_native_exits=True)),
        ("MA6_Grand9_Unified_RR22_BE13", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9), online_20d=True, fixed_rr=2.2, fixed_be=1.3, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.4, be_cross=1.3, a2_native_exits=False)),
        ("MA7_Grand9_HiWR_RR20_BE10", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9), online_20d=True, fixed_rr=2.0, fixed_be=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.2, be_cross=1.1, a2_native_exits=False)),
        ("MA8_Grand9_DualBE_SpGate85", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3, min_sl_sp_ratio=8.5, a2_native_exits=True)),
        ("MA9_Grand9_Plus_ORB15_Ablate", "multi_asset", dict(engine_ids=(0, 1, 2, 3, 4, 5, 6, 7, 9, 11), online_20d=True, rr_trend=2.5, be_trend=1.35, rr_chop=2.0, be_chop=1.0, rr_mr=2.0, be_mr=1.0, sl_cap_trend=10.5, sl_cap_cross=10.5, rr_cross=2.5, be_cross=1.3, a2_native_exits=True)),
    ]

    fusion_results = []
    daily_map: dict[str, np.ndarray] = {}
    trade_map: dict[str, np.ndarray] = {}
    spec_map: dict[str, dict[str, Any]] = {}

    for name, track, kw in fusion_specs:
        sigs = build_fusion_signals(b, **kw)
        suite, dp, tp = evaluate_full_with_daily(data, sigs, name)
        suite["track"] = track
        fusion_results.append(suite)
        daily_map[name] = dp
        trade_map[name] = tp
        spec_map[name] = kw
        print_row(suite)

    # ── 2. PART 2: 12-FOLD WALK-FORWARD GPU META-LABELING ────────────────────
    ml_out = run_walkforward_meta_labeling(data, b, device=device)

    # ── 3. PART 3: GPU 50,000-PATH MONTE CARLO, DSR/PSR, CPCV PBO & PLATEAU ──
    print("\n" + "=" * 115)
    print("PART 3: GPU 50,000-PATH BLOCK-BOOTSTRAP MONTE CARLO, DSR/PSR, CPCV PBO & PARAMETER PLATEAU AUDIT")
    print("=" * 115)

    # Rank Pure-Gold & Multi-Asset finalists cleanly (composite risk-adjusted score across 2025 + 2026 Base + Stress)
    def score_candidate(r: dict[str, Any]) -> float:
        b26, s26, b25 = r["2026_base"], r["2026_stress"], r["2025_base"]
        if b26["trades_per_day"] < 2.0 or s26["profit_factor"] < 1.15 or b25["profit_factor"] < 1.05:
            return -999.0
        # Reward: Sharpe, Stress PF, Profitable months, Low DD, 2025 OOS PF, WR
        return (
            2.0 * b26["sharpe_daily"]
            + 4.0 * (s26["profit_factor"] - 1.0)
            + 2.5 * (b25["profit_factor"] - 1.0)
            + 0.4 * b26["profitable_months"]
            - 0.12 * b26["max_dd_pct"]
            + 0.05 * b26["win_rate"]
        )

    pg_list = [r for r in fusion_results if r["track"] == "pure_gold"]
    ma_list = [r for r in fusion_results if r["track"] == "multi_asset"]
    best_pg = max(pg_list, key=score_candidate)
    best_ma = max(ma_list, key=score_candidate)
    best_ml = max(ml_out["models"], key=lambda m: (m["2026_base"]["trades_per_day"] >= 2.0, m["2026_stress"]["net_usd"]))

    finalists = [
        ("BASE_A4_C6b_Quad", daily_map["BASE_A4_C6b_Quad"], trade_map["BASE_A4_C6b_Quad"]),
        (best_pg["name"], daily_map[best_pg["name"]], trade_map[best_pg["name"]]),
        (best_ma["name"], daily_map[best_ma["name"]], trade_map[best_ma["name"]]),
        (best_ml["name"], ml_out["_daily_map"][best_ml["name"]], ml_out["_trade_map"][best_ml["name"]]),
    ]
    # Also include HiWR Pure-Gold / Multi-Asset if different
    for extra in ("PG7_PureGold8_HiWR_RR20_BE10", "MA7_Grand9_HiWR_RR20_BE10", "MA2_C6b_DualBE_ChopMR_FV15m"):
        if extra in daily_map and extra not in [x[0] for x in finalists]:
            finalists.append((extra, daily_map[extra], trade_map[extra]))

    mc_reports = {}
    for fname, dp, tp in finalists:
        mc = gpu_monte_carlo_and_stats(dp, tp, device=device, n_paths=50000, block_len=5, n_trials_deflation=160)
        mc_reports[fname] = mc
        print(
            f"  [MC 50k] {fname:34s} | MedNet=${mc['mc_net_median']:+7.0f} (P05=${mc['mc_net_p05']:+6.0f}) | "
            f"DD: Med={mc['mc_dd_pct_median']:4.1f}% P95={mc['mc_dd_pct_p95']:4.1f}% P99={mc['mc_dd_pct_p99']:4.1f}% | "
            f"P(DD<15%)={mc['mc_prob_dd_lt_15']*100:4.1f}% P(Prof)={mc['mc_prob_profitable']*100:5.1f}% | "
            f"PSR={mc['psr_vs_zero']:.4f} DSR={mc['dsr_n160']:.4f} PermP={mc['perm_pval_10k']:.5f}"
        )

    # CPCV PBO across all 17 Track A & Track B fusion candidates (12 monthly blocks of 2026)
    months_26 = [f"2026{m:02d}" for m in range(1, 13)]
    track_ab = [r for r in fusion_results if r["track"] in ("pure_gold", "multi_asset")]
    m_mat = np.array(
        [[r["2026_base"]["monthly"].get(mk, {}).get("net_usd", 0.0) for mk in months_26] for r in track_ab],
        dtype=np.float64,
    )
    cpcv_report = compute_cpcv_pbo(m_mat)
    print(f"\n  [CPCV PBO] {cpcv_report['n_strategies']} fusion variants x 12 months ({cpcv_report['n_splits']} splits): "
          f"PBO={cpcv_report['pbo']:.4f}, P(IS winner > OOS median)={cpcv_report['prob_is_winner_above_oos_median']:.4f}")

    # Parameter Plateau Perturbation Audit on BOTH Champions (best_pg & best_ma)
    plateau_reports = {}
    for champ_label, champ_obj in [("PureGold_Champion", best_pg), ("MultiAsset_Champion", best_ma)]:
        cname = champ_obj["name"]
        base_kw = dict(spec_map[cname])
        neighbors = [
            ("Nominal", {}),
            ("SL_Cap_-15%", {"sl_cap_trend": round(base_kw.get("sl_cap_trend", 10.5) * 0.85, 2), "sl_cap_cross": round(base_kw.get("sl_cap_cross", 10.5) * 0.85, 2)}),
            ("SL_Cap_+15%", {"sl_cap_trend": round(base_kw.get("sl_cap_trend", 10.5) * 1.15, 2), "sl_cap_cross": round(base_kw.get("sl_cap_cross", 10.5) * 1.15, 2)}),
            ("RR_Trend_-0.2", {"rr_trend": max(2.0, base_kw.get("rr_trend", 2.5) - 0.2), "fixed_rr": (max(2.0, base_kw["fixed_rr"] - 0.2) if base_kw.get("fixed_rr") else None)}),
            ("RR_Trend_+0.2", {"rr_trend": base_kw.get("rr_trend", 2.5) + 0.2, "fixed_rr": (base_kw["fixed_rr"] + 0.2 if base_kw.get("fixed_rr") else None)}),
            ("BE_-0.15R", {"be_trend": (base_kw["be_trend"] - 0.15 if base_kw.get("be_trend") else None), "fixed_be": (base_kw["fixed_be"] - 0.15 if base_kw.get("fixed_be") else None)}),
            ("BE_+0.15R", {"be_trend": (base_kw["be_trend"] + 0.15 if base_kw.get("be_trend") else None), "fixed_be": (base_kw["fixed_be"] + 0.15 if base_kw.get("fixed_be") else None)}),
            ("DZ_Th_0.06", {"dz_th": 0.06}),
            ("DZ_Th_0.10", {"dz_th": 0.10}),
        ]
        p_rows = []
        n_pass = 0
        print(f"\n  [Plateau Audit] {champ_label}: {cname}")
        for plabel, overrides in neighbors:
            kw = dict(base_kw)
            for k, v in overrides.items():
                if k in kw or v is not None:
                    kw[k] = v
            sigs = build_fusion_signals(b, **kw)
            ev = E.evaluate_suite(data, sigs, plabel)
            b26, s26, b25 = ev["2026_base"], ev["2026_stress"], ev["2025_base"]
            ok = (b26["profit_factor"] >= 1.20 and s26["profit_factor"] >= 1.12 and b25["profit_factor"] >= 1.05 and b26["trades_per_day"] >= 2.0)
            if ok:
                n_pass += 1
            p_rows.append({
                "perturbation": plabel, "2026_tpd": b26["trades_per_day"],
                "2026_wr": b26["win_rate"], "2026_pf": b26["profit_factor"],
                "2026_net": b26["net_usd"], "2026_dd": b26["max_dd_pct"],
                "2026_months": f"{b26['profitable_months']}/{b26['total_months']}",
                "2026_stress_pf": s26["profit_factor"], "2025_pf": b25["profit_factor"], "pass": ok,
            })
            print(f"    {plabel:14s} | T/d={b26['trades_per_day']:4.2f} WR={b26['win_rate']:4.1f}% PF={b26['profit_factor']:4.2f} "
                  f"Net=${b26['net_usd']:+7.0f} DD={b26['max_dd_pct']:4.1f}% Mo={b26['profitable_months']:2d}/12 "
                  f"StrPF={s26['profit_factor']:4.2f} 25PF={b25['profit_factor']:4.2f} [{'PASS' if ok else 'WARN'}]")
        plateau_reports[cname] = {"passed": n_pass, "total": len(neighbors), "rows": p_rows}

    # Print detailed 12-month breakdown for both Champions!
    for label, obj in [("BEST PURE-GOLD CHAMPION", best_pg), ("BEST MULTI-ASSET CHAMPION", best_ma)]:
        b26 = obj["2026_base"]
        print(f"\n>>> {label}: {obj['name']} <<<")
        print(f"  2026 Base : T={b26['trades']} ({b26['trades_per_day']:.2f}/d) | WR={b26['win_rate']}% | PF={b26['profit_factor']} | "
              f"Net=${b26['net_usd']:+.2f} ({b26['return_pct']:+.1f}%) | MaxDD={b26['max_dd_pct']}% | Sh={b26['sharpe_daily']} | "
              f"Mo={b26['profitable_months']}/{b26['total_months']} | WorstDay=${b26['worst_day_usd']:.2f} | MaxCL={b26['max_consec_losses']}")
        print(f"  2026 Strs : PF={obj['2026_stress']['profit_factor']} | Net=${obj['2026_stress']['net_usd']:+.2f} | DD={obj['2026_stress']['max_dd_pct']}%")
        print(f"  2025 OOS  : PF={obj['2025_base']['profit_factor']} | Net=${obj['2025_base']['net_usd']:+.2f} | DD={obj['2025_base']['max_dd_pct']}% | Mo={obj['2025_profitable_months']}/{obj['2025_total_months']}")
        print(f"  2024 OOS  : PF={obj['2024_base']['profit_factor']} | Net=${obj['2024_base']['net_usd']:+.2f} | DD={obj['2024_base']['max_dd_pct']}%")
        print(f"  Long/Short: Long={b26['long']} | Short={b26['short']}")
        print(f"  Engines   : {obj['2026_by_engine']}")
        ms = [f"{m[4:]}:${b26['monthly'][m]['net_usd']:+5.0f}({b26['monthly'][m]['trades']}t,{b26['monthly'][m]['wr']:.0f}%)" for m in sorted(b26["monthly"])]
        print("  2026 H1   : " + " | ".join(ms[:6]))
        print("  2026 H2   : " + " | ".join(ms[6:]))

    # Strip non-serializable internal numpy maps from ml_out before JSON save
    ml_out_clean = {k: v for k, v in ml_out.items() if not k.startswith("_")}
    payload = {
        "generated_utc": dt.datetime.now(UTC).isoformat(),
        "device": f"{device} ({gpu_name})",
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "engine_standalone": eng_standalone,
        "engine_corr_2025_2026": corr_dict,
        "fusion_results": fusion_results,
        "best_pure_gold_name": best_pg["name"],
        "best_multi_asset_name": best_ma["name"],
        "best_ml_name": best_ml["name"],
        "walkforward_ml": ml_out_clean,
        "gpu_monte_carlo": mc_reports,
        "cpcv_pbo": cpcv_report,
        "plateau_audits": plateau_reports,
    }

    out_path = Path("/content/colab_gpu_results.json") if Path("/content").exists() else (HERE / "results" / "colab_gpu_results.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"\n[DONE] Saved {out_path} ({out_path.stat().st_size:,} bytes) in {time.perf_counter() - t0:.2f}s!")


if __name__ == "__main__":
    main()
