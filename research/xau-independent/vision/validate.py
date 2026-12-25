"""Independent CPU evaluation of both token classifiers from held activations."""
from pathlib import Path
import numpy as np
import sys,zipfile,json,hashlib,io,time
root=Path(__file__).resolve().parent.parent/'private/vision-7'
sha=lambda b:hashlib.sha256(b).hexdigest()

def verify(size,expected):
    raw=(root/(size+'-out.zip')).read_bytes()
    assert sha(raw)==expected
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        data={n:archive.read(size+'-'+n) for n in ['hidden.npz','lora.npz','result.json']}
    info=json.loads(data['result.json'])
    manifest=json.loads((root/'manifest.json').read_bytes())
    assert info['sha']==manifest['sha']==sha((root/'reviews.gz').read_bytes())
    assert info['model']=='Qwen3.5-'+size+'B' and info['letters']=='ABCDN'
    assert info['rank']==8 and info['direct']<.3 and info['distillation']==(size=='2')
    def array(k):return np.load(io.BytesIO(data[k+'.npz']),allow_pickle=False)
    L,H=array('lora'),array('hidden')
    a,b,n,w=[L[k].astype(np.float64) for k in ['a','b','norm','w']]
    x,z=[H[k].astype(np.float64) for k in ['x','z']]
    assert x.shape[0]==z.shape[0]==len(manifest['meta'])
    assert a.shape==(8,x.shape[1]) and b.shape==(z.shape[1],8)
    assert w.shape==(5,z.shape[1]) and n.shape==(z.shape[1],)
    assert np.isfinite(x).all() and np.isfinite(z).all()
    def scores(h):
        return (h/np.sqrt((h*h).mean(1,keepdims=True)+float(L['eps']))*n)@w.T
    def policy(out):
        conf=1/np.exp(out-out.max(axis=1,keepdims=True)).sum(1)
        return np.array([i if p>=manifest['margin'] and i<len(m['options']) else m['base']
            for i,p,m in zip(out.argmax(1),conf,manifest['meta'])])
    start=time.perf_counter()
    preds={'base':scores(z),'tuned':scores(z+x@a.T@b.T)}
    elapsed=time.perf_counter()-start
    stats={'result':sha(data['result.json']),'export':expected,'seconds':elapsed,'rows':len(z),'disagreement':0,'policyChanges':0}
    for mode,out in preds.items():
        ref=np.array(info[mode])
        assert ref.shape==out.shape
        stats[mode+'Error']=float(abs(out-ref).max())
        assert stats[mode+'Error']<.02
        stats['disagreement']+=int((out.argmax(1)!=ref.argmax(1)).sum())
        stats['policyChanges']+=int((policy(out)!=policy(ref)).sum())
    assert stats['disagreement']==stats['policyChanges']==0,stats
    for name,blob in data.items():(root/(size+'-'+name)).write_bytes(blob)
    (root/(size+'-local.json')).write_text(json.dumps(stats))
    print(size,stats)

if __name__=='__main__':verify(*sys.argv[1:])
