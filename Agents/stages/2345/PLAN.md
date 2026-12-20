STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

## Summary
#2345, Tier 2. Contracts touched: ledger read/write, the order outcome → show → ack, and the native intake ack. One PR, stages S1, S2, S4.
The plan is a pull model. Writers only make outcomes durable. `showReport` emits each report once per page life. The drains mark only what a listener took: `ackReport` on the state file, the intake's `schedAck` on native.
Departures from sizing:
- The native port gets no new ops; the intake stays the only acker (P7, removes RISK-2).
- `ScheduleClaimPort` is unchanged; a separate report store holds the state-file ops, so no test doubles change.
New defect (P9): runner reports use `seams.now()`, not the stored `at`. The runner stops building reports.
Open questions O1-O4.

## Requirements and scope
- Per MC-13930..13934 as briefed: show then mark; failed, skipped and missed only; `runnerStatus()` (`setScheduleSwitch` unchanged); no L3; at most 2 pending per run; deleted runs dropped; an ack never blocks a run; no notifications.
- Engine only. `v:1` stays; the one new member is `reported: true` on an entry or its `prior` (MC-350). Out of scope: S3, #2346, Node, UI (#2393), Kotlin.

## Approach and stages
Paths are under `src/ts/process/utility/schedules/`.

S1, state file and pipeline:
1. `scheduleLedger.ts`: add `isReportable` (failed, skipped, missed) and `isMarked`. `interruptedRecord` (:199-205) deletes `reported`. `readRunEntry` is unchanged, so readers ignore the mark.
2. `scheduleClaimPort.ts`:
   - `newEntry` (:118-139) always deletes `reported` (RISK-1).
   - Stranded: an earlier `prior` goes into `reports` only when reportable and unmarked.
   - New: a non-claimed raw that is reportable and unmarked moves to `prior`, without its own `prior`. That inner `prior`, if reportable and unmarked, is displaced into `reports` (D2).
   - Otherwise the copied `prior` stays. `settle` (:274-281) deletes `reported` (P10).
3. New `scheduleReportStore.ts`:
   - `unreported(ids)`: one read step over the requested ids only (F-S3); per id, the unmarked reportable `prior`, then the entry (at most 2).
   - `ackReport(r)`: one write step. Compare-and-set on slot, slotAt, state and `at` against the entry or `prior`; sets `reported: true` copy-on-write. No match is `acked:false`; a seal at the start or after the read writes nothing.
   - `drainStoredReports(store, ids, show)`: list, then ack each report `show` answers shown or already. Never throws.
4. `scheduleRunEvents.ts`:
   - `showReport(r, notify)` replaces `deliver`. It answers `not-reportable` before the key check, `already` on a page-life key, else `shown` (key kept) or `not-taken`. The key is kept on take, not on ack (D6).
   - `setReportDrain` and `requestReportDrain(ids|null)`: coalesced (one run plus a rerun flag), never reject.
   - `onScheduleRunEvent` queues `requestReportDrain(null)` in a microtask after adding the listener (replay on attach).
   - `reportOutcomes(ids, displaced)`: show the displaced reports, then await the drain.
   - Rewrite the header (:3-10). Add the event `{kind:'runner-status', status}`.
5. `scheduledRun.ts`: the seam `outcomes(ids|null, displaced)` replaces `deliverReport` (:185-187).
   - `record` (:190-199) calls `outcomes([id], result.reports)`; the hand-built report goes.
   - Claim reports (:308-310) go through it when there are any.
   - `settle` (:330-336) calls `outcomes([id], [])` when ok and not done.
   - The boot-pass retry (:626-633) calls `outcomes(null, reports)`. Production passes `reportOutcomes`.
   - CC-B1 is unchanged: commit, settle, show, ack.
6. `scheduledRunBoot.ts`:
   - `resolveAbandoned` (:45-52) delivers nothing. The stranded listener (:78-84) becomes `requestReportDrain(null)`. Conversions are durable through `interruptedRecord`, so `scheduleClaimRegistry.ts:87-96` loses nothing and stays unchanged.
   - After `bootReady`: `setReportDrain` keyed by current run ids (intersected with the requested ids), then one drain. The ids come from a new pure `runIdsOf` in `scheduleList.ts`, read from `DBState` lazily. The DB is loaded first (`bootstrap.ts:614-623`). `scheduleIntake.dbRunIds` (:585-596) reuses it.
