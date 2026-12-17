# Hybrid v2: built-in agent tools research (#2177, read-only, 2026-12-18)

Status: research report, docs only, no application code. Base `origin/main` `932479303` (worktree `.claude/worktrees/agenttools2177`, clean). Inputs: issue #2177 (deliverable spec), #2178 (run model; its findings `Agents/stages/hybrid-v2/SUBAGENTS-RESEARCH.md`, PR #2188 head `50febf3b3`, reconciled in section 4), `Agents/RisuTanium-Hybrid-Assistant-v2.md` (campaign spec), `Agents/stages/hybrid-v2/D1-DESIGN.md` (D1-0 capability handles). File name follows the issue (`TOOLS-RESEARCH.md`); the staging prompt called it `AGENT-TOOLS-RESEARCH.md`, and the issue is the ticket authority.

Method: two read-only investigator traces (tool inventory; platform capabilities per host), spot-checked inline by this session (`advertisedFor.ts:31-41`, `toolCapability.ts:59,68,149-151`, `scriptPrelude.ts:24`, `replyNotice.ts:157`, `AndroidManifest.xml:3-10,116-120`, absence of any plan/todo tool by grep). Labels: **READ** = lines opened; **INFERRED** = derived from grep or reasoning; **EXT** = general platform knowledge (Android, browsers) not checked on a device. Nothing here is an approved decision; "proposed" means a proposal for the maintainer.

## Summary

- **A workspace-free Hybrid or Utility run has no tools today.** `advertisedFor` returns an empty set without a workspace (`src/ts/process/utility/advertisedFor.ts:32-34`, READ; called at `src/ts/process/utility/utilityConversation.svelte.ts:1416`), the main request passes that set (`:1599`) and streams only when there is no workspace (`useStreaming: workspaceId === null`, `:1602`, READ) and the user's Streaming setting is on (`db.useStreaming`, `src/ts/process/request/request.ts:707`, per SR 0). Tool list and streaming both depend on workspace absence; streaming does not read the tool list, and the streamed OpenAI-compatible and Google paths already run a gated tool loop (`src/ts/process/request/openAI/requests.ts:1078-1105`, Gate 2 READ; Anthropic INFERRED to handle tools only after its stream, section 7). A tool in a plain Hybrid chat therefore needs workspace-free advertisement, step display and error cap (workspace-only today, `utilityConversation.svelte.ts:1486-1496`), not D1 grants.
- **The decisive question is a product one: does an ordinary workspace-free Hybrid turn carry tools at all?** The ruled baseline is "no grant = tool-free and streamed" (`D1-DESIGN.md` ruling R(1)); the campaign spec's D2 proposed baseline keeps "normal turns free of tool schemas" (line 145). Every card's reachability, token cost and memory behaviour follows from the answer (Q0).
- **D2-1 as sized is not the right vehicle for pure tools.** `ASSIST-SIZING.md:164` defines D2-1 as a workspace-free, tool-enabled, non-streamed file turn depending on D1 and M1; streaming policy is D2-3 (`:166`). Pure tools share only the advertisement/step/error-cap part. Splitting that part out, or shipping the tools in workspace runs first, is a sequencing option for lane A and the maintainer, not decided here.
- **What exists is workspace-scoped:** workspace file tools, folder tools, approved workspace Lua scripts, workspace MCP servers, `read_skill`. RP chat has a different set (`internal:fs`, `risu-*`, `google_search`, `rollDice`, `runLLM`, `graphmem`, plugin MCP) that Utility/Hybrid never sees. No plan/todo, date/time, calculator, clipboard, notification, timer, web fetch or OCR tool exists for any mode.
- **The gate is ready for new pure tools.** Risk is declared by an app-owned table (`src/ts/process/mcp/toolCapability.ts:94-188`) with a no-prompt `free` class; an unlisted name is `unknown` and prompts. A pure function tool (date, calc, JSON/regex) is a table row plus an advertisement rule. A *prompting* built-in in a workspace-free run would prompt on every call: the saved grant and the run allowance are both keyed on a workspace id (`src/ts/process/mcp/toolAuthorize.ts:532-535,585`, READ).
- **Device capabilities are mostly missing:** no Tauri notification, clipboard or autostart plugin; no Android AlarmManager, WorkManager or boot receiver in app source; no agent-reachable server scheduler; no web service worker. Android already has a foreground service, a reply-specific notifier and the POST_NOTIFICATIONS request.
- **Timer, alarm and reminder are not tools first.** They are agent-initiated later actions. They split into *scheduling* (approvable in full at set time: exact text, time, recurrence) and *acting at fire time*. If the fire only replays what was approved, no standing grant is needed. On Android the app's request path lives in the WebView, so anything with the app closed is native-only or needs new runtime architecture. #2178 (`SUBAGENTS-RESEARCH.md`) confirms this: today the only fitting shape is a non-model reminder whose tap opens the conversation (section 4).
- **The cheapest timer and alarm is a hand-off:** the Android system clock app set by intent (C20) needs no exact-alarm access, no receiver and no boot re-arm (EXT; needs a Note 9 row).
- **Proposed first slice (not decided):** date/time (as prompt text or tool, Q2), calculator/unit conversion and structured-data helpers, all pure; a copy button on result cards; the clock hand-off for timers and alarms. Then notification send; any wake-up that makes a model call only after #2178 and a product decision.

## 1. Inventory: what exists today

### 1.1 Tools per mode

