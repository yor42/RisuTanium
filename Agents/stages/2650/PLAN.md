STATUS: PLAN READY (design 2)

# #2650 remembered read permissions, their list, and the former #2832 (design 2, after grilling)

Base d1de8a63f, read 2026-12-26. Nothing was run: every test below is DESIGNED, NOT DEMONSTRATED.

## Summary
- A new device-local file `consent/appdata-read-grants.json` holds (assistant, character, reads epoch, time). An entry counts only for an assistant whose record is on and carries that very epoch. So no import, sync or merge can create a permission. (An import or a `.rtb` restore clears them; a sync pull keeps them.)
- Every app-data and Iris tool call of a run reads the file fresh before it decides. A removal here or on another page of the same Node server ends the remembered permission from the next call on. Private cards still ask every reply.
- "Always allow" is a fifth button, left out for a character the app knows is private (MC-16793). A failed save gives this reply only, with a toast.
- Every write of the switch, an assistant delete, a `.bin` import and a `.rtb` restore clear entries.
- Former #2832: the peer's assistants are compared with the acknowledged base as soon as the peer's tree is read, before any wait, question or park. One extra read covers an "off" that arrives while the page already waits. This is in proportion; reasons in stage 3.
- Two corrections to the sizing: 0.1.3 has no "Read app data" switch at all, and a parked page already stops replies, so the window that really lets reads through is the wait for a running reply.
- No open product question. 8 new `en.ts` keys and 1 reworded one.

## Requirements and scope
| Req | Source |
|---|---|
| Fifth button "Always allow", this assistant and character, every conversation | MC-16790 |
| List under the assistant's "Read app data" switch, each entry removable | MC-16791 |
| Turning reading off deletes the entries; on again asks anew | MC-16792 |
| No "Always allow" for a character that is loaded and marked private | MC-16793 |
| A removal counts from a running reply's next call, and live "this reply" permissions end with it | MC-14243 |
| Private cards ask every reply | MC-14364, MC-14367, MC-15056 |
| Entry bound to the reads epoch; a non-string epoch reads nothing | MC-15870, MC-15871 |
| Iris toggle off ends the built-in's permissions | MC-15059 |
| Restore clears, and stops when it cannot clear | MC-3415 |
| Newer or unreadable file kept, never honoured | MC-350 |
| A peer's "off" counts here while it still waits | #2650 text merged from #2832; lifts scope cut MC-15872 |

Out of scope: #2461, scheduled runs reading app data, tool grants, `.bin`/`.rtb` contents, #3006.

## Approach and stages
One PR, three stages in this order.

### Stage 1: the store and its clears
New `src/ts/process/mcp/appdata/appDataReadGrants.ts`, modelled on `scriptApprovals.ts` (fresh read each time, no memo, states `absent/ok/newer/corrupt`), plus the conditional write loop of `toolGrants.ts:applyDelta`. It imports only types statically; the byte store, alert, language and audit load on demand, so `assistantStore.ts` stays Node-safe. Not shared with `toolGrants.ts`: that file is keyed by workspace, URL and tool, with classes, expiry and an in-memory fallback for an unreadable file, and a generic base would cost more than about 200 lines of new code.

Format: `{"v":1,"assistants":{[assistantId]:{[chaId]:{"at":ms,"epoch":string}}}}`
- `v` an integer above 1 is `newer`; not JSON, no valid `v`, or a level that is not an object is `corrupt`. Neither is honoured, and neither is overwritten except by the restore or import clear (as `scriptApprovals.ts:clearScriptApprovalsForRestore`).
- An entry with a missing or malformed field or an unknown key is not honoured, and is kept on a rewrite. Unknown top-level keys are kept. Maps have no prototype.
- Bounds: one entry per assistant and character, written only by a tap. No cap.

Functions:
- `readGrantsOf(assistantId, epoch)` gives `{ state: 'ok' | 'unreadable', entries: Map<chaId, at> }`. It first waits for writes already queued on this page, then reads. A sealed store, a newer or corrupt file and a failed read all give `unreadable` with no entries.
- `addReadGrant(assistantId, chaId, epoch): Promise<boolean>`. An existing entry of the same epoch writes nothing and answers true.
- `removeReadGrant(assistantId, chaId): Promise<boolean>`. First, at once and whatever the write's outcome, it calls `endCharacterGrants` (stage 2); then it removes the entry. An absent entry writes nothing and answers true.
- `forgetAssistantReadGrants(assistantId): Promise<boolean>`, never rejects.
- `clearReadGrantsForRestore(options?)` with the `ToolGrantsClear`/`KeptSealedClear` types.

