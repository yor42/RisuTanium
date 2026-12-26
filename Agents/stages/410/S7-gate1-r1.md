[REJECT]

# Gate 1, round 1: PLAN-S7 (#2587, #410 stage S7)

Snapshot: worktree the ticket worktree, HEAD 887e97acf07a7393f05c84ab9a04042a99a3db6d, plus the untracked `Agents/stages/410/PLAN-S7.md`, `Agents/stages/410/S7-size.md`, `Agents/mc/syncui.md`. Everything below is source reading and reasoning. No test, build or server was run.

## Summary

The gate, the Cancel inside the upload, the dropped choice and "nothing pulls after `phase('upload')`" hold up against the source. These points do not:

- The plugin hold as planned makes the pull refuse itself (F1), and it is missing where a finished recovery needs it (F2, data loss).
- The hold's own "unsaved changes" question can end up hidden behind the pull screen, which has no Cancel (F3).
- Three groups of texts do not match the engine or a ruling (F4 to F6).
- The PC row that is to prove the plugin hold cannot run as written (F7).

F1 and F2 have one common fix, see "Simpler path". No new-risk hold is open.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR: a plugin write waiting on the plugin hold makes the pull stop as `busy`

- **Contract:** a pull that may commit lands (DESIGN 5.3); the plugin hold in plan section 4; the restore busy guard.
- **Mechanism:**
  - Every v3 plugin call holds the choke point `pluginBridge` for its whole duration: `beginChokePoint('pluginBridge')` in `src/ts/plugins/apiV3/factory.ts` `handleCall` (:1756), ended only in `finally` after the awaited method. This covers calls on the root and on the safe storage objects.
  - A write that waits on `holdPluginStores()` therefore stays "in flight".
  - At the flip, `rtbGuardedCommitter` (`rtbRestoreHold.ts:177-192`) calls `refuseBackupLoadWhileBusy` (`backupWorkGuard.ts:26`) and throws `RtbRestoreBusyError`. `judgeCommit` maps it to `busy` (`pullCommit.ts:518-541, 603-617`), the commit is undone and the hold released.
- **How a user gets there:** press Sync while a plugin that saves to its own storage on a timer or after an event is running. The window is from the hold to the flip. It includes re-hashing all side stores and every asset to be replaced (`changedRefs`), so it can last seconds on a large library.
- **Likelihood:** occasional with such a plugin, near certain if its interval is shorter than the window. This is the plan's own motivating case.
- **Expected / predicted:** the pull lands and the write never runs / the pull stops with "something else is still running", and again on each retry. The user also gets the legacy busy alert, which speaks of a backup.
- **Lost:** no data. This PC cannot take over another PC's data while the plugin runs. Today the same write takes milliseconds, so the plan introduces the failure.
- **Why the tests miss it:** T1-PLUGIN drives the storage class over a fake, without the bridge and without the real guard.
- **Closure:** a test in which a plugin call goes through the real bridge (or its choke point) and waits under the hold, with the real `rtbGuardedCommitter`. The pull lands, the write never runs after the landing, and it does run when the pull stops without landing. Work in flight that is not such a waiting write still refuses the commit.

### F2. SUBSTANTIVE, defect, blocks-merge (lost saved data): the plugin hold is missing while a crashed pull is finished and while a store is written back

- **Contract:** the pulled value stays in place until the restart (plan section 4, invariant "a write path that stays open while the result is shown").
- **Mechanism:**
  - `finishFromStage` runs with `hold: null` (`pullRecovery.ts:423`). The side stores are written first. Then come the flush, the portable build, `pullAdvance` and `afterAdvance`, which can publish a superseding root. Only then does `finishLanded(null)` run.
  - In the plan, `finishLanded(null)` first does a quiet `saveFirst` (up to 10 s, `SAVE_FIRST_BOUND_MS`) and takes the plugin hold after that. Today the page reloads at once, so the plan makes the unprotected window longer.
  - A plugin that read its old value at page start and saves it in that window overwrites the value that just came in. Nothing re-checks a side after its write.
  - The base already equals the pulled sync, so the next Sync sees a local change and uploads the old value to every PC without a question.
  - The same holds for `writeBackOne` (`heldSides.ts:246-295`), then `finishLanded(null)`.
