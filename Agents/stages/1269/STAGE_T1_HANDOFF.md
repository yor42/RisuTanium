# #1269 stage T6-1 handoff: Rust read side, allow set, roots file

## Completed

- PR on branch `claude/1269-t61` (Refs #1269), base origin/main 5439d65e4. Scope is exactly the PLAN v9 T6-1 row.
- `src-tauri/src/folder_fs/` (new). Its parts:
  - codes;
  - grammar (A2.2);
  - floor and the shared fixture `src-tauri/tests/fixtures/folder-floor-cases.json`;
  - the `FolderFs` trait, whose checks all live in shared code;
  - the Windows real implementation: normalized final path through one `GetFinalPathNameByHandleW` declaration, no reparse flag;
  - the Unix real implementation: fd-relative `openat` with `O_NOFOLLOW`, exactness by listing, `rewinddir`;
  - a fake with a final-path mode and a listing mode;
  - list, walk, read_many (raw frame) and hash;
  - roots file and allow set (`roots.rs`);
  - root check A2.1 (`check_root`, with the environment paths canonicalized);
  - nine commands (`commands.rs`).
- `lib.rs`: managed state and nine handlers on all targets (no cfg arms); the dialog sits in `#[cfg(desktop)]`.
- `capabilities/desktop.json` and the schema mirror gain the `fs:scope` deny `$APPLOCALDATA/.folder-roots*` and `$APPLOCALDATA/.folder-roots*/**`.
- `src/ts/process/mcp/folder/folderBackend.ts` (new): a typed backend with a frame decoder, an NFC flag, and tests at the invoke wire. `src/ts/tauriCapabilities.test.ts` gains the C1 rows.
- `Agents/mc/1269-t61.md`: MC-8050..8052.

## Decisions (see MC-8052 for the full list)

- Allow set:
  - Membership is checked byte-exact first in every command, before any `FolderFs` call.
  - The roots file `<app_local_data_dir>/.folder-roots/roots.json` holds `{v:1, roots:[{canon, at}]}`.
  - Every mutation writes under the held lock through `write_durable_with`.
  - An unreadable or newer file is honoured for nothing and keeps its bytes; only `folder_forget_all` replaces it.
  - `folder_forget_all` answers `io` when its write fails, so T6-2's restore clear (F14) can stop on it.
- Command order: platform gate, allow set, A2.1 root check (including `canonicalize(root) == root` on every call), then grammar and floor on the rel, then the resolver.
- Frame: `[u32 LE header length][JSON {v:1, files, truncated}][bytes]`, with one entry per requested rel in request order. A Rust test and a Vitest test share one golden literal.
- `unaddressable`: Rust sets it for names that are not valid text or that the segment grammar refuses (this extends the stage plan's S8); the TS backend sets it for names that are not NFC.
- For T6-2:
  - The floor constants are in `folder_fs/floor.rs`, not `folder_fs.rs`.
  - The fixture already has `list`/`walk` rows and Kelvin-sign rows for `folderFloor.ts` to be pinned against.
  - The Rust walk ends at the first file larger than the remaining `maxBytes`, with `truncated: true`. Search should expect that.

## Probes (scratch crates outside the tree; raw output in the session's scratch)

- P1, local NTFS with 8.3 names: the normalized final path reached through an 8.3 file or directory alias, or through a case variant, returns the long on-disk name in on-disk case. It equals `std::fs::canonicalize`, also for a 369-character verbatim path. `FILE_NAME_OPENED` returns the alias spelling, and after a symlink the target, so it is never used. `is_symlink()` is true for a file symlink and for a junction.
- P2, consumed by T6-3:
  - `std::fs::rename` over a read-only target fails with OS error 5 and leaves the file unchanged on rustc 1.98.1. The plan's "read-only-ignoring fallback" premise did not reproduce; A2.7 still reads the attribute first.
  - A writer holding the file without share-delete: the open probe fails with OS error 32 and the rename with OS error 5.
  - A reader sharing read, write and delete: both succeed.
  - Our own handle survives the rename, and its final path moves to `$Extend\$Deleted`.
- P5, partial:
  - A WSL root canonicalizes to `\\?\UNC\wsl.localhost\<distro>\...`; it is case-sensitive, and a Linux symlink is a name surrogate.
  - Mapped drives were SKIPPED: the PC's mapped drives are the maintainer's own shares and were disconnected.
- MC-8009(12) unanchored-deny probe: works, so a follow-up issue was opened (MC-8051). T6-1 keeps the anchored deny.

## Tests and evidence

- Local Windows (this PC, rustc 1.98.1; crates from the worktree's resolved lock: tauri 2.12.7, tauri-plugin-fs 2.6.0, tauri-plugin-dialog 2.8.1, libc 0.2.191, sha2 0.11.3, futures 0.3.34):
  - `cargo test --lib folder`: 67 passed. Only SKIPPED line: `folder_r29_the_real_proc_mount_is_a_drive_root: no /proc on this host`.
  - `cargo test --lib`: 754 passed.
- `cargo check --lib --tests --target aarch64-linux-android` (NDK 30 clang): clean.
- Unix-real rows (R8, R18u, R25 fd, E4 list-twice, the non-text floor row's Unix variant, the R29 real `/proc` row, and the Unix branches of R32/R33) are compiled and run only by the PR's Linux rust-check job.
- macOS: no compile evidence. The manual `desktop-test-build.yml` run uploads public unsigned installers, so it was not run. Recorded as an accepted risk until the first release build or T6-3.
- Vitest: `src/ts/process/mcp/folder` and `tauriCapabilities.test.ts` pass 65 tests. The C1 deny assertion fails on the base (recorded). svelte-check: 0 errors.
- Mutants were run in scratch copies (the D3 TS mutants were run in the worktree and restored; a process deviation with no residue, checked by the Gate 2 reviewer). Every T6-1 plan mutant was killed. Notes:
  - M100's killer is R18 in listing mode.
  - M110's R33 kill was recorded from the local Windows run.
  - The only survivors were single-layer budget mutants that are equivalent by redundancy.
  - Reviewer mutants G1-G3 were killed after remediation.
- D14 (PC desktop sandbox profile, devtools `invoke`, pinned build sha256 9276ea12…6000): all steps matched.
  - Planted `folder-roots` files under app data were ignored (`not-consented`).
  - After a native pick, `.env` answered `floor`, a case variant answered `not-exact`, and page writes and reads of `$APPLOCALDATA/.folder-roots/roots.json` answered `forbidden path`.
  - `forget_all` revoked access.
  - The agent drove the dialog under MC-8050.

## Gates

- Stage plan: opus-reviewer [REJECT] (8 substantive), then [EDITORIAL] on v2, with v3 applying its notes.
- Gate 2: opus-reviewer [REJECT] (F0 svelte-check errors; F1 roots-path seam untested; F2 floor skipped for non-text list names; F3 fixture Kelvin row), then remediation, then a re-check by a fresh opus-reviewer.

## Unresolved and leftovers

- Known limitations (PR body):
  - Windows: an intermediate directory swapped inside one command (adversary d).
  - M77 through a literal flag in `real_windows.rs` would cost only hydration.
  - Walk truncates at the first file over the remaining budget.
  - The 8.3 residual (MC-8009(12)), narrowed by the probe.
- Follow-up issue: an unanchored `.folder-roots*` deny (MC-8051).

## Next stage

T6-2, after T6-G and this PR merge; serialize with #1271 S1/S2 on shared files. P6 runs first. Read PLAN.md (T6-2 row, A4, A5, A7, A11, A12, F rows), this file and MC-8050..8052. Expect `FolderBackend` from `folderBackend.ts` and the commands' JS shapes from the doc block at the top of `src-tauri/src/folder_fs/commands.rs`. The maintainer is asked before that stage starts (MC-3621, MC-3622).
