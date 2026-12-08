import { FRAMES, position } from './market.mjs';
import { parseDrawings, defaultStyleFor, findOverlaySpec } from 'lightweight-charts-drawing';

export const DEFAULT_FAVORITE_TOOLS = [
  'trend-line',
  'horizontal-line',
  'rectangle',
  'fib-retracement',
  'long-position',
  'short-position',
  'date-and-price-range',
  'text'
];

/**
 * Complete TradingView-faithful left toolbar categories & sub-sections
 * covering all 86 lightweight-charts-drawing overlay tools.
 */
export const TOOL_GROUPS = [
  {
    id: 'cursor',
    label: 'Cursors',
    sections: [
      {
        title: 'CURSORS',
        items: [{ id: 'cursor', label: 'Crosshair', shortcut: 'C / Esc' }]
      }
    ]
  },
  {
    id: 'lines',
    label: 'Trend line tools',
    sections: [
      {
        title: 'LINES',
        items: [
          { id: 'trend-line', label: 'Trendline', shortcut: 'Alt+T' },
          { id: 'ray', label: 'Ray' },
          { id: 'info-line', label: 'Info line' },
          { id: 'extended-line', label: 'Extended line' },
          { id: 'trend-angle', label: 'Trend angle' },
          { id: 'horizontal-line', label: 'Horizontal line', shortcut: 'Alt+H' },
          { id: 'horizontal-ray', label: 'Horizontal ray', shortcut: 'Alt+J' },
          { id: 'vertical-line', label: 'Vertical line', shortcut: 'Alt+V' },
          { id: 'cross-line', label: 'Crossline', shortcut: 'Alt+C' }
        ]
      },
      {
        title: 'CHANNELS',
        items: [
          { id: 'parallel-channel', label: 'Parallel channel' },
          { id: 'regression-trend', label: 'Regression trend' },
          { id: 'flat-top-bottom', label: 'Flat top/bottom' },
          { id: 'disjoint-channel', label: 'Disjoint channel' }
        ]
      },
      {
        title: 'PITCHFORKS',
        items: [
          { id: 'pitchfork', label: 'Pitchfork' },
          { id: 'schiff-pitchfork', label: 'Schiff pitchfork' },
          { id: 'modified-schiff-pitchfork', label: 'Modified Schiff pitchfork' },
          { id: 'inside-pitchfork', label: 'Inside pitchfork' }
        ]
      }
    ]
  },
  {
    id: 'fib',
    label: 'Gann and Fibonacci tools',
    sections: [
      {
        title: 'FIBONACCI',
        items: [
          { id: 'fib-retracement', label: 'Fib retracement', shortcut: 'Alt+F' },
          { id: 'trend-based-fib-extension', label: 'Trend-based fib extension' },
          { id: 'fib-channel', label: 'Fib channel' },
          { id: 'fib-time-zone', label: 'Fib time zone' },
          { id: 'fib-speed-resistance-fan', label: 'Fib speed resistance fan' },
          { id: 'trend-based-fib-time', label: 'Trend-based fib time' },
          { id: 'fib-circles', label: 'Fib circles' },
          { id: 'fib-spiral', label: 'Fib spiral' },
          { id: 'fib-speed-resistance-arcs', label: 'Fib speed resistance arcs' },
          { id: 'fib-wedge', label: 'Fib wedge' },
          { id: 'pitchfan', label: 'Pitchfan' }
        ]
      },
      {
        title: 'GANN',
        items: [
          { id: 'gann-box', label: 'Gann box' },
          { id: 'gann-square-fixed', label: 'Gann square fixed' },
          { id: 'gann-square', label: 'Gann square' },
          { id: 'gann-fan', label: 'Gann fan' }
        ]
      }
    ]
  },
  {
    id: 'patterns',
    label: 'Patterns',
    sections: [
      {
        title: 'CHART PATTERNS',
        items: [
          { id: 'xabcd-pattern', label: 'XABCD pattern' },
          { id: 'cypher-pattern', label: 'Cypher pattern' },
          { id: 'head-and-shoulders', label: 'Head and shoulders' },
          { id: 'abcd-pattern', label: 'ABCD pattern' },
          { id: 'triangle-pattern', label: 'Triangle pattern' },
          { id: 'three-drives-pattern', label: 'Three drives pattern' }
        ]
      },
      {
        title: 'ELLIOTT WAVES',
        items: [
          { id: 'elliott-impulse', label: 'Elliott impulse wave (1·2·3·4·5)' },
          { id: 'elliott-correction', label: 'Elliott correction wave (A·B·C)' },
          { id: 'elliott-triangle', label: 'Elliott triangle wave (A·B·C·D·E)' },
          { id: 'elliott-double-combo', label: 'Elliott double combo wave (W·X·Y)' },
          { id: 'elliott-triple-combo', label: 'Elliott triple combo wave (W·X·Y·X·Z)' }
        ]
      },
      {
        title: 'CYCLES',
        items: [
          { id: 'cyclic-lines', label: 'Cyclic lines' },
          { id: 'time-cycles', label: 'Time cycles' },
          { id: 'sine-line', label: 'Sine line' }
        ]
      }
    ]
  },
  {
    id: 'positions',
    label: 'Forecasting and measurement tools',
    sections: [
      {
        title: 'PROJECTION',
        items: [
          { id: 'long-position', label: 'Long position', shortcut: 'L' },
          { id: 'short-position', label: 'Short position', shortcut: 'S' },
          { id: 'position-forecast', label: 'Position forecast' },
          { id: 'bar-pattern', label: 'Bars pattern' },
          { id: 'ghost-feed', label: 'Ghost feed' },
          { id: 'sector', label: 'Sector' }
        ]
      },
      {
        title: 'VOLUME-BASED',
        items: [
          { id: 'anchored-vwap', label: 'Anchored VWAP' },
          { id: 'fixed-range-volume-profile', label: 'Fixed range volume profile' },
          { id: 'anchored-volume-profile', label: 'Anchored volume profile' }
        ]
      },
      {
        title: 'MEASURERS',
        items: [
          { id: 'price-range', label: 'Price range' },
          { id: 'date-range', label: 'Date range' },
          { id: 'date-and-price-range', label: 'Date and price range', shortcut: 'R' }
        ]
      }
    ]
  },
  {
    id: 'shapes',
    label: 'Geometric shapes',
    sections: [
      {
        title: 'BRUSHES',
        items: [
          { id: 'brush', label: 'Brush' },
          { id: 'highlighter', label: 'Highlighter' }
        ]
      },
      {
        title: 'ARROWS',
        items: [
          { id: 'arrow-marker', label: 'Arrow marker' },
          { id: 'arrow', label: 'Arrow' },
          { id: 'arrow-mark-up', label: 'Arrow mark up' },
          { id: 'arrow-mark-down', label: 'Arrow mark down' }
        ]
      },
      {
        title: 'SHAPES',
        items: [
          { id: 'rectangle', label: 'Rectangle', shortcut: 'Alt+Shift+R' },
          { id: 'rotated-rectangle', label: 'Rotated rectangle' },
          { id: 'path', label: 'Path' },
          { id: 'circle', label: 'Circle' },
          { id: 'ellipse', label: 'Ellipse' },
          { id: 'polyline', label: 'Polyline' },
          { id: 'triangle', label: 'Triangle' },
          { id: 'arc', label: 'Arc' },
          { id: 'curve', label: 'Curve' },
          { id: 'double-curve', label: 'Double curve' }
        ]
      }
    ]
  },
  {
    id: 'text',
    label: 'Annotation tools',
    sections: [
      {
        title: 'TEXT AND NOTES',
        items: [
          { id: 'text', label: 'Text', shortcut: 'T' },
          { id: 'note', label: 'Note', shortcut: 'Alt+N' },
          { id: 'price-note', label: 'Price note' },
          { id: 'pin', label: 'Pin' },
          { id: 'table', label: 'Table' },
          { id: 'callout', label: 'Callout' },
          { id: 'comment', label: 'Comment' },
          { id: 'price-label', label: 'Price label' },
          { id: 'signpost', label: 'Signpost' },
          { id: 'flag-mark', label: 'Flag mark' }
        ]
      },
      {
        title: 'CONTENT',
        items: [{ id: 'image', label: 'Image' }]
      }
    ]
  },
  {
    id: 'emoji',
    label: 'Emojis & Icons',
    isEmojiPicker: true,
    sections: [
      {
        title: 'ICONS & EMOJIS',
        items: [{ id: 'font-icon', label: 'Emoji / Icon' }]
      }
    ]
  }
].map((g) => ({
  ...g,
  items: g.sections.flatMap((s) => s.items)
}));

