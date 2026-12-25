import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import { runSingleChallengeAttempt } from '../../lib/prop-firm-rules.mjs';

const DATA_PATH = join(process.cwd(), 'research/xau-2026-swarm/data/mt5_2026_full_bars.json');
const OUT_PATH = join(process.cwd(), 'research/xau-2026-swarm/results/shift_scalp_ftm10k_2026.json');

console.log('Loading 2026 full MT5 XAUUSD bars...');
const raw = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
function unpack(col) {
  const n = col.time.length;
  const out = new Array(n);
  const tv = col.tick_volume || col.volume;
  const sp = col.spread;
  for (let i = 0; i < n; i++) {
    out[i] = {
      time: col.time[i],
      open: col.open[i],
      high: col.high[i],
      low: col.low[i],
      close: col.close[i],
      tick_volume: tv ? tv[i] : 1,
      spread: sp ? sp[i] : 0
    };
  }
  return out;
}
const minutes = unpack(raw['1m']);
const frames = { '5m': unpack(raw['5m']), '1h': unpack(raw['1h']), '4h': unpack(raw['4h']), '1D': unpack(raw['1D']) };
const days = frames['1D'];
const asOf = minutes[minutes.length - 1].time + 60;
const point = 0.01;
const tickSize = 0.01;

const context = prepareGoldChampionContext(frames, days, asOf);
const sigInput = { minutes, frames, days };

const jan2026 = Date.UTC(2026, 0, 1) / 1000;
const startJanIdx = minutes.findIndex((b) => b.time >= jan2026);
console.log(`Loaded ${minutes.length.toLocaleString()} M1 bars | 2026 starts at idx=${startJanIdx} (${new Date(minutes[startJanIdx].time * 1000).toISOString().slice(0, 10)}) -> ${new Date(minutes.at(-1).time * 1000).toISOString().slice(0, 10)}`);

// Generate signals for Strategy #6, #4, #5
const sigs6 = generateGoldChampionSignals(sigInput, { mode: 'shift-scalp', context, point, tickSize, asOf })
  .signals.map((s) => ({ ...s, strategy: 'champion-shift-scalp' }));
const sigs4 = generateGoldChampionSignals(sigInput, { mode: 'sprint30', context, point, tickSize, asOf })
  .signals.map((s) => ({ ...s, strategy: 'champion-sprint30' }));
const sigs5 = generateGoldChampionSignals(sigInput, { mode: 'apex6r', context, point, tickSize, asOf })
  .signals.map((s) => ({ ...s, strategy: 'champion-apex6r' }));

const sigs6_2026 = sigs6.filter((s) => s.confirmedAt >= jan2026);
const byEng = {};
for (const s of sigs6_2026) byEng[s.engine] = (byEng[s.engine] || 0) + 1;
console.log(`\n=== JS PRODUCTION SIGNAL PARITY (2026) ===`);
console.log(`Strategy #6 Dynamic Shift-Scalper signals in 2026: ${sigs6_2026.length} | By engine:`, byEng);
console.log(`Strategy #4 Sprint-30 signals in 2026: ${sigs4.filter((s) => s.confirmedAt >= jan2026).length}`);
console.log(`Strategy #5 Apex 6R signals in 2026: ${sigs5.filter((s) => s.confirmedAt >= jan2026).length}`);

function statsOf(arr) {
  if (!arr.length) return { count: 0, avg: null, med: null, min: null, max: null, p75: null };
  const s = [...arr].sort((a, b) => a - b);
  const avg = Number((s.reduce((a, b) => a + b, 0) / s.length).toFixed(1));
  const mid = Math.floor(s.length / 2);
  const med = s.length % 2 ? s[mid] : Number(((s[mid - 1] + s[mid]) / 2).toFixed(1));
  const p75 = s[Math.min(s.length - 1, Math.floor(s.length * 0.75))];
  return { count: s.length, avg, med, min: s[0], max: s[s.length - 1], p75 };
}

