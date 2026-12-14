import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { captureViewport, restoreViewport } from '../lib/chart-viewport.mjs';
import { changeLayout, readMarketWorkspace, updatePane } from '../lib/market-workspace.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import { createDemoTrading } from '../server/demo-trading.mjs';
import { createMT5Markets, instrumentId } from '../server/mt5-markets.mjs';
import { openMT5Store } from '../server/mt5-store.mjs';

const primaryFeed = 'Demo|XAUUSD|bid|offset=7200';
const stockFeed = 'Demo|NVDA|last|offset=7200';
const stockId = instrumentId(stockFeed);
const instrument = { id: stockId, symbol: 'NVDA', feed: stockFeed };
const settings = { mode: 'risk', amount: 30, stopTicks: 20, targetTicks: 35 };

test('broker search finds exact symbols and history stays in the instrument partition', async () => {
  const db = new DatabaseSync(':memory:');
  const primary = openMT5Store(db);
  primary.bind(primaryFeed);
  const stamp = Math.floor(Date.now() / 1000) - 300;
  const candle = (price) => ({ time: stamp, open: price, high: price + 2, low: price - 2, close: price + 1 });
  primary.saveBars('5m', [candle(4000)]);
  const quotes = { stop() {}, async call({ command }) {
    if (command === 'catalog') return { symbols: [{ ...instrument, description: 'Nvidia', path: 'Nasdaq\\Stock' }] };
    const price = 160;
    return [{ time: stamp, time_msc: stamp * 1000, price, bid: price, ask: 161, receivedAt: Date.now() }];
  } };
  const history = { stop() {}, async call() { return [candle(160)]; } };
  try {
    const markets = createMT5Markets(db, primary, { quotes, history });
    assert.deepEqual((await markets.search('nv', 'Stocks', 20)).map((item) => [item.id, item.symbol]), [[stockId, 'NVDA']]);
    assert.deepEqual(await markets.search('btc', 'Crypto', 20), []);
    assert.equal(markets.storeFor(await markets.resolve(instrumentId(primaryFeed))), primary);
    assert.equal((await markets.candles(instrument, '5m', 20, undefined, false)).bars[0].close, 161);
    assert.equal(primary.candles('5m')[0].close, 4001);
    assert.equal((await markets.batchQuotes([stockId]))[0].quote.price, 160);
    const restarted = createMT5Markets(db, primary, { quotes, history });
    assert.equal(restarted.storeFor(await restarted.resolve(stockId)).latest().price, 160);
  } finally { db.close(); }
});

test('viewport remembers horizontal zoom and restores the vertical range around the new market price', () => {
  const saved = captureViewport({ from: 190, to: 250 }, 245, { from: 110, to: 150 }, 120);
  assert.deepEqual(restoreViewport(saved, 480, 150), { range: { from: 425, to: 485 }, priceRange: { from: 140, to: 180 } });
  const overMarket = restoreViewport({ span: 80, padding: 8, vertical: { lower: 70, upper: 130 } }, 480, 150);
  assert.ok(overMarket.priceRange.from < 150 && overMarket.priceRange.to > 150);
});

test('pane sync is opt-in and persisted annotations are separated from the primary workspace', () => {
  let desk = changeLayout(readMarketWorkspace(), 'grid');
  desk = updatePane(desk, 'instrument', instrument);
  assert.equal(desk.panes[0].instrument.id, stockId);
  assert.equal(desk.panes[1].instrument, null);
  desk = updatePane({ ...desk, sync: { ...desk.sync, frame: true } }, 'frame', '1h');
  assert.deepEqual(desk.panes.map(({ frame }) => frame), ['1h', '1h', '1h', '1h']);
  const saved = parseWorkspace({ zone: 'Not/AZone', alerts: [{ id: 'gold', price: 4000, direction: 'above' }],
    instrumentAlerts: { [stockId]: [{ id: 'stock', price: 160, direction: 'below' }] } }).data;
  assert.equal(saved.zone, undefined);
  assert.equal(saved.alerts[0].id, 'gold');
  assert.equal(saved.instrumentAlerts[stockId][0].id, 'stock');
});

test('demo execution is idempotent, requires a live demo arm, and checks uncertain requests without resending', async () => {
  const db = new DatabaseSync(':memory:');
  const commandLog = [];
  let account = { accountKey: 'demo-account', demo: true, allowed: false };
  let timeout = false;
  let finalize;
  let began;
  const pending = new Promise((resolve) => { began = resolve; });
  const brokerReply = new Promise((resolve) => { finalize = resolve; });
  const worker = { stop() {}, async call(command) {
    if (command.command === 'status') return account;
    if (command.command === 'positions') return [{ ticket: '37', symbol: 'NVDA' }];
    commandLog.push(command);
    if (command.command === 'reconcile') return { state: 'verified', deal: '54' };
    if (timeout) throw Error('worker did not reply');
    began();
    return brokerReply;
  } };
  try {
    const trading = createDemoTrading(db, { resolve: async () => instrument }, worker);
    await assert.rejects(trading.action({ action: 'arm' }), /automated trading/i);
    account.allowed = true;
    const { token } = await trading.action({ action: 'arm' });
    const request = { action: 'open', token, instrument: stockId, requestId: randomUUID(), side: 'buy', preset: settings };
    await assert.rejects(trading.action({ ...request, preset: { ...settings, stopTicks: 0 } }), /SL and TP/);
    const first = trading.action(request);
    await pending;
    assert.equal((await trading.action(request)).state, 'pending');
    finalize({ state: 'filled', deal: '42' });
    assert.equal((await first).deal, '42');
    assert.equal((await trading.action(request)).state, 'filled');
    assert.equal(commandLog.length, 1);
    timeout = true;
    const close = { action: 'close', token, ticket: '37', requestId: randomUUID() };
    assert.equal((await trading.action(close)).state, 'unknown');
    await assert.rejects(trading.action({ ...close, requestId: randomUUID() }), /existing request/);
    assert.equal((await trading.action({ action: 'reconcile', requestId: close.requestId })).state, 'verified');
    assert.deepEqual(commandLog.map(({ command }) => command), ['execute', 'execute', 'reconcile']);
    account = { ...account, accountKey: 'new-demo' };
    await assert.rejects(trading.action({ ...request, requestId: randomUUID() }), /connected demo session/);
    account.demo = false;
    await assert.rejects(trading.action({ action: 'arm' }), /demo accounts only/);
  } finally { db.close(); }
});