Writes: one chain per page; each step reads fresh and writes with `ifVersion` where `capabilities.conditionalWrites` (Node) or unconditionally (Tauri, one page); a `StoreVersionConflictError` re-reads and re-applies, at most 5 times.

Clearing:
- **Switch and delete.** `assistantStore.ts:setAssistantReadsAppData` calls `forgetAssistantReadGrants(id)` without waiting, on both off and on: each write mints a new epoch, so every older entry is worthless, and "on" also removes what an old build left. `removeAssistantRecord` does the same. The Iris toggle goes through the setter already (`builtinIrisReconcile.ts:irisToggled`). A failed removal leaves entries the epoch has already ended; no notice.
- **Click in flight.** An add queued before the off runs first, then the removal deletes it. After the off, `stillAllowed` is false and nothing is added.
- **`.bin` import.** The import keeps this page's assistants with their epochs (`importTree.ts`, the block that sets `database.utilityAssistants`), so the clear is needed. Add a sixth store `read-permissions` at the end of `deviceConsentClear.ts:DEFAULT_IMPORT_CLEARS` and in `nameOf`. The existing seal table then applies unchanged.
- **`.rtb` restore, page and boot.** New step `clearReadGrants` right after `clearScriptApprovals` in `rtbRestoreInstall.ts:installRtbRestore` and in `rtbBootRestore.ts` (`beforeFirstWrite`), with its own seal, release and stop cause `read-grants-unwritable`. Last, so every existing failure text stays true.
- **Seal order.** The clear seals synchronously before its first wait. From then on reads give nothing, new adds are refused, and an add already queued runs before the clear or finds the seal.

### Stage 2: button, run and list
**Run (`appDataRun.ts`).** `RunRecord` gains `remembered: Set<string>` and `rememberable: boolean`. New `refreshReadGrants(loop): Promise<boolean>`: for a run with a `grantKey` it fills both from `readGrantsOf`, then returns `stillAllowed(loop)`, because the switch may have changed during the read. `scopeOf` stays synchronous and adds `remembered`.
- Awaited after the present `stillAllowed` check in `appDataClient.ts:handle` and in `irisclient.ts:callOnAppData`. The second is needed because `appDataOwner.ts:deletableLookup` decides through `scopeOf` too.
- Cost: one small read per tool call.

**What a removal in the list ends (MC-14243).** `appDataSessionGrants.ts` gains `endCharacterGrants(assistantId, chaId)`: it takes the character out of every conversation permission of that assistant on this page and raises a count for the pair.
- "Yes" (this reply): `once` becomes a map from character to the count at the time of the yes, and an entry counts only while the count is unchanged. So a yes in another running reply of this assistant ends too.
- Opened target: the model can move its target with `app_open_character`. `targetChaIdsOf` counts a current target that is not the run's initial target only while `once`, a remembered entry or a conversation permission still admits it. Today the target admits itself. Module reads (`appDataModules.ts`) and the Iris tools follow, because they decide through the same two functions.
- The initial target (the open character) stays readable without any permission, as "Read app data" says.
- On another page of the server: the remembered entry, and a target opened only through it, end at that page's next call. A "conversation" or "this reply" permission given separately there stays, because it lives in that page's memory only.

This is in proportion: one count and one condition, no new channel. It makes `scopeOf` depend on permissions that still stand.

**Click to saved entry.**
1. `admitGiven` puts `rememberable: true` on a `character` question when the file was readable at this call and the listed slot is not marked `license: 'private'` (MC-16793). A stub that is not loaded carries no licence, so the button can appear there.
2. `appDataAsker.ts` passes `always: { label }` when conversation is offered and the question is `character` and `rememberable`. The answer `'always'` counts only when it was offered, in the asker and again in `ask`.
3. `ask` checks abort and `stillAllowed` as today, then awaits `rememberReadGrant(loop, chaId)`, which calls `addReadGrant` under the run's `grantKey`.
4. Saved: the character joins `remembered`, and `grantOnce` is not called. This matters: with `once`, a removal would not stop the reply that asked.
5. After the save, abort and `stillAllowed` are checked again before anything is read.
6. Not saved: `grantOnce`, audit `once`, and a toast, shown only when the check in step 5 passed. MC-7195 settles the same for tool approvals.

