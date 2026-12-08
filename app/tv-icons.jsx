'use client';

/**
 * Complete TradingView-authentic 1.35px-stroke vector icon set covering
 * all 86 lightweight-charts-drawing overlay tools, left utility rail,
 * top bar chrome, Indicators modal, and Pine Editor / Strategy Tester dock.
 */
const BASE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.35,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
};

const THIN = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.15,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
};

const NODE_PROPS = {
  fill: 'var(--tv-node-fill, #ffffff)',
  stroke: 'currentColor',
  strokeWidth: 1.3
};

const TXT = {
  fill: 'currentColor',
  fontSize: '5.5px',
  fontWeight: 700,
  fontFamily: 'system-ui, -apple-system, sans-serif',
  textAnchor: 'middle'
};

/** Explicit list of all 86 drawing tool icons for test verification. */
export const DRAWING_ICON_IDS = [
  'trend-line', 'ray', 'info-line', 'extended-line', 'trend-angle',
  'horizontal-line', 'horizontal-ray', 'vertical-line', 'cross-line',
  'parallel-channel', 'regression-trend', 'flat-top-bottom', 'disjoint-channel',
  'pitchfork', 'schiff-pitchfork', 'modified-schiff-pitchfork', 'inside-pitchfork',
  'fib-retracement', 'trend-based-fib-extension', 'fib-channel', 'fib-time-zone',
  'fib-speed-resistance-fan', 'trend-based-fib-time', 'fib-circles', 'fib-spiral',
  'fib-speed-resistance-arcs', 'fib-wedge', 'pitchfan',
  'gann-box', 'gann-square-fixed', 'gann-square', 'gann-fan',
  'xabcd-pattern', 'cypher-pattern', 'head-and-shoulders', 'abcd-pattern',
  'triangle-pattern', 'three-drives-pattern',
  'elliott-impulse', 'elliott-correction', 'elliott-triangle',
  'elliott-double-combo', 'elliott-triple-combo',
  'cyclic-lines', 'time-cycles', 'sine-line',
  'long-position', 'short-position', 'position-forecast', 'bar-pattern',
  'ghost-feed', 'sector',
  'anchored-vwap', 'fixed-range-volume-profile', 'anchored-volume-profile',
  'price-range', 'date-range', 'date-and-price-range',
  'brush', 'highlighter',
  'arrow-marker', 'arrow', 'arrow-mark-up', 'arrow-mark-down',
  'rectangle', 'rotated-rectangle', 'path', 'circle', 'ellipse',
  'polyline', 'triangle', 'arc', 'curve', 'double-curve',
  'text', 'note', 'price-note', 'pin', 'table', 'callout',
  'comment', 'price-label', 'signpost', 'flag-mark', 'image', 'font-icon'
];

