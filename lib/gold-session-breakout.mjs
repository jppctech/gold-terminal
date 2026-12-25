import { firstAtOrAfter } from './chart-viewport.mjs';
import { ema } from './indicators.mjs';
import { valueArea } from './order-flow.mjs';

export const GOLD_SESSION = {
  length: 3 * 3600, // 09:00–12:00 Asia/Tokyo, starting at 00:00 UTC.
  volumeMultiple: 1.25,
  volumeLookback: 20,
  retestSeconds: 30 * 60,
  rewardMultiple: 3,
  minimumMove: 10
};

const DAY = 86400;
const MINUTE = 60;
const FIVE_MINUTES = 5 * MINUTE;
const TREND_FRAMES = [['15m', 900], ['1h', 3600], ['4h', 14400]];

export function isGoldUsd(symbol) {
  return /^XAUUSD(?:[._-][a-z\d._-]+|m)?$/i.test(symbol || '');
}

function tickCount(bar) {
  return Number.isFinite(bar.tick_volume) && bar.tick_volume > 0 ? bar.tick_volume : 0;
}

function priorValueArea(minutes, prior, nextOpen, tickSize) {
  const start = firstAtOrAfter(minutes, prior.time);
  const end = firstAtOrAfter(minutes, Math.min(nextOpen, prior.time + 25 * 3600));
  if (start === end || !tickCount(prior)) return null;
  let low = Infinity, high = -Infinity, ticks = 0;
  for (let i = start; i < end; i++) {
    const bar = minutes[i];
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
    ticks += tickCount(bar);
  }
  const coverage = ticks / tickCount(prior);
  // Validate the previous day's profile with the broker's completed D1 candle.
  // Holidays can be short, while a local history gap must never become a level.
  if (coverage < 0.98 || coverage > 1.02 ||
      Math.abs(low - prior.low) > tickSize + 1e-7 || Math.abs(high - prior.high) > tickSize + 1e-7) return null;
  const width = Math.ceil(Math.max(0.5, (high - low) / 160) / tickSize - 1e-8) * tickSize;
  const rowOf = (price) => Math.floor(price / width + 1e-8);
  const bottom = rowOf(low);
  const count = rowOf(high) - bottom + 1;
  const weights = new Float64Array(count + 1);
  for (let i = start; i < end; i++) {
    const bar = minutes[i];
    const from = rowOf(bar.low) - bottom;
    const to = rowOf(bar.high) - bottom;
    const weight = tickCount(bar) / (to - from + 1);
    weights[from] += weight;
    weights[to + 1] -= weight;
  }
  let activity = 0;
  const rows = Array.from({ length: count }, (_, i) => ({
    low: (bottom + i) * width, high: (bottom + i + 1) * width,
    activity: Math.max(0, activity += weights[i])
  }));
  const area = valueArea(rows, 'activity', 0.7);
  return area && { day: prior.time, low: area.low, high: area.high, poc: area.poc, coverage };
}

function fiveMinuteBreakCandidates(minutes) {
  const candidates = new Map();
  const volumes = [];
  let group = null, total = 0;
  for (const minute of minutes) {
    const time = minute.time - minute.time % FIVE_MINUTES;
    if (group?.time !== time) group = { time, open: minute.open, count: 0, volume: 0 };
    group.count++;
    group.volume += tickCount(minute);
    if (minute.time + MINUTE !== time + FIVE_MINUTES || group.count !== 5 || !group.volume) continue;
    const close = minute.close;
    // The relative-volume baseline uses only previously completed M5 candles.
    if (volumes.length === GOLD_SESSION.volumeLookback && total > 0) {
      const volumeRatio = group.volume * volumes.length / total;
      if (volumeRatio >= GOLD_SESSION.volumeMultiple) {
        candidates.set(time + FIVE_MINUTES, { time, open: group.open, close, volumeRatio });
      }
      total -= volumes.shift();
    }
    volumes.push(group.volume);
    total += group.volume;
  }
  return candidates;
}

export function prepareGoldSessionTrend(frames) {
  const series = TREND_FRAMES.map(([frame, seconds]) => {
    const bars = frames[frame] || [];
    const values = bars.map(b => b.close);
    return { frame, seconds, bars, fast: ema(values, 14), slow: ema(values, 50) };
  });
  return (time) => Object.fromEntries(series.map(({ frame, seconds, bars, fast, slow }) => {
    // A newer native bar must have arrived before the previous bar is used.
    const latestOpen = firstAtOrAfter(bars, time + 1) - 1;
    const i = Math.min(latestOpen - 1, firstAtOrAfter(bars, time - seconds + 1) - 1);
    const fresh = latestOpen >= 0 && bars[latestOpen].time + seconds > time;
    const direction = fresh && i >= 0 && Number.isFinite(fast[i]) && Number.isFinite(slow[i])
      ? Math.sign(fast[i] - slow[i]) : null;
    return [frame, direction];
  }));
}

