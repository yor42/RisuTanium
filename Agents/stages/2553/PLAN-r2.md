STATUS: PLAN READY

# #2553 (DV-13) plan r2: the open conversation follows a scheduled run (native and page)

Intended path: Agents/stages/2553/PLAN.md in worktree C:/Projects/RisuAI/.claude/worktrees/openview (base origin/main baed75427). Written outside the repo; the orchestrator copies it in.

## Summary
- Cause: the page cannot see a native job run, and nothing runs intake when that run ends while the page stays visible (A3, A4).
- Fix: a read-only bridge op `liveRuns` over `SchedClaims.liveKeys()`. A lazily started page watcher polls it, with a session generation, and fires a new `run-ended` intake trigger. One mirror line with Stop goes in `UtilityScreen.svelte` (MC-14570, MC-14571).
- The page-run line is required (MC-14572, product ruling). Its Stop calls `stopRun(scheduleId)`, with the ids from a new registry that `scheduledRun.ts` `runClaimed` fills. `abortConversationRuns` is not an option.
- The busy retry (OI-7) fires on `onUtilityRunEnded`, mirroring the production `busyOn`, with one poll-tick fallback for `preparing`. Each retry consumes its flag first, so it cannot loop.
- Stages:
  - S1: the Kotlin op.
  - S2: the watcher, the trigger and the busy retry.
  - S3: the page-run registry.
  - S4: the UI line and its copy.
- No open product questions. The OI-B 2 s interval stays a soft bar.

## Requirements and scope
- R1 (MC-14570): while a scheduled run for the shown conversation is live, show "Scheduled reply being written" with Stop, and no streamed text. The turn and the reply appear on landing, with no navigation.
- R2 (MC-14571): Stop = `stopRun(id)` (`runCommands.ts:814-826`): host cancel mark, then local abort, giving `failed: stopped` and no reply.
  - Known limitation (existing native contract, F3): a Stop after the provider stream finished keeps the reply. So does a Stop in the up-to-one-interval window after landing, since `mark` skips terminal rows (`SchedSender.kt:13-14`, `:234-247`; `SchedClaims.kt:468`).
  - Text for AS-3, the PR body and the device row: "Stop after the reply finished keeps the reply."
- R3 (MC-14572): the same line and the same `stopRun` path for a page-run scheduled run on the shown conversation. The line is absent while the user's own send runs (`utilityConversation.runId !== null`, B3.6).
- R4 (PLAN 2194 5.6 case 1a): intake runs when a native record lands while the app is open, and when a busy hold ends.
- R5 (OI-7): a Send during a native run proceeds, and the copy never says Send waits.
- Out of scope:
  - streamed text;
  - notification Stop;
  - a Settings Stop UI;
  - desktop and Node native runs (none exist).

## Approach and stages
S1 Kotlin op `liveRuns` (critical: bridge surface, read-only). Unchanged from r1:
- No arguments; a request id is required, as for `incarnation`.
- It is parsed in `BridgeScope.kt` beside the no-arg ops and handled in `SchedBridge.run` on the sched worker.
- It answers the distinct ids of `claims.liveKeys()`, read under the store lock, as `{"ok":true,"ids":[...]}`. A claim key is `"$id|$slotKey|$slotAt"` (`SchedClaims.kt:812`), and `isValidId` refuses `|`.
- It creates no file and needs no install.
- `schedHost.ts`: `schedLiveRuns(): Promise<SchedAnswer<string[]>>`.
- Only job claims are ever live (`SchedClaims.kt:391-392`), so a page run never appears in the answer.

S2 Watcher, trigger, busy retry (critical: intake/commit-order trigger).
- New module `schedules/scheduleNativeRunWatch.svelte.ts`. It exports:
  - `startNativeRunWatch()`;
  - `followNativeRuns(id|null)`;
  - `resetNativeRunWatchForTests()`;
  - a `$state` object `nativeRunWatch` with the property `shownIds` (F6: no reassigned exported `$state`).
