"""Fit three independent probabilistic scores on anonymized, grouped rows."""
import torch, gzip, json, hashlib, math, base64
from pathlib import Path

def fit(raw, device):
    body=gzip.decompress(raw)
    dataset=json.loads(body)
    opts=dict(device=device,dtype=torch.float64)
    out=dict(schema=5,digest=hashlib.sha256(body).hexdigest(),heads={},
             device=torch.cuda.get_device_name() if device=='cuda' else 'cpu')
    # Simultaneous ridge logistic regressions. Partition by entire year
    # and compute all normalization statistics inside each training split.
    for name,head in dataset.items():
        a=torch.tensor(head['rows'],**opts)
        x,y,g=a[:,2:]/1000,a[:,1],a[:,0]
        groups=int(g.max().item())+1
        assert groups==8 and len(x)>100
        folds=torch.arange(-1,groups,**opts)
        m=(folds[:,None]!=g).double()
        m=m/m.sum(1,keepdim=True)
        mu=m@x
        sd=((m@x.square()-mu.square()).clamp_min(.0025)).sqrt()
        z=((x[None]-mu[:,None])/sd[:,None]).clamp(-4,4)
        z=torch.cat([torch.ones_like(z[:,:,:1]),z],2)
        reg=torch.tensor([.03,.15,.6,2.4],**opts)
        k=len(reg)
        # Fold-major batches keep the regularization candidates independent.
        z=z.repeat_interleave(k,0)
        weights=m.repeat_interleave(k,0)
        penalty=reg.repeat(len(m))[:,None,None]*torch.eye(z.shape[2],**opts)
        penalty[:,0,0]=1e-8
        b=torch.zeros(z.shape[0],z.shape[2],1,**opts)
        for _ in range(10):
            p=(z@b).squeeze(-1).sigmoid()
            grad=(z.mT@((p-y)*weights).unsqueeze(-1))+penalty@b
            h=z.mT@(z*(p*(1-p)*weights).unsqueeze(-1))+penalty
            b=b-torch.linalg.solve(h,grad)
        assert torch.isfinite(b).all()
        scores=(z@b).view(len(m),k,len(y))
        oof=(scores[1:]*(folds[1:,None,None]==g)).sum(0)
        loss=(torch.nn.functional.softplus(oof)-y*oof).mean(1)
        best=int(loss.argmin().item())
        v=oof[best]
        # A monotone shrinkage slope. Never invert a chance classifier.
        base=torch.logit(y.mean())
        slope=torch.linspace(0,1,101,**opts)[:,None]
        logits=base+slope*(v-v.mean())
        calib=(torch.nn.functional.softplus(logits)-y*logits).mean(1)
        s=slope[calib.argmin(),0]
        center=base-s*v.mean()
        prob=(center+s*v).sigmoid()
        quantile={'reaction':.12,'breakout':.20,'confidence':.25}[name]
        cutoff=float(torch.quantile(prob,quantile))
        # One normalized linear model per head in the portable export.
        values=b[best,:,0]
        item=dict(names=head['names'],mean=mu[0].tolist(),sd=sd[0].tolist(),
                  beta=values.tolist(),slope=float(s),offset=float(center),cut=cutoff,
                  reg=float(reg[best]),n=len(y),rate=float(y.mean()),brier=float(((prob-y)**2).mean()),
                  loss=loss.tolist())
        out['heads'][name]=item
        print(name,len(y),'events. Grouped validation Brier',round(item['brier'],5),'slope',round(item['slope'],2),'cut',round(cutoff,4))
        del scores, z, a, x, y, g, oof, weights
    return out

if __name__=='__main__' and '__file__' in globals():
    torch.set_num_threads(4)
    root=Path(__file__).resolve().parents[1]/'private'/'confirmation-5'
    obj=fit((root/'input.gz').read_bytes(),'cpu')
    (root/'cpu.json').write_text(json.dumps(obj,allow_nan=False,separators=(',',':')))
