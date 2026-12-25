STATUS: DONE (part 1 of commit 2b; everything left uncommitted in C:\Projects\RisuTanium\.claude\worktrees\sync5)

## Summary
Items 1, 2 and 3 of STAGE 2b, their item-5 rows, and C2, C5, C10, C13 (behaviour), C14 and C15 are implemented. Item 4 (held stores) is not: no `heldSides.ts`, asks, builds or write-backs. All 35 test files of src/ts/drive/sync/tests pass (1504 tests). S5-RL1 to RL4 fail by assertion on 34f043794. `pnpm check`, build and cargo were not run (excluded by the brief), so TypeScript types are unverified by a compiler. No mutants were run (left to the next dispatch, per the brief).

Two things to read before anything else: "Observations outside scope" (an in-app restore of a manifest committed by a sync pull throws) and "Deviations".

## Structure
- `pullRecovery.ts` (rewritten): `recover` loops over `classify` (returns one Step: restart, drop, resume, uncommit, land, ask, finish) and acts. `resumeStep` is R3/R4. `finishFromStage` is R10 to R12. Exports `pullRecover`, `pullUseNamed` (use on mixed), `halfWrittenStores`. `RecoverInput` gained `view?` and `afterAdvance?`; `targetValid` is now optional (devSyncSandbox.ts, not writable, still passes it; one existing test uses it as a veto). Ask result: `ask: 'restored-pull'|'neutral'|'mixed'`, `items`, `restored`.
- `syncSupersede.ts` (new): `supersedingChoiceOf`, `publishSuperseding`, `supersedeLanded` (the hook; C5 is `settledElsewhere`), type `Superseding`.
- `syncRun.ts`: `unfinishedPull` -> `recovered` (one handler for pullRecover and pullUseNamed outcomes), `recoveryQuestion` (ask and answer, `worn` included), `keepMineOverPull`, `stillOwed`/`publishOwed` (D9 in a later run), `afterAdvance`, `brokenOf`; `targetStands` and `PICK_CASES` removed.

## Seams for part 2 (held stores)
1. `syncRun.recoveryQuestion`: `askOf({... stores: [], held: {} })`.
2. `syncRun.recoveryQuestion`: `answer.act === 'stores'` stops `internal`; `question()` still stops `internal` on `finish`/`stores`.
3. `syncRun.recoveryQuestion`: `halfWrittenStores(...)` non-empty on a LANDED pull stops `internal` for mine, finish and use (not for use on mixed, which writes the items). Nothing is written.
4. `syncRun.recoveryQuestion` options: `held: record.heldSides` (only if non-empty), `expect: { state, held: {} }`.
5. `pullRecovery.resume`: passes `record.heldSides` unchanged; `resumeStep` compares each held store with `pre.sides` (R3).
6. `syncRun.question` and `tables`: pull `expect.held: {}`, `changedStores: false`.
Not reachable today: nothing writes `heldSides`, so seam 3 fires only for a half-written started side.

## Where each plan item and C item is
- Item 1 (R table): `pullRecovery.classify` / `resumeStep` / `finishFromStage`. R3 is one `pullBegin` over itself.
- Item 2: `syncRun.recoveryQuestion`, `keepMineOverPull`, `pull(..., recovering)`; gone target through `askOf`/`answerStands` as they stood; worn from the stop's `offer: 'keep-mine'`.
- Item 3: `syncSupersede.ts`; `LandedContext.afterAdvance` and `CommitRunInput.afterAdvance` in `pullCommit.ts` (`finishLanded` in a `finally`); `pullCommitting` passes the root's `supersedes`; `syncRun.tables` for a later run.
- C2: no validity check in the landing run; a later run uses `choiceValid`. The arm names its cut (after `pullAdvance`). The DESIGN amendment text is not written (not a writable file).
- C5: `settledElsewhere`; one test.
- C10: `SyncAsk.namedUse?` set by `askOf` on `mixed` with a target (option shapes unchanged).
- C13: `recovering.unbegun` when `began !== true`; `afterBroken` drops only when began. Row: S5-FINISH (vi).
- C14: `damagedRecord(seen, broken)`; row "C14" in syncSupersede.test.ts.
- C15: five slot commands of `tauriSyncNative` go through `command()`; `not-bound` and `marker-not-ok` added to `PushStopCode`, `PullStopCode`, both STOP_CODES sets and both arm records as `unchanged`.