/** Categorized Emoji & Trading Icon library for the TradingView-style font-icon picker. */
export const EMOJI_CATEGORIES = [
  {
    id: 'trading',
    label: 'Trading & Signals',
    icon: '🚀',
    items: ['🚀', '📈', '📉', '💰', '💵', '🪙', '💎', '🔥', '⚡', '🎯', '🏆', '🥇', '✅', '❌', '⚠️', '🛑', '🔔', '⏰', '📌', '🚩', '💡', '🔍', '📊', '🧲', '🔒', '🔓', '⭐', '🌟', '💥', '💣', '🐂', '🐻', '🦈', '🐋', '🦅', '👑']
  },
  {
    id: 'smiles',
    label: 'Smiles & People',
    icon: '😀',
    items: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '😉', '😌', '😍', '🥰', '😎', '🤓', '🧐', '🤔', '🤨', '😐', '😑', '😶', '😏', '😒', '😬', '😮', '😯', '😲', '😳', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '🤯', '😱', '😰', '😴', '🤑', '🤠', '😈', '💀', '👀', '👍', '👎', '👏', '🙌', '🙏', '💪', '🤝', '✌️']
  },
  {
    id: 'arrows',
    label: 'Arrows & Symbols',
    icon: '⬆️',
    items: ['⬆️', '⬇️', '➡️', '⬅️', '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '🔄', '🔼', '🔽', '▶️', '◀️', '🟢', '🔴', '🟡', '🔵', '🟣', '🟠', '⚫', '⚪', '🔶', '🔷', '🔺', '🔻', '➕', '➖', '✖️', '➗', '‼️', '⁉️', '💯', '✔️', '☑️']
  },
  {
    id: 'flags',
    label: 'Sessions & Flags',
    icon: '🏁',
    items: ['🇺🇸', '🇬🇧', '🇪🇺', '🇯🇵', '🇨🇭', '🇦🇺', '🇨🇦', '🇮🇳', '🇨🇳', '🇸🇬', '🇭🇰', '🇦🇪', '🏁', '🚩', '🏴', '🏳️', '🌍', '🌎', '🌏', '🌅', '🌆', '🌃', '☀️', '🌙']
  }
];

