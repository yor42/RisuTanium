STATUS: PLAN READY

# #2617 Node workspace W2a (page core): implementation plan r2

Designer, 2026-12-23. This revises r1 (`PLAN.md`, unchanged) after Gate 1 r1 `[REJECT]` (`g1-r1.md`, sha B246D2E7). Base `origin/main` 00b360957 (worktree `.claude/worktrees/nodew2a`, read only). Design: `Agents/stages/2457/DESIGN.md` r7 (Gate 1 passed). Aliases: `F/` = `src/ts/process/mcp/folder/`, `M/` = `src/ts/process/mcp/`, `U/` = `src/ts/process/utility/`, `L/` = `src/lib/Utility/`, `S/` = `server/node/`. Every file:line below was reopened at 00b360957 unless it is marked INHERITED FROM SIZING (design premises) or INFERRED.

## Gate 1 r1 dispositions

| Finding | Disposition | Change in r2 |
|---|---|---|
| F1 (substantive): the clock-skew grace row (WF7) is missing | ADDRESSED | W2-T21 now has five rows. (a) A resolver page 15 min fast skips another page's live entry: red on 00b360957 and kills the local-clock grace. (b) A writer page 15 min slow stamps `at` and the id time within 2 s of server time: red on 00b360957 and kills local `at` and local ids. (c) A sweeping page 2 h fast keeps a fresh unindexed blob: red on 00b360957 and kills a local sweep `now`. (d) The r1 sweep row, writer 2 h slow. (e) The r1 offset row. The clock row of the failure table now covers both halves. Mutant rows are re-pointed to W2-T21 (a), (b) and (c). Clock phases use `Date`-only fake timers, and each graph primes its own `nodeCaps` memo inside its phase (Required tests, fixture rules R3, R4). |
| F2: `nodeCaps` has no test seam | ADDRESSED | Step 2 adds `setNodeCapsSourceForTests(source?)` in the `ServerExportProbeOptions` shape (`src/ts/storage/nodeStorage.ts:470-475`). It replaces `resetNodeCapsForTests`, sets `{url, fetch, authHeader}` and drops the memo. The production `nodeCaps(): Promise<NodeCaps>` is unchanged for M2. Every RR graph points its own module instance at the fixture's `baseUrl` and `authHeader` (`src/ts/storage/tests/nodeServerFixture.ts:43-48`), per fixture rule R2. |
| F3: W2-T8 row 2 cannot be produced by `journaledWrite` | ADDRESSED | `journaledWrite` produces the entry. The test then rewrites only that entry's `at` to server time minus 11 min, with a conditional store write. Id and blob are untouched, because the grace reads `at` only and the sweep does not run in this row. This is the time-field exception to MC-329, stated in the row. |
| F4: write mapping for an unknown code is unstated | ADDRESSED | A write whose 400/409 code is unknown answers `{ok:false, unknown:true}`. This matches J5 and today's `writeCall` (`F/folderBackend.ts:323-336`: a non-code answer is `UNKNOWN`). W2-T1 pins it. |
| F5: the `writesOutstanding` mutant names W2-T8 row 2 | ADDRESSED | Re-pointed to W2-T1. The fixture rules also note that the desktop wire fake's default `folder_writes_outstanding` reply `{}` reads as outstanding, so the RR rig answers it explicitly. |
| F6: the `missing` toast positive and "never another assistant's folder" were not carried | ADDRESSED | W2-T26 gains both. One `folderNotFoundNotice` toast for `missing`, none for `off` or `unavailable`. The resolved folder's `workspaceId` and `canon` derive from the run's own `assistantId` while a second assistant is switched on at the server. Mutant added. |
| F7: M2 reads a boolean | ADDRESSED | Open items: M2 reads `(await nodeCaps()).libraryProxy === true`, not the design literal `=== 1`. |
| Non-blocking: parser cycle | ADOPTED | The shared parsers move to new `F/folderWireParse.ts`, imported by both backends (step 4). |
| Non-blocking: stored `assistant:` binding mutant | ADOPTED | W2-T16 row and mutant added. |

## Summary

- This is the page core for the Node assistant workspace:
  - the address module and the `nodeCaps()` probe (M2 reuses it);
  - the Node folder backend behind `createFolderBackend()`;
  - the consent seam over `POST /api/workspace/fs/bound` and the P1 policy-view choice;
  - the run-scope split (R-2) and the closed tier row (K7/K8 via `nodeTierOpen`);
  - `workspace-full`;
  - the journal's CAS, its 10-minute foreign-entry grace and the server clock.
- Drift from the design:
  - `selectCaps` already never evicts pending entries, so W2-T22 becomes a compatibility guard.
  - Grant runs now ship, so the scope split carries `grants`, `propose` and `toolFree`.
  - The Node `writesOutstanding()` answers false; the grace replaces it.
- One mechanism choice (not a product choice): CAS, grace and server clock key on `store.capabilities.conditionalWrites`, which is true only on the Node store. This makes the journal reproducers demonstrable on 00b360957.
- R-7: not absorbed. No new en.ts keys. No open product questions.
- Size: about 580-790 prod and 1,000-1,320 test lines.

## Drift (design vs current code)

