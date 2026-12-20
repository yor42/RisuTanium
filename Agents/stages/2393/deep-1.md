VERDICT: prior investigation HOLDS WITH CORRECTIONS. Most likely cause found from source: the merged engine cancels its own page-run claim of a "Once" run. The run ends `failed: stopped`, and runNotices drops that by design, so the report is acked with no toast. The defect is not in this branch.

# Summary
- Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\schedswitch, HEAD 42612cb08. The branch diff against origin/main was checked with `git diff --stat` and a path-scoped diff of App.svelte, ScheduledRunsSection.svelte, scheduledRunBoot.ts, scheduleRunnerStatus.ts and scheduledRequestRest.ts. Paths below are under src/ts/process/utility/schedules unless noted. Kotlin paths are under src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium. Nothing was executed: no vitest run and no device access. Every claim is from reading source (reasoning, not execution). No scratch files were created besides this report.
- The mechanism (traced; one timing link is inference):
  1. The page runner claims a Once slot on the native port. The host row is `claimed` with slotAt = the slot (SchedClaims.kt:364-380).
  2. The user turn is appended (scheduledRun.ts:390-391), which moves the save-mark counter (globalApi.svelte.ts:1381/1522). The visible-only 5 s mark tick then runs a content reconcile round once the counter holds still for one tick (scheduleNativeSync.ts:73-86). A page that has just become visible also runs one through onHostVisible (:123-126).
  3. The round prepares the run (scheduleReconcile.ts:248-263). The prepare reads the merged ledger, whose newest entry is now that claimed row (schedulePrepare.ts:297-303), and sets floor = ledger.slotAt + 1 (:449-451). A Once trigger then has no slot left, so the answer is `refuse('no-slots')` (:456-457), a final refusal.
  4. The entry was sent earlier. It must have been, because a claim needs the host's due entry (SchedClaims.kt:346-348). So the id is in refusedNulls and is revoked with entries {id: null} (scheduleReconcile.ts:265-272; scheduleRevoke.ts:156-165, 186-203). `no-slots` is in the silent group (runCopy.ts:163), so no prepare-refused toast appears. This matches the device: none was seen for F, G or K.
  5. The host sync deletes the entry and marks every claimed row of that id `cancel:{cause:"delete"}` (SchedDue.kt:198-206, 223-231 -> SchedClaims.kt:450-466; wiring SchedState.kt:82-83).
  6. The page's 2 s claim poll reads the mark (nativeClaimPort.ts:121-142; SchedBridge.kt:168-175; SchedClaims.kt:488-499). It maps every non-restore cause to `'cancelled'` (nativeClaimPort.ts:132). The claim's abort sets ctx.cause = 'cancelled' and aborts the utility run (scheduledRun.ts:299-305).
  7. produce() ends with reason `'stopped'` (interruptedCause, scheduledRun.ts:444-452, 584-586). If the poll is missed, the next noteAttempt is refused `cancelled` (SchedClaims.kt:395) and gives `'stopped'` too (scheduledRun.ts:556-563).
  8. settle (scheduledRun.ts:333-338) -> host row `failed`/`stopped` (SchedClaims.kt:421-445; the cancel member is kept) -> reportOutcomes -> nativeDrain -> intake -> deliverForIntake -> showReport -> emit. runNotices `take` returns early for failed+stopped (runNotices.ts:166-168), but emitScheduleRunEvent still counts the event as taken, because the listener returned without throwing (scheduleRunEvents.ts:48-58). showReport therefore answers `shown` (:87-91), offerReports puts the row in `settled` (scheduleIntake.ts:348) and ackSettled acks it (:356-361). The report is consumed silently and never offered again, which is why F and G stayed un-toasted through J's return pass.
- Consequence beyond toasts (inference from the same chain): every Once run executed by the page that is still in flight about 7-15 s after its claim is aborted by the app itself and recorded `failed: stopped`. With a real provider, that includes a reply that is simply slow to stream. Daily or weekly runs are not hit, because their slot list changes and is re-sent as an entry, not a null. Host-run Once runs (J) are not hit, because the reconcile does not run while the page is hidden and the host defers when the page is visible (SchedExecutor.kt:49-53).

# VERDICT ON THE PRIOR INVESTIGATION
Holds with corrections. inv-1's path trace is right, and so is its first-ranked candidate (A, reason `stopped`). Its correction is that it left the origin of the stop open and suggested the drop might be "by design". The stop does not come from a person. The engine's own reconcile revokes the entry of the occurrence it has just claimed. inv-1 never traced the cancel source (reconcile, revoke, host delete mark). Its timing note ("failed within ~40 s fits a non-transient failure or an abort") is compatible. The device evidence decides for the abort (see Q1).

