"""Final refinement of the second study, with a single pooled anchor of 120 minutes."""
from screen_retests import *
from dataclasses import replace
from itertools import combinations
def decision(method,n,flags):
    return Rule(n,'Opposing candle','Open',14,stop=Bracket(mode=method,room='Wick'))
def qualified(s,rule,flags):
    if not len(s):return s
    keep=rules_mask(s,rule)
    if 'depth' in flags:keep&=s.penetration>=.5
    if 'delay' in flags:keep&=s.wait>=3
    if 'band' in flags:
        risk=np.full(len(s),rule.stop.stop)
        if rule.stop.mode=='Adaptive':risk=np.clip(qceil(s.H1_atr.fillna(0).to_numpy()/2,5),rule.stop.stop,rule.stop.max_stop)
        keep&=(s.m1atr>=risk*.25)&(s.m1atr<=risk*.40)
    return s[keep].reset_index(drop=True)
def run(m,z,r,flags,costs=NORMAL,capital=10000):
    return schedule(bar_orders(m,qualified(z,r,flags),r.stop,costs),capital)
def refine():
    m=Market(until=TUNE)
    result=[]
    for n in [60,120,180,240]:
        if n in LOOKBACKS:s=pd.read_parquet(CACHE/f'second_{n}.parquet')
        else:
            s=scan(m,Sequence(lookback=n))
            s.to_parquet(CACHE/f'second_{n}.parquet',index=False)
        for method in ['Adaptive','Fixed']:
            for k in range(4):
                for flags in combinations(['depth','delay','band'],k):
                    rule=decision(method,n,flags)
                    t=run(m,s,rule,flags)
                    u=run(m,s,rule,flags,ADVERSE)
                    result.append(dict(n=n,method=method,filters='+'.join(flags) or 'none',**metrics2(t,u)))
    values=robust_rank(pd.DataFrame(result))
    values['group_median']=values.groupby(['method','filters']).score.transform('median')
    values['rank']=.5*values.group_median+.5*values.score
    values['breadth']=values.groupby(['method','filters']).positive.transform('sum')
    values['robust']=values.positive & (values.breadth>=2)
    values['size']=(values.train_n>=65)&(values.check_n>=30)&(values.overall_active>=80)
    values=values.sort_values(['size','robust','positive','rank'],ascending=False,kind='stable')
    values.to_csv(OUT/'refinement_second.csv',index=False)
    centers=values[values.n==120]
    print(centers['method filters overall_n overall_win overall_hit train_expect check_expect overall_high_expect group_median breadth score rank'.split()].round(3).to_string(index=False))
    return centers.iloc[0]
if __name__=='__main__':refine()
