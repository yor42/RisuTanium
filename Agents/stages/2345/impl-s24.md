STATUS: S2 AND S4 IMPLEMENTED, GREEN (folder src/ts/process/utility/schedules + src/ts/bootstrap + src/ts/android: 129 files / 2508 tests pass; svelte-check 0 errors)

## Changes (all under src/ts/process/utility/schedules/, CRLF kept, verified no LF-only lines)
- scheduleIntake.ts: seam `deliver(report): boolean` (told now or earlier). New exported `deliverForIntake` (true for `shown` and `already`), used by `productionIntakeSeams`. Non-success branch: `offerReports` returns the claim keys to ack (report null, not reportable, id not in `runIds`, or `deliver` true); new `ackSettled` acks that subset, answers `acked` only when every row was acked and the ack ok, else `{deferred, counted:false}` (no ack call when none). Success branch and `ack` untouched. `dbRunIds` replaced by `runIdsOf(DBState.db)`. Header comment states the rule.
- nativeClaimPort.ts: `reportsOf` keeps only reportable rows (`isReportable`). (No host claimKey was involved in `reportsOf`; nothing else to drop.)
- scheduleHostLifecycle.ts: `IntakeTrigger` gains `'report'`.
- scheduleRunEvents.ts: thin exported `deliver` wrapper removed.
- scheduledRunBoot.ts: `runnerStatus()` and `setStatus` (one `runner-status` event per change); `finishBoot` (bootReady, status `running`, `setReportDrain`) on both paths before `await startScheduledRunsIfOn()`; `nativeDrain` = `void runIntake('report')` plus the state-file drain; `no-host` for a non-Tauri store; `gave-up` on `probe-gave-up` (sink), incarnation null, `registerPageInstance` false, and any rejection before `bootReady` (`scheduledRunsAtBoot` wrapper rethrows; unknown-probe continuation sets it, then logs); reset restores `waiting-for-host`. Started cache: a rejected start clears `started` if still the same promise, then rethrows.
- Tests: scheduleIntake.test.ts (env `taken`, seam returns boolean, T16, T17, T18, T19, partial-ack, T19b with `deliverForIntake` over real `showReport`/`onScheduleRunEvent`, adapter test), nativeClaimPort.test.ts (T20), scheduledRunBoot.test.ts (T22, T21 node/desktop; three existing tests now filter outcome events because status events share the listener), scheduledRunBootNative.test.ts (stores.svelte mock, T21 open/unknown, T21 gave-up cases, T21r, T21s, re-probe rejection, T26, T23, no-pending-no-report-pass; existing six-unknown test also asserts gave-up status/event), scheduleRunEvents.test.ts (wrapper test and import removed).

## Red before green (red24.txt): code as it was, tests added
17 failed: T20 (done/claimed row returned); T22 ("start failed" from the second start, cached rejection); T21 x6 (`runnerStatus is not a function`) and the six-unknown status assertion (`expected [] to deeply equal [runner-status gave-up]`); T26 and T23 (`expected ['boot'] to deeply equal ['boot','report']`); intake T16 (`expected ['ack:ck1'] to deeply equal []`), T17 (report offered), T19, partial-ack (`ack:ck1,ck2`), T19b (`seams.deliver is not a function`), adapter test (`deliverForIntake is not a function`). Guard T18 passes before and after, as planned.
Note: T19b cannot run against pre-fix code (the production adapter did not exist as a function); it is new-only in practice.

## Green
- node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules src/ts/bootstrap src/ts/android: Test Files 129 passed, Tests 2508 passed (green24.txt).
- svelte-check (node --max-old-space-size=8192 ... --tsconfig ./tsconfig.json): COMPLETED 11994 FILES 0 ERRORS 9 WARNINGS (existing, unrelated) (check24.txt).

## Mutants (script mutate24.ps1, results mutants24.txt; each restored, hash verified restored=True)
- X10n (adapter true only for `shown`) -> T19b, adapter test
- X14 (intake acks every row) -> T16 (+ T19, partial, T19b, two existing tests)
- X15 (withholds done / deleted-id rows) -> T17, T18, partial
- X16 (success ack gated on show) -> T18
- X17 (`started` not reset) -> T22
- X18 (no gave-up) -> T21 gave-up test, T21r, six-unknown, re-probe
- X22 (native drain without `runIntake('report')`) -> T26, T23
- X23 (rejection before bootReady keeps waiting) -> T21r, re-probe
- X24 (gave-up after bootReady) -> T21s

## Deviations / notes
1. Adapter name `deliverForIntake` (exported from scheduleIntake.ts, as N1 requires one shared function).
2. T21 split: node/desktop in scheduledRunBoot.test.ts, native cases in scheduledRunBootNative.test.ts.
3. The native boot test now mocks `stores.svelte` (the drain loads DBState lazily); the real module raises an unhandled error in the test.
4. `runIdsOf` now backs the intake's `runIds`, so a state with an unreadable list yields an empty set as before.
5. T23 covers the state-file part through a real `recordOutcome` entry; no report pass runs when no request is pending (test added).

## Open issues
None blocking. Scratch files only under %TEMP%; no git writes. No Kotlin, en.ts, Svelte, runCommands.ts or scheduleClaimPort.ts touched by this stage.
