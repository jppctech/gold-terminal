'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Upload } from 'lucide-react';
import { defaultStyleFor } from 'lightweight-charts-drawing';
import { FRAMES, nextBucket } from '../lib/market.mjs';
import { INDICATORS } from '../lib/indicators.mjs';
import { PINE_TEMPLATES, runPineScript } from '../lib/pine-engine.mjs';
import { clearBarCache, getBarCacheStats, loadCachedBars, mergeBarBuffers, saveCachedBars } from '../lib/bar-cache.mjs';
import MarketChart from './chart';
import DrawingStyle from './drawing-style';
import DrawingToolbar, { ToolIcon } from './drawing-toolbar';
import IndicatorsModal from './indicators-modal';
import BottomDock from './bottom-dock';
import { ChartKindIcon, GoldCoinMark, TvIcon } from './tv-icons';
import Replay from './replay';
import Planner from './position-planner';
import {
  applyLiveQuote, candleCountdown, drawingHistory, KINDS, MAX_BARS,
  mergeCandles, parseWorkspace, replayBars
} from '../lib/workspace.mjs';
import { CHART_STYLE_SECTIONS } from '../lib/chart-styles.mjs';
import {
  DEFAULT_FAVORITE_TOOLS, frameOnlyToVisibility, normalizeToTvDrawings,
  nudgeTvDrawing, resolveQuickFrame, toolHint, toolLabel,
  tvDrawingVisible, tvPositionMetrics, visibilityToFrameOnly
} from '../lib/tv-drawings.mjs';

function makeDefaultPineScripts() {
  const starter = PINE_TEMPLATES[0];
  return [
    {
      id: starter.id,
      name: starter.name,
      code: starter.code,
      enabled: false,
      inputs: {},
      updatedAt: 1
    }
  ];
}

const DERIVED_BASE = { '45m': '15m', '3M': '1M', '6M': '1M', '1Y': '1M' };
const money = (x, digits = 2) => (Number.isFinite(x) ? x.toFixed(Math.max(0, Math.min(6, digits))) : '—');
const moneyComma = (x, digits = 2) =>
  Number.isFinite(x)
    ? x.toLocaleString('en-US', { minimumFractionDigits: Math.max(0, Math.min(6, digits)), maximumFractionDigits: Math.max(0, Math.min(6, digits)) })
    : '—';
const dt = (t, zone = 'UTC') =>
  t ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'medium', timeZone: zone }).format(new Date(t * 1000)) : '—';
