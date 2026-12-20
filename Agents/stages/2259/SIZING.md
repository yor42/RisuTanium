# #2259 sizing packet: remaining scope (S3 launch at login) and overlaps with scheduled runs, Node always-on and voice

Date: 2026-12-20. Base: origin/main c482f7915 (worktree traysize, branch claude/traysize). Docs only; no application code, no MC rulings made here (block MC-13980..13989 unused).

Sources: issue #2259 and parent #2150; `Agents/stages/tray2259/DESIGN.md` (the 2026-12-18 design, Gate 1 round 3 passed) and its handoff; MC-13205, MC-13300..13308 (design), MC-13391, MC-13440..13442 (S1/S2 built), MC-13541, MC-12894; `Agents/stages/2279`, `2294` handoffs and PC-ROWS; `Agents/stages/2194` and `2344` SIZING/PLAN; `Agents/stages/2347/SIZING.md` (merged #2394); issue #2372 and the local `Agents/Hybrid-Voice-Backlog.md`/`Proposal.md`. Two read-only investigator traces of current source (reports `%TEMP%\traysize\A.md`, `B.md`; evidence labels below are theirs, spot-checked line numbers shift with every merge).

## 1. What this packet is

The ticket text says "design session", but the design exists and two of three stages are merged:

| Stage | Issue | State |
|---|---|---|
| S1 desktop shell core (tray, close decision, Quit/close save handshake, prefs file) | #2279 | merged, closed |
| S2 settings section and tray navigation | #2294 | merged, closed |
| S3 launch at login with hidden start | none filed | **not built; the only remaining scope** |

So this packet re-sizes S3 against current main, records drift in the 2026-12-18 design, and sizes the new overlaps (scheduled runs, Node always-on, voice, Quick Chat). It does not reopen S1/S2 or MC-13300..13308. `Agents/stages/tray2259/DESIGN.md` stays the authority for the trampoline, tests and mutants; this file lists only what changed.

## 2. Mechanism (unchanged, from the design)

- Plugin: `tauri-plugin-autostart` ~2.7.0, Rust route only, `args(["--autostart"])`, no npm package, no capability file (MC-13304). Confirmed absent today from Cargo.toml, Cargo.lock, capabilities, src-tauri/src, TS and `en.ts`.
- Login trampoline: a process started with `--autostart` respawns itself without the flag plus a one-shot env token and exits; the child strips the token at once, so no later relaunch (tauri restart, restore reload via `restoreReload.ts`, updater install) comes back hidden. `login_launch_plan` is pure and `#[cfg(desktop)]`, placed before `argv_gate` in `run()`.
- Hidden start only with close-to-tray on and a tray present (MC-13305); otherwise the window shows. An update offer pending at a hidden start waits for the first reveal (MC-13308, accepted).
- A new settings checkbox beside "Close to tray" in `DesktopShellSection.svelte`, 2 keys by 8 locales.

## 3. Drift found against the design (current source)

| # | Drift | Consequence for S3 |
|---|---|---|
| D1 | `setup()` builds the tray with wait=false (`dispatch_tray`, `desktop_shell.rs` ~746-768); `tray_present` is set only inside the queued main-thread closure, after setup returns. | The design's `hidden_start(login_start, pref, tray_present)` "first thing in setup" cannot read it. Options: (a) hide inside the queued closure on build success only (fail-safe visible), (b) hide first and reveal on failure (a flash risk), (c) build with wait. **Recommend (a).** It also means the design's P7 fallback (`"visible": false` in tauri.conf) is unsafe: a failed tray build would leave a hidden window with no icon, so that fallback is dropped. Technical, for S3 Gate 1. |
| D2 | `Cargo.lock` already holds `dirs 7.0.0`; MC-13304's reviewed set names "dirs 6.x". Resolved crate versions of autostart 2.7.0, auto-launch 0.6.1 and smappservice-rs 0.1.3 are unverified here (not in the lock). | A second `dirs` major (6 plus its `dirs-sys`) will be added beside 7. MC-13304's approval covers the reviewed set and says S3 reports any lock difference before merging. Q5 below asks for a go on that exact delta. |
| D3 | The prefs file `.desktop-shell.json` (`PREFS_VERSION = 1`) holds only `closeToTray`; `write_prefs` rewrites it from one argument. | **Recommend no prefs field**: the OS entry (plugin `is_enabled()`) is the source of truth for the toggle, so the persisted format is untouched and MC-350 has nothing to guard. Adding a field would thread through `write_prefs`/`set_prefs` and tests, and an older build would drop it. |
| D4 | `restart_marker.rs` has a source-scan test over the text of `run()` (requires single-instance init < `take_plugin(relaunched)` < first `.setup(`). | Trampoline code and the autostart `.plugin(...)` must sit in a helper module and a registration that do not put the text `.setup(` or a second single-instance init before the real ones; otherwise the test (or its anchors) changes in the same PR. |
| D5 | `src-tauri/Cargo.toml` has CRLF line endings. | Edit preserving CRLF; no formatter. |
| D6 | Design cites for lib.rs are stale (now run() 907, argv gate 908-911, cold_launch 912-923, desktop plugin block 938-975, setup 978-983). | Re-trace at S3 start; do not copy design line numbers. |