| # | Design says | Now (00b360957) | Consequence |
|---|---|---|---|
| D1 | rulings live in `Agents/mc/nodews-design.md` | Folded into `Agents/Maintainer-Context.md:59015-59110`: MC-14760..14769, and P1..P4 as MC-14830..14833. | Cite MC ids. |
| D2 | `selectCaps` evicts pending entries after done ones (`F/folderUndoPlan.ts:532-555`) | Pending entries are neither counted nor evicted (`:527-554`, fd268c098 #2591). The trim drops only entries older than 30 d (`:560-577`). | Caps and trim need no grace. W2-T22 is a CG. |
| D3 | No production run advertises `FOLDER_GRANT_TOOLS`; owner block `U/utilityConversation.svelte.ts:1909-2014` | Grant runs ship: `advertisedFor` takes `grants` and `propose` (`U/advertisedFor.ts:62-102`). The owner block is now `:2107-2192`, in order: listing and abort (`:2112-2124`); `resolveRunFolder`, abort and toast (`:2128-2144`); `openRunGrants` and abort (`:2148-2164`); booleans (`:2167-2188`); build and apply (`:2189-2192`). | The assembly input adds `toolFree`, `grants` and `propose`. Booleans are read after the grants await. Grants are desktop only (`F/folderGrants.ts:94-96`). |
| D4 | `folderAvailable` is desktop only (`F/folderConsent.ts:593-595`) | Desktop or Android (`:740-743`). | None: still false on a Node page. |
| D5 | Consent readers at `:475-516`; restore at `:541-590` | `:616-631`, `:637-652`, `:655-657`; restore `:683-738`. | Cite the new lines. |
| D6 | K6 `:604`, K7 `:639`, K8 `:775`, unoffered "always" `:838` | `M/toolAuthorize.ts:642-653`, `:679`, `:815`, `:887`. | Same sites. |
| D7 | Caps probes at `nodeStorage.ts:439-450`, `:471-488`; factory at `F/folderBackend.ts:292`; code pins at `folderBackend.test.ts:400-407` and `folderApproval.test.ts:96,145` | `:451-462`, `:483-500`; `:312`; `folderBackend.test.ts:495-502`; `folderApproval.test.ts:103`, `:123`, `:148-152`. | The pin tests switch to `NATIVE_FOLDER_CODES`. |
| D8 | The factory keys on `src/ts/platform.ts:19-20` | `platform.ts` reads `window` at the top. `nodeStorage.ts` statically imports `alert` and `runnerPage`. | Predicate: `globalThis.__NODE__` and `transportKind() === 'other'` (`src/ts/storage/tauriByteTransport.ts:109-122`). `nodeStorage` is loaded by dynamic import only. |
| D9 | Capability at `nodeHttpStore.ts:751-753` | `:1272`; `serverNow()` at `:717-734`. | None. |
| D10 | `runnerPage` arrives with S3b-2 | `isRunnerPage()` exists (`U/schedules/runnerPage.ts:70`). | The boot gate defaults to it; no `bootstrap.ts` edit. |
| D11 | The `fs/*` wire is unspecified | 200 ok; 400 `invalid`; 409 `{ok:false,code}`; 404 `workspace-unavailable` (`S/server.cjs:2669-2752`). `fs/bound` answers `{ok:true,on,epochs}` (`:2737-2739`). | Backend status map in step 4. |
| D12 | (n/a) | `writesOutstanding()` gates `resolveHeld` (`F/folderUndo.ts:425-429`). The engine has no such query. | Node answers false. The grace guards instead. |
| D13 | (n/a) | `fileOperationsAvailable()` is synchronous (`U/schedules/scheduleToolHost.ts:24-26`). | `nodeWorkspaceAvailable()` is async. S3b-1b adapts. |

## Requirements and scope

In scope: everything that section 1 and section 3 "W2a" of DESIGN.md assign to W2a (issue #2617), adjusted for the drift above.

Out of scope:
- W2b: the switch UI, `setSwitch` with its off take-back, the delete step, the restore branch, the orphan list, the P4 line and the en+7 copy.
- S3b: epoch rows, `readNodeWorkspaceEpoch`, the runner path and the D-12 widening.

W2a writes no grant row and no `.bin`, `.rtb` or database shape (I9).

R-7: NO. `applyDelta` in `M/toolGrants.ts` is a separate persisted contract. Its only new writer, the epoch rows, lands in S3b-1b, so its reproducer would test a path W2a never takes. S3b-1b mirrors the journal's retry shape: re-read, re-apply, write with `{ifVersion}`, at most 5 attempts.

## Approach and stages (implementation order)

1. **Address**: new `U/nodeWorkspace/nodeWorkspaceAddress.ts`, pure, with type-only imports.
   - The id regex is identical to `S/workspaceFs.cjs:56`.
   - Exports: `nodeWorkspaceScopeKey(id): string | null`, `parseNodeWorkspaceScope`, `nodeWorkspaceCanon`, `parseNodeWorkspaceCanon`, and `nodeTierOpen(ws)`, which is false exactly when `ws` parses as an assistant scope.
   - I6: only this module produces or parses either string.
2. **`nodeCaps()`** in `src/ts/storage/nodeStorage.ts`.
   - Production API, which M2 uses unchanged:
     - `export type NodeCaps = { readonly ok: boolean, readonly workspace: boolean, readonly libraryProxy: boolean, readonly privateProxy: boolean, readonly serverClockOffset: number }`
     - `export function nodeCaps(): Promise<NodeCaps>`
   - Test seam (F2): `export interface NodeCapsSource { url?: string, fetch?: (url: string, init: RequestInit) => Promise<Response>, authHeader?: () => Promise<string> }` and `export function setNodeCapsSourceForTests(source?: NodeCapsSource): void`. The setter replaces the module's source and drops the memo. Defaults: `'/api/caps'`, `globalThis.fetch` and `nodeServerAuthHeader` (`:465-467`).
   - Behaviour:
     - One memoized promise per page life; the request sends `risu-auth` and `cache:'no-store'`.
     - It never rejects.
     - Parsing: `workspace` is `=== 1`, `libraryProxy` is `=== 1`, `privateProxy` is `=== true`.
     - `serverClockOffset = body.now - (t0 + t1) / 2` when `now` is a non-negative safe integer, else 0.
     - Any failure answers `ok:false` with every flag false and offset 0, and that answer is memoized (WF9).
   - The existing probes stay untouched.
3. **Codes** (`F/folderBackend.ts`):
   - `NATIVE_FOLDER_CODES` is today's list, pinned to the Rust arms. `NODE_FOLDER_CODES = ['workspace-full'] as const`. `FOLDER_CODES` is their concatenation. `FolderCode` gains `'workspace-full'`.
   - `F/folderApproval.ts`:
     - `folderWriteCodeContent` text: "The workspace is full (its size or file cap); nothing was written."
     - `folderCodeTag('workspace-full')` is `{outcome:'refused'}`, so it never counts toward the error cap (N-8).
4. **Node backend**.
   - New `F/folderWireParse.ts`: `parseList`, `parseWalk`, `parseReadMany`, `parseFlushed`, the hash parser and the remove-temp parser move here from `F/folderBackend.ts:202-310`, `:412-421` unchanged. Both backends import them, so there is no import cycle.
   - New `F/folderBackendNode.ts` exports:
     - `nodeFolderPage()`;
     - `createNodeFolderBackend(deps?: {fetch?, authHeader?})`;
     - `nodeWorkspaceAvailable(): Promise<boolean>`: `nodeFolderPage()` and store2 and `(await nodeCaps()).workspace`, never rejects;
     - `readBoundWorkspaceIds(): Promise<string[] | null>`: POST `fs/bound {}`. It answers null on a network failure, a non-200 or an `on` that is not an array of valid ids. `epochs` is ignored.
   - No static import of `nodeStorage`. `createFolderBackend()` returns the Node backend when `nodeFolderPage()`; the 13 call sites stay as they are.
   - Requests:
     - `pick`, `retain`, `forget`, `forgetAll` and any `{handle}` address answer `folder-unsupported` without a request.
     - A root that `parseNodeWorkspaceCanon` rejects answers `invalid` without a request.
     - JSON routes carry today's invoke args.
     - `fs/write` sends a raw body with `FOLDER_WRITE_ARGS_HEADER`, built as on the Tauri path (`F/folderBackend.ts:377-389`).
   - Reads:
     - 200 parses; a malformed body is `io`.
     - 400 or 409 goes through `failure()`, so an unknown code is `io`.
     - 404 is `folder-unsupported`.
     - Anything else, or a network failure, is `io`.
   - Writes (F4):
     - 400 or 409 with a known code is that definite code; an unknown code is `{ok:false, unknown:true}`.
     - 404 is `folder-unsupported`; 413 is `too-large`.
     - 401, 403 and 429 are `io`: they are refused before the handler, so nothing was applied.
     - 5xx, a network failure or a malformed 200 is `unknown`.
   - `writesOutstanding()` answers false.
5. **Consent seam** (`F/folderConsent.ts`, the three readers only), after the `sealed` check:
   - A parsable scope gets `nodeWorkspaceCanon(id)` only when `await nodeWorkspaceAvailable()` and `readBoundWorkspaceIds()` lists the id; otherwise null.
   - Stored bindings are never read for a scope key, so a stored `assistant:<uuid>` binding is ignored.
   - `listFolderBindings()` appends one Node entry per listed id, after the stored entries.
   - `sealed` is re-checked after each await.
   - Nothing Node-side is written to `state.bindings` or the consent file.
   - `folderBackendNode` is imported lazily.
6. **Policy view (P1)**:
   - `ToolLoopFolder` (`src/ts/process/request/toolLoop.ts:156-160`) gains `policyWorkspaceId?: string | null`.
   - New `folderPolicyWorkspaceIdOf(folder)`: an absent key means `workspaceId`; null means `undefined`.
   - `hookWorkspaceIdOf` (`U/workspace/hookEngine.ts:17-19`) uses it for `internal:folder`.
   - `folderDenyViewOf` (`M/folderclient.ts:274-276`) answers null when it is `undefined`.
7. **Node run folder**: new `U/nodeWorkspace/nodeWorkspace.ts`, which does not import the attended module (N-4).
   - It re-exports `nodeWorkspaceAvailable`.
   - `resolveNodeRunFolder(assistantId, policyWorkspaceId)` answers one of:
     - `unavailable`;
     - `off`, for a non-UUID id or no consent;
     - the `folderRootCheck` result (`F/folderGate.ts:345-356`): ok is `bound` with `{workspaceId: scope, canon, policyWorkspaceId}`, `no-folder` is `off`, anything else is `missing`;
     - `missing` on a throw.
8. **Advertisement (K1)** (`U/advertisedFor.ts`): the input gains `assistantFolder?`.
   - With a workspace, folder tools come from the desktop match (`:97-99`) or else from `assistantFolder`. Grants stay suppressed when folder tools exist (`:100`).
   - Without a workspace (`:89-94`), the order is: `pure`, the assistant folder tools, `grantToolList` (only when there are no folder tools), checklist, remind, delegate, app-data with propose.
   - Read-only runs return earlier, unchanged.
9. **Run-scope split (R-2)**: new `U/runScope.ts`.
   - `resolveRunFolder` and `RunFolder` move here verbatim (`U/utilityConversation.svelte.ts:97-130`); the owner re-exports both.
   - `resolveRunScopeFolders({workspaceId, assistantId, files, signal})` answers `{folder, folderKind, assistantFolder, assistantFolderState}`.
     - It resolves the assistant folder only when `assistantId !== null && files && !signal.aborted`.
     - It never throws and reads no gate boolean.
   - `assembleRunScope(input): TurnScopeInput` is synchronous and assigns no loop field. It owns today's inline rules:
     - `toolFree` gives `{mode, workspace:null}`;
     - `pure` holds only without a workspace;
     - delegate and remind hold only with `pure`;
     - the loop folder is `folder ?? assistantFolder`;
     - `assistantFolder` is forwarded only when `folder` is null.
   - The owner (`:2125-2192`) keeps today's order:
     - `resolveRunScopeFolders`, skipped when `toolFree`;
     - the abort check;
     - one `folderNotFoundNotice` toast for any `missing`;
     - the grants open and its abort check;
     - then one synchronous step: the booleans, `assembleRunScope`, `buildTurnScope`, `applyTurnScope`.
10. **Tier (K7, K8)** (`M/toolAuthorize.ts`):
    - K7 (`:679`): the row is `nodeTierOpen(tier.ws) ? await lookupFolderTierGrant(...) : 'none'`.
    - K8 (`:815`): `offerAlways` gains `nodeTierOpen(tier.ws)`.
    - Everything else stays unchanged.
11. **Undo** (`F/folderUndo.ts`, `L/folderUndoRun.svelte.ts`):
    - `folderRootKey` (`:331-334`): a Node canon branches first, to `sha256Hex(JSON.stringify(['node-workspace', uuid]))`.
    - `sharedJournal(store) = store.capabilities.conditionalWrites`: true only on the Node store (`nodeHttpStore.ts:1272`; Tauri `:182` false). It governs (a), (b) and (c) below. Desktop and Android take none of them (I8).
    - (a) CAS:
      - `readIndex` keeps the version it read.
      - `putIndex` writes `{ifVersion}` when the journal is shared.
      - All 8 index writers use it: `:247`, `:275`, `:298`, `:321`, `:470`, `:1151`, `:1312`, `:1382`.
      - Each link runs under `retryOnConflict`: on a conflict the whole body re-runs from its read, so an append rewrites its blob. After 5 attempts the link takes its existing failure path.
    - (b) Grace: in `resolveHeld`'s snapshot (`:430-435`), on a shared journal, a pending entry not in `inFlight` with `journalNow() - entry.at < 600000` is skipped, and the root is not marked resolved on that pass.
    - (c) Clock: `journalNow() = Date.now() + (shared ? (await nodeCaps()).serverClockOffset : 0)`. It is used for `at` (`:565`, `:1141`, `:1204`), for `mintEntryId` (`:213-215`) and for the boot `now` (`:1368`, which feeds the trim and `selectSweep`).
    - Boot gate (`:1362-1366`): `deps?: {desktop?, node?: () => Promise<boolean>, runnerPage?}`. It runs when `(desktop() || await node())` and store2 and not a runner page.
    - K5 `folderUndoBlocked` (`L/folderUndoRun.svelte.ts:51-57`) is also true during a run whose `nodeWorkspaceScopeKey(assistantId) === ws`.

## Expected files

| File | New/edit | Prod lines (est.) |
|---|---|---|
| `U/nodeWorkspace/nodeWorkspaceAddress.ts` | new | 50-70 |
| `src/ts/storage/nodeStorage.ts` | edit (`nodeCaps`, seam) | 50-65 |
| `F/folderBackend.ts`, `F/folderApproval.ts` | edit (parsers leave; codes) | -110..-90 net, +20-30 |
| `F/folderWireParse.ts` | new (moved parsers) | 110-130 |
| `F/folderBackendNode.ts` | new | 170-230 |
| `F/folderConsent.ts` | edit | 30-45 |
| `src/ts/process/request/toolLoop.ts`, `U/workspace/hookEngine.ts`, `M/folderclient.ts` | edit | 15-25 |
| `U/nodeWorkspace/nodeWorkspace.ts` | new | 40-60 |
| `U/advertisedFor.ts` | edit | 10-20 |
| `U/runScope.ts` / `U/utilityConversation.svelte.ts` | new / edit (net shrink) | 110-150 / -40..+30 |
| `M/toolAuthorize.ts` | edit | 4-8 |
| `F/folderUndo.ts`, `L/folderUndoRun.svelte.ts` | edit | 70-110 |

Tests:
- New:
  - `U/nodeWorkspace/tests/nodeWorkspaceAddress.test.ts`
  - `src/ts/storage/tests/nodeCaps.test.ts`
  - `F/tests/folderBackendNode.test.ts`
  - `src/ts/storage/tests/nodeFolderBackendServer.test.ts`
  - `F/tests/folderConsentNode.test.ts`
  - `F/tests/folderUndoShared.test.ts`
  - `M/tests/toolGateNodeFolder.test.ts`
  - `U/tests/advertisedForNodeFolder.test.ts`
  - `U/tests/runScope.test.ts`
  - `L/tests/folderUndoBlockedNode.svelte.test.ts`
  - `F/tests/folderJournalBootNode.test.ts`
- Edited:
  - `F/tests/folderBackend.test.ts`
  - `F/tests/folderApproval.test.ts`
  - `U/tests/turnScopeSource.test.ts`

No `en.ts` key.

## Invariants and compatibility

Design I6, I7, I8, I9, I10 and I13 apply as written. This plan adds:
- J1: every journal index write on a shared store is conditional on the version its link read.
- J2: no page resolves another page's pending entry younger than 10 minutes in server time, whatever either page's clock reads.
- J3: Node scope keys never enter the consent file or `state.bindings`, and a stored binding under a scope key is never honoured.
- J4: the Node backend sends nothing for a handle or a non-Node canon.
- J5: a write the page cannot classify is `unknown`, never a code.
- J6: on a shared journal, entry `at`, entry ids and the sweep's `now` are server time.

Compatibility:
- Nothing here inspects or refuses a provider (MC-14640).
- Upstream data, `.bin` and `.rtb` are untouched (MC-175, MC-223, MC-350).

## Changed contracts and failure scenarios

| Contract | Failure scenario | Behaviour | Test |
|---|---|---|---|
| Security: scope resolution | Server unreachable, 404, 500, malformed `on`, sealed, or a stored `assistant:` binding | Consent null, `no-folder` | W2-T16 |
| Security: address | `{handle}` or `C:\x` reaches the Node backend | `folder-unsupported` or `invalid`, with zero requests | W2-T1 |
| Security: P1 | The workspace denies `secret/*` | The Node folder is refused or hidden; the hook judges | W2-T18 |
| Security: tier closed | A planted `assistant:X` row; an "always" answer | The row is not read and no stale audit is written; "always" is denied and no row is written | W2-T5 |
| Durability: journal CAS | Two pages append at once | Both entries are kept; more than 5 conflicts fail the link | W2-T7 |
| Durability: grace | Page B resolves while A's write is in flight | A's entry and blob are kept and the root stays unresolved; after 10 min it is resolved | W2-T8 |
| Durability: clock (WF7) | The resolver's clock is 15 min fast; a writer's clock is 15 min or 2 h slow; the sweeper's clock is 2 h fast | The live entry is skipped; `at` and ids are server time; the fresh blob is kept | W2-T21 (a)-(d) |
| Run scope | Abort during folder resolution | No `fs/bound`, no toast, no scope applied | W2-T26 |

## Acceptance scenarios (W2a part)

- A1: tools and cards; "once" and "this reply" are offered, "always" is not.
- A4, page side: the `workspace-full` text and the refused tag.
- A5: the switch goes off between calls.
- A8: whatever the device clock skew, including WF7.
- A11.
- A12: Undo works and waits on this page's run.
- A16, second sentence: runner flags pass through the assembly.

Desktop and Android behaviour is unchanged (I8).

## Required tests

Every RR row is DESIGNED, NOT DEMONSTRATED. The pre-fix base for every RR is `origin/main` 00b360957.

Fixture rules (MC-329):
- R1, shared store: `createNodeHttpStore` over `startNodeServer` (`src/ts/storage/tests/nodeServerFixture.ts:191`), the real `server.cjs`. Folders come from the fixture's own `PUT /api/workspace/:id/switch`. Entries come from `journaledWrite`. Two pages are two module graphs (`vi.resetModules`).
- R2, caps source: each graph calls its own `setNodeCapsSourceForTests({url: fixture.baseUrl + '/api/caps', authHeader: fixture.authHeader})`. The memo, and therefore the offset, is per graph.
- R3, clock: `vi.useFakeTimers({toFake: ['Date']})`, so fetch and timers stay real. `vi.setSystemTime` sets each phase. A graph primes `nodeCaps()` inside its own phase, before its first journal action, so its offset reflects that phase's skew. The real clock is restored before any held write is released.
- R4, folder driving: the RR rows drive the folder through the desktop wire fake (`F/tests/folderUndoRig.ts`, `folderWire.ts`), which exists on the base. The base therefore fails on the journal defect, not on a missing Node backend. The rig answers `folder_writes_outstanding` with `false` explicitly, because the default reply `{}` reads as outstanding (`folderBackend.ts:399-406`).
- R5, server-time reference: a plain GET of the fixture's `/api/caps` `now`, taken just before and just after the action under test.

| Id | Scenario / assertion | Class | Pre-fix base and expected failure | File / fixture |
|---|---|---|---|---|
| W2-T1 | Factory by platform. A handle or non-Node canon gives a code and zero fetches. Status map for reads and writes: 200, 400, 409 with a known code, 409 with an unknown code (read `io`, write `unknown`), 404, 413, 401, 5xx, network, malformed 200. `writesOutstanding()` is false. | NR | - | `folderBackendNode.test.ts`, fetch seam |
| W2-T2 | Node round trip: check, write (create and replace), list, walk, hash, read-many, move, delete, remove-temp. Hash `mode` is a number on POSIX (CI-proven on Linux) and null on win32. `workspace-full` with low caps env. Switch off gives `not-consented`. A refused root's 404 gives `folder-unsupported`. | NR | - | `nodeFolderBackendServer.test.ts`, R1 |
| W2-T3 | K1: the tools with and without a workspace. Null-branch order: pure, folder, checklist, remind, delegate, app-data with propose. Grants are dropped when folder tools exist. Read-only gets none. | NR | - | `advertisedForNodeFolder.test.ts` |
| W2-T4 | `resolveNodeRunFolder` gives unavailable, off, missing and bound, carrying `policyWorkspaceId`. The desktop `resolveRunFolder` answers `unavailable` on Node (C9). The module imports without `utilityConversation`. | NR | - | `runScope.test.ts` |
| W2-T5 | K2, K3 and K6-K8:<br>- The Node change card offers "once" and "this reply"; delete is offered only with the switch.<br>- "This reply" covers the next call.<br>- No "always": an "always" answer is denied and no row is written.<br>- A planted row (written by `addFolderTierGrant`) is not honoured and leaves no stale audit.<br>- With `nodeTierOpen` stubbed true, K7 reads the row and K8 offers "always".<br>- Desktop rows are unchanged. | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T6 | `NATIVE_FOLDER_CODES` equals the Rust arms. The grant-era slice is taken from the native list. `workspace-full` has its text and `{outcome:'refused'}` and is never capped. | CG + NR | The edited pins pass before and after | `folderBackend.test.ts`, `folderApproval.test.ts` |
| W2-T7 | Lost update: A's index write is held after its read while B appends. On release, both entries are in the index and both blobs are present. Parameterised over the 8 writers. Six injected conflicts fail the link, and no index names an unwritten blob. | RR (append and done rows) + NR | 00b360957: A's unconditional write drops B's entry, leaving 1 entry instead of 2 | `folderUndoShared.test.ts`, R1-R4, hold wrapper on the store |
| W2-T8 | Row 1 (C3): A appends a pending entry and is held before its backend call. B's `journaledWrite` on the same root runs `resolveHeld`. A completes. A's entry is present and settled, its blob is present, and the root is unresolved: B's next write on the root re-hashes A's rel.<br>Row 2 (F3): A's entry comes from `journaledWrite` (held, then abandoned like a closed page). The test rewrites only that entry's `at` to R5 time minus 11 min with a conditional store write; id and blob stay as produced. B resolves it as `pre` and removes the entry and its blob. | RR (row 1) + NR (row 2) | 00b360957, row 1: B removes A's entry and blob as `pre`, so A's settle finds no entry | same file |
| W2-T9 | Desktop journal (memory store, `conditionalWrites:false`): unconditional writes, local clock, no grace, no caps fetch. | CG | Passes before and after | `folderUndoJournal.test.ts` + one row |
| W2-T10 | Undo of a Node write restores the pre-image. After the switch goes off, the precheck gives `not-consented`. | NR | - | R1 |
| W2-T11 | The switch goes off between two calls of one run: the second call is refused `no-folder`, and the first has completed. | NR | - | R1, run harness |
| W2-T16 | Seam: a switched-on id gives its canon. Off, sealed (also sealed during the await), 404, 500, network, malformed `on` and a non-UUID scope each give null. `epochs` present or absent reads the same. Desktop bindings behave as before. The consent file bytes are unchanged after Node reads.<br>New row: an `assistant:<uuid>` binding written by the consent module's own writer on the desktop rig, with that id switched off at the server, gives null. | NR + CG | - | `folderConsentNode.test.ts` |
| W2-T17 | C1, C2, C5, C6 and C7 resolve the Node canon. C8, C10 and C11 are unchanged on desktop. | NR + CG | - | gate and jsdom harnesses |
| W2-T18 | P1-P5 with a workspace: deny path, deny tool, hook refuse, after-tool context. Without a workspace: allowed. Desktop is judged by its own workspace. An absent `policyWorkspaceId` means `workspaceId`. | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T19 | `folderUndoBlocked` is true for `assistant:X` during X's run and false after it. | NR | - | `folderUndoBlockedNode.svelte.test.ts` |
| W2-T20 | The ceiling gets `ws = assistant:X`. The audit `ws` is the scope key, never the canon. | NR | - | gate harness |
| W2-T21 (a) | Resolver fast (WF7). Phase real: A primes caps, appends a pending entry and is held before its backend call. Phase +15 min: B primes caps (offset about -15 min) and its `journaledWrite` on the same root runs `resolveHeld`. Restore the clock and release A. A's entry (seconds old in server time) and its blob are present, and the root is unresolved. | RR, and kills the local-clock grace | 00b360957: B resolves A's entry as `pre` (no grace) | `folderUndoShared.test.ts`, R1-R5 |
| W2-T21 (b) | Writer slow. Phase -15 min: A primes caps and makes a complete `journaledWrite`. A's index entry has `at` and `idTime(id)` (`F/folderUndoPlan.ts:194`) within 2 s of the R5 reference. The same holds for an undo-mark `at` (`:1141`). | NR, kills local `at` and local ids | 00b360957: red, because `at` and the id time trail by 15 min (local `Date.now()`, `F/folderUndo.ts:214`, `:565`) | same, R5 |
| W2-T21 (c) | Sweeper fast. Phase real: A primes caps and writes its blob, held before its index write. Phase +2 h: B primes caps and runs `folderJournalAtBoot`. Restore the clock and release A. A's blob is present and its entry names it. | RR, and kills a local sweep `now` | 00b360957: B's `selectSweep` (`F/folderUndoPlan.ts:580-589`) gets local `now`, sees a 2 h age above `sweepMs` and deletes the blob | same |
| W2-T21 (d) | Writer slow, sweep (the r1 row). Phase -2 h: A writes its blob, held. Phase real: B runs boot. The blob is kept. | RR, and kills local ids | 00b360957: the id time is 2 h old, so the blob is swept | same |
| W2-T21 (e) | Offset row: with the clock skewed, `serverClockOffset` cancels the skew to within 2 s of R5. | NR | - | `nodeCaps.test.ts`, R1, R2 |
| W2-T22 | A's pending entry survives while B appends `entries + 1` done entries, through the caps link and the boot trim. | CG | Passes before and after (D2) | two graphs |
| W2-T24 | Boot gate: a Node page resolves a Node root. `runnerPage` (and `isRunnerPage()`) skips. Desktop is unchanged. | NR + CG | - | `folderJournalBootNode.test.ts` |
| W2-T26 | Assembly:<br>- Attended inputs reproduce today's tool sets.<br>- Runner flags give pure, delegate and folder tools; `files` false gives no folder tools.<br>- `pure` never holds with a workspace; delegate and remind only with `pure`.<br>- Imports work without `utilityConversation`, and the re-export is kept.<br>- Booleans are read after both awaits.<br>- An abort during resolution gives no toast and no apply. An abort after the workspace folder gives no `fs/bound`.<br>Added (F6):<br>- A `missing` assistant folder gives exactly one `folderNotFoundNotice` toast; `off` and `unavailable` give none.<br>- With assistants X and Y both switched on at the server, a run of X gets `workspaceId === nodeWorkspaceScopeKey(X)` and `canon === nodeWorkspaceCanon(X)`. | NR + CG | Existing run suites pass before and after | `runScope.test.ts`, `utilityFolderRun.svelte.test.ts`, run harness |
| W2-T28 | `nodeCaps`: two calls make one request. A failure is memoized as `ok:false`, all flags false, offset 0. Offset sign and midpoint. A malformed `now` gives 0. `setNodeCapsSourceForTests` drops the memo. | NR | - | `nodeCaps.test.ts`, seam |
| W2-T29 | Address round trips. Refused: uppercase, braces, junk after `assistant:`, a path after `node-workspace:`. `nodeTierOpen`. `folderRootKey` of a Node canon is the N-2 hash, computed without the OS plugin. | NR | - | `nodeWorkspaceAddress.test.ts` |
| W2-T30 | `turnScopeSource`: `runScope.ts` assigns no `advertised`, `folder` or `grants`. | CG + NR | Passes before (the row skips while the file is absent) | edited guard |

Out of scope here: the W1 and M rows, W2-T12..T15, T23, T25 and T27. They belong to W1a, W1b, M1, M2, W2b and S3b-2.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| The factory always picks Tauri; a handle or non-Node canon is sent; 404 maps to `io`; a 5xx write gives a code; a 401 write gives `unknown`; an unknown write code gives a code; `writesOutstanding` is true on Node | W2-T1 |
| `nodeCaps` fetches per call; a failure throws or is not memoized; the offset sign is flipped; the seam keeps a stale memo | W2-T28 |
| The seam ignores `sealed`; a failure gives the canon; a non-UUID scope is answered; `epochs` is judged; a Node entry is stored in bindings; a stored `assistant:` binding is honoured | W2-T16 |
| `folderConsentHolds` is bypassed for Node; `boundTo` is desktop only | W2-T17 |
| An absent `policyWorkspaceId` is read as null; the `assistant:` view is used; `folderDenyViewOf` keys on `workspaceId` | W2-T18 |
| Tools only with a workspace; offered to read-only; the null branch drops or reorders an item; grants offered beside folder tools | W2-T3 |
| The consent folder wins on Node; `missing` is ignored; `policyWorkspaceId` is dropped | W2-T4 |
| `nodeTierOpen` used in eligibility; K7 not skipped; K8 without `nodeTierOpen`; an inlined `assistant:` test | W2-T5 |
| `workspace-full` in the native list; tagged `error` | W2-T6 |
| `ifVersion` dropped, or one writer bypasses it; no retry; the retry skips the blob; the retry is unbounded | W2-T7 |
| Grace removed; the root marked resolved after a skip | W2-T8 row 1, W2-T21 (a) |
| Grace on the local clock (`Date.now() - entry.at`) | W2-T21 (a) |
| Local clock for `at` | W2-T21 (b) |
| Local clock for entry ids | W2-T21 (b), (d) |
| Local clock for the sweep's or trim's `now` | W2-T21 (c) |
| Offset fetched once per process instead of per page graph, or taken before the phase (rig check) | W2-T21 (a), (c) |
| CAS, grace or offset applied without `conditionalWrites` | W2-T9 |
| Pending entries counted or evicted in `selectCaps` | W2-T22 |
| The boot gate is desktop only; `runnerPage` is ignored | W2-T24 |
| `pure` with a workspace; delegate or remind without `pure`; the assistant folder with `files` false or after an abort; the re-export dropped; booleans read before the awaits; the abort check dropped; the `missing` toast dropped or shown for `off`; the assistant folder resolved from another listed id | W2-T26 |
| `folderUndoBlocked` without the assistant branch | W2-T19 |
| The audit `ws` holds the canon | W2-T20 |
| An uppercase UUID is accepted; `folderRootKey` sends a Node canon through `folderRootFold` | W2-T29 |

## Test suites to run

- `src/ts/process/mcp/folder/tests`
- `src/ts/process/mcp/tests`
- `src/ts/process/utility/tests`
- `src/ts/process/utility/workspace/tests`
- `src/lib/Utility/tests`
- `src/ts/bootstrap.folderJournal.test.ts`
- `src/ts/storage/tests/nodeWorkspace*.test.ts` and `nodeHttpStore*.test.ts`
- the new files
- `pnpm check`

Linux only: the POSIX `mode` part of W2-T2 (CI-proven).

## Risks and trade-offs

| Risk | Mitigation / accepted |
|---|---|
| The run-scope move changes an attended tool set | W2-T26, with the existing run suites as CG |
| CAS or the clock regresses the desktop journal | Gated on `conditionalWrites`; W2-T9 |
| Moving the parsers regresses the Tauri backend | Verbatim move; the existing `folderBackend.test.ts` suite is the CG |
| One `fs/bound` per consent read | In-memory server state; accepted in the design |
| A transient caps failure disables the workspace for the page life | Accepted (WF9); a reload fixes it |
| Skewed phases share one global `Date` in the test process | R3: per-graph priming and restore before release; the mutant row checks the rig |
| Name rules on a Node page (`osType` null) | INFERRED: null folds conservatively; W2-T2 |
| Runner-page auth for `nodeCaps` | INFERRED; exercised by S3b-2 |
| The reused toast says "This workspace's folder..." (`src/lang/en.ts:6521`) | Dark until S4b; the W2b ui-copy check may reword it |

## Premises

| Premise | Status |
|---|---|
| Server wire, `fs/bound` shape, refused-root 404 | REOPENED (`S/server.cjs:2665-2752`) |
| Every engine code is in `FOLDER_CODES` except `workspace-full` | REOPENED (`F/folderBackend.ts:51-58`) |
| Pending entries are never evicted by caps | REOPENED (`F/folderUndoPlan.ts:527-554`) |
| Grants are desktop only | REOPENED (`F/folderGrants.ts:94-96`) |
| Write unknown answers are `UNKNOWN` today | REOPENED (`F/folderBackend.ts:323-336`) |
| The sweep judges a blob by its id time; ids carry the creation time in base36 | REOPENED (`F/folderUndoPlan.ts:188-199`, `:580-589`; `F/folderUndo.ts:213-215`) |
| The grace snapshot site | REOPENED (`F/folderUndo.ts:430-435`) |
| The fixture exposes `baseUrl` and `authHeader` | REOPENED (`nodeServerFixture.ts:43-48`) |
| `nodeStorage` imports in tests (`importOriginal`) | REOPENED (`src/ts/drive/tests/backupStreamNode.test.ts:157-158`) |
| The Node store's `ifVersion` is atomic; `consent/*` is absent from `.bin` | INHERITED FROM SIZING |
| `assistantId` is stable during a run | REOPENED (`U/utilityConversation.svelte.ts:548-559`) |

## Open items

No product questions.

Coordination:
- S3b-1b mirrors the retry shape for `applyDelta`, since R-7 is not absorbed.
- S3b-1b adapts the synchronous `fileOperationsAvailable()` to the async `nodeWorkspaceAvailable()` (D13).
- M2 imports `nodeCaps` and `NodeCaps` as defined in step 2, and reads `(await nodeCaps()).libraryProxy === true`, not the design literal `=== 1` (F7). M2's tests use `setNodeCapsSourceForTests`.

Artifacts: this file only. `PLAN.md` is unchanged.
