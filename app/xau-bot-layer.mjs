import { firstAtOrAfter } from '../lib/chart-viewport.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { nextBucket } from '../lib/market.mjs';

// Locate the containing displayed candle, including broker-aligned 45m bars.
// Never snap an event across a market gap or a missing section of history.
export function containingBar(bars, time, frame) {
  const index = firstAtOrAfter(bars, Math.floor(time) + 1) - 1;
  const bar = bars[index];
  return bar && time < nextBucket(bar.time, frame) ? bar.time : null;
}

export function xauBotLayer(chart, series, data, frame, dark, getBars) {
  const scale = chart.timeScale();
  const { toStored } = goldHistoryClock(data.clockId);
  const { zones, pending, position, recent } = data.snapshot;
  const purple = dark ? '#d99cff' : '#8f34ac';
  const teal = dark ? '#53d8b6' : '#087d6e';
  const red = dark ? '#ff8393' : '#c33e52';
  const blue = dark ? '#93b4ff' : '#315dd0';
  const paper = dark ? '#171c28' : '#ffffff';
  const renderer = { draw(target) {
    target.useMediaCoordinateSpace(({ context: c, mediaSize: { width, height } }) => {
      const bars = getBars();
      if (!bars.length || !data.asOf) return;
      const first = bars[0].time;
      const last = nextBucket(bars.at(-1).time, frame);
      const asOf = toStored(data.asOf);
      if (asOf < first || asOf >= last + 60) return;
      const at = utc => {
        const time = toStored(utc);
        if (time < first) return 0;
        const candle = containingBar(bars, time, frame);
        return candle === null ? null : scale.timeToCoordinate(candle);
      };
      const y = price => series.priceToCoordinate(price);
      const labels = [];
      c.save();
      c.font = '600 11px "Segoe UI", sans-serif';
      c.textBaseline = 'middle';
      function label(text, x, top, color, alignRight = false) {
        const size = c.measureText(text).width + 12;
        const left = Math.max(2, Math.min(width - size - 2, alignRight ? x - size : x));
        if (top < 10 || top > height - 10 || size > width) return;
        if (labels.some(r => Math.abs(r.top - top) < 19 && left < r.end && left + size > r.left)) return;
        labels.push({ top, left, end: left + size, text, color });
      }
      function line(from, to, level, color, dashed = false) {
        c.strokeStyle = color;
        c.setLineDash(dashed ? [4, 3] : []);
        c.beginPath(); c.moveTo(from, level); c.lineTo(to, level); c.stroke();
        c.setLineDash([]);
      }
      function area(from, to, upper, lower, color, opacity) {
        c.fillStyle = color;
        c.globalAlpha = opacity;
        c.fillRect(from, upper, to - from, lower - upper);
        c.globalAlpha = 1;
      }
      const focus = position || pending;
      const boxes = focus ? [focus.zone, ...zones.filter(z => z.id !== focus.zone.id)] : zones;
      for (const z of boxes) {
        const x = at(z.time);
        const high = y(z.high), low = y(z.low);
        if (x === null || high === null || low === null || x > width) continue;
        const start = Math.max(0, x);
        const selected = focus?.zone.id === z.id;
        area(start, width, high, low, purple, selected ? .19 : .07);
        c.globalAlpha = selected ? .96 : .55;
        for (const bound of new Set([low, high])) line(start, width, bound, purple, !selected);
        c.globalAlpha = 1;
      }
      for (const p of [position, ...recent].filter(Boolean)) {
        if (p.exitTime && toStored(p.exitTime) < first) continue;
        const start = at(p.entryTime);
        if (start === null || start > width) continue;
        const open = !p.exitTime;
        const end = open ? width - 1 : at(p.exitTime);
        if (end === null || end < 0) continue;
        const entry = y(p.entry), stop = y(p.sl), target = y(p.tp);
        if ([entry, stop, target].includes(null)) continue;
        const left = Math.max(0, start), right = Math.min(width, Math.max(left + 3, end));
        area(left, right, entry, target, teal, open ? .19 : .09);
        area(left, right, entry, stop, red, open ? .18 : .09);
        line(left, right, entry, blue);
        line(left, right, target, teal, true);
        line(left, right, stop, red, true);
        const name = (p.side === 'long' ? 'Long' : 'Short') + ' ' + Math.round(p.score) + '/100';
        if (open) {
          label('Paper ' + name + '   ' + p.entry.toFixed(2), width - 4, entry, blue, true);
          label('SL  ' + p.sl.toFixed(2), width - 4, stop, red, true);
          label('TP  ' + p.tp.toFixed(2), width - 4, target, teal, true);
        } else {
          label(name + '   ' + (p.r === null ? 'Unverified' : p.r.toFixed(2) + 'R'), left, entry, blue);
        }
      }
      for (const z of boxes) {
        const x = at(z.time), low = y(z.low), high = y(z.high);
        if (x === null || x > width - 70 || low === null || high === null) continue;
        const title = (z.side === 'long' ? 'Demand' : 'Supply') +
          (pending?.zone.id === z.id ? '   Waiting for 1m' : '');
        label(title, Math.max(0, x) + 4, (low + high) / 2, purple);
      }
      for (const l of labels) {
        c.fillStyle = paper;
        c.fillRect(l.left, l.top - 9, l.end - l.left, 18);
        c.fillStyle = l.color;
        c.fillRect(l.left, l.top - 9, 2, 18);
        c.fillText(l.text, l.left + 7, l.top);
      }
      c.restore();
    });
  } };
  const views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  return { paneViews: () => views };
}
