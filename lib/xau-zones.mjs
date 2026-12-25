import { markets, sessionWindow } from './trading-sessions.mjs';
import { sourceShape } from './xau-coach.mjs';
import { policyFor, reactionVector, selectEdge, structuralTarget } from './xau-policy.mjs';

const sessionCache = new Map();
function sessionsAt(time) {
  const date = Math.floor(time / 86400) * 86400;
  if (!sessionCache.has(date)) {
    if (sessionCache.size >= 14) sessionCache.clear();
    const windows = markets.filter(m => ['tokyo', 'london', 'ny'].includes(m.id)).map(m => ({
      ...sessionWindow(date, m.zone, m), name: m.name
    }));
    sessionCache.set(date, windows);
  }
  return sessionCache.get(date).filter(s => time >= s.start && time < s.end);
}

function noteSessions(state, bar) {
  state.sessions = state.sessions.filter(s => bar.time - s.end < 86400);
  for (const active of sessionsAt(bar.time)) {
    const session = state.sessions.find(s => s.start === active.start && s.name === active.name);
    if (!session) state.sessions.push({ ...active, high: bar.high, low: bar.low, from: bar.time });
    else {
      session.high = Math.max(session.high, bar.high);
      session.low = Math.min(session.low, bar.low);
    }
  }
}

export function aggregateFive(rows) {
  if (rows.length !== 5 || rows[0].time % 300 || rows.some((r, i) => r.time !== rows[0].time + i * 60)) return null;
  return {
    time: rows[0].time, open: rows[0].open, close: rows[4].close,
    high: Math.max(...rows.map(r => r.high)), low: Math.min(...rows.map(r => r.low)),
    tick_volume: rows.every(r => r.tick_volume > 0) ? rows.reduce((n, r) => n + r.tick_volume, 0) : null
  };
}

// Use a single price axis pointing toward the trade's target. In that space
// both demand and supply are tested from above and break through their floor.
export const signFor = side => side === 'long' ? 1 : -1;
const far = (z) => z.side === 'long' ? z.low : -z.high;
const near = (z) => z.side === 'long' ? z.high : -z.low;
const extreme = (b, s) => s === 1 ? b.low : -b.high;
const bodyEdge = (b, s) => Math.min(b.open * s, b.close * s);
const round = x => Math.round(x * 1e6) / 1e6;

// Keep broader, confirmed body shelves for visual comparison only. They
// must never shift the original trigger, stop, target or training inputs.
function noteShelf(zone, body, formed, kind) {
  const s = signFor(zone.side);
  const edge = bodyEdge(body, s);
  if (zone.context || edge - near(zone) < zone.range * 0.1 || edge - far(zone) > zone.range) return;
  zone.context = {
    low: s === 1 ? zone.low : -edge, high: s === 1 ? edge : zone.high,
    bodyTime: body.time, formed, kind
  };
}

// Confirm only after the second right-hand bar. Size the box from the first
// defended edge. Two or three adjacent flat bodies may share an outer wick.
export function inferZone(bars, side, range, explore=false) {
  if (bars.length < 5) return null;
  const five = bars.slice(-5);
  if (five.some((b, i) => b.time !== five[0].time + i * 300)) return null;
  const s = signFor(side);
  const pivot = five[2];
  const outer = extreme(pivot, s);
  if (five.slice(3).some(b => extreme(b, s) < outer)) return null;
  const swing = five.slice(0, 2).every(b => extreme(b, s) > outer);
  // A small pause in a rally or selloff need not itself set a pivot. Keep
  // the last defended wick before two directional closes through the base.
  const impulse = !swing && pivot.high - pivot.low <= range * 0.85 &&
    Math.abs(pivot.open - pivot.close) <= (pivot.high - pivot.low) * 0.4 &&
    five.slice(3).every(b => s * (b.close - b.open) > 0) &&
    five[3].close * s > -extreme(pivot, -s) &&
    (five[4].close - five[3].open) * s >= range * 1.25;
  if (!swing && !impulse && !(explore && five[4].close*s>bodyEdge(pivot,s))) return null;
  const edge = bodyEdge(pivot, s);
  const cluster = five.slice(1, 4).filter(b =>
    extreme(b, s) <= edge + range * 0.15 && Math.abs(bodyEdge(b, s) - edge) <= range * 0.2
  );
  const sorted = cluster.sort((a, b) => bodyEdge(a, s) - bodyEdge(b, s));
  const defended = impulse ? five[3] : sorted[Math.floor((sorted.length - 1) / 2)];
  const inner = impulse ? Math.max(edge, Math.min(five[3].open * s, -extreme(pivot, -s))) : bodyEdge(defended, s);
  const zone = {
    id: side + '-' + pivot.time, side, time: pivot.time, bodyTime: defended.time,
    low: s === 1 ? outer : -inner, high: s === 1 ? inner : -outer,
    sourceShape: sourceShape(side, pivot, bars.slice(-20,-3)),
    formed: five[4].time + 300, origin: impulse ? 'base' : swing ? 'swing' : 'pause', cluster: impulse ? 1 : sorted.length, range, tests: 0,
    armed: false, visiting: false, departure: 0, breakCount: 0, testExtreme: null
  };
  const shelf = bodyEdge(five[1], s);
  if (swing && Math.abs(bodyEdge(five[0], s) - shelf) <= 0.1 * range &&
      s * (five[0].close - five[0].open) < 0 && s * (five[1].close - five[1].open) > 0 &&
      pivot.close * s < shelf && five.slice(3).every(b => b.close * s > shelf)) {
    noteShelf(zone, five[1], zone.formed, 'recovered base');
  }
  return zone;
}

