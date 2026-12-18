STATUS: COMPLETE (read-only; one scratch script run, no repo writes)

# #2260 Utility/Hybrid run loop: dependencies and the three hosting options

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/node2260`, HEAD bc637622b. Paths below are relative to it. Labels: V = VERIFIED-FROM-SOURCE (file read), I = INFERRED. No execution of the app.

## Summary (refuted or surprising premises first)

1. REFUTED for (a): an always-open headless Chromium on a Node-served page cannot run the loop today. `utilityAvailable()` is `(isDesktopTransport() || isAndroidTransport()) && getPageStorageMode().kind === 'store2'` (src/ts/process/utility/utilityConversation.svelte.ts:482-483; same gate in src/lib/Utility/utilityGate.ts:12-14). `transportKind()` returns `'other'` unless the Tauri `@tauri-apps/plugin-os` answers android/windows/linux/macos (src/ts/storage/tauriByteTransport.ts:109-122). A Chromium page on the Node server gets `'other'`, so `runSendWith` refuses ("failureUnavailable", :1488-1491) and `getUtilityCompaction`/`compactUtilityNow` refuse. V. This is MC-3370's gate (per Agents/Findings-2026-12-18-always-on-assistant-review.md; I did not re-read MC-3370).
2. REFUTED: "an unattended approval auto-denies". It does not. `askPrompt` (src/ts/alertPrompts.ts:220-251) has no timeout; the only exits are an answer or the run's abort signal (then `cancelAnswer`, 'deny' for tool approval, alert.ts:403-409). With nobody present the run blocks indefinitely. grep of alertPrompts.ts finds no setTimeout/timeout. V.
3. The cap and delete-oldest questions behave differently: with no prompts holder, `activePrompts()` falls back to `DECLINING_PROMPTS` (confirmCap and confirmDeleteOldest return false), utilityConversation.svelte.ts:616,629-631. A run with no page UI mounted therefore stops at the token cap and runs a new conversation unsaved when a limit needs delete-oldest. V.
4. The in-run tool-approval path has no such decline fallback: it always goes through `alertToolApproval`/`alertConfirm` -> `askPrompt` -> the Svelte alert store (toolApproval.ts:114-130). A headless page with no human blocks there. V.
5. MC-12894 text (Decision-Index.md:5555; Findings doc line 66, 94): "needs you" notice, run waits, never auto-approve. The inert slot enforces the code side (below). I did not open the Maintainer-Context entry itself; the heading was not matched by my grep.

## 1. Dependency table (run path)

Run entry: `sendUtility` (:1289) -> `runSend` (:1330) -> `runSendWith` (:1345-1872) -> `requestChatDataMain` (:1771) -> tool loop -> `settleAssistantTurn` (conversationStore.ts:356).

| Module (file:line) | Browser-only dependency | Node equivalent? |
|---|---|---|
| utilityConversation.svelte.ts (2104 lines) | `DBState.db` (Svelte-rune object, imported :6, read :1383), `$state` conversation object, `document.visibilityState` and `visibilitychange` (:1296-1308), `alertToast` via dynamic import (:1572) | Runes: no (needs the svelte compiler plus `.svelte.ts` transform; Svelte runes do compile under Node via vite-node, I). DOM: no (guarded by `typeof document`, so it degrades). |
| runKeepAlive.ts (136 lines) | none itself; injected `begin`, `isHidden`, `onVisibility`, `holdSave`, notify callbacks (:18-28) | Pure; a Node host injects no-ops. V |
| toolLoop.ts | none: imports only `language`, `fillLang`, types, `escapeBidiControls`, `workspacePathTarget` (:1-6); grep for window/document/alert/setTimeout = 0 matches | Yes (pure). V |
| toolApproval.ts:1,114-130 | `alertConfirm`, `alertToolApproval` -> alertPrompts.ts -> `alertStore` (stores.svelte), `performance.now`; `DBState` | alertPrompts imports `svelte/store` + `./stores.svelte` (alertPrompts.ts:1-5): loads under Node, but nobody answers. Needs a different approval transport. V |
| approvalSlot.ts | `TextEncoder`, dynamic `assetHash.sha256Hex` (:160) -> `crypto.subtle` (assetHash graph; I for the exact call) | Node has webcrypto: yes |
| utilityGate.ts | `svelte/store` writable, Tauri transport check (:3,12-14) | Store yes; transport check is the blocker |
| globalApi.svelte.ts `globalFetch` (:1836) / `fetchWithProxy` (:2109) | `window.userScriptFetch` (:1896), `isTauri`/`isNodeServer` branches, `getProxy2Url()`, `fetch` to the server proxy with `risu-auth` (:2114-2125), `beginInFlight` (:1839), `getDatabase()`, fetchLog | Node 18+ has `fetch`, but the page route sends calls to `/proxy2` on the same server (a Node process would call the provider directly, I). `window` use needs a guard. |
| request.ts / provider files (src/ts/process/request/*) | Only 9 DOM-token hits in 3 files, none in the grep of window/document/localStorage/navigator/alert*/Notification/Worker for google.ts, requests.ts, responses.ts (hits were word matches, listing empty). `risuChatParser` import (request.ts:6, used :923,:1060 for key/url template fields). Streaming through `fetchNative` -> `ReadableStream` (globalApi.svelte.ts:3095) | Mostly yes; the import graph is the problem (next table row) |
| secretKey.ts / keyAccess.ts / keyVaultStore.svelte.ts | `$state` (`vaultVersion`), `src/ts/android/keyVault.ts` -> `hostBridge.hostRequest` (Android WebView message channel), `getDatabase()` | No for the vault; plain keys yes |
| secretRef.ts:70-94 | Tauri `invoke('read_env_secret')` or `fetch('/api/env-secret')` with `risu-auth` | Node: `process.env` directly (I); the page route already exists server-side |
| conversationStore.ts / settleAssistantTurn | Page-held list, `assign(list)` into DBState-backed store, `requestSaveNow` hook (:37-48) -> page save loop (store2 commit) | Needs the store2 engine in the server process (see 5) |
| notifyReply / cancelReplyNotification (android/replyNotifications.svelte.ts) | Android host bridge `ReplyNotificationsBridge`, `$state` (:77) | No-op without bridge. V (callHost guarded, :85-90) |
| holdHiddenReplySave (hiddenReplySaveGuard.ts) | `globalApi.svelte` save marks, `beginInFlight` | Page-only |
| pureTools.ts + dice/pureCalc/pureUnits (pureTools.ts:1-3) | none; dice uses `Math.random` (dice.ts:30,85) | Yes. V |
| pureToolsGate.ts | `getModelInfo` only (:1) | Yes (modellist is a big import) |
| workspaceModel.svelte.ts (virtual workspace) | `DBState`, runes, imports toolGrants + scriptApprovals + runServerClients (:1-8) | Page-store dependent |
| Real-folder tools (folderBackend.ts, folderConsent.ts, stdioSpawn.ts, libraryTransport.ts, toolGrants.ts, mcpOAuthSignIn.ts) | `@tauri-apps` `invoke` (16 hits across 7 non-test files in src/ts/process/mcp) | No (MC-8003 rejects a remote file route, per the findings doc) |
| Script tools (scriptTool.ts, script/scriptSandbox.ts) | Lua via `wasmoon` in a browser `Worker` (script.worker.ts); `scriptSandbox.ts:3` says it "runs inside the Worker ... and in Node tests" | Sandbox core runs in Node (tests), the Worker host does not; MC-9732 (Decision-Index.md:4770): "Scripts run in every page that has storage, never on a server" |
| Server MCP clients (runServerTools.ts, runServerClients.ts) | `fetch`, stdio via Tauri | HTTP part yes; stdio no |

## 2. Provider keys at run time

- A model call reads keys through `leaseRequestKey`/`currentKey` -> `readKeyField(getDatabase(), field)` -> `connectionKey(conn)` -> `keyVaultStore.storeKey` (secretKey.ts:29-32,47-61; keyAccess.ts:23-25). V. `getDatabase()` is the page's in-memory DB (DBState), i.e. the page that holds the loaded profile.
- A connection holds a plain `key` or, with `key === ''`, an Android Keystore envelope in `keyWrapped` (keyAccess.ts:13-17; keyVaultStore.svelte.ts:28). On a platform without the vault (`VaultPlatform` 'none'), any envelope "needs re-entry" and is never readable (keyVaultStore :9-11,145). V. So an Android-wrapped key cannot be read by a server-side or desktop-side process; only a typed plain key or a `${NAME}` reference works there.
- `${NAME}` references resolve to server env: `readEnv` -> Tauri `read_env_secret`, or `POST /api/env-secret` with `risu-auth` on a Node-hosted page (secretRef.ts:70-94). V. This is the one key route that already lives in the server environment.
- Who holds the key with no page: (a) the page loads the DB from the Node store; plain keys in the saved profile are readable in the headless page, wrapped keys are not. (b) the Node process would read keys from the store itself or from env, and must implement the unwrap-or-refuse rule (wrapped = unreadable, MC-3074/3076). (c) a woken client holds the key exactly as today.
- Keys travel in each request: the page puts the key in `arg.headers`, `fetchWithProxy` puts them in the `risu-header` (globalApi.svelte.ts:2115-2117). The server never stores them for a run. V.

## 3. Approval and consent with nobody present

- Gate: `decideToolCall` (toolAuthorize.ts:405) classifies, consults the slot (:361-403), else asks `askToolApproval` (:684-686) after `info.toolLoop.onUserWait` (:678-683), which maps to `keepAlive.wait()` (:1525).
- Slot is inert: `activeApprovalSlot()` returns the frozen `NO_APPROVAL_SLOT` ("abstain") with no setter (approvalSlot.ts:44-52); `consultSlot` returns null for it (toolAuthorize.ts:362-365) and the dialog asks. Only `workspace-write` is `autoApprove: true` (toolCapability.ts:61); every other write class is false. A slot approval is also bound to an args hash and audited before taking effect (:376-402). V.
- Reads (`read`, `free`, `folder-read`) never prompt (toolCapability.ts:58-60). So a read-only or pure-tool Hybrid run needs nobody. Any write/delete/code/network-mcp/stdio call blocks on a prompt that only a UI answers (see Summary 2, 4). Stop (abort signal) denies: `askToolApproval` returns 'deny' on an aborted signal (toolApproval.ts:115-117).
- Needs-you notice on Android: `createRunKeepAlive` posts `notifyNeedsYou` when a wait begins while hidden and releases the token (runKeepAlive.ts:59-63,95-103). It only notifies; it never answers. V.
- The prompt exists only in page memory (alertStore); a killed page loses it. (Findings doc E15; consistent with the code, I.)

## 4. What a run persists, and when

- At send: `appendUserTurn` / `createConversation` / `saveUnsavedWhole` before the request (utilityConversation.svelte.ts:1393-1430). `createConversation`'s `addWhole` then `persistGathered`; `saveUnsavedWhole` calls `requestSaveNow` (conversationStore.ts:324-330); `appendUserTurn` only assigns (conversationStore.ts:333-353, no `requestSaveNow` in that function). V.
- At end: `persistSettled` in the outer `finally` (:1461-1485, :1862-1871) calls `settleAssistantTurn` once, however the run ends; it writes content, state, error, capped, and `runSteps` (:1466-1477), then `requestSaveNow()` (conversationStore.ts:375). A killed page never reaches it, so the stored conversation ends on the user turn (shown as "interrupted" by the memory-eligibility classifier, memoryEligibility.ts:52 treats a stopped/failed assistant turn as interrupted; a missing assistant turn is the usual case, I).
- Usage and last prompt are written during the run: `applyUsage` -> `addUsageTo` and `persistLastPrompt` (:1635-1655); checklist via `registerChecklistSink` -> `applyChecklist` (:1530); audit entries flush at run end (:1845). Compaction summaries store when produced (:1735-1751). V.
- Checkpointing: `toolLoop.onStep` already fires per tool step and pushes to `runSteps` and the shown list (:1664-1669). Intermediate checkpointing would be a new write at that hook (an assistant turn with `state: 'streaming'` is deliberately never stored: the settle function is documented "never a streaming one", conversationStore.ts:355). Doing it means a new stored state and a resume rule; none exists today. I.

## 5. Sizing for (b) (port into the Node server process)

Measured with a scratch crawler (`C:/Users/yor42/AppData/Local/Temp/risu-b715/node2260/graph.mjs`, regex over import/export-from/dynamic import; resolves `src/` and relative; skips tests; `.svelte` files counted but not entered). It over-approximates (a regex, no tree shaking) and is a lower bound for files reached through bare-package imports.

- Static transitive closure from utilityConversation.svelte.ts: 589 files, 178,339 lines; 194 files (105,705 lines) contain at least one browser-ish token (window 73 files, document 52, localStorage 24, alertError/alertConfirm/alertNormal 36/18/16, svelte/store 46, Blob 27, crypto.subtle 9, Worker 3, indexedDB 2, requestAnimationFrame 1, visibilitychange 9, @tauri-apps counted in the regex).
- With dynamic imports: 824 files, 295,800 lines; 250 files (135,298 lines) with tokens. Largest hubs reached: `src/ts/storage` 170 files, `src/ts/process` 294, `src/ts/drive` 30, `src/ts/plugins` 27, `src/ts/studio` 46, `src/ts/parser` 13, plus `globalApi.svelte.ts`, `stores.svelte.ts`, `alert.ts`, `database.svelte`, `src/lang/*`.
- Interpretation (I): the closure is large because the engine imports the app singletons (`DBState`, `getDatabase`, `globalApi`, `alert`, `modellist`, storage/store2), not because the loop itself is browser-bound. The loop-specific modules (toolLoop, keepAlive, approvalSlot, capability table, pure tools, prompt assembly, conversation store logic) have almost no DOM use; the browser-only parts are the edges.
- Extractable without duplicating (I): a core of toolLoop.ts + toolAuthorize/toolCapability/approval slot + pureTools + utilityPrompt + conversationStore transitions, with injected ports for (1) key lookup, (2) fetch/stream, (3) approval, (4) persistence/save, (5) clock/keep-alive. `createRunKeepAlive` already shows the pattern (injected deps). `runSendWith` itself does not: it reads `DBState`, `utilityConversation` ($state), `activePrompts`, `getSavedConversation` and `requestChatDataMain` directly (:1383, :1380, :1600, :1771), so it is the piece that would need a split (about 570 lines of straight-line logic, :1345-1872).
- Larger cost than the loop: persistence. The settled-turn write assigns into a page-owned store and relies on the store2 save loop with revision/conflict handling (isSaveLoopParked/Stopped, :62; findings doc E11: a second writer gets a version conflict and pauses). A server-process writer would be a second writer against the same Node store unless it becomes the only one. I.
- Scripts/CBS/Lua in the Hybrid path (V): `runSendWith` and `src/ts/process/utility/**` (non-test) have zero hits for `risuChatParser|parseChatML|runLua|processScript|wasmoon|runScripts`. Character/CBS scripting does not run in Utility/Hybrid. The only Lua is workspace script tools (`listWorkspaceScriptTools`, :1546; `scriptTool.ts`; wasmoon in a Worker, scriptSandbox.ts:21). `risuChatParser` is reached by `request.ts` key/URL template substitution (:923, :1060) via parser.svelte (browser-heavy: 13 parser files in the closure). So under MC-9732 a Node port omits script tools (fixed set: pure + virtual workspace + checklist), and must keep the parser import out or stub it.

## 6. (a) Assumptions of a visible/focused page

- Hard gate first: Tauri transport (Summary 1). A headless Chromium would need a way to report `'desktop'`/`'android'` plus working Tauri commands, which a plain Chromium does not have; the page would need MC-3370 revisited and the gate widened (decision, not mine).
- Visibility: `pageHidden()` reads `document.visibilityState` (:1296); the keep-alive acquires its token only while visible, and a hidden page releases it during waits (runKeepAlive.ts:6-13,49-53). Headless Chrome pages usually report 'visible' (I, not tested), so this is a no-op there; if a platform reports 'hidden', `holdHiddenReplySave` can stall save passes and the guard's own comment says a "frozen page" runs no timers (hiddenReplySaveGuard.ts:14-17). I.
- Timers: the run loop uses a few `setTimeout`s (slot consult 3 s, approvalSlot.ts:41,219). Background throttling (1 s clamps, intensive throttling after 5 min hidden) is a Chromium behaviour; a headless always-visible page is not throttled (I). The save loop and store sync timers were not read.
- requestAnimationFrame / user gestures: in the run path only `performance.now()` guards in alertPrompts (answer guard 400 ms, :24,108,141,238,312); no rAF in process/ or storage code that the grep covered (0 files for visibilityState/visibilitychange/requestAnimationFrame/focus in storage+process non-test .ts under that glob; the glob is narrow, so treat as PARTIAL). Utility notifications use the Android bridge or none; Web `Notification` appears in 1 file of the static closure (not traced).
- Blocking modals: `alertToolApproval`, `alertConfirm`, the cap and delete-oldest `UtilityPrompts` (when mounted through `holdUtilityPrompts`, utilityPromptHost.ts:8) all wait forever for a click. A headless page needs a remote approval channel (a second client answering the alert store) or reads-only runs. Download prompts: not reached by the run path (no download call found in the files read; export code is in the closure but not on the run path, I).
- Other: window-bound services (`window.userScriptFetch`, globalApi.svelte.ts:1896; reply notification host globals, replyNotifications.svelte.ts:53-57) are undefined in plain Chromium and are guarded (I).

## Option summary (no recommendation, facts only)

- (a) blocked by the transport gate and the unanswerable approval prompt; DOM assumptions are otherwise mild. Smallest code change: widen `utilityAvailable()`/`utilityVisible` (decision MC-3370) and add a way for a human client to answer prompts of a run it did not start (new).
- (b) needs a ported core plus a server-side writer to store2, key handling, and a prompt transport; scripts excluded by MC-9732; real-folder and stdio tools unavailable. Size: the loop core is small; the singleton graph (589 to 824 files in the crawl) is the cost unless ports are cut.
- (c) a client woken by a scheduler is today's page run (needs the transport gate, keys, approvals) plus the scheduler and the "needs you" delivery; the unattended-consent level is undecided (findings doc E17, MC-12892).

## UNCERTAIN / observations that would settle them

- Whether headless Chromium on the Node server reports visibility 'visible' and unthrottled timers: run one headless page and log `document.visibilityState` and a 1 s interval drift for 10 minutes.
- Whether the Node-served page's `getPageStorageMode()` reaches `store2` (findings doc E4 says it uses store2; not re-verified here).
- MC-3370 and MC-12894 original entries were not opened; only Decision-Index and the findings doc.
- Crawler counts are regex-based (no TS parser); numbers are indicative, not exact.

## Scratch artifacts (outside repo)

- C:/Users/yor42/AppData/Local/Temp/risu-b715/node2260/graph.mjs
- C:/Users/yor42/AppData/Local/Temp/risu-b715/node2260/graph-rows.txt (per-file token list of the dynamic closure)
