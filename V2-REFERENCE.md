# Aurum 2 — XAU/USD Terminal

A gold-only, TradingView-inspired technical analysis workspace, built using Next.js 16, React 19, TradingView Lightweight Charts 5, an always-on Node server, and SQLite WAL. No paid market data required. This is an independent application, not affiliated with TradingView or Gold API.

## Version 2.0 upgrade

- Refined graphite/gold workspace, more compact chrome, responsive mobile chart-first layout, desktop resizable sidebar, persistent favorite timeframes and searchable indicator picker.
- Chart updates use `series.update` for latest-bar changes; historical replacement preserves a visible time anchor when possible. Initial display targets the latest ~120 bars; Fit and Latest controls are separate. Older and live requests are isolated, refreshes coalesced, and sparse historical windows seek the next stored observation. Client cache is capped at 5,000 candles per timeframe.
- Replay uses an in-memory snapshot of stored candles, with step/seek/play/pause and adjustable speed. It excludes candles after the selected cursor, filters drawing anchors beyond that cursor, disables new chart drawings and object editing during replay, and pauses browser alert checks. Existing drawings can contain hindsight; this is not a no-lookahead strategy backtester. The live collector continues in the background. No tick-level reconstruction.
- Drawing object list supports individual hide/show, lock/unlock, timeframe-specific visibility, drag anchor edits, and bounded undo/redo. The workspace import validates drawing structure and restores drawings/chart type/timeframe/indicators; alerts/settings are not restored by import. Existing V1 browser workspace settings are retained when compatible.
- Quick long/short position planner with 1:2, 1:3, 1:5, 1:6, 1:7 presets, editable entry and stop distance, account risk and configurable ounces/lot. Estimates are unrounded and exclude broker costs. Position drawing is not an order.
- 15 indicator choices including new WMA, CCI, Momentum, Williams %R and Keltner Channel. The original 22 timeframes, 13 drawing types and five chart types remain.
- Keyboard shortcuts are listed in-app. PNG export remains chart-only (SVG drawing overlay is excluded).

### Upgrade from V1

Stop the old server. Use `npm run backup` first. Extract V2 into a new folder, copy your existing `.env` and entire `data` folder into it, then run `npm install`, `npm test`, `npm run build`, and `npm start`. Use the same host and port to retain browser localStorage. No database migration is required. Never run two collectors against the same database or API key. Keep the old folder until you verify the new build.

## Status and limitations

**Production-oriented source release; not a verified production deployment.** Node 22.16 ran 20 automated tests successfully. JSX syntax was transpiled using TypeScript, and server/utility JS was syntax checked. The build sandbox could not resolve npm registry DNS, so dependencies were not installed, the Next production bundle and real browser interactions were not tested, Docker was not built, and authenticated provider requests were not verified. No package lock is included because dependency resolution was unavailable. Run the commands and acceptance checklist below before production use. No actual financial orders or signals are generated.

Gold API updates its quote about every 30 seconds. It requests caching for 30 seconds and prohibits aggressive polling. The collector polls once every 30 seconds or longer if cache headers/error backoff require it; it streams the latest observation immediately through SSE. End-to-end latency depends on provider refresh and network. This is **not tick data or a broker executable quote**. The displayed quote age is source time age, not a benchmark. Missing periods are not fabricated. The chart compresses absent periods; indicators operate on available observations, not necessarily a continuous grid. The 30s chart is sampled and can have one observation per candle. All longer timeframes can be rendered when data exists, but higher timeframes may represent partial observed ranges. The spot feed does not supply volume, bid/ask, DOM, exchange trades or broker fills; genuine VWAP, volume profile and spread are not implemented. No Pine Script engine, strategy backtester, or exact feature parity with TradingView. Browser alerts run only while a tab is open.

## Run on Windows (PowerShell)

Use Node.js 24 LTS (Node >=22.13 with node:sqlite also supported; SQLite was experimental in the test version). Open the extracted project folder in VS Code.

