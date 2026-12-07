# #1269 stage handoff: #1532, the roots file hold (R-first closure)

## Completed
- PR: claude/1532-first-race. The PR number and head SHA are recorded in the PR itself. Closes #1532, refs #1269.
- Decisions: `Agents/mc/1532-first-race.md` (MC-9140 to MC-9145), on top of MC-9060 to MC-9065 (`Agents/mc/1501-folderroots.md`).
- Windows: `.folder-roots.json` is held open with no sharing (read, write and DELETE access) from plugin setup, before any webview exists, until the `RunEvent::Exit` callback. A missing file is created as `{"v":1,"roots":[]}` at startup (MC-9140). The file is read through the held handle.
- Windows write: the held old file is renamed aside to a roots temp name through its own handle, the held new temp is renamed into the vacated name and becomes the hold, and the side file is deleted through its handle (MC-9143, amends MC-9063). A failed second rename rolls the side file back through its handle.
- Fail closed (MC-9141): a new `FileState::NotHeld` for an open failure past the 50/100/200/400 ms ladder on error 32, any other open error, a creation failure at any step, a failed rollback, and the exit release. `NotHeld` reads nothing further from the file, never writes (`forget_all` included) and leaves the bytes untouched; memory keeps what was already consented.
- Linux and macOS are unchanged (MC-9144).

## Architecture
- `roots.rs`: `held` (Windows), `NotHeld`, `open`, the creation branch, the structural I2 rule (on Windows a write with no hold happens only inside `open`'s creation branch), `hold_plugin` and `release_for_exit`.
- `commands.rs`: the command context routes its `FileOps` into the lazy open (`with_roots_ops`).
- `lib.rs`: `hold_plugin` is registered in `run()` after single-instance and is not in `app_plugins`, so `mock_app` never holds the developer's real roots file; the Exit arm releases the hold.
- Every handle on a roots name is opened by its long spelling, never an 8.3 alias. NTFS name tunnelling is keyed by the spelling the removing handle used (Gate 1 probe t1 to t4).

## Changed files
- `src-tauri/src/folder_fs/roots.rs`, `commands.rs`, `command_tests.rs`, `src-tauri/src/lib.rs`
- `Agents/mc/1532-first-race.md` and this file

## Tests
- New rows R43 to R53 and R55 to R57; R54 is the unchanged Linux set. Changed rows: R17 (the lock row, the pick, retain/forget and forget_all rows, and the failure row), R33b, R35, R36, R39, R40, R50 (case 0 for a failed first rename) and R51 (a start-up open that fails).
- Reproducers R43 to R47 failed on the base 8288ec0e6 (scratch copy with only the reproducer module). The final R45 fails first at its rename-time hook: the target is unheld and openable when the temp is renamed in (Gate 2 base run).
- Post-fix, `cargo test --lib -- folder_fs durable_write` on Windows 11 build 26300 with rustc 1.98.1 gave 115 passed and 0 failed. The only SKIPPED line was the existing R29 `/proc` row.
- Mutants M1 to M21 were all killed in a scratch copy.
- Rust CI is Linux only, so the Windows rows are local evidence. The non-Windows half was never compiled locally (no Linux target installed); Linux CI (`cargo check --all-targets`, `cargo test --lib`) is its first compile.
- Not run: D1, the live PC Tauri check (first paint, devtools opens by the long and 8.3 names, relaunch). It is owed in the PR.

## Residuals
- A crash or power loss between the two renames, or a failed rollback, leaves no roots file; the next start creates an empty one and the user picks again (MC-9143).
- Other programs get a sharing violation on the file while the app runs (MC-9142).
- An external double launch or updater overlap longer than the ladder starts that session `NotHeld`.
- A page fs command already dispatched when the Exit release runs could still delete the then unheld file before the process exits (INFERRED, not executed). Loss only: the next start creates an empty file, and no plant is possible.
- R-asset, the spawn channel (report 37), R-c and long-s are unchanged from STAGE_1501_HANDOFF.md.

## For the next stage (T6-2b)
- On Windows the roots file is held for the whole session, and the in-memory `FolderRoots` is the authority. Any re-read goes through the held handle (seek 0, read). A by-name `FolderRoots::load` or `fs::read` gets error 32 and turns into `Unreadable`.
- Treat `FileState::NotHeld` like `Unreadable`: read nothing further from the file.
- The D14 devtools check adds `.folder-roots.json`, its 8.3 alias, and the side and temp names to its spellings, expecting 32 or a scope refusal for each.
- Update `PLAN.md`'s location block with the hold, and add rows R43 to R57.

The maintainer is asked before the next stage starts (MC-3621, MC-3622).
