STATUS: DONE (stages 1 and 2; type check not run; localeParity red as expected)

# #2601 stages 1 and 2

## Summary
Stages 1 and 2 are implemented. Stages 3 to 5 are not started and `bootNodeRunner` is untouched. No commits.
`pnpm check` / svelte-check was not run (CODER.md forbids it); TypeScript correctness is left to CI.
localeParity is red for ko, cn, zh-Hant, vi, de, es and ja with 32 missing keys and no other difference reported as extra.

## Files (all CRLF, matching the worktree)
- server/node/scheduleOutbox.cjs: new `classOf`, exported.
- server/node/schedulePauses.cjs: only the branch in `create` that used `outbox.has`.
- src/lang/en.ts: 32 new keys under `scheduledRuns`.
- SC/runCopy.ts: `lastLine` reads `reason`; new `pauseStateText` (with type `PauseStateFacts`) and `pausedStepText`.
- SC/runNotices.ts, SC/nodeOutboxDrain.ts (`notify` takes the text), SC/scheduleRecordKey.ts (`PAUSE_ATTEMPT`), SC/scheduledRun.ts (import).
- src/lib/Utility/PausedCallStep.svelte (new; module script exports `pausedStepsOf`), src/lib/Utility/UtilityScreen.svelte.
- Tests: SC/tests/{schedulePausesServer,nodeRunnerPause,runCopy,runNotices,nodeOutboxDrain}.test.ts, src/lib/Utility/tests/UtilityScreen.schedule.svelte.test.ts, new src/lib/Utility/tests/PausedCallStep.svelte.test.ts and src/lib/Utility/tests/fixtures/pausedLanding.ts.
- runNowAction.ts not edited: it passes the whole ledger entry to `lastLine`.
- Pre-existing edits: none (worktree was clean).

## Tests per id, with the base failure (original of the one source file put in place)
- T1 (a, b) RR, base schedulePauses.cjs: `expected { status: 200, body: { exists: true } } to match object { status: 409, ... }` in both. (b) clears the injected fault before `create`.
- T2 CG: passes on base and after.
- T3 RR: base `expected { ...ledger entry } to match object { state: 'done' }`.
- T4 RR, base runNotices.ts: `expected [ { kind: 'info', ... } ] to deeply equal []`.
- T5 RR, base runCopy.ts: `expected 'Last: failed ...' to be 'Last: stopped to ask you ...'`.
- T6 RR, base nodeOutboxDrain.ts: `expected [ ...(2) ] to deeply equal [ ...(2) ]`. The existing D1 row that expected the reply words for two dropped questions now expects the question words.
- T7 NEW: every row of the stage 2 table, unknown outcome and reason, pinned schedule sentence, expired line without "answer", `pauseStateText` order.
- T8 RR, base UtilityScreen.svelte: `expected '... Utility ...' to contain 'note.txt'`.
- T9 NEW: landed reply shown; attempt-1 reply and chat turn show nothing; markup in a path stays text.

## Mutants (each applied alone, named test run, restored)
| Mutant | Killed by |
|---|---|
| M1 dropped treated as landed | T1 (a, b), T3 |
| M2 deliver refused too | T2 |
| M3 releaseLanded before refusing | T1 (b) |
| M4 paused return removed | T4 |
| M5 return before the change report | T4 |
| M6 lastLine ignores reason | T5 |
| M7 reply words for a question | T6 |
| M8 error worded as not changed | T7 (3 rows) |
| M9 unknown outcome worded as changed | T7 (3 rows) |
| M9b schedule sentence names the schedule only | T7 |
| M9c expiry asked before resuming | T7 (T23 belongs to stage 4) |
| M10 any attempt number | T9 |
| M11 path rendered as markup | T9 |

## Commands (through laneA/lightrun.mjs, vitest --maxWorkers=2)
- Stage 1 targeted runs: final state exit 0 (an earlier run failed on T3's own setup, fixed with a mkdir in the test).
- Wide run, 46 files (node outbox server tests, schedulePausesServer, nodeRunnerPause, nodeRunnerResume, nodeOutboxDrain, pausedCall, scheduledRun, nodeIntake, runNotices, runCopy, all UtilityScreen.* files, PausedCallStep, utilityEagerGraph and others matched by the globs): exit 0, 46 files / 978 tests passed.
- scheduleModuleGraph, scheduleRunRule, localeParity, pluralCounts, productName: exit 1; 359 passed, 7 failed, all seven are the localeParity rows above.
- `git diff --stat`: 15 tracked files, 308 insertions, 23 deletions, plus the 3 new files; no mutant or base original left (every mutant run restores from a copy, and the diff was read afterwards).

## Deviations and assumptions
- `pausedStepText`: `denied` with a reason other than `expired` reads as "You denied it". The table lists only user/none and expired, which are the reasons the runner writes.
- T3 drops the record by a restore-clear that keeps the restore generation (epoch change), since the runner seam reads generation 0. It also re-creates the outbox directory, which an earlier row's cleanup removes.
- T9 markup case edits the saved step's summary after landing: the builder turns a path with `<` into `<invalid path>`.
- One shared test fixture file was added (fixtures/pausedLanding.ts), not named in the plan.
- The empty text block is left out only where `PausedCallStep` can show (saved conversation, finished assistant turn, empty content, landed paused step).

## Amendment checklist
No numbered amendment checklist was in the dispatch. Gate 1 items named in CODER.md: T1 (b) clears the fault before `create` (done); T32 is stage 5 or later, not touched.
No amendment requested.

## Open points
- Seven non-English locales need the 32 keys before the PR opens.
- Stage 1 changes the stored-question contract: the plan routes its review to opus-reviewer.
