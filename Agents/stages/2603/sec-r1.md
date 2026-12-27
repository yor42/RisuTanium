[REJECT]

# #2603 sizing, independent challenge, round 1 (desktools-sec-r1)

Snapshot: worktree desktools, HEAD 160e51bcb, plus untracked `Agents/stages/2603/` and `Agents/mc/desktools.md`. Read-only source trace. No build, test, server or app was run, so nothing here is runtime evidence.
Paths: M = `src/ts/process/mcp`, S = `src/ts/process/utility/schedules`, U = `src/ts/process/utility`.

## Summary

- The direction, the stage order and most of section 4 hold against source. No genuine danger was found that would forbid stage A.
- Two rows of section 4 cannot go to the maintainer as written:
  - F1: the Files row understates how many files a run may change, and promises an Undo that the desktop does not keep for all of them.
  - F2: the Programs row proposes a condition that no scheduled run can ever meet.
- Both are text fixes in the sizing. Neither changes the stage split.
- The other findings are EDITORIAL. Four choices need a maintainer answer that the sizing does not name (see "Maintainer questions").

## Findings

### F1 SUBSTANTIVE: the Files row gives a wrong upper bound and a wrong Undo promise

- Class: defect. Follow-up: fix-in-this-PR. Plan-level: yes (section 4 row "Files", SIZING.md:68; section 2 row "Files", :38).
- Contract: brief point 2 (no sentence of section 4 is false); MC-14945; MC-12923.
- The sizing says: changes go "up to the limit of files changed, each with Undo", with the saved rights and "Always".
- Source, limit:
  - A granted folder can also carry its own allowance for new files. It is a second authority beside "Always". `decideToolCall` consumes it before the file-changes tier (M/toolAuthorize.ts:927-968) and returns without calling `reserveFolderCover` (:1025). MC-14945 rules exactly this: it never spends the shared count.
  - The allowance is 1 to 50 per folder and per run (M/folder/folderGrants.ts:375; native `AUTO_CREATE_MAX`, src-tauri/src/folder_fs/grants_file.rs:61). A run opens up to 32 folders (folderGrants.ts:379).
  - Nothing in this path looks at `unattended`. The gate passes `folder-write` by address and class only (M/unattended.ts, `unattendedGate`).
  - So the bound is the change limit (default 20, at most 50) plus up to 50 new files for every folder with the allowance. A folder without "Always" still gets new files.
- Source, Undo:
  - A copy is required when the change is made, but the journal keeps at most 50 changes, 50 MiB and 30 days (M/folder/folderUndoPlan.ts:21).
  - On a Node server that cap is per workspace. On the desktop it is one cap over the whole journal (M/folder/folderUndo.ts:325-327; `conditionalWrites: false` in src/ts/storage/store/tauriFilesStore.ts:182).
  - Oldest entries go first, and a running run's own entries are not protected after they land (`protectedNow`).
- How a user gets there: normal use. A daily schedule with 20 changes has lost part of the Undo of its first run after the third (60 changes against 50). One run over two folders with the default allowance of 20 each plus 20 covered changes makes 60 changes and evicts its own first ones. It also evicts the Undo of changes the user approved in chats.
- What is lost: nothing beyond what the user allowed, but the maintainer would decide on a false bound for the user's real files.
- Closure:
  - The row states both counts, that the new-file allowance works without "Always", and that Undo lasts only while the copy is kept (50 changes / 50 MiB / 30 days for all folders together).
  - The row says whether the allowance counts in scheduled runs (question Q1).
- Least restrictive answer still fits: allow, with true numbers. The product text already says "while its Undo copy is kept" in one place (`toolApprovalAssistantChangesNote`, src/lang/en.ts:4845).

### F2 SUBSTANTIVE: "a remembered yes for exactly this command" cannot exist for a scheduled run

- Class: defect. Follow-up: fix-in-this-PR. Plan-level: yes (section 4 row "Programs", SIZING.md:69; stage D, :85).
- Contract: MC-14241 (execution needs its own opt-in); MC-16891 (the yes is given "for each workspace").
- Input: any stdio library server ticked on a schedule.
- Source:
  - A remembered yes is stored under `ws:<workspace id>` plus the spawn hash (M/stdioApproval.ts:391). It is not "for this command" but "for this command in this workspace".
  - A schedule whose conversation has a workspace is always skipped (S/scheduledRun.ts:1332 and :1551), and the run is built with `workspaceId: null` (S/unattendedRun.ts:133).
  - A stdio call without a bound workspace is refused before admission (M/workspaceStdio.ts:323-325).
