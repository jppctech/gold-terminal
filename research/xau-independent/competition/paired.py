"""Construct checksummed monthly bid/ask inputs. Do not compute policy scores here."""
import calendar, hashlib, json
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parents[1]
source=root.parent/'xau-retest'/'cache'
meta=json.loads((source/'external.json').read_text())
out=root/'private'/'competition-6'
out.mkdir(exist_ok=True,parents=True)
files=[]
for m in [5,6,7]:
    def load(side):
        p=source/'external'/f'xauusd_{side}_m1_2026_{m:02}.npy'
        assert hashlib.sha256(p.read_bytes()).hexdigest()==meta['files'][p.name]
        v=np.load(p,allow_pickle=False)
        assert v.shape[1]==5 and np.isfinite(v).all() and (v[:,1:]>0).all()
        assert np.all(np.diff(v[:,0])>0) and (v[:,0]%60==0).all()
        assert (v[:,2]>=v[:,1:].max(1)).all() and (v[:,3]<=v[:,1:].min(1)).all()
        assert calendar.timegm((2026,m,1,0,0,0))<=v[0,0] and v[-1,0]<calendar.timegm((2026,m+1,1,0,0,0))
        return v
    b,a=load('bid'),load('ask')
    _,i,j=np.intersect1d(b[:,0],a[:,0],return_indices=True)
    v=np.column_stack([b[i],a[j,1:]]).astype('<f8')
    assert len(v)>20000 and np.all(v[:,5:]>=v[:,1:5])
    dest=out/f'paired-2026-{m:02}.bin'
    if not dest.exists():
        with dest.open('xb') as f:v.tofile(f)
    assert dest.read_bytes()==v.tobytes()
    files.append([dest.name,hashlib.sha256(v.tobytes()).hexdigest(),len(v),len(b)-len(v),len(a)-len(v)])
manifest=json.dumps(dict(files=files,commit=meta['commit']))
if not (out/'paired.json').exists():(out/'paired.json').write_text(manifest)
assert (out/'paired.json').read_text()==manifest
print(meta['commit'],[r[2:] for r in files])
