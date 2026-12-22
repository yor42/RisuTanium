# Mutation run for #2578 + #2579 (tray3)

Status: COMPLETE. Survivors: 0. Skipped: none of the listed rows (the plans' not-unit-killable items were not attempted, see end).

## Survivors

None. 58 mutants run (46 Rust, 12 TS), 58 killed, 0 survived, 0 left as compile or setup errors after re-runs.

## Method

- Snapshot of the worktree files (worktree not modified, no git writes). Rust: copy of src-tauri (without target) plus the src/ts fixture dirs that include_str! reads, in `tray3-mutants\w`; own CARGO_TARGET_DIR (`w\target`, seeded from a copy of the worktree target). TS: copy of src and configs in `tray3-mutants\ts` with a node_modules junction (link removed afterwards, target intact).
- One mutant at a time by exact single-match string replace (`run.ps1`, `run-ts.ps1`), run, restore from the unmodified copy. Baselines: Rust 91 passed (filters login_launch desktop_shell quick_chat_shortcut restart_marker launch_inputs, `cargo test --lib --offline`), TS 50 passed (src/ts/desktopShell, DesktopShellSection).
- Every Rust mutant ran the full five-filter group; the tests listed are all that failed. Restored Rust and TS files verified byte-identical to the worktree at the end.
- First pass had 1 compile error (M12c, `rest` type no longer inferred) and 5 ambiguous-match setup errors (M20 Dynamic/System, M23, M23b, M23c: the text also occurs in a test); edit text fixed and those 6 re-run: all killed. M20d needed 4 arguments to compile (`Default::default()` for the mode); killed by the T-L8 scan.
- "Drop a conjunct (x4)" for T-L2 is M13a-d here; the plan's M13b/M13c (tray_built rows) are listed as "M13b_hide_on_failed_build" and "M13c_hide_without_login".

## Table: mutant -> killed by (tests that failed)

| mutant | result |
|---|---|
| M12 | KILLED: plan_keeps_a_non_utf8_argument; plan_table; a_trampoline_launches_once_with_the_plan_arguments |
| M12d1_token_any_value | KILLED: plan_table; the_token_is_gone_after_every_branch |
| M12d2_argv0_kept | KILLED: plan_table; plan_keeps_a_non_utf8_argument; a_trampoline_launches_once_with_the_plan_arguments |
| M12d3_argv0_read_as_flag | KILLED: plan_table |
| M12e_flag_consumed_trampoline | KILLED: plan_table; the_consumed_marker_is_never_removed |
| M12b1_token_not_removed_at_top | KILLED: the_token_is_gone_after_every_branch; the_consumed_marker_is_never_removed |
| M12b2_token_kept_when_normal | KILLED: the_token_is_gone_after_every_branch; the_consumed_marker_is_never_removed |
| M12g1_failed_launch_exits | KILLED: a_failed_launch_continues_visible_and_leaves_no_token |
| M12g2_failed_launch_login_true | KILLED: a_failed_launch_continues_visible_and_leaves_no_token |
| M12h_consumed_removed | KILLED: the_consumed_marker_is_never_removed |
| M12i_no_removal_after_failure | KILLED: a_failed_launch_continues_visible_and_leaves_no_token |
| M13a_drop_login | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate; hidden_start_needs_all_four |
| M13b_drop_pref | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate; hidden_start_needs_all_four |
| M13c_drop_present | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate; hidden_start_needs_all_four |
| M13d_drop_enabled | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate; hidden_start_needs_all_four |
| M13b_hide_on_failed_build | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate |
| M13c_hide_without_login | KILLED: tray_built_hides_only_a_login_start_with_a_present_tray_and_the_gate |
| M20b_other_args | KILLED: the_builder_is_per_user_and_passes_only_the_flag |
| M20c_no_appimage | KILLED: entry_path_table |
| M20d_extra_AutoLaunch_new | KILLED: no_other_constructor_or_mode_is_named |
| M21c_returns_requested | KILLED: set_entry_answers_with_the_read_back_not_the_request |
| M21d_skips_readback | KILLED: set_entry_runs_the_operation_then_reads_back; set_entry_answers_with_the_read_back_not_the_request |
| M22_at_start_after_argv_gate | KILLED: run_starts_the_login_step_before_the_argv_gate |
| M23d_caller_passes_true | KILLED: the_hidden_start_gate_is_a_literal_false_read_once |
| M25_take_loads | KILLED: take_is_once_and_at_boot_stays |
| MQ1_item_outside_nav | KILLED: quick_chat_runs_once_only_when_offered_now; no_quick_chat_item_without_a_label_or_without_navigation |
| MQ2_item_when_None | KILLED: no_quick_chat_item_without_a_label_or_without_navigation; quick_chat_runs_once_only_when_offered_now; navigation_items_follow_the_modes_offered; unknown_modes_duplicates_and_bad_labels_are_dropped |
| MQ3a_before_settings | KILLED: the_quick_chat_item_follows_home_inside_navigation |
| MQ3b_after_separator | KILLED: no_quick_chat_item_without_a_label_or_without_navigation; quick_chat_runs_once_only_when_offered_now; the_quick_chat_item_follows_home_inside_navigation |
| MQ4_no_label_or | KILLED: a_blank_or_oversize_quick_chat_label_reads_as_the_default |
| MQ5a_action_None | KILLED: the_quick_chat_id_has_its_own_action |
| MQ5b_action_Navigate | KILLED: the_quick_chat_id_has_its_own_action |
| MQ6_nav_targets_includes | KILLED: quick_chat_is_not_a_navigation_target |
| MQ7_no_offered_check | KILLED: quick_chat_runs_once_only_when_offered_now |
| MQ7b_nav_only_offered | KILLED: quick_chat_runs_once_only_when_offered_now |
| MQ8_no_quitting_check | KILLED: quick_chat_runs_once_only_when_offered_now |
| MQ9_rename_missing | KILLED: the_page_push_carries_quick_chat_under_its_camel_case_key |
| MQ10_AppEffects_emits_directly | KILLED: the_quick_chat_event_has_one_emit_site_that_both_triggers_call |
| MQ11_second_emit_site | KILLED: the_quick_chat_event_has_one_emit_site_that_both_triggers_call |
| MQ12_chord_bypasses_open | KILLED: the_quick_chat_event_has_one_emit_site_that_both_triggers_call |
| M12c | KILLED: plan_keeps_a_non_utf8_argument; a_trampoline_launches_once_with_the_plan_arguments; plan_table; a_failed_launch_continues_visible_and_leaves_no_token; the_token_is_gone_after_every_branch |
| M20_Dynamic | KILLED: no_other_constructor_or_mode_is_named; the_builder_is_per_user_and_passes_only_the_flag |
| M20_System | KILLED: no_other_constructor_or_mode_is_named; the_builder_is_per_user_and_passes_only_the_flag |
| M23_true | KILLED: the_hidden_start_gate_is_a_literal_false_read_once |
| M23b_cfg_custom_protocol | KILLED: the_hidden_start_gate_is_a_literal_false_read_once |
| M23c_cfg_not_debug | KILLED: the_hidden_start_gate_is_a_literal_false_read_once |
| M24a_no_resync_from_readback | KILLED: toggling writes and shows the read-back value 81ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > toggling writes and shows the read-back value |
| M24a2_mismatch_unflagged | KILLED: a read-back that differs from the request shows the failure with the box at the read-back 98ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a read-back that differs from the request shows the failure with the box at the read-back |
| M24a3_box_not_reset_in_finally | KILLED: a rejected write shows the failure, re-reads and restores the box 67ms / a rejected write followed by a failed re-read keeps the last known value 75ms / a read-back that differs from the request shows the failure with the box at the read-back 80ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a rejected write shows the failure, re-reads and restores the box / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a rejected write followed by a failed re-read keeps the last known value / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a read-back that differs from the request shows the failure with the box at the read-back |
| M24a4_reject_not_flagged | KILLED: a rejected write shows the failure, re-reads and restores the box 80ms / a rejected write followed by a failed re-read keeps the last known value 78ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a rejected write shows the failure, re-reads and restores the box / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a rejected write followed by a failed re-read keeps the last known value |
| M24b_row_when_unsupported | KILLED: an unsupported system shows no box 37ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > an unsupported system shows no box |
| M24d_no_reread_after_reject | KILLED: a rejected write shows the failure, re-reads and restores the box 64ms / src/lib/Setting/Pages/DesktopShellSection.svelte.test.ts > the launch-at-login row (T-V7) > a rejected write shows the failure, re-reads and restores the box |
| M24c1_wrong_get_command | KILLED: the commands and the argument key are the ones Rust registers 5ms / src/ts/desktopShell/desktopShellNative.test.ts > the launch-at-login wrappers > the commands and the argument key are the ones Rust registers |
| M24c2_wrong_set_command | KILLED: the commands and the argument key are the ones Rust registers 7ms / src/ts/desktopShell/desktopShellNative.test.ts > the launch-at-login wrappers > the commands and the argument key are the ones Rust registers |
| M24c3_wrong_arg_key | KILLED: the commands and the argument key are the ones Rust registers 6ms / src/ts/desktopShell/desktopShellNative.test.ts > the launch-at-login wrappers > the commands and the argument key are the ones Rust registers |
| MQ13_quickChat_always_label | KILLED: carries the localized labels and one entry per mode 7ms / offers Quick chat only while Home offers Hybrid 1ms / src/ts/desktopShell/trayMenu.svelte.test.ts > trayMenuSpec > carries the localized labels and one entry per mode / src/ts/desktopShell/trayMenu.svelte.test.ts > trayMenuSpec > offers Quick chat only while Home offers Hybrid |
| MQ14_quickChat_always_null | KILLED: offers Quick chat only while Home offers Hybrid 3ms / src/ts/desktopShell/trayMenu.svelte.test.ts > trayMenuSpec > offers Quick chat only while Home offers Hybrid |
| MQ15_other_key | KILLED: carries the localized labels and one entry per mode 6ms / offers Quick chat only while Home offers Hybrid 1ms / src/ts/desktopShell/trayMenu.svelte.test.ts > trayMenuSpec > carries the localized labels and one entry per mode / src/ts/desktopShell/trayMenu.svelte.test.ts > trayMenuSpec > offers Quick chat only while Home offers Hybrid |

## Exact edits

Full old/new strings, one entry per mutant: `C:\Users\yor42\AppData\Local\Temp\tray3-mutants\run.ps1` (Rust) and `run-ts.ps1` (TS). Summary:

- login_launch.rs: M12 drop `.filter(|arg| *arg != LOGIN_FLAG)`; M12c `Plan::Trampoline(rest)` -> `Plan::LoginStart`; M12d1 token test `.is_some()` (any value); M12d2 `rest` built without `.skip(1)`; M12d3 flag search without `.skip(1)`; M12e delete the `LAUNCH_CONSUMED_ENV` early return; M12b1 delete the top `env.remove(LOGIN_TOKEN_ENV)`; M12b2 remove it only when `plan != Plan::Normal`; M12g1/g2 failed launch -> `Start::Exit` / `login_start: true`; M12h add `env.remove(LAUNCH_CONSUMED_ENV)`; M12i delete the removal in the Err arm; M13a-d drop one conjunct of `hidden_start`; M20 `CurrentUser` -> `Dynamic` / `System`; M20b `.set_args(&[LOGIN_FLAG, "--x"])`; M20c `if false && !image.is_empty()`; M20d extra `auto_launch::AutoLaunch::new(...)` in `entry`; M21c `is_enabled().map(|_| enabled)`; M21d `Ok(enabled)`; M23 `= true`; M23b `= cfg!(feature = "custom-protocol")`; M23c `= cfg!(not(debug_assertions))`; M25 `swap(false, ..)` -> `load(..)`.
- desktop_shell.rs tray_built: M13b_hide_on_failed_build `tray_present` in the tuple replaced by `true`; M13c_hide_without_login `hidden_start(true, ...)`; M23d caller passes `true` instead of `HIDDEN_START_ENABLED`.
- lib.rs: M22 the `#[cfg(desktop)] let login_start = login_launch::at_start();` block moved after the `argv_gate` line.
- desktop_shell.rs (#2579): MQ1 quick-chat block moved after the `if nav {}` block; MQ2 item pushed with an `unwrap_or_default()` label when None; MQ3a block moved before the Settings item; MQ3b block moved after the separator; MQ4 item built with `label.clone()` and no `label_or`; MQ5a/b `MENU_QUICK_CHAT => None` / `Some(MenuAction::Navigate(..))`; MQ6 `|| id == MENU_QUICK_CHAT` added to `nav_targets`; MQ7 offered check removed; MQ7b (gate1-r3 E1) offered check replaced by `shell.nav`; MQ8 `!shell.quitting` -> `true`; MQ9 `rename = "quickChat"` removed; MQ10 `AppEffects::open_quick_chat` calls `reveal_main_window` then emits `QUICK_CHAT_EVENT` itself.
- quick_chat_shortcut.rs: MQ11 second `app.emit(QUICK_CHAT_EVENT, ())` in `imp::reveal_main_window`; MQ12 chord closure emits directly instead of `open_quick_chat(app)`.
- DesktopShellSection.svelte: M24a drop `login = value;` in the then branch (no re-sync); M24a2 `if (value.enabled !== wanted)` -> `if (false)` (mismatch unflagged); M24a3 delete `input.checked = login?.enabled ?? false;` in finally; M24a4 drop `loginFailed = true;` in the catch; M24b `{#if login?.supported}` -> `{#if login}`; M24d `login = await readLogin();` -> `void 0;`.
- desktopShellNative.ts: M24c1 `desktop_login_gett`; M24c2 `desktop_login_put`; M24c3 argument key `{ enable: enabled }`.
- trayMenu.svelte.ts: MQ13 always `language.quickChatCompactLabel`; MQ14 always `null`; MQ15 key `quick_chat`.

## Not attempted (plans' not-unit-killable list)

`launch_child` path/token/stdio and the real exec environ after failure; setup single take and `set_prefs` false; `apply` across set + read-back; registry effects; flash; the chord's `is_quitting` check (unchanged text); native menu click. T-Q8 (optional) and T-R6/T-R7 have no listed mutant. The source-scan tests (T-L6, T-L7, T-L8, T-Q6) are text tripwires: they kill by text, not behaviour.

Logs: `log-<mutant>.txt` (Rust) and `tslog-<mutant>.txt` (TS) in the same directory.
