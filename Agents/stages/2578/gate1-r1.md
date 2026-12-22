[REJECT]

# #2578 S3 launch at login: Gate 1 round 1 (opus-reviewer)

Reviewed: `C:\Projects\RisuAI\.claude\worktrees\tray3\Agents\stages\2578\PLAN.md` (untracked, 22244 bytes), delta on `Agents/stages/tray2259/DESIGN.md` (S3), `Agents/stages/2259/SIZING.md`, `Agents/stages/2259/STAGE_HANDOFF.md`, `Agents/mc/tray-design.md` (MC-14720..14726). Worktree `tray3` at origin/main ff732c2ff; the only worktree change is the untracked `Agents/stages/2578/`. Round 1, so there are no rebuttals to rule on.

## Summary

The start-path design holds up against source: at_start before argv_gate, token removal, the flag+consumed `Normal` row, hide only after a successful tray build, CurrentUser enable, and read-back on set. Two SUBSTANTIVE findings block:

- **F1 (defect).** The per-launch refresh re-points the user's login entry to whatever release-profile copy last ran: measure builds for P7/H1, other tickets' PC-row builds, or a second copy. When that copy is deleted the entry dangles, and when it is a measure build, login starts that measure build (hidden with the G1 gate). On Linux the refresh also reverses a desktop-level disable, because auto-launch's `is_enabled` only checks that the file exists. That breaks the plan's own invariant that a refresh never writes when the entry is off or disabled.
- **F2 (verification-gap).** T-L7 is the only guard of MC-14722, and it checks the const in the `cargo test` configuration. A build-dependent gate expression could be false there and true in a shipped build.

Both fixes are small. Editorial items E1-E6 correct claims the plan states, including a refuted uninstall claim: the Tauri NSIS template already deletes the HKCU Run value.

## Findings

### F1. SUBSTANTIVE (defect), fix-in-this-PR: the per-launch refresh rewrites the OS entry from the wrong copy, and on Linux overrides a desktop-level disable

- **Contract.** OS login-entry persistence (MC-14720; SIZING 5.7). The plan's invariants say "A refresh never writes when the entry is off or disabled in Task Manager, and never writes from a debug build" and "The OS is the only source of truth".
- **Mechanism.** A2 `refresh(e, debug)` calls `enable()` whenever `is_enabled() == Ok(true)` in every non-debug build. `enable()` rewrites the entry with the *current* binary's path:
  - Windows: `set_string` on the HKCU Run value (auto-launch-0.6.1 windows.rs:59-61, 74-76).
  - Linux: truncate-rewrite of `~/.config/autostart/RisuTanium.desktop` (linux.rs:45-65).
  - macOS: `File::create` of the plist (macos.rs:125-138).
