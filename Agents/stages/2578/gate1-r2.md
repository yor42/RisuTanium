[EDITORIAL]

# #2578 S3 launch at login: Gate 1 round 2 (opus-reviewer, fresh)

Reviewed: `C:\Projects\RisuAI\.claude\worktrees\tray3\Agents\stages\2578\PLAN.md` (revision 2), against round 1 `gate1-r1.md` ([REJECT] F1, F2; E1-E6). Context: `Agents/stages/tray2259/DESIGN.md` (S3 section, T-R4, P7/P10, Not unit-killable), worktree tray3 at origin/main ff732c2ff, crate sources in the local cargo registry, the installed stable toolchain's rust-src (rustc 1.98.1, 2026-09-01; the repository pins no toolchain file).

## Summary

- **F1 RESOLVED.** The per-launch refresh is gone; the plan writes the OS entry only on a user toggle. That removes the re-point by other copies, the Linux in-file-disable override, the macOS plist rewrite and the HKLM-only HKCU creation. SIZING 5.6 becomes stated limit L1 (re-toggle repairs), which r1 named as a valid closure. H1 carries P7's stop-if-a-value-exists precondition.
- **F2 RESOLVED.** The gate is a literal `false`, T-L7 pins the declaration text and the caller text, and M23b/c/d are the build-dependent mutants r1 asked for.
- **E4 alternative: no new defect found.** The trampoline now runs on every `--autostart` start in shipped builds on all three desktop OSes. That is the shape the parent DESIGN already accepted (DESIGN T-R4: "both give Trampoline"; the spawn wrapper "not unit-killable (P7 on Windows, macOS/Linux NOT RUN)"; P10), so it is an accepted limitation and not a finding. I checked restart, updater relaunch, Windows spawn, the fail-safe path, the take-once flag and the token order against source; details are under Evidence.
- Editorial items E1-E4 below. E1 is a new source-verified fact about the unix fail-safe path. Two non-blocking improvements, one of which removes the only severe failure the live trampoline could have.

## Findings

No SUBSTANTIVE findings.

### E1. EDITORIAL: a failed unix exec leaves SIGPIPE at SIG_DFL in the fail-safe visible instance

- std `Command::exec` resets SIGPIPE to `SIG_DFL` in the *calling* process before `execvp` and does not restore it when exec fails (rust-src 1.98.1 `library/std/src/sys/process/unix/unix.rs:354-386`, then `:413-414`). The Rust runtime normally starts with SIGPIPE ignored (`sys/pal/unix/mod.rs:143-171`, `sigpipe::DEFAULT => SIG_IGN`).
- Consequence: after a failed login exec, A continues as the visible Normal instance (`Continue{false}`) with SIGPIPE at default. A write to a pipe whose reader has gone then kills the app instead of returning `EPIPE`. Sockets are mostly unaffected (std/mio use `MSG_NOSIGNAL`/`SO_NOSIGPIPE`), so the exposure is pipe writes. Reasoning, not run.
- Reachability is low: exec of `current_exe()` with an absolute path fails only on ENOMEM, E2BIG, ETXTBSY, EACCES or the binary vanishing between start and exec.
- Fix in the plan text, either way: after a failed exec, `launch_child` restores `SIGPIPE` to `SIG_IGN` (needs `libc` on unix; check it is already a direct dependency before adding one), or the plan names this as a limit under "Not unit-killable" or Risks. Not unit-killable either way.

### E2. EDITORIAL: the std exec environ claim is now verified; update the Premises row and the not-unit-killable list

`do_exec` saves `environ`, swaps in the captured envp and restores it through a `Reset` drop guard when `execvp` returns (unix.rs:392-411). So after a failed exec, A's environment is what it was before. The extra token removal after a failed launch (T-L3, M12i) stays as a cheap safeguard; the reason for it is no longer an unknown. Move "std exec environ" from UNVERIFIED to VERIFIED (installed rust-src 1.98.1). Also, E5a's premise holds: `exec` passes `Stdio::Inherit` as the default, and with no stdio set, `do_exec` runs no `dup2` (unix.rs:229-236, 290-298).

### E3. EDITORIAL: pin `at_start()` to desktop

