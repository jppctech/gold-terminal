import { firstAtOrAfter } from '../lib/chart-viewport.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { nextBucket } from '../lib/market.mjs';

export function goldSessionLayer(chart, series, data, frame, isDark, getBars) {
  const timeScale = chart.timeScale();
  const { toStored } = goldHistoryClock(data.clock);
  const areaColor = isDark ? '#b6b3ff' : '#5149be';
  const buyColor = isDark ? '#61d5ac' : '#057a56';
  const sellColor = isDark ? '#ff9caa' : '#ba3453';
  const background = isDark ? '#202431' : '#ffffff';

  const renderer = {
    draw(target) {
      target.useMediaCoordinateSpace(({ context, mediaSize: { width, height } }) => {
        const bars = getBars();
        if (!bars.length) return;
        const firstTime = bars[0].time;
        const lastTime = nextBucket(bars.at(-1).time, frame);
        const padding = timeScale.options().barSpacing / 2;
        const boundaryX = (time) => {
          const i = firstAtOrAfter(bars, time);
          const point = bars[i] || bars.at(-1);
          const x = timeScale.timeToCoordinate(point.time);
          return x === null ? null : x + (i === bars.length ? padding : -padding);
        };
        const priceY = price => series.priceToCoordinate(price);

        context.save();
        context.font = '600 11px "Segoe UI", sans-serif';
        context.textBaseline = 'middle';
        function label(text, x, y, color) {
          const span = context.measureText(text).width + 10;
          if (x < 0 || x + span > width || y < 10 || y > height - 10) return;
          context.fillStyle = background;
          context.fillRect(x, y - 8, span, 16);
          context.fillStyle = color;
          context.fillText(text, x + 5, y);
        }
        function line(price, left, right, color, dash) {
          const y = priceY(price);
          if (left >= right || y === null || y < 0 || y > height) return null;
          context.strokeStyle = color;
          context.setLineDash(dash);
          context.beginPath();
          context.moveTo(left, y);
          context.lineTo(right, y);
          context.stroke();
          context.setLineDash([]);
          return y;
        }
        for (const session of data.sessions) {
          if (!session.area) continue;
          const startTime = toStored(session.start), endTime = toStored(session.end);
          if (endTime <= firstTime || startTime >= lastTime) continue;
          const start = boundaryX(startTime);
          const end = boundaryX(endTime);
          if (start === null || end === null || end < 0 || start > width) continue;
          const left = Math.max(0, start), right = Math.min(width, end);
          const upper = line(session.area.high, left, right, areaColor, [5, 4]);
          const lower = line(session.area.low, left, right, areaColor, [5, 4]);
          if (right - left > 85) {
            if (upper !== null) label('VAH', left + 4, upper, areaColor);
            if (lower !== null) label('VAL', left + 4, lower, areaColor);
          }
          const { signal } = session;
          if (!signal) continue;
          const signalTime = toStored(signal.time);
          if (signalTime < firstTime || signalTime >= lastTime) continue;
          const candle = bars[firstAtOrAfter(bars, signalTime + 1) - 1];
          if (!candle || signalTime >= nextBucket(candle.time, frame)) continue;
          const x = timeScale.timeToCoordinate(candle.time);
          if (x === null || x > width) continue;
          const color = signal.side > 0 ? buyColor : sellColor;
          const planRight = Math.min(width - 6, Math.max(right, x + 68));
          const zoneTop = priceY(signal.zoneHigh), zoneBottom = priceY(signal.zoneLow);
          const from = Math.max(0, x);
          if (zoneTop !== null && zoneBottom !== null && from < planRight) {
            context.fillStyle = color;
            context.globalAlpha = .12;
            context.fillRect(from, Math.min(zoneTop, zoneBottom), planRight - from, Math.max(2, Math.abs(zoneTop - zoneBottom)));
            context.globalAlpha = 1;
          }
          const stop = line(signal.stop, from, planRight, sellColor, [3, 4]);
          const entry = line(signal.entry, from, planRight, color, []);
          const targetPrice = line(signal.target, from, planRight, buyColor, [3, 4]);
          if (entry !== null) label(signal.side > 0 ? 'Buy setup' : 'Sell setup', from + 3, entry, color);
          if (stop !== null && (entry === null || Math.abs(stop - entry) > 16)) label('SL', planRight - 24, stop, sellColor);
          if (targetPrice !== null) label('TP', planRight - 24, targetPrice, buyColor);
        }
        context.restore();
      });
    }
  };
  const views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  return { paneViews: () => views };
}

