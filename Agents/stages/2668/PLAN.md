STATUS: PLAN READY

# #2668 Desktop launch at login: stale-path repair (designer, revision r2 after gate1-r1 [REJECT])

## Summary
- Builds the part MC-14790 deferred (a scope cut, background only). Binding rule from issue #2668: rewrite at start only when the entry is ours, enabled and its target is missing. Never re-point to an existing copy, never undo a disable, HKCU only.
- Design change: forward render plus byte equality replaces the r0 inverse parsers. An entry is `Target(c)` only if its stored text equals, byte for byte, what auto-launch 0.6.1 writes for `c`. Any slip or edit therefore makes it skip.
- macOS is skipped entirely (ruling 3, Kind: scope cut). There is no plist reader.
- Probes run outside the `LoginLaunch.apply` lock (N1). Under the lock the entry is re-read, must be unchanged, and only then written.
- Wiring is one `repair_at_start(app.handle())` call in desktop setup. It runs on its own thread, only logs, and is skipped in debug and `measure` builds and when the state is absent.
- Cargo.toml gains `windows-registry = "=0.6.1"` for Windows (ruling 2). Cargo.lock changes by one dependency line. No app data, TS, en.ts or config change.
- Contract: an unattended start-time writer of a user-owned persisted OS entry. opus-reviewer recommended for both gates.

## Requirements and scope
Sources: issue #2668; MC-14720 and MC-14721 (product rulings); MC-14790 (scope cut); MC-14791 (`HIDDEN_START_ENABLED` stays literal false); 2578 gate1-r1 F1 states 1-3 and E2; rulings 1-3 (Open items).
- R1. The entry is rewritten only if all of these hold:
  - stored text == `render(os, name, c)`, with `c` absolute;
  - the OS reports the entry enabled;
  - `probe(current) == Ok(true)` and `probe(c) == Ok(false)`;
  - on Windows, `probe(volume_root(c)) == Ok(true)`;
  - the re-read under the lock gives the same `Registered`.
