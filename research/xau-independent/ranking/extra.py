"""Collect an independent one-year confirmation set for the contest head."""
from archive import get,out,src,np,hashlib,json
from concurrent.futures import ThreadPoolExecutor

def fetch(mo):
    file=out/f'paired-2017-{mo:02}.bin'
    if not file.exists():
        b,a=[get(s,2017,mo) for s in ('bid','ask')]
        assert np.array_equal(b[:,0],a[:,0])
        rows=np.column_stack([b,a[:,1:]]).astype('<f8')
        assert len(rows)>20000 and np.all(rows[:,5:]>=rows[:,1:5])
        with file.open('xb') as f:rows.tofile(f)
    bits=file.read_bytes()
    return [file.name,hashlib.sha256(bits).hexdigest(),len(bits)//72]
with ThreadPoolExecutor(3) as pool:
    files=list(pool.map(fetch,range(1,13)))
index={'source':src['source'],'commit':src['commit'],'files':files}
p=out/'extra.json'
if p.exists():assert json.loads(p.read_text())==index
else:
    with p.open('x') as f:json.dump(index,f,indent=2)
print(len(files),'additional months',sum(f[2] for f in files),'rows')
