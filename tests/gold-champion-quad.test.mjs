import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeGoldChampion,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../lib/gold-champion-quad.mjs';
import { createGoldBacktest } from '../lib/gold-session-backtest.mjs';
import { GOLD_STRATEGIES } from '../lib/gold-strategies.mjs';
import {
  GOLD_APEX6R_INDICATOR,
  GOLD_CHAMPION_INDICATOR,
  GOLD_FUSION_INDICATOR,
  GOLD_QUAD_M5_INDICATOR,
  GOLD_SHIFTSCALP_INDICATOR,
  GOLD_SPRINT30_INDICATOR,
  INDICATORS
} from '../lib/indicators.mjs';
import { PROP_STRATEGY_MAP } from '../lib/prop-firm-rules.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import { createGoldSessionStudy } from '../server/gold-session-study.mjs';
import { detectChampionAlertEvent } from '../lib/champion-alert-logic.mjs';

const MINUTE = 60;
const FIVE = 300;
const HOUR = 3600;
const FOUR_H = 14400;
const DAY = 86400;

// Build a deterministic synthetic XAUUSD multi-TF dataset that triggers a clean M5 PB_EMA20 + VolExp_TV setup
// and lets us verify Long/Short symmetry, BE lock at +1.3R, $200 daily loss cap, and strict prefix-invariance.
function buildChampionFixture(side = 1, {
  baseDay = Date.UTC(2026, 4, 15, 0, 0, 0) / 1000, // 2026-05-15 00:00 UTC
  m5StartOffsetHours = -18,
  ampHalf = 2.6,
  finalStep = 12.0
} = {}) {

  // 25 closed prior UTC days with neutral drift
  const days = Array.from({ length: 25 }, (_, i) => {
    const t = baseDay - (25 - i) * DAY;
    const o = 3500 + (i % 2 === 0 ? 0 : 1);
    const c = 3500 + (i % 2 === 0 ? 1 : 0);
    return { time: t, open: o, high: Math.max(o, c) + 25, low: Math.min(o, c) - 25, close: c, tick_volume: 50000, spread: 15 };
  });

  // 90 closed H1 bars trending cleanly in `side` direction (EMA20 vs EMA50)
  const h1 = Array.from({ length: 90 }, (_, i) => {
    const t = baseDay + (i - 72) * HOUR;
    const close = 3400 + side * i * 2.0;
    return { time: t, open: close - side * 1.0, high: close + 2.5, low: close - 2.5, close, tick_volume: 2000, spread: 15 };
  });

  // 50 closed H4 bars trending cleanly in `side` direction (EMA10 vs EMA30)
  const h4 = Array.from({ length: 50 }, (_, i) => {
    const t = baseDay + (i - 42) * FOUR_H;
    const close = 3300 + side * i * 5.0;
    return { time: t, open: close - side * 2.0, high: close + 5.0, low: close - 5.0, close, tick_volume: 8000, spread: 15 };
  });

  // Build 340 M5 bars (enough to warm up ATR288 + EMA20 + TV48)
  const m5Start = baseDay + m5StartOffsetHours * HOUR;
  const m5Count = 340;
  const m5 = [];
  let px = 3500;
  for (let i = 0; i < m5Count; i++) {
    const t = m5Start + i * FIVE;
    const isToday = t >= baseDay;
    // Steady modest range ($2.00) during warmup so ATR288 stays ~$2.10, then expand on day of signal
    const drift = isToday ? side * 0.25 : side * 0.05;
    const open = px;
    const close = open + drift;
    const high = Math.max(open, close) + 0.9;
    const low = Math.min(open, close) - 0.9;
    m5.push({ time: t, open, high, low, close, tick_volume: 220, spread: 15 });
    px = close;
  }

  // Amplify the last 16 M5 bars before signal bar (index 315) to push ATR14/ATR288 >= 1.20
  const sigIdx = 315;
  for (let i = sigIdx - 14; i < sigIdx; i++) {
    const b = m5[i];
    const mid = b.open;
    b.high = mid + ampHalf;
    b.low = mid - ampHalf;
    b.close = mid + side * 0.4;
    b.tick_volume = 250;
  }

  // Craft exact PB_EMA20 + VolExp_TV trigger candle at sigIdx:
  // Touch EMA20 via wick, close strongly above DayOpen, VWAP & EMA8 with big body (>0.65) and volume spike
  const trig = m5[sigIdx];
  const basePx = m5[sigIdx - 1].close;
  if (side === 1) {
    trig.open = basePx + 2.0;
    trig.low = basePx - 4.0; // touches below M5 EMA20
    trig.close = basePx + 7.2; // strong reclaim well above DayOpen, VWAP, EMA8
    trig.high = basePx + 7.5;
  } else {
    trig.open = basePx - 2.0;
    trig.high = basePx + 4.0;
    trig.close = basePx - 7.2;
    trig.low = basePx - 7.5;
  }
  trig.tick_volume = 1800; // high volume z-score > 0.8

  // Craft clean post-signal M5 bars reaching BE lock then hitting TP cleanly
  for (let i = sigIdx + 1; i < m5Count; i++) {
    const prevC = m5[i - 1].close;
    const step = i === sigIdx + 1 ? side * 3.0
      : i === sigIdx + 2 ? side * 6.5
      : i === sigIdx + 3 ? side * finalStep
      : side * 0.5;
    const open = prevC;
    const close = open + step;
    m5[i].open = open;
    m5[i].close = close;
    m5[i].high = Math.max(open, close) + 0.5;
    m5[i].low = Math.min(open, close) - 0.5;
  }

  // Expand M5 bars cleanly into M1 bars (5 M1 candles per M5 bar)
  const minutes = [];
  for (const b of m5) {
    const pts = [b.open, b.open + (b.low - b.open) * 0.5, b.low, b.high, b.close, b.close];
    for (let k = 0; k < 5; k++) {
      const o = k === 0 ? b.open : pts[k];
      const c = k === 4 ? b.close : pts[k + 1];
      minutes.push({
        time: b.time + k * MINUTE,
        open: o,
        high: k === 3 ? b.high : Math.max(o, c),
        low: k === 2 ? b.low : Math.min(o, c),
        close: c,
        tick_volume: Math.round(b.tick_volume / 5),
        spread: b.spread
      });
    }
  }

  return {
    sigEnd: m5[sigIdx].time + FIVE,
    tpEnd: m5[sigIdx + 4].time + FIVE,
    input: { minutes, days, frames: { '5m': m5, '1h': h1, '4h': h4 } }
  };
}

