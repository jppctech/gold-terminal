# XAUUSD paper bot · October 2026 replay

**The unchanged bot lost six of seven trades.** The first six attempts hit their stops. The last long reached its target. At 0.06 lots with a two-second delay the simulated total was **−4.01R (−$102.00)**. The app’s one-second polling service took the same seven setups for **−3.74R (−$99.00)**. All times below are IST.

[![Seven entries, stops, targets, scores and individual results](./overview.png)](./overview.png)

[All seven entries and exits](./trades.csv) · [Every zone reaction](./decisions.csv) · [Four alternative readings](./alternatives.csv) · [Results by date](./experiments.csv) · [All replay variants](./all-runs.csv) · [Data and code fingerprints](./snapshot.json)

### Main findings

* **Two shorts used information that had gone stale.** By 08:42 on October 13 a nearer demand band put the first objective below 2R. At 09:42 the bid had moved back above the supply zone before the bot sold. Both trades were permitted by the current implementation. These are differences between the bot's decision and a stricter reading of the setup.
* **A weak rejection can still open a position.** The bot itself marked the 08:13 and 16:59 reactions weak. Those two trades cost $56.94 together. The score ranks competing candidates and has no minimum for entry. No specific minimum score was supplied.
* **The remaining two losses passed the tests.** The October 20 long and the October 21 first short both had strong 5m reactions under the current definition. The long ran into local highs. The short was a Tokyo retest before any sweep. Each trade used a valid rolling 1m close.
* **All five shorts lost.** Each of the seven entries opposed the preceding 30-minute change in closing price, measured at the reaction close. That also describes 33 of 35 entries on the other dates, including all seven winners there. A blanket ban on countertrend entries would remove most of this strategy.
* **The 1m rule worked.** There were no early entries, comparisons to minutes inside the 5m reaction, equal-close triggers, wrong-side quote fills, overlapping positions, entries during 23:30–06:00 or breaches of the four-entry limit. The planned-risk and 2R checks passed using the bot's own frozen targets. Each stop or target was checked independently against the quote stream. None of the six losses reached +1R before stopping, so moving the stop to entry at +1R would have saved none of them.

## One trade at a time

Numbers here belong to this audit. They do not renumber the trader's original journal. Open a chart to see the 5m zone and the fresh 1m candles side by side. The first new minute is the reference. The circle marks the 5m reaction, the blue dot marks entry and the exit dot uses the first observed bid or ask crossing. The position can open or close within a displayed 5m candle.

| Chart | Date and entry | Side | Entry | SL | TP | Plan | Result | USD |
|---|---|---|---:|---:|---:|---:|---:|---:|
| [01](./trade-01.png) | 13 Oct 08:13 | Short | 4173.28 | 4177.86 | 4156.57 | 3.65R | −1.01R | −27.66 |
| [02](./trade-02.png) | 13 Oct 08:42 | Short | 4178.71 | 4182.80 | 4167.66 | 2.70R | −1.07R | −26.28 |
| [03](./trade-03.png) | 13 Oct 09:42 | Short | 4188.18 | 4192.38 | 4178.41 | 2.33R | −1.00R | −25.26 |
| [04](./trade-04.png) | 20 Oct 13:39 | Long | 4121.01 | 4115.87 | 4133.33 | 2.40R | −1.07R | −33.06 |
| [05](./trade-05.png) | 21 Oct 16:36 | Short | 4126.88 | 4131.39 | 4115.16 | 2.60R | −1.00R | −27.06 |
| [06](./trade-06.png) | 21 Oct 16:59 | Short | 4129.67 | 4134.05 | 4115.16 | 3.31R | −1.11R | −29.28 |
| [07](./trade-07.png) | 21 Oct 18:21 | Long | 4127.20 | 4122.29 | 4138.28 | 2.26R | +2.26R | +66.60 |

### Screenshot 4 · October 13

**[01 · Weak rejection at 08:05](./trade-01.png)** — The 05:00 supply zone was 4174.99–4175.86. The green candle reached 4175.46 and closed at 4173.61, only 23% of the range below its high. A green candle can reject supply, but this one retained most of its rise. Fresh minute 3 closed at 4173.26 below 4173.87. The short gained at most 0.48R before ask reached 4177.89 at 08:26:49. **Flag the weak 5m evidence.** The 08:00 demand pivot only became confirmed at 08:15, too late to count against the 08:13 decision.

