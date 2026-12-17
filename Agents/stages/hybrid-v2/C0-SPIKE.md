# C0 spike: Quick Chat global-shortcut plugin and capability diff (#2161)

Date 2026-12-17. Tier 1, no product behavior. Base: `origin/main` b51df35f1. Refs #2150, MEMQC-SIZING section 7.6. Windows 11, rustc 1.98.1, cargo 1.98.1. Synthetic only.

Evidence labels: READ (source or file read), RAN (executed here, output quoted), NOT RUN (needs what this session does not have).

## 1. Result in one paragraph

`tauri-plugin-global-shortcut` 2.4.1 resolves against the repo's tauri 2.12.7 with an additive `Cargo.lock` change, and `cargo check --lib` of the repo with a throwaway registration command passes. Registered from a Rust command, the plugin needs **no capability change at all**: the plugin's own JS commands stay denied to the page (RAN), and window setters called from Rust are not ACL-gated. A second process registering the same key gets a clear `HotKey already registered` error (RAN, two processes), so conflict reporting is real, and `Ctrl+Alt+Space` is already held by another program on this machine (RAN). `set_focus` alone does not restore a minimized window; `unminimize + show + set_focus` does (RAN). A programmatic `set_size` to 420x180 took effect despite the configured `minHeight` 500 (RAN). Real hotkey press, user-drag minimum, IME and DPI rows are NOT RUN.

## 2. Plugin and lock fit (RAN, READ)

