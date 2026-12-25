# XAUUSD chart test

[View all six setups](./setups.png) · [Locate them on the wider charts](./context.png) · [Check prices and timestamps](./levels.csv)

These are my interpretations of the chart test, reconstructed from the local MT5 data. Images 4 and 5 are the same screenshot. I used the high sweep and the later low sweep as two independent examples. The charts show what the archived quotes reached. They do not document orders or realized results.

The purple triangle marks where the zone began. The purple circle identifies the five-minute reaction. The blue dot marks the first available entry quote after the one-minute signal. On the inset, the dashed line is the previous minute’s extreme and the highlighted minute is the first qualifying close. The pale blue band shows the earlier swing I used for the target. All times are IST.

| Focused chart | How I chose the purple zone | Why I chose this target |
| --- | --- | --- |
| [01 · Short](./01-short.png) | The 07:40 close and the 07:35 wick bound Tokyo supply. The 10:00 candle reached 4131.37 and closed below 4130.94. | The 09:25 low at 4114.43 was the low of the pullback between the two tops. |
| [02 · Long](./02-long.png) | The 21:25 low and 21:30 open mark the narrow base before the rally. The 23:10 low at 4053.78 came within 0.02 of the floor. | The 14:35 low at 4077.60 marked the bottom of a candle in the earlier London high cluster. The replay crossed it just after midnight on 7 November. |
| [03 · Long](./03-long.png) | The 16:00 open and 16:05 low define local demand. The 17:35 wick went 2.00 below it, then the candle closed inside at 3901.11. | The 12:05 body high at 3925.10 marked the earlier selloff. This is an extended target. The nearer 3910.43 high offered only 1.53R. |
| [04 · Short](./04-short.png) | The 06:45 wick and 07:00 close bound the Tokyo highs. The 11:10 candle closed above them. The 11:15 candle closed back inside. | The 08:25 body low at 3894.65 marked the return to demand. The wick extended lower to 3892.65. |
| [05 · Long](./05-long.png) | The 17:35 lower wick defined demand. The 18:30 candle traded below it at 3896.10 and recovered above the box. The ninth new minute confirmed. | The earlier 11:10 body high at 3916.36 was the larger objective. The nearer 3907.00 high offered only 0.96R. |
| [06 · Short](./06-short.png) | The 19:05 upper wick defined a wide supply area. The 20:10 green candle reached 4036.97, under the wick high, and the next three minutes produced a bearish signal. | The 14:20 Tokyo low at 4015.59 sat just beyond the 19:40 low of 4016.83. That nearer low offered 1.92R. |

[02B · Later long, skipped](./02B-long.png) shows the Monday return to Friday’s base. The first ask at 05:34 was 4063.40. The same stop at 4051.76 meant $69.84 of modeled risk at 0.06 lots. The new target at 4077.55 gave 1.22R. This comparison is excluded from the six setups.

## Replay assumptions

- Freeze the zone at the earlier wick and body cluster. Use the subsequent sweep only for stop placement. I assumed a $2.00 price buffer beyond the more distant of the zone and the relevant sweep.
- Wait for the five-minute reaction to finish. Use the first fresh minute as reference. For a long, require a green close above the preceding high. For a short, require a red close below the preceding low. Test each subsequent pair until one qualifies.
- Use the first ask for a long and first bid for a short. Check exits on the opposite quote, following the [MT5 bid and ask convention](https://www.metatrader5.com/en/terminal/help/trading/general_concept). The quotes include the recorded spread. Entry estimates exclude latency, fees and slippage.
- The journal models 0.06 lots as $6 per $1 price change, with $50 maximum planned risk and a 2R minimum reward. R is the planned target distance divided by the stop distance. These historical examples were chosen after the moves. They cannot establish a win rate.
- The wide charts crop some extreme prices to match the screenshots. The focused charts show the entire candle range for their chosen windows. The weekend on image 2 is compressed.

To rebuild the images with the local archive, run `.venv\Scripts\python.exe research/xau-trade-journal/chart-test/build.py` from the project root.
