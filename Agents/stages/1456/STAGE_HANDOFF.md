# #1456 stage handoff: RapidCBS and Rust migration research

- **Stage:** single research stage, docs only. Branch `claude/1456-research`, worktree `1456-research`, base origin/main `ca9d04ca9`. PR closes #1456.
- **Deliverable:** `Agents/Findings-2026-12-07-rapidcbs-and-rust-candidates.md`.
- **Decisions made in this stage:** none new (no MC entries; MC block 8600-8609 unused). The recommendations are approach opinions for the maintainer.
- **Changed files:** the findings file and this handoff. No application code.
- **Evidence:** four read-only investigator packets in `%TEMP%\risu-b715\1456\reports\` (r1456-hot, r1456-sem, r1456-adopt, r1456-cand). RapidCBS was shallow-cloned at `1d89dfb5` into `%TEMP%\risu-b715\1456\src\rapidcbs` and read as text; nothing in it was built or run. Gate 2: a fresh doc-verifier on the consequential claims (result in the PR body).
- **Tests:** none (documentation only; CI skips `Agents/**`). Nothing CI-covered imports these files.

## Unresolved
- CBS cost on the phone is unmeasured; RapidCBS wasm size and wasm32 buildability are unmeasured.
- Whether the fork's host-state CBS divergences a1-a6 are each backed by a recorded MC: TODO(evidence).

## Next steps (filed as follow-ups 2026-12-07 at the maintainer's choice: #1457, #1458, #1459)
1. #1457 CBS measurement: vitest/Node microbenchmark of `risuChatParser` (about 1-2 h), then a `kind: 'cbs'` counter in `chatPhaseRing.ts` on a synthetic fixture (findings Q1). A Note 9 row only if the PC share is material; it needs the maintainer.
2. #1458 Import commit marks: ring marks inside `commitStore2Import`, rerun the #166 import table on current main (Note 9).
3. #1459 Asset sweep: investigate why the manual orphan plan is 70-250x the dry-run (JS side).
4. Already owed: #1131 device rows (N5, N7b, fresh-library restore) and one #1445 tiny-asset import row.
5. A RapidCBS wasm scratch build (size, wasm32 buildability, Note 9 Context build plus render timing) only after step 1 shows a payoff; it runs the crate's build scripts and needs its own authorization.
