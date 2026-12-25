"""Fit on a CUDA GPU. Every tensor stays in GPU memory throughout optimization."""
import base64, gzip, hashlib, json, time, torch
from pathlib import Path
from torch import nn
import torch.nn.functional as F

def verify():
    if not torch.cuda.is_available():
        raise RuntimeError('Choose GPU in Change runtime type. No CPU fallback.')
    gpu = torch.cuda.get_device_name(0)
    if not gpu or not torch.version.cuda:
        raise RuntimeError('A CUDA device is required.')
    print(gpu, torch.version.cuda, round(torch.cuda.get_device_properties(0).total_memory / 2**30, 1), 'GiB')
    return gpu

def fit(name, dataset):
    reg = name == 'stop'
    raw = torch.tensor(dataset['review' if reg else 'fit'], device='cuda', dtype=torch.float)
    mu = raw[:, 2:].mean(0)
    sd = raw[:, 2:].std(0).clamp_min(.1)
    def load(split):
        rows = torch.tensor(dataset[split], device='cuda', dtype=torch.float)
        return ((rows[:, 2:]-mu)/sd).clamp(-4,4), rows[:, 0], rows[:, 1]/rows[:, 1].sum()
    review = load('review')
    x, y, weights = train = review if reg else load('fit')
    valid = None if reg else load('validation')
    # Ten independent networks share one batched GPU operation. Five seeds
    # per regularization setting. Recompute deployment probes at full precision.
    variants, k = 10, 32 if len(y)>500 else 12
    w = nn.Parameter(torch.randn(variants,x.shape[1],k,device='cuda') / x.shape[1]**.5)
    b = nn.Parameter(torch.zeros(variants,1,k,device='cuda'))
    out = nn.Parameter(torch.randn(variants,k,1,device='cuda')/k**.5)
    bias = nn.Parameter(torch.zeros(variants,1,device='cuda'))
    params = [w,b,out,bias]
    def logits(inp):
        return (torch.tanh(inp @ w + b) @ out).squeeze(-1) + bias
    def loss(batch):
        inp, labels, sw = batch
        z = logits(inp)
        truth = labels.expand_as(z)
        err = F.smooth_l1_loss(z,truth,reduction='none',beta=.3) if reg else F.binary_cross_entropy_with_logits(z,truth,reduction='none')
        return (err*sw).sum(1)
    def save():
        return [p.detach().clone() for p in params]
    reg_rate = torch.tensor([.0004]*5+[.002]*5,device='cuda')
    def penalty(ref=None):
        norms = [(p if ref is None else p-ref[i]).flatten(1).square().sum(1) for i,p in enumerate(params)]
        return sum(norms) * reg_rate
    def update(vals):
        opt.zero_grad(set_to_none=True)
        vals.sum().backward()
        torch.nn.utils.clip_grad_norm_(params,5.)
        opt.step()
    opt = torch.optim.AdamW(params,lr=.012,fused=True)
    prior = (weights*y).sum()
    if reg:
        # No invented historical labels. Use only the chart drawings with
        # positive clearance, independent of the hypothetical outcome.
        for _ in range(130):
            update(loss(train)+penalty()*2)
        keep = torch.arange(5,10,device='cuda')
        stats = dict(drawings=len(y),validation=None,constant=None)
    else:
        best = torch.full((variants,),float('inf'),device='cuda')
        best_params = save()
        for step in range(160):
            update(loss(train)+penalty())
            if (step+1)%4 == 0:
                with torch.no_grad():
                    val = loss(valid)
                    changed = val<best
                    for p,h in zip(params,best_params):
                        h[changed] = p[changed]
                    best = torch.minimum(best,val)
        with torch.no_grad():
            for p,h in zip(params,best_params):
                p.copy_(h)
            keep = best.argsort()[:3]
            const = (F.binary_cross_entropy(prior.expand_as(valid[1]),valid[1],reduction='none')*valid[2]).sum()
            stats = dict(fit=len(y),selection=len(valid[1]),validation=best[keep].mean().item(),
                         constant=const.item(),before=loss(review)[keep].mean().item())
        # Later annotations are a final personalization pass. Never use a
        # historical checkpoint's selection loss as evidence for this copy.
        anchor = save()
        alpha = dict(edge=.52,quality=.23,reject=.40,target=.34,entry=.035)[name]
        opt = torch.optim.AdamW(params,lr=.0035,fused=True)
        for step in range(55):
            update((1-alpha)*loss(train)+alpha*loss(review)+3*penalty(anchor))
    with torch.no_grad():
        stats['reviewLoss'] = loss(review)[keep].mean().item()
        stats['reviewRows'] = len(review[1])
        pred = logits(x)[keep].sigmoid().mean(0)
        # Quantile thresholds on fit data are ranking thresholds only.
        q = dict(edge=.20,quality=.30,reject=.43,stop=.5,target=.65,entry=.25)[name]
        cut = .5 if reg else torch.quantile(pred,q).item()
        models = [dict(w=w[i].T.tolist(),b=b[i,0].tolist(),out=out[i,:,0].tolist(),bias=bias[i,0].item()) for i in keep.tolist()]
        probe = raw[:6,2:]
        z = logits(((probe-mu)/sd).clamp(-4,4))[keep]
        scores = (z.clamp(0,3).expm1() if reg else z.sigmoid()).mean(0)
        probes = list(zip(probe.tolist(), scores.tolist()))
    print(name,stats,flush=True)
    return dict(keys=dataset['keys'],mu=mu.tolist(),sd=sd.tolist(),cut=cut,models=models,probes=probes,metrics=stats)

def run(payload, expected):
    gpu = verify()
    digest = hashlib.sha256(payload).hexdigest()
    if digest != expected:
        raise ValueError('Different training data')
    torch.manual_seed(20261220)
    torch.set_float32_matmul_precision('highest')
    inputs = json.loads(gzip.decompress(payload))
    start = time.perf_counter()
    heads = {k:fit(k,inputs[k]) for k in ['edge','quality','reject','entry','stop','target']}
    path = Path('tickspire-g4-'+digest[:12]+'.json')
    result = dict(format=2,gpu=gpu,digest=digest,heads=heads,seconds=time.perf_counter()-start)
    path.write_text(json.dumps(result,allow_nan=False,separators=(',',':')))
    print('Completed six heads on',gpu,'in',round(result['seconds'],2),'seconds')
    print('Candidate only',path.name,hashlib.sha256(path.read_bytes()).hexdigest())
    return path
