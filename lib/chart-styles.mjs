/**
 * Complete TradingView 21 Chart Styles definitions and pure OHLC/Volume/Profile
 * mathematical transformations. Zero DOM dependencies — fast and unit-testable.
 */
import { heikin } from './indicators.mjs';

export const CHART_STYLE_SECTIONS = [
  {
    id: 'candles',
    items: [
      { id: 'Bars', icon: 'bars' },
      { id: 'Candles', icon: 'candles' },
      { id: 'Hollow candles', icon: 'hollow-candles' },
      { id: 'Volume candles', icon: 'volume-candles' }
    ]
  },
  {
    id: 'lines',
    items: [
      { id: 'Line', icon: 'line-chart' },
      { id: 'Line with markers', icon: 'line-markers' },
      { id: 'Step line', icon: 'step-line' }
    ]
  },
  {
    id: 'areas',
    items: [
      { id: 'Area', icon: 'area-chart' },
      { id: 'HLC area', icon: 'hlc-area' },
      { id: 'Baseline', icon: 'baseline' }
    ]
  },
  {
    id: 'vertical',
    items: [
      { id: 'Columns', icon: 'columns' },
      { id: 'High-low', icon: 'high-low' }
    ]
  },
  {
    id: 'profiles',
    items: [
      { id: 'Volume footprint', icon: 'volume-footprint' },
      { id: 'Time price opportunity', icon: 'tpo' },
      { id: 'Session volume profile', icon: 'session-vp' }
    ]
  },
  {
    id: 'derived',
    items: [
      { id: 'Heikin Ashi', icon: 'heikin-ashi' },
      { id: 'Renko', icon: 'renko' },
      { id: 'Line break', icon: 'line-break' },
      { id: 'Kagi', icon: 'kagi' },
      { id: 'Point & figure', icon: 'point-figure' },
      { id: 'Range', icon: 'range-bars' }
    ]
  }
];

export const CHART_STYLES = CHART_STYLE_SECTIONS.flatMap((s) => s.items);
export const KINDS = CHART_STYLES.map((s) => s.id);
export const CHART_STYLE_ICON_MAP = Object.fromEntries(CHART_STYLES.map((s) => [s.id, s.icon]));

const UP_COLOR = '#089981';
const DOWN_COLOR = '#f23645';

function barVol(b) {
  const rv = Number(b.real_volume);
  if (Number.isFinite(rv) && rv > 0) return rv;
  const tv = Number(b.tick_volume);
  if (Number.isFinite(tv) && tv > 0) return tv;
  const sm = Number(b.samples);
  if (Number.isFinite(sm) && sm > 0) return sm;
  return Math.max(1, Math.round((Math.abs(b.high - b.low) + 0.05) * 100));
}

function estimateAtr(bars, period = 14) {
  if (!bars.length) return 1;
  let sum = 0;
  let count = 0;
  const start = Math.max(0, bars.length - Math.max(period * 3, 40));
  for (let i = start; i < bars.length; i++) {
    const b = bars[i];
    const prevClose = i > 0 ? bars[i - 1].close : b.open;
    const tr = Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
    if (Number.isFinite(tr) && tr > 0) {
      sum += tr;
      count++;
    }
  }
  const avg = count ? sum / count : 1;
  return Math.max(0.05, Number(avg.toFixed(2)));
}

/** Ensure strictly increasing timestamps for derived chart types (Renko, Kagi, P&F, etc.). */
function ensureAscendingTimes(items, minStep = 1) {
  let prev = -Infinity;
  return items.map((item) => {
    let t = Math.trunc(Number(item.time) || 0);
    if (t <= prev) t = prev + minStep;
    prev = t;
    return { ...item, time: t };
  });
}

/** TradingView Hollow Candles: color by close vs previous close; hollow when close >= open, filled when close < open. */
export function toHollowCandles(bars) {
  return bars.map((b, i) => {
    const prevClose = i > 0 ? bars[i - 1].close : b.open;
    const trendUp = b.close >= prevClose;
    const bodyUp = b.close >= b.open;
    const stroke = trendUp ? UP_COLOR : DOWN_COLOR;
    return {
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      color: bodyUp ? 'transparent' : stroke,
      borderColor: stroke,
      wickColor: stroke
    };
  });
}

