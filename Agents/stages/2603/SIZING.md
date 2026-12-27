# #2603 sizing: the desktop app as a host for scheduled runs that use tools

Date 2026-12-27, source main 160e51bcb. Documents only. Evidence with file and line: `INV-host.md` (host, lifecycle, parts), `INV-caps.md` (what a model may do) and the independent review `sec-r1.md`, whose findings are worked in. Where they differ from this file, this file is the later one; `INV-host.md` missed the desktop folder grants. Nothing was built or run for this sizing. Line numbers are new or changed application lines without tests and are estimates.

Path keys: S = `src/ts/process/utility/schedules`, M = `src/ts/process/mcp`.

## Short answer

- It can be built, and the cheapest useful part is small: tools plus the online MCP servers ticked for the schedule.
- The run would live in the app's own page, which already runs tool-free schedules, also in the Windows tray. No second process, service or lease is needed.
- The permission code is shared with the Node server and asks nobody during a run. What the desktop lacks is the wiring, a report, files and pause.
- The new risk is not the gate but the place: on a Node server a run's files are one folder made for the assistant. On a PC they would be the user's real folders, and a program would have all the user's rights.

## Decisions (2026-12-27, `Agents/mc/desktools.md`)

All four stages are to be built, one after the other. Issues: A #3045, B #2679, C #3046, D #3047. A (MC-17051, also in the tray MC-17052), B with a warning and permanent folders only (MC-17053, MC-17056), C (MC-17055), D with a tick on the schedule's card as the permission (MC-17054). Section 4 says "if built" and "the maintainer's choice" as it stood when the questions were asked.

## 1. Today on the desktop

A schedule marked for tools is never run. It is skipped before any claim (`tools-marked`, S/scheduledRun.ts:1342), and the card offers no tool switches because `scheduleToolHost` is true only on a Node page (S/scheduleToolHost.ts:10). So this concerns schedules that came over from a Node installation.

| State when due | Schedule with tools | Schedule without tools |
|---|---|---|
| App open | skipped, a 5 s toast says that this device can't run tools; Settings shows only "Last: skipped" | runs, reply in the conversation |
| In the Windows tray, or minimised | the same; the toast appears in a hidden window | runs (tray: from the measured page state; no scheduled run itself was measured) |
| Started at login into the tray | the same | runs; if an update is offered at that start, only after its question is answered |
| App closed | nothing; the latest time is recorded as skipped at the next start | up to 15 minutes late it runs at the next start, later it is "missed" with Run now |
| PC asleep | as closed, after waking (inferred) | as closed (inferred) |

macOS and Linux: whether a hidden window counts as visible is not known. If not, nothing runs until the window is shown, as today.

## 2. What of the Node solution can be used

| Part | Desktop |
|---|---|
| Permission decision for each call, policies refuse / skip / notify, limits, day tokens, run caps | unchanged (`M/unattended.ts`, `M/toolAuthorize.ts`, claim port) |
| The schedule's own permission record and its hash | unchanged; `consent/schedule-state.json` already holds the same shape |
| Tool loop (`S/unattendedRun.ts`) | unchanged behind `loopFor`; must be connected at the desktop start |
| Picked online MCP servers (`S/runServices.ts`) | shared, but it asks the Node server for its abilities; the desktop needs its own answer (its native fetch path exists) |
| Tool log | `consent/tool-audit.json` is shared. File changes and calls to a picked server are written before they happen. File reads, built-in tools and sub-tasks are not logged |
| Report | what was refused, and per server the tools called, how often, failures and the amount sent (MC-16193, MC-16195), are made only in the Node delivery path; the desktop stores the reply text only |
| Files | the run looks up the Node assistant folder only. The desktop already has folders granted to an assistant, with rights, a saved "always", a native check and Undo (`M/folder/folderGrants.ts`), and the shared permission code already handles them. Scheduled runs get none by the scope cut MC-14949; its follow-up is #2679 |
| Pause, answer, going on | the page logic is mostly shared; the store of waiting calls (`server/node/schedulePauses.cjs`) and the landing of the reply exist only on the server |
| Runner page, pairing, lease, outbox, heartbeat | not needed: one app, one page, one runner |

