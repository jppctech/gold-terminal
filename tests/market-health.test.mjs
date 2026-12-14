import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createDemoTrading } from '../server/demo-trading.mjs';
import { marketStatus } from '../server/market-status.mjs';
import { createMT5Markets, instrumentId } from '../server/mt5-markets.mjs';
import { openMT5Store } from '../server/mt5-store.mjs';

test('brief status skips diagnostics while the default response still includes storage and coverage', () => {
  let scans = 0;
  const context = {
    source: 'mt5',
    feed: { state: { source: 'mt5', connected: true, historyConnected: true, broker: 'Test' } },
    instruments: { primaryInfo: () => ({ id: 'primary' }) },
    market: { latest: () => ({ price: 3000 }) },
    gold: { state: { keyConfigured: false } }
  };
  const brief = marketStatus(context, true);
  assert.equal(brief.connected, true);
  assert.equal(brief.primaryInstrument, 'primary');
  assert.equal(brief.quote.price, 3000);
  assert.equal('official' in brief, false);
  const full = marketStatus({
    ...context,
    mt5: { coverage() { scans++; return [{ frame: '1m', n: 234 }]; } },
    store: {
      latest: () => null,
      db: { prepare: () => ({ get: () => ({ n: 5 }), all: () => [] }) },
      stats: () => ({ dbBytes: 42 }),
      meta: () => null
    }
  });
  assert.equal(scans, 1);
  assert.equal(full.official[0].n, 234);
  assert.equal(full.storage.dbBytes, 42);
  assert.equal(full.quotes, 5);
  assert.equal(full.broker, brief.broker);
});

test('broker interruptions keep stored quotes and bars visibly cached, then recover on a new poll', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const primary = openMT5Store(db);
  primary.bind('Demo|XAUUSD|bid|offset=7200');
  const feed = 'Demo|NVDA|last|offset=7200';
  const stock = { id: instrumentId(feed), symbol: 'NVDA', feed };
  let now = 1704067200000;
  t.mock.method(Date, 'now', () => now);
  const fresh = () => ({ time: now / 1000, time_msc: now, receivedAt: now, price: 150, bid: 150, ask: 151 });
  let issue = 'disconnected';
  const quotes = { async call({ command }) {
    if (command === 'catalog') return { symbols: [stock] };
    if (issue === 'disconnected') throw Error('Broker disconnected');
    if (issue === 'missing') return [null];
    return [fresh()];
  } };
  const history = { async call() { throw Error('History unavailable'); } };
  const markets = createMT5Markets(db, primary, { quotes, history });
  await markets.search('NVDA', '', 1);
  const disk = markets.storeFor(stock);
  disk.ingest(fresh());
  disk.saveBars('30s', [{ time: now / 1000, open: 149, low: 149, high: 151, close: 150 }]);
  now += 2000;
  const [offline] = await markets.batchQuotes([stock.id]);
  assert.equal(offline.cached, true);
  assert.equal(offline.quote.price, 150);
  assert.match(offline.error, /disconnected/);
  const bars = await markets.candles(stock, '30s', 10, undefined, false);
  assert.equal(bars.cached, true);
  assert.equal(bars.bars[0].close, 150);
  assert.match(bars.error, /unavailable/);
  issue = 'missing';
  now += 2000;
  const [missing] = await markets.batchQuotes([stock.id]);
  assert.equal(missing.cached, true);
  assert.match(missing.error, /no current quote/);
  issue = null;
  now += 2000;
  const [reconnected] = await markets.batchQuotes([stock.id]);
  assert.equal(reconnected.cached, false);
  assert.equal(reconnected.error, undefined);
  assert.equal(reconnected.quote.time_msc, now);
  assert.equal(disk.latest().time_msc, now);
});

test('demo arm reports a matching profile and expiration time, with specific disabled feedback', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const account = { demo: true, accountKey: 'account-key-longer-than-twenty', allowed: false, disabledReason: 'Python API disabled' };
  const worker = { call: async ({ command }) => command === 'status' ? account : [] };
  const demo = createDemoTrading(db, {}, worker);
  await assert.rejects(demo.action({ action: 'arm' }), /Python API disabled/);
  account.allowed = true;
  account.disabledReason = null;
  const status = await demo.status();
  const arm = await demo.action({ action: 'arm' });
  assert.equal(arm.profile, status.profile);
  assert.equal(arm.profile.length, 20);
  assert.ok(arm.until > Date.now());
  assert.equal('accountKey' in arm, false);
  assert.ok(arm.token);
});
