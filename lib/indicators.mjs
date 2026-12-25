const values = (b) => b.map((x) => x.close);
const points = (b, a) => a.flatMap((v, i) => (Number.isFinite(v) ? [{ time: b[i].time, value: v }] : []));

export function sma(a, n) {
  let s = 0;
  return a.map((v, i) => {
    s += v;
    if (i >= n) s -= a[i - n];
    return i >= n - 1 ? s / n : null;
  });
}

export function ema(a, n) {
  let x = null;
  return a.map((v, i) => {
    if (i < n - 1) return null;
    if (i === n - 1) x = a.slice(0, n).reduce((s, y) => s + y, 0) / n;
    else x += (2 / (n + 1)) * (v - x);
    return x;
  });
}

function wilder(a, n) {
  let x;
  return a.map((v, i) => {
    if (i < n - 1) return null;
    if (i === n - 1) x = a.slice(0, n).reduce((s, y) => s + y, 0) / n;
    else x = (x * (n - 1) + v) / n;
    return x;
  });
}

export function rsi(a, n = 14) {
  const diff = a.slice(1).map((x, i) => x - a[i]);
  const up = wilder(diff.map((x) => Math.max(x, 0)), n);
  const down = wilder(diff.map((x) => Math.max(-x, 0)), n);
  return [
    null,
    ...up.map((x, i) => (x === null ? null : down[i] === 0 ? (x === 0 ? 50 : 100) : 100 - 100 / (1 + x / down[i])))
  ];
}

function trueRanges(b) {
  return b.map((x, i) =>
    i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low
  );
}

function sessionVwap(b) {
  let cumPV = 0;
  let cumV = 0;
  let lastDay = null;
  return b.map((x) => {
    const day = Math.floor(x.time / 86400);
    if (day !== lastDay) {
      cumPV = 0;
      cumV = 0;
      lastDay = day;
    }
    const tp = (x.high + x.low + x.close) / 3;
    const vol = Math.max(1, Number(x.tick_volume || x.samples || 1));
    cumPV += tp * vol;
    cumV += vol;
    return cumV > 0 ? cumPV / cumV : tp;
  });
}

function supertrendSeries(b, period = 10, factor = 3) {
  const atr = wilder(trueRanges(b), period);
  const upper = new Array(b.length).fill(null);
  const lower = new Array(b.length).fill(null);
  const line = new Array(b.length).fill(null);
  const dir = new Array(b.length).fill(1);
  for (let i = 0; i < b.length; i++) {
    if (atr[i] === null) continue;
    const hl2 = (b[i].high + b[i].low) / 2;
    const rawUpper = hl2 + factor * atr[i];
    const rawLower = hl2 - factor * atr[i];
    const prevUpper = i > 0 && upper[i - 1] !== null ? upper[i - 1] : rawUpper;
    const prevLower = i > 0 && lower[i - 1] !== null ? lower[i - 1] : rawLower;
    const prevClose = i > 0 ? b[i - 1].close : b[i].close;
    upper[i] = rawUpper < prevUpper || prevClose > prevUpper ? rawUpper : prevUpper;
    lower[i] = rawLower > prevLower || prevClose < prevLower ? rawLower : prevLower;
    if (i === 0 || line[i - 1] === null) {
      dir[i] = b[i].close >= hl2 ? 1 : -1;
    } else if (dir[i - 1] === -1 && b[i].close > upper[i]) {
      dir[i] = 1;
    } else if (dir[i - 1] === 1 && b[i].close < lower[i]) {
      dir[i] = -1;
    } else {
      dir[i] = dir[i - 1];
    }
    line[i] = dir[i] === 1 ? lower[i] : upper[i];
  }
  return line;
}

function adxSeries(b, n = 14) {
  const plusDM = b.map((x, i) => {
    if (!i) return 0;
    const up = x.high - b[i - 1].high;
    const down = b[i - 1].low - x.low;
    return up > down && up > 0 ? up : 0;
  });
  const minusDM = b.map((x, i) => {
    if (!i) return 0;
    const up = x.high - b[i - 1].high;
    const down = b[i - 1].low - x.low;
    return down > up && down > 0 ? down : 0;
  });
  const atr = wilder(trueRanges(b), n);
  const pSmooth = wilder(plusDM, n);
  const mSmooth = wilder(minusDM, n);
  const dx = atr.map((a, i) => {
    if (a === null || a === 0 || pSmooth[i] === null || mSmooth[i] === null) return null;
    const pdi = (100 * pSmooth[i]) / a;
    const mdi = (100 * mSmooth[i]) / a;
    return pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
  });
  const firstValid = dx.findIndex((v) => v !== null);
  if (firstValid < 0) return dx;
  const smoothed = wilder(dx.slice(firstValid), n);
  return [...Array(firstValid).fill(null), ...smoothed].slice(0, b.length);
}