- R2. No write on macOS, or when the entry is Absent, Disabled, Foreign or changed. No write when the target exists or its probe errors, when current equals the target or is missing, when the target's root is absent, or in debug or `measure` builds.
- R3. HKCU only. An HKLM-only value never creates an HKCU value.
- R4. Never blocks or fails startup. Errors go to `eprintln!` only.
- R5. The write is serialized with `desktop_login_set` through `apply`. No probe runs while the lock is held.
- Out of scope: hidden start (#2667); uninstall cleanup (ruling 1); macOS (ruling 3); Windows uninstall (NSIS already removes the value).

## Approach and stages
One stage, one PR, in `login_launch.rs` plus the wiring and Cargo files.

**Why forward render.** The rule needs one property: write only when the entry is exactly what we would have written for a path that is now gone. Byte equality with the crate's render states that property directly.
- `quote_xdg_exec_argument` is a prefix-free per-character code. So a matching candidate is the unique path the entry launches, and an extraction slip can only end in a skip.
- The r0 parsers carried explicit rules (escape layers, field codes, key allow-list, disable keys, groups), and each was a site where a mutant could cause a write.
- The render is about 25 copied lines. It is checked against the crate's test strings (T-R1, T-R2) and against the real producer on Linux CI (T-R10). The `=0.6.1` pin (Cargo.toml:83) is guarded by T-R13.

Signatures (binding):
```rust
#[derive(Debug, PartialEq, Eq)] pub(crate) enum Registered { Absent, Disabled, Foreign, Target(String) }
#[derive(Debug, PartialEq, Eq)] pub(crate) enum Repair { Skip(&'static str), Rewrite }
#[derive(Debug, PartialEq, Eq)] pub(crate) enum Outcome { Unchanged(&'static str), Repaired }
pub(crate) fn render(os: &str, name: &str, path: &str) -> Option<String>;
pub(crate) fn quote_exec(arg: &str) -> String;                       // copy of quote_xdg_exec_argument
pub(crate) fn candidate(os: &str, stored: &str) -> Option<String>;   // lenient
pub(crate) fn volume_root(os: &str, path: &str) -> Option<String>;
pub(crate) fn classify(os: &str, name: &str, stored: Option<&str>, os_enabled: bool) -> Registered;
pub(crate) fn decide(os: &str, registered: &Registered, current: &str,
                     probe: impl Fn(&Path) -> io::Result<bool>) -> Repair;
pub(crate) fn repair_allowed(debug: bool, measure: bool) -> bool;    // !debug && !measure
pub(crate) fn stored_file(os: &str, home: &Path, name: &str) -> Option<PathBuf>;
pub(crate) trait StoredEntry: LoginEntry { fn stored(&self) -> Result<Option<String>, String>; }
pub(crate) fn repair_entry<E: StoredEntry>(os: &str, name: &str, entry: &E, current: &str,
    probe: impl Fn(&Path) -> io::Result<bool>, serial: &Mutex<()>) -> Result<Outcome, String>;
#[cfg(windows)] pub(crate) fn read_run_value(key_path: &str, name: &str) -> Result<Option<String>, String>;
#[cfg(desktop)] pub(crate) fn repair_at_start<R: Runtime>(app: &AppHandle<R>);
```

**`render`**
- windows: None if `path` is empty or contains `"` or `\0`; otherwise `"\"{path}\" --autostart"`. This is `build_command_line(path, ["--autostart"])` (windows_command_line.rs:3-34). The crate strips one quote pair; that is not copied. A quoted input gives None here, and the crate's output could not equal the stored text in that case anyway.
- linux: a verbatim copy of `build_xdg_autostart_data(name, path, ["--autostart"])` with `quote_exec` (linux.rs:217-262). No trailing newline.
- Any other OS: None.

**`candidate`**
- windows: `strip_prefix('"')?.strip_suffix("\" --autostart")?`.
- linux: take the first `Exec=` line and strip ` --autostart`.
  - Quoted value: decode left to right. `\\\\` → `\`; `\\"`, ``\\` ``, `\\$` → the character; `\n`, `\t`, `\r` → the control character; `%%` → `%`; anything else passes through.
  - Unquoted value: `%%` → `%`.
- Any other OS: None.

**`volume_root`** (windows): `X:\` or `\\srv\share\` (both parts non-empty); otherwise None, including `\\?\`.

**`classify`**, in order:
1. `None` → Absent.
2. `!os_enabled` → Disabled. This is where Windows StartupApproved reaches us.
3. No candidate → Foreign.
4. `render(os, name, &c) != Some(stored)` → Foreign.
5. Windows `c` with `%` or no volume root → Foreign; Linux `c` not starting `/` → Foreign.
6. Otherwise `Target(c)`.

**`decide`**, in order:
1. `os == "macos"` → `Skip("macos")`.
2. Not a Target → Skip.
3. `current == c` → Skip.
4. `probe(current) != Ok(true)` → Skip.
5. On Windows, `probe(root(c)) != Ok(true)` → Skip.
6. `probe(c)`: `Ok(false)` → Rewrite; `Ok(true)` → `Skip("target exists")`; `Err` → `Skip("unknown")`.

**`repair_entry`**
- Phase 1, unlocked: `r1 = classify(stored()?, is_enabled()?)`, then `decide`. A Skip returns `Unchanged`.
- Phase 2, under `serial.lock()` (a poisoned lock goes through `into_inner`):
  1. `r2 = classify(stored()?, is_enabled()?)`. If `r2 != r1`, return `Unchanged("changed")`.
  2. `enable()?`.
  3. A fresh `classify(stored()?, is_enabled()?)`. If it equals `Target(current)`, return `Repaired`; otherwise return `Err`.
- No probe runs in phase 2.

**`stored_file`**: linux → `home/.config/autostart/<name>.desktop` (linux.rs:206-209, 289-294). Any other OS → None.

**Real seam**: `OsEntry { auto: AutoLaunch, name, file: Option<PathBuf> }`.
- Windows `stored` = `read_run_value(RUN_KEY, &name)`. HRESULT 0x80070002 from `CURRENT_USER.open` or from `get_string` → `Ok(None)`; any other error, including a wrong value type → `Err`.
- Unix `stored`: no file → `Ok(None)`; `fs::read` NotFound → `Ok(None)`; not UTF-8 → `Err`.
- `home` is `app.path().home_dir()`.

**Refactor**: split `entry()` (login_launch.rs:206-213) into `current_entry_path()` plus the unchanged `entry_builder`.

**`repair_at_start`**:
1. Return unless `repair_allowed(cfg!(debug_assertions), cfg!(feature = "measure"))`.
2. If `try_state::<LoginLaunch>()` is None, `eprintln!` and return. This is defensive: the state is managed on desktop (lib.rs:973-975).
3. Spawn the thread `"risu-login-repair"`. It calls `repair_entry(std::env::consts::OS, &package_info().name, …, |p| p.try_exists(), &state.apply)` and logs `Repaired` or `Err`.

**Wiring**: in lib.rs, after `desktop_shell::setup(app.handle());` (lib.rs:1014-1017), add `#[cfg(desktop)] login_launch::repair_at_start(app.handle());`.

## Expected files
- `src-tauri/src/login_launch.rs` (code and tests).
- `src-tauri/src/lib.rs` (2 lines).
- `src-tauri/Cargo.toml`: a new `[target.'cfg(windows)'.dependencies]` table with `windows-registry = "=0.6.1"`.
- `src-tauri/Cargo.lock`: one line in the `risuai` deps list; record the diff.
- `Agents/stages/2668/STAGE_HANDOFF.md` and `Agents/mc/<ticket>.md` (rulings 1-3 with Kinds, and the macOS follow-up issue).

## Invariants and compatibility
- I1. No write unless every R1 condition holds and the OS is not macOS.
- I2. Any byte difference from the crate output blocks the repair. That covers user or DE edits, disable keys, CRLF and a trailing newline.
- I3. HKCU only: the production code has no `LOCAL_MACHINE`. T-L8 needles hold (one `WindowsEnableMode::CurrentUser`, no `AutoLaunch::new`).
- I4. T-L7 unchanged (MC-14791).
- I5. The entry name stays `package_info().name`, which NSIS `DeleteRegValue` matches.
- I6. No app data or format touched (MC-175, MC-223, MC-350, MC-774).
- I7. Release desktop builds only.
- I8. No probe runs while `apply` is held.

## Acceptance scenarios
- S1. Portable folder or AppImage moved: the entry is rewritten once to the current path.
- S2. A second copy, a measure build or a release build runs while the target exists: unchanged.
- S3. Windows StartupApproved off, or a Linux `Hidden=true` or `X-*-Autostart-enabled=false` edit: unchanged.
- S4. HKLM-only value: no HKCU value is created.
- S5. Foreign or edited entry, non-UTF-8 file, or a read error: unchanged and logged; startup continues.
- S6. Target on an absent drive or UNC share: unchanged.
- S7. The repair runs off the setup thread. A toggle between read and lock wins. A slow probe holds no lock.
- S8. Debug and measure builds never repair.
- S9. macOS never writes; a moved app there needs a re-toggle.

## Required tests
All tests are in `login_launch.rs` `mod tests`; pre-fix base 26b1065e2. Only T-R9 can fail by assertion on the base. The rest use new API, so they are guards validated by mutants.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-R1 | S1, S5 (Windows) | compat guard, passes after only | n/a | Crate row (windows_command_line.rs:71-72): `render("windows",_,r"C:\app.exe") == r#""C:\app.exe" --autostart"#`. Round trip → Target for `C:\Users\John Doe\app.exe`, `\\server\share name\app.exe`, `C:\雪\app.exe`. Foreign: unquoted; no flag; `--autostart x`; double space; `"" --autostart`; embedded `"`; `%LOCALAPPDATA%\x.exe`; `\\?\C:\x.exe`; `x.exe` |
| T-R2 | S1, S3, S5 (Linux) | compat guard | n/a | Crate quoting table (linux.rs:326-336) verbatim through `quote_exec`. Round trip → Target for `/opt/risu/risutanium`, `/home/u/My Apps/Risu.AppImage`, `/home/u/a"b$c\d%e`, `/home/u/雪/R.AppImage`, a path with `\n`, `/opt/100%/r`. Foreign: render + `\nHidden=true`; `X-GNOME-Autostart-enabled=false` inserted before `Terminal=false`; render + `\n`; CRLF; Exec `%U`; relative `risu`; render for name `Other`; no `--autostart` |
| T-R4 | S3, S9 | compat guard | n/a | None → Absent. Valid Windows or Linux entry with `os_enabled=false` → Disabled. macOS text → Foreign |
| T-R5 | S1, S2, S6, S9 | compat guard | n/a | Fake probe set. (a) Linux rewrite; (b) target exists; (c) target probe Err; (d) Absent, Disabled, Foreign; (e) current == target; (f) current missing; (k) current probe Err; (g) `E:\` missing; (h) UNC root missing; (i) macOS Target with target missing → `Skip("macos")`; (j) Windows rewrite |
| T-R6 | S1-S5, S7 | compat guard | n/a | FakeRegistry logs `(op, serial.try_lock().is_err())` for every `stored`, `is_enabled` and `enable`; `enable` writes `render(current)`; probes assert the lock is free. Rows: stale → log `[stored F, is_enabled F, stored T, is_enabled T, enable T, stored T, is_enabled T]`, Repaired. No `enable` for: StartupApproved off; HKLM-only (`stored None`, enabled); target exists; foreign args; Linux `Hidden=true` file with target missing; phase-2 `stored` == `render(current)` (toggled) → `Unchanged("changed")`; phase-2 `is_enabled` false; macOS. Err for: `stored` Err; `enable` Err; re-read mismatch; post-enable `is_enabled` false |
| T-R7 | path | compat guard | n/a | linux → `home/.config/autostart/RisuTanium.desktop`; macos and windows → None |
| T-R8 | S8 | compat guard | n/a | 4 rows; only `(false,false)` → true |
| T-R9 | wiring | **regression reproducer, DESIGNED, NOT DEMONSTRATED** | On 26b1065e2 the body compiles (only `include_str!` and string ops) and fails at "the repair is wired into setup": `login_launch::repair_at_start(app.handle())` is absent from `.setup(` | lib.rs: once, under `#[cfg(desktop)]`, after `desktop_shell::setup(app.handle());`. login_launch.rs production: `repair_allowed(cfg!(debug_assertions), cfg!(feature = "measure"))` once; `name("risu-login-repair"` once; `try_state::<LoginLaunch>()` present |
| T-R10 | S1, real producer (MC-329) | compat guard, Linux CI | n/a | Self-spawned child with `HOME=<tempdir>` and `RISU_LOGIN_REPAIR_CHILD=1` runs the real `entry_builder("RisuTanium", p).build()?.enable()` for `/opt/risu/risutanium` and `<tmp>/My "App" $x\y%z/risu`. Asserts file bytes == `render("linux","RisuTanium",p)` and `classify == Target(p)`. Parent asserts success and `1 passed` |
| T-R11 | S4 reader | compat guard, local Windows only | n/a | `read_run_value(RUN_KEY, "RisuTanium-absent-<pid>")` and `read_run_value(r"Software\RisuTanium-absent-<pid>", "x")` both `Ok(None)`. Read only |
| T-R12 | S4 | compat guard | passes on base | Production code has no `LOCAL_MACHINE`; T-L7 and T-L8 unchanged |
| T-R13 | render drift | compat guard, passes after only | n/a | `include_str!("../Cargo.toml")` contains `auto-launch = "=0.6.1"` and `windows-registry = "=0.6.1"`; the message names `render` as the code to re-check on a bump |

T-R3 (plist) is removed.

Session runs:
- `cargo test --lib login_launch` (Windows).
- `cargo check --all-targets --locked`.
- `cargo check --features measure --locked`.
- The T-R9 pre-fix failure on 26b1065e2 in scratch, before calling it a reproducer.

CI runs the Linux rows, including T-R10.

## Mutants to kill
| # | mutant | killed by |
|---|---|---|
| M1 | target probe Err counts as missing | T-R5 (c) |
| M2 | target probe dropped | T-R5 (b), T-R6 |
| M3 | `os_enabled` ignored | T-R4, T-R6 StartupApproved |
| M4 | byte equality dropped (Target whenever a candidate is extracted) | T-R2 Hidden and X-GNOME rows, T-R6 Hidden row |
| M5 | equality relaxed to `starts_with(render)`, so appended `Hidden=true` or `X-*-Autostart-enabled` keys are accepted (E2) | T-R2 appended-Hidden row, T-R6 Hidden row |
| M6 | Windows render unquoted, or without ` --autostart` | T-R1 crate row |
| M7 | Windows `%` or `\\?\` rejection dropped | T-R1 |
| M8 | `quote_exec` with one escape layer | T-R2 table, T-R10 |
| M9 | `%` not doubled | T-R2 `%f` row |
| M10 | Linux absolute check dropped | T-R2 relative row |
| M11 | volume-root check dropped | T-R5 (g), (h) |
| M12 | current-exists check dropped | T-R5 (f) |
| M13 | macOS skip dropped | T-R5 (i) |
| M14 | `enable` or a phase-2 read outside the lock | T-R6 log flags |
| M15 | phase 2 skips `r2 == r1` | T-R6 toggled row |
| M16 | phase 1 (the probes) moved under the lock | T-R6 probe assertion and flags |
| M17 | `repair_allowed` ignores `measure` (and, separately, `debug`) | T-R8 |
| M18 | wiring removed, or a `cfg!` replaced by `false` | T-R9 |
| M19 | repair inline, no thread | T-R9 |
| M20 | `stored_file` uses `XDG_CONFIG_HOME` | T-R7, T-R10 |
| M21 | reader maps NotFound to Err | T-R11 (local only, not CI-killable) |
| M22 | reader opens `LOCAL_MACHINE` | T-R12 |
| M23 | Rewrite without `enable`, or `enable` on a Skip | T-R6 |
| M24 | `Repaired` without the re-read check | T-R6 mismatch row |
| M25 | re-read passes `true` instead of a fresh `is_enabled()` | T-R6 post-enable row |

Excluded:
- Swapped `cfg!` arguments: an equivalent mutant (E2).
- Lenient `candidate` mutants: they fail safe by construction, and any that lose a positive are killed by the T-R1 and T-R2 round trips.

Review-checked only:
- `try_state` None return.
- The real registry write (P-R1).
- DE behaviour.

## Risks and trade-offs
- **Exact bytes.** A DE rewrite (for example GKeyFile adding a newline) or a Windows path containing `%` disables auto-repair. Re-toggle is the fallback, so this fails safe.
- **Render drift.** Linux is caught by T-R10 on CI. Windows relies on the crate test strings plus the T-R13 pin.
- **Unmounted unix volume.** The running copy takes over the entry; accepted in gate1-r1. A hung mount stalls only the repair thread.
- **Restore during the repair.** A target restored between the probe and the write is still re-pointed. The window is milliseconds; accepted.
- **StartupApproved.** Windows `enable` sets HKCU StartupApproved to enabled. It is only reached after `is_enabled` read true under the lock.
- **Accepted limitations for the PR body:**
  - Leftover Linux entries get re-pointed by a reinstall (ruling 1).
  - macOS is re-toggle only (ruling 3).
  - The exact-bytes and `%` limits above.
- **Device check P-R1 (Windows).** It writes the maintainer's real HKCU Run value, so it needs an AskUserQuestion approval and a release non-measure build. Steps: toggle on from A, move A to B, start B (the value names B). Start C while B exists (unchanged). Disable in Task Manager, then start (unchanged). Toggle off. Linux is NOT RUN on hardware; T-R10 covers the format only.

## Finding dispositions
- F1: ADDRESSED with closure (a), per ruling 3. `decide` row 1, T-R5 (i), M13. The plist parser, T-R3, the AppTranslocation rule and the old M7, M13 and M20 are removed.
- E1: ADDRESSED. Status is PLAN READY; rulings are recorded; reinstall re-point is an accepted limitation.
- E2: ADDRESSED. There are no dedicated disable rules left. The property-breaking mutant is M5 (with M4). T-R6 has a `Hidden=true` row asserting no `enable`. The swapped-`cfg!` mutant is dropped as equivalent.
- E3: ADDRESSED. The T-R6 log carries the lock flag on every `stored`, `is_enabled` and `enable` call.
- E4: ADDRESSED. The re-read uses a fresh `is_enabled()` under the lock (M25). `try_state` None makes `repair_at_start` return. `read_run_value` takes a `key_path` argument.
- N1: ADOPTED (two phases, I8, M15, M16).
- N2 / Simpler path: ADOPTED; the justification is in Approach.

## Premises
- P1 REOPENED, crate formats:
  - windows_command_line.rs:3-58, with tests at :65-117;
  - linux.rs:217-262, with tests at :326-336;
  - the XDG location (linux.rs:206-209, 289-294);
  - `enable_xdg_autostart` truncates, writes the render and needs no existing path (linux.rs:45-66).
- P2 REOPENED, worktree:
  - `entry_builder` (login_launch.rs:194-204);
  - `apply` and `desktop_login_set` (login_launch.rs:159-168, 268-283);
  - T-L7 and T-L8 (login_launch.rs:625-644);
  - the state is managed on desktop (lib.rs:973-975);
  - the setup position (lib.rs:1014-1017);
  - the pin (Cargo.toml:83);
  - `get_string` (windows-registry key.rs:149-151).
- P3 INHERITED FROM SIZING / r0, confirmed in gate1-r1:
  - `is_enabled` semantics (windows.rs:145-190) and the Windows `enable` write;
  - same `home_dir` as the crate;
  - Cargo.lock (windows-registry 0.6.1 at :6033) gains no package;
  - CI is ubuntu-only;
  - NSIS removes the value;
  - the trampoline exits before the builder;
  - the absent-root probes give `Ok(false)`.
- P4 UNVERIFIED: DE disable keys and rewrite behaviour, and `APPIMAGE` persistence. Neither is decision-critical under byte equality.

## Open items
- Ruling 1 (Kind: product ruling): uninstall leftovers are harmless; no cleanup.
- Ruling 2: the direct `windows-registry =0.6.1` dependency is approved.
- Ruling 3 (Kind: scope cut): macOS is skipped. The session files the follow-up issue and names it in `Agents/mc/<ticket>.md` and the PR body.
- Reviewer route: opus-reviewer recommended; the Orchestrator decides.
- P-R1 needs an AskUserQuestion approval (the personal device's registry).

## Artifacts
This file only. No repository, git or index operation.