A2 says `login_launch.rs` compiles on all targets, and A3 says "`at_start()` first in `run()`" without a cfg. `run()` is also the mobile entry point (lib.rs:937). On Android it is called from a process where JVM and WebView threads already exist, so `remove_var` is not covered by the "no thread exists yet" argument that r1 checked for desktop. Bionic's `unsetenv` of an absent name changes nothing, so the practical effect is nil. Still, the existing `remove_var` of `LAUNCH_CONSUMED_ENV` is `#[cfg(desktop)]` (lib.rs:941-947), and the new call should match. State that `at_start()` is called under `#[cfg(desktop)]`, or that the non-desktop `at_start` touches no environment, and let T-L6 scan for that.

### E4. EDITORIAL: T-L7's caller scan should require exactly one production occurrence

M23d ("caller passes `true`") is killed by "desktop_shell.rs production text has `login_launch::HIDDEN_START_ENABLED`" only if the const name appears once in that text. A second production mention, such as a measure-arm field or a `let _ =`, would let a call site that passes `true` survive. Write the scan as: exactly one occurrence before `mod tests`, or the literal call text in `dispatch_tray`/`tray_built`.

## Previous-round rebuttals and dispositions

| r1 item | ruling |
|---|---|
| F1 | RESOLVED: refresh, its thread, its T-L5 rows and its mutants removed; L1 stated; H1 precondition present (PLAN "H1") |
| F2 | RESOLVED: literal false, plus declaration and caller text pins, plus M23b/c/d (see E4 for scan precision) |
| E1-E6 | Addressed as stated. E5b is now verified (E2 above); E6b uses the `login` measure action, which reads B's own environment and argv, so it is sound |
| G2 NOT ADOPTED (probe moved to the flip session, H1 OWED) | ACCEPTED. With the gate a literal `false`, no hidden start ships, and MC-14722 is satisfied while H1 is owed |
| Per-OS gate NOT ADOPTED | ACCEPTED. It was a non-blocking improvement; unix hidden-path NOT RUN is named in Risks |
| Take-once adapted (taken in `setup` before the pref branch) | ACCEPTED. `setup` dispatches the tray only when the pref is Tray (desktop_shell.rs:670-674), so a consume-on-first-`tray_built` design would leave the flag armed after an Exit-pref boot and hide on a later toggle. Taking it in `setup` closes that. `set_prefs` passing `false` stays a Gate 2 review item, as the plan lists |

## New-shape check (E4 alternative: gate on `hidden_start` only)

All of the following are source reading and reasoning; nothing was executed except the toolchain version query.

- **The child never carries the flag in correct code.** The plan's Trampoline drops argv[0] and every `--autostart`, and T-L1/M12 pin that. Because `login_launch_plan` has no `enabled` parameter, the trampoline cannot depend on the gate. So the r1 E4 hazard (pre-flip instances carrying the flag into the flip build through the updater) is gone. The only flag carrier is a failed-trampoline A, as the Invariants state.
- **Restart.** tauri restart spawns `current_binary` with `Env::args_os` captured at B's start (r1: process.rs:83). B's argv has no flag, and B removed the token at start, so the restart child is Normal. For a failed-trampoline A, `RunEvent::Exit` sets `LAUNCH_CONSUMED_ENV` (lib.rs:1198-1200), flag+consumed gives Normal, and `argv_gate` still sees the variable because `start_with` never removes it. That is G4, unchanged.
- **Windows updater.** The plugin forwards `self.env().args_os` (tauri-plugin-updater-2.14.1 lib.rs:96; updater.rs:1055-1077 `/ARGS` of `current_exe_args[1..]`). From B these are flag-free. The installer inherits B's environment, from which the token is already removed. Only a failed-trampoline A forwards the flag, which is the named E1-class limit.
- **macOS `open -n` restart and update.** Same as above: only a failed-trampoline A retrampolines. It is named in Invariants, and the start is visible while the gate is false.
- **Windows spawn.** A builds no Tauri object, so it never takes the single-instance lock, the roots-file hold or the deep-link registration (all of these are plugins built after `argv_gate`, lib.rs:975-1001). `exit(0)` after a successful spawn leaves nothing to clean up. With null stdio, A passes no inherited handle beyond std's NUL handles. A second launch while an instance is already running behaves as before: B forwards its flag-free args, and `classify` ignores them in any case (launch_inputs.rs:87-103).
- **Fail-safe.** A failed spawn returns `Err`, which gives `Continue{false}`, so A starts visible. `argv_gate` returns false and `classify` ignores `--autostart` (T-R7). On unix the same holds, plus E1.
- **Take-once flag.** It is managed in the desktop block before `Builder::build`, and `setup` runs inside the `.setup(` closure (lib.rs:1012). A missing managed state makes `take()` return false, so the window stays visible (fail-safe).
- **Token removal order.** The token is set only on the child `Command`, never in A's own environment. B removes it in `start_with` before `argv_gate` and before any thread exists (desktop). std restores `environ` after a failed exec (E2). Consumed is never removed by `start_with`.
- **Tests and mutants for the new shape.** These are T-L1 (no `enabled` input; M12/M12c/M12d/M12e), T-L2 (16 rows; M13), T-L3 (M12b/g/h/i), T-L7 (M23-M23d), T-L9 (M25) and T-S1 (M13b/c). Dropping T-L1b/M12f is correct, because the plan no longer has a gate input. `launch_child` stays not unit-killable, inherited from DESIGN; see improvement 1.

