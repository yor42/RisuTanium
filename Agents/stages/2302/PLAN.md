STATUS: PLAN READY

# B-1b (#2302) scheduled-run page runner: Tier 2 plan, revision 2

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b1b`, origin/main `46753e933`, read-only. Inputs: `Agents/stages/2302/SIZING.md` ("SZ"), `Agents/stages/2193/DESIGN.md` Part B ("D"), `Agents/stages/2194/PLAN.md` 5.4/5.9/5.10/10/11 ("P94"), `Agents/stages/2301/PLAN.md` + `STAGE_HANDOFF.md` + `g2-r1.md` ("P01"), MC-13520..13524, MC-13410..13418, MC-13590/13591, MC-13400..13402; Gate 1 round 1 `g1-r1.md` ("G1"). Line numbers are file:line at this HEAD.

## Revision 2 changes

- F1: settle consults `settleAssistantTurn`'s result; a refused write gives `failed: not-stored` with no commit wait (Settle section, T22, N41).
- F2: the stretch re-reads the item view and refuses `paused`, unreadable or non-`run` (commit 3 step 4, T12, N42).
- F3: static preconditions are evaluated before the grace; the floor for an unarmed item is stated (commit 3 step 3, M7 table, T13, N43, N48).
- F4 + "Simpler path": `ackReport` and `prior` delivery are deferred to the UI follow-up; `snapshot` no longer returns `prior`; B-1b's report rule is written down as at-most-once with a page-life delivered set, and listed as a DESIGN I-B8 deviation (J5, O4, L2, T23).
- F5: R1/R2 assert no preparation starts; the `continueUtility` edit is dropped (N15 withdrawn as equivalent).
- E1-E7 applied (dispositions at the end). Withdrawn: T2, N3, N4, N5, N15. Added: N41-N48.

## Summary

- B-1b = D Part B B3.4-B3.6 (calculator, runner, reload, UC busy check) minus every string, screen and device row (MC-13590, MC-13591), with P94 5.4's boot classification (already B-1a's `classifyClaim`) and `reloadOpenConversation` exported for B-2b.
- Port changes (all implementable by a native port delegating history to the page's state-file mirror, P94 5.4): `snapshot(items)` (one read-only chain step, requested run ids only), `recordOutcome` gains `switch-off` (amends a B-1a row, E1), `settle` accepts `skipped`/`missed`. No new persisted member, no new write op.
- Settle order (CC-B1): the reply is written, its store2 commit confirmed by `saveAndWait`, then the ledger written. `done` never precedes a committed reply; a refused write never reads `done`.
- Report rule: every report is emitted at most once per page life; durable delivery and `prior` clearing belong to the UI follow-up, which owns "shown" (D B3.3).
- P11: `scheduleArmHashInput` (sync canonical string) split out of `scheduleArmHash`; the stretch compares strings and re-reads `paused`.
- Dormant: production never loads the runner (lazy import gated on `runs.on`; no switch writer exists).
- Size (INFERRED): ~880-1,120 prod, ~1,550-1,950 test. One PR, three commits; split line given.

## Requirements and scope

In: D B3.4; B3.5 steps 1-7 (retry per step 6 unchanged); B3.6 first two bullets; B3.7 caps from the port; I-B1..I-B3, I-B6, I-B7, I-B8 as amended by O4; the boot pass (`resolveAbandonedClaims`, stranded listener) per STAGE_HANDOFF; typed outcome events through `notify` (MC-13590).

Out: any `en.ts` key, Svelte, toast, strip, Settings row (MC-13590); DV-1..6, any arming/switch/creation path (MC-13591, MC-13520/13521); Run now, `done (by you)`; durable report delivery and `prior` ack (UI follow-up, L2); native port, E1, tool-bearing or approval-parking runs (MC-13207, MC-13281, MC-13541); `maxSchedules` enforcement (creation).

Binding: MC-13207, MC-350, MC-13414 (runner depends only on `ScheduleClaimPort`), E1/E8 (P01 g1-r2), non-run ledger entries opaque and never rewritten (STAGE_HANDOFF).

## Approach and stages

One PR, three commits; one Sonnet coder (Opus review); Gate 2 opus-reviewer (CC-B1, CC-B2). Split if prod exceeds ~1,100: commit 1 alone as B-1b-i (no behaviour), commits 2-3 as B-1b-ii (SZ section 6).

### Commit 1: pure parts and port

1. `scheduleArmHash.ts` (+10-15): export `scheduleArmHashInput(definition, model?): string | null`, the exact `canonicalJson(input)` the hash encodes today (same `toPlainJson`, `paused`/`updatedAt` drop, `null` cases; never throws). `scheduleArmHash` = `input === null ? null : sha256Hex(utf8(input))`; output unchanged for every input.
2. `scheduleDue.ts` (new, 180-230), pure: `dueSlot({trigger, zone, now, floorAt, last})` -> `{kind:'due', slot, slotAt} | {kind:'clock-changed'} | {kind:'idle', nextAt}`. Rules exactly D B3.4 (local key in `zone`, DST gap -> first valid instant, overlap -> first instance, instants only, collapse to the latest slot at or before `now`, `last.slotAt` after the current slot's instant or `last.at > now + 15 min` -> `clock-changed`). Floor (exclusive, by instant) = max(`floorAt`, `last.slotAt`), where the runner passes `floorAt` = `arm.at` when armed, else the item's `createdAt` (G1 F3 related gap).
3. `scheduleRunTarget.ts` (new, 60-80): `schedulePresetId(record, item)` (D B3.3, and M4 #2290 for either mode: bound assistant's `presetId` via `readAssistantBinding` + `findAssistant` + `assistantAcceptsWork`, else `item.run.presetId`; unreadable/gone binding -> refusal) and `scheduleRunModel(db, preset)`: pinned and ok -> `{kind:'pinned', aiModel, url, requestModel, format, usageKey}` from `pinnedTargetIdentity(...).target` (no `connectionId`, D B3.3); pin refused -> `null`; unpinned -> `{kind:'global', ...requestTargetIdentity(preset.model, db)}` (P12). The UI follow-up's arm writer must use the same input (L4).
4. `scheduleClaimPort.ts` (+50-70):
   - `snapshot(items: readonly {id, armHash}[])`: one `updateScheduleState` step with `next: null` (never writes, never creates the file) -> `{ok:true, switchOn, caps, views: Map<id, {arm: {at} | null, entry: ScheduleRunEntry | 'opaque' | null}>}` or a `ScheduleStateRefusal`. `arm` non-null only when `isArmed(arms[id], armHash)`. Only requested ids are read (`ownMember`), so a `remind` entry never crosses the port; a requested non-run entry or a non-object `ledger` reads `'opaque'`. Advisory: every write decision is re-made inside `claim`/`recordOutcome`/`settle`.
   - `recordOutcome` gains `switch-off` (`runs.on !== true`) as its first ledger rule (MC-13522). This amends B-1a's accepted "ledger rules only" contract (P01 g2-r1:82) and its test row `scheduleClaimPort.test.ts:783-790` ("needs no arm, switch, grace or caps"), which is rewritten to seed `runs:{on:true}` and gains a `switch-off` row. `scheduleState.ts:17`'s header ("or by the first ledger entry `recordOutcome` writes") is reworded to "or by a claim-port step" (one comment line; R-1a overlap noted in R7).
   - `SettleDecision.state` widens to `'done' | 'failed' | 'skipped' | 'missed'` (already `RUN_STATES`).
   - `ScheduleAbortCause` stays `'restore'`; `timeout` is runner-local (M2). `scheduleLedger.ts` is not edited.
5. `scheduleRunEvents.ts` (new, 25-35): `ScheduleRunEvent = {kind:'outcome', report: ScheduleOutcomeReport} | {kind:'clock-changed', id, slotAt}`; `emitScheduleRunEvent(e): boolean` (true when a listener took it without throwing), `onScheduleRunEvent(fn): () => void`. No listener in B-1b.

### Commit 2: UC and run bookkeeping

6. `utilityRuns.svelte.ts` (+10-14): `onUtilityRunEnded(fn)`; `end()` notifies only when `liveRuns.delete(id)` returned true, i.e. once per run (G1 E5), in a microtask, a throwing listener logged. Fix the stale "at most one run is live" doc on `abortAllUtilityRuns`.
7. `utilityConversation.svelte.ts` (+50-80, CRLF):
   - `export function reloadOpenConversation(id): boolean`: false unless `conversationId === id && runId === null && !preparing` and the saved conversation exists; rebuilds `createdAt`, `turns`, `turnMeta` through `shownStateOf(target)` extracted from `openUtilityConversation` (:2373-2379, which then calls it), clears `steps`, re-reads usage/cap/compaction as the open path does; nothing else changes.
   - Entry busy check (P3, D B3.6): `runSend` entry (:1463) adds `|| utilityRunLive(utilityConversation.conversationId)` -> `refused('busy','')` before `preparing` is set; the stale check (:1497) adds `|| utilityRunLive(conversationId)` -> `refused('busy','')` (belt for a run that went live during preparation). `continueUtility` is not edited: it ends in `runSend` (:2097), whose entry check refuses first (G1 F5). `compactUtilityNow` already refuses before any write (:2250-2253).
   - Exports, no moves (small M4 rebase): `resolvePresetCopy`, `requestWithPreset`, `addUsageTo`, `createPageRunKeepAlive`, `suppressesInterceptors`, `estimatePrompt`, `shownTurnOf`, `labelledTurn`; `promptTurnsAfter` lifted to an exported pure `promptTurnsAfter(shown, ids, through)` that `runSendWith` calls (behaviour unchanged, B-T16).

### Commit 3: runner, boot

8. `scheduledRun.ts` (new, 430-540): `createScheduledRunner(seams)`, seams `{now, zone, isVisible, storeKind, port, request, notify, sleep, commitDeps}` (`commitDeps` = `productionRunCommitDeps()`). One pass at a time; triggers coalesce (boot, `visibilitychange` to visible, a timer at `min(60 s, nextAt)`, `onUtilityRunEnded`). Scheduled runs are sequential page-wide (R3). Per pass:
   1. `storeKind !== 'tauri'` or `!isVisible()` -> nothing. Read items (`readSchedules(DBState.db.utilitySchedules)`); readable `run` items only (others silent, O2). Per item: preset id, `resolvePresetCopy`, `scheduleRunModel`, `S0 = scheduleArmHashInput(raw, model)`, `armHash`.
   2. `port.snapshot(items)`; refusal or `!switchOn` -> end pass.
   3. Per item `dueSlot`. `clock-changed` -> event once per page life per `(id, entry.slotAt)` (O1), nothing written. For `due`, in this order (G1 F3):
      a. static preconditions (M7 table rows "skipped"): paused, unarmed, conversation and assistant, preset and run model, saving stopped, conversation cap, prompt over 80% of the window -> `recordOutcome skipped: <reason>` once, whatever the lateness;
      b. grace: `now > slotAt + 15 min` -> `recordOutcome missed: <remembered wait reason>` (`busy`, `restore`, `cannot-save`), else `missed: late`;
      c. waits (busy, `restoreInProgress()`, parked): stay due, remember the reason;
      d. `claim({id, slot, slotAt, armHash, abort})`; refusals per the M7 table.
   4. Synchronous stretch (no await): `scheduleStateSealed()`; abort cause unset; the item re-read from `DBState.db.utilitySchedules` is readable, `run` and `paused !== true` (G1 F2) and `scheduleArmHashInput(currentRaw, currentModel) === S0` (P11); conversation saved, not tombstoned, runnable; `utilityCannotSave() === null`; `!restoreInProgress()`; `isVisible()`; not busy. Then `reloadOpenConversation(id)`; `run = startUtilityRun(id)`; `appendUserTurn(id, {id, role:'user', content:text, at, sched:{id, slot}}, recordPreset)`; reload again; `keepAlive = createPageRunKeepAlive(); keepAlive.start()`. A failed re-check or append -> settle `skipped: <paused|changed|...>` or `missed: busy`, tokens 0 (a daily run was already counted, R8).
   5. Request (D B3.5 step 5) through `requestWithPreset(preset, {formated: assembleUtilityPrompt(...promptTurnsAfter(...)), tools: [], toolLoop: pre-capped, forceStreaming: true, blockPlugins: true, maxTokens: min(preset, caps.replyTokens), usageSink, ...}, run.signal)`; a fresh argument per attempt; `suppressInterceptorsFor(run.signal)` first for a Hybrid record (`suppressesInterceptors(mode, null)`, P5). Never `requestChatData` (lists MCP tools, walks `fallbackModels`, request.ts:284-301).
   6. Narrow retry exactly D B3.5 step 6; `noteAttempt(n, tokensOf(attempt n-1))` before each retry. `cap-tokens` -> settle `failed: cap-tokens`, tokens 0 (E1). `sealed` (before or after its write, indistinguishable, G1 E2) or any other refusal -> end the run, settle `failed: interrupted`, tokens 0 (undercounts at most one attempt, P01 E2 direction).
   7. Settle (below).
   Per-attempt tokens = `usedTokens(addUsage(emptyUsage(), entry))` summed over the attempt's sink entries (the conversation-cap sum, conversationUsage.ts:187-210). Abort cause (M2): runner-local `cause: 'timeout' | 'restore' | null`; the `claim` `abort` callback sets `restore`, aborts the run and the settle wait; the `caps.minutes` timer sets `timeout`; Stop/delete leave null -> `stopped`.
   Report rule (J5): every report from `claim`, `recordOutcome`, `settle`, `resolveAbandonedClaims` or the stranded listener goes through `deliver(report)`: skipped when its key `(id, slot, slotAt, state, at)` is already in the page-life delivered set; else `notify`, and the key is added only when `notify` answered true. Nothing is retried or persisted.
9. `scheduledRunBoot.ts` (new, 50-70) and `bootstrap.ts` (+8, CRLF): in the writable branch after `folderGrantsAtBoot` (:601-605), `void import('./process/utility/schedules/scheduledRunBoot').then((m) => m.scheduledRunsAtBoot()).catch(console.error)` in a try/catch (lazy precedent :509). `scheduledRunsAtBoot`: `getAppStoreKind() !== 'tauri'` -> return; `owner = await pageScheduleOwner()`; `port = createStateFileClaimPort({now: Date.now, owner})`; `setStrandedClaimListener(reports -> deliver each)`; `resolveAbandonedClaims()` -> deliver; a `sealed`/`failed` answer is retried by the runner before its first claim. Then `snapshot([])`: `switchOn` -> lazy-import `scheduledRun`, start it with this port; else nothing loads. Export `startScheduledRunsIfOn()` for the UI follow-up. Bootstrap's static graph is unchanged, so the 30 `bootstrap.*.test.ts` need no edit (T27).

### Settle (CC-B1)

All of it runs in a `try/finally` whose `finally` ends the run (`run.end()`, idempotent), clears the `caps.minutes` timer and calls `keepAlive.finish()`, on every path including a throw (G1 E4).

Stretch after the request ends (no await): `cause !== null || run.signal.aborted || scheduleStateSealed()` -> `failed: timeout|interrupted|stopped` (restore -> `interrupted`), nothing stored, usage recorded. Else not a success -> `failed: <reason>` (D B3.5 table), nothing stored (the `sched` user turn stays, O3). Else the stored last turn is not this `sched` turn -> `failed: conversation changed`. Else `utilityCannotSave() !== null` -> `failed: not-saved`, nothing stored. Else `before = commitDeps.getMarkCount()`; `stored = settleAssistantTurn(...)`; `!stored.ok` (`entry-full`, `too-many-pages`) -> `failed: not-stored`, no commit wait (G1 F1: `saveAndWait`'s own `requestSaveNow` adds a mark, globalApi.svelte.ts:1389-1390, so `covered` would not prove the reply); `stored.ok` -> `reloadOpenConversation(id)`, `run.end()`, `keepAlive.settled()`, in that order.

Only for `stored.ok`: clear the timer, `exit = await saveAndWait(commitDeps, before, settleWait.signal)` (commitWait.ts:93; ceiling `ACK_CEILING_MS` = 120 s). `settleWait` is aborted only by the restore callback; `restoreInProgress()` is never consulted (MB35). At the exit: `cause === 'restore'` -> `failed: interrupted` (D B7 "declined ... settles `failed: interrupted`", G1 E3); else `covered` -> `done`; else `failed: not-saved` (the reply may still land: L-B8 direction, never overstating success).

Then `port.settle(ticket, ({sealed, owned}) => sealed || !owned ? null : verdict)`; tokens = the last attempt's unless a `noteAttempt` carried them (E1) or any `noteAttempt` answered `sealed` (then 0). Deliver the outcome unless `done`.

Kill windows: W1 after `settleAssistantTurn`, before the commit: reply lost, ledger `claimed` -> boot `failed: interrupted` (true). W2 after the commit, before the state write: boot `failed: interrupted` with the reply kept (L-B8, accepted in D). W3 after the state write: consistent. A refused reply write ends as `failed`, never `done`. So a run entry reads `done` only when the reply write succeeded and a commit after it covered its mark. Remaining: P01 R8 (`flushed:false` counts as written) and "covered" meaning the save loop's commit mark (premise, accepted at G1).

## Expected files

New: `src/ts/process/utility/schedules/{scheduleDue,scheduleRunTarget,scheduleRunEvents,scheduledRun,scheduledRunBoot}.ts`; tests `schedules/tests/{scheduleDue,scheduleRunTarget,scheduledRun,scheduledRunSettle,scheduledRunRequest,scheduledRunBoot}.test.ts`, `src/ts/bootstrap.scheduledRuns.test.ts`, UC busy rows (new `utilityBusyEntry.svelte.test.ts` or the existing UC send test file).
Edited: `scheduleClaimPort.ts`, `scheduleArmHash.ts`, `scheduleState.ts` (one header line), `utilityRuns.svelte.ts`, `utilityConversation.svelte.ts`, `bootstrap.ts`; tests `scheduleClaimPort.test.ts` (amended row :783-790, new rows), `scheduleArmHash.test.ts`, `scheduleModuleGraph.test.ts` (one row).
Not edited: `scheduleLedger.ts`, `scheduleRestoreClear.ts`, `scheduleActions.ts`, `scheduleClaimRegistry.ts`, `request.ts`, locales.
Line endings: the schedule modules, UC, `conversationStore.ts`, `utilityRuns.svelte.ts`, `runKeepAlive.ts`, `bootstrap.ts` are CRLF (LF count == CRLF count each; G1 re-counted four); new `schedules/` files follow CRLF.

## Invariants and compatibility

- J1 Dormancy (P01 I1): with `runs` absent the boot pass reads only, never creates the file, never loads `scheduledRun.ts`; no production path creates an item, arm, switch or ledger entry.
- J2 Port-only (MC-13414): the runner reaches state only through `ScheduleClaimPort`, plus the synchronous `scheduleStateSealed()` read.
- J3 Idempotency (I-B3): claim before the first request; retries reuse claim, turn, run; settle checks `sched`.
- J4 Commit order (CC-B1): `done` only after `settleAssistantTurn` answered ok and a commit covered the mark taken before it.
- J5 Report rule (amends I-B8, O4): each distinct report is emitted at most once per page life (delivered set by `(id, slot, slotAt, state, at)`); an undelivered report is not retained; `prior` is never cleared or re-delivered by B-1b; durable delivery is L2.
- J6 MC-350/I-B4: `snapshot` never writes; `settle`'s wider states copy the raw entry; non-requested ids never read into a write.
- J7 Busy (I-B6): `utilityRunLive(id) || (open target && (preparing || runId !== null))`, checked by UC at send entry (before `preparing`) and the stale check, and by the runner before claim and in the stretch; the mirror changes only via `reloadOpenConversation` while UC is idle.
- J8 Tool-free (MC-13207): `tools: []`, pre-capped loop, `requestChatDataMain` only, `blockPlugins`, no grant/handle/approval in any argument or record; Hybrid suppresses interceptors.
- J9 Caller obligations (CC-B3): the item is readable, `run`, unpaused and hashes to `armHash` in the step-1 read and again in the post-claim stretch.
- J10 Visible-only start, Tauri-only; keep-alive held from `start()` through the settle commit; every settle path releases run, timer and keep-alive.
- Compatibility: no `.bin`, `.rtb`, store2-format or list change; state file v1 with no new member; `sched` rides the `Turn` index signature; upstream data untouched (MC-175). Attended UC changes only for a send while a foreign run is live (refused at entry instead of appending a user turn and a failed turn).

### Critical contracts changed (for opus-reviewer)

- CC-B1 Durability/commit order of settle. Failure: the ledger `done` is durable while the reply was refused or never committed; history says done, the conversation lacks the reply, the slot never fires again.
- CC-B2 Persisted read/write of `consent/schedule-state.json` (snapshot read, `recordOutcome` switch rule, widened settle). Failure: a snapshot leaks a `remind` entry and the runner misjudges an id; an outcome recorded while the switch is off breaks dormancy.
- CC-B3 Caller obligations (P01 O4), unchanged contract, now including the post-claim `paused` re-read.

## Acceptance scenarios (hermetic; device rows are L1)

AS1 visible, due, idle -> one `sched` user turn, one reply, `done` after the commit. AS2 +10 min runs; +16 min `missed: late` once; paused or unarmed past grace -> `skipped: paused|needs-confirmation`. AS3 rejected then success -> one reply; OpenAI 503 -> `failed`, nothing stored. AS4 kill after claim -> boot `failed: interrupted` (delivered when a listener exists). AS5 idle open target reloads; `preparing` -> waits, `missed: busy`; Send during the run refused before preparation. AS6 runs cap -> `skipped: cap-runs`. AS7 tool-call answer -> one request. AS8 clock set back -> one `clock-changed` event per page life, no duplicate run. AS9 restore asked then cancelled during a run -> `done`. AS10 `useStreaming` off still streams. AS11 commit held -> `claimed`; commit -> `done`; save stopped -> `failed: not-saved`; reply over the entry bound -> `failed: not-stored`. AS12 Pause during a held claim -> no append, `skipped: paused`. AS13 `runs` absent -> nothing loaded or written. AS14 Node store -> no request, no write.

## Required tests

All DESIGNED, NOT DEMONSTRATED. Base `46753e933`. "Guard" = new-rule guard (missing module/export on base does not qualify as a reproducer), evidenced by mutant kills. Fixtures (MC-329): state bytes from the real port ops and `writeScheduleArm`/`makeArm`/`scheduleArmHash` via the byte-store fake of `scheduleClaimPort.test.ts`; `runs:{on:true}` hand-seeded as that file does (no writer, MC-13522 shape); a `remind` entry hand-built in R-1a's planned shape `{slot, rev, state:'notified', at}` (no producer); items via `createSchedule`/`setSchedulePaused`; conversations via `createConversation`/`appendUserTurn`/`settleAssistantTurn` with `setConversationWriterParams` for bounds; providers via the D provider harness and fetch spy; commits via a `RunCommitDeps` fake the test releases.

| ID | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | snapshot: switch, caps, `arm` only on a hash match, entry views; `remind`/non-requested ids absent; requested opaque -> `'opaque'`; non-object ledger; absent file -> empty, no write, no file; sealed/node refusals | guard | n/a | real port writes |
| T2 | withdrawn (ack deferred, G1 Simpler path) | - | - | - |
| T3 | `recordOutcome` `switch-off` (new row); amended row :783-790 seeds the switch; settle writes `skipped`/`missed`, 0 tokens; other B-1a rows pass unchanged | guard; amended B-1a row (fails on the new rule unless amended); compatibility guard for the rest | n/a | real port |
| T4 | `scheduleArmHashInput` sync; `scheduleArmHash(x,m) === sha256(utf8(input))`; existing vectors unchanged | compatibility guard (vectors pass before/after) + guard | n/a | `scheduleArmHash.test.ts`, `scheduleRunHash.test.ts` |
| T5 | calculator = D B-T5 rows; unarmed floor = `createdAt` (a once item dated before `createdAt` never due) | guard | n/a | injected `now`, `zone` |
| T6 | run model (P12): pinned URL/requestModel/format change changes input; global proxy URL change does not change a pinned input; connection id/name do not; unpinned D B-T4 rows; a bound conversation (Hybrid or Utility, M4) uses the assistant preset; refused pin -> null | guard | n/a | real database object, `slotConnection` |
| T7 | (B-T6) two triggers -> one request; refused claim -> none; resolved slot -> none; concurrent passes -> one run | guard | n/a | runner, request spy |
| T8 | (B-T7 wiring) abandoned `claimed` -> one report delivered; listener registered; node -> no read; `runs` absent -> runner not imported, no write; sealed boot answer retried before the first claim | guard | n/a | real port, module spy |
| T8b | bootstrap writable branch calls `scheduledRunsAtBoot` once after `saveDb`; read-only never | guard | n/a | new bootstrap test |
| T9 | (B-T8, B-T8s) tool paths per D; one fetch; `capped`; streaming forced; `requestChatData` never called | guard | n/a | provider harness |
| T10 | (B-T9) hidden -> no start; visible within grace runs; later `missed: late` once | guard | n/a | injected visibility, clock |
| T11 | (B-T10) idle open target reloads, mirror equals storage, `steps` cleared; `preparing`/`runId` -> waits, `missed: busy` | guard | n/a | real UC state |
| T12 | (B-T10r) item edited during a held claim -> no append, `skipped: changed`; paused during a held claim -> no append, `skipped: paused`; `startUtilityRun` taken -> `missed: busy`; Stop then quick send -> `failed: stopped`, send kept | guard | n/a | held claim write, UC harness |
| T13 | M7 table rows incl. paused past grace -> `skipped: paused`, unarmed past grace -> `skipped: needs-confirmation`, busy past grace -> `missed: busy` | guard | n/a | runner seams, real port |
| T14 | (B-T12) `sched` survives codec and writers | compatibility guard (passes on base) | passes | real writers, codec |
| T15 | (B-T16) runner prompt equals UC `assemble` for the same stored turns and compaction | guard | n/a | shared helpers |
| R1 | send while a foreign run is live (`startUtilityRun(id)` taken), conversation at its cap -> `refused busy`, turns unchanged, `confirmCap` never called, `preparing` never observed true | regression reproducer | base calls `confirmCap` and, on Yes, appends the user turn then stores a failed turn (`failureRunInProgress`, UC:1529-1532, :1629-1633): the "never called"/"turns unchanged" assertions fail | real UC, `utilityRuns`, `setUtilityPrompts` spy |
| R2 | `continueUtility` while a foreign run is live -> `refused busy`, nothing changed, no preparation | regression reproducer | base reaches `continueCapped` (UC:2097 -> :1532) and fails the turn | real UC |
| R3 | (B-T18) a run goes live while `confirmCap` is held -> stale check refuses `busy`, no append | regression reproducer | base passes the stale check and appends | held `confirmCap` |
| T16 | `compactUtilityNow` with a foreign live run refuses before any write | compatibility guard (passes before/after) | passes | real UC |
| T17 | (B-T19) notification Stop and delete -> `failed: stopped` | guard | n/a | real `utilityRuns` |
| T18 | (B-T20) `caps.minutes` timer -> `failed: timeout`; timer cleared on every settle path | guard | n/a | fake timers |
| T19 | (B-T22) `sched` turn removed -> nothing stored, usage recorded, `failed: conversation changed` | guard | n/a | real writers |
| T20 | (B-T24) node store -> no request, no state write | guard | n/a | `injectAppStore(fake,'node')` |
| T21 | (B-T25) retry rows per D | guard | n/a | provider harness, `sleep` |
| T22 | settle: commit held -> `claimed`; released -> `done`; stopped/no-mark/timeout -> `failed: not-saved`; reply over the entry bound -> `failed: not-stored`, never `done`, no wait started; restore abort during the wait, settle before `release()` -> `sealed` then one `failed: interrupted` by the conversion; settle after `release()` -> one `failed: interrupted` by the runner; `restoreInProgress()` true does not delay; keep-alive finished and run ended on each path | guard | n/a | `RunCommitDeps` fake, `beginRestoreRun`, real `disarmSchedulesForRestore` |
| T23 | report rule: a claim's stranded report delivered once, never re-emitted at the next pass; the same key from two sources delivered once; `notify` false -> not retained (an earlier `prior` returned with it is gone; pins O4); `prior` bytes untouched by B-1b | guard | n/a | real port, notify spy |
| T24 | Hybrid -> `suppressInterceptorsFor(run.signal)` before the first request; Utility -> not | guard | n/a | spy |
| T25 | E1 tokens: settle carries the last attempt; 0 after `cap-tokens`; 0 after a `sealed` `noteAttempt` (seal lifted before settle); day equals the conversation-usage sum | guard | n/a | real port, held seal |
| T26 | restore step reaches neither runner nor UC | compatibility guard | passes | `scheduleModuleGraph.test.ts` |
| T27 | the 30 `bootstrap.*.test.ts` and the existing UC tests pass unchanged | compatibility guard | passes | as is |
| T28 | `onUtilityRunEnded` fires once per run (second `end()` silent), not on abort alone; a throwing listener is logged | guard | n/a | real `utilityRuns` |

M7 mapping (T13), in evaluation order:

| Step | Condition | Result |
|---|---|---|
| 1 | store not Tauri, hidden, snapshot refused, switch off | nothing |
| 1 | item unreadable, inert, not `run` | silent (O2) |
| 3a | paused / unarmed / conversation gone, tombstoned, unrunnable, workspace / assistant gone / preset gone or refused, run model null / saving stopped / conversation cap / prompt over 80% | `skipped: paused` / `needs-confirmation` / `conversation` / `assistant` / `preset` / `saving-stopped` / `conversation-cap` / `prompt-too-long`, once, any lateness |
| 3b | past grace | `missed: <busy|restore|cannot-save>` remembered, else `late` |
| 3c | busy, `restoreInProgress()`, saving parked | stay due, remember reason |
| 3d | claim `cap-runs` / `cap-tokens` | `skipped: cap-runs` / `cap-tokens` |
| 3d | claim `late` | `missed: late` (or the remembered reason) |
| 3d | claim `busy`, `foreign`, `sealed`, `future`, `failed` | stay due |
| 3d | claim `switch-off`, `unarmed`, `before-arm`, `resolved`, `unsupported`, `unreadable`, `day-unreadable` | silent (`unarmed` here means it changed after the snapshot; the next pass records it) |
| 3 | clock changed | event once per page life, nothing written (O1) |

## Mutants to kill

N1 snapshot returns a non-requested id -> T1. N2 snapshot writes or creates the file -> T1. N6 `recordOutcome` ignores the switch -> T3, T13. N7 hash input differs from what was hashed -> T4. N8 stretch skips the input re-check (MB17) -> T12. N9 pinned identity uses the global identity -> T6. N10 pinned identity includes `connectionId` -> T6. N11 settle before `saveAndWait` -> T22. N12 `done` on a non-`covered` exit -> T22. N13 save wait ends on `restoreInProgress()` (MB35) -> T22. N14 `runSend` entry without `utilityRunLive` (MB47) -> R1, R2 (`confirmCap` called, `preparing` true). N16 stale check without it (MB20) -> R3. N17 Hybrid suppression dropped -> T24. N18 runner calls `requestChatData` -> T9. N19 timer abort recorded `stopped` (MB51) -> T18. N20 restore abort recorded `stopped` -> T22. N21 settle re-adds attempt n-1 after `cap-tokens` -> T25. N22 boot pass not called / called on a read-only page -> T8b. N23 runner imported with `runs` absent -> T8. N24 start while hidden (MB27) -> T10. N25 unarmed silent -> T13. N26 `late` recorded `skipped` -> T13. N27 cap refusal silent -> T13. N28 inert item records an outcome -> T13. N29 reload while `preparing` (MB18) -> T11. N30 `run.end()` before the reload (MB41) -> T12. N31 settle on a `sched` mismatch (MB19) -> T19. N32 calculator compares keys (MB52) -> T5. N33 no `clock-changed` event (MB16) -> T5, T13. N34 `isSavingStopped` instead of `utilityCannotSave` -> T13 (parked row). N35 no Node gate (MB21) -> T20. N36 claim after the request (MB1) -> T7. N37 pass lock removed -> T7. N38 a reply stored on failure -> T19, T21. N39 retry mutants MB30-MB34, MB50, MB53 -> T21. N40 `onUtilityRunEnded` fires on abort -> T28. N41 `settleAssistantTurn` result ignored (G1 F1) -> T22. N42 stretch drops the `paused` re-read (F2) -> T12. N43 grace before static preconditions (F3) -> T13. N44 restore-cause wait exit recorded `not-saved` (E3) -> T22. N45 `sealed` `noteAttempt` still carries tokens (E2) -> T25. N46 delivered set removed or keyed on emit instead of delivery -> T23. N47 end listener fires on a second `end()` (E5) -> T28. N48 unarmed floor ignores `createdAt` -> T5. N49 `finally` cleanup missing on the `not-saved` path (E4) -> T22 (keep-alive finished, run ended). Withdrawn: N3-N5 (ack deferred); N15 equivalent (G1 F5).

## Risks and trade-offs

- R1 Settle waits up to 120 s for the commit; the run already ended, so Send is not blocked; only the ledger write waits. A stuck loop yields `failed: not-saved` with the reply possibly landing later (L-B8 direction).
- R2 Reports are at-most-once in B-1b (J5, O4): an undelivered report (no listener, or a kill between a write and its emit) is gone; the ledger state stays for the UI's Settings rows. An earlier `prior` returned by a second stranding is not retained.
- R3 Scheduled runs are sequential page-wide: three due together with `minutes` 15 can push the third past grace.
- R4 Every pass hashes every `run` item (<= 50 by the clamp, async SHA-256) and may estimate a prompt per due item (step 3a, also for past-grace slots).
- R5 A paused daily schedule records `skipped: paused` daily (D wording); the UI may filter.
- R6 UC is the main regression surface; R1-R3 and T27 cover it.
- R7 Overlap: M4 #2290 (UC; `findAssistant(...).presetId` in `schedulePresetId`): whichever merges second rebases. R-1a #2314: B-1b edits only one header line of `scheduleState.ts` among R-1a's files; `scheduleArmHash.ts` output unchanged. #2324: no new state member; it must allow the `sched` turn extra. B-2a #2303: no shared file; B-2b's `nativeClaimPort` implements `snapshot` by delegating to the mirror (L8). None blocks B-1b; prefer B-1b before M4 unless M4 has reached Gate 2.
- R8 A stretch refusal after a grant consumes one of `runsPerDay` without a request (`day.runs + 1` at claim, scheduleClaimPort.ts:198); never undercounts (G1 E6).

## Premises

| ID | Premise | Mark |
|---|---|---|
| Q1 | SZ P5 located the `tools: []` guard in `requestChatDataMain`: REFUTED. `getTools` and `fallbackModels` are in the outer `requestChatData` (request.ts:284, :296-301); `requestChatDataMain` (:675) never lists tools. Guard = never call the outer function (N18) | READ, REOPENED (G1 confirmed) |
| Q2 | D B3.4's `skipped: clock changed` record cannot be written: claim/recordOutcome refuse `slotAt <= entry.slotAt` (scheduleClaimPort.ts:82-84) | READ, REOPENED (G1 accepted) |
| Q3 | `settleAssistantTurn` refuses `entry-full`/`too-many-pages` without assigning or requesting a save (conversationStore.ts:356-377); `requestSaveNow` adds a mark in a live loop (globalApi.svelte.ts:868, :1389-1390); `saveAndWait` requests and reads its own mark (commitWait.ts:100-111) | READ, REOPENED (F1) |
| Q4 | Hash input drops `paused` (scheduleArmHash.ts:28-30); `setSchedulePaused` changes only `paused` (scheduleStore.ts:169-179); the list view carries `paused` and `createdAt` (scheduleList.ts:45-50) | READ, REOPENED (F2, F3) |
| Q5 | `newEntry` returns an earlier `prior` and replaces it (scheduleClaimPort.ts:113-122); `resolveAbandonedClaims` and `convertStrandedClaims` convert in place (:313-347; scheduleClaimRegistry.ts:86-134) | READ, REOPENED (F4) |
| Q6 | UC order: entry :1463, `preparing` :1484-1487, stale :1497-1501, append :1525-1536, run :1629-1633, `continueUtility` -> `runSend` :2097, `compactUtilityNow` :2250-2253, open path :2373-2380; private helpers :805, :901, :1110, :1159; bound preset :1266-1272 | READ, REOPENED (F5) |
| Q7 | `noteAttempt` answers `sealed` before and after its write (scheduleClaimPort.ts:218-220, :238-240); B-1a row :783-790 calls `recordOutcome` with no switch; `scheduleState.ts:17` header names `recordOutcome` as a file creator | READ, REOPENED (E1, E2) |
| Q8 | Port ops (scheduleClaimPort.ts:45-53, :153-363), `updateScheduleState` (scheduleState.ts:190-224), restore phases (restoreInProgress.ts:60-73), registry abort and step order (scheduleClaimRegistry.ts:55-63, scheduleRestoreClear.ts:21-37), runs (utilityRuns.svelte.ts:25-84; `Map.delete` returns whether it removed), keep-alive (runKeepAlive.ts:117-121), identities (presetConnection.ts:157-167, requestTarget.ts:36-53), `Turn` (conversationModel.ts:65-77), usage sum (conversationUsage.ts:187-210), bootstrap (:509, :567-609), CRLF counts | READ, REOPENED |
| Q9 | "covered" means the store2 conversation body is in the store | INHERITED FROM SIZING (P94 I-S2); accepted at G1 |
| Q10 | Port fit table, R-1a remind shape without `slotAt`, overlap issue states, W-1 irrelevance, per-path provider behaviour, hidden-page streaming | INHERITED FROM SIZING (SZ 2, 4, P7) / D (g1-r2 READ) |

## Open items

- O1 (G1 ACCEPTED): `clock-changed` is a page-life event, nothing written. Re-confirm lowering the floor after a clock glitch (MB43, AS-B12 second half) needs a new port op in the UI follow-up (L3).
- O2 (G1 ACCEPTED): unreadable, inert and non-`run` items are silent.
- O3 (G1 ACCEPTED): a failed run stores no assistant turn; the `sched` user turn shows UC's interrupted state.
- O4 (new, for Gate 1, DESIGN I-B8 deviation): B-1b delivers reports at most once (J5); durable report-once (`prior` ack, listener before boot or an engine buffer) moves to the UI follow-up with the listener (L2). Reason: B-1b has no listener, so an ack path would run only in tests, and "shown" is the UI's definition (D B3.3).
- O5 (orchestrator): if prod exceeds ~1,100 lines, split at commit 1.
- Leftovers for lane A (UI follow-up, MC-13521/13590/13591): L1 DV-1..6. L2 render events, strip and Settings rows; durable report-once: register the listener before `scheduledRunsAtBoot` or buffer undelivered events, plus a CAS `ackReport` port op that clears `prior` after a shown notice (G1 F4 rule: ack a delivered report equal to the entry's `prior`, from a port result or a snapshot); while a scheduled run is live the open target reads `isUtilityInterrupted()` true, which the strip must cover. L3 re-confirm floor reset after a clock glitch, with its own port op. L4 the arm writer uses `scheduleRunModel`/`schedulePresetId`/`scheduleArmHash`. L5 switch-off writer aborts in-flight runs; switch-on calls `startScheduledRunsIfOn`. L6 `maxSchedules` at creation. L7 Run now / `done (by you)`. For B-2b: L8 `nativeClaimPort` implements `snapshot` (and L2's ack). Carried from P01 g2-r1: `pageScheduleOwner` caches a rejected promise (logged; no runner that page life); a `declined` settle leaves the claim to a later conversion.

## Gate 1 round 1 dispositions

| Finding | Disposition | Verification and change |
|---|---|---|
| F1 | ADDRESSED | Verified: conversationStore.ts:356-377 refuses without assign or save; globalApi.svelte.ts:1389-1390 marks on `requestSaveNow`; commitWait.ts:100-111. Change: Settle section (`stored.ok` check, `failed: not-stored`, no wait), J4, AS11, T22 row, N41; the false sentence replaced |
| F2 | ADDRESSED | Verified: scheduleArmHash.ts:28-30, scheduleStore.ts:169-179. Change: commit 3 step 4 re-reads readable/`run`/`paused`; J9; AS12; T12 row; N42 |
| F3 | ADDRESSED | Verified against D B3.5 steps 1-2 and B2.5. Change: step 3 order a-d, unarmed floor = `createdAt` (step 2 of commit 1), M7 table with steps, T5/T13 rows, N43, N48 |
| F4 | ADDRESSED (Simpler path adopted) | Verified: scheduleClaimPort.ts:113-122, :313-347; scheduleClaimRegistry.ts:86-134. Change: `ackReport` and snapshot `prior` removed; J5 rewritten (delivered set, at most once); O4 deviation; L2 carries G1's ack rule and the listener-before-boot/buffer choice; T23 rows; T2, N3-N5 withdrawn |
| F5 | ADDRESSED | Verified UC order :1463, :1484-1487, :1497-1501, :1525-1536, :2097. Change: R1/R2 assert `confirmCap` never called and `preparing` never true; `continueUtility` edit dropped; N15 withdrawn as equivalent |
| E1 | ADDRESSED | Verified scheduleClaimPort.test.ts:783-790, scheduleState.ts:17. Change: commit 1 item 4 names the amended B-1a contract and row; T3 class corrected; `scheduleState.ts` header line moved to Edited |
| E2 | ADDRESSED | Verified :218-220, :238-240. Change: step 6 and Settle tokens rule (0 after any `sealed`); T25 row; N45 |
| E3 | ADDRESSED | Change: `cause === 'restore'` at the wait exit -> `failed: interrupted`; T22 pins both interleavings; N44 |
| E4 | ADDRESSED | Change: Settle `try/finally` (run end, timer, keep-alive) on every path; J10; N49 |
| E5 | ADDRESSED | Change: commit 2 item 6 notifies only when `liveRuns.delete` returned true; T28 "once per run"; N47 |
| E6 | ADDRESSED | R8 |
| E7 | ADDRESSED | dangling "M3 below" removed; J5 is the reference |
| O1-O3, L2 note | ACCEPTED by G1; L3 and L2 texts amended as G1 asked |
| Simpler path | ADOPTED | `ackReport` deferred (F4 row) |

Artifacts: only this file (revised in place). No repository writes; read-only reads, greps and PowerShell line/byte counts.

## Gate 1 round 2 editorials (`g1-r2.md`, [EDITORIAL]), binding for implementation

Gate 1 passed on revision 2. The orchestrator adopts `g1-r2.md` E1-E9 as written; where they differ from the text above, they win:
- E1: deliver a runner outcome only when `settle` answered `ok` and the state is not `done`; `sealed`, `unowned` and `declined` deliver nothing (the conversion or the boot pass reports). The runner's own report carries the runner's clock as `at`.
- E2: T23 gains a row calling `deliver` twice with the same key, `notify` answering false then true; exactly one delivery on the second call (kills both halves of N46).
- E3: the `scheduleState.ts` header says the file is created only by `writeScheduleArm` (and the later switch writer); no claim-port step creates it.
- E4: `await getAppStoreKind()` (async, may throw) in the boot pass and where the runner's `storeKind` seam is resolved, inside the existing rejection path.
- E5: `deliver` and the page-life delivered set live in `scheduleRunEvents.ts`, imported by both `scheduledRunBoot.ts` and `scheduledRun.ts`.
- E6: leftover L2 (durable report-once, `prior` ack) is a precondition of L5 (switch writer): same UI follow-up PR or earlier. L2 names the uncovered windows (in-place conversions and ordinary outcomes have no shown marker; a kill between outcome write and emit loses that notice; the next slot overwrites an unshown ordinary outcome). O4 names Agents/stages/2301/PLAN.md O4 ("report-once marker and when `prior` clears") as the re-homed item.
- E7: leftover L8 adds `settle` accepting `skipped`/`missed` and the `recordOutcome` `switch-off` rule to what a native port must match.
- E8: the request uses the preset copy resolved in the stretch (the one whose model made the equality hold).
- E9: `recordOutcome` refusals: `resolved`, `unreadable`, `unsupported`, `switch-off` silent; `busy`, `foreign`, `sealed`, `failed` stay due and retry next pass. T13 gains one row.
