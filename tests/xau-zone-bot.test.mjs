import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, candle, base } from './xau-bot-fixture.mjs';
import {
  canEnter, confirmsEntry, createBotState, interruptBot, processMinute, processQuote
} from '../lib/xau-zone-bot.mjs';
import { aggregateFive, checkRetest, inferZone } from '../lib/xau-zones.mjs';
import { learnOutcome, newModel } from '../lib/xau-zone-learning.mjs';
import { containingBar, xauBotLayer } from '../app/xau-bot-layer.mjs';

function setup(short = false, count = 57, start = base) {
  const state = createBotState();
  for (const bar of fixture(short, start).slice(0, count)) processMinute(state, bar, { live: true });
  return state;
}
const signal = base + 57 * 60;
const tick = (bid, ask = bid + .2, time = signal) => ({ time, bid, ask });

test('IST entry window is half-open and cannot be bypassed by a late execution quote', () => {
  const at = t => Date.parse('2026-11-09T' + t + '+05:30') / 1000;
  assert.equal(canEnter(at('05:59:59')), false);
  assert.equal(canEnter(at('06:00:00')), true);
  assert.equal(canEnter(at('23:29:59')), true);
  assert.equal(canEnter(at('23:30:00')), false);
  assert.equal(canEnter(at('00:00:01')), false);
  function lateConfirmation(time) {
    const late = setup(false, 55, at('22:30:00'));
    for (let t = at('23:25:00'); t < time; t += 60) {
      processMinute(late, candle(t, 104, 105, 103, t + 60 === time ? 105 : 104), { live: true });
    }
    processMinute(late, candle(time, 104, 106, 103, 105.5), { live: true });
    return late;
  }
  const state = lateConfirmation(at('23:28:00'));
  assert.equal(state.order.confirmed, at('23:29:00'));
  processQuote(state, tick(104.6, 104.8, at('23:30:00')));
  assert.equal(state.position, null);
  assert.equal(lateConfirmation(at('23:29:00')).order, null);
  const overnight = setup(false, 57, at('01:00:00'));
  assert.equal(overnight.order, null);
  assert.equal(overnight.liveMinutes, 57);
  assert.ok(overnight.market.range > 0);
});

test('strict previous high / low comparator rejects equality, wicks, wrong colors and time gaps', () => {
  const prior = candle(base, 102, 103, 100, 101);
  for (const [side, open, close, expected] of [
    ['long',101,103,false], ['long',101,102,false], ['long',105,104,false], ['long',101,104,true],
    ['short',101,100,false], ['short',101,100.5,false], ['short',98,99,false], ['short',101,99,true]
  ]) {
    assert.equal(confirmsEntry(side, prior, candle(base + 60, open, 105, 98, close)), expected);
    assert.equal(confirmsEntry(side, prior, candle(base + 120, open, 105, 98, close)), false);
  }
});

test('causal pivot appears after two right candles, retains body and wick even after a sweep', () => {
  const fives = Array.from({ length: 8 }, (_, i) => aggregateFive(fixture().slice(i * 5, i * 5 + 5)));
  assert.equal(inferZone(fives.slice(3, 7), 'long', 5), null);
  const zone = inferZone(fives, 'long', 5);
  assert.deepEqual([zone.time, zone.low, zone.high, zone.formed], [base + 1500, 100, 102, base + 2400]);
  const state = setup(false, 55);
  assert.equal(state.pending.minute, 0);
  assert.deepEqual([state.pending.zone.low, state.pending.extreme, state.pending.target.price], [100, 99, 123]);
  assert.equal(state.pending.features.sweep, 1);
  assert.equal(state.pending.features.session, 0, 'partial session cannot establish its extreme');
  const gap = fixture().slice(0, 5);
  gap[2].time += 60;
  assert.equal(aggregateFive(gap), null);
});

test('Tokyo session equality is a retest, a strict excess is a sweep, a strong break needs a separate reversal', () => {
  const make = () => ({ ...setup(false, 55).pending.zone, visiting: false, testExtreme: null, tests: 0 });
  const session = [{ start: base, from: base, end: base + 3600, low: 100, high: 131, name: 'Tokyo' }];
  const exact = checkRetest(make(), candle(base + 3900, 105, 106, 100, 104), session);
  assert.equal(exact.session, 'Tokyo');
  assert.equal(exact.swept, false);
  const z = make();
  assert.equal(checkRetest(z, candle(base + 3900, 104, 105, 96, 96.5), session), null);
  const reversal = checkRetest(z, candle(base + 4200, 97, 104, 96.8, 103), session);
  assert.ok(reversal.reversal && reversal.swept && reversal.reclaimed);
  assert.equal(reversal.extreme, 96);
  assert.equal(z.low, 100);
  assert.equal(checkRetest(z, candle(base + 4500, 102, 103, 100, 102.5), session), null);
});

test('no internal minutes, no fixed five-minute timeout, no comparison across missing minutes', () => {
  const s = setup(false, 55);
  const start = s.pending.anchorTime + 300;
  for (let n = 0; n < 8; n++) {
    processMinute(s, candle(start + n * 60, 104, 104.5, 103.8, 104.3), { live: true });
    assert.equal(s.pending.minute, n + 1);
  }
  processMinute(s, candle(start + 480, 104, 105, 103.8, 104.8), { live: true });
  assert.equal(s.order.minute, 9);
  assert.equal(s.order.confirmed, start + 540);
  const gapped = setup(false, 56);
  processMinute(gapped, candle(start + 120, 104, 105, 103.8, 104.8), { live: true });
  assert.equal(gapped.pending, null);
  assert.equal(gapped.order, null);
});

