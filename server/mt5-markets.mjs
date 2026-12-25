import { createHash } from 'node:crypto';
import { createMT5Worker } from './mt5-rpc.mjs';
import { openMT5Store } from './mt5-store.mjs';
import { createProfileReader } from './order-flow.mjs';

const baseFrames = { '45m': '15m', '3M': '1M', '6M': '1M', '1Y': '1M' };
const multipliers = { '45m': 3, '3M': 3, '6M': 6, '1Y': 12 };
const quoteExpiry = 600;

export function instrumentId(feed) {
  return createHash('sha256').update(feed).digest('hex').slice(0, 24);
}

export function assetGroup(path) {
  const name = String(path || '').toLowerCase();
  if (/crypto|digital asset/.test(name)) return 'Crypto';
  if (/index|indices/.test(name)) return 'Indices';
  if (/etf|fund/.test(name)) return 'ETFs';
  if (/stock|shares|equities/.test(name)) return 'Stocks';
  if (/forex|currencies/.test(name)) return 'Forex';
  if (/metal|energy|commodit/.test(name)) return 'Commodities';
  return 'Other';
}

const publicInstrument = ({ feed, ...instrument }) => instrument;

export function createMT5Markets(db, primary, {
  quotes = createMT5Worker('quotes'), history = createMT5Worker('history'), flow = createMT5Worker('flow')
} = {}) {
  const profiles = createProfileReader(flow);
  db.exec('CREATE TABLE IF NOT EXISTS mt5_instruments(id TEXT PRIMARY KEY, instrument TEXT NOT NULL)');
  const persisted = db.prepare('SELECT instrument FROM mt5_instruments WHERE id=?');
  const register = db.prepare('INSERT OR REPLACE INTO mt5_instruments VALUES (?, ?)');
  const stores = new Map();
  const snapshots = new Map();
  const historyRequests = new Map();
  const lastHistory = new Map();
  const quoteRequests = new Map();
  let catalog = new Map();
  let catalogLoaded = 0;
  let refreshingCatalog;

  function primaryInfo() {
    const feed = primary.identity();
    if (!feed) return null;
    const id = instrumentId(feed);
    const symbol = feed.split('|')[1];
    const known = persisted.get(id);
    const item = catalog.get(id) || (known && JSON.parse(known.instrument)) || { id, feed, symbol, description: symbol, group: 'Commodities' };
    if (!known) register.run(id, JSON.stringify(item));
    return item;
  }

  async function refreshCatalog() {
    if (catalogLoaded && Date.now() - catalogLoaded < 60000) return;
    refreshingCatalog ??= quotes.call({ command: 'catalog' })
      .then((reply) => {
        catalog = new Map(reply.symbols.map((item) => {
          const id = instrumentId(item.feed);
          return [id, { ...item, id, group: assetGroup(item.path) }];
        }));
        catalogLoaded = Date.now();
      })
      .finally(() => { refreshingCatalog = undefined; });
    await refreshingCatalog;
  }

  async function search(query, group, limit) {
    await refreshCatalog();
    const primaryId = primaryInfo()?.id;
    const term = query.toLowerCase();
    const rank = (item) => {
      const symbol = item.symbol.toLowerCase();
      if (!term) return item.id === primaryId ? 0 : 1;
      if (symbol === term) return 0;
      if (symbol.startsWith(term)) return 1;
      if (symbol.includes(term)) return 2;
      if (item.description?.toLowerCase().includes(term)) return 3;
      return 4;
    };
    const results = [...catalog.values()]
      .filter((item) => (!group || item.group === group) && rank(item) < 4)
      .sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
    // Search results can be pinned to a watchlist before they have been charted.
    return results.slice(0, limit).map((item) => {
      const known = persisted.get(item.id);
      if (!known || item.id === primaryId) register.run(item.id, JSON.stringify(item));
      return publicInstrument(item);
    });
  }

  async function resolve(id) {
    const top = primaryInfo();
    if (!id || id === top?.id) return top;
    if (!/^[a-f\d]{24}$/.test(id)) return null;
    let item = catalog.get(id);
    if (!item) {
      const known = persisted.get(id);
      if (known) item = JSON.parse(known.instrument);
    }
    if (!item) {
      await refreshCatalog();
      item = catalog.get(id);
    }
    if (item && !persisted.get(id)) register.run(id, JSON.stringify(item));
    return item || null;
  }

  function storeFor(instrument) {
    if (instrument.feed === primary.identity()) return primary;
    let store = stores.get(instrument.id);
    if (store) stores.delete(instrument.id);
    else store = openMT5Store(db, instrument.feed);
    if (stores.size >= 48) stores.delete(stores.keys().next().value);
    stores.set(instrument.id, store);
    return store;
  }

  function cacheQuote(id, quote, error) {
    snapshots.delete(id);
    if (snapshots.size >= 200) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(id, { checked: Date.now(), quote, error });
  }

  async function batchQuotes(ids) {
    const items = (await Promise.all(ids.map(resolve))).filter(Boolean);
    const now = Date.now();
    const missing = items.filter(({ id }) => !quoteRequests.has(id) && now - (snapshots.get(id)?.checked || 0) >= quoteExpiry);
    if (missing.length) {
      const request = quotes.call({ command: 'quotes', symbols: missing.map(({ symbol, feed }) => ({ symbol, feed })) });
      missing.forEach((item, index) => {
        const pending = request.then((rows) => {
          const snapshot = rows[index];
          if (!snapshot) throw Error('MT5 has no current quote for this symbol.');
          const isPrimary = item.feed === primary.identity();
          const disk = isPrimary ? null : storeFor(item);
          const prior = snapshots.get(item.id)?.quote || disk?.latest();
          if (prior && snapshot.time_msc < prior.time_msc) throw Error('MT5 returned an older quote.');
          if (!prior || snapshot.time_msc > prior.time_msc) disk?.ingest(snapshot);
          cacheQuote(item.id, snapshot);
        }).catch((failure) => {
          cacheQuote(item.id, snapshots.get(item.id)?.quote, failure.message || 'MT5 quotes unavailable.');
        }).finally(() => quoteRequests.delete(item.id));
        quoteRequests.set(item.id, pending);
      });
    }
    await Promise.all(items.map(({ id }) => quoteRequests.get(id)));
    return items.map((item) => {
      const snapshot = snapshots.get(item.id);
      const quote = snapshot?.quote || storeFor(item).latest();
      const error = snapshot?.error;
      return { ...publicInstrument(item), quote, cached: Boolean(error && quote), error };
    });
  }

  async function candles(instrument, frame, limit, before, older) {
    const store = storeFor(instrument);
    const bound = before ?? Math.floor(Date.now() / 1000) + 1;
    const base = baseFrames[frame] || frame;
    const count = Math.min(10000, Math.max(150, limit * (multipliers[frame] || 1) + 12));
    const key = `${instrument.id}:${base}:${older ? bound : 'latest'}`;
    let bars = store.candles(frame, limit, bound);
    let error;
    const previous = lastHistory.get(key);
    if ((!older || bars.length < limit) && (!previous || (Date.now() - previous.time > (older ? 30000 : 2500)) || previous.count < count)) {
      if (!historyRequests.has(key)) {
        const pending = history.call({ command: 'bars', symbol: instrument.symbol, feed: instrument.feed,
          frame: base, count, before: older ? bound : undefined }, 18000)
          .then((rows) => {
            if (rows.length) store.saveBars(base, rows);
            if (lastHistory.size >= 1000) lastHistory.delete(lastHistory.keys().next().value);
            lastHistory.set(key, { time: Date.now(), count, more: rows.length >= count || base === '30s' && rows.length > 0 });
          })
          .finally(() => historyRequests.delete(key));
        historyRequests.set(key, pending);
      }
      try { await historyRequests.get(key); } catch (failure) { error = failure.message; }
      bars = store.candles(frame, limit, bound);
    }
    return { frame, bars, quote: snapshots.get(instrument.id)?.quote || store.latest(),
      hasMore: bars.length === limit || Boolean(lastHistory.get(key)?.more) || Boolean(bars.length && store.hasOlder(frame, bars[0].time)),
      error, cached: Boolean(error && bars.length), instrument: publicInstrument(instrument) };
  }

  return {
    search, resolve, primaryInfo, batchQuotes, candles, storeFor,
    profiles,
    stop() { quotes.stop(); history.stop(); flow.stop(); }
  };
}
