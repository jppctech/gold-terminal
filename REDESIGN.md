# Tickspire workspace redesign

## What the audit found

The initial desktop view used all four edges for actions. An empty watchlist used 304 px plus a second rail. Chart settings, feed diagnostics, order entry and the planner overlapped in purpose. The order form could change the selected side, some preferences did not restore, and a failed watchlist read could trigger a write. Replay lost its forward bars on a timeframe change. The live SQLite file and an isolated copy both passed quick_check.

## Design and sequence

1. Keep price as the home screen. Add direct URLs for Markets, Demo trading, Alerts, Studio and Settings with browser history and shared state.
2. Separate chart actions from setup. Keep quick symbol search, timeframes and indicators near the chart. Move drawing tools behind Draw and keep the selected instrument in context across pages.
3. Organize the full broker browser beside named lists, trade setup beside its estimate, and alert creation beside existing alerts. Use the same settings categories for desktop and mobile.
4. Fix saved state, quote freshness, history loading and replay. Retain the demo restriction, mandatory protections and broker checks.
5. Exercise real UI navigation and persistence against a copy, run JS and Python regression tests and build production assets. Do not submit orders in the smoke test.

## Visual direction

Use ink #1b2234, mist #f3f5f9, paper #ffffff, indigo #4b50ca, positive #079683 and negative #e15364. Segoe UI for labels and tabular prices, with Consolas for code. Align symbols left and prices right. Keep the plot continuous. The deliberate accent is an ascending three-stroke Tickspire mark repeated in the selected navigation state. Price direction has its own color semantics. Animate navigation, drawers and dialogs on user action, with a reduced-motion option.

```
Tickspire    Chart  Markets  Demo trading  Alerts  Studio  Settings       MT5
Symbol    Timeframes     Style   Indicators   Draw    ...       Watchlist
Price history                                              | Saved list
                                                           | Quote details
Reset view    Latest                                       | Clock
```

A permanent icon sidebar was considered and dropped because it would compete with drawing tools. On narrow displays the labeled destinations move to the bottom. There is no introductory dashboard between launch and the chart.
