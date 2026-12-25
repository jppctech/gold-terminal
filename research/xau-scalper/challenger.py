"""One supplemental predictive specification. Never fit on a test outcome."""
import os
os.environ['OMP_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='2'
from select_model import *
from signals import prior,rolling,ema,atr,cols
from sklearn.ensemble import HistGradientBoostingRegressor
def features(m,until):
    raw=[]
    for name,mode,j,d in prepared(m,until):
        raw.append(pd.DataFrame({'index':j,'sign':d,'feature':name+' '+mode}))
    s=pd.concat(raw,ignore_index=True)
    X=pd.crosstab([s['index'],s['sign']],s.feature).clip(0,1)
    j=X.index.get_level_values(0).to_numpy()
    d=X.index.get_level_values(1).to_numpy().astype('i4')
    t=m.tm[j]
    X=X.reset_index(drop=True)
    X['votes']=X.sum(axis=1)
    X['sign']=d
    X['spread']=m.s[j]
    for k in (1,2,4,8):
        X['cos'+str(k)]=np.cos(2*k*np.pi*t/86400)
        X['sin'+str(k)]=np.sin(2*k*np.pi*t/86400)
    X['dow']=(t//86400+3)%7
    q=load('M1')
    px=q['close'][j-1]
    for k,step in [('M5',300),('M15',900),('H1',3600),('H4',14400),('D1',86400)]:
        p=prior(k,step,t)
        norm=np.maximum(.01,p.atr)
        X[k+' atr']=norm
        X[k+' bias']=(px-p.fast)*d/norm
        X[k+' trend']=(p.fast-p.slow)*d/norm
        X[k+' slope']=p.slope*d/norm
        X[k+' impulse']=(p.c-p.o)*d/norm
        X[k+' range']=(p.hi-p.lo)/norm
        X[k+' location']=d*(px-(p.top+p.bottom)/2)/np.maximum(.01,p.top-p.bottom)
    for k in (1,3,5,15,60):
        X['change'+str(k)]=d*(px-q['close'][j-1-k])/X['M5 atr']
    X['local']=q['tick_volume'][j-1]/np.maximum(1,q['tick_volume'][j-2])
    return j,d,t,X.to_numpy(dtype='float32')

def predict(m,until):
    j,d,t,x=features(m,until)
    training=t<TEST-86400
    y=np.zeros(training.sum())
    for sl,tp in BRACKETS:
        outcomes=paths(m,j[training],d[training],sl,tp,BASELINE)
        y+=outcomes.net.to_numpy()/(3*(5*(sl+5)+35))
    pred=np.full(len(j),-np.inf)
    for yr in range(2015,2026 if until>TEST else 2025):
        cutoff=epoch(yr)
        train_n=t.searchsorted(cutoff-86400)
        test=(t>=cutoff)&(t<(epoch(yr+1) if yr<2025 else until))
        model=HistGradientBoostingRegressor(max_iter=75,max_leaf_nodes=6,learning_rate=.05,
            min_samples_leaf=300,l2_regularization=30,early_stopping=False,random_state=15)
        model.fit(x[:train_n],y[:train_n])
        pred[test]=model.predict(x[test])
    keep=np.flatnonzero(pred>.05)
    rank=pd.DataFrame({'j':j[keep],'p':pred[keep]},index=keep)
    take=rank.sort_values('p',ascending=False).drop_duplicates('j').sort_index().index.to_numpy()
    return j[take],d[take]
def evaluate():
    m=Market()
    j,d=predict(m,TEST)
    sl,tp=BRACKETS[0]
    report={}
    passed=True
    for key,cost in [('base',BASELINE),('stress',STRESS)]:
        entries=paths(m,j,d,sl,tp,cost)
        dev=book(entries,end=VALID)
        val=book(entries,start=VALID,end=TEST)
        report[key]={'dev':metrics(dev),'val':metrics(val)}
        passed &= all(len(t)>=100 and t.net.sum()>0 for t in [dev,val])
        if key=='base':
            positive=sum(val[(val.entry>=epoch(y))&(val.entry<epoch(y+1))].net.sum()>0 for y in range(2021,2025))
            passed &= positive>=3 and metrics(val)['pf']>=1.20
            logbook(book(entries),OUT/'challenger_development.csv')
    report['passed']=bool(passed)
    report['sha']=hashlib.sha256((BASE/'challenger.py').read_bytes()+(BASE/'challenger.md').read_bytes()).hexdigest()
    (OUT/'challenger.json').write_text(json.dumps(report,indent=2))
    print(report)
if __name__=='__main__': evaluate()
