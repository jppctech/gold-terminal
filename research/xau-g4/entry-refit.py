"""Tickspire XAUUSD. Fit a new entry decision on the actual candidate population."""
import hashlib, json, torch
from pathlib import Path

def fit_entry(raw):
    if not torch.cuda.is_available():
        raise RuntimeError('A Colab GPU is required')
    device = torch.cuda.get_device_name()
    digest = hashlib.sha256(raw).hexdigest()
    data = json.loads(raw)
    keys = data['keys']
    assert keys[9] == 'reward' and data['format'] == 1
    def tensor(values):
        return torch.tensor(values, dtype=torch.float64, device='cuda')
    rows = tensor(data['fit'])
    n = len(rows)
    d = rows.shape[1]
    assert n >= 200 and rows[:,10].min() >= 2-1e-9
    # An offset of -log(R) is the break-even logit for the planned barriers.
    # Train its residual and compare with free intercept logistic models.
    # Damped Newton updates are batched across all candidates on the GPU.
    choices = [(off, reg) for off in (1,0) for reg in (.02,.1,.5,2.,10.)]
    off = tensor([c[0] for c in choices])[:,None]
    penalty = tensor([[.01]+[reg]*(d-1) for _,reg in choices])
    def features(part, mean, sd):
        x = part[:,1:]
        z = ((x-mean)/sd).clamp(-3,3)
        return torch.cat([torch.ones_like(part[:,:1]),z],1), -off*x[:,9].log()
    def solve(train):
        x = train[:,1:]
        mean, sd = x.mean(0), x.std(0).clamp_min(.1)
        a, offset = features(train,mean,sd)
        w = torch.zeros_like(penalty)
        for step in range(14):
            p = (w @ a.T + offset).sigmoid()
            g = (p-train[:,0]) @ a / len(a) + penalty*w
            h = a.T @ ((p*(1-p))[:,:,None]*a) / len(a) + torch.diag_embed(penalty)
            w = w-torch.linalg.solve(h,g.unsqueeze(-1)).squeeze(-1).clamp(-1,1)
        return mean, sd, w
    def predict(model, part):
        a, offset = features(part,*model[:2])
        return (model[2] @ a.T + offset).sigmoid()
    def loss(pred, part):
        p = pred.clamp(1e-10,1-1e-10)
        return -(p.log()*part[:,0]+(1-p).log()*(1-part[:,0])).mean(-1)
    # Four expanding training windows, 4-trade embargo at each boundary.
    folds = []
    for i in range(4,8):
        cut = n*i//8
        test = rows[cut:n*(i+1)//8]
        folds.append(loss(predict(solve(rows[:cut-4]),test),test))
    cv = torch.stack(folds).mean(0)
    selected = int(cv.argmin())
    model = solve(rows)
    # Inspect the later validation block once after selection.
    val = tensor(data['validation'])
    assert torch.isfinite(val).all() and len(val)>0
    probs = predict(model,val)[selected]
    constant = rows[:,0].mean().expand(len(val))
    metrics = dict(fit=n,validation=len(val),cv=cv.tolist(),selected=selected,
                   loss=loss(probs,val).item(),constant=loss(constant,val).item(),
                   brier=(probs-val[:,0]).square().mean().item(),
                   constantBrier=(constant-val[:,0]).square().mean().item())
    mean, sd, w = model
    out = dict(format=1, keys=keys, gpu=device, digest=digest, parent=data['parent'],
               mean=mean.tolist(),sd=sd.tolist(),weights=w[selected,1:].tolist(),
               offset=choices[selected][0],bias=w[selected,0].item(),metrics=metrics,
               probes=list(zip(rows[:10,1:].tolist(),predict(model,rows[:10])[selected].tolist())))
    path = Path('tickspire-entry-'+digest[:12]+'.json')
    path.write_text(json.dumps(out,allow_nan=False,separators=(',',':')))
    print(device, metrics)
    print(path.name, hashlib.sha256(path.read_bytes()).hexdigest())
    return path
