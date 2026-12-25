'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import DrawingStyle from './drawing-style';
import { TvIcon } from './tv-icons';
import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, createChart, createSeriesMarkers, CrosshairMode,
  HistogramSeries, LineSeries, LineType, PriceScaleMode
} from 'lightweight-charts';
import {
  cacheImage, decodeImage, DrawingManager, IMAGE_MAX_BYTES, makeCoords, setImageReader
} from 'lightweight-charts-drawing';
import { barIndexAt, seriesChange } from '../lib/workspace.mjs';
import { nextBucket } from '../lib/market.mjs';
import {
  GOLD_APEX6R_INDICATOR,
  GOLD_CHAMPION_INDICATOR,
  GOLD_FUSION_INDICATOR,
  GOLD_LIQUIDITY_INDICATOR,
  GOLD_QUAD_M5_INDICATOR,
  GOLD_SESSION_INDICATOR,
  GOLD_SHIFTSCALP_INDICATOR,
  GOLD_SPRINT30_INDICATOR,
  indicator
} from '../lib/indicators.mjs';
import { pineLineData } from '../lib/pine-chart.mjs';
import { transformBarsForKind } from '../lib/chart-styles.mjs';
import { FlowStrip, useOrderFlow } from './order-flow';
import { GoldChampionReadings, GoldLiquidityReadings, GoldSessionReadings, useGoldStudy } from './gold-session-study';
import { useChampionAlertMonitor } from './champion-alerts.mjs';
import { goldLiquidityLayer, goldSessionLayer } from './gold-session-layer.mjs';
import { goldChampionLayer } from './gold-champion-layer.mjs';
import { xauBotLayer } from './xau-bot-layer.mjs';
import PineTables from './pine-tables';
import { flowLayer, profileWidth } from './flow-layer.mjs';
import { sessionRangeLayer } from './session-range-layer.mjs';
import { supportsSessions } from '../lib/trading-sessions.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { deltaSeries } from '../lib/order-flow.mjs';
import {
  createHighLowSeries, createHlcAreaSeries, createKagiSeries, createPointAndFigureSeries,
  createVolumeCandlesSeries
} from './chart-custom-series';
import { frameToInterval, tvDrawingVisible } from '../lib/tv-drawings.mjs';
import {
  CHART_PAGE, captureViewport, chartWindowStart, firstAtOrAfter, linkedCandle,
  loadViewport, restoreViewport, saveViewport, viewportForFit
} from '../lib/chart-viewport.mjs';

const noop = () => {};
const empty = [];

function chartDate(time) {
  if (typeof time === 'number') return new Date(time * 1000);
  if (typeof time === 'string') return new Date(`${time}T12:00:00Z`);
  return new Date(Date.UTC(time.year, time.month - 1, time.day, 12));
}

const CUSTOM_SERIES_FACTORIES = {
  'Volume candles': createVolumeCandlesSeries,
  'HLC area': createHlcAreaSeries,
  'High-low': createHighLowSeries,
  Kagi: createKagiSeries,
  'Point & figure': createPointAndFigureSeries
};

const green = '#079683';
const red = '#e15364';

