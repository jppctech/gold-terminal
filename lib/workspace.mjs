import { FRAMES, nextBucket, position } from './market.mjs';
import { INDICATORS } from './indicators.mjs';
import { isTvDrawing } from './tv-drawings.mjs';
import { KINDS } from './chart-styles.mjs';
import { sessionSettings } from './trading-sessions.mjs';

export { KINDS };
export const MAX_BARS = 100000;
export const DRAW_TYPES = ['trend', 'ray', 'horizontal', 'vertical', 'box', 'ellipse', 'channel', 'fib', 'arrow', 'range', 'text', 'long', 'short'];

const INDICATOR_MAP = new Map(INDICATORS.map(([id, , def]) => [id, def]));
const BAR_FIELDS = ['time', 'open', 'high', 'low', 'close', 'samples', 'source', 'tick_volume', 'spread', 'real_volume'];

// The chart buffer is sorted by Unix time. Reuse it for hover lookups and
// broker corrections instead of indexing the entire history after every tick.
export function barIndexAt(bars, time) {
  if (!Number.isFinite(time)) return -1;
  let lo = 0, hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time === time) return mid;
    if (bars[mid].time < time) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function refreshTail(old, incoming, max) {
  const first = incoming[0].time;
  const offset = first > old.at(-1).time ? old.length : barIndexAt(old, first);
  if (offset < 0) return null;
  let next = old;
  for (let i = 0; i < incoming.length; i++) {
    const b = incoming[i], j = offset + i;
    if (j < old.length) {
      const a = old[j];
      if (a.time !== b.time) return null; // Gap, insertion or out-of-order update.
      if (a === b || BAR_FIELDS.every((key) => a[key] === b[key])) continue;
    } else if (i && incoming[i - 1].time >= b.time) return null;
    if (next === old) next = old.slice();
    next[j] = b;
  }
  return next.length > max ? next.slice(-max) : next;
}

/** Merge incoming candles into current client buffer; older paging keeps older bars when exceeding max. */
export function mergeCandles(old, incoming, mode = 'refresh', max = MAX_BARS) {
  if (!incoming.length && old.length <= max) return old;
  if (mode === 'refresh' && old.length && incoming.length) {
    const next = refreshTail(old, incoming, max);
    if (next) return next;
  }
  const m = new Map(old.map((b) => [b.time, b]));
  for (const b of incoming) {
    if (mode !== 'older' || !m.has(b.time)) m.set(b.time, b);
  }
  const out = [...m.values()].sort((a, b) => a.time - b.time);
  const result = out.length > max ? (mode === 'older' ? out.slice(0, max) : out.slice(-max)) : out;
  return old.length === result.length && old.every((b, i) => BAR_FIELDS.every((k) => b[k] === result[i][k])) ? old : result;
}

export function seriesChange(previous, next) {
  if (!previous.length || next.length < previous.length) return 'replace';
  for (let i = 0; i < previous.length - 1; i++) {
    const a = previous[i];
    const b = next[i];
    if (a === b) continue;
    if (a.time !== b.time || a.open !== b.open || a.high !== b.high || a.low !== b.low || a.close !== b.close ||
        a.value !== b.value || a.color !== b.color) {
      return 'replace';
    }
  }
  return previous.at(-1).time === next[previous.length - 1]?.time ? 'tail' : 'replace';
}

export function quickPosition(side, entry, stopDistance, rr, time, frame) {
  if (![entry, stopDistance, rr, time].every(Number.isFinite) || stopDistance <= 0 || rr <= 0 || !FRAMES.includes(frame)) return null;
  const sign = side === 'long' ? 1 : side === 'short' ? -1 : 0;
  const round = (x) => Math.round(x * 100) / 100;
  const stop = round(entry - sign * stopDistance);
  const target = round(entry + sign * stopDistance * rr);
  if (!position(side, entry, stop, target)) return null;
  let end = time;
  for (let i = 0; i < 12; i++) end = nextBucket(end, frame);
  return [{ time, price: entry }, { time: end, price: stop }, { time: end, price: target }];
}

export function replayBars(bars, cutoff) {
  return cutoff == null ? bars : bars.filter((b) => b.time <= cutoff);
}

export function drawingVisible(d, frame, cutoff = null) {
  return !d.hidden && (!d.frameOnly || d.frameOnly === frame) && (cutoff === null || d.points.every((p) => p.time <= cutoff));
}

