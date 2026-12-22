# MC entries from tray-design (#2259 design for stage S3, build issue #2578)

Block MC-14720..MC-14729 (lane A). Lane A folds this file into Maintainer-Context. MC-14727..14729 are unused.

### MC-14720 — The desktop login entry is per-user only, never machine-wide, 2026-12-22

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, "Per-user, crate direct (Recommended)"). The session found that tauri-plugin-autostart 2.7.0 never sets a Windows mode, so auto-launch 0.6.1 uses its default `Dynamic` mode: it writes the machine-wide `HKLM\...\CurrentVersion\Run` value first and falls back to `HKCU` only on access denied. An app run as administrator would then add a login entry for every Windows user. Launch at login writes the current user's entry only (`WindowsEnableMode::CurrentUser` on Windows; the user's LaunchAgent on macOS; the user's XDG autostart file on Linux). Related: MC-13304, #2259, #2578.

### MC-14721 — Launch at login uses auto-launch 0.6.1 directly; tauri-plugin-autostart is dropped, 2026-12-22

Kind: product ruling

**Maintainer ruling** (the same answer as MC-14720). This replaces the plugin choice in MC-13304. The rest of MC-13304's dependency approval carries over unchanged: auto-launch 0.6.1, `dirs` 6.x beside the locked `dirs` 7.0.0 on non-Windows targets, and smappservice-rs 0.1.3 on macOS. On Windows, auto-launch uses windows-registry 0.5-0.6, and 0.6.1 is already locked. The app owns its own Rust commands to read and set the entry. There is no plugin IPC and no capability change. S3 records the exact `Cargo.lock` diff before merge, as MC-13304 requires. Related: MC-13304, #2578.

### MC-14722 — The hidden start at login ships only after an unattached PC row passes, 2026-12-22

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, "Gate on the row (Recommended)"). From source (tauri-runtime-wry 2.12.5, wry 0.57.4), hiding the window hides only the native window. It does not set the WebView2 controller invisible, and `backgroundThrottling` has no effect on WebView2. A tray-hidden page may therefore keep running or be suspended, and earlier PC rows could not tell because they had CDP attached. S3 runs a PC row with no CDP attached before the hidden start at login ships. The row logs timers, a streaming reply and `visibilityState` while the window is hidden. If the row fails, the hidden start stays off, and launch at login opens with the window shown (MC-13305). Related: MC-13305, #2194, #2578.

### MC-14723 — Scheduled runs while the window is hidden to the tray: not in #2259, 2026-12-22

Kind: scope cut

**Maintainer answer** (AskUserQuestion, "Not in this ticket, build later"). S3 makes no change to the scheduled runner. It records what the MC-14722 row observes for the runner. Deferred part: deciding and building whether runs fire while the window is hidden to the tray (a resident-run predicate). Follow-up issue: #2194 (N4). Related: #2259.

### MC-14724 — Tray Quick Chat menu item: not in #2259, 2026-12-22

Kind: scope cut

**Maintainer answer** (AskUserQuestion, "Not in this ticket, build later"). Deferred part: a Quick Chat item in the desktop tray menu. Follow-up issue: #2579. Related: MC-13306, #2198.

### MC-14725 — Rust window hidden/shown page event: not in #2259, 2026-12-22

Kind: scope cut

**Maintainer answer** (AskUserQuestion, "Not in this ticket, build later"). Deferred part: Rust emits a page event when the window hides to the tray or is shown again. Voice audio release (HV-TTS-08) and the N4 resident-run predicate need it. Follow-up issue: #2580. Related: #2372, #2194.

### MC-14726 — The design session files the S3 build issue and the follow-up issues, 2026-12-22

Kind: scope cut

**Maintainer answer** (AskUserQuestion, "File them here (Recommended)"). The tray-design session filed #2578 (S3 build), #2579 (tray Quick Chat) and #2580 (hide/show event). This decision bounds this session only.
