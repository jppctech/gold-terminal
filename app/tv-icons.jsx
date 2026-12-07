'use client';

/**
 * Crisp TradingView-inspired 1.4px-stroke vector icons for chart chrome,
 * drawing tools, flyouts, and right tool rail.
 */
const BASE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.45,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
};

const NODE_PROPS = {
  fill: 'var(--tv-node-fill, #ffffff)',
  stroke: 'currentColor',
  strokeWidth: 1.35
};

export function TvIcon({ name, size = 18, className = '' }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    className: className ? `tv-svg ${className}` : 'tv-svg',
    'aria-hidden': true
  };

  switch (name) {
    /* ── Top Bar & Chart Type Icons ───────────────────────────────── */
    case 'candles':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 3v2.5M6.5 13.5V17M13.5 4v2M13.5 12v4" />
          <rect {...BASE} x="4.75" y="5.5" width="3.5" height="8" rx=".7" />
          <rect {...BASE} x="11.75" y="6" width="3.5" height="6" rx=".7" fill="currentColor" fillOpacity=".18" />
        </svg>
      );
    case 'bars':
      return (
        <svg {...p}>
          <path {...BASE} d="M6.5 4v12M4 7.5h2.5M6.5 12.5H9M13.5 3.5v12M11 10.5h2.5M13.5 6.5H16" />
        </svg>
      );
    case 'line-chart':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 14 7 9.5l3.5 2.5L17.5 5" />
        </svg>
      );
    case 'area-chart':
      return (
        <svg {...p}>
          <path d="M2.5 15.5V13l4.5-4.5 3.5 2.5L17.5 5v10.5z" fill="currentColor" fillOpacity=".14" />
          <path {...BASE} d="M2.5 13 7 8.5l3.5 2.5L17.5 5" />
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
    case 'zoom-fit':
      return (
        <svg {...p}>
          <circle {...BASE} cx="9" cy="9" r="5.2" />
          <path {...BASE} d="M9 6.8v4.4M6.8 9h4.4M13 13l3.5 3.5" />
        </svg>
      );

    /* ── Left Drawing Rail & Tool Icons ───────────────────────────── */
    case 'cursor':
      return (
        <svg {...p}>
          <path {...BASE} strokeDasharray="1.8 1.6" d="M10 2.5v5M10 12.5v5M2.5 10h5M12.5 10h5" />
          <circle cx="10" cy="10" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'trend-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 15.5 4.5" />
          <circle {...NODE_PROPS} cx="4.8" cy="15.2" r="2" />
          <circle {...NODE_PROPS} cx="15.2" cy="4.8" r="2" />
        </svg>
      );
    case 'ray':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 16.5 3.5" />
          <circle {...NODE_PROPS} cx="5" cy="15" r="2" />
          <circle {...NODE_PROPS} cx="11" cy="9" r="1.6" />
        </svg>
      );
    case 'info-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 15 15 5" />
          <circle {...NODE_PROPS} cx="4.5" cy="14.5" r="1.8" />
          <circle {...NODE_PROPS} cx="14.8" cy="5.2" r="1.8" />
          <rect {...BASE} x="9.5" y="11.5" width="7" height="4.5" rx="1" />
        </svg>
      );
    case 'extended-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 17.5 17.5 2.5" />
          <circle {...NODE_PROPS} cx="7" cy="13" r="1.7" />
          <circle {...NODE_PROPS} cx="13" cy="7" r="1.7" />
        </svg>
      );
    case 'trend-angle':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 15h12.5M4 15 15 5.5M9.5 15a5.5 5.5 0 0 0-1.6-3.9" />
          <circle {...NODE_PROPS} cx="4.2" cy="14.8" r="1.7" />
        </svg>
      );
    case 'horizontal-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10h15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="2" />
        </svg>
      );
    case 'horizontal-ray':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.5 10h12" />
          <circle {...NODE_PROPS} cx="5.5" cy="10" r="2" />
        </svg>
      );
    case 'vertical-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 2.5v15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="2" />
        </svg>
      );
    case 'cross-line':
      return (
        <svg {...p}>
          <path {...BASE} d="M2.5 10h15M10 2.5v15" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="2" />
        </svg>
      );
    case 'parallel-channel':
    case 'disjoint-channel':
    case 'flat-top-bottom':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 11.5 14.5 3.5M5.5 16.5l11-8" />
          <path {...BASE} strokeDasharray="2 2" opacity=".6" d="M4.5 14l11-8" />
          <circle {...NODE_PROPS} cx="4.2" cy="11" r="1.6" />
          <circle {...NODE_PROPS} cx="14.2" cy="3.8" r="1.6" />
          <circle {...NODE_PROPS} cx="10.8" cy="12.6" r="1.6" />
        </svg>
      );
    case 'regression-trend':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 14.5 16.5 5.5" />
          <path {...BASE} opacity=".45" d="M3.5 10.5 16.5 2.5M3.5 17.5 16.5 9.5" />
        </svg>
      );
    case 'fib-retracement':
    case 'trend-based-fib-extension':
    case 'fib-channel':
    case 'fib-time-zone':
    case 'fib-speed-resistance-fan':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 4.5h14M3 8.2h14M3 11.8h14M3 15.5h14" />
          <circle {...NODE_PROPS} cx="6" cy="4.5" r="1.6" />
          <circle {...NODE_PROPS} cx="14" cy="15.5" r="1.6" />
        </svg>
      );
    case 'fib-circles':
      return (
        <svg {...p}>
          <circle {...BASE} cx="10" cy="10" r="6.8" />
          <circle {...BASE} cx="10" cy="10" r="3.8" opacity=".7" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.4" />
        </svg>
      );
    case 'pitchfork':
    case 'schiff-pitchfork':
    case 'modified-schiff-pitchfork':
    case 'inside-pitchfork':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 16 16 4M6 7l10-3M13 14l3-10" />
          <circle {...NODE_PROPS} cx="4.5" cy="15.5" r="1.6" />
          <circle {...NODE_PROPS} cx="6.2" cy="7.2" r="1.5" />
          <circle {...NODE_PROPS} cx="12.8" cy="13.8" r="1.5" />
        </svg>
      );
    case 'gann-box':
    case 'gann-fan':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="3.5" width="13" height="13" rx=".6" />
          <path {...BASE} d="M3.5 16.5 16.5 3.5M3.5 16.5 16.5 9.5M3.5 16.5 10 3.5" opacity=".75" />
        </svg>
      );
    case 'xabcd-pattern':
    case 'abcd-pattern':
    case 'cypher-pattern':
    case 'head-and-shoulders':
    case 'triangle-pattern':
    case 'elliott-impulse':
    case 'elliott-correction':
    case 'bar-pattern':
      return (
        <svg {...p}>
          <path {...BASE} d="M3 15 6.8 6.5l3.6 6.2L13.8 5 17 13" />
          <circle {...NODE_PROPS} cx="3.2" cy="14.8" r="1.4" />
          <circle {...NODE_PROPS} cx="6.8" cy="6.5" r="1.4" />
          <circle {...NODE_PROPS} cx="10.4" cy="12.7" r="1.4" />
          <circle {...NODE_PROPS} cx="13.8" cy="5.2" r="1.4" />
          <circle {...NODE_PROPS} cx="16.8" cy="13" r="1.4" />
        </svg>
      );
    case 'long-position':
      return (
        <svg {...p}>
          <rect x="3.5" y="3.5" width="13" height="7" rx=".6" fill="#089981" fillOpacity=".24" stroke="#089981" strokeWidth="1.25" />
          <rect x="3.5" y="10.5" width="13" height="6" rx=".6" fill="#f23645" fillOpacity=".22" stroke="#f23645" strokeWidth="1.25" />
          <path stroke="currentColor" strokeWidth="1.3" d="M3 10.5h14" />
        </svg>
      );
    case 'short-position':
      return (
        <svg {...p}>
          <rect x="3.5" y="3.5" width="13" height="6" rx=".6" fill="#f23645" fillOpacity=".22" stroke="#f23645" strokeWidth="1.25" />
          <rect x="3.5" y="9.5" width="13" height="7" rx=".6" fill="#089981" fillOpacity=".24" stroke="#089981" strokeWidth="1.25" />
          <path stroke="currentColor" strokeWidth="1.3" d="M3 9.5h14" />
        </svg>
      );
    case 'position-forecast':
      return (
        <svg {...p}>
          <rect {...BASE} x="3.5" y="4" width="13" height="12" rx="1" />
          <path {...BASE} d="M6 12.5 14 7.5M11.2 7.2H14V10" />
        </svg>
      );
    case 'date-and-price-range':
    case 'price-range':
    case 'date-range':
    case 'ruler':
      return (
        <svg {...p}>
          <path {...BASE} d="m4.2 13.4 9.2-9.2 2.8 2.8-9.2 9.2-2.8-2.8z" />
          <path {...BASE} d="m7.5 10.1 1.4 1.4M10 7.6l1.4 1.4M12.3 5.3l1.1 1.1" />
        </svg>
      );
    case 'anchored-vwap':
    case 'fixed-range-volume-profile':
    case 'anchored-volume-profile':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 3.5v13M4 6h10M4 9h12.5M4 12h7.5M4 15h5" />
        </svg>
      );
    case 'rectangle':
    case 'rotated-rectangle':
      return (
        <svg {...p}>
          <rect {...BASE} x="4" y="5" width="12" height="10" rx=".7" />
          <circle {...NODE_PROPS} cx="4" cy="5" r="1.5" />
          <circle {...NODE_PROPS} cx="16" cy="15" r="1.5" />
        </svg>
      );
    case 'circle':
    case 'ellipse':
      return (
        <svg {...p}>
          <ellipse {...BASE} cx="10" cy="10" rx="6.8" ry="4.8" />
          <circle {...NODE_PROPS} cx="10" cy="10" r="1.5" />
        </svg>
      );
    case 'triangle':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 4 16.5 15.5h-13L10 4z" />
          <circle {...NODE_PROPS} cx="10" cy="4.2" r="1.4" />
        </svg>
      );
    case 'brush':
      return (
        <svg {...p}>
          <path {...BASE} d="M14.8 3.8a1.8 1.8 0 0 1 2.4 2.4L9.4 14l-3.2.8.8-3.2 7.8-7.8z" />
          <path {...BASE} d="M3.5 16.5c1.5 0 2.5-.6 3.1-1.6" />
        </svg>
      );
    case 'highlighter':
      return (
        <svg {...p}>
          <path {...BASE} d="m12.8 4.2 3 3-7.3 7.3-3.5.5.5-3.5 7.3-7.3zM3.5 16.5h13" />
        </svg>
      );
    case 'arrow':
    case 'arrow-marker':
      return (
        <svg {...p}>
          <path {...BASE} d="M4.5 15.5 15.5 4.5M9.5 4.5h6v6" />
        </svg>
      );
    case 'polyline':
    case 'path':
    case 'curve':
    case 'arc':
      return (
        <svg {...p}>
          <path {...BASE} d="M3.5 14.5 7.8 7l4.2 5.5 4.5-7" />
          <circle {...NODE_PROPS} cx="3.5" cy="14.5" r="1.4" />
          <circle {...NODE_PROPS} cx="16.5" cy="5.5" r="1.4" />
        </svg>
      );
    case 'text':
      return (
        <svg {...p}>
          <path {...BASE} strokeWidth="1.55" d="M4.8 5.2h10.4M4.8 5.2v1.6M15.2 5.2v1.6M10 5.2v10.3M7.8 15.5h4.4" />
        </svg>
      );
    case 'callout':
    case 'note':
    case 'comment':
    case 'price-label':
    case 'price-note':
      return (
        <svg {...p}>
          <path {...BASE} d="M4 4.5h12a1.2 1.2 0 0 1 1.2 1.2v7.1A1.2 1.2 0 0 1 16 14H8.5L5 16.8V14H4a1.2 1.2 0 0 1-1.2-1.2V5.7A1.2 1.2 0 0 1 4 4.5z" />
          <path {...BASE} d="M6.5 8h7M6.5 10.8h4.5" />
        </svg>
      );
    case 'pin':
    case 'flag-mark':
    case 'signpost':
      return (
        <svg {...p}>
          <path {...BASE} d="M6 3.5v13.5M6 4.5h8.5l-2 3.2 2 3.3H6" />
        </svg>
      );
    case 'arrow-mark-up':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 16V4.5M5.5 9 10 4.5 14.5 9" />
        </svg>
      );
    case 'arrow-mark-down':
      return (
        <svg {...p}>
          <path {...BASE} d="M10 4v11.5M5.5 11 10 15.5 14.5 11" />
        </svg>
      );

    /* ── Left Rail Utility Controls ───────────────────────────────── */
    case 'magnet':
      return (
        <svg {...p}>
          <path {...BASE} d="M5.2 4.5v5.8a4.8 4.8 0 0 0 9.6 0V4.5h-2.8v5.8a2 2 0 0 1-4 0V4.5H5.2z" />
          <path {...BASE} d="M5.2 7.2h2.8M12 7.2h2.8" />
        </svg>
      );
    case 'stay-drawing':
      return (
        <svg {...p}>
          <path {...BASE} d="M12.5 3.8 15.5 6.8l-7.2 7.2-3.5.8.8-3.5 6.9-7.5z" />
          <rect {...BASE} x="11.8" y="12.5" width="5" height="4" rx=".8" />
          <path {...BASE} d="M13 12.5v-1.2a1.3 1.3 0 0 1 2.6 0v1.2" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.5" y="9" width="11" height="7.5" rx="1.4" />
          <path {...BASE} d="M7 9V6.8a3 3 0 0 1 6 0V9" />
        </svg>
      );
    case 'unlock':
      return (
        <svg {...p}>
          <rect {...BASE} x="4.5" y="9" width="11" height="7.5" rx="1.4" />
          <path {...BASE} d="M7 9V6.8a3 3 0 0 1 5.6-1.4" />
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

export function ChartKindIcon({ kind, size = 18 }) {
  if (kind === 'Bars') return <TvIcon name="bars" size={size} />;
  if (kind === 'Line') return <TvIcon name="line-chart" size={size} />;
  if (kind === 'Area') return <TvIcon name="area-chart" size={size} />;
  return <TvIcon name="candles" size={size} />;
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
