STATUS: PLAN READY

# #2578 S3 desktop launch at login: Gate 1 delta plan (revision 2)

Base origin/main ff732c2ff, branch `claude/tray3`, designer pass 2, 2026-12-22, after Gate 1 r1 [REJECT]. Delta on `Agents/stages/tray2259/DESIGN.md` (S3, A11, T-R4..T-R7, M12-M13, P7). Written to `%TEMP%\tray3-designer-2\PLAN.md` (not over the rev-1 file); the Orchestrator copies it to `Agents/stages/2578/PLAN.md`.

## Summary

- Direct auto-launch 0.6.1, `CurrentUser`/LaunchAgent/XDG (MC-14720/14721). No plugin, capability, prefs, db, .bin or .rtb change.
- New `login_launch.rs`: plan, `hidden_start`, start seam, entry builder, get/set trait, two commands. No per-launch refresh (F1); a moved app is a stated limit.
- `const HIDDEN_START_ENABLED: bool = false;` gates only `hidden_start`; the trampoline ships live, login starts stay visible until the flip (const + T-L7 only).
- Hide in `dispatch_tray`'s main-thread closure after a successful build (D1), take-once login flag.
- Unix exec(current_exe), Windows spawn; failed launch = visible Normal. One en key. No probe (H1 OWED). No maintainer decision.

## Requirements and scope

