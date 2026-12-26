STATUS: DONE (stage 4 of #2601; type check not run, CI only)

# Stage 4: watcher, staying notice, browser notification, Settings list

## Summary
Implemented and tested. All named mutants killed on assertions. No amendment needed; no file outside the list was edited. Nothing committed.

## Files (all under C:/Projects/RisuTanium/.claude/worktrees/pauseb2)
New (CRLF, like their neighbours):
- src/ts/process/utility/schedules/pausedQuestions.svelte.ts: rows, the one staying task toast, the closed set, and the watcher's two hooks (`requestPauseRead`, `answerPausedQuestion`). Imports the language table and the toast host only.
- src/ts/process/utility/schedules/pauseNotify.ts: post, close, the last-64 keys, `pauseNoticesPossible()`.
- src/ts/process/utility/schedules/pauseWatch.ts: `startPauseWatch(): () => void`.
- src/ts/process/utility/schedules/tests/pausedQuestions.svelte.test.ts (T22)
- src/ts/process/utility/schedules/tests/pauseWatch.test.ts (T18 to T21)
Changed:
- src/ts/process/utility/schedules/scheduledRunBoot.ts: end of `bootNodeViewer` only.
- src/lib/Setting/Pages/ScheduledRunsSection.svelte: one line per question with Answer; asks one read on mount.
- ScheduledRunsSection.svelte.test.ts (T23), tests/scheduledRunBootNode.test.ts (T24, `net.pauses` cap and the pauses route).

No pre-existing edits were present (the tree was clean).

## Brief points, item by item
1. Hidden condition: `hiddenNeedsRead()` is called in `arm()`, which runs at each hide, at a start while hidden, and after each read (so after each hidden tick). Nothing is cached. A running hidden timer is not reset by other reads.
2. A hidden tick calls `read()` only: one GET. Intake is asked only when a row disappears while visible. A revision seen while hidden is ignored.
3. A failed read (throw or unreadable answer) changes no row. A key is remembered only after the constructor succeeded, and by key alone.
4. Notification: title `pauseNotice(1)`, body = `noticeName(blob.text)`, tag `risu-pause-<key>`. No path, summary or content. It is posted when `pagePostsHere()` says yes.
5. Teardown removes the visibility and revision listeners, clears the timer, closes notifications and ends the toast. A read still running at teardown applies nothing and arms nothing (mutant X-teardown).
6. On demand: the boot imports `pauseWatch` dynamically after `schedulePauseCapable()`; the section imports only the light state module. The three graph tests pass.

## Tests
All new behaviour (class NEW), so there is no pre-fix base failure.
- T18: `pauseWatch.test.ts` "T18 a hidden page" (6 rows)
- T19: "T19 one notification per question" (6 rows)
- T20: "T20 a notification that could not be made"
- T21: "T21 a question that disappears" (2 rows)
- Extra: "a visible page" (10 s timer, visible/revision reads, coalescing, teardown, one window per key, row shape)
- T22: `pausedQuestions.svelte.test.ts` (5 rows)
- T23: `ScheduledRunsSection.svelte.test.ts` "T23 the waiting questions of a schedule"
- T24: `scheduledRunBootNode.test.ts` "T24 ..." (2 rows)
The listings come from the real `server/node/schedulePauses.cjs` with entries from the real `buildPauseEntry`.

## Commands (all through lightrun, `--maxWorkers=2`)
- First run of the four new or changed files: exit 1, 2 failed / 134 passed. Both failures were a test fixture error (the server's `remove` refuses a waiting entry); the fixture now deletes the entry file as a landing does.
- pauseWatch.test.ts again: exit 0, 21 passed.
- Run A: scheduledRunBoot, scheduledRunBootNative, scheduleNoticeViewer, runNotices, heldRunChanges, heldRunsNotice, runDormancy, RemindersSettings: exit 0, 156 passed.
- Run B (parallel with A): scheduleModuleGraph, utilityEagerGraph, stackMapperEagerGraph, nodeRunnerBoot, nodeOutboxDrain, pausedCall: exit 0, 113 passed.
- Final, after the mutants: the four new or changed test files: exit 0, 136 passed. `sha256sum -c` over the six mutated sources: all OK.

## Mutants (script pauseb2/mut/s4mut.py, results mut/s4mut-results.log, each restored in `finally`)
All KILLED, exit 1 with AssertionError; none "not run".
M21, M21b, M22: T18. M23, M24, M25: T19. M26: T20. M27, M28: T21. M29: T22. M30: T23. M31: T24. M9c: T23 (T7 not re-run for it here). X-teardown (extra, both stopped guards removed): the teardown row.

## Deviations from the plan
- T18 names `createRun`; pause cannot be chosen through it yet (`RunAuthorityInput.onException` has no 'pause' until stage 5). The row puts a card-shaped run item with `onException: 'pause'` into `DBState.db.utilitySchedules` after the start. Stage 5 could switch it to `createRun`.
- The section reaches the watcher through two hooks in the state module, not by importing `pauseWatch`; `answer(key)` and the one read are as planned.
- `canNotify()` in the plan is `pagePostsHere()`, per the brief.
- `readPauseListing` does not return `question`, `expires` or the message text, so `pauseWatch.readRows` takes those three from the same answer body. `pausedCall.ts` is not edited.

## Not verified / open
- `pnpm check` and svelte-check not run (forbidden here; CI does it).
- `pauseNoticesPossible()` has no test yet; its user is the card (stage 5, T29).
- No real browser check of the notification or hidden-tab timing (the plan's hand check).
- localeParity stays red for the 7 locales (not this stage); not run.
