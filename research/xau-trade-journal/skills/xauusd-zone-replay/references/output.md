# Chart and journal workflow

## Match before measuring

In gold-terminal, the journal lives at `research/xau-trade-journal/README.md`. Its screenshots, saved coordinates, CSV extracts and chart-test directory are local evidence. Locate the intended journal before writing. Outside that workspace use the supplied chart or archive and label unavailable evidence. Keep screenshots out of the globally installed skill.

Read the chart's own timestamps, instrument, time frame and session colors. A crosshair may be on another day. Align more than one feature, such as a range high minus low, neighboring bar OHLC and the order of swings. A cropped axis justifies an approximate value only. If several days fit, preserve the uncertainty. A stored rectangle can give exact coordinates where visual interpolation cannot. Do not let the final session high or low, later rectangles, constant stale price tags or hindsight determine a setup.

## Show the trade

For an image request, draw a new price chart from verified OHLC when available. Keep the original chart intact. Include a wide view so the target's origin is visible, plus a close-up for timing. The journal's `chart-test/setups.png`, `context.png`, `01-short.png` and `05-long.png` illustrate the layout. Use `chart-test/render.cjs` as a visual reference. Its batch builder is specific to Trades 37–42.

- Number charts in upload order. Label LONG, SHORT, WAIT or SKIP, instrument, date, time zone and direction in words.
- Shade the actual supply or demand range purple from the source to the test. Show a triangle at the source, a circle around the reaction wick, the zone bounds, and a thin band at the earlier target swing. Draw the blue entry at its time and price, red stop and green TP. Keep candles legible and price labels separated. Scale every price on the same axis. Indicate skipped time or gaps.
- Show the chosen 5m interval and the first eligible signal time. When 1m data exists, number the fresh minutes, highlight the qualifying one and draw the preceding extreme. Keep an unconfirmed setup conditional. Give exact levels in a small table when helpful.
- Include risk, reward in R, stop assumption, any closer obstacle and which quote crossed first. Mark a failed screen even when TP came later. Inspect the output at normal reading size.

## Add requested journal examples

1. Read the latest entries, any subsequent corrections and the highest numbered trade. Preserve earlier records. Deduplicate exact files and compare cropped views by time, swing, direction and position. Multiple drawings can be one decision. Two independent turns on the same chart can be separate entries.
2. Preserve original evidence in the journal, using stable relative links. Retain a chart-to-trade mapping. Store alternate timing, skipped comparisons and post-trade what-ifs with their parent. A new review of the same setup is not another trade.
3. Record symbol, time zone, session, side, source candle times and zone edges, test OHLC, close location, confirmation count, previous extreme, trigger close, first quote, SL and TP origins, lot size, risk, reward, result and caveats. Leave unsupported fields unknown. Distinguish trader-supplied drawings from analyst reconstructions and actual executions.
4. Update navigation and attach the matching chart. Verify links and unique numbering. Recompute statements from the exported values. Flag missing data, conflicting quote conventions, failed screens, stops, gaps and ambiguous bar order. Never summarize selected winners as an out-of-sample success rate. Keep journal writes separate from terminal, strategy and order changes.
