'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, Bell, ChartCandlestick, Check, ChevronDown, Clock3,
  Database, Download, Eye, EyeOff, History, Keyboard, LocateFixed, Lock, Maximize,
  PanelRightClose, PanelRightOpen, Plus, Radio, Redo2, Search, Settings2, Trash2,
  Undo2, Unlock, Upload, X
} from 'lucide-react';
import { defaultStyleFor } from 'lightweight-charts-drawing';
import { FRAMES, nextBucket } from '../lib/market.mjs';
import { INDICATORS } from '../lib/indicators.mjs';
import MarketChart from './chart';
import DrawingStyle from './drawing-style';
import DrawingToolbar, { ToolIcon } from './drawing-toolbar';
import Replay from './replay';
import Planner from './position-planner';
import {
  applyLiveQuote, candleCountdown, drawingHistory, KINDS, MAX_BARS,
  mergeCandles, parseWorkspace
} from '../lib/workspace.mjs';
import {
  DEFAULT_FAVORITE_TOOLS, frameOnlyToVisibility, normalizeToTvDrawings,
  nudgeTvDrawing, resolveQuickFrame, toolHint, toolLabel,
  tvDrawingVisible, tvPositionMetrics, visibilityToFrameOnly
} from '../lib/tv-drawings.mjs';

