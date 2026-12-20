READY FOR REVIEW

# rem1 (PR-A1 Gate 2 round 1: F1, F2, F3-F5)

## Files (worktree C:\Projects\RisuAI\.claude\worktrees\b2b2, CRLF kept, new files converted to CRLF)
- M src/ts/process/utility/schedules/scheduleIntake.ts
- NEW src/ts/process/utility/schedules/scheduleRecordKey.ts (pure sync SHA-1 UUIDv5, same derivation as SchedRecordKey.of)
- M src/ts/storage/store2/baselineStamp.ts (F4 doc reword)
- M src/ts/process/utility/schedules/tests/scheduleIntake.test.ts
- NEW src/ts/process/utility/schedules/tests/scheduleRecordKey.test.ts
- M src/ts/process/utility/schedules/tests/nativeClaimPort.test.ts
- Gate/Boot intake tests untouched (they pass unchanged). No Kotlin/JSON edits.

## F1
Pass derives record keys for attempts 1..8 of every occurrence that has rows; a blob-less listing with a matching key is attached as `unreadable` to that occurrence and `handle` holds it ('unreadable') after the live check and before any consume or ack. Non-matching blob-less listings stay strays (counted held, never touched).
Vector pin: TS derivation checked against the existing Kotlin-pinned record-key-vectors.json (SchedVectorsTest.kt already pins SchedRecordKey.of to the same file). Kotlin test NOT run by me; no Kotlin change.
Tests (Kotlin listing shape, blob null): A1-T30 row 1 fixed to the Kotlin shape; new (a)+(b) done row held then imported and acked once; (c) no-success occurrence beside an unreadable attempt not acked; stray unreadable keeps the record-less ack.

## F2
`no-mark` disjunct and comment removed; coverage = `exit === 'covered'` and not cannot-save. Fake `requestSaveNow` now adds a mark (env.loop flag; loop=false does nothing). New row A1-T21b: `exists` pair, no loop => held not-saved, nothing consumed/acked.

## F3
Comment at the save check states why no per-item unsavable re-check (only the page cap skips the target conversation and the writer refuses that case first). No code, no new static import.

## F4
baselineStamp doc reworded. F5: new nativeClaimPort row (seal set between grant and return => 'sealed', not in flight, release converts: settle failed/interrupted).

## Evidence (red/green)
- Green: scheduleIntake x3 files 51/51; scheduleRecordKey 16/16; nativeClaimPort 38/38.
- Affected dirs: `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/android src/ts/bootstrap src/ts/storage/tests/store2 src/ts/pluginImport` => 643 files, 15085 passed, 72 skipped, 0 failed (log rem1-vitest.txt). After the final type fix: schedules dir 52 files / 1142 passed.
- svelte-check (NODE_OPTIONS 8192): first run 1 error (my test passed `owner` to ticketKey), fixed; final `COMPLETED 11896 FILES 0 ERRORS 9 WARNINGS` (log rem1-check.txt).
- Mutants in scratch copy rem1-scratch (outside repo), baseline scheduleIntake.test.ts 44/44:
  - M1 drop attribution (unreadable pushes to strays): 3 failed, killed.
  - M2 handle ignores `unreadable` list: 3 failed, killed.
  - M3 `no-mark` counted covered again: 1 failed (A1-T21b), killed.
  - M4 record key version nibble 0x50->0x30: 15 failed, killed.
  - M5 `recordGrant(ticket, true, abort)` (MX7): 1 failed, killed (F5).
- Red-before-green for the pre-fix defect was shown by the reviewer's P1/P1b/P2 probes; the new rows reproduce those states and fail under M1-M3.

## Deviations / notes
- Attempt-key bound 8 (host cap 3) per coordinator approval.
- Attribution only to occurrences with rows (rows=0 stays deferred; its unreadable listing counts as stray held as before).
- svelte-check warnings: 9, same as before.
