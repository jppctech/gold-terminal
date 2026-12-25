"""Development and validation, locked without executing any holdout trades."""
from engine import *
import hashlib,json
def digest():
    return hashlib.sha256(b''.join((BASE/p).read_bytes() for p in ['protocol.md','signals.py','engine.py','select_model.py'])).hexdigest()
def prepared(m,until):
    for name,mode,j,s in candidates(until):
        ok=(m.s[j]<=50)&(m.tm[j]<until)
        yield name,mode,j[ok],s[ok]
def trade_windows(m,until,rule):
    for name,mode,j,s in prepared(m,until):
        if name==rule['family'] and mode==rule['mode']:
            ok=(m.tm[j]%86400>=rule['hour']*3600)
            return j[ok],s[ok]
    raise RuntimeError('Unknown setup')
def select():
    m=Market()
    out=[]
    for name,mode,j,s in prepared(m,TEST):
        # Common signal set across cost assumptions. A fixed cap is fitted to the base quote.
        for sl,tp in BRACKETS:
            b=paths(m,j,s,sl,tp,BASELINE)
            stress=paths(m,j,s,sl,tp,STRESS)
            for hour in [2,14]:
                rule=dict(family=name,mode=mode,hour=hour,sl=sl,tp=tp)
                a=b[b.entry%86400>=hour*3600]
                c=stress[stress.entry%86400>=hour*3600]
                dev=book(a,end=VALID)
                val=book(a,start=VALID,end=TEST)
                val_stress=book(c,start=VALID,end=TEST)
                dev_stress=book(c,end=VALID)
                positive=sum(val[(val.entry>=epoch(y))&(val.entry<epoch(y+1))].net.sum()>0 for y in range(2021,2025))
                record={**rule,'positive_years':positive}
                for label,bag in [('dev',dev),('val',val),('stress',val_stress),('devstress',dev_stress)]:
                    record.update({label+'_'+k:v for k,v in metrics(bag).items()})
                out.append(record)
        print('scored',name,mode,len(j),flush=True)
    df=pd.DataFrame(out)
    # Identical London windows are one experiment, even where labels differ.
    subset=['family','mode','tp','dev_n','dev_profit','val_n','val_profit','stress_profit','devstress_profit']
    df=df.drop_duplicates(subset)
    group=df.groupby(['family','mode','hour'])
    df['neighbor_score']=group.val_z.transform('median')
    df['score']=(.26*df.dev_z+.26*df.val_z+.20*df.stress_z+.12*df.devstress_z+
                 .16*df.neighbor_score+.12*(df.positive_years-2)).round(4)
    df['sample']=(df.dev_n>=120)&(df.val_n>=80)&(df.val_signal_days>=60)
    df['eligible']=df['sample']&(df.dev_profit>0)&(df.val_profit>0)&(df.stress_profit>0)&(df.positive_years>=3)&(df.neighbor_score>0)
    df=df.sort_values(['eligible','sample','score'],ascending=False,kind='stable')
    df.to_csv(OUT/'comparison.csv',index=False)
    top=df.iloc[0]
    lock={k:top[k] for k in ['family','mode']}
    lock.update({k:int(top[k]) for k in ['hour','sl','tp']})
    lock.update(eligible=bool(top.eligible),count=len(df),passed=int(df.eligible.sum()),sha=digest())
    print(lock)
    print(df[['family','mode','hour','sl','dev_n','dev_avg','val_n','val_win','val_avg','stress_avg','positive_years','score']].head(12).to_string(index=False))
    path=OUT/'locked.json'
    if path.exists() and json.loads(path.read_text())!=lock:raise RuntimeError('Existing lock differs, do not replace')
    path.write_text(json.dumps(lock,indent=2))
if __name__=='__main__':select()
