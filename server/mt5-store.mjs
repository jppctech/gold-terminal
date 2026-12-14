import { validOHLC, FRAMES, bucket } from '../lib/market.mjs';

const DERIVED = { '45m': '15m', '3M': '1M', '6M': '1M', '1Y': '1M' };
const DERIVED_MULT = { '45m': 3, '3M': 3, '6M': 6, '1Y': 12 };
const MONTHLY_DERIVED = new Set(['3M', '6M', '1Y']);
const MAX_BATCH_BARS = 50000;

/** Open MT5 bar and quote storage tables on an existing SQLite DatabaseSync handle. */
export function openMT5Store(db, scope = '') {
  if (scope) db.exec(`
    CREATE TABLE IF NOT EXISTS mt5_instrument_bars(
      instrument TEXT NOT NULL,
      frame TEXT NOT NULL, time INTEGER NOT NULL,
      open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
      tick_volume INTEGER, spread INTEGER, real_volume REAL,
      PRIMARY KEY(instrument, frame, time)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS mt5_instrument_quotes(
      instrument TEXT NOT NULL, time_msc INTEGER NOT NULL, price REAL NOT NULL, received INTEGER NOT NULL, raw TEXT NOT NULL,
      PRIMARY KEY(instrument)
    ) WITHOUT ROWID;
  `);
  else db.exec(`
    CREATE TABLE IF NOT EXISTS mt5_identity(id INTEGER PRIMARY KEY CHECK(id=1), feed TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mt5_bars(
      frame TEXT NOT NULL,
      time INTEGER NOT NULL,
      open REAL NOT NULL,
      high REAL NOT NULL,
      low REAL NOT NULL,
      close REAL NOT NULL,
      tick_volume INTEGER,
      spread INTEGER,
      real_volume REAL,
      PRIMARY KEY(frame, time)
    );
    CREATE TABLE IF NOT EXISTS mt5_quotes(
      time_msc INTEGER PRIMARY KEY,
      price REAL NOT NULL,
      received INTEGER NOT NULL,
      raw TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mt5_quotes_received ON mt5_quotes(received);
  `);

  const identityStmt = scope ? null : db.prepare('SELECT feed FROM mt5_identity WHERE id=1');
  const bindInsertStmt = scope ? null : db.prepare('INSERT OR IGNORE INTO mt5_identity VALUES(1,?)');
  const barsTable = scope ? 'mt5_instrument_bars' : 'mt5_bars';
  const quotesTable = scope ? 'mt5_instrument_quotes' : 'mt5_quotes';
  const instrumentWhere = scope ? 'instrument=? AND ' : '';
  const instrumentArg = scope ? '?,' : '';
  const scoped = (...args) => scope ? [scope, ...args] : args;
  const putBarStmt = db.prepare(`
    INSERT INTO ${barsTable} VALUES(${instrumentArg}?,?,?,?,?,?,?,?,?)
    ON CONFLICT(${scope ? 'instrument,' : ''}frame,time) DO UPDATE SET
      open=excluded.open,
      high=excluded.high,
      low=excluded.low,
      close=excluded.close,
      tick_volume=excluded.tick_volume,
      spread=excluded.spread,
      real_volume=excluded.real_volume
  `);
  const selection = scope ? ' WHERE instrument=?' : '';
  const quoteInsertStmt = db.prepare(`INSERT OR REPLACE INTO ${quotesTable} VALUES(${instrumentArg}?,?,?,?)`);
  const latestQuoteStmt = db.prepare(`SELECT raw FROM ${quotesTable}${selection} ORDER BY time_msc DESC LIMIT 1`);
  const barsBeforeStmt = db.prepare(`SELECT frame,time,open,high,low,close,tick_volume,spread,real_volume FROM ${barsTable} WHERE ${instrumentWhere}frame=? AND time<? ORDER BY time DESC LIMIT ?`);
  const coverageStmt = db.prepare(`SELECT frame, count(*) n, min(time) first, max(time) last FROM ${barsTable}${selection} GROUP BY frame`);
  const maxQuoteMscStmt = db.prepare(`SELECT max(time_msc) m FROM ${quotesTable}${selection}`);
  const pruneQuotesStmt = db.prepare(`DELETE FROM ${quotesTable} WHERE ${instrumentWhere}time_msc<?`);

  const identity = () => scope || identityStmt.get()?.feed;

  function offsetSecondsFromIdentity() {
    const feed = identity() || '';
    const m = feed.match(/\|offset=(-?\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function bind(feed) {
    if (typeof feed !== 'string' || !feed || feed.length > 500) throw Error('Invalid broker identity');
    const old = identity();
    if (old && old !== feed) throw Error('Broker/symbol changed: choose a separate DATA_DIR to avoid mixing prices');
    bindInsertStmt?.run(feed);
  }

  function saveBars(frame, rows) {
    if (!identity() || !FRAMES.includes(frame) || DERIVED[frame] || !Array.isArray(rows) || rows.length > MAX_BATCH_BARS) {
      throw Error('Invalid MT5 bar batch');
    }
    const maxTime = Math.floor(Date.now() / 1000) + 86400;
    for (const r of rows) {
      if (!Number.isSafeInteger(r.time) || r.time < 0 || r.time > maxTime || !validOHLC(r)) {
        throw Error('Invalid MT5 candle');
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        putBarStmt.run(...scoped(
          frame,
          r.time,
          r.open,
          r.high,
          r.low,
          r.close,
          r.tick_volume ?? null,
          r.spread ?? null,
          r.real_volume ?? null
        ));
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function ingest(q) {
    if (
      !identity() ||
      !Number.isSafeInteger(q.time_msc) ||
      q.time_msc < 0 ||
      q.time_msc > Date.now() + 86400000 ||
      !Number.isFinite(q.price) ||
      q.price <= 0 ||
      !Number.isFinite(q.bid) ||
      !Number.isFinite(q.ask) ||
      q.bid <= 0 ||
      q.ask < q.bid
    ) {
      throw Error('Invalid MT5 quote');
    }
    quoteInsertStmt.run(...scoped(q.time_msc, q.price, q.receivedAt, JSON.stringify(q)));
  }

  function latest() {
    const r = latestQuoteStmt.get(...scoped());
    return r ? JSON.parse(r.raw) : null;
  }

  function formatBars(frame, rows, isDerived, isMonthlyDerived, before, limit, queryLimit) {
    if (!isDerived) {
      return rows.map((r) => ({
        ...r,
        frame,
        samples: r.tick_volume || 0,
        source: 'mt5',
        tick_volume: r.tick_volume || 0,
        real_volume: r.real_volume || 0
      }));
    }

    const offsetSeconds = offsetSecondsFromIdentity();
    const out = [];
    for (const r of rows) {
      const time = isMonthlyDerived
        ? bucket(offsetSeconds ? r.time + offsetSeconds + 21600 : r.time + 43200, frame)
        : bucket(r.time, frame);
      const prev = out.at(-1);
      if (prev?.time === time) {
        prev.high = Math.max(prev.high, r.high);
        prev.low = Math.min(prev.low, r.low);
        prev.close = r.close;
        prev.samples += r.tick_volume || 0;
        prev.tick_volume += r.tick_volume || 0;
        prev.real_volume += r.real_volume || 0;
        prev.spread = r.spread;
      } else {
        out.push({
          ...r,
          time,
          frame,
          samples: r.tick_volume || 0,
          source: 'mt5-aggregated',
          tick_volume: r.tick_volume || 0,
          real_volume: r.real_volume || 0
        });
      }
    }

    const filtered = isMonthlyDerived ? out.filter((b) => b.time < before) : out;
    if (queryLimit && rows.length === queryLimit && filtered.length > 1) {
      filtered.shift();
    }
    return limit ? filtered.slice(-limit) : filtered;
  }

  function candles(frame, limit = 600, before = Math.floor(Date.now() / 1000) + 1) {
    if (!FRAMES.includes(frame)) throw Error('Invalid timeframe');
    limit = Math.max(1, Math.min(5000, Math.trunc(limit)));
    const base = DERIVED[frame] || frame;
    const isDerived = Boolean(DERIVED[frame]);
    const isMonthlyDerived = MONTHLY_DERIVED.has(frame);
    const mult = DERIVED_MULT[frame] || 1;
    const queryLimit = isDerived ? limit * mult + mult * 2 + (isMonthlyDerived ? 2 : 0) : limit;
    const bound = isMonthlyDerived ? before + 86400 : before;
    const rows = barsBeforeStmt.all(...scoped(base, bound, queryLimit)).reverse();
    return formatBars(frame, rows, isDerived, isMonthlyDerived, before, limit, queryLimit);
  }

  function allCandles(frame, max = 100000) {
    if (!FRAMES.includes(frame)) throw Error('Invalid timeframe');
    const cap = Math.max(1, Math.min(200000, Math.trunc(Number(max) || 100000)));
    const base = DERIVED[frame] || frame;
    const isDerived = Boolean(DERIVED[frame]);
    const isMonthlyDerived = MONTHLY_DERIVED.has(frame);
    const mult = DERIVED_MULT[frame] || 1;
    const baseCap = Math.min(250000, isDerived ? cap * mult + mult * 2 : cap);
    const before = Math.floor(Date.now() / 1000) + 86400;
    const rows = barsBeforeStmt.all(...scoped(base, before, baseCap)).reverse();
    return formatBars(frame, rows, isDerived, isMonthlyDerived, before, cap, 0);
  }

  function hasOlder(frame, before) {
    return candles(frame, 1, before).length > 0;
  }

  function coverage() {
    return coverageStmt.all(...scoped());
  }

  function pruneQuotes(retentionHours = Number(process.env.MT5_QUOTES_RETENTION_HOURS ?? 48)) {
    if (!Number.isFinite(retentionHours) || retentionHours <= 0) return 0;
    const maxMsc = maxQuoteMscStmt.get(...scoped())?.m;
    if (!Number.isSafeInteger(maxMsc)) return 0;
    const cutoff = maxMsc - Math.trunc(retentionHours * 3600000);
    if (cutoff <= 0) return 0;
    return Number(pruneQuotesStmt.run(...scoped(cutoff)).changes || 0);
  }

  return { bind, saveBars, ingest, latest, candles, allCandles, hasOlder, coverage, identity, pruneQuotes };
}
