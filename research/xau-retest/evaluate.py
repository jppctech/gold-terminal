"""Open the post-2024 history only under the three frozen specifications.
The table includes failed models. It never changes or ranks their rules.
"""
import hashlib,json
from pathlib import Path
import pandas as pd
import numpy as np
from history import CACHE,OUT,ROOT,fmt,ymd,sec,checksum,dump,DAY
from market import Market,FIRST,TUNE,RECENT,QUOTED,SNAP
from simulation import NORMAL,ADVERSE,bar_orders,schedule,split,interval,basic_metrics,export
from families import eligible_signals,signals_for
from shortlist import frozen
from second_lock import get_second
from liquidity import qualified
from reclaim import scan
from distribution import admitted,sign
from profile_test import get_third
from observe import HEADER
from profile_forward import REGISTER
NAMES={'A':'Hourly and session return','B':'Failed break and retest','C':'Time-at-price boundary'}
COSTS={'normal':NORMAL,'adverse':ADVERSE}
STAGES={'dev':(FIRST,TUNE),'validation':(TUNE,RECENT),'final':(RECENT,SNAP),
    '2025':(RECENT,sec('2026-01-01')),'2026':(sec('2026-01-01'),SNAP),'quote_window':(QUOTED,SNAP),'all':(FIRST,SNAP)}
def methods():
    p,lock=frozen()
    r,flags,lb=get_second()
    c,lc=get_third()
    return {
        'A':(lambda m:eligible_signals(m,signals_for(m,p.detector),p),p.stop,lock),
        'B':(lambda m:qualified(scan(m,r.sequence()),r,flags),r.stop,lb),
        'C':(lambda m:admitted(m,c),c.stop_rule(),lc)}
def verify():
    specs=methods()
    lock=specs['A'][2]
    if lock['data']!=checksum(CACHE/'data.json'):raise ValueError('Data receipt changed')
    for k,v in json.loads((CACHE/'data.json').read_text())['frames'].items():
        if checksum(CACHE/(k+'.npy'))!=v['sha256']:raise ValueError('History changed '+k)
    s=json.loads(HEADER.read_text())
    c=json.loads(REGISTER.read_text())
    for f,h in (s['locks']|{'value.json':c['lock']}).items():
        if checksum(ROOT/f)!=h:raise ValueError('Changed frozen rule '+f)
    if checksum(HEADER)!=c['baseline']:raise ValueError('Mismatched initial receipt')
def simultaneous(t,begin,end,samples=60000,seed=54207,tests=3):
    if not len(t):return [None,None]
    months=pd.period_range(ymd(begin),ymd(end-1),freq='M')
    z=t.groupby(pd.to_datetime(t.when,unit='s').dt.to_period('M')).net.agg(['sum','count']).reindex(months,fill_value=0)
    ids=np.random.default_rng(seed).integers(0,len(z),size=(samples,len(z)))
    take=z['count'].to_numpy()[ids].sum(axis=1)
    pl=z['sum'].to_numpy()[ids].sum(axis=1)
    return np.round(np.percentile(pl[take>0]/take[take>0]/100,[2.5/tests,100-2.5/tests]),3).tolist()
def record(t,begin,end,capital=10000):
    z=split(t,begin,end)
    ans=basic_metrics(z,capital)
    ans['lo'],_,ans['hi']=interval(z,begin,end)
    ans['family_lo'],ans['family_hi']=simultaneous(z,begin,end)
    if not len(z):return ans
    min_ratio=(z.planned/z.risk).min()
    if min_ratio<3 or z.tp.min()<1000 or z['when'].sub(z.signal).ne(60).any():raise AssertionError('Bracket or timing')
    if not z.closed.all() or (z.when//DAY).value_counts().max()>2:raise AssertionError('Exposure')
    if len(z)>1 and (z.when.to_numpy()[1:]<z.out.to_numpy()[:-1]+1800).any():raise AssertionError('Cooldown')
    if ((z.exit_price-z['fill'])*z.d*5-z.net).isin([35,50]).all()==False:raise AssertionError('P/L error')
    days=z.when//DAY
    z0=z.groupby(days).net.sum()
    ans.update(min_rr=round(float(min_ratio),5),min_move=round(float(z.tp.min()/100),2),
               without_best=round(float((z.net.sum()-z.net.max())/100),2),
               without_best_day=round(float((z.net.sum()-z0.max())/100),2),
               greens=int((z0>0).sum()),stop_overruns=int((z.net< -z.risk).sum()),
               gross10=int(((z.exit_price-z['fill'])*z.d>=1000).sum()),
               pct_10=round(float(((z.exit_price-z['fill'])*z.d>=1000).mean()*100),4))
    return ans
def cache_name(key,scenario,cost):
    return CACHE/(scenario+'_'+key+'_'+cost+'.parquet')
def read_book(key,scenario='bars',cost='normal'):
    return pd.read_parquet(cache_name(key,scenario,cost))
def data_name(key):
    return CACHE/('signals_'+key+'.parquet')
def common_rows(t,key,cost,scenario,stages=STAGES):
    return [dict(model=key,source=scenario,cost=cost,period=k,**record(t,lo,hi)) for k,(lo,hi) in stages.items()]
def save_table(rows,file):
    table=pd.DataFrame(rows)
    table.to_csv(OUT/file,index=False)
    print(table[table.period.isin(['final','comparable','quotes','external'])][
        'model source cost period n wins hit win pf net expect family_lo family_hi dd daily breach streak gaps'.split()].round(3).to_string(index=False),flush=True)
    return table
def run():
    verify()
    m=Market()
    rows=[];detail=[];checks={};capital=[]
    for key,(detector,bracket,lock) in methods().items():
        print('Materializing',key,flush=True)
        raw=detector(m)
        raw.to_parquet(data_name(key),index=False)
        checks[key]={}
        for cost,fill in COSTS.items():
            a=bar_orders(m,raw,bracket,fill)
            t=schedule(a)
            val=sign(split(t,FIRST,RECENT))
            control=lock.get('validation_signature' if cost=='normal' else 'stress_signature') if key!='B' else json.loads((OUT/'second_check.json').read_text())[cost]
            if val!=control:raise ValueError('Earlier trades changed '+key+' '+cost)
            t.to_parquet(cache_name(key,'bars',cost),index=False)
            checks[key][cost]=dict(development_and_validation=val,final=sign(split(t,RECENT,SNAP)),
                opportunities=len(split(raw,RECENT,SNAP)),valid_brackets=int(split(a,RECENT,SNAP).eligible.sum()))
            rows.extend(common_rows(t,key,cost,'bars'))
            export(split(t,RECENT,SNAP),OUT/('bars_'+key+'_'+cost+'.csv'))
            if cost=='normal':export(t,OUT/('full_'+key+'.csv'))
            for cap in [1000,2500,5000,10000,25000,50000,100000]:
                path=schedule(split(a,RECENT,SNAP),cap)
                capital.append(dict(model=key,source='bars',cost=cost,capital=cap,**basic_metrics(path,cap)))
            for period,(begin,end) in list(STAGES.items())[:3]:
                z=split(t,begin,end)
                for field in ['d','source','hour','result']:
                    for value,v in z.groupby(field):
                        detail.append(dict(model=key,cost=cost,period=period,field=field,value=value,**basic_metrics(v)))
    dump(checks,OUT/'frozen_checks.json')
    pd.DataFrame(detail).to_csv(OUT/'diagnostics.csv',index=False)
    pd.DataFrame(capital).to_csv(OUT/'account_sizes.csv',index=False)
    save_table(rows,'performance.csv')
if __name__=='__main__':run()
