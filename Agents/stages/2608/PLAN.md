STATUS: PLAN READY

## Summary

S3b-1b (#2608) build plan, checked against origin/main 70f0ba2b5 (W1b #2616, W2a #2617, W2b #2618/PR #2773 merged). It carries out the accepted stage design (`Agents/stages/2454/PLAN-S3b-S4a.md` S3b-1b, r4, Gate 1 r3 EDITORIAL) and does not redesign it. This plan only re-checks the design against merged code (C10). Findings:
- (i) Conditional grant writes were NOT absorbed by W2a. W2a's handoff (`Agents/stages/2617/STAGE_HANDOFF.md:17`) records R-7 as not absorbed.
- (5) The workspace switch-off take-back is ALREADY in W2b (`nodeWorkspace.ts:148-157`), so this stage adds no code there.
- (v) `fileOperationsAvailable()` is still a stub (`scheduleToolHost.ts:24-26`), and it is synchronous while `nodeWorkspaceAvailable()` is async. The schedule card therefore has to change too. The stage plan did not list that file.
- `readNodeWorkspaceEpoch` can be built on W2b's `nodeWorkspaceRequest` (`POST /fs/bound`), so `folderBackendNode.ts` does not change. toolAuthorize loads it with a dynamic import, which leaves the gate's static graph unchanged and never pulls in `platform.ts`.
- The N-1, N-2, N-5, N-7 and N-12 (R-1) rows all hold on merged code (see Premises), so there is no reason to go back to Gate 1 under the C10 rule.
- No product question is open. Copy choices go to the `ui-copy` skill.

## Requirements and scope

In scope:
- (i) `applyDelta` conditional writes.
- (ii) Epoch-stamped `assistant:*` file-change rows; the K7/K8 readers; the epoch read; the "always" stamp and the re-read after the save; the delete slot opened for `assistant:*`.
- (iii) The settings switch "Make file changes without asking" (MC-14697) and the card label "Always for this assistant".
- (iv) Grants-list status for `assistant:*` rows.
- (v) `fileOperationsAvailable()` wired to `nodeWorkspaceAvailable()`.
- en.ts keys, plus 7 locales by the translator (MC-058).

Out of scope:
- S3b-2: unattended gate, runner, `decideUnattended`, header/outbox.
- Any server change. R-1 is merged: `server/node/workspaceState.cjs:404-435`, `server.cjs:2737-2738`.
- `folderTier.ts` (eligibility stays as on desktop).
- W2b's switch-off hook (already done).
- MC-14693: unattended runs never delete. This stage adds no unattended path.
- MC-14640 / 2026-12-22 ruling: no provider check anywhere. Nothing here checks a provider.

## Approach and stages

### Step 1: conditional writes in `applyDelta` (`M/toolGrants.ts:366-411`)

1. Add a private `freshRead(store)` that returns `{grants: Grants|null, version: StoreVersion|null}` from one `store.read`. `freshGrants` (`:184-199`) becomes a wrapper over it, and its callers stay as they are.
2. In the `loaded` branch (`:376-391`), replace the single read+write with a loop of at most 5 attempts (`GRANT_WRITE_ATTEMPTS = 5`). Each attempt:
   - Re-checks `sealed` (return false).
   - Does a fresh read. `grants === null` follows the existing unwritable path at `:378-382`.
   - Clones the base, applies `delta` and picks the condition: `store.capabilities.conditionalWrites && version !== null ? {ifVersion: version} : 'unconditional'`.
   - Writes. On `StoreVersionConflictError` it retries, unless the condition was `'unconditional'` or this is the 5th attempt. Any other error, or the last conflict, rethrows into the existing catch (`:404-407`), which logs and returns false.
3. Precedents for this exact shape: `toolAudit.ts:506-523` (`writeGuarded`) and `folderUndo.ts:212-225`/`:250-254`. `StoreVersionConflictError` is imported statically from `src/ts/storage/store/errors`. That file has no imports, so the "model-level importer" constraint at `toolGrants.ts:44` still holds.
4. Every delta stays a pure function of the grants passed in, so re-applying it is safe. This is already true at `:427-554`.
5. `clearToolGrantsForRestore` (`:632`) stays `'unconditional'`: a full overwrite has no lost update.
6. Other stores are unchanged. Tauri/Android `tauriFilesStore.ts:182` reports `conditionalWrites:false`, so the condition is `'unconditional'` exactly as today. Node is `nodeHttpStore.ts:1272`.

### Step 2: row shape and lookup (`M/toolGrants.ts`)

- Static import of `parseNodeWorkspaceScope` from `U/nodeWorkspace/nodeWorkspaceAddress.ts`. It is a leaf module with no imports.
- `viewEntry(url, tool, entry, now)` (`:229-261`) gains `workspaceId`. All three call sites pass it: `:292`, `:321`, `:569`.
- Under `FOLDER_TIER_URL`, define `epochRow = deleteSlot || (tool === FOLDER_TIER_KEY && parseNodeWorkspaceScope(workspaceId) !== null)`. An epoch row:
  - uses `FOLDER_DELETE_ENTRY_KEYS` (`at, cap, exp, root, epoch`, `:37`),
  - needs `isFolderDeleteEpoch(entry.epoch)` (32 lower-case hex, `folderTier.ts:21-23`, the same shape as the server's `EPOCH_RE`, `workspaceState.cjs:25`),
  - and exposes `epoch` in the view.
  
  A desktop `folder-write` row keeps `FOLDER_TIER_ENTRY_KEYS`, so a stray `epoch` key still makes it stale. That is unchanged.
- `lookupFolderTierGrant` (`:307-328`): `epochHolds = !epochRow || (isFolderDeleteEpoch(epoch) && view.epoch === epoch)`, with `epochRow` computed from `(workspaceId, slot)` as above. If either side is missing or malformed, the answer is not `active` (the row reads `stale`).
- `addFolderTierGrant` (`:439-454`): for an `assistant:*` scope with slot `folder-write`, a missing or malformed `epoch` returns false and writes nothing. Otherwise it writes `{at, cap:'folder-write', exp:null, root, epoch}`. The desktop `folder-write` write and the delete write are unchanged.
- Update the header comment (`:18-24`) and the `ToolGrantRow.epoch` doc (`:217-218`): `epoch` is now also set on an `assistant:*` file-change row.
- `removeFolderTierGrant`, `removeWorkspaceToolGrants` and `revokeToolGrant` are unchanged.

### Step 3: epoch read (`U/nodeWorkspace/nodeWorkspace.ts`)

`readNodeWorkspaceEpochs(deps?)` makes exactly one `nodeWorkspaceRequest('POST', '/fs/bound', {}, deps)` (helper at `folderBackendNode.ts:79-93`). It returns `Record<uuid, hex>` or null. Null when:
- the request fails in transit, or the status is not 200;
- the body is not an object, `on` is not an array, or `epochs` is not a plain object.

The result keeps only the own `epochs` members whose key is listed in `on` and whose value is 32 lower-case hex.

`readNodeWorkspaceEpoch(assistantId, deps?)`:
- returns null without a request when `nodeWorkspaceScopeKey(assistantId) === null`;
- otherwise returns the id's hex from one fresh `readNodeWorkspaceEpochs` call, or null (switch off, id absent, failure, malformed answer);
- never rejects, and has no cache.

Server wire, confirmed: `bound()` returns `{on, epochs}` with epochs only for ids that have a valid epoch (`workspaceState.cjs:407-417`), and the route sends `{ok:true, ...}` (`server.cjs:2737-2738`). Tests use the existing fetch seam `setNodeFolderSourceForTests` (`folderBackendNode.ts:33`), which `sourceOf` honours for this request.

Import graph: `nodeWorkspace.ts` imports statically `src/lang`, `folderBackendNode` (which imports `pageStorageMode`, `tauriByteTransport`, `nodeWorkspaceAddress`, `folderWireParse`) and `nodeWorkspaceAddress`. It imports `assistantDeleteSteps` and `toolLoop` as types only. None of these imports `platform.ts`. toolAuthorize already loads `src/lang` and `tauriByteTransport` (through `folderDeleteSwitch.ts:2`). Even so, toolAuthorize loads this module only with `await import('../utility/nodeWorkspace/nodeWorkspace')`, and only inside the `assistant:*` branch. That keeps the gate's static graph byte-identical for desktop and for the window-less loaders (the `*NodeLoad` suites, which previously went red on `window is not defined`, eb193c182).

### Step 4: page API for the settings switch (`nodeWorkspace.ts`, same module)

`readFileChangesGrant(id): Promise<boolean>`:
1. Read the epoch fresh. Null gives false.
2. `root = folderRootKey(nodeWorkspaceCanon(id))`, through a dynamic import of `folderUndo` (`folderUndo.ts:398-403`, the N-2 pair hash).
3. Answer `lookupFolderTierGrant(scope, root, 'folder-write', epoch) === 'active'`.

`setFileChangesGrant(id, on): Promise<{ok:true, on:boolean|null} | {ok:false}>`:
- On:
  1. Refused when `!assistantAcceptsWork(id)`, as in `setSwitch` `:129-134`.
  2. Read the epoch fresh. Null gives `{ok:false}` with nothing written.
  3. `addFolderTierGrant(scope, root, 'folder-write', epoch)`. False gives `{ok:false}`.
  4. Re-read the epoch once. The same epoch gives `on:true`. A different epoch gives `on:false` (the row is dead). Null gives `on:null`: the UI keeps its last known state, and the row may still cover later calls (plan (iii), Gate 1 r3 E2).
- Off: `removeFolderTierGrant(scope)` (`toolGrants.ts:460-477`). This takes back both slots and the reply allowances, as plan (iii) says. True gives `{ok:true, on:false}`. False, or a throw, gives `{ok:false}`.

`toolGrants` is loaded dynamically, following the precedent at `:150`.

### Step 5: K7/K8, stamp and delete slot (`M/toolAuthorize.ts`)

1. Drop the static import of `nodeTierOpen` (`:29`). Import `parseNodeWorkspaceScope` from the same module.
2. After `tier` is set (`:727-733`), define `nodeScope = tier !== null && tier.grant === null && parseNodeWorkspaceScope(tier.ws) !== null`. Keep `let nodeEpoch: string | null = null`.
3. **Epoch read.** In the block at `:825-838`, after `readFolderChangeLimit()` (`:827`) and outside the `deleteTier` branch: if `nodeScope && !deleteTier`, then `nodeEpoch = await (dynamic import).readNodeWorkspaceEpoch(id)`. It is read once per call and never in eligibility (`folderTierEligible`/`folderDeleteEligible` at `:728-731` are untouched).
4. **K7** (`:841-843`):
   - not `nodeScope`: `lookupFolderTierGrant(tier.ws, rootKey, tier.slot, tierEpoch ?? undefined)`, exactly as today;
   - `nodeScope` with `deleteTier`: the same call, which opens the delete slot under the delete switch's `tierEpoch` (as on desktop);
   - `nodeScope` with the file slot: `nodeEpoch === null ? 'none' : lookupFolderTierGrant(tier.ws, rootKey, 'folder-write', nodeEpoch)`.
   
   A row of another epoch reads `stale` and is audited once by the existing `:853-860`. With a null epoch there is no lookup and no stale audit.
5. **K8** (`:986`): replace `nodeTierOpen(tier.ws)` with `(!nodeScope || deleteTier || nodeEpoch !== null)`. `offerRun` (`:995`) is untouched, so "this reply" still shows with no row (MC-14762). An unoffered "always" answer is already a denial (`:1075-1077`).
6. **Card flag.** In the `folderPlan?.ok` view (`:989-1002`), add `...(nodeScope ? { assistantFolder: true } : {})`. This is display only. Add `assistantFolder?: boolean` to both the `ToolApprovalRequest.view` type (`toolApproval.ts:23-47`) and `ToolApprovalView` (`alert.ts:62-97`). The view is spread through unchanged (`toolApproval.ts:142`).
7. **Always writer** (`:1122-1133`): stamp with `deleteTier ? (tierEpoch ?? undefined) : nodeScope ? (nodeEpoch ?? undefined) : undefined`. With `nodeEpoch` null, "always" was never offered, so this branch is unreachable. After a successful save, for `nodeScope && !deleteTier`, re-read the epoch once. If it is not equal to `nodeEpoch` (a different epoch or null), `answered = 'once'`, mirroring the delete re-read at `:1128-1132`. The existing `stopped()` and args checks follow (`:1134-1140`). The delete re-read stays as it is.
8. **Wording.** The `:842` comment changes to the epoch rule. The covered path `:861-899` is unchanged; on Node, the server's dequeue check covers an off that lands between check and use (N-6).

### Step 6: settings switch (`src/lib/Manager/ManagerAssistantNodeWorkspace.svelte`, W2b's section)

- A second `role="switch"` button below the workspace switch, built the same way as `:69-83`, reusing the parts `manager-switch`, `manager-switch-track` and `manager-switch-thumb`. Label: `nodeFileChangesSwitch`. Below it, a help line with a new part `manager-node-file-changes-help`.
- Shown inside `{#if available}`. Disabled when `!on || off`, so it is disabled whenever the workspace is off, read failed, the section is busy, or the detail is busy.
- State: `load()` reads `fileChanges = await readFileChangesGrant(id)` only when `on`. Toggling calls `setFileChangesGrant`:
  - `ok:false` shows `nodeFileChangesFailed` in the existing alert (`manager-alert`);
  - `on:null` keeps the previous value;
  - after either, `load()` runs again.
- Turning the workspace off already reloads, and the switch then shows off and disabled. The row is gone through W2b's take-back, and is dead by its epoch anyway.
- Theme parts: one new part name, so `src/ts/themePack/areaParts.ts` `MANAGER_PART_NAMES` (`:148-175`) gains `'manager-node-file-changes-help'` in sorted position, and `managerParts.test.ts:73-84` must pass. It is a text paragraph, so it is not added to `MANAGER_REACH` (`registries/manager.ts:13-25`). It falls into `MANAGER_SAFE` automatically.
- No change to `ManagerAssistantDetail.svelte`: the section is already mounted at `:269`.

### Step 7: card label (`src/lib/Others/ToolApprovalPrompt.svelte:51-58`)

- When `view.runClass === 'folder-write'`, not a grant card, and `view.assistantFolder === true`: `alwaysLabel` becomes `toolApprovalAllowAlwaysAssistantChanges` and `changesNote` becomes `toolApprovalAssistantChangesNote(limit)`.
- The delete wording stays the desktop wording.

### Step 8: grants list (`src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte`)

- `refresh()` (`:59-75`): when any tier row's workspace parses as `assistant:*`, call `readNodeWorkspaceEpochs()` once through a dynamic import and keep the result in `nodeEpochs`.
- `tierNoLongerApplies` (`:40-43`) adds: an `assistant:*` `folder-write` row whose `row.epoch` is undefined or differs from `nodeEpochs?.[uuid]` (a failed read counts as differing). Such a row shows "No longer applies" with Revoke and is never shown as active.
- The root comparison already works for Node scopes: `getFolderConsent` answers from `fs/bound` (W2a).
- Group name (`:54`): for an `assistant:*` id, use `findAssistant(uuid)` and show `toolGrants.assistantFolderName(name)`, or `toolGrants.unknownAssistant` when the assistant is gone. Tier rows of such a group show `toolGrants.assistantFolderScope` instead of `folderScope` (`:222`).
- `viewEntry` stays argument-free on the epoch (plan (iv), R-6). The live comparison sits beside the existing delete-epoch comparison at `:42`.

### Step 9: `fileOperationsAvailable` (`Sch/scheduleToolHost.ts:23-26`; `src/lib/Utility/ScheduleRunCard.svelte:86,115,141,289`)

- `fileOperationsAvailable()` becomes `async` and returns `nodeWorkspaceAvailable()` through a dynamic import of `folderBackendNode` (no static value import, as the header at `:4-5` requires). It never rejects; on failure it returns false.
- The card:
  - `let filesHost = $state(false)`, set from `fileOperationsAvailable()` in the first `$effect` beside `hostAnswer` (`:86`, `:105-109`, with the same `current` guard);
  - replace the three sync calls at `:115`, `:141` and `:289` with `filesHost`.
- This stays dark until S4b, because `scheduleToolHost()` is false while `nodeCommandsOpen()` is closed. S3b-2 is not touched.

### en.ts keys (copy proposals, to be refined with the `ui-copy` skill; translator adds 7 locales; `localeParity` must pass)

Top level:
- `toolApprovalAllowAlwaysAssistantChanges`: "Always for this assistant" (MC-14697 wording)
- `toolApprovalAssistantChangesNote(limit)`: "Allowed changes run without asking, up to ${limit} per reply, and each can be undone from the steps. Runnable files, instruction files and changes without an Undo copy still ask. \"Always\" lasts until you turn it off in this assistant's settings or turn off its workspace folder."

`utility.manager`:
- `nodeFileChangesSwitch`: "Make file changes without asking" (MC-14697)
- `nodeFileChangesHelp`: "Lets this assistant create, change and move files in its workspace folder without asking, up to the per-reply limit in Settings. Changes without an Undo copy, runnable files and instruction files still ask. Turning this off also ends saved approvals for deletes. Turning the workspace folder off ends this setting."
- `nodeFileChangesFailed`: "Couldn't change this setting. Try again."

`utility.toolGrants`:
- `assistantFolderName(name)`: "${name}: workspace folder"
- `unknownAssistant`: "Unknown assistant"
- `assistantFolderScope`: "Ends when this assistant's workspace folder is turned off"

### Coder dispatches (sequential, one writer per checkout; files disjoint)

- **D1, core (Opus, critical contract):**
  - `M/toolGrants.ts`, `M/toolAuthorize.ts`, `M/toolApproval.ts`, `src/ts/alert.ts`
  - `U/nodeWorkspace/nodeWorkspace.ts`; `U/nodeWorkspace/nodeWorkspaceAddress.ts` (remove `nodeTierOpen` and its doc, which have no other users)
  - tests: T3b-7a..e, 8, 8b, 20, 31, 32; edits to `toolGateNodeFolder.test.ts` and `nodeWorkspaceAddress.test.ts`
- **D2, UI** (after D1 is green):
  - `ManagerAssistantNodeWorkspace.svelte`, `ToolApprovalPrompt.svelte`, `WorkspaceToolGrants.svelte`, `Sch/scheduleToolHost.ts`, `ScheduleRunCard.svelte`
  - `src/ts/themePack/areaParts.ts`, `src/lang/en.ts`
  - tests: T3b-16, 19, 33, 34, 35 and the card/test mock updates
- **Translator:** 7 locales.

## Expected files

Production:
- `src/ts/process/mcp/toolGrants.ts`, `toolAuthorize.ts`, `toolApproval.ts`
- `src/ts/alert.ts`
- `src/ts/process/utility/nodeWorkspace/nodeWorkspace.ts`, `nodeWorkspaceAddress.ts`
- `src/ts/process/utility/schedules/scheduleToolHost.ts`
- `src/lib/Manager/ManagerAssistantNodeWorkspace.svelte`
- `src/lib/Others/ToolApprovalPrompt.svelte`
- `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte`
- `src/lib/Utility/ScheduleRunCard.svelte`
- `src/ts/themePack/areaParts.ts`
- `src/lang/en.ts` + 7 locales

Not changed: `folderTier.ts`, `folderBackendNode.ts`, `ManagerAssistantDetail.svelte`, the server files.

Tests:
- new: `src/ts/process/mcp/tests/toolGrantsNodeEpoch.test.ts`, `toolGrantsConditional.test.ts`, `toolGateNodeTier.test.ts`; `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceEpoch.test.ts`
- edited: `toolGateNodeFolder.test.ts` (W2-T5 rows restated), `nodeWorkspaceAddress.test.ts`, `ManagerAssistantNodeWorkspace.svelte.test.ts`, `WorkspaceToolGrants*.svelte.test.ts`, `ScheduleRunCard.svelte.test.ts`, `ScheduledRunsSection.svelte.test.ts` (the mock turns async), `scheduleToolHost.test.ts`, the ToolApprovalPrompt test

## Invariants and compatibility

Changed critical contracts: the persisted format of `consent/workspace-tool-grants.json` (v2, version unchanged), grants write durability, and security enforcement at K7/K8.

1. An `assistant:*` file-change row is honoured only when its `epoch` equals the epoch read fresh in this call. A null epoch is never honoured (stage invariant 5, MC-14243).
2. Eligibility is unchanged and synchronous. "This reply" is offered with no row.
3. The delete row of every scope carries only the delete switch's epoch.
4. A restore clears grants unconditionally (`:632`), turns every switch off and drops its epoch (`restore-clear`, N-11), and turns the delete switch off. No earlier row matches after any later turn-on (stage invariant 4).
5. Format compatibility, read from the validator:
   - an older build's `viewEntry` uses `FOLDER_TIER_ENTRY_KEYS` for `folder-write` (`:35`, `:244`), so the `epoch` key makes the row stale;
   - `decodeGrants` keeps entries as parsed (`:112-115`) and `cloneGrants` copies them (`:133`), so an older build's rewrite keeps the row byte-for-byte.
   
   No migration (MC-350). The Android MVP never writes `assistant:*` rows. Grants are not in `.bin`/`.rtb` (`:9-12`), so MC-175/MC-223/MC-774 are untouched.
6. Desktop rows, desktop writes and the Tauri store path are byte-identical in behaviour.
7. No provider check. No unattended path. No delete for unattended runs.

Failure scenarios the contract rules out:
- (F1) a lost revoke between two Node pages;
- (F2) a row from before a restore or an off/on honoured again;
- (F3) a row stamped from a cached or failed epoch read;
- (F4) a desktop row with a stray `epoch` becoming active;
- (F5) an older build dropping the epoch on rewrite.

## Acceptance scenarios

A14, A15, A16 and A20 as in the stage plan (`PLAN-S3b-S4a.md:180`), plus:
- A21: the gate's static import graph is unchanged. The `*NodeLoad` suites stay green.
- A22: the theme census matches.
- A23: the schedule card shows "File operations" only when the workspace is available.

## Required tests

Base for every RR row: origin/main 70f0ba2b5. Every RR/NR row is DESIGNED, NOT DEMONSTRATED. RR rows must be run red on a scratch tree of the base before the fix. Fixtures come from the real producers (MC-329): rows from the real `addFolderTierGrant`; wire answers in the server's `bound()` shape; two-page rows over `startNodeServer` with the real `createNodeHttpStore`, following the `folderUndoShared.test.ts:86-130` `newPage()` pattern. Create the store inside each page's module graph so `instanceof StoreVersionConflictError` holds.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T3b-8 | Lost revoke: page A's add reads, B's revoke reads and writes, A writes. B's row stays revoked and A's row is present | RR | 70f0ba2b5: `applyDelta` writes `'unconditional'` (`toolGrants.ts:387`); A's write brings back the revoked row; `lookupToolGrant` answers `active`; assertion fails | `nodeServerFixture`, two graphs, a gate wrapping A's `store.write` |
| T3b-8c | One forced conflict: the write succeeds on attempt 2. Persistent conflict: exactly 5 writes, then false. An I/O error: 1 write, then false | RR (first row) + NR | base: the first conflict propagates, so the result is false; assertion fails | fake store with `conditionalWrites:true` that throws the real `StoreVersionConflictError` |
| T3b-8b | A store without `conditionalWrites` passes `'unconditional'`; the restore clear stays unconditional on a Node-capable store; existing grant suites green | CG (passes before and after) | n/a | spy store; existing suites |
| T3b-7a | `assistant:*` file row: current epoch `active`; other epoch `stale`; a row or caller epoch that is missing, uppercase or 31-hex is not `active`. A desktop `folder-write` row with a stray `epoch` stays `stale`; desktop rows unchanged. `addFolderTierGrant` for an `assistant:*` file slot without an epoch returns false and writes nothing | RR (current-epoch row: base reads `stale` on the unknown key) + NR + CG (desktop rows) | base: `viewEntry` rejects the `epoch` key, so `stale` is returned where `active` is expected | real writer |
| T3b-7b | Restore with the state file present, then absent; off/on: no earlier-stamped row is `active` after a later turn-on | NR (security) | n/a | W1b routes over `nodeServerFixture` |
| T3b-7c | A writer answered before a restore and landing after it: dead after re-enable | NR (security) | n/a | two graphs, gated write |
| T3b-7d | A failed `fs/bound` read writes nothing (switch and card). A writer that held E1 at load stamps the E2 read at the click | NR (security) | n/a | fetch seam |
| T3b-7e | A strict-key reader (base `viewEntry` semantics) reads an epoch row `stale` and keeps it unchanged across a rewrite for another grant | CG | n/a | row from the real writer, re-encoded |
| T3b-31 | `readNodeWorkspaceEpoch` parser: hex for an on id; null for an off id, an id missing from `on`, a non-200 answer, a transit failure, `epochs` as an array, a non-hex or uppercase value, a non-uuid id (no request); exactly one request per call; `readNodeWorkspaceEpochs` returns a map | NR | n/a | `setNodeFolderSourceForTests` with server-shaped bodies |
| T3b-20 | `authorizeToolCall` on an `assistant:*` folder:<br>(1) file write, workspace on, no row: `offerRun` offered, and "run" covers the next call.<br>(2) `offerAlways` true only with a non-null epoch; with the read failing or the switch off, false; "run" still offered; an "always" answer is denied and writes no row.<br>(3) Seam gives E1 at the call and E2 after: the row is stamped E1, the audit says `once`, and the next call does not honour it.<br>(4) A row with the current epoch covers (`via` `grant`); another epoch is stale, audited once, and asks; a null epoch means no lookup and no stale audit.<br>(5) Delete with the switch on offers "run" and "always", and the row carries the switch epoch; switch off gives the base card.<br>(6) Desktop unchanged | RR (2 positive, 4 positive, 5 always) + NR + CG (1, 6) | base: K8 `nodeTierOpen` keeps `offerAlways` false and K7 skips the lookup, so (2), (4) and (5) assertions fail | existing `toolGateNodeFolder.test.ts` rig + fetch seam; rows from the real writer |
| T3b-32 | Restate the W2-T5 rows (`toolGateNodeFolder.test.ts:108-160`, `:233-256`): "no always" becomes "no always without an epoch"; the planted row copied from `ws1` (no epoch) is still not honoured; the not-a-uuid CG rows stay | CG (pass before and after) | n/a | existing |
| T3b-16 | Settings switch: hidden when unavailable, disabled with the workspace off; on writes the row (root `sha256(JSON(['node-workspace',uuid]))`, the fresh epoch) and re-reads; a different epoch shows off; a null re-read keeps the last state; off removes both slots; a failed write shows the alert. "Always for this assistant" writes the same row. The workspace switch off takes back both slots (existing W2b row, re-run) | NR | n/a | jsdom component, fetch seam, in-memory appStore mock |
| T3b-19 | List: a dead `assistant:*` row (another epoch, missing epoch, read failed) shows "No longer applies" with Revoke; a live row shows neither "stale" nor "No longer applies"; the assistant name groups the rows | RR (live-row half: base shows "stale") + NR | base: `status` is `stale`, so `tool-grants-stale` renders | jsdom, real writer rows |
| T3b-33 | Card: an `assistantFolder` folder-write card labels "always" with the new key and shows the new note; desktop and grant cards unchanged | NR + CG | n/a | jsdom prompt |
| T3b-34 | `fileOperationsAvailable()`: true only when `nodeWorkspaceAvailable()` is true (Node page, store2, caps workspace); false on failure; the card shows "File operations" only when it is true | NR | n/a | `scheduleToolHost.test.ts`, card test |
| T3b-35 | Census and parity: `managerParts.test.ts`, `localeParity` | CG | n/a | existing |

Neighbour suites to run (targeted, plus `pnpm check`):
- `src/ts/process/mcp/tests/` (all toolGrants*, toolGate*, toolAuthorize*, approveHook*, serverChatGrants, scriptConsentBoundary, irisLifecycleNodeLoad)
- `src/ts/process/mcp/folder/tests/` (folderDeleteSwitchRace, folderConsent, folderBackendNode, folderUndoShared)
- `src/ts/process/utility/nodeWorkspace/tests/`
- `src/ts/process/utility/tests/` (advertisedForAppData: no `appData:` literal may be introduced; turnScopeSource: `state.grants =` assignments stay only in `toolGrants.ts`)
- `utilityConversationNodeLoad`, `utilityConversationSpeechNodeLoad`, `usageCallSites`
- `src/ts/drive/tests/` (restoreClears, binImportConsentPage, deviceConsentClear)
- `src/ts/bootstrap.folderGrants`
- `src/lib/Manager/`, `src/lib/Setting/Pages/Advanced/`, `src/lib/Setting/Pages/ScheduledRunsSection`, `src/lib/Utility/ScheduleRunCard`, `src/lib/Others/` (prompt)
- `src/ts/process/utility/schedules/tests/scheduleToolHost`
- `src/ts/themePack/managerParts`, `src/lang/`

None of these is sanitized markup, so MC-239 jsdom/identity-sanitizer evidence does not apply. The component tests use jsdom as their neighbours do.

## Mutants to kill (scratch copies only, never in-tree)

| Mutant | Must fail |
|---|---|
| `ifVersion` dropped (always `'unconditional'`) | T3b-8, T3b-8c |
| No retry on conflict; no cap on retries (loop forever / 6+ attempts); non-conflict error retried | T3b-8c (each row) |
| Conditional write on an incapable store; restore clear made conditional | T3b-8b |
| `epochRow` ignores `assistant:*` (no epoch compare) | T3b-7a, T3b-20 (4) |
| `viewEntry` accepts `epoch` on a desktop `folder-write` row | T3b-7a (CG row) |
| Epoch shape check loosened (uppercase or any length) | T3b-7a, T3b-31 |
| `addFolderTierGrant` writes an `assistant:*` file row without an epoch | T3b-7a, T3b-16 |
| Parser ignores `on`, or reads `epochs` when it is an array | T3b-31 |
| Epoch cached per page or per id; read at answer time instead of at the call | T3b-7d, T3b-20 (3) |
| `restore-clear` keeps epochs; epoch kept across off/on (server-side, in a scratch copy of `workspaceState.cjs`) | T3b-7b |
| Epoch read moved into eligibility (no "this reply" without a row) | T3b-20 (1) |
| K8 without `nodeEpoch !== null` | T3b-20 (2) |
| Re-read after the save removed, or null treated as equal | T3b-20 (3) |
| K7 calls the lookup with a null epoch (a stale audit appears) | T3b-20 (4) |
| K7/K8 keep the delete slot closed for `assistant:*` | T3b-20 (5) |
| Delete row stamped with the workspace epoch | T3b-20 (5) |
| Switch writes without the epoch or under the virtual workspace id; switch enabled with the workspace off; off removes nothing | T3b-16 |
| List: dead row not marked; live row marked dead | T3b-19 |
| `assistantFolder` flag not set, or the label ignores it | T3b-33 |
| `fileOperationsAvailable` returns true unconditionally, or ignores caps | T3b-34 |

## Risks and trade-offs

- One extra `fs/bound` call per `assistant:*` file-change call, plus one after an "always" save. This is the delete tier's existing cost.
- The settings switch off takes back the delete row too (`removeFolderTierGrant`, as plan (iii) says); the help copy says so. The safer direction is chosen: the assistant cannot keep deleting without asking after the person turns off file changes.
- With a failed re-read after "on", the switch shows its previous state although the row may cover later calls. This is accepted by Gate 1 r3 E2 (the desktop delete-row precedent).
- Making `fileOperationsAvailable` async touches S3b-1a's card and two test mocks (`ScheduledRunsSection.svelte.test.ts:64`, `ScheduleRunCard.svelte.test.ts:20-24`, `:448`, `:473`: `mockReturnValue` becomes `mockResolvedValue`).
- `toolGateNodeFolder.test.ts` W2-T5 "(RR)" titles become stale: they were W2a's reproducers. They are restated as CG (T3b-32), not deleted.
- W2b's known limitations are unchanged (`Agents/stages/2618/STAGE_HANDOFF.md:23-24`).

## Premises

- N-1 scope/canon helpers: REOPENED, `nodeWorkspaceAddress.ts:20-37`.
- N-2 root key pair hash: REOPENED, `folderUndo.ts:398-403`; binding root `folderGate.ts:311`.
- N-5 `nodeWorkspaceAvailable`: REOPENED, `folderBackendNode.ts:44-54`, async.
- N-7 K7/K8 single predicate: REOPENED, `toolAuthorize.ts:29`, `:843`, `:986`; `nodeTierOpen` has no other production users.
- N-12/R-1 epochs on `fs/bound`: REOPENED, `workspaceState.cjs:25`, `:404-435`; `server.cjs:2737-2738`.
- R-7 not absorbed: REOPENED, `Agents/stages/2617/STAGE_HANDOFF.md:17`; `toolGrants.ts:387` still unconditional.
- R-8 switch-off take-back present: REOPENED, `nodeWorkspace.ts:148-157`.
- Older builds read stale and keep the row: REOPENED, `toolGrants.ts:32-37`, `:108-116`, `:133`, `:238-250`.
- Store contract (`version`, `conditionalWrites`, conflict error): REOPENED, `contract.ts:28-62`, `errors.ts:74-79`, `nodeHttpStore.ts:1272`, `tauriFilesStore.ts:182`.
- `platform.ts` import trap: REOPENED, eb193c182 message; imports of `nodeWorkspace.ts`/`folderBackendNode.ts` read.
- MANAGER census: REOPENED, `areaParts.ts:148-175`, `managerParts.test.ts:73-84`, `registries/manager.ts:13-29`.
- A10 reasoning, P1-P7, N-3, N-4, N-6, N-8..N-11, N-13, N-14: INHERITED FROM SIZING / stage plan, not decision-critical here beyond the above.
- MC-14697, MC-14761, MC-14762, MC-14766, MC-14693 read in `Agents/Maintainer-Context.md:58911-58940`, `:59022-59057`. MC-14640 is not opened: the brief states its content (no provider refusal), and this plan adds no check.

## Open items

- No product question. Copy for the eight keys is a proposal for the `ui-copy` skill. "Always for this assistant" is kept verbatim from MC-14697; a longer "Always allow file changes for this assistant" would match its sibling labels if the copy pass prefers it.
- Decisions proposed: none. No MC entry is needed.
- `Agents/mc/nodes3b4a-design.md:69` stale line (inherited from the stage plan's Open items): owner lane A.
- Artifacts: this file only, `C:\Users\yor42\AppData\Local\Temp\nodes3b1b\PLAN.md`. No repository writes. No commands beyond read-only git/grep/sed.