- Wiring (F6):
  - `bootNative` adds `(await import('./scheduleNativeRunWatch.svelte')).startNativeRunWatch()` right after `registerIntake(...)` (`scheduledRunBoot.ts:175`).
  - The watcher subscribes through the existing `onHostVisible`/`onHostHidden` and `onUtilityRunEnded`. The hub does not import it; `startHostLifecycle` and the hub tests' `order` arrays are unchanged.
- Hub (`scheduleHostLifecycle.ts`):
  - `IntakeTrigger` gains `'run-ended'`.
  - `IntakeCount` gains `busy?: number`, the holds for `busy`, a subset of `held`.
  - `runIntake` and `runIntakeForCount` record each count. An object count sets `busyPending = (count.busy ?? 0) > 0`; a null count leaves `busyPending` unchanged (F4c).
  - New exports: `intakeBusyPending()` and `consumeIntakeBusy()`.
- Intake (`scheduleIntake.ts`, F4a/b):
  - A closure counter is reset at the start of `pass()` and incremented in `hold()` when `reason === 'busy'`. That covers the early `blockedBy` and the stretch re-checks.
  - `count.busy` is set after the loop, only when non-zero. The literal at `:523` stays, so the existing exact `toEqual` rows stay green.
- Generation (F2):
  - `generation` is incremented on every session start and stop: start, visible, hide and followed-id change. Each request captures it.
  - An answer is applied only when its generation is current and, at apply time, the page is visible, the probe is `open` and it is neither sealed nor restoring. Otherwise it is dropped and `shownIds` is emptied.
  - At most one call is in flight. A session start during a call sends nothing; that answer is dropped as stale, and the chain asks again when it settles.
- Coalescing (F8): `followNativeRuns` sets `followed` and queues one microtask, which starts a session only if `followed` differs from the session's id. So the `$effect` pair `follow(null)` then `follow(B)` starts one session.
- Poll (soft 2 s): one `setTimeout` chain. A tick calls `schedLiveRuns` only when all of these hold:
  - the page is visible;
  - `peekNativeSyncState()==='open'`;
  - not sealed and not restoring;
  - `runIdsOf(DBState.db)` is non-empty;
  - something is watched: a first ask of a session is pending, `lastLive` is non-empty, `followed` has a run entry, or `intakeBusyPending()`.

  Otherwise there is no call, `shownIds` is empty, and the chain stops until the next session start.
- `shownIds` are the live ids whose run entry targets `followed` (`scheduleRunRule.ts`).
- Triggers for `runIntake('run-ended')`:
  - T-a: an id of `lastLive` is missing from a current ok answer.
  - T-b: the first ok answer of a session is empty, `lastLive==='unknown'` and run items exist. At most one pass per session; the chain collapses passes (`scheduleIntake.ts:552-569`).
  - A non-ok answer sets `lastLive='unknown'`, empties `shownIds` and triggers nothing.
- T-c, the busy retry (F5). It fires when `intakeBusyPending()` holds, the page is visible, the probe is open and `!busyNow()`.
  - `busyNow` mirrors the production `busyOn` (`scheduleIntake.ts:628-629`) over all conversations: `liveUtilityConversationIds().length>0 || utilityConversation.preparing || utilityConversation.runId !== null`.
  - It is fired from `onUtilityRunEnded`. At that microtask `runId` is already null: `run.end()` and `runId=null` share one synchronous `finally` (`utilityConversation.svelte.ts:2320-2352`, `:2580-2582`).
  - It is also fired from a poll tick. That covers a refusal during `preparing`, which ends no run (`:1701-1710`).
  - Each firing calls `consumeIntakeBusy()` first, and the pass's own count sets the flag again. A null count therefore cannot loop.
- Intake import logic is unchanged.

