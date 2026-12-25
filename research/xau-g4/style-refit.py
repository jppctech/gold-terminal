"""Learn the preferred source when multiple M5 zones are touched together."""
import torch, json
def fit_style(data):
    examples = data['examples']
    def tensor(x):
        return torch.tensor(x,device='cuda',dtype=torch.float64)
    # Each group gets its own fit. Exclude every example sharing a decision
    # or source date, also for the mean and variance estimates.
    dates = [{e['group'],e['sourceDay']} for e in examples]
    mask = tensor([[int(not (held & d)) for d in dates] for held in dates]+[[1]*len(dates)])
    pools = [tensor(e['x']) for e in examples]
    counts = tensor([len(p) for p in pools])
    raw = torch.nn.utils.rnn.pad_sequence(pools,batch_first=True)
    exists = torch.arange(raw.size(1),device='cuda')[None,:] < counts[:,None]
    selected = torch.tensor([e['chosen'] for e in examples],device='cuda')
    weights = mask[:,:,None]*exists[None,:,:]/counts[None,:,None]
    weights = weights/weights.sum((1,2),keepdim=True)
    mu = torch.einsum('fbc,bcd->fd',weights,raw)
    dx = raw[None,:,:,:]-mu[:,None,None,:]
    sd = torch.einsum('fbc,fbcd->fd',weights,dx.square()).sqrt().clamp_min(.1)
    x = (dx/sd[:,None,None,:]).clamp(-3,3)
    w = torch.nn.Parameter(torch.zeros_like(mu))
    opt = torch.optim.Adam([w],lr=.035)
    def score():
        return torch.einsum('fbcd,fd->fbc',x,w).masked_fill(~exists[None,:,:],-1e6)
    idx = torch.arange(len(examples),device='cuda')
    for _ in range(180):
        opt.zero_grad(set_to_none=True)
        loss = -score().log_softmax(-1)[:,idx,selected]
        ((loss*mask).sum(1)/mask.sum(1)+.2*w.square().sum(1)).sum().backward()
        opt.step()
    with torch.no_grad():
        scores = score()
        held = scores[idx,idx]
        correct = (held.argmax(-1)==selected).sum().item()
        matched = (scores[-1].argmax(-1)==selected).sum().item()
        stats = dict(examples=len(examples),heldCorrect=correct,fitCorrect=matched,randomExpected=(1/counts).sum().item())
        print('Source selection',stats)
        return dict(mu=mu[-1].tolist(),sd=sd[-1].tolist(),w=w[-1].tolist(),keys=data['keys'],
            metrics=stats,probes=list(zip([p[0].tolist() for p in pools[:6]],scores[-1,:6,0].tolist())))
