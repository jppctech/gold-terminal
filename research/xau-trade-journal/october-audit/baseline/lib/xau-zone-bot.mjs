import { advanceStructure, aggregateFive, signFor } from './xau-zones.mjs';
import { featuresFor, learnOutcome, newModel, observeMarket, scoreFor } from './xau-zone-learning.mjs';

export const rules = Object.freeze({ lot: 0.06, contract: 100, buffer: 2, maxRisk: 50, minR: 2, daily: 4 });
const ist = utc => utc + 19800;
const day = utc => Math.floor(ist(utc) / 86400);
const money = value => Math.round(value * 100) / 100;
const price = value => value.toFixed(2);
const fmtTime = time => new Date(ist(time) * 1000).toISOString().slice(5, 16).replace('T', ' ') + ' IST';
export function canEnter(time) {
  const clock = ist(time) % 86400;
  return clock >= 21600 && clock < 84600;
}

export function confirmsEntry(side, previous, current) {
  if (!previous || current.time !== previous.time + 60) return false;
  if (side === 'long') return current.close > current.open && current.close > previous.high;
  return side === 'short' && current.close < current.open && current.close < previous.low;
}

export function createBotState() {
  return {
    version: 1, lastTime: null, lastFive: null, minutes: [], fives: [], zones: [], sessions: [],
    pending: null, order: null, position: null, recent: [], model: newModel(), market: {},
    day: null, dayCount: 0, observations: 0, liveMinutes: 0, decisions: [],
    lastDecision: 'Collecting closed minutes for the first five-minute swings.'
  };
}

function rotateDay(state, time) {
  if (day(time) !== state.day) {
    state.day = day(time);
    state.dayCount = 0;
  }
}

function note(state, time, message) {
  state.lastDecision = message;
  state.decisions.unshift({ time, message });
  state.decisions.length = Math.min(12, state.decisions.length);
}

function describe(test) {
  const { zone, session, swept, reversal, reclaimed, outside, active } = test;
  const label = zone.side === 'long' ? 'W demand' : 'M supply';
  const event = swept ? 'sweep' : 'retest';
  const where = outside ? 'outside the band' : reclaimed ? 'clear of the band' : 'inside the band';
  return `${label} from ${fmtTime(zone.time)}. ${session ? session + ' ' : ''}${event} ${zone.tests}${active ? ' during ' + active : ''}. ` +
    `${reversal ? 'Post-break reversal' : test.strong ? '5m rejection' : 'Weak 5m rejection'} closed ${where}, ${Math.round(test.recovery * 100)}% recovery, ${Math.round(test.wick * 100)}% wick.`;
}

function selectTest(state, reactions, time) {
  if (!reactions.length) return;
  const candidates = reactions.filter(t => t.target).map(test => {
    const features = featuresFor(test, state.market);
    return { test, features, rank: scoreFor(state.model, features) };
  }).sort((a, b) => {
    // Prefer a fresh local level over a distant overlap, then rank comparable
    // candidates by evidence. No price or label after this close enters here.
    const quality = t => Number(t.strong) + Number(t.zone.tests === 1) +
      Number(t.bar.time - t.zone.time < 8 * 3600);
    return quality(b.test) - quality(a.test) || b.rank - a.rank;
  });
  if (!candidates.length) return note(state, time, 'Skipped the 5m rejection. No prior opposing zone was available.');
  const { test, features } = candidates[0];
  state.pending = {
    side: test.zone.side, zone: test.zone, anchorTime: test.bar.time, minute: 0, previous: null,
    extreme: test.extreme, target: test.target, features, reason: describe(test),
    reaction: test.bar, outside: test.outside
  };
  note(state, time, `${state.pending.reason} Waiting for fresh 1m candles.`);
}