S3 Page-run registry.
- New module `schedules/pageRunMirror.svelte.ts` (runes only, no value imports):
  - a `$state` object `pageRunMirror.entries: Array<{token, conversationId, scheduleId}>`;
  - `notePageRun(conversationId, scheduleId): () => void`, whose release is idempotent;
  - `pageRunIdsFor(conversationId)`;
  - `resetPageRunMirrorForTests()`.
- Source (F1): `scheduledRun.ts` `runClaimed` calls `notePageRun(item.conversationId, item.id)` in the synchronous stretch after `appendUserTurn` succeeded, before `return { run, copy }` (`:390-397`). The release goes in the existing `finally` beside `run.end()` (`:419-423`).
  - The refused-append path and the early verdicts never register.
- Reactivity after Stop (F1): the entry lives until the `failed: stopped` settle is written (`settle` is awaited in the `try`). So the line stays until then, with its button disabled (S4). `utilityRunLive` is not used.

S4 UI and copy.
- `UtilityScreen.svelte`: an `$effect` calls `followNativeRuns(saved ? conversationId : null)`, with cleanup `followNativeRuns(null)`.
- Line ids (F8) are the de-duplicated union of:
  - `nativeRunWatch.shownIds`;
  - `pageRunIdsFor(conversationId)`, only while `utilityConversation.runId === null`.
- The line shows when the union is non-empty and the conversation is not read-only, above the button row near `:746-751`:
  - a `role="status"` line `language.scheduledRuns.replyBeingWritten`;
  - a danger `Button` `language.utility.stop` with `aria-describedby`.
- Click: `stopRun(id)` for each id (`runCommands` is already imported, `:96`).
  - Each id goes into a component `stopping` set, and the button is disabled while every shown id is in it.
  - An id leaves the set when it leaves the union.
  - A refusal shows the `failureText` notice and frees the id.
- en.ts: `scheduledRuns.replyBeingWritten: 'Scheduled reply being written'` (ui-copy). The translator writes the 7 locales, and localeParity runs in the same PR (MC-058).

## Expected files
- Kotlin: `BridgeScope.kt`, `SchedBridge.kt` (maybe `SchedClaims.kt`). Tests: `SchedBridgeOpsParseTest.kt`, `SchedClaimsBridgeOpsTest.kt`.
- TS:
  - `android/schedHost.ts`;
  - `schedules/scheduleNativeRunWatch.svelte.ts` (new);
  - `schedules/pageRunMirror.svelte.ts` (new);
  - `scheduleHostLifecycle.ts`;
  - `scheduleIntake.ts`;
  - `scheduledRun.ts`;
  - `scheduledRunBoot.ts`;
  - `lib/Utility/UtilityScreen.svelte`;
  - `lang/en.ts` plus 7 locales.
- Tests: `schedules/tests/` and `src/lib/Utility/tests/`.
- Records: `Agents/stages/2553/STAGE_HANDOFF.md`.

## Invariants and compatibility
- I1 No duplicate request: everything here only reads, and `held: live` is kept.
- I2 No double write: the existing intake stretch is the only writer, and extra triggers collapse.
- I3 Stop reaches the run:
  - native: mark, watchdog, then `failed: stopped`;
  - page run: `revoke` (a native mark with the probe open; no call when dormant or unavailable, `scheduleRevoke.ts:186-203`), then `abortScheduledRuns('cancelled',[id])` and `ctx.cause='cancelled'`, giving `failed: stopped` (`scheduledRun.ts:299-305`, `:346`, `:451`);
  - both within the R2 boundary.
- I4 Never stale-live:
  - The live set is the only source.
  - A stale-generation answer is dropped.
  - Hide, seal, restore, non-ok or a follow change empties the native part.
  - Every `runClaimed` exit releases the page part.
