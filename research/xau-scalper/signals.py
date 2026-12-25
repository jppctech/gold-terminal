"""Closed-bar features only. Times in cache are the original MT5 bar-open seconds."""
import numpy as np, pandas as pd
from pathlib import Path
from types import SimpleNamespace
BASE=Path(__file__).resolve().parent
CACHE=BASE/'cache'
OUT=BASE/'outputs'
OUT.mkdir(exist_ok=True)
def epoch(y): return int(np.datetime64(str(y)+'-01-01','s').astype(int))
START,VALID,TEST,END=epoch(2004),epoch(2021),epoch(2025),int(np.datetime64('2026-12-16','s').astype(int))
def load(k):return np.load(CACHE/(k+'.npy'),mmap_mode='r')
def ema(x,n): return pd.Series(x).ewm(span=n,adjust=False).mean().to_numpy()
def rolling(x,n,method,lag=0):return getattr(pd.Series(x).rolling(n),method)().shift(lag).to_numpy()
def cols(a): return [a[k].copy() for k in ('time','open','high','low','close')]
def atr(a,n):
    prev=np.roll(a['close'],1)
    prev[0]=a['open'][0]
    return rolling(np.maximum(a['high'],prev)-np.minimum(a['low'],prev),n,'mean')
def prior(tf,period,t):
    f=load(tf)
    tm,o,h,l,c=cols(f)
    i=np.searchsorted(tm,t-period,side='right')-1
    def get(x):
        return np.where(i>=0,x[np.maximum(i,0)],np.nan)
    e=ema(c,20)
    return SimpleNamespace(c=get(c),o=get(o),hi=get(h),lo=get(l),slow=get(ema(c,50)),
        fast=get(e),slope=get(e-np.roll(e,3)),atr=get(atr(f,20)),p=get(tm),
        top=get(rolling(h,6,'max',1)),bottom=get(rolling(l,6,'min',1)))
def range_by_day(t,h,l,lo,hi):
    d=t//86400
    valid=(t%86400>=lo*3600)&(t%86400<hi*3600)
    # The mapped values are suppressed until after the range has ended.
    tab=pd.DataFrame(dict(day=d[valid],h=h[valid],l=l[valid])).groupby('day').agg({'h':'max','l':'min'})
    tab=tab.reindex(d)
    return [np.where(t%86400>=hi*3600,tab[k].to_numpy(),np.nan) for k in ('h','l')]

