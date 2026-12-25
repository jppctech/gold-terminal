"""Final evaluation. The only rule accepted by this runner is the locked diagnostic."""
from select_model import *
def locked():
    spec=json.loads((OUT/'locked.json').read_text())
    assert spec['sha']==digest()
    assert not json.loads((OUT/'challenger.json').read_text())['passed']
    assert spec['family']=='London breakout' and spec['mode']=='direct' and spec['hour']==2
    return spec
def london(m,until=END):
    # The general generator stops once the locked family is reached.
    j,s=trade_windows(m,until,locked())
    if np.any(m.tm[j]%86400<14*3600+300):raise ValueError('Partial window')
    return j,s
def bootstrap(t,seed=505):
    # Resample full calendar months, preserving the clustering of trades within each.
    month=pd.to_datetime(t.entry,unit='s').dt.to_period('M')
    g=t.groupby(month).net.agg(['sum','size']).reindex(pd.period_range('2025-01','2026-12',freq='M'),fill_value=0)
    keys=np.random.default_rng(seed).integers(0,24,(20000,24))
    value=g['sum'].to_numpy()[keys].sum(axis=1)/100
    n=g['size'].to_numpy()[keys].sum(axis=1)
    return np.round(np.percentile(value[n>0]/n[n>0],[2.5,50,97.5]),2).tolist()
def windows(t,capital,days=60,objective=.08,total=.10):
    dates=load('D1')['time']
    dates=dates[(dates>=TEST)&(dates<END)]
    # Overlapping windows describe this history only. No claim of independent trials.
    attempts=[]
    for i in range(len(dates)-days+1):
        sub=book(t,capital,dates[i],dates[i+days-1]+86400)
        b=0;state='unreached';prev=-1;start=0
        for a in sub.itertuples():
            d=a.entry//86400
            if d!=prev:start=b;prev=d
            if b+a.adverse/100<=max(-capital*total,start-.04*min(capital,capital+start)):
                state='breach';break
            b+=a.net/100
            if b>=objective*capital:state='reached';break
        attempts.append([pd.to_datetime(dates[i],unit='s').date().isoformat(),state,round(b,2)])
    ranges=pd.DataFrame(attempts,columns=['first_day','result','net'])
    return dict(tries=len(ranges),reached=attempts_count(ranges,'reached'),breach=attempts_count(ranges,'breach'),best=float(ranges.net.max()),worst=float(ranges.net.min()))
def attempts_count(df,k):return int(df.result.eq(k).sum())
def extras(t):
    loses=0;streak=0
    for pn in t.net:
        loses=loses+1 if pn<0 else 0
        streak=max(streak,loses)
    return dict(streak=streak,median_minutes=round(float(np.median(t.exit-t.entry)/60),1),target=int((t.why=='TP').sum()),stopped=int((t.why=='SL').sum()),timeout_wins=int(((t.why=='Time') & (t.net>0)).sum()))
def analyze():
    m=Market()
    spec=locked()
    j,d=london(m)
    sl,tp=spec['sl'],spec['tp']
    report={'spec':spec,'sources':json.loads((CACHE/'data.json').read_text())}
    pd.DataFrame({'entry':m.tm[j],'direction':d,'idx':j}).to_csv(CACHE/'opportunities.csv',index=False)
    for model,cost in [('base',BASELINE),('stress',STRESS)]:
        tr=paths(m,j,d,sl,tp,cost)
        sets={'dev':book(tr,end=VALID),'val':book(tr,start=VALID,end=TEST),'test':book(tr,start=TEST),'full':book(tr)}
        b=sets['test']
        assert all(len(t)>0 and (t.exit>=t.entry).all() for t in sets.values())
        for split,t in sets.items():
            if split in ['dev','val'] and model=='base':
                old=pd.read_csv(OUT/'comparison.csv').iloc[0]
                assert metrics(t)['profit']==old[split+'_profit']
        report[model]={k:{**metrics(t),**extras(t)} for k,t in sets.items()}
        report[model]['ci']=bootstrap(b)
        report[model]['sizes']={str(k):{**metrics(book(tr,k,start=TEST),k),'windows':windows(tr,k)} for k in (1000,5000,10000,25000,50000)}
        frame=logbook(sets['full'],OUT/('all_'+model+'.csv'))
        logbook(b,OUT/('holdout_'+model+'.csv'))
        annual=[]
        for yr in range(2004,2027):
            t=sets['full']
            a=t[(t.entry>=epoch(yr))&(t.entry<epoch(yr+1))]
            annual.append(dict(year=yr,**metrics(a)))
        pd.DataFrame(annual).to_csv(OUT/('years_'+model+'.csv'),index=False)
        report[model]['annual']=annual
        print(model,report[model]['test'],report[model]['ci'])
        print(report[model]['sizes']['10000']['windows'])
    report['qualified']=bool(spec['eligible'] and report['base']['test']['n']>=100 and report['base']['test']['pf']>=1.2 and report['stress']['test']['avg']>0 and report['base']['ci'][0]>0 and report['base']['test']['breaches']==0)
    (OUT/'result.json').write_text(json.dumps(report,indent=2))
if __name__=='__main__':analyze()
