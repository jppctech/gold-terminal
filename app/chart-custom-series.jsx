'use client';
/**
 * Custom lightweight-charts v5 Series Pane Views for advanced TradingView chart types:
 * Volume candles, HLC area, High-low, Volume footprint, Time price opportunity (TPO),
 * Session volume profile, Kagi, and Point & figure.
 */
import { customSeriesDefaultOptions } from 'lightweight-charts';

const UP = '#089981';
const DOWN = '#f23645';
const ACCENT = '#2962ff';

function makeBaseView(drawFn, priceValueBuilder, defaultOpts = {}) {
  let _data = null;
  let _options = { ...customSeriesDefaultOptions, ...defaultOpts };

  const renderer = {
    draw(target, priceConverter) {
      if (!_data || !_data.bars?.length || !_data.visibleRange) return;
      target.useBitmapCoordinateSpace((scope) => {
        const ctx = scope.context;
        const hRatio = scope.horizontalPixelRatio || 1;
        const vRatio = scope.verticalPixelRatio || 1;
        drawFn(ctx, _data, priceConverter, _options, hRatio, vRatio, scope.bitmapSize);
      });
    }
  };

  return {
    renderer() {
      return renderer;
    },
    update(data, seriesOptions) {
      _data = data;
      _options = seriesOptions;
    },
    priceValueBuilder,
    isWhitespace(data) {
      return !data || (!Number.isFinite(data.close) && !Number.isFinite(data.high));
    },
    defaultOptions() {
      return { ...customSeriesDefaultOptions, ...defaultOpts };
    }
  };
}

/* ── 1. Volume Candles (candle body width scales with relative volume) ── */
export function createVolumeCandlesSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);
      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yO = priceToCoord(d.open);
        const yC = priceToCoord(d.close);
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        if (yO == null || yC == null || yH == null || yL == null) continue;

        const up = d.close >= d.open;
        const color = up ? opts.upColor || UP : opts.downColor || DOWN;
        const cx = Math.round(bar.x * hRatio);
        const baseW = Math.max(2, barSpacing * 0.62);
        const ratio = Number.isFinite(d.volRatio) ? d.volRatio : 1;
        const bodyW = Math.max(2, Math.min(barSpacing * 0.94, baseW * ratio)) * hRatio;

        // Wick
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, Math.round(1.2 * hRatio));
        ctx.beginPath();
        ctx.moveTo(cx + 0.5, Math.round(yH * vRatio));
        ctx.lineTo(cx + 0.5, Math.round(yL * vRatio));
        ctx.stroke();

        // Volume-scaled body
        const top = Math.round(Math.min(yO, yC) * vRatio);
        const bot = Math.round(Math.max(yO, yC) * vRatio);
        const h = Math.max(Math.round(1.5 * vRatio), bot - top);
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(cx - bodyW / 2), top, Math.max(2, Math.round(bodyW)), h);
      }
    },
    (d) => [d.low, d.high, d.close],
    { upColor: UP, downColor: DOWN }
  );
}

