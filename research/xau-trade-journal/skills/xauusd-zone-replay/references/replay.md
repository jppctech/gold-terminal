# Replay a proposed reaction

Use [replay.py](../scripts/replay.py) for the rolling previous-extreme method. Select the swing, the reaction and a structural target first. The helper checks timing and arithmetic independently of whether the setup is good. A signal can appear on a near miss or breakout. Verify the actual setup before treating any numbers as usable.

## Input

All CLI dates use quoted IST wall time `YYYY-MM-DD HH:MM`. Setup is the 5m **open**. Until is the evidence cutoff. At 18:44 the minute starting 18:43 has closed and 18:44 has just begun. A first quote at 18:44:00.055 lies beyond an exact 18:44 cutoff. On live or blind review, never extend the cutoff to force an answer. Use a completed historical period to inspect later quotes.

From the gold-terminal project root in PowerShell, set the path to the installed helper or its journal copy.

```powershell
$replay = 'research/xau-trade-journal/skills/xauusd-zone-replay/scripts/replay.py'
.\.venv\Scripts\python.exe -B $replay --setup '2026-11-02 18:30' --side long --source '2026-11-02 17:35' --target 3916.36 --until '2026-11-02 19:15' --utc120 --taken 1
```

- Use `--source` for the open of an **earlier** completed single-wick M5 candle. Use `--zone LOW HIGH` for a cluster or drawn box, or `--line PRICE` to test a single M5 reference while still timing M1 against the preceding candle. The special M1 horizontal cross in Trade 03 requires its own comparison.
- For Trade 40 use `--zone 3912.46 3914.96 --sweep 3919.14` to include the separate 11:10 overshoot before the 11:15 reaction. Bounds alone cannot identify a previous overshoot.
- Keep `--stop` for a fixed level. Without one the helper uses $2 beyond the more distant of the zone, supplied earlier sweep and observed extremes from reaction through confirmation. A different stop model must be named. `--target` is the TP price. Identify its source independently. No amount of later movement substitutes for pre-existing structure.
- The default source is the project's read-only `data-mt5-utc120-local/market.sqlite` XAUUSD bid series. Pass `--root PATH` for a different project location. Verify the instrument, offset and matching bars before using it.
- For timing from portable CSV, pass `--csv PATH`. Python's standard library is sufficient. Use columns `open_IST,frame,open_bid,high_bid,low_bid,close_bid`, a full date and minute, and frame `1m`. Include all five reaction minutes, every fresh minute to the cutoff or signal and the source minutes if using `--source`. Mixed M5/M1 exports are filtered to M1. Duplicate bars, malformed ranges and missing setup minutes are invalid. A gap before confirmation stops the scan. No entry quote is inferred from OHLC.
- Only request `--utc120` when the matching local NumPy ticks are verified as UTC+2 broker days. This archive uses milliseconds from 03:30 IST per broker date and bid/ask prices in integer cents under `research/xau-retest/cache/quotes`. Verify against source bars around the signal, especially near DST changes. Do not substitute the winter offset for other datasets. The helper reads these files with NumPy. Keep CSV and local archive modes separate.

## Interpret the output

- A signal reports the qualifying minute, prior extreme, close and availability time. If the reaction is unfinished, wait. If a minute is missing before confirmation, mark the path incomplete. A later missing bar is flagged separately and leaves the earlier signal intact. An unbounded comparison rule does not authorize inventing data or treating a later unrelated session as the original setup.
- With verified quotes the first ask opens a long and the first bid opens a short. Check long exits on bid and short exits on ask, following [MT5 pricing](https://www.metatrader5.com/en/terminal/help/trading/general_concept). A first observation delayed by at least a minute is flagged instead of silently treating it as immediate. Quote intervals over 60 seconds are flagged for review. Those are data checks, not trading rules. A first observed price across a gap cannot establish the exact fill. If both barriers occur inside one candle without a tick sequence, report the order as unknown.
- Use direction-correct distances. Risk at 0.06 is 6 × the absolute entry-to-stop distance in the journal model. Planned R equals target distance divided by stop distance. Compare unrounded values. A displayed 2.00R can be slightly below the minimum. The cap defaults to $50. The $45 flag is an alternate risk check. `--cap 45` applies the tighter screen. `--taken N` supplies earlier trades for that day. If absent, daily capacity is unknown. Quote spreads are included. Fees, latency, gap losses and slippage require separate estimates. Tick counts and real volume are [separate MT5 fields](https://www.mql5.com/en/docs/constants/structures/mqlrates).
- Preserve skipped paths alongside the decision. Do not count a skipped TP as a win. Test trailing, breakeven, alternate targets or later visits separately.

## Rechecking the journal

Run `.\.venv\Scripts\python.exe -B research/xau-trade-journal/check-zone-skill.py` in the project. It compares the helper with the recorded timing examples, both variants in the two replay batches, and the chart test, including 02B. These checks repeat the supplied reaction choices. They do not test automated swing selection or predict future performance.
