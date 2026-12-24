STATUS: PLAN READY

# #2879 revision r3

Precedence: this file, then `revision-r2.md`, `addendum.md`, `plan-r1.md`. Only deltas are here; everything else in r2 stands.
Base de795f4d7, worktree undoenv. F/ = `src/ts/process/mcp/folder/`. I read source and ran Node scripts (type checks, an import graph and searches). No vitest, `pnpm`, server or build was run.

## Summary
- F5, F6 and E1 are addressed. Two existing test files join the file table; each gets a small edit.
- `listFolderUndo` reads the limits after the consent check.
- The search for the whole class found no third file to edit.
  - Types: with the contract change patched in memory, 7171 `.ts` files give one new error, the F6 file. With both test edits applied, the two files have no error.
  - Run time: only `nodeWorkspaceUndoList.test.ts` lists over a store without `capabilities`.
- One rule is now written down: `undoLimitsOf` treats an absent `workspaceUndo` like `null`.
- The mechanism, server rules, readme and strings are unchanged.

## Requirements and scope
Unchanged.

## Approach and stages (changes)

### 1. F5: `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceUndoList.test.ts`
Two edits, no assertion changes:
- In the `appStore` mock, the object that `getAppStore` returns gains `capabilities: { conditionalWrites: false }` as its first property.
- In the header comment, "`listFolderUndo` is unchanged, so they pass before and after" is no longer true. New wording from "The U-T4 rows" on: "The U-T4 rows are compatibility guards: they pass before and after. For them the byte store (one index value, no conditional writes, so the list uses the fixed limits) and the consent are mocked; the consent answers the Node canon only while the workspace switch is on."

`false` keeps the row about what is listed, without a caps request. T9 covers the limit on a shared journal.

### 2. Where `listFolderUndo` reads the limits
After the `boundTo` check and before `listedItems`, inside the existing `try`, and only when the caller passed no `limit`. Reasons:
- Without consent the answer is an empty list, so the limits are not needed.
- A failure while reading the limits cannot turn that correct empty answer into `disabled`.

The first U-T4 row still needs edit 1, because it passes the consent check.

### 3. F6: `src/ts/bootstrap.upstreamAgreement.svelte.test.ts`
The object that `nodeCapsMock` returns gains `workspaceUndo: null` after `serverClockOffset: 0`. Nothing else changes. The row that expects exactly one `nodeCaps` call stays green: the mock answers `workspace: false`, so the boot work stops before it would read the limits.

This replaces the last paragraph of r2's section "Search for exact caps comparisons": "Most tests that replace `nodeCaps` use `vi.mock` with a string path, which is not type-checked. `bootstrap.upstreamAgreement.svelte.test.ts` uses `vi.mock(import(...))`, which is checked against the real module, so it needs the new field."

### 4. An absent `workspaceUndo`
`NodeCaps` requires the field and the real `nodeCaps()` always sets it, so only a test mock can leave it out. `undoLimitsOf` tests for a falsy value, not for `=== null`. Then `undefined` gives `null`: nothing is evicted or trimmed, the list shows 50, and nothing throws. No test or mutant is added, because the product cannot reach this.

If a mock has no `nodeCaps` at all, reading it throws. `capsLink` then logs the error and evicts nothing. The boot work already fails there on the base. The list would answer `disabled`. No existing test gets there (table c).

### 5. E1: A11, restored
A11: the approval card of a Node assistant folder says the change can be undone while its Undo copy is kept, in all 8 languages. The desktop, Android and delete notes are unchanged (checked in the diff).

## Search for the whole class

### a. Type-checked mocks of `NodeCaps`
`d4-types.mjs` checks every `.ts` and `.svelte.ts` file of `tsconfig.json`, not only those that name `nodeCaps`. It patches three contracts in memory: the caps field, the `limits` parameter of the three selectors, and the optional `limit` of `listFolderUndo`.

| Run | Files | Errors |
|---|---|---|
| Base | 7171 | 151 |
| Patched | 7171 | 152 |

- The one new error is `bootstrap.upstreamAgreement.svelte.test.ts:86`, TS2769. **Edit.**
- The 151 base errors come from this method: most say that a `.svelte` module has no such named export, which plain TypeScript cannot see. They are the same in both runs.
- `d4-fix.mjs` checks the two edited test files: 1 error with the contract alone, 0 with both edits.

