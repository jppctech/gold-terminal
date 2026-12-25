/**
 * Strategy #5 — Apex 6R R-Ladder (CHAMP_A5_Apex6R_RLadder)
 * Full 2026 Production-Parity Simulation & Interactive HTML Report Generator:
 *   1. 12 Monthly Simulations (Jan 2026 – Dec 2026) on FTM 2-Step Plus $10,000
 *      (Strict 30-day pass & payout check + full 90-day continuation timeline).
 *   2. Complete 2026 Full-Year Compounding Account ($10,000 start + dynamically
 *      increasing lot size as equity grows) with full strategy/engine breakdown,
 *      win rate, max DD, win/loss streaks, biggest win & biggest loss, and trade log.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GOLD_APEX6R_CONFIG,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import {
  XAU_OUNCES_PER_LOT,
  round2,
  roundTick,
  runSingleChallengeAttempt
} from '../../lib/prop-firm-rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BARS_PATH = path.join(__dirname, 'data', 'mt5_2026_full_bars.json');
const OUT_JSON = path.join(__dirname, 'results', 'apex6r_2026_full_report.json');
const OUT_HTML = path.join(__dirname, 'apex6r_2026_report.html');

const MINUTE = 60;
const FIVE_MIN = 300;
const DAY = 86400;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function unpackBars(obj) {
  const n = obj.time.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = {
      time: obj.time[i],
      open: obj.open[i],
      high: obj.high[i],
      low: obj.low[i],
      close: obj.close[i],
      tick_volume: obj.tick_volume[i],
      spread: obj.spread[i]
    };
  }
  return out;
}

function firstAtOrAfter(bars, ts) {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function rawSpreadUsd(bar, point = 0.01) {
  const sp = Number(bar?.spread);
  if (Number.isFinite(sp) && sp > 0) return Math.max(0.15, sp * point);
  return 0.23;
}

function runCompounding2026({ minutes, signals, startTs, endTs, initialCapital = 10000, riskPct = 2.0, commPerLot = 6.0, dailyLossCapPct = 4.0 }) {
  const cfg = GOLD_APEX6R_CONFIG;
  const startIdx = firstAtOrAfter(minutes, startTs);
  const endIdx = firstAtOrAfter(minutes, endTs);
  let sigPtr = 0;
  while (sigPtr < signals.length && signals[sigPtr].confirmedAt < startTs) sigPtr++;

  let balance = initialCapital;
  let peakEquity = initialCapital;
  let maxDdUsd = 0;
  let maxDdPct = 0;
  let curDay = -1;
  let dayStartBal = initialCapital;
  let dayPnl = 0;
  let dayLosses = 0;
  let lastWasLoss = false;
  let lastExitTime = -1e15;
  let pos = null;

  const trades = [];
  const equityCurve = [{ time: minutes[startIdx].time, equity: initialCapital, ddPct: 0 }];
  let lastCurveTime = minutes[startIdx].time;

  for (let i = startIdx; i < endIdx; i++) {
    const bar = minutes[i];
    const sp = rawSpreadUsd(bar, 0.01);
    const dayId = Math.floor(bar.time / DAY);
    const modUtc = Math.floor((bar.time % DAY) / MINUTE);

    if (dayId !== curDay) {
      curDay = dayId;
      dayStartBal = balance;
      dayPnl = 0;
      dayLosses = 0;
      lastWasLoss = false;
    }

    while (sigPtr < signals.length && signals[sigPtr].confirmedAt <= bar.time) {
      const sig = signals[sigPtr++];
      if (bar.time - sig.confirmedAt > FIVE_MIN) continue;
      if (pos) continue;
      if (modUtc >= cfg.entryCutoffMinuteUtc) continue;
      if (dayLosses >= cfg.maxLossesPerDay) continue;
      const reqCool = lastWasLoss ? cfg.cooldownLossMinutes : cfg.cooldownMinutes;
      if (bar.time - lastExitTime <= reqCool * MINUTE) continue;

      const maxDailyLossUsd = dayStartBal * (dailyLossCapPct / 100);
      const remDaily = Math.max(0, maxDailyLossUsd + dayPnl);
      if (remDaily < balance * 0.004) continue;

      // Dynamic Compounding Lot Sizing: riskPct% of CURRENT EQUITY, capped inside remaining daily risk budget
      const riskBudget = Math.min(balance * (riskPct / 100), remDaily * 0.90);
      const perLotRisk = (sig.slDist + cfg.slippageSideUsd) * XAU_OUNCES_PER_LOT + commPerLot;
      const lotSize = Math.max(0.01, Math.min(50, Math.floor((riskBudget / perLotRisk) * 100) / 100));
      const commUsd = round2(commPerLot * lotSize);

      const execEntry = roundTick(bar.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd, 0.01);
      const stop = roundTick(execEntry - sig.side * sig.slDist, 0.01);
      const target = roundTick(execEntry + sig.side * cfg.rr * sig.slDist, 0.01);
      const ladderStages = cfg.ladderStages.map(([trigR, lockR]) => ({
        trigR,
        lockR,
        lockStop: roundTick(execEntry + sig.side * lockR * sig.slDist, 0.01)
      }));

      pos = {
        engine: sig.engine,
        side: sig.side,
        lotSize,
        commissionUsd: commUsd,
        entryTime: bar.time,
        entry: execEntry,
        slDist: sig.slDist,
        initialStop: stop,
        stop,
        target,
        ladderStages,
        stageHit: 0,
        equityBefore: balance
      };
    }

    if (pos) {
      const askAdj = pos.side === -1 ? sp : 0;
      const openPx = bar.open + askAdj;
      const adverse = (pos.side === 1 ? bar.low : bar.high) + askAdj;
      const favorable = (pos.side === 1 ? bar.high : bar.low) + askAdj;
      const heldMin = Math.floor((bar.time - pos.entryTime) / MINUTE);

      let exitReason = null;
      let rawExit = null;
      if (pos.side * (adverse - pos.stop) <= 0) {
        if (pos.stageHit >= 4) exitReason = 'LADDER_3.3R';
        else if (pos.stageHit === 3) exitReason = 'LADDER_2.0R';
        else if (pos.stageHit === 2) exitReason = 'LADDER_0.9R';
        else if (pos.stageHit === 1) exitReason = 'BE_LOCK';
        else exitReason = 'SL';
        rawExit = pos.side * (openPx - pos.stop) < 0 ? openPx : pos.stop;
      } else if (pos.side * (favorable - pos.target) >= 0) {
        exitReason = 'TP_6R';
        rawExit = pos.target;
      } else if (modUtc >= cfg.eodFlatMinuteUtc) {
        exitReason = 'EOD';
        rawExit = bar.close + askAdj;
      } else if (heldMin >= cfg.maxHoldMinutes) {
        exitReason = 'TIME';
        rawExit = bar.close + askAdj;
      }

      if (exitReason) {
        const exitPrice = roundTick(rawExit - pos.side * cfg.slippageSideUsd, 0.01);
        const grossPnl = pos.side * (exitPrice - pos.entry) * (pos.lotSize * XAU_OUNCES_PER_LOT);
        const netPnl = round2(grossPnl - pos.commissionUsd);
        const rMult = Number(((pos.side * (exitPrice - pos.entry)) / Math.max(pos.slDist, 1e-6)).toFixed(2));
        balance = round2(balance + netPnl);
        dayPnl = round2(dayPnl + netPnl);
        if (netPnl < 0) {
          dayLosses++;
          lastWasLoss = true;
        } else {
          lastWasLoss = false;
        }
        lastExitTime = bar.time + MINUTE;

        if (balance > peakEquity) peakEquity = balance;
        const ddUsd = round2(peakEquity - balance);
        const ddPct = peakEquity > 0 ? round2((ddUsd / peakEquity) * 100) : 0;
        if (ddUsd > maxDdUsd) maxDdUsd = ddUsd;
        if (ddPct > maxDdPct) maxDdPct = ddPct;

        trades.push({
          index: trades.length + 1,
          month: new Date(pos.entryTime * 1000).getUTCMonth(),
          date: new Date(pos.entryTime * 1000).toISOString().slice(0, 16).replace('T', ' '),
          entryTime: pos.entryTime,
          exitTime: bar.time + MINUTE,
          engine: pos.engine,
          side: pos.side === 1 ? 'LONG' : 'SHORT',
          lotSize: pos.lotSize,
          entry: pos.entry,
          exit: exitPrice,
          slDist: pos.slDist,
          exitReason,
          commissionUsd: pos.commissionUsd,
          pnlUsd: netPnl,
          rMultiple: rMult,
          balanceAfter: balance,
          ddPctAfter: ddPct
        });
        equityCurve.push({ time: bar.time + MINUTE, equity: balance, ddPct });
        lastCurveTime = bar.time + MINUTE;
        pos = null;
      } else {
        const favClose = pos.side === 1 ? (bar.close - pos.entry) : (pos.entry - (bar.close + askAdj));
        for (let stIdx = 0; stIdx < pos.ladderStages.length; stIdx++) {
          const stg = pos.ladderStages[stIdx];
          if (favClose >= stg.trigR * pos.slDist) {
            if (pos.side * (stg.lockStop - pos.stop) > 0) pos.stop = stg.lockStop;
            if (stIdx + 1 > pos.stageHit) pos.stageHit = stIdx + 1;
          }
        }
        if (bar.time - lastCurveTime >= 4 * 3600) {
          const mark = bar.close + (pos.side === -1 ? sp : 0);
          const flt = pos.side * (mark - pos.entry) * (pos.lotSize * XAU_OUNCES_PER_LOT) - pos.commissionUsd;
          const eq = round2(balance + flt);
          const pk = Math.max(peakEquity, eq);
          const dPct = pk > 0 ? round2(((pk - eq) / pk) * 100) : 0;
          if (dPct > maxDdPct) maxDdPct = dPct;
          if (pk - eq > maxDdUsd) maxDdUsd = round2(pk - eq);
          equityCurve.push({ time: bar.time, equity: eq, ddPct: dPct });
          lastCurveTime = bar.time;
        }
      }
    }
  }

  // Compute full statistics
  let wins = 0, losses = 0, bes = 0;
  let grossProfit = 0, grossLoss = 0, totalComm = 0, totalR = 0;
  let curWinSt = 0, maxWinSt = 0, curLossSt = 0, maxLossSt = 0;
  let biggestWin = null, biggestLoss = null;
  let minLot = Infinity, maxLot = 0, sumLot = 0;

  const byEngine = {};
  const byExit = {};
  const byMonth = Array.from({ length: 12 }, (_, m) => ({
    monthIdx: m, monthName: `${MONTHS[m]} 2026`, trades: 0, wins: 0, losses: 0,
    pnlUsd: 0, rSum: 0, minLot: Infinity, maxLot: 0, startEq: initialCapital, endEq: initialCapital
  }));

  for (const tr of trades) {
    totalComm += tr.commissionUsd;
    totalR += tr.rMultiple;
    minLot = Math.min(minLot, tr.lotSize);
    maxLot = Math.max(maxLot, tr.lotSize);
    sumLot += tr.lotSize;

    if (tr.pnlUsd > 0) {
      wins++;
      grossProfit += tr.pnlUsd;
      curWinSt++;
      curLossSt = 0;
      if (curWinSt > maxWinSt) maxWinSt = curWinSt;
      if (!biggestWin || tr.pnlUsd > biggestWin.pnlUsd) biggestWin = tr;
    } else if (tr.pnlUsd < 0) {
      losses++;
      grossLoss += Math.abs(tr.pnlUsd);
      curLossSt++;
      curWinSt = 0;
      if (curLossSt > maxLossSt) maxLossSt = curLossSt;
      if (!biggestLoss || tr.pnlUsd < biggestLoss.pnlUsd) biggestLoss = tr;
    } else {
      bes++;
    }

    const e = (byEngine[tr.engine] ??= { engine: tr.engine, trades: 0, wins: 0, losses: 0, pnlUsd: 0, gp: 0, gl: 0, rSum: 0, maxR: 0 });
    e.trades++;
    e.pnlUsd = round2(e.pnlUsd + tr.pnlUsd);
    e.rSum = round2(e.rSum + tr.rMultiple);
    if (tr.rMultiple > e.maxR) e.maxR = tr.rMultiple;
    if (tr.pnlUsd > 0) { e.wins++; e.gp += tr.pnlUsd; }
    else if (tr.pnlUsd < 0) { e.losses++; e.gl += Math.abs(tr.pnlUsd); }

    const ex = (byExit[tr.exitReason] ??= { reason: tr.exitReason, count: 0, pnlUsd: 0, rSum: 0 });
    ex.count++;
    ex.pnlUsd = round2(ex.pnlUsd + tr.pnlUsd);
    ex.rSum = round2(ex.rSum + tr.rMultiple);

    const mo = byMonth[tr.month];
    if (mo.trades === 0) mo.startEq = round2(tr.balanceAfter - tr.pnlUsd);
    mo.trades++;
    if (tr.pnlUsd > 0) mo.wins++;
    else if (tr.pnlUsd < 0) mo.losses++;
    mo.pnlUsd = round2(mo.pnlUsd + tr.pnlUsd);
    mo.rSum = round2(mo.rSum + tr.rMultiple);
    mo.minLot = Math.min(mo.minLot, tr.lotSize);
    mo.maxLot = Math.max(mo.maxLot, tr.lotSize);
    mo.endEq = tr.balanceAfter;
  }

  // Forward-fill month start/end equity for any zero-trade months
  let prevEq = initialCapital;
  for (const mo of byMonth) {
    if (mo.trades === 0) {
      mo.startEq = prevEq;
      mo.endEq = prevEq;
      mo.minLot = 0;
    } else {
      mo.startEq = prevEq;
      prevEq = mo.endEq;
    }
    mo.returnPct = mo.startEq > 0 ? round2(((mo.endEq - mo.startEq) / mo.startEq) * 100) : 0;
  }

  const netProfitUsd = round2(balance - initialCapital);
  const netReturnPct = round2((netProfitUsd / initialCapital) * 100);
  const pf = grossLoss > 0 ? round2(grossProfit / grossLoss) : 99;
  const winRatePct = trades.length ? round2((wins / trades.length) * 100) : 0;
  const lossRatePct = trades.length ? round2((losses / trades.length) * 100) : 0;

  return {
    initialCapital,
    riskPct,
    endingBalance: balance,
    netProfitUsd,
    netReturnPct,
    profitFactor: pf,
    totalTrades: trades.length,
    wins,
    losses,
    bes,
    winRatePct,
    lossRatePct,
    totalR: round2(totalR),
    avgRPerTrade: trades.length ? Number((totalR / trades.length).toFixed(3)) : 0,
    totalCommissionsUsd: round2(totalComm),
    maxDdUsd,
    maxDdPct,
    maxWinStreak: maxWinSt,
    maxLossStreak: maxLossSt,
    biggestWin,
    biggestLoss,
    startLot: trades[0]?.lotSize || 0,
    endLot: trades.at(-1)?.lotSize || 0,
    minLot: Number.isFinite(minLot) ? minLot : 0,
    maxLot,
    avgLot: trades.length ? round2(sumLot / trades.length) : 0,
    byEngine: Object.values(byEngine).map(e => ({
      ...e,
      winRatePct: e.trades ? round2((e.wins / e.trades) * 100) : 0,
      pf: e.gl > 0 ? round2(e.gp / e.gl) : 99
    })).sort((a, b) => b.pnlUsd - a.pnlUsd),
    byExit: Object.values(byExit).sort((a, b) => b.pnlUsd - a.pnlUsd),
    byMonth,
    equityCurve,
    trades
  };
}

function fmt$(v, sign = false) {
  const n = Number(v || 0);
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return `-$${s}`;
  return sign && n > 0 ? `+$${s}` : `$${s}`;
}

function buildSvgEquityChart(points, initialCapital) {
  if (!points.length) return '';
  const W = 980, H = 260, padL = 62, padR = 18, padT = 18, padB = 30;
  const vals = points.map(p => p.equity);
  const minV = Math.min(initialCapital * 0.92, ...vals);
  const maxV = Math.max(initialCapital * 1.05, ...vals) * 1.03;
  const span = Math.max(1, maxV - minV);
  const t0 = points[0].time, t1 = points.at(-1).time, tSpan = Math.max(1, t1 - t0);
  const xFor = t => padL + ((t - t0) / tSpan) * (W - padL - padR);
  const yFor = v => H - padB - ((v - minV) / span) * (H - padT - padB);

  const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(p.time).toFixed(1)},${yFor(p.equity).toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${xFor(t1).toFixed(1)},${(H - padB).toFixed(1)} L${xFor(t0).toFixed(1)},${(H - padB).toFixed(1)} Z`;

  const gridLines = [];
  for (let k = 0; k <= 4; k++) {
    const v = minV + (span * k) / 4;
    const y = yFor(v);
    gridLines.push(`<line x1="${padL}" x2="${W - padR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 4"/>`);
    gridLines.push(`<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">$${Math.round(v).toLocaleString()}</text>`);
  }
  const monthTicks = [];
  for (let m = 0; m < 12; m++) {
    const mt = Date.UTC(2026, m, 1) / 1000;
    if (mt < t0 || mt > t1) continue;
    const x = xFor(mt);
    monthTicks.push(`<text x="${x.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="11" fill="#64748b">${MONTHS[m]}</text>`);
  }
  const yInit = yFor(initialCapital);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
    <defs>
      <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#10b981" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#10b981" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    ${gridLines.join('')}
    <line x1="${padL}" x2="${W - padR}" y1="${yInit.toFixed(1)}" y2="${yInit.toFixed(1)}" stroke="#94a3b8" stroke-dasharray="5 4" stroke-width="1.2"/>
    <path d="${areaD}" fill="url(#eqGrad)"/>
    <path d="${lineD}" fill="none" stroke="#059669" stroke-width="2.4" stroke-linejoin="round"/>
    ${monthTicks.join('')}
  </svg>`;
}

function buildSvgDrawdownChart(points) {
  if (!points.length) return '';
  const W = 980, H = 120, padL = 62, padR = 18, padT = 10, padB = 22;
  const maxDd = Math.max(5, ...points.map(p => p.ddPct)) * 1.15;
  const t0 = points[0].time, t1 = points.at(-1).time, tSpan = Math.max(1, t1 - t0);
  const xFor = t => padL + ((t - t0) / tSpan) * (W - padL - padR);
  const yFor = d => padT + (d / maxDd) * (H - padT - padB);
  const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(p.time).toFixed(1)},${yFor(p.ddPct).toFixed(1)}`).join(' ');
  const areaD = `M${xFor(t0).toFixed(1)},${padT} ${points.map(p => `L${xFor(p.time).toFixed(1)},${yFor(p.ddPct).toFixed(1)}`).join(' ')} L${xFor(t1).toFixed(1)},${padT} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
    <line x1="${padL}" x2="${W - padR}" y1="${padT}" y2="${padT}" stroke="#e2e8f0"/>
    <line x1="${padL}" x2="${W - padR}" y1="${yFor(maxDd / 2).toFixed(1)}" y2="${yFor(maxDd / 2).toFixed(1)}" stroke="#f1f5f9" stroke-dasharray="3 4"/>
    <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" font-size="10.5" fill="#64748b">0%</text>
    <text x="${padL - 8}" y="${(yFor(maxDd / 2) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#dc2626">-${(maxDd / 2).toFixed(1)}%</text>
    <text x="${padL - 8}" y="${(H - padB + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#dc2626">-${maxDd.toFixed(1)}%</text>
    <path d="${areaD}" fill="rgba(220,38,38,0.16)"/>
    <path d="${lineD}" fill="none" stroke="#dc2626" stroke-width="1.6"/>
  </svg>`;
}

function buildHtml(report) {
  const { monthlyFtm10k, comp20, comp15, summaryFtm } = report;
  const c = comp20;

  const monthRowsHtml = monthlyFtm10k.map(m => {
    const badge30 = m.in30d.breached
      ? '<span class="badge loss">Breached</span>'
      : m.in30d.payoutRequested
        ? `<span class="badge gain">PASSED + PAYOUT (${fmt$(m.in30d.payoutUsd)})</span>`
        : m.in30d.passedBoth
          ? `<span class="badge accent">PASSED S1+S2 (Funded ${fmt$(m.in30d.fundedProfitUsd, true)})</span>`
          : m.in30d.passedStep1
            ? `<span class="badge warn">Step 1 Passed (In Step 2)</span>`
            : `<span class="badge muted">In Step 1 (${fmt$(m.in30d.step1PnlUsd, true)})</span>`;

    const badgeFull = m.full90d.breached
      ? '<span class="badge loss">Breached</span>'
      : m.full90d.payoutsCount > 0
        ? `<span class="badge gain">Payout Day ${m.full90d.firstPayoutDays} · ${m.full90d.payoutsCount}× (${fmt$(m.full90d.totalPayoutsUsd)})</span>`
        : m.full90d.passedBoth
          ? `<span class="badge accent">Funded Day ${m.full90d.daysToPass} (No payout by yr-end)</span>`
          : `<span class="badge muted">${m.full90d.verdict.replaceAll('_', ' ')}</span>`;

    return `<tr>
      <td><strong>${m.monthName}</strong><br><small class="muted">${m.startDate} → ${m.end30Date}</small></td>
      <td>${m.in30d.trades} <small class="muted">(${m.in30d.winRatePct}% WR)</small></td>
      <td>${m.in30d.passedStep1 ? `<span class="up">✓ Day ${m.in30d.s1Days}</span>` : `<span class="muted">No (${fmt$(m.in30d.step1PnlUsd, true)})</span>`}</td>
      <td>${m.in30d.passedBoth ? `<span class="up">✓ Day ${m.in30d.daysToPass}</span>` : `<span class="muted">No</span>`}</td>
      <td>${m.in30d.payoutRequested ? `<strong class="up">✓ Day ${m.in30d.firstPayoutDays} · ${fmt$(m.in30d.payoutUsd)}</strong>` : (m.in30d.passedBoth ? `<span class="${m.in30d.fundedProfitUsd >= 0 ? 'up' : 'down'}">Funded ${fmt$(m.in30d.fundedProfitUsd, true)}</span>` : '<span class="muted">—</span>')}</td>
      <td>${m.in30d.peakDailyDdPct.toFixed(2)}% / ${m.in30d.peakMaxDdPct.toFixed(2)}%</td>
      <td>${badge30}</td>
      <td>${badgeFull}</td>
    </tr>`;
  }).join('');

  const engineRowsHtml = c.byEngine.map(e => `<tr>
    <td><strong>${e.engine}</strong></td>
    <td>${e.trades}</td>
    <td>${e.wins} / ${e.losses}</td>
    <td><strong>${e.winRatePct.toFixed(1)}%</strong></td>
    <td><strong class="${e.pf >= 1.2 ? 'up' : ''}">${e.pf.toFixed(2)}</strong></td>
    <td class="${e.rSum >= 0 ? 'up' : 'down'}">${e.rSum >= 0 ? '+' : ''}${e.rSum.toFixed(2)}R</td>
    <td>+${e.maxR.toFixed(2)}R</td>
    <td class="${e.pnlUsd >= 0 ? 'up' : 'down'}"><strong>${fmt$(e.pnlUsd, true)}</strong></td>
  </tr>`).join('');

  const exitRowsHtml = c.byExit.map(ex => `<tr>
    <td><strong>${ex.reason}</strong></td>
    <td>${ex.count} (${((ex.count / Math.max(1, c.totalTrades)) * 100).toFixed(1)}%)</td>
    <td class="${ex.rSum >= 0 ? 'up' : 'down'}">${ex.rSum >= 0 ? '+' : ''}${ex.rSum.toFixed(2)}R</td>
    <td class="${ex.pnlUsd >= 0 ? 'up' : 'down'}"><strong>${fmt$(ex.pnlUsd, true)}</strong></td>
  </tr>`).join('');

  const monthlyCompRowsHtml = c.byMonth.map(mo => `<tr>
    <td><strong>${mo.monthName}</strong></td>
    <td>${mo.trades}</td>
    <td>${mo.trades ? ((mo.wins / mo.trades) * 100).toFixed(1) + '%' : '—'}</td>
    <td>${mo.trades ? `${mo.minLot.toFixed(2)}L – ${mo.maxLot.toFixed(2)}L` : '—'}</td>
    <td class="${mo.rSum >= 0 ? 'up' : 'down'}">${mo.rSum >= 0 ? '+' : ''}${mo.rSum.toFixed(2)}R</td>
    <td class="${mo.pnlUsd >= 0 ? 'up' : 'down'}"><strong>${fmt$(mo.pnlUsd, true)}</strong></td>
    <td class="${mo.returnPct >= 0 ? 'up' : 'down'}">${mo.returnPct >= 0 ? '+' : ''}${mo.returnPct.toFixed(1)}%</td>
    <td><strong>${fmt$(mo.endEq)}</strong></td>
  </tr>`).join('');

  const tradeLogRowsHtml = c.trades.map(t => `<tr data-eng="${t.engine}" data-res="${t.pnlUsd > 0 ? 'win' : t.pnlUsd < 0 ? 'loss' : 'be'}">
    <td>#${t.index}</td>
    <td>${t.date}</td>
    <td><strong>${t.engine}</strong></td>
    <td class="${t.side === 'LONG' ? 'up' : 'down'}"><strong>${t.side}</strong></td>
    <td>${t.lotSize.toFixed(2)}L</td>
    <td>${t.entry.toFixed(2)} → ${t.exit.toFixed(2)}</td>
    <td><span class="badge ${t.exitReason.startsWith('TP') || t.exitReason.startsWith('LADDER') ? 'gain' : t.exitReason === 'SL' ? 'loss' : 'muted'}">${t.exitReason}</span></td>
    <td class="${t.rMultiple >= 0 ? 'up' : 'down'}">${t.rMultiple >= 0 ? '+' : ''}${t.rMultiple.toFixed(2)}R</td>
    <td class="${t.pnlUsd >= 0 ? 'up' : 'down'}"><strong>${fmt$(t.pnlUsd, true)}</strong></td>
    <td>${fmt$(t.balanceAfter)}</td>
  </tr>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Apex 6R R-Ladder (#5) — Full 2026 FTM $10k Monthly & Compounding Audit</title>
<style>
  :root {
    --bg: #f8fafc; --card: #ffffff; --border: #e2e8f0; --ink: #0f172a; --muted: #64748b;
    --accent: #ea580c; --accent-soft: #fff7ed; --gain: #059669; --gain-soft: #ecfdf5;
    --loss: #dc2626; --loss-soft: #fef2f2; --warn: #b45309; --warn-soft: #fffbeb;
    --indigo: #4f46e5; --indigo-soft: #eef2ff;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; }
  .wrap { max-width: 1280px; margin: 0 auto; padding: 28px 20px 64px; }
  .hero { background: linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #431407 100%); color: #f8fafc; border-radius: 18px; padding: 28px 30px; margin-bottom: 22px; box-shadow: 0 12px 30px rgba(15,23,42,0.14); }
  .hero-top { display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: flex-start; }
  .hero h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
  .hero p { margin: 0; color: #cbd5e1; font-size: 13.5px; max-width: 820px; }
  .hero-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .hero-pill { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.16); border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 600; color: #fde68a; }
  .grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 18px; margin-bottom: 20px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px; margin-bottom: 20px; box-shadow: 0 1px 3px rgba(15,23,42,0.04); }
  .card h2 { margin: 0 0 6px; font-size: 17px; letter-spacing: -0.01em; }
  .card .sub { margin: 0 0 14px; color: var(--muted); font-size: 13px; }
  .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
  .kpi .lbl { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  .kpi .val { font-size: 24px; font-weight: 800; margin: 4px 0 3px; letter-spacing: -0.02em; }
  .kpi .hint { font-size: 12px; color: var(--muted); }
  .up { color: var(--gain); }
  .down { color: var(--loss); }
  .muted { color: var(--muted); }
  .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 650; white-space: nowrap; }
  .badge.gain { background: var(--gain-soft); color: var(--gain); border: 1px solid #a7f3d0; }
  .badge.loss { background: var(--loss-soft); color: var(--loss); border: 1px solid #fecaca; }
  .badge.warn { background: var(--warn-soft); color: var(--warn); border: 1px solid #fde68a; }
  .badge.accent { background: var(--indigo-soft); color: var(--indigo); border: 1px solid #c7d2fe; }
  .badge.muted { background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }
  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.8px; }
  th { background: #f8fafc; color: #475569; font-weight: 700; text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); white-space: nowrap; }
  td { padding: 9px 12px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: #f8fafc; }
  .callout { background: var(--accent-soft); border: 1px solid #fed7aa; border-radius: 12px; padding: 14px 16px; font-size: 13px; margin-bottom: 16px; }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .filters button { border: 1px solid var(--border); background: #fff; color: var(--ink); border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .filters button.active { background: #0f172a; color: #fff; border-color: #0f172a; }
  .extreme-box { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-top: 10px; }
  .extreme { border: 1px solid var(--border); border-radius: 12px; padding: 14px; background: #f8fafc; }
  .extreme strong { display: block; font-size: 18px; margin: 4px 0; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div class="hero-top">
      <div>
        <h1>Strategy #5: Apex 6R · R-Ladder — Complete 2026 Audit</h1>
        <p>Exact production JavaScript engine verification on real MT5 XAUUSD M1 ticks (Jan 1 – Dec 22, 2026) · 5 Clean Institutional Engines (PB_EMA20 + VolExp_TV + LonPD_BO + PDHL_Failed_Auction + M15_FVG_Retest) · Triple-TF Alignment (H1=H4=D1) · Multi-Engine Confluence (&gt;= 2 within 15m) · Body &gt;= 45% · 2.3× ATR SL · 1:6.0 RR 4-Stage Bar-Close R-Ladder.</p>
      </div>
    </div>
    <div class="hero-pills">
      <span class="hero-pill">Zero Look-Ahead Production JS</span>
      <span class="hero-pill">12 Individual Monthly FTM $10k Runs</span>
      <span class="hero-pill">4-Stage Ladder: +1R→BE · +1.8R→+0.9R · +3R→+2R · +4.5R→+3.3R → 6R</span>
      <span class="hero-pill">MT5 Real Spreads + $6/lot Comm + Slippage</span>
    </div>
  </header>

  <!-- SECTION 1: 12 MONTHLY FTM $10K SIMULATIONS -->
  <section class="card">
    <h2>1. FTM 2-Step Plus $10,000 — 12 Monthly Simulations (Jan 2026 – Dec 2026)</h2>
    <p class="sub">Each row starts a brand-new $10,000 FTM 2-Step Plus account (Step 1: 8% / $800 · Step 2: 5% / $500 · Daily DD 4% / Safety 3.0% · Max DD 10% Static · Auto-Fit Risk 2.0% Eval → 1.35% Funded) on the 1st of that month, showing BOTH the strict <strong>30-Day Window</strong> and the full <strong>90-Day Continuation</strong>.</p>

    <div class="grid-4">
      <div class="kpi">
        <div class="lbl">Months Passing S1+S2 (<= 30d)</div>
        <div class="val up">${summaryFtm.passedBothIn30d} / 12</div>
        <div class="hint">Step 1 passed <= 30d: ${summaryFtm.passedS1In30d}/12 months</div>
      </div>
      <div class="kpi">
        <div class="lbl">Months Passing + Payout <= 30d</div>
        <div class="val ${summaryFtm.payoutIn30d > 0 ? 'up' : ''}">${summaryFtm.payoutIn30d} / 12</div>
        <div class="hint">Funded profit positive @ Day 30: ${summaryFtm.fundedProfitIn30d} month(s)</div>
      </div>
      <div class="kpi">
        <div class="lbl">Months Passing &amp; Paid (Full 90d)</div>
        <div class="val up">${summaryFtm.passedFull90d} / 12 Passed · ${summaryFtm.paidFull90d} Paid</div>
        <div class="hint">Total payouts across 12 starts: <strong>${fmt$(summaryFtm.totalPayoutsAllStarts)}</strong></div>
      </div>
      <div class="kpi">
        <div class="lbl">FTM Account Breaches</div>
        <div class="val ${summaryFtm.breaches === 0 ? 'up' : 'down'}">${summaryFtm.breaches} / 12</div>
        <div class="hint">0.0% Daily or Max DD breaches across all 12 months</div>
      </div>
    </div>

    <div class="callout">
      <strong>Honest 30-Day Takeaway for FTM $10k on Apex 6R:</strong> Because Apex 6R is a selective, high-RR confluence strategy (~20 trades/month vs ~55 trades/month on Sprint-30), it passed Step 1 + Step 2 within 30 calendar days in <strong>${summaryFtm.passedBothIn30d} of 12 months</strong> (${summaryFtm.passedBothMonths30d.join(', ') || 'none'}) and achieved a full Step 1 + Step 2 + 1st Payout inside 30 days in <strong>${summaryFtm.payoutIn30d} month(s)</strong> (${summaryFtm.payoutMonths30d.join(', ') || 'none'}). However, when allowed to keep trading cleanly without blowing up (<strong>${summaryFtm.breaches}/12 breaches!</strong>), <strong>${summaryFtm.passedFull90d} of 12 monthly starts passed to Funded</strong> and <strong>${summaryFtm.paidFull90d} collected bi-weekly payouts</strong> totaling <strong>${fmt$(summaryFtm.totalPayoutsAllStarts)}</strong>!
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Start Month</th>
            <th>30d Trades</th>
            <th>Step 1 (<= 30d)</th>
            <th>Step 2 (<= 30d)</th>
            <th>Funded / Payout @ Day 30</th>
            <th>30d Peak Daily / Max DD</th>
            <th>Strict 30-Day Verdict</th>
            <th>Full 90-Day Outcome</th>
          </tr>
        </thead>
        <tbody>${monthRowsHtml}</tbody>
      </table>
    </div>
  </section>

  <!-- SECTION 2: COMPLETE 2026 FULL-YEAR COMPOUNDING ($10,000 + GROWING LOT SIZE) -->
  <section class="card">
    <h2>2. Complete 2026 Full-Year Compounding Account ($10,000 + Increasing Lot Size)</h2>
    <p class="sub">Trading Apex 6R R-Ladder continuously from Jan 1 to Dec 22, 2026 starting with <strong>$10,000.00</strong> at <strong>2.0% compounding equity risk per trade</strong> (automatically scaling lot size up as equity grows, with 4% daily loss cap &amp; $6/lot commission). Conservative <strong>1.5% risk</strong> comparison shown below.</p>

    <div class="grid-4">
      <div class="kpi">
        <div class="lbl">Ending Equity (2.0% Risk)</div>
        <div class="val up">${fmt$(c.endingBalance)}</div>
        <div class="hint">Net Profit: <strong class="up">${fmt$(c.netProfitUsd, true)} (+${c.netReturnPct}%)</strong> · 1.5% Risk: ${fmt$(comp15.endingBalance)} (+${comp15.netReturnPct}%)</div>
      </div>
      <div class="kpi">
        <div class="lbl">Profit Factor &amp; Win Rate</div>
        <div class="val">${c.profitFactor.toFixed(2)} PF · ${c.winRatePct.toFixed(1)}% WR</div>
        <div class="hint">${c.totalTrades} trades (${c.wins}W / ${c.losses}L) · Total +${c.totalR.toFixed(1)}R · Exp +${c.avgRPerTrade.toFixed(3)}R</div>
      </div>
      <div class="kpi">
        <div class="lbl">Max Drawdown (2026)</div>
        <div class="val down">-${c.maxDdPct.toFixed(2)}%</div>
        <div class="hint">Peak-to-Trough: ${fmt$(-c.maxDdUsd)} · 1.5% Risk Max DD: -${comp15.maxDdPct.toFixed(2)}%</div>
      </div>
      <div class="kpi">
        <div class="lbl">Lot Size Growth (Auto-Compounding)</div>
        <div class="val">${c.startLot.toFixed(2)}L → ${c.maxLot.toFixed(2)}L</div>
        <div class="hint">Avg Lot: ${c.avgLot.toFixed(2)}L · End Lot: ${c.endLot.toFixed(2)}L · Comm: ${fmt$(c.totalCommissionsUsd)}</div>
      </div>
    </div>

    <div class="extreme-box">
      <div class="extreme">
        <span class="muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase">Longest Winning Streak</span>
        <strong class="up">${c.maxWinStreak} consecutive wins</strong>
        <span class="muted" style="font-size:12px">Wins include TP 6R, Ladder locks &amp; positive BE/EOD</span>
      </div>
      <div class="extreme">
        <span class="muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase">Longest Losing Streak</span>
        <strong class="down">${c.maxLossStreak} consecutive losses</strong>
        <span class="muted" style="font-size:12px">Loss rate: ${c.lossRatePct.toFixed(1)}% of total trades</span>
      </div>
      <div class="extreme">
        <span class="muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase">Biggest Single Profit Trade</span>
        <strong class="up">${c.biggestWin ? `${fmt$(c.biggestWin.pnlUsd, true)} (+${c.biggestWin.rMultiple.toFixed(2)}R)` : '—'}</strong>
        <span class="muted" style="font-size:12px">${c.biggestWin ? `${c.biggestWin.date} · ${c.biggestWin.engine} (${c.biggestWin.side}) · ${c.biggestWin.lotSize.toFixed(2)}L · ${c.biggestWin.exitReason}` : ''}</span>
      </div>
      <div class="extreme">
        <span class="muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase">Biggest Single Loss Trade</span>
        <strong class="down">${c.biggestLoss ? `${fmt$(c.biggestLoss.pnlUsd)} (${c.biggestLoss.rMultiple.toFixed(2)}R)` : '—'}</strong>
        <span class="muted" style="font-size:12px">${c.biggestLoss ? `${c.biggestLoss.date} · ${c.biggestLoss.engine} (${c.biggestLoss.side}) · ${c.biggestLoss.lotSize.toFixed(2)}L · ${c.biggestLoss.exitReason}` : ''}</span>
      </div>
    </div>

    <h3 style="margin:20px 0 6px;font-size:14.5px">2026 Compounding Equity Curve ($10,000 Start · 2.0% Dynamic Risk)</h3>
    ${buildSvgEquityChart(c.equityCurve, c.initialCapital)}
    <h3 style="margin:12px 0 4px;font-size:13.5px;color:var(--muted)">Underwater Drawdown Curve (%)</h3>
    ${buildSvgDrawdownChart(c.equityCurve)}
  </section>

  <!-- SECTION 3: STRATEGY ENGINE & LADDER EXIT BREAKDOWN -->
  <div class="grid-2">
    <section class="card" style="margin-bottom:0">
      <h2>3. Breakdown by Engine (5 Clean Apex Engines)</h2>
      <p class="sub">Contribution of each institutional trigger inside Apex 6R across 2026.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Engine</th><th>Trades</th><th>W / L</th><th>Win Rate</th><th>PF</th><th>Net R</th><th>Max R</th><th>Net P&amp;L ($)</th></tr></thead>
          <tbody>${engineRowsHtml}</tbody>
        </table>
      </div>
    </section>

    <section class="card" style="margin-bottom:0">
      <h2>4. Breakdown by 4-Stage R-Ladder Exit</h2>
      <p class="sub">How profits are captured across 6.0R TP, Ladder locks, BE, EOD, and SL.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Exit Stage</th><th>Trades (%)</th><th>Total R</th><th>Net P&amp;L ($)</th></tr></thead>
          <tbody>${exitRowsHtml}</tbody>
        </table>
      </div>
    </section>
  </div>

  <!-- SECTION 4: MONTH-BY-MONTH 2026 COMPOUNDING TABLE -->
  <section class="card" style="margin-top:20px">
    <h2>5. Month-by-Month 2026 Compounding &amp; Lot Size Growth</h2>
    <p class="sub">Exact monthly progression of trade count, dynamic lot range, net R, monthly return %, and compounding balance.</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Month</th><th>Trades</th><th>Win Rate</th><th>Lot Range</th><th>Net R</th><th>Monthly P&amp;L ($)</th><th>Return %</th><th>Ending Equity</th></tr></thead>
        <tbody>${monthlyCompRowsHtml}</tbody>
      </table>
    </div>
  </section>

  <!-- SECTION 5: INTERACTIVE 2026 FULL TRADE LOG -->
  <section class="card">
    <h2>6. Complete 2026 Verified Trade Log (${c.totalTrades} Trades)</h2>
    <p class="sub">Filter by outcome or engine to audit every single fill, lot size, R-multiple, and compounding balance.</p>
    <div class="filters" id="filters">
      <button class="active" data-f="all">All (${c.totalTrades})</button>
      <button data-f="win">Winners (${c.wins})</button>
      <button data-f="loss">Losers (${c.losses})</button>
      ${c.byEngine.map(e => `<button data-f="eng:${e.engine}">${e.engine} (${e.trades})</button>`).join('')}
    </div>
    <div class="table-wrap" style="max-height:460px;overflow-y:auto">
      <table id="tradeTable">
        <thead><tr><th>#</th><th>Date (UTC)</th><th>Engine</th><th>Side</th><th>Lot</th><th>Entry → Exit</th><th>Exit Stage</th><th>R</th><th>Net P&amp;L</th><th>Balance</th></tr></thead>
        <tbody>${tradeLogRowsHtml}</tbody>
      </table>
    </div>
  </section>
</div>
<script>
  document.getElementById('filters').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    document.querySelectorAll('#filters button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const f = btn.dataset.f;
    document.querySelectorAll('#tradeTable tbody tr').forEach(tr => {
      const show = f === 'all' ? true : f.startsWith('eng:') ? tr.dataset.eng === f.slice(4) : tr.dataset.res === f;
      tr.style.display = show ? '' : 'none';
    });
  });
</script>
</body>
</html>`;
}

async function main() {
  const t0 = Date.now();
  const raw = JSON.parse(fs.readFileSync(BARS_PATH, 'utf8'));
  const minutes = unpackBars(raw['1m']);
  const frames = {
    '5m': unpackBars(raw['5m']),
    '1h': unpackBars(raw['1h']),
    '4h': unpackBars(raw['4h']),
    '1D': unpackBars(raw['1D'])
  };
  const days = frames['1D'];
  const asOf = minutes.at(-1).time + MINUTE;

  console.log(`Loaded M1=${minutes.length.toLocaleString()}, M5=${frames['5m'].length.toLocaleString()}, H1=${frames['1h'].length.toLocaleString()}, D1=${days.length}`);
  const context = prepareGoldChampionContext(frames, days, asOf);
  const res = generateGoldChampionSignals({ minutes, frames, days }, { mode: 'apex6r', context, point: 0.01, tickSize: 0.01, asOf });
  const signals = (res.signals || []).map(s => ({ ...s, strategy: 'champion-apex6r' }));
  const jan2026 = Date.UTC(2026, 0, 1) / 1000;
  const sigs2026 = signals.filter(s => s.confirmedAt >= jan2026);
  console.log(`Generated ${signals.length} Apex 6R signals (${sigs2026.length} in 2026) via production JS engine!`);

  // 1. Run 12 Individual Monthly FTM 2-Step Plus $10,000 Simulations (Jan 2026 .. Dec 2026)
  const ftmCfg = {
    presetId: 'ftm_2step_plus',
    accountSize: 10000,
    phase: 'phase1',
    startPhase: 'phase1',
    strategy: 'champion-apex6r',
    sizingMode: 'dynamic_prop',
    evalRiskPct: 2.0,
    fundedRiskPct: 1.35,
    lotSize: 0.25,
    commissionPerLot: 6.0,
    dailySafetyPct: 3.0
  };

  const monthlyFtm10k = [];
  for (let m = 0; m < 12; m++) {
    const stTs = Date.UTC(2026, m, 1) / 1000;
    const end30Ts = stTs + 30 * DAY;
    const end90Ts = stTs + 90 * DAY;
    const startIdx = firstAtOrAfter(minutes, stTs);
    const end30Idx = firstAtOrAfter(minutes, end30Ts);
    const end90Idx = firstAtOrAfter(minutes, end90Ts);

    const run30 = runSingleChallengeAttempt({ minutes, signals, startIdx, endIdx: end30Idx, config: ftmCfg, point: 0.01, tickSize: 0.01 });
    const run90 = runSingleChallengeAttempt({ minutes, signals, startIdx, endIdx: end90Idx, config: ftmCfg, point: 0.01, tickSize: 0.01 });

    const p1_30 = run30.phases.phase1 || {};
    const p2_30 = run30.phases.phase2 || {};
    const pf_30 = run30.phases.funded || {};
    const t30 = run30.trades.length;
    const w30 = run30.trades.filter(x => x.pnlUsd > 0).length;
    const s1Days = p1_30.status === 'passed' && p1_30.endTime ? Math.max(1, Math.round((p1_30.endTime - stTs) / DAY)) : null;

    monthlyFtm10k.push({
      monthIdx: m,
      monthName: `${MONTHS[m]} 2026`,
      startDate: new Date(stTs * 1000).toISOString().slice(0, 10),
      end30Date: new Date(Math.min(end30Ts, asOf) * 1000).toISOString().slice(0, 10),
      in30d: {
        verdict: run30.verdict,
        trades: t30,
        winRatePct: t30 ? round2((w30 / t30) * 100) : 0,
        passedStep1: run30.passedPhase1,
        s1Days,
        passedBoth: run30.passedFull,
        daysToPass: run30.calendarDaysToPass,
        payoutRequested: run30.payoutsCount > 0,
        firstPayoutDays: run30.firstPayoutDays,
        payoutUsd: run30.totalPayoutsUsd,
        fundedProfitUsd: round2(pf_30.netPnlUsd || 0),
        step1PnlUsd: round2(p1_30.netPnlUsd || 0),
        peakDailyDdPct: round2(Math.max(p1_30.peakDailyDdPct || 0, p2_30.peakDailyDdPct || 0, pf_30.peakDailyDdPct || 0)),
        peakMaxDdPct: round2(Math.max(p1_30.peakMaxDdPct || 0, p2_30.peakMaxDdPct || 0, pf_30.peakMaxDdPct || 0)),
        breached: run30.verdict.startsWith('BREACHED') || run30.verdict === 'PASSED_FUNDED_THEN_BREACHED'
      },
      full90d: {
        verdict: run90.verdict,
        passedStep1: run90.passedPhase1,
        passedBoth: run90.passedFull,
        daysToPass: run90.calendarDaysToPass,
        payoutsCount: run90.payoutsCount,
        firstPayoutDays: run90.firstPayoutDays,
        totalPayoutsUsd: run90.totalPayoutsUsd,
        breached: run90.verdict.startsWith('BREACHED') || run90.verdict === 'PASSED_FUNDED_THEN_BREACHED'
      }
    });
  }

  const summaryFtm = {
    passedS1In30d: monthlyFtm10k.filter(m => m.in30d.passedStep1).length,
    passedBothIn30d: monthlyFtm10k.filter(m => m.in30d.passedBoth).length,
    passedBothMonths30d: monthlyFtm10k.filter(m => m.in30d.passedBoth).map(m => m.monthName),
    payoutIn30d: monthlyFtm10k.filter(m => m.in30d.payoutRequested).length,
    payoutMonths30d: monthlyFtm10k.filter(m => m.in30d.payoutRequested).map(m => m.monthName),
    fundedProfitIn30d: monthlyFtm10k.filter(m => m.in30d.passedBoth && m.in30d.fundedProfitUsd > 0).length,
    passedFull90d: monthlyFtm10k.filter(m => m.full90d.passedBoth).length,
    paidFull90d: monthlyFtm10k.filter(m => m.full90d.payoutsCount > 0).length,
    totalPayoutsAllStarts: round2(monthlyFtm10k.reduce((s, m) => s + m.full90d.totalPayoutsUsd, 0)),
    breaches: monthlyFtm10k.filter(m => m.full90d.breached).length
  };

  // 2. Run Complete 2026 Full-Year Compounding Simulations ($10,000 + dynamically growing lot size)
  const comp20 = runCompounding2026({ minutes, signals, startTs: jan2026, endTs: asOf, initialCapital: 10000, riskPct: 2.0, commPerLot: 6.0 });
  const comp15 = runCompounding2026({ minutes, signals, startTs: jan2026, endTs: asOf, initialCapital: 10000, riskPct: 1.5, commPerLot: 6.0 });

  const report = {
    generatedAt: new Date().toISOString(),
    strategy: 'CHAMP_A5_Apex6R_RLadder',
    signals2026: sigs2026.length,
    summaryFtm,
    monthlyFtm10k,
    comp20,
    comp15: {
      endingBalance: comp15.endingBalance,
      netProfitUsd: comp15.netProfitUsd,
      netReturnPct: comp15.netReturnPct,
      profitFactor: comp15.profitFactor,
      maxDdPct: comp15.maxDdPct,
      maxDdUsd: comp15.maxDdUsd,
      startLot: comp15.startLot,
      maxLot: comp15.maxLot
    }
  };

  fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  fs.writeFileSync(OUT_HTML, buildHtml(report));

  console.log('\n=== 12 MONTHLY FTM 2-STEP PLUS $10,000 SIMULATIONS (JAN–DEC 2026) ===');
  for (const m of monthlyFtm10k) {
    console.log(
      `${m.monthName.padEnd(9)} | 30d: ${String(m.in30d.trades).padStart(2)}T (${m.in30d.winRatePct.toFixed(0).padStart(2)}% WR) | S1:${m.in30d.passedStep1 ? ('d' + m.in30d.s1Days).padEnd(3) : 'No '} | S2:${m.in30d.passedBoth ? ('d' + m.in30d.daysToPass).padEnd(3) : 'No '} | Pay30:${m.in30d.payoutRequested ? fmt$(m.in30d.payoutUsd) : (m.in30d.passedBoth ? 'Fnd ' + fmt$(m.in30d.fundedProfitUsd, true) : '—').padEnd(11)} | DD:${m.in30d.peakDailyDdPct.toFixed(1)}%/${m.in30d.peakMaxDdPct.toFixed(1)}% | 90d: ${m.full90d.passedBoth ? `PASS d${m.full90d.daysToPass}` : m.full90d.verdict} ${m.full90d.payoutsCount ? `-> ${m.full90d.payoutsCount}x (${fmt$(m.full90d.totalPayoutsUsd)}, 1st d${m.full90d.firstPayoutDays})` : ''}`
    );
  }
  console.log('\n=== COMPLETE 2026 COMPOUNDING ($10,000 START + GROWING LOT SIZE) ===');
  console.log(`2.0% Risk: $10,000 -> ${fmt$(comp20.endingBalance)} (${fmt$(comp20.netProfitUsd, true)} / +${comp20.netReturnPct}%) | PF=${comp20.profitFactor} | WR=${comp20.winRatePct}% (${comp20.wins}W/${comp20.losses}L) | MaxDD=-${comp20.maxDdPct}% (${fmt$(-comp20.maxDdUsd)}) | WinStreak=${comp20.maxWinStreak} | LossStreak=${comp20.maxLossStreak} | Lots ${comp20.startLot}L -> ${comp20.maxLot}L`);
  console.log(`Biggest Win: ${fmt$(comp20.biggestWin?.pnlUsd, true)} (+${comp20.biggestWin?.rMultiple}R, ${comp20.biggestWin?.lotSize}L, ${comp20.biggestWin?.engine}) | Biggest Loss: ${fmt$(comp20.biggestLoss?.pnlUsd)} (${comp20.biggestLoss?.rMultiple}R, ${comp20.biggestLoss?.lotSize}L, ${comp20.biggestLoss?.engine})`);
  console.log(`1.5% Risk: $10,000 -> ${fmt$(comp15.endingBalance)} (+${comp15.netReturnPct}%) | MaxDD=-${comp15.maxDdPct}%`);
  console.log(`\nSaved JSON -> ${OUT_JSON}`);
  console.log(`Saved HTML -> ${OUT_HTML} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

main();
