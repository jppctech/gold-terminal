import { firstAtOrAfter } from './chart-viewport.mjs';

const MINUTE = 60;
const M5 = 300;
const H1 = 3600;
const H4 = 14400;
const PIVOT_BARS = 2;
const ZONE_LIFE = 96 * H1;
const SETUP_LIFE = 4 * H1;

function structure(bars, interval) {
  let high = null, low = null, previousHigh = null, previousLow = null;
  return bars.map((bar, index) => {
    const candidate = bars[index - PIVOT_BARS];
    let newHigh = false, newLow = false;
    if (index >= 2 * PIVOT_BARS) {
      newHigh = true;
      newLow = true;
      for (let i = index - 2 * PIVOT_BARS; i <= index; i++) {
        if (bars[i] === candidate) continue;
        newHigh &&= candidate.high > bars[i].high;
        newLow &&= candidate.low < bars[i].low;
      }
      if (newHigh) { previousHigh = high; high = { time: candidate.time, price: candidate.high }; }
      if (newLow) { previousLow = low; low = { time: candidate.time, price: candidate.low }; }
    }
    const bias = previousHigh && previousLow && Math.sign(high.price - previousHigh.price) === Math.sign(low.price - previousLow.price)
      ? Math.sign(high.price - previousHigh.price) : 0;
    return { time: bar.time + interval, bar, high, low, newHigh, newLow, bias };
  });
}

function latestAt(events, time) {
  return events[firstAtOrAfter(events, time + 1) - 1];
}

function rangeFrom({ high, low, time }) {
  if (!high || !low || low.price >= high.price) return null;
  return {
    key: high.time + '/' + low.time, knownAt: time,
    high: high.price, low: low.price, midpoint: (high.price + low.price) / 2
  };
}

function fairValueGap(hours, index) {
  const left = hours[index - 2]?.bar, middle = hours[index - 1]?.bar, right = hours[index].bar;
  if (!left || right.time - middle.time !== H1 || middle.time - left.time !== H1) return null;
  if (right.low > left.high && middle.close > middle.open) return { side: 1, low: left.high, high: right.low, time: right.time + H1 };
  if (right.high < left.low && middle.close < middle.open) return { side: -1, low: right.high, high: left.low, time: right.time + H1 };
  return null;
}

function keyZone(hours, index, gap, kind) {
  // An H1 displacement zone combines the last opposite candle with the gap
  // created or flipped by its departure. Search the prior five closed hours.
  for (let i = index - 1; i >= Math.max(0, index - 5); i--) {
    const block = hours[i].bar;
    if (gap.side * (block.close - block.open) >= 0) continue;
    return {
      kind, side: gap.side, time: block.time, knownAt: hours[index].time,
      blockLow: block.low, blockHigh: block.high,
      low: Math.min(block.low, gap.low), high: Math.max(block.high, gap.high),
      gapLow: gap.low, gapHigh: gap.high
    };
  }
  return null;
}

function scanSweeps(hours, biasAt) {
  let range = null, acceptedOutside = null, consumed = null, zones = [], gaps = [];
  const sweeps = [];
  for (const [index, candle] of hours.entries()) {
    const { time, bar } = candle;
    const side = biasAt(bar.time);
    zones = zones.filter(zone => time - zone.knownAt <= ZONE_LIFE);
    // At the sweep only a range and zone known before this H1 candle can qualify.
    if (range && (bar.close < range.low || bar.close > range.high)) {
      acceptedOutside = range.key;
      range = null;
    }
    if (range && consumed !== range.key && side && side === biasAt(time)) {
      const swept = side > 0 ? bar.low < range.low && bar.high < range.high : bar.high > range.high && bar.low > range.low;
      const extreme = side > 0 ? bar.low : bar.high;
      const edge = side > 0 ? range.low : range.high;
      if (swept && bar.close > range.low && bar.close < range.high) {
        const zone = zones.findLast(candidate =>
          candidate.side === side &&
          (side > 0 ? candidate.blockHigh <= range.midpoint : candidate.blockLow >= range.midpoint) &&
          candidate.low <= Math.max(edge, extreme) && candidate.high >= Math.min(edge, extreme));
        if (zone) {
          consumed = range.key;
          sweeps.push({ time, open: bar.time, side, extreme, edge, range, zone });
        }
      }
    }

    zones = zones.filter(zone => zone.side > 0 ? bar.close >= zone.low : bar.close <= zone.high);
    gaps = gaps.filter(gap => {
      if (time - gap.time > ZONE_LIFE) return false;
      const crossed = gap.side > 0 ? bar.close < gap.low : bar.close > gap.high;
      if (!crossed) return true;
      const inverse = { ...gap, side: -gap.side };
      if (inverse.side * (bar.close - bar.open) > 0) {
        const zone = keyZone(hours, index, inverse, 'IFVG');
        if (zone) zones.push(zone);
      }
      return false;
    });
    const gap = fairValueGap(hours, index);
    if (gap) {
      gaps.push(gap);
      const zone = keyZone(hours, index, gap, 'FVG');
      if (zone) zones.push(zone);
    }
    if (candle.newHigh || candle.newLow) {
      const next = rangeFrom(candle);
      if (next && next.key !== acceptedOutside && bar.close >= next.low && bar.close <= next.high) range = next;
    }
  }
  return { sweeps, range, zones };
}

