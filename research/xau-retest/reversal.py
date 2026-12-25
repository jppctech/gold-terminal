"""A post-extension turn with a volatility-normalized impulse and completed M1 confirmation."""
from trend import *
from dataclasses import fields
def enrich(m,t):
    if not len(t):return t
    a=m.M1
    s=t.copy()
    j=s.j.to_numpy();d=s.d.to_numpy();q=j-1
    # Price extension is measured to the most adverse of the prior and current five minutes.
    extreme=np.where(d>0,rolling(a.l,6,'min')[q],rolling(a.h,6,'max')[q])
    s['extreme']=extreme.astype('i4')
    s['recovery']=d*(a.c[q]-extreme)/s.H1_atr
    s['low_price']=np.where(d>0,extreme,np.nan)
    s['gap_to_mean']=-d*(a.c[q]-rolling(a.c,60,'mean')[q])/s.H1_atr
    for n in [15,60,180]:
        h=rolling(a.h,n,'max')[q-1];l=rolling(a.l,n,'min')[q-1]
        prior=np.where(d>0,h,l)
        s['exc'+str(n)]=d*(prior-extreme)/s.H1_atr
        s['near'+str(n)]=d*(extreme-np.where(d>0,l,h))/s.H1_atr
        s['move'+str(n)]=d*(a.c[q-n]-extreme)/s.H1_atr
        s['clean'+str(n)]=a.t[q]-a.t[q-n]==60*n
    for k in HORIZONS:
        b=getattr(m,k);i=b.ix(a.t[j])
        s[k+'_stretch']=-d*(extreme-b.e20[i])/b.atr[i]
    return s
PIVOTS=['First turn','Break three','Engulf','Pause','Trap']
def pivots(m,tab):
    a=m.M1
    t=tab[tab.d!=0].copy()
    j=t.j.to_numpy();d=t.d.to_numpy();q=j-1
    o=a.o[q];c=a.c[q]
    wick=np.where(d>0,a.h[q]-c,c-a.l[q])
    body=d*(c-o)
    v=a.atr[q-1]
    high=np.where(d>0,a.h[q-1],a.l[q-1])
    strong=(wick<=.33*(a.h[q]-a.l[q]))&(body>=.2*v)&(body<=2.5*v)
    t['First turn']=strong&(d*(a.c[q-1]-a.o[q-1])<0)
    t['Break three']=strong&(d*(c-t.prior.to_numpy())>0)
    t['Engulf']=strong&(d*(a.c[q-1]-a.o[q-1])<0)&(d*(c-high)>0)
    t['Pause']=strong&(abs(a.c[q-1]-a.o[q-1])<.25*v)&(d*(c-high)>0)
    t['Trap']=t.Snapback
    sub=t[np.any(t[PIVOTS],axis=1)]
    return enrich(m,sub.reset_index(drop=True))

