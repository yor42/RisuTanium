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
- **Sub-tasks (rest of #2679, MC-17240):** they are read-only requests and get no grants. The help line `helpScheduledRuns` says so and must change with them.

## Known limits

- Undo keeps the newest 50 changes of all folders and chats together.
- Undo reads as gone while a folder can't be reached.
- On a server, the card's limits sentence doesn't mention auto-approve. That is older than this PR.

## Release note, proposed

Schedules in the desktop app can work with the folders you let an assistant remember. Turn on File operations for the schedule.
