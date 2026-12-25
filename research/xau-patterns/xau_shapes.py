"""Price-only XAUUSD research. No account or trading APIs.

Rebuild 5-minute candles, detect price-pattern opportunities after close, and learn
stop distances from paths of similar, strictly older M5 and M1 patterns. GPU
objects are only used inside learn(). All USD and gold values are integer cents.
"""
from pathlib import Path
import hashlib, json, time, gc
import numpy as np
import pandas as pd

TARGETS=(1025,1250,1500)
PCTS=(50,70,85)
KS=(256,1024)
BUY=('Reclaimed low','Double bottom','Rising pullback','Deep flush')
SELL=('Failed breakout','Lower high','Upper wick','Rally stall')
NAMES=BUY+SELL
def minute(x):return int(np.datetime64(str(x),'m').astype('int64'))
def stamp(x):return str(np.datetime64(int(x),'m')).replace('T',' ')
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(f):
    with np.load(f,allow_pickle=False) as z:
        t=z['minute'].cumsum(dtype=np.int64)
        c=z['price'].cumsum(dtype=np.int32)
        bars=np.column_stack([c+z[name].astype('i4') for name in ('open','high','low')]+[c,z['spread'].astype('i4')])
    if not np.all(np.diff(t)>0) or not np.all((bars[:,2]>0)&(bars[:,1]>=np.maximum(bars[:,0],c))&(bars[:,2]<=np.minimum(bars[:,0],c))):
        raise ValueError('Bad OHLC history')
    return t,bars
def reduce_bars(t,x,n):
    key=t//n;first=np.r_[0,np.flatnonzero(key[1:]!=key[:-1])+1]
    last=np.r_[first[1:]-1,len(t)-1]
    return key[first]*n,np.column_stack([x[first,0],np.maximum.reduceat(x[:,1],first),np.minimum.reduceat(x[:,2],first),x[last,3]]),last
def lag(x,n=1):
    y=np.roll(x,n);y[:n]=x[0];return y
def trail(x,n,op='mean',shift=0):
    return getattr(pd.Series(x).rolling(n),op)().shift(shift).to_numpy()
def ema(x,n):return pd.Series(x).ewm(span=n,adjust=False).mean().to_numpy()
def tr(x):
    c=lag(x[:,3]);return np.maximum(c,x[:,1])-np.minimum(c,x[:,2])
def estimate(t,x):
    v=lag(x[:,4]);return np.where((v<=0)|(t-lag(t)!=1),50,np.maximum(20,v+5)).astype('i4')
def regimes(a):
    c=a[:,3];fast=ema(c,20);slow=ema(c,50)
    return np.where((c>fast)&(fast>slow)&(fast>lag(fast,3)),1,np.where((c<fast)&(fast<slow)&(fast<lag(fast,3)),-1,0)).astype('i1')
def pattern_masks(v,x):
    o,h,l,c=x.T
    low=trail(l,12,'min',1);high=trail(h,12,'max',1)
    first_low=trail(l,9,'min',4);first_high=trail(h,9,'max',4)
    reaction_high=trail(h,3,'max',1);reaction_low=trail(l,3,'min',1)
    local_low=trail(l,3,'min',1);local_high=trail(h,3,'max',1)
    span=np.maximum(1,h-l);zone=(c-l)/span
    approach=lag(c,4)
    trend=lag(regimes(x))
    # A buy needs a dip but can recover intrabar. A sell needs rejection, a lower high or a stalled rally.
    drop=(l<local_low)&(approach>l)&(v>0)
    push=(h>local_high)&(approach<h)&(v>0)
    masks=[
        drop&(l<low)&(c>low)&(zone>=.45),
        drop&(abs(l-first_low)<=.40*v)&(reaction_high>=first_low+v)&(zone>=.40),
        drop&(trend==1)&(l<=lag(ema(c,20)))&(c>lag(ema(c,50))),
        drop&((approach-l)>=2.0*v)&(l<=low)&(c<lag(c)),
        push&(h>high)&(c<high)&(zone<=.5),
        push&(h<first_high)&(first_high-reaction_low>1.25*v)&(trend<=0)&(c<o),
        push&((h-np.maximum(c,o))>=.5*span)&(h-l>=v)&(h>=high-.25*v),
        push&(h-approach>=1.75*v)&(zone<.65)&(h>=high)&(abs(c-o)<.6*v)]
    return masks
