"""Execution invariants using manually priced paths, both directions and timing."""
import unittest
import numpy as np
import pandas as pd
from quotes import DTYPE, DAY, tick_orders,tick_schedule,prices,mark_risk
from simulation import Bracket,NORMAL,ADVERSE,Costs
from history import sec,ymd
D=sec('2023-11-01')
def signal(side=1,at=D):
    return pd.DataFrame([dict(d=side,when=at,known=at-180,edge=10000,wick=10000,far=10000,signal=at-60,m1atr=45,H1_atr=600)])
def tape(*items):
    return np.array([(ms,b,a,True) for ms,b,a in items],dtype=DTYPE)
def paper(data,side=1,at=D,br=Bracket(),cost=NORMAL,log=None):
    def source(day):return data if day==D else None
    return tick_orders(signal(side,at),br,cost,loader=source,log={} if log is None else log,return_marks=True)
class TickPath(unittest.TestCase):
    def test_buy_ask_entry_sell_to_bid(self):
        t,marks=paper(tape((245,9980,10000),(250,10000,10015),(300,11069,11089),(355,11070,11081)))
        v=t.iloc[0]
        self.assertEqual((v.fill,v.TP,v.exit_price,v.net,v.delay_ms),(10020,11070,11065,5190,250))
        self.assertEqual(v.ticks,3)
        self.assertFalse(v.overnight)
        self.assertEqual(list(marks[0]),[-160,5185,5190])
    def test_short_bid_entry_buy_at_ask(self):
        t,_=paper(tape((300,10000,10016),(330,8930,8946),(400,8900,8920)),-1)
        v=t.iloc[0]
        self.assertEqual((v.fill,v.TP,v.exit_price,v.net,v.ticks),(9995,8945,8950,5190,3))
    def test_stop_on_spread_spike(self):
        t,_=paper(tape((300,10000,10016),(350,10000,10375),(900,8500,8520)),-1)
        v=t.iloc[0]
        self.assertEqual((v.result,v.net,v.adverse,v.exit_price),('Stop',-1960,-1960,10380))
        self.assertGreater(-v.net,v.risk)
    def test_profit_not_overpaid_on_slip_or_gap(self):
        t,_=paper(tape((800,10000,10010),(900,14000,14020)),cost=ADVERSE)
        v=t.iloc[0]
        self.assertEqual(v.net,(1050-12)*5-50)
        self.assertEqual((v.fill,v.tp),(10034,1050))
    def test_first_tick_after_fill_latency(self):
        t,_=paper(tape((749,7000,7010),(751,9000,9020),(760,8500,8530)),cost=ADVERSE)
        v=t.iloc[0]
        self.assertEqual((v.delay_ms,v.fill),(751,9044))
    def test_invalid_spread_or_late(self):
        t,_=paper(tape((250,10000,10051)))
        self.assertEqual(t.quality.iloc[0],'Spread')
        t,_=paper(tape((10001,10000,10015)))
        self.assertEqual(t.quality.iloc[0],'Delayed')
    def test_incomplete_timeout(self):
        t,_=paper(tape((300,10000,10010),(1200,10060,10080)))
        self.assertFalse(t.closed.iloc[0])
        self.assertEqual(len(tick_schedule(t)),0)
        self.assertEqual(len(tick_schedule(t,include_open=True)),1)
    def test_expiration_and_stop_priority(self):
        for bid,kind,pl in [(10100,'Time',365),(9690,'Stop',-1685),(11200,'Target',5190)]:
            t,_=paper(tape((300,10000,10010),(60000,bid,bid+10)),br=Bracket(max_hold=1))
            v=t.iloc[0]
            self.assertEqual((v.result,v.net),(kind,pl))
    def test_same_millisecond_order(self):
        u=tape((500,10000,10010),(501,9750,9760),(501,9500,9510),(501,11200,11210))
        t,_=paper(u)
        self.assertEqual(t.iloc[0].result,'Stop')
        self.assertEqual(t.iloc[0].ticks,3)
    def test_gap_flags_and_coverage(self):
        t,_=paper(tape((300,10000,10010),(200000,11080,11100)),log={ymd(D):dict(bad=[D+60])})
        self.assertTrue(t.iloc[0].gap)
        self.assertEqual((t.iloc[0].bad_minutes,t.iloc[0].quality),(1,'Unverified M1'))
    def test_skip_bad_wick(self):
        df=signal(-1)
        df['wick']=10300
        t,_=tick_orders(df,Bracket(room='Wick'),loader=lambda day:tape((400,10000,10010)) if day==D else None,log={})
        self.assertFalse(t.iloc[0].eligible)
    def test_overnight_opening_slip(self):
        def load(day):
            if day==D:return tape((250,10000,10020))
            if day==D+DAY:return tape((6000,9500,9550))
        t,_=tick_orders(signal(),Bracket(),loader=load,log={})
        v=t.iloc[0]
        self.assertTrue(v.overnight and v.gap)
        self.assertEqual((v.exit_price,v.net),(9495,-2685))
    def test_marks_and_order_of_highs(self):
        t,z=paper(tape((300,10000,10010),(400,10700,10712),(1800,9615,9640)))
        v=t.iloc[0]
        self.assertEqual(v.net,-2060)
        score=mark_risk(tick_schedule(t),z)
        self.assertEqual(score['end'],9979.4)
        self.assertEqual(score['daily_usd'],20.6)
        self.assertEqual(score['peak_usd'],54.25)
        self.assertGreater(score['tick_dd'],score['tick_daily'])
    def test_max_two_and_cooldown_millisecond(self):
        base,_=paper(tape((300,10000,10020),(600,9725,9730)))
        def shift(ms):
            a=base.copy()
            for key in ['when','out']:a[key]+=ms//1000
            a['entry_ms']+=ms;a['exit_ms']+=ms
            return a
        book=pd.concat([base,shift(1800000),shift(1860000),shift(4200000)],ignore_index=True)
        self.assertEqual(tick_schedule(book).when.tolist(),[D,D+1860])
        self.assertEqual(len(tick_schedule(book,capital=840)),1)
        self.assertEqual(len(tick_schedule(book,capital=400)),0)
    def test_contradictory_sides(self):
        left,_=paper(tape((300,10000,10020),(600,9725,9730)))
        right=left.assign(d=-1)
        self.assertEqual(len(tick_schedule(pd.concat([left,right],ignore_index=True))),0)
        self.assertEqual(len(tick_schedule(pd.concat([left,left],ignore_index=True))),1)
if __name__=='__main__':unittest.main()