**A character that becomes private later.** Its entry stays, is listed and still answers the first question. `appDataAdmit.ts:loadAdmitted` checks the licence at every read, so the private question comes in every reply and search skips the character. Nothing special is needed.

**Dialog.** `alert.ts:alertConfirm` gains `always?: { label }` beside `wider`, stored as `alwaysLabel`, answer `'always'`. `AlertComp.svelte` draws No, Stop reply, Allow for this conversation, Always allow, Yes; `data-count` becomes 5. `pattern-dialog.css` extends the count-4 rule (Yes on its own full row) to 5. Enter still answers `yes` (`hotkey.ts`) and Back `no`; neither is touched.

**List.** New `src/lib/Manager/ManagerAssistantReadGrants.svelte`, one line in `ManagerAssistantDetail.svelte` under the switch's help text, shown while `readsAppData` is on and `readsEpoch` is a string. Props: `assistantId`, `readsEpoch`, `disabled`.
| State | Shown |
|---|---|
| Loading | heading with `aria-busy`, no text |
| Rows | character name in `<bdi>`, "Allowed {date}", Remove (`min-h-11 min-w-11`, screen-reader name with the character) |
| Character not in the database | "Unknown character", still removable; a trashed one shows its name |
| Empty | one line |
| Unreadable (newer, damaged, or a read that failed just now) | one neutral line, no Remove |
| Remove failed | the row stays, `role="alert"` line, focus stays on the button |
- After a removal, focus goes to the Remove at the same place, else the previous one, else the heading (`tabindex="-1"`).
- It reads on mount, when the epoch changes and after each removal. Entries of another epoch are not shown, because they do not count.

**Strings** (the translator role writes the other 7 locales in this PR):
| Key | English |
|---|---|
| `utility.appDataAskAlways` | Always allow |
| `utility.appDataAskNotSaved` | Couldn't save the permission, so it applies to this reply only. |
| `utility.manager.readGrants.heading` | Always allowed characters |
| `utility.manager.readGrants.empty` | No characters are always allowed. |
| `utility.manager.readGrants.unreadable` | Couldn't load this list. While it can't be read, the permissions in it aren't used. |
| `utility.manager.readGrants.removeFailed` | Couldn't remove the permission. Try again. |
| `binImportConsent.readPermissions` | Assistant permissions to read characters |
| `restoreReadGrantsClearFailed(detail)` | The backup was not restored. The saved permissions of assistants to read characters could not be cleared ({detail}), and a restore must clear them first so that assistants ask again. The saved "always allow" approvals for workspace tools and workspace server programs and the script approvals were already cleared, and so were the folder links of your workspaces, the folder access of assistants and its undo and log history, so folders may need to be chosen again. Nothing else in your current data was changed. Reminders and scheduled runs were turned off first and stay off until you turn them on again in Settings. You can try again. |

Reworded in all 8 locales: `utility.manager.assistantReadsAppDataHelp`. Its second sentence "It asks before reading any other character or a private one." becomes "It asks before reading any other character, unless you allowed it for the conversation or always, and it asks in every reply before reading a private one." The rest of the text stays. No test pins the old sentence (`git grep`).

Reused: `utility.manager.folders.remove` and `.removeFor`, `utility.toolGrants.grantedOn`, and the existing "Unknown character" (`coldStorageUnknownCharacterName`).

**Audit** (`toolAudit.ts` needs no change: `always`, `covered` and `revoked` exist, and `internal:appdata` targets are logged as `character:<id>`):
| Event | dec / src | When |
|---|---|---|
| Saved | `always` / `dialog` | after the write succeeded, also when the reply was stopped meanwhile |
| Not saved | `once` / `dialog` | fallback |
| Use | `covered` / `grant` | once per run and character, when only the remembered entry admits it; not in the run that saved it |
| Removed in the list | `revoked` / `settings`, target the character | after success |
| Switch write or delete | `revoked` / `settings`, no target | one row, only when entries were removed |
| Restore | the present `restore` row | unchanged |

### Stage 3: a peer's "off" that still waits here (former #2832)
**What really happens today.** `fastForward/index.ts:run` returns `deferred`, `conflict` or `park` before anything is applied. A parked page already stops replies at their next tool step and refuses new ones (`utilityConversation.svelte.ts:utilityCannotSave`; `Agents/stages/2939/PLAN-A1.md` item 1). A deferred page does not: it waits, often until the reply ends, and that reply keeps reading. After a question answered "mine", the old permissions also count again.

