# Tickspire XAUUSD · L4 training and replay

**Decision — keep the paper scanner unchanged.** The specialist can reproduce the stored reference bands but still confuses nearby pivots, vetoes good examples and overreaches on targets. The 99% setup agreement goal is unmet. None of the research variants has authority to submit orders or update paper weights.

In **Zone bot → Training replay**, select the specialist and an example. **Before** hides the return and later candles. **5m** marks the return. **1m** shows the fresh confirmation sequence. Purple shows the reference. Blue shows the model band at the source or the one it chose. Switch to **Without templates** to check how much the stored drawing helped. All times are IST. The research replay has no route to open a paper position.

[Plan](PLAN.md) · [All 78 journal rows](journal-review.csv) · [October fills and unresolved outcomes](october-simulation.csv) · [Full metrics](validation.json) · [Frozen inputs and code hashes](locked.json)

## What the model actually learned

A marked screenshot answers three questions before anyone reads the candles. It identifies a particular return, shows what happened afterwards and often includes the exact band. A live scanner has to choose a source among many, decide when to act, and use the next executable quote. We measured each step separately.

The dataset contains 42 numbered examples, 43 primary interpretations including 08A and 08B, and 78 rows with alternatives and seven audits. The image inventory contains 38 pictures. Drawings were translated into price, time and structure labels paired with the archive. Training used numeric chart features. There was no image pixel classifier. Image copies and alternative readings do not add independent examples.

| Replay variant | Reference bands | Matching signals | Matching entries |
|---|---:|---:|---:|
| Current rules | 7/23 | 2/14 | 0/14 |
| Original L4 | 22/23 | 7/14 | 0/14 |
| L4 specialist | 23/23 | 11/14 | 1/14 |
| Specialist without geometry templates | 5/23 | 6/14 | 0/14 |
| Strict estimated value | 23/23 | 11/14 | 0/14 |
| No score filter | 23/23 | 11/14 | 10/14 |

A band match requires the same pivot, side, touch or sweep classification and ≥90% price intersection over union. The 23 bands comprise **17 hand drawings and 6 chart tests**. The check looks for the stored band at the known source before the return. A signal additionally requires picking that source on the same return and confirming on the same minute. An entry requires an actual simulated fill. Stops and targets are checked separately. Even the one matched entry had different stop and target prices. **Zero exact complete plans** matched among the 14.

The 14 are positive primary plans with a standard trigger, contact, complete levels and a quote within hours and limits. Five other primaries were outside hours, two had a special trigger, four lacked levels, 12 exceeded risk, four failed both risk and reward, and two lacked a positive label. These are independent windows started at a known return. Daily opportunity conflicts are evaluated separately on continuous sessions.

**Geometry transfer.** The five-candle template interpolator reproduced 23/23 given the source. Removing the source date from that library reduced its standalone match count to 0/23. The 5/23 result above uses the neural alternative without templates, still trained on journal labels. An additional [width estimator](width-study.json) used 17 human drawings and excluded shared source or test dates. It matched 4/17 drawings and 0/6 chart tests. The complete source candle alone matched 6/17 and 0/6, while a wick-only band matched 3/17 and 2/6. Retain these baselines.

**Source preference.** Given the known return, four wanted pivots were absent from the independent candidate generator (04, 05, 31, 36). The L4 ranker chose 19 of 34 retrievable sources when examples sharing either date were excluded. That is 19 of 38 including unavailable sources. The same ranker fit 23/34 in sample. This test measures conditional preference, with no evidence that it can find every return in a full session.

**Entry calibration.** The refit used 798 verified simulated trades and four expanding validation folds, followed by 157 later verified trades. The fit stops before June 2026 and the later comparison covers June and July. The new path preserves the unrounded reward multiple, including values above 8R.

| Same 157 rows | Log loss ↓ | Brier ↓ |
|---|---:|---:|
| Constant training rate | 0.351310 | 0.098545 |
| Original L4 score | 0.354330 | 0.101183 |
| Planned barrier ratio alone | 0.316356 | 0.090458 |
| Refit | 0.314814 | 0.090229 |

