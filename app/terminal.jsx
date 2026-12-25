'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bell, BellOff, BellPlus, ChartNoAxesCombined, ChevronDown, ChevronsRight, Download, Ellipsis, Grid2X2, History, Layers, List, PencilRuler, Redo2, RotateCcw, Search, SlidersHorizontal, Star, Trophy, Undo2, Volume2, VolumeX } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { evaluateAlerts, quoteIsFresh, replayWindow, sectionFromPath, sectionPath, sections } from '../lib/navigation.mjs';
import { AlertsPage, MarketsPage, Navigation, PageTitle, SettingsPage, ZonePicker } from './workspace-pages';
import { useDesktopSession, useWorkspaceSave } from './use-workspace-save';
import { defaultStyleFor } from 'lightweight-charts-drawing';
import { FRAMES, nextBucket } from '../lib/market.mjs';
import { PINE_TEMPLATES } from '../lib/pine-engine.mjs';
import { runPineTest, usePinePreview } from './use-pine';
import { clearBarCache, getBarCacheStats, loadCachedBars, loadReplayBars, saveCachedBars } from './history-client.mjs';
import MarketChart from './chart';
import DrawingStyle from './drawing-style';
import DrawingToolbar, { ToolIcon } from './drawing-toolbar';
import IndicatorsModal from './indicators-modal';
import { ChartNoAxesColumn, Clock3 } from 'lucide-react';
import SessionSettings from './session-settings';
import { sessionSettings, supportsSessions } from '../lib/trading-sessions.mjs';
import { FlowSettings } from './order-flow';
import { flowSettings, activeFlow, isProfileStyle } from '../lib/order-flow.mjs';
import BottomDock from './bottom-dock';
import { ChartKindIcon, GoldCoinMark, TvIcon } from './tv-icons';
import Replay from './replay';
import Planner from './position-planner';
import { DemoTradePage, useDemoTrade } from './demo-trade';
import PropFirmPage from './prop-firm';
import { BotButton, useXauBot, XauBotDialog } from './xau-bot';
import { useGoldStudy } from './gold-session-study';
import {
  desktopNotificationStatus,
  requestDesktopPermission,
  triggerTestChampionAlert,
  useChampionAlertMonitor,
  useChampionAlertPrefs
} from './champion-alerts.mjs';
import { ChampionAlertStack } from './champion-alert-banner';
import { LayoutDialog, pinInstrument, PreviewPane, SymbolSearch, useMarketWorkspace, useQuoteBatch, Watchlist, WorkspaceDialog } from './market-workspace';
import { panelCount, readMarketWorkspace, updatePane } from '../lib/market-workspace.mjs';
import {
  GOLD_APEX6R_INDICATOR,
  GOLD_APEX6R_NAME,
  GOLD_CHAMPION_INDICATOR,
  GOLD_CHAMPION_NAME,
  GOLD_FUSION_INDICATOR,
  GOLD_FUSION_NAME,
  GOLD_LIQUIDITY_INDICATOR,
  GOLD_LIQUIDITY_NAME,
  GOLD_QUAD_M5_INDICATOR,
  GOLD_QUAD_M5_NAME,
  GOLD_SESSION_INDICATOR,
  GOLD_SESSION_NAME,
  GOLD_SHIFTSCALP_INDICATOR,
  GOLD_SHIFTSCALP_NAME,
  GOLD_SPRINT30_INDICATOR,
  GOLD_SPRINT30_NAME
} from '../lib/indicators.mjs';
import { chartClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { GOLD_STRATEGIES, goldStrategy } from '../lib/gold-strategies.mjs';
import { isGoldUsd } from '../lib/gold-session-breakout.mjs';
import {
  applyLiveQuote, candleCountdown, drawingHistory, MAX_BARS,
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

const noBars = [];
const emptyDrawingHistory = { past: [], present: [], future: [] };
const scopedDrawings = (state, { scope, action }) => action.type === 'clearScopes' ? {} : ({ ...state, [scope]: drawingHistory(state[scope] || emptyDrawingHistory, action) });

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
const zoneShort = (ms, zone) => ms ? new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'shortOffset' })
  .formatToParts(ms).find((part) => part.type === 'timeZoneName')?.value.replace('GMT', 'UTC') : 'UTC';