export const VECTOR_GLYPH_ICONS = [
  '★', '☆', '▲', '▼', '◄', '►', '◆', '◇', '●', '○', '■', '□',
  '↑', '↓', '→', '←', '↗', '↘', '↙', '↖', '⇄', '⇅', '✓', '✗',
  '⚡', '⚑', '⚐', '⌖', '◎', '⊕', '⊗', '⌘', '∞', '∑', 'Δ', 'Ω',
  '①', '②', '③', '④', '⑤', 'Ⓐ', 'Ⓑ', 'Ⓒ', '☀', '☾', '⚖', '✂'
];

export const TOOL_META = new Map(TOOL_GROUPS.flatMap((g) => g.items.map((item) => [item.id, { ...item, groupId: g.id }])));

export function toolLabel(kind) {
  return TOOL_META.get(kind)?.label || String(kind || 'Drawing').replace(/-/g, ' ');
}

export function toolHint(kind) {
  if (!kind || kind === 'cursor') return '';
  if (kind === 'zoom-in') return 'Zoom In · Drag a box on the chart to zoom · Esc to cancel';
  if (kind === 'measure') return 'Measure · Click start and end points on the chart · Esc to cancel';
  if (kind === 'image') return 'Image · Choose an image file to place on the chart';
  if (kind === 'font-icon') return 'Emoji / Icon · Click on the chart to stamp · Esc to cancel';
  const spec = findOverlaySpec(kind);
  if (!spec) return `${toolLabel(kind)} · Esc to cancel`;
  if (spec.freehand) return `${toolLabel(kind)} · Hold & drag to draw · Esc to cancel`;
  if (spec.variableLength) return `${toolLabel(kind)} · Click vertices, double-click to finish · Esc to cancel`;
  if (kind === 'long-position' || kind === 'short-position') {
    return `${toolLabel(kind)} · Click entry bar to place (Ctrl: magnet, Esc: cancel)`;
  }
  const n = spec.pointCount || 1;
  return `${toolLabel(kind)} · ${n === 1 ? 'Click to place' : `Click ${n} points`} · Shift: 45°/square · Ctrl: invert magnet · Esc: cancel`;
}

