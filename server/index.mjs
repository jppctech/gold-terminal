import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import next from 'next';
import { openStore } from './db.mjs';
import { startFeed } from './feed.mjs';
import { openMT5Store } from './mt5-store.mjs';
import { startMT5 } from './mt5-provider.mjs';
import { FRAMES } from '../lib/market.mjs';

for (const f of ['.env.local', '.env']) {
  if (existsSync(f)) process.loadEnvFile(f);
}

const dev = process.argv.includes('--dev');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const user = process.env.TERMINAL_USER;
const password = process.env.TERMINAL_PASSWORD;

if (Boolean(user) !== Boolean(password)) throw Error('Set both TERMINAL_USER and TERMINAL_PASSWORD');
if (!dev && host !== '127.0.0.1' && host !== 'localhost' && !user) {
  throw Error('Public binding requires TERMINAL_USER and TERMINAL_PASSWORD');
}

const store = openStore();
const mt5 = openMT5Store(store.db);
const source = process.env.MARKET_SOURCE || 'mt5';
if (!['mt5', 'gold'].includes(source)) throw Error('MARKET_SOURCE must be mt5 or gold');
const market = source === 'mt5' ? mt5 : store;

const app = next({ dev, hostname: host, port });
const clients = new Set();
await app.prepare();
const handle = app.getRequestHandler();

function broadcast(data) {
  const msg = 'data: ' + JSON.stringify(data) + '\n\n';
  for (const res of clients) {
    if (res.destroyed || res.writableLength > 65536) {
      clients.delete(res);
      res.destroy();
    } else {
      res.write(msg);
    }
  }
}

const goldEnabled = source === 'gold' || process.env.GOLD_REFERENCE_POLL !== 'off';
const gold = goldEnabled
  ? startFeed(store, source === 'gold' ? broadcast : () => {})
  : { state: { lastPoll: null, error: null, historyError: null, keyConfigured: !!process.env.GOLD_API_KEY }, stop() {} };

const feed = source === 'mt5' ? startMT5(mt5, broadcast) : gold;
if (source === 'gold') feed.state.source = 'gold';

const heartbeat = setInterval(() => {
  for (const r of clients) if (!r.destroyed) r.write(': heartbeat\n\n');
}, 15000);

const checkpointTimer = setInterval(() => {
  try {
    store.checkpoint('PASSIVE');
  } catch {}
}, 300000);
checkpointTimer.unref?.();

function authorized(req) {
  if (!user) return true;
  const a = Buffer.from(req.headers.authorization || '');
  const b = Buffer.from('Basic ' + Buffer.from(user + ':' + password).toString('base64'));
  return a.length === b.length && timingSafeEqual(a, b);
}

function json(res, obj, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(obj));
}

