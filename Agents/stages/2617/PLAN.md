STATUS: PLAN READY

# #2617 Node workspace W2a (page core): implementation plan r1

Designer, 2026-12-23. Base `origin/main` 00b360957 (worktree `.claude/worktrees/nodew2a`, read only). Design: `Agents/stages/2457/DESIGN.md` r7 (Gate 1 passed). Aliases: `F/` = `src/ts/process/mcp/folder/`, `M/` = `src/ts/process/mcp/`, `U/` = `src/ts/process/utility/`, `L/` = `src/lib/Utility/`, `S/` = `server/node/`. Every file:line below was reopened at 00b360957 unless marked INHERITED FROM SIZING (design premises) or INFERRED.

## Summary

- Page core for the Node assistant workspace: address module, Node folder backend behind `createFolderBackend()`, `nodeCaps()` (M2 reuses it), consent seam over `POST /api/workspace/fs/bound`, P1 policy-view choice, run-scope split (R-2), tier row closed (K7/K8 via `nodeTierOpen`), `workspace-full`, journal CAS + 10-minute foreign-entry grace + server clock.
- Three design facts drifted (section Drift): pending entries are already never evicted by `selectCaps` (W2-T22 becomes a compatibility guard); assistant folder grants now run in production, so the scope split carries `grants`/`propose`/`toolFree`; Node `writesOutstanding()` has no server twin and answers false, the grace replaces it.
- One mechanism choice (not product): CAS, grace and server clock key on `store.capabilities.conditionalWrites` (true only for the Node store), which makes all three journal reproducers demonstrable on 00b360957.
- R-7: NOT absorbed (reason in Approach). No new en.ts keys. No product questions open.
- Size: about 560-760 prod / 950-1,250 test lines.

## Drift (design vs current code)