Unverified and needed at S3: `maximizeAtBoot` (`compactNative.ts`) does not show/focus the window; autostart/auto-launch/tauri-process/updater crate sources; macOS LaunchAgent and Linux supervision behaviour (no hardware); hidden-boot behaviour (no PC row exists).

## 4. Subsystems and stages

| Stage | Content | Size | Tier / gates |
|---|---|---|---|
| S3-a | Cargo.toml (CRLF)/Cargo.lock: autostart plugin; exact `cargo tree`/lock diff recorded; `login_launch.rs` (pure `login_launch_plan`, `ChildSpec`, thin spawn wrapper, unix process-group or `exec` option); `run()` call site; plugin registration in the desktop block; hide-on-tray-success in the dispatch closure (D1); commands to read/set the OS entry and AppImage path refresh | Rust ~150-190 + tests ~110 | Tier 2 (dependency, OS persistence, process start path). Gate 1 on the delta, Gate 2 `opus-reviewer` (persisted OS entry, start path), mutants from DESIGN.md |
| S3-b | Settings checkbox, `desktopShellNative.ts` wrapper, `en.ts` + 7 locales (translator; `ui-copy`), localeParity | TS/Svelte ~60 + tests ~60 | Tier 1 |

One PR may carry both; splitting is optional and helps only if Gate 1 on S3-a stalls. Serialize with any session that edits `src-tauri/src/lib.rs`, `Cargo.toml/lock` or `desktop_shell.rs` (see section 7).

## 5. Failure scenarios (S3 delta; the design lists the rest)

1. Tray build fails at a login start: window must end visible (D1 option a). Test: pure decision plus a failing-tray effect.
2. Login spawn fails: process runs visible with `--autostart` still in argv; a later restart re-enters the trampoline (design E1 limit, nothing lost).
3. Login while an instance already runs: single-instance hand-off carries no flag, so it reveals (fails safe).
4. Hidden boot with an update offer pending (MC-13308) or before `page_ready`: Quit exits at once (quit machine ExitNow, verified in source); no edits exist before boot.
5. Hidden boot skips `scheduleAfterFirstFrame`; the reconcile gate (`bootstrap.ts` ~994) needs `visible`. Whether a tray-hidden WebView2 reports `hidden` is UNVERIFIED (PC-ROWS were CDP-attached and read `visible`), so scheduled runs and reminders while hidden are unproven either way (section 6).
6. Toggle on, then the app moves (AppImage/portable path): the plugin entry points at a stale path; refresh at launch (in the design).
7. User turns the toggle off in the OS (Task Manager, Login Items): the page reads `is_enabled()` fresh, never a cached value.

## 6. Overlaps

