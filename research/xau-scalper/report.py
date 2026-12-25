"""Rebuild the single-file offline report from local, anonymized outputs."""
import json
import pandas as pd
from signals import *
def read(name):return json.loads((OUT/(name+'.json')).read_text())
def rows(df):return json.loads(df.to_json(orient='records',double_precision=3))
def audit(a):
    m=load('M1')
    t=m['time'].copy()
    starts=np.r_[0,np.flatnonzero(np.diff(t//300))+1]
    ends=np.r_[starts[1:]-1,len(t)-1]
    assert np.array_equal(t[starts]//300*300,a['time'])
    for field,x in [('open',m['open'][starts]),('high',np.maximum.reduceat(m['high'],starts)),
        ('low',np.minimum.reduceat(m['low'],starts)),('close',m['close'][ends])]:
        if not np.array_equal(x,a[field]):raise ValueError('Recheck native M5 against M1')
def build():
    data=read('result')
    data.update(quote=read('ticks'),ml=read('challenger'),rebook=read('tick_book'))
    for k in ['base','stress']:
        t=pd.read_csv(OUT/f'all_{k}.csv')
        data[k]['trades']=rows(t)
    a=load('M5');audit(a)
    bars=a['time'].copy()
    t=pd.read_csv(OUT/'holdout_base.csv').merge(pd.read_csv(OUT/'ticks.csv'),how='left',on=['entry','side','net','why'],validate='one_to_one',suffixes=['','_tick'])
    replays=rows(t)
    for rec in replays:
        tm=int(pd.Timestamp(rec['entry']).value//10**9)
        mid=tm//86400*86400
        window=a[bars.searchsorted(mid+8*3600):bars.searchsorted(mid+14*3600)]
        rec['edge']=float(window['high'].max() if rec['side']=='Long' else window['low'].min())
        subset=a[bars.searchsorted(tm-30*300):bars.searchsorted(tm+26*300)]
        rec['bars']=[[int(v['time']-tm)//60,*[float(v[k]) for k in ['open','high','low','close']]] for v in subset]
    data['review']=replays
    cols='family mode hour sl tp dev_n dev_avg val_n val_win val_hit val_avg val_pf stress_avg positive_years sample score'.split()
    data['models']=rows(pd.read_csv(OUT/'comparison.csv')[cols])
    html=(BASE/'report.template').read_text(encoding='utf8')
    for key,f in [('LOGO',BASE.parent.parent/'public'/'tickspire.svg'),('CSS',BASE/'report.css'),('SCRIPT',BASE/'report.js')]:
        html=html.replace('[['+key+']]',f.read_text(encoding='utf8'))
    html=html.replace('[[DATA]]',json.dumps(data,separators=(',',':'),allow_nan=False))
    (BASE/'XAUUSD.html').write_text(html,encoding='utf8')
    print('Offline report ready',len(html))
if __name__=='__main__':build()
