"""Simple composite strategies derived only from development. One 1-minute trigger per leg."""
from discovery import *
from dataclasses import asdict
from functools import reduce
from operator import or_

# Each leg is zone, confirmation, higher-timeframe alignment, side (0 means both).
SW='H1 Swing'
BASE='H1 Base'
EU='Europe'
def leg(z,trig,d=0,trend='Open'):
    return (z,trig,trend,d)
SH='Shift'
RJ='Reclaim'
H4D=leg(SW,SH,1,'H4')
H1D=leg(SW,SH,1,'H1')
BSA=leg(BASE,SH,-1)
BSR=leg(BASE,RJ,-1)
FLOW=leg(EU,SH,1)
FLOWS=leg(EU,SH,-1,'H4')
FAMILIES={
    'Swing control':[leg(SW,SH,0,'H4')],
    'Three sources':[leg(SW,SH,0,'H4'),leg(BASE,RJ),leg(EU,SH,0,'Stretch')],
    'H4 demand':[H4D],
    'H1 demand':[H1D],
    'Compact supply':[BSA],
    'European demand':[FLOW],
    'Range control':[leg(EU,SH)],
    'Trend and supply':[H4D,BSA],
    'Two demand zones':[H4D,FLOW],
    'Asymmetric':[H4D,BSA,FLOW],
    'Opposing bases':[H4D,BSR,FLOW],
    'H1 only':[H1D,BSA,FLOW],
    'No direction filter':[leg(SW,SH,1),BSA,FLOW],
    'Bidirectional range':[H4D,BSA,FLOW,FLOWS],
    'All first returns':[leg(SW,SH),leg(BASE,SH),leg(EU,SH)]
}
SOURCES=[SW,BASE,EU]
@dataclass(frozen=True)
class Params:
    family:str='Asymmetric'
    first:int=2
    finish:int=19
    min_atr:int=400
    max_atr:int=100000
    min_wait:int=0
    max_age:int=1440
    near:int=999999
    max_spread:int=50
    delay:int=0
    cap:int=2
    cool:int=30
    stop:Bracket=Bracket()
    detector:Detector=Detector()
    def to_dict(self):
        return asdict(self)
    @classmethod
    def parse(cls,conf):
        c=conf.copy()
        c['stop']=Bracket(**c['stop'])
        c['detector']=Detector(**c['detector'])
        return cls(**c)
def unpack_legs(family):
    return FAMILIES[family]
def signals_for(m,p=Detector(),source=None):
    tabs=[]
    for k in (SOURCES if source is None else source):
        for name,t,_,_ in materialize(m,p,k):
            if len(t):tabs.append(t)
    if not tabs:return pd.DataFrame()
    return pd.concat(tabs,ignore_index=True).sort_values(['when','known'],ascending=[True,False],kind='stable').reset_index(drop=True)
def eligible_signals(m,s,params):
    if not len(s):return s
    use=[]
    for zone,trig,trend,d in unpack_legs(params.family):
        ok=(s.source==zone)&(s.trigger==trig)&trend_mask(s,trend)
        if d:ok&=s.d==d
        use.append(ok)
    signal=reduce(or_,use)
    signal&=base_mask(s,params.first,params.min_atr,params.finish)
    signal&=(s.H1_atr<=params.max_atr)&(s.duration<=params.max_age)&(s.delay>=params.min_wait)
    signal&=(s.dist<=params.near)&(s.spread<=params.max_spread)
    out=s.loc[signal].copy()
    if params.delay and len(out):
        a=m.M1
        j=out.j.to_numpy()+params.delay
        j=np.minimum(j,len(a)-1)
        left=(a.t[j]-out.when.to_numpy()==params.delay*60)&(a.t[j]%DAY<params.finish*3600)
        out['when']=a.t[j]
        out['j']=j
        out['spread']=a.base_spread[j]
        out=out[left&(out.spread<=params.max_spread)]
    return out.reset_index(drop=True)
def run_bars(m,s,p,costs=NORMAL,capital=10000):
    eligible=eligible_signals(m,s,p)
    a=bar_orders(m,eligible,p.stop,costs)
    t=schedule(a,capital,limit=p.cap,cooldown=p.cool)
    return t
def interpret(m,s,p):
    return run_bars(m,s,p),run_bars(m,s,p,ADVERSE)
def summary(t,e,folds=FOLDS):
    res={}
    for k,(a,b) in folds.items():
        values=basic_metrics(split(t,a,b))
        stress=basic_metrics(split(e,a,b))
        res.update({k+'_'+f:v for f,v in values.items()})
        res.update({k+'_stress'+f:v for f,v in stress.items() if f in ('net','expect','pf','z','n','dd')})
    return res
def prep_dev():
    return pd.concat([pd.read_parquet(CACHE/'dev'/(k+'.parquet')) for k in SOURCES],ignore_index=True).sort_values('when').reset_index(drop=True)
def score_families():
    z=Market(until=TUNE)
    raw=prep_dev()
    results=[]
    for family in FAMILIES:
        for clock,st in product([2,8,14],['Fixed','Structure']):
            p=Params(family=family,first=clock,stop=Bracket(mode=st))
            t,e=interpret(z,raw,p)
            stats=summary(t,e)
            stats['without_best']=stats['all_net']-stats['all_best']
            stats['min_age']=min([stats[k+'_n'] for k in ('mid','late')])
            stats['score']=sum(stats[k+'_z']+stats[k+'_stressz'] for k in ('old','mid','late'))/6
            results.append(dict(family=family,first=clock,stop=st,**stats))
    tab=pd.DataFrame(results)
    tab.to_csv(OUT/'families.csv',index=False)
    print(tab[(tab.all_n>=120)&(tab.min_age>20)].sort_values('score',ascending=False).head(14)[
        'family first stop all_n all_win all_hit all_expect all_stressexpect old_net mid_net late_net all_dd score'.split()].round(3).to_string(index=False))
if __name__=='__main__':score_families()
