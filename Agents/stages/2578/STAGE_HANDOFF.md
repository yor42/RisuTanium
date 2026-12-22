# #2578 stage handoff: desktop launch at login (with #2579 tray Quick chat)

Date: 2026-12-22. Session: tray3. Base: origin/main ff732c2ff. Branch `claude/tray3`. One PR closes #2578 and #2579 (lane A relayed the maintainer's ruling that #2579 rides here).

## What was built

- **#2578.** auto-launch 0.6.1 used directly, `WindowsEnableMode::CurrentUser`, macOS LaunchAgent, Linux XDG (MC-14720, MC-14721); no plugin, no capability change, no prefs field, no db/.bin/.rtb change.
  - New `src-tauri/src/login_launch.rs`: pure `login_launch_plan`, `start_with`, `child_command`, `hidden_start`, `entry_builder`/`entry_path`, the commands `desktop_login_get` and `desktop_login_set` (read-back after set), a take-once login flag.
  - `lib.rs`: `at_start()` before `argv_gate` (cfg desktop), one `.manage`, two handler lines.
  - `desktop_shell.rs`: `tray_built` hides the window only on a successful tray build and only with `HIDDEN_START_ENABLED`; `setup` takes the login flag once before the pref branch; `set_prefs` passes false.
  - Settings checkbox under Close to tray (`DesktopShellSection.svelte`, read fresh from Rust, failure line), key `desktopShellLaunchAtLogin` in en plus 7 locales.
- **#2579.** Tray menu item `quickchat`, listed only while Home offers Hybrid. It reveals the window then emits the chord's event through one shared `quick_chat_shortcut::open_quick_chat`. Label reuses `quickChatCompactLabel`. `trayNavigation.ts` is unchanged (the event route replaces the issue's proposed handler there). Derived choice, not asked: the item is absent when Hybrid is not offered (MC-13440 reading).
- **Hunks of #2579** (apart from #2578's): desktop_shell.rs `MENU_QUICK_CHAT`, `MenuSpec.quick_chat`, the `menu_model` quick-chat push, `MenuAction::QuickChat`, `Effects::open_quick_chat`, `quick_chat()`, the `setup` menu arm and tests T-Q1..T-Q6; every hunk of quick_chat_shortcut.rs; `TrayMenuSpec.quickChat` in desktopShellNative.ts and its test; every hunk of trayMenu.svelte.ts and its test.

## Decisions

- The hidden start stays OFF: `HIDDEN_START_ENABLED` is a literal `false` (MC-14722, MC-14791). A login start trampolines and comes up visible. Flip after row H1 (#2667).
- No launch-time refresh of the entry (MC-14790; #2668).
- Gate 1: round 1 REJECT (F1 refresh defect, F2 gate pin), round 2 EDITORIAL, round 3 (the #2579 addendum) EDITORIAL. Gate 2 (opus-reviewer): EDITORIAL, no substantive finding. See `gate1-r1.md`, `gate1-r2.md`, `gate1-r3.md`, `gate2-r1.md`.

## Evidence

- `pnpm check`: 0 errors (9 warnings, 6 files, none from this change).
- Vitest `src/ts/desktopShell src/ts/quickChat src/lib/Setting/Pages/DesktopShellSection src/lang`: 29 files, 482 tests passed.
- `cargo test --lib` over login_launch, desktop_shell, quick_chat_shortcut, restart_marker, launch_inputs: all passed (91 at the coder's run; re-run by Gate 2). `cargo check --all-targets --locked` and `--features measure --locked` finished.
- Lock diff: `lock-diff.md` (5 packages added: auto-launch 0.6.1, dirs 6.0.0, smappservice-rs 0.1.3, objc2-service-management 0.3.2, objc2-security 0.3.2; no existing package changed version).
- Mutants: `mutants.md`, 58 run, 58 killed, 0 survivors. Gate 2 found one more survivor: negating the gate at its single reader in `dispatch_tray` (`!HIDDEN_START_ENABLED`) is not caught by T-L7. A tripwire gap, accepted as a known limitation; the source is correct.

## Owed (not run)

- P7 (Windows entry, trampoline start, hidden/visible, flash, restore reload; writes the maintainer's real HKCU Run, so it needs an ask first), H1 (MC-14722 unattached row, needs a scratch flip and a measure probe), macOS/Linux exec, SIGPIPE restore and uninstall leftovers (no hardware), P-Q1 (native tray click on the Quick chat item). Follow-ups: #2667 (H1 and the flip), #2668 (stale-path repair; Linux/macOS uninstall leftovers). The Windows NSIS uninstaller already removes the HKCU Run value (Gate 1 r1 E2).

## Next stage

#2667: after H1 passes, flip `HIDDEN_START_ENABLED` and `T-L7` in one change; no TS, locale, capability or format change follows.