def candidates(t,x,trace=False):
    v,b,last=reduce_bars(t,x,5)
    p=trail(tr(b),20,shift=1)
    masks=pattern_masks(p,b)
    trend=regimes(b)
    uh,hour,_=reduce_bars(t,x,60)
    hourly=regimes(hour)
    h_vol=trail(tr(hour),14)
    prev_min=trail(tr(x),14,shift=1)
    spread=estimate(t,x)
    valid=(np.arange(len(v))>60)&(v-lag(v,23)==115)&(t[last]==v+4)
    valid&=(last>=119)&(t[last]-t[np.maximum(last-119,0)]==119)&(p>0)
    records=[]
    for side in (1,-1):
        off=0 if side>0 else 4
        setup=np.select(masks[off:off+4],np.arange(4)+off,-1)
        f=np.flatnonzero(valid&(setup>=0))
        # Separate entry logic. Buyers must close above the previous M1 high.
        # Sellers must close below two prior M1 lows with a lower-half close.
        trigger=np.full(len(f),-1,dtype=np.int64)
        for wait in range(1,6):
            i=np.minimum(last[f]+wait,len(t)-2)
            o,h,l,c=x[i,:4].T
            ok=(trigger<0)&(t[i]==v[f]+4+wait)&(t[i+1]==t[i]+1)
            if side>0:ok&=(c>o)&(c>x[i-1,1])
            else:ok&=(c<o)&(c<np.minimum(x[i-1,2],x[i-2,2]))&(2*c<=h+l)
            trigger[ok]=i[ok]
        good=trigger>=0
        f=f[good];j=trigger[good]+1
        u=np.searchsorted(uh,t[j]-60,side='right')-1
        active=(t[j]%1440>=120)&(t[j]%1440<1200)&(u>=50)&(t[j]-uh[u]<=180)&(spread[j]<=50)
        f=f[active];j=j[active];u=u[active]
        # The proposed opening timestamp is used for indexing only. Its prices are unseen.
        records.append(pd.DataFrame(dict(when=t[j],j=j,d=side,pattern=setup[f],m5=f,bar=v[f],confirm=t[j-1],
            delay=t[j]-v[f]-5,signal=x[j-1,3],extreme=b[f,2 if side>0 else 1],spread=spread[j],
            m5atr=p[f],m1atr=prev_min[j-1],h1atr=h_vol[u],trend=trend[f],h1=hourly[u])))
    s=pd.concat(records,ignore_index=True).sort_values(['when','pattern'],kind='stable').reset_index(drop=True)
    if len(s):
        assert ((s.when==s.confirm+1)&(s.bar+5<=s.confirm)&(s.delay>=1)&(s.delay<=5)).all()
    if trace:print('M5',len(b),'opportunities',len(s),s.groupby('pattern').size().to_dict(),flush=True)
    return s