function timeEntry(state, bar, five) {
  const p = state.pending;
  const long = p.side === 'long';
  const time = bar.time + 60;
  const fail = message => {
    state.pending = null;
    note(state, time, message);
  };
  if (long ? bar.high >= p.target.price : bar.low <= p.target.price) {
    return fail('Cancelled. Price reached the opposing zone before entry.');
  }
  if (five && (long ? five.close < p.zone.low : five.close > p.zone.high)) {
    return fail('Cancelled. A later 5m candle closed through the far edge.');
  }
  p.extreme = long ? Math.min(p.extreme, bar.low) : Math.max(p.extreme, bar.high);
  p.minute++;
  const previous = p.previous;
  p.previous = bar;
  if (!confirmsEntry(p.side, previous, bar)) return;
  if (long ? bar.close < p.zone.low : bar.close > p.zone.high) return;
  const prior = long ? previous.high : previous.low;
  state.order = {
    ...p, prior, confirmed: time,
    reason: `${p.reason} Minute ${p.minute} closed at ${price(bar.close)} ${long ? 'above' : 'below'} ${price(prior)}. Target from ${fmtTime(p.target.time)}.`
  };
  state.pending = null;
  note(state, time, `Confirmed ${p.side} on minute ${p.minute}. Checking the next quote.`);
}

// Input is a finalized M1 candle with a UTC opening time in seconds. Warm-up
// reconstructs context only. Historical bars cannot open a delayed position.
export function processMinute(state, input, { live = false } = {}) {
  const { time, open, high, low, close, tick_volume } = input;
  if (!Number.isInteger(time) || time % 60 || ![open, high, low, close].every(Number.isFinite) ||
    low <= 0 || low > Math.min(open, close) || high < Math.max(open, close)) throw Error('Invalid closed M1 candle');
  if (state.lastTime !== null && time <= state.lastTime) return;
  const gap = state.lastTime !== null && state.lastTime + 60 !== time;
  const end = time + 60;
  const bar = { time, open, high, low, close, tick_volume: tick_volume ?? null };
  rotateDay(state, end);
  if (!live || gap || !canEnter(end)) {
    if (state.order || state.pending) note(state, end, gap || !live ? 'Cancelled after missing live minutes.' : 'Entry window closed.');
    state.pending = state.order = null;
  }
  if (state.order) {
    state.order = null;
    note(state, end, 'Skipped. No fresh execution quote within one minute.');
  }
  if (gap || time % 300 === 0) state.minutes = [];
  state.minutes.push(bar);
  const five = aggregateFive(state.minutes);
  const reactions = five ? advanceStructure(state, five) : [];
  if (live && !gap && canEnter(end) && !state.position) {
    if (state.dayCount >= rules.daily) {
      if (reactions.length) note(state, end, 'Skipped. Four paper positions already opened today.');
    } else {
      if (state.pending) timeEntry(state, bar, five);
      if (!state.pending && !state.order) selectTest(state, reactions, end);
    }
  }
  observeMarket(state.market, bar);
  state.lastTime = time;
  state.observations++;
  if (live) state.liveMinutes++;
}

