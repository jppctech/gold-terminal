"""Independent scalar execution, structural and accounting checks.
This audit uses the locked signals as inputs and recomputes price, fill, exit and P/L.
"""
import numpy as np
import pandas as pd
import json,math,hashlib
from evaluate import verify,read_book,NAMES,COSTS,RECENT,SNAP,QUOTED,Market,OUT,CACHE,DAY,split,data_name,fmt,ymd,dump
from quotes import quotes,read_status
from history import frame

def need(test,*args):
    if not test:raise AssertionError(args)

def atr(x,bar):
    ii=np.arange(bar-13,bar+1)
    return (np.maximum(x.h[ii],x.c[ii-1])-np.minimum(x.l[ii],x.c[ii-1])).sum()/14

def directional(a,d,s):
    return (a.o[s],a.h[s],a.l[s],a.c[s]) if d>0 else (-a.o[s],-a.l[s],-a.h[s],-a.c[s])

def confirm_signal(m,k,v):
    a=m.M1
    j=v.j
    need(a.t[j]==v.when and v.when==v.signal+60 and v.known<=v.touch<=v.signal and v.formed<=v.known,k,v)
    need(a.t[j-1]==v.signal and a.c[j-1]==v.signal_bid,'same M1')
    need(v.spread<=50 and v.H1_atr>=400 and v.hour>=(8 if k=='A' else 14) and v.hour<19,'window')
    need(abs(atr(a,j-1)-v.m1atr)<1e-6,'M1 ATR')
    h1=np.searchsorted(m.H1.t,v.when-3600,side='right')-1
    need(abs(atr(m.H1,h1)-v.H1_atr)<1e-6,'H1 ATR')
    d=int(v.d)
    if k=='C' or (k=='A' and (v.source=='H1 Swing' or (v.source=='Europe' and d<0))):
        ix=np.searchsorted(m.H4.t,v.when-14400,side='right')-1
        need(d*(m.H4.c[ix]-m.H4.e20[ix])>0 and d*(m.H4.e20[ix]-m.H4.e20[ix-3])>0,'H4 direction')
    side=v.edge*d
    o,h,l,c=directional(a,d,j-1)
    need(c>o and c>side,'rejection')
    touch=int(a.t.searchsorted(v.touch));known=int(a.t.searchsorted(v.known))
    need(a.t[touch]==v.touch and (a.t[j]-a.t[touch])==60*(j-touch),'touch minute')
    _o,_h,low,_c=directional(a,d,slice(known,touch))
    need(not len(low) or low.min()>side,'not first touch')
    _,_,w,_=directional(a,d,slice(touch,j))
    need(w[0]<=side and w.min()==d*v.wick,'wick')
    if k=='A':
        need(1<=j-touch-1<12,'touch window')
        need(h>=c and c>directional(a,d,slice(j-4,j-1))[1].max(),'structure')
        for b in range(touch+1,j-1):
            bo,bh,bl,bc=directional(a,d,b)
            ref=directional(a,d,slice(b-3,b))[1].max()
            need(not (bc>bo and bc>ref and bc>side),'missed earlier shift')
        if v.source=='Europe':
            start=v.when//DAY*DAY+8*3600
            need(v.known==start+21600,'range')
            lo,hi=np.searchsorted(m.M5.t,[start,v.known])
            rng=directional(m.M5,d,slice(lo,hi))[2]
            need(66<=len(rng)<=72 and d*(v.edge+v.far)==2*int(rng.min()),'European level')
        else:
            need(v.known-v.formed==10800,'H1 unavailable')
            p=m.H1.t.searchsorted(v.formed)
            left,right=p-2,p+3
            oo,hh,ll,cc=directional(m.H1,d,slice(left,right))
            need(v.far*d==ll[2],'hourly far edge')
            if v.source=='H1 Swing':
                need(d==1 and ll[2]<min(*ll[:2],*ll[3:]) and cc[4]>hh[2],'swing')
            else:need(d==-1 and v.source=='H1 Base' and v.edge*d==max(oo[2],cc[2]),'base')
    if k=='B':
        n=int(a.t.searchsorted(v.formed));q=known-1
        need(a.t[n]-a.t[n-120]==7200,'lookback')
        ref=directional(a,d,slice(n-120,n))[2].min()
        o0,h0,l0,c0=directional(a,d,slice(n,q+1))
        need(v.level*d==ref and l0.min()==v.sweep_extreme*d and l0[0]<ref,'sweep')
        need(ref-l0.min()>=.5*atr(a,n-1),'depth')
        rec=a.t.searchsorted(v.reclaimed)
        need(n<=rec<n+4 and rec<q<=rec+8 and a.c[rec]*d>ref,'reclaim')
        need(a.c[q]*d>directional(a,d,slice(n-3,n+1))[1].max(),'shift B')
        need(o0[-1]+.3*atr(a,n-1)<=c0[-1]+1e-8 and q<touch<=q+12 and touch<j<=touch+3,'sequence')
        origin=np.flatnonzero(o0>c0)[-1]
        need(o0[origin]==d*v.edge and l0[origin]==d*v.far,'order zone origin')
        need((h-c)<=.35*(h-l),'reject close')
    if k=='C':
        need(v.formed%DAY==8*3600 and v.sample_end%DAY==14*3600 and v.known>v.sample_end,'source time')
        level=v.vah if d==1 else v.val
        need(v.edge==level+d*v.step and v.far==level-d*v.step,'profile edge')
        s0,s1=np.searchsorted(m.M5.t,[v.sample_end,v.known])
        move=d*(m.M5.c[s0:s1]-level)
        need(move[-1]>=.35*v.zvol and (not len(move[:-1]) or move[:-1].max()<max(.35*v.zvol,v.step+1)),'first departure')
        need(j-touch<=12 and h-c<=.33*(h-l) and c-o>=.15*v.m1atr,'profile reaction')

