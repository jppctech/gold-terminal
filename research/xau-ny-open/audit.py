"""Verify source hashes, original M15/M5 bars, chronology, next zone and recorded exit sequence."""
import json
from functools import lru_cache
import numpy as np,pandas as pd
from strategy import MT,OUT,CACHE,ROOT,market,calendar,digest,departures,clock
from replay import RATES,START_QUOTES,UPPER,calculate,choose,daily,status,DAY,ledger
def barcheck(t,x,period):
    meta=json.loads((MT/'data.json').read_text())
    native=MT/f'M{period}.npy'
    assert digest(native)==meta['frames'][f'M{period}']['sha256']
    if period==1:return len(t)
    q=np.load(native,mmap_mode='r',allow_pickle=False)
    j=np.r_[0,np.flatnonzero(np.diff(t//period))+1]
    assert np.array_equal(t[j]//period*period,q['time']//60)
    for key,expected in zip(['open','high','low','close'],[x[j,0],np.maximum.reduceat(x[:,1],j),
                            np.minimum.reduceat(x[:,2],j),x[np.r_[j[1:]-1,len(t)-1],3]]):
        assert np.array_equal(np.rint(q[key]*100),expected)
    return len(j)
def archiveproof():
    meta=status()
    sessions=[k for k in sorted(meta) if k>=START_QUOTES and k<UPPER]
    for k in sessions:
        assert digest(MT/'quotes'/(k+'.npy'))==meta[k]['sha256']
        assert len(daily(k))==meta[k]['count']
    return dict(xau_sessions=len(sessions),ticks=sum(meta[k]['count'] for k in sessions),
                affected=sum(bool(meta[k]['bad']) for k in sessions),
                flagged_minutes=sum(len(meta[k]['bad']) for k in sessions))
def clockproof():
    cal=calendar()
    check=pd.read_csv(ROOT/'alignment.csv')
    inferred=check.helsinki-(check.date<'2011-05-09').astype(int)
    assert (check.observed==inferred).all()
    latest=cal[cal.date>check.date.max()].merge(pd.read_csv(ROOT/'broker_open.csv'),on='date',how='left')
    assert (latest.open_server==latest.stock_open).all()
    recent=cal[cal.date>=START_QUOTES]
    return dict(nyse_sessions=len(cal),gold_utc_days=len(check),gold_utc_median=float(check.alignment.median()),
                auxiliary_stock_days=len(latest),ny_days=int(len(recent)),shifts=recent.open_server.value_counts().to_dict(),
                half_days=int((recent.close_ny!='16:00').sum()))
def zonecheck(t,x,book,trades):
    # Independent reverse walk. A closer live level must have formed after the
    # previous touch of the selected price, otherwise it would have been spent.
    available=np.array([z.known for z in book])
    seen=set()
    for a in trades:
        if a.when in seen:continue
        seen.add(a.when)
        d=a.d
        i,k,j=np.searchsorted(t,[a.start,a.touch,a.when])
        assert t[i]==a.start and t[j-1]==a.when-1 and t[j-1]-t[i]==j-1-i
        assert x[i:i+15,1].max()==a.hi and x[i:i+15,2].min()==a.lo
        closes=x[i+19:j:5,3]
        first=int(np.flatnonzero((closes>a.hi)|(closes<a.lo))[0])
        assert a.start+20+5*first==a.broken and closes[first]==a.break_price
        assert d*(closes[first]-(a.hi if d>0 else a.lo))>0
        assert a.known<=a.touch and a.broken<=a.touch<a.when and a.target_known<=a.when
        assert d*(x[j-1,3]-x[j-1,0])>0 and d*(x[j-1,3]-a.near)>0
        r=t.searchsorted(a.known)
        front=x[r:k,2] if d==1 else -x[r:k,1]
        assert np.all(front>d*a.near)
        assert x[k,1]>=min(a.near,a.far) and x[k,2]<=max(a.near,a.far)
        extreme=x[k:j,2].min() if d==1 else -x[k:j,1].max()
        assert a.stop==d*(min(extreme,d*a.far)-1)
        at=t.searchsorted(a.target_known)
        assert (x[at:j,1]<a.aim).all() if d==1 else (x[at:j,2]>a.aim).all()
        pos=j;limit=d*a.aim
        while pos>0:
            end=pos;pos=max(0,pos-2048)
            crossed=np.flatnonzero((x[pos:end,1] if d==1 else -x[pos:end,2])>=limit)
            if len(crossed):
                pos+=int(crossed[-1])+1
                break
        last=available.searchsorted(a.when,side='right')
        first=available.searchsorted(t[pos-1]+1 if pos else t[0])
        candidates=[b for b in book[first:last] if b.side==-d and d*b.front<limit]
        if candidates:
            # A single reverse pass answers every first-touch query in this slice.
            starts=t.searchsorted([b.known for b in candidates])
            assert (starts<j).all()
            left=int(starts.min())
            pre=x[left:j,1] if d==1 else -x[left:j,2]
            extremes=np.maximum.accumulate(pre[::-1])[::-1]
            assert np.all(extremes[starts-left]>=np.array([d*b.front for b in candidates]))
    return len(seen)
def quotecheck(fills,cost):
    # Rebuild the liquidation side directly, without calling price_path or mark functions.
    net=[];reached=[];roundtrip=[];delay=[];late=[]
    for p in fills:
        day=daily(p.date)
        off=p.start//1440*DAY
        i=day['ms'].searchsorted(p.when*60000-off+cost.wait)
        raw=day[i:]
        shift=0 if p.d==1 else int(raw['ask'][0]-raw['bid'][0])+cost.widen
        px=int(raw['ask'][0])+cost.widen+cost.slip if p.d==1 else int(raw['bid'][0])-cost.slip
        assert px==p.entry and p.stop+shift==p.sl and p.aim+shift==p.tp
        b=raw['bid'] if p.d==1 else raw['ask']+cost.widen
        reached_stop=b<=p.sl if p.d==1 else b>=p.sl
        reached_target=b>=p.tp if p.d==1 else b<=p.tp
        bar_end=raw['ms']>=p.end*60000-off
        n=int(np.flatnonzero(reached_stop|reached_target|bar_end)[0])
        why='Stop' if reached_stop[n] else 'Target' if reached_target[n] else 'Time'
        price=(p.tp if why=='Target' else int(b[n]))-p.d*cost.slip
        profit=(price-px)*10*p.d-cost.fee
        assert (n+1,why,profit,price)==(p.samples,p.why,p.net,p.exit_px)
        assert off+int(raw['ms'][n])==p.exit_ms
        assert not p.overnight
        mark=(b[:n+1]-px)*p.d
        mark[-1]=min(mark[-1],p.reward)
        assert int((mark.min()-cost.slip)*10-cost.fee)==p.adverse
        assert int((mark.max()-cost.slip)*10-cost.fee)==p.favorable
        net.append(profit);reached.append(int(mark.max()))
        if mark.max()>=1000 and p.why=='Stop':roundtrip.append(p.date)
        if p.max_idle>=60000:delay.append([p.date,p.max_idle,p.net/100])
        if p.why=='Time' and p.net>0:late.append(p.date)
    return dict(verified=len(net),net=sum(net)/100,reached10=sum(v>=1000 for v in reached),
                reached15=sum(v>=1500 for v in reached),reached10_then_stop=roundtrip,
                profitable_time_exits=len(late),silence_60s=delay)
def main():
    t,x=market()
    receipt={'clock':clockproof(),'bars':{str(n):barcheck(t,x,n) for n in [1,5,15]},'archive':archiveproof()}
    print('Source checks complete',flush=True)
    events=pd.read_csv(CACHE/'events.csv')
    book=departures(t,x)
    joint=[]
    for kind in ['quotes','bars']:
        for key,cost in RATES.items():
            attempts,_=calculate(kind,cost,t,x,events)
            recent=kind=='quotes';window='recent' if recent else 'history'
            selected,_=choose(attempts,START_QUOTES if recent else '2004',UPPER)
            joint.extend(selected)
            log=OUT/f'{kind}_{key}_{window}.csv'
            assert ledger(selected).to_csv(index=False).splitlines()==log.read_text().splitlines()
            if recent:receipt[key]=quotecheck(selected,cost)
    print('Fill reconstruction complete',flush=True)
    receipt['unique_signals_verified']=zonecheck(t,x,book,joint)
    for key in ['base','stress']:
        assert receipt[key]['verified']>0
    (OUT/'checks.json').write_text(json.dumps(receipt,indent=2))
    print(receipt['clock'],receipt['bars'],receipt['archive'])
    print(receipt['unique_signals_verified'],receipt['base'])
if __name__=='__main__':main()
