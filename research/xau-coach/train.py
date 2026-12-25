"""Colab training for the XAU paper scanner. No market connections."""
import gzip
import hashlib
import json
import math
from pathlib import Path

import numpy as np
import torch
from torch import nn

if 'bundle_bytes' not in globals():
    bundle_bytes = Path('features.json.gz').read_bytes()
data = json.loads(gzip.decompress(bundle_bytes))
device = 'cuda' if torch.cuda.is_available() else 'cpu'
hardware = torch.cuda.get_device_name(0) if device == 'cuda' else 'CPU'
torch.set_num_threads(2)
print('Hardware', hardware, 'PyTorch', torch.__version__)
result = dict(version=1, hardware=hardware, torch=str(torch.__version__),
              digest=hashlib.sha256(bundle_bytes).hexdigest(), heads={})

def summarize(logits, labels, weights):
    loss = nn.functional.binary_cross_entropy_with_logits(logits, labels, reduction='none')
    return (loss * weights).sum() / weights.sum()

def fit(name, table):
    # Normalizers and priors see the historical fit rows alone.
    torch.manual_seed(721)
    def arr(rows):
        return torch.tensor(rows, device=device, dtype=torch.float32)
    fit_rows = arr(table['fit'])
    mu = fit_rows[:, 2:].mean(0)
    sd = fit_rows[:, 2:].std(0).clamp_min(0.05)
    def inputs(rows):
        return ((rows[:, 2:] - mu) / sd).clamp(-4, 4), rows[:, 0], rows[:, 1]
    x, y, w = inputs(fit_rows)
    vx, vy, vw = inputs(arr(table['validation']))
    rx, ry, rw = inputs(arr(table['review']))
    # Small, regularized nonlinear ranker. The entry head has fewer examples.
    hidden = 16 if name == 'zone' else 6
    net = nn.Sequential(nn.Linear(x.shape[1],hidden),nn.Tanh(),nn.Linear(hidden,1)).to(device)
    prior = (w*y).sum()/w.sum()
    with torch.no_grad():
        net[2].bias.fill_(torch.logit(prior).item())
        net[2].weight.zero_()
    opt = torch.optim.AdamW(net.parameters(), lr=.015, weight_decay=.08)
    def logits(t):
        return net(t).squeeze(-1)
    def export():
        return dict(w=net[0].weight.detach().tolist(), b=net[0].bias.detach().tolist(),
                    out=net[2].weight[0].detach().tolist(), bias=net[2].bias.item())
    best, epoch, saved = float('inf'), 0, None
    for k in range(1,161):
        opt.zero_grad()
        loss = summarize(logits(x), y, w)
        loss.backward()
        opt.step()
        if k % 4 == 0:
            with torch.no_grad():
                val = summarize(logits(vx),vy,vw).item()
                if val < best-0.00001:
                    best, epoch = val, k
                    saved = {key:t.clone() for key,t in net.state_dict().items()}
    net.load_state_dict(saved)
    history = export()
    with torch.no_grad():
        null = summarize(torch.logit(prior).expand_as(vy),vy,vw).item()
        p = torch.sigmoid(logits(vx))
        cutoff = p.quantile(.30).item()
        initial = summarize(logits(rx),ry,rw).item()
    # The later annotated cases are used in a separate copy. They can never
    # inform the chronological evaluation or the historical checkpoint.
    opt = torch.optim.AdamW(net.parameters(),lr=.003,weight_decay=.08)
    alpha = .12 if name == 'zone' else .035
    for k in range(20):
        opt.zero_grad()
        loss = (1-alpha)*summarize(logits(x),y,w) + alpha*summarize(logits(rx),ry,rw)
        loss = loss + 0.1*sum((t-saved[key]).square().sum() for key,t in net.named_parameters())
        loss.backward()
        opt.step()
    coached = export()
    with torch.no_grad():
        final = summarize(logits(rx),ry,rw).item()
        probes = torch.sigmoid(logits(vx[:8])).tolist()
    print(name, 'fit',len(y),'validation',len(vy),'review',len(ry),'epoch',epoch)
    print('Validation log loss',round(best,5),'constant',round(null,5),
          'review fit before / after',round(initial,5),round(final,5))
    return dict(keys=table['keys'],mu=mu.tolist(),sd=sd.tolist(),history=history,coached=coached,
                cutoff=cutoff,prior=prior.item(),epoch=epoch,validation=best,constant=null,
                reviewBefore=initial,reviewAfter=final,probes=probes)

for name in ['zone','entry']:
    result['heads'][name] = fit(name,data[name])
path = Path('xau-coach-reviewed.json')
path.write_text(json.dumps(result,allow_nan=False,separators=(',',':')))
print('Finished',path.name,'bytes',path.stat().st_size,'input',result['digest'])
if 'google.colab' in __import__('sys').modules:
    from google.colab import files
    files.download(str(path))
