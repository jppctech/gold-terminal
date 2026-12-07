'use client';
import { useEffect, useRef, useState } from 'react';
import DrawingStyle from './drawing-style';
import { TvIcon } from './tv-icons';
import {
  AreaSeries, BarSeries, CandlestickSeries, createChart, CrosshairMode,
  HistogramSeries, LineSeries, PriceScaleMode
} from 'lightweight-charts';
import { DrawingManager, makeCoords } from 'lightweight-charts-drawing';
import { seriesChange } from '../lib/workspace.mjs';
import { heikin, indicator } from '../lib/indicators.mjs';
import { frameToInterval, tvDrawingVisible } from '../lib/tv-drawings.mjs';

const TYPE = {
  Candles: CandlestickSeries,
  Bars: BarSeries,
  Line: LineSeries,
  Area: AreaSeries,
  'Heikin Ashi': CandlestickSeries
};
const green = '#089981';
const red = '#f23645';

export default function MarketChart({
  bars, frame, kind, indicators, drawings, onCommitDrawings, tool, onToolChange,
  selectedIds, onSelectionChange, magnet, stayInDrawingMode, lockAllDrawings,
  grid, theme, zone = 'UTC', invertScale = false, logScale = false,
  onHover, onReady, resetKey, showDrawings, onShowDrawingsChange, liveKey,
  replayMode, replayCutoff = null, livePrice, countdown, priceDigits = 2,
  stale = false, riskBudget = 10, account = 1000, onOpenDrawing, onCreateAlert
}) {
  const host = useRef(null);
  const chart = useRef(null);
  const main = useRef(null);
  const dmRef = useRef(null);
  const coordsRef = useRef(null);
  const series = useRef(new Map());
  const latest = useRef({});
  const previous = useRef([]);
  const lastFrame = useRef(null);
  const barIndex = useRef(new Map());
  const suppressRef = useRef(false);
  const lastSyncedJson = useRef('[]');
  const scheduleRef = useRef(() => {});

  const [render, setRender] = useState(0);
  const [editingText, setEditingText] = useState(null);
  const [ruler, setRuler] = useState(null);
  const rulerStartRef = useRef(null);

  latest.current = {
    bars, frame, zone, onHover, tool, onToolChange, onSelectionChange,
    onShowDrawingsChange, onCommitDrawings, drawings, replayMode, replayCutoff,
    lockAllDrawings, magnet, stayInDrawingMode, riskBudget, account, showDrawings
  };

  useEffect(() => {
    barIndex.current = new Map(bars.map((b) => [b.time, b]));
  }, [bars]);

  // Mount chart instance and lifecycle listeners.
  useEffect(() => {
    const c = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { color: '#ffffff' },
        textColor: '#131722',
        fontFamily: "'Plus Jakarta Sans', 'Trebuchet MS', -apple-system, BlinkMacSystemFont, sans-serif",
        fontSize: 11,
        attributionLogo: true
      },
      grid: { vertLines: { color: '#f0f3fa' }, horzLines: { color: '#f0f3fa' } },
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
    c.timeScale().subscribeVisibleLogicalRangeChange(schedule);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && host.current) ro.observe(host.current);

    onReady({
      screenshot: () => c.takeScreenshot(),
      getCoords: () => coordsRef.current,
      getManager: () => dmRef.current,
      getDrawings: () => (dmRef.current ? JSON.parse(dmRef.current.exportJSON()) : []),
      updateDrawing: (d) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.update(d);
        const next = JSON.parse(dm.exportJSON());
        lastSyncedJson.current = JSON.stringify(next);
        latest.current.onCommitDrawings(next);
      },
      bringToFront: (id) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.bringToFront(id);
        const next = JSON.parse(dm.exportJSON());
        lastSyncedJson.current = JSON.stringify(next);
        latest.current.onCommitDrawings(next);
      },
      sendToBack: (id) => {
        const dm = dmRef.current;
        if (!dm) return;
        dm.sendToBack(id);
        const next = JSON.parse(dm.exportJSON());
        lastSyncedJson.current = JSON.stringify(next);
        latest.current.onCommitDrawings(next);
      },
      removeSelected: () => {
        const dm = dmRef.current;
        if (!dm) return;
        const sel = dm.selection();
        for (const id of sel) {
          const item = dm.get(id);
          if (item && !item.locked) dm.remove(id);
        }
      }
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      c.timeScale().unsubscribeVisibleLogicalRangeChange(schedule);
      dmRef.current?.destroy();
      dmRef.current = null;
      c.remove();
      chart.current = null;
      main.current = null;
      series.current.clear();
      series.current.signature = undefined;
    };
  }, [onReady]);

  // Apply theme, grid, timeframe formatting, and price scale modes (invert / log).
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const light = theme === 'light';
    c.applyOptions({
      localization: { priceFormatter: (v) => v.toFixed(Math.max(0, Math.min(6, priceDigits))) },
      layout: { background: { color: light ? '#ffffff' : '#131722' }, textColor: light ? '#131722' : '#d1d4dc' },
      grid: { vertLines: { visible: grid, color: light ? '#f0f3fa' : '#1e222d' }, horzLines: { visible: grid, color: light ? '#f0f3fa' : '#1e222d' } },
      crosshair: {
        vertLine: { color: light ? '#9598a1' : '#5d606b', labelBackgroundColor: light ? '#131722' : '#2a2e39' },
        horzLine: { color: light ? '#9598a1' : '#5d606b', labelBackgroundColor: light ? '#131722' : '#2a2e39' }
      },
      rightPriceScale: {
        borderColor: light ? '#e0e3eb' : '#2a2e39',
        invertScale,
        mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal
      },
      timeScale: { borderColor: light ? '#e0e3eb' : '#2a2e39', secondsVisible: frame === '30s', rightOffset: 10 }
    });
    scheduleRef.current();
  }, [theme, grid, frame, priceDigits, invertScale, logScale]);

  // Build main series & attach DrawingManager per series lifecycle.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    dmRef.current?.destroy();
    dmRef.current = null;
    if (main.current) c.removeSeries(main.current);
    previous.current = [];
    const s = c.addSeries(
      TYPE[kind],
      {
        ...(kind === 'Line'
          ? { color: green, lineWidth: 2 }
          : kind === 'Area'
            ? { lineColor: green, topColor: '#27b99a55', bottomColor: '#27b99a05', lineWidth: 2 }
            : { upColor: green, downColor: red, borderVisible: false, wickUpColor: green, wickDownColor: red }),
        lastValueVisible: false,
        priceLineVisible: false
      },
      0
    );
    main.current = s;
    coordsRef.current = makeCoords(c, s, () => latest.current.bars);

    const dm = new DrawingManager(c, s, {
      bars: () => latest.current.bars,
      magnet: latest.current.magnet || 'off',
      interval: frameToInterval(latest.current.frame),
      stayInDrawingMode: !!latest.current.stayInDrawingMode,
      dragToPlace: true,
      clampToPane: true,
      touchHitTolerance: 22,
      interactive: !latest.current.replayMode && !latest.current.lockAllDrawings,
      timeInfo: () => ({
        timeZone: latest.current.zone || 'UTC',
        intraday: !['1D', '1W', '1M', '3M', '6M', '1Y'].includes(latest.current.frame)
      }),
      formatLabel: (label) => {
        if (label.id === 'position-middle') {
          const pnlText = label.pnl != null ? ` · ${label.pnl >= 0 ? '+' : '-'}$${Math.abs(label.pnl).toFixed(2)}` : '';
          return `${label.qty.toFixed(2)} oz · R:R ${label.ratio.toFixed(2)}${pnlText}`;
        }
        if (label.id === 'position-target' || label.id === 'position-stop') {
          const tag = label.id === 'position-target' ? 'TP' : 'SL';
          return `${tag}: ${label.distance.toFixed(2)} (${label.percent.toFixed(2)}%) · ${label.pnl >= 0 ? '+' : '-'}$${Math.abs(label.pnl).toFixed(2)}`;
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
          setEditingText({ id: d.id, text: d.text || '', x: pt.x, y: pt.y });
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
      if (latest.current.tool && latest.current.tool !== 'cursor' && !latest.current.replayMode) {
        dm.setTool(latest.current.tool);
      }
    } finally {
      suppressRef.current = false;
    }

    scheduleRef.current();
    return () => {
      for (const off of offs) off();
      dm.destroy();
      if (dmRef.current === dm) dmRef.current = null;
    };
  }, [kind]);

  // Sync DrawingManager reactive options without recreating it.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) return;
    dm.setMagnet(magnet || 'off');
    dm.setStayInDrawingMode(!!stayInDrawingMode);
    dm.setInterval(frameToInterval(frame));
    dm.setInteractive(!replayMode && !lockAllDrawings);
    suppressRef.current = true;
    try {
      if (dm.drawingsVisible() !== showDrawings) dm.setDrawingsVisible(showDrawings);
    } finally {
      suppressRef.current = false;
    }
  }, [magnet, stayInDrawingMode, frame, replayMode, lockAllDrawings, showDrawings]);

  // Sync armed tool from React toolbar/shortcuts -> DrawingManager.
  useEffect(() => {
    const dm = dmRef.current;
    if (!dm) return;
    const desired = !replayMode && tool && tool !== 'cursor' ? tool : null;
    if (dm.tool() !== desired) {
      suppressRef.current = true;
      try {
        dm.setTool(desired);
      } finally {
        suppressRef.current = false;
      }
    }
  }, [tool, replayMode]);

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
  }, [selectedIds, replayMode]);

  // Update candle series data.
  const lastFit = useRef('');
  useEffect(() => {
    const c = chart.current;
    const s = main.current;
    if (!c || !s) return;
    const b = kind === 'Heikin Ashi' ? heikin(bars) : bars;
    const data =
      kind === 'Line' || kind === 'Area'
        ? b.map((x) => ({ time: x.time, value: x.close }))
        : b.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
    const old = previous.current;
    const ts = c.timeScale();
    const range = ts.getVisibleLogicalRange();
    const fit = frame + ':' + resetKey;
    const changedFrame = lastFrame.current !== frame;
    const following = range && range.to >= old.length - 2;
    const sameFrame = !changedFrame && old.length;
    const tail = sameFrame && seriesChange(old, data) === 'tail';
    if (tail) {
      for (const item of data.slice(old.length - 1)) s.update(item);
    } else {
      s.setData(data);
      if (range && sameFrame && data.length && lastFit.current === fit && !replayMode) {
        const oldIndex = Math.max(0, Math.min(old.length - 1, Math.floor(range.from)));
        const anchor = old[oldIndex]?.time;
        const newIndex = data.findIndex((x) => x.time === anchor);
        if (following && data.at(-1)?.time > old.at(-1)?.time) ts.scrollToRealTime();
        else if (newIndex >= 0) {
          const shift = newIndex - oldIndex;
          ts.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
        }
      }
    }
    if (data.length && lastFit.current !== fit) {
      if (!changedFrame && lastFit.current && !replayMode) ts.fitContent();
      else ts.setVisibleLogicalRange({ from: Math.max(0, data.length - 120), to: data.length + 8 });
      lastFit.current = fit;
    } else if (replayMode && data.length && following && data.length > old.length) {
      ts.scrollToRealTime();
    }
    previous.current = data;
    lastFrame.current = frame;
    dmRef.current?.redraw();
    scheduleRef.current();
  }, [bars, kind, frame, resetKey, replayMode]);

  useEffect(() => {
    if (liveKey) chart.current?.timeScale().scrollToRealTime();
  }, [liveKey]);

  // Update indicator series.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const desired = new Map();
    let pane = 0;
    for (const i of indicators) {
      const items = indicator(i.id, bars, i.period);
      if (items.some((x) => x.pane)) pane++;
      for (const v of items) {
        desired.set(i.id + ':' + v.name, { ...v, paneIndex: v.pane ? pane : 0 });
      }
    }
    const signature = [...desired].map(([k, v]) => k + ':' + v.paneIndex).join('|');
    if (series.current.signature !== signature) {
      for (const s of [...series.current.values()].reverse()) c.removeSeries(s);
      series.current.clear();
      for (const [key, v] of desired) {
        const s = c.addSeries(
          v.hist ? HistogramSeries : LineSeries,
          { color: v.color, title: v.name, priceLineVisible: false, lastValueVisible: false, ...(!v.hist ? { lineWidth: 1 } : {}) },
          v.paneIndex
        );
        series.current.set(key, s);
      }
      series.current.signature = signature;
    }
    for (const [k, v] of desired) series.current.get(k)?.setData(v.data);
    scheduleRef.current();
  }, [bars, indicators]);

  // Clear inline text editor & ruler on Escape / frame change.
  useEffect(() => {
    setEditingText(null);
    rulerStartRef.current = null;
    setRuler(null);
  }, [frame, tool]);

  useEffect(() => {
    const fn = (e) => {
      if (e.key === 'Escape' && (editingText || rulerStartRef.current || ruler)) {
        setEditingText(null);
        rulerStartRef.current = null;
        setRuler(null);
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [editingText, ruler]);

  // TradingView Shift+Click quick measure ruler in cursor mode.
  function handleHostPointerDownCapture(e) {
    if (replayMode || tool !== 'cursor' || e.button !== 0) return;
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
    if (!e.shiftKey || !host.current || !chart.current || !main.current) return;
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
      text: `${dp >= 0 ? '+' : ''}${dp.toFixed(priceDigits)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barDiff} bars · ${mins >= 60 ? (mins / 60).toFixed(1) + 'h' : mins + 'm'}`
    };
  })();

  const canCreateAlert = active && ['horizontal-line', 'horizontal-ray', 'trend-line', 'ray'].includes(active.kind);

  return (
    <div className="chart-host" ref={host} onPointerDownCapture={handleHostPointerDownCapture}>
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
          {['text', 'note', 'callout', 'comment', 'price-note', 'pin', 'signpost'].includes(active.kind) && (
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

      {labelY != null && labelY >= 0 && labelY <= height && (
        <div className="live-price-layer" style={{ top: labelY, '--price-color': labelColor, '--axis-width': `${Math.max(0, width - plotWidth)}px` }}>
          <div className="live-price-line" />
          <div className="live-price-label">
            <strong>{labelPrice.toFixed(Math.max(0, Math.min(6, priceDigits)))}</strong>
            {countdown && !replayMode && <small>{countdown}</small>}
            {stale && !replayMode && <small>STALE</small>}
          </div>
        </div>
      )}
    </div>
  );
}
