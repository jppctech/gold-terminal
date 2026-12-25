import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { runPineJob } from '../lib/pine-jobs.mjs';
import { packBars, unpackBars } from '../lib/bar-transfer.mjs';
import { pineQueue } from '../lib/pine-queue.mjs';
import { pineChartContext } from '../lib/pine-chart.mjs';
import { runPineScript } from '../lib/pine-engine.mjs';

const chart = { frame: '5m', kind: 'Candles', symbol: 'XAUUSD', digits: 2, offsetMinutes: 120 };
const bars = Array.from({ length: 420 }, (_, i) => ({
  time: 1704067200 + i * 300, open: 2000 + i, close: 2001 + i, low: 1998 + i,
  high: 2002 + i, tick_volume: i % 7, samples: 3, time_close: i === 0 ? 1704067450 : undefined
}));
const script = { id: 'a', inputs: { Period: 8 }, code: `//@version=6
strategy("Job", overlay=true)
n = input.int(5, "Period")
var table panel = table.new(position.top_right, 1, 1)
if bar_index % 2 == 0
    strategy.entry("L", strategy.long)
else
    strategy.close("L")
if barstate.islast
    table.cell(panel, 0, 0, syminfo.ticker)
plot(ta.sma(close, n))
plot(volume)
plot(time_close)` };
const settings = { range: 'all', initialCapital: 9000, orderQty: 2, commissionPct: 0.01, slippage: 0.1 };
const job = (mode) => ({ mode, chart, settings, scripts: [script], packed: packBars(bars) });

test('chart transfers retain broker metadata, source and zero values', () => {
  const history = bars.map((b, i) => ({ ...b, frame: '5m', source: i % 2 ? 'mt5' : 'cached', spread: i, real_volume: 0 }));
  assert.deepEqual(unpackBars(packBars(history, true), '5m'), history);
});

test('worker snapshots preserve plots, volume fallback, explicit close times and chart table output', async () => {
  const request = job('chart');
  const copy = structuredClone(request, { transfer: [request.packed.values.buffer] });
  assert.equal(request.packed.values.byteLength, 0);
  const output = (await runPineJob(copy)).get(script.id);
  const direct = runPineScript(script.code, bars, { ...pineChartContext(chart), ...settings, inputOverrides: script.inputs });
  assert.equal(output.ok, true, output.error);
  assert.deepEqual(output.plots, direct.plots);
  assert.deepEqual(output.tables, direct.tables);
  assert.deepEqual(output.markers, direct.markers);
  assert.deepEqual(output.backtest.summary, direct.backtest.summary);
  assert.deepEqual(output.backtest.trades, direct.backtest.trades.slice(-120));
  assert.equal(output.backtest.equityCurve, undefined);
});

test('tester retains every trade and the same statistics as a synchronous calculation', async () => {
  const output = (await runPineJob(job('tester'))).get(script.id);
  const direct = runPineScript(script.code, bars, { ...pineChartContext(chart), ...settings, inputOverrides: script.inputs });
  assert.ok(direct.backtest.trades.length > 120);
  assert.deepEqual(output.backtest, direct.backtest);
  assert.equal(output.plots, undefined);
});

test('worker parses stored history, merges older cached bars, and warms up before the selected interval', async () => {
  const request = job('tester');
  request.settings = { ...settings, range: '1d' };
  request.history = {
    source: 'mt5', fallback: JSON.stringify({ updatedAt: 123, bars: bars.slice(0, 100) }),
    bytes: new TextEncoder().encode(JSON.stringify({ bars: bars.slice(90) })).buffer
  };
  const output = (await runPineJob(request)).get(script.id);
  const direct = runPineScript(script.code, bars, { ...pineChartContext(chart), ...settings,
    startTime: bars.at(-1).time - 86400, inputOverrides: script.inputs });
  assert.equal(output.barsProcessed, bars.length);
  assert.deepEqual(output.backtest, direct.backtest);
  request.history = { source: 'mt5', bytes: new TextEncoder().encode('{"bars":[]}').buffer };
  await assert.rejects(runPineJob(request), /unavailable/);
});

test('editor returns inputs and diagnostics without transmitting full plot or report data', async () => {
  const request = job('editor');
  request.scripts = [script, { id: 'bad', code: 'plot(+)' }];
  const results = await runPineJob(request);
  assert.equal(results.get('bad').ok, false);
  assert.equal(results.get('a').inputs[0].title, 'Period');
  assert.equal(results.get('a').backtest, undefined);
  assert.equal(results.get('a').plots, undefined);
});

test('idle tester identifies strategies without executing any candles after cancellation', async () => {
  const request = job('inspect');
  request.packed = packBars([]);
  request.scripts.push({ id: 'indicator', code: 'indicator("Overlay")\nplot(close)' });
  const result = await runPineJob(request);
  assert.equal(result.get('a').meta.kind, 'strategy');
  assert.equal(result.get('a').barsProcessed, 0);
  assert.equal(result.get('a').backtest, undefined);
  assert.equal(result.get('indicator').meta.kind, 'indicator');
});

test('a stream of quotes runs one job at a time, keeps only the newest waiting quote and drops cancelled responses', async () => {
  const started = [], published = [];
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  const queue = pineQueue((n) => {
    started.push(n);
    return n === 1 ? first.promise : second.promise;
  }, (result) => published.push(result), assert.fail, 0);
  queue.push(1);
  await delay(5);
  for (let i = 2; i <= 50; i++) queue.push(i);
  assert.deepEqual(started, [1]);
  first.resolve('first');
  await delay(5);
  assert.deepEqual(started, [1, 50]);
  queue.push(51);
  queue.close();
  second.resolve('obsolete');
  await delay(5);
  assert.deepEqual(published, ['first']);
  assert.deepEqual(started, [1, 50]);
});
