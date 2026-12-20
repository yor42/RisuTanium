STATUS: PLAN READY

# #2346 plan r1: Run now and "Done (by you)" (engine only)
Meant for `Agents/stages/2346/PLAN.md` (write denied, O4). Paths under `src/ts/process/utility/schedules/` unless stated. Base `6bf8f100e`.

## Summary
- Run now is an ordinary attended `sendUtility`. After the user turn is stored, a CAS marks the newest ledger entry `done`, reason `by-you` (MC-14051/14052). No claim; caps, `day`, switch, pause and arm untouched (MC-14054).
- One new op, `resolveByYou`, on both ports; it keeps `prior` and never calls `newEntry`. Android adds a Kotlin op (MC-14053).
- A pure eligibility check applies the MC-14050 allowlist; `runNow(target, send)`: guard, fresh check, send, record.
- One PR: stage A (TS), then B (Kotlin). Stage C is a Note 9 row after #2393. New feature: tests are new-only or guards; mutant kills are the evidence.

## Requirements and scope
In: ledger transition, eligibility, command, Kotlin op and bridge, tests. Out: Svelte, `en.ts`, copy (`runCopy.ts:15-40` is total over `RunFailureReason`, so Run now codes get their own type), Node/web (MC-13676), Run now from a notice.

## Approach and stages
**A1 `scheduleLedger.ts`** (stays import-free, scheduleModuleGraph.test.ts:50): `BY_YOU_REASON='by-you'`; `RUN_NOW_SKIP_REASONS` (the six MC-14050 reasons); `isDoneByYou(entry)`; `isRunNowOutcome(state, reason)` = `missed`, or `skipped` with a listed reason. Runner skip reasons: scheduledRun.ts:218-247, :316-318, :343-384.

**A2 `scheduleClaimPort.ts`**: port (:55-68) gains `resolveByYou({id, slot, slotAt, state:'missed'|'skipped', reason:string|null})` → `{ok:true, already}` | `{ok:false, reason}` (ScheduleStateRefusal or `not-offered|absent|resolved|changed|busy|foreign`). Export `resolveByYouInStateFile(args, now)`, one `updateScheduleState` step (scheduleState.ts:272-308), checking in order:
1. `not-offered` (before the read). 2. `sealedNow`: `sealed`. 3. Ledger `null`: `unreadable`; ledger or entry missing: `absent`. 4. Opaque entry: `unreadable`. 5. `entry.slotAt > slotAt`: `resolved` (incl. target moved to `prior`). 6. Lower slotAt or other slot: `absent`. 7. Done by-you: `already:true`, no write. 8. `claimed`: `busy`. 9. State or `reason ?? null` differs: `changed`. 10. Write `copyRecord(raw)` minus `reported`, with state, reason, at, via `withLedgerEntry` (:163-167); `prior` and other members kept.

No switch check, `day` write, `dropGranted` or `after` (as recordOutcome :321-352). Never `newEntry` (:128-161): it moves the missed entry to `prior`, which re-reports it.

**A3 `src/ts/android/schedHost.ts`**: `schedResolveByYou(instance,id,slot,slotAt,state,reason|null)` → `SchedAnswer<{already:boolean}>`; reader requires a boolean (pattern :231-233).

**A4 `nativeClaimPort.ts`**: options gain `now?`. Order: `not-offered`; `scheduleStateSealed()` → `sealed` (as settle :208-212); host call, `ok` → `{ok:true, already}`; refused `absent` only → fall back to `resolveByYouInStateFile` (pre-flip state entry; view is newer of host/state, :88-99, runCommands.ts:857-872); `not-owned` → `foreign`; `resolved|changed|busy` pass; UNREADABLE_CODES → `unreadable`; else incl. no reply → `failed`.

**A5 new `scheduleRunNow.ts`** (only value import: scheduleLedger). `RunNowTarget = {id, conversationId, text, slot, slotAt, state, reason}`. `runNowEligibility(entry: RunListEntry)` refuses in order: `unreadable` (no fields or inert); `conversation-gone`; `no-entry` (`last===null`, also unreadable state or opaque entry, runCommands.ts:914-927); `already-done`; `not-offered`. `prior` never reaches the list.