function riskPlan(model, sweep, minute, target, tickSize, reload) {
  const { side } = sweep;
  const entry = minute.close;
  const units = sweep.extreme / tickSize;
  const stop = (side > 0 ? Math.floor(units + 1e-7) - 1 : Math.ceil(units - 1e-7) + 1) * tickSize;
  const limit = (side > 0 ? Math.floor(target / tickSize + 1e-7) : Math.ceil(target / tickSize - 1e-7)) * tickSize;
  const risk = side * (entry - stop), reward = side * (limit - entry);
  if (risk <= 0 || reward <= 0 || stop <= 0) return null;
  return {
    model, side, time: minute.time, confirmedAt: minute.time + MINUTE, sweepAt: sweep.time,
    range: sweep.range, zone: sweep.zone, entry, stop, target: limit, rewardRisk: reward / risk, reload
  };
}

function updateImpulse(five, prior, sweep, shift, reload, tickSize) {
  const { side, extreme } = sweep;
  if (!shift) {
    const pivot = side > 0 ? prior?.high : prior?.low;
    if (pivot && five.time - prior.time === M5 && pivot.time >= sweep.open - H1 &&
        side * (prior.bar.close - pivot.price) <= 0 &&
        side * (five.bar.close - pivot.price) > 0 && side * (five.bar.close - five.bar.open) > 0) {
      return { shift: { time: five.time, price: pivot.price }, reload };
    }
  } else if (!reload) {
    const pivot = side > 0 && five.newHigh ? five.high : side < 0 && five.newLow ? five.low : null;
    if (pivot?.time >= shift.time - M5 && side * (pivot.price - extreme) > tickSize) {
      const leg = pivot.price - extreme;
      const a = pivot.price - leg * 0.618, b = pivot.price - leg * 0.8;
      return { shift, reload: { time: five.time, low: Math.min(a, b), high: Math.max(a, b) } };
    }
  }
  return { shift, reload };
}

function followSweep(sweep, tape, until, tickSize) {
  const { minutes, fives, hours, biasAt } = tape;
  const { time, side, extreme, range } = sweep;
  const target = side > 0 ? range.high : range.low;
  const expires = time + SETUP_LIFE;
  const signals = [];
  let shift = null, reload = null, passedMidpoint = false;
  let m1Done = false, m2Done = false, invalid = false;
  let h1 = firstAtOrAfter(hours, time + 1);
  // The H1 reclaim must be closed before any entry. An M5 shift after the
  // recorded wick may already be known when the H1 reclaim closes.
  const firstMinute = firstAtOrAfter(minutes, sweep.open);
  const entryMinute = firstAtOrAfter(minutes, time);
  const wick = minutes.slice(firstMinute, entryMinute).findLast(bar =>
    Math.abs((side > 0 ? bar.low : bar.high) - extreme) < tickSize / 2);
  let m5 = firstAtOrAfter(fives, (wick?.time ?? time) + 1);
  if (wick) {
    for (let i = firstAtOrAfter(minutes, wick.time + 1); i < entryMinute; i++) {
      if (side * ((side > 0 ? minutes[i].high : minutes[i].low) - range.midpoint) >= 0) passedMidpoint = true;
    }
    while (fives[m5]?.time <= time) {
      ({ shift, reload } = updateImpulse(fives[m5], fives[m5 - 1], sweep, shift, reload, tickSize));
      m5++;
    }
  }
  let lastMinute = time - MINUTE;
  for (let i = entryMinute; i < minutes.length; i++) {
    const minute = minutes[i];
    const closeAt = minute.time + MINUTE;
    if (closeAt > Math.min(expires, until)) break;
    if (minute.time !== lastMinute + MINUTE || side !== biasAt(closeAt)) { invalid = true; break; }
    lastMinute = minute.time;
    while (hours[h1]?.time <= closeAt) {
      const close = hours[h1++].bar.close;
      if (close < range.low || close > range.high) invalid = true;
    }
    const adverse = side > 0 ? minute.low : minute.high;
    const favorable = side > 0 ? minute.high : minute.low;
    if (invalid || side * (adverse - extreme) <= -tickSize + 1e-7 || side * (favorable - target) >= 0) {
      invalid = true;
      break;
    }
    if (side * (favorable - range.midpoint) >= 0) passedMidpoint = true;

    while (fives[m5]?.time <= closeAt) {
      ({ shift, reload } = updateImpulse(fives[m5], fives[m5 - 1], sweep, shift, reload, tickSize));
      m5++;
    }
    if (!shift || minute.time < shift.time || side * (minute.close - minute.open) <= 0) continue;
    if (minute.close <= range.low || minute.close >= range.high) continue;
    const previous = minutes[i - 1];
    if (!m1Done && !passedMidpoint && previous?.time === minute.time - MINUTE) {
      const trigger = side > 0 ? previous.high : previous.low;
      if (side * (minute.close - trigger) > 0 && side * (minute.close - shift.price) > 0) {
        const signal = riskPlan(1, sweep, minute, range.midpoint, tickSize);
        if (signal) { signals.push(signal); m1Done = true; }
      }
    }
    if (!m2Done && reload && minute.time >= reload.time && minute.close >= reload.low && minute.close <= reload.high) {
      const signal = riskPlan(2, sweep, minute, target, tickSize, reload);
      if (signal) { signals.push(signal); m2Done = true; }
    }
    if (m1Done && m2Done) break;
  }
  const waiting = invalid || until >= expires || (m2Done && (m1Done || passedMidpoint)) ? null
    : { ...sweep, expires, shift, reload, m1Done, m2Done, passedMidpoint };
  return { signals, waiting };
}