- I5 Bounded polling (S2 conditions).
- I6 A not-live answer is read after the terminal write.
- I7 The line's Stop never aborts the own send: it passes schedule ids only, and `abortScheduledRuns` reaches `inFlight` tickets only (`scheduleClaimRegistry.ts:59-71`).
- Compatibility:
  - no format, `.bin` or `.rtb` change (MC-175/223/774);
  - no migration (MC-350);
  - the op is additive.

## Acceptance scenarios
- AS-1: the app opens while a native job runs for the shown conversation. Line + Stop appear within one poll.
- AS-2: the run lands while visible. The line goes; the turn and reply appear once; one request.
- AS-3: Stop on the native line. The run settles `failed: stopped`, no reply, `Last: failed`, no toast. A Stop after the reply finished keeps it (R2).
- AS-4: a native run on another conversation: no line. T-a imports it on landing.
- AS-5: Send during a native run. The send runs and the line stays; the pair lands after the send ends (T-c).
- AS-6: hidden, sealed, restoring, dormant, non-Android or no run items: no polling, no native line.
- AS-7: a stale `claimed` row never shows the line.
- AS-8: a page run on the shown conversation with the own send idle. The line shows; Stop gives `failed: stopped`, the user turn without a reply, and the line goes after the settle.
- AS-9: a page-run entry while the own send runs: no line, and the own send is never aborted by it.

## Required tests
Reproducers import only modules that exist on base (F7); a test needing a new module is a guard.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| K1 | AS-1/7: op lists a live job claim id; empty after settle; page-owned and failed-settle rows absent | guard | n/a | real `SchedState`/`SchedClaims` |
| K2 | failed settle write drops the live key, row stays claimed | compat guard, passes before and after | passes | fault store (`SchedClaimsBridgeOpsTest.kt:185-198`) |
| K3 | parse: no args + id ok; args malformed; no id dropped | guard | n/a | `SchedBridgeOpsParseTest` |
| K4 | no install: ok `[]`, no file | guard | n/a | fresh dir |
| T1 | AS-2: `scheduledRunsAtBoot()` open path; channel `liveRuns` gives `['s1']` then `[]`; fake timers; one run item | reproducer, DESIGNED, NOT DEMONSTRATED | base: intake fake sees only `boot` | `scheduledRunBootNative.test.ts` channel fake + intake mock; run item from the existing `runIdsOf` fixture |
| T2 | T-a, T-b, steady, non-ok then ok-empty: trigger counts and `shownIds` | guard | n/a | `vi.mock` of `schedHost` |
| T3 | AS-6 gates; an answer after hide, seal or follow change applies nothing; `follow(null)`+`follow(B)` gives one session | guard | n/a | real seal/restore modules |
| T4 | AS-5: boot as T1; `boot` count `{...,busy:1}`; a real `startUtilityRun(c).end()` gives one `run-ended` | reproducer, DESIGNED, NOT DEMONSTRATED | base: "expected 2 calls, got 1" | T1 + real `utilityRuns` |
| T4b | no T-c while `runId` or `preparing` is set; the tick fires after `preparing` clears; null count after a consumed retry gives no pass; null count while pending keeps it | guard | n/a | watcher + hub |
| T5 | `busy` counted for early and stretch holds; absent when zero | guard | n/a | real `createScheduleIntake` |
| T6 | real intake + watcher: one import + reload; a spurious trigger writes nothing | guard | n/a | producer-shaped records (MC-329), existing intake builders |
| T7 | AS-1 UI: boot as T1 with `s1` targeting C, render UtilityScreen: line + Stop | reproducer, DESIGNED, NOT DEMONSTRATED (falls back to guard if the fixture join is infeasible; the test writer reports it) | base: text not found | T1 + the `runNowLeave.svelte.test.ts` screen fixture |
| T8 | AS-4: other target, no line | guard | n/a | watcher |
| T9 | AS-3: `stopRun('s1')` once; disabled while stopping; a refusal shows the notice and re-enables | guard | n/a | `runCommands` spy |
| T10 | R5: own send + native live: both Stops render | guard | n/a | same |
| T11 | localeParity | compat guard, passes before and after | passes | existing |
| T12 | AS-8 line: harness runner, held request on C, own send idle, render: line shown | reproducer, DESIGNED, NOT DEMONSTRATED | base: text not found | `scheduledRunHarness` `setup()` + held `rig.request` (`runCommandsStateFile.test.ts` `holdARun`) + screen fixture |
| T13 | AS-8: line Stop calls `stopRun` with exactly `[ITEM_ID]`; never `abortConversationRuns`, a conversation id or `utility-run-*` | guard | n/a | T12 + spies |
| T14 | AS-8 e2e: real `stopRun` (probe unavailable) gives `failed: stopped`, the user turn and no assistant turn; `pageRunIdsFor(C)` empty after settle | guard | n/a | T12, real `runCommands` |
| T15 | AS-9: `runId !== null` on C plus an entry for C: no line; `stopRun(ITEM_ID)` leaves the own run's signal unaborted | guard | n/a | real `utilityRuns` + registry |
| T16 | refused append (conversation full) registers nothing; each exit releases | guard | n/a | harness |
| T17 | `stopRun` sends `{cancel:[id]}` before the local abort | compat guard, passes before and after | passes (`runCommandsNative.test.ts:291-300`) | existing |

