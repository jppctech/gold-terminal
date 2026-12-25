# Tickspire · XAUUSD scalping study

**Decision — reject for funding.** Open [XAUUSD.html](./XAUUSD.html) locally in a browser for the interactive results. No server, broker login or internet connection is needed to view it. Nothing here submits an order or changes trading permissions.

The broker supplied 7,129,276 M1 bars and 1,511,480 M5 bars from June 11, 2004 through December 15, 2026, the last full broker day at capture. M1 aggregation reproduced every native M5 OHLC record. The export includes M15, H1, H4 and daily context. It uses original MT5 bar labels in a common time coordinate, without shifting historical bars by today's local offset. The source is one demo server. This is a study of that feed only.

## Decision record

| Frozen breakout, 0.05 lots | Trades | Net at base costs |
| --- | ---: | ---: |
| Development, 2004–20 | 302 | −$171.35 |
| Validation, 2021–24 | 284 | +$165.70 |
| Final test, 2025 through December 15, 2026 | 290 | −$24.50 |
| All years | 876 | −$30.15 |

Of 192 distinct combinations, none qualified for the final test as a deployable model. The highest-ranked rule was retained for diagnosis. An additional gradient-boosting filter failed before the final test. See [protocol](protocol.md), [challenger design](challenger.md) and [frozen rule and code digest](outputs/locked.json). The validation period was used to rank the rules. The 2025–26 results were held out from selection. The dates are historical and were already visible in ordinary chart research. No claim of live performance is made.

The final diagnostic had 51 full targets, 210 stops and 29 time exits, including 24 profitable time exits. The win rate was 25.86% and the target hit rate was 17.59%. The average realized winner was $64.97 against $22.78 average loss, about 2.85 to 1. The 95% month-resampling interval for average P/L spanned −$3.26 to +$3.10. Under higher costs the net was −$369.40. The trade count changed because spread and slippage changed exit times and cooldowns.

At a hypothetical $10,000 start, the final candle model had a 0.47% worst daily loss and 6.51% peak-to-trough drawdown including conservative floating extremes. It had 19 consecutive losses. None of 446 overlapping 60-session windows reached an 8% profit goal with a 10% total loss cap. The 4% daily guard alone did not create a profitable system. The 8%, 10%, $10,000, reset time and 60 sessions are illustrative. Rules vary by firm and program, as [FTMO’s objectives](https://ftmo.com/en/trading-objectives/) illustrate.

## Exact rule tested

1. Form the high and low of the 08:00–13:59 broker-time range. At each possible entry use the last completed H1 close, a 20- and 50-period exponential moving average and the mean of the last 20 hourly true ranges. Require a mean range of at least $4. Long requires close above EMA20 above EMA50 and EMA20 above its value three hours earlier. Short reverses these inequalities.
2. On a completed M5 candle, look for an up-close above the range high, in the top quarter of that candle, with the previous close at or below that high. Short reverses all conditions. The first possible fill is 14:05 and the last is 18:55. The previous hour of M5 candles must be continuous, the hourly, M15 and H4 references recent, and the trigger close equal to that of its last M1 candle. All indicators use completed bars. No next-candle high or low enters the signal.
3. Use next M1 open, 0.05 lots, $4.50 stop and $15.75 target from simulated fill. At 100 oz per lot this is $5 per chart dollar. With assumed ordinary fills the planned reward is $78.15 and risk $23.10, about 3.38 to 1. All tested brackets planned at least 3 to 1 after model costs. A forced market exit after 120 minutes, a gap or slippage can reduce that. A minimum realized profit is never assured.
4. Simulate a long at ask and exit at bid, with the reverse for shorts. Estimate the current spread from the last completed minute plus $0.05 with a $0.20 floor. Use $0.50 for missing or zero history. Skip estimates above $0.50. Charge $0.05 adverse price slippage per fill and $0.35 round-trip commission per 0.05 lot. Higher costs add $0.12 spread and use $0.12 slippage per fill and $0.50 commission. Costs are assumptions. Opening gaps execute at the worse opening price for stops, profit limits are capped, and ambiguous candles take the stop first. The time column is the triggering minute for bar-based exits. Two final trades span M1 gaps.
5. Permit one open position and two fills per day, with a 30-minute cooldown after exit. Block entries unless nominal stop risk plus $2.50 fits the remaining 4% of the smaller of day-opening and starting capital. Day loss includes floating losses and costs. Drawdown conservatively allows an intratrade high before the low. Margin, leverage, swaps, market impact, news restrictions and provider-specific time rules are outside the model. There were no overnight trades.

## Quote audit

[MT5 historical bars](https://www.mql5.com/en/docs/python_metatrader5/mt5copyratesrange_py) depend on available terminal history. [Bid and ask ticks](https://www.mql5.com/en/docs/python_metatrader5/mt5copyticksrange_py) can show [intraminute spread changes](https://www.metatrader5.com/en/terminal/help/algotrading/tick_generation). Two different checks answer different questions.

- [Paired comparison](outputs/ticks.csv) held the candle entry schedule fixed. MT5 returned tick windows for 233 entries, beginning May 27, 2025. Bid OHLC and counts matched MT5 M1 through the exit minute for all 233. The remaining 57 had no quotes. The matched candle result was −$357.25 and the quote result was −$462.75. These paired trades do not form a separate scheduled portfolio.
- [Chronological simulation](outputs/same_rules.csv) used all 314 qualifying opportunities from June 2025 onward with complete quote coverage, recalculating exits, cooldowns and floating equity. It took 230 trades, lost $330.50 and had a 0.54% worst day and 7.34% maximum drawdown. A post-test check also blocked actual entry spreads above $0.50 and lost $210.60. This change has no separate validation. Both simulations use the same quoted feed and assume immediate execution with model costs.

## Reproduction

Python 3.14 on Windows was used with MetaTrader5 5.0.6231, NumPy 2.3.3, pandas 2.3.3 and scikit-learn 1.8.0. The optional report check uses Playwright and Edge. From this folder the following commands use the existing local cache. Only the three capture or sync scripts contact MT5. The export omits credentials and account IDs.

~~~powershell
python select_model.py
python challenger.py
python holdout.py
python ticks.py
python tick_book.py
python verify.py
python report.py
python check_report.py
~~~

The local cache contains the original data, excluded from Git and the results archive. To collect fresh data, preserve the original cache and use a separate directory with the same project structure. Run capture.py before selection, then warm.py and tick_capture.py between holdout.py and ticks.py. These require the matching USD demo feed. Retention, revisions or missing quotes may prevent exact reproduction. Code hashes and source checksums are in the outputs. The HTML commentary records this specific snapshot. A different dataset requires a new audit and fresh commentary.

## Files

- [All 192 variants](outputs/comparison.csv) and [ML development trades](outputs/challenger_development.csv)
- [Final trades](outputs/holdout_base.csv) and [higher cost trades](outputs/holdout_stress.csv)
- [All years](outputs/all_base.csv), [yearly results](outputs/years_base.csv) and [risk statistics](outputs/result.json)
- [Chronological quote trades](outputs/same_rules.csv) and [opening spread sensitivity](outputs/cap_at_open.csv)
