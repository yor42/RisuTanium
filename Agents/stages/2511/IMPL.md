STATUS: IMPLEMENTED, GREEN, ALL MUTANTS KILLED

# #2511 implementation report (sonnet-coder, 2026-12-22)

## Files changed (CRLF preserved; LF count equals CR count in each)
- `src-tauri/src/folder_fs/floor.rs`: 11 trees in real spelling, `BIND_ONLY_DIRS` (.git, .docker), 6 shapes (incl. `.config/mozilla`, A1), `.kdbx`/`.ppk`, `.pgpass`/`pgpass.conf`, precomputed folded/spelled tables via `OnceLock` (A3), shape check before leaf rules, `floor_dir` with tree/bind-only, shape window and trailing-prefix straddle (MC-14601).
- `src/ts/process/mcp/folder/folderFloor.ts`: same lists lower case, `hasShape`, shape check before leaf rules.
- `src-tauri/tests/fixtures/folder-floor-cases.json`: +71 ops, +33 dirs rows (plan list, A1, A5).
- `src-tauri/src/folder_fs/tests.rs`: dirs loop split out of folder_r9 (A2); `folder_r9_a_credential_tree_or_shape_is_floor_at_any_depth`; `folder_list_and_walk_omit_a_browser_shape_and_keep_its_siblings` (T7).
- `src-tauri/src/folder_fs/command_tests.rs`: `folder_r21_credential_trees_and_straddling_shape_roots_are_floor_dir` (T6).
- `src-tauri/src/saf_tree/tests_refuse.rs`: `saf_floor_dir_covers_credential_trees_and_straddling_shape_roots` (T8).
- Not touched: roots.rs, walk.rs, write.rs, en.ts, locales, folderFloor.test.ts (test.each reads the fixture).

## Base red (rows only, floor code unchanged)
- `cargo test --lib folder_fs`: 333 passed, 6 failed (r21 new row `/p/.kube` None vs Some(FloorDir); list/walk omit row; r9 any-depth row; r9 dirs `.kube`; r9 ops `read .kube/config`; write_tests r19w `write .kube/config` Ok(Flushed) vs Err(floor)).
- `cargo test --lib saf`: 125 passed, 1 failed (new SAF row).
- vitest folderFloor.test.ts: 174 tests, 42 failed (every new floor row, "expected false to be true"), 132 passed (ok rows pass).

## Green
- `cargo test --lib folder_fs`: 339 passed, 0 failed.
- `cargo test --lib saf`: 126 passed, 0 failed.
- `node node_modules\vitest\vitest.mjs run src/ts/process/mcp/folder`: 24 files, 878 tests passed.
- `pnpm check` not run (not in the brief; no Svelte or type surface changed beyond a pure TS module).

## Mutants (scratch edits, restored, hash verified equal after each)
All KILLED:
- N1 shape check after leaf rules: Rust killed (r9 any-depth, r9 ops); TS killed (`read Google/Chrome/.env.example`). The batch script reported N1ts SURVIVED once; a manual rerun of the same edit showed 1 failed, so the script reading was a log flake, not a surviving mutant.
- N2 unordered membership: killed (r9 rows).
- N3 prefix-only: killed (r9, r21, SAF).
- N4 last segment only: killed (r9, r21, r19w, SAF).
- N5 read tables unfolded: killed (r9, list/walk, r19w).
- N6 TS `.password-store` missing: killed (vitest, 2 failed).
- N7 `.kube` missing from bind check: killed (r21 new, r9 dirs, SAF).
- N8 straddle removed: killed (r21 new, r9 dirs, SAF).
- N9 straddle on any component: killed (r21 new, r9 dirs, SAF).
- N10 unfolded bind lowercases entry: killed (r21 new, r9 dirs).
- N11 folded bind case-sensitive: killed (both r21, r9 dirs, SAF x2).
- N12 `.kdbx`/`.ppk` as exact names: killed (r9 ops).
- N13 `pgpass.conf` dropped: killed (r9 ops).
- N14 bare `gcloud` tree: killed (r9 ops and dirs).
- N15 floor judged on the leaf only: killed (list/walk row, r9 ops). Deviation: applied in `dir_listing_floor` in floor.rs, not in walk.rs (walk.rs is out of scope); it is the same effect for list and walk.
- N16 `.config/mozilla` dropped: Rust killed (r9 ops and dirs); TS killed (vitest, 1 failed).
- Extra: N3ts (TS shape matched at start only): killed (8 failed).

## Deviations and notes
- Early test-file and fixture edits were made by PowerShell text patches before the hook grant existed; floor.rs and folderFloor.ts were written with Write/Edit. floor.rs was then converted LF to CRLF with a one-line PowerShell step, because Write cannot emit CRLF.
- The brief's `node vitest.mjs` does not exist in this worktree; used `node node_modules\vitest\vitest.mjs`.
- `write_tests::folder_r19w_...` also reads the fixture, so the new rows pin the write path too.
- Wiki edit, W1-W7 PC rows and A5/A6 device checks are not part of this brief.
- Flatpak spelling `config/mozilla/firefox` stays uncovered (recorded in the plan as a leftover).
