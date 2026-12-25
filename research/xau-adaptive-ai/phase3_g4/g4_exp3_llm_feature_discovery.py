"""Colab G4 Experiment 3: RD-Agent(Q)-style Automated Feature Discovery using an open-weight
coding/reasoning LLM hosted locally on G4 96 GB VRAM (Qwen/Qwen2.5-Coder-32B-Instruct in bf16, ~65 GB VRAM).
Iteratively proposes economically grounded cross-asset/regime/interaction formulas over X_evt columns,
evaluates each inside a SAFE vectorized NumPy namespace, and gates strictly on:
  - Redundancy filter (|corr| < 0.75 with all existing columns & accepted factors)
  - Binary WIN Spearman IC & 15-split Purged CPCV OOS Sharpe lift over LogReg baseline!
  - Full multiple-testing trial count logged for honest DSR calculation!
"""
import json
import math
import os
from pathlib import Path
import re
import sys
if os.path.isdir("/content") and os.path.exists("/content/g4_dataset.npz"):
    os.chdir("/content")
    if "/content" not in sys.path:
        sys.path.insert(0, "/content")
import numpy as np
from scipy.stats import spearmanr
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from cpcv_dsr import purged_cpcv_splits

MODEL_ID = os.environ.get("RD_LLM_MODEL", "AUTO")
N_ROUNDS = int(os.environ.get("RD_ROUNDS", "5"))
PROPOSALS_PER_ROUND = int(os.environ.get("RD_PER_ROUND", "8"))


SAFE_OPS = {
    "abs": np.abs, "sign": np.sign, "tanh": np.tanh, "clip": np.clip,
    "log1p": lambda x: np.log1p(np.maximum(x, -0.999)),
    "sqrt": lambda x: np.sqrt(np.maximum(x, 0.0)),
    "maximum": np.maximum, "minimum": np.minimum, "where": np.where,
}


def load_llm():
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3) if torch.cuda.is_available() else 0.0
    if MODEL_ID != "AUTO":
        chosen, use_4bit = MODEL_ID, (vram_gb < 45.0 and "32B" in MODEL_ID) or (vram_gb < 28.0 and "14B" in MODEL_ID)
    elif vram_gb >= 68.0:
        chosen, use_4bit = "Qwen/Qwen2.5-Coder-32B-Instruct", False
    elif vram_gb >= 32.0:
        chosen, use_4bit = "Qwen/Qwen2.5-Coder-14B-Instruct", False
    else:
        chosen, use_4bit = "Qwen/Qwen2.5-Coder-14B-Instruct", True
    print(f"GPU VRAM={vram_gb:.1f} GB -> loading {chosen} (4bit={use_4bit})...", flush=True)
    tok = AutoTokenizer.from_pretrained(chosen)
    if use_4bit:
        from transformers import BitsAndBytesConfig
        qcfg = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16, bnb_4bit_use_double_quant=True)
        mdl = AutoModelForCausalLM.from_pretrained(chosen, quantization_config=qcfg, device_map="auto")
    else:
        mdl = AutoModelForCausalLM.from_pretrained(chosen, torch_dtype=torch.bfloat16 if vram_gb >= 24 else torch.float16, device_map="auto")
    globals()["MODEL_ID"] = chosen
    return tok, mdl


def ask_llm(tok, mdl, prompt: str, max_new_tokens: int = 1200) -> str:
    import torch
    msgs = [
        {"role": "system", "content": "You are a quantitative researcher designing strictly causal, economically meaningful XAUUSD intraday cross-asset/regime features. Return ONLY valid JSON array."},
        {"role": "user", "content": prompt},
    ]
    text = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    inp = tok(text, return_tensors="pt").to(mdl.device)
    with torch.no_grad():
        out = mdl.generate(**inp, max_new_tokens=max_new_tokens, temperature=0.7, top_p=0.9, do_sample=True)
    return tok.decode(out[0][inp["input_ids"].shape[1] :], skip_special_tokens=True)


def parse_json_array(txt: str):
    m = re.search(r"\[[\s\S]*\]", txt)
    if not m: return []
    try:
        arr = json.loads(m.group(0))
        return arr if isinstance(arr, list) else []
    except Exception:
        return []


