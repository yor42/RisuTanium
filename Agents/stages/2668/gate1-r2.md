[EDITORIAL]

# #2668 Gate 1 round 2 (opus-reviewer): desktop login entry stale-path repair, plan r2

## Summary

- **What was reviewed.** `C:\Projects\RisuAI\.claude\worktrees\loginrepair\Agents\stages\2668\PLAN.md`, revision r2 (STATUS: PLAN READY). It was checked against worktree HEAD 26b1065e2. The worktree has no tracked changes; `Agents/stages/2668/` is the only untracked path.
- **Changed contract.** The plan adds an unattended writer that runs at start and writes the user's persisted OS login entry (the HKCU Run value or the XDG autostart file).
- **Failure classes checked.** The writer could:
  - re-point an entry whose target still exists;
  - undo a disable;
  - write HKLM or an entry that is not ours;
  - race the settings toggle;
  - block startup.
- **F1 (macOS) is closed by option (a).** Three independent layers stop any macOS write:
  - `decide` row 1;
  - `render("macos")` returns None, so classify gives Foreign;
  - `stored_file("macos")` returns None, so classify gives Absent.
  - Ruling 3 (scope cut, follow-up #2698, OPEN) makes this an accepted limitation for this ticket only.
- **E1-E4 are closed.**
- **The design holds.** Forward render plus byte equality is sound:
  - The copied `quote_xdg_exec_argument` is injective. This was checked by execution: 0 collisions over 271,453 strings.
  - So any candidate that passes byte equality is the unique path the entry launches. A wrong lenient decode can only end in a skip.
  - The lenient decode as specified is also complete: 0 round-trip failures.
- **The phase-1 unlocked / phase-2 locked protocol has no lock-order issue.** There is one lock (`LoginLaunch.apply`), the same one `desktop_login_set` takes. No internal TOCTOU leads to a wrong write.
- **No SUBSTANTIVE finding.** Three EDITORIAL corrections:
  - E1: one mutant is only half killed;
  - E2: a risk line is missing;
  - E3: a coder note.
- **One non-blocking improvement** (N1), worth folding in: an inherited `APPIMAGE` gives a wrong `current`. This is pre-existing in `entry_path`.

## Findings

### E1. EDITORIAL: half of M7 survives the listed tests (the Windows `%` rule)

- **What the plan claims.** M7 "Windows `%` or `\\?\` rejection dropped" is killed by T-R1.
- **The only T-R1 `%` row.** It is `%LOCALAPPDATA%\x.exe`. That path also has no volume root, so `classify` step 5 returns Foreign through the volume-root branch even when the `%` check is deleted.
- **Other tables.** No T-R5 or T-R6 row has a rooted path containing `%`.
- **Result.** The `%` half of M7 survives. The `\\?\` half is killed, because without its exclusion `\\?\C:\x.exe` would parse as the UNC root `\\?\C:\`.
- **Why the rule matters.** Whether Explorer expands `%VAR%` in a REG_SZ Run value was not verified. If it does, an entry such as `"C:\%TEMP%\risu.exe" --autostart` launches a path other than the literal one the probe checks. The `%` rule is the guard for that case, so it should have a killing row.
- **Correction.**
  - Add T-R1 Foreign rows with a rooted `%` path, for example `C:\100%\x.exe` and `C:\%TEMP%\x.exe`. Their round trips are byte-equal, so only the `%` rule makes them Foreign.
  - List them as M7's killers.
- **Why EDITORIAL.** The fix is one fixture row that the implementation brief can carry, and Gate 2's mutant run would expose a gap. The design is unaffected.

### E2. EDITORIAL: Risks should also name the concurrent external disable

- **What the plan says.** Risks covers "restore during the repair": a target that comes back between the probe and the write.
- **What it leaves out.** An external change made in the instant between the phase-2 `is_enabled()` read and `enable()`:
  - a Task Manager or Settings disable, which writes HKCU StartupApproved;
  - a user edit of the `.desktop` file.
- **Why it matters on Windows.** `enable_with_root_key` sets StartupApproved back to enabled (auto-launch-0.6.1 windows.rs:78-87). A disable made in that window would therefore be undone.
- **Why it cannot be closed.** Explorer and desktop environments share no lock with the app. The window is a few registry calls long and needs a user action at the moment the app starts. `desktop_login_set` has the same race.
- **Correction.** Add one Risks line and carry it as an accepted limitation in the PR body. No guard is needed.

### E3. EDITORIAL: `repair_at_start` step 2/3 as written does not compile

- **The plan.** Step 2 calls `try_state::<LoginLaunch>()` before spawning. Step 3 passes `&state.apply` into the spawned thread.
- **Why that fails.** `State<'_, T>` borrows from the manager and is not `'static`. It cannot be moved into a `std::thread` closure.
- **Correction.** Move a cloned `AppHandle<R>` into the thread and call `try_state` there. The pre-spawn check can stay as an early exit.
- **Effect on T-R9.** The `try_state::<LoginLaunch>()` needle is still met.

## Checked and not findings

- **F1 closure.**
  - `decide` row 1 is `Skip("macos")` and is tested by T-R5(i), with M13 dropping it.
  - Production also cannot reach a macOS Target: both `render` and `candidate` return None for macOS, so classify gives Foreign. `stored_file` also returns None for macOS, so `stored()` is `Ok(None)` and classify gives Absent.
  - Follow-up issue #2698 is OPEN ("needs a way to read the Login Items disable").
  - I did not treat ruling 3 as a spec beyond this ticket (MC-14060).
- **E1 (previous round).** STATUS is PLAN READY, and rulings 1-3 are listed with their Kinds. The reinstall re-point is listed as an accepted limitation.
- **E2 (previous round).**
  - The dedicated disable rules are gone.
  - M4 (equality dropped) is killed by the inserted X-GNOME row and the appended Hidden row.
  - M5 (`starts_with`) is killed by the appended-Hidden and render+`\n` rows, and by the T-R6 Hidden row through `repair_entry`.
  - The swapped-`cfg!` mutant is dropped as equivalent, which is correct because `!d && !m` is symmetric.
- **E3 (previous round).** The T-R6 log carries the lock flag on every `stored`, `is_enabled` and `enable` call. Executed: std `Mutex::try_lock` on the thread that holds the lock returns Err without deadlocking, and returns Ok when the lock is free. The probes assert that the lock is free.
- **E4 (previous round).**
  - The re-read uses a fresh `is_enabled()` under the lock (M25; the post-enable `is_enabled` false row).
  - `try_state` None makes the function return.
  - `read_run_value` takes `key_path`.
- **Windows render.** `"\"{path}\" --autostart"` equals `build_command_line(path, ["--autostart"])`:
  - windows_command_line.rs:23-27; `push_argument` leaves `--autostart` bare at :32-34.
  - The crate's test row at :71-72 is reused in T-R1.
  - The crate strips one quote pair (:6-9). Not copying that is fail-safe: a path containing `"` renders None.
- **Linux render.** The `build_xdg_autostart_data` layout (linux.rs:217-235) has no trailing newline. `quote_xdg_exec_argument` is at :237-262. My verbatim copy passed the crate's table at :326-336 (executed).
- **Byte equality is fail-safe for any lenient `candidate`.**
  - Argument: the quoted form is a prefix-free per-character code. The codewords beginning `\` are `\\\\`, `\\"`, ``\\` ``, `\\$`, `\n`, `\t`, `\r`, and they differ by their second or third character. The only codeword beginning `%` is `%%`.
  - The unquoted form never starts with `"`, while the quoted form always does.
  - So `quote` is injective, and `render(c) == stored` has at most one solution `c`.
  - Executed check: 0 collisions over every string of length 0-5 from a 12-character alphabet (`a n \ " `` ` `` $ % space \n ' / 雪`).
  - 825,145 single insertions into the Exec value never produced an accepted candidate other than the unique preimage.
  - The plan's left-to-right decode recovered every one of the 271,453 paths (completeness, which affects only false skips).
  - `str::lines` strips `\r`, so a CRLF file still yields a candidate, but byte equality then rejects it. That is fail-safe, and T-R2's CRLF row covers it.
- **Windows reader.**
  - windows-registry-0.6.1 `open` is read-only (key.rs:15-16). `get_string` goes through `get_value`, then `TryFrom`: REG_SZ and REG_EXPAND_SZ, with trailing NULs trimmed (value.rs:73-79, 144-150).
  - So a crate-written value (`set_string` writes a NUL-terminated pcwstr, key.rs:78-80) reads back byte-equal to the render.
  - Executed: an absent value and an absent key under HKCU both give HRESULT 0x80070002, which the plan maps to `Ok(None)`.
  - A wrong type gives `invalid_data`, which the plan maps to Err, so no write happens.
- **Windows enabled/disabled.**
  - `is_enabled` is `(HKLM_reg || HKCU_reg) && approved(HKLM) && approved(HKCU)` (windows.rs:145-154), so a disable in either hive classifies as Disabled.
  - An HKLM-only value gives HKCU `stored` = None and so Absent: no HKCU value is created (S4).
- **The protocol.**
  - Phase 1 runs `classify` and then `decide` with all probes, unlocked.
  - Phase 2, under `apply`, re-reads both values. Because `render` is injective, `r2 == r1 == Target(c)` means the stored bytes and the enabled state are unchanged. Only then does `enable()` run, followed by a fresh read-back.
  - A toggle that lands between the phases is caught:
    - toggled on: `r2 = Target(current) != r1`;
    - toggled off: `r2 = Absent`;
    - disabled: `r2 = Disabled`.
  - `desktop_login_set` takes the same mutex (login_launch.rs:273-275) and holds no other lock. `repair_entry` takes only `serial`. Neither side nests locks, so there is no lock-order deadlock.
  - Poison is handled with `into_inner` on both sides. `panic = "unwind"` is required by Cargo.toml:92-93, so a panic in the repair thread cannot abort startup.
  - The probe-to-lock window (restore race) is a stated accepted risk. The external-disable race is E2.
- **Cross-process.**
  - A second copy started during the repair exits in single-instance before setup (lib.rs:980-990).
  - The trampoline parent exits before the builder (lib.rs:941-942; login_launch.rs:149-154).
- **Mutants against the stated tests.**
  - Killed by a named row that asserts an outcome or the log: M1, M2, M3, M4, M5, M6, M8, M9, M10, M11 (T-R5 (g) and (h) build the Target directly), M12, M13, M14, M15 (the toggled row; without the check, `enable` appears in the log), M16 (the probe's lock-free assertion), M17, M23, M24 and M25.
  - Text needles: M18, M19 and M22.
  - Local only: M21, as stated.
  - M7 is the exception (E1).
- **Wiring.**
  - The setup position after `desktop_shell::setup(app.handle());` exists (lib.rs:1014-1017).
  - The T-L6 needles stay valid: `login_launch::repair_at_start(` does not contain `login_launch::at_start()`, and the first `#[cfg(desktop)]\n    {` is still the builder block.
  - `appimage_register::run` does not touch autostart (grep: only `APPIMAGE` at appimage_register.rs:112).
- **Dependencies.**
  - windows-registry 0.6.1 is locked (Cargo.lock:6033-6035), alongside 0.101.0 at :6044.
  - Cargo.toml has no existing `cfg(windows)` dependency table.
  - No src-tauri test, script or workflow reads Cargo.toml or Cargo.lock as text (grep: 0 matches), so T-R13 is the only text reader of Cargo.toml.
- **Records.**
  - Issue #2668 is OPEN, and its binding text matches PLAN.md R1/R2.
  - MC-14790 and MC-14791 are both `Kind: scope cut` (Maintainer-Context.md:59838-59846). MC-14790 is not cited as a spec; this ticket builds its deferred part. The MC-14791 literal false is unchanged (I4, T-L7).
  - Ruling 1 (leftovers harmless) and ruling 2 (the `=0.6.1` direct dependency) are as stated in the brief.

## Non-blocking improvements

- **N1. Inherited `APPIMAGE` gives a wrong `current`.** This is pre-existing in `entry_path`; folding it in is recommended.
  - **The mechanism.** The AppImage runtime exports `APPIMAGE` and `APPDIR`, and every descendant process inherits them. A non-AppImage RisuTanium build (a deb or tarball) started from an AppImage-packaged terminal or launcher sees another program's `APPIMAGE`. `entry_path` (login_launch.rs:184-190) then returns that other program's file.
  - **Tauri only warns about this.** tauri-utils-2.10.1 lib.rs:297-314 checks that `current_exe` lies under `$TMPDIR/.mount_` and only logs a warning when it does not.
  - **Why it matters here.** The manual toggle has the same defect, but the repair would apply it unattended, provided the old entry's target is also missing. The login start would then launch the foreign AppImage with `--autostart`.
  - **Fix.** In `current_entry_path`, use `APPIMAGE` only when `current_exe` starts with `APPDIR` (or the `.mount_` prefix), plus one `entry_path` table row.
  - **Benefit and cost.** It removes a wrong-program entry. The cost is about 3 lines and 1 test row.
  - **Not a finding.** The binding rule does not cover the provenance of `current`, and the path is rare. The fork has no Linux users yet.
- **N2. T-L8 needle.** T-L8 rejects any production text containing `::System`, which also matches `std::time::SystemTime`. The coder should avoid that path spelling in new production code, or the test will fail spuriously.

## Simpler path (advisory, MC-777)

- **None found beyond what r2 adopted.** The forward render plus byte equality is the minimal mechanism for "ours, as written".
- **The two-phase lock adds little.** It is a few lines and exists only so that a slow probe never holds the toggle mutex.
- **Alternatives considered:**
  - persisting the last-written path in app data: rejected, it adds persisted state;
  - shelling out to `reg query` instead of the direct `windows-registry` dependency: rejected, it is worse.

## Maintainer questions

None.

## Rebuttals from the previous round

None. The plan accepted F1 (closure a), E1-E4, N1 and N2 without rebuttal.

## Evidence

- **Plan and prior review.** `PLAN.md` r2 and `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\gate1-r1.md`.
- **Worktree source read.**
  - `src-tauri/src/login_launch.rs:1-300` and `:600-645`;
  - `src-tauri/src/lib.rs:930-1024` and `:1258-1269`;
  - Cargo.toml (grep of targets, pins and the panic note);
  - Cargo.lock (grep of windows-registry);
  - `appimage_register.rs` (grep).
  - `git status --short`: only `?? Agents/stages/2668/`. HEAD 26b1065e2.
- **Crate source read**, under `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\`:
  - auto-launch-0.6.1 `src/windows_command_line.rs` (full), `src/linux.rs` (full) and `src/windows.rs:1-195`;
  - windows-registry-0.6.1 `src/key.rs:10-169` and `src/value.rs` (TryFrom and trim);
  - tauri-utils-2.10.1 `src/lib.rs:270-315`.
- **Records.** `gh issue view 2668` and `gh issue view 2698` (`--repo yor42/RisuTanium`), plus the worktree Maintainer-Context MC-14790 and MC-14791.
- **EXECUTED, Windows 11 host, cargo/rustc 1.98.1.**
  - Scratch crate `r2probe` (release build): copies the crate's `quote_xdg_exec_argument` verbatim, together with the Linux render and the plan's lenient candidate decoder as specified. Output:

    `strings=271453 collisions=0 roundtrip_fail=0 mutated=825145 accepted_wrong=0`

    followed by `crate table ok`.

    The `accepted_wrong` count is a weak secondary check. The load-bearing result is `collisions=0`, together with the prefix-free argument above.
  - Scratch crate `r2reg` (windows-registry =0.6.1, offline, read-only HKCU). Output:
    - `absent value: Err code=0x80070002`
    - `absent key: Err code=0x80070002`
    - `try_lock while held on same thread is_err=true`
    - `try_lock when free is_err=false`
- **Reasoning only (NOT EXECUTED).**
  - The E2 external-disable race.
  - N1 (`APPIMAGE` inheritance).
  - Whether Explorer expands `%` in a REG_SZ Run value.
  - The E3 compile issue.
- **Not run.** No repository test, mutant, `cargo test` or `pnpm check` was run. This is Gate 1 and no implementation exists yet.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\gate1-r2.md` (this file).
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\r2probe\` (scratch crate: Cargo.toml, src/main.rs, target/).
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\r2reg\` (scratch crate: Cargo.toml, src/main.rs, target/).
- `C:\Users\yor42\AppData\Local\Temp\risu-loginrepair\issue-r2.json` (issue body dump).

No repository file, git or index operation was performed.
