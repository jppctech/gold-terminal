import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { bucket, nextBucket, mergeBars, FRAMES, validOHLC } from '../lib/market.mjs';

const CHECKPOINT_MODES = new Set(['PASSIVE', 'FULL', 'RESTART', 'TRUNCATE']);

/** Open or initialize the local SQLite market database with WAL durability. */
export function openStore(dir = process.env.DATA_DIR || './data') {
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'market.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA busy_timeout=5000;
    PRAGMA wal_autocheckpoint=1000;
    CREATE TABLE IF NOT EXISTS quotes(time INTEGER PRIMARY KEY, price REAL NOT NULL, received INTEGER NOT NULL, raw TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS minute(time INTEGER PRIMARY KEY, open REAL, high REAL, low REAL, close REAL, samples INTEGER, first INTEGER, last INTEGER);
    CREATE TABLE IF NOT EXISTS official(frame TEXT, time INTEGER, open REAL, high REAL, low REAL, close REAL, raw TEXT, PRIMARY KEY(frame, time));
    CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, endpoint TEXT NOT NULL, status TEXT);
    CREATE INDEX IF NOT EXISTS request_at ON requests(at);
    CREATE TABLE IF NOT EXISTS attempted(frame TEXT, time INTEGER, status TEXT, at INTEGER, PRIMARY KEY(frame, time));
    CREATE TABLE IF NOT EXISTS history(grouping TEXT, aggregation TEXT, period TEXT, value REAL, raw TEXT, PRIMARY KEY(grouping, aggregation, period));
    CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS workspaces(key TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
  `);

  const quoteInsert = db.prepare('INSERT OR IGNORE INTO quotes VALUES(?,?,?,?)');
  const minInsert = db.prepare(`
    INSERT INTO minute VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(time) DO UPDATE SET
      high=max(high,excluded.high),
      low=min(low,excluded.low),
      open=CASE WHEN excluded.first<first THEN excluded.open ELSE open END,
      close=CASE WHEN excluded.last>last THEN excluded.close ELSE close END,
      samples=samples+1,
      first=min(first,excluded.first),
      last=max(last,excluded.last)
  `);
  const latestQuoteStmt = db.prepare('SELECT * FROM quotes ORDER BY time DESC LIMIT 1');
  const saveOfficialStmt = db.prepare('INSERT OR REPLACE INTO official VALUES(?,?,?,?,?,?,?)');
  const maxQuoteBeforeStmt = db.prepare('SELECT max(time) t FROM quotes WHERE time<?');
  const maxMinBeforeStmt = db.prepare('SELECT max(time) t FROM minute WHERE time<?');
  const maxOfficialBeforeStmt = db.prepare('SELECT max(time) t FROM official WHERE frame=? AND time<?');
  const officialRangeStmt = db.prepare('SELECT * FROM official WHERE time>=? AND time<? ORDER BY time');
  const quotesRangeStmt = db.prepare('SELECT time, price FROM quotes WHERE time>=? AND time<? ORDER BY time');
  const minRangeStmt = db.prepare('SELECT * FROM minute WHERE time>=? AND time<? ORDER BY time');
  const reserveCountStmt = db.prepare('SELECT count(*) n FROM requests WHERE at>?');
  const reserveInsertStmt = db.prepare('INSERT INTO requests(at,endpoint,status) VALUES(?,?,?)');
  const metaGetStmt = db.prepare('SELECT value FROM metadata WHERE key=?');
  const metaSetStmt = db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)');
  const wsGetStmt = db.prepare('SELECT key, updated_at, data FROM workspaces WHERE key=?');
  const wsSetStmt = db.prepare('INSERT OR REPLACE INTO workspaces VALUES(?,?,?)');

  function ingest(q) {
    if (
      !q ||
      !Number.isSafeInteger(q.time) ||
      q.time < 0 ||
      !Number.isFinite(q.price) ||
      q.price <= 0 ||
      !Number.isSafeInteger(q.receivedAt)
    ) {
      throw Error('Invalid quote');
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = quoteInsert.run(q.time, q.price, q.receivedAt, JSON.stringify(q.raw ?? {}));
      if (r.changes) {
        minInsert.run(bucket(q.time, '1m'), q.price, q.price, q.price, q.price, 1, q.time, q.time);
      }
      db.exec('COMMIT');
      return !!r.changes;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function latest() {
    const r = latestQuoteStmt.get();
    return r ? { time: r.time, price: r.price, receivedAt: r.received, raw: JSON.parse(r.raw) } : null;
  }

  function saveOfficial(f, t, x) {
    if (!validOHLC(x)) throw Error('Invalid OHLC');
    saveOfficialStmt.run(f, t, x.open, x.high, x.low, x.close, JSON.stringify(x));
  }

  function readWindow(f, limit, windowBefore) {
    const end = bucket(windowBefore - 1, f);
    let start = end;
    for (let i = 1; i < limit; i++) start = bucket(start - 1, f);
    const upper = Math.min(windowBefore, nextBucket(end, f));
    const is30 = f === '30s';
    const daily = FRAMES.indexOf(f) >= FRAMES.indexOf('1D');
    const five = FRAMES.indexOf(f) >= FRAMES.indexOf('5m');

    const off = officialRangeStmt.all(start, upper);
    const days = new Set(off.filter((r) => daily && r.frame === '1D').map((r) => r.time));
    const fives = new Set(off.filter((r) => five && r.frame === '5m' && !days.has(bucket(r.time, '1D'))).map((r) => r.time));
    const ones = new Set(
      off
        .filter((r) => !is30 && r.frame === '1m' && !days.has(bucket(r.time, '1D')) && !fives.has(bucket(r.time, '5m')))
        .map((r) => r.time)
    );

    let rows;
    if (is30) {
      rows = quotesRangeStmt
        .all(start, upper)
        .map((q) => ({ time: q.time, open: q.price, high: q.price, low: q.price, close: q.price, samples: 1, source: 'sampled' }));
    } else {
      rows = minRangeStmt
        .all(start, upper)
        .filter((r) => !days.has(bucket(r.time, '1D')) && !fives.has(bucket(r.time, '5m')) && !ones.has(r.time))
        .map((r) => ({ ...r, source: 'sampled' }));
    }

    for (const r of off) {
      if ((r.frame === '1D' && days.has(r.time)) || (r.frame === '5m' && fives.has(r.time)) || (r.frame === '1m' && ones.has(r.time))) {
        rows.push({ ...r, source: 'provider' });
      }
    }
    rows.sort((a, b) => a.time - b.time);
    return { start, bars: mergeBars(rows, f) };
  }

  function latestBefore(f, cutoff) {
    const allowed =
      FRAMES.indexOf(f) >= FRAMES.indexOf('1D')
        ? ['1m', '5m', '1D']
        : FRAMES.indexOf(f) >= FRAMES.indexOf('5m')
          ? ['1m', '5m']
          : f === '30s'
            ? []
            : ['1m'];
    const base = (f === '30s' ? maxQuoteBeforeStmt : maxMinBeforeStmt).get(cutoff).t;
    const candidates = [base, ...allowed.map((x) => maxOfficialBeforeStmt.get(x, cutoff).t)].filter((x) => x !== null);
    return candidates.length ? Math.max(...candidates) : null;
  }

  function candles(f, limit = 600, before = Math.floor(Date.now() / 1000) + 1, seek = false) {
    if (!FRAMES.includes(f)) throw Error('Invalid timeframe');
    limit = Math.max(1, Math.min(5000, Math.trunc(limit)));
    if (!seek) return readWindow(f, limit, before).bars;

    // Seek backwards across market closures/gaps to gather up to `limit` real bars without inventing empty ones.
    const collected = [];
    let cursor = before;
    for (let pass = 0; pass < 100 && collected.length < limit; pass++) {
      const cutoff = pass === 0 ? bucket(cursor, f) : cursor;
      const latestTime = latestBefore(f, cutoff);
      if (latestTime === null) break;
      const chunkEnd = Math.min(cursor, nextBucket(bucket(latestTime, f), f));
      const remaining = limit - collected.length;
      const { start, bars } = readWindow(f, remaining, chunkEnd);
      if (bars.length) {
        const earliest = collected[0]?.time ?? Infinity;
        const earlier = bars.filter((b) => b.time < earliest);
        if (earlier.length) collected.unshift(...earlier);
      }
      if (start >= cursor) break;
      cursor = start;
    }
    return collected.slice(-limit);
  }

  function allCandles(f, max = 50000) {
    if (!FRAMES.includes(f)) throw Error('Invalid timeframe');
    const cap = Math.max(1, Math.min(100000, Math.trunc(Number(max) || 50000)));
    const collected = [];
    let cursor = Math.floor(Date.now() / 1000) + 1;
    for (let i = 0; i < 40 && collected.length < cap; i++) {
      const chunk = candles(f, Math.min(5000, cap - collected.length), cursor, true);
      if (!chunk.length) break;
      const earliest = collected[0]?.time ?? Infinity;
      const earlier = chunk.filter((b) => b.time < earliest);
      if (!earlier.length) break;
      collected.unshift(...earlier);
      cursor = earlier[0].time;
    }
    return collected.slice(-cap);
  }

  function reserve(endpoint, now = Date.now()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const n = reserveCountStmt.get(now - 3600000).n;
      if (n >= 10) {
        db.exec('ROLLBACK');
        return null;
      }
      const r = reserveInsertStmt.run(now, endpoint, 'pending');
      db.exec('COMMIT');
      return Number(r.lastInsertRowid);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function meta(k, v) {
    if (v === undefined) return JSON.parse(metaGetStmt.get(k)?.value || 'null');
    metaSetStmt.run(k, JSON.stringify(v));
    return v;
  }

  function workspace(key, value) {
    if (typeof key !== 'string' || !key || key.length > 120) throw Error('Invalid workspace key');
    if (value === undefined) {
      const row = wsGetStmt.get(key);
      return row ? { key: row.key, updatedAt: row.updated_at, data: JSON.parse(row.data) } : null;
    }
    const now = Date.now();
    wsSetStmt.run(key, now, JSON.stringify(value));
    return { key, updatedAt: now };
  }

  function checkpoint(mode = 'PASSIVE') {
    if (!CHECKPOINT_MODES.has(mode)) throw Error('Invalid checkpoint mode');
    return db.prepare(`PRAGMA wal_checkpoint(${mode})`).get();
  }

  function stats() {
    const fileSize = (p) => (existsSync(p) ? statSync(p).size : 0);
    return {
      dbBytes: fileSize(dbPath),
      walBytes: fileSize(dbPath + '-wal'),
      shmBytes: fileSize(dbPath + '-shm')
    };
  }

  return { db, dbPath, ingest, latest, saveOfficial, candles, allCandles, reserve, meta, workspace, checkpoint, stats };
}
