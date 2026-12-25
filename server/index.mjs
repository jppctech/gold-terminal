import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import next from 'next';
import { openStore } from './db.mjs';
import { startFeed } from './feed.mjs';
import { openMT5Store } from './mt5-store.mjs';
import { startMT5 } from './mt5-provider.mjs';
import { createMT5Markets } from './mt5-markets.mjs';
import { createDemoTrading } from './demo-trading.mjs';
import { createGoldSessionStudy } from './gold-session-study.mjs';
import { createGoldSessionBacktest } from './gold-session-backtest.mjs';
import { createXauBot, readTrainingReplay } from './xau-bot.mjs';
import { createPropFirmEngine } from './prop-firm.mjs';
import { marketStatus } from './market-status.mjs';
import { FRAMES } from '../lib/market.mjs';

for (const f of ['.env.local', '.env']) {
  if (existsSync(f)) process.loadEnvFile(f);
}

const desktop = process.argv.includes('--desktop');
const dev = !desktop && process.argv.includes('--dev');
const host = desktop ? '127.0.0.1' : process.env.HOST || '127.0.0.1';
const port = desktop ? 38473 : Number(process.env.PORT || 3000);
const desktopSession = process.env.TICKSPIRE_SESSION;
delete process.env.TICKSPIRE_SESSION;
if (desktop) {
  if (!desktopSession) throw Error('Open Tickspire using the Windows app');
  process.env.TICKSPIRE_DESKTOP = '1';
  process.env.TICKSPIRE_PARENT_PID = String(process.pid);
}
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
const instruments = source === 'mt5' ? createMT5Markets(store.db, mt5) : null;
const demoTrading = instruments ? createDemoTrading(store.db, instruments) : null;

const app = next({ dev, hostname: host, port });
const clients = new Set();
await app.prepare();
const handle = app.getRequestHandler();

