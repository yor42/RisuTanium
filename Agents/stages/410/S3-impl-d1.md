STATUS: DONE (S3b part 1), no commit, no TS touched

## Summary
`cargo test --lib --locked sync_folder` (src-tauri, worktree sync3): 187 passed, 0 failed. `cargo check --lib --locked`: only the 2 pre-existing warnings (saf_tree/key.rs unused imports, app_fs sweep_write_temps). No pnpm check run (Rust-only change).

## Files
Changed (CRLF kept): src-tauri/src/lib.rs (manage SessionState; register sync_folder_session_open and _close only), desktop_shell.rs (on_page_load calls session::revoke_on_reload), sync_folder/mod.rs (modules), record.rs (SyncState.inner is Arc<Mutex<Inner>>, OwnedRun, begin_owned_run, Bind enum, SyncState::bind), slots.rs (SlotsCode::Busy, run_on_bound_sink takes begin_run first, read_marker pub(crate)), sink_desktop.rs (exclusive_target resolved before create_temp, cfg(test) refuse_targets seam), tests_sink.rs, tests_slots.rs.
New: sync_folder/base.rs, session.rs, tests_base.rs, tests_session.rs.

## What is in
- session.rs: SessionState (Slot Empty|Idle|Busy{token,revoked}), Lease (take-out, checkpoint, put back on drop), open (order: key-body length, begin_owned_run busy, record, sink, marker vs header folder-changed, bind, only then SyncKeys::from_raw and token; raw zeroized on every path), close (one dirty base write, wipe, release), revoke_on_reload (idle: wipe+drop; busy: flag; an epoch counter so an open racing a reload never installs), commands sync_folder_session_open (raw body copied to Zeroizing, folderId in header x-risu-folder) and sync_folder_session_close, SessionCode wire codes.
- base.rs: BaseFile/BaseInfo/Pending (unknown pending members carried in `rest`), decode (newer v>1, damaged, folder match), BaseStore (record + table files, write_durable with prefix sync-base-tmp-), commit_prepare (table durable, then one record write), commit_advance (refuses a verifyFailed snapId with `order`, clears superseded verifyFailed, deletes old table after), cleanup_tables and cleanup_own_temps (no-ops unless the state is a parsed v1 BaseState::Ok), begin_push never touches verifyFailed and carries prior packs.
- S2 leftovers L1 (slot commands busy under a run) and L5 (CXTIDY) done.

## Tests (rows)
S3-BIND (5 tests incl. race, changed at, not-honoured), S3-FORGET, S3-RELOAD (idle, in-flight, no session, open racing reload via the SyncState hook), S3-SESSION (concurrent busy with a thread, run lock refuses pick/forget/open/slot commands), S3-KEYS Rust side (raw zero after every outcome, close wipes), S3-L1, S3-CXTIDY, S3-TABLEKEEP parts (order, non-durable table, failed record write, crash after commit point, stale cleanup, no cleanup over newer/damaged/missing/read-failed), S3-VFKEEP and S3-VFNOADOPT Rust halves, S3-RESUME Rust half, S3-OWNTEMP, decode order, base at close.

## Mutants (each applied alone via %TEMP%\sync3-d1\mutants.ps1, source restored after; log mutants.txt). All killed:
M-g (s3_bind_the_first_open...), M-s3a (s3_l1 + session run-lock), M-s3d (s3_cxtidy), M-s3e (s3_reload_during_an_in_flight_call), M-s3i (s3_forget), M-s3j (concurrent busy; mutant = blocking sleep instead of busy), M-s3s (tablekeep x2), M-s3u (bind x2), M-s3z (tablekeep x2), M-s3o (vfkeep x2), M-s3v3 (vfnoadopt), M-s3c2 (resume), M-s3q (owntemp), plus removal of the raw-body zeroize in open (5 tests). Each mutant failed a named repository test; the unmutated tree passes 187/187 (also re-run after the mutant loop).

## Deviations / assumptions
1. Mutants ran in place in the worktree (original text held in the script and restored in a finally block; verified by a clean rerun and no mutant text left), not in a scratch copy of src-tauri (full target rebuild).
2. Base record field formats the plan does not pin: snapId/folderId/packs/lineage/verifyFailed must be 26-char base32hex; state, manifestOid, tableCheck, baseState are accepted as tokens of [A-Za-z0-9_-] up to 128 chars; bad/seen/gc are opaque JSON objects; read cap 8 MiB, table cap 256 MiB. tableCheck written by Rust is SHA-256 lower hex. Part 2/TS must match; tighten if wanted.
3. Extra wire codes beyond the plan list: not-bound, marker-not-ok, bad-key-body (SessionCode). Token is a u64 counter.
4. session_close with a wrong token or no session answers `session-gone` (TS should ignore it in its finally).
5. TS-side rows and mutants (M-s3t, S3-KEYS TS half, S3-SESSION no Promise.all, S3-VFNOADOPT TS half, M-s3v1/v2/v4) are not in this part.
6. In SyncState::bind a root.at mismatch answers Bind::RootChanged (open maps it to not-bound); a record that is not honoured answers NotHonoured (open sees it first via observe and answers not-bound).
7. Part 1 session_open does not read the base record; precondition 1 and the cleanups are wired in part 2 (the cleanup functions already refuse every non-Ok state).

## Left for later parts
view.rs/push.rs and their commands (view, read_objects, need, base_read, push_*, repair_*), precondition 1 gating of the cleanups at the call site, seen/bad writes riding the run's record writes (edit_base/flush_base exist), repair_end table drop (needs a BaseFile table helper), S3-PRECOND, the crash-point halves of S3-VFKEEP, S3-RESUME verify, remaining TS rows.
