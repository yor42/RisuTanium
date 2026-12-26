# Stage 4b: no window flash at a hidden login start (#2667, MC-16828)

Accepted in Gate 1 (`GATE1B.md`, EDITORIAL); its items E1 to E3 are applied below. D1 has run: false, true, false, as required.

## Summary
- The window is created hidden at a login start. One function at the end of `desktop_shell::setup` shows it unless the tray icon is really there.
- The page notices nothing: the web view stays "visible", and today the window is already hidden before any page code runs.
- One code path for Windows, macOS and Linux. An ordinary start creates the window as today.
- **New finding:** the tray library reports success on Windows even when Windows refused the icon. Without a check, that login start would have no window and no icon. The check is one call.
- The brief's direction holds, with one change: the switch is read where the window is created, not in the shell.
- Replaces in `PLAN.md`: stage 4 item 2, and "`desktop_shell.rs` ... do not change".

## Requirements and scope
MC-16828 (no window first), MC-13305 (tray off: window shown), MC-14722 (if H1 fails, the hidden start stays off). MC-14791 is a scope cut whose deferred part, the flip, is done here.

## Mechanism

**1. `login_launch.rs`**
- `HIDDEN_START_ENABLED = true`.
- New `create_hidden(config: &mut Config, login_start, enabled)`: when both are true, sets `visible = false` on the window labelled `main`. Otherwise it changes nothing.
- New `created_hidden(config: &Config) -> bool`: reads that value back.
- `hidden_start` keeps four conditions, all required: created hidden, preference Tray, `tray_present`, icon answers.
- `LoginLaunch` loses the `login_start` flag and `take()`; the configuration now carries that fact. `at_boot` stays for the measurement command.

**2. `lib.rs`, `run`**
- `generate_context!()` moves into `let mut context`, followed by `#[cfg(desktop)] login_launch::create_hidden(context.config_mut(), login_start, login_launch::HIDDEN_START_ENABLED);`, then `.build(context)`. Mobile needs `allow(unused_mut)` on that `let`.
- This is the only reader of the switch. With the switch off, nothing is created hidden and nothing below acts.

**3. `desktop_shell.rs`**
- `tray_built` only records `tray_present`. Its hide, and the login parameters of `tray_built` and `dispatch_tray`, go away.
- `Effects` gets `show`: `window.show()` alone. `reveal` is not used, because its focus step can force the window to the front with a simulated Alt key while the user types elsewhere.
- New `settle_start(shell: Option<&Mutex<Shell>>, fx, created_hidden, icon)`: if the window was created hidden and `hidden_start` is not met, call `fx.show()`. No shell counts as not met.
- `setup` calls it once, as its **last statement and outside the preference branch**, with `created_hidden(app.config())`.
- `icon` runs only when `tray_present` is true. It is `tray_by_id(TRAY_ID)` plus `set_tooltip(Some(TRAY_TOOLTIP))` returning Ok. On Windows that call fails when the icon is not registered. On Linux it does nothing and returns Ok.

## Settled from source

**The one place that prevents an invisible app is `settle_start`.** `run_on_main_thread` runs at once on the main thread, so the tray result is known when `setup` reaches it. If that ever became a queue, `tray_present` would still be false and the window would show.

| Path of a login start | Result |
|---|---|
| Preference Exit; file missing, unreadable or of another version; no path for it | Preference is Exit: shown |
| Tray build error or panic; error of `dispatch_tray` | `tray_present` false: shown |
| Library says Ok but Windows refused the icon | Icon check fails: shown |
| No managed shell | Shown |
| Switch off, or the trampoline could not start its child | Window created visible, as an ordinary start |
| Window or web view cannot be created, or a panic in `setup` | The process ends, as today |
| The tray build never returns | The main thread hangs. Today that is a frozen visible window; no code could show it. Known limitation |