/** Map Aurum timeframe strings ('30s'..'1Y') to lightweight-charts-drawing interval strings. */
export function frameToInterval(frame) {
  if (!frame) return undefined;
  const m = /^(\d+)([a-zA-Z]+)$/.exec(frame);
  if (!m) return frame;
  const n = Number(m[1]);
  const unit = m[2];
  if (unit === 's') return `${n}S`;
  if (unit === 'm') return String(n);
  if (unit === 'h') return String(n * 60);
  if (unit === 'D') return `${n}D`;
  if (unit === 'W') return `${n}W`;
  if (unit === 'M') return `${n}M`;
  if (unit === 'Y') return `${n * 12}M`;
  return frame;
}

const OFF_VISIBILITY = () => ({
  ticks: false,
  seconds: { on: false, from: 1, to: 59 },
  minutes: { on: false, from: 1, to: 59 },
  hours: { on: false, from: 1, to: 24 },
  days: { on: false, from: 1, to: 366 },
  weeks: { on: false, from: 1, to: 52 },
  months: { on: false, from: 1, to: 12 },
  ranges: false
});

/** Build a drawing visibility matrix restricting display to a single Aurum timeframe (or undefined for all). */
export function frameOnlyToVisibility(frame) {
  if (!frame || !FRAMES.includes(frame)) return undefined;
  const v = OFF_VISIBILITY();
  const m = /^(\d+)([a-zA-Z]+)$/.exec(frame);
  if (!m) return undefined;
  const n = Number(m[1]);
  const unit = m[2];
  if (unit === 's') v.seconds = { on: true, from: n, to: n };
  else if (unit === 'm') v.minutes = { on: true, from: n, to: n };
  else if (unit === 'h') v.hours = { on: true, from: n, to: n };
  else if (unit === 'D') v.days = { on: true, from: n, to: n };
  else if (unit === 'W') v.weeks = { on: true, from: n, to: n };
  else if (unit === 'M') v.months = { on: true, from: n, to: n };
  else if (unit === 'Y') v.months = { on: true, from: n * 12, to: n * 12 };
  return v;
}

export function visibilityToFrameOnly(v, currentFrame) {
  if (!v) return null;
  const checks = [
    [v.seconds, 's'],
    [v.minutes, 'm'],
    [v.hours, 'h'],
    [v.days, 'D'],
    [v.weeks, 'W'],
    [v.months, 'M']
  ];
  const active = checks.filter(([u]) => u?.on);
  if (active.length !== 1) return null;
  const [unitObj, suffix] = active[0];
  if (unitObj.from !== unitObj.to) return null;
  const candidate = suffix === 'M' && unitObj.from === 12 ? '1Y' : `${unitObj.from}${suffix}`;
  return FRAMES.includes(candidate) ? candidate : currentFrame || null;
}

const LEGACY_KIND_MAP = {
  trend: 'trend-line',
  ray: 'ray',
  horizontal: 'horizontal-line',
  vertical: 'vertical-line',
  box: 'rectangle',
  ellipse: 'ellipse',
  channel: 'parallel-channel',
  fib: 'fib-retracement',
  arrow: 'arrow',
  range: 'date-and-price-range',
  text: 'text',
  long: 'long-position',
  short: 'short-position'
};

