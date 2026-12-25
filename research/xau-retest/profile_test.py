"""Lock a third experimental hypothesis. Historical scoring stops before 2025."""
from distribution import *
from shortlist import frozen
from second_lock import manifest

HERE=Path(__file__).resolve().parent
LOCK=HERE/'value.json'
def all_hashes():
    return manifest()|{k:checksum(HERE/k) for k in ['distribution.py','profile_protocol.md','profile_test.py']}
def get_third():
    conf=json.loads(LOCK.read_text())
    if conf['hashes']!=all_hashes():raise ValueError('Changed specification for C')
    return ValueRule(**conf['rule']),conf
def screen():
    m=Market(until=TUNE)
    rows=[]
    for act,window in product(GRID['activity'],GRID['window']):
        area=areas(m,act,window)
        for case in GRID['case']:
            x=opportunities(m,act,window,case,area)
            print(act,window,case,len(area),len(x),flush=True)
            for trigger,bias,stop,hour in product(*list(GRID.values())[3:]):
                rule=ValueRule(act,window,case,trigger,bias,stop,hour)
                raw=choose(x,rule)
                a=run(m,rule,NORMAL,raw);b=run(m,rule,ADVERSE,raw)
                assert (a.when<TUNE).all() and (b.when<TUNE).all()
                info=summary(a,b)
                cols=[k for k in info if k.split('_')[-1] in ['n','active','net','win','hit','pf','z','best','dd','daily','stressnet','stressn','stressz']]
                row=asdict(rule)|{k:info[k] for k in cols}
                row['sample']=info['all_n']>=120 and info['all_active']>=100 and info['mid_n']>=20 and info['late_n']>=20
                row['gates']=all(info[k]>0 for k in ['old_net','mid_net','late_net','mid_stressnet','late_stressnet','all_stressnet']) and info['all_net']>info['all_best']
                row['score']=np.mean([info[f+'_'+c] for f in ['old','mid','late'] for c in ['z','stressz']])
                row['dev_check']=sign(a);row['high_check']=sign(b)
                rows.append(row)
    tab=pd.DataFrame(rows)
    assert len(tab)==128
    x=tab[list(GRID)].to_numpy()
    peers=(x[None,:,:]!=x[:,None,:]).sum(axis=2)==1
    assert (peers.sum(axis=1)==7).all()
    tab['breadth']=peers@(tab['sample']&tab['gates']).to_numpy(dtype='i4')
    tab['support']=(tab.breadth>=2)&tab['gates']&tab['sample']
    tab['rank']=.5*(tab.score+peers@tab.score.to_numpy()/7)
    tab=tab.sort_values(['sample','support','gates','rank'],ascending=False,kind='stable')
    tab.to_csv(OUT/'profile_screen.csv',index=False)
    print(tab[list(GRID)+['all_n','old_net','mid_net','late_net','all_stressnet','breadth','rank','support']].head(8).round(3).to_string(index=False))
    print(tab[['sample','gates','support']].sum())
    return tab
def validate():
    frozen()
    df=pd.read_csv(OUT/'profile_screen.csv')
    row=df.iloc[0]
    r=ValueRule(**{k:row[k] for k in GRID})
    print(r,flush=True)
    m=Market(until=RECENT)
    raw=admitted(m,r)
    a=run(m,r,NORMAL,raw);b=run(m,r,ADVERSE,raw)
    assert (a.when<RECENT).all() and (b.when<RECENT).all()
    assert sign(split(a,FIRST,TUNE))==row.dev_check and sign(split(b,FIRST,TUNE))==row.high_check
    checks=[]
    for cost,t in [('normal',a),('adverse',b)]:
        for label,lo,hi in [('dev',FIRST,TUNE),('validation',TUNE,RECENT),('2023',TUNE,sec('2024-01-01')),('2024',sec('2024-01-01'),RECENT)]:
            checks.append(dict(cost=cost,period=label,**basic_metrics(split(t,lo,hi))))
    tab=pd.DataFrame(checks)
    tab.to_csv(OUT/'profile_selection.csv',index=False)
    print(tab['period cost n active hit win pf net dd daily streak time'.split()].round(3).to_string(index=False))
    s=checks[1]
    ok=bool(s['n']>=40 and s['active']>=30 and s['pf']>=1.10 and s['net']>s['best'] and all(checks[i]['net']>0 for i in (2,3,5)))
    lock=dict(rule=asdict(r),neighbor_support=int(row.breadth),development_pass=bool(row.support),validation_pass=ok,
        validation_signature=sign(a),stress_signature=sign(b),hashes=all_hashes())
    if LOCK.exists():
        if lock!=json.loads(LOCK.read_text()):raise ValueError('Refusing to change rule')
    else:dump(lock,LOCK)
    print('C passes development and validation',row.support and ok)
if __name__=='__main__':
    import sys
    if '--validate' in sys.argv:validate()
    else:screen()