def candidates(until):
    raw=load('M5')
    raw=raw[:np.searchsorted(raw['time'],until)]
    t,o,h,l,c=cols(raw)
    at=t+300
    H=prior('H1',3600,at)
    Q=prior('M15',900,at)
    B=prior('H4',14400,at)
    D=prior('D1',86400,at)
    e=ema(c,20)
    a=atr(raw,14)
    span=h-l
    prev=np.roll(c,1)
    hi=rolling(h,12,'max',1)
    lo=rolling(l,12,'min',1)
    hi6=rolling(h,6,'max',1)
    lo6=rolling(l,6,'min',1)
    asia=range_by_day(t,h,l,2,8)
    eu=range_by_day(t,h,l,8,14)
    prior_vol=rolling(raw['tick_volume'],20,'mean',1)
    squeeze=rolling(span,6,'mean',1)<.8*rolling(span,36,'mean',1)
    hour=at%86400/3600
    # Time, continuity and minimum recent range screens apply before every entry.
    ready=(hour>=2)&(hour<19)&(t-np.roll(t,12)==3600)&(H.atr>=4)&(span>0)&(t>START+300*86400)
    ready &= (at-H.p<=7200)&(at-Q.p<=1800)&(at-B.p<=28800)&(at<until)
    setups={}
    def emit(name,mask,sd):
        ix=np.flatnonzero(ready&mask)
        setups.setdefault(name,[]).append((ix,sd))
    for sd in [1,-1]:
        long=sd==1
        good=lambda x,y:sd*(x-y)>0
        htrend=good(H.fast,H.slow)&good(H.c,H.fast)&(H.slope*sd>0)
        big=good(B.c,B.fast)&(B.slope*sd>0)
        daily=good(D.c,D.fast)
        aligned=htrend&big
        body=good(c,o)
        wick=(h-c if long else c-l)
        strong=body&(wick<=.25*span)
        swing=hi if long else lo
        opp=lo if long else hi
        extreme=l if long else h
        brk=good(c,swing)
        reject=lambda x:good(x,extreme)&good(c,x)&body&(wick<.35*span)
        emit('Trend pullback',aligned&reject(e)&good(c,prev),sd)
        emit('Momentum breakout',aligned&strong&brk&(raw['tick_volume']>=prior_vol),sd)
        emit('Compression break',htrend&squeeze&brk&body,sd)
        emit('Sweep with trend',big&reject(opp)&good(c,prev),sd)
        emit('Countertrend exhaustion',reject(opp)&(sd*(extreme-e)<-2*a)&(span>1.25*a),sd)
        emit('Prior day rejection',reject(D.lo if long else D.hi)&good(c,prev),sd)
        emit('Asian range reclaim',(hour<16)&reject(asia[1 if long else 0])&good(c,prev),sd)
        edge=asia[0 if long else 1]
        emit('Asian range expansion',(hour<16)&htrend&good(c,edge)&~good(prev,edge)&strong,sd)
        emit('London sweep',reject(eu[1 if long else 0])&good(c,prev),sd)
        level=eu[0 if long else 1]
        emit('London breakout',htrend&good(c,level)&~good(prev,level)&strong,sd)
        emit('Quarter-hour drive',big&good(Q.c,Q.top if long else Q.bottom)&good(Q.c,Q.o)&
             good(c,hi6 if long else lo6)&body,sd)
        emit('Hourly impulse retest',big&good(H.c,H.o)&(abs(H.c-H.o)>.8*H.atr)&
             reject(H.c-.382*(H.c-H.o)),sd)
        emit('Daily trend dip',daily&big&reject(opp)&(sd*(extreme-e)<-1.25*a),sd)
        emit('Fast continuation',daily&aligned&strong&good(c,hi6 if long else lo6)&
             (span>a)&(span<2*a),sd)
        emit('High volume reversal',reject(opp)&(raw['tick_volume']>1.8*prior_vol)&(span>a),sd)
        if long:
            emit('Gold uptrend reset',daily&big&reject(e)&good(c,prev)&(Q.c>Q.fast),sd)
            emit('Gold dip recovery',daily&reject(opp)&(sd*(extreme-e)<-a),sd)
    minute=load('M1')
    mt=minute['time']
    for name,pieces in setups.items():
        i=np.concatenate([u[0] for u in pieces])
        side=np.concatenate([np.full(len(j),s,dtype='i1') for j,s in pieces])
        order=np.argsort(i,kind='stable')
        i,side=i[order],side[order]
        row=np.searchsorted(mt,at[i])
        ok=(row<len(mt))&(mt[np.minimum(row,len(mt)-1)]==at[i])
        i,side,row=i[ok],side[ok],row[ok]
        # Do not trade an M5 signal if its closing bid disagrees with M1.
        agrees=(mt[row-1]==at[i]-60)&(minute['close'][row-1]==c[i])
        i,side,row=i[agrees],side[agrees],row[agrees]
        yield name,'direct',row,side
        # First closed M1 break of signal high/low within five minutes. Use next open.
        break_level=np.where(side>0,h[i],l[i])
        first=np.zeros(len(i),dtype=int)
        for lag in range(1,6):
            j=np.minimum(row+lag,len(mt)-1)
            ok=(first==0)&(mt[j]==at[i]+lag*60)&(mt[j]<until)&(mt[j]%86400<19*3600)&((minute['close'][j-1]-break_level)*side>0)
            first[ok]=j[ok]
        keep=first>0
        order=np.argsort(first[keep],kind='stable')
        yield name,'M1 break',first[keep][order],side[keep][order]
if __name__=='__main__':
    for k,mode,r,s in candidates(TEST):
        print(k,mode,len(r),flush=True)
