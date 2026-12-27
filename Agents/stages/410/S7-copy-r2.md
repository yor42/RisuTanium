[REJECT]

# Second review of the sync dialogs' wording, and of the pull dropped at Cancel (#2587, PR 1)

Commit read: `2cc3b89eb73b0d4233cce234465ca50064b4ebb9`, with `git show` and `git grep` only. The working tree was not read.
Method: reading. No test, build, type check or mutant was run, as the brief says. Everything below is traced in source, not executed.

## Summary

- **One SUBSTANTIVE finding (R1).** The new loss sentence of `diverged` blames only the PC that made the newest sync. With three PCs it leaves out what the third one removed. It needs one sentence in `en.ts` (named and unnamed form) and the test strings. No engine change.
- **The dropped pull is safe.** It is dropped at `guard-declined` only, never when committing or landed. I found no crash point that loses data, no stage that stays for good, and no silent upload or pull after it.
- S1 and S3 to S7 are closed. S2 is closed for two PCs only (R1). E1 to E17 are closed, except E13, which is closed in part (R2).
- "Nothing on this PC was replaced." can be untrue in the state that fix1.md names. It is rare and loses nothing: EDITORIAL (R3).
- Cancel is first everywhere, and nothing destroys data by default.
- One maintainer question: Cancel at the low-space question of a resumed pull.

## Findings

### R1. SUBSTANTIVE, defect, fix-in-this-PR. `diverged` still leaves out part of the loss. plan-level: no (6i LOSS-SINCE; wording only). Continues S2.

