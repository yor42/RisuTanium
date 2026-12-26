STATUS: DONE (stages 10 and 11). Type check not run (CI only). No server change, no amendment needed.

# #2602 stages 10 and 11

Worktree C:/Projects/RisuTanium/.claude/worktrees/pauseb3, on c6375b53d, uncommitted. The tree was clean at start. No git writes. New files CRLF; existing files keep CRLF in the working tree (index LF, core.autocrlf).

## Committing

- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb3/s10.patch` holds stage 10 only (scheduledRun.ts, four test files, two new test files). `git apply --cached s10.patch` was checked with `--check` and stages stage 10 alone. The rest of the working tree is stage 11.
- The CI type error you sent (`purpose` in the `sink` helper of nodeRunnerContinueLimits.test.ts) is fixed, and the new file does not repeat it. That fix is **not** in s10.patch, so it lands with stage 11. `UsageSinkEntry` is `modelKey`, `reported`, `estimated`. pauseWatch.ts was not touched.

## Stage 10: Deny, cut-off landings, order in `stepWaiting`

Changes (scheduledRun.ts):
- `stepWaiting` order: `continuing` (lands `ran` or `denied/user` with `noReply: interrupted`), `resuming` with an unknown claim, Deny (`stepDenied`), then expiry and the rest as before.
- `underClaim` (claim, hold, one context), `stepDenied`, `runDenied`, `deniedRowOf` (the gate's own path normalizer), `startMinutes`, `goOn`. `continueRun` takes `answer: 'once' | 'deny'`; a Deny sends no `continue`.
- `endWaiting` takes `noReply`; a cut-off allowed change counts as dispatched (`tools.ran + 1`).

Entries held in `pendingFinishes` are already filtered out of the step, so they are not cut off. A kept reply refused on a later pass is dropped from the map and then lands once by the cut-off rule.

Tests (new nodeRunnerContinueDeny.test.ts and nodeRunnerContinueCutOff.test.ts): T2, T3, T10 (rows 2, 3, 4, 6 in four forms, 7/9; row 8 is in the stage 11 file), T11 (with row 12), T14, T16 Deny cases (checklist 6), T20 runner part with the two pause016 fixtures and a tested format. Checklist 11: two runner rows in nodeRunnerContinueLimits (server error with `keptText`, broken stream) and one intake row in nodeIntakeContinue. Rig: `importRecords` takes an optional lost-request predicate.

Reproducers, against `git show HEAD:scheduledRun.ts` (log `s10-base.log`): 15 failed, 9 passed.

| Id | Base failure |
|---|---|
| T2 | `expected 1 to be 2` (no second request) |
| T3 (both rows) | `expected [] to deeply equal [ 'refused', ... ]` |
| T14 (both rows) | no claim for a Deny, wrong or missing record |
| T16 Deny rows | `expected +0 to be 1` (no claim) |
| T10 rows 6, 7/9, later refusal | record missing or without `noReply` (the state is unknown to the base) |
| T10 rows 2 and 3 | no second request |

The 9 that pass there are guards: untested format, old server, schedule saved again, row 4, pending record kept, T11 (three forms; on this base the landed-entry handling already exists), T20.

## Stage 11: further questions, ceiling, unclear and stopped `again`, the hold's stops

Changes:
- scheduledRun.ts: the continuation's approver is `pauseApprover` with a `Further` argument (stores through `again`, asked + 1, earlier tools and servers merged, refuses at `RUN_ASKED_MAX`); the `continuedCreateNeedsYes` ceiling only for a part with a seed; `noReply` on a question stopped while stored (`stoppedAs`) and on a later question stopped before its change; the catch branch of `continueRun` also sends nothing after a stored or unclear question.
- pausedCall.ts: `RUN_ASKED_MAX`, `PauseEntryInput.earlierTools`.
- runContinuation.ts, unattendedRun.ts: not edited.

Tests (new nodeRunnerContinueAgain.test.ts): T6, T10 row 8, T7, T8 (with checklist 1 and the first-part cases), T13 (with the switch-off row of checklist 2), two "stopped around a later change" rows (checklist 2), T15 (four causes during the request and during `again`, plus the Stop mark), T33. Checklist 2 intake rows are in nodeIntakeContinue (T40). "Stop pressed before the first request" is the existing "Stop while the server is told" row.

One existing assertion was rewritten: the stage 9 row "other arguments need a yes, which nothing here can give" in nodeRunnerContinue.test.ts is now "other arguments become the next question" (T4 first half).

Reproducers, against `git show HEAD:scheduledRun.ts` with the new tests and new pausedCall.ts (log `s11-base.log`): 19 failed, 68 passed.

| Id | Base failure (examples) |
|---|---|
| T4 first half | a record lands instead of question 2 |
| T6, T10 row 8, T7 | no second question |
| T8 (three ask rows) | `expected 'y.md\n' to be undefined`, `'z.md\n'` |
| T13 (all), T15 during `again` (all four) | no `again`, a record lands |
| checklist 2 rows | `expected 400 to be 200` / record lacks `noReply` |

Guards that pass on this base: T15 during the request, the Stop mark, "a name the message gives", both first-part "Always" rows, X/Y/X, **T33** (stage 9 already continues; it fails only on a base with no continuation, which I did not run), the intake rows.

## Mutants (`mutants-s1011.py`, log `mutants-s1011.log`)

All 23 killed; `git diff` hash identical before and after.

| Mutant | Killed by |
|---|---|
| M1 / M19b: the continuation approver approves | T4, T6, row 8 |
| M3: `continuing` not cut off | T10, T14 |
| M29: `continuing` after the expiry test | T10 row 6 |
| M6a expired Deny goes on; M6b expired question goes on | parked-then-expired Deny; T7, row 8 |
| M7a page asks a 4th time; M7b server takes `asked` 4 | T6; two server tests (T19) |
| M9a denied paths unchecked; M9b only first path of a move; M9c case compared | T3 |
| M11a first-part rows ignored; M11b approved change ignored; M12 ceiling on first parts | T8 |
| M33 (checklist 1) | X/Y/X row |
| M4a finish after unclear `again`; M4b part lands after stored/unclear | T13 |
| M14 "done" text for a denied change | T2 |
| M17a usage dropped; M17b added twice | T7 |
| M28 first charge removes the Stop mark | T15 mark row |
| E2a, E2b: missing `noReply` on the two stopped forms | T13/T15; later-question stop row |

M1 in the form "reuse the resume loop" was killed in stage 9 and was not rerun.

## Commands

All tests through `lightrun.mjs`, vitest `--maxWorkers=2`.
- Related set (scheduledRun*, nodeRunner*, nativeRun*, unattended*, paus*, runContinuation, scheduleModuleGraph, schedulePausesServer, scheduleDayCharge, nodeIntake*, schedTools, schedRunHeader): exit 0, 39 files, 955 passed. After it, only a comment reflow and one line break in scheduledRun.ts; then nodeRunnerContinue*, nodeIntakeContinue, nodeRunnerPause*, nodeRunnerResume, scheduleModuleGraph: 9 files, 222 passed.
- Not run: pnpm check, tsc, svelte-check, build, full suite.

## Choices the plan did not fix

- A Deny that meets `later` (saving parked, restore) now waits before the page reads `run`, so a 0.1.6 entry also waits and lands on a later pass. The record is the same as before; only the time differs.
- A Deny that was claimed and then cannot start (conversation busy, no run slot, saving parked) lands `denied/user` with `noReply: interrupted`; a schedule found changed lands the plain Deny.
- `noReply` of a stopped later question is `timeout` for the minutes limit, `cap-tokens` for the day limit, else `stopped`.
- After a clear refusal of `again` the loop goes on as after a refused first question, so a later call of the same part may try `again` once more.

## Open points

- None blocking. The known limitations in the plan and checklist are unchanged.
