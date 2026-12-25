// Read-only XAU paper-engine audit. No imports from the live broker or its journal.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { goldClockId, goldHistoryClock } from '../../../lib/gold-history-clock.mjs';
import * as engine from './baseline/lib/xau-zone-bot.mjs';
import { advanceStructure } from './baseline/lib/xau-zones.mjs';

export const utc = stamp => Date.parse('2026-10-' + stamp.replace(' ', 'T') + ':00+05:30') / 1000;
export const ist = time => new Date(Math.round(time * 1000) + 19800000).toISOString().slice(0, 23).replace('T', ' ');
export const windows = [
  { name: '4', days: [13], start: '13 04:15', end: '14 00:20' },
  { name: '3 + 1/2', days: [20, 21], start: '20 07:55', end: '21 20:20' }
];
const sha = data => createHash('sha256').update(data).digest('hex');
export const fingerprint = () => Object.fromEntries(['lib/xau-zone-bot', 'lib/xau-zones', 'lib/xau-zone-learning',
  'lib/trading-sessions', 'lib/gold-history-clock', 'server/xau-bot'].map(file => [file, sha(readFileSync(
    file.includes('/xau-') ? new URL('./baseline/' + file + '.mjs', import.meta.url) : file + '.mjs'))]));

function addBar(map, time, bid) {
  if (!map.has(time)) map.set(time, { time, open: bid, high: bid, low: bid, close: bid, tick_volume: 0 });
  const bar = map.get(time);
  bar.high = Math.max(bar.high, bid);
  bar.low = Math.min(bar.low, bid);
  bar.close = bid;
  bar.tick_volume++;
}

export function readWindow({ name, days, start, end }) {
  const from = utc(start), until = utc(end);
  const db = new DatabaseSync('data-mt5-utc120-local/market.sqlite', { readOnly: true });
  const feed = db.prepare('select feed from mt5_identity').get().feed;
  assert.equal(feed, 'MetaQuotes-Demo|XAUUSD|bid|offset=7200');
  const clock = goldHistoryClock(goldClockId(feed));
  const raw = 'select time,open,high,low,close,tick_volume from mt5_bars where frame=? and time';
  const decode = b => ({ ...b, time: clock.toUtc(b.time) });
  const query = frame => db.prepare(raw + '>=? and time<? order by time')
    .all(frame, clock.toStored(from), clock.toStored(until)).map(decode);
  const warm = db.prepare(raw + '<? order by time desc limit 2200')
    .all('1m', clock.toStored(from)).reverse().map(decode);
  const minutes = query('1m'), fives = query('5m');
  db.close();
  assert.equal(warm.length, 2200);
  const ticks = [], m1 = new Map(), m5 = new Map(), firstBids = new Map();
  const tickHash = createHash('sha256');
  let duplicateMs = 0;
  for (const day of days) {
    const date = '2026-10-' + day;
    const midnight = Date.parse(date + 'T00:00:00+03:00'); // Before the October DST change
    assert.equal(clock.toStored(midnight / 1000) - midnight / 1000, 3600);
    const data = readFileSync('research/xau-retest/cache/quotes/' + date + '.npy');
    const offset = 10 + data.readUInt16LE(8);
    assert.equal(data.toString('ascii', 1, 6), 'NUMPY');
    assert.equal(data[6], 1);
    assert.ok(data.toString('ascii', 10, offset).includes("[('ms', '<i4'), ('bid', '<i4'), ('ask', '<i4'), ('isbid', '|b1')]"));
    assert.equal((data.length - offset) % 13, 0);
    let lo, hi;
    for (let i = offset; i < data.length; i += 13) {
      const ms = midnight + data.readInt32LE(i);
      if (ms < from * 1000 || ms >= until * 1000) continue;
      lo ??= i;
      hi = i + 13;
      const bid = data.readInt32LE(i + 4) / 100, ask = data.readInt32LE(i + 8) / 100;
      assert.ok(ms >= (ticks.at(-1)?.ms ?? 0) && bid > 0 && ask >= bid);
      const isBid = Boolean(data[i + 12]);
      if (isBid) {
        const minute = Math.floor(ms / 60000) * 60;
        if (!firstBids.has(minute)) firstBids.set(minute, ms);
        addBar(m1, Math.floor(ms / 60000) * 60, bid);
        addBar(m5, Math.floor(ms / 300000) * 300, bid);
      }
      if (ms === ticks.at(-1)?.ms) duplicateMs++;
      ticks.push({ ms, bid, ask, isBid });
    }
    assert.ok(hi > lo);
    tickHash.update(date).update(data.subarray(lo, hi));
  }
  // This check is outside the decision loop. Neither the final session range
  // nor a still-forming candle is passed to the strategy.
  assert.deepEqual([...m1.values()], minutes);
  assert.deepEqual([...m5.values()], fives);
  const digest = sha(JSON.stringify({ warm, minutes }));
  return { name, start, end, from, until, warm, minutes, fives, ticks, duplicateMs, firstBids, digest, tickDigest: tickHash.digest('hex') };
}

