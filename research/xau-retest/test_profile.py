"""TPO and activity rows, hand verification and end-of-prefix invariance."""
from distribution import *
from profile_test import get_third
from market import Bars,Market,frame,TIME
from history import sec,fmt,DAY
from evaluate import read_book
import unittest

def sample(t,lo,hi,v=None):
    return Bars('M1',t,lo,hi,lo,hi,[1]*len(t) if v is None else v,[15]*len(t))
class ValueTests(unittest.TestCase):
    def test_tpo_counts_once_per_30_minutes(self):
        b=sample([0,60,120,1800,3600],[100,100,100,120,120],[100,100,100,120,120])
        self.assertEqual(profile(b,0,5,10,'Time',.5)[:3],(120,130,120))
        self.assertEqual(profile(b,0,5,10,'Ticks',.5)[:3],(100,110,100))
    def test_weight_each_row_uniformly(self):
        b=sample([0,60],[100,120],[139,129],[8,3])
        self.assertEqual(profile(b,0,2,10,'Ticks'),(110,140,120,round(9/11,6)))
    def test_tie_goes_nearer_then_down(self):
        b=sample([0,1800,3600],[100,110,120],[119,129,129])
        self.assertEqual(profile(b,0,3,10,'Time'),(110,130,110,.8))
        b=sample([0,1800],[100,110],[129,119])
        self.assertEqual(profile(b,0,2,10,'Time'),(100,120,110,.75))
    def test_profile_never_uses_trading_window(self):
        market=Market(until=sec('2024-10-31'),start=sec('2024-01-01'))
        t=areas(market,'Time','Session')
        self.assertTrue(len(t)>250)
        self.assertTrue((t.sample_end==t.session).all())
        self.assertTrue((t.val<=t.poc).all() and (t.vah>t.poc).all())
        for case in ['Outside','Inside']:
            z=departures(market,t,'Time','Session',case)
            self.assertTrue((z.known>=z.session+300).all())
            self.assertTrue((z.known<z.expires).all())
            self.assertTrue((z.departure>=.35).all())
            self.assertTrue(((z.edge-z.far)*z.d==2*z.step).all())
    def test_rules_match_truncated_prefix(self):
        rule,_=get_third()
        df=read_book('C')
        for d in [1,-1]:
            row=df[(df.when>=RECENT)&(df.d==d)].iloc[-1]
            # Perturb the timestamp-only bar by a huge amount, keep the spread of the last completed minute.
            t=int(row.when)
            m=Market(start=t//DAY*DAY-140*DAY,until=t+60)
            for f in ('o','h','l','c'):
                col=getattr(m.M1,f).copy()
                col[-1]=col[-2]+22000
                setattr(m.M1,f,col)
            z=admitted(m,rule)
            same=z.loc[(z.when==t)&(z.d==d)]
            self.assertEqual(len(same),1)
            for key in ['val','vah','poc','known','edge','far','touch','signal','spread','signal_bid']:
                self.assertEqual(row[key],same.iloc[0][key])
    def test_bracket_at_higher_costs(self):
        for key in ['A','B','C']:
            for f in ['bars','ticks']:
                t=read_book(key,f,'adverse')
                self.assertTrue(((t.planned>=t.risk*3)&(t.tp>=1000)).all())
                self.assertTrue(((t['fill']-t.SL)*t.d==t.sl).all())
                self.assertTrue(((t.TP-t['fill'])*t.d==t.tp).all())
if __name__=='__main__':unittest.main()
