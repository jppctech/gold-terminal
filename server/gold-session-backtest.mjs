import { Worker } from 'node:worker_threads';
import { goldClockId } from '../lib/gold-history-clock.mjs';
import { isGoldUsd } from '../lib/gold-session-breakout.mjs';
import { goldStrategy } from '../lib/gold-strategies.mjs';

const error = (message, status = 400) => Object.assign(Error(message), { status });
const periodDays = new Map([['1d', 1], ['7d', 7], ['30d', 30], ['90d', 90], ['365d', 365]]);

function utcDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) throw error('Choose valid UTC dates.');
  const time = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw error('Choose valid UTC dates.');
  return time / 1000;
}

function readOptions(params, tickSize, point) {
  const strategy = params.get('strategy') || 'session';
  if (!goldStrategy(strategy)) throw error('Unknown gold strategy.');
  const range = params.get('range') || 'all';
  let dateRange = {};
  if (range === 'custom') {
    const from = utcDate(params.get('customFrom')), last = utcDate(params.get('customTo'));
    if (from > last) throw error('Choose a start date on or before the end date.');
    dateRange = { from, to: last + 86400 };
  } else if (periodDays.has(range)) {
    dateRange = { days: periodDays.get(range) };
  } else if (range !== 'all') throw error('Unknown test period.');

  function number(key, fallback, min, max) {
    const raw = params.get(key);
    const value = raw === null || raw === '' ? fallback : Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) throw error('Invalid ' + key + '.');
    return value;
  }
  return {
    dateRange, strategy,
    costs: {
      tickSize, point,
      initialCapital: number('initialCapital', 10000, 0.01, 1e12),
      orderQty: number('orderQty', 1, 0.01, 1e9),
      commissionPct: number('commissionPct', 0, 0, 100),
      slippage: number('slippage', tickSize, 0, 1e6)
    }
  };
}

export function createGoldSessionBacktest({ dbPath, instruments, primary, marketState }) {
  let active = 0;
  return async function run(params, disconnect) {
    const instrument = await instruments.resolve(params.get('instrument'));
    if (!instrument) throw error('Waiting for the MT5 instrument.', 404);
    if (!isGoldUsd(instrument.symbol)) throw error('Select an MT5 XAUUSD chart to test a gold strategy.');
    const isPrimary = instrument.feed === primary.identity();
    const point = (isPrimary ? marketState.point : instrument.point) || 10 ** -(instrument.digits ?? marketState.digits ?? 2);
    const tickSize = (isPrimary ? marketState.tickSize : instrument.tickSize) || point;
    const options = readOptions(params, tickSize, point);
    instruments.storeFor(instrument); // Ensure a newly selected secondary instrument has its storage tables.
    const signal = AbortSignal.any([disconnect, AbortSignal.timeout(180000)]);
    signal.throwIfAborted();
    if (active >= 2) throw error('Strategy tests are busy. Try again shortly.', 429);

    const worker = new Worker(new URL('./gold-session-backtest-worker.mjs', import.meta.url), {
      workerData: {
        dbPath, scope: isPrimary ? '' : instrument.feed, now: Math.floor(Date.now() / 1000),
        clock: goldClockId(instrument.feed), ...options
      }
    });
    active++;
    let onAbort;
    try {
      return await new Promise((resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        worker.once('message', ({ result, error: message, status }) => {
          if (message) reject(error(message, status));
          else resolve(result);
        });
        worker.once('error', reject);
        worker.once('exit', () => reject(error('The backtest worker stopped before reporting results.', 503)));
      });
    } finally {
      signal.removeEventListener('abort', onAbort);
      await worker.terminate().catch(() => {});
      active--;
    }
  };
}