export function run(data, { delay = 2000, frozen = false, inspect, bot = engine, structure = advanceStructure, distinctQuote = false } = {}) {
  const s = bot.createBotState();
  for (const b of data.warm) bot.processMinute(s, b);
  assert.ok(!s.position && !s.pending && !s.order && !s.model.samples);
  const trades = [], tests = [], gaps = [];
  const initial = structuredClone(s.model);
  const settle = tr => {
    if (!tr) return;
    trades.push(tr);
    if (frozen) s.model = structuredClone(initial);
  };
  let active = null, lastMs = 0, cursor = 0, firstBid = 0, eligibleAfter = 0;
  const endTest = reason => {
    if (active) active.status = reason;
    active = null;
  };
  for (let k = 0; k < data.ticks.length; k++) {
    const q = data.ticks[k], { ms } = q;
    const now = ms / 1000;
    if (lastMs && ms - lastMs > 30000) {
      gaps.push({ from: lastMs / 1000, to: now, work: Boolean(s.pending || s.order || s.position) });
      settle(bot.interruptBot(s, 'Quote interruption', now));
      endTest('Interrupted');
    }
    // A new bid establishes a new M1 row. No final bar is released without it.
    if (q.isBid && ms >= firstBid) {
      firstBid = Math.floor(ms / 60000) * 60000 + 60000;
      while (cursor < data.minutes.length && (data.minutes[cursor].time + 60) * 1000 <= ms) {
        const b = data.minutes[cursor++];
        const live = b.time + 120 > now && s.lastTime === b.time - 60 && s.fives.length >= 5;
        const end = b.time + 60;
        let events = [], before, five;
        if (end % 300 === 0 && s.minutes.length === 4 && s.lastTime === b.time - 60) {
          five = data.fives.find(row => row.time === end - 300);
          assert.ok(five && five.time + 300 <= now);
          // Observe all candidate reactions on a copy, including the ones the
          // strategy ignores. Its state is only advanced by the public API.
          before = { zones: s.zones, sessions: s.sessions, fives: s.fives, lastFive: s.lastFive };
          events = structure(structuredClone(before), five);
          if (inspect) before = structuredClone(before);
        }
        const held = s.pending, outstanding = s.order;
        bot.processMinute(s, b, { live });
        if (active && ((held && held !== s.pending && !s.order) || (outstanding && !s.order))) {
          endTest(s.decisions.filter(d => d.time === end).at(-1)?.message || 'Cancelled');
        }
        if (five) {
          assert.deepEqual(s.fives.at(-1), five);
          inspect?.({ before, five, events, after: s });
          for (const e of events) {
            const selected = s.pending?.anchorTime === five.time && s.pending.zone.id === e.zone.id;
            const status = !live ? 'Warm-up' : !bot.canEnter(end) ? 'Hours' : s.position ? 'Position open' :
              s.dayCount >= bot.rules.daily ? 'Daily limit' : s.order || (held && s.pending === held) ? 'Already waiting' :
              !e.target ? 'No target' : selected ? 'Pending' : 'Outranked';
            const record = { ...e, selected, status };
            tests.push(record);
            if (selected) active = record;
          }
        }
        if (s.order) {
          assert.equal(active.zone.id, s.order.zone.id);
          active.order = s.order;
          // Keep the archived experiment reproducible. New comparisons
          // require a later timestamp than the bid proving the M1 close.
          eligibleAfter = Math.max(ms + Number(distinctQuote), s.order.confirmed * 1000 + delay);
        }
      }
    }
    if (ms === lastMs) continue; // Same rule as server/xau-bot.mjs
    lastMs = ms;
    if (!s.position && !(s.order && ms >= eligibleAfter)) continue;
    const waiting = s.order;
    const outcome = bot.processQuote(s, { time: now, bid: q.bid, ask: q.ask });
    if (waiting && !s.order) {
      active.quote = q;
      active.quoteIndex = k;
      active.trade = s.position?.id;
      endTest(s.position ? 'Entered' : s.lastDecision);
    }
    settle(outcome);
  }
  if (s.position) settle(bot.interruptBot(s, 'Chart cutoff', data.until));
  if (active) endTest('Chart cutoff');
  assert.equal(s.model.samples, frozen ? 0 : trades.filter(t => t.result !== 'unverified').length);
  assert.equal(new Set(trades.map(t => t.id)).size, trades.length);
  return { tests, trades, gaps, samples: s.model.samples, cursor };
}
