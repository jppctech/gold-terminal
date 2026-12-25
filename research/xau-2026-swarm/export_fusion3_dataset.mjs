// Export exact production signals from Strategy #1 ('multi') and Strategy #2 ('m5')
// using lib/gold-champion-quad.mjs on local MT5 SQLite (2025-07 to 2026-12-23)
// so forensic diagnostics & Google Colab GPU optimization have 100% bit-for-bit parity.

import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import {
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from '../../lib/gold-champion-quad.mjs';
import { goldClockId, goldHistoryClock } from '../../lib/gold-history-clock.mjs';

const DB_PATH = 'data-mt5-utc120-local/market.sqlite';
const OUT_BARS = 'research/xau-2026-swarm/data/fusion3_m1_2025_2026.bin.json';
const OUT_SIGS = 'research/xau-2026-swarm/data/fusion3_signals_2025_2026.json';

const t0 = Date.now();
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const feed = db.prepare('SELECT feed FROM mt5_identity WHERE id=1').get()?.feed || '';
const clockId = goldClockId(feed);
const clock = goldHistoryClock(clockId);
console.log(`Feed: ${feed} | clockId: ${clockId}`);

const startUtc = Date.UTC(2025, 6, 1, 0, 0, 0) / 1000; // 2025-07-01 (6 months 2025 + full 12 months 2026!)
const htfStartUtc = Date.UTC(2025, 0, 1, 0, 0, 0) / 1000;

function loadFrame(frame, fromUtc) {
  const rows = db.prepare(
    'SELECT time, open, high, low, close, tick_volume, spread FROM mt5_bars WHERE frame=? AND time>=? ORDER BY time ASC'
  ).all(frame, clock.toStored(fromUtc));
  if (clockId) {
    for (const r of rows) r.time = clock.toUtc(r.time);
  }
  return rows;
}

const minutes = loadFrame('1m', startUtc);
const m5 = loadFrame('5m', startUtc - 7 * 86400);
const h1 = loadFrame('1h', htfStartUtc);
const h4 = loadFrame('4h', htfStartUtc);
const d1 = loadFrame('1D', htfStartUtc);
db.close();

console.log(`Loaded M1=${minutes.length} M5=${m5.length} H1=${h1.length} H4=${h4.length} D1=${d1.length} in ${Date.now() - t0}ms`);
console.log(`M1 range: ${new Date(minutes[0].time * 1000).toISOString()} -> ${new Date(minutes.at(-1).time * 1000).toISOString()}`);

const asOf = minutes.at(-1).time + 60;
const frames = { '5m': m5, '1h': h1, '4h': h4, '1D': d1 };
const context = prepareGoldChampionContext(frames, d1, asOf);

const resMulti = generateGoldChampionSignals({ minutes, frames, days: d1 }, {
  mode: 'multi',
  context,
  asOf,
  point: 0.01,
  tickSize: 0.01
});
const resM5 = generateGoldChampionSignals({ minutes, frames, days: d1 }, {
  mode: 'm5',
  context,
  asOf,
  point: 0.01,
  tickSize: 0.01
});

console.log(`Signals generated: multi=${resMulti.signals.length}, m5=${resM5.signals.length}`);

// Build fast lookup from bar.time -> index in minutes
const m1IndexByTime = new Map();
for (let i = 0; i < minutes.length; i++) m1IndexByTime.set(minutes[i].time, i);

const m5IndexByTime = new Map();
for (let i = 0; i < m5.length; i++) m5IndexByTime.set(m5[i].time, i);

// Build sets for agreement detection (same confirmedAt and same side)
const multiKeyMap = new Map();
for (const s of resMulti.signals) multiKeyMap.set(`${s.confirmedAt}:${s.side}`, s);
const m5KeyMap = new Map();
for (const s of resM5.signals) m5KeyMap.set(`${s.confirmedAt}:${s.side}`, s);

function enrichSignal(sig, source) {
  const m1Idx = m1IndexByTime.get(sig.confirmedAt - 60);
  const m5Idx = m5IndexByTime.get(sig.tf === '5m' ? sig.time : Math.floor((sig.confirmedAt - 300) / 300) * 300);
  const dt = new Date(sig.confirmedAt * 1000);
  const utcHour = dt.getUTCHours();
  const utcMinute = dt.getUTCMinutes();
  const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat

  let vwapDistAtr = 0;
  let dayOpenDistAtr = 0;
  let prev15RangeAtr = 0;
  let prev10MoveAtr = 0;
  let barBodyRatio = 0;
  let barRangeAtr = 0;

  if (m1Idx !== undefined && m1Idx >= 20) {
    const vwap = resMulti.m1State.vwap[m1Idx];
    const dayOpen = resMulti.m1State.dayOpen[m1Idx];
    const atr = Math.max(sig.atr14 || 1, 0.5);
    if (Number.isFinite(vwap)) vwapDistAtr = Number(((sig.side * (sig.refClose - vwap)) / atr).toFixed(4));
    if (Number.isFinite(dayOpen)) dayOpenDistAtr = Number(((sig.side * (sig.refClose - dayOpen)) / atr).toFixed(4));

    let hi15 = -Infinity;
    let lo15 = Infinity;
    for (let k = m1Idx - 14; k <= m1Idx; k++) {
      if (minutes[k].high > hi15) hi15 = minutes[k].high;
      if (minutes[k].low < lo15) lo15 = minutes[k].low;
    }
    prev15RangeAtr = Number(((hi15 - lo15) / atr).toFixed(4));
    prev10MoveAtr = Number(((sig.side * (minutes[m1Idx].close - minutes[m1Idx - 10].open)) / atr).toFixed(4));

    const refBar = sig.tf === '5m' && m5Idx !== undefined ? m5[m5Idx] : minutes[m1Idx];
    const rng = Math.max(refBar.high - refBar.low, 1e-6);
    barBodyRatio = Number((Math.abs(refBar.close - refBar.open) / rng).toFixed(4));
    barRangeAtr = Number((rng / atr).toFixed(4));
  }

  const key = `${sig.confirmedAt}:${sig.side}`;
  const bothAgreed = multiKeyMap.has(key) && m5KeyMap.has(key);
  const alignedH4 = sig.h4Dir === sig.side ? 1 : (sig.h4Dir === -sig.side ? -1 : 0);
  const slToSpread = Number((sig.slDist / Math.max(sig.spreadUsd, 0.15)).toFixed(2));

  return {
    source,
    confirmedAt: sig.confirmedAt,
    signalTime: sig.time,
    side: sig.side,
    engine: sig.engine,
    tf: sig.tf,
    refClose: sig.refClose,
    slDist: sig.slDist,
    tpDist: sig.tpDist,
    spreadUsd: Number(sig.spreadUsd.toFixed(4)),
    atr14: Number((sig.atr14 || 0).toFixed(4)),
    atrRatio: Number((sig.atrRatio || 0).toFixed(4)),
    h1Dir: sig.h1Dir,
    h4Dir: sig.h4Dir,
    alignedH4,
    driftZ20: Number((sig.driftZ20 || 0).toFixed(4)),
    utcHour,
    utcMinute,
    dayOfWeek,
    bothAgreed,
    vwapDistAtr,
    dayOpenDistAtr,
    slToSpread,
    prev15RangeAtr,
    prev10MoveAtr,
    barBodyRatio,
    barRangeAtr
  };
}

const multiEnriched = resMulti.signals.map((s) => enrichSignal(s, 'multi'));
const m5Enriched = resM5.signals.map((s) => enrichSignal(s, 'm5'));

// Compact columnar M1 representation for ultra-fast Python/NumPy/PyTorch loading
const barsCol = {
  time: minutes.map((b) => b.time),
  open: minutes.map((b) => b.open),
  high: minutes.map((b) => b.high),
  low: minutes.map((b) => b.low),
  close: minutes.map((b) => b.close),
  spread: minutes.map((b) => Number(b.spread || 0))
};

writeFileSync(OUT_BARS, JSON.stringify(barsCol));
writeFileSync(OUT_SIGS, JSON.stringify({
  meta: {
    feed,
    clockId,
    m1Count: minutes.length,
    firstUtc: new Date(minutes[0].time * 1000).toISOString(),
    lastUtc: new Date(minutes.at(-1).time * 1000).toISOString()
  },
  multi: multiEnriched,
  m5: m5Enriched
}));

console.log(`Exported dataset in ${Date.now() - t0}ms -> ${OUT_SIGS}`);
