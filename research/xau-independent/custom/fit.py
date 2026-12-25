"""Three conditional decisions. All training splits are evaluated together."""
from pathlib import Path
import hashlib
import gzip
import json
import torch

def fit(raw,device):
    src = gzip.decompress(raw)
    data = json.loads(src)
    groups = {k:{} for k in data['masks']}
    opts = dict(dtype=torch.float64, device=device)
    for head,entries in data['examples'].items():
        n, k, d = len(entries),max(len(r['x']) for r in entries),len(data['fields'][head])
        x = torch.tensor([r['x']+[[0.]*d]*(k-len(r['x'])) for r in entries],**opts)
        y = torch.tensor([r['targets']+[0.]*(k-len(r['x'])) for r in entries],**opts)
        offset = torch.tensor([r['prior']+[0.]*(k-len(r['x'])) for r in entries],**opts)
        valid = torch.arange(k,device=device)[None,:]<torch.tensor([len(r['x']) for r in entries],device=device)[:,None]
        weights = torch.tensor(list(data['masks'].values()),**opts)[:,[r['g'] for r in entries]]
        weights *= torch.tensor([r["weight"] for r in entries],**opts)[None, :]
        assert (weights.sum(1)>0).all()
        weights = weights/weights.sum(1,True)
        beta = torch.zeros(len(groups),d,**opts)
        reg = data["reg"][head]*torch.eye(d,**opts)
        for _ in range(36):
            p = ((beta@x.reshape(-1,d).T).reshape(len(groups),n,k)+offset).masked_fill(~valid[None],-torch.inf).softmax(-1)
            centered = x[None] - torch.einsum('fnk,nkd->fnd',p,x)[:,:,None,:]
            dif = centered.reshape(len(groups),n*k,d)
            h = dif.transpose(1,2) @ (dif*(p*weights[:,:,None]).reshape(len(groups),-1,1))+reg
            gradient = ((p-y)*weights[:,:,None]).reshape(len(groups),-1)@x.reshape(-1,d)+beta@reg
            step = torch.linalg.solve(h,gradient.unsqueeze(-1)).squeeze(-1)
            beta -= step*(.8/step.norm(dim=-1,keepdim=True).clamp_min(1))
        assert torch.isfinite(beta).all() and gradient.abs().max()<1e-7, (head, gradient.abs().max().item())
        for name,w in zip(groups,beta.tolist()):
            groups[name][head]=w
    return {'version':2,'digest':hashlib.sha256(src).hexdigest(),'fields':data['fields'],'folds':groups}

if __name__=='__main__':
    torch.set_num_threads(2)
    base=Path(__file__).parent.parent/'private'/'custom-2'
    output=fit((base/'input.gz').read_bytes(),'cpu')
    (base/'cpu.json').write_text(json.dumps(output,allow_nan=False))
    print(output['digest'])
