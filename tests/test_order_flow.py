import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bridge'))
import order_flow as flow
import mt5_bridge as bridge


def minute(t, o, h, low, c, ticks, real=0):
    return (t, o, h, low, c, ticks, real)


m1 = [('time', 'i8'), ('open', 'f8'), ('high', 'f8'), ('low', 'f8'), ('close', 'f8'),
      ('tick_volume', 'i8'), ('real_volume', 'i8')]


class ProfileTest(unittest.TestCase):
    def setUp(self):
        flow._cache.clear()
        flow._repair_at.clear()
        self.rates = np.array([minute(0, 10, 11, 10, 11, 2), minute(60, 9, 10, 9, 10, 2)], dtype=m1)
        self.ticks = np.array([(0, 10), (1, 11), (60, 9), (61, 10)], dtype=flow._fields)

    def test_tick_identity_row_edges_and_conservation(self):
        bars, delta = flow.aggregate(self.ticks, 1)
        self.assertEqual(bars[0]['rows'], [[9, 1, -1], [10, 2, 1], [11, 1, 1]])
        self.assertEqual(sum(d for _, d in delta), 1)
        self.assertEqual(flow.validate_minutes(self.ticks, self.rates, 0, 120), (2, []))
        self.assertEqual(flow.validate_minutes(self.ticks[:-1], self.rates, 0, 120), (2, [60]))
        self.assertEqual(flow.validate_minutes(self.ticks[:-1], self.rates, 0, 80), (1, []))
        self.ticks[2]['bid'] = 9.2
        self.assertEqual(flow.validate_minutes(self.ticks, self.rates, 0, 120), (2, [60]))

    def test_excluded_minutes_and_session_breaks_do_not_create_false_delta(self):
        updates = np.array([(0, 10), (1, 11), (120, 7), (121, 8), (86400, 9)], dtype=flow._fields)
        bars, delta = flow.aggregate(updates, 1, [60])
        self.assertEqual([d for _, d in delta], [1, 1, 0])
        self.assertEqual([b['delta'] for b in bars], [2, 0])

    def test_no_order_flow_from_m1_proxy(self):
        self.rates['real_volume'] = [100, 200]
        for real, total in [(True, 300), (False, 4)]:
            bars, delta = flow.from_minutes(self.rates, 1, real)
            self.assertEqual(delta, [])
            self.assertEqual(sum(r[1] for r in bars[0]['rows']), total)
            self.assertTrue(all(r[2] is None for r in bars[0]['rows']))

    def test_reader_retains_timestamp_ties_and_replaces_open_minutes(self):
        raw = np.array([(0, 10., 2), (1, 11., 6), (1, 10., 2), (2, 10., 4), (60, 9., 2),
                        (61, 10., 2), (62, 11., 2)], dtype=[('time','i8'),('bid','f8'),('flags','i8')])
        with patch.object(flow.mt5, 'copy_ticks_range', return_value=raw) as get:
            early = flow.read_day('a', 'XAUUSD', 0, 61)
            self.assertEqual(early['bid'].tolist(), [10, 11, 10, 9])
            late = flow.read_day('a', 'XAUUSD', 0, 62)
            self.assertEqual(late['bid'].tolist(), [10, 11, 10, 9, 10])
            replay = flow.read_day('a', 'XAUUSD', 0, 60)
            self.assertEqual(replay['bid'].tolist(), [10, 11, 10])
            self.assertEqual(get.call_count, 2)
            flow.read_day('b', 'XAUUSD', 0, 60)
            self.assertEqual(get.call_count, 3)

    def test_row_size_respects_minimum_tick_and_bounds(self):
        info = SimpleNamespace(name='XAUUSD', trade_tick_size=.01, digits=2)
        self.assertEqual(flow.row_width(info, 0, 3000, 3100), 1)
        self.assertEqual(flow.row_width(info, .012, 3000, 3001), .02)
        self.assertGreaterEqual(flow.row_width(info, .01, 1, 601), 2)

    def test_30_second_bars_count_only_matching_events_and_keep_time_ties(self):
        raw = np.array([(10,10.,2), (10,11.,6), (20,11.,4), (30_000,8.,2), (60_000,12.,2)],
                       dtype=[('time_msc','i8'),('bid','f8'),('flags','i8')])
        with patch.object(bridge.mt5,'copy_ticks_range',return_value=raw), \
             patch.object(bridge,'to_utc_msc',side_effect=int):
            bars, err = bridge.tick_bars('XAUUSD',0,60,'bid')
        self.assertIsNone(err)
        self.assertEqual([(v['time'],v['open'],v['close'],v['tick_volume']) for v in bars],
                         [(0,10,11,2),(30,8,8,1)])

    def test_missing_tick_archive_uses_candles_without_inventing_direction(self):
        info = SimpleNamespace(name='TEST', trade_tick_size=.01, digits=2, chart_mode=0)
        request = dict(feed='test', mode='session', end=120, zones=False, width=1)
        with patch.object(flow.mt5,'copy_rates_from',return_value=self.rates[:1]), \
             patch.object(flow.mt5,'copy_rates_range',return_value=self.rates), \
             patch.object(flow.mt5,'copy_ticks_range',return_value=None), \
             patch.object(flow,'to_broker_dt',side_effect=flow.stamp), \
             patch.object(flow,'to_utc_sec',side_effect=int):
            result = flow.capture(info,request)
        self.assertEqual(result['basis'],'tick-m1')
        self.assertEqual(result['delta'],[])
        self.assertEqual(sum(row[1] for row in result['bars'][0]['rows']),4)

    def test_partial_or_estimated_switch_at_five_percent(self):
        info = SimpleNamespace(name='TEST', trade_tick_size=.01, digits=2, chart_mode=0)
        request = dict(feed='test', mode='session', end=1200, zones=False, width=1)
        bars = np.array([minute(i*60,10,11,10,11,2) for i in range(20)],dtype=m1)
        updates = np.array([(i*60+j,10+j) for i in range(20) for j in range(2)],dtype=flow._fields)
        for n,expected in [(1,'bid'),(2,'tick-m1')]:
            with patch.object(flow.mt5,'copy_rates_from',return_value=bars[:1]), \
                 patch.object(flow.mt5,'copy_rates_range',return_value=bars), \
                 patch.object(flow,'read_day',return_value=np.delete(updates,[5,7][:n])), \
                 patch.object(flow,'to_broker_dt',side_effect=flow.stamp), \
                 patch.object(flow,'to_utc_sec',side_effect=int):
                result=flow.capture(info,request)
            self.assertEqual(result['gaps'],[120,180][:n])
            self.assertEqual(result['basis'],expected)
            self.assertEqual(len(result['delta']),19 if n==1 else 0)
            self.assertEqual(sum(row[1] for row in result['bars'][0]['rows']),38 if n==1 else 40)

    def test_minute_fallback_excludes_incomplete_replay_bar(self):
        info = SimpleNamespace(name='TEST', trade_tick_size=.01, digits=2, chart_mode=1)
        request = dict(feed='test', mode='session', end=90, zones=False, width=1)
        with patch.object(flow.mt5,'copy_rates_from',return_value=self.rates[:1]), \
             patch.object(flow.mt5,'copy_rates_range',return_value=self.rates), \
             patch.object(flow,'to_broker_dt',side_effect=flow.stamp), \
             patch.object(flow,'to_utc_sec',side_effect=int):
            result = flow.capture(info,request)
        self.assertEqual(result['bars'][0]['low'],10)
        self.assertEqual(result['delta'],[])
        self.assertEqual(result['basis'],'tick-m1')


if __name__ == '__main__':
    unittest.main()