def bracket(v,k,cost,fill,spr):
    d=v.d
    stop=350 if k=='A' else 300
    if k=='B':
        stop=min(450,max(300,math.ceil(v.H1_atr/10)*5))
        need(stop*.25<=v.m1atr<=stop*.4,'ATR band')
    tp=max(1050,5*math.ceil(.7*stop-1e-8))
    risk=5*(stop+cost.slip)+cost.fee
    reward=5*(tp-cost.slip)-cost.fee
    need(v.sl==stop and v.tp==tp and v.risk==risk and v.planned==reward and reward>=3*risk,'distance or reward')
    need(v.fill==fill and v.SL==fill-d*stop and v.TP==fill+d*tp and v.quote_spread==spr,'levels')
    boundary=v.wick if k=='B' else v.edge
    need(d*(boundary-v.SL)-(spr if d<0 else 0)>=20,'clearance')

def bar_check(m,k,cost,v):
    a=m.M1
    d=v.d
    def spread(i):
        prev=int(a.sp[i-1])
        return (50 if prev<=0 or a.t[i]-a.t[i-1]!=60 else max(20,prev+5))+cost.widen
    spr=spread(v.j)
    fill=int(a.o[v.j])+d*cost.slip+(spr if d==1 else 0)
    bracket(v,k,cost,fill,spr)
    for i in range(v.j,len(a)):
        current=spread(i) if d<0 else 0
        opening=d*(int(a.o[i])+current-fill)
        high=d*(int(a.h[i] if d>0 else a.l[i])+current-fill)
        low=d*(int(a.l[i] if d>0 else a.h[i])+current-fill)
        end=a.t[i]
        if opening<=-v.sl:
            gross=opening;reason='Stop'
        elif opening>=v.tp:
            gross=v.tp;reason='Target'
        elif a.t[i]-v.when>=7200:
            gross=opening;reason='Time'
        elif low<=-v.sl:
            gross=-v.sl;reason='Stop';end+=59
        elif high>=v.tp:
            gross=v.tp;reason='Target';end+=59
        else:continue
        net=(gross-cost.slip)*5-cost.fee
        need(v.out==end and v.net==net and v.result==reason and v.exit_price==fill+d*(gross-cost.slip),'M1 price',v.when)
        return
    raise ValueError('Truncated candle')

def tick_check(k,cost,v):
    day=v.when//DAY*DAY
    q=quotes(day)
    ms=q['ms'];bid=q['bid'];ask=q['ask']
    j=int(ms.searchsorted(1000*(v.when-day)+cost.latency))
    spr=int(ask[j]-bid[j])+cost.widen
    fill=int(ask[j])+cost.widen+cost.slip if v.d>0 else int(bid[j])-cost.slip
    need(v.entry_ms==day*1000+int(ms[j]),'first executable')
    bracket(v,k,cost,fill,spr)
    adverse=10**8;favorable=-10**8
    for pos in range(j,len(q)):
        stamp=day*1000+int(ms[pos])
        relative=int(bid[pos])-fill if v.d==1 else fill-int(ask[pos])-cost.widen
        pl=(min(relative,v.tp)-cost.slip)*5-cost.fee
        adverse=min(adverse,pl);favorable=max(favorable,pl)
        if relative<=-v.sl:reason='Stop'
        elif relative>=v.tp:reason='Target'
        elif stamp>=(v.when+7200)*1000:reason='Time'
        else:continue
        need((v.result,v.exit_ms,v.net,v.ticks)==(reason,stamp,pl,pos-j+1),'tick mismatch',fmt(v.when))
        need(v.adverse==adverse and v.favorable==favorable,'open marks')
        return
    raise ValueError('Truncated quote')

def run():
    verify()
    m=Market()
    report={}
    for k in NAMES:
        s=pd.read_parquet(data_name(k))
        for v in s.itertuples():confirm_signal(m,k,v)
        state=dict(eligible_signals=len(s))
        for label,fill in COSTS.items():
            for src in ['bars','ticks']:
                t=read_book(k,src,label)
                need((t.when.diff().dropna()>0).all(),'chronology')
                need(not t.overnight.any(),'overnight needs separate risk accounting')
                for row in t.itertuples():
                    if src=='bars':bar_check(m,k,fill,row)
                    else:tick_check(k,fill,row)
                state[src+'_'+label]=len(t)
        report[k]=state
        print(k,state,flush=True)
    dump(report,OUT/'scalar_verification.json')
if __name__=='__main__':run()
