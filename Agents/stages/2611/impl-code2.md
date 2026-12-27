STATUS: completed (step 3: A1, A2 deliverNode, A3; T3-B2 correction; T9 fixtures). pnpm check, build and the full suite were NOT run.

# Coder 2: step 3 of #2611 + #2570

## Summary
- A run now collects a stored step per call (`storedStep`, first 100 kept, rest counted), puts it on the ordinary record, on the entry of a waiting call and on the landing record. A continuation and a further question use the entry's steps plus this part's.
- Nothing staged or committed. CRLF kept in edited files; `nodeRunnerSteps.test.ts` is CRLF. The two new fixtures are one line with no end of line, like the pause016 pair.
- Desktop is not wired (as briefed). `unattendedRun.ts` change is additive only; `loop.conversation` is untouched.

## Checklist
- Line 2 (entry steps left out when the create request would pass `REQUEST_LIMIT`; the call still waits): the cut is `withEntrySteps` (coder 1), now called inside `buildPauseEntry` after `fitMembers`. Unit row "T6 the request limit" covers it. The real-server T6 rows cover the group and member limits, not the request limit.

## Order of work
1. T3-B2 correction, `nodeScheduleRunnerRoutes.test.ts` run: 20 passed.
2. Fixtures captured with the rig before any application edit (the three modules and the rig were unchanged at capture; `scheduleIntake.ts` already had coder 1's change, which the capture does not use).
3. Application code, tests, base proof, mutants.

## Files
- `server/node/readme.md`: after "every runner and viewer route answers 500", one sentence that the `GET` outbox and waiting-call routes do not ask the binding.
- `src/ts/storage/tests/nodeScheduleRunnerRoutes.test.ts`: T3-B2 row removed from the 500 loop, asserted 200, title adjusted (approved B1).
- `schedules/unattendedRun.ts`: collector on `loop.onStep`, `steps()` on the returned loop; `storedStep` and `STEPS_MAX` through the dynamic import block; header comment.
- `schedules/scheduledRun.ts`: `RunLoop.steps?`, `RunContext.steps`, `Further.steps`; `deliverNode` wraps its line in `withSteps`; `pauseApprover` passes entry + part steps; `continueRun` `land()` passes this part's steps. `runResume` is unchanged: its own `onStep` replaces the collector, so the recorded call is never listed twice.
- `schedules/pausedCall.ts`: `PauseEntryInput.steps` (applied with `withEntrySteps`); `LandingInput.steps` (added after the entry's); `landingHeader` takes `steps` out of the blob, fits as before, then `withSteps`.
- `schedules/schedSteps.ts`: added `addSteps` (both parts, first 100, rest counted) and `NO_STEPS`. Needed by both `scheduledRun.ts` and `pausedCall.ts`. `addSteps` caps at 100 because the two parts can exceed it together.
- `tests/nodeRunnerPauseRig.ts`: the `onStep` line now chains to the earlier hook, once per loop (a WeakSet, since one loop serves several requests).
- `tests/schedSteps.test.ts`: added two T5 rows (landing adds entry and later steps, fitted last; 100 cap) and one T6 builder row.
- `tests/nodeRunnerSteps.test.ts` (new): T1, T2, T3 (refused store, Stop while storing, sub-task), T4, T6 real server (3 rows), T9 (3 rows).
- `tests/fixtures/pauseStepsEntry.json` (entry as answered `once`), `pauseStepsRecord.json` (landing header line of that run, with a 13-byte reply "Good morning!"). The plain record line for T4 and T9 is a constant in the test.

## Changed expectation in an existing test
- `tests/nodeRunnerContinueAgain.test.ts`, "T6: three questions ... the fourth change is refused": the imported turn now also lists the refused fourth write (`d.txt`, `denied`, not marked asked). Reason: A3, a refused call is an ordinary step. This file is not named in the brief's list by name; it falls under "existing tests of these modules".

## Base proof (class R: T1, T2)
Run with `unattendedRun.ts`, `scheduledRun.ts`, `pausedCall.ts` restored to their pre-step-3 copies, new tests and rig in place: 7 failed, 5 passed. Files put back and compared byte for byte.
- T1: `AssertionError: expected 'tools' to be 'steps'`.
- T2: `AssertionError: expected undefined to match object { rows: [ ...(2) ] }` (the entry holds no steps).
- This base already holds steps 1, 2 and 4, not 160e51bcb. The T1 row was extended with a `calculate` call after this base run; the extended row was not re-run on the base.
- T3 rows and the T6 rows with steps also failed there; T4, T9 (3 rows) and the no-room T6 row passed (compatibility guards).

## Mutants (one at a time, restored from a copy, restore checked)
| Mutant | Result |
|---|---|
| T1: live `summary` stored instead of `redacted` | survived the first T1 (only file tools, where both texts are the path); T1 extended with a `calculate` call; killed |
| T1: `deliverNode` leaves steps out | killed (3) |
| T2: asked call also in the other steps (at `land()` of `continueRun`) | killed (1) |
| T2: landing drops the entry's steps | killed (2) |
| T2: further question drops the entry's steps | killed (1) |
| T5: `landingHeader` leaves `steps` in the blob | killed (1) |
| T5: steps put in before the fitting | killed (3) |
| T6: steps counted inside `fitMembers` | killed (3) |
| T9: import always marks `asked` (`scheduleIntake.ts`, scratch only, restored) | killed (1) |

One further mutant of mine, `others = true` in `withStepParts`, survived in `nodeRunnerSteps.test.ts`: that path runs only for a turn over the size limit, which T9 does not reach. It was run against that file only; coder 1 reported it killed by the T8 rows in `nodeIntake.test.ts`.
The "no step fits: nothing instead of the count" mutant of T5 was killed by coder 1; not repeated.

## Final runs
- 45 files (`nodeRunner*`, `paused*`, `scheduledRun*`, `unattended*`, `scheduleModuleGraph`, `schedulePausesServer`, `nodePauses*`, intake, sched tool/external/header and related): 1003 passed, 1 failed (the `ContinueAgain` expectation above).
- After updating it: `nodeRunnerContinueAgain` 27 passed.
- After a comment wording change and a variable rename in `schedSteps.test.ts`: `schedSteps`, `nodeRunnerSteps`, `scheduleModuleGraph` 74 passed.

## Not done / not tested
- `pnpm check`, build, full suite: not run.
- T9's screen half (asked call in today's words, no closed line) belongs to step 5.
- No hand test on a production build.
