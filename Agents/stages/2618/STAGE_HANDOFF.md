# #2618 Node workspace W2b (lifecycle): stage handoff

Stage W2b of #2457, branch `claude/nodew2b`, planned on origin/main 3b2136957 and rebased onto origin/main after UI-1 (#2760) and folder E2 merged, 2026-12-23. PR: see the PR that closes #2618. Must merge before S3b's Node file tools (MC-14691).

## What landed

- **Page API** (`src/ts/process/utility/nodeWorkspace/nodeWorkspace.ts`, request helper in `src/ts/process/mcp/folder/folderBackendNode.ts`): `readWorkspaces`, `setSwitch`, `deleteWorkspace`, `clearWorkspaceSwitchesForRestore` over the W1b routes (`GET /api/workspace`, `PUT /api/workspace/:id/switch`, `DELETE /api/workspace/:id`, `POST /api/workspace/restore-clear`). No server change.
- **Switch (MC-14761, R-8)**: new `src/lib/Manager/ManagerAssistantNodeWorkspace.svelte`, mounted from `ManagerAssistantDetail.svelte`, shown only when `nodeWorkspaceAvailable()`. Off: after a 2xx, `setSwitch` awaits `removeFolderTierGrant(nodeWorkspaceScopeKey(id))` (both `assistant:*` tier rows and the reply allowances); a failed PUT removes nothing; a failed take-back is logged and the switch stays off. The help line carries the P4 shared-Undo sentence; turning on over existing files shows the count as a line (not a confirm; Gate 1 accepted).
- **Delete (MC-14765, F3)**: Node step at order 50 in `assistantDeleteSteps.ts`; steps gain optional `prepare(id)` (`assistantLifecycle.ts`), awaited before `infoOf` within one 5 s budget, failures tolerated, only when some step has one. The step's record is sealed by `describe`; a late caps/list reply cannot change it. Active: DELETE; 2xx (`removed`/`kept`) or 404 continue; other status or network failure throws and keeps the assistant. Then `removeWorkspaceToolGrants` and `removeWorkspaceFolderUndo` for the scope key, on Node pages only (PC-2). A grants-write failure returns the existing `grants-not-saved` note instead of failing the delete (PC-1).
- **Restore (MC-14766)**: `clearFolderConsentForRestore` (`folderConsent.ts`) gains a Node branch after the empty consent write, keyed on `nodeFolderPage()` (PC-3), so it runs at all four restore entries including the start-up restore before store2. 2xx with integer `off` / 404 (off 0) / anything else failed. `.bin` keep-sealed ORs `off > 0` into `removed`; `.rtb` gives `ok:false`.
- **Orphans**: new read-only `src/lib/Manager/ManagerAssistantOrphanWorkspaces.svelte` below the list in `ManagerAssistants.svelte`; one line says removal is by hand on the server; `server/node/readme.md` says how.
- **Copy**: 11 new `en.ts` keys plus a reworded `restoreFolderClearFailed` ("on a self-hosted server, also its workspace folder switches"; the product name is barred by `productName.test.ts`), all 7 locales by the translator (MC-058).

## Decisions

- No maintainer decisions were needed; no MC entries were written (block 15550..15559 unused).
- Plan choices PC-1, PC-2, PC-3 and "line, not confirm" accepted at Gate 1 r1.

## Gates and evidence (scratch `%TEMP%\risu-b715\nodew2b`)

Plan: `PLAN.md`, `PLAN-r2.md` (designer). Gate 1 (opus-reviewer): `g1-r1.md` [REJECT] (S1: no row killed the restore branch gated on availability or page mode), `g1-r2.md` [EDITORIAL]. Implementation: `impl-report.md`; base reproducers fail on 3b2136957 as listed there. Mutants (independent, scratch only): `mutants.md` 42/47, corrected to 43/47 at Gate 2 (M29d is detected: unhandled rejection, vitest exit 1); `tw-report.md` added rows killing M11a and O2; M11b and O7 accepted as equivalent. Gate 2 (opus-reviewer): `g2-r1.md` [EDITORIAL], 10 findings; E1-E7 and E9 applied (`remed-g2r1.md`, `tr2-report.md`, `tr3-report.md`), E8/E10 are PR text.
Runs (orchestrator, in the worktree, console output only): after the editorials, `vitest run src/lang src/lib/Manager src/ts/process/utility/nodeWorkspace src/ts/process/utility/tests/assistantDelete src/ts/process/mcp/folder/tests/folderConsent src/ts/drive/tests/restoreClears src/ts/bootstrap.folderGrants` gave 47 files / 944 tests passed. On the rebased tree (5ed599ab9 + this stage) the neighbour sweep (`src/ts/process/utility/tests/assistant`, `speech/tests/voiceLifecycle`, `src/ts/manager/`, `src/lib/Manager/`, `src/ts/bootstrap.`, `src/ts/process/mcp/`, `src/ts/drive/tests/`, `src/lib/Utility/tests/`, `src/lib/Setting/Pages/Advanced/`, `src/ts/storage/tests/node`, `nodeWorkspace/`, `runScope`, `utilityConversation`, `src/lang/`, `src/lib/Others/tests/`, `memoryBoundary`) gave 796 files passed, 2 skipped / 15694 tests passed, 13 skipped; `pnpm check` 0 errors. Gate 2 r2 (`g2-r2.md`, [EDITORIAL]) re-ran 15 targeted files, 368/368, and svelte-check 0 errors on the rebased head.
Known limitations (Gate 2 r2): on a Node page where the consent clear succeeds but the server switch clear fails, `restoreFolderClearFailed` says the folder links "could not be cleared" although they were; the consequence and remedy it states stay true (r2-E1). A missing space in one import in `nodeWorkspaceApi.test.ts`, left for the next touch (r2-E2).
Accepted risks: concurrent same-id deletes; no timeout on restore-clear, PUT or DELETE, so a hung server holds the restore or the delete button. CI-proven only: whatever the W2a handoff lists.

## Process incidents

- The first translator pass applied its locale edits with a node script instead of the Edit tool, so the write guard never saw them. Its edits stayed within its registered files and Gate 2 checked the locale diff; later passes used Edit under exact grants.
- The worktree's `node_modules` junction had svelte 5.57.3 against the 5.61.1 pin; it was replaced with an offline frozen-lockfile install inside the worktree. Main's install is untouched.

## Notes for the next stages

- S3b-1b #2608: replace `nodeTierOpen(ws)` at K7/K8; W2b's switch off already takes back both `assistant:*` rows, so S3b-1 needs no edit there.
- Known flake: `utilityConversation.test.ts` "library zip" fails only under full-sweep load; passes alone (unchanged file).
