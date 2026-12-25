// XAUUSD 2026 Certified Champion Strategies (Zero Look-Ahead)
//   1. `multi` (`CHAMP_C4_Quad_Online20D_RR22_BE13`):
//      M5 PB_EMA20 + M5 VolExp_TV + M5 LonPD_BO + M1 20-bar Sweep
//      with H1 EMA(20/50), H4 EMA(10/30), D1 Online-20D causal drift guard,
//      DayOpen + Daily VWAP institutional flow, 1:2.2 RR, bar-close BE @ +1.3R,
//      and hard 4% ($200) per-trade & daily loss circuit breaker at 0.10 lot.
//   2. `m5` (`Quad_Fusion · M5` — #1 Single-TF Champion):
//      All 4 orthogonal engines (PB_EMA20, VolExp_TV, LonPD_BO, M5 20-bar Liq_Sweep)
//      evaluated natively on closed M5 candles under identical H1/H4/Online-20D & risk rules.

import { firstAtOrAfter } from './chart-viewport.mjs';

const MINUTE = 60;
const FIVE_MIN = 300;
const FIFTEEN_MIN = 900;
const HOUR = 3600;
const FOUR_HOUR = 14400;
const DAY = 86400;

export const GOLD_CHAMPION_CONFIG = Object.freeze({
  rr: 2.2,
  beTriggerR: 1.3,
  beLockR: 0.05,
  slMinUsd: 2.5,
  slCapUsd: 10.5,
  slRawBCapUsd: 11.0,
  dzThresh: 0.08,
  spreadFloorUsd: 0.15,
  lotOunces: 10, // 0.10 lot = 10 oz => $1.00 move = $10.00 P&L
  initialCapital: 5000,
  maxDailyLossUsd: 200, // 4% of $5,000
  commissionRtUsd: 0.70,
  slippageSideUsd: 0.05,
  cooldownMinutes: 5,
  maxHoldMinutes: 420,
  entryCutoffMinuteUtc: 20 * 60 + 35, // 20:35 UTC
  eodFlatMinuteUtc: 20 * 60 + 45, // 20:45 UTC
  signalMaxHourUtc: 19, // 00:00–18:59 UTC
  entryBandFloorUsd: 0.35
});

// Certified Strategy #3 (`CHAMP_F3_Fusion_3T_RR25_BE4`):
// Combines Champion #1 (Multi-TF) + Quad Fusion (M5) with Colab GPU & 3-Year (2024–2026) proven rules:
//   - Max 3 trades/day & Max 2 losses/day combined across both strategies
//   - Skip London mid-session chop (08:00–11:59 UTC) & Friday afternoon (>= 12:00 UTC)
//   - Skip volatility blow-off spikes (M5 ATR14/ATR288 > 1.60)
//   - Strict H4 EMA(10/30) trend alignment (h4Dir === side)
//   - Adaptive anti-whiplash cooldown: 15 min after Win/BE, 30 min after Loss
//   - Fixed 1:2.5 RR + User's proven +$4.00 bar-close Breakeven Lock (SL -> Entry + $0.20)
export const GOLD_FUSION_CONFIG = Object.freeze({
  ...GOLD_CHAMPION_CONFIG,
  rr: 2.5,
  beTriggerR: null,
  beTriggerUsd: 4.0,
  beLockUsd: 0.20,
  maxTradesPerDay: 3,
  maxLossesPerDay: 2,
  cooldownMinutes: 15,
  cooldownLossMinutes: 30,
  atrRatioMax: 1.60,
  skipHoursStartUtc: 8,
  skipHoursEndUtc: 11,
  skipFridayFromHourUtc: 12
});

// Certified Strategy #4 (`CHAMP_S4_Sprint30_PropTurbo`):
// Colab GPU Round 3 #1 Winner (0.0% Eval & Funded Breaches across 36 rolling 2026 starts,
// 10.3d median Step 1+2 pass, 26.0d median Step 1+2+First Payout, bi-weekly payouts every 14d):
//   - Combined Champion #1 (Multi-TF) + Quad Fusion (M5)
//   - Skip London mid-session chop (08:00–11:59 UTC) + Strict H4 EMA(10/30) trend alignment
//   - Fast cooldown: 5m after Win/BE, 15m after Loss; max 3 losses/day
//   - Eval phase: 1:2.5 RR + +$4.00 bar-close BE -> Entry+$0.20
//   - Funded phase: 1:2.2 RR + Ladder Profit Lock (+$4.00 -> Entry+$0.20, +1.3R -> +0.65R)
//   - Designed for Auto-Fit Dynamic Prop Risk (2.0% Eval -> 1.35% Funded)
export const GOLD_SPRINT30_CONFIG = Object.freeze({
  ...GOLD_CHAMPION_CONFIG,
  rr: 2.5,
  fundedRr: 2.2,
  beTriggerR: null,
  beTriggerUsd: 4.0,
  beLockUsd: 0.20,
  fundedLadderTrigR: 1.3,
  fundedLadderLockR: 0.65,
  maxTradesPerDay: 99,
  maxLossesPerDay: 3,
  cooldownMinutes: 5,
  cooldownLossMinutes: 15,
  skipHoursStartUtc: 8,
  skipHoursEndUtc: 11,
  evalRiskPct: 2.0,
  fundedRiskPct: 1.35
});

// Certified Strategy #5 (`CHAMP_A5_Apex6R_RLadder`):
// Colab GPU Round 2 #1 Overall 3-Year (2024–2026) High-RR Champion:
//   - 5 Clean Institutional Engines: PB_EMA20 + VolExp_TV + LonPD_BO + PDHL_Failed_Auction + M15_FVG_Retest
//   - Triple-TF Trend Alignment: H1 EMA(20/50) == H4 EMA(10/30) == D1 EMA(10/30) == side
//   - Multi-Engine Confluence: >= 2 distinct engines confirming same direction within trailing 15m
//   - Strong Conviction Candle: |close - open| / range >= 0.45
//   - Skip London chop (08:00–11:59 UTC) & Friday afternoon (>= 12:00 UTC)
//   - Wider Anti-Wick Stop: 2.3x M5 ATR(14) [clamped $2.50–$12.50]
//   - 1:6.0 RR Target + 4-Stage Bar-Close Profit-Lock R-Ladder:
//       +1.0R -> +0.05R (BE) | +1.8R -> +0.90R | +3.0R -> +2.00R | +4.5R -> +3.30R
export const GOLD_APEX6R_CONFIG = Object.freeze({
  ...GOLD_CHAMPION_CONFIG,
  rr: 6.0,
  slAtrMult: 2.3,
  slMinUsd: 2.5,
  slCapUsd: 12.5,
  beTriggerR: 1.0,
  beLockR: 0.05,
  beTriggerUsd: null,
  ladderStages: Object.freeze([
    Object.freeze([1.0, 0.05]),
    Object.freeze([1.8, 0.90]),
    Object.freeze([3.0, 2.00]),
    Object.freeze([4.5, 3.30])
  ]),
  minBodyRatio: 0.45,
  minConfluence: 2,
  confluenceWindowSec: 900,
  maxTradesPerDay: 99,
  maxLossesPerDay: 3,
  cooldownMinutes: 5,
  cooldownLossMinutes: 15,
  skipHoursStartUtc: 8,
  skipHoursEndUtc: 11,
  skipFridayFromHourUtc: 12,
  evalRiskPct: 2.0,
  fundedRiskPct: 1.35
});

// Certified Strategy #6 (`CHAMP_D6_DynamicShiftScalper`):
// Colab GPU Round 2 #3 Overall (Best Balance across 2024–2026 & 100% Blind 2026:
//   3-Year: 646 trades · +113.0R · PF 1.49 · WR 60.8% · Max DD 8.1R · Calmar 13.9 · 100% MC positive
//   Blind 2026: 233 trades · +25.3R · PF 1.28 · WR 60.9% · Max DD 8.1R · 10/12 green months):
//   - P0 SHIFT_VWAP_FLIP: >=9 M5 bars on opposite side of VWAP -> displacement cross + body>=50%
//       Filter: ASIA+NY (01–07, 12–18 UTC) · H1=H4=D1 · H1 ADX>=18 · Spread/ATR<=0.15
//       Exit: 1.8x ATR SL · 2.5R TP · 3-Stage Bar-Close Ladder (+0.75R->+0.05R, +1.3R->+0.65R, +2.0R->+1.3R) · 120m hold
//   - P1 SHIFT_CLIMAX_WICK: Volume climax (tvZ>=1.5) + >=48% rejection wick stretched >=1.6 ATR from EMA20
//       Filter: Skip 08–11 UTC & Fri PM · M15 EMA8/21 aligned · H1 ADX>=18 · Spread/ATR<=0.15
//       Exit: 2.0x ATR SL · 3.0R TP · 3-Stage Bar-Close Ladder (+0.8R->+0.05R, +1.4R->+0.7R, +2.2R->+1.5R) · 120m hold
//   - P2 MR_RSI3_EXTREME: Prior M5 RSI(3) <=12 / >=88 extreme snapback (|z20|>0.8)
//       Filter: NY Core 12–17 UTC · H4=D1 aligned · Multi-Engine Conf>=2 (15m) · Body>=45% · Spread/ATR<=0.16
//       Exit: 2.8x ATR SL · 0.8R Quick Scalp TP (no BE lock) · 120m hold
//   - Cooldown: 3m after Win/BE, 10m after Loss · Max 3 losses/day · EOD flat 20:45 UTC
export const GOLD_SHIFTSCALP_CONFIG = Object.freeze({
  ...GOLD_CHAMPION_CONFIG,
  rr: 2.5,
  slMinUsd: 1.8,
  slCapUsd: 10.5,
  beTriggerR: 0.75,
  beLockR: 0.05,
  beTriggerUsd: null,
  maxHoldMinutes: 120,
  maxTradesPerDay: 99,
  maxLossesPerDay: 3,
  cooldownMinutes: 3,
  cooldownLossMinutes: 10,
  evalRiskPct: 2.0,
  fundedRiskPct: 1.35,
  vwapFlipLadder: Object.freeze([
    Object.freeze([0.75, 0.05]),
    Object.freeze([1.30, 0.65]),
    Object.freeze([2.00, 1.30])
  ]),
  climaxWickLadder: Object.freeze([
    Object.freeze([0.80, 0.05]),
    Object.freeze([1.40, 0.70]),
    Object.freeze([2.20, 1.50])
  ])
});

export const ENGINE_LABELS = Object.freeze({
  PB_EMA20: 'EMA20 Pullback',
  VolExp_TV: 'Volume Impulse',
  LonPD_BO: 'London / PDHL BO',
  M1_Sweep: 'M1 20m Sweep',
  Liq_Sweep: 'M5 20-Bar Sweep',
  PDHL_Failed_Auction: 'PDHL Failed Auction',
  M15_FVG_Retest: 'M15 FVG Retest',
  SHIFT_VWAP_FLIP: 'VWAP Flip Shift',
  SHIFT_CLIMAX_WICK: 'Climax Wick Reversal',
  MR_RSI3_EXTREME: 'RSI3 Extreme Snapback'
});

function roundTick(price, tickSize = 0.01) {
  const step = tickSize > 0 ? tickSize : 0.01;
  return Number((Math.round(price / step) * step).toFixed(6));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function computeEma(values, length) {
  const n = values.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  if (n < length) return out;
  let sum = 0;
  for (let i = 0; i < length; i++) sum += values[i];
  out[length - 1] = sum / length;
  const alpha = 2 / (length + 1);
  for (let i = length; i < n; i++) {
    out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  }
  return out;
}

function computeSma(values, length) {
  const n = values.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  if (n < length) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
    if (i >= length) sum -= values[i - length];
    if (i >= length - 1) out[i] = sum / length;
  }
  return out;
}

