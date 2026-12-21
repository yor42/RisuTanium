STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2553 (DV-13) plan, revision 1: the open conversation follows a native scheduled run

Intended path: Agents/stages/2553/PLAN.md in worktree C:/Projects/RisuAI/.claude/worktrees/openview. The Write there was denied by the write hook (designer has no grant, worktree=none), so this file is the plan; the orchestrator copies it into place.

## Summary
- Shared cause: the page cannot see a native job run, and no intake trigger fires when that run ends while the page stays visible. The visible pass at app-open defers the occurrence (its claim is not terminal yet), and no later pass runs (A3, A4).
- Fix: one read-only bridge op `liveRuns` over the native live set (`SchedClaims.liveKeys()`); a page watcher that polls it under tight lifecycle bounds; a new intake trigger `run-ended` on the change from live to not live; and the B3.6 mirror line with Stop in `UtilityScreen.svelte` (MC-14570, MC-14571).
- Rejected: the rule "same incarnation in snapshot means live". A settle whose claims write fails leaves a `claimed` row of this incarnation that is no longer live. That rule would show it as live until the process dies (REOPENED, see P2).
- The watcher also retries a pair held `busy` by a Send during the native run (OI-7). That is the same missing-trigger cause.
- Stages: S1 Kotlin op + wrapper; S2 watcher + trigger; S3 UI line + copy; S4 (optional, OI-A) page-run mirror on the same line.
- Open product questions: OI-A (page-run mirror in this ticket) and OI-B (poll interval). Neither blocks S1-S3.

## Requirements and scope
- R1 (MC-14570, Kind: product ruling): while a native scheduled run for the shown conversation is live, the open view shows "Scheduled reply being written" with Stop. No streamed text. The user turn and the reply appear when the run lands, with no navigation.
- R2 (MC-14571, Kind: product ruling): the line's Stop calls `stopRun(id)` (`runCommands.ts:814`). The native cancel mark comes first, the run settles `failed: stopped`, and no reply is written.
- R3 (PLAN 2194 5.6 step 1, case 1a): intake runs when a record lands while the app is open, and for a busy-deferred record when the busy state ends.
- R4 (OI-7, closed as technical in PLAN 2194 5.6): a Send during a native run proceeds. The copy never says Send waits.
- Out of scope: streamed text (MC-14570), notification Stop, the Settings list (it has no Stop UI today, P6), and desktop/Node native runs (none exist).

## Approach and stages
S1 Native read op (Kotlin, critical contract: bridge surface; read-only).
- `liveRuns` takes no arguments and needs a request id (same rule as `incarnation`). It is parsed in `BridgeScope.kt` beside `"incarnation"` (new `BridgeCommand.SchedLiveRuns`) and handled in `SchedBridge.run` on the sched worker.
- Body: read `claims.liveKeys()` under the store lock. Each claim key maps to its schedule id by the part before the first `|`: `claimKeyOf` = `"$id|$slotKey|$slotAt"` (`SchedClaims.kt:812`), and `SchedDue.isValidId` refuses `|` (`SchedDue.kt:390`). The answer is the distinct ids, `{"ok":true,"ids":[...]}`, via `SchedResult.Fields`. It reads and creates no file, needs no install and takes no owner. Ids only, so the fixed-code reply rule is kept.
- Why the live set: it is exactly what `classify` uses for a job owner (`SchedClaims.kt:279-287`).
  - A key is added after the durable grant (`:392`).
  - It is removed in `settle`'s `finally`, in the same lock hold as the terminal write (`:434-457`).
  - It is empty in a new process (per-process `SchedState`, new incarnation).
  - So "not live" means the settle write has completed or failed, and a dead process can never report live.
- `schedHost.ts`: `schedLiveRuns(): Promise<SchedAnswer<string[]>>` through `call`. The reply is read as an array of strings, otherwise `other`.