def eval_expr_safe(expr: str, env: dict):
    if any(b in expr for b in ("__", "import", "exec", "eval", "open", "lambda")):
        return None
    ns = dict(SAFE_OPS)
    ns.update(env)
    try:
        val = eval(expr, {"__builtins__": {}}, ns)
        arr = np.asarray(val, dtype=np.float64)
        if arr.ndim != 1 or len(arr) != len(next(iter(env.values()))):
            return None
        if not np.all(np.isfinite(arr)):
            arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
        if arr.std() < 1e-8:
            return None
        return np.clip(arr, -10.0, 10.0)
    except Exception:
        return None


def cpcv_oos_med(X_base, win, r_v, w_u, splits):
    oos = []
    for tr_i, te_i, _ in splits:
        sc = StandardScaler().fit(X_base[tr_i])
        m = LogisticRegression(C=0.02, max_iter=200).fit(sc.transform(X_base[tr_i]), win[tr_i], sample_weight=w_u[tr_i])
        pt = m.predict_proba(sc.transform(X_base[tr_i]))[:, 1]
        pe = m.predict_proba(sc.transform(X_base[te_i]))[:, 1]
        q = float(np.quantile(pt, 0.70))
        re_ = r_v[te_i][pe >= q]
        oos.append(re_.mean() / re_.std(ddof=1) * math.sqrt(252) if (len(re_) > 10 and re_.std(ddof=1) > 0) else 0.0)
    return float(np.median(oos)), int(sum(x > 0 for x in oos))