- Predicted outcome: as proposed, every program is always "left out and reported". The other reading, that a yes given in some workspace counts for a schedule, moves a consent to a place the user was not asked about.
- Closure: the row says whose yes it is. Either the tick on the schedule card shows the exact command and is itself the yes (stored for this schedule), or a yes from any workspace counts. This is question Q2.
- The rest of the row holds:
  - Not reachable today: `scheduledRequestRest` sets `tools: []`, so `getTools` never runs, and the gate answers `class` for stdio.
  - Whole app environment: tauri-plugin-shell 2.6.0 `commands.rs` `prepare_cmd` calls `envs(env)` with no clear when `env` is given; `spawnStdioClient` always gives it; Cargo.lock pins 2.6.0.
  - The app's folder rules, floor and Undo do not apply to a program.

### F3 EDITORIAL: "Record of every call" is false for file reads and built-in tools

- SIZING.md:36 and the quit row of section 3 ("the tool log lists them").
- `decideToolCall` returns `GO` with no log entry for every class that does not prompt (M/toolAuthorize.ts:773). `folder-read` is one (M/toolCapability.ts:60), and so are the pure tools and sub-tasks.
- File changes and calls to a ticked server are logged first and awaited (:637, :954, :1029). That part is true.
- Consequence for section 4: after a run that read private files and called a server, the log shows the call and not which files were read. Say so in the Files row.

### F4 EDITORIAL: the row and the warning name only one way out for file contents

- The Files row says file contents reach the provider and, "together with a ticked server, that server". The provider's own web search is a third way: `web_search_preview` is added to every Responses request while the global Search model tool is on (src/ts/process/request/openAI/responses.ts:314), next to the file tools.
- Stage B creates this combination for scheduled runs. Today a tool-free run has no file contents.
- Not a blocker: the user turned on both, and chats have the same combination. The proposed one-line warning should appear also when files and Search are both on.

### F5 EDITORIAL: the worst case of changing files leaves out project files

- The runnable check knows extensions, a `:` in the name, the execute bit and `#!` (M/folder/folderTier.ts:84, `folderRunnable`). `package.json`, `Makefile`, `.ts`, `.rs`, `.html` and macro documents are not in the list.
- On a Node server the folder belongs to the assistant. On a PC it may be a project the user builds, so a steered change to such a file can run later, when the user builds or opens it.
- Not a genuine danger under gates.md point 5: the user allowed changes without asking in that folder, and Undo exists within its limits. It is the realistic worst case, so the cell should say it. No new guard is needed.

### F6 EDITORIAL: "#2580 is not needed for A" is not true for the report

- It is true for starting a run. It is not true for telling the user.
- `runNotices` keeps a message back while the page is hidden (S/runNotices.ts:76, :135). In the Windows tray the page counts as visible, so a refused-call toast expires unseen.
- MC-14040 rules that a report taken while the app is hidden is kept and shown on return; MC-14242 rules "report once". Running in the tray is the main use of stage A, so this is normal use.
- Fix: stage A names how it knows the window is hidden, or keeps the report where it stays (on the reply). `runNotices.ts` joins the file list. #2580 is one way, not the only one.

### F7 EDITORIAL: settled rulings for stage A are missing or credited to the wrong entry

- The Online servers row credits MC-15072. "Ticked per schedule" is MC-16190, "every tool, no question" is MC-16191 and "tick again after a change" is MC-16194.
- MC-16193 and MC-16195 require more than "report of refused calls and servers": the reply carries, per server, the tools called, how often, failures and the amount sent, and a run without a reply leaves a staying notice. Stage A must list this.
- MC-16192 already rules that a scheduled run leaves out a server that is a local program, always reports it, and refuses what would need a confirmation. So "a run never asks to start a program" is largely settled for scheduled runs. The sizing presents it only as an amendment of MC-13572. Name both; the maintainer then confirms that the later one wins.

### F8 EDITORIAL: the home-network sentence is too narrow

- Two permissions exist: one per server and address (src/ts/network/mcpServerNetworkConsent.ts:112), and the app-wide switch for plugins, cards and MCP. Either is enough (U/runServerTools.ts:690).
- A server on this PC itself (`localhost`) needs neither (`admitServerUrl`, M/library/mcpServerRecord.ts:497).
- "A run never asks for it" is true: only the server editor asks.

### F9 EDITORIAL: stage contents miss work that the claims depend on