**State.** New leaf `src/ts/process/mcp/appdata/appDataPeerReads.ts` (imports only `assistantRead.ts` and `appDataSessionGrants.ts`):
- `notePeerReads(base, peer)`: for each assistant that the base holds as readable, reading and under epoch E, and that the peer does not hold as readable, reading and under E, the pair (id, E) is ended. The ended set is replaced on each call. A pair that is new to the set adds one to its count and drops the conversation permissions made under it.
- `readsEndedByPeer(id, epoch)`: whether the pair is in the set now.
- `readsEndCount(id, epoch)`: the count, never lowered.
- `peerReadsSettled()`: empties the set; counts stay.

**Where it is compared.** In `run`, right after the tree is known and the base check passed, before the host loads and before `advancePrevious`. So a tree that later parks for another reason (a plugin or module change makes `advancePrevious` throw) is covered too. A small `fastForward/peerReads.ts` takes the base from `encoder.acknowledged().objects.config` and the peer's from the config unit of the tree, or the base's when the unit key is the same.

**An "off" that arrives during a wait.** While a deferral stands the loop runs no pass, only `saveLoop.ts:checkPeer`, which reads the commit key. New method `FastForward.noticeReads(frame)` reads the peer's tree through the same cached read and calls the same comparison. `checkPeer` awaits it inside its present write lock, only when `deferral !== null` and the commit descends. It never throws, applies nothing and leaves the owed tick as it is.

Proportion: without this the main window stays open. Steps: a long reply runs on the PC; on the phone the person renames that conversation or changes a preset (the PC now waits for the reply), then turns reading off; the PC's reply reads on until it ends. That is occasional use, and it is what #2832 names. The cost is about 25 lines and no change to what is saved or to commit order.

**Settled.** `saveLoop.ts:seedBaseline` is called exactly when the store's current tree is this page's own (judged `ok`, or its own commit landed). It calls the new `FastForward.settled()`. That covers a landed pass, "mine" and Save mine in one place, so an assistant never stays blocked after the wait.

**How the page learns it.**
- A live run: `registerAppDataRun` keeps `readsEndCount` for its `grantKey`; `stillAllowed` latches the run as revoked when the count moved. A later "mine" does not revive it.
- A new run and a queued question: `readsAppDataFor` in `utilityConversation.svelte.ts` also asks `readsEndedByPeer`. While the change waits, a new reply has no app data. This is the only edit in that file, with its import.
- Remembered entries: the peer's own switch write deletes them from the shared file, and no run counts them while the pair is ended.

**Cases.**
| Case | Result |
|---|---|
| This page's own unsaved switch write | base and peer are equal, so nothing ends |
| Peer renames, or changes another setting | same epoch, nothing ends |
| Conflict answered "mine" | reading stays on after the save, but the old run, conversation and remembered permissions do not come back (remembered ones do with a 0.1.4 or 0.1.5 peer, F9 under Risks) |
| Conflict answered "theirs" | the present hook in `prepare.ts:takeField` applies as well |
| Peer turns reading on again meanwhile | new epoch, still ended for E; once it lands, reading is on and every character is asked anew |
| This page turned reading off and on itself, unsaved, and the peer turned it off | this page's newer epoch counts until the question is answered |

## Expected files
| File | Change |
|---|---|
| + `src/ts/process/mcp/appdata/appDataReadGrants.ts` | store |
| + `src/ts/process/mcp/appdata/appDataPeerReads.ts` | leaf state |
| + `src/ts/storage/store2/fastForward/peerReads.ts` | the two assistant lists, call to the leaf |
| + `src/lib/Manager/ManagerAssistantReadGrants.svelte` | list |
| `mcp/appdata/appDataRun.ts`, `appDataClient.ts`, `mcp/irisclient.ts` | refresh, scope, opened target, ask, audit |
| `mcp/appdata/appDataSessionGrants.ts` | `endCharacterGrants` and its count |
| `utility/appDataAsker.ts`, `src/ts/alert.ts`, `lib/Others/AlertComp.svelte`, `lib/Nexus/pattern/pattern-dialog.css` | fifth button |
| `utility/assistants/assistantStore.ts` | two calls |
| `utility/utilityConversation.svelte.ts` | one condition and one import; also edited by #2998, #2999 and #2951 |
| `storage/store2/fastForward/index.ts`, `storage/store2/saveLoop.ts` | comparison, `noticeReads`, `settled`; #3006 will edit the same area |
| `drive/deviceConsentClear.ts`, `rtbRestoreInstall.ts`, `rtbBootRestore.ts` | clear |
| `lib/Manager/ManagerAssistantDetail.svelte` | one line; #2385 (PR #3009) edits other places of this file |
| `src/lang/*.ts` | 8 new keys and 1 reworded in 8 files, added late |

