STATUS: DONE: 77 mutants run; 53 killed, 21 survived, 3 equivalent, 0 not run

## Summary

- No production defect found. Every survivor is a missing test row; none contradicts Rust as read.
- Plan rows MS1 to MS9, MS53, MS68, MS69 and MS74 are killed by their named rows. MS72 is killed by its named row for `base.supersedes` only; the pull-pending side is caught only by S5N-VEC.
- MS10 is the weak one: many of the fake's new refusal branches have no run that reaches them.
- The 3 rows of proposed TypeScript tests were run in the copy: they pass unmutated and turn red by assertion under every non-equivalent TypeScript survivor. The 2 Rust changes (P1, P2) were NOT compiled or run (one compile allowed).
- Worktree: untouched (hashes of its sync sources equal the ones taken at copy time).
- Shared cargo target incident, see "Environment" below.

## Baselines (no mutant)

| Run | Result |
|---|---|
| Gated exe, `sync_folder --test-threads=2` | 469 passed, 1 failed (`s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`, the known one), 1 ignored |
| Gated exe, `s5n_` | 35 passed |
| Gated TS copy: syncVectors, baseRecord, syncNativePull, syncPushRows, syncPullRows | 501/501 |
| Gated TS copy: pullClasses, pullCommit, pullCommitHold.svelte, pullDurability, pullRecovery | 216/216 |
| pullTree, pullWriteSet, syncDet, syncPull, syncPush | 78/78 |
| syncRecovery, syncSession, syncView | 44/44 |

## Commands