**Web view**
- tauri-runtime-wry passes `visible` to the tao window only. wry's own `visible` keeps its default, true, so it calls `SetIsVisible(true)` as today.
- Today's visible time is the creation of the web view. `setup` hides the window right after it, in the same main-thread step, before the page can get an answer from Rust. H1 was therefore already measured with a hidden window. The only new condition is a parent that was never shown.
- **Not provable from source:** whether WebView2 itself treats a never-shown parent differently. H1 (i) decides it. Showing the window later does not touch `SetIsVisible`, so it would not repair a page that reads `hidden`.

**Size, maximize, full screen, focus**
- tao skips `ShowWindow` for maximize while the window is hidden and applies it at the first show. The page's `maximizeAtBoot` and `changeFullscreen` meet a hidden window today too.
- wry sizes the web view from the parent's client area, which a hidden window has.
- The first show uses `SW_SHOW`, which activates the window; wry then moves the focus into the page. `document.hasFocus()` may be false before that; no product code reads it.
- Nothing else shows the window during boot except a second launch, a tray click and a notice click, which should.

**macOS and Linux:** the same path, not limited to Windows. tao leaves the window unordered (macOS) or hidden (Linux), and `show` maps it with its children. Limiting it would keep two mechanisms. Neither system has been measured, which is also true of the hidden start itself.

**Rejected**
- Creating the window later (`create: false`): `main` would be missing during the setup steps.
- Reading the preference before the build: a second way to find the data folder, with little gain.
- `tray.rect()` as the icon check: always empty on Linux, and unclear for icons in the overflow area.

## Invariants
- A window created hidden is either backed by an answering tray icon or shown before `setup` returns (on Linux the show is requested by then).
- An ordinary start: unchanged configuration, no show, no hide, no icon check.
- No saved data, page code, command or `tauri.conf.json` changes.

## Expected files
`src-tauri/src/login_launch.rs`, `desktop_shell.rs`, `lib.rs`, with their tests. All CRLF. Start after the coder now in `lib.rs` has finished.

## Required tests
The regression reproducer is row P7: its pre-fix failure is **demonstrated** (`ROWS.md`, six of six starts). No unit test can show the flash, because Tauri's mock window always reports visible. The new functions do not exist before the fix, so their tests are guards for new code. Pre-fix base: b155aca4c.

| Id | Checks | Class and pre-fix result |
|---|---|---|
| T-L7 (edited) | The switch is the literal `true`; the exact `create_hidden(...)` line stands once in `run`, under `cfg(desktop)`, before `.build(context)`; `desktop_shell.rs` does not name the switch | Edited with the flip. Fails at `assert!(HIDDEN_START_ENABLED)` |
| T-F1 | The real `tauri.conf.json` parsed as `tauri::Config`, plus a second window: only login and switch together change it, and only `main`'s `visible`; the rest compares equal. `created_hidden` agrees each time | New code; does not compile before |
| T-F2 | `settle_start` over the fake effects: created hidden, preference, tray present, icon answers (16 rows), plus no shell. Exactly one `show` whenever created hidden and any other condition is missing; otherwise no call. The icon is not asked without a tray | New code; does not compile before |
| T-F3 | Source scan of `setup`: `settle_start(` once, after `dispatch_tray(`, at the indentation of the function body, with no `return` before it | Wiring guard. Fails on the count (0, expected 1) |
| T-S1 (edited) | `tray_built` sets `tray_present` for build and ok, build and failed, and removal | Compatibility guard; the same facts pass before |
| T-L2, T-L9 (edited) | All 16 rows with the new names; `at_boot` stays | Compatibility guards |

Run on this PC: `cargo test --lib --locked` for `login_launch`, `desktop_shell`, `restart_marker`, `win_notice`. PR CI does not compile the Windows code.

## Mutants to kill
DESIGNED, NOT DEMONSTRATED. Scratch copies only.

| Mutant | Must fail |
|---|---|
| MF2 switch back to `false` | T-L7 |
| MF3 `create_hidden` ignores `login_start` | T-F1 |
| MF4 `create_hidden` ignores the switch | T-F1 |
| MF5 `settle_start` never shows | T-F2 |
| MF6 a missing shell counts as "stay hidden" | T-F2 |
| MF7 the icon answer is ignored | T-F2 |
| MF8 `settle_start` moved into the `pref == Tray` branch | T-F3 |
| MF9 the `create_hidden` call removed from `run` | T-L7 |
| MF10 `tray_built` records a failed build as present | T-S1 |

