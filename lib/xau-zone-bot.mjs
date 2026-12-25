import { advanceStructure, aggregateFive, signFor, targetFor } from './xau-zones.mjs';
import { featuresFor, learnOutcome, newModel, observeMarket, scoreFor } from './xau-zone-learning.mjs';
import { entryVector, zoneVector } from './xau-coach.mjs';
import { coachFor } from './xau-coach-model.mjs';
import { styleRow } from './xau-style.mjs';
import { bufferVector, policyFor, structuralTarget } from './xau-policy.mjs';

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
    `${reversal ? 'Post-break reversal' : (test.accept ?? test.strong) ? '5m rejection' : 'Weak 5m rejection'} closed ${where}, ${Math.round(test.recovery * 100)}% recovery, ${Math.round(test.wick * 100)}% wick.`;
}

function selectTest(state, reactions, time) {
  if (!reactions.length) return;
  const policy = policyFor(state);
  const qualified = reactions.filter(t => (policy ? t.accept : t.strong) && t.zone.high > t.zone.low);
  const coach = coachFor(state);
  if (!qualified.length) return note(state, time, 'Watching only. Weak 5m rejection or no measurable zone. A fresh rejection is required.');
  const candidates = qualified.filter(t => t.target).map(test => {
    const features = featuresFor(test, state.market);
    const chart = zoneVector(test.zone, test.bar, state.fives);
    const rank = policy?.style ? policy.style(styleRow(test,chart)) : policy ? 100 * (0.4*test.quality + 0.35*test.rejection + 0.15*test.zone.edgeScore +
      0.1*scoreFor(state.frozen ?? state.model,features)/100) : scoreFor(state.frozen ?? state.model, features);
    const zoneScore = coach?.zone.score(chart);
    return { test, features, chart, rank, zoneScore };
  }).sort((a, b) => b.rank - a.rank || b.test.zone.time - a.test.zone.time);
  if (!candidates.length) return note(state, time, 'Skipped the 5m rejection. No prior opposing zone was available.');
  const alternate = coach && candidates.reduce((a,b) => b.zoneScore > a.zoneScore ? b : a);
  const { test, features, chart, zoneScore } = coach?.mode === 'candidate' ? alternate : candidates[0];
  const review = coach && {
    id: coach.id, mode: coach.mode, version: coach.version, zoneScore,
    alternate: alternate.test.zone.id, similar: coach.similar(chart)
  };
  state.pending = {
    side: test.zone.side, zone: test.zone, anchorTime: test.bar.time, minute: 0, previous: null,
    extreme: test.extreme, target: test.target, features, reason: describe(test),
    reaction: test.bar, outside: test.outside, chart, review,
    ...(policy && {quality:test.quality,rejection:test.rejection})
  };
  note(state, time, `${state.pending.reason} Waiting for fresh 1m candles.`);
}

// Recheck at each new M5 close and again at the quote. A smaller obstacle
// can reduce the objective. A disappearing one cannot justify a longer TP.
export function tightenTarget(zones, plan, close, time, state) {
  const policy=policyFor(state);
  const other = policy ? structuralTarget(zones,plan.side,close,time,state.sessions,policy) :
    targetFor(zones, plan.side, close, time);
  if (other && signFor(plan.side) * (other.price - plan.target.price) < 0) plan.target = other;
}

function timeEntry(state, bar, five) {
  const p = state.pending;
  const long = p.side === 'long';
  const time = bar.time + 60;
  const fail = message => {
    state.pending = null;
    note(state, time, message);
  };
  if (five) tightenTarget(state.zones, p, p.previous?.close ?? p.reaction.close, time,state);
  if (long ? bar.high >= p.target.price : bar.low <= p.target.price) {
    return fail('Cancelled. Price reached the opposing zone before entry.');
  }
  if (five && (long ? five.close < p.zone.low : five.close > p.zone.high)) {
    return fail('Cancelled. A later 5m candle closed through the far edge.');
  }
  if (p.retry) {
    if (long ? bar.low<=p.retry.stop : bar.high>=p.retry.stop)
      return fail('Cancelled. The original stop was crossed before a new confirmation.');
    p.extreme = long ? Math.min(p.extreme, bar.low) : Math.max(p.extreme, bar.high);
    if (p.retry.waiting) {
      // A return minute that straddles the old signal cannot prove a new visit.
      if (bar.time < p.retry.after) return;
      const touch=bar.low<=p.zone.high && bar.high>=p.zone.low;
      if (!p.retry.away || !touch) {
        if (long ? bar.low>p.zone.high : bar.high<p.zone.low) p.retry.away=true;
        return;
      }
      p.retry.waiting=false;
      p.retry.reference=bar.time;
      note(state,time,'Pullback reached the original band. Waiting for a new 1m break.');
    }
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
    reason: `${p.reason} Minute ${p.minute} closed at ${price(bar.close)} ${long ? 'above' : 'below'} ${price(prior)}.`
  };
  state.pending = null;
  note(state, time, `Confirmed ${p.side} on minute ${p.minute}. Checking the next quote.`);
}