function createMainSeriesForKind(c, kind, theme) {
  const customFactory = CUSTOM_SERIES_FACTORIES[kind];
  if (customFactory) {
    return c.addCustomSeries(
      customFactory(),
      {
        upColor: green,
        downColor: red,
        textColor: theme === 'light' ? '#434651' : '#b2b5be',
        lastValueVisible: false,
        priceLineVisible: false
      },
      0
    );
  }

  switch (kind) {
    case 'Bars':
    case 'Range':
      return c.addSeries(BarSeries, { upColor: green, downColor: red, lastValueVisible: false, priceLineVisible: false }, 0);
    case 'Hollow candles':
      return c.addSeries(
        CandlestickSeries,
        {
          upColor: 'transparent',
          downColor: red,
          borderVisible: true,
          borderUpColor: green,
          borderDownColor: red,
          wickUpColor: green,
          wickDownColor: red,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Line':
      return c.addSeries(LineSeries, { color: '#4b50ca', lineWidth: 2, lastValueVisible: false, priceLineVisible: false }, 0);
    case 'Line with markers':
      return c.addSeries(
        LineSeries,
        {
          color: '#4b50ca',
          lineWidth: 2,
          pointMarkersVisible: true,
          pointMarkersRadius: 3,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Step line':
      return c.addSeries(
        LineSeries,
        {
          color: '#4b50ca',
          lineWidth: 2,
          lineType: LineType.WithSteps,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Area':
      return c.addSeries(
        AreaSeries,
        {
          lineColor: '#4b50ca',
          topColor: 'rgba(75, 80, 202, 0.22)',
          bottomColor: 'rgba(75, 80, 202, 0.01)',
          lineWidth: 2,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Baseline':
      return c.addSeries(
        BaselineSeries,
        {
          baseValue: { type: 'price', price: 0 },
          topLineColor: green,
          topFillColor1: 'rgba(7, 150, 131, 0.28)',
          topFillColor2: 'rgba(7, 150, 131, 0.02)',
          bottomLineColor: red,
          bottomFillColor1: 'rgba(225, 83, 100, 0.02)',
          bottomFillColor2: 'rgba(225, 83, 100, 0.28)',
          lineWidth: 2,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Columns':
      return c.addSeries(
        HistogramSeries,
        {
          color: green,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Renko':
    case 'Line break':
      return c.addSeries(
        CandlestickSeries,
        {
          upColor: green,
          downColor: red,
          borderVisible: true,
          borderUpColor: green,
          borderDownColor: red,
          wickVisible: false,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
    case 'Heikin Ashi':
    case 'Candles':
    default:
      return c.addSeries(
        CandlestickSeries,
        {
          upColor: green,
          downColor: red,
          borderVisible: false,
          wickUpColor: green,
          wickDownColor: red,
          lastValueVisible: false,
          priceLineVisible: false
        },
        0
      );
  }
}

const IMG_STORAGE_PREFIX = 'aurum.img.v1:';
let imageReaderInstalled = false;

function ensureImageReader() {
  if (imageReaderInstalled || typeof window === 'undefined') return;
  imageReaderInstalled = true;
  setImageReader(async (name) => {
    const dataUrl = localStorage.getItem(IMG_STORAGE_PREFIX + name);
    if (!dataUrl) throw new Error('Image not found in local cache');
    const res = await fetch(dataUrl);
    return await res.blob();
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export default function MarketChart({
  bars: history, frame, kind, indicators = empty, showIndicators = true, pineOutputs = empty,
  drawings = empty, onCommitDrawings = noop, tool = 'cursor', onToolChange = noop, activeGlyph = null,
  selectedIds = empty, onSelectionChange = noop, magnet, stayInDrawingMode, lockAllDrawings,
  grid, theme, zone = 'UTC', sessionRanges, clockId, invertScale = false, logScale = false,
  onHover = noop, onReady = noop, resetKey, showDrawings, onShowDrawingsChange = noop, liveKey,
  replayMode, replayCutoff = null, livePrice, countdown, priceDigits = 2, quoteCurrency,
  stale = false, riskBudget = 10, account = 1000, onOpenDrawing, onCreateAlert,
  onReachLeftEdge, onZoomChange, onOpenTester, viewportKey, linkedTime, onCrosshair, orderFlow, zoneBot
}) {
  const host = useRef(null);
  const chart = useRef(null);
  const main = useRef(null);
  const markersApiRef = useRef(null);
  const dmRef = useRef(null);
  const coordsRef = useRef(null);
  const series = useRef(new Map());
  const studyData = useRef(new Map());
  const hlinesRef = useRef([]);
  const latest = useRef({});
  const previous = useRef([]);
  const lastFrame = useRef(null);
  const suppressRef = useRef(false);
  const lastSyncedJson = useRef('[]');
  const scheduleRef = useRef(() => {});
  const leftEdgeCooldown = useRef(0);
  const viewportRestoring = useRef(false);
  const rememberZoom = useRef(noop);
  const linkedWasSet = useRef(false);
  const restoreFrame = useRef(0);
  const lastFit = useRef('');
  const digits = Number.isInteger(priceDigits) ? Math.max(0, Math.min(9, priceDigits)) : 2;
  const viewportIdentity = viewportKey ? `${viewportKey}:${logScale ? 'log' : 'linear'}` : '';

  const [render, setRender] = useState(0);
  const [flowHover,setFlowHover] = useState(null);
  const [visible,setVisible] = useState(null);
  const flow = useOrderFlow({options:orderFlow,kind,frame,visible,cutoff:replayCutoff,enabled:showIndicators});
  const goldChampionSelected = indicators.some(i => i.id === GOLD_CHAMPION_INDICATOR);
  const goldQuadM5Selected = indicators.some(i => i.id === GOLD_QUAD_M5_INDICATOR);
  const goldFusionSelected = indicators.some(i => i.id === GOLD_FUSION_INDICATOR);
  const goldSprint30Selected = indicators.some(i => i.id === GOLD_SPRINT30_INDICATOR);
  const goldApex6rSelected = indicators.some(i => i.id === GOLD_APEX6R_INDICATOR);
  const goldShiftScalpSelected = indicators.some(i => i.id === GOLD_SHIFTSCALP_INDICATOR);
  const goldSessionSelected = indicators.some(i => i.id === GOLD_SESSION_INDICATOR);
  const goldLiquiditySelected = indicators.some(i => i.id === GOLD_LIQUIDITY_INDICATOR);
  const goldChampion = useGoldStudy({
    study: 'champion-multi', enabled: showIndicators && goldChampionSelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldQuadM5 = useGoldStudy({
    study: 'quad-m5', enabled: showIndicators && goldQuadM5Selected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldFusion = useGoldStudy({
    study: 'champion-fusion', enabled: showIndicators && goldFusionSelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldSprint30 = useGoldStudy({
    study: 'champion-sprint30', enabled: showIndicators && goldSprint30Selected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldApex6r = useGoldStudy({
    study: 'champion-apex6r', enabled: showIndicators && goldApex6rSelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldShiftScalp = useGoldStudy({
    study: 'champion-shift-scalp', enabled: showIndicators && goldShiftScalpSelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  useChampionAlertMonitor({
    mode: 'multi', data: goldChampion.data, enabled: showIndicators && goldChampionSelected && !replayMode, digits
  });
  useChampionAlertMonitor({
    mode: 'm5', data: goldQuadM5.data, enabled: showIndicators && goldQuadM5Selected && !replayMode, digits
  });
  useChampionAlertMonitor({
    mode: 'fusion', data: goldFusion.data, enabled: showIndicators && goldFusionSelected && !replayMode, digits
  });
  useChampionAlertMonitor({
    mode: 'sprint30', data: goldSprint30.data, enabled: showIndicators && goldSprint30Selected && !replayMode, digits
  });
  useChampionAlertMonitor({
    mode: 'apex6r', data: goldApex6r.data, enabled: showIndicators && goldApex6rSelected && !replayMode, digits
  });
  useChampionAlertMonitor({
    mode: 'shift-scalp', data: goldShiftScalp.data, enabled: showIndicators && goldShiftScalpSelected && !replayMode, digits
  });
  const goldSession = useGoldStudy({
    enabled: showIndicators && goldSessionSelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const goldLiquidity = useGoldStudy({
    study: 'liquidity', enabled: showIndicators && goldLiquiditySelected, market: orderFlow, frame, kind, replayMode, replayCutoff
  });
  const localIndicators = useMemo(() => indicators.filter(i =>
    i.id !== GOLD_CHAMPION_INDICATOR && i.id !== GOLD_QUAD_M5_INDICATOR && i.id !== GOLD_FUSION_INDICATOR &&
    i.id !== GOLD_SPRINT30_INDICATOR && i.id !== GOLD_APEX6R_INDICATOR && i.id !== GOLD_SHIFTSCALP_INDICATOR && i.id !== GOLD_SESSION_INDICATOR && i.id !== GOLD_LIQUIDITY_INDICATOR), [indicators]);
  // Charting thousands of invisible points on every live tick is expensive.
  // Keep the full input for studies and expand the rendered series on demand.
  const plain = kind === 'Candles' || kind === 'Bars';
  const windowKey = [viewportIdentity, frame, kind, resetKey, liveKey].join(':');
  const [windowSize, setWindowSize] = useState(null);
  const depth = windowSize?.key === windowKey ? windowSize.depth : CHART_PAGE;
  const start = plain && !replayMode && !flow.active ? chartWindowStart(history, depth, drawings) : 0;
  const bars = useMemo(() => start ? history.slice(start) : history, [history, start]);
  const firstShown = start ? bars[0].time : -Infinity;
  const pendingJump = useRef(null);
  function moreBars() {
    if (!start) return onReachLeftEdge?.();
    setWindowSize({ key: windowKey, depth: bars.length + CHART_PAGE });
  }
  function scrollToTime(time) {
    if (!chart.current || !bars.length || !Number.isFinite(time)) return;
    if (start && time < firstShown) {
      pendingJump.current = { key: windowKey, time };
      setWindowSize({ key: windowKey, depth: history.length - firstAtOrAfter(history, time) + 180 });
      return;
    }
    cancelAnimationFrame(restoreFrame.current);
    viewportRestoring.current = false;
    const idx = Math.min(bars.length - 1, firstAtOrAfter(bars, time));
    chart.current.timeScale().setVisibleLogicalRange({
      from: Math.max(0, idx - 45), to: Math.min(bars.length + 8, idx + 45)
    });
  }
  const canJumpToStudy = (time) => history.length > 0 && time >= history[0].time && time < nextBucket(history.at(-1).time, frame);
  const columns=flow.active ? Number(flow.config.profile)+Number(flow.config.tpo) : 0;
  const [fitRange,setFitRange]=useState(null);
  const requestedHistory=useRef(null);
  const fitFlow=()=>{
    if(!flow.data)return;
    if(!bars.length || flow.data.end<=bars[0].time && replayMode){
      orderFlow?.notice?.('The session is outside the loaded chart range.');
      return;
    }
    requestedHistory.current=null;
    setFitRange({start:flow.data.bars[0].time,end:flow.data.end,frame});
  };
  useEffect(()=>{
    if(orderFlow?.focus?.current && orderFlow.focus.current===orderFlow.config && flow.data && !replayMode){
      orderFlow.focus.current=null;
      fitFlow();
    }
  },[flow.data,orderFlow?.config,replayMode]);
  const [editingText, setEditingText] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [ruler, setRuler] = useState(null);
  const [zoomBox, setZoomBox] = useState(null);
  const rulerStartRef = useRef(null);
  const zoomStartRef = useRef(null);

  latest.current = {
    bars, history, frame, zone, onHover, tool, onToolChange, activeGlyph, onSelectionChange,
    onShowDrawingsChange, onCommitDrawings, drawings, replayMode, replayCutoff,
    lockAllDrawings, magnet, stayInDrawingMode, riskBudget, account, showDrawings,
    onReachLeftEdge: moreBars, scrollToTime, onZoomChange, viewportIdentity, logScale, onCrosshair, digits, quoteCurrency, flowActive:flow.active
  };

  // Mount chart instance and lifecycle listeners.
  useEffect(() => {
    ensureImageReader();
    const c = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { color: '#ffffff' },
        textColor: '#475164',
        fontFamily: "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif",
        fontSize: 12,
        attributionLogo: true
      },
      grid: { vertLines: { color: '#eef0f4' }, horzLines: { color: '#eef0f4' } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#9598a1', style: 2, labelBackgroundColor: '#131722' },
        horzLine: { color: '#9598a1', style: 2, labelBackgroundColor: '#131722' }
      },
      rightPriceScale: { minimumWidth: 74, borderColor: '#e0e3eb', scaleMargins: { top: 0.14, bottom: 0.1 } },
      timeScale: { borderColor: '#e0e3eb', timeVisible: true, secondsVisible: true, rightOffset: 10, barSpacing: 9 },
      localization: { priceFormatter: (v) => v.toFixed(2) }
    });
    chart.current = c;

    const hover = (p) => {
      const list = latest.current.bars;
      const hoveredBar = list[barIndexAt(list, p.time)] || null;
      latest.current.onHover(hoveredBar);
      if(latest.current.flowActive){
        const d=series.current.get('flow:delta');
        const point=d && p.seriesData?.get(d);
        setFlowHover(p.point && main.current ? {
          price:p.paneIndex===0?main.current.coordinateToPrice(p.point.y):null, value:point?.value
        }:null);
      }
      if (p.sourceEvent) latest.current.onCrosshair?.(typeof p.time === 'number' ? p.time : null);
      if (rulerStartRef.current && p.point && main.current) {
        const price = main.current.coordinateToPrice(p.point.y);
        const logical = c.timeScale().coordinateToLogical(p.point.x);
        const time = p.time ?? coordsRef.current?.xToTime(p.point.x);
        if (Number.isFinite(price) && price > 0 && time != null) {
          setRuler({ a: rulerStartRef.current, b: { time, price, logical }, locked: false });
        }
      }
    };
    c.subscribeCrosshairMove(hover);

    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setRender((x) => x + 1);
      });
    };
    scheduleRef.current = schedule;

    const onRangeChange = (range) => {
      schedule();
      if (
        range &&
        range.from < 80 &&
        latest.current.bars.length > 0 &&
        !latest.current.replayMode && !viewportRestoring.current &&
        typeof latest.current.onReachLeftEdge === 'function'
      ) {
        const nowMs = Date.now();
        if (nowMs - leftEdgeCooldown.current > 1200) {
          leftEdgeCooldown.current = nowMs;
          latest.current.onReachLeftEdge();
        }
      }
    };
    c.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);
    let gesture = false;
    let gestureFrame = 0;
    const element = host.current;
    const rememberGesture = () => {
      const context = latest.current.viewportIdentity;
      if (!context || viewportRestoring.current) return;
      cancelAnimationFrame(gestureFrame);
      gestureFrame = requestAnimationFrame(() => {
        gestureFrame = requestAnimationFrame(() => {
          if (latest.current.viewportIdentity !== context || viewportRestoring.current) return;
          const index = previous.current.length - 1;
          const range = c.timeScale().getVisibleLogicalRange();
          if (!range || index < 0) return;
          const anchorIndex = Math.max(0, Math.min(index, Math.floor(range.to)));
          const anchor = previous.current[anchorIndex];
          const scale = c.priceScale('right');
          const viewport = captureViewport(range, index, scale.options().autoScale ? null : scale.getVisibleRange(),
            anchor.close ?? anchor.value, latest.current.logScale);
          if (viewport && range.to < index) viewport.padding = loadViewport(context)?.padding ?? 8;
          if (viewport) saveViewport(context, viewport);
        });
      });
    };
    rememberZoom.current = rememberGesture;
    const beginGesture = () => { gesture = true; };
    const endGesture = () => {
      if (!gesture) return;
      gesture = false;
      rememberGesture();
    };
    const leave = () => latest.current.onCrosshair?.(null);
    element.addEventListener('pointerdown', beginGesture);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('wheel', rememberGesture, { passive: true });
    element.addEventListener('dblclick', rememberGesture);
    window.addEventListener('pointerup', endGesture);
    // DrawingManager listens on window, including when a native dialog has
    // focus. Let the focused control handle the event before it reaches there.
    const guardDrawingKeys = (event) => {
      if (!['Backspace', 'Delete', 'Escape'].includes(event.key)) return;
      if (latest.current.lockAllDrawings || latest.current.replayMode) return;
      if (event.target?.closest?.('select, dialog, [role="dialog"], .modalback') ||
          document.querySelector('dialog[open], [aria-modal="true"], .modalback') ||
          !element.getClientRects().length) event.stopPropagation();
    };
    document.addEventListener('keydown', guardDrawingKeys);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && host.current) ro.observe(host.current);

    const commitManagerNow = () => {
      const dm = dmRef.current;
      if (!dm) return;
      const next = JSON.parse(dm.exportJSON());
      lastSyncedJson.current = JSON.stringify(next);
      latest.current.onCommitDrawings(next);
    };

    onReady({
      screenshot: () => c.takeScreenshot(),
      getCoords: () => coordsRef.current,
      getManager: () => dmRef.current,
      getDrawings: () => (dmRef.current ? JSON.parse(dmRef.current.exportJSON()) : []),
      updateDrawing: (d) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.update(d);
        commitManagerNow();
      },
      bringToFront: (id) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.bringToFront(id);
        commitManagerNow();
      },
      sendToBack: (id) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.sendToBack(id);
        commitManagerNow();
      },
      removeSelected: () => {
        const dm = dmRef.current;
        if (!dm) return;
        const sel = dm.selection();
        for (const id of sel) {
          const item = dm.get(id);
          if (item && !item.locked) dm.remove(id);
        }
      },
      zoomOut: () => {
        const cur = c.timeScale().getVisibleLogicalRange();
        const total = latest.current.bars.length;
        if (!cur || !total) {
          c.timeScale().fitContent();
          latest.current.onZoomChange?.(false);
          return;
        }
        const span = Math.max(20, cur.to - cur.from);
        const center = (cur.from + cur.to) / 2;
        const nextSpan = Math.min(Math.max(total + 16, 120), span * 1.8);
        c.timeScale().setVisibleLogicalRange({
          from: Math.max(-5, center - nextSpan / 2),
          to: Math.min(total + 12, center + nextSpan / 2)
        });
        rememberGesture();
        if (nextSpan >= total * 0.9) latest.current.onZoomChange?.(false);
      },
      scrollToTime: (targetTime) => latest.current.scrollToTime(targetTime),
      addImageFile: async (file) => {
        const dm = dmRef.current;
        if (!dm || !file) return false;
        if (file.size > IMAGE_MAX_BYTES) {
          throw new Error(`Image exceeds ${(IMAGE_MAX_BYTES / 1e6).toFixed(1)} MB limit.`);
        }
        const dataUrl = await readFileAsDataUrl(file);
        const decoded = await decodeImage(dataUrl);
        const ext = (file.name.split('.').pop() || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'png';
        const name = `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        try {
          localStorage.setItem(IMG_STORAGE_PREFIX + name, dataUrl);
        } catch {
          // Best-effort persistence across reloads; in-memory cache still works for this session.
        }
        cacheImage(name, decoded);
        dm.addImage({ name, width: decoded.width, height: decoded.height });
        commitManagerNow();
        return true;
      }
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      cancelAnimationFrame(gestureFrame);
      rememberZoom.current = noop;
      cancelAnimationFrame(restoreFrame.current);
      viewportRestoring.current = false;
      lastFit.current = '';
      element.removeEventListener('pointerdown', beginGesture);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('wheel', rememberGesture);
      element.removeEventListener('dblclick', rememberGesture);
      window.removeEventListener('pointerup', endGesture);
      document.removeEventListener('keydown', guardDrawingKeys);
      ro?.disconnect();
      c.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      markersApiRef.current?.detach?.();
      markersApiRef.current = null;
      dmRef.current?.destroy();
      dmRef.current = null;
      c.remove();
      chart.current = null;
      main.current = null;
      series.current.clear();
      studyData.current.clear();
      series.current.signature = undefined;
      hlinesRef.current = [];
    };
  }, [onReady]);

  // Apply theme, grid, timeframe formatting, and price scale modes (invert / log).
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const light = theme === 'light';
    const { toUtc } = goldHistoryClock(clockId);
    const displayDate = time => chartDate(typeof time === 'number' ? toUtc(time) : time);
    const dateTime = new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'medium' });
    const formatters = [
      { year: 'numeric' }, { month: 'short' }, { day: 'numeric' },
      { hour: '2-digit', minute: '2-digit' }, { hour: '2-digit', minute: '2-digit', second: '2-digit' }
    ].map((options) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', ...options }));
    c.applyOptions({
      localization: { priceFormatter: (v) => v.toFixed(digits),
        timeFormatter: (time) => dateTime.format(displayDate(time)) },
      layout: { background: { color: light ? '#ffffff' : '#151922' }, textColor: light ? '#475164' : '#c1cad8' },
      grid: { vertLines: { visible: grid, color: light ? '#eef0f4' : '#232935' }, horzLines: { visible: grid, color: light ? '#eef0f4' : '#232935' } },
      crosshair: {
        vertLine: { color: light ? '#9598a1' : '#5d606b', labelBackgroundColor: light ? '#131722' : '#2a2e39' },
        horzLine: { color: light ? '#9598a1' : '#5d606b', labelBackgroundColor: light ? '#131722' : '#2a2e39' }
      },
      rightPriceScale: {
        borderColor: light ? '#e0e3eb' : '#2a2e39',
        invertScale,
        mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal
      },
      timeScale: { borderColor: light ? '#e0e3eb' : '#2a2e39', secondsVisible: frame === '30s',
        tickMarkFormatter: (time, type) => formatters[type]?.format(displayDate(time)) ?? null }
    });
    scheduleRef.current();
  }, [theme, grid, frame, digits, invertScale, logScale, zone, clockId]);

  // Build main series & attach DrawingManager per series lifecycle.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    markersApiRef.current?.detach?.();
    markersApiRef.current = null;
    dmRef.current?.destroy();
    dmRef.current = null;
    if (main.current) c.removeSeries(main.current);
    previous.current = [];
    const s = createMainSeriesForKind(c, kind, theme);
    main.current = s;
    markersApiRef.current = createSeriesMarkers(s, []);
    coordsRef.current = makeCoords(c, s, () => latest.current.bars);

    const dm = new DrawingManager(c, s, {
      bars: () => latest.current.bars,
      magnet: latest.current.magnet || 'off',
      interval: frameToInterval(latest.current.frame),
      stayInDrawingMode: !!latest.current.stayInDrawingMode,
      dragToPlace: true,
      clampToPane: true,
      touchHitTolerance: 22,
      interactive: !latest.current.replayMode && !latest.current.lockAllDrawings && latest.current.tool !== 'zoom-in',
      timeInfo: () => ({
        timeZone: latest.current.zone || 'UTC',
        intraday: !['1D', '1W', '1M', '3M', '6M', '1Y'].includes(latest.current.frame)
      }),
      formatLabel: (label) => {
        const { digits, quoteCurrency } = latest.current;
        const pnlText = Number.isFinite(label.pnl)
          ? ` · ${label.pnl >= 0 ? '+' : '−'}${Math.abs(label.pnl).toFixed(2)}${quoteCurrency ? ' ' + quoteCurrency : ''}`
          : '';
        if (label.id === 'position-middle') {
          return `Qty ${label.qty.toFixed(2)} · R:R ${label.ratio.toFixed(2)}${pnlText}`;
        }
        if (label.id === 'position-target' || label.id === 'position-stop') {
          const tag = label.id === 'position-target' ? 'TP' : 'SL';
          return `${tag} ${label.distance.toFixed(digits)} (${label.percent.toFixed(2)}%)${pnlText}`;
        }
        return undefined;
      }
    });
    dmRef.current = dm;

    let commitQueued = false;
    const commitFromManager = () => {
      if (suppressRef.current || !dmRef.current) return;
      const exported = dmRef.current.exportJSON();
      if (exported === lastSyncedJson.current) return;
      lastSyncedJson.current = exported;
      try {
        latest.current.onCommitDrawings(JSON.parse(exported));
      } catch {}
    };

    const offs = [
      dm.on('tool', (nextKind) => {
        if (!suppressRef.current) latest.current.onToolChange(nextKind || 'cursor');
      }),
      dm.on('visibility', (vis) => {
        if (!suppressRef.current) latest.current.onShowDrawingsChange(vis);
      }),
      dm.on('selection', (ids) => {
        if (!suppressRef.current) latest.current.onSelectionChange([...ids]);
      }),
      dm.on('textEdit', (d, pt) => {
        if (!d.locked && !latest.current.replayMode) {
          setEditingCell(null);
          setEditingText({ id: d.id, text: d.text || '', x: pt.x, y: pt.y });
        }
      }),
      dm.on('tableEdit', (d, cell, rect) => {
        if (!d.locked && !latest.current.replayMode && Array.isArray(cell)) {
          setEditingText(null);
          const curVal = d.style?.tableCells?.[cell[0]]?.[cell[1]] ?? '';
          setEditingCell({ id: d.id, cell, rect, text: String(curVal) });
        }
      }),
      dm.on('add', (d) => {
        if (suppressRef.current) return;
        if ((d.kind === 'long-position' || d.kind === 'short-position') && d.style?.riskDisplayMode !== 'money') {
          const enriched = {
            ...d,
            style: {
              ...d.style,
              accountSize: latest.current.account,
              lotSize: 1,
              qtyPrecision: '2',
              riskDisplayMode: 'money',
              riskAmount: latest.current.riskBudget
            }
          };
          dm.update(enriched);
        }
      }),
      dm.on('gestureEnd', () => {
        commitFromManager();
      }),
      dm.on('remove', () => {
        if (suppressRef.current || commitQueued) return;
        commitQueued = true;
        queueMicrotask(() => {
          commitQueued = false;
          commitFromManager();
        });
      })
    ];

    // Hydrate current drawings after series/manager rebuild.
    suppressRef.current = true;
    try {
      const activeList = latest.current.replayMode
        ? latest.current.drawings.filter((d) => tvDrawingVisible(d, latest.current.replayCutoff))
        : latest.current.drawings;
      dm.importJSON(activeList);
      lastSyncedJson.current = dm.exportJSON();
      dm.setDrawingsVisible(latest.current.showDrawings);
      if (latest.current.tool && latest.current.tool !== 'cursor' && latest.current.tool !== 'zoom-in' && !latest.current.replayMode) {
        dm.setTool(
          latest.current.tool,
          latest.current.tool === 'font-icon' && latest.current.activeGlyph ? { glyph: latest.current.activeGlyph } : undefined
        );
      }
    } finally {
      suppressRef.current = false;
    }

    scheduleRef.current();
    return () => {
      for (const off of offs) off();
      markersApiRef.current?.detach?.();
      markersApiRef.current = null;
      dm.destroy();
      if (dmRef.current === dm) dmRef.current = null;
    };
  }, [kind]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !showIndicators || !sessionRanges?.enabled || !supportsSessions(frame, kind)) return;
    const layer = sessionRangeLayer(chart.current, target, sessionRanges, clockId, theme === 'dark', digits,
      () => latest.current.history);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [kind, frame, sessionRanges, clockId, theme, digits, showIndicators]);

  // The drawing manager uses the series minimum move for price snapping.
  // A chart-wide label formatter alone leaves this at 0.01 for FX pairs.
  useEffect(() => {
    main.current?.applyOptions({
      priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits },
      ...(CUSTOM_SERIES_FACTORIES[kind] ? { textColor: theme === 'light' ? '#434651' : '#b2b5be' } : {})
    });
    dmRef.current?.redraw();
  }, [digits, quoteCurrency, theme, kind]);

  // Sync DrawingManager reactive options without recreating it.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) return;
    dm.setMagnet(magnet || 'off');
    dm.setStayInDrawingMode(!!stayInDrawingMode);
    dm.setInterval(frameToInterval(frame));
    dm.setInteractive(!replayMode && !lockAllDrawings && tool !== 'zoom-in');
    suppressRef.current = true;
    try {
      if (dm.drawingsVisible() !== showDrawings) dm.setDrawingsVisible(showDrawings);
    } finally {
      suppressRef.current = false;
    }
  }, [magnet, stayInDrawingMode, frame, replayMode, lockAllDrawings, showDrawings, tool]);

  // Sync armed tool & active glyph from React toolbar/shortcuts -> DrawingManager.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) return;
    const desired = !replayMode && tool && tool !== 'cursor' && tool !== 'zoom-in' ? tool : null;
    const needsGlyphUpdate = desired === 'font-icon' && activeGlyph;
    if (dm.tool() !== desired || needsGlyphUpdate) {
      suppressRef.current = true;
      try {
        dm.setTool(desired, needsGlyphUpdate ? { glyph: activeGlyph } : undefined);
      } finally {
        suppressRef.current = false;
      }
    }
  }, [tool, activeGlyph, replayMode]);

  // Sync external drawing state (mount hydration, undo/redo, sidebar edits, replay cutoff) -> DrawingManager.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) return;
    const effective = replayMode ? drawings.filter((d) => tvDrawingVisible(d, replayCutoff)) : drawings;
    const json = JSON.stringify(effective);
    if (json === lastSyncedJson.current) return;
    suppressRef.current = true;
    try {
      const prevSel = dm.selection();
      dm.importJSON(effective);
      lastSyncedJson.current = dm.exportJSON();
      if (!replayMode && prevSel.length) {
        const kept = prevSel.filter((id) => dm.get(id));
        if (kept.length) dm.select(kept);
      }
    } finally {
      suppressRef.current = false;
    }
  }, [drawings, replayMode, replayCutoff]);

  // Sync selectedIds from sidebar Draw list -> DrawingManager.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm || replayMode) return;
    const cur = dm.selection();
    if (cur.length === selectedIds.length && cur.every((id, i) => id === selectedIds[i])) return;
    suppressRef.current = true;
    try {
      dm.select(selectedIds.filter((id) => dm.get(id)));
    } finally {
      suppressRef.current = false;
    }
  }, [selectedIds, replayMode, kind]);

  // Update candle/bar series data across all 21 chart styles.
  const previousView = useRef(null);
  useEffect(() => {
    const c = chart.current;
    const s = main.current;
    if (!c || !s) return;
    // Plain OHLC series accept broker candles directly and retain shared history
    // references. Only derived series require a freshly transformed buffer.
    const data = plain ? bars : transformBarsForKind(kind, bars);
    if (kind === 'Baseline' && data.length) {
      const midPrice = (data[0].value + data.at(-1).value) / 2;
      s.applyOptions({ baseValue: { type: 'price', price: midPrice } });
    }
    const old = previous.current;
    const ts = c.timeScale();
    const range = ts.getVisibleLogicalRange();
    const fit = `${viewportIdentity}:${frame}:${resetKey}:${kind}`;
    const changedFrame = lastFrame.current !== frame;
    const following = range && range.to >= old.length - 2;
    const sameFrame = !changedFrame && old.length;
    const isComplex = Boolean(CUSTOM_SERIES_FACTORIES[kind]) || ['Hollow candles', 'Columns', 'Renko', 'Line break', 'Range'].includes(kind);
    const tail = !isComplex && sameFrame && data.length <= old.length + 8 &&
      lastFit.current === fit && seriesChange(old, data) === 'tail';
    if (tail) {
      for (const item of data.slice(old.length - 1)) s.update(item);
    } else {
      s.setData(data);
      if (range && sameFrame && data.length && lastFit.current === fit && !replayMode && !viewportRestoring.current) {
        const oldIndex = Math.max(0, Math.min(old.length - 1, Math.floor(range.from)));
        const anchor = old[oldIndex]?.time;
        const newIndex = barIndexAt(data, anchor);
        if (following && data.at(-1)?.time > old.at(-1)?.time) {
          const shift = data.length - old.length;
          ts.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
        }
        else if (newIndex >= 0) {
          const shift = newIndex - oldIndex;
          ts.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
        }
      }
    }
    if (!data.length) {
      lastFit.current = '';
      cancelAnimationFrame(restoreFrame.current);
      viewportRestoring.current = false;
    } else if (lastFit.current !== fit) {
      lastFit.current = fit;
      const view = { key: viewportIdentity, resetKey, replay: replayMode, frame };
      const saved = viewportForFit(previousView.current, view);
      previousView.current = view;
      viewportRestoring.current = true;
      cancelAnimationFrame(restoreFrame.current);
      restoreFrame.current = requestAnimationFrame(() => {
        if (chart.current !== c || lastFit.current !== fit) return;
        const plotted = previous.current;
        const last = plotted.at(-1);
        if (last) {
          const { range: target, priceRange } = restoreViewport(saved, plotted.length - 1, last.close ?? last.value, logScale);
          const scale = c.priceScale('right');
          if (priceRange) scale.setVisibleRange(priceRange);
          else scale.setAutoScale(true);
          ts.setVisibleLogicalRange(target);
        }
        viewportRestoring.current = false;
      });
    } else if (replayMode && following && data.length !== old.length) {
      // Follow a seek or a step in either direction. A one-second animation
      // per step makes the screen lag behind the playback cursor at 4×/8×.
      const shift = data.length - old.length;
      ts.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
    }
    previous.current = data;
    lastFrame.current = frame;
    dmRef.current?.redraw();
    scheduleRef.current();
  }, [bars, kind, frame, resetKey, replayMode, viewportIdentity, logScale]);

  useEffect(() => {
    const jump = pendingJump.current;
    if (!jump) return;
    pendingJump.current = null;
    if (jump.key === windowKey) latest.current.scrollToTime(jump.time);
  }, [bars, windowKey]);

  useEffect(() => {
    if (!chart.current || !main.current) return;
    if (linkedTime === undefined) {
      if (linkedWasSet.current) chart.current.clearCrosshairPosition();
      linkedWasSet.current = false;
      return;
    }
    const item = linkedCandle(previous.current, linkedTime, frame);
    if (item) chart.current.setCrosshairPosition(item.close ?? item.value, item.time, main.current);
    else chart.current.clearCrosshairPosition();
    linkedWasSet.current = Boolean(item);
  }, [linkedTime, frame, viewportIdentity, bars, kind]);

  const lastLiveKey = useRef(liveKey);
  useEffect(() => {
    if (lastLiveKey.current === liveKey) return;
    lastLiveKey.current = liveKey;
    const c = chart.current;
    const last = previous.current.at(-1);
    if (!c || !last) return;
    const price = last.close ?? last.value;
    const scale = c.priceScale('right');
    const current = scale.getVisibleRange();
    const saved = restoreViewport(loadViewport(viewportIdentity), previous.current.length - 1, price, logScale);
    if (current && (price < current.from || price > current.to)) {
      if (saved.priceRange) scale.setVisibleRange(saved.priceRange);
      else scale.setAutoScale(true);
    }
    const width=c.timeScale().width();
    const space=columns?(profileWidth(width,columns)+22)/c.timeScale().options().barSpacing:0;
    c.timeScale().scrollToPosition(Math.max(space,saved.range.to - (previous.current.length - 1)), !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [liveKey, viewportIdentity, logScale]);

  // Keep the latest candle clear of the profile on initial fit. Subsequent
  // user pans are left alone, including views of historical candles.
  const reserved=useRef(null);
  const chartWidth=host.current?.clientWidth||0;
  useEffect(()=>{
    const id=requestAnimationFrame(()=>{
      const c=chart.current, last=previous.current.length-1;
      if(!c || last<0)return;
      const ts=c.timeScale(),range=ts.getVisibleLogicalRange();
      if(!range || range.to<last-1)return;
      const width=ts.width(), spacing=ts.options().barSpacing;
      const minPad=Math.min((range.to-range.from)*.44,(profileWidth(width,columns)+26)/spacing);
      const current=range.to-last;
      const held=reserved.current;
      const original=held?.key===viewportIdentity && Math.abs(current-held.pad)<1 ? held.original : current;
      const pad=columns?Math.max(original,minPad):original;
      if(Math.abs(pad-current)>.2) ts.scrollToPosition(pad,false);
      reserved.current=columns?{key:viewportIdentity,pad,original}:null;
    });
    return ()=>cancelAnimationFrame(id);
  },[columns,viewportIdentity,kind,resetKey,chartWidth,Boolean(bars.length)]);

  useEffect(()=>{
    if (!flow.active || flow.config.mode!=='visible' || !chart.current) return;
    const ts=chart.current.timeScale();
    const update=()=>setVisible(ts.getVisibleRange());
    update();
    ts.subscribeVisibleTimeRangeChange(update);
    return ()=>ts.unsubscribeVisibleTimeRangeChange(update);
  },[flow.active,flow.config.mode,frame,kind]);

  useEffect(()=>{
    const target=main.current;
    if(!flow.data || !target || !chart.current) return;
    const layer=flowLayer(chart.current,target,flow.data,flow.config,theme==='dark',()=>latest.current.bars);
    target.attachPrimitive(layer);
    return ()=>{ if(main.current===target) target.detachPrimitive(layer); };
  },[flow.data,flow.config,theme,kind,digits,quoteCurrency]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldChampion.data || goldChampion.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldChampion.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldChampion.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldQuadM5.data || goldQuadM5.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldQuadM5.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldQuadM5.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldFusion.data || goldFusion.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldFusion.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldFusion.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldSprint30.data || goldSprint30.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldSprint30.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldSprint30.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldApex6r.data || goldApex6r.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldApex6r.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldApex6r.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldShiftScalp.data || goldShiftScalp.data.status === 'history') return;
    const layer = goldChampionLayer(chart.current, target, goldShiftScalp.data, frame, theme === 'dark', () => latest.current.bars, digits);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldShiftScalp.data, frame, kind, theme, digits]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !goldSession.data?.sessions.length) return;
    const layer = goldSessionLayer(chart.current, target, goldSession.data, frame, theme === 'dark', () => latest.current.bars);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldSession.data, frame, kind, theme]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || (!goldLiquidity.data?.range && !goldLiquidity.data?.sweeps?.length)) return;
    const layer = goldLiquidityLayer(chart.current, target, goldLiquidity.data, frame, theme === 'dark', () => latest.current.bars);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [goldLiquidity.data, frame, kind, theme]);

  useEffect(() => {
    const target = main.current;
    if (!target || !chart.current || !zoneBot || replayMode) return;
    const layer = xauBotLayer(chart.current, target, zoneBot, frame, theme === 'dark', () => latest.current.bars);
    target.attachPrimitive(layer);
    return () => { if (main.current === target) target.detachPrimitive(layer); };
  }, [zoneBot, frame, kind, theme, replayMode]);

  useEffect(()=>{
    if(!fitRange || !chart.current || !bars.length) return;
    if(!flow.active || frame!==fitRange.frame) {setFitRange(null);return;}
    if(bars[0].time>fitRange.start && !replayMode && bars.length<30000 && orderFlow?.olderAvailable!==false){
      if(requestedHistory.current===bars[0].time)return;
      requestedHistory.current=bars[0].time;
      onReachLeftEdge?.();
      return;
    }
    if(fitRange.end<=bars[0].time || fitRange.start>=nextBucket(bars.at(-1).time,frame)){
      orderFlow?.notice?.('The profile is outside the available candles.');
      setFitRange(null);return;
    }
    const first=Math.max(0,bars.findIndex(b=>b.time>=fitRange.start));
    const end=bars.findIndex(b=>b.time>=fitRange.end);
    const count=Math.max(8,(end<0?bars.length:end)-first);
    const c=chart.current;
    c.priceScale('right').setAutoScale(true);
    const w=c.timeScale().width();
    const space=columns?Math.min(.44,(profileWidth(w,columns)+25)/Math.max(1,w)):.05;
    c.timeScale().setVisibleLogicalRange({from:first-2,to:first+count/(1-space)});
    setFitRange(null);
  },[bars,frame,fitRange,flow.active,columns,onReachLeftEdge,replayMode,orderFlow?.olderAvailable]);

  // Pine results arrive independently. Price ticks alone must not resubmit an
  // unchanged script's entire plot history to the chart.
  const hasBars = bars.length > 0;
  const studyBars = showIndicators && (localIndicators.length || (flow.config.delta && flow.data?.delta.length)) ? history : empty;
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const desired = new Map();
    const hlinesToAttach = [];
    let pane = 0;

    if (showIndicators) {
      if(flow.config.delta && flow.data?.delta.length) {
        const cumulative=flow.config.cumulative;
        const data=deltaSeries(flow.data,studyBars,frame,cumulative);
        if(data.length) desired.set('flow:delta',{
          name:cumulative?'Cumulative quote Δ':'Quote Δ',color:'#7772d9',hist:!cumulative,
          lineWidth:2,data,paneIndex:++pane
        });
      }
      for (const i of localIndicators) {
        const items = indicator(i.id, studyBars, i.period);
        if (items.some((x) => x.pane)) pane++;
        for (const v of items) {
          desired.set('ind:' + i.id + ':' + v.name, { ...v, lineWidth: 1, paneIndex: v.pane ? pane : 0 });
        }
      }

      for (const pOut of pineOutputs) {
        if (!pOut || !pOut.plots) continue;
        const hasPanePlots = pOut.plots.some((pl) => pl.pane);
        if (hasPanePlots) pane++;
        const scriptPane = hasPanePlots ? pane : 0;
        let firstPaneKey = null;

        for (const pl of pOut.plots) {
          if (!pl.data?.length) continue;
          const key = `pine:${pOut.scriptId}:${pl.id}`;
          const pIdx = pl.pane ? scriptPane : 0;
          if (pl.pane && !firstPaneKey) firstPaneKey = key;
          desired.set(key, {
            name: pl.title || 'Pine',
            color: pl.color || '#2962ff',
            hist: Boolean(pl.hist),
            lineWidth: Math.max(1, Math.min(4, Number(pl.lineWidth) || 2)),
            data: pineLineData(pl),
            paneIndex: pIdx
          });
        }

        if (Array.isArray(pOut.hlines)) {
          for (const hl of pOut.hlines) {
            if (!Number.isFinite(hl.price)) continue;
            hlinesToAttach.push({
              targetKey: hasPanePlots ? firstPaneKey : '__main__',
              price: hl.price,
              color: hl.color || '#787b86',
              title: hl.title || ''
            });
          }
        }
      }
    }

    const signature = [...desired]
      .map(([k, v]) => `${k}:${v.name}:${v.paneIndex}:${v.hist ? 1 : 0}:${v.color}:${v.lineWidth}`)
      .join('|');

    if (series.current.signature !== signature) {
      // Remove existing hlines first
      for (const { target, line } of hlinesRef.current) {
        try {
          target.removePriceLine(line);
        } catch {}
      }
      hlinesRef.current = [];
      for (const s of [...series.current.values()].reverse()) {
        try {
          c.removeSeries(s);
        } catch {}
      }
      series.current.clear();
      studyData.current.clear();
      for (const [key, v] of desired) {
        const s = c.addSeries(
          v.hist ? HistogramSeries : LineSeries,
          {
            color: v.color,
            title: v.name,
            priceLineVisible: false,
            lastValueVisible: false,
            ...(!v.hist ? { lineWidth: v.lineWidth || 1 } : {}),
            ...(key==='flow:delta'?{priceFormat:{type:'price',precision:0,minMove:1}}:{})
          },
          v.paneIndex
        );
        series.current.set(key, s);
      }
      series.current.signature = signature;
      if(desired.has('flow:delta')) c.panes()[1]?.setStretchFactor(c.panes()[0].getStretchFactor()*.24);
    }

    for (const [k, v] of desired) {
      const target = series.current.get(k);
      const prior = studyData.current.get(k);
      const cut = firstAtOrAfter(v.data, firstShown);
      const data = cut ? v.data.slice(cut) : v.data;
      if (prior === data) continue;
      if (prior && data.length <= prior.length + 8 && seriesChange(prior, data) === 'tail') {
        for (let i = prior.length - 1; i < data.length; i++) target.update(data[i]);
      } else target.setData(data);
      studyData.current.set(k, data);
    }

    scheduleRef.current();
    const lastLines = hlinesRef.current;
    if (hlinesToAttach.length === lastLines.length && hlinesToAttach.every((hl, i) => {
      const prev = lastLines[i];
      const target = hl.targetKey === '__main__' ? main.current : series.current.get(hl.targetKey);
      return target === prev.target && hl.price === prev.price && hl.color === prev.color && hl.title === prev.title;
    })) return;
    // Re-attach hlines cleanly
    for (const { target, line } of hlinesRef.current) {
      try {
        target.removePriceLine(line);
      } catch {}
    }
    hlinesRef.current = [];
    for (const hl of hlinesToAttach) {
      const target = hl.targetKey === '__main__' ? main.current : series.current.get(hl.targetKey);
      if (!target) continue;
      try {
        const line = target.createPriceLine({
          price: hl.price,
          color: hl.color,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: hl.title
        });
        hlinesRef.current.push({ ...hl, target, line });
      } catch {}
    }

  }, [studyBars, localIndicators, showIndicators, pineOutputs, kind, flow.data, flow.config, frame, firstShown]);

  // Marker timestamps only change with Pine output or the chart context.
  useEffect(() => {
    if (markersApiRef.current) {
      const nonTimeKind = ['Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'].includes(kind);
      if (!showIndicators || !hasBars || nonTimeKind) {
        markersApiRef.current.setMarkers([]);
      } else {
        const mergedMarkers = [];
        for (const pOut of pineOutputs) {
          if (Array.isArray(pOut?.markers)) {
            for (const m of pOut.markers) {
              if (Number.isFinite(m.time) && m.time >= firstShown) mergedMarkers.push(m);
            }
          }
        }
        mergedMarkers.sort((a, b) => a.time - b.time);
        markersApiRef.current.setMarkers(mergedMarkers);
      }
    }

  }, [hasBars, showIndicators, pineOutputs, kind, firstShown]);

  // Clear inline editors, ruler, and zoom drag on Escape / frame / tool change.
  useEffect(() => {
    setEditingText(null);
    setEditingCell(null);
    rulerStartRef.current = null;
    setRuler(null);
    zoomStartRef.current = null;
    setZoomBox(null);
  }, [frame, tool]);

  useEffect(() => {
    const fn = (e) => {
      if (e.key === 'Escape' && (editingText || editingCell || rulerStartRef.current || ruler || zoomStartRef.current || zoomBox)) {
        setEditingText(null);
        if (editingCell) {
          dmRef.current?.endTableEdit?.();
          setEditingCell(null);
        }
        rulerStartRef.current = null;
        setRuler(null);
        zoomStartRef.current = null;
        setZoomBox(null);
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [editingText, editingCell, ruler, zoomBox]);

  // Interactive Zoom In drag-box & TradingView Shift+Click quick measure ruler.
  function handleHostPointerDownCapture(e) {
    if (e.button !== 0 || !host.current || !chart.current || !main.current) return;
    if (e.target.closest('[data-chart-control], dialog')) return;

    if (tool === 'zoom-in') {
      e.stopPropagation();
      e.preventDefault();
      const rect = host.current.getBoundingClientRect();
      const startX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const startY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      zoomStartRef.current = { x: startX, y: startY };
      setZoomBox({ left: startX, top: startY, w: 1, h: 1 });

      const onMove = (ev) => {
        if (!zoomStartRef.current || !host.current) return;
        const r = host.current.getBoundingClientRect();
        const curX = Math.max(0, Math.min(r.width, ev.clientX - r.left));
        const curY = Math.max(0, Math.min(r.height, ev.clientY - r.top));
        setZoomBox({
          left: Math.min(zoomStartRef.current.x, curX),
          top: Math.min(zoomStartRef.current.y, curY),
          w: Math.max(1, Math.abs(curX - zoomStartRef.current.x)),
          h: Math.max(1, Math.abs(curY - zoomStartRef.current.y))
        });
      };

      const onUp = (ev) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const start = zoomStartRef.current;
        zoomStartRef.current = null;
        setZoomBox(null);
        if (!start || !host.current || !chart.current) return;
        const r = host.current.getBoundingClientRect();
        const endX = Math.max(0, Math.min(r.width, ev.clientX - r.left));
        if (Math.abs(endX - start.x) >= 12) {
          const ts = chart.current.timeScale();
          const l1 = ts.coordinateToLogical(Math.min(start.x, endX));
          const l2 = ts.coordinateToLogical(Math.max(start.x, endX));
          if (l1 != null && l2 != null && l2 - l1 >= 2) {
            ts.setVisibleLogicalRange({ from: l1, to: l2 });
            rememberZoom.current();
            latest.current.onZoomChange?.(true);
          }
        }
        if (!latest.current.stayInDrawingMode) {
          latest.current.onToolChange?.('cursor');
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    if (replayMode || tool !== 'cursor') return;
    if (rulerStartRef.current) {
      e.stopPropagation();
      rulerStartRef.current = null;
      setRuler(null);
      return;
    }
    if (ruler?.locked) {
      setRuler(null);
      return;
    }
    if (!e.shiftKey) return;
    const rect = host.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const price = main.current.coordinateToPrice(y);
    const logical = chart.current.timeScale().coordinateToLogical(x);
    const time = coordsRef.current?.xToTime(x);
    if (!Number.isFinite(price) || price <= 0 || time == null) return;
    e.stopPropagation();
    const anchor = { time, price, logical };
    rulerStartRef.current = anchor;
    setRuler({ a: anchor, b: anchor, locked: false });
  }

  void render;
  const c = chart.current;
  const s = main.current;
  const width = host.current?.clientWidth || 0;
  const plotWidth = Math.max(0, width - (c?.priceScale('right').width() || 60));
  const height = c?.panes()[0]?.getHeight() || host.current?.clientHeight || 0;

  const primaryId = selectedIds.length === 1 ? selectedIds[0] : null;
  const active = showDrawings && !replayMode && tool === 'cursor' && primaryId ? drawings.find((d) => d.id === primaryId) : null;

  function patchActive(styleOrFields) {
    if (!active || !dmRef.current) return;
    const next = styleOrFields.stylePatch
      ? { ...active, style: { ...active.style, ...styleOrFields.stylePatch } }
      : { ...active, ...styleOrFields };
    dmRef.current.update(next);
    const list = JSON.parse(dmRef.current.exportJSON());
    lastSyncedJson.current = JSON.stringify(list);
    onCommitDrawings(list);
  }

  function runTableOp(op) {
    if (!active || active.kind !== 'table' || !dmRef.current) return;
    dmRef.current.tableOp(active.id, op);
    const list = JSON.parse(dmRef.current.exportJSON());
    lastSyncedJson.current = JSON.stringify(list);
    onCommitDrawings(list);
  }

  function cloneActive() {
    if (!active || !dmRef.current) return;
    const copy = {
      ...structuredClone(active),
      id: crypto.randomUUID(),
      locked: false,
      points: active.points.map((p) => ({ ...p, time: Number(p.time) + (bars.length > 1 ? bars.at(-1).time - bars.at(-2).time : 300) }))
    };
    const id = dmRef.current.add(copy);
    dmRef.current.select([id]);
    const list = JSON.parse(dmRef.current.exportJSON());
    lastSyncedJson.current = JSON.stringify(list);
    onCommitDrawings(list);
  }

  function commitText() {
    if (editingText && dmRef.current) {
      const target = dmRef.current.get(editingText.id);
      if (target) {
        dmRef.current.update({ ...target, text: editingText.text.slice(0, 200) });
        const list = JSON.parse(dmRef.current.exportJSON());
        lastSyncedJson.current = JSON.stringify(list);
        onCommitDrawings(list);
      }
    }
    setEditingText(null);
  }

  function commitTableCell() {
    if (editingCell && dmRef.current) {
      dmRef.current.setTableCellText(editingCell.id, editingCell.cell, editingCell.text.slice(0, 120));
      dmRef.current.endTableEdit?.();
      const list = JSON.parse(dmRef.current.exportJSON());
      lastSyncedJson.current = JSON.stringify(list);
      onCommitDrawings(list);
    }
    setEditingCell(null);
  }

  const labelPrice = livePrice ?? bars.at(-1)?.close;
  const labelY = Number.isFinite(labelPrice) ? s?.priceToCoordinate(labelPrice) : null;
  const labelColor = stale ? '#64748b' : bars.at(-1)?.close >= bars.at(-1)?.open ? green : red;

  const rulerBox = (() => {
    if (!ruler || !coordsRef.current) return null;
    const x1 = coordsRef.current.timeToX(ruler.a.time);
    const x2 = coordsRef.current.timeToX(ruler.b.time);
    const y1 = coordsRef.current.priceToY(ruler.a.price);
    const y2 = coordsRef.current.priceToY(ruler.b.price);
    if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
    const dp = ruler.b.price - ruler.a.price;
    const pct = (dp / ruler.a.price) * 100;
    const barDiff = Math.round(Math.abs((ruler.b.logical ?? 0) - (ruler.a.logical ?? 0)));
    const mins = Math.round(Math.abs(Number(ruler.b.time) - Number(ruler.a.time)) / 60);
    return {
      left: Math.min(x1, x2),
      top: Math.min(y1, y2),
      w: Math.max(1, Math.abs(x2 - x1)),
      h: Math.max(1, Math.abs(y2 - y1)),
      up: dp >= 0,
      text: `${dp >= 0 ? '+' : ''}${dp.toFixed(digits)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barDiff} bars · ${mins >= 60 ? (mins / 60).toFixed(1) + 'h' : mins + 'm'}`
    };
  })();

  // On-chart Strategy P&L Trade Segments + Max Drawdown Shaded Window + Performance HUD
  const primaryStrategy = showIndicators
    ? pineOutputs.find((p) => p?.backtest?.summary && (p.backtest.trades?.length > 0 || p.backtest.summary.maxDrawdown > 0))
    : null;

  const strategyOverlay = (() => {
    const nonTimeKind = ['Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'].includes(kind);
    if (!primaryStrategy || !coordsRef.current || !plotWidth || !height) return null;
    const { summary, trades } = primaryStrategy.backtest;
    const tradeLines = [];
    if (!nonTimeKind) {
      const maxVisibleTrades = 120;
      const recentTrades = trades.slice(-maxVisibleTrades);
      for (const t of recentTrades) {
        const x1 = coordsRef.current.timeToX(t.entryTime);
        const x2 = coordsRef.current.timeToX(t.exitTime);
        const y1 = coordsRef.current.priceToY(t.entryPrice);
        const y2 = coordsRef.current.priceToY(t.exitPrice);
        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
        if (Math.max(x1, x2) < -20 || Math.min(x1, x2) > plotWidth + 20) continue;
        tradeLines.push({
          id: t.index,
          x1,
          y1,
          x2,
          y2,
          win: t.pnl >= 0,
          label: `${t.pnl >= 0 ? '+$' : '-$'}${Math.abs(t.pnl).toFixed(2)}`
        });
      }
    }

    let ddZone = null;
    if (!nonTimeKind && summary.maxDrawdown > 0 && summary.maxDrawdownPeakTime != null && summary.maxDrawdownTroughTime != null) {
      const px = coordsRef.current.timeToX(summary.maxDrawdownPeakTime);
      const tx = coordsRef.current.timeToX(summary.maxDrawdownTroughTime);
      const ty = summary.maxDrawdownTroughPrice != null ? coordsRef.current.priceToY(summary.maxDrawdownTroughPrice) : height * 0.65;
      if (px != null && tx != null && Math.max(px, tx) >= 0 && Math.min(px, tx) <= plotWidth) {
        const left = Math.max(0, Math.min(px, tx));
        const right = Math.min(plotWidth, Math.max(px, tx));
        const midX = (left + right) / 2;
        ddZone = {
          left,
          width: Math.max(4, right - left),
          badgeX: Math.max(88, Math.min(plotWidth - 88, midX)),
          badgeY: 76,
          troughX: tx,
          troughY: Math.max(24, Math.min(height - 24, ty ?? height * 0.65)),
          label: `Max DD -$${summary.maxDrawdown.toFixed(2)} (-${summary.maxDrawdownPct.toFixed(2)}%)`
        };
      }
    }

    return { summary, title: primaryStrategy.title || 'Strategy', tradeLines, ddZone };
  })();

  const canCreateAlert = active && ['horizontal-line', 'horizontal-ray', 'trend-line', 'ray'].includes(active.kind);

  return (
    <>
    {flow.active && <FlowStrip flow={flow} options={orderFlow} zone={zone} hover={flowHover} onFit={fitFlow}/>}
    <div
      className={'chart-host' + (tool === 'zoom-in' ? ' zoom-cursor' : '')}
      ref={host}
      onPointerDownCapture={handleHostPointerDownCapture}
    >
      {showIndicators && height > 100 && (() => {
        const chips = [];
        if (goldChampionSelected) chips.push({ key: 'champ-multi', el: (top) => <GoldChampionReadings key="champ-multi" mode="multi" study={goldChampion} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldQuadM5Selected) chips.push({ key: 'quad-m5', el: (top) => <GoldChampionReadings key="quad-m5" mode="m5" study={goldQuadM5} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldFusionSelected) chips.push({ key: 'champ-fusion', el: (top) => <GoldChampionReadings key="champ-fusion" mode="fusion" study={goldFusion} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldSprint30Selected) chips.push({ key: 'champ-sprint30', el: (top) => <GoldChampionReadings key="champ-sprint30" mode="sprint30" study={goldSprint30} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldApex6rSelected) chips.push({ key: 'champ-apex6r', el: (top) => <GoldChampionReadings key="champ-apex6r" mode="apex6r" study={goldApex6r} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldShiftScalpSelected) chips.push({ key: 'champ-shift-scalp', el: (top) => <GoldChampionReadings key="champ-shift-scalp" mode="shift-scalp" study={goldShiftScalp} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldSessionSelected) chips.push({ key: 'session', el: (top) => <GoldSessionReadings key="session" study={goldSession} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        if (goldLiquiditySelected) chips.push({ key: 'liquidity', el: (top) => <GoldLiquidityReadings key="liquidity" study={goldLiquidity} top={top} zone={zone} digits={digits} canJump={canJumpToStudy} onJump={scrollToTime} /> });
        return chips.map((item, idx) => item.el(height - 44 - idx * 36));
      })()}
      {strategyOverlay && (
        <svg
          className="strategy-chart-svg"
          width={plotWidth}
          height={height}
          viewBox={`0 0 ${plotWidth} ${height}`}
          aria-hidden="true"
        >
          {strategyOverlay.ddZone && (
            <g className="st-dd-zone">
              <rect
                x={strategyOverlay.ddZone.left}
                y={0}
                width={strategyOverlay.ddZone.width}
                height={height}
                fill="rgba(242, 54, 69, 0.08)"
              />
              <line
                x1={strategyOverlay.ddZone.left}
                y1={0}
                x2={strategyOverlay.ddZone.left}
                y2={height}
                stroke="rgba(242, 54, 69, 0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <line
                x1={strategyOverlay.ddZone.left + strategyOverlay.ddZone.width}
                y1={0}
                x2={strategyOverlay.ddZone.left + strategyOverlay.ddZone.width}
                y2={height}
                stroke="rgba(242, 54, 69, 0.72)"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
              <circle
                cx={strategyOverlay.ddZone.troughX}
                cy={strategyOverlay.ddZone.troughY}
                r="4.5"
                fill="#b91c1c"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <rect
                x={strategyOverlay.ddZone.badgeX - 82}
                y={strategyOverlay.ddZone.badgeY}
                width={164}
                height={20}
                rx={4}
                fill="#b91c1c"
                fillOpacity="0.92"
              />
              <text
                x={strategyOverlay.ddZone.badgeX}
                y={strategyOverlay.ddZone.badgeY + 13.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="10"
                fontWeight="700"
              >
                {strategyOverlay.ddZone.label}
              </text>
            </g>
          )}
          {strategyOverlay.tradeLines.map((tl) => (
            <g key={tl.id}>
              <line
                x1={tl.x1}
                y1={tl.y1}
                x2={tl.x2}
                y2={tl.y2}
                stroke={tl.win ? green : red}
                strokeWidth="1.35"
                strokeDasharray="3 2"
                strokeOpacity="0.78"
              />
              <circle cx={tl.x1} cy={tl.y1} r="2.8" fill={tl.win ? green : red} />
              <circle cx={tl.x2} cy={tl.y2} r="3.2" fill={tl.win ? green : red} stroke="#ffffff" strokeWidth="1" />
              {strategyOverlay.tradeLines.length <= 45 && (
                <g transform={`translate(${tl.x2}, ${Math.max(18, tl.y2 - 14)})`}>
                  <rect
                    x="-30"
                    y="-9"
                    width="60"
                    height="15"
                    rx="3"
                    fill={tl.win ? 'rgba(8, 153, 129, 0.90)' : 'rgba(242, 54, 69, 0.90)'}
                  />
                  <text x="0" y="2" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="700">
                    {tl.label}
                  </text>
                </g>
              )}
            </g>
          ))}
        </svg>
      )}

      <PineTables outputs={showIndicators ? pineOutputs : empty} width={plotWidth} height={height}>
      {strategyOverlay && (
        <div className="strategy-chart-hud" role="status" aria-label="Active strategy performance summary">
          <button
            type="button"
            className="st-hud-title"
            title="Open Strategy Tester report"
            onClick={() => onOpenTester?.()}
          >
            <TvIcon name="strategy" size={13} />
            <span>{strategyOverlay.title}</span>
          </button>
          <span className={'st-hud-item ' + (strategyOverlay.summary.netProfit >= 0 ? 'up' : 'down')}>
            Net {strategyOverlay.summary.netProfit >= 0 ? '+$' : '-$'}
            {Math.abs(strategyOverlay.summary.netProfit).toFixed(2)} ({strategyOverlay.summary.netProfitPct >= 0 ? '+' : ''}
            {strategyOverlay.summary.netProfitPct.toFixed(2)}%)
          </span>
          <span className="st-hud-item up">
            Profit +${strategyOverlay.summary.grossProfit.toFixed(2)} ({strategyOverlay.summary.winningTrades}W)
          </span>
          <span className="st-hud-item down">
            Loss -${strategyOverlay.summary.grossLoss.toFixed(2)} ({strategyOverlay.summary.losingTrades}L)
          </span>
          <button
            type="button"
            className="st-hud-dd down"
            title="Click to jump to Max Drawdown trough on chart"
            disabled={strategyOverlay.summary.maxDrawdownTroughTime == null}
            onClick={() => scrollToTime(strategyOverlay.summary.maxDrawdownTroughTime)}
          >
            Max DD -${strategyOverlay.summary.maxDrawdown.toFixed(2)} (-{strategyOverlay.summary.maxDrawdownPct.toFixed(2)}%)
          </button>
        </div>
      )}
      </PineTables>

      {zoomBox && (
        <div
          className="zoom-box"
          style={{ left: zoomBox.left, top: zoomBox.top, width: zoomBox.w, height: zoomBox.h }}
        />
      )}

      {rulerBox && (
        <div
          className={'quick-ruler ' + (rulerBox.up ? 'up' : 'down')}
          style={{ left: rulerBox.left, top: rulerBox.top, width: rulerBox.w, height: rulerBox.h }}
        >
          <span>{rulerBox.text}</span>
        </div>
      )}

      {active && (
        <div className="object-toolbar" role="toolbar" aria-label="Selected drawing">
          <span className="obj-grip" aria-hidden="true">⋮⋮</span>
          <DrawingStyle drawing={active} compact onChange={(stylePatch) => patchActive({ stylePatch })} />
          <span className="obj-sep" />
          {['text', 'note', 'callout', 'comment', 'price-note', 'pin', 'signpost', 'anchored-text', 'anchored-note', 'tweet', 'idea'].includes(active.kind) && (
            <button
              type="button"
              title="Edit text"
              aria-label="Edit text"
              disabled={active.locked}
              onClick={() => setEditingText({ id: active.id, text: active.text || '', x: plotWidth / 2 - 90, y: 60 })}
            >
              <TvIcon name="text" size={16} />
            </button>
          )}
          {active.kind === 'table' && (
            <>
              <button type="button" className="obj-mini-btn" title="Add row" disabled={active.locked} onClick={() => runTableOp('insert-row')}>
                +R
              </button>
              <button type="button" className="obj-mini-btn" title="Add column" disabled={active.locked} onClick={() => runTableOp('insert-column')}>
                +C
              </button>
              <button type="button" className="obj-mini-btn" title="Delete row" disabled={active.locked} onClick={() => runTableOp('delete-row')}>
                -R
              </button>
              <button type="button" className="obj-mini-btn" title="Delete column" disabled={active.locked} onClick={() => runTableOp('delete-column')}>
                -C
              </button>
            </>
          )}
          {canCreateAlert && onCreateAlert && (
            <button
              type="button"
              title="Create price alert at line"
              aria-label="Create price alert"
              onClick={() => onCreateAlert(active.points[0].price)}
            >
              <TvIcon name="alert-add" size={16} />
            </button>
          )}
          <button type="button" title="Object settings" aria-label="Object settings" onClick={() => onOpenDrawing?.()}>
            <TvIcon name="settings" size={16} />
          </button>
          <button type="button" title="Clone drawing (Ctrl+Drag)" aria-label="Clone drawing" onClick={cloneActive}>
            <TvIcon name="copy" size={16} />
          </button>
          <button
            type="button"
            title={active.hidden ? 'Show' : 'Hide'}
            aria-label={active.hidden ? 'Show' : 'Hide'}
            onClick={() => patchActive({ hidden: !active.hidden })}
          >
            <TvIcon name={active.hidden ? 'eye' : 'eye-off'} size={16} />
          </button>
          <button
            type="button"
            title={active.locked ? 'Unlock' : 'Lock'}
            aria-label={active.locked ? 'Unlock' : 'Lock'}
            onClick={() => patchActive({ locked: !active.locked })}
          >
            <TvIcon name={active.locked ? 'lock' : 'unlock'} size={16} />
          </button>
          <button
            type="button"
            title="Delete object (Del)"
            aria-label="Delete object"
            disabled={active.locked}
            onClick={() => {
              if (!dmRef.current) return;
              dmRef.current.remove(active.id);
            }}
          >
            <TvIcon name="trash" size={16} />
          </button>
        </div>
      )}

      {editingText && (
        <form
          className="inline-drawing-text"
          style={{ left: Math.max(8, Math.min(plotWidth - 230, editingText.x ?? 40)), top: Math.max(52, Math.min(height - 46, editingText.y ?? 60)) }}
          onSubmit={(e) => {
            e.preventDefault();
            commitText();
          }}
        >
          <input
            autoFocus
            aria-label="Drawing text"
            placeholder="Add text"
            maxLength={200}
            value={editingText.text}
            onChange={(e) => setEditingText({ ...editingText, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditingText(null);
              }
            }}
          />
          <button type="submit">Done</button>
        </form>
      )}

      {editingCell && (
        <form
          className="inline-table-cell"
          style={{
            left: Math.max(4, editingCell.rect?.left ?? 40),
            top: Math.max(4, editingCell.rect?.top ?? 60),
            minWidth: Math.max(84, editingCell.rect?.width ?? 100)
          }}
          onSubmit={(e) => {
            e.preventDefault();
            commitTableCell();
          }}
        >
          <input
            autoFocus
            aria-label="Table cell text"
            maxLength={120}
            value={editingCell.text}
            onChange={(e) => setEditingCell({ ...editingCell, text: e.target.value })}
            onBlur={commitTableCell}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                dmRef.current?.endTableEdit?.();
                setEditingCell(null);
              }
            }}
          />
        </form>
      )}

      {labelY != null && labelY >= 0 && labelY <= height && (
        <div className="live-price-layer" style={{ top: labelY, '--price-color': labelColor, '--axis-width': `${Math.max(0, width - plotWidth)}px` }}>
          <div className="live-price-line" />
          <div className="live-price-label">
            <strong>{labelPrice.toFixed(digits)}</strong>
            {countdown && !replayMode && <small>{countdown}</small>}
            {stale && !replayMode && <small>STALE</small>}
          </div>
        </div>
      )}
    </div>
    </>
  );
}
