# #1269 stage T6-3a handoff: Rust write side (write, move, delete, remove_temp)

## Completed

- PR on branch `claude/1269-t6-3a` (Refs #1269; the ticket stays open), base origin/main 50a603ca0. Its scope is the T6-3a row of the PLAN v10 addendum, plus one scope amendment (MC-9292).
- Probe P3 ran first and passed (MC-9294): a OneDrive online-only file hydrates on a plain open, verifies its final path, and replaces and deletes cleanly.
- New Rust code in `src-tauri/src/folder_fs/`:
  - `write.rs`: the shared order for the four commands, so the fake exercises every rule on any host.
  - `write_record.rs`: the per-token idempotency record (MC-9293).
  - `write_tests.rs`: tests.
- Edited Rust code:
  - `mod.rs`: the `FolderWriteFs: FolderFs` sub-trait with `type Temp`, and `Meta.perm`.
  - `real_windows.rs`:
    - `create_new` temp with a final-path check;
    - the `DELETE|FILE_READ_ATTRIBUTES` in-use probe, which shares read and delete;
    - `MoveFileExW` without REPLACE for a create;
    - `std::fs::rename` for a replace.
  - `real_unix.rs`:
    - `openat` temp created with the target's mode, then `fchmod`;
    - Linux `renameat2(RENAME_NOREPLACE)` and macOS `renameatx_np(RENAME_EXCL)`;
    - the `linkat` fallback, for a create only.
  - `fake.rs`, `walk.rs` (adds `Session::forget_listing`, a production fix found by the new tests), `commands.rs` (four commands, the `folder_hash` `mode`, and the JS shapes in the doc block), `floor.rs`, `lib.rs` (four handlers).
- Fixture: `src-tauri/tests/fixtures/folder-write-scenarios.json` (the shared scenarios).
- TS:
  - `folderBackend.ts`: `write`, `move`, `delete`, `removeTemp` and token minting. It keeps an unknown outcome distinct from a definite code, and decodes `folder_hash` `mode`.
  - Tests:
    - `tests/folderWriteFake.ts`: the stateful wire fake that T6-3b uses;
    - `tests/folderWriteScenarios.test.ts`, which runs the same fixture as Rust;
    - `folderBackend.test.ts` and `folderWire.ts`.
- `Agents/mc/1269-t63a.md`: MC-9290..9294.

## Decisions

- MC-9290: a move does not refuse a read-only source (maintainer).
- MC-9291: macOS compile evidence comes from a manual `desktop-test-build.yml` run on the PR branch (maintainer).
- MC-9292: `folder_hash` answers `mode & 0o777` (scope amendment).
- MC-9293: write commands are idempotent per call token. Tauri 2.12.7 `ipc-protocol.js` re-sends a command over `postMessage` after a failed custom-protocol fetch. The record keeps 256 settled entries per process. A concurrent repeat waits, and a token reused with different arguments is `invalid`.
- The move link fallback was dropped. A move on a file system without a no-replace rename answers `unsupported-fs` with nothing touched.

## Contract for T6-3b

- Mint a fresh token for every call (`mintWriteToken`). Never reuse a write's `tmp` digits for another call.
- An unknown outcome (a non-code rejection, or a malformed success) stays pending. A definite code means nothing was committed by this call.
- `removeTemp` is idempotent: a missing temp is success. A temp left by a definite failure is not swept.
- `folderWriteFake.ts` answers what Rust answers for every fixture scenario. Add any new Rust answer to the shared fixture, not to the fake alone.
- E10 (Gate 2): undoing a move of a read-only source stops halfway. T6-3b or T6-4 must handle it, and it may need a maintainer decision.

## Tests and evidence (Windows 11, worktree)

- Crates from the worktree's resolved lock: tauri 2.12.7, libc 0.2.191, sha2 0.11.3. rustc 1.98.1.
- `cargo test --lib folder`: 136 passed. The full `cargo test --lib`: 872 passed before the gap tests.
- The `src/ts/process/mcp/folder` Vitest set: 293 passed.
- Source-scan set before Gate 2:
  - 186 files: the readFileSync tests, areaParts, StudioPresetAdvancedForm.provider, localeParity and fieldRegistry.
  - 6217 passed, 3 skipped.
- svelte-check (8 GB heap): 0 errors.
- Mutants were run in scratch copies:
  - The plan's table: 53 of 58 Rust variants and 9 of 9 TS variants killed.
  - The four real gaps (W16, W9a, R2b, R7b) were closed by new tests, each shown to kill its mutant.
  - W8b is equivalent.
  - R8 has no production seam to mutate; it was checked in the diff by Gate 2.
  - Gate 2's own mutants G1-G5, G8 and G9, and the TS consent-before-record mutant, are killed after remediation.
- Not run:
  - Unix-only real mutants (M36b-linux, the `fchmod` no-op, the `openat` mode, `O_NOFOLLOW`, the `linkat` flag), because WSL has no cargo.
  - The Android `cargo check`, because there is no NDK clang on this host.
  - CI rust-check covers the unmutated Linux build.

## Gates

- Gate 1:
  - Round 1: [REJECT], S1-S6.
  - Round 2: [REJECT], S7 (the IPC re-send) and S8 (the Unix temp mode).
  - Round 3: [EDITORIAL], E13-E18. E17 is noted below.
- Gate 2:
  - Round 1: opus-reviewer [REJECT], F1 (precedence rows) and F2 (the directory-flush set). Both were test-only, and the code behaviour was confirmed correct.
  - Re-check of the test-only remediation: a fresh adversarial-reviewer returned [ACCEPT], with 0 substantive findings and F1-F3 closed.

## Known limitations

Listed in the PR body, from the Gate 2 report:
- the Windows directory-swap window;
- the hash-to-rename race;
- READONLY set after the precheck;
- a case-only move;
- SMB, FAT and WSL untested;
- transient in-use holds;
- metadata dropped on rename;
- the 5 MiB body against the 4 MiB transport bound;
- the record bound;
- the Unix-only mutants.

## Leftovers

- E17 (Gate 1 round 3): the command list in PLAN.md A2 is stale. It lacks the token arguments, the `folder_hash` `mode` and the replies. The `commands.rs` doc block is the authority for the JS shapes.
- D1, the OneDrive placeholder diagnostic, was not run. P3 covered the behaviour.

## Device rows

None for T6-3a. The stage is dark: nothing calls the write commands until T6-4, and D12 is P3, which passed. The macOS compile is pending the manual desktop-test-build run (MC-9291).

## Next stage

T6-3b, after this PR and T6-2b merge. Read PLAN.md v10 (the T6-3b row and A10), this file, `Agents/mc/1269-t63a.md`, and the `commands.rs` doc block. Use `folderWriteFake.ts` for J21 and J37. The maintainer is asked before that stage starts (MC-3621, MC-3622).