let reportedMT5 = false;
let xauBot;
let propFirm;
function broadcast(data) {
  if (data.type === 'quote') {
    xauBot?.quote(data.quote);
    propFirm?.onQuote(data.quote);
  }
  if (desktop && !reportedMT5 && data.status?.connected && data.status.historyConnected) {
    reportedMT5 = true;
    console.log('TICKSPIRE_MT5_READY');
  }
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
xauBot = instruments && createXauBot({
  db: store.db, instruments, mt5, market: feed.state, viewers: () => clients.size
});
const goldSessionStudy = instruments && createGoldSessionStudy(instruments, mt5, feed.state);
const goldSessionBacktest = instruments && createGoldSessionBacktest({
  dbPath: store.dbPath, instruments, primary: mt5, marketState: feed.state
});
propFirm = createPropFirmEngine({
  db: store.db, mt5: source === 'mt5' ? mt5 : null, marketState: feed.state, goldSessionStudy, vaultDir: dirname(store.dbPath)
});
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
    if (desktop && req.headers['x-tickspire-session'] !== desktopSession) {
      return json(res, { error: 'Open Tickspire using the Windows app' }, 403);
    }
    if (!authorized(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Tickspire"' });
      return res.end('Authentication required');
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/xau-bot') {
        if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);
        if (url.searchParams.get('replay') === '1') {
          try { return json(res, await readTrainingReplay()); }
          catch { return json(res, { error: 'Training replay unavailable' }, 503); }
        }
        return json(res, xauBot?.read(url.searchParams) ?? {
          status: 'unavailable', message: 'MT5 is required for paper trading.', snapshot: null, total: 0, trades: []
        });
      }
      if (url.pathname === '/api/prop-firm') {
        try {
          if (req.method === 'GET') return json(res, propFirm.snapshot());
          if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
          const origin = req.headers.origin;
          if (req.headers['sec-fetch-site'] === 'cross-site' || !origin || new URL(origin).host !== req.headers.host ||
              !req.headers['content-type']?.startsWith('application/json')) {
            return json(res, { error: 'Use the Prop Firm controls from the Tickspire workspace.' }, 403);
          }
          const body = await readJsonBody(req, 65536);
          if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, { error: 'Invalid request' }, 400);
          return json(res, await propFirm.action(body));
        } catch (error) {
          return json(res, { error: error.message }, error.status || (error instanceof SyntaxError ? 400 : 500));
        }
      }
      if (url.pathname === '/api/demo-trading') {
        if (!demoTrading) return json(res, { error: 'MT5 is required for demo trading' }, 404);
        try {
          if (req.method === 'GET') return json(res, await demoTrading.status());
          if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
          const origin = req.headers.origin;
          if (req.headers['sec-fetch-site'] === 'cross-site' || !origin || new URL(origin).host !== req.headers.host ||
              !req.headers['content-type']?.startsWith('application/json')) {
            return json(res, { error: 'Use the demo controls from the Tickspire workspace.' }, 403);
          }
          const body = await readJsonBody(req, 8192);
          if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, { error: 'Invalid request' }, 400);
          return json(res, await demoTrading.action(body));
        } catch (error) {
          return json(res, { error: error.message }, error.status || (error instanceof SyntaxError || error.definitive ? 400 : 503));
        }
      }
      if (url.pathname === '/api/order-flow') {
        if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);
        if (!instruments) return json(res, { error: 'MT5 is required for order flow.' }, 404);
        const item = await instruments.resolve(url.searchParams.get('instrument'));
        if (!item) return json(res, { error: 'Waiting for the MT5 instrument.' }, 404);
        try {
          return json(res, await instruments.profiles(item, url.searchParams));
        } catch (error) {
          return json(res, { error: error.message }, error.status || 503);
        }
      }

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

      if (url.pathname === '/api/gold-session-study') {
        if (!goldSessionStudy) return json(res, { error: 'MT5 is required for this study.' }, 404);
        try {
          return json(res, await goldSessionStudy(url.searchParams));
        } catch (error) {
          return json(res, { error: error.message }, error.status || 503);
        }
      }

      if (url.pathname === '/api/gold-session-backtest') {
        if (!goldSessionBacktest) return json(res, { error: 'MT5 is required for this backtest.' }, 404);
        const controller = new AbortController();
        const disconnect = () => controller.abort();
        res.once('close', disconnect);
        try {
          const report = await goldSessionBacktest(url.searchParams, controller.signal);
          if (!res.destroyed) return json(res, report);
        } catch (error) {
          if (!res.destroyed) return json(res, { error: error.message }, error.status || 503);
        } finally {
          res.off('close', disconnect);
        }
        return;
      }

      if (url.pathname === '/api/symbols' || url.pathname === '/api/quotes') {
        if (!instruments) return json(res, { error: 'MT5 is required for broker symbols' }, 404);
        try {
          if (url.pathname === '/api/symbols') {
            const query = (url.searchParams.get('q') || '').trim().slice(0, 120);
            const group = (url.searchParams.get('group') || '').slice(0, 30);
            return json(res, { symbols: await instruments.search(query, group, 60), primary: instruments.primaryInfo()?.id });
          }
          const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean))];
          if (ids.length > 32 || ids.some((id) => !/^[a-f\d]{24}$/.test(id))) return json(res, { error: 'Invalid instruments' }, 400);
          return json(res, { quotes: await instruments.batchQuotes(ids) });
        } catch (error) {
          return json(res, { error: error.message }, 503);
        }
      }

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
        if (clients.size === 1) xauBot?.poll();
        res.on('close', () => {
          clients.delete(res);
          if (!clients.size) xauBot?.poll();
        });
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
        const key = url.searchParams.get('instrument');
        if (key) {
          if (!instruments) return json(res, { error: 'MT5 is required for broker symbols' }, 404);
          const instrument = await instruments.resolve(key);
          if (!instrument) return json(res, { error: 'Instrument unavailable' }, 404);
          if (instrument.feed !== mt5.identity()) {
            return json(res, await instruments.candles(instrument, f, limit, before, url.searchParams.has('before')));
          }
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
        const key = url.searchParams.get('instrument');
        let selected = market;
        if (key) {
          if (!instruments) return json(res, { error: 'MT5 is required for broker symbols' }, 404);
          const instrument = await instruments.resolve(key);
          if (!instrument) return json(res, { error: 'Instrument unavailable' }, 404);
          selected = instruments.storeFor(instrument);
        }
        const bars = selected.allCandles ? selected.allCandles(f, max) : selected.candles(f, Math.min(5000, max));
        return json(res, {
          frame: f,
          bars,
          total: bars.length,
          truncated: bars.length >= max,
          quote: selected.latest(),
          status: selected === market ? feed.state : { source }
        });
      }

      if (url.pathname === '/api/status') {
        const brief = url.searchParams.get('brief') === '1';
        return json(res, marketStatus({ feed, instruments, market, gold, store, source, mt5 }, brief));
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

let closing = false;
if (desktop) {
  // Only the owning window has this pipe. EOF also covers an unexpected parent exit.
  const owner = createInterface({ input: process.stdin });
  owner.on('line', line => { if (line === 'shutdown') shutdown(); });
  owner.once('close', shutdown);
  server.once('error', error => {
    console.error('TICKSPIRE_ERROR ' + error.code);
    shutdown(1);
  });
}
server.listen(port, host, () => console.log(
  desktop ? `TICKSPIRE_READY http://${host}:${port}` : `Tickspire: http://${host}:${port}`
));

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  xauBot?.stop();
  propFirm?.stop();
  instruments?.stop();
  demoTrading?.stop();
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
    process.exit(code === 1 ? 1 : 0);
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
