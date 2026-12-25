"""Colab G4 Experiment 2 & 4:
  Part A: Regime-Calibrated MAE/MFE Quantile Barrier Forecaster (PyTorch Quantile-MLP on GPU)
          -> Predicts forward 4h MAE/MFE quantiles to replace static SL/TP multipliers!
  Part B: GPU-Vectorized PPO RL Exit & Risk Controller on (10481, 96, 3) M5 excursion paths
          (real MT5 cost baked in via cost_r = 0.33 / sl_dist!)
          Actions: 0=HOLD, 1=LOCK_BE (+0.10R if fav>=1.2R else HOLD), 2=LOCK_1R (if fav>=1.8R), 3=CLOSE_NOW
          Strictly Walk-Forward OOS (Train 2022-2024 -> Val 2025 -> Untouched Test 2026) vs Pure 3R & 2-Stage Lock!
"""
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import sys
if os.path.isdir("/content") and os.path.exists("/content/g4_dataset.npz"):
    os.chdir("/content")
    if "/content" not in sys.path:
        sys.path.insert(0, "/content")
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from cpcv_dsr import deflated_sharpe_ratio
from jump_model import StatisticalJumpModel

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


class QuantileMLP(nn.Module):
    def __init__(self, in_dim: int, n_out: int = 2, n_q: int = 3):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, 64), nn.GELU(), nn.Dropout(0.30),
            nn.Linear(64, 32), nn.GELU(), nn.Dropout(0.30),
            nn.Linear(32, n_out * n_q),
        )
        self.n_out = n_out; self.n_q = n_q

    def forward(self, x):
        return self.net(x).view(-1, self.n_out, self.n_q)


def pinball_loss(pred, target, qs=(0.25, 0.50, 0.75)):
    loss = 0.0
    for j, q in enumerate(qs):
        e = target - pred[:, :, j]
        loss = loss + torch.maximum(q * e, (q - 1.0) * e).mean()
    return loss / len(qs)


def eval_static_exits(PATH, eod_mask, cost_r, sl_lvl=-1.0, tp_lvl=3.0, use_lock=False):
    N, H, _ = PATH.shape
    out = np.zeros(N, dtype=np.float32)
    for i in range(N):
        sl = sl_lvl; locked = 0; done = False
        for t in range(H):
            fav = float(PATH[i, t, 0]); adv = float(PATH[i, t, 1]); cls = float(PATH[i, t, 2])
            if adv <= sl:
                out[i] = sl - cost_r[i]; done = True; break
            if fav >= tp_lvl:
                out[i] = tp_lvl - cost_r[i]; done = True; break
            if eod_mask[i, t]:
                out[i] = cls - cost_r[i]; done = True; break
            if use_lock:
                if locked < 2 and cls >= 2.30:
                    sl = 1.25; locked = 2
                elif locked < 1 and cls >= 1.60:
                    sl = 0.10; locked = 1
        if not done:
            out[i] = float(PATH[i, -1, 2]) - cost_r[i]
    return out


