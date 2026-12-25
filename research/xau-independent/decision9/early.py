"""Disjoint 2009 benchmark. This is a bid-only dataset with a simulated ask."""
from pathlib import Path
import requests,datetime as dt,hashlib,numpy as np,json
out=Path(__file__).resolve().parent.parent/'private'/'decision-9'
slug='Adhitiad/xauusd-2009-2026'
rev='ee8d4dcfb4190903b253fa69ce7d5707ac9b6a0b'
name='DAT_MT_XAUUSD_M1_2009.csv'
meta=requests.get(f'https://huggingface.co/api/datasets/{slug}/tree/{rev}',timeout=25)
meta.raise_for_status()
entry=next(v for v in meta.json() if v['path']==name)
p=out/name
if not p.exists():
    r=requests.get(f'https://huggingface.co/datasets/{slug}/resolve/{rev}/{name}',timeout=90)
    r.raise_for_status()
    p.write_bytes(r.content)
raw=p.read_bytes()
assert entry['size']==len(raw)
sha=hashlib.sha256(raw).hexdigest()
if 'lfs' in entry:assert sha==entry['lfs']['oid']
print(len(raw),sha,raw[:92],raw[-92:])
tz=dt.timezone(dt.timedelta(hours=-5))
rows=[]
for row in raw.decode('utf-8-sig').splitlines():
    if not row:continue
    date,hh,o,h,l,c,v=row.split(',')
    t=dt.datetime.fromisoformat(date.replace('.','-')+'T'+hh).replace(tzinfo=tz)
    assert t.year==2009
    rows.append([int(t.timestamp()),float(o),float(h),float(l),float(c)])
data=np.array(rows,dtype='<f8')
assert np.isfinite(data).all() and (np.diff(data[:,0])>0).all()
assert (data[:,1:] > 0).all() and (data[:,2]>=data[:,1:].max(1)).all() and (data[:,3]<=data[:,1:].min(1)).all()
assert np.all(data[:,0]%60==0)
t0=int(dt.datetime(2009,10,1,tzinfo=dt.timezone.utc).timestamp())
t1=int(dt.datetime(2010,1,1,tzinfo=dt.timezone.utc).timestamp())
test=data[(data[:,0]>=t0)&(data[:,0]<t1)]
assert len(test)>55000
b=test.tobytes()
(out/'early.bin').write_bytes(b)
note={'repo':slug,'revision':rev,'raw':sha,'n':len(test),'sha':hashlib.sha256(b).hexdigest()}
print(note)
(out/'early.json').write_text(json.dumps(note))