- **Text:** `dialog.lossSince`: "This PC loses everything it changed since its last sync, and everything that Laptop removed since then."
- **Contract:** the sentence beside "Use" says what this PC loses.
- **Steps (three PCs, occasional use):**
  1. All three are in sync.
  2. On Tablet a character is deleted, or an old backup is restored, and Tablet syncs.
  3. Laptop syncs (it takes Tablet's data), changes something and syncs again.
  4. This PC has a change of its own and presses Sync.
- **Why this dialog comes:** Laptop's sync carries the ids of all earlier ones in its lineage, so `relationOf` gives `above`. `tableT` gives `diverged`. `otherDevice` names the newest sync's PC, Laptop.
- **Expected:** the sentence covers what Tablet removed. **Predicted:** it says "everything that Laptop removed". The person knows that nothing was removed on Laptop, so the sentence reads as "only my own changes". "Use" then also takes the already synced data that Tablet's sync no longer had.
- **Same gap with two PCs (rare):** parts that Laptop couldn't read. They leave this PC (MC-15730), but Laptop did not remove them.
- **Mitigation, not enough:** the list of differences shows "Only on this PC: ...", but it can be "The differences can't be listed."
- **Origin:** the first review proposed this sentence. The fix built it as asked; the proposal was too narrow.
- **Correct sentence:** "This PC loses everything it changed since its last sync, and everything that is no longer in {D}'s sync." Unnamed: "This PC loses everything it changed since its last sync, and everything that is no longer in the other PC's sync."
- **Closure:** both forms no longer name who removed something, and `texts.test.ts` and `loss.test.ts` pin them. A T1-LOSS row with a third PC is welcome but not needed: the engine half is the same as in `baseDivergedRemoved`.
- **Weight:** the harm needs a third PC and a removal the person doesn't have in mind. I label it SUBSTANTIVE because the brief counts missing loss information and three PCs are ordinary use. The re-check is a reading of two strings.

### R2. EDITORIAL, known-limitation. The low-space question can name the wrong drive (E13 closed in part)

- **Cause:** the flow takes the side from the last phase. `publishBuild` asks about space **before** it sends `upload`. In two paths the last phase is then still `pull`:
  - `broken-sync`, "Keep this PC's data". The run begins the pull again (`pull`), it breaks, `afterBroken` goes to the tables without a `check`, and the answer publishes.
  - "Keep this PC's data" or "Keep this PC's versions" on `restored-pull`, `neutral`, `mixed` or `worn`. `unfinishedPull` sends `pull`, then `keepMineOverPull` publishes.
- **Shown:** "This sync needs about 5 GB on this PC." It is the drive of the sync folder that is full. The person may free space on the wrong drive. No data is lost. It needs a full drive as well, so it is rare.
- **Smallest fix:** `await this.deps.watch?.phase('check')` in `afterBroken` before `tables(...)`, and in `recoveryQuestion` before `keepMineOverPull`.
- **Without code:** use one sentence for both sides: "This sync needs about {size}, but only {free} is free on the drive it writes to."

### R3. EDITORIAL, known-limitation. "Sync canceled. Nothing on this PC was replaced." See section 3.

Correct sentence: "Sync canceled. Nothing was replaced on this PC this time."

### R4. EDITORIAL. `notInLastSync` is confusing after this PC's own upload, and "only" says too much

- After an upload with an unreadable image, the result says "Not uploaded: 1 file. It stays on this PC." The next Sync without a change says "Up to date. ... It is only on the PC that made it, unless this PC has its own copy." The PC that made it is this one, but the text sounds like another. This comes at every such Sync.
- "Only" is a guess: a third PC may have a copy, and the PC that made the sync may not be able to read its own.
- It is not untrue in a harmful direction. `SyncDid` doesn't say who made the sync, so the text must cover both.
- **Correct sentence:** "The sync this PC last had doesn't include {list}. If that sync was made here, they are still on this PC. Otherwise they may be only on the PC that made it." Singular: "... it is still on this PC. Otherwise it may be only on the PC that made it."

### R5. EDITORIAL. `resolved` after a "Use" says "This PC's data was uploaded."

- **State (rare):** the person chose "Use Laptop's data", the last step failed, and the result said "One step is left. Sync again after the restart." The next Sync publishes that step and reports `resolved` with `superseding: 'published'`. `actionLine` gives "This PC's data was uploaded."
- The person chose against this PC's data, so the line sounds like the opposite of the choice.
- **Correct text:** leave the first line out in this state. "An interrupted sync was finished." is enough.

### R6. EDITORIAL. The result of a pull over an unlinked sync doesn't say what it means

- `superseded` now adds "What only the earlier sync had is no longer on this PC." (E11). `unlinked` is the same loss, also without a question, and has no such line.
- **Correct text:** after "{D}'s sync doesn't continue from the one this PC last had." add the same sentence.

### R7. EDITORIAL. Two test names say the opposite of their assertions

- `texts.test.ts`, "diverged: only what changed since the last sync is lost". Correct: "diverged: what changed here, and what is no longer in the other sync, is lost".
- `texts.test.ts`, "what a pull left out: units are missing here, the other parts were kept". Correct: "..., the other parts were kept if this PC had them".

## 1. S1 to S7, E1 to E17

| Id | Closed? | Checked |
|---|---|---|
| S1 | Yes | Names a PC for each side. It is conditional, so it also holds when the other PC has moved on. It is left out only when nothing is replaced |
| S2 | Two PCs only | R1 |
| S3 | Yes | `unchanged`, and `resolved` with `published`. A run that publishes the owed root and then pushes reports its own upload, rightly. Wording: R4 |
| S4 | Yes | An omitted file or store is never touched by the pull, so "it kept them" holds. Units are filtered out and have their own line |
| S5 | Yes in the data | True: `answerFor` sends no picks with "Use" or "Finish", and a held store that the target carries is always replaced. "Can" is right, since the target may lack the store. The line must be shown by 1e |
| S6a | Yes | `settles` are the tips in the recorded choice's `supersedes`, which is what `finish` and `mixed` "Use" really replace. A tip that came later is rightly not named |
| S6b | Yes | `mixed`, `worn`, `neutral`, and after a restore. `restored-pull` always carries `restored: 'yes'` in the engine, so its missing case in the hand-made ask can't occur |
| S7 | Yes | Section 2 |
| E1 | Yes | Passive, so nobody is blamed. True also when the root inherited what its parent replaced |
| E2, E3 | Yes | With `own-unreadable`, no tip and no readable own root, `own` is `absent` or `damaged`; both titles hold |
| E4, E5 | Yes | `emptyLose` holds for a PC without changes of its own; one with changes is asked. The question comes only without a base |
| E6, E7, E8, E10, E12 | Yes | E12 follows MC-16939 item 2 |
| E9 | Yes | "Up to date." is left out while a step is owed |
| E11 | Yes | R6 is the same gap for `unlinked` |
| E13 | In part | R2 |
| E14, E15, E16, E17 | Yes | E16 also in the stop and in the note beside a choice |

`half` is true: for the store whose write had begun, `heldAfter` makes the target the published copy. With a later change, the store choice beside the question decides.

## 2. The dropped pull

**When.** `pullStopped` drops only for `guard-declined`. It is the only new call. That code has one source: `hold.guard.check()` in `pullCommitRun`, before `pullCommitting`. The other two drops (`afterBroken`, and the recovery's own `dropped`) existed before. `acquireHold` can answer `declined` too, but only on the web; there the stop is `busy` and the pull stays.

**Before, during, after.**

| Moment | What is on disk | Next Sync |
|---|---|---|
| Crash while the question is open | pending pull, not committing | goes on without a question. Accepted: MC-16938, "A crash still continues without a question" |
| Crash after Cancel, before the record write | the same | the same. The time is very short; known limitation |
| Record write fails | old record | the run ends with that error, not with "canceled". The pull stays |
| Crash after the record write, before the stage goes | no pull, one stage folder left | `run_recover_at` calls `cleanup_stages`, which removes every stage that no pull names |
| After the drop | base unchanged, `flushOwed` set, held stores kept, added files stay | the tables start fresh |

Rust refuses a drop while committing (`order`), and the page checks both marks before it asks.

**Can the next Sync do something not chosen?** I followed each origin:
- "Use" in any question: the state still differs from the base, or there are still several syncs, so the question comes again.
- A pull without a question: this PC equals its last sync. The next Sync pulls again and, if edits are still unsaved, asks again. Edits saved meanwhile make it `diverged`.
- "Finish that sync" on `restored-pull` and `neutral`: the record keeps the store mark from before, and a restore or the earlier commit has changed it. So `restoredSince` is true, and no row uploads without a question.
- A replaced "Keep" choice: `begin_pull_over` hands its mark to the record when it has none, so a restore is still noticed.

**The replaced push and its packs.** The push is gone at `pullBegin` and does not come back. After the drop the record names none of its packs. This settles what fix1.md left open:
- `need` counts a pack only when a sync names it or the pending does. A later "Keep" therefore uploads those parts **again**.
- The old packs stay in the folder unnamed. The sweep may delete them after they were seen unused for 7 days, and the finding has stood for 1 more. A pack with the whole copy of a half-written store stays protected.
- Cost: time and space, no data. MC-16939 accepts repeated transfer.

**The new `phase('check')` after a dropped pull.** Right for all three:
- Plugin storage: the guard does nothing at `check`. It stays closed until `upload` or the end of the run, as before.
- Cover: `needsPage` stays true from `pull`, so the page stays covered.
- Card: there is none, and only the step number moves. The pull screen stays until `upload` opens a new card. If nothing is to be done, it shows until the result. Harmless.
- The name of the PC is tried again only if saving it had failed.

## 3. "Sync canceled. Nothing on this PC was replaced."

**It can happen:**
1. "Use Laptop's data". The commit lands, and the app ends before the record says so (a crash, or the stop `unconfirmed`).
2. After the restart Laptop's characters are here. The person edits something, which is saved.
3. Sync. The local manifest is no longer the target's, so `classify` gives `neutral` with `restored: 'possible'`.
4. "Finish that sync", some edits can't be saved, Cancel.

The message is then true for this press and untrue for the PC: Laptop's data replaced this PC's in step 1. It is rare, and the dialog of step 3 had just said that the app can't tell. The next Sync names the replacement ("... or an interrupted sync"), and nothing more is lost. So EDITORIAL.

`restored-pull` over a pull that had landed is similar: that pull replaced data before the restore.

**Smallest correction:** "Sync canceled. Nothing was replaced on this PC this time." It is true in every state, because the guard is asked before the commit. No code is needed.

`unsavedText` ("If you cancel, nothing is replaced, and the next Sync starts over.") speaks of what Cancel does, and is true.

## 4. Tests: what still survives

By reading; none was run.

| Mutant or gap | Result |
|---|---|
| no drop; drop at any stop; drop while committing or landed; no `check` after the recovery's drop | killed by T1-DECLINE and T1-WATCH |
| loss sentences, named and unnamed; the last sync in "Keep"; `settles` | killed: written out in English |
| who removed something in `diverged` | **no row has a third PC**, so R1 passes every test |
| low-space side after a broken or unfinished pull | **survives.** The flow test scripts its own phases; none is the engine's order for "Keep" there (R2) |
| "Finish that sync" on `neutral`, then Cancel, then the next Sync | not tested; only `restored-pull` is. By reading, it asks. Rare, not required |
| "Use" after a dropped pull with packs, then "Keep" | the parts are sent again; no test says so. Not required |
| `resolved` with `published`: the first line | only the last line is checked (R5) |
| `storesNote` | the text and its condition are pinned; nothing yet shows that a dialog displays it (1e) |

## 5. Default answers

- **Cancel first:** yes, by type (`[CancelOption, ...]`), in `optionsFor`, and as its own field in both prompts of a run. In the flow, any reply that is not an explicit choice or confirmation ends as Cancel.
- **Store choices:** "Decide later" is preselected beside another question, and nothing is in `held-store`. Safe.
- **Marked as destroying:** "Upload the empty data" and "Discard changes". "Use", "Finish that sync", "Keep" and the store picks are not marked, but say their loss beside the button. I agree with the plan and the first review.
- **Not provable here:** focus, Enter and Escape. The components don't exist at this commit; this stays with 1e, as does showing `storesNote`.

## Maintainer questions

1. (policy-conflict) **Cancel at "Not enough free space." when a pull is resumed.**
   - Steps: "Use Laptop's data", the download stops (for example, the disk is full), Sync again, "Not enough free space.", Cancel.
   - The first time, this question comes before anything is recorded, so the next Sync asks again. On a resumed pull the old choice stays. The next Sync with enough space replaces this PC's data without a question, if this PC's saved data hasn't changed. Nothing on the screen says so.
   - MC-16939 settles only Cancel at unsaved changes. This behavior is older than this diff, and the person did choose that data once.
   - Should this Cancel also drop the pull? I would say yes, for one meaning of Cancel; the cost is a small engine change. It does not hold this commit.

## Known limitations, one line each

- A crash in the moment between Cancel and the record write: the next Sync goes on without a question.
- The name in "This PC now has {D}'s data" comes from the last answer (already named in the first review).

## Non-blocking improvements

- None beyond the corrected sentences above.

## Evidence and artifacts

- Read at the commit: `syncFolder/{texts,answers,screens,flow.svelte}.ts`; `en.ts` (`syncFolder`); `sync/` `syncRun`, `pullCommit`, `pullRecovery`, `syncCases`, `heldSides`, `pageDeps`; parts of `syncPull`, `syncPush`, `syncDiff`; `rtbRestoreHold.ts`, `UnsavedGuard`; Rust `pull.rs` (begin, drop), `base.rs` (begin, drop, advance, land), `stage.rs` and `push.rs` (stage cleanup), `view.rs` (`need`), `gc.rs` (header and protected packs); the tests `texts`, `loss`, `syncWatch` (the diff), `flow` (low space and unsaved), `syncScenes` (parts); `Agents/mc/syncui.md`; `S7-copy-r1.md`; gates.md "What may block a change".
- Read as claims: `fix1.md`, `copy-fix1.md`.
- Not read: `setup.ts`, `hostState.svelte.ts` and their tests beyond the diff list; the five failing set-up tests that fix1.md reports were not checked.
- Not executed: everything. R1, R2 and R5 can each be shown with one test on the existing fake.
- Artifacts: this file. Copies of three source files were written to the shell's temporary folder for reading, and one next to this folder's reports was removed again. Nothing in the repository was changed.
