DONE: the desktop can host tool runs, but not by flipping one gate (the tool loop, delivery, reports, files and pause are tied to Node).

# INV-host, issue #2603 question set HOST

Snapshot: worktree desktools, main 160e51bcb. Read only. No builds, tests, servers or pnpm were run.
Labels: READ = I opened it. INFERRED = reasoning from READ code. REC = a repository record I read, not re-measured.
Paths: `S/` = src/ts/process/utility/schedules/, `run.ts` = S/scheduledRun.ts.

## Summary, premises first

| # | Premise | Verdict | Evidence |
|---|---|---|---|
| P1 | Nothing runs while the desktop window is hidden to the tray (MC-14723 reads as undecided/unbuilt) | REFUTED for Windows. The only gate is `document.visibilityState !== 'hidden'`, which stayed `visible` in the tray, so the runner fires there today | run.ts:2094, :2273 READ; Agents/stages/2667/H1.md:19-23 REC (timers and a reply measured; a scheduled run itself was not, so that step is INFERRED) |
| P2 | Several desktop windows (windowHost) need a page-wide guard | REFUTED. windowHost is list virtualisation; one webview `main`; single-instance plugin | src/ts/windowing/listWindow.ts:7 READ; lib.rs:983 READ; no non-test WebviewWindowBuilder (grep) |
| P3 | The desktop uses the native claim port | REFUTED. Native port is Android only; desktop uses the state-file port | S/scheduledRunBoot.ts:530-533 READ |
| P4 | A desktop backend can just supply the Node seams | REFUTED. `seams.nodeRunner` is one bundle: it enables tools AND switches delivery from writing the conversation to the outbox AND carries pauses | run.ts:1342, :1574-1578, :1784, :1929-1937, :1616-1619 READ |

## 1. Desktop today, a `run` item with `tools` that falls due

Path: scheduledRunBoot bootPage (kind `tauri`, not android) -> bootStateFile -> createPageScheduledRunner -> pass -> handleDue -> staticReason answers `tools-marked` -> record `skipped` before any claim, request or lateness check.
(S/scheduledRunBoot.ts:513-533, :178-185; run.ts:1341-1344, :1421-1428 READ.) Skips that rank earlier: paused, conversation, assistant, preset (run.ts:1329-1340 READ).

What the person sees for `tools-marked`:
- Toast (info, 5 s): en.ts:5183 "Scheduled run skipped: this device can't run tools. Turn off "Use tools" for the run." (S/runCopy.ts:169; S/runNotices.ts:201; src/ts/toast/toastHost.svelte.ts:40 READ).
- Settings > Scheduled runs row: "Last: skipped <when>" (en.ts:5334) with NO reason (S/runCopy.ts lastLine READ).
- No OS notification is posted by this path (runNotices posts toasts only, READ). Three or more at once collapse to a count summary with no reason (runNotices.ts `postBucket`, SUMMARY_FROM=3).
- No "Run now" for it: `tools-marked` is not in RUN_NOW_SKIP_REASONS (S/scheduleLedger.ts:212, :220-225 READ).
- en.ts:5298 `prepareRefusedTools` belongs to the prepare-refused event (S/schedulePrepare.ts:313-315, the native/Android copy path); I did not find a desktop emitter.

| State | tool item: what happens, when | tool-free item | Label |
|---|---|---|---|
| Open, visible | skipped at the due time; toast at once; row line | runs: user turn + reply written into the conversation | READ |
| Hidden in tray | same, at the due time. Toast is "visible" to the code, so it posts into the hidden window and likely expires unseen | runs at the due time | gate READ; hidden=visible REC; toast unseen INFERRED (I found no pause-while-hidden in toastHost) |
| Minimised | same as tray | runs | wry 0.58.2 webview2/mod.rs:1383 skips WM_SIZE minimised and calls no SetIsVisible there (READ); H1.md:22 says the page cannot tell it is minimised (REC, no minimised row in its tables). INFERRED |
| Login start, tray choice on (window created hidden) | as tray | runs | desktop_shell.rs:476-488 READ; H1.md:29 REC (page boots, timers run). Runner itself INFERRED |
| Login start, tray choice off | window is shown; as "open" | runs | desktop_shell.rs settle_start READ |
| Login start with an update offered | runner does not start until the update question is answered (the boot awaits it first); in a hidden window nobody sees it | same | src/ts/bootstrap.ts:302 awaits checkRisuUpdate before :678 starts schedules READ; hidden-dialog effect INFERRED |
| Closed (default close = exit, desktop_shell.rs:229-236, :369) | nothing at the time (no OS task). Next open: only the latest due slot is recorded `skipped: tools-marked` (not `missed`), toast then | latest slot `missed: late` if more than 15 min late, else runs; toast "Scheduled run missed" (en.ts:5180), row "Last: missed", Run now offered | run.ts:1424 before :1436; S/scheduleDue.ts dueSlot; S/scheduleGrace.ts READ |
| PC asleep | timer fires after resume, then as "closed" | as "closed" | INFERRED. No power/resume handler found (grep of src-tauri/src). Not measured; hours in tray, battery, locked screen also not measured (H1.md:23 REC) |
| macOS / Linux hidden | unknown: if the webview reports `hidden`, pass returns and records nothing until visible | same | NOT TRACED |

