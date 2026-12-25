"""Measure both locked choices without using the reported outcomes to tune anything."""
from search import *
import ticks

PHASES={'development':(BEGIN,VALID),'validation':(VALID,FINAL),'late':(FINAL,END),'overlap':(QUOTES,END)}
SIDES={'Both':0,'Buy':1,'Sell':-1}
def direction(z,d):
    return z[z.d==d].copy() if d else z.copy()
def cash_bootstrap(s,l,r):
    months=pd.date_range(stamp(l),stamp(r-1),freq='MS').to_period('M')
    if not len(s):return [0.,0.,0.]
    net=s.net.groupby(pd.to_datetime(s.when,unit='m').dt.to_period('M')).sum().reindex(months,fill_value=0).to_numpy()/100
    assert abs(net.sum()-s.net.sum()/100)<.001
    rng=np.random.default_rng(41176)
    paths=rng.choice(net,(60000,len(net))).sum(axis=1)
    return [round(float(z),2) for z in np.percentile(paths,[2.5,50,97.5])]
def ledger(z):
    assert len(z)
    def date(values):return pd.to_datetime(values.astype('int64'),unit='ms').dt.strftime('%Y-%m-%d %H:%M:%S.%f').str[:-3]
    a=pd.DataFrame(dict(entry=date(z.start_ms),exit=date(z.end_ms),side=np.where(z.d==1,'BUY','SELL'),
        setup=z.bar.map(stamp),confirmed=z.confirm.map(stamp),pattern=z.pattern.map(lambda v:NAMES[v]),lots=.10,
        m5_trend=z.trend,h1_trend=z.h1,similar_cases=z.k,target_examples=z.successes,percentile=z['quant'],
        closest=z.analog.map(stamp),estimate_R=z.expectation.round(5),entry_px=z['fill']/100,sl=z.sl/100,tp=z.target/100,
        sl_distance=z.stop/100,tp_distance=z.tp/100,exit_px=z.exit_price/100,
        estimated_loss_USD=z.risk/100,estimated_gain_USD=z.reward/100,planned_R=(z.reward/z.risk).round(5),
        reason=z.result,net_USD=z.net/100,net_R=(z.net/z.risk).round(5),
        worst_open_USD=z.adverse/100,best_open_USD=z.favorable/100,spread=z.quote_spread/100,
        gap=z.gap,stop_overrun=(z.net< -z.risk)))
    for v in ['quality','delay_ms','max_silence_ms','bad_minutes','nquotes']:
        if v in z.columns:a[v]=z[v]
    return a
def summary(z,l,r,cap=10000,is_tick=False):
    row=metrics(z,cap)
    for name,col in [('sl','stop'),('risk','risk')]:
        a=[None]*3 if not len(z) else np.percentile(z[col]/100,[10,50,90]).round(3)
        row.update({f'{name}_{p}':n for p,n in zip([10,50,90],a)})
    if is_tick:
        row['dd_upper']=row['dd']
        row['dd']=ticks.exact_dd(z,cap)
        row['unverified']=int((z.bad_minutes>0).sum()) if len(z) else 0
        row['silence60']=int((z.max_silence_ms>=60000).sum()) if len(z) else 0
    if len(z):
        assert (z.reward>=3*z.risk).all() and (z.stop>0).all()
        assert not z.overnight.any(), 'Daily accounting requires overnight equity marks'
        assert (z.start_ms.to_numpy()[1:]>=z.end_ms.to_numpy()[:-1]+1800000).all()
        assert z.when.floordiv(1440).value_counts().max()<=2
        assert np.array_equal(z.net.to_numpy(),((z.exit_price-z['fill'])*z.d*10-(z.risk-z.stop*10-(50 if z.risk.iloc[0]-z.stop.iloc[0]*10==120 else 120))).to_numpy())
        row.update(positive_months=int((z.net.groupby(pd.to_datetime(z.when,unit='m').dt.to_period('M')).sum()>0).sum()),
                   mean_win=round(z[z.net>0].net.mean()/100,2),mean_loss=round(z[z.net<0].net.mean()/100,2),
                   median_minutes=round(float((z.end_ms-z.start_ms).median()/60000),3))
    if cap==10000 and r-l>=D*370:
        row['lo95'],row['median'],row['hi95']=cash_bootstrap(z,l,r)
    return row

