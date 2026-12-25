# XAUUSD zone review

Open **review-zones.cmd** in the project root. It starts the local editor and opens [Zone review](http://127.0.0.1:47831/). A green **Saved to project** message confirms the local file was written. This is an annotation tool. It cannot place orders, change the model or start training.

## Round 3 comparisons

Open [the 23 custom scanner misses](http://127.0.0.1:47831/#scanner), [the 14 custom review misses](http://127.0.0.1:47831/#misses) or [all 29 custom drawings](http://127.0.0.1:47831/#custom). Each queue is a snapshot of the reviewed batch. Purple is your saved drawing when the local project is connected. The dashed orange outline is the selected comparison. **Use it** copies the outline into the editable draft. Looking at the comparison alone leaves the saved decision and notes intact.

**Scanner** displays the choice at the M5 return with no hinted side or origin. **Round 3** ranks alternatives around the starting pivot on the review chart. Its first option is the proposed drawing and its alternatives vary the edges and source. **Round 2** retains the previous model's choices. Each reviewed proposal excludes that review month from fitted weights. Remaining proposals use the complete fit. The numbers in the [private case report](private/ranking-3/analysis.md) describe development examples. Neither chart comparison executes a trade.

## After the first 100 reviews

Use [Priority](http://127.0.0.1:47831/#priority) for 24 disputed bands, [Next 140](http://127.0.0.1:47831/#next) for the remaining proposals, or [Journal](http://127.0.0.1:47831/#journal) for 78 historical comparisons. Priority is a subset of the 140. Its count drops as you review. The first 100 still open with your saved edits. The remaining screens start with a suggested band in purple until you save your own changes.

The [private report](private/refinement-1/analysis.md) links to individual charts. In those original 100 charts the orange comparison is the model's choice with that month excluded, when it differs from your answer. The other 218 use a fit trained on all 100 reviews. **Compare** lets you inspect another boundary, a different origin, the earlier drawing or a scanner choice where available. Duplicate choices appear only once.

Use **Wick to wick** and click a second candle before the test to connect two lows for demand or two highs for supply. Use **Combine candles** to cover both full ranges. Both tools retain your current source and save the second time and method. Changing either price manually, redrawing, or switching sources clears that pairing. Press Esc to cancel picking. [Z039](http://127.0.0.1:47831/#Z039) illustrates nearby highs. [Z086](http://127.0.0.1:47831/#Z086) illustrates combining two small candles.

## Review a case

1. Start with the 5m chart. The last visible bar is the completed test. The dashed line marks its start. All times are IST. Toggle **1m** to inspect the minutes inside that test. **Reveal next bars** shows the subsequent tape and unlocks the journal execution notes. Leave it off until you decide if the zone makes sense.
2. Check the earlier turn that led to the move away. Use **Origin** for surrounding candles, **Close-up** for the source and its wicks, **Retest** for the return, and **Fit** to restore the chart. Wheel zooms horizontally. Drag the background to pan. **Body** adjusts thickness, **Height** adjusts vertical scale. You can also drag the price scale.
3. Drag the round purple handles or the price tags to move each edge. Drag inside the band to move both. The square changes the first 5m candle. **Pick** changes only the source. **Redraw** sets a new source and height by dragging from one edge to the other. Press Esc to cancel. Exact prices are editable to two decimals.
4. **Wick** uses the source wick on the selected side. **Full candle** uses its entire range. **Original** shows the first proposal in blue. **Compare** draws the menu selection in orange. **Use it** copies that band for editing. **Reset** restores the initial proposal for the case while retaining your notes. A previously confirmed decision needs confirmation again after a boundary change.
5. After your last adjustment, choose **Keep**, **Reject** or **Unsure**. Editing the zone returns its verdict to pending. **Take** and **Skip** record your entry decision independently. A valid zone can still be a skip. Add notes about the defining candles, why the other edge is wrong or what would make the retest tradable.
6. **Save** or Ctrl+S saves a draft. Valid changes autosave. **Save & next** requires a zone decision and advances to the next pending case in the selected list. Left and right arrows switch cases outside text inputs. **All cases** lets you filter, search notes, and create a shorter queue.

## What is in the review

There are 240 new historical candidates on separate dates from January 2025 through April 2026. Each of six groups contains 20 demand and 20 supply proposals. The groups are retest, sweep, repeat test, weak reaction, close through and near miss. There are 121 competing origins. They are examples for labeling. The selection uses prior price action through the test close and deliberately includes doubtful cases.

Another 78 views come from the earlier journal comparison, including alternate interpretations and audits. They are not 78 independent fills. Their alternatives are scanner choices. The development sample must remain separate from future out-of-sample evaluations. Keep different views of one trade together during any later split.

## Save and inspect

The local editor appends revisions to `research/xau-independent/private/zone-feedback.jsonl`. It checks the case, original zone, prior revision and batch before writing. Keep one editing tab open. If a conflict occurs, export your current draft before reloading.

The standalone `zone-editor.html` uses browser storage when opened directly as a file. Use **Backup → Export JSON** there, then **Backup → Restore JSON** in the local editor. Restore adds missing reviews only and preserves existing ones. Export before clearing browser storage or moving the file.

From the project root, inspect the latest correction for each case with `node research/xau-independent/check-feedback.mjs`. Add `--json` for exact differences and source OHLC. Price overlap is the intersection of the two bands divided by their union. A structural match requires the same source and side as well as at least 90% overlap. Pending and unsure cases should stay separate from confirmed labels.

## Verification

- `node research/xau-independent/build-editor.mjs` rebuilds the standalone page from the checked dataset and UI files.
- `node --test tests/xau-review-editor.test.mjs tests/xau-reviewed.test.mjs` checks the batch, page, case validation, persistence, local server and model outputs.
- See the [refinement guide](refinement/README.md) for training, replay and score verification.
- `node research/xau-independent/verify-editor.mjs` replays the suggestions from the local read-only MT5 archive through each return. It includes the previous session for early-week volatility calculations.
- `prepare-editor.mjs` generates the frozen batch from the archive and the original review. Preserve the current files and use a separate folder for a new batch so saved reviews stay attached to the correct candles.