| # | Design says | Now (00b360957) | Consequence |
|---|---|---|---|
| D1 | rulings in `Agents/mc/nodews-design.md` | folded: MC-14760..14769, P1..P4 = MC-14830..14833 (`Agents/Maintainer-Context.md:59015-59110`) | cite MC ids |
| D2 | `selectCaps` evicts pending after done (`F/folderUndoPlan.ts:532-555`) | pending neither counted nor evicted (`F/folderUndoPlan.ts:527-554`, commit fd268c098 #2591); trim drops only entries older than 30 days (`:560-577`) | grace in caps/trim is already true; no code there; W2-T22 reclassified CG (passes before and after) |
| D3 | no production run advertises `FOLDER_GRANT_TOOLS`; owner block `U/utilityConversation.svelte.ts:1909-2014` | grant runs ship: `advertisedFor` takes `grants`, `propose` (`U/advertisedFor.ts:62-102`); owner block now `:2107-2192`: scripts/servers listing + abort check (`:2112-2124`), `resolveRunFolder` + abort + toast (`:2128-2144`), `openRunGrants` + abort (`:2148-2164`), booleans (`:2167-2188`), build+apply (`:2189-2192`) | `assembleRunScope` input adds `toolFree`, `grants`, `propose`; booleans are read after the grants await; grants are desktop only (`F/folderGrants.ts:94-96`), so a Node run never holds both |
| D4 | `folderAvailable` desktop only (`F/folderConsent.ts:593-595`) | desktop or Android (`:740-743`) | none: still false on a Node page |
| D5 | consent readers `:475-516`; restore `:541-590` | `getFolderConsent` `:616-631`, `listFolderBindings` `:637-652`, `hasFolderConsent` `:655-657`, restore `:683-738` | cite new lines |
| D6 | K6 `:604`, K7 `:639`, K8 `:775`, unoffered always `:838` | `M/toolAuthorize.ts:642-653`, `:679`, `:815`, `:887` | same sites |
| D7 | caps probes `nodeStorage.ts:439-450`, `:471-488`; factory `F/folderBackend.ts:292`; codes pin `folderBackend.test.ts:400-407`, `folderApproval.test.ts:96,145` | `:451-462`, `:483-500`; `:312`; `folderBackend.test.ts:495-502`; `folderApproval.test.ts:103` (`GRANT_ERA_CODES = FOLDER_CODES.slice(...)`), `:123`, `:148-152` | appending a code to `FOLDER_CODES` would break C3/C4/C5 there; tests switch to `NATIVE_FOLDER_CODES` |
| D8 | factory keys on `src/ts/platform.ts:19-20` | `platform.ts` reads `window` at module top; `nodeStorage.ts` statically imports `alert` and `runnerPage` | the factory mirrors the predicate (`globalThis.__NODE__` and `transportKind() === 'other'`, `src/ts/storage/tauriByteTransport.ts:109-122`) and loads `nodeStorage` only by dynamic import |
| D9 | `nodeHttpStore.ts:751-753` capability | `:1272`; `guarded.serverNow()` exists (`:717-734`) | none |
| D10 | `runnerPage` set by S3b-2 | `isRunnerPage()` exists (`U/schedules/runnerPage.ts:70`, S3a-2) | boot gate defaults `deps.runnerPage ?? isRunnerPage()`; no `bootstrap.ts` edit |
| D11 | wire of `fs/*` unspecified | W1b P-1: 200 ok / 400 `invalid` / 409 `{ok:false,code}` / 404 `{code:'workspace-unavailable'}` (`S/server.cjs:2669-2752`); `fs/bound` `{ok:true,on,epochs}` (`:2737-2739`) | backend maps below |
| D12 | (n/a) | `writesOutstanding()` gates `resolveHeld` (`F/folderUndo.ts:425-429`); the engine has no such query | Node answers false; the shared-store grace (section 3) is the guard |
| D13 | (n/a) | S3b-1a `fileOperationsAvailable()` is synchronous (`U/schedules/scheduleToolHost.ts:24-26`) | `nodeWorkspaceAvailable()` is async; S3b-1b adapts its caller (note for S3b-1b) |

## Requirements and scope

In: everything section 1 and section 3 "W2a" of DESIGN.md assign to W2a (issue #2617 body), per the drift above. Out (W2b): switch UI, `setSwitch`/off take-back (R-8), delete step, restore branch, orphan list, P4 line, en+7 copy. Out (S3b): epoch rows, `readNodeWorkspaceEpoch`, runner path, D-12 widening. W2a writes no grant row and no `.bin`/`.rtb`/database shape (I9).

R-7 decision: NO. Conditional grant writes change another persisted contract (`M/toolGrants.ts` `applyDelta`) whose only new writer (epoch rows) lands in S3b-1b; W2a writes no row, so its reproducer would test a path W2a does not use, and W2a is already the largest W stage. The journal's retry shape (re-read, re-apply, `{ifVersion}`, 5 tries) is documented here for S3b-1b to mirror.

## Approach and stages (implementation order)

1. **Address** (new `U/nodeWorkspace/nodeWorkspaceAddress.ts`, pure, no imports beyond types). `NODE_WORKSPACE_ID` regex identical to `S/workspaceFs.cjs:56`. `nodeWorkspaceScopeKey(id): string | null` (`assistant:<uuid>`, null for a non-UUID id), `parseNodeWorkspaceScope(key): string | null`, `nodeWorkspaceCanon(id): string` (`node-workspace:<uuid>`), `parseNodeWorkspaceCanon(canon): string | null`, `nodeTierOpen(ws): boolean` (false exactly when `ws` parses as an assistant scope). I6: only this module produces or parses either string.
2. **`nodeCaps()`** in `src/ts/storage/nodeStorage.ts` (signature for M2, unchanged later):
   `export type NodeCaps = { readonly ok: boolean, readonly workspace: boolean, readonly libraryProxy: boolean, readonly privateProxy: boolean, readonly serverClockOffset: number }`
   `export function nodeCaps(): Promise<NodeCaps>`; `export function resetNodeCapsForTests(): void`.
   One memoized promise per page life; GET `/api/caps` with `risu-auth` (`nodeServerAuthHeader`, `:465-467`) and `cache:'no-store'`; never rejects. Fields: `workspace` = `body.workspace === 1`, `libraryProxy` = `=== 1`, `privateProxy` = `=== true`, `serverClockOffset` = `body.now - (t0 + t1) / 2` when `now` is a non-negative safe integer, else 0. Any failure (network, non-2xx, malformed JSON) = `{ok:false}` with every flag false and offset 0, memoized (WF9 accepted). Existing probes (`:451-462`, `:483-500`) stay untouched.
3. **Codes** (`F/folderBackend.ts`). `NATIVE_FOLDER_CODES` = today's list (pinned to Rust arms); `NODE_FOLDER_CODES = ['workspace-full'] as const`; `FOLDER_CODES = [...NATIVE_FOLDER_CODES, ...NODE_FOLDER_CODES]`; `FolderCode` gains `'workspace-full'` (the `allListed` check stays). `F/folderApproval.ts`: `FOLDER_WORKSPACE_FULL_TEXT = 'The workspace is full (its size or file cap); nothing was written.'` in `folderWriteCodeContent`; `folderCodeTag('workspace-full')` = `{outcome:'refused'}` (no reason, never counts to the error cap; N-8).
4. **Node backend** (new `F/folderBackendNode.ts`): `nodeFolderPage(): boolean` (`globalThis.__NODE__ === true && transportKind() === 'other'`), `createNodeFolderBackend(deps?: { fetch?, authHeader? })`, `nodeWorkspaceAvailable(): Promise<boolean>` (`nodeFolderPage()` and `getPageStorageMode().kind === 'store2'` and `(await nodeCaps()).workspace`; never rejects), `readBoundWorkspaceIds(): Promise<string[] | null>` (POST `fs/bound` `{}`; null on network/non-200/`on` not an array of address-valid ids; `epochs` ignored, never judged). No static import of `nodeStorage` (D8). Factory: `createFolderBackend()` returns `createNodeFolderBackend()` when `nodeFolderPage()`; the 13 call sites stay.
   Backend rules: `pick/retain/forget/forgetAll` and any `{handle}` address answer `folder-unsupported` with no request; a root that `parseNodeWorkspaceCanon` rejects answers `invalid` with no request. Routes `fs/check|list|walk|hash|read-many|move|delete|remove-temp` with JSON bodies equal to today's invoke args (`{root, ...}`); `fs/write` raw body with `FOLDER_WRITE_ARGS_HEADER` exactly as the Tauri path builds it (`F/folderBackend.ts:377-389`), `auto` never sent. Replies reuse the shared parsers (`parseList`, `parseWalk`, `parseReadMany` on the `arrayBuffer`, hash, `parseFlushed`, remove-temp). Status map, reads: 200 parse (malformed `io`); 400/409 body code through `failure()` (unknown code `io`); 404 `folder-unsupported`; anything else or a network failure `io`. Writes: 400/409 coded body = definite code; 404 `folder-unsupported`; 413 `too-large`; 401/403/429 `io` (refused before the handler, nothing applied); 5xx, network failure or a malformed 200 = `{ok:false, unknown:true}`. `writesOutstanding()` = false (D12). `mode` passes as the server answers (POSIX bits or null).
5. **Consent seam** (`F/folderConsent.ts`, the three readers only). After the existing `sealed` check: when `parseNodeWorkspaceScope(workspaceId)` yields an id, `getFolderConsent` answers `nodeWorkspaceCanon(id)` iff `await nodeWorkspaceAvailable()` and `readBoundWorkspaceIds()` lists it, else null, and never reads the stored bindings for that key; a non-scope id goes the existing path. `listFolderBindings()` appends `{workspaceId: scopeKey, canon}` per listed id when available (stored ones first, unchanged). `sealed` re-checked after each await. Node entries are never written to `state.bindings` or `consent/folder-bindings.json`. Lazy import of `folderBackendNode`.
6. **Policy view (P1)** (`src/ts/process/request/toolLoop.ts:156-160`): `ToolLoopFolder` gains `readonly policyWorkspaceId?: string | null`; new `folderPolicyWorkspaceIdOf(folder: ToolLoopFolder | null | undefined): string | undefined` (absent key = `workspaceId`, null = `undefined`). `hookWorkspaceIdOf` (`U/workspace/hookEngine.ts:17-19`) uses it for `internal:folder`; `folderDenyViewOf` (`M/folderclient.ts:274-276`) returns null when it is `undefined`. Sites P1-P5 follow unchanged.
7. **Node run folder** (new `U/nodeWorkspace/nodeWorkspace.ts`, no import of the attended module, N-4): re-exports `nodeWorkspaceAvailable`; `resolveNodeRunFolder(assistantId, policyWorkspaceId): Promise<NodeRunFolder>` with `NodeRunFolder = {kind:'unavailable'} | {kind:'off'} | {kind:'missing'} | {kind:'bound', folder: ToolLoopFolder}`: unavailable when not available; off for a non-UUID id or `getFolderConsent(scope)` null; then `folderRootCheck` (`F/folderGate.ts:345-356`): ok bound (`{workspaceId: scope, canon, policyWorkspaceId}`), `no-folder` off, else missing; a throw is missing.
8. **Advertisement (K1, R-5)** (`U/advertisedFor.ts`): input `assistantFolder?: ToolLoopFolder | null`. With a workspace: the folder tools come from the desktop match (`:97-99`) or else from `assistantFolder`; grants stay suppressed when folder tools exist (`:100`). Without one (`:89-94`): `pure`, then assistant folder read+write tools, then `grantToolList` only when no assistant folder tools, then checklist, remind, delegate, app-data (+propose), none dropped or reordered. Read-only returns before (`:61-67`).
9. **Run-scope split (R-2)** (new `U/runScope.ts`, importable without the attended module):
   - `resolveRunFolder` and `RunFolder` move here verbatim (`U/utilityConversation.svelte.ts:97-130`); the owner re-exports both (UtilityScreen, WorkspaceManager, `utilityFolderRun.svelte.test.ts:62` unchanged).
   - `resolveRunScopeFolders({workspaceId, assistantId, files, signal}): Promise<{folder, folderKind, assistantFolder, assistantFolderState}>`: workspace folder via `resolveRunFolder` when `workspaceId !== null`; then, only when `assistantId !== null && files && !signal.aborted`, `resolveNodeRunFolder(assistantId, workspaceId)`. Reads no gate boolean. Never throws.
   - `assembleRunScope(input): TurnScopeInput`, synchronous, input `{mode, toolFree, workspaceId, folder, assistantFolder, pureAllowed, checklistAllowed, subTasks, canRemind, appData, propose, grants, skills, scripts, servers}`; owns today's inline rules: `toolFree` gives `{mode, workspace:null}`; `pure = workspaceId === null && pureAllowed`; `delegate = pure && subTasks`; `remind = pure && canRemind`; loop `folder = folder ?? assistantFolder`; `assistantFolder` forwarded only when `folder` is null. Assigns no loop field.
   - Owner (`:2125-2192`): calls `resolveRunScopeFolders` (skipped when `toolFree`, `files` true), keeps its abort check and one `folderNotFoundNotice` toast for `folderKind` or `assistantFolderState` `missing`, keeps `grantsPausedFor`/`openRunGrants` and its abort check, then in one synchronous step reads the booleans exactly as today (`:2167-2188`), calls `assembleRunScope`, `buildTurnScope`, `applyTurnScope`. `turnScopeSource.test.ts` rules keep holding (build then apply, no await between, no direct writer).
10. **Tier (K7, K8)** (`M/toolAuthorize.ts`): K7 `const row = nodeTierOpen(tier.ws) ? await lookupFolderTierGrant(...) : 'none'` (`:679`), so no stale audit; K8 `offerAlways: offers && tier !== null && nodeTierOpen(tier.ws) && toolGrantsOffered()` (`:815`). Eligibility, `offerRun`, the delete switch and `:887` unchanged. Both sites call the one exported function.
11. **Undo** (`F/folderUndo.ts`, `L/folderUndoRun.svelte.ts`):
    - `folderRootKey` (`:331-334`): a Node canon branches first to `sha256Hex(JSON.stringify(['node-workspace', uuid]))` (N-2).
    - Shared journal predicate `sharedJournal(store) = store.capabilities.conditionalWrites` (only the Node store, `nodeHttpStore.ts:1272`; Tauri `tauriFilesStore.ts:182` false). It governs (a) CAS, (b) grace, (c) server clock; desktop and Android take none of them (I8).
    - (a) `readIndex` keeps the read's `version`; one `putIndex(store, read, entries)` writes `{ifVersion: read.version}` when shared, else `'unconditional'`; every index writer uses it: `appendLink` `:247`, `removeLink` `:275`, `doneLink` `:298`, `capsLink` `:321`, `resolveHeld` `:470`, undo marks `:1151`, `removeOwnedEntries` `:1312`, boot trim `:1382`. Each link body runs under `retryOnConflict(body)`: on `StoreVersionConflictError` the whole body re-runs from its read (an append rewrites its blob, as its own cleanup at `:248-252` deletes it), at most 5 attempts, then the link's existing failure path. `putKey` stays for blobs only.
    - (b) Grace: in `resolveHeld`'s snapshot (`:430-435`), when shared, a pending entry not in `inFlight` with `journalNow() - entry.at < 600000` is skipped and the root is not added to `resolved` that pass; older ones resolve as today. Caps and trim need nothing (D2).
    - (c) `journalNow()` = `Date.now() + offset` where offset is `(await nodeCaps()).serverClockOffset` when shared (fetched once per write/boot/undo call, memo in `nodeCaps`), else 0; used for `at` (`:565`, `:1141`, `:1204`), `mintEntryId` (`:213-215`) and the boot `now` (`:1368`, trim and `selectSweep`).
    - Boot gate (`:1362-1366`): `deps?: { desktop?: () => boolean, node?: () => Promise<boolean>, runnerPage?: boolean }`; runs when `(desktop() || await node())` and store2 and not `(deps.runnerPage ?? isRunnerPage())`; `node` defaults to `nodeWorkspaceAvailable`.
    - K5 `folderUndoBlocked` (`L/folderUndoRun.svelte.ts:51-57`): also true when `conversation.runId !== null` and `conversation.assistantId !== null` and `nodeWorkspaceScopeKey(conversation.assistantId) === ws`.

## Expected files

| File | New/edit | Prod lines (est.) |
|---|---|---|
| `U/nodeWorkspace/nodeWorkspaceAddress.ts` | new | 50-70 |
| `src/ts/storage/nodeStorage.ts` | edit (`nodeCaps`) | 40-55 |
| `F/folderBackend.ts`, `F/folderApproval.ts` | edit | 20-30 |
| `F/folderBackendNode.ts` | new | 170-230 |
| `F/folderConsent.ts` | edit | 30-45 |
| `src/ts/process/request/toolLoop.ts`, `U/workspace/hookEngine.ts`, `M/folderclient.ts` | edit | 15-25 |
| `U/nodeWorkspace/nodeWorkspace.ts` | new | 40-60 |
| `U/advertisedFor.ts` | edit | 10-20 |
| `U/runScope.ts` | new; `U/utilityConversation.svelte.ts` edit (net shrink) | 110-150 / -40..+30 |
| `M/toolAuthorize.ts` | edit | 4-8 |
| `F/folderUndo.ts`, `L/folderUndoRun.svelte.ts` | edit | 70-110 |
Tests (new unless noted): `U/nodeWorkspace/tests/nodeWorkspaceAddress.test.ts`, `src/ts/storage/tests/nodeCaps.test.ts`, `F/tests/folderBackendNode.test.ts`, `src/ts/storage/tests/nodeFolderBackendServer.test.ts`, `F/tests/folderConsentNode.test.ts`, `F/tests/folderUndoShared.test.ts`, `M/tests/toolGateNodeFolder.test.ts`, `U/tests/advertisedForNodeFolder.test.ts`, `U/tests/runScope.test.ts`, `L/tests/folderUndoBlockedNode.svelte.test.ts`, `F/tests/folderJournalBootNode.test.ts`; edits: `F/tests/folderBackend.test.ts`, `F/tests/folderApproval.test.ts`, `U/tests/turnScopeSource.test.ts`. No `en.ts` key.

## Invariants and compatibility

Design I6, I7, I8, I9, I10, I13 apply as written, plus: J1 every journal index write on a shared store is conditional on the version its link read; J2 no page resolves another page's pending entry younger than 10 minutes of server time; J3 Node scope keys never enter the consent file or `state.bindings`; J4 the Node backend sends nothing for a handle or a non-Node canon; J5 a write the page cannot classify is `unknown`, never a code. Plugin providers: nothing here inspects or refuses a provider (MC-14640); a plugin model stays tool-free as today (`toolFree`). Upstream data, `.bin` and `.rtb`: untouched (MC-175/MC-223/MC-350).

## Changed contracts and failure scenarios

| Contract | Failure scenario | Behaviour | Test |
|---|---|---|---|
| Security: scope resolution | gate call with server unreachable, 404, 500, malformed `on`, sealed | consent null, `no-folder` | W2-T16 |
| Security: address | `{handle}` or `C:\x` sent to Node backend | `folder-unsupported` / `invalid`, zero requests | W2-T1 |
| Security: P1 | workspace denies `secret/*` | Node folder read/list/write refused or hidden; hook judges | W2-T18 |
| Security: tier closed | planted `assistant:X` row; "always" answer | row not read, no stale audit; "always" denied, no row | W2-T5 |
| Durability: journal CAS | two pages append at once | both entries kept; >5 conflicts = link failure | W2-T7 |
| Durability: grace | page B resolves while A's write is in flight | A's entry and blob kept; root unresolved; after 10 min resolved | W2-T8 |
| Durability: clock | writer clock 2 h behind, another page's boot sweep | blob kept | W2-T21 |
| Run scope | abort during folder resolution | no `fs/bound`, no toast, no scope applied | W2-T26 |

## Acceptance scenarios (W2a part)

A1 (tools and cards: once and this-reply offered, no "always"), A4 page side (`workspace-full` text, refused tag), A5 (switch off between calls, via fixture PUT), A8, A11, A12 (Undo works and waits on this page's run), A16 second sentence (runner flags through the assembly). Desktop and Android unchanged (I8).

## Required tests

Pre-fix base for every RR: `origin/main` 00b360957. RR rows are DESIGNED, NOT DEMONSTRATED. Fixture rule (MC-329): the shared store is `createNodeHttpStore` over `startNodeServer` (`src/ts/storage/tests/nodeServerFixture.ts:191`, real `server.cjs` with W1b); folders via the fixture's own `PUT /api/workspace/:id/switch`; entries via `journaledWrite`; two pages = two module graphs (`vi.resetModules`). The RR rows drive the folder through the existing desktop wire fake (`F/tests/folderUndoRig.ts`, `folderWire`), present on the base, so the base fails on the journal defect and not on a missing Node backend.

| Id | Scenario / assertion | Class | Pre-fix base and expected failure | File / fixture |
|---|---|---|---|---|
| W2-T1 | factory by platform; handle and non-Node canon: code, zero fetches; status map (200, 400, 409 known/unknown code, 404, 413, 401, 5xx, network, malformed 200) for reads and writes; `writesOutstanding` false | NR | - | `folderBackendNode.test.ts`, fetch seam |
| W2-T2 | Node backend round trip: check, write create/replace, list, walk, hash (`mode` number on POSIX, null on win32: POSIX part CI-proven), read-many, move, delete, remove-temp; `workspace-full` with low caps env; switch off gives `not-consented`; refused-root 404 gives `folder-unsupported` | NR | - | `nodeFolderBackendServer.test.ts`, fixture |
| W2-T3 | `advertisedFor` K1: seven tools with and without a workspace; null branch order pure, folder, checklist, remind, delegate, app-data(+propose); grants dropped when folder tools present; read-only none | NR | - | `advertisedForNodeFolder.test.ts` |
| W2-T4 | `resolveNodeRunFolder`: unavailable/off/missing/bound, `policyWorkspaceId` carried; desktop `resolveRunFolder` `unavailable` on Node (C9); module imports without `utilityConversation` | NR | - | `runScope.test.ts` + import row |
| W2-T5 | tier K2/K3/K6-K8: Node change card offers once and this-reply, delete only with the switch; this-reply covers next call; no "always", "always" answer denied, no row written; planted row (written by `addFolderTierGrant`) not honoured, no stale audit; with `nodeTierOpen` stubbed true, K7 reads the row and K8 offers; desktop rows unchanged | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T6 | `NATIVE_FOLDER_CODES` equals Rust arms; grant-era slice from native list; `workspace-full` text and `{outcome:'refused'}`, never capped | CG + NR | edited tests pass before (native) | `folderBackend.test.ts`, `folderApproval.test.ts` |
| W2-T7 | **Lost update**: A's index write held after its read; B appends; release: both entries in the index, both blobs present. Parameterised over the 8 index writers (A runs append, done, remove, caps, resolve, marks, removeOwned, boot trim while B appends): B's entry survives each. Conflict injected 6 times: link fails, no index naming an unwritten blob | RR (append and done rows) + NR (others, by mutant) | 00b360957: A's unconditional index write drops B's entry (one entry instead of two) | `folderUndoShared.test.ts`, two graphs, hold wrapper over the real Node store |
| W2-T8 | **Cross-page resolution (C3)**: A appends pending and is held before its backend call; B's `journaledWrite` on the same root runs `resolveHeld`; A completes: A's entry present and settled, blob present, B's `resolved` lacks the root; second row: an entry 11 min old (server time) is resolved | RR (first row) + NR (second) | 00b360957: B removes A's entry and blob as `pre`; A's settle finds no entry | same file |
| W2-T9 | desktop journal (memory/Tauri-shaped store, `conditionalWrites:false`): unconditional writes, local clock, no grace, no `nodeCaps` fetch | CG | passes before and after | existing `folderUndoJournal.test.ts` + one row |
| W2-T10 | Undo of a Node write restores the pre-image; after switch off precheck `not-consented` | NR | - | fixture |
| W2-T11 | switch off between two calls of one run: second refused `no-folder`, first completed | NR | - | fixture, run harness |
| W2-T16 | seam: switched-on id gives canon; off, sealed (also sealed during the await), 404, 500, network, malformed `on`, non-UUID scope give null; `epochs` present or absent read alike; desktop bindings as before; consent file bytes unchanged after Node reads (J3) | NR + CG | - | `folderConsentNode.test.ts` |
| W2-T17 | C1, C2, C5, C6, C7 resolve the Node canon; C8, C10, C11 desktop unchanged | NR + CG | - | gate + jsdom harnesses |
| W2-T18 | P1-P5 with workspace (deny path, deny tool, hook refuse + after-tool context); without workspace allowed; desktop judged by own workspace; absent `policyWorkspaceId` = `workspaceId` | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T19 | `folderUndoBlocked` true for `assistant:X` during X's run, false after | NR | - | `folderUndoBlockedNode.svelte.test.ts` |
| W2-T20 | ceiling gets `ws = assistant:X`; audit `ws` is the scope key, no canon | NR | - | gate harness, audit sink |
| W2-T21 | **Clock**: A at system time T-2h writes its blob (held before its index write); B at T runs `folderJournalAtBoot`; release: blob present; offset from `caps.now` within 2 s of the server's | RR (sweep row) + NR (offset row) | 00b360957: B's orphan sweep deletes A's fresh blob (id time 2 h old); A's entry names a missing blob | two graphs, `vi.setSystemTime` per phase, real server clock |
| W2-T22 | A's pending entry; B appends `FOLDER_UNDO_CAPS.entries + 1` done entries; caps link and boot trim keep A's entry | CG | passes before and after (D2) | two graphs |
| W2-T24 | boot gate: Node page resolves a Node root; `runnerPage` (and `isRunnerPage()`) skips; desktop unchanged | NR + CG | - | `folderJournalBootNode.test.ts` |
| W2-T26 | assembly: attended inputs reproduce today's sets (no workspace pure on/off; workspace with/without desktop folder; Node bound/off/missing; toolFree; grants); runner flags (`workspaceId` null, `files` true, bound) give pure, delegate, folder tools, `files` false none; `pure` never with a workspace; delegate/remind only with pure; imports without `utilityConversation`; re-export kept; booleans read after the folder and grants awaits (toggle `subTasksEnabled` while resolution is pending is seen); abort during resolution: no toast, no `applyTurnScope`; abort after the workspace folder: no `fs/bound` or `fs/check` | NR + CG | existing run suites pass before and after | `runScope.test.ts`, `utilityFolderRun.svelte.test.ts` (existing), gated run harness |
| W2-T28 | `nodeCaps`: two calls one request; failure memoized as `ok:false`, all false, offset 0; offset sign and midpoint; malformed `now` gives 0 | NR | - | `nodeCaps.test.ts`, fetch seam |
| W2-T29 | address: round trips; uppercase, braces, `assistant:` with junk, `node-workspace:` with path refused; `nodeTierOpen`; `folderRootKey(node canon)` equals `sha256(JSON(['node-workspace',uuid]))` without the OS plugin | NR | - | `nodeWorkspaceAddress.test.ts` |
| W2-T30 | `turnScopeSource` extended: `runScope.ts` assigns no `advertised`/`folder`/`grants` | CG + NR | passes before (file absent row skipped) | edited guard |

W1/M rows, W2-T12..T15, T23, T25, T27 belong to W1a/W1b/M1/M2/W2b/S3b-2 and are not required here.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| factory always Tauri; handle or non-Node canon sent; 404 mapped to `io`; 5xx write as a code; 401 write as unknown; `writesOutstanding` true on Node | W2-T1 (last: W2-T8 row 2) |
| `nodeCaps` fetch per call; failure throws or not memoized; offset sign flipped | W2-T28 |
| seam ignores `sealed`; failure gives canon; non-UUID answered; `epochs` read as malformed; Node entry stored in bindings | W2-T16 |
| `folderConsentHolds` bypassed for Node; `boundTo` desktop-only | W2-T17 |
| absent `policyWorkspaceId` read as null; view of `assistant:..` used; `folderDenyViewOf` on `workspaceId` | W2-T18 |
| tools only with a workspace; offered to read-only; null-branch drops or reorders pure/checklist/remind/delegate/app-data; grants offered beside folder tools | W2-T3 |
| consent folder wins on Node; `missing` ignored; `policyWorkspaceId` dropped | W2-T4 |
| `nodeTierOpen` in eligibility; K7 not skipped; K8 without `nodeTierOpen`; inlined `assistant:` test at K7 or K8 | W2-T5 |
| `workspace-full` in the native list; tagged `error` | W2-T6 |
| `ifVersion` dropped (in `putIndex`, or one writer bypassing it); no retry; retry skips the blob; retry unbounded | W2-T7 |
| grace removed; root marked resolved after a skip; grace on local clock | W2-T8, W2-T21 |
| CAS, grace or offset without `conditionalWrites` | W2-T9 |
| local clock for `at`, ids or sweep on a shared store | W2-T21 |
| pending counted or evicted in `selectCaps` | W2-T22 |
| boot gate desktop-only; `runnerPage` ignored | W2-T24 |
| `pure` with a workspace; delegate/remind without pure; assistant folder with `files` false or after an abort; re-export dropped; booleans read before the awaits; abort check dropped | W2-T26 |
| `folderUndoBlocked` without the assistant branch | W2-T19 |
| audit `ws` holds the canon | W2-T20 |
| uppercase UUID accepted; `folderRootKey` Node branch through `folderRootFold` | W2-T29 |

## Test suites to run

`src/ts/process/mcp/folder/tests`, `src/ts/process/mcp/tests`, `src/ts/process/utility/tests`, `src/ts/process/utility/workspace/tests`, `src/lib/Utility/tests`, `src/ts/bootstrap.folderJournal.test.ts`, `src/ts/storage/tests/nodeWorkspace*.test.ts`, `nodeHttpStore*.test.ts`, the new files, and `pnpm check`. Linux-only: the W2-T2 `mode` part (CI-proven).

## Risks and trade-offs

| Risk | Mitigation / accepted |
|---|---|
| Run-scope move changes an attended tool set | W2-T26 plus the existing run suites as CG |
| CAS/clock in shared journal code regress desktop | gated on `conditionalWrites`; W2-T9 |
| One `fs/bound` per consent read (several per call) | in-memory server state; design accepted |
| A transient caps failure disables the workspace for the page life | accepted (WF9); reload fixes |
| Page-side name rules folding by `osType` (null on Node) | INFERRED: null folds conservatively; W2-T2 checks round trip |
| Runner-page auth for `nodeCaps` | INFERRED; exercised by S3b-2 |
| Toast reuses "This workspace's folder isn't available..." (`src/lang/en.ts:6521`) for the assistant folder | dark until S4b; W2b's ui-copy check may reword |

## Premises

| Premise | Status |
|---|---|
| Server wire, `fs/bound` shape, refused-root 404 | REOPENED (`S/server.cjs:2665-2752`; W1b handoff P-1) |
| Engine codes all in `FOLDER_CODES` except `workspace-full` | REOPENED (W1a handoff; `F/folderBackend.ts:51-58`) |
| Pending never evicted by caps | REOPENED (`F/folderUndoPlan.ts:527-554`) |
| Grants desktop only | REOPENED (`F/folderGrants.ts:94-96`) |
| Node store `ifVersion` atomic; `consent/*` absent from `.bin` | INHERITED FROM SIZING |
| `setUtilityAssistant` refuses while locked, so `assistantId` is stable during a run | REOPENED (`U/utilityConversation.svelte.ts:548-559`) |

## Open items

No product questions. Coordination: S3b-1b mirrors the retry shape for `applyDelta` (R-7 not absorbed) and adapts the synchronous `fileOperationsAvailable()` to async `nodeWorkspaceAvailable()` (D13); M2 imports `nodeCaps`/`NodeCaps` as defined in step 2.
