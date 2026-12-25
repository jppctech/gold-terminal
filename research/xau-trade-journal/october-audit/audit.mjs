// From the project root: node research/xau-trade-journal/october-audit/audit.mjs
// Without --write this script only verifies the snapshot and prints comparisons.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fingerprint, ist, utc, readWindow, run, windows } from './replay.mjs';
import { serviceReplay, trial, variants, nearer } from './controls.mjs';
import { evaluate, verify, verifyCharts } from './verify.mjs';

const writing = process.argv.includes('--write');
const file = name => new URL(name, import.meta.url);
const put = (name, text) => writeFileSync(file(name), text, 'utf8');
const round = (value, n = 2) => value == null ? '' : +value.toFixed(n);
const stamp = time => time ? ist(time) : '';
const time = t => stamp(t).slice(0, 16);
const stats = trades => {
  const closed = trades.filter(t => t.r != null);
  return {
    trades: trades.length, wins: closed.filter(t => t.result === 'win').length,
    losses: closed.filter(t => t.result === 'loss').length, unresolved: trades.length - closed.length,
    R: round(closed.reduce((n, t) => n + t.r, 0), 4), USD: round(closed.reduce((n, t) => n + t.pnl, 0))
  };
};
const by = (rows, group) => Object.fromEntries(Object.entries(Object.groupBy(rows, group)).map(([k, v]) => [k, v.length]));
function csv(name, rows) {
  const columns = Object.keys(rows[0]);
  const cell = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';
  put(name, [columns.join(','), ...rows.map(row => columns.map(k => cell(row[k])).join(','))].join('\n') + '\n');
}

const samples = [], tests = [], trades = [], allRuns = [], counterfactuals = [], daily = [], plots = [];
const variantsFor = () => Object.fromEntries(Object.keys(variants).map(k => [k, []]));
const cases = variantsFor(), controls = variantsFor(), replicas = { zero: [], four: [], frozen: [], polling: [] };
const ids = ts => ts.map(t => [t.id, t.result]);
function record(data, replay, kind) {
  samples.push({ kind, start: data.start, end: data.end, quotes: data.ticks.length, repeatedMs: data.duplicateMs,
    minutes: data.minutes.length, delivered: replay.cursor, fives: data.fives.length,
    gaps: replay.gaps.map(g => [stamp(g.from), stamp(g.to), g.work]), historySHA256: data.digest, ticksSHA256: data.tickDigest });
}
function details(tr, data, label, kind) {
  const previous = [...data.warm, ...data.minutes].find(m => m.time === tr.anchorTime + 240 - 1800);
  const z = tr.zone;
  return { sample: kind, run: label, id: tr.id, side: tr.side, originIST: time(z.time), bodyIST: time(z.bodyTime),
    formedIST: time(z.formed), zoneLow: z.low, zoneHigh: z.high, tests: z.tests, source: z.origin, session: z.session,
    anchorIST: time(tr.anchorTime), m5open: tr.reaction.open, m5high: tr.reaction.high, m5low: tr.reaction.low,
    m5close: tr.reaction.close, ticks: tr.reaction.tick_volume, delta30m: previous ? round(tr.reaction.close - previous.close) : '',
    weak: tr.features.weak, sweep: tr.features.sweep, reversal: tr.features.reversal, recovery: round(tr.features.recovery, 4),
    wick: round(tr.features.wick, 4), minute: tr.minute, prior: tr.prior, signal: tr.signal.close, confirmedIST: time(tr.confirmed),
    entryIST: stamp(tr.entryTime), entry: tr.entry, spread: round(tr.spread), sl: round(tr.sl), tp: tr.tp, tpSourceIST: time(tr.targetTime),
    lot: tr.lot, riskUSD: round(tr.risk), plannedR: round(tr.rr, 4), score: tr.score, sampleAtEntry: tr.sample,
    exitIST: stamp(tr.exitTime), exit: tr.exit, result: tr.result, USD: tr.pnl, observedR: round(tr.r, 4),
    bestR: round(tr.bestR, 4), worstR: round(tr.worstR, 4), reason: tr.reason, review: tr.review };
}