function depart(z, bar) {
  const move = signFor(z.side) * bar.close - near(z);
  const excursion = -extreme(bar, -signFor(z.side)) - near(z);
  const separated = z.tests && extreme(bar, signFor(z.side)) > near(z) && excursion >= z.range;
  if (move >= Math.max(1.25 * z.range, z.high - z.low) || separated) {
    delete z.contact;
    z.armed = true;
    z.visiting = false;
    z.testExtreme = null;
    z.breakCount = 0;
    z.departure = Math.max(z.departure, round(move / z.range));
  }
}

export function checkRetest(z, bar, sessions, policy, history) {
  const s = signFor(z.side);
  const tip = extreme(bar, s);
  const close = bar.close * s;
  const range = bar.high - bar.low;
  const broken = close < far(z);
  const touched = tip <= near(z) && -extreme(bar, -s) >= far(z);
  // A shallow touch can be followed immediately by the actual sweep or
  // reclaim. Keep one visit and the worst tip, never a retroactive signal.
  if (policy?.refined && !z.armed && z.contact && bar.time===z.contact.time+300 &&
      (broken || touched) && (tip<z.contact.tip || close>z.contact.close)) {
    z.armed=true;
    z.visiting=true;
    z.testExtreme=z.contact.tip;
    z.departure=z.contact.departure;
  }
  const returning = z.breakCount > 0;
  // A fresh strict sweep after a separate bounce is different from several
  // adjacent wicks in one visit. Require an intervening move off the box.
  if (!z.armed && z.bounced && !z.swept && tip < far(z)) z.armed = true;
  if (!z.armed || !(touched || returning || broken)) {
    if (!z.armed && z.tests && close > near(z) && -extreme(bar, -s) - near(z) > z.range * 0.5) {
      z.bounced = true;
    }
    if (broken) z.invalid = true;
    else depart(z, bar);
    return null;
  }
  if (!z.visiting) {
    z.tests++;
    z.visiting = true;
    z.session = sessions.find(row => row.from === row.start && row.start <= z.time &&
      z.time < row.end && extreme(row, s) === far(z))?.name || null;
  }
  z.testExtreme = Math.min(z.testExtreme ?? tip, tip);
  const wick = range ? (bodyEdge(bar, s) - tip) / range : 0;
  const recovery = range ? (close - tip) / range : 0;
  const body = range ? (close - bar.open * s) / range : 0;
  const reclaimed = close >= near(z);
  const hammer = wick >= 0.55 && recovery >= 0.65 && Math.abs(body) <= 0.35;
  // A breakout by itself never arms a reversal. A subsequent hammer that
  // finishes outside needs a separate M1 recovery back through the far edge.
  if (broken && !(returning && (hammer || (policy && close>bar.open*s && wick>0)))) {
    if (++z.breakCount > 2) z.invalid = true;
    return null;
  }
  z.breakCount = 0;
  const strong = recovery >= 0.5 && (wick >= 0.27 || body >= 0.4);
  // A candle can finish in its original direction with a wick in a defended
  // box. Keep it as weaker evidence only on a deep test or a clean return.
  const depth = (near(z) - tip) / Math.max(0.000001, z.high - z.low);
  const glancing = !returning && z.high !== z.low && depth < 0.1;
  const defended = !broken && !returning && wick >= 0.12 &&
    ((reclaimed && recovery >= 0.2) || (depth >= 0.8 && tip >= far(z)));
  if (!range || (!policy && (glancing || !(strong || defended)))) {
    depart(z, bar);
    return null;
  }
  const swept = z.testExtreme < far(z);
  if (policy?.refined) z.contact={time:bar.time,tip:z.testExtreme,close,departure:z.departure};
  const active = sessionsAt(bar.time).map(m => m.name).join(' / ');
  const test = {
    zone: { ...z }, bar, wick, recovery, reclaimed, swept, reversal: returning,
    outside: broken, strong, extreme: z.testExtreme * s, session: z.session, active
  };
  if (policy) {
    const x = reactionVector(test, history);
    test.quality = policy.quality(x);
    test.rejection = policy.reject(x);
    test.accept = test.rejection >= policy.threshold.reject && test.quality >= policy.threshold.quality;
    if (!test.accept) {
      // A weak first candle may be followed by a real rejection in the
      // same visit. Preserve the sweep and require a fresh completed bar.
      if (broken) z.breakCount++;
      else depart(z, bar);
      return test;
    }
  }
  // Consume the visit even if its signal is skipped. A new attempt requires
  // another completed departure and return. Never move either original edge.
  z.armed = false;
  z.visiting = false;
  z.bounced = false;
  z.swept = swept;
  z.departure = 0;
  z.testExtreme = null;
  return test;
}

