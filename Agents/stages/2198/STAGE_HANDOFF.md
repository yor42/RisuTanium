# #2198 C1 Quick Chat global shortcut: stage handoff

Date 2026-12-18. Campaign Hybrid Assistant v2 (#2150), stage C1. Branch `claude/c1`, one code commit rebased on origin/main e4a538afa (after D1-1a #2209). Next stage: C2 compact presentation.

## What shipped

- Rust `src-tauri/src/quick_chat_shortcut.rs`: one process-wide slot; accelerator validation (Ctrl or Alt required; no Super; key allowlist KeyA-Z, Digit0-9, F1-F24, Space, 11 punctuation; one modifier only with F keys; Ctrl+Alt only with F keys, so AltGr text entry is never taken; Alt+F4 and Ctrl+F4 refused; 64-byte bound); register-new-then-drop-old (a conflict keeps the old chord; same chord is a no-op); fixed reveal-only handler (unminimize, show, set_focus) with no payload or page callback; non-fatal plugin install; Exit release uses try_lock and try_state; commands return `unavailable` off desktop. Commands: `quick_chat_shortcut_set`, `_clear`, `_status`, `_check`.
- `lib.rs`: mod line, single-instance callback uses `reveal_main_window` (no `expect` panic, restores a minimized window), plugin install in setup, four handler entries, Exit release.
- `Cargo.toml` `tauri-plugin-global-shortcut = "~2.4.1"` in the non-mobile target table; `Cargo.lock` delta identical to the C0 spike's additive hunks (7 crates). No capability, `tauri.conf.json` or `package.json` change.
- TS `src/ts/quickChat/`: localStorage prefs `risutanium.quickChat.shortcut` (not in the `.rtb` ui-prefs allowlist), native wrappers, FIFO controller (persist after success; refused chord named in the error), chord capture by `KeyboardEvent.code`. Boot apply after `loadedStore.set(true)`, desktop only.
- UI: `QuickChatShortcutSection.svelte` on the Hotkey settings page (desktop only); 16 `quickChatShortcut*` keys in en.ts and 7 locales; `settings-quickchat-shortcut` in `SETTINGS_PARTS`.

## Decisions

MC-12850..12856 in `Agents/mc/c1.md`: Rust route; Ctrl+Shift+Space default chord; off by default, pre-filled; press only reveals; `minHeight` change belongs to C2; boot register failure stays on and shows "Not active" inline; no in-app overlap check (help line); OS-input rows asked right before they run.

## Gates

- Gate 1: designer (Opus) plan; opus-reviewer round 1 REJECT (handler cfg placement broke `nativeReplyCommands.test.ts`; Ctrl+Alt chords capture AltGr; test gaps), round 2 EDITORIAL.
- Gate 2: opus-reviewer round 1 REJECT (theme-pack census missing the new part; refused-rebind message named the stored chord), round 2 APPROVE.

## Tests and evidence (this PC, Windows 11, WebView2)

- `cargo test --lib --locked quick_chat_shortcut` 12 pass; `cargo check --lib --locked --offline`; Android `cargo tree -i tauri-plugin-global-shortcut` no match. Rust mutants killed except the install unwrap and the Exit slot release (code review only, as planned).
- Vitest: new quickChat, section and HotkeySettings tests, tauriCapabilities guard, themePack census, src/lang parity; 12/12 TS mutants killed (before the Gate 2 fixes; the F2 row was proven red before green). `pnpm check` 0 errors. A full local sweep showed one store-import stream/whole comparison failing under load; it passes on rerun (22 files, 575 tests) and is not touched by this change.
- PC rows on a release build (`cargo build --release --features custom-protocol`, synthetic profile, CDP plus user32 RegisterHotKey probes): PC2 fresh state off and unregistered; PC3 refusals and register (probe 1409); PC4 conflict keeps the old chord; PC5 rebind releases the old chord, clear releases; PC6 reload converges to stored prefs; PC7 exit releases. With the maintainer's yes: PC8 second launch restores and focuses a minimized window (same URL and bounds); PC9 a real SendInput Ctrl+Alt+Shift+F9 from minimized restores and focuses the window.

## Not run

Korean IME across a reveal; DPI or monitor change; the Studio Ctrl+Shift+Space being swallowed while on (accepted by MC-12851); Linux (X11, Wayland) and macOS builds; an Android compile (excluded by target table and cfg; CI's `cargo fetch --locked` covers the lock).

## For C2

- Drop `minHeight` (MC-12853) with the compact layout and run the user-drag row.
- The handler is reveal-only; C2 decides how the press switches to the compact view (an event from Rust or a page-side focus hook) without giving the page a payload channel.
- `bootstrap.ts` maximizes every desktop boot; bounds restore must run after it.