Tests that move a run's target by hand without the permission `open` would have needed must give it: check `appDataRun.test.ts`, `appDataModules.test.ts`, `irisClient.test.ts` and `irisOwnedModule.svelte.test.ts`. Their assertions stay.

Existing test doubles that list every restore step need the new one: `restoreClearsScheduleArms`, `rtbBootRestore`, `rtbRestoreSweepNode`; `deviceConsentClear.test.ts` and `drive/sync/tests/pullCommit.test.ts` need a check.

## Invariants and compatibility
- I1. No permission without a tap on "Always allow" on a page of this device or this Node server.
- I2. An entry counts only for a readable, reading record with the same string epoch.
- I3. A file this build cannot read is byte-identical afterwards, except after a restore or import clear.
- I4. Nothing here changes the database, `.bin`, `.rtb`, the commit order or what a pass saves.
- I5. `scopeOf` never decides on entries older than the start of the current tool call.
- I6. Only the initial target is in scope without a permission that still stands.

**Older versions** (origin tags checked with `git ls-remote`: v0.1.3 e69ebe03e, v0.1.4 5c72b686f, v0.1.5 038304591):
| | 0.1.3 | 0.1.4 and 0.1.5 |
|---|---|---|
| Knows the file | no (`git grep appdata-read-grants` is empty) | no |
| Has the switch | no: `readsAppData` and `mcp/appdata` do not exist | yes, with the epoch |
| Edits of an assistant | spread the record, so switch and epoch survive (`assistantStore.ts`) | the switch mints a new epoch, so old entries are worthless |
| Lists or sweeps `consent/` | only `consent/folder-undo/` blobs and old write temps | same |
| Clears it on restore or import | no; the clear lists hold the older stores only | no |
| Server | no rule about `consent/` in `server/node` | only the runner's allow-list (`runnerWriteGuard.cjs`), which refuses runner writes to it; other clients write any key |

So after a downgrade and a new update the entries still count for an assistant whose switch was not written meanwhile, which is right. The exception is under Risks.

## Acceptance scenarios
- A1. Always allow for Bob in one conversation: a reply in another conversation reads Bob unasked; another assistant asks.
- A2. Remove Bob in the list, with Bob not the open character. On this page the next call of every reply of this assistant asks again: also in the reply that saved it, in one that opened Bob, and in a conversation that had its own permission. On another page of the server the next call asks again unless that page was given a separate permission for Bob.
- A3. Bob loaded and private: no "Always allow". Bob private under an entry made earlier, or while he was not loaded: the private question comes in every reply.
- A4. Reading off and on, Iris off and on, or assistant deleted: entries are gone and Bob is asked anew.
- A5. The save fails: Bob is read in this reply only, a toast says so, and the next reply asks.
- A6. A newer or damaged file: no fifth button, the list says it couldn't be loaded, the bytes are unchanged.
- A7. `.bin` import and `.rtb` restore (page and boot) clear before the commit; a failed clear stops the restore and is named by the import.
- A8. A peer's off that waits here, first seen or arriving during the wait: the running reply's next call is refused and the conversation permission is gone.
- A9. After "mine", with both pages on this version: old permissions stay gone, and a new reply can read the open character and ask again.
- A10. The list works by keyboard and at 360 px; the five buttons fit; Enter and Back answer as before.

## Required tests
Class: **RR** regression reproducer; **CG** compatibility guard, may pass before and after; **NR** new rule with no base behavior to reproduce, proved by its mutant (no reproducer claim). Synthetic data only.

