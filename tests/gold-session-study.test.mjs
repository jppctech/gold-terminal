import test from 'node:test';
import assert from 'node:assert/strict';
import { goldClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { analyzeGoldSession, isGoldUsd } from '../lib/gold-session-breakout.mjs';
import { backtestGoldSession } from '../lib/gold-session-backtest.mjs';
import { GOLD_SESSION_INDICATOR } from '../lib/indicators.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import { createGoldSessionStudy } from '../server/gold-session-study.mjs';

const open = Date.UTC(2026, 6, 8) / 1000;
const priorStart = open - 26 * 3600;
const currentStart = open - 2 * 3600;
const asOf = open + 6 * 60;
const candle = (time, open = 2400.2, high = 2400.4, low = 2400.1, close = 2400.2, tick_volume = 20) =>
  ({ time, open, high, low, close, tick_volume });

function fixture(side = 1) {
  const minutes = Array.from({ length: 60 }, (_, i) => candle(priorStart + i * 60));
  for (let time = currentStart; time <= asOf; time += 60) minutes.push(candle(time));
  const breakout = minutes.find(b => b.time === open + 240);
  Object.assign(breakout, { high: 2401.55, close: 2401.4, tick_volume: 100 });
  Object.assign(minutes.at(-2), { open: 2400.64, high: 2401.3, low: 2400.45, close: 2401.15 });
  const days = [candle(priorStart, 2400.2, 2400.4, 2400.1, 2400.2, 1200), candle(currentStart)];
  if (side === -1) {
    for (const b of [...minutes, ...days]) {
      const mirror = value => Number((4800.5 - value).toFixed(2));
      [b.open, b.high, b.low, b.close] = [mirror(b.open), mirror(b.low), mirror(b.high), mirror(b.close)];
    }
  }
  const frames = Object.fromEntries([['15m', 900], ['1h', 3600], ['4h', 14400]].map(([frame, step]) => [
    frame,
    Array.from({ length: 71 }, (_, i) => ({
      time: open + (i - 70) * step,
      close: 2400 + (i === 70 ? -300 * side : side * i)
    }))
  ]));
  return { minutes, days, frames };
}

test('a confirmed retest produces both directions using closed candles and a tick-rounded risk plan', () => {
  for (const side of [1, -1]) {
    const data = fixture(side);
    const result = analyzeGoldSession(data, { asOf });
    const { signal, area } = result.sessions.at(-1);
    assert.equal(result.status, 'confirmed');
    assert.deepEqual(Object.values(result.trend), [side, side, side]);
    assert.equal(area.coverage, 1);
    assert.deepEqual([area.low, area.high], [2400, 2400.5]);
    assert.equal(signal.side, side);
    assert.equal(signal.breakoutAt, open + 300);
    assert.equal(signal.confirmedAt, asOf);
    assert.equal(signal.volumeRatio, 1.8);
    assert.ok(Math.abs(signal.stop - (side > 0 ? 2400.44 : 2400.06)) < 1e-8);
    assert.equal(side * (signal.target - signal.entry), 10);
    assert.ok(signal.rewardRisk >= 3);
  }
});

test('replay never sees an open retest or an open higher-timeframe candle', () => {
  const data = fixture();
  const early = analyzeGoldSession(data, { asOf: asOf - 1 });
  assert.equal(early.status, 'retest');
  assert.equal(early.sessions.at(-1).signal, null);
  assert.equal(analyzeGoldSession(data, { asOf }).status, 'confirmed');
  // Invert a completed H4 history while leaving the current H4 bar bullish.
  data.frames['4h'] = data.frames['4h'].map((bar, index) => ({ ...bar, close: index === 70 ? 4000 : 2500 - index }));
  assert.equal(analyzeGoldSession(data, { asOf }).sessions.at(-1).signal, null);
});

test('a profile gap or a five-minute wick without a body close cannot trigger', () => {
  const missing = fixture();
  missing.minutes.splice(12, 22);
  const result = analyzeGoldSession(missing, { asOf });
  assert.equal(result.status, 'history');
  assert.equal(result.sessions.at(-1).area, null);

  const wick = fixture();
  wick.minutes.find(bar => bar.time === open + 240).close = 2400.35;
  assert.equal(analyzeGoldSession(wick, { asOf }).sessions.at(-1).pending, null);
  wick.minutes.find(bar => bar.time === open + 240).close = 2401.4;
  wick.minutes.splice(wick.minutes.findIndex(bar => bar.time === open + 120), 1);
  assert.equal(analyzeGoldSession(wick, { asOf }).sessions.at(-1).signal, null);
});

test('Gold Session Breakout backtests use the study entry, next M1 fill and stop-first order', () => {
  for (const side of [1, -1]) {
    const data = fixture(side);
    const setup = analyzeGoldSession(data, { asOf }).sessions.at(-1).signal;
    const fill = data.minutes.at(-1);
    fill.open = setup.entry;
    fill.high = Math.max(setup.target, setup.stop) + 1;
    fill.low = Math.min(setup.target, setup.stop) - 1;
    fill.spread = 23;
    data.minutes.push(candle(asOf + 60));
    const options = {
      from: open, to: asOf + 60, tickSize: .01, point: .01,
      initialCapital: 10000, orderQty: 10, commissionPct: 0, slippage: .01
    };
    const { backtest } = backtestGoldSession(data, options);
    assert.equal(backtest.summary.totalTrades, 1);
    assert.equal(backtest.summary.losingTrades, 1);
    const [trade] = backtest.trades;
    assert.equal(trade.entryTime, setup.confirmedAt);
    assert.equal(trade.exitId, 'Stop loss');
    assert.ok(Math.abs(trade.entryPrice - (setup.entry + (side > 0 ? .23 : 0) + side * .01)) < 1e-8);
    assert.ok(Math.abs(trade.exitPrice - (setup.stop - side * .01)) < 1e-8);
    assert.equal(backtestGoldSession(data, { ...options, to: asOf }).backtest.trades.length, 0);
  }
});

test('Gold Session Breakout backtests report incomplete exits without filling across a history gap', () => {
  const data = fixture();
  Object.assign(data.minutes.at(-1), candle(asOf, 2401.15, 2401.60, 2400.80, 2401.23));
  data.minutes.push(candle(asOf + 120));
  const { backtest, warnings } = backtestGoldSession(data, {
    from: open, to: asOf + 120, tickSize: .01, point: .01,
    initialCapital: 10000, orderQty: 10, commissionPct: 0, slippage: .01
  });
  assert.equal(backtest.summary.totalTrades, 0);
  assert.match(warnings.join(' '), /complete exit history was unavailable/);
});

test('study resolves the selected MT5 instrument and preserves the workspace toggle', async () => {
  const fixtureData = fixture();
  const primary = { candles: (frame, limit, before) => {
    const rows = frame === '1m' ? fixtureData.minutes : frame === '1D' ? fixtureData.days : fixtureData.frames[frame];
    return rows.filter(bar => bar.time < before).slice(-limit);
  } };
  const read = createGoldSessionStudy({
    resolve: async id => ({ id: id || 'primary', symbol: id ? 'EURUSD' : 'XAUUSD.m' }),
    storeFor: () => primary
  }, primary, { point: .01, digits: 2 });
  assert.equal(isGoldUsd('xauusdm'), true);
  assert.equal(isGoldUsd('XAUEUR'), false);
  await assert.rejects(read(new URLSearchParams({ instrument: 'euro' }), asOf), { status: 400 });
  await assert.rejects(read(new URLSearchParams({ at: asOf + 301 }), asOf), { status: 400 });
  const answer = await read(new URLSearchParams({ at: asOf }), asOf);
  assert.equal(answer.sessions.at(-1).signal.confirmedAt, asOf);
  assert.deepEqual(parseWorkspace({ indicators: [{ id: GOLD_SESSION_INDICATOR, period: 0 }] }).data.indicators,
    [{ id: GOLD_SESSION_INDICATOR, period: 0 }]);
});

test('MetaQuotes-Demo studies evaluate Tokyo in UTC while replay uses its saved chart cursor', async () => {
  const feed = 'MetaQuotes-Demo|XAUUSD|bid|offset=7200';
  const clock = goldHistoryClock(goldClockId(feed));
  const winter = Date.UTC(2026, 11, 18) / 1000;
  assert.equal(clock.toStored(winter), winter);
  assert.equal(clock.toStored(asOf), asOf + 3600);
  assert.equal(clock.toUtc(clock.toStored(asOf)), asOf);
  assert.equal(goldClockId('another-broker|XAUUSD|bid|offset=7200'), null);
  const { minutes, days, frames } = fixture();
  const primary = { candles: (frame, limit, before) => {
    const bars = frame === '1m' ? minutes : frame === '1D' ? days : frames[frame];
    return bars.map(bar => ({ ...bar, time: clock.toStored(bar.time) })).filter(bar => bar.time < before).slice(-limit);
  } };
  const read = createGoldSessionStudy({
    resolve: async () => ({ id: 'primary', symbol: 'XAUUSD', feed }),
    storeFor: () => primary
  }, primary, { point: .01 });
  const result = await read(new URLSearchParams({ at: clock.toStored(asOf) }), asOf);
  assert.equal(result.sessions.at(-1).start, open);
  assert.equal(result.sessions.at(-1).signal.confirmedAt, asOf);
  assert.equal(clock.toStored(result.sessions.at(-1).signal.time), asOf - 60 + 3600);
});
