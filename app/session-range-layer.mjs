import { sessionReader } from '../lib/trading-sessions.mjs';

export function sessionRangeLayer(chart, series, settings, clockId, dark, digits, getHistory) {
  const readRanges = sessionReader(settings, clockId);
  const scale = chart.timeScale();
  let cache;

  const renderer = labelsOnly => ({ draw(target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const history = getHistory();
      const visible = scale.getVisibleRange();
      if (!visible || !history.length || height < 75) return;
      const { from, to } = visible;
      if (cache?.history !== history || cache.from !== from || cache.to !== to) {
        cache = { history, from, to, ranges: readRanges(history, from, to) };
      }
      const half = scale.options().barSpacing / 2;
      const labels = [];
      ctx.save();
      ctx.font = '600 12px "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 1;
      for (const { market, begin, last, high, low } of cache.ranges) {
        const startX = scale.timeToCoordinate(Math.max(begin, from));
        const endX = scale.timeToCoordinate(Math.min(last, to));
        const highY = series.priceToCoordinate(high), lowY = series.priceToCoordinate(low);
        if (startX == null || endX == null || highY == null || lowY == null) continue;
        const left = begin < from ? -1 : Math.round(startX - half) + .5;
        const right = last > to ? width + 1 : Math.round(endX + half) + .5;
        const top = Math.round(Math.min(highY, lowY)) + .5;
        const bottom = Math.round(Math.max(highY, lowY)) + .5;
        if (right <= left || bottom < 0 || top > height) continue;
        const color = dark ? market.dark : market.light;
        if (!labelsOnly) {
          ctx.fillStyle = ctx.strokeStyle = color;
          ctx.globalAlpha = dark ? .085 : .055;
          ctx.fillRect(left, top, right - left, bottom - top);
          ctx.globalAlpha = .28;
          ctx.strokeRect(left, top, right - left, bottom - top);
          ctx.globalAlpha = .65;
          ctx.beginPath();
          for (const y of [top, bottom]) {
            ctx.moveTo(left, y);
            ctx.lineTo(right, y);
          }
          ctx.stroke();
          continue;
        }

        // Leave room for the chart legend and attribution when an edge is offscreen.
        const x = Math.max(top < 130 && bottom > height - 45 ? 58 : 6, left + 3);
        const available = Math.min(right, width) - x - 2;
        const name = market.name + ' · ' + (high - low).toFixed(digits);
        const label = [name, market.name, market.short].find(text => ctx.measureText(text).width + 12 <= available);
        if (!label) continue;
        const len = ctx.measureText(label).width + 12;
        const minY = x < 310 ? 116 : 14;
        const candidates = [top - 14, bottom + 14, top + 14, bottom - 14];
        if (top < minY && bottom > minY + 26) candidates.push(minY + 12);
        const y = candidates.find(y => y >= minY && y <= height - (x < 58 ? 45 : 14) &&
          !labels.some(item => x < item.end && x + len > item.x && Math.abs(y - item.y) < 23));
        if (y === undefined) continue;
        labels.push({ y, x, end: x + len });
        ctx.globalAlpha = 1;
        ctx.fillStyle = dark ? '#151922' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(x, y - 10, len, 20, 5);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.globalAlpha = .12;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillText(label, x + 6, y);
        if (settings.prices && available > len + 90 && bottom - top > 38) {
          for (const [value, at] of [[high, highY], [low, lowY]]) {
            const text = value.toFixed(digits);
            const priceX = Math.min(width, right) - ctx.measureText(text).width - 6;
            const priceY = at + (at === highY ? Math.sign(lowY - highY) : Math.sign(highY - lowY)) * 10;
            ctx.fillText(text, priceX, priceY);
          }
        }
      }
      ctx.restore();
    });
  } });
  const boxes = renderer(false), names = renderer(true);
  const views = [
    { zOrder: () => 'bottom', renderer: () => boxes },
    { zOrder: () => 'normal', renderer: () => names }
  ];
  return { paneViews: () => views };
}