export function drawingHistory(state, action) {
  switch (action.type) {
    case 'init':
      return { past: [], present: action.value ?? [], future: [] };
    case 'set': {
      const next = typeof action.value === 'function' ? action.value(state.present) : action.value;
      if (next === state.present) return state;
      return { past: [...state.past.slice(-49), state.present], present: next, future: [] };
    }
    case 'undo':
      return state.past.length
        ? { past: state.past.slice(0, -1), present: state.past.at(-1), future: [state.present, ...state.future] }
        : state;
    case 'redo':
      return state.future.length
        ? { past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1) }
        : state;
    default:
      return state;
  }
}

export function normalizeSingleDrawing(d) {
  const needed = ['horizontal', 'vertical', 'text'].includes(d?.type) ? 1 : ['long', 'short', 'channel'].includes(d?.type) ? 3 : 2;
  if (
    !d ||
    !DRAW_TYPES.includes(d.type) ||
    typeof d.id !== 'string' ||
    !Array.isArray(d.points) ||
    d.points.length !== needed ||
    !d.points.every((p) => Number.isSafeInteger(p.time) && p.time > 0 && Number.isFinite(p.price) && p.price > 0)
  ) {
    throw Error('Invalid drawing object');
  }
  return {
    ...d,
    ...drawingStyle(d),
    text: String(d.text || '').slice(0, 200),
    riskBudget: Number.isFinite(d.riskBudget) && d.riskBudget > 0 ? d.riskBudget : undefined,
    locked: !!d.locked,
    hidden: !!d.hidden,
    frameOnly: FRAMES.includes(d.frameOnly) ? d.frameOnly : null
  };
}

export function normalizeDrawings(items) {
  if (!Array.isArray(items) || items.length > 1000) throw Error('Invalid drawings');
  return items.map(normalizeSingleDrawing);
}

/** Fault-tolerant parser for persisted workspaces; drops only corrupt entries rather than wiping valid state. */
export function parseWorkspace(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw || '{}');
    } catch {
      return { data: {}, droppedDrawings: 0, parseError: true };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { data: {}, droppedDrawings: 0, parseError: true };
  }
  const data = {};
  if (FRAMES.includes(obj.frame)) data.frame = obj.frame;
  if (KINDS.includes(obj.kind)) data.kind = obj.kind;
  if (Array.isArray(obj.favKinds)) data.favKinds = obj.favKinds.filter((k) => KINDS.includes(k)).slice(0, 8);
  if (Array.isArray(obj.favorites)) data.favorites = obj.favorites.filter((f) => FRAMES.includes(f)).slice(0, 10);
  if (Number.isFinite(obj.sideWidth)) data.sideWidth = Math.min(430, Math.max(255, obj.sideWidth));
  if (['light', 'dark'].includes(obj.theme)) data.theme = obj.theme;
  if (typeof obj.zone === 'string' && obj.zone) {
    try { new Intl.DateTimeFormat('en', { timeZone: obj.zone }); data.zone = obj.zone; } catch {}
  }
  for (const key of ['logScale', 'invertScale', 'drawToolsOpen', 'reduceMotion']) {
    if (typeof obj[key] === 'boolean') data[key] = obj[key];
  }
  if (typeof obj.grid === 'boolean') data.grid = obj.grid;
  if (obj.sessionRanges) data.sessionRanges = sessionSettings(obj.sessionRanges);
  if (typeof obj.magnet === 'boolean') data.magnet = obj.magnet ? 'strong' : 'off';
  if (['off', 'weak', 'strong'].includes(obj.magnet)) data.magnet = obj.magnet;
  if (typeof obj.stayInDrawingMode === 'boolean') data.stayInDrawingMode = obj.stayInDrawingMode;
  if (typeof obj.lockAllDrawings === 'boolean') data.lockAllDrawings = obj.lockAllDrawings;
  if (typeof obj.showFavBar === 'boolean') data.showFavBar = obj.showFavBar;
  if (typeof obj.tvShortcutsOnly === 'boolean') data.tvShortcutsOnly = obj.tvShortcutsOnly;
  if (Array.isArray(obj.favTools)) data.favTools = obj.favTools.filter((t) => typeof t === 'string' && t).slice(0, 16);
  if (typeof obj.showDrawings === 'boolean') data.showDrawings = obj.showDrawings;
  if (typeof obj.showIndicators === 'boolean') data.showIndicators = obj.showIndicators;
  if (typeof obj.panel === 'boolean') data.panel = obj.panel;
  if (Number.isFinite(obj.account) && obj.account > 0) data.account = obj.account;
  if (Number.isFinite(obj.riskPct) && obj.riskPct >= 0 && obj.riskPct <= 100) data.riskPct = obj.riskPct;

  if (Array.isArray(obj.indicators)) {
    data.indicators = obj.indicators
      .filter((i) => i && INDICATOR_MAP.has(i.id))
      .slice(0, 20)
      .map((i) => {
        const def = INDICATOR_MAP.get(i.id);
        return { id: i.id, period: def === 0 ? 0 : Math.min(500, Math.max(2, Math.trunc(Number(i.period) || def))) };
      });
  }

  if (Array.isArray(obj.pineScripts)) {
    data.pineScripts = obj.pineScripts
      .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.code === 'string')
      .slice(0, 50)
      .map((s) => ({
        id: s.id.slice(0, 80),
        name: s.name.slice(0, 160),
        code: s.code.slice(0, 60000),
        enabled: !!s.enabled,
        inputs: s.inputs && typeof s.inputs === 'object' && !Array.isArray(s.inputs) ? s.inputs : {},
        updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : Date.now()
      }));
  }

  if (Array.isArray(obj.alerts)) {
    data.alerts = obj.alerts
      .filter(
        (a) =>
          a &&
          typeof a.id === 'string' &&
          ['above', 'below'].includes(a.direction) &&
          Number.isFinite(a.price) &&
          a.price > 0
      )
      .slice(0, 200);
  }

  for (const [field, key] of [['instrumentAlerts', 'alerts'], ['instrumentDrawings', 'drawings']]) {
    if (!obj[field] || typeof obj[field] !== 'object') continue;
    data[field] = Object.fromEntries(Object.entries(obj[field]).filter(([id]) => /^[a-f\d]{24}$/.test(id)).slice(0, 200)
      .map(([id, value]) => [id, parseWorkspace({ [key]: value }).data[key] || []]));
  }

  let droppedDrawings = 0;
  if (Array.isArray(obj.drawings)) {
    const valid = [];
    for (const item of obj.drawings.slice(0, 1000)) {
      try {
        if (isTvDrawing(item)) {
          if (item.points.length >= 1 && item.points.every((p) => p && Number.isFinite(p.price) && p.price > 0 && p.time != null)) {
            valid.push(item);
          } else {
            droppedDrawings++;
          }
        } else {
          valid.push(normalizeSingleDrawing(item));
        }
      } catch {
        droppedDrawings++;
      }
    }
    data.drawings = valid;
  }

  return { data, droppedDrawings, parseError: false };
}

