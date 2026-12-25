"""Separate post-benchmark update for the two new drawings. No return labels."""
from pathlib import Path
import sys,json,hashlib,gzip,zipfile,subprocess
import torch,numpy as np
from centered import solve
from centered import load as hidden
from fit import load,collect

def adapt(size):
    root=Path.cwd()
    torch.backends.cuda.matmul.allow_tf32=False
    extra=json.loads(gzip.decompress((root/'two.gz').read_bytes()))
    assert len(extra)==8
    # Keep original benchmark outputs immutable and ignore all -1 test rows.
    h,w,y,sha=hidden(root,size)
    active=y>=0
    h,y=h[active],y[active]
    device='cuda'
    processor,model=load(size,device)
    x,z,norm,head,eps=collect(processor,model,[p for p,k in extra],device,4)
    assert torch.allclose(w,head.cpu(),atol=.00001)
    terminal=z*torch.rsqrt(z.square().mean(-1,keepdim=True)+eps)*norm
    X=torch.cat([h.to(device),terminal]).double()
    Y=torch.cat([y,torch.tensor([k for p,k in extra])]).to(device)
    indices=torch.tensor(json.loads((root/'groups.json').read_bytes()))
    g=torch.cat([indices[active],torch.tensor([93]*4+[94]*4)]).to(device)
    weight=1/torch.bincount(g)[g].double()
    teacher=None
    if size=='2':
        teacher=torch.tensor(np.load('4-rehearsal.npz')['scores'],device=device,dtype=torch.float64)
    lam=json.loads((root/(size+'-answer-cuda.json')).read_bytes())['lam']
    scores,center,adapted=solve(X,Y,weight,lam,teacher)
    delta=adapted-w.to(device)
    bias=-center@adapted.T
    assert (scores-(X@(delta+w.to(device)).T+bias)).abs().max()<1e-6
    def arr(x):return x.float().cpu().numpy()
    np.savez_compressed(size+'-rehearsal.npz',scores=arr(scores),center=arr(center),delta=arr(delta),
        bias=arr(bias),fresh=arr(terminal),lam=lam)
    print('Rehearsal only',size,len(h),len(extra),flush=True)

if __name__=='__main__':
    if len(sys.argv)==2:adapt(sys.argv[1])
    else:
        for size in ['4','2']:
            subprocess.run([sys.executable,'-u',str(Path(__file__).resolve()),size],check=True)
        with zipfile.ZipFile('rehearsal.zip','w',zipfile.ZIP_STORED) as f:
            for size in ['4','2']:f.write(size+'-rehearsal.npz')
        print(hashlib.sha256(Path('rehearsal.zip').read_bytes()).hexdigest(),flush=True)
