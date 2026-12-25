"""Causal zone and return detector. Express both sides in the trade's direction for symmetry."""
from market import *
from dataclasses import dataclass

@dataclass(frozen=True)
class Detector:
    departure:float=1.0
    band:float=.12
    confirm:int=12
    wick_fraction:float=.33
    life_factor:float=1.
    shift:int=3
    max_breach:float=.50

KINDS=['Base','Swing','Flip','Gap']
TIMEFRAMES=['M5','M15','H1']
CLOCKS=['Prior day','Asia','Europe']
CONFIRMS=['Reclaim','Sweep','Shift','Second touch']

def pack(source,side,idx,anchor,known,expires,front,back,atr,push):
    if len(idx)==0:return pd.DataFrame()
    return pd.DataFrame(dict(source=source,d=side,formed=anchor[idx],known=known[idx],expires=expires[idx],
        edge=np.rint(front[idx]*side).astype('i4'),far=np.rint(back[idx]*side).astype('i4'),
        zvol=atr[idx],departure=push[idx]))
def bar_zones(m,k,p=Detector(),only=None):
    a=getattr(m,k)
    t=a.t;finish=t+a.step
    # Use ATR from before the three-bar pattern. The final candle is complete.
    vol=lag(a.atr,3)
    span=a.h-a.l
    life={'M5':4,'M15':8,'H1':12}[k]
    expires=finish+int(life*3600*p.life_factor)
    ok=(np.arange(len(a))>=20)&(vol>0)&(t-lag(t,3)==3*a.step)
    pool={name:[] for name in KINDS}
    for d in [1,-1]:
        o,c=d*a.o,d*a.c
        hi,lo=(a.h,a.l) if d==1 else (-a.l,-a.h)
        ph=lag(hi);pl=lag(lo);pc=lag(c);po=lag(o)
        u=lag(hi,2);v=lag(lo,2);a0=lag(o,2);b0=lag(c,2)
        strong=(c>o)&((hi-c)<=.30*span)
        laststrong=(pc>po)&((ph-pc)<=.30*(ph-pl))
        def add(kind,condition,edge,far,strength,anchor):
            if only and kind!=only:return
            idx=np.flatnonzero(ok&condition&(edge-far>=1)&(c>edge))
            tab=pack(k+' '+kind,d,idx,anchor,finish,expires,edge,far,vol,strength)
            if len(tab):pool[kind].append(tab)
        # A compact base followed by two departure candles and a break of earlier highs/lows.
        front=np.maximum(a0,b0)
        narrow=(u-v<=1.05*vol)&(np.abs(b0-a0)<=.62*vol)
        push=(c-front)/np.maximum(1,vol)
        add('Base',narrow & (pc>front)&(pl>=v-.15*vol)&(lo>v)&(c>=pc)&(strong|laststrong)&
            (push>=p.departure)&(c>rolling(hi,6,'max',2)),front,v,push,lag(t,2))
        # The pivot is never actionable until the second right-hand bar closes.
        pivot=(v<lag(lo,3))&(v<lag(lo,4))&(v<pl)&(v<lo)
        width=np.maximum(1,np.clip(np.minimum(a0,b0)-v,.18*vol,.55*vol))
        excursion=(c-v)/np.maximum(1,vol)
        add('Swing',pivot&(excursion>=p.departure)&(c>u)&(t-lag(t,4)==4*a.step),
            v+width,v,excursion,lag(t,2))
        # The wall is the prior 12 completed bars, including no part of the crossing candle.
        level=rolling(hi,12,'max',1)
        width=np.maximum(1,np.rint(p.band*vol))
        add('Flip',strong&(c>level+np.maximum(width,.32*p.departure*vol))&(o<=level)&
            ((c-o)>.65*vol),level+width,level-width,(c-level)/np.maximum(1,vol),t)
        # Three-bar displacement gap. No unconfirmed gap is eligible for a fill.
        add('Gap',laststrong&((pc-po)>.70*p.departure*vol)&((lo-u)>.18*vol)&
            ((lo-u)<=1.6*vol)&(c>lo+.05*vol),lo,u,(pc-po)/np.maximum(1,vol),lag(t,2))
    for kind,tables in pool.items():
        if tables:yield k+' '+kind,pd.concat(tables,ignore_index=True).sort_values('known',kind='stable').reset_index(drop=True)

