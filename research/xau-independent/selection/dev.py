"""Convert checksummed paired development OHLC arrays. No trading labels."""
from pathlib import Path
import hashlib,json,numpy as np
root=Path(__file__).resolve().parents[1]
out=root/'private'/'selection-4'
out.mkdir(parents=True,exist_ok=True)
source=root.parent/'xau-retest'/'cache'
meta=json.loads((source/'external.json').read_text())
entries=[]
for year in [2022,2023]:
    for month in range(1,13):
        def load(side):
            path=source/'external'/f'xauusd_{side}_m1_{year}_{month:02}.npy'
            assert hashlib.sha256(path.read_bytes()).hexdigest()==meta['files'][path.name]
            v=np.load(path,allow_pickle=False)
            assert np.isfinite(v).all() and np.all(np.diff(v[:,0])>0)
            return v
        b,a=load('bid'),load('ask')
        _,i,j=np.intersect1d(b[:,0],a[:,0],return_indices=True)
        v=np.column_stack([b[i],a[j,1:]]).astype('<f8')
        assert len(v)>20000 and np.all(v[:,5:]>=v[:,1:5])
        dest=out/f'paired-{year}-{month:02}.bin'
        if not dest.exists():
            with dest.open('xb') as fp:v.tofile(fp)
        assert dest.read_bytes()==v.tobytes()
        entries.append([dest.name,hashlib.sha256(v.tobytes()).hexdigest(),len(v)])
(out/'dev.json').write_text(json.dumps(dict(files=entries,commit=meta['commit'])))
print(len(entries),sum(v[2] for v in entries),int(np.min(b[:,0])))