function computeRollingStd(values, length) {
  const n = values.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  if (n < length) return out;
  let sum = 0;
  let sum2 = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    sum += v;
    sum2 += v * v;
    if (i >= length) {
      const old = values[i - length];
      sum -= old;
      sum2 -= old * old;
    }
    if (i >= length - 1) {
      const mean = sum / length;
      const variance = Math.max(0, sum2 / length - mean * mean);
      out[i] = Math.sqrt(variance);
    }
  }
  return out;
}

function computeAtr(bars, length) {
  const n = bars.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  if (n <= length) return out;
  const tr = new Float64Array(n);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < n; i++) {
    const pc = bars[i - 1].close;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - pc),
      Math.abs(bars[i].low - pc)
    );
  }
  let sum = 0;
  for (let i = 0; i < length; i++) sum += tr[i];
  out[length - 1] = sum / length;
  const k = 1 / length;
  for (let i = length; i < n; i++) {
    out[i] = out[i - 1] * (1 - k) + tr[i] * k;
  }
  return out;
}

function computeRsi(values, length) {
  const n = values.length;
  const out = new Float64Array(n);
  out.fill(50.0);
  if (n <= length + 1) return out;
  let ag = 0;
  let al = 0;
  for (let i = 1; i <= length; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) ag += d;
    else al -= d;
  }
  ag /= length;
  al /= length;
  out[length] = al > 1e-12 ? 100 - 100 / (1 + ag / al) : (ag > 1e-12 ? 100 : 50);
  for (let i = length + 1; i < n; i++) {
    const d = values[i] - values[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    ag = (ag * (length - 1) + g) / length;
    al = (al * (length - 1) + l) / length;
    out[i] = al > 1e-12 ? 100 - 100 / (1 + ag / al) : (ag > 1e-12 ? 100 : 50);
  }
  return out;
}

function computeAdx(bars, length = 14) {
  const n = bars.length;
  const out = new Float64Array(n);
  out.fill(20.0);
  if (n <= 2 * length + 1) return out;
  const tr = new Float64Array(n);
  const pdm = new Float64Array(n);
  const mdm = new Float64Array(n);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < n; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdm[i] = up > dn && up > 0 ? up : 0;
    mdm[i] = dn > up && dn > 0 ? dn : 0;
    const pc = bars[i - 1].close;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - pc),
      Math.abs(bars[i].low - pc)
    );
  }
  let smTr = 0, smP = 0, smM = 0;
  for (let i = 1; i <= length; i++) {
    smTr += tr[i];
    smP += pdm[i];
    smM += mdm[i];
  }
  const dx = new Float64Array(n);
  for (let i = length + 1; i < n; i++) {
    smTr = smTr - smTr / length + tr[i];
    smP = smP - smP / length + pdm[i];
    smM = smM - smM / length + mdm[i];
    const pdi = smTr > 1e-9 ? (100 * smP) / smTr : 0;
    const mdi = smTr > 1e-9 ? (100 * smM) / smTr : 0;
    dx[i] = (pdi + mdi) > 1e-9 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
  }
  let v = 0;
  for (let i = length + 1; i <= 2 * length; i++) v += dx[i];
  v /= length;
  out[2 * length] = v;
  for (let i = 2 * length + 1; i < n; i++) {
    v = (v * (length - 1) + dx[i]) / length;
    out[i] = v;
  }
  return out;
}

function prevWindowExtreme(bars, window, isHigh) {
  const n = bars.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  for (let i = window; i < n; i++) {
    let ext = isHigh ? -Infinity : Infinity;
    for (let j = i - window; j < i; j++) {
      const v = isHigh ? bars[j].high : bars[j].low;
      if (isHigh ? v > ext : v < ext) ext = v;
    }
    out[i] = ext;
  }
  return out;
}

