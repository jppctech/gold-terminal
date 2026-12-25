import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createXauBot, quoteForBot } from '../server/xau-bot.mjs';
import { base, fixture, candle } from './xau-bot-fixture.mjs';

function stream(t) {
  const db = new DatabaseSync(':memory:');
  const market = { connected: true, historyConnected: true, contractSize: 100, symbol: 'XAUUSD', profitCurrency: 'USD' };
  const primary = { feed: 'MetaQuotes-Demo|XAUUSD|bid|offset=7200', id: 'primary', symbol: market.symbol };
  const bars = [...fixture(), candle(base + 57*60, 104.6, 105, 104, 104.6)];
  let ms = (base + 54 * 60 + 1) * 1000, count = 55, users = 1, bid = 104.6;
  const raw = () => ({ time_msc: ms, bid, ask: bid + .2, receivedAt: ms, raw: {symbol:market.symbol} });
  const mt5 = { latest: raw, candles(frame, n) {
    assert.equal(frame, '1m');
    return bars.slice(0, count).slice(-n);
  } };
  const instances = [];
  function start() {
    const bot = createXauBot({ db, instruments:{primaryInfo:()=>primary}, mt5, market, viewers:()=>users, now:()=>ms, auto:false });
    instances.push(bot);
    bot.poll();
    return bot;
  }
  t.after(() => { instances.forEach(b => b.stop()); db.close(); });
  const bot = start();
  function advance(index, withNewer = true, tickOnly = false) {
    while (ms < (base + index*60) * 1000) {
      ms = Math.min(ms + 10000, (base + index*60)*1000);
      bot.quote(raw());
      if (ms < (base + index*60)*1000) bot.poll();
    }
    count = index + Number(withNewer);
    if (tickOnly) return quote(bid, 125);
    ms += 1100;
    bot.poll();
  }
  function quote(value, delta = 100) {
    ms += delta;
    bid = value;
    bot.quote(raw());
  }
  function enter() {
    advance(55); advance(56); advance(57);
    assert.equal(bot.read().snapshot.position, null);
    quote(104.6);
    assert.ok(bot.read().snapshot.position);
  }
  return { db, bot, market, enter, raw, start, advance, quote, viewers: n => { users=n; bot.poll(); } };
}

test('age check rejects stale republished MT5 quotes and applies legacy broker DST only to source time', () => {
  const now = Date.parse('2026-07-02T12:00:00Z');
  const quote = { bid: 3900, ask: 3900.2, raw:{symbol:'XAUUSD'}, receivedAt: now, time_msc: now + 3600000 };
  const parse = q => quoteForBot(q, now, 'metaquotes-eet', 'XAUUSD');
  assert.equal(parse(quote).time, now / 1000);
  assert.equal(parse({ ...quote, receivedAt:now-20000 }), null);
  assert.equal(parse({ ...quote, time_msc:now-100000 }), null);
  assert.equal(parse({ ...quote, raw:{symbol:'EURUSD'} }), null);
  assert.equal(parse({ ...quote, ask:3890 }), null);
  assert.equal(parse({ ...quote, time_msc:now+3620000 }), null);
});

test('requires a newer MT5 row before consuming a close and ignores repeated polls', t => {
  const f = stream(t);
  assert.equal(f.bot.read().snapshot.liveMinutes, 0);
  f.advance(55, false);
  assert.equal(f.bot.read().snapshot.pending, null);
  assert.equal(f.bot.read().status, 'warming');
  f.advance(55);
  assert.equal(f.bot.read().snapshot.pending.minute, 0);
  f.bot.poll();
  assert.equal(f.bot.read().snapshot.liveMinutes, 1);
  f.advance(56);
  assert.equal(f.bot.read().snapshot.pending.minute, 1);
  f.advance(57);
  f.quote(104.6);
  assert.equal(f.bot.read().snapshot.position.tp, 123);
  assert.equal(f.bot.read().total, 0);
});

test('a fresh tick can detect the closed minute early but cannot fill its own signal', t => {
  const f=stream(t);
  f.advance(55);
  f.advance(56);
  f.advance(57,true,true);
  const first=f.bot.read().snapshot;
  assert.ok(first.awaitingQuote);
  assert.equal(first.position,null);
  f.bot.quote(f.raw());
  assert.equal(f.bot.read().snapshot.position,null);
  f.quote(104.6,100);
  const {position}=f.bot.read().snapshot;
  assert.ok(position.entryTime-position.confirmed<.3);
  assert.equal(position.assessment.mode,'shadow');
});