function openPaper(state, q) {
  const p = state.order;
  if (q.time < p.confirmed) return;
  state.order = null;
  const skip = reason => note(state, q.time, 'Skipped ' + p.side + '. ' + reason);
  if (q.time >= p.confirmed + 60) return skip('Late quote.');
  if (!canEnter(q.time) || !canEnter(p.confirmed)) return skip('Outside entry hours.');
  rotateDay(state, q.time);
  if (state.dayCount >= rules.daily) return skip('Daily limit reached.');
  const s = signFor(p.side);
  const entry = s === 1 ? q.ask : q.bid;
  const sl = s === 1 ? Math.min(p.zone.low, p.extreme) - rules.buffer : Math.max(p.zone.high, p.extreme) + rules.buffer;
  const tp = p.target.price;
  const stop = (entry - sl) * s;
  const distance = (tp - entry) * s;
  if (stop <= q.ask - q.bid || distance <= 0) return skip('Quote outside the plan.');
  const risk = stop * rules.lot * rules.contract;
  const rr = distance / stop;
  if (risk > rules.maxRisk + 1e-9) return skip(`${price(risk)} planned risk exceeds $50 at 0.06 lots.`);
  if (rr + 1e-10 < rules.minR) return skip(`Nearest opposing zone offers ${rr.toFixed(3)}R, below 2R.`);
  const features = { ...p.features, spread: Math.min(1, (q.ask - q.bid) / stop) };
  const score = money(scoreFor(state.model, features));
  state.position = {
    id: p.zone.id + '-' + p.confirmed, side: p.side, zone: p.zone, anchorTime: p.anchorTime,
    minute: p.minute, prior: p.prior, confirmed: p.confirmed, signal: p.previous, reaction: p.reaction,
    targetTime: p.target.time, entryTime: q.time, entry, sl, tp, risk, lot: rules.lot, rr,
    score, features, reason: p.reason, spread: q.ask - q.bid, sample: state.model.samples,
    weights: { ...state.model.weights }, modelVersion: state.model.version, bestR: 0, worstR: -(q.ask - q.bid) / stop
  };
  state.dayCount++;
  note(state, q.time, `Paper ${p.side} opened at ${price(entry)}. Score ${Math.round(score)}/100.`);
}

function finish(state, fields) {
  const trade = { ...state.position, ...fields };
  trade.learning = learnOutcome(state.model, trade);
  state.position = null;
  state.recent = [trade, ...state.recent.slice(0, 4)];
  note(state, trade.exitTime, trade.review);
  return trade;
}

// A sampled bid/ask is the sole execution input. Never infer the order of
// barrier touches from a candle, or round a gap back to the desired exit.
export function processQuote(state, q) {
  if (!q || ![q.time, q.bid, q.ask].every(Number.isFinite) || q.bid <= 0 || q.ask < q.bid) return null;
  if (!state.position) {
    if (state.order) openPaper(state, q);
    return null;
  }
  const p = state.position;
  if (q.time < p.entryTime) return null;
  const long = p.side === 'long';
  const exit = long ? q.bid : q.ask;
  const move = signFor(p.side) * (exit - p.entry);
  const r = move / Math.abs(p.entry - p.sl);
  p.bestR = Math.max(p.bestR, r);
  p.worstR = Math.min(p.worstR, r);
  const won = long ? exit >= p.tp : exit <= p.tp;
  if (!won && (long ? exit > p.sl : exit < p.sl)) return null;
  const review = `${long ? 'Bid' : 'Ask'} reached ${won ? 'the opposing zone' : 'the stop beyond the tested zone'} at ${price(exit)}. ` +
    (won ? `Worst observed excursion ${p.worstR.toFixed(2)}R.` : `Best observed move before the stop +${p.bestR.toFixed(2)}R.`);
  return finish(state, { exitTime: q.time, exit, result: won ? 'win' : 'loss',
    pnl: money(move * p.lot * rules.contract), r, review });
}

export function interruptBot(state, reason, time = Date.now() / 1000) {
  state.order = state.pending = null;
  const review = reason + ' No outcome inferred across the interruption.';
  if (!state.position) {
    note(state, time, reason);
    return null;
  }
  return finish(state, { exit: null, exitTime: time, result: 'unverified', pnl: null, r: null, review });
}

export function botSnapshot(state) {
  const { model, dayCount, observations, liveMinutes, position, pending, market, lastDecision, decisions, recent } = state;
  const last = state.minutes.at(-1)?.close;
  const zones = ['long', 'short'].flatMap(side => state.zones
    .filter(z => z.armed && z.side === side && !z.breakCount)
    .sort((a, b) => Math.abs(a.high + a.low - 2 * last) - Math.abs(b.high + b.low - 2 * last)).slice(0, 3));
  return { model, dayCount, observations, liveMinutes, position, pending, market, lastDecision, decisions, recent, zones };
}