CUTS={'Dip':(15,.9),'Shock':(15,1.5),'Drive':(60,1.5),'Stretch':(60,2.),'Overshoot':(180,2.5),'Extreme':(180,3.)}
SESSIONS={'Open':(120,1200),'Morning':(120,840),'US':(840,1200),'Fix':(990,1080)}
@dataclass(frozen=True)
class Turn:
    cut:str='Drive'
    pivot:str='Break three'
    session:str='Fix'
    regime:str='Against core'
    method:str='Scaled'
    floor:int=300
    max_spread:int=50
    threshold:float=0.
    slope:int=3
    offset:int=0
    end_offset:int=0
    def bracket(self):
        return {'Scaled':Bracket(mode='Adaptive',stop=300,max_stop=1200),
                'Fixed':Bracket(stop=450),
                'Wide':Bracket(mode='Adaptive',stop=450,max_stop=1200),
                'Wick':Bracket(mode='Adaptive',stop=300,max_stop=1200,room='Wick')}[self.method]
    def mask(self,t):
        start,stop=SESSIONS[self.session]
        n,cut=CUTS[self.cut]
        ok=(t.minute>=start+self.offset)&(t.minute<stop+self.end_offset)&(t.H1_atr>=self.floor)&(t.spread<=self.max_spread)
        ok&=t[self.pivot]&t['clean'+str(n)]&(t['exc'+str(n)]>=cut+self.threshold)&(t['near'+str(n)]<=.05)
        if self.regime=='Against core':ok&=(t.Core==-t.d)
        elif self.regime=='Against fast':ok&=(t.Fast==-t.d)
        elif self.regime=='Against majority':ok&=(t.Majority==-t.d)
        elif self.regime=='With macro':ok&=(t.Macro==t.d)
        elif self.regime=='Dislocated':ok&=(t.H1_stretch>=1.5)
        elif self.regime=='Core or stretched':ok&=(t.Core==-t.d)|(t.H1_stretch>=1.5)
        elif self.regime=='Any':pass
        else:raise ValueError(self.regime)
        return ok
    def events(self,m,t=None):
        if t is None:t=pivots(m,math_at(m,self.slope))
        if not len(t):return t
        x=t[self.mask(t)]
        x=x.loc[~(x.when//DAY).duplicated()].copy().reset_index(drop=True)
        x['source']=self.regime;x['trigger']=self.pivot
        x['wick']=x.extreme
        return x
    @classmethod
    def parse(cls,r):
        return cls(**{q.name:r[q.name] for q in fields(cls)})
def metric(t):
    if not len(t):return dict(n=0,win=0,hit=0,net=0,expect=0,pf=0,z=0,best=0,dd=0,daily=0,breach=0,active=0)
    return basic_metrics(t)
def by_id(m,t,bracket,c=NORMAL):
    return bar_orders(m,t,bracket,c).set_index('j',drop=False)
def screen():
    m=Market(until=TUNE)
    tab=pivots(m,pd.read_parquet(CACHE/'trend_pulses.parquet'))
    tab.to_parquet(CACHE/'turns_dev.parquet',index=False)
    # The common support of all planned catalysts.
    s=tab.loc[(tab.exc15>=.9)|(tab.exc60>=1.5)|(tab.exc180>=2.5)].copy().reset_index(drop=True)
    print(len(tab),len(s),flush=True)
    config=list(itertools.product(CUTS,PIVOTS,SESSIONS,['Against core','Against fast','With macro','Dislocated','Any']))
    raw={}
    for cut,pivot,session,regime in config:
        r=Turn(cut,pivot,session,regime)
        q=r.events(m,s)
        raw[(cut,pivot,session,regime)]=q.j.to_numpy()
    common=s[s.j.isin(np.unique(np.concatenate(list(raw.values()))))].copy()
    print('Distinct entry minutes',len(common),flush=True)
    rows=[]
    for method in ['Fixed','Scaled']:
        br=Turn(method=method).bracket()
        a=by_id(m,common,br);b=by_id(m,common,br,ADVERSE)
        for cfg,j in raw.items():
            r=Turn(*cfg,method)
            x=schedule(a.loc[j]);y=schedule(b.loc[j])
            rows.append(asdict(r)|stats(x,y)|dict(id=sha256(x[['when','d','sl','tp']].to_numpy(dtype='i8').tobytes()).hexdigest()[:18]))
        print(method,'done',flush=True)
    z=grade(pd.DataFrame(rows))
    z.to_csv(OUT/'turn_screen.csv',index=False)
    describe(z)
def grade(z):
    z['enough']=(z.dev_n>=120)&(z.middle_n>=20)&(z.late_n>=20)
    z['positive']=(z.early_net>0)&(z.middle_net>0)&(z.late_net>0)&(z.dev_high_net>0)&(z.dev_net>z.dev_best)
    z['score']=sum(z[a+'_'+b] for a in ['early','middle','late'] for b in ['z','high_z'])/6
    z['group']=z.groupby(['session','regime','cut']).score.transform('median')
    z['rank']=.5*z.score+.5*z.group
    return z.sort_values(['enough','positive','rank'],ascending=False,kind='stable')
def describe(z):
    print(len(z),z.id.nunique(),z.enough.sum(),(z.enough&z.positive).sum())
    print(z['cut pivot session regime method dev_n dev_win early_net middle_net late_net dev_high_net dev_pf score group rank'.split()].head(12).round(2).to_string(index=False),flush=True)
if __name__=='__main__':screen()
