"""XAUUSD direction from closed bars and timed M1 opportunities.
All references are strictly causal. A time t is a proposed entry at that minute's open.
"""
from dataclasses import dataclass,asdict,replace
import itertools
from market import *
from simulation import NORMAL,ADVERSE,Bracket,bar_orders,basic_metrics,schedule,split,interval,export
from history import ROOT
from pathlib import Path
from hashlib import sha256

STATES=['Fast','Core','Macro','Majority']
HORIZONS=['M15','H1','H4','D1']
PULSES=['Pullback','Snapback','Average','Impulse','Coil','Failed extension','Opening','Reset']
CLOCKS={'Early':(120,480),'Europe':(480,840),'Afternoon':(840,1200),'Turn':(1015,1065),'Day':(120,1200)}
def vote(x,n=3):
    slope=x.e20-lag(x.e20,n)
    return np.where((x.c>x.e20)&(slope>0),1,np.where((x.c<x.e20)&(slope<0),-1,0)).astype('i1')
def votes(m,t,n=3):
    a={}
    ok=np.ones(len(t),dtype=bool)
    for k in HORIZONS:
        b=getattr(m,k)
        j=b.ix(t)
        ok&=(j>=50)&((t-b.t[j])<=max(2*b.step+3600,4*DAY if k=='D1' else 3*3600))
        a[k]=vote(b,n)[j]
        if k=='H1':a['H1_atr']=b.atr[j]
    for k,x,y in [('Fast','M15','H1'),('Core','H1','H4'),('Macro','H4','D1')]:
        a[k]=np.where(a[x]==a[y],a[x],0).astype('i1')
    up=sum((a[k]==1).astype('i1') for k in HORIZONS)
    down=sum((a[k]==-1).astype('i1') for k in HORIZONS)
    a['Majority']=np.where(up>=3,1,np.where(down>=3,-1,0)).astype('i1')
    a['good']=ok
    return a