async function readJsonBody(req, maxBytes = 2_000_000) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(Error('Payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (req, res) => {
  try {
    if (!authorized(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Aurum Terminal"' });
      return res.end('Authentication required');
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/workspace') {
        const key = url.searchParams.get('key') || source;
        if (!key || key.length > 120) return json(res, { error: 'Invalid workspace key' }, 400);
        if (req.method === 'GET') {
          return json(res, store.workspace(key) || { key, data: null });
        }
        if (req.method === 'PUT') {
          let body;
          try {
            body = await readJsonBody(req);
          } catch (e) {
            return json(res, { error: e.message || 'Invalid JSON' }, e.status || 400);
          }
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return json(res, { error: 'Workspace body must be an object' }, 400);
          }
          return json(res, store.workspace(key, body));
        }
        return json(res, { error: 'Method not allowed' }, 405);
      }

      if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);

      if (url.pathname === '/api/stream') {
        if (clients.size >= 100) return json(res, { error: 'Stream capacity reached' }, 503);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        res.write('retry: 3000\n\ndata: ' + JSON.stringify({ type: 'quote', quote: market.latest(), status: feed.state }) + '\n\n');
        clients.add(res);
        res.on('close', () => clients.delete(res));
        return;
      }

      if (url.pathname === '/api/candles') {
        const f = url.searchParams.get('frame') || '5m';
        const limit = Number(url.searchParams.get('limit') || 1500);
        const before = Number(url.searchParams.get('before') || Math.floor(Date.now() / 1000) + 1);
        const seek = url.searchParams.get('seek') === '1';
        const force = url.searchParams.get('force') === '1';
        if (
          !FRAMES.includes(f) ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 5000 ||
          !Number.isInteger(before) ||
          before < 0 ||
          before > Math.floor(Date.now() / 1000) + 86400
        ) {
          return json(res, { error: 'Invalid query' }, 400);
        }
        const bars = market.candles(f, limit, before, seek);
        let hasMore = false;
        let backfilling = false;
        if (source === 'mt5') {
          hasMore = bars.length ? mt5.hasOlder(f, bars[0].time) : false;
          if (seek && (bars.length < limit || force) && (force || !feed.isExhausted?.(f))) {
            const olderBefore = bars[0]?.time ?? before;
            backfilling = !!feed.requestOlder?.(f, olderBefore, Math.max(3000, limit), force);
            if (!feed.isExhausted?.(f)) hasMore = true;
          }
        } else {
          hasMore = bars.length ? store.candles(f, 1, bars[0].time, true).length > 0 : false;
        }
        return json(res, { frame: f, bars, quote: market.latest(), status: feed.state, hasMore, backfilling });
      }

      if (url.pathname === '/api/candles/all') {
        const f = url.searchParams.get('frame') || '5m';
        const max = Number(url.searchParams.get('max') || 100000);
        if (!FRAMES.includes(f) || !Number.isInteger(max) || max < 1 || max > 200000) {
          return json(res, { error: 'Invalid query' }, 400);
        }
        const bars = market.allCandles ? market.allCandles(f, max) : market.candles(f, Math.min(5000, max));
        return json(res, {
          frame: f,
          bars,
          total: bars.length,
          truncated: bars.length >= max,
          quote: market.latest(),
          status: feed.state
        });
      }

      if (url.pathname === '/api/status') {
        return json(res, {
          ...feed.state,
          quote: market.latest(),
          goldReference: store.latest(),
          goldError: gold.state.error,
          historyError: gold.state.historyError,
          keyConfigured: gold.state.keyConfigured,
          historyRequests: store.db.prepare('SELECT count(*) n FROM requests WHERE at>?').get(Date.now() - 3600000).n,
          quotes: store.db.prepare(source === 'mt5' ? 'SELECT count(*) n FROM mt5_quotes' : 'SELECT count(*) n FROM quotes').get().n,
          official:
            source === 'mt5'
              ? mt5.coverage()
              : store.db.prepare('SELECT frame,count(*) n,min(time) first,max(time) last FROM official GROUP BY frame').all(),
          history: store.db.prepare('SELECT grouping,aggregation,count(*) n FROM history GROUP BY grouping,aggregation').all(),
          blockedUntil: store.meta('historyBlockedUntil'),
          storage: store.stats()
        });
      }

      if (url.pathname === '/api/history') {
        const group = url.searchParams.get('group') || 'day';
        const aggregation = url.searchParams.get('aggregation') || 'avg';
        if (!['day', 'week', 'month', 'year'].includes(group) || !['max', 'min', 'avg'].includes(aggregation)) {
          return json(res, { error: 'Invalid aggregation' }, 400);
        }
        return json(res, {
          rows: store.db
            .prepare('SELECT grouping,aggregation,period,value,raw FROM history WHERE grouping=? AND aggregation=? ORDER BY period DESC LIMIT 2000')
            .all(group, aggregation)
            .map((r) => ({ ...r, raw: JSON.parse(r.raw) }))
        });
      }

      if (url.pathname === '/api/provider-ohlc') {
        const f = url.searchParams.get('frame') || '5m';
        if (!['1m', '5m', '1D'].includes(f)) return json(res, { error: 'Invalid provider frame' }, 400);
        return json(res, {
          rows: store.db
            .prepare('SELECT time,raw FROM official WHERE frame=? ORDER BY time DESC LIMIT 2000')
            .all(f)
            .map((r) => ({ time: r.time, ...JSON.parse(r.raw) }))
        });
      }

      return json(res, { error: 'Not found' }, 404);
    }

    return await handle(req, res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, { error: 'Internal server error' }, 500);
    else res.end();
  }
});

server.listen(port, host, () => console.log(`Aurum Terminal: http://${host}:${port}`));

function shutdown() {
  feed.stop();
  if (feed !== gold) gold.stop();
  clearInterval(heartbeat);
  clearInterval(checkpointTimer);
  for (const r of clients) r.end();
  server.closeAllConnections?.();
  server.close(() => {
    try {
      store.checkpoint('TRUNCATE');
    } catch {}
    store.db.close();
    process.exit(0);
  });
  setTimeout(() => {
    try {
      store.checkpoint('TRUNCATE');
    } catch {}
    try {
      store.db.close();
    } catch {}
    process.exit(1);
  }, 5000).unref();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
