# Hybrid v2: subagents and background tasks, research (#2178, 2026-12-18)

Read-only research, docs only, Tier 1 (it recommends later Tier 2 design tickets, most of them critical). Base: `origin/main` `932479303`, worktree `.claude/worktrees/subagents2178`, clean. No application code changed, no device or PC run, no request to any RisuAI/Realm service. Paths are relative to the repository root; `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`. Labels: **READ** = source opened; **INFERRED** = reasoning from read source or from absence; **UNVERIFIED** = needs a device, PC or further trace. Line numbers are as of `932479303`.

Inputs: three source investigations (run loop, hosts, prior decisions; scratch reports outside the tree), the session's own spot checks (listed in "Evidence commands"), public docs cited in section 4.4, and the Gate 2 challenge recorded at the end.

## 0. Answers for the dependent work

**For #2177 (built-in tools; timer and wake-up alarm):**

1. Today nothing can run a model turn without a live app process with its page loaded: no scheduler, alarm, WorkManager job, boot receiver, headless WebView, server-side model loop or child run exists (sections 1.6, 1.7). A hidden page in a live process can finish a reply (MC-11910). A timer or wake-up tool therefore cannot be "a tool that runs later". The only thing that fits today's run model is a **non-model reminder**: a stored time plus a local notification that, when tapped, opens the conversation. The user then sends the next turn. It needs no background model run, no consent while away and no grants. It still needs new native parts: the host has no AlarmManager use and no receiver, and a dead process cannot read store2. So it needs a native copy of due reminders and either `RECEIVE_BOOT_COMPLETED` or accepting that a reboot loses reminders (slice S1).
2. A tool that wakes the **assistant** (a scheduled model turn) depends on background-run model B3 (section 3). That needs a new host mechanism on each platform, an architecture change on Android (no headless page exists) and a maintainer decision on unattended runs. Keep it out of #2177.
3. Every tool #2177 adds runs inside today's run: it shares the run's 25-round cap (`src/ts/process/request/toolLoop.ts:9`), its AbortController, its token cap (Utility/Hybrid, `UC:1446`) and its approval path (`src/ts/process/mcp/toolAuthorize.ts:405`). A tool that calls a model itself (like `internal:aiaccess` `runLLM`) shares the parent's loop state, rounds and Stop (`toolLoop.ts:14-17`, `src/ts/process/mcp/aiaccess.ts:64-73`) and, under MC-3375, runs without a prompt. #2177 should not add such a tool until open question Q-S3 (section 5) is answered.
4. **Today a grant-free, workspace-free Hybrid conversation is offered no tools at all and streams.** `advertisedFor` returns nothing without a workspace (`src/ts/process/utility/advertisedFor.ts:31-41`), the run streams when Streaming is on (`UC:1602` with `db.useStreaming`, `src/ts/process/request/request.ts:707`), and MC-12540 / D1 ruling R.(1) say "no grant = tool-free and streamed". Any #2177 tool offered there (reminder, delegate, calculator) needs D2-1's workspace-free tool turn, D2-3's streaming policy and the maintainer ruling Q-T0 (section 5).