test('the fast path respects the feed contract and cannot read a developing minute', t => {
  const f=stream(t);
  f.advance(55);
  f.advance(56);
  f.advance(57,false,true);
  assert.equal(f.bot.read().snapshot.awaitingQuote,false);
  f.market.contractSize=1;
  f.advance(57,true,true);
  assert.equal(f.bot.read().snapshot.awaitingQuote,false);
  f.bot.poll();
  assert.equal(f.bot.read().status,'unavailable');
  assert.equal(f.bot.read().snapshot.pending,null);
});

test('a feed fault between polls invalidates a confirmation even when the next quote is healthy', t => {
  for (const key of ['historyConnected', 'connected', 'contractSize']) {
    const f = stream(t);
    f.advance(55);
    f.advance(56);
    f.advance(57);
    assert.ok(f.bot.read().snapshot.awaitingQuote);
    const before = f.market[key];
    f.market[key] = key === 'contractSize' ? 1 : false;
    f.quote(104.6);
    f.market[key] = before;
    f.quote(104.6);
    const { snapshot } = f.bot.read();
    assert.equal(snapshot.awaitingQuote, false);
    assert.equal(snapshot.position, null);
    assert.equal(snapshot.model.samples, 0);
    assert.match(snapshot.lastDecision, /inputs unavailable/);
  }
});

test('review lessons are opt-in and independent of the running paper ledger', t => {
  const f = stream(t);
  assert.equal(f.bot.read().study, undefined);
  const { study, total, snapshot } = f.bot.read(new URLSearchParams('study=1'));
  assert.equal(study.training.cases, 42);
  assert.equal(study.examples.length, 7);
  assert.equal(study.examples.filter(r => r.kept).length, 3);
  assert.equal(study.examples.filter(r => !r.kept && r.outcome === 'win').length, 0);
  assert.equal(total, 0);
  assert.equal(snapshot.model.samples, 0);
  assert.equal(snapshot.scoring.mode, 'shadow');
});

test('the same feed shares one scanner, persists each verified close and its model exactly once', t => {
  const f = stream(t);
  f.viewers(2);
  const follower = f.start();
  assert.equal(follower.read().status, 'shared');
  f.enter();
  f.viewers(1);
  assert.equal(follower.read().snapshot.dayCount, 1);
  f.quote(96.8);
  f.quote(96.6);
  const result = f.bot.read();
  assert.equal(result.total, 1);
  assert.equal(result.trades[0].result, 'loss');
  assert.equal(result.snapshot.model.losses, 1);
  assert.ok(result.trades[0].update.changes.recovery < 0);
  assert.equal(f.bot.read(new URLSearchParams('offset=1')).trades.length, 0);
  f.bot.stop();
  follower.poll();
  const restored = follower.read();
  assert.deepEqual(restored.snapshot.model, result.snapshot.model);
  assert.equal(restored.total, 1);
  assert.equal(restored.snapshot.position, null);
});

test('missed quotes across a stop and missing app sessions do not create training labels', t => {
  const f = stream(t);
  f.enter();
  f.quote(95, 31000);
  f.bot.poll();
  const page = f.bot.read();
  assert.equal(page.total, 1);
  assert.equal(page.trades[0].result, 'unverified');
  assert.equal(page.snapshot.model.samples, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM xau_paper_history').get().n, 1);
});

test('closing the last terminal records an interrupted plan and releases the feed', t => {
  const f = stream(t);
  f.enter();
  f.viewers(0);
  assert.equal(f.bot.read().trades[0].result, 'unverified');
  f.quote(123);
  f.viewers(1);
  assert.equal(f.bot.read().snapshot.model.samples, 0);
  assert.equal(f.bot.read().snapshot.position, null);
});

test('history outage cancels an unfilled signal but permits monitored exits', t => {
  const f = stream(t);
  f.enter();
  f.market.historyConnected = false;
  f.bot.poll();
  f.quote(124);
  assert.equal(f.bot.read().trades[0].result, 'win');
  assert.equal(f.bot.read().snapshot.model.wins, 1);
});

test('a rollback cannot leave a learned weight without a matching journal row', t => {
  const f = stream(t);
  f.enter();
  f.db.exec("CREATE TRIGGER fail_update BEFORE INSERT ON xau_paper_state BEGIN SELECT RAISE(ABORT,'storage failure'); END;");
  const log = t.mock.method(console,'error', () => {});
  f.quote(124);
  assert.equal(f.bot.read().status, 'error');
  assert.equal(log.mock.callCount(), 1);
  assert.equal(f.bot.read().total, 0);
  f.db.exec('DROP TRIGGER fail_update');
  f.bot.poll();
  assert.equal(f.bot.read().snapshot.model.samples, 0);
  assert.equal(f.bot.read().trades[0].result, 'unverified');
});
