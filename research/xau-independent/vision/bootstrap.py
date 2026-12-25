# Run in an isolated process so the Colab kernel keeps its original imports.
from pathlib import Path
import subprocess as sp,sys,os
root=Path('/content/r7')
root.mkdir(exist_ok=True)
os.chdir(root)
os.environ['HF_HUB_DISABLE_PROGRESS_BARS']='1'
g=sp.check_output(['nvidia-smi','--query-gpu=name,memory.total','--format=csv,noheader'],text=True).strip()
print(g,flush=True)
def pip(*args):
    sp.run([sys.executable,'-m','pip','install','-q','--disable-pip-version-check',*args],check=True)
if 'T4' in g:
    probe=sp.run([sys.executable,'-c','import torch;print(torch.__version__,torch.cuda.get_arch_list()); print(torch.ones(2,device="cuda")+1)'])
    if probe.returncode:
        pip('torch==2.8.0','torchvision==0.23.0','torchaudio==2.8.0','--index-url','https://download.pytorch.org/whl/cu126')
pip('transformers==5.5.4','safetensors','accelerate')
import torch
from transformers import Qwen3_5ForConditionalGeneration,AutoProcessor
print(torch.__version__,torch.ones(2,device='cuda')+1,flush=True)
from huggingface_hub import snapshot_download
for size,rev in [('4','851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a'),('2','15852e8c16360a2fea060d615a32b45270f8a8fc')]:
    print('Loading pinned',size,flush=True)
    snapshot_download('Qwen/Qwen3.5-'+size+'B',revision=rev,local_dir=size+'b',allow_patterns=['*.json','*.safetensors','*.jinja','*.txt'])
    print(size,'ready',flush=True)