**For the Android Quick Chat idea (#2150 comment):**

1. A reply produced **while the app process is alive but hidden** is feasible on Android today for plain chat. The keep-alive foreground service (`dataSync`) keeps the page running while work is registered as in flight (#2040 / MC-11910: 20/20 hidden replies applied, 45 s hides only). A Utility/Hybrid run is not reliably covered: a streamed run registers nothing, and a non-streamed run loses the service after any gap over 10 s (section 1.6). An inline reply into a live process needs slice S0 first (section 5). The keep-alive must also start while the app is visible, because a start from a hidden page is refused on API 31+.
2. A reply produced **with the app process dead** (the user swiped it away, or the OS killed it) is not possible with today's architecture, and a measurement would not change that. The page owns the run and lives in `MainActivity : TauriActivity`; no headless WebView exists. The service is `stopWithTask="true"` and `START_NOT_STICKY`. Platform rules (docs knowledge, to confirm with the Android docs) restrict background activity starts (Android 10+) and forbid notification trampolines (Android 12+: a notification action's receiver or service may not start an activity). A reply after process death therefore needs either a service-hosted headless WebView or a native (Rust) run loop. That is an architecture change and a Tier 2 critical design (open decision Q-Q1). A notification whose tap **opens the app** (a normal activity start by the user) stays possible.
3. Approval prompts cannot be answered from a notification. Quick Chat from a notification must therefore be a **tool-free or read-only, no-grant** turn, which matches the #2150 comment's own "no folder grants by default".

## 1. What exists today (source-traced)

### 1.1 Three run kinds, each with its own loop and Stop

| Run kind | Entry and admission | Run object | Stop | Concurrency |
|---|---|---|---|---|
| Utility / Hybrid | `sendUtility` `UC:1208` -> `runSend` `UC:1212`; refused `busy` while `utilityConversation.runId !== null` or `preparing` (`UC:1213-1215`) | **exists**: `UtilityRun {id: 'utility-run-N', signal, end}`, own AbortController, `liveRuns` map keyed by run id with its conversation id (`src/ts/process/utility/utilityRuns.svelte.ts:1-40`) | `stopUtility` `UC:1705` -> `abortUtilityRun` (`utilityRuns.svelte.ts:43-50`); also New, open other, delete conversation, assistant delete, token-cap decline | one open conversation (singleton `$state`, `UC:197-219`), so one run; an aborted run may still be unwinding while a new one starts (`utilityRuns.svelte.ts:22-24`) |
| Plain chat (character/group) | `sendChat` `src/ts/process/index.svelte.ts:425`; refused only while a unit holds the same chat (`:396-453`) | per-chat "unit" with AbortController, no id | busy button / unit abort; Android notification Stop (MC-3309, MC-3790) | concurrent across chats, refused in the same chat |
| Iris | `sendIris` `src/ts/iris/irisSession.svelte.ts:357` | module singleton `run` | `stopIris` | exactly one |

All READ. Nothing serializes the three kinds against each other (`utilityRuns.svelte.ts:1-3`: Utility runs "share no state with a chat send").

**The tool loop is provider recursion, not a loop in `UC`.** A provider request that gets tool calls charges a round (`beginToolRound`, `toolLoop.ts:273-285`), dispatches each call through `callTool` -> `callMCPTool` (`src/ts/process/mcp/mcp.ts:398`), appends `role:'tool'` messages and re-requests (READ, OpenAI example `src/ts/process/request/openAI/requests.ts:806-905`; same pattern in `anthropic.ts`, `google.ts`, `openAI/responses.ts`). Caps (READ): `TOOL_LOOP_MAX_ROUNDS = 25` per user turn across retries, fallbacks and nested calls (`toolLoop.ts:9`); `TOOL_LOOP_MAX_CONSECUTIVE_ERRORS = 5` only where the owner opts in, which in Utility/Hybrid is only with a workspace bound (`toolLoop.ts:12`, `UC:1486-1495`). Utility/Hybrid also has the per-conversation token cap (default 500,000, MC-7203; `src/ts/process/utility/conversationUsage.ts:14`), checked before each model-driven tool call through `budgetGate` (`mcp.ts:403`, `UC:1431-1460`). A capped turn settles `capped` and can be continued (`UC:1617-1624`, `UC:1688-1701`).

**Settle and persistence (READ).** The user turn is written before the request (`UC:1245-1282`); the assistant turn is written once at settle (`persistSettled`, `UC:1312-1336`, called from the outer `finally` `UC:1677-1679`). The `finally` ends the run, closes run-scoped server clients, ends the in-memory allowance and flushes the audit (`UC:1638-1674`).

### 1.2 Run ownership

READ: a Utility/Hybrid run belongs to a **conversation** (`liveRuns` value `{conversationId, controller}`); the Hybrid assistant (A1) is a property of the conversation record (`src/ts/process/utility/conversationModel.ts:102,111`), not of the run. `ToolLoopState` carries `conversation {key, mode}`, `advertised`, `workspace`, `folder`, `budget`, caps (`toolLoop.ts:18-64`; `ToolLoopFolder` `:75-79`); it has no assistant id, no grant id and no parent link. D1's native `RunId`, handles, `folder_run_open` and `folder_page_reset` are design only: `rg` finds no `folder_run_open`, `folder_grant_`, `folder_page_reset` in `src/` or `src-tauri/src` (READ by search). "D2-1 run ownership" is not a maintainer ruling: D2-1/D2-2 are sizing tickets (workspace-free tool turn; request-access tool, `ASSIST-SIZING.md:164-166`) and the owner key is open sizing decision 12 (`ASSIST-SIZING.md:191`).

### 1.3 How a tool call is gated

READ chain: `callMCPTool` (`mcp.ts:398`) -> `budgetGate` (`:403`) -> `authorizeToolCall` / `decideToolCall` (`toolAuthorize.ts:190`, `:405-735`) -> `dispatchToClient` with `raceAbort` on the run signal (`mcp.ts:376`, `:636`) -> `reportToolStep` / `onStep`. `decideToolCall` checks, in order: the advertised set, workspace or folder binding, folder consent, deny rules, the path floor, server staleness and a folder root re-check. It then consults saved "always" grants, the "this reply" allowance, server-for-this-conversation grants, the approval slot (`toolAuthorize.ts:604-614`, `consultSlot` `:361-394`; inert by MC-7980; its future auto-approve kill switch sits in Settings > Advanced, default off, MC-7197) and finally `askToolApproval` (`toolAuthorize.ts:677`). A folder write card offers only once or deny and is bound to the exact bytes shown (`:646-654`, `:725-728`; MC-3375).

What happens to a pending approval card (READ unless marked):

- Stop, New, open another, delete or assistant delete abort the signal; `askPrompt` withdraws the card with its cancel answer `deny` (`src/ts/alertPrompts.ts:193-234`) and the call ends `stopped`.
- A stdio program-start consent card is **not** withdrawn by Stop: it uses `alertConfirm` without a signal, and its answer is still stored (`src/ts/process/mcp/stdioApproval.ts:147`, `:228-230`).
- Hiding the page: no `visibilitychange`/`pagehide` handling in `src/ts/process/utility`, `src/ts/iris` or `src/ts/process/mcp` (rg, 0 non-test hits). The card and the run simply wait (INFERRED: nothing times out).
- Reload: the run, its pending card and every in-memory allowance are gone; the assistant turn is never written and the partial text is lost; on reopen `isUtilityInterrupted()` (`UC:636-639`) shows the conversation as interrupted (UI state only).

### 1.4 MCP clients

READ (`mcp.ts:110-235`): internal clients (`internal:fs, risuai, aiaccess, googlesearch, graphmem, dice, workspace, folder, iris`) in a page-wide registry swept after 5 minutes idle (`mcp.ts:63`, `:87-108`); V3 plugin MCPs (`src/ts/process/mcp/pluginmcp.ts:4`); stdio (desktop only, consent-gated, MC-7990); HTTP(S) MCP with OAuth refresh, plain HTTP only for loopback (`mcp.ts:675`). Workspace servers and approved scripts are **run-scoped**: they close at run end, Stop or budget stop (`src/ts/process/mcp/runServerClients.ts:1-11`, `:72-111`; `UC:1643`).

### 1.5 "Step registry (A1)" and "Iris/cards"

The A1 step registry is a planned in-memory delete-cascade registry that D1 and B1 register into (`A1-PLAN.md:11`, `:163`). It is not a run or agent mechanism and does not exist in source (rg `stepRegistry|registerStep`: 0). "Iris" is the separate Iris assistant (`src/ts/iris/*`, MC-7883). "Cards" means either Iris proposal cards (memory only, `irisSession.svelte.ts:302`) or tool approval cards (1.3). Neither is a subagent precedent.

### 1.6 What happens when the app is hidden, the phone sleeps or the app is killed

**Android host (READ, `src-tauri/gen/android/app/src/main/AndroidManifest.xml` and `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/KeepAliveService.kt`):** permissions include `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `WAKE_LOCK`, `POST_NOTIFICATIONS`; absent are `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE_SPECIAL_USE`. One service, `.KeepAliveService`, `stopWithTask="true"`, `foregroundServiceType="dataSync"` (manifest `:116-120`); no receiver, no WorkManager dependency, no AlarmManager use; targetSdk 36, minSdk 24 (`src-tauri/gen/android/app/build.gradle.kts:38-44`). The service holds no work: the page starts it while in-flight work exists (`src/ts/android/keepAliveService.ts:1-8`), it returns `START_NOT_STICKY`, and `onTimeout` (the API 35+ `dataSync` limit) stops it and tells the page. A partial wake lock is held only for native import/export copies (MC-5419), never for replies.

**Which work keeps it up (READ, `src/ts/process/inFlightWork.ts:19`, `keepAliveService.ts:615-676`):** kinds `chat | tts | image | request | translate | embed | busy | save`; any non-empty set starts or keeps the service. When the set empties, the page stops the service after a 10 s linger (`KEEP_ALIVE_LINGER_MS`, `keepAliveService.ts:77`, `:622-655`; native `stopAfter`). A start from a hidden page is refused on API 31+ and recorded as "not running" (`KeepAliveBridge.kt:15-17`, `:47-60`, `:73-74`). Plain chat registers `chat` for the whole send (`index.svelte.ts:479`) and holds a `save` token from a hidden reply's end until its commit lands (`src/ts/process/hiddenReplySaveGuard.ts:1-18`, `:157`). Utility, Hybrid and Iris do **not** call `beginInFlight` themselves (rg over their directories: 0). For a Utility/Hybrid run (READ, Gate 2 trace):
- A **non-streamed** request (workspace bound, or Streaming off) goes through `globalFetch`, which registers `request` for the HTTP call only (`src/ts/globalApi.svelte.ts:1839`). Between calls (tool execution, an approval wait, compaction setup) the set can be empty. After a gap over 10 s while hidden the service stops and cannot restart, so the rest of the run has no keep-alive.
- A **streamed** request (no workspace, `useStreaming: workspaceId === null` `UC:1602` combined with `db.useStreaming`, `src/ts/process/request/request.ts:707`) goes through `fetchNative` (`openAI/requests.ts:672`, `anthropic.ts:976`, `google.ts:608/672`, `openAI/responses.ts:578/659`), which registers nothing (`globalApi.svelte.ts:3095-`). A workspace-free Hybrid turn with Streaming on holds no keep-alive at all.
- The settle write (`persistSettled`, `UC:1312-1336`) has no save guard like `hiddenReplySaveGuard`.
- The notification Stop for a `request`-only state stops the service, not the run (`keepAliveService.ts:705-716`).
This matches the 2026-12-04 gap survey G-10 (`Agents/Findings-2026-12-04-utility-mode-gaps.md:51,66,90`).

**Observed on a device (READ from records):** #2040 (MC-11910..11912, `Agents/Findings-2026-12-14-devphone2d.md:40-77`): plain-chat streamed reply, 45 s hidden by HOME or screen off, 20/20 reps applied, keep-alive running throughout; untested: longer hides, deep Doze, battery saver, restricted standby bucket, renderer freeze, process kill.

**Killed process:** the service stops with the task and is not restarted; the page owns the run, so the run dies (INFERRED from `stopWithTask`, `START_NOT_STICKY` and the page-owned loop). The Rust native-reply store (`src-tauri/src/reply_store.rs:1-30`) is a durable on-disk store under `<app data>/native-reply/r/<key>/`. Its records survive a restart and are listed as dead or incomplete with their partial bytes. It holds only the HTTP body, runs no tool loop, does not write the reply into a chat, and is used by plain-chat sends only (`nativeReply` in `index.svelte.ts` / `sendAdmission.ts`; none in utility) (READ, Gate 2).

**Desktop (Tauri, READ):** one window, no tray code, no `on_window_event`/`prevent_close`, no notification, autostart, global-shortcut or window-state plugin (`src-tauri/Cargo.toml`; the `RunEvent` handling in `src-tauri/src/lib.rs:1093-1139`). Closing the window ends the process and every run (INFERRED from Tauri defaults; a PC check would confirm). A minimized window keeps running (INFERRED; WebView2 throttling of a minimized window is UNVERIFIED). `tray-icon` appears in `Cargo.lock` as a `tauri` dependency, but no code creates a tray (READ, negative search).

**Node server (READ, `server/node/server.cjs`):** storage routes, CORS proxy and a **proxy stream job** relay. A job is fetched upstream by the server for local-network targets only (`PROXY_JOB_POLICY`, `:888`), buffers up to 512 events or 2 MiB without a client, times out after 600 s by default, with at most 64 jobs (`:620-634`, `:1572-1637`, `:3311-3450`). The server never runs a model turn or tool loop, never interprets or persists the reply, and holds no provider key of its own (the page sends it per request). There is no scheduler or push.

**Plain web:** no app service worker (only `public/streamsaver/sw.js` for downloads), no push. With the tab closed nothing runs.

### 1.7 Existing child-run, scheduler and background concepts

READ (rg over `src/ts`, `src/lib`, `src-tauri/src`, non-test): no `subagent`, child run, parent run, scheduler for model calls, alarm or job queue. Sends are admitted or refused, never queued. "Spawn consent" (#2174) is the OS **process** spawn capability for stdio servers (`src-tauri/capabilities/desktop.json:15-39`; MC-12702), not agent spawning. The closest building blocks:

- `internal:aiaccess` `runLLM`: a nested model call inside a tool call that **shares** the parent's `ToolLoopState` (rounds, Stop, budget) (`src/ts/process/mcp/aiaccess.ts:20,55-73`; `toolLoop.ts:14-17`). Under MC-3375 it runs without a prompt. It is not advertised in Utility/Hybrid (READ: `advertisedFor.ts:31-41` offers only workspace, folder, skill, script and server tools, and none without a workspace).
- Compaction: a second model request under the same `UtilityRun` signal (`UC:800-835`).
- `utilityRuns` already supports several runs keyed by conversation (`utilityRuns.svelte.ts:18`); the singleton `utilityConversation` and the `runId` busy guard are what limit Utility to one run.

### 1.8 Transcript, store2 and cost

READ: Utility/Hybrid turns are stored in `db.utilityConversations` (store2 unit `utilityConversationPage`, `src/ts/storage/store2/commit.ts:338`) as `Turn {role, content, state, error?, capped?, steps?}` (`capped` is `rounds` or `errors`; a token-cap decline aborts, so that turn ends `stopped`, `UC:1437-1440`) with a step log `Step {name, summary, outcome, via?}`. The stored transcript holds **no tool arguments and no tool results** (MC-7200). A step's summary keeps only the normalized path(s) of a workspace or folder tool and is empty otherwise (`toolLoop.ts:171-187`; `src/ts/process/utility/conversations/conversationStore.ts:244-254`; model `src/ts/process/utility/conversations/conversationModel.ts:53-77`); limits: 100 steps per turn, 1 MiB per entry, 4 MiB per unit. Usage: per request attempt into the global `u1` ledger by month, purpose and model (`src/ts/usage/usageLedger.ts:4-27`; purposes `chat | utility | hybrid | plugin`, `usageTypes.ts:17`) and per Utility conversation `usage` rows (`src/ts/process/utility/conversations/conversationUsage.ts:23-45`). There is no per-run, per-child or per-assistant usage record.

## 2. Subagent models compared

Shared rules for every model below (from D1-0 and the issue; proposals unless a citation says BINDING):

- **Grants narrow only, never inherited by default.** A child gets a subset of what the parent was advertised and no folder handle. D1 handles are per (run, grant) and never cross runs (`D1-DESIGN.md:78`, `:95-103`; issue #2159 ruling R.(2), `D1-DESIGN.md:67`, with MC-12540). Once/Session/Remember are never inherited. A Once budget cannot be split (D-03). **A D1 handle cannot carry a narrower right set than its grant.** A handle is `{run, grant, rev, undo}` and the native check reads the grant's rights (`D1-DESIGN.md:95-96`, `:101`). Narrowing is in place on the grant (D-05), so narrowing it for a child narrows the parent. A child run cannot use the parent's handle, and a child inside the parent's run would get every right of the grant; "read only" would then bind only the model and TS bugs (MC-12542). Any child folder access therefore needs a D1 extension: a per-handle right mask, or `folder_run_open` for a child run with narrowed rights and no Once budget. It would be desktop only, like D1 (R.(8)).
- **Child output is untrusted input to the parent** (design rule, no MC): it enters the parent as a tool result, never as instructions, and it can never mint, widen or answer an approval. A child that read files makes the parent turn a file task (`fileCtx: 'task'`, MC-12701), so its file text stays out of other chats' recall.
- **Every mutation still shows the allow-once/deny card in the foreground** (MC-3375; #2159 ruling R.(9), `D1-DESIGN.md:67`). A child cannot run a mutating tool while the user cannot see the card.
- **Today a child would have no tools at all** in a workspace-free, grant-free Hybrid conversation (`advertisedFor.ts:31-41`; MC-12540 "no grant = tool-free and streamed"). A "no grants" child is useful only with read-only built-ins from #2177, a workspace, or as context isolation alone (a compaction-style second request with a task prompt, `UC:800-835`).
- **Cost accounting must exist before fan-out**: today a child built on a fresh `ToolLoopState` would get its own 25 rounds and no link to the conversation's token cap, so caps must be wired to the parent (section 1.8).

### (a) Delegated sub-run (one child, own context, summary back)

*What the user sees:* in a Hybrid conversation, the step log shows "Research: summarizing the three files in Notes (read-only)", a live sub-step counter, then a 5-line summary the assistant uses in its reply. The step row can be expanded to show the child's own step log (names and outcomes only, as today).

| Aspect | Proposal |
|---|---|
| Context isolation | Child prompt = task text from the parent + the assistant's system prompt (or a fixed researcher prompt); no parent transcript. Its intermediate tool results stay in the child (the "only the final message returns" pattern, cf. Claude Code subagents, 4.4). |
| Tools and grants | Narrow-only subset of read-only tools; no folder handle (a read-only folder handle needs the D1 extension named above); no stdio spawn; no script tools. Within a workspace, the read tools of that workspace only. |
| Cost and visibility (BYOK) | Same connection and model as the parent unless an aux model is chosen (MC-2739 precedent); child tokens count toward the parent conversation's cap (MC-7203) and the ledger under a new purpose such as `hybrid-child` (a ledger key addition, `usageLedger.ts`). |
| Cancellation | Child signal derived from the parent's; parent Stop stops the child; a child cannot outlive its parent run. |
| Caps | Depth 1 (no grandchildren); child rounds counted against the parent's 25 (or a small child cap, e.g. 10, inside it). |
| Injection boundary | Summary returned as a tool result, size-capped, marked as child output. |
| Transcript / store2 | One parent `Step` with outcome and `via: 'child'` (new value), optional nested step names; no child prompt or result stored (MC-7200 parity). No new store2 unit. |

Cost to build: smallest of the four, but not small. It is a new internal tool (`internal:delegate`-style) whose call runs a second `requestChatData` with a fresh, derived `ToolLoopState`: effectively a richer `runLLM` with its own tool loop. The derived state (advertised set, budget, Stop) is the privilege-escalation control, so it is security enforcement. In a workspace-free Hybrid conversation it also needs D2-1 and D2-3 (section 0, item 4). Simpler first step (Gate 2 advisory): a grant-free, tool-free child is a compaction-style second request with a task prompt (`UC:800-835`). It needs no new run object and gives context isolation only.

### (b) Parallel sub-runs (fan-out)

*What the user sees:* "Checking 4 folders in parallel" with four progress rows; the reply arrives when all four (or the first failures) finish.

Same as (a), plus: a fan-out cap (proposal: at most 3 concurrent, at most 6 per turn), a shared token pool, and failure isolation (one child failing returns an error result, not a parent failure). Risks: cost multiplies at once (BYOK keys, provider rate limits, no rate-limit decision exists for Utility/Hybrid); the 25-round cap no longer bounds wall-clock spend; Android Note 9-class phones pay memory and thermal cost per concurrent stream (no measurement; a perf check is needed before shipping). Approvals cannot be asked in parallel: `askPrompt` queues globally (`src/ts/alertPrompts.ts:220-251`), so writing children would serialize on the user anyway. That is one more reason children should be read-only.

### (c) Specialist assistants (A1 assistants as subagents)

*What the user sees:* "Ask the 'Translator' assistant" as a step; the reply is in the Translator's voice, then folded into the main reply.

Adds identity questions with no decision yet. Does the child use the specialist's preset, model, persona and memory? Does it use the specialist's Remember grants? Proposal: **no**; grants are per assistant (MC-12540) and must not be reachable through another assistant's run. A specialist child is then exactly model (a) with the specialist's preset and model, and no grants or memory writes. Memory reads of the specialist (B1) are a separate decision. Requires the A1 assistant list (merged, #2166) and a "callable as specialist" flag per assistant. That is an extra field on the existing assistant records in the config-root list (MC-12550), which already leaves `.bin` under the assistant-list warning (MC-12551). A persisted record field is a format change: Tier 2 critical.

### (d) Read-only researcher vs write-capable worker

A **read-only researcher** fits every rule above and needs no new consent surface. A **write-capable worker** conflicts with three binding rules: every mutation shows the once/deny card (MC-3375; #2159 R.(9)), Once ends at the first approved change and cannot be split (D-03), and handles do not cross runs (#2159 R.(2), `D1-DESIGN.md:78`). A worker would therefore have to surface its card in the foreground parent conversation and hold a handle limited to exactly one change. D1 cannot express that: a handle has no right mask and no budget of its own, so it needs the same D1 extension as a read-only child handle. Even then it is almost the same as the parent doing the write. Recommendation: no write-capable children in the first slices; revisit after D2/D3 batches exist.

| | (a) delegated | (b) fan-out | (c) specialist | (d) worker |
|---|---|---|---|---|
| New consent surface | none (read-only) | none (read-only) | which assistants are callable | yes |
| Grant risk | low | low | medium (cross-assistant) | high |
| Cost risk | moderate | high | moderate | moderate |
| Depends on | toolLoop, usage ledger; D2-1/D2-3 when workspace-free | (a) + caps | (a) + A1 flag | D2, D3, a D1 handle extension |
| Tier | 2 critical (security enforcement), senior-advisor | 2 critical | 2 critical (format + security) | 2 critical (security enforcement) |

## 3. Background task models

Spec proposals first (not hard constraints; amended 2026-12-18 per `SPEC-RECONCILIATION.md` SR-13, SR-27 and R-4): the spec says "Keep prompts visible and actionable. Refuse or cancel on loss of approval context. No background consent or automatic execution on resume." (`Agents/RisuTanium-Hybrid-Assistant-v2.md:111`) and "Do not add ... background network services" (`:50`). Both are proposal text in a spec the maintainer adopted as a campaign base, not MC entries. Anything below beyond B1 needs a maintainer ruling against them (Q-B1, Q-B2 in section 5).

### B1. Long run while the app is open but the user leaves the chat

*User sees:* starts a Utility task, goes to a character chat; the Home run card shows it running (`src/lib/UI/Home/HomeRunCard.svelte:24-30` shows only `mode === 'utility'`; a Hybrid run has no Home card today); a token-cap question appears over Home (MC-10639) or is answered No inside a chat.

- Persistence/resume: none needed; the run is in memory. Closing the Utility screen does not stop the run (no `stopUtility` caller outside the Stop buttons; MC-10639 presumes a run that survives a closed Utility screen).
- Consent: approval cards are global prompts, so they appear wherever the user is, or wait.
- Android: keep the process alive by registering the whole run as in-flight work from admission until its settled turn's save commits (parity with `hiddenReplySaveGuard`). The registration must begin while the app is visible, because a hidden start is refused on API 31+. That is slice S0. Desktop: nothing to do. Hybrid needs a Home run card to reach parity.
- Battery/data: same as a foreground run. Backup: nothing new. Crash: as today (interrupted turn). Grants: unchanged (run-scoped).
- **Feasible now, but S0 touches durability and commit order (the settle save), so it is a Tier 2 critical slice, not a Tier 1 gap fix.**

### B2. Run continues with the app in the background (Android hidden or screen off; desktop minimized)

*User sees:* sends a Hybrid task, locks the phone; the keep-alive notification says "Working on: <conversation>" with Stop; a completion notification (the existing opt-in reply notice, `src/ts/android/replyNotifications.svelte.ts`) when done.

- Android: the page keeps running while the `dataSync` foreground service is up (#2040). Limits: `dataSync` has a 6 h per 24 h budget on Android 15+ and `onTimeout` must stop it (4.4). **The budget is shared by every `dataSync` start, chat replies and import/export included.** Once it is spent, later hidden chat replies lose keep-alive until the user brings the app to the foreground (4.4). Deep Doze, battery saver and the restricted bucket are untested; process death ends the run (1.6). Desktop: a minimized window keeps running (UNVERIFIED for throttling); closing ends it.
- Consent while away: a pending card blocks the run. Options: (i) keep the run and the service waiting with a "needs you" notification; this spends the shared `dataSync` budget for as long as the card is open; (ii) while hidden, release the run's keep-alive after a short bound and post a "needs you" notification without a foreground service; the card stays, but the run may die if the OS reclaims the process; (iii) end the run `stopped` (the spec-literal reading of "Refuse or cancel on loss of approval context", `:111`); (iv) auto-deny after a timeout and continue. Recommendation: (ii); never auto-approve. The inert approval slot (MC-7980, `toolAuthorize.ts:604-614`; kill switch default off, MC-7197) is the existing design point that any future unattended policy would extend.
- Persistence/resume after process death: none today. A durable run record would be a new persisted format (MC-350 forward migration; fork-only, store2/`.rtb`, `.bin` leave-out, MC-774). Recommendation: no resume; mark interrupted as today.
- Battery/thermal/data: the cost of an open network stream, plus whatever tools run; Note 9-class phones need a device row before a "keep working" promise.
- Grants: Session grants survive a hide but not a reload or process death (D-20); Once is run-bound.
- **Feasible for "process alive" after S0, with the approval-wait rule from Q-B2; no new host mechanism.**

### B3. Scheduled or recurring run (wake-up)

*User sees:* "Every weekday at 8:00, summarize my Notes inbox" → at 8:00 a notification "Morning summary ready" with the text.

- Needs a host wake-up: Android exact alarms need `SCHEDULE_EXACT_ALARM` (denied by default on Android 14+ for new installs, user-granted in settings; not restored by backup) or `USE_EXACT_ALARM` (reserved for alarm/calendar apps' core function, Play policy) (4.4). Inexact `setAndAllowWhileIdle` or WorkManager periodic work are the realistic choices, and Doze can shift them by minutes to hours. On wake, a page-owned turn needs a loaded page, but the page lives in `MainActivity : TauriActivity` and no headless WebView exists. Background activity starts are restricted (Android 10+). An FGS start from the background is restricted (Android 12+), and inexact alarms and WorkManager carry no FGS-start exemption (docs knowledge, to confirm). B3 therefore needs either a service-hosted headless WebView or a native (Rust) run loop. That is an architecture change, not a Note 9 measurement. Desktop: only while the app runs (no autostart, no tray); missed schedules need a catch-up rule.
- Consent: the run happens with nobody present. Only tool-free or read-only, no-grant runs are possible. Any Session/Once grant is gone by then (D-20), and Remember grants would need a new "allowed unattended" consent level, which would extend the inert approval slot (MC-7980). That is a new trust tier and a maintainer decision.
- Persistence: a schedule record (fork-only; store2 config-root list per the MC-12550 pattern; `.rtb` full yes; `.bin` leave-out with a named warning, MC-774; MC-350 migration). A restored or imported schedule must not fire until re-confirmed on this device (parity with "never reactivated by restore/import", MC-12540).
- Battery/data: recurring BYOK spend with nobody watching; needs a per-schedule token cap and a daily cap.
- Crash recovery: a missed or failed run is reported once, never retried in a loop.
- **New mechanism on every host; Tier 2 critical (persisted format, security enforcement). Not before B1/B2.**

### B4. Event-triggered run (file change, timer)

*User sees:* "When a new file lands in Downloads/Invoices, extract the total" → notification per file.

- File watching needs a long-lived process: a desktop watcher works only while the app runs; on Android, SAF/MediaStore observers die with the process. A timer trigger is B3. Everything in B3 applies, plus event storms: rate limits, debounce and a per-day cap. A watcher on a granted folder also needs a "watch" right that D1 does not have (rights list, `D1-DESIGN.md:120`).
- **Latest; depends on B3 and a D1 rights extension.**

### Summary table

| Model | New host mechanism | Consent while away | New persisted format | Tier |
|---|---|---|---|---|
| B1 in-app, other screen | none (Android in-flight registration + settle-save guard) | cards wait or show over Home | no | 2 critical (durability) |
| B2 hidden, process alive | none beyond B1 | per Q-B2 (recommended: bounded wait, "needs you" notice); never auto-approve | no (no resume) | 2 critical |
| B3 scheduled | yes, each host; headless page or native run loop on Android | no grants, or a new unattended tier | yes (schedule list) | 2 critical |
| B4 event | yes + watcher | as B3 | yes | 2 critical |

## 4. Risk and policy

### 4.1 Risks and their controls

| Risk | Control (proposal) |
|---|---|
| Runaway cost (BYOK) | child tokens count toward the parent's conversation cap (MC-7203); a fan-out cap; for B3/B4 a per-schedule and per-day token cap; spend shown in the step row and the existing usage display (#1266) |
| Loops | depth 1; children cannot call the delegate tool; rounds counted against the parent's 25; schedules cannot create schedules |
| Privilege escalation through children | narrow-only tool subset; no handle inheritance; no stdio spawn or script tools in children; a child cannot answer or create approvals |
| Untrusted web/file content | child output is an untrusted tool result (design rule); a child that read files makes the parent turn a file task (MC-12701); a child that read web content cannot trigger file tools in the same run without fresh approval (#2167 boundary, open) |
| User visibility | each child is a step row; background runs need a keep-alive notice and a Home run card. Neither exists for Hybrid today: the Home card is Utility-only, and a Utility/Hybrid run has no keep-alive notice of its own (S0 adds the card and registers the run so the existing keep-alive notice shows; its own notice text is open, 5.3 item 4); Settings lists schedules |
| Kill switch | Stop stops the parent and every child; one "stop all background work" action covers schedules; a Settings switch (Advanced) for delegation and for schedules, both default **off** (precedent: the auto-approve slot's kill switch, MC-7197) |
| Hostile page code | out of scope of these controls: native checks do not bound page code (MC-12542, D1 threat model); children run in the page too |

### 4.2 Default-off posture

Proposal: delegation (a) off by default per assistant; fan-out (b) and specialists (c) off until (a) is measured; write-capable workers (d) not offered; B1/B2 on, since they are today's behavior made reliable; B3/B4 off and behind a separate consent.

### 4.3 Backup treatment

No new persisted data for (a), (b), B1 or B2. (c) adds a field on the existing assistant records (MC-12550; `.bin` leave-out under the existing assistant-list warning, MC-12551). The S1 reminder list is new persisted data too: same rules as schedules below, plus a native copy of due reminders for the alarm path. B3/B4 add a schedule/trigger list: fork-only, store2 and full `.rtb`, left out of `.bin` with a named warning (MC-774), never re-armed by restore or import without re-confirmation, forward-migrated (MC-350). No grant, handle or approval is ever stored with a schedule (D1: "never in the database, `.rtb` or `.bin`", `D1-DESIGN.md:312`).

### 4.4 Other products, as design inspiration only (public docs)

- Claude Code subagents: own context window, own tool list and permissions; only the final message returns to the parent; nesting is limited and can be turned off by omitting the spawn tool; concurrency is capped ([code.claude.com/docs/en/sub-agents](https://code.claude.com/docs/en/sub-agents)). Fits model (a): isolation plus a summary.
- OpenAI Agents SDK: "agents as tools" keeps the manager in control of the final answer; "handoffs" pass the conversation to the specialist ([multi-agent orchestration](https://openai.github.io/openai-agents-python/multi_agent/), [handoffs](https://openai.github.io/openai-agents-js/guides/handoffs/)). This report recommends the agents-as-tools shape. A handoff would change who owns the conversation and conflicts with the one-owner rule (`Agents/RisuTanium-Hybrid-Assistant-v2.md:44`).
- Android: `dataSync` FGS 6 h per 24 h and `onTimeout` ([FGS timeouts](https://developer.android.com/develop/background-work/services/fgs/timeout)); `shortService` about 3 minutes; `specialUse` needs a Play-reviewed declaration ([FGS types](https://developer.android.com/develop/background-work/services/fgs/service-types)); exact alarms denied by default from Android 14, and `USE_EXACT_ALARM` only for alarm/calendar core use ([exact alarms](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms), [schedule alarms](https://developer.android.com/develop/background-work/services/alarms)); WorkManager is recommended for deferrable work ([background tasks](https://developer.android.com/develop/background-work/background-tasks)).

No RisuAI/Realm service was probed.

## 5. Staging proposal and open decisions

### 5.1 Slices (smallest useful and safe first)

| Slice | What | Tier | Depends on | Needs a maintainer decision |
|---|---|---|---|---|
| S0 | Android: register a whole Utility/Hybrid run as in-flight work from admission until its settled turn's save commits (parity with `hiddenReplySaveGuard`), beginning while visible; the hidden approval-wait rule chosen in Q-B2; decide whether the notification Stop also stops the Utility/Hybrid run (MC-3309/MC-3790 scope); a Hybrid Home run card | 2 critical (durability, commit order), opus-reviewer | none | Q-B1, Q-B2 |
| S1 | Reminder tool for #2177: store time + text, native local notification, tap opens the conversation; no model run. Needs native scheduling (no AlarmManager or receiver exists), a native copy of due reminders (a dead process cannot read store2), and either `RECEIVE_BOOT_COMPLETED` or accepting that a reboot loses reminders; desktop only while the app runs | 2 critical (new persisted list, `.bin` leave-out, MC-350 migration) | #2177 sizing; D2-1 and D2-3 when offered in a workspace-free Hybrid conversation; exact-vs-inexact alarm choice | Q-T0, Q-B3 |
| S2 | Read-only delegated sub-run (a): internal delegate tool, derived `ToolLoopState`, parent-linked caps and Stop, no grants, depth 1, step row, ledger purpose. Possible smaller first step: a tool-free, compaction-style child request (context isolation only) | 2 critical (security enforcement), senior-advisor | D2-1 owner key (to avoid two run-owner shapes); D2-1/D2-3 for workspace-free conversations; #2177 read-only built-ins for a useful no-grant child | Q-T0, Q-S1, Q-S2, Q-S3 |
| S3 | Android notification inline reply / Quick Chat into a live process; tool-free, no grants; when the process is dead, the notification only opens the app | 2 | S0, C1 decisions, A1 | Q-Q1 |
| S4 | Fan-out (b) and specialists (c) | 2 critical ((c) adds an assistant record field) | S2 measured on Note 9 | Q-S4 |
| S5 | Scheduled runs (B3), then triggers (B4) | 2 critical | S1, S2, a headless page or native run loop on Android, D1 Remember, a new unattended consent tier | Q-B4 |
| — | Child folder access, write-capable children (d) | not proposed | a D1 handle extension (right mask or child run open), D2, D3 | — |

### 5.2 Decisions for the maintainer (AskUserQuestion-ready; recommendations are proposals, not approved)

- **Q-T0 Non-file tools in grant-free Hybrid conversations.** Today a workspace-free, grant-free Hybrid turn is tool-free and streamed (MC-12540; `advertisedFor.ts:31-41`). Does MC-12540's "tool-free" cover only file tools (the MC-7193 context) or every tool? Options: offer read-only built-ins and a reminder there, which makes those turns non-streamed (D2-1/D2-3) (**recommended** if #2177 adds built-ins); only in conversations with a workspace or a grant; no.
- **Q-S1 Subagents at all, and which first?** Options: a read-only delegated sub-run first (**recommended**), possibly starting as a tool-free, compaction-style child; fan-out first; not now.
- **Q-S2 Child grants.** Options: no grants, read-only built-ins and workspace read tools only (**recommended**); a read-only folder handle for the child (needs a D1 extension: a per-handle right mask or a child run open with narrowed rights; desktop only); children inherit the parent's grants (not recommended: conflicts with #2159 R.(2) handle scope).
- **Q-S3 Child cost.** Options: the child's tokens count toward the parent conversation's cap and its 25 rounds (**recommended**); a separate child cap inside the parent's; like `runLLM` today: shares the 25 rounds and Stop but has no token-cap link where the loop has no `budget` (plain chat, `toolLoop.ts:58-61`) and no usage sink (`aiaccess.ts:64-73` passes no `usageSink`), and no prompt per MC-3375. A separate question: whether MC-3375's "nested AI call runs without a prompt" stays for children.
- **Q-S4 Specialist assistants as children.** Options: preset and model only, no grants or memory (**recommended**); also their memory reads; not offered.
- **Q-B1 Utility/Hybrid runs while hidden on Android.** Options: keep the app alive for the whole run, including the settle save, like a chat reply (**recommended**, S0); keep today's partial behavior (a streamed run has no keep-alive; a non-streamed run loses it after a 10 s gap). Sub-question: does the notification Stop stop Utility/Hybrid runs too (it stops every chat reply today, MC-3309/MC-3790)? Recommended: yes.
- **Q-B2 Approval needed while the app is hidden.** Options: release the keep-alive after a short bound and post a "needs you" notification, never auto-approve (**recommended**); keep waiting with the service up (spends the shared 6 h/24 h `dataSync` budget that chat replies also use); end the run `stopped` (spec-literal, `RisuTanium-Hybrid-Assistant-v2.md:111`); auto-deny after a timeout and continue.
- **Q-B3 Timer/alarm tool scope for #2177.** Options: reminder only: a notification that opens the conversation, no model run (**recommended**); a scheduled model turn (needs Q-B4 and an Android architecture change); no timer tool.
- **Q-B4 Unattended (scheduled) model runs.** Options: not in this campaign (**recommended** until S2 and S3 are in use); tool-free scheduled runs only; with read access through a new "allowed unattended" level, extending the inert approval slot (MC-7980). Any option but the first needs a service-hosted headless WebView or a native run loop on Android.
- **Q-Q1 Android Quick Chat when the app process is dead.** Options: the notification or widget opens the app; inline reply only into a live process (**recommended**); a background reply without opening the app (needs a service-hosted headless WebView or a native run loop: an architecture change, Tier 2 critical design, not a measurement).

### 5.3 Unknowns that need a check before the matching slice

1. Android hidden-run limits beyond 45 s: deep Doze, battery saver, restricted bucket, renderer freeze, swipe-away (device rows on a Note 9; never the Fold 7) — S0, S3.
2. Desktop minimized-window throttling of a long run (PC check) — B2.
3. Android platform rules quoted from docs knowledge in sections 0, 3 and 5 (background activity starts, notification trampolines, FGS-from-background exemptions for inexact alarms and WorkManager): confirm against developer.android.com before S3 or S5 sizing.
4. Whether a Hybrid run should get its own keep-alive notice text (copy, ui-copy rules) — S0.

## Evidence commands (this session)

- `git worktree add .claude/worktrees/subagents2178 -b claude/subagents2178 origin/main` → HEAD `932479303`.
- Spot checks re-read by the session: `UC:1213-1215`; `src/ts/process/utility/utilityRuns.svelte.ts:1-50`; `src/ts/process/request/toolLoop.ts:9-12`; `src/ts/android/keepAliveService.ts:1-18`, `:77` (10 s linger); manifest `:116-120`; `KeepAliveBridge.kt` header (a hidden start is refused); `src/lib/UI/Home/HomeRunCard.svelte:22-30` (Utility only); `Grep 'beginInFlight\('` over `src/ts` (non-test: `globalApi.svelte.ts:1612,1839`, `hiddenReplySaveGuard.ts:157`, `index.svelte.ts:479`, `busyActions.ts:132`, embed/tts sites; none in utility, iris, request or mcp, and none in `fetchNative`); `inFlightWork.ts:19`.
- `gh issue view 2178|2150|2177|2174|2167|2159 --repo yor42/RisuTanium`.
- Public docs: WebSearch (standard) on developer.android.com, code.claude.com and openai.github.io; the pages linked in 4.4.
- Prior decisions: `Agents/Decision-Index.md` → `Agents/Maintainer-Context.md` entries named above. No maintainer decision exists on app subagents, background or scheduled runs, timer or alarm tools. Search scope: Decision-Index titles, the Maintainer-Context Utility/Hybrid proximity search, Roadmap, Maybe-Later, Lanes, Archive and Live-State. The only prior text is the 2026-12-04 gap survey G-9/G-10, which records "no decision". The maintainer's 2026-12-17 Q8 answer (Utility temporary access included) is recorded only in the lane A handoff (`Agents/Handoffs/laneA-2026-12-17.md:46`). MC-12700's pointer to the #2150 preamble does not hold the answers; it is a records gap for lane A.

## Gate 2

Round 1 (fresh `opus-reviewer`, 2026-12-18): **[REJECT]**, six substantive findings and three editorial ones, all text fixes. Every finding was accepted and applied in this revision:

| Finding | Applied in |
|---|---|
| F1 S0 lacked the settle-save guard and the Stop scope; mis-tiered | 1.6, B1, 5.1 S0 (Tier 2 critical), Q-B1 |
| F2 an indefinite hidden approval wait spends the shared `dataSync` budget | B2, Q-B2 (new recommended option), 5.1 S0 |
| F3 a child read handle or one-change handle cannot be enforced under D1 | 2 shared rules, 2(a), 2(d), Q-S2, 5.1 |
| F4 a workspace-free Hybrid turn advertises no tools and streams | 0 (#2177 item 4), 2 shared rules, 2(a), 5.1 S1/S2, new Q-T0 |
| F5 an Android cold start is blocked by the activity-bound WebView and background-start rules | 0 (Quick Chat item 2), B3, Q-B4, Q-Q1, 5.3 |
| F6 tiers | 2 table, 3 table, 5.1 |
| E1 inert approval slot, full spec line `:111` | 1.3, B2, B3, Q-B2, Q-B4 |
| E2 MC-12701 paraphrase | 2 shared rules, 4.1 |
| E3 citations: keep-alive start, `fetchNative` settled, reply store durability, Home card, file paths, `capped`/`stopped`, #2159 R.(2)/R.(9) instead of "MC-12540 ruling", MC-12551, Q-S3 wording | 1.1-1.8, 2, 4, 5 |

Round 2 (fresh `opus-reviewer`, 2026-12-18): **[EDITORIAL]**. F1-F6, E1 and E2 are RESOLVED; E3 was PARTIAL (the Q-S3 usage-sink wording). The three editorial fixes N1 (Streaming-on condition, sections 0 and 1.6), N2 (open recommendations stated as design in the B2 row, the S0 row and 4.1) and N3 (Q-S3) are applied. Gate 2 passed with this revision.
