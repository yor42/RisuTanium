STATUS: STAGE 2 IMPLEMENTED (one deviation from brief point 2; app not started)

# Stage 2 native code (#2934), 2026-12-26

## Summary
Stage 2 (2a to 2h) is in the tree, uncommitted. Required Rust filters: 111 passed on the final code. Every mutant MN1 to MN12 fails a repository test. Caveats:
- `win_notice_state` is NOT directly after `desktop_login_set` (deviation 1).
- Nothing was run in the app: the permission call, notice take-over, close, click, exit release and the command are proven by compile only. The Windows rows cover them.
- Linux, macOS and Android compiles were not run here; `pnpm check` was not run (no `pnpm`).

## Changed files (this stage; all CRLF, stage 1 edits untouched)
| File | Change |
|---|---|
| `src-tauri/src/win_notice.rs` | new: route, key and link, toast XML, group, scheme, `Notices` store, `ExitGuard`, command, Windows `imp`, tests |
| `src-tauri/src/launch_inputs.rs` | `notice_key_of`; `classify` skips a notice link; 2 tests |
| `src-tauri/src/lib.rs` | module under `cfg(any(windows, test))`, single-instance callback, install and guard in `.setup`, command in the handler list |
| `src-tauri/Cargo.toml` | `webview2-com = "=0.39.1"`, `windows = "=0.62.2"` with the 5 features, Windows only |
| `src-tauri/Cargo.lock` | 2 lines (below) |
| `.../schedules/reminderNative.ts` | the orphaned comment line removed |
| `.../utility/tests/utilityWaitingNotice.test.ts` | T-P3 literal check against the product part of `win_notice.rs` |

Lock diff (updated with `cargo metadata --offline`, which wrote LF; CRLF restored):
```
  "uuid",
+ "webview2-com",
+ "windows",
  "windows-registry 0.6.1",
```

## Amendment checklist (brief points)
1. Borrow: every store access goes through `with_store`, whose closures only reserve, keep, take or close. All WebView2 and Windows calls and all drops of notice objects are outside it.
2. Handler position: deviation 1. `#[cfg(windows)]` present; answer is `{ off, visible }`.
3. T-N4 checks the origin: `the_permission_is_set_for_notifications_and_the_app_page_only`.
4. T-P3 literal check done; shown red with the prefix changed.
5. Comment line removed.
6. Lock: exactly two lines, no new package.
7. A key not held does nothing (`take_key`). Every error before `Show` returns without `SetHandled`, so the popup stays.

## Deviations
1. **Position of `win_notice_state`.** Placed after `sync_folder::pull::sync_folder_pull_flush`, before the `measure` entries, not after `desktop_login_set`. The source scans stop at the first `]`, which `#[cfg(windows)]` contains. After `desktop_login_set` the list would be cut before `native_reply_*`, and H1 in `nativeReplyCommands.test.ts` (every reply command is registered) would fail. The reason is read from the test source; the wrong position was not run. The list comment says where a `cfg` entry goes. GATE1 non-blocking item 2 gives the same wrong position.
2. `ExitGuard::add(app, release)` takes the release function, so T-N8 runs on a mock app with a counting release. The real `release` (close the store, drop entries, remove group `waiting`, print one line) is Windows only and no test calls it; the closing of the store (MN11) is tested on `Notices::close`.
3. `ReportShown` is called after the notice is stored (plan lists report, then keep), so a close raised by the report finds it. `add_CloseRequested` sits between `SetHandled` and the store; if it fails, the failure is logged and the notice stays taken over.
4. One test beyond the plan: the link built for a notice reads back as its key through `launch_inputs::notice_key_of`.
5. `notice_key_of` matches `notice/` in any letter case and requires a URI-shaped scheme.

## Verification
Logs are in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/notices/`.
- Red (T-N6, unchanged `classify`, `red-launch.log`): 13 passed, 1 failed, `a_notice_link_is_never_queued`, left `["risutaniumlocal://notice/0123456789abcdef-3"]`, right `[]`.
- Green (`cargotest.mjs green2 win_notice launch_inputs login_launch desktop_shell restart_marker`): 111 passed, 0 failed, 2209 filtered out. No compiler warning names `win_notice.rs`, `launch_inputs.rs` or `lib.rs` (test profile).
- Vitest (`lightrun.mjs ... --maxWorkers=2`): `tauriCapabilities`, `nativeReplyCommands`, `utilityWaitingNotice`, plus `desktopRestart` and `reminderNative`: 5 files, 119 passed.

## Mutants (`green1` base; restored from saved copies, sha256 OK after each batch)
| Mutant | Failing test | Batch |
|---|---|---|
| MN1 unregistered gives Toast | `an_unknown_app_or_one_without_a_link_scheme_keeps_the_popup` | mutA |
| MN2 off gives Popup | `a_registered_app_shows_a_toast_unless_windows_says_otherwise` | mutB |
| MN3 read error gives Popup | same test | mutC |
| MN4 no escaping | `markup_in_a_title_or_body_stays_text` | mutA |
| MN5a cut counted before escaping | `long_texts_are_cut_to_their_byte_budget_...` | mutB |
| MN5b no cut | same test | mutC |
| MN6 every tag is `waiting` | `only_a_waiting_chat_notice_joins_the_group_...` | mutA |
| MN7 notice link queued | `a_notice_link_is_never_queued` | mutA |
| MN8 run not compared | `a_key_of_another_run_or_a_malformed_one_finds_nothing` | mutB |
| MN9 used key stays valid | `a_key_of_this_run_is_found_once` | mutA |
| MN10 guard not added | `the_app_installs_the_notices_and_the_exit_guard_in_setup` | mutA |
| MN11 closed not set | `a_closed_store_hands_out_what_it_held_and_keeps_nothing_more` | mutB |
| MN12 always registered | `only_an_app_that_windows_knows_is_registered` | mutC |
| extra: origin `https` | `the_permission_is_set_for_notifications_and_the_app_page_only` | mutC |
| extra: tag prefix changed | vitest "tagged with the prefix ..." (1 failed, 12 passed) | vitest |

The mutants ran before the last test-only and `cfg` edit (the link test, `NoticeState` and its `serde` import gated to Windows); `green2` is after it.

## Not done / open
- Not run: the app, any notification, PC rows, a non-test Windows build, other platforms, `pnpm check`, the full suite.
- Stage 4 constants, T-P7, T-L7: not in this stage.
- No amendment requested. No commit or push.
