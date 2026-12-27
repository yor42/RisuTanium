STATUS: AMENDMENT REQUESTED (partial: steps 1, 2, 4 implemented; one existing test outside my file list fails)

# Coder 1: steps 1, 2 and 4 of #2611 + #2570

## Summary
- Steps 1, 2 and 4 are in the worktree, not staged or committed.
- Related test run: 33 files, 984 passed, 1 failed. A second run of 3 more files: 116 passed. `pnpm check`, build and the full suite were NOT run.
- Blocker: `src/ts/storage/tests/nodeScheduleRunnerRoutes.test.ts`, test "T3-B2. a directory in place of the binding...", fails with `AssertionError: GET /api/schedule/outbox: expected 200 to be 500`.

## Amendment request
- Failure: T3-B2 lists `GET /api/schedule/outbox` among the routes that answer 500 `schedule-runner-io` when the binding cannot be opened.
- Cause: the approved B1 change. `checkAuth` does not consult the runner binding, so the two outbox GETs now behave like the two pause GETs.
- Smallest correction: in that test only, take `['GET', '/api/schedule/outbox', undefined]` out of the 500 loop and assert it answers 200 (a read-only route). File needed: `C:\Projects\RisuTanium\.claude\worktrees\schedsteps\src\ts\storage\tests\nodeScheduleRunnerRoutes.test.ts`. I have not edited it, so whether the rest of that test passes after the change is not verified.
- Related doc: `server/node/readme.md`, the `__schedule-runner.json` bullet, says "every runner and viewer route answers 500". It stays true if the two GETs are no longer counted as viewer routes. I left it unchanged.
- If the 500 is meant to stay on these GETs, that is a different server design and needs a decision.

## Files changed (all paths under the worktree)
- `server/node/server.cjs`: `GET /api/schedule/outbox` and `GET /api/schedule/outbox/:key/body` take `checkAuth`. DELETE is unchanged.
- `server/node/readme.md`: one sentence on `__schedule-outbox/`.
- `src/ts/storage/tests/nodeScheduleOutboxRoutes.test.ts`: T3-18 retitled and extended into T13; file header sentence.
- `src/ts/process/utility/schedules/schedSteps.ts` (new): `RunSteps`, `StepsMember`, the limit constants, `withSteps`, `withEntrySteps`, `readStepsMember`, `fitTurnSteps`.
- `src/ts/process/utility/schedules/tests/schedSteps.test.ts` (new): T5, the pure part of T6, T7, the pure part of T8.
- `src/ts/process/utility/schedules/scheduleIntake.ts`: `IntakeBlob.steps` (opaque); exports `readBlob`, `runStepsOf`, `needsUnknown`; new exported `scheduledPairOf`; `importOccurrence` uses it; `productionIntakeSeams().importPair` runs `fitTurnSteps`; one paragraph in the file header.
- `src/ts/process/utility/schedules/tests/nodeIntake.test.ts`: new describe block at the end (T8, import half of T9, import side of T7), two imports.
- Not changed: `scheduleIntake.test.ts` (listed, no change needed).
- Line endings: CRLF kept; the two new files are CRLF too. No pre-existing edits were present (tree was clean).

## For step 3
- Record header: `withSteps(headerLine, steps)` returns the line, with `blob.steps` last, or the line as given.
- Pause entry: `withEntrySteps(entry, steps)` returns a `PauseEntry`; call it on the entry inside `buildPauseEntry`, after `fitMembers`. It applies the 12 KiB member limit, the 23 KiB group limit and the 272 KiB request limit (checklist line 2), keeping 512 bytes for `key`/`claim`, `restoreGen` and `hours`.
- `landingHeader` must take `steps` out of `entry.blob` before fitting, then call `withSteps` (not done here; it is `pausedCall.ts`).
- Importer and waiting reader: `scheduledPairOf(key, blob, text, at, asked = null)`. The plan names four arguments; the optional fifth takes the asked calls, so the four-argument call works as written for part B.

## Checklist (the lines named in the brief)
- Line 2 (entry cut and `REQUEST_LIMIT`): done in `withEntrySteps`; row "T6 the request limit" in `schedSteps.test.ts`; its mutant is killed. The real-server T6 row is step 3 and not done.
- Line 3 (`asked` marks removed when nothing else is left): done in `fitTurnSteps`; unit row and the paused T8 case in `nodeIntake.test.ts`; its mutant is killed.

## Base proof
- T13 (class R), test written first, unchanged server: 1 failed, 14 passed. `AssertionError: runner list: expected 403 to be 200`. After the change: 15 passed.
- Import rows, written after `schedSteps.ts` existed and before `scheduleIntake.ts` changed: 5 failed, 80 passed. For example `expected undefined to deeply equal [ { name: 'tool0', ... } ]` and `expected undefined to be 4`. After the change: 85 passed. The other new rows (T9, the bad-member rows, two T8 rows) passed before and after: compatibility guards.
- `schedSteps.test.ts`: guards of new code, no pre-change base. 32 passed. One row of mine was first written with a wrong expectation (`expected 3 to be less than 3`); I corrected the test, not the code.

## Mutants (applied one at a time, restored from a copy, restore checked by byte comparison)
| Mutant | Result |
|---|---|
| DELETE also takes `checkAuth` | killed, `deliver&restoreGen=0: expected 200 to be 403` |
| No step fits: nothing instead of the count | killed (2) |
| Header: member limit dropped | killed (1) |
| Header: line limit dropped | killed (2) |
| Entry: group limit dropped | killed (2) |
| Entry: request limit dropped | killed (1) |
| Reader copies the row | killed (2) |
| Bad `steps` member holds the record | killed (3) |
| `fitTurnSteps` left out | killed (3) |
| Count kept when it does not fit | killed (4) |
| `asked` marks kept with nothing else | killed (2) |
| `asked` set also when there is nothing else | killed (12) |

No mutant survived. Not run here, because they need step 3 code: "steps are cut after exceptions or server rows" and "`landingHeader` leaves `steps` in the blob" (T5), and "steps counted inside `fitMembers`" (T6).

## Commands
All tests ran through `lightrun.mjs ... vitest.mjs run <files> --maxWorkers=2`; runs that exited 75 were repeated.
- Wide run (33 files): intake, outbox drain, paused call, pause server, module graph, boot and reconcile tests under `schedules/tests`, the node schedule route and outbox tests under `storage/tests`, and `nodeRunnerPause/Continue/ContinueDeny/Resume/Boot`. 984 passed, 1 failed (T3-B2 above).
- `nodeRunnerAppend`, `nodeMcpTokens`, `nodeWorkspaceRoutes`: 116 passed.

## Deviations and assumptions
- T13 asks "no key 401". The server answers 400 "No auth header" with no header, as `checkAuth` and the old viewer check both do; the test asserts 400, and a 4xx for a key the server does not know.
- T5 reply lines are built by the runner's fitters (`fitExternalHeader`, `fitHeader`, `recordNeeds`) in the shape of `replyLine`, which is local to `deliverNode` and not exported. Landing lines come from `landingHeader`.
- Reader: an invalid `omitted` (negative, fraction, text) or a missing `rows` gives "no steps". A row with an empty name is kept. "Control characters" means U+0000 to U+001F, as `readCall` does.
- `fitTurnSteps` is linear: one drop and one size check per step, only when the turn does not fit; a turn whose text alone is over the limit is answered at once.
