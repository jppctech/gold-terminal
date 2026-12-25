# Tickspire zone ranking study

[Private results and case links](../private/ranking-3/analysis.md) · [Custom drawings](http://127.0.0.1:47831/#custom) · [Scanner disagreements](http://127.0.0.1:47831/#scanner) · [Editor guide](../EDITOR.md)

This is a research-only model. The editor compares its proposals. No production policy imports it. The archived 124 decisions, the original two layers and paper trading remain separate. The local journal and all model inputs remain under the existing ignored private directory. The generated editor comparison contains chart coordinates and diagnostic flags, with no note text or raw weights.

## Three different questions

1. **Coverage** asks whether any candidate matches a known drawing. Searching hundreds of drawings with the answer supplied does not measure a decision.
2. **Review rank** starts from the existing review pivot and side. The latest allowed price is the final close before the return. The first candidate must have the submitted M5 source, direction and price interval IoU of at least 0.90. The two displayed alternatives explore a different shape and a different origin. They can differ from the raw second and third choices.
3. **Scanner selection** supplies no pivot or side. It starts from archived minutes, carries only confirmed structures and inspects the selected pivot at the M5 return. The separate trading replay also requires sufficient rejection, M1 confirmation, target and risk checks and an executable quote. A scanner can choose a zone on a trade the user would skip.

## Models and limits

The new conditional origin and boundary weights use 19 fits on numeric examples. Training uses one normalized vote per target, a custom-loss multiplier and chart-derived preferences for pairs, half candles, wicks and defended extremes. The corresponding previous fit regularizes decisions. The training implementation checks convergence. The rank margin is a comparison between shapes and is unrelated to a probability of profit. The full review prefix can supply information absent when a pivot originally formed. The scanner retains the original formation and considers a defended cluster only at a later independent pivot.

The follow-up learner corrects the existing structural source score at the return. It trains on competing plain-scanner candidates with a submitted source present and keeps absent sources in the evaluation. It changes no target, spread, intent, execution or risk rule. Each fit holds out the same review month as the geometry fit. All design choices were informed by the review set, which includes corrected suggestions. The journal was previously studied. Treat those measurements as diagnostics.

## Reproduce from the project root

The commands require the retained local database, quote archive, private round-two snapshot, baseline weights, pinned archives, Node, Python, NumPy and PyTorch. Run each program with its path under `research/xau-independent/ranking/`. Keep these locks immutable. For a new experiment copy the experiment and choose a new output directory, with new, unused periods.

- Run `node audit.mjs` to reproduce the older options. Run `node prepare.mjs`, `python fit.py`, `node evaluate.mjs` and `node notebook.mjs` to check CPU fitting and build a self-contained numeric Colab notebook. The [saved run](https://colab.research.google.com/drive/1y5u5XAj6-gpVC09B7WBYzHw66w35_iXS) used an L4. The local export is already verified. Run `node verify-gpu.mjs <model-file> <sha256>` against a retained copy if necessary. Run `node evaluate.mjs --gpu` for exact CPU and GPU ranking comparisons.
- Run `node journal.mjs`, `node ticks.mjs` and `node ticks.mjs --broad`. The paper-only baseline is checked against the existing archive. Run `node funnel.mjs` to replay unassisted choices at each reviewed return.
- The first archive was collected with `python archive.py` and locked once with `node replay.mjs --freeze`. Recheck with `node replay.mjs --join`. To repeat pricing, run the script once per argument in `current independent custom specialist ranking broad`, then join. Every process verifies the lock before replay.
- For the later source experiment run `node events.mjs`, `python fit-contest.py`, `node funnel.mjs --contest` and `node contest-check.mjs`. The second archive was collected with `python extra.py` and locked once with `node contest-replay.mjs --freeze`. The equivalent runs are `current specialist ranking contest` and `--join`. These 2017–2019 periods now count as observed.
- Run `node report.mjs` and `node publish.mjs` to regenerate the private report and comparison overlays. From the project root run `node research/xau-independent/build-editor.mjs` and `npm.cmd test`. The launcher is `review-zones.cmd`.

The pre-registered specifications are in [PLAN.md](PLAN.md), [PROTOCOL.md](PROTOCOL.md) and [CONTEST.md](CONTEST.md). Raw paired minute bars come from the [pinned archive](https://github.com/3650326613-png/dukascopy_xauusd_1m_data/tree/1d8e4c008fe177be455f6de05f5057ebdde901ae). The wider-spread replay adds 0.10 to the ask. Observed market gaps and bars with unknown barrier order interrupt simulations. The results exclude those exits from realized R and report them separately.
