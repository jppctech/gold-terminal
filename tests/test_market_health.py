import queue
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bridge'))
import mt5_bridge as live
import mt5_workspace as workspace


class MarketHistoryTest(unittest.TestCase):
    def test_sleeping_retry_does_not_block_deep_history_or_refreshes(self):
        commands = queue.Queue()
        commands.put({'type': 'coverage', 'frames': []})
        clock = Mock()
        clock.monotonic.return_value = 100
        clock.time.return_value = 1704067200

        def advance(_seconds):
            clock.monotonic.return_value += 1
            if clock.monotonic.return_value >= 106:
                raise StopIteration()

        clock.sleep.side_effect = advance
        api = Mock(RES_S_OK=1)
        api.initialize.return_value = True
        api.terminal_info.return_value = SimpleNamespace(connected=True, maxbars=100000)
        api.account_info.return_value = SimpleNamespace(server='Demo')
        api.symbol_info.return_value = SimpleNamespace(
            chart_mode=0, trade_contract_size=100, point=0.01, digits=2,
            volume_min=0.01, volume_step=0.01)
        api.symbol_info_tick.return_value = None
        with patch.object(live, 'mt5', api), patch.object(live, 'time', clock), \
                patch.object(live, 'FRAMES', {'1m': 'M1', '5m': 'M5'}), \
                patch.object(live, 'select_symbol', return_value='XAUUSD'), \
                patch.object(live, 'rates', return_value=([], None)) as rates, \
                patch.object(live, 'rates_before', return_value=([], None)) as older, \
                patch.object(live, 'emit') as emit, self.assertRaises(StopIteration):
            live.run('history', commands)

        self.assertEqual([call.args[1] for call in older.call_args_list[:2]], ['1m', '5m'])
        rates.assert_any_call('XAUUSD', '1m', 5)
        rates.assert_any_call('XAUUSD', '5m', 5)
        pending = [call.kwargs['pendingFrames'] for call in emit.call_args_list if call.args[0] == 'health']
        self.assertEqual(set(pending[-1]), {'1m', '5m'})
        api.shutdown.assert_called_once()

    def test_weekend_tick_chart_uses_last_broker_tick_and_complete_boundaries(self):
        info = SimpleNamespace(name='STOCK', chart_mode=1)
        friday = 1704470417
        with patch.object(workspace.mt5, 'symbol_info_tick', return_value=SimpleNamespace(time_msc=1)), \
                patch.object(workspace, 'to_utc_msc', return_value=friday * 1000 + 350), \
                patch.object(workspace.time, 'time', return_value=friday + 2 * 86400), \
                patch.object(workspace, 'tick_bars', return_value=([{'close': 3}], None)) as ticks:
            rows, error = workspace.recent_tick_bars(info, None, 1500)
        self.assertIsNone(error)
        self.assertEqual(rows[0]['close'], 3)
        symbol, start, stop, basis = ticks.call_args.args
        self.assertEqual((symbol, stop, basis), ('STOCK', friday + 1, 'last'))
        self.assertEqual(start % 30, 0)
        self.assertLessEqual(stop - start, 7200)

    def test_paging_across_session_break_uses_minute_history_only_to_find_ticks(self):
        info = SimpleNamespace(name='STOCK', chart_mode=0)
        before = 1704720600
        previous_minute = 1704488340
        ticks_only = [{'time': previous_minute + 30, 'close': 11.2}]
        with patch.object(workspace, 'rates_before', return_value=([{'time': previous_minute}], None)), \
                patch.object(workspace, 'tick_bars', side_effect=[([], None), (ticks_only, None)]) as ticks:
            rows, error = workspace.recent_tick_bars(info, before, 1500)
        self.assertIsNone(error)
        self.assertEqual(rows, ticks_only)
        self.assertEqual(ticks.call_args_list[0].args[2], before)
        self.assertEqual(ticks.call_args_list[1].args[2:], (previous_minute + 60, 'bid'))

    def test_tick_connection_error_is_preserved(self):
        info = SimpleNamespace(name='STOCK', chart_mode=0)
        failure = (-10004, 'Disconnected')
        with patch.object(workspace, 'tick_bars', return_value=(None, failure)), \
                patch.object(workspace, 'rates_before') as minutes:
            self.assertEqual(workspace.recent_tick_bars(info, 1704720600, 150), (None, failure))
            self.assertEqual(workspace.recent_tick_bars(info, 0, 150), ([], None))
            minutes.assert_not_called()


class DemoStatusTest(unittest.TestCase):
    def test_specific_disabled_reasons_and_demo_only_balances(self):
        terminal = SimpleNamespace(trade_allowed=True, tradeapi_disabled=False)
        account = SimpleNamespace(server='Test', login=100, trade_mode=workspace.mt5.ACCOUNT_TRADE_MODE_DEMO,
                                  currency='USD', balance=3000, equity=2950, margin_free=2700,
                                  trade_allowed=True, trade_expert=True)
        enabled = workspace.trade_status(terminal, account)
        self.assertTrue(enabled['allowed'])
        self.assertIsNone(enabled['disabledReason'])
        self.assertEqual((enabled['balance'], enabled['equity'], enabled['marginFree']), (3000, 2950, 2700))
        for owner, key, value, text in [
            (terminal, 'trade_allowed', False, 'Automated trading'),
            (terminal, 'tradeapi_disabled', True, 'Python'),
            (account, 'trade_expert', False, 'broker'),
            (account, 'trade_allowed', False, 'account'),
        ]:
            with self.subTest(key=key), patch.object(owner, key, value):
                blocked = workspace.trade_status(terminal, account)
                self.assertFalse(blocked['allowed'])
                self.assertIn(text, blocked['disabledReason'])
        account.trade_mode = workspace.mt5.ACCOUNT_TRADE_MODE_REAL
        real = workspace.trade_status(terminal, account)
        self.assertFalse(real['allowed'])
        self.assertFalse(real['demo'])
        self.assertFalse({'balance', 'equity', 'marginFree'}.intersection(real))


if __name__ == '__main__':
    unittest.main()