Run: targeted vitest over `schedules`, `android`, `src/lib/Utility` and `lang`; `pnpm check`; Kotlin tests in a scratch gradle copy (JDK 21).

## Mutants to kill
| # | mutant | must fail |
|---|---|---|
| M1 | op liveness from incarnation rows | K1 |
| M2 | op returns claim keys | K1 |
| M3 | parse accepts args | K3 |
| M4 | no trigger on T-a | T1, T6 |
| M5 | trigger every tick | T2 |
| M6 | T-b dropped | T2 |
| M7 | T-b with no run items | T2 |
| M8 | polls while hidden | T3 |
| M9 | polls while sealed/restoring | T3 |
| M10 | polls with probe not open or no run items | T3 |
| M11 | non-ok keeps previous ids | T2 |
| M12 | generation check removed | T3 |
| M13 | apply-time visibility/seal check removed | T3 |
| M14 | busy retry missing | T4 |
| M15 | T-c ignores `runId`/`preparing` | T4b |
| M16 | retry not consumed | T4b |
| M17 | null count clears `busyPending` | T4b |
| M18 | busy not counted, or only at `blockedBy` | T5 |
| M19 | `busy: 0` always written | existing `scheduleIntake.test.ts` `toEqual` rows |
| M20 | native line not filtered by target | T8 |
| M21 | native line hidden during own send | T10 |
| M22 | page Stop via `abortConversationRuns` | T13 |
| M23 | page Stop passes conversation or run id | T13 |
| M24 | `runClaimed` never registers | T12, T13 |
| M25 | page line shown during own send | T15 |
| M26 | registry not released in `finally` | T14 |
| M27 | register before the append check | T16 |
| M28 | Stop not disabled while stopping | T9 |

## Risks and trade-offs
- RK-1: one in-memory bridge read per 2 s, only while visible with run items and something watched.
- RK-2: a failed settle write defers the import until `resolveAbandoned`. Accepted.
- RK-3: a claim race at app-open on a conversation that is not followed waits for the next trigger. Accepted.
- RK-4: latency up to one interval plus one pass.
- RK-5: two Stops during a Send; the line's Stop is described by the line.
- RK-6: the global busy mirror may delay the retry while another conversation is busy. Nothing is lost.
- RK-7: the page line stays until the stopped settle is written, with its button disabled.

## Rewrite alternative
Not required. Gate 1's Simpler path found no structural cause (the bridge is pull-only, P1). Its simplification (T-c on `onUtilityRunEnded`) is adopted.

