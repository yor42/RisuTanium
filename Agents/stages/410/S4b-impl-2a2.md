# S4b-2 part a, second pass (sync4b-coder2a2): rows and mutants

Status: DONE for part a. No production code changed (pullCommit.ts and syncPull.ts untouched this pass). No amendment requests.

## Files (worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, nothing staged or committed)
- tests/pullCommit.test.ts: 296 -> 922 lines (CRLF), 23 -> 87+ tests (file total now 90 tests).
- tests/pullCommitHold.svelte.test.ts: NEW, 361 lines, 11 tests. Written with the Write tool, so it is LF; the repo has autocrlf=true and the file is untracked, so git normalizes it. Not converted by shell (deviation, harmless).
- tests/syncNativeFake.ts: +`PullWorldSpec.targetSides` (fills B's side stores before it pushes) and exported `peerCommit(world)` (moved out of pullCommit.test.ts so the hold test shares it). CRLF kept.
- Size of part a overall: pullCommit.ts 880 + pullCommit.test.ts 922 + hold test 361 + diff 333 ins/15 del over three modified files = about 2,500, under the 3,200 stop line.
- Pre-existing edits (previous coder's part a) preserved; syncPull.test.ts untouched (no row needed it).

## Rows written
pullCommit.test.ts: S4-OMITPULL/unit arm (MC-15730 omittedUnits named; target manifest committed as it is; clean target names none), S4b-B2 (leaf above cap with flipped byte; unparsable staged parent; unparsable staged manifest), S4b-STAGEPLAN (manifest missing/damaged/io, a leaf missing: `io` naming the oid, pending and stage kept, no hold), S4b-STAGEPOST (replacing asset stage missing/damaged/io: failed item cause io, stop io, no N20 in-run), S4b-LANDEDPAGE (restart after replace-failed; a definite stop leaves page free; inlay edited after the hold -> `skipped`, replace-failed), S4b-SIDERESULT (ok, write-failed clear, write-failed write, malformed, changed, ok-with-skips, body read failure, throw, second side `not-started`), S4b-THROWS (readCommit, asset listing of re-check, guard.check, N16, stage_read and W1 before the hold, N18, W2, N21, finishLanded after b6), S4b-NATIVEMAP (W1 io/bad-request/busy/session-gone, N16, N17, N18, W2, N21), COMMITMAP remainder (flushed false/undefined x durable true/false, throwing commitDurable, a non-busy commit throw, refusal detail, hold refused/declined -> `busy`), S4-NOTE/S4-LITERAL (note, open on key, finish with no final key), COMMITDURABLE (pullCommitDepsOf: re-flush through the session backend, flushed true skips, unconfirmed re-flush false, non-Tauri true, two sessions each use their own backend, read-only throws RangeError).
Hold test (real acquireRestoreHold, dbWriteLock, UnsavedGuard, busy registry; Tauri path): S4-HOLD (landed keeps lock closed and reload follows; a page save commits with a free lock and not after the landed pull; unconfirmed keeps lock closed; definite stop frees it), S4-HOLDLATE/AUTHBASE (peer commit -> saved; side changed -> changed with ref; damaged commit key -> store-damaged; lock freed each time), S4-GUARD (decline -> guard-declined, nothing committed; accept asks once), S4b-PARITY (authoritativeOf vs checkAuthoritativeBase over 7 reads incl. same seq/other key; decisionBaseOf vs baseOfRead incl. codes newer/store-damaged).

## Observations while writing (behavior, not defects)
- A synced side store that cannot be opened under the hold is mapped `changed` (buildSide returns unreadable), not `internal`; row asserts that.
- A throw "from applySideAction or its body reader" cannot escape applySideAction (runPass/clear catch it as malformed/write-failed). The reachable throw arm is the call before it (`pullSideStarted`); the SIDERESULT throw row uses it and kills MB46g. Plan T24's "throw from applySideAction" wording is therefore only reachable through N19.
- pullCommitHold reaches the pull module through a module reset per page world, so the landed-page flag of the pull is not observable from the static import there; the hold test asserts the real lock instead.
- Hold test mocks `nodeServerFixture` (the pull world's commit fixtures load it; it needs the node environment) and does not mock `appStore` (the page world injects it).

## Commands and results
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/pullCommit.test.ts src/ts/drive/sync/tests/pullCommitHold.svelte.test.ts src/ts/drive/sync/tests/syncPull.test.ts`: 3 files, 114 tests passed.
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 26 files, 826 tests passed.
- `pnpm check` with NODE_OPTIONS=--max-old-space-size=8192: 0 errors, 9 warnings (pre-existing svelte fixture and tsconfig overwrite warnings).

## Mutants (scratch mirror C:\Users\yor42\AppData\Local\Temp\sync4b\scratch2a2\m, runner scratch2a2\mutants.ps1; baseline mirror run 114 passed)
Each row: failures when the three files run against the mutated mirror.
| mutant | failed | killed by |
|---|---|---|
| MB34 B2 decode skipped above cap | 1 | B2 leaf above cap |
| MB66 unparsable parent goes on | 1 | B2 staged parent |
| MB66b unparsable manifest goes on | 1 | B2 staged manifest |
| MB44 carry from wrong key | 44 | S4-ONE and every pull |
| MB46a ok+skips done | 1 | SIDERESULT skip |
| MB46b malformed done | 2 | SIDERESULT malformed, io |
| MB46c changed done | 1 | SIDERESULT changed |
| MB46d write-failed clear done | 3 | SIDERESULT clear, throw, not-started |
| MB46e write-failed write done | 1 | SIDERESULT write |
| MB46f body read failure done | 1 | SIDERESULT io |
| MB46g side throw -> internal | first run SURVIVED (my throw row never reached the catch); row changed to the N19 throw, rerun: 1 failed | SIDERESULT throw |
| MB47 this PC's units kept | 1 | OMITPULL |
| MB73 omittedUnits dropped | 1 | OMITPULL |
| MB51 W1 native failure mapped ok | 7 | NATIVEMAP W1, THROWS |
| MB61 b2-b4 throw keeps hold | 15 | b3, THROWS |
| MB77 throw after b6 releases hold | 15 | THROWS, STAGEPOST, others |
| MB89 re-flush another session's backend | 4 | COMMITDURABLE |
| MB27 asset finished with a final key | 2 | S4-LITERAL, literal-held |
| saved->changed | 2 | HOLDLATE |
| changed->saved | 3 | b3 changed rows |
| guard-declined->refused | 3 | GUARD |
| refused->saved | 3 | COMMITMAP |
| base-unnamed saved->refused (MB75) | 1 | T22 base-unnamed |
| unconfirmed->refused | 11 | T22 |
| replace-failed->internal | 9 | b7, LANDEDPAGE |
| stage-failed io->replace-failed | 4 | STAGEPOST |
| restart->busy | 2 | b0, LANDEDPAGE |
| flush-failed->io | 1 | W1 |
| store-damaged->saved (MB67) | 1 | HOLDLATE |
| busy refusal -> unconfirmed | 1 | busy row |
| hold-not-granted busy->internal | first run SURVIVED (no row); added refused/declined hold rows, rerun: 2 failed | hold refused/declined |
| MB20 conflict etc mapped definite | 4 | T22 |
| MB55 unflushed commit lands | 6 | COMMITMAP |
| MB60 landed flag not set after unconfirmed | 5 | T22, b0 |
All killed; no equivalents argued. Mutated sources never touched the worktree.
Red-before-green: these rows exercise the new module whose pre-state is `prepared` (no pre-fix base), so the mutant table is the red evidence; the two survivors above show the rows were tightened by it.

## Parts b/c still need
pullRecovery r1-r4 (reuse `landedPhase`, `plainLenOf`, `expectOf`, countFailures:true, hold:null, omittedUnits from the staged list with omittedUnreadable, MC-15735); syncPush b0/restart and the LANDEDPAGE push and recovery arms; MB74/MB78/MB89-style r3 rows; MB52/MB54/MB56/MB60 recovery arms; devSyncSandbox; power-loss rows (FLUSHORDER, WRITESET, FLUSHOWED, FLUSHFAIL, FLUSHBATCH); PORTABLEMAP; GS/TABLE/E2E; make commit deps required.
