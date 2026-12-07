# #1269 stage handoff: #1501, the roots file move (T6-1c)

## Completed
- PR: claude/1501-folderroots. The PR number and head SHA are recorded in the PR itself. Closes #1501, refs #1269.
- Decisions: `Agents/mc/1501-folderroots.md` (MC-9060 to MC-9065), on top of MC-8870 and MC-8871 (`Agents/mc/1395.md`).
- The roots allow set moves from `<app_local_data_dir>/.folder-roots/roots.json` to a single file, `<app_local_data_dir>/.folder-roots.json`. The JSON v1 content is unchanged and there is no migration (MC-8870).
- An old `.folder-roots/roots.json` is never read, written or removed by the app (MC-9060).
- The roots write uses its own temp, `.folder-roots-<16 lowercase hex>.tmp`, beside the file. The roots sweep removes only names that match exactly, and the store's sweeps never match it (MC-9061).
- Windows: the temp is opened with `GENERIC_WRITE | DELETE` and no sharing. It is written and flushed through that handle, then renamed into place through the same handle (`SetFileInformationByHandle`, `FileRenameInfo`, ReplaceIfExists) with the 50/100/200/400 ms retry on 5 and 32. The handle is closed after the rename. On failure the handle closes first, then the temp is removed by name (MC-9063).
- Non-Windows platforms rename by name.
- A target held open by another program, or marked read-only, past the retries fails the write: the change holds in memory for the session and the reply reports not kept (MC-9064).

## Architecture
- `durable_write.rs` gains, as additions only:
  - a defaulted `FileOps::rename_open` (the production rename unless a test overrides it);
  - `rename_open_file`;
  - `rename_open_with_retry`.
- `write_durable_with`, `rename_with_retry` and every `RealOps` body are byte-identical.
- `roots.rs` has its own write path. It routes the rename, the remove and the directory flushes through `ops`, so fault injection keeps working. The durability order matches `write_durable_with`: the bytes are flushed before the rename, and the directory flushes (including those for directories the write created) come after it.
- `desktop.json`, `app_fs.rs`, `store_keys.rs` and `commands.rs` are unchanged. The existing `.folder-roots*` deny entries cover the new file and temp names.

## Changed files
- `src-tauri/src/folder_fs/roots.rs`
- `src-tauri/src/durable_write.rs` (additions only)
- `src-tauri/src/folder_fs/command_tests.rs`
- `Agents/mc/1501-folderroots.md` and this file

## Tests
- Rows changed: R30, R32, R33, R34, R36, the R17 failure row.
- Rows added: R33a (W), R33b (W), R35, R37, R38 (`roots.rs`), R39 (W), R40, R41 and R42 (W) (both in `durable_write.rs`). (W) means the row is Windows only.
- Pre-fix base (base `roots.rs` with the post-fix seam and tests, in a scratch copy) failed the six predicted rows:
  - R32, R35, R36, R39 at its first assertion;
  - R33a, through `FOLDER~1\roots.json`;
  - the R17 failure row, for layout only.
- Post-fix, `cargo test --lib -- folder_fs durable_write` on Windows 11 build 26300 with rustc 1.98.1 gave 101 passed and 0 failed.
  - C: makes 8.3 names (R33a resolved `IOGITH~1.RIS` and `FOLDER~1`).
  - The only SKIPPED line was the existing R29 `/proc` row.
  - No rename retry occurred.
- Rust CI is Linux only. The (W) rows are local evidence; CI runs the Linux half.
- Mutants run in a scratch copy, M151 to M180 (M152 and M158 to M160 withdrawn) plus M148 and M110: every one was killed except three.
  - M172 (`sync_all` removed) and M180 (absolute-target refusal removed) were declared untestable.
  - M178 (name length in units instead of bytes) survived. On Windows build 26300 the rename followed the NUL-terminated name and accepted a wrong `FileNameLength`, so the bug is not observable here. The code keeps std's formula and the terminating NUL (zeroed buffer, size plus 2); on this host the NUL is the load-bearing part.
- Known limitation (Gate 2 E1): no test pins which directory each flush after the rename targets. The test recorders note step names, not paths, as `write_durable_with`'s own tests do. The order was verified by reading (the target's directory, then the parent of each created directory, outermost first), the same read-the-source class as M172.
- Resolved versions behind the scope premises:
  - tauri 2.12.1 in the lock (2.12.7 `scope/fs.rs` is identical);
  - tauri-plugin-fs 2.6.0;
  - tauri-plugin-dialog 2.8.1;
  - glob 0.3.4.

## Residuals (owned by T6-2b, D14 or the named issue)
- **R-first** (MC-9063, MC-9065): while `.folder-roots.json` does not exist, its first creation can race a page open through its own 8.3 short name. A page with a dialog grant over app local data or an ancestor can delete the file at will with a recursive remove of that directory, so the race is repeatable at the page's will. Each attempt is still a race, not a sure plant. Follow-up #1532 closes it, and it must land before the read side ships.
- **R-asset**: on Windows a dialog grant also extends the asset-protocol scope, which has no deny (`tauri.conf.json` `assetProtocol.scope`). After a grant over app local data or an ancestor, the page can read `.folder-roots.json` through `asset://`. This is read only and unchanged from before. The temp cannot be read during a write.
- **Spawn channel**: `desktop.json` grants `shell:allow-spawn` for `node`, `npm`, `npx`, `docker` and `uvx` with any arguments, a wider way in that needs no fs-scope path. Tracked in `Agents/Reports/37-chat-html-css-security-surface.md`; outside this ticket.
- R-c and long-s (MC-8871), a user-made link or junction, and the old `.folder-roots/` alias (harmless: never read) are unchanged.

## For the next stage (T6-2b)
`Agents/stages/1269/PLAN.md` still describes the old layout. Update it when T6-2b starts:
- The location text in the plan's opening summary (`.folder-roots/roots.json`), the "Location, one rule on every OS" block and its sub-bullets, the backstop and `STORE_DIRECTORIES` bullets, and the "Root allow set" row of the data table. New text: the file is `.folder-roots.json` in app local data, the temp is `.folder-roots-<hex>.tmp`, and on Windows the write holds a no-share handle and renames through it.
- Rows R30, R32, R33 and R34 as changed here. Add R33a, R33b and R35 to R42 from `command_tests.rs`, `roots.rs` and `durable_write.rs`.
- Mutant IDs M151 to M180 (this stage). M152 and M158 to M160 were withdrawn with the r1 wrapper.
- The D14 device step: add `.folder-roots.json` and its 8.3 alias to the spellings the devtools check writes.
- The residuals above, with R-first owned by #1532.

The maintainer is asked before the next stage starts (MC-3621, MC-3622).
