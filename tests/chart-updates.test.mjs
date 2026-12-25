import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLiveQuote, barIndexAt, mergeCandles, seriesChange } from '../lib/workspace.mjs';
import { CHART_PAGE, chartWindowStart, firstAtOrAfter } from '../lib/chart-viewport.mjs';

const bar = (time, close = 100) => ({ time, open: 100, high: 110, low: 90, close, tick_volume: 4 });

test('broker updates reuse untouched candles and keep authoritative volume corrections', () => {
  const before = [bar(60), bar(120), bar(180)];
  assert.equal(mergeCandles(before, [bar(120), bar(180)]), before);
  const next = mergeCandles(before, [bar(120), { ...bar(180), tick_volume: 8 }, bar(240)]);
  assert.equal(next[0], before[0]);
  assert.equal(next[1], before[1]);
  assert.equal(next[2].tick_volume, 8);
  assert.equal(before[2].tick_volume, 4);
  assert.equal(next.at(-1).time, 240);
  assert.equal(seriesChange(before, next), 'tail');
  const tick = applyLiveQuote(before, { price: 112, time: 210 }, '1m', 210000);
  assert.equal(tick[0], before[0]);
  assert.equal(before.at(-1).high, 110);
  assert.equal(tick.at(-1).high, 112);
});

test('fast refresh matches sorted last-write-wins merge for gaps, backfills and overlapping pages', () => {
  const old = [bar(60), bar(180), bar(240), bar(300)];
  for (const times of [[60, 120, 180], [180, 300], [360, 420, 480], [300, 300], [180, 240, 210], [360, 120], [], [1, 60]]) {
    const updates = times.map((time, i) => bar(time, 101 + i));
    const byTime = new Map([...old, ...updates].map(b => [b.time, b]));
    const expected = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-4);
    assert.deepEqual(mergeCandles(old, updates, 'refresh', 4), expected);
  }
  const points = [{ time: 1, value: 2, color: 'red' }, { time: 2, value: 3 }];
  assert.equal(seriesChange(points, [{ ...points[0], color: 'blue' }, points[1]]), 'replace');
});

test('chart hit tests are exact across session gaps and old trade jumps include the target bar', () => {
  const data = Array.from({ length: 22000 }, (_, i) => bar((i + 1) * 60));
  assert.equal(barIndexAt(data, 60), 0);
  assert.equal(barIndexAt(data, data.at(-1).time), data.length - 1);
  assert.equal(barIndexAt(data, 65), -1);
  assert.equal(barIndexAt(data, undefined), -1);
  assert.equal(firstAtOrAfter(data, 65), 1);
  assert.equal(firstAtOrAfter(data, Infinity), data.length);
  const offset = chartWindowStart(data, CHART_PAGE, []);
  assert.equal(data.length - offset, CHART_PAGE);
  assert.equal(chartWindowStart(data, CHART_PAGE * 2, []), offset - CHART_PAGE);
  const target = data[3300].time;
  const depth = data.length - firstAtOrAfter(data, target) + 180;
  assert.equal(data[chartWindowStart(data, depth, []) + 180].time, target);
  const anchored = chartWindowStart(data, CHART_PAGE, [{ points: [{ time: target }] }]);
  assert.ok(data[anchored].time <= target);
  assert.equal(chartWindowStart(data.slice(-100), CHART_PAGE, []), 0);
});