def signatures(t,x,s,small=False):
    """Use full candle shapes, not thresholds on a single indicator."""
    v,b,_=reduce_bars(t,x,5)
    features=[]
    f=s.m5.to_numpy();j=s.j.to_numpy();ref=s.signal.to_numpy()
    scale=np.maximum(1,s.m5atr.to_numpy())
    def add(xx,w=1):
        a=np.array(xx,dtype='f4')
        if a.ndim==1:a=a[:,None]
        features.append(a*w)
    # Relative positions and body/wick shapes over both broad and local windows.
    for data,ix,n,unit,w in [(b,f,24,scale,1.),(x,j-1,10,np.maximum(1,s.m1atr.to_numpy()),.85)]:
        at=ix[:,None]-np.arange(n-1,-1,-1)
        o,h,l,c=[data[at,k].astype('f4') for k in range(4)]
        denom=unit.astype('f4')[:,None]
        add(np.clip((c-ref[:,None])/denom,-8,8),w/np.sqrt(n))
        add(np.clip((c-o)/denom,-4,4),w*.5/np.sqrt(n))
        add(np.clip((h-np.maximum(o,c))/denom,0,4),w*.5/np.sqrt(n))
        add(np.clip((np.minimum(o,c)-l)/denom,0,4),w*.5/np.sqrt(n))
    add(np.eye(8,dtype='f4')[s.pattern.to_numpy()],.85)
    add(np.log(scale/100),1.8)
    add(np.log(np.maximum(1,s.h1atr)/100),1.4)
    add(np.log(np.maximum(1,s.m1atr)/100),1.)
    add(s.trend,.50);add(s.h1,.50);add(s.delay/5,.45)
    add(np.minimum(1.5,s.spread/scale),.5)
    for fcn in (np.sin,np.cos):add(fcn(2*np.pi*s.when/1440),.72)
    ans=np.ascontiguousarray(np.concatenate(features,axis=1),dtype='f4')
    if not np.isfinite(ans).all():raise ValueError('Bad signature')
    return ans
def history_labels(t,x,s):
    """MAE before first target using the executable exit side. For fitting only."""
    n=len(s)
    mae=np.zeros((n,3),dtype='i4')
    done=np.zeros((n,3),dtype='i4')
    close=np.zeros(n,dtype='i4')
    j=s.j.to_numpy()
    valid=(j+120<len(t))&(t[np.minimum(j+120,len(t)-1)]==t[j]+120)
    spread=estimate(t,x)
    ids=np.flatnonzero(valid)
    dirs=s.d.to_numpy()
    for offset in range(0,len(ids),12000):
        sel=ids[offset:offset+12000];entry=j[sel];d=dirs[sel]
        pos=entry[:,None]+np.arange(121)
        buy=d[:,None]>0
        fill=x[entry,0]+(d>0)*spread[entry]+5*d
        entry_px=fill[:,None]
        op=(x[pos,0]+(~buy)*spread[pos]-entry_px)*d[:,None]
        worst=np.where(buy,x[pos,2]-entry_px,entry_px-x[pos,1]-spread[pos])
        best=np.where(buy,x[pos,1]-entry_px,entry_px-x[pos,2]-spread[pos])
        best[:,-1]=op[:,-1];worst[:,-1]=op[:,-1]
        close[sel]=op[:,-1]
        adverse=np.maximum.accumulate(-worst,axis=1)
        for i,g in enumerate(TARGETS):
            reached=best>=g
            yes=reached.any(axis=1)
            idx=np.where(yes,reached.argmax(axis=1),120)
            ar=np.arange(len(sel))
            # The opening price is processed first. An opening target cannot be stopped later on this bar.
            ma=adverse[ar,idx]
            jump=(op[ar,idx]>=g)&(idx>0)
            ma[jump]=adverse[ar[jump],idx[jump]-1]
            done[sel,i]=yes
            mae[sel,i]=ma
    return valid,mae,done,close
def references(s,ok):
    # Each side has its own chronological reference set. At least 10 minutes between origins.
    times=s.when.to_numpy();out=np.zeros(len(s),dtype=bool)
    for side in [1,-1]:
        last=-100000
        for i in np.flatnonzero(ok&(s.d.to_numpy()==side)):
            if times[i]>=last+10:
                out[i]=True;last=times[i]
    return out
