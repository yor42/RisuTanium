DONE: item 4 (held stores) is written; all 36 sync test files pass (1561 tests). pnpm check and mutants were not run.

# S5 impl 2b part 2 (held stores)

## Summary
- Worktree C:\Projects\RisuTanium\.claude\worktrees\sync5, branch claude/sync5-cases, HEAD 7f21659c5, everything uncommitted.
- Caveat: no mutant was run (MS35-39 and MS43-49 belong to the later dispatch), so "each row can fail for its defect" is by construction and not proven.
- Caveat: the coordinator's type check has to be run again. I did not compile.
- One point needs an orchestrator reading (plan E2 against item 2 on commitDurable), see Deviations.

## Structure
- New `src/ts/drive/sync/heldSides.ts`: state of an entry, `heldInput`, `heldAfter`, `decidedEntries`, `heldReport`, `findHeldCopy`, `writeBackHeld`.
- Changed: `syncPush.ts`, `syncPull.ts`, `pullRecovery.ts`, `syncRun.ts`.
- New `tests/syncHeld.test.ts` (47 tests at first green run, 48 with the added broken-store arm).

## Item 4, rule by rule
- Values whole / broken / changed: `heldStateOf`, `sideValueOf` (heldSides.ts).
- Entries after a landed pull: `heldAfter`; `heldEntriesOf` (pullRecovery.ts) picks the record's entries or computes them.
- Whole copy, and whether it can be had: `findHeldCopy` (bytes cache, then local closure and locate, then the pull's stage, then the folder; verified against the target oid).
- `buildLocal` takes the entries as a required argument (syncPush.ts). Broken and changed entries are built at the target from a `held` source; a gone target gives the unreadable sentinel. Publish preloads held bytes before `pushBegin`.
- A pull sees the real value: `BuiltSide.real`, used by `prepare` (syncPull.ts) and by resume comparison (`resumeStep`, which now reads the view before the build).
- `held-store` and `stores` on every ask, and every answer: `standing`, `recoveryQuestion`, `tables`, `question`, `settleStores`, `keepMineOverPull`, `publishChoice` (syncRun.ts).
- `fingerprint.held` and `expect.held`: syncRun.ts; checked in `prepare` (result `saved`).
- Write-back at the end of a done run that did not pull: `writeBackHeld`, applied by `withWriteBack`; `SyncDid.held` reports it; a restored store calls `finishLanded(null)`.
- Part-1 seams: the interim stop on a half-written store is removed (`halfWrittenStores` is gone) and Keep mine over a landed pull passes the store answers.

## Rows and tests (tests/syncHeld.test.ts)
- S5-HELD-ROOT: the two root tests.
- S5-HELD-PEER: second PC takes the root.
- S5-HELD-GONE: stage, pack no root names, gone everywhere, changed and gone.
- S5-HELD-RETRY: success, failure, kill, changed store with an ask, broken store with an ask (added), write between read and write, vector flush failure.
- S5-HELD-ASK: (a) restore cases, now with a real side restore through `applySideAction`, and the no-restore guard; (b) own base, above base, competing, rollback, publish, resumed keep mine.
- S5-HELD-ANSWER: both moments by both choices; undecided, empty answer, kill, cancel, written again, use refused.
- S5-HELD-MOOT: finish, finish killed, use, target without the store.
- S5-HELD-PULL: broken, equal value, resumed, not resumed, expect.held.
- S5-ANSWER (k): the store question.

## Part-1 coverage gaps
- S5-RESTORE: added the committing arm for a store whose `seq` went back (syncUnfinished).
- S5-FINISH: added Cancel from committing and landed restored-pull. Finish and mine from all three phases already existed. A neutral question exists only from committing, so no further phase applies (my reading of the code).
- S5-MIXED: added the arm where the recorded choice's S follows the use.
- S5-GONE-USE: the one-record-write test now runs from pending, committing and landed.
- S5-GONE-LOSER: added the arm with the gone target named and the used sync not superseded, plus a joining PC that sees one tip.
- S5-S-TABLE: the S table is now compared whole against a table built from the store, not only non-empty.

## Changes in older tests
- pullCommit, syncPullRows, syncRun, syncRunMarks: `NO_HELD` added as the new required argument of `buildLocal`.
- syncNative.test.ts: `slotsPrune([])` to `slotsPrune('s')` (coordinator fix 2).
- syncSupersede.test.ts: `table.size > 0` replaced by table equality (stronger).
- syncUnfinished.test.ts: the one-write `test.each` extended from 2 to 6 rows with a longer title; new arms; `resave` import.
- syncNativeFake.ts: not changed by this dispatch.

## Coordinator type errors (both fixed)
1. syncPull.ts, held store made `replacing`: the set is now `new Set<string>(...)`; no cast. I found no other instance of the pattern by reading; heldSides.ts narrows with `isSyncedSide`.
2. tests/syncNative.test.ts: `slotsPrune('s')`.

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncHeld.test.ts src/ts/drive/sync/tests/syncUnfinished.test.ts src/ts/drive/sync/tests/syncSupersede.test.ts --maxWorkers=2`: 152 passed.
- All 36 files of src/ts/drive/sync/tests in batches of at most 5, after the last edit: 104, 217, 173, 232, 263, 232, 328, 12 = 1561 passed, every batch exit 0, memory above the thresholds before each. Log: %TEMP%\risu-b715\sync5\impl2b2\all.log
- CRLF on every changed and untracked .ts file: no mismatch. `git diff --check`: no error (only the LF/CRLF notice for S5-dispositions.md, a part-1 edit).
- Not run: pnpm check, build, cargo, mutants.

## Size
Added lines by `git diff --numstat` plus untracked .ts files (changed lines count as added), 2b total without documents: about 3,190 (production about 1,120, tests about 2,070). Part 1 was about 1,960, so this part is about 1,230. Limit 5,660.

## Deviations and readings
- A held store that classifies as equal is forced to `replacing` in syncPull.ts, because pullClasses.ts was not writable.
- If the store's value moved between the read and the write, write-back reports `changed` and leaves the entry.
- Done runs with `superseding: 'pending'` also write back.
- Pre-existing files of part 1 were edited in place; nothing of part 1 was reverted.

## Observations for the orchestrator (not changed)
- Plan E2 says commitDurable is required over a committing or a landed pull; the 2b item 2 table and the part-1 code require it only for `neutral`, so a committing restored pull is not gated. Please settle which is meant.
- A side unreadable at decision time has `preOid` null, while recovery reads `'unreadable'`, which differs from null, so it is judged mixed. Older than this change, but held stores reach it more easily.
- Restoring a restore point made by a sync pull still throws (the part-1 observation; inv-restore.md). The fix is outside my allowed files and I did not touch it. Context copied in at spawn mentions a choice about where it goes; it is not part of my brief, so it needs its own dispatch.

## Next dispatch
- Still to write: S5-VALID, S5-W2, S5-MARK2, S5-BROKEN-LIST, S5-ASK-LIST, S5-RESTART, S5-MAP2 and the remaining 2b arms; run all mutants.
- `buildLocal` now requires a `HeldInput` (`NO_HELD` in tests).
- Forged snap ids in fixtures must use 0-9 and a-v; other letters give `bad-request`.
- syncHeld.test.ts helpers: `halfWritten`, `keptMine`, `above`, `dropObject`, `peerTakes`, `restoredOver`, `restoreSideStore`, `aloneAsked`.
