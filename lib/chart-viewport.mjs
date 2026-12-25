import { nextBucket } from './market.mjs';

const STORAGE = 'aurum.viewport.v1:';

// Enough for the widest saved viewport (5,000 candles) plus a scroll buffer.
export const CHART_PAGE = 6000;

export function firstAtOrAfter(points, time) {
  let lo = 0, hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function chartWindowStart(history, depth, drawings) {
  if (history.length <= depth) return 0;
  let start = history.length - depth;
  // Keep anchors in the chart's real time scale, including gaps in sessions.
  for (const drawing of drawings) {
    for (const point of drawing.points || []) {
      if (Number.isFinite(point.time) && point.time < history[start].time && point.time >= history[0].time) {
        start = Math.max(0, firstAtOrAfter(history, point.time) - 1);
      }
    }
  }
  return start;
}

/** Resolve the candle covering the cursor, even when the source frame is smaller.
 * Don't snap to an unrelated bar across gaps (holidays or a different session). */
export function linkedCandle(data, time, frame) {
  if (!Number.isFinite(time) || !data.length) return null;
  let lo = 0;
  let hi = data.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (data[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  const item = data[lo - 1];
  if (!item) return null;
  let end = nextBucket(item.time, frame);
  if (frame === '1M') {
    // Broker-local midnight can fall on the previous UTC day.
    const month = new Date((item.time + 43200) * 1000);
    const start = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1) / 1000;
    end = nextBucket(start, frame) + (item.time - start);
  }
  return time < end ? item : null;
}

export function captureViewport(range, latestIndex, scale, latestPrice, logarithmic = false) {
  if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to) || range.to <= range.from) return null;
  const saved = { span: range.to - range.from, padding: Math.max(0, Math.min(80, range.to - latestIndex)) };
  if (scale && scale.from > 0 && scale.to > scale.from && latestPrice > 0) {
    const transform = logarithmic ? Math.log : (price) => price;
    const anchor = transform(latestPrice);
    saved.vertical = { lower: transform(scale.from) - anchor, upper: transform(scale.to) - anchor };
  }
  return saved;
}

export function restoreViewport(saved, latestIndex, latestPrice, logarithmic = false) {
  const span = Number.isFinite(saved?.span) ? Math.max(2, Math.min(5000, saved.span)) : 120;
  const padding = Number.isFinite(saved?.padding) ? Math.max(0, Math.min(span * 0.45, saved.padding)) : 8;
  const to = latestIndex + padding;
  const from = saved ? to - span : Math.max(0, to - span);
  const { lower, upper } = saved?.vertical || {};
  let priceRange = null;
  if (Number.isFinite(lower) && Number.isFinite(upper) && upper > lower && latestPrice > 0) {
    const spanPrice = upper - lower;
    const bottom = Math.max(spanPrice * 0.04, Math.min(spanPrice * 0.96, -lower));
    const anchor = logarithmic ? Math.log(latestPrice) : latestPrice;
    const rangeLow = anchor - bottom;
    const rangeHigh = rangeLow + spanPrice;
    const low = logarithmic ? Math.exp(rangeLow) : Math.max(latestPrice * 0.001, rangeLow);
    const high = logarithmic ? Math.exp(rangeHigh) : rangeHigh;
    if (Number.isFinite(low) && Number.isFinite(high) && low < latestPrice && high > latestPrice) priceRange = { from: low, to: high };
  }
  return { range: { from, to }, priceRange };
}

export function loadViewport(key) {
  if (!key) return null;
  try { return JSON.parse(localStorage.getItem(STORAGE + key) || 'null'); }
  catch { return null; }
}

/** A reset affects the current chart only. Replay may inherit live zoom, but
 * adjustments during playback are always stored separately. */
export function viewportForFit(previous, current) {
  if (previous && previous.key === current.key && previous.resetKey !== current.resetKey) {
    saveViewport(current.key, null);
    return null;
  }
  const saved = loadViewport(current.key);
  if (!saved && current.replay && previous && !previous.replay && previous.frame === current.frame) {
    return loadViewport(previous.key);
  }
  return saved;
}

export function saveViewport(key, viewport) {
  if (!key) return;
  try {
    if (viewport) localStorage.setItem(STORAGE + key, JSON.stringify(viewport));
    else localStorage.removeItem(STORAGE + key);
  } catch {}
}
