"""XAUUSD bid/ask execution and daily risk model. Price and P/L internally in cents."""
from market import *
from dataclasses import dataclass
@dataclass(frozen=True)
class Costs:
    slip:int=5
    fee:int=35
    widen:int=0
    latency:int=250
NORMAL=Costs()
ADVERSE=Costs(12,50,12,750)
@dataclass(frozen=True)
class Bracket:
    mode:str='Fixed'
    stop:int=300
    target:int=1050
    ratio:int=350
    max_hold:int=120
    max_stop:int=450
    min_stop:int=200
    buffer:int=20
    multiplier:float=.15
    room:str='Any'

def clears(edge,wick,far,stop,d,spread,room,buffer):
    """Distance in bid space, accounting for the fact that a short buys back at ask."""
    if room=='Any':return True
    if room=='Distal':boundary=np.minimum(d*far,d*wick)
    elif room=='Wick':boundary=d*wick
    elif room=='Edge':boundary=d*edge
    else:raise ValueError(room)
    return (boundary-d*stop-(d<0)*spread)>=buffer

def plan(s,entry,spread,settings=Bracket(),costs=NORMAL):
    """Return executable levels using observations up to the first tradable quote."""
    d=s.d.to_numpy(dtype='i4')
    if settings.mode=='Fixed':
        distance=np.full(len(s),settings.stop,dtype='i4')
    elif settings.mode=='Adaptive':
        distance=np.clip(qceil(s.H1_atr.to_numpy()/2,5),settings.stop,settings.max_stop)
    elif settings.mode=='Structure':
        outside=np.minimum(d*s.wick.to_numpy(),d*s.far.to_numpy())
        cushion=np.maximum(settings.buffer,np.ceil(settings.multiplier*s.m1atr.to_numpy()).astype('i4'))
        # Short stops are ask-side above a bid high, long stops are bid-side.
        distance=qceil(d*entry-outside+cushion+(d<0)*spread,5)
        distance=np.maximum(settings.min_stop,distance)
    else:raise ValueError(settings.mode)
    reward=np.maximum(settings.target,qceil(distance*settings.ratio/100,5))
    risk=(distance+costs.slip)*5+costs.fee
    profit=(reward-costs.slip)*5-costs.fee
    accept=(distance<=settings.max_stop)&(profit>=3*risk)&(reward>=1000)
    accept &= clears(s.edge.to_numpy(),s.wick.to_numpy(),s.far.to_numpy(),
        entry-d*distance,d,spread,settings.room,settings.buffer)
    return distance,reward,risk,profit,accept