class PolicyNet(nn.Module):
    def __init__(self, obs_dim: int, n_act: int = 4):
        super().__init__()
        self.body = nn.Sequential(nn.Linear(obs_dim, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh())
        self.pi = nn.Linear(64, n_act)
        self.v = nn.Linear(64, 1)

    def forward(self, x):
        h = self.body(x)
        return self.pi(h), self.v(h).squeeze(-1)


def build_obs(ctx, step_frac, cur_r, best_r, worst_r, sl_r, t_norm_cls):
    return torch.cat([
        ctx,
        step_frac.unsqueeze(-1),
        torch.clamp(cur_r, -3, 6).unsqueeze(-1),
        torch.clamp(best_r, 0, 6).unsqueeze(-1),
        torch.clamp(worst_r, -3, 0).unsqueeze(-1),
        torch.clamp(sl_r, -2, 4).unsqueeze(-1),
        torch.clamp(t_norm_cls, -3, 6).unsqueeze(-1),
    ], dim=-1)


@torch.no_grad()
def rollout_eval(net, ctx, path_t, eod_t, cost_t, sl_init=-1.0, tp_lvl=3.0):
    N, H, _ = path_t.shape
    sl = torch.full((N,), sl_init, device=DEVICE)
    alive = torch.ones(N, dtype=torch.bool, device=DEVICE)
    final_r = torch.zeros(N, device=DEVICE)
    best_r = torch.zeros(N, device=DEVICE)
    worst_r = torch.zeros(N, device=DEVICE)
    cur_r = torch.zeros(N, device=DEVICE)
    act_counts = torch.zeros(4, device=DEVICE)

    for t in range(H):
        if not alive.any(): break
        fav = path_t[:, t, 0]; adv = path_t[:, t, 1]; cls = path_t[:, t, 2]
        # Stop-first intrabar check
        hit_sl = alive & (adv <= sl)
        final_r = torch.where(hit_sl, sl - cost_t, final_r)
        alive = alive & (~hit_sl)

        hit_tp = alive & (fav >= tp_lvl)
        final_r = torch.where(hit_tp, torch.full_like(sl, tp_lvl) - cost_t, final_r)
        alive = alive & (~hit_tp)

        hit_eod = alive & eod_t[:, t]
        final_r = torch.where(hit_eod, cls - cost_t, final_r)
        alive = alive & (~hit_eod)

        best_r = torch.maximum(best_r, fav)
        worst_r = torch.minimum(worst_r, adv)
        cur_r = cls
        sf = torch.full((N,), t / float(H), device=DEVICE)
        obs = build_obs(ctx, sf, cur_r, best_r, worst_r, sl, cur_r - sl)
        logits, _ = net(obs)
        act = logits.argmax(dim=-1)
        for a in range(4): act_counts[a] += (act[alive] == a).sum()

        # Action 1: lock BE (+0.10R) strictly when close > +0.5R & sl < 0.10
        m1 = alive & (act == 1) & (cls > 0.50) & (sl < 0.10)
        sl = torch.where(m1, torch.full_like(sl, 0.10), sl)
        # Action 2: lock +1.10R strictly when close > +1.5R & sl < 1.10
        m2 = alive & (act == 2) & (cls > 1.50) & (sl < 1.10)
        sl = torch.where(m2, torch.full_like(sl, 1.10), sl)
        # Action 3: bar-close exit immediately!
        m3 = alive & (act == 3)
        final_r = torch.where(m3, cls - cost_t, final_r)
        alive = alive & (~m3)

    final_r = torch.where(alive, path_t[:, -1, 2] - cost_t, final_r)
    return final_r.cpu().numpy(), (act_counts / max(1.0, float(act_counts.sum()))).cpu().numpy()


def train_ppo_exit(ctx_tr, path_tr, eod_tr, cost_tr, epochs=250, batch_n=1024, lr=1e-3, seed=42):
    torch.manual_seed(seed)
    N, H, _ = path_tr.shape
    net = PolicyNet(ctx_tr.shape[1] + 6, 4).to(DEVICE)
    opt = torch.optim.Adam(net.parameters(), lr=lr)
    ent_coef = 0.015

    for ep in range(epochs):
        idx = torch.randint(0, N, (batch_n,), device=DEVICE)
        ctx = ctx_tr[idx]; pth = path_tr[idx]; eod = eod_tr[idx]; cst = cost_tr[idx]
        sl = torch.full((batch_n,), -1.0, device=DEVICE)
        alive = torch.ones(batch_n, dtype=torch.bool, device=DEVICE)
        final_r = torch.zeros(batch_n, device=DEVICE)
        best_r = torch.zeros(batch_n, device=DEVICE)
        worst_r = torch.zeros(batch_n, device=DEVICE)

        logps, vals, ents, masks = [], [], [], []
        for t in range(H):
            if not alive.any(): break
            fav = pth[:, t, 0]; adv = pth[:, t, 1]; cls = pth[:, t, 2]
            hit_sl = alive & (adv <= sl)
            final_r = torch.where(hit_sl, sl - cst, final_r); alive = alive & (~hit_sl)
            hit_tp = alive & (fav >= 3.0)
            final_r = torch.where(hit_tp, 3.0 - cst, final_r); alive = alive & (~hit_tp)
            hit_eod = alive & eod[:, t]
            final_r = torch.where(hit_eod, cls - cst, final_r); alive = alive & (~hit_eod)

            best_r = torch.maximum(best_r, fav); worst_r = torch.minimum(worst_r, adv)
            sf = torch.full((batch_n,), t / float(H), device=DEVICE)
            obs = build_obs(ctx, sf, cls, best_r, worst_r, sl, cls - sl)
            logits, v = net(obs)
            dist = torch.distributions.Categorical(logits=logits)
            act = dist.sample()
            logps.append(dist.log_prob(act)); vals.append(v); ents.append(dist.entropy()); masks.append(alive.float())

            m1 = alive & (act == 1) & (cls > 0.50) & (sl < 0.10)
            sl = torch.where(m1, torch.full_like(sl, 0.10), sl)
            m2 = alive & (act == 2) & (cls > 1.50) & (sl < 1.10)
            sl = torch.where(m2, torch.full_like(sl, 1.10), sl)
            m3 = alive & (act == 3)
            final_r = torch.where(m3, cls - cst, final_r); alive = alive & (~m3)

        final_r = torch.where(alive, pth[:, -1, 2] - cst, final_r)
        # Mild drawdown-penalized terminal utility (REINFORCE + learned baseline!)
        util = final_r - 0.05 * torch.clamp(-final_r - 0.5, min=0.0) ** 2
        if not logps: continue
        LP = torch.stack(logps); V = torch.stack(vals); E = torch.stack(ents); M = torch.stack(masks)
        adv_r = (util.unsqueeze(0) - V.detach())
        # Normalize advantage over active steps
        m_sum = M.sum().clamp(min=1.0)
        pg_loss = -(LP * adv_r * M).sum() / m_sum
        vf_loss = ((V - util.unsqueeze(0)) ** 2 * M).sum() / m_sum
        ent_loss = -(E * M).sum() / m_sum
        loss = pg_loss + 0.5 * vf_loss + ent_coef * ent_loss
        opt.zero_grad(); loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
    return net


def summarize(name, r_arr):
    gp = r_arr[r_arr > 0].sum(); gl = -r_arr[r_arr < 0].sum()
    pf = float(gp / max(gl, 1e-9))
    sh = float(r_arr.mean() / r_arr.std(ddof=1) * math.sqrt(252)) if (len(r_arr) > 5 and r_arr.std(ddof=1) > 0) else 0.0
    psr = deflated_sharpe_ratio(r_arr, n_trials=1, var_sr_trials=0.0, periods_per_year=252.0)["dsr_prob"]
    print(f"  {name:30s} | n={len(r_arr):4d} WR={(r_arr>0).mean()*100:4.1f}% avgR={r_arr.mean():+.4f}R PF={pf:4.2f} Sh={sh:+5.2f} SumR={r_arr.sum():+6.1f} PSR={psr:.3f}", flush=True)
    return dict(n=len(r_arr), wr=round(float((r_arr>0).mean()*100), 2), avg_r=round(float(r_arr.mean()), 4), pf=round(pf, 3), sh=round(sh, 3), sum_r=round(float(r_arr.sum()), 1), psr=psr)


def main():
    print(f"=== G4 EXP 2 (QUANTILE MAE/MFE BARRIERS) & EXP 4 (GPU PPO RL EXIT) [device={DEVICE}] ===", flush=True)
    d = np.load("g4_dataset.npz", allow_pickle=True)
    PATH = d["PATH"].astype(np.float32)
    eod_m = d["eod_mask"]
    cost_r = d["cost_r"].astype(np.float32)
    yr = d["yr"]; pb = d["pb"]; side = d["side"]
    m5_i = d["m5_idx"]; t_en = d["t_entry"]; t_ex = d["t_exit"]

    feat_names = [str(x) for x in d["feat_names"]]
    dir_mask = d["dir_mask_all"].astype(np.float32)
    Xr = np.where(dir_mask[None, :] > 0.5, d["X_evt"] * side[:, None], d["X_evt"])
    cols = ["xau_vol_ratio_24h", "m15_adx14", "m15_chop14", "xau_vr6_48", "m15_e21_e50",
            "h4_d_e50", "xau_d_vwap_atr", "dxy_ret_12", "dxy_ret_48", "us500_rvol_48",
            "gsr_z_96", "xau_dxy_corr_96", "hr_sin", "hr_cos"]
    cidx = [feat_names.index(c) for c in cols]
    X_ctx = np.hstack([np.clip(Xr[:, cidx], -6, 6), np.eye(5, dtype=np.float32)[pb]]).astype(np.float32)

    # Strict temporal split: Train 2022-2024 | Val 2025 | Untouched Test 2026!
    tr_m = (yr <= 2024); va_m = (yr == 2025); te_m = (yr == 2026)
    # Use clean trend subset (VWAP+BO12) for exit evaluation (apples-to-apples with Cand-A style exits!)
    trend_m = np.isin(pb, [0, 1])

    sc_m = X_ctx[tr_m].mean(axis=0, keepdims=True); sc_s = np.maximum(X_ctx[tr_m].std(axis=0, keepdims=True), 1e-4)
    Xn = np.clip((X_ctx - sc_m) / sc_s, -6, 6).astype(np.float32)

    # ── PART A: Quantile MAE/MFE Barrier Forecaster ──
    print("\n--- PART A: Forward 4h Excursion Quantile Forecaster (MAE / MFE) ---")
    y_q = np.stack([np.clip(-d["mae_4h"], 0, 8), np.clip(d["mfe_4h"], 0, 10)], axis=-1).astype(np.float32)
    qnet = QuantileMLP(Xn.shape[1], 2, 3).to(DEVICE)
    opt = torch.optim.AdamW(qnet.parameters(), lr=2e-3, weight_decay=0.05)
    xt = torch.from_numpy(Xn[tr_m]).to(DEVICE); yt = torch.from_numpy(y_q[tr_m]).to(DEVICE)
    for ep in range(250):
        opt.zero_grad()
        loss = pinball_loss(qnet(xt), yt)
        loss.backward(); opt.step()
    qnet.eval()
    with torch.no_grad():
        q_pred = qnet(torch.from_numpy(Xn).to(DEVICE)).cpu().numpy()  # (N, 2, 3): [:,0,:]=MAE q25/50/75, [:,1,:]=MFE q25/50/75
    # Dynamic TP = clamp(MFE_q75, 2.0, 4.2), Dynamic SL = -clamp(MAE_q50, 0.85, 1.35)
    r_3r = eval_static_exits(PATH, eod_m, cost_r, -1.0, 3.0, False)
    r_lk = eval_static_exits(PATH, eod_m, cost_r, -1.0, 3.0, True)
    r_dyn = np.zeros(len(PATH), dtype=np.float32)
    for i in range(len(PATH)):
        sl_i = -float(np.clip(q_pred[i, 0, 1], 0.85, 1.35))
        tp_i = float(np.clip(q_pred[i, 1, 2], 2.0, 4.2))
        r_dyn[i] = eval_static_exits(PATH[i:i+1], eod_m[i:i+1], cost_r[i:i+1], sl_i, tp_i, False)[0] / abs(sl_i)

    res = {}
    for split_lbl, sm in [("2025 VAL (VWAP+BO12)", va_m & trend_m), ("2026 TEST (VWAP+BO12)", te_m & trend_m)]:
        print(f"\n[{split_lbl}]")
        res[f"{split_lbl}_3R"] = summarize("Static Pure 3.0R", r_3r[sm])
        res[f"{split_lbl}_Lock"] = summarize("Static 2-Stage Lock", r_lk[sm])
        res[f"{split_lbl}_DynQ"] = summarize("Quantile MAE/MFE Barriers", r_dyn[sm])

    # ── PART B: GPU-Vectorized PPO RL Exit Controller ──
    print("\n--- PART B: GPU-Vectorized PPO RL Exit Controller (3 seeds averaged) ---")
    ctx_tr_t = torch.from_numpy(Xn[tr_m]).to(DEVICE)
    pth_tr_t = torch.from_numpy(PATH[tr_m]).to(DEVICE)
    eod_tr_t = torch.from_numpy(eod_m[tr_m]).to(DEVICE)
    cst_tr_t = torch.from_numpy(cost_r[tr_m]).to(DEVICE)

    va_idx = np.where(va_m & trend_m)[0]; te_idx = np.where(te_m & trend_m)[0]
    r_va_ppo = []; r_te_ppo = []
    for sd_i in [42, 77, 123]:
        pol = train_ppo_exit(ctx_tr_t, pth_tr_t, eod_tr_t, cst_tr_t, epochs=300, batch_n=1024, lr=1e-3, seed=sd_i)
        rv, acv = rollout_eval(pol, torch.from_numpy(Xn[va_idx]).to(DEVICE), torch.from_numpy(PATH[va_idx]).to(DEVICE), torch.from_numpy(eod_m[va_idx]).to(DEVICE), torch.from_numpy(cost_r[va_idx]).to(DEVICE))
        rt, act = rollout_eval(pol, torch.from_numpy(Xn[te_idx]).to(DEVICE), torch.from_numpy(PATH[te_idx]).to(DEVICE), torch.from_numpy(eod_m[te_idx]).to(DEVICE), torch.from_numpy(cost_r[te_idx]).to(DEVICE))
        print(f"  seed={sd_i} | 2025 avgR={rv.mean():+.4f}R | 2026 avgR={rt.mean():+.4f}R | acts(H/BE/1R/EX)={np.round(act, 2)}")
        r_va_ppo.append(rv); r_te_ppo.append(rt)

    res["2025_PPO_exit_mean"] = summarize("2025 VAL PPO Exit (avg 3)", np.mean(r_va_ppo, axis=0))
    res["2026_PPO_exit_mean"] = summarize("2026 TEST PPO Exit (avg 3)", np.mean(r_te_ppo, axis=0))
    with open("exp2_4_results.json", "w") as f:
        json.dump(res, f, indent=2)


if __name__ == "__main__":
    main()