const bytesFmt = (n) => (!Number.isFinite(n) ? '—' : n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB');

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
  const page = sectionFromPath(usePathname());
  const [category, setCategory] = useState('appearance');
  const [tradeSide, setTradeSide] = useState('buy');
  const [drawToolsOpen, setDrawToolsOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [legacyFrame, setLegacyFrame] = useState('5m');
  const [legacyKind, setLegacyKind] = useState('Candles');
  const [storedBars, setBars] = useState([]);
  const [barsContext, setBarsContext] = useState('');
  const [primaryQuote, setQuote] = useState(null);
  const [status, setStatus] = useState({});
  const [desk, setDesk, deskState, deskReady] = useMarketWorkspace();
  const isMT5 = status.source !== 'gold';
  const paneIndex = isMT5 ? desk.active : 0;
  const pane = desk.panes[paneIndex];
  const chosen = isMT5 ? pane.instrument : null;
  const instrument = chosen?.id && chosen.id !== status.primaryInstrument ? chosen.id : '';
  const instrumentId = chosen?.id || status.primaryInstrument;
  const symbol = chosen?.symbol || status.symbol || 'XAUUSD';
  const frame = (isMT5 && pane.frame) || legacyFrame;
  const kind = (isMT5 && pane.kind) || legacyKind;
  const setFrame = (value) => isMT5 ? setDesk((old) => updatePane(old, 'frame', value)) : setLegacyFrame(value);
  const setKind = (value) => isMT5 ? setDesk((old) => updatePane(old, 'kind', value)) : setLegacyKind(value);
  const dataContext = `${isMT5 ? 'mt5' : 'gold'}:${instrument}:${frame}`;
  const bars = barsContext === dataContext ? storedBars : noBars;
  const [alertScopes, setAlertScopes] = useState({});
  const alertIds = Object.keys(alertScopes).filter((id) => id !== 'primary' && alertScopes[id].some((a) => !a.fired));
  const [watchIds, setWatchIds] = useState([]);
  const [search, setSearch] = useState(null);
  const [crosshair, setCrosshair] = useState(null);
  const watchlist = desk.lists.find((item) => item.id === desk.activeList);
  const visibleIds = isMT5 ? [...desk.panes.slice(0, panelCount[desk.layout]).map((item) => item.instrument?.id || status.primaryInstrument), ...alertIds, ...watchIds] : [];
  const sortIds = isMT5 && watchIds.length && ['price', 'change'].includes(desk.sort) ? watchlist?.groups.flatMap((group) => group.items.map((item) => item.id)) : [];
  const quoteBatch = useQuoteBatch(visibleIds, sortIds || []);
  const quote = instrument ? quoteBatch[instrument] || null : primaryQuote;
  const pinned = new Set(watchlist?.groups.flatMap((group) => group.items.map((item) => item.id)) || []);
  const [connected, setConnected] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(0);
  const [hover, setHover] = useState(null);
  const [tool, setTool] = useState('cursor');
  const [selectedIds, setSelectedIds] = useState([]);
  const [legacyIndicators, setLegacyIndicators] = useState([]);
  const indicators = isMT5 ? pane.indicators ?? legacyIndicators : legacyIndicators;
  const setIndicators = (action) => {
    if (!isMT5) return setLegacyIndicators(action);
    setDesk((current) => updatePane(current, 'indicators', typeof action === 'function'
      ? action(current.panes[current.active].indicators ?? legacyIndicators) : action));
  };
  const [magnet, setMagnet] = useState('off');
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [showFavBar, setShowFavBar] = useState(false);
  const [favTools, setFavTools] = useState(DEFAULT_FAVORITE_TOOLS);
  const [tvShortcutsOnly, setTvShortcutsOnly] = useState(false);
  const [invertScale, setInvertScale] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [grid, setGrid] = useState(true);
  const [sessionRanges, setSessionRanges] = useState(() => sessionSettings());
  const clockId = chartClockId(status);
  const sessionSupported = supportsSessions(frame, kind);
  const [theme, setTheme] = useState('light');
  const [showDrawings, setShowDrawings] = useState(true);
  const [showIndicators, setShowIndicators] = useState(true);
  const [activeGlyph, setActiveGlyph] = useState('🔥');
  const [isZoomed, setIsZoomed] = useState(false);
  const [confirmModal, setConfirmModal] = useState(null);
  const [zone, setZone] = useState('UTC');
  const [panel, setPanel] = useState(true);
  const [tab, setTab] = useState('Watchlist');
  const [modal, setModal] = useState('');
  const [study,setStudy]=useState(null);
  const flowFocus=useRef(null);
  const openFlow=(id=null)=>{setStudy(id);setModal('flow');};
  const flowConfig=flowSettings(pane.flow,kind);
  const applyFlow=(config)=>{
    flowFocus.current=activeFlow(config)&&['previous','fixed'].includes(config.mode)?config:null;
    if(activeFlow(config))setShowIndicators(true);
    setDesk(old=>{
      const next=updatePane(old,'flow',config);
      return isProfileStyle(kind)?updatePane(next,'kind','Candles'):next;
    });
    setModal('');
  };
  const [topMenu, setTopMenu] = useState(''); // 'symbol' | 'frames' | 'kind' | 'camera' | 'feed'
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [quickFrame, setQuickFrame] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [hydratedSource, setHydratedSource] = useState('');
  const [retryingSettings, setRetryingSettings] = useState(false);
  const [workspaceKey, setWorkspaceKey] = useState('mt5');
  const annotationScope = instrument || 'primary';
  const setAlerts = (action) => setAlertScopes((current) => ({ ...current,
    [annotationScope]: typeof action === 'function' ? action(current[annotationScope] || []) : action }));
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
  const dockOpen = page === 'studio';
  const [dockTab, setDockTab] = useState('pine'); // 'pine' | 'tester'
  const [activeScriptId, setActiveScriptId] = useState(() => PINE_TEMPLATES[0].id);
  const [builtInStrategy, setBuiltInStrategy] = useState(null);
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
    slippage: null,
    goldSlippage: null,
    barsCount: 0,
    firstTime: null,
    lastTime: null,
    result: null
  });
  const [drawingScopes, dispatchScoped] = useReducer(scopedDrawings, {});
  const drawingScopeRef = useRef(annotationScope);
  drawingScopeRef.current = annotationScope;
  const dispatchDraw = useCallback((action) => dispatchScoped({ scope: drawingScopeRef.current, action }), []);
  const drawingState = drawingScopes[annotationScope] || emptyDrawingHistory;
  const drawings = drawingState.present;
  const setDrawings = useCallback((value) => dispatchScoped({ scope: annotationScope, action: { type: 'set', value } }), [annotationScope]);
  const [favorites, setFavorites] = useState(['1m', '5m', '15m', '1h', '4h', '1D']);
  const [replay, setReplay] = useState(null);
  const trade = useDemoTrade(instrumentId, page === 'trade', isMT5 && !replay);
  const bot = useXauBot(isMT5, modal === 'zone-bot');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [liveKey, setLiveKey] = useState(0);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasMore, setHasMore] = useState({});
  const [detached, setDetached] = useState(false);
  const [sideWidth, setSideWidth] = useState(304);

  const latestQuote = useRef(null);
  const fileInput = useRef(null);
  const alertInputRef = useRef(null);
  const topbarRef = useRef(null);
  const jumpTime = useRef(null);
  const openPanel = (name) => {
    setTab(name);
    if (mobile) setMobilePanel(true);
    else setPanel(true);
  };
  const showPanel = mobile ? mobilePanel : panel;
  const closePanel = () => mobile ? setMobilePanel(false) : setPanel(false);
  const go = useCallback((next) => {
    const path = sectionPath(next);
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    setSearch(null);
    setTopMenu('');
    setQuickFrame(null);
    setModal('');
    setMobilePanel(false);
  }, []);
  const openSettings = (tab) => { setCategory(tab); go('settings'); };
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const resize = () => { setMobile(query.matches); setMobilePanel(false); };
    resize();
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    document.title = sections[page] + ' · Tickspire';
    setPlaying(false);
    setHover(null);
    setSearch(null);
    setModal('');
    setTopMenu('');
    setQuickFrame(null);
    setConfirmModal(null);
    setMobilePanel(false);
    if (page !== 'chart') setTool('cursor');
  }, [page]);
  const resize = useRef(null);
  const generation = useRef(0);
  const olderBusy = useRef(false);
  const refreshBusy = useRef(false);
  const pendingRefresh = useRef(false);
  const pendingOlderBeforeRef = useRef(null);
  const detachedRef = useRef(false);
  const replayRef = useRef(null);
  replayRef.current = replay;
  const chartApi = useRef(null);
  const currentFrame = useRef(frame);
  const marketContextRef = useRef({ instrument, dataContext, isMT5, symbol });
  const workspaceKeyRef = useRef(workspaceKey);
  const lastBars = useRef(bars);
  const selectedIdsRef = useRef(selectedIds);
  const digitsRef = useRef(2);
  const tvShortcutsOnlyRef = useRef(tvShortcutsOnly);
  const modalRef = useRef(modal);
  const quickFrameRef = useRef(quickFrame);
  const hoverPriceRef = useRef(null);
  currentFrame.current = frame;
  const changedInstrument = marketContextRef.current.instrument !== instrument;
  marketContextRef.current = { instrument, dataContext, isMT5, symbol };
  if (changedInstrument) latestQuote.current = quote;
  workspaceKeyRef.current = workspaceKey;
  lastBars.current = bars;
  selectedIdsRef.current = selectedIds;
  digitsRef.current = chosen?.digits ?? status.digits ?? 2;
  tvShortcutsOnlyRef.current = tvShortcutsOnly;
  modalRef.current = modal;
  quickFrameRef.current = quickFrame;

  const applyParsedWorkspace = useCallback((parsed) => {
    const d = parsed.data;
    if (d.frame) setLegacyFrame(d.frame);
    if (d.kind) setLegacyKind(d.kind);
    if (Array.isArray(d.favKinds)) setFavKinds(d.favKinds);
    if (Array.isArray(d.drawings)) {
      const migrated = normalizeToTvDrawings(d.drawings, d.account || 1000);
      dispatchScoped({ scope: 'primary', action: { type: 'init', value: migrated.drawings } });
      if (migrated.dropped > 0) setNotice(`Recovered workspace; skipped ${migrated.dropped} invalid drawing(s).`);
    } else if (parsed.droppedDrawings > 0) {
      setNotice(`Recovered workspace; skipped ${parsed.droppedDrawings} invalid drawing(s).`);
    }
    if (Array.isArray(d.favorites)) setFavorites(d.favorites);
    if (Number.isFinite(d.sideWidth)) setSideWidth(d.sideWidth);
    if (Array.isArray(d.indicators)) setLegacyIndicators(d.indicators);
    if (Array.isArray(d.alerts) || d.instrumentAlerts) setAlertScopes({ ...d.instrumentAlerts, primary: d.alerts || [] });
    for (const [scope, collection] of Object.entries(d.instrumentDrawings || {})) {
      dispatchScoped({ scope, action: { type: 'init', value: normalizeToTvDrawings(collection, d.account || 1000).drawings } });
    }
    if (typeof d.panel === 'boolean') setPanel(d.panel);
    if (typeof d.logScale === 'boolean') setLogScale(d.logScale);
    if (typeof d.invertScale === 'boolean') setInvertScale(d.invertScale);
    if (typeof d.drawToolsOpen === 'boolean') setDrawToolsOpen(d.drawToolsOpen);
    if (typeof d.reduceMotion === 'boolean') setReduceMotion(d.reduceMotion);
    if (d.theme) setTheme(d.theme);
    if (d.zone) setZone(d.zone);
    if (typeof d.grid === 'boolean') setGrid(d.grid);
    setSessionRanges(sessionSettings(d.sessionRanges));
    if (['off', 'weak', 'strong'].includes(d.magnet)) setMagnet(d.magnet);
    if (typeof d.stayInDrawingMode === 'boolean') setStayInDrawingMode(d.stayInDrawingMode);
    if (typeof d.lockAllDrawings === 'boolean') setLockAllDrawings(d.lockAllDrawings);
    if (typeof d.showFavBar === 'boolean') setShowFavBar(d.showFavBar);
    if (typeof d.tvShortcutsOnly === 'boolean') setTvShortcutsOnly(d.tvShortcutsOnly);
    if (Array.isArray(d.favTools)) setFavTools(d.favTools);
    if (typeof d.showDrawings === 'boolean') setShowDrawings(d.showDrawings);
    if (typeof d.showIndicators === 'boolean') setShowIndicators(d.showIndicators);
    if (Array.isArray(d.pineScripts)) {
      setPineScripts(d.pineScripts);
      setActiveScriptId(d.pineScripts[0]?.id || '');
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
      if (!inTop || (!e.target.closest('.more-anchor') && !e.target.closest('.gold-champ-toolbar-wrap'))) setTopMenu('');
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
    setWorkspaceKey(nextKey);
    try {
      localStorage.setItem('aurum.source', nextKey);
      const localRaw = localStorage.getItem(`aurum.workspace.v4:${nextKey}`);
      const parsed = localRaw ? parseWorkspace(localRaw) : null;
      if (parsed && !parsed.parseError) {
        applyParsedWorkspace(parsed);
        setHydratedSource(nextKey);
        return;
      }
    } catch {}
    const request = new AbortController();
    let retry;
    const hydrate = async () => {
      try {
        const response = await fetch(`/api/workspace?key=${encodeURIComponent(nextKey)}`, { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw Error('Workspace unavailable');
        const result = await response.json();
        if (request.signal.aborted) return;
        if (result.data) {
          const parsed = parseWorkspace(result.data);
          if (parsed.parseError) throw Error('Unreadable workspace');
          applyParsedWorkspace(parsed);
        }
        setRetryingSettings(false);
        setHydratedSource(nextKey);
      } catch {
        if (!request.signal.aborted) {
          setRetryingSettings(true);
          retry = setTimeout(hydrate, 3000);
        }
      }
    };
    hydrate();
    return () => { request.abort(); clearTimeout(retry); };
  }, [ready, status.source, applyParsedWorkspace]);

  const payload = useMemo(() => ({
      frame: legacyFrame, kind: legacyKind, favKinds, drawings: drawingScopes.primary?.present || [], indicators: legacyIndicators,
      alerts: alertScopes.primary || [],
      instrumentDrawings: Object.fromEntries(Object.entries(drawingScopes).filter(([key]) => key !== 'primary').map(([key, value]) => [key, value.present])),
      instrumentAlerts: Object.fromEntries(Object.entries(alertScopes).filter(([key]) => key !== 'primary')),
      theme, zone, grid, sessionRanges, magnet, logScale, invertScale, drawToolsOpen, reduceMotion,
      stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly,
      showDrawings, showIndicators, pineScripts, panel, account, riskPct, favorites, sideWidth
    }), [
    legacyFrame, legacyKind, favKinds, drawingScopes, legacyIndicators, alertScopes, theme, zone, grid, sessionRanges, magnet, logScale, invertScale, drawToolsOpen, reduceMotion,
    stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly, showDrawings,
    showIndicators, pineScripts, panel, account, riskPct, favorites, sideWidth
  ]);

  const workspaceReady = hydratedSource === workspaceKey && status.source === hydratedSource;
  const saveState = useWorkspaceSave(workspaceReady ? workspaceKey : null, `aurum.workspace.v4:${workspaceKey}`, payload);
  const syncState = [saveState, ...(isMT5 ? [deskState] : [])]
    .sort((a, b) => Number(/only|failed/.test(b)) - Number(/only|failed/.test(a)))
    .find((state) => state !== 'Saved') || 'Saved';
  const load = useCallback(async function fetchBars(f, mode = 'refresh', before, opts = {}) {
    const gen = generation.current;
    const context = marketContextRef.current;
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
      const instrumentParam = context.instrument ? `&instrument=${context.instrument}` : '';
      const r = await fetch(`/api/candles?frame=${encodeURIComponent(f)}&limit=${limit}${before ? '&before=' + before : ''}&seek=1${forceParam}${instrumentParam}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000)
      });
      if (!r.ok) throw Error('Candle request failed');
      const d = await r.json();
      if (gen !== generation.current || currentFrame.current !== f || context.dataContext !== marketContextRef.current.dataContext) return;
      if (
        !context.instrument && d.quote &&
        (!latestQuote.current || (d.quote.time_msc ?? d.quote.time * 1000) >= (latestQuote.current.time_msc ?? latestQuote.current.time * 1000))
      ) {
        latestQuote.current = d.quote;
        setQuote(d.quote);
      }
      setStatus((s) => ({ ...s, ...d.status }));
      if (typeof d.hasMore === 'boolean') setHasMore((prev) => ({ ...prev, [f]: d.hasMore }));

      const srcKey = context.instrument ? `mt5/${context.instrument}` : d.status?.source || workspaceKeyRef.current || 'mt5';
      const old = lastBars.current;
      const merged = mergeCandles(old, d.bars || [], mode === 'initial' ? 'refresh' : mode, MAX_BARS);
      const slidedOffLiveEdge = older && old.length + (d.bars?.length || 0) > MAX_BARS &&
        merged.length === MAX_BARS && merged[0]?.time < old[0]?.time;
      const next = context.isMT5 && !detachedRef.current && !slidedOffLiveEdge
        ? applyLiveQuote(merged, latestQuote.current, f) : merged;
      lastBars.current = next;
      setBars(next);
      if (d.bars?.length && old !== merged) saveCachedBars(srcKey, f, d.bars).catch(() => {});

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
      setErr(d.error || '');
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
    const context = marketContextRef.current;
    const srcKey = context.instrument ? `mt5/${context.instrument}` : workspaceKeyRef.current || 'mt5';
    const instrumentParam = context.instrument ? `&instrument=${context.instrument}` : '';
    setAllHistoryLoading(true);
    try {
      const bytes = await fetch(`/api/candles/all?frame=${encodeURIComponent(f)}&max=${MAX_BARS}${instrumentParam}`, {
        cache: 'no-store', signal: AbortSignal.timeout(25000)
      }).then((r) => r.ok ? r.arrayBuffer() : null).catch(() => null);
      const combined = await loadCachedBars(srcKey, f, bytes);
      if (combined.length) {
        if (updateChart && currentFrame.current === f && context.dataContext === marketContextRef.current.dataContext) {
          setBars(
            context.isMT5 && !detachedRef.current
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
  }, []);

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
    setErr('');
    setHasMore({});
    setBarsContext(dataContext);
    setBars([]);
    setHover(null);
    setLoaded(false);
    const existingReplay = replayRef.current;
    const scope = `${paneIndex}:${instrument}`;
    const cutoff = existingReplay?.scope === scope ? existingReplay.bars[existingReplay.index]?.time ?? existingReplay.cutoff : null;
    const request = new AbortController();
    if (cutoff) {
      setReplay({ scope, bars: [], index: 0, cutoff });
      const params = new URLSearchParams({ frame, max: String(MAX_BARS) });
      if (instrument) params.set('instrument', instrument);
      fetch(`/api/candles/all?${params}`, { signal: request.signal, cache: 'no-store' })
        .then(async (res) => { if (!res.ok) throw Error('Replay history is unavailable'); return loadReplayBars(frame, await res.arrayBuffer()); })
        .then((candles) => {
          if (gen !== generation.current || request.signal.aborted || replayRef.current?.cutoff !== cutoff) return;
          const window = replayWindow(candles, cutoff, frame, nextBucket);
          if (!window) throw Error('This timeframe has no earlier bars for the replay date. Replay ended.');
          setReplay({ scope, ...window });
        })
        .catch((error) => {
          if (request.signal.aborted || replayRef.current?.cutoff !== cutoff) return;
          setReplay(null);
          setNotice(error.message);
        });
    } else setReplay(null);
    setPlaying(false);
    setIsZoomed(false);

    // Hydrate cached bars immediately so historical candles never disappear on reload or timeframe switch.
    const srcKey = instrument ? `mt5/${instrument}` : isMT5 ? 'mt5' : 'gold';
    loadCachedBars(srcKey, frame)
      .then((cached) => {
        if (gen !== generation.current || currentFrame.current !== frame || request.signal.aborted) return;
        if (cached.length) {
          setBars((old) => (old.length ? mergeCandles(cached, old, 'refresh', MAX_BARS) : cached));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (gen === generation.current && currentFrame.current === frame && !request.signal.aborted) {
          load(frame, 'initial');
        }
      });
    return () => request.abort();
  }, [dataContext, frame, instrument, isMT5, load]);

  useEffect(() => {
    setSelectedIds([]);
    setTool('cursor');
    setHover(null);
    setCrosshair(null);
  }, [paneIndex, instrument]);

  useEffect(() => {
    if (!isMT5) setTab((value) => value === 'Watchlist' ? 'Market' : value);
  }, [isMT5]);

  useEffect(() => {
    if (!instrument || !quote) return;
    latestQuote.current = quote;
    if (!detachedRef.current && barsContext === dataContext) setBars((old) => applyLiveQuote(old, quote, frame));
  }, [instrument, quote, barsContext, dataContext, frame]);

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
        if (marketContextRef.current.instrument) return;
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
      if (!marketContextRef.current.instrument && !detachedRef.current) load(currentFrame.current);
    }, 15000);
    const timer = setInterval(
      () =>
        fetch('/api/status?brief=1', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d && setStatus((s) => ({ ...s, ...d })))
          .catch(() => {}),
      15000
    );
    fetch('/api/status?brief=1')
      .then((r) => r.json())
      .then((d) => setStatus((s) => ({ ...s, ...d })))
      .catch(() => {});
    return () => {
      es.close();
      clearInterval(timer);
      clearInterval(fallback);
    };
  }, [load]);

  useEffect(() => {
    if (!instrument) return;
    const timer = setInterval(() => {
      if (!detachedRef.current) load(currentFrame.current);
    }, 5000);
    return () => clearInterval(timer);
  }, [instrument, load]);

  const digits = chosen?.digits ?? status.digits ?? 2;
  const age = quote && now ? Math.floor((now - (quote.time_msc ?? quote.time * 1000)) / 1000) : null;
  const sourceLabel = isMT5 ? status.broker || 'MT5' : 'Gold API';
  const fresh = quoteIsFresh(quote, now, isMT5 ? 15 : 90) && connected &&
    (!isMT5 || (instrument ? !quote?.cached : !status.error && status.connected === true));
  const alertQuotes = useMemo(() => ({ ...quoteBatch, primary: primaryQuote }), [quoteBatch, primaryQuote]);
  useEffect(() => {
    if (replay || !connected || !workspaceReady) return;
    const result = evaluateAlerts(alertScopes, alertQuotes, Date.now(), isMT5 ? 15 : 90);
    if (!result.fired.length) return;
    setAlertScopes(result.scopes);
    setNotice(result.fired.map((a) => `${a.symbol || alertQuotes[a.scope]?.symbol || status.symbol} at or ${a.direction} ${a.price}`).join(' · '));
  }, [alertQuotes, connected, alertScopes, replay, workspaceReady, isMT5, status.symbol]);

  const displayBars = useMemo(() => (replay ? replayBars(replay.bars, replay.bars[replay.index]?.time) : bars), [replay, bars]);
  const sessionsVisible = sessionRanges.enabled && showIndicators;
  function applySessions(settings) {
    setSessionRanges(settings);
    if (settings.enabled) setShowIndicators(true);
  }
  function toggleSessions() {
    if (!sessionSupported || !Object.values(sessionRanges.hours).some(row => row.visible)) {
      setModal('sessions');
    } else {
      applySessions({ ...sessionRanges, enabled: !sessionsVisible });
    }
  }
  const replayCutoff = replay ? replay.bars[replay.index]?.time ?? replay.cutoff ?? null : null;
  const visibleDrawings = useMemo(
    () => (replay ? drawings.filter((d) => tvDrawingVisible(d, replayCutoff)) : drawings),
    [drawings, replay, replayCutoff]
  );
  const chartPrice = replay ? displayBars.at(-1)?.close : quote?.price ?? displayBars.at(-1)?.close;
  hoverPriceRef.current = hover?.close ?? chartPrice ?? null;
  const bar = hover || displayBars.at(-1);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const selectedDrawing = selectedId ? drawings.find((x) => x.id === selectedId) : null;
  const pos = selectedDrawing ? tvPositionMetrics(selectedDrawing, (account * riskPct) / 100, isMT5 ? status.contractSize || 100 : 100) : null;
  const barChange = bar && Number.isFinite(bar.open) && Number.isFinite(bar.close) ? bar.close - bar.open : null;
  const barChangePct = bar && Number.isFinite(bar.open) && bar.open > 0 && barChange !== null ? (barChange / bar.open) * 100 : null;


  const toggleIndicator = (id, p) => {
    if ([GOLD_CHAMPION_INDICATOR, GOLD_QUAD_M5_INDICATOR, GOLD_FUSION_INDICATOR, GOLD_SPRINT30_INDICATOR, GOLD_APEX6R_INDICATOR, GOLD_SHIFTSCALP_INDICATOR, GOLD_SESSION_INDICATOR, GOLD_LIQUIDITY_INDICATOR].includes(id) && !indicators.some(i => i.id === id)) {
      setShowIndicators(true);
    }
    setIndicators((old) =>
      old.some((i) => i.id === id) ? old.filter((i) => i.id !== id) : [...old, { id, period: p === 0 ? 0 : p || 14 }]
    );
  };

  const hasChampionMulti = indicators.some(i => i.id === GOLD_CHAMPION_INDICATOR);
  const hasQuadM5 = indicators.some(i => i.id === GOLD_QUAD_M5_INDICATOR);
  const hasChampionFusion = indicators.some(i => i.id === GOLD_FUSION_INDICATOR);
  const hasSprint30 = indicators.some(i => i.id === GOLD_SPRINT30_INDICATOR);
  const hasApex6r = indicators.some(i => i.id === GOLD_APEX6R_INDICATOR);
  const hasShiftScalp = indicators.some(i => i.id === GOLD_SHIFTSCALP_INDICATOR);
  const [championAlertPrefs, updateChampionAlertPrefs] = useChampionAlertPrefs();
  const [desktopNotifPerm, setDesktopNotifPerm] = useState('default');
  useEffect(() => {
    setDesktopNotifPerm(desktopNotificationStatus());
  }, [topMenu]);
  const bgChampionMarket = useMemo(
    () => (isMT5 && isGoldUsd(symbol) ? { symbol, instrument } : null),
    [isMT5, symbol, instrument]
  );
  const bgChampionMulti = useGoldStudy({
    study: 'champion-multi',
    enabled: page !== 'chart' && showIndicators && hasChampionMulti && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  const bgQuadM5 = useGoldStudy({
    study: 'quad-m5',
    enabled: page !== 'chart' && showIndicators && hasQuadM5 && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  const bgChampionFusion = useGoldStudy({
    study: 'champion-fusion',
    enabled: page !== 'chart' && showIndicators && hasChampionFusion && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  const bgSprint30 = useGoldStudy({
    study: 'champion-sprint30',
    enabled: page !== 'chart' && showIndicators && hasSprint30 && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  const bgApex6r = useGoldStudy({
    study: 'champion-apex6r',
    enabled: page !== 'chart' && showIndicators && hasApex6r && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  const bgShiftScalp = useGoldStudy({
    study: 'champion-shift-scalp',
    enabled: page !== 'chart' && showIndicators && hasShiftScalp && !replay,
    market: bgChampionMarket,
    frame: '5m',
    kind: 'Candles',
    replayMode: false,
    replayCutoff: null
  });
  useChampionAlertMonitor({
    mode: 'multi',
    data: bgChampionMulti.data,
    enabled: page !== 'chart' && showIndicators && hasChampionMulti && !replay,
    digits
  });
  useChampionAlertMonitor({
    mode: 'm5',
    data: bgQuadM5.data,
    enabled: page !== 'chart' && showIndicators && hasQuadM5 && !replay,
    digits
  });
  useChampionAlertMonitor({
    mode: 'fusion',
    data: bgChampionFusion.data,
    enabled: page !== 'chart' && showIndicators && hasChampionFusion && !replay,
    digits
  });
  useChampionAlertMonitor({
    mode: 'sprint30',
    data: bgSprint30.data,
    enabled: page !== 'chart' && showIndicators && hasSprint30 && !replay,
    digits
  });
  useChampionAlertMonitor({
    mode: 'apex6r',
    data: bgApex6r.data,
    enabled: page !== 'chart' && showIndicators && hasApex6r && !replay,
    digits
  });
  useChampionAlertMonitor({
    mode: 'shift-scalp',
    data: bgShiftScalp.data,
    enabled: page !== 'chart' && showIndicators && hasShiftScalp && !replay,
    digits
  });
  const applyChampionOption = (mode) => {
    if (mode !== 'off') setShowIndicators(true);
    setIndicators((old) => {
      const rest = old.filter(i => i.id !== GOLD_CHAMPION_INDICATOR && i.id !== GOLD_QUAD_M5_INDICATOR && i.id !== GOLD_FUSION_INDICATOR && i.id !== GOLD_SPRINT30_INDICATOR && i.id !== GOLD_APEX6R_INDICATOR && i.id !== GOLD_SHIFTSCALP_INDICATOR);
      if (mode === 'off') return rest;
      if (mode === 'multi') return [...rest, { id: GOLD_CHAMPION_INDICATOR, period: 0 }];
      if (mode === 'm5') return [...rest, { id: GOLD_QUAD_M5_INDICATOR, period: 0 }];
      if (mode === 'fusion') return [...rest, { id: GOLD_FUSION_INDICATOR, period: 0 }];
      if (mode === 'sprint30') return [...rest, { id: GOLD_SPRINT30_INDICATOR, period: 0 }];
      if (mode === 'apex6r') return [...rest, { id: GOLD_APEX6R_INDICATOR, period: 0 }];
      if (mode === 'shift-scalp') return [...rest, { id: GOLD_SHIFTSCALP_INDICATOR, period: 0 }];
      if (mode === 'both') return [...rest, { id: GOLD_CHAMPION_INDICATOR, period: 0 }, { id: GOLD_QUAD_M5_INDICATOR, period: 0 }];
      return rest;
    });
    setTopMenu('');
  };

  const tickSize = instrument ? chosen?.tickSize : status.tickSize || status.point;
  const currency = (instrument ? chosen?.currency : status.profitCurrency) || 'USD';
  const pineContext = useMemo(() => ({
    frame, kind, symbol, digits, tickSize, currency, brokerTz: status.brokerTz,
    broker: status.broker, offsetMinutes: status.offsetMinutes
  }), [dataContext, frame, kind, symbol, digits, tickSize, currency, status.brokerTz, status.broker, status.offsetMinutes]);
  const { initialCapital, orderQty, commissionPct, slippage, range, customFrom, customTo } = backtestState;
  const nativeTest = dockTab === 'tester' ? builtInStrategy || (!pineScripts.length ? GOLD_STRATEGIES[0].id : null) : null;
  const goldSlippage = backtestState.goldSlippage ?? (tickSize || .01);
  const pineSettings = useMemo(() => ({
    initialCapital, orderQty, commissionPct, slippage, range, customFrom, customTo
  }), [initialCapital, orderQty, commissionPct, slippage, range, customFrom, customTo]);
  const pineMode = page === 'chart' && showIndicators ? 'chart'
    : dockOpen && !backtestState.running && dockTab === 'pine' ? 'editor'
    : dockOpen && !nativeTest && !backtestState.running && !backtestState.result ? 'inspect' : null;
  const pineEvalMap = usePinePreview({
    mode: pineMode, chart: pineContext, settings: pineSettings, scripts: pineScripts,
    activeId: activeScriptId, bars: displayBars, replay: Boolean(replay), onError: setNotice
  });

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
            tables: res.tables,
            backtest: res.backtest
          };
        })
        .filter(Boolean),
    [enabledPineScripts, pineEvalMap]
  );

  const activePineResult = pineEvalMap.get(activeScriptId) || (dockTab === 'tester' ? backtestState.result : null);

  const testController = useRef(null);
  const cancelBacktest = useCallback(() => {
    testController.current?.abort();
    testController.current = null;
    setBacktestState((prev) => ({ ...prev, running: false, result: null }));
  }, []);
  useEffect(() => {
    cancelBacktest();
    return () => testController.current?.abort();
  }, [pineContext, cancelBacktest]);

  const selectScript = useCallback((id) => {
    if (id !== activeScriptId || builtInStrategy) cancelBacktest();
    setBuiltInStrategy(null);
    setActiveScriptId(id);
  }, [activeScriptId, builtInStrategy, cancelBacktest]);

  const selectGoldStrategy = useCallback((id) => {
    if (builtInStrategy !== id) cancelBacktest();
    setBuiltInStrategy(id);
    if (id === 'champion-multi' || id === 'quad-m5' || id === 'champion-fusion' || id === 'champion-sprint30' || id === 'champion-apex6r' || id === 'champion-shift-scalp') {
      setBacktestState((prev) => (
        prev.initialCapital === 10000 && prev.orderQty === 1 && prev.range === 'all'
          ? { ...prev, initialCapital: 5000, orderQty: 10, range: '365d', result: null }
          : prev
      ));
    }
  }, [builtInStrategy, cancelBacktest]);

  const runBacktestAll = useCallback(async (scriptId, builtIn = false) => {
    const targetId = scriptId || activeScriptId || pineScripts[0]?.id;
    const script = builtIn ? null : pineScripts.find((s) => s.id === targetId);
    if (!builtIn && !script) return;
    testController.current?.abort();
    const controller = new AbortController();
    testController.current = controller;
    setBacktestState((prev) => ({ ...prev, running: true, result: null }));
    try {
      let result;
      if (builtIn) {
        const params = new URLSearchParams({ ...pineSettings, strategy: scriptId, slippage: goldSlippage });
        if (instrument) params.set('instrument', instrument);
        const response = await fetch('/api/gold-session-backtest?' + params, {
          cache: 'no-store', signal: controller.signal
        });
        result = await response.json();
        if (!response.ok) throw Error(result.error || 'Unable to run the gold strategy.');
      } else {
        result = await runPineTest({
          script, chart: pineContext, settings: pineSettings, useStored: backtestState.scope === 'all',
          source: instrument ? 'mt5/' + instrument : workspaceKeyRef.current || 'mt5',
          instrument, bars: lastBars.current, signal: controller.signal
        });
      }
      if (controller.signal.aborted) return;
      setBacktestState((prev) => ({
        ...prev,
        running: false,
        barsCount: result.backtest?.barsCount ?? result.barsProcessed,
        firstTime: result.backtest?.firstTime ?? null,
        lastTime: result.backtest?.lastTime ?? null,
        result
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      setBacktestState((prev) => ({ ...prev, running: false, result: { ok: false, error: error.message } }));
    } finally {
      if (testController.current === controller) testController.current = null;
    }
  }, [activeScriptId, pineScripts, pineContext, pineSettings, instrument, backtestState.scope, goldSlippage]);

  const createPineScript = useCallback(() => {
    const id = 'pine-' + crypto.randomUUID().slice(0, 8);
    const blank = {
      id,
      name: `My Script ${pineScripts.length + 1}`,
      code: `//@version=5\nindicator("My Custom Indicator", overlay=true)\nlen = input.int(20, "EMA Length", minval=2, maxval=500)\nemaVal = ta.ema(close, len)\nplot(emaVal, "EMA", color=#2962ff, linewidth=2)\n`,
      enabled: false,
      inputs: {},
      updatedAt: Date.now()
    };
    setPineScripts((old) => [blank, ...old]);
    selectScript(id);
    setDockTab('pine');
    go('studio');
  }, [pineScripts.length, selectScript]);

  const savePineScript = useCallback((id, patch) => {
    cancelBacktest();
    setPineScripts((old) => old.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)));
  }, [cancelBacktest]);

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
          cancelBacktest();
          setPineScripts((old) => {
            const next = old.filter((s) => s.id !== id);
            if (activeScriptId === id) setActiveScriptId(next[0]?.id || '');
            return next;
          });
          setConfirmModal(null);
        }
      });
    },
    [pineScripts, activeScriptId, cancelBacktest]
  );

  const usePineTemplate = useCallback((tpl, { addToChart = true, openEditor = false } = {}) => {
    const existing = pineScripts.find((s) => s.id === tpl.id);
    cancelBacktest();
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
      go('studio');
    }
  }, [pineScripts, cancelBacktest]);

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

  const onReady = useCallback((api) => { chartApi.current = api; }, []);
  useEffect(() => {
    const jump = jumpTime.current;
    if (!jump || page !== 'chart') return;
    if (jump.context !== dataContext) { jumpTime.current = null; return; }
    if (!bars.length) return;
    if (bars[0].time > jump.time && !jump.loading) {
      jump.loading = true;
      loadAllHistory(frame).then((history) => {
        if (jumpTime.current !== jump || history.length && history[0].time <= jump.time) return;
        jumpTime.current = null;
        setNotice('The selected trade is outside the available chart history.');
      });
      return;
    }
    if (bars[0].time > jump.time) return;
    const raf = requestAnimationFrame(() => {
      if (jumpTime.current !== jump) return;
      chartApi.current?.scrollToTime?.(jump.time);
      jumpTime.current = null;
    });
    return () => cancelAnimationFrame(raf);
  }, [page, bars, dataContext, frame, loadAllHistory]);

  const exportPng = useCallback(() => {
    const img = chartApi.current?.screenshot?.();
    if (img) {
      const a = document.createElement('a');
      a.download = `${marketContextRef.current.symbol}-${currentFrame.current}.png`;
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
    saveFile(marketContextRef.current.symbol + '-' + frame + '.csv', csv, 'text/csv');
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
    go('alerts');
    setTimeout(() => alertInputRef.current?.focus(), 60);
  }, [go]);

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
    if (page !== 'settings' || category !== 'connection') return;
    let stop = false;
    const refresh = () => {
      fetch('/api/status', { cache: 'no-store' }).then((r) => r.json()).then((d) => {
        if (!stop) setStatus((old) => ({ ...old, ...d }));
      }).catch(() => { if (!stop) setNotice('Could not load storage details.'); });
      if (!isMT5) fetch('/api/history?group=' + histGroup + '&aggregation=' + histAgg)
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
  }, [page, category, isMT5, histGroup, histAgg]);

  const startReplay = () => {
    if (bars.length < 2) return;
    setReplay({ scope: `${paneIndex}:${instrument}`, bars: [...bars], index: Math.max(0, bars.length - 101) });
    setTool('cursor');
    setSelectedIds([]);
    if (tab === 'Draw') setTab(isMT5 ? 'Watchlist' : 'Market');
    setPlaying(false);
    setHover(null);
  };
  const stopReplay = () => {
    setReplay(null);
    setPlaying(false);
    setHover(null);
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
    if (page !== 'chart' || !workspaceReady || (isMT5 && !deskReady)) return;
    const fn = (e) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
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
      const mt5 = marketContextRef.current.isMT5;
      if (e.key === ',' || !mt5 && /^[0-9]$/.test(e.key)) {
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

      if (mt5 && /^[\p{L}\p{N}]$/u.test(e.key) && !modalRef.current && quickFrameRef.current === null) {
        e.preventDefault();
        setTopMenu('');
        setSearch({ initial: e.key });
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
  }, [page, workspaceReady, deskReady, isMT5, jumpToLatest, cycleMagnet, openQuickAlert, exportPng, setDrawings]);

  const importWorkspace = async (e) => {
    try {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2e6) throw Error('Workspace file too large');
      const x = JSON.parse(await file.text());
      const complete = x?.format === 'aurum-workspace-v1';
      if (complete && x.source !== workspaceKey) throw Error('The file belongs to another market source.');
      const parsed = parseWorkspace(complete ? x.workspace : x);
      if (parsed.parseError || !Array.isArray(parsed.data.drawings) || parsed.droppedDrawings > 0) throw Error('Invalid workspace or drawings. No changes made.');
      if (complete && isMT5 && (!x.desk?.panes?.length || !x.desk?.lists?.length)) throw Error('This file has no valid chart layout or watchlists.');
      const migrated = normalizeToTvDrawings(parsed.data.drawings, account);
      if (migrated.dropped) throw Error('The file contains unsupported drawings.');
      setConfirmModal({
        title: complete ? 'Restore this workspace?' : 'Import this chart?',
        message: complete ? 'This replaces the current charts, lists, scripts, drawings, alerts and preferences.' :
          `This replaces the drawings for ${symbol} and imports any included settings, scripts and alerts.`,
        confirmLabel: 'Import',
        onConfirm: () => {
          setReplay(null);
          setSelectedIds([]);
          if (complete) {
            dispatchScoped({ action: { type: 'clearScopes' } });
            applyParsedWorkspace(parsed);
            if (isMT5) setDesk(readMarketWorkspace(x.desk));
          } else {
            const d = parsed.data;
            setDrawings(migrated.drawings);
            if (d.frame) setFrame(d.frame);
            if (d.kind) setKind(d.kind);
            if (d.sessionRanges) setSessionRanges(d.sessionRanges);
            if (d.indicators) setIndicators(d.indicators);
            if (d.alerts) setAlerts(d.alerts);
            if (d.pineScripts?.length) {
              cancelBacktest();
              setPineScripts(d.pineScripts);
              setActiveScriptId(d.pineScripts[0]?.id || '');
            }
          }
          setConfirmModal(null);
          setNotice('Workspace imported');
        }
      });
    } catch (e) {
      setNotice(e.message);
    } finally {
      e.target.value = '';
    }
  };

  const hintText = toolHint(tool);
  const selectedFrameOnly = selectedDrawing ? visibilityToFrameOnly(selectedDrawing.visibility, frame) : null;
  const sellPrice = quote?.bid;
  const buyPrice = quote?.ask;
  const spreadText = Number.isFinite(quote?.spread)
    ? quote.spread.toFixed(digits)
    : Number.isFinite(buyPrice) && Number.isFinite(sellPrice)
      ? Math.max(0, buyPrice - sellPrice).toFixed(digits)
      : '—';

  const chooseInstrument = (item) => {
    setDesk((current) => updatePane(current, 'instrument', item.id === status.primaryInstrument ? null : item));
    setAlertPrice('');
    setMobilePanel(false);
  };
  const pin = (item, force) => {
    if (!pinned.has(item.id) && watchlist?.groups.length && watchlist.groups.every((group) => group.items.length >= 250)) {
      setNotice('This watchlist is full. Create another group or list in Markets.');
      return;
    }
    setDesk((current) => pinInstrument(current, item, force));
  };
  const activatePane = (index) => {
    if (index === paneIndex) return;
    setReplay(null);
    setPlaying(false);
    setDesk((current) => ({ ...current, active: index }));
  };
  const layout = isMT5 ? desk.layout : 'single';
  const linkedCrosshair = desk.sync.crosshair ? crosshair : null;
  const chartCrosshair = (index, time) => setCrosshair((current) => current?.index === index && current?.time === time ? current : { index, time });
  const tradeClick = (side) => {
    if (trade.canOpen && fresh && quoteIsFresh(quote, Date.now()) && quote?.bid > 0 && quote?.ask >= quote.bid && !replay && !trade.busy) {
      trade.submit('open', { side });
    } else {
      setTradeSide(side);
      go('trade');
    }
  };
  const watch = { desk, setDesk, quotes: quoteBatch, onVisible: setWatchIds,
    onSearch: () => setSearch({ initial: '', pinOnly: true }), selectedId: instrumentId, now };
  const onSearch = () => setSearch({ initial: '' });
  const onChart = () => go('chart');
  const chooseChart = (item) => { chooseInstrument(item); onChart(); };
  const toggleTools = () => {
    if (drawToolsOpen) setTool('cursor');
    setDrawToolsOpen(!drawToolsOpen);
  };
  const shortcuts = (
              <div className="shortcut-groups">
                {isMT5 && <p>Type a symbol to search. Use comma for quick timeframe entry.</p>}
                {SHORTCUT_GROUPS.map(([title, rows]) => (
                  <div key={title} className="shortcut-group">
                    <div className="sectionlabel">{title}</div>
                    <div className="shortcut-list">
                      {rows.filter(([k]) => !isMT5 || !['L / S / B / R / T / C', 'M'].includes(k)).map(([k, v]) => (
                        <div key={k}>
                          <span>{v}</span><kbd>{isMT5 ? ({ 'Alt + R / F': 'Alt + R', 'Alt + G / G': 'Alt + G', '0–9 or ,': ',' }[k] || k) : k}</kbd>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
  );
  const data = page === 'settings' && category === 'connection' && (
    <div className="connection-info">
      <p className="page-note">{isMT5 ? 'Open MetaTrader 5 and sign in to your demo account to receive broker prices. Trading permissions are shown on the Demo trading page.' : 'Market data is provided by the Gold API.'}</p>
      <div className="data-row"><span>Local server</span><b>{connected ? 'Connected' : 'Reconnecting'}</b></div>
      <div className="data-row"><span>{sourceLabel}</span><b>{isMT5 && !status.connected ? 'Disconnected' : fresh ? 'Live' : 'Waiting for quotes'}</b></div>
      <div className="data-row"><span>Last quote for {symbol}</span><b>{dt(quote?.time, zone)}</b></div>
      {(status.error || err || quote?.error) && <p className="page-note">{status.error || err || quote?.error}</p>}
      <div className="data-row"><span>Loaded candles</span><b>{displayBars.length.toLocaleString()}</b></div>
      {isMT5 && <div className="data-row"><span>History</span><b>{!status.historyConnected ? 'Connecting' : status.loading ? 'Updating' : 'Connected'}</b></div>}
      {status.historyBridgeError && <p className="page-note">{status.historyBridgeError}</p>}
      {age < -5 && <p>Broker timestamps are ahead of UTC. Check the broker time offset.</p>}
      <button className="action" onClick={() => load(frame, 'initial')}>Refresh candles</button>
      <details><summary>Local database</summary>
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
      </details>
      <details><summary>Browser cache</summary>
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
                      {allHistoryLoading ? 'Loading…' : `Load saved ${frame}`}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await clearBarCache();
                        setCacheStats([]);
                        setNotice('Cleared browser bar cache.');
                      }}
                    >
                      Clear browser cache
                    </button>
                  </div>
      </details>
      {!isMT5 && <details><summary>Gold history</summary>
                  <div className="data-row">
                    <span>Gold API reference</span>
                    <b>{money(status.goldReference?.price)}</b>
                  </div>
                  <div className="data-row">
                    <span>History key</span>
                    <b>{status.keyConfigured ? 'Configured' : 'Missing'}</b>
                  </div>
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
      </details>}
    </div>
  );
  const prefs = { theme, setTheme, zone, setZone, magnet, setMagnet, isMT5, grid, setGrid, logScale, setLogScale, invertScale, setInvertScale,
    showDrawings, setShowDrawings, showFavBar, setShowFavBar, stayInDrawingMode, setStayInDrawingMode, lockAllDrawings, setLockAllDrawings,
    showIndicators, setShowIndicators, tvShortcutsOnly, setTvShortcutsOnly, drawToolsOpen, setDrawToolsOpen, reduceMotion, setReduceMotion, panel,
    setPanel: (value) => { setPanel(value); setTab('Watchlist'); } };
  const prefsReady = workspaceReady && (!isMT5 || deskReady);
  useDesktopSession(prefsReady);
  const canPlan = !isMT5 || (!instrument && symbol === 'XAUUSD' && status.contractSize > 0);
  const activeLabel = chosen?.description || (symbol === 'XAUUSD' ? 'Gold / US Dollar' : symbol);
  const openMenuItem = (action) => () => { setTopMenu(''); action(); };
  const pickFrame = (value) => { setFrame(value); setModal(''); };
  const kindItems = CHART_STYLE_SECTIONS.flatMap((group) => group.items);
  const pageUnavailable = !isMT5 && ['trade', 'markets'].includes(page);
  const [propArmed, setPropArmed] = useState(false);
  useEffect(() => {
    let active = true;
    const check = () => {
      fetch('/api/prop-firm', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.accounts) {
            setPropArmed(d.accounts.some((a) => a.status === 'active' && a.autoEnabled && a.strategy !== 'manual'));
          }
        })
        .catch(() => {});
    };
    check();
    const id = setInterval(check, 15000);
    return () => { active = false; clearInterval(id); };
  }, [page]);
  return (
    <div className={`terminal aurum ${theme}${reduceMotion ? ' reduce-motion' : ''}`}>
      <Navigation {...{ page, go, theme, setTheme, isMT5, fresh, replay, propArmed }} connected={connected && (!isMT5 || status.connected)} armed={trade.armed} onStatus={() => openSettings('connection')} />
      {!prefsReady && <div className="sync-banner" role="status">
        {retryingSettings ? 'Could not read your settings. Retrying…' : deskState === 'Retrying watchlists' ? 'Could not read watchlists. Retrying…' : 'Opening your workspace…'}
      </div>}
      {prefsReady && /only|failed/.test(syncState) && <div className="sync-banner" role="status">{syncState}. Retrying…</div>}
      {page === 'chart' && <main className="chart-page" aria-label="Chart" inert={!prefsReady}>
        <header className="chart-tools" ref={topbarRef}>
          <button type="button" aria-label="Symbol search" title="Type to search symbols" className="symbol-pick" disabled={!isMT5} onClick={onSearch}><Search size={18} /><strong>{symbol}</strong></button>
          <span className="bar-divider" />
          <div className="intervals">
            {favorites.map((f) => <button key={f} type="button" aria-pressed={frame === f} onClick={() => pickFrame(f)}>{f}</button>)}
          </div>
          <button className="select-frame" type="button" aria-label="All timeframes" onClick={() => setModal('frames')} title="Timeframes and favorites">
            <b className={favorites.includes(frame) ? 'current-interval' : ''}>{frame}</b><ChevronDown size={16} />
          </button>
          <span className="bar-divider" />
          <button className="style-picker" aria-label={'Chart style ' + kind} title={kind} onClick={() => setModal('style')}><ChartKindIcon kind={kind} size={20}/><ChevronDown size={14} /></button>
          <button aria-label="Indicators" title="Indicators (/)" onClick={() => setModal('indicators')}><ChartNoAxesCombined size={19} /><span className="tool-name">Indicators</span></button>
          {isMT5 && isGoldUsd(symbol) && (
            <div className="gold-champ-toolbar-wrap">
              <button
                type="button"
                className={'gold-champ-btn' + ((hasChampionMulti || hasQuadM5 || hasChampionFusion) && showIndicators ? ' active' : '')}
                aria-label="XAU 2026 Champion Strategies"
                aria-expanded={topMenu === 'champion'}
                title="Champion #1 (Multi-TF), Option #2 (M5 Quad), & Strategy #3 (Fusion Elite 3T $4BE)"
                onClick={() => setTopMenu(topMenu === 'champion' ? '' : 'champion')}
              >
                <Trophy size={16} />
                <span className="gold-champ-label">
                  {hasChampionFusion && !hasChampionMulti && !hasQuadM5 ? 'Fusion #3'
                    : hasChampionMulti && hasQuadM5 ? 'MTF + M5'
                    : hasChampionMulti ? 'Champion #1'
                    : hasQuadM5 ? 'M5 Quad'
                    : hasShiftScalp ? 'Shift-Scalp'
                    : hasApex6r ? 'Apex 6R'
                    : hasSprint30 ? 'Sprint-30'
                    : hasChampionFusion ? 'Fusion #3+' : 'Champion'}
                </span>
                <ChevronDown size={14} />
              </button>
              {topMenu === 'champion' && (
                <div className="gold-champ-menu" role="menu" aria-label="Champion Strategy Selector">
                  <div className="gold-champ-menu-head">
                    <strong>XAUUSD 2026 Certified Strategies</strong>
                    <span>Auto-runs on optimal research timeframes even on 1m or 5m charts</span>
                  </div>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasChampionMulti && showIndicators}
                    className={'gold-champ-opt is-multi' + (hasChampionMulti && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('multi')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>1. Champion #1 · Multi-TF</b>
                      <span className="gold-champ-badges">
                        {hasChampionMulti && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-gold">RECOMMENDED</em>
                      </span>
                    </div>
                    <small>CHAMP_C4_Quad_Online20D_RR22_BE13 · M1/M5 + H1/H4/D1 · 1:2.2 RR · BE @ +1.3R · 4% Cap</small>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasQuadM5 && showIndicators}
                    className={'gold-champ-opt is-m5' + (hasQuadM5 && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('m5')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>2. Quad Fusion · M5</b>
                      <span className="gold-champ-badges">
                        {hasQuadM5 && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-cyan">BEST SINGLE TF</em>
                      </span>
                    </div>
                    <small>4 orthogonal M5 engines + H1/H4/D1 Online-20D · 1:2.2 RR · BE @ +1.3R · 4% Cap</small>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasChampionFusion && showIndicators}
                    className={'gold-champ-opt is-fusion' + (hasChampionFusion && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('fusion')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>3. Champion Fusion #3 · 3T $4BE</b>
                      <span className="gold-champ-badges">
                        {hasChampionFusion && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-violet">PROP ELITE</em>
                      </span>
                    </div>
                    <small>MTF + M5 Combined · Max 3T/day · +$4 BE → Entry+$0.20 · H4 Strict · Skip 08–11 UTC &amp; Fri PM · 1:2.5 RR · 71% WR · 7.7% DD</small>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasSprint30 && showIndicators}
                    className={'gold-champ-opt is-sprint30' + (hasSprint30 && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('sprint30')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>4. Sprint-30 · Prop Turbo</b>
                      <span className="gold-champ-badges">
                        {hasSprint30 && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-gold">SUB-30D PAYOUT</em>
                      </span>
                    </div>
                    <small>Pass S1+S2 in ~10d + Bi-Weekly Payouts · Auto-Fit 2.0%/1.35% Risk · +$4 BE + Funded Ladder · 0% Breach (Colab GPU)</small>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasApex6r && showIndicators}
                    className={'gold-champ-opt is-apex6r' + (hasApex6r && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('apex6r')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>5. Apex 6R · R-Ladder (#1 High-RR)</b>
                      <span className="gold-champ-badges">
                        {hasApex6r && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-violet">3-YR PF 1.43</em>
                      </span>
                    </div>
                    <small>5 Engines (PB+Vol+LonPD+PDHL+M15_FVG) · H1=H4=D1 · Conf&gt;=2 · Body&gt;=45% · 2.3x ATR SL · 1:6.0 RR 4-Stage Ladder</small>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={hasShiftScalp && showIndicators}
                    className={'gold-champ-opt is-shift-scalp' + (hasShiftScalp && showIndicators ? ' selected' : '')}
                    onClick={() => applyChampionOption('shift-scalp')}
                  >
                    <div className="gold-champ-opt-top">
                      <b>6. Dynamic Shift-Scalper (#6 · Best Balance)</b>
                      <span className="gold-champ-badges">
                        {hasShiftScalp && showIndicators && <em className="badge-on">ON CHART</em>}
                        <em className="badge-cyan">61% WR / 8R DD</em>
                      </span>
                    </div>
                    <small>VWAP Flip + Climax Wick + RSI3 Snapback · 10/12 Green Blind 2026 · 3-Yr PF 1.49 · 120m Hold · 3m/10m Cool</small>
                  </button>
                  <div className="gold-champ-alert-bar" aria-label="Trade setup sound and desktop alerts">
                    <button
                      type="button"
                      className={championAlertPrefs.sound ? 'is-on' : ''}
                      aria-pressed={championAlertPrefs.sound}
                      title="Play ascending/descending chime when a live trade setup confirms"
                      onClick={() => updateChampionAlertPrefs({ sound: !championAlertPrefs.sound })}
                    >
                      {championAlertPrefs.sound ? <Volume2 size={13} /> : <VolumeX size={13} />}
                      Sound {championAlertPrefs.sound ? 'ON' : 'Off'}
                    </button>
                    <button
                      type="button"
                      className={championAlertPrefs.desktop && desktopNotifPerm === 'granted' ? 'is-on' : ''}
                      aria-pressed={championAlertPrefs.desktop && desktopNotifPerm === 'granted'}
                      title={desktopNotifPerm === 'denied' ? 'Notifications blocked in browser settings' : 'Show Windows desktop alert even when in MT5'}
                      onClick={async () => {
                        if (championAlertPrefs.desktop) {
                          updateChampionAlertPrefs({ desktop: false });
                        } else {
                          const perm = await requestDesktopPermission();
                          setDesktopNotifPerm(perm);
                          if (perm === 'granted') updateChampionAlertPrefs({ desktop: true });
                        }
                      }}
                    >
                      {championAlertPrefs.desktop && desktopNotifPerm === 'granted' ? <Bell size={13} /> : <BellOff size={13} />}
                      Desktop {desktopNotifPerm === 'denied' ? 'Blocked' : championAlertPrefs.desktop && desktopNotifPerm === 'granted' ? 'ON' : 'Off'}
                    </button>
                    <button
                      type="button"
                      className="is-test"
                      title="Play test sound chime & preview live setup alert card"
                      onClick={() => {
                        setTopMenu('');
                        triggerTestChampionAlert({
                          mode: hasChampionFusion && !hasChampionMulti && !hasQuadM5 ? 'fusion' : hasQuadM5 && !hasChampionMulti ? 'm5' : 'multi',
                          side: 1,
                          refPrice: chartPrice || displayBars.at(-1)?.close || 3610,
                          digits
                        });
                      }}
                    >
                      Test
                    </button>
                  </div>
                  <div className="gold-champ-menu-foot">
                    <button
                      type="button"
                      aria-pressed={hasChampionMulti && hasQuadM5 && showIndicators}
                      onClick={() => applyChampionOption('both')}
                    >
                      Show #1+#2
                    </button>
                    <button
                      type="button"
                      disabled={!hasChampionMulti && !hasQuadM5 && !hasChampionFusion && !hasSprint30 && !hasApex6r && !hasShiftScalp}
                      onClick={() => applyChampionOption('off')}
                    >
                      Hide
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTopMenu('');
                        selectGoldStrategy(hasShiftScalp && !hasChampionMulti && !hasQuadM5 ? 'champion-shift-scalp' : hasApex6r && !hasChampionMulti && !hasQuadM5 ? 'champion-apex6r' : hasSprint30 && !hasChampionMulti && !hasQuadM5 ? 'champion-sprint30' : hasChampionFusion && !hasChampionMulti && !hasQuadM5 ? 'champion-fusion' : hasQuadM5 && !hasChampionMulti ? 'quad-m5' : 'champion-multi');
                        setDockTab('tester');
                        go('studio');
                      }}
                    >
                      Strategy Tester
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="session-controls">
            <button type="button" className="session-toggle" aria-label="Session ranges" title="Show or hide trading session ranges"
              aria-pressed={sessionSupported && sessionsVisible} onClick={toggleSessions}><Clock3 size={18}/><span className="session-name">Sessions</span></button>
            <button type="button" className="session-edit" aria-label="Session settings" title="Session hours and prices"
              onClick={() => setModal('sessions')}><ChevronDown size={15}/></button>
          </div>
          {isMT5&&<button className="flow-open" aria-label="Order flow" title="Order flow · Profiles, delta and zones" aria-pressed={showIndicators&&activeFlow(flowConfig)} onClick={()=>openFlow()}><ChartNoAxesColumn size={19}/><span className="flow-name">Order flow</span></button>}
          <button aria-label="Drawing tools" title="Drawing tools" aria-pressed={drawToolsOpen} onClick={toggleTools}><PencilRuler size={18} /><span className="tool-name">Draw</span></button>
          <button className="quick-replay" title="Bar replay" aria-pressed={!!replay} disabled={bars.length < 2 && !replay} onClick={replay ? stopReplay : startReplay}><History size={18} />Replay</button>
          {isMT5 && <BotButton data={bot.data} onClick={() => setModal('zone-bot')} />}
          <div className="toolbar-spacer" />
          {isMT5 && <button aria-label="Chart layout" title="Chart layout" onClick={() => setModal('layout')}><Grid2X2 size={19} /><span className="layout-text">Layout</span></button>}
          {isMT5 && <button className="watch-toggle" aria-label="Watchlist" title="Watchlist" aria-pressed={showPanel && tab === 'Watchlist'} onClick={() => showPanel && tab === 'Watchlist' ? closePanel() : openPanel('Watchlist')}><List size={21} /><span className="layout-text">Watchlist</span></button>}
          <div className="more-anchor">
            <button aria-label="More chart actions" aria-expanded={topMenu === 'more'} onClick={() => setTopMenu(topMenu === 'more' ? '' : 'more')}><Ellipsis size={21} /></button>
            {topMenu === 'more' && <div className="more-menu" aria-label="Chart actions">
              {isMT5 && <BotButton menu data={bot.data} onClick={openMenuItem(() => setModal('zone-bot'))} />}
              <button className="menu-sessions" onClick={openMenuItem(() => setModal('sessions'))}><Clock3/>Session ranges</button>
              <button onClick={openMenuItem(() => openQuickAlert())} disabled={!!replay}><BellPlus />Create price alert</button>
              <button className="menu-replay" onClick={openMenuItem(replay ? stopReplay : startReplay)} disabled={bars.length < 2 && !replay}><History />{replay ? 'Exit replay' : 'Bar replay'}</button>
              <button onClick={openMenuItem(() => openPanel('Draw'))} disabled={!!replay}><Layers />Manage drawings</button>
              <button onClick={openMenuItem(() => openPanel('Market'))}><ChartNoAxesCombined />{canPlan ? 'Price & position planner' : 'Price details'}</button>
              <button onClick={openMenuItem(() => setModal('style'))} className="menu-style"><ChartNoAxesCombined />Chart style</button>
              <button onClick={openMenuItem(exportPng)} disabled={!displayBars.length}><Download />Save chart image</button>
              <button onClick={openMenuItem(exportCsv)} disabled={!displayBars.length}><Download />Export candles as CSV</button>
              <button onClick={openMenuItem(() => openSettings('chart'))}><SlidersHorizontal />Chart settings</button>
              <button onClick={openMenuItem(() => setModal('shortcuts'))}>Keyboard shortcuts<kbd>?</kbd></button>
            </div>}
          </div>
        </header>
      <div className="workspace">
        {drawToolsOpen && <DrawingToolbar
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
            if(isMT5)applyFlow(flowSettings());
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
                if(isMT5)applyFlow(flowSettings());
                setPineScripts((old) => old.map((s) => ({ ...s, enabled: false })));
                setConfirmModal(null);
              }
            });
          }}
        />}

        <section className="chart-area">
          <div className={`aurum-chart-grid ${layout}`}>
          <div className={'chartwrap aurum-active-pane' + (layout !== 'single' ? ' framed' : '')} style={{ order: paneIndex }}>
            <div className="tv-chart-legend">
              <div className="tv-legend-row">
                {symbol === 'XAUUSD' && <GoldCoinMark size={21} />}
                <span className="tv-legend-title"><b title={activeLabel}>{layout === 'single' ? activeLabel : symbol}</b><span className="tv-legend-meta"> · {frame}</span></span>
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
              {layout === 'single' && isMT5 && !replay && <div className={'quote-actions' + (!fresh ? ' last-quotes' : '')} title={!fresh ? 'Last available bid and ask. Open demo setup to check availability.' : undefined}>
                <button className="sell-price" disabled={trade.busy} onClick={() => tradeClick('sell')}>{fresh ? 'Sell' : 'Last bid'} <b>{moneyComma(sellPrice, digits)}</b></button>
                <button className="buy-price" disabled={trade.busy} onClick={() => tradeClick('buy')}>{fresh ? 'Buy' : 'Last ask'} <b>{moneyComma(buyPrice, digits)}</b></button>
                <button className="demo-jump" onClick={() => go('trade')}>{trade.armed ? 'Demo armed' : 'Demo setup'}</button>
              </div>}
              {isMT5 && !replay && trade.result && <button className="aurum-demo-result" onClick={() => go('trade')} role="status">{trade.result.message}</button>}
              {/* Active indicator & Pine script legend chips */}
              {legendExpanded && showIndicators && (indicators.length > 0 || enabledPineScripts.length > 0) && (
                <div className="tv-indicator-list">
                  {indicators.map((i) => (
                    <span key={i.id} className="tv-ind-row">
                      <span>
                        {i.id === GOLD_CHAMPION_INDICATOR ? GOLD_CHAMPION_NAME
                          : i.id === GOLD_QUAD_M5_INDICATOR ? GOLD_QUAD_M5_NAME
                          : i.id === GOLD_FUSION_INDICATOR ? GOLD_FUSION_NAME
                          : i.id === GOLD_SPRINT30_INDICATOR ? GOLD_SPRINT30_NAME
                          : i.id === GOLD_APEX6R_INDICATOR ? GOLD_APEX6R_NAME
                          : i.id === GOLD_SHIFTSCALP_INDICATOR ? GOLD_SHIFTSCALP_NAME
                          : i.id === GOLD_SESSION_INDICATOR ? GOLD_SESSION_NAME
                          : i.id === GOLD_LIQUIDITY_INDICATOR ? GOLD_LIQUIDITY_NAME
                          : i.id} {i.period || ''}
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
                        {res?.error && <em className="down" title={res.error}>{res.error}</em>}
                        <button
                          type="button"
                          title={`Edit ${s.name} in Pine Editor`}
                          aria-label={`Edit ${s.name}`}
                          onClick={() => {
                            selectScript(s.id);
                            setDockTab('pine');
                            go('studio');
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

              {(indicators.length > 0 || enabledPineScripts.length > 0) && (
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
              key={`active:${paneIndex}:${instrument || (isMT5 ? 'primary' : 'gold')}`}
              orderFlow={isMT5&&deskReady?{config:pane.flow,instrument:instrumentId,symbol,focus:flowFocus,notice:setNotice,olderAvailable:hasMore[frame],
                edit:()=>openFlow(),clear:()=>applyFlow(flowSettings()),alert:replay?null:openQuickAlert}:null}
              bars={displayBars}
              zoneBot={!replay && !detached ? bot.forPane(chosen?.id, symbol) : null}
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
              sessionRanges={sessionRanges} clockId={clockId}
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
                openPanel('Draw');
              }}
              onCreateAlert={openQuickAlert}
              onReachLeftEdge={handleReachLeftEdge}
              onZoomChange={setIsZoomed}
              onOpenTester={() => {
                setDockTab('tester');
                go('studio');
              }}
              quoteCurrency={currency} priceDigits={digits}
              stale={!replay && !fresh}
              viewportKey={`${pane.slot ?? paneIndex}:${instrument || (isMT5 ? 'primary' : 'gold')}:${frame}${replay ? ':replay' : ''}`}
              linkedTime={linkedCrosshair && linkedCrosshair.index !== paneIndex ? linkedCrosshair.time : undefined}
              onCrosshair={desk.sync.crosshair ? (time) => chartCrosshair(paneIndex, time) : undefined}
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
                        : `Keep MetaTrader 5 open to stream ${symbol} history and live quotes.`
                      : 'Live samples will appear as quotes arrive.')}
                </p>
                <button type="button" onClick={() => load(frame, 'initial')}>
                  Retry feed
                </button>
              </div>
            )}

            {tool !== 'cursor' && hintText && <div className="toolhint">{hintText}</div>}
          </div>
          {isMT5 && desk.panes.slice(0, panelCount[layout]).map((item, index) => index === paneIndex ? null : (
            <PreviewPane key={index} index={index} pane={item} fallbackFrame={legacyFrame} fallbackKind={legacyKind}
              zoneBot={replay ? null : bot.forPane(item.instrument?.id, item.instrument?.symbol || status.symbol || 'XAUUSD')}
              symbol={item.instrument?.symbol || status.symbol || 'XAUUSD'} quote={quoteBatch[item.instrument?.id || status.primaryInstrument]}
              drawings={drawingScopes[item.instrument?.id || 'primary']?.present} showDrawings={showDrawings}
              indicators={item.indicators ?? legacyIndicators} showIndicators={showIndicators}
              sessionRanges={sessionRanges} clockId={clockId}
              zone={zone} theme={theme} grid={grid} logScale={logScale} invertScale={invertScale} onActivate={() => activatePane(index)}
              linkedTime={linkedCrosshair && linkedCrosshair.index !== index ? linkedCrosshair.time : undefined}
              onCrosshair={desk.sync.crosshair ? (time) => chartCrosshair(index, time) : undefined} />
          ))}
          </div>

          {replay && (
            <Replay bars={replay.bars} index={replay.index} {...{ playing, setPlaying, speed, setSpeed }} zone={zone} clockId={clockId} setIndex={setReplayIndex} onClose={stopReplay} />
          )}
          <footer className="chart-footer">
            <button onClick={jumpToLatest} disabled={!!replay} title="Go to latest candle (Alt+G)" className={detached ? 'text-link' : ''}><ChevronsRight size={17}/>Latest</button>
            <button onClick={() => setResetKey((v) => v + 1)} title="Reset view (Alt+R)"><RotateCcw size={15}/>Reset view</button>
            <button className="older-link" disabled={!bars.length || olderLoading || !!replay || hasMore[frame] === false}
              onClick={() => load(frame, 'older', lastBars.current[0]?.time, { force: true })}>{olderLoading ? 'Loading…' : 'Load older'}</button>
            {drawToolsOpen && <><button className="undo" title="Undo" disabled={!drawingState.past.length || !!replay} onClick={() => dispatchDraw({ type: 'undo' })}><Undo2 size={17}/></button>
            <button className="undo" title="Redo" disabled={!drawingState.future.length || !!replay} onClick={() => dispatchDraw({ type: 'redo' })}><Redo2 size={17}/></button></>}
            <div className="toolbar-spacer" />
            {(err || quote?.error) && <button className="chart-error" title={err || quote?.error} onClick={() => openSettings('connection')}>Check feed</button>}
            <label className="aurum-clock"><span>{clockFmt(now, zone)}</span>{zoneShort(now, zone)}<ChevronDown size={14} /><ZonePicker zone={zone} setZone={setZone} /></label>
          </footer>
        </section>

        {showPanel && <>
          {mobile && <button className="drawer-scrim" aria-label="Dismiss panel" onClick={closePanel} />}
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
                {({ Market: canPlan ? 'Price & planner' : 'Price details', Draw: 'Drawings' })[tab] || tab}
              </strong>
              <button type="button" className="tv-icon-btn" title="Close panel" aria-label="Close panel" onClick={closePanel}>
                <TvIcon name="close" size={16} />
              </button>
            </div>
            <div className="sidebody">
              {tab === 'Watchlist' && isMT5 && <>
                <Watchlist {...watch} compact onChoose={chooseInstrument} onManage={() => go('markets')} />
                <div className="quote-summary">
                  <div><strong>{symbol}</strong><span>{replay ? 'Replay' : fresh ? 'Live' : 'Last price'}</span></div>
                  <b>{moneyComma(chartPrice, digits)} <small>{currency}</small></b>
                  <span>{dt(replay ? replayCutoff : quote?.time ?? displayBars.at(-1)?.time, zone)}</span>
                  <button className="text-link" onClick={() => openPanel('Market')}>{canPlan ? 'Price details & planner' : 'Price details'}</button>
                </div>
              </>}
              {tab === 'Market' && (
                <>
                  <div className="sectionlabel">
                    {isMT5 ? 'Broker price' : 'Spot gold'} <span>{symbol}</span>
                  </div>
                  <div className="bigprice">
                    {moneyComma(chartPrice, digits)} <small>{currency}</small>
                  </div>
                  <p className="sub">{replay ? 'Historical replay' : fresh ? 'Connected' : 'Waiting for tick'}</p>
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
                  {canPlan ? <>
                  <div className="sectionlabel">Position planner</div>
                  <label>
                    Planning balance (USD)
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
                  </> : null}
                  {isMT5 && <button type="button" className="action" onClick={() => go('trade')}>Demo trading</button>}
                </>
              )}
              {tab === 'Draw' && (
                <>
                  <div className="sectionlabel">
                    Objects <span>{visibleDrawings.length}</span>
                  </div>
                  {visibleDrawings.length === 0 && <p className="sub">Choose a drawing tool or use Alt+T for a trend line and Alt+H for a horizontal line.</p>}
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
                          {canPlan && ['long-position', 'short-position'].includes(selectedDrawing.kind) ? (i === 0 ? 'Entry' : 'End time') : `Point ${i + 1}`}
                          {!(i === 1 && ['long-position', 'short-position'].includes(selectedDrawing.kind)) && (
                            <input
                              type="number"
                              step={10 ** -digits}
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
                              step={10 ** -digits}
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
                              step={10 ** -digits}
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
                              step={10 ** -digits}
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
            </div>
          </aside>
        </>}
        </div>
      </main>}
      {page === 'prop' && <PropFirmPage
        theme={theme}
        zone={zone}
        grid={grid}
        clockId={clockId}
        digits={status.digits ?? 2}
        currency={status.currency || 'USD'}
        primaryQuote={primaryQuote}
        isMT5={isMT5}
        fresh={fresh}
        now={now}
        onOpenChart={onChart}
        onNotice={setNotice}
        onArmedChange={setPropArmed}
      />}
      {page !== 'chart' && page !== 'studio' && page !== 'prop' && <main className="page-scroll" key={page} inert={!prefsReady}>
        <div className="page-body">
          {pageUnavailable && <PageTitle title="MT5 is required" description="The current source supplies gold prices only. Switch to MT5 to browse broker symbols and place demo trades."><button className="action" onClick={onChart}>Back to chart</button></PageTitle>}
          {page === 'markets' && isMT5 && <MarketsPage {...{ watch, pin, pinned }} onChoose={chooseChart} />}
          {page === 'trade' && isMT5 && <DemoTradePage key={instrumentId} {...{ trade, symbol, onSearch, onChart, replay, quote, digits }}
            side={tradeSide} instrument={instrumentId} onStopReplay={stopReplay} />}
          {page === 'alerts' && <AlertsPage {...{ symbol, digits, currency, isMT5, onSearch, alertPrice, direction, setDirection, setAlertPrice,
            alertInputRef, now, replay, zone }} scopes={alertScopes} quotes={alertQuotes} primary={status.symbol || 'XAUUSD'}
            onCreate={() => {
              setAlerts((items) => [...items, { id: crypto.randomUUID(), direction, price: Number(alertPrice), symbol, digits }]);
              setAlertPrice('');
            }}
            onChange={({ scope, id }, rearm) => setAlertScopes((old) => ({ ...old, [scope]: rearm
              ? old[scope].map((item) => item.id === id ? { ...item, fired: null } : item)
              : old[scope].filter((item) => item.id !== id) }))} />}
          {page === 'settings' && <SettingsPage {...{ prefs, data, category, shortcuts, symbol }} select={setCategory} saveState={syncState}
            onExport={() => saveFile('tickspire-workspace.json', JSON.stringify({ format: 'aurum-workspace-v1', source: workspaceKey, workspace: payload, desk: isMT5 ? desk : null }), 'application/json')}
            onImport={() => fileInput.current?.click()} />}
        </div>
      </main>}
      <div className="studio-page" hidden={!dockOpen} inert={!prefsReady}>
        <PageTitle title="Studio" description={nativeTest ? `${goldStrategy(nativeTest).name} · MT5 XAUUSD · ${goldStrategy(nativeTest).champion === 'fusion' ? 'MTF + M5 · Max 3T/d · +$4 BE' : goldStrategy(nativeTest).champion === 'multi' ? 'M1/M5 + H1/H4/D1' : goldStrategy(nativeTest).champion === 'm5' ? 'M5 + H1/H4/D1' : 'M1'}` : `${symbol} · ${frame} · ${displayBars.length.toLocaleString()} candles`}>
          <button className="action" onClick={onChart}>View chart</button>
        </PageTitle>
        <div className="studio-content">
          <BottomDock
            open={dockOpen}
            tab={dockTab}
            onTabChange={setDockTab}
            priceDigits={digits} quoteCurrency={currency} onDeleteScript={deletePineScript}
            pineScripts={pineScripts}
            activeScriptId={activeScriptId}
            onSelectScript={selectScript}
            nativeStrategyId={nativeTest}
            onSelectGoldStrategy={selectGoldStrategy}
            goldAvailable={isMT5 && isGoldUsd(symbol)}
            onSaveScript={savePineScript}
            onCreateScript={createPineScript}
            onApplyTemplate={(tpl) => usePineTemplate(tpl, { addToChart: false, openEditor: true })}
            onToggleScriptEnabled={togglePineScript}
            onUpdateScriptInputs={(id, inputs) => savePineScript(id, { inputs })}
            activeResult={activePineResult}
            backtestState={nativeTest ? { ...backtestState, slippage: goldSlippage } : backtestState}
            chartFirstTime={displayBars[0]?.time ?? null}
            chartLastTime={displayBars.at(-1)?.time ?? null}
            chartBarsCount={displayBars.length}
            onUpdateBacktestConfig={(patch) => setBacktestState((prev) => {
              if (nativeTest && Object.hasOwn(patch, 'slippage')) return { ...prev, goldSlippage: patch.slippage, result: null };
              return { ...prev, ...patch, result: null };
            })}
            onRunBacktestAll={runBacktestAll}
            onCancelBacktest={cancelBacktest}
            onJumpToTime={(sec) => {
              const clock = goldHistoryClock(nativeTest && backtestState.result?.clock);
              jumpTime.current = { time: clock.toStored(sec), context: dataContext };
              stopReplay();
              onChart();
            }}
            frame={frame}
            zone={zone}
          />
        </div>
      </div>
      <input hidden ref={fileInput} type="file" accept="application/json,.json" onChange={importWorkspace} />
      <ChampionAlertStack
        zone={zone}
        onJump={(alert) => {
          if (!Number.isFinite(alert.entryTime)) return;
          const clock = goldHistoryClock(alert.clock || clockId);
          const target = clock.toStored(alert.entryTime);
          if (page === 'chart') {
            chartApi.current?.scrollToTime?.(target);
          } else {
            jumpTime.current = { time: target, context: dataContext };
            go('chart');
          }
        }}
      />
      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <TvIcon name="close" size={15} />
          </button>
        </div>
      )}
      {quickFrame !== null && <WorkspaceDialog title="Change timeframe" onClose={() => setQuickFrame(null)}>
        <form className="quick-entry" onSubmit={(e) => {
          e.preventDefault();
          const target = resolveQuickFrame(quickFrame);
          if (target) { pickFrame(target); setQuickFrame(null); }
        }}>
          <input autoFocus aria-label="Timeframe interval" placeholder="5, 15, 1h, 4h, 1D, 1W or 30s" value={quickFrame} onChange={(e) => setQuickFrame(e.target.value)} />
          <button className="action solid" disabled={!resolveQuickFrame(quickFrame)}>Apply {resolveQuickFrame(quickFrame)}</button>
        </form>
      </WorkspaceDialog>}
      {modal === 'sessions' && <SessionSettings settings={sessionRanges} onApply={applySessions} onClose={() => setModal('')}
        supported={sessionSupported} dark={theme === 'dark'} zone={zone}
        time={goldHistoryClock(clockId).toUtc(displayBars.at(-1)?.time ?? now / 1000)} />}
      {modal === 'frames' && <WorkspaceDialog title="Timeframes" onClose={() => setModal('')}>
        <p className="aurum-message">Star up to ten intervals for the chart toolbar.</p>
        <div className="choice-grid">{FRAMES.map((f) => <div key={f}>
          <button aria-pressed={f === frame} onClick={() => pickFrame(f)}>{f}</button>
          <button aria-label={favorites.includes(f) ? 'Unpin ' + f : 'Pin ' + f} aria-pressed={favorites.includes(f)}
            disabled={!favorites.includes(f) && favorites.length >= 10} onClick={() => setFavorites((prev) => prev.includes(f) ? prev.filter((v) => v !== f) : FRAMES.filter((v) => prev.includes(v) || v === f))}>
            <Star size={16} fill={favorites.includes(f) ? 'currentColor' : 'none'} /></button>
        </div>)}</div>
      </WorkspaceDialog>}
      {modal === 'style' && <WorkspaceDialog title="Chart style" onClose={() => setModal('')} wide>
        <div className="choice-grid chart-kinds">{kindItems.filter(({id})=>isMT5||!isProfileStyle(id)).sort((a, b) => Number(favKinds.includes(b.id)) - Number(favKinds.includes(a.id))).map(({ id }) => <div key={id}>
          <button aria-pressed={kind === id} onClick={() => { if(isProfileStyle(id))setShowIndicators(true); setKind(id); setModal(''); }}><ChartKindIcon kind={id} size={19} />{id==='Volume footprint'?'Quote footprint':id}</button>
          <button aria-label={favKinds.includes(id) ? 'Unstar ' + id : 'Star ' + id} aria-pressed={favKinds.includes(id)}
            disabled={!favKinds.includes(id) && favKinds.length >= 8} onClick={() => setFavKinds((prev) => prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id])}>
            <Star size={16} fill={favKinds.includes(id) ? 'currentColor' : 'none'}/></button>
        </div>)}</div>
      </WorkspaceDialog>}
      {modal==='flow'&&isMT5&&<FlowSettings config={flowConfig} initial={study} symbol={symbol}
        end={replayCutoff?Math.min(nextBucket(replayCutoff,frame),Math.floor(Date.now()/1000)):Math.floor(Date.now()/1000)}
        onClose={()=>setModal('')} onApply={applyFlow}/>}
      <IndicatorsModal
        onFlow={isMT5?openFlow:null}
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
          selectScript(id);
          setDockTab('pine');
          go('studio');
        }}
        onBacktestPineScript={(id) => {
          selectScript(id);
          setDockTab('tester');
          go('studio');
          runBacktestAll(id);
        }}
        onBacktestGoldStrategy={(id) => {
          selectGoldStrategy(id);
          setDockTab('tester');
          go('studio');
        }}
        onDeletePineScript={deletePineScript}
        onUseTemplate={usePineTemplate}
      />

      {search && isMT5 && <SymbolSearch initial={search.initial} pinOnly={search.pinOnly} onClose={() => setSearch(null)}
        onChoose={chooseInstrument} onPin={pin} pinned={pinned} />}
      {modal === 'layout' && <LayoutDialog desk={desk} setDesk={setDesk} onClose={() => setModal('')} />}
      {modal === 'zone-bot' && <XauBotDialog bot={bot} replay={!!replay} onClose={() => setModal('')} />}
      {modal === 'shortcuts' && <WorkspaceDialog title="Keyboard shortcuts" onClose={() => setModal('')}>{shortcuts}</WorkspaceDialog>}
      {confirmModal && <WorkspaceDialog title={confirmModal.title} onClose={() => setConfirmModal(null)}>
        <div className="confirm-body">
          <p>{confirmModal.message}</p>
          <div className="confirm-actions">
            <button type="button" className="action" onClick={() => setConfirmModal(null)}>Cancel</button>
            <button type="button" className="action solid" onClick={confirmModal.onConfirm}>{confirmModal.confirmLabel || 'Confirm'}</button>
          </div>
        </div>
      </WorkspaceDialog>}
    </div>
  );
}
