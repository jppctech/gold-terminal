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

## XAUUSD paper scanner

Open **Zone bot** from the chart toolbar. **Scanner** shows 5m demand and supply, a pending 1m confirmation, current simulated positions and recent skips. Wider bases marked for review leave the entry, stop and target unchanged. **Journal** records paper exits with the original plan and the outcome. **Learning** separates the Colab review, seven October examples and weights learned from this installation's verified paper exits.

The scanner runs while the terminal has viewers and a compatible primary MT5 gold bid feed. The chart timeframe is independent of its 5m and 1m clocks. It uses local scoring and never submits broker orders. Old quotes, missing history or an incompatible contract pause new entries. See the [review, limitations and replay instructions](research/xau-coach/README.md).

## Order flow on MT5

Select a chart pane, open **Order flow** and choose **Apply to chart**. You can also search for a single study in **Indicators**. Each pane saves its own choices. Click the readings strip above the candles to see the data source, levels, missing minutes and reaction history. Hover over a row for its activity. **Fit profile range** brings a selected session or fixed range into view.

Choose the latest or previous broker session, the visible chart range, or fixed UTC dates. Custom ranges cover up to seven days. The display timezone changes the clock and reading timestamps. The broker's daily opens determine sessions. Latest and visible profiles refresh about every five seconds while the chart is live.

| Study | How to read it |
| --- | --- |
| Volume profile | Purple bars show bid update counts on this XAUUSD feed. POC marks the lower edge of the busiest price row. VAH and VAL bound the selected value area. HVN and LVN indicate local peaks and troughs in activity. |
| TPO | Teal cells count distinct 30-minute periods with a visit to that price row, regardless of the chart timeframe. Gold marks a single period. IB covers the first two consecutive half-hours of the session. |
| Quote delta | Each rising bid contributes +1, each falling bid −1, and an unchanged bid 0. The chart shows per-candle changes or a cumulative line that resets on broker days and after gaps. Optional divergence markers appear after the next half-hour confirms a swing. |
| Supply & demand | A completed half-hour opens inside the prior session's value area, crosses its edge and closes back inside. The next close can confirm follow-through. A close beyond the rejection extreme breaks the zone. Use **Alert** on an active candidate to prefill its price. |

XAUUSD on the tested demo feed supplies quotes without trade size or aggressor direction. These studies measure quoted price changes and show possible rejection zones. They cannot identify actual buyer or seller orders.

A separate read-only worker checks completed minutes against broker M1 prices and tick counts. If at most 5% fail, it excludes those minutes, flags the profile as partial and omits affected delta candles and signals. Larger gaps or unavailable tick history trigger a labelled M1 estimate when candles are available. The estimate spreads activity across each minute's price range and disables delta. Last-price instruments with positive real volume in every included minute use that volume for the estimate. Review the [five-session feed check](research/mt5-profiles/README.md) for examples.

## Gold Session Breakout

On an MT5 XAUUSD chart, open **Indicators** and add **Gold Session Breakout**. The study supports time-based M1 through H1 views. Open the study chip for prior value-area levels, EMA alignment, and recent setups. Replay applies the same rules up to the selected candle.

For a historical report, open **Studio → Strategy Tester** and select **Gold Session Breakout** under **Built-in strategies**. The tester reads saved MT5 M1 candles independently of the active chart timeframe. **Full period** uses the entire saved M1 history. Fills use the next M1 open, recorded spread where available, and one broker tick of slippage per fill by default.

