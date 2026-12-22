# #2259 stage handoff: design closed; the remaining build stage is #2578

Date: 2026-12-22. Session: tray-design. Base: origin/main 8262c0059. Branch `claude/tray-design`. The PR is docs only and closes #2259.

## State

The #2259 design already exists and was not redone. `Agents/stages/tray2259/DESIGN.md` (2026-12-18, Gate 1 round 3 passed) and `Agents/stages/2259/SIZING.md` (2026-12-20, drift D1-D6) cover it. S1 (#2279) and S2 (#2294) are merged. S3, launch at login, was the only stage not built and had no issue. Lane A ruled on 2026-12-22 that a design ticket closes once its stages are actionable build tickets. A designer pass started in this session was stopped before it wrote anything. No new design document is added. The S3 build session runs Gate 1 on its own delta (Tier 2), as SIZING.md section 4 already planned.

## Completed

- Maintainer rulings MC-14720..14726 in `Agents/mc/tray-design.md`. MC-14727..14729 are unused.
- Issues filed: #2578 (S3 build), #2579 (tray Quick Chat item, scope cut MC-14724) and #2580 (Rust window hidden/shown page event, scope cut MC-14725). Scheduled runs while the window is hidden to the tray stay with #2194 (scope cut MC-14723).

## Decisions that change the 2026-12-18 design and SIZING.md for S3

1. **Per-user entry, auto-launch direct (MC-14720, MC-14721).** tauri-plugin-autostart 2.7.0 (`src/lib.rs` `Builder::build`) never sets a Windows mode. auto-launch 0.6.1 therefore uses `WindowsEnableMode::Dynamic`, its `#[default]` (`src/windows.rs` `enable`): it writes `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run` first and falls back to `HKCU` only on access denied. S3 uses auto-launch 0.6.1 directly with `WindowsEnableMode::CurrentUser` and its own Rust commands. There is no plugin, no plugin IPC and no capability change. S3 copies the plugin's path choices: `current_exe` on Windows, the AppImage path from the environment on Linux, and the LaunchAgent default on macOS. D2 of SIZING.md is updated as follows.
   - auto-launch 0.6.1 dependencies: thiserror ^2 (2.0.21 already locked); windows-registry 0.5-0.6 on Windows (0.6.1 already locked); dirs ^6 on non-Windows (a second major beside the locked 7.0.0; dirs 6 also uses dirs-sys 0.5, which is locked); os_info 3 (3.15.0 locked) and smappservice-rs 0.1 on macOS (not locked).
   - The expected lock additions are auto-launch, dirs 6.x and smappservice-rs plus its own dependencies. Those last are UNVERIFIED, so S3 records the exact `Cargo.lock` diff.
2. **`is_enabled()` reads the Task Manager override.** auto-launch `windows.rs` `is_enabled` returns false when the `Explorer\StartupApproved\Run` value is disabled. The stale-path refresh at launch re-enables only when `is_enabled()` is true. A user's Task Manager disable is therefore kept. This is SIZING failure scenario 7. Even in `CurrentUser` mode, `disable()` and `is_enabled()` also read or delete the HKLM value: `disable` ignores access denied there, and `is_enabled` counts an HKLM value. S3 accounts for this. An HKLM value left by another tool would read as enabled.
3. **Hidden start gated on an unattached PC row (MC-14722).** In tauri-runtime-wry 2.12.5, `WindowMessage::Hide` calls `window.set_visible(false)` on the native window only. `webview.set_visible` is a separate `WebviewMessage`, and nothing in tauri-runtime-wry sends it when the window hides (WebView2 itself was not checked). In wry 0.57.4, `background_throttling` is applied only in `wkwebview` (macOS), so it has no effect on WebView2. `tauri.conf.json` sets none. Inference, UNVERIFIED at runtime: on Windows a page hidden to the tray may keep reporting `visibilityState` `visible`, and then the scheduled runner (`scheduledRun.ts`, `isVisible` seam) could fire while the window is hidden. WebView2 might instead detect the hidden parent window and suspend the page. S3 runs that row with no CDP attached. The page logs timer cadence, a streaming reply's progress and `visibilityState` to a store2-safe scratch file while the window is hidden. If the row fails, the hidden start stays off and launch at login opens with the window shown (MC-13305). The runner is not changed (MC-14723). The observation goes to #2194 and #2580.
4. Unchanged from SIZING.md: D1 hides the window only once the tray build succeeds (dropping the `"visible": false` fallback), D3 adds no prefs field because the OS entry is the source of truth, D4 is the `restart_marker` source-scan constraint, and D5 keeps CRLF in `Cargo.toml`.

## Source anchors at 8262c0059 (re-trace at build)

- `src-tauri/src/lib.rs`: `run()` at about 938, `argv_gate` 942, single-instance init 975, `.setup(` 1009.
- `src-tauri/src/desktop_shell.rs`: `dispatch_tray` at about 746 (wait=false). `tray_present` is set in the queued closure.
- Crate sources were read from the local cargo registry cache at the locked versions.

## Test results

Docs only. No application tests were run, and CI skips `Agents/**`. No CI-covered file imports these paths.

## Unresolved

- No open product question for S3.
- UNVERIFIED until #2578: the smappservice-rs dependency tree, the runtime visibility of a page hidden to the tray, the macOS and Linux entry paths (no hardware), and uninstall cleanup. The NSIS/MSI uninstaller leaves the HKCU Run value unless S3 adds a disable step. S3 decides that technically, or asks if it turns into a product choice.

## Instructions for the next stage (#2578)

Start from merged main. Read `Agents/stages/tray2259/DESIGN.md` (S3 sections, tests, mutants, PC rows), `Agents/stages/2259/SIZING.md`, this file, MC-13300..13308 and MC-14720..14726. Have the designer plan the delta for Gate 1, then implement in its own worktree. Run the unattached hidden row before the hidden start ships. Gate 2 by `opus-reviewer` (contracts: OS login entry persistence, process start path). The PC rows use the sandbox profile, synthetic data and a disposable HKCU value that the row removes afterwards. Ask before writing any entry on the maintainer's real login.
