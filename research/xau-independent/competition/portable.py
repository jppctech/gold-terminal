"""Equivalent compute path for a GPU missing from the installed torch wheel."""
import base64, gzip, hashlib, json
from pathlib import Path
import numpy as np
import cupy as cp

def fit(raw,device):
    data=json.loads(gzip.decompress(raw))
    name=cp.cuda.runtime.getDeviceProperties(0)['name'].decode()
    print(name,cp.__version__,flush=True)
    out=dict(schema=6,digest=hashlib.sha256(gzip.decompress(raw)).hexdigest(),ridge=.025,device=name)
    for key,field in enumerate(['weights','context','near']):
        rows=[np.asarray([r for idx in ids for r in data['pairs'][idx][key]],dtype='f8') for ids in data['ids']]
        array=np.zeros((len(rows),max(map(len,rows)),rows[0].shape[1]),dtype='f8')
        for i,r in enumerate(rows):
            array[i,:len(r)]=r
        a=cp.asarray(array)
        x=a[:,:,1:]/100000
        w=a[:,:,0]
        w=w/w.sum(1,keepdims=True)
        sd=cp.sqrt(cp.maximum((x*x*w[:,:,None]).sum(1),.16))
        z=x/sd[:,None]
        penalty=(.025 if key<2 else .10)*cp.eye(z.shape[-1])
        b=cp.zeros((len(rows),z.shape[-1],1))
        for _ in range(15):
            p=1/(1+cp.exp(-(z@b)[:,:,0]))
            grad=z.swapaxes(1,2)@(((p-1)*w)[:,:,None])+penalty@b
            h=z.swapaxes(1,2)@(z*(p*(1-p)*w)[:,:,None])+penalty
            # Solve the small per-split normal equations on CPU.
            b=b-cp.asarray(np.linalg.solve(cp.asnumpy(h),cp.asnumpy(grad)))
        assert cp.isfinite(b).all() and float(cp.abs(grad).max())<1e-9
        out[field]=cp.asnumpy(b[:,:,0]/sd).tolist()
        print(len(rows),'folds',len(rows[0]),'comparisons',z.shape[-1],'features',name,flush=True)
    out['nearRidge']=.10
    return out
