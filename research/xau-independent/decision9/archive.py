"""Fetch only the preregistered tick partitions. No trading decisions here."""
import requests, hashlib, json, numpy as np, pyarrow.parquet as pq, calendar
from pathlib import Path
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
rev='de2b2a3f76b7e715e28a9074c2aa91247624a4a5'
slug='Arpanbh/xauusd-ticks'
out=Path(__file__).resolve().parent.parent/'private'/'decision-9'
out.mkdir(parents=True,exist_ok=True)
s=requests.Session()
s.mount('https://',HTTPAdapter(max_retries=Retry(total=3,backoff_factor=1,status_forcelist=(429,502,503,504))))
def read(url):
    response=s.get(url,timeout=90)
    response.raise_for_status()
    return response
def sha(b):return hashlib.sha256(b).hexdigest()
meta={'repo':slug,'revision':rev,'months':[]}
for month in (10,11,12):
    key=f'2024-{month}'
    group=f'year=2024/month={month}'
    files=read(f'https://huggingface.co/api/datasets/{slug}/tree/{rev}/{group}').json()
    parts=[]
    start=calendar.timegm((2024,month,1,0,0,0))*1000
    end=start+calendar.monthrange(2024,month)[1]*86400000
    raw=out/(key+'.bin')
    tmp=out/(key+'.part')
    n=0
    with tmp.open('wb') as f:
        for i,entry in enumerate(sorted(files,key=lambda e:e['path'])):
            name=f'XAUUSD-{key}-part{i:04d}.parquet'
            assert entry['path']==group+'/'+name and entry['size']<100_000_000
            p=out/name
            if not p.exists():
                b=read(f'https://huggingface.co/datasets/{slug}/resolve/{rev}/{group}/{name}').content
                assert sha(b)==entry['lfs']['oid']
                p.write_bytes(b)
            assert sha(p.read_bytes())==entry['lfs']['oid']
            t=pq.ParquetFile(p).read(columns=['timestamp','bid_price','ask_price'])
            ms=t.column(0).to_numpy().astype('datetime64[ms]').astype('int64')
            bid,ask=[t.column(j).to_numpy() for j in (1,2)]
            assert len(ms) and ms.min()>=start and ms.max()<end and (np.diff(ms)>=0).all()
            assert np.isfinite(bid).all() and np.isfinite(ask).all() and (bid>0).all() and (ask>=bid).all()
            if n: assert ms[0]>=last
            else: first=int(ms[0])
            last=int(ms[-1])
            np.column_stack((ms,bid,ask)).astype('<f8').tofile(f)
            parts.append([name,entry['lfs']['oid'],len(ms)])
            n+=len(ms)
    assert n>100000
    digest=sha(tmp.read_bytes())
    if raw.exists():assert sha(raw.read_bytes())==digest
    tmp.replace(raw)
    meta['months'].append(dict(key=key,parts=parts,n=n,sha=digest,first=first,last=last))
    print(key,n,digest,flush=True)
path=out/'archive.json'
if path.exists():assert json.loads(path.read_text())==meta
path.write_text(json.dumps(meta))
