RECOMMENDATION: PROCEED WITH CHANGES - keep host J, the three files and both OI-3 deferrals; make dormancy structural so the formats freeze at B-2b, and fix the contract gaps B2-B7 before the namespace UUID and vectors are committed.

# Senior-advisor challenge: #2303 B-2a PLAN revision 1

Dispatch b2a-adv1, 2026-12-19. Trigger: expensive-to-reverse plan (eligible). Direction only. Read: 2303 PLAN and SIZING, mc/b2a.md, 2194 PLAN 2, 3, 5.1-5.10, 6, 9-11, 17, 2301 STAGE_HANDOFF, 2193 DESIGN:123, the TS and Kotlin lines cited; worktree b2a at f323a63c5. Nothing executed, no test run. Platform facts: AOSP frameworks/base main, fetched today to %TEMP%\risu-b2a-adv-aosp (source read, not a device check; OEM branches may differ).

## Summary
- No RETHINK: J, the alarm model, the lock model, no backup-rule change and OI-3 (a), (b) hold up against source.
- Binding: B1-B7. B2 carries a behaviour the maintainer has not been asked about (flagged).
- MC-13542 is not in the repository (grep of Agents/: only 2282 REPORT:51, which says so). The envelope rules rest on the brief; lane A should file it.

## ROOT CAUSE
The plan inherits 2194's native rules (claim key, sweep, record key) without reconciling them with the port B-1a shipped, which B-2b's nativeClaimPort must implement (scheduleClaimPort.ts:45-53).

## MISSED INSIGHT
1. Dormancy is by convention only. "No production caller" is a page-side fact; the channel accepts any main-frame message from the app origin (HostMessageListener.kt:71, BridgeScope.kt:38-39). A B-2a build can be made to write install.json and due-v1, and MC-350 then binds B-2b to whatever B-2a's validator accepted.
2. due-v1 is derived data: the page re-prepares every entry on visible start (2194 5.1 Writer). A later shape change can ship as a new file name plus a re-sync, old file kept, no migration. Only claims-v1 and B-2b's outbox hold data that needs one. Android installs are forward-only, so additive members never force a v2; what is hard to change is semantics: the claims map key, the row state machine, the record-key name.
3. Native occurrence identity differs from the page's. DESIGN.md:123: the slot key is local `YYYY-MM-DDTHH:mm` and "every slot comparison uses instants, never keys"; claimKey includes slotAt (scheduleLedger.ts:85-87); 2301 PLAN T6 and mutant MA11 treat key-only comparison as a defect. The plan refuses any row for (id, slotKey) and the UUIDv5 name omits slotAt. After a zone change, the same label at a later instant is granted by the state-file port and refused natively.
4. The sweep forecloses 2194 W2 (PLAN.md:189, :258: a V1 record wins and the claim is settled done from it). It turns a killed job's claim into `failed: interrupted` at boot, visible start and before listOutcomes, before intake can look at the outbox; AC5 pins "reported once".
5. Platform (OI-5, mostly closed by source):
   - schedule() on a running id stops it: CONFIRMED (JobScheduler.java:312-314). The enqueue guard is required.
   - Expedited out of quota returns RESULT_FAILURE: CONFIRMED (JobInfo.java:2014-2016).
   - Expedited run time is "at least 1 minute" (JobInfo.java:2028-2029); defaults are 3 min expedited, 10 min regular (JobSchedulerService.java:791-793). The plan's 9 min bound is wrong for an expedited job; caps.minutes defaults to 5 (scheduleLedger.ts:39).
   - A deadline under 15 min with a network constraint makes build() throw for targetSdk above 34 (JobInfo.java:2410-2426, :123-126, :211-216; flag-gated). targetSdk is 36 (build.gradle.kts:57). The fallback "plain job with a 60 s override deadline" throws exactly where API 31+ reaches it: after an expedited refusal.
   - Alarms survive a package replace (AlarmManagerService.java:4994-5000); MY_PACKAGE_REPLACED is harmless.
   - The inexact window is 75 percent of futurity, capped at 1 h (AlarmManagerService.java:1351-1369), against a 15 min grace.

## RECOMMENDED STRATEGY
Verdict: PROCEED WITH CHANGES.

