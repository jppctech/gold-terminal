import fs from 'node:fs';
import {
  GOLD_SHIFTSCALP_CONFIG,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import { round2, roundTick } from '../../lib/prop-firm-rules.mjs';

const raw = JSON.parse(fs.readFileSync('research/xau-2026-swarm/data/mt5_2026_full_bars.json', 'utf8'));
const unpack = (o) => o.time.map((t, i) => ({
  time: t, open: o.open[i], high: o.high[i], low: o.low[i], close: o.close[i],
  tick_volume: o.tick_volume[i], spread: o.spread[i]
}));
const minutes = unpack(raw['1m']);
const frames = { '5m': unpack(raw['5m']), '1h': unpack(raw['1h']), '4h': unpack(raw['4h']), '1D': unpack(raw['1D']) };
const days = frames['1D'];
const asOf = minutes.at(-1).time + 60;
const jan2026 = Date.UTC(2026, 0, 1) / 1000;
const ctx = prepareGoldChampionContext(frames, days, asOf);
const resShift = generateGoldChampionSignals(
  { minutes, frames, days },
  { mode: 'shift-scalp', context: ctx, point: 0.01, tickSize: 0.01, asOf }
);

function firstIdx(ts) {
  let lo = 0, hi = minutes.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (minutes[m].time < ts) lo = m + 1; else hi = m; }
  return lo;
}