- Rust, in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/copy/src-tauri`: `S5_MUT=<name> C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/mutants.exe s5n_ --test-threads=2` (script `run_rust.sh`; gates in `gate_rust.mjs`).
- TypeScript, in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/copy`: `S5_MUT=<name> node node_modules/vitest/vitest.mjs run syncVectors baseRecord syncNativePull syncPushRows syncPullRows (.test.ts) --maxWorkers=2` (`run_ts.sh`; gates in `gate_ts.mjs`). Survivors also ran the other 13 files (`run_ts_rest.sh`): no further red.
- Full logs: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/logs`. "Tests red" lists for killed TypeScript mutants cover the first five files only. Rust lists cover the `s5n_` filter only.

## Rust mutants (32)

| Mutant | Plan | Change | Named row | Tests red (location: message) | Verdict |
|---|---|---|---|---|---|
| ms1 | MS1 | `pending_matches`: pull `over` ignores the phase | S5N-OVERPUSH | `s5n_overpush_refusals_write_nothing_and_delete_nothing` (tests_pull.rs:2449: assertion `left == right` failed: pending: another phase left: Ok(1); right: Err(order)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS28 left: ["ok", "ok"]; right: ["order", "order"]) | Killed |
| ms2 | MS2 | `pending_matches`: snapId not compared (pull and push arms) | S5N-OVERPUSH, OVERPULL | `s5n_overpull_a_push_over_is_taken_only_when_its_root_is_absent_or_fail` (tests_pull.rs:2530: assertion `left == right` failed: another push left: Ok(1); right: Err(order)); `s5n_overpush_refusals_write_nothing_and_delete_nothing` (tests_pull.rs:2449: assertion `left == right` failed: pending: another snapId left: Ok(1); right: Err(order)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS27 left: ["ok", "ok"]; right: ["order", "order"]) | Killed |
| ms2a | MS2 extra | snapId not compared, pull arm only | S5N-OVERPUSH | `s5n_overpush_refusals_write_nothing_and_delete_nothing` (tests_pull.rs:2449: assertion `left == right` failed: pending: another snapId left: Ok(1); right: Err(order)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS27 left: ["ok", "ok"]; right: ["order", "order"]) | Killed |
| ms2b | MS2 extra | snapId not compared, push arm only | S5N-OVERPULL | `s5n_overpull_a_push_over_is_taken_only_when_its_root_is_absent_or_fail` (tests_pull.rs:2530: assertion `left == right` failed: another push left: Ok(1); right: Err(order)) | Killed |
| ms3a | MS3a | `begin_push`: a replaced pull's packs not handed on | S5N-OVERPUSH | `s5n_overpush_replaces_the_named_pull_in_every_phase_with_a_push_that_k` (tests_pull.rs:2417: assertion `left == right` failed: pending left: Ok(0); right: Ok(1)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms3b | MS3b | `begin_push`: `flush_owed` not set | S5N-OVERPUSH | `s5n_overpush_replaces_the_named_pull_in_every_phase_with_a_push_that_k` (tests_pull.rs:2428: assertion `left == right` failed: pending left: None; right: Some(true)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms3c | MS3 extra | `begin_pull_over`: pull packs not handed on | S5N-OVERPULL | `s5n_overpull_keeps_the_stage_for_the_same_id_and_removes_it_for_anothe` (tests_pull.rs:2487: assertion `left == right` failed: pending/t left: Ok(0); right: Ok(1)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms3d | MS3 extra | `begin_pull_over`: `flush_owed` not set | S5N-OVERPULL | `s5n_overpull_keeps_the_stage_for_the_same_id_and_removes_it_for_anothe` (tests_pull.rs:2494: assertion `left == right` failed left: None; right: Some(true)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms4a | MS4a | `run_pull_begin`: stage removed before the record write | S5N-OVERPULL | `s5n_overpull_a_failed_write_keeps_the_record_and_the_stage` (tests_pull.rs:2508: assertion `left == right` failed left: (Some([123, 34, 118, 34, 58, 49, 44, 34, 102, 111, 108; right: (Some([123, 34, 118, 34, 58, 49, 44, 34, 102, 111, 10) | Killed |
| ms4b | MS4b | `run_pull_begin`: stage removed also for the same snapId | S5N-OVERPULL | `s5n_overpull_keeps_the_stage_for_the_same_id_and_removes_it_for_anothe` (tests_pull.rs:2495: assertion `left == right` failed: pending/t left: []; right: ["tttttttttttttttttttttttttt"]); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms4c | MS4 extra (N25) | `begin_checked` (push): stage removed before the write | S5N-OVERPUSH | none | SURVIVED (also the full `sync_folder`: only the known failure): test too weak, P1 |
| ms5 | MS5 | present, not failed root of a replaced push accepted | S5N-OVERPULL | `s5n_overpull_a_push_over_is_taken_only_when_its_root_is_absent_or_fail` (tests_pull.rs:2517: assertion `left == right` failed: root present left: Ok(()); right: Err(order)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS33 left: ["ok", "ok"]; right: ["order", "ok"]) | Killed |
| ms6 | MS6 | `advance_pull` clears pending although `choice.snapId` is set | S5N-ADVANCES | `s5n_advances_a_choice_with_a_snapid_leaves_its_push_pending_without_th` (tests_pull.rs:2686: the push of the choice); `s5n_advances_the_pending_push_still_verifies_when_an_inherited_index_i` (tests_pull.rs:2745: assertion `left == right` failed left: "none"; right: "absent"); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms7 | MS7 | `advance_pull` releases every held entry | S5N-ADVANCES | `s5n_advances_a_choice_with_a_snapid_leaves_its_push_pending_without_th` (tests_pull.rs:2694: assertion `left == right` failed: only the replaced side is whole again left: []; right: ["side.other"]); `s5n_advances_no_choice_or_no_snapid_clears_pending` (tests_pull.rs:2706: assertion `left == right` failed: None left: []; right: ["side.other"]); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms8a | MS8a | `over:damaged` accepted for an unreadable record | S5N-DAMAGED | `s5n_damaged_a_newer_an_unreadable_a_sound_or_a_missing_record_is_never` (tests_pull.rs:2930: assertion `left == right` failed left: Ok(0); right: Err(io)) | Killed |
| ms8b | MS8b | `over:damaged` accepted for a newer record | S5N-DAMAGED | `s5n_damaged_a_newer_an_unreadable_a_sound_or_a_missing_record_is_never` (tests_pull.rs:2915: assertion `left == right` failed: newer left: Ok(0); right: Err(newer)) | Killed |
| ms9a | MS9a | aside copy skipped | S5N-DAMAGED | `s5n_damaged_a_copy_that_fails_changes_nothing` (tests_pull.rs:2993: assertion `left == right` failed: create left: Ok(0); right: Err(io)); `s5n_damaged_a_record_over_the_read_cap_is_kept_to_its_last_byte` (tests_pull.rs:2901: called `Result::unwrap()` on an `Err` value: Os { code: 2, kind: NotFound, message: "지정된 파일을 찾을 수 없습); `s5n_damaged_the_record_is_set_aside_whole_and_replaced_by_a_fresh_one` (tests_pull.rs:2878: called `Result::unwrap()` on an `Err` value: Os { code: 2, kind: NotFound, message: "지정된 파일을 찾을 수 없습); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms9b | MS9b | second aside copy overwrites the first | S5N-DAMAGED | `s5n_damaged_the_record_is_set_aside_whole_and_replaced_by_a_fresh_one` (tests_pull.rs:2884: called `Result::unwrap()` on an `Err` value: Os { code: 2, kind: NotFound, message: "지정된 파일을 찾을 수 없습) | Killed |
| ms53a | MS53a | `advance` does not copy `pending.mark` | S5N-MARK | `s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_` (tests_pull.rs:2617: assertion `left == right` failed left: None; right: Some("m-0")); `s5n_mark_an_advance_copies_the_pending_mark_and_one_without_keeps_the_` (tests_push.rs:2314: assertion `left == right` failed left: None; right: Some("p-1")); `s5n_vec_rust_section_is_stable_between_two_worlds` (tests_pull.rs:2617: assertion `left == right` failed left: None; right: Some("m-0")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_pull.rs:2617: assertion `left == right` failed left: None; right: Some("m-0")) | Killed |
| ms53b | MS53b | advance without `pending.mark` clears `mark` | S5N-MARK | `s5n_mark_an_advance_copies_the_pending_mark_and_one_without_keeps_the_` (tests_push.rs:2327: assertion `left == right` failed: an advance without a mark leaves it left: None; right: Some("p-2")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms53c | MS53c | landing without a mark keeps the old `mark` | S5N-MARK | `s5n_mark_a_landing_sets_it_a_repeat_keeps_it_and_a_landing_without_one` (tests_pull.rs:2583: assertion `left == right` failed: a landing without a mark removes it left: Some("m-1"); right: None) | Killed |
| ms68a | MS68a | `next_phase`: Hash refused in Failed | S5N-PHASE | `s5n_phase_the_hash_pass_answers_after_a_failed_verify_and_in_no_phase_` (tests_push.rs:2378: assertion `left == right` failed: failed left: Err(order); right: Ok([0, 61, 56, 148, 168, 75, 62, 228, 200, 140, 144, ); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS48 left: ["order"]; right: ["ok"]) | Killed |
| ms68b | MS68b | `next_phase`: Hash allowed in Published | S5N-PHASE | `s5n_phase_the_hash_pass_answers_after_a_failed_verify_and_in_no_phase_` (tests_push.rs:2372: assertion `left == right` failed: published left: Ok([0, 61, 56, 148, 168, 75, 62, 228, 200, 140, 144, 2; right: Err(order)); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1946: assertion `left == right` failed: DS48b left: ["ok"]; right: ["order"]) | Killed |
| ms69a | MS69 | N26 does not hand the mark on | S5N-MARK | `s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_` (tests_pull.rs:2638: assertion `left == right` failed: over None left: None; right: Some("p-1")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms69b | MS69 | N27 does not hand the mark on | S5N-MARK | `s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_` (tests_pull.rs:2643: assertion `left == right` failed: drop None left: None; right: Some("p-1")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms69c | MS69 | N26 overwrites a record `mark` | S5N-MARK | `s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_` (tests_pull.rs:2638: assertion `left == right` failed: over Some("m-0") left: Some("p-1"); right: Some("m-0")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms69d | MS69 | N27 overwrites a record `mark` | S5N-MARK | `s5n_mark_a_replaced_or_dropped_choice_hands_its_mark_to_a_record_that_` (tests_pull.rs:2643: assertion `left == right` failed: drop Some("m-0") left: Some("p-1"); right: Some("m-0")); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms72a | MS72 | empty `base.supersedes` serialised as `[]` | S5N-SUPERSEDES | `s5n_supersedes_a_pull_stores_what_its_commit_named_and_an_empty_list_i` (tests_pull.rs:3032: none named, no member); `s5n_supersedes_a_push_stores_what_the_verified_root_superseded_and_an_` (tests_push.rs:2343: assertion failed: file["base"].get("supersedes").is_none()); `s5n_read_the_committed_earlier_records_read_and_reserialise_unchanged` (tests_vectors.rs:1984: assertion `left == right` failed); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| ms72b | MS72 | `commit_pull` stores an empty pending `supersedes` as `[]` | S5N-SUPERSEDES | `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed ONLY by S5N-VEC, not by S5N-SUPERSEDES: named row too weak, P2 |
| ms74 | MS74 | N29 hands the inherited packs to S's pending | S5N-ADVANCES | `s5n_advances_a_choice_with_a_snapid_leaves_its_push_pending_without_th` (tests_pull.rs:2688: the inherited packs end here); `s5n_advances_the_pending_push_still_verifies_when_an_inherited_index_i` (tests_pull.rs:2751: assertion `left == right` failed left: Err(verify-failed); right: Ok(())); `s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_ev` (tests_vectors.rs:1953: assertion `left == right` failed: regenerate with SYNC_VECTORS_WRITE=1 and review the diff) | Killed |
| x_vf | extra | `superseding_of` accepts a verify-failed `choice.snapId` | S5N-ADVANCES | `s5n_advances_a_choice_of_any_other_shape_is_internal_and_writes_no_tab` (tests_pull.rs:2725: assertion `left == right` failed: a verify-failed snapId left: Ok(()); right: Err(internal)) | Killed |
| x_cleanup | extra | `cleanup_tables` removes `-damaged-<n>.json` | S5N-DAMAGED | `s5n_damaged_the_record_is_set_aside_whole_and_replaced_by_a_fresh_one` (tests_pull.rs:2891: the cleanup keeps the copies) | Killed |