export const GOLD_CHAMPION_INDICATOR = 'GOLD_CHAMPION_MULTI_TF';
export const GOLD_CHAMPION_NAME = 'XAU 2026 Champion · Multi-TF';
export const GOLD_QUAD_M5_INDICATOR = 'GOLD_QUAD_FUSION_M5';
export const GOLD_QUAD_M5_NAME = 'XAU Quad Fusion · M5';
export const GOLD_FUSION_INDICATOR = 'GOLD_CHAMPION_FUSION_3T';
export const GOLD_FUSION_NAME = 'XAU Champion Fusion #3 · 3T $4BE';
export const GOLD_SPRINT30_INDICATOR = 'GOLD_SPRINT30_PROP_TURBO';
export const GOLD_SPRINT30_NAME = 'XAU Sprint-30 Prop Turbo · Ladder BE';
export const GOLD_APEX6R_INDICATOR = 'GOLD_APEX6R_RLADDER';
export const GOLD_APEX6R_NAME = 'XAU Apex 6R · R-Ladder (#5)';
export const GOLD_SHIFTSCALP_INDICATOR = 'GOLD_DYNAMIC_SHIFT_SCALPER';
export const GOLD_SHIFTSCALP_NAME = 'XAU Dynamic Shift-Scalper (#6)';
export const GOLD_SESSION_INDICATOR = 'GOLD_SESSION_BREAKOUT';
export const GOLD_SESSION_NAME = 'Gold Session Breakout';
export const GOLD_LIQUIDITY_INDICATOR = 'GOLD_LIQUIDITY_SWEEP';
export const GOLD_LIQUIDITY_NAME = 'Gold Liquidity Sweep';

export const INDICATORS = [
  [GOLD_CHAMPION_INDICATOR, GOLD_CHAMPION_NAME, 0, 'XAUUSD #1 Champion · Multi-TF (M1/M5 + H1/H4/D1) · Online-20D · 1:2.2 RR · BE @ 1.3R'],
  [GOLD_QUAD_M5_INDICATOR, GOLD_QUAD_M5_NAME, 0, 'XAUUSD #2 Best Single-TF · M5 4-Engine Quad Fusion + H1/H4/D1 · 1:2.2 RR · BE @ 1.3R'],
  [GOLD_FUSION_INDICATOR, GOLD_FUSION_NAME, 0, 'XAUUSD #3 Prop Fusion · Multi-TF + M5 Combined · Max 3T/day · +$4 BE -> Entry+$0.20 · H4 Strict · 1:2.5 RR'],
  [GOLD_SPRINT30_INDICATOR, GOLD_SPRINT30_NAME, 0, 'XAUUSD #4 Sub-30-Day Prop Turbo · 10d Med Pass · 26d 1st Payout · 0% Breach · +$4 BE + Funded Ladder Lock'],
  [GOLD_APEX6R_INDICATOR, GOLD_APEX6R_NAME, 0, 'XAUUSD #5 Apex 6R R-Ladder · 5 Engines (PB+Vol+LonPD+PDHL+M15_FVG) · H1=H4=D1 · Conf>=2 · Body>=45% · 2.3x ATR SL · 6R Ladder (3-Yr PF 1.43)'],
  [GOLD_SHIFTSCALP_INDICATOR, GOLD_SHIFTSCALP_NAME, 0, 'XAUUSD #6 Dynamic Shift-Scalper · VWAP Flip + Climax Wick + RSI3 Snapback · 60.9% WR · 8.1R Max DD · 10/12 Green Blind 2026 (3-Yr PF 1.49)'],
  [GOLD_SESSION_INDICATOR, GOLD_SESSION_NAME, 0, 'XAUUSD · Tokyo session, prior value area and M1 retest'],
  [GOLD_LIQUIDITY_INDICATOR, GOLD_LIQUIDITY_NAME, 0, 'XAUUSD · H4 trend, H1 sweeps and two M5/M1 entry models'],
  ['EMA', 'EMA · Exponential Moving Average', 20],
  ['SMA', 'SMA · Simple Moving Average', 50],
  ['VWAP', 'VWAP · Session Volume Weighted Average Price', 0],
  ['SUPERTREND', 'Supertrend · ATR Trend Trailing Stop', 10],
  ['BB', 'Bollinger Bands', 20],
  ['RSI', 'Relative Strength Index', 14],
  ['MACD', 'MACD · 12 / 26 / 9', 0],
  ['ATR', 'Average True Range', 14],
  ['ADX', 'ADX · Average Directional Index', 14],
  ['STOCH', 'Stochastic Oscillator', 14],
  ['DON', 'Donchian Channel', 20],
  ['ROC', 'Rate of Change', 12],
  ['WMA', 'Weighted Moving Average', 20],
  ['CCI', 'Commodity Channel Index', 20],
  ['MOM', 'Momentum', 10],
  ['WILL', 'Williams %R', 14],
  ['KC', 'Keltner Channel', 20],
  ['SAMPLES', 'Volume / Tick Samples', 0]
];