## C15 callers of the slot commands (bare string before, SyncNativeError now)
- `syncKeys.unlock` (`slotsList`): the error propagates; `syncRun`/`pullRun`/`pushSnapshot` used to see a non-stop and reject, now they answer the stop.
- `syncKeys` prune after open and rewrap (`slotsPrune`, `slotPublish`, readback `slotsList`): bare `catch`, unchanged.
- `initFolder` (`initBegin`, `initCommit`): errors propagate; no production caller.
- `devSyncSandbox.roots` just rejects; its pull/push go through the runs.
No caller compared the string.

## Tests per row
syncUnfinished.test.ts: S5-RL1..RL4, S5-RESTORE (Table R arms, plus one unit-edit arm), S5-FINISH (Cancel, finish, mine, gone, (i) to (vi)), S5-NEUTRAL, S5-MIXED, S5-GONE-USE, S5-GONE-LOSER, S5-GONE-CLASS.
syncSupersede.test.ts: S5-THEIRS2 (incl. C2, C5, omitted ref, no flush under the hold), S5-S-FAIL, S5-S-REPAIR, S5-S-TABLE, S5-BASE-LOSER, C14.
syncNative.test.ts (new): C15.
No listed row needed a held store, so none was left out for that reason.

Partial coverage inside rows (for the next dispatch):
- S5-RESTORE: lower `seq` only for a not-committing pull.
- S5-FINISH: `neutral` exists only from committing; `restored-pull` finish and mine from all three phases; Cancel from pending (restored) and committing (neutral) only.
- S5-MIXED: no arm where a recorded choice's S follows the use.
- S5-GONE-USE: crash before/after the one record write only from a not-committing pull.
- S5-GONE-LOSER: no arm "the old choice named t as a loser: t not in X"; no second world.
- S5-S-TABLE: asserts a non-empty table and the named restore, not leaf-by-leaf equality.

Helpers added to syncNativeFake.ts for reuse: `resave`, `cutSync`, `cutPull`, `targetWorld`, `CUT_AT`, `unknownCommit`, `bulkCommitThenKill`, `currentManifestKey`, `restorePointOf`, `storeCopy`, `finishAnswer`. Nothing the fake answers changed, so there is no Rust correspondence to check.

## RL reds on base 34f043794
Scratch copy by `git archive` at %TEMP%\risu-b715\sync5\impl2b1\base: base fake plus `editPreset`, `manifestBodyOf`, `restoreManifest`, `cutPull`, `unknownCommit`, `folderSnapshot` and the save/restore `commitManifest` copied from the present fake; the four describe blocks in `rl_base.test.ts`. The node_modules junction was removed with non-recursive `rmdir`.
- RL1: `expected 'pulled' to be 'ask'`
- RL2: `expected 'pulled' to be 'ask'`
- RL3: `expected null to match object { kind: 'pull', ... }`
- RL4: `expected { kind: 'ask', ask: 'neutral', ... } to deeply equal { kind: 'dropped', interrupted: true }`
Log: ..\impl2b1\rl_base.log. All four pass on the tree.

