# #2259 desktop tray residency, close setting, Quit and launch at login: design

Base: origin/main bc637622b (worktree tray2259).

Inputs:
- sizing packet;
- MC-13205 (Agents/mc/bgdir.md);
- the independent grilling (grill.md);
- the maintainer's answers of 2026-12-18 (MC-13300..13307, written by the session);
- the Gate 1 verdicts: round 1 (gate1-r1.md, [REJECT], F1-F5, E1-E8), round 2 (gate1-r2.md, [REJECT], N1 substantive, N2-N9 editorial) and round 3 (gate1-r3.md, [EDITORIAL] = PASS WITH NOTES, N1 resolved, E1-E7 editorial);
- the primary source named under Premises.

This is a designer plan only, revision 3 (editorial). Gate 1, opus-reviewer and senior-advisor are separate.

Gate 1 status: round 1 REJECT, round 2 REJECT, round 3 PASS WITH NOTES (editorial applied).

## Summary

- **Stages:**
  - **S1, Rust shell core**: tray with Quit, close decision, the Quit/close save handshake, and the prefs file with its capability deny entries. Tier 2; opus-reviewer on the save-before-exit order and on the prefs file's read/write scope.
  - **S2**: settings section, tray navigation items (Settings and each Home), localized tray labels. Tier 1.
  - **S3**: launch at login with hidden start. Tier 2; new dependency, approved as reviewed (MC-13304).
- **Defaults are today's behaviour**: close exits, no tray icon, launch at login off. The tray icon exists only while close-to-tray is chosen (MC-13300).
- **Closing**:
  - Every close is prevented.
  - Close-to-tray hides the window.
  - Exit mode hides the window, flushes the store2 save through a page handshake, then exits within a bound (proposed 10 s; MC-13302).
  - While quitting, closes, reveals, second launches and navigation are swallowed.
  - The run handler never calls `prevent_exit`.
- **Hidden start, revised after the second reject (N1).** The OS entry's `--autostart` flag never lives in a running app instance. A process started with the flag only relaunches itself without it, passing a one-shot environment token that the child removes at once. Every later relaunch (tauri restart, restore reload, updater install) therefore copies an argv with no flag and an environment with no token, and comes back visible. This replaces the round-1 update-relaunch marker. The one stated exception is a failed login self-spawn (see Trampoline costs and limits).
- **Tray**: left click reveals the window. The context menu holds Settings, each shown Home and Quit, plus Open on Linux (MC-13306).
- **Open product questions**: none. Q-S3a (S3 only) was resolved by the maintainer as (a) accept (MC-13308).

## Requirements and scope

In scope (MC-13205, MC-13300..13307):
- optional tray residency, chosen by one close setting;
- explicit Quit;
- the Quick Chat chord and a second launch reveal a hidden window;
- tray left click reveals, and the context menu offers Settings, each Home and Quit;
- an inline note when the tray is unavailable;
- optional launch at login, starting hidden only with tray residency on (window shown otherwise, MC-13305).

Not gated on Android.

