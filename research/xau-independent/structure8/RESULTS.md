# R8 decision · Keep the active paper bot unchanged

R8 found more of the reviewed zones in its expanded candidate pool. The final selector still chose 12 of the same 30 later drawings. It recovered one additional journal zone. It did not improve the number of entries that matched the journal clock. The fixed-size result on the new 16-day replay was unchanged, and both broader checks weakened.

[Compare the drawings and ranked alternatives](./review.html) · [Drawing scores](./zone-attribution.csv) · [Journal decisions](./journal.csv) · [Replay ledger](./trades.csv) · [Run guide](./README.md)

## Where selection improved

| Measure | Earlier result | R8 | Difference |
| --- | ---: | ---: | ---: |
| Later drawings with a qualifying proposal in the full pool | 18/30 | 26/30 | +26.7 pp |
| Final choice of the exact candle and side | 16/30 | 16/30 | 0 pp |
| Final choice also reaching 90% price overlap | 12/30 | 12/30 | 0 pp |
| Custom drawings matched on that test | 3/5 | 3/5 | 0 pp |
| Eligible journal sources | 10/14 | 11/14 | +7.1 pp |
| Eligible journal zones including contact type | 6/14 | 7/14 | +7.1 pp |
| Same zone, M1 decision clock and valid quote | 5/14 | 5/14 | 0 pp |
| Matched journal target, within 0.50 | 4/14 | 4/14 | 0 pp |
| Incorrect opens on negative controls | 0/7 | 0/7 | 0 pp |

The R7 vision shortlist exposed 17 of the 30 drawings. Its complete upstream pool contained 18. R8 independently generated the right candle for 28 and a qualifying price interval for 26. Including the retained R7 choice would cover 27 because it supplies Z055. Only 12 were selected. The measure uses price intersection divided by union, with an exact timestamp and side. These 30 drawings were held out of the R8 forward fits. Prior rounds studied them, so they are a fixed comparison set.

The independent selector by itself scored 10/30. It recovered Z002, Z003, Z014 and Z050, and lost Z039, Z046, Z055, Z079, Z099 and Z189. Its custom score was 0/5. The combined selector preserved all 30 prior choices, including the mistakes. With the combined weights held fixed and the earlier selector's preference removed, the same four recoveries appear. This diagnostic was run after scoring.

| What happened on the 18 misses | Count | Cases |
| --- | ---: | --- |
| Right candle and a qualifying width were available, but another candle won | 11 | Z003, Z019, Z023, Z050, Z072, Z077, Z083, Z091, Z095, Z112, Z117 |
| Correct candle, wrong width | 4 | Z002, Z014, Z022, Z060 |
| Source absent at the retest | 2 | Z034, Z163 |
| Source present without a qualifying width | 1 | Z036 |

For Z003 the selected box overlapped the drawing by about 98% but began five candles away. It fails the exact-candle test. For Z002 and Z014 the source was correct and the required interval ranked second. The viewer shows each candle's rank before and after the prior and the rank of the qualifying boundary on that candle. The proposal overlay uses the answer only after scoring.

### Broader review and training

The 123-case monthly comparison uses the frozen R6 reference. R7 had no directly comparable 123-case result. R8 proposed matching zones on 113/123 versus 92/123 (+17.1 pp), including 27/29 custom zones versus 18/29. Final exact origins stayed at 69/123 and strict matches at 59/123. R8 gained Z042 and lost Z046. Custom matches slipped from 14/29 to 13/29 (−3.4 pp). The independent model scored 70/123 sources, 44/123 strict and 0/29 custom. The monthly comparison reuses the 30 later cases. Never add those sets together.

On development data only, the expanded search improved independent availability from 79/93 to 87/93. Development selection improved from 45/93 for the earlier selector to 47/93 combined, including 10 custom cases each. A first combined trial before adding the new edges and preserving strong prior geometry scored 41/93 with only two custom matches. These are development figures. The 2025 monthly reference can incorporate earlier models fitted on other months including 2026. That limits any chronological interpretation of prior selection or tuning. R8's own forward weights exclude all 2026 review labels. All fits exclude alternative accepted origins from negative supervision.

## Journal and held bases

