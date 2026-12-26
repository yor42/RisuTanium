STATUS: DONE (stages 5, 6, 7). Type check not run (CI only). localeParity fails as expected on 8 new keys.

# #2602 stages 5, 6 and 7

Worktree C:/Projects/RisuTanium/.claude/worktrees/pauseb3, uncommitted. The tree was clean at start. No git writes. scheduledRun.ts and runContinuation.ts not edited. CRLF kept, new files CRLF. No existing test file or assertion was edited.

## Decide or know first

1. **`pausedCall.ts` cannot import `runContinuation.ts` at run time.** `runContinuation` imports `scheduleRunModel` (`scheduleRunTarget`), which pulls in platform modules. A run of my new node-environment tests failed with `ReferenceError: window is not defined`; `pausedCall.ts` states that it imports no platform module, and its node-environment importers would be affected. The import is now type-only, and:
   - `PauseEntry.run` is `unknown`: the stored value as read. Consumers call `readStoredRun(entry.pause.run)`.
   - `buildPauseEntry` does NOT group rows. **Stage 9 and 11 must pass `groupRows(rows)`** (checklist 9), also when rows of earlier parts are joined with new ones.
   - The 16 KiB limit of `run` is a local constant mirroring the server (`PAUSE_RUN_BYTES`).
   - `landingHeader` reads the asked rows with its own narrow guard (`isAskedRow`). A run that `readStoredRun` would refuse for another broken row still has its asked calls named.
   - Optional cleanup, not needed for correctness: move `runFormatGoesOn` out of `runContinuation.ts`; then `pausedCall` could use `readStoredRun`, `groupRows` and `RUN_BYTES` directly.
2. `LivePause` and `readQuestion` now read `continuing`. `stepWaiting` does not treat it until stage 10 (checklist E3 covers this; nothing writes the state yet).

## Stage 5: record

Files: `pausedCall.ts`, `schedTools.ts`, `schedExternal.ts`, `tests/pausedRecordContinue.test.ts` (new).

- `landingHeader`: inputs `noReply?: NoReply`, `bodyBytes?`; `blob.earlier` (last two asked rows, a denied one with reason `user`), `call.noReply`, `paused-run` when there is `earlier`, `noReply` or a body. E8: `ran`, no body, no reason and `earlier` gives `request-failed`.
- `recordNeeds` has a fourth argument `pausedRun`.
- `buildPauseEntry`: `run`; 8,192 bytes kept free with it; a `run` that does not fit is dropped at question 1, and the builder returns null at a later one.
- Readers: `continuing`, `question`, `firstQuestion` (absent means 1) on `LivePause`; `firstQuestion` on `Question`; `run` kept on a read entry.
- Merged totals: `mergeToolsMembers` (schedTools), `mergeExternalMembers` (schedExternal; rows matched by name, `moreTools` added, `left` the larger).

Tests: today's bytes compared literally with `fixtures/pause016Record.json` (entry from `pause016Entry.json`, its `tools` taken from the record, since the runner updates them on resume), also with a first-part `run`. T32 with real builders over three parts. E8 at the builder.

Mutants: E8 removed (killed, "a reply-less change that ran says request-failed"); reserve left at 4096 (killed, "keeps more of the landing line free"); every row counted as earlier (killed, "gives the same bytes with a stored run of its first part").

## Stage 6: intake, steps, notice

Files: `scheduleIntake.ts`, `runCopy.ts`, `lib/Utility/PausedCallStep.svelte`, `lang/en.ts`, tests `nodeIntakeContinue.test.ts`, `pausedCallStep.test.ts`, `runCopyContinue.test.ts` (new).

