STATUS: COMMIT A IMPLEMENTED (not committed, not staged). Host: Windows 11, C: NTFS, rustc stable-x86_64-pc-windows-msvc, node 24.19.

# implA: S4af commit A (A1 probe walk, A2 ensure_stage_dir, A4 cleanup_other_stages, vectors, TS lockstep, #2781 rows T1/K5/T5-Rust/T6)

## Summary
- Worktree `C:\Projects\RisuAI\.claude\worktrees\sync4af`, branch claude/sync4af, no git writes.
- Green: `cargo test --lib --locked sync_folder`: 379 passed, 1 failed, 1 ignored. The 1 failure is `tests_vectors::s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` ("the probe's guard admits every key rule 1 admits: assets/a:b.png"). It is PRE-EXISTING on this Windows host: it failed identically in the red run, when no production file was changed yet (keyCases 'p' with windows=false asserts a colon key through the host's own path rules). It is not caused by this change. It should pass on Linux CI (unverified here).
- Green: `node node_modules\vitest\vitest.mjs run src/ts/drive/sync`: 23 files passed, 617 tests passed (before: 616 incl. the K8 row failing; see E1).
- `pnpm check` not run (as instructed).
- `cargo` warning `unused imports Digest and Sha256` (saf_tree/key.rs) is pre-existing and untouched.

## Changed files (git diff --stat, 12 files, +533/-52)
Production: src-tauri/src/sync_folder/pull.rs (+probe walk, seams `Step`, `leaf_answer_of`, `link_answer_of`, `is_device_form`, `names_a_device`, `ancestor_step`, `walk_answer`; `probe_of(base,path,memo)`; `run_stage_objects` calls `ensure_stage_dir` after the key and order checks; N11 doc and run_stage_objects doc), stage.rs (`cleanup_other_stages`, `ensure_stage_dir`), push.rs (`run_recover` adds `cleanup_other_stages` to `stages_removed`, right after the bound folder's `cleanup_stages`, after `stop_newer` and the phase check; doc).
Tests: tests_pull.rs, tests_push.rs, tests_stage.rs (RecOps now `pub(super)`, logs `sync_dir:<path>` and `create_dir_all:<path>`, `refuse_sync_dir`, `at_prefix`; the `ops.at("sync_dir")` use in the stageorder test now `at_prefix("sync_dir:")`), tests_vectors.rs (two case names), src/ts/drive/sync/tests/syncVectors.json (regenerated with SYNC_VECTORS_WRITE=1: rust section only; 4 changed lines: name, answer 0 -> 3, name, reply 0202010000 -> 0202010003), syncNativeFake.ts (FolderModel.probe under-a-file rule, doc wording), syncVectors.test.ts (code map `'cannot-hold': 3`, probe title and expectation, module function `replyFamily` plus its T6 row), syncNativePull.test.ts (probe test title and `'cannot-hold'` for `assets/f.png/x.png`), syncPullRows.test.ts (E1 row and K8).
Line endings: all seven .rs and four .ts files stay CRLF (0 lone LF checked); syncVectors.json is written LF by the producer (git reports i/lf w/lf, unchanged convention).

## Design as built
- Probe: device check first (Windows only, `std::path::absolute` then `is_device_form`; an `absolute` error is `Io`, E5a). Leaf `symlink_metadata`: dir FOLDER, symlink CANNOT, other FILE, Err via `leaf_answer_of` (InvalidFilename CANNOT, NotFound/NotADirectory walk, else Io). Walk (nearest first, `<base>/assets` included, stops at `base`): per ancestor device check, then `symlink_metadata`: dir ABSENT; symlink then `fs::metadata` (dir ABSENT, other CANNOT, error via `link_answer_of`: NotFound/NotADirectory CANNOT, else Io); other CANNOT; Err via the same `leaf_answer_of` (E4: one classifier for leaf and walk). Verdicts memoised per request by ancestor path.
- `ensure_stage_dir` (E5b): called inside `run_stage_objects` after the view/key/order checks, before `stage_all`: `create_dir_all(snap)` (error Io), then flushes folder dir, `sync-stage`, local, errors ignored.
- `cleanup_other_stages`: dir entries only (`DirEntry::file_type`, no link follow), names that parse as Id26, not the bound id; per folder `BaseStore::new(local,&id).read(ops)`, `cleanup_stages` under that record, then non-recursive `remove_dir` only when the record is Missing or Ok. The count joins `stages_removed`.

## E1-E5 and the plan's checklist
- E1: rows flipped by the FolderModel change, found by running the sync suite after the FolderModel edit: exactly ONE: syncPullRows.test.ts row 'a target key under a local file' (was `['local:assets/a:folder','target:assets/a/b.png:folder']`, now `...:store+folder`). Failing text before the edit: `- "target:assets/a/b.png:folder" + "target:assets/a/b.png:store+folder"`. K8 added as `S4af-UNDERFILE` (same shape: both reasons, `pullBegin` never logged, nothing written, discard). Other rows asserting the shape: none (grep of the file plus the full suite run).
  K8's second arm (an UNLISTED cannot-hold key stops before pullBegin) is already carried by the existing row 'a path the host cannot hold is a stop with reason store and the discard close'; the fake has no way to hold an unlisted file under which a key sits, so I did not add a duplicate.
- E2: RecOps logs `create_dir_all:<path>`; D1 asserts create_dir_all precedes the three flushes (folder dir, sync-stage, local in that order), all before the first `create:temp`. M15d (flush before create) and M15e (reversed order) are killed.
- E3: RecOps `pub(super)`, D1/D2 in tests_pull.rs; `ops.at("sync_dir")` fixed; stale wording fixed in syncNativeFake.ts doc and in tests_pull.rs ("its descendants cannot be held"); K1 has the arm with `assets` itself a file (kills M6b).
- E4: the walk classifies `symlink_metadata` errors through `leaf_answer_of` (killed by the K5 table: M9). The link arm has its own pure `link_answer_of` with a table row (M9b killed). Residue: the two `match` arms in `ancestor_step` that map `Step::Io` to `Err(Io)` are not killable without an injected error kind at a real path (M9c, below).
- E5: `absolute` error is `Io`; `ensure_stage_dir` runs after the key and order checks.

## Red evidence on the base (production files unchanged; run `cargo test --lib --locked sync_folder`, log implA\red1.txt)
Failing assertions (host Windows):
- K1 `s4af_probe_a_key_under_a_file_cannot_be_held`: left `[0,0,0,0,1,0,0,1]` right `[3,3,3,0,1,0,0,1]` ("under a file at any depth cannot be held ...").
- edited `s4a_probe_answers_folder_file_and_absent_per_key_in_request_order`: left `[2,2,1,0,0,0]` right `[2,2,1,0,3,0]`.
- K2/K4 `s4af_probe_a_dangling_link_above_a_key_...`: left `[0,0,0,1,0,0]` right `[3,3,0,1,0,3]`.
- K3 `s4af_probe_a_link_at_the_key_cannot_be_held`: left `[1,1,1,2]` right `[3,3,3,2]`.
- K6 `s4af_probe_a_key_this_host_maps_to_a_device_...`: left `[0,0,0,0]` right `[3,3,3,0]`. DEVIATION: the plan predicted `Err(Io)` (os 1) on the base; on this host the base answers ABSENT for `assets/nul`, still red.
- D1 `s4af_stage_objects_makes_the_snap_directory_...`: `sync_dir:...\sync-stage\ffff...` missing in the event list (only the snap dir flush exists).
- D3 `s4af_recover_reclaims_stages_...`: `stages_removed` left 1 right 4.
- D4 `s4af_recover_a_newer_view_deletes_no_other_folders_stage`: after the newer view is gone, `stages_removed` left 0 right 1. (The plan called D4 a guard that passes on the base; mine also asserts the later reclaim, so it is red on the base. Its first half, "nothing deleted under a newer view", passes before and after.)
- vectors: `s4a_vec_rust_producer_regenerates...` and `s2_vec_rust_producer_regenerates...` red after the case-name edit until regenerated.
Rows green on the base by design: T1 (guard, MA19-j), D2 (guard, vacuous on the base: the base never flushes ancestors), K4 arms inside the dangling-link row, K5/`is_device_form` rows and T5-Rust: they need new symbols (K5, is_device_form: base is a compile error) or pass on the base (T5 guard, T1).
D3 link arm runs here (a dir link was created: M24 fails on it); on a host that cannot make links it prints a diagnostic and skips.

## Mutants (scratch mirror `%TEMP%\sync4af\mut\src-tauri`, never in the repo; sweep results `mut\results.txt`, rerun after a stale-mtime fix in the script; `BASE` row only the pre-existing vectors failure)
Killed (mutant -> failing row):
- M1 walk removed -> K1, edited probe row, dangling-link row, K6 row, vectors regenerate rows.
- M2 ancestor link not resolved -> dangling-link row (K4 arm).
- M3 dangling ancestor treated as dir -> dangling-link row (K2 arm).
- M4 leaf link answers FILE -> K3 row.
- M5 walk stops at first missing ancestor -> K1 (deep arm) and dangling-link row.
- M6b walk stops before assets -> K1 (`assets` is a file arm).
- M7 device check removed, M8 device check on leaf only -> K6 row.
- M9 leaf other kinds CANNOT, M9b link other kinds CANNOT -> `s4af_probe_a_failed_metadata_is_classified_by_its_kind` (K5, ENAMETOOLONG-d).
- MA19-j range revoke removed -> T1 `s4af_stage_all_a_revoked_session_stops_before_the_next_range_is_read`.
- MA82-c cap `>=` -> `s4af_probe_the_key_cap_counts_utf8_bytes_of_multibyte_keys` and the existing cap row.
- M15a, M15b, M15c (each parent flush removed), M15d, M15e -> D1.
- M16 flush error propagated -> D2.
- M17 call removed -> D3 and D4. M18 keep None -> D3. M19 over damaged/newer -> D3. M20 remove_dir regardless -> D3 (k, empty dir under a newer record). M22 remove_dir_all -> D3. M23 cleanup before stop_newer -> D3 and D4. M24 entry type follows links -> D3 link arm.
Not killed, with reasons:
- M9c (`ancestor_step`: the `Step::Io` arm mapped to CANNOT): survives. Producing an error kind other than NotFound/NotADirectory/InvalidFilename at a real ancestor needs an unreadable directory (permissions) which Windows tests cannot make portably; the classification itself is pinned by K5. Argued equivalent to the seam-covered rule, not proven.
- Same for the `ancestor_step` link arm `_ => Err(Io)` (no separate mutant run).
- M6 (NotADirectory in the walk is Io): Linux-only (ENOTDIR). Not run: no WSL/Linux run was done. K1's deep arm has no cfg gate and is asserted by CI on Linux; a mutant branch on CI would be needed to confirm.
- M21 (non-Id26 or file entries deleted): not runnable as a mutant, because only a parsed `Id26` reaches the cleanup by type; D3 pins stray file and `not-an-id/` staying.
- M10..M14 (FolderModel/TS fold/R3), R2.., T3/T4/T5-TS/T7: M10 (FolderModel rule removed) was not run as a scratch mutant; K7/K7b would fail by construction (old model answers 'absent'), not executed. M11-M14 and R/T3/T4/T5-TS/T7 belong to commit B.

## Items not done in commit A (not assigned or out of file scope)
- pullClasses.ts fold, R2..R3 rows, T3, T4, T5-TS arm, T7 and the BIGPARENT title (commit B).
- D2's "guard" nature stands; K7 consumer fed by the regenerated vectors is exercised by `syncVectors.test.ts` (probe test and folderCases code map).

## Deviations from the plan
1. K6 base behaviour was ABSENT, not `Err(Io)`, on this host (see above).
2. D4 is red on the base (second half), not a pure guard.
3. K8: a single new row; the "unlisted cannot-hold" arm is the existing row.
4. `Step` enum and three pure seams are `pub(crate)` in pull.rs (the plan named `leaf_answer_of` and `is_device_form`; `link_answer_of` is the E4 seam).
5. The device check is also memoised for free: it runs inside `ancestor_step`, whose verdict is memoised per request (the Gate 1 advisory); the leaf is checked once per key.

## Not run / unverified
- Linux execution of any row (CI will run K1 deep arm, D1-D4, T1, K5 on Linux). The `cfg(windows)` K6 and link rows ran on this host only.
- Win10 device mapping (UNCERTAIN, no host).
- `pnpm check`.
