"""Development search and reproducible parameter lock. See selection.md before inspecting returns."""
from execution import *
FLOORS=(None,.05,.15)
LOCK=HERE/'frozen.json'
def signature():
    paths=[DATA,RESULT]+[HERE/k for k in ['design.md','selection.md','execution.py','xau_shapes.py','search.py']]
    return {str(p.relative_to(HERE)):sha(p) for p in paths}
def bootstrap_input():
    t,x=read(DATA)
    a,f=load_matches(candidates(t,x))
    return t,x,a,f
def subset(z,side,pattern,floor):
    ok=z.d==side
    if pattern>=0:ok&=z.pattern==pattern
    if floor is not None:ok&=z.expectation>=floor
    return z.loc[ok]
def trial(z):
    tr=schedule(z)
    a,b,full=metrics(split(tr,BEGIN,MID)),metrics(split(tr,MID,VALID)),metrics(tr)
    return dict(n=full['n'],days=full['days'],early_n=a['n'],late_n=b['n'],early=a['net'],late=b['net'],
                net=full['net'],best=full['best'],pf=full['pf'],win=full['win'],hit=full['hit'],daily=full['daily'],
                breach=full['breach'],score=(a['score']+b['score'])/2,dd=full['dd'])
def grid(t,x,a,f):
    assert a.when.max()<VALID
    est=estimate(t,x)
    records=[]
    for idx,(k,tp,q) in enumerate(CONFIG):
        z=chosen(a,f,idx)
        # Spread, stop and target checks are independent of the pattern/expectation screen.
        filled=[bar_fills(t,x,z,fee,est) for fee in FEES.values()]
        for d,offset in [(1,0),(-1,4)]:
            for pattern in [-1,*range(offset,offset+4)]:
                for fi,floor in enumerate(FLOORS):
                    b,c=[trial(subset(data,d,pattern,floor)) for data in filled]
                    enough=b['n']>=100 and b['days']>=75 and min(b['early_n'],b['late_n'])>=25
                    profit=(min(b['early'],b['late'],c['net'],b['net']-b['best'])>0 and b['pf']>=1.10 and max(b['breach'],c['breach'])==0)
                    loc=(d,pattern,KS.index(k),TARGETS.index(tp),PCTS.index(q),fi)
                    records.append(dict(loc=loc,side=d,pattern=pattern,name=NAMES[pattern] if pattern>=0 else 'All',idx=idx,
                        k=k,tp=tp,quant=q,fi=fi,**b,stress_net=c['net'],stress_n=c['n'],stress_pf=c['pf'],stress_dd=c['dd'],
                        adequate=enough,profitable=profit,own=(b['score']+c['score'])/2))
        print('Development cell group',idx+1,'of',len(CONFIG),flush=True)
    lookup={r['loc']:r for r in records}
    for r in records:
        p=r.pop('loc')
        candidates=[]
        for i in range(2,6):
            for shift in [-1,1]:
                alt=p[:i]+(p[i]+shift,)+p[i+1:]
                if alt in lookup:candidates.append(lookup[alt])
        median=float(np.median([c['own'] for c in candidates]))
        good=sum(c['stress_net']>0 for c in candidates)
        r.update(neighbors=len(candidates),positive=good,robust=r['profitable'] and good*2>=len(candidates),rank_score=(r['own']+median)/2)
    return pd.DataFrame(records).sort_values(['adequate','robust','profitable','rank_score','idx','fi','pattern'],ascending=[False]*4+[True]*3,kind='stable')
def choose():
    t,x,a,f=bootstrap_input()
    mask=(a.when<VALID).to_numpy()
    assert not ((a.when[mask]+120)>=VALID).any()
    result=grid(t,x,a[mask].reset_index(drop=True),f[mask])
    assert len(result)==540
    result.to_csv(OUT/'development.csv',index=False)
    lock=dict(hashes=signature(),development_sha256=sha(OUT/'development.csv'),end_exclusive=stamp(VALID),legs=[])
    for d in [1,-1]:
        side=result[result.side==d]
        first=side.iloc[0]
        leg={k:int(first[k]) for k in ['side','pattern','idx','k','tp','quant','fi','neighbors','positive']}
        leg.update(name=first['name'],floor=FLOORS[leg['fi']],passed=bool(first.adequate and first.robust))
        lock['legs'].append(leg)
        print(d,side[['adequate','profitable','robust']].sum().to_dict(),leg)
        print(side[['name','n','early','late','net','pf','stress_net','positive','neighbors','rank_score']].head(3).to_string(index=False))
    doc=json.dumps(lock,indent=2,sort_keys=True)
    if LOCK.exists() and json.loads(LOCK.read_text())!=lock:
        raise ValueError('Incompatible previous lock. Use a fresh output directory to investigate.')
    LOCK.write_text(doc+'\n',encoding='utf-8',newline='\n')
    print('Locked',sha(LOCK))
def locked():
    doc=json.loads(LOCK.read_text())
    assert doc['hashes']==signature() and doc['development_sha256']==sha(OUT/'development.csv')
    return doc['legs']
def signals(a,f,legs,control=False):
    parts=[]
    for l in legs:
        z=chosen(a,f,l['idx'])
        parts.append(subset(z,l['side'],l['pattern'],None if control else l['floor']))
    return pd.concat(parts).sort_values('when',kind='stable').reset_index(drop=True)
if __name__=='__main__':choose()