def clock_zones(m,p=Detector(),only=None):
    # An established low is demand and an established high is supply.
    m5=m.M5;days=m5.t//DAY*DAY
    for name,start,stop in [('Prior day',0,0),('Asia',2,8),('Europe',8,14)]:
        if only and name!=only:continue
        if name=='Prior day':
            a=m.D1
            anchor=a.t[:-1]
            known=a.t[1:]
            h,l=a.h[:-1],a.l[:-1]
        else:
            minutes=(m5.t-days)//60
            use=(minutes>=start*60)&(minutes<stop*60)
            tab=pd.DataFrame({'day':days[use],'high':m5.h[use],'low':m5.l[use]}).groupby('day')
            full=tab.size()>=(stop-start)*11
            selected=full[full].index.to_numpy()
            anchor=selected+start*3600
            known=selected+stop*3600
            h=tab.high.max().loc[selected].to_numpy()
            l=tab.low.min().loc[selected].to_numpy()
        j=m.H1.ix(known)
        vol=m.H1.atr[np.maximum(j,0)]
        w=np.maximum(2,np.rint(vol*p.band))
        expires=known//DAY*DAY+19*3600
        keep=(j>=20)&(vol>0)&((h-l)>4*w)
        tables=[]
        for d in [1,-1]:
            level=l if d==1 else -h
            # Levels from closed sessions only. At first open, never skip an earlier test.
            prev=m.M1.ix(known)
            ix=np.flatnonzero(keep&(prev>=0)&(d*m.M1.c[np.maximum(0,prev)]>level+w))
            tab=pack(name,d,ix,anchor,known,expires,level+w,level-w,vol,(h-l)/np.maximum(vol,1))
            if len(tab):tables.append(tab)
        if tables:yield name,pd.concat(tables,ignore_index=True).sort_values('known',kind='stable').reset_index(drop=True)

def seeds(m,p=Detector(),only=None):
    for tf in TIMEFRAMES:
        if not only or only.startswith(tf+' '):
            yield from bar_zones(m,tf,p,only.split(' ')[1] if only else None)
    if only is None or only in CLOCKS:
        yield from clock_zones(m,p,only)

def touch(m,z):
    a=m.M1
    t=z.known.to_numpy()
    start=np.searchsorted(a.t,t)
    stop=np.searchsorted(a.t,z.expires.to_numpy())
    edge=z.edge.to_numpy();d=z.d.to_numpy()
    pos=np.full(len(z),-1,dtype='i8')
    active=np.flatnonzero(start<stop)
    steps=0
    while len(active):
        j=start[active]+steps
        now=np.where(d[active]>0,a.l[j]<=edge[active],a.h[j]>=edge[active])
        pos[active[now]]=j[now]
        active=active[(~now)&(j+1<stop[active])]
        steps+=1
    return pos