- READ `src-tauri/Cargo.lock`: tauri 2.12.7 (`~2.12.1` in `Cargo.toml`). `package.json` has no global-shortcut package.
- RAN `cargo info`: stable `tauri-plugin-global-shortcut` is 2.4.1 (rust-version 1.90, tauri `2.12` with `default-features = false`, tauri-plugin build dep `2.7.1`). 3.0.0-alpha.3 is the only newer release and is an alpha: not used. The npm package `@tauri-apps/plugin-global-shortcut` lists 2.x through 2.4.x; it is needed only for a JS registration route (section 4).
- Added `tauri-plugin-global-shortcut = "~2.4.1"` under the existing `cfg(not(any(android, ios)))` dependency table in `src-tauri/Cargo.toml` (next to updater), following the file's tilde convention.
- `Cargo.lock` delta is purely additive, 79 lines: new crates `global-hotkey 0.8.0`, `keyboard-types 0.7.0`, `tauri-plugin-global-shortcut 2.4.1`, `windows-sys 0.59.0` (second version), `x11rb 0.13.2`, `x11rb-protocol 0.13.2`, `xkeysym 0.2.1`. One existing line changes only to disambiguate (`keyboard-types` becomes `keyboard-types 0.8.3` in muda's entry, because a second `keyboard-types` version now exists). No existing crate version moved.
- RAN `cargo check --lib` in `src-tauri` with the spike module registered: exit 0, 1 pre-existing dead-code warning (`app_fs::sweep_write_temps`), none from the spike.
- NOT RUN: a Linux or macOS build (global-hotkey pulls `x11rb` and `xkeysym` on Linux; the plugin's README-level Wayland limit is irrelevant to the Windows-validated first release), and an Android build. The Android exclusion is by the Cargo target table plus `#[cfg(desktop)]`; the spike's `mod qc_spike;` and its four `generate_handler!` entries were not cfg-gated, so a product stage must gate it.

## 3. Spike code (kept as a patch, not in the tree)

`Agents/stages/hybrid-v2/C0-spike.patch` (applies cleanly with `git apply`; RAN `git apply --check`) holds the `Cargo.toml`, `Cargo.lock`, `lib.rs` (6 inserted lines: `mod`, `.plugin(tauri_plugin_global_shortcut::Builder::new().build())` inside the `#[cfg(desktop)]` block, four handler entries) and a new `src/qc_spike.rs` with four throwaway commands:

- `qc_spike_register(accel)`: `on_shortcut` first, then unregisters the previous accelerator, so a conflict keeps the old registration. The handler only runs `unminimize`, `show`, `set_focus` on `main`; it carries no payload.
- `qc_spike_unregister`, `qc_spike_reveal_probe` (minimize, then focus variants), `qc_spike_size_probe` (runtime sizes).

Nothing from the patch is in the committed tree, so no shortcut, setting or UI ships.

## 4. Capability diff

**Rust-command route (recommended by MEMQC-SIZING 7.2): no change to any file in `src-tauri/capabilities/`.**

Why that holds:

- RAN (scratch Tauri 2.12.7 app, window `main`, only `core:default` granted, page script calling `__TAURI_INTERNALS__.invoke`):

  | Page call | Result |
  |---|---|
  | `plugin:global-shortcut\|is_registered` | not allowed, needs `global-shortcut:allow-is-registered` |
  | `plugin:global-shortcut\|register` | not allowed, needs `global-shortcut:allow-register` |
  | `plugin:window\|set_size` | not allowed, needs `core:window:allow-set-size` |
  | `plugin:window\|is_minimized` | OK (confirms `core:default` carries the read-only getters; settles the RECON "INFERRED" note) |
  | custom command `ping` | OK |

- READ `src-tauri/build.rs` is plain `tauri_build::build()` with no `AppManifest`, and `src-tauri/permissions/` does not exist (either one makes tauri-build emit an app ACL manifest that would gate all ~100 app commands at once), so app commands from `generate_handler!` are open to every local-origin page of `main` regardless of capabilities (a remote-origin document would still be gated) (the `ping` row above). Consequence for the product stage: the Rust command is reachable by any script in the page (CSP is null), so it must be narrow by construction (one accelerator slot, validated accelerator, handler fixed to reveal-only, opt-in setting), not by capability.
- Window calls made from Rust (`unminimize`, `show`, `set_focus`, `set_size`, `set_min_size`, `set_position`) are not subject to the page ACL; the JS-facing `core:window:allow-*` permissions are needed only if the page does them.

**JS route (not recommended), exact identifiers if the maintainer wants it** (READ `permissions/autogenerated/reference.md` of the plugin and tauri 2.12.7 window reference). `default` of the plugin is empty by design.

```json
{
  "identifier": "quickchat-capability",
  "local": true,
  "windows": ["main"],
  "platforms": ["macOS", "windows", "linux"],
  "permissions": [
    "global-shortcut:allow-register",
    "global-shortcut:allow-unregister",
    "global-shortcut:allow-is-registered"
  ]
}
```

(`allow-register-all`, `allow-unregister-all` exist and are not needed.) A page that holds `allow-register` can claim any system-wide key and attach a page-defined handler, which is why the Rust route is safer. Window-state work from the page would add some of `core:window:allow-set-size`, `allow-set-min-size`, `allow-set-position`, `allow-unminimize`, `allow-show`, `allow-set-focus` (all READ as existing identifiers); doing it in Rust avoids all of them. Existing `migrated.json` already grants only `allow-maximize` and `allow-set-fullscreen`.

## 5. Findings (RAN unless stated)

Method: a scratch crate outside the tree (`%TEMP%\qc02161-scratch`, tauri `=2.12.7`, plugin `=2.4.1`, window `main` 1024x768, `minWidth` 300, `minHeight` 500, scale 1.0) calling the same `qc_spike.rs` functions from a thread 3 s after launch. Raw results were kept in `%TEMP%\qc02161-out`.

1. **Register and conflict.** Process A registered `Ctrl+Alt+Shift+F9` (Ok). Process B, same key: `Err("register failed: HotKey already registered: HotKey { mods: Modifiers(ALT | CONTROL | SHIFT), key: F9, ... }")`. B then registered `Ctrl+Alt+Shift+F10` Ok. The register-new-then-drop-old order is therefore implementable; keeping the old registration on conflict follows from the error arriving before the swap (the drop-old branch of `qc_spike_register` did not run in any recorded run, because F10 was registered while no earlier key was held; a conflict against a live old registration (F10, then `Ctrl+Alt+Space`) did return the error before any swap, but nobody checked afterwards that F10 was still registered).
2. **`Ctrl+Alt+Space` is taken here.** The same call returned `HotKey already registered` while no test process held that key (process A held only F9). Another program on this machine holds it (not identified; do not assume which). This supports the sizing's opt-in-default-off and mandatory conflict-report decision (MEMQC decision 7); `Ctrl+Alt+Space` is a poor default.
3. **`is_registered` only reports this app's own registrations** (READ plugin source: "if registered by another application, it will still return false"). Conflict detection must use the `register` error, not a pre-check.
4. **Reveal from minimized.** After `minimize()`: minimized true, visible true. `set_focus()` alone: still minimized, not focused (confirms the single-instance callback at `lib.rs` only calls `set_focus`). `unminimize() + show() + set_focus()`: minimized false, focused true. Caveat: the probe thread ran in a process the shell had just launched; foreground-lock behavior for a window raised from a real global-hotkey press in the background is NOT RUN.
5. **Compact size below `minHeight`.** `set_size(420x180)` right after a 1024x768 start gave `inner_size` 420x180 with the configured 300x500 minimum in place; the same after `set_min_size(300x120)`; after restoring `set_min_size(300x500)` the window stayed 420x180. So at runtime the compact size works and no config change was needed for programmatic sizing. What the 500 minimum does to a later user drag, and whether it clamps on restore, is NOT RUN (needs a real drag). Lowering `tauri.conf.json` `minHeight` is therefore not required to reach the compact size; MEMQC decision 10 can take "runtime only" as the default, with the user-drag row as the open check.

## 6. Rows NOT RUN (need real OS input or hardware)

- C-R1 hotkey press from the background shows and focuses the window (needs a real key press; foreground-lock outcome unknown).
- C-R2 conflict with another app already holding a key keeping the old registration: a conflict against a live old registration (F10) returned the error, but the post-state (old key still registered, still fires on a press) was not observed, and the success-swap drop-old branch never ran.
- C-R3 rebind and disable unregister in a running product (no product).
- C-R6 bounds restore after maximize, minimize and second launch; C-R7 DPI and monitor clamp (no second monitor or DPI change); `Monitor` work-area availability (still UNVERIFIED).
- C-R8 Korean IME composition across hotkey show/hide.
- User-drag behavior against `minHeight` 500 after a compact `set_size`.
- Linux, macOS and Android builds.

## 7. Recommendations for C1 and C2 (inputs, not decisions)

1. Register from Rust, fixed reveal-only handler, one slot, device-local setting, opt-in off; no capability JSON change for the plugin.
2. Reveal with `unminimize + show + set_focus` in one helper and use it in the single-instance callback too (`lib.rs` single-instance callback currently only focuses; also its `expect` on a missing window).
3. Do not pick `Ctrl+Alt+Space` as an out-of-box default; surface the register error text in the settings UI.
4. Keep `minHeight` in config for now; size at runtime and run the drag row in C2.
5. Gate everything with `#[cfg(desktop)]` and `isTauriDesktop`.

## 8. Review

`opus-reviewer` (fresh, round 1) on the capability section and probe claims.

## 9. Review result

Round 1: REJECT, one substantive finding (a claim that the swap path ran) and three editorial ones (the idle-process wording, the lib.rs line count and cfg-gating note, the ACL conditions). All four are fixed in this doc; the capability, identifier and lock-delta checks were confirmed in source by the reviewer. Report: Gate 2 reviewer report round 1 (kept outside the tree). Round 2 is a targeted re-check of the edited lines.
