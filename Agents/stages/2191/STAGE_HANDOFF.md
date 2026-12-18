# #2191 stage handoff: D1-1a, native memory authority for folder grants

Campaign: Hybrid Assistant v2 (#2150), D1 stage table in `Agents/stages/hybrid-v2/D1-DESIGN.md` (section 13). Next stage: D1-1b (persistence and identity). It starts only after this PR merges (serialized on `roots.rs`) and after the maintainer is asked (MC-3621, MC-3622).

## Completed
- PR from `claude/d11a`, closes #2191, refs #2150. The PR records its number and head SHA.
- Native in-memory grant registry `src-tauri/src/folder_fs/grants.rs`: grants (Session, Once), claims (at most 4, TTL 10 minutes, oldest evicted), runs (at most 32, 32 grants per open), opaque handles (32 lower hex). Both locks are taken only through `with_both` (RootsLock, then GrantsLock). Nothing is persisted: `remembered` answers `not-saved`.
- Ten new IPC commands of design section 2 (`folder_grant_pick`, `folder_grant_create`, `folder_grant_narrow`, `folder_grant_revoke`, `folder_grants_revoke_subject`, `folder_grants_revoke_all`, `folder_grants_list`, `folder_run_open`, `folder_run_close`, `folder_page_reset`), registered in `lib.rs`; Android and web answer `folder-unsupported`.
- The eight existing folder commands take exactly one of `root` or `handle`. Root-path behaviour, codes and write-record fingerprint bytes are unchanged; `handle` is part of the write fingerprint.
- Once budget in `src-tauri/src/folder_fs/arming.rs`: `ArmingFs` forwards the `FolderWriteFs` seam and arms at the first call of a mutating primitive; an owning guard taken at step 4 settles across step 5 (`check_root`) and the body, only on `InFlight(this token)` of the same Once grant. A panic counts as armed.
- String overlap on both picks against `FolderRoots::canons()` (new) and every grant root, with the D-16 same-subject replace rule. Windows grant candidates outside `\\?\X:\` are `unusable` (`FolderFs::grant_class` seam with a fake override).
- 9 new codes (29 total) and the TS twin `FOLDER_CODES` in `folderBackend.ts`, checked against the Rust `as_str` arms by T1.

## Decisions (Agents/mc/d11a.md)
- MC-12800: grants work on every desktop build. Non-Windows desktop is outside ruling 8's acceptance; two Unix mount points or bind mounts of one export answer No at overlap (residual).
- MC-12801: a refused `folder_grant_create` keeps its claim; only success consumes it.
- MC-12802: Linux case-insensitive mounts (`fold: false`) are part of the same residual until D1-1b's identity match.
- Gate 1 ambiguities settled: a malformed handle is `bad-handle`; `undo: true` exempts only the Once-of-another-run clause, never a foreign subject (an undo run on a live Once grant of another run may make right-free, budget-free changes, as D-04 and design rule 7 allow).

## Tests and evidence (Windows 11 26300, rustc 1.98.1)
- `cargo test --lib -- folder_fs`: base 135 existing, branch 203 passed, 0 failed (68 new tests in `grant_tests.rs`). Existing suites changed in type shape only (Ctx literal, `root`/`handle` fields, 9 wire strings appended).
- `cargo check --all-targets`: no new warnings (the base `fake.rs Fail::Mark` warning is gone because a test now uses it).
- Windows-only: N12b (real 8.3 name and junction), N28w (class of non-`\\?\X:\` canons); both ran here, not skipped. Unix-only: N28u; first run in Linux CI.
- Mutants (scratch copies only): 53 plan mutants killed, 0 survived; Gate 2 r1's own mutants G1, G2, G3, G5, G8 survived and were then killed by four added tests; G4 and G6 judged equivalent. Not executed: M48 (TS twin; covered by T1's exact compare and a tsc check by the Gate 2 reviewer) and M99 (Unix; owed to Linux CI).
- vitest `folderBackend.test.ts` 51/51; svelte-check 0 errors.
- Gate 1: r1 REJECT (Once guard did not cover step 5), r2 EDITORIAL. Gate 2: r1 REJECT (test gaps only, no production defect), r2 APPROVE.

## Binding for D1-1b
- Persistence (section 5) is new in D1-1b: the grants file through `held_file.rs`, with the three caller duties of `Agents/stages/2185/STAGE_HANDOFF.md`. Weigh the `HeldFile` type that owns the hold for both files there.
- `folder_grants_list.store` is always `"missing"` and `kept` always `true` in D1-1a; `folder_grants_revoke_all` never answers `io` yet. D1-1b changes all three.
- Identity (`dir_ident`, chains, `same_dir`, Yes-only match, protected-root bonus, revalidation) and the `drive_type` class seam replace the D1-1a string-only class rule; Network grant candidates stay `unusable` until D1-1c.
- Carry-over items E4-a..E4-e and D-29 from D1-DESIGN.md go to D1-1c's plan packet unchanged; E4-f is settled by MC-12800.

## Leftovers
- M99 (Unix class rule) kill owed to Linux CI.
- Once a Once grant is consumed, `remove_temp` through its handle answers `grant-expired`; the write body removes its own temp on failure (design consequence, noted by Gate 2).
- A malformed `folder_grant_create` argument shape is a Tauri decode non-code, as for existing commands (TS reads `io`).