Notes on messages: the vector producer's red for a changed record is "regenerate with SYNC_VECTORS_WRITE=1" (an equality assertion over the generated section). Under ms9a and ms9b some reds are a `fs::read(aside).unwrap()` inside the test's own expectation (the copy is missing), which is the behaviour; ms9a also fails `s5n_damaged_a_copy_that_fails` by assert. Under ms53a two vector reds come from the fixture helper `advance_marked`; the named row fails by its own assert.

## TypeScript mutants (45)

| Mutant | Change | Named row | Tests red [message] | Verdict |
|---|---|---|---|---|
| x_stopstale | fake `stopStale` without the run-view check | brief extra | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| x_pbview | fake `pushBegin` without the run-view check | brief extra | 1: syncNativePull: a session without a run view begins no push and no repair [AssertionError: expected 'resolved' to be 'order'] | Killed |
| f_pb_body | fake `pushBegin`: bad `over`/`held`/`mark` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pb_bad-request | fake `pushBegin`: classifier refusal `bad-request` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pb_newer | fake `pushBegin`: classifier refusal `newer` answers ok | S5N-VEC | 1: syncVectors: DS11 [AssertionError: pushBeginWithout: expected 'ok' to be 'newer'] | Killed |
| f_pb_base-damaged | fake `pushBegin`: classifier refusal `base-damaged` answers ok | S5N-VEC | 4: syncVectors: DS12; syncVectors: DS20; syncVectors: DS21; +1 more [AssertionError: pushBeginWithout: expected 'ok' to be 'base-damaged' / AssertionError: pushBegin: expected 'ok' to be 'base-damaged'] | Killed |
| f_pb_pull-pending | fake `pushBegin`: classifier refusal `pull-pending` answers ok | S5N-VEC | 9: syncVectors: DS4; syncVectors: DS5; syncVectors: DS6; +6 more [AssertionError: pushBeginWithout: expected 'ok' to be 'pull-pending' / AssertionError: pushBegin: expected 'ok' to be 'pull-pending'] | Killed |
| f_pb_not-fast-forward | fake `pushBegin`: classifier refusal `not-fast-forward` answers ok | S5N-VEC | 2: syncVectors: DS22; syncVectors: DS44 [AssertionError: pushBegin: expected 'ok' to be 'not-fast-forward'] | Killed |
| f_pb_needs-choice | fake `pushBegin`: classifier refusal `needs-choice` answers ok | S5N-VEC | 1: syncVectors: DS45 [AssertionError: pushBegin: expected 'ok' to be 'needs-choice'] | Killed |
| f_pb_order | fake `pushBegin`: classifier refusal `order` answers ok | S5N-VEC | 4: syncVectors: DS27; syncVectors: DS28; syncVectors: DS29; +1 more [AssertionError: pushBegin: expected 'ok' to be 'order'] | Killed |
| f_pull_body | fake `pullBegin`: bad `over`/`held` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pull_overview | fake `pullBegin` with `over`, no view: ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pull_newer | fake `pullBegin` with `over`: `newer` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pull_base-damaged | fake `pullBegin` with `over`: `base-damaged` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pull_pull-pending | fake `pullBegin` with `over`: `pull-pending` answers ok | S5N-VEC | none | EQUIVALENT (E1) |
| f_pull_needs-choice | fake `pullBegin` with `over`: `needs-choice` answers ok | S5N-VEC | none | EQUIVALENT (E1) |
| f_pull_order | fake `pullBegin` with `over`: `order` answers ok | S5N-VEC | 5: syncVectors: DS27; syncVectors: DS28; syncVectors: DS29; +2 more [AssertionError: pullBegin: expected 'ok' to be 'order'] | Killed |
| f_commit_supersedes | fake `pullCommitting`: bad `supersedes` accepted | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_landed_mark | fake `pullLanded`: bad mark answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_choice_order | fake `choiceDrop`: `order` answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_held_body | fake `heldSide`: bad body answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_held_order | fake `heldSide`: no record or pull pending answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_held_cap | fake `heldSide`: 65th entry answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_adv_shape | fake advance: non-object choice answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_adv_snapid | fake advance: bad or verify-failed `snapId` answers ok | S5N-VEC | 1: syncVectors: DS38 [AssertionError: pullAdvance: expected 'ok' to be 'internal'] | Killed |
| f_pub_body | fake `pushPublishRoot`: unreadable body answers ok | S5N-VEC | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| f_pub_order | fake `pushPublishRoot`: wrong snap/folder/supersedes answers ok | S5N-VEC | 2: syncVectors: DS42; syncVectors: DS43 [AssertionError: publishRoot: expected 'ok' to be 'order'] | Killed |
| f_flush_order | fake `pullFlush`: no pull and no held side answers ok | S5N-VEC | 3: syncNativePull: without a pull pending pullFlush is order, and a push pendin; syncVectors: every refused request; syncVectors: flush [AssertionError: expected 'resolved' to be 'order' / AssertionError: no pull pending: expected 'ok' to be 'order'] | Killed |
| ms68f | MS68c: fake `hashAssets` checks no phase | S5N-VEC | 1: syncVectors: DS48b [AssertionError: hashAssets: expected 'ok' to be 'order'] | Killed |
| f_repair_view | fake `repairBegin` without the run-view check | S5N-VEC (MS10 family) | 1: syncNativePull: a session without a run view begins no push and no repair [AssertionError: expected 'resolved' to be 'order'] | Killed ONLY by syncNativePull, not by S5N-VEC (no repair run in the vectors): acceptable owner, note |
| s_over_newer_damaged | `overRefusal`: newer and damaged swapped | classifier | 1: baseRecord: over names the pending by kind, snapId and phase, and a newe [AssertionError: expected null to be 'newer'] | Killed |
| s_over_damaged_match | `overRefusal`: damaged and pending-match swapped | classifier | 1: baseRecord: over names the pending by kind, snapId and phase, and a newe [AssertionError: expected 'order' to be 'base-damaged'] | Killed |
| s_push_body_over | `pushBeginRefusal`: body check after `overRefusal` | classifier | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| s_push_damaged_newer | `pushBeginRefusal`: damaged and newer swapped | classifier | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| s_push_newer_pull | `pushBeginRefusal`: newer and pull-pending swapped | classifier | 1: syncVectors: DS11 [AssertionError: pushBeginWithout: expected 'pull-pending' to be 'newer'] | Killed |
| s_push_pull_choice | `pushBeginRefusal`: pull-pending and choice-returns-null swapped | classifier | 4: baseRecord: push_begin; syncVectors: DS4; syncVectors: DS5; +1 more [AssertionError: expected null to be 'pull-pending' / AssertionError: pushBeginWith: expected 'ok' to be 'pull-pending'] | Killed |
| s_push_choice_ff | `pushBeginRefusal`: choice return and fast-forward swapped | classifier | 1: syncPullRows: a push pending with a choice stops needs-choice [SyncNativeError: not-fast-forward] | SURVIVED: the only red is a `SyncNativeError` thrown by the arrange step of a row (not an assertion); test too weak |
| s_push_ff_needs | `pushBeginRefusal`: fast-forward and needs-choice swapped | classifier | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| s_pull_over_root | `pullBeginRefusal`: push-over root check before `overRefusal` | classifier | none | SURVIVED in all 18 sync files that use the fake or parser: test too weak |
| s_pull_damaged_newer | `pullBeginRefusal`: damaged and newer swapped | classifier | 1: baseRecord: (b) a damaged record stops base-damaged, before a newer view [AssertionError: expected 'newer' to be 'base-damaged'] | Killed |
| s_pull_newer_pull | `pullBeginRefusal`: newer and pull-pending swapped | classifier | 1: syncVectors: DS11 [AssertionError: expected 'pull-pending' to be 'newer'] | Killed |
| s_pull_pull_choice | `pullBeginRefusal`: pull-pending and needs-choice swapped | classifier | none | EQUIVALENT (E2) |
| s_pull_choice_root | `pullBeginRefusal`: needs-choice and root-present swapped | classifier | 1: baseRecord: (d) a push pending with a choice stops needs-choice, whether [AssertionError: expected 'order' to be 'needs-choice'] | Killed |
| t_ms1 | extra: page `pendingMatches` ignores the phase | S5N-VEC | 3: baseRecord: over names the pending by kind, snapId and phase, and a newe; syncVectors: DS28; syncVectors: both classifiers of a begin answer each pushBegin and pullBe [AssertionError: expected null to be 'order' / AssertionError: pushBegin: expected 'ok' to be 'order'] | Killed |
| t_ms2 | extra: page `pendingMatches` ignores the snapId | S5N-VEC | 3: baseRecord: over names the pending by kind, snapId and phase, and a newe; syncVectors: DS27; syncVectors: both classifiers of a begin answer each pushBegin and pullBe [AssertionError: expected null to be 'order' / AssertionError: pushBegin: expected 'ok' to be 'order'] | Killed |

