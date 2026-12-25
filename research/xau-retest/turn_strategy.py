"""Frozen-candidate implementation of the two-window XAUUSD M1 run and reversal."""
from dataclasses import dataclass,asdict,replace
from reversal import *
import json
from history import ROOT
from distribution import sign

@dataclass(frozen=True)
class Policy:
    method:str='Scaled'
    early:float=3.
    late:float=1.5
    early_votes:int=2
    trend_lag:int=3
    start:int=120
    midday:int=840
    late_open:int=990
    late_close:int=1080
    floor:int=300
    scale_max:int=1200
    def bracket(self,slot):
        if self.method=='Fixed':return Bracket(stop=450)
        if self.method in ('Scaled','Hybrid'):
            base=450 if self.method=='Hybrid' and slot=='Late' else 300
            return Bracket(mode='Adaptive',stop=base,max_stop=self.scale_max)
        raise ValueError('Bad bracket')
    def calculate(self,m):
        tab=math_at(m,self.trend_lag)
        return enrich(m,tab.loc[tab.Snapback].reset_index(drop=True))
    def candidates(self,m,tab=None,*,align=True):
        if tab is None:tab=self.calculate(m)
        if not len(tab):return tab.copy()
        t=tab[tab.Snapback].copy()
        h=t.minute
        # In a sharp rise, a red signal proposes a short. Negative d is the direction of the preceding move.
        t['checks']=(t.Fast==-t.d).astype('i4')+(t.Core==-t.d).astype('i4')+(t.H1_stretch>=1.5).astype('i4')
        early=(h>=self.start)&(h<self.midday)&(t.exc180>=self.early)&(t.near180<=.05)&t.clean180
        late=(h>=self.late_open)&(h<self.late_close)&(t.exc15>=self.late)&(t.near15<=.05)&t.clean15
        if align:
            early&=t.checks>=self.early_votes
            late&=(t.Core==-t.d)
        ok=(t.H1_atr>=self.floor)&(t.spread<=50)&(early|late)
        q=t.loc[ok].copy()
        if not len(q):return q
        q['slot']=np.where(early[ok],'Early','Late')
        q['n']=np.where(early[ok],180,15)
        q['excursion']=np.where(early[ok],q.exc180,q.exc15)
        q['limit']=np.where(early[ok],self.early,self.late)
        q['source']=q.slot.map({'Early':'Morning extension','Late':'Afternoon shock'})
        q['trigger']='Failed M1 extreme'
        q['edge']=q.far
        q['far']=q['wick']
        q['formed']=q.when-16*60
        q['known']=q.when-60
        q['touch']=q.when-60
        return q.loc[~q.duplicated(subset=['slot','when'])].reset_index(drop=True)
    def selected(self,m,tab=None,*,align=True):
        s=self.candidates(m,tab,align=align)
        if not len(s):return s
        return s.loc[~s.duplicated(subset=['slot','when'])&~s.assign(session_day=s.when//DAY).duplicated(['session_day','slot'])].reset_index(drop=True)
    def orders(self,m,s,c=NORMAL):
        if not len(s):return s
        parts=[]
        for slot,t in s.groupby('slot'):
            parts.append(bar_orders(m,t,self.bracket(slot),c))
        return pd.concat(parts,ignore_index=True).sort_values('when',kind='stable').reset_index(drop=True)
    def simulate(self,m,t,c=NORMAL,capital=10000):
        return schedule(self.orders(m,self.selected(m,t),c),capital)
def neighbors(p):
    for key,step in [('early',.25),('late',.15),('trend_lag',1),('floor',25),('midday',30),('late_open',10),('late_close',10)]:
        for side in [1,-1]:
            yield key,side*step,replace(p,**{key:getattr(p,key)+side*step})
def path_hashes():
    from profile_test import all_hashes
    return all_hashes()|{k:checksum(ROOT/k) for k in ['trend.py','trend_protocol.md','reversal.py','trend_selection.md','turn_strategy.py','quotes.py','direction_map.py']}
LOCK=ROOT/'direction.json'
def locked():
    result=json.loads(LOCK.read_text())
    if result['hashes']!=path_hashes():raise ValueError('Price, stop or timing source changed')
    return Policy(**result['parameters']),result
def select():
    m=Market(until=TUNE)
    all_t=pd.read_parquet(CACHE/'turns_dev.parquet')
    sub=all_t.loc[all_t.Snapback].copy()
    variants={3:sub}
    for n in (2,4):
        v=votes(m,sub.when.to_numpy(),n)
        q=sub.copy()
        for key in HORIZONS+STATES:q[key]=v[key]
        variants[n]=q
    rows=[]
    for method in ['Fixed','Scaled','Hybrid']:
        pol=Policy(method=method)
        for feature,d,p in [('reference',0,pol),*neighbors(pol)]:
            if feature=='floor' and d<0:
                # The common eligibility from the first screen starts at $3 and may only be tightened.
                continue
            sig=p.selected(m,variants[p.trend_lag])
            a=schedule(p.orders(m,sig));u=schedule(p.orders(m,sig,ADVERSE))
            if (a.when>=TUNE).any():raise ValueError('Post-development minute')
            row=dict(method=method,change=feature,delta=d,**stats(a,u))
            for k in ['Early','Late']:
                row[k+'_net']=round(a.loc[a.slot==k].net.sum()/100,2)
                row[k+'_n']=int((a.slot==k).sum())
            for side in (1,-1):row['long' if side>0 else 'short']=round(a.loc[a.d==side].net.sum()/100,2)
            row['signature']=sign(a);row['high_signature']=sign(u)
            rows.append(row)
    z=pd.DataFrame(rows)
    z['score']=sum(z[a+'_'+b] for a in ['early','middle','late'] for b in ['z','high_z'])/6
    z['stability']=z.groupby('method').score.transform('median')
    z['rank']=.5*z.stability+.5*z.score
    z['stress_ok']=z.dev_high_net>0
    z['peers']=z.groupby('method').stress_ok.transform('sum')-z.stress_ok.astype('i4')
    z['gate']=(z.peers>=7)&(z.Early_net>0)&(z.Late_net>0)&z.stress_ok&(z.early_net>0)&(z.middle_net>0)&(z.late_net>0)
    primary=z[z.change=='reference'].sort_values(['gate','rank'],ascending=False,kind='stable')
    z.to_csv(OUT/'turn_sensitivity.csv',index=False)
    print(primary['method dev_n dev_win dev_hit dev_net dev_pf dev_high_net Early_net Late_net long short early_net middle_net late_net peers rank gate'.split()].round(3).to_string(index=False))
    v=primary.iloc[0]
    p=Policy(method=v.method)
    lock=dict(parameters=asdict(p),hashes=path_hashes(),neighbours_passing=int(v.peers),development_pass=bool(v.gate),normal=v.signature,adverse=v.high_signature)
    if LOCK.exists():
        if lock!=json.loads(LOCK.read_text()):raise ValueError('Specification already fixed')
    else:dump(lock,LOCK)
def validate():
    p,lock=locked()
    m=Market(until=RECENT)
    s=p.selected(m)
    results=[]
    checks={}
    for mode,c in [('normal',NORMAL),('adverse',ADVERSE)]:
        t=schedule(p.orders(m,s,c))
        if sign(split(t,FIRST,TUNE))!=lock[mode]:raise ValueError('Development results changed')
        for label,lo,hi in [('dev',FIRST,TUNE),('2023',TUNE,sec('2024')),('2024',sec('2024'),RECENT),('validation',TUNE,RECENT)]:
            results.append(dict(cost=mode,period=label,**basic_metrics(split(t,lo,hi))))
        checks[mode]=sign(t)
    v=results[3]
    checks['validation_pass']=bool(min(results[1]['net'],results[2]['net'],results[7]['net'])>0 and v['n']>=40 and v['active']>=30 and v['pf']>=1.1 and v['net']>v['best'])
    print('Validation pass',checks['validation_pass'])
    tab=pd.DataFrame(results)
    print(tab['cost period n active win hit net pf dd daily'.split()].round(3).to_string(index=False))
    dump(checks,OUT/'direction_checks.json')
    tab.to_csv(OUT/'direction_selection.csv',index=False)
if __name__=='__main__':
    import sys
    if '--validate' in sys.argv:validate()
    else:select()
