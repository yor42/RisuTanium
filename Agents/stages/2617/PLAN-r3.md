STATUS: PLAN READY

# #2617 Node workspace W2a (page core): implementation plan r3

Designer, 2026-12-23. This revises r2 (`PLAN-r2.md`, unchanged, SHA256 BFD2B2A5...) after Gate 1 r2 `[REJECT]` (`g1-r2.md`, sha 310B1B01), the second consecutive substantive rejection. The test mechanism for the clock rows was reconsidered; see "Clock-test mechanism". Base `origin/main` 00b360957 (worktree `.claude/worktrees/nodew2a`, read only). Design: `Agents/stages/2457/DESIGN.md` r7 (Gate 1 passed). Aliases: `F/` = `src/ts/process/mcp/folder/`, `M/` = `src/ts/process/mcp/`, `U/` = `src/ts/process/utility/`, `L/` = `src/lib/Utility/`, `S/` = `server/node/`. Every file:line was reopened at 00b360957 unless it is marked INHERITED FROM SIZING or INFERRED.

## Gate 1 r2 dispositions

| Finding | Disposition | Change in r3 |
|---|---|---|
| 1 (substantive): skewed phases sign auth tokens on the faked clock, so W2-T21 (b), (c), (d) and R5 cannot run, and (c) passes vacuously | ADDRESSED | Mechanism A is chosen over B, with reasons in "Clock-test mechanism". New fixture rule R6: every token sent while `Date` is faked is signed on the real clock (`fixture.signToken` with `vi.getRealSystemTime()`), including the store, caps and R5 tokens. New rule R7 proves each row is not vacuous: every skewed phase first asserts a successful store read (and `nodeCaps().ok` where the setter exists). The boot rows (c) and (d) must delete a planted old orphan blob in the same pass. Row (a) must resolve an aged abandoned entry in the same pass. Row (e) gets concrete skews (+15 min and -2 h). Every other row was checked against the trap (R6 scope). |
| 2: the RR rigs call `setNodeCapsSourceForTests`, which is absent on 00b360957 | ADDRESSED | R2: the rig calls the setter only when the module exports it. On the base it is a no-op, which is harmless because the base journal never fetches caps. R7's `nodeCaps().ok` check is guarded the same way. |
| 3: the default of the boot gate's `node` dependency was dropped | ADDRESSED | Step 11 restores it: `node` defaults to `nodeWorkspaceAvailable`. New W2-T24 row: on a Node page whose caps answer `ok:false`, boot does no work, so it never sweeps or trims on the local clock. Mutant added. |
| 4: the parser move names sources that are not standalone functions | ADDRESSED | Step 4 now names what is extracted. The `checkRoot`, `hash` and `removeTemp` lambdas (`F/folderBackend.ts:362`, `:366-376`, `:392-398`) become the named `parseCheckRoot`, `parseHash` and `parseRemoveTemp`. The write-args object (`:378-381`, without `auto`) becomes `folderWriteArgs`. These move together with every helper they need: `asFields` `:190`, `isCount` `:194`, `isCode` `:161`, `failure` `:166`, `IO` `:159`, `UNKNOWN` `:410`, and the code lists that `isCode` reads. The new module imports only types from `folderBackend.ts`, so it has no runtime edge back. |
| 5: the factory-default Node backend has no named route to the fixture | ADDRESSED | Step 4 adds `setNodeFolderSourceForTests(source?: {origin?, fetch?, authHeader?})` to `F/folderBackendNode.ts`. It serves every Node backend created without deps, and `readBoundWorkspaceIds`. Rows W2-T10, T11, T16, T17 and T26 (X/Y) set it to the fixture's `baseUrl` and `authHeader`, and also set `__NODE__`, store2 and the caps source (fixture rule R8). |
| NB: comment the memoized-offset assumption in `journalNow` | ADOPTED | Step 11 (c). |
| NB: the trim and the sweep share one `now` | ADOPTED | Step 11 (c) keeps the single boot `now`, and the mutant row says the trim mutant is killed through it. |

Round 1 dispositions F1-F7 stand as written in `PLAN-r2.md` and were found CLOSED by Gate 1 r2; F1 is closed here.

## Clock-test mechanism (reconsidered after the second reject)

The two options under consideration:
- Option A, the reviewer's fix: keep faking the global `Date` per phase, and sign every token on the real clock.
- Option B: give the journal and `nodeCaps` an injected page clock (default `Date.now`), and skew only that clock.

**Chosen: A.**

Why not B:
- B cannot kill the most natural mutant, which is also the real production defect. Code that reads plain `Date.now()` for `at`, ids, the grace or the sweep sees the unfaked real clock, which equals server time on the fixture host. The rows would pass under that mutant. Killing it would need a source guard banning `Date.now` in the journal: one more moving part, and a brittle text rule.
- B cannot express skew on 00b360957, where the seam does not exist. The base would read the real clock, so (c) and (d) would pass on the base and lose their RR status.
- B adds a production seam threaded through the journal and `nodeCaps` purely for tests.

