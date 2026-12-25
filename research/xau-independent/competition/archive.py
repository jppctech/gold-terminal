"""Cache original historical XAUUSD M1 bid and ask daily files for independent replay."""
import concurrent.futures as cf
import datetime as dt
import json, hashlib, lzma, os, threading, time, sys
from pathlib import Path
import numpy as np
import requests

out=Path(__file__).resolve().parents[1]/'private'/'competition-6'
root=out/'raw'
root.mkdir(exist_ok=True,parents=True)
tls=threading.local()
base='https://datafeed.dukascopy.com/datafeed/XAUUSD/'
def fetch(date,side):
    path=root/(date.isoformat()+'-'+side+'.bi5')
    if path.is_file():
        raw=path.read_bytes()
    else:
        if not hasattr(tls,'client'):
            tls.client=requests.Session()
        url=base+f'{date.year}/{date.month-1:02}/{date.day:02}/{side}_candles_min_1.bi5'
        for attempt in range(3):
            try:
                response=tls.client.get(url,timeout=(7,15))
                if response.status_code==404:
                    return None
                response.raise_for_status()
                raw=response.content
                if not raw:
                    return None
                assert len(raw)<300000
                assert len(lzma.decompress(raw,memlimit=128*1024*1024))%24==0
                tmp=path.with_suffix('.part')
                tmp.write_bytes(raw)
                os.replace(tmp,path)
                break
            except (ValueError,requests.RequestException,AssertionError,lzma.LZMAError):
                if attempt==2: raise
                time.sleep(1+attempt)
    content=lzma.decompress(raw,memlimit=128*1024*1024)
    v=np.frombuffer(content,dtype='>u4').reshape(-1,6)[:,[0,1,4,3,2]].astype('float64')
    assert len(v)<=1440 and (np.diff(v[:,0])>0).all() and ((v[:,0]%60)==0).all() and (v[:,0]<86400).all()
    assert (v[:,2]>=v[:,[1,3,4]].max(1)).all() and (v[:,3]<=v[:,[1,2,4]].min(1)).all()
    v[:,1:]/=1000
    return v

def day(date):
    try:
        b=fetch(date,'BID')
        if b is None:return date,None,'no bid'
        a=fetch(date,'ASK')
        if a is None:return date,None,'no ask'
        _,i,j=np.intersect1d(b[:,0],a[:,0],return_indices=True)
        b,a=b[i],a[j]
        good=(a[:,1:]>=b[:,1:]).all(1)&(b[:,3]>0)
        rows=np.column_stack([b[good],a[good,1:]])
        rows[:,0]+=(date-dt.date(1970,1,1)).days*86400
        return date,rows,int(len(b)-len(rows))
    except Exception as e:
        return date,None,'error '+str(e)[:135]
def build(year,probes=False):
    dates=[dt.date(year,1,1)+dt.timedelta(days=i) for i in range((dt.date(year+1,1,1)-dt.date(year,1,1)).days)]
    dates=[d for d in dates if d.weekday()!=5]
    if probes: dates=[dt.date(year,4,10 if year==2008 else 9),dt.date(year,6,17)]
    rows={};missing={};bad=0
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        futures=[pool.submit(day,d) for d in dates]
        for i,f in enumerate(cf.as_completed(futures)):
            date,r,info=f.result()
            if r is None:missing[str(date)]=info
            else:rows[date]=r;bad+=info
            if probes or i%40==39:print(year,i+1,'fetched',len(rows),'missing',len(missing),'invalid',bad,'status',info,flush=True)
            if i==19 and not rows:raise RuntimeError('Feed unavailable')
    if probes:return
    files=[]
    for m in range(1,13):
        v=np.concatenate([rows[d] for d in sorted(rows) if d.month==m]).astype('<f8')
        assert (np.diff(v[:,0])>0).all() and len(v)>=19000
        raw=v.tobytes()
        dest=out/f'paired-{year}-{m:02}.bin'
        if (out/'freeze.json').exists(): assert dest.read_bytes()==raw
        else:dest.write_bytes(raw)
        files.append([dest.name,hashlib.sha256(raw).hexdigest(),len(v)])
    stats=dict(year=year,url=base,missing=missing,files=files,rejected=bad)
    target=out/f'archive-{year}.json'
    if (out/'freeze.json').exists():assert json.loads(target.read_text())==stats
    else:target.write_text(json.dumps(stats,sort_keys=True))
    print(year,len(rows),'paired days',sum(x[2] for x in files),'minutes',len(missing),'unavailable',sum(v.startswith('error') for v in missing.values()),'errors',flush=True)

if __name__=='__main__':
    for y in [2008,2009]:
        build(y,'--probe' in sys.argv)