Binding
- B1 Structural dormancy. Bridge `sync` answers a fixed refusal while no RunSender is registered; JVM tests drive SchedDue.sync directly. Add a test and a mutant. Result: no B-2a build creates a sched file, AC1 holds against any caller, and B-2b's Gate 1 can still amend due-v1 and claims-v1 before a device holds one. State it in the plan and STAGE_HANDOFF.
- B2 Occurrence identity, decided before OI-8's namespace and vectors are committed. Validator: slot key matches the DESIGN format, keys unique within an entry, `at` strictly increasing, id free of control characters and `|` (so `id|slotKey` and the name `id\nslotKey\nattempt` are injective). State the rule and its difference from the page ledger, with a test row. Which rule: NEXT INVESTIGATION 1.
- B3 Ownership and liveness atomicity. For an android-job owner the live-set insert happens inside claim's lock hold and the removal inside settle's. noteAttempt and settle require state `claimed` and an equal owner, as B-1a's ownedEntry does (scheduleClaimPort.ts:133-142). Otherwise a registerPageInstance sweep between grant and live-set add abandons a claim whose job then sends, and settle rewrites a reported terminal row. Tests and mutants: a sweep right after the grant returns; settle and noteAttempt after a sweep.
- B4 W2 path. Recommended: sweep takes an injected record-verdict resolver in two phases (collect abandoned rows under the lock, resolve outside it, convert under the lock with a compare on attempt and recordKey). B-2a registers none; one test with a fake resolver answering success settles `done`. Terminal rows stay terminal.
- B5 JobSpec. Drop the override deadline from the fallback (plain job, network ANY); contain build() and schedule() exceptions; add a B2-T10p row. The run bound must not assert 9 min: read JobParameters.isExpeditedJob() and leave the numbers to B-2b with DV-16.
- B6 Containment and one executed dormant row. Every Android entry point (both receivers, job callbacks, lifecycle observer, MainActivity hooks, clearForLegacy) contains every Throwable, as ExitRecorder does (ExitRecorder.kt:17-20); test with a throwing registry entry. AC1 has no executed row and device rows come after B-2b: add a Note 9 release-build row before merge (synthetic data, no ask, MC-1666): boot, in-place update, open, hide; no sched directory, no alarm or job in dumpsys, no crash. R8 and manifest wiring are invisible to JVM tests.
- B7 Threads. The sender never runs on the sched worker; test that clear and sync answer while a FakeSender is blocked, or a restore during a hidden run hits the 15 s timeout and is refused. enqueueRun runs on main and reads "run live": make that an atomic outside the lock, or I-L1 contradicts itself.
- Housekeeping: fold MC-13602 and MC-13603 into the plan (OI-1, OI-2 answered; fix the STATUS line); record OI-3 as an amendment of 2194 5.4 and the B-1a handoff.

Advisory
- A1 Write MISSED INSIGHT 2 into the plan as the due migration rule.
- A2 Add a port mapping table (six ScheduleClaimPort methods to native ops). Missing, all additive, list for B-2b: recordOutcome (skipped, missed), caps(), a per-conversation allowance counter (2194 5.8; claims-v1 has no member), an installId read for the intake fence (5.6 step 2a).
- A3 Derive the namespace UUID reproducibly (uuid5 of a fixed label) and record the command; vectors include a non-ASCII id.
- A4 JSON codec: a shared vector file produced by Node JSON.stringify, the only producer (Korean, emoji, lone surrogate, U+2028, NUL). A codec that cannot read its own output lands in the MC-13603 dead end.
- A5 Alarm (cheap to change, nothing persisted): when the rearm target is at or before now, enqueue directly instead of an alarm for "now"; measure in B-2c.
- A6 Boot and job-only process deaths enter the OS exit list ExitRecorder ingests package-wide (ExitRecorder.kt:59, EXITS_CAP 20); note it for readers of exit records.
- A7 S4 partial failure (page arms cleared, native clear failed) leaves the due copy armed until the next sync: add the state to B2-T5 and to Risks.
- A8 S2's job host makes spike DV-15 runnable early on a Note 9; it decides B-2b's route R or K.

On the five questions
1. Shapes: sufficient with B1, B2, B4. E2 or tool kinds are a new inert `exec`; reminders use their own store (2192 PLAN:56); desktop claims stay in the page file (2194 6). installId catches only partial copies; Keystore and `stamp` are the real fences. Keep as ruled.
2. Lock and classification: sound with B3, B4. OI-3 (a) CONFIRMED: pending-instance (scheduleLedger.ts:123-125) is refused `foreign` (scheduleClaimPort.ts:93-94) and never converted (:337); the ledger is keyed by schedule id, so one stranded claim blocks that schedule until process exit. OI-3 (b) right: no desktop consumer. Cost pushed to B-2b: one bridge read and one registerPage call.
3. J: W on API 23+ sits on JobScheduler and adds its own boot handling and store. The volatile visible flag follows KeepAliveService.kt:137-141.
4. Dormant shipping: no risk to existing data found; the live change is a process start at each boot and update.
5. Scope is coherent; move nothing.

## NEXT INVESTIGATION
1. Occurrence identity (B2). Label once (plan as written): after a zone change a schedule does not run again when its local time recurs; fewer paid runs; differs from desktop. Per instant (B-1a parity): the claims map key and the UUIDv5 name gain slotAt, amending 2194 5.6 and B2-T16. User-visible, so ask the maintainer or cite a ruling. My lean: label once.
2. B6 row. Clean: merge. A file, alarm, job or crash: fix first.
3. Expedited run time on a device (DV-16, or early with A8). If jobs are stopped before a typical reply plus the 20 s and 60 s waits, B-2b must move retries across jobs, which changes "android-job is live iff in the live set". B1 keeps that open at no migration cost.

## DO NOT
- Switch to W or add a dependency: no gain, more persisted state.
- Rewire pageScheduleOwner or add the Rust incarnation here: verified stranding, no consumer.
- Add dataExtractionRules or allowBackup: it changes backup of all existing app data.
- Commit the namespace UUID or vectors before B2 is decided.
- Split the PR or move the executor to B-2b (MC-13600; the seam is cheap to reshape).

## UNCERTAINTY
- AOSP main is not the Note 9 (API 29) or a Samsung branch. setExpedited at API 31 is recalled, not pinned. BOOT_COMPLETED to an exported=false receiver and no_backup under device transfer are not pinned: keep exported=true with the action check.
- ProcessLifecycleOwner in a job-only process is inferred from androidx.startup; library source not read.