/** Volume Candles: attaches normalized relative volume ratio [0.28..1.85] for variable-width candle bodies. */
export function toVolumeCandles(bars, lookback = 20) {
  const vols = bars.map(barVol);
  return bars.map((b, i) => {
    const start = Math.max(0, i - lookback + 1);
    let sum = 0;
    for (let j = start; j <= i; j++) sum += vols[j];
    const avg = sum / Math.max(1, i - start + 1);
    const ratio = avg > 0 ? Math.max(0.28, Math.min(1.85, vols[i] / avg)) : 1;
    return {
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: vols[i],
      volRatio: ratio
    };
  });
}

/** HLC Area: High, Low, Close triplet for dual-shaded High-Close & Close-Low bands. */
export function toHlcArea(bars) {
  return bars.map((b) => ({
    time: b.time,
    high: b.high,
    low: b.low,
    close: b.close
  }));
}

/** High-Low range bars without open/close ticks. */
export function toHighLow(bars) {
  return bars.map((b) => ({
    time: b.time,
    high: b.high,
    low: b.low,
    close: b.close,
    up: b.close >= b.open
  }));
}

/** Columns: price close histogram colored by bar direction. */
export function toColumns(bars) {
  return bars.map((b) => ({
    time: b.time,
    value: b.close,
    color: b.close >= b.open ? 'rgba(8, 153, 129, 0.72)' : 'rgba(242, 54, 69, 0.72)'
  }));
}

/** Volume Footprint: distributes bar volume across price rows into estimated bid/ask buy-sell footprint cells. */
export function toVolumeFootprint(bars, rowsPerBar = 5) {
  return bars.map((b) => {
    const vol = barVol(b);
    const range = Math.max(1e-4, b.high - b.low);
    const bodyBias = Math.max(-0.85, Math.min(0.85, (b.close - b.open) / range));
    const step = range / rowsPerBar;
    const levels = [];
    let totalBuy = 0;
    let totalSell = 0;
    for (let r = 0; r < rowsPerBar; r++) {
      const priceMid = b.low + step * (r + 0.5);
      // Bell-curve weighting toward close/body center
      const distClose = Math.abs(priceMid - (b.open + b.close) / 2) / range;
      const weight = Math.max(0.12, 1 - distClose * 0.9);
      const cellVol = (vol / rowsPerBar) * weight;
      const posRatio = (r + 0.5) / rowsPerBar;
      const buyShare = Math.max(0.15, Math.min(0.85, 0.5 + bodyBias * 0.35 + (posRatio - 0.5) * 0.16));
      const buy = Math.round(cellVol * buyShare);
      const sell = Math.max(0, Math.round(cellVol * (1 - buyShare)));
      totalBuy += buy;
      totalSell += sell;
      levels.push({
        low: b.low + step * r,
        high: b.low + step * (r + 1),
        mid: priceMid,
        buy,
        sell,
        imbalance: buy > sell * 1.65 ? 'buy' : sell > buy * 1.65 ? 'sell' : null
      });
    }
    return {
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: vol,
      delta: totalBuy - totalSell,
      levels
    };
  });
}

/** Group bars into UTC day sessions (or equal chunks for daily+ frames) for TPO & Session Volume Profile. */
function groupSessions(bars) {
  if (!bars.length) return [];
  const step = bars.length > 1 ? Math.max(1, bars[1].time - bars[0].time) : 300;
  const sessionSec = step >= 86400 ? 86400 * 21 : 86400; // daily session for intraday, monthly chunk for daily+
  const groups = [];
  let curKey = null;
  let cur = null;
  for (let i = 0; i < bars.length; i++) {
    const key = Math.floor(bars[i].time / sessionSec);
    if (key !== curKey) {
      curKey = key;
      cur = { key, startIdx: i, endIdx: i, bars: [] };
      groups.push(cur);
    }
    cur.endIdx = i;
    cur.bars.push(bars[i]);
  }
  return groups;
}

/** Time Price Opportunity (TPO / Market Profile): attaches per-session price-time distribution blocks + POC. */
export function toTpoProfile(bars, numBins = 16) {
  const sessions = groupSessions(bars);
  const out = bars.map((b) => ({
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    profile: null
  }));
  for (const s of sessions) {
    let hi = -Infinity;
    let lo = Infinity;
    for (const b of s.bars) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    const span = Math.max(0.05, hi - lo);
    const binSize = span / numBins;
    const bins = Array.from({ length: numBins }, (_, idx) => ({
      low: lo + idx * binSize,
      high: lo + (idx + 1) * binSize,
      count: 0,
      letters: ''
    }));
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    s.bars.forEach((b, bi) => {
      const ch = alphabet[bi % alphabet.length];
      for (let k = 0; k < numBins; k++) {
        if (b.low <= bins[k].high && b.high >= bins[k].low) {
          bins[k].count++;
          if (bins[k].letters.length < 18) bins[k].letters += ch;
        }
      }
    });
    let maxCount = 1;
    let pocIdx = 0;
    bins.forEach((bin, idx) => {
      if (bin.count > maxCount) {
        maxCount = bin.count;
        pocIdx = idx;
      }
    });
    const poc = (bins[pocIdx].low + bins[pocIdx].high) / 2;
    out[s.startIdx].profile = {
      startIdx: s.startIdx,
      endIdx: s.endIdx,
      spanBars: s.endIdx - s.startIdx + 1,
      poc,
      maxCount,
      bins
    };
  }
  return out;
}

