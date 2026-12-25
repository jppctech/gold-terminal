"""Finite list chosen using data ending 2022. Only one rule can enter the final test."""
from families import *
from dataclasses import replace
import platform
def named(family,room,sl=300,confirm=12,age=1440,adaptive=False):
    return Params(family=family,first=8,max_age=age,
        stop=Bracket(mode='Adaptive' if adaptive else 'Fixed',stop=sl,room=room),
        detector=Detector(confirm=confirm))
FINALISTS={
    'Hourly swing':named('Swing control','Edge'),
    'Fast hourly swing':named('Swing control','Edge',confirm=9,adaptive=True),
    'Hourly demand and supply':named('Trend and supply','Edge',age=480),
    'Session and hourly edges':named('Bidirectional range','Edge',350),
    'Full zone protection':named('Bidirectional range','Distal',350),
    'Fast wick protection':named('Bidirectional range','Wick',300,confirm=9,age=480)
}
FILES=['protocol.md','refinement.md','selection.md','history.py','market.py','zones.py','simulation.py','discovery.py','families.py','shortlist.py']
def signatures():
    return {k:checksum(Path(__file__).parent/k) for k in FILES}
def scores(t,e):
    dev=basic_metrics(split(t,FIRST,TUNE))
    val=basic_metrics(split(t,TUNE,RECENT))
    vals=basic_metrics(split(e,TUNE,RECENT))
    ds=basic_metrics(split(e,FIRST,TUNE))
    years=[basic_metrics(split(t,sec(f'{year}-01-01'),sec(f'{year+1}-01-01'))) for year in [2023,2024]]
    enough=dev['n']>=70 and val['n']>=25 and val['active']>=22
    robust=enough and min(dev['net'],ds['net'],val['net'],vals['net'])>0 and min(y['net'] for y in years)>0 and val['pf']>=1.10 and val['net']>val['best']
    # Bounded support from development, validation and cost sensitivity. Both validation years matter.
    score=.2*min(dev['z'],3)+.1*min(ds['z'],3)+.3*val['z']+.25*vals['z']+.15*min(y['z'] for y in years)
    result=dict(enough=enough,supported=robust,score=round(score,5),year23=years[0]['net'],year24=years[1]['net'])
    for label,lens in [('dev',dev),('dev_high',ds),('val',val),('val_high',vals)]:
        result.update({label+'_'+k:v for k,v in lens.items()})
    return result
def select(until=RECENT):
    if until not in (TUNE,RECENT):raise ValueError('Refuse to rank on held-out dates')
    m=Market(until=until)
    cache={}
    rows=[]
    for name,p in FINALISTS.items():
        if p.detector not in cache:cache[p.detector]=signals_for(m,p.detector)
        t,e=interpret(m,cache[p.detector],p)
        assert not len(t) or (t.when<until).all()
        row=dict(candidate=name,**scores(t,e))
        for a,label in [(t,'Base'),(e,'Stress')]:
            row[label+'_full_'+str(until)]=hashlib.sha256(a[['when','d','fill','sl','tp','net','out']].to_numpy(dtype='i8').tobytes()).hexdigest()
        rows.append(row)
    tab=pd.DataFrame(rows).sort_values(['supported','enough','score'],ascending=False,kind='stable')
    print(tab['candidate dev_n dev_win dev_pf dev_net dev_high_net val_n val_win val_hit val_pf year23 year24 val_high_net supported score'.split()].round(3).to_string(index=False))
    if until==TUNE:
        tab.to_csv(OUT/'dev_shortlist.csv',index=False)
        dump({k:p.to_dict() for k,p in FINALISTS.items()},OUT/'shortlist.json')
        return
    dev=pd.read_csv(OUT/'dev_shortlist.csv').set_index('candidate')
    for k in FINALISTS:
        for key in ['dev_n','dev_net','dev_high_net','dev_pf']:
            assert dev.loc[k,key]==tab.set_index('candidate').loc[k,key]
    assert json.loads((OUT/'shortlist.json').read_text())=={k:p.to_dict() for k,p in FINALISTS.items()}
    top=tab.iloc[0]
    chosen=FINALISTS[top.candidate]
    lock=dict(selected=top.candidate,validation_pass=bool(top.supported),parameters=chosen.to_dict(),
        legs=unpack_legs(chosen.family),hashes=signatures(),data=checksum(CACHE/'data.json'),
        selection_cut=fmt(RECENT),validation_signature=top['Base_full_'+str(RECENT)],stress_signature=top['Stress_full_'+str(RECENT)])
    lockfile=Path(__file__).parent/'frozen.json'
    if lockfile.exists():
        if json.loads(lockfile.read_text())!=json.loads(json.dumps(lock)):raise ValueError('Lock differs from recorded model')
    else:dump(lock,lockfile)
    tab.to_csv(OUT/'validation.csv',index=False)
    print('Locked',top.candidate,'validated:',bool(top.supported))
def frozen():
    v=json.loads((Path(__file__).parent/'frozen.json').read_text())
    if v['hashes']!=signatures():raise ValueError('A frozen source file changed')
    p=Params.parse(v['parameters'])
    assert v['legs']==[list(z) for z in unpack_legs(p.family)]
    return p,v
if __name__=='__main__':
    import sys
    select(RECENT if '--validate' in sys.argv else TUNE)
