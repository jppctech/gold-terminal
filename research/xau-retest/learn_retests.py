"""Causal annual fits on completed older outcomes only. Never fit or calibrate on the final test."""
import os
os.environ['OMP_NUM_THREADS']='3'
os.environ['OPENBLAS_NUM_THREADS']='1'
from screen_retests import *
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
import sklearn

GEN=Bracket(mode='Adaptive',room='Wick')
PRIORITY={'Opposing candle':4,'Midpoint':3,'Swept level':2,'Break level':1}
def pool(m,from_dev=False):
    pieces=[]
    for n in LOOKBACKS:
        s=pd.read_parquet(CACHE/f'second_{n}.parquet') if from_dev else scan(m,Sequence(lookback=n))
        if not len(s):continue
        pieces.append(s[base_mask(s)].assign(n=n))
    if not pieces:return pd.DataFrame()
    all_rows=pd.concat(pieces,ignore_index=True)
    flag=all_rows.groupby(['when','d'])
    all_rows['scales']=flag.n.transform('nunique')
    all_rows['bands']=flag.source.transform('nunique')
    all_rows['priority']=all_rows.source.map(PRIORITY)
    return all_rows.sort_values(['when','n','priority','known'],ascending=[True,False,False,False],kind='stable').drop_duplicates(['when','d']).reset_index(drop=True)

