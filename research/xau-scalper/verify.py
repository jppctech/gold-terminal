"""Independent checks of signals, quote ordering, stops, P/L, boundary handling and daily risk."""
from holdout import *
from ticks import replay
import unittest
class Checks(unittest.TestCase):
    def test_ambiguous_long_short(self):
        # Both barriers touched on the entry candle, SL must take priority.
        m=SimpleNamespace(tm=np.array([120,180,240]),s=np.array([20]*3),o=np.array([10000]*3),
                          h=np.array([12000]*3),l=np.array([8000]*3))
        z=paths(m,np.array([0,0]),np.array([1,-1]),300,1050,BASELINE)
        self.assertTrue(z.ambiguous.all() and (z.why=='SL').all())
        self.assertEqual(z.fill.tolist(),[10025,9995])
        self.assertEqual(z.net.tolist(),[-1560,-1560])
    def test_gap_stop_and_timeout(self):
        m=SimpleNamespace(tm=np.array([120,180,7320]),s=np.array([20]*3),o=np.array([10000,9200,10200]),
                          h=np.array([10000,9300,12000]),l=np.array([10000,9100,9200]))
        z=paths(m,np.array([0]),np.array([1]),300,1050,BASELINE)
        self.assertEqual(z.net.iloc[0],-4185)
        m.o[1]=m.h[1]=m.l[1]=10000
        z=paths(m,np.array([0]),np.array([1]),300,1050,BASELINE)
        self.assertEqual(z.why.iloc[0],'Time')
        self.assertEqual(z.out.iloc[0],10195)
    def test_portfolio(self):
        t=pd.DataFrame(dict(entry=[0,500,3000,6000,87000],exit=[60,660,3060,7000,88000],
            net=[-2310]*5,fill=[5000]*5,stop=[4550]*5))
        self.assertEqual(book(t,10000,start=0).entry.tolist(),[0,3000,87000])
        self.assertEqual(book(t,1000,start=0).entry.tolist(),[0,87000])
    def test_brackets(self):
        for sl,tp in BRACKETS:
            for k in [BASELINE,STRESS]:
                win=(tp-k.slip)*5-k.fee
                loss=(sl+k.slip)*5+k.fee
                self.assertGreaterEqual(win/loss,3)
                self.assertGreaterEqual(win,5000)
    def test_ties_and_ask_only_ticks(self):
        # Ask spikes at the same millisecond can stop a short without changing bid OHLC.
        m=load('M1')[:1].copy()
        m['time']=0
        m['tick_volume']=2
        for k in ['open','high','low','close']:m[k]=100
        ticks=dict(ms=np.array([0,1,1]),bid=np.array([10000]*3),ask=np.array([10010,10500,10500]),isbid=np.array([True,False,True]))
        z=replay(SimpleNamespace(side=-1,entry=0,net=0),m,ticks)
        self.assertEqual((z['exit_type'],z['quotes']),('SL',2))
    def test_portfolio_audit(self):
        # Independent chronological breakout and order check, including all 876 filled trades.
        locked()
        source=load('M5'); hourly=load('H1'); minute=load('M1')
        t=source['time'].copy()
        hr=hourly['time'].copy()
        tm=minute['time'].copy()
        e20=ema(hourly['close'],20);e50=ema(hourly['close'],50);a=atr(hourly,20)
        for name,cost in [('base',BASELINE),('stress',STRESS)]:
            tr=pd.read_csv(OUT/('all_'+name+'.csv'))
            cooldown=0;prev=-1
            for row in tr.itertuples():
                time=int(pd.Timestamp(row.entry).timestamp())
                d=1 if row.side=='Long' else -1
                if time//86400!=prev:prev=time//86400;count=0
                count+=1
                self.assertLessEqual(count,2)
                self.assertGreaterEqual(time,cooldown)
                self.assertTrue(14*3600<time%86400<19*3600)
                day=time//86400*86400
                window=source[t.searchsorted(day+8*3600):t.searchsorted(day+14*3600)]
                limit=window['high'].max() if d==1 else window['low'].min()
                i=t.searchsorted(time)-1
                bar=source[i]
                self.assertEqual(bar['time']+300,time)
                self.assertLessEqual((source[i-1]['close']-limit)*d,0)
                self.assertGreater((bar['close']-limit)*d,0)
                self.assertGreater((bar['close']-bar['open'])*d,0)
                self.assertLessEqual(abs(bar['close']-bar['high' if d==1 else 'low']),.25*(bar['high']-bar['low']))
                k=hr.searchsorted(time-3600,side='right')-1
                self.assertTrue(a[k]>=4 and (e20[k]-e50[k])*d>0 and (e20[k]-e20[k-3])*d>0 and (hourly[k]['close']-e20[k])*d>0)
                j=tm.searchsorted(time)
                def spread(j):
                    prev=minute[j-1]['spread']
                    return (max(20,int(prev)+5) if prev>0 and tm[j]-tm[j-1]==60 else 50)+cost.extra
                self.assertLessEqual(spread(j)-cost.extra,50)
                entry=round(minute[j]['open']*100)+(spread(j) if d>0 else 0)+cost.slip*d
                self.assertAlmostEqual(row.fill,entry/100)
                while True:
                    x=minute[j]
                    px=lambda field:(round(x[field]*100)+(spread(j) if d<0 else 0)-entry)*d
                    op=px('open')
                    if op<=-450: result,points='SL',op
                    elif op>=1575:result,points='TP',1575
                    elif x['time']>=time+7200: result,points='Time',op
                    elif min(px('low'),px('high'))<=-450:result,points='SL',-450
                    elif max(px('low'),px('high'))>=1575:result,points='TP',1575
                    else:
                        j+=1
                        continue
                    break
                self.assertEqual(row.why,result)
                self.assertEqual(int(pd.Timestamp(row.exit).timestamp()),tm[j])
                self.assertAlmostEqual(row.net,((points-cost.slip)*5-cost.fee)/100)
                cooldown=tm[j]+1800
    def test_history(self):
        manifest=json.loads((CACHE/'data.json').read_text())
        for tf,info in manifest['frames'].items():
            with (CACHE/(tf+'.npy')).open('rb') as file:
                self.assertEqual(hashlib.file_digest(file,'sha256').hexdigest(),info['sha256'])
            a=load(tf)
            self.assertTrue(np.all(np.diff(a['time'])>0))
            self.assertLess(a['time'][-1],END)
if __name__=='__main__':unittest.main()