| id | Scenario | Class | Base result or mutant | File, fixture |
|---|---|---|---|---|
| S1 | An entry counts for its assistant and epoch only | NR | M1 | + `appdata/tests/appDataReadGrants.test.ts`, `createMemoryByteStore` |
| S2 | Newer, corrupt, wrong level, failing read: nothing honoured, add and remove false, bytes identical | NR | M2 | same; bytes written as JSON text like the producer |
| S3 | Unknown top-level key and an entry with an unknown key survive another add; that entry is not honoured | NR | M3 | same |
| S4 | A held removal, then a read on the same page: the read does not see the entry | NR | M4 | same, held write |
| S5 | The seal refuses reads and adds; an add queued before the clear is gone; the clear replaces a newer file; `keep-sealed` reports `removed` | NR | M5 | same |
| S6 | Two pages on the real Node server: a removal on A is seen by B's next read; B's add that raced A's removal does not bring the entry back | NR | M6 | + `appDataReadGrantsNode.test.ts`, fixture of `toolGrantsConditional.test.ts` |
| R1 | `always` saves and reads; after a removal the same run asks again | NR | M7 | `appDataClientAsk.test.ts` |
| R2 | The save fails: read for this run, audit `once`, toast, a second run asks | NR | M8 | same |
| R3 | A private character with an entry in the file asks the private question in each of two runs | NR | M9 | same |
| R4 | Abort or switch off before the answer: nothing saved. Switch off during the save: refused and the entry gone | NR | M10 | same, held write |
| R5 | Audit rows `always`, `covered` once per run, `revoked` | NR | M11 | same |
| R6 | A delete suggestion for a remembered character is made; after the removal it is refused | NR | M12 | `mcp/tests/irisClient.test.ts` |
| R7 | The present ask, conversation and private suites unchanged | CG | pass before and after | `appDataClientAsk`, `appDataRun`, `appDataSessionGrants` |
| Q1 | `always` is offered only for a rememberable character question; private never; an answer not offered is a no | NR | M13 | `utility/tests/appDataAsker.test.ts` |
| Q2 | Five buttons in order, count 5; Always answers `always`; not offered, never `always` | NR | M14 | `AlertComp.askStop.svelte.test.ts` |
| Q3 | On the five-button dialog Enter answers `yes` and Back `no` | CG | present rule | `AlertComp.keyAnswers.svelte.test.ts` |
| H1 | A1 through the real engine | NR | M1, M7 | `utility/tests/hybridAppDataRun.svelte.test.ts` |
| H2 | Off then on, the Iris toggle and a delete each empty the entries | NR | M15 | `assistants/tests/assistantStore.svelte.test.ts` and the Iris toggle test |
| H3 | While (id, E) is ended a new reply has no app data; after `peerReadsSettled` it has | NR | M16 | `hybridAppDataRun.svelte.test.ts` |
| P1 | `.bin` import: the sixth store is cleared before the commit, and named when it failed or the import was refused | NR | M17 | `deviceConsentClear.test.ts`, `binImportClearsConsentBeforeCommit.test.ts` |
| P2 | `.rtb` page and boot: cleared before the commit; a failure stops with `read-grants-unwritable`; a stop releases the seal | NR | M18 | + `drive/tests/restoreClearsReadGrants.test.ts`, after `restoreClearsScriptApprovals.test.ts` |
| F1 | One peer commit turns X off and switches the persona while a send runs here: before the send ends, X's conversation permission is gone and a registered run is refused | RR | base: permission still there and `stillAllowed` true during the deferral | `ffAssistantGrants.test.ts`, `sendingWorld` of `ffDefer.test.ts`, exports that exist on the base |
| F2 | The persona switch first; X's off committed while the page already waits | RR | base: same failure | same |
| F3 | The off sits in an open conflict; ended before the answer, and "mine" does not bring it back | RR | base: permission kept (today's row C2 asserts that) | same; C2 is rewritten |
| F4 | An oracle park with an off ends the permission | RR | base: kept (today's row C3) | same; C3 is rewritten |
| F5 | During a wait, a peer rename of X and a change of another setting end nothing | CG | pass before and after | same |
| F6 | This page's own unsaved "on" of X, with an unrelated peer change that waits, ends nothing | CG | pass on the base; M19 | same |
| F7 | Off, then on again by the peer during the wait: still ended; after landing the new epoch has no permission | RR | base: permission present during the wait | same |
| F8 | After "mine" is saved, a new permission under E counts and a new run is allowed | NR | M20 | same |
| U1 | Rows, unknown character, empty, unreadable, failed remove; focus after removing a middle, the last and the only row; not shown when reading is off | NR | M21 | + `Manager/tests/ManagerAssistantReadGrants.svelte.test.ts` over the real store module |
| L1 | Locale parity | CG | existing | `localeParity.test.ts` |
| R8 | A loaded private character's question is not rememberable, and an `always` answer to it saves nothing; a stub that is not loaded is rememberable, and its private question follows | NR | M25 | `appDataClientAsk.test.ts`, `stubOf` |
| R9 | An entry made while Bob was not private, then Bob is marked private: the private question comes, a no leaves him unread, search gives no hit | NR | M9 | same |
| R10 | A run opens Bob through a remembered entry; the entry goes, once with `removeReadGrant` and once by a write of the file as another page makes it: Bob, his modules and his chat are refused or asked; the initial target still reads | NR | M26, M29 | same, over the real store module |
| R11 | Run 1 has "this reply" for Bob and conversation 2 has "for this conversation"; `removeReadGrant` ends both at the next call, also when its write fails; Carol's permissions and another assistant's stay | NR | M27, M28 | same and `appDataSessionGrants.test.ts` |
| R12 | A target opened under "this reply" or "for this conversation" stays readable while that permission stands | CG | pass before and after | `appDataClient.test.ts` |

Live check, synthetic characters, two tabs on one server: A2, A8 (both orders), A10 at 360 px with the longest locale.

## Mutants to kill
| id | Broken rule | Must fail |
|---|---|---|
| M1 | `readGrantsOf` ignores the epoch (second run: the assistant) | S1 |
| M2 | A newer file is treated as empty and overwritten | S2 |
| M3 | The rewrite drops unknown keys | S3 |
| M4 | The read does not wait for queued writes | S4 |
| M5 | An add ignores the seal | S5 |
| M6 | Writes are unconditional on Node | S6 |
| M7 | `grantOnce` is called for `always` too | R1 |
| M8 | A failed save is treated as saved | R2 |
| M9 | A remembered entry also counts as the private yes | R3, R9 |
| M10 | No `stillAllowed` check after the save | R4 |
| M11 | `covered` is logged on every call | R5 |
| M12 | No refresh in `callOnAppData` | R6 |
| M13 | `always` is offered on a private question | Q1 |
| M14 | `alertConfirm` returns `always` when it was not offered | Q2 |
| M15 | The setter does not call `forgetAssistantReadGrants` | H2 |
| M16 | `readsAppDataFor` ignores the ended pair | H3 |
| M17 | The sixth store is missing from the import list | P1 |
| M18 | The restore goes on after a failed clear (one per path) | P2 |
| M19 | The peer is compared with the live list instead of the base | F6 |
| M20 | `seedBaseline` does not call `settled` | F8 |
| M21 | Focus is not moved after a removal | U1 |
| M22 | The comparison runs only after `prepareFastForward` returned | F4 |
| M23 | `checkPeer` does not call `noticeReads` | F2 |
| M24 | `stillAllowed` ignores the end count | F1, F3 |
| M25 | `rememberable` ignores the private licence | R8 |
| M26 | An opened target admits itself, as today | R10 |
| M27 | `endCharacterGrants` leaves the conversation permissions | R11 |
| M28 | `once` ignores the count | R11 |
| M29 | The initial target needs a permission too | R10 |

M22 needs F4 or a row whose `advancePrevious` throws; the implementer adds a plugin change to F4's peer commit if the oracle park alone does not kill it.

## Risks and trade-offs
- `saveLoop.ts` gets two small calls. If Gate 1 wants the save loop untouched, F2 and `noticeReads` can go, and the named limitation is then "an off that arrives while the page already waits counts only when the wait ends".
- The opened-target rule changes when an app-data run may use its target. R12 and the present suites guard the unchanged cases.
- Every tool call costs one small file read; on Node, one request.
- Two rows that pin the old behavior (C2 and C3 of `ffAssistantGrants.test.ts`) are rewritten. They pinned the scope cut MC-15872, not a product ruling.

Known limitations, one line each for the PR body:
- A restore or import made with 0.1.5 or older does not clear the file; after updating, entries of an assistant whose switch was not written since count again.
- F9. "Mine" on a conflict over the assistant list does not bring old permissions back when the other page runs this version, because its "off" deleted the entries. When the other page runs 0.1.4 or 0.1.5 the entries are still in the file and count again after "mine".
- Removing an entry does not end a permission given separately on another open page of the server; that ends when reading is turned off or the page reloads. The open character stays readable.
- For a character that is not loaded the app can't tell whether it is private, so "Always allow" can appear; the private question still comes in every reply (MC-16793).
- A call already running when the entry is removed finishes.
- A peer tree this build cannot read, or a lost change feed, is noticed only by the next readable pass.
- F5. A damaged or newer file has no reset in the app: it is kept (MC-350), "Always allow" is not offered, and only a restore or import clears it.
- F6. Entries stay when a character is trashed or deleted. A deleted one is listed as "Unknown character" and can be removed; a restored one keeps its permission.
- F7. On a self-hosted server the permission applies to every browser of that server, as tool approvals do.
- F8. While another page's "off" waits here, a new reply has no app data although the switch still shows on, and there is no notice.
- F10. A failed save allows this reply only and says so, as MC-7195 has it for tool approvals.
- F11. A `.bin` import and a `.rtb` restore clear the permissions (MC-12544, MC-3415). A sync pull and restoring this device's own restore point keep them (MC-12979 item 4, MC-12544); they count only while the assistant's epoch still matches.
- F12. With two characters of one name, a request by name takes the one that is allowed, as conversation permissions do today. The list shows names only.
- F13. Turning reading off deletes the entries at once. If that switch change is then not kept (this page takes "theirs"), reading is on again and every character is asked anew.

## Grilling dispositions
Source: `grill-r1.md`.
| Finding | Disposition |
|---|---|
| F1 | ADDRESSED: MC-16793, stage 2 click step 1, R8, M25. A later private mark needs nothing special: R9 |
| F2 | ADDRESSED with option 1: "What a removal in the list ends", A2, R10 to R12, M26 to M29. MC-14243 also names live "this reply" permissions, so those end too |
| F3 | ADDRESSED: help text reworded |
| F4 | ADDRESSED: one neutral string, no extra key |
| F5 to F8, F12, F13 | Behavior kept; one line each under Risks |
| F9 | Behavior kept; the line covers both peer versions |
| F10 | Behavior kept, settled by MC-7195; the toast now waits for the check after the save |
| F11 | Behavior kept; a sync pull keeps the permissions |

## Premises
| Premise | Status |
|---|---|
| `scopeOf` is synchronous; `once` is set for every non-refused answer (`appDataClient.ts:admitGiven`) | REOPENED |
| Iris delete suggestions decide through `scopeOf` (`appDataOwner.ts`) | REOPENED, not in the sizing |
| `run` returns before applying on defer, conflict and park; the peer tree holds the config unit when it changed | REOPENED (`index.ts`, `read.ts:readPeerTree`) |
| During a deferral only `checkPeer` runs on a visible page | REOPENED (`saveLoop.ts:loop`) |
| A parked page stops replies at the next tool step | code of `utilityCannotSave` REOPENED; the tool-step check INHERITED from `PLAN-A1.md` |
| `seedBaseline` runs only for a judged `ok` or an own landed commit | REOPENED (its comment and `judge`) |
| `.bin` import keeps the page's assistants | REOPENED (`importTree.ts`) |
| The Node store reads without the browser cache and enforces `ifVersion`; Tauri does not | REOPENED |
| `app_open_character` is offered to saved runs, and the current target admits itself (`advertisedFor.ts`, `appDataRun.ts:targetChaIdsOf`) | REOPENED |
| The licence is checked at every load, and a stub has none (`appDataAdmit.ts`) | REOPENED |
| MC-14243, MC-7195, MC-12544, MC-12979 item 4, MC-16793 | REOPENED in the records |
| 0.1.3 has no epoch but can turn reading off and on (sizing) | REFUTED: it has no such switch |
| 0.1.4 on origin is 5c72b686f | REOPENED with `git ls-remote` |
| Two buttons per row at 360 px with five buttons | NOT VERIFIED, live check |

## Open items
- No open product question.
- Derived choices, not rulings, to name in the PR body: every switch write clears, "on" included; no fifth button while the file can't be read; "mine" does not bring old permissions back; new replies have no app data while a peer's off waits.
- MC-7195 keeps a saved tool approval that stopped applying in its list. This list hides entries of another epoch instead (derived), because MC-16792 says turning reading off deletes them.
- `saveLoop.ts` and the restore paths are critical contracts, so Gate 1 and Gate 2 go to the opus-reviewer.
