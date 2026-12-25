"""R6. Balanced pairwise conditional choice. Input has only numeric contrasts."""
import torch, gzip, json, hashlib, base64
from pathlib import Path

def train(raw,device,key):
    body=gzip.decompress(raw)
    data=json.loads(body)
    opts=dict(device=device,dtype=torch.float64)
    rows=[torch.tensor([r for idx in ids for r in data['pairs'][idx][key]],**opts) for ids in data['ids']]
    a=torch.nn.utils.rnn.pad_sequence(rows,batch_first=True)
    x=a[:,:,1:]/100000
    w=a[:,:,0]
    w=w/w.sum(1,keepdim=True)
    # Scale only from training contrasts within each outer split.
    sd=((x.square()*w[:,:,None]).sum(1).clamp_min(.16)).sqrt()
    z=x/sd[:,None]
    ridge=.025 if key<2 else .10
    penalty=ridge*torch.eye(z.shape[-1],**opts)
    b=torch.zeros(len(rows),z.shape[-1],1,**opts)
    for _ in range(15):
        p=(z@b).squeeze(-1).sigmoid()
        grad=z.mT@((p-1)*w).unsqueeze(-1)+penalty@b
        h=z.mT@(z*(p*(1-p)*w).unsqueeze(-1))+penalty
        b=b-torch.linalg.solve(h,grad)
    assert torch.isfinite(b).all() and grad.abs().max()<1e-9
    out=dict(schema=6,digest=hashlib.sha256(body).hexdigest(),ridge=ridge,
             device=torch.cuda.get_device_name() if device=='cuda' else 'cpu',
             weights=(b.squeeze(-1)/sd).tolist())
    print(len(rows),'folds',len(rows[0]),'comparisons',z.shape[-1],'features',out['device'])
    return out

def fit(raw,device):
    out=train(raw,device,0)
    out['context']=train(raw,device,1)['weights']
    out['near']=train(raw,device,2)['weights']
    out['nearRidge']=.10
    return out

if __name__=='__main__':
    torch.set_num_threads(3)
    root=Path(__file__).resolve().parents[1]/'private'/'competition-6'
    obj=fit((root/'input.gz').read_bytes(),'cpu')
    (root/'cpu.json').write_text(json.dumps(obj,allow_nan=False,separators=(',',':')))
