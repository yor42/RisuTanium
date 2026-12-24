STATUS: SURVEY COMPLETE

# Survey for S3b-2 (#2609): QA-5, E1 Undo carriage, QS-7, interface requests

Designer, 2026-12-23. Worktree `nodes3b2`, branch `claude/nodes3b2` at origin/main `8a4d4d5ee` (S3a-2, W2a, S3b-1a, S3b-1b, S4a-1 merged). Intended path `Agents/stages/2454/SURVEY-S3b-2.md`; the repository write was refused by the write hook (designer holds no grant), so this file is in scratch for the orchestrator to place. Line numbers are on this base. VERIFIED = opened at source in this pass; INFERRED = reasoned from source or merged evidence without a trace or run. Paths: `Sch/` = `src/ts/process/utility/schedules/`, `M/` = `src/ts/process/mcp/`, `F/` = `M/folder/`, `S/` = `server/node/`, `U/` = `src/ts/process/utility/`.

## Summary

- **QA-5: delegate works unchanged.** The sub-task tool writes no saved data itself; its only saved-data write on an attended page is the owner's usage sink (`addUsageTo`), which the runner replaces with its own in-memory sink. QA-5's condition is not met; the question is not asked (plan "Questions").
- **E1: an existing turn member fits, if the journal run id is derived.** The imported user turn already carries `sched:{id, slot}` and `at = slotAt`; the conversation's assistant binding is write-once. With a run id that is a pure function of `(id, slot, slotAt)`, the page derives `{ws, run}` for "Undo this reply" from what is already stored: no new persisted turn member, no store2 format change.
- **QS-7: confirmed, with a correction.** The outbox refuses an append after a restore (409 `schedule-outbox-stale`) and drops earlier-generation records. But the Node restore clear keeps the ledger, so a run a restore ended still reaches the next page as `failed: interrupted` (INFERRED), which the interrupted-run carrier can use. The question is re-framed in the plan.
- **Interface requests:** I-3, I-6/I-16, I-9, I-11 (reply path), I-15, I-19, R-1, R-2, R-5 fulfilled; I-10, I-18 missing (S3b-2 adds them; MC-14955); I-17 partial (reports name `slotAt`, not the attempt; the attempt-free run id removes the need); I-11 missing on the settled (no-reply) path.

## 1. QA-5: the sub-task tool on a page that commits nothing

| Fact | Evidence | Status |
|---|---|---|
| `delegate_task` is class `free` (no prompt; a decision with no `audit` writes no log entry) | `M/toolCapability.ts:158`; `GO` carries no audit `M/toolAuthorize.ts:292`, `:656-658`; `recordDecision` returns on `undefined` `:268-271` | VERIFIED |
| The call reaches the owner only through a sink registered per root loop; no sink = "sub-tasks are not available here" | `M/delegateclient.ts:72-86`; `M/delegateSink.ts:121-129` | VERIFIED |
| The child is read-only, pure tools only, no grants, cancelled only by the root's signal | `U/subRun.ts:179-186`; read-only refusal `M/toolAuthorize.ts:563-566`; `isSideEffectFree` = `internal:pure` only `M/toolCapability.ts:214-222` | VERIFIED |
| Its side effects: `sink.request` (one provider request), `sink.usage(entry)`, `sink.progress(n)`, the child's `onStep` names (memory) | `U/subRun.ts:181-209` | VERIFIED |
| The attended sink's only saved-data write is `addUsageTo(conversationId, entry)` (store2) | `U/utilityConversation.svelte.ts:2207-2222` | VERIFIED |
| `sink.request` is `requestWithPreset` -> `requestChatDataMain`, the path the runner's own reply already takes | `U/utilityConversation.svelte.ts:1336-1346`; runner `Sch/scheduledRun.ts:638` | VERIFIED |
| That path makes no runner-key byte-store write | S4a-1 soak: 9 runs, 2824 runner-key requests, 0 write-class (`Agents/stages/2605/STAGE_HANDOFF.md`) | INFERRED (soak was tool-free; same request function) |
| The runner already routes usage to an in-memory list, never the conversation | `Sch/scheduledRun.ts:624-631` (`reportedEntries`) | VERIFIED |
| Sub-task requests carry `blockPlugins: true` | `U/subRun.ts:205` | VERIFIED; moot on the runner, which skips plugin models before the claim (MC-14956, `Sch/scheduledRun.ts:387-389`); no new guard (MC-14640) |

