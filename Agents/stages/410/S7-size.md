# S7 sizing (#2587)

Base `887e97acf`. Source read only; nothing was built or run. Tier 2: the change that connects `syncRun` also turns on the automatic delete.

## What exists

- Entries: `syncRun`, `syncCleanList`, `syncCleanApply`, `syncCheck`, `initFolder`, `unlock`, `rewrap` (`src/ts/drive/sync`). Rust: `sync_folder_pick`, `sync_folder_forget`, `sync_folder_status`. The three folder commands have no TypeScript wrapper yet.
- Only `devSyncSandbox.ts` calls a Sync. It also holds the only full set of page dependencies (`pageDeps`), so S7 moves that set to a shared module.
- Settings > Data has rows (`dataShellSettingsData.ts`), one host for sheets (`DataSheetHost.svelte`) and one single-flight guard (`runDataAction`). `PatternWarning` gives Cancel first focus.

## What the pages must cover

| Source | Values |
|---|---|
| `SyncResult` | `unlock`, `stopped`, `declined`, `ask`, `done` |
| `SyncStopCode` | the union of the pull and push codes plus `set-up-twice`; some always end as `internal` |
| `SyncCase` | 16 questions, with the warnings, `own`, `target`, `namedUse`, `stores`, `diff`, `counts` |
| `NotOpened` | marker absent, newer or damaged; newer slot; slots damaged; wrong password; slots arriving |
| `InitResult`, `RewrapResult` | leftover data, marker already there, newer, damaged, failed at a stage |
| Pick codes | `app-data`, `profile-root`, `root-missing`, `unusable`, `busy`, `io`, and the flags `overlap`, `pageReach`, `driveRoot` |
| `SweepStop`, `RetentionStop`, `CleanStop`, `CheckReport` | the clean-up and Check results |

## Facts that change the size or need a decision

1. The app has no name for this PC. The sandbox writes `Sandbox PC`. Every question names devices, so a name is needed before the first real Sync. It is sealed in the folder.
2. A Sync reports no progress. Only Check does, by bytes. The first push of the largest known library is about 39 GB.
3. The list of deletes (`sync-base-<folderId>-removed.log`) has no command that reads it. A way to reach it from the page needs a small Rust command. It holds random file names, no chat or character names.
4. `syncCheck` does not save first by itself; the caller must (obligation 5).
5. `syncRun` returns after every question, and the answer goes in with a new call that needs the password again. Either the page holds the password for the length of one Sync or the person types it for every answer.

## Size

| Part | Lines, rough |
|---|---|
| Shared page dependencies, folder commands, flow | 500-700 |
| Pure texts: code or case to message | 500-700 |
| Components | 600-900 |
| English strings, about 200 keys | 250-350 |
| Seven locales | 1,600-2,200 |
| Tests | 1,200-1,800 |
| Total | about 4,700-6,700 |

The design row says 850-1,250. It did not count the locales or the results added by S5 and S6.

## Proposed PRs

1. **Sync**: row, set-up, join, password, Sync, every question and result. The row and its search entry exist only in a development build.
2. **Upkeep**: clean-up, Check and repair, change password, forget the folder, the list of deletes. Same condition.
3. **Show it**: removes the condition, a few lines, after row D13 passed with MEGA and one other ruled app. Closes #2587.

Nothing half finished is reachable on main: before PR 3 a release build has no row, no search hit and no other caller of `syncRun`, and a test pins that. A release cut between them contains no sync folder a user can make, so MC-350 does not bind the format yet.

One plan and one Gate 1 for all three; one Gate 2 each.

## Checked after the draft

From the independent ambiguity list (2026-12-26), source read:

- The os plugin's host name is not granted by `src-tauri/capabilities`. A Rust reply of the sync folder can return it without a new permission.
- `device.tag` is the per-install tag that Rust keeps in `.sync-folder.json`; no reply gives it to the page yet. Nothing was found that acts on `writer`.
- The task card shows a run without a total and lives above the Settings page. The sheets of the Data page end with that page.
- `syncRun` has no progress callback and no cancel. A pull reloads the app before the page gets its result.

Rulings: `Agents/mc/syncui.md` (MC-16930 to MC-16937).
