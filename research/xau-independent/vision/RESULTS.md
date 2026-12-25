# R7 and R7.1 · Tickspire chart selection

**Research only. No promotion.** R6 matched 12 of 30 later drawings. The best strict count across the frozen comparison was 12/30. Only 17 drawings had a qualifying match in the displayed shortlist. Even perfect ranking within that list could reach only 56.7% on these examples. The original full pool contained 18 matching zones. A model restricted to four choices cannot recover a missing zone.

[Compare all 30 drawings](./zone-comparison.html) · [Zone data](./zone-attribution.csv) · [October trades](./october-replay.csv) · [Replay Trades 43–44](../../xau-trade-journal/43-44-review.html) · [Review the 52 earlier examples](./studies.html) · [Journal](../../xau-trade-journal/README.md) · [Training plan](./PLAN.md) · [Reproduction guide](./README.md) · [Correction](./CENTERED.md)

## Why 18 zones were missed

| First point of failure | Cases | Drawing IDs |
| --- | ---: | --- |
| Zone width | 8 | Z002, Z014, Z022, Z023, Z034, Z072, Z091, Z117 |
| Origin ranking | 4 | Z003, Z019, Z077, Z112 |
| Contact filter | 1 | Z036 |
| Shortlist | 1 | Z050 |
| Boundary ranking | 1 | Z060 |
| Missing origin | 3 | Z083, Z095, Z163 |

Only five misses could have been corrected by choosing another of the four displayed alternatives. A sixth was ranked fifth. For the other twelve, the right proposal never became eligible. In Z060 the model selected the right candle and narrowed the band to 5006.09–5012.05, giving 79.6% overlap. The correct width placed second. In Z117 the 15:50 base lacked a qualifying boundary, and the bot chose the 16:40 candle. The [interactive comparison](./zone-comparison.html) starts with these two custom cases.

## Same cases at each step

| Model | Raw strict | Gated strict | Change vs R6 | Source | Custom | Switched | Timed entry | False opens | Closed | Unknown | Oct net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R6 baseline | 12 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |
| R7 4B LoRA | 5 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |
| R7 2B student | 5 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |
| R7 numeric | 6 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |
| R7.1 4B corrected | 2 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |
| R7.1 2B corrected | 2 | 12/30 | 0.0 pp | 16 | 3/5 | 0 | 5/14 | 0/7 | 3 | 0 | 0.76R |

A strict match requires the same side, exact source candle and at least 90% price intersection over union. Raw strict counts direct token choices. N, invalid letters or a preference below 0.65 preserve the baseline in the gated column. Switched counts changes on the 30 screens. Percentage points compare the identical later sample against R6. The preference describes the shortlist. It has no profit calibration. The 14 eligible trades require the correct zone and signal clock and an accepted quote. The seven negative controls must stay closed.

The untuned frozen 4B and 2B token rows directly matched 5/30 and 5/30. The raw change for LoRA was 0.0 pp for 4B and 0.0 pp for 2B. Centering changed raw matches by -10.0 pp and -10.0 pp respectively. R6's separate 59/123 result used held-month folds. Its population differs from this comparison.

The four trained visual selectors deferred on all 30 screens. The numerical selector deferred on 28 and agreed with the existing selection on the other two. All five final scores came entirely from choices R6 already made. On the same 30 cases, the earlier R4 selector had 11/30, so the change from R4 to R6 was +3.3 pp. R7 added zero. Scores measure imitation of the reviewed zones.

## Data and execution

The 93 earlier reviews yielded 368 views by rotating options. Review answers for the later period and journal execution labels stayed local. Colab received normalized candle and candidate arrays, fitting labels and unlabeled test requests. The separate two-case update used the overlapping-band labels only. The 30 later reviews and the journal have been used in older iterations. They test transfer to R7. The eight October 1–12, 2026 files provided a separate historical check with 3,370,213 quote records. Their candle prefixes ran through the frozen baseline to prepare inference inputs. They precede many journal examples, so this is historical replay with no prospective return claim. No candidate sees a later candle. The replay retained R5c confirmation, R6 targets and stops, a 2R minimum and capped risk. New entries are allowed from 06:00 until just before 23:30 IST. The historical market replay applied a two-second delay. Journal checks kept the earlier R6 convention of verifying a fresh bid update and using the following quote. A previously unencountered input retains R6. The simulation records interruptions as unknown.

