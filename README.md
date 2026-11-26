# Aurum Terminal V4 — Windows MT5 / Light edition

Gold-only technical analysis workspace. V3 retains the V2 chart engine, 22 timeframes, 15 indicators, drawing tools, position planning, replay and export. It adds an MT5 Python subprocess managed by Node, bulk broker history, bid/ask/spread, source-isolated SQLite data and a light-first workspace. No order placement or trading permissions required.

## Quick start (Windows)

1. Install Node.js 24 LTS and 64-bit Python 3.12 (include the Python launcher). Open your already installed MetaTrader 5, log into a broker or demo account, open Market Watch (Ctrl+M), show the gold symbol and open its chart. Tools → Options → Charts → Max bars in chart: 100000; restart MT5 if prompted.
2. Extract this ZIP into a new folder, open `gold-terminal`. Run `setup-windows.cmd` (double-click or command prompt). It creates `.venv`, installs MT5/NumPy and Node dependencies, creates `.env` only if missing and runs tests.
3. Check `.env`. `MARKET_SOURCE=mt5` is the default. Leave `MT5_SYMBOL` empty to autodetect exact XAUUSD or an unambiguous suffix/GOLD symbol. If ambiguous, set the exact symbol displayed by your broker (e.g. XAUUSDm). `MT5_TERMINAL_PATH` is optional if multiple terminals are installed (full path to terminal64.exe). `GOLD_API_KEY` is optional; it enables Gold API history, not MT5. Never share your API key or MT5 password.
4. Double-click `start-windows.cmd` or run `npm run dev`. Open http://127.0.0.1:3000. The server starts independent live and history Python workers. Initial imports request 600 bars in M1, M5, M15 order, then other frames and deeper history. The desktop terminal must remain connected, awake and running.