const clockFmt = (ms, zone = 'UTC') => {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: zone
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 19);
  }
};
const zoneShort = (zone = 'UTC') => {
  const map = {
    UTC: 'UTC',
    'Asia/Kolkata': 'UTC+5:30',
    'America/New_York': 'EST',
    'Europe/London': 'GMT',
    'Asia/Tokyo': 'JST'
  };
  return map[zone] || zone;
};
const bytesFmt = (n) => (!Number.isFinite(n) ? '—' : n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB');

const BOTTOM_RANGES = [
  ['1D', '5m'],
  ['5D', '15m'],
  ['1M', '1h'],
  ['3M', '4h'],
  ['6M', '1D'],
  ['YTD', '1D'],
  ['1Y', '1W'],
  ['All', '1M']
];

function saveFile(name, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SHORTCUT_GROUPS = [
  [
    'Drawing Tools',
    [
      ['Alt + T', 'Trend line'],
      ['Alt + H', 'Horizontal line'],
      ['Alt + J', 'Horizontal ray'],
      ['Alt + V', 'Vertical line'],
      ['Alt + C', 'Cross line'],
      ['Alt + F', 'Fibonacci retracement'],
      ['Alt + Shift + R', 'Rectangle'],
      ['Alt + N', 'Note'],
      ['L / S / B / R / T / C', 'Quick Long / Short / Box / Range / Trend / Crosshair']
    ]
  ],
  [
    'Pointer & Editing',
    [
      ['Shift + Draw / Drag', 'Snap 45° angles / lock square & circle'],
      ['Ctrl (hold)', 'Temporarily invert Magnet OHLC snap'],
      ['Ctrl + Drag (body)', 'Clone drawing'],
      ['Ctrl + Click', 'Multi-select drawings'],
      ['Shift + Click (cursor)', 'Quick measure ruler'],
      ['Arrow / Shift+Arrow', 'Nudge selected drawing (1× / 10×)'],
      ['Ctrl + Z', 'Undo drawing'],
      ['Ctrl + Shift + Z / Ctrl + Y', 'Redo drawing'],
      ['Del / Backspace', 'Delete selected unlocked drawing(s)'],
      ['Esc', 'Cancel point → disarm tool → deselect']
    ]
  ],
  [
    'Chart, Scales & Replay',
    [
      ['Ctrl + Alt + H', 'Hide / show all drawings'],
      ['M', 'Cycle Magnet (Off / Weak / Strong)'],
      ['Alt + I', 'Invert price scale'],
      ['Alt + L', 'Toggle Logarithmic scale'],
      ['Alt + A', 'Create price alert at line / cursor'],
      ['Alt + S', 'Save PNG screenshot with drawings'],
      ['Alt + R / F', 'Reset / Fit chart'],
      ['Alt + G / G', 'Jump to Latest candle'],
      ['/', 'Search & add indicators'],
      ['0–9 or ,', 'Quick timeframe jump (e.g. 15, 1h, 1D)'],
      ['Space / Shift+Space', 'Replay: Step forward / Play-Pause'],
      ['? / Ctrl + /', 'Open shortcuts reference']
    ]
  ]
];

export default function Terminal() {
  const [frame, setFrame] = useState('5m');
  const [kind, setKind] = useState('Candles');
  const [bars, setBars] = useState([]);
  const [quote, setQuote] = useState(null);
  const [status, setStatus] = useState({});
  const [connected, setConnected] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(0);
  const [hover, setHover] = useState(null);
  const [tool, setTool] = useState('cursor');
  const [selectedIds, setSelectedIds] = useState([]);
  const [indicators, setIndicators] = useState([]);
  const [magnet, setMagnet] = useState('off');
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [showFavBar, setShowFavBar] = useState(false);
  const [favTools, setFavTools] = useState(DEFAULT_FAVORITE_TOOLS);
  const [tvShortcutsOnly, setTvShortcutsOnly] = useState(false);
  const [invertScale, setInvertScale] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [grid, setGrid] = useState(true);
  const [theme, setTheme] = useState('light');
  const [showDrawings, setShowDrawings] = useState(true);
  const [showIndicators, setShowIndicators] = useState(true);
  const [activeGlyph, setActiveGlyph] = useState('🔥');
  const [isZoomed, setIsZoomed] = useState(false);
  const [confirmModal, setConfirmModal] = useState(null);
  const [zone, setZone] = useState('UTC');
  // TradingView-style: right drawer closed by default; opened only on explicit right-rail or object-settings click.
  const [panel, setPanel] = useState(false);
  const [tab, setTab] = useState('Market');
  const [modal, setModal] = useState('');
  const [topMenu, setTopMenu] = useState(''); // 'symbol' | 'frames' | 'kind' | 'camera' | 'feed'
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [quickFrame, setQuickFrame] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [workspaceKey, setWorkspaceKey] = useState('mt5');
  const [alerts, setAlerts] = useState([]);
  const [notice, setNotice] = useState('');
  const [alertPrice, setAlertPrice] = useState('');
  const [direction, setDirection] = useState('above');
  const [account, setAccount] = useState(1000);
  const [riskPct, setRiskPct] = useState(1);
  const [historyRows, setHistoryRows] = useState([]);
  const [histGroup, setHistGroup] = useState('day');
  const [histAgg, setHistAgg] = useState('avg');
  const [cacheStats, setCacheStats] = useState([]);
  const [allHistoryLoading, setAllHistoryLoading] = useState(false);
  const [pineScripts, setPineScripts] = useState(() => makeDefaultPineScripts());
  const [dockOpen, setDockOpen] = useState(false);
  const [dockTab, setDockTab] = useState('pine'); // 'pine' | 'tester'
  const [dockHeight, setDockHeight] = useState(300);
  const [dockMaximized, setDockMaximized] = useState(false);
  const [activeScriptId, setActiveScriptId] = useState(() => PINE_TEMPLATES[0].id);
  const [favKinds, setFavKinds] = useState([]);
  const [backtestState, setBacktestState] = useState({
    running: false,
    scope: 'all',
    range: 'all',
    customFrom: '',
    customTo: '',
    initialCapital: 10000,
    orderQty: 1,
    commissionPct: 0,
    slippage: 0,
    barsCount: 0,
    firstTime: null,
    lastTime: null,
    result: null
  });
  const [drawingState, dispatchDraw] = useReducer(drawingHistory, { past: [], present: [], future: [] });
  const drawings = drawingState.present;
  const setDrawings = useCallback((value) => dispatchDraw({ type: 'set', value }), []);
  const [favorites, setFavorites] = useState(['1m', '5m', '15m', '1h', '4h', '1D']);
  const [replay, setReplay] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [liveKey, setLiveKey] = useState(0);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasMore, setHasMore] = useState({});
  const [detached, setDetached] = useState(false);
  const [sideWidth, setSideWidth] = useState(304);
  const [activeRange, setActiveRange] = useState('');

  const latestQuote = useRef(null);
  const fileInput = useRef(null);
  const alertInputRef = useRef(null);
  const topbarRef = useRef(null);
  const feedPopoverRef = useRef(null);
  const resize = useRef(null);
  const generation = useRef(0);
  const olderBusy = useRef(false);
  const refreshBusy = useRef(false);
  const pendingRefresh = useRef(false);
  const pendingOlderBeforeRef = useRef(null);
  const detachedRef = useRef(false);
  const hasLocalWorkspace = useRef(false);
  const serverCheckedKey = useRef('');
  const replayRef = useRef(null);
  replayRef.current = replay;
  const chartApi = useRef(null);
  const currentFrame = useRef(frame);
  const workspaceKeyRef = useRef(workspaceKey);
  const lastBars = useRef(bars);
  const selectedIdsRef = useRef(selectedIds);
  const digitsRef = useRef(2);
  const tvShortcutsOnlyRef = useRef(tvShortcutsOnly);
  const modalRef = useRef(modal);
  const quickFrameRef = useRef(quickFrame);
  const hoverPriceRef = useRef(null);
  currentFrame.current = frame;
  workspaceKeyRef.current = workspaceKey;
  lastBars.current = bars;
  selectedIdsRef.current = selectedIds;
  digitsRef.current = status.digits ?? 2;
  tvShortcutsOnlyRef.current = tvShortcutsOnly;
  modalRef.current = modal;
  quickFrameRef.current = quickFrame;

  const applyParsedWorkspace = useCallback((parsed) => {
    const d = parsed.data;
    if (d.frame) setFrame(d.frame);
    if (d.kind) setKind(d.kind);
    if (Array.isArray(d.favKinds)) setFavKinds(d.favKinds);
    if (Array.isArray(d.drawings)) {
      const migrated = normalizeToTvDrawings(d.drawings, d.account || 1000);
      dispatchDraw({ type: 'init', value: migrated.drawings });
      if (migrated.dropped > 0) setNotice(`Recovered workspace; skipped ${migrated.dropped} invalid drawing(s).`);
    } else if (parsed.droppedDrawings > 0) {
      setNotice(`Recovered workspace; skipped ${parsed.droppedDrawings} invalid drawing(s).`);
    }
    if (Array.isArray(d.favorites) && d.favorites.length) setFavorites(d.favorites);
    if (Number.isFinite(d.sideWidth)) setSideWidth(d.sideWidth);
    if (Array.isArray(d.indicators)) setIndicators(d.indicators);
    if (Array.isArray(d.alerts)) setAlerts(d.alerts);
    if (d.theme) setTheme(d.theme);
    if (d.zone) setZone(d.zone);
    if (typeof d.grid === 'boolean') setGrid(d.grid);
    if (['off', 'weak', 'strong'].includes(d.magnet)) setMagnet(d.magnet);
    if (typeof d.stayInDrawingMode === 'boolean') setStayInDrawingMode(d.stayInDrawingMode);
    if (typeof d.lockAllDrawings === 'boolean') setLockAllDrawings(d.lockAllDrawings);
    if (typeof d.showFavBar === 'boolean') setShowFavBar(d.showFavBar);
    if (typeof d.tvShortcutsOnly === 'boolean') setTvShortcutsOnly(d.tvShortcutsOnly);
    if (Array.isArray(d.favTools) && d.favTools.length) setFavTools(d.favTools);
    if (typeof d.showDrawings === 'boolean') setShowDrawings(d.showDrawings);
    if (typeof d.showIndicators === 'boolean') setShowIndicators(d.showIndicators);
    if (Array.isArray(d.pineScripts) && d.pineScripts.length) {
      setPineScripts(d.pineScripts);
      setActiveScriptId(d.pineScripts[0].id);
    }
    if (Number.isFinite(d.account)) setAccount(d.account);
    if (Number.isFinite(d.riskPct)) setRiskPct(d.riskPct);
  }, []);

  useEffect(() => {
    let activeKey = 'mt5';
    try {
      activeKey = localStorage.getItem('aurum.source') || 'mt5';
      setWorkspaceKey(activeKey);
      const v4 = localStorage.getItem(`aurum.workspace.v4:${activeKey}`);
      const raw = v4 ?? localStorage.getItem('aurum.workspace.v3');
      if (v4) hasLocalWorkspace.current = true;
      if (raw) applyParsedWorkspace(parseWorkspace(raw));
    } catch {}
    setReady(true);
    const id = setInterval(() => setNow(Date.now()), 1000);
    setNow(Date.now());
    return () => clearInterval(id);
  }, [applyParsedWorkspace]);

  // Close topbar / legend popovers on outside click or Escape.
  useEffect(() => {
    if (!topMenu) return;
    const onDown = (e) => {
      const inTop = topbarRef.current?.contains(e.target);
      const inFeed = feedPopoverRef.current?.contains(e.target);
      if (!inTop && !inFeed) setTopMenu('');
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setTopMenu('');
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [topMenu]);

  // Scope workspace per active feed source and restore from SQLite if browser localStorage is empty for that key.
  useEffect(() => {
    if (!ready || !status.source) return;
    const nextKey = status.source;
    const changedKey = nextKey !== workspaceKey;
    if (!changedKey && (hasLocalWorkspace.current || serverCheckedKey.current === nextKey)) return;
    serverCheckedKey.current = nextKey;
    if (changedKey) setWorkspaceKey(nextKey);
    try {
      localStorage.setItem('aurum.source', nextKey);
      const localRaw = localStorage.getItem(`aurum.workspace.v4:${nextKey}`);
      if (localRaw) {
        hasLocalWorkspace.current = true;
        if (changedKey) applyParsedWorkspace(parseWorkspace(localRaw));
        return;
      }
    } catch {}
    fetch(`/api/workspace?key=${encodeURIComponent(nextKey)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.data && !hasLocalWorkspace.current) applyParsedWorkspace(parseWorkspace(res.data));
      })
      .catch(() => {});
  }, [ready, status.source, workspaceKey, applyParsedWorkspace]);

  useEffect(() => {
    if (!ready) return;
    const payload = {
      frame, kind, favKinds, drawings, indicators, alerts, theme, zone, grid, magnet,
      stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly,
      showDrawings, showIndicators, pineScripts, panel, account, riskPct, favorites, sideWidth
    };
    try {
      localStorage.setItem(`aurum.workspace.v4:${workspaceKey}`, JSON.stringify(payload));
    } catch {
      setNotice('Could not save workspace to browser localStorage (quota or privacy restriction).');
    }
    const timer = setTimeout(() => {
      fetch(`/api/workspace?key=${encodeURIComponent(workspaceKey)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [
    ready, workspaceKey, frame, kind, favKinds, drawings, indicators, alerts, theme, zone, grid, magnet,
    stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly, showDrawings,
    showIndicators, pineScripts, panel, account, riskPct, favorites, sideWidth
  ]);

  const load = useCallback(async function fetchBars(f, mode = 'refresh', before, opts = {}) {
    const gen = generation.current;
    const older = mode === 'older';
    if (older && olderBusy.current) return;
    if (!older && mode !== 'initial' && detachedRef.current) return;
    if (!older && refreshBusy.current && mode !== 'initial') {
      pendingRefresh.current = true;
      return;
    }
    if (older) {
      olderBusy.current = true;
      setOlderLoading(true);
    } else {
      refreshBusy.current = true;
    }

    try {
      const limit = older ? 3000 : 1500;
      const forceParam = older || opts.force ? '&force=1' : '';
      const r = await fetch(`/api/candles?frame=${encodeURIComponent(f)}&limit=${limit}${before ? '&before=' + before : ''}&seek=1${forceParam}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000)
      });
      if (!r.ok) throw Error('Candle request failed');
      const d = await r.json();
      if (gen !== generation.current || currentFrame.current !== f) return;
      if (
        d.quote &&
        (!latestQuote.current || (d.quote.time_msc ?? d.quote.time * 1000) >= (latestQuote.current.time_msc ?? latestQuote.current.time * 1000))
      ) {
        latestQuote.current = d.quote;
        setQuote(d.quote);
      }
      setStatus((s) => ({ ...s, ...d.status }));
      if (typeof d.hasMore === 'boolean') setHasMore((prev) => ({ ...prev, [f]: d.hasMore }));

      const srcKey = d.status?.source || workspaceKeyRef.current || 'mt5';
      let slidedOffLiveEdge = false;
      let mergedSnapshot = null;
      setBars((old) => {
        const prevOldest = old[0]?.time;
        // Preserve already-hydrated cached older bars on initial load instead of wiping them out!
        const base = mode === 'initial' ? old : old;
        const mergeMode = mode === 'initial' ? 'refresh' : mode;
        const merged = mergeCandles(base, d.bars || [], mergeMode, MAX_BARS);
        mergedSnapshot = merged;
        if (older && old.length + (d.bars?.length || 0) > MAX_BARS && merged.length === MAX_BARS && prevOldest && merged[0]?.time < prevOldest) {
          slidedOffLiveEdge = true;
        }
        return d.status?.source === 'mt5' && !detachedRef.current && !slidedOffLiveEdge
          ? applyLiveQuote(merged, latestQuote.current, f)
          : merged;
      });

      if (mergedSnapshot?.length) {
        saveCachedBars(srcKey, f, mergedSnapshot).catch(() => {});
      }

      if (slidedOffLiveEdge) {
        detachedRef.current = true;
        setDetached(true);
      }
      if (older) {
        if (d.bars?.length) {
          pendingOlderBeforeRef.current = null;
        } else if (d.backfilling) {
          pendingOlderBeforeRef.current = { frame: f, before };
          setNotice('Fetching older broker candles in the background…');
        } else {
          pendingOlderBeforeRef.current = null;
          setNotice(
            d.hasMore === false
              ? 'Reached earliest available stored candles for ' + f + '.'
              : 'No stored candles in this earlier window. Backfill is still collecting.'
          );
        }
      }
      setErr('');
    } catch (e) {
      if (gen === generation.current) setErr(e.message);
    } finally {
      if (gen === generation.current) {
        if (older) {
          olderBusy.current = false;
          setOlderLoading(false);
        } else {
          refreshBusy.current = false;
          setLoaded(true);
          if (pendingRefresh.current) {
            pendingRefresh.current = false;
            fetchBars(f);
          }
        }
      }
    }
  }, []);

  const loadAllHistory = useCallback(async (f, { updateChart = true } = {}) => {
    const srcKey = status.source || workspaceKeyRef.current || 'mt5';
    setAllHistoryLoading(true);
    try {
      const [cached, res] = await Promise.all([
        loadCachedBars(srcKey, f).catch(() => []),
        fetch(`/api/candles/all?frame=${encodeURIComponent(f)}&max=${MAX_BARS}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(25000)
        })
          .then((r) => (r.ok ? r.json() : { bars: [] }))
          .catch(() => ({ bars: [] }))
      ]);
      const combined = mergeBarBuffers(cached, res.bars || [], MAX_BARS);
      if (combined.length) {
        saveCachedBars(srcKey, f, combined).catch(() => {});
        if (updateChart && currentFrame.current === f) {
          setBars(
            srcKey === 'mt5' && !detachedRef.current
              ? applyLiveQuote(combined, latestQuote.current, f)
              : combined
          );
        }
      }
      getBarCacheStats().then(setCacheStats).catch(() => {});
      return combined;
    } finally {
      setAllHistoryLoading(false);
    }
  }, [status.source]);

  useEffect(() => {
    generation.current++;
    const gen = generation.current;
    olderBusy.current = false;
    refreshBusy.current = false;
    pendingRefresh.current = false;
    pendingOlderBeforeRef.current = null;
    detachedRef.current = false;
    setDetached(false);
    setOlderLoading(false);
    setBars([]);
    setHover(null);
    setLoaded(false);
    setReplay(null);
    setPlaying(false);
    setIsZoomed(false);

    // Hydrate cached bars immediately so historical candles never disappear on reload or timeframe switch.
    const srcKey = workspaceKeyRef.current || 'mt5';
    loadCachedBars(srcKey, frame)
      .then((cached) => {
        if (gen !== generation.current || currentFrame.current !== frame) return;
        if (cached.length) {
          setBars((old) => (old.length ? mergeBarBuffers(cached, old, MAX_BARS) : cached));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (gen === generation.current && currentFrame.current === frame) {
          load(frame, 'initial');
        }
      });
  }, [frame, load]);

  useEffect(() => {
    const es = new EventSource('/api/stream');
    es.onopen = () => {
      setConnected(true);
      if (!detachedRef.current) load(currentFrame.current);
    };
    es.onerror = () => setConnected(false);
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.status) setStatus((s) => ({ ...s, ...d.status }));
        if (
          d.quote &&
          (!latestQuote.current || (d.quote.time_msc ?? d.quote.time * 1000) >= (latestQuote.current.time_msc ?? latestQuote.current.time * 1000))
        ) {
          latestQuote.current = d.quote;
          setQuote(d.quote);
          if (d.type === 'quote' && d.status?.source === 'mt5' && !detachedRef.current) {
            setBars((old) => applyLiveQuote(old, d.quote, currentFrame.current));
          }
        }
        if (d.type === 'history') {
          const active = currentFrame.current;
          const base = DERIVED_BASE[active] || active;
          if (!d.frames || d.frames.includes(base)) {
            if (d.updates?.[active] && !d.bulk && !detachedRef.current && base === active) {
              setBars((old) => applyLiveQuote(mergeCandles(old, d.updates[active], 'refresh', MAX_BARS), latestQuote.current, active));
            } else if (d.bulk) {
              setHasMore((prev) => ({ ...prev, [active]: true }));
              const pending = pendingOlderBeforeRef.current;
              if (pending && pending.frame === active && pending.before) {
                pendingOlderBeforeRef.current = null;
                load(active, 'older', pending.before);
              } else if (!detachedRef.current || !lastBars.current.length) {
                load(active);
              }
            } else {
              if (!detachedRef.current || !lastBars.current.length) load(active);
            }
          }
        } else if (d.type === 'quote' && d.status?.source !== 'mt5' && !detachedRef.current) {
          load(currentFrame.current);
        }
      } catch {}
    };
    const fallback = setInterval(() => {
      if (!detachedRef.current) load(currentFrame.current);
    }, 15000);
    const timer = setInterval(
      () =>
        fetch('/api/status', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d && setStatus((s) => ({ ...s, ...d })))
          .catch(() => {}),
      15000
    );
    fetch('/api/status')
      .then((r) => r.json())
      .then((d) => setStatus((s) => ({ ...s, ...d })))
      .catch(() => {});
    return () => {
      es.close();
      clearInterval(timer);
      clearInterval(fallback);
    };
  }, [load]);

  const digits = status.digits ?? 2;
  const age = quote && now ? Math.floor((now - (quote.time_msc ?? quote.time * 1000)) / 1000) : null;
  const isMT5 = status.source !== 'gold';
  const sourceLabel = isMT5 ? status.broker || 'MT5' : 'Gold API';
  const fresh = connected && age !== null && age >= -5 && age <= (isMT5 ? 15 : 90) && !status.error && (!isMT5 || status.connected === true);

  useEffect(() => {
    if (!fresh || !quote || replayRef.current) return;
    const fired = alerts.filter((a) => !a.fired && (a.direction === 'above' ? quote.price >= a.price : quote.price <= a.price));
    if (fired.length) {
      setAlerts((old) => old.map((a) => (fired.some((x) => x.id === a.id) ? { ...a, fired: quote.time } : a)));
      setNotice(fired.map((a) => `Alert: gold ${a.direction} $${a.price}`).join(' · '));
    }
  }, [quote, fresh, alerts, replay]);

  const displayBars = useMemo(() => (replay ? replayBars(replay.bars, replay.bars[replay.index]?.time) : bars), [replay, bars]);
  const replayCutoff = replay ? replay.bars[replay.index]?.time ?? null : null;
  const visibleDrawings = useMemo(
    () => (replay ? drawings.filter((d) => tvDrawingVisible(d, replayCutoff)) : drawings),
    [drawings, replay, replayCutoff]
  );
  const chartPrice = replay ? displayBars.at(-1)?.close : quote?.price ?? displayBars.at(-1)?.close;
  hoverPriceRef.current = hover?.close ?? chartPrice ?? null;
  const remaining = !replay && now && displayBars.length ? Math.max(0, nextBucket(displayBars.at(-1).time, frame) - Math.floor(now / 1000)) : 0;
  const bar = hover || displayBars.at(-1);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const selectedDrawing = selectedId ? drawings.find((x) => x.id === selectedId) : null;
  const pos = selectedDrawing ? tvPositionMetrics(selectedDrawing, (account * riskPct) / 100, isMT5 ? status.contractSize || 100 : 100) : null;
  const prevBar = displayBars.length > 1 ? displayBars.at(-2) : null;
  const barChange = bar && Number.isFinite(bar.open) && Number.isFinite(bar.close) ? bar.close - bar.open : null;
  const barChangePct = bar && Number.isFinite(bar.open) && bar.open > 0 && barChange !== null ? (barChange / bar.open) * 100 : null;
  const sessionChange = prevBar && Number.isFinite(chartPrice) ? chartPrice - prevBar.close : barChange;
  const armedAlertsCount = alerts.filter((a) => !a.fired).length;

  const toggleIndicator = (id, p) =>
    setIndicators((old) =>
      old.some((i) => i.id === id) ? old.filter((i) => i.id !== id) : [...old, { id, period: p === 0 ? 0 : p || 14 }]
    );

  const resolveBacktestWindow = useCallback(
    (barsList) => {
      const lastT = barsList.at(-1)?.time || 0;
      const rangeSecMap = { '1d': 86400, '7d': 7 * 86400, '30d': 30 * 86400, '90d': 90 * 86400 };
      if (backtestState.range === 'custom') {
        const sMs = backtestState.customFrom ? Date.parse(`${backtestState.customFrom}T00:00:00Z`) : NaN;
        const eMs = backtestState.customTo ? Date.parse(`${backtestState.customTo}T23:59:59Z`) : NaN;
        return {
          startTime: Number.isFinite(sMs) ? Math.floor(sMs / 1000) : undefined,
          endTime: Number.isFinite(eMs) ? Math.floor(eMs / 1000) : undefined
        };
      }
      const startTime = rangeSecMap[backtestState.range] && lastT ? lastT - rangeSecMap[backtestState.range] : undefined;
      return { startTime, endTime: undefined };
    },
    [backtestState.range, backtestState.customFrom, backtestState.customTo]
  );

  // Evaluate enabled Pine scripts (and active script when dock is open) live on chart bars.
  const pineEvalMap = useMemo(() => {
    const map = new Map();
    const { startTime, endTime } = resolveBacktestWindow(displayBars);
    for (const s of pineScripts) {
      if (!s.enabled && (!dockOpen || s.id !== activeScriptId)) continue;
      map.set(
        s.id,
        runPineScript(s.code, displayBars, {
          inputOverrides: s.inputs || {},
          initialCapital: backtestState.initialCapital,
          orderQty: backtestState.orderQty,
          commissionPct: backtestState.commissionPct,
          slippage: backtestState.slippage,
          startTime,
          endTime
        })
      );
    }
    return map;
  }, [
    pineScripts,
    displayBars,
    dockOpen,
    activeScriptId,
    backtestState.initialCapital,
    backtestState.orderQty,
    backtestState.commissionPct,
    backtestState.slippage,
    resolveBacktestWindow
  ]);

  const enabledPineScripts = useMemo(() => pineScripts.filter((s) => s.enabled), [pineScripts]);

  const pineOutputs = useMemo(
    () =>
      enabledPineScripts
        .map((s) => {
          const res = pineEvalMap.get(s.id);
          if (!res || !res.ok) return null;
          return {
            scriptId: s.id,
            title: res.meta?.title || s.name,
            plots: res.plots,
            hlines: res.hlines,
            markers: res.markers,
            backtest: res.backtest
          };
        })
        .filter(Boolean),
    [enabledPineScripts, pineEvalMap]
  );

  const activePineResult = pineEvalMap.get(activeScriptId) || null;

  const runBacktestAll = useCallback(
    async (scriptId, overrideCode) => {
      const targetId = scriptId || activeScriptId || pineScripts[0]?.id;
      const script = pineScripts.find((s) => s.id === targetId);
      if (!script) return;
      const codeToRun = typeof overrideCode === 'string' ? overrideCode : script.code;
      setBacktestState((prev) => ({ ...prev, running: true }));
      try {
        const sourceBars =
          backtestState.scope === 'all'
            ? await loadAllHistory(currentFrame.current, { updateChart: false })
            : lastBars.current;
        const barsToTest = sourceBars.length ? sourceBars : lastBars.current;
        const { startTime, endTime } = resolveBacktestWindow(barsToTest);
        const result = runPineScript(codeToRun, barsToTest, {
          inputOverrides: script.inputs || {},
          initialCapital: backtestState.initialCapital,
          orderQty: backtestState.orderQty,
          commissionPct: backtestState.commissionPct,
          slippage: backtestState.slippage,
          startTime,
          endTime
        });
        setBacktestState((prev) => ({
          ...prev,
          running: false,
          barsCount: barsToTest.length,
          firstTime: barsToTest[0]?.time ?? null,
          lastTime: barsToTest.at(-1)?.time ?? null,
          result
        }));
      } catch (e) {
        setBacktestState((prev) => ({ ...prev, running: false }));
        setNotice(`Backtest failed: ${e.message}`);
      }
    },
    [
      activeScriptId,
      pineScripts,
      backtestState.scope,
      backtestState.initialCapital,
      backtestState.orderQty,
      backtestState.commissionPct,
      backtestState.slippage,
      resolveBacktestWindow,
      loadAllHistory
    ]
  );

  const createPineScript = useCallback(() => {
    const id = 'pine-' + crypto.randomUUID().slice(0, 8);
    const blank = {
      id,
      name: `My Script ${pineScripts.length + 1}`,
      code: `//@version=5\nindicator("My Custom Indicator", overlay=true)\nlen = input.int(20, "EMA Length", minval=2, maxval=500)\nemaVal = ta.ema(close, len)\nplot(emaVal, "EMA", color=#2962ff, linewidth=2)\n`,
      enabled: true,
      inputs: {},
      updatedAt: Date.now()
    };
    setPineScripts((old) => [blank, ...old]);
    setActiveScriptId(id);
    setDockTab('pine');
    setDockOpen(true);
  }, [pineScripts.length]);

  const savePineScript = useCallback((id, patch) => {
    setPineScripts((old) => old.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)));
  }, []);

  const togglePineScript = useCallback((id) => {
    setPineScripts((old) => old.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  }, []);

  const deletePineScript = useCallback(
    (id) => {
      const target = pineScripts.find((s) => s.id === id);
      if (!target) return;
      setConfirmModal({
        title: 'Delete Pine Script',
        message: `Remove "${target.name}" from your saved scripts?`,
        confirmLabel: 'Delete',
        onConfirm: () => {
          setPineScripts((old) => {
            const next = old.filter((s) => s.id !== id);
            if (activeScriptId === id) setActiveScriptId(next[0]?.id || '');
            return next;
          });
          setConfirmModal(null);
        }
      });
    },
    [pineScripts, activeScriptId]
  );

  const usePineTemplate = useCallback((tpl, { addToChart = true, openEditor = false } = {}) => {
    const existing = pineScripts.find((s) => s.id === tpl.id);
    if (existing) {
      setPineScripts((old) =>
        old.map((s) => (s.id === tpl.id ? { ...s, enabled: addToChart ? true : s.enabled, updatedAt: Date.now() } : s))
      );
      setActiveScriptId(existing.id);
    } else {
      const created = {
        id: tpl.id,
        name: tpl.name,
        code: tpl.code,
        enabled: addToChart,
        inputs: {},
        updatedAt: Date.now()
      };
      setPineScripts((old) => [created, ...old]);
      setActiveScriptId(created.id);
    }
    if (openEditor) {
      setDockTab('pine');
      setDockOpen(true);
    }
  }, [pineScripts]);

  const handleReachLeftEdge = useCallback(() => {
    if (olderBusy.current || replayRef.current) return;
    if (hasMore[currentFrame.current] === false) return;
    const oldest = lastBars.current[0]?.time;
    if (oldest) load(currentFrame.current, 'older', oldest);
  }, [hasMore, load]);

  const handleAddImageFile = useCallback(async (file) => {
    try {
      await chartApi.current?.addImageFile?.(file);
    } catch (e) {
      setNotice(e.message || 'Could not add image');
    }
  }, []);

  const onReady = useCallback((api) => {
    chartApi.current = api;
  }, []);

  const exportPng = useCallback(() => {
    const img = chartApi.current?.screenshot?.();
    if (img) {
      const a = document.createElement('a');
      a.download = `XAUUSD-${currentFrame.current}.png`;
      a.href = img.toDataURL('image/png');
      a.click();
    }
  }, []);

  const exportCsv = useCallback(() => {
    const csv = [
      'time_utc,open,high,low,close,source,samples,tick_volume,spread_points,real_volume',
      ...displayBars.map((b) =>
        [new Date(b.time * 1000).toISOString(), b.open, b.high, b.low, b.close, b.source, b.samples, b.tick_volume ?? '', b.spread ?? '', b.real_volume ?? ''].join(',')
      )
    ].join('\n');
    saveFile('XAUUSD-' + frame + '.csv', csv, 'text/csv');
  }, [displayBars, frame]);

  const jumpToLatest = useCallback(() => {
    if (detachedRef.current) {
      detachedRef.current = false;
      setDetached(false);
      load(currentFrame.current, 'initial');
    }
    setLiveKey((x) => x + 1);
  }, [load]);

  const cycleMagnet = useCallback(() => {
    setMagnet((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'));
  }, []);

  const toggleFavTool = useCallback((id) => {
    setFavTools((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id].slice(0, 16)));
  }, []);

  const openQuickAlert = useCallback((prefillPrice) => {
    const price = prefillPrice ?? hoverPriceRef.current;
    if (Number.isFinite(price) && price > 0) setAlertPrice(price.toFixed(digitsRef.current));
    setTab('Alerts');
    setPanel(true);
    setTimeout(() => alertInputRef.current?.focus(), 40);
  }, []);

  const toggleRailTab = useCallback((nextTab) => {
    if (replayRef.current && nextTab !== 'Market' && nextTab !== 'Data') return;
    setPanel((isOpen) => {
      if (isOpen && tab === nextTab) return false;
      setTab(nextTab);
      return true;
    });
  }, [tab]);

  const patchDrawing = useCallback(
    (id, patch) => {
      setDrawings((old) =>
        old.map((d) => {
          if (d.id !== id) return d;
          return patch.stylePatch ? { ...d, style: { ...d.style, ...patch.stylePatch } } : { ...d, ...patch };
        })
      );
    },
    [setDrawings]
  );

  const updatePoint = (i, k, value) => {
    const v = Number(value);
    if (!selectedDrawing || selectedDrawing.locked || !Number.isFinite(v) || v <= 0 || (k === 'time' && !Number.isSafeInteger(v))) return;
    patchDrawing(selectedDrawing.id, {
      points: selectedDrawing.points.map((p, j) => (j === i ? { ...p, [k]: v } : p))
    });
  };

  useEffect(() => {
    if (!panel || tab !== 'Data') return;
    let stop = false;
    const refresh = () => {
      fetch('/api/history?group=' + histGroup + '&aggregation=' + histAgg)
        .then((r) => r.json())
        .then((d) => {
          if (!stop) setHistoryRows(d.rows || []);
        })
        .catch(() => {});
      getBarCacheStats()
        .then((rows) => {
          if (!stop) setCacheStats(rows);
        })
        .catch(() => {});
    };
    refresh();
    const id = setInterval(refresh, 15000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [panel, tab, histGroup, histAgg]);

  const startReplay = () => {
    if (bars.length < 2) return;
    setReplay({ bars: [...bars], index: Math.max(0, bars.length - 101) });
    setTool('cursor');
    setSelectedIds([]);
    if (panel && tab !== 'Market' && tab !== 'Data') setTab('Market');
    setPlaying(false);
    setHover(null);
    setResetKey((k) => k + 1);
  };
  const stopReplay = () => {
    setReplay(null);
    setPlaying(false);
    setHover(null);
    setResetKey((k) => k + 1);
  };
  const setReplayIndex = (i) => {
    setReplay((r) => (r ? { ...r, index: Math.max(0, Math.min(r.bars.length - 1, i)) } : null));
    setHover(null);
  };

  useEffect(() => {
    if (!playing || !replay) return;
    if (replay.index >= replay.bars.length - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setReplayIndex(replay.index + 1), 1000 / speed);
    return () => clearTimeout(t);
  }, [playing, replay, speed]);

  // Note: Intentionally NO auto-open right sidebar on drawing selection!
  // Drawing style and actions appear in the floating TradingView object toolbar on the chart.

  const createPosition = (side, entry, distance, rr) => {
    const t = displayBars.at(-1)?.time;
    if (!t || replay) return;
    let endTime = t;
    for (let i = 0; i < 12; i++) endTime = nextBucket(endTime, frame);
    const kindName = side === 'long' ? 'long-position' : 'short-position';
    const id = crypto.randomUUID();
    const item = {
      id,
      kind: kindName,
      points: [
        { time: t, price: entry },
        { time: endTime, price: entry }
      ],
      style: {
        ...defaultStyleFor(kindName),
        stopLevel: distance,
        profitLevel: distance * rr,
        accountSize: account,
        lotSize: 1,
        qtyPrecision: '2',
        riskDisplayMode: 'money',
        riskAmount: (account * riskPct) / 100
      }
    };
    setDrawings((old) => [...old, item]);
    setSelectedIds([id]);
  };

  // Global TradingView keyboard shortcuts & arrow-key nudging.
  useEffect(() => {
    const fn = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable) return;
      const k = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (modalRef.current) {
          e.stopPropagation();
          setModal('');
          return;
        }
        if (quickFrameRef.current !== null) {
          e.stopPropagation();
          setQuickFrame(null);
          return;
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'h') {
        e.preventDefault();
        setShowDrawings((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (!replayRef.current && k === 'z') {
          e.preventDefault();
          dispatchDraw({ type: e.shiftKey ? 'redo' : 'undo' });
          return;
        }
        if (!replayRef.current && k === 'y') {
          e.preventDefault();
          dispatchDraw({ type: 'redo' });
          return;
        }
        if (e.key === '/') {
          e.preventDefault();
          setModal((m) => (m === 'shortcuts' ? '' : 'shortcuts'));
          return;
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const altTools = { t: 'trend-line', h: 'horizontal-line', j: 'horizontal-ray', v: 'vertical-line', c: 'cross-line', f: 'fib-retracement', n: 'note' };
        if (e.shiftKey && k === 'r' && !replayRef.current) {
          e.preventDefault();
          setTool('rectangle');
          setSelectedIds([]);
          return;
        }
        if (!e.shiftKey && altTools[k] && !replayRef.current) {
          e.preventDefault();
          setTool(altTools[k]);
          setSelectedIds([]);
          return;
        }
        if (k === 'r') {
          e.preventDefault();
          setResetKey((x) => x + 1);
          return;
        }
        if (k === 'g') {
          e.preventDefault();
          jumpToLatest();
          return;
        }
        if (k === 'i') {
          e.preventDefault();
          setInvertScale((v) => !v);
          return;
        }
        if (k === 'l') {
          e.preventDefault();
          setLogScale((v) => !v);
          return;
        }
        if (k === 'a') {
          e.preventDefault();
          openQuickAlert();
          return;
        }
        if (k === 's') {
          e.preventDefault();
          exportPng();
          return;
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setModal('shortcuts');
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        setModal('indicators');
        return;
      }
      if (/^[0-9,]$/.test(e.key)) {
        e.preventDefault();
        setQuickFrame(e.key === ',' ? '' : e.key);
        return;
      }

      if (e.key === ' ' && replayRef.current) {
        e.preventDefault();
        if (e.shiftKey) setPlaying((p) => !p);
        else setReplay((r) => (r ? { ...r, index: Math.min(r.bars.length - 1, r.index + 1) } : null));
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && selectedIdsRef.current.length && !replayRef.current) {
        e.preventDefault();
        const mult = e.shiftKey ? 10 : 1;
        const barDelta = e.key === 'ArrowLeft' ? -mult : e.key === 'ArrowRight' ? mult : 0;
        const tick = 10 ** -Math.max(0, Math.min(6, digitsRef.current));
        const priceDelta = e.key === 'ArrowUp' ? mult * tick : e.key === 'ArrowDown' ? -mult * tick : 0;
        const coords = chartApi.current?.getCoords?.();
        const selSet = new Set(selectedIdsRef.current);
        setDrawings((old) =>
          old.map((d) => (selSet.has(d.id) && !d.locked ? nudgeTvDrawing(d, barDelta, priceDelta, coords, digitsRef.current) : d))
        );
        return;
      }

      if (tvShortcutsOnlyRef.current) return;

      const quickKeys = {
        h: 'horizontal-line',
        v: 'vertical-line',
        t: 'trend-line',
        b: 'rectangle',
        l: 'long-position',
        s: 'short-position',
        r: 'date-and-price-range',
        c: 'cursor'
      };
      if (quickKeys[k] && !replayRef.current) {
        setTool(quickKeys[k]);
        setSelectedIds([]);
        return;
      }
      if (k === 'm') cycleMagnet();
      if (k === 'f') setResetKey((x) => x + 1);
      if (k === 'g') jumpToLatest();
    };
    window.addEventListener('keydown', fn, true);
    return () => window.removeEventListener('keydown', fn, true);
  }, [jumpToLatest, cycleMagnet, openQuickAlert, exportPng, setDrawings]);

  const importWorkspace = async (e) => {
    try {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2e6) throw Error('Workspace file too large');
      const x = JSON.parse(await file.text());
      const { drawings: migrated, dropped } = normalizeToTvDrawings(x.drawings || [], account);
      setDrawings(migrated);
      setSelectedIds([]);
      if (FRAMES.includes(x.frame)) setFrame(x.frame);
      if (KINDS.includes(x.kind)) setKind(x.kind);
      if (Array.isArray(x.indicators)) {
        setIndicators(
          x.indicators
            .filter((i) => INDICATORS.some((j) => j[0] === i.id))
            .slice(0, 20)
            .map((i) => {
              const def = INDICATORS.find((j) => j[0] === i.id)?.[2] ?? 14;
              return { id: i.id, period: def === 0 ? 0 : Math.min(500, Math.max(2, Number(i.period) || def)) };
            })
        );
      }
      if (Array.isArray(x.pineScripts) && x.pineScripts.length) {
        const parsedWs = parseWorkspace({ pineScripts: x.pineScripts });
        if (parsedWs.data.pineScripts?.length) {
          setPineScripts(parsedWs.data.pineScripts);
          setActiveScriptId(parsedWs.data.pineScripts[0].id);
        }
      }
      setNotice(dropped ? `Workspace imported (${dropped} invalid drawings skipped)` : 'Workspace imported');
      setModal('');
    } catch (e) {
      setNotice(e.message);
    } finally {
      e.target.value = '';
    }
  };

  const hintText = toolHint(tool);
  const selectedFrameOnly = selectedDrawing ? visibilityToFrameOnly(selectedDrawing.visibility, frame) : null;
  const sellPrice = Number.isFinite(quote?.bid) ? quote.bid : chartPrice;
  const buyPrice = Number.isFinite(quote?.ask) ? quote.ask : chartPrice;
  const spreadText = Number.isFinite(quote?.spread)
    ? quote.spread.toFixed(digits)
    : Number.isFinite(buyPrice) && Number.isFinite(sellPrice)
      ? Math.max(0, buyPrice - sellPrice).toFixed(digits)
      : '—';

  const feedStatusText = replay
    ? 'Replay'
    : fresh
      ? 'Live'
      : status.loading
        ? 'Syncing'
        : connected
          ? (displayBars.length ? 'Idle' : 'Ready')
          : 'Offline';

  const feedStatusTone = replay ? 'replay' : fresh ? 'live' : connected ? 'idle' : 'offline';

  return (
    <div className={'terminal ' + theme}>
      {/* Single unified TradingView-style top toolbar */}
      <header className="tv-topbar" ref={topbarRef}>
        <button
          type="button"
          className="tv-brand-btn"
          title="Aurum XAUUSD Workspace · Settings"
          aria-label="Aurum Workspace settings"
          onClick={() => setModal('settings')}
        >
          <span className="tv-brand-badge">Au</span>
        </button>

        {/* Symbol Selector inline in top bar */}
        <div className="tv-menu-anchor">
          <button
            type="button"
            className={'tv-symbol-btn' + (topMenu === 'symbol' ? ' open' : '')}
            aria-label="Symbol XAUUSD details"
            aria-expanded={topMenu === 'symbol'}
            onClick={() => setTopMenu((m) => (m === 'symbol' ? '' : 'symbol'))}
          >
            <TvIcon name="search" size={15} />
            <strong>{status.symbol || 'XAUUSD'}</strong>
          </button>
          {topMenu === 'symbol' && (
            <div className="tv-popover tv-symbol-popover" role="dialog" aria-label="Symbol summary">
              <div className="tv-pop-title">
                <GoldCoinMark size={20} />
                <div>
                  <strong>{status.symbol || 'XAUUSD'}</strong>
                  <span>Gold Spot / U.S. Dollar · {sourceLabel}</span>
                </div>
              </div>
              <div className="tv-pop-price">
                <span>{moneyComma(chartPrice, digits)}</span>
                <em className={(sessionChange ?? 0) >= 0 ? 'up' : 'down'}>
                  {sessionChange === null ? '—' : `${sessionChange >= 0 ? '+' : ''}${money(sessionChange, digits)}`}
                </em>
              </div>
              <div className="tv-pop-meta">
                <div><span>Bid</span><b>{moneyComma(sellPrice, digits)}</b></div>
                <div><span>Ask</span><b>{moneyComma(buyPrice, digits)}</b></div>
                <div><span>Spread</span><b>{spreadText}</b></div>
              </div>
              <button
                type="button"
                className="tv-pop-link"
                onClick={() => {
                  setTopMenu('');
                  setTab('Market');
                  setPanel(true);
                }}
              >
                Open Position Planner & Market Panel
              </button>
            </div>
          )}
        </div>

        <span className="tv-sep" />

        {/* Timeframe Selector */}
        <div className="tv-timeframes" role="group" aria-label="Timeframes">
          {favorites.map((f) => (
            <button
              key={f}
              type="button"
              className={'tv-tf-btn' + (frame === f ? ' active' : '')}
              onClick={() => {
                setFrame(f);
                setActiveRange('');
              }}
            >
              {f}
            </button>
          ))}
          {!favorites.includes(frame) && (
            <button type="button" className="tv-tf-btn active">
              {frame}
            </button>
          )}
          <div className="tv-menu-anchor">
            <button
              type="button"
              className={'tv-icon-btn tv-tf-drop' + (topMenu === 'frames' ? ' active' : '')}
              title="All timeframes & favorites"
              aria-label="All timeframes"
              aria-expanded={topMenu === 'frames'}
              onClick={() => setTopMenu((m) => (m === 'frames' ? '' : 'frames'))}
            >
              <TvIcon name="chevron-down" size={14} />
            </button>
            {topMenu === 'frames' && (
              <div className="tv-popover tv-frames-popover" role="menu" aria-label="All timeframes">
                <div className="tv-pop-head">Timeframes</div>
                <div className="tv-frames-list">
                  {FRAMES.map((f) => {
                    const isFav = favorites.includes(f);
                    return (
                      <div key={f} className={'tv-frame-row' + (frame === f ? ' active' : '')}>
                        <button
                          type="button"
                          role="menuitem"
                          className="tv-frame-pick"
                          onClick={() => {
                            setFrame(f);
                            setActiveRange('');
                            setTopMenu('');
                          }}
                        >
                          {f}
                        </button>
                        <button
                          type="button"
                          className={'tv-frame-star' + (isFav ? ' starred' : '')}
                          title={isFav ? `Unpin ${f}` : `Pin ${f} to top bar`}
                          aria-label={isFav ? `Unpin ${f}` : `Pin ${f}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFavorites((old) =>
                              old.includes(f)
                                ? old.length > 1 ? old.filter((x) => x !== f) : old
                                : FRAMES.filter((x) => old.includes(x) || x === f).slice(0, 10)
                            );
                          }}
                        >
                          <TvIcon name={isFav ? 'star-filled' : 'star'} size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <span className="tv-sep" />

        {/* Chart Style Selector (All 21 TradingView Styles + Favorites) */}
        <div className="tv-kind-group">
          {favKinds.map((fk) => (
            <button
              key={fk}
              type="button"
              className={'tv-icon-btn sm' + (kind === fk ? ' active' : '')}
              title={fk}
              aria-label={`Chart style ${fk}`}
              onClick={() => setKind(fk)}
            >
              <ChartKindIcon kind={fk} size={17} />
            </button>
          ))}
          <div className="tv-menu-anchor">
            <button
              type="button"
              className={'tv-tool-btn' + (topMenu === 'kind' ? ' active' : '')}
              title={`Chart style: ${kind}`}
              aria-label={`Chart style ${kind}`}
              aria-expanded={topMenu === 'kind'}
              onClick={() => setTopMenu((m) => (m === 'kind' ? '' : 'kind'))}
            >
              <ChartKindIcon kind={kind} size={18} />
              <TvIcon name="chevron-down" size={12} />
            </button>
            {topMenu === 'kind' && (
              <div className="tv-popover tv-kind-popover" role="menu" aria-label="Chart styles">
                {CHART_STYLE_SECTIONS.map((sec, sIdx) => (
                  <div className="tv-kind-section" key={sec.id}>
                    {sIdx > 0 && <div className="tv-kind-sep" />}
                    {sec.items.map((item) => {
                      const starred = favKinds.includes(item.id);
                      const isActive = kind === item.id;
                      return (
                        <div key={item.id} className={'tv-kind-row' + (isActive ? ' active' : '')}>
                          <button
                            type="button"
                            role="menuitem"
                            className="tv-kind-item"
                            onClick={() => {
                              setKind(item.id);
                              setTopMenu('');
                            }}
                          >
                            <ChartKindIcon kind={item.id} size={18} />
                            <span>{item.id}</span>
                          </button>
                          <button
                            type="button"
                            className={'tv-kind-star' + (starred ? ' starred' : '')}
                            title={starred ? 'Remove from top bar favorites' : 'Add to top bar favorites'}
                            aria-label={starred ? `Unstar ${item.id}` : `Star ${item.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFavKinds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((x) => x !== item.id)
                                  : [...prev, item.id].slice(0, 8)
                              );
                            }}
                          >
                            <TvIcon name={starred ? 'star-filled' : 'star'} size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <span className="tv-sep" />

        {/* Indicators */}
        <button
          type="button"
          className="tv-tool-btn"
          title="Indicators, metrics, and strategies (/)"
          onClick={() => setModal('indicators')}
        >
          <TvIcon name="indicators" size={18} />
          <span className="tv-btn-label">Indicators</span>
          {indicators.length + enabledPineScripts.length > 0 && (
            <span className="tv-inline-count">{indicators.length + enabledPineScripts.length}</span>
          )}
        </button>

        <span className="tv-sep" />

        {/* Alert */}
        <button
          type="button"
          className="tv-tool-btn"
          title="Create price alert (Alt+A)"
          onClick={() => openQuickAlert()}
        >
          <TvIcon name="alert-add" size={18} />
          <span className="tv-btn-label">Alert</span>
        </button>

        {/* Replay */}
        <button
          type="button"
          className={'tv-tool-btn' + (replay ? ' active' : '')}
          disabled={bars.length < 2}
          title="Bar Replay"
          onClick={() => (replay ? stopReplay() : startReplay())}
        >
          <TvIcon name="replay" size={17} />
          <span className="tv-btn-label">Replay</span>
        </button>

        <span className="tv-sep desktop-only" />

        {/* Undo / Redo */}
        <button
          type="button"
          className="tv-icon-btn desktop-only"
          title="Undo drawing (Ctrl+Z)"
          aria-label="Undo drawing"
          disabled={!drawingState.past.length || !!replay}
          onClick={() => dispatchDraw({ type: 'undo' })}
        >
          <TvIcon name="undo" size={17} />
        </button>
        <button
          type="button"
          className="tv-icon-btn desktop-only"
          title="Redo drawing (Ctrl+Shift+Z)"
          aria-label="Redo drawing"
          disabled={!drawingState.future.length || !!replay}
          onClick={() => dispatchDraw({ type: 'redo' })}
        >
          <TvIcon name="redo" size={17} />
        </button>

        <div className="topspacer" />

        {/* Right utility controls */}
        {detached && (
          <button
            type="button"
            className="tv-tool-btn active"
            title="Jump back to latest live candle (G)"
            onClick={jumpToLatest}
          >
            <TvIcon name="latest" size={16} />
            <span>Live</span>
          </button>
        )}

        <button
          type="button"
          className="tv-icon-btn"
          title="Go to latest candle (G / Alt+G)"
          aria-label="Go to latest candle"
          onClick={jumpToLatest}
        >
          <TvIcon name="latest" size={17} />
        </button>

        <button
          type="button"
          className="tv-icon-btn"
          title={theme === 'light' ? 'Switch to Dark theme' : 'Switch to Light theme'}
          aria-label={theme === 'light' ? 'Switch to Dark theme' : 'Switch to Light theme'}
          onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        >
          <TvIcon name={theme === 'light' ? 'moon' : 'sun'} size={17} />
        </button>

        <button
          type="button"
          className="tv-icon-btn"
          title="Chart settings"
          aria-label="Chart settings"
          onClick={() => setModal('settings')}
        >
          <TvIcon name="settings" size={17} />
        </button>

        <button
          type="button"
          className="tv-icon-btn"
          title="Fit chart (F / Alt+R)"
          aria-label="Fit chart"
          onClick={() => setResetKey((x) => x + 1)}
        >
          <TvIcon name="fullscreen" size={17} />
        </button>

        <div className="tv-menu-anchor">
          <button
            type="button"
            className={'tv-icon-btn' + (topMenu === 'camera' ? ' active' : '')}
            title="Take snapshot / Export data"
            aria-label="Export snapshot or CSV"
            aria-expanded={topMenu === 'camera'}
            onClick={() => setTopMenu((m) => (m === 'camera' ? '' : 'camera'))}
          >
            <TvIcon name="camera" size={17} />
          </button>
          {topMenu === 'camera' && (
            <div className="tv-popover tv-camera-popover" role="menu" aria-label="Snapshot and export">
              <button
                type="button"
                role="menuitem"
                className="tv-menu-item"
                onClick={() => {
                  exportPng();
                  setTopMenu('');
                }}
              >
                <span>Download PNG image</span>
                <kbd>Alt+S</kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                className="tv-menu-item"
                onClick={() => {
                  exportCsv();
                  setTopMenu('');
                }}
              >
                <span>Export candles CSV</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="workspace">
        <DrawingToolbar
          tool={tool}
          onSelectTool={(id) => {
            setTool(id);
            setSelectedIds([]);
          }}
          onSelectGlyph={(glyph) => {
            setActiveGlyph(glyph);
            setTool('font-icon');
            setSelectedIds([]);
          }}
          onAddImageFile={handleAddImageFile}
          replay={replay}
          magnet={magnet}
          onCycleMagnet={cycleMagnet}
          onSetMagnet={setMagnet}
          stayInDrawingMode={stayInDrawingMode}
          onToggleStayInDrawingMode={() => setStayInDrawingMode((v) => !v)}
          lockAllDrawings={lockAllDrawings}
          onToggleLockAll={() => setLockAllDrawings((v) => !v)}
          showDrawings={showDrawings}
          onToggleShowDrawings={() => setShowDrawings((v) => !v)}
          showIndicators={showIndicators}
          onToggleShowIndicators={() => setShowIndicators((v) => !v)}
          onToggleHideAll={() => {
            const hide = showDrawings || showIndicators;
            setShowDrawings(!hide);
            setShowIndicators(!hide);
          }}
          showFavBar={showFavBar}
          onToggleFavBar={() => setShowFavBar((v) => !v)}
          favTools={favTools}
          onToggleFavTool={toggleFavTool}
          onFitChart={() => {
            setIsZoomed(false);
            setResetKey((x) => x + 1);
          }}
          isZoomed={isZoomed}
          onZoomOut={() => chartApi.current?.zoomOut?.()}
          hasSelection={selectedIds.length > 0}
          onDeleteSelected={() => chartApi.current?.removeSelected?.()}
          onClearDrawings={() => {
            if (!drawings.length) return;
            setConfirmModal({
              title: 'Remove All Drawings',
              message: `Delete all ${drawings.length} drawing(s) on this chart?`,
              confirmLabel: 'Remove Drawings',
              onConfirm: () => {
                setDrawings([]);
                setSelectedIds([]);
                setConfirmModal(null);
              }
            });
          }}
          onClearIndicators={() => {
            setIndicators([]);
            setPineScripts((old) => old.map((s) => ({ ...s, enabled: false })));
          }}
          onClearAll={() => {
            setConfirmModal({
              title: 'Remove Drawings & Indicators',
              message: 'Clear all drawings, built-in indicators, and active Pine scripts from the chart?',
              confirmLabel: 'Remove All',
              onConfirm: () => {
                setDrawings([]);
                setSelectedIds([]);
                setIndicators([]);
                setPineScripts((old) => old.map((s) => ({ ...s, enabled: false })));
                setConfirmModal(null);
              }
            });
          }}
        />

        <section className="chart-area">
          <div className="chartwrap">
            {/* Floating TradingView-style top-left chart legend & optimistic live feed status */}
            <div className="tv-chart-legend" ref={feedPopoverRef}>
              <div className="tv-legend-row">
                <GoldCoinMark size={18} />
                <span className="tv-legend-title">
                  <b>{isMT5 ? 'Gold Spot / U.S. Dollar' : 'Gold Spot / U.S. Dollar'}</b>
                  <span className="tv-legend-meta">
                    · {frame} · {replay ? 'Replay' : sourceLabel}
                  </span>
                </span>

                {/* Optimistic Feed Status indicator (replaces wasted bottom status bars) */}
                <button
                  type="button"
                  className={'tv-feed-status ' + feedStatusTone}
                  aria-expanded={topMenu === 'feed'}
                  aria-label={`Feed status: ${feedStatusText}`}
                  title="Click to inspect feed health and candle sync"
                  onClick={() => setTopMenu((m) => (m === 'feed' ? '' : 'feed'))}
                >
                  <span className="tv-status-dot" />
                  <span>{feedStatusText}</span>
                </button>

                {/* Inline OHLC readout */}
                {bar && (
                  <div className="tv-ohlc">
                    {['open', 'high', 'low', 'close'].map((k) => (
                      <span key={k}>
                        <em>{k[0].toUpperCase()}</em>
                        <b className={bar.close >= bar.open ? 'up' : 'down'}>{moneyComma(bar[k], digits)}</b>
                      </span>
                    ))}
                    {barChange !== null && (
                      <b className={barChange >= 0 ? 'up' : 'down'}>
                        {barChange >= 0 ? '+' : ''}
                        {money(barChange, digits)} ({barChange >= 0 ? '+' : ''}
                        {barChangePct?.toFixed(2)}%)
                      </b>
                    )}
                  </div>
                )}
              </div>

              {/* Feed health popover anchored directly under optimistic status chip */}
              {topMenu === 'feed' && (
                <div className="tv-popover tv-feed-popover" role="dialog" aria-label="Feed health">
                  <div className="tv-pop-head">
                    Feed & History Status
                    <button type="button" className="tv-pop-close" aria-label="Close feed status" onClick={() => setTopMenu('')}>
                      <TvIcon name="close" size={14} />
                    </button>
                  </div>
                  <div className="data-row">
                    <span>Stream</span>
                    <b className={connected ? 'up' : 'down'}>{connected ? 'Connected' : 'Reconnecting'}</b>
                  </div>
                  <div className="data-row">
                    <span>Source</span>
                    <b>{isMT5 ? (status.broker && status.broker !== 'MT5' ? `MT5 (${status.broker})` : 'MT5 Broker') : 'Gold API'}</b>
                  </div>
                  <div className="data-row">
                    <span>Loaded candles</span>
                    <b>
                      {displayBars.length}
                      {detached ? ' (history)' : ''}
                    </b>
                  </div>
                  <div className="data-row">
                    <span>Candle close</span>
                    <b>
                      {replay
                        ? 'Replay mode'
                        : remaining
                          ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
                          : 'Awaiting next tick'}
                    </b>
                  </div>
                  <div className="data-row">
                    <span>Quote age</span>
                    <b>{age === null ? '—' : age < -5 ? 'Clock offset' : `${Math.max(0, age)}s`}</b>
                  </div>
                  {isMT5 && (
                    <div className="data-row">
                      <span>History worker</span>
                      <b>{status.historyConnected ? (status.loading ? 'Importing' : 'Ready') : 'Connecting'}</b>
                    </div>
                  )}
                  <button
                    type="button"
                    className="tv-pop-link"
                    onClick={() => {
                      setTopMenu('');
                      setTab('Data');
                      setPanel(true);
                    }}
                  >
                    Open full Data & Storage panel
                  </button>
                </div>
              )}

              {/* TradingView-style compact Bid/Ask quote boxes */}
              {legendExpanded && !replay && Number.isFinite(sellPrice) && (
                <div className="tv-trade-strip">
                  <button
                    type="button"
                    className="tv-quote-box sell"
                    title="Open Position Planner (Short)"
                    onClick={() => {
                      setTab('Market');
                      setPanel(true);
                    }}
                  >
                    <strong>{moneyComma(sellPrice, digits)}</strong>
                    <span>SELL</span>
                  </button>
                  <span className="tv-spread-val" title="Current spread">
                    {spreadText}
                  </span>
                  <button
                    type="button"
                    className="tv-quote-box buy"
                    title="Open Position Planner (Long)"
                    onClick={() => {
                      setTab('Market');
                      setPanel(true);
                    }}
                  >
                    <strong>{moneyComma(buyPrice, digits)}</strong>
                    <span>BUY</span>
                  </button>
                </div>
              )}

              {/* Active indicator & Pine script legend chips */}
              {legendExpanded && showIndicators && (indicators.length > 0 || enabledPineScripts.length > 0) && (
                <div className="tv-indicator-list">
                  {indicators.map((i) => (
                    <span key={i.id} className="tv-ind-row">
                      <span>
                        {i.id} {i.period || ''}
                      </span>
                      <button
                        type="button"
                        title={`Remove ${i.id}`}
                        aria-label={`Remove ${i.id}`}
                        onClick={() => setIndicators((old) => old.filter((x) => x.id !== i.id))}
                      >
                        <TvIcon name="close" size={12} />
                      </button>
                    </span>
                  ))}
                  {enabledPineScripts.map((s) => {
                    const res = pineEvalMap.get(s.id);
                    return (
                      <span key={s.id} className={'tv-ind-row pine' + (res?.error ? ' err' : '')}>
                        <span>{s.name}</span>
                        {res?.error && <em className="down">Err</em>}
                        <button
                          type="button"
                          title={`Edit ${s.name} in Pine Editor`}
                          aria-label={`Edit ${s.name}`}
                          onClick={() => {
                            setActiveScriptId(s.id);
                            setDockTab('pine');
                            setDockOpen(true);
                          }}
                        >
                          <TvIcon name="pine-code" size={12} />
                        </button>
                        <button
                          type="button"
                          title={`Hide ${s.name} from chart`}
                          aria-label={`Remove ${s.name}`}
                          onClick={() => togglePineScript(s.id)}
                        >
                          <TvIcon name="close" size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {(Number.isFinite(sellPrice) || indicators.length > 0 || enabledPineScripts.length > 0) && (
                <button
                  type="button"
                  className="tv-legend-toggle"
                  title={legendExpanded ? 'Collapse legend details' : 'Expand legend details'}
                  aria-label={legendExpanded ? 'Collapse legend details' : 'Expand legend details'}
                  onClick={() => setLegendExpanded((v) => !v)}
                >
                  <TvIcon name={legendExpanded ? 'chevron-up' : 'chevron-down'} size={12} />
                </button>
              )}
            </div>

            <span className="tv-axis-unit" aria-hidden="true">
              USD
            </span>

            {/* Favorite drawings bar anchored cleanly at bottom-left above time axis */}
            {showFavBar && !replay && favTools.length > 0 && (
              <div className="favbar" role="toolbar" aria-label="Favorite drawing tools">
                {favTools.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={tool === id ? 'chosen' : ''}
                    title={toolLabel(id)}
                    aria-label={toolLabel(id)}
                    onClick={() => {
                      setTool((cur) => (cur === id ? 'cursor' : id));
                      setSelectedIds([]);
                    }}
                  >
                    <ToolIcon id={id} size={15} />
                  </button>
                ))}
                <span className="favbar-sep" />
                <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!drawingState.past.length} onClick={() => dispatchDraw({ type: 'undo' })}>
                  <TvIcon name="undo" size={15} />
                </button>
                <button type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!drawingState.future.length} onClick={() => dispatchDraw({ type: 'redo' })}>
                  <TvIcon name="redo" size={15} />
                </button>
              </div>
            )}

            <MarketChart
              bars={displayBars}
              frame={frame}
              kind={kind}
              indicators={indicators}
              showIndicators={showIndicators}
              pineOutputs={pineOutputs}
              drawings={drawings}
              onCommitDrawings={setDrawings}
              tool={tool}
              onToolChange={setTool}
              activeGlyph={activeGlyph}
              selectedIds={selectedIds}
              onSelectionChange={setSelectedIds}
              magnet={magnet}
              stayInDrawingMode={stayInDrawingMode}
              lockAllDrawings={lockAllDrawings}
              grid={grid}
              theme={theme}
              zone={zone}
              invertScale={invertScale}
              logScale={logScale}
              onHover={setHover}
              onReady={onReady}
              resetKey={resetKey}
              showDrawings={showDrawings}
              onShowDrawingsChange={setShowDrawings}
              liveKey={liveKey}
              replayMode={!!replay}
              replayCutoff={replayCutoff}
              livePrice={!replay && fresh ? quote?.price : null}
              countdown={!replay && fresh ? candleCountdown(displayBars.at(-1), frame, now) : null}
              riskBudget={(account * riskPct) / 100}
              account={account}
              onOpenDrawing={() => {
                setTab('Draw');
                setPanel(true);
              }}
              onCreateAlert={openQuickAlert}
              onReachLeftEdge={handleReachLeftEdge}
              onZoomChange={setIsZoomed}
              onOpenTester={() => {
                setDockTab('tester');
                setDockOpen(true);
              }}
              priceDigits={digits}
              stale={!replay && !fresh}
            />

            {!displayBars.length && (
              <div className="empty">
                <div className="empty-icon">
                  <TvIcon name="candles" size={26} />
                </div>
                <b>{status.loading || !loaded ? `Loading ${frame} candles…` : 'Awaiting MT5 market candles'}</b>
                <p>
                  {err ||
                    status.historyBridgeError ||
                    status.error ||
                    (isMT5
                      ? status.importingFrame
                        ? `Importing ${status.importingFrame} · ${status.importingCount} bars from broker…`
                        : 'Keep MetaTrader 5 open to stream XAUUSD history and live quotes.'
                      : 'Live samples will appear as quotes arrive.')}
                </p>
                <button type="button" onClick={() => load(frame, 'initial')}>
                  Retry feed
                </button>
              </div>
            )}

            {tool !== 'cursor' && hintText && <div className="toolhint">{hintText}</div>}
          </div>

          {replay && (
            <Replay bars={replay.bars} index={replay.index} {...{ playing, setPlaying, speed, setSpeed }} setIndex={setReplayIndex} onClose={stopReplay} />
          )}

          {/* Resizable TradingView Bottom Dock: Pine Editor & Strategy Tester */}
          <BottomDock
            open={dockOpen}
            tab={dockTab}
            onTabChange={setDockTab}
            onClose={() => {
              setDockOpen(false);
              setDockMaximized(false);
            }}
            height={dockHeight}
            onResizeHeight={setDockHeight}
            maximized={dockMaximized}
            onToggleMaximize={() => setDockMaximized((v) => !v)}
            pineScripts={pineScripts}
            activeScriptId={activeScriptId}
            onSelectScript={(id) => {
              setActiveScriptId(id);
              setBacktestState((prev) => ({ ...prev, result: null }));
            }}
            onSaveScript={savePineScript}
            onCreateScript={createPineScript}
            onApplyTemplate={(tpl) => usePineTemplate(tpl, { addToChart: true, openEditor: true })}
            onToggleScriptEnabled={togglePineScript}
            onUpdateScriptInputs={(id, inputs) => savePineScript(id, { inputs })}
            activeResult={activePineResult}
            backtestState={backtestState}
            chartFirstTime={displayBars[0]?.time ?? null}
            chartLastTime={displayBars.at(-1)?.time ?? null}
            chartBarsCount={displayBars.length}
            onUpdateBacktestConfig={(patch) => setBacktestState((prev) => ({ ...prev, ...patch }))}
            onRunBacktestAll={runBacktestAll}
            onJumpToTime={(sec) => chartApi.current?.scrollToTime?.(sec)}
            frame={frame}
            zone={zone}
          />

          {/* Single slim TradingView-style bottom bar (range presets + Pine/Tester + clock + scale toggles) */}
          <div className="tv-bottombar">
            <div className="tv-ranges" role="group" aria-label="Date range presets">
              {BOTTOM_RANGES.map(([label, targetFrame]) => (
                <button
                  key={label}
                  type="button"
                  className={activeRange === label ? 'active' : ''}
                  onClick={() => {
                    setActiveRange(label);
                    setFrame(targetFrame);
                    setResetKey((x) => x + 1);
                  }}
                >
                  {label}
                </button>
              ))}
              <span className="tv-sep-sm" />
              <button
                type="button"
                className="tv-older-btn"
                disabled={!bars.length || olderLoading || !!replay || hasMore[frame] === false}
                title={hasMore[frame] === false ? 'Earliest stored candle reached' : 'Load older stored candles'}
                aria-label="Load older stored candles"
                onClick={() => load(frame, 'older', lastBars.current[0]?.time, { force: true })}
              >
                <TvIcon name="older" size={14} />
                <span>{olderLoading ? 'Loading…' : 'Older'}</span>
              </button>
              <span className="tv-sep-sm" />
              <button
                type="button"
                className={'tv-dock-trigger' + (dockOpen && dockTab === 'pine' ? ' active' : '')}
                title="Open Pine Editor"
                onClick={() => {
                  if (dockOpen && dockTab === 'pine') setDockOpen(false);
                  else {
                    setDockTab('pine');
                    setDockOpen(true);
                  }
                }}
              >
                <TvIcon name="pine-code" size={13} />
                <span>Pine Editor</span>
              </button>
              <button
                type="button"
                className={'tv-dock-trigger' + (dockOpen && dockTab === 'tester' ? ' active' : '')}
                title="Open Strategy Tester"
                onClick={() => {
                  if (dockOpen && dockTab === 'tester') setDockOpen(false);
                  else {
                    setDockTab('tester');
                    setDockOpen(true);
                  }
                }}
              >
                <TvIcon name="strategy-tester" size={13} />
                <span>Strategy Tester</span>
              </button>
            </div>

            <div className="tv-bottom-right">
              <span className="tv-clock" title={`Clock timezone: ${zone}`}>
                {clockFmt(now, zone)} {zoneShort(zone)}
              </span>
              <span className="tv-sep-sm" />
              <div className="scale-toggles">
                <button type="button" className={logScale ? 'active' : ''} title="Logarithmic scale (Alt+L)" onClick={() => setLogScale((v) => !v)}>
                  log
                </button>
                <button type="button" className={invertScale ? 'active' : ''} title="Invert scale (Alt+I)" onClick={() => setInvertScale((v) => !v)}>
                  inv
                </button>
                <button type="button" title="Auto fit chart (F / Alt+R)" onClick={() => setResetKey((x) => x + 1)}>
                  auto
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Collapsible Right Inspector Drawer (only opens on explicit user request) */}
        {panel && (
          <aside className="side" style={{ '--side-width': sideWidth + 'px' }} aria-label={`${tab} panel`}>
            <div
              className="resize-handle"
              role="separator"
              aria-label="Resize sidebar"
              aria-orientation="vertical"
              onPointerDown={(e) => {
                resize.current = { x: e.clientX, w: sideWidth };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (resize.current) setSideWidth(Math.max(255, Math.min(430, resize.current.w + resize.current.x - e.clientX)));
              }}
              onPointerUp={() => {
                resize.current = null;
              }}
              onPointerCancel={() => {
                resize.current = null;
              }}
            />
            <div className="sidehead">
              <strong>
                {({ Market: 'Market & Planner', Draw: 'Object Tree', Alerts: 'Price Alerts', Data: 'Feed & Storage' })[tab] || tab}
              </strong>
              <button type="button" className="tv-icon-btn" title="Close panel" aria-label="Close panel" onClick={() => setPanel(false)}>
                <TvIcon name="close" size={16} />
              </button>
            </div>
            <div className="sidebody">
              {tab === 'Market' && (
                <>
                  <div className="sectionlabel">
                    {isMT5 ? 'BROKER GOLD' : 'SPOT GOLD'} <span>{status.symbol || 'XAUUSD'}</span>
                  </div>
                  <div className="bigprice">
                    {moneyComma(chartPrice, digits)} <small>USD</small>
                  </div>
                  <p className="sub">Per troy ounce · {replay ? 'Historical replay' : fresh ? 'Connected' : 'Waiting for tick'}</p>
                  {isMT5 && !replay && (
                    <div className="quote-strip">
                      <div>
                        <span>BID</span>
                        <b>{moneyComma(quote?.bid, digits)}</b>
                      </div>
                      <div>
                        <span>ASK</span>
                        <b>{moneyComma(quote?.ask, digits)}</b>
                      </div>
                      <div>
                        <span>SPREAD</span>
                        <b>{spreadText}</b>
                      </div>
                    </div>
                  )}
                  <div className="stats">
                    {[
                      ['Open', bar?.open],
                      ['High', bar?.high],
                      ['Low', bar?.low],
                      ['Close', bar?.close]
                    ].map(([k, v]) => (
                      <div key={k}>
                        <span>{k}</span>
                        <b>{moneyComma(v, digits)}</b>
                      </div>
                    ))}
                  </div>
                  <div className="sectionlabel">POSITION PLANNER</div>
                  <label>
                    Account size (USD)
                    <input type="number" min="1" value={account} onChange={(e) => setAccount(Number(e.target.value))} />
                  </label>
                  <label>
                    Risk per position (%)
                    <input type="number" min="0" max="100" step=".1" value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} />
                  </label>
                  <div className="data-row">
                    <span>Risk budget</span>
                    <b>${money((account * riskPct) / 100)}</b>
                  </div>
                  <Planner contractSize={isMT5 ? status.contractSize : undefined} price={chartPrice} {...{ account, riskPct }} onCreate={createPosition} disabled={!!replay || !displayBars.length} />
                </>
              )}

              {tab === 'Draw' && (
                <>
                  <div className="sectionlabel">
                    OBJECTS <span>{visibleDrawings.length}</span>
                  </div>
                  {visibleDrawings.length === 0 && <p className="sub">Choose a tool from the left toolbar or press Alt+T / Alt+H / L / S to draw on the chart.</p>}
                  {visibleDrawings.map((d) => (
                    <div className={'object-row ' + (selectedIds.includes(d.id) ? 'on' : '')} key={d.id}>
                      <button
                        type="button"
                        className="object-name"
                        onClick={(e) =>
                          setSelectedIds((prev) => (e.ctrlKey || e.metaKey ? (prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]) : [d.id]))
                        }
                      >
                        <i style={{ background: d.style?.color || '#2962ff' }} />
                        <span>{toolLabel(d.kind)}</span>
                        <small>{money(d.points?.[0]?.price, digits)}</small>
                      </button>
                      <button type="button" title={d.hidden ? 'Show' : 'Hide'} aria-label={d.hidden ? 'Show drawing' : 'Hide drawing'} onClick={() => patchDrawing(d.id, { hidden: !d.hidden })}>
                        <TvIcon name={d.hidden ? 'eye-off' : 'eye'} size={14} />
                      </button>
                      <button type="button" title={d.locked ? 'Unlock' : 'Lock'} aria-label={d.locked ? 'Unlock drawing' : 'Lock drawing'} onClick={() => patchDrawing(d.id, { locked: !d.locked })}>
                        <TvIcon name={d.locked ? 'lock' : 'unlock'} size={14} />
                      </button>
                    </div>
                  ))}

                  {selectedIds.length > 1 && (
                    <>
                      <div className="sectionlabel">MULTI-SELECTED ({selectedIds.length})</div>
                      <div className="twobuttons">
                        <button
                          type="button"
                          onClick={() => {
                            const s = new Set(selectedIds);
                            setDrawings((old) => old.map((d) => (s.has(d.id) ? { ...d, locked: true } : d)));
                          }}
                        >
                          <TvIcon name="lock" size={14} /> Lock all
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const s = new Set(selectedIds);
                            setDrawings((old) => old.filter((d) => !s.has(d.id) || d.locked));
                            setSelectedIds([]);
                          }}
                        >
                          <TvIcon name="trash" size={14} /> Delete
                        </button>
                      </div>
                    </>
                  )}

                  {selectedDrawing && (
                    <>
                      <div className="sectionlabel">
                        EDIT {toolLabel(selectedDrawing.kind).toUpperCase()}
                        <span>
                          <button type="button" title="Bring to front" aria-label="Bring to front" onClick={() => chartApi.current?.bringToFront?.(selectedDrawing.id)}>
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" title="Send to back" aria-label="Send to back" onClick={() => chartApi.current?.sendToBack?.(selectedDrawing.id)}>
                            <ArrowDown size={13} />
                          </button>
                        </span>
                      </div>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={selectedFrameOnly === frame}
                          onChange={(e) => patchDrawing(selectedDrawing.id, { visibility: e.target.checked ? frameOnlyToVisibility(frame) : undefined })}
                        />{' '}
                        Only show on {frame}
                      </label>

                      {selectedDrawing.points.slice(0, 4).map((p, i) => (
                        <label key={i}>
                          {['long-position', 'short-position'].includes(selectedDrawing.kind) ? (i === 0 ? 'Entry' : 'End time') : `Point ${i + 1}`}
                          {!(i === 1 && ['long-position', 'short-position'].includes(selectedDrawing.kind)) && (
                            <input
                              type="number"
                              step=".01"
                              disabled={selectedDrawing.locked}
                              value={Number.isFinite(p.price) ? Number(p.price.toFixed(Math.max(2, digits))) : p.price}
                              onChange={(e) => updatePoint(i, 'price', e.target.value)}
                            />
                          )}
                          <input
                            aria-label={`Point ${i + 1} UTC time`}
                            type="datetime-local"
                            disabled={selectedDrawing.locked}
                            value={new Date(Number(p.time) * 1000).toISOString().slice(0, 16)}
                            onChange={(e) => updatePoint(i, 'time', Date.parse(e.target.value + 'Z') / 1000)}
                          />
                        </label>
                      ))}

                      <DrawingStyle drawing={selectedDrawing} onChange={(stylePatch) => patchDrawing(selectedDrawing.id, { stylePatch })} />

                      {typeof selectedDrawing.text === 'string' || ['text', 'note', 'callout', 'comment', 'price-note', 'pin', 'signpost'].includes(selectedDrawing.kind) ? (
                        <label>
                          Note / Text
                          <input
                            disabled={selectedDrawing.locked}
                            value={selectedDrawing.text || ''}
                            onChange={(e) => patchDrawing(selectedDrawing.id, { text: e.target.value.slice(0, 200) })}
                          />
                        </label>
                      ) : null}

                      {['long-position', 'short-position'].includes(selectedDrawing.kind) && (
                        <>
                          <label>
                            Stop distance (USD/oz)
                            <input
                              type="number"
                              min=".01"
                              step=".01"
                              disabled={selectedDrawing.locked}
                              value={selectedDrawing.style?.stopLevel ?? ''}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (n > 0) patchDrawing(selectedDrawing.id, { stylePatch: { stopLevel: n } });
                              }}
                            />
                          </label>
                          <label>
                            Target distance (USD/oz)
                            <input
                              type="number"
                              min=".01"
                              step=".01"
                              disabled={selectedDrawing.locked}
                              value={selectedDrawing.style?.profitLevel ?? ''}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (n > 0) patchDrawing(selectedDrawing.id, { stylePatch: { profitLevel: n } });
                              }}
                            />
                          </label>
                          <label>
                            Risk budget (USD)
                            <input
                              type="number"
                              min=".01"
                              step=".01"
                              disabled={selectedDrawing.locked}
                              value={selectedDrawing.style?.riskAmount ?? (account * riskPct) / 100}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (n > 0) {
                                  patchDrawing(selectedDrawing.id, {
                                    stylePatch: { riskDisplayMode: 'money', riskAmount: n, accountSize: account, lotSize: 1, qtyPrecision: '2' }
                                  });
                                }
                              }}
                            />
                          </label>
                          {pos ? (
                            <div className="stats">
                              <div>
                                <span>Risk / reward</span>
                                <b>1 : {money(pos.rr)}</b>
                              </div>
                              <div>
                                <span>Loss</span>
                                <b className="down">${money(pos.loss)}</b>
                              </div>
                              <div>
                                <span>Potential gain</span>
                                <b className="up">${money(pos.profit)}</b>
                              </div>
                              <div>
                                <span>Risk-sized oz</span>
                                <b>{money(pos.qty)}</b>
                              </div>
                            </div>
                          ) : (
                            <p className="down">Invalid entry / stop / target geometry.</p>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        className="wide"
                        disabled={selectedDrawing.locked}
                        onClick={() => {
                          setDrawings((old) => old.filter((d) => d.id !== selectedDrawing.id));
                          setSelectedIds([]);
                        }}
                      >
                        <TvIcon name="trash" size={15} /> Delete object
                      </button>
                    </>
                  )}
                </>
              )}

              {tab === 'Alerts' && (
                <>
                  <div className="sectionlabel">PRICE ALERTS</div>
                  <p className="sub">One-shot alerts fire while this tab is open with live quotes.</p>
                  <label>
                    Trigger
                    <select value={direction} onChange={(e) => setDirection(e.target.value)}>
                      <option value="above">At or above</option>
                      <option value="below">At or below</option>
                    </select>
                  </label>
                  <label>
                    Price (USD)
                    <input ref={alertInputRef} type="number" step=".01" value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} />
                  </label>
                  <button
                    type="button"
                    className="primary-action"
                    disabled={!(Number(alertPrice) > 0)}
                    onClick={() => {
                      setAlerts((a) => [...a, { id: crypto.randomUUID(), direction, price: Number(alertPrice) }]);
                      setAlertPrice('');
                    }}
                  >
                    <TvIcon name="alert-add" size={16} /> Add alert
                  </button>
                  {alerts.map((a) => (
                    <div className="alertitem" key={a.id}>
                      <span>
                        {a.direction} ${money(a.price, digits)}
                        <small>{a.fired ? 'Triggered' : 'Armed'}</small>
                      </span>
                      <button type="button" aria-label="Delete alert" onClick={() => setAlerts((old) => old.filter((x) => x.id !== a.id))}>
                        <TvIcon name="close" size={15} />
                      </button>
                    </div>
                  ))}
                </>
              )}

              {tab === 'Data' && (
                <>
                  <div className="sectionlabel">{replay ? 'BACKGROUND LIVE FEED' : 'FEED HEALTH'}</div>
                  <div className="data-row">
                    <span>Transport</span>
                    <b className={connected ? 'up' : 'down'}>{connected ? 'Connected' : 'Reconnecting'}</b>
                  </div>
                  <div className="data-row">
                    <span>Quote age</span>
                    <b>{age ?? '—'}s</b>
                  </div>
                  <div className="data-row">
                    <span>Loaded bars</span>
                    <b>{displayBars.length}</b>
                  </div>
                  {isMT5 && (
                    <>
                      <div className="data-row">
                        <span>History worker</span>
                        <b>{status.historyConnected ? (status.loading ? 'Importing' : 'Connected') : 'Connecting'}</b>
                      </div>
                      <div className="data-row">
                        <span>Broker clock delta</span>
                        <b>{Number.isFinite(status.clockDeltaMs) ? Math.round(status.clockDeltaMs / 1000) + 's' : '—'}</b>
                      </div>
                      {status.historyBridgeError && <p className="sub">{status.historyBridgeError}</p>}
                      {age < -5 && <p className="sub">Broker timestamp is ahead of UTC. Verify MT5_TIME_OFFSET_MINUTES or MT5_BROKER_TZ.</p>}
                    </>
                  )}
                  <div className="data-row">
                    <span>Gold API reference</span>
                    <b>{money(status.goldReference?.price)}</b>
                  </div>
                  <div className="data-row">
                    <span>History key</span>
                    <b>{status.keyConfigured ? 'Configured' : 'Missing'}</b>
                  </div>

                  <div className="sectionlabel">LOCAL STORAGE (SQLITE / WAL)</div>
                  <div className="data-row">
                    <span>Database size</span>
                    <b>
                      {bytesFmt(status.storage?.dbBytes)} (+{bytesFmt(status.storage?.walBytes)} WAL)
                    </b>
                  </div>
                  <div className="data-row">
                    <span>Stored quotes</span>
                    <b>{status.quotes ?? '—'}</b>
                  </div>
                  {(status.official || []).map((x) => (
                    <div className="data-row" key={x.frame} title={`${dt(x.first, zone)} → ${dt(x.last, zone)}`}>
                      <span>
                        {x.frame} OHLC <small>({x.first ? new Date(x.first * 1000).toISOString().slice(0, 10) : '—'})</small>
                      </span>
                      <b>{x.n}</b>
                    </div>
                  ))}
                  <div className="sectionlabel">BROWSER BAR CACHE (INDEXEDDB)</div>
                  {cacheStats.length === 0 && <p className="sub">Bars automatically cache locally as you browse timeframes.</p>}
                  {cacheStats.map((row) => (
                    <div className="data-row" key={row.key}>
                      <span>
                        {row.source} · {row.frame}
                      </span>
                      <b>{row.count.toLocaleString()} bars</b>
                    </div>
                  ))}
                  <div className="twobuttons">
                    <button
                      type="button"
                      disabled={allHistoryLoading}
                      onClick={async () => {
                        const all = await loadAllHistory(frame, { updateChart: true });
                        setNotice(`Loaded ${all.length.toLocaleString()} ${frame} bars from storage & local cache.`);
                      }}
                    >
                      {allHistoryLoading ? 'Loading…' : `Load All ${frame}`}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await clearBarCache();
                        setCacheStats([]);
                        setNotice('Cleared browser bar cache.');
                      }}
                    >
                      Clear Cache
                    </button>
                  </div>
                  {Object.keys(quote?.raw || {}).length > 0 && (
                    <>
                      <div className="sectionlabel">RAW QUOTE METADATA</div>
                      {Object.entries(quote.raw).map(([k, v]) => (
                        <div className="data-row" key={k}>
                          <span>{k}</span>
                          <b>{String(v)}</b>
                        </div>
                      ))}
                    </>
                  )}
                  <div className="sectionlabel">GOLD API HISTORY AGGREGATES</div>
                  <label>
                    Grouping
                    <select value={histGroup} onChange={(e) => setHistGroup(e.target.value)}>
                      {['day', 'week', 'month', 'year'].map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Aggregation
                    <select value={histAgg} onChange={(e) => setHistAgg(e.target.value)}>
                      {['avg', 'min', 'max'].map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  {!historyRows.length && <p className="sub">Not collected yet.</p>}
                  {historyRows.map((x, i) => (
                    <div className="data-row" key={i}>
                      <span>
                        {x.period} {x.aggregation}
                      </span>
                      <b>{money(x.value)}</b>
                    </div>
                  ))}
                </>
              )}
            </div>
          </aside>
        )}

        {/* TradingView-style Slim Right Icon Rail */}
        <aside className="tv-right-rail" aria-label="Workspace panels">
          <button
            type="button"
            className={panel && tab === 'Market' ? 'active' : ''}
            title="Market & Position Planner"
            aria-label="Market and Position Planner"
            aria-pressed={panel && tab === 'Market'}
            onClick={() => toggleRailTab('Market')}
          >
            <TvIcon name="watchlist" size={20} />
          </button>
          <button
            type="button"
            className={panel && tab === 'Alerts' ? 'active' : ''}
            disabled={!!replay}
            title="Price Alerts"
            aria-label="Price Alerts"
            aria-pressed={panel && tab === 'Alerts'}
            onClick={() => toggleRailTab('Alerts')}
          >
            <TvIcon name="alert" size={20} />
            {armedAlertsCount > 0 && <span className="rail-badge">{armedAlertsCount}</span>}
          </button>
          <button
            type="button"
            className={panel && tab === 'Draw' ? 'active' : ''}
            disabled={!!replay}
            title="Object Tree & Drawing Properties"
            aria-label="Object Tree"
            aria-pressed={panel && tab === 'Draw'}
            onClick={() => toggleRailTab('Draw')}
          >
            <TvIcon name="object-tree" size={20} />
            {visibleDrawings.length > 0 && <span className="rail-badge">{visibleDrawings.length}</span>}
          </button>
          <button
            type="button"
            className={panel && tab === 'Data' ? 'active' : ''}
            title={`Feed Health & Storage (${feedStatusText})`}
            aria-label="Feed Health and Storage"
            aria-pressed={panel && tab === 'Data'}
            onClick={() => toggleRailTab('Data')}
          >
            <TvIcon name="data-feed" size={19} />
            <span className={'rail-dot ' + feedStatusTone} />
          </button>
          <div className="rail-spacer" />
          <button
            type="button"
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
            onClick={() => setModal('shortcuts')}
          >
            <TvIcon name="help" size={20} />
          </button>
        </aside>
      </main>

      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <TvIcon name="close" size={15} />
          </button>
        </div>
      )}

      {quickFrame !== null && (
        <div className="modalback" onClick={() => setQuickFrame(null)}>
          <form
            className="modal quick-frame-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const target = resolveQuickFrame(quickFrame);
              if (target) setFrame(target);
              setQuickFrame(null);
            }}
          >
            <div className="modalhead">
              <b>Change Timeframe</b>
              <button type="button" aria-label="Close" onClick={() => setQuickFrame(null)}>
                <TvIcon name="close" size={18} />
              </button>
            </div>
            <input
              autoFocus
              aria-label="Timeframe interval"
              placeholder="e.g. 5, 15, 1h, 4h, 1D, 1W, 30s"
              value={quickFrame}
              onChange={(e) => setQuickFrame(e.target.value)}
            />
            <p className="sub">
              Matched: <b>{resolveQuickFrame(quickFrame) || '—'}</b> · Press Enter to apply
            </p>
          </form>
        </div>
      )}

      <IndicatorsModal
        open={modal === 'indicators'}
        onClose={() => setModal('')}
        indicators={indicators}
        onToggleIndicator={toggleIndicator}
        onChangePeriod={(id, period) =>
          setIndicators((old) => old.map((i) => (i.id === id ? { ...i, period: Math.max(2, Math.min(500, period)) } : i)))
        }
        pineScripts={pineScripts}
        onTogglePineScript={togglePineScript}
        onCreatePineScript={createPineScript}
        onEditPineScript={(id) => {
          setActiveScriptId(id);
          setDockTab('pine');
          setDockOpen(true);
        }}
        onBacktestPineScript={(id) => {
          setActiveScriptId(id);
          setDockTab('tester');
          setDockOpen(true);
          runBacktestAll(id);
        }}
        onDeletePineScript={deletePineScript}
        onUseTemplate={usePineTemplate}
      />

      {modal && modal !== 'indicators' && (
        <div className="modalback" onClick={() => setModal('')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <b>{({ settings: 'Chart Settings', shortcuts: 'Keyboard Shortcuts' })[modal]}</b>
              <button type="button" aria-label="Close modal" onClick={() => setModal('')}>
                <TvIcon name="close" size={18} />
              </button>
            </div>
            {modal === 'shortcuts' ? (
              <div className="shortcut-groups">
                {SHORTCUT_GROUPS.map(([title, rows]) => (
                  <div key={title} className="shortcut-group">
                    <div className="sectionlabel">{title}</div>
                    <div className="shortcut-list">
                      {rows.map(([k, v]) => (
                        <div key={k}>
                          <span>{v}</span>
                          <kbd>{k}</kbd>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <label>
                  Theme
                  <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                    <option value="light">Light (TradingView)</option>
                    <option value="dark">Dark (TradingView)</option>
                  </select>
                </label>
                <label>
                  Display clock timezone
                  <select value={zone} onChange={(e) => setZone(e.target.value)}>
                    {['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/London', 'Asia/Tokyo'].map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Show chart grid
                </label>
                <label className="check">
                  <input type="checkbox" checked={magnet !== 'off'} onChange={(e) => setMagnet(e.target.checked ? 'weak' : 'off')} /> Magnet to OHLC ({magnet})
                </label>
                <label className="check">
                  <input type="checkbox" checked={stayInDrawingMode} onChange={(e) => setStayInDrawingMode(e.target.checked)} /> Stay in drawing mode
                </label>
                <label className="check">
                  <input type="checkbox" checked={showFavBar} onChange={(e) => setShowFavBar(e.target.checked)} /> Show favorite drawings toolbar
                </label>
                <label className="check">
                  <input type="checkbox" checked={tvShortcutsOnly} onChange={(e) => setTvShortcutsOnly(e.target.checked)} /> Strict TradingView Alt-only tool shortcuts
                </label>
                <button
                  type="button"
                  className="wide"
                  onClick={() => saveFile('aurum-workspace.json', JSON.stringify({ drawings, indicators, pineScripts, frame, kind, alerts }, null, 2), 'application/json')}
                >
                  Export workspace JSON
                </button>
                <button type="button" className="wide" onClick={() => fileInput.current?.click()}>
                  <Upload size={15} /> Import workspace JSON
                </button>
                <input hidden ref={fileInput} type="file" accept="application/json,.json" onChange={importWorkspace} />
              </>
            )}
          </div>
        </div>
      )}

      {confirmModal && (
        <div className="modalback" role="dialog" aria-modal="true" aria-label={confirmModal.title} onClick={() => setConfirmModal(null)}>
          <div className="modal confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <b>{confirmModal.title}</b>
              <button type="button" aria-label="Close confirmation" onClick={() => setConfirmModal(null)}>
                <TvIcon name="close" size={18} />
              </button>
            </div>
            <p className="sub">{confirmModal.message}</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" onClick={() => setConfirmModal(null)}>
                Cancel
              </button>
              <button type="button" className="confirm-danger" onClick={confirmModal.onConfirm}>
                {confirmModal.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
