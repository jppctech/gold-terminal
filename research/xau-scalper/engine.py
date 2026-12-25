"""Deterministic single-position XAU simulator. Internal price and P/L units are cents."""
import numpy as np
import pandas as pd
from signals import *
from dataclasses import dataclass

@dataclass(frozen=True)
class Costs:
    slip:int=5           # cents in price, per side
    fee:int=35           # cents in USD, round turn per .05 lot
    extra:int=0          # additional spread cents in price
BASELINE=Costs()
STRESS=Costs(12,50,12)
BRACKETS=[(300,1050),(360,1260),(450,1575)]
FIELDS=['entry','exit','side','fill','stop','target','out','why','net','adverse','favorable','spread','ambiguous','gap','overnight']
def cents(x):return np.rint(x*100).astype('int32')
class Market:
    def __init__(self):
        raw=load('M1')
        self.tm=raw['time'].copy()
        self.o,self.h,self.l=[cents(raw[k]) for k in ['open','high','low']]
        # Use the last completed bar. Current M1 spread is unknown at its open.
        p=np.roll(raw['spread'],1)
        self.s=np.where((p<=0)|(self.tm-np.roll(self.tm,1)>60),50,np.maximum(20,p+5)).astype('i4')
        self.s[0]=50

def paths(m,idx,side,sl,tp,cost):
    """Evaluate each possible trade independently, then enforce portfolio constraints in book()."""
    if not len(idx):return pd.DataFrame(columns=FIELDS)
    chunks=[]
    for k in range(0,len(idx),4096):
        j=idx[k:k+4096]; d=side[k:k+4096].astype('int32')
        n=len(j); seq=np.arange(n); s=m.s[j]+cost.extra
        e=m.o[j]+(d>0)*s+d*cost.slip
        steps=np.arange(121)[None,:]
        ix=np.minimum(j[:,None]+steps,len(m.tm)-1)
        times=m.tm[ix]
        # Long exits use bid. Short exits use ask. An opening gap takes priority.
        spread=(d<0)[:,None]*(m.s[ix]+cost.extra)
        op=(m.o[ix]+spread-e[:,None])*d[:,None]
        hi=(m.h[ix]+spread-e[:,None])*d[:,None]
        lo=(m.l[ix]+spread-e[:,None])*d[:,None]
        worst=np.minimum(hi,lo)
        best=np.maximum(hi,lo)
        expiry=(times>=m.tm[j,None]+7200)|(ix==len(m.tm)-1)
        hit=(worst<=-sl)|(best>=tp)|expiry
        p=np.argmax(hit,axis=1)
        opened=op[seq,p]; low=worst[seq,p]; high=best[seq,p]
        expired=expiry[seq,p]
        stop=(opened<=-sl)|((opened<tp)&(~expired)&(low<=-sl))
        target=~stop & ((opened>=tp)|(~expired & (high>=tp)))
        amb=(~expired)&(opened<tp)&(opened>-sl)&(low<=-sl)&(high>=tp)
        gross=np.where(stop,np.minimum(opened,-sl),np.where(target,tp,opened))-cost.slip
        net=gross*5-cost.fee
        # Conservative floating bounds within a bar. Do not use post-exit extremes.
        pre=(steps<p[:,None])
        adverse=np.min(np.where(pre,worst,0),axis=1)
        favorable=np.max(np.where(pre,best,0),axis=1)
        adverse=np.minimum(adverse,np.where(target & (opened<tp),low,np.minimum(opened,gross)))
        favorable=np.maximum(favorable,np.where(stop & (opened>-sl),np.minimum(high,tp),np.minimum(tp,np.maximum(gross,opened))))
        adverse=np.minimum(net,(adverse-cost.slip)*5-cost.fee)
        favorable=np.maximum(net,(favorable-cost.slip)*5-cost.fee)
        xt=times[seq,p]
        holes=(xt-m.tm[j]>p*60)
        chunk=[m.tm[j],xt,d,e,e-d*sl,e+d*tp,e+d*gross,
               np.where(stop,'SL',np.where(target,'TP','Time')),net,adverse,favorable,s,amb,holes,xt//86400!=m.tm[j]//86400]
        chunks.append(pd.DataFrame(dict(zip(FIELDS,chunk))))
    return pd.concat(chunks,ignore_index=True)

def book(trades,capital=10000,start=START,end=END):
    trades=trades[(trades.entry>=start)&(trades.entry<end)].reset_index(drop=True)
    if trades.empty:return trades
    cap=int(capital*100)
    balance=cap;day=-1;blocked=0;kept=[]
    for i,t,x,net,sl,fill in zip(trades.index,*[trades[k].to_numpy() for k in ['entry','exit','net','stop','fill']]):
        if t<blocked:continue
        if t//86400!=day:
            day=t//86400;opening=balance;count=0
        # Additional $2.50 reserve per position above nominal price risk for costs/gaps.
        planned=abs(sl-fill)*5+250
        if count>=2 or min(cap,opening)*.04<=opening-balance+planned:continue
        kept.append(i);count+=1
        balance+=net; blocked=x+1800
    return trades.iloc[kept].reset_index(drop=True)

def metrics(t,capital=10000):
    if not len(t):
        return dict(n=0,win=0.,hit=0.,profit=0.,avg=0.,pf=0.,dd=0.,daily=0.,z=-99.,winsize=0.,loss=0.,dd_pct=0.,breaches=0,signal_days=0)
    pnl=t.net.to_numpy().astype(float)/100
    adv=t.adverse.to_numpy()/100;fav=t.favorable.to_numpy()/100
    before=np.cumsum(pnl)-pnl
    current_day=t.entry.to_numpy()//86400
    days,first,cnt=np.unique(current_day,return_index=True,return_counts=True)
    opening=np.repeat(before[first],cnt)
    daily=np.maximum(0,opening-before-adv)
    daypct=100*daily/np.maximum(1,np.minimum(capital,capital+opening))
    # Allow favorable excursion before adverse in the same trade for an upper drawdown bound.
    peaks=np.maximum.accumulate(before+np.maximum(0,fav))
    draw=peaks-before-adv
    win=pnl[pnl>0];loss=-pnl[pnl<0]
    perday=np.add.reduceat(pnl,first)
    return dict(n=len(pnl),win=round(100*len(win)/len(pnl),2),hit=round(100*np.mean(t.why=='TP'),2),
        profit=round(float(pnl.sum()),2),avg=round(float(pnl.mean()),3),pf=round(float(win.sum()/max(.01,loss.sum())),3),
        dd=round(float(draw.max()),2),daily=round(float(daily.max()),2),dd_pct=round(float(np.max(draw/(capital+peaks))*100),3),
        z=round(float(perday.sum()/max(1,np.linalg.norm(perday))),4),winsize=round(float(win.mean()),2) if len(win) else 0.,
        loss=round(float(loss.mean()),2) if len(loss) else 0.,breaches=int(len(np.unique(current_day[daypct>=4]))),
        signal_days=len(days),daily_pct=round(float(max(daypct)),3),overnights=int(t.overnight.sum()),ambiguous=int(t.ambiguous.sum()),gaps=int(t.gap.sum()),
        closed_dd=round(float(max(np.maximum.accumulate(np.r_[0,pnl.cumsum()])-np.r_[0,pnl.cumsum()])),2),
        best=float(pnl.max()),worst=float(pnl.min()),timed=int((t.why=='Time').sum()))

def logbook(t,path):
    frame=t.copy()
    for k in ('entry','exit'):frame[k]=pd.to_datetime(t[k],unit='s')
    frame['side']=np.where(t.side==1,'Long','Short')
    frame['lots']=.05
    frame['minutes']=(t.exit-t.entry)/60
    for k in ('fill','out','stop','target','net','adverse','favorable','spread'):frame[k]=t[k]/100
    frame['balance_10k']=10000+frame['net'].cumsum()
    frame.to_csv(path,index=False,float_format='%.2f')
    return frame
