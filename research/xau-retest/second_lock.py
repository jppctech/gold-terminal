"""Freeze and validate one retest rule without inspecting the post-2024 results."""
from shortlist import frozen,signatures
from liquidity import *
from pathlib import Path
OTHER=['second_protocol.md','reclaim.py','screen_retests.py','liquidity.py','learn_retests.py','second_lock.py']
def manifest():return {k:checksum(Path(__file__).parent/k) for k in OTHER}|signatures()
def get_second():
    lock=json.loads((Path(__file__).parent/'sequence.json').read_text())
    if lock['hashes']!=manifest():raise RuntimeError('Changed specification')
    return Rule.parse(lock['rule']),tuple(lock['filters']),lock
def select():
    frozen()
    df=pd.read_csv(OUT/'refinement_second.csv')
    top=df[df.n==120].iloc[0]
    flags=top.filters.split('+')
    rule=decision(top.method,120,flags)
    path=Path(__file__).parent/'sequence.json'
    settings=dict(rule=asdict(rule),filters=flags,neighbor_support=int(top.breadth),development_pass=bool(top.robust),hashes=manifest())
    if path.exists():
        if settings!=json.loads(path.read_text()):raise RuntimeError('Refusing to change locked retest')
    else:dump(settings,path)
    m=Market(until=RECENT)
    t=scan(m,rule.sequence())
    a=run(m,t,rule,flags)
    b=run(m,t,rule,flags,ADVERSE)
    assert basic_metrics(split(a,FIRST,TUNE))['net']==top.overall_net
    assert basic_metrics(split(b,FIRST,TUNE))['net']==top.overall_high_net
    rows=[];checks={}
    for name,c in [('normal',a),('adverse',b)]:
        for begin,end,stage in [(FIRST,TUNE,'dev'),(TUNE,RECENT,'validation'),(TUNE,sec('2024-01-01'),'2023'),(sec('2024-01-01'),RECENT,'2024')]:
            z=split(c,begin,end)
            rows.append(dict(cost=name,period=stage,**basic_metrics(z)))
        checks[name]=hashlib.sha256(c[['when','d','fill','sl','tp','net','out']].to_numpy(dtype='i8').tobytes()).hexdigest()
    table=pd.DataFrame(rows)
    print(table['period cost n active hit win pf net dd daily streak time'.split()].round(3).to_string(index=False))
    table.to_csv(OUT/'second_selection.csv',index=False)
    dump(checks,OUT/'second_check.json')
if __name__=='__main__':select()
