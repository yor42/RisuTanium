[EDITORIAL]

# Gate 1, round 3: PLAN-S7 r3 (#2587, #410 stage S7)

Snapshot: worktree the ticket worktree, HEAD 887e97acf, plus the untracked `PLAN-S7.md` (r3, identical to `reports/plan-r3.md` apart from line ends), both earlier verdicts, `S7-size.md` and `Agents/mc/syncui.md`. This is source reading and reasoning only. Nothing was built, run or reproduced.

## Summary

- F8 and F9 are closed. No finding is SUBSTANTIVE.
- `phase('replace')` and Leave (1) are sound: the save cannot overwrite pulled data, nothing waits without a bound that I could find, and no restart loop traps the app.
- The plan can be built in its dispatch order. E13 to E20 go into the implementation checklist; the plan needs no new revision.
- Two need the most attention: **E13** (two texts do not name a sync that is replaced, which the new AC8 asks for) and **E14** (Leave (1) can drop edits that could not be saved).
- No new-risk hold. No maintainer question.

## Findings

All are EDITORIAL. Follow-up class: known-limitation if left as they are; each is a small correction to carry along.

### E13. EDITORIAL: AC8 (r3) and the texts of `publish` and MINE do not agree

- **What:** AC8 now says "Every sync that is offered or replaced is shown with its device and time, the one this PC last had included". Two texts in 6i do not do that:
  - `publish`: "What is only in the folder's last sync is lost." No device, no time.
  - MINE leaves the base out, "its data goes on in this PC's data and is not lost". That is not true after a restore: a restored older backup does not contain the base's newer data.
- **Steps, `publish`:** A takes Laptop's sync, the user restores an older backup on A, then presses Sync. The case is `publish` (`syncCases.ts:384-388`). Occasional. The sentence is true and the loss is announced, but it does not say that the sync is Laptop's.
- **Steps, MINE:** the same restore, and a third PC has also synced without having received Laptop's sync. The case is `competing` with `warnings.restored`. "Keep this PC's data" names only the third PC's sync. Rare.
- **Lost:** Laptop's sync in the folder is replaced by the restored data. The person chose "Keep this PC's data" or "Upload this PC's data". The restore line and, in `competing`, the base's own button with device and time are on the same screen.
- **Why not blocking:** both texts are older than r3 and rounds 1 and 2 confirmed them. Nothing is replaced without a question that announces it. New here are the AC8 sentence and the restore case.
- **Correction:** `publish`: "What is only in {D}'s sync from {T} is lost." In MINE, name the base too when `warnings.restored` is set, for example last, as in OTHERS. `ask.tips` has both values, so the engine does not change. Add both to T1-COPY, and limit the reason in 6i to "without a restore".

### E14. EDITORIAL: Leave (1) can drop edits that could not be saved

- **What:** (1) saves with `saveFirst`, which gives up after 10 seconds without an error (`storeRestore.ts:72-94`), and then keeps `dbWriteLock`. If the save failed, the save loop can never retry, and "Restart now" drops those edits without a word. In r2 this page stayed usable and the loop kept retrying.
- **Steps:** a pull is interrupted by a crash; after the start the disk is full or not writable; the user edits something and presses Sync; the finish fails for the same reason.
- **Likelihood:** rare, a crash and a disk fault together. **Lost:** edits that were never saved and for which the app has already reported a failed save. Saved data is untouched.
- **Correction (advisory):** in Leave (1) take `dbWriteLock` only when the page is clean after the save. The lock protects nothing there: the page loaded the pulled database at its start, so its saves are legitimate. If the lock stays, add one line to the known limitations.

### E15. EDITORIAL: the order of Leave (1) to (3) can be read as a choice of one

The run must do (1) and then (2). If (1) replaces (2), the restore run stays open or ends wrongly. T1-FINISH-STOP (a) should also assert `restoreInProgress()` after the end of the run, which (2) makes permanent.

### E16. EDITORIAL: T1-FLIP (c) needs two details

- **Order.** M52 (the pause sets the count to 0) fails only if the other plugin call was counted **before** the waiting write pauses. If that call starts later, the count is 1 with the mutant too, and the test stays green. State the order.
- **"A started plugin write"** cannot be in flight at the commit when it is one of the gated storage writes: Take waits until those are done (section 4, T1-PLUGIN), so a write that is held open stops the run before the commit and the test hangs. Use a plugin call that is not a storage write, or assert that the run waits.

### E17. EDITORIAL: T1-LANDED (t2) asks for more than `finishLanded` promises