function runSim(signals, cfg, startTs, sizingFn, maxLotCap = 50) {
  const sIdx = firstIdx(startTs);
  let ptr = 0; while (ptr < signals.length && signals[ptr].confirmedAt < startTs) ptr++;
  let bal = 1000, peak = 1000, maxDdPct = 0, minBal = 1000, blown = false, blownDate = null;
  let curDay = -1, dayL = 0, lastL = false, lastEx = -1e15, pos = null;
  let trades = 0, wins = 0, losses = 0, maxLot = 0, minLot = 999, bigWin = 0, bigLoss = 0;
  let winStreak = 0, lossStreak = 0, maxWinStreak = 0, maxLossStreak = 0;
  const monthlyBal = {};

  for (let i = sIdx; i < minutes.length; i++) {
    const b = minutes[i];
    const sp = Number.isFinite(b.spread) && b.spread > 0 ? Math.max(0.15, b.spread * 0.01) : 0.23;
    const d = Math.floor(b.time / 86400);
    const mod = Math.floor((b.time % 86400) / 60);
    if (d !== curDay) { curDay = d; dayL = 0; lastL = false; }

    while (ptr < signals.length && signals[ptr].confirmedAt <= b.time) {
      const sig = signals[ptr++];
      if (b.time - sig.confirmedAt > 300 || pos || blown) continue;
      if (mod >= cfg.entryCutoffMinuteUtc || dayL >= cfg.maxLossesPerDay) continue;
      if (b.time - lastEx <= (lastL ? cfg.cooldownLossMinutes : cfg.cooldownMinutes) * 60) continue;

      const ddPctNow = peak > 0 ? ((peak - bal) / peak) * 100 : 0;
      const lot = Math.min(maxLotCap, sizingFn(bal, sig.slDist, b.open, { winStreak, lossStreak, ddPctNow, peak }));
      if (lot < 0.01) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); break; }

      // Realistic 1:500 broker margin requirement
      const marginReq = (lot * 100 * b.open) / 500;
      if (bal < marginReq * 1.05) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); break; }

      const entry = roundTick(b.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd, 0.01);
      const stop = roundTick(entry - sig.side * sig.slDist, 0.01);
      const target = roundTick(entry + sig.side * (sig.rr || cfg.rr) * sig.slDist, 0.01);
      const stages = Array.isArray(sig.ladderStages) && sig.ladderStages.length
        ? sig.ladderStages.map(([tr, lr]) => ({ tr, lockStop: roundTick(entry + sig.side * lr * sig.slDist, 0.01) }))
        : null;
      pos = {
        side: sig.side,
        lot,
        comm: round2(6 * lot),
        entryTime: b.time,
        entry,
        slDist: sig.slDist,
        stop,
        target,
        stages,
        maxHold: sig.maxHoldMinutes || cfg.maxHoldMinutes
      };
      maxLot = Math.max(maxLot, lot);
      minLot = Math.min(minLot, lot);
    }
    if (blown) break;
    if (!pos) continue;

    const askAdj = pos.side === -1 ? sp : 0;
    const op = b.open + askAdj;
    const adv = (pos.side === 1 ? b.low : b.high) + askAdj;
    const fav = (pos.side === 1 ? b.high : b.low) + askAdj;
    const held = Math.floor((b.time - pos.entryTime) / 60);

    // Stop-out at 20% margin level (1:500 leverage)
    const worstEq = bal + pos.side * (adv - pos.entry) * (pos.lot * 100) - pos.comm;
    const marginReq = (pos.lot * 100 * pos.entry) / 500;
    if (worstEq <= marginReq * 0.20) {
      bal = Math.max(0, round2(worstEq));
      blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10);
      pos = null; break;
    }

    let ex = null, px = null;
    if (pos.side * (adv - pos.stop) <= 0) { ex = 'SL'; px = pos.side * (op - pos.stop) < 0 ? op : pos.stop; }
    else if (pos.side * (fav - pos.target) >= 0) { ex = 'TP'; px = pos.target; }
    else if (mod >= cfg.eodFlatMinuteUtc || held >= pos.maxHold) { ex = 'TIME'; px = b.close + askAdj; }

    if (ex) {
      const fill = roundTick(px - pos.side * cfg.slippageSideUsd, 0.01);
      const pnl = round2(pos.side * (fill - pos.entry) * (pos.lot * 100) - pos.comm);
      bal = round2(bal + pnl);
      trades++;
      if (pnl > 0) {
        wins++; winStreak++; lossStreak = 0;
        maxWinStreak = Math.max(maxWinStreak, winStreak);
        bigWin = Math.max(bigWin, pnl); lastL = false;
      } else if (pnl < 0) {
        losses++; dayL++; lossStreak++; winStreak = 0;
        maxLossStreak = Math.max(maxLossStreak, lossStreak);
        bigLoss = Math.min(bigLoss, pnl); lastL = true;
      } else {
        lastL = false;
      }
      peak = Math.max(peak, bal);
      minBal = Math.min(minBal, bal);
      maxDdPct = Math.max(maxDdPct, peak > 0 ? ((peak - bal) / peak) * 100 : 100);
      const ym = new Date((b.time + 60) * 1000).toISOString().slice(0, 7);
      monthlyBal[ym] = bal;
      if (bal <= 50) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); }
      lastEx = b.time + 60;
      pos = null;
    } else if (pos.stages) {
      const fc = pos.side === 1 ? (b.close - pos.entry) : (pos.entry - (b.close + askAdj));
      for (const st of pos.stages) {
        if (fc >= st.tr * pos.slDist && pos.side * (st.lockStop - pos.stop) > 0) pos.stop = st.lockStop;
      }
    }
  }
  return {
    bal, peak, minBal, maxDdPct, blown, blownDate, trades, wins, losses,
    wr: trades ? Number(((wins / trades) * 100).toFixed(1)) : 0,
    minLot, maxLot, bigWin, bigLoss, maxWinStreak, maxLossStreak, monthlyBal
  };
}

function lotForRisk(bal, sl, pct) {
  const budget = bal * (pct / 100);
  const perLot = (sl + 0.05) * 100 + 6;
  return Math.max(0.01, Math.floor((budget / perLot) * 100) / 100);
}

function show(label, sizingFn, maxLotCap = 50) {
  const r = runSim(resShift.signals, GOLD_SHIFTSCALP_CONFIG, jan2026, sizingFn, maxLotCap);
  let blownCount = 0;
  let minEnd10 = Infinity, medEnds = [];
  for (let m = 0; m < 10; m++) {
    const rm = runSim(resShift.signals, GOLD_SHIFTSCALP_CONFIG, Date.UTC(2026, m, 1) / 1000, sizingFn, maxLotCap);
    if (rm.blown) blownCount++;
    else {
      minEnd10 = Math.min(minEnd10, rm.bal);
      medEnds.push(rm.bal);
    }
  }
  const endTxt = r.blown ? `BLOWN (${r.blownDate})` : `$${Math.round(r.bal).toLocaleString('en-US')} (${(r.bal / 1000).toFixed(2)}x)`;
  console.log(
    `${label.padEnd(40)} | End: ${endTxt.padEnd(20)} | MinBal:$${Math.round(r.minBal).toString().padStart(4)} | MaxDD:-${r.maxDdPct.toFixed(1).padStart(4)}% | Lots:${r.minLot.toFixed(2)}-${r.maxLot.toFixed(2).padEnd(5)} | Blown(10m):${blownCount}/10`
  );
  return r;
}

