# XAUUSD order flow feasibility · 16 December 2026

[Open the interactive report](./report.html) in a browser. It runs locally from one file. All values refer to the connected MT5 demo feed and these five historical sessions. This report records the pre-implementation audit. No orders were submitted or account permissions changed. See the [current chart guide](../../README.md#order-flow-on-mt5) for the shipped studies.

## What the feed can support

| Study | What this account can measure | What the chart should say |
| --- | --- | --- |
| Tick volume profile | Number of bid updates in each price row. Point of control (POC) is the busiest row. Value area is a contiguous range around it. | **Tick profile · bid updates** |
| Time price opportunity (TPO) | Number of distinct half-hour blocks in which a bid visited each row. Also supports initial balance and single-block visits. | **TPO · 30 min** |
| Direction and cumulative direction | Rising bids minus falling bids, per candle or price row. Sum from the session open for the cumulative line. | **Quote delta · estimate** |
| Executed volume profile | Requires trade price and size. Neither was available on XAUUSD. | **Trade volume unavailable** |
| Trade delta and bid/ask footprint | Requires trades with size and a reliable aggressor classification. A trade has both a buyer and a seller. Delta distinguishes which side initiated. | **Trade delta unavailable** |
| Depth of market (DOM) | Current broker quotes at different sizes. The sampled size ladder was symmetric and invariant. | **Broker depth** |
| Supply and demand | Past reactions to a pre-existing price level, with the next candle shown separately. | **Lower / upper rejection** |

MetaQuotes separates [tick volume from trade volume](https://www.mql5.com/en/docs/constants/structures/mqlrates). Its [tick fields](https://www.mql5.com/en/docs/constants/structures/mqltick) can retain the previous value when only a quote changes. Filter by event flags and [request trade ticks separately](https://www.mql5.com/en/docs/python_metatrader5/mt5copyticksrange_py). A positive last size on a snapshot alone does not establish a new trade.

## What was checked

The read-only Python probe used MetaTrader5 5.0.6231. The connected demo terminal listed 13,134 symbols. XAUUSD had a two-decimal bid chart with a $0.01 tick size. The raw latest tick clock was about 7,200 seconds ahead of UTC at the check, consistent with this workspace's configured winter correction. All times below use the broker's native D1 and M1 coordinates. The observed half-hour blocks ran from 01:00 through 22:30, ending at 23:00 broker time. This is an observation for these dates. Recheck clock alignment, DST, breaks, holidays and shortened sessions when extending coverage. Display timezone and session boundaries should be separate controls.

| Broker date in 2026 | All quotes | Ask only | Bid updates | M1 tick total | Trade ticks | Quote delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dec 9 | 219,506 | 594 | 218,912 | 218,912 | 0 | −1,320 |
| Dec 10 | 258,785 | 764 | 258,021 | 258,021 | 0 | −2,241 |
| Dec 11 | 214,892 | 667 | 214,225 | 214,225 | 0 | +271 |
| Dec 14 | 206,561 | 572 | 205,989 | 205,989 | 0 | −1,260 |
| Dec 15 | 187,672 | 606 | 187,066 | 187,066 | 0 | −390 |
| **Total** | **1,087,416** | **3,203** | **1,084,213** | **1,084,213** | **0** | **−4,940** |

- Filtering for the bid flag reproduced the open, high, low, close and tick count of all **6,600 M1 bars**. Positive last prices, positive trade sizes, buy flags, sell flags and the sum of M1 real volume were all zero. The trade-only query returned no records. This is missing trade information. It does not imply that no gold traded.
- The count includes **303 additional bid updates** sharing a millisecond with another update. A timestamp-only key loses events. Of all bid updates, 538,600 rose, 543,540 fell and 2,073 were unchanged or session openers. The delta counts direction once per move, regardless of distance. December 15 rose from 3,657.24 to 3,702.91 with a negative quote delta of 390. That discrepancy alone cannot establish seller aggression or absorption.
- The terminal advertised depth 32. After a temporary subscription, 58 nonempty snapshots in 60 polls over roughly nine seconds showed 38 distinct price ladders, each with seven bid and seven ask rows. Displayed sizes on each side stayed at 30, 50, 100, 200, 300, 500 and 700 from best to worst. The subscription was released. We cannot infer institutional orders or historical executions from this sample. See [MetaTrader's OTC depth explanation](https://www.metatrader5.com/en/terminal/help/trading/depth_of_market).
- On December 15, EURUSD, US500, US30 and USTEC returned 179,746, 171,310, 160,059 and 310,436 total ticks respectively. Each had zero trade-only rows and zero buy/sell flags. Index M1 queries initially returned empty in the probe. Native M1 availability must be checked separately.
- MSFT, NVDA and AMD each returned 391 M1 bars on December 15 with real-volume sums of 16,253,668, 161,813,244 and 14,286,329 respectively. Both historical trade-tick and all-tick requests returned empty on December 14 and 15 in this test. These bars support traded volume **by time**. Their allocation to price would still be estimated. This test cannot rule out a different feed or a future history download.
- The terminal's **MGC** is the Vanguard Mega Cap ETF. **GOLD** is a stock and **GLD** is an ETF. The probe found no COMEX gold futures contract in this symbol list. Never match such instruments by ticker alone.

## Reading the result

The default study uses $1 rows anchored to round prices, 30-minute blocks and a 70% value area. Each row includes its lower edge and excludes its upper edge. The busiest row wins, with ties resolved toward the center and then lower. Grow the area one adjacent row at a time, taking the larger count and breaking ties by distance to the POC, then lower. Stop once the cumulative count reaches at least 70%. Calculate the tick and TPO areas independently. This is a documented study convention, so exact values may differ from a platform using other tie, row or session rules.

On **December 15** the $3,696–3,697 row had **10,561 bid updates**. The most visited time row was **$3,702–3,703**, reached in **22 of 44** blocks. Tick value area ran from $3,681 to $3,712 and TPO value area from $3,681 to $3,713. The initial hour's range was $3,652.72–3,665.44. Frequent updates, repeated visits and trade size answer three different questions.

A high-activity node can reflect two-sided activity. A low-activity node or single TPO print can indicate a quick passage. Neither assigns control to buyers or sellers. In the prototype a lower rejection means a bar opens inside the **previous** tick value area, trades below the lower edge and closes back inside. An upper rejection uses the opposite edge. A prospective marker would appear on that close. A separate follow-through marker requires the next close to exceed the rejection high for a lower rejection, or fall below its low for an upper rejection. This avoids drawing a later outcome at an earlier timestamp.

| December 15, broker time | Observation | Next block |
| --- | --- | --- |
| 03:00 | Bid dipped to 3,667.95 below the prior 3,668 edge, then closed at 3,672.44. | Closed at 3,670.88, short of the 3,681.63 high. No upward follow-through. |
| 20:00 | Bid reached 3,726.60 above the prior 3,720 edge, then closed at 3,716.59. | Closed at 3,717.64, above the 3,715.59 low. No downward follow-through. |
| 22:00 | Bid reached 3,723.31 above the same edge and closed at 3,711.36. Quote delta was −118. | Closed at 3,702.91, below the 3,710.23 low. Downward follow-through. |

Across four sessions with a preceding profile, **5 of 13** rejections had next-block follow-through at $1 width. All five were upper rejections. None of the three lower rejections met the rule. At $0.50 width the count was 5 of 13, at $2 it was 6 of 13. The examples overlap, share market conditions and are too few to estimate an edge. No win rate, trade recommendation or confidence score follows from this check.

TradingView documents [time blocks for TPO](https://www.tradingview.com/support/solutions/43000713306-time-price-opportunity-tpo-indicator/), [tick-based profiles](https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/) and [its delta methods](https://www.tradingview.com/support/solutions/43000725057-volume-delta/). This report uses observed bid visits and signed bid changes. It does not reproduce TradingView's intrabar classification.

## Original Tickspire audit and proposed implementation order

1. **Correct the labels first.** The [pre-audit footprint](./legacy-footprint.mjs) inferred a split from candle body, range and row position. Its unnormalized weights assigned only 819,246 of 1,084,213 input ticks to cells over 220 half-hour candles. The inferred sign opposed quote delta on 62 candles. Neither is validated trade direction. Remove synthetic buy/sell numbers on quote feeds and show an unavailable state for missing volume. The old shared fallback invented activity from the price range when volume and samples are absent.
2. **Use a dedicated tick reader.** The [live poller](../../bridge/mt5_bridge.py#L323) samples the latest quote every 100 ms on this setup. [SQLite](../../server/mt5-store.mjs#L37) keeps a single record per millisecond for the primary symbol and the latest quote for secondary symbols. [The 30-second builder](../../bridge/mt5_bridge.py#L200) counts all returned ticks, including ask-only changes. Read raw ticks in small intervals, preserve repeated same-millisecond events, replace overlapping buckets on reconnect and verify completed minutes against MT5. Keep expensive requests off the live quote and order paths.
3. **Share one price distribution across chart timeframes.** Store per-minute counts, up/down/neutral counts and price visits keyed by feed, instrument, basis and integer price. Recompute the open minute from source ticks, with the previous bid carried over. Reconcile after reconnect. Mark gaps and avoid combining broker feeds. Keep actual trade size, quote counts and approximations in separate fields. The 254,327 local XAUUSD M1 bars all had zero real volume at review. Older higher-timeframe real-volume values through February 2018 cannot establish present-day coverage.
4. **Build session, fixed-range and visible-range overlays.** The old TPO used one letter per chart candle and UTC-based groups. The old profile distributed each candle equally over touched rows. In a separate check of the four fully cached M1 sessions, splitting M1 tick counts evenly over touched $1 rows gave the same peak on three days. On December 14 it moved the busiest row from $3,705 to $3,709. If ticks are missing, identify this as a bar estimate. Use broker session boundaries, fixed 30-minute TPO blocks and the same row grid on every chart timeframe. Keep completed sessions fixed during replay.
5. **Add optional reactions and delta.** Display the previous completed value edges and separate developing levels. Keep a candle visible, show quote delta or its session sum underneath and explain why a zone was marked. A marker can show an observed rejection and later follow-through. Avoid claiming an institution entered, a liquidity wall is real, or a trade is guaranteed.
6. **Gate executed-volume tools by symbol.** Validate last price, positive size, history coverage and unambiguous side flags. Count only new trades, keep unclassified size separate and reconcile with bar volumes. If execution data is needed, evaluate a licensed [COMEX GC feed](https://www.cmegroup.com/education/articles-and-reports/trading-comex-gold-and-silver) with [aggressor-side detail](https://cmegroupclientsite.atlassian.net/wiki/spaces/EPICSANDBOX/pages/457225774/MDP%2B3.0%2B-%2BTrade%2BSummary%2BOrder%2BLevel%2BDetail). Display the futures contract, expiry and session separately. Futures and broker spot quotes can differ in price and trading hours. A futures delta describes that contract's activity.

## Reproduce the local study

From the repository root, with XAUUSD selected and MT5 signed into the same demo feed, run the following commands. The capture writes local aggregated data and does not export credentials, raw quotes, orders or account identifiers.

```powershell
.\.venv\Scripts\python.exe research\mt5-profiles\capture.py --end 2026-12-15 --days 5
node research/mt5-profiles/build.mjs
```

The build rejects missing minutes, daily or M1 count discrepancies, mismatched prices, nonconserved activity, malformed blocks and newly available trade data. The static findings above refer to the December sample. The comparison symbols, depth snapshots and local SQLite checks were separate read-only investigations. The generated HTML and aggregate JSON stay local via this directory's Git ignore rules.
