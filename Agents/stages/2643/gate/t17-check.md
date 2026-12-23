[APPROVE]

## Summary
Test-only change to src/lib/Utility/IrisTurnCards.svelte.test.ts (diff t17.diff, read in full). No blocking findings.

## Checks
1. No assertion removed or loosened: the diff has no deleted/changed expect lines. Only the fixed 20-spin loops were replaced by spinUntil(5 s deadline, throws with the rendered text on timeout). Every original expect after those waits remains.
2. Predicates are not vacuous. lifecycleShown only checks that the lifecycle container exists, so every content assertion (querySelector img/b/i/script null, textContent contains the raw markup, __pwn undefined) still runs afterwards. textShown predicates wait on text that the row then also asserts, which is a wait for the same text, not a substitute for the assertion; the timeout throws, so it cannot pass silently.
   {@html} mutant (EXECUTED): scratch copy of IrisLifecycleCard.svelte with the create title replaced by {@html read.fields.name}, redirected via a vitest config plugin in the scratch dir (worktree untouched). Result: 1 failed, 10 passed; T17 failed at `expect(root.querySelector('img')).toBeNull()` (Received the <img onerror> element), an assertion failure, not a timeout. Files: t17c-scratch/mut.config.mjs, t17c-scratch/IrisLifecycleCard.svelte.
3. Rows that expect nothing to render: those rows still call show() with no predicate (fixed spins, unchanged). The store2-stub row waits for the not-resident text (the terminal state) then still asserts the lifecycle card count is 0, so a wrongly rendered lifecycle card would still fail.
4. Runs (EXECUTED): `node node_modules/vitest/vitest.mjs run src/lib/Utility/IrisTurnCards.svelte.test.ts` x5: 11/11 passed each time. `... run src/lib/Utility`: 98 files, 1348 tests passed. (Invoked via node vitest.mjs rather than pnpm, per the junction rule.) git status afterwards shows only the two pre-existing modifications.

## Findings
None.

## Limitations
Flake absence over 5 runs is evidence, not proof; the deadline of 5 s sits well under the 20 s testTimeout.