S2 Watcher and trigger (TS, critical contract: the intake/commit-order trigger).
- New file `src/ts/process/utility/schedules/scheduleNativeRunWatch.svelte.ts`. State:
  - `lastLive: Set<string> | 'unknown'`;
  - `followed: string | null`;
  - a reactive `$state` list `shownLiveIds`: live ids whose run entry targets `followed`, read through the existing run rule reader (`scheduleRunRule.ts`, target.conversationId);
  - `lastBusy`.
- Lifecycle:
  - `startHostLifecycle()` starts it (open path only); `resetHostLifecycleForTests` stops it.
  - The visible subscriber starts a session. The hidden subscriber stops: it clears the timer and `shownLiveIds` and sets `lastLive='unknown'`.
  - UtilityScreen calls `followNativeRuns(id|null)`. A change of id starts a session.
- Polling: one `setTimeout` chain, at most one call in flight, interval `NATIVE_RUN_POLL_MS` (2000, soft, OI-B). A tick calls the bridge only when all of these hold:
  - the page is visible;
  - `peekNativeSyncState()==='open'`;
  - `!scheduleStateSealed()` and `!restoreInProgress()`;
  - something is watched: a session start is pending, `lastLive` is non-empty, `followed` has a readable run entry, or `lastBusy>0`.

  Otherwise it makes no call and `shownLiveIds` is empty. The chain stops when none of the last four conditions holds, and restarts on a session start.
- Transitions that call `runIntake('run-ended')` (new `IntakeTrigger` member, `scheduleHostLifecycle.ts:16`):
  - T-a: an id in `lastLive` is missing from an ok answer.
  - T-b: `lastLive==='unknown'` and an ok answer is empty, only when `runIdsOf(DBState.db)` is non-empty. This closes the race where the run settles between the visible pass's `listOutcomes` and the first poll. It adds at most one pass per session start, and the intake chain collapses it (`scheduleIntake.ts:552-569`).
  - T-c: `lastBusy>0`, `liveUtilityConversationIds()` is empty and `utilityConversation.preparing` is false.
  - A non-ok answer sets `lastLive='unknown'`, empties `shownLiveIds` (a stale row is never shown live) and triggers nothing.
- Busy count: `IntakeCount` gains an optional `busy?: number`, counted where `blockedBy` returns `busy` (`scheduleIntake.ts:313`, held via `hold`). The hub records the last count of every pass it starts (`runIntake`, `runIntakeForCount`) and exposes it to the watcher. The field is optional, so the export path and its tests do not change.
- Intake itself is unchanged:
  - live listings and record-less occurrences stay deferred;
  - the import is the existing settle-gated, re-fenced stretch plus `reloadOpenConversation` (`scheduleIntake.ts:388-421`; `utilityConversation.svelte.ts:2666`).

S3 UI line (Svelte + copy).
- `UtilityScreen.svelte`: an `$effect` calls `followNativeRuns(saved ? conversationId : null)`, with cleanup `followNativeRuns(null)`.
- Placement and markup: above the button row, inside the composer block before `:746`. It shows when `shownLiveIds.length>0` and the conversation is not read-only:
  - a `role="status"` line, `language.scheduledRuns.replyBeingWritten`;
  - a danger Button, `language.utility.stop`, with `aria-describedby` pointing at the line.

  It shows whether or not the user's own send is running (R4).
- Click behaviour:
  - `stopRun(id)` for each shown id; the button stays disabled until all of them settle.
  - A failure shows the existing `failureText` notice (`runCopy.ts`).
  - Repeat clicks are harmless: marking skips rows already marked (`SchedClaims.kt:460-463`).
- en.ts: one key, `scheduledRuns.replyBeingWritten: 'Scheduled reply being written'` (ui-copy skill; it never mentions Send). The translator writes the 7 locales, and localeParity passes in the same PR (MC-058).

S4 (only if OI-A says yes) page-run mirror: the same line when `utilityRunLive(cid) && utilityConversation.runId === null` (B3.6).
- Reactivity: a version counter in the component, bumped by `onUtilityRunStarted`/`onUtilityRunEnded`.
- Stop: `stopRun` with the ids from a small `scheduledRun.ts` accessor of live schedule ids per conversation (recommended), or `abortConversationRuns(cid)` as B3.6 wrote.

