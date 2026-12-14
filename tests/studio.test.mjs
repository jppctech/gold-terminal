import test from 'node:test';
import assert from 'node:assert/strict';
import { runPineScript } from '../lib/pine-engine.mjs';

const candle = (time, close) => ({ time, open: close, high: close, low: close, close });
const bars = [10, 20, 30, 40].map((close, i) => candle(i + 1, close));

test('strategy windows warm up signals but exclude later exits and prices from results', () => {
  const source = `strategy("Window")
if close[1] == 10
    strategy.entry("L", strategy.long)
    strategy.exit("Take profit", "L", limit=40)
if bar_index == 3
    strategy.close("L")
`;
  const selected = runPineScript(source, bars, { startTime: 2, endTime: 3 });
  assert.equal(selected.ok, true, selected.error);
  const { summary, equityCurve, trades, barsCount, firstTime, lastTime } = selected.backtest;
  assert.equal(selected.barsProcessed, 3);
  assert.equal(barsCount, 2);
  assert.deepEqual([firstTime, lastTime], [2, 3]);
  assert.deepEqual(equityCurve.map((point) => point.time), [2, 3]);
  assert.equal(trades.length, 0);
  assert.equal(summary.openProfit, 10);
  assert.equal(summary.finalEquity, 10010);
  assert.equal(summary.buyAndHoldPct, 50);
  assert.equal(runPineScript(source, bars).backtest.trades[0].exitTime, 4);
});

test('last-bar strategy exits follow the selected end while chart indicators retain their full history', () => {
  const config = { startTime: 2, endTime: 3 };
  const strategy = `strategy("Last bar")
if bar_index == 1
    strategy.entry("L", strategy.long)
if barstate.islast and bar_index == last_bar_index
    strategy.close("L")
`;
  const result = runPineScript(strategy, bars, config);
  assert.equal(result.backtest.trades[0].exitTime, 3);
  assert.equal(result.backtest.summary.netProfit, 10);
  const indicator = runPineScript('indicator("Chart")\nplot(close)', bars, config);
  assert.equal(indicator.plots[0].data.length, 4);
  const empty = runPineScript(strategy, bars, { startTime: -1, endTime: 0 });
  assert.equal(empty.backtest.barsCount, 0);
  assert.equal(empty.backtest.summary.buyAndHoldPct, 0);
  assert.equal(empty.backtest.firstTime, null);
});

test('max drawdown includes one-bar lows between downsampled chart points', () => {
  const data = Array.from({ length: 2400 }, (_, i) => candle(i + 1, 10));
  data[51].low = 1;
  const result = runPineScript('strategy("Dip")\nif bar_index == 0\n    strategy.entry("L", strategy.long)', data);
  const { summary, equityCurve } = result.backtest;
  assert.equal(summary.maxDrawdown, 9);
  assert.equal(summary.maxDrawdownTroughTime, 52);
  assert.equal(summary.maxDrawdownTroughPrice, 1);
  assert.ok(equityCurve.length < data.length);
  assert.equal(equityCurve.find((point) => point.time === 52).drawdown, 9);
});

// Each fixture creates an isolated browser storage environment for the cache module.
async function cacheFixture(t, outcome) {
  const data = new Map();
  const stored = { key: 'mt5:5m', source: 'mt5', frame: '5m', bars: [candle(1, 10)], updatedAt: 1 };
  const event = (result) => {
    const request = { result };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  const db = {
    transaction() {
      const tx = {
        objectStore: () => ({
          get: () => event(stored),
          getAll: () => event([stored]),
          put: () => queueMicrotask(() => tx[outcome]())
        })
      };
      return tx;
    }
  };
  const local = {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index],
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value)
  };
  for (const [key, value] of Object.entries({ indexedDB: { open: () => event(db) }, localStorage: local })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  return { cache: await import('../lib/bar-cache.mjs?fixture=' + outcome), local };
}

test('aborted IndexedDB writes retain newest bars in fallback alongside older disk history', async (t) => {
  const { cache } = await cacheFixture(t, 'onabort');
  const recent = Array.from({ length: 1500 }, (_, i) => candle(i + 2, 99));
  assert.equal(await cache.saveCachedBars('mt5', '5m', recent), 1500);
  const restored = await cache.loadCachedBars('mt5', '5m');
  assert.equal(restored.length, 1501);
  assert.equal(restored.at(-1).close, 99);
  const [stats] = await cache.getBarCacheStats();
  assert.equal(stats.count, 1501);
  assert.equal(stats.last, 1501);
});

test('failure of both IndexedDB and local storage returns zero saved bars', async (t) => {
  const { cache, local } = await cacheFixture(t, 'onerror');
  local.setItem = () => { throw Error('Quota exceeded'); };
  assert.equal(await cache.saveCachedBars('mt5', '5m', bars), 0);
  assert.equal((await cache.loadCachedBars('mt5', '5m')).length, 1);
});
