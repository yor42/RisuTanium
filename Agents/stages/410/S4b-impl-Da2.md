STATUS: DONE (Rust half); TS consumer fails as expected, TS half is a later dispatch

# S4b-D Da2 result

## Changes (CRLF preserved; push.rs CR=LF=2007)
- push.rs `run_base_read`: `summary` is `let mut`; after the json! block, `if let Some(owed) = file.flush_owed { summary["flushOwed"] = json!(owed) }`. Member absent when None; `Some(false)` shown as false. About 5 lines.
- tests_vectors.rs `s4b_lenient_base_read_replies_decode_each_arm_as_the_plan_states`: asserts flushOwedTrue -> flushOwed true, flushOwedFalse -> false, s4aFalse and committed carry no member (the decode rows existed from Da; only these assertions are new).
- syncVectors.json regenerated once (SYNC_VECTORS_WRITE=1 on s2_vec_rust_producer_regenerates_the_committed_section), CRLF restored (CR=LF=2576, no BOM), then plain runs.
- tests_base.rs, tests_pull.rs: no change needed (their FLUSHOWED-R rows already assert the record file).

## Red-before-green (honest note)
The baseRead arms (flushOwedTrue/False/Bad) are generated live by the producer's own code, so the new assertions cannot be red once push.rs is edited; I had edited push.rs before running. The red equivalent is the mapped-wrong mutant below (omit when Some = the pre-change behaviour), which fails the new rows.

## Regeneration diff (decoded HEAD vs working, scratchDa2\cmp3.js; table indices resolved to decoded records)
rust.s4a: `replies`, `limits`, `folderCases`, decisions other members: identical. Cases 13 -> 13. Raw record-table indices shift (table 14 -> 16 entries) because new decoded records are distinct. 5 changed decoded paths of 146, each ONLY gaining `"flushOwed": true`:
1. rust.s4a/decisions/cases/3/pullDrop/record (DS4)
2. rust.s4a/decisions/cases/4/pullDrop/record (DS5)
3. rust.s4a/decisions/cases/5/pullDrop/record (DS6)
4. rust.s4a/decisions/cases/12/state/record (DS13 state, ds(13) uses drop_pull)
5. rust.s4a/decisions/cases/12/pullBegin/record (DS13 pullBegin reply: a record read after the drop; same one-member change). Beyond the two the brief named; flag for the ruling (same cause: ds(13) is post-drop).
ts section and all other rust members (not s4a/s4b) identical; rust.s4b.frozen identical.

## Commands
cwd src-tauri, CARGO_TARGET_DIR=scratchDa2\target:
- `cargo test --lib --locked s4bd_` -> 22 passed, 0 failed
- `cargo test --lib --locked s4b_` -> 31 passed, 0 failed
- `cargo test --lib --locked sync_folder` -> 432 passed, 1 failed, 1 ignored; the failure is the known s4a_vec_the_consumer_takes_a_section_in_the_documented_shape
- worktree root `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncVectors.test.ts` -> 11 failed, 87 passed. All failures are TS-consumer expectations of the old vectors, no TS edited:
  - S4a-VEC DS13 state record, DS4/DS5/DS6 pullDrop record, DS13 pullBegin record: deep-equal of the page's decoded base_read (no flushOwed) vs Rust summary (flushOwed true) - 5 tests.
  - S4b-VEC: table-reference/size test (11 vs 8 records), DS15 and DS19 command rows (pullDrop record mismatch), baseRead "the eight the plan names" (11 arms vs 8), decode arm flushOwedTrue ("match object undefined": no TS record member yet), text-vs-reply leniency arm flushOwedBad (TS reader says ok, Rust damaged).
  - These need the TS readBase flushOwed member and the DS22/22b/23 + flush/flushPlan consumers (TS half).

## Mutants (scratch mirror scratchDa\mir, refreshed from the worktree; SYNC_VECTORS_WRITE unset; mirror push.rs restored after)
Filter s4b_lenient_base_read:
- MUT-omit-when-Some (`file.flush_owed.filter(|_| false)`): killed by s4b_lenient_base_read_replies_decode_each_arm_as_the_plan_states.
- MUT-emit-when-None (`Some(file.flush_owed.unwrap_or(false))`): killed by the same test.
(Unmutated baseline equals the s4b_ run above, green.)

## Assumptions / open
- Ruling needed to accept DS13 pullBegin record (path 5) as an allowed change.
- Hand-off: no git writes; no files outside the five named were touched (plus the push.rs and test edits above).
