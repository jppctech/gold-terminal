"""Initial specification. This module can only score pre-2023 positions."""
from zones import *
from simulation import *
from pathlib import Path
from itertools import product
import time, hashlib
FOLDS={'old':(FIRST,sec('2017-01-01')),'mid':(sec('2017-01-01'),sec('2021-01-01')),
       'late':(sec('2021-01-01'),TUNE),'all':(FIRST,TUNE)}
def base_mask(s,hour=2,atr=400,finish=19):
    return s.good & s.hour.between(hour,finish-1) & (s.H1_atr>=atr) & s.spread.between(0,50)
def trend_mask(s,regime):
    if regime=='Open':return np.ones(len(s),dtype=bool)
    if regime=='H1':return (s.H1_trend>0)&(s.H1_slope>0)
    if regime=='H4':return (s.H4_bias>0)&(s.H4_slope>0)
    if regime=='Stretch':return (s.M15_range<-.20)&(s.H1_bias<0)
    raise ValueError(regime)
def first_screen(m):
    started=time.perf_counter()
    data=[]
    for file in sorted((CACHE/'dev').glob('*.parquet')):
        src=file.stem
        s=pd.read_parquet(file)
        assert (s.when<TUNE).all()
        s=s[base_mask(s)].reset_index(drop=True)
        if s.empty:continue
        output=CACHE/'pre'
        output.mkdir(exist_ok=True)
        for method in ['Fixed','Structure']:
            br=Bracket(mode=method)
            normal=bar_orders(m,s,br)
            stressed=bar_orders(m,s,br,ADVERSE)
            normal.to_parquet(output/f'{src} {method}.parquet',index=False,compression='zstd')
            control=['eligible','sl','tp','risk','planned','fill','out','net','closed','result','adverse','favorable','overnight','gap','ambiguous']
            stressed[control].to_parquet(output/f'{src} {method} stress.parquet',index=False,compression='zstd')
            for trig,trend,hour in product(CONFIRMS,['Open','H1','H4','Stretch'],[2,14]):
                use=(s.trigger==trig)&(s.hour>=hour)&trend_mask(s,trend)
                t=schedule(normal[use])
                bad=schedule(stressed[use])
                r=dict(source=src,trigger=trig,trend=trend,hour=hour,stop=method)
                # Retain unidentifiable and sparse cells in the full comparison.
                r['case']=hashlib.sha256(t[['when','d','sl','tp']].to_numpy().tobytes()+bad[['when','d','sl','tp']].to_numpy().tobytes()).hexdigest()[:24]
                for k,(a,b) in FOLDS.items():
                    freq=basic_metrics(split(t,a,b))
                    r.update({k+'_'+v:freq[v] for v in ['n','active','win','hit','net','expect','R','z','pf','dd','daily','streak','breach']})
                    stress=basic_metrics(split(bad,a,b))
                    r[k+'_stress']=stress['expect']
                    r[k+'_stress_net']=stress['net']
                    r[k+'_stress_z']=stress['z']
                data.append(r)
        print(src,len(s),len(data),round(time.perf_counter()-started,1),flush=True)
    table=pd.DataFrame(data)
    table['sample']=(table.all_n>=100)&(table.all_active>=80)&(table.late_n>=25)&(table.mid_n>=15)
    table['consistent']=(table.mid_net>0)&(table.late_net>0)&(table.all_net>0)&(table.all_stress_net>0)
    table['score']=(.25*table.all_z+.20*table.all_stress_z+.15*table.mid_z+.20*table.late_z+.20*table.late_stress_z).round(5)
    table['unique']=~table.case.duplicated()
    return table.sort_values(['sample','consistent','score'],ascending=False,kind='stable')
if __name__=='__main__':
    result=first_screen(Market(until=TUNE))
    result.to_csv(OUT/'initial_screen.csv',index=False)
    t=result[result.unique & result['sample']]
    print('cells, unique, sample, consistent',len(result),int(result.unique.sum()),len(t),int(t.consistent.sum()))
    keys='source trigger trend hour stop all_n all_win all_hit all_expect all_stress mid_net late_n late_expect late_stress score'.split()
    print(t[keys].head(15).round(2).to_string(index=False))