export function TvIcon({ name, size = 18, className = '' }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    className: className ? `tv-svg ${className}` : 'tv-svg',
    'aria-hidden': true
  };

  switch (name) {
    /* ── Top Bar & 21 Chart Type Icons ────────────────────────────── */
    case 'bars':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 3.5v13M4 7h2.5M6.5 13H9M13.5 3.5v13M11 11h2.5M13.5 6.5H16" />
        </svg>
      );
    case 'candles':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 3v2.5M6.5 13.5V17M13.5 4v2M13.5 12v4" />
          <rect {...BASE} x="4.75" y="5.5" width="3.5" height="8" rx=".7" />
          <rect {...BASE} x="11.75" y="6" width="3.5" height="6" rx=".7" fill="currentColor" fillOpacity=".22" />
        </svg>
      );
    case 'hollow-candles':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 3v2.5M6.5 13.5V17M13.5 4.5v2M13.5 12v4" />
          <rect {...BASE} x="4.75" y="5.5" width="3.5" height="8" rx=".6" fill="none" />
          <rect {...BASE} x="11.75" y="6.5" width="3.5" height="5.5" rx=".6" fill="currentColor" />
        </svg>
      );
    case 'volume-candles':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 4v2M5.5 13v3.5M13.5 3v2.5M13.5 13.5V17" />
          <rect {...BASE} x="4.2" y="6" width="2.6" height="7" rx=".5" />
          <rect {...BASE} x="10.4" y="5.5" width="6.2" height="8" rx=".7" />
        </svg>
      );
    case 'line-chart':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 14 7 9.5l3.5 2.5L17.5 5" />
        </svg>
      );
    case 'line-markers':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 14 7 9.5l3.5 2.5L17.5 5" />
          <circle {...NODE_PROPS} cx="7" cy="9.5" r="1.65" />
          <circle {...NODE_PROPS} cx="10.5" cy="12" r="1.65" />
        </svg>
      );
    case 'step-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 14.5h3.5V9.5h4.5v3.5H14V5.5h3" />
        </svg>
      );
    case 'area-chart':
      return (
        <svg {...p}>
          <path d="M2.5 15.5V13l4.5-4.5 3.5 2.5L17.5 5v10.5z" fill="currentColor" fillOpacity=".18" />
          <path {...THIN} d="M4.5 15.5l4-4M8 15.5l4.5-4.5M11.5 15.5l6-6M15 15.5l2.5-2.5" opacity=".55" />
          <path {...BASE} d="M2.5 13 7 8.5l3.5 2.5L17.5 5M2.5 15.5h15" />
        </svg>
      );
    case 'hlc-area':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10.5 7 6.5l3.5 2.5L17.5 4" />
          <path {...THIN} d="M2.5 13.5 7 9.5l3.5 2.5L17.5 7" />
          <path {...BASE} d="M2.5 16.5 7 12.5l3.5 2.5L17.5 10" />
        </svg>
      );
    case 'baseline':
      return (
        <svg {...p}>
          <path {...THIN} d="M2.5 10h15" strokeDasharray="1.8 1.8" />
          <path {...BASE} d="M3 13.5 5.5 10l2.8-4.2L11 10l2.2 3.2L15.5 10l1.8-2.8" />
        </svg>
      );
    case 'columns':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.2" y="10" width="3.2" height="6.5" rx=".5" />
          <rect {...BASE} x="8.4" y="4.5" width="3.2" height="12" rx=".5" />
          <rect {...BASE} x="13.6" y="11.5" width="3.2" height="5" rx=".5" />
        </svg>
      );
    case 'high-low':
      return (
        <svg {...p}>
          <rect {...BASE} x="5" y="4.5" width="3.6" height="11" rx=".6" />
          <rect {...BASE} x="11.4" y="5.8" width="3.6" height="9.2" rx=".6" />
        </svg>
      );
    case 'volume-footprint':
      return (
        <svg {...p}>
          <path {...BASE} d="M6 3.5v2.2M6 14.3v2.2" />
          <rect {...BASE} x="4.5" y="5.7" width="3" height="8.6" rx=".5" />
          <path {...BASE} d="M10.2 6h5.8M10.2 9h4M10.2 12h6.2M10.2 15h3.2" />
        </svg>
      );
    case 'tpo':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 4.5v11.5M4 5.5h5v2.5H4M4 8h9v2.5H4M4 10.5h11.5V13H4M4 13h7.5v2.5H4" />
          <path {...THIN} d="M7.5 5.5v10M11 8v7.5" />
        </svg>
      );
    case 'session-vp':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 3.5v13" />
          <rect {...BASE} x="4" y="5" width="5.5" height="2.6" rx=".4" />
          <rect {...BASE} x="4" y="7.6" width="12" height="2.6" rx=".4" />
          <rect {...BASE} x="4" y="10.2" width="8.5" height="2.6" rx=".4" />
          <rect {...BASE} x="4" y="12.8" width="10.5" height="2.4" rx=".4" />
        </svg>
      );
    case 'heikin-ashi':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 3.5v3M6.5 14v2.5M13.5 3v2M13.5 11.5V15" />
          <rect {...BASE} x="4.8" y="6.5" width="3.4" height="7.5" rx=".6" />
          <rect {...BASE} x="11.8" y="5" width="3.4" height="6.5" rx=".6" />
        </svg>
      );
    case 'renko':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="12.2" width="3.8" height="3.8" rx=".4" />
          <rect {...BASE} x="8.1" y="8.1" width="3.8" height="3.8" rx=".4" />
          <rect {...BASE} x="12.7" y="4" width="3.8" height="3.8" rx=".4" />
        </svg>
      );
    case 'line-break':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="9" width="3.4" height="5.5" rx=".5" />
          <rect {...BASE} x="8.3" y="4.5" width="3.4" height="5.2" rx=".5" />
          <rect {...BASE} x="13.1" y="8" width="3.4" height="7.5" rx=".5" />
        </svg>
      );
    case 'kagi':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 15.5h3V5.5h3.5v8.5h3.5V4.5h3" />
        </svg>
      );
    case 'point-figure':
      return (
        <svg {...p}>
          <path {...THIN} d="M3.8 4.2l2.6 2.6M6.4 4.2L3.8 6.8M3.8 8.7l2.6 2.6M6.4 8.7l-2.6 2.6M13.4 4.2l2.6 2.6M16 4.2l-2.6 2.6M13.4 8.7l2.6 2.6M16 8.7l-2.6 2.6" />
          <circle {...THIN} cx="5.1" cy="14.6" r="1.45" />
          <circle {...THIN} cx="10" cy="10" r="1.45" />
          <circle {...THIN} cx="10" cy="14.6" r="1.45" />
          <circle {...THIN} cx="14.7" cy="14.6" r="1.45" />
        </svg>
      );
    case 'range-bars':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 4.5v10.5M4.2 7.5h2.3M6.5 12h2.3M13.5 4v7M11.2 9h2.3" />
          <text {...TXT} x="14.5" y="16.5" style={{ fontSize: '6px' }}>R</text>
        </svg>
      );
    case 'indicators':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 15.5V4.5M3 15.5h14" />
          <path {...BASE} d="M5.5 12.5 9 8.5l3 2.5 4.5-5.5" />
          <circle {...NODE_PROPS} cx="9" cy="8.5" r="1.4" />
          <circle {...NODE_PROPS} cx="16.5" cy="5.5" r="1.4" />
        </svg>
      );
    case 'strategy':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 13.5 8.5 9l3 3L16 6.5" />
          <path {...BASE} d="M6 5v3.5M4.3 6.8h3.4M14 12.5V16M12.3 14.3h3.4" />
        </svg>
      );
    case 'pine-code':
      return (
        <svg {...p}>
          <path {...BASE} d="M7.2 6.5 3.5 10l3.7 3.5M12.8 6.5 16.5 10l-3.7 3.5M11.2 4.8l-2.4 10.4" />
        </svg>
      );
    case 'strategy-tester':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 15.5h14M5.5 15.5V11M9.5 15.5V8M13.5 15.5V5.5" />
          <path {...BASE} d="M4.5 9 9 5.5l3 2 4-4" />
        </svg>
      );
    case 'alert':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="11" r="6" />
          <path {...BASE} d="M10 8.5V11l2 1.2M4.5 4.5 6.8 6.2M15.5 4.5l-2.3 1.7" />
        </svg>
      );
    case 'alert-add':
      return (
        <svg {...p}>
          <circle {...BASE} cx="9.5" cy="11" r="5.5" />
          <path {...BASE} d="M9.5 8.5v5M7 11h5M4.5 4.8 6.4 6.2M14.5 4.8l-1.9 1.4" />
        </svg>
      );
    case 'replay':
      return (
        <svg {...p}>
          <path {...BASE} d="M10.5 6 5 10l5.5 4V6zM16.5 6 11 10l5.5 4V6z" />
        </svg>
      );
    case 'undo':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 7.5H13a3.75 3.75 0 0 1 0 7.5H9.5M6.5 7.5 9.5 4.5M6.5 7.5l3 3" />
        </svg>
      );
    case 'redo':
      return (
        <svg {...p}>
          <path {...BASE} d="M13.5 7.5H7a3.75 3.75 0 0 0 0 7.5h3.5M13.5 7.5 10.5 4.5M13.5 7.5l-3 3" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 3.2 15.8 6.6v6.8L10 16.8l-5.8-3.4V6.6L10 3.2z" />
          <circle {...BASE} cx="10" cy="10" r="2.3" />
        </svg>
      );
    case 'fullscreen':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 7.5V4.5a1 1 0 0 1 1-1h3M12.5 3.5h3a1 1 0 0 1 1 1v3M16.5 12.5v3a1 1 0 0 1-1 1h-3M7.5 16.5h-3a1 1 0 0 1-1-1v-3" />
        </svg>
      );
    case 'camera':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 7.2a1.5 1.5 0 0 1 1.5-1.5h1.6l1.1-1.7h4.6l1.1 1.7H15a1.5 1.5 0 0 1 1.5 1.5v7.6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V7.2z" />
          <circle {...BASE} cx="10" cy="10.8" r="2.6" />
        </svg>
      );
    case 'search':
      return (
        <svg {...p}>
          <circle {...BASE} cx="8.8" cy="8.8" r="5.2" />
          <path {...BASE} d="m12.8 12.8 3.7 3.7" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="3.4" />
          <path {...BASE} d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M15.3 4.7 14 6M6 14l-1.3 1.3" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...p}>
          <path {...BASE} d="M15.5 12.4A6 6 0 0 1 7.6 4.5a6.2 6.2 0 1 0 7.9 7.9z" />
        </svg>
      );
    case 'chevron-down':
      return (
        <svg {...p}>
          <path {...BASE} d="m6 8 4 4 4-4" />
        </svg>
      );
    case 'chevron-up':
      return (
        <svg {...p}>
          <path {...BASE} d="m6 12 4-4 4 4" />
        </svg>
      );
    case 'latest':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 10h9.5M10.5 6.5 14 10l-3.5 3.5M16.2 5v10" />
        </svg>
      );
    case 'older':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 5v10M15.5 10H7M10.2 6.5 6.7 10l3.5 3.5" />
        </svg>
      );
    case 'zoom-in':
    case 'zoom-fit':
      return (
        <svg {...p}>
          <circle {...BASE} cx="9" cy="9" r="5.2" />
          <path {...BASE} d="M9 6.6v4.8M6.6 9h4.8M12.9 12.9l3.6 3.6" />
        </svg>
      );
    case 'zoom-out':
      return (
        <svg {...p}>
          <circle {...BASE} cx="9" cy="9" r="5.2" />
          <path {...BASE} d="M6.6 9h4.8M12.9 12.9l3.6 3.6" />
        </svg>
      );
    case 'user':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="7.2" r="3" />
          <path {...BASE} d="M4.5 16.2c.8-2.8 3-4.2 5.5-4.2s4.7 1.4 5.5 4.2" />
        </svg>
      );
    case 'template':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="3.5" width="13" height="13" rx="1.6" />
          <path {...BASE} d="M3.5 8h13M8.5 8v8.5" />
        </svg>
      );
    case 'play':
      return (
        <svg {...p}>
          <path {...BASE} d="M6 4.5 15.5 10 6 15.5V4.5z" fill="currentColor" fillOpacity=".15" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 4.5v11M4.5 10h11" />
        </svg>
      );
    case 'save':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 4.5h9l2 2v9a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z" />
          <path {...BASE} d="M7 4.5v4h5.5v-4M6.8 16.5v-4.5h6.4v4.5" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...p}>
          <path {...BASE} d="M12.6 4.4 15.6 7.4 7.5 15.5H4.5v-3l8.1-8.1z" />
        </svg>
      );

    /* ── 1. Cursor ────────────────────────────────────────────────── */
    case 'cursor':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 2.5v5.2M10 12.3v5.2M2.5 10h5.2M12.3 10h5.2" />
          <circle cx="10" cy="10" r="1.15" fill="currentColor" />
        </svg>
      );

    /* ── 2. LINES, CHANNELS & PITCHFORKS (17 tools) ───────────────── */
    case 'trend-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 15.5 4.5" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.2" r="1.8" />
          <circle {...NODE_PROPS} cx="15.2" cy="4.8" r="1.8" />
        </svg>
      );
    case 'ray':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 16.8 3.2" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.2" r="1.8" />
          <circle {...NODE_PROPS} cx="10.8" cy="9.2" r="1.6" />
        </svg>
      );
    case 'info-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 14.8 14.5 4.8" />
          <circle {...NODE_PROPS} cx="4.4" cy="14.4" r="1.6" />
          <circle {...NODE_PROPS} cx="14.2" cy="5.1" r="1.6" />
          <rect {...BASE} x="10.2" y="11.4" width="6.3" height="4.4" rx="1" />
        </svg>
      );
    case 'extended-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 17.5 17.5 2.5" />
          <circle {...NODE_PROPS} cx="7.2" cy="12.8" r="1.6" />
          <circle {...NODE_PROPS} cx="12.8" cy="7.2" r="1.6" />
        </svg>
      );
    case 'trend-angle':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.2h12.3M4.2 15.2 15.2 5.2" />
          <path {...THIN} d="M10.2 15.2a6 6 0 0 0-1.7-4.2" />
          <circle {...NODE_PROPS} cx="4.5" cy="15" r="1.6" />
          <circle {...NODE_PROPS} cx="14.8" cy="5.5" r="1.6" />
        </svg>
      );
    case 'horizontal-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10h15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.8" />
        </svg>
      );
    case 'horizontal-ray':
      return (
        <svg {...p}>
          <path {...BASE} d="M5 10h12.5" />
          <circle {...NODE_PROPS} cx="5.2" cy="10" r="1.8" />
        </svg>
      );
    case 'vertical-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 2.5v15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.8" />
        </svg>
      );
    case 'cross-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10h15M10 2.5v15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.8" />
        </svg>
      );
    case 'parallel-channel':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 12.2 13.8 3.5M6.2 16.5 16.5 7.8" />
          <circle {...NODE_PROPS} cx="4.2" cy="11.6" r="1.5" />
          <circle {...NODE_PROPS} cx="13.5" cy="3.8" r="1.5" />
          <circle {...NODE_PROPS} cx="11.2" cy="12.2" r="1.5" />
        </svg>
      );
    case 'regression-trend':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 8.2 15.8 3.6v8.2L4.2 16.4V8.2z" />
          <path {...BASE} d="M4.2 12.3 15.8 7.7" />
          <circle {...NODE_PROPS} cx="4.2" cy="12.3" r="1.5" />
          <circle {...NODE_PROPS} cx="15.8" cy="7.7" r="1.5" />
        </svg>
      );
    case 'flat-top-bottom':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 10.8 15.8 5.2M4.2 14.8h11.6" />
          <circle {...NODE_PROPS} cx="4.2" cy="10.8" r="1.5" />
          <circle {...NODE_PROPS} cx="15.8" cy="5.2" r="1.5" />
          <circle {...NODE_PROPS} cx="4.2" cy="14.8" r="1.5" />
          <circle {...NODE_PROPS} cx="15.8" cy="14.8" r="1.5" />
        </svg>
      );
    case 'disjoint-channel':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 9.4 15.8 4.6M4.2 12.4 15.8 15.8" />
          <circle {...NODE_PROPS} cx="4.2" cy="9.4" r="1.5" />
          <circle {...NODE_PROPS} cx="15.8" cy="4.6" r="1.5" />
          <circle {...NODE_PROPS} cx="4.2" cy="12.4" r="1.5" />
          <circle {...NODE_PROPS} cx="15.8" cy="15.8" r="1.5" />
        </svg>
      );
    case 'pitchfork':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.8 16.2 3.8M6 8.2 12.8 2.8M11.8 14 17.2 7.2M6 8.2 11.8 14" />
          <circle {...NODE_PROPS} cx="4.5" cy="15.5" r="1.5" />
          <circle {...NODE_PROPS} cx="6.2" cy="8.2" r="1.4" />
          <circle {...NODE_PROPS} cx="11.8" cy="13.8" r="1.4" />
        </svg>
      );
    case 'schiff-pitchfork':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.8V10.5L16.2 4.2M7.5 6.8 15 3M11.5 14.5 17 8.5M7.5 6.8l4 7.7" />
          <circle {...NODE_PROPS} cx="4.2" cy="15.5" r="1.5" />
          <circle {...NODE_PROPS} cx="7.5" cy="6.8" r="1.4" />
          <circle {...NODE_PROPS} cx="11.5" cy="14.5" r="1.4" />
        </svg>
      );
    case 'modified-schiff-pitchfork':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 15.5 7 9.5 16.2 4M7 9.5 13 3.2M12 15 17 9M7 9.5l5 5.5" />
          <circle {...NODE_PROPS} cx="4.2" cy="15.3" r="1.5" />
          <circle {...NODE_PROPS} cx="7.2" cy="9.5" r="1.4" />
          <circle {...NODE_PROPS} cx="12" cy="14.8" r="1.4" />
        </svg>
      );
    case 'inside-pitchfork':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.5h8.2M6.2 15.5 9.4 4.2M9.2 15.5l2.8-9.8M12.2 15.5l2.4-7.8" />
          <circle {...NODE_PROPS} cx="4.4" cy="15.4" r="1.5" />
          <circle {...NODE_PROPS} cx="12.2" cy="15.4" r="1.5" />
        </svg>
      );

    /* ── 3. FIBONACCI & GANN (15 tools) ───────────────────────────── */
    case 'fib-retracement':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 4.5h14M3 8.2h14M3 11.8h14M3 15.5h14" />
          <circle {...NODE_PROPS} cx="15" cy="4.5" r="1.5" />
          <circle {...NODE_PROPS} cx="5" cy="15.5" r="1.5" />
        </svg>
      );
    case 'trend-based-fib-extension':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 9.2 11.8 4.2M4.2 9.2l2.6 2.8H16.5M6.8 14.4h9.7M6.8 16.6h9.7" />
          <circle {...NODE_PROPS} cx="4.4" cy="9.2" r="1.5" />
          <circle {...NODE_PROPS} cx="11.6" cy="4.4" r="1.5" />
          <circle {...NODE_PROPS} cx="6.8" cy="12" r="1.5" />
        </svg>
      );
    case 'fib-channel':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.8 10.6 14.2 4.2M4.8 13.8 15.2 7.4M5.8 16.8 16.2 10.4" />
          <circle {...NODE_PROPS} cx="4.4" cy="10.2" r="1.4" />
          <circle {...NODE_PROPS} cx="13.8" cy="4.4" r="1.4" />
          <circle {...NODE_PROPS} cx="6.2" cy="16.5" r="1.4" />
        </svg>
      );
    case 'fib-time-zone':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 3.8v12.4M7.2 3.8v12.4M10.8 3.8v12.4M15.8 3.8v12.4" />
          <path {...THIN} strokeDasharray="1.8 1.6" d="M4.5 7.2 10.8 13.2" />
          <circle {...NODE_PROPS} cx="4.5" cy="7.2" r="1.4" />
          <circle {...NODE_PROPS} cx="10.8" cy="13.2" r="1.4" />
        </svg>
      );
    case 'fib-speed-resistance-fan':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 4v12h12.3M4.2 16 15.5 4.5M4.2 16 16.5 9.8M4.2 16 9.5 4" />
          <circle {...NODE_PROPS} cx="4.4" cy="15.8" r="1.5" />
          <circle {...NODE_PROPS} cx="13.5" cy="6.6" r="1.5" />
        </svg>
      );
    case 'trend-based-fib-time':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 7.5 7 14.5h3.5V4.2M13.6 4.2v11.6M16.4 4.2v11.6" />
          <circle {...NODE_PROPS} cx="4.2" cy="7.5" r="1.4" />
          <circle {...NODE_PROPS} cx="7" cy="14.5" r="1.4" />
          <circle {...NODE_PROPS} cx="10.5" cy="14.5" r="1.4" />
        </svg>
      );
    case 'fib-circles':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="6.5" />
          <circle {...BASE} cx="10" cy="10" r="4" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.4" />
          <circle {...NODE_PROPS} cx="14.6" cy="5.4" r="1.4" />
        </svg>
      );
    case 'fib-spiral':
      return (
        <svg {...p}>
          <path {...BASE} d="M10.5 10.8a1.6 1.6 0 1 1-1.6-1.8 3.2 3.2 0 0 1 3.3 3.2A4.8 4.8 0 0 1 7.2 16.8 6.2 6.2 0 0 1 4 7.8C5.4 4.8 9.2 3.8 12.6 5.2" />
          <path {...THIN} d="M10.2 10.5 15.5 5.2" />
          <circle {...NODE_PROPS} cx="10.2" cy="10.5" r="1.4" />
        </svg>
      );
    case 'fib-speed-resistance-arcs':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 7.5a6.5 6.5 0 0 0 13 0M6 7.5a4 4 0 0 0 8 0M8.2 7.5a1.8 1.8 0 0 0 3.6 0" />
          <circle {...NODE_PROPS} cx="10" cy="7.5" r="1.4" />
          <circle {...NODE_PROPS} cx="10" cy="12" r="1.3" />
        </svg>
      );
    case 'fib-wedge':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 4.8v10.8h11M4.5 15.6 15.5 15.6" />
          <path {...BASE} d="M4.5 4.8A10.8 10.8 0 0 1 15.3 15.6M4.5 8.5A7.1 7.1 0 0 1 11.6 15.6M4.5 12A3.6 3.6 0 0 1 8.1 15.6" />
          <circle {...NODE_PROPS} cx="4.5" cy="15.5" r="1.4" />
          <circle {...NODE_PROPS} cx="4.5" cy="4.8" r="1.4" />
          <circle {...NODE_PROPS} cx="15.3" cy="15.5" r="1.4" />
        </svg>
      );
    case 'pitchfan':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 8.2 4.2M4.5 15.5 14 5.5M4.5 15.5 16.5 10.5M4.5 15.5 16.2 15.2M6.8 8.8l5.8 5.4" />
          <circle {...NODE_PROPS} cx="4.5" cy="15.5" r="1.4" />
          <circle {...NODE_PROPS} cx="7.4" cy="9.2" r="1.3" />
          <circle {...NODE_PROPS} cx="12.2" cy="13.8" r="1.3" />
        </svg>
      );
    case 'gann-box':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="3.8" width="12.4" height="12.4" rx=".5" />
          <path {...THIN} d="M7.9 3.8v12.4M12.1 3.8v12.4M3.8 7.9h12.4M3.8 12.1h12.4" />
          <circle {...NODE_PROPS} cx="3.8" cy="16.2" r="1.4" />
          <circle {...NODE_PROPS} cx="16.2" cy="3.8" r="1.4" />
        </svg>
      );
    case 'gann-square-fixed':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="3.8" width="12.4" height="12.4" rx=".5" />
          <path {...THIN} d="M3.8 16.2 16.2 3.8M3.8 3.8 16.2 16.2M3.8 10h12.4M10 3.8v12.4M3.8 16.2 10 3.8M3.8 16.2 16.2 10" />
          <circle {...NODE_PROPS} cx="3.8" cy="16.2" r="1.4" />
        </svg>
      );
    case 'gann-square':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="3.8" width="12.4" height="12.4" rx=".5" />
          <path {...THIN} d="M3.8 16.2 16.2 3.8M3.8 16.2 16.2 9.5M3.8 16.2 9.5 3.8M3.8 10h12.4M10 3.8v12.4" />
          <circle {...NODE_PROPS} cx="3.8" cy="16.2" r="1.4" />
          <circle {...NODE_PROPS} cx="16.2" cy="3.8" r="1.4" />
        </svg>
      );
    case 'gann-fan':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.8 7.5 4M4.2 15.8 11.8 4.2M4.2 15.8 16 7.4M4.2 15.8 16.6 12M4.2 15.8h12.4" />
          <circle {...NODE_PROPS} cx="4.2" cy="15.8" r="1.5" />
          <circle {...NODE_PROPS} cx="12.2" cy="9.8" r="1.4" />
        </svg>
      );

    /* ── 4. CHART PATTERNS, ELLIOTT WAVES & CYCLES (14 tools) ─────── */
    case 'xabcd-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 15.5 6.8 5.2 10 11.2 13.4 5.2 16 14.2" />
          <path {...THIN} strokeDasharray="1.6 1.5" d="M4 15.5 10 11.2 16 14.2M6.8 5.2 13.4 5.2" />
          <circle {...NODE_PROPS} cx="4.2" cy="15.2" r="1.35" />
          <circle {...NODE_PROPS} cx="6.8" cy="5.4" r="1.35" />
          <circle {...NODE_PROPS} cx="10" cy="11.2" r="1.35" />
          <circle {...NODE_PROPS} cx="13.4" cy="5.4" r="1.35" />
          <circle {...NODE_PROPS} cx="15.8" cy="14.2" r="1.35" />
        </svg>
      );
    case 'cypher-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 15 6.8 6 10 10.5 13.2 4.5 16 14" />
          <path {...THIN} d="M4 15 10 10.5 16 14" />
          <circle {...NODE_PROPS} cx="4.2" cy="14.8" r="1.3" />
          <circle {...NODE_PROPS} cx="6.8" cy="6.2" r="1.3" />
          <circle {...NODE_PROPS} cx="13.2" cy="4.8" r="1.3" />
          <circle {...NODE_PROPS} cx="15.8" cy="13.8" r="1.3" />
          <text {...TXT} x="10" y="16.4">C</text>
        </svg>
      );
    case 'head-and-shoulders':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 15.2 5.8 9.8 7.8 13 10 5.4 12.2 13 14.2 9.8 16.8 15.2" />
          <path {...THIN} d="M5.5 13h9" />
          <circle {...NODE_PROPS} cx="3.5" cy="15" r="1.25" />
          <circle {...NODE_PROPS} cx="10" cy="5.6" r="1.35" />
          <circle {...NODE_PROPS} cx="16.5" cy="15" r="1.25" />
        </svg>
      );
    case 'abcd-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 14.8 6.5 6.2 13.5 13.8 15.8 5.2" />
          <path {...THIN} strokeDasharray="1.6 1.5" d="M6.5 6.2 15.8 5.2M4.2 14.8 13.5 13.8" />
          <circle {...NODE_PROPS} cx="4.2" cy="14.8" r="1.4" />
          <circle {...NODE_PROPS} cx="6.5" cy="6.2" r="1.4" />
          <circle {...NODE_PROPS} cx="13.5" cy="13.8" r="1.4" />
          <circle {...NODE_PROPS} cx="15.8" cy="5.2" r="1.4" />
        </svg>
      );
    case 'triangle-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 4.6 15.8 10 4.2 15.6V4.6z" />
          <path {...THIN} d="M4.2 15.6 9.4 7.2 11.4 12.2 15.8 10" />
          <circle {...NODE_PROPS} cx="4.4" cy="4.8" r="1.35" />
          <circle {...NODE_PROPS} cx="4.4" cy="15.4" r="1.35" />
          <circle {...NODE_PROPS} cx="15.6" cy="10" r="1.35" />
        </svg>
      );
    case 'three-drives-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 14 5.5 7 7.8 14.5 10.2 6 12.6 15 15.8 5" />
          <path {...THIN} d="M5.5 7c1.4-2 3.3-2 4.7-1M10.2 6c1.6-2 4-2 5.6-1" />
          <circle {...NODE_PROPS} cx="5.5" cy="7.2" r="1.25" />
          <circle {...NODE_PROPS} cx="10.2" cy="6.2" r="1.25" />
          <circle {...NODE_PROPS} cx="15.6" cy="5.2" r="1.25" />
        </svg>
      );
    case 'elliott-impulse':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 15.4 6.6 10.2 9.4 13.8 12.6 9.8 16.4 13.2" />
          <circle {...NODE_PROPS} cx="3.4" cy="15.2" r="1.25" />
          <circle {...NODE_PROPS} cx="6.6" cy="10.4" r="1.25" />
          <circle {...NODE_PROPS} cx="12.6" cy="10" r="1.25" />
          <circle {...NODE_PROPS} cx="16.2" cy="13.2" r="1.25" />
          <text {...TXT} x="6.5" y="7">1</text>
          <text {...TXT} x="14.5" y="7">5</text>
        </svg>
      );
    case 'elliott-correction':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 15.2 7.2 10.4 11.4 14.2 16.4 9.8" />
          <circle {...NODE_PROPS} cx="3.4" cy="15" r="1.25" />
          <circle {...NODE_PROPS} cx="7.2" cy="10.4" r="1.25" />
          <circle {...NODE_PROPS} cx="11.4" cy="14" r="1.25" />
          <circle {...NODE_PROPS} cx="16.2" cy="9.8" r="1.25" />
          <text {...TXT} x="6.8" y="7">A</text>
          <text {...TXT} x="14.5" y="7">C</text>
        </svg>
      );
    case 'elliott-triangle':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 15 6.8 10 10 14.4 13.2 10.8 16.4 13.2" />
          <circle {...NODE_PROPS} cx="3.4" cy="14.8" r="1.2" />
          <circle {...NODE_PROPS} cx="6.8" cy="10.2" r="1.2" />
          <circle {...NODE_PROPS} cx="10" cy="14.2" r="1.2" />
          <circle {...NODE_PROPS} cx="16.2" cy="13.2" r="1.2" />
          <text {...TXT} x="6.5" y="7">A</text>
          <text {...TXT} x="14.5" y="7">E</text>
        </svg>
      );
    case 'elliott-double-combo':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 15 6.8 10.2 10 14.2 13.2 10.2 16.4 13.5" />
          <circle {...NODE_PROPS} cx="3.4" cy="14.8" r="1.2" />
          <circle {...NODE_PROPS} cx="10" cy="14.2" r="1.2" />
          <circle {...NODE_PROPS} cx="16.2" cy="13.4" r="1.2" />
          <text {...TXT} x="6.2" y="7">W</text>
          <text {...TXT} x="14.5" y="7">Y</text>
        </svg>
      );
    case 'elliott-triple-combo':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 15 6.2 10.5 9.2 14.2 12.2 10.5 14.6 13.8 16.8 10.8" />
          <circle {...NODE_PROPS} cx="3.2" cy="14.8" r="1.15" />
          <circle {...NODE_PROPS} cx="9.2" cy="14.2" r="1.15" />
          <circle {...NODE_PROPS} cx="16.6" cy="11" r="1.15" />
          <text {...TXT} x="6.2" y="7">W</text>
          <text {...TXT} x="14.5" y="7">Z</text>
        </svg>
      );
    case 'cyclic-lines':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 3.8v12.4M8.1 3.8v12.4M11.9 3.8v12.4M15.8 3.8v12.4" />
          <circle {...NODE_PROPS} cx="4.2" cy="10" r="1.45" />
          <circle {...NODE_PROPS} cx="8.1" cy="10" r="1.45" />
        </svg>
      );
    case 'time-cycles':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 7.5a3.5 3.5 0 0 1 3.5 3.5A3.5 3.5 0 0 1 10 7.5a3.5 3.5 0 0 1 3.5 3.5A3.5 3.5 0 0 1 17 7.5" />
          <circle {...NODE_PROPS} cx="6.5" cy="11" r="1.4" />
          <circle {...NODE_PROPS} cx="13.5" cy="11" r="1.4" />
        </svg>
      );
    case 'sine-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.2 10c1.4-6.2 4.6-6.2 6.8 0s5.4 6.2 6.8 0" />
          <circle {...NODE_PROPS} cx="6.6" cy="5.5" r="1.4" />
          <circle {...NODE_PROPS} cx="13.4" cy="14.5" r="1.4" />
        </svg>
      );

    /* ── 5. FORECASTING, VOLUME & MEASURERS (12 tools) ────────────── */
    case 'long-position':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 4.8h12.2M4.2 11.2h12.2M4.2 15.4h12.2" />
          <text {...TXT} x="11" y="9.8">L</text>
          <circle {...NODE_PROPS} cx="4.6" cy="4.8" r="1.45" />
          <circle {...NODE_PROPS} cx="4.6" cy="15.4" r="1.45" />
        </svg>
      );
    case 'short-position':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 4.6h12.2M4.2 8.8h12.2M4.2 15.2h12.2" />
          <text {...TXT} x="11" y="13.8">S</text>
          <circle {...NODE_PROPS} cx="4.6" cy="4.6" r="1.45" />
          <circle {...NODE_PROPS} cx="4.6" cy="15.2" r="1.45" />
        </svg>
      );
    case 'position-forecast':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 6.5v7.5M10 4.8v9.5M14.5 5.2v3.8" />
          <rect {...BASE} x="4.5" y="8.2" width="2" height="4" rx=".4" />
          <rect {...BASE} x="9" y="6.8" width="2" height="5" rx=".4" />
          <circle cx="14.5" cy="11.5" r="1" fill="currentColor" />
          <circle cx="14.5" cy="14.5" r="1" fill="currentColor" />
        </svg>
      );
    case 'bar-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 6.5v7M8.2 5v8.5M11.8 7v7.8M15.5 4.2v8" />
          <rect {...THIN} x="3.7" y="8.2" width="1.6" height="3.2" />
          <rect {...THIN} x="7.4" y="6.8" width="1.6" height="4.4" />
          <rect {...THIN} x="11" y="8.6" width="1.6" height="3.6" />
          <rect {...THIN} x="14.7" y="6" width="1.6" height="3.6" />
        </svg>
      );
    case 'ghost-feed':
      return (
        <svg {...p}>
          <path {...THIN} d="M7 9.5v4.5M10 7.2v6.4M13 5.2v6.4" />
          <path {...BASE} d="M4.2 13.5 15.8 6.5" />
          <circle {...NODE_PROPS} cx="4.5" cy="13.2" r="1.5" />
          <circle {...NODE_PROPS} cx="15.5" cy="6.8" r="1.5" />
        </svg>
      );
    case 'sector':
      return (
        <svg {...p}>
          <path {...BASE} d="M5 15V4.8A10.2 10.2 0 0 1 15.2 15H5z" />
          <circle {...NODE_PROPS} cx="5" cy="15" r="1.45" />
          <circle {...NODE_PROPS} cx="5" cy="5" r="1.45" />
          <circle {...NODE_PROPS} cx="15" cy="15" r="1.45" />
        </svg>
      );
    case 'anchored-vwap':
      return (
        <svg {...p}>
          <path {...THIN} d="M7.5 6v8M11 5.2v9.6M14.2 6.8v7" />
          <rect {...THIN} x="6.5" y="7.8" width="2" height="4" />
          <rect {...THIN} x="10" y="7" width="2" height="5" />
          <path {...BASE} d="M4.2 13.2 16.5 8.2" />
          <circle {...NODE_PROPS} cx="4.5" cy="13.1" r="1.5" />
        </svg>
      );
    case 'fixed-range-volume-profile':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 4v11.5M15.5 4.8v11.2" />
          <path {...BASE} d="M4.5 6.2h5.2v2H4.5M4.5 8.2h7.6v2H4.5M4.5 10.2h4v2H4.5" />
          <circle {...NODE_PROPS} cx="4.5" cy="15.2" r="1.4" />
          <circle {...NODE_PROPS} cx="15.5" cy="4.8" r="1.4" />
        </svg>
      );
    case 'anchored-volume-profile':
      return (
        <svg {...p}>
          <path {...BASE} d="M15.2 4v12M15.2 6.2h-4.5v2h4.5M15.2 8.2H8.4v2h6.8M15.2 10.2h-5.6v2h5.6" />
          <path {...BASE} d="M4.5 10h3.6" />
          <circle {...NODE_PROPS} cx="4.5" cy="10" r="1.5" />
        </svg>
      );
    case 'price-range':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 4.8h10.5M4.5 15.2h10.5M10 5.5v9M7.6 8 10 5.4 12.4 8" />
          <circle {...NODE_PROPS} cx="14.5" cy="4.8" r="1.45" />
          <circle {...NODE_PROPS} cx="5.2" cy="15.2" r="1.45" />
        </svg>
      );
    case 'date-range':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.8 4.5v10.5M15.2 4.5v10.5M5.5 10h9M12 7.6 14.6 10 12 12.4" />
          <circle {...NODE_PROPS} cx="4.8" cy="14.6" r="1.45" />
          <circle {...NODE_PROPS} cx="15.2" cy="5.2" r="1.45" />
        </svg>
      );
    case 'date-and-price-range':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.5" y="4.5" width="11" height="11" rx=".6" />
          <path {...BASE} d="M10 6.8v6.4M6.8 10h6.4M8.4 8.2 10 6.6l1.6 1.6M11.8 8.4 13.4 10l-1.6 1.6" />
          <circle {...NODE_PROPS} cx="4.6" cy="15.4" r="1.45" />
          <circle {...NODE_PROPS} cx="15.4" cy="4.6" r="1.45" />
        </svg>
      );
    case 'ruler':
      return (
        <svg {...p}>
          <path {...BASE} d="m4.2 13.4 9.2-9.2 2.8 2.8-9.2 9.2-2.8-2.8z" />
          <path {...BASE} d="m7.5 10.1 1.4 1.4M10 7.6l1.4 1.4M12.3 5.3l1.1 1.1" />
        </svg>
      );

    /* ── 6. BRUSHES, ARROWS & SHAPES (16 tools) ───────────────────── */
    case 'brush':
      return (
        <svg {...p}>
          <path {...BASE} d="M15.8 4.2c-1.5 1.8-3.4 3.6-5.2 5.2-1.8-.4-3.4.3-4.2 1.8-.7 1.3-1.4 2.5-2.6 3.1 2.1.7 5 .6 6.8-1 1.3-1.1 1.8-2.6 1.4-4 1.5-1.5 3.2-3.2 4.4-4.7" />
        </svg>
      );
    case 'highlighter':
      return (
        <svg {...p}>
          <path {...BASE} d="m11.2 4 4.8 4.8-6.4 6.4-4.8-4.8L11.2 4zM4.8 10.4 3.5 15l4.6-1.3M3.8 16.5h12.4" />
        </svg>
      );
    case 'arrow-marker':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 15.8 11.4 8.6l-1.8-1.8 6.4-2.8-2.8 6.4-1.8-1.8-7.2 7.2z" />
        </svg>
      );
    case 'arrow':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 15.2 4.8M10.4 4.8h4.8v4.8" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.2" r="1.6" />
          <circle {...NODE_PROPS} cx="15.2" cy="4.8" r="1.5" />
        </svg>
      );
    case 'arrow-mark-up':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 4.2 15.4 10h-3.1v5.6H7.7V10H4.6L10 4.2z" />
        </svg>
      );
    case 'arrow-mark-down':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 15.8 4.6 10h3.1V4.4h4.6V10h3.1L10 15.8z" />
        </svg>
      );
    case 'rectangle':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.6" y="5" width="10.8" height="10" rx=".5" />
          <circle {...NODE_PROPS} cx="4.6" cy="5" r="1.45" />
          <circle {...NODE_PROPS} cx="15.4" cy="5" r="1.45" />
          <circle {...NODE_PROPS} cx="4.6" cy="15" r="1.45" />
          <circle {...NODE_PROPS} cx="15.4" cy="15" r="1.45" />
        </svg>
      );
    case 'rotated-rectangle':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 3.6 16.4 10 10 16.4 3.6 10 10 3.6z" />
          <circle {...NODE_PROPS} cx="10" cy="3.8" r="1.4" />
          <circle {...NODE_PROPS} cx="16.2" cy="10" r="1.4" />
          <circle {...NODE_PROPS} cx="10" cy="16.2" r="1.4" />
          <circle {...NODE_PROPS} cx="3.8" cy="10" r="1.4" />
        </svg>
      );
    case 'path':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 14.5 7.4 9.5l3.6 4 5.2-6.2M12.8 7.3h3.4v3.4" />
          <circle {...NODE_PROPS} cx="7.4" cy="9.5" r="1.4" />
          <circle {...NODE_PROPS} cx="11" cy="13.5" r="1.4" />
        </svg>
      );
    case 'circle':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="6" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.4" />
          <circle {...NODE_PROPS} cx="16" cy="10" r="1.4" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg {...p}>
          <ellipse {...BASE} cx="10" cy="10" rx="6.4" ry="4.4" />
          <circle {...NODE_PROPS} cx="3.8" cy="10" r="1.35" />
          <circle {...NODE_PROPS} cx="16.2" cy="10" r="1.35" />
          <circle {...NODE_PROPS} cx="10" cy="5.6" r="1.35" />
          <circle {...NODE_PROPS} cx="10" cy="14.4" r="1.35" />
        </svg>
      );
    case 'polyline':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.8 14.8 6.4 8.2 10.6 5.2 14.8 6.8 11.4 10.4 13.8 14.8 4.8 14.8z" />
          <circle {...NODE_PROPS} cx="6.4" cy="8.2" r="1.3" />
          <circle {...NODE_PROPS} cx="14.6" cy="6.8" r="1.3" />
          <circle {...NODE_PROPS} cx="4.8" cy="14.8" r="1.3" />
          <circle {...NODE_PROPS} cx="13.8" cy="14.8" r="1.3" />
        </svg>
      );
    case 'triangle':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.4 4.8 15.2 15.2H5.4V4.8z" />
          <circle {...NODE_PROPS} cx="5.4" cy="5" r="1.45" />
          <circle {...NODE_PROPS} cx="5.4" cy="15.2" r="1.45" />
          <circle {...NODE_PROPS} cx="15" cy="15.2" r="1.45" />
        </svg>
      );
    case 'arc':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.6 14.8 14.6 4.8M4.6 14.8c5.6 1.8 10.6-3.2 10-10" />
          <circle {...NODE_PROPS} cx="4.8" cy="14.6" r="1.4" />
          <circle {...NODE_PROPS} cx="14.4" cy="5" r="1.4" />
          <circle {...NODE_PROPS} cx="13.5" cy="13.5" r="1.4" />
        </svg>
      );
    case 'curve':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.8 15.6C5 9.2 8.8 5.2 15.2 4.8" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.4" r="1.4" />
          <circle {...NODE_PROPS} cx="8" cy="8.2" r="1.4" />
          <circle {...NODE_PROPS} cx="15" cy="4.8" r="1.4" />
        </svg>
      );
    case 'double-curve':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.2c4.2 1.2 8.2-.4 5.5-5.2s1.3-6.4 5.5-5.2" />
          <circle {...NODE_PROPS} cx="4.6" cy="15.2" r="1.35" />
          <circle {...NODE_PROPS} cx="11.2" cy="13.8" r="1.35" />
          <circle {...NODE_PROPS} cx="8.8" cy="6.2" r="1.35" />
          <circle {...NODE_PROPS} cx="15.4" cy="4.8" r="1.35" />
        </svg>
      );

    /* ── 7. ANNOTATIONS, TEXT, CONTENT & EMOJI (12 tools) ─────────── */
    case 'text':
      return (
        <svg {...p}>
          <path {...BASE} strokeWidth="1.5" d="M4.8 4.8h10.4M4.8 4.8v1.8M15.2 4.8v1.8M10 4.8v10.7M7.8 15.5h4.4" />
        </svg>
      );
    case 'note':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="3.8" width="12.4" height="8.4" rx="1" />
          <path {...BASE} d="M7.6 6.2h4.8M10 6.2v4M10 12.2v3" />
          <circle {...NODE_PROPS} cx="10" cy="15.6" r="1.45" />
        </svg>
      );
    case 'price-note':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="3.8" width="12.4" height="8.4" rx="1" />
          <text {...TXT} x="10" y="10.1" fontSize="7px">$</text>
          <path {...BASE} d="M10 12.2v3" />
          <circle {...NODE_PROPS} cx="10" cy="15.6" r="1.45" />
        </svg>
      );
    case 'pin':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 16.5s5-4.8 5-8.5a5 5 0 1 0-10 0c0 3.7 5 8.5 5 8.5z" />
          <circle {...BASE} cx="10" cy="8" r="1.9" />
        </svg>
      );
    case 'table':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.8" y="4.5" width="12.4" height="11" rx="1" />
          <path {...BASE} d="M3.8 8.2h12.4M3.8 11.8h12.4M8.2 4.5v11" />
        </svg>
      );
    case 'callout':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 4.5h11.6a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8.4l-4.2 3.2V5.5a1 1 0 0 1 1-1z" />
        </svg>
      );
    case 'comment':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 14.8V10a5.2 5.2 0 0 1 5.2-5.2h1.2A5.2 5.2 0 0 1 15.8 10a5.2 5.2 0 0 1-5.2 5.2H4.2z" />
        </svg>
      );
    case 'price-label':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 14.8V5.2h10.2a1 1 0 0 1 1 1v5.6a1 1 0 0 1-1 1H7.5l-2 2z" />
          <circle {...NODE_PROPS} cx="5.2" cy="15.2" r="1.45" />
        </svg>
      );
    case 'signpost':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="8.8" r="5" />
          <path {...THIN} d="m10 6.2.8 1.7 1.9.3-1.4 1.3.3 1.9L10 10.5l-1.6.9.3-1.9-1.4-1.3 1.9-.3.8-1.7z" />
          <path {...BASE} d="M10 13.8v3" />
        </svg>
      );
    case 'flag-mark':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 4v12.5M5.5 4.8h9.8l-2.4 3.4 2.4 3.4H5.5" />
        </svg>
      );
    case 'image':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="4.5" width="13" height="11" rx="1.4" />
          <circle cx="7.4" cy="8.2" r="1.2" fill="currentColor" />
          <path {...BASE} d="M4.2 14.4 8 10.6l2.6 2.6 2.2-2.2 3.2 3.4" />
        </svg>
      );
    case 'font-icon':
    case 'smiley':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="6.4" />
          <circle cx="7.8" cy="8.6" r=".85" fill="currentColor" />
          <circle cx="12.2" cy="8.6" r=".85" fill="currentColor" />
          <path {...BASE} d="M7.2 11.8c.7 1.3 1.7 1.9 2.8 1.9s2.1-.6 2.8-1.9" />
        </svg>
      );

    /* ── Left Rail Utility Controls ───────────────────────────────── */
    case 'magnet':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.2 12.2V7.6a4.8 4.8 0 0 1 9.6 0v4.6H12V7.6a2 2 0 0 0-4 0v4.6H5.2z" />
          <path {...BASE} d="M5.2 9.8H8M12 9.8h2.8" />
          <path {...THIN} d="M6.4 14.4c.7.6-.7 1.3 0 2M13.4 14.4c.7.6-.7 1.3 0 2" />
        </svg>
      );
    case 'stay-drawing':
      return (
        <svg {...p}>
          <path {...BASE} d="M11.6 3.8 14.6 6.8l-6.8 6.8-3.4.8.8-3.4 6.4-7.2z" />
          <rect {...BASE} x="11.6" y="12.4" width="5" height="4.2" rx=".8" />
          <path {...BASE} d="M12.8 12.4v-1.2a1.3 1.3 0 0 1 2.6 0v1.2" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.5" y="9" width="11" height="7.5" rx="1.4" />
          <path {...BASE} d="M7 9V6.8a3 3 0 0 1 6 0V9" />
          <circle cx="10" cy="12.7" r=".9" fill="currentColor" />
        </svg>
      );
    case 'unlock':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.5" y="9" width="11" height="7.5" rx="1.4" />
          <path {...BASE} d="M7 9V6.8a3 3 0 0 1 5.6-1.4" />
          <circle cx="10" cy="12.7" r=".9" fill="currentColor" />
        </svg>
      );
    case 'hide-drawings':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 9.2s2.6-4.2 7-4.2 7 4.2 7 4.2-2.6 4.2-7 4.2-7-4.2-7-4.2z" />
          <circle {...BASE} cx="9.5" cy="9.2" r="1.9" />
          <path {...THIN} d="M16.8 13.4c-1 .9-2 1.8-3 2.5-.8-.2-1.5.2-1.9 1 .9.3 2 .2 2.7-.4.6-.5.8-1.2.6-1.8.6-.5 1.2-1 1.6-1.3" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10s2.8-4.8 7.5-4.8S17.5 10 17.5 10s-2.8 4.8-7.5 4.8S2.5 10 2.5 10z" />
          <circle {...BASE} cx="10" cy="10" r="2.1" />
        </svg>
      );
    case 'eye-off':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 3l14 14M7.8 5.6A7.4 7.4 0 0 1 10 5.2c4.7 0 7.5 4.8 7.5 4.8a13 13 0 0 1-2.4 2.9M5.2 7.4A12.4 12.4 0 0 0 2.5 10s2.8 4.8 7.5 4.8c1.1 0 2.1-.3 3-.7" />
        </svg>
      );
    case 'star':
      return (
        <svg {...p}>
          <path {...BASE} d="m10 3.3 2 4.1 4.5.7-3.2 3.2.8 4.5L10 13.7l-4.1 2.1.8-4.5-3.2-3.2 4.5-.7 2-4.1z" />
        </svg>
      );
    case 'star-filled':
      return (
        <svg {...p}>
          <path
            d="m10 3.3 2 4.1 4.5.7-3.2 3.2.8 4.5L10 13.7l-4.1 2.1.8-4.5-3.2-3.2 4.5-.7 2-4.1z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'trash':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.2 6h11.6M8 6V4.3a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8V6M5.8 6l.7 9.6a1.1 1.1 0 0 0 1.1 1h4.8a1.1 1.1 0 0 0 1.1-1L14.2 6M8.5 9.2v4.5M11.5 9.2v4.5" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...p}>
          <rect {...BASE} x="7" y="7" width="9" height="9" rx="1.2" />
          <path {...BASE} d="M13 7V5.2A1.2 1.2 0 0 0 11.8 4H5.2A1.2 1.2 0 0 0 4 5.2v6.6A1.2 1.2 0 0 0 5.2 13H7" />
        </svg>
      );

    /* ── Right Icon Rail Icons (TradingView style) ────────────────── */
    case 'watchlist':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="3.5" width="13" height="13" rx="1.4" />
          <path {...BASE} d="M6.5 7.2h7M6.5 10h7M6.5 12.8h4.5" />
        </svg>
      );
    case 'object-tree':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 3.8 16.5 7.4 10 11 3.5 7.4 10 3.8z" />
          <path {...BASE} d="M3.5 10.6 10 14.2l6.5-3.6M3.5 13.6 10 17.2l6.5-3.6" />
        </svg>
      );
    case 'data-feed':
      return (
        <svg {...p}>
          <ellipse {...BASE} cx="10" cy="5.5" rx="5.8" ry="2.2" />
          <path {...BASE} d="M4.2 5.5v9c0 1.2 2.6 2.2 5.8 2.2s5.8-1 5.8-2.2v-9" />
          <path {...BASE} d="M4.2 10c0 1.2 2.6 2.2 5.8 2.2s5.8-1 5.8-2.2" />
        </svg>
      );
    case 'help':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="6.8" />
          <path {...BASE} d="M7.9 8.1a2.2 2.2 0 1 1 3.2 1.9c-.8.4-1.1.8-1.1 1.6" />
          <circle cx="10" cy="14" r=".85" fill="currentColor" />
        </svg>
      );
    case 'close':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 15.5 4.5" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.2" r="1.8" />
          <circle {...NODE_PROPS} cx="15.2" cy="4.8" r="1.8" />
        </svg>
      );
  }
}

