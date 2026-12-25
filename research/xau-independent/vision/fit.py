"""R7. Exact final-down-projection LoRA from cached multimodal activations."""
import gzip, hashlib, json, math, os, sys, time, zipfile
from pathlib import Path
import numpy as np
import torch
import torch.nn.functional as F
from chart import batch

SEED, RANK, UPDATES = 27183, 8, 120
LETTERS='ABCDN'
def read(path):
    data=Path(path).read_bytes()
    return json.loads(gzip.decompress(data)),hashlib.sha256(data).hexdigest()

def logits(x,z,norm,w,eps,adapter=None):
    if adapter is not None:
        a,b=adapter
        z=z+F.linear(F.linear(x,a),b)
    return F.linear(z*torch.rsqrt(z.square().mean(-1,True)+eps)*norm,w)

def fit(x,z,norm,w,eps,target,teacher=None):
    train=(target>=0).nonzero().flatten()
    assert len(train)>0 and (target[train]<5).all()
    torch.manual_seed(SEED)
    # Scale using the optimization split only, then fold scales into A and B.
    sx=x[train].square().mean().sqrt().clamp(min=1e-5)
    sz=z[train].square().mean().sqrt().clamp(min=1e-5)
    a=torch.nn.Parameter(torch.randn(RANK,x.shape[1],device=x.device)/math.sqrt(x.shape[1]))
    b=torch.nn.Parameter(torch.zeros(z.shape[1],RANK,device=x.device))
    opt=torch.optim.AdamW([a,b],lr=.003,weight_decay=.03)
    losses=[]
    for step in range(UPDATES):
        idx=train[torch.randperm(len(train),device=x.device)[:64]]
        out=logits(x[idx],z[idx],norm,w,eps,(a/sx,b*sz))
        ce=F.cross_entropy(out,target[idx],label_smoothing=.025)
        if teacher is not None:
            kd=F.kl_div(F.log_softmax(out/2,dim=-1),F.softmax(teacher[idx]/2,dim=-1),reduction='batchmean')*4
            ce=.65*ce+.35*kd
        opt.zero_grad()
        ce.backward()
        torch.nn.utils.clip_grad_norm_([a,b],1)
        opt.step()
        losses.append(ce.item())
    assert np.isfinite(losses).all()
    return (a.detach()/sx,b.detach()*sz),[round(float(np.mean(s)),6) for s in [losses[:10],losses[-10:]]]

def load(size,device):
    from transformers import AutoProcessor,Qwen3_5ForConditionalGeneration
    dtype=torch.float16 if device=='cuda' and not torch.cuda.is_bf16_supported() else torch.bfloat16
    proc=AutoProcessor.from_pretrained(size+'b',local_files_only=True)
    model=Qwen3_5ForConditionalGeneration.from_pretrained(size+'b',dtype=dtype,
        local_files_only=True,attn_implementation='sdpa').to(device).eval().requires_grad_(False)
    return proc,model

def collect(proc,model,rows,device,bs,adapter=None):
    lm=model.model.language_model
    ids=[proc.tokenizer.encode(c,add_special_tokens=False) for c in LETTERS]
    assert all(len(i)==1 for i in ids)
    ids=[i[0] for i in ids]
    xs,zs,ys=[],[],[]
    with torch.no_grad():
        w=model.lm_head.weight[ids].float().clone()
        norm=lm.norm.weight.float()+1
        def capture(m,inputs,output):
            x=inputs[0][:,-1].float().contiguous()
            xs.append(x)
            if adapter is not None:
                a,b=adapter
                output[:,-1]+=F.linear(F.linear(x,a),b).to(output.dtype)
        def residual(m,inputs):
            zs.append(inputs[0][:,-1].float().contiguous())
        hook=lm.layers[-1].mlp.down_proj.register_forward_hook(capture)
        final=lm.norm.register_forward_pre_hook(residual)
        try:
            t=time.time()
            for start in range(0,len(rows),bs):
                inputs=batch(proc,rows[start:start+bs]).to(device)
                outputs=model.model(**inputs,use_cache=False)
                scores=F.linear(outputs.last_hidden_state[:,-1].float(),w)
                if not torch.isfinite(scores).all(): raise ValueError('Nonfinite text logits')
                ys.append(scores)
                if start%(bs*6)==0:print('Encoded',start+len(scores),'/',len(rows),round(time.time()-t,1),'s',flush=True)
        finally:
            hook.remove()
            final.remove()
        x,z,ys=map(torch.cat,(xs,zs,ys))
        eps=lm.norm.eps
        assert x.size(0)==len(rows) and (logits(x,z,norm,w,eps)-ys).abs().max()<.16
        return x,z,norm,w,eps

def run(size,bs):
    rows,sha=read('reviews.gz')
    device='cuda'
    assert torch.cuda.is_available()
    proc,model=load(size,device)
    inputs=[r for r,y in rows]
    y=torch.tensor([y for r,y in rows],device=device)
    print(size,sha,len(rows),'fit',int((y>=0).sum()),model.dtype,flush=True)
    x,z,norm,w,eps=collect(proc,model,inputs,device,bs)
    teacher=None
    if size=='2':
        state=json.loads(Path('4-result.json').read_text())
        assert state['sha']==sha
        teacher=torch.tensor(state['tuned'],device=device)
    base=logits(x,z,norm,w,eps)
    params,loss=fit(x,z,norm,w,eps,y,teacher)
    tuned=logits(x,z,norm,w,eps,params)
    assert torch.isfinite(tuned).all()
    # Check that applying the adapter in the actual transformer reproduces the cache.
    count=min(bs,len(rows))
    direct=logits(*collect(proc,model,inputs[:count],device,bs,params))
    drift=float((direct-tuned[:count]).abs().max())
    assert drift<.3,drift
    print('Final projection',size,loss,'max error',drift,flush=True)
    def cpu(t):return t.detach().cpu().numpy()
    a,b=params
    np.savez_compressed(size+'-lora.npz',a=cpu(a),b=cpu(b),norm=cpu(norm),w=cpu(w),eps=eps)
    # Anonymous decision activations for a full independent CPU head replay.
    np.savez_compressed(size+'-hidden.npz',x=cpu(x).astype('float16'),z=cpu(z).astype('float16'))
    state={'sha':sha,'model':'Qwen3.5-'+size+'B','target':'model.language_model.layers.'+str(len(model.model.language_model.layers)-1)+'.mlp.down_proj',
        'device':torch.cuda.get_device_name(),'peakGiB':torch.cuda.max_memory_allocated()/2**30,
        'dtype':str(model.dtype),'version':torch.__version__,'rank':RANK,'steps':UPDATES,'seed':SEED,'loss':loss,'direct':drift,
        'distillation':teacher is not None,'letters':LETTERS,'base':base.tolist(),'tuned':tuned.tolist()}
    Path(size+'-result.json').write_text(json.dumps(state))
    with zipfile.ZipFile(size+'-out.zip','w',zipfile.ZIP_DEFLATED) as f:
        for suffix in ['lora.npz','hidden.npz','result.json']:f.write(size+'-'+suffix)
    print('Exported',size,hashlib.sha256(Path(size+'-out.zip').read_bytes()).hexdigest(),flush=True)

if __name__=='__main__':run(sys.argv[1],int(sys.argv[2]))
