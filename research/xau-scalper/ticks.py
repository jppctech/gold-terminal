"""Paired quote replay, conditioned on each scheduled entry. Never substitute synthetic ticks."""
import json
from engine import *
def replay(record,bar,raw,sl=450,tp=1575):
    ms,b,a,mask=[raw[k] for k in ('ms','bid','ask','isbid')]
    if not len(ms) or ms[0]>=60000 or np.any(np.diff(ms)<0):return {'status':'Missing entry'}
    if not mask.any():return {'status':'Missing bids'}
    d=int(record.side)
    fill=int(a[0] if d==1 else b[0])+d*5
    move=((b if d==1 else a)-fill)*d
    terminal=(move<=-sl)|(move>=tp)|(ms>=7200000)
    if not terminal.any():return {'status':'Missing exit'}
    q=int(terminal.argmax())
    if np.any((a[:q+1]<b[:q+1])|(b[:q+1]<=0)):return {'status':'Bad quote'}
    last=ms[q]//60000
    # Check the entire exit minute as well. No outcome-dependent patching.
    bid=b[mask]
    tm=ms[mask]//60000
    minutes,first,n=np.unique(tm,return_index=True,return_counts=True)
    used=minutes<=last
    start=int(record.entry)
    expected=bar[(bar['time']>=start)&(bar['time']<=start+60*int(last))]
    prices=[bid[first],np.maximum.reduceat(bid,first),np.minimum.reduceat(bid,first),bid[first+n-1]]
    if not np.array_equal(minutes[used].astype('int64')*60+start,expected['time']):return {'status':'Minute gap'}
    if any(not np.array_equal(p[used],cents(expected[k])) for p,k in zip(prices,['open','high','low','close'])):return {'status':'OHLC mismatch'}
    if not np.array_equal(n[used],expected['tick_volume']):return {'status':'Tick count mismatch'}
    result='TP' if move[q]>=tp else 'SL' if move[q]<=-sl else 'Time'
    gross=min(int(move[q]),tp)-5
    net=(gross*5-35)/100
    return dict(status='Matched',quotes=q+1,spread=float((a[0]-b[0])/100),tick_fill=fill/100,tick_exit=(fill+d*gross)/100,
        seconds=float(ms[q]/1000),exit_type=result,tick_net=net,delta=round(net-float(record.net),2),
        adverse=(int(move[:q+1].min())*5-60)/100,overrun=max(0,-int(move[q])-sl)/100,
        max_spread=float((a[:q+1]-b[:q+1]).max()/100))
def summary(t):
    good=t[t.status=='Matched']
    if not len(good):return dict(total=len(t),n=0)
    net=good.tick_net
    return dict(total=len(t),n=len(good),ticks=int(good.quotes.sum()),first=good.entry.min(),last=good.entry.max(),
        by_status=t.status.value_counts().to_dict(),net=round(float(net.sum()),2),paired=round(float(good.net.sum()),2),
        win=round(float((net>0).mean()*100),2),full=round(float((good.exit_type=='TP').mean()*100),2),
        pf=round(float(net[net>0].sum()/-net[net<0].sum()),3),worst=round(float(net.min()),2),
        changed=int((good.exit_type!=good.why).sum()),median_spread=float(good.spread.median()),
        max_overrun=float(good.overrun.max()),overcap=int((good.spread>.5).sum()))
def run():
    c=pd.read_csv(OUT/'holdout_base.csv')
    bar=load('M1')
    tm=bar['time'].copy()
    recs=[]
    for r in c.itertuples():
        start=int(pd.Timestamp(r.entry).value//10**9)
        path=CACHE/'ticks'/f'{start}.npz'
        result={'status':'Unavailable'}
        if path.exists():
            i=tm.searchsorted(start)
            with np.load(path) as raw:result=replay(SimpleNamespace(entry=start,side=1 if r.side=='Long' else -1,net=r.net),bar[i:i+121],raw)
        recs.append(dict(entry=r.entry,side=r.side,net=r.net,why=r.why,**result))
    frame=pd.DataFrame(recs)
    frame.to_csv(OUT/'ticks.csv',index=False)
    audit=summary(frame)
    (OUT/'ticks.json').write_text(json.dumps(audit,indent=2))
    print(audit)
if __name__=='__main__':run()
