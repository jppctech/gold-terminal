# Aurum 2 — browser acceptance checklist

Automated tests are in `tests/` and results in `test-results.txt`. npm installation failed in the build environment due to EAI_AGAIN DNS; browser and production build tests below are **not executed**.

1. Node 24: `npm install`, `npm test`, `npm run build`, `npm start`. Retain the generated lockfile and run `npm audit` before deployment.
2. Desktop 1440x900 / 1920x1080: chart fills workspace, no overlaps, sidebar resizing, favorite timeframe picker, tooltips, indicator search, dark/light theme, and collapse/reopen sidebar.
3. Phone widths 360/390/430: initial chart visible, toolbar scrolls, sidebar opens and closes, pinch/pan/zoom, touch drawing anchors; test Safari and Chrome separately.
4. Real feed: wait for two distinct provider timestamps, verify quote age, no duplicate observations, current candle update, and no viewport jump when panned into history. Disconnect network and verify stale badge; reconnect.
5. Switch 5m to 15m during a refresh; no cross-timeframe merge. Load older history while a quote arrives; verify earlier candles retained. Check sparse weekend windows. Stop at client cap.
6. Place each drawing and drag anchors; lock prevents anchor edits/deletion via normal selected-object controls; hide/show and timeframe-only visibility; undo/redo one drag; export/import workspace; validate malformed imports.
7. Use long/short 1:5 and 1:7 presets, check SL/TP and ounce sizing against manual math, confirm lot conversion with broker specification. Never use the estimate as executable order sizing without validation.
8. Replay: choose start, step forward/back, seek and play at different speeds; compare chart and indicators against stored candle cutoff, exit to live, verify collector continues. Replay is read-only for chart drawing creation, not an execution simulator.
9. Add each indicator; check panes, period changes, removal and chart scaling. Compare calculations with independent reference data. Indicator calculation uses observed candles; provider gaps and partial candles affect results.
10. Configure real historical key, inspect request ledger and API error status; verify quota stays at or below 10 per rolling hour and that raw provider response matches docs. Check SQLite persistence and backups across restart.
11. Deploy behind HTTPS with auth, proxy buffering disabled for SSE; verify reconnect and shutdown. Docker build not executed in this environment.
