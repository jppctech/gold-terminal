"""Portable numeric student and two auxiliary diagnostics. CPU only."""
import gzip,json,math,hashlib
from pathlib import Path
import torch
from torch import nn
import torch.nn.functional as F
from time import perf_counter
import numpy as np

root=Path(__file__).resolve().parent.parent/'private/vision-7'
def load(n):
    with gzip.open(root/n) as f:return json.load(f)

def vector(prices,z):
    # Prices expressed in hundredths of a typical range. Reflect shorts into demand.
    sign,age,low,high=z
    far,near=(low,high) if sign>0 else (-high,-low)
    def candle(c):
        o,h,l,b=c
        return (o,h,l,b) if sign>0 else (-o,-l,-h,-b)
    o,h,l,c=candle(prices[-1])
    width=max(1,near-far)
    age=max(1,age)
    x=[sign, math.log1p(age),far/100,near/100,width/100,(l-far)/width,
        (c-near)/width,(c-l)/max(1,h-l),(min(c,o)-l)/100,(c-o)/100,
        sign*prices[-4][-1]/100,sign*prices[-10][-1]/100]
    if age>=len(prices):return x+[0]*13
    launch=[candle(v) for v in prices[-age-1:-1]]
    a,b,d,e=launch[0]
    away=[k[1] for k in launch]
    return x+[1,(e-a)/100,(min(e,a)-d)/100,(d-far)/width,(max(e,a)-near)/width,
              (max(away[:4])-near)/100,(max(away)-near)/100,
              sum(v[2]>near for v in launch)/age,sum(v[3]<far for v in launch)/age,
              (min(v[2] for v in launch)-far)/100,(e-d)/max(1,b-d),
              (age-1-away.index(max(away)))/age,(launch[-1][3]-near)/100]

def encode(row):
    prices,opts=row
    assert 2<=len(opts)<=4
    x=[vector(prices,z) for z in opts]
    return x+[[0]*len(x[0])]*(4-len(x)),[i<len(x) for i in range(4)]

class Selector(nn.Module):
    def __init__(self):
        super().__init__()
        self.point=nn.Sequential(nn.Linear(25,32),nn.SiLU(),nn.Linear(32,16),nn.SiLU())
        self.vote=nn.Sequential(nn.Linear(32,16),nn.SiLU(),nn.Linear(16,1))
        self.omit=nn.Linear(16,1)
    def forward(self,x,mask):
        z=self.point(x)
        context=(z*mask[:,:,None]).sum(1)/mask.sum(1,keepdim=True)
        choices=self.vote(torch.cat([z,context[:,None].expand_as(z)],2)).squeeze(-1)
        return torch.cat([choices.masked_fill(~mask,-1e4),self.omit(context)],1)

def select(data,weak,teacher):
    # Qwen logits are accessed only for rows with disclosed fitting labels.
    pairs=[r['input'] for r in weak]+[r[0] for r in data]
    x,mask=map(torch.tensor,zip(*(encode(s) for s in pairs)))
    n=len(weak)
    y=torch.tensor([r['teacher'] for r in weak]+[r[1] for r in data])
    use=torch.where(y[n:]>=0)[0]
    split=n*9//10
    x=x.float().clamp(-8,8)
    mu=x[:split][mask[:split]].mean(0)
    sd=x[:split][mask[:split]].std(0).clamp(min=.1)
    x=(x-mu)/sd
    model=Selector()
    optimizer=torch.optim.AdamW(model.parameters(),lr=.005)
    for epoch in range(12):
        for i in torch.randperm(split).split(128):
            loss=F.cross_entropy(model(x[i],mask[i]),y[i])
            optimizer.zero_grad();loss.backward();optimizer.step()
    with torch.no_grad():
        acc=float((model(x[split:n],mask[split:n]).argmax(1)==y[split:n]).float().mean())
    optimizer=torch.optim.AdamW(model.parameters(),lr=.002)
    soft=torch.tensor([teacher['tuned'][i] for i in use.tolist()])
    for epoch in range(40):
        out=model(x[n+use],mask[n+use])
        teach=(soft/2).softmax(1)*torch.cat([mask[n+use],torch.ones(len(use),1)],1)
        teach=teach/teach.sum(1,keepdim=True)
        loss=.85*F.cross_entropy(out,y[n+use])+.15*4*F.kl_div((out/2).log_softmax(1),teach,reduction='batchmean')
        optimizer.zero_grad();loss.backward();optimizer.step()
    with torch.no_grad():
        start=perf_counter()
        out=model(x[n:],mask[n:])
        ms=(perf_counter()-start)*1000
        assert torch.allclose(out[:,:4].flip(1),model(x[n:].flip(1),mask[n:].flip(1))[:,:4],atol=1e-5)
    weights={'mean':mu.tolist(),'std':sd.tolist(),'state':{k:v.tolist() for k,v in model.state_dict().items()}}
    (root/'numeric-weights.json').write_text(json.dumps(weights))
    return {'weakValidation':acc,'msBatch':ms,'tuned':out.tolist(),'sha':teacher['sha']}

def diagnostic(rows,key,cols):
    # Exclude the preceding six hours at the split to purge the race horizon.
    rows=sorted(rows,key=lambda r:r[key])
    t=rows[4*len(rows)//5][key]
    x=torch.tensor([r['x']+r.get('m',[]) for r in rows],dtype=torch.float32).clamp(-8,8)
    y=torch.tensor([r.get('y',r.get('relief')) for r in rows],dtype=torch.float32)
    times=torch.tensor([r[key] for r in rows])
    fit=times<t-21600
    test=times>=t
    mu=x[fit].mean(0);sd=x[fit].std(0).clamp(min=.1)
    x=(x-mu)/sd
    model=nn.Sequential(nn.Linear(x.size(1),16),nn.SiLU(),nn.Linear(16,1))
    optimizer=torch.optim.AdamW(model.parameters(),lr=.004)
    for _ in range(12):
        for i in torch.where(fit)[0][torch.randperm(int(fit.sum()))].split(256):
            loss=F.binary_cross_entropy_with_logits(model(x[i]).flatten(),y[i])
            optimizer.zero_grad();loss.backward();optimizer.step()
    with torch.no_grad():
        p=model(x[test]).sigmoid().flatten()
        stats={'train':int(fit.sum()),'test':int(test.sum()),'brier':float((p-y[test]).square().mean()),
               'constant':float((y[fit].mean()-y[test]).square().mean())}
    return stats,{'features':cols,'mean':mu.tolist(),'std':sd.tolist(),'state':{k:v.tolist() for k,v in model.state_dict().items()}}

if __name__=='__main__':
    torch.manual_seed(27183)
    torch.set_num_threads(2)
    ref=load('reference.gz')
    teacher=json.loads((root/'2-result.json').read_text())
    assert teacher['sha']==hashlib.sha256((root/'reviews.gz').read_bytes()).hexdigest()
    out=select(load('reviews.gz'),ref['origins'],teacher)
    print(out['weakValidation'],out['msBatch'])
    (root/'numeric.json').write_text(json.dumps(out))
    for n,rows,columns,t in [('m5',ref['passes']+ref['rejects'],ref['columns'][0],'a'),('m1',ref['minute'],sum(ref['columns'],[]),'time')]:
        stats,params=diagnostic(rows,t,columns)
        (root/(n+'-proxy.json')).write_text(json.dumps(dict(stats=stats,**params)))
        print(n,stats)