**A6 `runCommands.ts`**: `runNow(target, send: () => Promise<SendResult|null>)` (type import; module already imported :10). No `beginCommand`. Module `pending` set keyed by `claimKey`.
1. Id must be a readable non-inert `run` item, readable fields, same `conversationId`, else `absent` (reminders share the ledger shape, remindLedger.ts:8, :102-107).
2. `activeClaimPort()` null → `not-ready` (port exists whatever the switch, scheduledRunBoot.ts:81, :150-184).
3. Key in `pending` → `pending`.
4. Fresh `port.snapshot([{id, armHash:null}])`: refusal → `state-unreadable|sealed|store-refused|unsupported`; newer slotAt → `resolved`; done by-you → `already-done`; other mismatch → `changed`.
5. `await send()`: throw, `null` or non-`sent` → `{ok:false, sent:false, reason:'not-sent', send}`, no write. `sent` only after the append (utilityConversation.svelte.ts:1600-1712); a saved conversation never runs unsaved (:1449-1466).
6. `port.resolveByYou` → `{ok:true, already}` or `{ok:false, sent:true, reason:'not-recorded', code}`.
7. `finally` remove the key.

No `Turn` built, so no `sched` mark (schedulePrepare.ts:239-249). `sendUtility` resolves at run end (:1470-1477), so the crash window spans the reply (O1).

**B1 `SchedClaims.kt`** `resolveByYou(owner,id,slotKey,slotAt,state,reason?,now)` beside recordOutcome (:501-542); one `lock.withLock`, at most one write. Order: invalid input or state not missed/skipped → `bad-state`; `load(false)` `Fail` → its code, `NoFile` → `absent`; any row of the id with unreadable or greater slotAt → `resolved` (scan as :526-531, `>`); no row at `claimKeyOf` (:761) → `absent`; done by-you → `Already`, no write; `claimed` → `busy` (job settle needs `claimed`, `ownedRow` :684-689); state/reason mismatch → `changed`; else set done, `SCHED_REASON_BY_YOU`, at, drop `reported`, write (failure → `io`). Reads no switch, due store or day. New constants `SCHED_REASON_BY_YOU`, `SCHED_CODE_ABSENT|CHANGED|BUSY`; sealed result `Resolved|Already|Refused(code)`.

**B2 `BridgeScope.kt`**: class `SchedResolveByYou` near :140-148; op list :212; parse near :299-312, six args: `text(0,SCHED_INSTANCE_MAX)`, valid id, slot key, `whole(3,0,SCHED_MAX_AT)`, `text(4,32)`, `optionalText(5,SCHED_REASON_MAX)`.

**B3 `SchedBridge.kt`**: dispatch near :66; handler in `withStoreLock` with `pageOwner ?: notOwned()` (as :183-186), answers `Fields("\"already\":…")` or `Error(code)`; update header :17-21.

**Dependency**: A3/A4 need B (an APK without B gives no reply → `failed`). One PR, commit A then B, one opus-reviewer Gate 2.

## Expected files
A: A1-A6 files; tests `scheduleLedger.test.ts`, `nativeClaimPort.test.ts`, `schedHost.test.ts`, new `scheduleResolveByYou.test.ts`, `scheduleRunNow.test.ts`, `runCommandsRunNow.test.ts`. B: B1-B3 files; tests `SchedClaimsTest.kt`, `SchedClaimsBridgeOpsTest.kt`, `SchedBridgeOpsParseTest.kt`, `SchedBridgeTest.kt`.