## Changes in older tests
- pullRecovery.test.ts r2 (a) and r3 (h): no `pullDrop` before the resume (plan).
- pullRecovery.test.ts r2 "resume stops at step 1": its target is gone, so it now asserts `dropped`, no begin, pending null (plan). Added one row so a resume that stops at its begin (`failAt('pullBegin','io')`) stays covered.
- syncRunAnswers.test.ts S5-MAP "Use on join or competing stops internal": now asserts the pull of the picked sync (final rule).
- syncPullRows.test.ts AS2: `peerCommit` (a restore stamp) replaced by the new `resave` (ordinary save). The plan says rows using `peerCommit` only look at the moved `seq` and stay; this row also recovers, and by R2 a restore asks. The test's own title says "a save"; its assertions are unchanged.
- syncRunMarks.test.ts and syncCases.test.ts: unchanged.

## Deviations and readings
1. Later run that publishes S and has nothing else to do reports `action: 'resolved'`, `resumed: true`.
2. A failure at `pushVerify`/`pushAdvance` leaves S's root in the folder; the next run adopts it through `recoverPending` (before any table), so that run reports `superseding: null`, not `published`.
3. In a later run, a repair failure is an ordinary stop; only `publishSuperseding` failures end as `done`/`pending`.
4. Half-written store on a landed pull also stops finish and use (not only mine), writing nothing. Part 2 replaces this.
5. `commitDurable` before Keep mine only on `neutral`, as the table states.
6. An interrupted finish from `neutral`, met by the next run, names `restored: 'yes'`: the interrupted pull's own commit stamped the store and no record took that mark. It follows from the tables as written; the plan states the restore only for `restored-pull`. Worth an orchestrator look (wording shown to the user would claim a restore that did not happen).
7. S5-THEIRS2 "with the real dbWriteLock held": not used; the row injects a `flush` that throws while the fake hold is held.
8. The `worn` offer stays on the stop inside pullRecover (S4b-GS and syncPullRows unchanged); syncRun turns it into the ask.
9. S5-FINISH (iii): the recorded choice is checked through the begin's body, because a cut with a sync outside X correctly drops the pull in the next run.

## Observations outside scope
- A manifest committed by a sync pull can name one unit key for many shards (seen: 14 of 16 `shards` entries share one `store2/s-...` key; the profile before the pull had none). `Committer.restore` over such a retained manifest throws `RangeError: ... appears twice in one step` from `checkTree` -> `readUnits` (storage/store2/commit.ts). Seen with the memory backend in this test world; `checkUnitKeys` is in backend/types.ts, so the other backends likely reject it too (not verified). If real, the in-app restore point made after a sync pull cannot be restored. Not touched; needs an investigation and probably its own ticket. It may also occur for manifests written by other writers (not checked).
- devSyncSandbox `recover` still opens no view before recovering, as before.

## Commands and final results
- `node node_modules/vitest/vitest.mjs run <5 files> --maxWorkers=2`, 7 batches of 5 over all 35 files of src/ts/drive/sync/tests: 104, 217, 173, 198, 334, 178, 300 passed (1504), every batch exit 0. Full log: ..\impl2b1\all.log. Run after the last edit and after line endings were normalised.
- `git diff --check`: no output. All changed and new files are fully CRLF (a `sed -i` had stripped CR from three test files during the work; they were converted back and checked).
- Not run: pnpm check, build, cargo, mutants.

## Added lines (limit for all of 2b: 5,660)
Production: 651 (pullRecovery 272, syncRun 215, syncSupersede 127, pullCommit 19, others 18).
Tests: about 1,310 (new files 1,160; fake and older tests 149).
About 1,960 so far. Part 2 is not expected to pass the limit.

## What the next dispatch must know
- Fake snap ids and any forged id must use the alphabet 0-9a-v: an id with `w` makes a choice unparsable silently.
- `unitEdit`/`editPreset` default to an ordinary save; `peerCommit`/`restoreManifest`/`editPreset(..., 'restore')` stamp a restore.
- A restore point for tests: the key captured before the first pull (`currentManifestKey` then `restorePointOf`); a pulled manifest cannot be restored (observation above).
- A crash inside `pullCommitRun` or the S hook surfaces as an `internal` stop, not a thrown CrashError; use `cutSync`, not `killedSync`.
- `after:pushBegin` etc. leave the hook through `finishLanded`.
