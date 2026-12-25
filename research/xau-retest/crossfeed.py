"""Retrieve public XAUUSD minute CSVs only. Secondary sensitivity, never mixed into MT5."""
from history import *
import urllib.request as url, urllib.error, csv, io
REF='1d8e4c008fe177be455f6de05f5057ebdde901ae'
SOURCE='https://github.com/3650326613-png/dukascopy_xauusd_1m_data'
def fetch(y,m,side,commit):
    # Hardcoded filenames only. Validate the file format and a month boundary before caching.
    name=f'xauusd_{side}_m1_{y}_{m:02}.csv'
    folder=CACHE/'external'
    folder.mkdir(exist_ok=True)
    dest=folder/(name[:-4]+'.npy')
    if dest.exists():return dest
    target=f'https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/{commit}/xauusd/{side}/m1/{name}'
    req=url.Request(target,headers={'User-Agent':'XAUUSD-retest-study/1.0','Accept':'text/csv,text/plain'})
    with url.urlopen(req,timeout=20) as fp:
        data=fp.read(5000000)
    if not data.startswith(b'timestamp,open,high,low,close') or len(data)>=5000000:
        raise ValueError(name+' invalid columns or unexpected size')
    a=np.loadtxt(io.BytesIO(data),delimiter=',',skiprows=1,dtype='f8')
    lo=sec(f'{y}-{m:02}-01')
    hi=sec(f'{y+m//12}-{m%12+1:02}-01')
    a[:,0]/=1000
    if not (a.shape[1]==5 and np.isfinite(a).all() and a[:,0].min()>=lo and a[:,0].max()<hi and
        (np.diff(a[:,0])>0).all() and (a[:,0]%60==0).all() and a[:,1:].min()>0 and
        (a[:,2]>=a[:,1:].max(axis=1)).all() and (a[:,3]<=a[:,1:].min(axis=1)).all()):
        raise ValueError(name+' data check failed')
    write_arr(dest,a)
    return dest
if __name__=='__main__':
    # Select a separate period from the public archive only for robustness checks.
    # Do not fetch code, docs or instruments other than the two XAUUSD OHLC series.
    files={}
    for year in range(2022,2027):
        for month in range(1,13 if year<2026 else 8):
            for side in ['bid','ask']:
                for attempt in range(3):
                    try:
                        p=fetch(year,month,side,REF)
                        break
                    except urllib.error.HTTPError as exc:
                        if exc.code in (401,403,404,429) or attempt==2:raise
                        time.sleep(2)
                    except (TimeoutError,urllib.error.URLError):
                        if attempt==2:raise
                        time.sleep(2)
                files[p.name]=checksum(p)
                time.sleep(.3)
            print(year,month,'ready',flush=True)
        dump(dict(url=SOURCE,commit=REF,files=files),CACHE/'external.json')
