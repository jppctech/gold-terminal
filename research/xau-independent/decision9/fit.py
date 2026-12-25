"""Masked listwise regression. Each training case has equal weight within a fit."""
import sys,json,hashlib,gzip,pathlib,torch
from pathlib import Path
torch.set_num_threads(3)
device=sys.argv[3]
raw=Path(sys.argv[1]).read_bytes()
data=json.loads(gzip.decompress(raw))
def tensor(a):
    return torch.tensor(a,dtype=torch.float64,device=device)
def fit(rows):
    n,d,k=len(rows),len(rows[0]['x'][0]),max(len(r['x']) for r in rows)
    mask=tensor([r['mask'] for r in rows]).T.contiguous()
    assert mask.sum(1).min()>0
    valid=tensor([[1]*len(r['x'])+[0]*(k-len(r['x'])) for r in rows])
    y=tensor([r['y']+[0]*(k-len(r['x'])) for r in rows])
    x=tensor([r['x']+[[0]*d]*(k-len(r['x'])) for r in rows])
    assert (y.sum(1)-1).abs().max()<1e-9 and torch.isfinite(x).all()
    reg=tensor(data['penalties'])
    f=mask.shape[0]
    w=tensor([[[0.]*d]*len(reg)]*f).requires_grad_()
    opt=torch.optim.Adam([w],lr=.055)
    # Each (fold, penalty) has its own coefficients and optimizer moments.
    for step in range(270):
        if step in (150,225):opt.param_groups[0]['lr']*=.25
        opt.zero_grad()
        scores=(w@x.reshape(-1,d).T).view(f,-1,n,k)+(valid-1)*1.e6
        nll=-(scores.log_softmax(-1)*y).sum(-1)
        loss=(nll*(mask/mask.sum(1,keepdim=True))[:,None,:]).sum(-1)
        (loss+.5*reg*w.square().sum(-1)).sum().backward()
        opt.step()
    assert torch.isfinite(w).all()
    return w.detach().cpu().tolist()
out={'sha':hashlib.sha256(raw).hexdigest(),'penalties':data['penalties'],
     'device':torch.cuda.get_device_name() if device=='cuda' else 'cpu','torch':str(torch.__version__)}
for name in ('source','compete','shape','width'):
    out[name]=fit(data[name])
result=json.dumps(out,allow_nan=False,separators=(',',':')).encode()
Path(sys.argv[2]).write_bytes(result)
print(out['device'],out['sha'],hashlib.sha256(result).hexdigest(),flush=True)
