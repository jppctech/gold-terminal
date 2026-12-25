"""Cross-fit a small conditional choice model on anonymized numeric features."""
from pathlib import Path
import gzip
import hashlib
import json
import torch

def fit(raw, device):
    src = gzip.decompress(raw)
    data = json.loads(src)
    assert data['version'] == 1
    folds = {name: {} for name in data['masks']}
    args = dict(dtype=torch.float64, device=device)
    masks = torch.tensor(list(data['masks'].values()), **args)
    for name, decay in [('origin', .02), ('shape', .016), ('intent', .09)]:
        rows = data['examples'][name]
        n, k, d = len(rows), max(len(r['x']) for r in rows), len(data['fields'][name])
        x = torch.zeros(n,k,d,dtype=torch.float64)
        y = torch.zeros(n,k,dtype=torch.float64)
        valid = torch.zeros(n,k,dtype=torch.bool)
        for i,r in enumerate(rows):
            m = len(r['x'])
            x[i,:m] = torch.tensor(r['x'], dtype=torch.float64)
            y[i,:m] = torch.tensor(r['targets'], dtype=torch.float64)
            valid[i,:m] = True
        x,y,valid = x.to(device),y.to(device),valid.to(device)
        w = masks[:, [r['g'] for r in rows]] * torch.tensor([r['weight'] for r in rows], **args)
        # The trade head is a class-balanced review score, not a probability of profit.
        if name == 'intent':
            pos,neg = w*y[:,0],w*y[:,1]
            assert (pos.sum(1)>0).all() and (neg.sum(1)>0).all()
            w = .5*(pos/pos.sum(1,keepdim=True)+neg/neg.sum(1,keepdim=True))
        else:
            w = w / w.sum(1,keepdim=True)
        # Weighted conditional logit. Invalid options are excluded before softmax.
        beta = torch.zeros(len(folds),d,**args)
        reg = torch.eye(d,**args)*decay
        for _ in range(20):
            logits = (beta@x.reshape(-1,d).T).reshape(len(folds),n,k)
            p = logits.masked_fill(~valid[None],-torch.inf).softmax(-1)
            mu = torch.einsum('fnk,nkd->fnd',p,x)
            delta = x[None]-mu[:,:,None,:]
            dif = delta.reshape(len(folds),n*k,d)
            t = (w[:,:,None]*p).reshape(len(folds),n*k,1)
            h = dif.transpose(1,2)@(dif*t)+reg
            grad = (w[:,:,None]*(p-y)).reshape(len(folds),-1)@x.reshape(-1,d)+beta*decay
            step = torch.linalg.solve(h,grad[:,:,None]).squeeze(-1)
            beta -= step / (1+torch.linalg.vector_norm(step,dim=1,keepdim=True)*.25)
        assert torch.isfinite(beta).all() and grad.abs().max() < 1e-6
        for label,weights in zip(folds,beta.tolist()):
            folds[label][name] = weights
    return {'version':1,'digest':hashlib.sha256(src).hexdigest(),'fields':data['fields'],
            'device':torch.cuda.get_device_name() if device=='cuda' else 'CPU','folds':folds}

def export(raw,device,path):
    out = fit(raw,device)
    path.write_bytes(json.dumps(out,separators=(',',':'),allow_nan=False).encode())
    print(out['device'],len(out['folds']),'folds',out['digest'])

if __name__=='__main__':
    torch.set_num_threads(2)
    folder = Path(__file__).parent.parent/'private'/'refinement-1'
    export((folder/'input.gz').read_bytes(),'cpu',folder/'cpu.json')
