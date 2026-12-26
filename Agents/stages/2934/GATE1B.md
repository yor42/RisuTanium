[EDITORIAL]

# Gate 1: PLAN-4B, no window flash at a hidden login start (#2667, MC-16828)

## Summary
The mechanism holds against the pinned source. None of the six failure scenarios produces a stuck app, lost data or a change to an ordinary start. No SUBSTANTIVE finding. Three EDITORIAL items, to be carried as numbered items in the implementation checklist. No new plan round is needed.

Caveat: H1 (i) and D1 stay pending required rows. The never-shown WebView2 parent is not provable from source, and the plan says so.

Snapshot: worktree `notices` at b155aca4c, plus the untracked `Agents/stages/2934/PLAN-4B.md`. Read only; no build, test or app start.

## Findings

### E1. No test, mutant or PC row fails if the production icon check always answers "present" (EDITORIAL, known-limitation)
- Evidence: T-F2 and MF7 cover only `settle_start`'s use of a supplied answer. The production closure (`tray_by_id(TRAY_ID)` plus `set_tooltip(..).is_ok()`) has no unit test. P7 "tray on" proves only the "present" answer. "forced tray failure (scratch build)" does not say which failure. A build error leaves `tray_present` false, so the icon is never asked. D1 tests Windows with a script's own icon, not the product's check.
- Path: Windows refuses `NIM_ADD` at login (tray-icon 0.27.0 `windows/mod.rs`, `TrayIcon::new` swallows the false result) and the check is wired wrong. Result: no window and no icon.
- Likelihood: rare, and it also needs a coding error that Gate 2 can read in about three lines.
- Loss: none. A second start reaches the single-instance callback in `lib.rs` `run`, which calls `reveal_main_window`. The app is not stuck, so gates.md point 3 applies and the missing test does not block.
- Smallest correction: make the forced-failure row two cases. (a) The build returns Err. (b) The build returns Ok but the icon is not registered, for example a scratch build that sends `NIM_DELETE` for the icon between the build and `settle_start`. Pass for both: one visible line.

### E2. The replacement text no longer says what a failed row does, except for H1 (i) (EDITORIAL)
- Evidence: `PLAN.md` stage 4 item 2 says that if H1 or P7 fails, the switch stays `false`. PLAN-4B replaces that item and keeps only "If H1 (i) reads `hidden` or its timer slows". MC-14722 says: if the row fails, the hidden start stays off.
- Smallest correction: "If any P7 or H1 row in this table fails, the switch stays `false`."

### E3. Two statements are wider than their evidence (EDITORIAL)
- "A window created hidden is ... shown before `setup` returns". On Linux, tao 0.38.0 `linux/window.rs` `set_visible` only sends a `WindowRequest::Visible`, and `linux/event_loop.rs` runs `show_all` on a later turn. State: shown, or the show is requested, before `setup` returns. No behavior follows.
- H1 (i) lasts 2 minutes, where the accepted H1 row hid the window for at least 6 minutes (in part (ii)). Chromium's stronger timer throttling starts after 5 minutes hidden. The `visibilityState` column covers the expected cause, but extending (i) to 6 minutes costs little and removes the doubt. The streaming reply part (ii) needs user input, so it cannot happen in a never-shown window. The earlier H1 (ii) receipt (build 973ab3728) can be carried, and the PR should say so.

## The six scenarios
1. No window and no tray icon: not found.
   - `settle_start` is the last statement of `desktop_shell::setup`, outside the preference branch. `setup` has no early return today.
   - `run_on_main_thread` runs at once on the main thread (tauri-runtime-wry 2.14.0 `send_user_message`), so `tray_present` is known. If it queued, the flag would be false and the window would show.
   - `set_tooltip` returns Err when `NIM_MODIFY` fails (tray-icon 0.27.0 `set_tooltip`).
   - Error and panic paths end in "shown" or in process exit.
   - A second start reveals the window in every state after creation.
2. Ordinary start changes: not found. `create_hidden` writes only when both flags are true, `settle_start` does nothing unless the window was created hidden, and the hide in `tray_built` is the only thing removed.
3. Never-shown page: not provable from source (H1 (i)).
   - tauri-runtime-wry passes `visible` only to the tao builder. Its webview builder never calls `with_visible`, so wry keeps `SetIsVisible(true)`.
   - tao 0.38.0 `apply_diff` skips maximize while hidden and applies `SW_MAXIMIZE` at the first show. The saved full-screen setting also goes through a hidden window today.
   - GTK `WindowMaximizeProcess` ends after three steps, hidden or not.
   - wry GTK shows the webview widget inside the vbox, and the later `show_all` maps it.
4. Configuration: reaches only the window labelled `main`. `Context::config_mut` mutates the context that `.build` consumes, and windows are built from `app.config()` (tauri 2.13.1 `app.rs`). `tauri.conf.json` has one window with no label, so the label is `main`. The windows and linux config overlays change only `bundle`; there is no macOS overlay. Mobile is excluded by `cfg(desktop)`.
5. Icon check: `set_tooltip` with the same text changes neither tooltip nor menu. A late `NIM_MODIFY` shows the window (listed by the plan). macOS and GTK always answer Ok (listed as not measured).
6. `take()` removal: its only caller is `setup`, which runs once per process. A restart child carries neither flag nor token (`login_launch_plan`, `start_with`). `set_prefs` passes no login start today and hides nothing.

## Tests, mutants, rows
- MF2 to MF10 each have a killing test as described. MF8 is caught by the indentation check, not by the count.
- T-F1 is feasible: `tauri_utils` `Config` and `WindowConfig` derive `PartialEq` and `Deserialize`.
- T-F1 and T-F2 are new code. T-L7 fails before the fix at the `true` assertion. The guards are labelled correctly.
- Edited tests stay meaningful. T-L6, the repair wiring test and the other `lib.rs` source scans (`restart_marker`, `folder_fs/command_tests`, `win_notice`) do not depend on `.build(tauri::generate_context!())`.
- A wrong `created_hidden` argument in `setup`, or an empty `AppEffects::show`, passes the unit tests but fails the "tray off" row.
- The flash poller (`run/tools` scripts under `tools/flash.ps1` in the scratch folder) logs only visible windows with class and title, so "No visible line" for `[Tauri Window] 'RisuTanium'` can prove the absence of a flash within its poll gap.

## For the PR body (known limitations)
The plan's list is accurate. One addition to its icon line: on a login start where the check fails and the window is shown, `tray_present` stays true, so closing the window hides it with no icon until a second start or the taskbar is re-created.

## Simpler path
None found. Setting `visible: false` in `tauri.conf.json` would delay every ordinary start, and reading the preference before the build adds a second path lookup.

## Accepted limitations and rebuttals
No previous round for this addition, so there are no rebuttals. MC-14791 is a scope cut; building its deferred flip is not a finding. #2580 (the page stays `visible` in the tray) is unchanged by this plan.

## Maintainer questions
None.

## Limits of this review
- Linux and macOS behavior is read from source only. The macOS window-creation path was not traced in full.
- That `NIM_MODIFY` fails for an unregistered icon is Windows behavior. D1 checks it.
- The WebView2 runtime itself is closed source.
- Artifacts written: this file only.
