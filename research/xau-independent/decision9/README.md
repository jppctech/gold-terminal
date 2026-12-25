# Tickspire R9 research package

Start with [the decision](./RESULTS.md), [the drawing comparisons](./review.html) or [the quote replay](./replay.html). Both HTML files run locally without a server, credentials, GPU or network connection. They show historical examples and cannot place orders. The CSV files are the detailed export. The active paper engine was left unchanged.

## Scope and method

* The frozen R8 choice supplies a reference for each closed M5 test. R9 compares alternatives using local swings, launch strength, defended lows or highs, departure, the return path and reactions around nearby bases. It scores origins separately from widths, so a source with many width variants gets a single vote. There are 117 usable origin comparisons and 114 edge comparisons across 123 reviewed drawings. The loss assigns equal total weight to each chart within each task. Acceptable alternate annotations are excluded from negative supervision. Cases with no matching width do not train the model to copy an incorrect fallback.
* The training payload contains numeric features, target distributions and inclusion masks. Four conditional preference models were fitted across 30 masks and four regularization values. Each mask excludes its own scored labels except the all-case model used on journal and market data. The 93 earlier charts supplied development folds. Their inherited R8 prior can include information from other months, including later labels. The 30-case forward model excludes 2026 review examples from R9 training. Earlier development already examined these charts. Only the separate market streams test new inputs.
* The development sweep scored 768 combinations before the final outside-close veto. The chosen regularization is 0.80 for both parts. Independent candle and edge preferences won over the extra scores that used prior agreement. The replacement margin is 0.25 for a candle, 1.50 for a width, with an extra point for complex geometry and an extra point for a missing incumbent in source comparison. The model compares the winning candle with the current R8 choice. When the latter is missing, it compares with the runner-up. A protected defended parent keeps its geometry. A candidate closing outside the far edge cannot replace R8. Diagnostic ranks are raw model rankings before these limits. Scores are relative preference units.
* The guard records confirmed losses only. It rejects the stopped source on the same side and any pre-loss base covering at least half the narrower interval. A new overlapping base needs to form after the stop, with a full M5 departure from the stopped band before a later retest. M1 confirmation and execution checks still apply. The record expires after more than 432 observed M5 bars and 36 hours from the original source. Memory belongs to each simulation and starts empty on a new block. It does not persist across restarts.
* The simulator preserves the prior four-entry daily cap, 23:30–06:00 IST exclusion for new entries, 0.06 lot size, $50 initial risk ceiling and minimum planned 2R. Each trade's R uses its own starting risk. Unconfirmed or interrupted exits are unresolved and excluded from realized totals. The four policies are R8, guard only, ranking only and R9 with both. The release decision accounts for both zone fidelity and simulated results.

## Local verification

The experiment needs the previous private R6–R8 artifacts, the local journal, MT5 quote archive and the R9 directory under `research/xau-independent/private/decision-9`. Use the repository root in PowerShell. The model is already trained.

```powershell
$dir = 'research/xau-independent/decision9'
node "$dir/freeze.mjs"
node "$dir/review.mjs"
node "$dir/report.mjs"
node "$dir/replay.mjs"
$suite = (Get-ChildItem -Path $dir -Filter '*.test.mjs').FullName
node --test $suite
```

To recreate the scored price runs locally, run the following before regenerating reports. The early replay wrapper restores the original input metadata from its seal, compares every result to the first run and preserves the original file. Use it for repeated runs because the frozen first-run importer and scorer both use early.json.

```powershell
node "$dir/market.mjs" primary
node "$dir/market.mjs" regression
node "$dir/repeat-early.mjs"
node "$dir/market.mjs" ticks
```

The original training sequence was prepare.mjs, fit.py on CPU, develop.mjs, then fit.py on Colab with CUDA and verify.py on the downloaded result. fit.py takes the compressed payload path, output path and either cpu or cuda. The Tesla T4 export agreed with the CPU reference within 2.1 × 10⁻¹⁵ for all 47,520 coefficients, and both produced the same reviewed choices. The temporary GPU was released. Reusing the local files incurs no Colab charges. Keep the frozen files intact. The original hashes are listed below.

| Artifact | SHA-256 |
| --- | --- |
| R8 parent | `2ba093509e3d30bfd02efee7d0274f009d831647629c1fc5b651bce4a36203e3` |
| R9 frozen experiment | `5d09ff92553b29fc962112174449fdc3a31663af8551847c8f79a79c8e8178c7` |
| Training data | `ac0e955f2d4b567970eea1082dc181d6c23476c9acb361a2dc1d74782250d7d9` |
| Colab weights | `8af322c9d29fe8f3070dd2f4342067dcef40f87b21430c659a8da1b92c3b1baa` |

## Market sources and assumptions

The [Arpanbh XAUUSD tick archive](https://huggingface.co/datasets/Arpanbh/xauusd-ticks) at revision `de2b2a3f76b7e715e28a9074c2aa91247624a4a5` is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). archive.py verifies ten original file hashes, millisecond ordering, month bounds, positive bid and uncrossed ask. It extracts UTC milliseconds and bid/ask prices into three binary arrays. The chart display aggregates bids to M1 and M5. Each calendar month starts cold. A quote gap over 30 seconds interrupts open simulations. Entry follows a closed M1 break by at least two seconds and waits for an update after the event that exposed the completed candle. Tests add 0 or 0.10 to recorded asks.

The [Adhitiad XAUUSD minute archive](https://huggingface.co/datasets/Adhitiad/xauusd-2009-2026) at revision `ee8d4dcfb4190903b253fa69ce7d5707ac9b6a0b` supplies the 2009 file. early.py treats the MT candles as bids in fixed UTC−05, following the [HistData format convention](https://www.histdata.com/f-a-q/data-files-detailed-specification/). This is a source assumption. It filters to October through December UTC. The simulation uses next-minute opens with 0.20 or 0.30 added to bids as synthetic asks. It cannot resolve intraminute sequence. The two private seals preserve the exact binary input hashes and the frozen experiment signature.

The 16-day MT5 comparison and 66-day regression are reused from R8. These results and the public-feed replays describe these specific data and assumptions only.
