# R6 zone competition research

All generated labels, market inputs, weights and review outputs are under `../private/competition-6`. The existing R4 and R5c policies are immutable. The new research scanner is separate from the installed bot. The parity test compares the scanner source with its earlier version to ensure that the only new behavior is the ranking hook.

## Run order

Run the Node scripts in this directory with the repository as the working directory. Local MT5 history, the paired bid and ask archive, the signed-off research artifacts and the private reviewed zones must be present. Python needs NumPy and PyTorch for the reference fit.

1. Run `collect.mjs`, `prepare.mjs`, `fit.py`, `notebook.mjs`, `batch.mjs`, `fallback.mjs`, `package.mjs` and `paired.py`. The independent outer folds each build geometry for every review. The full, later-label and month-exclusion models share no fitting decisions from their excluded reviews. The reused base scorer has prior market and journal exposure as described in the plan.
2. The delivered `R6-Colab.ipynb` uses the CuPy code from the successful T4 run. For unattended training use `colab run --gpu T4 research/xau-independent/private/competition-6/portable-training.py` and capture stdout to `export.txt` in the same private folder. No user identifiers, absolute prices, dates, trading account data or test examples are sent. The small matrix solves are on the Colab CPU. The batched contrasts, probabilities, gradients and Hessians run on GPU. The independent reference uses local PyTorch double precision.
3. Run `verify.mjs` and `review.mjs`. The local and GPU weights, trained comparison ordering and source decisions must agree. The review also checks the selection criteria in DECISION.md. `lock.mjs --freeze` is create-only. Use `lock.mjs` alone to verify an existing run. Preserve the original archive for comparison and use a separate experiment directory for any changes.
4. Run `journal.mjs` and `market.mjs 2026-05 2026-06 2026-07 2010 2011 2012 2013 2014`. The market results are create-only. Never treat these months as fresh in a subsequent round. Run `boundary.mjs`, `explain.mjs` and `diagnostic.mjs` for the UTC-only check, trace verification and rejected experimental gate. They leave the original test records intact.
5. Run `viewer.mjs` and `report.mjs` to generate the local case viewer, comparison, and trade ledger. Run `node --test tests/xau-competition.test.mjs` for the R6 tests. Some checks require the private research inputs.