/* ── 2. HLC Area (High-to-Close green band, Close-to-Low red band, Close line) ── */
export function createHlcAreaSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, opts, hRatio, vRatio) => {
      const { bars, visibleRange } = data;
      const from = Math.max(0, visibleRange.from - 1);
      const to = Math.min(bars.length - 1, visibleRange.to + 1);
      const pts = [];
      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        const yC = priceToCoord(d.close);
        if (yH == null || yL == null || yC == null) continue;
        pts.push({ x: bar.x * hRatio, yH: yH * vRatio, yL: yL * vRatio, yC: yC * vRatio });
      }
      if (pts.length < 2) return;

      // High-to-Close upper fill
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].yH);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].yH);
      for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].yC);
      ctx.closePath();
      ctx.fillStyle = opts.highFillColor || 'rgba(8, 153, 129, 0.22)';
      ctx.fill();

      // Close-to-Low lower fill
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].yC);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].yC);
      for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].yL);
      ctx.closePath();
      ctx.fillStyle = opts.lowFillColor || 'rgba(242, 54, 69, 0.20)';
      ctx.fill();

      // High & Low subtle borders
      ctx.lineWidth = Math.max(1, 1.1 * hRatio);
      ctx.strokeStyle = UP;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.yH) : ctx.lineTo(p.x, p.yH)));
      ctx.stroke();

      ctx.strokeStyle = DOWN;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.yL) : ctx.lineTo(p.x, p.yL)));
      ctx.stroke();

      // Close crisp line
      ctx.strokeStyle = opts.closeLineColor || ACCENT;
      ctx.lineWidth = Math.max(1.5, 1.8 * hRatio);
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.yC) : ctx.lineTo(p.x, p.yC)));
      ctx.stroke();
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 3. High-Low Range Bars ── */
export function createHighLowSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);
      const w = Math.max(2, Math.min(18, barSpacing * 0.56)) * hRatio;
      const strokeW = Math.max(1, 1.2 * hRatio);

      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        if (yH == null || yL == null) continue;
        const cx = Math.round(bar.x * hRatio);
        const top = Math.round(Math.min(yH, yL) * vRatio);
        const bot = Math.round(Math.max(yH, yL) * vRatio);
        const h = Math.max(Math.round(2 * vRatio), bot - top);
        const color = d.up ? opts.upColor || '#2962ff' : opts.downColor || '#5b8cff';

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.24;
        ctx.fillRect(Math.round(cx - w / 2), top, Math.round(w), h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = strokeW;
        ctx.strokeRect(Math.round(cx - w / 2) + 0.5, top + 0.5, Math.max(1, Math.round(w) - 1), Math.max(1, h - 1));
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 4. Volume Footprint (candle + side-by-side bid/ask volume delta cells) ── */
export function createVolumeFootprintSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);
      const showCells = barSpacing >= 11;
      const showNumbers = barSpacing >= 34;

      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yO = priceToCoord(d.open);
        const yC = priceToCoord(d.close);
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        if (yO == null || yC == null || yH == null || yL == null) continue;

        const up = d.close >= d.open;
        const color = up ? UP : DOWN;
        const cx = Math.round(bar.x * hRatio);

        // Draw compact OHLC spine on left side when footprint cells are visible, or full candle when zoomed out
        const spineX = showCells ? Math.round((bar.x - barSpacing * 0.34) * hRatio) : cx;
        const spineW = showCells ? Math.max(2, Math.round(3 * hRatio)) : Math.max(2, Math.round(barSpacing * 0.55 * hRatio));

        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, Math.round(1.1 * hRatio));
        ctx.beginPath();
        ctx.moveTo(spineX, Math.round(yH * vRatio));
        ctx.lineTo(spineX, Math.round(yL * vRatio));
        ctx.stroke();

        const top = Math.round(Math.min(yO, yC) * vRatio);
        const bot = Math.round(Math.max(yO, yC) * vRatio);
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(spineX - spineW / 2), top, spineW, Math.max(2, bot - top));

        if (!showCells || !Array.isArray(d.levels)) continue;
        const maxSide = Math.max(1, ...d.levels.map((lv) => Math.max(lv.buy, lv.sell)));
        const cellMaxW = Math.max(4, barSpacing * 0.32) * hRatio;
        const midX = Math.round((bar.x + barSpacing * 0.06) * hRatio);

        for (const lv of d.levels) {
          const yTop = priceToCoord(lv.high);
          const yBot = priceToCoord(lv.low);
          if (yTop == null || yBot == null) continue;
          const ry = Math.round(Math.min(yTop, yBot) * vRatio);
          const rh = Math.max(2, Math.round(Math.abs(yBot - yTop) * vRatio) - 1);

          const sellW = Math.max(2, Math.round((lv.sell / maxSide) * cellMaxW));
          const buyW = Math.max(2, Math.round((lv.buy / maxSide) * cellMaxW));

          ctx.fillStyle = lv.imbalance === 'sell' ? 'rgba(242, 54, 69, 0.65)' : 'rgba(242, 54, 69, 0.28)';
          ctx.fillRect(midX - sellW - 1, ry, sellW, rh);

          ctx.fillStyle = lv.imbalance === 'buy' ? 'rgba(8, 153, 129, 0.65)' : 'rgba(8, 153, 129, 0.28)';
          ctx.fillRect(midX + 1, ry, buyW, rh);

          if (showNumbers && rh >= 11 * vRatio) {
            ctx.font = `${Math.round(9 * vRatio)}px ui-monospace, monospace`;
            ctx.fillStyle = opts.textColor || '#787b86';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(lv.sell), midX - 2, ry + rh / 2);
            ctx.textAlign = 'left';
            ctx.fillText(String(lv.buy), midX + 3, ry + rh / 2);
          }
        }
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 5. Time Price Opportunity (TPO / Market Profile) ── */
export function createTpoSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);

      // First draw session TPO profiles (scan back slightly to catch session starts off-screen)
      const scanStart = Math.max(0, from - 320);
      for (let i = scanStart; i <= to; i++) {
        const bar = bars[i];
        const prof = bar?.originalData?.profile;
        if (!prof) continue;
        const startX = bar.x * hRatio;
        const endBar = bars[Math.min(bars.length - 1, prof.endIdx)];
        const sessionW = endBar ? Math.max(barSpacing * 4, endBar.x - bar.x) * hRatio : barSpacing * Math.max(6, prof.spanBars) * hRatio;
        const maxProfileW = Math.min(sessionW * 0.72, Math.max(36, barSpacing * 18) * hRatio);

        for (const bin of prof.bins) {
          if (!bin.count) continue;
          const y1 = priceToCoord(bin.high);
          const y2 = priceToCoord(bin.low);
          if (y1 == null || y2 == null) continue;
          const top = Math.round(Math.min(y1, y2) * vRatio);
          const h = Math.max(2, Math.round(Math.abs(y2 - y1) * vRatio) - 1);
          const w = Math.max(3, Math.round((bin.count / Math.max(1, prof.maxCount)) * maxProfileW));
          const isPoc = bin.low <= prof.poc && prof.poc <= bin.high;
          ctx.fillStyle = isPoc ? 'rgba(234, 179, 8, 0.58)' : 'rgba(41, 98, 255, 0.24)';
          ctx.fillRect(Math.round(startX), top, w, h);
          if (h >= 10 * vRatio && w >= 18 * hRatio) {
            ctx.font = `600 ${Math.round(8.5 * vRatio)}px ui-monospace, monospace`;
            ctx.fillStyle = isPoc ? '#b45309' : opts.textColor || '#2962ff';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(bin.letters.slice(0, Math.max(2, Math.floor(w / (6 * hRatio)))), Math.round(startX + 3), top + h / 2);
          }
        }

        // POC line across session
        const pocY = priceToCoord(prof.poc);
        if (pocY != null) {
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = Math.max(1, 1.3 * hRatio);
          ctx.setLineDash([4 * hRatio, 3 * hRatio]);
          ctx.beginPath();
          ctx.moveTo(Math.round(startX), Math.round(pocY * vRatio));
          ctx.lineTo(Math.round(startX + sessionW), Math.round(pocY * vRatio));
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Draw subtle price bars over TPO so exact price action remains legible
      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yO = priceToCoord(d.open);
        const yC = priceToCoord(d.close);
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        if (yO == null || yC == null || yH == null || yL == null) continue;
        const cx = Math.round(bar.x * hRatio);
        const up = d.close >= d.open;
        const color = up ? UP : DOWN;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, 1.1 * hRatio);
        ctx.beginPath();
        ctx.moveTo(cx, Math.round(yH * vRatio));
        ctx.lineTo(cx, Math.round(yL * vRatio));
        ctx.stroke();
        const bw = Math.max(1.5, Math.min(6, barSpacing * 0.35)) * hRatio;
        ctx.fillStyle = color;
        const top = Math.round(Math.min(yO, yC) * vRatio);
        const bot = Math.round(Math.max(yO, yC) * vRatio);
        ctx.fillRect(Math.round(cx - bw / 2), top, Math.max(2, Math.round(bw)), Math.max(1.5, bot - top));
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 6. Session Volume Profile (session volume histogram + POC/VAH/VAL + candles) ── */
export function createSessionVolumeProfileSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, _opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);

      const scanStart = Math.max(0, from - 320);
      for (let i = scanStart; i <= to; i++) {
        const bar = bars[i];
        const prof = bar?.originalData?.profile;
        if (!prof) continue;
        const startX = bar.x * hRatio;
        const endBar = bars[Math.min(bars.length - 1, prof.endIdx)];
        const sessionW = endBar ? Math.max(barSpacing * 4, endBar.x - bar.x) * hRatio : barSpacing * Math.max(6, prof.spanBars) * hRatio;
        const maxProfileW = Math.min(sessionW * 0.58, Math.max(40, barSpacing * 16) * hRatio);

        for (const bin of prof.bins) {
          if (!bin.total) continue;
          const y1 = priceToCoord(bin.high);
          const y2 = priceToCoord(bin.low);
          if (y1 == null || y2 == null) continue;
          const top = Math.round(Math.min(y1, y2) * vRatio);
          const h = Math.max(2, Math.round(Math.abs(y2 - y1) * vRatio) - 1);
          const totalW = Math.max(3, Math.round((bin.total / Math.max(1, prof.maxVol)) * maxProfileW));
          const upW = Math.round(totalW * (bin.upVol / Math.max(1e-6, bin.total)));
          const inVa = bin.high >= prof.val && bin.low <= prof.vah;
          ctx.fillStyle = inVa ? 'rgba(8, 153, 129, 0.36)' : 'rgba(8, 153, 129, 0.16)';
          ctx.fillRect(Math.round(startX), top, upW, h);
          ctx.fillStyle = inVa ? 'rgba(242, 54, 69, 0.36)' : 'rgba(242, 54, 69, 0.16)';
          ctx.fillRect(Math.round(startX + upW), top, Math.max(0, totalW - upW), h);
        }

        // POC line
        const pocY = priceToCoord(prof.poc);
        if (pocY != null) {
          ctx.strokeStyle = '#f23645';
          ctx.lineWidth = Math.max(1, 1.4 * hRatio);
          ctx.beginPath();
          ctx.moveTo(Math.round(startX), Math.round(pocY * vRatio));
          ctx.lineTo(Math.round(startX + sessionW), Math.round(pocY * vRatio));
          ctx.stroke();
        }
      }

      // Draw crisp candlesticks over session volume profile
      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yO = priceToCoord(d.open);
        const yC = priceToCoord(d.close);
        const yH = priceToCoord(d.high);
        const yL = priceToCoord(d.low);
        if (yO == null || yC == null || yH == null || yL == null) continue;
        const cx = Math.round(bar.x * hRatio);
        const up = d.close >= d.open;
        const color = up ? UP : DOWN;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, 1.15 * hRatio);
        ctx.beginPath();
        ctx.moveTo(cx, Math.round(yH * vRatio));
        ctx.lineTo(cx, Math.round(yL * vRatio));
        ctx.stroke();
        const bw = Math.max(2, barSpacing * 0.58) * hRatio;
        const top = Math.round(Math.min(yO, yC) * vRatio);
        const bot = Math.round(Math.max(yO, yC) * vRatio);
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(cx - bw / 2), top, Math.max(2, Math.round(bw)), Math.max(2, bot - top));
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 7. Kagi (thick green Yang / thin red Yin stepped vertical lines) ── */
export function createKagiSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, _opts, hRatio, vRatio) => {
      const { bars, visibleRange } = data;
      const from = Math.max(0, visibleRange.from - 1);
      const to = Math.min(bars.length - 1, visibleRange.to + 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d) continue;
        const yO = priceToCoord(d.open);
        const yC = priceToCoord(d.close);
        if (yO == null || yC == null) continue;
        const x = Math.round(bar.x * hRatio);
        const prev = i > 0 ? bars[i - 1] : null;
        const prevX = prev ? Math.round(prev.x * hRatio) : null;

        // Horizontal connector from previous Kagi column end
        if (prevX != null) {
          ctx.strokeStyle = d.yang ? UP : DOWN;
          ctx.lineWidth = Math.max(1.5, (d.yang ? 2.6 : 1.5) * hRatio);
          ctx.beginPath();
          ctx.moveTo(prevX, Math.round(yO * vRatio));
          ctx.lineTo(x, Math.round(yO * vRatio));
          ctx.stroke();
        }

        // Vertical Yang/Yin segment
        ctx.strokeStyle = d.yang ? UP : DOWN;
        ctx.lineWidth = Math.max(1.5, (d.yang ? 3.2 : 1.6) * hRatio);
        ctx.beginPath();
        ctx.moveTo(x, Math.round(yO * vRatio));
        ctx.lineTo(x, Math.round(yC * vRatio));
        ctx.stroke();
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}

