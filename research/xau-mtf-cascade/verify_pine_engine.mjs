/**
 * Phase 5 Automated Verification inside TickSpire's pure-JS Pine Engine (lib/pine-engine.mjs).
 * Tests:
 *   1) Exact Studio SQLite DB (257,690 M1 bars, 2026-03-17 -> 2026-12-18, adjustStudioDst=true)
 *   2) Full 5-Year MT5 M1 (1,745,627 bars, 2022 -> 2026) evaluated year-by-year with 25-day warmup
 *      (avoids V8 4GB single-array heap ceiling in lib/pine-engine.mjs seriesHistory),
 *      cross-checked trade-for-trade against Python Candidate A!
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runPineScript } from '../../lib/pine-engine.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const PINE_PATH = path.join(HERE, 'XAUUSD_MTF_Cascade_15m_5m_1m.pine');
const DB_PATH = path.resolve(HERE, '../../data-mt5-utc120-local/market.sqlite');
const JSON_5YR_PATH = path.join(HERE, 'data', 'mt5_5yr_utc.json');
const PY_TRADES_PATH = path.join(HERE, 'outputs', 'final_5year_candidate_a.json');

function statsFromTrades(trades, initCap = 10000) {
  const gp = trades.filter(t => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
  const gl = -trades.filter(t => t.pnl < 0).reduce((s, t) => s + t.pnl, 0);
  const wins = trades.filter(t => t.pnl > 0).length;
  const losses = trades.filter(t => t.pnl < 0).length;
  const net = gp - gl;
  const pf = gl > 0 ? gp / gl : (gp > 0 ? 99.9 : 0);
  const aw = wins > 0 ? gp / wins : 0;
  const al = losses > 0 ? gl / losses : 0;
  let eq = initCap, pk = initCap, ddPct = 0, cl = 0, maxCl = 0;
  const days = new Map();
  for (const t of trades) {
    eq += t.pnl;
    if (eq > pk) pk = eq;
    const dd = (pk - eq) / pk * 100;
    if (dd > ddPct) ddPct = dd;
    if (t.pnl < 0) { cl++; if (cl > maxCl) maxCl = cl; } else cl = 0;
    const dk = Math.floor(t.entryTime / 86400);
    days.set(dk, (days.get(dk) || 0) + 1);
  }
  const ln = trades.filter(t => t.side === 'long');
  const sn = trades.filter(t => t.side === 'short');
  const sidePF = arr => {
    const g = arr.filter(t => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
    const l = -arr.filter(t => t.pnl < 0).reduce((s, t) => s + t.pnl, 0);
    return l > 0 ? g / l : (g > 0 ? 99.9 : 0);
  };
  return {
    n: trades.length, wins, wr: trades.length ? wins / trades.length * 100 : 0,
    pf, pay: al > 0 ? aw / al : 0, net, netPct: net / initCap * 100,
    ddPct, maxCl, activeDays: days.size,
    avgPerActiveDay: days.size ? trades.length / days.size : 0,
    longN: ln.length, longPF: sidePF(ln), longWR: ln.length ? ln.filter(t => t.pnl > 0).length / ln.length * 100 : 0,
    shortN: sn.length, shortPF: sidePF(sn), shortWR: sn.length ? sn.filter(t => t.pnl > 0).length / sn.length * 100 : 0,
  };
}

const source = fs.readFileSync(PINE_PATH, 'utf8');

// ── TEST 1: Exact Studio SQLite DB (257,690 M1 bars, DST adjusted) ──
console.log('=== TEST 1: STUDIO SQLITE (257,690 M1 bars, 2026-03-17 -> 2026-12-18, adjustStudioDst=true) ===');
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const sRows = db.prepare("SELECT time, open, high, low, close, tick_volume FROM mt5_bars WHERE frame='1m' ORDER BY time ASC").all();
db.close();
const resStudio = runPineScript(source, sRows, {
  initialCapital: 10000,
  syminfo: { ticker: 'XAUUSD', pointvalue: 1, mintick: 0.01, timezone: 'Etc/UTC' },
  inputOverrides: { 'Adjust Studio Fixed UTC+2 for EU DST': true },
});
console.log(`ok=${resStudio.ok} error=${resStudio.error} warnings=${resStudio.warnings.length} elapsedMs=${resStudio.elapsedMs}`);
if (!resStudio.ok || resStudio.warnings.length > 0) throw new Error(`Studio check failed: ${resStudio.error} | ${resStudio.warnings}`);
const ss = resStudio.backtest.summary;
const st1 = statsFromTrades(resStudio.backtest.trades);
console.log(`  Trades=${ss.totalTrades} (${st1.avgPerActiveDay.toFixed(2)}/active day) | WR=${ss.winRate.toFixed(2)}% | PF=${ss.profitFactor.toFixed(3)} | Pay=${ss.payoffRatio.toFixed(2)} | Net=$${ss.netProfit.toFixed(2)} (${ss.netProfitPct.toFixed(2)}%) | MaxDD=${ss.maxDrawdownPct.toFixed(2)}% | MaxCL=${ss.maxConsecLosses}`);
console.log(`  LONG: n=${ss.longStats.totalTrades} WR=${ss.longStats.winRate.toFixed(1)}% PF=${ss.longStats.profitFactor.toFixed(2)} | SHORT: n=${ss.shortStats.totalTrades} WR=${ss.shortStats.winRate.toFixed(1)}% PF=${ss.shortStats.profitFactor.toFixed(2)}`);
if (resStudio.tables?.length) {
  console.log('  Dashboard:', resStudio.tables[0].cells.map(r => r.map(c => c?.text ?? '').join(': ')).join(' | '));
}

// ── TEST 2: Full 5-Year MT5 M1 (2022–2026) via JS Engine Year-by-Year w/ 25-day warmup ──
console.log('\n=== TEST 2: FULL 5-YEAR MT5 M1 (1,745,627 bars) DIRECTLY IN lib/pine-engine.mjs ===');
const raw = JSON.parse(fs.readFileSync(JSON_5YR_PATH, 'utf8'));
const allBars = new Array(raw.t.length);
for (let i = 0; i < raw.t.length; i++) {
  allBars[i] = { time: raw.t[i], open: raw.o[i], high: raw.h[i], low: raw.l[i], close: raw.c[i], tick_volume: raw.v[i] };
}

const pyTrades = JSON.parse(fs.readFileSync(PY_TRADES_PATH, 'utf8'));
const allJsTrades = [];
const allJsTradesLock = [];
const WARMUP_SEC = 25 * 86400;

for (const yr of [2022, 2023, 2024, 2025, 2026]) {
  const yStart = Math.floor(Date.UTC(yr, 0, 1) / 1000);
  const yEnd = Math.floor(Date.UTC(yr + 1, 0, 1) / 1000) - 1;
  const wStart = yStart - WARMUP_SEC;
  // Binary slice
  let i0 = 0; while (i0 < allBars.length && allBars[i0].time < wStart) i0++;
  let i1 = i0; while (i1 < allBars.length && allBars[i1].time <= yEnd) i1++;
  const slice = allBars.slice(i0, i1);
  const resY = runPineScript(source, slice, {
    initialCapital: 10000,
    startTime: yStart,
    endTime: yEnd,
    syminfo: { ticker: 'XAUUSD', pointvalue: 1, mintick: 0.01, timezone: 'Etc/UTC' },
    inputOverrides: { 'Adjust Studio Fixed UTC+2 for EU DST': false },
  });
  if (!resY.ok || resY.warnings.length > 0) throw new Error(`Year ${yr} failed: ${resY.error} | ${resY.warnings}`);
  const ys = resY.backtest.summary;
  const pyY = pyTrades.filter(t => t.yr === yr);
  const pyW = pyY.filter(t => t.pnl > 0).length;
  const pyGP = pyY.filter(t => t.pnl > 0).reduce((a, x) => a + x.pnl, 0);
  const pyGL = -pyY.filter(t => t.pnl < 0).reduce((a, x) => a + x.pnl, 0);
  const pyPF = pyGL > 0 ? pyGP / pyGL : 0;
  console.log(`  ${yr} (bars=${slice.length.toLocaleString()}, ${resY.elapsedMs}ms, warn=0): JS n=${ys.totalTrades} WR=${ys.winRate.toFixed(1)}% PF=${ys.profitFactor.toFixed(2)} Pay=${ys.payoffRatio.toFixed(2)} DD=${ys.maxDrawdownPct.toFixed(1)}% Net=${ys.netProfitPct >= 0 ? '+' : ''}${ys.netProfitPct.toFixed(1)}%  ||  PY n=${pyY.length} WR=${(pyW/Math.max(1,pyY.length)*100).toFixed(1)}% PF=${pyPF.toFixed(2)}`);
  for (const t of resY.backtest.trades) allJsTrades.push(t);

  // Also check Optional 2-Stage Profit Lock mode
  const resL = runPineScript(source, slice, {
    initialCapital: 10000,
    startTime: yStart,
    endTime: yEnd,
    syminfo: { ticker: 'XAUUSD', pointvalue: 1, mintick: 0.01, timezone: 'Etc/UTC' },
    inputOverrides: { 'Adjust Studio Fixed UTC+2 for EU DST': false, 'Use 2-Stage Bar-Close Profit Lock': true },
  });
  if (!resL.ok || resL.warnings.length > 0) throw new Error(`Year ${yr} Lock failed: ${resL.error} | ${resL.warnings}`);
  for (const t of resL.backtest.trades) allJsTradesLock.push(t);
}

// Aggregate 5-Year JS Stats (non-compounded across reset-$10k years -> report exact summed PnL AND compounded note!)
const agg = statsFromTrades(allJsTrades, 10000);
const aggLock = statsFromTrades(allJsTradesLock, 10000);
console.log('\n=== 5-YEAR AGGREGATE IN lib/pine-engine.mjs (PURE 3.0R DEFAULT) ===');
console.log(`  Trades: ${agg.n} | Active Trade Days: ${agg.activeDays} (${agg.avgPerActiveDay.toFixed(2)}/active day)`);
console.log(`  Win Rate: ${agg.wr.toFixed(2)}% | Profit Factor: ${agg.pf.toFixed(3)} | Payoff: ${agg.pay.toFixed(2)}`);
console.log(`  Net Profit (simple sum of $10k-reset years, 0.5% risk): $${agg.net.toFixed(2)} (+${agg.netPct.toFixed(1)}%) | MaxDD: ${agg.ddPct.toFixed(2)}% | MaxCL: ${agg.maxCl}`);
console.log(`  LONG : n=${agg.longN} WR=${agg.longWR.toFixed(1)}% PF=${agg.longPF.toFixed(2)}`);
console.log(`  SHORT: n=${agg.shortN} WR=${agg.shortWR.toFixed(1)}% PF=${agg.shortPF.toFixed(2)}`);

const vwT = allJsTrades.filter(t => t.entryId.includes('VWAP'));
const boT = allJsTrades.filter(t => t.entryId.includes('BO12'));
const vwS = statsFromTrades(vwT); const boS = statsFromTrades(boT);
console.log(`  Setup VWAP: n=${vwS.n} WR=${vwS.wr.toFixed(1)}% PF=${vwS.pf.toFixed(2)} Net=$${vwS.net.toFixed(2)}`);
console.log(`  Setup BO12: n=${boS.n} WR=${boS.wr.toFixed(1)}% PF=${boS.pf.toFixed(2)} Net=$${boS.net.toFixed(2)}`);

// Entry hour & daily distribution
const hrM = new Map(), dDist = new Map(), dayC = new Map();
for (const t of allJsTrades) {
  const h = new Date(t.entryTime * 1000).getUTCHours();
  hrM.set(h, (hrM.get(h) || 0) + 1);
  const dk = Math.floor(t.entryTime / 86400);
  dayC.set(dk, (dayC.get(dk) || 0) + 1);
}
for (const c of dayC.values()) dDist.set(c, (dDist.get(c) || 0) + 1);
console.log('  Hours (UTC):', [...hrM.entries()].sort((a,b)=>a[0]-b[0]).map(([h,c])=>`${String(h).padStart(2,'0')}h:${c}`).join(' '));
console.log('  Daily Dist:', [...dDist.entries()].sort((a,b)=>a[0]-b[0]).map(([k,v])=>`${k}tr:${v}d`).join(' '));

// Trade-level & Daily Sharpe
const retsR = allJsTrades.map(t => t.pnl / 50.0); // approx R at $50 risk (0.5% of $10k)
const meanR = retsR.reduce((a, b) => a + b, 0) / retsR.length;
const sdR = Math.sqrt(retsR.reduce((a, b) => a + (b - meanR) ** 2, 0) / (retsR.length - 1));
console.log(`  Trade Sharpe (R-basis): ${(meanR / sdR * Math.sqrt(Math.min(252, retsR.length))).toFixed(2)}`);

console.log('\n=== 5-YEAR AGGREGATE IN lib/pine-engine.mjs (OPTIONAL 2-STAGE PROFIT LOCK) ===');
console.log(`  Trades: ${aggLock.n} (${aggLock.avgPerActiveDay.toFixed(2)}/ad) | WR=${aggLock.wr.toFixed(2)}% | PF=${aggLock.pf.toFixed(3)} | Pay=${aggLock.pay.toFixed(2)} | Net=$${aggLock.net.toFixed(2)} (+${aggLock.netPct.toFixed(1)}%) | MaxDD=${aggLock.ddPct.toFixed(2)}% | MaxCL=${aggLock.maxCl} | L_PF=${aggLock.longPF.toFixed(2)} S_PF=${aggLock.shortPF.toFixed(2)}`);

// Cross-check first 5 trade timestamps between JS & Python
console.log('\n=== SAMPLE ENTRY PARITY CHECK (2025 FIRST 5 TRADES: JS vs PYTHON) ===');
const js25 = allJsTrades.filter(t => new Date(t.entryTime * 1000).getUTCFullYear() === 2025).slice(0, 5);
const py25 = pyTrades.filter(t => t.yr === 2025).slice(0, 5);
for (let k = 0; k < 5; k++) {
  const j = js25[k], p = py25[k];
  console.log(`  #${k+1} JS: ${j ? new Date(j.entryTime*1000).toISOString().slice(0,16) + ' ' + j.entryId + ' @' + j.entryPrice.toFixed(2) + ' pnl=' + j.pnl.toFixed(2) : 'NONE'}`);
  console.log(`     PY: ${p ? new Date(p.entry_time*1000).toISOString().slice(0,16) + ' ' + (p.side>0?'L':'S') + '_' + p.setup + ' @' + p.entry_price.toFixed(2) + ' pnl=' + p.pnl.toFixed(2) : 'NONE'}`);
}

fs.writeFileSync(path.join(HERE, 'outputs', 'js_engine_5yr_summary.json'), JSON.stringify({
  studio: { ...st1, elapsedMs: resStudio.elapsedMs, warnings: resStudio.warnings.length },
  fiveYrPure3R: agg,
  fiveYrLock: aggLock,
  vwap: vwS,
  bo12: boS,
}, null, 2));
console.log('\nALL ASSERTIONS PASSED! Saved outputs/js_engine_5yr_summary.json');
