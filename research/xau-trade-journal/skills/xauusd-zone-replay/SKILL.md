---
name: xauusd-zone-replay
description: Review XAUUSD gold charts in the trader’s journal style. Use for marking supply and demand, M/W retests, session sweeps, sniper entries, 5m rejection and 1m confirmation, MT5 quote replay, SL/TP, or adding examples to the gold-terminal trade journal.
---

# XAUUSD zone replay

Reconstruct the trader's decision from the candles available at each step. Keep a user-marked level, a proposed level, a signal close, a quote and an actual fill distinct. Treat chart annotations as observations. A beautiful completed move can still be a skip.

## Read the chart

1. Match symbol, bar time, session ranges and at least one distinctive swing. Use the chart's time zone, normally Asia/Kolkata (IST, UTC+05:30). Crosshair values, stale quotes and colored price tags can belong to other candles or drawings. Identify duplicate screenshots and separate genuine new setups from extra views. Use 15m for context, 5m for structure and 1m for timing.
2. Mark what existed **before the return**. Locate the earlier turn that launched a clear move through a nearby swing. For demand shade from its low to the lower body edge, for supply from the upper body edge to its high. If several bodies turned together, use their defended edge and the cluster's extreme. Preserve an explicit full-candle box or line. Record the source times, both prices and whether drawn or inferred. Extend right without enlarging it to include a later sweep.
3. Identify the completed 5m reaction. Record the test extreme, close and recovery. A touch, a close inside, a close back beyond the near edge, a wick through the far edge and a decisive close through the far edge are different evidence. Either 5m color can reject. A strong break needs separate evidence of reversal. See [pattern decisions](references/patterns.md) for M/W, triple tests, overlap, break-and-return, inside closes, exceptions and weak tests.
4. Choose the previous opposing reaction or supply/demand as TP and name its source candle. Disclose nearer obstacles and their reward. Keep a larger pre-existing objective separate from a near-target plan. Preserve specified stops. For a fresh reconstruction with no stop rule use the chart-test assumption of $2 in price beyond the farther of the outer edge or relevant sweep, clearly labeled. Never change the stop or target to force a pass.

## Time the trade

- For the standard setup, finish the chosen 5m candle. Exclude its five internal minutes. The next 1m candle is reference only. Starting with fresh minute 2, compare each **completed** candle with the immediately preceding one, rolling forward after every failure. The reference may be either color.
- **Long** requires green and close strictly above the preceding high. **Short** requires red and close strictly below the preceding low. Equality, a wick or the wrong color fails. No fixed five-minute expiry was given. Minutes 5, 7 and 9 can qualify. Record the first qualifying close and when it became available. Never compare across a missing minute or assume a forming candle's close.
- State the exact 5m start used. When a later reversal is required, restart after that candle. If two starts are plausible, label the alternative and keep just one primary record. Keep the distinct triggers in Trades 01–03. Test the Trade 44 exception separately from the standard comparison. For a below-demand long, preserve the parent band and identify the specific high a closed minute had to clear. Label an inferred reference explicitly. See [patterns](references/patterns.md).
- With only a 5m screenshot, show a conditional trigger and approximate levels. Do not certify a 1m entry, spread, volume, fill or first exit from it. When matched bars exist, use [the replay helper](references/replay.md) to check the sequence, quote and arithmetic. No trigger by the evidence cutoff means wait or unverified.

## Check the plan and deliver

Use the first available ask after a long confirmation and the bid after a short confirmation. Evaluate exits on the opposite quote. The journal uses 0.06–0.10 lots in 0.01 steps, $6 per $1 move at 0.06, a $50 planned risk ceiling, a tighter $45 comparison, at least 2R and at most four trades a day. Verify specifications for a different feed. State assumptions and flag missing daily history. A signal above the cap at the smallest lot or below 2R is a skip under that plan. Report the first observed crossing and gaps separately from actual execution. No performance guarantees.

For chart tests, lead with a legible visual. For journal requests, save each distinct case and its evidence, preserving earlier numbering and losses. Follow [chart and journal workflow](references/output.md). Consult [the case index](references/cases.md) for analogous examples, especially when a chart looks like a winner but confirmation was late. Keep analysis separate from live order placement.
