import fs from 'node:fs';
import {
  GOLD_APEX6R_CONFIG,
  GOLD_SPRINT30_CONFIG,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import { round2, roundTick } from '../../lib/prop-firm-rules.mjs';

const raw = JSON.parse(fs.readFileSync('research/xau-2026-swarm/data/mt5_2026_full_bars.json', 'utf8'));
const unpack = o => o.time.map((t, i) => ({
  time: t, open: o.open[i], high: o.high[i], low: o.low[i], close: o.close[i],
  tick_volume: o.tick_volume[i], spread: o.spread[i]
}));
const minutes = unpack(raw['1m']);
const frames = { '5m': unpack(raw['5m']), '1h': unpack(raw['1h']), '4h': unpack(raw['4h']), '1D': unpack(raw['1D']) };
const days = frames['1D'];
const asOf = minutes.at(-1).time + 60;
const jan2026 = Date.UTC(2026, 0, 1) / 1000;
const ctx = prepareGoldChampionContext(frames, days, asOf);
const resApex = generateGoldChampionSignals({ minutes, frames, days }, { mode: 'apex6r', context: ctx, point: 0.01, tickSize: 0.01, asOf });
const resSprint = generateGoldChampionSignals({ minutes, frames, days }, { mode: 'sprint30', context: ctx, point: 0.01, tickSize: 0.01, asOf });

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
      const lot = Math.min(maxLotCap, sizingFn(bal, sig.slDist, b.open));
      if (lot < 0.01) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); break; }
      // Check realistic 1:500 broker margin requirement
      const marginReq = (lot * 100 * b.open) / 500;
      if (bal < marginReq * 1.05) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); break; }
      const entry = roundTick(b.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd, 0.01);
      const stop = roundTick(entry - sig.side * sig.slDist, 0.01);
      const target = roundTick(entry + sig.side * (sig.rr || cfg.rr) * sig.slDist, 0.01);
      const stages = Array.isArray(sig.ladderStages)
        ? sig.ladderStages.map(([tr, lr]) => ({ tr, lockStop: roundTick(entry + sig.side * lr * sig.slDist, 0.01) }))
        : null;
      pos = { side: sig.side, lot, comm: round2(6 * lot), entryTime: b.time, entry, slDist: sig.slDist, stop, target, beUsd: sig.beTriggerUsd || 0, beLockUsd: sig.beLockUsd ?? 0.2, beLocked: false, stages };
      maxLot = Math.max(maxLot, lot); minLot = Math.min(minLot, lot);
    }
    if (blown) break;
    if (!pos) continue;

    const askAdj = pos.side === -1 ? sp : 0;
    const op = b.open + askAdj;
    const adv = (pos.side === 1 ? b.low : b.high) + askAdj;
    const fav = (pos.side === 1 ? b.high : b.low) + askAdj;
    const held = Math.floor((b.time - pos.entryTime) / 60);

    // Stop-out check at 20% margin level (1:500 leverage)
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
    else if (mod >= cfg.eodFlatMinuteUtc || held >= cfg.maxHoldMinutes) { ex = 'EOD'; px = b.close + askAdj; }

    if (ex) {
      const fill = roundTick(px - pos.side * cfg.slippageSideUsd, 0.01);
      const pnl = round2(pos.side * (fill - pos.entry) * (pos.lot * 100) - pos.comm);
      bal = round2(bal + pnl);
      trades++;
      if (pnl > 0) { wins++; bigWin = Math.max(bigWin, pnl); lastL = false; }
      else if (pnl < 0) { losses++; dayL++; bigLoss = Math.min(bigLoss, pnl); lastL = true; }
      else lastL = false;
      peak = Math.max(peak, bal); minBal = Math.min(minBal, bal);
      maxDdPct = Math.max(maxDdPct, peak > 0 ? ((peak - bal) / peak) * 100 : 100);
      if (bal <= 50) { blown = true; blownDate = new Date(b.time * 1000).toISOString().slice(0, 10); }
      lastEx = b.time + 60; pos = null;
    } else {
      const fc = pos.side === 1 ? (b.close - pos.entry) : (pos.entry - (b.close + askAdj));
      if (pos.stages) {
        for (const st of pos.stages) if (fc >= st.tr * pos.slDist && pos.side * (st.lockStop - pos.stop) > 0) pos.stop = st.lockStop;
      } else if (!pos.beLocked && pos.beUsd > 0 && fc >= pos.beUsd) {
        pos.stop = roundTick(pos.entry + pos.side * pos.beLockUsd, 0.01); pos.beLocked = true;
      }
    }
  }
  return { bal, minBal, maxDdPct, blown, blownDate, trades, wins, losses, minLot, maxLot, bigWin, bigLoss };
}

function show(label, signals, cfg, sizingFn) {
  const r = runSim(signals, cfg, jan2026, sizingFn);
  // Also check survival across 10 different starting months (Jan..Oct 2026)
  let blownCount = 0;
  for (let m = 0; m < 10; m++) {
    const rm = runSim(signals, cfg, Date.UTC(2026, m, 1) / 1000, sizingFn);
    if (rm.blown) blownCount++;
  }
  const endTxt = r.blown ? `BLOWN (${r.blownDate})` : `$${Math.round(r.bal).toLocaleString('en-US')}`;
  console.log(
    `${label.padEnd(34)} | End: ${endTxt.padEnd(18)} | MinBal:$${Math.round(r.minBal).toString().padStart(4)} | MaxDD:-${r.maxDdPct.toFixed(1).padStart(4)}% | Lots:${r.minLot.toFixed(2)}-${r.maxLot.toFixed(2).padEnd(5)} | Blown(10 starts):${blownCount}/10`
  );
}

console.log('=== APEX 6R (#5) | $1,000 DEPOSIT | 2026 FULL YEAR (1:500 LEVERAGE, REAL STOP-OUT) ===');
for (const bl of [0.20, 0.15, 0.10, 0.07, 0.05, 0.03, 0.02]) {
  show(`Proportional ${bl.toFixed(2)}L per $1,000`, resApex.signals, GOLD_APEX6R_CONFIG, (bal) => Math.floor((bal / 1000) * bl * 100) / 100);
}
console.log('--- APEX 6R (#5) | $1,000 DEPOSIT | ATR-NORMALIZED % RISK COMPOUNDING ---');
for (const rp of [2, 3, 4, 5, 6, 8, 10, 12, 15]) {
  show(`ATR Risk ${String(rp).padStart(2)}% per trade`, resApex.signals, GOLD_APEX6R_CONFIG, (bal, sl) => Math.floor(((bal * rp / 100) / ((sl + 0.05) * 100 + 6)) * 100) / 100);
}
console.log('\n=== SPRINT-30 (#4) | $1,000 DEPOSIT | 2026 FULL YEAR ===');
for (const bl of [0.20, 0.10, 0.05, 0.03]) {
  show(`Sprint30 Prop ${bl.toFixed(2)}L per $1k`, resSprint.signals, GOLD_SPRINT30_CONFIG, (bal) => Math.floor((bal / 1000) * bl * 100) / 100);
}
for (const rp of [3, 5, 8]) {
  show(`Sprint30 Risk ${String(rp).padStart(2)}% per trade`, resSprint.signals, GOLD_SPRINT30_CONFIG, (bal, sl) => Math.floor(((bal * rp / 100) / ((sl + 0.05) * 100 + 6)) * 100) / 100);
}
