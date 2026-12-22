[EDITORIAL]

# #2668 Gate 2 round 1 (opus-reviewer): desktop login entry stale-path repair

## Summary

- **Reviewed.** The uncommitted diff in `C:\Projects\RisuAI\.claude\worktrees\loginrepair` against HEAD/origin base 26b1065e2: `src-tauri/src/login_launch.rs` (+757/-3), `src-tauri/src/lib.rs` (+2), `src-tauri/Cargo.toml` (+4), `src-tauri/Cargo.lock` (+1). Also untracked `Agents/mc/loginrepair.md` (records claims only). Spec: `Agents/stages/2668/PLAN.md` r2, gate1-r1, gate1-r2 (E1 rooted-`%` rows, E3 `try_state` inside the thread).
- **Changed contract.** An unattended start-time writer of the user's persisted OS login entry (HKCU Run value / XDG autostart file). Failure classes checked: re-pointing a valid entry, undoing a disable, writing HKLM or a foreign entry, blocking startup, deadlock/lock order with `desktop_login_set`.
- **Result.** The implementation matches the binding rule (issue #2668, MC-14790 deferred part) and the r2 plan. Render matches auto-launch 0.6.1 byte for byte on both OSes; classification, decision table and the two-phase protocol are correct against the crate source; no probe runs under the lock; one lock, no nesting; HKCU only; macOS never writes; `HIDDEN_START_ENABLED` is unchanged and T-L7 passes.
- **Executed.** `cargo test --lib --locked login_launch`: 31 passed. `cargo check --all-targets --locked` and `cargo check --features measure --locked`: exit 0, no warning from `login_launch`. 32 mutants run (all plan mutants the coder had not run, plus 4 of my own): 29 killed, 3 survived (M9b quoted `%`, fail-safe, CI-only killer; X6 and M19b, my extras outside the plan's list).
- **No SUBSTANTIVE finding.** Four EDITORIAL corrections (a now-false module doc line, a misleading log prefix, a record Kind, and a half-killed mutant claim). No blocking caveat.

## Findings

### E1. EDITORIAL: the module doc now contradicts the code

- `src-tauri/src/login_launch.rs:9` (unchanged by the diff): "The entry is written only when the user toggles it; the OS stays the source of truth ...".
- After this diff `repair_at_start` writes the entry unattended at start (stale-target case). The sentence is now false.
- Correction: name the start-time repair, e.g. "The entry is written when the user toggles it, and at start only to re-point an enabled entry of ours whose target is gone (see `repair_entry`)."
- Follow-up class: fix-in-this-PR as an editorial correction (no behaviour change).

### E2. EDITORIAL: the repair's error log says "not checked" after a write may have happened

- `repair_at_start` logs every `Err` as `the login entry was not checked: {error}` (login_launch.rs, the spawned closure).
- Two `Err` paths in `repair_entry` occur after or during the write: `entry.enable()?` (on Windows the Run value can already be set when the StartupApproved write fails, auto-launch-0.6.1 windows.rs:74-95), and the post-write read-back mismatch ("the entry does not name this copy after the write").
- A reachable case for the read-back mismatch: a running copy whose path makes `classify` return Foreign (Windows `current` containing `%`). The rewrite happens (all R1 conditions held on the old entry), then the read-back is Foreign and the log says "not checked".
- The behaviour is acceptable (the write equals what the manual toggle writes for that path); only the wording misleads a reader of the log.
- Correction: use a prefix that does not deny a write, e.g. `the login entry was not repaired: {error}`, or distinguish the pre-write and post-write errors.

### E3. EDITORIAL: MC-15163 is labelled `Kind: product ruling` but is an orchestrator delta

- `Agents/mc/loginrepair.md`, MC-15163: body starts "**Orchestrator delta implementing MC-14790 and issue #2668.**", not a maintainer answer.
- records.md: "`Kind: product ruling`: the final spec. The maintainer decided what the product does or never does."
- Labelled as a product ruling, the orchestrator's elaborations (byte identity, volume present) would bind later tickets as final spec, for example a later ticket that wants to accept a DE-rewritten autostart file.
- Correction: either cite the maintainer decision this delta implements and mark the elaborations as derived (design choice), or give it the Kind that matches its origin. The session owns its records; no code change.

### E4. EDITORIAL: plan M9 ("`%` not doubled", killed by T-R2 `%f` row) is half killed locally

- Mutant M9a (unquoted branch `arg.replace('%', "%%")` dropped): KILLED by `linux_entry_is_ours_only_when_byte_equal` (the crate table row `%f`).
- Mutant M9b (quoted branch `'%' => escaped.push('%')`): SURVIVED all 31 local tests. No T-R2 table row has a quoted argument containing `%`, and the Target round trips are self-consistent under the mutant.
- Direction: fail-safe. Under M9b `render` diverges from the crate's text for quoted paths with `%`, so a real entry classifies Foreign and the repair skips; it can never cause a write.
- Killer by reasoning: T-R10 on Linux CI (its second path `.../My "App" $x\y%z/risu` is quoted and contains `%`, and the test asserts the crate's bytes equal `render`). Not executed here (Windows host).
- Correction: add one literal `quote_exec` row such as `("/a b%c", "\"/a b%%c\"")` to the T-R2 table so the mutant dies on every host, or state in the hand-back/PR that M9's quoted half relies on T-R10.

## Checked and not findings

- **Windows render** `"\"{path}\" --autostart"` with None for empty/`"`/NUL equals `build_command_line(path, ["--autostart"])` (auto-launch-0.6.1 windows_command_line.rs:3-34; `--autostart` has no space/tab/quote so `push_argument` leaves it bare, :31-34). The crate's one-quote-pair strip is not copied; a quoted `path` renders None, fail-safe.
- **Linux render** equals `build_xdg_autostart_data` (linux.rs:217-235; the `\`-newline continuations strip leading whitespace, so the text is exactly the eight `\n`-joined lines, no trailing newline). `quote_exec` is a character-for-character copy of `quote_xdg_exec_argument` (linux.rs:237-262), verified by diff reading and the crate's own table (T-R2).
- **candidate / unquote_exec**: lenient as designed; ASCII-prefix slicing stays on char boundaries; byte equality in `classify` step 4 makes any decode slip a skip (gate1-r2 injectivity result still applies; code matches the plan's decoder).
- **volume_root**: `X:\` and `\\server\share\` only; `\\?\` and `\\.\` rejected (M7b killed).
- **classify order** Absent, Disabled, Foreign (no candidate), Foreign (render mismatch), Foreign (`%`/no root, or non-absolute Linux), Target: matches the plan. The `%` rule now has the E1 (gate1-r2) rooted rows `C:\100%\x.exe` and `C:\%TEMP%\x.exe`.
- **decide order**: macOS skip, non-Target skip, `current == target` skip, `probe(current) != Ok(true)` skip, Windows `probe(root(target)) != Ok(true)` skip, then `Ok(false)` Rewrite / `Ok(true)` / `Err` skip. Matches plan; an Err never writes.
- **Disable is never undone.** Windows: `is_enabled` = (HKLM||HKCU registered) && StartupApproved(HKLM) && StartupApproved(HKCU) (windows.rs:145-154), so a Task Manager/Settings disable classifies Disabled before any decode. Linux: crate `is_enabled` is file existence (linux.rs:187); DE disables (`Hidden=true`, `X-*-Autostart-enabled=false`) break byte equality. The phase-2 re-read under the lock catches a disable made between phases (T-R6 row). The external-disable race inside the lock (gate1-r2 E2) stays an accepted limitation.
- **HKCU only.** Reader opens `windows_registry::CURRENT_USER` read-only; the writer is the existing `entry_builder` with `WindowsEnableMode::CurrentUser` (windows.rs:59-61 writes `CURRENT_USER` only). An HKLM-only value gives `stored` None, so Absent (S4). Production text has no `LOCAL_MACHINE` (T-R12; M22 killed).
- **Protocol.** Phase 1 (`stored`, `is_enabled`, `classify`, `decide` with probes) unlocked; phase 2 under `serial.lock()` with poison `into_inner`: re-read must equal phase 1, then `enable()`, then a fresh read-back must equal `Target(current)`. No probe in phase 2 (the probe closure asserts the lock is free; M16 killed). `desktop_login_set` takes the same `apply` mutex (login_launch.rs `desktop_login_set`) and nothing else; `repair_entry` takes only `serial`. No nesting, so no lock-order deadlock.
- **Startup never blocked or failed.** `repair_at_start` returns early in debug and `measure` builds and when the state is absent, clones the `AppHandle` into a named thread, calls `try_state` there (gate1-r2 E3 adopted), logs a spawn failure, and has no `unwrap` on the production path. `panic = "unwind"` is kept (Cargo.toml comment), so a panic in the thread stays in the thread; a poisoned `apply` is handled by `into_inner` on both sides.
- **Wiring.** lib.rs: one `#[cfg(desktop)] login_launch::repair_at_start(app.handle());` right after `desktop_shell::setup(app.handle());` in `.setup`; `LoginLaunch` is managed earlier on desktop (lib.rs:973-975). T-L6 needles unaffected (test passes).
- **Home directory parity (Linux).** `stored_file` uses `app.path().home_dir()` = `dirs::home_dir()` (tauri-2.12.7 path/desktop.rs:153-155, dirs 7.0.0); the crate uses `dirs::home_dir()` from dirs 6.0.0 (Cargo.lock). Both call `dirs_sys::home_dir` 0.5.0 (`$HOME`, then passwd), so reader and writer name the same file.
- **Cargo.** `[target.'cfg(windows)'.dependencies] windows-registry = "=0.6.1"`; Cargo.lock adds only ` "windows-registry 0.6.1",` to the `risuai` deps; 0.6.1 is the version auto-launch locks (Cargo.lock: auto-launch deps). `--locked` builds succeed, so the lock is consistent. The Cargo.lock working copy keeps its existing line endings (1-line diff).
- **T-R10 (Linux producer), read only, NOT COMPILED.** I find no compile error: `Some(&text)` to `Option<&str>` coerces through the `Some` call exactly as T-R2's `Some(&stored)` does (which compiles here); `entry_builder(NAME, path)` takes `&String` by deref; `.enable()` resolves to the inherent `AutoLaunch::enable` (returns `auto_launch::Result`, `unwrap` OK); `Command` comes through `use super::*`. Logic: the child (env `RISU_LOGIN_REPAIR_CHILD`, `HOME=<parent tmp>`) runs only itself via `--exact`, the crate writes `$HOME/.config/autostart/RisuTanium.desktop` (`dirs::home_dir` reads `$HOME`), the test reads it through `stored_file` with the same `$HOME`, compares to `render` and `classify`; the parent removes tmp before asserting and checks `1 passed`. The child's own `tmp` differs from the parent's but is used only as path text. Sound by reasoning; CI is its execution.
- **T-R9 reproducer.** Coder's record shows it red on the base with the test added (`one call`, left 0). I did not re-run on 26b1065e2; mutant M18a (the call removed from lib.rs, which is the base state of lib.rs) fails it at the same assertion. It is a text-needle reproducer of the wiring, as the plan says.
- **Records.** MC-15160 (product ruling), MC-15161 (product ruling, dependency), MC-15162 (scope cut, follow-up #2698): consistent with the diff. MC-15162 is applied only to this ticket. MC-14790/MC-14791 are not cited as spec beyond their own tickets.

## Maintainer questions

None.

## Non-blocking improvements

- **N1. Inverted `dead_code` allow on `OsEntry.name`.** `name` is read only in the `#[cfg(windows)]` branch of `stored()`; on Linux and macOS it is written but never read, yet the attribute is `#[cfg_attr(windows, allow(dead_code))]`. Expected effect: a new `field name is never read` warning on Linux CI (warnings do not fail CI; rust-check.yml sets no `-D warnings`). Reasoning only, not compiled for Linux. Fix: `#[cfg_attr(not(windows), allow(dead_code))]` on `name` (keep the Windows allow on `file`). Cost: one token.
- **N2. Volume-root probe error has no row (my mutant X6 survived).** Treating a root probe `Err` as present (`!matches!(.., Ok(false))`) passes all tests. It could only write if the root probe errs while the target probe answers `Ok(false)`. One T-R5 row (root in `failing`, target absent, expect Skip) kills it.
- **N3. A join after the spawn is not detected (my mutant M19b survived).** `spawned.map(|h| h.join())` keeps every T-R9 needle and blocks setup until the repair ends (a hung mount would hang startup, against R4). One needle (`!body.contains(".join(")`) kills it.
- **N4. gate1-r2 N1 (inherited `APPIMAGE`) was not folded.** `current_entry_path` still trusts any inherited `APPIMAGE`; the repair can apply that wrong `current` unattended if the old target is also gone. Pre-existing in `entry_path`, rare, no Linux users yet; the 3-line fix and one row are as described in gate1-r2.

## Rebuttals from the previous round

None (Gate 2 round 1; gate1-r2 had no rebuttals).

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\loginrepair`, HEAD 26b1065e2, tracked changes only in the four src-tauri files; `login_launch.rs` SHA-256 6342E208...70E7, `lib.rs` 98824BD7...BCF2, Cargo.lock 8FFFBEF1...0BB0D7 (unchanged before and after my work; `git status --short` identical). Host Windows 11, cargo/rustc from PATH, offline registry cache. Crate sources: `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\` auto-launch-0.6.1 (`linux.rs` full, `windows.rs:1-200`, `windows_command_line.rs:1-80`, `lib.rs` grep), tauri-2.12.7 `path/desktop.rs`, dirs-6.0.0/7.0.0 and dirs-sys-0.5.0 `home_dir`.

Scratch copy: `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\scratch\wt` (worktree `src-tauri` without `gen/android` and `target`, plus the `gen/android/.../test/resources` and `src/ts` fixture folders that tests include); hash of `login_launch.rs` equal to the worktree's. `CARGO_TARGET_DIR=C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\target`.

EXECUTED (scratch copy):
- `cargo test --lib --locked login_launch`: `test result: ok. 31 passed; 0 failed` (before mutants, and again after restoring, with mtime touched).
- `cargo check --all-targets --locked`: exit 0; warnings only the existing `sha2` imports (saf_tree/key.rs) and `sweep_write_temps` (app_fs.rs).
- `cargo check --features measure --locked`: exit 0; same two existing warnings.
- T-R11 reads real HKCU read-only (absent names); no registry write anywhere.

Mutants (each applied by exact single-match text replacement, run with `cargo test --lib --locked login_launch`, then restored and hash-verified; scripts `g2\mutants.ps1`, `g2\mutants2.ps1`; logs `g2\mut-*.txt`; summary `g2\mutants-summary.txt`). Raw 32 distinct mutants, listed 32, COMPLETE for the plan's unrun list (M1, M5, M6, M8-M14, M16, M18-M25) plus extras M7b, M12b, X6, X7:

| mutant | result | killing test(s) |
|---|---|---|
| M1 target probe Err -> Rewrite | KILLED | decide_rewrites_only_a_stale_target_of_a_present_copy |
| M5 equality -> starts_with | KILLED | linux_entry_is_ours_only_when_byte_equal, nothing_is_written_unless... |
| M6a Windows render unquoted | KILLED | windows_entry_is_ours_only_when_byte_equal |
| M6b Windows render without flag | KILLED | windows_entry_is_ours_only_when_byte_equal |
| M7b `\\?\`/`\\.\` exclusion dropped (extra) | KILLED | windows_entry_is_ours_only_when_byte_equal |
| M8a backslash one layer | KILLED | linux_entry_is_ours_only_when_byte_equal |
| M8b quote/backtick/dollar one layer | KILLED | linux_entry_is_ours_only_when_byte_equal |
| M9a unquoted `%` not doubled | KILLED | linux_entry_is_ours_only_when_byte_equal |
| M9b quoted `%` not doubled | SURVIVED | none locally (E4; T-R10 on CI by reasoning) |
| M10 Linux absolute check dropped | KILLED | linux_entry_is_ours_only_when_byte_equal |
| M11a decide volume-root check dropped | KILLED | decide_rewrites_only... |
| M11b classify volume-root check dropped | KILLED | windows_entry_is_ours_only_when_byte_equal |
| M12 current-exists check dropped | KILLED | decide_rewrites_only... |
| M12b current probe Err counted as present (extra) | KILLED | decide_rewrites_only... |
| M13 macOS skip dropped | KILLED | decide_rewrites_only... |
| M14a lock taken and dropped at once | KILLED | a_stale_entry_is_rewritten_under_the_lock_after_unlocked_reads |
| M14b lock dropped before `enable` | KILLED | a_stale_entry_is_rewritten_under_the_lock... |
| M16 lock taken before phase 1 (probes under lock) | KILLED | 3 T-R6 tests |
| M18a wiring removed from lib.rs | KILLED | the_repair_is_wired_into_setup_on_its_own_thread |
| M18b `cfg!(feature = "measure")` -> false | KILLED | the_repair_is_wired... |
| M18c `cfg!(debug_assertions)` -> false | KILLED | the_repair_is_wired... |
| M19a repair inline, no thread | KILLED | the_repair_is_wired... |
| M19b spawn then join (extra) | SURVIVED | none (N3) |
| M20 `stored_file` honours `XDG_CONFIG_HOME` (run with `XDG_CONFIG_HOME=/xdg`) | KILLED | the_stored_file_is_the_xdg_autostart_file |
| M21a key NotFound -> Err | KILLED | the_run_value_reader_maps_absence_to_none |
| M21b value NotFound -> Err | KILLED | the_run_value_reader_maps_absence_to_none |
| M22 reader opens LOCAL_MACHINE | KILLED | the_repair_never_names_the_machine_hive |
| M23a Rewrite without `enable` | KILLED | a_failed_read_write..., a_stale_entry_is_rewritten... |
| M23b `enable` on a Skip | KILLED | nothing_is_written_unless... |
| M24 Repaired without read-back check | KILLED | a_failed_read_write_or_read_back_is_an_error |
| M25 read-back with `true` instead of `is_enabled` | KILLED | a_failed_read_write_or_read_back_is_an_error |
| X6 root probe Err counted as present (extra) | SURVIVED | none (N2) |
| X7 phase-2 check only "still a Target" (extra) | KILLED | nothing_is_written_unless... |

Harness notes: the first run mis-built M14a (non-binding lock let is a compile error), M14b/M23a/M19a (non-unique find) and M16/M19b (PowerShell comma precedence truncated the replacement); those six were corrected and re-run in `mutants2.ps1`; the table reports the corrected runs only. The coder's own M2, M3, M4, M7(`%`), M15, M17 were not re-run.

REASONING ONLY (not executed): T-R10 compile/logic; N1 Linux warning; E2 reachable `%` case; Explorer `%` expansion (unchanged from gate1-r2); real HKCU write (P-R1 device check, not run; needs the maintainer's approval).

## Artifacts

All outside the repository:
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\gate2-r1.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\scratch\wt\` (scratch copy; restored to the reviewed bytes)
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\g2\` (`ll.diff`, `base-test.txt`, `mutants.ps1`, `mutants2.ps1`, `mut-*.txt`, `mutants-summary.txt`, `check-all.txt`, `check-measure.txt`)
- Shared cargo target dir `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\target` (reused from the coder; rebuilt artifacts).

No repository file, git or index operation was performed.