/** Session Volume Profile: per-session horizontal volume histogram with Up/Down split, POC, and 70% Value Area. */
export function toSessionVolumeProfile(bars, numBins = 18) {
  const sessions = groupSessions(bars);
  const out = bars.map((b) => ({
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    profile: null
  }));
  for (const s of sessions) {
    let hi = -Infinity;
    let lo = Infinity;
    for (const b of s.bars) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    const span = Math.max(0.05, hi - lo);
    const binSize = span / numBins;
    const bins = Array.from({ length: numBins }, (_, idx) => ({
      low: lo + idx * binSize,
      high: lo + (idx + 1) * binSize,
      upVol: 0,
      downVol: 0,
      total: 0
    }));
    let totalSessionVol = 0;
    for (const b of s.bars) {
      const v = barVol(b);
      const isUp = b.close >= b.open;
      const touched = [];
      for (let k = 0; k < numBins; k++) {
        if (b.low <= bins[k].high && b.high >= bins[k].low) touched.push(k);
      }
      const share = v / Math.max(1, touched.length);
      for (const k of touched) {
        if (isUp) bins[k].upVol += share;
        else bins[k].downVol += share;
        bins[k].total += share;
        totalSessionVol += share;
      }
    }
    let maxVol = 1;
    let pocIdx = 0;
    bins.forEach((bin, idx) => {
      if (bin.total > maxVol) {
        maxVol = bin.total;
        pocIdx = idx;
      }
    });
    // Expand 70% Value Area outward from POC
    let vaVol = bins[pocIdx].total;
    let vaLoIdx = pocIdx;
    let vaHiIdx = pocIdx;
    const targetVa = totalSessionVol * 0.7;
    while (vaVol < targetVa && (vaLoIdx > 0 || vaHiIdx < numBins - 1)) {
      const nextLo = vaLoIdx > 0 ? bins[vaLoIdx - 1].total : -1;
      const nextHi = vaHiIdx < numBins - 1 ? bins[vaHiIdx + 1].total : -1;
      if (nextHi >= nextLo) {
        vaHiIdx++;
        vaVol += bins[vaHiIdx].total;
      } else {
        vaLoIdx--;
        vaVol += bins[vaLoIdx].total;
      }
    }
    out[s.startIdx].profile = {
      startIdx: s.startIdx,
      endIdx: s.endIdx,
      spanBars: s.endIdx - s.startIdx + 1,
      poc: (bins[pocIdx].low + bins[pocIdx].high) / 2,
      vah: bins[vaHiIdx].high,
      val: bins[vaLoIdx].low,
      maxVol,
      bins
    };
  }
  return out;
}

/** True Renko bricks (ATR auto-sized if boxSize omitted). */
export function toRenko(bars, boxSize = null) {
  if (!bars.length) return [];
  const box = Number.isFinite(boxSize) && boxSize > 0 ? boxSize : estimateAtr(bars, 14);
  const bricks = [];
  let ref = Math.round(bars[0].close / box) * box;
  let dir = 0; // 1 up, -1 down

  for (const b of bars) {
    const price = b.close;
    let guard = 0;
    while (guard++ < 40) {
      if (dir >= 0 && price >= ref + box) {
        const next = ref + box;
        bricks.push({ time: b.time, open: ref, high: next, low: ref, close: next });
        ref = next;
        dir = 1;
      } else if (dir <= 0 && price <= ref - box) {
        const next = ref - box;
        bricks.push({ time: b.time, open: ref, high: ref, low: next, close: next });
        ref = next;
        dir = -1;
      } else if (dir === 1 && price <= ref - box * 2) {
        // Reversal down requires 2 bricks from top
        const start = ref - box;
        const next = start - box;
        bricks.push({ time: b.time, open: start, high: start, low: next, close: next });
        ref = next;
        dir = -1;
      } else if (dir === -1 && price >= ref + box * 2) {
        // Reversal up requires 2 bricks from bottom
        const start = ref + box;
        const next = start + box;
        bricks.push({ time: b.time, open: start, high: next, low: start, close: next });
        ref = next;
        dir = 1;
      } else {
        break;
      }
    }
  }
  if (!bricks.length) {
    const b = bars.at(-1);
    bricks.push({ time: b.time, open: b.open, high: Math.max(b.open, b.close), low: Math.min(b.open, b.close), close: b.close });
  }
  return ensureAscendingTimes(bricks);
}