* The extra correct zone was Trade 33 on Nov 13. R8 chose 12:30 IST and 3900.62–3905.82 instead of the 11:25 wick at 3904.34–3905.81. Its target at 3889.78 offered 1.899R at the checked quote and triggered a skip. The minimum stayed at 2R. Across eligible cases, paper opens went from eight to seven. The same five journal clocks matched.
* Replaying M1 bars through the Dec 21 08:50 test for Trade 43 recovered the Dec 18 22:50 defended base at 3644.28–3647.31. Its price overlap with the manual zone was 92.28%. R7 produced no M5 selection there. The prior R7 research overlay already found that range separately. The exact manual source and execution time remain unverified.
* Trade 44 kept that original zone as read-only context after price broke lower. The 14:10 M5 rejection high was 3643.27. The fourth following minute closed at 3643.29 at 14:19, still below the old floor. It did not clear the immediately preceding minute's high. The comparator is inferred, and this remains a study signal. Neither of the two examples counts as a verified paper fill. [Inspect the original examples](../../xau-trade-journal/43-44-review.html).

## Price replay

R is the realized result divided by that simulated trade's starting risk. Totals sum closed trades only. W denotes wins and U denotes unresolved positions. The 0.10 stress increases the ask and can change the set of valid fills. It can also change whether future setups are eligible.

| Window | R7 closed / W / U | R8 closed / W / U | R7 net | R8 net | Change | R7 → R8 max drawdown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| New MT5 comparison, 16 days | 11 / 2 / 0 | 11 / 2 / 0 | −2.00R | +0.48R | +2.48R | 5.13 → 5.06R |
| Same days, +0.10 ask | 9 / 1 / 1 | 10 / 2 / 0 | −4.10R | +1.16R | +5.26R | 8.14 → 5.04R |
| August independent feed | 9 / 1 / 0 | 10 / 1 / 0 | −5.05R | −6.05R | −1.00R | 6.00 → 7.00R |
| August, +0.10 ask | 10 / 1 / 0 | 11 / 1 / 0 | −6.18R | −7.18R | −1.00R | 6.18 → 7.18R |
| Previous October benchmark, 8 days | 3 / 1 / 0 | 3 / 2 / 0 | +0.76R | +3.90R | +3.14R | 1.03 → 1.03R |
| May–July regression, 66 days | 60 / 13 / 6 | 57 / 11 / 4 | −9.01R | −12.58R | −3.57R | 11.64 → 15.36R |

On 6,890,733 new quote records the two policies produced identical entry times, prices, take-profits and individual dollar results. Both won 2/11 (18.2%) and both lost $6.66 at 0.06 lots. A single Oct 22 13:59 short explains all of the change in R. R8 chose the 13:30 wick at 4087.82–4092.39 over the 12:55 full candle at 4092.96–4097.81. The stop moved from 4098.93 to 4095.19 and starting risk from $49.38 to $26.94. The same $147.18 win was worth 5.46R versus 2.98R. Removing that one trade leaves identical losses in aggregate. The stressed result includes an unresolved R7 position and cannot establish robustness.

Two shorts at 06:02 and 06:16 on Nov 12 lost on the same 04:50 base after the first stop. Both policies repeated that exposure. Both winning trades scored below 19/100 and the highest score, 32.77, lost. The score is uncalibrated on this sample. In the secondary feed, the Aug 6 11:20 short added one loss. On May–July data, four of the five R8 fills directly tied to a changed selection lost. Other changes can happen indirectly when an earlier decision blocks or delays a later entry.

**Scope.** Broker-date blocks in 2026 were Oct 14–16 and 19, Oct 22–23 and 26–28, Oct 30, Nov 4–5, 12, 16, 18 and 25. The eight blocks start flat after exclusions. The dates were reserved before scoring and excluded the earlier October benchmark, known chart examples and journal dates. Historical M5 data were scanned in prior work. This is fresh paired tick replay for R8 and R7. It cannot establish prospective performance. The August [bid/ask archive](https://github.com/3650326613-png/dukascopy_xauusd_1m_data/tree/1d8e4c008fe177be455f6de05f5057ebdde901ae) is a separate feed covering dates studied on MT5. Of 24,115 paired minutes, 19,437 remained after removing 4,678 unchanged flat rows. One unpaired ask row was omitted. The data end on Aug 20 UTC. Entry uses the next open for this feed and a two-second minimum quote delay for MT5. Gaps and ambiguous exits stay unresolved.

Every replay row passed the inherited time, direction, closed-bar, initial risk, quote timing, four-entry daily limit and minimum 2R checks. These checks cannot prove future profitability.

**Next experiment.** Train a decision about when to override the incumbent using competing candles with similar price ranges and explicit width preferences. Keep the first source clock and evaluate its edges separately. Compare the new override rule with an unchanged control on newly collected paper days. Test a fresh-departure requirement after a stopped zone separately. Do not raise the confidence threshold or fit to the 16 days based on these outcomes.