`.svelte` files are not checked by the script. Six of them name a changed name, and I read each use:

| File | Use | Verdict |
|---|---|---|
| `McpServerLibrary.svelte`, `WorkspaceServers.svelte` | Read `caps.privateProxy` | Safe |
| `ManagerAssistantWorkspaceUndo.svelte`, `ToolStepList.svelte`, `WorkspaceManager.svelte` | Call `listFolderUndo` with two arguments | Safe |
| `ManagerAssistantFolders.svelte` | Reads `FOLDER_UNDO_CAPS.entries` | Safe |

What remains for `pnpm check`: the `.svelte` files themselves.

### b. Stores without `capabilities`
Only `listFolderUndo` becomes a new reader of `capabilities`:
- A journaled write already reads it in `putIndex`. Without it the append fails on the base, so no `capsLink` follows.
- The boot work already reads it in `journalNow`, before its first link.

`d4-graph.mjs` follows the imports of all 5075 test files up to their mocks. 2175 can reach the real `folderUndo.ts`; 360 of those replace `getAppStore`.

| Group of the 360 | Count | Verdict |
|---|---|---|
| Reach `listFolderUndo`, directly or through one of its three components | 23 | See below |
| Do not reach it | 337 | Safe. Many of their stores have no `capabilities`, but nothing new reads it |

The 23:

| Tests | Store | Verdict |
|---|---|---|
| `nodeWorkspaceUndoList` | Object with only `read` | **Edit** |
| `lib/Manager`: `ManagerVoice`, `ManagerAssistantNodeFileChanges` | Memory store | Safe |
| `lib/Utility/tests`: `openViewLineNode`, `openViewLinePageRun`, `ScriptApprovalDialog`, `ToolStepListGrantUndo`, `ToolStepListUndo`, `UtilityScreen.autoRead`, `UtilityScreen.readAloud`, `WorkspaceFolderSection`, `WorkspaceFolderUndo`, `WorkspaceScripts`, `WorkspaceScriptsNoRead` | Memory store, directly or through a helper | Safe |
| `F/tests`: `folderConsentNode`, `folderUndoChain`, `folderUndoEngine`, `folderUndoGrant`, `folderUndoJournal`, `folderUndoSaf` | Memory store, directly or through `folderUndoRig` | Safe |
| `mcp/tests`: `mcpFolderClient`, `toolGateFolderDelete`, `toolGateFolderWrite` | Memory store, directly or through a helper | Safe |

- The memory store has `capabilities: { conditionalWrites: false }`.
- `folderUndoShared` does not call the list today. T9 adds the call, over the real Node store, which has the field.
- Tests that keep the real `getAppStore` get a real store, which has the field. None of those that reach the list injects its own store.

### c. Tests that replace `nodeStorage`
All 23 files. The limits are read from `nodeCaps` only on a store with conditional writes.

| Tests | Mock | Verdict |
|---|---|---|
| `bootstrap.upstreamAgreement` | Own `nodeCaps`, `workspace: false` | **Edit** (types). At run time the boot work stops first |
| `folderConsentNodeRestore` | `nodeCaps` answers only `workspace` | Safe: memory store, and no journal call |
| `McpServerNodePage`, `nodeLibraryFetch`, `mcpOAuthSignIn.node`, `libraryTransport.node`, `runServerToolsNode`, `nodeLibrarySender`, `nodeOAuthRoundTrip` | Own `nodeCaps` without `workspaceUndo` | Safe: they test servers and sign-in, no journal call |
| `AdvancedSettings.nodePrivateProxy`, `AdvancedSettings.privateNetwork`, `interceptorChannels`, `interceptorSkip`, `interceptorSkipFollowups`, `interceptorStall`, `hybridSendChannel`, `globalApi.deferredSecret`, `globalApi.proxyJobTicket`, `secretRef` | No `nodeCaps` | Safe: no journal call |
| `backupServerStream`, `backupStreamNode`, `assetSweepNodeChain`, `autoGcNodeChain` | Keep the real `nodeCaps` | Safe |

