# #2279 stage handoff: N3-S1 desktop shell core

Date: 2026-12-18. Session: s1shell. Branch `claude/s1shell`; PR closes #2279 only (#2259 stays open for S2 and S3).

## Completed

- S1 as defined in `Agents/stages/tray2259/DESIGN.md`: the `tray-icon` Cargo feature (Cargo.lock unchanged); the new `src-tauri/src/desktop_shell.rs` module (close decision, quit state machine with a 10 s watchdog, page-load reset, single-instance and Quick Chat chord guards while quitting, Reopen reveal on macOS, main-thread `catch_unwind` tray build held by id, menu handler registered once, Rust-owned `.desktop-shell.json` prefs file with its own temp name); lib.rs wiring; four `.desktop-shell*` deny entries in `capabilities/desktop.json` and no exit permission; the page quit handshake (`src/ts/desktopShell/quitHandshake.ts`), native wrappers and boot registration (`desktopShellNative.ts`, `bootstrap.ts`), and `hasLiveSaveLoop` in `globalApi.svelte.ts`.
- Rulings: MC-13390 (P0 skipped) superseded by MC-13392 (P0 run); MC-13391 (page core tray commands recorded as a limitation). File: `Agents/mc/s1shell.md`.

## Decisions (orchestrator deltas the design did not settle)

D1 boot registration after the saveDb()/read-only branch (moved by C2), `await listen` then `desktop_shell_page_ready`, non-blocking; D2 bound 10 s; D3 S1 menu = Quit (+ Open on Linux), English Rust labels; D4 commands `desktop_shell_get_prefs`, `desktop_shell_set_prefs`, `desktop_shell_page_ready`, `desktop_quit_confirm`, registered on every target with stubs off desktop; D5 measure-only `measure_desktop_shell`; D6 prefs JSON `{"version":1,"closeToTray":bool}`. The Quick Chat chord is swallowed while quitting.

## Gates and tests

- Gate 1: the design's Gate 1 (three rounds) covers S1; the deltas above were reviewed at Gate 2.
- Gate 2 (opus-reviewer; contracts durability-commit-order and persisted-read-write): round 1 REJECT (F1 prefs file name not pinned by any test, mutant survived; F2-F5 editorial), round 2 PASS (F1 mutant and a second rename both killed; Android check exit 0 with no desktop_shell warnings).
- Rust: `cargo test --locked --lib` desktop_shell 20, quick_chat 28, restart_marker 12, launch_inputs 12, all pass; `cargo check --locked` desktop, `--features measure` and aarch64-linux-android clean.
- TS: vitest `src/ts/desktopShell` + `src/ts/tauriCapabilities.test.ts` 51 pass; `pnpm check` 0 errors.
- Mutants (implementer runs; Gate 2 independently re-ran the prefs-name, `done` and target-before-flush mutants): Rust M1-M7d, M10, M11, M11b killed; TS M8, M8b-d, M8f, M9, M9b, M9c killed. M8e is guarded only by the pair of `done` checks (each single mutant is equivalent; the double mutant is killed, Gate 2 F4a). M4 is a compile-time kill.
- PC rows (`PC-ROWS.md`, exe built from 3d3582d9d with `measure`): P1, P2, P3 (20/20 confirm, no watchdog, every edit survived), P3b, P4 (watchdog exit at 10.02 s), P5, P8 PASS; P6 NOT RUN (the profile's preset has streaming off). `document.visibilityState` stayed `visible` while hidden.
- P0 (`P0.md`, pre-fix 1a57450cc): WM_CLOSE 7-27 ms after an edit, 0/10 edits survived; delayed-close control 3/3.

## Known limitations and leftovers

- Page core tray commands reachable through `core:default` (MC-13391).
- No unit test drives `is_quitting` or the chord / single-instance wiring (Gate 2 F5); covered by the pure `on_second_launch` and P3b.
- P6 streaming-while-hidden NOT RUN; to be measured when S2 makes tray mode reachable from the UI.
- macOS/Linux NOT RUN (no hardware), as the design states.
- The PC run created `.desktop-shell.json` in the synthetic sandbox profile (final content closeToTray false).

## Next stage

S2 (settings section, tray navigation, localized tray labels; Tier 1) from merged main after the maintainer approves; then S3 (launch at login; Tier 2). Read DESIGN.md and this file, not this session's transcript.