Most of the improvement came from the reward multiple. The remaining gain over the ratio alone is small. The highest possible excess logit for this clipped model is −0.04118, so the strict positive-value filter can never fire. The specialist instead tested a relative cutoff fixed at the training upper quartile before replay. A high ranking says little about expected profit.

## Which trades were missed

| Example | Side | First eligible quote | What happened in the specialist |
|---|---|---:|---|
| 05 | Short | 3691.48 | Matched. SL 3695.25 and TP 3670.84 differ from 3696.40 and 3670.60. |
| 14 | Short | 3788.40 | Ranked the Tokyo 07:35 high above the internal 09:20 high. Score veto. |
| 16 | Long | 3756.76 | Correct source and minute. Score veto. The unfiltered TP overshoots by 40.23. |
| 21 | Long | 3643.10 | Correct second dip. Score veto despite stop within 0.03 in the unfiltered plan. |
| 22 | Long | 3576.02 | Correct sweep. Score veto. The unfiltered model aims above 3609.47. |
| 33 | Short | 3901.10 | Correct retest. Score veto. The unfiltered TP is 29.90 below the journal. |
| 34 | Long | 4018.79 | Correct demand. Score veto. The unfiltered TP is 64.28 above the journal. |
| 35 | Short | 4124.86 | Correct sweep. Score veto. The unfiltered TP passes the 4106.64 objective. |
| 37 | Short | 4129.03 | Correct return. Score veto. The journal stop is an assumption. |
| 38 | Long | 4058.22 | Correct evening visit. Score veto before the 23:30 cutoff. |
| 39 | Long | 3902.19 | Chose the preceding day's 18:30 demand over the 16:05 local base. Score veto. |
| 40 | Short | 3914.04 | Filled on time but picked 07:00 instead of 06:45. Correct price alone fails the test. |
| 41 | Long | 3900.54 | Correct source and minute. Score veto. The unfiltered TP was within 0.15. |
| 42 | Short | 4031.91 | The selected target at 4018.83 offered only 1.973R. The skip respects the minimum. |

Without the score filter, the side and quote matched in 13/14 windows. Three came from the wrong source. That variant also took the line-only setup in 12 and audit 6. It lost $608.82 in the reserved simulation.

### October mistakes

| Audit | Lesson and action |
|---|---|
| 1 | Weak recovery of 23%. The model filtered the first return. |
| 2 | **Failed.** At 08:35 the closer demand at 4170.57–4171.90 was confirmed. The original closer plan offered only 1.67R. The specialist entered toward 4156.57 instead. |
| 3 | The model vetoed the short when the bid recovery could not cover the spread. |
| 4 | The original valid sweep lost. The specialist abstained. Keep the loss as an outcome without relabelling the setup. |
| 5 | A real retest below the Tokyo high lost in the original. The model entered. Distinguish retests and sweeps. |
| 6 | The 41% recovery against the approach was weak. The specialist abstained. |
| 7 | **Failed.** The valid long confirmed on fresh minute 11. The score vetoed it. |

## Frozen simulations

The 11 reserved archive sessions were October 1–2, 5–9, 15–16 and 26–27, 2026. They exclude journal, review and training windows for this run. Journal labels from later dates influenced the models. This is a historical comparison and cannot prove future performance. The 43 August–September sessions had been reviewed earlier. Both sets are now used evidence.

| Window at 2 s delay | Verified | Wins | Unresolved | Net R | USD before fees | Drawdown R |
|---|---:|---:|---:|---:|---:|---:|
| Reserved · current | 10 | 0 | 0 | −10.20 | −369.36 | 10.20 |
| Reserved · original L4 | 34 | 5 | 1 | −17.32 | −372.60 | 21.43 |
| Reserved · specialist | 27 | 6 | 2 | +1.62 | −30.72 | 6.16 |
| Reserved · no score filter | 38 | 4 | 2 | −13.27 | −608.82 | 23.52 |
| Reviewed · current | 56 | 15 | 2 | +0.94 | −204.24 | 9.72 |
| Reviewed · specialist | 95 | 18 | 7 | +16.72 | +432.48 | 19.53 |