# REFUTED PREMISES
- "'stopped' is meant only for a person's own stop" (MC-14045, Agents/mc/schedswitch.md:37-41: Stop, switch-off or delete by the person). In the engine, cause `delete` is also produced by the reconcile's `refusal` revocation (scheduleReconcile.ts:265-272), with no person involved. The listener's rule is correct as specified. Its input is mislabelled upstream.
- inv-1 §4: "reason 'stopped' -> not an engine defect". REFUTED: the abort is caused by the engine.
- inv-1 candidates B and C (intake bail or defer) are not needed. Under B or C the rows would stay unacked and would have toasted at J's return pass (23:26), whose intake lists every unreported terminal row (SchedClaims.kt:643-658). They did not toast.

# INDEPENDENTLY RE-VERIFIED (source reads, this session)
- Q1 (F, K: page in front). Which runner: the host job defers while the page is visible or the conversation is busy (SchedExecutor.kt:49-53). F and K were therefore run by the page runner on the native port (scheduledRunBoot.ts:156-181; nativeClaimPort.ts:174-194). Inference: the boot took the `open` path. That needs a registered RunSender (schedHost.ts:6-8, 317-337), and the host demonstrably ran J's job.
- Q1, reason: `stopped` through steps 3-7 above. Candidates checked and set aside:
  - keep-alive stopUtilityWork runs only from the notification Stop hook (keepAliveService.ts:748-757). No tap was recorded.
  - abortScheduledRuns('cancelled') comes only from the switch off or stopRun (runCommands.ts:772-825). Neither happened.
  - minutes timer: it sets 'timeout', and the cap is 5 minutes.
  - restore: there was none.
- Q1, timing: RETRY_DELAYS_MS is [20 s, 60 s] and MAX_ATTEMPTS is 3 (scheduledRun.ts:59-60). A transient chain therefore needs more than 80 s and cannot explain "failed by +38 s". A non-transient 'provider error' would settle within seconds of the slot. requestChatDataMain retries only up to requestRetrys (default 2, database.svelte.ts:271-272), with a 1 s sleep only for failByServerError (request.ts:540-553). But that would end the run before the round's cancel and toast normally (reason not filtered), which is not what was seen. The cancel path settles at roughly mark tick (5-10 s) + round + sync + poll (at most 2 s), which is consistent with "Next" at +8 s and "failed" at +38 s; the list refreshes only every 30 s (ScheduledRunsSection.svelte TICK_MS = 30 * 1000). Inference: for the run to still be alive at +7-15 s, attempt 1 either hung or threw (transient) and was sleeping 20 s. The keep-alive status icon seen at F +8 s and K about +16 s (and gone by K +40 s) supports that the run was alive. That the icon is the run's keep-alive is itself inference.
- Q2 (G):
  - "Last: started" is lastLine for a `claimed` entry (runCopy.ts:132). It came from the host row through the listing's host view (runCommands.ts:857-872).
  - Who claimed (inference from times): the page, at 23:10:21. The conversation's "Updated 11:10:21 PM" (T3) equals the visibility instant 14:10:21.531Z. The page runner's visibility trigger (scheduledRun.ts:735-745) claimed G inside the 15 min grace (SchedClaims.kt:357), and the row's `at` is the claim time (:373). A host-job claim made while hidden would read 11:07-11:10 and would not touch the conversation.
  - How it ended: through the same cancel chain, settled at 23:10:xx (row `at` = settle time, SchedClaims.kt:434). That was before the force-stop at 23:11:01. A sweep after the restart would have stamped 23:11 (SchedClaims.kt:617-623).
  - Why J's pass did not show it: G was already acked in pid 17455 (step 8). J's toast is the true host reason, because the host run had no live page reconcile during it.
- Q3 (other consumers):
  - The only onScheduleRunEvent subscriber in src (excluding tests) is runNotices.ts:189. ScheduledRunsSection subscribes to onRunnerStatus, which is not an event taker (scheduleRunnerStatus.ts:5-9).
  - The only ack caller is the intake (scheduleIntake.ts:338, 360; schedAck has no other caller in src; host ack only at SchedBridge.kt:250).
  - showReport is called only by deliverForIntake, reportOutcomes' displaced reports and the state-file drain.
  - The only "consumption without a toast" is the taken-and-dropped `stopped` event, which acks. The intake also acks without delivery the rows that are not reportable or whose run id is not in the database (scheduleIntake.ts:348). Neither applies to F, G or K, whose rows exist and are `failed`.
  - The ack follows delivery, never precedes it (:444-448).
- The branch is not at fault. runNotices.ts implements MC-14045 as ruled. App.svelte installs it once. The branch's scheduledRunBoot.ts and scheduleRunnerStatus.ts changes move only the status (diff read). runCopy.ts only formats text.

# ACCEPTED WITHOUT RE-CHECKING
- The device observations in dev/run2/result.md (times, observer log, dumpsys lines).
- That the APK built from 39b6d1d70 has the same app code as 42612cb08 (stated in the brief; not checked).
- That the attended send's DNS error is representative of the scheduled request. I did not trace the streaming fetch's failure mode or its duration on Android with Wi-Fi off.

