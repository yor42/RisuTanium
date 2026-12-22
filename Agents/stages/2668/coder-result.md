STATUS: IMPLEMENTED, local checks green (Linux-only T-R10 not runnable here)

## Files (worktree C:\Projects\RisuAI\.claude\worktrees\loginrepair, src-tauri)
- src/login_launch.rs: entry() split into current_entry_path() + entry(); new render, quote_exec, candidate, unquote_exec, volume_root, classify, decide, repair_allowed, stored_file, StoredEntry, repair_entry, read_run_value (cfg windows), OsEntry, repair_now, repair_at_start; tests T-R1,2,4,5,6,7,8,9,10(linux),11(windows),12,13. E1 rows (C:\100%\x.exe, C:\%TEMP%\x.exe) added to T-R1. E3: AppHandle cloned into the thread, try_state called there too, early exit kept before the spawn.
- src/lib.rs: 2 lines (cfg(desktop) + login_launch::repair_at_start(app.handle())) after desktop_shell::setup.
- Cargo.toml: [target.'cfg(windows)'.dependencies] windows-registry = "=0.6.1".
- Cargo.lock (via cargo): one line `+ "windows-registry 0.6.1",` in the risuai deps.
- EOL: all files consistently CRLF (login_launch.rs 1399/1399, lib.rs, Cargo.toml). git diff --stat: Cargo.lock 1, Cargo.toml 4, lib.rs 2, login_launch.rs 760 (+, 3 deletions); no whole-file churn. HIDDEN_START_ENABLED untouched; T-L7/T-L8 green.

## T-R9 red on base (before any wiring or production code)
Command: cargo test --lib login_launch::tests::the_repair_is_wired (CARGO_TARGET_DIR=%TEMP%\risu-loginrepair\target)
```
test login_launch::tests::the_repair_is_wired_into_setup_on_its_own_thread ... FAILED
panicked at src\login_launch.rs:653:9:
assertion `left == right` failed: one call
  left: 0
 right: 1
test result: FAILED. 0 passed; 1 failed
```
After the wiring it passes.

## Runs (Windows)
- cargo test --lib login_launch: `test result: ok. 31 passed; 0 failed` (includes T-R11 reading real HKCU read-only; no HKCU write anywhere).
- cargo check --all-targets --locked: Finished, no login_launch warnings (existing warnings: unused sha2 imports in saf_tree/key.rs, dead sweep_write_temps in app_fs.rs).
- cargo check --features measure --locked: Finished, same existing warnings only.
- pnpm check not run (Rust only change).

## Scratch mutants (file restored, hash verified, then re-run 31 passed)
M4 equality dropped: 3 tests fail. M7 percent rule dropped: windows_entry_is_ours_only_when_byte_equal fails (E1 rows). M2 target probe dropped (target exists -> Rewrite): 2 fail. M3 os_enabled ignored: 3+ fail. M15 phase-2 recheck dropped: 3 fail. M17 measure ignored in repair_allowed: debug_and_measure_builds_never_repair fails. First attempt of M4-M15 used a wrong pattern check, nothing was mutated then; the second run is the evidence. Not run: M1, M5, M6, M8-M14, M16, M18-M25 (fixtures exist in the tests for most; not mutation-verified).

## Omissions / caveats
- T-R10 (real producer, cfg linux) was written but not compiled or run (Windows host); it runs on Linux CI. T-R10 needs `1 passed` in the child output, per plan.
- Real HKCU write (P-R1 device check) not performed.
- A stale cargo fingerprint after restoring the file from backup showed 3 failures once (mtime preserved by Copy-Item); after touching the file the run is 31 passed.
- Needle in T-R9 requires the call text `#[cfg(desktop)]\n            login_launch::repair_at_start(app.handle());` within 120 bytes of desktop_shell::setup; CRLF is normalised by source().
- No amendment needed; no git writes.