**[02 · Nearer demand overlooked at 08:42](./trade-02.png)** — The 08:25 high of 4180.80 swept the prior day's 4179.39–4180.09 supply. The 08:30 red candle rejected it and closed at 4176.52. Minute 7 closed at 4178.79 below 4179.08. The 08:20 demand swing at 4170.57–4171.90 was confirmed at 08:35, the same instant the 5m reaction closed. The bot chose its target before adding the newly confirmed swing. Selling at 4178.71 with a 4182.80 stop gave **6.81 ÷ 4.09 = 1.67R** to that demand, versus 2.70R to 4167.66. Ask crossed at 4183.09 at 08:55:22. **Recheck nearer active zones by confirmation.** The nearer objective would have vetoed the trade under the 2R rule.

**[03 · The reclaim disappeared at 09:42](./trade-03.png)** — Two 5m candles closed above the prior London supply of 4186.49–4188.11. The 09:35 reverse hammer reached 4190.38 and closed outside at 4188.56. The second fresh minute closed at 4188.04, one cent below the previous low of 4188.05. This satisfied the strict close rule and brought the bid back inside. By entry the bid was 4188.18, seven cents back above the outer edge. The spread was 0.49. Best progress was 0.02R. Ask hit 4192.39 at 09:47:16. **The execution check accepts a lost reclaim.** Testing the bid again at entry would reject this quote without changing the candle comparator.

### Screenshot 3 · October 20

**[04 · Highest score, still a loss at 13:39](./trade-04.png)** — The 13:25 candle swept the 11:30 demand at 4118.75–4119.65 to 4117.87 and closed at 4124.54, recovering 97% of its range. Minute 9 closed at 4120.80 above 4120.43. The score was 80.37. The bot aimed for 4133.33. The 13:15 and 13:30 highs of 4126.85 and 4126.25 were visible by entry, roughly 1.14R and 1.02R away. Neither was a qualifying active supply zone then. The bounce only gained 0.89R before bid fell to 4115.50 at 14:35:12. **A valid losing setup.** Record nearby highs as obstacles. Replacing the original TP after seeing the bounce would bias the test.

### Screenshots 1 and 2 · October 21

**[05 · Tokyo retest at 16:36](./trade-05.png)** — The source was the 11:00 Tokyo high at 4129.39, with a defended body edge at 4127.91. The 16:20 candle closed down at 4125.90. The next push reached 4129.24, still 0.15 under the high. Minute 11 closed at 4126.98 below 4127.64. The short gained at most 0.31R and ask reached 4131.39 at 16:53:04. **Valid as a general retest.** A rule requiring London to sweep Tokyo first would have skipped it. The bot correctly called it a retest. An 11-minute wait is allowed by the journal.

**[06 · Second short at 16:59](./trade-06.png)** — The 16:50 candle ran above older 03:55 supply at 4131.17–4131.64 to 4132.05. It closed at 4130.51, recovering just 41% of its range. Minute 4 closed at 4129.68 below 4130.97. Six minutes after the previous stop, the bot sold toward the same 4115.16 objective with a score of 51.11. The newer 16:35 demand at 4125.17–4127.24 was visible but had yet to meet the required departure distance. Its near edge offered only 0.55R. Ask jumped to 4134.55 at 17:02:20, 0.50 through the stop. Best progress was 0.08R. **Weak repeat attempt.** The two shorts were separate supply zones but exposed the paper account to the same rising move.

**[07 · Demand sweep at 18:21](./trade-07.png)** — The 16:35 low and 16:40 body defined 4125.17–4127.24. At 18:05 price swept to 4124.29 and closed back above the band at 4127.64. About 76% of the range was lower wick. Minute 11 closed at 4126.39 above 4126.15. The ask entry was 4127.20. The stop sat 2.00 below the sweep. Bid reached 4138.30 at 18:36:23, crossing the 17:10 supply target at 4138.28. Worst excursion was −0.23R. **The same delayed confirmation that lost in 05 also occurred in the winner.** Cutting off the count at minute five would discard both.

## Which skipped trades matter?

The bot generated **246 reactions**. It selected 101, ranked 92 others behind a competing zone, ignored 9 while waiting and 9 during an open position, excluded 34 outside hours and observed 1 during warm-up. Overlapping zones can produce several reactions on a single candle.

