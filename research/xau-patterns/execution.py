"""XAUUSD 0.10-lot paper fills. Internal values are time in broker minutes and prices/P&L in cents."""
from dataclasses import dataclass
from prepare import CACHE,OUT,DATA,HERE,HISTORY,sha
from xau_shapes import *
import itertools

@dataclass(frozen=True)
class Fees:
    slip:int=5
    widen:int=0
    fee:int=70
    delay:int=250
BASE=Fees()
STRESS=Fees(12,12,100,750)
FEES={'base':BASE,'stress':STRESS}
CONFIG=list(itertools.product(KS,TARGETS,PCTS))
D=1440
BEGIN=minute(2017)
MID=minute(2021)
VALID=minute(2023)
FINAL=minute(2025)
QUOTES=minute('2025-06-01')
END=minute('2026-12-17')
RESULT=CACHE/'XAUUSD_matches.npz'
def load_matches(s):
    with np.load(RESULT,allow_pickle=False) as z:
        ids=z['ids']
        ix=np.flatnonzero((s.when.to_numpy()>=BEGIN)&(s.when.to_numpy()<END))
        assert np.array_equal(ix,ids)
        taken=s.iloc[ids].reset_index(drop=True)
        for k in ['d','when','pattern']:assert np.array_equal(taken[k].to_numpy(),z[k])
        report=json.loads(str(z['report']))
        assert report['config']==[list(q) for q in CONFIG]
        prior=s.when.to_numpy()[z['example']]
        year=pd.to_datetime(taken.when,unit='m').dt.year.to_numpy()
        cut=np.array([minute(min(v,2025)) for v in np.unique(year)])[np.searchsorted(np.unique(year),year)]
        assert (prior+120<cut[:,None]-1440).all()
        assert (s.d.to_numpy()[z['example']]==taken.d.to_numpy()[:,None]).all()
        f=z['forecasts']
        assert f.shape==(len(ids),18,3) and np.isfinite(f).all()
        assert np.all((f[:,:,0]==np.floor(f[:,:,0]))&(f[:,:,0]>=0))
        taken['sample']=z['size']
        taken['analog']=s.when.to_numpy()[z['example'][:,0]]
        (OUT/'accelerator.json').write_text(json.dumps(report,indent=2))
        return taken,f

def bracket(stop,tp,spread,cost):
    risk=(stop+cost.slip)*10+cost.fee
    reward=(tp-cost.slip)*10-cost.fee
    ok=(spread>=0)&(spread<=50)&(stop>spread+cost.widen+cost.slip)&(reward>=3*risk)&(tp>=1000)
    return risk,reward,ok
def chosen(s,f,idx):
    k,tp,quant=CONFIG[idx]
    z=s.copy()
    z['k']=k;z['tp']=tp;z['quant']=quant
    z['stop']=f[:,idx,0].astype('i4')
    z['successes']=f[:,idx,1].astype('i4')
    z['expectation']=f[:,idx,2]
    return z
