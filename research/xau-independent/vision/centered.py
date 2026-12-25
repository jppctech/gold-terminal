"""Rank-five answer-token update. Learned from fitting groups alone."""
import json,hashlib,gzip,sys
from pathlib import Path
import numpy as np
import torch

def load(root,size):
    data=(root/'reviews.gz').read_bytes()
    rows=json.loads(gzip.decompress(data))
    result=json.loads((root/(size+'-result.json')).read_bytes())
    assert result['sha']==hashlib.sha256(data).hexdigest()
    with np.load(root/(size+'-hidden.npz')) as hidden: z=torch.from_numpy(hidden['z'].astype('float32'))
    with np.load(root/(size+'-lora.npz')) as head:
        v=torch.from_numpy(head['norm'])
        w=torch.from_numpy(head['w'])
        eps=float(head['eps'])
    h=z*torch.rsqrt(z.square().mean(-1,keepdim=True)+eps)*v
    assert (h@w.T-torch.tensor(result['base'])).abs().max()<.02
    return h,w,torch.tensor([r[1] for r in rows]),result['sha']

def prob(logit):return logit.softmax(-1)
def solve(h,y,which,penalty,teacher=None):
    # Each fitting row is a different candidate ordering. Weight rotations
    # to give the parent chart a total of one observation.
    idx=which>0
    assert (y[idx]>=0).all()
    x=h[idx]
    weight=which[idx].to(h.dtype)
    weight=weight/weight.mean()
    center=(weight[:,None]*x).mean(0)
    x=x-center
    scale=torch.sqrt((x.square().sum(1)*weight).mean()).clamp(min=1e-4)
    design=x/scale
    label=torch.nn.functional.one_hot(y[idx],num_classes=5).to(h.dtype)
    if teacher is not None: label=.8*label+.2*prob(teacher[idx])
    design=design*weight.sqrt()[:,None]
    target=(label-.2)*weight.sqrt()[:,None]
    gram=design@design.T
    coef=design.T@torch.linalg.solve(gram+penalty*torch.eye(len(gram),device=x.device,dtype=x.dtype),target)
    weight=coef.T*5/scale
    return (h-center)@weight.T,center,weight

def refit(root,device,split):
    torch.set_num_threads(2)
    torch.backends.cuda.matmul.allow_tf32=False
    index=json.loads((root/'groups.json').read_bytes())
    assert len(set(v for v in index if v>=0))==93
    summary={}
    initial=final=None
    for size in ['4','2']:
        h,w,y,sha=load(root,size)
        h=h.to(device=device,dtype=torch.float64);y=y.to(device)
        group=torch.tensor(index,device=device)
        assert ((group>=0)==(y>=0)).all()
        counts=torch.bincount(group[group>=0])
        full=torch.where(group>=0,1/counts[group.clamp(min=0)].double(),0.)
        earlier=full*(group<70)
        valid=group>=70
        trials=[]
        for lam in [.1,1.,10.]:
            out,_,_=solve(h,y,earlier,lam,initial)
            ce=torch.nn.functional.cross_entropy(out[valid],y[valid],reduction='none')
            ce=(ce*full[valid]).sum()/full[valid].sum()
            trials.append(dict(lam=lam,ce=ce.item(),validCorrect=float(((out[valid].argmax(1)==y[valid])*full[valid]).sum())))
        best=min(trials,key=lambda d:d['ce'])['lam']
        internal,_,_=solve(h,y,earlier,best,initial)
        out,center,weight=solve(h,y,full,best,final)
        # Unchanged token rows outside ABCDN. For constrained generation the
        # adapted answer rows have W'=W+I5@A and intercept -center @ W'.T.
        delta=weight-w.to(device)
        bias=-center@weight.T
        reconstruction=h@(w.to(device)+delta).T+bias
        assert (reconstruction-out).abs().max()<1e-6
        np.savez_compressed(root/(size+'-answer-'+split+'.npz'),delta=delta.cpu().float().numpy(),
           bias=bias.cpu().float().numpy(),center=center.cpu().float().numpy(),letters='ABCDN')
        stats={'sha':sha,'device':torch.cuda.get_device_name() if device=='cuda' else 'cpu','trials':trials,
               'lam':best,'tuned':out.cpu().tolist(),'fit':(out[y>=0].argmax(1)==y[y>=0]).sum().item(),
               'votes':torch.bincount(out[y>=0].argmax(1),minlength=5).tolist()}
        (root/(size+'-answer-'+split+'.json')).write_text(json.dumps(stats))
        print(size,stats['device'],best,stats['fit'],stats['votes'],trials,flush=True)
        if size=='4':
            initial=internal
            final=out
            if not (root/'2-result.json').exists():return

if __name__=='__main__':
    device=sys.argv[1]
    root=Path('/content/r7') if device=='cuda' else Path(__file__).resolve().parent.parent/'private/vision-7'
    refit(root,device,device)