def bar_orders(m,s,settings=Bracket(),costs=NORMAL):
    """One hypothetical independent position per entry, before cooldown and daily caps."""
    a=m.M1
    s=s.reset_index(drop=True)
    j=s.j.to_numpy(dtype='i8');d=s.d.to_numpy(dtype='i4')
    assert np.all(a.t[j]==s.when.to_numpy())
    spread=a.base_spread[j]+costs.widen
    e=a.o[j]+(d==1)*spread+d*costs.slip
    sl,tp,risk,profit,valid=plan(s,e,spread,settings,costs)
    valid&=(a.base_spread[j]>=0)&(a.base_spread[j]<=50)
    rec=s.copy()
    rec['eligible']=valid;rec['fill']=e;rec['quote_spread']=spread
    rec['sl']=sl;rec['tp']=tp;rec['risk']=risk;rec['planned']=profit
    rec['SL']=e-d*sl;rec['TP']=e+d*tp
    if not len(rec):return rec
    res=[]
    for k in range(0,len(rec),4096):
        u=slice(k,k+4096);ids=j[u]
        ii=np.arange(len(ids))
        steps=np.arange(settings.max_hold+1)[None,:]
        ix=np.minimum(ids[:,None]+steps,len(a.t)-1)
        times=a.t[ix]
        start=a.t[ids]
        dirs=d[u,None]
        # The opening quote is processed before the bar range. All short exits use asks.
        ask=(dirs<0)
        if a.ask is None:
            shifted=ask*(a.estimate[ix]+costs.widen)-e[u,None]
            op=(a.o[ix]+shifted)*dirs
            best=np.where(ask,-a.l[ix]-shifted,a.h[ix]+shifted)
            worst=np.where(ask,-a.h[ix]-shifted,a.l[ix]+shifted)
        else:
            op=(np.where(ask,a.ask[0][ix]+costs.widen,a.o[ix])-e[u,None])*dirs
            best=np.where(ask,e[u,None]-a.ask[2][ix]-costs.widen,a.h[ix]-e[u,None])
            worst=np.where(ask,e[u,None]-a.ask[1][ix]-costs.widen,a.l[ix]-e[u,None])
        expiry=(times-start[:,None]>=settings.max_hold*60)
        decision=expiry|(worst<=-sl[u,None])|(best>=tp[u,None])
        closed=decision.any(axis=1)
        pos=np.where(closed,decision.argmax(axis=1),np.minimum(settings.max_hold,len(a.t)-1-ids))
        opened=op[ii,pos];low=worst[ii,pos];high=best[ii,pos];time_limit=expiry[ii,pos]
        inside=(opened>-sl[u])&(opened<tp[u])
        loss=(opened<=-sl[u])|(inside&~time_limit&(low<=-sl[u]))
        win=~loss&((opened>=tp[u])|(inside&~time_limit&(high>=tp[u])))
        ambiguous=inside&~time_limit&(low<=-sl[u])&(high>=tp[u])
        raw=np.where(loss,np.minimum(opened,-sl[u]),np.where(win,tp[u],opened))
        points=raw-costs.slip
        net=points*5-costs.fee
        # Conservative mark bounds. Never take a later extreme from after a gap/timeout exit.
        past=steps<pos[:,None]
        adverse=np.min(np.where(past,worst,0),axis=1)
        favorable=np.max(np.where(past,best,0),axis=1)
        adverse=np.minimum(adverse,np.where(win&inside,low,np.minimum(raw,opened)))
        favorable=np.maximum(favorable,np.where(loss&inside,np.minimum(high,tp[u]-1),np.maximum(raw,np.minimum(opened,tp[u]))))
        adverse=np.minimum(net,(adverse-costs.slip)*5-costs.fee)
        favorable=np.maximum(net,(favorable-costs.slip)*5-costs.fee)
        xt=times[ii,pos]
        exit_time=xt+np.where(inside & ~time_limit,59,0)
        status=np.select([~closed,loss,win],['Open','Stop','Target'],default='Time')
        res.append(pd.DataFrame(dict(out=exit_time,exit_price=e[u]+d[u]*points,result=status,net=net,
                adverse=adverse,favorable=favorable,ambiguous=ambiguous,
                gap=(xt-start>pos*60),overnight=xt//DAY!=start//DAY,closed=closed)))
    return pd.concat([rec,pd.concat(res,ignore_index=True)],axis=1)

def schedule(a,capital=10000,limit=2,cooldown=30,*,include_open=False):
    """Admit chronological trades without reading the next outcome to decide eligibility."""
    if not len(a):return a
    z=a[a.eligible].sort_values(['when','known'],ascending=[True,False],kind='stable')
    if not len(z):return z.reset_index(drop=True)
    conflicting=z.groupby('when').d.transform('nunique')>1 if z.when.duplicated().any() else False
    if not isinstance(conflicting,bool):z=z[~conflicting]
    z=z.drop_duplicates('when',keep='first')
    cap=int(round(100*capital));balance=opening=cap
    count=0;prev=-1;blocked=0;held=[]
    for i,(t,end,risk,pl,done) in enumerate(zip(*[z[k].to_numpy() for k in ('when','out','risk','net','closed')])):
        if t<blocked:continue
        if t//DAY!=prev:prev=t//DAY;count=0;opening=balance
        allowance=min(cap,opening)*4//100
        if count>=limit or opening-balance+int(risk)+250>=allowance:continue
        if not done:
            if include_open:held.append(i)
            break
        held.append(i)
        count+=1
        balance+=int(pl)
        blocked=int(end)+cooldown*60
    return z.iloc[held].reset_index(drop=True)

def basic_metrics(t,capital=10000):
    out=dict(n=len(t),active=0,win=0.,hit=0.,net=0.,expect=0.,pf=0.,R=0.,z=0.,dd=0.,daily=0.,breach=0,
        wins=0,targets=0,stops=0,time=0,avg_win=0.,avg_loss=0.,streak=0,gaps=0,ambiguous=0,
        median_min=0.,worst=0.,best=0.,overnights=0,closed_dd=0.,peak_loss=0.,day_loss=0.)
    if not len(t):return out
    p=t.net.to_numpy(dtype='f8')/100
    adv=t.adverse.to_numpy()/100
    fav=t.favorable.to_numpy()/100
    before=p.cumsum()-p
    keys=t.when.to_numpy()//DAY
    day,start,n=np.unique(keys,return_index=True,return_counts=True)
    openings=np.repeat(before[start],n)
    low=before+adv
    dd=np.maximum.accumulate(before+np.maximum(0,fav))
    day_money=np.maximum(0,openings-low)
    day_pct=100*day_money/np.maximum(1,np.minimum(capital,capital+openings))
    peak=dd-low
    pess=100*peak/np.maximum(1,capital+dd)
    wins=p[p>0];loss=-p[p<0]
    sums=np.add.reduceat(p,start)
    streak=int(np.max(np.diff(np.r_[-1,np.flatnonzero(p>=0),len(p)])-1))
    closed=np.r_[0,p.cumsum()]
    out.update(active=len(day),win=100*len(wins)/len(p),hit=100*(t.result=='Target').mean(),
        net=p.sum(),expect=p.mean(),pf=wins.sum()/max(.01,loss.sum()),R=np.mean(p*100/t.risk.to_numpy()),
        z=p.sum()/max(1.,np.linalg.norm(sums)),dd=pess.max(),daily=day_pct.max(),
        breach=len(np.unique(keys[day_pct>=4])),wins=len(wins),targets=int((t.result=='Target').sum()),
        stops=int((t.result=='Stop').sum()),time=int((t.result=='Time').sum()),
        avg_win=wins.mean() if len(wins) else 0,avg_loss=loss.mean() if len(loss) else 0,
        streak=streak,gaps=int(t.gap.sum()),ambiguous=int(t.ambiguous.sum()),
        median_min=float(np.median((t.out-t.when)/60)),worst=p.min(),best=p.max(),
        overnights=int(t.overnight.sum()),closed_dd=float((np.maximum.accumulate(closed)-closed).max()),
        peak_loss=peak.max(),day_loss=day_money.max())
    return {k:round(float(v),5) if isinstance(v,(np.floating,float)) else int(v) for k,v in out.items()}

def split(t,start,end):
    return t.loc[(t.when>=start)&(t.when<end)]
def interval(t,begin,end,samples=20000,seed=732):
    if not len(t):return [None,None,None]
    periods=pd.period_range(ymd(begin),ymd(end-1),freq='M')
    tab=t.groupby(pd.to_datetime(t.when,unit='s').dt.to_period('M')).net.agg(['sum','count']).reindex(periods,fill_value=0)
    take=np.random.default_rng(seed).integers(0,len(periods),size=(samples,len(periods)))
    n=tab['count'].to_numpy()[take].sum(axis=1)
    raw=tab['sum'].to_numpy()[take].sum(axis=1)
    return np.round(np.percentile(raw[n>0]/n[n>0]/100,[2.5,50,97.5]),3).tolist()

def export(t,path,capital=10000):
    z=t.copy()
    fields=['source','trigger','d','formed','known','edge','far','touch','wick','signal','signal_bid','when','spread',
            'quote_spread','fill','SL','TP','risk','planned','out','exit_price','result','net','adverse','favorable','ambiguous','gap','overnight']
    z=z[[k for k in fields if k in z]].copy()
    if not len(z):
        z.to_csv(path,index=False)
        return z
    z['side']=np.where(z.d>0,'Buy','Sell')
    z['lots']=.05
    z['minutes']=(z.out-z.when)/60.
    z['R_planned']=z.planned/z.risk
    z['R_realized']=z.net/z.risk
    for k in ['formed','known','touch','signal','when','out']:
        if k in z:z[k]=pd.to_datetime(z[k],unit='s')
    for k in ['edge','far','wick','signal_bid','spread','quote_spread','fill','SL','TP','risk','planned','exit_price','net','adverse','favorable']:
        if k in z:z[k]=z[k].astype(float)/100
    z['balance']=capital+z.net.cumsum()
    z.to_csv(path,index=False,float_format='%.4f')
    return z