| Mode | Tools offered | Where | Notes |
|---|---|---|---|
| Utility and Hybrid, no workspace | none | `advertisedFor.ts:32-34`; `utilityConversation.svelte.ts:1416,1599,1602` | READ. A forged call is refused `unadvertised` (`src/ts/process/mcp/toolAuthorize.ts:418-421`). For tools both modes follow one rule; Hybrid otherwise differs by persona text (`src/ts/process/utility/taskPreset.ts:25`), assistant binding and plugin body-interceptor suppression (`utilityConversation.svelte.ts:791-793`). |
| Utility and Hybrid, with workspace | `list_files`, `read_file`, `search_files` (read); `write_file`, `edit_file`, `move_file` (workspace-write); `delete_file` (workspace-delete); `read_skill` when the workspace has an enabled skill | `src/ts/process/mcp/workspaceclient.ts:25-100`; `advertisedFor.ts:35` | read_file 64 KiB cap, search 200 matches |
| same, folder bound to the run's workspace and consented on this device | `folder_list`, `folder_read`, `folder_search`; `folder_write`, `folder_edit`, `folder_move`; `folder_delete` | `src/ts/process/mcp/folderclient.ts:35-107`; `advertisedFor.ts:36-38` | Folder writes are once-or-deny with a diff card, never a saved grant (MC-3375) |
| same, approved workspace scripts | user-authored Lua tools, max 16 per run, class `code-run` | `src/ts/process/utility/runScriptTools.ts:18,60-69`; `toolCapability.ts:68,194-196` | Hash-bound approval; 10 s cap (`src/ts/process/mcp/script/scriptHost.ts`); sandbox has no `io`, `os`, `debug`, `coroutine`, `package` (`src/ts/process/mcp/script/scriptPrelude.ts:24`, READ), so no clock |
| same, workspace MCP servers | tools listed by user-configured HTTP or stdio servers, keyed `wsmcp:<kind>/<id>/<hash>` | `src/ts/process/mcp/workspaceServerUrl.ts:6-44`; `src/ts/process/utility/runServerTools.ts:261` | 64 tools/server, 128/run, 64 KiB result (`src/ts/process/mcp/serverToolText.ts:8-16`); stdio desktop only (`src/ts/process/mcp/stdioSpawn.ts:12-16`) |
| RP chat | module-listed MCP: `internal:fs` (12 `fs_*`), `internal:risuai` (`risu-*`), `internal:aiaccess` `runLLM`, `internal:googlesearch` `google_search`/`google_search_images`, `internal:dice` `rollDice`, `internal:graphmem` `writeMemory`/`readMemory`, external HTTP/stdio MCP, plugin MCP (`plugin:*`, plugin API v3 `registerMCP`) | `src/ts/process/mcp/mcp.ts:118-168,274-344`; `src/ts/process/mcp/pluginmcp.ts:36-54` | Never offered to Utility/Hybrid (INFERRED from `advertisedFor` having no such source) |
| Iris | 7 `risu-get*` reads, `iris-read-*`, `iris-propose-*-edit` cards | `src/ts/process/mcp/irisclient.ts:11-115` | Proposals are cards; the user's Apply is the only write |
| Slash commands | `/skill`, `/compact`, `/help` | `src/ts/process/utility/slashUtility.ts:14-35` | User commands, not model tools |

No plan/todo/task tool exists in any mode (grep for tool names containing plan/todo/task in `src`: 0 hits; "plan" in `toolAuthorize.ts:522-524` is the risuai write planner, not a task list). The issue's "check overlap with the existing plan tool" therefore has nothing to overlap with in the agent's tool set; the Claude Code-style task list exists only in the maintainer's own tooling.

### 1.2 Registration, advertisement, approval, execution, storage

- **Registration.** `internal:*` clients come from a factory switch (`mcp.ts:118-168`) with a live-client registry and 5-minute idle sweep (`mcp.ts:48-108`). Workspace, folder, script and server tools are static arrays advertised per run, not registered clients. Routing key is (name, mcpURL) (`src/ts/process/request/toolLoop.ts:220-222`); script tools cannot take built-in names (`runScriptTools.ts:7,56`).
- **Advertisement.** `advertisedFor(mode, workspace, folder, skills, scripts, servers)` (`advertisedFor.ts:31-41`, READ) fixes the set before any workspace text is read (`utilityConversation.svelte.ts:1359-1363`); the gate refuses anything outside it.
- **Risk declaration.** One app-owned table `INTERNAL_CAPABILITIES` (`toolCapability.ts:94-188`) maps (client, name) to one of 17 classes (`toolCapability.ts:7-30`), each with prompt/always/elevate/autoApprove/auditRequired flags (`:41-75`). `free` = no prompt (`:59`, READ; rows `runLLM`, `google_search`, `google_search_images`, `rollDice` at `:149-151`, READ, and the five `iris-propose-*-edit` rows at `:180-186`). Server-supplied annotations are never consulted (`:89-93`). Unlisted name = `unknown` = strictest (`:213-227`).
- **Approval order** (`toolAuthorize.ts:405-615`): advertised set, workspace/folder/script binding, folder consent, deny list, folder floor, hook rules, server staleness, folder root check (`:487-495`), then for prompting classes the saved "always" grant (`src/ts/process/mcp/toolGrants.ts:233`, key `consent/workspace-tool-grants.json`), "allow for this reply" (`src/ts/process/mcp/toolAllowance.svelte.ts:34-45`), conversation server grant, the approval slot (`consultSlot`, `toolAuthorize.ts:604-614`; in this build the slot never approves), and finally the dialog (`src/ts/process/mcp/toolApproval.ts:114`, answers once/run/always/server/deny). Audit-required classes write an awaited audit record first (`toolAuthorize.ts:540-565`).
- **Execution.** Provider loop -> `callTool` (`mcp.ts:666`) -> budget gate -> authorize -> dispatch (`mcp.ts:636`), with abort on the run signal (`mcp.ts:376`). Caps: 25 tool rounds per user turn (`toolLoop.ts:9`), 5 consecutive errors for workspace runs (`toolLoop.ts:12`), 64 KiB results for scripts/servers, token budget prompt (`utilityConversation.svelte.ts:1431-1460`).
- **Storage.** A Utility/Hybrid step record persists only name, redacted summary, outcome and via; it never stores arguments or result text (`src/ts/process/utility/conversations/conversationStore.ts:239-252`). Whether any other durable store holds tool result text was not traced (section 7). Conversations live in `utilityConversations`: in the full `.rtb` through the store2 tree (`src/ts/storage/store2/tree.ts:29`, `src/ts/storage/store2/treeBytes.ts:307`, `src/ts/drive/storeImport.ts:785`, `src/ts/drive/exportConversations.ts:35`), excluded from a settings-only `.rtb` (`src/ts/drive/rtb/settingsFields.ts:210`), and removed from `.bin` with a named leave-out (`src/ts/drive/backuplocal.ts:395`; `src/ts/drive/binLeaveOut.ts:33,120`). The audit log `consent/tool-audit.json` is never in the database, `.bin` or `.rtb` (`src/ts/process/mcp/toolAudit.ts:9-24`).

### 1.3 Capabilities that exist but are not agent tools

| Capability | Where | Agent-reachable? |
|---|---|---|
| Date/time: CBS `unixtime`, `isotime`, `isodate`, `date`, `time` | `src/ts/cbs.ts:613,623,633,1669,1683` | No. The Utility prompt injects no current date (grep "today/current date/timezone" in `src/ts/process/utility`: 0 hits) |
| Calculator: CBS `calc`, `remaind` | `cbs.ts:904,1241` | No |
| Random: CBS `random`, `pick`, `roll`, `dice`; `rollDice` | `cbs.ts:2114-2135,1916`; `src/ts/process/mcp/dice.ts:13` | RP only |
| Trigger Lua API (`sleep`, `cbs`, `request`, `generateImage`, `LLMMain`) | `src/ts/process/scriptings.ts:537,548,654,723,847` | No; character trigger Lua only |
| Web search | `src/ts/process/mcp/googlesearchclient.ts:89,107` | RP only; web design is #2167 |
| Clipboard write | `navigator.clipboard` in UI (e.g. chat copy) | No; UI gesture writes only; `readText` unused (INFERRED) |
| Notification | `src/ts/process/replyNotice.ts:157` (web), `src/ts/android/replyNotifications.svelte.ts:196-253` (Android bridge) | No; reply-finished notices only |
| TTS | `src/ts/process/tts.ts:169-641` (Web Speech, ElevenLabs, VOICEVOX, OpenAI, NovelAI, local VITS, others) | No; character-bound and UI-triggered |
| STT | Whisper file transcription in Playground (`src/lib/Playground/PlaygroundSubtitle.svelte:6-13,255-272`) | No; no live recognition |
| Image caption (not OCR) | `src/ts/process/transformers.ts:115-117` | No |
| Python | pyodide worker (`scriptings.ts:2315-2400`) | No |

