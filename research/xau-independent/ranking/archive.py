"""Fetch pinned paired minute bars. Never run a trading policy during collection."""
import sys, json, hashlib, io, time, calendar
from pathlib import Path
from urllib.request import Request,urlopen
import numpy as np

root=Path(__file__).resolve().parents[1]
out=root/'private'/'ranking-3'
out.mkdir(parents=True,exist_ok=True)
src=json.loads((root/'external.json').read_text())
assert src['commit']=='1d8e4c008fe177be455f6de05f5057ebdde901ae'
def get(side,year,month):
    url='https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/'+src['commit']+f'/xauusd/{side}/m1/xauusd_{side}_m1_{year}_{month:02}.csv'
    for attempt in range(4):
        try:
            with urlopen(Request(url,headers={'Accept':'text/csv,text/plain'}), timeout=35) as response:
                raw=response.read(5000000)
            assert raw.startswith(b'timestamp,open,high,low,close') and len(raw)<5000000
            break
        except Exception:
            if attempt==3: raise
            time.sleep(2**attempt)
    a=np.loadtxt(io.BytesIO(raw),delimiter=',',skiprows=1,dtype='f8')
    a[:,0]/=1000
    lo=calendar.timegm((year,month,1,0,0,0))
    hi=lo+calendar.monthrange(year,month)[1]*86400
    assert a.shape[1]==5 and np.isfinite(a).all() and np.all(a[:,1:]>0)
    assert (a[:,0]%60==0).all() and np.all(np.diff(a[:,0])>0) and lo<=a[0,0] and a[-1,0]<hi
    assert np.all(a[:,2]>=a[:,1:].max(axis=1)) and np.all(a[:,3]<=a[:,1:].min(axis=1))
    return a
files=[]
for year,months in [(2018,range(1,13)),(2019,range(1,13))]:
    for mo in months:
        file=out/f'paired-{year}-{mo:02}.bin'
        if not file.exists():
            b,a=[get(s,year,mo) for s in ('bid','ask')]
            assert np.array_equal(b[:,0],a[:,0])
            rows=np.column_stack([b,a[:,1:]]).astype('<f8')
            assert len(rows)>20000 and np.all(rows[:,5:]>=rows[:,1:5])
            with file.open('xb') as f:rows.tofile(f)
        bits=file.read_bytes()
        files.append([file.name,hashlib.sha256(bits).hexdigest(),len(bits)//72])
        print(file.name,len(bits)//72,flush=True)
index={'source':src['source'],'commit':src['commit'],'files':sorted(files)}
p=out/'archive.json'
if p.exists():assert json.loads(p.read_text())==index
else:
    with p.open('x') as f:json.dump(index,f,indent=2)
