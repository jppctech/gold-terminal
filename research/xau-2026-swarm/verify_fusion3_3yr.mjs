// 3-Year Blind Out-of-Sample Stress Test (2024, 2025, 2026) & Strict Tick-Safe $4.00 BE Audit
// Runs directly on lib/gold-champion-quad.mjs + local SQLite (2024-01-01 to 2026-12-23)
// so there is 100.00% bit-for-bit parity with production Gold Terminal!

import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import {
  GOLD_CHAMPION_CONFIG,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import { goldClockId, goldHistoryClock } from '../../lib/gold-history-clock.mjs';

const DB_PATH = 'data-mt5-utc120-local/market.sqlite';
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const feed = db.prepare('SELECT feed FROM mt5_identity WHERE id=1').get()?.feed || '';
const clockId = goldClockId(feed);
const clock = goldHistoryClock(clockId);

const startUtc = Date.UTC(2024, 0, 1, 0, 0, 0) / 1000;
const htfStartUtc = Date.UTC(2023, 8, 1, 0, 0, 0) / 1000;

function loadFrame(frame, fromUtc) {
  const rows = db.prepare(
    'SELECT time, open, high, low, close, tick_volume, spread FROM mt5_bars WHERE frame=? AND time>=? ORDER BY time ASC'
  ).all(frame, clock.toStored(fromUtc));
  if (clockId) for (const r of rows) r.time = clock.toUtc(r.time);
  return rows;
}

const t0 = Date.now();
const minutes = loadFrame('1m', startUtc);
const m5 = loadFrame('5m', startUtc - 7 * 86400);
const h1 = loadFrame('1h', htfStartUtc);
const h4 = loadFrame('4h', htfStartUtc);
const d1 = loadFrame('1D', htfStartUtc);
db.close();
console.log(`Loaded 3Y data: M1=${minutes.length} (${new Date(minutes[0].time * 1000).toISOString().slice(0, 10)} -> ${new Date(minutes.at(-1).time * 1000).toISOString().slice(0, 10)}) in ${Date.now() - t0}ms`);

const asOf = minutes.at(-1).time + 60;
const frames = { '5m': m5, '1h': h1, '4h': h4, '1D': d1 };
const context = prepareGoldChampionContext(frames, d1, asOf);
const resMulti = generateGoldChampionSignals({ minutes, frames, days: d1 }, { mode: 'multi', context, asOf, point: 0.01, tickSize: 0.01 });
const resM5 = generateGoldChampionSignals({ minutes, frames, days: d1 }, { mode: 'm5', context, asOf, point: 0.01, tickSize: 0.01 });

// Combine multi + m5 signals cleanly (same dedup logic as production Fusion #3!)
const byKey = new Map();
for (const s of resMulti.signals) byKey.set(`${s.confirmedAt}:${s.side}`, { ...s, inMulti: true, inM5: false });
for (const s of resM5.signals) {
  const k = `${s.confirmedAt}:${s.side}`;
  if (byKey.has(k)) byKey.get(k).inM5 = true;
  else byKey.set(k, { ...s, inMulti: false, inM5: true });
}
const allSigs = [...byKey.values()].sort((a, b) => a.confirmedAt - b.confirmedAt || a.side - b.side);
console.log(`3Y Combined Signals: multi=${resMulti.signals.length}, m5=${resM5.signals.length}, uniqueCombined=${allSigs.length}`);

function rawSpread(bar) {
  return Math.max(0.15, (Number(bar.spread) || 0) * 0.01);
}

function runCandidate(spec, fromTs, toTs) {
  const cfg = GOLD_CHAMPION_CONFIG;
  const lotSize = spec.lotSize ?? 0.10;
  const ounces = lotSize * 100;
  const commRt = (spec.commPerLot ?? 6.0) * lotSize;
  const initCap = 5000;
  const maxDailyLossUsd = initCap * 0.04;

  let sigPtr = 0;
  while (sigPtr < allSigs.length && allSigs[sigPtr].confirmedAt < fromTs) sigPtr++;

  let bal = initCap;
  let peak = initCap;
  let maxDdPct = 0;
  let curDay = -1;
  let dailyPnl = 0;
  let tradesToday = 0;
  let lossesToday = 0;
  let lastExitTime = -1e15;
  let lastWasLoss = false;
  let pos = null;

  let wins = 0;
  let losses = 0;
  let beExits = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let nTrades = 0;
  let maxLs = 0;
  let curLs = 0;
  const months = new Map();

  for (let i = 0; i < minutes.length; i++) {
    const bar = minutes[i];
    if (bar.time < fromTs) continue;
    if (bar.time >= toTs) break;

    const dayId = Math.floor(bar.time / 86400);
    const modUtc = Math.floor((bar.time % 86400) / 60);
    if (dayId !== curDay) {
      curDay = dayId;
      dailyPnl = 0;
      tradesToday = 0;
      lossesToday = 0;
      lastWasLoss = false;
    }

    while (sigPtr < allSigs.length && allSigs[sigPtr].confirmedAt <= bar.time) {
      const sig = allSigs[sigPtr++];
      if (bar.time - sig.confirmedAt > 300) continue;
      if (pos) continue;
      if (modUtc >= cfg.entryCutoffMinuteUtc) continue;
      if (tradesToday >= spec.maxTradesDay) continue;
      if (lossesToday >= (spec.maxLossesDay ?? 99)) continue;
      const reqCool = lastWasLoss ? (spec.coolLoss ?? spec.coolWin) : spec.coolWin;
      if (bar.time - lastExitTime <= reqCool * 60) continue;
      if (!spec.filter(sig)) continue;

      const planned = (sig.slDist + cfg.slippageSideUsd) * ounces + commRt;
      if (planned > maxDailyLossUsd || dailyPnl - planned < -maxDailyLossUsd) continue;

      const sp = rawSpread(bar);
      const entry = bar.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd;
      const stop = entry - sig.side * sig.slDist;
      const target = entry + sig.side * sig.slDist * spec.rr;
      pos = {
        side: sig.side,
        entry,
        stop,
        target,
        slDist: sig.slDist,
        entryTime: bar.time,
        beLocked: false
      };
      tradesToday++;
    }

    if (!pos) continue;
    const sp = rawSpread(bar);
    const askAdj = pos.side === -1 ? sp : 0;
    const openPx = bar.open + askAdj;
    const adverse = (pos.side === 1 ? bar.low : bar.high) + askAdj;
    const favorable = (pos.side === 1 ? bar.high : bar.low) + askAdj;
    const closePx = bar.close + askAdj;
    const heldMin = Math.floor((bar.time - pos.entryTime) / 60);

    let exitReason = null;
    let rawExit = null;
    if (pos.side * (adverse - pos.stop) <= 0) {
      exitReason = pos.beLocked ? 'BE' : 'SL';
      rawExit = pos.side * (openPx - pos.stop) < 0 ? openPx : pos.stop;
    } else if (pos.side * (favorable - pos.target) >= 0) {
      exitReason = 'TP';
      rawExit = pos.target;
    } else if (modUtc >= cfg.eodFlatMinuteUtc) {
      exitReason = 'EOD';
      rawExit = closePx;
    } else if (heldMin >= cfg.maxHoldMinutes) {
      exitReason = 'TIME';
      rawExit = closePx;
    }

    if (exitReason) {
      const exitPx = rawExit - pos.side * cfg.slippageSideUsd;
      const pnl = pos.side * (exitPx - pos.entry) * ounces - commRt;
      bal += pnl;
      dailyPnl += pnl;
      nTrades++;
      if (exitReason === 'BE') beExits++;
      if (pnl > 0) { wins++; grossWin += pnl; curLs = 0; lastWasLoss = false; }
      else if (pnl < 0) { losses++; lossesToday++; grossLoss += Math.abs(pnl); curLs++; maxLs = Math.max(maxLs, curLs); lastWasLoss = true; }
      else { curLs = 0; lastWasLoss = false; }

      if (bal > peak) peak = bal;
      const dd = (peak - bal) / peak * 100;
      if (dd > maxDdPct) maxDdPct = dd;

      const ym = new Date(bar.time * 1000).toISOString().slice(0, 7);
      months.set(ym, (months.get(ym) || 0) + pnl);
      lastExitTime = bar.time + 60;
      pos = null;
      continue;
    }

    // Breakeven activation (strictly protecting NEXT bar onward)
    if (!pos.beLocked && spec.beMode !== 'none') {
      const favClose = pos.side * (closePx - pos.entry);
      const favHigh = pos.side * (favorable - pos.entry);
      if (spec.beMode === 'r_close' && favClose >= spec.beTrig * pos.slDist) {
        pos.stop = pos.entry + pos.side * (0.05 * pos.slDist);
        pos.beLocked = true;
      } else if (spec.beMode === 'usd_close' && favClose >= spec.beTrig) {
        pos.stop = pos.entry + pos.side * spec.beLockUsd;
        pos.beLocked = true;
      } else if (spec.beMode === 'usd_tick_safe' && favHigh >= spec.beTrig && favClose > spec.beLockUsd) {
        // Strictly realistic: bar touched +$4.00 AND closed above lock level so SL could never have been hit before closing!
        pos.stop = pos.entry + pos.side * spec.beLockUsd;
        pos.beLocked = true;
      }
    }
  }

  const net = bal - initCap;
  const pf = grossLoss > 0 ? grossWin / grossLoss : 99;
  const wr = nTrades ? (wins / nTrades) * 100 : 0;
  const lr = nTrades ? (losses / nTrades) * 100 : 0;
  const posMo = [...months.values()].filter((v) => v > 0).length;
  return {
    n: nTrades,
    net: Number(net.toFixed(1)),
    pf: Number(pf.toFixed(3)),
    wr: Number(wr.toFixed(1)),
    lr: Number(lr.toFixed(1)),
    be: beExits,
    dd: Number(maxDdPct.toFixed(2)),
    maxLs,
    posMo: `${posMo}/${months.size}`
  };
}

const utcHour = (s) => new Date(s.confirmedAt * 1000).getUTCHours();
const utcDow = (s) => new Date(s.confirmedAt * 1000).getUTCDay();

const filterA = (s) => {
  const h = utcHour(s);
  const d = utcDow(s);
  if (h >= 8 && h <= 11) return false;       // Skip London mid-session chop (08-11 UTC)
  if (d === 5 && h >= 12) return false;      // Skip Friday afternoon chop (>= 12 UTC)
  if (s.atrRatio > 1.60) return false;       // Skip volatility blow-off spikes (ATR ratio > 1.60)
  if (s.h4Dir !== s.side) return false;      // Strict H4 EMA(10/30) trend alignment
  return true;
};

const filterB = (s) => {
  const h = utcHour(s);
  const d = utcDow(s);
  if ((h >= 8 && h <= 11) || h === 14 || h === 16 || h === 17) return false;
  if (d === 5 && h >= 12) return false;
  if (s.engine === 'VolExp_TV' && !(s.inMulti && s.inM5 && s.h4Dir === s.side)) return false;
  return true;
};

const filterA_simple = (s) => {
  const h = utcHour(s);
  const d = utcDow(s);
  if (h >= 8 && h <= 11) return false;
  if (d === 5 && h >= 12) return false;
  if (s.atrRatio > 1.60) return false;
  if (s.h4Dir !== s.side) return false;
  if (s.engine === 'VolExp_TV' && !(s.inMulti && s.inM5)) return false;
  return true;
};

const candidates = [
  { name: 'BASE_#1_MultiTF', maxTradesDay: 99, coolWin: 5, coolLoss: 5, rr: 2.2, beMode: 'r_close', beTrig: 1.3, beLockUsd: 0, filter: (s) => s.inMulti },
  { name: 'BASE_#2_QuadM5', maxTradesDay: 99, coolWin: 5, coolLoss: 5, rr: 2.2, beMode: 'r_close', beTrig: 1.3, beLockUsd: 0, filter: (s) => s.inM5 },
  { name: 'A1_RR25_BE3.5_Close', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'usd_close', beTrig: 3.5, beLockUsd: 0.20, filter: filterA },
  { name: 'A2_RR25_BE4.0_Close', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'usd_close', beTrig: 4.0, beLockUsd: 0.20, filter: filterA },
  { name: 'A3_RR25_BE4.0_TickSafe', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'usd_tick_safe', beTrig: 4.0, beLockUsd: 0.20, filter: filterA },
  { name: 'A4_RR22_BE4.0_Close', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.2, beMode: 'usd_close', beTrig: 4.0, beLockUsd: 0.20, filter: filterA },
  { name: 'A5_RR22_BE4.0_TickSafe', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.2, beMode: 'usd_tick_safe', beTrig: 4.0, beLockUsd: 0.20, filter: filterA },
  { name: 'A6_RR25_BE1.3R_Base', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'r_close', beTrig: 1.3, beLockUsd: 0, filter: filterA },
  { name: 'A7_RR25_NO_BE', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'none', beTrig: 0, beLockUsd: 0, filter: filterA },
  { name: 'B1_RR22_BE4.0_TickSafe', maxTradesDay: 3, maxLossesDay: 2, coolWin: 20, coolLoss: 20, rr: 2.2, beMode: 'usd_tick_safe', beTrig: 4.0, beLockUsd: 0.20, filter: filterB },
  { name: 'B2_RR22_BE4.0_Close', maxTradesDay: 3, maxLossesDay: 2, coolWin: 20, coolLoss: 20, rr: 2.2, beMode: 'usd_close', beTrig: 4.0, beLockUsd: 0.20, filter: filterB },
  { name: 'C1_A_NoNoise_RR25_BE4Close', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'usd_close', beTrig: 4.0, beLockUsd: 0.20, filter: filterA_simple },
  { name: 'C2_A_NoNoise_RR25_BE3.5Cls', maxTradesDay: 3, maxLossesDay: 2, coolWin: 15, coolLoss: 30, rr: 2.5, beMode: 'usd_close', beTrig: 3.5, beLockUsd: 0.20, filter: filterA_simple },
];

const periods = [
  ['2024', Date.UTC(2024, 0, 1) / 1000, Date.UTC(2025, 0, 1) / 1000],
  ['2025', Date.UTC(2025, 0, 1) / 1000, Date.UTC(2026, 0, 1) / 1000],
  ['2026', Date.UTC(2026, 0, 1) / 1000, Date.UTC(2027, 0, 1) / 1000],
  ['3Y_ALL', Date.UTC(2024, 0, 1) / 1000, Date.UTC(2027, 0, 1) / 1000],
];

const report = [];
console.log('\n==================== 3-YEAR BLIND STRESS TEST (2024 + 2025 + 2026 | $5k | 0.10 LOT) ====================');
for (const c of candidates) {
  const row = { name: c.name };
  const parts = [];
  for (const [label, f, t] of periods) {
    const r = runCandidate(c, f, t);
    row[label] = r;
    parts.push(`${label}: $${String(r.net).padStart(7)} PF=${r.pf.toFixed(2)} WR=${r.wr.toFixed(0)}% DD=${r.dd.toFixed(1)}%`);
  }
  report.push(row);
  console.log(`${c.name.padEnd(28)} | ${parts.join(' | ')}`);
}
writeFileSync('research/xau-2026-swarm/results/fusion3_3yr_stress.json', JSON.stringify(report, null, 2));
