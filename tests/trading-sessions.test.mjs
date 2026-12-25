import test from 'node:test';
import assert from 'node:assert/strict';
import { markets, sessionReader, sessionSettings, sessionWindow, supportsSessions } from '../lib/trading-sessions.mjs';
import { chartClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import { sessionRangeLayer } from '../app/session-range-layer.mjs';

const at = iso => Date.parse(iso + 'Z') / 1000;
const bar = (time, high, low) => ({ time, high, low });

test('market dates follow independent US, UK and Australian DST and the Tokyo clock', () => {
  for (const [date, hours] of [
    ['2026-01-12', [0, 8, 13, -3]],
    ['2026-03-16', [0, 8, 12, -3]],
    ['2026-07-13', [0, 7, 12, -2]],
    ['2026-10-26', [0, 8, 12, -3]],
    ['2026-11-09', [0, 8, 13, -3]]
  ]) {
    const midnight = at(date + 'T00:00');
    for (const [idx, market] of markets.entries()) {
      const range = sessionWindow(midnight, market.zone, market);
      assert.equal(range.start, midnight + hours[idx] * 3600, market.name + ' ' + date);
      assert.equal(range.end - range.start, 9 * 3600);
    }
  }
});

test('session extrema use the available candles, respect replay and exclude the closing boundary', () => {
  const id = chartClockId({ broker: 'MetaQuotes-Demo', offsetMinutes: 120 });
  const { toStored } = goldHistoryClock(id);
  const read = sessionReader(sessionSettings(), id);
  const open = toStored(at('2026-07-06T07:00'));
  const bars = [bar(open - 60, 110, 10), bar(open, 80, 70), bar(open + 60, 78, 72),
    bar(open + 8 * 3600, 90, 50), bar(open + 9 * 3600, 120, 20)];
  const ranges = data => read(data, open + 60, open + 60);
  const london = data => ranges(data).find(range => range.market.id === 'london');
  assert.deepEqual(ranges(bars).map(range => range.market.id), ['tokyo', 'london']);
  const replay = london(bars.slice(0, 3));
  assert.deepEqual([replay.high, replay.low], [80, 70]);
  const complete = london(bars);
  assert.deepEqual([complete.high, complete.low, complete.last], [90, 50, bars[3].time]);
  assert.equal(chartClockId({ broker: 'MetaQuotes-Demo', offsetMinutes: 120, brokerTz: 'Europe/Athens' }), null);
});

test('custom overnight sessions survive workspace save and skip local weekend starts', () => {
  const config = sessionSettings({ prices: true, hours: {
    tokyo: { visible: false }, ny: { visible: false }, london: { open: '22:00', close: '01:00' }
  } });
  const saved = parseWorkspace(JSON.stringify({ sessionRanges: config })).data.sessionRanges;
  assert.deepEqual(saved, config);
  const friday = at('2026-01-09T22:00');
  const bars = [bar(friday, 5, 2), bar(friday + 7200, 9, 3), bar(friday + 86400, 12, 1)];
  const ranges = sessionReader(saved)(bars, friday, bars.at(-1).time);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].high, 9);
  assert.equal(supportsSessions('3m', 'Candles'), true);
  assert.equal(supportsSessions('1D', 'Candles'), false);
  assert.equal(supportsSessions('5m', 'Renko'), false);
});

test('clipped London range keeps its label clear of attribution and above the chart grid', () => {
  const open = at('2026-01-12T08:00');
  const bars = [bar(open, 2090, 2045), bar(open + 300, 2080, 2050), bar(open + 600, 2060, 2050)];
  const scale = {
    getVisibleRange: () => ({ from: open + 300, to: open + 600 }),
    options: () => ({ barSpacing: 180 }),
    timeToCoordinate: time => (time - open - 300) * 180 / 300
  };
  const series = { priceToCoordinate: price => 391 - (price - 2045) * 10 };
  const settings = sessionSettings({ hours: { tokyo: { visible: false } } });
  const layer = sessionRangeLayer({ timeScale: () => scale }, series, settings, null, false, 2, () => bars);
  const labels = [];
  const context = {
    save() {}, restore() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, roundRect() {}, fill() {}, measureText: text => ({ width: text.length * 7 }),
    fillText: (text, x, y) => labels.push({ text, x, y })
  };
  const target = { useMediaCoordinateSpace: draw => draw({ context, mediaSize: { width: 500, height: 400 } }) };
  const [boxes, names] = layer.paneViews();
  assert.equal(boxes.zOrder(), 'bottom');
  boxes.renderer().draw(target);
  assert.equal(labels.length, 0);
  assert.equal(names.zOrder(), 'normal');
  names.renderer().draw(target);
  assert.equal(labels[0].text, 'London · 45.00');
  assert.ok(labels[0].x > 52 && labels[0].y < 390);
});