If the save rejects after the mark, `dbWriteLock` and the vector hold are not taken yet, and Leave (2) does not take them. "Everything stays closed" then holds only for the plugin storage, the restore run and the mark. Either take the locks in a `finally`, or name what is closed. The real `saveFirst` does not reject, so this concerns the test only.

### E18. EDITORIAL: some assertions sit in a dispatch that cannot make them

T1-LANDED and T1-FINISH-STOP assert the screen (`restart`, `landedReplace`, `landedUnsure`, a message with OK). `screens.ts` and `texts.ts` come in 1d, but the test file `syncLanded.test.ts` is in 1c. Put the engine and page half in 1c and the screen half in 1d. The dispatch order itself is right.

### E19. EDITORIAL: `landedUnsure` hides a remedy that repeats

On a page marked by Leave (1) the text no longer mentions disk space (`flush-failed`, `unconfirmed`) or damaged saved data (`store-damaged`). When the failure cannot be counted, the same screen returns at every Sync and never says what to do. It is rare and the app works in between. One more sentence is enough: "If this happens again, check the free disk space on this PC."

### E20. EDITORIAL: two wordings

- "{D} kept its own data over the sync this PC last had" (title of `superseded` and its notice): the part about the base is true. "Its own data" is not always true. A PC that chose **another** PC's sync also publishes a superseding root under its own name (`syncSupersede.ts`, `publishSuperseding`: `device: deps.device`, the content of the chosen sync). For example: "{D} chose other data over the sync this PC last had." The first half is older than r3.
- A list entry "{D} ({T})" and "the interrupted sync from {D} ({T})" have no form without a device name. Add "a sync from {T}".

## Maintainer questions

None.

## Answers to the five questions

### 1. The sync this PC last had

**True in every case, pulled or made here.** `own` is the base (`syncCases.ts:43-46`). A push and a landed pull both set the base (`base.rs:869-884`), so "last had" fits both.

| Text | Checked |
|---|---|
| USE-OWN | `competing`, `restored-pull`, `neutral`. The loss sentence is also true after an interrupted pull whose data had already come in: that data is part of "everything that changed on this PC since it last had this sync". It is true without a device name |
| OTHERS | device, time and the addition; true, since another "Use" replaces the base too |
| OWN-GONE, `ownUnreadable`, titles of `superseded`, `unlinked`, `own-unreadable`, both notices, `repair.gone`, `ownGap` | no text says or suggests that this PC made the sync |
| LOSS-SINCE, the restore line, the damaged-record line | they mean the last time this PC synced; rightly left as they were |

No other text misreads `own` as "made by this PC". What is left is the reason for leaving the base out of MINE (E13).

### 2. Tests and mutants

| Item | Result |
|---|---|
| Count after a wait (M51) | fails in T1-FLIP (b): the count is 0 instead of 1 while the write runs, and -1 after it |
| Count beside other work (M52) | fails in T1-FLIP (c) if the order is fixed (E16) |
| Release after a throw (M53) | fails in T1-LANDED (t1). `crashAt('before:baseRead')`, set inside `phase('pull')`, hits the record read that follows it in `Run.pull` (`syncRun.ts:847`). `syncStopOf` gives null for it, so `syncRun` throws it on |
| Throw after landing (t2) | reachable as planned: `withWriteBack` calls `finishLanded(null)` outside any catch that would swallow the error |
| M54, M55 | fail in T1-FINISH-STOP (a) and (b) |
| M50 | fails in the pulled scene |
| `failAt` codes in T1-FINISH-STOP | `stageLen` with `busy` and `pullAdvance` with `io` are accepted by the Fake (`syncNativeFake.ts:505-532, 688-693`) |

**The fixture change is enough.** Both PCs get the label `Test PC` only from the default in `pushWorld` (`:2434`), and `pullWorld` makes both calls (`:2580`, `:2604`). The base in the pulled scene is B's root, so it reads `Laptop`; a push by this PC reads `Desktop`. `forgeRoot` copies a whole root and takes a `change` for the device (`:2999-3011`), so "Use Office's data" can also be carried out. The `device` override must be a whole object, because `pushWorld` spreads its overrides one level deep.

### 3. `phase('replace')`, Leave (1), T1-FINISH-STOP

