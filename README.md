# Tickspire for Windows and MT5

Technical analysis workspace with up to four MT5 charts, 22 timeframes, indicators, drawing tools, replay, named watchlists, and demo trading. Market data comes from the connected broker through the MT5 desktop bridge. Charting and watchlists work with MT5 automated trading turned off.

## Windows desktop

1. Install Node.js 24 LTS, Python 3.12 x64 with the Python launcher, and the Microsoft Edge WebView2 Runtime on Windows x64. Open MetaTrader 5, sign in and show your broker’s gold symbol in Market Watch.
2. Run `setup-windows.cmd` once. It installs the local dependencies, tests the app, builds the desktop version and creates **Tickspire** shortcuts on the desktop and in Start. The first build needs internet access for the dependencies and the pinned WebView2 SDK.
3. Double-click **Tickspire**. A second launch brings the existing window forward. The window starts its own production server at `127.0.0.1:38473`. Only requests from this app session are accepted. Close with **X** or **Alt+F4** to finish pending workspace saves and stop the app’s server and bridge workers. MT5 remains independent.
4. If the broker uses a custom gold symbol, set `MT5_SYMBOL` in `.env.local` and relaunch. Use `MT5_TERMINAL_PATH` for a specific MT5 installation. The optional `GOLD_API_KEY` enables Gold API history. Keep keys and account details private.

Keep this project folder in place. The unsigned local executable at `desktop/bin/Tickspire.exe` runs the built app in `.tickspire-next` using the project’s dependencies and configuration. After updating the source, close the window and run `npm run desktop:install` to rebuild and refresh shortcuts. `start-windows.cmd` opens the same app. `npm run desktop:build` builds without installing shortcuts.

Tickspire uses the same SQLite store as the browser server. WebView2 has a separate profile in `%LOCALAPPDATA%\Tickspire\WebView2`. Browser-only presets, zoom settings and files stay in the original browser. The last startup and shutdown log is in `%LOCALAPPDATA%\Tickspire\session.log`. A browser server started separately with `npm run dev` or `npm start` has its own lifetime.

For a desktop smoke test, close Tickspire and run `npm run desktop:test`. To require live MT5 and history connections, use `./desktop/test.ps1 -RequireMT5` in PowerShell. `-Mode Early` closes during startup. `-Mode Crash` terminates only its newly launched test window and verifies worker cleanup. None of these tests submit orders.

## Browser development

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r bridge\requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm test
npm run dev
```

Production local run: `npm run build`, then `npm start`. Node >=22.13 supported by package metadata; Node 24 recommended. `npm run backup` creates a consistent SQLite backup. Docker/Compose is retained for **Gold API-only** Linux mode; the desktop MT5 bridge is not a Linux/Docker deployment. Do not expose the app to the public internet without authentication and TLS.

In a Git checkout, set `DATA_DIR` in `.env.local` or `.env` to a Git-ignored directory such as `./data-mt5-local`. Keep `market.sqlite` and its `-wal` and `-shm` files together in that directory. A checkout or discard can replace a tracked `market.sqlite` while leaving its write-ahead log on disk, which can corrupt the database.

## Find your way around

The chart opens at launch. Use the top navigation on desktop or the bottom navigation on a phone. Each page can be bookmarked. The pages share your active chart in the same tab.

| Page | How to use it |
| --- | --- |
| **Chart** `/` | Type a symbol to search. Press comma to enter a timeframe. Open **Layout** for one, two or four charts and optional linking. Select a pane to control it. Use **Draw** for drawing tools and the three-dot menu for alerts, the gold planner and downloads. |
| **Markets** `/markets` | Select a broker symbol to chart it or star it to add it to the selected watchlist. Create named lists and groups here. In manual order, drag or use the arrow controls. With multiple groups, the selector on each row moves a symbol. Crypto availability depends on the connected broker. |
| **Demo trading** `/trade` | Choose Buy or Sell, a fixed lot size or cash risk, and both stop and target distances in ticks. Save the preset for that account and instrument. Review the estimate and enable one-click only if you intend to submit demo trades. The page also lists open demo positions, including desktop trades, and shows unresolved requests. |
| **Alerts** `/alerts` | Set a price threshold. One-shot alerts check fresh quotes for saved symbols while Tickspire is open. Monitoring pauses during replay. Background tabs and polling can miss short price moves. |
| **Studio** `/studio` | Edit scripts or run a simulated strategy on chart bars or up to 100,000 stored bars. Save your draft before refreshing or closing the app. Custom dates use UTC. |
| **Settings** `/settings` | Change the theme, motion, timezone, scales and drawing preferences. Open **Connection & data** for feed and storage details or **Import & export** for workspace files. |

The chart clock also changes the display timezone. Outside replay, changing timeframes opens at the newest available candle. Horizontal zoom and price scale are stored per pane, symbol and timeframe in this profile. **Reset view** returns to the default scale.

Tickspire checks MT5 permissions, the connected demo account, live prices and both protections before sending an order. When enabled, a chart Buy or Sell click can submit immediately with the saved preset. One-click expires after four hours and turns off on replay or reload. If automated trading is disabled in MT5, charting and watchlists still work. Tickspire does not enable desktop trading permissions.

Settings and watchlists save locally and sync to the local server. Avoid editing the same workspace in multiple tabs at once. Workspace JSON excludes broker history, order permissions, presets, local image files and chart zoom. Back up SQLite with `npm run backup` before an upgrade.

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

Run `npm test` for JavaScript tests and `.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py"` for the Python bridge tests. The automated order tests use mock brokers. Browser checks can use an isolated SQLite copy with a separate DATA_DIR and PORT. The Strategy Tester models a subset of Pine and reports simulated results. Live broker fills and fees may differ.

## Windows acceptance checklist

- [ ] `npm install`, `npm test`, `npm run build` complete; `npm start` opens a light workspace.
- [ ] MT5 account logged in; status connected and correct broker/symbol; 5m/15m history shows hundreds or thousands if available.
- [ ] Compare latest native candle OHLC, time and bid/ask against the MT5 desktop, including market close and reconnect.
- [ ] Switch all 22 frames; 30s coverage depends on broker tick availability, and custom frames use documented aggregation.
- [ ] Draw rectangles/long-short, move anchors, undo/redo, test replay and CSV export, resize panel and test mobile layout.
- [ ] Restart; stored native history and Gold API reference remain separate. Disable network and check stale/idle/reconnect indicators.
- [ ] Verify actual broker contract size and lot step before using planner calculations; estimated lots are not rounded or executable orders.

Official documentation: https://www.mql5.com/en/docs/python_metatrader5/mt5copyratesfrompos_py ; https://www.mql5.com/en/docs/python_metatrader5/mt5copyticksrange_py ; https://www.mql5.com/en/docs/python_metatrader5/mt5initialize_py .
