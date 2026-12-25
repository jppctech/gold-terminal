# XAUUSD retest research plan

This is a pre-test specification, written before scoring the retest signals. It preserves the user's lot, target, reward and daily risk requirements. The earlier breakout study already used the same market history, so these are repeated historical experiments. An archive from another venue provides a price-source sensitivity check. Only quotes arriving after a rule is fixed are prospective.

## Historical sequence

- Study all native M1, M5, M15, H1, H4 and D1 history on this USD demo server from June 2004. The historical snapshot ends December 16, 2026 inclusive. Prices are broker bids. All clock labels use MT5's native bar coordinates.
- Develop competing rules through 2022. Check 2004–16, 2017–20 and 2021–22 separately. Test a short list on 2023–24 to select a single paper rule, then lock its exact settings and code fingerprints before viewing that rule on 2025–26. No retuning from those outcomes. Report a diagnostic candidate even if no rule qualifies.
- Compare support/demand bounces to break-and-retests. Assign price bands only after a completed move away from a base, a confirmed swing, a three-candle price gap, or a close through an earlier extreme. Also test completed intraday and prior-day ranges. Symmetric buy and sell rules start from the first visit to the band. Test first-minute rejection, a sweep through the far side followed by a reclaim, a three-bar microstructure break, and a further retest of that break. Entries use the first executable price after confirmation. Higher timeframes can use only completed bars.
- Exclude incorrect provenance, timestamps and insufficiently warm indicators. A price band represents a hypothesis about price response. It cannot identify actual resting orders. An unfilled or invalidated zone must never be counted as a trade.

## Tuning

A predefined first screen varies zone family, timeframe, trigger, higher-timeframe bias, trading window and fixed versus structure-based stops. Diagnose overly sparse and unstable cases using unique trading days, cost sensitivity, time-in-trade, neighboring settings, both directions, and stability across market conditions. Use only data through 2022 for adaptive refinements. Record refinements and sample sizes before selecting on 2023–24. Avoid selecting by win rate alone. An extensive search can find spurious winners.

## Fills and risk

Use exactly 0.05 lots and $5 gross P/L per dollar of chart movement. Simulate bid/ask spread, $0.05 adverse price slippage each way and $0.35 round-trip commission. Stress with $0.12 extra spread, $0.12 adverse slippage each way and $0.50 commission. On candles estimate spread from the preceding minute with a floor and conservative missing-spread fallback. Enforce a $0.50 base spread cap. Any time a candle touches both levels use the loss first, after checking for opening gaps. If a gap skips the stop, use the worse available price.

Test a $3.00 stop with $10.50 target and a stop outside the zone and rejection wick with a $2.00 floor and $4.50 ceiling. Set reward distance to at least the greater of $10.50 and 3.5 times stop distance. Require at least 1 to 3 net planned reward after costs. Flat after 120 minutes under normal liquidity. Report time exits separately from full targets. Realized losses can exceed the plan.

One position at a time, at most two entries per broker day, 30 minutes after closing before re-entry. $10,000 reference equity with other sizes for context. The daily loss budget is 4% of the smaller of initial and opening balance. Reject entries if the planned loss plus a reserve could exhaust that budget. Include open losses, commissions and slippage and measure peak drawdown separately. No sending orders or changing account permissions.

## Validation

Check recent trades again on actual MT5 quote paths with a delay, all qualifying opportunities, the full position lifecycle and explicit feed gaps. Keep the matched-bar and real-quote results separate. Compare a public XAUUSD feed without using it to train. Report uncertainty with calendar-month resampling, sample sizes and actual target frequency. A prospect for further testing needs positive performance after higher costs, at least 100 final trades, a profit factor at least 1.20, positive lower bound on average trade P/L at 95% month resampling, positive tick replay, development and 2023–24 support, zero 4% daily breaches and stability to small changes. A research pass cannot guarantee any evaluation outcome. A failed result stays a paper diagnostic.

The prospective check tracks subsequent closed XAUUSD candles and records every valid event including zero qualifying entries. It is an implementation check. A single day cannot prove long-run profitability.
