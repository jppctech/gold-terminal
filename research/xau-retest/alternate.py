"""Rebuild the three frozen tests end to end on an alternate public XAUUSD archive.
No MT5 levels or signals enter the secondary book. Time alignment is audited separately.
"""
from evaluate import *
from market import Bars,cents,TIME,aggregate
from history import frame
from crossfeed import REF,SOURCE
END=sec('2026-08-01')
FOLDER=CACHE/'external'
def load_pair():
    receipt=json.loads((CACHE/'external.json').read_text())
    if receipt['commit']!=REF or receipt['url']!=SOURCE or len(receipt['files'])!=110:
        raise ValueError('Wrong source snapshot')
    arrays=[]
    for side in ['bid','ask']:
        paths=sorted(n for n in receipt['files'] if '_'+side+'_' in n)
        if len(paths)!=55:raise ValueError('Incomplete alternate leg')
        for name in paths:
            if Path(name).name!=name or checksum(FOLDER/name)!=receipt['files'][name]:raise ValueError('Alternate archive changed')
        arrays.append(np.concatenate([np.load(FOLDER/name,allow_pickle=False) for name in paths]))
    bid,ask=arrays
    if not (np.array_equal(bid[:,0],ask[:,0]) and (np.diff(bid[:,0])>0).all() and (ask[:,1:]>=bid[:,1:]).all()):
        raise ValueError('Quote validation')
    return bid,ask
def clock_check(bid):
    a=frame('M1')
    a=a[a['time']>=sec('2022-01-01')]
    d=np.r_[0,np.diff(a['close'])]
    x=np.r_[0,np.diff(bid[:,4])]
    u=bid[:,0].astype('i8')
    tab=[]
    for offset in [2,3]:
        t=u+offset*3600
        j=a['time'].searchsorted(t)
        ok=(a['time'][j]==t)&(a['time'][j-1]==t-60)&(x!=0)&(u%DAY>10800)&(u%DAY<68400)
        sums=pd.DataFrame(dict(day=u[ok]//DAY,xy=d[j[ok]]*x[ok],xx=d[j[ok]]**2,yy=x[ok]**2,n=1)).groupby('day').sum()
        tab.append((sums.xy/np.sqrt(sums.xx*sums.yy)).rename(str(offset)))
        if offset==2:tab.append(sums.n)
    z=pd.concat(tab,axis=1).dropna()
    z=z[z.n>=120]
    dt=pd.to_datetime(z.index*DAY,unit='s',utc=True)
    hel=dt.tz_convert('Europe/Helsinki').strftime('%z')=='+0300'
    return dict(days=len(z),disagree=int((hel!=(z['3']>z['2'])).sum()),median_cos=round(float(z[['2','3']].max(axis=1).median()),6))
def convert(bid,ask,keep_flat=False):
    dates=pd.to_datetime(bid[:,0],unit='s',utc=True).tz_convert('Europe/Helsinki').tz_localize(None)
    epoch=dates.astype('int64').to_numpy()//10**9
    weekday=(dates.dayofweek<5)
    replicated=(np.ptp(bid[:,1:],axis=1)==0)&(np.ptp(ask[:,1:],axis=1)==0)&(bid[:,4]==np.roll(bid[:,4],1))&(ask[:,4]==np.roll(ask[:,4],1))
    mask=weekday&(epoch<END)&(epoch>=sec('2022-01-01'))
    if not keep_flat:mask&=~replicated
    t=epoch[mask];bt=bid[mask];at=ask[mask]
    op,h,l,c=[cents(bt[:,i]) for i in range(1,5)]
    asks=tuple(cents(at[:,i]) for i in range(1,5))
    atomic=(at[:,1]-bt[:,1])*100.
    spread=asks[0]-op
    # A 50.4 cent spread cannot pass simply because prices were rounded to cents.
    spread=np.where((atomic>50.00001)&(spread<=50),51,spread)
    a=Bars('M1',t,op,h,l,c,np.zeros(len(t),dtype='i8'),spread,ask=asks)
    a.base_spread=spread
    frames={k:aggregate(a,k) for k in TIME if k!='M1'}|{'M1':a}
    use=(t>=RECENT)&((t%DAY)//3600>=8)&((t%DAY)//3600<19)
    info=dict(symbol='XAUUSD',source=SOURCE,revision=REF,all=len(epoch),weekend=int((~weekday).sum()),
        replicated_weekday=int((replicated&weekday).sum()),retained=len(t),first=fmt(t[0]),last=fmt(t[-1]),
        median_session_spread=round(float(np.median(atomic[use])/100),4),
        over_cap=round(float(np.mean(atomic[use]>50.00001)*100),2))
    return Market(until=END,start=sec('2022-01-01'),frames=frames,source='Public Dukas archive'),info
def run():
    raw=load_pair()
    clock=clock_check(raw[0])
    print(clock,flush=True)
    rows=[]
    for keep in [False,True]:
        ext,info=convert(*raw,keep_flat=keep)
        if not keep:
            print(info,flush=True)
            dump(info|{'clock':clock},OUT/'alternate_info.json')
        for key,(det,br,lock) in methods().items():
            if key=='C' and lock['rule']['activity']!='Time':raise ValueError('No tick proxy on secondary source')
            signal=det(ext)
            for cost,fill in COSTS.items():
                t=schedule(bar_orders(ext,signal,br,fill))
                source='retain_flat' if keep else 'alternate'
                t.to_parquet(cache_name(key,source,cost),index=False)
                if not keep:export(split(t,RECENT,END),OUT/f'alternate_{key}_{cost}.csv')
                period={'external':(RECENT,END),'validation':(TUNE,RECENT),'quotes_overlap':(QUOTED,END)}
                rows.extend(common_rows(t,key,cost,source,period))
                if not keep:
                    base=read_book(key,'bars',cost)
                    rows.extend(common_rows(base,key,cost,'primary',{'comparable':(RECENT,END)}))
    save_table(rows,'alternate_performance.csv')
if __name__=='__main__':run()