- **How a user gets there:** (a) the app is closed or crashes while a pull is replacing data (a pull has no Cancel), and is started and synced again; (b) the user answers `mixed` with "Use the synced versions", which is the case where something wrote to a store after the interruption; (c) a store write-back.
- **Likelihood:** rare, but it takes one interruption plus ordinary plugin behavior, not two unrelated failures. Lost saved data blocks also when rare.
- **Lost:** the other PC's plugin data, on this PC and after the next Sync on all of them. The folder keeps no history a user could restore from.
- **The plan lists this as a known limitation.** That is not open to it. DESIGN "Risks" accepts another window (between the re-hash under the hold and a side's write), not this one.
- **Closure:** tests for a finished recovery, for "Use the synced versions" and for a write-back: a plugin write that arrives after a side was written does not reach the store before the restart, and goes through if the run ends without landing. The known-limitation line is removed.

### F3. SUBSTANTIVE, defect, blocks-merge (stuck app): the hold's "unsaved changes" question can be hidden behind the pull screen

- **Contract:** AC8 (every dialog that can lose data is specified), MC-16933 (a pull has no Cancel), the alert rule `TaskHost` follows.
- **Mechanism:**
  - `pullCommit.ts:585` calls `hold.guard.check()`. `UnsavedGuard.check` (`storeImport.ts:238-255`) shows `alertConfirm(store2RestoreUnsavedConfirm)` when the page is not clean after its bounded flush.
  - That confirm is drawn by `AlertComp`. The plan mounts `SyncHost` beside `TaskHost`, after `AlertComp`, with its own controller. Both use the same layer (`--pattern-z-layer: 60`, `pattern-tokens.css:42`), and `PatternDialog` traps focus in the topmost shell.
  - `TaskHost` avoids this with `yielded={coversPage($alertStore.type)}`. The plan states no such rule for `SyncHost`.
  - Result: the question sits behind a screen without Cancel. The pull waits forever with `dbWriteLock` held.
- **How a user gets there:** a pull while a plugin or a background job changes the database during the hold, or a save slower than the flush bound.
- **Likelihood:** occasional to rare. A stuck app blocks also when rare. The only way out is closing the window.
- **Also missing:** the plan names only the code `guard-declined`. The question itself is a data-loss dialog and is not in section 6i. Declining it is in effect a Cancel before the commit, so its text must fit a sync.
- **Closure:** a written rule for legacy alerts above every `SyncHost` screen, the question listed in 6i, and a test that during a pull it is visible, can be focused and answered both ways. T1-COVER does not cover this today. The same rule must cover `alertError`.

### F4. SUBSTANTIVE, defect, fix-in-this-PR: USE understates what is lost in four cases

- **Contract:** AC8; the brief's question 6 (name what is lost).
- **Mechanism:** USE says "This PC loses everything it changed since its last sync." That is right for `diverged`, where the chosen sync contains this PC's last one (relation `above`). It is wrong where the chosen sync does not continue from it, because a pull replaces the whole tree (`syncCases.ts:43-54, 256-283`):
  - `superseded` (relation `chose`),
  - `unlinked`,
  - `competing`, for a tip that does not descend from this PC's base,
  - `rolled-back`, partly covered by "goes back to that older data".
- **How a user gets there:** PC B answers "Keep this PC's data" over PC A's sync. PC A edits and syncs. This is normal use and gives `superseded`.
- **Lost:** the user expects to lose the latest edits and also loses what this PC had already synced and only this PC contributed. A wrong choice cannot be undone from the folder.
- **Closure:** the loss sentence depends on the relation of the offered sync to this PC's base. T1-COPY asserts it for each of these cases, with an engine scene for each.
- **Note:** `TipChoice.relation` alone is not enough. `SHOWN_RELATION` (`syncCases.ts:69-71`) shows both `above` and `chose` as `newer`. In `superseded` the case itself tells them apart; in `competing`, `neutral` and `restored-pull` nothing does. Either the ask carries the difference, or the text for `newer` in those cases names the larger loss.

### F5. SUBSTANTIVE, defect, fix-in-this-PR: this PC's own sync is offered and listed as if it were another PC's

- **Contract:** AC8. The engine already says which sync is this PC's own (`TipChoice.relation`).
- **Mechanism:** `optionsOf` returns every tip for `competing`, including the one with relation `own`. The plan never mentions `relation`. The dialog would read "Use Laptop's data: Laptop's data replaces the characters, chats and settings on this PC" on Laptop itself, beside "Keep this PC's data". MINE would list this PC's own last sync among those whose content "is lost".
- **How a user gets there:** two PCs sync before the sync app has delivered the other's files. That is the ordinary way to get `competing`.
- **Lost:** choosing the own tip as "my data" discards this PC's unsynced edits.
- **Test gap:** the competing scene in `syncRunAnswers.test.ts` has two tips above the base and none with relation `own`, so T1-ANSWERS over "all 16 cases" would not show it.
- **Closure:** own wording for a tip with relation `own` (this PC's last sync, edits since then are lost), MINE does not call it lost, and a scene with an own tip in T1-ANSWERS and T1-COPY.

### F6. SUBSTANTIVE, defect, fix-in-this-PR: the `record-full` texts omit the number of files

- **Contract:** MC-16039 item 4 rules that this text gives the number of files.
- **Evidence:** plan 6a `tooMany` / `record-full` and 6i `broken-sync`, `record-full` both say only "too many files". `BrokenSync.count` exists.
- **How a user gets there:** a sync that replaces more files than the record holds. Rare; it is listed because it breaches a settled ruling, not for its effect. Nothing is lost.
- **Closure:** both texts show the count, and T1-COPY asserts it. If the code path behind 6a has no count, the plan says so and asks.

### F7. SUBSTANTIVE, verification-gap, fix-in-this-PR: PC row P1-4 cannot run as written

- **Contract:** P1-4 is the plan's only base evidence for the plugin hold (T1-PLUGIN: "base behavior is shown by the PC row P1-4") and for the premise "a plugin's timers run on behind an inert page", which is INFERRED.
- **Mechanism:** a plugin that writes the time every second changes `side.plugin-safe` all the time. This PC is then always dirty, so the run asks `diverged` instead of pulling. The answer is bound to the state it was given for (`syncCases.ts:545-555`), so "Use" does not stand and the question returns.
- **Closure:** the plugin writes a fixed old value it read at page start. The row states the expected loss without the hold and the kept value with it, and includes a pull finished after a crash (F2).

### Editorial

- **E1. EDITORIAL:** the known limitation "After a canceled 'Upload this PC's data' that followed a restore, the next Sync uploads without naming the restore again" looks wrong for the usual case. `drop_choice` (`base.rs:893-900`) hands the mark over only when the record has none. With a recorded mark, `restoredSince` (`syncCases.ts:106-110`) still sees the restore, so the next Sync asks again. MC-16938 repeats the exception. The real behavior is the safer one: correct the plan's line and tell the maintainer. T1-CANCEL should fix which of the two happens.
- **E2. EDITORIAL:** two S7 items of DESIGN have no disposition: the hint to keep the folder available offline (:284, :508, :857, :896) and the mention of the restore point each pull leaves (5.3 step 5, :430). Build them or name them as dropped.
- **E3. EDITORIAL:** "This PC's versions of these items are uploaded" (`worn`, `mixed` with Keep) is not true for a half-written side store. The engine publishes the other PC's full copy for it (MC-16030, `keepMineOverPull`). Rare.
- **E4. EDITORIAL:** `ask.tips` can be empty (`own-unreadable`; `join` after a damaged record over a folder with no readable sync). MINE then has an empty list and `join` has no USE. Give both a form.
- **E5. EDITORIAL:** the `folder-changed` text assumes the folder was set up again. Another folder may simply have been picked.
- **E6. EDITORIAL:** T1-CANCEL (c) covers `diverged` only. Add Keep mine over a pending pull (`mixed` or `neutral`), where the begin consumes the pull and the next question is another one.
- **E7. EDITORIAL:** "No text says that a losing side can be restored" is a scan for words. It is a useful guard but no proof; the reviewed table 6i is the evidence.
- **E8. EDITORIAL:** stops after the commit (`unconfirmed`, `replace-failed`, `io`) never reach `finishLanded`. The plan shows the restart screen for them but does not say who ends the restore run as `committed`. Until then `restoreInProgress()` depends on that run staying open. Name the owner.

## Maintainer questions

1. A plugin that writes changing values more often than a person can answer keeps "Use {D}'s data" from ever standing: the run returns with "Something changed since you chose. Look again." The engine rule is older than S7, but S7 is the first way to meet it. Accept it as a known limitation, or hold plugin writes from the question on? Not blocking.
2. For information, see E1: the exception in MC-16938 probably does not occur in the usual case, and the next Sync asks again.

## Known limitations (no action needed)

- Cancel after a Keep mine that also decided a partly synced store: the choice is dropped, but the store decision is already recorded and is not asked again. Rare.
- A crash, or a failed `choiceDrop`, between Cancel and the drop: the choice resumes. Rare.
- `broken-sync`, Keep mine, Cancel, the files then arrive and nothing changed here: the next Sync pulls without a question. This PC has nothing to lose in that state.
- A background upload that ends in a store write-back shows the restart screen and cuts off a reply that is still running. Rare; the plan names the restart.

## Answers to the nine questions

1. **After a landed pull.** The database is closed (`dbWriteLock`, vector hold). Imports, scheduled runs, file drops and maintenance ask `restoreInProgress()`. Sync, clean-up, Check, push and pull ask `pageHoldsLandedPull()`. The remaining writers are plugin stores (F1, F2) and small caches written by work already in flight. Closing the window is bounded by the 10 s watchdog. See E8 for stops after the commit.
2. **Plugin hold.** Both storages are covered if `setItem`, `removeItem` and `clear` wait in both classes. No deadlock with the side writes of a pull, a recovery or a write-back, since they do not go through the plugin classes. The hold does collide with the busy guard (F1) and starts too late without a tab hold (F2).
3. **Cancel.** Finished units and the pending push stay, there is no root, and the base is unchanged. `choice_drop` keeps the packs (`tests_pull.rs:2607-2620`), a pull begin carries them too, and a stop runs no sweep. Another PC's clean-up is limited by the 7-day rule, as designed. Dropping is right for each cancelable kind. `theirs` with a superseding root goes through `publishSuperseding`, which has no watch, so it cannot be canceled, and `judgeChoice` never resumes a `theirs`. The Cancel error must be caught in `Run.publish`: `publishAs` catches only the rebuild signal.
4. **After `phase('upload')`.** True. `publishPlain` and `publishChoice` are returned directly, and only `withSweep` and `withWriteBack` follow. No pull starts, but a write-back can end in a restart. Saving during the upload is safe: units are immutable, changing items are hashed again and carried or left out, and the base state is built from what was sealed. The edit goes up with the next Sync.
5. **Gate.** Holds. The only caller today is `devSyncSandbox` (development only), and a settings row can be hidden with `condition`, as `dataShellSettingsData.ts` does. The name fits under `folders.<id>`, which accepts any object, so older builds keep reading the record. A new top-level field would not be accepted, and the plan does not add one. MC-350 is met.
6. **The 16 questions.** Cancel is the default everywhere, and no text promises that a losing side can be restored. Wrong or incomplete: F4, F5, F6, E3, E4, E5. F3 is a missing 17th dialog.
7. **Obligations.** The S6 obligations are mapped, and `ownGap` meets the first. S5 is mapped except for the relation of a tip (F4, F5) and E2. Contradicted rulings: MC-16039 item 4 (F6).
8. **Tests that prove too little:** T1-PLUGIN (no bridge, no guard), P1-4 (cannot run), T1-COVER (no legacy alert), T1-ANSWERS (no own tip), T1-CANCEL (c) (one case), the wording scan in T1-COPY.
9. **Unneeded parts.** None found that no ruling, obligation or reachable failure asks for.

## Simpler path (MC-777, advisory)

F1 and F2 come from tying the plugin hold to the tab hold, which starts late in a normal pull and does not exist in a recovery. One hold on the plugin stores, taken by the page when the run enters its pull phase or starts to finish an old pull or a write-back, and released only if the run ends without landing, covers all three paths with one rule. A write that waits on it should not count as work in flight, for example by ending its choke point while it waits. The special order inside `finishLanded(null)` and the known limitation then go away.

F3: showing the sync screens through the existing task host, or copying its single `yielded` rule, is enough. No new layer is needed.

## Evidence

- Read in full: the plan, `Agents/mc/syncui.md`, `syncCases.ts`, `syncAsk.ts`, `pullCommit.ts`, `pullRecovery.ts`, `heldSides.ts`, `syncSupersede.ts`.
- Read in the parts that matter here: `syncRun.ts`, `syncPush.ts`, `syncCheck.ts`, `syncSession.ts`, `rtbRestoreHold.ts`, `backupWorkGuard.ts`, `storeImport.ts`, `restoreInProgress.ts`, `storeRestore.ts`, `rtb/sideStores.ts`, `pluginSafeClass.ts`, `apiV3/v3.svelte.ts`, `apiV3/factory.ts`, `App.svelte`, `TaskHost.svelte`, `PatternDialog.svelte`, `AlertComp.svelte`, Rust `base.rs`, `record.rs`, `pull.rs`, `tests_pull.rs`, `desktop_shell.rs`, DESIGN sections 0.5, 5, 6, 7 and Risks, the S5 and S6 handoffs and MC files.
- Executed: read-only `git status`, `git rev-parse`, searches. Nothing else. F1 to F3 are derived from the code paths named and were not reproduced.
- Artifacts: this file only. The repository was not changed.