Each policy saw the same 4,629,393 reserved ticks and 21,660,325 reviewed ticks at each delay. Entry uses ask for longs and bid for shorts. Exits use the opposite quote. Unknowns never count as wins or losses. R normalizes each result by that trade's planned risk. Dollar risk varied, so R and USD can have different signs. The specialist lost $99.84 at 100 ms and $59.76 at four seconds on the reserved sample. Reviewed drawdown increased and four-second reviewed USD fell to −$37.02.

Five of the 21 verified specialist losses first reached at least +1R. Two shorts, October 15 at 15:39 and October 26 at 18:22, reached +3.72R and +4.09R before stopping. These are useful target reviews. Choosing an exit with knowledge of these outcomes would contaminate the test.

## Next experiment and release criteria

The original pairwise ranker compared chosen targets only against closer alternatives. A separate [two-sided objective experiment](target-study.json) compared closer and farther pivots from completed M5 candles. Both experimental comparators used the same candidate set. Each fit excluded cases sharing a source or return date. The scanner was given direction and return time. This is a new diagnostic after the freeze.

On 33 journal targets, median absolute error fell from 7.43 to 3.23 times the local median M5 range. The fraction within a quarter of that range went from 2/33 to 3/33, with 28/33 available in the pool. On six chart tests the same tight criterion fell from 1/6 to 0/6. This ranker needs better preference labels before it can control a trade.

1. Gather consecutive, initially hidden examples with competing source pivots, near and far edges, the first significant opposite band, and explicit skips. Hide candles after the decision when labeling. Keep drawn, inferred and assumed levels separate.
2. Train source discovery, band width and entry intent separately from outcome probability. Compare the actual candidate set from the running scanner with the training set. Retain hard negatives from competing pivots and weak reactions. Track missed source, missed return, false alerts per session and absolute stop and target errors.
3. Freeze a new version before fresh data arrives. Require all eligible examples to match on this small benchmark, 90% intersection over union at the original pivot and correct visit, no extra or forbidden entries, and improvement without templates. Keep exceptions exclusively in training replay.
4. Require positive dollars and R at all delays and no worse drawdown, then at least 60 shared complete prospective days and 100 verified outcomes per version, credible paired improvement, no latency regression and no rule violations. No automatic adoption until all checks pass. Never relax the time, risk or reward rules to inflate recall.

## Reproduce locally

The retained L4 notebooks contain the training inputs. Keep these private. The browser reported a conflicting remote notebook update, so the other copy was left untouched. The downloaded numerical exports passed fingerprint and JavaScript parity checks. The archive and quote cache must be present for full replay.

- [Executed L4 session with outputs](Tickspire-L4-executed.ipynb). Cells 21 and 24 record the verified export hashes. The temporary runtime was disconnected. Use the following standalone notebooks for reruns.
- [Base L4 notebook](Tickspire-XAU-GPU-5815de52d0.ipynb) and [refit notebook](Tickspire-Refit-fcbad94912ae.ipynb)
- [Base weights](../../lib/tickspire-g4-5815de52d0c0.json) and [refit weights](../../lib/tickspire-refit-fcbad94912ae.json)
- [Reserved ledger](reserved-test.json) and [reviewed ledger](reviewed-test.json)

From the repository root, run the following in order.

```powershell
node research/xau-g4/freeze.mjs
node research/xau-g4/replay.mjs --frozen
node research/xau-g4/validate.mjs
node research/xau-g4/width.mjs
node research/xau-g4/target-review.mjs
node research/xau-g4/export-review.mjs
npm.cmd test
```

The recorded run identifier is `c1b0f7a41d11c8b1773b50eb7479dd9d09debb32b0373d2676d06bacdd894247`. Future experiments need a separate lock and fresh evaluation dates.
