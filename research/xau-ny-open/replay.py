"""Trade simulation for strategy.py. All internal prices and USD P/L in cents."""
from dataclasses import dataclass
from functools import lru_cache
from strategy import ROOT,OUT,MT,CACHE,digest,date_label,epoch,hm,clock,market,calendar
import pandas as pd
import numpy as np
import json
from types import SimpleNamespace

@dataclass(frozen=True)
class Costs:
    slip:int=5
    fee:int=70
    widen:int=0
    wait:int=250
BASE=Costs()
STRESS=Costs(12,100,12,750)
RATES={'base':BASE,'stress':STRESS}
START_QUOTES='2025-06-01'
UPPER='2026-12-17'
DAY=86400000
def plan(e,bid,ask,cost):
    """Bracket in bid chart coordinates, converted once into order prices."""
    if not e.aim:return None,'No opposing zone'
    if not 0<=ask-bid<=50:return None,'Spread'
    d=e.d;spread=ask-bid+cost.widen
    entry=bid+(spread if d==1 else 0)+d*cost.slip
    shift=0 if d==1 else spread
    sl=e.stop+shift
    tp=e.aim+shift
    reward=d*(tp-entry)
    distance=d*(entry-sl)
    risk=(distance+cost.slip)*10+cost.fee
    profit=(reward-cost.slip)*10-cost.fee
    if d*(bid-e.stop)<=0 or d*(e.aim-bid)<=0 or profit<=0 or distance<=0:
        return None,'Price past level or costs'
    p=SimpleNamespace(entry=entry,sl=sl,tp=tp,spread=spread,risk=risk,profit=profit,distance=distance,
        reward=reward,ratio=profit/risk,below=reward<1000,poor=profit<3*risk)
    return p,'OK'

def price_path(e,p,cost,worst,best,first,clock_ms,limit,full):
    """Signed executable changes. Opening quotes precede intrabar extremes."""
    maxgain=p.reward;maxloss=p.distance
    closing=clock_ms>=limit
    hit=(worst<=-maxloss)|(best>=maxgain)|closing
    if not hit.any():raise ValueError('Unclosed trade '+e.date)
    i=int(hit.argmax())
    initial=int(first[i])
    inside=-maxloss<initial<maxgain and not closing[i]
    stopped=initial<=-maxloss or (inside and worst[i]<=-maxloss)
    target=not stopped and (initial>=maxgain or (inside and best[i]>=maxgain))
    ambiguous=bool(inside and worst[i]<=-maxloss and best[i]>=maxgain)
    gross=min(initial,-maxloss) if stopped else maxgain if target else initial
    exitmove=gross-cost.slip
    net=exitmove*10-cost.fee
    # The final recorded quote is the actual liquidation value. No later extreme can affect results.
    lo=worst[:i+1].copy();hi=best[:i+1].copy()
    lo[-1]=min(int(worst[i]),gross) if inside and target else gross
    hi[-1]=min(maxgain-1,max(int(best[i]),initial)) if inside and stopped else max(initial,gross) if not target else gross
    if not full:
        hi[-1]=gross
    low=(lo-cost.slip)*10-cost.fee;high=(hi-cost.slip)*10-cost.fee
    low[-1]=min(net,int(low[-1]));high[-1]=max(net,int(high[-1]))
    if not full:assert np.array_equal(low,high)
    return dict(net=net,why='Stop' if stopped else 'Target' if target else 'Time',exit_px=p.entry+e.d*exitmove,
        entry_ms=int(clock_ms[0]),exit_ms=int(clock_ms[i]),adverse=int(low.min()),favorable=int(high.max()),
        ambiguous=ambiguous,overrun=max(0,-net-p.risk),samples=i+1),low,high

@lru_cache(maxsize=3)
def daily(day):
    folder=(ROOT/'quotes') if (ROOT/'quotes').is_dir() else MT/'quotes'
    a=np.load(folder/(day+'.npy'),allow_pickle=False,mmap_mode='r')
    return a
def status():
    loc=ROOT/'quote_status.json'
    if not loc.exists():loc=MT/'quote_status.json'
    return json.loads(loc.read_text())
