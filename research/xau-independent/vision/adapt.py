"""An isolated numeric rehearsal. No cases from this fit enter the comparison."""
from local import Selector,encode,load,root
import torch,json
import torch.nn.functional as F
torch.manual_seed(27183)
torch.set_num_threads(2)
old=load('reviews.gz')
earlier=[(r,k) for r,k in old if k>=0]
study=json.loads((root/'adapt.json').read_bytes())['inputs']
assert [r['id'] for r in study[-2:]]==['43','44']
rows=earlier+[(v['input'],v['label']) for v in study]
x,mask=map(torch.tensor,zip(*(encode(r) for r,k in rows)))
y=torch.tensor([k for r,k in rows])
x=x.float().clamp(-8,8)
mu=x[mask].mean(0)
sd=x[mask].std(0).clamp(min=.1)
x=(x-mu)/sd
model=Selector()
opt=torch.optim.AdamW(model.parameters(),lr=.003,weight_decay=.03)
for i in range(180):
    z=model(x,mask)
    loss=F.cross_entropy(z,y,reduction='none')
    obj=.7*loss[:len(earlier)].mean()+.3*loss[len(earlier):].mean()
    opt.zero_grad()
    obj.backward()
    opt.step()
with torch.no_grad():
    ranks=model(x,mask)[len(earlier):].argsort(dim=1,descending=True)
scores={v['id']:r.tolist().index(v['label'])+1 for v,r in zip(study,ranks)}
output={'kind':'in-sample rehearsal only','rankByScenario':scores,'mean':mu.tolist(),'std':sd.tolist(),
        'state':{k:v.tolist() for k,v in model.state_dict().items()}}
(root/'rehearsal.json').write_text(json.dumps(output))
print('Fit only, no performance claim',scores)
