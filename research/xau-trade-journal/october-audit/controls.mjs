// Counterfactuals only. The production bot and its persistent state are untouched.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createXauBot } from './baseline/server/xau-bot.mjs';
import * as engine from './baseline/lib/xau-zone-bot.mjs';
import { goldClockId, goldHistoryClock } from '../../../lib/gold-history-clock.mjs';

export const variants = {
  baseline: {}, nearest: { nearest: true }, reclaim: { reclaim: true },
  both: { nearest: true, reclaim: true }, strong: { strong: true },
  combined: { nearest: true, reclaim: true, strong: true }
};

// Check the nearest active obstruction at confirmation, including a swing
// confirmed at the reaction close. Never move the original objective farther.
export function nearer(zones, order) {
  const long = order.side === 'long';
  const close = order.previous.close;
  let price = order.target.price;
  let candidate = null;
  for (const z of zones) {
    if (z.side === order.side || !z.armed || z.invalid || z.breakCount || z.formed > order.confirmed) continue;
    const p = long ? z.low : z.high;
    if (long ? p > close && p < price : p < close && p > price) {
      candidate = { price: p, time: z.time, zoneId: z.id };
      price = p;
    }
  }
  return candidate;
}

export function trial({ nearest, reclaim, strong }) {
  return {
    ...engine,
    processQuote(state, q) {
      const p = state.order;
      if (p && q.time >= p.confirmed) {
        const lost = p.side === 'long' ? q.bid < p.zone.low : q.bid > p.zone.high;
        if ((reclaim && lost) || (strong && p.features.weak)) {
          state.lastDecision = 'Trial skip. ' + (reclaim && lost ? 'Lost far edge on bid.' : 'Weak rejection.');
          state.order = null;
          return null;
        }
        const target = nearest && nearer(state.zones, p);
        if (target) state.order = { ...p, target, reason: p.reason.split(' Target from')[0] + ' Trial used nearer active zone.' };
      }
      return engine.processQuote(state, q);
    }
  };
}

// Run the actual polling service against a virtual clock and private in-memory
// SQLite database. Only the first bid of each forming row is exposed.
export function serviceReplay(data, createScanner = createXauBot) {
  const db = new DatabaseSync(':memory:');
  const primary = { feed: 'MetaQuotes-Demo|XAUUSD|bid|offset=7200', id: 'offline', symbol: 'XAUUSD' };
  const clock = goldHistoryClock(goldClockId(primary.feed));
  const stored = row => ({ ...row, time: clock.toStored(row.time) });
  const history = data.warm.map(stored);
  let now = data.from * 1000, latest = null, forming = null, cursor = 0;
  const scanner = createScanner({
    db, instruments: { primaryInfo: () => primary },
    market: { connected: true, historyConnected: true, contractSize: 100, profitCurrency: 'USD', symbol: primary.symbol },
    mt5: {
      latest: () => latest,
      candles(frame, count, cutoff) {
        assert.equal(frame, '1m');
        assert.ok(!forming || forming.time < cutoff);
        return forming ? [...history.slice(1 - count), forming] : history.slice(-count);
      }
    },
    viewers: () => 1, now: () => now, auto: false
  });
  let poll = now + 1000;
  try {
    for (const q of data.ticks) {
      while (poll < q.ms) {
        now = poll;
        scanner.poll();
        poll += 1000;
      }
      now = q.ms;
      const time = Math.floor(now / 60000) * 60;
      if (q.isBid && forming?.time !== clock.toStored(time)) {
        if (forming) {
          const done = data.minutes[cursor++];
          assert.ok(done.time + 60 <= now / 1000 && clock.toStored(done.time) === forming.time);
          history.push(stored(done));
        }
        forming = stored({ time, open: q.bid, high: q.bid, low: q.bid, close: q.bid, tick_volume: 1 });
      }
      latest = { bid: q.bid, ask: q.ask, receivedAt: now, time_msc: clock.toStored(now / 1000) * 1000, raw: { symbol: 'XAUUSD' } };
      scanner.quote(latest);
    }
    const view = scanner.read(new URLSearchParams('limit=50'));
    assert.notEqual(view.status, 'error');
    assert.equal(view.trades.length, view.total);
    assert.ok(!view.snapshot.position);
    return view.trades.reverse();
  } finally {
    scanner.stop();
    db.close();
  }
}