def quote_slice(e,cost):
    # Use the first quote after latency, preserving original order within a millisecond.
    day=e.when//1440*1440
    q=daily(e.date)
    start=(e.when-day)*60000;stop=(e.end-day)*60000
    i,j=np.searchsorted(q['ms'],[start+cost.wait,stop])
    if i>=len(q) or q['ms'][i]-start>10000:return None
    seq=q[i:j+1]
    if j>=len(q):
        for add in range(1,9):
            try:nxt=daily(date_label(day+1440*add)[:10])
            except FileNotFoundError:continue
            if not len(nxt):continue
            extra=nxt[:1].copy();extra['ms']+=DAY*add
            seq=np.concatenate([seq,extra])
            break
    return seq
def simulate(e,mode,cost,t,x,spreads,bad):
    if not e.aim:return None,'No opposing zone'
    is_bar=mode=='bars'
    if is_bar:
        i,j=np.searchsorted(t,[e.when,e.end])
        if i>=len(t) or t[i]!=e.when:return None,'No opening quote'
        bid=int(x[i,0]);ask=bid+int(spreads[i])
    else:
        seq=quote_slice(e,cost)
        if seq is None:return None,'Stale quote'
        bid=int(seq['bid'][0]);ask=int(seq['ask'][0])
    p,reason=plan(e,bid,ask,cost)
    if p is None:return None,reason
    if is_bar:
        sl=slice(i,j+1)
        ms=t[sl]*60000
        add=0 if e.d==1 else spreads[sl]+cost.widen
        first=e.d*(x[sl,0]+add-p.entry)
        low=e.d*(x[sl,2 if e.d==1 else 1]+add-p.entry)
        high=e.d*(x[sl,1 if e.d==1 else 2]+add-p.entry)
    else:
        ms=seq['ms'].astype('i8')+(e.when//1440)*DAY
        low=high=first=seq['bid']-p.entry if e.d==1 else p.entry-seq['ask']-cost.widen
    rec,lo,hi=price_path(e,p,cost,low,high,first,ms,e.end*60000,is_bar)
    end=int(rec['exit_ms']);n=rec['samples']
    marks=ms[:n]
    gap=bool((np.diff(marks//60000)>1).any())
    silence=int(np.diff(marks).max(initial=0))
    if not is_bar:
        assert (seq['bid'][:n]>0).all() and (seq['ask'][:n]>=seq['bid'][:n]).all()
        missing=int(np.searchsorted(bad,end//60000,side='right')-np.searchsorted(bad,e.when))
        # Include the opening range and signal minutes in the audit, separately from the trade path.
        source=int(np.searchsorted(bad,e.when)-np.searchsorted(bad,e.start))
    else:missing=source=0
    full=dict(**e._asdict(),**vars(p),**rec,bid=bid,delay=int(ms[0]-e.when*60000),max_idle=silence,
              gap=gap,mismatches=missing,signal_mismatches=source,overnight=end//DAY!=e.when//1440,
              off_session=end>=(e.end+1)*60000)
    return SimpleNamespace(**full), (lo,hi)

def spreads_of(t,x):
    prev=np.roll(x[:,4],1)
    return np.where((prev>0)&(t-np.roll(t,1)==1),np.maximum(20,prev+5),50).astype('i4')

def calculate(mode,cost,t,x,events):
    spreads=spreads_of(t,x) if mode=='bars' else None
    bad=np.array([],dtype='i8')
    if mode=='quotes':
        events=events[events.date>=START_QUOTES]
        bad=np.sort([v//60 for a in status().values() for v in a['bad']])
    attempts=[];paths={}
    for e in events.itertuples(index=False):
        z,detail=simulate(e,mode,cost,t,x,spreads,bad)
        if z is not None:paths[e.when]=detail
        attempts.append((e,z,detail if z is None else 'OK'))
    return attempts,paths

def choose(attempts,left,right,capital=10000,filtered=True):
    gate=[];fills=[]
    taken=None;initial=int(capital*100);balance=initial
    for e,p,explain in attempts:
        if not left<=e.date<right:continue
        if taken==e.date:continue
        if p is None:why=explain
        elif filtered and p.below:why='Target under $10'
        elif filtered and p.poor:why='Below 3R after costs'
        elif p.risk+500>=min(initial,balance)*4//100:why='Daily budget'
        else:
            why='Trade';taken=e.date;fills.append(p);balance+=p.net
        gate.append(dict(date=e.date,time=clock(e.when-e.start+570),side='BUY' if e.d==1 else 'SELL',decision=why,
            target_distance=round(p.reward/100,2) if p else None,ratio=round(p.ratio,4) if p else None))
    return fills,gate

def measures(fills,paths,capital=10000):
    cap=int(round(capital*100))
    balance=peak=cap
    worst=dd=breaches=streak=run=0
    for p in fills:
        lo,hi=paths[p.when]
        highs=np.maximum.accumulate(np.maximum(peak,balance+hi))
        dd=max(dd,float(((highs-(balance+lo))/np.maximum(1,highs)).max()))
        peak=int(highs[-1])
        daily=max(0,-int(lo.min()))/max(1,min(cap,balance))
        worst=max(worst,daily)
        breaches+=int(daily>=.04)
        balance+=p.net
        run=run+1 if p.net<0 else 0
        streak=max(streak,run)
    pl=np.array([p.net for p in fills],dtype='i8')
    gain=int(pl[pl>0].sum());loss=-int(pl[pl<0].sum())
    n=len(pl);target=sum(p.why=='Target' for p in fills)
    assert len(set(p.date for p in fills))==n and balance-cap==int(pl.sum())
    a=dict(n=n,wins=int((pl>0).sum()),targets=target,stops=sum(p.why=='Stop' for p in fills),
           timeouts=sum(p.why=='Time' for p in fills),net=(gain-loss)/100,positive=gain/100,negative=-loss/100,
           win=round((pl>0).mean()*100,3) if n else None,hit=round(100*target/n,3) if n else None,
           pf=round(gain/loss,5) if loss else None,mean=round((gain-loss)/100/n,3) if n else None,
           worst=int(pl.min())/100 if n else None,best=int(pl.max())/100 if n else None,
           dd=round(100*dd,5),daily=round(100*worst,5),breaches=breaches,streak=streak,
           risk_min_R=round(min(p.ratio for p in fills),4) if n else None,
           stop_p50=round(float(np.median([p.distance for p in fills]))/100,3) if n else None,
           tp_p50=round(float(np.median([p.reward for p in fills]))/100,3) if n else None,
           gaps=sum(p.gap for p in fills),issues=sum(bool(p.mismatches or p.signal_mismatches) for p in fills),
           ambiguous=sum(p.ambiguous for p in fills),overnight=sum(p.overnight for p in fills),
           off_session=sum(p.off_session for p in fills),overruns=sum(p.overrun>0 for p in fills))
    return a
def stamp(e,ms):
    t=ms-(e.start-570)*60000
    return clock(t//60000)+f':{t//1000%60:02d}.{t%1000:03d}'
def ledger(fills):
    rows=[]
    for p in fills:
        def ny(t):return clock(t-p.start+570)
        def local(t):
            import zoneinfo,datetime as dt
            loc='Europe/Berlin' if t<epoch('2011-05-09') else 'Europe/Helsinki'
            tm=dt.datetime.fromisoformat(date_label(t)).replace(tzinfo=zoneinfo.ZoneInfo(loc))
            return tm.astimezone(zoneinfo.ZoneInfo('America/New_York')).strftime('%Y-%m-%d %H:%M')
        r=dict(date=p.date,side='BUY' if p.d==1 else 'SELL',lots=.10,open_mt=clock(p.start),
            or_high=p.hi/100,or_low=p.lo/100,break_ny=ny(p.broken),break_close=p.break_price/100,
            origin_ny=local(p.origin),zone_known_ny=local(p.known),zone_front=p.near/100,zone_far=p.far/100,
            touch_ny=ny(p.touch),confirm_close=p.confirm/100,entry_ny=stamp(p,p.entry_ms),
            entry=p.entry/100,spread=p.spread/100,stop=p.sl/100,target=p.tp/100,
            stop_bid=p.stop/100,target_bid=p.aim/100,target_far=p.target_far/100,
            opponent_origin_ny=local(p.target_origin),opponent_known_ny=local(p.target_known),
            stop_distance=p.distance/100,objective=p.reward/100,plan_risk_usd=p.risk/100,plan_profit_usd=p.profit/100,
            planned_R=round(p.ratio,5),exit_ny=stamp(p,p.exit_ms),exit=p.exit_px/100,
            result=p.why,net_usd=p.net/100,net_R=round(p.net/p.risk,5),worst_mark_usd=p.adverse/100,
            best_mark_usd=p.favorable/100,overrun_usd=p.overrun/100,delay_ms=p.delay,observations=p.samples,
            max_silence_ms=p.max_idle,gap=p.gap,ambiguous=p.ambiguous,mismatches=p.mismatches,
            setup_mismatches=p.signal_mismatches,overnight=p.overnight,off_session=p.off_session)
        rows.append(r)
    return pd.DataFrame(rows)