| Model | Journal cache misses | Market cache misses | Market changes | Winners | Drawdown |
| --- | ---: | ---: | ---: | ---: | ---: |
| R6 baseline | 5/25 | 0/54 | 0 | 1 | 1.03R |
| R7 4B LoRA | 5/25 | 0/54 | 0 | 1 | 1.03R |
| R7 2B student | 5/25 | 0/54 | 0 | 1 | 1.03R |
| R7 numeric | 5/25 | 1/55 | 3 | 1 | 1.03R |
| R7.1 4B corrected | 5/25 | 0/54 | 0 | 1 | 1.03R |
| R7.1 2B corrected | 5/25 | 0/54 | 0 | 1 | 1.03R |

Five journal requests occurred outside the recorded input set. The journal preparation ended at the test candle, while the replay continued through the confirmation window. The numeric replay also produced one uncached market request. A second local pass ran the portable selector on all 25 journal and 55 market requests. It changed one additional journal choice. The final journal decisions and October trade records stayed identical. The visual model checks retain R6 on missing states.

### October trade audit

All six policies produced the same three historical simulations. Repeated rows in the [per-model export](./october-replay.csv) refer to the same underlying trades. The initial simulated stop distance defines 1R. The observed bid or ask determines the exit price.

| Entry IST | Simulation | SL | TP | Result | Observed quote path |
| --- | --- | ---: | ---: | ---: | --- |
| 2026-10-06 10:53 | short 4122.56 | 4129.46 | 4103.53 | -1.028R | Ask reached the stop beyond the tested zone at 4129.65. Best observed move before the stop +1.27R. |
| 2026-10-07 16:47 | short 4119.1 | 4124.64 | 4103.53 | 2.816R | Ask reached the opposing zone at 4103.50. Worst observed excursion -0.97R. |
| 2026-10-12 06:17 | short 4206.15 | 4212.54 | 4187.39 | -1.025R | Ask reached the stop beyond the tested zone at 4212.70. Best observed move before the stop +0.17R. |

The first loss moved favorably by more than 1R before reversing. The other barely moved favorably. The winning short came close to its stop. These paths alone give little support for changing stops or entry timing.

### Additional historical stress on the portable student

These months have already been reviewed under R6. They add diagnostic coverage only. The local student executes directly on every eligible contested pool with enough history.

| Month | Sessions | Baseline R | Student R | Changed | Student closed | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-05 | 21 | -3.73 | -3.73 | 9 | 16 | 3 |
| 2026-06 | 22 | 0.08 | 0.08 | 15 | 24 | 1 |
| 2026-07 | 23 | -6.39 | -5.36 | 13 | 20 | 2 |

Across 66 previously studied days, the sum of rounded monthly returns changed from -10.04R to -9.01R. There were 37 selection changes. Only two altered realized outcomes. A single skipped losing short accounted for nearly the entire improvement. Both totals remained negative.

| Entry IST | Original | R6 result in R | Student result in R | Difference |
| --- | --- | ---: | ---: | --- |
| 2026-07-03 06:09 | short 4137.2 | -1.026 | -1.010 | SL 4142.17 → 4142.25 |
| 2026-07-07 12:49 | short 4129.19 | -1.008 | Skipped | No corresponding entry |

## Verification

| Model | Precision | GPU GiB | Adapter error | Rows | CPU disagreements | LoRA votes A/B/C/D/N | Corrected votes | 43 fit | 44 fit |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |
| 4B | bfloat16 | 8.93 | 0.0214 | 472 | 0 | 367 / 0 / 0 / 1 / 0 | 57 / 63 / 61 / 63 / 124 | 2/4 | 1/4 |
| 2B | bfloat16 | 4.34 | 0.0145 | 472 | 0 | 38 / 0 / 327 / 2 / 1 | 69 / 61 / 63 / 52 / 123 | 2/4 | 2/4 |