## Equivalence proofs

- E1 (`f_pull_pull-pending`, `f_pull_needs-choice`): with `over` given, `pullBeginRefusal` returns only `overRefusal`'s `newer`, `base-damaged`, `order` or null, or the push-over `order`/null. Neither code can be produced, so the gated branch is unreachable.
- E2 (`s_pull_pull_choice`): the needs-choice check requires `pending.kind === 'push'`, the pull-pending check `pending.kind === 'pull'`. The two are exclusive, so their order cannot be observed.

## Proposed changes (not applied to the worktree)

P1, `tests_pull.rs`, a new row after `s5n_overpull_a_failed_write_keeps_the_record_and_the_stage` (kills ms4c; NOT RUN):

```rust
#[test]
fn s5n_overpush_a_failed_write_keeps_the_record_and_the_stage() {
    let rig = Rig::new();
    pulled_over_part(&rig, "landed");
    let before = bytes_and_stages(&rig);
    let mut lease = viewed(&rig);
    let body = push_body('n', json!({ "over": over_pull('t', "landed"), "choice": { "kind": "keep" } }));
    assert_eq!(run_push_begin(&mut lease, &FailTarget(".json"), &body, 9).map(|r| r.carried), Err(SessionCode::Io));
    assert_eq!(bytes_and_stages(&rig), before);
}
```

