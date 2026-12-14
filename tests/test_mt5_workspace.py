import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bridge'))
import mt5_workspace as bridge


class DemoExecutionTest(unittest.TestCase):
    def setUp(self):
        self.info = SimpleNamespace(
            name='XAUUSD', trade_mode=bridge.mt5.SYMBOL_TRADE_MODE_FULL, point=0.01,
            trade_tick_size=0.01, trade_stops_level=5, trade_freeze_level=10,
            volume_min=0.01, volume_max=100.0, volume_step=0.01, filling_mode=2,
            trade_exemode=bridge.mt5.SYMBOL_TRADE_EXECUTION_MARKET,
        )
        self.terminal = SimpleNamespace(trade_allowed=True, tradeapi_disabled=False)
        self.account = SimpleNamespace(
            server='Fake-Demo', login=1, trade_mode=bridge.mt5.ACCOUNT_TRADE_MODE_DEMO,
            trade_allowed=True, trade_expert=True, currency='USD', margin_free=5000,
        )

    def test_stop_target_and_risk_sizing_for_both_sides(self):
        tick = SimpleNamespace(bid=100.00, ask=100.02)

        def profit(order_type, symbol, volume, entry, exit_price):
            direction = 1 if order_type == bridge.mt5.ORDER_TYPE_BUY else -1
            return round(direction * (exit_price - entry) * volume * 100, 2)

        for side in ('buy', 'sell'):
            with self.subTest(side=side), patch.object(bridge, 'current_tick', return_value=tick), \
                    patch.object(bridge.mt5, 'order_calc_profit', side_effect=profit), \
                    patch.object(bridge.mt5, 'order_calc_margin', return_value=25.0):
                request = {'side': side, 'preset': {'mode': 'risk', 'amount': 3.75, 'stopTicks': 20, 'targetTicks': 40}}
                order, preview = bridge.market_order(self.account, self.info, request)
                self.assertEqual(order['volume'], 0.18)
                self.assertEqual(preview['loss'], 3.60)
                self.assertEqual(preview['ratio'], 2)
                if side == 'buy':
                    self.assertLess(order['sl'], tick.bid)
                    self.assertGreater(order['tp'], tick.ask)
                else:
                    self.assertGreater(order['sl'], tick.ask)
                    self.assertLess(order['tp'], tick.bid)

    def test_only_a_matching_enabled_demo_account_reaches_the_order_sender(self):
        preset = {'mode': 'lots', 'amount': 0.02, 'stopTicks': 20, 'targetTicks': 40}
        command = {'accountKey': bridge.account_key(self.account), 'operation': 'open', 'side': 'buy',
                   'preset': preset, 'comment': 'AUexample'}
        opening = {'action': bridge.mt5.TRADE_ACTION_DEAL, 'sl': 99.0, 'tp': 102.0}
        fake_fill = SimpleNamespace(retcode=bridge.mt5.TRADE_RETCODE_DONE, comment='Done', order=4, deal=5,
                                    volume=0.02, price=100)
        with patch.object(bridge, 'instrument', return_value=self.info), \
                patch.object(bridge, 'market_order', return_value=(opening, {})), \
                patch.object(bridge.mt5, 'order_check', return_value=SimpleNamespace(retcode=0)), \
                patch.object(bridge, 'account_context', return_value=(self.terminal, self.account)), \
                patch.object(bridge.mt5, 'order_send', return_value=fake_fill) as submit:
            self.terminal.trade_allowed = False
            with self.assertRaises(bridge.Rejected):
                bridge.execute(self.terminal, self.account, command)
            submit.assert_not_called()
            self.terminal.trade_allowed = True
            with self.assertRaises(bridge.Rejected):
                bridge.execute(self.terminal, self.account, {**command, 'accountKey': 'other-account'})
            submit.assert_not_called()
            self.assertEqual(bridge.execute(self.terminal, self.account, command)['deal'], '5')
            submit.assert_called_once_with({**opening, 'comment': 'AUexample'})


if __name__ == '__main__':
    unittest.main()
