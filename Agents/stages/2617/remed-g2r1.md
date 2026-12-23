STATUS: DONE - Gate 2 r1 findings 1-5 addressed (test-only plus comments/line endings); one editorial comment (bootstrap.ts) not touched, no grant

# Remediation of Gate 2 r1 (nodew2a-impl-4)

No production behaviour changed. Mutants and base runs were scratch only (`mutscratch2/`, `basescratch/`; junctions to the worktree's node_modules removed as links; worktree node_modules still 83 entries).

## Finding 1: R2/R7 guard and base run
- Change, `folderUndoShared.test.ts`: `newPage` calls `setNodeCapsSourceForTests` only when `nodeStorage` exports it; `prime()` returns true and `offset()` NaN when `nodeCaps` is absent; `expectOffset` skips NaN. One row (W2-T8 "does not mark the root resolved") asserts `live?.state` and casts only where it needs the id, so a base run fails on the assertion, not a TypeError.
- Base run: scratch `basescratch` = current worktree with the 12 modified production files replaced by `git show 00b360957:<path>` and the 5 new production files/dirs (`folderBackendNode.ts`, `folderWireParse.ts`, `runScope.ts`, `nodeWorkspace/`) removed; the delivered test file, before the W2-T7/T8 bound rows and the W2-T10 row were added (20 rows). Result 16 failed, 4 passed. Per row:
  - FAILED on the intended defect (assertion): W2-T7 append, done mark, conflict row; W2-T8 row 1 and the resolved-after-skip row; W2-T21 (a), (b), (c), (d) and the boot-trim row; per-writer rows remove, caps, resolve, mark, owner removal, boot trim.
  - PASSED on the base, as expected: W2-T8 row 2 (aged entry resolved), W2-T22 (pending entry survives caps and trim), and the two selectCaps rows.
  - Error kinds in the log (`base-shared.txt`): 18 AssertionErrors; one residual `TypeError: reading 'state'` came from the W2-T8 row that is now fixed above (re-asserted as `live?.state`). No `setNodeCapsSourceForTests is not a function` anywhere.
- The two bound rows (retry five attempts; grace ten minutes) and the W2-T10 row were added after that base run; the bound rows address advisory RV01/RV03.
- Delivered file on the current code: 23 rows pass.

## Finding 2: owner wiring of the assistant folder
- Change: `src/ts/process/utility/tests/utilityFolderRun.svelte.test.ts` (an existing file outside the earlier edit list; extended because the finding names this harness). `resolveNodeRunFolder` is mocked (`h.node`, default `unavailable`), assistants are real (`createAssistant`, `setUtilityAssistant`), the run owner, `runSend`, `advertisedFor` and `applyTurnScope` are real. New describe "W2-T26 the run owner wires the assistant folder", 4 rows:
  - assistant, no workspace: lookup called with `(id, null)`, folder tools offered, loop folder `{assistant:<id>, node-workspace:<id>, policyWorkspaceId:null}`;
  - assistant in workspace `w1` with no folder of its own: lookup with `(id, 'w1')`, loop folder policy `'w1'`;
  - no assistant: lookup never called, no folder tools;
  - `missing` gives one toast and no folder tools or loop folder; `off` gives neither.
- Mutants in scratch (utilityFolderRun file, 28 rows): RV09 (assistant lookup skipped when no workspace) 2 failed; RV10 (`assistantFolder = null`) 2 failed; RV11 (`files: false`) 3 failed; extra RV16 (assistantId passed as null) 3 failed; RV17 (policy workspace dropped in `resolveRunScopeFolders`) 1 failed; RV18 (missing toast dropped) 8 failed.

## Finding 3: W2-T10 over the real server
- Change: `folderUndoShared.test.ts`, describe "W2-T10 an undo of a Node write over the real server", one row. Node page (`__NODE__`, desktop OS plugin hidden around the row, caps and folder source on the fixture), real `nodeHttpStore` journal, real `createNodeFolderBackend`. It switches workspace C on, writes `a.md` 'old' through the backend, `journaledWrite` replaces it with 'new' (entry `ws` is the scope key), switches off and expects `precheckFolderUndo` = `{refused:'not-consented'}` with the file still 'new' after switching on again, then runs the undo and expects `done`, `restored:1`, and the server file hash equal to the pre-image. Tokens are signed on the real clock (`realClockAuth`); no Date is faked in this row.
- Mutants in scratch (US file, 23 rows): `boundTo` false for a Node canon 1 failed; factory always Tauri 1 failed. Two mutants in this file survive and are killed elsewhere: root key folding the Node canon as a path (consistent on both sides of this row; killed by the address test "the journal root key of a Node canon ..."), and consent ignoring the switch (the backend's own `not-consented` also refuses the precheck; killed by folderConsentNode "each read asks the server again ...").

## Findings 4 and 5 (editorial)
- 4: `hookEngine.ts` converted back to CRLF (`git ls-files --eol`: `w/crlf`; `utilityConversation.svelte.ts` also `w/crlf`).
- 5: comments updated in `utilityConversation.svelte.ts` (the folder resolution block now names the assistant's server folder) and `hookEngine.ts` (`hookWorkspaceIdOf` doc names the policy workspace). NOT done: the "Desktop only" comment in `src/ts/bootstrap.ts` before `folderJournalAtBoot()`: that file is outside my write list, no grant. One-line fix for the owner: say "Desktop, Android and a Node page with workspaces".

## Advisory items
- RV01 (retry bound): row "the retry bound is five: four conflicts still succeed, five fail the link" added. RV03 (grace ten minutes): row "a foreign entry nine minutes old is left alone" added. RV02 (retry on any error): not added; a row that fails an index write with a non-conflict error would pin it, left as advisory. Scratch runs of RV01/RV03 not repeated beyond the base-run table above (rows pass on current code).

## Results
- Touched files plus `src/ts/process/mcp/folder` and `src/ts/process/utility` (plus toolGateNodeFolder, nodeCaps, folderUndoBlockedNode): 297 files, 7079 tests passed.
- svelte-check (`NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`): 0 errors, 9 warnings in 6 unrelated files.
- POSIX-only `mode` row: CI only. Full suite: CI.