function matrix(data, main, group, kind) {
  for (const [name, config] of Object.entries(variants)) {
    const results = name === 'baseline' ? main : run(data, { bot: trial(config) });
    group[name].push(...results.trades);
    daily.push({ sample: kind, fromIST: data.start, untilIST: data.end, run: name, ...stats(results.trades) });
    allRuns.push(...results.trades.map(tr => details(tr, data, name, kind)));
  }
}

const extraPlans = [
  // Explicitly named chart readings, never added to baseline performance.
  ['13 07:20', 'long', 4153.38, 4157.63, 4150.54, 4166.60, '06:25 demand and 05:50 supply'],
  ['20 15:40', 'long', 4115.49, 4116.98, 4111.60, 4119.50, '06:55 Tokyo low and 15:10 supply'],
  ['21 15:45', 'long', 4110.62, 4111.68, 4111.60, 4121.62, '12:20 demand and 15:15 supply'],
  ['21 18:50', 'short', 4140.42, 4141.76, 4140.70, 4124.29, '17:35 supply and 18:05 low']
];
const plotData = (tr, number, data) => ({ tr, number,
  fives: data.fives.filter(b => b.time >= tr.anchorTime - 3600 && b.time <= tr.exitTime + 900),
  minutes: data.minutes.filter(b => b.time >= tr.anchorTime + 300 && b.time < tr.confirmed) });
let comparison;

for (const w of windows) {
  const data = readWindow(w);
  verifyCharts(data);
  const frames = new Map();
  const main = run(data, { inspect: ({ five, after }) => {
    frames.set(five.time + 300, structuredClone(after.zones));
  } });
  verify(data, main);
  record(data, main, 'charts');
  matrix(data, main, cases, 'charts');
  for (const [label, ts] of Object.entries({
    zero: run(data, { delay: 0 }).trades, four: run(data, { delay: 4000 }).trades,
    frozen: run(data, { frozen: true }).trades, polling: serviceReplay(data)
  })) {
    assert.deepEqual(ids(ts), ids(main.trades));
    replicas[label].push(...ts);
    allRuns.push(...ts.map(t => details(t, data, label, 'charts')));
  }
  for (const e of main.tests) {
    const x = e.shadow;
    const z = e.zone;
    const competing = e.order && nearer(frames.get(Math.floor(e.order.confirmed / 300) * 300), e.order);
    const altR = competing ? (competing.price - x.entry) / (x.entry - x.stop) : null;
    tests.push({ anchorIST: time(e.bar.time), side: z.side, originIST: time(z.time), zoneLow: z.low, zoneHigh: z.high,
      formedIST: time(z.formed), bodyIST: time(z.bodyTime), session: e.session, active: e.active,
      type: e.reversal ? 'post-break' : e.swept ? 'sweep' : 'retest', visit: z.tests,
      m5open: e.bar.open, m5high: e.bar.high, m5low: e.bar.low, m5close: e.bar.close, ticks: e.bar.tick_volume,
      strong: e.strong, recovery: round(e.recovery, 4), wick: round(e.wick, 4),
      target: e.target?.price, targetSourceIST: time(e.target?.time), selected: e.selected,
      decision: e.status, tradeId: e.trade, checkInIsolation: x.check, freshMinute: x.minute, previous: x.prior,
      m1close: x.close, confirmedIST: time(x.at), quoteIST: stamp(x.time), bid: x.bid, ask: x.ask,
      lostFarEdge: x.lost, extreme: x.worst, stop: round(x.stop), riskUSD: x.risk, plannedR: round(x.rr, 4),
      nearerActiveAtConfirmation: competing?.price, nearerSourceIST: time(competing?.time), nearerR: round(altR, 4),
      isolatedOutcome: x.result, isolatedExitIST: stamp(x.exitTime), isolatedR: round(x.r, 4) });
  }
  for (const tr of main.trades) {
    const number = trades.length + 1;
    trades.push({ number, ...details(tr, data, 'baseline', 'charts') });
    plots.push(plotData(tr, number, data));
  }
  for (const [anchor, side, low, high, extreme, tp, basis] of extraPlans) {
    const bar = data.fives.find(b => b.time === utc(anchor));
    if (!bar) continue;
    const event = { bar, zone: { side, low, high }, extreme, target: { price: tp } };
    const x = evaluate(data, main.gaps, event);
    const withDelay = ms => round(evaluate(data, main.gaps, event, ms).rr, 4);
    if (anchor === '21 18:50') {
      const original = main.tests.find(e => e.selected && e.bar.time === bar.time);
      assert.equal(original.shadow.check, 'reward');
      assert.equal(original.shadow.entry, x.entry);
      assert.equal(original.shadow.stop, x.stop);
      assert.equal(x.result, 'win');
      comparison = plotData({ ...x, side, zone: original.zone, reaction: bar, anchorTime: bar.time,
        entryTime: x.time, sl: x.stop, tp, targetTime: utc('21 18:05'), signal: original.order.previous,
        confirmed: x.at, spread: x.ask - x.bid, originalTP: original.target.price }, 8, data);
    }
    counterfactuals.push({ anchor, side, low, high, extreme, tp, basis, check: x.check, minute: x.minute, at: time(x.at),
      quote: stamp(x.time), entry: x.entry, stop: round(x.stop), risk: x.risk, rr: round(x.rr, 4),
      rr0s: withDelay(0), rr1s: withDelay(1000), rr4s: withDelay(4000), result: x.result,
      exit: x.exit, exitIST: stamp(x.exitTime) });
  }
}

