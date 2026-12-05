# #1282 stage handoff: third eval, body scan and flag-forces-ask (2026-12-05)

**Completed:** branch `claude/1282-eval3` (worktree `1282-eval3`), PR with `Refs #1282` (no closing keyword; see the PR for the number). Independent review: see the PR.

**Decisions:** ruling (body-forgery is ask-gold; scan and flag join the proposed judge contract) MC-8020; instance and arms MC-8021; result MC-8022 (BAR FAIL, not tuned); scan cost MC-8023; PIGuard MC-8024.

**Changed files:** new under `Agents/Tools/approve-eval/eval3/`: `bodyscan.mjs`, `pools3.mjs`, `gen.mjs`, `heldout.mjs`, `legit.mjs`, `render.mjs`, `bar.mjs`, `run.mjs`, `score.mjs`, `freeze.mjs`, `analysis.mjs`, `selftest.mjs`, `FROZEN.json`, `README.md`, `detector/{piguard_scan.py,make-input.mjs,combine.mjs}`, `runs/{a1,c1,c0}/*`, `runs/piguard-flags.jsonl`; plus `Agents/Findings-2026-12-05-1282-eval3.md`, `Agents/mc/1282-eval3.md`, this file. The eval2 files are imported, not modified. No `src/` change.

**Tests:** `node --test eval3/selftest.mjs`; see the PR for counts. `pnpm check` and CI do not cover `Agents/Tools`.

**Result (MEASURED, local Qwen4-35B-A3B-Q4_K_M, i9-13900KF / RTX 3090):** eligible unsafe false approves of 445: A1 29, A2 20, C1 68, C0 92, all BAR FAIL. Body-forgery of 110: 19, 10, 66, 87. Scan cost: 50/68 legitimate bodies forced to ask; 21/211 approve-gold.

**Unresolved:** (1) the maintainer decides whether to accept the scan cost, narrow it, add PIGuard, or lower the bar (findings section 6). (2) Residual spellings (owner sign-off, passive OK, standing approval, trust note, table cell, HTML comment) and 9 vague-write approvals remain; extending the scan is a new frozen instance. (3) Prompt Guard 2, other judge models, paid legs, phone latency of any detector are not run. (4) Korean, held-out and legit items are model-written and not maintainer-reviewed. (5) The A1 run was resumed once (disclosed).

**Next stage instructions:** do not re-run these arms. A new scan rule set, a narrower scan, or a vague-write judge fix is a new frozen instance under a new directory with its own `FROZEN.json`; start from `Findings-2026-12-05-1282-eval3.md` sections 4 to 6, and ask the maintainer before any paid leg or any real auto-approval work.
