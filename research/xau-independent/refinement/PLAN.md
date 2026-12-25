# Boundary review experiment 1

Freeze the latest 100 confirmed proposal records separately. Leave the other 140 examples unlabelled. The 78 existing journal views are comparison cases, including multiple views of the same trades. Their original annotations remain intact.

## Evaluation

- Refit without each review month and report only held-out predictions for those 100 cases. Also train using 2025 only and evaluate January–April 2026. These cases were examined during development. They are cross-validation, not untouched market evidence.
- Compare original suggestions, always taking the whole proposed candle, a literal 60% wick-to-body heuristic and the fitted selector. A match requires the same source, the same side and at least 90% intersection over union in price. Evaluate top choice separately from whether an alternative could cover it.
- Form candidates from a confirmed pivot, previous base and two closed subsequent M5 bars. Hide later candles. Learn the preferred origin, then choose an interval using candle size relative to local movement, its wick, departure and neighbouring extremes. Keep the original pivot for comparison. Never feed notes, case identifiers, dates, absolute price, outcomes or the original proposed width to a model.
- Treat Take and Skip as intent only, omit Undecided from that fit, and use intent as a research diagnostic. Keep the existing session, M1 break, quote, target, risk and trade-count checks in the paper scanner. No new intent score may authorize a trade.
- Evaluate scanner variants with the previous per-journal group exclusions, then use the same quote regression and paired-minute stress protocols as the independent experiment. Preserve that baseline and report regressions. Do not promote based on re-used windows or annotation scores.
- Keep confirmed and pending reviews separate. Suggested edits never become labels without a human decision. Save all corrected boundaries and notes through the existing revisioned store.
