[APPROVE]

## Summary
F1 remediation holds. All four checks pass.

## Evidence
1. Key gone: `{#each entries as entry}` at the entries list in ManagerAssistantWorkspaceFiles.svelte. The other eaches (segments, lines, result.parts) are unkeyed. No per-row state, no bind:this and no focus handling. Row handlers close over `entry` from the each item, which is reactive, so unkeyed is safe. The component's reactive state is `dir`, `entries`, `lines` and `running`.
2. Mutant: scratch copy under %TEMP%\wsui2622-gate2r\mut (src, configs and a node_modules junction; the worktree was not touched). I restored `(entry.name)` in the copy. Result: 1 failed, 16 passed. The failing test is "(NR) two entries with an identical lossy name both list..." with `Svelte error: each_key_duplicate`. In the worktree, `node node_modules/vitest/vitest.mjs run src/lib/Manager/tests/ManagerAssistantWorkspaceFiles.svelte.test.ts` gives 17/17 passed.
3. CRLF: the component has 291 CRLF and 0 bare LF. The test file has 405 CRLF and 0 bare LF.
4. ManagerAssistantWorkspaceUndo.svelte keys its two keyed eaches on `run:${run}` and on `item.id`. `groupUndoByRun` emits each run once (an `emitted` set), and only for non-undo items with a non-null run. Grouped items are not also emitted as single rows. Item ids come from `mintEntryId`, which uses a time component plus 8 random hex. Neither key uses host-placed names, so the duplicate-name failure cannot occur there.

## Findings
None.

## Limitations
I did not inspect whether two journal entries could share an id through a corrupt journal. That is outside this remediation.

Scratch written: %TEMP%\wsui2622-gate2r\mut (copy with mutant) and this file.