The main work is in one place: `seams.nodeRunner` stands for three things at once (may use tools, how the reply is delivered, may pause). It must be split.

## 3. Where a run lives and what gets in its way

In the page of the desktop app, started by the existing runner, one scheduled run at a time.

| Event | What happens | New work |
|---|---|---|
| User works in another conversation | both go on | none |
| User writes in the same conversation | refused as busy while the run works; a due run waits up to 15 minutes | none |
| Window closed to the tray | the run goes on (Windows) | none |
| Quit, crash, shutdown | the run is lost, recorded as failed (interrupted) at the next start and never repeated. Calls already made stay made; the tool log lists file changes and server calls | the notice of MC-16196: which servers and tools were called, results not known. Its code (`reportRunServers`) stops on any page that is not a Node page |
| Sleep | the request fails or the run's minutes end (inferred) | none |
| Second window | there is none: a second start shows the first window | none |
| App update | offered only at the start, before schedules begin | none |
| Restore of a backup | ends the run and turns schedules off until confirmed again; folder grants are cleared too | none |
| The same schedule turned on on a Node server and on the desktop | runs on both. Each device needs its own confirmation, so the user did this | one line on the card |

## 4. What a model may do while nobody watches

Who could steer the model: text it reads, mainly replies of an online MCP server, files in a folder, and web results of the model provider's own search. All rows assume such a hostile text.

| Class | Node server today | Desktop: who allows it and when | Worst realistic result | Least restrictive safe answer |
|---|---|---|---|---|
| Built-in small tools, sub-tasks | "May use tools" on the schedule | the same switch | tokens up to the limits | as on Node |
| Online MCP servers | "External services" (MC-15072) with servers ticked per schedule (MC-16190); every tool of a ticked server, no question per tool (MC-16191), with its stored key or sign-in; a changed server must be ticked again (MC-16194) | the same ticks | a ticked server that can send or delete does so; what the run knows goes to that server | as on Node. A server in the home network works only with a permission given before (for that server, or the app-wide switch); a server on this PC itself needs none; a run never asks |
| Files | the assistant's own server folder, "File operations" on the schedule, "Always" for changes, Undo, at most 20 changes (setting), no programs or scripts, no delete | the folders granted to the assistant on this PC, with their saved rights, "Always" for changes and the separate allowance for new files, narrowed by "File operations". Without "Always" a folder with the allowance still gets new files | reading: private documents of a granted folder reach the model provider and, together with a ticked server or the provider's own web search, those too; the log does not show which files were read. Changing: per run up to the change limit (20, at most 50) plus up to 50 new files for each folder with the allowance. A changed project file (for example `package.json`) can do harm later, when the user builds the project. Undo exists only while the copy is kept: the newest 50 changes, 50 MiB, 30 days, for all folders and chats together. A daily run with 20 changes pushes out its first Undo copies on the third day | allow with the existing grants. The card warns in one line when files are on together with an online server or web search, and states the true limits of changes and Undo (warn, MC-8040). Whether the new-file allowance and folders allowed only for this session count is the maintainer's choice |
| Programs (stdio MCP) | none in scheduled runs; pages only, behind a server setting and a yes for each program (MC-16890, MC-16891), with basic environment variables only | needs its own opt-in, off by default (MC-14241) | everything the user can do on the PC. A file-server program ignores the app's folder rules, floor and Undo. The program also receives the app's whole environment on the desktop (tauri-plugin-shell 2.6.0), unlike on Node. `npx` can fetch a newer version at each start | if built: ticked on the schedule's card, which shows the exact command; that tick is the yes, for this schedule only. Today's remembered yes belongs to one workspace (`M/stdioApproval.ts`), and a scheduled run never has a workspace, so it cannot be used as it is. A run asks nothing: a program that is not ticked, or changed since, is left out and reported |
| Plugins | none: no plugin tools; plugin models are refused on the runner | no plugin tools either. A plugin model gets no tools and no server is opened for it (to be built in A) | a plugin already has the page's reach; a schedule adds nothing | same as today |
| Delete, code, memory, characters, reminders, new schedules | refused | refused by the same code | none | as on Node |
| The provider's own web search | follows the global model setting, also without tools | the same as today | search words can carry parts of the conversation (inferred) | unchanged; not part of this ticket |

