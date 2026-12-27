# #2679 plan: a desktop schedule may use the assistant's permanently allowed folders

Date 2026-12-27, base 983db816e. Shorter process by MC-17241: this plan, one build, one Gate 2 by an `opus-reviewer`, one round of fixes. Rulings: MC-17053, MC-17056, MC-17240, MC-14240 to MC-14243, MC-17060. Sub-tasks are not part of this PR (MC-17240).

Path keys: S = `src/ts/process/utility/schedules`, F = `src/ts/process/mcp/folder`.

## What must stay as it is

- Node schedules, Android and every schedule without "File operations": same tools, same requests, same reports.
- The decision of each call. `M/toolAuthorize.ts`, `M/unattended.ts`, the folder client and the native check already judge a grant in an unattended run. Nothing here decides a second time.
- No new saved shape. No new maximum for a run. `folderDelete: false` stays.

## Design

1. **S/runFolderGrants.ts (new)**: `openRunFolders(assistantId)` lists the grants, keeps the assistant's own with `duration === 'remembered'` (newest first, at most `OPEN_GRANTS_MAX`), opens one native run and answers the entries, whether a folder is missing, and `close()`. The run counts for MC-13512 from before the first await until `close()`. Never throws.
2. **S/unattendedRun.ts**: `unattendedLoopFor(run, openFolders?)`. Only the desktop start passes it, so a Node run cannot reach a grant. With it and the files authority the Node assistant folder is not looked up, the scope takes the grants, and the loop gets `close`. No usable folder: one report row. An alias that is not in the run, or access that ended during the run, is reported as `folder-access`.
3. **S/scheduledRun.ts** (after limits4 is merged): `RunLoop.close?()`, called when the loop ends on every path; the desktop reply turn of a tools item gets the id `<run key>/a`, from which the run is found again without a new member.
4. **F/folderUndo.ts**: `grantRunChanges(sub, run)`: the folders a run changed, each with its state (`available`, `gone`, `reversed`), counts and `olderGone`. A folder without a live grant is `gone`.
5. **S/scheduleToolReport.ts**: on the desktop `reportRunChanges` and the reply's control read that list. Node code paths are unchanged.
6. **UI**: `ScheduledReplyUndo` and the held-runs dialog show one Undo per folder on the desktop (new `ScheduledRunGrantUndoRow.svelte`).
7. **Card**: `fileOperationsAvailable` is true on the desktop; pause stays off there. Desktop words name the folders that count, the true limits of changes and Undo, and one warning when files are on together with a ticked server or the provider's web search.
8. **Texts**: `en.ts`, then 7 locales by the translator. `helpChatsOnly` is replaced.

## Tests

| Id | Kind | What |
|---|---|---|
| F1 | reproducer | A desktop run with files on is offered the folder tools with the aliases of the permanent folders, without `folder_delete` |
| F2 | guard | A folder allowed until the app closes, one of another assistant and a once grant are never opened; a call that names one is refused and reported |
| F3 | guard | Without `openFolders` (Node), without files, or without an assistant: no grant call at all |
| F4 | reproducer | A change with a saved "always" runs, one without it is refused `no-row`; a new file under the allowance runs |
| F5 | reproducer | Access ended during the run: the next call is refused and reported |
| F6 | guard | The native run is closed and the count is back at 0 after a reply, a failure, a stop and a loop that could not be built |
| F7 | reproducer | `grantRunChanges` over two folders; undone, evicted copies, removed grant |
| F8 | reproducer | A failed desktop run that changed files is held with Undo; nothing on Android |
| F9 | reproducer | One Undo per folder under the reply, and none for an ordinary reply |
| F10 | reproducer | Card: folder names, none, limits, the warning with a server and with web search; Node words unchanged |
| F11 | guard | Existing `nodeRunner*`, `scheduledRun*`, `unattended*`, card and Undo rows pass unchanged |

Mutants: duration filter removed; subject filter removed; `openFolders` passed on Node; `close` not called; the `files` condition dropped; the `folder-access` rows dropped; Undo list filtered to the first folder; the warning condition always false.

## Checks on Windows

W1 a run in the tray reads and changes a file in an allowed folder. W2 a folder that is not permanently allowed is refused and reported. W3 Undo afterwards restores the file.

## Changes after the review

- With auto-approve on, the card says that changes run without asking and without a limit, in place of the limits.
- The app's web search switch (MC-17053) works only with the Responses API format, which Utility and its schedules refuse, so no schedule can reach it. A search typed in by hand as a request parameter, or a model that searches by itself, is the user's own choice. The warning therefore depends on the ticked servers alone. If Utility ever accepts that format, the warning must cover it.
- A folder that can't be opened is reported as "the folder isn't available".
