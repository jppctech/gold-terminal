"""No fitting. Export every test, every decision and every exit."""
import json
import numpy as np
import pandas as pd
from strategy import OUT,CACHE,MT,ROOT,detect,digest,PACK,market,calendar
from replay import START_QUOTES,UPPER,RATES,calculate,choose,measures,ledger

WINDOWS={'history':('2004-06-11',UPPER),'early_estimate':('2004-06-11','2010-01-01'),
    'since_2010':('2010-01-01',UPPER),'2010_2021':('2010-01-01','2022-01-01'),
    '2022_2024':('2022-01-01','2025-01-01'),'since_2025':('2025-01-01',UPPER),
    'recent':(START_QUOTES,UPPER)}
def bootstrap(trades,left,right):
    if not trades:return None,None
    months=pd.period_range(left,pd.Timestamp(right)-pd.Timedelta(days=1),freq='M')
    totals=pd.Series(0.,index=months)
    for t in trades:totals[pd.Period(t.date,freq='M')]+=t.net/100
    assert abs(totals.sum()-sum(t.net for t in trades)/100)<.01
    rng=np.random.default_rng(930)
    chunks=[rng.choice(totals.values,size=(2000,len(months))).sum(axis=1) for _ in range(25)]
    return np.percentile(np.concatenate(chunks),[2.5,97.5]).round(2).tolist()
def analyse(rebuild=True):
    if rebuild:detect()
    t,x=market()
    events=pd.read_csv(CACHE/'events.csv')
    days=pd.read_csv(OUT/'sessions.csv')
    stats=[];sens=[];years=[];months=[]
    for mode in ['quotes','bars']:
        for cost_label,cost in RATES.items():
            attempts,paths=calculate(mode,cost,t,x,events)
            for window,(left,right) in WINDOWS.items():
                if mode=='quotes' and window!='recent':continue
                for name,strict in [('rule',True),('diagnostic',False)]:
                    if not strict and window!='recent':continue
                    fills,gate=choose(attempts,left,right,filtered=strict)
                    group=days[(days.date>=left)&(days.date<right)]
                    if strict:
                        assert all(p.profit>=3*p.risk and p.reward>=1000 for p in fills)
                    identity=dict(source=mode,cost=cost_label,window=window,screen=name)
                    for label,d in [('Both',0),('Buy',1),('Sell',-1)]:
                        view=[p for p in fills if not d or p.d==d]
                        low,high=bootstrap(view,left,right) if window in ('recent','history') else (None,None)
                        stats.append(dict(**identity,side=label,sessions=len(group),**measures(view,paths),
                            lo95=low,hi95=high,net10=sum(p.favorable>=10000 for p in view),
                            net15=sum(p.favorable>=15000 for p in view),at10=sum(p.favorable+cost.fee+10*cost.slip>=10000 for p in view),
                            at15=sum(p.favorable+cost.fee+10*cost.slip>=15000 for p in view)))
                    if window in ('recent','history'):
                        root=mode+'_'+cost_label+'_'+window+('_before_filters' if not strict else '')
                        logs=ledger(fills)
                        logs.to_csv(OUT/(root+'.csv'),index=False)
                        if strict:
                            pd.DataFrame(gate).to_csv(OUT/(root+'_decisions.csv'),index=False)
                            for cap in [1000,2000,5000,10000,25000,50000]:
                                chosen,_=choose(attempts,left,right,cap)
                                sens.append(dict(**identity,capital=cap,**measures(chosen,paths,cap)))
                            for year in sorted(group.date.str[:4].unique()):
                                sub=[p for p in fills if p.date.startswith(year)]
                                years.append(dict(**identity,year=year,**measures(sub,paths)))
                            for month in sorted(group.date.str[:7].unique()):
                                sub=[p for p in fills if p.date.startswith(month)]
                                months.append(dict(**identity,month=month,**measures(sub,paths)))
                    if mode=='quotes' or (window in ('history','recent') and strict):
                        a=measures(fills,paths)
                        print(mode,cost_label,window,name,a['n'],a['net'],a['pf'],a['dd'],flush=True)
    for n,a in [('performance',stats),('account_sizes',sens),('years',years),('months',months)]:
        pd.DataFrame(a).to_csv(OUT/(n+'.csv'),index=False)
    print('Tests complete')
if __name__=='__main__':
    import sys
    analyse('--cached' not in sys.argv)