// Input is a finalized M1 candle with a UTC opening time in seconds. Warm-up
// reconstructs context only. Historical bars cannot open a delayed position.
export function processMinute(state, input, { live = false, onReactions } = {}) {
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
  if (reactions.length) {
    state.visits = [...reactions.map(t=>({zone:t.zone,time:end,accepted:t.accept??t.strong,
      quality:t.quality,rejection:t.rejection,target:t.target,sweep:t.swept})),...(state.visits??[])].slice(0,24);
  }
  if (reactions.length) onReactions?.(reactions, state.fives);
  if (live && !gap && canEnter(end) && !state.position && !state.halted) {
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
  const policy=policyFor(state);
  if (state.halted) return skip('New entries suspended.');
  if (p.features.weak && !policy) return skip('Weak 5m rejection.');
  if (s === 1 ? q.bid < p.zone.low : q.bid > p.zone.high) return skip('Bid lost the reclaimed far edge before entry.');
  if (p.outside && (s === 1 ? q.bid - p.zone.low : p.zone.high - q.bid) < q.ask - q.bid) {
    return skip('Post-break recovery is smaller than the current spread.');
  }
  tightenTarget(state.zones, p, p.previous.close, p.confirmed,state);
  const entry = s === 1 ? q.ask : q.bid;
  const clearance=policy ? Math.max(0.01,q.ask-q.bid,policy.stop(bufferVector(p.zone,p.reaction,p.extreme,q.ask-q.bid))) : rules.buffer;
  const outer = s===1 ? Math.min(p.zone.low,p.extreme) : Math.max(p.zone.high,p.extreme);
  const sl = s*Math.min(Math.floor((s*outer-clearance)*100+1e-7)/100,p.retry ? s*p.retry.stop : Infinity);
  const tp = p.target.price;
  const stop = (entry - sl) * s;
  const distance = (tp - entry) * s;
  if (stop <= q.ask - q.bid || distance <= 0) return skip('Quote outside the plan.');
  const risk = stop * rules.lot * rules.contract;
  const rr = distance / stop;
  if (risk > rules.maxRisk + 1e-9) {
    if (policy && rr+1e-10>=rules.minR) {
      const {confirmed, prior, ...plan}=p;
      state.pending={...plan,previous:null,minute:0,retry:{waiting:true,stop:sl,after:q.time,
        away:s===1?q.bid>p.zone.high:q.bid<p.zone.low,attempt:(p.retry?.attempt??0)+1}};
      return note(state,q.time,`$${price(risk)} exceeds $50. Waiting for a pullback and fresh 1m confirmation.`);
    }
    return skip(`${price(risk)} planned risk exceeds $50 at 0.06 lots.`);
  }
  if (rr + 1e-10 < rules.minR) return skip(`Nearest opposing zone offers ${rr.toFixed(3)}R, below 2R.`);
  const features = { ...p.features, spread: Math.min(1, (q.ask - q.bid) / stop) };
  const score = money(scoreFor(state.frozen ?? state.model, features));
  const entryInputs = p.chart && entryVector(p, q, stop, rr);
  const coach = coachFor(state);
  let assessment;
  const confidence=policy && policy.entry(policy.refined && !policy.collect ? entryInputs.with(9,rr) : entryInputs);
  if(policy && (confidence<policy.threshold.entry || (policy.worthwhile && !policy.worthwhile(confidence,rr))))
    return skip('Entry quality below the frozen candidate cutoff.');
  if (coach && p.review && entryInputs) {
    const entryScore = coach.entry.score(entryInputs);
    const below = entryScore < coach.entry.cutoff;
    assessment = { ...p.review, entryScore, below, cutoff: coach.entry.cutoff };
    if (coach.mode === 'candidate' && below) return skip('Entry score below the validation cutoff.');
  }
  state.position = {
    id: p.zone.id + '-' + p.confirmed, side: p.side, zone: p.zone, anchorTime: p.anchorTime,
    minute: p.minute, prior: p.prior, confirmed: p.confirmed, signal: p.previous, reaction: p.reaction,
    targetTime: p.target.time, entryTime: q.time, entry, sl, tp, risk, lot: rules.lot, rr,
    entryInputs, assessment,
    score:policy?money(confidence*100):score, features, reason: p.reason + ' Target from ' + fmtTime(p.target.time) + '.', spread: q.ask - q.bid, sample: (state.frozen??state.model).samples,
    policyId:state.policyId??'baseline', quality:p.quality,rejection:p.rejection,clearance,extreme:p.extreme,
    skippedLevels:p.target.minor, retry:p.retry, quote:{bid:q.bid,ask:q.ask},
    weights: { ...(state.frozen??state.model).weights }, modelVersion: state.model.version, bestR: 0, worstR: -(q.ask - q.bid) / stop
  };
  state.dayCount++;
  note(state, q.time, `Paper ${p.side} opened at ${price(entry)}. Score ${Math.round(state.position.score)}/100.`);
}

function finish(state, fields) {
  const trade = { ...state.position, ...fields };
  const a = trade.assessment;
  if (a?.mode === 'shadow' && Number.isFinite(trade.r)) {
    const stats = state.shadow ??= {};
    const key = a.id + '/' + a.version;
    const group = stats[key] ??= { flagged: 0, flaggedWins: 0, other: 0, otherWins: 0 };
    const bucket = a.below ? 'flagged' : 'other';
    group[bucket]++;
    if (trade.result === 'win') group[bucket+'Wins']++;
  }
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
    const watch=state.pending;
    if (watch?.retry) {
      const long=watch.side==='long', exit=long?q.bid:q.ask;
      if (!canEnter(q.time) || (long ? exit<=watch.retry.stop || exit>=watch.target.price :
          exit>=watch.retry.stop || exit<=watch.target.price)) {
        state.pending=null;
        note(state,q.time,'Pullback cancelled at the time or price boundary.');
      }
    }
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
  const coach = coachFor(state);
  const scoring = coach && { id: coach.id, mode: coach.mode, version: coach.version,
    outcomes: state.shadow?.[coach.id+'/'+coach.version] };
  return { model, dayCount, observations, liveMinutes, position, pending:pending??state.order, awaitingQuote: Boolean(state.order),
    visits:state.visits??[],policyId:state.policyId??'baseline',halted:state.halted,
    market, lastDecision, decisions, recent, zones, scoring };
}
