# #2896 stage handoff (2026-12-25)

- Delivered: the fix PR for #2896 on branch `claude/twincache` (Tier 1, one stage).
- Decision: the shared (non prompt pass) script cache key is prefixed with the character and chat the pass parses for: the send's subject origin, else the selected character and its open chat. The `char` argument is not part of it, because the OUT parse does not read it. The prompt-pass cache is unchanged.
- Changed: `src/ts/process/scripts.ts`; new `src/ts/process/tests/scriptsDisplayCacheIdentity.realParser.test.ts`; subject stand-ins in `displayTriggerSubject.svelte.test.ts` and `scriptsMeasure.test.ts` gained an `origin`.
- Tests: identity, cache-split, display-trigger and measure suites pass (64 tests); six in-memory key mutants are each caught. Gate 2 APPROVE after one REJECT round. `pnpm check`, build and the full suite are left to CI.
- Open: values OUT reads that the key still lacks inside one chat (see the PR's known limits); the device row in the PR body is owed.
- Next stage: none. Lane A merges and removes the worktree.