// Latest observed broker quote, not a replacement for authoritative OHLC.
// Do not fill missing intervals or synthesize session-based candles.
export function applyLiveQuote(bars, quote, frame, now = Date.now()) {
  if (!bars.length || !quote || !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.time)) return bars;
  const age = now - (quote.time_msc ?? quote.time * 1000);
  if (age > 15000 || age < -5000) return bars;
  const last = bars.at(-1);
  const end = nextBucket(last.time, frame);
  if (quote.time < last.time) return bars;
  if (quote.time < end) {
    if (last.close === quote.price) return bars;
    const next = { ...last, close: quote.price, high: Math.max(last.high, quote.price), low: Math.min(last.low, quote.price) };
    const updated = bars.slice();
    updated[updated.length - 1] = next;
    return updated;
  }
  if (['1D', '1W', '1M', '3M', '6M', '1Y'].includes(frame)) return bars;
  const step = end - last.time;
  const time = last.time + Math.floor((quote.time - last.time) / step) * step;
  const next = { time, open: quote.price, high: quote.price, low: quote.price, close: quote.price, source: 'mt5-live-sampled', samples: 1 };
  const updated = bars.slice(Math.max(0, bars.length + 1 - MAX_BARS));
  updated.push(next);
  return updated;
}

export function candleCountdown(bar, frame, now) {
  if (!bar || !Number.isFinite(now) || !now) return null;
  const seconds = nextBucket(bar.time, frame) - Math.floor(now / 1000);
  if (seconds < 0) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const d = Math.floor(h / 24);
  return d
    ? `${d}d ${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : h
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function drawingStyle(d) {
  const hex = (v, f) => (/^#[0-9a-f]{6}$/i.test(v) ? v : f);
  const color = hex(d.color, '#d6aa60');
  return {
    color,
    fillColor: hex(d.fillColor, color),
    targetColor: hex(d.targetColor, '#089981'),
    stopColor: hex(d.stopColor, '#f23645'),
    lineWidth: [1, 2, 3, 4].includes(d.lineWidth) ? d.lineWidth : 1,
    lineStyle: ['solid', 'dashed', 'dotted'].includes(d.lineStyle) ? d.lineStyle : 'solid',
    fillOpacity: Number.isFinite(d.fillOpacity) ? Math.max(0, Math.min(0.8, d.fillOpacity)) : 0.12
  };
}