console.log(`Strategy #6 Dynamic Shift-Scalper 2026 signals: ${resShift.signals.filter(s => s.confirmedAt >= jan2026).length}\n`);

console.log('=== 1. PROPORTIONAL LOT LADDERING ($1,000 START · 1:500 LEVERAGE · 20% STOP-OUT) ===');
for (const bl of [0.20, 0.15, 0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02]) {
  show(`Proportional ${bl.toFixed(2)}L per $1,000`, (bal) => Math.floor((bal / 1000) * bl * 100) / 100);
}

console.log('\n=== 2. ATR-NORMALIZED % RISK COMPOUNDING ($1,000 START) ===');
for (const rp of [2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20]) {
  show(`ATR Risk ${String(rp).padStart(2)}% per trade`, (bal, sl) => lotForRisk(bal, sl, rp));
}

console.log('\n=== 3. AGGRESSIVE DYNAMIC LOT LADDERING (WIN-STREAK BOOST + DD BRAKE) ===');
const rAggr1 = show('Ladder A: 6%->9%->12% (brake 3% @DD>18%)', (bal, sl, _, st) => {
  const pct = st.ddPctNow > 18 ? 3.0 : st.winStreak >= 2 ? 12.0 : st.winStreak === 1 ? 9.0 : 6.0;
  return lotForRisk(bal, sl, pct);
});
const rAggr2 = show('Ladder B: 8%->12%->15% (brake 4% @DD>22%)', (bal, sl, _, st) => {
  const pct = st.ddPctNow > 22 ? 4.0 : st.winStreak >= 2 ? 15.0 : st.winStreak === 1 ? 12.0 : 8.0;
  return lotForRisk(bal, sl, pct);
});
const rAggr3 = show('Ladder C: 10%->14%->18% (brake 4% @DD>25%)', (bal, sl, _, st) => {
  const pct = st.ddPctNow > 25 ? 4.0 : st.winStreak >= 2 ? 18.0 : st.winStreak === 1 ? 14.0 : 10.0;
  return lotForRisk(bal, sl, pct);
});
const rAggr4 = show('Ladder D: 5%->8%->10% (brake 2.5% @DD>15%)', (bal, sl, _, st) => {
  const pct = st.ddPctNow > 15 ? 2.5 : st.winStreak >= 2 ? 10.0 : st.winStreak === 1 ? 8.0 : 5.0;
  return lotForRisk(bal, sl, pct);
});
const rAggr5 = show('Ladder E (Flat 10% Risk, Cap 20L)', (bal, sl) => lotForRisk(bal, sl, 10.0), 20);
const rAggr6 = show('Ladder F (Flat 8% Risk, Cap 20L)', (bal, sl) => lotForRisk(bal, sl, 8.0), 20);

console.log('\n=== MONTHLY EQUITY CURVE FOR TOP SURVIVING LADDERS (2026) ===');
for (const [name, r] of [['Ladder D (5->8->10% + Brake)', rAggr4], ['Ladder A (6->9->12% + Brake)', rAggr1], ['Flat 8% ATR Risk', rAggr6], ['Flat 10% ATR Risk', rAggr5]]) {
  console.log(`\n${name}: End $${Math.round(r.bal).toLocaleString()} | Peak $${Math.round(r.peak).toLocaleString()} | Min $${Math.round(r.minBal)} | MaxDD -${r.maxDdPct.toFixed(1)}% | ${r.trades}T | WR ${r.wr}% | MaxW ${r.maxWinStreak} | MaxL ${r.maxLossStreak} | BigW +$${Math.round(r.bigWin)} | BigL -$${Math.round(Math.abs(r.bigLoss))}`);
  const row = Object.entries(r.monthlyBal).sort().map(([m, v]) => `${m.slice(5)}:$${Math.round(v)}`).join(' | ');
  console.log('  ' + row);
}
