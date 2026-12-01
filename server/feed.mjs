import { parseQuote, bucket, validOHLC } from '../lib/market.mjs';

const BASE = 'https://api.gold-api.com';

/** Honor the provider's remaining cache lifetime; default to 30 seconds without a usable header. */
export function livePollDelay(cache) {
  return Number.isFinite(cache) && cache > 0 ? Math.max(1000, cache * 1000 + 250) : 30000;
}

/** Return true during standard spot-gold weekend closure (Fri 22:00 UTC through Sun 22:00 UTC). */
export function isClosedSpotTime(unixSeconds) {
  const d = new Date(unixSeconds * 1000);
  const day = d.getUTCDay();
  const hour = d.getUTCHours();
  return day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 22);
}

export function historyFrames(slot) {
  return slot < 12 ? ['5m'] : slot % 5 === 1 ? ['1D', '5m', '1m'] : slot % 10 === 7 ? ['1m', '5m', '1D'] : ['5m', '1D', '1m'];
}

export function startFeed(store, broadcast, { key = process.env.GOLD_API_KEY, fetcher = fetch } = {}) {
  let stopped = false;
  let liveTimer;
  let historyTimer;
  let liveRun = false;
  let historyRun = false;
  const state = { lastPoll: null, error: null, historyError: null, keyConfigured: !!key };

  const attemptedStmt = store.db.prepare('SELECT status, at FROM attempted WHERE frame=? AND time=?');
  const historyPutStmt = store.db.prepare('INSERT OR REPLACE INTO history VALUES(?,?,?,?,?)');
  const reqUpdateStmt = store.db.prepare('UPDATE requests SET status=? WHERE id=?');
  const attemptedSetStmt = store.db.prepare('INSERT OR REPLACE INTO attempted VALUES(?,?,?,?)');

  async function live() {
    if (stopped || liveRun) return;
    liveRun = true;
    let delay = 30000;
    try {
      const res = await fetcher(BASE + '/price/XAU', { signal: AbortSignal.timeout(10000), cache: 'no-store' });
      if (!res.ok) throw Error('Live HTTP ' + res.status);
      const q = parseQuote(await res.json());
      store.ingest(q);
      state.lastPoll = Date.now();
      state.error = null;
      broadcast({ type: 'quote', quote: store.latest(), status: state });
      const cache = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]);
      delay = livePollDelay(cache);
    } catch (e) {
      state.error = e.message;
      delay = 60000;
      broadcast({ type: 'status', status: state });
    } finally {
      liveRun = false;
      if (!stopped) liveTimer = setTimeout(live, delay);
    }
  }

  function choose() {
    const now = Math.floor(Date.now() / 1000);
    const slot = store.meta('historySlot') || 0;
    const day = bucket(now, '1D');
    const five = bucket(now, '5m');
    if (slot >= 12 && slot % 10 === 9) {
      const k = Math.floor(slot / 10) % 12;
      const group = ['day', 'week', 'month', 'year'][Math.floor(k / 3)];
      const aggregation = ['max', 'min', 'avg'][k % 3];
      return { aggregate: true, group, aggregation, slot, t: day - Number(process.env.BACKFILL_DAYS || 365) * 86400, end: day - 1 };
    }
    const frames = historyFrames(slot);
    for (const f of frames) {
      const step = f === '1D' ? 86400 : f === '1m' ? 60 : 300;
      const depth =
        f === '1D'
          ? Number(process.env.BACKFILL_DAYS || 365)
          : f === '1m'
            ? Number(process.env.BACKFILL_MINUTE_DAYS || 1)
            : Number(process.env.BACKFILL_INTRADAY_DAYS || 7);
      const end = f === '1D' ? day : f === '1m' ? bucket(now, '1m') : five;
      let t = store.meta('cursor:' + f) ?? end - step;
      if (t < end - depth * 86400) t = end - step;
      for (let i = 0; i < Math.min((depth * 86400) / step, 10000); i++, t -= step) {
        if (t < end - depth * 86400) t = end - step;
        if (f !== '1D' && isClosedSpotTime(t)) continue;
        if (f === '1D' && new Date(t * 1000).getUTCDay() === 6) continue;
        const prior = attemptedStmt.get(f, t);
        if (prior && (prior.status === 'ok' || prior.status === 'empty' || Date.now() - prior.at < 3600000)) continue;
        return { f, t, step, slot };
      }
    }
    return null;
  }

  async function history() {
    if (stopped || historyRun || !key) return;
    historyRun = true;
    try {
      const blocked = store.meta('historyBlockedUntil') || 0;
      if (Date.now() < blocked) return;
      const work = choose();
      if (!work) return;
      const { f, t, step, slot } = work;
      const path = work.aggregate
        ? `/history?symbol=XAU&startTimestamp=${t}&endTimestamp=${work.end}&groupBy=${work.group}&aggregation=${work.aggregation}&orderBy=asc`
        : `/ohlc/XAU?startTimestamp=${t}&endTimestamp=${t + step - 1}`;
      const id = store.reserve(path);
      if (id === null) return;
      store.meta('historySlot', slot + 1);
      let status = 'error';
      try {
        const res = await fetcher(BASE + path, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(15000), cache: 'no-store' });
        if (res.status === 429) {
          store.meta('historyBlockedUntil', Date.now() + 3600000);
          throw Error('History quota; paused for one hour');
        }
        if (res.status === 401 || res.status === 403) {
          store.meta('historyBlockedUntil', Date.now() + 3600000);
          throw Error('History key rejected');
        }
        if (res.status === 404) {
          status = 'empty';
          if (!work.aggregate) store.meta('cursor:' + f, t - step);
          return;
        }
        if (!res.ok) throw Error('History HTTP ' + res.status);
        const x = await res.json();
        if (work.aggregate) {
          if (!Array.isArray(x)) throw Error('Unrecognized history response');
          const field = work.aggregation + '_price';
          const rows = x.filter((r) => (typeof r[work.group] === 'string' || typeof r[work.group] === 'number') && Number.isFinite(r[field]));
          if (x.length && !rows.length) throw Error('Unrecognized history fields');
          store.db.exec('BEGIN');
          try {
            for (const r of rows) historyPutStmt.run(work.group, work.aggregation, String(r[work.group]), r[field], JSON.stringify(r));
            store.db.exec('COMMIT');
          } catch (e) {
            store.db.exec('ROLLBACK');
            throw e;
          }
          status = 'ok';
          state.historyError = null;
          broadcast({ type: 'history' });
          return;
        }
        if (!validOHLC(x)) throw Error('Unrecognized OHLC response');
        if (x.startTimestamp !== t || x.endTimestamp !== t + step - 1) throw Error('OHLC range mismatch');
        store.saveOfficial(f, t, x);
        // Advance cursor only after persisting the bar so transient failures retry on the same slot.
        store.meta('cursor:' + f, t - step);
        status = 'ok';
        state.historyError = null;
        broadcast({ type: 'history', frame: f, time: t });
      } catch (e) {
        state.historyError = e.message;
      } finally {
        reqUpdateStmt.run(status, id);
        if (!work.aggregate) attemptedSetStmt.run(f, t, status, Date.now());
      }
    } finally {
      historyRun = false;
      if (!stopped) historyTimer = setTimeout(history, 365000);
    }
  }

  live();
  if (key) historyTimer = setTimeout(history, 1000);

  return {
    state,
    stop() {
      stopped = true;
      clearTimeout(liveTimer);
      clearTimeout(historyTimer);
    }
  };
}