export function goldLiquidityLayer(chart, series, data, frame, isDark, getBars) {
  const timeScale = chart.timeScale();
  const { toStored } = goldHistoryClock(data.clock);
  const amber = isDark ? '#f0be72' : '#986112';
  const teal = isDark ? '#62dec1' : '#00775f';
  const red = isDark ? '#ff9caa' : '#b33253';
  const surface = isDark ? '#202431' : '#ffffff';
  const colorFor = side => side > 0 ? teal : red;

  const renderer = { draw(target) {
    target.useMediaCoordinateSpace(({ context, mediaSize: { width, height } }) => {
      const bars = getBars();
      if (!bars.length) return;
      const first = bars[0].time, last = nextBucket(bars.at(-1).time, frame);
      const spacing = timeScale.options().barSpacing;
      const yAt = price => series.priceToCoordinate(price);
      function xAt(utc) {
        const time = toStored(utc);
        if (time < first) return timeScale.timeToCoordinate(first) - spacing / 2;
        if (time >= last) return timeScale.timeToCoordinate(bars.at(-1).time) + spacing / 2;
        const bar = bars[firstAtOrAfter(bars, time + 1) - 1];
        return timeScale.timeToCoordinate(bar.time);
      }
      function label(text, x, y, color) {
        const span = context.measureText(text).width + 10;
        if (x < 0 || x + span > width || y < 9 || y > height - 9) return;
        context.fillStyle = surface;
        context.fillRect(x, y - 8, span, 16);
        context.fillStyle = color;
        context.fillText(text, x + 5, y);
      }
      function band(low, high, left, right, color) {
        const y1 = yAt(low), y2 = yAt(high);
        if (left >= right || y1 === null || y2 === null) return;
        context.fillStyle = color;
        context.globalAlpha = Math.abs(y1 - y2) > height / 2 ? .035 : .085;
        context.fillRect(left, Math.min(y1, y2), right - left, Math.max(2, Math.abs(y1 - y2)));
        context.globalAlpha = 1;
      }
      function guide(price, left, right, color, dash, text, alignRight = false) {
        const y = yAt(price);
        if (left >= right || y === null || y < 0 || y > height) return;
        context.strokeStyle = color;
        context.setLineDash(dash);
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.setLineDash([]);
        if (text && right - left > 74) {
          const x = alignRight ? right - context.measureText(text).width - 16 : left + 3;
          label(text, x, y, color);
        }
      }

      context.save();
      context.font = '600 11px "Segoe UI", sans-serif';
      context.textBaseline = 'middle';
      const visibleSweeps = data.sweeps.filter(sweep => {
        const x = xAt(sweep.open);
        return toStored(sweep.time) >= first && toStored(sweep.open) < last && x >= -spacing && x < width;
      });
      const visibleSetups = data.signals.filter(setup => {
        const time = toStored(setup.time);
        if (time < first || time >= last) return false;
        const x = xAt(setup.time);
        return x >= 0 && x < width;
      });
      // The trade's original range takes priority when panning to a past entry.
      const viewed = visibleSetups.at(-1);
      const viewedSweep = viewed ? data.sweeps.find(sweep => sweep.time === viewed.sweepAt) : visibleSweeps.at(-1);
      const active = viewedSweep?.time === data.pending?.time ? data.pending : viewedSweep;
      const range = active?.range || viewed?.range || data.range;
      if (range && toStored(range.knownAt) < last) {
        const left = Math.max(0, xAt(range.knownAt));
        const right = Math.min(width, active ? Math.max(left, xAt(active.time + 14400)) : width);
        guide(range.high, left, right, amber, [5, 5], 'H1 high', true);
        guide(range.midpoint, left, right, amber, [2, 5], '50%', true);
        guide(range.low, left, right, amber, [5, 5], 'H1 low', true);
        const keyZone = active?.zone || data.zone;
        if (keyZone) {
          const color = colorFor(keyZone.side);
          band(keyZone.blockLow, keyZone.blockHigh, left, right, color);
          band(keyZone.gapLow, keyZone.gapHigh, left, right, color);
        }
        const reload = active?.reload || viewed?.reload;
        if (reload && active) band(reload.low, reload.high, Math.max(left, xAt(reload.time)), right, colorFor(active.side));
      }
      for (const sweep of visibleSweeps) {
        const x = xAt(sweep.open), y = yAt(sweep.extreme);
        if (y !== null) label('H1 sweep', Math.max(0, x + 6), y + sweep.side * 12, colorFor(sweep.side));
      }
      for (const setup of visibleSetups) {
        const x = xAt(setup.time);
        const right = Math.min(width - 6, x + 145);
        if (x < 0 || x >= right) continue;
        const direction = setup.side > 0 ? ' long' : ' short';
        guide(setup.entry, x, right, colorFor(setup.side), [], 'Model ' + setup.model + direction);
        guide(setup.stop, x, right, red, [3, 4], 'SL ' + setup.model);
        guide(setup.target, x, right, teal, [3, 4], 'TP ' + setup.model);
      }
      context.restore();
    });
  } };
  const views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  return { paneViews: () => views };
}
