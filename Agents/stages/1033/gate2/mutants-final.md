# #1033 stage A Rust mutants, final (scratch copy of the stage A tree; in-memory substitution)

Rows from two BASE-PASS runs on the final code: all rows from run 2 (after remediation), and BASE plus MF2a..e re-run after the Gate 2 round 2 editorials (MF2c relabelled: interning removed).

|---|---|---|---|
| M1 | copy-time header re-read skipped | KILLED | t6_a_changed_name_stops_the_copy_and_leaves_later_entries_unwritten, t6_a_changed_data_length_or_name_length_stops_the_copy, t6_workers_stop_on_a_change_too |
| BASE | unmutated | PASS test result: ok. 35 passed; 0 failed; 0 ignored; 0 measured; 540 filtered out; finished in 0.79s |  |
| M12 | continue after changed | KILLED | t6_a_changed_data_length_or_name_length_stops_the_copy, t6_a_changed_name_stops_the_copy_and_leaves_later_entries_unwritten, t6_a_size_change_is_caught_at_the_256th_entry_and_at_the_end |
| M14 | periodic size re-check removed | KILLED | t6_a_size_change_is_caught_at_the_256th_entry_and_at_the_end |
| M3 | prepare_put bypassed | KILLED | t8_a_key_outside_assets_is_invalid_and_the_job_continues, t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason, t5_the_vectors_copy_to_disk_as_the_host_folds_them_sequentially_and_with_workers |
| M5 | held compare on size only | KILLED | t9_a_difference_or_a_missing_judge_writes, t9_an_entry_of_several_pieces_is_compared_to_its_last_byte |
| M6a | compare ignored (always compare) | KILLED | t9_a_difference_or_a_missing_judge_writes |
| M6b | compare ignored (never compare) | KILLED | t9_an_identical_target_is_present_and_nothing_is_written, t9_an_entry_of_several_pieces_is_compared_to_its_last_byte, tg1_fold_pairs_keep_the_later_plan_entry_sequentially_and_with_workers |
| M7a | sync dropped (multi-piece) | KILLED | t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps, t10_a_sync_or_rename_fault_keeps_the_old_target_and_removes_the_temp |
| M7b | sync dropped (single piece) | KILLED | t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps, t10_a_sync_or_rename_fault_keeps_the_old_target_and_removes_the_temp |
| M8 | final dir flush skipped | KILLED | t10_the_job_is_copying_inside_the_last_flush_and_the_closing_size_check, t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps |
| M9 | write without a temp | KILLED | t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps, t5_the_vectors_copy_to_disk_as_the_host_folds_them_sequentially_and_with_workers |
| M10 | temp name off-pattern | KILLED | t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps |
| M16a | done before the final flush | KILLED | t10_the_job_is_copying_inside_the_last_flush_and_the_closing_size_check |
| M16b | done before the closing fstat | KILLED | t10_the_job_is_copying_inside_the_last_flush_and_the_closing_size_check |
| M11 | buffer sized to the entry | KILLED | t9_an_entry_of_several_pieces_is_compared_to_its_last_byte, t11_a_large_entry_is_read_and_written_in_pieces_of_at_most_one_mib |
| M13 | busy not enforced on open | KILLED | t12_the_slot_refuses_open_and_close_while_copying_and_the_copy_still_ends_done |
| MX1 | close closes a copying job | KILLED | t12_the_slot_refuses_open_and_close_while_copying_and_the_copy_still_ends_done |
| M15a | unlisted ordinal unchecked | KILLED | t13_ordinals_must_be_listed_and_strictly_ascending_across_pages |
| M15b | ordinal order unchecked | KILLED | t13_ordinals_must_be_listed_and_strictly_ascending_across_pages |
| MB1 | memory bound not enforced | KILLED | t13_the_memory_bound_refuses_a_list_and_a_plan_that_pass_it |
| M18a | listing header end unchecked | KILLED | t7_a_header_or_body_past_the_end_is_truncated_and_never_panics |
| M18b | name over 64 KiB not refused | KILLED | t13_a_name_over_64_kib_is_over_bound |
| MU1 | check_target dropped | KILLED | tu1_a_target_the_export_rules_refuse_never_reaches_the_opener |
| MS1 | sweep exclusion removed | KILLED | ts1_a_sweep_with_a_job_leaves_assets_temps_and_removes_the_others, ts1_a_job_paused_in_a_write_survives_a_fresh_walk_and_ends_done |
| MG1 | sequential plan iterated in reverse | KILLED | t8_a_key_outside_assets_is_invalid_and_the_job_continues, t6_a_changed_name_stops_the_copy_and_leaves_later_entries_unwritten, t6_a_changed_data_length_or_name_length_stops_the_copy, t10_the_steps_of_a_large_and_a_small_write_run_in_order_with_sweepable_temps, t5_the_vectors_copy_to_disk_as_the_host_folds_them_sequentially_and_with_workers, tg1_fold_pairs_keep_the_later_plan_entry_sequentially_and_with_workers |
| MG2 | queues keyed by route_key | KILLED | tg2_group_queues_hold_each_fold_group_in_one_queue_in_plan_order, tg1_fold_pairs_keep_the_later_plan_entry_sequentially_and_with_workers |
| MG3 | worker loop bypasses group_queues (one queue per entry) | KILLED | tg1_fold_pairs_keep_the_later_plan_entry_sequentially_and_with_workers |
| MF2a | invalid-record reserve not charged | KILLED | t13_the_memory_bound_refuses_a_list_and_a_plan_that_pass_it |
| MF2b | reason table cap removed | KILLED | t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason |
| MF2c | no interning (reason lookup never finds a known reason) | KILLED | t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason |
| MF2d | over-long reason kept | KILLED | t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason |
| MF2e | clear keeps capacity | KILLED | t13_refused_entries_cost_a_fixed_record_and_share_one_table_entry_per_reason |
