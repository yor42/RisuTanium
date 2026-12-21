STATUS: PARTIAL. Rust (S1) complete and green; TS (S2) and en.ts written but NOT executed (node_modules missing in this worktree).

# IMPL: PR-A #2412 (sync-folder fence), sonnet-coder ft-impl-a1, 2026-12-21

Worktree `C:\Projects\RisuAI\.claude\worktrees\filetools`, base `ef18e6644` plus the untracked stage/MC files. No commit, no push, no index operation.

## Files changed
Rust (all CRLF kept; the two new files were converted to CRLF):
- `src-tauri/src/folder_fs/mod.rs`: `Code::SyncFolder` ("sync-folder"), `Code::ALL` 37, `sync_fence` and `sync_fence_tests` modules.
- `src-tauri/src/folder_fs/sync_fence.rs` (NEW): `SyncSource` (`Record{state,path}`, `#[cfg(test)] Off`), `Fence` (`Open`/`Below`), `Fence::covers`, `fence_for`, `by_identity`, `relation_at_pick`.
- `src-tauri/src/sync_folder/record.rs`: `SyncState::bound_canon` (built on `observe`, leaf lock only).
- `src-tauri/src/folder_fs/commands.rs`: `Ctx.sync`, `Target.fence`, `address()` fences after `allowed`/`check_root`, `fence_of`, `refuse_in_sync_folder` (called by `Ctx::pick`), `sibling` copies `sync`, `sync_record_path`. `run()` now builds its `Ctx` through `with_ctx` (one place wires `SyncSource::Record`; same behaviour as before).
- `src-tauri/src/folder_fs/grants.rs`: `grant_pick` calls `refuse_in_sync_folder` right after `check_pick`.
- `src-tauri/src/folder_fs/walk.rs`: `list_fenced`, `walk_fenced`, `read_many_fenced`, `hash_fenced` (the old names stay as `#[cfg(test)]` wrappers over `Fence::Open`, so the 65 existing call sites and the I1 guard are untouched). `WalkState` carries `fence` and `fold`.
- `src-tauri/src/folder_fs/write.rs`: `write_in`, `mv_in`, `delete_in` take `&Fence`; `remove_temp` checks `dir`+tmp. Each check sits right after the floor check, before any resolver call.
- Tests: `sync_fence_tests.rs` (NEW, 19 rows), `tests.rs` (wire list + "sync-folder"), `Ctx` literals `sync: SyncSource::Off` in `command_tests.rs` (3), `grant_tests.rs` (8), `grants_file_tests.rs` (2), `write_tests.rs` (1) plus the `SyncSource` import.

TS / locale (CRLF kept):
- `folderBackend.ts` (`'sync-folder'` in `FolderCode`, appended to `FOLDER_CODES`), `folderApproval.ts` (`FOLDER_SYNC_FOLDER_TEXT`, `folderSharedCodeContent` case, `folderCodeTag` -> `{refused, floor}`), `folderGate.ts` (`FolderRootCheck` + explicit `sync-folder` branch in `folderRootCheck` and `folderTargetCheck`, before the `folder-missing` fallthrough), `toolAuthorize.ts` (refuse with `floor` + sync text, before any card), `folderShare.ts` (words key + case).
- `src/lang/en.ts`: `folderRefusedSyncFolder: "This folder is, or is inside, the folder the app syncs backups to, so it can't be used."` (plan draft; same register as `folderRefusedAppData`).
- TS tests: `folderApproval.test.ts` (C1 row, C3 length 17, `GRANT_TOOL_CODES`), `folderShare.test.ts` (T37 pick text), `folderclient.test.ts` (C2 row: read path text + tag), `toolGateFolder.test.ts` (T37: root check rejected `sync-folder` -> sync text, steps `refused/floor`, no card, no `folder_read_many`, loop not capped, audit why `floor`).

Not touched: `floor.rs`, `folderFloor.ts`, `folder-floor-cases.json`, other locales, docs, `toolLoop.ts`. A stray empty `write.rs` that a failed script of mine created in the worktree root was removed (my own file, `Test-Path` False).

## Red before green
SyncSource does not exist on the base, so, as the Gate 1 amendment says, the reproducers were run on the post-fix tree with the rig's `source()` returning `SyncSource::Off` (command: `cargo test --lib folder_sync`, from `src-tauri`, log `%TEMP%\ft-a1-red.txt`):

`test result: FAILED. 5 passed; 14 failed` . Failing (representative output): T31 both rows `left: None right: Some(SyncFolder)`; T32a `left: Some(NotExact) right: Some(SyncFolder)`; T32b x3 `left: None right: Some(SyncFolder)`; T33 `left: ["notes","vault","vault2"] right: ["notes","vault2"]`; T35, T38a, T38b, T39 `left: None right: Some(SyncFolder)`; T36 (two rows, via their positive control) and T40 (before I narrowed it, see Deviations) also failed. Passing under Off (as designed): T32b missing-identity, T32c, T34, T42, T43.
Then the real source restored: `cargo test --lib folder_sync` -> `19 passed; 0 failed`.

The TS reproducers (T37) could NOT be shown red: no node_modules.