def readout(paths,hit,expiry,torch):
    """For a batch of queries, build 18 learned forecasts each from older outcomes only.
    Stop screen uses nominal stop risk before gaps. Final trades replay the full path independently.
    """
    columns=[]
    for k in KS:
        for target_ix,tp in enumerate(TARGETS):
            a=paths[:,:k,target_ix]
            win=hit[:,:k,target_ix].bool()
            sorted_winners=torch.where(win,a,10000000).sort(dim=1).values
            count=win.int().sum(dim=1)
            fallback=expiry[:,:k]
            realized=torch.where(win,tp,fallback)
            for pct in PCTS:
                rank=((count*pct+99)//100-1).clamp(min=0)
                raw=sorted_winners.gather(1,rank[:,None])[:,0]+1
                stop=torch.where(count>=24,raw,0)
                # Re-evaluate all paths at this distance, including earlier failures and both-level candles.
                pnl=torch.where(a>=stop[:,None],-stop[:,None],realized)*10-120
                mean=pnl.float().mean(dim=1)
                est=(mean/(stop*10+120)).clamp(-5,5)
                columns.append(torch.stack([stop.float(),count.float(),est],dim=1))
    return torch.stack(columns,dim=1)
def warping_distance(q,refs,torch,radius):
    """Banded dynamic time warping for candle trajectories with bounded time displacement."""
    # q is [query, 1, length], refs is [query, neighbours, length].
    n=q.size(-1)
    inf=torch.full_like(refs[:,:,0],1e8)
    zero=torch.zeros_like(inf)
    prev={-1:zero}
    for i in range(n):
        now={}
        for j in range(max(0,i-radius),min(n,i+radius+1)):
            cost=torch.square(q[:,:,i]-refs[:,:,j])
            path=torch.minimum(prev.get(j-1,inf),torch.minimum(prev.get(j,inf),now.get(j-1,inf)))
            now[j]=path+cost
        prev=now
    return prev[n-1]

def fine_match(Q,X,shortlist,torch):
    # Temporal flexibility has separate limits on each timeframe. Keep candlestick
    # bodies, tails, regime and volatility as context for the trajectory match.
    match=X[shortlist]
    q=Q[:,None,:]
    simple=torch.square(match-q).sum(dim=2)
    correction=0.
    for start,width,rad in [(0,24,2),(96,10,1)]:
        u=q[:,:,start:start+width];v=match[:,:,start:start+width]
        correction=correction+warping_distance(u,v,torch,rad)-torch.square(v-u).sum(dim=2)
    return simple+.65*correction

def learn(t,x,s,output='XAUUSD_matches.npz',device='cuda',last_year=2026,limit=None):
    import torch
    gpu=device=='cuda'
    if gpu and not torch.cuda.is_available():raise RuntimeError('GPU not connected')
    torch.set_float32_matmul_precision('highest')
    tic=time.time()
    vec=signatures(t,x,s)
    ok,mae,hit,close=history_labels(t,x,s)
    ref=references(s,ok)
    print('Loaded',len(t),'M1 prices,',len(s),'patterns,',vec.shape[1],'features,',int(ref.sum()),'non-duplicate prior paths',flush=True)
    forecasts=np.zeros((len(s),len(KS)*len(PCTS)*len(TARGETS),3),dtype='f4')
    size=np.zeros(len(s),dtype='i4')
    example=np.full((len(s),5),-1,dtype='i4')
    evidence=[]
    device_name=torch.cuda.get_device_name() if gpu else 'CPU'
    if gpu:torch.cuda.reset_peak_memory_stats()
    else:torch.set_num_threads(min(6,torch.get_num_threads()))
    with torch.inference_mode():
        X=torch.from_numpy(vec).to(device)
        A=torch.from_numpy(mae).to(device)
        W=torch.from_numpy(hit).to(device)
        C=torch.from_numpy(close).to(device)
        n_pairs=0
        for year in range(2017,last_year+1):
            cut=minute(min(year,2025))-1440
            for d in [1,-1]:
                use=s.d.to_numpy()==d
                library=np.flatnonzero(ref&use&(s.when.to_numpy()+120<cut))
                query=np.flatnonzero(use&(s.when.to_numpy()>=minute(year))&(s.when.to_numpy()<minute(year+1)))
                if limit is not None:query=query[:limit]
                if not len(query):continue
                if len(library)<max(KS):raise ValueError('Insufficient library')
                earlier=s.when.to_numpy()[library].max()+120
                assert earlier<cut and cut<s.when.to_numpy()[query].min()
                n_pairs+=len(library)*len(query)
                lib=torch.as_tensor(library,device=device)
                base=X[lib].contiguous()
                norm=(base*base).sum(dim=1)
                shortlist=min(8192,len(lib))
                # Memory scales with the cross product of the two pattern sets. Reserve headroom for sorting.
                if gpu:
                    free,total=torch.cuda.mem_get_info()
                    batch=max(64,min(len(query),int(free*.72/(len(lib)*14+shortlist*24+8192))))
                else:batch=128
                for lo in range(0,len(query),batch):
                    ix=query[lo:lo+batch]
                    Q=X[torch.as_tensor(ix,device=device)]
                    # Drop the constant query norm. Top-K of 2*dot - |ref|Â² is nearest by squared distance.
                    score=Q@base.T
                    score.mul_(2).sub_(norm)
                    order=torch.argsort(score,dim=1,descending=True,stable=True)[:,:shortlist].contiguous()
                    del score
                    # Size DTW blocks to leave space for buffers and non-tensor allocations.
                    matched=torch.empty((len(ix),max(KS)),device=device,dtype=torch.int64)
                    if gpu:
                        free,total=torch.cuda.mem_get_info()
                        block=max(8,min(len(ix),int(free*.70/(shortlist*(vec.shape[1]*12+140)))))
                    else:block=8
                    for a0 in range(0,len(ix),block):
                        subset=slice(a0,a0+block)
                        ids=lib[order[subset]]
                        ids=ids.sort(dim=1).values
                        dist=fine_match(Q[subset],X,ids,torch)
                        ranks=torch.argsort(dist,dim=1,stable=True)[:,:max(KS)]
                        matched[subset]=ids.gather(1,ranks)
                        del ids,dist,ranks
                    example[ix]=matched[:,:5].cpu().numpy()
                    size[ix]=len(library)
                    for start in range(0,len(ix),4096):
                        ind=matched[start:start+4096]
                        forecasts[ix[start:start+4096]]=readout(A[ind],W[ind],C[ind],torch).cpu().numpy()
                    del order,matched,Q
                evidence.append(dict(year=year,side=d,library=len(library),queries=len(query),last_reference_exit=stamp(earlier),block=batch,dtw_batch=block))
                print(year,'BUY' if d==1 else 'SELL',len(query),'x',len(library),'elapsed',round(time.time()-tic,1),'s',flush=True)
                del lib,base,norm
                if gpu:torch.cuda.empty_cache()
    elapsed=time.time()-tic
    report=dict(accelerator=device_name,pairs=n_pairs,dtw_pairs=sum(f["queries"]*min(f["library"],8192) for f in evidence),seconds=round(elapsed,2),features=vec.shape[1],
          peak_gib=round(torch.cuda.max_memory_allocated()/2**30,2) if gpu else 0,
          total_gib=round(torch.cuda.get_device_properties(0).total_memory/2**30,2) if gpu else 0,folds=evidence,
          pytorch=str(torch.__version__),config=[list(r) for r in __import__('itertools').product(KS,TARGETS,PCTS)])
    mask=size>0
    np.savez_compressed(output,forecasts=forecasts[mask],size=size[mask],example=example[mask],
        ids=np.flatnonzero(mask),when=s.when.to_numpy()[mask],d=s.d.to_numpy()[mask],
        pattern=s.pattern.to_numpy()[mask],report=np.array(json.dumps(report)))
    print('COMPLETE',device_name,'comparisons',n_pairs,'peak GiB',report['peak_gib'],'seconds',report['seconds'],flush=True)
    print('RESULT',str(output),Path(output).stat().st_size,'SHA256',sha(output),flush=True)
    return report
if __name__=='__main__':
    import sys
    file=Path(__file__).parent/'cache'/'XAUUSD_m1.npz'
    t,x=read(file)
    s=candidates(t,x,True)
    if '--probe' in sys.argv:learn(t,x,s,output=file.with_name('probe.npz'),device='cpu',last_year=2017,limit=8)
