STATUS: DONE

# sync5 fix1: remediation of PR 1 after Gate 2 round 1

## Summary
- All brief items are done, item 6 included. No test showed a production defect, and no production behaviour changed.
- Rust `sync_folder`: 473 passed, 1 failed (the known `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`), 1 ignored.
- All 28 files in `src/ts/drive/sync/tests`: 1025 passed.
- All 20 TypeScript survivors now turn a test red by an assertion. The two Rust survivor rows (P1, P2) are argued, not run against a mutant.

## Per item

### 1. F1
- `pull.rs`: extracted `parse_pull_begin` and `parse_committing`. `run_pull_begin` and `run_pull_committing` call them. Same checks, same order.
- `tests_vectors.rs` `consume_ts_s5`: every `pullBegin` and `pullCommitting` body now goes through these.
- `syncVectors.test.ts`: `s('x')` changed to `s('o')` in the choice and in the committing body.
- Red cases (`should_panic`, both pass): `s5n_bodies_the_consumer_refuses_a_pull_begin_over_of_an_unknown_phase`, `s5n_bodies_the_consumer_refuses_a_pull_committing_id_outside_the_alphabet`.
- Also observed: before the TS regeneration, `s5n_bodies_rust_parses_the_committed_page_bodies` failed on the old committed `x` body with `a pull_committing body in its bounds`.

### 2. F2, comments
- All five corrected: `base.rs` module doc, `run_pull_advance`, `edit_pull`, `run_base_read`, `syncNative.ts` `pullCommitting`.
- One more of the same kind, comment only: the `PullCommitting` interface doc in `syncNative.ts` now names the superseded ids.

### 3. Fake leniency (`syncNativeFake.ts`; tests in `syncNativePull.test.ts`, new describe "S5 (fake half)...")
| Verdict item | Change | Test |
|---|---|---|
| 1 | `pendingOids` cleared in `replaceDamaged` and `pullAdvance` | "a begin over a damaged record names no pack..." and "an advance that leaves the choice's push without packs..." |
| 2 | `repairBegin` uses `stopStale`, then the phase; it no longer creates a record | "repairBegin stops at a newer view and at a damaged record..." |
| 3 | `viewNewer` counts an intact root with a later body version; `view().newer` and `pushViewOf` use it | "an intact root whose body is a later version..." |
| 4 | `pushBegin` and `pullBegin` refuse a snapId outside the alphabet | "a begin of a snapId outside the id alphabet is bad-request"; DS56 |
| 5 | `seen` noted over an unwritable record is dropped by the next session | "sightings over a damaged record start again in every run" |
| 6 (done) | `view()` snapshots roots and the newer index; the begins, the stale stop and `recover` read the snapshot | "the begins judge the roots and indexes of the last view..." |
| 7 | the body, including over without choice and a push `over` on a push, is judged before the view. The rule is asked from `pushBeginRefusal` over no record | "an over without a choice is bad-request before the view is looked for"; DS53 |

- Item 6 cost: about 10 fake lines, plus 2 `view()` calls in one older test ("every new command stops on a newer or unreadable record...").
- With the reviewed fake and the new tests (scratch copy): the 8 new fake tests all fail, 73 others pass.

### 4. Survivors
Rust:
- P1 (ms4c): new `s5n_overpush_a_failed_write_keeps_the_record_and_the_stage`. Argument: with the stage removed before the write, the failed `.json` write leaves the stage gone, so `assert_eq!(bytes_and_stages(&rig), before)` fails. Not run against a mutant.
- P2 (ms72b): added `assert!(record_json(&rig)["pending"].get("supersedes").is_none())`. Argument: a stored `[]` makes the member present. Not run against a mutant.

TypeScript: new `rust.s5.decisions` states DS49 to DS58, answered by the real Rust commands. No hand-written P3 to P5 rows were needed, and `baseRecord.test.ts` is unchanged in this round.

States:
- DS49: newer view over a pull pending.
- DS50: damaged record, newer view, root `s` present.
- DS51: damaged record, root `s` present.
- DS52: push with choice and a competing tip.
- DS53: session without a view (`after: "no-view"`).
- DS54: non-object choice at the advance.
- DS55: no record.
- DS56: bodies outside their bounds.
- DS57: unreadable root bodies.
- DS58: 64 held entries.