## Results (execution)
- `cargo test --lib folder_sync`: 19 passed.
- `cargo test --lib folder_fs`: 335 passed, 0 failed (includes all existing folder_fs rows; I1 call-count rows unchanged; wire list row includes `sync-folder`).
- `cargo test --lib sync_folder`: 46 passed. `cargo test --lib saf_tree`: 94 passed (run before the last small walk.rs comment edit; re-ran folder_fs and sync_folder after it).
- `cargo check` (non-test): no new warnings (the 2 shown, `saf_tree/key.rs` unused imports and `app_fs.rs` `sweep_write_temps`, are pre-existing).
- Vitest and `pnpm check`: NOT RUN. `node_modules` and `vitest.mjs` are missing in this worktree; I did not install or junction anything. The TS edits and TS tests are therefore unexecuted, including the `folder_codes_match_the_native_set` twin (it reads `mod.rs` arms; the Rust order I used, `SyncFolder` last, matches the TS list order) and the exhaustive-consumer check the amendment asks `pnpm check` for. Owed by whoever has node_modules (a Gate 2/CI run). Consumers I traced by reading: `resolveRunFolder` maps any non-ok/non-no-folder result to `missing` (Q-A2, so `sync-folder` lands there, as accepted); `folderclient.ts` read path goes through `folderSharedCodeContent`/`folderCodeTag`, so a per-entry `Failed(sync-folder)` reaches the new case.

## Mutants (scratch edits on the working files, restored and hash-verified after each; script `%TEMP%\ft-a1-mut.ps1`, log `%TEMP%\ft-a1-mutants.txt`; each run was `cargo test --lib folder_fs`)
| Mutant | Killed by |
|---|---|
| M12 `same_name` without fold | T32a |
| M13 string prefix instead of components | T34 (also T32a, T33) |
| M14a fence ignored in `address` (pick-only) | T31 x2, T32b x3, T33, T35, T36 x2 |
| M14b record cached per path (`LazyLock`) | T35 (also T31, T32b, T33, T36, T38a/b) |
| M15 walk skip removed | T33 |
| M16 native code string diverges | `folder_codes_use_the_wire_strings` (T41); the TS twin could not run |
| M17 identity branch removed | T32b x3 |
| M18b list omission removed (text branch) | T33 (also T32a) |
| M19 move checks only `from` | T31 |
| M20 fence after the resolver (`hash_fenced`) | T31 (opens assertion) and T32a |
| M21 unreadable/garbage record refuses all | T36 |
| M22a refusal at `address` consumes the Once budget | T38b |
| M22b refusal in the body consumes the Once budget | T38a (and existing `folder_grant_n8b`) |
| M25 pick relation removed | T39 |
| M23, M24 (TS tag to `error`, root check to `folder-missing`) | NOT RUN (no vitest); T37 rows are written to fail on them |
| M18a list omission removed in the lossy (non-text name) branch | SURVIVED: equivalent, see Deviations |

## Deviations from the plan
1. `walk.rs` list: the lossy branch (a child name that is not text) has no fence check. The fence is built from the sync record's text canon (`to_str` at the pick), so a non-text name can never equal a fence segment; M18a survives for that reason. I kept an invariant comment and did not add dead code.
2. Old `walk::list/walk/read_many/hash` kept as `cfg(test)` wrappers; production calls `*_fenced` (avoids touching 65 call sites).
3. `run()` reuses `with_ctx` instead of duplicating the `Ctx` literal.
4. `SyncSource::bound` treats a canon with no root (empty string, relative) as no sync folder (`has_root()`), because an empty canon would otherwise be a prefix of every root and refuse everything; T36 has an "empty canon" row.
5. T36 and T40 as planned are guards that pass before; my T36 rows include a positive control (the producer's record does fence), so two T36 rows fail under `Off`. T40 was narrowed to the link assertions only and passes under `Off`. T32a pre-fix is `not-exact` (resolver), not `Ok` as the plan guessed.
6. Claims after a refused `grant_pick` could not be counted (`claims` is private to `grants.rs`); T39 asserts the refusals, the roots set and that the folder around/sibling still pick.
7. T38 uses a root-level site (grant on the sync folder itself, bound after) and a body-level site (Once handle on `/data` writing `vault/new.txt`); both release the budget.

## Limitations (to state in the PR, as amended at Gate 1)
- A transient `ReadFailed` of the record leaves that call unguarded (MC-14393). An Undo handle over a root that became fenced after the write is refused.
- A sync folder renamed or moved after the pick is unguarded until picked again (F16). Hard links not detected (F17). Real NTFS 8.3/case/junction behaviour below the root rests on the existing resolver proof and the PC rows P1-P6 (not run here; fake-only).
- `localeParity` fails until the translator adds `folderRefusedSyncFolder` to the 7 locales (expected, by brief).

## Amendment requests
None for the Rust. Needed from the orchestrator: a run of `node vitest.mjs run` on the 5 touched TS test files, `pnpm check`, and `localeParity` once translated, from an environment with node_modules.

## Orchestrator addendum (TS runs, 2026-12-21)
- node_modules junction to the main checkout (lockfile identical). `node node_modules/vitest/vitest.mjs run` on folderApproval, folderShare, folderclient, toolGateFolder, folderBackend tests: 250 passed. `svelte-check`: 0 errors. `src/lang` tests: 356 passed after the 7 locales.
- M23 (sync-folder tag removed from the refusal mapping) killed by folderApproval C1/C3/C4 and folderclient C2. M24 (root check maps sync-folder to folder-missing) killed by toolGateFolder T37. Both reverted; files compared byte for byte with the pre-mutation copies.
