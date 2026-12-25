# Phase 3 — Colab G4 GPU Experiment Suite

All datasets and GPU experiment scripts are built, zero-lookahead verified, and ready to run on your **Colab G4 (`RTX PRO 6000 Blackwell`, 96 GB VRAM)** runtime.

## Step 1 — One-Time Sign-In (Run in Your Own PowerShell Terminal)
There is no `colab whoami` in `google-colab-cli 0.8.1`; running `colab usage` triggers the one-time OAuth flow and prints your compute-unit balance. Do **not** paste tokens/codes into chat:
```powershell
colab usage
```
Sign in with your Chrome profile for `genxgaming27@gmail.com`.

## Step 2 — Launch Named G4 Session & Upload Bundle (`g4_dataset.npz` = `18.20 MB`)
```powershell
cd d:\new-projects-2026\Personal\gold-terminal\research\xau-adaptive-ai
colab new -s xau-g4 --gpu G4
colab upload -s xau-g4 phase3_g4/bundle/g4_dataset.npz /content/g4_dataset.npz
colab upload -s xau-g4 cpcv_dsr.py /content/cpcv_dsr.py
colab upload -s xau-g4 jump_model.py /content/jump_model.py
```

## Step 3 — Run Experiments (Fastest -> Heaviest)
`colab exec -f` runs a local Python file directly inside the G4 kernel (`--timeout 0` avoids silent-download timeouts):
```powershell
# 1. TCN + Patch-Transformer vs LogReg on ALL-5 (15-split Purged CPCV + WF, ~2 min on G4)
colab exec -s xau-g4 --timeout 0 -f phase3_g4/g4_exp1_tcn_transformer.py

# 2. MAE/MFE Quantile Barriers + GPU-Vectorized PPO RL Exit Controller (~1 min on G4)
colab exec -s xau-g4 --timeout 0 -f phase3_g4/g4_exp2_vol_barriers_and_rl.py

# 3. RD-Agent(Q)-style Qwen2.5-Coder-32B Automated Alpha Discovery (~10-15 min on G4 96GB)
colab install -s xau-g4 transformers accelerate
colab exec -s xau-g4 --timeout 0 -f phase3_g4/g4_exp3_llm_feature_discovery.py
```

## Step 4 — Download Results & STOP G4 Immediately (Billing Safety!)
```powershell
colab download -s xau-g4 /content/exp1_results.json phase3_g4/exp1_results.json
colab download -s xau-g4 /content/exp2_4_results.json phase3_g4/exp2_4_results.json
colab download -s xau-g4 /content/exp3_llm_results.json phase3_g4/exp3_llm_results.json
colab stop -s xau-g4
colab sessions
```
