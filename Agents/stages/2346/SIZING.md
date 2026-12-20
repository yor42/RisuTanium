# #2346 sizing: Run now and "done (by you)" (engine only)

Source: investigator report (dispatch runnow-size), saved by the orchestrator because the investigator had no write grant. Worktree base 6bf8f100e. Paths under `src/ts/process/utility/schedules/` unless noted. Read-only source read; nothing executed. Items marked UNCERTAIN are unverified.

## Summary
- Run now is an attended send (DESIGN B3.6). It needs no claim, no runner change and no caps. Engine part: one ledger transition (missed or skipped to `done`, reason `by-you`) plus a pure eligibility rule.
- Record it as `state:'done'`, `reason:'by-you'`. A new state value is not v1-safe: an older build reads it as opaque and the schedule stops running.
- Run now and "done (by you)" are one outcome. The send is `sendUtility(presetId, text)` (utilityConversation.svelte.ts:1475), called by the UI ticket.
- Desktop: one new state-file port op. Android: a new Kotlin op, because the missed row usually lives in the host claims file and `recordOutcome` refuses an equal slotAt.

## Premises (all CONFIRMED unless noted)
- P1 One ledger entry per run id (newest slot) plus at most one `prior`; slotAt <= entry.slotAt is resolved: scheduleClaimPort.ts:97-99; scheduleDue.ts:10.
- P2 `claim` is unusable (refuses `resolved`, `late` past grace): scheduleClaimPort.ts:97-99, :217-219; SchedClaims.kt:351-357.
- P3 `recordOutcome` is unusable (only skipped/missed, equal slotAt refused): scheduleClaimPort.ts:60, :321-338; SchedClaims.kt:508, :526-531.
- P4 `settle` needs an owned claimed entry: scheduleClaimPort.ts:170-179, :289-291.
- P5 A done entry at the missed slot keeps it resolved; the runner never refires it: scheduledRun.ts:670; scheduleDue.ts:10.
- P6 An unknown `state` reads as opaque; the runner `continue`s and no claim is granted: scheduleLedger.ts:45, :134-141; scheduledRun.ts:663-665; scheduleClaimPort.ts:93-96.
- P7 On Android the view is the newer of host row and state entry by slotAt only; a tie goes to the host: nativeClaimPort.ts:88-99; runCommands.ts:857-872.
- P8 The host keeps one row per occurrence (id|slot|slotAt); the native job writes missed rows with the page closed: SchedClaims.kt:761, :506-541. The job's reason strings are UNCERTAIN.
- P9 The intake acks a `done` host row as not an outcome to tell; `reportsOf` drops done: scheduleIntake.ts:43-45; nativeClaimPort.ts:73-85.
- P10 Host busy set reads liveRuns (scheduleHostLifecycle.ts:96; utilityRuns.svelte.ts:62). Whether an attended send registers there is UNCERTAIN (UC send body not read).
- P11 Native prepare counts user turns carrying `sched` per conversation per day: schedulePrepare.ts:239-249. The Run now turn must not carry `sched`.
- P12 State file is v1 and tolerant of unknown members: scheduleState.ts:145-162; scheduleLedger.ts:194-212.
- REFUTED (stale in g1-r1 finding 3): paused/disarmed/preset-gone past grace no longer record `missed: late`; handleDue runs staticReason before grace (scheduledRun.ts:270-280). They record `skipped: <reason>`.

## State union and MC-350
- Defined at scheduleLedger.ts:11 and RUN_STATES :45; copies in nativeClaimPort.ts:39, scheduleIntake.ts:51; Kotlin SCHED_STATE_* (SchedClaims.kt:47-53). Readers/writers: scheduleClaimPort, nativeClaimPort, scheduleReportStore, scheduleIntake, runCommands, runCopy (exhaustive switch :123-132), scheduledRun, SchedClaims.kt.
- `done` + `reason:'by-you'` costs nothing in an older build (done known, reason a string, not reportable). No version bump, no Kotlin terminal-set change. A new state value would edit 3 TS arrays, union, runCopy switch, Kotlin constants and freeze downgrade. Recommended: done + by-you.

## Port op (same name on both ports)
`resolveByYou({id, slot, slotAt}) -> {ok:true, already:boolean} | {ok:false, reason: ScheduleStateRefusal | 'absent' | 'resolved' | 'foreign' | 'busy' | 'not-resolvable'}`