function closedStructure(bars, seconds, through) {
  return structure(bars.slice(0, firstAtOrAfter(bars, through - seconds + 1)), seconds);
}

export function prepareGoldLiquiditySweep(frames, through) {
  const fours = closedStructure(frames['4h'], H4, through);
  const hours = closedStructure(frames['1h'], H1, through);
  const biasAt = time => {
    const context = latestAt(fours, time);
    return context && time - context.time < 2 * H4 ? context.bias : 0;
  };
  return { hours, biasAt, ...scanSweeps(hours, biasAt) };
}

export function analyzeGoldLiquiditySweep({ minutes, frames }, { asOf, tickSize = 0.01, context, from = 0 }) {
  // A subsequent observed minute makes the previous minute eligible. A replay
  // request uses the same limit and never borrows a later native candle's OHLC.
  const cutoff = Math.min(asOf, minutes.at(-1)?.time || 0);
  const complete = minutes.slice(0, firstAtOrAfter(minutes, cutoff - MINUTE + 1));
  const through = complete.length ? complete.at(-1).time + MINUTE : null;
  if (!through || !frames['5m']?.length ||
      (!context && (!frames['4h']?.length || !frames['1h']?.length))) {
    return { through, bias: 0, status: 'history', range: null, pending: null, sweeps: [], signals: [] };
  }
  const fives = closedStructure(frames['5m'], M5, through);
  const { hours, biasAt, sweeps, range, zones } = context ?? prepareGoldLiquiditySweep(frames, through);
  const signals = [];
  let pending = null;
  const tape = { minutes: complete, fives, hours, biasAt };
  const start = firstAtOrAfter(sweeps, Math.max(complete[0].time, from - SETUP_LIFE));
  for (let i = start; i < sweeps.length && sweeps[i].time <= through; i++) {
    const outcome = followSweep(sweeps[i], tape, through, tickSize);
    signals.push(...outcome.signals);
    if (outcome.waiting) pending = outcome.waiting;
  }
  signals.sort((a, b) => a.confirmedAt - b.confirmedAt);
  const bias = biasAt(through);
  const newest = signals.at(-1);
  const status = asOf - through > 3 * MINUTE ? 'stale'
    : newest && through - newest.confirmedAt <= M5 ? 'confirmed'
    : pending?.reload && !pending.m2Done ? 'pullback'
    : pending?.shift && (pending.m1Done || pending.passedMidpoint) ? 'impulse'
    : pending?.shift ? 'entry' : pending ? 'shift'
    : !bias ? 'trend' : 'sweep';
  return {
    through, bias, status, range, pending,
    zone: pending?.zone || zones.findLast(zone => zone.side === bias) || null,
    sweeps: sweeps.filter(sweep => sweep.time >= complete[0].time), signals
  };
}
