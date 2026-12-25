# R9 final decision · Keep Tickspire unchanged

R9 prevented a repeat short on a stopped supply zone. It improved aggregate drawing matches by three and missed two more of the later drawings. It also matched one fewer journal entry. Both independent market checks lost money. The evidence does not support deploying R9 or spending more on training.

[Inspect your drawings and the selected candles](./review.html) · [Replay 43 simulated trades](./replay.html) · [All 24 comparisons](./metrics.csv) · [Reproduction guide](./README.md)

## Candle and width selection

A drawing matches when the direction and original five-minute candle agree and the intersection of the price intervals covers at least 90% of their union. The later 30 are included in the 123. They use different fitting exclusions. These are historical review checks that earlier rounds have seen.

| Measure | R8 | R9 | Difference |
| --- | ---: | ---: | ---: |
| Correct original candle and side across monthly folds | 69/123 | 73/123 | +3.25 pp |
| Same candle and at least 90% overlap | 59/123 | 62/123 | +2.44 pp |
| Custom matches | 13/29 | 13/29 | 0 pp |
| Correct candle and side on the later 30 | 16/30 | 15/30 | −3.33 pp |
| Strict matches on the later 30 | 12/30 | 10/30 | −6.67 pp |
| Later custom matches | 3/5 | 2/5 | −20 pp |
| Journal sources | 11/14 | 8/14 | −21.43 pp |
| Journal zones including contact type | 7/14 | 6/14 | −7.14 pp |
| Matched journal entry and minute | 5/14 | 4/14 | −7.14 pp |
| Journal targets within 0.50 with the right source | 4/14 | 2/14 | −14.29 pp |
| Opened on a negative control | 0/7 | 0/7 | 0 pp |

R9 made 14 candle changes and two width-only changes across the monthly folds. It gained Z001, Z047, Z068, Z090, Z112 and Z200. It lost Z053, Z079 and Z099. The width-only change on Z001 recovered the full candle. On Z152 it widened an already incorrect source and overlap fell from 72% to 41%.

The later fit made eight candle changes and zero width-only changes. Its only recovery was Z112. It replaced the 10:45 wick with your 10:30 wick, improving overlap from 11.7% to 100%. It lost Z046, Z079 and Z099.

### Why the remaining 20 missed

* **15 source misses.** The learned score ranked your candle below a competitor in 12 cases, two sources were absent from the comparison list and one top-ranked source failed the override conditions. Z046 illustrates the risk. R8 already had 90.1% overlap. The new winner beat R8 by 1.274 score units, while the top two choices were only 0.006 apart. Your candle ranked fifth. On Z079 and Z099 it ranked fourth, even though the width model would have picked the correct band at that source. A simple tie rule would leave both mistakes in place.
* **Five width misses at the right source.** Z002 and Z014 ranked your full candles first. The gains of 0.893 and 0.860 were below the 1.5 override threshold. Z022's matching widths would all fail the five-minute closing-price check. Z060 ranked a different width above yours. Z036 recovered your 12:10 source but none of its three proposals matched the manual 5374.28–5378.93 band. Its chosen ceiling of 5383.00 left just 53.3% overlap.
* **Journal trade 35.** R9 switched from the 19:50 supply at 4127.90–4130.59 to the 10:05 candle at 4128.37–4132.50. Its proposed risk reached $50.40. The engine correctly waited under the $50 limit and missed the taught entry. Relaxing the risk cap would leave the wrong origin in place.

[Per-chart error analysis](./diagnosis.csv) · [Zone edges and changes](./zone-attribution.csv) · [Journal record](./journal.csv)

## Market replays

The figures below use closed paper trades. W is wins and U is unresolved exits. R divides each realized result by its initial dollar risk. The change column subtracts the displayed R totals. Changes in position eligibility can make the higher-spread sample smaller. Same dates and stress cases must not be pooled.

| Sample | R8 closed / W / U | R9 closed / W / U | R8 | R9 | Change | Drawdown R8 → R9 | USD R8 → R9 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Q4 2024 bid/ask | 13 / 1 / 0 | 10 / 1 / 0 | −10.24R | −7.22R | +3.02R | 10.24 → 7.22R | −313.99 → −232.64 |
| Same ticks, ask +0.10 | 8 / 0 / 0 | 6 / 0 / 0 | −8.15R | −6.17R | +1.98R | 8.15 → 6.17R | −263.11 → −196.51 |
| Q4 2009 M1, assumed 0.20 spread | 11 / 1 / 3 | 12 / 1 / 5 | −7.85R | −8.85R | −1.00R | 9.00 → 10.00R | −120.42 → −151.32 |
| Same minutes, assumed 0.30 spread | 9 / 1 / 3 | 11 / 1 / 5 | −5.93R | −7.93R | −2.00R | 7.00 → 9.00R | −83.46 → −143.46 |
| Prior 16 MT5 days | 11 / 2 / 0 | 9 / 2 / 0 | +0.48R | +1.03R | +0.55R | 5.06 → 3.08R | −6.66 → +20.40 |
| Prior 66 MT5 days | 57 / 11 / 4 | 52 / 12 / 4 | −12.58R | −4.45R | +8.13R | 15.36 → 13.82R | −458.22 → −151.20 |

The [2024 tick archive](https://huggingface.co/datasets/Arpanbh/xauusd-ticks) supplied 16,581,786 previously unplayed quote updates. Minute histories from these dates had been studied before. The [2009 minute archive](https://huggingface.co/datasets/Adhitiad/xauusd-2009-2026) supplied a disjoint period of 87,946 bid candles. It cannot verify real fills or spreads. Neither test is prospective.

Both models caught the Nov 18 winner in the tick replay. R9 avoided two losing Oct 3 longs and a Nov 19 short. It still lost nine of ten trades. Using the executable side on every quote between entry and exit, eight of those losses advanced less than 0.30R in favor and three never reached positive territory. Even the strongest of the nine only reached 0.8743R. Moving targets closer while preserving 2R would not rescue these entries.

### Separate effects of the guard and ranking

| Base conditions | R8 | R8 with guard only | New ranking only | Full R9 |
| --- | ---: | ---: | ---: | ---: |
| 2024 quotes | −10.24R | −10.24R | −7.22R | −7.22R |
| 2009 minute bars | −7.85R | −7.85R | −8.85R | −8.85R |
| Prior 16 days | +0.48R | +1.48R | −1.15R | +1.03R |
| Prior 66 days | −12.58R | −6.06R | −8.07R | −4.45R |

The guard-only result on the 16 days has one unresolved exit. On Nov 12, 2026, the 06:02 short from 3981.22–3985.99 stopped at 06:06 IST. R8 sold the same zone at 06:16 and lost another 1R. R9 blocked the original 04:50 source and an overlapping 04:40 source. The [Nov 12 repeat button](./replay.html) loads the R8 trade. Across both new feeds the guard alone changed no base-case totals. A blocked five-minute signal can be a setup that would never have reached a fill.

All 473 simulated records across the 24 runs passed the clock, cap, 2R and ledger checks. The comparisons include overlapping trades, stress scenarios and controls. The 473 records are not independent observations. R9 remains an offline research candidate. No active paper model was changed.

[All trades](./trades.csv) · [Blocked tests and overrides](./decisions.csv) · [R8 record](../structure8/RESULTS.md)
