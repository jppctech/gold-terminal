import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { gradeAudit } from '../lib/xau-audits.mjs';
import { attachCoach, compileCoach } from '../lib/xau-coach-model.mjs';
import { goldClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { isGoldUsd } from '../lib/gold-session-breakout.mjs';
import {
  botSnapshot, canEnter, createBotState, interruptBot, processMinute, processQuote, rules
} from '../lib/xau-zone-bot.mjs';

// Offline scores are advisory. A missing export must never prevent exits
// or turn off the paper scanner. Model-driven entry is a replay experiment.
function loadReview() {
  try {
    const read = name => JSON.parse(readFileSync(new URL('../lib/'+name,import.meta.url),'utf8'));
    return compileCoach(read('xau-coach-reviewed.json'), { library: read('xau-coach-cases.json') });
  } catch (err) {
    console.warn('[XAU paper] Offline review unavailable.', err.message);
    return null;
  }
}
const review = loadReview();

// Read-only and independent of the paper feed, its lease and its weights.
// Never load a policy or copy a historical position into the live journal.
export async function readTrainingReplay() {
  const { reviews, stats, result, modelId } = JSON.parse(
    await readFile(new URL('../lib/xau-replays.json', import.meta.url), 'utf8'));
  if (!result?.id || result.id !== modelId || !reviews?.length) throw Error('Incomplete replay');
  const variants = ['baseline','g4','specialist','blind','strict','ungated'];
  const counts = {};
  const eligible = reviews.filter(e => e.primary && e.zoneLabel === 1 && e.reference.eligible);
  for (const k of variants) {
    const { drawn, tests } = stats[k];
    counts[k] = {
      bands: drawn.overlap90 + tests.overlap90, total: drawn.count + tests.count,
      signals: eligible.filter(e => e[k].pass && e[k].matchedSignal).length,
      entries: eligible.filter(e => e[k].matchedEntry).length, eligible: eligible.length
    };
  }
  return {
    modelId, counts, runs: result.runs.filter(r => r.set === 'reserved' && r.lag === 2000),
    cases: reviews.map(e => {
      const { id, primary, anchor, origin, kind, side, low, high, entry, sl, tp, stopSource, event,
        lesson, plot, reference, zoneLabel, taught, line } = e;
      const models = {};
      for (const k of variants) {
        const { shape, pass, iou, matchedEntry, matchedSignal, first, decision, execution,
          opportunity, confirmed, position } = e[k];
        models[k] = { shape, pass, iou, matchedEntry, matchedSignal, first, decision, execution, audit: gradeAudit(e,k),
          chosen: opportunity?.zone, confirmed, position };
      }
      return { id, primary, anchor, origin, kind, side, low, high, entry, sl, tp, stopSource, event,
        lesson, plot, reference, zoneLabel, taught, line, models, pivot: e.source.time, test: e.testBar.time };
    })
  };
}

// Desktop and browser servers can share one database. Only its lease owner
// advances the cursor, records exits and learns. Readers can never place orders.
function journal(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS xau_paper_state (
      feed TEXT PRIMARY KEY, state TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS xau_paper_lease (
      feed TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS xau_paper_history (
      feed TEXT NOT NULL, id TEXT NOT NULL, opened REAL NOT NULL, trade TEXT NOT NULL, PRIMARY KEY(feed,id)
    );
    CREATE INDEX IF NOT EXISTS xau_paper_recent ON xau_paper_history(feed,opened DESC);
  `);
  const owner = randomUUID();
  const acquire = db.prepare(`INSERT INTO xau_paper_lease VALUES(?,?,?)
    ON CONFLICT(feed) DO UPDATE SET owner=excluded.owner, expires=excluded.expires
    WHERE owner=excluded.owner OR expires<=?`);
  const release = db.prepare('DELETE FROM xau_paper_lease WHERE feed=? AND owner=?');
  const owns = db.prepare('SELECT 1 FROM xau_paper_lease WHERE feed=? AND owner=? AND expires>?');
  const load = db.prepare('SELECT state FROM xau_paper_state WHERE feed=?');
  const save = db.prepare('INSERT OR REPLACE INTO xau_paper_state VALUES(?,?,?)');
  const close = db.prepare('INSERT INTO xau_paper_history VALUES(?,?,?,?)');
  const count = db.prepare('SELECT count(*) n FROM xau_paper_history WHERE feed=?');
  const rows = db.prepare('SELECT trade FROM xau_paper_history WHERE feed=? ORDER BY opened DESC LIMIT ? OFFSET ?');
  return {
    acquire: (key, now) => acquire.run(key, owner, now + 15000, now).changes === 1,
    release: key => release.run(key, owner),
    read(key) {
      const raw = load.get(key);
      if (!raw) return attachCoach(createBotState(),review);
      const data = JSON.parse(raw.state);
      if (data.version !== 1 || data.model?.version !== 1) throw Error('Unsupported paper bot state');
      return attachCoach(data,review);
    },
    write(key, now, state, trade) {
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!owns.get(key, owner, now)) throw Error('Paper scanner lease expired');
        if (trade) close.run(key, trade.id, trade.entryTime, JSON.stringify(trade));
        save.run(key, JSON.stringify(state), now);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    page(key, limit, offset) {
      return { total: count.get(key).n, trades: rows.all(key, limit, offset).map(r => JSON.parse(r.trade)) };
    }
  };
}

const seconds = ms => Math.floor(ms / 1000);
const minute = ms => Math.floor(ms / 60000) * 60;
const hasWork = state => state.position || state.pending || state.order;
const ageLimit = 15000;
const maxSilence = 30000;

export function quoteForBot(raw, now, clockId, symbol) {
  if (!raw || raw.raw?.symbol !== symbol || !Number.isFinite(raw.bid) || !Number.isFinite(raw.ask) ||
      raw.bid <= 0 || raw.ask < raw.bid || !Number.isFinite(raw.receivedAt) || !Number.isFinite(raw.time_msc)) return null;
  const time = goldHistoryClock(clockId).toUtc(raw.time_msc / 1000);
  const ages = [now - time * 1000, now - raw.receivedAt];
  if (ages.some(age => age < -1500 || age > ageLimit)) return null;
  return { time, bid: raw.bid, ask: raw.ask };
}

export function createXauBot({ db, instruments, mt5, market, viewers, now = Date.now, auto = true }) {
  const store = journal(db);
  let state, key, symbol, clockId, primaryId;
  let lease = 0, activeSince = null, lastQuote = null, orderSince = null, lastRead = 0;
  let status = 'warming', message = 'Waiting for the terminal stream.', stopped = false;
  function report(next, text) {
    status = next;
    message = text;
  }
  function fail(error) {
    // Re-read committed state on retry. Never keep an uncommitted model update.
    console.error('[XAU paper]', error.message);
    state = null;
    lease = 0;
    activeSince = null;
    report('error', 'Paper scanner paused. Could not safely update the local journal.');
  }
  function interrupt(reason, ms) {
    activeSince = null;
    orderSince = null;
    if (!state || !hasWork(state)) return;
    const record = interruptBot(state, reason, ms / 1000);
    store.write(key, ms, state, record);
  }
  function relinquish(ms) {
    if (lease > ms) interrupt('Terminal monitoring ended.', ms);
    if (lease) store.release(key);
    lease = lastRead = 0;
    lastQuote = activeSince = orderSince = state = null;
    report('offline', 'Waiting for an open terminal.');
  }
  function own(ms) {
    if (lease > ms + 10000) return true;
    const item = instruments.primaryInfo();
    if (!item || !isGoldUsd(item.symbol) || item.feed.split('|')[2] !== 'bid') {
      report('unavailable', 'Select a primary MT5 XAUUSD bid feed to run the scanner.');
      return false;
    }
    key = item.feed;
    symbol = item.symbol;
    primaryId = item.id;
    clockId = goldClockId(key);
    if (!store.acquire(key, ms)) {
      lease = 0;
      state = null;
      report('shared', 'Another Tickspire window owns the scanner. Showing its saved state.');
      return false;
    }
    if (!state || lease <= ms) {
      state = store.read(key);
      lastRead = 0;
      lastQuote = null;
      interrupt('Monitoring restarted.', ms);
    }
    lease = ms + 15000;
    return true;
  }
  function consume(raw, ms) {
    if (!state || lease <= ms) return;
    // A brief outage can occur entirely between two polls. Do not reopen
    // the old confirmation when the next quote sees a healthy feed.
    if ((state.pending || state.order) && (!market.connected || !market.historyConnected || !matchesContract())) {
      interrupt('Live inputs unavailable.', ms);
      return;
    }
    if (!market.connected) return;
    const q = quoteForBot(raw, ms, clockId, symbol);
    if (!q || (lastQuote && q.time <= lastQuote.time)) return;
    if (lastQuote && (q.time - lastQuote.time) * 1000 > maxSilence) interrupt('Quote stream interrupted.', ms);
    lastQuote = q;
    if (!state.position && !state.order && !state.pending?.retry) return;
    if (state.order && raw.receivedAt < orderSince) return;
    if (state.order && (!canEnter(ms / 1000) || ms / 1000 >= state.order.confirmed + 60)) {
      interrupt('The entry window or signal expired before a fresh quote.', ms);
      return;
    }
    const waiting = state.order, pending = state.pending;
    const record = processQuote(state, q);
    if (record || waiting !== state.order || pending !== state.pending) store.write(key, ms, state, record);
  }
  function quote(raw) {
    if (stopped || !viewers()) return;
    const ms = now();
    try {
      // Consume this tick first. A newly confirmed order may use only a
      // subsequent distinct quote, never the tick that triggered the read.
      const previous = lastQuote;
      consume(raw, ms);
      if (lastQuote !== previous && activeSince !== null && market.historyConnected &&
          matchesContract() && state.lastTime === minute(ms) - 120) readMinutes(ms, true);
    } catch (error) { fail(error); }
  }
  function matchesContract() {
    return (!market.contractSize || market.contractSize === rules.contract) &&
      (!market.profitCurrency || market.profitCurrency === 'USD') && (!market.symbol || market.symbol === symbol);
  }
  function readMinutes(ms, ready) {
    const current = minute(ms);
    if (state.lastTime === current - 60 || ms - lastRead < (ready && state.lastTime === current - 120 ? 100 : 1000)) return;
    lastRead = ms;
    const clock = goldHistoryClock(clockId);
    const count = !state.lastTime || current - state.lastTime > 600 ? 2201 : 12;
    const bars = mt5.candles('1m', count, clock.toStored(seconds(ms)) + 1);
    if (bars.length < 2) return;
    // Bridge quotes and OHLC history are asynchronous. A newer M1 row must
    // exist as proof the preceding row is no longer the developing candle.
    const latest = Math.min(current, clock.toUtc(bars.at(-1).time));
    const before = state.lastTime;
    for (const b of bars) {
      const time = clock.toUtc(b.time);
      if (time >= latest || (state.lastTime !== null && time <= state.lastTime)) continue;
      const live = ready && activeSince !== null && activeSince < current * 1000 &&
        time === current - 60 && state.lastTime === time - 60 && state.fives.length >= 5;
      processMinute(state, { ...b, time }, { live });
    }
    if (before !== state.lastTime) {
      if (state.order) orderSince = ms;
      store.write(key, ms, state);
    }
  }
  function poll() {
    if (stopped) return;
    const ms = now();
    try {
      if (!viewers()) {
        if (lease) relinquish(ms);
        return;
      }
      if (!own(ms)) return;
      const raw = mt5.latest();
      consume(raw, ms);
      const feedReady = market.connected && quoteForBot(raw, ms, clockId, symbol);
      const compatible = matchesContract();
      const ready = feedReady && market.historyConnected && compatible;
      if (!ready) {
        activeSince = null;
        if (!lastQuote || ms - lastQuote.time * 1000 > maxSilence) interrupt('No fresh quote for 30 seconds.', ms);
        else if (state.pending || state.order) interrupt('Live inputs unavailable.', ms);
      }
      readMinutes(ms, ready);
      if (!compatible) return report('unavailable', 'This feed does not match the journal’s USD gold contract.');
      if (!feedReady) return report('offline', 'Waiting for a fresh MT5 bid and ask. New entries are paused.');
      if (!market.historyConnected || state.fives.length < 5 || state.lastTime !== minute(ms) - 60) {
        return report('warming', 'Waiting for confirmed MT5 minutes and swing history.');
      }
      activeSince ??= ms;
      if (!canEnter(ms / 1000)) return report('paused', 'Entries resume at 06:00 IST. Monitoring exits and market conditions.');
      if (state.dayCount >= rules.daily) return report('paused', 'Daily limit reached. Monitoring exits and market conditions.');
      report('active', state.position ? 'Monitoring the open paper position.' :
        state.order ? 'Waiting for a fresh execution quote.' : state.pending ? 'Checking the next 1m close.' : 'Scanning for a 5m rejection.');
    } catch (error) { fail(error); }
  }
  function read(params = new URLSearchParams()) {
    const limit = Math.min(50, Math.max(1, Math.floor(Number(params.get('limit')) || 20)));
    const offset = Math.max(0, Math.min(10000000, Math.floor(Number(params.get('offset')) || 0)));
    const current = state || (key && status !== 'error' ? store.read(key) : null);
    return {
      status, message, symbol, primaryId, clockId, asOf: current?.lastTime != null ? current.lastTime + 60 : null,
      snapshot: current ? botSnapshot(current) : null,
      study: params.get('study') === '1' ? review?.study : undefined,
      ...(key ? store.page(key, limit, offset) : { total: 0, trades: [] })
    };
  }
  const timer = auto && setInterval(poll, 1000);
  timer?.unref?.();
  function stop() {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    try { relinquish(now()); } catch (error) { fail(error); }
  }
  return { quote, poll, read, stop };
}