function barVolume(bar) {
  const v = Number(bar.tick_volume ?? bar.volume ?? bar.samples ?? 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
}

function barSpreadUsd(bar, point = 0.01, floor = GOLD_CHAMPION_CONFIG.spreadFloorUsd) {
  const sp = Number(bar.spread);
  if (Number.isFinite(sp) && sp > 0) return Math.max(floor, sp * point);
  return floor;
}

function rawSpreadUsd(bar, point = 0.01, fallback = 0.23) {
  const sp = Number(bar.spread);
  if (Number.isFinite(sp) && sp > 0) return sp * point;
  return fallback;
}

// Find index of the latest bar whose close time (bar.time + step) <= tEnd.
function closedIndexAt(bars, step, tEnd) {
  if (!bars.length) return -1;
  const cutoffStart = tEnd - step;
  const idx = firstAtOrAfter(bars, cutoffStart + 1) - 1;
  return idx >= 0 ? idx : -1;
}

// Resample closed M1 bars into strictly aligned UTC M5 candles (fallback if native 5m absent or sparser).
function resampleMinutesToM5(minutes) {
  const out = [];
  let cur = null;
  let curBucket = -1;
  for (const b of minutes) {
    const bucket = Math.floor(b.time / FIVE_MIN) * FIVE_MIN;
    if (bucket !== curBucket) {
      if (cur) out.push(cur);
      curBucket = bucket;
      cur = {
        time: bucket,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        tick_volume: barVolume(b),
        spread: Number.isFinite(b.spread) ? b.spread : 0
      };
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.tick_volume += barVolume(b);
      if (Number.isFinite(b.spread) && b.spread > 0) cur.spread = b.spread;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Resample closed M5 bars into strictly aligned UTC M15 candles for institutional M15 FVG detection.
function resampleM5ToM15(m5Bars) {
  const out = [];
  let cur = null;
  let curBucket = -1;
  for (const b of m5Bars) {
    const bucket = Math.floor(b.time / FIFTEEN_MIN) * FIFTEEN_MIN;
    if (bucket !== curBucket) {
      if (cur) out.push(cur);
      curBucket = bucket;
      cur = {
        time: bucket,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close
      };
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Build strictly UTC-aligned closed daily OHLC bars from closed H1 bars (and fallback D1 bars for earlier dates).
// Guarantees Online-20D `drift_z20` and PDH/PDL match UTC day boundaries identically to champion_strategy.py.
function buildUtcDailyBars(hours, days, asOf) {
  const byDay = new Map();
  // Seed earlier days from D1 if present (broker midnight near UTC midnight)
  for (const d of (days || [])) {
    if (d.time + DAY > asOf) continue;
    // Broker daily bars often stamp 22:00/21:00 UTC of prior evening -> attribute to the trading UTC day they cover.
    const dayId = Math.floor((d.time + 4 * HOUR) / DAY);
    if ((dayId + 1) * DAY > asOf) continue;
    byDay.set(dayId, {
      dayId,
      time: dayId * DAY,
      open: d.open,
      high: d.high,
      low: d.low,
      close: d.close,
      fromHourly: false
    });
  }
  // Overwrite with exact UTC day aggregation wherever closed H1 bars exist
  const hourlyDays = new Map();
  for (const h of (hours || [])) {
    if (h.time + HOUR > asOf) continue;
    const dayId = Math.floor(h.time / DAY);
    if ((dayId + 1) * DAY > asOf) continue; // Only strictly CLOSED UTC days
    let entry = hourlyDays.get(dayId);
    if (!entry) {
      entry = { dayId, time: dayId * DAY, open: h.open, high: h.high, low: h.low, close: h.close, count: 1, fromHourly: true };
      hourlyDays.set(dayId, entry);
    } else {
      if (h.high > entry.high) entry.high = h.high;
      if (h.low < entry.low) entry.low = h.low;
      entry.close = h.close;
      entry.count++;
    }
  }
  for (const [dayId, entry] of hourlyDays) {
    if (entry.count >= 4 || !byDay.has(dayId)) byDay.set(dayId, entry);
  }
  return [...byDay.values()].sort((a, b) => a.dayId - b.dayId);
}

// Precompute higher-timeframe trend (H1, H4) and Online-20D causal daily drift (`driftZ20`, PDH/PDL).
// Reusable across chunks in full-archive Strategy Tester backtests.
export function prepareGoldChampionContext(frames, days, asOf = Infinity) {
  const h1 = (frames?.['1h'] || []).filter(b => b.time + HOUR <= asOf);
  const h4 = (frames?.['4h'] || []).filter(b => b.time + FOUR_HOUR <= asOf);
  const h1Closes = h1.map(b => b.close);
  const h4Closes = h4.map(b => b.close);
  const h1Ema20 = computeEma(h1Closes, 20);
  const h1Ema50 = computeEma(h1Closes, 50);
  const h1Adx14 = computeAdx(h1, 14);
  const h4Ema10 = computeEma(h4Closes, 10);
  const h4Ema30 = computeEma(h4Closes, 30);

  const utcDays = buildUtcDailyBars(h1, days, asOf);
  const dCloses = utcDays.map(d => d.close);
  const d1Ema10 = computeEma(dCloses, 10);
  const d1Ema30 = computeEma(dCloses, 30);
  const dIntra = utcDays.map(d => d.close - d.open);
  const dRng = utcDays.map(d => Math.max(d.high - d.low, 1e-6));
  const dVr20 = computeSma(dRng, 20);
  const driftZ20 = new Float64Array(utcDays.length);
  driftZ20.fill(NaN);
  for (let i = 19; i < utcDays.length; i++) {
    let sumIntra = 0;
    for (let j = i - 19; j <= i; j++) sumIntra += dIntra[j];
    if (Number.isFinite(dVr20[i]) && dVr20[i] > 1e-6) {
      driftZ20[i] = (sumIntra / 20) / dVr20[i];
    }
  }

  return {
    h1, h4, h1Ema20, h1Ema50, h1Adx14, h4Ema10, h4Ema30, d1Ema10, d1Ema30,
    utcDays, driftZ20,
    stateAt(tEnd) {
      const i1 = closedIndexAt(h1, HOUR, tEnd);
      const i4 = closedIndexAt(h4, FOUR_HOUR, tEnd);
      const curDayId = Math.floor((tEnd - 1) / DAY);
      // Latest strictly CLOSED UTC day prior to curDayId
      let id = closedIndexAt(utcDays, DAY, curDayId * DAY + DAY - 1);
      // Ensure strictly prior UTC day (< curDayId)
      while (id >= 0 && utcDays[id].dayId >= curDayId) id--;

      const h1Dir = i1 >= 0 && Number.isFinite(h1Ema20[i1]) && Number.isFinite(h1Ema50[i1])
        ? (h1Ema20[i1] > h1Ema50[i1] ? 1 : h1Ema20[i1] < h1Ema50[i1] ? -1 : 0) : 0;
      const h1Adx = i1 >= 0 && Number.isFinite(h1Adx14[i1]) ? h1Adx14[i1] : 20.0;
      const h4Dir = i4 >= 0 && Number.isFinite(h4Ema10[i4]) && Number.isFinite(h4Ema30[i4])
        ? (h4Ema10[i4] > h4Ema30[i4] ? 1 : h4Ema10[i4] < h4Ema30[i4] ? -1 : 0) : 0;
      const d1Dir = id >= 0 && Number.isFinite(d1Ema10[id]) && Number.isFinite(d1Ema30[id])
        ? (d1Ema10[id] > d1Ema30[id] ? 1 : d1Ema10[id] < d1Ema30[id] ? -1 : 0) : 0;
      const dz = id >= 0 && Number.isFinite(driftZ20[id]) ? driftZ20[id] : NaN;
      const pdh = id >= 0 ? utcDays[id].high : null;
      const pdl = id >= 0 ? utcDays[id].low : null;
      return { h1Dir, h1Adx, h4Dir, d1Dir, driftZ20: dz, pdh, pdl };
    }
  };
}

// Compute strictly causal UTC intraday VWAP, DayOpen, and frozen London 07:00–11:59 UTC high/low across M1 bars.
function buildIntradayState(minutes) {
  const n = minutes.length;
  const vwap = new Float64Array(n);
  const dayOpen = new Float64Array(n);
  const lonHigh = new Float64Array(n);
  const lonLow = new Float64Array(n);
  vwap.fill(NaN);
  dayOpen.fill(NaN);
  lonHigh.fill(NaN);
  lonLow.fill(NaN);

  let curDay = -1;
  let dOpen = NaN;
  let cumPV = 0;
  let cumV = 0;
  let buildLonH = -Infinity;
  let buildLonL = Infinity;
  let hasLondon = false;
  let frozenLonH = NaN;
  let frozenLonL = NaN;

  for (let i = 0; i < n; i++) {
    const b = minutes[i];
    const dayId = Math.floor(b.time / DAY);
    const modUtc = Math.floor((b.time % DAY) / MINUTE);
    if (dayId !== curDay) {
      curDay = dayId;
      dOpen = b.open;
      cumPV = 0;
      cumV = 0;
      buildLonH = -Infinity;
      buildLonL = Infinity;
      hasLondon = false;
      frozenLonH = NaN;
      frozenLonL = NaN;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = barVolume(b);
    cumPV += tp * vol;
    cumV += vol;
    vwap[i] = cumV > 0 ? cumPV / cumV : tp;
    dayOpen[i] = dOpen;

    if (modUtc >= 420 && modUtc < 720) {
      if (b.high > buildLonH) buildLonH = b.high;
      if (b.low < buildLonL) buildLonL = b.low;
      hasLondon = true;
    } else if (modUtc >= 720 && hasLondon && Number.isNaN(frozenLonH)) {
      frozenLonH = buildLonH;
      frozenLonL = buildLonL;
    }
    if (modUtc >= 720 && Number.isFinite(frozenLonH)) {
      lonHigh[i] = frozenLonH;
      lonLow[i] = frozenLonL;
    }
  }
  return { vwap, dayOpen, lonHigh, lonLow };
}

// Compute strictly causal UTC intraday state on M5 bars (fallback when M1 window is shorter than M5 history).
function buildM5IntradayState(m5Bars, minutes, m1State) {
  const n = m5Bars.length;
  const vwap = new Float64Array(n);
  const dayOpen = new Float64Array(n);
  const lonHigh = new Float64Array(n);
  const lonLow = new Float64Array(n);
  vwap.fill(NaN);
  dayOpen.fill(NaN);
  lonHigh.fill(NaN);
  lonLow.fill(NaN);

  // First pass: pure M5 causal intraday state
  let curDay = -1;
  let dOpen = NaN;
  let cumPV = 0;
  let cumV = 0;
  let buildLonH = -Infinity;
  let buildLonL = Infinity;
  let hasLondon = false;
  let frozenLonH = NaN;
  let frozenLonL = NaN;
  for (let i = 0; i < n; i++) {
    const b = m5Bars[i];
    const dayId = Math.floor(b.time / DAY);
    const modUtc = Math.floor((b.time % DAY) / MINUTE);
    if (dayId !== curDay) {
      curDay = dayId;
      dOpen = b.open;
      cumPV = 0;
      cumV = 0;
      buildLonH = -Infinity;
      buildLonL = Infinity;
      hasLondon = false;
      frozenLonH = NaN;
      frozenLonL = NaN;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = barVolume(b);
    cumPV += tp * vol;
    cumV += vol;
    vwap[i] = cumV > 0 ? cumPV / cumV : tp;
    dayOpen[i] = dOpen;
    if (modUtc >= 420 && modUtc < 720) {
      if (b.high > buildLonH) buildLonH = b.high;
      if (b.low < buildLonL) buildLonL = b.low;
      hasLondon = true;
    } else if (modUtc >= 720 && hasLondon && Number.isNaN(frozenLonH)) {
      frozenLonH = buildLonH;
      frozenLonL = buildLonL;
    }
    if (modUtc >= 720 && Number.isFinite(frozenLonH)) {
      lonHigh[i] = frozenLonH;
      lonLow[i] = frozenLonL;
    }
  }

  // Override with exact M1-resolution VWAP/DayOpen/London whenever the full UTC day exists in `minutes`
  if (minutes.length) {
    const firstM1Day = Math.floor(minutes[0].time / DAY);
    const firstM1Mod = Math.floor((minutes[0].time % DAY) / MINUTE);
    const completeFromDay = firstM1Mod <= 60 ? firstM1Day : firstM1Day + 1;
    for (let i = 0; i < n; i++) {
      const b = m5Bars[i];
      const dayId = Math.floor(b.time / DAY);
      if (dayId < completeFromDay) continue;
      const tEnd = b.time + FIVE_MIN;
      const m1Idx = closedIndexAt(minutes, MINUTE, tEnd);
      if (m1Idx >= 0 && Math.floor(minutes[m1Idx].time / DAY) === dayId) {
        vwap[i] = m1State.vwap[m1Idx];
        dayOpen[i] = m1State.dayOpen[m1Idx];
        if (Number.isFinite(m1State.lonHigh[m1Idx])) {
          lonHigh[i] = m1State.lonHigh[m1Idx];
          lonLow[i] = m1State.lonLow[m1Idx];
        }
      }
    }
  }
  return { vwap, dayOpen, lonHigh, lonLow };
}

// Core signal generator shared by BOTH live chart study AND Strategy Tester backtest.
export function generateGoldChampionSignals(input, options = {}) {
  const mode = options.mode === 'shift-scalp'
    ? 'shift-scalp'
    : options.mode === 'apex6r' ? 'apex6r'
    : options.mode === 'sprint30' ? 'sprint30'
    : options.mode === 'fusion' ? 'fusion'
    : options.mode === 'm5' ? 'm5' : 'multi';

  // Strategy #6 (`shift-scalp` — Dynamic Shift-Scalper, Colab GPU Round 2 #3 Best Balance):
  // 3 orthogonal regime-shift & snapback engines (SHIFT_VWAP_FLIP, SHIFT_CLIMAX_WICK, MR_RSI3_EXTREME)
  // verified on 2024–2025 train/val AND 100% blind unseen 2026 (60.9% WR, 8.1R Max DD, 10/12 green months).
  if (mode === 'shift-scalp') {
    const sCfg = { ...GOLD_SHIFTSCALP_CONFIG, ...(options.config || {}) };
    const point = options.point || options.tickSize || 0.01;
    const tickSize = options.tickSize || point || 0.01;
    const asOf = options.asOf ?? Infinity;
    const from = options.from ?? -Infinity;

    const allMinutes = input.minutes || [];
    const minutes = allMinutes.filter(b => b.time + MINUTE <= asOf);
    const rawM5 = (input.frames?.['5m']?.length ? input.frames['5m'] : resampleMinutesToM5(minutes))
      .filter(b => b.time + FIVE_MIN <= asOf);
    const context = options.context || prepareGoldChampionContext(input.frames, input.days, asOf);
    if (!minutes.length || rawM5.length < 35) {
      return { signals: [], minutes, m5: rawM5, context, m1State: null, m5State: null, m5Ind: null };
    }

    const n5 = rawM5.length;
    const m5Closes = rawM5.map(b => b.close);
    const m5Vols = rawM5.map(barVolume);
    const m5Ema8 = computeEma(m5Closes, 8);
    const m5Ema20 = computeEma(m5Closes, 20);
    const m5Atr14 = computeAtr(rawM5, 14);
    const m5Atr288 = computeAtr(rawM5, 288);
    const m5Rsi3 = computeRsi(m5Closes, 3);
    const m5BbMean = computeSma(m5Closes, 20);
    const m5BbStd = computeRollingStd(m5Closes, 20);
    const m5TvSma = computeSma(m5Vols, 48);
    const m5TvStd = computeRollingStd(m5Vols, 48);
    const m5P3H = prevWindowExtreme(rawM5, 3, true);
    const m5P3L = prevWindowExtreme(rawM5, 3, false);
    const m5P6H = prevWindowExtreme(rawM5, 6, true);
    const m5P6L = prevWindowExtreme(rawM5, 6, false);
    const m5P20H = prevWindowExtreme(rawM5, 20, true);
    const m5P20L = prevWindowExtreme(rawM5, 20, false);

    // Causal M15 EMA(8/21) direction
    const rawM15 = resampleM5ToM15(rawM5).filter(b => b.time + FIFTEEN_MIN <= asOf);
    const m15Closes = rawM15.map(b => b.close);
    const m15Ema8 = computeEma(m15Closes, 8);
    const m15Ema21 = computeEma(m15Closes, 21);

    const m1State = buildIntradayState(minutes);
    const m5State = buildM5IntradayState(rawM5, minutes, m1State);

    // Intraday M5 VWAP sigma, VWAP side streak (`barsAboveVwap`), and Asian/London H/L for exact parity
    const m5Vwap = new Float64Array(n5);
    const m5VwapZ = new Float64Array(n5);
    const m5BarsAboveVwap = new Int16Array(n5);
    const m5AsiaH = new Float64Array(n5).fill(NaN);
    const m5AsiaL = new Float64Array(n5).fill(NaN);
    const m5LonH = new Float64Array(n5).fill(NaN);
    const m5LonL = new Float64Array(n5).fill(NaN);
    const m5Z20 = new Float64Array(n5);
    for (let i = 0; i < n5; i++) {
      m5Z20[i] = Number.isFinite(m5BbStd[i]) && m5BbStd[i] > 1e-6 ? (rawM5[i].close - m5BbMean[i]) / m5BbStd[i] : 0;
    }

    let curD = -1, pv = 0, pv2 = 0, vv = 0;
    let ah = -Infinity, al = Infinity, lh = -Infinity, ll = Infinity;
    let sideStreak = 0;
    for (let i = 0; i < n5; i++) {
      const b = rawM5[i];
      const d = Math.floor(b.time / DAY);
      const hr = Math.floor((b.time % DAY) / HOUR);
      if (d !== curD) {
        curD = d;
        pv = 0; pv2 = 0; vv = 0;
        ah = -Infinity; al = Infinity; lh = -Infinity; ll = Infinity;
        sideStreak = 0;
      }
      const tp = (b.high + b.low + b.close) / 3;
      const vol = m5Vols[i];
      pv += tp * vol;
      pv2 += tp * tp * vol;
      vv += vol;
      const vw = pv / vv;
      const sig = Math.max(Math.sqrt(Math.max(0, pv2 / vv - vw * vw)), 0.5);
      m5Vwap[i] = vw;
      m5VwapZ[i] = (b.close - vw) / sig;
      if (b.close > vw) sideStreak = sideStreak > 0 ? sideStreak + 1 : 1;
      else if (b.close < vw) sideStreak = sideStreak < 0 ? sideStreak - 1 : -1;
      m5BarsAboveVwap[i] = sideStreak;
      if (hr < 7) {
        if (b.high > ah) ah = b.high;
        if (b.low < al) al = b.low;
      }
      if (hr >= 7 && hr < 12) {
        if (b.high > lh) lh = b.high;
        if (b.low < ll) ll = b.low;
      }
      if (hr >= 7 && Number.isFinite(ah)) { m5AsiaH[i] = ah; m5AsiaL[i] = al; }
      if (hr >= 12 && Number.isFinite(lh)) { m5LonH[i] = lh; m5LonL[i] = ll; }
    }

    // Pass 1: Collect strictly causal confluence votes across the M5 scalp archetypes
    const votes = [];
    const pushVote = (tEnd, side, aid) => { votes.push({ tEnd, side, aid }); };
    const evalCandidates = []; // Executable candidates for P0/P1/P2

    for (let i = 30; i < n5; i++) {
      const b = rawM5[i];
      const tEnd = b.time + FIVE_MIN;
      if (tEnd < from - FIFTEEN_MIN || tEnd > asOf) continue;
      const hr = Math.floor((b.time % DAY) / HOUR);
      if (hr < 1 || hr >= 20) continue;
      const atr14 = m5Atr14[i];
      const atr288 = m5Atr288[i];
      if (!Number.isFinite(atr14) || atr14 < 0.8) continue;

      const prev = rawM5[i - 1];
      const rng = Math.max(b.high - b.low, 1e-6);
      const body = (b.close - b.open) / rng;
      const bodyAbs = Math.abs(body);
      const e8 = m5Ema8[i], e20 = m5Ema20[i];
      const pe8 = m5Ema8[i - 1], pe20 = m5Ema20[i - 1];
      if (!Number.isFinite(e8) || !Number.isFinite(e20)) continue;

      const vw = m5Vwap[i];
      const z20 = m5Z20[i];
      const tvz = Number.isFinite(m5TvSma[i]) && Number.isFinite(m5TvStd[i]) && m5TvStd[i] > 1e-6
        ? (m5Vols[i] - m5TvSma[i]) / m5TvStd[i] : 0;
      const pStreak = m5BarsAboveVwap[i - 1];

      const k15 = closedIndexAt(rawM15, FIFTEEN_MIN, tEnd);
      const m15Dir = k15 >= 0 && Number.isFinite(m15Ema8[k15]) && Number.isFinite(m15Ema21[k15])
        ? (m15Ema8[k15] > m15Ema21[k15] ? 1 : -1) : 0;
      const st = context.stateAt(tEnd);
      const sp = barSpreadUsd(b, point, sCfg.spreadFloorUsd);
      const spAtr = sp / atr14;
      const dow = new Date(b.time * 1000).getUTCDay();
      const atrr = Number.isFinite(atr288) && atr288 > 1e-6 ? atr14 / atr288 : 1.0;

      // Confluence voters matching build_dynamic_scalp_bundle.py (0..11)
      if (e8 > e20 && m15Dir === 1 && b.close > vw && (b.low <= e8 + 0.15 * atr14 || prev.low <= pe8) && b.close > b.open && body >= 0.35 && b.close > e8) pushVote(tEnd, 1, 0);
      else if (e8 < e20 && m15Dir === -1 && b.close < vw && (b.high >= e8 - 0.15 * atr14 || prev.high >= pe8) && b.close < b.open && body <= -0.35 && b.close < e8) pushVote(tEnd, -1, 0);

      if (b.close > vw && b.low <= vw + 0.25 * atr14 && b.close > b.open && body >= 0.40 && e8 > e20) pushVote(tEnd, 1, 1);
      else if (b.close < vw && b.high >= vw - 0.25 * atr14 && b.close < b.open && body <= -0.40 && e8 < e20) pushVote(tEnd, -1, 1);

      const p3Rng = m5P3H[i] - m5P3L[i];
      if (Number.isFinite(p3Rng) && p3Rng <= 1.8 * atr14 && tvz >= 0.8) {
        if (b.close > m5P3H[i] && body >= 0.50 && e8 > e20 && b.close > vw) pushVote(tEnd, 1, 2);
        else if (b.close < m5P3L[i] && body <= -0.50 && e8 < e20 && b.close < vw) pushVote(tEnd, -1, 2);
      }

      if (m5Z20[i - 1] <= -1.85 && b.close > b.open && (b.close > prev.open || (Math.min(b.open, b.close) - b.low) >= 0.40 * rng)) pushVote(tEnd, 1, 4);
      else if (m5Z20[i - 1] >= 1.85 && b.close < b.open && (b.close < prev.open || (b.high - Math.max(b.open, b.close)) >= 0.40 * rng)) pushVote(tEnd, -1, 4);

      // P2: MR_RSI3_EXTREME (aid 5)
      let rsiSide = 0;
      if (m5Rsi3[i - 1] <= 12.0 && b.close > b.open && body >= 0.30 && z20 < -0.8) rsiSide = 1;
      else if (m5Rsi3[i - 1] >= 88.0 && b.close < b.open && body <= -0.30 && z20 > 0.8) rsiSide = -1;
      if (rsiSide !== 0) {
        pushVote(tEnd, rsiSide, 5);
        if (tEnd >= from && hr >= 12 && hr <= 17 && st.h4Dir === rsiSide && st.d1Dir === rsiSide && bodyAbs >= 0.45 && spAtr <= 0.16) {
          evalCandidates.push({
            prio: 2, engine: 'MR_RSI3_EXTREME', side: rsiSide, time: b.time, confirmedAt: tEnd,
            refClose: b.close, atr14, atrRatio: atrr, sp, spAtr, bodyRatio: bodyAbs,
            m15Dir, h1Dir: st.h1Dir, h1Adx: st.h1Adx, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20,
            needConf2: true, slMult: 2.8, rr: 0.8, beTriggerR: null, ladderStages: null, maxHoldMinutes: 120
          });
        }
      }

      if (m5VwapZ[i - 1] <= -1.8 && b.close > b.open && b.close > prev.close && (vw - b.close) >= 1.2 * atr14) pushVote(tEnd, 1, 6);
      else if (m5VwapZ[i - 1] >= 1.8 && b.close < b.open && b.close < prev.close && (b.close - vw) >= 1.2 * atr14) pushVote(tEnd, -1, 6);

      if (Number.isFinite(m5P20H[i])) {
        if (b.low < m5P20L[i] - 0.10 * atr14 && b.close > m5P20L[i] && b.close > b.open) pushVote(tEnd, 1, 7);
        else if (b.high > m5P20H[i] + 0.10 * atr14 && b.close < m5P20H[i] && b.close < b.open) pushVote(tEnd, -1, 7);
      }

      if (pe8 <= pe20 && e8 > e20 && b.close > m5P6H[i] && body >= 0.40) pushVote(tEnd, 1, 8);
      else if (pe8 >= pe20 && e8 < e20 && b.close < m5P6L[i] && body <= -0.40) pushVote(tEnd, -1, 8);

      // P0: SHIFT_VWAP_FLIP (aid 9)
      let vfSide = 0;
      if (pStreak <= -9 && b.close > vw + 0.15 * atr14 && body >= 0.50) vfSide = 1;
      else if (pStreak >= 9 && b.close < vw - 0.15 * atr14 && body <= -0.50) vfSide = -1;
      if (vfSide !== 0) {
        pushVote(tEnd, vfSide, 9);
        const sessOk = hr <= 7 || (hr >= 12 && hr <= 18);
        if (tEnd >= from && sessOk && st.h1Dir === vfSide && st.h4Dir === vfSide && st.d1Dir === vfSide && st.h1Adx >= 18.0 && spAtr <= 0.15) {
          evalCandidates.push({
            prio: 0, engine: 'SHIFT_VWAP_FLIP', side: vfSide, time: b.time, confirmedAt: tEnd,
            refClose: b.close, atr14, atrRatio: atrr, sp, spAtr, bodyRatio: bodyAbs,
            m15Dir, h1Dir: st.h1Dir, h1Adx: st.h1Adx, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20,
            needConf2: false, slMult: 1.8, rr: 2.5, beTriggerR: 0.75, ladderStages: sCfg.vwapFlipLadder, maxHoldMinutes: 120
          });
        }
      }

      // P1: SHIFT_CLIMAX_WICK (aid 10)
      const loWick = (Math.min(b.open, b.close) - b.low) / rng;
      const hiWick = (b.high - Math.max(b.open, b.close)) / rng;
      let cwSide = 0;
      if (tvz >= 1.5 && rng >= 1.2 * atr14) {
        if (loWick >= 0.48 && (e20 - b.low) >= 1.6 * atr14 && b.close >= b.open - 0.15 * rng) cwSide = 1;
        else if (hiWick >= 0.48 && (b.high - e20) >= 1.6 * atr14 && b.close <= b.open + 0.15 * rng) cwSide = -1;
      }
      if (cwSide !== 0) {
        pushVote(tEnd, cwSide, 10);
        const sessOk = !(hr >= 8 && hr <= 11) && !(dow === 5 && hr >= 12);
        if (tEnd >= from && sessOk && m15Dir === cwSide && st.h1Adx >= 18.0 && spAtr <= 0.15) {
          evalCandidates.push({
            prio: 1, engine: 'SHIFT_CLIMAX_WICK', side: cwSide, time: b.time, confirmedAt: tEnd,
            refClose: b.close, atr14, atrRatio: atrr, sp, spAtr, bodyRatio: bodyAbs,
            m15Dir, h1Dir: st.h1Dir, h1Adx: st.h1Adx, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20,
            needConf2: false, slMult: 2.0, rr: 3.0, beTriggerR: 0.80, ladderStages: sCfg.climaxWickLadder, maxHoldMinutes: 120
          });
        }
      }

      // SHIFT_LIQ_MSS (aid 11 — confluence voter)
      for (const lvL of [m5AsiaL[i], m5LonL[i], st.pdl]) {
        if (lvL !== null && Number.isFinite(lvL) && b.low < lvL - 0.15 * atr14 && b.close > lvL && body >= 0.35) {
          pushVote(tEnd, 1, 11); break;
        }
      }
      for (const lvH of [m5AsiaH[i], m5LonH[i], st.pdh]) {
        if (lvH !== null && Number.isFinite(lvH) && b.high > lvH + 0.15 * atr14 && b.close < lvH && body <= -0.35) {
          pushVote(tEnd, -1, 11); break;
        }
      }
    }

    // Pass 2: Resolve trailing 15m confluence and select highest-priority signal per bar (P0 > P1 > P2)
    votes.sort((a, b) => a.tEnd - b.tEnd);
    evalCandidates.sort((a, b) => a.confirmedAt - b.confirmedAt || a.prio - b.prio);
    const selectedByTime = new Map();
    let vRight = 0;
    for (const c of evalCandidates) {
      while (vRight < votes.length && votes[vRight].tEnd <= c.confirmedAt) vRight++;
      const agreeing = new Set();
      for (let k = vRight - 1; k >= 0; k--) {
        if (c.confirmedAt - votes[k].tEnd > FIFTEEN_MIN) break;
        if (votes[k].side === c.side) agreeing.add(votes[k].aid);
      }
      const conf15 = Math.max(1, agreeing.size);
      if (c.needConf2 && conf15 < 2) continue;
      if (selectedByTime.has(c.confirmedAt)) continue;

      const slDist = roundTick(clamp(c.slMult * c.atr14, sCfg.slMinUsd, sCfg.slCapUsd), tickSize);
      const tpDist = roundTick(slDist * c.rr, tickSize);
      // Causal confidence score (62–95%) summarizing HTF alignment, ADX strength, spread efficiency & confluence
      const htfAligned = (c.h1Dir === c.side ? 1 : 0) + (c.h4Dir === c.side ? 1 : 0) + (c.d1Dir === c.side ? 1 : 0);
      const confidencePct = Math.round(clamp(
        60 + htfAligned * 5 + (c.h1Adx >= 24 ? 7 : c.h1Adx >= 18 ? 4 : 0)
        + (c.spAtr <= 0.10 ? 5 : 2) + (conf15 >= 2 ? 6 : 0) + (c.bodyRatio >= 0.55 ? 4 : 1),
        62, 95
      ));
      selectedByTime.set(c.confirmedAt, {
        time: c.time,
        confirmedAt: c.confirmedAt,
        side: c.side,
        engine: c.engine,
        tf: '5m',
        refClose: c.refClose,
        slDist,
        tpDist,
        rr: c.rr,
        beTriggerR: c.beTriggerR,
        beLockR: c.beTriggerR ? sCfg.beLockR : null,
        beTriggerUsd: null,
        ladderStages: c.ladderStages,
        maxHoldMinutes: c.maxHoldMinutes,
        confluence: conf15,
        confidencePct,
        spreadUsd: Number(c.sp.toFixed(3)),
        atr14: c.atr14,
        atrRatio: c.atrRatio,
        h1Dir: c.h1Dir,
        h1Adx: c.h1Adx,
        h4Dir: c.h4Dir,
        d1Dir: c.d1Dir,
        driftZ20: c.driftZ20,
        bodyRatio: c.bodyRatio
      });
    }

    return {
      signals: [...selectedByTime.values()].sort((a, b) => a.confirmedAt - b.confirmedAt),
      minutes,
      m5: rawM5,
      context,
      m1State,
      m5State,
      m5Ind: { ema8: m5Ema8, ema20: m5Ema20, atr14: m5Atr14, atr288: m5Atr288 }
    };
  }

  // Strategy #5 (`apex6r` — Apex 6R R-Ladder):
  // Clean 5-engine high-RR confluence architecture proven across 2024–2026 (PF 1.43, DD 15.2R, 0% prop breach).
  if (mode === 'apex6r') {
    const aCfg = { ...GOLD_APEX6R_CONFIG, ...(options.config || {}) };
    const point = options.point || options.tickSize || 0.01;
    const tickSize = options.tickSize || point || 0.01;
    const asOf = options.asOf ?? Infinity;
    const from = options.from ?? -Infinity;
    const context = options.context || prepareGoldChampionContext(input.frames, input.days, asOf);

    // Gather existing strictly causal multi + m5 signals (preserving exact parity with #1/#2)
    const resMulti = generateGoldChampionSignals(input, { ...options, mode: 'multi', context, config: undefined });
    const resM5 = generateGoldChampionSignals(input, { ...options, mode: 'm5', context, config: undefined });
    const rawM5 = resMulti.m5 || [];
    const m5Atr14 = resMulti.m5Ind?.atr14 || [];

    // Build strictly causal M15 Displacement Fair Value Gaps (FVG valid for 8 hours after formation)
    const rawM15 = resampleM5ToM15(rawM5).filter(b => b.time + FIFTEEN_MIN <= asOf);
    const m15Atr14 = computeAtr(rawM15, 14);
    const m15FvgBh = new Float64Array(rawM15.length).fill(NaN);
    const m15FvgBl = new Float64Array(rawM15.length).fill(NaN);
    const m15FvgSh = new Float64Array(rawM15.length).fill(NaN);
    const m15FvgSl = new Float64Array(rawM15.length).fill(NaN);
    let lastBh = NaN, lastBl = NaN, lastBt = -1;
    let lastSh = NaN, lastSl = NaN, lastSt = -1;
    for (let k = 2; k < rawM15.length; k++) {
      const a15 = m15Atr14[k];
      const tEnd15 = rawM15[k].time + FIFTEEN_MIN;
      if (Number.isFinite(a15) && a15 > 0.5) {
        if (rawM15[k].low > rawM15[k - 2].high + 0.15 * a15 && (rawM15[k - 1].close - rawM15[k - 1].open) >= 0.7 * a15) {
          lastBh = rawM15[k].low; lastBl = rawM15[k - 2].high; lastBt = tEnd15;
        }
        if (rawM15[k].high < rawM15[k - 2].low - 0.15 * a15 && (rawM15[k - 1].open - rawM15[k - 1].close) >= 0.7 * a15) {
          lastSh = rawM15[k - 2].low; lastSl = rawM15[k].high; lastSt = tEnd15;
        }
      }
      if (lastBt > 0 && tEnd15 - lastBt <= 8 * HOUR) { m15FvgBh[k] = lastBh; m15FvgBl[k] = lastBl; }
      if (lastSt > 0 && tEnd15 - lastSt <= 8 * HOUR) { m15FvgSh[k] = lastSh; m15FvgSl[k] = lastSl; }
    }

    // Collect all candidate signals (existing 5 + PDHL_Failed_Auction + M15_FVG_Retest) for causal confluence voting
    const allVotes = [];
    const seenVote = new Set();
    const pushVote = (sig) => {
      const k = `${sig.confirmedAt}:${sig.side}:${sig.engine}`;
      if (seenVote.has(k)) return;
      seenVote.add(k);
      allVotes.push(sig);
    };
    for (const s of resMulti.signals) pushVote(s);
    for (const s of resM5.signals) pushVote(s);

    for (let i = 25; i < rawM5.length; i++) {
      const b = rawM5[i];
      const tEnd = b.time + FIVE_MIN;
      if (tEnd < from - aCfg.confluenceWindowSec || tEnd > asOf) continue;
      const hr = Math.floor((b.time % DAY) / HOUR);
      if (hr < 0 || hr >= aCfg.signalMaxHourUtc) continue;
      const atr14 = m5Atr14[i];
      if (!Number.isFinite(atr14) || atr14 <= 1e-6) continue;
      const rng = Math.max(b.high - b.low, 1e-6);
      const bodyRatio = Math.abs(b.close - b.open) / rng;
      const st = context.stateAt(tEnd);
      const slBase = clamp(aCfg.slAtrMult * atr14, aCfg.slMinUsd, aCfg.slCapUsd);

      // Engine A (NEW): PDHL_Failed_Auction (Turtle Soup / Failed Breakout of PDH/PDL)
      if (st.pdh !== null && st.pdl !== null && bodyRatio >= 0.40) {
        if (b.low < st.pdl - 0.20 * atr14 && b.close > st.pdl && b.close > b.open) {
          pushVote({
            time: b.time, confirmedAt: tEnd, side: 1, engine: 'PDHL_Failed_Auction', tf: '5m',
            refClose: b.close, slDist: roundTick(slBase, tickSize), tpDist: roundTick(slBase * aCfg.rr, tickSize),
            rr: aCfg.rr, beTriggerR: aCfg.beTriggerR, spreadUsd: rawSpreadUsd(b, point),
            atr14, atrRatio: 1.0, h1Dir: st.h1Dir, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20, bodyRatio
          });
        } else if (b.high > st.pdh + 0.20 * atr14 && b.close < st.pdh && b.close < b.open) {
          pushVote({
            time: b.time, confirmedAt: tEnd, side: -1, engine: 'PDHL_Failed_Auction', tf: '5m',
            refClose: b.close, slDist: roundTick(slBase, tickSize), tpDist: roundTick(slBase * aCfg.rr, tickSize),
            rr: aCfg.rr, beTriggerR: aCfg.beTriggerR, spreadUsd: rawSpreadUsd(b, point),
            atr14, atrRatio: 1.0, h1Dir: st.h1Dir, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20, bodyRatio
          });
        }
      }

      // Engine B (NEW): M15_FVG_Retest (Price dips into causal M15 FVG & closes out with momentum)
      const k15 = closedIndexAt(rawM15, FIFTEEN_MIN, tEnd);
      if (k15 >= 2) {
        const fbh = m15FvgBh[k15], fbl = m15FvgBl[k15];
        const fsh = m15FvgSh[k15], fsl = m15FvgSl[k15];
        if (Number.isFinite(fbh) && b.low <= fbh && b.low >= fbl - 0.25 * atr14 && b.close > fbh && b.close > b.open) {
          pushVote({
            time: b.time, confirmedAt: tEnd, side: 1, engine: 'M15_FVG_Retest', tf: '5m',
            refClose: b.close, slDist: roundTick(slBase, tickSize), tpDist: roundTick(slBase * aCfg.rr, tickSize),
            rr: aCfg.rr, beTriggerR: aCfg.beTriggerR, spreadUsd: rawSpreadUsd(b, point),
            atr14, atrRatio: 1.0, h1Dir: st.h1Dir, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20, bodyRatio
          });
        }
        if (Number.isFinite(fsh) && b.high >= fsl && b.high <= fsh + 0.25 * atr14 && b.close < fsl && b.close < b.open) {
          pushVote({
            time: b.time, confirmedAt: tEnd, side: -1, engine: 'M15_FVG_Retest', tf: '5m',
            refClose: b.close, slDist: roundTick(slBase, tickSize), tpDist: roundTick(slBase * aCfg.rr, tickSize),
            rr: aCfg.rr, beTriggerR: aCfg.beTriggerR, spreadUsd: rawSpreadUsd(b, point),
            atr14, atrRatio: 1.0, h1Dir: st.h1Dir, h4Dir: st.h4Dir, d1Dir: st.d1Dir, driftZ20: st.driftZ20, bodyRatio
          });
        }
      }
    }

    allVotes.sort((a, b) => a.confirmedAt - b.confirmedAt || a.side - b.side);
    const APEX_EXEC_ENGINES = new Set(['PB_EMA20', 'VolExp_TV', 'LonPD_BO', 'PDHL_Failed_Auction', 'M15_FVG_Retest']);
    const dedupExec = new Map();

    for (let idx = 0; idx < allVotes.length; idx++) {
      const s = allVotes[idx];
      if (!APEX_EXEC_ENGINES.has(s.engine)) continue;
      if (s.confirmedAt < from || s.confirmedAt > asOf) continue;
      const dt = new Date(s.confirmedAt * 1000);
      const hr = dt.getUTCHours();
      const dow = dt.getUTCDay();
      if (hr >= aCfg.skipHoursStartUtc && hr <= aCfg.skipHoursEndUtc) continue;
      if (dow === 5 && hr >= aCfg.skipFridayFromHourUtc) continue;

      const d1Dir = Number.isFinite(s.d1Dir) ? s.d1Dir : context.stateAt(s.confirmedAt).d1Dir;
      if (s.h1Dir !== s.side || s.h4Dir !== s.side || d1Dir !== s.side) continue;
      if ((s.bodyRatio ?? 1.0) < aCfg.minBodyRatio) continue;

      // Strictly causal multi-engine confluence over trailing 15m (<= 900s)
      const agreeing = new Set([s.engine]);
      for (let k = idx - 1; k >= 0; k--) {
        if (s.confirmedAt - allVotes[k].confirmedAt > aCfg.confluenceWindowSec) break;
        if (allVotes[k].side === s.side) agreeing.add(allVotes[k].engine);
      }
      if (agreeing.size < aCfg.minConfluence) continue;

      const slDist = roundTick(clamp(aCfg.slAtrMult * s.atr14, aCfg.slMinUsd, aCfg.slCapUsd), tickSize);
      const key = `${s.confirmedAt}:${s.side}`;
      if (!dedupExec.has(key)) {
        dedupExec.set(key, {
          ...s,
          d1Dir,
          confluence: agreeing.size,
          slDist,
          tpDist: roundTick(slDist * aCfg.rr, tickSize),
          rr: aCfg.rr,
          beTriggerR: aCfg.beTriggerR,
          beLockR: aCfg.beLockR,
          beTriggerUsd: null,
          ladderStages: aCfg.ladderStages
        });
      }
    }

    return {
      signals: [...dedupExec.values()].sort((a, b) => a.confirmedAt - b.confirmedAt),
      minutes: resMulti.minutes,
      m5: rawM5,
      context,
      m1State: resMulti.m1State,
      m5State: resMulti.m5State,
      m5Ind: resMulti.m5Ind
    };
  }

  // Strategy #3 (`fusion`) & Strategy #4 (`sprint30`): Strictly causal union of Strategy #1 (`multi`) + Strategy #2 (`m5`)
  // without altering either Strategy #1 or Strategy #2 in any way.
  if (mode === 'fusion' || mode === 'sprint30') {
    const isSprint = mode === 'sprint30';
    const fCfg = { ...(isSprint ? GOLD_SPRINT30_CONFIG : GOLD_FUSION_CONFIG), ...(options.config || {}) };
    const tickSize = options.tickSize || options.point || 0.01;
    const asOf = options.asOf ?? Infinity;
    const context = options.context || prepareGoldChampionContext(input.frames, input.days, asOf);
    const resMulti = generateGoldChampionSignals(input, { ...options, mode: 'multi', context, config: undefined });
    const resM5 = generateGoldChampionSignals(input, { ...options, mode: 'm5', context, config: undefined });

    const byKey = new Map();
    for (const s of resMulti.signals) {
      byKey.set(`${s.confirmedAt}:${s.side}`, { ...s, inMulti: true, inM5: false });
    }
    for (const s of resM5.signals) {
      const k = `${s.confirmedAt}:${s.side}`;
      if (byKey.has(k)) {
        byKey.get(k).inM5 = true;
      } else {
        byKey.set(k, { ...s, inMulti: false, inM5: true });
      }
    }

    const filtered = [];
    for (const s of [...byKey.values()].sort((a, b) => a.confirmedAt - b.confirmedAt || a.side - b.side)) {
      const dt = new Date(s.confirmedAt * 1000);
      const hr = dt.getUTCHours();
      const dow = dt.getUTCDay();
      if (hr >= fCfg.skipHoursStartUtc && hr <= fCfg.skipHoursEndUtc) continue; // Skip London mid-session chop
      if (!isSprint && dow === 5 && hr >= fCfg.skipFridayFromHourUtc) continue; // Strategy #3 skips Friday afternoon
      if (!isSprint && Number.isFinite(s.atrRatio) && s.atrRatio > fCfg.atrRatioMax) continue; // Strategy #3 ATR cap
      if (s.h4Dir !== s.side) continue;                                         // Strict H4 trend alignment

      const effRr = isSprint && options.phase === 'funded' ? fCfg.fundedRr : fCfg.rr;
      filtered.push({
        ...s,
        tpDist: roundTick(s.slDist * effRr, tickSize),
        rr: effRr,
        beTriggerR: null,
        beTriggerUsd: fCfg.beTriggerUsd,
        beLockUsd: fCfg.beLockUsd,
        ladderTrigR: isSprint && options.phase === 'funded' ? fCfg.fundedLadderTrigR : null,
        ladderLockR: isSprint && options.phase === 'funded' ? fCfg.fundedLadderLockR : null
      });
    }

    return {
      signals: filtered,
      minutes: resMulti.minutes,
      m5: resMulti.m5,
      context,
      m1State: resMulti.m1State,
      m5State: resMulti.m5State,
      m5Ind: resMulti.m5Ind
    };
  }

  const cfg = { ...GOLD_CHAMPION_CONFIG, ...(options.config || {}) };
  const point = options.point || options.tickSize || 0.01;
  const tickSize = options.tickSize || point || 0.01;
  const asOf = options.asOf ?? Infinity;
  const from = options.from ?? -Infinity;

  const allMinutes = input.minutes || [];
  const minutes = allMinutes.filter(b => b.time + MINUTE <= asOf);
  const rawM5 = (input.frames?.['5m']?.length ? input.frames['5m'] : resampleMinutesToM5(minutes))
    .filter(b => b.time + FIVE_MIN <= asOf);

  const context = options.context || prepareGoldChampionContext(input.frames, input.days, asOf);
  if (!minutes.length || !rawM5.length) {
    return { signals: [], minutes, m5: rawM5, context, m1State: null, m5State: null, m5Ind: null };
  }

  // M5 indicator arrays
  const m5Closes = rawM5.map(b => b.close);
  const m5Vols = rawM5.map(barVolume);
  const m5Ema8 = computeEma(m5Closes, 8);
  const m5Ema20 = computeEma(m5Closes, 20);
  const m5Atr14 = computeAtr(rawM5, 14);
  const m5Atr288 = computeAtr(rawM5, 288);
  const m5TvSma = computeSma(m5Vols, 48);
  const m5TvStd = computeRollingStd(m5Vols, 48);
  const m5Prev20High = prevWindowExtreme(rawM5, 20, true);
  const m5Prev20Low = prevWindowExtreme(rawM5, 20, false);

  const m1State = buildIntradayState(minutes);
  const m5State = buildM5IntradayState(rawM5, minutes, m1State);

  const signalsByTime = new Map();
  const putSignal = (sig) => {
    if (sig.confirmedAt < from || sig.confirmedAt > asOf) return;
    // Priority order: PB_EMA20 > VolExp_TV > LonPD_BO > M1_Sweep / Liq_Sweep
    if (!signalsByTime.has(sig.confirmedAt)) signalsByTime.set(sig.confirmedAt, sig);
  };

  // Evaluate M5 engines (PB_EMA20, VolExp_TV, LonPD_BO, and for 'm5' mode also Liq_Sweep)
  const pbAtrThresh = mode === 'm5' ? 1.05 : 1.10;
  const veAtrThresh = mode === 'm5' ? 1.10 : 1.15;

  for (let i = 1; i < rawM5.length; i++) {
    const b = rawM5[i];
    const tEnd = b.time + FIVE_MIN;
    if (tEnd < from) continue;
    const atr14 = m5Atr14[i];
    const atr288 = m5Atr288[i];
    if (!Number.isFinite(atr14) || !Number.isFinite(atr288) || atr288 <= 1e-6) continue;

    const hr = Math.floor((b.time % DAY) / HOUR);
    if (hr < 0 || hr >= cfg.signalMaxHourUtc) continue;

    const { h1Dir, h4Dir, d1Dir, driftZ20, pdh, pdl } = context.stateAt(tEnd);
    if (h1Dir === 0) continue;

    const gateLong = !(driftZ20 < -cfg.dzThresh) || h4Dir === 1;
    const gateShort = !(driftZ20 > cfg.dzThresh) || h4Dir === -1;

    const dayOpen = m5State.dayOpen[i];
    const vwap = m5State.vwap[i];
    if (!Number.isFinite(dayOpen) || !Number.isFinite(vwap)) continue;

    const atrr = atr14 / Math.max(atr288, 1e-6);
    const sp = barSpreadUsd(b, point, cfg.spreadFloorUsd);
    const slBase = clamp(2.0 * atr14, cfg.slMinUsd, cfg.slCapUsd);
    const slRawB = clamp(2.0 * atr14, cfg.slMinUsd, cfg.slRawBCapUsd);
    const spOk8 = slBase / sp >= 8.0;
    const spOk10 = (mode === 'm5' ? slBase : slRawB) / sp >= 10.0;

    const rng = Math.max(b.high - b.low, 1e-6);
    const body = (b.close - b.open) / rng;
    const prev = rawM5[i - 1];
    const ema8 = m5Ema8[i];
    const ema20 = m5Ema20[i];
    const tvZ = Number.isFinite(m5TvSma[i]) && Number.isFinite(m5TvStd[i])
      ? (m5Vols[i] - m5TvSma[i]) / Math.max(m5TvStd[i], 1.0)
      : NaN;
    const lonH = m5State.lonHigh[i];
    const lonL = m5State.lonLow[i];

    const bullFlow = h1Dir === 1 && gateLong && b.close > dayOpen && b.close > vwap;
    const bearFlow = h1Dir === -1 && gateShort && b.close < dayOpen && b.close < vwap;

    let side = 0;
    let engine = '';

    // 1. PB_EMA20
    if (spOk8 && atrr >= pbAtrThresh && Number.isFinite(ema8) && Number.isFinite(ema20)) {
      if (bullFlow && (b.low <= ema20 || prev.low <= ema20) && b.close > ema8 && body > 0.45) {
        side = 1; engine = 'PB_EMA20';
      } else if (bearFlow && (b.high >= ema20 || prev.high >= ema20) && b.close < ema8 && body < -0.45) {
        side = -1; engine = 'PB_EMA20';
      }
    }

    // 2. VolExp_TV
    if (!side && spOk10 && atrr >= veAtrThresh && Number.isFinite(tvZ) && tvZ > 0.8) {
      if (bullFlow && body > 0.55) { side = 1; engine = 'VolExp_TV'; }
      else if (bearFlow && body < -0.55) { side = -1; engine = 'VolExp_TV'; }
    }

    // 3. LonPD_BO
    if (!side && spOk10) {
      const lonBoL = hr >= 12 && hr <= 16 && Number.isFinite(lonH) && b.close > lonH && prev.close <= lonH;
      const lonBoS = hr >= 12 && hr <= 16 && Number.isFinite(lonL) && b.close < lonL && prev.close >= lonL;
      const pdBoL = pdh !== null && b.close > pdh && prev.close <= pdh;
      const pdBoS = pdl !== null && b.close < pdl && prev.close >= pdl;
      if (bullFlow && (lonBoL || pdBoL)) { side = 1; engine = 'LonPD_BO'; }
      else if (bearFlow && (lonBoS || pdBoS)) { side = -1; engine = 'LonPD_BO'; }
    }

    // 4 (M5 Mode Only): M5 20-bar Liq_Sweep
    if (!side && mode === 'm5' && spOk10 && atrr >= 1.00) {
      const p20L = m5Prev20Low[i];
      const p20H = m5Prev20High[i];
      if (bullFlow && Number.isFinite(p20L) && b.low < p20L && b.close > p20L && body > 0.35) {
        side = 1; engine = 'Liq_Sweep';
      } else if (bearFlow && Number.isFinite(p20H) && b.high > p20H && b.close < p20H && body < -0.35) {
        side = -1; engine = 'Liq_Sweep';
      }
    }

    if (side !== 0) {
      const slDist = roundTick(slBase, tickSize);
      const tpDist = roundTick(slDist * cfg.rr, tickSize);
      putSignal({
        time: b.time,
        confirmedAt: tEnd,
        side,
        engine,
        tf: '5m',
        refClose: b.close,
        slDist,
        tpDist,
        rr: cfg.rr,
        beTriggerR: cfg.beTriggerR,
        spreadUsd: rawSpreadUsd(b, point),
        atr14,
        atrRatio: atrr,
        h1Dir,
        h4Dir,
        d1Dir,
        driftZ20,
        bodyRatio: Math.abs(body)
      });
    }
  }

  // 4 (Multi-TF Mode Only): M1_Sweep (20-minute micro liquidity sweep & reclaim)
  if (mode === 'multi' && minutes.length > 20) {
    const m1P20High = prevWindowExtreme(minutes, 20, true);
    const m1P20Low = prevWindowExtreme(minutes, 20, false);

    for (let i = 20; i < minutes.length; i++) {
      const b = minutes[i];
      const tEnd = b.time + MINUTE;
      if (tEnd < from) continue;
      if (signalsByTime.has(tEnd)) continue; // Higher-priority M5 engine already fired on this bar

      const hr = Math.floor((b.time % DAY) / HOUR);
      if (hr < 0 || hr >= cfg.signalMaxHourUtc) continue;

      const m5Idx = closedIndexAt(rawM5, FIVE_MIN, tEnd);
      if (m5Idx < 0) continue;
      const atr14 = m5Atr14[m5Idx];
      const atr288 = m5Atr288[m5Idx];
      if (!Number.isFinite(atr14) || !Number.isFinite(atr288) || atr288 <= 1e-6) continue;
      const atrr = atr14 / Math.max(atr288, 1e-6);
      if (atrr < 1.00) continue;

      const sp = barSpreadUsd(b, point, cfg.spreadFloorUsd);
      const slBase = clamp(2.0 * atr14, cfg.slMinUsd, cfg.slCapUsd);
      if (slBase / sp < 10.0) continue;

      const { h1Dir, h4Dir, d1Dir, driftZ20 } = context.stateAt(tEnd);
      if (h1Dir === 0) continue;
      const gateLong = !(driftZ20 < -cfg.dzThresh) || h4Dir === 1;
      const gateShort = !(driftZ20 > cfg.dzThresh) || h4Dir === -1;

      const dayOpen = m1State.dayOpen[i];
      const vwap = m1State.vwap[i];
      const rng = Math.max(b.high - b.low, 1e-6);
      const body = (b.close - b.open) / rng;
      const p20L = m1P20Low[i];
      const p20H = m1P20High[i];

      let side = 0;
      if (h1Dir === 1 && gateLong && b.close > dayOpen && b.close > vwap && b.low < p20L && b.close > p20L && body > 0.35) {
        side = 1;
      } else if (h1Dir === -1 && gateShort && b.close < dayOpen && b.close < vwap && b.high > p20H && b.close < p20H && body < -0.35) {
        side = -1;
      }
      if (side !== 0) {
        const slDist = roundTick(slBase, tickSize);
        const tpDist = roundTick(slDist * cfg.rr, tickSize);
        putSignal({
          time: b.time,
          confirmedAt: tEnd,
          side,
          engine: 'M1_Sweep',
          tf: '1m',
          refClose: b.close,
          slDist,
          tpDist,
          rr: cfg.rr,
          beTriggerR: cfg.beTriggerR,
          spreadUsd: rawSpreadUsd(b, point),
          atr14,
          atrRatio: atrr,
          h1Dir,
          h4Dir,
          d1Dir,
          driftZ20,
          bodyRatio: Math.abs(body)
        });
      }
    }
  }

  const signals = [...signalsByTime.values()].sort((a, b) => a.confirmedAt - b.confirmedAt);
  return {
    signals,
    minutes,
    m5: rawM5,
    context,
    m1State,
    m5State,
    m5Ind: { ema8: m5Ema8, ema20: m5Ema20, atr14: m5Atr14, atr288: m5Atr288 }
  };
}

function buildEntryPlan(sig, baseEntry, entryTime, spreadUsd, tickSize, cfg, pendingFill = false) {
  const { side, slDist, tpDist } = sig;
  const entry = roundTick(baseEntry, tickSize);
  // Accurate entry tolerance band ("up and down a bit") covering broker spread + typical M1 execution wobble
  const bandHalf = roundTick(Math.min(slDist * 0.16, Math.max(cfg.entryBandFloorUsd, spreadUsd * 1.6)), tickSize);
  const initialStop = roundTick(entry - side * slDist, tickSize);
  const target = roundTick(entry + side * tpDist, tickSize);
  const useUsdBe = Number.isFinite(sig.beTriggerUsd) && sig.beTriggerUsd > 0;
  const effBeTriggerR = sig.beTriggerR === null
    ? null
    : (Number.isFinite(sig.beTriggerR) && sig.beTriggerR > 0 ? sig.beTriggerR : cfg.beTriggerR);
  const hasBe = useUsdBe || (Number.isFinite(effBeTriggerR) && effBeTriggerR > 0);
  const beTriggerPrice = !hasBe
    ? null
    : useUsdBe
      ? roundTick(entry + side * sig.beTriggerUsd, tickSize)
      : roundTick(entry + side * (effBeTriggerR * slDist), tickSize);
  const beLockStop = !hasBe
    ? null
    : useUsdBe
      ? roundTick(entry + side * (sig.beLockUsd ?? cfg.beLockUsd ?? 0.20), tickSize)
      : roundTick(entry + side * ((sig.beLockR ?? cfg.beLockR) * slDist), tickSize);
  const hasLadder = Number.isFinite(sig.ladderTrigR) && sig.ladderTrigR > 0 && Number.isFinite(sig.ladderLockR);
  const ladderTriggerPrice = hasLadder ? roundTick(entry + side * (sig.ladderTrigR * slDist), tickSize) : null;
  const ladderLockStop = hasLadder ? roundTick(entry + side * (sig.ladderLockR * slDist), tickSize) : null;
  const ladderStages = Array.isArray(sig.ladderStages) && sig.ladderStages.length
    ? sig.ladderStages.map(([trigR, lockR]) => ({
        trigR,
        lockR,
        triggerPrice: roundTick(entry + side * (trigR * slDist), tickSize),
        lockStop: roundTick(entry + side * (lockR * slDist), tickSize)
      }))
    : null;
  const riskUsd = Number(((slDist + cfg.slippageSideUsd) * cfg.lotOunces + cfg.commissionRtUsd).toFixed(2));
  const rewardUsd = Number(((tpDist - cfg.slippageSideUsd) * cfg.lotOunces - cfg.commissionRtUsd).toFixed(2));
  return {
    id: `${sig.confirmedAt}:${sig.engine}`,
    engine: sig.engine,
    engineLabel: ENGINE_LABELS[sig.engine] || sig.engine,
    tf: sig.tf,
    side,
    signalTime: sig.time,
    confirmedAt: sig.confirmedAt,
    entryTime,
    entry,
    entryZoneLow: roundTick(entry - bandHalf, tickSize),
    entryZoneHigh: roundTick(entry + bandHalf, tickSize),
    entryBandHalf: bandHalf,
    initialStop,
    stop: initialStop,
    target,
    beTriggerR: effBeTriggerR,
    beTriggerPrice,
    beTriggerUsd: useUsdBe ? sig.beTriggerUsd : null,
    beLockUsd: useUsdBe ? (sig.beLockUsd ?? cfg.beLockUsd ?? 0.20) : null,
    beLockStop,
    beLocked: false,
    beLockTime: null,
    ladderTriggerR: hasLadder ? sig.ladderTrigR : null,
    ladderLockR: hasLadder ? sig.ladderLockR : null,
    ladderTriggerPrice,
    ladderLockStop,
    ladderStages,
    ladderStageHit: 0,
    ladderLocked: false,
    maxHoldMinutes: sig.maxHoldMinutes || cfg.maxHoldMinutes,
    confluence: sig.confluence ?? null,
    confidencePct: sig.confidencePct ?? null,
    slDist,
    tpDist,
    rr: sig.rr,
    spreadUsd: Number(spreadUsd.toFixed(3)),
    riskUsd,
    rewardUsd,
    pendingFill
  };
}

// Live & Replay chart analyzer for `/api/gold-session-study?study=champion-multi|quad-m5|champion-fusion|champion-sprint30|champion-apex6r|champion-shift-scalp`
export function analyzeGoldChampion(input, options = {}) {
  const mode = options.mode === 'shift-scalp'
    ? 'shift-scalp'
    : options.mode === 'apex6r' ? 'apex6r'
    : options.mode === 'sprint30' ? 'sprint30'
    : options.mode === 'fusion' ? 'fusion'
    : options.mode === 'm5' ? 'm5' : 'multi';
  const isShiftScalp = mode === 'shift-scalp';
  const isApex = mode === 'apex6r';
  const isFusion = mode === 'fusion';
  const isSprint = mode === 'sprint30';
  const isCombined = isFusion || isSprint || isApex || isShiftScalp;
  const cfg = {
    ...(isShiftScalp ? GOLD_SHIFTSCALP_CONFIG : isApex ? GOLD_APEX6R_CONFIG : isSprint ? GOLD_SPRINT30_CONFIG : isFusion ? GOLD_FUSION_CONFIG : GOLD_CHAMPION_CONFIG),
    ...(options.config || {})
  };
  const point = options.point || options.tickSize || 0.01;
  const tickSize = options.tickSize || point || 0.01;
  const asOf = options.asOf ?? Math.floor(Date.now() / 1000);

  const generated = generateGoldChampionSignals(input, { ...options, mode, asOf, point, tickSize });
  const { signals, minutes, m5, context, m1State, m5State, m5Ind } = generated;

  if (!minutes.length || !m5.length) {
    return {
      mode,
      status: 'history',
      through: null,
      regime: null,
      levels: null,
      risk: { dailyPnlUsd: 0, maxDailyLossUsd: cfg.maxDailyLossUsd, lotSize: 0.10, tradesToday: 0, capReached: false },
      active: null,
      trades: []
    };
  }

  // Latest live price (including forming M1 bar if provided, ONLY for marking live unrealized P&L)
  const rawAllMinutes = input.minutes || minutes;
  const latestAny = rawAllMinutes.at(-1);
  const lastClosedM1 = minutes.at(-1);
  const lastClosedM5 = m5.at(-1);
  const through = lastClosedM1.time + MINUTE;
  const livePrice = latestAny && latestAny.time <= asOf ? latestAny.close : lastClosedM1.close;

  // Simulate realistic 1-position-at-a-time trade lifecycle across the loaded M1 window
  // (enforcing 5m cooldown, $200 daily loss cap, bar-close BE @ +1.3R, EOD flat @ 20:45 UTC, SL-first)
  let pos = null;
  let lastExitTime = -Infinity;
  let curDay = -1;
  let dailyPnl = 0;
  let tradesToday = 0;
  let lossesToday = 0;
  let lastWasLoss = false;
  const closedTrades = [];
  let sigPtr = 0;
  const maxTradesDay = isCombined ? cfg.maxTradesPerDay : Infinity;
  const maxLossesDay = isCombined ? cfg.maxLossesPerDay : Infinity;

  for (let i = 0; i < minutes.length; i++) {
    const bar = minutes[i];
    const dayId = Math.floor(bar.time / DAY);
    const modUtc = Math.floor((bar.time % DAY) / MINUTE);
    if (dayId !== curDay) {
      curDay = dayId;
      dailyPnl = 0;
      tradesToday = 0;
      lossesToday = 0;
      lastWasLoss = false;
    }

    // Consume signals whose confirmedAt <= bar.time
    while (sigPtr < signals.length && signals[sigPtr].confirmedAt <= bar.time) {
      const sig = signals[sigPtr++];
      // Only fill if signal confirmed right before this bar (<= 5 min gap tolerance)
      if (bar.time - sig.confirmedAt > FIVE_MIN) continue;
      if (pos) continue;
      if (modUtc >= cfg.entryCutoffMinuteUtc) continue;
      if (tradesToday >= maxTradesDay) continue;
      if (lossesToday >= maxLossesDay) continue;
      const reqCoolMin = isCombined && lastWasLoss ? cfg.cooldownLossMinutes : cfg.cooldownMinutes;
      if (bar.time - lastExitTime <= reqCoolMin * MINUTE) continue;

      const plannedRisk = (sig.slDist + cfg.slippageSideUsd) * cfg.lotOunces + cfg.commissionRtUsd;
      if (plannedRisk > cfg.maxDailyLossUsd) continue;
      if (dailyPnl - plannedRisk < -cfg.maxDailyLossUsd) continue;

      const sp = rawSpreadUsd(bar, point);
      // Execution fill uses Ask for Longs and Bid for Shorts; chart reference stays anchored cleanly to the fill
      const execEntry = bar.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd;
      pos = buildEntryPlan(sig, execEntry, bar.time, sp, tickSize, cfg, false);
      tradesToday++;
    }

    if (!pos) continue;

    // Evaluate exit on this closed M1 bar (stop-first priority, shorts exit on Ask)
    const sp = rawSpreadUsd(bar, point);
    const askAdj = pos.side === -1 ? sp : 0;
    const openPx = bar.open + askAdj;
    const adverse = (pos.side === 1 ? bar.low : bar.high) + askAdj;
    const favorable = (pos.side === 1 ? bar.high : bar.low) + askAdj;
    const heldMin = Math.floor((bar.time - pos.entryTime) / MINUTE);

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
      rawExit = bar.close + askAdj;
    } else if (heldMin >= (pos.maxHoldMinutes || cfg.maxHoldMinutes)) {
      exitReason = 'TIME';
      rawExit = bar.close + askAdj;
    }

    if (exitReason) {
      const exitPrice = roundTick(rawExit - pos.side * cfg.slippageSideUsd, tickSize);
      const pnlUsd = Number((pos.side * (exitPrice - pos.entry) * cfg.lotOunces - cfg.commissionRtUsd).toFixed(2));
      const rMultiple = Number(((pos.side * (exitPrice - pos.entry)) / Math.max(pos.slDist, 1e-6)).toFixed(2));
      dailyPnl = Number((dailyPnl + pnlUsd).toFixed(2));
      if (pnlUsd < 0) {
        lossesToday++;
        lastWasLoss = true;
      } else {
        lastWasLoss = false;
      }
      lastExitTime = bar.time;
      closedTrades.push({
        ...pos,
        exitTime: bar.time + MINUTE,
        exitPrice,
        exitReason,
        pnlUsd,
        rMultiple
      });
      pos = null;
      continue;
    }

    // Bar-close-only Breakeven & Funded Ladder Profit Lock
    const favClose = pos.side === 1 ? (bar.close - pos.entry) : (pos.entry - (bar.close + askAdj));
    if (!pos.beLocked && pos.beLockStop !== null && pos.beTriggerPrice !== null) {
      const beHit = pos.beTriggerUsd
        ? favClose >= pos.beTriggerUsd
        : (Number.isFinite(pos.beTriggerR) && pos.beTriggerR > 0 ? favClose >= pos.beTriggerR * pos.slDist : false);
      if (beHit) {
        pos.stop = pos.beLockStop;
        pos.beLocked = true;
        pos.beLockTime = bar.time + MINUTE;
      }
    }
    if (pos.ladderStages?.length) {
      for (let stIdx = 0; stIdx < pos.ladderStages.length; stIdx++) {
        const stg = pos.ladderStages[stIdx];
        if (favClose >= stg.trigR * pos.slDist) {
          if (pos.side * (stg.lockStop - pos.stop) > 0) {
            pos.stop = stg.lockStop;
          }
          pos.beLocked = true;
          if (stIdx >= 1) pos.ladderLocked = true;
          if (stIdx + 1 > pos.ladderStageHit) pos.ladderStageHit = stIdx + 1;
        }
      }
    } else if (!pos.ladderLocked && pos.ladderTriggerR && pos.ladderLockStop && favClose >= pos.ladderTriggerR * pos.slDist) {
      if (pos.side * (pos.ladderLockStop - pos.stop) > 0) {
        pos.stop = pos.ladderLockStop;
      }
      pos.beLocked = true;
      pos.ladderLocked = true;
    }
  }

  // Check if a brand-new signal JUST confirmed on the very last closed candle (waiting for next bar open!)
  let active = pos;
  if (!active && sigPtr < signals.length) {
    const latestSig = signals.at(-1);
    const modNow = Math.floor((through % DAY) / MINUTE);
    const plannedRisk = (latestSig.slDist + cfg.slippageSideUsd) * cfg.lotOunces + cfg.commissionRtUsd;
    const reqCoolMin = isCombined && lastWasLoss ? cfg.cooldownLossMinutes : cfg.cooldownMinutes;
    const withinCooldown = (through - lastExitTime) <= reqCoolMin * MINUTE;
    if (
      latestSig.confirmedAt >= through - MINUTE &&
      modNow < cfg.entryCutoffMinuteUtc &&
      tradesToday < maxTradesDay &&
      lossesToday < maxLossesDay &&
      !withinCooldown &&
      plannedRisk <= cfg.maxDailyLossUsd &&
      dailyPnl - plannedRisk >= -cfg.maxDailyLossUsd
    ) {
      const sp = rawSpreadUsd(lastClosedM1, point);
      const projEntry = livePrice + (latestSig.side === 1 ? sp : 0);
      active = buildEntryPlan(latestSig, projEntry, through, sp, tickSize, cfg, true);
    }
  }

  if (active) {
    const sp = rawSpreadUsd(lastClosedM1, point);
    const markPrice = livePrice + (active.side === -1 ? sp : 0);
    const unrealUsd = Number((active.side * (markPrice - active.entry) * cfg.lotOunces - cfg.commissionRtUsd).toFixed(2));
    const unrealR = Number(((active.side * (markPrice - active.entry)) / Math.max(active.slDist, 1e-6)).toFixed(2));
    active = { ...active, livePrice: roundTick(livePrice, tickSize), unrealizedUsd: unrealUsd, unrealizedR: unrealR };
  }

  // Live regime & structural context telemetry
  const st = context.stateAt(through);
  const lastM5Idx = m5.length - 1;
  const lastM1Idx = minutes.length - 1;
  const m5Atr14 = Number.isFinite(m5Ind.atr14[lastM5Idx]) ? Number(m5Ind.atr14[lastM5Idx].toFixed(2)) : null;
  const m5Atr288 = Number.isFinite(m5Ind.atr288[lastM5Idx]) ? m5Ind.atr288[lastM5Idx] : null;
  const m5AtrRatio = m5Atr14 !== null && m5Atr288 > 1e-6 ? Number((m5Atr14 / m5Atr288).toFixed(2)) : null;
  const dz = Number.isFinite(st.driftZ20) ? Number(st.driftZ20.toFixed(3)) : null;
  const regimeLabel = dz === null ? 'Warming up'
    : dz < -cfg.dzThresh ? 'Bear Drift'
    : dz > cfg.dzThresh ? 'Bull Drift' : 'Neutral';

  const modThrough = Math.floor((through % DAY) / MINUTE);
  const plannedSlUsd = m5Atr14 !== null
    ? roundTick(clamp((isApex ? cfg.slAtrMult : 2.0) * m5Atr14, cfg.slMinUsd, cfg.slCapUsd), tickSize)
    : null;
  const nextPlannedRisk = plannedSlUsd !== null
    ? (plannedSlUsd + cfg.slippageSideUsd) * cfg.lotOunces + cfg.commissionRtUsd
    : (cfg.slMinUsd + cfg.slippageSideUsd) * cfg.lotOunces + cfg.commissionRtUsd;
  const remainingDailyBudgetUsd = Number(Math.max(0, cfg.maxDailyLossUsd + dailyPnl).toFixed(2));
  const capReached = (dailyPnl - nextPlannedRisk) < -cfg.maxDailyLossUsd
    || tradesToday >= maxTradesDay
    || lossesToday >= maxLossesDay;
  const status = active ? (active.side === 1 ? 'active-long' : 'active-short')
    : capReached ? 'daily-cap'
    : modThrough >= cfg.entryCutoffMinuteUtc ? 'eod-flat'
    : 'scanning';

  const levels = {
    vwap: Number.isFinite(m1State.vwap[lastM1Idx]) ? roundTick(m1State.vwap[lastM1Idx], tickSize) : null,
    dayOpen: Number.isFinite(m1State.dayOpen[lastM1Idx]) ? roundTick(m1State.dayOpen[lastM1Idx], tickSize) : null,
    pdh: st.pdh !== null ? roundTick(st.pdh, tickSize) : null,
    pdl: st.pdl !== null ? roundTick(st.pdl, tickSize) : null,
    lonHigh: Number.isFinite(m1State.lonHigh[lastM1Idx]) ? roundTick(m1State.lonHigh[lastM1Idx], tickSize) : null,
    lonLow: Number.isFinite(m1State.lonLow[lastM1Idx]) ? roundTick(m1State.lonLow[lastM1Idx], tickSize) : null,
    m5Ema8: Number.isFinite(m5Ind.ema8[lastM5Idx]) ? roundTick(m5Ind.ema8[lastM5Idx], tickSize) : null,
    m5Ema20: Number.isFinite(m5Ind.ema20[lastM5Idx]) ? roundTick(m5Ind.ema20[lastM5Idx], tickSize) : null,
    dayStart: Math.floor(lastClosedM1.time / DAY) * DAY
  };

  return {
    mode,
    strategyCode: isShiftScalp
      ? 'CHAMP_D6_DynamicShiftScalper'
      : isApex
        ? 'CHAMP_A5_Apex6R_RLadder'
        : isSprint
          ? 'CHAMP_S4_Sprint30_PropTurbo'
          : isFusion
            ? 'CHAMP_F3_Fusion_3T_RR25_BE4'
            : mode === 'multi' ? 'CHAMP_C4_Quad_Online20D_RR22_BE13' : 'Quad_Fusion_M5_Online20D_RR22_BE13',
    executionFrames: isShiftScalp
      ? '3 Shift Engines · M5/M15 + H1/H4/D1 · 61% WR / 8R DD'
      : isApex
        ? '5 Engines · H1=H4=D1 · Conf>=2 · 6R R-Ladder'
        : isSprint
          ? 'MTF + M5 · Sprint-30 · $4 BE'
          : isFusion
            ? 'MTF + M5 · Max 3T/d · $4 BE'
            : mode === 'multi' ? 'M1 + M5 · H1/H4/D1' : 'M5 · H1/H4/D1',
    status,
    through,
    livePrice: roundTick(livePrice, tickSize),
    regime: {
      driftZ20: dz,
      label: regimeLabel,
      h1Dir: st.h1Dir,
      h1Adx: Number.isFinite(st.h1Adx) ? Number(st.h1Adx.toFixed(1)) : null,
      h4Dir: st.h4Dir,
      d1Dir: st.d1Dir,
      gateLong: isShiftScalp
        ? (st.h4Dir === 1 && st.d1Dir === 1)
        : isApex ? (st.h1Dir === 1 && st.h4Dir === 1 && st.d1Dir === 1)
        : isCombined ? st.h4Dir === 1 : (!(st.driftZ20 < -cfg.dzThresh) || st.h4Dir === 1),
      gateShort: isShiftScalp
        ? (st.h4Dir === -1 && st.d1Dir === -1)
        : isApex ? (st.h1Dir === -1 && st.h4Dir === -1 && st.d1Dir === -1)
        : isCombined ? st.h4Dir === -1 : (!(st.driftZ20 > cfg.dzThresh) || st.h4Dir === -1),
      m5Atr14,
      m5AtrRatio,
      spreadUsd: Number(rawSpreadUsd(lastClosedM1, point).toFixed(3)),
      plannedSlUsd
    },
    levels,
    risk: {
      dailyPnlUsd: dailyPnl,
      maxDailyLossUsd: cfg.maxDailyLossUsd,
      remainingDailyBudgetUsd,
      lotSize: 0.10,
      tradesToday,
      maxTradesPerDay: isFusion ? cfg.maxTradesPerDay : null,
      lossesToday,
      capReached
    },
    active,
    trades: closedTrades.slice(-28)
  };
}
