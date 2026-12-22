[REJECT]

# #2668 Gate 1 round 1 (opus-reviewer): desktop login entry stale-path repair

## Summary

- Plan under review: `C:\Projects\RisuAI\.claude\worktrees\loginrepair\Agents\stages\2668\PLAN.md` (22379 bytes, written 2026-12-22 15:43), against worktree HEAD 26b1065e2. The worktree has no tracked changes; `Agents/stages/2668/` is the only untracked path.
- Changed contract: a new unattended writer, at start, of the user's persisted OS login entry (HKCU Run value, XDG autostart file, LaunchAgent plist). Failure classes checked: it re-points a valid entry, undoes a disable, writes an HKLM or foreign entry, or blocks startup.
- On Windows and Linux the plan meets the binding rule (issue #2668; F1 states 1-3 of 2578 gate1-r1). I checked the crate-format, location, `is_enabled` and lock premises against auto-launch-0.6.1, windows-registry-0.6.1, dirs/dirs-sys and the Cargo.lock, and all of them hold.
- One SUBSTANTIVE finding (F1). On macOS the plan rewrites the LaunchAgent plist while a "Login Items > Allow in the Background" disable is invisible to the app. The plan's own Risks section says it is UNVERIFIED whether that rewrite re-enables the item. So the binding "never undo a desktop-level disable" is not shown to hold on one platform, and nothing in the plan closes that. The cheapest closure is a one-row macOS skip, which also removes the plist parser.
- Simpler path (advisory): the strict inverse parsers are larger than the rule needs. A forward render of the crate's own output plus byte equality gives the same safety with much less code (see "Simpler path").

## Findings

### F1. SUBSTANTIVE (verification-gap), fix-in-this-PR: on macOS the repair can undo a Login Items disable that the app cannot see

- **Governing contract.** Issue #2668 binding rule: "never undoing a desktop-level disable". The F1 closure in 2578 gate1-r1 (E6c) adds that a macOS BTM disable is not readable from the plist.
- **Reachable state.** This is a macOS LaunchAgent entry written by the app:
  - its `ProgramArguments[0]` target is gone, for example after the bundle moved or a translocated path was torn down;
  - the user had switched the item off in System Settings > Login Items > Allow in the Background.
  - The plist still exists, so `is_enabled` is true. It is existence-only: auto-launch-0.6.1 macos.rs:218-220.
  - The plist carries no `Disabled` key, because BTM keeps the disposition outside the plist. `parse_launch_agent` therefore returns Target, `decide` returns Rewrite, and `enable()` truncates and rewrites the plist with the new program path (macos.rs:125-139).
- **Expected outcome.** No write, because the entry is disabled at desktop level.
- **Predicted outcome.** A write happens. Whether BTM then keeps "disabled" or treats the item as new and re-enabled is UNVERIFIED (PLAN.md Risks; there is no macOS hardware and no macOS CI, and rust-check.yml:52-84 is ubuntu only). The plan has no step that could settle this before it ships.
- **Feasibility of reading the state.** smappservice-rs 0.1.3, the version that is locked and present in the registry, exposes only `AppService::status()` for a `ServiceType`. Its src/lib.rs has no legacy-URL status API (grep for `legacy` gave 0 matches). Reading BTM state for a legacy plist would need a new binding, which is out of proportion for this ticket.
- **Scope.** macOS only. No app data is involved. The risk is a user's explicit "do not start at login" being reversed.
- **Closure condition (any one).**
  - (a) `decide` returns Skip on `os == "macos"` (for example `Skip("macos disable unreadable")`), with a T-R5 row and a mutant (dropping the skip makes that row fail). T-R3, the plist parser, the AppTranslocation rule and M7/M13/M20 can then go.
  - (b) A maintainer acceptance, asked with AskUserQuestion and recorded as an MC entry, of "on macOS the repair may re-enable a Login Items background disable (UNVERIFIED)" as a known limitation.
  - (c) macOS evidence that rewriting the plist keeps a BTM disable. This is not currently obtainable.
- **Why it must close before implementation.** The macOS branch decides whether a whole parser, its tests and its mutants exist. Settling it later would mean rework.

### E1. EDITORIAL: the plan's status and open items predate the maintainer's answers

- Line 1 still reads "OPEN PRODUCT QUESTIONS", and Q1 and O2 are still listed as open.
- Answers recorded in the brief:
  - Q1: Linux/macOS uninstall leftovers are accepted as harmless, with no cleanup in this ticket. This is option (a).
  - O2: making the already-locked windows-registry 0.6.1 a direct dependency is approved.
- Update the plan, and have the session write the corresponding `Agents/mc/<ticket>.md` entries.
- The Risks item "Reinstall: a leftover entry from an uninstalled copy is re-pointed at the next start of a new install elsewhere" was put inside Q1. With (a) chosen, it becomes an accepted limitation for the PR body. It needs no guard.

### E2. EDITORIAL: some listed mutants do not test the write property

- **M4, M5, M7 are label-only.**
  - `Hidden`, `X-*-Autostart-enabled` and plist `Disabled` are all outside the allow-lists in PLAN.md "parse_desktop_entry" and "parse_launch_agent". A mutant that drops the dedicated disable check still yields Foreign, and Foreign also means no write.
  - So these mutants are killed only because the test asserts the Disabled label. The write property is guarded by M6, the allow-list.
  - Suggested change: add a mutant "Hidden / X-*-Autostart-enabled accepted as allowed keys", which breaks the property. Also add one T-R6 row that runs a Linux `Hidden=true` file through `repair_entry` and asserts that no `enable` happens.
- **M16 "cfg! args swapped" is an equivalent mutant.** `repair_allowed(debug, measure) = !debug && !measure` is symmetric, so swapping the arguments changes nothing. Only the T-R9 text needle notices. Drop it, or state that it is equivalent.

### E3. EDITORIAL: T-R6 lock assertion coverage

M14 says "reads or enables outside the lock", but the try_lock assertions are listed only on `stored` and `enable`. Add the same assertion to the fake's `is_enabled`. Std `Mutex::try_lock` returns `WouldBlock` on the holding thread, so this works single-threaded.

### E4. EDITORIAL: under-specified details for the coder

- **Re-read check.** `repair_entry`'s re-read does not say which `os_enabled` it passes to `classify`. State a fresh `is_enabled()?` under the lock.
- **Missing state.** `repair_at_start` should say what happens when `try_state::<LoginLaunch>()` is None: skip, not repair without the lock. (`desktop_login_set` runs unlocked in that case, login_launch.rs:273-275.)
- **T-R11.** The row "absent key path gives Ok(None)" needs the reader to take the key path as a parameter, because the production reader uses one constant. Say so.

## Checked and not findings

Each item below was checked against source.

- **Windows format.** `build_command_line(path, ["--autostart"])` gives `"<p>" --autostart`:
  - auto-launch-0.6.1 windows_command_line.rs:23-27; `push_argument` leaves `--autostart` bare, lines 32-34.
  - A path may not contain `"` or NUL (line 10).
  - `parse_run_value` as specified is its exact inverse.
- **Linux format.**
  - The file layout has no trailing newline and no escaping of Name or Comment (linux.rs:217-235).
  - The two-layer quoting and the reserved set are at linux.rs:237-262, with the set on line 238. Unquoted tokens double only `%`.
  - Inside quotes, `\` becomes 4 backslashes; `"`, `` ` `` and `$` become 2 backslashes plus the character; `\n`, `\t` and `\r` are string-escaped; `%` becomes `%%`.
  - `split_exec`'s three layers invert this. Writing `--autostart` leaves it unchanged.
- **macOS format.**
  - The plist layout always emits `AssociatedBundleIdentifiers` (`<array></array>` when empty), then `RunAtLoad <true/>`; extra config is empty (macos.rs:289-310; builder defaults at lib.rs:464-465).
  - The only entities are `&amp; &lt; &gt;` (macos.rs:314-319).
  - `enable()` requires an existing absolute path (macos.rs:107-115).
- **`is_enabled`.**
  - Linux and macOS check only that the file exists (linux.rs:185-190, macos.rs:218-224).
  - Windows computes `(HKLM_reg || HKCU_reg) && approved(HKLM) && approved(HKCU)` (windows.rs:145-154). An approval value whose last 8 bytes are nonzero counts as disabled (windows.rs:175, 185-190).
  - Classify, which takes `!os_enabled` to mean Disabled, therefore sees a Task Manager or Settings disable.
- **HKLM-only.** An HKCU-only reader (`CURRENT_USER.open` is read-only, windows-registry-0.6.1 key.rs:15-16) gives `Ok(None)` and so Absent. No HKCU value is created, which closes F1 state 3.
- **Windows `enable()` in CurrentUser mode.**
  - It writes HKCU Run with `set_string` (REG_SZ).
  - It sets the HKCU StartupApproved value to enabled only when that key exists (windows.rs:59-61, 74-95).
  - This is reached only after approval read true under the lock, so no disable is reversed.
- **windows-registry `get_string`.** It accepts REG_SZ and REG_EXPAND_SZ and gives an error for other types (value.rs:73-79). An expanded `%VAR%` value is Foreign by the `%` rule.
- **Lock.**
  - windows-registry 0.6.1 is at Cargo.lock:6033; its users are auto-launch (line 220) and tauri-plugin-deep-link (line 4834). 0.101.0 at line 6044 is used by hyper-util.
  - Its default features are `["std"]`, and auto-launch declares it with default features.
  - A direct `=0.6.1` dependency therefore adds only one line to `risuai`'s dependency list, with no new `[[package]]`. CI's Linux `cargo check --locked` (rust-check.yml:80) catches a lock that was not updated.
- **Cargo.toml.** It has no existing `[target.'cfg(windows)'.dependencies]` table (lines 52-83), so the new table does not collide.
- **Home directory.**
  - tauri 2.12.7 path/desktop.rs:153-155 calls `dirs::home_dir` (dirs 7). auto-launch uses dirs 6.
  - Both call `dirs_sys::home_dir` (dirs-6.0.0 and dirs-7.0.0 lin.rs:6 and mac.rs:5), and only dirs-sys 0.5.0 is locked (Cargo.lock:944).
  - dirs-sys reads `HOME` first (lib.rs:33-37), so T-R10's `HOME=<tempdir>` child redirects the real producer and touches no real autostart file.
- **Wiring and order.**
  - `at_start` exits the trampoline parent before the builder (login_launch.rs:147-155, lib.rs:939-942).
  - The single-instance plugin is registered before setup (lib.rs:980), so a second instance exits before the setup closure.
  - The setup position after `desktop_shell::setup` (lib.rs:1014-1017) is real.
  - The only writer today is `desktop_login_set` (login_launch.rs:268-283).
- **CI coverage.** CI is ubuntu only (rust-check.yml:52-53, 80, 84). The parsers, `classify` and `decide` are OS-string-parameterised and pure, so their tables run there. The Windows reader and T-R11 compile only locally; the plan states this, including M22 as not CI-killable.
- **Mutants against the stated tests.**
  - M1, M2, M3, M6, M8-M12, M14, M15, M18, M19, M21, M24 and M25 are each killed by a named row that asserts the write or skip outcome or the exact parse.
  - M3 is also covered through T-R6's StartupApproved row.
  - M23 is caught only by a text scan, which is acceptable together with T-R6's HKLM-only row.
  - E2 lists the exceptions.
- **Volume-root check (executed on this host, see Evidence).** `Q:\` (unassigned) and an absent UNC host both probe `Ok(false)`, and `C:\` probes `Ok(true)`. So `decide`'s "root != Ok(true) gives Skip" skips an absent drive or share as intended.
- **Accepted limitations not reopened.**
  - MC-14791: `HIDDEN_START_ENABLED` stays a literal `false`. The plan leaves T-L7 unchanged (I4).
  - MC-14720: per-user only. I3 holds, and T-L8's needles still hold because `entry_builder` keeps the single `WindowsEnableMode::CurrentUser`.
  - Q1(a): leftovers, per the brief.
  - Unix unmounted-volume re-point: stated in Risks. The user ran that copy, and the entry was already stale from the OS's view.
- **MC-14790 is a scope cut.** I did not cite it as a spec. This ticket builds its deferred part.

## Non-blocking improvements

- **N1. Probe outside the lock.**
  - `decide` runs `try_exists` probes while `LoginLaunch.apply` is held (R5). A target on a resolvable but unreachable SMB server, or a hung network mount on unix, can stall the probe for an SMB or NFS timeout. During that time a settings toggle (`desktop_login_set`) waits on the mutex.
  - Option: read and probe unlocked, then take the lock, re-read `stored()` and `is_enabled()`, and write only if both are unchanged.
  - Benefit: no toggle stall. Cost: a few lines and one more T-R6 row (stored text changed between probe and lock gives Skip).
  - Evidence: an absent `.invalid` host failed fast (13.8 ms). A slow unreachable host was NOT measured, so this is reasoning only.
- **N2. Use the forward-render design under "Simpler path"** if F1 is closed by (a).

## Simpler path (advisory, MC-777)

The plan's complexity comes from making the reader an exact inverse of three writers. That means two escape layers plus field codes for XDG Exec, an INI allow-list with group, duplicate and disable-key rules, and a mini XML reader with an entity and key allow-list. A smaller design meets the same binding rule with the same safety:

1. **Candidate extraction (lenient).**
   - Windows: strip `"` … `" --autostart`.
   - Linux: take the `Exec=` line, drop the trailing ` --autostart`, undo `quote_xdg_exec_argument`.
   - macOS, if kept: the first `<string>` after `ProgramArguments`, undoing three entities.
2. **Byte-equality check (strict).**
   - Render what auto-launch 0.6.1 would write for `(name, candidate, ["--autostart"])`. That is a roughly 45-line copy of `build_command_line`, `build_xdg_autostart_data` + `quote_xdg_exec_argument`, and `build_launch_agent_plist` + `escape_plist_text`, valid while the crate stays pinned at `=0.6.1`.
   - Treat the entry as Target(candidate) only if the stored text equals the render exactly. Anything else is "not ours, as written", which means no write.
3. **Why this is safe.** A wrong or lenient decode can only fail toward a skip. Disable marks (`Hidden=true`, `X-*-Autostart-enabled=false`, plist `Disabled`), user edits, CRLF re-saves, extra keys and foreign shapes all make the bytes differ and so skip, with no dedicated rules. T-R10, the real producer on Linux CI, becomes a byte-equality check between the render and `enable()`'s file. It catches any copy drift.
4. **What goes away.** `split_exec`'s layer rules, `parse_desktop_entry`'s key and group logic, the Disabled versus Foreign distinction (useful only for logging), and mutants M4-M7, M18-M20.
5. **Combined with F1(a).** macOS skipped means no plist reader at all. Linux AppImage was the case 2578 gate1-r1 judged to really need the repair.

This never blocks alone. The plan as written is also coherent, only larger.

## Maintainer questions

None beyond F1 closure option (b), which is the session's choice to ask.

## Rebuttals from the previous round

None. This is round 1 for #2668.

## Evidence

- Plan: `C:\Projects\RisuAI\.claude\worktrees\loginrepair\Agents\stages\2668\PLAN.md`.
- Code read: worktree `src-tauri/src/login_launch.rs` (645 lines, full), `src-tauri/src/lib.rs:936-1025`, `src-tauri/Cargo.toml:40-99` and `src-tauri/Cargo.lock` (lines 211-220, 925-952, 6030-6056, plus a grep of `"windows-registry` users). Worktree HEAD is 26b1065e2, with no tracked changes (`git status --short`).
- Crate source under `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\`:
  - auto-launch-0.6.1: src/windows_command_line.rs (full), src/windows.rs (full), src/linux.rs (full), src/macos.rs:1-339, src/lib.rs (grep of builder fields and build).
  - windows-registry-0.6.1: key.rs:15-22 and 149-160, value.rs:73-81, Cargo.toml features.
  - smappservice-rs-0.1.3: src/lib.rs (API grep, no legacy status).
  - dirs-sys-0.5.0: lib.rs:33-37.
  - dirs-6.0.0 and dirs-7.0.0: lin.rs and mac.rs.
  - tauri-2.12.7: src/path/desktop.rs:153-155.
- Records: issue #2668 body (`gh issue view 2668 --repo yor42/RisuTanium`; OPEN, no comments), Maintainer-Context MC-14720, MC-14721, MC-14790 (Kind: scope cut) and MC-14791 (Kind: scope cut), and `Agents/stages/2578/gate1-r1.md` (F1, E2, E6c, Simpler path).
- CI: `.github/workflows/rust-check.yml` lines 52-105 (ubuntu-latest; `cargo check --all-targets --locked`, `cargo test --lib --locked`).
- Execution (EXECUTED, Windows 11 host, rustc 1.98.1 / cargo 1.98.1): a scratch crate outside the repository ran `Path::try_exists`. Results:
  - `C:\` gave Ok(true), 124 µs.
  - `Q:\` gave Ok(false), 15.5 µs.
  - `Q:\x\risu.exe` gave Ok(false).
  - `C:\definitely-missing-risu\risu.exe` gave Ok(false).
  - `\\risu-nohost.invalid\share\` gave Ok(false), 13.8 ms.
  - `\\risu-nohost.invalid\share\risu.exe` gave Ok(false).
  - These support the volume-root skip. A slow but resolvable host was not tested.
- Reasoning only (NOT EXECUTED): the XDG disable keys, BTM behaviour, the AppImage environment and the DE behaviour on Linux and macOS. No unit test, mutant or `pnpm check` was run; this is Gate 1 and there is no implementation yet.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\gate1-r1.md` (this file).
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\probe\` (scratch Cargo crate: Cargo.toml, src/main.rs, target/).
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair-issue.json` (issue body dump).

No repository file, git or index operation was performed.