function aligned(trends, side) {
  return TREND_FRAMES.every(([frame]) => trends[frame] === side);
}

function breakoutSide(candidate, area, start) {
  if (!candidate || candidate.time < start || candidate.open < area.low || candidate.open > area.high) return 0;
  if (candidate.close > area.high) return 1;
  if (candidate.close < area.low) return -1;
  return 0;
}

function retestSignal(pending, minute, tickSize) {
  const { side, edge, breakoutAt, volumeRatio } = pending;
  const extreme = side > 0 ? minute.low : minute.high;
  const entry = minute.close;
  const crossed = side * (extreme - edge) <= 0;
  if (!crossed || side * (entry - edge) <= 0 || side * (entry - minute.open) <= 0) return null;
  const roundAway = (price, sign) => (sign > 0
    ? Math.ceil(price / tickSize - 1e-7) : Math.floor(price / tickSize + 1e-7)) * tickSize;
  const stop = roundAway(extreme - side * tickSize, -side);
  const risk = side * (entry - stop);
  const target = roundAway(entry + side * Math.max(GOLD_SESSION.rewardMultiple * risk, GOLD_SESSION.minimumMove), side);
  if (risk <= 0 || stop <= 0 || target <= 0) return null;
  return {
    time: minute.time, confirmedAt: minute.time + MINUTE, side, breakoutAt, volumeRatio,
    zoneLow: Math.min(edge, extreme), zoneHigh: Math.max(edge, extreme),
    entry, stop, target, rewardRisk: Math.abs(target - entry) / risk
  };
}

// Every timestamp is UTC seconds and represents a native MT5 bar open.
export function analyzeGoldSession({ minutes, days, frames }, { asOf, tickSize = 0.01, trendAt }) {
  const through = Math.min(asOf, minutes.at(-1)?.time || 0);
  const complete = minutes.slice(0, firstAtOrAfter(minutes, through - MINUTE + 1));
  const candidates = fiveMinuteBreakCandidates(complete);
  const trend = trendAt ?? prepareGoldSessionTrend(frames);
  const sessions = [];
  let session = null, pending = null, previousTime = null;

  for (const minute of complete) {
    const start = minute.time - minute.time % DAY;
    const at = minute.time + MINUTE;
    if (at <= start || at > start + GOLD_SESSION.length) continue;
    if (session?.start !== start) {
      const dayIndex = firstAtOrAfter(days, start + 1) - 1;
      const prior = days[dayIndex - 1];
      const area = prior && days[dayIndex].time >= start - DAY
        ? priorValueArea(complete, prior, days[dayIndex].time, tickSize) : null;
      session = { start, end: start + GOLD_SESSION.length, area, signal: null, pending: null };
      sessions.push(session);
      pending = null;
    }
    if (previousTime !== minute.time - MINUTE) pending = null;
    previousTime = minute.time;
    if (!session.area || session.signal) continue;

    if (pending && (at > pending.expires || pending.side * (minute.close - pending.edge) < 0)) pending = null;
    if (pending && at < session.end && aligned(trend(at), pending.side)) session.signal = retestSignal(pending, minute, tickSize);
    if (session.signal) {
      pending = null;
    } else if (!pending) {
      const candidate = candidates.get(at);
      const side = breakoutSide(candidate, session.area, start);
      if (side && at < session.end && aligned(trend(at), side)) {
        pending = {
          side, edge: side > 0 ? session.area.high : session.area.low,
          breakoutAt: at, expires: Math.min(at + GOLD_SESSION.retestSeconds, session.end),
          volumeRatio: candidate.volumeRatio
        };
      }
    }
    session.pending = pending;
  }

  const current = sessions.at(-1);
  const currentTime = asOf - asOf % DAY;
  const inWindow = asOf < currentTime + GOLD_SESSION.length;
  const fresh = through > 0 && asOf - through < 3 * MINUTE;
  let status = 'outside';
  if (inWindow && (!fresh || current?.start !== currentTime || !current.area)) status = 'history';
  else if (inWindow && current?.signal) status = 'confirmed';
  else if (inWindow && current?.pending && asOf <= current.pending.expires) status = 'retest';
  else if (inWindow) status = 'breakout';
  return { through: complete.at(-1)?.time + MINUTE || null, sessions, trend: trend(through), status };
}