def bar_fills(t,x,s,cost=BASE,est=None):
    if not len(s):return s.copy()
    if est is None:est=estimate(t,x)
    z=s.reset_index(drop=True)
    j=z.j.to_numpy()
    assert np.array_equal(z.when.to_numpy(),t[j])
    d=z.d.to_numpy()
    stop=z.stop.to_numpy();tp=z.tp.to_numpy()
    spread=est[j]+cost.widen
    fill=x[j,0]+(d>0)*spread+d*cost.slip
    risk,profit,ok=bracket(stop,tp,est[j],cost)
    z=z.assign(eligible=ok,risk=risk,reward=profit,fill=fill,sl=fill-d*stop,target=fill+d*tp,quote_spread=spread)
    z=z[z.eligible].reset_index(drop=True)
    if not len(z):return z
    parts=[]
    for start in range(0,len(z),5000):
        q=z.iloc[start:start+5000]
        j=q.j.to_numpy();side=q.d.to_numpy();buy=side[:,None]>0
        stop=q.stop.to_numpy();tp=q.tp.to_numpy()
        fill=q['fill'].to_numpy()
        steps=np.arange(121)
        pos=np.minimum(j[:,None]+steps,len(t)-1)
        delta=t[pos]-t[j,None]
        shift=np.where(buy,0,est[pos]+cost.widen)-fill[:,None]
        op=(x[pos,0]+shift)*side[:,None]
        best=np.where(buy,x[pos,1]+shift,-x[pos,2]-shift)
        worst=np.where(buy,x[pos,2]+shift,-x[pos,1]-shift)
        expires=delta>=120
        end=(best>=tp[:,None])|(worst<=-stop[:,None])|expires
        valid=end.any(axis=1)
        n=np.where(valid,end.argmax(axis=1),np.minimum(120,len(t)-1-j))
        ii=np.arange(len(j));o=op[ii,n];hi=best[ii,n];lo=worst[ii,n]
        inside=(o>-stop)&(o<tp)
        intrabar=inside&~expires[ii,n]
        lose=(o<=-stop)|(intrabar&(lo<=-stop))
        win=~lose&((o>=tp)|(intrabar&(hi>=tp)))
        ambiguous=intrabar&(lo<=-stop)&(hi>=tp)
        exit_move=np.where(lose,np.minimum(o,-stop),np.where(win,tp,o))-cost.slip
        exit_min=t[pos[ii,n]]
        net=exit_move*10-cost.fee
        prev=steps[None,:]<n[:,None]
        adverse=np.minimum(np.min(np.where(prev,worst,0),axis=1),np.where(intrabar&win,lo,np.minimum(exit_move+cost.slip,o)))
        best_so_far=np.maximum(np.max(np.where(prev,best,0),axis=1),np.where(lose&intrabar,np.minimum(hi,tp-1),np.maximum(exit_move+cost.slip,np.minimum(o,tp))))
        parts.append(pd.DataFrame(dict(
            start_ms=t[j]*60000,end_ms=exit_min*60000+intrabar*59999,
            net=net,exit_price=fill+side*exit_move,
            adverse=np.minimum(net,(adverse-cost.slip)*10-cost.fee),
            favorable=np.maximum(net,(best_so_far-cost.slip)*10-cost.fee),
            result=np.select([~valid,lose,win],['Open','Stop','Target'],default='Time'),
            ambiguous=ambiguous,closed=valid,gap=delta[ii,n]>n,
            overnight=exit_min//D!=t[j]//D)))
    return pd.concat([z,pd.concat(parts,ignore_index=True)],axis=1)

def schedule(s,capital=10000):
    if not len(s):return s
    z=s[s.eligible].sort_values('when',kind='stable').reset_index(drop=True)
    if z.when.duplicated().any():
        conflict=z.groupby('when').d.transform('nunique')>1
        z=z[~conflict].drop_duplicates('when').reset_index(drop=True)
    initial=int(round(capital*100));balance=initial
    day=-1;block=0;taken=[]
    for i,(when,beg,end,risk,pnl,closed) in enumerate(zip(*(z[k].to_numpy() for k in ['when','start_ms','end_ms','risk','net','closed']))):
        if beg<block:continue
        if when//D!=day:day=when//D;opening=balance;count=0
        if count>=2 or opening-balance+int(risk)+500>=min(initial,opening)*4//100:continue
        if not closed:break
        taken.append(i);balance+=int(pnl);count+=1;block=int(end)+1800000
    return z.iloc[taken].reset_index(drop=True)
def split(z,l,r):
    return z.loc[(z.when>=l)&(z.when<r)]
def metrics(z,cap=10000):
    if not len(z):return dict(n=0,days=0,wins=0,targets=0,time=0,stops=0,net=0.,win=0.,hit=0.,mean=0.,pf=0.,worst=0.,best=0.,dd=0.,daily=0.,breach=0,ratio=0.,streak=0,score=0.,gaps=0,ambiguous=0,overnight=0,overruns=0)
    a=z.net.to_numpy()/100
    before=a.cumsum()-a
    lo=before+z.adverse.to_numpy()/100
    hi=before+z.favorable.to_numpy()/100
    peak=np.maximum.accumulate(np.maximum(before,hi))
    days=z.when.to_numpy()//D
    unique,start,count=np.unique(days,return_index=True,return_counts=True)
    opening=np.repeat(before[start],count)
    daily=100*np.maximum(0,opening-lo)/np.maximum(1,np.minimum(cap,cap+opening))
    loss=100*(peak-lo)/np.maximum(1,cap+peak)
    total=np.add.reduceat(a,start)
    return dict(n=len(z),days=len(unique),wins=int((a>0).sum()),targets=int((z.result=='Target').sum()),time=int((z.result=='Time').sum()),stops=int((z.result=='Stop').sum()),
        net=round(float(a.sum()),2),win=round(100*(a>0).mean(),4),hit=round(100*(z.result=='Target').mean(),4),
        mean=round(float(a.mean()),4),pf=round(float(a[a>0].sum()/max(.01,-a[a<0].sum())),5),worst=float(a.min()),best=float(a.max()),
        dd=round(float(loss.max()),5),daily=round(float(daily.max()),5),breach=len(np.unique(days[daily>=4])),
        ratio=round(float((z.reward/z.risk).min()),5),streak=int(np.diff(np.r_[-1,np.flatnonzero(a>=0),len(a)]).max()-1),
        score=round(float(a.sum()/max(.01,np.linalg.norm(total))),5),gaps=int(z.gap.sum()),ambiguous=int(z.ambiguous.sum()),
        overnight=int(z.overnight.sum()),overruns=int((z.net< -z.risk).sum()))