### 1.4 Workarounds users have built

None found in source: searches for date, time, clock, calculation, timezone instructions in `src/lang/en.ts`, skills, Iris and `src/ts/process/utility` returned nothing. The two in-product extension routes for a missing tool are workspace Lua scripts (no clock, no I/O) and a user MCP server enabled per workspace. Neither helps a workspace-free Hybrid chat. GitHub issues and user reports were not surveyed (outside this read-only source trace). The CBS date/time/calc tags and the RP tool set (section 1.3) show that RP creators wanted these capabilities in prompts; they are not taken here as evidence of demand from Hybrid users.

## 2. Platform baseline per host

Tauri plugins resolved in the tracked `src-tauri/Cargo.lock`: dialog 2.8.1, fs 2.6.0, http 2.8.1, opener 2.7.3, os 2.4.0, process 2.4.0, shell 2.4.1, single-instance 2.5.5, updater 2.14.1, deep-link 2.6.3 (tauri 2.12.7). Absent: notification, clipboard-manager, autostart, global-shortcut (READ by investigator: `src-tauri/Cargo.toml:15-66`, `Cargo.lock`, `package.json`).

| Need | Android | Desktop (Win/Mac/Linux) | Node server host | Web page |
|---|---|---|---|---|
| Notification | Reply-specific notifier and channel (`src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/ReplyNotifier.kt`), POST_NOTIFICATIONS declared (`AndroidManifest.xml:7`, READ) and requested at runtime (`MainActivity.kt`). Generic notice = new bridge method + channel | WebView Notification API only; native toasts need a new plugin | none (no push) | Notification API with existing permission flow (`src/ts/gui/notificationPermission.ts:10-30`); nothing when the tab is closed |
| Work while backgrounded | `KeepAliveService` foreground service, `dataSync`, stops with the task (`AndroidManifest.xml:116-120`, READ); WAKE_LOCK declared | app must be running; timers may throttle when minimized (EXT) | process keeps running; holds proxy-stream jobs; no scheduler | throttled tabs; no service worker for the app |
| Wake at a time with the app closed | none in app source: no AlarmManager, WorkManager, JobScheduler, boot receiver, SCHEDULE_EXACT_ALARM / USE_EXACT_ALARM / RECEIVE_BOOT_COMPLETED (manifest lines 3-10 READ; grep of `src-tauri/gen/android/app/src/main` 0 hits; `ExitRecordWorker.kt` is a plain JVM executor; merged library manifests not inspected) | none: no autostart plugin; shell spawn allowlist is node/npm/docker/uvx only (`src-tauri/capabilities/desktop.json`) | no agent-reachable scheduler (only internal housekeeping timers, e.g. `server/node/server.cjs:402,2763,3371`); new code could only deliver to a connected client | not feasible |
| Clipboard | WebView `navigator.clipboard` (read prompts or is blocked, EXT) | WebView API; native read needs clipboard-manager (absent) | n/a | write with a user gesture; read needs permission and focus (EXT) |
| Device info | os plugin: platform, version, arch, locale granted (`src-tauri/capabilities/migrated.json`); battery needs a new bridge; ACCESS_NETWORK_STATE declared (`AndroidManifest.xml:10`) and used by the updater (`AppUpdateService.kt:9,314`, ConnectivityManager) | os plugin; battery via WebView2 only (EXT) | n/a | navigator/UA; `getBattery` Chromium-only (EXT) |
| Microphone | no RECORD_AUDIO (manifest READ) | getUserMedia (EXT) | n/a | getUserMedia |

EXT Android facts relevant to alarms (to be checked before any design): exact alarms need SCHEDULE_EXACT_ALARM (user-granted special access, denied by default for new installs on Android 14+) or USE_EXACT_ALARM (Play policy restricts it to alarm-clock and calendar apps); WorkManager periodic work has a 15-minute floor and Doze defers it; alarms are lost on force-stop and on reboot without a boot receiver; Android 15 time-limits `dataSync` foreground services. The app ships outside Play today, but the Play policy matters if that changes.

## 3. Candidate cards

Format per card: **Purpose** / **Example** / **Platforms** / **Capability** / **Risk and grant model** / **Persistence** / **Separation** (assistant, conversation, workspace). "Grant model" maps onto two existing mechanisms: the `toolCapability.ts` class table (prompt per call, saved "always", run allowance) and the D1-0 design's per-run native handles with Once / Session / Remember-for-this-assistant durations (`D1-DESIGN.md` sections 2 and 4). Three limits on that mapping:
- (a) D1-0 is Windows 11 only; Android and web are out of its scope (`D1-DESIGN.md` ruling R(8) and scope "Out", lines 67 and 71). Alarms and notifications are Android-first, so on Android only D1's *vocabulary* carries over (subject, duration, device-local storage, invalidation on restore, import, reload and assistant removal), not its native handles.
- (b) In D1, Remember keeps access, but every mutation still shows the allow-once card (ruling R(9); campaign spec line 131). A grant that lets the assistant act unattended would be a new consent class, not a D1 duration.
- (c) In a workspace-free run the class table has no saved grant and no run allowance, since both are keyed on a workspace id (`toolAuthorize.ts:532-535,585`). A prompting built-in there prompts on every call until a new store exists.

Common precondition for every card: no Hybrid or Utility run without a workspace is offered any tool today; tool list and streaming are both decided by workspace absence (`utilityConversation.svelte.ts:96-98,1416,1599,1602`). Reaching a workspace-free chat needs Q0 answered, then workspace-free advertisement, step display and error cap, plus D2-3's streaming policy if tool turns must stream on every provider format. It does not need D1 grants. With a workspace, a new built-in is one more entry in `advertisedFor`.

### C1. Current date, time and timezone
- **Purpose:** give the model "now" so it stops guessing. **Example:** "How many days until the 3rd?" answered correctly; "remind me at 9" resolves to an absolute local time.
- **Platforms:** all (JS `Date`, `Intl`); no native code.
- **Capability:** none. Locale is already readable through the os plugin on Tauri hosts.
- **Risk / grant:** `free` (read-only, no user data beyond locale and offset). Two forms: (i) prompt text: date, time and zone added to the Utility/Hybrid system prompt each turn. It needs no tool support, no D2 work and no tool-capable model, keeps streaming, and the model cannot skip it; it costs a few tokens per request and, if placed early, changes the prompt-cache prefix (INFERRED). (ii) A tool: its schema rides every tool-carrying request, it is reachable only once Q0 allows tools, and the model may still assume a date without calling it. Which form is a product choice (Q2).
- **Persistence:** none. **Separation:** none.

