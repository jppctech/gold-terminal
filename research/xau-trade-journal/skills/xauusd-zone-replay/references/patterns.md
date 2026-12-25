# Which turn counts?

## Start at the first turn

A blue price is a reference. The box explains how far another test can travel. Mark the last defended candle or small base before the departure. Identify the move away and the intervening swing. Avoid picking a random long wick in the middle of congestion.

- **Single wick.** Demand spans low to min(open, close). Supply spans max(open, close) to high. If no wick exists, look for the adjoining defended cluster or preserve a line. Do not invent a minimum width.
- **Cluster.** Pick the repeated edge of the bodies and the outermost wick actually belonging to the base. Name both anchors, even if they are on different bars. An isolated wick belonging to a different swing or a later retest stays separate. When the trader explicitly marks the source candle's entire range, retain it as in 04 and 05.
- **Scale.** Demand in 38 is 4053.76–4054.63, only $0.87. Supply in 42 is 4031.99–4037.66, $5.67. In 33 a rally stalled $0.59 short of the line but inside the upper wick. In 29 the later sweep to 3514.45 did not move the original 3517.31 floor.
- **Fresh structure.** An internal lower high or higher low can be the right level. A newer base formed after a move can coexist with the old one. Keep two separate boxes if their departures differ. Only use levels already observed at the decision time.

## Classify the retest before timing it

| Setup | Evidence to look for | Common error |
| --- | --- | --- |
| M or double top | First peak, pullback, return into supply, failure to hold higher prices. Look for a short. | Requiring exact equal highs or waiting for a neckline break that the trader never specified. |
| W or double bottom | First base, rally, return into demand, rejection of lower prices. Look for a long. | Demanding a sweep when the second low can be higher inside the box. |
| Triple test | First turn locates the reference. A second clean rejection can narrow the zone. Time a separate third visit. | Treating adjacent candles from one test as independent trades. |
| Repeated opportunity | A fresh leg away and a genuine return can reuse the same area. Update the opposing swing from the intervening leg. | Reusing the first signal or target mechanically. |
| Session level | Use a prior session high or low, including Tokyo, London or New York. Record which price was already available. | Assigning a completed session's final extreme to an earlier signal. |
| Session sweep | Price strictly exceeds the prior high or trades below the prior low. Assess the subsequent rejection and reclaim separately. | Calling equality, a near miss or a line crossing a sweep of the actual session extreme. |
| Reversal at target | The opposite zone becomes interesting after the first leg. Reassess it independently. | Automatically flipping on a TP touch. |

For a single-line rejection, look for a test and close back on the intended side. For a band, say whether the close was inside it or cleared both edges. A clear turn inside can count, especially when a candle erases most of the incoming move. A green test that closes near its high inside supply, or the reverse in demand, is weaker. Show the next completed reversal as an alternate count if it matters. A close just a few cents away from the extreme is weak evidence on its own. Report the actual wick, body, close and distance to the edge without inventing a fixed shape threshold.

**After a strong break.** Do not sell a bullish breakout solely because it crossed a prior high. Look for a subsequent failed push, a close back inside or a separate upper-wick reversal. The trader's reverse hammer at a high can be either color, with a small body low in the range and a long upper wick. For the mirror buy, a strong red close through demand can precede a hammer or morning star. State whether the reversal closed outside, inside, or beyond the entire box. Use the finished reversal as the new 5m anchor when testing normal confirmation. A full reclaim requirement and the exact shape qualification remain open. Trade 13 explicitly tests a small-body rejection still below Tokyo, then a 1m recovery. Compare that with waiting for a full 5m reclaim. Do not silently apply that exception to every breakout.

**Volume and liquidity.** Use the available tick count, window lengths and matched baseline for a claim of weak activity. Differentiate tick activity from real traded volume. An overlap can put one print in two sessions. Count it once. Use the platform session definitions and date-specific time offsets. A sweep describes a price event. No evidence of specific orders, cause or guaranteed reversal follows from it.

## Earlier methods and management

- **01** used a failed recovery after a break, two red 5m candles, two unsuccessful green attempts, then the first red 1m close. The precise reference for failure remains unspecified.
- **02** used a trader-specified touch on the first return to the weaker New York supply swing. The stated $2–$3 stop clearance and the drawn clearance differed.
- **03** used a red minute closing back below a carried horizontal resistance line. Distinguish a wick-only cross from a prior close above. The trader described $2 above the green candle's high. The 15m view supplied context.
- The preferred exit is the previous opposing rejection. Identify whether it is a body, wick, near zone edge, reclaimed pre-gap low or the last meaningful swing. In 09 the saved line was 3692.41, the TP 3692.51 and the earlier absolute low 3692.03. There is no universal $0.10 TP offset.
- Test alternate management separately. The optional 5m trail exits a long on a close below the preceding low and a short on a close above the preceding high. State when it starts. A stop moved to entry after +1R helped the hypothetical path in 12 and would have cut off 14. Fees and slippage can turn nominal breakeven into a loss. A fixed 3R exit differs from a structural target, as 23 shows.
- A later return to an entry price is an observation. A separate retest plan needs its own price, validity window, cancellation conditions and spread-aware quote path. Do not retroactively credit a fill at the box edge.

## Below-demand exception in Trade 44

The trader can enter a long below the original demand rectangle after one rejection and a closed minute above a reference. Carry the old band as context across the weekend. Do not carry a pending trade, silently lower the band or turn any failed long into permission to buy lower.

In this replay, a failed recovery was followed by a lower sweep and a close back over the swept low. A subsequent green minute cleared the completed rejection candle’s high while still below the demand floor. That high is a working interpretation. Write down what the minute cleared and what it failed to clear. Separate a wick through the high, a close over it, a rolling previous-minute break and a full return above the band. Check whether former demand is overhead, where the next objective sits and whether the actual quote still offers 2R. When the reference is uncertain preserve the alternate clocks. Report price paths separately from fills. This is a study variant only.

Compare the first observable quote with the configured delay. In Trade 44, the fourth fresh minute closed at 3643.29 above the inferred 3643.27 high. The delayed bid fell back to 3643.19. Do not rescue that signal with a better tick later in the minute. The fifth minute closed at the marked 3643.48, still below the original 3644.20 floor. Record that as a separate possible confirmation. Apply the stop, spread, risk cap and 2R checks again using the new quote. Preserve the standard rolling comparison and any unresolved outcome.