| Stage | Missing | Evidence |
|---|---|---|
| A | A plugin model gets no tools: the loop is built with `toolFree: false` and opens the ticked servers whatever the model is, so keys and a listing go out for nothing. `unattendedRun.ts` is not in A's file list | S/unattendedRun.ts:130-133; the provider itself is never offered tools (request.ts, case `Plugin`) |
| A | Token use of sub-tasks is collected but not added to the conversation on the direct path, so the conversation's token cap would undercount | S/scheduledRun.ts:1738 against `addUsageTo` in `attemptOnce` |
| A | The staying notice after a cut run is Node-only | `reportRunServers`, S/scheduleToolReport.ts |
| B | Undo from the reply and from a failed run is built on one Node folder per assistant; a desktop run may touch several granted folders | `scheduledReplyControl`, `changedRunOf` in S/scheduleToolReport.ts; `ScheduledReplyUndo.svelte:14` |
| D | `advertisedFor.ts` (only `wsmcp:http`), `mcp.ts`, and `toolAuthorize.ts` for a program call without a workspace | U/advertisedFor.ts; M/workspaceStdio.ts:323 |
| D | "Saved data" says nothing about D. A yes that is not a `ws:` row is a new kind of row in `consent/mcp-stdio-approvals.json`, and a restore clears only `ws:` rows | M/stdioApproval.ts, `WORKSPACE_OWNER_PREFIX` |

- Estimates: A fits in the upper half of its range. B's lower end (300) is optimistic because of the Undo and report work over several folders; 450 to 800 is more plausible (my inference, no design made). C and D are plausible as rough ranges.
- Order A, then B, then C, and D after A: correct. Only folder writes can pause (`isPausableReason`, and the approver is asked only for `isFolderWrite`, M/toolAuthorize.ts).

## Maintainer questions (no label, no effect on the verdict)

- Q1. Do a folder's allowance for new files and access given "for this session" count in scheduled runs?
  - Today: chats use both; only "Once" is left out (U/utilityConversation.svelte.ts:138). MC-14240 names only "Remember grants" for schedules, while the sizing says "the existing grants". In a tray app a session can last for weeks.
  - Options: remembered folders only, with their allowance (the reading of MC-14240); or everything a chat may use.
- Q2. Programs, if built: whose yes counts (see F2)? Options: the schedule's own tick, showing the exact command; or a remembered yes from any workspace.
- Q3. May a run with tools start while the window is hidden in the tray? MC-14723 left "whether runs fire while hidden" undecided (scope cut). The sizing takes it as given because tool-free runs already do. Options: yes, as for tool-free runs; or only with the window open. Recommended: yes, since it is the point of the feature.
- Q4. Confirm that MC-16192 replaces MC-13572 for programs in scheduled runs (see F7).

## Non-blocking improvements

- Programs row: a yes covers the command, not the program's content. `npx <package>` may fetch a newer version at each scheduled start. One sentence is enough. Cost to the user: none.
- Section 4 could say that new folders granted later reach every schedule of that assistant with "File operations" on (MC-14240). One line on the card. Cost: one more line of text.
- State that a schedule set to "pause" behaves as "refuse and report" on the desktop until stage C (S/scheduleRunRule.ts:12).

## Checked and holds

| Claim | Result |
|---|---|
| A due tools schedule is skipped before any claim, and the card offers no switches | holds (scheduledRun.ts:1342; scheduleToolHost.ts:10) |
| Assistant folder grants pass the shared gate without a question in an unattended run | holds: the target may be a grant, "Always" is read from the native row, any miss is refused and no dialog opens |
| Delete refused; instruction files refused | holds (`class`; `folderDelete: false` must stay set in stage B, because the grant tools are not filtered by it, only gated) |
| Entry written before a ticked server's call, and the authority read again after it | holds (`decideServiceCall`) |
| Every tool of a ticked server, with its key or sign-in | holds; sign-in renewal has a desktop path that saves a rotated token (`runRefresh`, mcpOAuthStore.ts), so runs do not sign the user out |
| No plugin tools; tool-free runs reach no program | holds (`tools: []`) |
| `seams.nodeRunner` bundles tools, delivery and pause | holds (17 uses in scheduledRun.ts) |
| Update only at the start | holds (one caller, bootstrap.ts:302) |
| Restore ends runs, disarms and clears folder grants | holds (scheduleRestoreClear.ts; folderConsent.ts:724-743) |
| One runner, one window, quit loses the run | accepted from INV-host after spot checks of the boot path; the Rust side was not reopened |
| Remote images in a reply as a way out for data | not present: the Utility screens contain no `@html` or Markdown rendering (grep) |
| Proposed answers stricter than needed | none found. Leaving a program out without a yes matches MC-16192 |
| G1-3 and G1-4 unreachable today | holds (no path from S/ to the spawn question) |

## Not checked

- Runtime behaviour in the tray, minimised and after sleep; macOS and Linux.
- Provider behaviour of web search; the Node proxy's private-address rules.
- The Rust folder checks beyond the constants cited above.

## Artifacts

This file only. No repository file was written; one temporary source extract in the Git Bash temp folder was deleted.