- Intake: `paused-run` known; steps are `earlier` then `call` with `noReply`; held `parse` for a bad `earlier` or `noReply`, no call, `ran` with neither text nor `noReply`, or `paused-run` without `paused-call`. Records without `paused-run` follow today's rules.
- Notice (MC-16916): after the covered save and `afterImport`, before the consume, `deliver` with `failed`; only `rounds`, `tool errors`, `cap-tokens`, `stopped` are passed as reasons; `at` is the row's time (the record header's `at` on Node). No listener: held `after-import`.
- `PausedCallStep` shows a second line (`paused-call-then`) for a step with `noReply`.
- **New en.ts keys, under `scheduledRuns`, for the translator:** `pauseContinuing`, `pauseThenRounds`, `pauseThenToolErrors`, `pauseThenDayLimit`, `pauseThenTimeout`, `pauseThenStopped`, `pauseThenInterrupted`, `pauseThenEnded`. Texts are those of the plan's table.
- `pauseContinuing` and its branch in `pauseStateText` (tested first) are done here because `runCopy.ts` is not in the stage 13 file list. Stage 13 does not need to add the key.

Reproducers (R), each against the HEAD source of the one file, with the rest of this work in place:
- T26/T40, HEAD `scheduleIntake.ts`: 23 failed, 1 passed; `expected [ { kind: 'intake-held', ... } ] to deeply equal []`.
- T30a, HEAD `PausedCallStep.svelte`: 14 failed, 1 passed; `expected [] to deeply equal [ Array(1) ]`.
- `pausedRecordContinue.test.ts` calls new exports (class N), so no base claim.

Mutants, all killed in `nodeIntakeContinue.test.ts` unless named: M16 (`paused-run` left out of needs); M17 import (usage added again on `exists`); M26a (notice with a reply); M26b (notice for an earlier build's record); M27 (consumed before the notice); no hold without a listener; `ran` without reason imported; `continuing` not tested first (`runCopyContinue.test.ts`).

## Stage 7: transport and day charge

Files: `nodeRunnerTransport.ts`, `nodePauses.ts`, `scheduleClaimPort.ts`, tests `scheduleDayCharge.test.ts`, `nodePausesContinue.test.ts` (new).

- Transport: `pauseContinue`, `pauseAgain`, `pauseFinish(..., body64?)` (body omitted when absent), `scheduleContinueCapable` from the same single `/api/caps` read.
- `NodePauseSeams`: `goesOn`, `proceed` (the `continue` route), `again`, `finish(..., body64?)`, `chargeDay(ticket, tokens, last, now)`.
- `chargeScheduleDay(ticket, tokens, last, now = Date.now)` answers `{ ok: true, tokensLeft }` or `{ ok: false, reason }` with `cap-tokens`, `day-unreadable`, `sealed`, `failed`, `unreadable`, `unsupported`. Never rejects. With an unreadable day and `last`, the Stop mark is still removed. Native port unchanged.

Tests: T17a (add, day change, cap, unreadable day, seal, failed write, mark handling).
Mutants: M13 day (tokens start at zero), M28a (first charge removes the mark), M28b (last one leaves it), continue capability ignored. All killed.

**Not tested here:** the caller rule "the call with `last` never holds back a complete reply" (checklist 7). There is no caller yet. The unit rows only show that the call resolves with a result. Stage 9 must test it in the runner. T40's "page closes" case is modeled as no listener, then a new intake with a listener.

## Commands (through lightrun.mjs, vitest --maxWorkers=2)

1. First run of the new files: exit 1, the `window is not defined` failure above.
2. 27 files (new, direct importers, two `lib` tests): exit 0, 899 passed.
3. 17 mutant/reproducer runs (`s567-mutants.py`): all KILLED; sources restored, `git diff --stat` unchanged apart from my own edits.
4. 61 test files importing the changed modules (directly, from the schedules test folder) plus `src/lang`: exit 1, 1927 passed, 7 failed. All 7 are `localeParity` (ko, cn, zh-Hant, vi, de, es, ja) on the 8 keys above.

Not run: pnpm check, tsc, svelte-check, build, full suite.

## Amendment requests

None required (see point 1 for the optional one).