## Finding dispositions
- F1 ADDRESSED:
  - OI-A is resolved by MC-14572, and the page-run part is the required S3/S4.
  - The accessor is `pageRunIdsFor`, filled by `runClaimed` and released in its `finally`.
  - `abortConversationRuns` is removed.
  - Tests T12-T16; mutants M22-M27.
  - Reactivity is stated in S3.
- F2 ADDRESSED: session generation plus an apply-time check; one call in flight. T3, M12, M13.
- F3 ADDRESSED: the late-stop limitation is in R2, AS-3, the PR body and the device row.
- F4 ADDRESSED:
  - (a) counted in `hold()`;
  - (b) written only when non-zero (M19);
  - (c) a null count leaves the flag unchanged, and each retry consumes it first (T4b, M16, M17).
- F5 ADDRESSED: T-c mirrors `busyOn` (`runId`, `preparing`) and fires from `onUtilityRunEnded`, with a tick fallback.
- F6 ADDRESSED:
  - The watcher starts lazily in `bootNative`, and the hub does not import it.
  - Its state is exported as `$state` object properties.
  - Existing boot and hub tests are expected unchanged. The boot test's `DBState` is `{}`, so there are no run items and no `liveRuns` call. An unknown method answers `other` (`scheduledRunBootNative.test.ts:109-111`), and `nativeCalls()` filters by a list without `liveRuns`.
- F7 ADDRESSED: T1, T4 and T7 drive `scheduledRunsAtBoot()`; T12 drives the harness runner; no reproducer imports a new module. Only T1, T4 and T7 add a `liveRuns` channel handler.
- F8 ADDRESSED: AS-4 names T-a; the line uses the union of ids; a microtask coalesces the double session start (T3).

## Premises
- P1-P7: INHERITED FROM r1 and confirmed by Gate 1 at baed75427.
- P8 REOPENED: a page run's schedule id lives only in `inFlight` `{id, abort}` (`scheduleClaimRegistry.ts:25`); a `UtilityRun` has none (`utilityRuns.svelte.ts:13-16`).
- P9 REOPENED: the `runClaimed` stretch has no await before the append, and its `finally` ends the run (`scheduledRun.ts:331-424`). The claim's abort sets `ctx.cause` and aborts the run (`:296-307`).
- P10 REOPENED: `stopRun` revokes, then aborts by ticket id (`runCommands.ts:814-826`; `scheduleClaimRegistry.ts:59-71`).
- P11 REOPENED: hub triggers and counts (`scheduleHostLifecycle.ts:16-24`, `:67-125`). The only `runIntakeForCount` caller is export (`exportScheduledReplies.ts:41`).
- P12 REOPENED: `hold()` and the count (`scheduleIntake.ts:319-326`, `:523`, `:541-542`); `busyOn` (`:628-629`).
- P13 REOPENED:
  - `run.end()` and `runId=null` share one synchronous `finally` (`utilityConversation.svelte.ts:2320-2352`, `:2580-2582`).
  - A `preparing` refusal ends no run (`:1701-1710`).
  - A send is refused during a live page run (`:1666`).
- P14 REOPENED: the intake is loaded lazily in boot (`scheduledRunBoot.ts:173-178`); the boot test's `DBState` is `{}` (`scheduledRunBootNative.test.ts:40`).
- INHERITED FROM SIZING:
  - device findings A3 and A4;
  - the native mark and watchdog;
  - `runNotices` silent for stopped;
  - the page runner's own late-stop rule (unchanged, not reopened).

## Open items
- OI-B (Kind: product ruling, soft bar): a 2 s poll. Recommended; it does not block.
- OI-C (orchestrator):
  - Kotlin tests need a scratch gradle copy.
  - The DV-13 device row (AS-1..5 and AS-8, Note 9, Wi-Fi window #2428) is owed before merge.
- OI-D (orchestrator): copy this file to `Agents/stages/2553/PLAN.md`.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/openview-designer-2/PLAN-r2.md only. No repository writes.