Of the 101 selected, a later 5m close broke the far edge on 24, price reached the target before entry on 10 and a 50.766-second quote interruption cancelled one pending setup at 19:27 on October 13. The remaining **66** produced orders for a simulated quote check. Risk rejected 17 first, 42 more offered less than 2R, and 7 entered. The independent [timing and quote check](./verify.mjs) found the same decisions.

Testing the 145 unselected reactions separately produced five eligible alternatives. Four were overlapping zones with the same direction and entry time as existing losses. The only distinct extra trigger was a 06:17 October 13 long, passed over while the bot waited on another zone. All five isolated paths hit their stops. This check covers reactions emitted by the detector. A discretionary chart reading can identify other zones or targets.

| Chart and 5m candle | What happened under the frozen rules |
|---|---|
| 13 Oct 07:20 | The move through 06:25 demand returned sharply. Trying the reversal separately, the 07:27 minute already traded to 4166.63, beyond the 4166.60 objective before entry. |
| 13 Oct 19:00 | Supply at 4186.75–4190.58 rejected cleanly. The 19:08 short at 4185.57 offered 1.30R to the active 4176.47 target with SL 4192.58. The subsequent selloff does not change that calculation. |
| 13 Oct 23:20 | Price swept down to 4146.82. The 23:30 recovery candle finished at 23:35, inside the entry blackout. |
| 20 Oct 15:40 | The engine had retired the 4115.49 Tokyo low after three consecutive closes below it. A manual restart after the 15:40 reversal also failed. The next 5m candle closed at 4114.15, still below the far edge. The three-close retirement rule is an implementation assumption. |
| 20 Oct 17:40–18:45 | The 17:49 long offered 0.69R to 4122.45. The 18:12 and 18:37 attempts risked $55.80 and $52.44. The target was already touched before the 18:45 reaction could give a fresh entry. |
| 20 Oct 20:00 | The 4155.32 peak reversed. The confirmed 20:08 short at 4146.00 gave 2.17R, but a 4157.32 stop cost $67.92 at 0.06 lots. |
| 21 Oct 15:45 | The lower wick reached 4111.60. The confirmed ask of 4117.58 at 15:54 left just 0.51R to 4121.62. Using the 12:20 demand at 4110.62–4111.68 instead makes risk $53.76. Even aiming for the Tokyo high gave only 1.48R with the original stop. |

### One plausible alternative · October 21 at 18:57

[![Skipped short with both the bot’s target and the prior wick low marked](./alternative.png)](./alternative.png)

The 18:50 candle tested 4140.42–4141.76. The second fresh minute closed at 4137.39 below 4137.77. With entry 4137.29 and SL 4143.76, the bot's first active demand edge at 4127.24 gave **1.55R**. It skipped correctly under that rule. A separately chosen objective at the prior 18:05 low of 4124.29 gave **2.009R**. Ask crossed that low at 19:37:44.109. This alternative depends on timing. It offered 2.057R at zero delay, 1.968R at one second and 1.902R at four seconds. It earned no credit in the bot's results.

## Rule experiments and learning

Each experiment replayed every subsequent signal with its own position state and weights. A veto could free capacity for another trade. The results below come from rerunning the strategy, without deleting losing rows. The extra dates cover the other 14 available October trading days before the broker clock changed, from October 1 to 23. Each of those days started with the same initial weights and 2,200 earlier minutes for structure.

| Check at the execution quote | Screenshot W/L | Screenshot R | Other days W/L | Other days R | Other days USD |
|---|---:|---:|---:|---:|---:|
| Original bot | 1/6 | −4.01 | 7/28 | −11.18 | −350.04 |
| Use a nearer active zone known by confirmation | 1/5 | −2.93 | 6/26 | −11.78 | −364.20 |
| Require bid to remain on the recovered side of the far edge | 1/5 | −3.00 | 7/27 | −10.17 | −330.24 |
| Both checks | 1/4 | −1.93 | 6/25 | −10.76 | −344.40 |
| Reject reactions already classified weak | 1/4 | −1.88 | 6/19 | −4.38 | −187.62 |
| All three | 1/2 | +0.19 | 4/14 | −5.30 | −220.50 |