**Scheduled runs (#2194 N4, #2344, #2304).** A page-JS scheduled runner already exists on desktop (`scheduledRun.ts`, default off behind a device switch, Tauri-only through the state-file port). It runs in the page, with no Rust scheduler, and gates on `document.visibilityState !== 'hidden'`. #2194's sizing premise "a tray-hidden app never fires" is unproven: 2294 P6 saw no throttling over a 23.5 s hidden stream, but the run was CDP-attached and the doc says so. #2259 S3 has no code dependency on #2194/#2344 (MC-13205: not gated). Behavioural coupling: a login-hidden start with the runner switched on depends on the same unproven visibility question. The tray Pause item and a resident-run predicate stay with N4. MC-13541 (unattended run needing approval parks and notifies) is unaffected: stage-1 scheduled runs are tool-free, and nothing parks.

**Node always-on (#2347).** No interaction: the sizing never mentions the tray or autostart, and the runner returns before any port on non-Tauri stores. S3 must add no schedule-state members, claim logic or `storeKind` change.

**Voice (#2372 HV-TTS-06; HV-TTS-08 is not filed, only a local draft).** The merged player (#2392) has no visibility, rAF or focus handling and assumes its caller releases audio on hide. The proposal says playback stops when the window hides to the tray. The real coupling is a reliable "hidden to tray" signal: the page cannot be trusted to see `visibilitychange` (above), so HV-TTS-08 may need Rust to emit a page event from `desktop_shell.rs` (existing pattern: `TRAY_NAVIGATE_EVENT`, `QUIT_REQUESTED_EVENT`). That belongs to HV-TTS-08, not S3. Collisions are file-level only: `lib.rs`, `Cargo.toml/lock`, `desktop_shell.rs`, `bootstrap.ts`, `en.ts` plus 7 locales, and the Shortcuts settings page (the "Window and tray" section lives on `HotkeySettings.svelte`).

**Quick Chat.** The chord and tray reveal both use `reveal_main_window`, so a chord press reveals a tray-hidden window (source-confirmed; runtime on a hidden window unobserved). No tray Quick Chat item exists (MC-13306 did not choose it). Quick Chat dismiss minimizes the window (MC-13111), not hides to tray, so "away" differs between close-to-tray and Quick Chat; this matters to HV-TTS-08's audio-release rules, not to S3. A tray item needs a menu id and `MenuAction`, an emit path in `desktop_shell.rs` and a handler in `trayNavigation.ts` (~60-90 lines plus a key); not in S3.

## 7. Persisted settings (byte-store rule, MC-350)

- Nothing new is persisted by the page: the toggle reads and writes the OS entry through the plugin (recommended, D3). The page's byte store is not touched; there is no `.bin`/`.rtb` change and no store2 format change.
- If a prefs field is chosen instead: keep `version: 1` and unknown-key tolerance, thread `write_prefs`/`set_prefs`, and accept that an older build rewrites without it. Pre-first-release, so MC-350 does not bind yet; a field would still need its own tests.
- A missing or unreadable file reads as defaults and is never rewritten on read (MC-13301), unchanged.

## 8. Tests

From DESIGN.md: pure `login_launch_plan` tests (T-R4/T-R7 and the lone `--autostart` as no launch input), spawn-fail fallback, token removal, `hidden_start` truth table, and the S3 mutants. Added by D1-D4: tray-build-failure leaves the window visible; the `restart_marker` source-scan still passes with the trampoline in a helper; `cargo check --locked` and the lock diff recorded against MC-13304; a localeParity run for the 2 new keys; component test that the toggle reflects `is_enabled()` and shows a failure line.

## 9. Device and desktop checks

PC Tauri profile is synthetic-only (sandbox profile; CDP rows only). Rows: P7 (hidden login start, plus window state after `--autostart` and a failed tray), an unattached P6 repeat. The **no-CDP observation** is the one row that decides section 5.5: run a stream and a timer with no CDP attached while hidden, with the page logging timestamps and `visibilityState` to a store2-safe scratch file; it can be done once, ahead of or inside S3. Real OS login entries (Run key, LaunchAgent, XDG) cannot be exercised on the sandbox profile without enrolling the maintainer's login; test the plugin through the pure plan and a disposable key only, and leave macOS/Linux NOT RUN (no hardware). Android and the Note 9s are not involved.

## 10. Risks and CI

- Docs-only PR (this file). CI skips `Agents/**`; no CI-covered file imports `Agents/stages/2259`, and this PR touches no application code.
- S3 itself is CI-covered (Rust/TS).

## 11. Product questions for lane A (recommendations; none is decided here)

1. **Gate the hidden start on a no-CDP observation?** Recommend yes: make the unattached P6/P7 row part of S3 before the hidden login start ships, since scheduled runs, reminders and the save loop depend on hidden-page behaviour that is unproven.
2. **Tray Quick Chat item:** add in S3, or as a separate small follow-up after voice (#2372)? Recommend the separate follow-up, so S3 stays a dependency-and-start-path ticket.
3. **"Window hidden" event for voice:** should Rust emit it from `desktop_shell.rs` (for HV-TTS-08's close-to-tray audio release) rather than relying on `visibilitychange`? Recommend yes, owned by HV-TTS-08, not S3.
4. **Tray "Pause" item and a resident-run predicate:** leave with N4 (#2194), not here. Recommend defer.
5. **Dependency delta (D2):** go for adding a second `dirs` major (6 beside the locked 7.0.0) with the plugin's other transitive crates, subject to the exact lock diff S3 reports. Recommend go, since MC-13304 already approved the reviewed set; alternatively ask whether the maintainer prefers a plugin version that matches `dirs 7`.

Technical, not product (S3 Gate 1): D1 hide mechanism (recommend hide on tray-build success), D3 no prefs field, the unix `exec` versus spawn option.