A T4 ran both pinned Qwen3.5 models in Colab. The saved adapters depend on the base checkpoints listed in the [reproduction guide](./README.md). The seven files matched their [Colab digests](./colab-sha256.txt). A low-rank update changed only the final language MLP projection. The cached implementation was compared against an actual forward pass on the first six examples. CPU verification recomputed the five logits from the saved activations and the exported matrices for all 472 rows. It did not rerun the full image encoder locally. The follow-up fitted a centered rank-five update on the answer rows and validated it independently on CPU and GPU. Replaying the saved answer weights on the CPU also reproduced every choice for both models. The numerical model took 0.046 ms median and 0.085 ms at p95 for a local ranking call over 4720 samples. This timing excludes feature collection, rendering, data transport and trade execution.

The auxiliary M5 price-direction score had Brier loss 0.2534 versus constant 0.2526. M1 had 0.2517 versus 0.2486. Lower is better. These proxy tasks are independent of the zone labels. Neither score controls trading. The M5 sample was balanced retrospectively, so its frequencies cannot estimate live prevalence.

## The two new examples

R6 offered zero contacts at the 08:50 recovery and 14:10 rejection. An isolated scan using 432 observed bars retained the prior Friday 22:50–23:00 demand base. The resulting 3644.28–3647.31 interval overlapped the original 3644.20–3647.15 by 92.28%. The drawing leaves the exact origin candle unconfirmed. Preserve the original zone across the undercut. Trade 44 could trigger below it on a closed minute above the rejection high. The specific reference is inferred from the chart. The reported trade has no independently verified fill time.

The first delayed bid of 3643.19 failed the 3643.27 reference. The next green close was 3643.48, and the delayed ask was 3643.87. That quote offered 2.68R under the original plan. Waiting for the rolling break instead left only 1.17R at the signal close. A later chart edit moved the target from 3654.39 to 3654.29.

The final two columns in the verification table are rehearsal counts over rotations of the same two examples after a separate fit. The two extra examples teach which zone to select. Neither an execution price nor the outcome is a label. The model does not learn a new trigger from this step. The numerical rehearsal used 12 journal scenarios with a sufficiently overlapping generated band out of 43 available positive scenarios. It ranked the overlapping zone first on both new examples after fitting. This is a training diagnostic. In contrast, each vision model changed its choice as the same four options rotated. Neither produced a stable match on either trade.

In a separate retrospective scan, the early trigger occurred 35 times. Within one hour, 11 reached the old band’s upper edge first, 17 revisited the rejection low first, and 7 remained unresolved. The additional delayed-quote screen excluded one ambiguous origin, nine without usable tape, four stale or late quotes, seven over risk and three under 2R. The remaining 11 isolated hypothetical entries had six stops and five unresolved paths at one hour. None reached its structural target within that period. Each event was tested separately. The original screen stopped before the fifth minute and included first-minute triggers as a diagnostic.

**Which events resemble Trade 44?** Remove the 13 first-minute signals because the journal normally reserves that bar as a reference. Among the remaining signals, 19 also cleared the previous M1 high, leaving just 3 that uniquely illustrate the alternative comparator. Across all signals after minute one, 9 passed the quote and risk checks. Of these, 5 hit their stop and 4 remained unresolved.

| M5 rejection IST | Fresh minute | First level reached | Quote screen |
| --- | ---: | --- | --- |
| 2025-05-12 12:15 | 2 | low first | no usable tape |
| 2026-07-01 07:10 | 2 | low first | stop |
| 2026-09-01 08:15 | 3 | upper edge first | over risk |

In a separate retry check, 3 of the four rejected prices never produced another qualifying close by minute five. The other close failed quote validation again. The observation in Trade 44 warrants retaining that scenario for study. Evidence for automatic entry remains insufficient.

## Next experiment

Expand and label the candidate generator first. Include previously broken zones and bases from earlier sessions, recording why each stays valid or expires. Record which alternatives the trader rejected and which high or low the confirming candle had to clear. Keep the two signals separate, require fresh quote validation and compare with frozen R6 on genuinely future paper days. Leave the installed bot unchanged.