const KIND_TO_ICON = {
  Bars: 'bars',
  Candles: 'candles',
  'Hollow candles': 'hollow-candles',
  'Volume candles': 'volume-candles',
  Line: 'line-chart',
  'Line with markers': 'line-markers',
  'Step line': 'step-line',
  Area: 'area-chart',
  'HLC area': 'hlc-area',
  Baseline: 'baseline',
  Columns: 'columns',
  'High-low': 'high-low',
  'Volume footprint': 'volume-footprint',
  'Time price opportunity': 'tpo',
  'Session volume profile': 'session-vp',
  'Heikin Ashi': 'heikin-ashi',
  Renko: 'renko',
  'Line break': 'line-break',
  Kagi: 'kagi',
  'Point & figure': 'point-figure',
  Range: 'range-bars'
};

export function ChartKindIcon({ kind, size = 18 }) {
  return <TvIcon name={KIND_TO_ICON[kind] || 'candles'} size={size} />;
}

export function GoldCoinMark({ size = 20 }) {
  return (
    <span className="tv-gold-coin" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none">
        <circle cx="12" cy="12" r="11" fill="url(#auGrad)" stroke="#b58122" strokeWidth="1" />
        <path
          d="M7.8 15.2h8.4l-1.3-4.6H9.1l-1.3 4.6zM9.7 10.6h4.6l-.8-2.4h-3l-.8 2.4z"
          fill="#fff8e6"
        />
        <defs>
          <linearGradient id="auGrad" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f3cf7a" />
            <stop offset="1" stopColor="#c58c24" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}