export function isTvDrawing(d) {
  return Boolean(d && typeof d === 'object' && typeof d.kind === 'string' && Array.isArray(d.points));
}

export function migrateLegacyDrawing(d, defaultAccount = 1000) {
  if (isTvDrawing(d)) return d;
  const kind = LEGACY_KIND_MAP[d?.type];
  if (!kind || !Array.isArray(d.points) || !d.points.length) return null;
  const baseStyle = defaultStyleFor(kind);
  const style = {
    ...baseStyle,
    ...(d.color ? { color: d.color } : {}),
    ...(Number.isFinite(d.lineWidth) ? { width: d.lineWidth } : {}),
    ...(d.lineStyle ? { lineStyle: d.lineStyle } : {})
  };
  let points = d.points.map((p) => ({ time: p.time, price: p.price }));
  let fmt;

  if (kind === 'rectangle') {
    style.fillBackground = true;
    style.backgroundColor = d.fillColor || d.color || baseStyle.backgroundColor;
    if (Number.isFinite(d.fillOpacity)) style.transparency = Math.round((1 - d.fillOpacity) * 100);
  } else if (kind === 'ellipse' && points.length === 2) {
    const [a, b] = points;
    const midP = (a.price + b.price) / 2;
    const midT = Math.round((a.time + b.time) / 2);
    points = [
      { time: a.time, price: midP },
      { time: b.time, price: midP },
      { time: midT, price: Math.max(a.price, b.price) }
    ];
  } else if (kind === 'parallel-channel' && points.length === 3) {
    const [a, b, z] = points;
    const slope = (b.price - a.price) / ((b.time - a.time) || 1);
    const offsetAtA = z.price - (a.price + slope * (z.time - a.time));
    points = [a, b, { time: a.time, price: a.price + offsetAtA }];
  } else if ((kind === 'long-position' || kind === 'short-position') && points.length >= 3) {
    const [entry, stop, target] = points;
    const endTime = Math.max(entry.time + 1, stop.time, target.time);
    points = [entry, { time: endTime, price: entry.price }];
    style.stopLevel = Math.abs(entry.price - stop.price);
    style.profitLevel = Math.abs(target.price - entry.price);
    if (d.stopColor) style.stopColor = d.stopColor;
    if (d.targetColor) style.targetColor = d.targetColor;
    if (Number.isFinite(d.fillOpacity)) {
      const tr = Math.round((1 - d.fillOpacity) * 100);
      style.stopTransparency = tr;
      style.targetTransparency = tr;
    }
    style.accountSize = defaultAccount;
    style.lotSize = 1;
    style.qtyPrecision = '2';
    if (Number.isFinite(d.riskBudget) && d.riskBudget > 0) {
      style.riskDisplayMode = 'money';
      style.riskAmount = d.riskBudget;
    }
  } else if (Number.isFinite(d.fillOpacity)) {
    style.transparency = Math.round((1 - d.fillOpacity) * 100);
  }

  const out = {
    id: typeof d.id === 'string' && d.id ? d.id : crypto.randomUUID(),
    kind,
    points,
    style,
    ...(d.text ? { text: String(d.text).slice(0, 200) } : {}),
    ...(d.locked ? { locked: true } : {}),
    ...(d.hidden ? { hidden: true } : {}),
    ...(d.frameOnly ? { visibility: frameOnlyToVisibility(d.frameOnly) } : {}),
    ...(fmt ? { fmt } : {})
  };
  return parseDrawings([out])[0] || null;
}

/** Migrate a mixed array of legacy V4/V5 drawings and native DrawingManager drawings safely. */
export function normalizeToTvDrawings(items, defaultAccount = 1000) {
  if (!Array.isArray(items)) return { drawings: [], dropped: 0 };
  const drawings = [];
  let dropped = 0;
  for (const raw of items.slice(0, 1000)) {
    try {
      if (isTvDrawing(raw)) {
        const parsed = parseDrawings([raw]);
        if (parsed.length) drawings.push(parsed[0]);
        else dropped++;
      } else {
        const migrated = migrateLegacyDrawing(raw, defaultAccount);
        if (migrated) drawings.push(migrated);
        else dropped++;
      }
    } catch {
      dropped++;
    }
  }
  return { drawings, dropped };
}