7. Harness: the `outcomes` seam uses the harness notify plus a real `drainStoredReports`; new option `portSkewMs`.

S2, native:
1. `scheduleIntake.ts`:
   - The seam `deliver` keeps its name and returns a boolean, so a pre-fix run fails on the assertion, not on setup.
   - Non-success branch (:425-429): ack the rows whose report is null or not reportable, whose id is not in `runIds` (D3, unshown), or that were shown.
   - All rows acked is `acked`; some withheld is `{kind:'deferred', counted:false}`. The next pass re-offers them, and `already` makes them ackable.
   - The success branch (:345-403) is untouched.
2. `nativeClaimPort.ts` `reportsOf` (:73-85): reportable rows only (D5).
3. `scheduleHostLifecycle.ts`: `IntakeTrigger` gains `'report'`.
4. `bootNative` registers a drain: the state-file part (pre-flip ledger) plus `void runIntake('report')`. At boot only the state-file part runs, since `runIntake('boot')` (:115) already listed the host.

S4, switch gate (`scheduledRunBoot.ts`):
1. `runnerStatus()` plus a status event:
   - `no-host`: the store is not Tauri (:130).
   - `waiting-for-host`: the probe is unknown (:143-152), or boot has not ended.
   - `gave-up`: on `probe-gave-up` (:139-141) and on the early returns of `bootNative` (:97-103; O3).
   - `running`: at `bootReady` (O1).
2. Started cache (:63-75): on rejection, clear `started` if it is still the same promise, then rethrow.

## Expected files
Production (10): S1 `scheduleLedger.ts`, `scheduleClaimPort.ts`, `scheduleReportStore.ts` (new), `scheduleRunEvents.ts`, `scheduledRun.ts`, `scheduledRunBoot.ts`, `scheduleList.ts`; S2 `scheduleIntake.ts`, `nativeClaimPort.ts`, `scheduleHostLifecycle.ts`, `scheduledRunBoot.ts`; S4 `scheduledRunBoot.ts`.
Tests: `scheduleReportStore.test.ts` (new), `scheduleClaimPort.test.ts`, `scheduleRunEvents.test.ts`, `scheduledRunBoot.test.ts`, `scheduledRunBootNative.test.ts`, `scheduledRunSettle.test.ts`, `scheduledRunHarness.ts`, `scheduleIntake.test.ts`, `nativeClaimPort.test.ts`.

Unchanged: registry, `runCommands.ts`, `schedHost.ts`, Kotlin.
Grep `ScheduleClaimPort` over `src` (COMPLETE): 30 occurrences in 12 files, 6 production and 6 test. The fakes spread the real port or `h.seams`, and the interface is unchanged, so none break.

## Invariants and compatibility
- I1: every write of a new state or `at` drops `reported`: `newEntry`, `settle`, `interruptedRecord`.
- I2: only `ackReport` sets the mark. It is a compare-and-set on the slot, instant, state and `at`.
- I3: a report is marked or acked only after a listener took it in this page life.
- I4: only requested run ids are read, so reminder entries and deleted runs are never listed.
- I5: at most 2 pending reports per id. A displaced report is shown once, best effort.
- I6: native `schedAck` is called by the intake only. The import ack (:402) is unchanged.
- I7: `v:1` stays. Older builds read and copy the member (`readRunEntry`, `copyRecord`). The name passes the guard (`scheduleRecordGuard.ts:15`). It never reaches the `.bin` (INHERITED).
- I8: a report path never blocks a run.

