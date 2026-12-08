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

export async function loadCachedBars(source, frame) {
  const key = cacheKey(source, frame);
  const db = await openCacheDb();
  if (db) {
    try {
      const rec = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (rec && Array.isArray(rec.bars) && rec.bars.length) {
        return rec.bars;
      }
    } catch {
      /* fall through to localStorage */
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.bars)) return parsed.bars;
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function saveCachedBars(source, frame, bars) {
  if (!Array.isArray(bars) || !bars.length) return 0;
  const key = cacheKey(source, frame);
  const existing = await loadCachedBars(source, frame);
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
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
      return merged.length;
    } catch {
      /* fall through to localStorage */
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const slice = merged.slice(-LS_FALLBACK_MAX);
      localStorage.setItem(
        LS_PREFIX + key,
        JSON.stringify({ updatedAt: record.updatedAt, count: slice.length, bars: slice })
      );
    }
  } catch {
    /* quota exceeded — ignore gracefully */
  }
  return merged.length;
}

export async function getBarCacheStats() {
  const db = await openCacheDb();
  if (db) {
    try {
      const rows = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      return rows.map((r) => ({
        key: r.key,
        source: r.source,
        frame: r.frame,
        count: r.count || r.bars?.length || 0,
        first: r.first,
        last: r.last,
        updatedAt: r.updatedAt
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export async function clearBarCache() {
  const db = await openCacheDb();
  if (db) {
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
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
