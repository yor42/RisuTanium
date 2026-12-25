# #2585 commit 1a (#410 S5, Rust half of PR 1): PARTIAL

Worktree `C:\Projects\RisuTanium\.claude\worktrees\sync5`, branch `claude/sync5`. No git writes.

## Status in one paragraph
The code and test rows are written and the test build compiles (`cargo test --lib --locked --jobs 4 --no-run`, exit 0).
**No test has been run.** `rust.s5` has **not been generated**: `syncVectors.json` is unchanged. The test run could not
start within the slot/RAM budget (about 60 minutes of polling; free RAM mostly 10 to 13 GB, or the slot held by
`#2850 onbundo`). Until the vectors are regenerated, `s2_vec_rust_producer_regenerates_the_committed_section` and
`s5n_vec_rust_producer_...` are expected to fail on the missing section.

## Commands run
| Command | Result |
|---|---|
| `cargo test --lib --locked --jobs 4 --no-run` (slot claimed after waiting, 14.7 GB free, slot released) | exit 0, 4m41s. One warning, `saf_tree\key.rs` unused imports, a file not touched here |
| regenerate + `cargo test ... sync_folder` (second claim) | NOT STARTED, gave up: RAM under 14 GB |

No source edit was made after that compile. A non-test build (`cargo build`/clippy) was not run. No vitest, no `pnpm check`
(no TypeScript changed). No mutants run.

## Still to run
In `src-tauri`, holding the slot, with `CARGO_TARGET_DIR=C:/Users/yoonc/AppData/Local/Temp/risu-b715/cargo-target-sync5`:
1. `SYNC_VECTORS_WRITE=1 cargo test --lib --locked --jobs 4 sync_folder::tests_vectors::s2_vec_rust_producer`
2. Convert `src/ts/drive/sync/tests/syncVectors.json` back to CRLF (the writer emits LF).
3. `cargo test --lib --locked --jobs 4 sync_folder`. Known failure on this PC: `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`.
4. Old sections byte-identical: compare with `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\impl1a\syncVectors.before.json`
   (`git diff --stat` must show additions only; or drop `rust.s5` from the new file and compare).

`impl1a\heavy2.sh <log> test --lib --locked --jobs 4 sync_folder` does the slot claim, steps 1 and 3 (it gives up after 900 s).

Expected answers in the `s5n_vec` table, and a few test assumptions (a `PermissionDenied` read gives `ReadFailed`; a record
with `v: 2` reads as newer), come from reading the source and are unverified.

## Per N-item (all under `src-tauri/src/sync_folder`)
- Record members (`base.rs`): `heldSides`, `base.supersedes`, `mark`, `pending.mark`, `pending.supersedes`, `Over`, caps 64/256;
  all optional and skipped when absent.
- N25: `push.rs` `PushBeginBody`, `parse_push_begin`, `run_push_begin`, `begin_checked`, `over_preconditions`, `BeginSpec`,
  `BaseLog::begin`; stage of a replaced pull removed after the write.
- N26: `pull.rs` `run_pull_begin` with `choice`, `over`, `held`; `base.rs` `begin_pull_over`.
- N27: `base.rs` `drop_choice`; `pull.rs` `run_choice_drop`; command `sync_folder_choice_drop`.
- N28: `run_pull_landed` takes a body; `land_pull(mark)`.
- N29: `advance_pull`, `superseding_of` (`base.rs`).
- N30: `set_held`; `run_held_side`, `parse_held_body`; command `sync_folder_held_side`.
- N31: `BaseStore::replace_damaged` and `set_aside` (`base.rs`), used by both begins.
- N32: `CommittingBody.supersedes`, `commit_pull(.., supersedes)`, push `advance` stores supersedes and copies `pending.mark`.
- N33: `view.rs` `firstSeen`, `markerCopies`.
- N34: `run_pull_flush` allows held sides.
- N35: `next_phase` allows `Hash` in `Failed`; comments corrected.
- `run_base_read` adds `heldSides`, `mark`. `lib.rs` registers the two commands. `session.rs`, `stage.rs`, capability files unchanged.