## PC rows
Same setup as `ROWS.md`: test identity, final code plus the probe, nothing attached. Start with `runline.mjs` and the command line `"<exe>" --autostart`; no startup entry is written. In `flash.txt` only the line `[Tauri Window] 'RisuTanium'` counts; other small windows of the process appear there today. The longest poll gap must stay under 200 ms (the shortest flash before was 460 ms).

| Row | Action | Pass |
|---|---|---|
| D1 icon check (diagnostic, first) | Scratch script: `Shell_NotifyIconW(NIM_MODIFY)` for its own icon before adding it, after adding, after removing | False, true, false. Otherwise stop and return to the designer |
| P7 tray on, 3 starts | Poll from before the start until 15 s after `pageReady` | **No** visible line; tray icon present; `atBoot` true, no token, no flag |
| P7 tray on, full screen saved | Same, then click the tray icon | No visible line before the click; then full screen |
| P7 tray off; broken preference file; forced tray failure (scratch builds: the build returns an error; the build succeeds but the icon is removed from Windows before the check) | Same | One visible line within 5 s of the process's first window; still visible at the end |
| H1 (i) | Hidden start, 6 minutes, then a tray click | `pageReady` true; `visibilityState` `visible` throughout; no gap of the 1 s timer above 1.5 s. After the click: in front, maximized, painted (PNG), `hasFocus()` true |
| H1 (iii) | Hidden start never shown, reminder due, click on the screen | Ledger `notified`; the window opens with its conversation; one click event; 180 s |
| List click | As H1 (iii), but let the notice time out and click it in Windows' list | Same |
| Normal start | No flag, tray on | Visible within 0.5 s of the first window (before: about 0.1 s) and stays; maximized; page ready |

If any P7 or H1 row of this table fails, the switch stays `false` (MC-14722). The rest of the PR ships and MC-16828 goes back to the maintainer.

## Risks and known limitations
For the PR body, one line each:
- A login start with the tray **off** shows its window later than today, once the web view exists (about 0.5 to 1.6 s in a debug build), instead of an empty window first.
- If Windows is slow and answers the icon check late, the window shows although the icon appears.
- Starting the app a second time in the first half second of a hidden login start can leave it in the tray; a further start or a tray click opens it. Same as today.
- Linux desktops without a tray host can report a tray that is not visible. Starting the app again opens the window. Same as today.
- An ordinary start does not check the icon, so closing to a tray whose icon Windows refused still hides the window, as today.
- Hidden start on macOS and Linux: not measured.
- Where the icon check fails and the window is shown, closing the window still hides it, until a second start opens it.
- H1 (ii), a streaming reply while hidden, is carried from the build of 973ab3728.

## Premises
All REOPENED in the pinned source unless marked.
- `Context::config_mut` is what the windows are built from, and `app.config()` returns it (tauri 2.13.1 `app.rs` `setup`, `manager/mod.rs`).
- `visible` goes to the tao window only; `run_on_main_thread` is immediate on the main thread (tauri-runtime-wry 2.14.0).
- `SetIsVisible(attributes.visible)`, default true (wry 0.58.2 `webview2/mod.rs`, `lib.rs`).
- Hidden creation, maximize, first show and focus (tao 0.38.0 `window_state.rs`, `window.rs`; Linux and macOS files).
- A refused `NIM_ADD` is swallowed and retried only at `TaskbarCreated`; `set_tooltip` returns an error when `NIM_MODIFY` fails (tray-icon 0.27.0 `windows/mod.rs`).
- `NIM_MODIFY` fails for an icon that is not registered: general Windows knowledge; D1 checks it.
- Flash times: read from `run/p7-*/flash.txt`.

## Open items
- No product question. Proposed decisions: none.
- The list click opens the notification list on the maintainer's screen: ask for the time first (MC-16823).
- MC-16821 is not needed again, because no startup entry is written.

Artifacts: this file only.