In: A11, SIZING 5.1/5.2/5.3/5.7, D1-D5, MC-14720..14722. Out: MC-14723 (#2194), MC-14724 (#2579), MC-14725 (#2580), Q-S3a (MC-13308); leftovers L1 moved app (5.6), L2 H1 probe, L3 Linux/macOS uninstall files.

## Approach and stages

Writer A (Rust), then B (TS/Svelte/en.ts), then C (translator).

**A1** `auto-launch = "=0.6.1"` in the existing non-mobile target block (CRLF, no formatter).

**A2 `login_launch.rs`** (all targets; auto-launch under `#[cfg(desktop)]`).
- `LOGIN_FLAG = "--autostart"`, `LOGIN_TOKEN_ENV = "RISU_LOGIN_START"`, exactly `const HIDDEN_START_ENABLED: bool = false;`.
- `login_launch_plan(args, env) -> Plan` (no `enabled`): flag+`LAUNCH_CONSUMED_ENV` -> Normal; flag -> Trampoline (argv[0] and flags dropped, order kept, token set); token -> LoginStart; else Normal.
- `start_with(args, &mut EnvAccess, launch) -> Exit | Continue{login_start}`: removes the token in every branch and again after a failed launch (E5b); never removes `LAUNCH_CONSUMED_ENV`. Failed launch -> `Continue{false}`, a visible Normal start whose flag `classify` ignores.
- `at_start()`: real env + `launch_child`, `exit(0)` on Exit. `launch_child` (thin) uses `current_exe()`: Windows spawn, null stdio, token; unix `exec`, args + token, no stdio redirection (E5a); exec keeps PID and AppImage mount (E5c).
- `hidden_start(login, pref_tray, present, enabled)`: AND; production passes the const.
- `entry_path` (AppImage on Linux only, macOS canonical), `entry_builder(name, path)` (args `[LOGIN_FLAG]`, three modes), name `package_info().name`, one `entry(app)` constructor.
- `trait LoginEntry`; `set` = enable/disable, then fresh `is_enabled`, returns the read-back; op error -> Err, no read.
- Managed `LoginLaunch { login_start: AtomicBool, at_boot: bool, apply: Mutex<()> }`; `take()` = `swap(false)`; `apply` serializes set + read-back.
- `desktop_login_get`/`desktop_login_set(enabled)`, `command(async)`, `LoginView{supported, enabled}`; non-desktop `Ok{false,false}`.

**A3 lib.rs (4 lines).** `at_start()` first in `run()`; `.manage(LoginLaunch::new(..))` in the desktop block; two handler lines. No setup-closure line, no `.setup(`/single-instance text.

**A4 desktop_shell.rs.** Testable `tray_built(state, effects, build, ok, login_start, enabled)`. `setup` calls `take()` once before the pref branch and passes it to `dispatch_tray`; `set_prefs` passes false. (Adapted: setup builds the tray only when the pref is Tray, desktop_shell.rs:670-674, so a first-`tray_built` consumption would survive an Exit-pref boot.) `measure_desktop_shell` gains action `login` -> `{atBoot, tokenPresent, flagInArgs}` (E6b). Flash and `changeFullscreen` on a hidden window go to P7.

**B.** `desktopShellNative.ts` get/set wrappers with `loginOf`. `DesktopShellSection.svelte`: row only when `supported`, under the close-to-tray label; busy-disabled; mismatch -> `desktopShellFailed` line, box at read-back; reject -> failure line and a fresh read (E6a), box at its result or last value if it fails; mount read failure hides the row. Key `desktopShellLaunchAtLogin: "Start automatically when you sign in"`.

**C.** 7 locales, localeParity (MC-058), ui-copy.

## Expected files

`src-tauri/{Cargo.toml, Cargo.lock, src/login_launch.rs (new), src/lib.rs, src/desktop_shell.rs, src/launch_inputs.rs (test row)}`, `src/ts/desktopShell/desktopShellNative.ts`+test, `DesktopShellSection.svelte`+test, `en.ts`+7 locales, `Agents/stages/2578/*`, `Agents/mc/<ticket>.md`. No capability, tauri.conf, NSIS, store, db or probe file.

## Invariants and compatibility

- Per-user entry: enable writes HKCU only (windows.rs:59-61). E1: `disable()` tries HKLM first (windows.rs:104-121); elevated, it also deletes a same-name HKLM value (only another tool could write one; matches the request). Non-elevated, access denied is ignored.
- OS is the source of truth: no cache, read-back on set, fresh get after a rejected set; writes only on a user toggle.
- Gate 2 checklist: the entry name stays `package_info().name`, which the NSIS uninstaller deletes outside update mode (Gate 1 E2).
- Gate false: every login start visible; no running instance carries the flag except a failed-trampoline A. E1 limit: the Windows updater (argv forwarded, no consumed var) and macOS restart/update (`open -n` drops env) can retrampoline; after the flip that start is hidden with the tray on, a tray click reveals, nothing lost.
- MC-175/223/350/774: no persisted app data change; Android compiles stubs.

## Acceptance scenarios

S1 gate false: A exits, B visible without flag or token. S2 scratch flip: hidden with tray on, visible with tray off or failed build (5.1), restart visible (5.2). S3 failed launch: visible. S4 toggle round trip; Task Manager disable reads off (5.3, 5.7). S5 UI: hidden when unsupported; failure line on reject (re-read) and on mismatch.

## Required tests

Seams are new at ff732c2ff; no defect exists pre-change, so no regression reproducer applies. New-rule tests are guards falsified by the mutants. Pre-fix base column: n/a (absent at ff732c2ff) for every guard.

| id | scenario | class | pre-fix | fixture |
|---|---|---|---|---|
| T-L1 | plan table incl. non-UTF-8 arg, token value, flag+consumed -> Normal | guard | n/a | pure, `Vec<OsString>` + closure |
| T-L2 | `hidden_start` 16 rows | guard | n/a | pure |
| T-L3 | `start_with`: token gone every branch; consumed kept; launch once; Ok->Exit, Err->`Continue{false}`, LoginStart->`Continue{true}`; launch that re-inserts the token then fails leaves it absent | guard | n/a | fake env (shared cell) + recording launch |
| T-L4 | builder name/path/args/modes; `entry_path` table | guard | n/a | pure (pub fields), Linux CI |
| T-L5 | set: op then fresh read; read-back even if different; op error no read; get shape | guard | n/a | fake `LoginEntry` call log |
| T-L6 | lib.rs scan: `at_start()` before `argv_gate`; manage in desktop block | guard | n/a | `include_str!` |
| T-L7 | const false; login_launch.rs has exactly `const HIDDEN_START_ENABLED: bool = false;`; desktop_shell.rs production text has `login_launch::HIDDEN_START_ENABLED` | guard (flip edits it) | n/a | const + `include_str!` |
| T-L8 | login_launch.rs non-test text: no `AutoLaunch::new`, `WindowsEnableMode::Dynamic`, `::System` | guard | n/a | `include_str!` |
| T-L9 | `take` once then false; `at_boot` kept | guard | n/a | pure |
| T-S1 | `tray_built` hide/present table (failed build, login false, enabled false, pref Exit) | guard | n/a | existing `Fake` Effects |
| T-R6 | restart_marker wiring scan | compat guard, passes before and after | n/a | existing |
| T-R7 | `--autostart`-only classify row: no input | compat guard, passes before and after | n/a | existing |
| T-V6 | command names, `{enabled}`, malformed throws | guard | n/a | injected NativeCall |
| T-V7 | unsupported; reflect; toggle read-back; reject + re-read; reject + failed re-read; mismatch; mount read failure | guard | n/a | mocked props |
| T-V5 | localeParity | compat guard | n/a | existing |

Commands: `cargo test --lib login_launch desktop_shell restart_marker launch_inputs`, `cargo check --all-targets --locked`, `pnpm exec vitest run src/ts/desktopShell src/lib/Setting/Pages/DesktopShellSection src/lang`, `pnpm check`. Mutants in scratch copies only.

## Mutants to kill

All DESIGNED, NOT DEMONSTRATED.

| mutant | test |
|---|---|
| M12 child keeps flag; M12c flag -> LoginStart; M12d no token or argv[0] kept; M12e flag+consumed -> Trampoline | T-L1 |
| M12b token kept in a branch; M12g failed launch exits/true; M12h consumed removed; M12i no removal after failure | T-L3 |
| M13 drop a conjunct (x4) | T-L2 |
| M13b hide on failed build; M13c hide without login | T-S1 |
| M20 `Dynamic`/`System`; M20b other args; M20c no AppImage | T-L4 |
| M20d extra `AutoLaunch::new` | T-L8 |
| M21c returns requested value; M21d skips read-back | T-L5 |
| M22 at_start after argv_gate | T-L6 |
| M23 `true`; M23b `cfg!(feature = "custom-protocol")`; M23c `cfg!(not(debug_assertions))`; M23d caller passes `true` | T-L7 |
| M25 `take` loads instead of swapping | T-L9 |
| M24 no re-sync/mismatch unflagged; M24b row when unsupported; M24d no re-read after reject | T-V7 |
| M24c wrong command/arg key | T-V6 |

Not unit-killable (Gate 2 review + rows): `launch_child` path/token/stdio (P7 Windows; unix NOT RUN); real std exec environ after failure; setup single take and `set_prefs` false; `apply` across set + read-back; registry effects; flash.

## Risks and trade-offs

- **Lock.** `cargo check` without `--locked` after the Cargo.toml edit, no `cargo update`; save the lock diff to scratch, list added packages (expected auto-launch 0.6.1, dirs 6.0.x beside 7.0.0 under MC-14721, smappservice-rs 0.1.3, objc2-service-management 0.3.x), confirm no existing version changed; then `cargo check --all-targets --locked` and `cargo tree --target all -i dirs@6.0.0`.
- **App moved (5.6), stated limit.** The entry keeps the old path; login starts nothing while the box reads enabled. Re-toggle repairs. L1.
- **Trampoline before H1.** One extra process start per login start (E4 adopted; MC-14722 gates the hidden start).
- **Undetected OS disables.** Linux in-file disable and macOS background-item off read as enabled (file existence); never overridden, since there is no refresh.
- **Same-name HKLM value** reads enabled; non-elevated disable fails visibly (failure line).
- **After the flip**: Linux AppImage and macOS exec UNVERIFIED.

## PC rows (not run here)

Sandbox profile, synthetic data; P7's HKCU write is asked first. Hidden cases use a measure build from a scratch copy with the const flipped to `true` (one line, never committed).
- **P7.** Record both roots; stop if a `RisuTanium` value exists. Enable, read back HKCU only; run the Run line from a shell with the WebView2 debugging variable set (inherited by B); A exits; B's `measure_desktop_shell("login")` gives atBoot true, tokenPresent false, flagInArgs false. Committed gate: visible. Flip: hidden with tray on, visible off, restore reload visible. Disable, read back both roots. Plus (a) flash via 1 ms `IsWindowVisible` poll, (b) `db.fullScreen` stays hidden, (c) forced tray failure visible.
- **H1 (MC-14722), OWED.** Probe (L2) + flip; P7's stop-if-a-value-exists precondition. (i) hidden boot reaches page_ready; (ii) close to tray during a synthetic streaming reply; hidden 6+ min. Pass (G5): boot completes and tray Quit exits after a save; the reply completes and saves. Timer gaps and `visibilityState` recorded only. The gate stays false until it passes.

## Premises

| premise | status |
|---|---|
| run() order, argv_gate, consumed removal, desktop manage block (lib.rs:938-971) | REOPENED |
| restart_marker scan anchors (restart_marker.rs:337-357) | REOPENED |
| setup pref branch, dispatch_tray, set_prefs (desktop_shell.rs:652-789); measure command (523-537) | REOPENED |
| auto-launch HKCU enable, HKLM-then-HKCU disable, is_enabled (windows.rs:55-168) | REOPENED |
| NSIS uninstall deletes HKCU Run outside update mode | INHERITED (Gate 1 r1 CLI string search) |
| pub builder fields, plugin path choices, unix is_enabled = file exists, lock versions, tao hidden maximize, no `visible` key, CI `--locked`, macOS `open -n` | INHERITED FROM SIZING / rev 1, Gate 1 r1 checked |
| WebView2 hidden behaviour; std exec environ | UNVERIFIED |

## Gate 1 round 1 dispositions

| finding | disposition |
|---|---|
| F1 | ADDRESSED: refresh, its thread, apply's refresh role, T-L5 refresh rows, M21/M21b and the setup line removed; 5.6 stated limit, L1 |
| F2 | ADDRESSED: literal false; T-L7 value + text + caller scans; M23b/c/d |
| E1 | ADDRESSED: Invariants, Risks |
| E2 | ADDRESSED: A5 removed; L3 Linux/macOS only; entry-name Gate 2 item |
| E3 | ADDRESSED: Windows updater + macOS restart/update named |
| E4 | ADDRESSED: gate only on `hidden_start`; T-L1b/M12f dropped |
| E5 | ADDRESSED: (a) no exec stdio; (b) T-L3 row + M12i, std effect not unit-killable; (c) `current_exe()` |
| E6 | ADDRESSED: (a) re-read, M24d; (b) measure `login` action; (c) stated limit |
| G1 | ADDRESSED: literal false + scratch flip |
| G2 | NOT ADOPTED (Orchestrator ruling): probe to the flip session, L2; H1 OWED |
| G3, G4, G5, G6, G7 | ADDRESSED (exec/spawn; row with fail-safe; correctness pass only; one key; see E2) |
| Take-once flag | ADDRESSED, adapted: taken once in setup before the pref branch; T-L9, M25 |
| Constructor scan | ADDRESSED: T-L8, M20d |
| Per-OS gate | NOT ADOPTED (Orchestrator ruling): one const; unix hidden path NOT RUN (Risks) |

## Open items

- Leftovers (dispositions, no Kind): L1 moved-app repair, L2 H1 probe, L3 Linux/macOS uninstall files.
- Maintainer decisions: none; P7's HKCU write is an approval ask. Proposed MC entries: none.
- Artifacts: this file only. No repository file written.
