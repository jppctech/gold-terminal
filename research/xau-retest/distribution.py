"""Third XAUUSD entry basis. Levels are fixed before a session and cannot repaint."""
from dataclasses import dataclass,asdict
from families import *
from zones import confirm,touch,context
from pathlib import Path
import hashlib

@dataclass(frozen=True)
class ValueRule:
    activity:str='Time'
    window:str='Session'
    case:str='Inside'
    trigger:str='Reclaim'
    bias:str='Open'
    protection:str='Fixed'
    start:int=8
    def stop_rule(self):
        return Bracket(mode=self.protection,room='Edge')

GRID={'activity':['Time','Ticks'],'window':['Session','Day'],'case':['Inside','Outside'],
      'trigger':['Reclaim','Shift'],'bias':['Open','H4'],'protection':['Fixed','Adaptive'],'start':[8,14]}
def profile(a,left,right,step,activity,fraction=.7):
    """Integer cents, row x contains [x*step,(x+1)*step). Return VA and POC row."""
    lo=a.l[left:right]//step;hi=a.h[left:right]//step
    if not len(hi):raise ValueError('No candles in profile')
    base=int(lo.min())
    l=lo-base;h=hi-base
    count=int(h.max())+1
    if count>20000:raise ValueError('Implausible row count')
    if activity=='Ticks':
        w=a.v[left:right]/(1+h-l)
        x=np.bincount(l,weights=w,minlength=count+1)-np.bincount(h+1,weights=w,minlength=count+1)
        weights=np.maximum(0,np.round(x.cumsum()[:count],8))
    elif activity=='Time':
        block=a.t[left:right]//1800
        rel=block-block[0]
        stride=count+1
        bins=(1+int(rel.max()))*stride
        delta=np.bincount(rel*stride+l,minlength=bins)-np.bincount(rel*stride+h+1,minlength=bins)
        weights=(delta.reshape(-1,stride).cumsum(axis=1)[:,:count]>0).sum(axis=0)
    else:raise ValueError(activity)
    total=weights.sum()
    if total<=0:raise ValueError('No profile activity')
    left=right=poc=int(weights.argmax())
    value=weights[poc]
    while value<total*fraction and (left>0 or right<count-1):
        # Equal weights favor the side closer to POC, then the lower row.
        v1=weights[left-1] if left>0 else -1
        v2=weights[right+1] if right<count-1 else -1
        if v1>v2 or (v1==v2 and poc-left<=right-poc):
            left-=1;value+=v1
        else:
            right+=1;value+=v2
    return (base+left)*step,(base+right+1)*step,(base+poc)*step,round(float(value/total),6)

def areas(m,activity,window,*,row_factor=.05,fraction=.7,after=None):
    a=m.M1
    days=np.unique(a.t//DAY)*DAY
    if after is not None:days=days[days>=after]
    rows=[]
    for start,stop in [(8,14),(14,19)]:
        begins=days+3600*start
        ends=days+3600*stop
        if window=='Session':
            t0=begins-21600;t1=begins
        elif window=='Day':
            ids=np.maximum(0,m.D1.ix(days))
            t0=m.D1.t[ids];t1=t0+DAY
        else:raise ValueError(window)
        left=np.searchsorted(a.t,t0);right=np.searchsorted(a.t,t1)
        ref=m.H1.ix(begins)
        vols=m.H1.atr[np.maximum(0,ref)]
        ok=(right-left>=(324 if window=='Session' else 1080))&(ref>=50)&(vols>0)&(t1<=begins)&(begins<m.until)
        for i in np.flatnonzero(ok):
            vol=float(vols[i])
            step=max(5,int(np.ceil(row_factor*vol/5))*5)
            low,high,poc,portion=profile(a,left[i],right[i],step,activity,fraction)
            if high-low<=2*step:continue
            rows.append((t0[i],t1[i],begins[i],ends[i],vol,step,low,high,poc,portion))
    return pd.DataFrame(rows,columns='formed sample_end session end zvol step val vah poc portion'.split())

def departures(m,areas,activity,window,case,move=.35):
    """First M5 departure for a given combination. No move = no level."""
    a=m.M5
    if not len(areas):return pd.DataFrame()
    begin=areas.session.to_numpy();ends=areas.end.to_numpy()
    v=areas.zvol.to_numpy()
    w=areas.step.to_numpy()
    first=np.searchsorted(a.t,begin)
    stop=np.searchsorted(a.t,ends-a.step)
    out=[]
    for d in [1,-1]:
        side='val' if (d>0)==(case=='Inside') else 'vah'
        level=areas[side].to_numpy()
        pos=np.full(len(areas),-1,dtype='i8')
        live=np.flatnonzero(first<stop)
        k=0
        while len(live):
            j=first[live]+k
            test=d*(a.c[j]-level[live])>=np.maximum(move*v[live],w[live]+1)
            pos[live[test]]=j[test]
            live=live[(~test)&(j+1<stop[live])]
            k+=1
        use=np.flatnonzero(pos>=0)
        if not len(use):continue
        z=areas.iloc[use].copy()
        z['known']=a.t[pos[use]]+a.step
        z['expires']=np.minimum(z.known+3*3600,z.end)
        z['d']=d;z['edge']=level[use]+d*w[use];z['far']=level[use]-d*w[use]
        z['source']=' '.join((activity,window,case))
        z['boundary']=side
        z['departure']=d*(a.c[pos[use]]-level[use])/v[use]
        out.append(z)
    if not out:return pd.DataFrame()
    return pd.concat(out,ignore_index=True).sort_values('known',kind='stable').reset_index(drop=True)

def opportunities(m,activity,window,case,table=None,*,row_factor=.05,fraction=.7,move=.35,detector=Detector()):
    a=areas(m,activity,window,row_factor=row_factor,fraction=fraction) if table is None else table
    z=departures(m,a,activity,window,case,move)
    if not len(z):return z
    s=context(m,confirm(m,z,touch(m,z),detector))
    if not len(s):return s
    # Confirmation can end on the final minute. Entry still belongs to the same session.
    return s.loc[base_mask(s,8,400,19)&(s.when<s.end)].reset_index(drop=True)

def choose(z,r):
    if not len(z):return z
    return z.loc[(z.trigger==r.trigger)&(z.hour>=r.start)&trend_mask(z,r.bias)].reset_index(drop=True)
def admitted(m,r,**kwargs):
    return choose(opportunities(m,r.activity,r.window,r.case,**kwargs),r)
def run(m,r,costs=NORMAL,raw=None):
    return schedule(bar_orders(m,admitted(m,r) if raw is None else raw,r.stop_rule(),costs))
def sign(t):
    return hashlib.sha256(t[['when','d','fill','sl','tp','net','out']].to_numpy(dtype='i8').tobytes()).hexdigest()
