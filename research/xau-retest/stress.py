"""Diagnostic robustness checks on all frozen rules. Never promotes a variant.
The one-switch tables are diagnostic and are deliberately not used for selection.
"""
from dataclasses import replace
from evaluate import *
from history import frame
from distribution import admitted
from quotes import tick_orders,tick_schedule,mark_risk
from simulation import Bracket
from market import Market
from zones import Detector
from discovery import base_mask

def nearby(m,key):
    p,_=frozen()
    r,flags,_=get_second()
    c,_=get_third()
    detect,br,_=methods()[key]
    raw=detect(m)
    yield 'reference',0,raw,br
    for direction in [-1,1]:
        yield 'stop in chart cents',direction*25,raw,replace(br,stop=br.stop+direction*25)
        yield 'stop clearance in cents',direction*5,raw,replace(br,buffer=br.buffer+direction*5)
        yield 'minutes to timeout',direction*15,raw,replace(br,max_hold=br.max_hold+direction*15)
        if key=='A':
            d=replace(p.detector,confirm=p.detector.confirm+direction)
            yield 'touch window in minutes',direction,eligible_signals(m,signals_for(m,d),replace(p,detector=d)),br
            d=replace(p.detector,shift=p.detector.shift+direction)
            yield 'structure bars',direction,eligible_signals(m,signals_for(m,d),replace(p,detector=d)),br
            d=replace(p.detector,band=p.detector.band+.02*direction)
            yield 'zone width in H1 ATR',direction*.02,eligible_signals(m,signals_for(m,d),replace(p,detector=d)),br
        if key=='B':
            for label,s in [('minutes in sweep',replace(r,n=r.n+direction*15)),
                            ('touch window in minutes',replace(r,touch=r.touch+direction)),
                            ('reaction close fraction',replace(r,close=r.close+direction*.05))]:
                yield label,(direction*15 if label.startswith('minutes') else direction*.05 if label.startswith('reaction') else direction),qualified(scan(m,s.sequence()),s,flags),br
        if key=='C':
            yield 'M5 departure in H1 ATR',direction*.05,admitted(m,c,move=.35+direction*.05),br
            yield 'value area fraction',direction*.05,admitted(m,c,fraction=.7+direction*.05),br
            yield 'row in H1 ATR',direction*.01,admitted(m,c,row_factor=.05+direction*.01),br
def robustness():
    m=Market(start=sec('2024-01-01'))
    rows=[]
    for key in NAMES:
        for name,step,s,br in nearby(m,key):
            raw=split(s,RECENT,SNAP)
            if name=='reference':
                ref=split(pd.read_parquet(data_name(key)),RECENT,SNAP)
                compare=['when','d','edge','far','touch','signal','wick','known']
                assert ref[compare].reset_index(drop=True).equals(raw[compare].reset_index(drop=True))
            for cost,c in COSTS.items():
                t=schedule(bar_orders(m,raw,br,c))
                row=dict(model=key,source='bars',cost=cost,setting=name,delta=step,**basic_metrics(t))
                if name=='reference':assert row['net']==basic_metrics(split(read_book(key,'bars',cost),RECENT,SNAP))['net']
                rows.append(row)
    tab=pd.DataFrame(rows)
    tab.to_csv(OUT/'diagnostic_changes.csv',index=False)
    print('Neighbor P/L, unchanged rules only in decision',flush=True)
    print(tab[tab.setting!='reference'].groupby(['model','cost']).net.agg(['min','max','median',lambda s:(s>0).sum()]))
    return tab

def event_windows(orders,dates,capital,span=60):
    """Overlapping starts, reset to zero on each and include intratrade adverse excursion."""
    results=[]
    initial=int(capital*100)
    for j in range(len(dates)-span+1):
        start=dates[j];last=dates[j+span-1]
        count=0;opening=balance=initial;blocked=0;day=-1;status='No target'
        for v in orders:
            if v.when<start:continue
            if v.when>=last+DAY:break
            if v.enter<blocked:continue
            if v.when//DAY!=day:opening=balance;day=v.when//DAY;count=0
            budget=min(opening,initial)*4//100
            if count>=2 or opening-balance+v.risk+250>=budget:continue
            if balance+v.adverse<=opening-budget:
                status='Daily';break
            if balance+v.adverse<=initial*.90:
                status='Total';break
            balance+=v.net;count+=1;blocked=v.exit+1800000
            if balance>=initial*1.08:
                status='Target';break
        results.append(status)
    n=len(results)
    return dict(spans=n,target=results.count('Target'),daily=results.count('Daily'),total=results.count('Total'),neither=results.count('No target'))
def plans():
    rows=[];years=[];months=[]
    for key,(_,br,_) in methods().items():
        for source in ['bars','ticks']:
            begin=RECENT if source=='bars' else QUOTED
            dates=frame('D1')['time']
            dates=dates[(dates>=begin)&(dates<SNAP)]
            for cost,c in COSTS.items():
                if source=='bars':
                    if 'm' not in locals():m=Market()
                    raw=split(pd.read_parquet(data_name(key)),begin,SNAP)
                    z=bar_orders(m,raw,br,c)
                    z['enter']=z.when*1000;z['exit']=z.out*1000
                else:
                    z=pd.read_parquet(CACHE/f'tick_opportunities_{key}_{cost}.parquet')
                    z['enter']=z.entry_ms;z['exit']=z.exit_ms
                z=z[z.eligible].sort_values(['when','known'],ascending=[True,False],kind='stable')
                z=z[z.groupby('when').d.transform('nunique')==1].drop_duplicates('when',keep='first')
                entries=list(z['when enter exit risk adverse net'.split()].astype('i8').itertuples())
                for capital in [1000,2500,5000,10000,25000,50000,100000]:
                    w=event_windows(entries,dates,capital)
                    rows.append(dict(model=key,source=source,cost=cost,capital=capital,sessions=len(dates),**w))
                t=read_book(key,source,cost)
                for yr in range(2004 if source=='bars' else 2025,2027):
                    u=split(t,sec(str(yr)+'-01-01'),sec(str(yr+1)+'-01-01'))
                    years.append(dict(model=key,source=source,cost=cost,year=yr,**basic_metrics(u)))
                t=split(t,begin,SNAP)
                for month in pd.period_range(ymd(begin),ymd(SNAP-1),freq='M'):
                    v=t.loc[pd.to_datetime(t.when,unit='s').dt.to_period('M')==month]
                    months.append(dict(model=key,source=source,cost=cost,month=str(month),**basic_metrics(v)))
    table=pd.DataFrame(rows)
    table.to_csv(OUT/'illustrative_windows.csv',index=False)
    print(table[(table.capital==10000)&(table.cost=='normal')].to_string(index=False))
    pd.DataFrame(years).to_csv(OUT/'years.csv',index=False)
    pd.DataFrame(months).to_csv(OUT/'months.csv',index=False)
if __name__=='__main__':robustness();plans()