export function indicator(id, b, n) {
  const a = values(b);
  const line = (name, color, arr, pane = false, hist = false) => ({ name, color, data: points(b, arr), pane, hist });
  if (id === 'EMA' || id === 'SMA') {
    return [line(`${id} ${n}`, id === 'EMA' ? '#eab65b' : '#7b9df8', (id === 'EMA' ? ema : sma)(a, n))];
  }
  if (id === 'VWAP') return [line('VWAP', '#2962ff', sessionVwap(b))];
  if (id === 'SUPERTREND') return [line(`Supertrend ${n}`, '#089981', supertrendSeries(b, Math.max(2, n || 10), 3))];
  if (id === 'BB') {
    const m = sma(a, n);
    const sd = m.map((x, i) => (x === null ? null : Math.sqrt(a.slice(i - n + 1, i + 1).reduce((s, v) => s + (v - x) ** 2, 0) / n)));
    return [
      line('BB mid', '#8b8ce4', m),
      line('BB upper', '#6479bc', m.map((x, i) => (x === null ? null : x + 2 * sd[i]))),
      line('BB lower', '#6479bc', m.map((x, i) => (x === null ? null : x - 2 * sd[i])))
    ];
  }
  if (id === 'RSI') return [line(`RSI ${n}`, '#b397ee', rsi(a, n), true)];
  if (id === 'ATR') return [line(`ATR ${n}`, '#eab65b', wilder(trueRanges(b), n), true)];
  if (id === 'ADX') return [line(`ADX ${n}`, '#f7525f', adxSeries(b, n), true)];
  if (id === 'MACD') {
    const fast = ema(a, 12);
    const slow = ema(a, 26);
    const m = slow.map((x, i) => (x === null ? null : fast[i] - x));
    const sig = [...Array(25).fill(null), ...ema(m.slice(25), 9)].slice(0, b.length);
    return [
      line('MACD', '#7b9df8', m, true),
      line('Signal', '#eab65b', sig, true),
      line('Histogram', '#34b99b', m.map((x, i) => (sig[i] === null || x === null ? null : x - sig[i])), true, true)
    ];
  }
  if (id === 'STOCH' || id === 'DON') {
    const hi = b.map((x, i) => (i < n - 1 ? null : Math.max(...b.slice(i - n + 1, i + 1).map((y) => y.high))));
    const lo = b.map((x, i) => (i < n - 1 ? null : Math.min(...b.slice(i - n + 1, i + 1).map((y) => y.low))));
    if (id === 'DON') return [line('Donchian high', '#55bcb2', hi), line('Donchian low', '#55bcb2', lo)];
    return [
      line(
        'Stochastic %K',
        '#7b9df8',
        a.map((x, i) => (hi[i] === null ? null : hi[i] === lo[i] ? 50 : (100 * (x - lo[i])) / (hi[i] - lo[i]))),
        true
      )
    ];
  }
  if (id === 'ROC') return [line(`ROC ${n}`, '#ef9d65', a.map((x, i) => (i < n ? null : 100 * (x / a[i - n] - 1))), true)];
  if (id === 'WMA') {
    return [
      line(
        `WMA ${n}`,
        '#ed83b5',
        a.map((x, i) => (i < n - 1 ? null : a.slice(i - n + 1, i + 1).reduce((sum, v, j) => sum + v * (j + 1), 0) / ((n * (n + 1)) / 2)))
      )
    ];
  }
  if (id === 'MOM') return [line(`Momentum ${n}`, '#8ccce9', a.map((x, i) => (i < n ? null : x - a[i - n])), true)];
  if (id === 'CCI') {
    const tp = b.map((x) => (x.high + x.low + x.close) / 3);
    const mean = sma(tp, n);
    return [
      line(
        `CCI ${n}`,
        '#d69bed',
        tp.map((x, i) => {
          if (mean[i] === null) return null;
          const mad = tp.slice(i - n + 1, i + 1).reduce((sum, v) => sum + Math.abs(v - mean[i]), 0) / n;
          return mad === 0 ? 0 : (x - mean[i]) / (0.015 * mad);
        }),
        true
      )
    ];
  }
  if (id === 'WILL') {
    return [
      line(
        `Williams %R ${n}`,
        '#e7af6d',
        b.map((x, i) => {
          if (i < n - 1) return null;
          const r = b.slice(i - n + 1, i + 1);
          const hi = Math.max(...r.map((y) => y.high));
          const lo = Math.min(...r.map((y) => y.low));
          return hi === lo ? -50 : (-100 * (hi - x.close)) / (hi - lo);
        }),
        true
      )
    ];
  }
  if (id === 'KC') {
    const mid = ema(a, n);
    const atr = wilder(trueRanges(b), n);
    return [
      line('KC mid', '#cfa374', mid),
      line('KC upper', '#be8c63', mid.map((x, i) => (x === null ? null : x + 2 * atr[i]))),
      line('KC lower', '#be8c63', mid.map((x, i) => (x === null ? null : x - 2 * atr[i])))
    ];
  }
  if (id === 'SAMPLES') return [line('Volume / Samples', '#637c94', b.map((x) => (x.source === 'provider' ? null : x.samples)), true, true)];
  return [];
}

export function heikin(b) {
  let prev;
  return b.map((x) => {
    const close = (x.open + x.high + x.low + x.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (x.open + x.close) / 2;
    const y = { ...x, open, close, high: Math.max(x.high, open, close), low: Math.min(x.low, open, close) };
    prev = y;
    return y;
  });
}