Manual PowerShell equivalent:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r bridge\requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm test
npm run dev
```

Production local run: `npm run build`, then `npm start`. Node >=22.13 supported by package metadata; Node 24 recommended. `npm run backup` creates a consistent SQLite backup. Docker/Compose is retained for **Gold API-only** Linux mode; the desktop MT5 bridge is not a Linux/Docker deployment. Do not expose the app to the public internet without authentication and TLS.

## Upgrade from V2

Stop V2. Back up `data/` and copy the full folder into V3 to retain Gold API quotes and historical aggregates. Copy your `.env`, append the MT5 settings from `.env.example` if absent, and ensure `MARKET_SOURCE=mt5`. Never run both collectors against the same database concurrently. V3 uses separate `mt5_bars`, `mt5_quotes`, and `mt5_identity` tables in the existing database. V2 browser workspace remains untouched; V3 uses a new localStorage key so old spot-feed drawings are not automatically carried into the broker workspace. Export drawings/workspace in V2 and explicitly import in V3 if you want them; verify the prices against your broker. Light is the default, dark remains optional in Settings.

## Feed behavior

- The bridge attaches to the logged-in terminal with the official MetaTrader5 Python API. There are no broker order calls. It polls the most recent quote at a target 100ms interval (actual cycle time depends on MT5 calls); this is not a guaranteed every-tick archive or zero latency.
- Native broker bars, including the forming bar, are imported in bulk using `copy_rates_from_pos`, up to `MT5_HISTORY_BARS` (default 5000, max 10000) per native timeframe, and overlapping recent bars are refreshed. Reconnecting repeats bulk import and upserts, repairing gaps within available history. Terminal max bars, broker permissions, history cache, network and session availability constrain actual counts. Some frames may load progressively. Insufficient history is retried; broker retention still applies.
- Native frames: 1m, 2m, 3m, 5m, 10m, 15m, 30m, 1h, 2h, 3h, 4h, 6h, 8h, 12h, 1D, 1W, 1M. 45m is derived from 15m using UTC bucket boundaries; 3M/6M/1Y use native monthly bars grouped by their normalized open timestamp. These custom buckets can differ from another platform's session alignment. 30s bars are derived from actual recent tick history, default up to two hours (configurable up to 24 hours), then overlap-refreshed. Missing intervals are not invented. Recent-tick queries may return no data or incomplete coverage. No permanent raw every-tick capture is promised; the database stores latest-quote observations and bar snapshots.
- Broker price basis is bid or last according to MT5's symbol chart mode. Bid/ask/spread are visible; OHLC matches the broker series rather than mixing in midpoint or Gold API quotes. Tick volume is broker activity, not exchange-wide volume. Native broker time boundaries are retained; if your broker's timestamps appear shifted, compare to MT5 and set `MT5_TIME_OFFSET_MINUTES` only after verifying the offset. A fixed offset does not handle DST transitions automatically; changing it requires a new data directory to avoid mixing timestamps. The right-axis countdown is a nominal interval estimate for session-based long timeframes; holidays, early closures and DST may differ from the estimate.
- Gold API remains a separate reference feed with previous rate-limit safeguards. In MT5 mode it never fills broker gaps. Set `MARKET_SOURCE=gold` explicitly and restart to use Gold API-only chart mode. Gold API's 30-second upstream refresh and 10 historical requests/hour remain unchanged. A new browser workspace should be used if switching sources frequently; verify drawings/alerts are appropriate for the selected source.
- SSE sends quotes as observed and coalesces frame-specific candle-change notifications at 250ms. The frontend updates forming candles directly from fresh quotes and reconciles against native bars. History and live workers have independent watchdogs (180s and 30s respectively). No guaranteed end-to-end latency. On weekends/closed sessions quote age grows and the UI shows stale/idle rather than inventing ticks. A hung subprocess is restarted independently; errors are visible in status. Both processes attach to the same terminal; MT5 or broker IPC contention can still delay either process. Separate `DATA_DIR` is required for different broker server/symbol/price basis/offset. No automatic cross-source fallback, because this would distort OHLC and indicators.

## Diagnostics

Open http://127.0.0.1:3000/api/status. Look for `source: "mt5"`, `connected: true`, `symbol`, `broker`, `basis`, `official` (native frame coverage), `quote.bid`, `quote.ask`, `quote.time_msc`, `loading`, `pendingFrames`, and `error`. `goldReference` is independent. If Python cannot start, run setup again or set `MT5_PYTHON` to the full path to the venv executable. If MT5 cannot connect, ensure logged in and check terminal path; if gold symbol is missing, set its exact name in `.env`. If candle count is low, open its chart in MT5 and increase Max bars, then restart. Direct live bridge diagnostics: `.\.venv\Scripts\python.exe -u bridge\mt5_bridge.py` (stop with Ctrl+C; do not run concurrently with the managed bridge for extended periods).

## Verification and limitations

`npm test` covers original Gold API and workspace logic plus MT5 store, derived bars, broker identity, millisecond quotes and mock subprocess events. JS and JSX syntax and Python compilation were checked in the build environment. That environment could not resolve npm registry DNS and is not Windows, so a full Next.js production build, actual browser rendering and a real MT5 terminal integration were not executed. Run the Windows acceptance checks below before relying on the tool. Analysis-only software; no order execution, broker fill guarantee, or financial advice.

## Windows acceptance checklist

- [ ] `npm install`, `npm test`, `npm run build` complete; `npm start` opens a light workspace.
- [ ] MT5 account logged in; status connected and correct broker/symbol; 5m/15m history shows hundreds or thousands if available.
- [ ] Compare latest native candle OHLC, time and bid/ask against the MT5 desktop, including market close and reconnect.
- [ ] Switch all 22 frames; 30s coverage depends on broker tick availability, and custom frames use documented aggregation.
- [ ] Draw rectangles/long-short, move anchors, undo/redo, test replay and CSV export, resize panel and test mobile layout.
- [ ] Restart; stored native history and Gold API reference remain separate. Disable network and check stale/idle/reconnect indicators.
- [ ] Verify actual broker contract size and lot step before using planner calculations; estimated lots are not rounded or executable orders.

Official documentation: https://www.mql5.com/en/docs/python_metatrader5/mt5copyratesfrompos_py ; https://www.mql5.com/en/docs/python_metatrader5/mt5copyticksrange_py ; https://www.mql5.com/en/docs/python_metatrader5/mt5initialize_py .