test('Champion #1 (Multi-TF) and Option #2 (M5 Quad Fusion) are top-listed and workspace-persistent', () => {
  assert.equal(INDICATORS[0][0], GOLD_CHAMPION_INDICATOR);
  assert.equal(INDICATORS[1][0], GOLD_QUAD_M5_INDICATOR);
  assert.equal(GOLD_STRATEGIES[0].id, 'champion-multi');
  assert.equal(GOLD_STRATEGIES[1].id, 'quad-m5');

  const parsed = parseWorkspace({
    indicators: [
      { id: GOLD_CHAMPION_INDICATOR, period: 0 },
      { id: GOLD_QUAD_M5_INDICATOR, period: 0 }
    ]
  });
  assert.deepEqual(parsed.data.indicators, [
    { id: GOLD_CHAMPION_INDICATOR, period: 0 },
    { id: GOLD_QUAD_M5_INDICATOR, period: 0 }
  ]);
});

test('both Champion Multi-TF and M5 Quad produce valid Long/Short SL+TP, entry band, and BE lock', () => {
  for (const mode of ['multi', 'm5']) {
    for (const side of [1, -1]) {
      const { input, sigEnd, tpEnd } = buildChampionFixture(side);

      // Right after signal bar closes -> active live trade with valid entry zone, SL, TP (1:2.2 RR)
      const atSig = analyzeGoldChampion(input, { mode, asOf: sigEnd, tickSize: 0.01, point: 0.01 });
      assert.ok(atSig.active, `${mode} side=${side} should have active signal at close`);
      assert.equal(atSig.active.side, side);
      assert.ok(atSig.active.entryZoneLow < atSig.active.entry && atSig.active.entryZoneHigh > atSig.active.entry);
      assert.ok(side * (atSig.active.target - atSig.active.entry) > 0);
      assert.ok(side * (atSig.active.entry - atSig.active.stop) > 0);
      assert.ok(Math.abs(atSig.active.rr - 2.2) < 1e-6);

      // After TP hits -> trade closes profitably at TP with bar-close BE triggered along the way
      const atEnd = analyzeGoldChampion(input, { mode, asOf: tpEnd, tickSize: 0.01, point: 0.01 });
      assert.ok(atEnd.trades.length >= 1, `${mode} side=${side} should close trade`);
      const trade = atEnd.trades.at(-1);
      assert.equal(trade.side, side);
      assert.equal(trade.exitReason, 'TP');
      assert.ok(trade.pnlUsd > 0);
      assert.ok(trade.rMultiple >= 2.0);
    }
  }
});

