# #2294 stage handoff: N3-S2 desktop tray settings and tray navigation

Date: 2026-12-19. Session: s2tray. Branch `claude/s2tray`; the PR closes #2294 only (#2259 stays open for S3).

## Completed

- Rust (`src-tauri/src/desktop_shell.rs`, one line in `lib.rs`): `MenuSpec`, pure `menu_model` (Open on Linux only, Settings, Home as one item or a submenu of the offered modes, separator, Quit), `navigate` (reveal, then emit `desktop-tray-navigate`; swallowed while quitting or for an id the menu does not offer now), `desktop_shell_set_menu` (accepted only from a ready page that is not quitting), `refresh_menu` (main-thread `set_menu`, also after every page load, which clears the navigation items and keeps the localized Quit).
- Page: `src/ts/desktopShell/trayNavigation.ts` (target parse, `trayHomeModes`, `navigateFromTray`, real-store deps), `trayMenu.svelte.ts` (label and mode push effect, reactive to modes and language), `desktopShellNative.ts` (`setTrayMenu`, `registerTrayNavigation`), `bootstrap.ts` (listener, then push, after `registerDesktopQuit` resolved).
- Settings: `DesktopShellSection.svelte` mounted on the Shortcuts page under the Quick Chat desktop gate; 7 keys x 8 locales (the translator role wrote the seven non-English tables); `settings-desktop-shell` in `areaParts.ts`.
- Rulings: MC-13440..13442 in `Agents/mc/s2tray.md`.

## Gates and tests

- Tier 1. Gate 2: fresh Sonnet adversarial reviewer, no substantive findings (report: `%TEMP%\s2tray\gate2-r1.md`). F1 (no test for language reactivity) fixed with a test and a killed mutant; F3 (Home also resets the emotion store, as the sidebar's Home button does) fixed; F2 left as a known limitation. The change reads the quit flag only and touches neither the quit handshake nor prefs persistence, so no `opus-reviewer`.
- Rust: `cargo test --locked --lib desktop_shell` 26 pass; `cargo check --locked` desktop clean (one existing warning in `app_fs.rs`). The Android target check could not run in this shell (no NDK clang); S1 ran it, and S2 adds no desktop-only type outside `imp` or the module's `allow(dead_code)`.
- TS: desktopShell, settings, lang, themePack, settingsRoles and census suites pass; `pnpm check` 0 errors. `src/styles/tests/packBase.svelte.test.ts` fails in the worktree because `@tailwindcss/oxide` is not resolvable through the node_modules junction (environment, not the change).
- PC rows: `Agents/stages/2294/PC-ROWS.md` (commit 0aa4bedc3, sandbox profile, CDP only). S2a PASS on observation; P6 hide and quit observed; tray-unavailable note and S2b (native tray menu) NOT RUN.

## Known limitations and leftovers

- F2: the Utility availability read in the push effect is not reactive; a page-mode change after ready would not re-push the Utility item. The page re-checks every target on click, so the worst case is a stale item. Boot sets the mode before ready.
- Native tray clicks, submenu rendering and the Linux in-place update are NOT RUN (no OS input, no Linux/macOS hardware). The unit tests prove the model and the handlers, not the native menu.
- `document.visibilityState` reads `visible` over CDP while hidden; throttling of a truly hidden page is not separable from the CDP attachment (P6, S1 PC-ROWS).
- `areaParts.ts` lists `settings-desktop-shell` out of alphabetical order (cosmetic).
- The sandbox profile keeps two synthetic messages in "Synthetic 48"; the streaming and tray settings were restored.

## Next stage

S3 (launch at login, Tier 2) from merged main after the maintainer approves. Read DESIGN.md and this file, not this session's transcript.