## Acceptance scenarios
- A1: an outcome written, then a crash before the emit: reported at the next boot, once.
- A2: no listener: the report stays pending and is shown on attach, whether attach is before or after `bootReady`.
- A3: an ack failure: no re-show in this page life, shown once on the next load.
- A4: a newer slot keeps an unshown outcome in `prior`. A third outcome displaces the oldest, shown once.
- A5: a mark never hides the next outcome.
- A6: reminder entries and deleted runs are never reported.
- A7: native, no listener: failed, skipped and missed rows stay unacked, are shown on attach and are acked after. Done rows and rows of deleted ids are acked unshown. The import path is unchanged.
- A8: a native `done` is never reported.
- A9: `runnerStatus` in every boot state.
- A10: a rejected runner start is retried.
- A11: a report equals the stored entry.

## Required tests
Every reproducer is DESIGNED, NOT DEMONSTRATED. Pre-fix base: `68bffb35c` source plus the new test and harness option.

| id | sc | class | pre-fix failure (reproducers) | fixture |
|---|---|---|---|---|
| T1 | A1 | reproducer | boot with a stored `failed` r1 and a listener: no event | entry written by the real `recordOutcome`; DB has run r1 |
| T2 | A2 | reproducer | stranded claim, boot with no listener, then attach: no event | `claimed` of an earlier incarnation (as `scheduledRunBoot.test.ts:97`) |
| T3 | A2 | guard, passes before and after | a listener attached before boot gets the report once | existing :92, with r1 added to the DB |
| T4 | A1/A3 | reproducer | load 1 shows; load 2 (module reset, same store) shows nothing and the entry carries `reported:true`; pre-fix has no mark | real store |
| T5 | A3 | new-only | `ackReport` sealed: no repeat in this page life, one on the next load | seal through `clearScheduleArmsForRestore` |
| T6 | A4 | reproducer | `recordOutcome` on the next slot over an unmarked `failed`: no `prior` | real port |
| T7 | A4 | new-only | a third outcome displaces the oldest into `reports`; a marked `prior` is not displaced | real port and `ackReport` |
| T8 | A5 | new-only | claim over a marked entry, then settle `failed`: it is listed | marked through `ackReport` |
| T9 | A5 | new-only | settle or resolve of a `claimed` entry carrying `reported:true` leaves it unmarked | literal of what HEAD's claim writes (drop list `reason`, P10) |
| T10 | A6 | guard, passes pre-fix | reminder `missed`/`notified` entries and an orphan run entry are never listed or shown | reminder entry as `remindLedger` writes it |
| T11 | I2 | new-only | a stale `at` or `state` gives `acked:false` and no write; entry versus `prior`; seal | real store |
| T12 | I7 | guard | unknown members and `reported` survive claim and settle; `readRunState` views are equal | real port |
| T13 | A2 | new-only | attach requests a drain; coalescing | fake drain |
| T14 | I3 | new-only (replaces the `deliver` tests) | `showReport` answers; key on take; listener that throws; `done` | none |
| T15 | A11 | reproducer | `portSkewMs:5`: report `at` differs from the ledger's | harness |
| T16 | A7 | reproducer | intake with `deliver` false and a `failed` row: `ck1` is acked | intake env |
| T17 | A7 | reproducer | an id not in `runIds`: the report is offered | env with empty `runIds` |
| T18 | A7 | guard, passes pre-fix | `done` row and a success import with `deliver` false are still acked | env |
| T19 | A7 | new-only | a withheld row is shown once on the next pass, then acked | env |
| T20 | A8 | reproducer | `resolveAbandonedClaims` with a `done` row returns it | bridge fake |
| T21 | A9 | new-only | node, desktop, unknown, gave-up event, registration false, open | boot rigs |
| T22 | A10 | reproducer | the runner mock throws once: the second start rejects again and nothing is created | `scheduledRunBoot.test.ts` mock |
| T23 | A7 | new-only | native attach runs `runIntake('report')` and the state-file drain | native boot rig |

Intended updates: claim-port `toEqual` over unmarked outcomes gains `prior`; event tests move to `showReport`.