/* ── 8. Point & Figure (stacked green X and red O columns) ── */
export function createPointAndFigureSeries() {
  return makeBaseView(
    (ctx, data, priceToCoord, _opts, hRatio, vRatio) => {
      const { bars, visibleRange, barSpacing } = data;
      const from = Math.max(0, visibleRange.from);
      const to = Math.min(bars.length - 1, visibleRange.to);
      const colRadius = Math.max(4, Math.min(14, barSpacing * 0.42)) * hRatio;
      ctx.lineWidth = Math.max(1.75, 2 * hRatio);
      ctx.lineCap = 'round';

      for (let i = from; i <= to; i++) {
        const bar = bars[i];
        const d = bar.originalData;
        if (!d || !Number.isFinite(d.box) || d.box <= 0) continue;
        const cx = bar.x * hRatio;
        const steps = Math.max(1, Math.min(60, Math.round((d.high - d.low) / d.box)));
        const isX = d.type === 'X';
        ctx.strokeStyle = isX ? UP : DOWN;

        for (let k = 0; k < steps; k++) {
          const pTop = d.low + (k + 1) * d.box;
          const pBot = d.low + k * d.box;
          const y1 = priceToCoord(pTop);
          const y2 = priceToCoord(pBot);
          if (y1 == null || y2 == null) continue;
          const cy = ((y1 + y2) / 2) * vRatio;
          const boxH = Math.abs(y2 - y1) * vRatio;
          const ry = Math.max(3.5 * vRatio, Math.min(colRadius, boxH * 0.44));
          const rx = Math.max(3.5 * hRatio, Math.min(colRadius, ry * 1.05));

          if (isX) {
            ctx.beginPath();
            ctx.moveTo(cx - rx, cy - ry);
            ctx.lineTo(cx + rx, cy + ry);
            ctx.moveTo(cx + rx, cy - ry);
            ctx.lineTo(cx - rx, cy + ry);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    },
    (d) => [d.low, d.high, d.close]
  );
}