```powershell
Copy-Item .env.example .env
notepad .env
npm install
npm test
npm run dev
```

Open http://127.0.0.1:3000. Live price requires no key; historical data requires a free account key from https://gold-api.com/ in `GOLD_API_KEY`. Do not use `NEXT_PUBLIC_` for this key. Do not commit `.env`. The collector starts automatically when the server starts and keeps collecting even when no browser is open. Closing the Node process stops collection. Keep only one collector per key/installation. Run `npm install` on a network with registry access, inspect the resolved package versions, run `npm audit` and retain the generated package-lock.json for reproducible future installs.

For the production build:

```powershell
npm run build
npm start
```

Do not use `next start`, as the custom server owns storage, SSE and collection. Do not use Next standalone/serverless deployment or ephemeral disks. Stop the dev server first. Use `npm run backup` for a consistent online SQLite backup in `data/backups`. Restore with server stopped, after moving aside the old database and WAL/SHM files.

## VPS/Docker

Set `TERMINAL_USER` and `TERMINAL_PASSWORD` to strong credentials in `.env`, plus the history key. Run `docker compose up -d --build`. Compose binds to host loopback, uses a persistent named volume and has an HTTP health check. A single node process is intended. For public access, put Caddy/Nginx behind HTTPS and proxy to `127.0.0.1:3000`. Never expose Basic Auth over plain public HTTP. Example Nginx location:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 120s;
}
```

Provision TLS separately. Apply request/connection rate limits and disk monitoring at the proxy/host, keep the database on a durable local disk, and back it up. `docker compose exec aurum npm run backup` creates a backup in the mounted volume; copy backups off-host. Do not horizontally scale this SQLite collector without redesigning worker leadership, DB access and broadcast transport. No hosted deployment is included.

## Workspace

- 22 UTC-aligned timeframes: 30s, 1m, 2m, 3m, 5m, 10m, 15m, 30m, 45m, 1h, 2h, 3h, 4h, 6h, 8h, 12h, 1D, 1W (Monday UTC), 1M, 3M, 6M, 1Y. Not all timeframes have preexisting data.
- Candles, OHLC bars, line, area and Heikin-Ashi. Chart zoom, pan, fit and crosshair via Lightweight Charts.
- Drawing tools: trend line, ray, horizontal and vertical line, box, ellipse, parallel channel, Fibonacci, arrow, range ruler, text, long and short positions. Select a drawing or use the Draw tab, drag selected handles or enter numeric coordinates, change its color, delete it; Esc cancels drawing, Delete removes selected item. The selected position displays loss, reward, R:R and risk-sized ounces. Broker-specific contract sizing/fees are not included.
- Ten indicator choices: EMA, SMA, Bollinger Bands (2 standard deviations), RSI (Wilder), MACD (12/26/9), ATR (Wilder), stochastic %K, Donchian, ROC and quote sample count (not volume). Configurable lookback where relevant.
- Dark/light theme, snap to OHLC, hide drawings, remove last drawing, workspace JSON export, candle CSV export, chart PNG (chart only, not SVG drawings), browser local storage for preferences and drawings; clock timezone choices do not change candle boundaries.
- Price threshold alerts in the open tab only, market/feed status, raw live data inspection, and cached history aggregate tables.

### Position tool
Click Long or Short, then click entry, stop, target. A long requires stop < entry < target; a short requires target < entry < stop. The target anchor determines right extent (minimum width). Risk sizing uses USD per troy ounce; it is not a broker-lot or margin calculation. No orders are transmitted.

## Market-data pipeline

```
Gold API REST -> single collector -> SQLite quotes / minute bars / provider OHLC / aggregates
                           |                         |
                           +--> SSE notifications    +--> local candle API -> browser chart
