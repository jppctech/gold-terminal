# XAUUSD confirmation study

The files in this directory run offline research. They never connect to a broker. The learned confirmation policy remains outside the installed scanner. Results do not meet the promotion criteria.

- [Iteration scorecard](../private/confirmation-5/progress.md) compares the common MT5 tape, the five-year backfill and the three separate held-out checks.
- [Trade review](../private/confirmation-5/entry-review.html) shows the original source, M5 reaction, M1 trigger and exit for 52 resolved trades from 2015–16. Hiding outcomes combines the case groups so the group name does not reveal a loss.
- [Full analysis](../private/confirmation-5/analysis.md) records the three decisions, simulation assumptions, scoring diagnostics and journal results.
- [Training notebook](../private/confirmation-5/Tickspire-confirmation-22fc490323.ipynb), [verified L4 export](../private/confirmation-5/gpu.json) and [parity receipt](../private/confirmation-5/parity.json) are local copies. The notebook contains the training inputs and code. It does not rely on the remote cell outputs.

## Verify the saved study

Run from the project root with the original local, ignored archives present.

```powershell
node research/xau-independent/confirmation/verify.mjs
node research/xau-independent/confirmation/cases.mjs
node research/xau-independent/confirmation/report.mjs
node research/xau-independent/confirmation/progress.mjs
node --test tests/xau-confirmation.test.mjs
```

The reports verify the frozen policies, hashes, prior study dependencies and ledger summaries. They need the private files from this workstation. The decision tests that use no private data can also run separately. Full validation uses `npm.cmd test`.

## Experiment sequence

1. The round 4 source and target scanner is loaded by `base.mjs`. The paired archive is read by `io.mjs`. The scripts `collect.mjs` and `shadow.mjs` create distinct entry and hypothetical observations. Use years 2015–20 and 2022–23 as arguments. The separate 2024 development data is only used by the collector.
2. `pack.mjs` records the selected feature columns, masks unresolved labels, removes duplicate auxiliary examples and writes the compressed numeric payload. `fit.py` runs the CPU reference using PyTorch. `notebook.mjs` packages the same fit for Colab. The model is verified from the exported line in `export.txt`. Only numeric observations grouped by year are embedded in the notebook.
3. [Initial protocol](PLAN.md) uses the first lock and 2013–14. [Revised protocol](SECOND.md) uses the second lock and 2011–12. [Setup-specific protocol](SCOPED.md) uses the final lock and 2010. The archive collectors pin the public feed and validate both sides. The three simulation drivers are `run.mjs`, `reserve.mjs` and `final-check.mjs`. They use exclusive creation for original holdout ledgers.
4. The journal scripts use the stored MT5 bars and quotes. The trace script verifies its observation hooks reproduce the saved ledgers on the original and revised paths. `cases.mjs` combines them with historical candles. The outcome of a later retry is kept separate from the original quote. A blocked side is distinguished from a direct rejection.
5. `backfill.mjs` takes arguments such as `scoped-2013` and writes separate retrospective ledgers. `progress.mjs` compares the models at the original spread and a 0.10 increase to the ask. Every viewed period is now development evidence, including 2010.

## Limitations

The older historical years measure transfer to a different period. Forward evidence is still missing. The three rounds of testing reused one trained set of L4 weights with distinct decision policies. The 123-zone comparison is independent of the 14-entry journal metric. The final rules do not change the zone selector. No 99% claim is supported.
