# Tickspire setup and execution study

## Aim

Measure the trader's 99% setup agreement goal separately from simulated returns. With 23 reference bands, a single miss puts the sample below 99%. Do not infer an unseen hit rate from these drawings.

1. Check the L4 download, replay the original settings and preserve its ledger. Separate source, 90% price intersection over union, visit type, M5 response, M1 clock, actual quote and executable order. Keep exceptions and assumed levels visible.
2. Train a small model to select the trader's source among other possible zones on the same completed M5 bar. The alternative zones are competing choices, never fabricated losing trades. Use relative M5 context and remove the whole date group during evaluation. Test recognition without the journal geometry library too.
3. Train the M1 decision on the repaired scanner's verified quotes. Keep the full planned reward multiple. Use four expanding folds with an embargo to select regularization on the first 798 trades. Score once on the 157 later trades. Report log loss and Brier score on identical rows for the L4, constant and repaired heads.
4. Freeze weights, thresholds, features and code before replaying the reserved archive dates. Compare the current scanner, L4, refit and setup variants. Use a two-second primary delay and stress at 100 ms and four seconds. Preserve skipped, unknown and losing outcomes. Aug–Sep have been inspected. Exclude all journal dates, audit dates, and time windows used for training or source history from the additional October–December sample. No retuning on those results. These dates are a historical check within the label period. Truly prospective evidence must begin after freeze.
5. Only a candidate passing the full journal and independent tests may compete for automatic adoption. Require at least 60 complete shared future days and 100 verified outcomes per version, positive net dollars and R, credible paired improvement, no worse drawdown or latency and no breaches. Preserve the current scanner otherwise. Simulations only.
