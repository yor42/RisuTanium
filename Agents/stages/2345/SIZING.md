# #2345 sizing packet: scheduled-run engine work that enables the switch (Tier 2)

Status: SIZED, 5 decisions for the maintainer (section 4). Read-only investigation, no repo writes, no tests run (reading only).
Snapshot: worktree `schedeng`, branch `claude/schedeng`, HEAD `68bffb35c` (= origin/main, tree clean). Paths below are under `src/ts/process/utility/schedules/` unless prefixed.

## 0. REFUTED PREMISES (read first)

1. REFUTED: "DV-1..DV-6 are in `Agents/stages/2302/PLAN.md`". They are not. 2302 PLAN.md:30 and SIZING.md:12,132 only say they are deferred. The definitions are in `Agents/stages/2193/DESIGN.md:211`: DV-1 fire in front; DV-2 hide mid-run, streaming off, completes; DV-3 grace return runs, later missed; DV-4 kill after claim -> one report; DV-5 notification Stop; DV-6 idle open target refreshes (DV-7..9 are B-2 rows). (`Agents/stages/2194/PLAN.md:851` has a different DV-7..DV-16 set; do not mix them.)
2. REFUTED: "`Agents/mc/b1b.md` and `Agents/mc/schedui.md` exist". Neither file is in this worktree or on origin/main (`Agents/mc/` has only b2b2b, hvadapter, hvcreate, hvplayer, hvprofiles, hvsegment, irisrulings, stdioconsent, stdioui, README). The rulings are in `Agents/Maintainer-Context.md`: MC-13590/13591 at :55950-55954, MC-13670..13679 at :56013-56057. The 2318 handoff's pointer to `Agents/mc/schedui.md` is stale (the entries were folded).
3. REFUTED (partly): "the switch writer is still to be built". `setScheduleSwitch` already exists (`runCommands.ts:772-810`): off = revoke on host, state write, `abortScheduledRuns('cancelled')`; on = state write, then `startScheduledRunsIfOn()` unawaited. A2 (#2380) built it. What blocks enabling is the UI lock (#2393) plus the unmet L2 precondition, not a missing writer.
4. REFUTED: "L2 needs a new native ack primitive". The host already has `listOutcomes`/`ack`/`reported` (`SchedClaims.kt:643-675`, `SchedBridge.kt:245-258`, `schedHost.ts:272-285`). What is wrong is the page's use of it (F-N1 below).
5. Premise to carry: "native run behaviour after the flip is device-verified" is false. 2344 handoff PR-B item 4: D1/D3 NOT RUN; native run after `SCHED_SYNC_OPEN=true` is UNVERIFIED on a device.

## 1. Mechanism list and subsystems touched

| # | Mechanism | Files (file:line of the touch point) |
|---|---|---|
| M1 | Durable `reported` mark on a run's ledger entry and on its `prior` copy (state-file port) | `scheduleLedger.ts:18-30` (entry/report types), `scheduleClaimPort.ts:118-139` (`newEntry`), `:211` (claim drop list `['reason']`), `:315` (recordOutcome drop list `['owner','attempts']`) |
| M2 | New port ops `unreported(ids)` (read) and `ackReport(ref)` (CAS write), on both ports | `scheduleClaimPort.ts:55-68` (interface), state-file impl after `:388`; `nativeClaimPort.ts:251-287` (native impl) |
| M3 | Durable delivery pipeline: emit then ack, replay pending when a listener attaches, page-life set kept as a front dedupe | `scheduleRunEvents.ts:25-67` (`deliver`, listeners, `delivered`) |
| M4 | Boot ordering: boot stops "delivering" and only makes reports pending; replay after `bootReady` and on listener attach | `scheduledRunBoot.ts:45-52` (`resolveAbandoned`), `:78-93` (`listenForStranded`/`bootStateFile`), `:95-118` (`bootNative`), `:128-156` |
| M5 | Runner call sites switch from `deliver` to the durable pipeline | `scheduledRun.ts:185-187`, `:190-199` (`record`), `:308-310` (claim reports), `:330-336` (settle), `:626-637` (boot pass retry) |
| M6 | Native intake: ack of non-success outcomes becomes conditional on durable handling | `scheduleIntake.ts:331-343` (`ack`, `offerReports`), `:405-430` (`handle`) |
| M7 | L3: lower a clock-glitch floor on re-confirm (optional, decision D4) | `scheduleDue.ts:250-271`, `scheduleClaimPort.ts:84-112` (`lookSlot` `resolved`), `runCommands.ts` edit/Turn-on-again paths, native rows (Kotlin) |
| M8 | Enable gate: what the UI may read to unlock the switch, plus the switch-on edge cases | `runCommands.ts:134` (`runsSupported`), `:772-810`, `scheduledRunBoot.ts:55-76` |
| M9 | Device rows (DV-1..6 re-baselined) | none (evidence only) |

## 2. What exists vs what is missing (durable reports)

### 2.1 Exists (CONFIRMED by reading source)
- Event bus: `emitScheduleRunEvent` returns true when a listener took the event; `deliver(report, notify)` dedupes per page life by `[id, slot, slotAt, state, at]` and remembers the key only if a listener took it (`scheduleRunEvents.ts:49-67`). No persistence. No production listener: `onScheduleRunEvent` has zero non-test callers (grep over `src`, excluding tests: only definitions and emit sites).
- State-file ledger: one entry per schedule id (`ledger[id]`), plus an optional `prior` (a stranded claim converted `failed: interrupted`, kept under the next claim) (`scheduleClaimPort.ts:114-139`). `reports` returned by `claim`, `recordOutcome`, `resolveAbandonedClaims` are in-memory only; they are never written anywhere. The only durable trace of an outcome is the ledger entry itself (state, reason, at).
- Reports emitted today (all through `deliver`): boot pass results `scheduledRunBoot.ts:45-52`; stranded conversions `:78-84`; runner `record` (skipped/missed) `scheduledRun.ts:190-199`; claim `reports` `:308-310`; non-done settle `:330-336`; boot-pass retry `:626-637`. Done is never reported on the state-file path (`:333`).
- Native host: terminal rows carry `reported` (bool); `listOutcomes` lists unreported terminal rows, `ack(claimKeys)` sets `reported` idempotently, sweep clears `reported` on a conversion (`SchedClaims.kt:624`), rows reported more than 8 days ago are pruned (`SCHED_REPORTED_KEEP_MS`, :29, :752). Unreported rows are never pruned.
- Boot: `scheduledRunsAtBoot` runs from `bootstrap.ts:617` (unawaited, after reminders start). Both boot paths call `resolveAbandoned` then `deliver` before anything could have subscribed.

### 2.2 Missing / wrong (the L2 gap list)
- F-S1 (state-file) No durable "shown" marker. Windows named in `g1-r2.md` E6(b) are all still open: (1) in-place conversions and ordinary outcomes have no marker; (2) a kill between the outcome write and its emit loses the notice; (3) the next slot's `newEntry` (non-`claimed` raw) overwrites an unshown ordinary outcome without moving it to `prior` (`scheduleClaimPort.ts:118-139`: `prior` is only set when `look.stranded !== null`).
- F-S2 `deliver` before any listener loses everything: with no listener `emitScheduleRunEvent` is false and the key is not remembered, so the report is dropped, not retried. Boot reports are always in that case today. Only a page-life buffer or a durable pull fixes this.
- F-N1 (native, CONFIRMED) the intake acks regardless of delivery: `handle` calls `offerReports(occurrence)` (a no-op when no listener) then `consumeAll` then `ack` (`scheduleIntake.ts:425-429`; `ack` at :331-334 only checks the host answer). So the native `reported` bit means "occurrence handled", not "person told". With no listener, a native failed/missed outcome is acked and lost. The native `ack` is the same call the import path uses to complete an import (`:402`), so its meaning cannot simply be redefined.
- F-N2 (native) `reportsOf` drops the host `claimKey` (`nativeClaimPort.ts:73-85`), so a page-side ack of a boot-resolved report has no handle; and it maps `done` rows to reports (`RUN_STATES` includes `done`), unlike the state-file path which never reports done. INCONSISTENT, CONFIRMED by reading; consequence: a native `done` row not yet imported emits `outcome: done` at boot. Product question D5.
- F-S3 The ledger map is shared with reminders (`remindLedger.ts:31,41`: state `notified|missed`, and `missed` is also a valid run state, so `readRunEntry` accepts a reminder `missed` entry). A scan of the whole ledger for unreported entries would misread reminder entries as run reports. The scan must be keyed by the run ids the caller names (same rule as `snapshot`, `scheduleClaimPort.ts:63-67`).
- F-S4 The shared `deliver` module comment says "nothing is retried or persisted" (`scheduleRunEvents.ts:9`); the contract changes and the comment and `scheduleRunEvents.test.ts` change with it.

### 2.3 Proposed persisted shape (no format break, MC-350)
- State file stays `v:1` (`scheduleState.ts:25`). No new top-level member. One new optional member inside a ledger entry and inside its `prior`: `reported: true` (same name and type as the native row member; name avoids the forbidden fragments `grant|handle|alias|approv`, `scheduleRecordGuard.ts:15`). Absence means "not yet shown". Older builds read the entry with the same `readRunEntry` (it ignores unknown members, `scheduleLedger.ts:133-148`) and copy it with `copyRecord` (keeps unknown members), so a downgrade neither breaks nor strips it.
- Reportable = entry with state `failed|skipped|missed` (not `claimed`, not `done`), and `reported !== true`. `prior` is reportable under the same rule. Identity of a report = (id, slot, slotAt, state, at), exactly the existing `reportKey`.
- Writers of the ledger that must treat `reported` (all in `scheduleClaimPort.ts`): `claim` (:211) and `recordOutcome` (:315) must drop `reported` when they overwrite a non-claimed entry with a new slot (otherwise the old mark would hide the new outcome; this is the one load-bearing trap, a mutant must cover it); `settle` (:258-296) copies a `claimed` raw that never has the mark (no change); `resolveAbandonedClaims` (:331-374) and `convertStrandedClaims` (`scheduleClaimRegistry.ts:123+`) write fresh `interruptedRecord`s from `claimed` raws (no mark; no change, but the interrupted record is itself reportable). New writer: `ackReport`.
- Readers: `readRunEntry` (unchanged), new `unreported(ids)`, `runCommands.readRunState`/`listRuns` (the list shows state and time only, MC-13679; they must ignore `reported`), reminders (separate paths; they must still see only their own entries).
- Native: no host format change. A report carries an opaque `ref` (the host `claimKey`) so `ackReport` maps to `schedAck([claimKey])`. The host ack is idempotent and keyed by row identity, which is the CAS (a converted row loses `reported`, so a stale ack cannot hide a newer outcome).
- Bound: one run entry per schedule id means at most two reportable items per id (entry + `prior`). Native: unbounded unreported rows (existing behaviour; pruned only after being reported).

### 2.4 Port contract additions (both ports)
- `unreported(ids): Promise<{ok:true, reports:(ScheduleOutcomeReport & {ref?:string})[]} | {ok:false, reason}>`: read-only, requested ids only.
- `ackReport(report): Promise<{ok:true, acked:boolean} | {ok:false, reason}>`: compare-and-set. State file: inside one `updateScheduleState` step, find entry or `prior` of `report.id` whose (slot, slotAt, state, at) all equal the report; set `reported: true`; no match = `acked:false` (already replaced or acked), not an error; honour the seal exactly as `noteAttempt` does (refuse when sealed, write nothing). Native: `schedAck([ref])`.
- Both are added to the `ScheduleClaimPort` interface, so every fake port in the test harness (`scheduledRunHarness.ts`, `scheduledRunRig.ts`, the claim-port tests) must gain them (blast radius: count in 5).

## 3. Commit order and crash windows

Existing order that must not change (CC-B1): reply written, `saveAndWait` commit, then the ledger entry settles (`scheduledRun.ts:604-608`, 2302 handoff). L2 only adds steps after the ledger write.

Proposed order for one ordinary outcome: (1) outcome written (settle / recordOutcome / conversion) = the durable "report exists" fact; (2) `deliver`: front dedupe check, then listener emit; (3) if a listener took it, `ackReport`; (4) on ack failure keep the key in the page-life set so there is no repeat this page life.

| Window | State after crash | Next boot | Verdict |
|---|---|---|---|
| Between (1) and (2) | entry unreported | `unreported()` finds it, delivered | CLOSED (was E6b-2 lost) |
| Between (2) and (3) | shown but unmarked | shown again once | duplicate, accepted by recommendation D1 |
| Ack write fails (store error) | unmarked | shown again next load | duplicate; same as above |
| No listener at all (UI not mounted) | unmarked | pending until a listener attaches | CLOSED (was E6b-1); but a listener that never exists keeps reports pending forever (bounded, section 2.3) |
| Next slot overwrites an unreported entry (E6b-3) | old entry lost unless moved | n/a | needs the `prior` move: in `newEntry`, a non-`claimed` unreported reportable raw moves to `prior`; a displaced earlier unreported `prior` is returned in `reports` (best effort, today's behaviour at :129-132). Net cap = 2 per id (D2) |
| Ack between two pages of the same incarnation | CAS on (slot, slotAt, state, at) | second `ackReport` = `acked:false` | safe |
| Restore seal during ack | refused, nothing written | next boot | safe; restore keeps the ledger (`scheduleRestoreClear.ts` clears arms only) |
| Native: intake acks after `offerReports` with no listener | row marked reported, report lost | none | the F-N1 bug; M6 fixes by acking non-success outcomes only after the report was taken or persisted (D1/M6) |

Critical contracts touched (opus-reviewer, per AGENTS gates): persisted read/write/durability of the state-file ledger (new member, writer drop lists, CAS); commit order of outcome vs ack vs settle (unchanged order, new tail); the native intake `ack` lifecycle (reported bit now shared with import completion); dirty-tracking is not involved (state file, not the DB). Not touched: arm hash, claim grant, `.bin`/`.rtb` shape, Kotlin format.

## 4. Decision-critical product/error questions (maintainer)

D1. Duplicate or loss on a crash between "shown" and "marked"?
 - A (recommended) at-least-once: show, then mark; a crash can show one outcome twice. A failure notice repeated once is harmless; a lost one hides a failed scheduled run.
 - B at-most-once: mark, then show; a crash can silently lose a notice. Matches the old behaviour, defeats the point of L2.
D2. How many unshown reports per run are kept?
 - A (recommended) two per run (latest outcome + one `prior`); a third unshown outcome pushes the oldest out, delivered best-effort once at that moment. Tiny, no new store.
 - B keep a bounded queue per run (for example 5) in a new `reports` member: more state to migrate (MC-350) for little value (the list shows only the last outcome, MC-13679).
 - C only the latest: simplest; loses the interrupted notice whenever a new outcome follows.
D3. What happens to unshown reports of a run the person deletes?
 - A (recommended) dropped silently: scan is keyed by existing run ids (F-S3), so a deleted run's entry never surfaces. Note the orphan ledger entry stays (`runCommands.ts:629` comment: the claim port owns it); it is bounded to one entry per deleted id (UNVERIFIED that nothing else prunes it).
 - B show a "run deleted" style notice: requires keeping the id and title past delete; new product copy.
D4. L3, clock set back (MB43): re-confirm lowers the floor?
 - Current behaviour (CONFIRMED `scheduleDue.ts:250-271`): `clock-changed` when the stored last slot is after the current slot, or the last outcome time is more than 15 min ahead; nothing is written; the run waits until the clock catches up. Re-confirm (`Edit`/`Turn on again`) rewrites the arm (`arm.at`) but the floor is `max(arm.at, last.slotAt)`, and `lookSlot` refuses `slotAt <= entry.slotAt` as `resolved` (`scheduleClaimPort.ts:97`), so re-arming cannot lower it. Native has its own newest-row floor (`snapshot` `newerEntry`, `nativeClaimPort.ts:88-99`).
 - A (recommended) accept as a documented limitation for this ticket: the event already tells the person; a glitch of days stalls one run until the clock is corrected. No new port op, no Kotlin change.
 - B new port op `resetFloor(id)` run by re-confirm: state file easy (drop or rewrite the entry in a step); native needs a new Kotlin bridge op (row removal for an id) = a Kotlin PR-sized change and risk of a duplicate run of a slot already run.
D5. Which outcomes get a notice, and is `done` among them? Today: failed, skipped, missed, interrupted on the state-file path; clock-changed as a page-life event (MC-13590). The native boot path also emits `done` rows (F-N2). A (recommended) failed/skipped/missed only; the engine filters `done` out on the native path too (the reply itself is the signal). B also report `done` (needs copy, a new UI decision).
D6. Report store unwritable (ack or any ledger write fails)?
 - A (recommended) runs and reports never block each other: `ackReport` failure keeps the page-life key and retries on the next load; a run needs the state file anyway (claim writes first), so a fully unwritable file already stops runs (`claim` -> `failed`).
 - B pause the runner while the ack store fails: adds a second stop condition for a cosmetic marker.
D7. Can the switch be turned on while the native port is absent (probe `unknown`, `gave-up`, or `unavailable`)?
 - Today: the write succeeds; `startScheduledRunsIfOn` returns false while `port === null`/`!bootReady` (`scheduledRunBoot.ts:56-58`) and boot calls it again when the probe resolves (`:116-117`, `:155`); if the probe gives up (`probe-gave-up` event) the switch stays on and nothing runs.
 - A (recommended) allow and let the UI show a typed status from a new read `runnerStatus()` (`unknown | running | gave-up | dormant-no-host`) so the switch shows "waiting for the host" instead of a silent no-run; the person may turn it off.
 - B refuse to enable until the probe is final (typed refusal); safer but blocks the always-open page-runner path on Android when the host never answers.
 Both need the UI ticket (#2393) to consume the status; the engine ticket only has to expose it.
D8. Notification outcomes (system notifications) beyond in-app events: the engine ticket stays typed events only (MC-13590); native job notifications are B-2a. Confirm this ticket adds no notifications. (Recommendation: confirm, no.)

## 5. Proposed stage split (one PR, Tier 2, internal stages; or two PRs if the maintainer prefers a smaller native diff)

Order is forced: S1 before S2 (interface), S2 before S4 (DV needs both), S3 optional (D4).

- S1 state-file durable reports + pipeline + boot ordering (about 350-450 lines prod, 700-900 test). Files: `scheduleLedger.ts` (reportable predicate, `reported` reader, `reportFromEntry`), `scheduleClaimPort.ts` (interface, drop lists, `prior` move in `newEntry`, `unreported`, `ackReport`), `scheduleRunEvents.ts` (durable `deliver`, `replayPending`, comment), `scheduledRunBoot.ts` (boot only resolves; `replayReports` after `bootReady` and on listener attach; both paths), `scheduledRun.ts` (M5), `scheduleClaimRegistry.ts` (stranded listener goes through the same pipeline), test harness fakes. Tests (new/changed): `scheduleClaimPort.test.ts` (ack CAS match/mismatch/sealed/entry vs prior, drop of `reported` in claim and recordOutcome, `prior` move, reminder entry never listed, downgrade round trip keeps the member, unknown member survives), `scheduleRunEvents.test.ts` (emit then ack order, no listener = stays pending, replay on attach, ack fail keeps the page-life key), `scheduledRunBoot.test.ts` (reports exist at boot before any listener, delivered once after attach, second boot after ack delivers nothing: report-once across page loads), `scheduledRun*.test.ts` (settle/record emit then ack, crash simulated between outcome and emit then reboot). Mutants (name for the plan): claim keeps `reported`; ack without CAS match; ack before emit; replay re-emits acked; scan includes reminder entries; `prior` move skipped; seal ignored by ack.
- S2 native port + intake (about 150-250 lines prod, 400-600 test). Files: `nativeClaimPort.ts` (`ref` on reports, `unreported` over `schedListOutcomes`, `ackReport` over `schedAck`, drop `done` per D5), `scheduleIntake.ts` (non-success occurrences: ack only after the report was taken or durably pending; `ack` kept unconditional for the import path), `scheduledRunBoot.ts` (`bootNative` order). No Kotlin change expected (UNVERIFIED: that `listOutcomes` plus `ack` are sufficient for reports of rows the sweep converts; read `SchedClaims.kt:585-631` suggests yes). Tests: `nativeClaimPort.test.ts`, `scheduleIntake.test.ts`/`scheduleIntakeGate.test.ts`, `scheduledRunBootNative.test.ts`.
- S3 (only with D4 = B) L3 floor reset: `scheduleClaimPort.ts`, `runCommands.ts`, Kotlin bridge op + JVM test; adds a second critical contract (native row removal). Not recommended for this ticket.
- S4 switch-enable gate (about 60-120 lines): `runnerStatus()` read (D7), `startScheduledRunsIfOn` rejection cache fix (CONFIRMED `scheduledRunBoot.ts:63-75`: a rejected dynamic import of the runner is cached in `started` for the page life; a retry never happens), tests in `scheduledRunBoot*.test.ts`, `runCommandsNative.test.ts`. No UI (#2393).
- S5 device rows (no code): see 5.1.

Blast radius (counted, reading): files importing `ScheduleClaimPort` or constructing a fake port = to be counted at plan time with `Grep 'ScheduleClaimPort'` (not run to completion here; INFERRED about 8-12 test files). Non-test production files in S1+S2+S4: 7-9.

### 5.1 Device rows (Note 9, synthetic data) — definitions from 2193 DESIGN.md:211
Common: the switch UI (#2393) must exist, or the rows need the hand-seeding the maintainer forbade (MC-13591); after #2393 the schedule is created from the real Utility screen with a synthetic preset (as 2318 device-run did, R0..R7). Requests go to a local test server over `adb reverse` with Wi-Fi off (as 2318); a native run job needs a network (MC-13804 granted a Wi-Fi window only for D1/D3 of PR-B, so each new native row needs its own grant).
- DV-1 fire in front: runnable on Note 9 (page runner, visible). On `open` hosts the claim goes to the host, so this is also the first real native-claim-from-page row (UNVERIFIED path).
- DV-2 hide mid-run, streaming off, completes: runnable; behaviour differs now (native owner may complete it; the page runner treats hidden as `missed: hidden` at the stretch `scheduledRun.ts:376-378`). Row must be re-baselined to the post-flip design (UNVERIFIED which side runs).
- DV-3 grace return runs, later missed: runnable with real waiting (grace is 15 min, `scheduleGrace.ts`), or by hide for under 15 min then over 15 min; long but synthetic. No clock editing needed.
- DV-4 kill after claim -> one report: the L2 acceptance row. Runnable (`am force-stop` under the guard); asserts exactly one report after relaunch and none after a second relaunch (report-once across page loads).
- DV-5 notification Stop: UNVERIFIED that the Stop notification action exists in this build (not found in this investigation); runnable only if it does. Stop through the UI (`stopRun`) is a different row.
- DV-6 idle open target refreshes: runnable; checks `reloadOpenConversation` after a run.
- Add one row the old set lacks: switch off with a run in flight (D-off) and one L2 row for a native-owned outcome with the page closed (native job result reported once after open). Both need the Wi-Fi window grant.
- Tab S9 only if asked; never Fold 7.

## 6. L3 re-confirm summary and risks

- L3 is a product/decision item, not a bug in the calculator (section D4). `CLOCK_SKEW_MS` is 15 min (`scheduleDue.ts:31`), the same as the grace.
- RISK-1 (HIGH, critical contract) the `reported` member surviving into a new slot hides the next outcome: any writer that copies a raw entry forward must drop it. `newEntry` is the only generic copier (`scheduleClaimPort.ts:121`); a second place that copies (for example a future writer) re-opens it. Mutant required.
- RISK-2 (HIGH) native ack semantics (F-N1): changing intake ack behaviour touches import completion; a held import must keep today's "ack only after the reply is committed" rule (`scheduleIntake.ts:402`). Only the non-success branch (`:425-429`) may change. Reviewer must trace both.
- RISK-3 (MED) boot ordering: the UI listener attaches after boot; replay-on-attach has to run for a listener that mounts before and after `bootReady`; the stranded listener (`scheduleClaimRegistry.ts:83-96`) is a second path with its own `listener === null` early return (reports lost when no listener, :88). Both paths must funnel into the one pipeline.
- RISK-4 (MED) fakes: adding two methods to `ScheduleClaimPort` breaks every test double at compile time (`pnpm check`), which is also the safety net.
- RISK-5 (MED) `done` on the native path (F-N2) is emitted today; once a UI listener exists it would render. Decide D5 before the UI ticket mounts a listener.
- RISK-6 (LOW) orphan ledger entries after delete (D3).
- UNVERIFIED: (a) native `done` rows reported at boot are real (read `reportsOf` + `RUN_STATES`; not executed); (b) the page-runner vs native-job race on the host claim when the page is visible (host-side `claim` semantics not re-read here); (c) DV-5 notification Stop; (d) the exact count of test doubles; (e) no test, type check or device run was executed for this packet.
- Not in scope and left alone: L7 Run now / Done by you (#2346), Node state file (MC-13676), all UI/copy (#2393), notification copy.

## 7. Evidence list (primary reads)
`scheduleClaimPort.ts` (whole file), `scheduleRunEvents.ts`, `scheduledRunBoot.ts`, `scheduleLedger.ts`, `scheduleDue.ts:1-271`, `nativeClaimPort.ts`, `scheduleState.ts:1-127,261-308`, `scheduleRecordGuard.ts:1-50`, `scheduledRun.ts:55-330,600-790`, `runCommands.ts:1-62,760-830`, `scheduleIntake.ts:325-343,380-530`, `scheduleClaimRegistry.ts:56-135`, `SchedClaims.kt:560-700`, `SchedBridge.kt:240-275`, `schedHost.ts:255-300`, `bootstrap.ts:600-625`, `Maintainer-Context.md:55950-55954,56013-56057`, `Agents/stages/2302/STAGE_HANDOFF.md`, `2318/STAGE_HANDOFF.md`, `2344/STAGE_HANDOFF.md`, `2302/g1-r2.md:100-107`, `2193/DESIGN.md:211`. Not read: `2318/SIZING.md`, `2302/PLAN.md` beyond greps, the Kotlin sender/job code, Node paths.
