"""Movement diagnostics at regular broker-hour starts, using only completed higher bars."""
from trend import *
from history import frame
import sys
def hourly(m):
    a=m.M1
    dt=np.flatnonzero((a.t%3600==0)&(a.t%DAY>=7200)&(a.t%DAY<72000))
    j=dt[(dt>=180)&(dt+60<len(a))]
    j=j[(a.t[j]-a.t[j-1]==60)&(a.t[j+60]-a.t[j]==3600)]
    x=votes(m,a.t[j])
    ok=x['good']
    j=j[ok]
    z=pd.DataFrame({k:v[ok] for k,v in x.items()})
    z['t']=a.t[j]
    z['hour']=a.t[j]%DAY//3600
    z['atr']=z.H1_atr/100
    z['spread']=a.base_spread[j]/100
    z['change']=(a.o[j+60]-a.o[j])/100
    high=rolling(a.h,60,'max')[j+59]
    low=rolling(a.l,60,'min')[j+59]
    z['high']=(high-a.o[j])/100
    z['low']=(a.o[j]-low)/100
    z['delta30']=(a.c[j-1]-a.c[j-31])/z.H1_atr
    z['delta120']=(a.c[j-1]-a.c[j-121])/z.H1_atr
    z['day']=a.t[j]//DAY
    z['x0']=a.o[j]
    z['cost']=z.spread+.10+.35/5
    z['sell_cost']=a.base_spread[j+60]/100+.10+.35/5
    return z
def movement(z,sign):
    v=z.change.to_numpy()*sign
    n=len(z)
    if not n:return dict(n=0)
    gross=round(v.mean(),5)
    b=((v>0).astype('f8')-.5)
    groups=pd.Series(b).groupby(z.day.to_numpy()).sum()
    return dict(n=n,days=z.day.nunique(),up=round(100*(z.change>0).mean(),3),down=round(100*(z.change<0).mean(),3),
        drift=round(z.change.mean(),4),hit=round(100*(v>0).mean(),3),
        avg_gross=gross,avg_net=round(float(((v-(z.cost if sign>0 else z.sell_cost))*5).mean()),3),
        up10=round(100*(z.high>=10).mean(),3),down10=round(100*(z.low>=10).mean(),3),
        finish10=round(100*(v>=10).mean(),3),avg_range=round((z.high+z.low).mean(),3),
        zscore=round(b.sum()/max(.5,np.linalg.norm(groups.to_numpy())),3))
def run(develop=False):
    m=Market(until=TUNE if develop else SNAP)
    z=hourly(m)
    rows=[];times=[];era=[]
    spans=dict(dev=(FIRST,TUNE))
    if not develop:spans.update(validation=(TUNE,RECENT),final=(RECENT,SNAP),history=(FIRST,SNAP),recent_year=(sec('2026'),SNAP))
    for part,(a,b) in spans.items():
        u=z[(z.t>=a)&(z.t<b)]
        for state in STATES+HORIZONS:
            for d in [-1,0,1]:
                w=u[u[state]==d]
                rows.append(dict(period=part,state=state,d=d,**movement(w,d or 1)))
                if state=='Core':
                    for h,q in w.groupby('hour'):
                        times.append(dict(period=part,d=d,hour=h,**movement(q,d or 1)))
    c=pd.DataFrame(rows)
    if develop:
        print(c[['state','d','n','hit','avg_gross','avg_net','up10','down10','zscore']].round(3).head(12).to_string(index=False))
    else:
        c.to_csv(OUT/'direction_map.csv',index=False)
        pd.DataFrame(times).to_csv(OUT/'direction_hours.csv',index=False)
        for yr in range(2004,2027):
            s=z[(z.t>=sec(str(yr)))&(z.t<sec(str(yr+1)))]
            for d in [-1,0,1]:
                era.append(dict(year=yr,d=d,**movement(s[s.Core==d],d or 1)))
        pd.DataFrame(era).to_csv(OUT/'direction_years.csv',index=False)
        print(c[c.state=='Core'][['period','d','n','up','down','drift','up10','down10','avg_net']].to_string(index=False))
    return z
if __name__=='__main__':run('--dev' in sys.argv)
