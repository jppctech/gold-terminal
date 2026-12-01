# Aurum V5 — drawing interaction release

This release builds on V4 without altering its MT5 worker, timestamp logic, SQLite schema, Gold API quota, indicators, or candle countdown. Existing `.env`, `.env.local`, data directory and browser workspace remain compatible. In particular, keep your verified broker time offset and data directory. For the MetaQuotes-Demo instance previously diagnosed, that was `MT5_TIME_OFFSET_MINUTES=120`; do not assume it applies to every broker or season.

## Rectangle / support and resistance
- Select Rectangle on the left or press B; click two corners, or drag from one corner to another.
- Select a rectangle and drag its interior to move all anchors. Eight edge/corner handles resize the appropriate dimensions. Blue handles mark selection.
- Double-click the rectangle or use the toolbar text button to enter text directly on the chart. Enter/Done saves; Escape cancels. Text is persisted and centered.
- Use the floating toolbar to pick border and fill colors independently. The palette has preset swatches and a native custom picker; opacity, line width and pattern are editable. The detailed settings button opens the Draw sidebar.

## Long/short position
- Choose Long (L) or Short (S). Click the entry, then click a point at the desired stop distance and duration; default target is 5R. The side determines the stop/target direction. The planner retains 1:2, 1:3, 1:5, 1:6 and 1:7 presets.
- Drag the body to move all levels; drag the left entry handle, left target/stop handles or right width handle separately. Stop and target cannot cross the entry. Width is shared between profit/loss zones.
- The colored labels show target/stop price distances, percentages, modeled gains/losses and risk/reward. The center shows modeled position quantity in ounces. The risk budget is captured at creation, can be edited in the Draw sidebar, and is not a broker order. Existing positions without a stored budget use the current account risk budget until edited.
- There is no actual trade execution or closed PnL claim; modeled PnL excludes spread, commission, slippage and lot rounding. The target/stop colors are independent.

## Shared behavior
- Click empty chart space to deselect, select again to restore the formatting toolbar. Duplicate, lock/unlock, delete, and precise settings available. Locked objects cannot be dragged or deleted. Undo/redo records one geometry change per completed gesture. Drawing text, colors and risk budgets are included in workspace storage and import/export.
- Lines have wider invisible hit regions for easier selection. Drawing operations are disabled during replay. Actual chart plotting still uses Lightweight Charts plus an independent SVG layer.

## Install
Stop V4. Either extract the complete V5 archive and copy your existing `.env`/`.env.local` and configured data directory, or overlay the V5 drawing patch onto the existing V4 project. The patch contains only changed front-end and library files; keep your existing dependencies and bridge. Run `npm test`, then `npm run dev`. `npm run build` and `npm start` for production after local acceptance.

## Local browser acceptance (not executed here)
1. Verify MT5 status and corrected clock offset, chart price and countdown remain as before.
2. Draw rectangles via both gestures; drag all eight handles, including reversed anchors, then undo/redo. Check chart panning on empty space and selection on thin lines.
3. Test moving objects across gaps, zoom, pan, changing timeframe and resizing the window. Check toolbar on narrow screens and while switching selections.
4. Test both long/short positions, dragging entry/stop/target/width, precision editing, color pickers, opacity, and risk-budget changes. Verify quantity and amounts against the sidebar. Check labels near plot edges and very narrow zones.
5. Double-click text, save and cancel, reload, export/import, test locks and duplicate/delete. Confirm replay does not mutate drawings. Test pointer capture with mouse and touch.
6. Run `npm run build` and test real browser at 100% and 125% scaling. This package has not been browser-tested against your local MT5 installation. Existing PNG export uses the chart library screenshot and may omit the SVG drawings, as in V4.