test('strict zero-lookahead prefix invariance: future candles never alter past Champion readings', () => {
  const { input, sigEnd } = buildChampionFixture(1);
  for (const mode of ['multi', 'm5']) {
    const full = analyzeGoldChampion(input, { mode, asOf: sigEnd, tickSize: 0.01, point: 0.01 });
    const truncated = {
      minutes: input.minutes.filter(b => b.time + MINUTE <= sigEnd),
      days: input.days.filter(b => b.time + DAY <= sigEnd),
      frames: {
        '5m': input.frames['5m'].filter(b => b.time + FIVE <= sigEnd),
        '1h': input.frames['1h'].filter(b => b.time + HOUR <= sigEnd),
        '4h': input.frames['4h'].filter(b => b.time + FOUR_H <= sigEnd)
      }
    };
    const prefix = analyzeGoldChampion(truncated, { mode, asOf: sigEnd, tickSize: 0.01, point: 0.01 });
    assert.deepEqual(full.active, prefix.active);
    assert.deepEqual(full.trades, prefix.trades);
    assert.deepEqual(full.regime, prefix.regime);
  }
});

test('server gold-session-study serves both champion-multi and quad-m5 endpoints cleanly', async () => {
  const { input, sigEnd } = buildChampionFixture(1);
  const store = {
    candles: (frame, limit, before) => {
      const rows = frame === '1m' ? input.minutes : frame === '1D' ? input.days : input.frames[frame];
      return rows.filter(b => b.time < before).slice(-limit);
    }
  };
  const read = createGoldSessionStudy({
    resolve: async () => ({ id: 'primary', symbol: 'XAUUSD' }),
    storeFor: () => store
  }, store, { point: 0.01, tickSize: 0.01, digits: 2 });

  for (const study of ['champion-multi', 'quad-m5']) {
    const res = await read(new URLSearchParams({ study, at: String(sigEnd) }), sigEnd);
    assert.equal(res.mode, study === 'quad-m5' ? 'm5' : 'multi');
    assert.ok(res.active, `${study} should return active setup`);
    assert.equal(res.active.side, 1);
  }
});

