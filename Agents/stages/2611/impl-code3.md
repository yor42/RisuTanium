STATUS: completed (step 5: A6, A7, B8, seven English strings). The seven locales are not written, so localeParity is expected to fail until the translator ran (not run here). pnpm check, build and the full suite were NOT run.

# Coder 3: step 5 of #2611 + #2570

## Summary
- Main chat screen: a closed "Tool steps (n)" / "Other tool steps (n)" line under saved replies. Quick chat renders its own turns and the side chat layer does not render this screen's turns, so neither gets it (read from source, not tested).
- A paused reply's step block shows only the marked (asked) calls when marks exist.
- Skip reasons `conversation-cap` and `prompt-too-long`: own toast headline and a reason line under the Settings "Last:" line.
- Nothing staged or committed. All changed and new files are CRLF like their neighbours.

## Files
- `src/lib/Utility/SavedToolSteps.svelte` (new). `via` word only for grant, run, server, auto-create (checklist line 5). Unknown outcome: no word. A paused reply without marks shows no line.
- `src/lib/Utility/PausedCallStep.svelte`: `pausedStepsOf` returns the marked steps, or all when none is marked.
- `src/lib/Utility/UtilityScreen.svelte`: import; the new line after `PausedCallStep`, hidden for the last turn while the live list is not empty.
- `src/ts/process/utility/schedules/runCopy.ts`: two cases in `outcomeHeadlineFor`; new `lastReasonText`.
- `src/lib/Setting/Pages/ScheduledRunsSection.svelte`: import; `scheduled-run-last-reason` line.
- `src/lang/en.ts`: `utility.steps.savedHeading`, `savedOtherHeading`, `savedOmitted`; `scheduledRuns.outcomeSkippedCap`, `outcomeSkippedTooLong`, `lastReasonCap`, `lastReasonTooLong`. Text as in the plan's table. Keys added only.
- Tests: `tests/UtilityScreen.toolSteps.svelte.test.ts` (new: T10, T11, T9 screen half, T12 marked turn), `tests/SavedToolSteps.svelte.test.ts` (new: T12, E5), one row in `tests/PausedCallStep.svelte.test.ts`, rows in `runCopy.test.ts`, `runNotices.test.ts`, `ScheduledRunsSection.svelte.test.ts`.
- `src/lib/Utility/tests/fixtures/pausedLanding.ts`: optional `steps` on `LandedCall`, passed to the real `landingHeader`, so marked turns come from the real producer and intake.

## Base proof (application code before this step, new tests in place)
Command: lightrun vitest on the toolSteps, ScheduledRunsSection, runCopy, runNotices and PausedCallStep files. Result: 8 failed, 267 passed.
- T10 (R): `expected '  Utility  Mode ...' to contain 'notes/a.txt'`.
- T30 (R) copy: `expected 'Scheduled run skipped' not to be 'Scheduled run skipped'`. Toast row: posted texts did not contain "token cap" / "too long".
- T31 (R) Settings row: no reason element (`toContain` on null).
- Also failing on base, as they need the new code: T11, T12 (screen and PausedCallStep), T31 runCopy (no `lastReasonText`, not an assertion-level proof).
- T9 (G) passed on base.
- SavedToolSteps.svelte.test.ts was not run on base (the component did not exist).

## Mutants (one at a time, restored byte for byte, all killed)
| Mutant | Failing tests |
|---|---|
| T11: saved line also on the last turn while the live list is there | T11 |
| T12: `pausedStepsOf` returns all when some are marked | T12 (2) |
| T12: marked turn uses the plain heading | T12 screen |
| T9 (own): paused turn without marks gets a line | T9 |
| T30: cap has no headline case | T30 (2) |
| T30: length has no headline case | T30 (2) |
| T31: cap has no reason case | T31 (2) |
| T31: length has no reason case | T31 (2) |

## Final run
`lightrun vitest run src/lib/Utility ScheduledRunsSection.svelte.test.ts scheduledRunsContinue.svelte.test.ts runCopy.test.ts runCopyContinue.test.ts runNotices.test.ts --maxWorkers=2`: 124 files passed, 1987 tests passed. Log: `code3-full.log` beside this file (base: `code3-base.log`, mutants: `mutants3.log`).

## Deviations
- None from the plan's behaviour. The fixture change above is in a test helper of these files.

## Not done / not tested
- Locales, localeParity, `pnpm check`, build, full suite: not run.
- T11 "Undo of the live list still there" uses a faked folder undo journal; it shows the button stays, not that undo works.
- No visual or screen-reader check (M3 is a hand row).