"No journal call" rests on a text search of each file for the folder tools, the journal functions and the list components, not on a run.

Tests that use the real `nodeCaps` with `{ workspace: 1, now }` get `'default'`, so they keep today's limits.

### d. Tests that replace `folderUndo` or `folderUndoPlan`
12 mocks, all of `folderUndo`; none of `folderUndoPlan`. No spy on the changed functions.

| Tests | Replaces | Verdict |
|---|---|---|
| `ManagerAssistantWorkspaceUndo` | `listFolderUndo`, and expects the call `(WS, CANON)` | Safe: the component still passes two arguments |
| `bootstrap.folderJournal` | `folderJournalAtBoot`, type-checked | Safe: its signature does not change |
| `ManagerAssistantFolders`, `WorkspaceToolGrantsFolderDelete`, `WorkspaceToolGrantsFolderTier`, `folderUndoRunGrant`, `ScheduledRunsUndoDialog`, `ToolStepListGrantUndo`, `ToolStepListUndo`, `WorkspaceFolderUndo`, `assistantDeleteWorkspace`, `utilityGrantRun` | Other functions | Safe |

Also checked: tests that read the source of `bootstrap.ts`. Besides `index.lazy` (r2) these are `desktopShellNative`, `schemeReads` and `bootMarks.build`. They look for code, not for the comment that changes. Safe.

COMPLETE for these searches. Limit: the graph sees imports written as plain text, and "reaches" does not mean "calls".

## Expected files (final delta to r2)

| File | Change | Who |
|---|---|---|
| `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceUndoList.test.ts` | Section 1: one property, one comment | Coder |
| `src/ts/bootstrap.upstreamAgreement.svelte.test.ts` | Section 3: one property | Coder |

With these two rows r2's table is complete. Both files are CRLF. No other worktree edits them.

## Invariants and compatibility
Unchanged.

## Required tests (delta)

| Id | Scenario | Class | Base result | Fixture and assertion |
|---|---|---|---|---|
| G2 | I2, I3 | CG | Green | The two U-T4 rows of `nodeWorkspaceUndoList.test.ts`, with edit 1 and unchanged assertions |

F6 needs no new row; `pnpm check` is its proof.

Targeted run, added to r2's list:
- Edited files: `nodeWorkspaceUndoList`, `bootstrap.upstreamAgreement`.
- `F/tests/`: all `folderUndo*` files and `folderConsentNode`, instead of only the ones r2 names.
- The list and the write path on a memory store: `ToolStepListUndo`, `ToolStepListGrantUndo`, `WorkspaceFolderUndo`, `WorkspaceFolderSection`, `ManagerAssistantNodeFileChanges`, `ManagerAssistantWorkspaceUndo`, `mcpFolderClient`, `toolGateFolderDelete`, `toolGateFolderWrite`.
- `bootstrap.folderJournal`, `desktopShellNative`, `schemeReads`.

The memory-store tests are there because the new asynchronous step makes the list and `capsLink` settle slightly later, also on desktop. I expect no failure; no search can prove that.

## Mutants to kill
Unchanged. M9 and M16 still cover the list and the store check.

## Risks and trade-offs
Unchanged.

## Finding dispositions (gate1-r2.md)

| Finding | Disposition |
|---|---|
| F5 | ADDRESSED: sections 1 and 2, file table, targeted run, G2 |
| F6 | ADDRESSED: section 3, file table, corrected sentence; checked with `d4-fix.mjs` |
| E1 | ADDRESSED: section 5 |
| Advice: search mechanically | ADOPTED: tables a to d |

## Premises
- REOPENED in source: `listFolderUndo`, `putIndex`, `journalNow`, `capsLink`, `folderJournalAtBoot`, `nodeWorkspaceAvailable`, `NodeCaps` and `readNodeCaps`, both edited tests, the memory store's `capabilities`, the six `.svelte` uses.
- INHERITED: everything else from r2 and the earlier files.

Artifacts in this folder: `d4-types.mjs` with `d4-types.out` (up to 10 minutes), `d4-fix.mjs`, `d4-graph.mjs` with `d4-graph.json`, `d4-mocks.mjs`. No repository file was changed.

## Open items
None. No new MC entry is proposed.
