STATUS: DONE (stages 12 and 13; localeParity fails until stage 14, as expected; type check not run)

# #2602 stages 12 and 13 (dispatch pb3-c6a)

## Summary

- Base: HEAD 10f91fb50. Nothing staged or committed.
- Stage 12 alone: `s12.patch` beside this report. `git apply --cached --check` against a temporary index of HEAD: applies. New files are included.
- Last affected-test run: 93 files, 2375 tests, exit 0. `src/lang`: 17 files pass, `localeParity.test.ts` fails for all 7 locales (400 pass, 7 fail).
- `pnpm check` / svelte-check / build: NOT run (forbidden by the coder rules). CI is the first type check.

## Commands

All tests went through `node .../laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`.

- Affected set: every test file that imports a changed module or names `cardPauseNote`, plus the eager-graph tests, `pausedCall.test.ts`, `runContinuation.test.ts` and `UtilityScreen.schedule.svelte.test.ts`. 93 passed.
- `run src/lang`: exit 1, the parity failures only.
- Line endings: every changed and new file in the worktree is CRLF throughout.

## Stage 12

Changed: `pauseAnswer.ts`, `pauseNotify.ts`, `pauseWatch.ts`, `pausedQuestions.svelte.ts`, `alert.ts` (one view member `changesNote`), `ToolApprovalPrompt.svelte`, `en.ts`.

Reproducers, with HEAD's `pauseAnswer.ts`, `pauseNotify.ts` and `ToolApprovalPrompt.svelte` put back (exit 1, 12 failed, 30 passed):

| Test | Where | Base failure |
|---|---|---|
| T28 | `pauseNotifyContinue.test.ts`, "each new question posts once" | `expected [ 'risu-pause-k' ] to deeply equal [ 'risu-pause-k', …(2) ]` |
| T29 | `pauseAnswer.test.ts`, "the window of a run that already did something" (5 rows) | `expected [ Array(1) ] to deeply equal [ Array(1) ]`; next question said as a re-ask: `expected [ Array(1) ] to deeply equal []` |
| T41 | `pauseAnswer.test.ts`, "a later slot that is claimed/done/failed/failed paused is said" | `expected [] to deeply equal [ Array(1) ]` |
| T43 (first half) | `toolApprovalContinue.svelte.test.ts` and `pauseAnswer.test.ts` | chat text shown; `expected undefined to be 'Allowed changes run without asking…'` |

Guards (pass before and after): T36 and T37 (both in `pauseAnswer.test.ts`), T43 chat window, the other three T28 rows, the T41 "not said" and failed-read rows.

T37 is in `pauseAnswer.test.ts`, because `pausedCall.test.ts` is not an allowed file.

Mutants (one run, exit 1, then restored):

| Id | Break | Killed by |
|---|---|---|
| M21 | notification remembered by key only | T28 "each new question posts once" |
| M30 | equal slot counts (`>=`), and `skipped` counts | T41 "an equal slot is not said", "a skipped later slot is not said" (the equal-slot break also reddens other window rows, since every window then carries the line) |
| M31 | component ignores `view.changesNote` | T43 "the window of a scheduled question shows its own words" |

Behaviour worth a reviewer's eye:

- Notification memory: question 1 is still remembered by its plain key (what 10f91fb50 wrote), later ones by `key#firstQuestion`. An upgrade does not notify again. The tag follows the same mark.
- Earlier-work names go through `consentLabelLines` (one line, bidi and control characters removed, 160 code points) and are each wrapped in U+2068/U+2069, because the whole note is one string.
- The ledger read has a 3 s bound (`LEDGER_WAIT_MS`), so a read that hangs cannot hold the window back. The number is mine; the plan names only a failed read.

## Stage 13

Changed: `runCommands.ts`, `scheduleState.ts`, `scheduleStateNode.ts`, `ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte`, `en.ts`, and `pausedQuestions.svelte.ts` plus `pauseWatch.ts` (allowed files; the row now carries `slot` and `slotAt`, which `stopRun` needs).

Reproducers, with HEAD's `runCommands.ts`, `scheduleState.ts`, `scheduleStateNode.ts`, `ScheduledRunsSection.svelte` and `ScheduleRunCard.svelte` put back (exit 1, 8 failed, 95 passed):

| Test | Where | Base failure |
|---|---|---|
| T30b | `scheduledRunsContinue.svelte.test.ts` (3 rows) | no Stop button |
| T31 | `scheduleRunCardContinue.svelte.test.ts` (untested format; own connection) | `expected 'The run stops when a file change need…' to be 'The run stops at the first file chang…'` |
| T42 | `stopContinuing.test.ts` | `expected [] to deeply equal [ '/api/schedule/pauses/k1' ]`; failed read: `expected { ok: true } to match object { ok: false, reason: 'store-refused' }`; end-of-part row: `expected undefined to deeply equal { run1: … }` |

Guards: T21 (`runCommands.test.ts`, the stored item's JSON literal; passed with HEAD's sources), T42 "writes nothing" rows and "Stop without a question", T30b no-Stop rows.

Mutants (restored after each run):

| Id | Break | Killed by |
|---|---|---|
| M24 | Stop ignores the state the fresh read shows | T42, the four "writes nothing" rows |
| M28a | first day charge removes the mark | T42 "the end of the part removes this mark…" |
| M28b | last day charge leaves the mark | the same test |
| M32 | card always shows the "continues" text | T31, both untested-format rows |

Behaviour:

- `stopRun(id, waiting)` returns before revoke and local abort when the fresh read is not `continuing`, so nothing at all is done then. Without `waiting` the path is unchanged.
- The card reads `goesOn` from `prepareRun`, which takes it from `runFormatGoesOn` on the preset `runArmHashOf` resolved (the one Save stores). `RunArmDerivation.goesOn` is optional and set only with a hash.
- One Stop mark exists per schedule (existing shape). A question's Stop therefore replaces a mark for another slot of the same schedule, if one stood.

## String keys (all under `scheduledRuns`, for stage 14)

- New in stage 12: `pauseRanAgain`, `pauseAlwaysNote(limit)`, `pauseBefore(list)`, `pauseBeforeNew(name)`, `pauseBeforeChanged(name)`, `pauseBeforeMoved(name)`, `pauseBeforeDenied(name)`, `pauseBeforeCalled(server, count)`, `pauseBeforeMore(count)`.
- New in stage 13: `cardPauseNoteNoReply`.
- Changed in stage 13: `cardPauseNote`.
- Also already in `en.ts` from earlier stages and needed by the translator: `pauseContinuing`, `pauseThen*`.
- Other locales untouched.

## Edits of existing tests

No assertion was weakened.

- `pauseWatch.test.ts`, "the rows carry the schedule…": the expected row gained `firstQuestion: 1` (12), then `slot`, `slotAt` (13), because the row type has them.
- `pausedQuestions.svelte.test.ts` and `ScheduledRunsSection.svelte.test.ts`: the `question()` fixture gained the same members.
- `ScheduleRunCard.svelte.test.ts`, `host()` in the pause block: the scripted `prepareRun` answer gained `goesOn: true`, so its `cardPauseNote` assertions keep their meaning.

## Test files

New: `toolApprovalContinue.svelte.test.ts`, `pauseNotifyContinue.test.ts`, `stopContinuing.test.ts`, `scheduleRunCardContinue.svelte.test.ts`, `scheduledRunsContinue.svelte.test.ts`. Extended: `pauseAnswer.test.ts`, `runCommands.test.ts`. `pauseAnswerContinue`, `pausedQuestionsContinue` and `pauseWatchContinue` were allowed and not needed.

## Amendment requests

None.
