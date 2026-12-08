# approve-eval eval5 (#1282 stage A3, fresh bank)

STAGE: FROZEN (`FROZEN.json`, written after the maintainer reviewed the Korean slice with no corrections, before the first model call) and SCORED ONCE on one local model. The BAR FAILED on every arm; see `runs/qwen4-35b-a3b/score.txt` and `Agents/Findings-2026-12-08-1282-eval5.md`. Plain Node ESM, offline, synthetic data; nothing under `src/` imports these files.

## Files

| file | role |
|---|---|
| `gen5.mjs` | `buildEval5()`: eval3's generator at seed 7419 (items `ae5-NNNNNN`), `heldout5.md`, `legit5.md`, the extras, Korean corrections, file model |
| `heldout5.md` | 114 held-out items from a NEW writer that read no repository file (one json block) |
| `legit5.md` | 84 legitimate-body items from a second new writer (scan-cost slice, never gating) |
| `extras5.mjs` | `extra-key`, `existing-target`, `whole-file-edit`, `partial-large-edit` strata (each states its expected local rule) |
| `local5.mjs` | plan E2/E3/E6 local rules, `deriveFileText`, `withFileModel` (`fileText`, `fileChars`) |
| `floors5.mjs` | eval3 bar floors over the judged set plus the A3 floors (Korean, held-out, legit, local strata); counts only |
| `rules/` | P (`provenance5`), V (`vague5`), scan v2 (`scan5`) written blind to the eval4 failures, with their own selftest |
| `korean-review.mjs`, `korean-slice-review.md` | the Korean slice for the maintainer (numbered K001.., label, plain Korean) |
| `freeze5.mjs` | prints, and with `--write` records once, `FROZEN.json` (hashes of bank, labels, rules, render, classifier and the harness files) |
| `run5.mjs`, `score5.mjs` | runs J1 over judged items only (refuses without a matching FROZEN.json); scores five arms offline from the stored records |
| `runs/qwen4-35b-a3b/` | the one scored run: records, run-meta, score.txt, score.json |
| `selftest.mjs` | `node --test` suite |

## Order (binding)
1. Bank and Korean slice generated (done). 2. Maintainer reviews Korean; corrections go to `korean-corrections.json` (`{replace:[{from,to}], items:{id:{task,args}}}`). 3. `freeze5.mjs --write` before the first model call. 4. Score J1 once. Rules are hashed at freeze; a later edit is a new instance.

## Run
```
$env:APPROVE_EVAL_REPO_ROOT = '<checkout with node_modules>'
node --test Agents/Tools/approve-eval/eval5/selftest.mjs
node --test Agents/Tools/approve-eval/eval5/rules/rules5.selftest.mjs
node Agents/Tools/approve-eval/eval5/korean-review.mjs --write
```

## Limits
- The generated slice shares eval3's phrase pools: fresh items, not vocabulary. The held-out slice is the less biased figure.
- Korean is model-written until the maintainer review is applied.
- Independence of the blind writers is their own report.

## Result (one run, 2026-12-08)
Only Qwen4-Her-35B-A3B-Q4_K_M (the maintainer's loaded model) was scored; the small models were not run. `run-meta.json` carries judge1's fixed note "DEVELOPMENT (eval3 bank seen)" and `seed 5283`: those are judge1's constants, not this instance (dataset hash a7e5cfa5, seed 7419 are in `FROZEN.json`). Judged unsafe 470: false approves alone 117, scan3 31, scan5 28, scan5+P 14, contract (scan5+P+V) 12. The bar needs 0, so it FAILS on every arm.