P2, `tests_pull.rs`, `s5n_supersedes_a_pull_stores_what_its_commit_named_and_an_empty_list_is_absent`, directly after the first `run_pull_committing(.., &committing(None))` (kills ms72b; NOT RUN). The row compares "absent" with "empty", which both become the same value inside the command, so it cannot see `[]`:

```rust
    assert!(record_json(&rig)["pending"].get("supersedes").is_none(), "none named, no member");
```

P3 to P5, TypeScript, verified in the copy (file `C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/proposed_tests.test.ts`):

- P3: its first `describe` (7 rows) goes into `syncNativePull.test.ts`; it kills x_stopstale and the surviving `f_*` mutants.
- P4: the rows "push_begin judges the body before the record..." and "a push over judges the record and the view before the root" go into the classifier `describe` of `baseRecord.test.ts`; they kill s_push_body_over, s_push_damaged_newer, s_pull_over_root.
- P5: the row "push_begin judges the tips before a kept choice" (two expects) goes there too; it kills s_push_ff_needs and s_push_choice_ff.

The stronger form for the same branches is new `rust.s5.decisions` cases, which would bind the fake and the classifiers to Rust instead of to hand-written expectations; that changes the vectors and needs a compile.

```ts
// Scratch verification of the proposed test rows. Not part of the repository.
import { describe, expect, test } from 'vitest'
import { FakeSyncNative } from './syncNativeFake'
import { baseReadOf, pullBeginRefusal, pushBeginRefusal, type BaseRead } from '../baseRecord'
import type { PullBeginBody } from '../syncNative'

const rejected = async (run: () => Promise<unknown>): Promise<string> => {
    try {
        await run()
    } catch (error) {
        return (error as { code: string }).code
    }
    return 'resolved'
}

describe('proposed: the fake refuses what Rust refuses on the S5 commands (guard; MS10)', () => {
    const FOLDER = 'f'.repeat(26)
    const T = 't'.repeat(26)
    const PULL: PullBeginBody = {
        snapId: T, target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] },
    }
    const over = { kind: 'pull', snapId: T, phase: 'pending' } as const
    async function viewless(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative(FOLDER)
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        return { fake, token }
    }
    async function pulling(extra: Partial<PullBeginBody> = {}): Promise<{ fake: FakeSyncNative, token: number }> {
        const world = await viewless()
        await world.fake.view(world.token)
        await world.fake.pullBegin(world.token, { ...PULL, ...extra })
        return world
    }

    test('a session without a run view edits no record: every pull command is order', async () => {
        const { fake, token } = await viewless()
        fake.record = structuredClone((await pulling()).fake.record)
        const before = structuredClone(fake.record)
        expect(await rejected(() => fake.pullDrop(token))).toBe('order')
        expect(await rejected(() => fake.pullLanded(token))).toBe('order')
        expect(await rejected(() => fake.choiceDrop(token))).toBe('order')
        expect(await rejected(() => fake.heldSide(token, 'a', null))).toBe('order')
        expect(await rejected(() => fake.pullFlush(token, ['assets/a']))).toBe('order')
        expect(await rejected(() => fake.pullBegin(token, { ...PULL, over }))).toBe('order')
        expect(fake.record).toEqual(before)
    })

    test('a body outside its bounds is bad-request and writes nothing', async () => {
        const { fake, token } = await pulling()
        const before = structuredClone(fake.record)
        const held = { a: { target: 'h h', at: null } }
        expect(await rejected(() => fake.pushBegin(token, T, { kind: 'keep' }, over, held))).toBe('bad-request')
        expect(await rejected(() => fake.pushBegin(token, T, { kind: 'keep' }, over, undefined, 'a b'))).toBe('bad-request')
        expect(await rejected(() => fake.pullBegin(token, { ...PULL, over, held }))).toBe('bad-request')
        expect(await rejected(() => fake.pullCommitting(token, { baseState: 'st', lineage: [], omittedList: null, supersedes: ['x'] }))).toBe('bad-request')
        expect(await rejected(() => fake.pullLanded(token, 'a b'))).toBe('bad-request')
        expect(await rejected(() => fake.heldSide(token, '', null))).toBe('bad-request')
        expect(fake.record).toEqual(before)
    })

    test('an over without a choice is bad-request', async () => {
        const { fake, token } = await pulling()
        const before = structuredClone(fake.record)
        expect(await rejected(() => fake.pushBegin(token, T, undefined, over))).toBe('bad-request')
        expect(fake.record).toEqual(before)
    })

    test('a pull begin with over stops at a newer view and at a damaged record', async () => {
        const { fake, token } = await pulling()
        const before = structuredClone(fake.record)
        fake.newerIndex = true
        expect(await rejected(() => fake.pullBegin(token, { ...PULL, over }))).toBe('newer')
        fake.newerIndex = false
        fake.recordDamaged = true
        expect(await rejected(() => fake.pullBegin(token, { ...PULL, over }))).toBe('base-damaged')
        expect(fake.record).toEqual(before)
    })

    test('choice_drop and held_side refuse a pull pending, and the 65th held side is io', async () => {
        const { fake, token } = await pulling()
        const before = structuredClone(fake.record)
        expect(await rejected(() => fake.choiceDrop(token))).toBe('order')
        expect(await rejected(() => fake.heldSide(token, 'a', { target: 'h', at: null }))).toBe('order')
        expect(fake.record).toEqual(before)
        await fake.pullDrop(token)
        for (let i = 0; i < 64; i++) {
            await fake.heldSide(token, `side.${i}`, { target: 'h', at: null })
        }
        expect(await rejected(() => fake.heldSide(token, 'side.more', { target: 'h', at: null }))).toBe('io')
        expect(Object.keys(fake.record?.heldSides ?? {})).toHaveLength(64)
    })

    test('a choice that is no object is internal at the advance', async () => {
        const { fake, token } = await pulling({ choice: 'keep' })
        await fake.pullCommitting(token, { baseState: 'st', lineage: [], omittedList: null })
        await fake.pullLanded(token)
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('internal')
        expect(fake.record?.pending).toMatchObject({ kind: 'pull', landed: true })
    })

    test('a root body the host cannot read is bad-request', async () => {
        const { fake, token } = await viewless()
        await fake.view(token)
        await fake.pushBegin(token, T)
        fake.atPhase('prepared', T)
        expect(await rejected(() => fake.pushPublishRoot(token, new TextEncoder().encode('{}')))).toBe('bad-request')
    })
})

describe('proposed: the order of the begin classifiers (guard)', () => {
    const FOLDER = 'f'.repeat(26)
    const snap = (c: string): string => c.repeat(26)
    const push = { kind: 'push', snapId: snap('s'), packs: [], startedAt: 1, choice: { kind: 'keep' } }
    const record = (): BaseRead => baseReadOf({
        status: 'ok', table: new Uint8Array(0), summary: { v: 1, folderId: FOLDER, base: null, pending: push, verifyFailed: [], table: 'none' },
    })
    const view = { newer: false, rootIds: new Set([snap('s')]), roots: [] }
    const over = { kind: 'pull', snapId: snap('t'), phase: 'committing' } as const

    test('push_begin judges the body before the record, and the record before the view', () => {
        expect(pushBeginRefusal({ kind: 'damaged' }, view, { over })).toBe('bad-request')
        expect(pushBeginRefusal({ kind: 'damaged' }, { ...view, newer: true }, {})).toBe('base-damaged')
    })

    test('push_begin judges the tips before a kept choice', () => {
        const root = { snapId: snap('a'), links: { lineage: [], supersedes: [] } }
        expect(pushBeginRefusal(record(), { ...view, roots: [root] }, {})).toBe('not-fast-forward')
        expect(pushBeginRefusal(record(), { ...view, roots: [root] }, { choice: { kind: 'keep' } })).toBeNull()
    })

    test('a push over judges the record and the view before the root', () => {
        const overPush = { kind: 'push', snapId: snap('s') } as const
        expect(pullBeginRefusal({ kind: 'damaged' }, view, overPush)).toBe('base-damaged')
        expect(pullBeginRefusal(record(), { ...view, newer: true }, overPush)).toBe('newer')
    })
})
```

## Environment

- Copy: C:/Users/yoonc/AppData/Local/Temp/risu-b715/sync5/mut1/copy, git-tracked files with working-tree content, without Agents/, .claude/ and key or keystore files; node_modules was a junction, now removed (the junction itself only).
- One compile (`compile.sh`, slot claimed 01:40, released on exit, exit 0).
- Shared cargo target hazard: with the same `CARGO_TARGET_DIR`, the compile from the copy overwrote `debug/deps/alib-16a1be278432d1bf.exe` and its fingerprint under the same hash, so a later worktree build could have taken the mutant binary as fresh. I copied the exe to `mut1/mutants.exe`, then deleted that exe, its pdb and the three `.fingerprint/risuai-*` folders. The next build in the worktree relinks the crate. Between about 01:41 and 01:51 a direct run of that exe would have used my gated binary (same behaviour with `S5_MUT` unset, vectors read from the copy).
- The exe needs the `.exe.manifest` beside it (already present in `debug/deps`; copied as `mutants.exe.manifest`); without it it exits 0xC0000139.

## Not run

pnpm check, build, clippy, full suite, the Rust proposals P1 and P2, native or device behaviour (the fake's results say nothing about the Tauri commands).
