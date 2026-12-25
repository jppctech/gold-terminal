# Short list and selection

Six variants go to 2023–24. All use a close above the preceding three M1 highs for a bullish retest, or below the preceding three lows for a bearish retest, after the first touch. The first eligible close is one minute after the touch candle. The entry window is 08:00–18:59 in the broker clock. See shortlist.py for parameters.

1. Use two-sided hourly swings following a rising or falling H4 trend. A $3 stop must clear the near edge by at least $0.20.
2. Use the same swing rule with a nine-candle deadline and an adaptive $3–$4.50 stop.
3. Use demand at hourly swings with rising H4 bias and supply at hourly compact bases. Reject zones after eight hours. Clear the near edge.
4. Use the hourly combination, with the 08:00–13:59 range low for demand and that range high for supply with falling H4 bias. Use a $3.50 stop past the near edge.
5. Use the same combination with a $3.50 stop beyond the entire zone and wick.
6. Use the combination with a nine-candle deadline, eight-hour maximum age and $3 stop beyond the retest wick.

The screening checks include a minimum 70 development trades and 25 validation trades on 22 days. Support requires profitability in each validation year, profit across development and validation at higher costs, validation profit factor of 1.10 or more and positive validation results after removing the best single trade. Rank supported variants first, then adequately sampled ones, then a weighted day-level return score. That score divides total P/L by the Euclidean norm of daily returns. It is used for ranking, not as a statistical p-value. If none pass, examine a single diagnostic using the same ranking. Freeze a hash of the selection and source files before subsequent dates. No new candidate may replace it based on the final test.

All 2023–24 choices are for model selection. A final historical test with previously seen markets is still retrospective. Report the winning and losing periods. Never enable trading from these trials.
