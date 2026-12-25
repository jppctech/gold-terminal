"""Freeze paired bid/ask XAUUSD minute bars for separate stress testing."""
from pathlib import Path
from urllib.request import Request,urlopen
import io,hashlib,time,json
import numpy as np

root=Path(__file__).resolve().parent
source=json.loads((root.parent/'xau-retest'/'cache'/'external.json').read_text())
assert source['commit']=='1d8e4c008fe177be455f6de05f5057ebdde901ae'
def get(side,month,year):
    filename=f'xauusd_{side}_m1_{year}_{month:02}'
    if year==2022:
        path=root.parent/'xau-retest'/'cache'/'external'/(filename+'.npy')
        assert hashlib.sha256(path.read_bytes()).hexdigest()==source['files'][path.name]
        rows=np.load(path,allow_pickle=False)
    else:
        url='https://raw.githubusercontent.com/3650326613-png/dukascopy_xauusd_1m_data/'+source['commit']+f'/xauusd/{side}/m1/{filename}.csv'
        with urlopen(Request(url,headers={'Accept':'text/csv,text/plain'}), timeout=25) as response:
            raw=response.read(5000000)
        assert raw.startswith(b'timestamp,open,high,low,close') and len(raw)<5000000
        rows=np.loadtxt(io.BytesIO(raw),delimiter=',',skiprows=1,dtype='f8')
        rows[:,0]/=1000
        time.sleep(.5)
    lo=int(np.datetime64(f'{year}-{month:02}-01','s').astype('int64'))
    hi=int(np.datetime64(f'{year}-{month+1:02}-01','s').astype('int64'))
    assert rows.shape[1]==5 and np.isfinite(rows).all() and np.all(rows[:,1:]>0) and np.all(np.diff(rows[:,0])>0)
    assert (rows[:,0]%60==0).all() and lo<=rows[0,0] and rows[-1,0]<hi
    assert np.all(rows[:,2]>=rows[:,1:].max(axis=1)) and np.all(rows[:,3]<=rows[:,1:].min(axis=1))
    return rows
def get_pair(year,month):
    b,a=[get(s,month,year) for s in ['bid','ask']]
    _,i,j=np.intersect1d(b[:,0],a[:,0],return_indices=True)
    z=np.column_stack([b[i],a[j,1:]]).astype('<f8')
    assert len(z)>20000 and np.all(z[:,5]>=z[:,1]) and np.all(z[:,8]>=z[:,4])
    return z
if __name__=='__main__':
    import sys
    year=int(sys.argv[1])
    assert year in [2021,2022]
    target=root/'private'
    target.mkdir(exist_ok=True)
    outputs=[]
    for month in range(1,7):
        file=target/f'paired-{year}-{month:02}.bin'
        if not file.exists(): get_pair(year,month).tofile(file)
        outputs.append([file.name,hashlib.sha256(file.read_bytes()).hexdigest(),file.stat().st_size//72])
        print(file.name,outputs[-1][2],flush=True)
    (root/'external.json').write_text(json.dumps({'source':source['url'],'commit':source['commit'],'files':outputs},indent=2))