# NEW FINDINGS
1. ENGINE DEFECT, outside this branch: a page-run claim of a Once occurrence is cancelled by the page's own content reconcile (`no-slots` final refusal -> revoke null -> host `delete` mark -> poll -> `cancelled` -> `failed: stopped`). Severity is higher than a missing toast: such runs are aborted mid-request and recorded as stopped. Files: scheduleReconcile.ts (refusal revocation), schedulePrepare.ts (no-slots while claimed), nativeClaimPort.ts (all causes -> 'cancelled'), SchedDue.kt (delete marks live claims).
2. In the same family, worth the designer's attention: the arm sweep (scheduleReconcile.ts:226-242) also nulls ids with a live claim whenever `runs(id)` turns false (paused, conversation unusable). Pause is a person's act. Conversation-unusable is not. Not traced further.
3. Smallest fix (designer's choice; both are engine-side, critical-contract adjacent because they change revocation and cancel behaviour):
   (a) Recommended. In the reconcile, do not put an id into `refusedNulls` while its merged ledger entry is `claimed`. Leave it owed, so the backoff or the intake-settled round revokes it after the settle: page settle -> drain -> intake ack -> onIntakeSettled -> reconcile (scheduleNativeSync.ts:131-133). One file plus a test.
   (b) Or, in schedulePrepare, return a transient refusal instead of `no-slots` while `ledger.state === 'claimed'`. It reaches the same place through `omitted`/owed.
   Not recommended as the only fix: mapping cause `delete` to a non-`stopped` reason in nativeClaimPort. The run would still be killed.
   Whichever is chosen, have the engine's owner confirm MC-14045's intent: should a person's real delete of a running item stay `stopped`? It should, and (a) and (b) keep that.
4. Red-before-green test shape. Pre-fix both fail; post-fix both pass.
   - Unit: createReconciler with a fake port whose snapshot returns the id's entry `{state:'claimed', slotAt: S}`. Use a prepare stub, or the real prepare with its seams, answering `{ok:false, reason:'no-slots'}`. sentToken(id) is set through recordContentSent. Spy the sync channel (syncScheduledRuns, or the revoke seam). Assert that no patch carries `entries[id] === null` while claimed. Then assert that after the entry turns `failed` a later round does send the null, so the guard does not leak entries.
   - Integration: real createNativeClaimPort over a fake schedHost whose sync({entries:{id:null}}) sets `cancel:{cause:'delete'}` on the claimed row, the way SchedDue.sync does. The runner's request seam hangs until aborted. Run a pass that claims a Once slot, then trigger reconcileContent('marks') and advance the 2 s poll. Assert settle reason !== 'stopped' (or that the run is not aborted), and with installRunNotices(post spy) that one post happens for a failing request.
   - Guard: an explicit stopRun or a delete of the item still settles `stopped` and posts nothing (MC-14045).

# UNCERTAIN
- Why attempt 1 had not ended by +7-15 s (a hang versus a transient throw plus the 20 s sleep). Not decision-critical: either way the run is alive when the cancel lands, and the cancel decides the reason.
- That the mark-tick round, and not another trigger, issued the revoke for F and K. Any round after the claim yields `no-slots`, so the trigger does not change the conclusion.
- Whether a prepare earlier in the round could refuse before step 7 during a run. A final refusal in a visible group would have produced a prepare-refused toast, and none was seen. A transient one would not revoke.

Exact runtime observation that confirms or refutes this (read-only; the debug APK allows run-as):
  `adb -s 2ac80128013f7ece shell run-as io.github.yor42.risutanium cat no_backup/sched/claims-v1.json` (path from SchedFiles.kt:6,24 and SchedPlatform.kt:321).
- Expected if correct: the rows of F, G and K have `"state":"failed","reason":"stopped"`, a retained `"cancel":{"at":...,"cause":"delete"}` whose `at` lies between the row's claim and settle, and `"reported":true`. J's row has no `cancel` and a non-`stopped` reason.
- Refuted if F, G and K show another reason or no cancel member.
- Rows are kept 8 days after being reported (SchedClaims.kt:29, 744-756), so this works on the current device state if the app data was not cleared.
- TODO(evidence): whether `run-as ... cat` is a guard-allowed adbg verb. If it is not, a fresh CDP-observed run that also logs `schedClaimState` replies needs a debug hook the production bundle does not expose.

# WAS ESCALATION WARRANTED
Yes. The device contradicted a sound-looking path trace, and the resolution is a load-bearing engine defect (self-cancel of page-run Once claims) with consequences beyond this ticket's toast. It belongs in a separate engine ticket or a scope amendment (MC-091 shared-cause correction), which is the maintainer's choice. This branch's listener needs no change.
