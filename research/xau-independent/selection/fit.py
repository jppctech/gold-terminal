"""Fit a conditional source ranker plus two distinct binary questions.
A held-out year is removed before balancing the teaching labels.
The imported solver is also included verbatim in the Colab notebook.
"""
import json, gzip, hashlib, torch
from pathlib import Path

def train(raw,device):
    src=gzip.decompress(raw)
    ds=json.loads(src)
    out=dict(version=4,digest=hashlib.sha256(src).hexdigest(),fields=ds['fields'],folds={})
    for name,rows in ds['examples'].items():
        cfg={k:{name:ds[k][name]} for k in ['reg','fields']}
        if name=='source':
            cfg.update(masks=ds['masks'],examples={name:rows})
            fits=fit(gzip.compress(json.dumps(cfg).encode()),device)['folds']
        else:
            fits={}
            for key,excluded in [('all',-1),('to2023',1),('to2022',0)]:
                keep=[r for r in rows if r['g']!=excluded]
                counts=[sum(r['targets'][i] for r in keep) for i in [0,1]]
                assert min(counts)>0
                w=[dict(r,weight=len(keep)/2/counts[r['targets'][1]]) for r in keep]
                cfg.update(masks={key:[True,True]},examples={name:w})
                fits.update(fit(gzip.compress(json.dumps(cfg).encode()),device)['folds'])
        for k,v in fits.items():
            out['folds'].setdefault(k,{}).update(v)
    out['device']=torch.cuda.get_device_name() if device=='cuda' else 'cpu'
    return out

if __name__=='__main__':
    import sys
    root=Path(__file__).resolve().parents[1]
    sys.path.insert(0,str(root/'ranking'))
    from fit import fit
    torch.set_num_threads(3)
    path=root/'private'/'selection-4'
    result=train((path/'input.gz').read_bytes(),'cpu')
    (path/'cpu.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False))
    print(result['digest'],len(result['folds']))