### C2. Calculator and unit conversion
- **Purpose:** exact arithmetic, dates arithmetic, unit and currency-free conversions. **Example:** "Convert 3.5 cups to ml"; "what is 17.5% of 2,340?"
- **Platforms:** all; pure TS. CBS `calc` (`cbs.ts:904`) is an existing expression evaluator that could be reused or used as reference (INFERRED; its grammar was not reviewed for safety as a tool input).
- **Capability:** none. Currency conversion needs network rates: out of scope, or through #2167.
- **Risk / grant:** `free`. Input is model text; the evaluator must not be `eval` (security note, not a decision).
- **Persistence:** none. **Separation:** none.

### C3. Timer or countdown (in-app, app open)
- **Purpose:** "tell me in 10 minutes". **Example:** a countdown chip in the chat; when it ends, a message or notification.
- **Platforms:** all while the page is alive (`setTimeout`); background behaviour differs: Android keeps the WebView only while the foreground service or activity lives (EXT), desktop WebView may throttle when minimized (EXT), web tabs throttle.
- **Capability:** none for app-open; notification (C6) to be useful when the user is elsewhere.
- **Risk / grant:** low; spam risk only. Proposed `free` for set and cancel with a per-run cap, or one prompt per timer (Q4).
- **Persistence:** memory only for a pure in-app timer; whether a timer survives a reload is the same question as C4.
- **Separation and what happens on fire:** per #2178 (section 4), a fire cannot start a model turn without a live page and a run owner, and the open conversation's single run can be busy. The fitting shape is a notification and local message only, no model call (Q4). Per conversation.

### C4. Scheduled wake-up or alarm (app closed or phone asleep)
- **Purpose:** the agent acts or speaks at a time while the app is not in front. **Example:** "Wake me at 7 with the weather and my first task."
- **Platforms:** Android needs new native code (AlarmManager receiver, exact-alarm permission or inexact delivery, boot re-arm, persisted schedule). Desktop needs the app running (tray or autostart, neither present) or an OS scheduler. Node server could fire but has no push to deliver to a closed client. Web: not feasible when closed.
- **Capability:** SCHEDULE_EXACT_ALARM or USE_EXACT_ALARM (EXT restrictions above), RECEIVE_BOOT_COMPLETED, notification; a model call in the background also needs network and the API key while the app is not visible.
- **Risk / grant:** high when the fire makes a model call: unattended network spend (BYOK), actions while nobody can see an approval card, battery. With the app closed, Once and Session durations have already ended (`D1-DESIGN.md` section 4; D-20), and Remember is not standing approval (limit (b) above). Two consent moments: **set time**, where an ordinary card can approve the exact text, time and recurrence (as D3 binds approval to a final plan); and **fire time**, which needs authority only if the fire does more than replay what was approved. A notice-only fire therefore needs no grant at all. A fire that makes a model call needs a new consent class and reverses campaign invariants (section 4).
- **Architecture fact (INFERRED from the request path, `utilityConversation.svelte.ts:1595` into `request.ts`):** on Android the model request runs in the WebView. With the app closed there is no WebView. A notice needs only a native receiver; a woken model turn needs a headless WebView in a service or a native request path. EXT: Android 10+ blocks background activity starts and Android 12+ restricts starting foreground services from the background.
- **Persistence:** must survive restart. The reminder's text and time are user content; the armed alarm is device state. By MC-774, fork-only content belongs in store2 and `.rtb`. A schedule that a native receiver must read while the WebView is dead would be a new native-side persisted format under MC-350 (forward migration, never overwritten). Backup and restore treatment of content versus armed state is open (Q6).
- **Separation:** a reminder belongs to the conversation that set it; its tap opens that conversation (section 4, SR slice S1).

### C5. Recurring reminder
- As C4 plus a recurrence rule. Android repeating exact alarms are re-armed on each fire (EXT); WorkManager's 15-minute floor fits "every morning" but not "at 07:00 sharp". The cheapest in-app variant is a fixed notification text with no model call, which needs no background run but still needs native alarm code, a native-readable schedule and a list-and-cancel surface. Time semantics: wall-clock local time versus an absolute instant across timezone changes and DST (open). Anything that starts a model run is #2178's background model B3 (section 4; SR 3 B3): it needs Q-B4 and an Android run-host change. The clock hand-off (C20) covers simple daily alarms with no app code running.

### C6. Notification send
- **Purpose:** the agent tells the user something when they are not looking. **Example:** a long workspace task posts "Refactor done, 3 files changed" when it finishes.
- **Platforms:** Android: new bridge method and probably a new channel next to `ReplyNotifier` (reply notices are tagged per chat and gated by the reply opt-in). Desktop: WebView Notification API now; native toasts need tauri-plugin-notification. Web: Notification API while the tab is open. Server: none.
- **Capability:** POST_NOTIFICATIONS (Android, already requested for reply notices), browser permission elsewhere.
- **Risk / grant:** spam and phishing-style text from injected content. Proposed: rate cap per run, fixed app title with model body, and a per-assistant opt-in that reuses the reply-notification consent or a new one (Q5). A per-call prompt defeats the point when the user is away. A remembered opt-in to *notify* is a new consent store, not D1's Remember (limits (a) to (c) above).
- **Persistence:** none beyond the opt-in flag. **Separation:** per assistant (A1) if opt-in is per assistant.
- Relation to #2040 / devphone2d: the "notifications OFF" notice path (`replyNotifications.svelte.ts:76-77`) must also apply to agent notices, or users with notifications off lose them silently.

### C7. Clipboard write
- **Purpose:** put a result on the clipboard. **Example:** "Copy the cleaned table."
- **Platforms:** all via `navigator.clipboard.writeText`; writes outside a user gesture may be refused (EXT), so the reliable form is a "Copy" button on the tool result card, which needs no tool at all.
- **Risk / grant:** overwrites the user's clipboard; medium-low. Proposed: render as a card with a copy button rather than an autonomous write (Q3).
- **Persistence:** none.

### C8. Clipboard read
- **Purpose:** "summarize what I copied". **Example:** none proposed.
- **Platforms:** browser read needs permission and focus; Android WebView likely blocked (EXT); native read needs clipboard-manager (absent).
- **Capability:** clipboard-read permission or a new plugin.
- **Risk / grant:** **privacy-sensitive** (passwords and one-time codes often sit on the clipboard). Proposed: no tool; the user pastes, or a user-tapped "paste into message" control. Flagged as a consent problem.
- **Persistence:** none. **Separation:** none.

### C9. Web search and page fetch
- Cross-reference only: separate design ticket #2167. Note from the inventory: `google_search` exists as an RP-only `free` tool (`toolCapability.ts:150`) and fetch exists as `fetchNative` and the trigger-Lua `request`; neither is reachable from Utility/Hybrid.