| Mutant | Red in (all assertion failures) | Result (3 files, 323 tests) |
|---|---|---|
| x_stopstale | DS53; "a session without a run view..." | 2 failed |
| f_pb_body | DS51, DS53, DS56; 2 fake tests | 5 failed |
| f_pb_bad-request (see note) | DS51, DS53; over-without-choice test | 3 failed |
| f_pull_body | DS56; snapId test | 2 failed |
| f_pull_overview | DS53 | 1 failed |
| f_pull_newer | DS49, DS50 | 2 failed |
| f_pull_base-damaged | DS51 | 1 failed |
| f_commit_supersedes | DS56 | 1 failed |
| f_landed_mark | DS56 | 1 failed |
| f_choice_order | DS55, DS56 | 2 failed |
| f_held_body | DS56 | 1 failed |
| f_held_order | DS55, DS56 | 2 failed |
| f_held_cap | DS58 | 1 failed |
| f_adv_shape | DS54 | 1 failed |
| f_pub_body | DS57 | 1 failed |
| s_push_body_over | DS51, DS53, both-classifiers test, over-without-choice test | 4 failed |
| s_push_damaged_newer | DS50, both-classifiers test | 2 failed |
| s_push_choice_ff | DS52, both-classifiers test | 2 failed |
| s_push_ff_needs | DS52, both-classifiers test | 2 failed |
| s_pull_over_root | DS50, DS51, both-classifiers test | 3 failed |
| none (baseline) | - | 323 passed |

Note on f_pb_bad-request: after item 7 the fake takes the classifier's `bad-request` at the new body check, so the mutant was re-applied at that site. The later classifier call can no longer be the first to answer `bad-request`.

The "both classifiers" test skips the no-view state and DS56, because the classifiers judge neither a missing view nor body bounds.

### 5. Improvements
- S5N-READ: new `s5n_read_a_frozen_pull_record_keeps_its_bytes`. It holds a literal of frozen record 2 in writer member order, asserts that the literal equals the frozen record, and that decode then serialize returns the same bytes.
- `run_begin` and `PushMachine::begin` are `#[cfg(test)]`.
- "a session without a run view..." moved to the new S5 fake describe.

## Production code changed in this round
- `pull.rs`: the two parse functions (extraction) and the `edit_pull` and `run_pull_advance` doc comments.
- `push.rs`: `#[cfg(test)]` on `run_begin` and `PushMachine::begin`; the `begin_with` and `run_base_read` doc comments.
- `base.rs`: module doc only.
- `syncNative.ts`: two comments.

## Vectors
Compared with `sync5/fix1/syncVectors.before.json`:
- Only `rust.s5` and `ts.s5` differ.
- `rust.s5.decisions`: 27 to 37 cases, the old 27 identical, DS49 to DS58 added. Records 43 to 49, the old prefix identical. `replies` identical.
- `ts.s5.bodies`: same counts. Changed cases (index from 0): `pushBegin` 1 and 2, `pullBegin` 1, `pullCommitting` 1. These are the `x` to `o` id.

## Commands and final results
- `bash .../sync5/compile1.sh`, twice (the second after a fixture id fix, `z` is not in the alphabet): exit 0. One warning, unused imports in `src\saf_tree\key.rs`, a file not touched here.
- `SYNC_VECTORS_WRITE=1 <exe> sync_folder::tests_vectors::s2_vec_rust_producer`: 1 passed. JSON converted to CRLF.
- `SYNC_VECTORS_WRITE=1 node node_modules/vitest/vitest.mjs run .../syncVectors.test.ts -t "ts section" --maxWorkers=2`: 2 passed, 192 skipped. JSON converted to CRLF.
- `<exe> sync_folder --test-threads=2`: 473 passed, 1 known failure, 1 ignored (log `sync5/fix1/rust_full.log`).
- All 28 sync vitest files in batches of 5: 104, 216, 62, 312, 117 and 214 passed (log `sync5/fix1/vt_all.log`).
- Mutants: `sync5/fix1/gate2.mjs`, `sync5/fix1/run_ts.sh`, logs in `sync5/fix1/logs`.
- `git diff --check`: clean. No bare LF in any changed file.
- No run crashed or ran out of memory.

## Size against HEAD
6,006 added, 273 removed: production 1,005 added, tests 2,642, JSON 2,359.

## Not run
`pnpm check`, any build, clippy, the full suite, native or device checks. A non-test Rust build was not compiled, so the two new `#[cfg(test)]` attributes are checked only by search (all callers are test modules). PR CI covers this.

## Noticed, not changed (outside the listed items)
1. The fake's `pullDrop` does not clear `pendingOids` (same class as item 1; by reading, Rust would answer `need` true there).
2. `consume_ts_s5` still checks `pullLanded` bodies by serde only, not the `mark` token rule of `run_pull_landed` (same class as F1, not in its closure condition).
3. The fake does not model `stop_writes` after `newer`; by reading, it only stops the flush of view state.

## Pre-existing edits
The whole PR 1 diff was kept. No git writes. The scratch copy's `node_modules` junction was recreated for the mutant run and then removed as a junction only; the main checkout's `node_modules` is intact.
