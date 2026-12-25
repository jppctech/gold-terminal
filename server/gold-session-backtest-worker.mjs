import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { firstAtOrAfter } from '../lib/chart-viewport.mjs';
import { prepareGoldChampionContext } from '../lib/gold-champion-quad.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import { prepareGoldLiquiditySweep } from '../lib/gold-liquidity-sweep.mjs';
import { createGoldBacktest } from '../lib/gold-session-backtest.mjs';
import { prepareGoldSessionTrend } from '../lib/gold-session-breakout.mjs';
import { goldStrategy } from '../lib/gold-strategies.mjs';

const DAY = 86400;
const { dbPath, scope, now, dateRange, costs, clock: clockId, strategy } = workerData;
const clock = goldHistoryClock(clockId);

function run() {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=5000; BEGIN');
    const table = scope ? 'mt5_instrument_bars' : 'mt5_bars';
    const where = scope ? 'instrument=? AND frame=?' : 'frame=?';
    const args = frame => scope ? [scope, frame] : [frame];
    const last = db.prepare(`SELECT time FROM ${table} WHERE ${where} AND time<=? ORDER BY time DESC LIMIT 1`)
      .get(...args('1m'), clock.toStored(now))?.time;
    const first = db.prepare(`SELECT time FROM ${table} WHERE ${where} ORDER BY time LIMIT 1`)
      .get(...args('1m'))?.time;
    if (!last || !first) return null;
    // The most recent observed M1 candle may still be forming.
    const to = Math.min(dateRange.to ?? Infinity, clock.toUtc(last));
    const requestedStart = dateRange.from ?? (dateRange.days ? to - dateRange.days * DAY : 0);
    const from = Math.max(clock.toUtc(first), requestedStart);
    if (from >= to) return null;

    const fields = 'time,open,high,low,close,tick_volume,spread';
    const between = db.prepare(`SELECT ${fields} FROM ${table}
      WHERE ${where} AND time>=? AND time<=? ORDER BY time`);
    const next = db.prepare(`SELECT ${fields} FROM ${table}
      WHERE ${where} AND time>=? AND time<=? ORDER BY time LIMIT 1`);
    function range(frame, start, end) {
      const rows = between.all(...args(frame), clock.toStored(start), clock.toStored(end));
      if (clockId) for (const bar of rows) bar.time = clock.toUtc(bar.time);
      return rows;
    }

    // Keep continuous higher-frame trend and sweep state. Streaming only the
    // fast frames lets the worker evaluate the full broker archive in bounds.
    const spec = goldStrategy(strategy);
    const { model, champion } = spec;
    const frameNames = champion ? ['1h', '4h'] : model ? ['1h', '4h'] : ['15m', '1h', '4h'];
    const frames = Object.fromEntries(frameNames.map(frame => [frame, range(frame, 0, to)]));
    const days = model ? [] : range('1D', 0, to);
    const trendAt = (model || champion) ? null : prepareGoldSessionTrend(frames);
    const sweepContext = model ? prepareGoldLiquiditySweep(frames, to) : null;
    const championContext = champion ? prepareGoldChampionContext(frames, days, to) : null;
    const test = createGoldBacktest(strategy, { ...costs, clock: clockId });
    let start = from;
    while (start < to) {
      const end = Math.min(to, (Math.floor(start / DAY) + 90) * DAY);
      const priorDay = days[firstAtOrAfter(days, start + 1) - 2]?.time;
      const warm = champion ? Math.max(0, start - 3 * DAY) : Math.max(0, Math.min(start - 2 * DAY, priorDay ?? Infinity));
      const minutes = range('1m', warm, end - 1);
      const sentinel = next.get(...args('1m'), clock.toStored(end), last);
      if (sentinel) {
        sentinel.time = clock.toUtc(sentinel.time);
        minutes.push(sentinel);
      }
      const input = {
        minutes,
        days,
        frames: (model || champion) ? { '5m': range('5m', warm, end) } : frames
      };
      test.consume(input, { from: start, to: end, trendAt, sweepContext, championContext });
      start = end;
    }
    db.exec('COMMIT');
    const result = test.finish();
    return result.barsProcessed ? result : null;
  } finally {
    db.close();
  }
}

try {
  const result = run();
  if (result) parentPort.postMessage({ result });
  else parentPort.postMessage({ error: 'No completed MT5 M1 candles are saved for this period.', status: 422 });
} catch (error) {
  parentPort.postMessage({ error: error.message, status: 503 });
}