## Expected files
- Kotlin: `BridgeScope.kt` and `SchedBridge.kt` (maybe a `liveIds()` helper in `SchedClaims.kt`). Tests: `SchedBridgeOpsParseTest.kt`, `SchedClaimsBridgeOpsTest.kt`, `SchedClaimsTest.kt`.
- TS:
  - `src/ts/android/schedHost.ts`;
  - `schedules/scheduleNativeRunWatch.svelte.ts` (new);
  - `schedules/scheduleHostLifecycle.ts`;
  - `schedules/scheduleIntake.ts` (busy count only);
  - `src/lib/Utility/UtilityScreen.svelte`;
  - `src/lang/en.ts` and the 7 locales;
  - for S4: `schedules/scheduledRun.ts`.

  Tests sit beside them (`schedules/tests/`, `src/lib/Utility/tests/`).
- Records: `Agents/stages/2553/STAGE_HANDOFF.md`; the device row goes in the PR.

## Invariants and compatibility
- I1 No duplicate request: the op is read-only, and the page never claims or resends. Case 1a `held: live` is unchanged. On device, one ARRIVE per occurrence.
- I2 No double write: the only writer is the existing intake stretch (`importScheduledPair` refuses `exists`, consume after `covered`, ack last). Extra triggers only add passes that collapse.
- I3 Stop reaches the native run:
  - `stopRun` -> `revoke({cancel:[id]})` -> a durable mark;
  - the sender's watchdog polls `claims.cancelCause` (`SchedSender.kt:76-82`), and the send gate refuses on a mark;
  - the run settles `failed: stopped`, intake consumes and imports nothing;
  - `runNotices` stays silent for stopped (2393 handoff).
- I4 Never stale-live:
  - liveness comes only from the in-process live set, and a dead incarnation's row is never in it;
  - a non-ok answer, hide, seal, restore or conversation change empties the line.
- I5 Bounded polling: no bridge call while hidden, sealed or restoring, while the probe is not `open` (non-Android, dormant, unavailable, unknown), or while nothing is watched.
- I6 Order: a not-live answer is read under the same lock after the settle's terminal write. So a `run-ended` pass sees the terminal row, or, after a failed write, a deferral that the boot sweep resolves later (RK-2).
- Compatibility:
  - no persisted format change, no `.bin`/`.rtb` change (MC-175/223/774);
  - no storage migration (MC-350);
  - the bridge gains an additive op, and older pages never call it.

## Acceptance scenarios
- AS-1 (DV-13): the app is opened while the job runs for the shown conversation. Line + Stop appear within one poll; no new turn yet.
- AS-2: the run lands while the app is visible. The line goes; the user turn and the reply appear once, without navigation; one request.
- AS-3: Stop on the line. The run settles `failed: stopped`, no reply, the list shows `Last: failed`, no toast.
- AS-4: the run is live for another conversation. No line on the shown one; after it lands, opening that conversation shows the pair (T-b).
- AS-5: Send during the native run. The send runs and the line stays; the pair lands after the send's reply (T-c).
- AS-6: hidden, sealed, restoring, dormant probe, non-Android: no polling, no line.
- AS-7: a stale `claimed` row (settle write failed, or an earlier incarnation) never shows the line.

