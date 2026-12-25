"""Verify pinned paired XAUUSD OHLC bars without opening replay results."""
import calendar, hashlib, json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np

root=Path(__file__).resolve().parents[1]
out=root/'private'/'confirmation-5'
out.mkdir(parents=True,exist_ok=True)
# The previous round's collector also executes at import time. Reuse the
# validated pinned source, leaving that round and all its files untouched.
from urllib.request import urlopen,Request
from io import BytesIO
import time
src=json.loads((root/'external.json').read_text())
assert src['commit']=='1d8e4c008fe177be455f6de05f5057ebdde901ae'

def fetch(pair):
    year, mo=pair
    dest=out/f'paired-{year}-{mo:02}.bin'
    if not dest.exists():
        data=[]
        for side in ['bid','ask']:
            url='https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/'+src['commit']+f'/xauusd/{side}/m1/xauusd_{side}_m1_{year}_{mo:02}.csv'
            for i in range(4):
                try:
                    with urlopen(Request(url,headers={'Accept':'text/csv,text/plain'}),timeout=55) as r:
                        raw=r.read(5000000)
                    assert raw.startswith(b'timestamp,open,high,low,close') and len(raw)<5000000
                    a=np.loadtxt(BytesIO(raw),delimiter=',',skiprows=1,dtype='f8')
                    break
                except Exception:
                    if i==3:raise
                    time.sleep(2**i)
            a[:,0]/=1000
            data.append(a)
        b,a=data
        assert np.array_equal(b[:,0],a[:,0])
        rows=np.column_stack([b,a[:,1:]]).astype('<f8')
    else:rows=np.fromfile(dest,dtype='<f8').reshape(-1,9)
    lo=calendar.timegm((year,mo,1,0,0,0))
    hi=lo+calendar.monthrange(year,mo)[1]*86400
    assert len(rows)>20000 and np.isfinite(rows).all() and np.all(rows[:,1:]>0)
    assert (rows[:,0]%60==0).all() and np.all(np.diff(rows[:,0])>0) and lo<=rows[0,0] and rows[-1,0]<hi
    for k in [1,5]:
        assert np.all(rows[:,k+1]>=rows[:,k:k+4].max(axis=1)) and np.all(rows[:,k+2]<=rows[:,k:k+4].min(axis=1))
    assert np.all(rows[:,5:]>=rows[:,1:5])
    if not dest.exists():
        with dest.open('xb') as f:rows.tofile(f)
    return [dest.name,hashlib.sha256(dest.read_bytes()).hexdigest(),len(rows)]

with ThreadPoolExecutor(4) as pool:
    files=list(pool.map(fetch,[(y,m) for y in [2011,2012] for m in range(1,13)]))
index={'source':src['source'],'commit':src['commit'],'files':files}
p=out/'second-archive.json'
if p.exists():assert json.loads(p.read_text())==index
else:
    with p.open('x') as f:json.dump(index,f,indent=2)
print(len(files),'held-out months',sum(f[2] for f in files),'paired rows')