/** Compute Gold troy-ounce sizing and USD PnL metrics for a DrawingManager long/short position. */
export function tvPositionMetrics(d, fallbackBudget = 10, contractSize = 100) {
  if (!d || (d.kind !== 'long-position' && d.kind !== 'short-position') || !d.points?.length) return null;
  const entry = d.points[0].price;
  const s = d.style || {};
  const stopDist = Number.isFinite(s.stopLevel) ? Math.abs(s.stopLevel) : 0;
  const targetDist = Number.isFinite(s.profitLevel) ? Math.abs(s.profitLevel) : 0;
  if (!(entry > 0) || !(stopDist > 0) || !(targetDist > 0)) return null;
  const isLong = d.kind === 'long-position';
  const side = isLong ? 'long' : 'short';
  const stop = isLong ? entry - stopDist : entry + stopDist;
  const target = isLong ? entry + targetDist : entry - targetDist;
  const p = position(side, entry, stop, target);
  if (!p) return null;
  const budget =
    s.riskDisplayMode === 'money' && Number.isFinite(s.riskAmount) && s.riskAmount > 0
      ? s.riskAmount
      : Number.isFinite(s.accountSize) && Number.isFinite(s.riskPercent) && s.accountSize > 0 && s.riskPercent > 0
        ? (s.accountSize * s.riskPercent) / 100
        : Math.max(0, Number(fallbackBudget) || 0);
  const qty = budget / p.risk;
  const lots = contractSize > 0 ? qty / contractSize : null;
  return {
    ...p,
    side,
    entry,
    stop,
    target,
    budget,
    qty,
    lots,
    profit: qty * p.reward,
    loss: budget,
    targetPct: (p.reward / entry) * 100,
    stopPct: (p.risk / entry) * 100
  };
}

/** Replay lookahead filter: hide unanchored drawings with any anchor after the replay cutoff timestamp. */
export function tvDrawingVisible(d, cutoff = null) {
  if (!d) return false;
  if (cutoff === null || cutoff === undefined || d.anchored) return true;
  return Array.isArray(d.points) && d.points.every((p) => Number(p.time) <= cutoff);
}

/** Nudge a drawing by barDelta bars and priceDelta price units (Arrow keys). */
export function nudgeTvDrawing(d, barDelta, priceDelta, coords, digits = 2) {
  if (!d || d.locked || !Array.isArray(d.points)) return d;
  const scale = 10 ** Math.max(0, Math.min(6, digits));
  const points = d.points.map((pt) => {
    let time = pt.time;
    if (barDelta && coords?.timeToBarIndex && coords?.barIndexToTime) {
      const idx = coords.timeToBarIndex(pt.time);
      if (idx !== null) {
        const nextTime = coords.barIndexToTime(idx + barDelta);
        if (nextTime !== null) time = nextTime;
      }
    }
    const price = Math.max(1 / scale, Math.round((pt.price + priceDelta) * scale) / scale);
    return { time, price };
  });
  return { ...d, points };
}

/** Resolve TradingView-style quick timeframe entry ('5' -> '5m', '60' -> '1h', '1d' -> '1D', etc.). */
export function resolveQuickFrame(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (FRAMES.includes(raw)) return raw;
  const low = raw.toLowerCase();
  const exact = FRAMES.find((f) => f.toLowerCase() === low);
  if (exact && !(low === '1m' && raw === '1M')) return exact;
  const numMap = { '1': '1m', '2': '2m', '3': '3m', '5': '5m', '10': '10m', '15': '15m', '30': '30m', '45': '45m', '60': '1h', '120': '2h', '180': '3h', '240': '4h', '360': '6h', '480': '8h', '720': '12h' };
  if (numMap[low]) return numMap[low];
  if (low === 'd' || low === '1d') return '1D';
  if (low === 'w' || low === '1w') return '1W';
  if (low === 'mo' || low === '1mo') return '1M';
  if (low === 'y' || low === '1y') return '1Y';
  return null;
}
