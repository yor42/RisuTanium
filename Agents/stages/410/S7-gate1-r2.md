[REJECT]

# Gate 1, round 2: PLAN-S7 r2 (#2587, #410 stage S7)

Snapshot: worktree the ticket worktree, HEAD 887e97acf, plus the untracked `PLAN-S7.md` (r2), `S7-gate1-r1.md`, `S7-size.md`, `Agents/mc/syncui.md`. Everything below is source reading and reasoning. No test, build or server was run, and nothing was reproduced.

## Summary

- The pull guard is sound. F1, F2, F3, F4, F6 and F7 are closed. I found no new way to lose saved data by normal use and no stuck app.
- F5 is not closed. The new wording says that the sync with `relation` `own` was made by this PC. After any pull it was made by the other PC (F8).
- The tests do not pin two properties of the new gate: the count after a write that waited, and the release after a thrown error (F9).
- Both corrections are small (texts, one fixture, a few assertions). The mechanism stays. No engine change, no new-risk hold, no maintainer question.

## Findings

### F8. SUBSTANTIVE, defect, fix-in-this-PR: the "own" texts present another PC's sync as this PC's (continues F5)

- **Contract:** AC8 (a dialog that can lose data names what, on which PC); T1-COPY "device and time of every replaced sync".
- **Mechanism:**
  - `own` means "this PC's base" (`relationOf`, `syncCases.ts:43-46`), not "made by this PC".
  - A landed pull makes the pulled sync the base: `snap_id: snap` from the pending pull (`rust/base.rs:846-884`). From then on the tip with relation `own` carries the other PC's device name.
  - USE-OWN says "Use this PC's last sync", "This PC goes back to its own last sync". OTHERS lists the same tip as "this PC's last sync ({T})". Neither shows the device. `{T}` is the time the other PC made it.
- **Steps (three PCs, which the plan names as the normal scope):**
  1. Laptop syncs L1.
  2. PC A syncs and takes L1. A's base is now L1.
  3. PC C had not received L1 yet and syncs C1.
  4. A presses Sync. The case is `competing` with the tips L1 (`own`) and C1 (`newer`).
- **Likelihood:** occasional. It needs three PCs and one sync made before delivery, the same path as F5.
- **Expected:** A sees that one choice is Laptop's sync L1, and that "Use C's data" replaces Laptop's sync.
- **Predicted:** the dialog never names Laptop. "Use C's data" says "The other syncs in the folder are replaced too: this PC's last sync ({T})".
- **Lost:** a person who picks C's data gives up Laptop's newest work without being told. At its next Sync, a Laptop without changes takes C's data without a question (`tableT`, `chose` and not dirty). The folder keeps nothing to restore from.
- **What is right:** "Everything that changed on this PC since then is lost" is true for this PC. MINE is right to leave the base out, because its data goes on in this PC's data.
- **Why the tests miss it:** `syncedWorld()` builds A's base by a pull of B's snapshot (`syncNativeFake.ts:2936-2945`), so the planned own-tip scene has exactly this shape. T1-COPY would then fix the wrong text. The Fake also gives a run the one label `Test PC` (`:2434`), so a test cannot see the difference unless the labels differ.
- **Closure:**
  - Every text for a tip with relation `own` (button, USE-OWN, OTHERS) shows the device that made it, and says "made by this PC" only when that is so.
  - T1-COPY and T1-ANSWERS have an own-tip scene in which the base was pulled from a PC with another name, and one in which this PC made it.
- **Advisory fix:** `TipChoice.device` already carries the name, so the ask does not change. For example "Use the sync this PC last had", "Made by {D}, synced {T}", and in OTHERS "{D} ({T}), the sync this PC last had". This also stays true for two PCs with one name.
- **Same misreading, wording only:** OWN-GONE ("This PC's own last sync"), the `ownUnreadable` line and the title of `own-unreadable`. "The last sync of this PC" is enough there; drop "own".

### F9. SUBSTANTIVE, verification-gap, fix-in-this-PR: the gate's count after a wait, and its release after a throw, are not tested

- **Contract:** AC3b (other work in flight still stops the pull); plan section 4, "takes it again before it runs" and "in the `finally` of `syncOnPage`, however the run ended".
- **Surviving mutants:**