## Mutants to kill
| mutant | breaks | must fail |
|---|---|---|
| X1 | `newEntry` keeps `reported` | T8 |
| X2 | `settle` keeps `reported` | T9 |
| X3 | `interruptedRecord` keeps `reported` | T9 |
| X4 | ack ignores `at` | T11 |
| X5 | ack writes under seal | T11, T5 |
| X6 | the drain acks without showing | T2 |
| X7 | `unreported` ignores the ids | T10 |
| X8 | no move to `prior` | T6 |
| X9 | a marked `prior` is displaced | T7 |
| X10 | `already` is not acked | T19 |
| X11 | key added on offer | T14 |
| X12 | `done` passes | T14, T20 |
| X13 | no drain on attach | T13, T2 |
| X14 | the intake acks every row | T16 |
| X15 | the intake withholds done or deleted-id rows | T17, T18 |
| X16 | the success ack is gated on show | T18 |
| X17 | `started` is not reset | T22 |
| X18 | no gave-up | T21 |
| X19 | the runner stamps `seams.now()` | T15 |
| X20 | `prior` is not scanned | T6, T1 |

## Risks and trade-offs
- R1 (HIGH): a mark carried forward. Covered by I1 and X1-X3. opus-reviewer traces every `copyRecord` of a run entry.
- R2 (HIGH): the native ack. Covered by I6, T18 and X16.
- R3 (MED): withheld native rows are relisted on every intake pass. This is cheap: the records are already consumed, and consuming an absent key answers `absent`, which is ok.
- R4 (MED): #2393's listener must keep any report it takes, even while the page is hidden. This is an acceptance obligation for #2393.
- R5 (LOW): more `prior` members; older builds copy and read them (:121, :129).

## Premises
REOPENED:
- P1: `prior` is set only for a stranded claim (:118-139).
- P2: `deliver` drops a report when there is no listener (`scheduleRunEvents.ts:57-66`).
- P3: the intake acks whatever was shown (:425-429); the import ack is at :402.
- P4: `reportsOf` includes `done` (`nativeClaimPort.ts:73-85`).
- P5: a rejected `started` stays cached (:63-75).
- P6: the reminder ledger writes only its own ids (`remindLedger.ts:128-207`).
- P7 (REBUTS sizing 2.4):
  - The native port never acks (`nativeClaimPort.ts:27-28`), and only the intake calls `schedAck` (`schedHost.ts:277`).
  - A port ack of a failed row could strand an outbox success record: `handle` defers forever when an occurrence has no rows (:406-408).
- P8: the intake already holds `runIds` (:501, :585-596).
- P9 (NEW): the runner stamps `seams.now()` (`scheduledRun.ts:197,334`); the port stamps its own `now()` (:273, :313).
- P10: HEAD's claim drops only `reason` (:211).

INHERITED FROM SIZING:
- P11: the host ack and pruning (`SchedClaims.kt:624-675,752`); a restore keeps the ledger; no `.bin` path.
- P12: the DV definitions (`2193/DESIGN.md:211`, checked); the native post-flip run is unverified.

## Open items
- O1 (product): what `running` and `no-host` mean.
  - Recommended: `running` = boot ended with a port; `no-host` = no Tauri store; background capability comes from `activeClaimPort().kind`.
  - Alternative: `no-host` = a page-only runner.
- O2 (product): entries from before this build carry no mark, so the first boot shows up to 2 old outcomes per run, once. Recommended: accept. The UI lock means there is likely no live data, and a cutoff needs a new member, which is out of scope.
- O3 (product): a failed native registration is `gave-up` (recommended), not a state-file fallback.
- O4 (process): the DV rows need #2393's listener. Recommended: run them after #2393.
  - The engine exposes events, `runnerStatus()`, `activeClaimPort()` and the `reported` mark (read over run-as). No debug global.
  - DV-4: one report, the entry marked, nothing on a second relaunch.
  - D-off: one `failed: stopped` (existing, `scheduledRun.ts:343`) and no further claim.
  - Native-owned row: one report after open; the host row is acked only after it is shown.
  - DV-5's Stop notification is UNVERIFIED. Native rows need a Wi-Fi grant (MC-13804 covered PR-B only).
- O5: orphan entries of deleted runs remain (pruning UNVERIFIED). Native rows of deleted ids are acked unshown.
- Artifacts: this file only; no repo writes, no tests run.
