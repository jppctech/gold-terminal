"""Compare broker minute-to-minute changes with timestamped gold from another feed.
This data is only for timestamp checks. No external prices enter trading rules."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,hashlib,io,urllib.request
import numpy as np,pandas as pd
HOME=Path(__file__).resolve().parent
LOCAL=HOME/'cache'
LOCAL.mkdir(exist_ok=True)
HIST=HOME.parent/'xau-retest'/'cache'
REF='1d8e4c008fe177be455f6de05f5057ebdde901ae'
SRC='https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/'+REF+'/xauusd/bid/m1/'
def month(ym):
    name='xauusd_bid_m1_'+ym.replace('-','_')
    part=HIST/'external'/(name+'.npy')
    if part.exists():
        meta=json.loads((HIST/'external.json').read_text())
        assert meta['commit']==REF and hashlib.sha256(part.read_bytes()).hexdigest()==meta['files'][part.name]
        return np.load(part,allow_pickle=False)[:,[0,4]]
    local=LOCAL/(name+'.npy')
    if local.exists():return np.load(local,allow_pickle=False)
    data=urllib.request.urlopen(SRC+name+'.csv',timeout=24).read(5_000_000)
    if not data.startswith(b'timestamp,open,high,low,close') or len(data)>=5000000:raise ValueError(name)
    a=np.loadtxt(io.BytesIO(data),delimiter=',',skiprows=1,dtype='f8',usecols=[0,4])
    a[:,0]/=1000
    assert np.isfinite(a).all() and (np.diff(a[:,0])>0).all() and (a[:,0]%60==0).all()
    assert str(pd.to_datetime(a[0,0],unit='s'))[:7]==ym and str(pd.to_datetime(a[-1,0],unit='s'))[:7]==ym
    np.save(local,a,allow_pickle=False)
    return a
def compare(ym,t,ret):
    a=month(ym)
    times=a[:,0].astype('i8')//60
    change=np.diff(a[:,1],prepend=a[0,1])
    keep=(times%1440>=6*60)&(times%1440<18*60)&(change!=0)&(np.diff(times,prepend=0)==1)
    u=times[keep];r=change[keep]
    series=[]
    for offset in [0,1,2,3,4]:
        q=u+offset*60
        j=t.searchsorted(q)
        ok=(t[j]==q)&(t[j-1]==q-1)
        b=ret[j[ok]];v=r[ok]
        tab=pd.DataFrame(dict(day=u[ok]//1440,a=b*b,b=v*v,c=b*v,n=1)).groupby('day').sum()
        s=(tab.c/np.sqrt(tab.a*tab.b)).where(tab.n>=120)
        series.append(s.rename(str(offset)))
    return pd.concat(series,axis=1).dropna()
def build():
    a=np.load(HIST/'M1.npy',mmap_mode='r',allow_pickle=False)
    t=a['time']//60;ret=np.diff(a['close'],prepend=0)
    dates=pd.date_range('2010-01','2026-07',freq='MS').strftime('%Y-%m').tolist()
    def fetch(ym):
        try:return compare(ym,t,ret)
        except Exception as e:print('Clock sample unavailable',ym,str(e)[:62],flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        chunks=list(pool.map(fetch,dates[::-1]))
    tab=pd.concat([a for a in chunks if a is not None]).sort_index()
    idx=pd.to_datetime(tab.index,unit='D',utc=True)+pd.Timedelta(hours=12)
    hel=idx.tz_convert('Europe/Helsinki').hour-12
    best=tab.idxmax(axis=1).astype(int)
    out=pd.DataFrame(dict(date=idx.strftime('%Y-%m-%d'),helsinki=hel,observed=best,alignment=tab.max(axis=1).round(6)))
    out.to_csv(HOME/'alignment.csv',index=False)
    print('UTC checks',len(tab),'median',out.alignment.median(),'diff',sum(out.observed!=out.helsinki))
    print(pd.crosstab(out.date.str[:4],out.observed-out.helsinki))
if __name__=='__main__':build()