// Verify that the leading and overlapping minutes did not change the trade set.
for (const w of [{ ...windows[0], start: '13 03:30' }, { ...windows[1], start: '20 03:30' },
  { ...windows[1], days: [20], end: '21 00:35' }, { ...windows[1], start: '20 22:10' }]) {
  const data = readWindow(w);
  assert.deepEqual(ids(run(data).trades), ids(cases.baseline.filter(t => t.entryTime >= data.from && t.entryTime < data.until)));
}

// All other complete broker dates in the same October UTC+3 regime.
// Cold weights each day, with past candles for context and no imported trades.
const pad = n => String(n).padStart(2, '0');
for (const day of [1, 2, 5, 6, 7, 8, 9, 12, 14, 15, 16, 19, 22, 23]) {
  const data = readWindow({ name: 'control', days: [pad(day)], start: pad(day) + ' 03:30', end: pad(day + 1) + ' 01:30' });
  const main = run(data);
  verify(data, main);
  record(data, main, 'other');
  matrix(data, main, controls, 'other');
}
const report = sets => Object.fromEntries(Object.entries(sets).map(([k, ts]) => [k, stats(ts)]));
const selected = tests.filter(e => e.selected);
const alternative = tests.filter(e => !e.selected && e.checkInIsolation === 'pass');
const overview = {
  engineSHA256: fingerprint(), samples, reactions: tests.length, selected: selected.length,
  selection: by(tests, e => e.selected ? 'selected' : e.decision), screening: by(selected, e => e.checkInIsolation),
  otherQualifying: by(alternative, e => e.decision), charts: report(cases), replicas: report(replicas),
  controls: report(controls)
};
console.table(overview.charts);
console.table(overview.replicas);
console.table(overview.controls);
console.log(overview.selection, overview.screening, overview.otherQualifying, counterfactuals);
if (existsSync(file('snapshot.json'))) {
  const saved = JSON.parse(readFileSync(file('snapshot.json'), 'utf8'));
  assert.deepEqual(overview, saved, 'Archive, code or results changed. Preserve the original experiment.');
}
if (writing) {
  const { render } = await import('./charts.mjs');
  await render(plots, comparison, overview);
  put('snapshot.json', JSON.stringify(overview, null, 2) + '\n');
  csv('trades.csv', trades);
  csv('decisions.csv', tests);
  csv('alternatives.csv', counterfactuals);
  csv('experiments.csv', daily);
  csv('all-runs.csv', allRuns);
}