- **Reachable states and predicted outcomes:**
  1. **A different copy runs.** The entry is enabled by the installed app and a release-profile build runs from another path: a `--features measure` build for P7 or H1 (measure builds are release builds, so `debug_assertions` is off and the debug skip does not apply), any other ticket's desktop PC-row build, a CI test-build artifact, or a second unpacked copy. The refresh re-points the entry to that copy.
     - After that copy's scratch directory is removed, the entry points at a missing file. Login silently starts nothing while the settings box still reads "enabled", because `is_registered` only checks that the value exists (windows.rs:156-167).
     - With G1 as planned (`cfg!(feature = "measure")`), the next login starts the measure build with the hidden start enabled.
     - P7 has a "stop if a `RisuTanium` value exists" precondition. H1 has none, and builds for other tickets have none either.
  2. **Linux desktop-level disable.** Linux `is_enabled` is `get_xdg_desktop_file()?.exists()` (linux.rs:185-190). When a desktop environment disables the entry inside the file (`Hidden=true` per the XDG Autostart spec, or GNOME's `X-GNOME-Autostart-enabled=false`), the file still exists. The next launch's refresh then truncate-rewrites it without those keys (linux.rs:217-226 writes only Type/Version/Name/Comment/Exec/StartupNotify/Terminal), which re-enables launch at login against the user's OS choice. That is exactly SIZING scenario 7 on Linux. The desktop-environment behaviour is reasoning (no Linux hardware); the auto-launch side is source.
  3. **HKLM-only value.** An HKLM value of the same name from another tool makes `is_enabled` true (windows.rs:146-147), so the refresh *creates* an HKCU entry the user never set. The plan's Risks section names the double start but not that the refresh is the writer.
- **Why the tests cannot see it.** T-L5's fake `LoginEntry` models only `is_enabled` true or false, so none of these states exists in the test.
- **Scope.** Windows (the most reachable case, on the maintainer's PC with routine measure builds), Linux and macOS. No app data is involved; the risk is the persisted OS entry.
- **Closure condition (any fix that meets it).**
  - A release or measure build run from a path other than the entry's current target never changes an existing entry. One way is to rewrite only when the registered target no longer exists, which needs a read of the stored command line or Exec, or to skip the refresh in measure builds and outside an install. Dropping the refresh and making SIZING 5.6 a stated limit (re-toggling repairs it) also closes this.
  - On Linux the refresh never rewrites a file that carries `Hidden=true` or `X-GNOME-Autostart-enabled=false`, or the refresh does not run there.
  - The refresh never creates an HKCU value when only HKLM holds one.
  - H1 gets P7's "stop if a value exists" precondition.
  - The chosen predicate gets a T-L5 row and a mutant.

### F2. SUBSTANTIVE (verification-gap), fix-in-this-PR: T-L7 checks the MC-14722 gate only in the test configuration

- **Contract.** MC-14722 (product ruling): the hidden start ships only after the unattached row passes. The plan's single enforcement is the `HIDDEN_START_ENABLED` const.
- **Gap.** T-L7 is `#[cfg(not(feature = "measure"))] assert!(!HIDDEN_START_ENABLED)` and runs under `cargo test --lib --locked` (rust-check.yml:82): debug profile, no features. A shipped build differs from that configuration: `tauri build` turns on `custom-protocol` (Cargo.toml:71), and release has `debug_assertions` off. So a gate expression such as `cfg!(feature = "custom-protocol")` or `cfg!(not(debug_assertions))` passes T-L7 and ships `true`. M23 ("literal true") is killed, but these build-dependent mutants are not.
- **Closure condition.** The const is a literal `false`. Or T-L7 also pins the declaration text, for example an `include_str!("login_launch.rs")` scan that the right-hand side is exactly `cfg!(feature = "measure")`, which is the restart_marker scan style. Plus a mutant row: "gate = `cfg!(feature = \"custom-protocol\")`" killed by T-L7.

### E1. EDITORIAL: an elevated `disable()` deletes the HKLM value; the per-user invariant should say so

`disable()` always tries `disable_as_admin()` first and ignores access denied only outside `System` mode (windows.rs:104-121). An elevated process with `CurrentUser` mode therefore deletes `HKLM\...\Run\RisuTanium` when that value exists. Enable writes only HKCU (windows.rs:59-61), so the "never HKLM write" contract holds for writes that create entries. Deletion of a same-name machine value is not mentioned, although 2259 STAGE_HANDOFF Decision 2 asked S3 to "account for this". State it in Invariants or Risks: elevated only, the value would have to come from another tool, and it matches the user's request to turn the entry off. If the session wants zero HKLM touches, that takes its own HKCU-only disable through windows-registry, which is a technical choice and not a product question.

### E2. EDITORIAL: A5 and G7 are refuted for Windows, because the NSIS uninstaller already removes the HKCU Run value

The Tauri CLI 2.12.5 pinned by package.json:102 and pnpm-lock.yaml:1417 is the one release-desktop.yml runs through `pnpm tauri` (lines 184-214). Its embedded NSIS template contains:

```
${If} $UpdateMode <> 1
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
${EndIf}
```

Execution: string search of `node_modules\.pnpm\@tauri-apps+cli-win32-x64-msvc@2.12.5\...\cli.win32-x64-msvc.node`. The entry name is `package_info().name`, which is `productName` ("RisuTanium"; tauri-codegen-2.7.6 context.rs:250-263; tauri.conf.json:42), so it matches `${PRODUCTNAME}`. Two consequences:

- the Windows Run value is removed on uninstall;
- the plan's worry that a hook would turn the entry off on every update does not apply, because the template skips it in update mode.

What actually remains is the HKCU StartupApproved value (harmless) and the Linux/macOS files. Fix A5, the Expected-files note and the 2259 handoff "Unresolved" claim accordingly. The follow-up issue, if filed at all, is only for the Linux and macOS files. Also add to the Gate 2 checklist: the entry name stays `package_info().name`, with no custom name, or the uninstaller misses it.

### E3. EDITORIAL: invariant (a) overclaims; the flag+consumed row does not close E1 on macOS

tauri restart on macOS goes through `/usr/bin/open -n -g <bundle> --args …` (tauri-2.12.7 process.rs:111-124). LaunchServices does not pass the caller's environment on, which is the same reason the restart_marker file exists. So after a failed login exec on macOS, a restore reload or a macOS update relaunches with `--autostart` and without `LAUNCH_CONSUMED_ENV`, which gives Trampoline and a hidden start. The E1 limit after G4 therefore covers the Windows updater **and** macOS restart/update, not "only the Windows updater path". The macOS case is untested, so a wording fix is enough.

### E4. EDITORIAL: invariant (b) says "harmless", but pre-flip login instances update into a hidden start

While the gate is false, a login-started instance keeps `--autostart` in its argv. When the flip build arrives through the Windows updater, the installer relaunches with the forwarded argv (DESIGN: updater lib.rs:94-97), with the flag and no consumed variable. The flipped build trampolines and starts hidden when the tray is on, right after the user clicked Update. The same happens through a macOS restart (see E3). On Linux the restart child carries the consumed variable and comes back visible. This is E1-class: nothing is lost, and a tray click reveals the window. But "harmless" is wrong, and the flip PR should name it.

Alternative for the session: apply the gate only to `hidden_start` and not to `login_launch_plan`. A gate-false build then trampolines too, no instance ever carries the flag, and P7 exercises the shipping start path. The trade-off is that the trampoline itself ships before H1. MC-14722 gates the hidden start, not the trampoline.

### E5. EDITORIAL: exec details the plan should pin

These cover the G3 recommendation; they are not blocking.

- **(a) Stdio.** Do not apply `detach`'s null stdio to the exec `Command`. Redirection is applied in the current process before `execvp`, so a failed exec would leave A (the fallback visible instance) with stdio on /dev/null. Keep `detach` meaningful only for the spawn path.
- **(b) Token order.** Remove the token *after* `launch` returns, or once more after a failure. The std `CommandExt::exec` documentation warns that after a failed exec "environment variables … may have changed". My recollection is that std restores `environ` with a reset guard, but that is UNVERIFIED: no std source is installed locally. The token removal should not rest on it. T-L3 cannot model this, so add it to "Not unit-killable".
- **(c) Linux AppImage.** Exec'ing `current_binary` (the AppImage path, process.rs:48-56) restarts the AppImage runtime and creates a second FUSE mount. Exec'ing `std::env::current_exe()`, the binary inside the current mount, keeps the same mount and the environment AppRun prepared. This is advisory, untested and AppImage-only.

### E6. EDITORIAL: smaller plan corrections

- **(a) Failed set and the box.** T-L5 says "an operation error gives Err with no read", and T-V7 restores the box to the last known value. After a partial failure the OS state is unknown. For example, `enable_with_root_key` can write the Run value and then fail on StartupApproved (windows.rs:74-94). The box then shows a cached value, against the "nothing is cached" invariant. Suggest a fresh `get` after a rejected set, or note it as a limit.
- **(b) Reading B's environment in P7.** P7 "checks B has no token", but Win32_Process does not expose a process's environment. Name the method, for example a measure-only command that reports whether `RISU_LOGIN_START` is present.
- **(c) macOS disable not detected.** macOS LaunchAgent `is_enabled` is file existence only (macos.rs:218-236). A "Login Items > Allow in the Background" off is not detected, and the refresh rewrites the plist. Whether that re-prompts the background-item notice is UNVERIFIED. Covered by the F1 closure if the refresh is narrowed.

## Settled open points (G1-G7)

- **G1.** `cfg!(feature = "measure")` is acceptable and lets P7/H1 run the exact committed code. A measure build cannot ship through CI:
  - `measure` is not a default feature (Cargo.toml:68-73);
  - release-desktop.yml passes only `--target` (lines 213, 265);
  - no workflow passes `--features`, as a grep of `.github/workflows` for `features` shows: the only match is rust-check.yml:95, `cargo tree -e features`, an inspection command.

  Two conditions apply: close F2 with the text pin, and close F1 so that a measure build cannot re-point the user's entry. If the session prefers no build-dependent const at all, a literal `false` with a one-line scratch flip for P7/H1 is equally sound.
- **G2.** Accept stage D, following the existing MEASURE-fold precedent: the bootMarks.build.test.ts and moduleTiming.build.test.ts style shows that a non-MEASURE production bundle carries no probe string. That is stronger than "installs nothing when MEASURE is false". H1 cannot run without the probe, and the flip session needs it.
- **G3.** Use unix `exec`, with E5 (a) and (b). Windows keeps spawn. Exec removes the macOS process-group and Linux cgroup questions (DESIGN E2) because the supervised PID stays the same.
- **G4.** Adopt the row. Source agrees:
  - `RunEvent::Exit` sets `LAUNCH_CONSUMED_ENV` (lib.rs:1198-1200) before the tauri restart spawn (process.rs:83);
  - `start_with` never removes it, so `argv_gate` at lib.rs:942 still sees it, and T-L3/M12h cover that;
  - the restart child then has `relaunched = true` and an empty queue, as today.

  Fix the coverage claim (E3).
- **G5.** The proposed pass criteria (i) and (ii) are correctness criteria and match MC-14722's intent (boot, saving, Quit). Record "timer gaps under 60 s" and `visibilityState` without judging them, because scheduled runs are out of scope (MC-14723). If the session wants a timer bar to decide the flip, that is a maintainer question.
- **G6.** One key. The existing `desktopShellFailed` ("Couldn't change the setting", en.ts:4695) fits both rows.
- **G7.** On Windows this is already handled by the Tauri NSIS template (E2). The Linux autostart file and the macOS plist remain, with no data involved. A follow-up is optional; no NSIS hook is needed.

## Checked and not findings

- **Start order.** `run()` begins with `argv_gate`, then `remove_var(LAUNCH_CONSUMED_ENV)` (lib.rs:938-954). main.rs only calls `alib::run()`, so no thread exists before `at_start`. Edition 2021, so `remove_var` is safe to call.
- **restart_marker source scan.** `the_wiring_in_run_keeps_the_marker_and_the_env_source` (restart_marker.rs:337-357) slices from `pub fn run()` to `mod dependency_guard_tests` and checks single-instance < take < `.setup(`, the exit-arm needles and both env-marker strings. The planned lines add none of the anchor texts, and T-L6 adds the at_start/argv_gate order.
- **Hide only after a successful build.** `dispatch_tray` sets `present = build && outcome.is_ok()` inside the main-thread closure (desktop_shell.rs:746-768). setup dispatches with `wait = false` (desktop_shell.rs:670-674). Hooking `tray_built` there gives D1.
- **Hidden maximize.** On Windows, a hidden window skips `ShowWindow(SW_MAXIMIZE)` (tao-0.37.3 windows/window_state.rs:360-373). `maximizeAtBoot` calls compactLeave and then maximize (compactNative.ts:31-45). macOS and Linux are not verified, and the flip is global; see the improvement below.
- **CurrentUser enable writes HKCU only** (windows.rs:59-61). `is_enabled` ORs HKLM and HKCU registration and ANDs both StartupApproved checks (windows.rs:145-154). A Task Manager disable reads false, so the refresh does not rewrite on Windows for that case.
- **Builder fields.** `AutoLaunchBuilder` fields are `pub`, and all three mode fields exist on every target (lib.rs:298-314), so T-L4 can assert `CurrentUser` on Linux CI.
- **Path choices match the plugin.** tauri-plugin-autostart-2.7.0 lib.rs:225-267: `current_exe` on Windows, the canonical exe for a LaunchAgent, the AppImage path on Linux.
- **Commands need no capability.** build.rs is plain `tauri_build::build()`, with no app manifest command list.
- **Lock.** auto-launch's dependencies are as the plan lists (auto-launch Cargo.toml):
  - thiserror ^2, with 2.0.21 locked;
  - dirs ^6 on non-Windows, with dirs-sys 0.5.0 locked;
  - os_info 3, with 3.15.0 locked, and smappservice-rs 0.1 on macOS;
  - windows-registry `>=0.5, <=0.6`, with 0.6.1 locked.

  The smappservice-rs subtree is not in the local registry, so it stays "Expected" as the plan says.

## Non-blocking improvements

- **Take-once login flag.** Make `LoginLaunch.login_start` a take-once flag (for example an `AtomicBool` swap) consumed by the first `tray_built`. A wiring slip that passes the managed value from `set_prefs` would otherwise hide the window whenever the user toggles the tray on during a login-started session. That slip is not unit-killable in the plan, and a take-once flag makes it unit-testable. Benefit: one class of Gate 2 review item goes away. Cost: a few lines.
- **Source scan for constructors.** A scan that `login_launch.rs` contains no `AutoLaunch::new`, `WindowsEnableMode::Dynamic` or `WindowsEnableMode::System` would turn "entry() is the only constructor" into a test.
- **Per-OS gate.** Consider scoping the flip to `cfg!(windows)`, because H1 and P7 run on Windows only and macOS/Linux hidden behaviour (maximize, fullscreen, exec) is NOT RUN.

## Maintainer questions

None. The P7 HKCU write remains an approval ask, as the plan says.

## Simpler path (advisory, MC-777)

Most of F1's complexity comes from the refresh, which exists for SIZING 5.6 ("the app moves"). The Windows NSIS per-user install path is stable, macOS apps normally sit in /Applications, and only a moved AppImage really needs it. Dropping the refresh, and stating "re-toggle after moving the app" as a limit, removes the whole re-point and override failure class, the per-launch writes, the `apply` serialization with set and T-L5's refresh rows. Otherwise none found: the trampoline is already minimal, and exec simplifies it on unix.

## Evidence and method

Everything here is reading and reasoning except the CLI binary string search. No build, test or mutant was run (Gate 1).

- **Plan and records:** PLAN.md (full), DESIGN.md:56-215 plus grep anchors, SIZING.md section 5, 2259 STAGE_HANDOFF.md (full), mc/tray-design.md (full).
- **Repository source (worktree tray3, ff732c2ff):**
  - lib.rs:930-1054, 1160-1239;
  - desktop_shell.rs:360-399, 555-815;
  - restart_marker.rs:320-358;
  - launch_inputs.rs:45-47, 58-61, 87-126, 189, 258-263;
  - Cargo.toml:60-99;
  - tauri.conf.json (full), main.rs, build.rs;
  - capabilities directory listing;
  - en.ts desktopShell keys;
  - compactNative.ts:1-46;
  - release-desktop.yml and rust-check.yml grep;
  - build-apk.ps1 measure grep.
- **Crate source (local cargo registry, versions from Cargo.lock):**
  - auto-launch-0.6.1: windows.rs (full), lib.rs:180-507, linux.rs:1-230, macos.rs grep, Cargo.toml;
  - tauri-2.12.7 process.rs:1-160;
  - tauri-utils-2.10.x lib.rs:285-323 (Env::default);
  - tauri-codegen-2.7.6 context.rs:250-263;
  - tauri-plugin-autostart-2.7.0 lib.rs:200-276;
  - tao-0.37.3 windows/window_state.rs:340-384.
- **Locked versions (Cargo.lock regex):** tauri 2.12.7, tao 0.37.3, dirs 7.0.0, dirs-sys 0.5.0, windows-registry 0.6.1 and 0.101.0, thiserror 1.0.69 and 2.0.21, os_info 3.15.0, objc2 0.6.5, objc2-foundation 0.3.2, tauri-plugin-single-instance 2.5.5, tauri-plugin-updater 2.14.1, tauri-codegen 2.7.6. Not yet locked: auto-launch, smappservice-rs, objc2-service-management and tauri-plugin-autostart.
- **Execution:** an ASCII string search for `CurrentVersion\Run` in `cli.win32-x64-msvc.node` (@tauri-apps/cli 2.12.5) found the NSIS uninstall `DeleteRegValue HKCU … "${PRODUCTNAME}"` under `${If} $UpdateMode <> 1`.
- **UNVERIFIED:**
  - std `CommandExt::exec` environ reset (E5b);
  - desktop-environment autostart disable keys (F1.2; the XDG spec's `Hidden` key is from general knowledge, not read here);
  - macOS BTM behaviour (E6c);
  - the smappservice-rs subtree.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\tray3-gate1\r1.md` (this file). No other file was written, no repository file was touched, and no git or index operation was run.