def make_features(m,s):
    x={}
    j=s.j.to_numpy()-1
    d=s.d.to_numpy()
    t=s.when.to_numpy()
    b=m.M1
    v=np.maximum(5,s.m1atr.to_numpy())
    x['side']=d
    x['hour']=s.hour.to_numpy()
    x['weekday']=(t//DAY+3)%7
    for n in [1,2,4,8]:
        x[f'cos{n}']=np.cos(2*n*np.pi*t/DAY)
        x[f'sin{n}']=np.sin(2*n*np.pi*t/DAY)
    for name in BANDS:x[name]=(s.source==name).astype('i4').to_numpy()
    for k in ['scales','n','bands','wait','sweep_recent','spread','departure','shift_body','body',
        'span','wick_dist','penetration','trigger_vol','sweep_vol','delay','m1_from_open',
        'm1_ret3','m1_ret10','m1_ret30','m1_ret60','m1_ret240']:
        x[k]=s[k].to_numpy()
    x['volatility']=v
    x['dist']=s.dist/v;x['width']=s.width/v;x['depth']=s.depth/v
    x['time_to_reclaim']=(s.reclaimed-s.formed)/60
    x['time_to_break']=(s.known-s.reclaimed)/60
    x['sweep_return']=(s.signal_bid-s.sweep_extreme)*d/v
    x['level_return']=(s.signal_bid-s.level)*d/v
    x['round_5']=d*(b.c[j]-np.rint(b.c[j]/500)*500)/v
    x['round_10']=d*(b.c[j]-np.rint(b.c[j]/1000)*1000)/v
    x['before_spread']=s.spread/v
    # All volatility and activity estimates end on or before the completed trigger bar.
    prior_n=rolling(b.v,60,'mean',1)
    x['activity']=b.v[j]/np.maximum(1,prior_n[j])
    x['peak_activity']=b.v[s.sweep.to_numpy()]/np.maximum(1,prior_n[s.sweep.to_numpy()])
    x['departure_activity']=b.v[s.thrust.to_numpy()]/np.maximum(1,prior_n[s.thrust.to_numpy()])
    for n in [5,20,60]:
        sl=j[:,None]-np.arange(n)
        tv=b.v[sl].astype(float)
        x[f'activity{n}']=tv.mean(axis=1)/np.maximum(1,prior_n[j])
        # Candle direction weighted by update count is a price proxy. No trade-side inference.
        x[f'bias{n}']=d*(np.sign(b.c[sl]-b.o[sl])*tv).sum(axis=1)/np.maximum(1,tv.sum(axis=1))
        x[f'range{n}']=(b.h[sl].max(axis=1)-b.l[sl].min(axis=1))/v
        x[f'center{n}']=d*(b.c[j]-(b.c[sl]*tv).sum(axis=1)/np.maximum(1,tv.sum(axis=1)))/v
    for k in ['M5','M15','H1','H4','D1']:
        vol=np.maximum(1,s[k+'_atr'])
        x[k+'_atr']=vol
        x[k+'_rel']=v/vol
        x[k+'_position']=s[k+'_range']
        for stat in ['bias','slope','trend']:x[k+'_'+stat]=s[k+'_'+stat]/vol
    features=pd.DataFrame(x).astype('float64')
    if not np.isfinite(features.to_numpy()).all():raise ValueError('features')
    return features
def fit_predict(X,y,keep,where):
    training=X[keep]
    test=X[where]
    lo,hi=np.quantile(training,[.01,.99],axis=0)
    training=np.clip(training,lo,hi);test=np.clip(test,lo,hi)
    # A fixed small ensemble, no automated parameter search. Each family has one vote.
    ridge=make_pipeline(StandardScaler(),Ridge(alpha=training.shape[0]*.08))
    tree=HistGradientBoostingRegressor(max_iter=80,learning_rate=.055,max_leaf_nodes=5,
        min_samples_leaf=max(90,int(len(training)*.012)),l2_regularization=120,early_stopping=False,random_state=1705)
    fit1=ridge.fit(training,y[keep]).predict(test)
    fit2=tree.fit(training,y[keep]).predict(test)
    return fit1,fit2
def forecast(m,s,cut):
    a=bar_orders(m,s,GEN)
    take=a.eligible.to_numpy()
    s=s.loc[take].reset_index(drop=True)
    feature=make_features(m,s)
    t=s.when.to_numpy()
    valid=(t<min(cut,RECENT)-DAY)
    # Generate training labels only through the embargo. No final outcome enters the fit.
    prior=s.loc[valid]
    norm=bar_orders(m,prior,GEN)
    stress=bar_orders(m,prior,GEN,ADVERSE)
    y=np.zeros(len(s))
    y[valid]=((norm.net/norm.risk)*.70+(stress.net/stress.risk)*.30).clip(-1.25,3.5)
    X=feature.to_numpy()
    out=np.full((len(s),2),np.nan)
    for year in range(2016,2026):
        start=sec(f'{year}-01-01')
        if start>=cut:break
        end=sec(f'{year+1}-01-01') if year<2025 else cut
        test=(t>=start)&(t<end)
        keep=(t<start-DAY)&valid
        if keep.sum()<1000 or not test.any():continue
        p,q=fit_predict(X,y,keep,test)
        out[test,0]=p;out[test,1]=q
        print(year,keep.sum(),test.sum(),'scores above floor',int((((p+q)/2>.04)&(p>0)&(q>0)).sum()),flush=True)
    s['linear']=out[:,0];s['tree']=out[:,1];s['score']=(s.linear+s.tree)*.5
    return s
def gate(s,threshold=.04):
    return s.loc[(s.score>threshold)&(s.linear>0)&(s.tree>0)].reset_index(drop=True)
def evaluate():
    m=Market(until=TUNE)
    s=pool(m,True)
    scores=forecast(m,s,TUNE)
    scores.to_parquet(CACHE/'prior_predictions.parquet',index=False)
    rows=[]
    for threshold in [0,.04,.08]:
        subset=gate(scores,threshold)
        norm=schedule(bar_orders(m,subset,GEN))
        stress=schedule(bar_orders(m,subset,GEN,ADVERSE))
        for k,w in {'2016-20':(sec('2016-01-01'),sec('2021-01-01')),'2021-22':(sec('2021-01-01'),TUNE)}.items():
            t=split(norm,*w);e=split(stress,*w)
            rows.append(dict(floor=threshold,years=k,stress_net=basic_metrics(e)['net'],**basic_metrics(t)))
    df=pd.DataFrame(rows)
    df.to_csv(OUT/'forecast_dev.csv',index=False)
    print(df[['floor','years','n','win','hit','pf','net','expect','dd','stress_net']].round(3).to_string(index=False))
if __name__=='__main__':evaluate()