| Mutant | Effect | Why no planned test fails |
|---|---|---|
| The write does not take its count again when it resumes | `handleCall` still ends its own count (`factory.ts` `finally`), so `pluginBridge` stays at -1 for the life of the page. `anyChokePointInFlight()` adds the four counters and tests `> 0` (`busyActions.ts:243-245`), so one real asset, inlay or plugin write is invisible to every later pull, `.rtb` restore and `.bin` import | T1-FLIP (b) checks only that the write runs and the plugin gets its answer. T1-FLIP (c) starts from a clean count |
| The pause sets the count to 0 instead of giving back one | other plugin calls in flight are hidden while a write waits | T1-FLIP (c) does not say that a write waits at the same time |
| Leave runs after the `await`, not in a `finally` | after a thrown error every plugin save on the page hangs and `restoreInProgress()` stays true, so imports are refused until a restart | T1-LANDED lists stops and `ask`, no throw. `syncRun` does rethrow what is no stop (`syncRun.ts:181, 195`) |

- **Reachable:** a pull that ends without landing while a plugin write waits. That is occasional and is the plan's own motivating case. The plan describes the right behavior; only the proof is missing. The contract is critical because a negative count lets a commit through beside real work.
- **Lost if it slips in:** in the first two rows, a commit that replaces the store beside a running write.
- **Closure:**
  - T1-FLIP asserts `chokePointInFlight('pluginBridge')` at 0 while the write waits, 1 while it runs after the release, and 0 after it succeeded and after it failed.
  - T1-FLIP (c) runs with a waiting write present beside the other work, and once more after a run that had released a waiting write.
  - T1-LANDED has a run that throws before landing (everything is open again) and one that throws after landing (everything stays closed).
  - Three mutants for this are added to the list.

### Editorial

- **E9. EDITORIAL:** a landed page can also end as `internal` (`pullCommit.ts:632, 646`), `base-damaged`, `newer`, `flush-failed` or `session-gone`. The flow rightly shows the restart screen, but 6a has only the "Sync again" form for them. Let every other code on a landed page use `landedUnsure`.
- **E10. EDITORIAL:** `competing` can be asked with a single tip, when this PC's own last sync is damaged and the tip is unlinked (`syncCases.ts:399`). The title "The folder has more than one current sync" is then wrong. Rare.
- **E11. EDITORIAL:** plan line 168 says that nothing is lost when the finish of an old pull stops. That holds for the next recovery, but not for a later Keep mine in `worn`, see Known limitations. Narrow the sentence.
- **E12. EDITORIAL:** the DESIGN line on the restore point (5.3 step 5) asks for the mention "where restore points are shown", not in a sync dialog. The plan's reason argues against a sync dialog. The drop is still fine, see question 9, but the reason needs correcting. The PR 1 limitations should also carry DESIGN's own line "Each pull rotates one local `retained` restore point".

## Maintainer questions

None.

## Non-blocking improvements

- When the finish of an old pull stopped after it had written something, keep the plugin gate closed and show the restart screen. It is the rule of a first pull, and it removes the first limitation below. Cost: one restart in a rare case.

## Known limitations (no action needed)

- An old pull is finished, one file fails in two recoveries, and the user picks Keep mine in `worn`: a plugin that still holds its old value can write it between the runs or once `phase('upload')` opens the gate, and it goes up as this PC's data. It needs a crash and a file that keeps failing at the same time.
- `mixed`, "Your other changes stay": a store whose write had begun at the crash is always written again without being listed (`pullRecovery.ts:392-395`).
- A question about an unfinished pull is formed while the gate is closed. A new value that a plugin wrote meanwhile lands right after it, so the first "Use" or "Finish" comes back once with "Something changed since you chose".
- After a finished old pull or a store write-back, a reply that waits for a plugin's write never ends. The restart screen is up by then.

## Answers to the nine questions

1. **Pull guard: yes on every path.**
   - Normal pull: `phase('pull')` is before `overOf`, `pullPrepare` and the first write. `prepare` compares state and held stores with the decision (`syncPull.ts:543-547`), so a write before the take ends as `saved`.
   - Old pull: before `pullRecover`, so before `judgeItems`. "Finish" and "Use" of another sync go through `Run.pull`. "Use the synced versions" is covered before `pullUseNamed`.
   - Write-back: between `flush` and the last look at the store. Correct order.
   - Released or kept: `pageHoldsLandedPull()` is set before every stop after the commit (`pullCommit.ts:619, 624`). For `null`, `finishLanded` sets it first and runs in a `finally` after `afterAdvance`. `publishSuperseding` does not go through `publishBuild`, so no `upload` phase opens the gate between the advance and the mark. The rule is right for a throw too, but untested (F9).
