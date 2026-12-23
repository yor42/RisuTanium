# #2617 Node workspace W2a (page core): stage handoff

Stage W2a of #2457, branch `claude/nodew2a`, base origin/main 00b360957, 2026-12-23. PR: see the PR that closes #2617. Next stages: W2b #2618 (lifecycle), M2 #2620 (page HTTP MCP sender), S3b-1b #2608.

## What landed

- **Address** (`src/ts/process/utility/nodeWorkspace/nodeWorkspaceAddress.ts`): `nodeWorkspaceScopeKey`, `parseNodeWorkspaceScope`, `nodeWorkspaceCanon`, `parseNodeWorkspaceCanon` (lowercase UUID only), `nodeTierOpen(ws)` (false for every `assistant:` scope until S3b-1b replaces it at K7/K8; row key unchanged).
- **`nodeCaps()`** (`src/ts/storage/nodeStorage.ts`): one `/api/caps` fetch per page life, memoized; failure = `{ ok:false, ...all false, serverClockOffset:0 }`, never rejects. `NodeCaps = { ok, workspace, libraryProxy, privateProxy, serverClockOffset }`; offset = server time minus page time at the request midpoint. M2 #2620 imports `nodeCaps`/`NodeCaps` from here unchanged. Tests swap the source with `setNodeCapsSourceForTests`.
- **Node folder backend** (`src/ts/process/mcp/folder/folderBackendNode.ts`, wire parsing moved to `folderWireParse.ts`): `createFolderBackend()` returns it on a Node page that is not Tauri; `nodeStorage` is loaded only by dynamic import. `pick/retain/forget/forgetAll` and handles answer `folder-unsupported`, non-Node canons `invalid`; 404 maps to `workspace-unavailable`. `workspace-full` added outside the native code list. `nodeWorkspaceAvailable()` (async) = Node page, store2, caps `workspace`.
- **Consent seam and P1 policy view** (`folderConsent.ts`, `nodeWorkspace.ts` `resolveNodeRunFolder`): Node scopes are answered from `POST /api/workspace/fs/bound`, never stored on the page; the runner passes `policyWorkspaceId` null.
- **Run scope** (`src/ts/process/utility/runScope.ts`): `resolveRunScopeFolders` (async) and `assembleRunScope` (sync, R-2) extracted from the run owner in `utilityConversation.svelte.ts`; folders are resolved only when a workspace or assistant is set (keeps the existing picker timing). Desktop/Android behaviour unchanged.
- **Tier row closed** (`toolAuthorize.ts` K7/K8): a saved Always row for an `assistant:` scope is neither read nor offered until S3b.
- **Journal (MC-14762)** (`folderUndo.ts`, `folderUndoRun.svelte.ts`, `bootstrap.ts` comment): keyed on `store.capabilities.conditionalWrites` (Node store only): index writes carry `{ifVersion}`; a `StoreVersionConflictError` re-runs the whole link including the blob, at most 5 attempts; any other error is not retried. A foreign pending entry younger than 10 minutes is skipped and its root left unresolved. All journal times (`at`, ids, grace, boot trim, orphan sweep) use `Date.now() + serverClockOffset`. The boot gate runs on a Node page with the workspace unless `isRunnerPage()`. Desktop keeps unconditional writes and the local clock.

## Decisions

- R-7: S3b-1b (i) (conditional grant writes) NOT absorbed: W2a writes no grant row; the journal's retry shape (re-read, re-apply, `{ifVersion}`, 5 tries, conflict-only) is the pattern for S3b-1b's `applyDelta`.
- Skew tests fake only `Date`; every token to the child-process test server is signed on the real clock (`src/ts/storage/tests/realClockAuth.ts`).
- No maintainer decisions were needed; no MC entries were written (block 15500..15509 unused). No new `en.ts` keys.

## Gates and evidence

Plan: `PLAN.md`, `PLAN-r2.md`, `PLAN-r3.md` (designer). Gate 1: `g1-r1.md` [REJECT], `g1-r2.md` [REJECT], `g1-r3.md` [EDITORIAL]. Implementation: `impl-report.md`, `impl-report-2.md`. Independent scratch mutant run: `mutants.md` (70 killed / 22 survived, then rows added; 2 argued equivalent and accepted at Gate 2: desktop retry gate, assistant-vs-workspace folder order). Gate 2 (opus-reviewer): `g2-r1.md` [REJECT] (test gaps only), `remed-g2r1.md`, `remed-rv02.md`, `g2-r2.md` [EDITORIAL], editorials applied (header comments, `restoreNodeGlobals` rename).
Reproducers: `folderUndoShared.test.ts` on a scratch tree of 00b360957 fails 18 rows on their intended assertions (plus W2-T10 on the missing module), compatibility rows pass.
Process incident: the implementer's first 9 mutants were in-place edits of repository files, restored afterwards (against gates.md); later rounds used scratch copies only, and Gate 2 r1/r2 confirmed the diff byte-identical to the reviewed snapshot with no residue.
CI-proven only: the POSIX `mode` row in `nodeFolderBackendServer.test.ts` (skipped on Windows).

## Notes for the next stages

- W2b #2618: switch UI, `setSwitch` off take-back (R-8), delete step + `prepare`, restore branch, orphan list, P4 copy, en + 7 locales. Use `nodeWorkspaceAvailable()` and `nodeCaps()` from here.
- S3b-1b #2608: replace `nodeTierOpen(ws)` at K7/K8; mirror the journal retry shape for `applyDelta`; S3b-1a's synchronous `fileOperationsAvailable()` must adapt to the async `nodeWorkspaceAvailable()`.
- M2 #2620: consume `nodeCaps` as defined; do not add a second caps reader.
- Full-run note: whole-`src` source-scan guards (gateBypassInventory, scriptMeasure, mcpWriterInventory, memoryBoundary, voiceStoreRecovery) timed out at 20 s under heavy local load and pass alone.
