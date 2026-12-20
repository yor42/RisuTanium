STATUS: PARTIAL - no source gap proven; path traced end to end and found sound on paper; candidates ranked; runtime observation needed

# Summary
Read-only trace at worktree HEAD 42612cb08 (all paths under src/ts/process/utility/schedules unless noted). Nothing executed (no tests, no device). CONFIRMED from source: on the native port a failed run is stored in the HOST rows only, and nativeDrain's intake half is the half that reads it and ends in showReport via deliverForIntake. I found NO code gap in that chain for an in-front, single-occurrence failed run. So the premise "neither half finds the report" is REFUTED by source; the missing toast needs a runtime observation (below). Ranked candidates follow.

# 1. Where the failed outcome is stored
- scheduledRun.ts:333-339 settle(): port.settle(...) then, if result.ok and state != done, seams.outcomes([id], []) (= reportOutcomes, scheduleRunEvents.ts:155-160, -> requestReportDrain([id]) at :135-141).
- Native port settle: nativeClaimPort.ts:205-232 -> settleWith -> schedSettle(claimKey,...) (:163-171). Host SchedClaims.kt:421-445 rewrites the claimed row to the terminal state, reason, at, and REMOVES "reported" (:435). Host rows only. The native port never writes the state file on settle (recordOutcome/settle return reports: [] / no ledger write: :235-239).
- nativeDrain (scheduledRunBoot.ts:100-106): half 1 `void runIntake('report')` (not awaited) reads HOST rows: scheduleIntake.ts pass() :476 schedListOutcomes -> SchedClaims.kt:643-658 (terminal and not reported). Half 2 stateFile(ids) (:88-97) reads the STATE FILE report store only (ledger the page wrote before the flip); it does not see this report.
- Delivery: intake handle() :424-449: occurrence with rows and no records -> not deferred (:425 rows>0; :433 no live) -> offerReports :343-353 -> deliver = deliverForIntake (:605-608, wired :636) -> showReport (scheduleRunEvents.ts:79-92) -> emitScheduleRunEvent -> runNotices take (runNotices.ts:158-170) -> hold/schedule/flush -> postToast. Ack only after delivery (:360).
- Ordering is safe: drain registered by finishBoot before first runner start (scheduledRunBoot.ts:66-70,179-180); intake registered at :175; start() while a pass runs sets rerun (scheduleIntake.ts:553-556), so a settle during a pass is re-listed.

# 2. Gap and reason filter
No engine or listener gap found on this path (INFERENCE: absence of a defect in read code, not proven at runtime). Things that can silently swallow it, ranked:
A. Reason 'stopped' (runNotices.ts:166 drops failed+stopped). 'stopped' arises when last.kind is 'aborted' (scheduledRun.ts:589) or interruptedCause sees run.signal.aborted (:451), cancel mark/poll (nativeClaimPort.ts:121-142), keep-alive stopUtilityWork -> abortAllUtilityRuns (src/ts/android/keepAliveService.ts:920-926), runCommands abortScheduledRuns (runCommands.ts:804,820). Offline fetch alone gives 'request failed' (scheduledRun.ts:480, transient) or 'provider error' (:493/:530), both NOT filtered. TIMING CLUE (inference): transient failure retries sleep 20 s + 60 s (RETRY_DELAYS_MS, scheduledRun.ts:59,547) so three attempts take >=80 s; "failed within ~40 s" fits a non-transient failure ('provider error' if requestWithPreset returns type 'fail' without failByServerError) or an abort ('stopped'), not three transient request failures. Which one is unknown.
B. Intake pass returns early with no event: pass() returns silently if listOutcomes or listAllRecords is not ok (scheduleIntake.ts:477-483); a pass stuck in an earlier await (readBody/saveAndWait in importOccurrence :373,414) makes later requests only set rerun.
C. Occurrence deferred because a host outbox record of the same (id,slot,slotAt) is 'live' (:433-435) or 'held' (:436-438); would keep the row unacked and un-shown. Unlikely for a page-claimed run but not excluded.
D. Not traced: how the row's "Last: failed" is read (state file ledger vs host snapshot). If it came from a source other than the host row, B/C could apply while the row still shows failed.

# 3. Test coverage
- scheduledRunHarness.ts:208-223 injects its own `outcomes` seam over createStateFileClaimPort and createStateFileReportStore (drainStoredReports); never the native port, nativeDrain or intake. Native-port in-front failed-run settle -> toast is NOT covered end to end.
- scheduledRunBootNative.test.ts:286-337 (T23/T26): intake.run is a mock; T26 itself calls showReport inside the mock for 'report', so it proves wiring of runIntake('report') only, not that the real intake finds a settled host row.
- scheduleIntake.test.ts (:507-527) covers deliverForIntake and createScheduleIntake with fake host; runNotices.test.ts and App.runNotices.svelte.test.ts cover the listener with injected deps. No test chains settle -> reportOutcomes -> nativeDrain -> real createScheduleIntake(fake host rows) -> runNotices.
- Red-before-green shape (only if a real gap is found): boot with real createNativeClaimPort over a fake schedHost (settle writes a host row without `reported`; listOutcomes returns it; outbox empty), real startScheduleIntake wiring, installRunNotices with injected post/visible; run runClaimed to a failed verdict with reason 'request failed'; assert one post. Add variants reason 'stopped' (expect none, guard) and a stuck/early-exit pass. Compat guard passes both sides unless the gap is real.

# 4. Smallest fix
Cannot name a correct fix without the reason. Step 1 (no code change): capture the report's reason and whether the intake pass ran. Exact observation: on the Note 9, after the failed run, read the host claims row via the page (schedListOutcomes() answer: state/reason/reported) and a console/CDP log of showReport results; or run the existing build with a one-off listener onScheduleRunEvent logging every event. Outcomes:
- reason 'stopped' -> not an engine defect; behavior of runNotices.ts:166 is by design (maybe the abort cause, e.g. keepAlive stop, is the bug to chase; separate).
- row unreported and no 'outcome' event -> pass bail (B) or defer (C): fix in scheduleIntake.ts (emit/log on early return, or have nativeDrain await runIntake('report') and retry), blast radius intake only.
- 'outcome' event emitted but no toast -> listener side (runNotices schedule/visible), blast radius runNotices.ts only.
(Opinion, labelled: if B is confirmed, `await runIntake('report')` in nativeDrain (scheduledRunBoot.ts:103) makes reportOutcomes wait for the pass, which is a one-line change touching scheduledRunBoot.ts and its T23/T26 tests.)

# Blast radius
Files on the path: scheduledRun.ts, scheduleRunEvents.ts, scheduledRunBoot.ts, scheduleIntake.ts, nativeClaimPort.ts, runNotices.ts, scheduleHostLifecycle.ts; host SchedClaims.kt. requestReportDrain/reportOutcomes/setReportDrain callers outside tests: scheduledRun.ts, scheduledRunBoot.ts only; schedAck caller: scheduleIntake.ts only.

# Scratch
none created besides this file.