def math_at(m,n=3):
    a=m.M1
    j=np.arange(62,len(a),dtype='i4')
    q=j-1
    ok=(a.t[j]-a.t[j-60]==3600)&(a.t[j]>=m.start)&(a.t[j]<m.until)&(a.base_spread[j]<=50)&(a.base_spread[j]>=0)
    ok&=(a.t[j]%DAY>=7200)&(a.t[j]%DAY<72000)&(a.atr[q]>0)
    j=j[ok]
    x=votes(m,a.t[j],n)
    ok=x['good']&(x['H1_atr']>=300)
    j=j[ok];q=j-1
    out={k:v[ok] for k,v in x.items()}
    t=a.t[j]
    s=np.sign(a.c[q]-a.o[q]).astype('i4')
    v=a.atr[q-1]
    wick=np.where(s>0,a.h[q]-a.c[q],a.c[q]-a.l[q])
    move=s*(a.c[q]-a.o[q])
    strong=(move>=.25*v)&(wick<=.30*(a.h[q]-a.l[q]))
    def extreme(count,before=1):
        return np.where(s>0,rolling(a.h,count,'max',before)[q],rolling(a.l,count,'min',before)[q])
    def floor(count,before=1):
        return np.where(s>0,rolling(a.l,count,'min',before)[q],rolling(a.h,count,'max',before)[q])
    hi3=extreme(3);hi15=extreme(15)
    hi5=extreme(5)
    lo15=floor(15)
    through=s*(a.c[q]-hi3)>0
    dip=s*(a.c[q-1]-a.c[q-11])
    avg=rolling(a.c,45,'mean',1)
    pre=avg[q]
    swing=s*(a.c[q]-pre)
    sweeplow=np.where(s>0,a.l[q],a.h[q])
    trigger=strong&through
    # A down-leg toward the longer trend, followed by a one-minute expansion.
    out['Pullback']=trigger&(dip<=-1.5*v)&(move<=2.5*v)
    out['Snapback']=strong&(s*(sweeplow-lo15)<0)&(s*(a.c[q]-lo15)>0)&(dip<=-.5*v)
    out['Average']=trigger&(swing>0)&(s*(a.c[q-1]-avg[q-1])<=0)
    out['Impulse']=strong&(s*(a.c[q]-hi15)>0)&(move>=1.25*v)&(move<=4*v)
    out['Coil']=trigger&(s*(a.c[q]-hi5)>0)&(abs(hi15-lo15)<3.5*v)
    out['Failed extension']=trigger&(dip<=-2*v)&(swing<=-.5*v)
    out['Opening']=strong&(s*(a.c[q]-hi5)>0)&(s*(a.c[q]-a.o[q-4])>=1.25*v)
    out['Reset']=strong&(s*(a.c[q]-a.c[q-1])>=.30*v)&(s*(a.c[q-1]-a.o[q-1])<0)
    out.update(j=j,when=t,minute=(t%DAY//60).astype('i4'),d=s.astype('i1'),spread=a.base_spread[j],
        m1atr=a.atr[q],signal_bid=a.c[q],prior=hi3.astype('i4'),edge=hi3.astype('i4'),far=lo15.astype('i4'),
        wick=sweeplow,known=t-60,signal=t-60,formed=t-4*60,touch=t-60,
        thrust=move/v,delta=dip/v,distance=swing/v)
    return pd.DataFrame(out)

@dataclass(frozen=True)
class Direction:
    state:str
    pulse:str
    session:str
    bracket:str
    relation:str='Join'
    atr:int=300
    slope:int=3
    offset:int=0
    clock_end:int=0
    wait:int=0
    def stop_rule(self):
        return {'Tight':Bracket(stop=300), 'Fixed':Bracket(stop=450),
            'Scaled':Bracket(mode='Adaptive',stop=300,max_stop=1200)}[self.bracket]
    def start(self):return max(120,CLOCKS[self.session][0]+self.offset)
    def end(self):return min(1200,CLOCKS[self.session][1]+self.clock_end)
def setup_mask(tab,p):
    mask=(tab.minute>=p.start())&(tab.minute<p.end())&(tab.H1_atr>=p.atr)
    sign=tab[p.state].to_numpy()
    if p.relation=='Join':a=(sign==tab.d.to_numpy())
    elif p.relation=='Fade':a=(sign==-tab.d.to_numpy())
    elif p.relation=='Alone':a=(tab.d.to_numpy()!=0)
    else:raise ValueError('Unknown direction policy')
    return mask & a & tab[p.pulse]
def raw_signals(m,p,tab=None):
    tab=math_at(m,p.slope) if tab is None else tab
    sub=tab.loc[setup_mask(tab,p)].copy()
    if not len(sub):return sub
    # Ignore repeated triggers after first of the window to avoid re-fitting a morning low.
    sub=sub.loc[~(sub.when//DAY).duplicated()].reset_index(drop=True)
    if p.wait:
        a=m.M1
        j=np.minimum(sub.j.to_numpy()+p.wait,len(a)-1)
        ok=(a.t[j]==sub.when.to_numpy()+p.wait*60)&(a.t[j]%DAY<p.end()*60)&(a.base_spread[j]<=50)
        sub['j']=j;sub['when']=a.t[j];sub['spread']=a.base_spread[j]
        sub=sub[ok].reset_index(drop=True)
    sub['source']=p.state;sub['trigger']=p.pulse
    return sub
def simulate(m,p,cost=NORMAL,tab=None):
    z=raw_signals(m,p,tab)
    return schedule(bar_orders(m,z,p.stop_rule(),cost))
ERAS={'early':(FIRST,sec('2017')),'middle':(sec('2017'),sec('2021')),'late':(sec('2021'),TUNE),'dev':(FIRST,TUNE)}
def stats(t,u,folds=ERAS):
    ans={}
    for label,(a,b) in folds.items():
        z=basic_metrics(split(t,a,b));s=basic_metrics(split(u,a,b))
        ans.update({label+'_'+k:z[k] for k in ['n','active','win','hit','expect','net','pf','z','best','dd','daily','breach']})
        ans.update({label+'_high_'+k:s[k] for k in ['n','net','z','expect','pf']})
    return ans
def classify(tbl):
    tbl=tbl.copy()
    tbl['enough']=(tbl.dev_n>=150)&(tbl.middle_n>=30)&(tbl.late_n>=30)
    tbl['positive']=(tbl.early_net>0)&(tbl.middle_net>0)&(tbl.late_net>0)&(tbl.dev_high_net>0)&(tbl.dev_net>tbl.dev_best)
    tbl['score']=sum(tbl[a+'_'+b] for a in ['early','middle','late'] for b in ['z','high_z'])/6
    tbl['group']=tbl.groupby(['pulse','session','relation']).score.transform('median')
    tbl['rank']=.5*tbl.score+.5*tbl.group
    return tbl.sort_values(['enough','positive','rank'],ascending=False,kind='stable')
def development():
    m=Market(until=TUNE)
    tab=math_at(m)
    tab.to_parquet(CACHE/'trend_pulses.parquet',index=False)
    print('Usable M1 minutes',len(tab),'pulses',tab[PULSES].sum().to_dict(),flush=True)
    rows=[]
    # Each event table is reduced to the first window signal per day before any execution filter.
    for pulse in PULSES:
        z=tab[tab[pulse]].reset_index(drop=True)
        candidates={}
        for session,state,side in itertools.product(CLOCKS,STATES,['Join','Fade']):
            p=Direction(state,pulse,session,'Scaled',side)
            s=raw_signals(m,p,z)
            candidates[(session,state,side)]=s
        combined=pd.concat(candidates.values(),ignore_index=True).drop_duplicates('j').sort_values('when').reset_index(drop=True)
        for br in ['Fixed','Scaled']:
            b=replace(p,bracket=br).stop_rule()
            t=bar_orders(m,combined,b).set_index('j',drop=False)
            u=bar_orders(m,combined,b,ADVERSE).set_index('j',drop=False)
            for (session,state,side),s in candidates.items():
                p=Direction(state,pulse,session,br,side)
                a=schedule(t.loc[s.j]);e=schedule(u.loc[s.j])
                r=asdict(p)|stats(a,e)
                r['id']=sha256(a[['when','d','sl','tp']].to_numpy(dtype='i8').tobytes()).hexdigest()[:18]
                rows.append(r)
        print(pulse,len(combined),flush=True)
    table=classify(pd.DataFrame(rows))
    table.to_csv(OUT/'trend_screen.csv',index=False)
    print('cells',len(table),table.id.nunique(),table.enough.sum(),(table.enough&table.positive).sum())
    print(table['state pulse session relation bracket dev_n dev_win early_net middle_net late_net dev_high_net dev_pf rank'.split()].head(14).round(2).to_string(index=False))
if __name__=='__main__':development()
