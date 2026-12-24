STATUS: DONE

## Summary
PR 1 of #2585 is complete in the worktree, uncommitted. `sync_folder`: 469 pass, 1 fails (`s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`, which also fails on main on this PC, per the brief), 1 ignored. Every test file in `src/ts/drive/sync/tests` passes. `rust.s5` and `ts.s5` are generated; old vector sections are unchanged.
Not run: `pnpm check` (forbidden in this dispatch, so TypeScript types are UNCHECKED), build, non-test cargo build/clippy, mutants.
No production code changed in this dispatch. No git writes.

## Rust: the 16 rows (all test defects)
| Rows | Cause | Fix |
|---|---|---|
| `tests_pull`: `s5n_advances_a_choice_of_any_other_shape...`, `s5n_mark_a_begin...`, `s5n_overpull_a_push_over...`, `s5n_overpush_refusals...`, `s5n_supersedes_a_pull...` | ids built from `w`, `x`, `y`, outside `0-9a-v` | `o`, `p` (same meaning: an id that names nothing) |
| `tests_push`: `s5n_supersedes_a_push...` | same | `o`, `p` |
| `tests_vectors`: `s2_vec_rust_*` (3), `s5n_bodies_*` (3), `s5n_vec_rust_*` (2) | the `s5` section and the documented bodies used `x` | `o` |
| `s5n_damaged_a_newer_an_unreadable...` (`busy`) | `rig.open()` while an earlier session still held the run | `rig.sessions.revoke_on_reload()` before it, as `viewed` does |
| `tests_view`: `s5n_view_answers_when...` (`newer` for `damaged`) | flip at byte 100 of a short root wraps into the header | flip at `HEADER_LEN` (first body byte) |

No assertion or expected code was weakened or changed. The `s5n_vec` expected-answer table passed as 1a wrote it (the producer test asserts it).

Added: `s5n_bodies_rust_parses_the_committed_page_bodies` (`tests_vectors.rs`), passing against the committed `ts.s5`. It reads the file at run time, so no recompile is needed after a vector write.

## TypeScript: fake and fixtures
- `syncNativeFake.ts`: `pushBegin` needs a run view in every case; `repairBegin` needs one too.
- `syncPushRows.test.ts`: a view in `beginPull` and twice in S4b-PUSHGATE.
- `syncSession.test.ts`: `view(1)` in the S4b-1 and S4b-D tests.
- `syncPullRows.test.ts`: new helper `beginPushBeforeTheRoots` (takes the fake's roots away, runs the real `view` and `pushBegin`, puts them back), used by the "root is (not) in the view" tests; no hand-planted pending. A view added before `pushBegin` with choice and before K6's `pullDrop`.
- `syncNativePull.test.ts`: new test "a session without a run view begins no push and no repair" (added so the fake's rule has a test of its own).
- `syncPush.test.ts`, `syncRecovery.test.ts`: needed no change.

Observation, not changed: the fake's `repairBegin` still differs from Rust in two smaller ways (it does not stop on a newer VIEW, and checks the phase before the record).

## Commands and results
- `bash .../sync5/compile1.sh` (background): compile exit 0. One warning, `saf_tree\key.rs` unused imports (untouched file). Binary `cargo-target-sync5/debug/deps/alib-16a1be278432d1bf.exe`.
- `SYNC_VECTORS_WRITE=1 <exe> sync_folder::tests_vectors::s2_vec_rust_producer`: 1 passed; JSON converted to CRLF.
- `<exe> sync_folder --test-threads=2`: 469 passed, 1 failed (the pre-existing row), 1 ignored. Log `sync5/impl1a/test2.log`. Run after the last Rust edit and both vector writes.
- `SYNC_VECTORS_WRITE=1 vitest syncVectors.test.ts -t "ts section"`: 2 passed, 172 skipped by the filter; CRLF. The `-t` filter limited the write run to the producer (deviation from "the file alone"); the full file ran afterwards.
- `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, last result per file, 28 of 28 files:
  - syncPush, syncRecovery, syncPushRows, syncPullRows, syncSession: 262/262
  - portable, pullClasses, pullCommit, pullCommitHold.svelte, pullDurability: 204/204
  - syncNativePull, pullRecovery, pullTree, pullWriteSet, snapshotRoot: 150/150
  - stateDigest, syncDet, syncKeys, syncPull, syncPullRows: 233/233
  - syncSides, syncTable, syncView, tips: 51/51
  - syncVectors, baseRecord: 222/222 (after `rust.s5`)
  - syncNativePull again, after `rust.s5` (it reads the vectors): 73/73
  - buckets, inlayPlain, localState: passed in the batch with baseRecord and syncNativePull (whose one failure then was my new test's own ordering mistake, fixed)
- `git diff --check`: clean. Edited files checked are CRLF on every line. No `any` added.

## Old vectors identical
Against `sync5/impl1a/syncVectors.before.json`, parsed comparison: `rust` 11 old sections, 0 differing, added `s5`; `ts` 9 old sections, 0 differing, added `s5`. `git diff --numstat` on `syncVectors.json`: 1581 added, 0 removed.

## Added lines, 1a + 1b + 1c (`git diff --numstat`)
Production 972 (136 removed); tests 2,275 (120 removed); 3,247 without generated JSON; JSON 1,581. Total with JSON 4,828, under 5,490.

## Not run / open
- `pnpm check` and the build: for the orchestrator or PR CI.
- Mutants (MS1 to MS10, MS53, MS68, MS69, MS72, MS74 from the plan, and one removing the fake's view check): not run. No mutant was run in 1a or 1b either.
- Pre-existing edits from 1a/1b preserved; `Agents/**` untouched.
