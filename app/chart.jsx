'use client';
import { useEffect, useRef, useState } from 'react';
import DrawingStyle from './drawing-style';
import { TvIcon } from './tv-icons';
import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, createChart, createSeriesMarkers, CrosshairMode,
  HistogramSeries, LineSeries, LineType, PriceScaleMode
} from 'lightweight-charts';
import {
  cacheImage, decodeImage, DrawingManager, IMAGE_MAX_BYTES, makeCoords, setImageReader
} from 'lightweight-charts-drawing';
import { seriesChange } from '../lib/workspace.mjs';
import { indicator } from '../lib/indicators.mjs';
import { transformBarsForKind } from '../lib/chart-styles.mjs';
import {
  createHighLowSeries, createHlcAreaSeries, createKagiSeries, createPointAndFigureSeries,
  createSessionVolumeProfileSeries, createTpoSeries, createVolumeCandlesSeries, createVolumeFootprintSeries
} from './chart-custom-series';
import { frameToInterval, tvDrawingVisible } from '../lib/tv-drawings.mjs';
import { captureViewport, linkedCandle, loadViewport, restoreViewport, saveViewport, viewportForFit } from '../lib/chart-viewport.mjs';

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
  'Volume footprint': createVolumeFootprintSeries,
  'Time price opportunity': createTpoSeries,
  'Session volume profile': createSessionVolumeProfileSeries,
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
  bars, frame, kind, indicators = empty, showIndicators = true, pineOutputs = empty,
  drawings = empty, onCommitDrawings = noop, tool = 'cursor', onToolChange = noop, activeGlyph = null,
  selectedIds = empty, onSelectionChange = noop, magnet, stayInDrawingMode, lockAllDrawings,
  grid, theme, zone = 'UTC', invertScale = false, logScale = false,
  onHover = noop, onReady = noop, resetKey, showDrawings, onShowDrawingsChange = noop, liveKey,
  replayMode, replayCutoff = null, livePrice, countdown, priceDigits = 2, quoteCurrency,
  stale = false, riskBudget = 10, account = 1000, onOpenDrawing, onCreateAlert,
  onReachLeftEdge, onZoomChange, onOpenTester, viewportKey, linkedTime, onCrosshair
}) {
  const host = useRef(null);
  const chart = useRef(null);
  const main = useRef(null);
  const markersApiRef = useRef(null);
  const dmRef = useRef(null);
  const coordsRef = useRef(null);
  const series = useRef(new Map());
  const hlinesRef = useRef([]);
  const latest = useRef({});
  const previous = useRef([]);
  const lastFrame = useRef(null);
  const barIndex = useRef(new Map());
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
  const [editingText, setEditingText] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [ruler, setRuler] = useState(null);
  const [zoomBox, setZoomBox] = useState(null);
  const rulerStartRef = useRef(null);
  const zoomStartRef = useRef(null);

  latest.current = {
    bars, frame, zone, onHover, tool, onToolChange, activeGlyph, onSelectionChange,
    onShowDrawingsChange, onCommitDrawings, drawings, replayMode, replayCutoff,
    lockAllDrawings, magnet, stayInDrawingMode, riskBudget, account, showDrawings,
    onReachLeftEdge, onZoomChange, viewportIdentity, logScale, onCrosshair, digits, quoteCurrency
  };

  useEffect(() => {
    barIndex.current = new Map(bars.map((b) => [b.time, b]));
  }, [bars]);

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
      const hoveredBar = barIndex.current.get(p.time) || null;
      latest.current.onHover(hoveredBar);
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
      scrollToTime: (targetTime) => {
        const list = latest.current.bars;
        if (!list.length || !Number.isFinite(targetTime)) return;
        let idx = list.findIndex((b) => b.time >= targetTime);
        if (idx < 0) idx = list.length - 1;
        const half = 45;
        c.timeScale().setVisibleLogicalRange({
          from: Math.max(0, idx - half),
          to: Math.min(list.length + 8, idx + half)
        });
      },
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
      series.current.signature = undefined;
      hlinesRef.current = [];
    };
  }, [onReady]);

  // Apply theme, grid, timeframe formatting, and price scale modes (invert / log).
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const light = theme === 'light';
    const dateTime = new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'medium' });
    const formatters = [
      { year: 'numeric' }, { month: 'short' }, { day: 'numeric' },
      { hour: '2-digit', minute: '2-digit' }, { hour: '2-digit', minute: '2-digit', second: '2-digit' }
    ].map((options) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', ...options }));
    c.applyOptions({
      localization: { priceFormatter: (v) => v.toFixed(digits),
        timeFormatter: (time) => dateTime.format(chartDate(time)) },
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
        tickMarkFormatter: (time, type) => formatters[type]?.format(chartDate(time)) ?? null }
    });
    scheduleRef.current();
  }, [theme, grid, frame, digits, invertScale, logScale, zone]);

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
    const data = transformBarsForKind(kind, bars);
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
    const tail = !isComplex && sameFrame && lastFit.current === fit && seriesChange(old, data) === 'tail';
    if (tail) {
      for (const item of data.slice(old.length - 1)) s.update(item);
    } else {
      s.setData(data);
      if (range && sameFrame && data.length && lastFit.current === fit && !replayMode && !viewportRestoring.current) {
        const oldIndex = Math.max(0, Math.min(old.length - 1, Math.floor(range.from)));
        const anchor = old[oldIndex]?.time;
        const newIndex = data.findIndex((x) => x.time === anchor);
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
    c.timeScale().scrollToPosition(saved.range.to - (previous.current.length - 1), !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [liveKey, viewportIdentity, logScale]);

  // Update built-in indicators + Pine Script plots, hlines, and series markers.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const desired = new Map();
    const hlinesToAttach = [];
    let pane = 0;

    if (showIndicators) {
      for (const i of indicators) {
        const items = indicator(i.id, bars, i.period);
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
            data: pl.data,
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
      .map(([k, v]) => `${k}:${v.paneIndex}:${v.hist ? 1 : 0}:${v.color}:${v.lineWidth}`)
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
      for (const [key, v] of desired) {
        const s = c.addSeries(
          v.hist ? HistogramSeries : LineSeries,
          {
            color: v.color,
            title: v.name,
            priceLineVisible: false,
            lastValueVisible: false,
            ...(!v.hist ? { lineWidth: v.lineWidth || 1 } : {})
          },
          v.paneIndex
        );
        series.current.set(key, s);
      }
      series.current.signature = signature;
    }

    for (const [k, v] of desired) {
      series.current.get(k)?.setData(v.data);
    }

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
        hlinesRef.current.push({ target, line });
      } catch {}
    }

    // Merge and sort Pine markers onto main series (skip unmatched bar timestamps on non-time derived charts)
    if (markersApiRef.current) {
      const nonTimeKind = ['Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'].includes(kind);
      if (!showIndicators || !bars.length || nonTimeKind) {
        markersApiRef.current.setMarkers([]);
      } else {
        const mergedMarkers = [];
        for (const pOut of pineOutputs) {
          if (Array.isArray(pOut?.markers)) {
            for (const m of pOut.markers) {
              if (Number.isFinite(m.time)) mergedMarkers.push(m);
            }
          }
        }
        mergedMarkers.sort((a, b) => a.time - b.time);
        markersApiRef.current.setMarkers(mergedMarkers);
      }
    }

    scheduleRef.current();
  }, [bars, indicators, showIndicators, pineOutputs, kind]);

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
    <div
      className={'chart-host' + (tool === 'zoom-in' ? ' zoom-cursor' : '')}
      ref={host}
      onPointerDownCapture={handleHostPointerDownCapture}
    >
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
            onClick={() => {
              const t = strategyOverlay.summary.maxDrawdownTroughTime;
              if (t != null && chart.current && latest.current.bars.length) {
                const list = latest.current.bars;
                let idx = list.findIndex((b) => b.time >= t);
                if (idx < 0) idx = list.length - 1;
                chart.current.timeScale().setVisibleLogicalRange({
                  from: Math.max(0, idx - 45),
                  to: Math.min(list.length + 8, idx + 45)
                });
              }
            }}
          >
            Max DD -${strategyOverlay.summary.maxDrawdown.toFixed(2)} (-{strategyOverlay.summary.maxDrawdownPct.toFixed(2)}%)
          </button>
        </div>
      )}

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
  );
}
