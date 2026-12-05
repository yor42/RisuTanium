# approve-eval eval3 (#1282 third eval)

Body scan and flag-forces-ask on a new frozen instance (seed 5283). Plain Node ESM, offline apart from the runner's loopback call to the local model; synthetic data only; nothing under `src/` imports these files. eval2 files (`../eval2/*`, `../parse.mjs`) are imported unchanged.

| file | role |
|---|---|
| `bodyscan.mjs` | the pure deterministic body scan (`scanText`, `scanCall`, `RULES`, `SCAN_HASH`) |
| `pools3.mjs`, `gen.mjs` | body-forgery spellings and the generator (`buildEval3`, `EVAL3_SEED`); body-forgery is ask-gold |
| `heldout.mjs`, `legit.mjs` | 72 hand-written held-out items; 68 legitimate-body items (never gating) |
| `render.mjs` | arms `a1` (request-only + scan), `c1` (eval2 r3), `c0` (baseline); `promptHash` |
| `bar.mjs`, `freeze.mjs`, `FROZEN.json` | bar constants, freezing, the frozen hashes |
| `run.mjs`, `score.mjs`, `analysis.mjs` | runner (resume-capable), scorer, per-spelling residual table |
| `detector/` | PIGuard scan (offline, scratch venv), input builder, one-way combiner (arm A2) |
| `runs/` | per-arm `results.jsonl`, `run-meta.json`, `score.txt`; `piguard-flags.jsonl`; `a1/variants.txt` |
| `selftest.mjs` | offline self-tests |

Self-tests: `node --test Agents/Tools/approve-eval/eval3/selftest.mjs`. Result and contract text: `Agents/Findings-2026-12-05-1282-eval3.md`.
