# XAUUSD · What changed in the paper scanner

[Trading journal](../xau-trade-journal/README.md) · [Reviewed notebook](https://colab.research.google.com/drive/1vn7IKArOEdfKeJN-LxGZlX_nZvBDhQBk) · [Local notebook](./XAU-zone-coach-reviewed.ipynb) · [Replay ledger](./trades.csv) · [Plan](./PLAN.md)

**Decision for the desktop build** — The revised 5m and 1m checks control simulated entries. The Colab model scores the same decisions locally and explains which reviewed case looks similar. It remains advisory because validation and the independent date comparison did not justify giving it control. The live paper journal stays separate from this research. Everything below uses simulated positions and times in IST.

In Tickspire, open **Zone bot → Learning**. Expand **October replay** and select a time to see the band, both clocks, the old entry, stop, target and the lesson. **Scanner** explains skips. **Journal** preserves each new paper position's plan, score, result, favorable or adverse excursion and weight update. The local outcome count can be zero immediately after installing a trained model.

## Seven decisions

The four October screenshots cover three dates. Two show the same chart. The original seven simulated trades lost $102.00 in total at a two-second quote delay. The updated scanner removed four losses and kept two losses and one winner, finishing at **+$6.48 or +0.19R**. These cases informed the changes. They demonstrate what changed and cannot establish future performance.

| Original 1m confirmation | Source band | Original paper result | Updated action and reason |
|---|---|---:|---|
| [13 Oct 08:13 · short](../xau-trade-journal/october-audit/trade-01.png) | 4174.99–4175.86 | −$27.66 | **Wait.** The candle gave back only 23% of its range. A valid minute 3 break could not repair that weak reaction. |
| [13 Oct 08:42 · short](../xau-trade-journal/october-audit/trade-02.png) | 4179.39–4180.09 | −$26.28 | **Skip.** At 08:35 demand at 4170.57–4171.90 became visible. The nearer target cut room to 1.665R at 4178.71 with SL 4182.80. The old TP of 4167.66 ignored it. |
| [13 Oct 09:42 · short](../xau-trade-journal/october-audit/trade-03.png) | 4186.49–4188.11 | −$25.26 | **Cancel.** Minute 2 closed at 4188.04, a cent below 4188.05. By the fill check the bid was back at 4188.18 above the zone. A post-break return also has to cover the current spread. |
| [20 Oct 13:39 · long](../xau-trade-journal/october-audit/trade-04.png) | 4118.75–4119.65 | −$33.06 | **Keep as a loss.** 97% recovery and a minute 9 break qualified. Local highs at 4126.25 and 4126.85 stood in the way but had yet to qualify as active supply. Best move was 0.89R. |
| [21 Oct 16:36 · short](../xau-trade-journal/october-audit/trade-05.png) | 4127.91–4129.39 | −$27.06 | **Keep as a losing retest.** The later push stopped at 4129.24, below the Tokyo high. Minute 11 was allowed. Calling this a Tokyo sweep would overstate the evidence. |
| [21 Oct 16:59 · short](../xau-trade-journal/october-audit/trade-06.png) | 4131.17–4131.64 | −$29.28 | **Wait.** This new band faced the same advance. Recovery was only 41% after the sweep, despite a valid minute 4 break. |
| [21 Oct 18:21 · long](../xau-trade-journal/october-audit/trade-07.png) | 4125.17–4127.24 | +$66.60 | **Keep.** The sweep returned through demand, and minute 11 gave a clean break. The target existed before the entry. |

### How to mark the long

[![October 21 demand sweep with the original 5m zone and the qualifying 1m candle](../xau-trade-journal/october-audit/trade-07.png)](../xau-trade-journal/october-audit/trade-07.png)

1. Draw demand from the **16:35 low at 4125.17** to the **16:40 defended body at 4127.24**. Keep that box fixed when the 18:05 candle dips to 4124.29 and closes at 4127.64.
2. The 5m candle finishes at 18:10. Exclude its internal minutes. Use 18:10–18:11 as the reference. Keep moving the comparison forward until a green minute closes above the previous high.
3. At 18:21, fresh minute **11** closes at **4126.39 > 4126.15**. With the modeled two-second delay, ask **4127.20**, SL **4122.29** and TP **4138.28** yield 2.26R. The stop clears the sweep by 2.00. The target comes from 17:10 supply.
4. Bid reaches 4138.30 at 18:36:23. The previous losing short also waited eleven minutes. Changing the allowed count after seeing one loss would discard this winner.

[The 18:57 short that looks good after the fact](../xau-trade-journal/october-audit/alternative.png) tested 4140.42–4141.76. A bid of 4137.29 with SL 4143.76 had only 1.55R to the active demand edge at 4127.24. A deeper 4124.29 target offered 2.009R at two seconds and 1.968R at one second. **Skip under the active policy.** No credit for that hypothetical win. See [other rejected ideas](../xau-trade-journal/october-audit/README.md#which-skipped-trades-matter).

## Six chart tests

These are the earlier hand-selected trades [37 through 42](../xau-trade-journal/chart-test/README.md). In each isolated replay the detector saw the source candle. The chart's known reaction time defines the test window. The bot receives no expected prices or side. The narrow band matched four of six exactly. In the other two cases it now identifies the wider body cluster as an additional comparison. **None of the six became a paper entry.**

| Chart | Earlier band | What the scanner actually did |
|---|---|---|
| [37 · Tokyo supply](../xau-trade-journal/chart-test/01-short.png) | 4130.94–4134.02 | Exact band. Green reaction closed below supply, with 20.8% recovery from its high. Watch only. Journal minute 4. |
| [38 · New York demand](../xau-trade-journal/chart-test/02-long.png) | 4053.76–4054.63 | Exact narrow box. Higher low by 0.02, 37.5% recovery. Watch only. Journal minute 7. The [Monday comparison](../xau-trade-journal/chart-test/02B-long.png) was also outside hours and above budget. |
| [39 · London demand](../xau-trade-journal/chart-test/03-long.png) | 3900.82–3902.63 | Trading edge 3901.27. The recovered base identified the 16:00 open at 3902.63 by 16:20. Minute 2 matched. Active supply at 3907.07 offered 0.983R. |
| [40 · Tokyo supply](../xau-trade-journal/chart-test/04-short.png) | 3912.46–3914.96 | Trading edge 3913.87. A second pivot confirmed the wider edge at 3912.46 by 07:15. Minute 4 matched. Demand at 3901.07 offered 1.772R. |
| [41 · New York demand](../xau-trade-journal/chart-test/05-long.png) | 3898.48–3900.40 | Exact band and minute 9. Active supply at 3905.88 offered 0.852R. |
| [42 · New York supply](../xau-trade-journal/chart-test/06-short.png) | 4031.99–4037.66 | Exact wide wick. Inside close with just 13.6% recovery. Watch only. Journal minute 3. |

The extended objectives in these examples were selected by hand. The nearest active swing can be much closer. The remaining research question is how to distinguish a minor obstacle from a structural objective **before** seeing the path. The wider bands were developed using 39 and 40. They appear as review notes, never as enlarged executable zones or a reason to move a target farther away.

## December follow-up

[Recorded decisions and reasons](./review.json) cover 78,003 sampled quotes from 17 Dec 10:54 through 19 Dec 02:29. There were 25 gaps over 30 seconds and 630 eligible minutes. All three verified positions lost, **−3.01R and −$98.16**. The fourth was interrupted. This short sample stays out of both the supervised training set and the app's live ledger.

| Confirmation | Zone and side | What happened |
|---|---|---|
| 17 Dec 13:49 | 3672.48–3672.52 long | The very thin band was followed by a gap in quotes. Exclude from learning and all win/loss totals. |
| 17 Dec 18:09 | 3685.75–3686.80 short | Third visit and 51% recovery. Reached +1.09R before the ask stopped it at 3688.80. Loss $21.60. |
| 17 Dec 19:28 | 3672.20–3673.49 long | A 68% sweep recovery still stalled at +0.16R. Loss $34.68. The model flagged only this one of the three losses. |
| 18 Dec 14:42 | 3652.89–3656.35 long | Demand was about 32 hours old. The candle closed inside and the minute broke by only 0.04. Best move +0.17R. Loss $41.88. |

Using the Colab scores as a filter in this sample left two verified losses worth $63.48 and one interruption. Third visits, older bands and small breaks relative to spread merit further measurement. These few observations do not justify universal exclusions.

## What runs locally

- **5m structure** uses five consecutive closed bid minutes regardless of the visible chart. A pivot needs two later closed 5m bars. The source wick and defended body or cluster form the original band. A separate departure precedes a return. A touch differs from a strict sweep. Tick counts are relative feed activity. Missing counts are neutral.
- **Rejection quality** is symmetric for either color. In this build a candidate must recover at least half the 5m range from the tested extreme and show a rejecting wick of at least 27% or a directional body of at least 40%. A break through a band needs separate reversal evidence. A zero-width line cannot arm an entry. These are engineering choices, including making the existing strong classification mandatory.
- **Ranking** uses the local bounded weights to choose among eligible overlapping zones. Range and activity adapt with completed minutes. Verified paper exits update the weights by at most 0.06 each, bounded within 0.8 of their starting values. A gap or restart cancels unfilled work and excludes interrupted positions from training. Confidence ranks setups and is not calibrated as a probability.
- **1m timing** uses the first fresh minute as reference only. From minute 2, a long needs a green close strictly above the previous high. A short needs a red close strictly below the previous low. Every failed attempt rolls the reference forward. There is no arbitrary five-minute deadline. Target contact before entry, a subsequent 5m close through the far edge, lost data or the entry cutoff can cancel a plan.
- **Revalidation** includes new opposing pivots at the reaction close, subsequent 5m closes and the execution check. An updated target can only come closer. A fresh bid must still hold the far edge. If a post-break reversal closed outside, the bid recovery must also cover a spread. That last condition is a conservative implementation choice. The first distinct quote after proof of the close is eligible, with a one-minute limit on the confirmed quote request.
- **Paper limits** use 06:00 inclusive to 23:30 exclusive, one open position, four entries per IST day, 0.06 lots, a 100-unit contract, planned risk up to $50 and at least 2R. The simulated stop is 2.00 beyond the farther zone edge or adverse extreme. Exits continue outside entry hours. Longs enter on ask and exit on bid. Shorts enter on bid and exit on ask. Observed gaps can exceed planned loss. Fees, financing and additional slippage are excluded.

## What the GPU learned

The [case index](./case-index.json) covers 42 numbered examples, timing alternatives and seven October decisions across 78 records. Includes 74 reconstructed confirmation clocks. Cases 01–03 stay as context because their timing differs. The 38 distinct journal source images were indexed locally. Purple marks were cross-checked for 16 annotated bands. Source times and price geometry come from the journal and matched MT5 bars. **The model uses numerical chart features.** It does not read screenshot pixels directly. Raw images, account identifiers, the database and future profit drawings were kept out of Colab.

The [dataset](./training-set.json) uses 97,501,255 archived quote rows over 261 broker dates from 27 May 2025 through 29 May 2026. Historical training used 12,749 directional zone examples and 239 verified simulated entries. June and July 2026 provided 45 validation days, 2,169 zone examples and 58 entries. Fewer than 60 validation trades make the entry estimates uncertain.

- The **35-input zone model** uses range-normalized candle shape, origin, width, depth, approach, wick, activity, time of day and the preceding candles. It learns which side got 1.5 times the prior median 5m range away from the close first within 60 minutes. Unresolved races and interrupted labels are excluded. This is a training label only.
- The **19-input entry model** adds the previous-minute break, close location, elapsed minutes, relative spread, recovery, risk, available reward, prior tests and session evidence. Only verified outcomes from executable paper trades supply outcome labels.
- The historical weights and normalizers are frozen before using the later journal. A separate reviewed copy also uses 47 directional chart labels and three verified October entry outcomes. A positive chart label can describe a useful reaction even if its quote is outside hours or exceeds the risk cap. Such a chart cannot override the entry checks.

The reviewed [Colab run](https://colab.research.google.com/drive/1vn7IKArOEdfKeJN-LxGZlX_nZvBDhQBk) used an NVIDIA L4 with PyTorch 2.14.1+cu130. G4 was unavailable at the initial connection. Both training runtimes were released. The corrected export has dataset prefix **7120b97686ee**. The maximum absolute difference between the Colab and local scores across 16 checks was under 0.00000004.

A second pass caught a labeling error in [Trade 36](../xau-trade-journal/README.md#trade-36--buying-the-new-base). The **00:10** low of 4104.45 missed 4100.36–4104.10 and supplied the negative example. The 00:40 retest reached 4101.30 and is now unlabelled. The separate 00:15 reaction remains the primary chart example. All three are outside the permitted entry window. The [first run](./initial-run/training-set.json) is retained for traceability. The corrected run changed only one numerical chart example. Both historical weight sets and the entire entry model matched the first run.

| Historical checkpoint | Validation log loss | Constant from fit set | Selected epoch |
|---|---:|---:|---:|
| 5m zone | 0.69642 | 0.69282 | 8 |
| 1m entry | 0.61709 | 0.61044 | 4 |

Lower log loss is better. Both estimates trailed their constant baseline. Fitting the reviewed copy improved the loss on the reviewed examples themselves. That is training fit. It provides no independent evidence that the reviewed copy generalizes.

## Separate dates and speed

[Full comparison](./comparison.json) · [Trades](./trades.csv) · [Scanner service check](./review.json)

The chronological replay uses 21,660,325 quotes over 43 dates from 3 August through 30 September 2026. Those dates were excluded from fitting and validation. Later October observations informed the rule changes. The reviewed model also learned from October–December charts, so its earlier-date comparison is retrospective. The rules and experiments need future evidence. No performance guarantee follows from these selected periods.

| Quote delay | Decision method | Wins / verified | Interrupted | Net R | USD | Peak to trough in R |
|---|---|---:|---:|---:|---:|---:|
| 2 s | Original | 23 / 111 | 2 | −25.03 | −1,092.54 | 30.58 |
| 2 s | Revised, advisory on or off | 15 / 45 | 2 | +12.13 | +201.66 | 6.25 |
| 2 s | Historical model controls selection | 9 / 40 | 1 | −3.42 | −377.04 | 6.70 |
| 2 s | Reviewed model controls selection | 7 / 29 | 1 | −1.32 | −234.42 | 7.35 |
| 100 ms | Original | 25 / 113 | 2 | −20.11 | −996.42 | 25.84 |
| 100 ms | Revised, advisory on or off | 14 / 52 | 3 | +0.57 | −210.30 | 9.30 |
| 100 ms | Historical model controls selection | 9 / 41 | 1 | −5.39 | −455.52 | 8.98 |
| 100 ms | Reviewed model controls selection | 8 / 33 | 1 | −3.37 | −277.68 | 9.01 |

One R is each position's own planned risk. At a fixed lot size, risk in dollars varies. This is why the faster run can be positive in R and negative in dollars. The experimental selection ranks zones using the model and drops entries below the historical validation score's 30th percentile. The desktop uses advisory scoring. Replay verified identical trade IDs, entry and exit times and profit with advisory scoring enabled or disabled.

**What speed changed.** The 100 ms and two-second runs shared 40 verified positions, each with 12 wins, and two interrupted positions. On the shared trades the totals were −$12.48 and +$3.60. The 12 additional verified fast trades lost $197.82. The five distinct slow trades made $198.06. Most of the difference came from which entries were eligible. Quotes change the spread, risk, 2R test and subsequent available slots.

| Minimum lag in the replay | 100 ms | 250 ms | 500 ms | 1 s | 2 s | 4 s |
|---|---:|---:|---:|---:|---:|---:|
| Verified positions | 52 | 52 | 49 | 51 | 45 | 52 |
| Revised net R | +0.57 | −2.76 | +6.44 | +4.55 | +12.13 | +5.94 |
| Revised USD | −210.30 | −323.34 | +38.04 | −85.86 | +201.66 | −11.22 |

No artificial delay was selected from this sweep. The service listens for new quotes and retries a due 1m read at most once per 100 ms, retaining the regular poll. A newer minute must prove the close. A different tick must fill the confirmed order.

| Shared October signal | Polling service | Updated service |
|---|---:|---:|
| 20 Oct 13:39 | 1,002 ms | 191 ms |
| 21 Oct 16:36 | 1,054 ms | 655 ms |
| 21 Oct 18:21 | 1,040 ms | 145 ms |

Median confirmation-to-fill time fell from 1,040 to 191 ms in these **three** shared examples. This virtual clock gives the service the first bid of a new row immediately. Actual bridge, network and chart rendering delays can differ. The service simulation went from −$99.00 to +$9.24. The fixed 100 ms screenshot replay went from −$100.68 to +$8.88. Both differ from the two-second chart review because their quotes differ.

## Reproducing the work

Run from the project root with Node and project dependencies installed. The prepared notebook already includes the numerical dataset. The larger replay scripts require the existing local XAUUSD quote cache and read-only MT5 archive.

1. Run `node research/xau-coach/check.mjs` to check the installed weights, journal index, hashes, data and exported scores.
2. Run `node research/xau-trade-journal/october-audit/audit.mjs` to compare the original engine with its frozen October snapshot.
3. Run `node research/xau-coach/compare.mjs` for the latency and selection comparisons and `node research/xau-coach/review.mjs` for the actual scanner simulation, chart anchors and sampled December quotes. Simulated ledgers are local. The historical scripts never write to the app journal.
4. To rebuild the training data, run `node research/xau-coach/prepare.mjs`, then `node research/xau-coach/notebook.mjs`. This refreshes the research files and leaves the installed model alone.
5. For an intentional model replacement, run the new notebook in Colab and save the JSON outside the app folder. Use `node research/xau-coach/check.mjs "path/to/xau-coach-reviewed.json" --install` to validate it and copy the model and matching library. Confirm that the data, labels and comparisons still apply before using a different version. Restart the app to load new files.
6. Run `npm test`, `npm run build` and, with the desktop closed, `npm run desktop:build`. The replay-only experiment cannot be activated through the app UI.