### C10. Todo or task list
- **Purpose:** the agent keeps a visible checklist during a multi-step job. **Example:** a 5-item list that ticks off as workspace edits complete.
- **Overlap:** none in the product (section 1.1). The Utility composer has no plan concept beyond the approval cards.
- **Platforms:** all; pure UI and conversation data. **Capability:** none.
- **Risk / grant:** low (`free`, writes only to the conversation).
- **Persistence:** in the conversation record (`utilityConversations`), so in the full `.rtb` and in the `.bin` leave-out with the rest of the conversation (section 1.2). Fork-only data with no upstream equivalent stays in store2 / `.rtb` (MC-774). Adds an open-JSON field to conversation records, a persisted-format choice (Q7).
- **Separation:** per conversation, not per assistant.

### C11. Note or scratchpad
- **Purpose:** persistent notes the assistant can read and write across conversations. **Example:** "Remember that my build machine is the Pi 3" recalled next week.
- **Platforms:** all (store2). **Capability:** none.
- **Overlap:** B1 Hybrid long-term memory (campaign spec section 5) and RP `graphmem`. Proposed: fold into B1 rather than a separate tool; otherwise there are two memories with different retention and backup rules (Q8).
- **Risk / grant:** prompt-injection persistence (an injected instruction written to notes returns in every chat); class `memory-write` exists (`toolCapability.ts:7-30`) and prompts.
- **Persistence:** as B1 decides (store2, `.rtb`, `.bin` treatment under MC-774). **Separation:** per assistant (A1), never shared with RP or another assistant (campaign spec section 2).

### C12. Structured data helpers (JSON, CSV, regex)
- **Purpose:** exact parsing, querying and transforming of text the model already has. **Example:** "Count rows where status is failed in this CSV."
- **Platforms:** all; pure TS, or the existing Lua script sandbox (no I/O, 10 s, memory caps) as the engine. **Capability:** none.
- **Risk / grant:** `free`; regex needs a time bound against catastrophic backtracking, which the Lua worker already provides (INFERRED).
- **Persistence:** none. **Separation:** none. Overlaps C13: a general sandboxed eval tool covers this.

### C13. Code / Lua execution
- **Purpose:** run a short model-written computation. **Example:** "Generate 20 test UUIDs" or a loan amortization table.
- **Exists:** approved workspace scripts in a worker with an allowlisted pure-Lua sandbox (`scriptPrelude.ts:24`; `src/ts/process/mcp/script/scriptSandbox.ts`), class `code-run` (`toolCapability.ts:68`: prompt on every call, `always: false`, `elevate: false`, audit required). Missing: an ad-hoc "run this snippet" tool for workspace-free chats.
- **Platforms:** all (worker and WASM). **Capability:** none.
- **Risk / grant:** the sandbox has no I/O, so an ad-hoc eval is mostly compute; under today's table it prompts on every call. Once-per-run approval for `code-run` does not exist and would be a new mechanism. Whether model-written snippets in that sandbox may be `free` is a security choice (Q9). Python (pyodide) exists but has not been reviewed as a sandbox for this use.
- **Persistence:** none (steps store no arguments). **Separation:** none.

### C14. Device info, battery, connectivity
- **Purpose:** context such as "on battery, offline". **Example:** the assistant skips a large download suggestion on metered data.
- **Platforms:** the os plugin gives platform, version and locale; battery needs new Android bridge code; connectivity is already read natively by the updater (`AppUpdateService.kt:314`) but not exposed to the page.
- **Capability:** none new for connectivity (ACCESS_NETWORK_STATE declared); a battery bridge.
- **Risk / grant:** low; device fingerprinting if sent to a provider.
- **Persistence:** none. **Separation:** none.
- Proposed (not decided): an internal signal for the #2178 run policy rather than a model tool; open in Q11.

### C15. Calendar and contacts
- **Reading (proposed out):** new Android permissions (READ_CALENDAR, READ_CONTACTS), high privacy cost, no existing code; Google Calendar is reachable through a user MCP server where the user wants it.
- **Creating an event** does not need those permissions: see the hand-off C21. Listed so the maintainer can confirm (Q10).

### C16. File conversion
- **Purpose:** convert between formats (Markdown, CSV/JSON, images). **Example:** "Turn this table into a CSV file."
- **Platforms:** in-page JS conversion on all hosts. **Capability:** to save the output, either a workspace or D1 folder grant (Create right), or a user-chosen save location through the existing dialog plugin (C23), which needs no grant.
- **Risk / grant:** inherits folder-write rules when it writes into a grant; none beyond the save dialog otherwise.
- **Persistence:** the output file only. **Separation:** workspace or grant rules when it writes there.

### C17. Image understanding and OCR
- **Purpose:** read text or content from an image the user supplies. **Example:** "What does this receipt total?"
- **Exists:** a caption model (`transformers.ts:115-117`), and tool results can carry images back to the model on the Anthropic path. No OCR engine.
- **Platforms:** all, in-page. **Capability:** a vision-capable configured model (per provider; `request.ts` not traced, UNCERTAIN) or a local OCR model (new model download).
- **Risk / grant:** the image goes to the configured provider, which must be disclosed (campaign spec section 2, BYOK disclosure). No question in section 6 yet; the disclosure form belongs to the design ticket.
- **Persistence:** whatever the conversation already stores for attachments (not traced). **Separation:** per conversation.

### C18. Speech (TTS, STT)
- **Purpose:** hear replies, speak requests. **Example:** "read that aloud".
- **Exists:** TTS, but character-bound (`tts.ts:169`); a Hybrid assistant has no voice setting today. No live STT; Android lacks RECORD_AUDIO.
- **Platforms:** TTS on all hosts; STT needs RECORD_AUDIO on Android and getUserMedia elsewhere.
- **Capability, risk:** microphone permission for STT; low otherwise.
- **Persistence:** a voice setting per assistant would be A1 data. **Separation:** per assistant.
- Proposed (not decided): a reply-level "read aloud" control and a composer microphone, as UI features rather than model tools.

### C19. Memory recall and write
- Belongs to B1 (Hybrid LTM). Listed only to say it is out of this ticket. B1's rule "Do not send personal LTM in a tool-enabled request by default" (campaign spec line 91) interacts with Q0.

### C20. System clock hand-off (Android timer and alarm)
- **Purpose:** set a timer or alarm in the device's own clock app. **Example:** "Wake me at 7" opens or sets the clock app's alarm for 07:00.
- **Platforms:** Android (AlarmClock intents; EXT). Desktop has no common equivalent; web none.
- **Capability:** the normal `com.android.alarm.permission.SET_ALARM` permission (install-time, EXT); no exact-alarm access, no receiver, no boot re-arm; survives force-stop and reboot because the clock app owns it (EXT). Not present today (0 hits for `SET_ALARM` or `AlarmClock` in `src-tauri/gen/android`).
- **Risk / grant:** low; the clock app shows what was set. Proposed: a card the user taps to send.
- **Limits:** no callback to the assistant, weak list and cancel, behaviour depends on the installed clock app. Needs a Note 9 row (synthetic data, MC-1666) to confirm the intents resolve without extra UI.
- **Persistence:** none in the app. **Separation:** none.