```

Live quote payloads are persisted verbatim, keyed by upstream UTC timestamp; duplicates are ignored. In-order or out-of-order arrival preserves minute open/close chronology. Indexes are primary-key based. Local candle queries select the bounded time range and use provider bars where available; provider daily > provider 5m > provider 1m > sampled when frame boundaries permit. 30s uses raw observations only. Higher timeframes combine non-overlapping constituents. `source` is `provider`, `sampled` or `mixed` and describes provenance, not guaranteed complete coverage. `parts` counts constituents and `samples` counts retained observed quotes in sampled portions. Provider historical aggregate min/max/avg is not converted to fake OHLC.

Historical endpoints `/history` and `/ohlc/XAU` share 10 calls per rolling hour. The persisted quota ledger reserves a slot **before** any request, including failures. The scheduled worker waits 450 seconds after each completed request (normally ~8/hour), respects an HTTP 429 with a one-hour pause and backs off rejected keys. It uses persisted descending cursors to avoid chasing the most recent incomplete candle indefinitely. Only closed UTC 1m/5m/day ranges are requested. The default horizon is 1 day of 1m, 7 days of 5m, 365 days of 1D, plus day/week/month/year max/min/avg history groups on a rotating schedule. Saturday UTC ranges are skipped to avoid obvious closure requests; this is a simplified market-calendar heuristic, not a complete holiday/session calendar. No 24/7 uptime guarantee. Coverage fills gradually and depends on provider retaining and returning valid OHLC. The API documentation describes OHLC as a single range, not a multi-bar endpoint. One year of daily candles alone takes a substantial time on the free tier. Full intraday history may take weeks or longer. Default scheduler shares the budget among different history types; it does not guarantee fixed completion times. For old periods adjust `.env` horizon variables, restart, and inspect coverage. The source must be kept running. If API responses differ from documented schema, worker reports error instead of inserting invalid values.

### Data and routes

- `GET /api/candles?frame=5m&limit=600&before=UNIX_SECONDS` — local bounded timeframe window; `before` exclusive, max 2000 intervals.
- `GET /api/stream` — SSE events with initial snapshot, quote, status, history invalidation, heartbeat.
- `GET /api/status` — source freshness, errors, quota, row counts and backfill coverage.
- `GET /api/history?group=day&aggregation=avg` — stored aggregate rows and raw payloads, up to 2000.
- `GET /api/provider-ohlc?frame=5m` — stored raw provider OHLC including percent-change metadata, up to 2000.

No public route makes an upstream request, so browser refreshes and timeframe changes do not consume provider quota. The app intentionally excludes other symbols and currency pairs; `/symbols` is not called because this is an XAU/USD-only terminal. SQLite is the market data store; the workspace is local to the browser. Database growth is intentionally persistent; monitor disk use.

## Verification before use

1. Run `npm install`, `npm test`, `npm run build` and `npm start`; resolve any dependency/build warnings and lock resolved packages.
2. Open the browser; verify no console errors, live quote and source age, stale state on simulated network loss, reconnect, and chart update on real price reception.
3. Add a free history key; check `/api/status`, `/api/provider-ohlc?frame=5m`, first official candle and history request count. Compare raw OHLC with provider output; confirm a quota pause is observed if throttled.
4. Test all timeframes, pan/zoom, changing chart type, each drawing tool, dragging/editing anchors, position math, indicator switching, export and saved-workspace reload. Verify on intended screen size and mobile.
5. Restart the server and confirm quote/history storage survives, restore a backup on a disposable instance, run a 24-hour soak and monitor memory, disk and event latency. Use independent broker quotes before any financial decisions.

## References

- https://gold-api.com/docs and https://gold-api.com/llms.txt — exact schemas and endpoints
- https://gold-api.com/pricing and https://gold-api.com/faqs — quota, key, source frequency and caching
- https://gold-api.com/terms — terms and data limitations
- https://tradingview.github.io/lightweight-charts/docs — chart API and license; attribution is included in the workspace
