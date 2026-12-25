import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGoldLiquiditySweep, prepareGoldLiquiditySweep } from '../lib/gold-liquidity-sweep.mjs';
import { createGoldBacktest } from '../lib/gold-session-backtest.mjs';
import { GOLD_LIQUIDITY_INDICATOR } from '../lib/indicators.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';

const start = Date.UTC(2026, 5, 4, 12) / 1000;
const reclaim = start + 3600;
const bar = (time, [open, high, low, close]) => ({ time, open, high, low, close });

function fixture(side = 1) {
  const hours = [
    [2397, 2402, 2395, 2399], [2398, 2400, 2391, 2393], [2393, 2399, 2390, 2395],
    [2394, 2405, 2394, 2404], [2404, 2413, 2401, 2411], [2411, 2424, 2408, 2418],
    [2418, 2420, 2410, 2414], [2414, 2418, 2403, 2405], [2405, 2410, 2391, 2400],
    [2400, 2408, 2395, 2405], [2405, 2415, 2404, 2410], [2410, 2412, 2398, 2400],
    [2400, 2405, 2389, 2402], [2402, 2408, 2393, 2395]
  ].map((values, i) => bar(start + (i - 12) * 3600, values));
  const fours = Array.from({ length: 25 }, (_, i) => {
    const close = 2300 + Math.floor(i / 6) * 12 + [0, 6, 12, 5, -4, -9][i % 6];
    return bar(start + (i - 24) * 14400, [close, close + 2, close - 2, close]);
  });
  const fives = [
    [2400, 2401, 2398, 2399], [2399, 2402, 2398, 2400], [2400, 2403, 2399, 2401],
    [2401, 2402, 2398, 2400], [2400, 2401, 2397, 2399], [2399, 2400, 2395, 2396],
    [2396, 2397, 2389, 2394], [2394, 2398, 2393, 2397], [2397, 2399, 2396, 2398],
    [2398, 2400, 2397, 2399], [2399, 2401, 2398, 2400], [2400, 2402.4, 2399, 2402],
    [2402, 2404.8, 2401.8, 2404.5], [2404.5, 2408, 2404.3, 2407],
    [2407, 2407.1, 2401, 2401.5], [2401.5, 2402, 2393.2, 2393.5],
    [2393.5, 2396.15, 2393.2, 2395.5], [2395.5, 2397, 2395, 2396]
  ].map((values, i) => bar(start + i * 300, values));
  const minutes = fives.flatMap(five => {
    const prices = [five.open, five.low, five.open, five.high, five.close, five.close];
    return prices.slice(0, -1).map((open, i) =>
      bar(five.time + i * 60, [open, Math.max(open, prices[i + 1]), Math.min(open, prices[i + 1]), prices[i + 1]]));
  });
  Object.assign(minutes[65], bar(minutes[65].time, [2404.5, 2405.2, 2404.3, 2405.1]));
  Object.assign(minutes[80], bar(minutes[80].time, [2393.5, 2395.2, 2393.2, 2395.1]));
  if (side < 0) {
    for (const candle of [...hours, ...fours, ...fives, ...minutes]) {
      const flip = price => Number((4800 - price).toFixed(2));
      [candle.open, candle.high, candle.low, candle.close] = [
        flip(candle.open), flip(candle.low), flip(candle.high), flip(candle.close)
      ];
    }
  }
  return { frames: { '4h': fours, '1h': hours, '5m': fives }, minutes };
}

const read = (input, asOf = start + 5280) => analyzeGoldLiquiditySweep(input, { asOf, tickSize: .01 });

test('closed range sweeps can produce separate confirmation and pullback models on each side', () => {
  for (const side of [1, -1]) {
    const result = read(fixture(side));
    assert.equal(result.sweeps.length, 1);
    assert.equal(result.sweeps[0].time, reclaim);
    assert.equal(result.sweeps[0].zone.kind, 'FVG');
    assert.deepEqual(result.signals.map(signal => [signal.model, signal.side]), [[1, side], [2, side]]);
    const [one, two] = result.signals;
    assert.equal(one.confirmedAt, start + 3960);
    assert.equal(two.confirmedAt, start + 4860);
    assert.equal(one.target, side === 1 ? 2407.5 : 2392.5);
    assert.equal(two.target, side === 1 ? 2424 : 2376);
    assert.ok(Math.abs(one.stop - (side === 1 ? 2388.99 : 2411.01)) < 1e-8);
    assert.ok(two.entry > two.reload.low && two.entry < two.reload.high);
  }
});

test('no H1 reclaim, M5 shift or M1 entry can leak early in replay', () => {
  const input = fixture();
  assert.equal(read(input, reclaim - 1).sweeps.length, 0);
  assert.equal(read(input, start + 3959).signals.length, 0);
  assert.deepEqual(read(input, start + 3960).signals.map(signal => signal.model), [1]);
  assert.deepEqual(read(input, start + 4859).signals.map(signal => signal.model), [1]);
  assert.deepEqual(read(input, start + 4860).signals.map(signal => signal.model), [1, 2]);
});

test('same-timeframe acceptance and missing M1 confirmation data prevent entries', () => {
  const accepted = fixture();
  accepted.frames['1h'][12].close = 2390;
  assert.equal(read(accepted).sweeps.length, 0);
  const missing = fixture();
  missing.minutes.splice(65, 1);
  assert.equal(read(missing).signals.length, 0);
  const saved = parseWorkspace({ indicators: [{ id: GOLD_LIQUIDITY_INDICATOR, period: 0 }] });
  assert.equal(saved.data.indicators[0].id, GOLD_LIQUIDITY_INDICATOR);
});

test('both Studio models fill on the next M1 open and retain positions across archive chunks', () => {
  const input = fixture();
  const to = input.minutes.at(-1).time;
  const split = start + 83 * 60;
  input.minutes[84].high = 2425;
  const { signals } = read(input, to);
  const sweepContext = prepareGoldLiquiditySweep(input.frames, to);
  const costs = { tickSize: .01, point: .01, initialCapital: 10000, orderQty: 10, commissionPct: 0, slippage: .01 };

  for (const model of [1, 2]) {
    const strategy = 'liquidity-' + model;
    const whole = createGoldBacktest(strategy, costs);
    whole.consume(input, { from: start, to, sweepContext });
    const parts = createGoldBacktest(strategy, costs);
    parts.consume(input, { from: start, to: split, sweepContext });
    parts.consume(input, { from: split, to, sweepContext });
    const { backtest } = parts.finish();
    assert.deepEqual(backtest, whole.finish().backtest);
    assert.equal(backtest.barsCount, 89);
    assert.equal(backtest.trades.length, 1);
    const [trade] = backtest.trades;
    assert.equal(trade.entryId, 'Model ' + model);
    assert.equal(trade.entryTime, signals[model - 1].confirmedAt);
    assert.equal(trade.exitId, 'Target');
    assert.equal(trade.qty, 10);
    if (model === 2) assert.ok(trade.entryTime < split && trade.exitTime >= split);
  }
});
