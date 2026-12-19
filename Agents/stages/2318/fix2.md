DONE

# schedui fix2 (#2318), sonnet-coder

## Changes
- F1: ScheduledRunsSection.svelte: meta line is now the title only (scheduled-run-meta); a second p scheduled-run-preset `runsWith(presetName)` renders only when presetName is not null. joinParts and its tautology test removed from runCopy.ts / runCopy.test.ts (no other user). Section test: title 'Trip plan' exactly, 'Runs with Alpha' exactly, none for a null preset.
- E1: RunFailure gets `max?: number`; `fail()` extra accepts `max`; both createRun max-schedules failures carry `{ max: pre.maxSchedules }`. runCopy `failureText(failure)` lost its second arg and uses failure.max; a max-schedules failure without max answers failGeneric, never 0. Card and section no longer keep a local maxSchedules. Tests: runCopy (with max, without max), runCommands T-C6 asserts max 2, card test (prepareRun no-model + createRun max 5 -> text for 5, not 0); the old card table row for max-schedules (no max) removed.
- E2b: empty line hidden when offApp; section test added.
- E3: two Limits tests (typed value kept on refresh with new caps while an untouched field follows; untouched refresh fills). Mutant `if (!dirty)` -> `if (true)`: by reasoning, not executed (no in-place mutation): the effect re-runs on the new caps (shown by the second test passing) and would overwrite runsPerDay '12' with '40', so the first test fails.
- E4: pinned without component change: two clicks on Pause with no flush between them, setRunPaused pending; expects 1 call. Not mutant-executed; removing `if (busy) return` lets the second click (button not yet disabled) call it twice.
- E5: Hybrid row added to UtilityScreen.schedule test (saved-hybrid record mode 'hybrid'); RemindersSettings.svelte added to GUARDED; passes.
- E7: formatRunDate import removed from the section.
- Line endings kept (runCommands.ts and its test are CRLF, checked equal CR/LF counts).

## Tests (node node_modules/vitest/vitest.mjs run, from the worktree)
1. ScheduledRunsSection + ScheduledRunLimits tests + src/ts/process/utility/schedules + ScheduleRunCard test + UtilityScreen.schedule test: 45 files, 1025 tests passed.
2. src/lib/Setting/Pages + src/lib/Utility/tests + src/lang: 204 files, 2338 tests passed (only pre-existing svelte compile warnings; a "CERR config unreadable" log line, not a failure).
(ScheduleRunCard.svelte.test.ts is covered in run 1.) pnpm check not run (brief did not ask; no pnpm through the junction).

## Skipped
none.

## git status --short (tracked changes; untracked noise omitted)
M Agents/stages/2318/incidents.md (not touched by me)
M src/lib/Setting/Pages/ScheduledRunLimits.svelte.test.ts
M src/lib/Setting/Pages/ScheduledRunsSection.svelte
M src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts
M src/lib/Utility/ScheduleRunCard.svelte
M src/lib/Utility/ScheduleRunCard.svelte.test.ts
M src/lib/Utility/tests/UtilityScreen.schedule.svelte.test.ts
M src/ts/process/utility/schedules/runCommands.ts
M src/ts/process/utility/schedules/runCopy.ts
M src/ts/process/utility/schedules/tests/runCommands.test.ts
M src/ts/process/utility/schedules/tests/runCopy.test.ts
M src/ts/process/utility/schedules/tests/runDormancy.test.ts