// 36 evenly spaced rolling starts from Jan 1, 2026 to Oct 1, 2026 (so every attempt has >= 82 days of runway!)
const oct1 = Date.UTC(2026, 9, 1) / 1000;
const endStartIdx = minutes.findIndex((b) => b.time >= oct1);
const ROLL_N = 36;
const rollStarts = [];
for (let k = 0; k < ROLL_N; k++) {
  rollStarts.push(Math.round(startJanIdx + ((endStartIdx - startJanIdx) * k) / (ROLL_N - 1)));
}

function evalRolling(label, signals, cfgOverride) {
  const s1Days = [], s2Days = [], totalPassDays = [], payout1Days = [];
  let passS1 = 0, passFull = 0, gotPayout = 0, breachEval = 0, breachFunded = 0, inProg = 0;
  let totalPayoutsSum = 0;
  let passUnder30 = 0, payoutUnder30 = 0, payoutUnder45 = 0, payoutUnder60 = 0;
  const peakDailyArr = [], peakMaxArr = [];
  const runs = [];

  for (const idx of rollStarts) {
    const startT = minutes[idx].time;
    const cfg = {
      presetId: 'ftm_2step_plus',
      accountSize: 10000,
      phase: 'phase1',
      ...cfgOverride
    };
    const res = runSingleChallengeAttempt({
      minutes,
      signals,
      startIdx: idx,
      config: cfg,
      point,
      tickSize
    });

    const p1 = res.phases.phase1;
    const p2 = res.phases.phase2;
    const dS1 = p1?.status === 'passed' && p1.endTime ? Math.max(1, Math.round((p1.endTime - startT) / 86400)) : null;
    const dS2 = p2?.status === 'passed' && p2.endTime && p1?.endTime ? Math.max(1, Math.round((p2.endTime - p1.endTime) / 86400)) : null;

    if (res.passedPhase1) {
      passS1++;
      if (dS1 !== null) s1Days.push(dS1);
    }
    if (res.passedFull) {
      passFull++;
      if (dS2 !== null) s2Days.push(dS2);
      if (res.calendarDaysToPass !== null) {
        totalPassDays.push(res.calendarDaysToPass);
        if (res.calendarDaysToPass <= 30) passUnder30++;
      }
    }
    if (res.firstPayoutDays !== null) {
      gotPayout++;
      payout1Days.push(res.firstPayoutDays);
      if (res.firstPayoutDays <= 30) payoutUnder30++;
      if (res.firstPayoutDays <= 45) payoutUnder45++;
      if (res.firstPayoutDays <= 60) payoutUnder60++;
    }
    if (res.verdict === 'BREACHED_DAILY' || res.verdict === 'BREACHED_MAX') breachEval++;
    else if (res.verdict === 'PASSED_FUNDED_THEN_BREACHED') breachFunded++;
    else if (!res.passedFull) inProg++;

    totalPayoutsSum += res.totalPayoutsUsd || 0;
    const pkD = Math.max(p1?.peakDailyDdPct || 0, p2?.peakDailyDdPct || 0, res.phases.funded?.peakDailyDdPct || 0);
    const pkM = Math.max(p1?.peakMaxDdPct || 0, p2?.peakMaxDdPct || 0, res.phases.funded?.peakMaxDdPct || 0);
    peakDailyArr.push(pkD);
    peakMaxArr.push(pkM);

    runs.push({
      startDate: new Date(startT * 1000).toISOString().slice(0, 10),
      verdict: res.verdict,
      dS1,
      dS2,
      daysToPassBoth: res.calendarDaysToPass,
      firstPayoutDays: res.firstPayoutDays,
      payoutsCount: res.payoutsCount,
      totalPayoutsUsd: res.totalPayoutsUsd,
      trades: res.totalTrades,
      winRatePct: res.winRatePct,
      peakDailyDdPct: Number(pkD.toFixed(2)),
      peakMaxDdPct: Number(pkM.toFixed(2))
    });
  }

  return {
    label,
    attempts: ROLL_N,
    passS1,
    passS1Pct: Number(((passS1 / ROLL_N) * 100).toFixed(1)),
    passFull,
    passFullPct: Number(((passFull / ROLL_N) * 100).toFixed(1)),
    passUnder30,
    passUnder30Pct: Number(((passUnder30 / ROLL_N) * 100).toFixed(1)),
    gotPayout,
    gotPayoutPct: Number(((gotPayout / ROLL_N) * 100).toFixed(1)),
    payoutUnder30Pct: Number(((payoutUnder30 / ROLL_N) * 100).toFixed(1)),
    payoutUnder45Pct: Number(((payoutUnder45 / ROLL_N) * 100).toFixed(1)),
    payoutUnder60Pct: Number(((payoutUnder60 / ROLL_N) * 100).toFixed(1)),
    breachEval,
    breachEvalPct: Number(((breachEval / ROLL_N) * 100).toFixed(1)),
    breachFunded,
    inProg,
    s1Days: statsOf(s1Days),
    s2Days: statsOf(s2Days),
    totalPassDays: statsOf(totalPassDays),
    payout1Days: statsOf(payout1Days),
    avgTotalPayoutsUsd: Number((totalPayoutsSum / ROLL_N).toFixed(0)),
    maxPeakDailyDdPct: Number(Math.max(...peakDailyArr).toFixed(2)),
    maxPeakMaxDdPct: Number(Math.max(...peakMaxArr).toFixed(2)),
    runs
  };
}

