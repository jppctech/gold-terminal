"""Entry quality study. Triggers, stop room and cancellation use closed M1 values only."""
from families import *
from dataclasses import replace
import numpy as np
def trigger_delay(m,s,mode):
    if not len(s) or mode=='Market':return s.copy()
    a=m.M1
    j=s.j.to_numpy()
    d=s.d.to_numpy(dtype='i4')
    initial=d*a.c[j-1];front=d*s.edge.to_numpy();back=d*s.far.to_numpy()
    px=front+np.rint((initial-front)*.5).astype('i4')
    hit=np.full(len(s),-1,dtype='i8')
    ok=np.ones(len(s),dtype=bool)
    lowest=s.wick.to_numpy()*d
    for n in range(6):
        i=np.minimum(j+n,len(a)-1)
        q=np.minimum(i+1,len(a)-1)
        small=np.where(d==1,a.l[i],-a.h[i])
        large=np.where(d==1,a.h[i],-a.l[i])
        end=d*a.c[i];op=d*a.o[i]
        ok &= (a.t[q]==a.t[j]+60*(n+1)) & (end>=back) & (small>=back-.5*s.zvol.to_numpy()) & (large<initial+500)
        if mode=='Half return':
            entry=(small<=px)&(end>px)&(end>=op)
        elif mode=='Second close':
            entry=(end>initial)&(end>op)&(end>front)&(large-end<=(large-small)*.25)
        elif mode=='Edge test':
            entry=(small<=front+20)&(end>front)&(end>op)
        else:raise ValueError(mode)
        lowest=np.where((hit<0)&ok,np.minimum(lowest,small),lowest)
        take=entry&ok&(hit<0)
        hit[take]=q[take]
    ids=np.flatnonzero(hit>=0)
    t=s.iloc[ids].copy()
    at=hit[ids]
    t['j']=at;t['signal']=a.t[at]-60;t['when']=a.t[at];t['signal_bid']=a.c[at-1]
    t['spread']=a.base_spread[at];t['wick']=d[ids]*lowest[ids]
    t['m1atr']=a.atr[at-1]
    return t[(t.when%DAY<19*3600)&(t.spread<=50)].sort_values('when').reset_index(drop=True)
def entry_study():
    m=Market(until=TUNE)
    z=prep_dev()
    rows=[]
    for family in ['Swing control','Bidirectional range','Trend and supply','Range control']:
        p=Params(family=family,first=8)
        s=eligible_signals(m,z,p)
        for mode in ('Market','Second close','Half return','Edge test'):
            tab=trigger_delay(m,s,mode)
            for stop in (300,350):
                br=Bracket(stop=stop)
                for outside in ['Any','Edge','Wick','Distal']:
                    baskets=[]
                    for cost in [NORMAL,ADVERSE]:
                        orders=bar_orders(m,tab,br,cost)
                        if outside!='Any' and len(orders):
                            obstacle={'Edge':orders.edge*orders.d,'Wick':orders.wick*orders.d,
                                'Distal':np.minimum(orders.wick*orders.d,orders.far*orders.d)}[outside]
                            room=obstacle-orders.d*orders.SL-(orders.d<0)*orders.quote_spread
                            orders=orders.loc[room>=20]
                        baskets.append(schedule(orders))
                    t,e=baskets
                    rows.append(dict(family=family,mode=mode,sl=stop,protection=outside,**summary(t,e)))
    df=pd.DataFrame(rows)
    df.to_csv(OUT/'entry_quality_dev.csv',index=False)
    print(df.query('all_n>=90 & all_stressnet>0 & late_stressnet>0 & old_net>0 & mid_net>0').sort_values('all_stressz',ascending=False)['family mode sl protection all_n all_hit all_win all_pf all_expect all_stressexpect late_n late_stressexpect'.split()].head(18).round(2).to_string(index=False))
if __name__=='__main__':entry_study()