**Conclusion: delegate works unchanged.** S3b-2 registers a runner sink (`registerDelegateSink`) whose `usage` pushes into the run's reported entries and whose `progress` feeds the P6 day check; nothing is written. Branch taken: ADVISOR "keep `delegate` under May use tools" (`ADVISOR.md:90`).

## 2. E1: where the run id and Undo can travel

| Fact | Evidence | Status |
|---|---|---|
| Attended reply Undo is live only: a step's `undo` is "Live only; never stored" | `src/ts/process/request/toolLoop.ts:215-217`, `:228-241`; `ToolStepList.svelte:45` reads live steps (`UtilityScreen.svelte:818`, `getUtilitySteps()`) | VERIFIED |
| Stored steps keep name, redacted summary and outcome only | `storedStep` `U/conversations/conversationStore.ts:275`; `U/utilityConversation.svelte.ts:2306` | VERIFIED |
| The journal run id is the audit run id: random 6 hex per loop state, in a WeakMap | `M/toolAudit.ts:124-144`; folder writes `M/folderclient.ts:500`, `:538-542` | VERIFIED |
| Journal and audit accept any string `run` | `F/folderUndoPlan.ts:98` (`stringOrNull(run)`); audit `run: string or null` `M/toolAudit.ts:45`, no grammar check found by grep | VERIFIED (journal), INFERRED (audit) |
| "Undo this reply" scope = done entries of owner `ws`, `rootKey`, `run` | `F/folderUndoPlan.ts:270-277`; `replyUndoAvailable(ws, canon, run)` `F/folderUndo.ts:880` | VERIFIED |
| An assistant folder's `ws` is the scope key `assistant:<uuid>`; canon derivable | `U/nodeWorkspace/nodeWorkspace.ts:40` (`workspaceId: scope`); `nodeWorkspaceCanon` (`nodeWorkspaceAddress.ts`) | VERIFIED |
| The imported user turn carries `sched:{id, slot}` and `at = slotAt`; the assistant turn has `id`, `content`, `at`, `state` | `Sch/scheduleIntake.ts:495-496` | VERIFIED |
| A conversation's assistant binding is written once, never changed | `U/conversations/conversationModel.ts:106-113`; `readAssistantBinding` `:125-131` | VERIFIED |
| Turns keep unknown members ("Extras travel on the turn"); unknown members never make a conversation read-only | `conversationModel.ts:63-79`; `readOnlyReason` `:293-318` | VERIFIED (reader), INFERRED (codec round trip, from the doc comment and the `sched`/`fileCtx` precedents) |
| Utility conversations are fork-only and never become `.bin` data | `src/ts/storage/store2/legacy/resolve.ts:499` comment | INFERRED |
| No turn-level Undo surface exists for a stored turn; per-turn cards exist (`ReminderCard`, `IrisTurnCards`) | `UtilityScreen.svelte:769-772` | VERIFIED |

**Conclusion.** No existing member carries `{ws, run}`, but none is needed if the scheduled run's journal run id is a pure function of the occurrence: the page reads `sched.id`, `sched.slot` and the user turn's `at` (= `slotAt`), the bound assistant gives `ws = assistant:<id>`, and `run = schedRunId(id, slot, slotAt)`. Attempt-free on purpose: a run that executed a tool call is never retried (`Sch/scheduledRun.ts:706`), so one attempt per slot at most writes journal entries. Format consequences:
- store2: none (no new turn member). The alternative, an assistant-turn member (`schedUndo`), would be additive fork-only data older builds keep unread; not needed.
- Outbox record: `tools.undo:{ws, run}` stays as P3 (MC-14825) words it and must equal the derived value (plan T3b-33).
- Upstream `.bin`: untouched (fork-only conversations; the outbox is not in `.bin`). Older importer: holds any record with a `needs` token, never imports, consumes or discards it (`Sch/scheduleIntake.ts:549-552`, MC-350).

