import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compactBar, mergeBarBuffers } from '../lib/bar-cache.mjs';
import { INDICATORS, indicator } from '../lib/indicators.mjs';
import { MAX_BARS } from '../lib/workspace.mjs';
import { openMT5Store } from '../server/mt5-store.mjs';
import { openStore } from '../server/db.mjs';

test('bar-cache compactBar & mergeBarBuffers deduplicate, sort ascending, and respect high capacity', () => {
  assert.ok(MAX_BARS >= 100000);
  const a = [
    { time: 200, open: 10, high: 12, low: 9, close: 11, extra: 'drop' },
    { time: 100, open: 9, high: 11, low: 8, close: 10 }
  ];
  const b = [
    { time: 200, open: 10, high: 13, low: 9, close: 12 },
    { time: 300, open: 12, high: 14, low: 11, close: 13 }
  ];
  const merged = mergeBarBuffers(a, b, 100000);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((x) => x.time),
    [100, 200, 300]
  );
  assert.equal(merged[1].close, 12);
  assert.equal('extra' in compactBar(a[0]), false);
});

test('MT5 store allCandles and high-limit candles return full history without clipping at 2000', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurum-mt5-hist-'));
  try {
    const baseStore = openStore(dir);
    const store = openMT5Store(baseStore.db);
    store.bind('TestBroker:XAUUSD:bid:0');
    const start = 1704067200;
    const rows = Array.from({ length: 3200 }, (_, i) => ({
      time: start + i * 60,
      open: 2600 + (i % 10),
      high: 2605 + (i % 10),
      low: 2595 + (i % 10),
      close: 2602 + (i % 10),
      tick_volume: 10
    }));
    store.saveBars('1m', rows);

    const page = store.candles('1m', 3000);
    assert.equal(page.length, 3000);
    assert.equal(page[0].time, start + 200 * 60);

    const all = store.allCandles('1m', 50000);
    assert.equal(all.length, 3200);
    assert.equal(all[0].time, start);
    assert.equal(all.at(-1).time, start + 3199 * 60);
    baseStore.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Gold API store allCandles returns full stored history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurum-db-hist-'));
  try {
    const store = openStore(dir);
    const start = 1704067200;
    for (let i = 0; i < 120; i++) {
      store.saveOfficial('1m', start + i * 60, {
        open: 2600,
        high: 2610,
        low: 2590,
        close: 2605
      });
    }
    const all = store.allCandles('1m', 10000);
    assert.equal(all.length, 120);
    assert.equal(all[0].time, start);
    store.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('new built-in indicators VWAP, SUPERTREND, and ADX compute valid points', () => {
  const ids = INDICATORS.map((x) => x[0]);
  for (const id of ['VWAP', 'SUPERTREND', 'ADX']) {
    assert.ok(ids.includes(id), `Missing ${id} in INDICATORS`);
  }
  const bars = Array.from({ length: 80 }, (_, i) => ({
    time: 1704067200 + i * 300,
    open: 2600 + Math.sin(i / 5) * 8,
    high: 2604 + Math.sin(i / 5) * 8,
    low: 2596 + Math.sin(i / 5) * 8,
    close: 2601 + Math.sin((i + 1) / 5) * 8,
    tick_volume: 100
  }));
  const vwap = indicator('VWAP', bars, 0);
  assert.equal(vwap.length, 1);
  assert.equal(vwap[0].data.length, bars.length);

  const st = indicator('SUPERTREND', bars, 10);
  assert.equal(st.length, 1);
  assert.ok(st[0].data.length > 50);

  const adx = indicator('ADX', bars, 14);
  assert.ok(adx.length >= 1);
  assert.equal(adx[0].pane, true);
  assert.ok(adx[0].data.length > 30);
});