export function targetFor(zones, side, close, asOf = Infinity) {
  const s = signFor(side);
  const options = zones.filter(z => z.side !== side && !z.invalid && !z.breakCount &&
    z.armed && z.formed <= asOf && -near(z) > close * s);
  const selected = options.sort((a, b) => near(b) - near(a))[0];
  return selected ? { price: -s * near(selected), time: selected.time, zoneId: selected.id } : null;
}

export function advanceStructure(state, bar) {
  const policy = policyFor(state);
  const history = state.fives;
  if (history.length && history.at(-1).time + 300 !== bar.time) {
    history.length = 0;
    // Do not bridge an unobserved test, or carry yesterday's broken level.
    state.zones = state.zones.filter(z => !z.breakCount && !z.visiting && bar.time - z.time < 86400);
    state.sessions = state.sessions.filter(s => s.end <= state.lastFive + 300);
  }
  state.lastFive = bar.time;
  const reactions = [];
  for (const z of state.zones) {
    const test = checkRetest(z, bar, state.sessions, policy, history);
    if (test) reactions.push(test);
  }
  state.zones = state.zones.filter(z => !z.invalid && bar.time - z.time <= 36 * 3600);
  noteSessions(state, bar);
  history.push(bar);
  if (history.length > 20) history.shift();
  if (history.length >= 5) addSwings(state, history);
  // A pivot two bars earlier becomes knowable at this very close. Its near
  // edge must constrain this plan too, even though it cannot be the origin.
  for (const test of reactions) test.target = policy ?
    structuralTarget(state.zones,test.zone.side,bar.close,bar.time+300,state.sessions,policy) :
    targetFor(state.zones, test.zone.side, bar.close, bar.time + 300);
  return reactions;
}

function addSwings(state, history) {
  const ranges = history.map(b => b.high - b.low).sort((a, b) => a - b);
  const median = ranges[Math.floor(ranges.length / 2)];
  if (median <= 0) return;
  for (const side of ['long', 'short']) {
    const policy = policyFor(state);
    let z = inferZone(history, side, median, !!policy);
    if (!z) continue;
    if (z.origin === 'swing') {
      for (const previous of state.zones) {
        if (previous.side !== side || previous.origin !== 'swing' || previous.time < history[0].time ||
            z.time - previous.time < 900 || z.time - previous.time > 1800) continue;
        const distance = far(z) - far(previous);
        if (distance >= 0 && distance <= previous.range * 0.1) {
          noteShelf(previous, history.at(-3), z.formed, 'paired pivots');
          if (policy && !previous.tests && previous.context?.formed===z.formed) {
            const revised = selectEdge(previous,history,state.sessions,policy);
            if (revised && revised.edgeScore>previous.edgeScore && revised.shelf) {
              Object.assign(previous,revised,{formed:z.formed,armed:false,departure:0});
              for(const b of history.slice(-2)) depart(previous,b);
            }
          }
        }
      }
    }
    if (policy) z = selectEdge(z,history,state.sessions,policy);
    if (!z) continue;
    if (policy?.refined) {
      const s=signFor(side);
      const prior=history.slice(0,-3);
      z.prominence=prior.filter(b=>extreme(b,s)>=far(z)).length/prior.length;
      if (z.origin==='pause' && z.prominence<0.5 && z.variant!=='journal geometry') continue;
    }
    for (const b of history.slice(-2)) depart(z, b);
    state.zones.push(z);
  }
  state.zones = state.zones.slice(-64);
}