def compare():
    legs=locked();t,x,a,f=bootstrap_input()
    joint=signals(a,f,legs)
    print('Rules',[(l['name'],l['tp'],l['quant']) for l in legs],flush=True)
    est=estimate(t,x)
    rows=[];annual=[];steps=[];logs={};cash=[];trends=[];months=[]
    for mode,scope in [('bars',joint),('quotes',split(joint,QUOTES,END))]:
        for cost_label,cost in FEES.items():
            filled=bar_fills(t,x,scope,cost,est) if mode=='bars' else ticks.fills(scope,cost)
            if mode=='quotes':
                view=['when','d','pattern','stop','tp','successes','expectation','eligible','quality']
                cand=filled[view].copy()
                cand['when']=cand.when.map(stamp)
                cand['pattern']=cand.pattern.map(lambda i:NAMES[i])
                cand['stop']=cand.stop/100;cand['tp']=cand.tp/100
                cand.to_csv(OUT/('candidates_'+cost_label+'.csv'),index=False)
                filled=filled[filled.eligible].reset_index(drop=True)
            for phase,(l,r) in PHASES.items():
                if mode=='quotes' and phase!='overlap':continue
                selected=split(filled,l,r)
                orig=split(scope,l,r)
                for label,d in SIDES.items():
                    source=direction(selected,d)
                    all_signals=direction(orig,d)
                    raw=schedule(source)
                    ident=dict(mode=mode,cost=cost_label,period=phase,side=label)
                    logs[mode,cost_label,phase,label]=raw
                    row=summary(raw,l,r,is_tick=mode=='quotes')
                    rows.append({**ident,**row})
                    has_evidence=all_signals.stop>0
                    passes=(all_signals.tp-cost.slip)*10-cost.fee>=3*((all_signals.stop+cost.slip)*10+cost.fee)
                    steps.append(dict(**ident,signals=len(all_signals),supported=int(has_evidence.sum()),
                        meets_3R=int((has_evidence&passes).sum()),fillable=len(source),executed=len(raw)))
                    if mode=='quotes' or phase in ('validation','late'):
                        if len(raw):
                            ledger(raw).to_csv(OUT/f'{mode}_{cost_label}_{phase}_{label.lower()}.csv',index=False)
                        for cap in (1000,2000,5000,10000,25000,50000):
                            if label!='Both':continue
                            adj=schedule(source,cap)
                            cash.append(dict(**ident,capital=cap,**metrics(adj,cap)))
                    if mode=='bars' and phase=='overlap':continue
                    for y in range(int(stamp(l)[:4]),int(stamp(r-1)[:4])+1):
                        one=split(raw,minute(y),minute(y+1))
                        annual.append(dict(**ident,year=y,**metrics(one)))
                    if phase in ('late','overlap') and len(raw):
                        for trend in [-1,0,1]:
                            for horizon in ['trend','h1']:
                                trends.append(dict(**ident,frame='M5' if horizon=='trend' else 'H1',trend=trend,
                                    **metrics(raw[raw[horizon]==trend])))
                        ix=pd.date_range(stamp(l),stamp(r-1),freq='MS').to_period('M')
                        group=pd.to_datetime(raw.when,unit='m').dt.to_period('M')
                        for month in ix:
                            z=raw[group==month]
                            months.append(dict(**ident,month=str(month),n=len(z),net=round(z.net.sum()/100,2),targets=int((z.result=='Target').sum())))
                    if mode=='quotes' and label=='Both':
                        exact=dict(**ident,**row)
                        clean=raw[(raw.bad_minutes==0)&(raw.max_silence_ms<60000)&(~raw.gap.astype(bool))]
                        print(cost_label,'ticks',row['n'],row['net'],row['pf'],'quality',raw.quality.value_counts().to_dict(),
                              'clean',len(clean),metrics(clean)['net'],flush=True)
                        (OUT/('quality_'+cost_label+'.json')).write_text(json.dumps({'all':exact,'exclude_flagged':metrics(clean)},indent=2))
    for key,items in [('metrics',rows),('annual',annual),('screens',steps),('balances',cash),('regimes',trends),('monthly',months)]:
        pd.DataFrame(items).to_csv(OUT/(key+'.csv'),index=False)
    table=pd.DataFrame(rows)
    print(table[(table.period!='overlap')|(table['mode']=='quotes')][['mode','period','cost','side','n','win','hit','net','pf','sl_50','dd','daily','breach','lo95','hi95']].to_string(index=False))
    return logs
if __name__=='__main__':compare()
