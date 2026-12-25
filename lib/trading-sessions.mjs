import { firstAtOrAfter } from './chart-viewport.mjs';
import { goldHistoryClock } from './gold-history-clock.mjs';
import { nextBucket } from './market.mjs';

export const markets = [
  { id: 'tokyo', name: 'Tokyo', short: 'TYO', zone: 'Asia/Tokyo', open: '09:00', close: '18:00', light: '#7846bb', dark: '#bb99fb' },
  { id: 'london', name: 'London', short: 'LDN', zone: 'Europe/London', open: '08:00', close: '17:00', light: '#2462ca', dark: '#7db7ff' },
  { id: 'ny', name: 'New York', short: 'NY', zone: 'America/New_York', open: '08:00', close: '17:00', light: '#ac5706', dark: '#ffb665' },
  { id: 'sydney', name: 'Sydney', short: 'SYD', zone: 'Australia/Sydney', open: '08:00', close: '17:00', light: '#007e76', dark: '#4ad0bf' }
];

const day = 86400;
const formatters = new Map();
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function sessionSettings(raw) {
  const hours = {};
  for (const market of markets) {
    const saved = raw?.hours?.[market.id];
    const valid = validTime(saved?.open) && validTime(saved?.close) && saved.open !== saved.close;
    hours[market.id] = {
      visible: typeof saved?.visible === 'boolean' ? saved.visible : market.id !== 'sydney',
      open: valid ? saved.open : market.open,
      close: valid ? saved.close : market.close
    };
  }
  return {
    enabled: raw?.enabled !== false && Object.values(hours).some(item => item.visible),
    prices: raw?.prices === true, hours
  };
}

export function supportsSessions(frame, kind) {
  return nextBucket(0, frame) <= 3600 && !['Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'].includes(kind);
}

// A trading date is the opening city's calendar date, represented by midnight
// UTC for date arithmetic. Resolve both endpoints with the offset on that date.
function localToUtc(date, time, zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }));
  }
  const formatter = formatters.get(zone);
  const [hour, minute] = time.split(':').map(Number);
  const wall = date + hour * 3600 + minute * 60;
  let utc = wall;
  for (let i = 0; i < 3; i++) {
    const label = formatter.formatToParts(utc * 1000).find(part => part.type === 'timeZoneName').value;
    const offset = label === 'GMT' ? 0 : (label[3] === '-' ? -1 : 1) *
      (Number(label.slice(4, 6)) * 3600 + Number(label.slice(7)) * 60);
    if (wall - offset === utc) break;
    utc = wall - offset;
  }
  return utc;
}

export function sessionWindow(date, zone, hours) {
  const endDate = hours.close < hours.open ? date + day : date;
  return { start: localToUtc(date, hours.open, zone), end: localToUtc(endDate, hours.close, zone) };
}

export function sessionReader(settings, clockId) {
  const clock = goldHistoryClock(clockId);
  const calendar = new Map();
  const enabled = markets.filter(market => settings.hours[market.id].visible);
  function windows(date) {
    if (!calendar.has(date)) {
      if (calendar.size >= 512) calendar.delete(calendar.keys().next().value);
      const weekday = new Date(date * 1000).getUTCDay();
      calendar.set(date, weekday === 0 || weekday === 6 ? [] : enabled.map(market => {
        const { start, end } = sessionWindow(date, market.zone, settings.hours[market.id]);
        return { market, start: clock.toStored(start), end: clock.toStored(end) };
      }));
    }
    return calendar.get(date);
  }

  // Read entire ranges crossing the viewport, limited by the candles supplied
  // by the chart. During replay that list ends at the replay cursor.
  return (bars, left, right) => {
    if (!settings.enabled || !bars.length || right < left) return [];
    const ranges = [];
    const first = Math.floor(clock.toUtc(left) / day) * day - 2 * day;
    const last = Math.floor(clock.toUtc(right) / day) * day + day;
    for (let date = first; date <= last; date += day) {
      for (const window of windows(date)) {
        if (window.end <= left || window.start > right) continue;
        const begin = firstAtOrAfter(bars, window.start);
        const end = firstAtOrAfter(bars, window.end);
        if (begin === end || bars[begin].time > right || bars[end - 1].time < left) continue;
        let high = -Infinity, low = Infinity;
        for (let i = begin; i < end; i++) {
          high = Math.max(high, bars[i].high);
          low = Math.min(low, bars[i].low);
        }
        ranges.push({ market: window.market, begin: bars[begin].time, last: bars[end - 1].time, high, low });
      }
    }
    return ranges.sort((a, b) => a.begin - b.begin);
  };
}