test('a later close through demand or target touch cancels before confirmation', () => {
  const s = setup(false, 55);
  const start = base + 55 * 60;
  for (let i = 0; i < 5; i++) processMinute(s, candle(start + i * 60, 101, 102, 98, 99), { live: true });
  assert.equal(s.pending, null);
  assert.match(s.lastDecision, /far edge/);
  const t = setup(false, 56);
  processMinute(t, candle(signal - 60, 104, 123, 103, 107), { live: true });
  assert.equal(t.order, null);
  assert.match(t.lastDecision, /before entry/);
});

test('only the first subsequent ask opens a long, bid settles actual observed exit, model updates once', () => {
  const s = setup();
  processQuote(s, tick(104,104.2,signal - .1));
  assert.equal(s.position, null);
  processQuote(s, tick(104.6,104.8,signal + .1));
  assert.deepEqual([s.position.entry, s.position.sl, s.position.tp], [104.8, 97, 123]);
  assert.equal(s.dayCount, 1);
  assert.equal(processQuote(s, tick(122.9,123.5,signal + 10)), null);
  const trade = processQuote(s, tick(123.25,123.5,signal + 20));
  assert.equal(trade.exit, 123.25);
  assert.equal(trade.pnl, 110.7);
  assert.equal(trade.result, 'win');
  assert.ok(trade.update.after > trade.update.before);
  assert.equal(processQuote(s, tick(124)), null);
  assert.equal(s.model.samples, 1);
});

test('short bid entry, ask stop and negative learning update even after hours', () => {
  const state = setup(true);
  processQuote(state, tick(195.4,195.7));
  const s = JSON.parse(JSON.stringify(state));
  assert.deepEqual([s.position.entry, s.position.sl, s.position.tp], [195.4,203,177]);
  assert.equal(processQuote(s, tick(176.8,177.1,signal+10)), null);
  const outcome = processQuote(s, tick(202.9,203.4,base + 16 * 3600));
  assert.equal(outcome.result, 'loss');
  assert.equal(outcome.r < -1, true);
  assert.equal(outcome.pnl, -48);
  assert.ok(outcome.update.after < outcome.update.before);
  assert.equal(s.model.losses, 1);
  assert.match(outcome.review, /Ask/);
});

test('risk, target and daily limit cannot be overridden by confidence', () => {
  for (const [patch, pattern] of [[{extreme:90}, /risk/], [{target:{price:119}}, /below 2R/]]) {
    const s = setup();
    Object.assign(s.order, patch);
    processQuote(s, tick(104.6));
    assert.equal(s.position, null);
    assert.match(s.lastDecision, pattern);
  }
  const s = setup();
  s.dayCount = 4;
  processQuote(s, tick(104.6));
  assert.equal(s.position, null);
  assert.match(s.lastDecision, /Daily limit/);
  processMinute(s, candle(base + 86400, 110, 110, 110, 110), {live:true});
  assert.equal(s.dayCount, 0);
});

test('warmup, repeated minutes and unverified outcomes cannot train on phantom wins', () => {
  const history = createBotState();
  for (const row of fixture()) processMinute(history, row);
  assert.equal(history.order, null);
  assert.equal(history.pending, null);
  assert.equal(history.observations, 57);
  processMinute(history, fixture().at(-1), { live: true });
  assert.equal(history.observations, 57);
  const s = setup();
  processQuote(s, tick(104.6));
  const record = interruptBot(s, 'Feed gap', signal+45);
  assert.equal(record.result, 'unverified');
  assert.equal(record.pnl, null);
  assert.deepEqual(s.model, newModel());
  assert.equal(interruptBot(s, 'Feed gap'), null);
});

test('model stays bounded after a long streak of identical labels', () => {
  const model = newModel();
  const initial = { ...model.weights };
  for (let i = 0; i < 3000; i++) {
    const t = { result: 'loss', features: setupFeatures() };
    learnOutcome(model, t);
    for (const n of Object.values(t.update.changes)) assert.ok(Math.abs(n) <= .06);
  }
  function setupFeatures() { return Object.fromEntries(Object.keys(initial).map(k => [k, 1])); }
  for (const [name, prior] of Object.entries(initial)) assert.ok(Math.abs(model.weights[name] - prior) <= .800001);
});

test('same live plan maps to 1m, 5m, 30m and 45m candles without using times across gaps', () => {
  const s = setup();
  processQuote(s, tick(104.6));
  for (const minutes of [1,5,30,45]) {
    const frame = minutes + 'm';
    const bars = Array.from({ length: 61 }, (_, n) => ({ time: base + n * minutes * 60 }));
    assert.equal(containingBar(bars, signal + .4, frame), base + Math.floor(57 / minutes) * minutes * 60);
    const text = [];
    const scale = { timeToCoordinate: t => (t - base) / 10 };
    const c = { save(){}, restore(){}, fillRect(){}, setLineDash(){}, beginPath(){}, moveTo(){}, lineTo(){},
      stroke(){}, measureText: t => ({width:t.length*6}), fillText: t => text.push(t) };
    const layer = xauBotLayer({timeScale:()=>scale},{priceToCoordinate:p=> (135-p)*8},
      {snapshot:s,asOf:signal},frame,false,()=>bars);
    layer.paneViews()[0].renderer().draw({ useMediaCoordinateSpace: fn => fn({context:c,mediaSize:{width:800,height:400}}) });
    assert.ok(text.some(v => v.startsWith('Paper Long')));
    assert.ok(text.some(v => v.startsWith('SL')));
    assert.ok(text.some(v => v.startsWith('TP')));
  }
  assert.equal(containingBar([{ time: base },{ time: base + 120 }], base + 60, '1m'), null);
});