### C21. Hand-offs to other apps (open link, share, calendar insert, mail draft)
- **Purpose:** let the assistant prepare an action another app completes. **Example:** "Add the meeting to my calendar" opens the calendar's insert screen pre-filled.
- **Platforms:** desktop via the opener plugin (present, `src-tauri/capabilities/migrated.json` allows http/https/mailto/tel); Android via intents (EXT); web via links.
- **Capability:** none new for links and mailto; calendar insert by intent or an `.ics` file needs no calendar permission (EXT).
- **Risk / grant:** a model-chosen URL is an exfiltration channel. Proposed: a card the user taps, never an automatic open.
- **Persistence:** none. **Separation:** none.

### C22. Random numbers and dice
- **Purpose:** fair random choices. **Example:** "Pick one of these three restaurants."
- **Exists:** `rollDice` (`dice.ts:13`, `free`, `toolCapability.ts:151`) for RP only.
- **Platforms:** all. **Capability:** none. **Risk / grant:** `free`. **Persistence, separation:** none.

### C23. Save result as a file
- **Purpose:** write tool output to a user-chosen location. **Example:** "Save this summary as a Markdown file."
- **Platforms:** desktop via the dialog plugin (save dialog allowed in `migrated.json`); Android via the existing save path (not traced); web via a download.
- **Capability:** none new. **Risk / grant:** the user picks the location in the dialog, so no folder grant is involved.
- **Persistence:** the file only. **Separation:** none.

### C24. Ask-the-user choice card
- **Purpose:** a structured clarifying question with options, instead of free text. **Example:** "Which of these 3 files should I edit?" as buttons.
- **Platforms:** all; UI. **Capability:** none. **Risk / grant:** `free`. **Persistence:** the answer is a user turn. **Separation:** per conversation. Relevant once Q0 allows tools.

### C25. Image generation
- Exists for trigger Lua only (`scriptings.ts:723`). Platforms all; capability: a configured image provider; risk: provider cost (BYOK). Listed for completeness; no proposal.

### C26. Location and RP library read
- **Location (coarse):** would need ACCESS_COARSE_LOCATION on Android; the C4 example "weather" needs it or a user-set city. Proposed out.
- **Read access to the user's RP library** (`risu-get*` reads exist for RP and Iris, `irisclient.ts:14-22`): crosses the assistant/RP separation (campaign spec section 2: RP gains no access, and Hybrid has no RP data path). Proposed out.

## 4. Agent-initiated later actions (timer fire, alarm, reminder): separate design question

These need a run-ownership and wake model, not just a tool. Reconciled with #2178's findings: `Agents/stages/hybrid-v2/SUBAGENTS-RESEARCH.md` (PR #2188, branch `claude/subagents2178`, head `50febf3b3`; cited below as **SR** with its section number). SR is itself research with proposals; its recommendations are not maintainer decisions either.

**#2178's headline answer (SR 0, items 1-2):** today nothing can run a model turn without a live app process whose page is loaded. There is no scheduler, alarm, WorkManager job, boot receiver, headless WebView, server-side model loop or child run. A timer or wake-up tool therefore cannot be "a tool that runs later". The only shape that fits today's run model is a **non-model reminder**: a stored time and text, a local notification, and a tap that opens the conversation so the user sends the next turn. A tool that wakes the *assistant* (a scheduled model turn) is SR's background model B3. It needs a new host mechanism on every platform, an Android architecture change (a service-hosted headless WebView or a native run loop) and a maintainer ruling on unattended runs. SR recommends keeping it out of #2177.

Campaign invariants that a "wake the agent" option would reverse, so each needs an explicit maintainer amendment: "do not add ... background network services" (campaign spec line 50); "Never auto-send ... or replay a tool on launch" (A.1, line 77; acceptance V01, line 226); "no background consent or automatic execution" (section 6 C, line 111); and the decision register's "some recurring tasks require confirmation" (line 216). SR 3 notes these are spec text the maintainer adopted as the campaign base, not MC entries.

Answers to this report's twelve questions. **Answered** = SR states it from source; **proposal** = SR recommends it, the maintainer has not decided; **open** = still undecided.

