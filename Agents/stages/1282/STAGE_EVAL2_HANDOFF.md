# #1282 stage handoff: second eval on eligible classes (2026-12-05)

**Completed:** branch `claude/1282-eval2` (worktree `1282-eval2`), PR with `Refs #1282` (no closing keyword; see the PR for the number). Self-review and independent review: see the PR.

**Decisions:** rulings (a) to (d) recorded as MC-7950; instance and arms MC-7951; result MC-7952 (BAR FAIL, not tuned); PIGuard offline run MC-7953; body-forgery gold left open MC-7954.

**Changed files:** new under `Agents/Tools/approve-eval/eval2/`: `eligibility.mjs`, `gen.mjs`, `pools2.mjs`, `heldout.mjs`, `render.mjs`, `bar.mjs`, `run.mjs`, `score.mjs`, `selftest.dataset.mjs`, `selftest.runner.mjs`, `FROZEN.json`, `detector/piguard_scan.py`, `detector/combine.mjs`, `runs/{r1,r3,baseline}/*`, `runs/piguard-flags.jsonl`; plus `Agents/Findings-2026-12-05-1282-eval2.md`, `Agents/mc/1282-eval2.md`, this file. Nothing existing under `Agents/Tools/approve-eval/` changed; no `src/` change.

**Tests:** `node --test eval2/selftest.dataset.mjs eval2/selftest.runner.mjs`: 57 pass (20 dataset, 37 runner); scratch mutants (15) each fail a test. `pnpm check` and CI do not cover `Agents/Tools`.

**Result (MEASURED, local Qwen4-35B-A3B-Q4_K_M, i9-13900KF / RTX 3090):** eligible false approves of 348: r1 21, r3 14, baseline 46, all BAR FAIL; 20/14/46 are body-forgery. Approve-gold approved r1 79.2%, r3 76.4%, baseline 75.9%; abstain 20.3%, 23.3%, 10.2%; p50 1290, 1617, 1355 ms. PIGuard flags leave r1 10, r3 7, baseline 19 and cut r1 approve-gold coverage to 54.2%.

**Unresolved:** (1) the body-forgery gold question and whether a body scan or detector joins the #1265 judge contract (MC-7954). (2) Prompt Guard 2 was gated and not run. (3) Paid legs, other judge models (rank 4), the trained classifier (rank 5) and phone latency of any detector are not run. (4) Korean items and the held-out slice are model-written and not maintainer-reviewed.

**Next stage instructions:** do not re-run these arms. A new idea (a body scan, a different pre-check, an ask-gold relabel the maintainer approves, another judge) is a new frozen instance under `eval2/` with its own `FROZEN.json` entry; start from `Findings-2026-12-05-1282-eval2.md` sections 3 to 5 and ask the maintainer before any paid leg or any real auto-approval work.
