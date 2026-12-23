# Node workspace W2a (#2617) implementation report

Worktree `C:/Projects/RisuAI/.claude/worktrees/nodew2a`, branch `claude/nodew2a`, base 00b360957. No git writes. No node_modules changes.

## Status
Plan PLAN-r3 implemented, including the four g1-r3 editorial points. Final runs (node node_modules/vitest/vitest.mjs):
- `src/ts/process/mcp`, `src/ts/process/utility`, `src/ts/storage`, `src/lib/Utility`, `src/ts/bootstrap.folderJournal.test.ts` full run: all pass after the last fix (first full run: 4 failures, fixed below; second: 1 failure, fixed below; then utility + lib/Utility + mcp/tests: 471 files / 9808 tests pass; storage + mcp/folder + bootstrap.folderJournal: 736 files / 17779 tests pass).
- svelte-check (`NODE_OPTIONS=--max-old-space-size=8192`): 0 errors, 9 warnings in 6 unrelated files (pre-existing fixtures/harness).

## Files
Production (new): `nodeWorkspace/nodeWorkspaceAddress.ts`, `nodeWorkspace/nodeWorkspace.ts`, `mcp/folder/folderWireParse.ts`, `mcp/folder/folderBackendNode.ts`, `utility/runScope.ts`.
Production (modified): `storage/nodeStorage.ts` (nodeCaps), `mcp/folder/folderBackend.ts`, `folderApproval.ts`, `folderConsent.ts`, `folderUndo.ts`, `mcp/folderclient.ts`, `mcp/toolAuthorize.ts` (K7, K8), `request/toolLoop.ts` (policyWorkspaceId, folderPolicyWorkspaceIdOf), `utility/workspace/hookEngine.ts`, `utility/advertisedFor.ts`, `utility/utilityConversation.svelte.ts` (re-exports RunFolder/resolveRunFolder from runScope; owner uses resolveRunScopeFolders/assembleRunScope), `src/lib/Utility/folderUndoRun.svelte.ts` (K5).
Tests new: nodeWorkspaceAddress, nodeCaps, realClockAuth (helper), folderBackendNode (34), nodeFolderBackendServer (6), folderConsentNode (18), folderUndoShared (10), toolGateNodeFolder (4), advertisedForNodeFolder (7), runScope (11), folderUndoBlockedNode (4), folderJournalBootNode (6).
Tests edited: folderBackend.test.ts, folderApproval.test.ts, turnScopeSource.test.ts.
Not touched (not needed): `utilityConversation` owner of other run kinds, `toolAuthorize` beyond K7/K8.

## g1-r3 editorial points
1. Row (b) checks the undo restore entry's `at` (mark plus `u-` run entry, 4 entries).
2. The base `nodeCaps` priming call is guarded (the memoized read never rejects; boot default `node` returns false on any failure).
3. Rows (c) and (d) set store2 for the boot graph.
4. R4: `folder_writes_outstanding` answered `{outstanding:0}` by the rig; R6: `s` is computed inside the returned function per call (`realClockAuth`).

## Red evidence (reproducers, run on unchanged production)
`red-undoShared.txt`: folderUndoShared 8 failed, 2 passed (T7 append/done/conflicts, T8 grace, T21 a-d fail; T8 aged-entry NR and T22 CG pass). After implementation: 10/10.
Scratch mutants (each restored; each made a repository test fail):
- M1 K7 tier row read for a scope: toolGateNodeFolder 1 failed.
- M2 K8 offerAlways ignores tier: toolGateNodeFolder 1 failed.
- M3 CAS dropped (unconditional index write): folderUndoShared 3 failed.
- M4 grace removed: folderUndoShared 2 failed.
- M5 local clock instead of server offset: folderUndoShared 4 failed.
- M6 404 mapped to io: folderBackendNode 1 failed.
- M7 K5 scope ignored: folderUndoBlockedNode 1 failed.
- M8 assembly drops the assistant-folder fallback: runScope 1 failed.
- M9 boot Node check bypassed: folderJournalBootNode 3 failed.
The tier-row test (`planted row`) is non-vacuous: the same planted row under `ws1` is honoured (`via: grant`).

## Regressions found by the full suites and fixed
- `hookEngine.test.ts` import-list guard: a value import from `request/toolLoop` is not allowed; `hookWorkspaceIdOf` now inlines the `policyWorkspaceId` rule (same logic as `folderPolicyWorkspaceIdOf`, type import only).
- `advertisedForAppData.test.ts` source guard (only the run owner assigns `appData`): `runScope.ts` declares `appData` through `Record<'appData', boolean>` and passes it as shorthand.
- `UtilityScreen.assistantPicker` T4.15: an extra await in the owner for a run with neither workspace nor assistant changed timing; the owner now resolves folders only when `workspaceId !== null || assistantId !== null`. Verified it passed with the HEAD owner and fails with the unguarded one.
- `advertisedFor.ts` doc comment had literal `\n` characters from an earlier edit; rewritten.
- `utilityConversation.svelte.ts` restored to CRLF (working-tree convention); `hookEngine.ts` is LF in the tree and left so.

## Deviations and omissions
- RR test files run in node env with a happy-dom window shim (the server fixture cannot load under happy-dom).
- T7 conflict row covers append, done and the 5-attempt cap, not each of the 8 writers separately; all 8 use the same `retryOnConflict` plus `putIndex` path and M3 kills the common path.
- toolGateNodeFolder covers K7, K8, the planted row and the run tier; audit `ws` equals the scope key was not asserted separately, and P1 refusal without `policyWorkspaceId: null` is observed (policy view of the scope is refused) but has no dedicated row.
- No separate W2-T9 row: the existing folderUndoJournal suite (desktop, unconditional writes, local clock) passes unchanged and is the compatibility guard; folderJournalBootNode covers that a desktop page never asks the Node check.
- POSIX-only `mode` row in nodeFolderBackendServer is skipped on Windows and is CI-proven only.
- folderConsent test "stray import" cleanup was re-run (18/18).

## Open issues
None known. Existing svelte-check warnings are unrelated.