## Required tests
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| K1 | AS-1/AS-7: `liveRuns` lists a granted, unsettled job claim's id; empty after `settle`; a page-owned claimed row and a row whose settle write failed are not listed | guard (new op; base has no op, so not a reproducer) | n/a | real `SchedState` and `SchedClaims.claim` with a job `SchedOwner`, built the way the existing ops tests build it |
| K2 | AS-7: a `settle` whose claims write fails removes the key from `liveKeys()` while the row stays `claimed` with this incarnation | compatibility guard (passes before and after; pins P2) | passes on baed75427 | fake store whose write fails |
| K3 | parse: `liveRuns` with no args and an id parses; with args it answers malformed; with no id it is dropped | guard | n/a | `SchedBridgeOpsParseTest` shape |
| K4 | `liveRuns` with no install answers ok with `[]` and creates no file | guard | n/a | fresh state dir |
| T1 | AS-2: hub started, probe open, visible; fake `schedLiveRuns` answers `['s1']`, then `[]`; fake timers | regression reproducer, DESIGNED, NOT DEMONSTRATED | baed75427: the registered intake fake is never called after start ("expected 1 call, got 0") | `vi.mock` of `schedHost` exporting the base members plus `schedLiveRuns` |
| T2 | transition rules T-a and T-b, steady live, steady empty, non-ok then ok-empty: exact trigger counts and shown ids | guard | n/a | same |
| T3 | AS-6: hidden stops calls; visible restarts with an immediate call; sealed, restoring or probe not open: zero calls; nothing to watch: the chain stops | guard | n/a | real `restoreInProgress` and seal modules |
| T4 | AS-5: intake returns `busy:1`; while a Utility run is live there is no trigger; after it ends, one `run-ended` pass | regression reproducer, DESIGNED, NOT DEMONSTRATED | baed75427: intake called once and never again ("expected 2 calls, got 1") | fake intake returning the extra field; real `utilityRuns` |
| T5 | a busy hold is counted in `IntakeCount.busy` | guard | n/a | real `createScheduleIntake` with the existing intake-test seams |
| T6 | AS-2/I2: real intake + watcher. Live to empty, with a V1 record and a `done` row, imports once and reloads the open conversation; a second, spurious trigger writes nothing | guard (the pipeline existed; the trigger is new) | n/a | records built like the producer (MC-329): the existing intake-test record and listing builders that mirror `SchedOutbox` output |
| T7 | AS-1: UtilityScreen, saved conversation, live `['s1']` targeting it: the text "Scheduled reply being written" and a Stop button | regression reproducer, DESIGNED, NOT DEMONSTRATED | baed75427: text not found | mocked watcher host; schedule entry in the real run rule shape |
| T8 | AS-4: `s1` targets another conversation: no line | guard | n/a | same |
| T9 | AS-3: Stop calls `stopRun('s1')` once and is disabled while pending; a refusal shows the failure notice | guard | n/a | mocked `runCommands` |
| T10 | AS-5: own send running (`runId` set) and native run live: both Stops render | guard | n/a | same |
| T11 | locales: localeParity | compatibility guard | passes before (no key) and after | existing test |
| T12 | S4 only: page-run mirror shows for `utilityRunLive && runId===null`, not for the own send | reproducer if S4 is in, DESIGNED | base: text not found | real `utilityRuns` |

Run:
- targeted vitest over `schedules`, `android`, `src/lib/Utility` and `lang`;
- `pnpm check`;
- Kotlin tests in a scratch gradle copy (JDK 21, as in 2344).

## Mutants to kill
| # | mutant | must fail |
|---|---|---|
| M1 | `liveRuns` derives liveness from claims rows of this incarnation instead of `liveKeys()` | K1 (page row; failed-settle-write row) |
| M2 | returns claim keys, not ids | K1 |
| M3 | parse accepts arguments | K3 |
| M4 | no `run-ended` on T-a | T1, T6 |
| M5 | trigger on every tick | T2 |
| M6 | T-b dropped | T2 |
| M7 | T-b fires with no run entries | T2 |
| M8 | polling continues while hidden | T3 |
| M9 | polling while sealed or restoring | T3 |
| M10 | polling with the probe not `open` | T3 |
| M11 | a non-ok answer keeps the previous live ids shown | T2 (shown ids) |
| M12 | busy retry missing, or fires while a Utility run is live | T4 |
| M13 | busy not counted | T5 |
| M14 | line not filtered by target conversation | T8 |
| M15 | line hidden while `runId!==null` | T10 |
| M16 | Stop calls `abortConversationRuns` instead of `stopRun` | T9 |

