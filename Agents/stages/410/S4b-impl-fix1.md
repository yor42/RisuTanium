STATUS: F1 and F4 remediated, verified

Files: tests_pull.rs (two new same-lease rows, three comment fixes), pull.rs module doc only, syncNativeFake.ts pullEdit doc only. CRLF kept (crlf count == lf count in all three).

New rows (tests_pull.rs):
- s4b_advance_the_next_command_of_the_same_lease_sees_the_advanced_record: ds(16), one lease, run_pull_advance Ok, second run_pull_advance Err(Order), run_begin ok.
- s4b_advance_then_a_dirty_edit_and_close_keep_the_advanced_record: advance, edit_base (run_seq+1), drop lease, sessions.close; record pending null, base.tableGen 2, table_path(2) exists.
- Comments of the two re-open rows now say they check the on-disk record; ds() doc says DS1 to DS21.

Evidence:
1. cargo test --lib --locked s4b_ : 31 passed (29 + 2 new), 0 failed.
2. Mutant R13 in scratch mirror (scratchfix1\mirror; removed `*parts.base = ...; *parts.dirty = false;` in run_pull_advance): both new rows FAILED ("no pending is left in the session", "the advanced record, not the pre-advance one"). Restored; hash 62109B7B... equal before, after, and to the worktree pull.rs.
3. cargo test --lib --locked sync_folder: 410 passed, 1 failed (known s4a_vec_the_consumer_takes_a_section_in_the_documented_shape), 1 ignored.
4. vitest syncNativePull + syncVectors: 2 files, 150 passed.
5. git diff --numstat (cumulative against HEAD, includes the S4b-1 diff): pull.rs 219/1, tests_pull.rs 523/6, syncNativeFake.ts 152/13.

Notes: no production code change. run_begin in the same lease answered ok (snap 'c').