/** True 3-Line Break blocks. */
export function toLineBreak(bars, lineCount = 3) {
  if (!bars.length) return [];
  const blocks = [];
  const first = bars[0];
  let dir = first.close >= first.open ? 1 : -1;
  blocks.push({
    time: first.time,
    open: first.open,
    close: first.close,
    high: Math.max(first.open, first.close),
    low: Math.min(first.open, first.close)
  });

  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const last = blocks.at(-1);
    const window = blocks.slice(-lineCount);
    const hiN = Math.max(...window.map((x) => Math.max(x.open, x.close)));
    const loN = Math.min(...window.map((x) => Math.min(x.open, x.close)));

    if (dir === 1) {
      if (b.close > last.close) {
        blocks.push({ time: b.time, open: last.close, close: b.close, high: b.close, low: last.close });
      } else if (b.close < loN) {
        blocks.push({ time: b.time, open: last.open, close: b.close, high: last.open, low: b.close });
        dir = -1;
      }
    } else {
      if (b.close < last.close) {
        blocks.push({ time: b.time, open: last.close, close: b.close, high: last.close, low: b.close });
      } else if (b.close > hiN) {
        blocks.push({ time: b.time, open: last.open, close: b.close, high: b.close, low: last.open });
        dir = 1;
      }
    }
  }
  return ensureAscendingTimes(blocks);
}

/** True Kagi reversal chart segments (thick green Yang when above prior shoulder, thin red Yin when below prior waist). */
export function toKagi(bars, reversal = null) {
  if (!bars.length) return [];
  const rev = Number.isFinite(reversal) && reversal > 0 ? reversal : estimateAtr(bars, 14) * 1.5;
  const cols = [];
  let startPrice = bars[0].close;
  let endPrice = bars[0].close;
  let dir = 0;
  let lastShoulder = startPrice;
  let lastWaist = startPrice;
  let yang = true;
  let colTime = bars[0].time;

  for (let i = 1; i < bars.length; i++) {
    const p = bars[i].close;
    const t = bars[i].time;
    if (dir === 0) {
      if (Math.abs(p - startPrice) >= rev) {
        dir = p > startPrice ? 1 : -1;
        endPrice = p;
        yang = dir > 0;
        colTime = t;
      }
      continue;
    }
    if (dir === 1) {
      if (p > endPrice) {
        endPrice = p;
        if (endPrice > lastShoulder) yang = true;
      } else if (p <= endPrice - rev) {
        cols.push({
          time: colTime,
          open: startPrice,
          close: endPrice,
          high: Math.max(startPrice, endPrice),
          low: Math.min(startPrice, endPrice),
          yang,
          dir: 1,
          switchPrice: yang && startPrice < lastShoulder && endPrice > lastShoulder ? lastShoulder : null
        });
        lastShoulder = endPrice;
        startPrice = endPrice;
        endPrice = p;
        dir = -1;
        if (endPrice < lastWaist) yang = false;
        colTime = t;
      }
    } else {
      if (p < endPrice) {
        endPrice = p;
        if (endPrice < lastWaist) yang = false;
      } else if (p >= endPrice + rev) {
        cols.push({
          time: colTime,
          open: startPrice,
          close: endPrice,
          high: Math.max(startPrice, endPrice),
          low: Math.min(startPrice, endPrice),
          yang,
          dir: -1,
          switchPrice: !yang && startPrice > lastWaist && endPrice < lastWaist ? lastWaist : null
        });
        lastWaist = endPrice;
        startPrice = endPrice;
        endPrice = p;
        dir = 1;
        if (endPrice > lastShoulder) yang = true;
        colTime = t;
      }
    }
  }
  cols.push({
    time: colTime,
    open: startPrice,
    close: endPrice,
    high: Math.max(startPrice, endPrice),
    low: Math.min(startPrice, endPrice),
    yang,
    dir: dir || 1,
    switchPrice: null
  });
  return ensureAscendingTimes(cols);
}

