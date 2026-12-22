[EDITORIAL]

# Gate 2 r1: #2578 launch at login + #2579 tray Quick chat (tray3)

Reviewer: fresh opus-reviewer, 2026-12-22. Read-only in the repository; scratch only under `C:\Users\yor42\AppData\Local\Temp\tray3-gate2\`.

## Summary

The implementation matches PLAN.md r2 and PLAN-2579.md, and every contract in the brief holds against source, the resolved crate and std source, and execution. There are no SUBSTANTIVE findings. Three editorial items:

- E1: MC-14792 in the new `Agents/mc/tray3.md` is labelled `Kind: product ruling`, but the entry itself says "derived, not asked". Gate 1 r3 E5 already flagged this case.
- E2: one of my own mutants survives. Negating the gate at its single reader (`!crate::login_launch::HIDDEN_START_ENABLED`) passes every test. The source is correct today, and T-L7 can be tightened with one assertion.
- E3: PLAN-2579's Gate 2 checklist asks for the #2579 hunks to be listed apart in the stage handoff. No handoff exists yet. The list is below.

The PR's CI compiles no Rust (ci.yml has no cargo build/check/test step; the Android job only runs `cargo fetch`). So the cargo results here are the only Rust evidence, and Linux and macOS builds are NOT RUN. I type-checked the unix `exec` branch separately (see Evidence).

No previous-round rebuttals: this is the first Gate 2 round.

## Findings

No SUBSTANTIVE findings.

### E1 (EDITORIAL): MC-14792 carries `Kind: product ruling` for a derived, unasked choice

- `Agents/mc/tray3.md` (untracked; it appeared during this review) has MC-14792 "The tray Quick chat item is listed only while Home offers Hybrid", marked `Kind: product ruling` and also "Orchestrator delta, derived, not asked".
- records.md:77 defines a product ruling as "the final spec. The maintainer decided what the product does or never does".
- Gate 1 r3 E5 said to record R1 as "derived (design choice)" in the handoff and PR body with no MC entry, or to use product ruling only if the maintainer confirms it.
- As written, a later ticket would read an orchestrator derivation as maintainer spec.
- Closure: one of these three.
  - Ask the maintainer and keep product ruling.
  - Drop the entry and record R1 as derived (design choice).
  - Relabel it in a way records.md allows for a non-maintainer decision.
- Follow-up: known-limitation is not appropriate. This is a one-word records correction before commit; it does not touch app code.
- MC-14790 and MC-14791 (`Kind: scope cut`, deferred part plus follow-up issue) are well-formed.

### E2 (EDITORIAL): T-L7's caller scan does not see a negated or widened gate expression

- Mutant G-own1 replaces `login_start, crate::login_launch::HIDDEN_START_ENABLED);` with `login_start, !crate::login_launch::HIDDEN_START_ENABLED);` in `dispatch_tray`'s `tray_built` call. It SURVIVED: 66 passed, 0 failed over the filters login_launch, desktop_shell and quick_chat_shortcut.
- With that edit, the hidden start would be live while the const stays `false`. That is exactly what MC-14722 / MC-14791 exclude.
- The plan's M23d ("caller passes true") is killed only because it removes the text that T-L7 counts.
- The current source is correct: desktop_shell.rs `dispatch_tray` passes the const unchanged, and I read it.
- Suggested tightening: assert the exact call text `login_start, crate::login_launch::HIDDEN_START_ENABLED);`, or assert that the reference is not preceded by `!` and is not part of a `||`/`&&` expression.
- Follow-up: known-limitation, or the one assertion in this PR at the session's choice. It is a tripwire, and mutants.md already calls the scans "text tripwires".

### E3 (EDITORIAL): #2579 hunk list owed to the stage handoff

PLAN-2579 lists a Gate 2 line: "#2579 hunks listed apart from #2578's in the stage handoff". `Agents/stages/2578/` has no STAGE_HANDOFF.md yet. These are the hunks from the diff, for the orchestrator to copy:

- **desktop_shell.rs, production code:**
  - `MENU_QUICK_CHAT`
  - `MenuSpec.quick_chat` plus its doc comment
  - the `menu_model` doc comment and the quick-chat push
  - `MenuAction::QuickChat` and its `menu_action` arm
  - `Effects::open_quick_chat`
  - `quick_chat()`
  - `AppEffects::open_quick_chat`
  - the `setup` `on_menu_event` arm
- **desktop_shell.rs, tests:**
  - the `Fake::open_quick_chat` method
  - `spec()` gaining `quick_chat: None`, and `spec_q`
  - T-Q1..T-Q6, `quick_chat_shell`
- **quick_chat_shortcut.rs:** every hunk.
- **desktopShellNative.ts:** `TrayMenuSpec.quickChat`.
- **desktopShellNative.test.ts:** the `quickChat: 'QC'` spec line.
- **trayMenu.svelte.ts and trayMenu.svelte.test.ts:** every hunk.
- Every other hunk belongs to #2578.

## Accepted claims (checked)

| claim | result | evidence |
|---|---|---|
| Per-user entry only; enable writes HKCU only | CONFIRMED (code + crate source) | login_launch.rs `entry_builder`: `WindowsEnableMode::CurrentUser`, `MacOSLaunchMode::LaunchAgent`, `LinuxLaunchMode::XdgAutostart`. auto-launch 0.6.1 windows.rs:59-61 (CurrentUser -> `enable_with_root_key(CURRENT_USER)`). macos.rs:88-89,247-250 writes `~/Library/LaunchAgents/{name}.plist`. |
| Never an HKLM write | ACCEPTED LIMITATION (PLAN.md Invariants E1, Gate 1 r1 E1) | windows.rs:104-121: `disable()` tries HKLM first. When elevated it deletes a same-name HKLM value; when not elevated, access denied is ignored. No HKLM write on enable. The limitation's invariant still holds (CurrentUser on enable); no reopen trigger has fired. |
| Task Manager disable respected | CONFIRMED | windows.rs:145-154: `is_enabled` = registered AND StartupApproved not disabled. No refresh exists: the only writer is `desktop_login_set`, on a user toggle. An explicit enable sets StartupApproved back to enabled (windows.rs:78-87). That is the user's request, not a silent override. |
| Read-back truth | CONFIRMED + executed | `set_entry`: op, then a fresh `is_enabled`; an op error returns Err with no read. T-L5 rows pass. The UI shows the read-back and flags a mismatch (T-V7). |
| Entry name stays `app.package_info().name` | CONFIRMED | login_launch.rs `entry()`: `entry_builder(&app.package_info().name, path)`. It is the only constructor; T-L8 forbids `AutoLaunch::new`. |
| `at_start` before `argv_gate` under cfg(desktop) | CONFIRMED + executed | lib.rs:940-946. T-L6 passes. Mutant M22 is recorded killed. |
| Trampoline, token removal on every path, `LAUNCH_CONSUMED_ENV` untouched | CONFIRMED + executed | `start_with` removes the token right after the plan and again in the Err arm. There is no `LAUNCH_CONSUMED_ENV` write in login_launch.rs. lib.rs:951 removes it later, unchanged. My rerun of M12h was KILLED by `the_consumed_marker_is_never_removed`. |
| exec/spawn fail-safe to visible | CONFIRMED + executed | A launch Err -> `Continue { login_start: false }`. T-L3 rows pass. |
| SIGPIPE restore after a failed exec | CONFIRMED against std source | rustc 1.98.1 `library/std/src/sys/process/unix/unix.rs`: `do_exec` sets SIGPIPE to SIG_DFL (360-377) and does not restore it. `environ` IS restored on failure through `Reset` (392-411). So `libc::signal(SIGPIPE, SIG_IGN)` is the needed restore, and the extra token removal is defensive. `libc` is a `cfg(unix)` dependency (Cargo.toml:65-66). |
| Unix branch compiles | EXECUTED (proxy) | Scratch crate with a verbatim copy of `login_launch_plan`, `child_command`, `launch_child` and the unix `plan_keeps_a_non_utf8_argument` test. `cargo check --offline --all-targets --target x86_64-linux-android` (cfg(unix)): exit 0. Windows host: exit 0. A real Linux or macOS full build is NOT RUN. |
| Take-once login flag | CONFIRMED + executed | `take()` = `swap(false)`. `setup` takes it once before the pref branch; `set_prefs` passes `false`. T-L9 passes. My read of `setup`/`set_prefs` agrees with the diff. |
| Hide only on a successful tray build, only with the literal-false gate at the single reader | CONFIRMED (code) + executed (T-S1, T-L7). Test-strength gap in E2 | `tray_built` sets `tray_present = build && ok`, then `hidden_start(login, pref==Tray, present, enabled)`. Only `dispatch_tray` passes `crate::login_launch::HIDDEN_START_ENABLED` (one production reference). My reruns of M23 `true`, M23b `cfg!(feature="custom-protocol")` and M23c `cfg!(not(debug_assertions))` were all KILLED by `the_hidden_start_gate_is_a_literal_false_read_once`. G-own3 (`tray_present = build`) was KILLED by T-S1. |
| restart_marker run() source-scan test | EXECUTED pass | Part of the 91 passed. The other lib.rs scanners (folder_fs `folder_r52...`, `src/ts/tests/desktopRestart.test.ts`) do not depend on the new lines. desktopRestart.test.ts ran and passed. |
| Cargo.lock: additions only | CONFIRMED | Added packages: auto-launch 0.6.1, dirs 6.0.0, objc2-security 0.3.2, objc2-service-management 0.3.2, smappservice-rs 0.1.3; `risuai` gains `auto-launch`. The only `-` lines are five `"dirs"` -> `"dirs 7.0.0"` disambiguations. There is no `-version` line, so no existing package changed version. Cargo.toml pins `auto-launch = "=0.6.1"` in the non-mobile block. |
| Lock CRLF/LF | CONFIRMED consistent | `git ls-files --eol`: Cargo.lock `i/lf w/lf`, and the base blob is LF. With `core.autocrlf=true` the committed blob stays LF. login_launch.rs is LF in a CRLF working tree; autocrlf normalizes it to LF in the index like its siblings, so it has no effect. |
| No capability or tauri.conf change | CONFIRMED | `git status`/`git diff --stat` show no change under `src-tauri/capabilities`, `tauri.conf.json` or `gen`. build.rs has no app manifest, so app commands are allowed as for the existing `desktop_shell_*` commands. |
| #2579 shared `open_quick_chat`; chord unchanged | CONFIRMED + executed | `imp::open_quick_chat` holds the former `on_press(main, emit)` body verbatim (reveal, then emit). The chord closure keeps `should_reveal && !is_quitting` and calls it. The outer fn carries the non-desktop `dead_code` allow (Gate 1 r3 E3). G-own2 (drop the chord's quitting guard) was KILLED by T-Q6. `quick_chat()` checks `!quitting` and the item's presence under the lock, then calls the effect after the lock is released. |
| T-Q4 covers a Hybrid-off push (Gate 1 r3 E1) | CONFIRMED | The rows "ready page with None" and "Some then a None push" are present. MQ7b is recorded killed. |
| UI: section, en key, 7 locales | CONFIRMED + executed | The row shows only when `supported`, under the close-to-tray label, and is busy-disabled. A rejected write shows the failure line and re-reads. A mismatch shows the failure line with the box at the read-back. A failed mount read hides the row. `en.ts` adds one key; all 7 locales add it; files stay CRLF; localeParity passes. |
| Test purpose | CHECKED | Every new test is a guard with pre-fix n/a, as the plans state. T-R7 (`the_login_flag_alone_is_not_an_input`) is a compat guard that passes before and after, and the plan says so. `child_command...`'s process-env assertion is not vacuous: it fails if `child_command` used `std::env::set_var`. No vacuous test found. The weakness is E2. |

## Spot-check of mutants.md

I reran these independently in my own scratch copy:

| mutant | result |
|---|---|
| M23_true | KILLED |
| M23b | KILLED |
| M23c | KILLED |
| M12h | KILLED |
| G-own2 | KILLED |
| G-own3 | KILLED |
| G-own4 (token value ignored) | KILLED by `plan_table` and `the_token_is_gone_after_every_branch` |
| G-own1 | SURVIVED (E2) |

The results file tags every row "COMPILE-ERROR". That tag is my script misreading cargo's trailing `error: test failed` line. The failing test names show the tests compiled and ran. The G-own1 run (66 passed) also serves as the scratch copy's baseline. The scratch sources were restored byte-identical (hash-compared with the worktree).

## Maintainer questions

None. The E1 fix may become an AskUserQuestion if the orchestrator wants MC-14792 to be a product ruling.

## Non-blocking improvements (advisory)

- **Shared failure line.** The close-to-tray row and the login row both use `desktopShellFailed` ("Couldn't change the setting"), and both lines sit below the device-only note. If both fail together, two identical lines show. Benefit of a row-adjacent placement or a distinct key: the reader knows which setting failed. Cost: one key and 7 locales, or a markup move.
- **Busy state untested.** No test asserts that the login box is disabled while a write is pending. Cost: one test row.
- **Copy (ui-copy review).** "Start automatically when you sign in" is sentence case and uses an established term (Windows "sign in"). It adds no caveat. It shares no key with another action. The failure key is reused: its message is true for a rejected write and for a read-back mismatch. Translations are present and parity passes. The translator owns the locale wording (MC-058).

## Evidence

Snapshot:
- Worktree `C:\Projects\RisuAI\.claude\worktrees\tray3`, HEAD ff732c2fff035efea67715de37b2d011a5e7ea3d (origin/main base), on rustc 1.98.1 and Windows 11 x64.
- Dirty: the 20 modified files in `git diff --stat` (552+/24-), plus untracked `src-tauri/src/login_launch.rs`, `Agents/stages/2578/` and (late) `Agents/mc/tray3.md`.
- Resolved crate: `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/auto-launch-0.6.1`.

Commands (CARGO_TARGET_DIR=`...\tray3-gate2\target`, seeded by copying the worktree target):

| command | where | result |
|---|---|---|
| `cargo check --all-targets --locked` | `src-tauri` | exit 0. Only 2 pre-existing warnings (`saf_tree/key.rs` unused import, `app_fs.rs` `sweep_write_temps`); none from the diff. |
| `cargo check --lib --locked --features measure` | `src-tauri` | exit 0. Covers the new `login` measure action. |
| `cargo test --locked --lib -- login_launch desktop_shell quick_chat_shortcut restart_marker launch_inputs` | `src-tauri` | 91 passed, 0 failed, exit 0 |
| `node node_modules/vitest/vitest.mjs run src/ts/desktopShell src/lib/Setting/Pages/DesktopShellSection src/lang/localeParity.test.ts` | worktree | 6 files, 57 tests passed, exit 0 |
| `node node_modules/vitest/vitest.mjs run src/ts/tests/desktopRestart.test.ts src/ts/quickChat` | worktree | 8 files, 86 tests passed |
| Unix proxy check | `tray3-gate2\unixcheck` | `cargo check --offline --all-targets --target x86_64-linux-android`: exit 0 |
| Mutants | `mut.ps1` | 8 run, 7 killed, 1 survived (table above) |

Not run: `pnpm check` (not in this brief's command list; PR CI runs it), the full suite, a Linux or macOS build, and any native or registry effect.

## Artifacts (all outside the repository)

- `C:\Users\yor42\AppData\Local\Temp\tray3-gate2\r1.md` (this file)
- Logs: `check.log`, `check-measure.log`, `test.log`, `vitest.log`
- Mutant runner and results: `mut.ps1`, `mut-results.txt`, `mlog-*.txt`
- `w\` (scratch copy of src-tauri plus fixture dirs), `target\` (scratch cargo target, about 7 GB), `unixcheck\` (proxy crate)
- No repository write, git index write or stash. `git status` was unchanged apart from the orchestrator's new `Agents/mc/tray3.md`.
