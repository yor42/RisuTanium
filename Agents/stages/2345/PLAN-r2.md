STATUS: PLAN READY

## Revision log (r2 against Gate 1 r1 [REJECT])
All ten findings are ADDRESSED. The source checks are under Finding dispositions.
- F1: a request that arrives before `setReportDrain` stays pending, and registration runs the full drain, which on native includes `runIntake('report')`. T26, X21, X22.
- F2: X1 now maps to T24, a `recordOutcome` over a marked entry. T8 stays as a guard.
- F3: X10 is covered on native by T19b and on the state file by T25. X20 is covered by T6 (it now asserts the listing) and T25.
- F4: a rejection before `bootReady` sets `gave-up` (MC-13935). T21r, T21s, X23, X24.
- E1: union coalescing, with `null` winning (T13, X25).
- E2: the drain is registered before `await startScheduledRunsIfOn()` (T27, X26).
- E3: I7 is reworded, with known limitation L1.
- E4: T4 is relabelled.
- E5: the resets are listed.
- E6: known limitation L2.
- Non-blocking: the claim path fires the drain with `void` (T28, X27).
- O1, O2 and O3 are closed by MC-13935 and MC-13936.

## Summary
This is the #2345 plan, revision 2 (Tier 2). It is r1's pull model (`Agents/stages/2345/PLAN.md`) with these changes:
- a pending drain request honoured at registration (F1);
- corrected mutant-to-test mappings (F2, F3);
- `gave-up` on a rejected boot (F4);
- union coalescing and a pinned boot order (E1, E2).
The contracts touched are as in r1: ledger read/write, the order outcome → show → ack, and the native intake ack. Stages S1, S2 and S4 ship in one PR. S4 is unblocked by MC-13935.

## Requirements and scope
As in r1, plus MC-13935 and MC-13936:
- `running` = boot ended with a port, on desktop and Android alike.
- `no-host` = only without the Tauri store.
- A failed native registration or a rejected boot = `gave-up`, with no fallback.
- Unmarked old entries may show once.
Out of scope as in r1: S3, #2346, Node, UI (#2393), Kotlin.

## Approach and stages
This section lists only the changes from r1. Everything else is r1 §Approach as written.

