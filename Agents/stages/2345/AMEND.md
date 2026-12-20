# #2345 plan amendments (binding, Gate 1 round 2 [EDITORIAL], `g1-r2.md`)

The plan is `PLAN.md` (r1) as changed by `PLAN-r2.md`; this file adds N1-N4.

- N1: T19b's fixture is the production `deliver` adapter (the same function `productionIntakeSeams` uses) over the real `showReport` and `onScheduleRunEvent`; X10n lives in that adapter returning true only for `shown`. The existing intake env's push-spy `deliver` has no dedupe.
- N2: A12 and I8 are scoped to "a claim's own reports never delay its run" (T28, X27). `record`, `settle` and the boot-pass retry still await `outcomes`.
- N3: T1, T3 and T27 flush (as `tests/scheduledRunBootNative.test.ts` `flush()` does) before `off()` and the assertions; T3 needs r1 in the DB fixture.
- N4: `draining` is cleared in a `finally`; T13 covers a fake drain that throws once.
- Obligations for #2393 (PR body): keep any taken report even while hidden (R4); do not read `running` as "a runner is alive" (R7); `runnerStatus()` stays `waiting-for-host` on a page that never calls `scheduledRunsAtBoot` (the read-only legacy page).
