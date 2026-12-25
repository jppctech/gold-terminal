"""A separate failed-break, displacement and M1 retest detector. No future pivots."""
from zones import context
from families import *
from dataclasses import dataclass
@dataclass(frozen=True)
class Sequence:
    lookback:int=30
    recover:int=4
    pivot:int=3
    break_window:int=8
    shift_size:float=.30
    touch_window:int=12
    close_window:int=3
    band:float=.15
    close_fraction:float=.35

BANDS=('Break level','Midpoint','Opposing candle','Swept level')

def breaks(m,d,params=Sequence()):
    a=m.M1
    lo,hi=(a.l,a.h) if d==1 else (-a.h,-a.l)
    o,c=(a.o,a.c) if d==1 else (-a.o,-a.c)
    # Sign-normalized series. For sells, resistance becomes a minimum of -high.
    prior=rolling(lo,params.lookback,'min',1)
    ta=lag(a.atr)
    take=(lo<prior)&(prior-lo>=np.maximum(2,.05*ta))&(ta>0)
    take &= (a.t-lag(a.t,params.lookback)==params.lookback*60)
    # This upper context is only a cost and scale guard. It is applied at entry.
    i=np.flatnonzero(take)
    first=prior[i].astype('i4')
    v=ta[i]
    apex=np.maximum.reduce([hi[i-k] for k in range(params.pivot+1)])
    reclaim=np.full(len(i),-1,dtype='i8')
    shift=np.full(len(i),-1,dtype='i8')
    # A bearish (bullish for supply) candle may only be used after it has closed.
    opposing=np.full(len(i),-1,dtype='i8')
    extreme=lo[i].copy()
    alive=np.ones(len(i),dtype=bool)
    for k in range(params.recover+params.break_window):
        j=np.minimum(len(a)-1,i+k)
        alive &= (a.t[j]==a.t[i]+k*60)
        active=alive & (shift<0)
        extreme=np.where(active,np.minimum(extreme,lo[j]),extreme)
        opposing=np.where(active&(c[j]<o[j]),j,opposing)
        break_ok=active&(reclaim>=0)&(j<=reclaim+params.break_window)&(c[j]>apex)&(c[j]-o[j]>=params.shift_size*v)
        shift[break_ok]=j[break_ok]
        # Reclaim is its own completed bar. The displacement cannot be credited on it.
        recover=active&(reclaim<0)&(k<params.recover)&(c[j]>first)
        reclaim[recover]=j[recover]
        alive &= ~((shift<0)&(c[j]<first-1.0*v))
    use=(shift>=0)
    u=i[use]
    j=shift[use]
    # Avoid duplicate origins for a single structural break. The first sweep has priority.
    t=pd.DataFrame(dict(sweep=u,level=first[use],sweep_extreme=extreme[use],reclaimed=reclaim[use],broken=apex[use],
        thrust=j,origin=opposing[use],pre_atr=v[use],d=d))
    return t.sort_values(['thrust','sweep'],kind='stable').drop_duplicates('thrust').reset_index(drop=True)