## Test rows (none run)
| Row | Tests |
|---|---|
| S5N-READ | `s5n_read_the_committed_earlier_records_read_and_reserialise_unchanged`; writer-order bytes stay covered by the existing `s4a_pushrec_...` and `s4bd_flushowed_...` in `tests_base` |
| S5N-OVERPUSH | `s5n_overpush_replaces_...`, `s5n_overpush_refusals_...`, `s5n_overpush_a_stage_left_by_a_crash_...` |
| S5N-OVERPULL | `s5n_overpull_keeps_the_stage_...`, `s5n_overpull_a_failed_write_...`, `s5n_overpull_a_push_over_...` |
| S5N-CHOICEDROP | `s5n_choicedrop_removes_only_the_choice_of_a_push_pending` |
| S5N-MARK | `s5n_mark_a_landing_...`, `s5n_mark_a_begin_...`, `s5n_mark_a_replaced_or_dropped_...`, `s5n_mark_an_advance_copies_...` (tests_push) |
| S5N-ADVANCES | five `s5n_advances_*` |
| S5N-HELD | four `s5n_held_*` |
| S5N-DAMAGED | four `s5n_damaged_*` |
| S5N-SUPERSEDES | `s5n_supersedes_a_pull_...`, `s5n_supersedes_a_push_...` |
| S5N-VIEW | `s5n_view_answers_when_...` (tests_view) |
| S5N-PHASE | `s5n_phase_the_hash_pass_...` (tests_push) |
| S5N-VEC | `s5n_vec_rust_producer_...`, `s5n_vec_rust_section_is_stable_between_two_worlds` |
| S5N-BODIES | `s5n_bodies_the_consumer_takes_the_documented_shape`, `..._fails_on_an_empty_family`, `..._an_unknown_member_is_bad_request_and_writes_nothing`. The test over the committed `ts.s5` is left for 1b |

Existing tests changed for new signatures or the new contract only: `land_pull(None)`, `commit_pull(.., &[])`,
`run_pull_landed(.., b"{}")`, `BaseInfo.supersedes` literals, the two `PendingLog` test impls, and `Hash` in `Failed` in the phase table.

## Old vector sections
`syncVectors.json` is byte-identical to the pre-edit copy (`cmp`). Identity after regeneration is still to be shown (step 4).

## Size
Added lines: production 712 (base 348, pull 196, push 151, view 15, lib 2), tests 1,438; 2,150 in total, without generated
JSON. 1a alone is under the 5,490 stop-and-ask limit. All edited files are CRLF throughout.

## Deviations and choices to confirm
- `push_begin`, `pull_landed` and `held_side` take a raw JSON body with the token header, not invoke arguments. Basis: the
  plan's `{..}` notation and S5N-BODIES (bodies of N25, N28, N30; unknown member is `bad-request`).
- `over` without `choice` is `bad-request` for `push_begin` only (the plan states it there only).
- 65th entry through `held_side` is `io`; more than 64 in a begin body is `bad-request`. `entry` is a required member.
- Damaged copies are numbered from 1. A newer record or view is checked before "damaged" when `over` is present.
- `SUPERSEDES_CAP` now lives in `base.rs` (removed from `push.rs`). `BaseFile::begin_pull` is now `#[cfg(test)]` (only tests use it).
- DS24 to DS48 also have `DS32m` and `DS48b` (second states of DS32 and DS48).

## What 1b must know
- **Between 1a and 1b the page does not match the host**: `pushBegin` and `pullLanded` in `syncNative.ts` still send invoke
  arguments, so both calls would fail. Switch them to raw body plus `x-risu-token`, like `pullBegin`.
- Wire: push `{snapId, choice?, over?, held?, mark?}`; landed `{}` or `{mark}`; held `{id, entry}`; `choice_drop` is `{token}`;
  `pull_begin` adds `choice?, over?, held?`; `pull_committing` adds `supersedes?`.
- `over`: `{kind:'pull', snapId, phase}`, `{kind:'push', snapId}` (pull only) or `"damaged"`.
- `rust.s5`: `decisions.records` (hex `base_read` replies) and `decisions.cases[]` = `{name, after?, state:{record, roots, newer,
  stageDirs?}, runs:[{command, body?, outcome}]}`. `outcome` is a bare code or `{answer, record?, stageDirs?, aside?, reply?}`.
  Each run starts from a fresh copy of the state. `after` names what the same session did first (`prepared`, `published`,
  `failed-verify`, `verified`, `verified-with-mark`); see `s5_prepare` for the exact steps (a push of `d`). `replies.view`,
  `replies.flush`, `replies.baseRead`.
- `ts.s5.bodies.{pushBegin,pullBegin,pullLanded,heldSide,pullCommitting}[] = {body: hex, value}`; Rust's parsed struct, serialised,
  must equal `value` (`omittedList` and a held `at` serialise as `null`; absent optional members stay absent). Add a test that runs
  `consume_ts_s5` over `read_file()["ts"]["s5"]`.