**Keep the rule experiments separate from the running bot.** Screening weak reactions was the most useful single experiment here. It still lost money on the extra dates and reduced the number of trades. Automatically moving the target nearer actually worsened the result there. The small positive result with all three checks on the reviewed charts did not carry over. These observations do not establish a profitable threshold or win probability.

**Confidence and learning.** Scores use [weighted features](../../../lib/xau-zone-learning.mjs) to rank similar simultaneous candidates. No score threshold blocks an isolated trade. The two scores above 70 on the screenshots both lost. On the other dates, 2 of 12 scores of 70 or higher won, compared with 5 of 23 lower scores. Freezing the original weights left all seven entries and exits unchanged. Learning reduced the score of the eventual winner from 82.02 to 63.85. Treat scores as ranking information. The current [exit review](../../../lib/xau-zone-bot.mjs) records which quote hit a barrier and the excursion. It does not distinguish weak reactions, stale targets, lost reclaims and ordinary losses. Those distinctions are captured here.

## Replay boundaries and safeguards

* The first two uploads were byte-identical. Screenshot 4 spans October 13 04:15 to October 14 00:20. Screenshot 3 spans October 20 07:55 to October 21 00:35. Screenshots 1 and 2 span October 20 22:10 to October 21 20:20. Endpoints are exclusive, inferred from the displayed 5m grid. The overlapping October 20–21 windows ran continuously once. Replaying them separately or starting the two blocks at 03:30 kept the same entries and outcomes.
* The local MetaQuotes-Demo XAUUSD bid archive matched the Tokyo ranges of 49.82, 31.67 and 23.38 and London ranges of 36.96, 43.72 and 30.31. The October 21 screenshot includes a full New York range of 37.02. At the right edge the observed range was only 20.35, from 4141.76 to 4121.41. The 4104.74 low occurred at 00:30 the next day. It was excluded. Header quotes and the crosshair were not used as candle timestamps.
* The two blocks contained **1,029,405 quote rows, 3,270 M1 bars and 654 M5 bars**. Rebuilding both timeframes from bid changes matched every stored OHLC and tick count. Quote files used broker midnight UTC+03:00 and the legacy bar keys required a one-hour adjustment. Execution followed the service's increasing timestamp rule, ignoring 17 repeated millisecond timestamps. The final M1 row in each block remained unconfirmed because no later row was supplied.
* The [replay](./replay.mjs) used the shipped [zone logic](../../../lib/xau-zones.mjs), with earlier bars only for context. Each block started with initial weights, zero paper positions and zero imported outcomes. Signals relied on completed M5 candles built from five consecutive M1 closes. A new bid row was required before releasing the previous minute. Trades could open from 06:00 until just before 23:30. Each completed simulated outcome updated the in-memory model once. The earlier October 29–December 16 bot replay did not overlap these dates. The screenshots were selected by the trader. This is a historical check with the original strategy held fixed. The alternative rules were proposed after inspection.
* The main comparison uses the first available quote at or after two seconds from confirmation, once the new minute exists. Longs open on ask and exit on bid. Shorts open on bid and exit on ask. Stops use 2.00 beyond the farther zone edge or adverse extreme through confirmation. Planned risk is at most $50 at 0.06 lots with a 100-unit contract. The first active opposing zone must offer at least 2R. One R is that entry's initial planned risk. Totals use unrounded trade multiples. A quote can cross beyond a stop, so losses can exceed 1R. The replay includes spread and observed price jumps. It excludes fees, financing and additional execution slippage.
* Zero and four seconds of delay gave the same seven outcomes at −$100.74 and −$102.18. The [service comparison](./controls.mjs) used the real polling code, a virtual one-second timer, a mock feed and an in-memory SQLite journal. It does not reproduce live network delays. No broker orders, persistent weights or live journal entries were created.

## Reproduce

Run `node research/xau-trade-journal/october-audit/audit.mjs` from the project root with the local MT5 database and saved quotes available. It verifies the screenshot windows, the other dates and the saved fingerprints. Add `--write` to regenerate the CSV and chart files when the snapshot matches. The script requires Node with `node:sqlite` and uses the project's existing Sharp dependency for the plots.

In [decisions.csv](./decisions.csv), `selected` and `decision` describe the real strategy path. The isolated check and quote columns also evaluate unselected reactions for diagnosis. Sum only [trades.csv](./trades.csv) for the screenshot result. The [variant ledger](./all-runs.csv) repeats trades across experiments by design.
