"""Synthetic edge cases and no-lookahead tests for the M1 planner."""
import unittest
from shortlist import *
def path(op,hi,lo,cl=None,tm=None):
    size=len(op)
    if tm is None:tm=sec('2021-06-07')+np.arange(size)*60
    if cl is None:cl=op
    return SimpleNamespace(M1=Bars('M1',tm,op,hi,lo,cl,np.ones(size),np.full(size,15)))
def request(m,side,j=1,edge=10000):
    return pd.DataFrame(dict(d=[side],j=[j],when=[m.M1.t[j]],edge=[edge],far=[edge-side*80],
        wick=[edge-side*90],m1atr=[120],H1_atr=[700],known=[m.M1.t[j]-120]))
def series(side):
    times=sec('2022-04-19')+np.arange(55)*60
    quote=np.array([[10100,10150,10060,10110]]*len(times))
    quote[25:29]=[[10085,10140,10001,10041],[10041,10080,9910,10060],
        [10060,10115,10040,10090],[10090,10195,10075,10176]]
    quote[29]=[10176,10223,10135,10184]
    o,h,l,c=quote.T
    if side<0:o,h,l,c=20000-o,20000-l,20000-h,20000-c
    m=path(o,h,l,c,times)
    zone=pd.DataFrame(dict(source=['Manual'],d=[side],formed=[times[10]],known=[times[25]],expires=[times[45]],
        edge=[10000],far=[10000-80*side],zvol=[200],departure=[1.3]))
    return m,zone
class Rules(unittest.TestCase):
    def test_closed_context(self):
        m=path([10000]*10,[10100]*10,[9900]*10)
        t=m.M1.t[5]
        self.assertEqual(m.M1.ix(t),4)
        self.assertEqual(m.M1.ix(t+59),4)
        self.assertEqual(m.M1.ix(t+60),5)
    def test_rejection_and_further_touch_are_symmetric(self):
        for d in [1,-1]:
            m,z=series(d);first=touch(m,z)
            self.assertEqual(int(first[0]),26)
            s=confirm(m,z,first)
            self.assertEqual(set(s.trigger),set(CONFIRMS))
            self.assertEqual(int(s[s.trigger=='Shift'].j.iloc[0]),29)
            self.assertEqual(int(s[s.trigger=='Second touch'].j.iloc[0]),30)
            self.assertTrue((s.when==s.signal+60).all())
            self.assertTrue((s.known<=s.touch).all())
    def test_wick_excess_or_lost_close_cancel(self):
        m,z=series(1)
        m.M1.l[26]=9800
        self.assertFalse(len(confirm(m,z,touch(m,z))))
        m,z=series(1)
        m.M1.l[26]=9860;m.M1.c[26]=9880
        self.assertFalse(len(confirm(m,z,touch(m,z))))
    def test_too_late(self):
        m,z=series(1);z.expires=m.M1.t[26]
        self.assertEqual(touch(m,z)[0],-1)
        m,z=series(1)
        t=confirm(m,z,touch(m,z),Detector(confirm=2))
        self.assertFalse((t.trigger=='Shift').any())
    def test_intervening_missing_minute(self):
        m,z=series(1)
        m.M1.t[28:]+=60
        t=confirm(m,z,touch(m,z))
        self.assertFalse((t.trigger=='Shift').any())
    def test_ambiguous_candle_stop_first_both_sides(self):
        m=path([10000]*4,[12000]*4,[8000]*4)
        for side in [1,-1]:
            o=bar_orders(m,request(m,side)).iloc[0]
            self.assertTrue(o.ambiguous)
            self.assertEqual((o.result,o.net),('Stop',-1560))
            self.assertEqual(o.fill,10025 if side>0 else 9995)
    def test_slippage_and_profits(self):
        for side in [1,-1]:
            m=path([10000]*4,[11600 if side>0 else 10000]*4,[8400 if side<0 else 10000]*4)
            z=bar_orders(m,request(m,side),Bracket(stop=350)).iloc[0]
            self.assertEqual((z.result,z.net,z.risk,z.planned),('Target',6065,1810,6065))
    def test_preceding_spread_and_gap(self):
        m=path([10000,10000,9350],[10010,10020,9400],[9990,9980,9300])
        a=m.M1
        a.sp[1]=2345
        t=bar_orders(m,request(m,1)).iloc[0]
        self.assertEqual((t.fill,t.exit_price,t.net),(10025,9345,-3435))
    def test_last_bar_not_falsely_closed(self):
        m=path([10000]*8,[10010]*8,[9990]*8)
        ords=bar_orders(m,request(m,1))
        self.assertFalse(ords.closed.iloc[0])
        self.assertEqual(len(schedule(ords)),0)
        self.assertEqual(len(schedule(ords,include_open=True)),1)
    def test_timeout_at_open(self):
        m=path([10000,10000,10000,10075],[10010,10010,10010,11500],[9990,9990,9990,8000])
        o=bar_orders(m,request(m,1),Bracket(max_hold=2)).iloc[0]
        self.assertEqual((o.result,o.exit_price,o.net),('Time',10070,190))
    def test_spread_clearance(self):
        for d in [1,-1]:
            m=path([10000]*4,[10200]*4,[9800]*4)
            z=bar_orders(m,request(m,d,edge=10000-270*d),Bracket(room='Edge')).iloc[0]
            self.assertFalse(z.eligible)
            z=bar_orders(m,request(m,d,edge=10000-250*d),Bracket(room='Edge')).iloc[0]
            self.assertTrue(z.eligible)
    def test_risk_limits_cooldown(self):
        row=pd.DataFrame(dict(d=1,eligible=True,known=0,when=[0,500,3000,6000,87000],out=[60,660,3060,7000,88000],
            net=[-2310]*5,risk=2310,closed=True))
        self.assertEqual(schedule(row,10000).when.tolist(),[0,3000,87000])
        self.assertEqual(schedule(row,1000).when.tolist(),[0,87000])
        self.assertEqual(len(schedule(row,500)),0)
    def test_conflicting_orders(self):
        one=bar_orders(path([10000]*4,[12000]*4,[8000]*4),request(path([10000]*4,[12000]*4,[8000]*4),1))
        self.assertEqual(len(schedule(pd.concat([one,one.assign(d=-1)]))),0)
        self.assertEqual(len(schedule(pd.concat([one,one]))),1)
    def test_screen_temporal_integrity(self):
        for file in (CACHE/'dev').glob('*.parquet'):
            t=pd.read_parquet(file)
            self.assertTrue((t.known<=t.touch).all() and (t.touch<=t.signal).all() and (t.when==t.signal+60).all())
            self.assertTrue((t.when<TUNE).all())
            self.assertTrue((((t.signal_bid-t.edge)*t.d)>0).all())
    def test_higher_timeframe_prefix(self):
        # The same event must be recoverable from the history visible at entry.
        raw=prep_dev()
        s=raw[(raw.when>=sec('2020-04-01'))&(raw.when<sec('2020-06-01'))&(raw.trigger==SH)]
        for name in SOURCES:
            q=s[s.source==name]
            self.assertTrue(len(q)>0)
            ref=q.iloc[-1]
            z=Market(start=sec('2019-01-01'),until=int(ref.when)+60)
            r=signals_for(z,source=[name])
            event=r[(r.known==ref.known)&(r.trigger==SH)&(r.d==ref.d)]
            self.assertEqual(len(event),1)
            for field in ['formed','signal','when','edge','far','wick','touch','spread']:
                self.assertEqual(event.iloc[0][field],ref[field])
if __name__=='__main__':unittest.main()