// Monthly 1st-of-month breakdown for Strategy #6 (Jan–Nov 2026)
function evalMonthly(signals, cfgOverride) {
  const out = [];
  for (let m = 0; m < 12; m++) {
    const t0 = Date.UTC(2026, m, 1) / 1000;
    const idx = minutes.findIndex((b) => b.time >= t0);
    if (idx < 0) continue;
    const startT = minutes[idx].time;
    const res = runSingleChallengeAttempt({
      minutes,
      signals,
      startIdx: idx,
      config: { presetId: 'ftm_2step_plus', accountSize: 10000, phase: 'phase1', ...cfgOverride },
      point,
      tickSize
    });
    const p1 = res.phases.phase1;
    const p2 = res.phases.phase2;
    const dS1 = p1?.status === 'passed' && p1.endTime ? Math.max(1, Math.round((p1.endTime - startT) / 86400)) : null;
    const dS2 = p2?.status === 'passed' && p2.endTime && p1?.endTime ? Math.max(1, Math.round((p2.endTime - p1.endTime) / 86400)) : null;
    out.push({
      month: `2026-${String(m + 1).padStart(2, '0')}`,
      startDate: new Date(startT * 1000).toISOString().slice(0, 10),
      verdict: res.verdict,
      dS1,
      dS2,
      daysToPassBoth: res.calendarDaysToPass,
      firstPayoutDays: res.firstPayoutDays,
      payoutsCount: res.payoutsCount,
      totalPayoutsUsd: res.totalPayoutsUsd,
      winRatePct: res.winRatePct,
      peakDailyDdPct: Number(Math.max(p1?.peakDailyDdPct || 0, p2?.peakDailyDdPct || 0).toFixed(2)),
      peakMaxDdPct: Number(Math.max(p1?.peakMaxDdPct || 0, p2?.peakMaxDdPct || 0).toFixed(2))
    });
  }
  return out;
}

const configs = [
  {
    key: 'shift_auto_20_135',
    label: 'Strategy #6 Dynamic Shift-Scalper · Auto-Fit (2.0% Eval / 1.35% Funded)',
    signals: sigs6,
    cfg: { strategy: 'champion-shift-scalp', sizingMode: 'dynamic_prop', evalRiskPct: 2.0, fundedRiskPct: 1.35 }
  },
  {
    key: 'shift_auto_15_100',
    label: 'Strategy #6 Dynamic Shift-Scalper · Auto-Fit Safe (1.5% Eval / 1.0% Funded)',
    signals: sigs6,
    cfg: { strategy: 'champion-shift-scalp', sizingMode: 'dynamic_prop', evalRiskPct: 1.5, fundedRiskPct: 1.0 }
  },
  {
    key: 'shift_fixed_020',
    label: 'Strategy #6 Dynamic Shift-Scalper · Fixed 0.20 Lot',
    signals: sigs6,
    cfg: { strategy: 'champion-shift-scalp', sizingMode: 'fixed', lotSize: 0.20 }
  },
  {
    key: 'sprint30_auto_20_135',
    label: 'Strategy #4 Sprint-30 Prop Turbo · Auto-Fit (2.0% Eval / 1.35% Funded)',
    signals: sigs4,
    cfg: { strategy: 'champion-sprint30', sizingMode: 'dynamic_prop', evalRiskPct: 2.0, fundedRiskPct: 1.35 }
  },
  {
    key: 'apex6r_auto_20_135',
    label: 'Strategy #5 Apex 6R R-Ladder · Auto-Fit (2.0% Eval / 1.35% Funded)',
    signals: sigs5,
    cfg: { strategy: 'champion-apex6r', sizingMode: 'dynamic_prop', evalRiskPct: 2.0, fundedRiskPct: 1.35 }
  }
];