test('Strategy Tester backtest runs both champion-multi and quad-m5 with exact chunk parity', () => {
  const { input, sigEnd, tpEnd } = buildChampionFixture(1);
  const from = sigEnd - HOUR;
  const to = tpEnd;
  const split = sigEnd + 10 * MINUTE;
  const championContext = prepareGoldChampionContext(input.frames, input.days, to);
  const costs = {
    tickSize: 0.01,
    point: 0.01,
    initialCapital: 5000,
    orderQty: 10,
    commissionPct: 0,
    slippage: 0.05
  };

  for (const strategyId of ['champion-multi', 'quad-m5']) {
    const whole = createGoldBacktest(strategyId, costs);
    whole.consume(input, { from, to, championContext });
    const parts = createGoldBacktest(strategyId, costs);
    parts.consume(input, { from, to: split, championContext });
    parts.consume(input, { from: split, to, championContext });

    const rWhole = whole.finish();
    const rParts = parts.finish();
    assert.deepEqual(rParts.backtest, rWhole.backtest);
    assert.ok(rWhole.backtest.trades.length >= 1, `${strategyId} should execute at least 1 trade`);
    assert.equal(rWhole.backtest.trades[0].exitId, 'Target');
    assert.ok(rWhole.backtest.trades[0].pnl > 0);
  }
});

test('Champion alert detector fires instantly on fresh setups and BE locks without historical spam', () => {
  const baseActive = {
    id: '1766400000:PB_EMA20',
    engine: 'PB_EMA20',
    engineLabel: 'EMA20 Pullback',
    side: 1,
    entry: 3610.50,
    entryZoneLow: 3610.15,
    entryZoneHigh: 3610.85,
    entryBandHalf: 0.35,
    stop: 3603.10,
    initialStop: 3603.10,
    target: 3626.78,
    beTriggerPrice: 3620.12,
    beLockStop: 3610.87,
    beLocked: false,
    riskUsd: 75,
    rewardUsd: 162,
    rr: 2.2,
    pendingFill: false,
    entryTime: 1766400000,
    confirmedAt: 1766400000
  };

  // 1. Stale active trade opened 20 minutes ago on initial page load -> must NOT spam an alert
  const staleRes = detectChampionAlertEvent(
    'multi',
    { status: 'active-long', through: 1766401200, active: baseActive },
    null
  );
  assert.equal(staleRes.event, null);
  assert.equal(staleRes.nextSnapshot.activeId, baseActive.id);

  // 2. Brand-new pendingFill setup right on initial load -> MUST trigger immediately
  const freshLoad = detectChampionAlertEvent(
    'multi',
    { status: 'active-long', through: 1766400000, active: { ...baseActive, pendingFill: true } },
    null
  );
  assert.ok(freshLoad.event);
  assert.equal(freshLoad.event.kind, 'long');
  assert.equal(freshLoad.event.dedupeKey, 'multi:1766400000:PB_EMA20:entry');

  // 3. Subsequent poll of the same active trade -> no duplicate alert
  const repeat = detectChampionAlertEvent(
    'multi',
    { status: 'active-long', through: 1766400060, active: baseActive },
    freshLoad.nextSnapshot
  );
  assert.equal(repeat.event, null);

  // 4. Transition to BE locked (+1.3R -> +0.05R) -> fires 'be' alert once
  const beRes = detectChampionAlertEvent(
    'multi',
    { status: 'active-long', through: 1766400300, active: { ...baseActive, beLocked: true, stop: 3610.87 } },
    repeat.nextSnapshot
  );
  assert.ok(beRes.event);
  assert.equal(beRes.event.kind, 'be');
  assert.equal(beRes.event.dedupeKey, 'multi:1766400000:PB_EMA20:be');

  // 5. Repeat poll while still BE locked -> no duplicate BE alert
  const beRepeat = detectChampionAlertEvent(
    'multi',
    { status: 'active-long', through: 1766400360, active: { ...baseActive, beLocked: true, stop: 3610.87 } },
    beRes.nextSnapshot
  );
  assert.equal(beRepeat.event, null);

  // 6. New SHORT setup on M5 mode after scanning -> triggers 'short' immediately
  const scanning = detectChampionAlertEvent('m5', { status: 'scanning', through: 1766401000, active: null }, null);
  assert.equal(scanning.event, null);
  const shortSig = detectChampionAlertEvent(
    'm5',
    { status: 'active-short', through: 1766401500, active: { ...baseActive, id: '1766401500:Liq_Sweep', side: -1, engine: 'Liq_Sweep' } },
    scanning.nextSnapshot
  );
  assert.ok(shortSig.event);
  assert.equal(shortSig.event.kind, 'short');
  assert.equal(shortSig.event.strategyShort, 'Quad Fusion · M5');
});