Out of scope:
- minimize-to-tray;
- Pause and background runs (N4 #2194);
- a Quick Chat tray item (C2 #2239);
- macOS/Linux device verification;
- any `.bin`/`.rtb`/store2 format change;
- the pre-existing re-import of a file argv after a Windows update (follow-up).

## Approach and stages

### State model (S1)

Process states:
- **Visible**;
- **Minimized**, handled exactly like Visible;
- **Hidden**;
- **Quitting**;
- **Exited**.

Rust managed state: `ClosePref {Exit | Tray}`, `tray_present`, `page_ready` and `quitting`.

**Close (CloseRequested on `main`).** The pure decision is `close_action(pref, tray_present, quitting) -> {Hide, Quit, Ignore}`. Every outcome prevents the close (`api.prevent_close()`):
- **quitting**: Ignore. An allowed close would destroy the last window. The runtime then exits on `ExitRequested { code: None }` (tauri-runtime-wry-2.12.5 src/lib.rs:4259-4273, 4378-4381) mid-commit.
- **Tray and tray_present**: Hide.
- **otherwise**: Quit (MC-13302).

The decision is synchronous: wry reads the prevent signal with `try_recv` after the callback (runtime-wry lib.rs:4354-4381).

**ExitRequested.**
- `code: None` only follows a programmatic destroy, which the app never does. Gate 1 round 2 checked that no page code calls close or destroy. It is allowed.
- The restart code is unpreventable (tauri-2.12.7 src/app.rs:86-94) and keeps the restart-marker write.
- `Some(0)` is allowed.
- No `prevent_exit`. The wiring is covered at runtime by P1, P3 and P5.

**Page lifecycle.**
- `page_ready` is set by `desktop_shell_page_ready`, ignored while quitting.
- It is cleared, and navigation items are dropped, on `Builder::on_page_load` `PageLoadEvent::Started` (app.rs:1846-1854). Started fires at document commit on all three engines (Gate 1 round 2: wry webview2/mod.rs:758-768, wkwebview/navigation.rs:17-25, webkitgtk/mod.rs:488-491).

**Reveal and second launch.**
- Tray left click (Windows, macOS) calls `reveal_main_window` (quick_chat_shortcut.rs:416-434), with `show_menu_on_left_click(false)`.
- On Linux, where there are no click events (tray/mod.rs:61-66), the menu's Open item does it.
- macOS: `RunEvent::Reopen` reveals.
- The single-instance callback today queues launch inputs, then reveals (lib.rs:937-943). **While quitting it returns before both** (N2). The second launch's files or deep links are dropped with no side effect: no fs-scope grant, no `risu-launch-inputs` event, no import started into a page that is about to exit. MC-13302 accepts that such a launch is ignored.

**Relaunch paths.**
- Restore reload and the macOS/Linux updater go through tauri restart: argv reused (tauri process.rs:74-88; on macOS through `/usr/bin/open -n ... --args`, 111-131).
- The Windows updater runs the installer, then calls `std::process::exit(0)`. The installer relaunches with the forwarded argv (tauri-plugin-updater-2.14.1 src/lib.rs:94-97; updater.rs:1050-1103).
- Windows shutdown goes through `WM_ENDSESSION` to `process::exit` with no flush (tao-0.37.3 windows/event_loop.rs:2346-2358), as today.
- None of these paths carries the `--autostart` flag after S3 (see Hidden start), except after a failed login self-spawn (E1, stated limit).

**Tray presence.**
- Built when pref = Tray; held by id only (`tray_by_id`, `remove_tray_by_id`; app.rs:846-866). The icon is removed when the last clone drops (tray/mod.rs:399-401), and `cleanup_before_exit` clears the manager's set (app.rs:1128-1130), which the updater plugin already calls (updater src/lib.rs:120-123).
- Every build (setup and runtime toggle alike) runs inside the app's own `app.run_on_main_thread` closure, wrapped in `catch_unwind`, with the result sent back over a channel. This contains the Linux appindicator panic, which aborts if it unwinds through the GTK loop (libappindicator-sys 0.9 lib.rs:13-52; tray/mod.rs:358-375; runtime-wry lib.rs:259-275).
- A failure leaves `tray_present = false`, and S2 shows the MC-13307 note.
- **The menu-event handler is registered once, with `app.on_menu_event` in setup, not per build** (N7). `TrayIconBuilder::on_menu_event` appends to the manager's global listener list on every build and is never removed (tray/mod.rs:434-441). Toggling the tray off and on would otherwise make one click run Quit or navigate N times. Builds pass no `on_menu_event`. Tray icon events (left click) are per tray id and are dropped with the tray.

### Quit and close save handshake (S1, critical contract)

1. **Quit** (tray item, or exit-mode close) sets `quitting` and hides `main`.
   - If `page_ready` is false, it calls `app.exit(0)` at once.
   - Otherwise it emits `desktop-quit-requested` and arms the watchdog (`QUIT_FLUSH_BOUND`, proposed 10 s).
2. **`desktop_quit_confirm`** calls `app.exit(0)` only while `quitting` is set. Double exit is harmless (Gate 1 round 2, "Checked and not findings"). **Security surface (E5):** the page holds `process:allow-restart` but no exit permission (desktop.json:14), and `desktop_quit_confirm` must not add one. The confirm is the page's only exit lever, and it does nothing unless Rust has already set `quitting`.
3. **Page handler** (`src/ts/desktopShell/quitHandshake.ts`, injectable deps):
   1. `flushPageBeforeLeaving()` (saveOnHide.ts:86-121, 220).
   2. `flushSync()`, so effect-driven marks land (saveOnHide.ts:12-14, 56-61).
   3. `target = getSaveMarkCount()`.
   4. Confirm at once when `getCommittedSaveMarkCount() >= target`, when `isSavingStopped()`, or when `!hasLiveSaveLoop()` (a new export beside `requestSaveNow`, true once `saveDb()` has installed the loop).
   5. Otherwise call `requestSaveNow()` once, so the pass does not wait on a page timer. A mark after the flush's own request restarts the 500 ms debounce (saveScheduler.ts:90-100), and a hidden WebView may throttle that timer (N8). The extra mark above the target is harmless.
   6. Subscribe `onSavingStopped(finish)`, and register a stable `check` with `afterNextSaveCommit`. `check` returns at once when `done` is set. When `committed < target` it re-registers itself. This is the re-arm of hiddenReplySaveGuard.ts:83-98. A pass whose snapshot predates the flush commits without covering the target (globalApi.svelte.ts:972-988).
   7. `finish()` sets `done`, unsubscribes the stop listener and invokes the confirm, exactly once. `afterNextSaveCommit` has no removal, so a `check` still registered after a stop-confirm fires later and returns on `done` (N6).

   **Steps 3.3 to 3.6 run in one synchronous turn (E6):** no await between taking the target and registering `check`. Otherwise a covering commit could fire its callbacks before `check` exists (globalApi.svelte.ts:972-988), and the handshake would wait for the watchdog.
4. **Boot order.** After `saveDb()` (bootstrap.ts:536-538; the loop is installed synchronously, globalApi.svelte.ts:1421), the page **awaits** `listen('desktop-quit-requested', …)`, then invokes `desktop_shell_page_ready` (N5). `listen` registers through an async IPC call; invoking before it resolves would let Rust see ready before the listener exists. A read-only page reports ready at the same boot point and confirms at once.
5. A second Quit, page-ready while quitting, and a confirm outside quitting are all no-ops.

**Changed contract (opus-reviewer).** Today process exit is not ordered after the store2 save (saveOnHide.ts:13-15, "best effort, not durable"). After S1, Quit and close exit only after one of:
- a commit covering every mark counted after the flush and settle;
- saving stopped, or no live loop;
- no ready document;
- the watchdog.

Failure scenario if the order is wrong: an exit mid-commit, or before the marks are taken. Edits since the last commit are lost, and an attempt is left for adoption (saveLoop.ts:31-40; store2 crash safety INHERITED).

Accepted limits:
- an unsavable item counts as covered;
- a page frozen past the bound exits unflushed;
- **a slow commit still writing at the bound is cut**: crash-safe by the inherited store2 adoption, and the edits it carried are lost (N9);
- a streaming reply is saved as far as it got (MC-13303);
- a reload during Quitting runs out the watchdog.

If P3 shows commits still running at expiry, a follow-up may defer the exit while the store2 gate reports an active write, up to a hard cap. That is not in S1.

**Visibility caveat.** `window.hide()` calls only tao `set_visible(false)` (runtime-wry lib.rs:3384). The page may stay `visible`, so a held module question's hidden-page admission (saveLoop.ts:1735-1737) may not apply during the handshake. P3, P6 and P8 record `document.visibilityState`.

**Behaviour change, plainly (MC-13302).** With the default (exit) setting, closing the window hides it at once, but the process stays alive hidden until the flush completes or the bound expires. A new launch or chord during that time is ignored, so the user must launch again. P3 records latency and linger time.

### Tray navigation (S2; MC-13306)

**Menu.** Item ids are fixed in Rust; the page supplies only labels and home ids:
- `open` (Linux);
- `settings`;
- `home`, or a "Home" submenu of `home:rp`, `home:hybrid` and `home:utility` (existing mode-name keys);
- separator, `quit`.

Navigation items exist only while the current document is ready. The home list is `shownModes` filtered by `availableHomeModes(BUILT_HOME_MODES, utilityVisible(pageMode))` (homeModes.ts:50-52, homeSwitcher.ts:9-20, 43-53). It is pushed again on change, and Rust drops unknown ids. On Linux, items are updated in place (tray/mod.rs:236-241).

**Click.** Rust reveals `main`, then emits `desktop-tray-navigate {target}`. `navigateFromTray`:
- re-validates the target;
- with a blocking surface open (alert, modal layer, Studio, or anything the survey adds), only reveals;
- otherwise **Home** applies the rail/drawer writes (Sidebar.svelte:276-282, homeDrawerItems.ts:21-24), plus `switchHomeMode(mode)` for a specific mode (homeMode.svelte.ts:19-25);
- **Settings** is `settingsOpen.set(true)` (homeDrawerItems.ts:61).

### Hidden start (S3): login trampoline (revised, N1)

**Rule.** No running app instance ever has `--autostart` in its argv, except after a failed login self-spawn (see Trampoline costs and limits). The OS entry (Run value, LaunchAgent, XDG `.desktop`; written by the plugin with `args(["--autostart"])`) starts process A with the flag.

At the top of `run()`, before `argv_gate` and before any thread or Tauri object, the pure function `login_launch_plan(args, token_env)` decides. Both the function and its call are `#[cfg(desktop)]`: `run()` is also the mobile entry point (lib.rs:904), and the existing argv handling at lib.rs:908-921 is already desktop-only (E4).

| input | plan | what happens |
|---|---|---|
| argv contains `--autostart` | `Trampoline(ChildSpec { args, env_token, detach })` | `args` is argv without argv[0] and minus every `--autostart`, like tauri's restart (`args_os.iter().skip(1)`, process.rs:83). `env_token` is `RISU_LOGIN_START=1`. `detach` means null stdio and, on unix, the child's own process group. A thin, non-pure wrapper spawns B from `tauri::process::current_binary(&Env::default())` (the AppImage path on Linux, process.rs:48-56) by applying the spec as given, as tauri's own restart fallback does (process.rs:141-150). Then A exits with code 0 and builds nothing. If the spawn fails, A drops the flag from its own decision and runs normally: visible, which fails safe |
| token present | `LoginStart` | B removes the token from its own environment at once, the pattern of lib.rs:914 (`remove_var(LAUNCH_CONSUMED_ENV)`), so no child of B inherits it. `hidden_start` then applies in setup |
| otherwise | `Normal` | |

**The unix process group is required, not cosmetic (E2).** A macOS LaunchAgent job without `AbandonProcessGroup` has the rest of its process group killed when its main process exits, and the plugin's generated plist sets no such key (auto-launch-0.6.1 macos.rs:289-310). B survives A's exit on macOS only because it runs in its own process group. An implementation must not drop it.

`hidden_start(login_start, pref, tray_present)` is true only for `LoginStart` with pref = Tray and a tray present (MC-13305). The window is hidden first thing in setup; windows are built from config before setup (app.rs:2688-2699). Changing `"visible"` in tauri.conf.json is the fallback if P7 sees a frame flash.

**Why every relaunch comes back visible**:
- B's argv has no flag, and its environment has no token. tauri restart copies B's argv (process.rs:83, 120, 145).
- The Windows updater forwards B's argv to the installer (updater src/lib.rs:94-97).
- Whether the installer or LaunchServices passes the environment on does not matter: the token is already gone.
- No page command, no marker, no age window, no dependency on download time.

**Alternatives considered and why they lose:**

| alternative | why it loses |
|---|---|
| (r1) update-relaunch marker written before `downloadAndInstall` | expires on downloads over 10 min (N1). It also needs a page call at each updater call site, and it covers only the Windows updater |
| marker after `download()`, before `install()` (N1 a), or a marker with no age (N1 b) | fixes the Windows updater, but the restart paths still depend on `relaunched`. `relaunched` is an environment variable (lib.rs:909-914), and on macOS tauri restarts through `/usr/bin/open -n` (process.rs:111-131), where the caller's environment is not expected to reach the new process (UNVERIFIED, no Mac). A macOS restore reload or update could then come back hidden. It also keeps two mechanisms for one rule, plus a page dependency |
| strip the flag from tauri's `Env` before any relaunch | `Env` is managed state built once from `Env::default()` at build (app.rs:2569-2570), with no setter; the process argv cannot be rewritten |
| version-change detection (Gate 1 round 2 advisory) | misses restore reloads; writes on version change (MC-13301 no-rewrite-on-read) |
| process ancestry, uptime or logon-session identity | platform-specific APIs on three OSes; ancestry is ambiguous (Start-menu launches also have the shell as parent) |

**Trampoline costs and limits:**
- one extra short-lived process at login only;
- on macOS, B starts as a direct binary, not through LaunchServices. That is the same as a LaunchAgent's own `ProgramArguments` launch and tauri's fallback. It survives A only through its own process group (above).
- **Login while an instance already runs.** B's single-instance hand-off carries no flag, so the running instance reveals. This is rare (for example Windows "restart apps" plus the Run value), and it fails safe.
- **Failed self-spawn (E1).** A then runs visible, but its own argv still contains `--autostart`. A later tauri restart (process.rs:83) or Windows updater relaunch (updater lib.rs:96) from A re-enters the trampoline, and if that spawn succeeds, B′ starts hidden with the tray on. This needs a login-time spawn failure and then a reload or update in the same run. Nothing is lost: tray left click or a second launch reveals. S3 Gate 1 may instead close the restart path by planning a process that carries both the flag and `LAUNCH_CONSUMED_ENV` as `Normal` (a tauri-restart child inherits that variable, lib.rs:1136), with a T-R4 row; the Windows updater path would remain this limit. Not adopted in this plan.
- **Linux supervision (E2, UNVERIFIED).** Where a session runs XDG autostart entries as systemd user services (the xdg-autostart generator, for example Plasma's systemd boot), B shares A's cgroup; a new process group does not leave it. Whether the unit kills remaining processes when A exits depends on the generated unit's exit type, which varies by systemd version. This is reasoning, not source. Worst case: launch at login silently starts nothing on such a session; no data is at risk.
- **Unix `exec` option (Gate 1 round 3 Simpler path, advisory).** On macOS and Linux, A could `exec` the same binary with the spec instead of spawning and exiting (`std::os::unix::process::CommandExt::exec`). B is then the supervised process itself, which removes the process-group and cgroup questions; an exec failure maps to the same visible fallback. Windows keeps spawn. S3 Gate 1 may adopt it; T-R4 and the `ChildSpec` are unchanged either way.

**Q-S3a, update offer at a hidden start (N3). Resolved: (a) accept (MC-13308).** Boot waits for the desktop update flow (update.ts:298-300), whose offer is an in-page alert. After a hidden login start with an update pending, boot parks behind an invisible offer:
- `saveDb()`, `page_ready` and the chord registration (bootstrap.ts:510, 538) wait until the person reveals the window;
- the tray menu then has only Quit (and Open);
- left click and a second launch still reveal, which shows the offer;
- nothing is at risk: there are no edits before boot completes, and Quit exits at once.

Options:
- **(a) accept** [rec]: no new code, and the offer is seen at the first reveal;
- **(b) skip the update check on a hidden start until the first reveal**: changes update-offer timing and the boot order.

S3 only; P7 records it.

### Stages

| Stage | Content | Est. lines | Tier / gates |
|---|---|---|---|
| S1 | `tray-icon` feature; `desktop_shell` module: prefs file with its own temp name, main-thread `catch_unwind` tray build, tray by id, menu handler once, close decision, quit state machine + watchdog, page-load reset, quitting guard in the single-instance callback, reveal on left click and Reopen, commands `desktop_shell_get/set_prefs`, `desktop_shell_page_ready`, `desktop_quit_confirm`; lib.rs wiring; desktop.json deny entries; page handshake + `hasLiveSaveLoop` + boot registration | Rust ~290 + tests ~210; TS ~120 + tests ~190; capability ~6 lines | Tier 2: Tauri platform config, durability order, persisted read/write scope. Gate 1, opus-reviewer, Gate 2 |
| S2 | settings section (close choice, MC-13307 note); `desktop_shell_set_menu(labels, homes)`; navigate event; `navigateFromTray`, menu push and home-list effect; ~8 keys x 8 locales | Rust ~90 + tests ~60; TS/Svelte ~230 + tests ~180 | Tier 1; ui-copy; translator |
| S3 | tauri-plugin-autostart ~2.7.0 (Rust route, `args(["--autostart"])`); app commands wrapping `ManagerExt::autolaunch()`; `#[cfg(desktop)]` `login_launch_plan` trampoline (pure `ChildSpec`, thin spawn wrapper) at the top of `run()`; `hidden_start` in setup; settings toggle + 2 keys x 8 locales; AppImage path refresh; Q-S3a | ~150-190 + tests ~110 | Tier 2: dependency, OS persistence, process start path. Gate 1 on its delta |

The order is S1, S2, S3. S1 changes exit-mode close to the handshake (MC-13302); the tray stays dormant until S2.

## Expected files

- **S1**:
  - `src-tauri/Cargo.toml` and `Cargo.lock` (feature edges only; confirm with a `cargo tree -e features -i tray-icon` diff and `cargo check --locked`);
  - new `src-tauri/src/desktop_shell.rs` (or module);
  - `src-tauri/src/lib.rs`;
  - `src-tauri/capabilities/desktop.json`: deny `$APPLOCALDATA/.desktop-shell*`, `$APPLOCALDATA/.desktop-shell*/**`, `**/.desktop-shell*` and `**/.desktop-shell*/**`, the full `.folder-roots` shape (desktop.json; N4). No exit permission is added (E5);
  - new `src/ts/desktopShell/{quitHandshake.ts, desktopShellNative.ts}` + tests;
  - `src/ts/globalApi.svelte.ts` (`hasLiveSaveLoop` export);
  - `src/ts/bootstrap.ts`.
- **S2**:
  - `desktop_shell` menu;
  - new `src/ts/desktopShell/trayNavigation.ts` + tests;
  - new `src/lib/Setting/Pages/DesktopShellSection.svelte`;
  - `src/lang/en.ts` + 7 locales.
- **S3**:
  - `Cargo.toml`/`Cargo.lock`;
  - new `src-tauri/src/login_launch.rs` (std-only plan + spawn);
  - `lib.rs` (`run()` top, setup, plugin init);
  - `desktop_shell` login commands;
  - settings toggle;
  - locale keys.
  - No `update.ts` change (the r1 marker is dropped).

## Invariants and compatibility

1. **Defaults.** No prefs file means close exits, no icon, no login entry.
2. **Hide needs a tray.** `close_action` never returns Hide without one.
3. **No close destroys the window.** Every close is prevented, and while quitting it is Ignore. No `prevent_exit`; relaunch and Quit always exit; the restart marker is still written.
4. **Exit order.** Quit and close exit only under the changed contract's conditions; confirm only while quitting; the page holds no exit permission and the confirm adds none (E5); the page never writes outside the save loop.
5. **Hidden start.** No running instance has `--autostart` in its argv, except A after a failed login self-spawn, where a later restart or Windows update relaunch from A may start hidden (E1; stated limit, reveal by left click or second launch). The login token is removed before any thread starts. Hidden start happens only for `LoginStart` with pref Tray and a tray present.
6. **Launch at login.** OS state is read each time.
7. **Tray actions.**
   - The handler is registered once.
   - Navigation items exist only with a ready document.
   - Navigation never dismisses a blocking surface.
   - While quitting, reveal, navigation and the single-instance callback (inputs and reveal) are ignored.
8. **Prefs file.**
   - It is `.desktop-shell.json` in `app_local_data_dir`, written through a `FileOps` whose `temp_name` gives `.desktop-shell-<hex>.tmp` (the `.folder-roots` precedent, folder_fs/roots.rs:44, 62; N4). The default `risu-write-<hex>.tmp` (durable_write.rs:295-297) would sit inside the page scope on macOS/Linux.
   - Dot names are refused by the key rules (durable_write.rs:62-64) and skipped by unix scope globbing (tauri scope/fs.rs:215-220); the four deny entries cover the rest.
   - `write_durable_with` creates the parent directory (durable_write.rs:431-438).
   - An unreadable or newer-version file reads as defaults and is not rewritten on read. A user change overwrites it (accepted).
9. **Data compatibility** (MC-175/223/350/774). The only db write is the existing `lastHomeMode` through its existing writer. Android is untouched.

## Acceptance scenarios

- **A1 Default.** Close hides the window and the process exits after the flush or the bound; no icon; relaunch shows the window.
- **A2 Tray on.** Close hides the window; left click (Open on Linux) reveals it with the same size and maximized state.
- **A3 Hidden.** The chord or a second launch reveals the window.
- **A3b Second launch with a file while quitting.** Nothing is queued or granted, and the process still exits.
- **A4 Quit with an unsaved edit.** The process exits after the covering commit (tray Quit, exit-mode close, a pass already in flight). The edit survives.
- **A5 Frozen or absent page.** The process exits within the bound.
- **A5b Second close while quitting.** It does not end the process early.
- **A6 Relaunch while tray-resident.** The process exits and comes back visible.
- **A7 Tray unavailable.** Close exits through the handshake; the note is shown; no crash on Linux.
- **A8 Hidden with a streaming reply.** The reply completes or the limit is recorded; it is saved; memory and `visibilityState` are recorded.
- **A9 Tray navigation.** Reveals, then navigates, or reveals only. No navigation items before ready.
- **A10 Home list.** Follows shown and available modes.
- **A11 (S3) Launch at login.**
  - The entry is created and read back.
  - A login start leaves a running instance whose argv has no flag and whose environment has no token. It starts hidden with the tray on and visible with it off.
  - A restore reload or an in-app update from that instance comes back visible.
  - Disabling removes the entry.
  - Stated limit: after a failed self-spawn, A runs visible with the flag in its argv (Invariant 5, E1).
- **A12 (S2) Settings section.** Desktop only; localeParity passes.

## Required tests

New seams do not exist at bc637622b; new-rule tests are guards falsified by the mutants. P0 is the pre-fix diagnostic.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-R1 | close_action table (Exit/Tray x tray x quitting); every row prevents | guard | n/a | pure fn |
| T-R1b | exit-request policy: None, Some(0) and restart all Allow | guard | n/a | pure fn |
| T-R2 | prefs: absent, invalid, wrong types and newer version read as defaults; read never writes; the setter creates a missing parent directory; the temp file is `.desktop-shell-<hex>.tmp` | guard | n/a | temp dir; real setter (MC-329) |
| T-R2b | key commands refuse `.desktop-shell.json` and `.desktop-shell-<hex>.tmp`; the scope cannot reach either in any spelling, including the `/**` variants | guard | n/a | mirrors folder_fs/command_tests.rs:1159-1314 |
| T-R3 | quit state machine: not ready exits at once; confirm once; watchdog once; second Quit no-op; confirm outside quitting no-op; ready while quitting ignored; page-load start clears ready; reveal, navigate and the single-instance callback (no input queue, no reveal) ignored while quitting | guard | n/a | fake deps; single-instance decision as a pure `on_second_launch(quitting) -> {QueueAndReveal, Drop}` |
| T-R4 | `login_launch_plan`: the flag alone gives Trampoline whose `ChildSpec.args` excludes argv[0], drops every `--autostart` and keeps other args in order, whose `env_token` is `RISU_LOGIN_START=1`, and whose `detach` is set (E3); the token gives LoginStart; both give Trampoline (the flag wins, the child has no flag); neither gives Normal. `hidden_start` table: LoginStart x pref x tray | guard (S3) | n/a | pure fns over `Vec<OsString>` and an env lookup closure, like `argv_gate` |
| T-R4b | the token is removed from the process environment before the builder (same shape as the LAUNCH_CONSUMED_ENV handling) | guard (S3) | n/a | env-lookup/remove seam |
| T-R5 | menu model: fixed ids; unknown homes dropped; no navigation items before ready or after a page-load start; Open only on Linux; one mode or a submenu | guard | n/a | pure fn |
| T-R6 | existing rt10 reveal and restart-marker tests, including the `run()` source-scan test `the_wiring_in_run_keeps_the_marker_and_the_env_source` (restart_marker.rs:337-357), which the S3 trampoline text must not break (no `.setup(` and no single-instance or take plugin names in it) | compatibility guard | passes before and after | existing |
| T-R7 | existing `launch_inputs` test ignoring `--flag`: a lone `--autostart` classifies as no input | compatibility guard | passes before and after | existing |
| T-V1 | handshake: flush, settle, target; immediate confirm when covered, stopped or no loop; one `requestSaveNow` when not covered; pass in flight (first commit misses, second covers, confirm only after the second); stop during the wait confirms through `onSavingStopped`; a commit after a stop-confirm sends nothing (`done`); a covering commit delivered in the microtask right after `requestSaveNow` still confirms (steps 3.3-3.6 in one synchronous turn, E6); exactly once | guard | n/a | injected counts; fake `afterNextSaveCommit` that fires once and forgets (globalApi.svelte.ts:972-988) |
| T-V2 | page-ready is invoked only after the `listen` promise resolves (the test resolves it late), after `saveDb()`, and only under `isTauriDesktop` | guard | n/a | deferred listen mock |
| T-V3 | navigateFromTray writes, blockers, invalid target | guard | n/a | real stores |
| T-V4 | home list equals Home's offered modes | guard | n/a | real functions |
| T-V5 | section gating, note, localeParity | guard + compatibility guard | n/a | mocked invoke |
| P0 | pre-fix: edit, then WM_CLOSE to the app's own main HWND within 200 ms, relaunch, check; 10 reps | diagnostic; DESIGNED, NOT DEMONSTRATED; needs the maintainer's OK for that window message, else NOT RUN | bc637622b desktop build, sandbox profile | synthetic |

**PC rows.** Desktop build, sandbox profile, synthetic data, WebView2 CDP only. Post-fix rows drive the handlers through `#[cfg(feature = "measure")] measure_desktop_shell(action)`; native clicks are NOT RUN unless the maintainer runs them.

- **P1** (A1, A2, A7).
- **P2** (A3).
- **P3** (A4, A5b): 10 reps each through tray Quit and exit-mode close. Record latency, linger time, `visibilityState`, and whether a commit was still running when the bound expired (N9). One rep closes a second time during Quitting.
- **P3b** (A3b): during Quitting, spawn a second instance with a synthetic `.risum` path. No `risu-launch-inputs` event arrives, and the process exits.
- **P4** (A5).
- **P5** (A6).
- **P6** (A8).
- **P7** (S3, A11): Run value, expected under HKCU (E7).
  - Record the prior state of both the HKCU and the HKLM Run keys, and stop if either already has a value of that name.
  - Enable, then read back both roots: the value is under HKCU and not under HKLM.
  - Start the Run command line by spawning it directly (not OS input). Check: A exits, B's command line (own PID) has no `--autostart`, B's environment has no token, hidden with tray on and visible with it off, any frame flash.
  - From B, run a restore reload: the child is visible.
  - Record the Q-S3a behaviour if a synthetic update feed is available, else NOT RUN.
  - Disable, then read back the removal from both roots.
- **P8**: hidden cold boot; a reload drops and restores the menu items.
- **P9** (A9, A10): toggle the tray off and on twice, then click one item: exactly one navigate event (N7).
- **P10**: Linux/macOS NOT RUN (no hardware). The macOS trampoline, the `open` reasoning, the macOS process-group survival and the Linux systemd cgroup question (E2, UNVERIFIED) are plan text only, and go to the macOS/Linux verification follow-up.

## Mutants to kill

| mutant | breaks | test that must fail |
|---|---|---|
| M1 Hide with tray absent | Inv 2 | T-R1 |
| M2 / M2b Hide or Allow while quitting | Inv 3 | T-R1 |
| M3 exit-mode close not Quit | MC-13302 | T-R1 |
| M4 prevent on None | Inv 3 | T-R1b |
| M5 Quit exits at once although ready | Inv 4 | T-R3 |
| M6 watchdog removed | A5 | T-R3 |
| M7 reveal or navigate while quitting | Inv 7 | T-R3 |
| M7b confirm outside quitting | Inv 4 | T-R3 |
| M7c page-load start keeps ready | Inv 7 | T-R3, T-R5 |
| M7d single-instance callback queues inputs while quitting | Inv 7 (N2) | T-R3 |
| M8 target before flush, `>` instead of `>=` | Inv 4 | T-V1 |
| M8b confirm at first commit | Inv 4 | T-V1 |
| M8c no re-arm | Inv 4 | T-V1 |
| M8d no settle | Inv 4 | T-V1 |
| M8e `check` ignores `done` (second confirm after a stop) | Inv 4 (N6) | T-V1 |
| M8f an await between `requestSaveNow` and registering `check` | Inv 4 (E6) | T-V1 |
| M9 / M9b stop ignored, or checked only at start | Inv 4 | T-V1 |
| M9c page-ready not awaiting `listen` | Inv 4 (N5) | T-V2 |
| M10 invalid prefs read as Tray | Inv 1 | T-R2 |
| M11 read rewrites | Inv 8 | T-R2 |
| M11b non-dot file name, default temp name, or deny entries removed | Inv 8 (N4) | T-R2, T-R2b |
| M12 trampoline child keeps `--autostart` | Inv 5 (N1) | T-R4 |
| M12b token not removed | Inv 5 | T-R4b |
| M12c flag alone yields LoginStart (no trampoline) | Inv 5 | T-R4 |
| M12d `ChildSpec` without the token, without `detach`, or with argv[0] in `args` | Inv 5 (E2, E3) | T-R4 |
| M13 hidden_start without a tray, or with pref Exit | Inv 5 | T-R4 |
| M14 navigation items before ready | A9 | T-R5 |
| M15 unknown home id | Inv 7 | T-R5 |
| M16 navigation through a blocker | Inv 7 | T-V3 |
| M17 Home navigation incomplete | A9 | T-V3 |
| M18 hidden or unavailable mode listed | A10 | T-V4 |
| M19 section ungated, or no note | A7, A12 | T-V5 |

Not unit-killable, checked at Gate 2 and at runtime:
- main-thread tray build (F5; Linux NOT RUN);
- menu handler registered once (N7; P9);
- run-handler wiring (P1, P3, P5);
- the spawn wrapper applying the `ChildSpec` as given, for example spawning B without the token or without the process group (E3; P7 on Windows, macOS/Linux NOT RUN);
- no exit permission added to the capability files (E5; Gate 2 diff check of desktop.json and migrated.json).

## Risks and trade-offs

- **Hidden WebView.** It may stay `visible` or be throttled. The one-shot `requestSaveNow` removes the debounce-timer dependency. P6 measures.
- **Memory while resident.** P6 measures.
- **Quit bound.**
  - Lingering and an ignored relaunch are accepted (MC-13302).
  - A slow commit cut at the bound is accepted and recorded by P3.
  - A gate-aware deferral is a follow-up only if P3 shows tails.
- **Navigation blockers.** The location survey covers native dialogs and the park and module questions.
- **Trampoline.**
  - An extra process at login.
  - A spawn failure fails safe to visible. A later restart or Windows update relaunch from that A may start hidden (E1; stated limit).
  - On a login while an instance runs, that instance reveals.
  - Antivirus or launch-policy tools may notice a self-spawn; if so, it is seen in P7.
  - macOS: B survives A only through its own process group (launchd kills the job's group otherwise; E2).
  - Linux: under systemd-run XDG autostart, B may be killed with A's unit, so launch at login would start nothing (E2, UNVERIFIED; no data at risk). The unix `exec` option would remove this; S3 Gate 1 decides.
- **Windows enable mode (E7).** tauri-plugin-autostart 2.7.0 sets no Windows mode (autostart lib.rs:219-273), so auto-launch's default `Dynamic` tries LOCAL_MACHINE first and falls back to the current user (auto-launch lib.rs:338-349; windows.rs:49-50). The plugin's Builder has no setter for it. An elevated run would write the all-users Run key. Known limitation: the app is not expected to run elevated. P7 reads back both roots.
- **Linux.** Panic contained; possibly no status-notifier host; packaging check.
- **macOS.** Cmd+Q may bypass ExitRequested. UNVERIFIED and equal to today's behaviour.
- **Third-party WM_CLOSE.** Hide, or the handshake; repeats are Ignore.
- **Serialization with C2 (#2239).**
  - Shared files: lib.rs, bootstrap.ts, possibly quick_chat_shortcut.rs, HotkeySettings.svelte, tauri.conf.json (S3 fallback only).
  - S1 starts after C2 merges or rebases.
  - The tray keeps the plain reveal if C2 changes it.
  - S3's `run()`-top trampoline also touches lib.rs's argv handling next to `argv_gate`, and must keep the restart_marker.rs source-scan test passing (T-R6).

## Rewrite alternative

Not required. The shared coverage-wait primitive is not adopted in S1; Gate 1 round 2 ACCEPTED that rebuttal. The round 3 Simpler path (unix `exec`) is a bounded S3 implementation option, recorded under Trampoline costs and limits, not a rewrite.

## Dependency review

| candidate | version / licence / maintainer | lock additions | npm / capability |
|---|---|---|---|
| tauri feature `tray-icon` (S1) | tauri 2.12.7, Apache-2.0/MIT, Tauri org | none expected (tray-icon 0.25.1, muda 0.20.0, libappindicator 0.9.0 locked) | none |
| tauri-plugin-autostart ~2.7.0 (S3, MC-13304) | 2.7.0, Apache-2.0 OR MIT, Tauri org; MSRV 1.90 | expected new: plugin, auto-launch 0.6.1, dirs 6.x, smappservice-rs 0.1.3 + objc2-service-management; reused: windows-registry 0.6.1, os_info 3.15.0, thiserror 2, dirs-sys 0.5.0. S3 lists the exact diff | Rust route; no npm, no `autostart:*` |

## Premises

| premise | status |
|---|---|
| close/exit runtime semantics (try_recv, None on destroy, restart unpreventable) | REOPENED r0; Gate 1 r1 and r2 CONFIRMED |
| tauri restart reuses argv; macOS restart goes through `/usr/bin/open -n … --args` | REOPENED (process.rs:74-150) |
| `open -n` does not pass the caller's environment | UNVERIFIED (no Mac); used only as a reason the marker alternative loses; the trampoline does not rely on it |
| Windows updater forwards argv and exits via process::exit | REOPENED (updater src/lib.rs:94-97; updater.rs:1050-1103) |
| `Env` is managed once from `Env::default()`, no setter | REOPENED (app.rs:2569-2570) |
| `current_binary` returns the AppImage path on Linux | REOPENED (process.rs:48-56) |
| `relaunched` is an environment marker removed at start | REOPENED (lib.rs:906-921) |
| tray menu handler appended per build | Gate 1 r2 (tray/mod.rs:434-441), ACCEPTED |
| durable_write temp name; parent created | Gate 1 r2 (durable_write.rs:295-297, 431-439), ACCEPTED |
| single-instance callback queues inputs before reveal | REOPENED (lib.rs:937-943) |
| update offer holds boot | Gate 1 r2 (update.ts:298-300), ACCEPTED |
| coverage, re-arm, saveDb order | REOPENED r1; Gate 1 r2 CONFIRMED |
| store2 commit crash-safe | INHERITED |
| WebView2 visibility on hide | UNVERIFIED (P3/P6/P8) |
| launchd kills a LaunchAgent job's process group when its main process exits (no `AbandonProcessGroup` in the plist) | Gate 1 r3 (auto-launch macos.rs:289-310 for the plist; the launchd default is reviewer reasoning, not source) |
| systemd xdg-autostart units and B's survival | UNVERIFIED (Gate 1 r3, E2) |
| autostart 2.7.0 leaves the Windows mode at `Dynamic` (HKLM first) | Gate 1 r3 (autostart lib.rs:219-273; auto-launch lib.rs:338-349, windows.rs:49-50) |

## Gate 1 round 1 dispositions

| finding | disposition | where |
|---|---|---|
| F1 | ADDRESSED; Gate 1 r2 RESOLVED | State model, handshake step 2, Inv 3/4/7 |
| F2 | ADDRESSED; Gate 1 r2 RESOLVED | Handshake 3-4 |
| F3 | ADDRESSED; Gate 1 r2 RESOLVED | Inv 8, desktop.json |
| F4 | ADDRESSED in r1, NOT RESOLVED per r2 (N1); superseded by the trampoline | Hidden start |
| F5 | ADDRESSED; Gate 1 r2 RESOLVED | Tray presence |
| E1-E8 | ADDRESSED; Gate 1 r2 RESOLVED | as listed in r1 |

## Gate 1 round 2 dispositions

| finding | disposition | where changed |
|---|---|---|
| N1 update-relaunch marker expires on long downloads | ADDRESSED by mechanism change (second reject: mechanism reconsidered). The marker is dropped. The login trampoline guarantees no running instance carries `--autostart`, and the token is removed at start, so restart, restore and both updater paths relaunch visible without page code or a time window. The alternatives table states why N1 (a) and (b) lose. Gate 1 r3 RESOLVED | Hidden start (S3), Inv 5, A11, T-R4/T-R4b, M12/M12b/M12c, P7, Expected files (no update.ts change) |
| N2 second launch inputs queued while quitting | ADDRESSED: the callback drops inputs and reveal while quitting. Gate 1 r3 RESOLVED | Reveal and second launch, Inv 7, A3b, T-R3, M7d, P3b |
| N3 hidden start parks boot on the update offer | Q-S3a (S3 only), resolved (a) accept (MC-13308); P7 records it. Gate 1 r3 RESOLVED by ruling | Hidden start, Open items |
| N4 temp name and deny shape | ADDRESSED: own `FileOps` temp `.desktop-shell-<hex>.tmp`; four deny entries; T-R2 asserts parent creation. Gate 1 r3 RESOLVED | Inv 8, Expected files, T-R2/T-R2b, M11b |
| N5 await listen | ADDRESSED. Gate 1 r3 RESOLVED | Handshake step 4, T-V2, M9c |
| N6 commit callback cannot be removed | ADDRESSED: `done` flag. Gate 1 r3 RESOLVED | Handshake 3.6-3.7, T-V1, M8e |
| N7 menu handlers accumulate | ADDRESSED: `app.on_menu_event` once in setup. Gate 1 r3 RESOLVED | Tray presence, P9 |
| N8 nudge the loop | ADDRESSED (adopted). Gate 1 r3 RESOLVED | Handshake 3.5, T-V1 |
| N9 slow commit cut by the bound | ADDRESSED: accepted limit stated; P3 records it; deferral only as a follow-up. Gate 1 r3 RESOLVED | Changed contract, P3, Risks |

## Gate 1 round 3 dispositions

All editorial; nothing substantive changed.

| finding | disposition | where changed |
|---|---|---|
| E1 Invariant 5 overclaims after a failed self-spawn | ADDRESSED (qualification option): Invariant 5, the Rule and A11 name the exception; the case is listed under Trampoline costs and limits and Risks. The `LAUNCH_CONSUMED_ENV` + flag → `Normal` variant is recorded as an S3 Gate 1 option, not adopted | Summary, Relaunch paths, Hidden start Rule and limits, Inv 5, A11, Risks |
| E2 unix supervision | ADDRESSED: the macOS process-group reason is stated as required; the Linux systemd cgroup question is recorded as UNVERIFIED in limits, Risks, P10, Premises and the follow-up; unix `exec` recorded as an S3 Gate 1 option | Hidden start (process-group paragraph, limits), Risks, P10, Premises, Follow-up tickets |
| E3 trampoline test seams | ADDRESSED: the pure plan returns `ChildSpec { args, env_token, detach }`; T-R4 asserts argv[0] is excluded, the token and `detach`; M12d added; the wrapper applying the spec is listed as not unit-killable (P7) | Plan table, Stages S3, T-R4, M12d, Not unit-killable |
| E4 desktop gate | ADDRESSED: `login_launch_plan` and its call are `#[cfg(desktop)]` | Hidden start, Stages S3 |
| E5 confirm adds no exit capability | ADDRESSED: sentence restored | Handshake step 2, Inv 4, Expected files (desktop.json), Not unit-killable |
| E6 synchronous 3.3-3.6 | ADDRESSED: one synchronous turn stated; T-V1 row; M8f added | Handshake step 3, T-V1, M8f |
| E7 Windows enable mode | ADDRESSED: known limitation recorded; P7 reads back HKCU and HKLM and stops if either has the value | Risks, P7, Premises |
| Gate 2 note: restart_marker.rs source-scan test | ADDRESSED as a compatibility guard row | T-R6, Risks (Serialization), For the Orchestrator |

## Open items

**Resolved (maintainer, 2026-12-18):**
- MC-13300: one setting; the icon only with close-to-tray.
- MC-13301: Rust-owned device-local JSON in the app local data dir.
- MC-13302: exit-mode close becomes hide, flush, exit (bounded).
- MC-13303: no confirm for a streaming reply.
- MC-13304: tauri-plugin-autostart ~2.7.0 with the reviewed dependency set.
- MC-13305: login with the tray off shows the window.
- MC-13306: left click opens; Settings, each Home and Quit in the menu (Open on Linux).
- MC-13307: inline note when the tray is unavailable.

**Resolved after Gate 1 round 2 (S3 only; did not block S1/S2):**
- Q-S3a (resolved, MC-13308: (a) accept): a hidden login start with an update pending parks boot behind an invisible update offer until the first reveal; the offer shows at the first reveal.

**Records reading (flagged).** "Each home" means `HOME_MODES` filtered to the shown and available modes. Not reachable: before ready or during a reload (no items); with a blocker open (reveal only).

**For the Orchestrator:**
- a `code-searcher` survey of navigation blockers before S2 Gate 1;
- the maintainer's OK for P0's window message, else P0 NOT RUN;
- S3 Gate 1: decide the two recorded options (unix `exec`; flag + `LAUNCH_CONSUMED_ENV` → `Normal`), and S3 Gate 2 checks the restart_marker.rs source-scan test (T-R6).

**Follow-up tickets:**
- S1, S2 and S3 implementation;
- the Pause item (N4 #2194);
- a Quick Chat item (after C2 #2239);
- macOS/Linux verification, including the macOS trampoline, process-group survival under launchd, the Linux systemd xdg-autostart cgroup question (E2) and the restart environment;
- the Linux appindicator packaging check;
- re-import of a file argv after a Windows update;
- optional: a shared coverage-wait primitive;
- conditional on P3: a gate-aware exit deferral.

**Artifacts:** this file, revised in place; `%TEMP%\tray2259\scratch` (empty working directory for `cargo info`). No repository writes.
