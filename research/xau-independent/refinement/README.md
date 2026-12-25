# Boundary refinement 1

This experiment reads the frozen first 100 saved reviews, spanning January 2025 through April 2026. The editable batch is separate from the research files. The [case report](../private/refinement-1/analysis.md) stays private because it includes free-text notes. The [editor guide](../EDITOR.md) describes marking two-candle zones and saving corrections.

## Review the next corrections

From the project root run `node research/xau-independent/refinement/assess-next.mjs`. Add `--json` for the case breakdown. This reads the latest revision for each case and does not train, save decisions or change the active policy.

The 24 priority proposals, 116 other proposals and 78 journal comparisons are disjoint queues. The priority selection deliberately contains hard cases. The journal has several views of a single setup. Evaluate results by cohort. The editor shows the suggestion, which can influence an answer. Track corrections to it separately from blind tests.

- Only confirmed Keep answers on this suggestion version count as boundary targets. A Skip can be a valid zone.
- The first choice needs the same side, same 5m origin and at least 90% price intersection over union. The options count allows the second band and alternative origin too. It measures how many targets were available to the reviewer.
- An empty denominator produces a null score. Rejected, unsure, pending and older reviews stay separate. Never convert model guesses to labels.

## Reproduce the experiment

Run these commands from `research/xau-independent/refinement`. The original editor batch, frozen feedback, paired data, prior research artifacts and local MT5 archive are needed. This experiment already has a snapshot and three locks. The snapshot and locks are exclusive-create files. Keep them intact, including when trying a different training recipe.

1. On the first run only, `node --input-type=module -e "import {snapshot} from './snapshot.mjs'; snapshot()"` creates the first 100 confirmed cases in `../private/refinement-1/labels.json`.
2. `node prepare.mjs` and `node prepare-alternatives.mjs` build numeric arrays. The formation model sees up to two completed bars after the proposed pivot. Alternative origins can form later but must be available before the return. The diagnostic trade score uses the edited zone plus the return. The score never triggers an order.
3. `python fit.py` and `python fit_alternatives.py` use PyTorch double precision. Each fits the full set, a chronological partition and 16 month exclusions. Check the input digests before comparing. `node evaluate.mjs` measures excluded-month and chronological predictions.
4. `node journal-review.mjs` and `node selective-journal.mjs` replay the annotated journal groups. They compare the original independent scanner with adjusted geometry, leaving the existing market and order checks in force. The conditional editor can be given a source even when the independent scanner never found it.
5. `node regression.mjs --mt5` and `node selective-replay.mjs --mt5` check tick replays. Run both again without `--mt5` for January–June 2021 paired minutes. `python reserve.py` verifies or builds the [July–September 2021 archive](https://github.com/3650326613-png/dukascopy_xauusd_1m_data/tree/1d8e4c008fe177be455f6de05f5057ebdde901ae). `node reserve.mjs` compares the four policies. These commands check the pre-existing locks created using each script’s `--freeze` mode before exposing the results. Every observed window is now a development sample.
6. `node publish.mjs` writes the editor suggestions, comparison metrics and portable coefficients. `node ../build-editor.mjs` updates the editor HTML. Publishing does not change the frozen examples, feedback or Tickspire execution. Do not replace an active batch with different weights while collecting reviews on that version.
7. `node notebook.mjs` builds a private GPU notebook from the numeric arrays and fitting code. The [saved L4 run](https://colab.research.google.com/drive/1yFdHNaCXMHDOEg54-79t98XPncxZDsRw) includes manual export cells. Use `node verify-gpu.mjs <export-path> <sha256>` with the digest from the runtime. For a browser without downloads use `--paste` in place of the path to open a temporary local import endpoint. The endpoint accepts a single validated model and expires after five minutes. It checks the file, feature order, hashes, every weight and the three band options on all 318 views.
8. `node report.mjs` generates the private analysis for this batch. Its case commentary is specific to this frozen run. For a new experiment use a separate snapshot, model version, report and evaluation window.

## Decision

Both candidates remain research variants. The direct replacement missed three formerly matched journal entries. The selective version recovered them but led to a worse result on the MT5 replay. Both variants had negative total R on the reserved quarter. The old trading policy is unchanged. We need blind labels for failed sources, wider and narrower bands, 1m timing, missed entries and false positives before reconsidering promotion.
