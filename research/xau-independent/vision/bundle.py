"""Check the saved downloads against the digests printed on Colab and package locally."""
from pathlib import Path
import hashlib, json, sys, zipfile
import numpy as np
from centered import load

src=Path(__file__).resolve().parent
root=src.parent/'private/vision-7'
checks=Path(sys.argv[1]) if len(sys.argv)>1 else src/'colab-sha256.txt'
files={}
for row in checks.read_text().splitlines():
    sha,n=row.split()
    assert n not in files and Path(n).name==n
    assert hashlib.sha256((root/n).read_bytes()).hexdigest()==sha
    files[n]=sha
assert set(files)=={s+n for s in ('4','2') for n in ('-out.zip','-answer-cuda.npz','-answer-cuda.json')}|{'rehearsal.zip'}
for s in ('4','2'):
    h,w,_,sha=load(root,s)
    with np.load(root/(s+'-answer-cuda.npz'),allow_pickle=False) as params:
        assert str(params['letters'])=='ABCDN'
        logits=h.numpy().astype(float)@(w.numpy()+params['delta'].astype(float)).T+params['bias']
    info=json.loads((root/(s+'-answer-cuda.json')).read_bytes())
    assert info['sha']==sha
    expected=np.array(info['tuned'])
    assert logits.shape==expected.shape==(472,5)
    err=float(abs(logits-expected).max())
    assert err<.0001 and np.array_equal(logits.argmax(1),expected.argmax(1))
    print(s,'B corrected logits reconstructed',len(logits),err)
for name in ['numeric-weights.json','rehearsal.json','Tickspire-R7.ipynb','freeze.json','comparison.json','check-extra.json']:
    files[name]=hashlib.sha256((root/name).read_bytes()).hexdigest()
name=root/'Tickspire-R7-research.zip'
with zipfile.ZipFile(name,'w',zipfile.ZIP_DEFLATED) as out:
    for n in files:out.write(root/n,n)
    out.writestr('sha256.txt',''.join(f'{v}  {n}\n' for n,v in files.items()))
    out.writestr('README.txt','Private research export. Requires the pinned base models in the notebook.\n'
        'The out archives hold rank-eight language adapters and cached activations.\n'
        'The answer-cuda files implement the separate corrected readout.\n'
        'The rehearsal files use additional labels and are excluded from evaluation.\n'
        'The portable selector is numeric-weights.json. None of these models passed promotion.\n')
with zipfile.ZipFile(name) as data:
    assert data.testzip() is None
    for n,v in files.items():assert hashlib.sha256(data.read(n)).hexdigest()==v
print('Verified',name.name,name.stat().st_size)