State-file port (one updateScheduleState step): refuse `sealed` first and after the read; refuse `unreadable`; compare-and-set same slot and slotAt, state `missed` (or `skipped` per D1); same slot already done/by-you answers ok, already:true, writes nothing; any other state refused, own-live claimed is `busy`. Write a copy with state done, reason by-you, at now(), owner and attempts dropped; keep `prior` untouched. Do NOT reuse `newEntry` (it moves an unshown missed outcome into `prior`, re-reporting it). Leave day counters alone; no switch requirement.

Android: SchedClaims.kt `resolveByYou` beside recordOutcome (:506) under the host lock (validate, readable file, find row claimKeyOf(id, slotKey, slotAt), refuse `resolved` when a row of the id has a greater slotAt or state not missed/skipped, set done/by-you/now, keep `reported`, write once); SchedBridge.kt handler (like :183-186); BridgeScope.kt name list (:212), BridgeCommand class (~:140), parse (~:299); schedHost.ts `schedResolveByYou`; nativeClaimPort.ts OUTCOME_CODES. Tests: SchedClaimsBridgeOpsTest.kt, SchedBridgeTest.kt, SchedBridgeOpsParseTest.kt, schedHost.test.ts, nativeClaimPort.test.ts. A TS-only tie-break on `at` fixes display but leaves the host row `missed` and the intake would still show the notice later.

## Run now path (not via the runner)
One fire per slot by the CAS (state chain and host lock); caps and `day` untouched; the attended send takes the live-run slot itself and refuses while busy; ledger written after the send is accepted; Run now works with the switch off; ignores paused/disarmed (schedule stays so); uses the conversation's own preset (do not require run.presetId to resolve); refuses a gone, read-only or workspace conversation (scheduledRun.ts:223 predicates); the turn is an ordinary attended send with normal tools (UI copy note).

Eligibility is a pure function in new `scheduleRunNow.ts` over RunListEntry (runCommands.ts:831): `{ok:true, slot, slotAt}` or `{ok:false, reason}` with no-entry, not-missed, conversation-gone, unreadable, already-done. Only the latest entry is offered, never `prior`.

## Report store
A resolved entry is dropped silently (`unreported()` lists failed/skipped/missed only, scheduleReportStore.ts:30-33); a held report finds no matching entry in ackReport (acked:false, harmless); `prior` stays, so an older unshown outcome is still delivered. No change to showReport, requestReportDrain, intake.

## Decisions (recommended first)
- D1 Outcomes offering Run now: (a) missed only; (b) missed and skipped for reasons an attended send can honour (paused, needs-confirmation, preset, cap-runs, cap-tokens, prompt-too-long); (c) also failed. Recommend (b); leave out conversation-gone, saving-stopped, conversation-full, conversation-cap and failed.
- D2 Ledger write timing: (a) before send; (b) after the user turn is appended; (c) after reply settles. Recommend (b).
- D3 done + by-you vs new state. Recommend done + by-you.
- D4 Android: Kotlin op vs tie-break. Recommend Kotlin op (one device row).
- D5 Works with the switch off and records. Recommend yes.
- D6 Counts against daily caps. Recommend no.
- D7 Stays paused/disarmed afterwards. Recommend yes.
- D8 Age limit on stale missed. Recommend none.
- D9 Node/web: absent (MC-13676).

## UNCERTAIN (settle by reading)
Native job reason strings (SchedExecutor.kt ~:86); whether `sendUtility` needs `openUtilityConversation` first (UC :1527-1700); whether runSend registers a live run for the host busy set.

## Stages
- A TS engine (scheduleLedger consts, scheduleRunNow.ts, scheduleClaimPort resolveByYou, nativeClaimPort, runCommands `runNow`, tests).
- B Android Kotlin and bridge (critical contract, opus-reviewer; failure scenario: host lock and CAS).
- C device row on Note 9 after #2393.
Risks: using `newEntry` re-reports the handled outcome (needs a mutant); Android tie-break without host edit; D2(a) can record done with no send; `sched` mark on the Run now turn; reminders share the ledger map and shape, so the op must only take ids proven to be `run` items.
