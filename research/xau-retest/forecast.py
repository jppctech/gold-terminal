"""Causal prior-year direction model, fitted independently of turn selection."""
import os
os.environ['OMP_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='1'
from trend import *
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from threadpoolctl import threadpool_limits

BR=Bracket(mode='Adaptive',stop=300,max_stop=1200)
def pool(m,t):
    a=m.M1
    q=t.j.to_numpy()-1;d=t.d.to_numpy()
    wick=np.where(d>0,a.h[q]-a.c[q],a.c[q]-a.l[q])
    z=t[(d!=0)&(t.thrust>=.30)&(wick<=.30*(a.h[q]-a.l[q]))]
    z=z[~(z.when//600).duplicated()].reset_index(drop=True)
    z['trigger']='Directional M1'
    z['source']='Annual forecast'
    return z
def features(m,z):
    a=m.M1
    q=z.j.to_numpy()-1;t=z.when.to_numpy()
    x={}
    atr=z.H1_atr.to_numpy()
    vol=a.atr[q]
    x['m1atr']=vol/atr
    x['cost']=z.spread.to_numpy()/atr
    x['raw_atr']=np.log(atr)
    x['spread']=z.spread.to_numpy()
    x['minute']=t%DAY/60
    x['weekday']=(t//DAY+3)%7
    for n in [1,2,4,8]:
        x[f'sin{n}']=np.sin(2*np.pi*n*t/DAY)
        x[f'cos{n}']=np.cos(2*np.pi*n*t/DAY)
    for k in HORIZONS+['M5']:
        b=getattr(m,k)
        i=b.ix(t)
        assert (b.t[i]+b.step<=t).all() and (i>=20).all()
        v=np.maximum(5,b.atr[i])
        x[k+'trend']=(b.e20[i]-b.e50[i])/v
        x[k+'slope']=b.slope[i]/v
        x[k+'return']=(b.c[i]-b.c[i-3])/v
        x[k+'spread']=(a.c[q]-b.e20[i])/v
        x[k+'high']=(a.c[q]-b.hi12[i])/v
        x[k+'low']=(a.c[q]-b.lo12[i])/v
        x[k+'scale']=v/atr
    for n in [1,3,10,30,59]:
        x['mom'+str(n)]=(a.c[q]-a.c[q-n])/atr
        hi=rolling(a.h,n,'max')[q];lo=rolling(a.l,n,'min')[q]
        x['range'+str(n)]=(hi-lo)/atr
        x['location'+str(n)]=(a.c[q]-lo)/np.maximum(1,hi-lo)
        x['activity'+str(n)]=rolling(a.v,n,'mean')[q]/np.maximum(1,rolling(a.v,60,'mean')[q])
    x['pulse']=z.d.to_numpy()*z.thrust.to_numpy()
    X=pd.DataFrame(x).to_numpy(dtype=np.float32)
    if not np.isfinite(X).all():raise ValueError('Invalid features')
    return X

def side_books(m,s,c=NORMAL):
    books=[]
    for d in [1,-1]:
        a=bar_orders(m,s.assign(d=d),BR,c)
        assert a.eligible.all()
        books.append(a)
    return books
def y_targets(books):
    a,b=books
    return np.column_stack([(a.net/a.risk).clip(-2,3.5),(b.net/b.risk).clip(-2,3.5)])
def fit(X,Y,test):
    r=make_pipeline(StandardScaler(),Ridge(alpha=len(X)*.15)).fit(X,Y).predict(test)
    both=[]
    for sign in [1,-1]:
        target=.5*(Y[:,0]+sign*Y[:,1])
        model=HistGradientBoostingRegressor(max_iter=80,learning_rate=.06,max_leaf_nodes=6,
            min_samples_leaf=max(150,round(len(X)*.005)),l2_regularization=150,early_stopping=False,random_state=732)
        both.append(model.fit(X,target).predict(test))
    common,edge=both
    trees=np.column_stack((common+edge,common-edge))
    return (trees+r)/2
def forecast(m,s,end):
    x=features(m,s)
    books=side_books(m,s)
    t=s.when.to_numpy()
    y=y_targets(books)
    closed=(books[0].closed&books[1].closed).to_numpy()
    last=np.maximum(books[0].out.to_numpy(),books[1].out.to_numpy())
    scores=np.full(y.shape,np.nan)
    rows=[]
    for yr in range(2014,int(ymd(end)[:4])):
        cut=sec(str(yr));stop=sec(str(yr+1))
        train=(last<cut-DAY)&(t<cut-DAY)&closed
        test=(t>=cut)&(t<stop)
        assert t[train].max()<t[test].min()-DAY
        if train.sum()<3000:raise ValueError('Training sample')
        pred=fit(x[train],y[train],x[test])
        scores[test]=pred
        diff=y[test,0]-y[test,1];strategy=pred[:,0]-pred[:,1]
        spread=abs(strategy)
        rows.append(dict(year=yr,prior=int(train.sum()),sample=int(test.sum()),last_label=fmt(max(last[train])),
            advantage_corr=round(float(np.corrcoef(diff,strategy)[0,1]),4),
            eligible=int((pred.max(axis=1)>=.05).sum()),direction_accuracy=round(float((np.sign(diff)==np.sign(strategy)).mean()*100),3)))
        print(rows[-1],flush=True)
    return scores,books,rows
def trade(s,scores,books,filter_by):
    a,b=books
    side=np.where(scores[:,0]>=scores[:,1],1,-1)
    keep=scores.max(axis=1)>=.05
    if filter_by=='candle':keep&=(s.d.to_numpy()==side)
    if filter_by=='trend':keep&=(s.Core.to_numpy()==side)
    pre=pd.concat([a.loc[keep&(side==1)],b.loc[keep&(side==-1)]],ignore_index=True)
    return schedule(pre)
def run():
    m=Market(until=TUNE)
    t=pd.read_parquet(CACHE/'trend_pulses.parquet')
    s=pool(m,t)
    print(len(s),'observations',flush=True)
    sc,b,info=forecast(m,s,TUNE)
    e=side_books(m,s,ADVERSE)
    rows=[]
    for f in ['all','candle','trend']:
        a=trade(s,sc,b,f);u=trade(s,sc,e,f)
        assert not len(a) or (a.when>=sec('2014')).all()
        row=stats(a,u)
        ok=(row['dev_n']>=200 and row['dev_pf']>=1.1 and row['dev_high_net']>0 and all(row[k+'_n']>=40 and row[k+'_net']>0 for k in ['early','middle','late']))
        rows.append(dict(filter=f,supported=ok,**row))
    pd.DataFrame(info).to_csv(OUT/'forecast_years.csv',index=False)
    z=pd.DataFrame(rows).sort_values(['supported','dev_pf'],ascending=False,kind='stable')
    z.to_csv(OUT/'forecast_filters.csv',index=False)
    print(z['filter supported dev_n dev_net dev_win dev_pf dev_high_net early_net middle_net late_net'.split()].round(3).to_string(index=False))
if __name__=='__main__':
    with threadpool_limits(limits=3):run()
