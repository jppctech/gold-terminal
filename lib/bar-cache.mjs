/**
 * Client-side persistent candle cache using IndexedDB (high capacity for 100k+ 1m bars)
 * with graceful localStorage fallback for recent history and metadata.
 */

const DB_NAME = 'aurum-bars-v1';
const STORE_NAME = 'frames';
const DB_VERSION = 1;
const LS_PREFIX = 'aurum.bars.v1.';
const MAX_CACHED_BARS = 100000;
const LS_FALLBACK_MAX = 1500;

/** Pure merge helper: deduplicate by timestamp, sort ascending, cap at maxBars keeping newest. */
export function mergeBarBuffers(existing = [], incoming = [], maxBars = MAX_CACHED_BARS) {
  const byTime = new Map();
  for (const b of existing || []) {
    if (b && Number.isFinite(b.time) && Number.isFinite(b.close)) byTime.set(b.time, b);
  }
  for (const b of incoming || []) {
    if (b && Number.isFinite(b.time) && Number.isFinite(b.close)) byTime.set(b.time, b);
  }
  const sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
  return sorted.length > maxBars ? sorted.slice(-maxBars) : sorted;
}

/** Compact a bar to essential fields to keep IndexedDB/localStorage fast and lightweight. */
export function compactBar(b) {
  return {
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    samples: b.samples ?? b.tick_volume ?? 0,
    tick_volume: b.tick_volume ?? b.samples ?? 0,
    real_volume: b.real_volume ?? 0,
    spread: b.spread ?? 0,
    source: b.source || 'cached'
  };
}

let dbPromise = null;

function openCacheDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function cacheKey(source, frame) {
  return `${source || 'mt5'}:${frame}`;
}

// Workers can read IndexedDB, but only the window can read the small fallback.
export function cachedFallback(source, frame) {
  try { return localStorage.getItem(LS_PREFIX + cacheKey(source, frame)); }
  catch { return null; }
}

export function cacheFallbacks() {
  const entries = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name?.startsWith(LS_PREFIX)) entries.push([name.slice(LS_PREFIX.length), localStorage.getItem(name)]);
    }
  } catch { /* Storage may be unavailable. */ }
  return entries;
}

function withFallback(key, record, fallbackText) {
  const bars = Array.isArray(record?.bars) ? record.bars : [];
  try {
    if (fallbackText || typeof localStorage !== 'undefined') {
      const raw = fallbackText ?? localStorage.getItem(LS_PREFIX + key);
      const fallback = raw && JSON.parse(raw);
      // A failed IndexedDB write can leave an older record alongside a newer fallback.
      if (Array.isArray(fallback?.bars) && (!bars.length || fallback.updatedAt >= record.updatedAt)) {
        return { updatedAt: fallback.updatedAt, bars: mergeBarBuffers(bars, fallback.bars) };
      }
    }
  } catch {
    /* Browser storage may be unavailable. */
  }
  return { updatedAt: record?.updatedAt, bars };
}

export async function loadCachedBars(source, frame, fallbackText) {
  const key = cacheKey(source, frame);
  const db = await openCacheDb();
  let record;
  if (db) {
    try {
      record = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      });
    } catch {
      /* fall through to localStorage */
    }
  }
  return withFallback(key, record, fallbackText).bars;
}

export async function saveCachedBars(source, frame, bars, existingBars) {
  if (!Array.isArray(bars) || !bars.length) return 0;
  const key = cacheKey(source, frame);
  const existing = existingBars ?? await loadCachedBars(source, frame);
  const merged = mergeBarBuffers(existing, bars.map(compactBar), MAX_CACHED_BARS);
  const record = {
    key,
    source: source || 'mt5',
    frame,
    count: merged.length,
    first: merged[0]?.time ?? null,
    last: merged.at(-1)?.time ?? null,
    updatedAt: Date.now(),
    bars: merged
  };

  const db = await openCacheDb();
  if (db) {
    try {
      const committed = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
        tx.objectStore(STORE_NAME).put(record);
      });
      if (committed) return merged.length;
    } catch {
      /* fall through to localStorage */
    }
  }

  return saveFallback(source, frame, merged, record.updatedAt);
}

export function saveFallback(source, frame, merged, updatedAt = Date.now()) {
  try {
    if (typeof localStorage !== 'undefined') {
      const slice = merged.slice(-LS_FALLBACK_MAX);
      localStorage.setItem(
        LS_PREFIX + cacheKey(source, frame),
        JSON.stringify({ updatedAt, count: slice.length, bars: slice })
      );
      return slice.length;
    }
  } catch {
    /* quota exceeded — ignore gracefully */
  }
  return 0;
}

export async function getBarCacheStats(fallbacks = cacheFallbacks()) {
  const db = await openCacheDb();
  let rows = [];
  if (db) {
    try {
      rows = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
        tx.onabort = () => resolve([]);
      });
    } catch {
      /* fall through to localStorage */
    }
  }
  const records = new Map(rows.map((row) => [row.key, row]));
  for (const [key, text] of fallbacks) {
    const record = withFallback(key, records.get(key), text);
    if (!record.bars.length) continue;
    const separator = key.lastIndexOf(':');
    records.set(key, { ...record, key, source: key.slice(0, separator), frame: key.slice(separator + 1) });
  }
  return [...records.values()].map(({ key, source, frame, bars, updatedAt }) => ({
    key, source, frame, count: bars.length, first: bars[0]?.time, last: bars.at(-1)?.time, updatedAt
  }));
}

export async function clearBarCache() {
  const db = await openCacheDb();
  if (db) {
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
      });
    } catch {
      /* ignore */
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(LS_PREFIX)) localStorage.removeItem(k);
      }
    }
  } catch {
    /* ignore */
  }
}