- **Old data over new data: no.** The save loop writes the database only. The page loaded the pulled database at its start, since a finish runs only on a page after the landing. Assets, inlays and side stores are written by the finish and not by the save. The vector queue is flushed before its hold (`vectorPersist.ts:476-499`), as in the already accepted `null` cases; it is a cache that checks itself.
- **Waiting without end: none found.** `saveFirst` is limited to 10 seconds. `dbWriteLock` is held by the save loop per attempt and released in a `finally` (`globalApi.svelte.ts:1587-1594`). The vector queue catches its own errors. Leave runs after the session and the busy entry have ended.
- **Hiding the result: no.** The page is marked first, and an error in Leave does not replace the answer of the run.
- **Right for every end:**

| End after `replace` | Rule | Right |
|---|---|---|
| Pulled | `finishLanded` has marked the page, (2) | yes |
| Stopped or thrown | (1), then (2) | yes |
| Question `worn` or `mixed` | (3), the answer can be given | yes; a mark would refuse it (`syncRun.ts:166`) |
| Keep mine from there: upload begins | the note is forgotten at `phase('upload')` | yes; the remaining plugin case is listed as a limitation |
| Keep mine: declined at low space | (3) | yes; neither stopped nor thrown |
| Keep mine: stop before the upload | (1) | yes; one restart that was not needed |
| Stop before the first write, or nothing to write | (3) | yes, T1-FINISH-STOP (c) |

- **No loop.** Each recovery counts one failure in the record (`base.rs:806-820`, `pullCommit.ts:863-868`), and from two on the run asks (`pullRecovery.ts:445-446`). The count survives the restart. `pullRecovery.test.ts` (S4b-GS) pins this for writes, side stores, stage reads and flushes. A file at neither version is asked about as `mixed`, where Keep mine is offered at once. When the count cannot be written, each Sync ends in the restart screen, but no Sync starts by itself and the app works in between.
- **The text is true** for both `landed` rows (see E19 for what it leaves out).
- Taking up the improvement was right. The mark at the stop and not at the phase is the necessary part, and the plan gives the correct reason.

### 4. E9 to E12

| Item | Result |
|---|---|
| E9 | ACCEPTED. The page decides first, and `landedUnsure` takes every other code and a thrown error |
| E10 | ACCEPTED. Title and first sentence are true with one current sync; the count line appears only from two on |
| E11 | ACCEPTED. The sentence is limited to the stop, and the exception is named |
| E12 | ACCEPTED. New reason, and DESIGN's own line is in the PR 1 limitations |

### 5. Ready to build

**Yes, in the order 1a to 1f.** The `labels` fixture and the phases are in 1a, before their users in 1c and 1d. The sizes add up (5,445 for PR 1; 1,520 lines of locales in all). Only the screen assertions have to move (E18).

## Answers of r3 to round 2

| Finding | Result |
|---|---|
| F8 | ACCEPTED. The closure condition is met: every text for a tip with relation `own` shows the device, none says that this PC made it, and there is a scene for each origin |
| F9 | ACCEPTED. All listed assertions and three mutants are there; E16 makes one of them sharper |
| E9 to E12 | ACCEPTED |
| Improvement (a stopped finish) | ACCEPTED as built |

## Known limitations checked

The six lines added to the PR 1 list match the source. That includes the restart before the question, the plugin store first written in the run that asks `worn`, and the store whose write had begun at the crash. Nothing to add except E14, if its correction is not taken.

## Simpler path (MC-777, advisory)

None found for the mechanism. One guard with one Leave rule for every end is still the simple form. E14's correction also removes a step from (1) in the failing case.

## Evidence

- **Read completely:** the diff r2 to r3, both sections of answers, both earlier verdicts, `Agents/mc/syncui.md`, `syncRun.ts` from line 95, `rtbRestoreHold.ts`, `devSyncSandbox.ts`, the ui-copy skill.
- **Read in part:** the plan r3 (sections 1 to 8, files, acceptance, tests, mutants, limitations, premises; not the full D13 steps), `pullRecovery.ts` (from line 60), `pullCommit.ts` (90 to 180, 560 to 905), `heldSides.ts`, `syncCases.ts`, `syncAsk.ts`, `syncSupersede.ts`, `storeRestore.ts`, `vectorPersist.ts`, `restoreInProgress.ts`, `busyActions.ts`, `factory.ts`, `globalApi.svelte.ts`, `storeImport.ts`, `rust/base.rs`, `syncNativeFake.ts`, `pullRecovery.test.ts`, `syncHeld.test.ts`, `syncRun2b.test.ts`, `gates.md`.
- **Not opened:** the quit handshake; nothing in r3 changes it.
- **Executed:** read-only `git status`, `git rev-parse`, searches, and a comparison of the plan in the worktree with `plan-r3.md`.
- **Artifacts:** this file only. The repository was not changed.
