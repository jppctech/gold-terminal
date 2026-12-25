import { analyzeGoldSession, isGoldUsd } from '../lib/gold-session-breakout.mjs';
import { analyzeGoldLiquiditySweep } from '../lib/gold-liquidity-sweep.mjs';
import { analyzeGoldChampion } from '../lib/gold-champion-quad.mjs';
import { goldClockId, goldHistoryClock } from '../lib/gold-history-clock.mjs';

const sessionLimits = { '1m': 5000, '1D': 7, '15m': 250, '1h': 250, '4h': 250 };
const sweepLimits = { '1m': 5000, '5m': 1200, '1h': 250, '4h': 250 };
const championLimits = { '1m': 4500, '5m': 950, '1h': 750, '4h': 120, '1D': 60 };
const VALID_STUDIES = new Set(['session', 'liquidity', 'champion-multi', 'quad-m5', 'champion-fusion', 'champion-sprint30', 'champion-apex6r', 'champion-shift-scalp']);

export function createGoldSessionStudy(instruments, primary, marketState) {
  const cache = new Map();
  return async function read(params, now = Math.floor(Date.now() / 1000)) {
    const study = params.get('study') || 'session';
    if (!VALID_STUDIES.has(study)) throw Object.assign(Error('Unknown gold study.'), { status: 400 });
    const isChampion = study === 'champion-multi' || study === 'quad-m5' || study === 'champion-fusion' || study === 'champion-sprint30' || study === 'champion-apex6r' || study === 'champion-shift-scalp';
    const limits = isChampion ? championLimits : study === 'liquidity' ? sweepLimits : sessionLimits;
    const raw = params.get('at');
    const at = raw === null ? now : Number(raw);
    if (!Number.isSafeInteger(at) || at <= 0) {
      throw Object.assign(Error('Invalid study time.'), { status: 400 });
    }
    const instrument = await instruments.resolve(params.get('instrument'));
    if (!instrument) throw Object.assign(Error('Waiting for the MT5 instrument.'), { status: 404 });
    if (!isGoldUsd(instrument.symbol)) throw Object.assign(Error('This study uses MT5 XAUUSD.'), { status: 400 });
    const store = instruments.storeFor(instrument);
    const isPrimary = store === primary;
    const clockId = goldClockId(instrument.feed);
    const clock = goldHistoryClock(clockId);
    const instant = raw === null ? now : clock.toUtc(at);
    if (instant > now + 300) throw Object.assign(Error('Invalid study time.'), { status: 400 });
    const asOf = Math.min(instant, now);
    const cursor = clock.toStored(asOf);
    const point = (isPrimary ? marketState.point : instrument.point)
      || 10 ** -(instrument.digits ?? marketState.digits ?? 2);
    const tickSize = (isPrimary ? marketState.tickSize || marketState.point : instrument.tickSize) || point;
    const key = JSON.stringify([instrument.id, study, raw === null ? 'live' : asOf, tickSize]);
    const existing = cache.get(key);
    if (existing && now < existing.expires) return existing.result;

    const result = (async () => {
      const before = cursor + 1;
      const history = Object.fromEntries(Object.entries(limits).map(([frame, limit]) =>
        [frame, store.candles(frame, limit, before)]));
      if (!isPrimary && raw === null && (!history['1m'].length || cursor - history['1m'].at(-1).time > 120)) {
        // Alternate broker instruments have no continuous backfill lane.
        // Refresh their MT5 data through the same history service as the chart.
        await Promise.all(Object.entries(limits).map(async ([frame, limit]) => {
          const data = await instruments.candles(instrument, frame, limit, before, false);
          history[frame] = data.bars;
        }));
      }
      if (clockId) {
        for (const [frame, bars] of Object.entries(history)) {
          history[frame] = bars.map(bar => ({ ...bar, time: clock.toUtc(bar.time) }));
        }
      }
      const input = { minutes: history['1m'], days: history['1D'], frames: history };
      if (isChampion) {
        const mode = study === 'champion-shift-scalp'
          ? 'shift-scalp'
          : study === 'champion-apex6r' ? 'apex6r'
          : study === 'champion-sprint30' ? 'sprint30'
          : study === 'champion-fusion' ? 'fusion'
          : study === 'quad-m5' ? 'm5' : 'multi';
        const phase = params.get('phase') === 'funded' ? 'funded' : 'eval';
        return { ...analyzeGoldChampion(input, { mode, phase, asOf, tickSize, point }), clock: clockId };
      }
      const analyze = study === 'liquidity' ? analyzeGoldLiquiditySweep : analyzeGoldSession;
      return { ...analyze(input, { asOf, tickSize }), clock: clockId };
    })();
    cache.delete(key);
    if (cache.size >= 32) cache.delete(cache.keys().next().value);
    cache.set(key, { expires: now + (raw === null ? (isChampion ? 4 : 12) : 30), result });
    try {
      return await result;
    } catch (error) {
      if (cache.get(key)?.result === result) cache.delete(key);
      throw error;
    }
  };
}