2. **`pauseChokePoint`: the design is right.** One call holds one count: the chunk transfer applies to database writes only, and both storages are reached only through the bridge. A stopped plugin's waiting write still settles its count. A write that never runs keeps the count given back, which is right on a page that must restart. Readers of the count: `backupWorkGuard.ts:26`, `characterPutBack.ts:213`, `modulePutBack.ts:215`, `fastForward/index.ts:178`. The last three also ask `isBusy()`, which is true during a Sync. See F9 for the proof.
3. **Nothing gets stuck.** A reply that waits makes the commit refuse, then Leave frees it. The save loop, `saveFirst`, the vector hold and `dbWriteLock` never wait for a plugin. The write turns of `pluginWriteTurns.ts` cover database writes only and never wait for a storage write. Closing the window goes through the save handshake with its watchdog. Unloading a plugin stops waiting after 1 second. The restart asks no plugin.
4. **A write let through later.** A first pull that did not land has replaced nothing. After a stopped finish, a written store that goes back to the old value is written again (`now === preOid`), and any other value is asked about. After a failed write-back the entry stays and the store is asked about. Remaining case: first known limitation.
5. **Awaiting `phase`: no gap.** `pull` and `store` come before their checks. `upload` comes after the mark check, but a restore cannot start during a Sync, and sealing reads each changing item again. No hold or session has a time limit that this could use up. Saving the PC name at `phase('check')` works during a session (`record.rs:291-300` refuses only pick and forget).
6. **`yielded` and dialog 17: no state without a control found.** Confirms and errors have buttons. Wait and progress alerts have none, but the ones that can still run beside a write-back end by themselves, since none waits for the closed lock without a bound. The text of dialog 17 is true: nothing is replaced before the commit, and unsaved edits are not in any restore point.
7. **Loss sentences:** right for all cases as far as this PC's loss goes, empty lists and two PCs of one name included. An own tip never discards more on this PC than USE-OWN says: assets, inlays and stores left out of a sync stay on this PC. The attribution is wrong (F8).
8. **Tests:** T1-PLUGIN-OLD, T1-ALERT, T1-UNSAVED, T1-LOSS and P1-4 can fail for their fault. P1-4 (d) is a valid base run. Survivors: F9. T1-COPY would fix a wrong text: F8.
9. **Restore point mention:** dropping it is acceptable. It is a DESIGN line, not a ruling, and no text claims the opposite. The other rulings and obligations are met; AC8 is open through F8.

## Answers of r2 to round 1

| Finding | Result |
|---|---|
| F1 | ACCEPTED, with the added assertions of F9 |
| F2 | ACCEPTED |
| F3 | ACCEPTED |
| F4 | ACCEPTED |
| F5 | NOT ACCEPTED: the own tip has its own wording now, but the wording is wrong after a pull (F8) |
| F6 | ACCEPTED |
| F7 | ACCEPTED |
| E1 to E8 | ACCEPTED (E2: see E12) |

## Simpler path (MC-777, advisory)

None found for the mechanism. One guard with one rule for every end is the simple form, and the second rejection does not come from the structure. For F8 the simpler text is also the correct one: always show device and time, for every sync, and add "the sync this PC last had" to the base.

## Evidence

- Read in full: the plan r2, the round 1 verdict, `Agents/mc/syncui.md`, `syncRun.ts`, `pullRecovery.ts`, `heldSides.ts`, `syncCases.ts`, `syncAsk.ts`, `syncSupersede.ts`, `rtbRestoreHold.ts`, `backupWorkGuard.ts`, `restoreInProgress.ts`, `busyActions.ts`, `devSyncSandbox.ts`.
- Read in part: `pullCommit.ts` (from line 90), `syncPull.ts`, `syncPush.ts`, `syncSides.ts`, `storeImport.ts`, `storeRestore.ts`, `alertTask.svelte.ts`, `TaskHost.svelte`, `AlertComp.svelte`, `App.svelte`, `alertBack.ts`, `factory.ts`, `v3.svelte.ts`, `pluginSafeClass.ts`, `pluginWriteTurns.ts`, `vectorPersist.ts`, `quitHandshake.ts`, `commitWait.ts`, `rust/base.rs`, `rust/record.rs`, `syncNativeFake.ts`, `syncRunAnswers.test.ts`, `syncRun2b.test.ts`, DESIGN 5.3, `STAGE_HANDOFF-S5.md`, `Agents/mc/sync5.md`, `gates.md`.
- Executed: read-only `git status`, searches, and a diff of r1 against r2. Nothing else.
- Artifacts: this file only. The repository was not changed.
