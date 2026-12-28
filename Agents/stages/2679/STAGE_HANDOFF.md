# Stage handoff #2679: desktop schedules use the assistant's remembered folders (stage B of #2603)

PR 3087, branch `claude/schedfolders`. Plan: `PLAN.md`. Reviews: `GATE2.md` (2271a680c), `GATE2B.md` (b75810256). Windows rows: `WINDOWS-ROWS.md`. Process: MC-17241.

Path key: S = `src/ts/process/utility/schedules`.

## Decisions in the code

- **Who opens folders.** `unattendedLoopFor(run, openFolders?)` (S/unattendedRun.ts). Only the desktop branch of S/scheduledRunBoot.ts passes `openRunFolders` (S/runFolderGrants.ts). Without it no folder grant is ever listed or opened, which keeps server schedules as they were.
- **Which folders.** The assistant's own grants with duration `remembered`, newest first, at most `OPEN_GRANTS_MAX`. The gate, the folder client and the native side judge each call as in a chat. No second decision was added.
- **The end.** `RecordingRunLoop.close` closes the native run and ends the count of `folderGrantRunStarted`. S/scheduledRun.ts calls it on every end. A count that stays would block Undo and folder changes for the assistant.
- **Reports.** The reason `folder-access` covers no remembered folder, a folder the run doesn't hold and access that ended. A folder that can't be opened is `folder-missing`.
- **Finding a run again.** The reply of a desktop tools run has the turn id `pageReplyId(id, slot, slotAt)` (S/schedTools.ts), the record key with attempt 0. Imported replies count attempts from 1. No saved member was added.
- **Undo.** `grantRunChanges` (folderUndo.ts) lists a run's folders; `ScheduledRunFoldersUndo.svelte` shows one control for each.
- **Deleting.** `folderDelete: false` now also takes `folder_delete` out of the tools of granted folders.
- **The card.** With auto-approve on for the chat or assistant (MC-17071, MC-17072) it says that changes have no limit, in place of the limits.

## For the next stages

- **#3046, pause:** `pauseAvailable` still answers false on the desktop. A paused run must not keep `close` waiting: close the folders before the pause and open them again for the part that goes on, so that the grants are read fresh. `approve` and `earlier` already work with granted folders in the shared loop, but no desktop test covers that.
- **#3047, local programs:** the online warning on the card looks at the ticked servers (`picks`). Decide whether a local program counts there too.
- **#3058, limits:** this PR adds no maximum. Deletes in a schedule (L50) are stopped in two places: the tool list (`folderDelete: false`) and `unattendedGate` (class). The card says "Files are never deleted" in `cardFilesLimitsDesktop` and `cardFilesAutoApproved`.
- **Sub-tasks:** built, see "Second half" below.

## Known limits

- Undo keeps the newest 50 changes of all folders and chats together.
- Undo reads as gone while a folder can't be reached.
- On a server, the card's limits sentence doesn't mention auto-approve. That is older than this PR.

## Release note, proposed

Schedules in the desktop app can work with the folders you let an assistant remember. Turn on File operations for the schedule.

# Second half: sub-tasks use the assistant's folders

PR 3109, branch `claude/helperfold`. Plan: `PLAN-helpers.md`. Reviews: `GATE2-helpers.md` (f556f5c22), `GATE2-helpers-fix.md` (16164b21a; its test gap E1 is closed). Decisions: MC-17350, MC-17351.

## Decisions in the code

- **Rights.** `runSubTask` (`src/ts/process/utility/subRun.ts`) hands the child loop the root's own `folder` and `grants` objects, never new ones, so access that ends for the turn ends for the sub-task. The offered folder tools are those the root itself was offered.
- **The gate.** A loop marked `helper` (written only by `turnScope.ts`) runs side-effect-free tools and `internal:folder`. Every other server is refused in `toolAuthorize.ts`, MCP servers included.
- **Shared state.** Run id, "this reply" answers, change count, closed paths, authority ceiling, conversation and waiting are read through `rootOf`. New state kept per loop must do the same, or a sub-task gets its own copy.
- **Steps.** Folder steps of a sub-task are reported on the root, with their Undo. Pure steps stay with the sub-task.
- **What the turn is told.** The list of changed files stands before any text of the sub-task, so text repeated from a file cannot pose as the list. `ToolStep.folder` is live only and is never stored.
- **`readOnly`** now marks only the tool-free loops of schedules.

## After the review

F1 and I1 to I3 are done in this PR. Brackets in file names are kept in the list, because replacing them would name another file. The pause raised by a sub-task on the desktop is a repository test now (`desktopPauseSubTask.test.ts`); the Node one was run by the reviewer only.

## Known limits

- A stored reply keeps its first 100 steps; a sub-task that reads very many files can push later steps into the count.
- Undo keeps the newest 50 changes.
- Not tried in the real app or with a real provider.

## Release note, proposed

Sub-tasks can read and change files in the folders you allowed for the assistant, in chats and in schedules. The same permissions, limits and Undo apply.
