# #2282 SIZING: run/execution boundary, bounded extraction (A) vs incremental host-neutral seams (B)

Design only (Tier 2, MC-2746). Evidence packet for Gate 1 and REPORT.md. Base: `claude/xcomp` at origin/main 24e49c2d1. Nothing in the repository was executed against or edited to produce it.

Contents:
- Part 1: source sizing (native `investigator`, read-only). Scanner and outputs were scratch files under `%TEMP%\risu-b715\xcomp\` and are not committed; the commands are listed at the end of Part 1.
- Part 2: scratch Vitest diagnostic experiment (native `test-warrior`), outside the repository tree, importing the worktree read-only and resolving packages from the main checkout's `node_modules`. Node/jsdom only: it makes no native or Android claim.

Authority used: issue #2282; MC-697, MC-777 (rewrite option in the gate loop); MC-13146 item 1 (a headless-page spike is evidence only); MC-13281 (E1 is final for tool-free Android scheduled runs); MC-13414 (Option S, `Agents/stages/2194/PLAN.md` section 9); MC-13207 (schedule records never carry a grant, handle or approval). MC-13541 and MC-13542 are not in the repository at 24e49c2d1 (0 matches under `Agents/`); their wording comes from the session brief: MC-13541, a tool-bearing unattended run that needs an approval parks, sends a needs-you notice and waits, which needs a durable paused state, built when tool-bearing runs exist; MC-13542, the E1 due copy carries the Keystore-wrapped key envelope and native code unwraps it at send. The independent background-execution review (appendix C) is advisory input only.

---

# Part 1: source sizing

# #2282 sizing: run boundary of a Hybrid utility run (A: ports vs B: incremental seams)

## Summary (read this first)

Scope: checkout C:\Projects\RisuAI\.claude\worktrees\xcomp at 24e49c2d1 (`git log -1`, clean tree: `git status --short` printed nothing). Static source reading plus one scanner; nothing was executed against the app; nothing in the repository was edited.

Refuted or corrected premises:
1. **The tool loop is not in toolLoop.ts.** `toolLoop.ts` (22.6 KB) is a state container plus gate functions (`beginToolRound`, `toolBlockGate`, `budgetGate`, `dispatchGateOf`). The loop itself, the recursive "call provider, see tool_calls, run tools, call provider again" cycle, lives inside the four provider adapters: 7 `beginToolRound` call sites in 4 files (`anthropic.ts:1155`, `google.ts:808,1048`, `openAI/requests.ts:809,1084`, `openAI/responses.ts:458,546`) and 6 `callTool` sites (`anthropic.ts:1188`, `google.ts:856,1105`, `requests.ts:846,1142`, `responses.ts:384`). Consequence: a "run-parameterized engine" that extracts utilityConversation orchestration does not own the loop. A pause or resume mid-loop needs the adapters' in-flight `messages` array, which lives in their closures.
2. **"Six ports" are not six clean cuts.** Two (credential lease, transport) are reachable only through provider code or through the `globalApi.svelte.ts` hub; notify and state leak into providers too (section 4).
3. **592 is confirmed in substance, with caveats** (section 3): 607 at this commit by value-static imports, 825 with dynamic, 922 with type-only edges. A static import closure counts what could load, not what a run executes.
4. **Schedules on main are only a foundation**: `SCHEDULE_ACTIONS` is an empty frozen table (`schedules/scheduleActions.ts`), there is no runner, no outbox and no E1 sender on main (0 matches for `runScheduled|scheduledRun|ScheduleRunner|importScheduledPair|syncScheduledRuns` under src). Everything about E1/B-2 is design (PLAN.md), not code.
5. MC-13541 and MC-13542 are not in this checkout: `Grep "MC-1354\d"` under Agents found 0 headings. They are taken from the brief only. MC-13207 is present (Agents/mc/bgdir.md:81-91) and defers to D1 "Grants, claims and handles are never in the database, `.rtb` or `.bin`" (Agents/stages/hybrid-v2/D1-DESIGN.md:312).

## 1. Control flow of one Hybrid turn (file: src/ts/process/utility/utilityConversation.svelte.ts, "UC", 2355 lines)

1. UI entry `sendUtility(presetId, text)` (UC:1346) -> `runSend` (UC:1387). Refuses `busy` if `utilityConversation.runId !== null || preparing`. Creates the page keep-alive `createPageRunKeepAlive()` (UC:1356): deps wired to `beginInFlight('utility')`, `document.visibilityState`, `holdHiddenReplySave`, `notifyReply`/`cancelReplyNotification`. `finish()` in `finally` (UC:1398).
2. `runSendWith` (UC:1402-2000, about 600 lines) sets `preparing = true` and calls `prepareSend` (UC:1167-1339): refusal ladder (cannot-save UC:1175, read-only, assistant binding, empty/over-limit turn, workspace and preset still exist, model refusal, before-send workspace hook rules with `appendAudit`), then the conversation-full guard, the pre-send token-cap question (`whileAsking` -> `activePrompts().confirmCap`, UC:1275), the page-guard counts and the delete-oldest question (UC:1330). Both questions are the only waits before the request. Output: `Prepared` (copy of preset, limits, mode, memoryScope).
3. Stale check and cannot-save check in one synchronous stretch (UC:1422-1431), then `keepAlive.start()` (UC:1434).
4. Persist the user turn (the first commit): `deleteOldest`, `appendUserTurn` / `continueCapped` / `createConversation` + `appendUserTurn` / `saveUnsavedWhole` (UC:1450-1487). All are mutations in `conversationStore.ts` that assign `DBState.db.utilityConversations` (`assign`, conversationStore.ts:289-291) with copy-on-write and no await between read and assign.
5. In-memory shown turns pushed: user turn, assistant turn `state:'streaming'` (UC:1509-1514). The module-level `utilityConversation` `$state` (UC:220) is the run's session state: 62 `utilityConversation.` references inside `runSendWith`, 229 in the file.
6. Start the run: `startUtilityRun(conversationId)` (utilityRuns.svelte.ts: `liveRuns` Map, AbortController) (UC:1554).
7. Build the loop state: `newToolLoop(run.signal)` (UC:1581), then the owner wires hooks onto it: `maxRounds` (UC:1583), `onUserWait = keepAlive.wait` (UC:1584), `conversation{key,mode,label}` (UC:1587), checklist sink, delegate sink (UC:1650, only when `pure && subTasksEnabled()`), `budget` (UC:1696), `dispatchGate` (UC:1715), `workspace` (UC:1742), `maxConsecutiveErrors`, `onStep` (UC:1747).
8. Tool set fixed before any workspace text is read: `listWorkspaceScriptTools`, `listWorkspaceServerTools` (HTTP/stdio servers start per run; clients owned by the loop state), `resolveRunFolder` (folder consent + native root check, dynamic import of `folderConsent`/`folderGate`), `buildTurnScope` + `applyTurnScope(toolLoop, scope)` (UC:1580-1644).
9. Prompt assembly: `buildWorkspaceInstructions`, pinned skill, hook context, `assembleUtilityPrompt(preset, turns, instructions, summary, persona, checklistBlock, memoryBlock)` (UC:1796); size estimate and optional auto-compaction via `runCompaction` (a second provider request, UC:1820); assistant-memory `recallMemory` + `revalidate` + `renderMemoryBlock` (UC:1858-1889).
10. Provider call: `requestChatDataMain({formated, tools, toolLoop, usageSink, usageProgress, ...}, 'model', run.signal)` (UC:1897; request.ts:659 -> `requestChatDataByFormat` request.ts:680, which leases keys for reverse proxy / custom models via `leaseArgKey` (request.ts:719,726), clones `formated`, switches on `LLMFormat` to `requestOpenAI` / `requestClaude` / `requestGoogleCloudVertex` / ...). Utility's allowed formats are `UTILITY_FORMATS` = OpenAICompatible, Anthropic, GoogleCloud, VertexAIGemini (UC:478-483), so four adapter families are on this path.
11. Tool-call loop (inside the adapter): `beginToolRound(arg)` charges one round (toolLoop.ts:358) -> per call `toolBlockGate` -> `callTool(...)` = `callMCPTool` (mcp.ts:413). `callMCPTool` order: `budgetGate` (the token-cap question in-run, UC:1683) -> `authorizeToolCall` (toolAuthorize.ts) -> slot snapshot check -> `dispatchGateOf` -> `dispatchToClient` -> `reportToolStep` (-> `onStep`) -> after-tool context (mcp.ts:418-456).
12. Approval point (tool): the only in-loop approval prompt is toolAuthorize.ts:713-719: `info.toolLoop?.onUserWait?.()` then `await askToolApproval(request, {signal})` (toolApproval.ts:117) -> `alertToolApproval` / `alertConfirm` (src/ts/alert.ts:405, :512), i.e. the global alert store. Other waits reachable from a run: stdio spawn consent (`stdioApproval.ts:148` `alertConfirm`), OAuth helper consent (`mcplib.ts:755`) and code entry (`mcplib.ts:821`), folder write approval (through the same `askToolApproval` with `view.folder`).
13. Reply settle: `settleTurn(result, turn, signal)` (UC:558/1917), cap-text and `stoppedForSave` handling (UC:1919-1935), `queueHookContext('after-reply')`.
14. `finally` (UC:1952-1987): `run.end()`, `endRunServerClients` + `endAllowance` on the loop state, `run-end` hook context, `flushAudit` (dynamic import, not awaited), `clearLibraryReadMemo`, `runId = null`.
15. Result commit: outer `finally` -> `persistSettled()` (UC:1518-1542) -> `settleAssistantTurn` (conversationStore.ts:356, then `requestSaveNow()` through the `ConversationHooks` that `globalApi.svelte.ts` installs) -> `keepAlive.settled()` (takes the hidden-save hold, `hiddenReplySaveGuard.ts`).
16. Notification: only the needs-you notice, and only while the page is hidden and a user wait is open: `runKeepAlive.ts` `notifyNeedsYou` -> `notifyReply(NEEDS_YOU_KEY, ...)` (UC:1368; Android with reply notifications opted in). Desktop: `utilityWaitingNotice.ts` posts a web `Notification` per parked cap/delete question (the #2277 registry). No "reply ready" notice is sent by the utility run path itself on main (0 `notifyReply` sites in process/utility except UC:1368-1369).

#2277 registry (PLAN.md section 7.2 vs code): `utilityParkedQuestions.svelte.ts` is memory-only, no timeout, holds only `kind:'cap'|'delete'` entries, answers No on abort. **Tool approvals do not go through it**; they use the alert store (toolApproval.ts:124,135). The registry is the fallback behind `activePrompts()` (`promptsOverride ?? heldUtilityPrompts() ?? PARKING_PROMPTS`).

## 2. The six ports: touch points, existing seams, minimal cut for A

Counts are `git grep` over src/ts (and src/lib where stated), tests excluded with `':!*test*' ':!*/tests/*'`. They are matches, not call graph; they include imports and comments where stated. PowerShell helper `C` in my session printed `N matches in M files`.

| Port | Touch points today | Seam today | Minimal cut for A | Forbidden-area contact |
|---|---|---|---|---|
| **State** (DBState/getDatabase) | process/utility 111 matches / 25 files; process/mcp 52 / 14; process/request 44 / 8 (anthropic 2, google 3, requests 5, responses 11, request.ts 15, secretKey 5, shared 3). UC itself: 9 (`DBState.db` at UC:260,980,1168,1440,2077,2119,2289). Run-state is the module singleton `utilityConversation` (UC:220), not a parameter. | `conversationStore.ts` is the only writer of saved conversations; the DBState dependency is 2 functions (`currentList` :71, `assign` :289). `ConversationHooks` injects save-now and the log redactor (:36-49). `runKeepAlive.ts` is already a deps-injected module. Several readers accept `db` as an argument (`readUtilityLimits(db)`, `readToolRounds(db)`, `utilityRefusal(preset, db)`). | Pass a `RunContext` (`db` snapshot reader + run-local session object replacing `utilityConversation` inside `runSendWith`); inject `currentList/assign`. | Providers read settings through `getDatabase()` (44 matches / 8 files in request/): cannot be ported without touching providers. Roleplay `DBState` readers stay as they are. |
| **Commit / outbox** | Saved-conversation mutations from UC: 7 call matches (`appendUserTurn`, `settleAssistantTurn`, `createConversation`, `saveUnsavedWhole`, `continueCapped`, `deleteOldest`). Importers of conversationStore: 6 non-test files (UC, ConversationHistory.svelte, startupResume.ts, globalApi.svelte.ts, assistantLifecycle.ts, memorySources.ts). Audit: 15 `appendAudit*`/`flushAudit` matches / 7 files. Save/hold: 39 matches / 10 files in process (`requestSave|getSaveMarkCount|saveAndWait|holdHiddenReplySave`). **Outbox: none on main** (0 matches). | Writer module + hooks (above). `saveAndWait` exists but lives in `pluginImport/commitWait.ts` (PLAN 5.6 step 7 says B-2b must move it). | Define a `Commit` port = the 6 store mutations + `requestSaveNow` + `flushAudit`; the in-page implementation is conversationStore as is. | None forbidden, but "storage formats" are touched if the port adds a paused-run record (section 5i). |
| **Approval** | Tool approval: ONE call site, `askToolApproval` at toolAuthorize.ts:719 (callee toolApproval.ts:117, 2 files). Other alert-based asks reachable in a run: `stdioApproval.ts:148`, `mcplib.ts:755,821` (+ `mcpOAuthSignIn.ts:46` already takes `confirm` as a dep). Cap/delete: `activePrompts()` 4 sites in UC (already a port: `UtilityPrompts`, `setUtilityPrompts`, `holdUtilityPrompts`, `PARKING_PROMPTS`). `onUserWait` hook: 3 files. | Yes for cap/delete (UtilityPrompts + parking). For tool approval: only `signal` and `onUserWait` (observer, "never changes the answer", toolLoop.ts:83-87). `ToolLoopState` already carries owner-set hooks `budget`, `dispatchGate`, `onUserWait`, `onStep`: the precedent for another hook. | Add an `approve` hook on `ToolLoopState` (type in toolLoop.ts) read at toolAuthorize.ts:719; default = today's `askToolApproval`. stdio/OAuth asks need the same or stay page-only (design decision, not mine). | None: mcp/ and toolLoop.ts are not in the forbidden list. |
| **Transport** (provider request) | `globalFetch|fetchNative` call matches in request/: 31 matches / 6 files (anthropic 8, google 3, requests 5, responses 3, request.ts 11, vertexToken 1); `globalFetch` alone: 12 / 4 files. Definitions: `globalApi.svelte.ts:1841` (`globalFetch`), `:3100` (`fetchNative`) in a 3967-line hub file (also the `streamed_fetch` invoke, ~:3273-3291). | `previewBody` is an existing "build without sending" mode returning `{url, body, headers}` (e.g. requests.ts:328-336): 29 non-test matches in request/ + usageCapture 4 + index.svelte 1. Present on Anthropic (3), Google (4), openAI requests (5), responses (1), request.ts (11): a prepared-request seam already exists, but only as a preview, with credentials left as typed (`resolveRequestKey`, secretKey.ts:14-19). | Cut at `globalFetch/fetchNative` (2 definitions) not at 31 call sites: swap the function behind them per run. | Touches `globalApi.svelte.ts` (shared hub, 49 closure importers) or provider call sites. No cut exists that avoids both. |
| **Credential lease** | Request path: `leaseArgKey` 5 sites in request.ts (:719,726,1425,1432,1439), `sendArgKey/sendKeyLine/leaseRequestKey/readKeyField/currentKey` matches: anthropic 3, google 4, requests 7, responses 4, request.ts 14, secretKey.ts 10. Run-level grants (not provider credentials): `ToolLoopGrants` handles held "in memory only" (toolLoop.ts:121-137), `toolAllowance.svelte.ts` WeakMap keyed by `ToolLoopState` (:20), 10 matches. | `secretKey.ts` is one module (`leaseRequestKey` :47 reads `getDatabase()` + `resolveSecret`). `arg.keyRotation` is per-attempt. | Replace `readKeyField`/`resolveSecret` inside secretKey.ts behind a lease interface. | The 4 provider adapters call `sendArgKey/sendKeyLine` directly (18 matches in 4 files): a port keyed on `arg` avoids editing them only if secretKey.ts keeps its signatures. |
| **Notify** | UC: `notifyReply`, `cancelReplyNotification` (UC:1368-1369), `alertToast` dynamic import (UC:1631-1632). Whole src: 14 `notifyReply|cancelReplyNotification` matches / 4 files. process/mcp: 17 matches / 7 files (alertError/alertToast/etc.). **Providers: 6 `alert*` call sites in 3 files** (google.ts 2, requests.ts 3 incl. `alertToast`, responses.ts 1). | `RunKeepAliveDeps.notifyNeedsYou/cancelNeedsYou` is already injected (runKeepAlive.ts:21-30). | Hoist `alertToast` (UC:1631) into the port; keep needs-you in `createPageRunKeepAlive`. | Provider `alertError` (6 sites) cannot be ported without touching providers. They are error reporting, so an engine can leave them (they would still fire in a headless host). |

## 3. Re-measured import closures

Scanner: %TEMP%\risu-b715\xcomp\closure.mjs (mine; regex over `import ... from`, `export ... from`, side-effect imports, `import('...')`; resolves relative and `src/` alias; skips bare packages; reads `<script>` blocks of .svelte; `?raw`/`?url` assets reported unresolved). Output JSON in the same directory: out-*.json, uc-value.json. Command: `node closure.mjs <worktree> <entry> value|valuedyn|all [out.json]`.
- `value` = `import`/`export-from` without the `type` keyword, no dynamic; `valuedyn` = value + `import()`; `all` = also `import type`. Inline `{ type X }` specifiers are counted as value (so `value` over-counts slightly versus the appendix, which strips type imports; that is the opposite direction from the 607 vs 592 gap, which is explained by the appendix snapshot b832fc921 being older).

| Entry | value (files) | valuedyn | all (+type edges) |
|---|---|---|---|
| utilityConversation.svelte.ts | **607** (1 .svelte, 225 with a DOM/platform marker) | **825** (288 with a marker) | 922 (305) |
| toolLoop.ts | **18** | 25 | 901 (via `import type` from `./request`) |

- Appendix C: 592 (UC static), 829 (static+dynamic), 19 (toolLoop static) at b832fc921. **Confirmed**: same order, same shape. 607 vs 592 and 825 vs 829 differ by commit and by regex details (I count `{type X}` specifiers as value; I read `<script>` blocks; 12 asset specifiers unresolved: 10 `SKILL.md?raw`, `rpack_map.bin?url`, `cardEffects.css?raw`).
- **toolLoop.ts is a leaf by value** (18 files: lang, a few storage/android helpers). Its 901 under `all` is entirely the single `import type { RequestDataArgumentExtended, requestDataResponse } from './request'` (toolLoop.ts:8). Interpretation: the type edge, not a runtime edge, is what couples it to the world; replacing it with a local structural type would make the state container independent without any behaviour change.
- Closure by directory (value, UC): storage/store2 59, process/mcp 48, process/utility 39, process/request 26, process/memory 20, storage/presetKeep 10, plugins/apiV3 9, process/files 7, model/modelData 6, storage/store 6.
- Marker counts in the UC value closure (files containing the marker): DBState 66, `stores.svelte` import 82, `getDatabase(` 41, alert 59, svelte/store 49, runes 36, `document.` 42, `window.` 23, platform.ts 27, localStorage 22, @tauri-apps 24.
- Top fan-in modules (value closure from UC) that carry DOM/platform/store globals: `stores.svelte.ts` 82 (window, document, DBState, alert, svelte store, runes); `lang/index.ts` 77 (document); `alert.ts` 51 (platform, alert, svelte store, stores); `storage/database.svelte.ts` 47; `globalApi.svelte.ts` 37 (window, document, DBState, platform, alert, tauri); `process/memory/measureFlag.ts` 37 (localStorage); `util.ts` 35 (document, DBState, platform, tauri); `storage/tauriByteTransport.ts` 33 (document, tauri); `platform.ts` 27 (window, document, tauri); `process/memory/busyActions.ts` 18; `secretRef.ts` 16 (platform, tauri); `process/chatOrigin.ts` 15; `parser/parser.svelte.ts` 14; `request/secretKey.ts` 13; `model/modellist.ts` 12.
- Limits of this evidence: a static closure over-states what one run executes (many imports are for other code paths); it also cannot see calls through the 12+ `await import()` seams that are in the `valuedyn` count only. The marker regexes are textual (a comment-stripped scan); `alert` marks any import path ending in `/alert` or `alertPrompts`. Confidence: counts HIGH for this regex and commit; "what runs" LOW (not measured).
- Relevance to A: the appendix's cuts (DBState/platform/alert) are real hubs but they are shared with the entire app (`stores.svelte.ts` alone has 113 importers in the `valuedyn` closure). A engine that must load without them has to avoid importing `stores.svelte.ts` from every module it contains; today UC (1 import), conversationStore (1), schedules/scheduleStore.ts (1) each import it directly.

## 4. Blast radius of A (files to change without touching roleplay, UI, providers, memory algorithms, storage formats, workspace tools)

Method: counted from sections 2 and 3, not executed. Ranges, not promises.
- **New:** engine module(s) for the run-parameterized loop plus a ports interface (1-3 files).
- **Must change (allowed areas):** `utilityConversation.svelte.ts` (move 600-line `runSendWith`, 62 global refs to a run-local object), `conversationStore.ts` (2 functions), `toolLoop.ts` (add approval hook type, drop the `./request` type import), `toolAuthorize.ts` (1 site), `toolApproval.ts`, `runKeepAlive.ts` (already injected), `utilityRuns.svelte.ts`, `secretKey.ts` (if the lease port is cut there). Readers that take `db` as argument already need no change. Estimated 8-15 files in process/utility + process/mcp.
- **Tests:** 45 test files match `sendUtility` at this commit (`git grep -l sendUtility HEAD -- '*.test.ts'`); 22 match the holder/override pattern; 27 are holder-less (PLAN 7.6 had A=43 B=22 holderless=25 at 2dcc6f5a4: the set grew by 2). 25 files under process/utility/tests `vi.mock` the request module. Any change in how a run asks cap/delete questions, or in the global `utilityConversation` shape, flows through these.
- **Ports that cannot be cut without a forbidden area:**
  - **Credential lease**: 4 adapters call the lease helpers directly (anthropic 3, google 4, requests 7, responses 4). Safe only if `secretKey.ts` keeps its exported signatures and a new implementation is injected behind them.
  - **Transport**: 31 call sites in 6 files; the only non-provider cut is `globalFetch`/`fetchNative` in `globalApi.svelte.ts`.
  - **State**: providers read `getDatabase()` (44 matches / 8 files).
  - **Notify**: 6 provider `alert*` sites; can be left in place at the cost of host-dependent behaviour.
  - **Loop re-entry** (not one of the six): see section 5i. A that is "ports only" leaves the loop inside the adapters.

## 5. Blast radius of B for the near-term needs (and whether A would shrink it)

(i) **Durable paused state for a tool-bearing run parked on an approval (MC-13541 per brief).**
- Today: the wait is a JS promise on the call stack provider adapter -> `callTool` -> `callMCPTool` -> `authorizeToolCall` -> `askToolApproval` (toolAuthorize.ts:719). The run's `ToolLoopState`, `toolAllowance` (WeakMap, toolAllowance.svelte.ts:20), run server clients, folder handles ("in memory only", toolLoop.ts:116-127,134) and the adapter's `messages` array all live in memory only; process death loses all of them. Turn states are `'streaming'|'done'|'stopped'|'failed'` (UC:120); a stored last user turn with no live run reads as interrupted (`isUtilityInterrupted`, UC:704-708).
- B files (my enumeration): `toolAuthorize.ts` (park instead of await), `toolApproval.ts`, `toolLoop.ts` (type), the 4 adapter loops (7 round sites / 4 files; to resume after process death they must re-enter with a persisted `messages`+pending tool call, which touches providers), `conversationModel.ts` + `conversationStore.ts` + codec (`storage/store2/codec/conversations.ts`: a new turn/record state is a persisted-format change, critical contract, MC-350), UC `runSendWith`/`persistSettled`, `runKeepAlive.ts`, `utilityParkedQuestions.svelte.ts`/`utilityWaitingNotice.ts` (tool approvals are not in this registry), `startupResume.ts` or a new resume entry, toolAudit. About 14-20 files, including providers and a storage format.
- Would A make it smaller? Partly. The `approve` port and the `commit` port give the pause record a place to live and an answer path that is not the alert store. They do not make the loop re-entrant: that needs the adapters (INTERPRETATION). If the pause is "keep the process alive while parked" (no persistence) the extra cost is small under B (an `approve` hook plus the existing keep-alive); persistence is what drives the provider and format blast.

(ii) **E1 native send with a Keystore-wrapped key envelope (MC-13542 per brief).**
- Design (PLAN 5.1-5.6): the page prepares the request exactly as `streamed_fetch` receives it (`globalApi.svelte.ts:~3273-3291`) with the credential replaced by a placeholder; Kotlin owns `due-v1.json`, claims, a JobScheduler job; Rust runs a second `FetchRegistry` and the reply_store outbox; intake and import of the pair happen in the page. The run never enters the JS engine.
- B files: new Kotlin (job, due copy, claims, outbox reader, key unwrap via `VaultPolicy.unwrap` per plan), `streamed_fetch.rs` / `lib.rs` / `reply_store.rs` (ownership-required flag, process-wide outbox store, JNI), `globalApi.svelte.ts` (prep + bridge `syncScheduledRuns`), `secretRef.ts` (tripwire), `request/secretKey.ts` / connections key access (envelope), a new `importScheduledPair` in conversationStore, `commitWait` move, schedule state files (`scheduleState.ts`, `scheduleActions.ts` rule for the action), a prepare function over the existing `previewBody` seam. All of the new risk is native and persisted format.
- Would A make it smaller? Little (INTERPRETATION). E1 does not call the JS engine, so the engine ports (state, approval, loop) are not on its path. Two A ports help: **transport** (a page-side "build, do not send" path already exists as `previewBody`, 29+ matches in request/) and **credential lease** (placeholder substitution is a variant of `leaseRequestKey`). Neither needs the engine extraction; both are "prepared request" seams inside request/.

(iii) **Schedule records never carry a grant/handle/approval (MC-13207).**
- On main this is structurally true and cheap: schedule definitions are `ScheduleEnvelope` (id, action, targetKind, triggerKind, text) with an empty action table; arms are in `consent/schedule-state.json` with `clearScheduleArmsForRestore` and a `ToolGrantsClear` import type (scheduleState.ts:1-2); grants live under `consent/workspace-tool-grants.json` (toolGrants.ts:16) and run allowances/folder handles are in memory only. `git grep -i "grant|handle|approval"` over src/ts/process/utility/schedules (non-test) found only the restore-clear plumbing.
- B files: a record schema guard in `scheduleStore.ts`/`scheduleActions.ts` (reject members named grant/handle/approval, plus the unknown-member keep rule), the `.bin`/`.rtb` exporters that already exclude schedules (tests `settingsExcludesSchedules.test.ts`, `binExportSchedules.svelte.test.ts` exist), and a test. Roughly 3-5 files. When a later E2/tool run needs authorization, it needs its own design (MC-13207 "designed separately"); that is the point where B and A diverge.
- Would A make it smaller? No (INTERPRETATION): this is a record-shape rule, independent of how the run executes.

## 6. Facts I could not establish

1. **Runtime reachability**: which of the 607/825 closure files actually execute during one Hybrid turn. Observation needed: run one Hybrid turn in vitest with a module-load tracer (or a Vite build graph from `sendUtility`) and list the evaluated modules.
2. **MC-13541, MC-13542**: not found in the repository (0 hits). Their wording is taken from the brief only; the design obligations in 5(i)/(ii) are inferred from the brief's summary.
3. **Whether a persisted pause is a store2 format change**: depends on where a paused-run record would live (a `consent/`-style device-local key versus conversation turns); not decided in any file I read.
4. **Stdio/OAuth asks during a run**: static reachability (workspace servers started in `listWorkspaceServerTools`, `admitStdio` in mcp.ts import) is INFERRED; I did not trace `stdioApproval.ts:148` from a Hybrid run end to end.
5. **`requestOpenAIResponseAPI` reachability from Utility**: `UTILITY_FORMATS` lists OpenAICompatible only, but `requestOpenAI` re-exports `requestOpenAIResponseAPI` (requests.ts:33) and `requestChatDataByFormat` can pick it for other `LLMFormat` values; I counted `responses.ts` in the adapter set (it has tool-loop code) but did not check that a Utility turn can reach it.
6. **Android/Kotlin and Rust side**: I did not read `streamed_fetch.rs`, `reply_store.rs`, Kotlin sources; every statement about them here quotes PLAN.md and is unverified by me.
7. **Whether the 12 alert/notify sites in providers could fire headless**: not run.

## Commands run (all read-only; cwd = the xcomp worktree unless noted)

- `git rev-parse HEAD`, `git log --oneline -3`, `git status --short`
- `git grep -c/-l/-n -E <pattern> -- <paths> ':!*test*' ':!*/tests/*'` for: `beginToolRound|toolBlockGate|budgetGate\(|dispatchGateOf\(|onUserWait`; `globalFetch|fetchNative|streamedFetch|nativeFetch|fetch`; `leaseArgKey|sendArgKey|sendKeyLine|leaseRequestKey|readKeyField|currentKey\(`; `askToolApproval\(`; `alertToolApproval|alertConfirm`; `notifyReply|cancelReplyNotification`; `DBState|getDatabase\(` per directory; `previewBody`; conversationStore importers; `callMCPTool\(`; `newToolLoop\(`; `sendUtility` (+holder pattern) at HEAD over `*.test.ts`.
- `node <TEMP>\xcomp\closure.mjs C:\Projects\RisuAI\.claude\worktrees\xcomp <entry> value|valuedyn|all <out.json>` for both entries (6 runs).
- Reads: UC 70-120, 1160-2020; conversationStore 1-90, 286-390; toolLoop 20-145, 284-443; mcp.ts 370-520; toolAuthorize 640-770; toolApproval 96-136; request.ts 655-785; secretKey.ts 1-120; runKeepAlive.ts 1-60; utilityRuns/utilityParkedQuestions/utilityPromptHost/utilityWaitingNotice; PLAN.md 192-411, 468-636; Agents/mc/bgdir.md 81-91; D1-DESIGN.md:312.

Scratch artifacts (outside the repo): %TEMP%\risu-b715\xcomp\closure.mjs, out-utilityConversation.svelte-{value,valuedyn,all}.json, out-toolLoop-{value,valuedyn,all}.json, uc-value.json, and this file.

Approach opinion (labelled): the facts above say the cheap, loop-independent cuts are (a) `approve` hook on ToolLoopState, (b) a type-only decoupling of toolLoop.ts from request.ts, and (c) the existing `previewBody` seam for prepared requests. The expensive parts, durable pause and E1, are not shortened by an engine extraction alone because they live in the adapters and in native code respectively. That is an observation for the orchestrator's comparison, not a recommendation.

---

# Part 2: scratch experiment

# Summary
- Class: diagnostic experiment. Nothing under C:\Projects\RisuAI written (worktree `git status --short` empty after runs; vite cache landed in scratch `exp\node_modules`). All files in `%TEMP%\risu-b715\xcomp\exp\`.
- Source: worktree xcomp at 24e49c2d1. Packages resolve from main checkout `node_modules` by directory walk-up (worktree sits under C:\Projects\RisuAI), no junction, no install. Config `exp\vitest.config.mjs` (root = scratch, alias `src/` to worktree src, vitest 4.1.12, svelte plugin + repo `svelteProxyPatch`, transform-counter plugin). Repo `vitest.setup.ts` NOT loaded.
- Run form: `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run --config exp\vitest.config.mjs <name>` with `XENV=node|jsdom`, `XSETUP=exp\setup-mm.mjs` (matchMedia shim), `XLOG=<module log>`.
- Brief path correction: entry file is `src/ts/process/utility/utilityConversation.svelte.ts` (not under `conversations/`).
- Headline: the real tool loop is NOT a callable engine. `toolLoop.ts` holds only state/gate helpers; the loop itself is recursion inside each provider (`requestHTTPOpenAI`, requests.ts:749-929: `beginToolRound` at 809, `callTool` at 846, recursive call at 894), reached through `globalFetch` (globalApi.svelte.ts). The only real transport boundary that runs the real loop is `globalFetch`; stubbing `requestChatDataMain` skips the loop entirely.

# Findings: E-B (current code as-is)
Task: `sendUtility('p1','...')` (real exported entry, utilityConversation.svelte.ts:1346 -> runSend -> runSendWith -> `requestChatDataMain` at :1897). Hybrid selected through the real `setUtilityMode('hybrid')` (returned true) in B2/B2b; B1 ran in default utility mode.

| Run | Env | vi.mock | Global shims | Modules transformed (SRC+NM) | Import time (cold) | Result | Reached sink |
|---|---|---|---|---|---|---|---|
| B0 node, stub request layer | node | 4 (same as B1) | 0 | not reached | - | FAIL at import: `window is not defined`, platform.ts:19 via runServerTools.ts:6 via utilityConversation.svelte.ts:17 | no |
| B0 jsdom, no shim | jsdom | 4 | 0 | not reached | - | FAIL at import: `window.matchMedia is not a function`, platform.ts:152 (same chain) | no |
| B1 tool-free (stub at `requestChatDataMain`) | jsdom | 4: request/request, stores.svelte, tauriByteTransport (partial), modellist | 1: `window.matchMedia` | 685 (SRC 569, NM 116) | 7.8 s | PASS | yes |
| B2 tool call, real provider loop (stub at `globalFetch`), real stores | jsdom | 2: globalApi.svelte (partial, only `globalFetch` replaced), tauriByteTransport (partial) | 1: matchMedia | 741 (SRC 625, NM 116) | 7.2 s | PASS but run exit 1: unhandled `selIdState` undefined in a module `$effect`, parser.svelte.ts:481/505 | yes |
| B2b same, stores mocked | jsdom | 3 (adds stores.svelte `{DBState:{db:{}}, selIdState}`) | 1 | 739 (SRC 623, NM 116) | 10.6 s | turn PASS but the tool call FAILED silently: tool message "No `selectedCharID` export is defined on the stores.svelte mock"; step outcome `error`, checklist empty | turn yes; tool effect no |

Observed sink contents:
- B1: `utilityConversation.turns` = user "broken" + assistant "fixed"/done; saved copy (`getSavedConversation`) holds both turns; `DBState.db.utilityConversations` was the persistence sink (in-memory, no storage port needed because store2 mode + desktop transport shim).
- B2 (real stores): two fetch calls (`system,user` then `system,user,assistant,tool`); tool message "Checklist updated (1 items): 1. [in_progress] step one"; `steps` = update_checklist outcome `ran`; `utilityConversation.checklist` = the item; assistant text `"\n\n\n\nall done"` (provider concatenates the tool-turn text and an empty tool-call code with separators; observation only).
- Needed credential: `db.openAIKey='sk-test'` in the DB object for the real provider path (key leasing reads the database; requestChatDataByFormat request.ts:719/726 call `leaseArgKey`).

Mock-fidelity trap (observation, not interpretation): with the repo's own stores mock shape (`DBState`,`selIdState` only), the real tool path throws on a `selectedCharID` read, so a mocked stores module changes tool behavior while the turn still ends `done`. A reproducer built on that mock would pass while the tool never ran. Source of that read inside the callTool chain was not located (TODO(evidence)).

Environment requirement: the real turn needs a DOM (jsdom OK). Node-only fails at import. Cause: `utilityConversation.svelte.ts` imports `runServerTools` (:17), `alert`-reaching modules and `platform.ts`, which reads `window`/`matchMedia` at import. The repo's own `vitest.setup.ts` supplies that matchMedia shim for jsdom; I supplied the equivalent (`setup-mm.mjs`).

Probe (node env, import only): `utility/utilityPrompt` loads (10 ms); `utility/turnScope`, `utility/toolRounds`, `mcp/toolAuthorize`, `mcp/mcp`, `request/openAI/requests`, `conversations/conversationStore` all FAIL with `window is not defined` at platform.ts:19 through alert.ts:4.

# Findings: E-A (port-shaped engine, scratch)
Files: `exp\ea.xtest.ts` (engine ~90 lines + ports + test; six ports: state, outbox, approval, credential lease, transport, notify). Env node, 0 vi.mock, 0 global shims, 87 modules (SRC 36, NM 51), import 1.35 s, PASS.

| Check | Result |
|---|---|
| Straight run (allow) | done "all done"; outbox effects `[checklist, settle]` flushed once; notify `done:r1`; lease log `lease:openai, release`; two transport calls |
| (a) Approval answers `park` | engine returns `{status:'parked', parked}`; serialized JSON 518 bytes; notify `needs-you:r1`; outbox empty (nothing committed before park); lease released |
| (a) Resume in a fresh engine + fresh ports from `JSON.parse(json)` | transport gets `system,user,assistant,tool`; done "all done"; effects `[checklist, settle]`. PASS |
| (b) Credential lease | transport gets a lease object and calls `lease.use(fn)`; serialized parked state does not contain the secret (asserted); lease released in `finally` on done and on park |

Parked-state shape that sufficed (MC-13541 probe): `{v, run:{runId,conversationId,mode,text,maxRounds}, messages[], pending:{id,name,argsJson}, rounds}`. It carries the provider transcript, the one pending call and the round count. It did NOT need ToolLoopState itself. Fields of real `ToolLoopState` (toolLoop.ts:23-101) that cannot be serialized and must be rebuilt on resume: `signal` (AbortSignal), `onStep`, `onUserWait`, `budget`, `dispatchGate`, `conversation.label` (functions), `advertised` (Set), `folderChanged` (Map), `parent` (object link), `folder.canon` and `grants.entries[].handle/rootKey` (in-memory native handles; resuming needs a new consent/handle, not a copy). The checklist sink lives in a module WeakMap keyed by loop object (checklistSink.ts), so a resumed run must re-register it.

Reuse table
| Real piece (worktree path:line) | Reused unmodified in E-A? | Notes |
|---|---|---|
| `newToolLoop` toolLoop.ts:286 | yes | pure |
| `beginToolRound` toolLoop.ts:358 (round charge, cap, abort) | yes | I called it with `{abortSignal:null, toolLoop}` |
| `reportToolStep` toolLoop.ts:252 | yes | via `loop.onStep` |
| `registerChecklistSink` checklistSink.ts | yes | sink function is port-backed (outbox) |
| `ChecklistClient.callTool` checklistclient.ts:50 (+ `validateChecklistArgs`, `checklist.ts`) | yes | a real tool executed with a port-backed sink; no globals |
| `assembleUtilityPrompt` utilityPrompt.ts | loads in node (probe) but not exercised in E-A | pure |
| Tool-loop recursion `requestHTTPOpenAI` requests.ts:749-929 | NO, reimplemented | it calls `globalFetch` (:761), `getDatabase()` (:757), `callTool` (:846), `alertError` (:916) directly; no dependency can be injected |
| `callMCPTool` mcp.ts:413 (budget, authorize, dispatch gate, audit) | NO | imports alert, `DBState`, localforage (mcp.ts:1-27), `DBState.db.authRefreshes` (mcp.ts:222,229); toolAuthorize fails to load in node |
| `authorizeToolCall` toolAuthorize.ts + `askToolApproval` (call at toolAuthorize.ts:719; import :10) | NO, replaced by approval port | the real approval is a UI dialog through alert.ts; it has no park outcome |
| `buildTurnScope`/`applyTurnScope` turnScope.ts:35/46 | NO (fails in node) | `advertisedFor` imports workspaceclient/folderclient, which reach alert.ts:4 -> platform.ts:19 |
| `readToolRounds` toolRounds.ts | NO | imports `requestSaveNow` (globalApi.svelte), `DBState`, `getPageStorageMode` (toolRounds.ts:1-5); `maxRounds` given directly |
| Conversation write path (`applyChecklist` utilityConversation.svelte.ts:778, `settleAssistantTurn`, `persistSettled`) | NO | writes `DBState`/`utilityConversation` rune state and `DBState.db.utilityConversations`; replaced by the outbox port |
| Credential: `leaseArgKey` (request.ts:719/726) | NO | key read from the database; replaced by lease port |
| Notify: `notifyReply`/`cancelReplyNotification` (utilityConversation.svelte.ts:1368-1369, android/replyNotifications.svelte) | NO | replaced by notify port |

Globals that forced reimplementation: `globalFetch`/`getDatabase` (requests.ts:757,761), `callTool`->`DBState` (mcp.ts:3,222), `alert*` dialogs (mcp.ts:7, toolAuthorize via askToolApproval), `document.visibilityState`/`visibilitychange` (utilityConversation.svelte.ts:1353-1364), `localStorage` (builtinToolsPref.svelte.ts), `window`/`matchMedia` at import (platform.ts:19,152), `DBState`/`utilityConversation` rune object throughout the run (runSendWith).

Fairness caveat: E-A reimplements one round-trip with one tool call, no streaming, no compaction, no usage meter, no hooks, no workspace/folder grants; it shows the shape and reuse boundary, not parity.

# Blockers / limits
1. No full real turn in node: needs jsdom plus a matchMedia shim (platform.ts:19/152 through runServerTools.ts:6).
2. Real stores in jsdom gives a clean tool run but an unhandled module-`$effect` error (parser.svelte.ts:481, `selIdState` undefined) and exit code 1; stores mock removes that error but silently breaks the tool call (`selectedCharID` missing). No variant gave both a clean exit and a successful tool without more shimming (not attempted: partial `importOriginal` mock of stores).
3. Real approval/authorize (`authorizeToolCall`) was not exercised in E-B: the checklist tool is classed as a covered/no-dialog class in the run (outcome `ran`, no prompt); a tool that needs approval would hit `askToolApproval` dialogs, not tried.
4. Module counts are vite `transform` counts of distinct ids in a fresh server, not runtime require counts; cold import times include transform of svelte-compiled modules and are machine-specific (Windows dev box), not device numbers.
5. B1 used default utility mode; Hybrid selected only in B2/B2b (`setUtilityMode('hybrid')` true; no assistant bound).

# Files
- Report: %TEMP%\risu-b715\xcomp\exp-report.md
- Tests/config/outputs/module logs: %TEMP%\risu-b715\xcomp\exp\ (eb1, eb2, eb2b, ea, probe .xtest.ts; *.out; modules-*.log)
