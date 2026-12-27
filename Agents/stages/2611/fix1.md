completed

# Fix 1 after Gate 2 round 1 (#2611 + #2570)

## Summary
F1 fixed, F2 and F3 rows added. Changes are uncommitted, on top of 857143f11. `pnpm check`, build and full suite NOT run (hard rule).

## Findings answered
| Finding | Answer | Proof |
|---|---|---|
| F1 asked call dropped on import | Fixed. `fitTurnSteps` takes `askedCalls` (default 0); the first `askedCalls` steps never leave, marked or not. Other steps, then the count, then the marks give way, then `boundAssistantTurn` as before. `importOccurrence` passes `steps?.length ?? 0` through `IntakeSeams.importPair`. Lone asked calls are not marked in the saved turn. Comment of `fitTurnSteps` corrected. | 3 reproducer rows failed before the fix; M1a to M1d |
| F2 no token-cap row for a run that goes on | Rows added for once and deny: waiting usage 1000 with cap 1000: no request, the call lands `noReply: conversation-cap`; 999: a third request is sent. | M2 |
| F3 second `busyOn` | One row (once, deny): the conversation becomes busy while the waiting body is read: no claim; a later pass goes on. | M3a, M3b |
| F3 `external` in the group size | One row in T6 with a server member over 1 KiB. | M4 |

## Files
Under src/ts/process/utility/schedules/ (CRLF kept):
- schedSteps.ts: `fitTurnSteps` parameter, its two removal branches, comment.
- scheduleIntake.ts: `importPair` signature with a one-line doc, call in `importOccurrence`, production seam.
- tests/nodeIntake.test.ts: `imported()` can skip the fit; rows "a paused record without steps, 0/20/40 characters under a full reply" and "with steps".
- tests/schedSteps.test.ts: the marked-asked calls now pass count 1; new rows "asked calls without a mark never leave" and "the group limit counts the server member".
- tests/nodeRunnerWaiting.test.ts: F2 and F3 busy rows.

scheduleIntake.test.ts and nodeRunnerRun.test.ts not changed. No pre-existing edits in these files; untracked Agents/stages/2611 files untouched.

## Base proof (before the source change)
`vitest run nodeIntake.test.ts -t "asked call"`: 3 failed, 4 passed.
- 0 under: `expected { …(5) } to strictly equal { …(7) }` (`steps` missing)
- 20 and 40 under: `expected { …(6) } to strictly equal { …(7) }` (`steps` missing, `stepsOmitted: 1` received)

The "with steps, full reply" row passed before the fix: it is a compatibility guard, not a reproducer.
Each reproducer goes through a real intake pass with `nodeIntakeSeams().importPair` at 16 KiB, a record from `landingHeader`, and a body bounded as `continueRun` does it (no steps, random UUID id). "Without the fit" means `importScheduledPair` directly.

## Mutants (one at a time, file restored and compared byte for byte each time)
| Mutant | Result |
|---|---|
| M1a the loop lets asked calls leave | killed (2 failed) |
| M1b the seam does not pass the count to `fitTurnSteps` | killed (5 failed) |
| M1c `importOccurrence` passes 0 | killed (5 failed) |
| M1d the text-over-limit shortcut keeps only marked calls | survived at first; one assertion added to the new schedSteps row; killed |
| M2 `fullReason(saved)` in `blocked()` of `continueRun` | killed (2 failed) |
| M3a second `busyOn` out of `stepWaiting` | killed (once row) |
| M3b second `busyOn` out of `stepDenied` | killed (deny row) |
| M4 `external` out of the group size | killed |

## Commands and results
All through lightrun.mjs with `--maxWorkers=2`.
- schedSteps, nodeIntake*, scheduleIntake*, intakeBusyCount, nodeRunner*.test.ts, paused*, scheduleModuleGraph: 26 files, 707 tests passed, exit 0.
- After that run I changed one test only: in nodeRunnerWaiting.test.ts the busy row holds its run in an object instead of a `let`, to avoid a likely TypeScript narrowing error in CI. Re-run of that file: 15 passed. M2, M3a, M3b were run before this rename and not repeated.

## Not done, not tested
- No type check; CI has to confirm it.
- The PR text items of the review (section 8) are not mine to write.

## Deviations and amendment requests
None.
