'use client';
import { useEffect, useRef, useState } from 'react';
import { Copy, Lock, Settings2, Trash2, Type, Unlock } from 'lucide-react';
import DrawingStyle from './drawing-style';
import { drawingHandles, moveDrawing, pointsEqual, positionMetrics, resizeDrawing } from '../lib/drawing-geometry.mjs';
import {
  AreaSeries, BarSeries, CandlestickSeries, createChart, CrosshairMode, HistogramSeries, LineSeries
} from 'lightweight-charts';
import { drawingStyle, seriesChange } from '../lib/workspace.mjs';
import { heikin, indicator } from '../lib/indicators.mjs';
import { bucket, nextBucket, position } from '../lib/market.mjs';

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
  bars, frame, kind, indicators, drawings, setDrawings, tool, setTool, selected, setSelected,
  magnet, grid, theme, onHover, onReady, resetKey, showDrawings, liveKey, replayMode,
  livePrice, countdown, priceDigits = 2, stale = false, riskBudget = 10, onOpenDrawing
}) {
  const host = useRef(null);
  const chart = useRef(null);
  const main = useRef(null);
  const series = useRef(new Map());
  const latest = useRef({});
  const overlay = useRef(null);
  const scheduleRef = useRef(() => {});
  const [render, setRender] = useState(0);
  const [draft, setDraft] = useState([]);
  const [cursor, setCursor] = useState(null);
  const drag = useRef(null);
  const createDrag = useRef(null);
  const suppressClick = useRef(false);
  const [dragPreview, setDragPreview] = useState(null);
  const previous = useRef([]);
  const lastFrame = useRef(null);
  const barIndex = useRef(new Map());
  const [editingText, setEditingText] = useState(null);

  latest.current = { bars, frame, onHover, tool, setSelected, replayMode };
  useEffect(() => {
    barIndex.current = new Map(bars.map((b) => [b.time, b]));
  }, [bars]);

  useEffect(() => {
    const c = createChart(host.current, {
      autoSize: true,
      layout: { background: { color: '#ffffff' }, textColor: '#536173', fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: '#edf0f4' }, horzLines: { color: '#edf0f4' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { minimumWidth: 76, borderColor: '#272e38', scaleMargins: { top: 0.12, bottom: 0.12 } },
      timeScale: { borderColor: '#272e38', timeVisible: true, secondsVisible: true, rightOffset: 8, barSpacing: 9 },
      localization: { priceFormatter: (v) => v.toFixed(2) }
    });
    chart.current = c;

    const hover = (p) => {
      latest.current.onHover(barIndex.current.get(p.time) || null);
    };
    c.subscribeCrosshairMove(hover);
    c.subscribeClick(() => {
      if (latest.current.tool === 'cursor' && !latest.current.replayMode) latest.current.setSelected(null);
    });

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

    async function compositeScreenshot() {
      const base = c.takeScreenshot();
      const svg = overlay.current;
      if (!svg || !base) return base;
      try {
        const out = document.createElement('canvas');
        out.width = base.width;
        out.height = base.height;
        const ctx = out.getContext('2d');
        if (!ctx) return base;
        ctx.drawImage(base, 0, 0);

        const svgW = Number(svg.getAttribute('width')) || svg.clientWidth || 0;
        const svgH = Number(svg.getAttribute('height')) || svg.clientHeight || 0;
        const hostW = host.current?.clientWidth || svgW || 1;
        const hostH = host.current?.clientHeight || svgH || 1;
        if (svgW > 0 && svgH > 0 && svg.childElementCount > 0) {
          const clone = svg.cloneNode(true);
          clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          clone.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
          clone.style.fontFamily = 'system-ui, -apple-system, Segoe UI, sans-serif';
          const xml = new XMLSerializer().serializeToString(clone);
          const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
          try {
            const img = await new Promise((resolve, reject) => {
              const i = new Image();
              i.onload = () => resolve(i);
              i.onerror = reject;
              i.src = url;
            });
            ctx.drawImage(img, 0, 0, base.width * (svgW / hostW), base.height * (svgH / hostH));
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        return out;
      } catch {
        return base;
      }
    }

    onReady(compositeScreenshot);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      c.timeScale().unsubscribeVisibleLogicalRangeChange(schedule);
      c.remove();
      chart.current = null;
      main.current = null;
      series.current.clear();
      series.current.signature = undefined;
    };
  }, [onReady]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const light = theme === 'light';
    c.applyOptions({
      localization: { priceFormatter: (v) => v.toFixed(Math.max(0, Math.min(6, priceDigits))) },
      layout: { background: { color: light ? '#ffffff' : '#101318' }, textColor: light ? '#536173' : '#929ba9' },
      grid: { vertLines: { visible: grid, color: light ? '#edf0f4' : '#1c222b' }, horzLines: { visible: grid, color: light ? '#edf0f4' : '#1c222b' } },
      rightPriceScale: { borderColor: light ? '#dfe3e9' : '#272e38' },
      timeScale: { borderColor: light ? '#dfe3e9' : '#272e38', secondsVisible: frame === '30s', rightOffset: 8 }
    });
    scheduleRef.current();
  }, [theme, grid, frame, priceDigits]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    if (main.current) c.removeSeries(main.current);
    previous.current = [];
    main.current = c.addSeries(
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
    scheduleRef.current();
  }, [kind]);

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
    scheduleRef.current();
  }, [bars, kind, frame, resetKey, replayMode]);

  useEffect(() => {
    if (liveKey) chart.current?.timeScale().scrollToRealTime();
  }, [liveKey]);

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

  useEffect(() => {
    setDraft([]);
    setCursor(null);
    drag.current = null;
    createDrag.current = null;
    suppressClick.current = false;
    setDragPreview(null);
    setEditingText(null);
  }, [tool, frame]);

  useEffect(() => {
    const fn = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable) return;
      if (e.key === 'Escape') {
        createDrag.current = null;
        drag.current = null;
        setDragPreview(null);
        setEditingText(null);
        setTool('cursor');
        setSelected(null);
      }
      if (e.key === 'Delete' && selected && !replayMode && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        setDrawings((d) => d.filter((x) => x.id !== selected || x.locked));
        setSelected(null);
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [selected, setDrawings, setSelected, setTool, replayMode]);

  void render;
  const c = chart.current;
  const s = main.current;
  const ts = c?.timeScale();
  const width = host.current?.clientWidth || 0;
  const plotWidth = Math.max(0, width - (c?.priceScale('right').width() || 60));
  const height = c?.panes()[0]?.getHeight() || host.current?.clientHeight || 0;

  function project(p) {
    if (!ts || !s) return null;
    let x = ts.timeToCoordinate(p.time);
    if (x === null && bars.length) {
      let lo = 0;
      let hi = bars.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (bars[m].time < p.time) lo = m + 1;
        else hi = m;
      }
      let logical;
      if (lo === 0) logical = (p.time - bars[0].time) / (nextBucket(bars[0].time, frame) - bars[0].time);
      else if (lo === bars.length) logical = bars.length - 1 + (p.time - bars.at(-1).time) / (nextBucket(bars.at(-1).time, frame) - bars.at(-1).time);
      else logical = lo - 1 + (p.time - bars[lo - 1].time) / (bars[lo].time - bars[lo - 1].time);
      x = ts.logicalToCoordinate(logical);
    }
    const y = s.priceToCoordinate(p.price);
    return x === null || y === null ? null : { x, y };
  }

  function point(e, clamp = false, snap = magnet) {
    if (!ts || !s || !bars.length) return null;
    const r = overlay.current.getBoundingClientRect();
    let x = e.clientX - r.left;
    let y = e.clientY - r.top;
    if (clamp) {
      x = Math.max(0, Math.min(plotWidth - 1, x));
      y = Math.max(0, Math.min(height - 1, y));
    } else if (y < 0 || x < 0 || y > height || x > plotWidth) {
      return null;
    }
    const logical = ts.coordinateToLogical(x);
    const price = s.coordinateToPrice(y);
    if (logical === null || price === null || price <= 0) return null;
    const i = Math.round(logical);
    let time;
    if (i >= 0 && i < bars.length) {
      time = bars[i].time;
    } else {
      const b = i < 0 ? bars[0] : bars.at(-1);
      time = bucket(b.time + (i < 0 ? i : i - bars.length + 1) * (nextBucket(b.time, frame) - b.time), frame);
    }
    let p = price;
    if (snap && bars[i]) p = [bars[i].open, bars[i].high, bars[i].low, bars[i].close].sort((a, b) => Math.abs(a - price) - Math.abs(b - price))[0];
    const scale = 10 ** Math.max(0, Math.min(6, priceDigits));
    return { time, price: Math.round(p * scale) / scale };
  }

  function click(e) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (tool === 'cursor' || replayMode) return;
    const p = point(e);
    if (!p) return;
    const a = [...draft, p];
    const needed = ['horizontal', 'vertical', 'text'].includes(tool) ? 1 : tool === 'channel' ? 3 : 2;
    if (a.length < needed) {
      setDraft(a);
      return;
    }
    const isPos = ['long', 'short'].includes(tool);
    let points = a;
    if (isPos) {
      const sign = tool === 'long' ? 1 : -1;
      const entry = a[0].price;
      const dist = Math.abs(a[1].price - entry);
      const scale = 10 ** Math.max(0, Math.min(6, priceDigits));
      const round = (v) => Math.round(v * scale) / scale;
      if (!dist) return;
      const end = Math.max(nextBucket(a[0].time, frame), a[1].time);
      points = [a[0], { time: end, price: round(entry - sign * dist) }, { time: end, price: round(entry + sign * dist * 5) }];
      if (!position(tool, ...points.map((pt) => pt.price))) return;
    }
    const item = {
      id: crypto.randomUUID(),
      type: tool,
      points,
      color: tool === 'box' ? '#a78bfa' : isPos ? '#2962ff' : '#d6aa60',
      ...(tool === 'box' ? { fillColor: '#facc15', fillOpacity: 0.1 } : isPos ? { riskBudget, fillOpacity: 0.2 } : {}),
      text: ''
    };
    setDrawings((d) => [...d, item]);
    setSelected(item.id);
    setDraft([]);
    setTool('cursor');
  }

  function startBoxDrag(e) {
    suppressClick.current = false;
    if (tool !== 'box' || replayMode || draft.length || e.button !== 0) return;
    const p = point(e);
    if (!p) return;
    createDrag.current = { p, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function boxMove(e) {
    const d = createDrag.current;
    const p = point(e, !!d);
    if (!p) return;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) {
      if (!d.moved) setDraft([d.p]);
      d.moved = true;
    }
    setCursor(p);
  }

  function endBoxDrag(e, cancel = false) {
    const d = createDrag.current;
    if (!d) return;
    createDrag.current = null;
    if (cancel) {
      setDraft([]);
      setCursor(null);
      return;
    }
    if (!d.moved) return;
    suppressClick.current = true;
    const p = point(e, true);
    if (p && d.p.time !== p.time && d.p.price !== p.price) {
      const item = { id: crypto.randomUUID(), type: 'box', points: [d.p, p], color: '#a78bfa', fillColor: '#facc15', fillOpacity: 0.1, text: '' };
      setDrawings((old) => [...old, item]);
      setSelected(item.id);
      setTool('cursor');
    }
    setDraft([]);
    setCursor(null);
  }

  function patch(id, values) {
    setDrawings((old) => old.map((d) => (d.id === id ? { ...d, ...values } : d)));
  }

  function beginDrag(e, d, key) {
    if (tool !== 'cursor' || replayMode) return;
    e.stopPropagation();
    setSelected(d.id);
    if (d.locked || e.button !== 0) return;
    const origin = point(e, true, false);
    if (!origin) return;
    drag.current = { id: d.id, key, original: d, origin, points: d.points, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e) {
    const v = drag.current;
    if (!v) return;
    const p = point(e, true, v.key !== 'body' && magnet);
    if (!p) return;
    if (Math.hypot(e.clientX - v.x, e.clientY - v.y) < 3 && !v.moved) return;
    v.moved = true;
    v.points =
      v.key === 'body'
        ? moveDrawing(v.original, p.time - v.origin.time, p.price - v.origin.price, priceDigits)
        : resizeDrawing(v.original, v.key, p, 10 ** -priceDigits);
    setDragPreview({ id: v.id, points: v.points });
  }

  function finish(e, cancel = false) {
    const v = drag.current;
    if (!v) return;
    e.stopPropagation();
    if (!cancel && v.moved && !pointsEqual(v.original.points, v.points)) patch(v.id, { points: v.points });
    drag.current = null;
    setDragPreview(null);
  }

  function editText(d) {
    if (!d.locked && !replayMode && ['box', 'text'].includes(d.type)) {
      setSelected(d.id);
      setEditingText({ id: d.id, text: d.text || '' });
    }
  }

  function shape(d, preview = false) {
    if (dragPreview?.id === d.id) d = { ...d, points: dragPreview.points };
    const ps = d.points.map(project);
    if (ps.some((x) => !x) || !ps.length) return null;
    const [a, b, z] = ps;
    const style = drawingStyle(d);
    const stroke = style.color;
    const selectedNow = d.id === selected;
    const sw = style.lineWidth;
    const x2 = b?.x ?? a.x;
    const y2 = b?.y ?? a.y;
    const text = (x, y, t, fill = stroke) => (
      <text x={x} y={y} fill={fill} fontSize="11" paintOrder="stroke" stroke={theme === 'light' ? '#fff' : '#101318'} strokeWidth="3" strokeLinejoin="round">
        {t}
      </text>
    );

    let children;
    switch (d.type) {
      case 'horizontal':
        children = (
          <>
            <line x1="0" y1={a.y} x2={plotWidth} y2={a.y} />
            {text(8, a.y - 6, d.points[0].price.toFixed(2))}
          </>
        );
        break;
      case 'vertical':
        children = <line x1={a.x} y1="0" x2={a.x} y2={height} />;
        break;
      case 'text':
        children = text(a.x, a.y, d.text || 'Note');
        break;
      case 'box':
        children = b && (
          <>
            <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} fill={style.fillColor} fillOpacity={style.fillOpacity} />
            {(d.text || selectedNow) && (
              <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2} textAnchor="middle" dominantBaseline="middle" fontSize="12" stroke="none" fill={d.text ? stroke : '#94a3b8'}>
                {d.text || '+ Add text'}
              </text>
            )}
          </>
        );
        break;
      case 'ellipse':
        children = b && (
          <ellipse cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2} rx={Math.abs(a.x - b.x) / 2} ry={Math.abs(a.y - b.y) / 2} fill={stroke} fillOpacity={style.fillOpacity} />
        );
        break;
      case 'fib':
        children =
          b &&
          [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618].map((f, i) => {
            const y = a.y + (b.y - a.y) * f;
            return (
              <g key={f}>
                <line x1={Math.min(a.x, b.x)} y1={y} x2={Math.max(a.x, b.x)} y2={y} strokeDasharray={i === 4 ? '' : '4 3'} />
                {text(Math.max(a.x, b.x) + 4, y - 3, `${f}  ${(d.points[0].price + (d.points[1].price - d.points[0].price) * f).toFixed(2)}`)}
              </g>
            );
          });
        break;
      case 'long':
      case 'short': {
        if (!b) break;
        const end = Math.max(a.x + 1, z?.x ?? b.x, b.x);
        const w = end - a.x;
        const stop = b.y;
        const target = z?.y ?? a.y;
        const metrics = positionMetrics(d, riskBudget);
        const cx = Math.max(0, Math.min(plotWidth, (a.x + end) / 2));
        const f = (v) => v.toFixed(2);
        const tag = (y, lines, color) => {
          const labelWidth = Math.min(plotWidth, Math.max(...lines.map((t) => t.length)) * 6.1 + 14);
          const labelX = Math.max(0, Math.min(plotWidth - labelWidth, cx - labelWidth / 2));
          const labelY = Math.max(0, Math.min(height - lines.length * 15 - 6, y));
          return (
            <g stroke="none" pointerEvents="none">
              <rect x={labelX} y={labelY} width={labelWidth} height={lines.length * 15 + 6} rx="4" fill={color} />
              {lines.map((t, i) => (
                <text key={i} x={labelX + labelWidth / 2} y={labelY + 14 + i * 15} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">
                  {t}
                </text>
              ))}
            </g>
          );
        };
        children = (
          <>
            <rect x={a.x} y={Math.min(a.y, stop)} width={w} height={Math.abs(a.y - stop)} fill={style.stopColor} fillOpacity={style.fillOpacity} stroke={selectedNow ? '#2962ff' : style.stopColor} />
            <rect x={a.x} y={Math.min(a.y, target)} width={w} height={Math.abs(a.y - target)} fill={style.targetColor} fillOpacity={style.fillOpacity} stroke={selectedNow ? '#2962ff' : style.targetColor} />
            <line x1={a.x} y1={a.y} x2={end} y2={a.y} stroke={selectedNow ? '#2962ff' : stroke} />
            {metrics && (
              <>
                {tag(
                  target < a.y ? Math.min(target - 23, a.y - 40) : Math.max(target + 2, a.y + 24),
                  [`Target: ${f(metrics.reward)} (${f(metrics.targetPct)}%) · +$${f(metrics.profit)}`],
                  style.targetColor
                )}
                {tag(
                  stop < a.y ? Math.min(stop - 23, a.y - 40) : Math.max(stop + 2, a.y + 24),
                  [`Stop: ${f(metrics.risk)} (${f(metrics.stopPct)}%) · −$${f(metrics.loss)}`],
                  style.stopColor
                )}
                {tag(a.y - 16, [`${d.type.toUpperCase()} · ${f(metrics.qty)} oz`, `Risk/reward: ${f(metrics.rr)}`], '#334155')}
              </>
            )}
          </>
        );
        break;
      }
      case 'channel':
        children = b && (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            {z &&
              (() => {
                const offset = z.y - (a.y + ((b.y - a.y) * (z.x - a.x)) / (b.x - a.x || 1));
                return (
                  <>
                    <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y + offset} ${a.x},${a.y + offset}`} fill={stroke} fillOpacity={style.fillOpacity} />
                    <line x1={a.x} y1={a.y + offset} x2={b.x} y2={b.y + offset} />
                  </>
                );
              })()}
          </>
        );
        break;
      case 'range':
        children = b && (
          <>
            <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} fill={stroke} fillOpacity={style.fillOpacity} />
            {text(
              Math.min(a.x, b.x) + 4,
              Math.min(a.y, b.y) - 5,
              `${(d.points[1].price - d.points[0].price).toFixed(2)} USD · ${((d.points[1].price / d.points[0].price - 1) * 100).toFixed(2)}% · ${Math.abs(d.points[1].time - d.points[0].time) / 60}m`
            )}
          </>
        );
        break;
      case 'ray': {
        const end = x2 >= a.x ? plotWidth : 0;
        children = b && <line x1={a.x} y1={a.y} x2={end} y2={a.y + ((y2 - a.y) * (end - a.x)) / (x2 - a.x || 1)} />;
        break;
      }
      default:
        children = b && (
          <>
            <line x1={a.x} y1={a.y} x2={x2} y2={y2} />
            {d.type === 'arrow' && (
              <path
                d={`M ${x2 - 7 * Math.cos(Math.atan2(y2 - a.y, x2 - a.x) - 0.5)} ${y2 - 7 * Math.sin(Math.atan2(y2 - a.y, x2 - a.x) - 0.5)} L ${x2} ${y2} L ${x2 - 7 * Math.cos(Math.atan2(y2 - a.y, x2 - a.x) + 0.5)} ${y2 - 7 * Math.sin(Math.atan2(y2 - a.y, x2 - a.x) + 0.5)}`}
              />
            )}
          </>
        );
    }

    const handles = selectedNow && !d.locked && !replayMode && !preview ? drawingHandles(d) : [];
    return (
      <g
        key={d.id}
        stroke={selectedNow && d.type === 'box' ? '#2962ff' : stroke}
        strokeWidth={sw}
        strokeDasharray={style.lineStyle === 'dashed' ? '6 4' : style.lineStyle === 'dotted' ? '2 3' : undefined}
        fill="none"
        opacity={preview ? 0.65 : 1}
        style={{ pointerEvents: preview || tool !== 'cursor' || replayMode ? 'none' : 'visiblePainted', cursor: d.locked ? 'pointer' : 'move' }}
        onPointerDown={(e) => {
          if (!preview) beginDrag(e, d, 'body');
        }}
        onPointerMove={move}
        onPointerUp={(e) => finish(e)}
        onPointerCancel={(e) => finish(e, true)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          editText(d);
          if (!['box', 'text'].includes(d.type)) onOpenDrawing?.();
        }}
      >
        {!preview && ['trend', 'ray', 'arrow', 'horizontal', 'vertical'].includes(d.type) && (
          <line
            x1={d.type === 'horizontal' ? 0 : a.x}
            y1={d.type === 'vertical' ? 0 : a.y}
            x2={d.type === 'horizontal' ? plotWidth : d.type === 'vertical' ? a.x : d.type === 'ray' ? (x2 >= a.x ? plotWidth : 0) : x2}
            y2={
              d.type === 'horizontal'
                ? a.y
                : d.type === 'vertical'
                  ? height
                  : d.type === 'ray'
                    ? a.y + ((y2 - a.y) * ((x2 >= a.x ? plotWidth : 0) - a.x)) / (x2 - a.x || 1)
                    : y2
            }
            stroke="transparent"
            strokeWidth="12"
            strokeDasharray="none"
            pointerEvents={tool === 'cursor' && !replayMode ? 'stroke' : 'none'}
          />
        )}
        {children}
        {handles.map((h) => {
          const p = project(h);
          if (!p) return null;
          const square = d.type === 'box' || ['long', 'short'].includes(d.type);
          return (
            <g
              key={h.key}
              style={{
                pointerEvents: tool === 'cursor' ? 'all' : 'none',
                cursor:
                  h.key === 'width' || ['e', 'w'].includes(h.key)
                    ? 'ew-resize'
                    : ['target', 'stop', 'n', 's'].includes(h.key)
                      ? 'ns-resize'
                      : ['nw', 'se'].includes(h.key)
                        ? 'nwse-resize'
                        : ['ne', 'sw'].includes(h.key)
                          ? 'nesw-resize'
                          : 'grab',
                touchAction: 'none'
              }}
              onPointerDown={(e) => beginDrag(e, d, h.key)}
            >
              <circle cx={p.x} cy={p.y} r="10" fill="transparent" stroke="none" />
              {square ? (
                <rect x={p.x - 4.5} y={p.y - 4.5} width="9" height="9" rx="2" stroke="#2962ff" strokeWidth="1.6" strokeDasharray="none" fill={theme === 'light' ? '#fff' : '#101318'} />
              ) : (
                <circle cx={p.x} cy={p.y} r="4.5" stroke="#2962ff" strokeWidth="1.6" strokeDasharray="none" fill={theme === 'light' ? '#fff' : '#101318'} />
              )}
            </g>
          );
        })}
      </g>
    );
  }

  const labelPrice = livePrice ?? bars.at(-1)?.close;
  const labelY = Number.isFinite(labelPrice) ? s?.priceToCoordinate(labelPrice) : null;
  const labelColor = stale ? '#64748b' : bars.at(-1)?.close >= bars.at(-1)?.open ? green : red;
  let preview = draft.length ? { id: 'preview', type: tool, points: cursor ? [...draft, cursor] : draft, color: '#9daee1' } : null;
  if (preview && ['long', 'short'].includes(tool) && cursor) {
    const a = draft[0];
    const sign = tool === 'long' ? 1 : -1;
    const dist = Math.abs(cursor.price - a.price);
    const end = Math.max(nextBucket(a.time, frame), cursor.time);
    preview = { ...preview, points: [a, { time: end, price: a.price - sign * dist }, { time: end, price: a.price + sign * dist * 5 }], riskBudget };
  }
  const active = showDrawings && !replayMode && tool === 'cursor' ? drawings.find((d) => d.id === selected) : null;
  const textObject = editingText && active?.id === editingText.id ? active : null;
  const textP =
    textObject &&
    (() => {
      const a = project(textObject.points[0]);
      const b = textObject.type === 'box' && project(textObject.points[1]);
      return a && b ? { x: (a.x + b.x) / 2 - 90, y: (a.y + b.y) / 2 } : a;
    })();
  function commitText() {
    if (editingText && textObject) patch(textObject.id, { text: editingText.text.slice(0, 200) });
    setEditingText(null);
  }

  return (
    <div className="chart-host" ref={host}>
      <svg
        ref={overlay}
        className="draw-layer"
        width={plotWidth}
        height={height}
        style={{ pointerEvents: tool === 'cursor' || replayMode ? 'none' : 'auto', cursor: 'crosshair' }}
        onClick={click}
        onPointerDown={startBoxDrag}
        onPointerMove={(e) => {
          if (tool !== 'cursor' && !replayMode) boxMove(e);
        }}
        onPointerUp={(e) => endBoxDrag(e)}
        onPointerCancel={(e) => endBoxDrag(e, true)}
      >
        {showDrawings && drawings.map((d) => shape(d))}
        {preview && shape(preview, true)}
      </svg>
      {active && (
        <div className="object-toolbar" role="toolbar" aria-label="Selected drawing">
          <DrawingStyle drawing={active} compact onChange={(v) => patch(active.id, v)} />
          {['box', 'text'].includes(active.type) && (
            <button title="Edit text" aria-label="Edit text" disabled={active.locked} onClick={() => editText(active)}>
              <Type size={16} />
            </button>
          )}
          <button title="Object settings" aria-label="Object settings" onClick={() => onOpenDrawing?.()}>
            <Settings2 size={16} />
          </button>
          <button
            title="Duplicate"
            aria-label="Duplicate"
            onClick={() => {
              const id = crypto.randomUUID();
              const p = moveDrawing(active, nextBucket(active.points[0].time, frame) - active.points[0].time, 0, priceDigits);
              setDrawings((old) => [...old, { ...active, id, locked: false, points: p }]);
              setSelected(id);
            }}
          >
            <Copy size={16} />
          </button>
          <button title={active.locked ? 'Unlock' : 'Lock'} aria-label={active.locked ? 'Unlock' : 'Lock'} onClick={() => patch(active.id, { locked: !active.locked })}>
            {active.locked ? <Lock size={16} /> : <Unlock size={16} />}
          </button>
          <button
            title="Delete object"
            aria-label="Delete object"
            disabled={active.locked}
            onClick={() => {
              setDrawings((old) => old.filter((d) => d.id !== active.id));
              setSelected(null);
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}
      {textP && editingText && (
        <form
          className="inline-drawing-text"
          style={{ left: Math.max(4, Math.min(plotWidth - 220, textP.x)), top: Math.max(45, Math.min(height - 42, textP.y)) }}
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
