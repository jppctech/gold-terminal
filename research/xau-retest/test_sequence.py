from test_rules import path
from liquidity import *
import unittest

class SequenceChecks(unittest.TestCase):
    def sample(self,d=1):
        a=np.array([[10000,10015,9980,10002]]*240)
        a[128:133]=[[10001,10006,9950,9984],[9984,10012,9978,10001],
                    [10000,10056,9996,10049],[10049,10070,10041,10052],[10020,10055,9990,10046]]
        o,h,l,c=a.T
        if d<0:o,h,l,c=20000-o,20000-l,20000-h,20000-c
        return path(o,h,l,c)
    def test_sequence_timing_on_both_sides(self):
        for d in (1,-1):
            m=self.sample(d)
            p=Sequence(lookback=120)
            z=breaks(m,d,p)
            self.assertEqual(len(z),1)
            self.assertEqual((z.sweep[0],z.reclaimed[0],z.thrust[0],z.origin[0]),(128,128,130,128))
            s=next(x for x in bands(m,z,d,p) if x.source.iloc[0]=='Opposing candle')
            self.assertEqual(int(s.j.iloc[0]),133)
            self.assertEqual(int(s.known.iloc[0]),int(m.M1.t[131]))
            self.assertEqual(int(s.touch.iloc[0]),int(m.M1.t[132]))
    def test_missing_time_rejects(self):
        m=self.sample()
        m.M1.t[130:]+=60
        self.assertEqual(len(breaks(m,1,Sequence(lookback=120))),0)
    def test_strict_precedence(self):
        for n in LOOKBACKS:
            s=pd.read_parquet(CACHE/f'second_{n}.parquet')
            self.assertTrue(((s.formed<=s.reclaimed)&(s.reclaimed+60<s.known)&(s.known<=s.touch)&
                (s.touch<=s.signal)&(s.signal+60==s.when)&(s.when<TUNE)).all())
    def test_untouched_prefix(self):
        s=pd.read_parquet(CACHE/'second_120.parquet')
        r=Rule(n=120,band='Opposing candle',first=14,stop=Bracket(mode='Adaptive',room='Wick'))
        early=qualified(s,r,['depth','band'])
        q=early[early.when>=sec('2020-01-01')].iloc[0]
        m=Market(start=sec('2019-01-01'),until=int(q.when)+60)
        z=scan(m,r.sequence())
        c=qualified(z,r,['depth','band'])
        now=c[c.when==q.when].iloc[0]
        for k in ['level','formed','reclaimed','known','signal','edge','far','touch','wick','d','spread']:
            self.assertEqual(q[k],now[k])
if __name__=='__main__':unittest.main()