def confirm(m,z,pos,p=Detector()):
    """One opportunity per definition and per seed, even when the time filter rejects it."""
    a=m.M1
    idz=np.flatnonzero(pos>=max(15,p.shift))
    if not len(idz):return pd.DataFrame()
    s=z.iloc[idz].reset_index(drop=True)
    first=pos[idz]
    d=s.d.to_numpy().astype('i4')
    edge=s.edge.to_numpy()*d
    far=s.far.to_numpy()*d
    vol=s.zvol.to_numpy()
    expiry=s.expires.to_numpy()
    # Entries are at the next open. Confirmation has no access to the next bar's prices.
    times=a.t[first]
    valid=(a.t[first]-a.t[first-p.shift]==60*p.shift)
    swept=np.zeros(len(first),dtype=bool)
    extreme=far+10**8
    marker=np.zeros(len(first),dtype='i4')
    shift_at=np.full(len(first),-1,dtype='i4')
    hits={kind:np.full(len(first),-1,dtype='i8') for kind in CONFIRMS}
    wicks={kind:np.zeros(len(first),dtype='i4') for kind in CONFIRMS}
    for lag0 in range(p.confirm):
        j=np.minimum(len(a)-1,first+lag0)
        k=np.minimum(j+1,len(a)-1)
        hi=np.where(d==1,a.h[j],-a.l[j])
        lo=np.where(d==1,a.l[j],-a.h[j])
        c=a.c[j]*d;o=a.o[j]*d
        extreme=np.minimum(extreme,lo)
        swept|=(lo<far)
        valid&=(a.t[k]==times+(lag0+1)*60)&(a.t[j]==times+lag0*60)&(a.t[j]<expiry)
        valid&=(c>=far-.1*vol)&(extreme>=far-p.max_breach*vol)
        rejection=(c>o)&(hi-c<=p.wick_fraction*(hi-lo))&(c-o>=.15*a.atr[j])
        valid_close=valid&(c>edge)
        def record(name,which):
            ok=valid_close&which&(hits[name]<0)
            hits[name][ok]=k[ok]
            wicks[name][ok]=extreme[ok]*d[ok]
        record('Reclaim',rejection)
        record('Sweep',rejection&swept)
        if lag0>0:
            reference=np.maximum.reduce([np.where(d==1,a.h[j-i],-a.l[j-i]) for i in range(1,p.shift+1)])
            through=valid_close&(c>reference)&(c>o)
            # The retest must be later than the breakout. A close below cancels the micro-level.
            later=(shift_at>=0)&(lag0>shift_at)
            record('Second touch',later&(lo<=marker)&(c>marker)&(c>o))
            marker[later&(c<marker)]=-10**8
            new=through&(shift_at<0)
            shift_at[new]=lag0;marker[new]=reference[new]
            record('Shift',through)
    out=[]
    for key,op in hits.items():
        keep=op>=0
        if not keep.any():continue
        t=s.loc[keep].copy()
        t['trigger']=key;t['j']=op[keep];t['touch']=times[keep];t['wick']=wicks[key][keep]
        t['signal']=a.t[op[keep]]-60
        t['when']=a.t[op[keep]]
        out.append(t)
    if not out:return pd.DataFrame()
    return pd.concat(out,ignore_index=True).sort_values(['when','known'],ascending=[True,False],kind='stable').reset_index(drop=True)

def context(m,s):
    if not len(s):return s
    s=s.copy()
    t=s.when.to_numpy()
    j=s.j.to_numpy();d=s.d.to_numpy()
    s['hour']=(t%DAY)//3600
    s['duration']=(t-s.known.to_numpy())//60
    s['delay']=(t-60-s.touch.to_numpy())//60
    s['width']=abs(s.edge-s.far)
    s['spread']=m.M1.base_spread[j]
    s['m1atr']=m.M1.atr[j-1]
    s['signal_bid']=m.M1.c[j-1]
    s['dist']=(s.signal_bid-s.edge)*d
    s['depth']=(s.edge-s.wick)*d
    s['approach']=(m.M1.c[j-1]-m.M1.c[j-11])*d
    good=(t>=m.start)&(t<m.until)
    for k in ['M5','M15','H1','H4','D1']:
        x=getattr(m,k)
        ix=x.ix(t)
        good&=ix>=50
        if k!='D1':good&=t-x.t[ix]<=max(2*x.step,3600)+3600
        s[k+'_bias']=d*(x.c[ix]-x.e20[ix])
        s[k+'_trend']=d*(x.e20[ix]-x.e50[ix])
        s[k+'_slope']=d*x.slope[ix]
        s[k+'_atr']=x.atr[ix]
        s[k+'_range']=(m.M1.c[j-1]-(x.hi12[ix]+x.lo12[ix])/2)*d/np.maximum(x.hi12[ix]-x.lo12[ix],1)
    s['good']=good
    return s

def materialize(m,p=Detector(),only=None):
    for name,seeds0 in seeds(m,p,only):
        x=touch(m,seeds0)
        s=confirm(m,seeds0,x,p)
        yield name,context(m,s),len(seeds0),int((x>=0).sum())

def build(until=TUNE):
    import time
    started=time.perf_counter()
    m=Market(until=until)
    folder=CACHE/'dev'
    folder.mkdir(exist_ok=True)
    stats={}
    for name,s,n,a in materialize(m):
        stats[name]={'formed':n,'touches':a,'confirmations':len(s)}
        s.to_parquet(folder/(name+'.parquet'),index=False,compression='zstd')
        print(name,n,a,len(s),round(time.perf_counter()-started,2),flush=True)
    dump(stats,OUT/'discovery_counts.json')
if __name__=='__main__':build()