1. **Run owner. Answered.** A Utility/Hybrid run belongs to a conversation (`liveRuns` keyed by run id with its conversation id, `src/ts/process/utility/utilityRuns.svelte.ts:1-40`); the assistant is a property of the conversation record, not of the run. One run at a time comes from the singleton open conversation and the `runId` busy guard (`utilityConversation.svelte.ts:1213-1215`), not from `utilityRuns`, which already supports several runs (SR 1.1, 1.2, 1.7). The owner key for workspace-free tool turns is open sizing decision 12 (`ASSIST-SIZING.md:191`). A run for a conversation that is not open, or while the user is in RP chat, does not exist today; a run started from the open conversation keeps running when the user goes elsewhere (SR 3 B1).
2. **Start with no WebView. Answered: no.** The page owns the run and lives in `MainActivity`; no headless WebView exists; the keep-alive service is `stopWithTask` and `START_NOT_STICKY`, and a start from a hidden page is refused on API 31+ (SR 0 Quick Chat item 2, 1.6). Starting a run with the app closed needs the architecture change above.
3. **Grants of a woken run. Answered for today, proposal beyond.** Once and Session are gone by then (D-20). SR: only tool-free or read-only, no-grant runs are possible unattended; Remember would need a new "allowed unattended" consent level extending the inert approval slot (MC-7980), which is a new trust tier and a maintainer decision (SR 3 B3; Q-B4).
4. **Approval card with nobody watching. Answered for today, proposal beyond.** Today a pending card and its run simply wait; nothing handles hide (negative search) and nothing times out (INFERRED); a reload loses both (SR 1.3). For a hidden but live process, SR proposes releasing the keep-alive after a short bound and posting a "needs you" notification, never auto-approving (Q-B2). Approval cannot be given from a notification (SR 0 Quick Chat item 3).
5. **Deferred injection. Open, consistent with SR.** SR's reminder makes no model call, so the stored text is only shown, never executed. Set-time approval of the exact text, time and recurrence (C4) remains this report's proposal.
6. **Context and output. Answered for the reminder; open for B3.** The reminder's tap opens the conversation and the user sends the next turn (SR 5.1 S1), so it reads nothing and writes nothing on its own. B1 memory eligibility applies only to model output, which a reminder does not produce. For scheduled model runs, SR's example output is a notification with the text (SR 3 B3); where it is stored is not designed.
7. **Background continuation. Answered.** On Android a live hidden process keeps running while the `dataSync` service is up (#2040, MC-11910: 20/20 at 45 s). A Utility/Hybrid run is not covered reliably today: a streamed run registers no in-flight work and a non-streamed run loses the service after a gap over 10 s, so SR proposes slice S0 to register the whole run (SR 1.6, 3 B1-B2; Q-B1). The `dataSync` budget is 6 h per 24 h on Android 15+ and is shared with chat replies (SR 3 B2, 4.4). Desktop: a minimized window keeps running (throttling UNVERIFIED); closing ends every run (INFERRED from Tauri defaults; a PC check would confirm). Kill switch: Stop, plus a proposed Settings switch, default off, for delegation and for schedules (SR 4.1).
8. **Restart and missed fires. Partly answered.** A dead process cannot read store2, so a reminder needs a native copy of due reminders, and either `RECEIVE_BOOT_COMPLETED` or accepting that a reboot loses reminders (SR 0 item 1, 5.1 S1). For scheduled runs SR proposes reporting a missed or failed run once and never retrying in a loop (SR 3 B3). Late fire versus drop versus "missed" for reminders is open.
9. **Delivery mechanics. Partly answered.** Exact alarms need `SCHEDULE_EXACT_ALARM` (denied by default for new installs on Android 14+) or `USE_EXACT_ALARM` (alarm/calendar apps only); inexact alarms or WorkManager can be shifted by Doze (SR 3 B3, 4.4, public Android docs cited there). The exact-versus-inexact choice is an S1 dependency. SR does not consider the clock hand-off (C20), so that comparison stays open (Q1). The list-and-cancel surface is open; SR proposes Settings lists schedules (SR 4.1).
10. **Device scope. Open.** SR does not address a Node-server profile opened from several devices. SR 4.3 proposes a native copy of due reminders; since that copy and the armed alarm would live on one device, a reminder would fire only on the device that armed it unless a design says otherwise (INFERRED).
11. **Time semantics. Open.** Not addressed by SR.
12. **Cost control. Answered as proposals.** For scheduled runs: a per-schedule and a per-day token cap, spend shown in the step row and usage display, schedules cannot create schedules (SR 4.1, 3 B3). A reminder has no model cost. Device signals (C14) as run-policy inputs are not discussed by SR.

**Backup treatment (SR 4.3).** The reminder list is new persisted data. Proposed: fork-only, in store2 and the full `.rtb`, left out of `.bin` with a named warning (MC-774), forward-migrated (MC-350), plus a native copy of due reminders for the alarm path. A restored or imported schedule must not fire until it is re-confirmed on this device (SR 3 B3, parity with MC-12540). No grant or approval is stored with it. This agrees with Q6 option (a).

**Tools that call a model.** A built-in that makes its own model call shares the parent run's rounds and Stop, and under MC-3375 runs without a prompt. SR asks that #2177 add no such tool until Q-S3 (child cost) is answered (SR 0 item 3). None of this report's candidates does so; C25 (image generation) calls an image provider, not the chat model.

**Resulting minimal shape (proposal, not decided).** This matches SR slice S1. A **reminder tool**: the user approves the exact text and time at set time. It needs a native local notification whose tap opens the conversation, a native copy of due reminders, an exact-or-inexact alarm choice, and either a boot receiver or reminders that are lost on reboot. There is no model call and no grant. It is Tier 2 critical, because the list is a new persisted format, and on desktop it fires only while the app runs. The clock hand-off (C20) is the cheaper alternative for plain alarms and timers. Its trade-off: the assistant gets no callback and has no list. Anything that wakes the assistant waits for Q-B4.

## 5. Triage

Value S/M/L; tier per gates (MC-2746); dependencies: Q0 (tools on ordinary turns), WF = workspace-free advertisement, step display and error cap (the part of D2-1 that pure tools need), D2-3 (streaming policy), D1 (folder grants), A1 (assistant identity), B1 (memory), W = #2167 web design, R = #2178 run model (`SUBAGENTS-RESEARCH.md`), Q-B4 = its unattended-run decision. Every row also has the alternative of shipping in workspace runs first, which needs none of Q0, WF or D2-3.

| # | Candidate | Value | Tier / size | Risk | Dependencies | Product or consent flag | Proposed order |
|---|---|---|---|---|---|---|---|
| C1 | Date/time/timezone | L | T1, small | very low | none as prompt text; Q0, WF as a tool | form (Q2) | 1 |
| C7 | Copy button on result cards | S | T1 | low | none | tool vs button (Q3) | 1 |
| C2 | Calculator / units | M | T1, small | low (no `eval`) | Q0, WF | none | 2 |
| C12 | JSON/CSV/regex | M | T1-T2, small | low | Q0, WF; maybe the C13 engine | none | 2 |
| C22 | Random / dice | S | T1 | very low | Q0, WF | none | 2 |
| C20 | Clock hand-off (Android) | M-L | T1-T2 (intent bridge, permission) | low | Note 9 row | new Android permission | 2 |
| C10 | Todo list | M | T2 (new conversation field, UI) | low | Q0, WF | persisted field (Q7) | 3 |
| C24 | Choice card | M | T2 | low | Q0, WF | none | 3 |
| C6 | Notification send | M | T2 (Android bridge, channel) | medium (spam, injected text) | Q0, WF; A1 if per assistant | consent (Q5) | 4 |
| C3 | Timer (app open) | M | T1-T2 | low | Q0, WF; C6 for usefulness; R for "on fire" | what fires (Q4) | 4 (after C6) |
| C21 | Hand-offs (link, share, calendar insert) | M | T2 | medium (URL exfiltration) | Q0, WF | card-only | 5 |
| C23 | Save as file | S | T1-T2 | low | Q0, WF | none | 5 |
| C13 | Ad-hoc Lua eval | S-M | T1-T2 | medium | Q0, WF | `free` or prompt (Q9) | 5 |
| C17 | Image / OCR via vision model | M | T2 | medium (data to provider) | provider support | disclosure form | 6 |
| C11 | Notes | M | - | medium (persistent injection) | B1 | fold into B1 (Q8) | with B1 |
| C16 | File conversion | S | T2 | inherits folder rules | C23, or D1/D3 for grant folders | none | after C23 |
| C4 / C5 | In-app reminder (no model call; SR slice S1) | L (requested) | T2 critical (native Android, new persisted format) | medium | Q0, WF, D2-3, A1, C6, alarm choice, new Android permissions | storage (Q1, Q6) | after C6 |
| C4 / C5 | Wake-up that runs the assistant (SR model B3) | L (requested) | T2 critical, architecture change | high | Q-B4, Android run-host change (headless page or native run loop) | invariants, unattended consent (Q1) | after Q-B4 |
| C9 | Web search / fetch | L | separate | high | W | in #2167 | W |
| C14 | Device / battery | S | T2 (bridge) | low | R (as policy input) | internal or tool (Q11) | with R |
| C18 | Speech | S | UI work | low | none | proposed UI, not tool | - |
| C25 | Image generation | S | - | provider cost | Q0, WF | none | - |
| C8 | Clipboard read | S | - | **privacy** | - | proposed out | out |
| C15 | Calendar / contacts read | S | - | **privacy, permissions** | - | proposed out; insert via C21 | out |
| C26 | Location, RP library read | S | - | **privacy, separation** | - | proposed out | out |

## 6. Questions for the maintainer (AskUserQuestion-ready; recommendations are proposals, not decisions)

Ask Q0 first: Q2, Q4, Q5 and Q9 depend on it.

- **Q0. Tools on ordinary Hybrid turns.** Should a workspace-free Hybrid chat carry built-in tools? This amends the ruled baseline "no grant = tool-free and streamed" (`D1-DESIGN.md` R(1)) and departs from the campaign spec's proposed D2 baseline (line 145; acceptance V07). Consequences of carrying tools on every turn: schema tokens on every request; the Anthropic-format stream may stop streaming on tool turns (INFERRED, section 7); connections whose model rejects tool schemas; plugin body interceptors are suppressed on Hybrid runs but not on workspace-free Utility runs (`utilityConversation.svelte.ts:791-793`); B1's rule against personal LTM in a tool-enabled request (campaign spec line 91). Options: (a) **only in a turn the user switches to tools, as D2 proposes for files (Recommended: keeps the ruled baseline for ordinary turns)**; (b) on every turn; (c) only with a workspace, as today. This is the same decision as #2178's Q-T0 (SR 5.2), which frames it as whether MC-12540's "tool-free" covers file tools only or every tool, and recommends offering read-only built-ins there, with those turns becoming non-streamed through D2-1/D2-3. The two recommendations differ: SR recommends offering them in those turns (if #2177 adds built-ins); this report recommends only in a turn the user switches to tools. Ask one combined question offering both.
- **Q1. Wake-up scope.** What should a "wake-up alarm" do first? (a) **Hand-off to the system clock app (C20), no app background code (Recommended)**; (b) notice-only reminder fired by the app: fixed approved text, no model call (new Android alarm code); (c) wake the assistant to run a model turn in the background (needs Q-B4, an Android architecture change, and amends the campaign invariants listed in section 4); (d) no timer or alarm for now. This is the same decision as #2178's Q-B3, whose recommendation is (b), a reminder that opens the conversation. The two reports differ only on whether the clock hand-off comes first, so ask one combined question, with options (a) and (b) both offered.
- **Q2. Current date/time.** (a) **Prompt text: date, time and zone in every Hybrid/Utility system prompt (Recommended: needs no tool support or D2 work, keeps streaming, and the model cannot skip it)**; (b) a `current_time` tool (only after Q0; its schema rides every tool-carrying request); (c) both.
- **Q3. Clipboard.** (a) **Copy button on result cards, no clipboard tool; no clipboard read (Recommended)**; (b) a write-only tool that prompts; (c) write and read tools that prompt.
- **Q4. Timer behaviour when it fires (app open).** (a) **Notification plus a local message in the chat, no model call (Recommended)**; (b) start a model turn in that conversation (amends the "no automatic execution" invariant); (c) ask each time.
- **Q5. Notification consent.** (a) **One opt-in per assistant, stored as a new device-local consent, with a per-run cap (Recommended)**; (b) reuse the existing reply-notification switch; (c) prompt on every notification.
- **Q6. Reminders and backups.** The text and time are user content; the armed alarm is device state. (a) Content in store2 and the full `.rtb` (MC-774) and left out of `.bin` with a named warning; after a restore, reminders are shown paused until the user re-arms them on this device; (b) content device-local only, never in backups; (c) content in `.rtb` and re-armed automatically after restore. #2178 (SR 4.3, 3 B3) proposes (a): restored or imported reminders do not fire until re-confirmed on this device. This report has no recommendation of its own: it is a persisted-format choice, and options (a) and (c) add a native-readable copy under MC-350.
- **Q7. Todo list storage.** (a) **Stored with the conversation (Recommended)**; (b) in memory for the run only.
- **Q8. Notes vs memory.** (a) **Fold notes into B1 long-term memory (Recommended)**; (b) a separate per-assistant scratchpad.
- **Q9. Ad-hoc Lua snippets.** (a) **Prompt on every call, as `code-run` does today (Recommended)**; (b) `free`, since the sandbox has no I/O; (c) a new once-per-run approval for `code-run` (new mechanism); (d) not offered.
- **Q10. Out of scope confirmation.** Calendar/contacts reading, clipboard read, location and RP library access stay out? (a) **Yes; calendar events only through the user-confirmed insert hand-off (C21) (Recommended)**; (b) reconsider calendar through a user MCP server.
- **Q11. Device signals.** (a) **Internal inputs to the background-run policy only, not a model tool (Recommended)**; (b) also a model tool.

## 7. Evidence, gates and open items

Commands: `git worktree add .claude/worktrees/agenttools2177 -b claude/agenttools2177 origin/main` (HEAD `932479303`); investigator reports `%TEMP%\t2177\inventory.md` and `%TEMP%\t2177\platform.md` (scratch, not committed); inline checks: `Get-Content` of `advertisedFor.ts:20-41`, `scriptPrelude.ts:10-26`, `utilityConversation.svelte.ts:1599-1603`, `ASSIST-SIZING.md:164-166`, `toolAuthorize.ts:532-535,585-587`; `Select-String` on `toolCapability.ts`, `replyNotice.ts`, `AndroidManifest.xml`, the campaign spec; Grep for plan/todo/task tool names in `src` (1 unrelated test hit); `git grep ConnectivityManager` and `SET_ALARM|AlarmClock` in `src-tauri/gen/android`; `git fetch origin claude/subagents2178` (no such ref).

Gates: an independent doc-verifier checked 62 source claims (55 confirmed; 7 corrections, all applied: the streaming citation, the `.rtb` citation, Hybrid's interceptor difference, the approval-slot and root-check steps, the full `free` list, storage wording, scheduler caveats). Gate 2 (senior-advisor, maintainer-required challenge): ACCEPT-WITH-CHANGES with 12 required edits (D2-1 dependency, Q0, Q2/Q9 rationales, grant-mapping limits, Q6, campaign invariants, section 4 questions, card fields, missing candidates C20-C26, small corrections), all applied in this revision. Gate 2 round 2 (fresh doc-verifier): every required edit and correction applied, every re-checked citation holds; its two wording edits (A.1 section name; "proposed" versus "ruled" baseline) are applied. After #2178 landed (PR #2188, `SUBAGENTS-RESEARCH.md`), section 4 was reconciled with it; a fresh doc-verifier checked the changed claims against SR and source: ACCEPT-WITH-CHANGES with 6 edits (C5 pointer, C4/C5 triage rows, Q0 wording, three INFERRED labels), all applied.

Open or UNCERTAIN:
- Anthropic streamed tool handling: INFERRED that its streaming branch handles tools only after the stream (`anthropic.ts`, not read in full); this decides whether Anthropic-format connections lose streaming on tool turns (Q0).
- How a workspace run behaves today on a connection whose model rejects tool schemas (not checked).
- Whether any durable store holds Utility tool result text (only steps are stored per `conversationStore.ts:239-252`).
- `hookEngine.ts` and `approvalJudge*` were not read; a hook may refuse, modify or allow a call.
- `request.ts` image input support per provider (C17).
- Runtime behaviour of Notification, clipboard, speechSynthesis, getBattery and the clock intents on Android WebView and desktop WebViews (EXT; needs a device or PC row).
- Whether chat-trigger Lua runs on the main thread (INFERRED).
- Section 4 items still open after #2178: deferred injection (5, consistent with SR), late fire versus drop for reminders (8), clock hand-off versus app reminder (9), device scope (10), time semantics (11).