def bands(m,z,d,p=Sequence()):
    a=m.M1
    lo,hi=(a.l,a.h) if d>0 else (-a.h,-a.l)
    o,c=(a.o,a.c) if d>0 else (-a.o,-a.c)
    idx=z.thrust.to_numpy();start=idx+1
    prev=z.origin.to_numpy()
    v=z.pre_atr.to_numpy()
    b=z.broken.to_numpy()
    tol=np.maximum(2,np.rint(v*p.band)).astype('i4')
    extreme=z.sweep_extreme.to_numpy()
    swept=z.level.to_numpy()
    length=c[idx]-extreme
    base=np.maximum(0,prev)
    for name,front,back in [
        ('Break level',b+tol,b-tol),
        ('Midpoint',c[idx]-np.rint(length*.45).astype('i4'),c[idx]-np.rint(length*.65).astype('i4')),
        ('Opposing candle',o[base],lo[base]),
        ('Swept level',swept+tol,swept-tol)]:
        eligible=(c[idx]>front)&(front>back)
        if name=='Opposing candle':eligible&=prev>=0
        had_touch=np.full(len(idx),-1,dtype='i8')
        signal=np.full(len(idx),-1,dtype='i8')
        wick=front+10**8
        for k in range(p.touch_window+p.close_window-1):
            at=np.minimum(len(a)-1,start+k);nxt=np.minimum(at+1,len(a)-1)
            eligible&=(a.t[at]==a.t[idx]+(k+1)*60)&(a.t[nxt]==a.t[at]+60)
            open_candidate=eligible&(signal<0)
            first=open_candidate&(had_touch<0)&(k<p.touch_window)&(lo[at]<=front)
            had_touch[first]=at[first]
            live=open_candidate&(had_touch>=0)&(at<had_touch+p.close_window)
            wick=np.where(live,np.minimum(wick,lo[at]),wick)
            eligible&=(c[at]>=back-.12*v)&(lo[at]>=extreme-.25*v)
            bounce=(c[at]>front)&(c[at]>o[at])&(hi[at]-c[at]<=p.close_fraction*(hi[at]-lo[at]))
            action=live&eligible&bounce
            signal[action]=at[action]
        k=np.flatnonzero(signal>=0)
        if not len(k):continue
        index=idx[k];q=signal[k];hit=had_touch[k];j=q+1
        s=z.iloc[k].copy()
        s['source']=name;s['trigger']='Break and retest'
        s['level']=s.level*d;s['broken']=s.broken*d;s['sweep_extreme']=s.sweep_extreme*d
        s['formed']=a.t[s.sweep.to_numpy()]
        s['reclaimed']=a.t[s.reclaimed.to_numpy()]
        s['known']=a.t[index]+60
        s['expires']=a.t[index]+60*(p.touch_window+p.close_window)
        s['edge']=front[k]*d;s['far']=back[k]*d;s['zvol']=v[k]
        s['departure']=length[k]/v[k]
        s['touch']=a.t[hit];s['wick']=wick[k]*d
        s['j']=j;s['signal']=a.t[q];s['when']=a.t[j]
        s['shift_body']=(c[index]-o[index])/v[k]
        s['body']=(c[q]-o[q])/v[k]
        s['span']=(hi[q]-lo[q])/v[k]
        s['wick_dist']=(c[q]-wick[k])/v[k]
        s['penetration']=(swept[k]-extreme[k])/v[k]
        s['wait']=(q-index).astype('i4')
        s['sweep_vol']=a.v[s.sweep.to_numpy()]/np.maximum(1,a.v[s.sweep.to_numpy()-1])
        s['trigger_vol']=a.v[q]/np.maximum(1,a.v[q-1])
        s['sweep_recent']=(a.t[q]-a.t[s.sweep.to_numpy()])//60
        s['m1_from_open']=(c[q]-o[q-15])/v[k]
        for size in [3,10,30,60,240]:
            before=np.maximum(0,q-size)
            s['m1_ret'+str(size)]=(c[q]-c[before])/v[k]
        yield s
def scan(m,p=Sequence()):
    both=[]
    for d in (1,-1):
        z=breaks(m,d,p)
        for s in bands(m,z,d,p):both.append(s)
    if not both:return pd.DataFrame()
    s=pd.concat(both,ignore_index=True).sort_values(['when','known'],ascending=[True,False],kind='stable').reset_index(drop=True)
    s=context(m,s)
    return s
def prep():
    m=Market(until=TUNE)
    for n in [15,30,60,120]:
        z=scan(m,Sequence(lookback=n))
        z.to_parquet(CACHE/f'second_{n}.parquet',index=False,compression='zstd')
        w=z[base_mask(z)]
        print('lookback',n,'total',len(z),'after common guards',len(w))
        print(w.groupby('source').size(),flush=True)
if __name__=='__main__':prep()