What A costs:
- One fixture rule (R6), using APIs that already exist: `signToken` (`src/ts/storage/tests/nodeServerFixture.ts:329-334`) and `vi.getRealSystemTime` (vitest `dist/index.d.ts:288`).
- The non-vacuity rule (R7).
- No production change.

What A gets:
- The page's `Date` is skewed exactly as a skewed device is, so every local-clock mutant (seam-bypassing or not) is killed.
- Rows (a), (c) and (d) are red on 00b360957.

Why the trap existed: the server checks a token's `exp` against its own clock. It refuses an `exp` in the past and one more than 3600 s ahead (`S/server.cjs:909-923`, cap at `:880`). The fixture's default `authHeader` signs `iat = Date.now()` with `exp = iat + 300` (`nodeServerFixture.ts:321-327`), and `/api/caps` needs auth (`S/server.cjs:2461-2466`).

## Summary

- This is the page core for the Node assistant workspace:
  - the address module and `nodeCaps()`, which M2 reuses;
  - the Node folder backend behind `createFolderBackend()`;
  - the consent seam over `fs/bound` and the P1 policy view;
  - the run-scope split (R-2) and the closed tier row (K7/K8);
  - `workspace-full`;
  - the journal's CAS, its 10-minute foreign-entry grace and its server clock.
- Drift from the design:
  - `selectCaps` never evicts pending entries (W2-T22 is a CG).
  - Grant runs ship, so the assembly carries `grants`, `propose` and `toolFree`.
  - Node `writesOutstanding()` answers false; the grace guards instead.
- Mechanism choice (not a product choice): CAS, grace and server clock key on `store.capabilities.conditionalWrites`, which is true only on the Node store.
- r3 change: the clock rows sign tokens on the real clock and prove they are not vacuous.
- R-7 is not absorbed. There are no new en.ts keys and no product questions.
- Size: about 600-810 prod lines and 1,050-1,380 test lines.

## Drift (design vs current code)

| # | Design says | Now (00b360957) | Consequence |
|---|---|---|---|
| D1 | Rulings live in `Agents/mc/nodews-design.md`. | Folded into `Agents/Maintainer-Context.md:59015-59110`: MC-14760..14769, and P1..P4 as MC-14830..14833. | Cite the MC ids. |
| D2 | `selectCaps` evicts pending entries. | Pending entries are not evicted (`F/folderUndoPlan.ts:527-554`, fd268c098). The trim works by age only (`:560-577`). | No grace is needed in caps or trim. W2-T22 is a CG. |
| D3 | No production grant runs; the owner block is at `:1909-2014`. | `advertisedFor` takes `grants` and `propose` (`U/advertisedFor.ts:62-102`). The owner block is now `U/utilityConversation.svelte.ts:2107-2192`: listing, folder, toast, grants, booleans, then build and apply. | The assembly input adds `toolFree`, `grants` and `propose`. Grants are desktop only (`F/folderGrants.ts:94-96`). |
| D4 | `folderAvailable` is desktop only. | It is desktop or Android (`F/folderConsent.ts:740-743`). | None: it is still false on a Node page. |
| D5 | Consent readers at `:475-516`. | Now at `:616-631`, `:637-652` and `:655-657`; restore at `:683-738`. | Cite the new lines. |
| D6 | K6, K7, K8 and the denial at `:604`, `:639`, `:775`, `:838`. | Now `M/toolAuthorize.ts:642-653`, `:679`, `:815`, `:887`. | Same sites. |
| D7 | Caps probes, factory and code pins at the old lines. | `nodeStorage.ts:451-462`, `:483-500`; `F/folderBackend.ts:312`; `folderBackend.test.ts:495-502`; `folderApproval.test.ts:103`, `:123`, `:148-152`. | The pins switch to `NATIVE_FOLDER_CODES`. |
| D8 | The factory keys on `platform.ts`. | `platform.ts` reads `window` at module top. `nodeStorage.ts` imports `alert` and `runnerPage` statically. | Predicate: `__NODE__` and `transportKind() === 'other'` (`src/ts/storage/tauriByteTransport.ts:109-122`). `nodeStorage` is loaded only by dynamic import. |
| D9 | The capability is at `nodeHttpStore.ts:751-753`. | Now `:1272`. | None. |
| D10 | `runnerPage` arrives with S3b-2. | `isRunnerPage()` exists (`U/schedules/runnerPage.ts:70`). | The boot gate defaults to it. |
| D11 | The `fs/*` wire is unspecified. | The W1b wire (`S/server.cjs:2669-2752`); `fs/bound` at `:2737-2739`. | Status map in step 4. |
| D12 | (n/a) | `writesOutstanding()` gates `resolveHeld` (`F/folderUndo.ts:425-429`). | Node answers false; the grace guards. |
| D13 | (n/a) | `fileOperationsAvailable()` is synchronous (`U/schedules/scheduleToolHost.ts:24-26`). | S3b-1b adapts to the async `nodeWorkspaceAvailable()`. |

## Requirements and scope

