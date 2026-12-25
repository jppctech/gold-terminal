"""Self-contained private Colab reproduction. Only anonymized chart arrays are embedded."""
import base64, hashlib,json
from pathlib import Path

src=Path(__file__).resolve().parent
root=src.parent/'private/vision-7'
cells=[]
def cell(source,kind='code'):
    c={'cell_type':kind,'source':source.strip().splitlines(True),'metadata':{},
       'id':hashlib.sha256(source.encode()).hexdigest()[:12]}
    if kind=='code':c.update(outputs=[],execution_count=None)
    cells.append(c)

cell('''# Tickspire R7 · XAUUSD chart selection

This notebook reproduces the research adapters. It contains normalized closed-candle images as numeric arrays and training labels. It needs a GPU and downloads two pinned public Qwen checkpoints. It uses no broker, journal screenshots, personal account data or Drive mount.

The later and execution rows have label -1. All scoring against user annotations stays local. Keep the five-way label distribution distinct from a probability of profit. The original and corrected trials are both retained.''','markdown')
cell('''from pathlib import Path
import base64, hashlib, subprocess, sys, json, shutil, zipfile
from google.colab import files
root=Path('/content/r7')
root.mkdir(exist_ok=True)
assert not any(root.glob('*-out.zip')), 'Use a fresh runtime to preserve prior work'
def restore(name,encoded,expected):
    raw=base64.b64decode(encoded)
    assert hashlib.sha256(raw).hexdigest()==expected
    (root/name).write_bytes(raw)
''')
for n in ['bootstrap.py','chart.py','fit.py','centered.py','reviews.gz','groups.json','extra.py','two.gz']:
    raw=((root if n.endswith(('.json','.gz')) else src)/n).read_bytes()
    cell(f'restore({n!r},{base64.b64encode(raw).decode()!r},{hashlib.sha256(raw).hexdigest()!r})')
cell('''def launch(script,*args):
    with subprocess.Popen([sys.executable,'-u',str(root/script),*args],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True) as job:
        for line in job.stdout:print(line,end='',flush=True)
        if job.wait():raise RuntimeError('Failed '+script)
launch('bootstrap.py')''')
for s in ['4','2']:
    cell("launch('fit.py', '"+s+"', '6')")
cell("launch('centered.py','cuda')")
cell("launch('extra.py')")
cell('''names=[*root.glob('*-out.zip'),*root.glob('*-answer-cuda.*'),root/'rehearsal.zip']
assert len(names)==7
with zipfile.ZipFile('/content/Tickspire-R7.zip','w') as z:
    for p in sorted(names):
        print(p.name,hashlib.sha256(p.read_bytes()).hexdigest())
        z.write(p,p.name)
files.download('/content/Tickspire-R7.zip')''')
nb={'nbformat':4,'nbformat_minor':5,'metadata':{'accelerator':'GPU','kernelspec':{'name':'python3','display_name':'Python 3'}},'cells':cells}
for c in cells:
    if c['cell_type']=='code':compile(''.join(c['source']),c['id'],'exec')
(root/'Tickspire-R7.ipynb').write_text(json.dumps(nb),encoding='utf-8')
print('Compiled',len(cells),'notebook cells')