## Non-blocking improvements

1. **Loop breaker or a Command seam (benefit: removes the one severe live failure; cost: a few lines).** The trampoline now runs on every shipped login start on macOS and Linux (release-desktop.yml matrix lines 117-126), where nothing executes it (P10). If `launch_child` ever forwarded the original argv instead of the plan's args, B would carry the flag and trampoline again, and on unix it would exec itself in an endless loop at every login. The app never appears, and the user cannot turn the entry off from it. Either of these closes the class:
   - (a) A row "flag + token -> LoginStart" (the token is only ever set by a trampoline), with a T-L1 row and a precedence mutant. DESIGN T-R4 chose "flag wins", but that row has no state that needs it.
   - (b) A pure `child_command(exe, args) -> std::process::Command` seam, unit-tested through `get_program`/`get_args`/`get_envs` (stable std API). This makes path, args and token unit-killable on the Linux and Windows CI legs. Stdio still is not.
2. **E1 alternative.** If (b) is adopted, the SIGPIPE restore can live next to the exec call, with a Gate 2 checklist line.

## Maintainer questions

None. P7's HKCU write remains an approval ask (unchanged).

## Simpler path (advisory, MC-777)

None found. Revision 2 already took the simplification r1 named (no refresh), and the unix exec trampoline is minimal. Improvement 1(a) is a one-row structural guard, not a rewrite.

## Evidence and method

- **Plan and records.** PLAN.md rev 2 (full), gate1-r1.md (full), DESIGN.md grep for P7/Trampoline (lines 158-216, 297, 318, 327, 354-370, 382-389, 463-465, 498).
- **Repository source (tray3, ff732c2ff, read-only).**
  - lib.rs:925-1004, plus grep for `desktop_shell::setup` (1012) and `LAUNCH_CONSUMED_ENV` (947, 1200);
  - desktop_shell.rs:640-816;
  - launch_inputs.rs:85-103;
  - restart_marker.rs grep (352-353);
  - release-desktop.yml grep for `platform`/`--target`.
- **Crate source.**
  - auto-launch-0.6.1 windows.rs:96-170: disable with HKLM then HKCU, `ERROR_FILE_NOT_FOUND` treated as Ok, `is_enabled`. A non-elevated disable with an HKLM-only value returns Ok, and the read-back then shows the mismatch line, which matches the plan's Risks line.
  - tauri-plugin-updater-2.14.1 lib.rs:96 and updater.rs:1055-1077 (grep).
- **std source.** `C:\Users\yor42\.rustup\toolchains\stable-x86_64-pc-windows-msvc\lib\rustlib\src\rust\library\std\src\sys\process\unix\unix.rs:229-415` and `sys\pal\unix\mod.rs:143-171` (grep).
- **Execution.** `rustc +stable --version` returned `rustc 1.98.1 (48a229cea 2026-09-01)`; no `rust-toolchain.toml` exists in the tray3 root or in `src-tauri`. No build, test or mutant was run (Gate 1).
- **UNVERIFIED (unchanged from r1).** WebView2 hidden behaviour; macOS/Linux exec under launchd and XDG (NOT RUN, P10); the smappservice-rs subtree.

## Artifacts

`C:\Users\yor42\AppData\Local\Temp\tray3-gate1\r2.md` (this file). No repository file written, and no git or index operation run.