const results = {};
console.log('\n=== FTM 2-STEP PLUS $10,000 — 36 ROLLING STARTS (JAN 1 -> OCT 1, 2026) ===');
for (const c of configs) {
  const r = evalRolling(c.label, c.signals, c.cfg);
  results[c.key] = r;
  console.log(`\n[${c.label}]`);
  console.log(`  Pass S1: ${r.passS1}/${r.attempts} (${r.passS1Pct}%) | Pass Both S1+S2: ${r.passFull}/${r.attempts} (${r.passFullPct}%) | <=30d Pass: ${r.passUnder30Pct}%`);
  console.log(`  Got 1st Payout: ${r.gotPayout}/${r.attempts} (${r.gotPayoutPct}%) | Eval Breach: ${r.breachEval}/${r.attempts} (${r.breachEvalPct}%) | Funded Breach: ${r.breachFunded}/${r.attempts}`);
  console.log(`  Step 1 Days   : avg ${r.s1Days.avg}d | med ${r.s1Days.med}d | range ${r.s1Days.min}–${r.s1Days.max}d`);
  console.log(`  Step 2 Days   : avg ${r.s2Days.avg}d | med ${r.s2Days.med}d | range ${r.s2Days.min}–${r.s2Days.max}d`);
  console.log(`  Pass Both S1+2: avg ${r.totalPassDays.avg}d | med ${r.totalPassDays.med}d | range ${r.totalPassDays.min}–${r.totalPassDays.max}d`);
  console.log(`  1st Payout Day: avg ${r.payout1Days.avg}d | med ${r.payout1Days.med}d | range ${r.payout1Days.min}–${r.payout1Days.max}d`);
  console.log(`  Avg Total Payouts (through Dec 2026): $${r.avgTotalPayoutsUsd} | Max Peak Daily DD: ${r.maxPeakDailyDdPct}% | Max Peak Overall DD: ${r.maxPeakMaxDdPct}%`);
}

const monthlyShift = evalMonthly(sigs6, { strategy: 'champion-shift-scalp', sizingMode: 'dynamic_prop', evalRiskPct: 2.0, fundedRiskPct: 1.35 });
console.log('\n=== STRATEGY #6 MONTHLY START BREAKDOWN (FTM $10K · AUTO-FIT 2.0% / 1.35%) ===');
for (const m of monthlyShift) {
  console.log(`  ${m.month} (${m.startDate}): ${m.verdict.padEnd(26)} | S1=${String(m.dS1 ?? '—').padStart(3)}d | S2=${String(m.dS2 ?? '—').padStart(3)}d | Pass=${String(m.daysToPassBoth ?? '—').padStart(3)}d | Pay1=${String(m.firstPayoutDays ?? '—').padStart(3)}d | Payouts=${m.payoutsCount} ($${m.totalPayoutsUsd}) | WR=${m.winRatePct}% | PkDD=${m.peakDailyDdPct}%/${m.peakMaxDdPct}%`);
}

writeFileSync(OUT_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), sigs6_2026_count: sigs6_2026.length, sigs6_by_engine: byEng, rolling: results, monthlyShift }, null, 2));
console.log(`\nSaved full benchmark to ${OUT_PATH}`);
