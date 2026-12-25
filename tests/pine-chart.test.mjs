import test from 'node:test';
import assert from 'node:assert/strict';
import { runPineScript } from '../lib/pine-engine.mjs';
import { pineChartContext, pineLineData } from '../lib/pine-chart.mjs';
import { cleanInstrument } from '../lib/market-workspace.mjs';

const bar = (time) => ({ time, open: 9, high: 10, low: 8, close: 9.71, volume: 20 });
const chart = { frame: '1m', kind: 'Candles', symbol: 'TEST', digits: 2 };

test('line-break plots hide only the connecting segment across a missing value', () => {
  const data = [{ time: 1, value: 3 }, { time: 2, value: 4 }, { time: 3 }, { time: 4, value: 8 }];
  assert.deepEqual(pineLineData({ style: 'linebr', data }), [
    data[0], { ...data[1], color: 'transparent' }, data[2], data[3]
  ]);
  assert.equal(pineLineData({ data }), data);
});

test('Pine table reads the saved instrument, tick size and sparse chart interval', () => {
  const instrument = cleanInstrument({ id: 'a'.repeat(24), symbol: 'TEST', digits: 2, tickSize: 0.25, currency: 'EUR' });
  const result = runPineScript(`//@version=6
indicator("Details", overlay=true)
var table t = table.new(position.top_right, 2, 2, frame_color=color.yellow, frame_width=2)
if barstate.islast
    table.cell(t, 0, 0, syminfo.ticker + " " + syminfo.currency, text_halign=text.align_left, text_size=size.small)
    table.cell(t, 1, 0, str.tostring(timeframe.multiplier))
    table.cell(t, 0, 1, str.format_time(time_close, "HH:mm"))
    table.cell(t, 1, 1, str.tostring(math.round_to_mintick(close)))`,
  [bar(1704067200), bar(1704240000)], pineChartContext({ ...chart, ...instrument, offsetMinutes: 120 }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.tables.length, 1);
  const [table] = result.tables;
  assert.equal(table.position, 'top_right');
  assert.equal(table.cells[0][0].text_halign, 'left');
  assert.equal(table.cells[0][0].text_size, 'small');
  assert.deepEqual(table.cells.map(row => row.map(cell => cell.text)), [['TEST EUR', '1'], ['02:01', '9.75']]);
});

test('Pine time inputs use milliseconds and the broker clock handles daylight saving changes', () => {
  const start = Date.UTC(2026, 2, 9, 13, 30);
  const result = runPineScript(`//@version=6
indicator("Session")
start = input.time(0, "Start")
plot(hour(time) * 100 + minute(time))
plot(time >= start ? 1 : 0)`,
  [bar(Date.UTC(2026, 2, 6, 14, 30) / 1000), bar(start / 1000)], {
    ...pineChartContext({ ...chart, brokerTz: 'America/New_York', offsetMinutes: -300 }),
    inputOverrides: { Start: start }
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.plots.map(p => p.data.map(d => d.value)), [[930, 930], [0, 1]]);
});

test('Pine calendar frames use actual month boundaries and respect explicit candle closes', () => {
  const feb = Date.UTC(2024, 1, 1) / 1000;
  const mar = Date.UTC(2024, 2, 1) / 1000;
  for (const [frame, multiplier, close] of [
    ['1W', 1, feb + 604800], ['1M', 1, mar], ['3M', 3, Date.UTC(2024, 4, 1) / 1000],
    ['1Y', 12, Date.UTC(2025, 1, 1) / 1000], ['4h', 240, feb + 14400], ['30s', 30, feb + 30]
  ]) {
    const result = runPineScript('indicator("Calendar")\nplot(timeframe.multiplier)\nplot(time_close)',
      [bar(feb), { ...bar(mar), time_close: mar + 1 }], pineChartContext({ ...chart, frame }));
    assert.equal(result.ok, true, result.error);
    assert.equal(result.plots[0].data[0].value, multiplier, frame);
    assert.deepEqual(result.plots[1].data.map(d => d.value), [close * 1000, (mar + 1) * 1000], frame);
  }
});

test('Pine arrays, loop breaks and nonstandard chart detection survive multiple bars', () => {
  const result = runPineScript(`//@version=6
indicator("Array")
var array<float> samples = array.new<float>()
array.push(samples, close)
float sum = 0
for v in samples
    sum := sum + v
    if sum > 12
        break
plot(sum)
plot(chart.is_standard ? 1 : 0)`, [bar(60), bar(120), bar(180)], pineChartContext({ ...chart, kind: 'Renko' }));
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.plots.map(p => p.data.map(d => d.value)), [[9.71, 19.42, 19.42], [0, 0, 0]]);
  assert.equal(pineChartContext(chart).isStandard, true);
});

test('Pine fill recalculation can exit on the entry candle and charge cash per order', () => {
  const result = runPineScript(`//@version=6
strategy("Next open", calc_on_order_fills=true, process_orders_on_close=false, commission_type=strategy.commission.cash_per_order, commission_value=0.5)
if bar_index == 0
    strategy.entry("L", strategy.long, qty=2)
if strategy.position_size > 0
    strategy.exit("Exit", "L", limit=strategy.position_avg_price + 2, stop=strategy.position_avg_price - 2)`,
  [bar(60), { time: 120, open: 12, high: 15, low: 11, close: 14 }], { ...pineChartContext(chart), commissionPct: 0 });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.backtest.trades.length, 1);
  const [trade] = result.backtest.trades;
  assert.deepEqual([trade.entryTime, trade.exitTime, trade.entryPrice, trade.exitPrice], [120, 120, 12, 14]);
  assert.equal(trade.commission, 1);
  assert.equal(trade.pnl, 3);
});