## Invariants and compatibility
- I1 one record per slot: CAS in one chain step or lock hold; repeat → `already`, no write.
- I2 runner never fires slot S again (sizing P5).
- I3 `prior` untouched, so an older unshown outcome still shows (scheduleReportStore.ts:49-71); `done` never reported (scheduleLedger.ts:199-201).
- I4 intake acks native done row as not reportable (scheduleIntake.ts:343-353), pruned after ack (SchedClaims.kt:744-756). Dropping `reported` matches settle (:435). REOPENED (sizing said keep).
- I5 union, `RUN_STATES`, state file v1, claims v1 unchanged; older build reads done (MC-350). Ledger is device-local, not in `.bin` (#2345 PLAN-r2:93).
- I6 nothing writes `day`, caps, `runs.on`, arm, pause. I7 record only after `sent` (MC-14051). I8 no `sched` mark.

## Acceptance scenarios
- S1 missed newest entry: sends, records done by-you, no longer offered; pause/arm kept.
- S2 skipped with allowlisted reason offered; not offered: skipped `conversation|saving-stopped|conversation-full|conversation-cap|assistant|changed`, failed, done, claimed.
- S3 refused send (busy, read-only, preset gone, open declined): no record, still offered.
- S4 newer slot between list and tap: no send, `resolved`.
- S5 second tap in flight: `pending`; stale list after record: `already-done`.
- S6 switch off: record still written, `day` unchanged.
- S7 unshown `prior` still reported; resolved slot not re-reported.
- S8 Android host row marked then acked; job never claims it.
- S9 pre-flip state entry: host `absent`, state file resolved.
- S10 reminder id, inert or deleted run: `absent`, no send, no write.

## Required tests
All DESIGNED, NOT DEMONSTRATED. "new" = fails pre-change only because the API is absent (not a reproducer). MC-329 fixtures: TS writes the state file with real `recordOutcome`, `claim`, `ackReport`, reminder `recordPatch`; Kotlin uses real `SchedKit`; native TS uses the fake bridge (nativeClaimPort.test.ts:57-66) and proves nothing native.

| id | scenario | class | expectation | fixture |
|---|---|---|---|---|
| T1 | S2 | new | allowlist table | literals |
| T2 | S1,S6,I3 | new | done by-you; prior, day bytes same; switch off | recordOutcome |
| T3 | S7 | new | S1,S2 missed, resolve S2: unreported=[S1] | + report store |
| T4 | S4 | new | S2 present: S1 `resolved`, no write | recordOutcome x2 |
| T5 | I1 | new | repeat: `already`, no write | port |
| T6 | busy | new | claimed: `busy` | claim |
| T7 | CAS | new | missed entry, skipped/paused args: `changed` | recordOutcome |
| T8 | seal | new | at start and while read held: no write | :222-260 harness |
| T9 | S2 | new | skipped conversation: `not-offered` | recordOutcome |
| T10 | MC-350 | guard (passes before/after) | reads run/done; decodes v1 | T2 output |
| T11 | S9 | new | `absent` falls back; `resolved` leaves state | fake bridge |
| T12 | map | new | already; not-owned→foreign; no reply→failed | fake bridge |
| T13 | A3 | new | args; bad `already` refused | schedHost.test.ts |
| T14 | A5 | new | each eligibility code | listRuns |
| T15 | S3,I7 | new | refused/null/throwing send: entry unchanged | runCommandsFixture |
| T16 | S5 | new | concurrent: `pending`, one send | as T15 |
| T17 | S4 | new | S2 after list: `resolved`, no send | as T15 |
| T18 | S10 | new | reminder id: `absent`, no send | recordPatch |
| T19 | S1 | new | one send, then record | as T15 |
| K1 | S8 | new | done by-you; `reported` dropped; rest kept; one write | SchedKit fs.log |
| K2 | lock | new | `takes` +1; write sees isHeldByCurrentThread | CountingLock |
| K3 | S4 | new | S2 row: S1 `resolved` | SchedKit |
| K4 | busy | new | job claim: `busy`; job settle still ok | SchedKit |
| K5 | CAS | new | `changed`; no row/no file: `absent` | SchedKit |
| K6 | I1 | new | repeat: `Already`, no write | SchedKit |
| K7 | I6 | new | switch off; day bytes same | SchedKit |
| K8 | I2 | guard (passes before/after) | `claim(job,S)`: `resolved` | SchedKit |
| K9 | bridge | new | unregistered: not-owned; `already:false` | BridgeOpsTest |
| K10 | parse | new | valid and malformed rows | OpsParseTest |
| K11 | install | guard + new row | `opCalls` :393-424, no file | SchedBridgeTest |

## Mutants to kill
Format: id: change → failing test.
- TS: M1 drop CAS → T7. M2 drop `slotAt >` → T4. M3a delete `prior` → T2,T3. M3b use `newEntry` → T3. M4 drop `sealedNow` → T8. M5 drop busy → T6. M6 drop already → T5. M7 drop `not-offered` or allow `conversation` → T9,T1. M8 switch check or day write → T2. M9 fall back on any refusal, or never → T11. M10 ignore `already` → T12. M11 drop item guard → T18. M12 drop `pending` → T16. M13 record before send → T15. M14 drop fresh check → T17. M15 offer `prior` or failed → T14.
- Kotlin: MK1 drop lock → K2. MK2 scan `>=` or none → K1,K3. MK3 drop busy → K4. MK4 drop CAS → K5. MK5 drop Already → K6. MK6 switch check or day write → K7. MK7 drop `pageOwner` → K9. MK8 wrong parse index → K10.

## Risks and trade-offs
- R1 crash window spans the reply: a slot due mid-reply is recorded `missed: busy` via `newEntry`, S moves to `prior` and shows once, the record answers `resolved`. Accepted by MC-14051; H1 (O1) removes it.
- R2 no busy gap (REOPENED; sizing UNCERTAIN): page runner treats `preparing`/`runId` as busy (scheduledRun.ts:201-202); native job defers while the page is visible (SchedExecutor.kt:49-54); live run starts at utilityConversation.svelte.ts:1709.
- R3 #2393 may edit `runCommands.ts`: serialize or rebase.

Gate 2 failure scenarios (opus-reviewer): F-a Kotlin op outside the lock, or a `claimed` row turned done → job settle answers not-owned; outcome, tokens and outbox link lost. F-b `newEntry` reused → handled slot re-reported, displacing an unshown one. F-c record before or without the send → done entry with no message.

## UI wiring list (handoff)
1. `listRuns()` → `runNowEligibility` per row; button only on `ok`, hidden when `runnerStatus()==='no-host'`. `isDoneByYou(entry.last)` selects the "Done (by you)" line (UI owns copy).
2. Tap: `runNow(target, async () => (await openUtilityConversation(target.conversationId, confirmDiscard)) === 'opened' ? await sendUtility(utilitySelection.presetId, target.text) : null)`; preset restored on open (:2525-2529).
3. Results: `ok` refresh; `not-sent` show SendResult message; `not-recorded` (sent, still offered) copy; `pending` ignore; `resolved|changed|already-done` refresh; other codes copy. No new event. Codes: A5 and A6 lists; `not-recorded` carries the port code.

## Premises
- REOPENED: P1, P3, P4 (scheduleClaimPort.ts:84-112, :170-179, :321-352); P6 (scheduleLedger.ts:45, :133-148); P7 (nativeClaimPort.ts:88-99); P9 (scheduleIntake.ts:343-353); P11 (schedulePrepare.ts:244). Native job writes no skipped/missed rows (SchedExecutor.kt:22-24, :80-101); they come only from page `recordOutcome` (SchedClaims.kt:506). `sendUtility` sends to the open conversation (:2493-2555).
- INHERITED FROM SIZING: P2, P5, P8, P10, P12, REFUTED staticReason note.

## Open items
- O1 (scope): H1 adds optional `onUserTurnStored` to `sendUtility`, fired after the append (utilityConversation.svelte.ts:1637); cuts the crash window to ms but touches a shared module. Recommend H2 (this plan).
- O2 (confirm): MC-14050 offers neither skipped `assistant` nor `changed`; one constant to change.
- O3: stage C (Note 9) after #2393 (MC-14053), own Wi-Fi grant (MC-13937).
- O4: PreToolUse hook denied designer Write to `Agents/stages/2346/PLAN.md` (worktree=none); orchestrator copies this file there.
