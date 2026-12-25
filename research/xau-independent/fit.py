"""Fit all exclusions in parallel. Supports a local CPU reproducibility run."""
import gzip, hashlib, json, torch
from pathlib import Path

def train(data, device):
    d = json.loads(gzip.decompress(data))
    assert d["schema"] == 2
    masks = torch.tensor(d["masks"], device=device, dtype=torch.bool)
    dtype = torch.float64
    def head(key, penalty, single=False):
        rows = torch.tensor(d["rows"][key], device=device, dtype=dtype)
        group, weight, y = rows[:, :3].T
        x = rows[:, 3:]
        keep = masks[:1] if single else masks
        w = keep[:, group.long()] * weight
        paired = key in ("target", "width", "source")
        if key == "intent":
            pos, neg = w*y, w*(1-y)
            assert (neg.sum(1) > 0).all()
            w = .5 * (pos / pos.sum(1,True) + neg / neg.sum(1,True))
        else:
            w = w / w.sum(1,True)
        assert x.shape[1] == len(d["fields"][key])
        # Fold-wise scales. Pairwise differences must keep their zero.
        center = w@x
        if paired: center = torch.zeros_like(center)
        xf = x[None,:,:] - center[:,None,:]
        sd = (w[:,:,None] * xf.square()).sum(1).sqrt().clamp_min(.15)
        xf = xf/sd[:,None,:]
        if not paired: xf = torch.cat([xf, torch.ones_like(xf[:,:,:1])],dim=2)
        xt = xf.transpose(1,2)
        beta = torch.zeros(xf.shape[0],xf.shape[-1],device=device,dtype=dtype)
        reg = torch.eye(xf.shape[-1],device=device,dtype=dtype)*penalty
        if not paired: reg[-1,-1] = 1.e-7
        # Newton steps solve the regularized logistic objectives. The
        # stop head is ordinary ridge regression on log clearance.
        for _ in range(1 if key=="buffer" else 16):
            fitted = (xf@beta[:,:,None]).squeeze(2)
            p = fitted if key=="buffer" else fitted.sigmoid()
            curvature = w if key=="buffer" else w*p*(1-p)
            h = xt@(xf*curvature[:,:,None])+reg
            grad = (xt@(w*(p-y))[:,:,None]).squeeze(2)+beta@reg
            beta -= torch.linalg.solve(h,grad[:,:,None]).squeeze(2)
        weights = beta[:,:x.shape[1]]/sd
        bias = -(weights*center).sum(1)
        if not paired: bias += beta[:,-1]
        params = torch.cat([weights,bias[:,None]],dim=1)
        assert torch.isfinite(params).all()
        cuts = None
        if key=="intent":
            scores=(weights@x.T+bias[:,None]).sigmoid()
            positive=scores.masked_fill((w*y)==0,torch.nan)
            # Retain approximately 90% of known positives in each training fold.
            cuts=torch.nanquantile(positive,.10,dim=1).tolist()
        return params, cuts

    direction,_=head("direction",.05,single=True)
    learned = {"direction":direction.expand(len(masks),-1)}
    for name,penalty in [("width",.095),("source",.14),("target",.15),("buffer",.20)]:
        learned[name],_=head(name,penalty)
    learned["intent"],cut=head("intent",.20)
    folds=[{"cut":c} for c in cut]
    for name,params in learned.items():
        for row,v in zip(folds,params.tolist()): row[name]=v
    probes = {name: (params[0,:-1]@torch.linspace(-.5,.5,params.shape[1]-1,device=device,dtype=dtype)
        +params[0,-1]).item() for name,params in learned.items()}
    return dict(schema=2,digest=hashlib.sha256(gzip.decompress(data)).hexdigest(),
                fields=d["fields"],folds=folds,probes=probes,torchVersion=str(torch.__version__),
                device=torch.cuda.get_device_name() if device=="cuda" else "CPU")

def export(data,device,path):
    result=train(data,device)
    path.write_bytes(json.dumps(result,allow_nan=False,separators=(",",":")).encode())
    print(result["device"],len(result["folds"]),"fits",path.name,hashlib.sha256(path.read_bytes()).hexdigest())

if __name__=="__main__":
    folder=Path(__file__).parent/"private"
    export((folder/"fit.gz").read_bytes(),"cpu",folder/"cpu.json")
