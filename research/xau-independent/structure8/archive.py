"""Fetch the previously unused paired archive. Do not score during collection."""
from pathlib import Path
from io import BytesIO
import numpy as np,requests,hashlib,json,calendar
out=Path(__file__).resolve().parents[1]/'private/structure-8'
rev='1d8e4c008fe177be455f6de05f5057ebdde901ae'
source='https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/'+rev+'/xauusd/'
def read(side):
    name=f'xauusd_{side}_m1_2026_08.csv'
    p=out/name
    if not p.exists():
        r=requests.get(source+side+'/m1/'+name,timeout=40)
        r.raise_for_status()
        assert r.content.startswith(b'timestamp,open,high,low,close') and len(r.content)<5000000
        p.write_bytes(r.content)
    v=np.loadtxt(BytesIO(p.read_bytes()),skiprows=1,delimiter=',',dtype='f8')[:,:5]
    v[:,0]/=1000
    assert len(v)>20000 and np.isfinite(v).all() and (np.diff(v[:,0])>0).all()
    assert calendar.timegm((2026,8,1,0,0,0))<=v[0,0]<=v[-1,0]<calendar.timegm((2026,9,1,0,0,0))
    assert (v[:,0]%60==0).all() and (v[:,3]>0).all()
    assert (v[:,2]>=v[:,1:].max(1)).all() and (v[:,3]<=v[:,1:].min(1)).all()
    return v
b,a=read('bid'),read('ask')
_,i,j=np.intersect1d(b[:,0],a[:,0],return_indices=True)
v=np.column_stack([b[i],a[j,1:]]).astype('<f8')
assert (v[:,5:]>=v[:,1:5]).all()
p=out/'august.bin'
if not p.exists():p.write_bytes(v.tobytes())
assert p.read_bytes()==v.tobytes()
summary=dict(source=source,sha=hashlib.sha256(p.read_bytes()).hexdigest(),paired=len(v),bid=len(b),ask=len(a))
print(summary)
(out/'archive.json').write_text(json.dumps(summary))
