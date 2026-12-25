# XAUUSD trade journal

[Colab training and paper scanner review](../xau-coach/README.md) · [October corrections](../xau-coach/README.md#seven-decisions) · [Six chart tests](../xau-coach/README.md#six-chart-tests) · [December follow-up](../xau-coach/README.md#december-follow-up) · [Paper replay ledger](../xau-coach/trades.csv)

The review preserves the original numbering and keeps simulated scanner examples separate from Trades 01–44. In Tickspire, open **Zone bot → Learning** for the training counts and the seven October decisions. **Journal** is reserved for the app's own paper positions.

[R7 results](../xau-independent/vision/RESULTS.md) · [30 zone comparisons](../xau-independent/vision/zone-comparison.html) · [52 earlier examples](../xau-independent/vision/studies.html)

[21 December · Trades 43–44](#21-december-2026) · [Interactive replay](./43-44-review.html) · [Original chart](./43-44-demand-and-trap.png) · [Levels and evidence](./43-44.json)

[October paper bot audit](./october-audit/README.md) · [Seven entries](./october-audit/overview.png) · [All zone decisions](./october-audit/decisions.csv) · [Rule comparisons](./october-audit/experiments.csv)

[Chart test · Trades 37–42](#chart-test-for-trades-37-to-42) · [Six setups](./chart-test/setups.png) · [Wider charts](./chart-test/context.png) · [Replay data](./chart-test/levels.csv) · [XAUUSD skill](./skills/xauusd-zone-replay/SKILL.md)

[Zone study · Trades 28–36](#zone-study-for-trades-28-to-36) · [Zone boundaries](./28-36-levels.csv) · [Signal comparison](./28-36-replay.csv)

[Review of Trades 14–27](#review-of-trades-14-to-27) · [Marked levels](./14-27-levels.csv) · [Quote replay](./14-27-replay.csv)

### Standing rule for 5-minute setups with 1-minute confirmation

**Clarified in [Trade 12](#trade-12--rejection-at-the-tokyo-high).** Finish the 5-minute setup candle and exclude every minute inside it. The first fresh minute is a reference only. Starting with minute **2**, compare each completed 1-minute candle with the one immediately before it.

- **Sell** when a red candle closes strictly below the previous minute’s low.
- **Buy** when a green candle closes strictly above the previous minute’s high.
- A wick or an equal close does not qualify. If minutes 2–4 fail, minute 5 can still qualify. The trader specified no maximum wait. Keep each signal tied to its own setup and record the time its candle finishes.

This uses the high/low convention from Trade 04. It applies to comparative 1-minute confirmations. Trade 02 explicitly uses a touch entry. Trade 03 compares the close with a horizontal line. [Timing checks for earlier examples](./confirmation-timing.csv) list each assumed start time and the minute that qualified.

## Trade 01 · Short after a break above the previous high

**18 December 2026 · New York session · 5-minute setup · 1-minute entry**  
**Trader’s assessment** — Risky &nbsp;·&nbsp; **Outcome** — Unconfirmed

Gold was already trending down that day. The blue line marks the previous 5-minute swing high near **3,660**. The key to this short was how price reacted there. After the break and two red candles, the buyers made two attempts to recover. Both fell short of the trader’s reference candle.

[![Original XAUUSD 5-minute chart showing the previous high in blue, a rally through it and the marked short position on the right](./01-previous-high.png)](./01-previous-high.png)

### How the trader read the setup

| Stage | Observation and decision |
| --- | --- |
| **1 · Location** | Price rallied through the previous 5-minute high during a day that had already seen a strong decline. |
| **2 · First reaction** | The first red 5-minute candle appeared after the break. The second red candle closed below the first. The trader waited. |
| **3 · Retest** | Two green 5-minute candles followed. Neither closed above the second red candle. This failed recovery was the reason to watch for a short. |
| **4 · Entry** | After the retest, the trader switched to 1 minute and took the short when the first red 1-minute candle closed. |
| **5 · Target** | The trader aimed for the low of the candle body at the last 5-minute swing low, above the tip of its lower wick. |

### Levels marked on the chart

| Stop | Entry | Target |
| ---: | ---: | ---: |
| 3,664.05 | 3,660.02 | 3,645.82 |

The prices come from the position drawing. The screenshot shows only 5-minute candles. The trader supplied the 1-minute trigger, and the actual fills and exit remain unverified.

**For later comparison** — The description leaves open which part of the second red candle the two green closes had to stay below. Keep that distinction open when comparing similar trades.

---

## Trade 02 · Short on the first return to New York supply

**18 December 2026 · New York setup · Tokyo entry · 5-minute chart**  
**Trader’s assessment** — Excellent patience &nbsp;·&nbsp; **Chart outcome** — Price crossed the target

The patience was in waiting for price to come back. Two New York rallies lost momentum, and neither closed above the session high. The trader marked the high of the **second, weaker rally** as supply and left the zone in place after price fell away.

[![Two arrows mark the weakening New York rallies. The purple box extends from the last rally high to the Tokyo retest.](./02-supply-retest.png)](./02-supply-retest.png)

### How the trader read the setup

| Stage | Observation and decision |
| --- | --- |
| **1 · Location** | Each attempt to regain the New York high stalled lower. The purple zone marks the last push up before the selloff. |
| **2 · Wait** | The trader let the selloff go and waited through the session change for a return to that same zone. |
| **3 · Entry** | During Tokyo, the trader entered short as soon as price touched the zone. No candle close or 1-minute confirmation was required. |
| **4 · Stop** | The trader described the stop as **$2–$3 above the supply zone high**. |
| **5 · Target** | The lower blue line marks the previous swing low on the left of the wider chart. The drawn target sits just above that line. |

[![The wider chart shows the prior low in blue, the short at the purple supply zone and the subsequent decline through the target and blue line.](./02-previous-low.png)](./02-previous-low.png)

### Levels marked on the chart

| Stop | Entry | Target | Risk distance | Target distance | Planned reward |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3,713.51 | 3,709.60 | 3,661.50 | 3.91 | 48.10 | ≈12.3R |

**Stop discrepancy** — The purple zone appears to top out near 3,712.50. The drawn stop is about $1 above that edge. Keep the stated $2–$3 buffer separate from this drawing when testing the setup. The distances and reward ratio describe the drawing. Actual fills and realized profit are unverified.

**Comparison with Trade 01** — Trade 01 required a red 1-minute candle to close after a failed recovery. In Trade 02, the two weakening New York rallies qualified the zone in advance. The first return was the entry trigger.

---

## Trade 03 · History match-up

**16–17 December 2026 · XAUUSD short · 5-minute level and target · 1-minute trigger · 15-minute overview**

The trader carried a resistance level from the previous day into the next New York session. The level came from repeated failures near **3,694.30**. The short required a red 1-minute candle to close below that line on the return.

### 1 · Find the level on the 5-minute chart

On 16 December, several rallies stalled at the same price. The 08:35, 09:55 and 10:45 candles reached 3,694.54, 3,694.04 and 3,694.09 respectively. All three closed below the blue line. The trader extended that line into the next day.

[![Repeated 5-minute highs near 3,694.30 on 16 December with the blue line extended to the right.](./03-resistance-5m.png)](./03-resistance-5m.png)

### 2 · Wait for the 1-minute close

On 17 December, the trader’s entry signal was a **red 1-minute candle closing below the blue line**. The stated stop was **$2 above the green candle’s high**.

[![The 1-minute chart shows a wick through the blue line, a later green close above it and a red close back below.](./03-entry-1m.png)](./03-entry-1m.png)

| Candle time (IST) | What the MT5 candles show |
| --- | --- |
| 18:31–18:32 | The green candle reached 3,694.50 and closed at 3,692.51. Only its wick crossed the line. The next red candle closed at 3,689.12. |
| 18:36 | The green candle reached 3,698.94 and closed above the line at 3,696.36. |
| 18:37–18:39 | Three red candles closed above the line. The last closed at 3,694.46. |
| 18:40 | The next red candle opened at 3,694.46 and closed at **3,693.98**, crossing back below the line. Its close was known at 18:41. |

**For later testing** — A wick through the level followed by a red close below would also identify the earlier 18:32 candle. Requiring a close above first would identify the later 18:40 candle. The trader has yet to specify whether the earlier wick qualifies.

**Stop check** — Using the 18:36 green candle gives 3,698.94 + 2.00 = **3,700.94**. The drawing marks entry at 3,694.27 and stop at 3,700.04. Keep those drawing levels separate from the candle rule and any actual fills.

### 3 · Target the previous 5-minute low

The lower blue line marks the prior low. The 13:40 swing reached **3,670.05** in MT5. The 19:34 one-minute candle traded through that area to 3,667.99. The chart shows the price move. The trade’s exit price remains unverified.

[![The lower blue line connects the earlier 5-minute swing low on the left to the later selloff on the right.](./03-target-5m.png)](./03-target-5m.png)

### 4 · Review both days on the 15-minute chart

The overview connects the earlier highs on the left with the next day’s retest on the right. The trader used this timeframe for context only.

[![The 15-minute overview places the old resistance, next-day retest and previous low in a single view.](./03-context-15m.png)](./03-context-15m.png)

*Source for Trade 03 — Four trader screenshots and local MetaQuotes-Demo XAUUSD bid candles. All times refer to candle opens in Asia/Kolkata (UTC+5:30).*

---

## Trade 04 · Classic W

**16–17 December 2026 · XAUUSD long · New York session · 5-minute demand zone · 1-minute confirmation**

The first low defined the demand zone. The second low brought price back into it. The trader entered long when a green candle **closed above the immediately preceding candle’s high**. The preceding candle could be green or red. The target was the last high where price had been rejected.

### 1 · Mark the candle that started the rally

The purple zone matches the range of the 22:05 five-minute candle, **3,613.58–3,617.52**. Price rallied from that low to 3,629.94, then returned to demand. The second low reached 3,614.88 at 23:37, **$1.30 above the first low**. That higher low formed the right side of the W.

[![The 5-minute chart shows two lows in the purple demand zone and the rally between them.](./04-demand-5m.png)](./04-demand-5m.png)

### 2 · Check the close against the preceding high

The close-up matches the 1-minute MT5 candles. The first two green candles after the second low show why the close matters.

| Candle (IST) | Previous high | Green close | Decision under the rule |
| --- | ---: | ---: | --- |
| 23:38 | 3,616.39 | 3,615.87 | Wait. The close was $0.52 below the previous high. |
| 23:39 | 3,615.91 | **3,616.02** | Long signal. The close cleared the previous green candle’s high by $0.11. |

The signal became available at **23:40 IST**, while price was still inside demand. The larger green candle that followed came after the signal.

[![The closer view shows the second dip into demand and the two small green candles immediately before the strong rally.](./04-retest.png)](./04-retest.png)

### 3 · Identify the rejection high

The blue line in image 3 marks **3,649.81**, between the earlier 5-minute highs of 3,649.92 and 3,649.71. This matches the prior rejection area. Image 1 also shows a nearer target at 3,628.67. Both drawings are preserved below as references for the same setup.

[![The wider 5-minute chart connects the earlier rejection highs to the rally through the blue target at 3,649.81.](./04-rejection-high-5m.png)](./04-rejection-high-5m.png)

| Drawing | Entry | Stop | Target | Planned reward | First bid at or above target after signal |
| --- | ---: | ---: | ---: | ---: | --- |
| Image 1 · Nearer high | 3,617.47 | 3,612.78 | 3,628.67 | 2.39R | 17 Dec, 00:15 IST |
| Image 3 · Blue rejection line | 3,616.06 | 3,612.97 | 3,649.81 | 10.92R | 17 Dec, 01:33 IST |

The trader gave no fixed stop rule for this example. The ratios use each drawing’s own prices. The candle data confirms that price crossed both targets. Actual fills and realized profit are unknown.

*Source for Trade 04 — Three trader screenshots and local MetaQuotes-Demo XAUUSD bid candles. Times are candle opens in Asia/Kolkata (UTC+5:30) unless a close is specified.*

---

## Trade 05 · Triple top

**16 December 2026 · XAUUSD short · Tokyo session · 5-minute supply zone · 1-minute confirmation**

Each top had a different purpose. The first set the resistance line, the second defined the supply zone and the third brought price back to that zone for a possible short.

[![Three rallies stall near the upper blue line. The purple box extends the second rejection candle through the third test. Price then falls to the lower blue line.](./05-triple-top-5m.png)](./05-triple-top-5m.png)

### How the trader selected the level

| Test | What happened on the 5-minute chart |
| --- | --- |
| **1 · Mark resistance** | The 08:35 candle reached 3,694.54 and closed at 3,688.41. The trader marked the upper blue line near **3,694.34**. |
| **2 · Define supply** | The 09:55 candle reached 3,694.04 and closed near its low. The following 10:00 candle was red. The purple zone matches the 09:55 candle’s range of **3,690.60–3,694.04**. |
| **3 · Wait for the return** | After dropping to 3,684.03, price returned to the zone at 10:38 and later reached 3,694.09. The trader looked for a red 1-minute close below an earlier candle after the touch. |

### Which red candle qualified?

Taking the 10:35–10:40 touch candle as the setup, the 10:40 minute is the reference. Comparing each subsequent red close with the preceding low gives a signal on minute 7. The 10:39 candle occurred inside the setup.

| Red candle (IST) | Close | Preceding candle’s low | Result |
| --- | ---: | ---: | --- |
| 10:39 | 3,689.05 | 3,688.45 | Excluded |
| 10:43 | 3,692.91 | 3,691.84 | Still $1.07 above |
| **10:46** | **3,691.04** | **3,692.80** | **Closed $1.76 below** |

The 10:46 candle closed at **10:47 IST**, still $0.44 inside supply. See the [nine MT5 candles from touch to confirmation](./05-confirmation-1m.csv).

### Stop and target

- **Stop** — The trader specified $2 above the upper blue line. Using 3,694.34 gives **3,696.34**. The drawing shows 3,696.40, a $0.06 difference.
- **Target** — The trader aimed for the next low. The lower blue line near **3,670.60** aligns with the 07:40 swing low of 3,670.48. Price crossed the nearer swing low of 3,684.03 at 11:14 and the marked lower line at 13:45. The highest bid from 10:47 through the target candle was 3,693.19.

**Connection to Trade 03** — These same three highs established the resistance used the following day. Trade 05 used the third test of the zone. Trade 03 waited for a return below the extended resistance line on 17 December.

*Source for Trade 05 — Trader’s original 5-minute screenshot and local MetaQuotes-Demo XAUUSD bid candles. Times refer to candle opens in Asia/Kolkata (UTC+5:30) unless specified. The trigger is a reconstruction. Actual fills and realized profit are unknown.*

---

## Trade 06 · Price rejection at a session high

**15 December 2026 · XAUUSD short · Tokyo high · New York retest · 5-minute rejection and 1-minute trigger**

The trader marked a session high and waited for a later test. Tokyo supplied the level in this example. The same setup can start with another session’s high, and the retest can happen in a different session.

[![The circled Tokyo high extends to the New York retest. The lower blue line marks a prior bounce and the preferred short target.](./06-session-rejection-5m.png)](./06-session-rejection-5m.png)

### From the level to the entry

| Time (IST) | Observation and decision |
| --- | --- |
| **13:15** | The 5-minute candle set Tokyo’s high at **3,711.75**. |
| **18:45–18:50** | Price reached 3,712.89 and closed back below the line at **3,710.45**. This 5-minute candle was green. Its close relative to resistance established the rejection. |
| **18:50–18:51** | The first new 1-minute candle was green, with a low of **3,709.26**. The trader waited for a red candle. |
| **18:51–18:52** | The red candle closed at **3,705.71**, $3.55 below the preceding low. The signal became available at **18:52**. |

The drawing marks entry at 3,710.58 and stop at 3,714.03. Waiting for the confirmation placed the signal $4.87 below that drawn entry. The trader did not specify a stop rule for this example.

### Two ways to exit

| Exit | Rule | What happened |
| --- | --- | --- |
| **Preferred · Prior rejection** | Exit at the lower blue line where price previously bounced. | The 19:24 minute reached **3,683.59**. |
| **Optional · Trail** | Hold until a 5-minute candle closes above the preceding candle’s high. | The 19:35 candle closed at **3,683.44** at 19:40, above the preceding high of 3,679.51. |

Price dipped to 3,672.35 in between. By the trailing signal, the difference from the fixed target was just **$0.15** in the short’s favor, about 16 minutes later.

**For later testing** — This reconstruction uses the preceding 1-minute low for entry and the preceding 5-minute high for the trailing exit. Using the previous close also gives the same entry here. For a trail active from entry, a previous-close comparison would instead exit at 19:00, before the target. Keep the two versions separate.

*Source for Trade 06 — Original 5-minute screenshot and [local MT5 candles](./06-session-rejection.csv) from the MetaQuotes-Demo XAUUSD bid feed. Times are Asia/Kolkata (UTC+5:30). Bid levels and candle closes describe the chart. Actual execution prices and profit remain unverified.*

---

## Trade 07 · Price rejection at a session low

**14–15 December 2026 · XAUUSD long · New York low · 5-minute rejection and 1-minute confirmation**

### Buy rules mirrored from Trade 06

1. **Mark the low.** Extend a prior session’s low to the right. Any session can supply the level. This example uses New York.
2. **Wait for the 5-minute rejection.** Price touches or dips below the marked low, then the candle closes back above it. Either candle color qualifies.
3. **Confirm on 1 minute.** Use the first fresh minute as the reference. Starting with the second, wait for a green candle to close strictly above the preceding 1-minute candle’s high.
4. **Choose the exit.** The preferred target is the prior rejection high. For the optional trail, exit on the first 5-minute close below the preceding 5-minute candle’s low.

[![New York’s low is extended in blue. Price briefly breaks below it, recovers and rallies to the upper blue line at 3,700.33.](./07-session-rejection-5m.png)](./07-session-rejection-5m.png)

### How the setup unfolded

| Time (IST) | Candle evidence |
| --- | --- |
| **14 Dec, 22:45–22:50** | The 5-minute candle set the available New York session low at **3,654.27**. |
| **15 Dec, 05:00–05:05** | The retest fell to **3,652.72**, $1.55 below the level. The red candle closed at **3,654.57**, $0.30 back above it. |
| **05:05–05:06** | The first fresh minute set a reference high of 3,656.69. |
| **05:06–05:07** | The second minute closed at **3,657.55**, above 3,656.69. The signal was available at **05:07**. |

The drawing marks entry at 3,654.54 and stop at 3,651.23. The entry matches the open of the first fresh minute, $3.01 below the revised signal. No general stop rule was supplied.

### Fixed target versus trailing from entry

| Exit | First qualifying event | Price change from confirmation |
| --- | --- | ---: |
| **Preferred · Prior rejection high** | The 08:46 minute traded through **3,700.33**, the upper blue line near the prior day’s 20:15 rejection high of 3,700.39. | +42.78 |
| **Optional · 5-minute trail** | At **05:35**, the 05:30 candle closed at **3,660.06**, below the 05:25 low of 3,663.09. | +2.51 |

The first pullback triggered the trail before the main rally. The fixed target captured $40.27 more price movement in this example. Trade 06 had only a $0.15 difference between exits. Two examples are too few to decide which exit is more reliable.

*Source for Trade 07 — Original 5-minute screenshot and [local MT5 candles](./07-session-rejection.csv) from the MetaQuotes-Demo XAUUSD bid feed. Times use Asia/Kolkata (UTC+5:30). The last available New York minute was 02:29. Price changes use chart levels before spread and slippage. Actual fills and profit are unknown.*

---

## Trade 08 · M pattern at resistance

**14 December 2026 · XAUUSD short · Two tests of the same level · 5-minute setup and 1-minute trigger**

### Sell rules mirrored from Trade 04

1. **Mark the first peak.** After price pulls away from a swing high, extend the resistance line. The 10:45 high was 3,715.19. The trader’s upper blue line sits near **3,715.37**.
2. **Wait for the second peak.** A 5-minute candle tests or trades through the line but fails to close above it. Both examples closed below. The rejection candle can be green or red.
3. **Wait for confirmation.** After the first fresh reference minute, a red 1-minute candle closing below the immediately preceding candle’s low gives the sell signal. The preceding candle can be either color.
4. **Target the prior swing low.** On a later return to the same resistance, use the swing low established by the intervening decline.

### 08A · First rejection

[![A second peak pierces the upper blue line before the decline reaches the lower blue line at 3,683.77.](./08a-m-pattern-5m.png)](./08a-m-pattern-5m.png)

The 12:30 candle reached **3,716.24** and closed at **3,713.47** at 12:35. The 12:36 red minute closed at 3,713.17, still above the preceding low of 3,712.83. The 12:37 candle cleared the preceding low, confirming the short at **12:38**. The marked target of 3,683.77 aligns with the 11 December swing low of 3,683.74.

### 08B · Return to the same resistance

[![The second chart shows both rejections. The right-hand short targets the new swing low formed after the first decline.](./08b-m-pattern-retest.png)](./08b-m-pattern-retest.png)

The first decline made a new low at **3,675.51** on the 16:05 candle. The 18:20 retest reached **3,718.10** and closed back at **3,713.65** at 18:25. The 18:26 red minute confirmed the short at **18:27**. The second screenshot has no price scale, so the target uses the MT5 low matching the lower blue line.

| Setup | Prior 1m low | Red 1m close | Signal available | Swing target | First target touch | Price drop from signal |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 08A | 3,712.99 | 3,712.46 | 12:38 | 3,683.77 | 15:49 | 28.69 |
| 08B | 3,712.67 | 3,711.72 | 18:27 | 3,675.51 | 20:39 | 36.21 |

**For later testing** — The preceding low is the bearish counterpart of Trade 04’s preceding high. Comparing against the preceding close instead would trigger 08A one minute earlier and leave 08B unchanged. The nearby 12:35 and 12:40 tests belong to the same downswing as 08A. The rally from the 16:05 low separates 08B. No general stop rule was specified.

*Source for Trade 08 — Two original screenshots and [local MT5 candles](./08-m-pattern.csv) from the MetaQuotes-Demo XAUUSD bid feed. All times are IST (UTC+5:30). Price drops are measured from confirmation closes to targets. Actual fills and profit are unknown.*

---

## Trade 09 · Short from supply to the last low before the break

**11 December 2026 · XAUUSD short · 5-minute chart · All times IST**

### Where the blue target line came from

The saved line starts at **02:25 at 3,692.41**. That is the exact lower wick of the final 5-minute candle before the gap in MT5 data. The previous New York session’s absolute low was **3,692.03** on the 02:20 candle, $0.38 lower. The line picks out the slightly higher of those two lows.

[![The lower blue line begins at the last candle before the break on the left. Price later crosses back above it near the center and returns to it on the right.](./09-target-origin-5m.png)](./09-target-origin-5m.png)

| Time | Why the level mattered |
| --- | --- |
| **02:25** | The wick reached 3,692.41 and the body closed at 3,693.01. The next available candle opened at 04:30 below the level. |
| **13:15–13:25** | The 13:15 candle pushed through the line but closed below it at 3,692.13. The 13:20 candle closed above it at 3,697.37. That was the first 5-minute close back above the line after the gap. |
| **19:50** | Price retested the top of the purple supply zone at 3,732.90. The blue target line below had remained untouched since the recovery. |
| **20:26** | The 1-minute bid low reached 3,692.35, crossing both the drawn TP and the blue line. |

### How the target relates to the short

The first rejection defined supply. The 19:05 red candle ranged from 3,725.77 to 3,732.83, closely matching the purple box. The later test reached the box’s upper edge and stayed below the 19:00 peak of 3,733.72.

[![The second test of the purple supply zone leads to a selloff through the lower blue line.](./09-supply-retest-5m.png)](./09-supply-retest-5m.png)

| Drawn entry | Drawn stop | Drawn TP | Blue line |
| ---: | ---: | ---: | ---: |
| 3,728.00 | 3,735.21 | **3,692.51** | **3,692.41** |

**For later testing** — The target matches the first return from above to a prior low that price had reclaimed. The TP sat $0.10 above that low. Keep this observation separate from a general rule to use the session minimum or a fixed buffer on every trade.

*Sources — Both original screenshots, the saved Tickspire drawing coordinates and [MT5 bid candles](./09-target-origin.csv). The coordinates establish the anchor. The reason for choosing it is inferred from the price action. A bid crossing alone cannot confirm the short’s exit fill.*

---

## Trade 10 · M pattern into support

**10 December 2026 · XAUUSD short · Tokyo session · All times IST**

The trader marked resistance, waited for a second 5-minute rejection, then looked for a red 1-minute candle to close below the preceding candle’s low. The intended exit was the next support.

[![The second peak briefly clears the blue resistance line. The selloff reaches the bottom of the green position drawing before continuing into the purple support zone.](./10-double-top-5m.png)](./10-double-top-5m.png)

### What made this a double top

- **10:20** — The first peak reached 3,802.34 near the saved blue line at **3,802.17**. Price pulled back to 3,795.22.
- **10:55–11:00** — The second peak reached **3,803.06**, $0.89 above resistance. The green 5-minute candle closed back below the line at **3,800.91**. The key was the failed close above resistance. The two highs differed by $0.72.

### Timing after the 5-minute close

| 1-minute confirmation | Preceding low | Red close | Signal available |
| --- | ---: | ---: | ---: |
| 10:59 · Inside the setup | 3,801.22 | 3,800.91 | Excluded |
| 11:00 · Reference minute | 3,800.53 | 3,794.76 | Excluded |
| 11:01 · Second minute | 3,792.09 | 3,793.25 | No break |
| 11:02 · Third minute | 3,793.25 | **3,792.27** | **11:03** |

The clarified rule gives the first qualifying close at 11:03, $8.64 below the simultaneous close initially considered. The exact fill is unknown.

### Which support did price reach?

The green position box ends near **3,765.30**, within the area between the 07:55 high of 3,765.93 and the 08:00 low of 3,764.57. The 13:25 minute reached 3,765.17. The box’s lower edge is estimated from the screenshot because the saved workspace has no matching short-position drawing.

The separate purple support zone spans **3,753.96–3,757.56**. Price first entered it at **13:40**, 15 minutes later. Preserve both levels for comparison. No fixed stop rule was specified.

*Sources — Original chart, saved Tickspire resistance and support coordinates, and [MT5 bid candles](./10-double-top.csv). Prices describe chart observations. Execution and profit remain unverified.*

---

## Trade 11 · Support rejection

**10 December 2026 · XAUUSD long · 5-minute support · 1-minute confirmation · All times IST**

The purple support zone from Trade 10 became the starting point for this long. The target was the earlier double top. The saved zone spans **3,753.96–3,757.56**. The upper blue line is at 3,802.17 and the drawn target is **3,802.33**.

[![Price returns to the purple support zone, recovers and rallies to the blue line at the earlier double top. A later selloff breaks through support on the right.](./11-support-rejection-5m.png)](./11-support-rejection-5m.png)

### A · Support holds

Wait for a 5-minute candle to test support and close back above the zone. Then look for a green 1-minute candle that closes above the preceding candle’s high. The trader targets the next supply zone or prior high.

| Time | What MT5 shows |
| --- | --- |
| **13:35–13:40** | The low of 3,758.12 matched the drawn entry but was still $0.56 above the zone. |
| **13:40–13:45** | The next candle dipped to 3,756.03 inside support and closed above it at 3,760.57. |
| **13:46–13:47** | The green minute closed at **3,762.20**, above the prior high of 3,761.78. The signal was available at **13:47**. |
| **18:55** | The minute high reached 3,803.96, crossing the target of 3,802.33. |

The 13:42 minute also closed at 3,762.20, while the 5-minute rejection was still forming. Waiting for the completed rejection gave the same signal price four minutes later. The confirmed close was **$4.08 above the drawn entry**. The drawing’s 3,752.94 stop is specific to this example.

### B · A strong close below support, followed by a reversal

The trader also considers a long after a strong red 5-minute close below the zone if buyers then reject the lower prices and form a **hammer or morning star**. As in Trade 01, the reaction after the break matters. Keep this separate from a normal test of support. Whether this branch also requires the 1-minute trigger or a full close back above the zone remains open.

**A later example to test, separate from the marked trade.** At 20:30 a red 5-minute candle closed at 3,746.44, below support. The 20:45 candle had a hammer-like shape. Its low was 3,748.22 and it closed at 3,754.69, inside the zone. The 20:50 reference minute set a high of 3,757.23. The next minute closed at 3,757.97 at **20:52**. Price then fell below the hammer low to 3,745.04 by 20:55. The 5-minute candle never closed back above the zone during that bounce.

*Source for Trade 11 — Original chart, saved Tickspire drawing coordinates and [MT5 bid candles](./11-support-rejection.csv). The later example uses history extending beyond the screenshot. The price observations do not establish actual fills or profit.*

---

## Trade 12 · Rejection at the Tokyo high

**9 December 2026 · XAUUSD short · All times IST · Original stop reached before TP**

The short moved in the intended direction, but buyers stepped in around **3,769.33** on the bid. The best ask was **3,769.48**, still $12.79 above the target. New York later broke through resistance and the stop. The chart’s late plunge came after the stop.

[![The circled Tokyo highs, the London breakout and reversal, and the New York rally through the marked stop.](./12-tokyo-high-5m.png)](./12-tokyo-high-5m.png)

### Did the circled area have low volume?

Yes for tick activity. I used the ten 5-minute bars starting from 09:40 through 10:25 as the circled cluster. They averaged **495.2 ticks**, down 36.8% from 783.9 in the preceding ten bars. The median for the same time window on the prior 20 complete trading days was 1,000.65. All 20 windows had higher activity.

The first rejection there still produced a decline. Low activity alone cannot explain why the later short missed TP. The feed reported zero real volume throughout this sample. [MT5 distinguishes tick counts from traded volume](https://www.mql5.com/en/docs/constants/structures/mqlrates).

### What the 5-minute candles showed

The hand-drawn blue line was **3,784.21**, $0.25 below Tokyo’s actual **3,784.46** high. Using those levels interchangeably changes the setup.

| Candle open | Observation |
| --- | --- |
| 15:25 | The high of 3,784.26 pierced the drawn line by $0.05 and missed the session high by $0.20. A line-only short could trigger at 15:32. |
| 15:30 | London traded through Tokyo’s high and closed at **3,786.67**, $2.21 above that high. This was a breakout close. |
| 15:35 | The next candle made a marginally higher high at 3,788.55 and closed at **3,784.16**, just $0.05 under the line. Its $1.69 upper wick was shorter than its $2.70 red body. |
| 15:40–15:43 | The first fresh minute was the reference. The second was green. The third closed red at **3,781.44**, below 3,781.51 by $0.07. The first bid after confirmation was **3,781.48**. |
| 17:55 | The decline stalled. The lower target of **3,756.69** was near the earlier London low of 3,757.07. |
| 20:00 | A new green 5-minute candle broke through the stop during its formation. It closed at 3,791.61. Waiting for this close to exit would have been too late. |

### Could the short have exited at breakeven?

Yes, approximately, if the stop had moved to entry after a favorable move. The table uses the same 3,789.99 stop and 3,756.69 target for each independent replay. One R is the distance from that row’s entry to the stop.

| Entry assumption | Best move | First +1R | First ask back at or above entry after +1R |
| --- | ---: | --- | --- |
| Earlier line-only signal · 3,782.90 | 1.89R | 16:01 | 16:15 at 3,782.90 |
| Drawing · 3,784.13 | 2.50R | 15:55 | 16:17 at 3,784.15 |
| After 5m return and 1m confirmation · 3,781.48 | 1.41R | 17:39 | 18:44 at 3,781.55 |

The drawing reached 2R at 17:40. The confirmed entry never reached 2R. With the trader’s stated $6 per $1 move at 0.06 lots, that confirmed entry risked **$51.06** to the drawn stop before additional costs. This exceeds the $50 limit even at the smallest requested size.

The unmodified stop was first crossed at **20:02:31**. The ask first reached TP at **00:30:08 on 10 December**. [MT5 checks short stops and targets against the ask](https://www.metatrader5.com/en/terminal/help/trading/general_concept). These are quote replays before commission, slippage and latency. They cannot establish an actual fill or exact net breakeven.

### Alternative to test · Upper-wick reversal

After a strong 5-minute close above resistance, watch the next 5-minute candle for a higher high, a small body near the low and a long upper wick. Either color qualifies. After it finishes, skip its internal minutes, use the first new minute as reference and wait for a subsequent red close below the previous minute’s low.

The 15:35 candle failed even a simple upper-wick-longer-than-body check. The 20:05 candle had no upper wick. Neither demonstrates the proposed pattern. The exact shape threshold remains open. The later price drop cannot establish that this hypothetical entry would have won.

### How often did London cross Tokyo’s range?

I froze Tokyo’s high and low at 18:00 Tokyo time, then checked only later 5-minute bars through 17:00 London time. A cross requires a trade beyond the boundary. A quick return requires a close back through that boundary on the first crossing candle or the next candle within the window.

| Event | 4,692 complete weekdays, Feb 2007–8 Dec 2026 | 240 complete weekdays in 2026 through 8 Dec |
| --- | ---: | ---: |
| Either side crossed before New York opened | 66.8% | 50.8% |
| Either side crossed by London close, including New York overlap | 93.2% | 85.4% |
| Either side crossed and quickly returned by London close | 62.9% | 55.8% |
| Tokyo high crossed and quickly returned by London close | 36.1% | 29.2% |

These are price events in the local feed. A cross alone gives no evidence of which orders were triggered or whether a trade would be profitable.

**Evidence** · [MT5 candles](./12-tokyo-high.csv) · [Bid and ask events](./12-quote-events.csv) · [Session results by date](./12-london-history.csv) · [Timing audit](./confirmation-timing.csv) · [Candle checks](./check-trade-12.mjs) · [Quote replay](./replay-trade-12.py)

---

## Trade 13 · London or New York sweeps the Tokyo low

**8 December 2026 · XAUUSD long · London and New York overlap · All times IST**

The trader waits for a move below the completed Tokyo low, a 5-minute rejection and then a green 1-minute close above the preceding candle’s high. The target in this example was the earlier London swing high.

[![The Tokyo range on the left and the later sweep of its low during the London and New York overlap.](./13-tokyo-overview-5m.png)](./13-tokyo-overview-5m.png)

### Why this candle mattered

Tokyo’s low was **3,761.46**. The 18:55 candle broke through it and closed at 3,759.86. The **19:00–19:05** candle made a deeper low at **3,757.12**, then recovered $2.48 from that low. Its body was only $0.24. It had wicks on both sides and closed at **3,759.60**, still below Tokyo’s low. This distinguishes the rejection from the later 5-minute close back inside the range.

### The first eligible buy

| Fresh minute | What happened |
| --- | --- |
| 1 · 19:05 | The first green candle closed back above Tokyo’s low. It set the reference only. |
| 2 · 19:06 | The red candle failed to confirm. Its high of 3,763.14 became the new reference. |
| 3 · 19:07 | The green candle closed at **3,764.85**, $1.71 above the previous high. The buy signal was available at **19:08**. |

[![The break below the Tokyo low and recovery toward the earlier London high, shown with the trader’s original position drawing.](./13-tokyo-sweep.png)](./13-tokyo-sweep.png)

The 16:40 and 16:45 London highs were 3,787.48 and 3,787.47. The drawing targeted **3,787.67**. The first bid through that target was 3,787.70 at **20:04:05**, before any stop touch.

| Entry basis | Entry | Drawn stop | Target | Reward / risk | Risk at 0.06 lots |
| --- | ---: | ---: | ---: | ---: | ---: |
| Position drawing | 3,761.59 | 3,755.54 | 3,787.67 | 4.31R | $36.30 |
| First ask after the rejection signal, 19:08 | 3,765.01 | 3,755.54 | 3,787.67 | **2.39R** | **$56.82** |
| Alternate rule requiring a 5m close back inside Tokyo, 19:19 | 3,764.11 | 3,755.54 | 3,787.67 | 2.75R | $51.42 |

**Risk decision** — Both confirmed variants exceeded the $50 cap at the smallest permitted lot size using the drawn stop. Count this as a signal that reached its target but skip it in a risk-constrained backtest. The estimates use the trader’s stated conversion of $6 per $1 move at 0.06 lots, before commission and slippage. The drawn stop is specific to this example.

**Timing alternative** — If a completed 5-minute recovery is required, the 19:05 bar closed at 3,764.80 at 19:10. Starting a fresh count then, minute 9 gave the first qualifying close at 19:19. The earlier 19:08 result uses the small-bodied rejection candle alone.

### Image 2 · A similar bounce just above the low

[![The separate 1-minute close-up with a New York range of 158.97.](./13-rejection-detail.png)](./13-rejection-detail.png)

The 158.97 New York range and the 1-minute sequence match **4 December**. On that date the New York low was 3,630.83, $0.25 **above** Tokyo’s 3,630.58 low. Using the 18:40 rejection candle, the second fresh minute confirmed at 18:47. Keep this as a comparison for a near touch. It did not meet the strict sweep condition.

**Evidence** · [MT5 candles for both dates](./13-tokyo-sweep.csv) · [December 8 quote replay](./13-quote-events.csv) · [Signal timing](./confirmation-timing.csv). These are historical quotes. Actual fills and profit are unknown.

## Review of Trades 14 to 27

**26 November to 8 December 2026 · XAUUSD · All times in IST**

The 14 screenshots contain 14 new position drawings. Images 3, 6 and 14 each contain two trades. Images 4 and 5 cover the same reversal. Images 8 and 9 are identical copies of 6 and 7. The buy on the far right of image 1 is already Trade 13. The close-up in Trade 13 also belongs to the 4 December example now documented as Trade 18.

### How the entries were reconstructed

The saved drawings supply the entry, stop and target to the cent. The left edge of a box can precede the actual price test. I inferred the five-minute reaction from the marked swing, wick and close. Each entry below names that candle by **opening time**. I also replayed a second plausible starting candle for each example to show where the interpretation matters. Those comparisons never add trades to the count.

After the setup closes, the first fresh minute sets the reference. From minute 2 onward, a green close above the preceding high confirms a buy and a red close below the preceding low confirms a sell. The replay uses the first recorded quote at or after that close. Buys enter at ask and exit at bid. Sells enter at bid and exit at ask. This follows [MetaTrader 5’s price conventions](https://www.metatrader5.com/en/terminal/help/trading/general_concept). Both drawn exits stay fixed. Each path ends at the first stop or target crossing, including for setups the risk rule would skip.

### Which entries fit the plan?

**Five of the 14** fit the $50 risk ceiling and at least 2R at 0.06 lots. The same five fit a $45 ceiling at that size. Four reached their drawn target first. Trade 23 crossed the stop first after trading above 3R. These are selected charts with inferred signals, so the counts describe this set only. Actual orders, fills and profit are unknown.

The risk column uses $6 per $1 move at 0.06 lots. The size ranges use 0.01 steps up to 0.10 lots under the $50 ceiling. Estimates use the observed bid and ask and exclude commissions, latency and additional slippage. A gap can exceed the planned loss. Times marked +1 fall on the next calendar day. This set has at most two new drawings per day, so the four-trade limit never binds here.

| Trade | Side | Drawn entry | First quote | Stop | Target | Risk | Reward | Lots that fit | First crossing |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| [14](#trade-14--tokyo-double-top) | Sell | 3,789.35 | 3,788.44 | 3,791.98 | 3,769.31 | $21.24 | 5.40R | **0.06–0.10** | TP 18:03 |
| [15](#trade-15--overnight-demand) | Buy | 3,762.61 | 3,768.63 | 3,759.45 | 3,783.98 | $55.08 | 1.67R | Skip | TP 06:46 |
| [16](#trade-16--repeated-defence-of-a-low) | Buy | 3,756.21 | 3,756.84 | 3,752.02 | 3,781.22 | $28.92 | 5.06R | **0.06–0.10** | TP 13:37 |
| [17](#trade-17--new-york-sweeps-a-london-high) | Sell | 3,783.27 | 3,779.83 | 3,789.22 | 3,750.67 | $56.34 | 3.11R | Skip | TP 22:58 |
| [18](#trade-18--two-sessions-share-a-low) | Buy | 3,635.67 | 3,637.40 | 3,628.02 | 3,753.96 | $56.28 | 12.43R | Skip | TP 21:37 |
| [19](#trade-19--tokyo-retests-overnight-demand) | Buy | 3,642.30 | 3,647.67 | 3,636.11 | 3,669.63 | $69.36 | 1.90R | Skip | TP 07:33 |
| [20](#trade-20--london-tests-a-higher-base) | Buy | 3,651.72 | 3,653.74 | 3,644.64 | 3,690.39 | $54.60 | 4.03R | Skip | TP 15:24 |
| [21](#trade-21--new-york-demand-holds-twice) | Buy | 3,641.39 | 3,643.09 | 3,635.89 | 3,665.18 | $43.20 | 3.07R | **0.06** | TP 00:51 +1 |
| [22](#trade-22--tokyo-w-with-a-sweep) | Buy | 3,573.85 | 3,576.01 | 3,570.28 | 3,609.47 | $34.38 | 5.84R | **0.06–0.08** | TP 10:50 |
| [23](#trade-23--weak-first-reaction-and-a-gap) | Buy | 3,597.11 | 3,599.51 | 3,594.01 | 3,635.20 | $33.00 | 6.49R | **0.06–0.09** | SL 04:30 +1 |
| [24](#trade-24--green-candle-at-resistance) | Sell | 3,667.92 | 3,668.26 | 3,677.80 | 3,624.11 | $57.24 | 4.63R | Skip | TP 20:38 |
| [25](#trade-25--monday-double-top) | Sell | 3,680.54 | 3,684.50 | 3,704.94 | 3,615.56 | $122.64 | 3.37R | Skip | TP 19:38 |
| [26](#trade-26--from-supply-to-demand) | Sell | 3,601.38 | 3,597.35 | 3,607.97 | 3,557.45 | $63.72 | 3.76R | Skip | TP 16:06 |
| [27](#trade-27--a-new-buy-at-the-short-target) | Buy | 3,558.75 | 3,560.36 | 3,550.45 | 3,579.98 | $59.46 | 1.98R | Skip | TP 20:01 |

### What the examples add to the playbook

- **Pick the level before reading the candle.** The first swing shows where the market turned. A later visit supplies the setup. Trade 14 uses a lower high inside Tokyo. Trades 18 and 26 turn inside or near an area without breaking the session extreme. Trades 17 and 24 push through a high and close back below it. Keep these patterns separate when testing.
- **Read the close in context.** The green candles in 17 and 24 leave long upper wicks and close under resistance. The red candle in 19 closes back above demand. Colour matters on the one-minute trigger. The five-minute candle shows how much of the move the market gave back.
- **A good level can leave too little room.** In 15, 19 and 27, confirmation pushed the reward below 2R. In 24 and 25, even the drawn entry risked more than $50 at 0.06 lots. The marked stops stay intact throughout the replay.
- **Separate the entry from the exit plan.** All five qualifying paths crossed 3R before either original exit. Only four reached the larger marked objective. Trade 23 makes this distinction measurable. A fixed 3R exit and a structural target are separate rules to compare on unseen days.

### Did price return after confirmation?

Of the nine skipped signals, **five** later offered the marked price or better on the correct side of the spread while the original exits were still untouched. Each of those five drawings met the two limits at 0.06 lots. The times below are observations, and the review gives no credit for a hypothetical fill. A prospective test would need to define the entry level, order expiry and cancellation rule in advance.

| Trade | First return IST | Observed quote | Risk at the drawn price | Reward at the drawn price |
| --- | --- | ---: | ---: | ---: |
| 17 | 20:34:47 | Bid 3,783.29 | $35.70 | 5.48R |
| 18 | 18:50:49 | Ask 3,635.18 | $45.90 | 15.46R |
| 20 | 14:17:27 | Ask 3,651.72 | $42.48 | 5.46R |
| 26 | 11:07:47 | Bid 3,601.41 | $39.54 | 6.67R |
| 27 | 16:26:31 | Ask 3,558.51 | $49.80 | 2.56R |

### Evidence and reproduction

The local MetaQuotes-Demo XAUUSD archive matched **11,715 one-minute bid candles** rebuilt from tick updates. Those candles also matched **2,343 five-minute candles** across nine broker dates. The extra date, 27 November, contains the reference low for Trade 25. The files preserve the [drawing inputs](./14-27-levels.csv), [five-minute context and one-minute triggers](./14-27-bars.csv), [both timing interpretations](./14-27-replay.csv) and [timestamped bid and ask events](./14-27-events.csv).

From the project root, run `.venv\Scripts\python.exe research/xau-trade-journal/replay-trades-14-27.py --check` to verify the saved files against the local history. Add `--drawings` to compare the frozen levels with the original chart objects while they are still on the chart. The [replay script](./replay-trades-14-27.py) opens the database read-only.

## Trade 14 · Tokyo double top

**8 December · Sell · Image 1 · Fits**

[![A short at the second visit to an internal Tokyo high, with the earlier pair of lows marked as the target.](./14-tokyo-high-retest.png)](./14-tokyo-high-retest.png)

**Why here?** Tokyo had already printed 3,793.20 at 07:35. The blue line marks the **lower 09:20 high at 3,790.33**. That rally failed and the market fell toward the 10:50–10:55 lows. At 12:30 the second rally reached 3,790.71, just $0.38 through the chosen high. The candle stayed green but closed back below the line at 3,789.35. This is an M pattern within the range.

**Confirmation.** The 12:35 minute set the reference. Minute 2 closed red at 3,788.35 below 3,788.78. The **12:37 bid was 3,788.44**. Requiring the next red five-minute candle would delay the signal to 12:46 and reduce the reward from 5.40R to 2.47R.

**Exit.** The target matches the 10:55 low of 3,769.31, just above the 10:50 low of 3,769.11. Price moved 1R, then the ask rallied to 3,790.46 before the eventual decline. Moving the stop to entry at 1R would have closed this example early. The original 3,791.98 stop survived.

## Trade 15 · Overnight demand

**8 December · Buy · Image 2 · Skip on risk and reward**

[![Tokyo returns to the prior New York demand zone and climbs to the earlier Tokyo swing high.](./15-overnight-demand.png)](./15-overnight-demand.png)

**Why here?** The 00:50 low of 3,760.17 sits inside the marked 3,760.09–3,762.45 base. The preceding New York rally left that base and made higher highs. During Tokyo, a sequence of falling candles brought price back. The 06:20 candle stopped at 3,762.61, still about $0.16 above the shaded zone. At 06:25 price entered it, touched 3,761.46 and closed at 3,762.63, just above the upper edge.

**Confirmation.** Starting after the 06:25 doji, minute 3 closed green at 3,768.32 above 3,767.88. The **06:33 ask was 3,768.63**. Starting at the preceding near touch would give 06:27 at 3,763.03, but that counts minutes inside the candle that actually tested demand.

**Exit.** The target of 3,783.98 tracks the 05:45 high of 3,783.94. The first confirmed entry left 1.67R and risked $55.08. The lowest subsequent bid before the target was 3,766.60. There was no second chance at the marked buy price on that move.

## Trade 16 · Repeated defence of a low

**7 December · Buy · Image 3, left · Fits**

[![Two independent positions on 7 December, a Tokyo buy at the morning low and a New York sell at an earlier London high.](./16-17-tokyo-low-and-london-high.png)](./16-17-tokyo-low-and-london-high.png)

**Why here?** A lower wick at 07:20 reached 3,754.58 and preceded a rally to 3,781.29. The marked level is 3,754.47. The 11:10, 11:15 and 11:20 candles all traded below it and closed above it. I used the deepest probe visible by the box’s 11:25 start. The 11:20 candle reached 3,753.18 and closed at 3,756.33.

**Confirmation.** This is the clearest example of the rolling reference rule. The first eight fresh minutes produced no qualifying close. Minute 9 closed green at 3,756.81 over 3,756.34, giving an **11:34 ask of 3,756.84**. The first test at 11:10 also produced a signal at 11:17 at the same ask. Both readings describe one defended area.

**Exit.** The target of 3,781.22 sits $0.07 below the 08:30 swing. After the later signal the lowest bid was 3,756.61, just $0.23 below the quote. This setup retained 5.06R even after the wait.

## Trade 17 · New York sweeps a London high

**7 December · Sell · [Image 3, right](./16-17-tokyo-low-and-london-high.png) · Skip on risk**

**Why here?** The 15:45 and 15:50 highs of 3,784.77 and 3,784.19 formed a ceiling around the 3,784.70 line. The 20:20 rally stopped short. At 20:25 a green candle pushed to 3,789.08 and closed at 3,783.31. Its $5.77 upper wick showed how far the push had reversed by the close.

**Confirmation.** Minute 2 closed red at 3,779.83 below 3,782.77. The **20:32 bid was 3,779.83**. The drawn stop of 3,789.22 sat just $0.14 above the bid wick. From the confirmed quote the risk was already $56.34. Waiting for the 20:30 candle would raise it to $65.10.

**Exit.** The target exactly matches the 19:00 low of 3,750.67, already visible before the surge. The bid returned to 3,783.29 at 20:34:47. That return explains why the marked 5.48R and the first confirmed 3.11R can both describe this move.

## Trade 18 · Two sessions share a low

**4 December · Buy · Images 4 and 5 · Skip on risk**

[![The fall from the Tokyo high, a low during the Tokyo and London overlap and a later New York recovery.](./18-session-lows.png)](./18-session-lows.png)

**Why here?** The 13:30 low of 3,630.58 occurred during the Tokyo and London overlap. Both session boxes inherit the same print. Counting it twice would overstate the evidence. New York provided the independent test. The 18:40 low at 3,630.83 held **$0.25 above** the earlier low. This is a near-touch W. Trade 13 crossed its prior low.

[![Close-up of the two tests and the sharp 19:00 expansion on 4 December.](./18-session-lows-detail.png)](./18-session-lows-detail.png)

**Confirmation.** The 18:40 red candle recovered $2.16 from its low. Minute 2 closed green at 3,637.14 over 3,635.43. The **18:47 ask was 3,637.40**, risking $56.28. Waiting for the 18:45 green five-minute close produced a similar $55.86 exposure. The ask returned to 3,635.18 at 18:50:49.

**Exit.** The 3,753.96 objective sits $0.28 below the 06:35 Tokyo high. The 19:00 minute alone opened at 3,638.55 and closed at 3,690.85. That exceptional $52.30 candle accounts for much of the move. The full target took until 21:37. Keep this example separate when estimating typical follow-through.

## Trade 19 · Tokyo retests overnight demand

**3 December · Buy · Images 6 and 8, left · Skip on risk and reward**

[![The earlier Tokyo demand zone on the left and a later higher zone during the London overlap.](./19-20-two-demand-zones.png)](./19-20-two-demand-zones.png)

**Why here?** The 3,637.32–3,642.10 box contains the 05:40 low of 3,637.73 and the 06:30 low of 3,638.13. The second low led to a close at 3,650.38. At 07:05 the next dip held higher at 3,640.35. The candle was red but closed at 3,642.30, back above the top of demand.

**Confirmation.** Minute 2 closed green at 3,647.49 over 3,644.42. The **07:12 ask was 3,647.67**, $5.37 above the drawing. Even the earlier 06:50 reaction would have led to a $61.02 risk at 07:02.

**Exit.** The 02:10 high of 3,669.63 was already visible from the preceding New York session. The drawing offered 4.42R. Confirmation left 1.90R and $69.36 risk. The lowest bid afterwards was 3,643.98 before the target, above the marked entry.

## Trade 20 · London tests a higher base

**3 December · Buy · [Images 6 and 8, right](./19-20-two-demand-zones.png) · Skip on risk**

**Why here?** By 11:30 the market had formed a higher low at 3,645.47 and rallied to 3,690.29. This created a new 3,645.29–3,651.98 demand zone above Trade 19. At 14:00 a red candle closed only $0.01 off its low. The next candle reached 3,647.85, recovered $3.37 and closed green at 3,651.22. I used that 14:05 rejection, which still closed inside the box.

**Confirmation.** Minute 2 closed at 3,653.70 above 3,652.93. The **14:12 ask was 3,653.74**. Counting from the first touch instead gives a fifth-minute signal at 14:10 with $41.34 risk. That earlier count uses the very minutes forming the rejection. The choice of five-minute candle changes eligibility.

**Exit.** The 3,690.39 target extends $0.10 above the 12:15 peak. First-quote risk was $54.60. The ask returned to the marked 3,651.72 at 14:17:27, before the later push through the prior high.

## Trade 21 · New York demand holds twice

**2 December · Buy · Images 7 and 9 · Fits**

[![A return to the New York demand area, a second dip after the signal and a rally into the earlier rejection high.](./21-new-york-demand.png)](./21-new-york-demand.png)

**Why here?** The 20:55 low was 3,636.44. The next candle held at 3,637.22 and closed above the 3,637.03–3,641.43 box. The stop of 3,635.89 covers even the earlier wick. The drawing begins at 22:00, when the low was still 3,643.00. The actual return came at 22:05. The 22:10 green candle held 3,639.52 and closed back above the zone at 3,641.81.

**Confirmation.** Minute 4 closed at 3,642.93 over 3,642.01. The **22:19 ask was 3,643.09**. Starting from the first contact at 22:05 would have produced a 22:12 entry. Both readings fit the limits.

**Exit.** A second dip to 3,639.02 at 22:40 took out the reaction low while leaving the base intact. A stop immediately below the reaction candle would have been vulnerable. The original stop survived and the bid crossed 3,665.18 at 00:51, near the 20:20 rejection high of 3,665.45. Only 0.06 lots fits the $50 cap at the confirmed quote.

## Trade 22 · Tokyo W with a sweep

**2 December · Buy · Image 10 · Fits**

[![A second low just below the first, followed by a recovery to the high printed after the session break.](./22-tokyo-w.png)](./22-tokyo-w.png)

**Why here?** The 07:40 candle set the first low at 3,571.62 and the rebound reached 3,582.85. The 08:40 low of 3,571.84 was still $0.22 above the first low. The **08:45** candle actually swept it, traded to 3,570.75 and closed green at 3,573.94. Its recovery above the old low completes the second leg of the W.

**Confirmation.** Minute 3 closed at 3,575.69 over 3,575.47. The **08:53 ask was 3,576.01**. An 08:48 entry would have required using minutes inside the sweep candle. The drawn 3,570.28 stop was only $0.47 beneath the sweep.

**Exit.** The target extends beyond the middle of the W. The blue line matches the 04:40 high at 3,609.72, near the last pre-break close of 3,609.97. The mark at 3,609.47 leaves $0.25 before that high. The bid crossed it at 10:50.

## Trade 23 · Weak first reaction and a gap

**1 December · Buy · Image 11 · Fits at entry, stop crossed after the quote gap**

[![The trader’s poor-rejection annotation at the London low, a rally and the next opening bid below the stop.](./23-weak-rejection.png)](./23-weak-rejection.png)

**Why the first test looked weak.** The 21:45 London low was 3,597.18. At 23:25 the market fell to 3,597.03 and closed at 3,597.11. That is only $0.08 off the low of a $5.02 candle. The marked entry tracks this close. At 23:30 price pushed lower to 3,595.89 and then closed back above support at 3,598.84. I used this latter candle for the rejection.

**Confirmation.** Minute 3 closed green at 3,599.44 above 3,598.09. The **23:38 ask was 3,599.51**. The weaker 23:25 interpretation would signal at 23:32 at 3,600.65. Both paths crossed the same original stop, but only the later entry had enough room to reach 3R before the gap.

| Time on 2 December | What the bid did |
| --- | --- |
| 00:20:54 | Reached 3,610.51, or 2R from the 23:38 quote. |
| 01:23:03 | Reached 3,616.31, or 3R. |
| 02:12:38 | Peaked at 3,620.21, about 3.76R. The drawn 3,635.20 target was still $14.99 away. |
| 02:29:59 | Last recorded bid before the break was 3,609.97. |
| 04:30:00 | First recorded bid was 3,591.02, $2.99 below the 3,594.01 stop. The simultaneous ask was 3,626.31. |

**What failed.** The chart annotation correctly calls attention to the first candle’s weak recovery. The subsequent rally shows that this alone cannot explain the outcome. Keeping the distant objective through the break left the position exposed to a sharp bid change. At the first returning bid, the implied loss at 0.06 lots was **$50.94** against $33 planned. The fill is unknown. The screenshot crops the target and no blue target line identifies its exact origin, so the review uses the saved position value.

## Trade 24 · Green candle at resistance

**1 December · Sell · Image 12 · Skip on risk**

[![The annotated green rejection candle above the earlier London ceiling, with a target near the Tokyo swing low.](./24-green-rejection.png)](./24-green-rejection.png)

**Why here?** The 17:05 and 17:10 highs of 3,669.82 and 3,670.12 bracketed the 3,669.90 line. The 18:00 candle opened at 3,665.70, pushed to 3,677.37 and closed at 3,668.37. Its green body measured $2.67 and its upper wick **$9.00**. The close back under the ceiling explains the annotation about a strong green rejection.

**Confirmation.** The first minute at 18:05 was red and served only as the reference. Minutes 2–5 failed. Minute 6 closed red at 3,668.25 below 3,668.39, giving an **18:11 bid of 3,668.26**. The 3,677.80 stop was only $0.43 above the wick but $9.54 from the quote.

**Exit.** The target of 3,624.11 sits above the 11:30 Tokyo low of 3,623.72. The earlier dip to 3,627.02 missed it and price bounced to 3,654.08 before the final decline. Even the marked entry risked $59.28 at 0.06 lots. This is a clear rejection with a stop too far away for the stated budget.

## Trade 25 · Monday double top

**30 November · Sell · Image 13 · Skip on risk**

[![A pre-Tokyo high tested again after Tokyo opened, with a target near the previous Friday’s low.](./25-monday-double-top.png)](./25-monday-double-top.png)

**Why here?** Monday’s 04:55 high at 3,703.20 formed before Tokyo opened. After a pullback, the 06:30 candle reached 3,704.59, $1.39 above that high, then closed green at 3,695.63. It left an $8.96 upper wick. This is the same rejection principle as Trade 24 across the session boundary.

**Confirmation.** Minute 3 closed red at 3,684.41 below 3,684.49. The **06:38 bid was 3,684.50**. The large red 06:35 candle had two more minutes to run. Waiting for that whole red candle instead would have delayed confirmation to minute 16 at 06:56. Both readings exceeded $120 risk at 0.06 lots.

**Exit.** The nearest visible historical explanation for 3,615.56 is Friday 27 November’s 21:20 low at 3,615.97. The target extends $0.41 through it. The intent is inferred. At 3,704.94 the stop is just $0.35 above Monday’s extreme, yet the distance from the signal is $20.44. This is the widest confirmed stop in the set.

## Trade 26 · From supply to demand

**26 November · Sell · Image 14, first position · Skip on risk**

[![The two positions on 26 November, first a short from Tokyo supply and then a separate buy from the earlier demand area.](./26-27-supply-to-demand.png)](./26-27-supply-to-demand.png)

**Why here?** The 08:10 high of 3,607.20 was followed immediately by a red candle that closed at 3,594.95. The shaded supply area covers 3,603.56–3,607.06. At the 10:55 start of the drawing, the high was only 3,601.38. Price first reached supply at 11:04, inside the 11:00 candle. It reached 3,605.13 and closed at 3,603.48, barely under the zone. The old high remained intact.

**Confirmation.** Minute 2 closed red at 3,597.35 below 3,598.79. The **11:07 bid was 3,597.35**. Waiting for the 11:05 red five-minute bar would give 11:12 at 3,592.85 and $90.72 risk. The bid instead bounced to 3,601.41 just 47 seconds after the primary signal, revisiting the mark.

**Exit.** The target of 3,557.45 sits at the upper edge of the old demand zone, well above the 06:30 low of 3,551.17. The ask crossed it at 16:06:12. At this point the short objective had been met. The next long needed its own evidence.

## Trade 27 · A new buy at the short target

**26 November · Buy · [Image 14, second position](./26-27-supply-to-demand.png) · Skip on risk and reward**

**Why here?** The 06:30 low at 3,551.17 and the 07:15 higher low at 3,554.34 explain the 3,551.07–3,557.44 demand area. The first dip into it after Trade 26 continued down. At 16:15 price held at 3,552.10 and recovered to close green at 3,555.90. The recovery was inside the box. The next five-minute candle closed above it at 3,558.75, exactly the drawn entry.

**Confirmation.** Starting after the 16:15 rejection, minute 6 closed at 3,560.21 above 3,559.61. The **16:26 ask was 3,560.36**. That left 1.98R and $59.46 of risk. Requiring a full five-minute close above the zone delays the signal to 16:32 and restores 2.25R, but risk remains $54.60.

**Exit.** The target at 3,579.98 tracks the 11:50 bounce high at 3,580.19. This nearer barrier had already formed during the short. The 16:26:31 ask of 3,558.51 briefly offered a return to the marked entry. At the drawing’s price the stop left only $0.20 of spare risk at 0.06 lots before additional costs. The bid reached the objective at 20:01.

[Return to the comparison](#review-of-trades-14-to-27)

## Zone study for Trades 28 to 36

**9–23 November 2026 · XAUUSD · IST · 5-minute context and 1-minute confirmation**

Trade 33 shows the practical difference between a line and a zone. A seller waiting for exactly **3,905.74** would have missed the marked turn by $0.59. The rally reached **3,905.15** inside an earlier upper wick, gave nearly all of that five-minute advance back, then broke the previous one-minute low. The zone identified where to watch. The candle sequence supplied the timing.

### How to draw the area before the return

1. **Start at the departure.** Find a rally or decline that moved away from a small cluster and cleared a nearby swing or candle range. Trace it back to the last low or high that price defended. A long wick in the middle of an ongoing range gives less information on its own.
2. **Mark the outer edge at the original extreme.** Use the lowest low of the base for demand and the highest high for supply. If adjacent candles rejected the same area, include the cluster of wicks. Stop at the candles that were already visible when price left.
3. **Mark the inner edge where bodies turned.** For one clear rejection candle, shade the lower wick from the low to the lower of open and close for demand. Shade the upper wick from the higher of open and close to the high for supply. For a cluster, look for the repeated body edge at the start of the move away. Trade 28 is a cluster. Trade 33 has a clear single wick.
4. **Freeze the area after the departure.** Extend it to the right. Record a return inside the box, a brief sweep beyond it, or a close through it separately. A later sweep can inform the stop. Moving the old box to include that sweep would hide the difference between these patterns.
5. **Time the entry separately.** Finish the chosen five-minute reaction. Skip every minute inside it. The first new minute sets the reference. From minute 2 onward, compare each green close with the previous high for a buy or each red close with the previous low for a sell. A touch alone is a different entry model. Recalculate risk from the quote available after the trigger.

The six existing purple rectangles below use the chart’s saved values. I reconstructed the three missing areas with the single-wick rule. They are **candidate boundaries**. Selecting the original swing and deciding which five-minute reaction to count still require judgment. The diagrams use the same price scale on both sides and end at the chosen reaction, before any subsequent one-minute signal. Purple triangles identify the source and the test. The dashed blue line preserves the original reference where the rectangle was missing.

| Reconstructed zone | 5m source | Outer edge | Inner edge | Later test |
| --- | --- | ---: | ---: | --- |
| [29 · Demand](#trade-29--tokyo-demand-below-the-line) | 20 Nov 08:50 | Low 3,517.31 | Close 3,518.94 | Swept to 3,514.45 and closed above the band |
| [32 · Supply](#trade-32--new-york-sweeps-tokyo-supply) | 17 Nov 11:05 | High 3,886.69 | Open 3,886.13 | Swept to 3,890.93 and closed below the band |
| [33 · Supply](#trade-33--a-turn-inside-the-wick) | 13 Nov 12:30 | High 3,905.82 | Open 3,900.62 | Turned inside the band at 3,905.15 |

### The nine positions

Images 5 and 6 are identical. Image 4 includes the short from image 3 and an earlier short. Image 9 contains two separate decisions. The review counts each position drawing once. The times below mark when confirmation became available. A buy uses the first ask and exits on bid. A sell uses the first bid and exits on ask. Stops and targets come from the drawings. Risk uses 0.06 lots, or $6 per $1 move, before commissions and slippage.

| Trade | Side | Drawn entry | Signal | First quote | Stop | Target | Risk | Reward | $50 and ≥2R |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| [28](#trade-28--the-move-leaves-without-a-retest) | Buy | 3,615.60 | 19:27 | 3,645.21 | 3,611.18 | 3,672.22 | $204.18 | 0.79R | Skip |
| [29](#trade-29--tokyo-demand-below-the-line) | Buy | 3,521.52 | 10:53 | 3,523.12 | 3,512.04 | 3,589.86 | $66.48 | 6.02R | Skip |
| [30](#trade-30--the-lower-of-two-supply-zones) | Sell | 3,737.54 | 13:06 | 3,733.93 | 3,744.84 | 3,693.32 | $65.46 | 3.72R | Skip |
| [31](#trade-31--the-earlier-tokyo-ceiling) | Sell | 3,753.49 | 07:32 | 3,751.57 | 3,759.83 | 3,714.34 | $49.56 | 4.51R | **Fits** |
| [32](#trade-32--new-york-sweeps-tokyo-supply) | Sell | 3,883.44 | 21:17 | 3,881.29 | 3,892.24 | 3,854.95 | $65.70 | 2.41R | Skip |
| [33](#trade-33--a-turn-inside-the-wick) | Sell | 3,901.50 | 15:45 | 3,901.04 | 3,906.65 | 3,886.45 | $33.66 | 2.60R | **Fits** |
| [34](#trade-34--the-low-shared-by-london-and-new-york) | Buy | 4,016.64 | 23:13 | 4,018.62 | 4,012.81 | 4,054.18 | $34.86 | 6.12R | **Fits** |
| [35](#trade-35--a-third-visit-to-supply) | Sell | 4,126.87 | 21:47 | 4,124.93 | 4,131.47 | 4,106.64 | $39.24 | 2.80R | **Fits** |
| [36](#trade-36--buying-the-new-base) | Buy | 4,104.45 | 00:22 | 4,106.79 | 4,099.38 | 4,130.80 | $44.46 | 3.24R | **Fits** |

**Five first quotes fit the $50 ceiling.** Four also fit $45. Trade 31 has only $0.44 of room under $50. Each of these nine selected paths reached the original target before the stop on the recorded quotes. The screenshots were chosen after the moves, and actual fills are unknown. These observations cannot establish a strategy win rate.

### Waiting for a return inside the zone

The replay checked the entry side of the spread from confirmation until the first stop or target. Six paths offered a price inside the original zone that met both limits. Trade 33 was already inside. Five came back later. Trades 28, 32 and 35 never offered that price. Requiring a return would have missed Trade 35, which already fit at confirmation.

| Trade | First eligible quote inside the band | Risk at 0.06 | Reward | Relative to confirmation |
| --- | --- | ---: | ---: | --- |
| 29 | 11:00:07 · Ask 3,518.88 | $41.04 | 10.38R | First quote exceeded $50 |
| 30 | 13:26:15 · Bid 3,737.42 | $44.52 | 5.94R | First quote exceeded $50 |
| 31 | 07:44:28 · Bid 3,753.31 | $39.12 | 5.98R | First quote already fit |
| 33 | 15:45:00 · Bid 3,901.04 | $33.66 | 2.60R | At confirmation |
| 34 | 23:31:56 · Ask 4,016.14 | $19.98 | 11.42R | First quote already fit |
| 36 | 00:30:01 · Ask 4,104.08 | $28.20 | 5.69R | First quote already fit |

These are quote observations only. A future test would need to specify how long the signal remains active and which closes cancel it. No extra trades or limit fills are credited here.

## Trade 28 · The move leaves without a retest

**23 November · Buy · [Original image 1](./28-new-york-sweep.png) · Drawn demand 3,612.03–3,615.40**

[![The small London base and the New York candle that sweeps its lower edge.](./28-zone.svg)](./28-zone.svg)

The 17:45–17:55 candles made lows of 3,612.40, 3,612.73 and 3,612.24. Their bodies clustered below 3,615.40. Price then rose to 3,623.12 and later to 3,631.88. Those earlier reactions explain why the box belongs here. At 19:20 a red candle dipped $0.56 under the box to 3,611.47, then closed back inside at 3,615.19. The drawn stop was only $0.29 below that wick.

**Timing matters most here.** The first new minute reached 3,627.24. Minute 2 closed at 3,644.90 above it. The **19:27 ask was 3,645.21**, $29.61 above the mark. The drawing risked $26.52. The confirmed quote risked $204.18. Even using the 19:15 candle gives $97.80 risk. Price never returned to demand before the bid reached 3,672.22 at 19:51:52. The source of that distant target is unclear from the visible earlier prices.

## Trade 29 · Tokyo demand below the line

**20 November · Buy · [Original image 2](./29-tokyo-demand.png) · Reconstructed demand 3,517.31–3,518.94**

[![The lower wick of the 08:50 red candle and the deeper 10:45 sweep.](./29-zone.svg)](./29-zone.svg)

**Where to mark.** The 08:50 red candle closed at 3,518.94 after a low of 3,517.31. The 08:55 candle opened at 3,518.90, held a higher low and started the move to 3,556.37. That second body supports the upper edge of demand. The 3,517.45 blue line sits near its floor. The much later 3,514.45 low belongs to the sweep.

At 10:40 and 10:45 price traded below the original box and closed above it twice. Starting after the deeper 10:45 test, minute 3 closed at 3,522.99 above 3,522.93. The **10:53 ask was 3,523.12**. The earlier test also exceeded $50. The 11:00 return into demand changed the arithmetic, but another dip to 3,514.62 came before the rally. A stop just below the original box would have been vulnerable. The 3,589.86 target sits before the 06:45 close of 3,590.54 and 07:00 high of 3,590.44. It was reached at 14:00:01.

## Trade 30 · The lower of two supply zones

**19 November · Sell · [Original image 3](./30-lower-supply.png) · [Wider image 4](./30-31-two-supply-zones.png) · Drawn supply 3,737.42–3,744.55**

[![The first rejection cluster and the lower second peak inside the same supply area.](./30-zone.svg)](./30-zone.svg)

The first circle contains an 11:05 candle with a **$0.08 body** and a 3,744.40 high. Further attempts peaked at 3,743.01 and 3,742.39. The bodies repeatedly returned toward 3,737 before price dropped to 3,728.17. At the second circle the rally reached 3,741.55, about $3 below the top of the box. The 12:55 red candle closed through its lower edge at 3,734.34.

**Two valid readings of the timing give different risk.** Using that second rejection, minute 6 closed at 3,733.93 below 3,735.12. The **13:06 bid was 3,733.93**. If the earlier 12:35 rejection remains active through the return, minute 17 triggers at 12:57 at 3,739.69, with $30.90 risk. That would be inside the second rejection candle. The main review waits for it to finish. At 13:26:15 the bid was back inside the box. The 3,693.32 target tracks the 08:40 low of 3,693.38 and was reached at 20:59:07.

## Trade 31 · The earlier Tokyo ceiling

**19 November · Sell · [Image 4, left](./30-31-two-supply-zones.png) · Drawn supply 3,753.15–3,758.62**

[![Upper Tokyo supply with a 06:35 high, a decline and a return that fails to clear it.](./31-zone.svg)](./31-zone.svg)

This trade happened **before Trade 30**. The 06:15–06:25 bodies clustered near 3,753–3,756. The 06:35 spike to 3,758.54 established the outer edge. By 07:00 price had fallen to 3,738.52. On the return the 07:15 close of 3,753.49 was still inside supply. The 07:20 close at 3,752.30 was below it. The 07:25 rally entered again but stayed below the old top.

Minute 7 closed red at 3,751.57 below 3,752.74. The **07:32 bid was 3,751.57**. Counting from 07:15 gives a 07:23 signal with $45.18 risk. The 3,714.34 target is near the 04:30 opening low of 3,714.49. The ask crossed it at 08:27:08. Only after that decline did the deeper 3,693.38 low exist for Trade 30.

## Trade 32 · New York sweeps Tokyo supply

**17 November · Sell · [Original images 5 and 6](./32-tokyo-high.png) · Reconstructed supply 3,886.13–3,886.69**

[![The narrow upper wick at Tokyo’s high and the New York sweep that closed back below it.](./32-zone.svg)](./32-zone.svg)

**Where to mark.** The 11:00 green candle closed at 3,886.13. The 11:05 red candle opened at exactly that price, reached 3,886.69 and closed at 3,881.68. The two bodies meet at the inner edge. The next rebound topped out at 3,885.46, short of it. The original 3,886.54 line sits inside this narrow band. The 21:10 spike to 3,890.93 swept the zone by $4.24 and closed green at 3,883.44, back below both edges.

Minute 2 closed at 3,881.16 below 3,883.21. The **21:17 bid was 3,881.29**. Even the drawn price risked $52.80. Waiting for the 21:15 red candle raised that to $91.62. The stop at 3,892.24 accounts for the new spike. The target of 3,854.95 tracks the 20:45 low of 3,854.91, where the final rally began. The ask crossed the target at 00:24:11 on 18 November.

## Trade 33 · A turn inside the wick

**13 November · Sell · [Original image 7](./33-london-supply.png) · Reconstructed supply 3,900.62–3,905.82**

[![The 12:30 upper wick contains the 15:35 reversal even though the marked blue line remains untouched.](./33-zone.svg)](./33-zone.svg)

**Where to mark.** The 11:25 high of 3,905.81 established an earlier ceiling. At 12:30 price opened at 3,900.62, reached 3,905.82 and closed at 3,898.76. The entire upper wick is the candidate supply zone. The 13:20 rebound reached 3,904.06 inside it and failed. A subsequent rally closed near its high at 15:30. The 15:35 red candle reached 3,905.15 and closed down at 3,901.29. It reversed inside the zone, without closing fully below it.

**Why this particular candle?** The 15:30 green candle closed $0.02 from its high. The 15:35 candle erased most of that advance. Starting from 15:35, minute 5 closed at 3,901.12 below 3,901.33. The **15:45 bid was 3,901.04**, still inside supply. Requiring a five-minute close outside the whole box would delay this signal. The 3,886.45 target matches the 06:40 low of 3,886.46. The ask reached it at 18:17:19, before the later New York move to 3,905.86. That later high could not have defined this setup.

## Trade 34 · The low shared by London and New York

**10 November · Buy · [Original image 8](./34-overlap-demand.png) · Drawn demand 4,013.49–4,016.16**

[![The lower wick near the end of London and a later return that closes just above demand.](./34-zone.svg)](./34-zone.svg)

The 22:15 candle fell to 4,013.68 and closed at 4,016.23. Its lower wick nearly reproduces the drawn box. Both sessions show this same low because they overlapped. The first rebound reached 4,024.64. At 23:05 a red candle tested 4,014.68, held a higher low and recovered to 4,016.66, just above the box.

Minute 3 closed green at 4,018.43 over 4,017.27. The **23:13 ask was 4,018.62**. Waiting through the next green five-minute candle raises risk to $50.58 at 23:24. Another pullback offered 4,016.14 inside demand at 23:31:56. The 4,054.18 target aligns with the 19:45 and 21:00 highs of 4,054.13 and 4,054.08. The bid crossed it on 11 November at 10:45:32. The move took more than 11 hours and crossed a quote break from 02:29:59 to 04:30:10.

## Trade 35 · A third visit to supply

**9 November · Sell · [Image 9, first position](./35-36-new-york-turns.png) · Drawn supply 4,127.87–4,130.74**

[![Repeated New York highs, then a brief push beyond the box and a close below its lower edge.](./35-zone.svg)](./35-zone.svg)

The first rally peaked near 4,129.60 at 18:50. The next reached 4,130.59 at 19:50 and sold off to 4,113.46 by 20:05. Those overlapping highs and the body closes around 4,128 explain the width. At 21:35 the high of 4,126.87 was still $1 below the box. The 21:40 green candle reached 4,130.94, exceeded the outer edge by $0.20 and closed below the box at 4,127.18.

Minute 2 closed red at 4,124.94 below 4,126.22. The **21:47 bid was 4,124.93**. The ask never recovered above 4,125.86 before the target. Requiring another visit to supply would miss this example. The target of 4,106.64 sits above the 17:30 swing low of 4,106.29 and was crossed at 22:20:49. The lower demand area visible to the right had yet to form.

## Trade 36 · Buying the new base

**10 November · Buy · [Image 9, second position](./35-36-new-york-turns.png) · Drawn demand 4,100.36–4,104.10**

[![A demand cluster formed before midnight and the later green candle that reclaimed its upper edge.](./36-zone.svg)](./36-zone.svg)

Price continued below Trade 35’s target. The lows at 23:10, 23:20 and 23:50 were 4,100.63, 4,100.82 and 4,100.53. Their repeated recovery toward 4,104 formed a new base. At 00:10 the low of 4,104.45 stopped $0.35 above the box. At 00:15 price actually traded inside it at 4,102.91 and closed above it at 4,105.54.

Minute 2 closed at 4,106.66 above 4,105.89. The **00:22 ask was 4,106.79**. A deeper return at 00:40 reached 4,101.30, below the reaction candle but above the cluster floor and stop. Using that separate reaction would signal at 00:47 at 4,103.52. The 4,130.80 target is at the far edge of Trade 35’s earlier supply. The bid reached it at 01:10:38. The archive has a 70-second gap from 00:50:26 to 00:51:36, so the path inside that interval is unknown.

### Evidence for Trades 28–36

The saved chart positions and six rectangles were checked against the local workspace. The three inferred wick boundaries were recomputed from the earlier candles. The archive matched **10,560 one-minute bid candles and 2,112 five-minute candles** across eight broker dates. Every example includes a second timing interpretation to show the effect of choosing a different five-minute reaction. Only the primary interpretation contributes to the count.

[Drawings and zones](./28-36-levels.csv) · [Candle data](./28-36-bars.csv) · [Both timing choices](./28-36-replay.csv) · [Bid and ask events](./28-36-events.csv)

Run `.venv\Scripts\python.exe research/xau-trade-journal/replay-trades-14-27.py --batch 28-36 --check` from the project root to verify the exports. Add `--drawings` to check the saved chart objects. Run `.venv\Scripts\python.exe research/xau-trade-journal/draw-zones-28-36.py --check` to verify the diagrams.

[Return to the zone study](#zone-study-for-trades-28-to-36)

---

## Chart test for Trades 37 to 42

**29 October–9 November 2026 · XAUUSD · IST · Six reconstructed setups from five distinct screenshots**

The purple boxes start at earlier five-minute candles. The circle marks the return to that area. The numbered candles below each detailed chart start after the five-minute reaction has finished. Blue marks the first entry quote after confirmation, red the stop and green the objective.

[![Three shorts and three longs with their original zones, confirmation times and price levels](./chart-test/setups.png)](./chart-test/setups.png)

| Trade and chart | Side | Zone | Signal IST | Entry | SL | TP | Risk at 0.06 | Reward |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| [37 · 01](./chart-test/01-short.png) | Short | 4130.94–4134.02 | 9 Nov 10:09 | 4129.02 | 4136.02 | 4114.43 | $42.00 | 2.08R |
| [38 · 02](./chart-test/02-long.png) | Long | 4053.76–4054.63 | 6 Nov 23:22 | 4058.12 | 4051.76 | 4077.60 | $38.16 | 3.06R |
| [39 · 03](./chart-test/03-long.png) | Long | 3900.82–3902.63 | 3 Nov 17:42 | 3902.19 | 3896.82 | 3925.10 | $32.22 | 4.27R |
| [40 · 04](./chart-test/04-short.png) | Short | 3912.46–3914.96 | 2 Nov 11:24 | 3913.93 | 3921.14 | 3894.65 | $43.26 | 2.67R |
| [41 · 05](./chart-test/05-long.png) | Long | 3898.48–3900.40 | 2 Nov 18:44 | 3900.69 | 3894.10 | 3916.36 | $39.54 | 2.38R |
| [42 · 06](./chart-test/06-short.png) | Short | 4031.99–4037.66 | 29 Oct 20:18 | 4031.83 | 4039.66 | 4015.59 | $46.98 | 2.07R |

**How to read this batch.** I selected the zones, reaction candles and targets after seeing the charts. Each target has an earlier price anchor. I modeled stops $2 beyond the farther of the zone edge and relevant sweep. The six examples passed the $50 and 2R checks before fees, slippage and latency. Trade 42 exceeded the tighter $45 threshold. The archived exit quote reached TP before SL on each selected path. These are historical simulations. They establish neither actual fills nor a prospective win rate.

[View the wider charts](./chart-test/context.png) · [Check the bid and ask timestamps](./chart-test/levels.csv) · [Read the replay assumptions](./chart-test/README.md) · [Download the chart pack](./chart-test/XAUUSD-charts.zip)

### Reuse this review

Invoke `$xauusd-zone-replay` with a chart or a set of candles. The [case index](./skills/xauusd-zone-replay/references/cases.md) covers Trades 01–42, including exceptions and losing examples. The [skill package](./skills/xauusd-zone-replay.zip) contains the instructions and a read-only replay helper. The local market archive stays in the project.

The [verification script](./check-zone-skill.py) matched 68 recorded timing checks and 57 historical quote paths, including alternative interpretations of the same trades. It tests the calculations after a reaction is chosen. Selecting the original zone, reaction and target still requires judgment.

## Trade 37 · Tokyo supply retest

**9 November · Short · [Original chart 01](./chart-test/37-source.png)**

[![The 10:00 candle rejects Tokyo supply and the fourth new minute breaks the previous low](./chart-test/01-short.png)](./chart-test/01-short.png)

The 07:35 high of 4134.02 and the 07:40 close of 4130.94 bound supply. The 10:00 green candle rose to 4131.37 and finished at 4129.89, below the zone. Minute 4 closed red at 4129.01 under 4130.96. The **10:09 bid was 4129.02**.

The low between the two rallies formed at 09:25. The ask crossed its 4114.43 wick at 11:59:19. The earlier edge of that demand candle, 4115.61, would have offered 1.92R. Which edge is chosen matters here.

## Trade 38 · New York double bottom

**6–7 November · Long · [Original chart 02](./chart-test/38-source.png)**

[![Two lows hold a narrow demand band and the seventh minute confirms the long](./chart-test/02-long.png)](./chart-test/02-long.png)

The 21:25 low and 21:30 open defined a band just $0.87 wide. The 23:10 low of 4053.78 held $0.02 above its floor, then closed at 4055.42. Minute 7 closed green at 4057.99 above 4056.94. The **23:22 ask was 4058.12**. The 14:35 low inside the London high cluster supplied the 4077.60 target. The bid reached it at 00:29:59 on 7 November.

**Skipped comparison · [Chart 02B](./chart-test/02B-long.png)** — On Monday 9 November, demand held again. At 05:34 the ask was already 4063.40. The same 4051.76 stop risked $69.84 at 0.06 lots and the prior New York objective offered 1.22R. Keep this as a comparison to Trade 38, outside the six entries.

## Trade 39 · London demand sweep

**3 November · Long · [Original chart 03](./chart-test/39-source.png)**

[![The 17:35 wick sweeps local demand and the second fresh minute confirms](./chart-test/03-long.png)](./chart-test/03-long.png)

The 16:00 open and 16:05 low defined 3900.82–3902.63. At 17:35 the low reached 3898.82 and the red candle closed back inside at 3901.11. The original box stays in place. The sweep moves the modeled stop to 3896.82. Minute 2 closed at 3901.83 over 3901.47. The **17:42 ask was 3902.19**.

The nearby 3910.43 high offered 1.53R. The extended objective was the 12:05 body high at 3925.10 where the earlier decline started. The bid crossed it at 18:17:42. A plan limited to the nearer high would have skipped this trade.

## Trade 40 · Tokyo high sweep and return

**2 November · Short · [Original chart 04](./chart-test/40-41-source.png)**

[![A strong break above supply reverses into the box before the fourth fresh minute confirms](./chart-test/04-short.png)](./chart-test/04-short.png)

The 06:45 high and 07:00 close defined 3912.46–3914.96. The 11:10 candle closed above supply at 3916.36. The separate 11:15 reaction closed inside at 3914.70, so the minute count starts at 11:20. Minute 4 closed red at 3913.92 below 3914.74. The **11:24 bid was 3913.93**.

The 3921.14 stop clears the 3919.14 spike. The 08:25 body low at 3894.65 marked the target ahead of the lower wick. The ask crossed it at 13:47:39.

## Trade 41 · New York low sweep

**2 November · Long · [Original chart 05, identical to 04](./chart-test/40-41-source.png)**

[![A second setup on the same day sweeps the 17:35 wick and confirms on minute nine](./chart-test/05-long.png)](./chart-test/05-long.png)

The 17:35 lower wick defined 3898.48–3900.40. The 18:30 candle swept to 3896.10 and closed at 3901.52. The first eight new minutes failed. Minute 9 closed green at 3900.38 above 3899.83. The **18:44 ask was 3900.69**. The subsequent dip to 3896.33 stayed above the sweep and stop.

The nearest 3907.00 high offered 0.96R. The extended target was the 11:10 body high at 3916.36 from Trade 40. The bid reached it at 19:07:03. The opposite direction required a new base, reaction and confirmation.

## Trade 42 · New York supply retest

**29 October · Short · [Original chart 06](./chart-test/42-source.png)**

[![A wide upper wick defines supply and the next rally turns inside it](./chart-test/06-short.png)](./chart-test/06-short.png)

The 19:05 upper wick spanned 4031.99–4037.66. The 20:10 green candle reached 4036.97 and closed inside supply at 4035.92. This is the less decisive part of the interpretation. I counted the inside test and waited for the one-minute turn. Minute 3 closed red at 4031.82 under 4034.19. The **20:18 bid was 4031.83**.

The 19:40 bounce at 4016.83 offered 1.92R. The Tokyo wick at 4015.59 lay beyond it and offered 2.07R. The ask crossed that target at 21:39:37. Waiting for the large 20:15 red candle to finish would change the confirmation time and require a fresh risk check.

[Return to the six-chart review](#chart-test-for-trades-37-to-42)

## 21 December 2026

[Step through the 1-minute closes](./43-44-review.html)

XAUUSD · IST (UTC+05:30) · Trader drawings and reported trades. Candle labels give opening times. Prices and planned R use the saved Tickspire drawings rounded to cents. Actual fills, trade size and realized P&L are unknown.

[![Two longs at the same demand zone, including a lower rejection after the break](./43-44-demand-and-trap.png)](./43-44-demand-and-trap.png)

| Trade | Side | Entry | SL | TP | Risk | Planned reward | Evidence at 15:29:29 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 43 | Long | 3647.22 | 3643.45 | 3669.39 | 3.77 | 5.88R | Target crossed in the 10:18 bid bar |
| 44 | Long | 3643.48 | 3639.94 | 3654.39 | 3.54 | 3.08R | Neither exit observed |

Both decisions refer to **3644.20–3647.15**. The drawing starts on 18 December at 21:55. The 22:50 and 23:00 lows at 3644.36 and 3644.28 help locate the base. The left edge of a rectangle and the start of a position drawing are chart coordinates. Neither certifies a fill or identifies a unique origin candle.

## Trade 43 · Tokyo demand recovery

The Tokyo pullback reached under the floor. The 08:45 M5 closed at 3644.06. The 08:50 candle made a lower low of 3643.71, then closed above the entire band at 3647.72. The stop sits 0.26 below that low. The target sits just in front of the earlier 3669.49–3672.44 supply, beyond the nearer 3652.69 swing. The 08:53 M1 close at 3647.67 was above the previous high of 3646.32, inside the still-forming recovery candle. Waiting for that M5 to finish gives a different signal at the close of 08:56. The drawing alone does not establish which entry clock was used. No local morning ask was available. The bid path from the marked start reached 3669.39 without first touching the stop.

## Trade 44 · Trapped buyers below demand

The trader described trapped buyers, one rejection and a wait for an M1 close above. London broke the same floor and the bounce failed to hold. The 14:10 M5 swept the 14:05 low of 3640.72, reached 3640.34 and closed back above that low at 3642.03. The stop sits 0.40 below the sweep. Keep the original purple band fixed. The marked long was **0.72 below its floor**. The old demand now lies in the path to the 3654.29–3654.30 highs near the target.

The chart supports one interpretation of “above”. After that M5 finished, the 14:17 M1 wick exceeded its 3643.27 high but closed at 3642.55. The green **14:18** M1 closed at **3643.29**, clearing the fixed high by 0.02. The first observed 14:19 quote was 3643.29 / 3643.44. The ask printed 3643.48 at 14:19:52.370. This is evidence of price availability only. The trader did not specify the exact comparator or fill time.

**Quote recheck.** With the research bot’s two-second delay, the first available quote at 14:19:03.103 was 3643.19 / 3643.34. The bid was back below 3643.27. Reject that quote. The next completed green minute at 14:20 closed at 3643.48, equal to the drawing. A separate hold-above interpretation would accept the subsequent 14:20:02.508 quote of 3643.72 / 3643.87. Its ask was still below the band, giving 2.68R with the original levels. This is a retrospective interpretation of the drawings. It does not establish an executed fill.

The standard rolling trigger would fail at 14:18 because the immediately preceding high was 3643.55. It first passed on the 14:23 close at 3646.59, already inside demand. At that price the original stop and target offer only 1.17R before spread. The first M1 close above the entire band came at 14:30. Label the early pattern separately. Require a completed rejection and fresh close, reject wick-only breaks and skip late entries under 2R. No target hit can be inferred from the green position box.

**Later price check through 16:55 IST.** From 14:19 to 16:55, the available 14,185 quotes and 156 completed M1 bars stayed between 3642.14 and 3651.73. The stop and both marked targets remained outside this observed range. The quote archive has a 179.151-second gap around 16:39–16:42. The M1 bars cover that gap. Leave the trade outcome unverified.

**Drawing update.** A later workspace snapshot showed the second target at 3654.29. The screenshot and original saved box used 3654.39. Both are preserved. The chart change alone cannot establish any executed amendment.

**Scanner review.** At 08:45, 08:50 and 14:10, R6 offered no candidate for the ranker. The 36-hour time window had already discarded Friday’s demand. An offline five-minute scan counting observed bars retained the 22:50 and 23:00 base. It reconstructed 3644.28–3647.31 and 92.28% price intersection over union. This example helped define the method. In a separate 2025–2026 historical check, 35 early signals appeared. Within 60 minutes the bid reached the old band’s top first 11 times and revisited the rejection low first 17 times. Seven cases were unresolved. The stop and target differ from these two reference levels. This study does not authorize a paper entry.