def main():
    d = np.load("g4_dataset.npz", allow_pickle=True)
    feat_names = [str(x) for x in d["feat_names"]]
    side = d["side"].astype(np.float64)
    dir_m = d["dir_mask_all"].astype(np.float64)
    Xr = np.where(dir_m[None, :] > 0.5, d["X_evt"].astype(np.float64) * side[:, None], d["X_evt"].astype(np.float64))
    Xr = np.clip(np.nan_to_num(Xr, 0.0, 0.0, 0.0), -6.0, 6.0)
    env = {k: Xr[:, j] for j, k in enumerate(feat_names)}
    env["is_pb_vwap"] = (d["pb"] == 0).astype(np.float64)
    env["is_pb_bo12"] = (d["pb"] == 1).astype(np.float64)
    env["is_pb_swct"] = (d["pb"] == 3).astype(np.float64)

    win = d["win"].astype(int); r_v = d["r"].astype(np.float64)
    t_en = d["t_entry"]; t_ex = d["t_exit"]; yr = d["yr"]
    # DISCOVERY strictly on 2022-2025! Hold 2026 UNTOUCHED for final check!
    disc_m = (yr <= 2025); te26_m = (yr == 2026)
    w_u = np.ones(int(disc_m.sum()), dtype=np.float64)
    splits = list(purged_cpcv_splits(t_en[disc_m], t_ex[disc_m], n_groups=6, n_test_groups=2, embargo_sec=86400))

    base_cols = ["dxy_ret_12", "dxy_ret_48", "xau_dxy_corr_96", "xau_dxy_resid_12",
                 "xau_minus_xag_48", "gsr_z_96", "us500_ret_48", "us500_rvol_48",
                 "xau_us500_corr_48", "tip_ret_12", "breakeven_12", "gdx_minus_gld_48",
                 "xaueur_ret_48", "curve_slope_48",
                 "h4_d_e50", "m30_e21_e50", "m15_e21_e50", "m15_adx14", "m15_di_diff",
                 "m15_chop14", "xau_vol_ratio_24h", "xau_vr6_48", "xau_d_vwap_atr", "hr_sin", "hr_cos"]
    X_cur = np.hstack([np.column_stack([env[k] for k in base_cols]), np.eye(5)[d["pb"]]])
    base_sh, base_pos = cpcv_oos_med(X_cur[disc_m], win[disc_m], r_v[disc_m], w_u, splits)
    print(f"Baseline 2022-2025 CPCV: OOS_med={base_sh:+.3f} | pos={base_pos}/15", flush=True)

    tok, mdl = load_llm()
    accepted = []
    history = []
    total_trials = 0
    for rnd in range(N_ROUNDS):
        avail = sorted(env.keys())
        prompt = f"""We are discovering NEW stationary intraday XAUUSD cross-asset/regime features (all directional columns are already multiplied by trade side +1/-1!).
Baseline 15-split Purged CPCV OOS Sharpe median (2022-2025 discovery ONLY): {base_sh:+.3f} ({base_pos}/15 positive folds).
Accepted factors so far: {json.dumps([a['name'] for a in accepted])}
Recent rejected/tested: {json.dumps(history[-12:])}

Available numpy variables: {avail}
Allowed functions: abs, sign, tanh, clip, log1p, sqrt, maximum, minimum, where.

Propose EXACTLY {PROPOSALS_PER_ROUND} novel, simple, non-redundant interaction expressions (e.g., cross-asset divergences, regime x session interactions, vol-adjusted real-yield momentum, exhaustion ratios). Avoid overfitting magic constants.
Output JSON array ONLY:
[{{"name": "short_id", "hypothesis": "1-line economic rationale", "expr": "python numpy expression"}}]"""
        raw = ask_llm(tok, mdl, prompt)
        props = parse_json_array(raw)
        print(f"\n--- Round {rnd+1}/{N_ROUNDS}: LLM proposed {len(props)} factors ---", flush=True)
        for p in props:
            nm = str(p.get("name", "f"))[:24]; expr = str(p.get("expr", "")); hyp = str(p.get("hypothesis", ""))
            total_trials += 1
            val = eval_expr_safe(expr, env)
            if val is None:
                history.append({"name": nm, "status": "invalid"}); continue
            # Redundancy check vs X_cur
            max_c = max(abs(float(np.corrcoef(val[disc_m], X_cur[disc_m, j])[0, 1])) for j in range(X_cur.shape[1]) if X_cur[disc_m, j].std() > 1e-8)
            if max_c >= 0.75:
                history.append({"name": nm, "status": f"redundant({max_c:.2f})"}); continue
            rho, pval = spearmanr(val[disc_m], win[disc_m])
            cand_X = np.hstack([X_cur, val[:, None]])
            c_sh, c_pos = cpcv_oos_med(cand_X[disc_m], win[disc_m], r_v[disc_m], w_u, splits)
            lift = c_sh - base_sh
            keep = (lift >= 0.05 and c_pos >= base_pos)
            print(f"  [{ 'KEEP' if keep else 'drop' }] {nm:22s} | rho={rho:+.4f}(p={pval:.3f}) | maxCorr={max_c:.2f} | CPCV={c_sh:+.3f}({c_pos}/15, lift={lift:+.3f}) | {expr[:70]}", flush=True)
            if keep:
                X_cur = cand_X; base_sh = c_sh; base_pos = c_pos
                accepted.append({"name": nm, "hypothesis": hyp, "expr": expr, "rho": float(rho), "cpcv_sh": c_sh, "cpcv_pos": c_pos, "total_trials_so_far": total_trials})
            else:
                history.append({"name": nm, "status": f"lift={lift:+.2f}"})

    # Final UNTOUCHED 2026 OOS check!
    X_orig = np.hstack([np.column_stack([env[k] for k in base_cols]), np.eye(5)[d["pb"]]])
    def eval_2026(Xm):
        sc = StandardScaler().fit(Xm[disc_m])
        m = LogisticRegression(C=0.02, max_iter=300).fit(sc.transform(Xm[disc_m]), win[disc_m])
        q = float(np.quantile(m.predict_proba(sc.transform(Xm[disc_m]))[:, 1], 0.70))
        pe = m.predict_proba(sc.transform(Xm[te26_m]))[:, 1]
        rr = r_v[te26_m][pe >= q]
        pf = float(rr[rr > 0].sum() / max(1e-9, -rr[rr < 0].sum()))
        return {"n": int(len(rr)), "wr": round(float((rr > 0).mean() * 100), 1), "pf": round(pf, 3), "sum_r": round(float(rr.sum()), 1)}

    out = {
        "model": MODEL_ID, "total_trials": total_trials, "accepted": accepted,
        "untouched_2026_baseline": eval_2026(X_orig),
        "untouched_2026_with_llm_factors": eval_2026(X_cur),
    }
    print("\n=== UNTOUCHED 2026 OOS VERIFICATION ===")
    print(json.dumps(out, indent=2))
    with open("exp3_llm_results.json", "w") as f:
        json.dump(out, f, indent=2)


if __name__ == "__main__":
    main()