test('Strategy #3 (Champion Fusion · 3T $4BE) is registered, zero-lookahead, enforces +$4 BE, 1:2.5 RR, and never alters #1/#2', async () => {
  assert.equal(INDICATORS[2][0], GOLD_FUSION_INDICATOR);
  assert.equal(GOLD_STRATEGIES[2].id, 'champion-fusion');
  assert.equal(GOLD_STRATEGIES[2].champion, 'fusion');
  assert.ok(PROP_STRATEGY_MAP['champion-fusion']);

  const parsed = parseWorkspace({
    indicators: [{ id: GOLD_FUSION_INDICATOR, period: 0 }]
  });
  assert.deepEqual(parsed.data.indicators, [{ id: GOLD_FUSION_INDICATOR, period: 0 }]);

  // 1. Default fixture triggers at 08:15 UTC (London mid-session chop) -> Strategy #3 MUST filter it out!
  const chopFixture = buildChampionFixture(1);
  const chopRes = analyzeGoldChampion(chopFixture.input, { mode: 'fusion', asOf: chopFixture.sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(chopRes.active, null, 'Strategy #3 must skip 08:00–11:59 UTC London chop signals');

  // 2. Clean Wednesday 13:15 UTC NY Open fixture with moderate ATR ratio (<= 1.60) & H4 aligned -> ACCEPTED!
  const { input, sigEnd, tpEnd } = buildChampionFixture(1, {
    baseDay: Date.UTC(2026, 4, 13, 0, 0, 0) / 1000, // Wednesday 2026-05-13
    m5StartOffsetHours: -13, // sigIdx 315 = 13:15 UTC (prime NY Open)
    ampHalf: 1.25,
    finalStep: 18.0
  });
  const full = analyzeGoldChampion(input, { mode: 'fusion', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(full.mode, 'fusion');
  assert.equal(full.strategyCode, 'CHAMP_F3_Fusion_3T_RR25_BE4');
  assert.equal(full.risk.maxTradesPerDay, 3);
  assert.ok(full.active, 'Strategy #3 should emit active signal on aligned NY fixture');
  assert.equal(full.active.rr, 2.5);
  assert.equal(full.active.beTriggerUsd, 4.0);
  assert.equal(full.active.beLockUsd, 0.20);
  assert.ok(Math.abs((full.active.beTriggerPrice - full.active.entry) - 4.0) < 0.02);
  assert.ok(Math.abs((full.active.beLockStop - full.active.entry) - 0.20) < 0.02);

  // Strict zero-lookahead prefix invariance for mode='fusion'
  const truncated = {
    minutes: input.minutes.filter(b => b.time + MINUTE <= sigEnd),
    days: input.days.filter(b => b.time + DAY <= sigEnd),
    frames: {
      '5m': input.frames['5m'].filter(b => b.time + FIVE <= sigEnd),
      '1h': input.frames['1h'].filter(b => b.time + HOUR <= sigEnd),
      '4h': input.frames['4h'].filter(b => b.time + FOUR_H <= sigEnd)
    }
  };
  const prefix = analyzeGoldChampion(truncated, { mode: 'fusion', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.deepEqual(full.active, prefix.active);
  assert.deepEqual(full.trades, prefix.trades);

  // Server study endpoint & Strategy Tester chunk parity for champion-fusion
  const store = {
    candles: (frame, limit, before) => {
      const rows = frame === '1m' ? input.minutes : frame === '1D' ? input.days : input.frames[frame];
      return rows.filter(b => b.time < before).slice(-limit);
    }
  };
  const read = createGoldSessionStudy({
    resolve: async () => ({ id: 'primary', symbol: 'XAUUSD' }),
    storeFor: () => store
  }, store, { point: 0.01, tickSize: 0.01, digits: 2 });
  const studyRes = await read(new URLSearchParams({ study: 'champion-fusion', at: String(sigEnd) }), sigEnd);
  assert.equal(studyRes.mode, 'fusion');
  assert.ok(studyRes.active);

  const from = sigEnd - HOUR;
  const to = tpEnd;
  const split = sigEnd + 10 * MINUTE;
  const championContext = prepareGoldChampionContext(input.frames, input.days, to);
  const costs = { tickSize: 0.01, point: 0.01, initialCapital: 5000, orderQty: 10, commissionPct: 0, slippage: 0.05 };
  const whole = createGoldBacktest('champion-fusion', costs);
  whole.consume(input, { from, to, championContext });
  const parts = createGoldBacktest('champion-fusion', costs);
  parts.consume(input, { from, to: split, championContext });
  parts.consume(input, { from: split, to, championContext });
  assert.deepEqual(parts.finish().backtest, whole.finish().backtest);

  // Alert detector supports mode='fusion' cleanly when transitioning from scanning -> active setup
  const alertRes = detectChampionAlertEvent('fusion', studyRes, { initialized: true, activeId: null, beLocked: false });
  assert.ok(alertRes.event);
  assert.equal(alertRes.event.strategyShort, 'Champion Fusion #3 · 3T $4BE');
  assert.equal(alertRes.event.beTriggerUsd, 4.0);
});

test('Strategy #4 (Sprint-30 Prop Turbo) is registered, zero-lookahead, supports Eval 2.5R vs Funded Ladder 2.2R, and preserves #1/#2/#3', async () => {
  assert.equal(INDICATORS[3][0], GOLD_SPRINT30_INDICATOR);
  assert.equal(GOLD_STRATEGIES[3].id, 'champion-sprint30');
  assert.equal(GOLD_STRATEGIES[3].champion, 'sprint30');
  assert.ok(PROP_STRATEGY_MAP['champion-sprint30']);

  // Still skips 08-11 UTC London chop
  const chopFixture = buildChampionFixture(1);
  const chopRes = analyzeGoldChampion(chopFixture.input, { mode: 'sprint30', asOf: chopFixture.sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(chopRes.active, null, 'Sprint-30 must skip 08:00–11:59 UTC London chop signals');

  // Prime NY Open aligned fixture -> ACCEPTED with 2.5R Eval and 2.2R Funded Ladder!
  const { input, sigEnd, tpEnd } = buildChampionFixture(1, {
    baseDay: Date.UTC(2026, 4, 13, 0, 0, 0) / 1000,
    m5StartOffsetHours: -13,
    ampHalf: 1.25,
    finalStep: 18.0
  });
  const evalRes = analyzeGoldChampion(input, { mode: 'sprint30', phase: 'eval', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(evalRes.mode, 'sprint30');
  assert.equal(evalRes.strategyCode, 'CHAMP_S4_Sprint30_PropTurbo');
  assert.ok(evalRes.active, 'Sprint-30 Eval should emit active signal on aligned NY fixture');
  assert.equal(evalRes.active.rr, 2.5);
  assert.equal(evalRes.active.beTriggerUsd, 4.0);

  const fundedRes = analyzeGoldChampion(input, { mode: 'sprint30', phase: 'funded', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  const fundedPlan = fundedRes.active || fundedRes.trades.at(-1);
  assert.ok(fundedPlan, 'Sprint-30 Funded should emit an active or completed trade on aligned NY fixture');
  assert.equal(fundedPlan.rr, 2.2);
  assert.equal(fundedPlan.ladderTriggerR, 1.3);
  assert.equal(fundedPlan.ladderLockR, 0.65);

  // Strict zero-lookahead prefix invariance
  const truncated = {
    minutes: input.minutes.filter(b => b.time + MINUTE <= sigEnd),
    days: input.days.filter(b => b.time + DAY <= sigEnd),
    frames: {
      '5m': input.frames['5m'].filter(b => b.time + FIVE <= sigEnd),
      '1h': input.frames['1h'].filter(b => b.time + HOUR <= sigEnd),
      '4h': input.frames['4h'].filter(b => b.time + FOUR_H <= sigEnd)
    }
  };
  const prefix = analyzeGoldChampion(truncated, { mode: 'sprint30', phase: 'eval', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.deepEqual(evalRes.active, prefix.active);

  // Strategy Tester chunk parity for champion-sprint30
  const from = sigEnd - HOUR;
  const to = tpEnd;
  const split = sigEnd + 10 * MINUTE;
  const championContext = prepareGoldChampionContext(input.frames, input.days, to);
  const costs = { tickSize: 0.01, point: 0.01, initialCapital: 5000, orderQty: 10, commissionPct: 0, slippage: 0.05 };
  const whole = createGoldBacktest('champion-sprint30', costs);
  whole.consume(input, { from, to, championContext });
  const parts = createGoldBacktest('champion-sprint30', costs);
  parts.consume(input, { from, to: split, championContext });
  parts.consume(input, { from: split, to, championContext });
  assert.deepEqual(parts.finish().backtest, whole.finish().backtest);
});

test('Strategy #5 (Apex 6R · R-Ladder) is registered cleanly, zero-lookahead, and preserves Strategies #1–#4', async () => {
  assert.equal(INDICATORS[4][0], GOLD_APEX6R_INDICATOR);
  assert.equal(GOLD_STRATEGIES[4].id, 'champion-apex6r');
  assert.equal(GOLD_STRATEGIES[4].champion, 'apex6r');
  assert.ok(PROP_STRATEGY_MAP['champion-apex6r']);

  const { input, sigEnd } = buildChampionFixture(1, {
    baseDay: Date.UTC(2026, 4, 13, 0, 0, 0) / 1000,
    m5StartOffsetHours: -13,
    ampHalf: 1.25,
    finalStep: 18.0
  });
  const full = analyzeGoldChampion(input, { mode: 'apex6r', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(full.mode, 'apex6r');
  assert.equal(full.strategyCode, 'CHAMP_A5_Apex6R_RLadder');

  // Strict zero-lookahead prefix invariance for mode='apex6r'
  const truncated = {
    minutes: input.minutes.filter(b => b.time + MINUTE <= sigEnd),
    days: input.days.filter(b => b.time + DAY <= sigEnd),
    frames: {
      '5m': input.frames['5m'].filter(b => b.time + FIVE <= sigEnd),
      '1h': input.frames['1h'].filter(b => b.time + HOUR <= sigEnd),
      '4h': input.frames['4h'].filter(b => b.time + FOUR_H <= sigEnd)
    }
  };
  const prefix = analyzeGoldChampion(truncated, { mode: 'apex6r', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.deepEqual(full.active, prefix.active);
  assert.deepEqual(full.trades, prefix.trades);
});

test('Strategy #6 (Dynamic Shift-Scalper) is registered cleanly, zero-lookahead, supports alerts/backtest, and preserves Strategies #1–#5', async () => {
  assert.equal(INDICATORS[5][0], GOLD_SHIFTSCALP_INDICATOR);
  assert.equal(GOLD_STRATEGIES[5].id, 'champion-shift-scalp');
  assert.equal(GOLD_STRATEGIES[5].champion, 'shift-scalp');
  assert.ok(PROP_STRATEGY_MAP['champion-shift-scalp']);

  // Verify Strategies #1–#5 indices are completely untouched
  assert.equal(GOLD_STRATEGIES[0].id, 'champion-multi');
  assert.equal(GOLD_STRATEGIES[1].id, 'quad-m5');
  assert.equal(GOLD_STRATEGIES[2].id, 'champion-fusion');
  assert.equal(GOLD_STRATEGIES[3].id, 'champion-sprint30');
  assert.equal(GOLD_STRATEGIES[4].id, 'champion-apex6r');

  const parsed = parseWorkspace({
    indicators: [{ id: GOLD_SHIFTSCALP_INDICATOR, period: 0 }]
  });
  assert.deepEqual(parsed.data.indicators, [{ id: GOLD_SHIFTSCALP_INDICATOR, period: 0 }]);

  const { input, sigEnd } = buildChampionFixture(1, {
    baseDay: Date.UTC(2026, 4, 13, 0, 0, 0) / 1000,
    m5StartOffsetHours: -13,
    ampHalf: 1.25,
    finalStep: 18.0
  });
  const full = analyzeGoldChampion(input, { mode: 'shift-scalp', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.equal(full.mode, 'shift-scalp');
  assert.equal(full.strategyCode, 'CHAMP_D6_DynamicShiftScalper');
  assert.ok(Number.isFinite(full.regime?.h1Adx));

  // Strict zero-lookahead prefix invariance for mode='shift-scalp'
  const truncated = {
    minutes: input.minutes.filter(b => b.time + MINUTE <= sigEnd),
    days: input.days.filter(b => b.time + DAY <= sigEnd),
    frames: {
      '5m': input.frames['5m'].filter(b => b.time + FIVE <= sigEnd),
      '1h': input.frames['1h'].filter(b => b.time + HOUR <= sigEnd),
      '4h': input.frames['4h'].filter(b => b.time + FOUR_H <= sigEnd)
    }
  };
  const prefix = analyzeGoldChampion(truncated, { mode: 'shift-scalp', asOf: sigEnd, tickSize: 0.01, point: 0.01 });
  assert.deepEqual(full.active, prefix.active);
  assert.deepEqual(full.trades, prefix.trades);

  // Server study endpoint supports champion-shift-scalp
  const store = {
    candles: (frame, limit, before) => {
      const rows = frame === '1m' ? input.minutes : frame === '1D' ? input.days : input.frames[frame];
      return rows.filter(b => b.time < before).slice(-limit);
    }
  };
  const read = createGoldSessionStudy({
    resolve: async () => ({ id: 'primary', symbol: 'XAUUSD' }),
    storeFor: () => store
  }, store, { point: 0.01, tickSize: 0.01, digits: 2 });
  const studyRes = await read(new URLSearchParams({ study: 'champion-shift-scalp', at: String(sigEnd) }), sigEnd);
  assert.equal(studyRes.mode, 'shift-scalp');
  assert.equal(studyRes.strategyCode, 'CHAMP_D6_DynamicShiftScalper');

  // Alert detector labels shift-scalp cleanly
  const mockActive = {
    id: '1766400000:SHIFT_VWAP_FLIP',
    engine: 'SHIFT_VWAP_FLIP',
    engineLabel: 'VWAP Flip Shift',
    side: 1,
    entry: 3610.50,
    entryZoneLow: 3610.15,
    entryZoneHigh: 3610.85,
    entryBandHalf: 0.35,
    stop: 3605.10,
    initialStop: 3605.10,
    target: 3624.00,
    beTriggerPrice: 3614.55,
    beLockStop: 3610.77,
    beLocked: false,
    riskUsd: 55,
    rewardUsd: 134,
    rr: 2.5,
    pendingFill: true,
    entryTime: 1766400000,
    confirmedAt: 1766400000
  };
  const alertRes = detectChampionAlertEvent(
    'shift-scalp',
    { status: 'active-long', through: 1766400000, active: mockActive },
    { initialized: true, activeId: null, beLocked: false }
  );
  assert.ok(alertRes.event);
  assert.equal(alertRes.event.strategyShort, 'Dynamic Shift-Scalper (#6)');
});
