# Commit 2a part 2: the run (#2585, #410 S5, PR 2)

Status: DONE for the brief's six scope items. All 30 test files in `src/ts/drive/sync/tests` pass. Type check not run (excluded), mutants not run. Everything is uncommitted.

## Structure of `syncRun` and its seams for 2b

File: `C:\Projects\RisuTanium\.claude\worktrees\sync5\src\ts\drive\sync\syncRun.ts`.

- `syncRun()`: `pageHoldsLandedPull` -> `restart`; then `withBusy('sync')`, `deps.flush()`, `withSyncSession`; `newer` and `set-up-twice` call `session.discardOnClose()`.
- Exports: `SyncDeps` (= `PullDeps`), `SyncRunInput`, `SyncStopCode`, `SyncStop`, `SyncNotice`, `SyncDid`, `SyncResult`.
- `PULL_STOPS` and `PUSH_STOPS`: one explicit arm per stop code.
- `Run.look` (view and record reads), `Run.rows` (damaged record, the one recover, reread, pull pending, else `tables(null)`), `Run.standing` (store mark, table, local build), `Run.damagedRecord`, `Run.tables(broken)` (D9 and Table T), `Run.question`, `Run.publishPlain` / `publishChoice` / `publish`, `Run.pull`, `Run.pullStopped`, `Run.afterBroken`.
- Seams for 2b: `Run.unfinishedPull` and `Run.targetStands` and `Run.recoveryQuestion`. This is where today's `pullRecover` is called, with an explicit arm per `RecoverResult` kind, and where the closed recovery answers are (any answer while neutral or mixed stops `internal`).

## Scope, item by item

1. `syncRun.ts`: the stage 2a rows. A pull pending goes to `pullRecover`. Unfinished-pull answers stay closed.
2. `syncPush.ts`: `StoreMark`, `markOfKey`, `storeMarkOf`, `PublishPlan`, `publishAs`; `Run` and `runOf` exported; `publishBuild` compares the mark just before the begin (`moved`). `syncPull.ts`: `PullPrepareOptions` (`choice`, `over`, `held`, `expect`), `began`, `PULL_RECORD_LIMIT`, `pullRecordBytes`, `record-full`. `pullCommit.ts`: the mark argument of `pullLanded`. A plain push without a mark still calls `pushBegin(token, snapId)` with two arguments.
3. Item 18 and `record-full`: `syncPull.ts` (`pullPrepare`) and `Run.pull`. "After a pull that broke": `Run.afterBroken`. "Status by outcome": the two tables above and an explicit arm per result kind.
4. C11 in `syncNativeFake.ts` (`restart`, `heldSide`), with two tests in `syncNativePull.test.ts`.
5. `syncPullRows.test.ts`: `expectNothingWritten` takes the expected record; `EMPTY_RECORD` is passed only at the two S4-DAMAGED rows.
6. `tests\syncRun.test.ts` (47 tests): S5-CASES (a)-(c), S5-PLAIN, S5-KEEPMINE (all broken arms, key set, record-full), S5-RECFULL, S5-EXPECT, S5-OVER-ONCE, S5-MAP, S5-SETUP2, S5-REPAIR, S5-OWNTIP, S5-PUBLISH-SAME, S5-LIN256. Each `describe` carries the row name. World helpers for reuse are at the end of `syncNativeFake.ts`: `runWorld`, `syncedWorld`, `editPreset`. Every `sync` through them throws if `native.overlapped`.

## Changes in older tests

- `pullCommit.test.ts`, S4b-COMMITMAP: the hand-built `committed` outcome now carries the store's real commit key as `value`. Reason: a landed commit now records a mark taken from that value, and a real committed result always has it. The stub without it made three arms fail. No assertion changed. (The unused `SyncNativeError` import there is not from this change.)
- `syncPullRows.test.ts`, S4-DAMAGED: see scope item 5.
- `syncNativeFake.ts`: `unitEdit` is now an ordinary save (plan "Existing tests that change"); `peerCommit` still stamps a restore.

## Verification

Command form, run in the worktree root: `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, memory checked before each batch.

All 30 files in six batches of five (script `sync5\impl2a2\all.sh`):

| Batch | Result |
|---|---|
| 1 | 104 passed |
| 2 | 3 failed, 213 passed (the S4b-COMMITMAP fixture above); `pullCommit.test.ts` alone after the fix: 97 passed |
| 3 | 142 passed |
| 4 | 348 passed |
| 5 | 153 passed |
| 6 | 245 passed |

After the last edit (one test title in `syncRun.test.ts`): `syncRun.test.ts` 47 passed.

All edited and new files under `src` are CRLF.

## Not done or not run

- No mutants were run. The brief gives the run-level mutants to a later dispatch; I did not run non-run-level ones either and did not mutate the worktree. So no row here has been shown to fail on a broken rule.
- No `pnpm check`, build or cargo, so TypeScript validity of the new code is unverified.

## Added lines

- Part 2 production: 819 (`syncRun.ts` 637, `syncPush.ts` +116, `syncPull.ts` +63, `pullCommit.ts` +3).
- Part 2 tests: about 846 (`syncRun.test.ts` 700, the rest in the fake and older tests).
- 2a total so far: about 3,590 of 6,200.

## Deviations and readings (check them)

1. `publishAs(run, common, plan, table)` has a `table` argument beyond the plan's shape. `pushInSession` keeps its own loop and calls `publishBuild` with a plain plan.
2. The classification build is reused as the first publish build. The mark check is inside `publishBuild`, after the low-space question.
3. `choiceFor` takes a snap id and `publishBuild` keeps it; a rebuild and a resumed push set it to null and take a new one (the recorded id may already name a root in the folder).
4. `PullPrepareDeps.recordLimit` is a test injection, like `readObjectCap`. The `record-full` count is the replacing items; items moved to replacing after the begin are not counted.
5. S5-LIN256 "root under 16 KiB" is not true of the whole root (about 26 KB with 256 bucket ids). The test asserts the lineage and supersedes lists together are under 16 KiB, which is what DESIGN.md says.
6. D7: any answer while neutral or mixed -> `internal`. `targetStands` = root ok and (the choice is valid, or the target is the only tip and there is no choice).
7. An ask's `dirty` is true without a base; neutral and mixed asks report `dirty` false and `state` null. `unreadable` lists every damaged root of the kept view, the own base root included.
8. Notice: the tree notice wins over `interrupted`; an answered `use` has none. A declined push closes ordinarily; a declined pull discards. `publishAs` answering `unchanged` or `unlock` is `internal`.
9. The S5-OVER-ONCE pull-pending arm calls `publishAs` directly, because no 2a run path begins over a pull pending.

## For the next dispatch and for 2b

- `pullRecovery.ts` was not writable and is unchanged. Three consequences while `pullRecover` is the unfinished-pull path: its resumed pull gets no `expect`; its resume drops a recorded choice; its R6 `pullLanded()` passes no mark, which removes the record's mark (the mark reading then falls back to the restore signal). 2b replaces this path; no amendment is requested for 2a, but a reviewer should confirm that this is acceptable until then.
- Still to write: S5-ANSWER, S5-BIN, S5-MARK, S5-WARN, S5-MAYBE, S5-STALE, the run halves of S5-CHOICE*, and the mutants.
- `S5-impl-2a1.md` and the one changed line in `S5-dispositions.md` were there before this dispatch and were not touched.
