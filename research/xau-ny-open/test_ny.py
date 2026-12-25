"""Synthetic edge cases exercise session logic without depending on trade outcomes."""
import unittest
from types import SimpleNamespace as S
import numpy as np
from strategy import Zone,Inventory,Session,direction,departures,calendar,clock
from replay import plan,price_path,choose,BASE,STRESS

def setup(d=1):
    day=Session(S(start=570,deadline=959,date='2026-03-20',open_server='15:30',close_ny='16:00'))
    zones=[Zone(1,575,590,10010,9990),Zone(-1,510,535,11100,11120)]
    if d<0:zones=[Zone(-z.side,z.origin,z.known,20000-z.front,20000-z.far) for z in zones]
    book=Inventory(sorted(zones,key=lambda z:z.known))
    book.update(535,10030,9970)
    def bar(i,o=9995,h=10020,l=9980,c=10000):
        if d<0:o,h,l,c=20000-o,20000-l,20000-h,20000-c
        hit=book.update(i+1,h,l)
        day.accept(i,o,h,l,c,hit,book)
    for i in range(570,585):bar(i)
    return day,book,bar
class TestNY(unittest.TestCase):
    def test_dst(self):
        rows=calendar().set_index('date')
        for day,server,utc in [('2026-03-06','16:30','14:30'),('2026-03-09','15:30','13:30'),
            ('2026-03-30','16:30','13:30'),('2026-10-26','15:30','13:30'),('2026-11-02','16:30','14:30'),
            ('2006-03-29','16:30','14:30'),('2011-05-06','15:30','13:30'),('2011-05-09','16:30','13:30')]:
            self.assertEqual((rows.loc[day].open_server,rows.loc[day].open_utc),(server,utc))
        self.assertEqual(rows.loc['2026-11-27'].deadline-rows.loc['2026-11-27'].start,209)
        self.assertNotIn('2026-12-25',rows.index)
        self.assertNotIn('2025-01-09',rows.index)
    def test_outside_close_and_wick(self):
        a,_,bar=setup()
        for i in range(585,590):bar(i,9995,10090,9950,10020)
        self.assertEqual(a.bias,0);self.assertEqual(a.log['wick_bars'],1)
        for i in range(590,595):bar(i,10011,10090,10011,10021)
        self.assertEqual(a.bias,1);self.assertEqual(a.broken,595)
        self.assertEqual(direction(9980,10020,9980),0)
        self.assertEqual(direction(9979,10020,9980),-1)
    def test_retest_mirror_both_sides(self):
        for d in [1,-1]:
            a,_,bar=setup(d)
            for i in range(585,590):bar(i,9995,10060,9980,10045)
            self.assertEqual(a.bias,d);self.assertFalse(a.entries)
            bar(590,10045,10050,9992,10003)
            self.assertFalse(a.entries)
            bar(591,10003,10022,9980,10019)
            p=a.entries[0]
            self.assertEqual((p['touch'],p['when'],p['broken']),(590,592,590))
            self.assertEqual(p['stop'],9979 if d>0 else 10021)
            self.assertEqual(p['aim'],11100 if d>0 else 8900)
            bar(592,10002,10056,9990,10052)
            self.assertEqual(len(a.entries),1)
    def test_missing_minute(self):
        a,_,bar=setup()
        bar(586)
        self.assertTrue(a.log['incomplete'])
        self.assertFalse(a.entries)
    def test_cancel_opposite(self):
        a,_,bar=setup()
        for i in range(585,590):bar(i,9995,10060,9980,10045)
        for i in range(590,595):bar(i,9990,9995,9960,9970)
        self.assertTrue(a.log['cancelled']);self.assertFalse(a.entries)
    def test_departure_is_future_safe(self):
        x=np.repeat([[100,102,98,99],[99,102,98,101],[101,102,98,100],[100,108,99,107]],5,axis=0)
        self.assertEqual(departures(np.arange(19),x[:19]),[])
        self.assertEqual(departures(np.arange(20),x),[Zone(1,10,20,101,98)])
    def test_book_priority_and_no_reuse(self):
        b=Inventory([Zone(-1,0,5,120,125),Zone(-1,5,10,115,118),Zone(-1,10,15,110,115)])
        for i in [5,10]:b.update(i,100,90)
        self.assertEqual(b.closest(-1).front,115)
        b.update(15,109,92)
        self.assertEqual(b.closest(-1).front,110)
        b.update(16,110,95)
        self.assertEqual(b.closest(-1).front,115)
        b.update(17,123,93)
        self.assertIsNone(b.closest(-1))
    def test_execution(self):
        e=S(d=1,aim=11200,stop=9800,date='2025-06-02')
        p,_=plan(e,10000,10025,BASE)
        self.assertEqual((p.entry,p.sl,p.tp,p.risk,p.profit),(10030,9800,11200,2420,11580))
        def replay(first,low,high):
            return price_path(e,p,BASE,np.array([low]),np.array([high]),np.array([first]),np.array([1]),10,True)[0]
        a=replay(-30,-250,1200)
        self.assertTrue(a['ambiguous']);self.assertEqual(a['net'],-2420)
        self.assertEqual(replay(-300,-450,1200)['net'],-3120)
        self.assertEqual(replay(1300,-450,1350)['net'],11580)
        self.assertIsNone(plan(e,10000,10051,BASE)[0])
        self.assertIsNone(plan(S(d=1,aim=0,stop=9800),10000,10010,BASE)[0])
    def test_ask_and_guard(self):
        e=S(d=-1,aim=8850,stop=10250,date='2025-06-02',start=0,when=5)
        a,_=plan(e,10000,10025,BASE)
        self.assertEqual((a.entry,a.sl,a.tp),(9995,10275,8875))
        a.net=-a.risk;a.date=e.date
        self.assertFalse(choose([(e,a,'OK')],'2025','2026',capital=800)[0])
        self.assertEqual(len(choose([(e,a,'OK')]*2,'2025','2026')[0]),1)
        a,_=plan(e,10000,10025,STRESS)
        self.assertEqual((a.entry,a.sl,a.tp),(9988,10287,8887))
if __name__=='__main__':unittest.main()
