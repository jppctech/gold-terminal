import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts, quoteIsFresh, replayWindow, sectionFromPath, sectionPath, sections } from '../lib/navigation.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import { nextBucket } from '../lib/market.mjs';

test('workspace destinations have stable direct URLs and reject unsupported names', () => {
  for (const page of Object.keys(sections)) assert.equal(sectionFromPath(sectionPath(page)), page);
  assert.equal(sectionFromPath('/__proto__'), 'chart');
  assert.equal(sectionPath('constructor'), '/');
  assert.equal(sectionFromPath('/settings/'), 'settings');
});

test('reloaded settings preserve switches, empty favorites and the chart scale', () => {
  const saved = { logScale: true, invertScale: true, grid: false, drawToolsOpen: false, panel: false,
    reduceMotion: true, zone: 'Asia/Kolkata', favorites: [], favTools: [], pineScripts: [] };
  assert.deepEqual(parseWorkspace(JSON.stringify(saved)).data, saved);
  assert.deepEqual(parseWorkspace({ logScale: 'true', drawToolsOpen: 1, zone: 'invalid/Zone' }).data, {});
});

test('fresh quotes exclude cached and invalid prices, clock skew and stale ticks', () => {
  const quote = { time: 1000, price: 12 };
  assert.equal(quoteIsFresh(quote, 1015000), true);
  assert.equal(quoteIsFresh(quote, 1015001), false);
  assert.equal(quoteIsFresh(quote, 994999), false);
  for (const bad of [{ cached: true }, { error: 'offline' }, { price: NaN }, { time: undefined }]) {
    assert.equal(quoteIsFresh({ ...quote, ...bad }, 1000000), false);
  }
});

test('alerts fire once per symbol even on other pages and preserve unrelated and stale alerts', () => {
  const above = { id: 'a', price: 100, direction: 'above' };
  const below = { id: 'b', price: 100, direction: 'below' };
  const scopes = { primary: [above], stock: [below], index: [above], forex: [above] };
  const quotes = { primary: { price: 100, time: 101 }, stock: { price: 99, time_msc: 101250 },
    index: { price: 200, time: 50 }, forex: { price: 99, time: 101 } };
  const result = evaluateAlerts(scopes, quotes, 102000);
  assert.deepEqual(result.fired.map((a) => a.scope), ['primary', 'stock']);
  assert.equal(result.scopes.stock[0].fired, 101);
  assert.equal(scopes.primary[0].fired, undefined);
  assert.equal(evaluateAlerts(result.scopes, quotes, 102000).fired.length, 0);
});

test('a replay interval switch reveals completed bars and keeps the next step available', () => {
  const bars = [0, 60, 120, 180, 240].map((time) => ({ time }));
  assert.equal(replayWindow(bars, 30, '1m', nextBucket), null);
  const selected = replayWindow(bars, 180, '1m', nextBucket);
  assert.equal(selected.index, 2);
  assert.equal(selected.bars[selected.index + 1].time, 180);
  assert.equal(replayWindow(bars, 500, '1m', nextBucket).index, 4);
});