## 3. QS-7: append after a restore

| Fact | Evidence | Status |
|---|---|---|
| Append refuses a header whose `restoreGen` is not the doc's (or an absent doc) with 409 `schedule-outbox-stale` | `S/scheduleOutbox.cjs:478-484` | VERIFIED |
| The runner reads 409 stale, or a restore cause before the append, as `failed: interrupted` | `Sch/scheduledRun.ts:809-810`, `:822-823` | VERIFIED |
| A record stored under an earlier generation is classified `dropped`, drained with a notice, then consumed | `S/scheduleOutbox.cjs:129`; `Sch/nodeOutboxDrain.ts:12-13`, `:94-101` | VERIFIED |
| The Node restore clear empties arms and bumps `restoreGen`; it does not clear the ledger | `Sch/scheduleStateNode.ts:420-423` | VERIFIED (members set), INFERRED (ledger kept) |
| Claims whose run could not finish become `failed: interrupted` with a report | `Sch/scheduleClaimRegistry.ts:99-151`; `Sch/scheduleRestoreClear.ts` header | VERIFIED (code), INFERRED (that a Node runner's restore-ended run reaches a viewer this way) |
| A restore turns every Node workspace switch off and keeps files and journal | WS N-11; S3b-1b handoff | INHERITED FROM SIZING |

**Conclusion.** D0 D-2's stale rule holds on merged code: a run a restore ended cannot leave a record. Its `failed: interrupted` outcome can still reach the next page, so the carrier that serves a run killed with its runner (I-17, plan item 1) can name its changes when the restored data still holds the conversation; Undo then needs the workspace turned on again. The plan asks QS-7 with this fact.

## 4. Interface requests against merged code

| Request | Status | Where (this base) | S3b-2 consequence |
|---|---|---|---|
| I-3 `__risuRunner` | FULFILLED | `Sch/runnerPage.ts`; `awaitingCode` (S4a-1) | none |
| I-6/I-16 backstop by decoded name, batch whole, export refused | FULFILLED | `S/runnerWriteGuard.cjs:70-82` (`refuseRunnerWrite(req,res,names,{allow})`; `allow` unused today); 12 handler sites / 14 routes in `S/server.cjs`: remove `:2250` (routes `:2457-2458`), write `:2981` (routes `:3137`, `:3139`), upload begin `:3396`, append `:3488`, commit `:3638`, touch `:3671`, upload abort `:3703`, export begin/append/finalize/status/abort `:3802-3846` | S3b-2 passes `allow` at the write and remove sites only |
| I-9 loop factory | FULFILLED | `loopFor?(id, signal): RunLoop` `Sch/scheduledRun.ts:89-95`, used `:358`, `:580` | runner supplies it |
| I-10 delivery accepts `needs` and `exception-report` | MISSING | `KNOWN_NEEDS = []` `S/scheduleOutbox.cjs:36-38`; append requires `kind:'reply'` `:411-413`; unknown `needs` 400 `:422-424`; classify `unreadable` otherwise `:117-122`; page intake holds any `needs` `Sch/scheduleIntake.ts:549-552`; `itemOf` maps every deliverable record to a `done` row `Sch/nodeIntakeHost.ts:51-73` | S3b-2 widens server and page (MC-14955) |
| I-11 importer hook after the covered commit, before consume | FULFILLED for replies; MISSING for no-reply records | `afterImport` `Sch/scheduleIntake.ts:88-92`, `:519-525`; settled path `:556-560` has none | S3b-2 adds a report hook on the settled path |
| I-15 runner knows conversation and assistant | FULFILLED | `Item.conversationId`, `Item.assistantId` `Sch/scheduledRun.ts:150-168`, `:216` | none |
| I-17 failure names `slotAt` and attempt | PARTIAL | `ScheduleOutcomeReport = {id, slot, slotAt, state, reason?, at}` `Sch/scheduleLedger.ts:30` | attempt-free run id; no report change |
| I-18 claim answer carries remaining day tokens | MISSING | claim result `Sch/scheduleClaimPort.ts:33-35`; day check `:290-299` | S3b-2 adds `tokensLeft` (in memory) |
| I-19 retry only without an executed call | FULFILLED | `!runLoop.executedTool()` `Sch/scheduledRun.ts:706` | runner supplies `executedTool` |
| R-1 switch epoch | FULFILLED | `readNodeWorkspaceEpoch` `U/nodeWorkspace/nodeWorkspace.ts:252`; read per call `M/toolAuthorize.ts:857-860` | reached through `decideToolCall` |
| R-2 one scope assembly | FULFILLED | `resolveRunScopeFolders`, `assembleRunScope` `U/runScope.ts:66-134` | runner calls both |
| R-3 journal caps global | OPEN (copy) | caps `F/folderUndoPlan.ts:532-580` | Undo copy says it may no longer be available |
| R-4 no HTTP MCP for schedules | holds by input | runner passes no `servers` | test row |
| R-5 assistant folder keeps pure and delegate | FULFILLED | `U/advertisedFor.ts:90-97` | none |
| R-6, R-7, R-8 | FULFILLED (S3b-1b, W2a, W2b) | S3b-1b handoff | none |
| N-9 runner skips `folderJournalAtBoot` (direction item 8) | FULFILLED | `F/folderUndo.ts:1466-1469`; `bootstrap.ts:643` | none |
| Undo keys never use upload routes | holds | upload only for `assets/` and inlay keys `src/ts/storage/store/nodeHttpStore.ts:42-46`, `:877` | upload and touch stay refused |

## 5. Other findings for the plan

- Seams the direction did not know: `ToolLoopState.budget` (asked before each call; `toolLoop.ts:104-108`, `budgetGate` `:483-495`), `authorityCeiling` (`:124-126`, honoured by `folderTierEligible` `F/folderTier.ts:145-161`), `approve` ("set only by an unattended run owner", `:110-118`). The plan uses `budget` for P6 and a new root field for the unattended policy; `approve` stays unset (it can only approve once or deny and loses the miss reason, `M/toolAuthorize.ts:453-476`, `:1093-1095`).
- `FOLDER_WRITE_TOOLS` includes `folder_delete` (`M/folderclient.ts:76-110`), so `assistantFolder` advertises delete today (`U/advertisedFor.ts:90`).
- `scheduledRequestRest` fixes `tools: []`, `useStreaming: true`, `forceStreaming: true` and is shared with the Android preparer (`Sch/scheduledRequestRest.ts`); sub-tasks run non-streamed because some stream readers have no tool handling (`U/subRun.ts:199`).
- A capped tool-free loop ends the attempt as `tools requested` (`Sch/scheduledRun.ts:649-650`, `:677-678`).
- `free` also covers `internal:checklist` (writes the conversation record), `internal:remind`, `internal:aiaccess`, `internal:googlesearch` (`M/toolCapability.ts:149-158`): the unattended gate judges `(url, class)` pairs, not class alone.

## 6. Stale line (not edited)

`Agents/Maintainer-Context.md:58953-58955`: heading "Pending IDs (block MC-14690..14699 used up)" and "Lane A assigns IDs from a new block at fold; until then cite them as nodes3b4a-P1..P7." The fold assigned them MC-14823..MC-14829 (`:58959`-`:59013`), so the line is stale. Owner: lane A.

## Inputs and exclusions

Read: the brief's stage files (2454 plan r4 lines 1-454, handoff, advisor and Gate 1 excerpts by grep; 2452 S3a-2 handoff; 2617, 2607, 2608, 2605 handoffs); MC-14242, 14243, 14540, 14640, 14690-14699, 14823-14829, 14950-14956, 15310, 15311; source ranges cited above. Not read: D0 design, WS design, full Gate 1 verdicts, `scheduleIntake.ts` outside 60-200 and 455-560, `folderUndo.ts` outside 1466-1500, the toast host, `runNotices.ts` past line 82. Commands: read-only grep, sed, wc, git log; no tests run.