The study adapts the public ideas in the [FXM Brand guide](https://medium.com/@fxmbrand/the-ultimate-gold-trading-strategy-guide-for-2026-master-xau-usd-with-fxm-brand-5bb79cecbad5). Tickspire uses 09:00–12:00 Tokyo time and estimates the prior completed broker day’s 70% value area by distributing each M1 bar’s tick activity across its price range. The study checks the prior day’s summed ticks and price extremes against MT5 D1 data before using the result. [MT5 candle fields](https://www.mql5.com/en/docs/python_metatrader5/mt5copyratesrange_py)

A completed M5 bar opens inside value and closes beyond it, with at least 1.25× the previous 20 M5 bars’ mean tick count. EMA 14 and 50 must align on completed M15, H1 and H4 bars. A completed M1 retest must touch the broken edge and close back in the breakout direction within 30 minutes and before the window ends. The overlay shows the first confirmed setup per Tokyo window. The stop sits one tick past the retest wick, and the target is the further of 3R or $10 in price distance. These are chart references for research and replay.

## Gold Liquidity Sweep

On an MT5 XAUUSD chart, open **Indicators**, search for **Gold Liquidity Sweep**, and test it in **M1 Bar Replay**. Use H4 to review the directional structure, H1 to inspect the dealing range and sweep, and M5 to review the shift. Tickspire implements the scalping alignment described in [David Perk’s TradingView guide](https://www.tradingview.com/chart/XAUUSD/zrehtEPP-Gold-Only-Strategy-You-Need-to-Master-the-XAU-Market/).

Tickspire defines swings with two closed bars on either side and requires higher H4 highs and lows for longs, or lower highs and lows for shorts. The latest confirmed H1 pivots define the range. An H1 supply or demand zone combines an opposite candle and a displacement gap, including a gap flipped by a close through it. The zone’s original candle must be in the appropriate half of the dealing range. A qualifying sweep visits that zone beyond the range edge and closes back inside. An H1 close outside invalidates the range.

After the H1 reclaim closes, Model 1 uses a closed M5 swing break and an M1 continuation close, with a target at the H1 midpoint. Model 2 freezes a 61.8–80% retracement band after an M5 impulse pivot confirms and looks for a directional M1 close inside the band. Its target is the opposite H1 edge. Entry eligibility expires four hours after the reclaim. Reference stops sit one tick past the sweep extreme.

**Studio → Strategy Tester** runs Model 1 and Model 2 separately using native MT5 M1, M5, H1 and H4 candles. Each model holds one position at a time. Studio reports setups with missing entry or exit candles and omits them from P&L. Both gold studies use the seasonal clock for MetaQuotes-Demo with the legacy UTC+2 storage configuration.

To extend a primary XAUUSD history cache, back up its database with `node server/backup.mjs`, then use `bridge/mt5_history_sync.py download` with the project's MT5 Python environment, `--db` pointing to the configured `market.sqlite` and `--stage` pointing to a new archive SQLite file. Add `--resume` after an interrupted download. Run `merge` with the same paths to import that verified archive. The archive contains M1, M5, M15, H1, H4 and D1 candles from the connected broker.

## Upgrade from V2

Stop V2. Back up `data/` and copy the full folder into V3 to retain Gold API quotes and historical aggregates. Copy your `.env`, append the MT5 settings from `.env.example` if absent, and ensure `MARKET_SOURCE=mt5`. Never run both collectors against the same database concurrently. V3 uses separate `mt5_bars`, `mt5_quotes`, and `mt5_identity` tables in the existing database. V2 browser workspace remains untouched; V3 uses a new localStorage key so old spot-feed drawings are not automatically carried into the broker workspace. Export drawings/workspace in V2 and explicitly import in V3 if you want them; verify the prices against your broker. Light is the default, dark remains optional in Settings.

## Feed behavior

- The market data bridge attaches to the logged-in terminal with the official MetaTrader5 Python API and polls the latest quote about every 100 ms. Polls can miss intermediate quotes. The order flow worker reads tick history separately. Only the demo trading controls can submit orders.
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

## Contributing

Contributions, bug reports, and documentation improvements are welcome. Before opening a pull request:

1. Fork the repository and create a feature branch.
2. Run `npm test` (JavaScript test suite) and `.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py"` (Python bridge tests).
3. Keep `DATA_DIR` pointed at a Git-ignored folder (such as `./data-mt5-local`), and never commit `.env` files, API keys, broker credentials, or local SQLite databases.
4. Open a pull request describing the change and how it was tested.

## License

This project is licensed under the [MIT License](LICENSE). Third-party libraries (including TradingView Lightweight Charts and `lightweight-charts-drawing`) remain under their own licenses. Tickspire is an independent project and is not affiliated with TradingView, MetaQuotes, or Gold API. Analysis and demo simulation software only — no financial advice.