## Risks and trade-offs
- RK-1 Poll cost: one in-memory bridge read every 2 s, only while something is watched. Jobs do not start while the app is visible (`SchedExecutor.kt:49-53`), so long polls need an open conversation that has runs.
- RK-2 A settle whose write fails: the line hides and intake defers until a sweep (`resolveAbandoned`) converts the row. Rare; accepted.
- RK-3 Claim race at app-open on a conversation that is not followed (the I-S8 window, milliseconds): its pair waits for the next visible, boot, export or follow pass. Accepted.
- RK-4 Latency: up to one interval plus one pass after the run lands. The device row records it.
- RK-5 Two Stop buttons during a Send. The line's button is described by the line's text.

## Rewrite alternative
Not required (first plan; no Gate 1 "Simpler path" section).

## Finding dispositions
Not applicable (revision 1).

## Premises
- P1 REOPENED: there is no native-to-page push; the page learns everything by asking (`SchedBridge.kt:51-77`, ops list `BridgeScope.kt:304-325`). No page-side method allow-list exists (`schedHost.ts:43-46` passes the method through `hostRequest`).
- P2 REOPENED: the live set is the authority for job liveness:
  - `liveKeys()` (`SchedClaims.kt:244`);
  - only job claims are added (`:392`);
  - removal in settle's `finally` (`:455-457`);
  - `classify` (`:279-287`);
  - the executor always settles (`SchedExecutor.kt:80-107`);
  - the job service runs in the app process (manifest `SchedJobService`, no `android:process`).
- P3 REOPENED: `snapshot` returns the newest row with its owner and no liveness (`SchedClaims.kt:599-628`, `:749-770`; `SchedBridge.kt:201-247`).
- P4 REOPENED: the hub's triggers are visible, boot, export and report only (`scheduleHostLifecycle.ts:16`, `:100-111`). Intake defers record-less and live occurrences (`scheduleIntake.ts:424-435`) and holds busy ones (`:313`), and nothing runs it again.
- P5 REOPENED: `reloadOpenConversation` needs the open id, `runId===null` and not preparing (`utilityConversation.svelte.ts:2666-2683`). A native run is not in `utilityRuns`, so a Send proceeds (`:1666`, `:1720`). Page sends and page scheduled runs both register there (`:1876`, `scheduledRun.ts:386`).
- P6 REOPENED: `stopRun` revokes, then aborts locally (`runCommands.ts:813-826`). It has no UI caller today; the Settings section imports no Stop. The sender polls the mark (`SchedSender.kt:76-82`). MC-14571's "same as Settings" therefore means the `stopRun` function.
- P7 REOPENED: UtilityScreen has no such line; `running` is UC-only (`UtilityScreen.svelte:174`, `:746-751`).
- INHERITED FROM SIZING: the device findings (A3, A4); `revoke` writing the durable cancel mark natively; `runNotices` staying silent for stopped; intake's import order beyond the lines cited.

## Open items
- OI-A (Kind: scope cut if deferred, otherwise product ruling): should the page-run mirror (S4) be in this ticket? Recommended: yes. It uses the same line and is small; Stop goes through `stopRun`, so there is one Stop path. The answer "Not in this ticket, build later" needs a follow-up issue.
- OI-B (Kind: product ruling, soft bar): poll interval of 2 s, so the line and the landing show within about 2 s plus one pass. Recommended: 2 s.
- OI-C (orchestrator):
  - Kotlin tests need a scratch gradle copy.
  - The device row DV-13 (AS-1..AS-5, Note 9, Wi-Fi window #2428) is owed once the PR is ready to merge. Variants: open mid-run and watch to the landing; Stop; another conversation; Send during the run. Record one ARRIVE each.
- OI-D (orchestrator): copy this file to `Agents/stages/2553/PLAN.md` in the worktree. The designer's repository Write was denied.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/openview-designer-1/result.md (this file). No other files written.
