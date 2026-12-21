# File tools PC rows W1-W7 (#2511, PR #2568) and P1-P6 (#2412, PR #2509), 2026-12-22

Docs only. Diagnostic run of the production `folder_fs` code (RealFs, RealOps, `Policy::host()`) on real NTFS, Windows 11 Pro 26H2 (10.0.26300), cargo/rustc 1.98.1.

## What was run, on what

| Item | Detail |
|---|---|
| Code | Head of PR #2568 `230a6908569bc2a435f2c76a0854aaea64b6cb84` (it contains #2509). #2568 was still open when run, so this is the PR head, not `origin/main`. |
| Harness | A scratch test module `pcrows_tests.rs` plus one `mod` line in a non-git export of `src-tauri` at that commit (empty `dist`, nine test fixtures extracted from the same commit). 13 tests, 120 observation lines, never committed. It never hard-asserts, so each mismatch is evidence. Driven through the same `Ctx` rigs as `command_tests.rs` and `sync_fence_tests.rs` (real roots file, grants and sync record). |
| Data | Synthetic trees under `%TEMP%\pcrows-ft\data` only. The Local\Google row used a stand-in `fake-users\Synthetic Long Profile\AppData\Local\...`. No real user folder, AppData, browser profile, key or network was touched. |
| 8.3 | Generation is on for the `%TEMP%` volume: `SYNTHE~1`, `MICROS~1`, `VAULT~1.KDB`, `LONGNA~1.TXT`, `USERDA~1`, `PASSWO~1`. `Google` fits 8.3 and has no alias. |
| Cleanup | Junctions W3 and P1 removed with `rmdir` (target files proved intact). Drive `L:` substed twice (W6, P4) and removed each time (bare `subst` empty). No process left. Main checkout `git status` identical before and after (71 lines). Raw output stays in `%TEMP%\pcrows-ft\out\` (`results.md`, `cargo-out.txt`). |

## Verdicts

| Row | Verdict | Evidence (observed) |
|---|---|---|
| W1 8.3 file name | PASS | `vault.kdbx` answers `floor`; `VAULT~1.KDB` answers `not-exact`, 0 bytes. Control `longnamedfile.txt` reads, `LONGNA~1.TXT` answers `not-exact`. |
| W2 case variants | PASS | `GOOGLE/CHROME/User Data/x`, `Google/...`, `google/chrome/user data/x` all `floor` (read, list, walk). Controls `Google/Photos`, `Google/Chromebook`, `myGoogle/Chrome` read OK. |
| W3 junction | PASS (see note 1) | Read through the junction `link`, empty bytes; list of the junction `Link`; walk omits it; the target file survives `rmdir`. |
| W4 pick, 8.3 and case | PASS | Pick of `...\SYNTHE~1\AppData\Local\Google`, the long spelling, and upper and lower case: `FloorDir`. `Microsoft` and `MICROS~1`: `FloorDir`. `Google\Chrome` and below: `FloorDir`. Control `Google\Photos` picks. |
| W5 pick Local, list Google | PASS | Pick of the Local stand-in `Ok`; list of `Google` omits `Chrome`, lists `Other` and `Photos`; list of `Microsoft` omits `Edge`. |
| W6 subst | PASS | `subst L:` to `...\Google`: pick `L:\Chrome` `FloorDir`, `L:\Chrome\User Data` `FloorDir`, `L:\` `FloorDir`; control `L:\Photos` picks (canonical path resolved through the mapping). |
| W7 8.3 of floored dirs | PASS | `MICROS~1/Edge/User Data/x`, `MICROS~1/Edge/USERDA~1/x`, `PASSWO~1/secret.gpg`: `not-exact`, empty bytes. Long spellings: `floor`. |
| P1 junction to the sync folder | PASS (see note 1) | Read through the junction `link`, no content; pick of the junction path `SyncFolder`; walk omits it; the sync folder is intact. |
| P2 8.3 of the sync folder | PASS | Pick of the alias and of the long name: `SyncFolder`. Read via alias `not-exact`, via long name `sync-folder`, no content. |
| P3 case variant and case-only rename | PASS | Upper-case pick and reads `sync-folder`. After renaming the folder to lower case, picks of both spellings and reads still `sync-folder`. List and walk of the parent omit it. |
| P4 subst of the sync folder | PASS for the pick; read leg not reachable (see note 2) | Pick of `L:\` and `L:\sub`: `SyncFolder`. |
| P5 `\localhost\C$` | INCONCLUSIVE as a fence test; diagnostic recorded | The admin share is reachable. The pick answered `ThisPc` (the app refuses network-style paths first), so the sync fence was not exercised by that spelling. |
| P6 end to end from a bound parent | PASS | List of the parent omits the sync folder; reads `sync-folder`; walk omits it; write, delete and both moves in and out answer `SyncFolder`; the sync folder is untouched; a control write beside it works. |

Net: no FAIL. Two earlier "mismatches" are an expectation error, not a defect.

## Notes

1. The plan wording for W3 and P1 said list "skips" a junction. By design (`walk.rs` `Kind::Link`) list returns a junction as an entry with `link: true`, size 0 and no target, and every read, list-into and walk answers `link` or omits it. The harness printed this as MISMATCH against the plan wording; the code reading and the observed behaviour agree, and no content or target path leaks. No issue filed.
2. P4: the pick of `L:\` is refused, so the root is never consented and a read through it answers `not-consented`. Refusal is the intended outcome; the read leg is therefore vacuous.
3. P5: the `\localhost\X$` spelling is stopped by `ThisPc` before the fence. Whether the fence also catches that spelling (it needs SMB to report the same file id, F17) is unobserved. Not a defect; it is the diagnostic the plan marked "diagnostic only".
4. Limits: a harness at the `Ctx` level, not the app UI or native folder dialog. The pick text for straddle roots (MC-14601) and the Flatpak Firefox spelling are not part of these rows. Real `AppData\Local\Google` was never touched, by design.

## Owed rows

None for #2511 (W1-W7) and #2412 (P1-P6). P2411's PC rows P1-P8 in `Agents/stages/2411/STAGE_HANDOFF.md` are a different ticket and were not run here. #2555 tracks Note 9 device rows, not these.