S1.4, `scheduleRunEvents.ts` (replaces r1's drain bullet):
- State: `drain` (`((ids|null) => Promise<void>) | null`), `pending` (`Set<string> | null | 'none'`) and `draining`.
- `requestReportDrain(ids|null)` behaves as follows:
  - With no drain registered, or while a drain runs, it merges into `pending` and returns.
  - Otherwise it runs `drain(ids)`, then loops while `pending` is not `'none'`, taking and clearing it each time.
  - The merge is the union of the ids, and `null` absorbs any set.
  - It never rejects: an error is logged and ends the loop.
- `setReportDrain(fn)` registers the drain. If a request is pending, it starts the loop with those ids, not awaited.
- Why a pending flag rather than an always-full native boot drain:
  - One rule closes F1 on both paths.
  - Every attach before registration sets `pending`, so the attach gets a full drain. On native that drain includes `runIntake('report')`, which becomes the rerun of any pass already running (`scheduleIntake.ts:533-549`).
  - With nothing pending, a boot drain could show and ack nothing (I3), so skipping it saves an intake pass and changes no behaviour.
- `resetScheduleRunEventsForTests` also forgets `drain`, `pending` and `draining` (E5).

S1.5, `scheduledRun.ts`:
- `outcomes` returns its promise.
- The claim-reports path calls `void seams.outcomes([id], claim.reports)` before `runClaimed`.
- `record`, `settle` and the boot-pass retry await it, as in r1.

S1.6 and S2.4, `scheduledRunBoot.ts`:
- The state-file drain is `drainStoredReports` over `ids ∩ runIdsOf(DBState.db)`.
- The native drain is the same state-file part, run over the pre-flip ledger, plus `void runIntake('report')` on every call. A native runner outcome reaches the page only through the intake.
- Order on both paths (E2):
  1. `bootReady = true`
  2. status `running` and its event
  3. `setReportDrain(drain)`
  4. `await startScheduledRunsIfOn()`
- No boot drain runs unless a request is pending. r1's "at boot only the state-file part runs" is withdrawn.

S4, `scheduledRunBoot.ts` (replaces r1 S4.1):
- `runnerStatus()` starts at `waiting-for-host`, and each change emits `{kind:'runner-status', status}`.
- `no-host`: the store is not Tauri (`:130`).
- `waiting-for-host`: the probe is unknown, or boot has not ended.
- `gave-up`, set in any of these cases:
  - on `probe-gave-up` (`:139-141`);
  - when `schedIncarnation()` returns null or `registerPageInstance` returns false (`:97-103`);
  - on any rejection before `bootReady`, in `scheduledRunsAtBoot` (desktop and Android) and in the unknown-probe continuation (`:149`). The status is set, then the error is rethrown, so the logging is unchanged.
- `running`: set at `bootReady`. A rejection after `bootReady` (`runner.start`) leaves `running`, because MC-13935 defines `running` by the boot and the port. That start is retried per A10.
- `resetScheduledRunBootForTests` also restores `waiting-for-host` (E5). The `started` reset follows r1 S4.2.

S2.1: as in r1. An `already` row counts as shown and is acked.

## Expected files
As in r1: 10 production files and 9 test files. The only new production file is `scheduleReportStore.ts`. New test placement:
- T21r, T21s and T26: `scheduledRunBootNative.test.ts`
- T27: `scheduledRunBoot.test.ts`
- T28: harness or settle tests
- T24: `scheduleReportStore.test.ts`
- T25: `scheduleClaimPort.test.ts`

## Invariants and compatibility
I1-I6 and I8 are as in r1, and I8 now also holds on the claim path. Two invariants are new:
- I9: a drain request is never lost. It runs, becomes the rerun, or stays pending until registration.
- I10: `runnerStatus()` has a defined value in every boot state.

I7 (reworded per E3):
- `v:1` stays, the guard passes (`scheduleRecordGuard.ts:15`), and the mark never reaches the `.bin` (INHERITED).
- Upgrade is lossless (MC-350). Unmarked entries show once (MC-13936).
- Downgrade is not compatible. An older build copies the member on its own writes: `newEntry` drops only `reason` or `owner`/`attempts` (`scheduleClaimPort.ts:211,315`), and settle copies `owned.raw` (`:274`).

Known limitations for the PR body:
- L1: a downgrade, then an outcome written in the older build, then an upgrade can hide that outcome (at most the entry and its `prior` per id).
- L2 (E6): unreadable list items are skipped (`scheduleIntake.ts:590`). Native failed rows of a run this build cannot read are therefore acked unshown, like a deleted run. A partly acked occurrence answers `deferred` and fires no `onIntakeSettled` (`:527-529`). That is harmless, because there is normally one row per occurrence.

## Acceptance scenarios
A1 and A3-A11 are as in r1. Changed and new:
- A2: with no listener at the time of the offer, a listener that attaches before `bootReady` (including during the native boot intake pass) or after it gets the report once, before any visibility change. The report is acked after it is shown.
- A9: also covers a rejected boot (`gave-up`) and a runner start that rejects after `bootReady` (`running`).
- A12: a report drain never delays a run start.
- A13: ids requested during a drain are drained in the rerun.

## Required tests
Every reproducer is DESIGNED, NOT DEMONSTRATED. The pre-fix base is `68bffb35c` plus the new test and harness option. A "new-only" test guards a rule that does not exist yet. It fails before the fix only because the rule is absent, so it is not a regression reproducer. T2, T5, T7, T9-T18, T20, T22 and T23 are as in r1.

| id | sc | class | pre-fix failure / notes | fixture |
|---|---|---|---|---|
| T1 | A1 | reproducer | Boot with a stored `failed` entry for r1 and a listener attached before boot. Pre-fix: no event. | entry from the real `recordOutcome`; r1 in the DB |
| T3 | A2 | guard, passes before and after | A listener attached before boot gets the stranded report once. | `scheduledRunBoot.test.ts:92` plus r1 in the DB |
| T4 | A1/A3 | guard plus new-only (E4) | The event counts pass before the fix. Only the `reported:true` assertion fails pre-fix. | real store, module reset |
| T6 | A4 | reproducer | `recordOutcome` on the next slot over an unmarked `failed` writes `prior`, and `unreported([id])` returns `[prior, entry]`. Pre-fix: no `prior`. | real port |
| T8 | A5 | guard (the settle drop masks X1) | Claim over a marked entry, settle `failed`: the entry is listed. | `ackReport` mark |
| T13 | A2/A13 | new-only | Attach requests a drain. With a drain running over `[a]`, requests for `[b]` and `[c]` give one rerun over `{b,c}`, and `null` wins. A request made before `setReportDrain` runs at registration. | gated fake drain |
| T19 | A7 | new-only | A row withheld with no listener is shown once on the next pass (`shown`), then acked. | intake env |
| T19b | A7 | guard, passes before and after (HEAD dedupes and acks everything) | Pass 1, with a listener, shows `ck1` and the `ack` answers not-ok. Pass 2 acks `ck1` with zero new events (`already`). | intake env, scripted `ack` |
| T21 | A9 | new-only | The status and one event per change for each case: node, desktop, unknown, gave-up event, registration false, open. | boot rigs |
| T21r | A9 | new-only | `registerNativeSync(() => Promise.reject(..))`: the boot rejects, the status is `gave-up` with one event, and no runner is created. | native rig |
| T21s | A9 | new-only | `runner.started` rejects after `bootReady`: the status stays `running`, with no `gave-up` event. | native rig |
| T24 | A5 (F2) | new-only | r1 is a `failed` entry marked through `ackReport`. `recordOutcome` (`missed`, next slot) over it, then `unreported([r1])` returns only the `missed` report, and the entry has no `reported`. | real port and store |
| T25 | A4/A5 (F3) | new-only | With a listener, claim over a stranded `claimed` from an earlier incarnation. After a flush: exactly one `outcome` event, `prior.reported === true`, and a second drain shows nothing. Pre-fix: one event and no mark. | real port, harness `outcomes` |
| T26 | A2/A7 (F1) | new-only (wiring) | Native boot. The `intake.run('boot')` hook attaches a listener after its offer, and the `'report'` hook calls the real `showReport` for a `failed` row. Expect `intake.run` calls `['boot','report']` and one `outcome` event, with no `visibilitychange` dispatched. Fails on HEAD (no `report` pass) and on r1 as written. | native rig hook |
| T27 | E2/A12 | new-only | `runner.started` never resolves. With a listener attached before boot and a stored `failed` entry for r1, the event still arrives. | `scheduledRunBoot.test.ts` |
| T28 | A12 | new-only | The harness `outcomes` seam never resolves. A claim with reports still reaches `runClaimed`. | harness |

The intended updates are as in r1. In existing `onScheduleRunEvent` tests, an attach with no drain registered only sets `pending`. Ack-after-show at the intake is covered by T16, T19 and T19b. T26 covers the boot wiring only.

## Mutants to kill
X2-X9 and X11-X19 are as in r1. Changed and new:

| mutant | breaks | must fail |
|---|---|---|
| X1 | `newEntry` keeps `reported` | T24 |
| X10n | the intake does not ack an `already` row | T19b |
| X10s | the drain does not ack an `already` report | T25 |
| X20 | `unreported` skips `prior` | T6, T25 |
| X21 | a request before `setReportDrain` is dropped | T26, T1, T3 |
| X22 | the native drain omits `runIntake('report')` | T26 |
| X23 | a rejection before `bootReady` leaves `waiting-for-host` | T21r |
| X24 | `gave-up` on a rejection after `bootReady` | T21s |
| X25 | the rerun reuses the first ids | T13 |
| X26 | `setReportDrain` runs after `await startScheduledRunsIfOn()` | T27 |
| X27 | the claim path awaits `outcomes` | T28 |

## Risks and trade-offs
R1-R5 are as in r1. New:
- R6 (LOW): a listener that attaches before `bootReady` costs one extra native intake pass. The pass is idempotent (`exists`, consume of an absent record).
- R7 (LOW): `running` can hold with no live runner after a rejected start (MC-13935). #2393 must not read `running` as "a runner is alive".
- R8 (MED): the pending loop and the intake's own rerun stack, but each is bounded by one flag.

## Finding dispositions
All findings are ADDRESSED. The source behind each fix was checked:
- F1: `scheduledRunBoot.ts:115-116`; `scheduleHostLifecycle.ts:109-110`; `scheduleIntake.ts:533-549`.
- F2: `recordOutcome` goes through `newEntry` with no settle (`scheduleClaimPort.ts:298-318`); settle copies `owned.raw` (`:274`).
- F3: a not-ok ack gives `deferred` (`scheduleIntake.ts:331-333`); the stranded conversion is both a report and the `prior` (`scheduleClaimPort.ts:128-136`); claim reports come before `runClaimed` (`scheduledRun.ts:308-324`).
- F4: `scheduledRunBoot.ts:112-114` and `:149`.
- E5: `scheduleRunEvents.ts:70-73` and `scheduledRunBoot.ts:159-166`.
- E1-E6 and the non-blocking improvement: see the Revision log.

## Premises
REOPENED this round:
- P13: the intake coalesces passes (`scheduleIntake.ts:533-549`); ack `deferred` (`:331-333`); `onIntakeSettled` fires only when `acked > 0` (`:527-529`); unreadable items are skipped (`:590`).
- P14: the boot order and early returns (`scheduledRunBoot.ts:95-118,128-156`); `startScheduledRunsIfOn` awaits `runner.start()` (`:69-75`).
- P15: `scheduledRun.ts:185-199,308-336`.
- P16: `newEntry` call sites (`:211,315`) and the stranded `prior` (`:128-136`).
- P17: the native boot test's hook intake mock and `registerNativeSync` (`scheduledRunBootNative.test.ts:34-46`) make T26 and T21r feasible.

INHERITED: P1-P10 were REOPENED in r1 and CONFIRMED by Gate 1 r1. P11 and P12 are INHERITED FROM SIZING.

## Open items
- No product question is open. My reading of MC-13935 is that `running` survives a runner start rejected after `bootReady` (R7). The Orchestrator may confirm it or ask.
- O4 (process): the DV rows run after #2393, per r1 O4.
- O5: orphan entries of deleted runs remain.
- Artifacts: this file, plus a placeholder `scratch-trim.txt` in the same folder, deleted. No repository writes and no tests run.