const DERIVED_BASE = { '45m': '15m', '3M': '1M', '6M': '1M', '1Y': '1M' };
const money = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const dt = (t, zone = 'UTC') =>
  t ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'medium', timeZone: zone }).format(new Date(t * 1000)) : '—';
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
  const [showFavBar, setShowFavBar] = useState(true);
  const [favTools, setFavTools] = useState(DEFAULT_FAVORITE_TOOLS);
  const [tvShortcutsOnly, setTvShortcutsOnly] = useState(false);
  const [invertScale, setInvertScale] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [grid, setGrid] = useState(true);
  const [theme, setTheme] = useState('light');
  const [showDrawings, setShowDrawings] = useState(true);
  const [zone, setZone] = useState('UTC');
  const [panel, setPanel] = useState(true);
  const [tab, setTab] = useState('Market');
  const [modal, setModal] = useState('');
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
  const [drawingState, dispatchDraw] = useReducer(drawingHistory, { past: [], present: [], future: [] });
  const drawings = drawingState.present;
  const setDrawings = useCallback((value) => dispatchDraw({ type: 'set', value }), []);
  const [favorites, setFavorites] = useState(['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W']);
  const [search, setSearch] = useState('');
  const [replay, setReplay] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [liveKey, setLiveKey] = useState(0);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasMore, setHasMore] = useState({});
  const [detached, setDetached] = useState(false);
  const [sideWidth, setSideWidth] = useState(302);

  const latestQuote = useRef(null);
  const fileInput = useRef(null);
  const alertInputRef = useRef(null);
  const resize = useRef(null);
  const generation = useRef(0);
  const olderBusy = useRef(false);
  const refreshBusy = useRef(false);
  const pendingRefresh = useRef(false);
  const detachedRef = useRef(false);
  const hasLocalWorkspace = useRef(false);
  const serverCheckedKey = useRef('');
  const replayRef = useRef(null);
  replayRef.current = replay;
  const chartApi = useRef(null);
  const currentFrame = useRef(frame);
  const lastBars = useRef(bars);
  const selectedIdsRef = useRef(selectedIds);
  const digitsRef = useRef(2);
  const tvShortcutsOnlyRef = useRef(tvShortcutsOnly);
  const modalRef = useRef(modal);
  const quickFrameRef = useRef(quickFrame);
  const hoverPriceRef = useRef(null);
  currentFrame.current = frame;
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
    if (typeof d.panel === 'boolean' && window.innerWidth > 700) setPanel(d.panel);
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
    if (window.innerWidth <= 700) setPanel(false);
    setReady(true);
    const id = setInterval(() => setNow(Date.now()), 1000);
    setNow(Date.now());
    return () => clearInterval(id);
  }, [applyParsedWorkspace]);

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
      frame, kind, drawings, indicators, alerts, theme, zone, grid, magnet,
      stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly,
      showDrawings, panel, account, riskPct, favorites, sideWidth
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
    ready, workspaceKey, frame, kind, drawings, indicators, alerts, theme, zone, grid, magnet,
    stayInDrawingMode, lockAllDrawings, showFavBar, favTools, tvShortcutsOnly, showDrawings,
    panel, account, riskPct, favorites, sideWidth
  ]);

  const load = useCallback(async function fetchBars(f, mode = 'refresh', before) {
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
      const r = await fetch(`/api/candles?frame=${encodeURIComponent(f)}&limit=600${before ? '&before=' + before : ''}&seek=1`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000)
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

      let slidedOffLiveEdge = false;
      setBars((old) => {
        const prevOldest = old[0]?.time;
        const base = mode === 'initial' ? [] : old;
        const merged = mergeCandles(base, d.bars, mode, MAX_BARS);
        if (older && old.length + d.bars.length > MAX_BARS && merged.length === MAX_BARS && prevOldest && merged[0]?.time < prevOldest) {
          slidedOffLiveEdge = true;
        }
        return d.status?.source === 'mt5' && !detachedRef.current && !slidedOffLiveEdge
          ? applyLiveQuote(merged, latestQuote.current, f)
          : merged;
      });

      if (slidedOffLiveEdge) {
        detachedRef.current = true;
        setDetached(true);
      }
      if (older && !d.bars.length) {
        setNotice(
          d.backfilling
            ? 'Fetching older broker candles in the background…'
            : d.hasMore === false
              ? 'Reached earliest available stored candles for ' + f + '.'
              : 'No stored candles in this earlier window. Backfill is still collecting.'
        );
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

  useEffect(() => {
    generation.current++;
    olderBusy.current = false;
    refreshBusy.current = false;
    pendingRefresh.current = false;
    detachedRef.current = false;
    setDetached(false);
    setOlderLoading(false);
    setBars([]);
    setHover(null);
    setLoaded(false);
    setReplay(null);
    setPlaying(false);
    load(frame, 'initial');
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
            } else {
              if (d.bulk) setHasMore((prev) => ({ ...prev, [active]: true }));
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

  const age = quote && now ? Math.floor((now - (quote.time_msc ?? quote.time * 1000)) / 1000) : null;
  const isMT5 = status.source !== 'gold';
  const sourceLabel = isMT5 ? 'MT5 broker' : 'Gold API';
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
  const change = displayBars.length > 1 ? displayBars.at(-1).close - displayBars.at(-2).close : null;

  const toggleIndicator = (id, p) =>
    setIndicators((old) => (old.some((i) => i.id === id) ? old.filter((i) => i.id !== id) : [...old, { id, period: p || 14 }]));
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

  const setDataTab = () => setTab('Data');
  useEffect(() => {
    if (tab !== 'Data') return;
    let stop = false;
    const refresh = () =>
      fetch('/api/history?group=' + histGroup + '&aggregation=' + histAgg)
        .then((r) => r.json())
        .then((d) => {
          if (!stop) setHistoryRows(d.rows || []);
        })
        .catch(() => {});
    refresh();
    const id = setInterval(refresh, 15000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [tab, histGroup, histAgg]);

  const startReplay = () => {
    if (bars.length < 2) return;
    setReplay({ bars: [...bars], index: Math.max(0, bars.length - 101) });
    setTool('cursor');
    setSelectedIds([]);
    setTab('Market');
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

  useEffect(() => {
    if (selectedIds.length && !replay && window.innerWidth > 700) {
      setTab('Draw');
      setPanel(true);
    }
  }, [selectedIds, replay]);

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
    setTab('Draw');
    setPanel(true);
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
        setSearch('');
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
            .map((i) => ({ id: i.id, period: Math.min(500, Math.max(2, Number(i.period) || 14)) }))
        );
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

  return (
    <div className={'terminal ' + theme}>
      <header className="topbar">
        <div className="brand">
          <div className="brandmark">
            <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
              <path d="M4 24 16 5l12 19M9 24l7-11 7 11M13 21h6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <b>
              AURUM<span> / </span>
            </b>
            <small>XAU / USD WORKSPACE</small>
          </div>
        </div>
        <div className="symbol">
          <span className="coin">Au</span>
          <div>
            <b>XAUUSD</b>
            <small>Gold / US Dollar</small>
          </div>
          <div className="topprice">
            {money(chartPrice)}
            <span title="Change versus previous displayed candle close" className={change >= 0 ? 'up' : 'down'}>
              {change === null ? '—' : (change >= 0 ? '+' : '') + money(change)}
            </span>
          </div>
        </div>
        <div className="topspacer" />
        <span className={'livechip ' + (fresh ? 'fresh' : 'stale')}>
          <Radio size={13} />
          {replay ? 'REPLAY' : fresh ? (isMT5 ? 'LIVE · MT5' : 'LIVE · 30s') : quote ? 'STALE / IDLE' : 'WAITING'}
        </span>
        <button className="plain" title="Keyboard shortcuts (?)" onClick={() => setModal('shortcuts')}>
          <Keyboard size={18} />
        </button>
        <button className="plain" onClick={() => setModal('settings')} title="Settings">
          <Settings2 size={18} />
        </button>
        <button className="plain" onClick={() => setPanel((p) => !p)} title="Toggle sidebar">
          {panel ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
        </button>
      </header>

      <div className="toolbar">
        <div className="timeframes">
          {favorites.map((f) => (
            <button key={f} className={frame === f ? 'active' : ''} onClick={() => setFrame(f)}>
              {f}
            </button>
          ))}
          <button title="Manage favorite timeframes" onClick={() => setModal('timeframes')}>
            <ChevronDown size={15} />
          </button>
          <select aria-label="All timeframes" value={frame} onChange={(e) => setFrame(e.target.value)}>
            {FRAMES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
        <span className="sep" />
        <ChartCandlestick size={17} />
        <select aria-label="Chart type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {KINDS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span className="sep" />
        <button
          title="Indicators (/)"
          onClick={() => {
            setSearch('');
            setModal('indicators');
          }}
        >
          <Activity size={17} /> Indicators <span className="count">{indicators.length}</span>
        </button>
        <button onClick={() => setResetKey((x) => x + 1)} title="Fit chart (F / Alt+R)">
          <Maximize size={15} />
          <span className="desktop">Fit</span>
        </button>
        <button
          onClick={() => load(frame, 'older', lastBars.current[0]?.time)}
          disabled={!bars.length || olderLoading || !!replay || hasMore[frame] === false}
          title={hasMore[frame] === false ? 'Earliest stored candle reached' : 'Load older stored candles'}
        >
          <Clock3 size={15} />
          <span className="desktop">{olderLoading ? 'Loading…' : 'Older'}</span>
        </button>
        <button className={replay ? 'toolbar-active' : ''} disabled={bars.length < 2} onClick={() => (replay ? stopReplay() : startReplay())}>
          <History size={16} />
          <span className="desktop">Replay</span>
        </button>
        <button className={detached ? 'toolbar-active' : ''} title="Go to latest candle (G / Alt+G)" onClick={jumpToLatest}>
          <LocateFixed size={16} />
          <span className="desktop">{detached ? 'Live' : 'Latest'}</span>
        </button>
        <div className="topspacer" />
        <div className="scale-toggles">
          <button className={logScale ? 'toolbar-active' : ''} title="Logarithmic scale (Alt+L)" onClick={() => setLogScale((v) => !v)}>
            Log
          </button>
          <button className={invertScale ? 'toolbar-active' : ''} title="Invert scale (Alt+I)" onClick={() => setInvertScale((v) => !v)}>
            Inv
          </button>
        </div>
        <button
          onClick={() => {
            const csv = [
              'time_utc,open,high,low,close,source,samples,tick_volume,spread_points,real_volume',
              ...displayBars.map((b) =>
                [new Date(b.time * 1000).toISOString(), b.open, b.high, b.low, b.close, b.source, b.samples, b.tick_volume ?? '', b.spread ?? '', b.real_volume ?? ''].join(',')
              )
            ].join('\n');
            saveFile('XAUUSD-' + frame + '.csv', csv, 'text/csv');
          }}
          title="Export candles CSV"
        >
          <Download size={16} />
          <span className="desktop">CSV</span>
        </button>
        <button title="Save chart image with drawings (Alt+S)" onClick={exportPng}>
          PNG
        </button>
      </div>

      <main className="workspace">
        <DrawingToolbar
          tool={tool}
          onSelectTool={(id) => {
            setTool(id);
            setSelectedIds([]);
          }}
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
          showFavBar={showFavBar}
          onToggleFavBar={() => setShowFavBar((v) => !v)}
          favTools={favTools}
          onToggleFavTool={toggleFavTool}
          hasSelection={selectedIds.length > 0}
          onDeleteSelected={() => chartApi.current?.removeSelected?.()}
          onClearDrawings={() => {
            if (confirm('Delete all drawings?')) {
              setDrawings([]);
              setSelectedIds([]);
            }
          }}
          onClearIndicators={() => setIndicators([])}
        />

        <section className="chart-area">
          <div className="chart-info">
            <div className="chart-title">
              <span className="coin small">Au</span>
              <b>{isMT5 ? 'Gold / U.S. Dollar' : 'Gold Spot / U.S. Dollar'}</b>
              <span>
                · {frame} · {replay ? 'Replay' : sourceLabel}
                {isMT5 && status.symbol ? ' · ' + status.symbol : ''}
              </span>
            </div>
            <div className="ohlc">
              {['open', 'high', 'low', 'close'].map((k) => (
                <span key={k}>
                  {k[0].toUpperCase()} <b className={bar?.close >= bar?.open ? 'up' : 'down'}>{money(bar?.[k])}</b>
                </span>
              ))}
              <span className="tag">{bar?.source || 'no data'}</span>
            </div>
            <div className="indicatorchips">
              {indicators.map((i) => (
                <button key={i.id} onClick={() => setIndicators((old) => old.filter((x) => x.id !== i.id))}>
                  {i.id} {i.period || ''}
                  <X size={11} />
                </button>
              ))}
            </div>
          </div>

          <div className="chartwrap">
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
                    <ToolIcon id={id} size={14} />
                  </button>
                ))}
                <span className="favbar-sep" />
                <button type="button" title="Undo (Ctrl+Z)" disabled={!drawingState.past.length} onClick={() => dispatchDraw({ type: 'undo' })}>
                  <Undo2 size={14} />
                </button>
                <button type="button" title="Redo (Ctrl+Shift+Z)" disabled={!drawingState.future.length} onClick={() => dispatchDraw({ type: 'redo' })}>
                  <Redo2 size={14} />
                </button>
              </div>
            )}

            <MarketChart
              bars={displayBars}
              frame={frame}
              kind={kind}
              indicators={indicators}
              drawings={drawings}
              onCommitDrawings={setDrawings}
              tool={tool}
              onToolChange={setTool}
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
              priceDigits={status.digits ?? 2}
              stale={!replay && !fresh}
            />

            {!displayBars.length && (
              <div className="empty">
                <div className="empty-icon">
                  <ChartCandlestick size={30} />
                </div>
                <b>{status.loading || !loaded ? 'Loading ' + frame + ' history…' : 'No candles stored yet'}</b>
                <p>
                  {err ||
                    status.historyBridgeError ||
                    status.error ||
                    (isMT5
                      ? status.importingFrame
                        ? 'Importing ' + status.importingFrame + ' · ' + status.importingCount + ' requested bars. Live quotes continue independently.'
                        : 'Keep MT5 open. Waiting for the history worker.'
                      : 'Live samples will appear as the collector receives quotes. Add a free history key to backfill provider OHLC.')}
                </p>
                <button onClick={() => load(frame, 'initial')}>Retry local data</button>
              </div>
            )}

            {tool !== 'cursor' && hintText && <div className="toolhint">{hintText}</div>}
          </div>

          {replay && (
            <Replay bars={replay.bars} index={replay.index} {...{ playing, setPlaying, speed, setSpeed }} setIndex={setReplayIndex} onClose={stopReplay} />
          )}

          <div className="bottomline">
            <span>
              <Clock3 size={12} /> {dt(now / 1000, zone)} {zone}
            </span>
            <span>
              {displayBars.length} bars{detached ? ' (history view)' : ''} ·{' '}
              {replay
                ? 'UTC'
                : isMT5 && ['1D', '1W', '1M', '3M', '6M', '1Y'].includes(frame)
                  ? 'broker session bars'
                  : remaining
                    ? `closes in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
                    : 'awaiting next candle'}
            </span>
            <span className={fresh ? 'up' : 'muted'}>
              {replay ? 'Replay · Space step' : age === null ? 'No quote' : age < -5 ? 'Check broker time offset' : `Quote age ${Math.max(0, age)}s`}
            </span>
          </div>
        </section>

        {panel && (
          <aside className="side" style={{ '--side-width': sideWidth + 'px' }}>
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
            <div className="tabs">
              {['Market', 'Draw', 'Alerts', 'Data'].map((t) => (
                <button key={t} className={tab === t ? 'on' : ''} disabled={!!replay && t !== 'Market'} onClick={() => (t === 'Data' ? setDataTab() : setTab(t))}>
                  {t}
                </button>
              ))}
            </div>
            <div className="sidebody">
              {tab === 'Market' && (
                <>
                  <div className="sectionlabel">
                    {isMT5 ? 'BROKER GOLD' : 'SPOT GOLD'} <span>{status.symbol || 'XAU / USD'}</span>
                  </div>
                  <div className="bigprice">
                    {money(chartPrice)} <small>USD</small>
                  </div>
                  <p className="sub">Per troy ounce · {replay ? 'Historical replay' : fresh ? 'Connected' : 'Not fresh'}</p>
                  {isMT5 && !replay && (
                    <div className="quote-strip">
                      <div>
                        <span>BID</span>
                        <b>{money(quote?.bid)}</b>
                      </div>
                      <div>
                        <span>ASK</span>
                        <b>{money(quote?.ask)}</b>
                      </div>
                      <div>
                        <span>SPREAD</span>
                        <b>{money(quote?.spread)}</b>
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
                        <b>{money(v)}</b>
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
                  <div className="sectionlabel">{replay ? 'BACKGROUND LIVE FEED' : 'FEED HEALTH'}</div>
                  <div className="data-row">
                    <span>Transport</span>
                    <b>{connected ? 'Connected' : 'Reconnecting'}</b>
                  </div>
                  <div className="data-row">
                    <span>Quote age</span>
                    <b>{age ?? '—'}s</b>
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
                      {age < -5 && <p className="sub">Broker timestamp is ahead of UTC. Verify MT5_TIME_OFFSET_MINUTES or MT5_BROKER_TZ before changing it.</p>}
                    </>
                  )}
                  <div className="data-row">
                    <span>Gold API history quota</span>
                    <b>{status.historyRequests ?? '—'} / 10</b>
                  </div>
                  <div className="data-row">
                    <span>History key</span>
                    <b>{status.keyConfigured ? 'Configured' : 'Missing'}</b>
                  </div>
                  <p className="sub">
                    {status.error ||
                      (isMT5
                        ? status.loading
                          ? 'Importing native broker history…'
                          : `${status.broker || 'MT5'} · ${status.basis || 'bid'} chart prices. Quotes update on broker activity.`
                        : status.historyError || 'Provider refreshes every 30 seconds.')}
                  </p>
                  {isMT5 && (
                    <>
                      <div className="data-row">
                        <span>Gold API reference</span>
                        <b>{money(status.goldReference?.price)}</b>
                      </div>
                      <p className="sub">Separate spot reference; never merged into broker candles.</p>
                    </>
                  )}
                </>
              )}

              {tab === 'Draw' && (
                <>
                  <div className="sectionlabel">
                    OBJECTS <span>{visibleDrawings.length}</span>
                  </div>
                  {visibleDrawings.length === 0 && <p className="sub">Choose a tool from the left toolbar or use Alt+T / Alt+H / L / S to draw.</p>}
                  {visibleDrawings.map((d) => (
                    <div className={'object-row ' + (selectedIds.includes(d.id) ? 'on' : '')} key={d.id}>
                      <button
                        className="object-name"
                        onClick={(e) =>
                          setSelectedIds((prev) => (e.ctrlKey || e.metaKey ? (prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]) : [d.id]))
                        }
                      >
                        <i style={{ background: d.style?.color || '#2962ff' }} />
                        <span>{toolLabel(d.kind)}</span>
                        <small>{money(d.points?.[0]?.price)}</small>
                      </button>
                      <button title={d.hidden ? 'Show' : 'Hide'} onClick={() => patchDrawing(d.id, { hidden: !d.hidden })}>
                        {d.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button title={d.locked ? 'Unlock' : 'Lock'} onClick={() => patchDrawing(d.id, { locked: !d.locked })}>
                        {d.locked ? <Lock size={14} /> : <Unlock size={14} />}
                      </button>
                    </div>
                  ))}

                  {selectedIds.length > 1 && (
                    <>
                      <div className="sectionlabel">MULTI-SELECTED ({selectedIds.length})</div>
                      <div className="twobuttons">
                        <button
                          onClick={() => {
                            const s = new Set(selectedIds);
                            setDrawings((old) => old.map((d) => (s.has(d.id) ? { ...d, locked: true } : d)));
                          }}
                        >
                          <Lock size={14} /> Lock all
                        </button>
                        <button
                          onClick={() => {
                            const s = new Set(selectedIds);
                            setDrawings((old) => old.filter((d) => !s.has(d.id) || d.locked));
                            setSelectedIds([]);
                          }}
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>
                    </>
                  )}

                  {selectedDrawing && (
                    <>
                      <div className="sectionlabel">
                        EDIT {toolLabel(selectedDrawing.kind).toUpperCase()}
                        <span>
                          <button title="Bring to front" onClick={() => chartApi.current?.bringToFront?.(selectedDrawing.id)}>
                            <ArrowUp size={13} />
                          </button>
                          <button title="Send to back" onClick={() => chartApi.current?.sendToBack?.(selectedDrawing.id)}>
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
                            <input type="number" step=".01" disabled={selectedDrawing.locked} value={p.price} onChange={(e) => updatePoint(i, 'price', e.target.value)} />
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
                        className="wide"
                        disabled={selectedDrawing.locked}
                        onClick={() => {
                          setDrawings((old) => old.filter((d) => d.id !== selectedDrawing.id));
                          setSelectedIds([]);
                        }}
                      >
                        <Trash2 size={15} /> Delete object
                      </button>
                    </>
                  )}
                </>
              )}

              {tab === 'Alerts' && (
                <>
                  <div className="sectionlabel">PRICE ALERTS</div>
                  <p className="sub">One-shot alerts run only while this browser tab is open with fresh quotes.</p>
                  <label>
                    Trigger
                    <select value={direction} onChange={(e) => setDirection(e.target.value)}>
                      <option value="above">At or above</option>
                      <option value="below">At or below</option>
                    </select>
                  </label>
                  <label>
                    Price (USD)
                    <input ref={alertInputRef} type="number" value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} />
                  </label>
                  <button
                    className="wide"
                    disabled={!(Number(alertPrice) > 0)}
                    onClick={() => {
                      setAlerts((a) => [...a, { id: crypto.randomUUID(), direction, price: Number(alertPrice) }]);
                      setAlertPrice('');
                    }}
                  >
                    <Bell size={15} /> Add alert
                  </button>
                  {alerts.map((a) => (
                    <div className="alertitem" key={a.id}>
                      <span>
                        {a.direction} ${money(a.price)}
                        <small>{a.fired ? 'Triggered' : 'Armed'}</small>
                      </span>
                      <button onClick={() => setAlerts((old) => old.filter((x) => x.id !== a.id))}>
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </>
              )}

              {tab === 'Data' && (
                <>
                  <div className="sectionlabel">PROVIDER DATA</div>
                  <p className="sub">Source metadata and local storage coverage.</p>
                  {Object.entries(quote?.raw || {}).map(([k, v]) => (
                    <div className="data-row" key={k}>
                      <span>{k}</span>
                      <b>{String(v)}</b>
                    </div>
                  ))}
                  <div className="sectionlabel">LOCAL COVERAGE</div>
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
                  <p className="sub">
                    MT5 = broker OHLC; MT5-aggregated = derived from native bars. Tick volume is broker activity, not exchange-wide volume. Gold API reference data is stored separately. Missing intervals are not fabricated.
                  </p>
                </>
              )}
            </div>
            <div className="sidefoot">
              <Database size={13} /> LOCAL STORAGE <span>SQLite / WAL</span>
            </div>
          </aside>
        )}
      </main>

      <footer>
        <span>
          <span className={'dot ' + (fresh ? 'ok' : '')} /> {replay ? 'Replay · background feed collecting' : fresh ? 'Feed synchronized' : connected ? 'Awaiting fresh source' : 'Stream disconnected'}
        </span>
        <span className="footercenter">XAU/USD · {sourceLabel} · Analysis only</span>
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          Charts by TradingView
        </a>
      </footer>

      {notice && (
        <div className="toast" role="status">
          {notice}
          <button onClick={() => setNotice('')}>
            <X size={16} />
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
              <button type="button" onClick={() => setQuickFrame(null)}>
                <X size={18} />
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

      {modal && (
        <div className="modalback" onClick={() => setModal('')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <b>{({ indicators: 'Indicators', settings: 'Chart settings', shortcuts: 'Keyboard shortcuts', timeframes: 'Favorite timeframes' })[modal]}</b>
              <button onClick={() => setModal('')}>
                <X size={20} />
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
            ) : modal === 'timeframes' ? (
              <div className="favorite-grid">
                {FRAMES.map((f) => (
                  <button
                    key={f}
                    className={favorites.includes(f) ? 'active' : ''}
                    onClick={() => setFavorites((old) => (old.includes(f) ? old.filter((x) => x !== f) : FRAMES.filter((x) => old.includes(x) || x === f).slice(0, 10)))}
                  >
                    {f}
                  </button>
                ))}
              </div>
            ) : modal === 'indicators' ? (
              <>
                <div className="searchbox">
                  <Search size={17} />
                  <input autoFocus placeholder="Search indicators" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <p className="sub">Price-based indicators use available candles; gaps and sampled data reduce accuracy.</p>
                {INDICATORS.filter(([id, name]) => (id + ' ' + name).toLowerCase().includes(search.toLowerCase())).map(([id, name, p]) => (
                  <div className="indicatorrow" key={id}>
                    <button className="indicatorselect" onClick={() => toggleIndicator(id, p)}>
                      {indicators.some((i) => i.id === id) ? <Check size={15} className="up" /> : <Plus size={15} />} {name}
                    </button>
                    {p > 0 && indicators.some((i) => i.id === id) && (
                      <input
                        aria-label={`${id} period`}
                        type="number"
                        min="2"
                        max="500"
                        value={indicators.find((i) => i.id === id).period}
                        onChange={(e) =>
                          setIndicators((old) => old.map((i) => (i.id === id ? { ...i, period: Math.max(2, Math.min(500, Number(e.target.value) || 2)) } : i)))
                        }
                      />
                    )}
                  </div>
                ))}
              </>
            ) : (
              <>
                <label>
                  Theme
                  <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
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
                  <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Show grid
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
                  className="wide"
                  onClick={() => saveFile('aurum-workspace.json', JSON.stringify({ drawings, indicators, frame, kind, alerts }, null, 2), 'application/json')}
                >
                  Export workspace JSON
                </button>
                <button className="wide" onClick={() => fileInput.current?.click()}>
                  <Upload size={15} /> Import workspace JSON
                </button>
                <input hidden ref={fileInput} type="file" accept="application/json,.json" onChange={importWorkspace} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