The switch text on desktop says "while the app is open" (en.ts:5175 READ).

Can the card turn tools on on the desktop? No. `scheduleToolHost()` is false unless store kind is `node` (S/scheduleToolHost.ts:7-20 READ), so `fullControls` is false and a new run has no tool controls (ScheduleRunCard.svelte:153, :395 READ).
An item already marked `tools` (e.g. brought in from a Node install) shows one switch "Use tools" that can only be turned off, with en.ts:5370 "This device can't run tools, so this run is skipped here until you turn this off." (card:154, :455-463 READ).

Arm: an unarmed tool item still reports `tools-marked`, not `needs-confirmation` (run.ts:1342-1346 READ).

Does the runner run while hidden (isVisible, MC-14723, #2580)? Yes on Windows (P1). MC-14723 is `Kind: scope cut` ("deciding and building whether runs fire while the window is hidden to the tray"). #2580 is OPEN: its body says hiding the window does not mark the WebView2 page hidden. MC-14722 (Maintainer-Context ~58705) records the same from source. So a tool run built on the current gate would also run in the tray; whether it should is not decided by any record I read.

## 2. The Node solution, part by part

Class: HI = host-independent TS. SEAM = behind a seam a desktop could fill. NODE = tied to Node (server file, or TS that checks Node). Line counts are `wc -l` of the whole file.

| Part | Files (lines) | Class | A desktop backend must supply | New lines (INFERRED estimate) |
|---|---|---|---|---|
| Tool-host gate | S/scheduleToolHost.ts (81) | NODE checks | a Tauri answer for tools, files, pause, servers | 20-40 |
| Card controls | lib/Utility/ScheduleRunCard.svelte, ScheduleRunServices.svelte | HI UI, NODE words | desktop wording: en.ts:5368 says "on this server"; new keys + 7 locales | 10-20 per locale |
| Authority row on the arm | S/scheduleState.ts (620), runCommands.ts (1198) | HI. Tauri already stores `consent/schedule-state.json`, durable key (tauriDurableWrite.ts:53) | nothing | ~0 |
| Arm hash | S/scheduleArmHash.ts (74) | HI (auth rides beside the hash) | nothing | 0 |
| Approver / exception policy | mcp/unattended.ts (199), toolAuthorize.ts (1363) | HI; `approve` hook is a seam | nothing for deny/skip/notify | 0 |
| loopFor / unattendedRun | S/unattendedRun.ts (234) | HI behind `loopFor` seam; files branch NODE | wire `loopFor` for Tauri at boot; change run.ts:1342 condition | 30-60 |
| Pure and sub-task tools | runScope / turnScope | HI | nothing | 0 |
| runServices (picked HTTP MCP servers) | S/runServices.ts (617), mcp/runServerClients.ts (299) | HI except caps: `nodeLibraryCaps()` null off Node, so every server is `unreachable` (:308 area, network/untrustedFetch.ts:182-193). `libraryNativeFetch` already has a Tauri path (:100-115) | a Tauri caps branch; private-address consent answer instead of `privateProxy` | 40-100 |
| Stdio programs | server/node/mcpPrograms.cjs (952) | NODE; unattended run offers none today (scope has workspaceId null; services are HTTP) | out unless wanted; then spawn consent (2323 DESIGN G: G1-3, G1-4) | not estimated |
| File operations + folder | S/unattendedRun.ts + utility/runScope.ts:78-83, nodeWorkspace/nodeWorkspace.ts:27-47 | NODE: the ASSISTANT folder exists only on a Node page (folderBackendNode.ts:57-70). Desktop has conversation workspaces (Tauri folder backend), and the runner refuses a conversation with a workspace (run.ts:1332) | a new desktop "assistant folder" concept (pick, consent, undo scope, card) | 800-1500, very uncertain |
| Change limit per run | mcp/folder/folderTier.ts:205 | HI (app store key) | only matters with files | 0 |
| Undo | mcp/folder/folderUndo.ts; S/scheduleToolReport.ts:245-258 uses Node workspace keys | engine HI, lookup NODE | keys for the desktop folder; with files only | in files row |
| Caps (tokens, minutes, runs/day) | S/scheduleClaimPort.ts (614), scheduleLedger.ts (248), run.ts timers | HI | nothing | 0 |
| Exception report | record built only for Node (run.ts:2038-2046, returns when `node === undefined`); page path run.ts:1938-1958 stores text only; shown via nodeIntakeHost.ts (237) / nodeOutboxDrain.ts (211) | NODE delivery; toast code in scheduleToolReport.ts (328) is HI but `reportRunServers`/`reportRunChanges` return unless `isNodeServer` (:199, :300) | a report path on the direct write: denial toast, something durable if it must survive a hidden window | 150-300 |
| Outbox landing | server/node/scheduleOutbox.cjs (811) | NODE; desktop writes the conversation itself | not needed for a tool run; needed in some form for pause landing (below) | 0 |
| Pause create/list/claim/finish | server/node/schedulePauses.cjs (909); S/nodePauses.ts (76), pausedCall.ts (636) | `NodePauseSeams` is a SEAM but reachable only through `nodeRunner` (P4); pausedCall imports the Node transport | a local store (design: `consent/tool-pauses.json`), 8-entry/1 MiB limits, expiry, CAS, restore discard | 400-700 |
| Answer window and notice | S/pauseAnswer.ts (217), pauseWatch.ts (191), pauseNotify.ts (90), pausedQuestions.svelte.ts (131), PausedCallStep.svelte | UI mostly HI; pauseAnswer/pauseWatch import nodeRunnerTransport directly, grants from nodeWorkspace | a transport seam; an OS notice for a hidden window | 150-300 |
| Continuation | S/runContinuation.ts (267) HI; run.ts resume/goOn/continueRun (:652-1297) typed on `node` | SEAM + NODE landing | landing writer that appends to the conversation instead of `finish(header, body64)` | 200-400 |
| Process parts | server/node/scheduleRunner.cjs (1401), scheduleRunnerBinding.cjs (459), scheduleLease.cjs (534), scheduleState.cjs (571), S/runnerPage.ts (343), nodeRunnerPoll.ts (136), nodeRunnerTransport.ts (278) | NODE | not needed: the app is the runner; single instance replaces the lease | 0 |

Rough totals (INFERRED, app code without tests; no design was made):
- Pure + sub-task tools only, deny/skip/notify, with a report surface: about 250-450.
- Plus picked HTTP servers: about +50-100.
- Plus file operations: about +800-1500.
- Plus pause (files-only feature today: the card offers it only with `filesHost`, card:146, so it implies the files row): about +800-1400.

Earlier record: 2323 DESIGN G and H (:269-290) filed a later "desktop Tauri unattended tool host" ticket (`unattended-design-P1`, scope cut) carrying spawn consent, G1-3 and G1-4; DESIGN B (:106) puts desktop pauses in `consent/tool-pauses.json` only if desktop gets a host.

## 3. Concurrency and interruption on the desktop

| Topic | Today | Label |
|---|---|---|
| One runner | module singleton `started` in scheduledRunBoot (:50, :148-160); one webview; single-instance plugin; claim = a step on the state-file chain with owner {host:'desktop', incarnation, instance}; one claimed run per pass | READ |
| Second window / quick chat | quick chat reshapes the same main window; a second launch only reveals it (lib.rs:983-998) | READ (lib.rs); quick_chat_window.rs not opened |
| Quit / close with exit | Rust hides, asks the page to flush, exits on confirm or after 10 s (desktop_shell.rs:34, :393-406; quitHandshake.ts). The handshake does NOT abort scheduled runs | READ |
| Run cut off by exit, reload or crash | ledger stays `claimed`; next boot `resolveAbandonedClaims` sees another incarnation -> `failed: interrupted` (scheduleClaimPort.ts:513-545; scheduleLedger.ts classifyClaim :112-127). Toast "Scheduled run failed"; the run count stays spent; the slot is never retried | READ |
| What the cut run leaves | the appended user turn (already marked for save) with no reply. For a tool run, calls already dispatched stay done and nothing durable on the desktop path lists them | turn: run.ts:1584-1590 READ; rest INFERRED (audit log not traced) |
| Close to tray | run continues (P1) | INFERRED |
| App update relaunch | the check and install run at boot, awaited before schedules start, so an update relaunch cannot cut a run of that page life | READ (bootstrap.ts:302 vs :678; update.ts:286-345) |
| `.rtb` / `.bin` restore | disarm step clears arms and aborts runs with cause `restore` -> `failed: interrupted`; desktop then relaunches (drive/restoreReload.ts). Runs need "Turn on again"; a tool item then reports `tools-marked` again | scheduleRestoreClear.ts header + scheduleClaimRegistry.ts:74-76 READ; importers: storeRestore, rtbRestoreInstall, rtbBootRestore, backuplocal, recoveryController (grep) |
| Sleep / resume during a run | no handler; minutes timer or a request error would end it | INFERRED, NOT TRACED |
| User writes in the same conversation during a run | refused `busy` (utilityConversation.svelte.ts:1854, :1936); other conversations are free. If the conversation changes anyway the run ends `conversation changed` (run.ts:1938). A run due while the user's reply is live waits (`busy`), then `missed: busy` after 15 min | READ |
| Deleting the conversation mid-run | confirm says it is running (:3169) | READ (line only) |
| Prompts during an unattended tool run | unattended decisions never open the dialog (toolAuthorize.ts:232-239) | READ |

A desktop pause would add a new case: a resume hold lives only in page memory (nodePauses.ts `hold`), and on Node the server record carries it across runner restarts; a desktop store would have to do that itself (INFERRED).

## 4. New persisted state and published readers

v0.1.5 = 038304591 (2026-12-25, tauri.conf version 0.1.5); main is 373 commits ahead (git rev-list).

| State | New? | What v0.1.5 does with it |
|---|---|---|
| `consent/schedule-state.json` arm `auth` {tools, files, services?} | No new shape; desktop would start writing it | reads it (armAuthOf includes services, READ via git show); arm stays valid; desktop 0.1.5 still skips the item as `tools-marked` (its scheduledRun.ts:372-373) |
| Schedule item `tools`, `onException`, `pauseHours` in the database (travels in `.bin`/`.rtb`) | exists | `tools` and `onException` checked; `pause` reads as `deny` (0.1.5 scheduleRunRule.ts:68); `pauseHours` not referenced there |
| `consent/tool-pauses.json` | New; no code in the current tree or in v0.1.5 (git grep: only 2323 records) | ignored as an unknown file (INFERRED; I did not trace every consent-folder sweep). Needs adding to isDurableKey (tauriDurableWrite.ts:50-54) and to restore discard; never in `.bin`/`.rtb` (2323 DESIGN:107) |
| Ledger `failed: paused` | exists on Node | v0.1.5 has no pause: would show "Last: failed" (INFERRED) |
| Desktop assistant folder consent + undo journal | New, only with files | NOT TRACED |
| A durable denial/changes report on desktop | New, only if chosen | unknown format |

## Load-bearing risks for whoever designs this
1. P4: splitting `nodeRunner` (tools / delivery / pauses) touches the runner's critical paths (commit order, claim/settle).
2. P1: the desktop's "hidden" handling does not work on Windows; any "attended vs unattended" or "resident run" rule cannot use `visibilityState` (needs #2580).
3. The toast is the only place the reason appears, and it can expire in a hidden window.
4. On the direct-write path there is no record of what a tool run did or was refused if the app exits mid-run.

## Not traced
macOS/Linux visibility; real minimised, sleep, battery and hours-long tray behaviour; reply notifications of a scheduled run (keep-alive `utility` token) on desktop; tool audit log retention on desktop; quick_chat_window.rs; consent-folder sweeps; Windows logoff/shutdown; plugin-model tool runs on desktop.
Observation that would settle P1 fully: one unattached Windows run with a scheduled `run` item due while in the tray and while minimised.

## Escalation
Not required. The only unsettled runtime point is the minimised/sleep behaviour above.

## Scratch artifacts
This file only.
