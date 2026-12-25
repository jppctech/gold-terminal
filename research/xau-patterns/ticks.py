"""Independent replay on unchanged broker bid/ask files. No connection to a trading account."""
from execution import *
from functools import lru_cache

DAY_MS=86400000
def status():
    return json.loads((HISTORY/'quote_status.json').read_text())
def path(day):
    return HISTORY/'quotes'/(stamp(day)[:10]+'.npy')
@lru_cache(maxsize=8)
def quotes(day):
    return np.load(path(day),mmap_mode='r',allow_pickle=False)
def verify_archive(t,x):
    meta=json.loads((HISTORY/'data.json').read_text())
    assert meta['contract']==100
    native=HISTORY/'M5.npy'
    assert sha(native)==meta['frames']['M5']['sha256']
    b=np.load(native,mmap_mode='r')
    t5,c,_=reduce_bars(t,x,5)
    assert np.array_equal(b['time'],t5*60)
    for i,col in enumerate(['open','high','low','close']):
        assert np.array_equal(np.rint(b[col]*100).astype(int),c[:,i])
    days=np.unique(t[(t>=QUOTES)&(t<END)]//D)*D
    book=status()
    counts=[];bad=[]
    for day in days:
        a=book[stamp(day)[:10]]
        assert sha(path(day))==a['sha256']
        row=quotes(int(day))
        assert len(row)==a['count'] and (np.diff(row['ms'])>=0).all()
        assert row['ms'][0]>=0 and row['ms'][-1]<DAY_MS
        counts.append(len(row));bad.append(len(a['bad']))
    ans=dict(start=stamp(days[0])[:10],end=stamp(days[-1])[:10],sessions=len(days),ticks=sum(counts),
             mismatches=sum(bad),affected_days=sum(n>0 for n in bad),verified_m5=len(b),manifest=sha(HISTORY/'quote_status.json'))
    (OUT/'archive.json').write_text(json.dumps(ans,indent=2))
    return days,ans

def interval(when,cost,loader=quotes):
    day=int(when//D*D);start=(int(when)-day)*60000
    q=loader(day)
    left,right=np.searchsorted(q['ms'],[start+cost.delay,start+7200000])
    if left>=len(q) or int(q['ms'][left])-start>10000:return None
    seq=q[left:right+1]
    if right>=len(q):
        for d in range(1,9):
            try:next_day=loader(day+d*D)
            except FileNotFoundError:continue
            if not len(next_day):continue
            extra=next_day[:1].copy();extra['ms']+=d*DAY_MS
            seq=np.concatenate([seq,extra])
            break
    return seq
def mark(seq,fill,d,stop,tp,cost,expiry):
    dist=seq['bid']-fill if d==1 else fill-seq['ask']-cost.widen
    hit=(dist<=-stop)|(dist>=tp)|(seq['ms']>=expiry)
    closed=bool(hit.any())
    n=int(np.argmax(hit)) if closed else len(seq)-1
    why='Open' if not closed else 'Stop' if dist[n]<=-stop else 'Target' if dist[n]>=tp else 'Time'
    movement=min(tp,int(dist[n]))-cost.slip
    cash=(dist[:n+1]-cost.slip)*10-cost.fee
    cash[-1]=movement*10-cost.fee
    return cash,why,fill+d*movement

def fills(z,cost,loader=quotes,book=None):
    if book is None:book=status()
    bad=np.sort([v//60 for key in book for v in book[key]['bad']]).astype('int64')
    table=[]
    for item in z.itertuples(index=False):
        when=int(item.when);d=int(item.d);stop=int(item.stop);tp=int(item.tp)
        day=when//D*D
        rec={'eligible':False,'quality':'Insufficient support'}
        table.append(rec)
        if not stop:continue
        risk,reward,_=bracket(stop,tp,0,cost)
        if reward<3*risk:rec['quality']='Below 3R';continue
        q=interval(when,cost,loader)
        if q is None:rec['quality']='Stale';continue
        spread=int(q['ask'][0])-int(q['bid'][0])
        risk,reward,ok=bracket(stop,tp,spread,cost)
        if not ok:rec['quality']='Spread or stop';continue
        used_spread=spread+cost.widen
        fill=int(q['bid'][0])+(used_spread if d>0 else 0)+d*cost.slip
        cash,why,px=mark(q,fill,d,stop,tp,cost,(when-day+120)*60000)
        seq=q[:len(cash)]
        if ((seq['bid']<=0)|(seq['ask']<seq['bid'])).any():raise ValueError('Invalid market quote')
        start=day*60000+int(seq['ms'][0]);end=day*60000+int(seq['ms'][-1])
        delay=start-when*60000
        idle=max(delay,int(np.diff(seq['ms']).max(initial=0)))
        count=int(np.searchsorted(bad,end//60000,side='right')-np.searchsorted(bad,when))
        gap=bool((np.diff(seq['ms']//60000)>1).any())
        peak=np.maximum.accumulate(np.maximum(0,cash))
        rec.update(eligible=True,quality='M1 discrepancy' if count else 'Missing minute' if gap else 'OK',
            risk=risk,reward=reward,fill=fill,sl=fill-d*stop,target=fill+d*tp,quote_spread=used_spread,
            start_ms=start,end_ms=end,net=int(cash[-1]),adverse=int(cash.min()),favorable=int(cash.max()),
            result=why,closed=(why!='Open'),ambiguous=False,exit_price=px,gap=gap,overnight=(end//DAY_MS!=day//D),
            bad_minutes=count,delay_ms=delay,max_silence_ms=idle,nquotes=len(cash),max_spread=int((seq['ask']-seq['bid']).max())+cost.widen,
            running_dd=int((peak-cash).max()))
    return pd.concat([z.reset_index(drop=True),pd.DataFrame(table)],axis=1) if len(z) else z
def exact_dd(z,capital=10000):
    peak=balance=capital*100;worst=0.
    for a in z.itertuples(index=False):
        seq=interval(a.when,Fees(delay=int(a.delay_ms)))[:int(a.nquotes)]
        side=int(a.d)
        # Replay in millisecond sequence, including quotes sharing a timestamp.
        shift=int(a.quote_spread)-int(seq['ask'][0]-seq['bid'][0])
        fees=STRESS if shift==STRESS.widen else BASE
        assert shift==fees.widen
        cash,why,px=mark(seq,int(a.fill),side,int(a.stop),int(a.tp),fees,(a.when%D+120)*60000)
        assert int(cash[-1])==a.net and len(cash)==a.nquotes and why==a.result
        eq=balance+cash
        hi=np.maximum.accumulate(np.maximum(eq,peak))
        worst=max(worst,float(((hi-eq)/hi).max()))
        peak=int(hi[-1]);balance=int(eq[-1])
    return round(100*worst,5)

def opportunities(days,t,x):
    """Perfect foresight upper reference. Count days with any reachable gross target, ignoring stops."""
    est=estimate(t,x)
    cols=[]
    for day in days:
        day=int(day)
        q=quotes(day)
        ms=q['ms'].astype('i8')
        bid=q['bid'];ask=q['ask']
        # Range extrema in each minute. The first minute starts at the entry quote.
        starts=np.arange(1441)*60000
        offsets=np.searchsorted(ms,starts)
        ready=np.searchsorted(ms,starts[:-1]+BASE.delay)
        ok=(ready<offsets[1:])
        keys=np.flatnonzero(ok)
        valid=np.flatnonzero(offsets[1:]>offsets[:-1])
        top=np.full(1440,-10**7);low=np.full(1440,10**7)
        top[valid]=np.maximum.reduceat(bid,offsets[valid]);low[valid]=np.minimum.reduceat(ask,offsets[valid])
        ix=np.searchsorted(t,day+keys)
        j=ready[keys]
        elig=(keys>=120)&(keys<1200)&(ms[j]-starts[keys]<=10000)&(ask[j]-bid[j]<=50)&(ask[j]>=bid[j])
        elig&=(ix<len(t))&(t[np.minimum(ix,len(t)-1)]==day+keys)&(est[np.minimum(ix,len(t)-1)]<=50)
        use=keys[elig];j=ready[use]
        if not len(j):continue
        # Consecutive reduceat boundaries must exclude quotes preceding the entry within its minute.
        first=np.stack([j,offsets[use+1]],axis=1).ravel()
        high0=np.maximum.reduceat(np.r_[bid,-10**7],first)[::2]
        low0=np.minimum.reduceat(np.r_[ask,10**7],first)[::2]
        following=use[:,None]+np.arange(1,120)
        high=np.maximum(high0,top[following].max(axis=1));lo=np.minimum(low0,low[following].min(axis=1))
        end=offsets[use+120];same=end<len(q)
        high[same]=np.maximum(high[same],bid[end[same]]);lo[same]=np.minimum(lo[same],ask[end[same]])
        a=high-ask[j]-BASE.slip;b=bid[j]-BASE.slip-lo
        rec=dict(day=stamp(day)[:10],openings=len(use),up=a.max()/100,down=b.max()/100)
        for n in [1000,1025,1250,1500]:
            rec.update({f'buy_{n}':int((a>=n).sum()),f'sell_{n}':int((b>=n).sum())})
        cols.append(rec)
    r=pd.DataFrame(cols)
    r.to_csv(OUT/'hindsight.csv',index=False)
    return r
if __name__=='__main__':
    t,x=read(DATA);days,ans=verify_archive(t,x)
    print(ans,flush=True)
    r=opportunities(days,t,x)
    for v in [10,10.25,12.5,15]:print(v,len(r),int((r.up>=v).sum()),int((r.down>=v).sum()),int((r[['up','down']].max(axis=1)>=v).sum()))
