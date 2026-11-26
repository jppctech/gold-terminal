# V4 upgrade / validation

## Replace V3 safely

Stop the Node process (Ctrl+C) and any manually started Python collectors. Back up `.env` and `data/`. Extract this full project to a new folder, copy your prior `.env` and `data/` into it, and run `setup-windows.cmd`. Update `MT5_PYTHON` if it points to the old folder, or leave empty to use the new `.venv`. Run `npm run dev`. Keep MT5 open and logged in. Same browser origin retains the V3 workspace, including drawings. Light remains the default; existing preferences are respected.

## Changes

- Independent live/history subprocesses, separate error status and independent watchdogs. MT5 IPC calls can still contend inside the desktop terminal; the real Windows behavior must be tested.
- Quick 600-bar native M1, M5, M15 requests before deep import; native history may still be blocked or missing on the broker. Opening the M1 chart in MT5 can help prime history. No fabricated history.
- Frame-specific history events, periodic local candle fallback, fresh quote-driven current bar with native OHLC reconciliation. Intraday new bars observed before native history arrives are labelled `mt5-live-sampled`. No assumption of every-tick capture.
- Price scale shows price and a live nominal candle countdown; stale quote labels distinguish unavailable live data. Long/session timeframe estimates are not an exchange calendar. Price/line overlay and SVG drawings are not included in the native canvas screenshot export.
- Color swatches with custom visual picker, opacity, line width, solid/dashed/dotted settings, human-readable UTC datetime inputs, better object labels and selection handles.

## Clock mismatch (important)

The V3 screenshot shows “Check broker time offset”. V4 reports `clockDeltaMs` = normalized tick timestamp minus local system time, and displays the raw timestamp in `quote.raw.rawTimeMsc`. If the time is significantly ahead, the quote remains stale rather than being silently treated as real time. Synchronize Windows time first. Stop the app, then run the following PowerShell commands (if necessary set `$env:MT5_SYMBOL='XAUUSD'` and `$env:MT5_TERMINAL_PATH='...'` to match your `.env`):

```
.\.venv\Scripts\python.exe bridge\diagnose_mt5.py
```

Compare several *changing* quotes during an active market. Only if verified that broker timestamps are consistently 2 hours ahead of UTC (for example), set `MT5_TIME_OFFSET_MINUTES=120`. Do not assume this example applies to your broker. Changing the offset changes the database identity: back up existing data and set `DATA_DIR=./data-mt5-normalized` for the corrected stream. The original remains intact; Gold API historical data remains in the old directory unless separately migrated. Never manually change stored timestamps without checking session alignment and DST. Fixed offsets do not automatically track DST.

## Local acceptance before production use

1. Check `/api/status`: connected, historyConnected, loading, importingFrame, pendingFrames, lastPoll, lastHeartbeat, clockDeltaMs, official, historyBridgeError. Quotes can be idle with a healthy transport.
2. Open M1 and M5 in the native MT5 terminal, compare live bid/ask, timestamps, bar OHLC and current candle countdown. Switch M1/M5/M15 quickly, verify old frame data never replaces the selected frame. Compare native bar closes and check new intervals.
3. Disconnect / reconnect network; verify that stale status is shown and both workers recover. Check that history loading does not stop bid/ask updates. If it does, broker/terminal IPC contention needs additional Windows debugging.
4. Draw a rectangle and long/short, select it, open appearance controls, choose colors, set width, line pattern and opacity; verify anchors, undo, reload, and replay. Confirm chart does not auto-pan while inspecting older bars.
5. `npm test`, `npm run build`, `npm start`; verify actual browser layout at desktop/mobile sizes.

Automated Node tests passed in Linux (mock MT5 workers, not a real terminal). Python and JSX syntax verified. npm registry DNS is unavailable in the build environment; browser rendering / full Next.js build / real Windows MT5 access have not been verified. Release candidate, not a production certification.
