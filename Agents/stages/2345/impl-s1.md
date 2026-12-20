STATUS: S1 IMPLEMENTED, GREEN (schedules folder 67 files / 1441 tests pass; svelte-check 0 errors)

## What changed (all under src/ts/process/utility/schedules/, CRLF kept)
- scheduleLedger.ts: `isReportable`, `isMarked`; `interruptedRecord` drops `reported`.
- scheduleClaimPort.ts: `newEntry` always drops `reported`; a stranded claim becomes `prior` (earlier unshown prior goes to `reports`, shown one dropped); a non-claimed reportable unmarked raw moves to `prior` without its own prior (its inner unshown prior displaced to `reports`); otherwise the copied `prior` stays; `settle` drops `reported`.
- scheduleReportStore.ts (new): `createStateFileReportStore` (`unreported(ids)`, `ackReport(report)` compare-and-set on slot, slotAt, state, at; entry or prior; copy-on-write; sealed at start or after read writes nothing), `drainStoredReports(store, ids, show)` (never throws; acks `shown` and `already`).
- scheduleRunEvents.ts: `showReport` (not-reportable before key check; key kept on take), `ReportShow`, `ScheduleRunnerStatus` + `runner-status` event, `setReportDrain`, `requestReportDrain` (union coalescing, null absorbs, pending until a drain is registered, loop in try/finally, never rejects, returns the running promise), attach queues a full request in a microtask, `reportOutcomes(ids, displaced)`, reset forgets drain/pending/draining. Thin `deliver(report, notify)` wrapper kept (returns `showReport(...)==='shown'`) so the untouched scheduleIntake.ts compiles (accepted deviation; S2 removes it).
- scheduledRun.ts: seam `outcomes(ids|null, displaced)` (production `reportOutcomes`); `record` and `settle` await it, hand-built reports removed (P9); claim reports use `void seams.outcomes(...).catch(log)` before the run; boot-pass retry awaits `outcomes(null, reports)`.
- scheduledRunBoot.ts: `resolveAbandoned` delivers nothing; stranded listener = `requestReportDrain(null)`; drain registered on both paths after `bootReady = true` and before `await startScheduledRunsIfOn()`. Drain = `drainStoredReports` over `ids ∩ runIdsOf(DBState.db)`, DBState loaded lazily by dynamic import inside the drain (so the boot graph stays light). No native `runIntake('report')` (S2).
- scheduleList.ts: pure `runIdsOf(db)`.
- Tests/harness: tests/scheduledRunHarness.ts (`portSkewMs`, `outcomes` seam = harness notify + real drain), tests/scheduleReportStore.test.ts (new), scheduleClaimPort.test.ts, scheduleRunEvents.test.ts (deliver tests replaced by showReport/drain tests), scheduledRunBoot.test.ts (T1, T3 edit, T27, stores.svelte mocked), scheduledRunSettle.test.ts (T15, T28).

## Red before green (outputs saved: %TEMP%\risu-b715\schedeng\red1.txt, red2.txt)
Behaviour reproducers run against unfixed source (only the test and harness option added):
- red1: scheduleClaimPort.test.ts 8 failed (T6 x2, T7 x2, T9 x4: e.g. "expected undefined to deeply equal { slot: 'old' ... }", "expected true to be undefined"); scheduledRunBoot.test.ts 2 failed (T1 "expected [] to deeply equal [ { kind: 'outcome' ...} ]", T27); scheduledRunSettle.test.ts 2 failed (T15: "expected 1797681600000 to be 1797681600005", "... 1797681600007").
- red2 (new-only): scheduleRunEvents.test.ts 13 failed ("showReport is not a function", drain functions absent); scheduleReportStore.test.ts suite fails to import `../scheduleReportStore`.
- Green: green4.txt, `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules` -> Test Files 67 passed, Tests 1441 passed.
- svelte-check (node ... svelte-check --tsconfig ./tsconfig.json, 8 GB heap): COMPLETED 11994 FILES 0 ERRORS 9 WARNINGS (existing ones, none in schedules; check.txt).

## Mutants (scratch, in-tree then restored byte-exact; mutants.txt). Each fails at least one repository test
X1 -> T24, T9 (outcome, claim); X2 -> T9 settle; X3 -> T9 resolve; X4 -> T11; X5 -> T11 seal-during-read; X6 -> T2, not-reportable test; X7 -> T10; X8 -> T6, T7; X9 -> T7; X10s -> T25; X11 -> showReport tests, T2; X12 -> done test; X13 -> attach test, T1, T3, T27; X21 -> pre-registration test, T1, T3, T27; X25 -> union and null tests; X26 -> T27; X27 -> T28. Not run (native/S2/S4): X10n, X14-X18, X20 (covered through X8/T6, T25 only), X22-X24. X19 cannot be mutated (the runner no longer builds reports); T15 is the reproducer.

## Deviations / notes
1. `deliver` wrapper kept (accepted by the coordinator).
2. Boot-pass retry calls `outcomes(null, reports)` only when `reports.length > 0` (otherwise an empty pass would block the first run on a full drain, and the awaiting call hung T28's stub). Behaviour for any real displaced report equals the plan.
3. T25 and T7/T8/T24 live in scheduleReportStore.test.ts (they need ackReport), not scheduleClaimPort.test.ts; literal-mark variants of T6/T7/T9/T12 are in scheduleClaimPort.test.ts. T28 is a claim wrapper that returns a displaced report (the pass sweeps stranded claims before the claim, so a seeded stranded ledger never reached the claim path).
4. The boot tests mock `stores.svelte` (a real import runs the parser $effect without a selId store and raises an unhandled error).
5. Existing tests needed no other update: the whole schedules folder passes unchanged apart from the files above.
6. `scheduleIntake.ts` still has its own `dbRunIds`; reuse of `runIdsOf` there is S2.
7. T19/T19b, T16-T18, T20-T23, T26 and the S4 status/started cache are not done (S2/S4).

## Open issues
None blocking. Note: the boot-pass `await seams.outcomes(null, ...)` can hold the first pass if a drain never completes; production drains always complete (listing is a bounded state step), but this follows the plan's "boot-pass retry awaits".