Restrictions weighed against MC-8040: the desktop adds none that Node lacks, except that a schedule cannot use programs until they get their own opt-in, which MC-14241 already rules. The warning for files plus a server is a warning.

Older findings: G1-3 (a question waits behind an unread notice) and G1-4 (a program question can never make progress) are still true in the code and are unreachable today. Both vanish because a run never asks to start a program: MC-16192 (2026-12-24) already rules that a scheduled run leaves out a local program and reports it. It is later and more specific than MC-13572, where such a question parks.

## 5. Stages

| Stage | Content | Files | Lines | Tier |
|---|---|---|---|---|
| A | Tools and ticked online servers on the desktop: split the runner seam, connect the tool loop, desktop answer for servers, card and texts, the report on the reply and the staying notice of a run without a reply (MC-16193, MC-16195, MC-16197), the notice after a run was cut off by a quit or crash (MC-16196; `reportRunServers` is Node-only today), reason in Settings, one Windows notice for "notify", sub-task tokens counted for the conversation. A schedule set to "pause" refuses and reports until C. The report must stay on the reply or wait until the window is shown: a toast in the tray is likely lost (inferred) | `scheduledRun.ts`, `scheduledRunBoot.ts`, `scheduleToolHost.ts`, `runServices.ts`, `scheduleToolReport.ts`, `runNotices.ts`, `runCopy.ts`, `unattendedRun.ts`, `ScheduleRunCard.svelte`, languages | 450 to 650 | 2 (security enforcement) |
| B | Files through the assistant's granted folders: the scheduled half of #2679 | `unattendedRun.ts`, `runScope.ts`, the grant part of `utilityConversation.svelte.ts`, card, Undo from the report over several folders, the sentence "Folder access works in chats only." (`helpChatsOnly`, 8 languages) | 450 to 800 | 2 |
| C | Pause and ask on the desktop: local store `consent/tool-pauses.json`, answer window, Windows notice, going on after the answer | `pausedCall.ts`, `nodePauses.ts`, `pauseAnswer.ts`, `pauseWatch.ts`, `scheduledRun.ts`, new store | 750 to 1400 | 2, new saved file (MC-350) |
| D | Programs in scheduled runs, as in section 4 | `runServices.ts`, `workspaceStdio.ts`, `stdioApproval.ts`, `advertisedFor.ts`, `mcp.ts`, `toolAuthorize.ts`, `unattended.ts`, `scheduleState.ts`, card | 300 to 600 | 2, new kind of saved yes |

Order: A, then B. C needs B, because only file changes can pause. D needs A.

Smallest useful first stage: A. Built-in tools alone would be about 100 lines less and hardly useful.

Saved data: A and B add no new file or shape; 0.1.5 skips such a schedule as today. C adds a file that 0.1.5 ignores (inferred). D adds a new kind of saved yes, which a restore must clear.

Before A is accepted, one check on Windows: a scheduled run that falls due in the tray and one while minimised.

Not worth building: running while the app is closed or waking the PC (tray and start at login cover it, and the Node server exists for always-on); a second process or service; a guard for several windows; tools from plugins; deleting files.

Overlaps: #2611 and #2570 (worktree schedsteps) change the runner and the outbox; A starts after they merge. A run starts in the tray without #2580, because on Windows a hidden page counts as visible; #2580 would be one way for A to know that nobody sees a toast. #2679 also covers sub-tasks, which B leaves there.