/** True Point & Figure X/O column data. */
export function toPointAndFigure(bars, boxSize = null, reversalBoxes = 3) {
  if (!bars.length) return [];
  const box = Number.isFinite(boxSize) && boxSize > 0 ? boxSize : estimateAtr(bars, 14) * 1.05;
  const rev = box * Math.max(1, reversalBoxes);
  const cols = [];

  let dir = 1; // 1 = X (up), -1 = O (down)
  let colLow = Math.floor(bars[0].low / box) * box;
  let colHigh = Math.max(colLow + box, Math.ceil(bars[0].high / box) * box);
  let colTime = bars[0].time;

  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (dir === 1) {
      if (b.high >= colHigh + box) {
        colHigh = Math.floor(b.high / box) * box;
      } else if (b.low <= colHigh - rev) {
        cols.push({
          time: colTime,
          type: 'X',
          low: colLow,
          high: colHigh,
          close: colHigh,
          box
        });
        dir = -1;
        colHigh = colHigh - box;
        colLow = Math.min(colHigh - box, Math.ceil(b.low / box) * box);
        colTime = b.time;
      }
    } else {
      if (b.low <= colLow - box) {
        colLow = Math.ceil(b.low / box) * box;
      } else if (b.high >= colLow + rev) {
        cols.push({
          time: colTime,
          type: 'O',
          low: colLow,
          high: colHigh,
          close: colLow,
          box
        });
        dir = 1;
        colLow = colLow + box;
        colHigh = Math.max(colLow + box, Math.floor(b.high / box) * box);
        colTime = b.time;
      }
    }
  }
  cols.push({
    time: colTime,
    type: dir === 1 ? 'X' : 'O',
    low: colLow,
    high: colHigh,
    close: dir === 1 ? colHigh : colLow,
    box
  });
  return ensureAscendingTimes(cols);
}

/** True Range Bars: each bar completes once high - low reaches rangeSize. */
export function toRangeBars(bars, rangeSize = null) {
  if (!bars.length) return [];
  const step = Number.isFinite(rangeSize) && rangeSize > 0 ? rangeSize : estimateAtr(bars, 14) * 1.25;
  const out = [];
  let cur = {
    time: bars[0].time,
    open: bars[0].open,
    high: bars[0].open,
    low: bars[0].open,
    close: bars[0].open
  };

  for (const b of bars) {
    const pts = b.close >= b.open ? [b.open, b.low, b.high, b.close] : [b.open, b.high, b.low, b.close];
    for (const p of pts) {
      cur.high = Math.max(cur.high, p);
      cur.low = Math.min(cur.low, p);
      cur.close = p;
      let guard = 0;
      while (cur.high - cur.low >= step && guard++ < 25) {
        const up = p >= cur.open;
        const barHigh = up ? cur.low + step : cur.high;
        const barLow = up ? cur.low : cur.high - step;
        const barClose = up ? barHigh : barLow;
        out.push({
          time: b.time,
          open: cur.open,
          high: barHigh,
          low: barLow,
          close: barClose
        });
        cur = {
          time: b.time,
          open: barClose,
          high: Math.max(barClose, p),
          low: Math.min(barClose, p),
          close: p
        };
      }
    }
  }
  out.push(cur);
  return ensureAscendingTimes(out);
}

/** Master transform dispatcher for all 21 TradingView chart styles. */
export function transformBarsForKind(kind, bars) {
  if (!Array.isArray(bars) || !bars.length) return [];
  switch (kind) {
    case 'Hollow candles':
      return toHollowCandles(bars);
    case 'Volume candles':
      return toVolumeCandles(bars);
    case 'Line':
    case 'Line with markers':
    case 'Step line':
    case 'Area':
    case 'Baseline':
      return bars.map((b) => ({ time: b.time, value: b.close }));
    case 'HLC area':
      return toHlcArea(bars);
    case 'Columns':
      return toColumns(bars);
    case 'High-low':
      return toHighLow(bars);
    case 'Volume footprint':
      return toVolumeFootprint(bars);
    case 'Time price opportunity':
      return toTpoProfile(bars);
    case 'Session volume profile':
      return toSessionVolumeProfile(bars);
    case 'Heikin Ashi':
      return heikin(bars).map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
    case 'Renko':
      return toRenko(bars);
    case 'Line break':
      return toLineBreak(bars);
    case 'Kagi':
      return toKagi(bars);
    case 'Point & figure':
      return toPointAndFigure(bars);
    case 'Range':
      return toRangeBars(bars);
    case 'Bars':
    case 'Candles':
    default:
      return bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
  }
}
