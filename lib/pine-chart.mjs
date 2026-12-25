import { CHART_STYLE_SECTIONS } from './chart-styles.mjs';
import { chartClockId } from './gold-history-clock.mjs';
import { nextBucket } from './market.mjs';

const derivedKinds = new Set(CHART_STYLE_SECTIONS.find((s) => s.id === 'derived').items.map((item) => item.id));

export function pineLineData(plot) {
  if (plot.style !== 'linebr') return plot.data;
  // Lightweight Charts skips whitespace and takes each segment's color from
  // its left point. Hide the segment leading out of each valid run.
  return plot.data.map((point, i, data) =>
    point.value !== undefined && data[i + 1] && data[i + 1].value === undefined
      ? { ...point, color: 'transparent' } : point
  );
}

function fixedZone(minutes) {
  if (!Number.isInteger(minutes) || !minutes || Math.abs(minutes) >= 1440) return 'Etc/UTC';
  const offset = Math.abs(minutes);
  return 'UTC' + (minutes < 0 ? '-' : '+') + Math.floor(offset / 60) + ':' + String(offset % 60).padStart(2, '0');
}

// Script time follows the feed, independently of the user's display clock.
// The Strategy Tester sizes orders in units, so keep the engine's unit point value.
export function pineChartContext({ frame, kind, symbol, digits, tickSize, currency, brokerTz, broker, offsetMinutes }) {
  const months = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 }[frame];
  const seconds = nextBucket(0, frame);
  return {
    timeframeSeconds: seconds,
    timeframeMultiplier: months || (frame === '1W' ? 1 : undefined),
    timeframePeriod: months ? months + 'M' : /[DW]$/.test(frame) ? frame
      : seconds < 60 ? seconds + 'S' : String(seconds / 60),
    clockId: chartClockId({ broker, brokerTz, offsetMinutes }),
    barCloseTime: months ? (time) => nextBucket(time, frame) : undefined,
    isStandard: !derivedKinds.has(kind),
    syminfo: {
      ticker: symbol,
      currency: currency || 'USD',
      timezone: brokerTz || fixedZone(offsetMinutes),
      mintick: Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 1 / 10 ** digits
    }
  };
}
