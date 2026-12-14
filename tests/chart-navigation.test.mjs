import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedCandle, loadViewport, restoreViewport, saveViewport, viewportForFit } from '../lib/chart-viewport.mjs';
import { changeLayout, readMarketWorkspace, updatePane } from '../lib/market-workspace.mjs';

const utc = (text) => Date.parse(text + 'Z') / 1000;

test('linked crosshairs select the containing candle and clear across trading gaps', () => {
  const first = utc('2026-12-11T11:00');
  const bars = [0, 1, 2, 8].map((hour) => ({ time: first + hour * 3600 }));
  assert.equal(linkedCandle(bars, first + 5400, '1h'), bars[1]);
  assert.equal(linkedCandle(bars, first + 7200, '1h'), bars[2]);
  assert.equal(linkedCandle(bars, first + 10800, '1h'), null);
  assert.equal(linkedCandle(bars, first + 32400, '1h'), null);
  assert.equal(linkedCandle(bars, first - 60, '1h'), null);
  assert.equal(linkedCandle(bars, null, '1h'), null);
  assert.equal(linkedCandle([], first, '1h'), null);
});

test('linked month candles respect broker midnight on the previous UTC day', () => {
  const february = { time: utc('2024-01-31T22:00') };
  assert.equal(linkedCandle([february], utc('2024-02-29T21:59'), '1M'), february);
  assert.equal(linkedCandle([february], utc('2024-02-29T22:00'), '1M'), null);
});

test('collapsing a grid keeps the focused chart and restoring it preserves all pane settings', () => {
  const frames = ['1m', '5m', '1h', '4h'];
  const grid = readMarketWorkspace({ layout: 'grid', active: 3, panes: frames.map((frame) => ({ frame })) });
  const single = changeLayout(grid, 'single');
  assert.equal(single.panes[single.active].slot, 3);
  const changed = updatePane(single, 'frame', '1D');
  const reloaded = readMarketWorkspace(JSON.parse(JSON.stringify(changed)));
  const side = changeLayout(reloaded, 'columns');
  assert.equal(side.panes[side.active].frame, '1D');
  assert.equal(side.panes[side.active].slot, 3);
  const stacked = changeLayout({ ...side, active: 0 }, 'rows');
  assert.deepEqual(stacked.panes, side.panes);
  const expanded = changeLayout(side, 'grid');
  assert.equal(expanded.active, 3);
  assert.deepEqual(expanded.panes.map((pane) => pane.frame), ['1m', '5m', '1h', '1D']);
  assert.deepEqual(grid.panes.map((pane) => pane.frame), frames);
});

test('legacy or corrupt pane identifiers recover to four distinct chart slots', () => {
  const panes = [{ slot: 1 }, { slot: 1 }, { slot: 0 }, { slot: -1 }];
  assert.deepEqual(readMarketWorkspace({ panes }).panes.map((pane) => pane.slot), [0, 1, 2, 3]);
});

test('default view keeps the newest candles readable with a large history loaded', () => {
  const { range, priceRange } = restoreViewport(null, 99999, 1.12045);
  assert.deepEqual(range, { from: 99887, to: 100007 });
  assert.equal(priceRange, null);
});

test('replay inherits zoom and resetting it leaves the live chart intact', (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      setItem: (key, value) => store.set(key, value),
      getItem: (key) => store.get(key),
      removeItem: (key) => store.delete(key)
    }
  });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete globalThis.localStorage;
  });

  const live = { key: '0:primary:1m:linear', frame: '1m', resetKey: 0 };
  const replay = { key: '0:primary:1m:replay:linear', frame: '1m', replay: true, resetKey: 1 };
  const zoom = { span: 44, padding: 3, vertical: { lower: -0.002, upper: 0.001 } };
  saveViewport(live.key, zoom);
  assert.deepEqual(viewportForFit(live, replay), zoom);
  saveViewport(replay.key, { span: 20 });
  assert.equal(viewportForFit(replay, { ...replay, resetKey: 2 }), null);
  assert.equal(loadViewport(replay.key), null);
  assert.deepEqual(viewportForFit(replay, { ...live, resetKey: 3 }), zoom);
  assert.deepEqual(loadViewport(live.key), zoom);
});