In scope: what DESIGN.md sections 1 and 3 assign to W2a (issue #2617), adjusted for the drift above.

Out of scope:
- W2b: the switch UI, `setSwitch` and the off take-back, the delete step, the restore branch, the orphan list, P4, and the en+7 copy.
- S3b: epoch rows, `readNodeWorkspaceEpoch`, the runner path, the D-12 widening.

W2a writes no grant row and no `.bin`, `.rtb` or database shape (I9).

R-7: NO. `applyDelta` (`M/toolGrants.ts`) is a separate persisted contract, and its only new writer (epoch rows) lands in S3b-1b. S3b-1b mirrors the journal's retry shape.

## Approach and stages (implementation order)

1. **Address**: new `U/nodeWorkspace/nodeWorkspaceAddress.ts`, pure.
   - The id regex is identical to `S/workspaceFs.cjs:56`.
   - Exports: `nodeWorkspaceScopeKey`, `parseNodeWorkspaceScope`, `nodeWorkspaceCanon`, `parseNodeWorkspaceCanon` and `nodeTierOpen`. `nodeTierOpen` is false exactly when its argument is an assistant scope.
   - I6: only this module produces or parses these strings.
2. **`nodeCaps()`** in `src/ts/storage/nodeStorage.ts`.
   - Production API, unchanged for M2: `NodeCaps = {ok, workspace, libraryProxy, privateProxy, serverClockOffset}` (all readonly) and `nodeCaps(): Promise<NodeCaps>`.
   - Test seam: `NodeCapsSource {url?, fetch?, authHeader?}` and `setNodeCapsSourceForTests(source?)`. The setter drops the memo. The defaults are `'/api/caps'`, `globalThis.fetch` and `nodeServerAuthHeader`.
   - Behaviour:
     - One memoized promise per page life; it never rejects.
     - `workspace === 1`, `libraryProxy === 1`, `privateProxy === true`.
     - `serverClockOffset = now - (t0 + t1) / 2` for a valid `now`, else 0.
     - Any failure gives `ok:false`, all flags false and offset 0, and that answer is memoized.
3. **Codes**:
   - `NATIVE_FOLDER_CODES` is today's list, pinned to the Rust arms.
   - `NODE_FOLDER_CODES = ['workspace-full']`.
   - `FOLDER_CODES` is the concatenation of the two.
   - `F/folderApproval.ts` adds the `workspace-full` write text, "The workspace is full (its size or file cap); nothing was written.", and the tag `{outcome:'refused'}` (N-8).
4. **Node backend**.
   - New `F/folderWireParse.ts` (F4). It takes:
     - the `FolderCode` union and its `allListed` check;
     - the three code lists;
     - `isCode`, `failure`, `IO`, `UNKNOWN`, `asFields`, `isCount`;
     - `parseList`, `parseWalk`, `parseReadMany`, `parseFlushed`, `parseRoots`;
     - the extracted `parseCheckRoot`, `parseHash` and `parseRemoveTemp`;
     - `folderWriteArgs(address, rel, size, expectPreHash, tmp, mode)`.
   - `folderBackend.ts` imports these and re-exports `FolderCode`, `FOLDER_CODES`, `NATIVE_FOLDER_CODES` and `failure`, so existing importers are unchanged. The Tauri path adds `auto` to `folderWriteArgs` itself.
   - Runtime edges are one way: `folderBackend` imports `folderWireParse` and `folderBackendNode`; `folderBackendNode` imports `folderWireParse`. Each depends on `folderBackend` only through `import type`.
   - New `F/folderBackendNode.ts` exports:
     - `nodeFolderPage()`;
     - `createNodeFolderBackend(deps?)`;
     - `nodeWorkspaceAvailable()`: `nodeFolderPage()` and store2 and `(await nodeCaps()).workspace`; it never rejects;
     - `readBoundWorkspaceIds()`: null on any failure or a malformed `on`; `epochs` is ignored;
     - `setNodeFolderSourceForTests(source?: {origin?, fetch?, authHeader?})` (F5). It serves every backend made without deps and `readBoundWorkspaceIds`. The defaults are the relative origin, `globalThis.fetch` and `nodeServerAuthHeader` loaded lazily.
   - The factory returns the Node backend when `nodeFolderPage()`.
   - Requests:
     - `pick`, `retain`, `forget`, `forgetAll` and handle addresses answer `folder-unsupported` without a request.
     - A non-Node canon answers `invalid` without a request.
   - Reads:
     - 200 parses; a malformed body is `io`.
     - 400 or 409 goes through `failure()`, so an unknown code is `io`.
     - 404 is `folder-unsupported`.
     - Anything else is `io`.
   - Writes:
     - A known 400 or 409 code is definite; an unknown code is `unknown`.
     - 404 is `folder-unsupported`; 413 is `too-large`.
     - 401, 403 and 429 are `io`.
     - 5xx, a network failure or a malformed 200 is `unknown`.
   - `writesOutstanding()` is false.
5. **Consent seam** (`F/folderConsent.ts`, the three readers), placed after `sealed`:
   - A parsable scope gets its canon only when the workspace is available and `fs/bound` lists the id; otherwise null.
   - Stored bindings are never read for a scope key.
   - `listFolderBindings` appends the Node entries after the stored ones.
   - `sealed` is re-checked after each await.
   - Nothing Node-side is written to `state.bindings` or the consent file.
6. **Policy view (P1)**:
   - `ToolLoopFolder.policyWorkspaceId?: string | null`.
   - `folderPolicyWorkspaceIdOf(folder)`: an absent value means `workspaceId`; null means `undefined`.
   - Used by `hookWorkspaceIdOf` (`U/workspace/hookEngine.ts:17-19`) and by `folderDenyViewOf` (`M/folderclient.ts:274-276`).
7. **Node run folder**: new `U/nodeWorkspace/nodeWorkspace.ts`.
   - It re-exports `nodeWorkspaceAvailable`.
   - `resolveNodeRunFolder(assistantId, policyWorkspaceId)` answers `unavailable`, `off`, `missing` or `bound`. `bound` is decided via `folderRootCheck` (`F/folderGate.ts:345-356`), and a throw is `missing`.
8. **Advertisement (K1)** (`U/advertisedFor.ts`): the input gains `assistantFolder?`.
   - With a workspace, desktop folder tools come first, and the assistant folder fills in only when there are none.
   - Without one, the order is: pure, folder tools, grants (only when there are no folder tools), checklist, remind, delegate, app-data with propose.
   - Read-only runs are unchanged.
9. **Run-scope split (R-2)**: new `U/runScope.ts`.
   - `resolveRunFolder` and `RunFolder` move here; the owner re-exports them.
   - `resolveRunScopeFolders({workspaceId, assistantId, files, signal})` never throws. It looks up the assistant folder only when `assistantId !== null && files && !signal.aborted`.
   - `assembleRunScope(input): TurnScopeInput` is synchronous and owns today's inline rules:
     - `toolFree` means no workspace;
     - `pure` only without a workspace;
     - delegate and remind only with `pure`;
     - the loop folder is `folder ?? assistantFolder`.
   - The owner keeps today's order: folders, abort check, one `folderNotFoundNotice` toast for any `missing`, grants, abort check. Then, in one synchronous step: the booleans, `assembleRunScope`, `buildTurnScope`, `applyTurnScope`.
10. **Tier**: K7 (`M/toolAuthorize.ts:679`) reads the row only when `nodeTierOpen(tier.ws)`; K8 (`:815`) also requires `nodeTierOpen(tier.ws)`.
11. **Undo** (`F/folderUndo.ts`, `L/folderUndoRun.svelte.ts`):
    - `folderRootKey`: a Node canon branches first to the N-2 hash.
    - `sharedJournal(store) = store.capabilities.conditionalWrites`: true only on the Node store (`nodeHttpStore.ts:1272`; Tauri `tauriFilesStore.ts:182`). It governs (a), (b) and (c); desktop and Android take none of them (I8).
    - (a) CAS:
      - `readIndex` keeps the version it read.
      - `putIndex` writes `{ifVersion}` when shared.
      - All 8 index writers use it: `:247`, `:275`, `:298`, `:321`, `:470`, `:1151`, `:1312`, `:1382`.
      - On a conflict, `retryOnConflict` re-runs the whole link from its read, at most 5 attempts, and then the link's failure path.
    - (b) Grace: in the `resolveHeld` snapshot (`:430-435`), when shared, a foreign pending entry with `journalNow() - entry.at < 600000` is skipped, and the root is not marked resolved on that pass.
    - (c) Clock: `journalNow() = Date.now() + (shared ? (await nodeCaps()).serverClockOffset : 0)`.
      - It is used for `at` (`:565`, `:1141`, `:1204`), `mintEntryId` (`:213-215`), and the single boot `now` (`:1368`) that both the trim and `selectSweep` read.
      - Comment in `journalNow`: the offset is measured once per page life. A device clock that jumps after the measurement shifts this page's stamps by the jump. The design accepts this.
    - Boot gate (`:1362-1366`), with `deps?: {desktop?, node?, runnerPage?}`:
      - It runs when `(desktop() || await node())` and store2 and not a runner page.
      - `node` defaults to `nodeWorkspaceAvailable` (F3), so a Node page whose caps failed never sweeps or trims on its local clock.
      - `runnerPage` defaults to `isRunnerPage()`.
    - K5 `folderUndoBlocked` (`L/folderUndoRun.svelte.ts:51-57`) is also true during a run whose `nodeWorkspaceScopeKey(assistantId) === ws`.

## Expected files

| File | New/edit | Prod lines (est.) |
|---|---|---|
| `U/nodeWorkspace/nodeWorkspaceAddress.ts` | new | 50-70 |
| `src/ts/storage/nodeStorage.ts` | edit | 50-65 |
| `F/folderWireParse.ts` | new (moved, plus 4 extracted functions) | 190-230 |
| `F/folderBackend.ts` / `F/folderApproval.ts` | edit (net shrink) / edit | -190..-160 / +15-25 |
| `F/folderBackendNode.ts` | new | 180-240 |
| `F/folderConsent.ts` | edit | 30-45 |
| `toolLoop.ts`, `hookEngine.ts`, `folderclient.ts` | edit | 15-25 |
| `U/nodeWorkspace/nodeWorkspace.ts` | new | 40-60 |
| `U/advertisedFor.ts` | edit | 10-20 |
| `U/runScope.ts` / `U/utilityConversation.svelte.ts` | new / edit | 110-150 / -40..+30 |
| `M/toolAuthorize.ts` | edit | 4-8 |
| `F/folderUndo.ts`, `L/folderUndoRun.svelte.ts` | edit | 75-115 |

Tests:
- New:
  - `nodeWorkspaceAddress.test.ts`
  - `nodeCaps.test.ts`
  - `folderBackendNode.test.ts`
  - `nodeFolderBackendServer.test.ts`
  - `folderConsentNode.test.ts`
  - `folderUndoShared.test.ts`
  - `toolGateNodeFolder.test.ts`
  - `advertisedForNodeFolder.test.ts`
  - `runScope.test.ts`
  - `folderUndoBlockedNode.svelte.test.ts`
  - `folderJournalBootNode.test.ts`
- New test helper: `src/ts/storage/tests/realClockAuth.ts`, which exports `realClockAuth(fixture)` per R6. It is test-only and lives outside the shared fixture so other suites are untouched.
- Edited: `folderBackend.test.ts`, `folderApproval.test.ts`, `turnScopeSource.test.ts`.

No `en.ts` key.

## Invariants and compatibility

Design I6, I7, I8, I9, I10 and I13 apply. This plan adds:
- J1: every index write on a shared store is conditional on the version its link read.
- J2: no page resolves another page's pending entry younger than 10 min in server time.
- J3: Node scope keys never enter the consent file, and a stored scope binding is never honoured.
- J4: nothing is sent for a handle or a non-Node canon.
- J5: an unclassifiable write is `unknown`.
- J6: on a shared journal, `at`, ids and the boot `now` are server time, and a page with no server time (caps failed) runs no boot.

Compatibility:
- Nothing inspects or refuses a provider (MC-14640).
- Upstream data, `.bin` and `.rtb` are untouched (MC-175, MC-223, MC-350).

## Changed contracts and failure scenarios

| Contract | Failure scenario | Behaviour | Test |
|---|---|---|---|
| Security: scope | The server is unreachable, answers 404 or 500, sends a malformed `on`, or the page is sealed; or a stored `assistant:` binding exists | null, `no-folder` | W2-T16 |
| Security: address | A handle or a non-Node canon | A code, zero requests | W2-T1 |
| Security: P1 | The workspace denies a path | Refused or hidden | W2-T18 |
| Security: tier | A planted row; an "always" answer | The row is not read; the answer is denied with no row | W2-T5 |
| Durability: CAS | Concurrent appends | Both entries are kept; more than 5 conflicts fail the link | W2-T7 |
| Durability: grace | Resolution while a foreign write is in flight | The entry and blob are kept; after 10 min they resolve | W2-T8 |
| Durability: clock (WF7) | The resolver is 15 min fast; a writer is 15 min or 2 h slow; the sweeper is 2 h fast; caps failed | The live entry is skipped; stamps are server time; the fresh blob is kept; no boot runs | W2-T21 (a)-(d), W2-T24 |
| Run scope | Abort during resolution | No request, no toast, no apply | W2-T26 |

## Acceptance scenarios (W2a part)

- A1
- A4, page side
- A5
- A8, whatever the device clock skew
- A11
- A12
- A16, second sentence

Desktop and Android are unchanged (I8).

## Required tests

Every RR row is DESIGNED, NOT DEMONSTRATED. The pre-fix base is `origin/main` 00b360957.

Fixture rules (MC-329):
- **R1, shared store**: `createNodeHttpStore` over `startNodeServer` (`nodeServerFixture.ts:191`), the real `server.cjs`. Folders come from the fixture's `PUT /api/workspace/:id/switch`. Entries come from `journaledWrite`. Each page is a separate module graph (`vi.resetModules`).
- **R2, caps source**: each graph calls `setNodeCapsSourceForTests({url: baseUrl + '/api/caps', authHeader})` only when its `nodeStorage` instance exports it (F2). On 00b360957 the call is skipped, which is harmless because the base journal never fetches caps. The memo, and so the offset, belongs to one graph.
- **R3, clock phases**: `vi.useFakeTimers({toFake: ['Date']})` with `vi.setSystemTime` per phase, so fetch and timers stay real. A graph primes `nodeCaps()` inside its own phase, before its first journal action. The real clock is restored before any held write is released.
- **R4, folder driving**: the RR rows drive the folder through the desktop wire fake (`F/tests/folderUndoRig.ts`, `folderWire.ts`), which exists on the base. That fake installs an OS, so `folderPlatform()` is true on both base and fix. The rig answers `folder_writes_outstanding` with `false` explicitly, because the default reply `{}` reads as outstanding.
- **R5, server-time reference**: a GET of the fixture's `/api/caps` `now`, taken just before and just after the action under test, with an R6 token.
- **R6, real-clock tokens (finding 1)**: whenever `Date` is faked, every token sent to the fixture is signed on the real clock: the store's `authHeader`, the caps source's `authHeader`, the folder source's `authHeader` and the R5 read. `realClockAuth(fixture)` returns `() => fixture.signToken({iat: s, exp: s + 300})` with `s = Math.floor(vi.getRealSystemTime() / 1000)`. Reason: the server judges `exp` against its own clock (`S/server.cjs:909-923`), and the fixture's default `authHeader` reads the faked `Date` (`nodeServerFixture.ts:321-327`). Scope: the only rows that fake `Date` and talk to the fixture are W2-T21 (a)-(e). No other row fakes `Date` together with the fixture; a harness that fakes timers for another reason fakes them without `Date`, or does not reach the fixture. W2-T9 and W2-T28 are offline (memory store, fetch stub).
- **R7, non-vacuity**: every faked-`Date` phase first asserts a store `read` that succeeds. On the fix it also asserts `(await nodeCaps()).ok === true`, skipped where the setter is absent. A boot row also asserts that a planted old orphan blob is deleted in the same pass. A resolve row also asserts that an aged abandoned entry is resolved in the same pass.
- **R8, Node page route (finding 5)**: rows that use the default backend set `globalThis.__NODE__ = true` (as `nodeRunnerPage.test.ts:18` does), `setPageStorageMode({kind:'store2'})` (`src/ts/storage/pageStorageMode.ts:42`), and `setNodeFolderSourceForTests({origin: baseUrl, authHeader})` together with R2. They install no Tauri internals, so `transportKind()` answers `'other'`.
- **Planted time fields (the MC-329 exception for time only)**:
  - An aged entry is produced by `journaledWrite`, held and abandoned like a closed page. The test then rewrites only its `at` with a conditional store write.
  - An old orphan blob takes the bytes of a blob that `journaledWrite` produced, under the key `FOLDER_UNDO_BLOB_PREFIX + newEntryId(R5 now - 3 h, hex)` (`F/folderUndoPlan.ts:189-191`).

| Id | Scenario / assertion | Class | Pre-fix base and expected failure | File / fixture |
|---|---|---|---|---|
| W2-T1 | Factory by platform. Handle or non-Node canon: a code and zero fetches. Status map for reads and writes, including an unknown 409 code (read `io`, write `unknown`). `writesOutstanding()` is false. | NR | - | `folderBackendNode.test.ts`, fetch seam |
| W2-T2 | Node round trip of every route. `mode` on POSIX (CI-proven) and null on win32. `workspace-full`. Switch off gives `not-consented`. A refused root gives `folder-unsupported`. | NR | - | `nodeFolderBackendServer.test.ts`, R1 |
| W2-T3 | K1: tools and their order; grants are dropped beside folder tools; read-only gets none. | NR | - | `advertisedForNodeFolder.test.ts` |
| W2-T4 | `resolveNodeRunFolder` gives all four kinds and carries `policyWorkspaceId`. The desktop `resolveRunFolder` answers `unavailable` on Node. Imports work without `utilityConversation`. | NR | - | `runScope.test.ts`, R8 |
| W2-T5 | K2, K3, K6-K8: "once" and "this reply" offered; no "always"; an "always" answer is denied with no row; a planted row is not honoured and leaves no stale audit. Stubbed open tier reads and offers. Desktop is unchanged. | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T6 | The native codes equal the Rust arms; the grant-era slice is taken from the native list; `workspace-full` has its text and refused tag. | CG + NR | The edited pins pass before and after | `folderBackend.test.ts`, `folderApproval.test.ts` |
| W2-T7 | Lost update: A's index write is held after its read while B appends. Both entries and both blobs survive, across the 8 writers. Six conflicts fail the link with no dangling index. | RR (append and done) + NR | 00b360957: B's entry is lost | `folderUndoShared.test.ts`, R1, R2, R4 |
| W2-T8 | Row 1: A is held before its backend call; B resolves; A's entry and blob survive, and the root stays unresolved.<br>Row 2: an aged entry (planted `at` of -11 min) is resolved as `pre`. Real clock. | RR (row 1) + NR (row 2) | 00b360957, row 1: B removes A's entry and blob | same |
| W2-T9 | Desktop journal: unconditional, local clock, no grace, no caps fetch. | CG | Passes before and after | `folderUndoJournal.test.ts` + 1 row |
| W2-T10 | Undo of a Node write restores the pre-image; switch off gives `not-consented`. | NR | - | R1, R8 |
| W2-T11 | The switch goes off between two calls: the second gives `no-folder`. | NR | - | R1, R8 |
| W2-T16 | Seam: on gives the canon; off, sealed (also during the await), 404, 500, network, malformed `on` and a non-UUID scope give null; `epochs` is ignored; desktop is unchanged; the consent file bytes are unchanged; a stored `assistant:` binding is ignored. | NR + CG | - | `folderConsentNode.test.ts`, R8 |
| W2-T17 | C1, C2, C5-C7 resolve the Node canon; C8, C10 and C11 are unchanged on desktop. | NR + CG | - | gate and jsdom harnesses, R8 |
| W2-T18 | P1-P5 with a workspace; allowed without one; desktop judged by its own; an absent `policyWorkspaceId` means `workspaceId`. | NR + CG | - | `toolGateNodeFolder.test.ts` |
| W2-T19 | `folderUndoBlocked` is true during the assistant's run and false after it. | NR | - | `folderUndoBlockedNode.svelte.test.ts` |
| W2-T20 | Ceiling and audit `ws` are the scope key. | NR | - | gate harness |
| W2-T21 (a) | Resolver fast.<br>Phase real: A primes caps, appends a pending entry and is held before its backend call. C plants an aged abandoned entry (`at` -11 min) on the same root.<br>Phase +15 min (R6, R7): B primes caps (offset about -15 min) and its `journaledWrite` runs `resolveHeld`.<br>Restore the clock and release A. A's entry and blob are present, and the root is unresolved. C's aged entry was resolved `pre` in B's pass (non-vacuity). | RR; kills the local-clock grace | 00b360957: B resolves A's entry as `pre` (no grace) | `folderUndoShared.test.ts`, R1-R7 |
| W2-T21 (b) | Writer slow.<br>Phase -15 min (R6, R7): A primes caps and completes a `journaledWrite` and an undo mark. The entry's `at`, its `idTime(id)` and the mark's `at` are all within 2 s of R5. | NR; kills local `at` and local ids | 00b360957: red, every stamp trails R5 by 15 min (`F/folderUndo.ts:214`, `:565`, `:1141`) | same |
| W2-T21 (c) | Sweeper fast.<br>Phase real: A primes caps and writes its blob, held before its index write. An old orphan blob is planted (R5 time -3 h).<br>Phase +2 h (R6, R7): B primes caps (offset about -2 h) and runs `folderJournalAtBoot`.<br>Restore the clock and release A. The old orphan is deleted (non-vacuity), A's blob is present and A's entry names it. | RR; kills a local sweep/trim `now` | 00b360957: B's sweep reads the local `now` (+2 h), so A's 2 h-old-looking blob goes over `sweepMs` (`F/folderUndoPlan.ts:14`, `:580-589`) and is deleted | same |
| W2-T21 (d) | Writer slow, sweep.<br>Phase -2 h (R6, R7): A primes caps (offset about +2 h) and writes its blob, held. An old orphan is planted.<br>Phase real: B runs boot. The orphan is deleted and A's blob is kept. | RR; kills local ids | 00b360957: A's id time is 2 h old, so its blob is swept | same |
| W2-T21 (e) | Offset: phases +15 min and -2 h (R6). In each, `serverClockOffset` is within 2 s of `-900000` and `+7200000` respectively, checked against R5. | NR | - | `nodeCaps.test.ts`, R1, R2, R6 |
| W2-T22 | A's pending entry survives B's caps link and boot trim. | CG | Passes before and after (D2) | two graphs, real clock |
| W2-T24 | Boot gate: a Node page resolves a Node root; `runnerPage` and `isRunnerPage()` skip; desktop is unchanged.<br>New row (F3): a Node page whose caps answer `ok:false` (desktop false, `node` left at its default) does no boot work. A planted old orphan stays and no index write happens. | NR + CG | - | `folderJournalBootNode.test.ts`, R8 |
| W2-T26 | Assembly as in r2: attended sets, runner flags, `pure` rules, imports, booleans after the awaits, aborts. One `missing` toast and none for `off` or `unavailable`. With X and Y both on, the run of X gets X's scope and canon. | NR + CG | Existing run suites pass before and after | `runScope.test.ts`, `utilityFolderRun.svelte.test.ts`, run harness, R8 |
| W2-T28 | `nodeCaps`: one request; a failure is memoized as `ok:false`; offset sign and midpoint; a malformed `now` gives 0; the setter drops the memo. | NR | - | `nodeCaps.test.ts`, fetch stub |
| W2-T29 | Address round trips and refusals; `nodeTierOpen`; the N-2 `folderRootKey`. | NR | - | `nodeWorkspaceAddress.test.ts` |
| W2-T30 | `turnScopeSource`: `runScope.ts` assigns no loop field. | CG + NR | Passes before (the row skips while the file is absent) | edited guard |

Out of scope here: W2-T12..T15, T23, T25, T27, and the W1 and M rows.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| The factory always picks Tauri; a handle or non-Node canon is sent; 404 maps to `io`; a 5xx write gives a code; a 401 write gives `unknown`; an unknown write code gives a code; `writesOutstanding` is true | W2-T1 |
| `nodeCaps` fetches per call; a failure throws or is not memoized; the offset sign is flipped; the setter keeps a stale memo | W2-T28; sign also W2-T21 (e) |
| The seam ignores `sealed`; a failure gives the canon; a non-UUID scope is answered; `epochs` is judged; a Node entry is stored; a stored `assistant:` binding is honoured | W2-T16 |
| `folderConsentHolds` is bypassed; `boundTo` is desktop only | W2-T17 |
| Policy view mutants (absent read as null; the `assistant:` view; keyed on `workspaceId`) | W2-T18 |
| Advertisement mutants (workspace only; read-only; order; grants beside folder tools) | W2-T3 |
| The consent folder wins; `missing` is ignored; `policyWorkspaceId` is dropped | W2-T4 |
| Tier mutants (eligibility; K7 not skipped; K8 without the check; an inlined test) | W2-T5 |
| `workspace-full` in the native list; tagged `error` | W2-T6 |
| `ifVersion` dropped or bypassed by one writer; no retry; the retry skips the blob; the retry is unbounded | W2-T7 |
| Grace removed; the root marked resolved after a skip | W2-T8 row 1, W2-T21 (a) |
| Grace on the local clock (`Date.now() - entry.at`) | W2-T21 (a) |
| Local clock for `at` (entry or mark) | W2-T21 (b) |
| Local clock for entry ids | W2-T21 (b), (d) |
| Local clock for the boot `now` (the trim and the sweep share it, so the trim mutant is killed through the sweep) | W2-T21 (c) |
| The offset is shared across graphs, or primed before the phase (rig check) | W2-T21 (a), (c) |
| The boot gate's `node` default is `nodeFolderPage() && store2` without caps | W2-T24, caps-failed row |
| CAS, grace or offset applied without `conditionalWrites` | W2-T9 |
| Pending entries counted or evicted in `selectCaps` | W2-T22 |
| The boot gate is desktop only; `runnerPage` is ignored | W2-T24 |
| Assembly mutants (as in r2, plus the toast and the X/Y row) | W2-T26 |
| `folderUndoBlocked` without the assistant branch | W2-T19 |
| The audit `ws` holds the canon | W2-T20 |
| An uppercase UUID is accepted; a Node canon goes through `folderRootFold` | W2-T29 |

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

Linux only: the `mode` part of W2-T2 (CI-proven).

## Risks and trade-offs

| Risk | Mitigation / accepted |
|---|---|
| The run-scope move changes a tool set | W2-T26 and the existing run suites |
| CAS or the clock regresses desktop | Gated on `conditionalWrites`; W2-T9 |
| Moving the parsers regresses Tauri | Verbatim move plus re-exports; the existing `folderBackend.test.ts` is a CG |
| A faked `Date` touches other code in the store client (for example timing) | INFERRED to be harmless; R7's store read in every phase fails loudly if it is not |
| Production auth already refuses a page more than about 5 min slow or 55 min fast (`nodeStorage.ts:90-101`, `exp +300 s`; the server cap is 3600 s) | The clock rules are design defence for the skews the design names (g1-r2 production note). Accepted; no change. |
| One `fs/bound` per consent read | Accepted in the design |
| A caps failure disables the workspace for the page life, and now also its boot | Accepted (WF9); a reload fixes it |
| Name rules on a Node page; runner-page auth | INFERRED; W2-T2 checks names, S3b-2 checks runner auth |
| The reused toast copy | W2b ui-copy check |

## Premises

| Premise | Status |
|---|---|
| Server wire and `fs/bound` | REOPENED (`S/server.cjs:2665-2752`) |
| Token `exp` checked against the server clock: past refused, cap 3600 s | REOPENED (`S/server.cjs:909-923`) |
| The fixture's `authHeader` reads `Date.now()`; `signToken` takes arbitrary claims | REOPENED (`nodeServerFixture.ts:321-334`) |
| `vi.getRealSystemTime` exists in the installed vitest | REOPENED (`node_modules/vitest/dist/index.d.ts:288`) |
| The hash, remove-temp and check-root parsers are inline lambdas; helper locations | REOPENED (`F/folderBackend.ts:159-194`, `:362-398`, `:410-423`) |
| `__NODE__` and the page mode are settable in tests | REOPENED (`runnerPage.ts:73`, `nodeRunnerPage.test.ts:18`, `pageStorageMode.ts:38-45`) |
| Unknown write answers are `UNKNOWN` | REOPENED (`F/folderBackend.ts:323-336`) |
| The sweep judges id time; ids are base36 time | REOPENED (`F/folderUndoPlan.ts:188-199`, `:580-589`) |
| Pending entries are never evicted; grants are desktop only | REOPENED (`folderUndoPlan.ts:527-554`; `folderGrants.ts:94-96`) |
| Node `ifVersion` is atomic | REOPENED by Gate 1 r2 (`S/server.cjs:3009-3064`); not re-traced here |
| `consent/*` is absent from `.bin` | INHERITED FROM SIZING |
| `assistantId` is stable during a run | REOPENED (`U/utilityConversation.svelte.ts:548-559`) |

## Open items

No product questions.

Coordination:
- S3b-1b mirrors the retry shape for `applyDelta` and adapts `fileOperationsAvailable()` to the async check (D13).
- M2 imports `nodeCaps` and `NodeCaps` as in step 2 and reads `(await nodeCaps()).libraryProxy === true`. Its tests use `setNodeCapsSourceForTests`, with R6 tokens if they fake `Date`.

Artifacts: this file. `PLAN.md` and `PLAN-r2.md` are unchanged. `PLAN-r3.md` was seeded by copying `PLAN-r2.md` in scratch and then fully rewritten.
