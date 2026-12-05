[EDITORIAL]

# Gate 2 round 1: #1131 stage B (Android content-URI arm of the native .bin export)

## Summary

Reviewer: opus-reviewer, fresh and read-only. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust`, HEAD `326f11d62`, uncommitted diff.

- The tracked part of the diff is byte-identical to `g2.diff` at the start and at the end of the review (`cmp` of `git diff` output). The new untracked test file matches the diff's new-file hunk after CRLF removal; its blob is `1e7cc46a6`. `g2.diff` has sha256 `039186B2…0B07`, as supplied. The worktree ends with the same status; `STAGE_B_HANDOFF.md` appeared during the review, written by the orchestrator, and was not touched by me.
- No SUBSTANTIVE finding. All four critical contracts hold on source reading and on execution:
  - the two-writer hand-over;
  - save format;
  - outcome truthfulness (MC-7910);
  - the security boundary and the shipped default (MC-6338, MC-7911).
- Four EDITORIAL items follow, each known-limitation or optional fix-in-this-PR. None blocks.
- Execution I ran myself:
  - Rust native_export tests: 65 passed.
  - Android `cargo check` on the final snapshot: OK.
  - Targeted vitest: 4 files, 156 tests passed.
  - svelte-check: 0 errors.
  - T1-B is red against base page code with the final fixture.
  - A checker probe of the new marker.

## Findings

### E1 EDITORIAL (known-limitation): a rejected open invoke with boot `none` on the document arm does not claim the document touched

- Where: `backuplocal.ts:1388-1391`. `settleRejectedNativeOpen` returns null without `claimTouched` when boot answers `none`.
- How it can happen on the URI arm after the `wt` opener ran:
  - The spawn_blocking task panics after `opener` returned and before the job insert (`native_export.rs:1087-1096`). The only candidates are `random_token` (a uuid/getrandom failure) and `json!`; `stat` is mapped to a bool.
  - Or the IPC reply of a `notFile`/`open-failed` refusal is lost while the page lives.
- Consequence: a JS failure before its first put reports `untouched` (`exportShell.ts:296-297`) for a document `wt` may have emptied. That is the letter of an MC-7910 violation.
- Likelihood: negligible. The handle is dropped on unwind, so this is never a two-writer case. The plan said this function stays unchanged (PLAN-B "Page").
- Optional fix: `if (tauriWriter.documentExists) tauriWriter.claimTouched()` in the boot-`none` branch. The cost is a refused remove attempt (`kept`) on an old host without the command.

### E2 EDITORIAL (fix-in-this-PR, optional): no checker test pins the new release marker

- `util/checkReleaseDist.mjs:14` gains `'risu-measure-native-export'`.
- Other knob keys have a "dist carrying the knob key is refused" row in `src/ts/drive/tests/exportMeasureRelease.test.ts`; this one has none.
- I probed by hand, on a scratch dist at `g2\dist-probe`:
  - a file holding `localStorage.getItem("risu-measure-native-export")` gives exit 1 and names the marker;
  - `x=1` gives exit 0.
- The release fold itself is proven only by CI `pnpm build` plus `pnpm check:dist` (`ci.yml:133-137`). The pattern `if (!MEASURE) return OFF` before the key read is the same as `putBackEnabled` in `measureFlag.ts`, whose key `risu-measure-putback` already passes CI. This is reasoning, not a build I ran.

### E3 EDITORIAL (known-limitation): the fake answers `busy` where Rust answers `exportBusy`

- Fake: `nativeExportFake.ts:396`, for a job in state `writing`.
- Rust: `open_uri_with` answers `exportBusy` (`native_export.rs:1070-1071`).
- The divergence is copied from the stage A path fake (`nativeExportFake.ts:383`). Page tests of the `exportBusy` branch therefore cannot come from the fake's default behaviour.
- No stage B test relies on it, and the page's entry gate refuses a new export while a job may write.

### E4 EDITORIAL (known-limitation): T1-B pins Android staging chunks at `CHUNK_MAX` (4 MiB), not `WRITE_CHUNK_BYTES` (8 MiB)

- Where: `backuplocalExportNativeAndroid.test.ts`, T1-B, `expect(Math.max(...dbChunks)).toBe(CHUNK_MAX)`.
- This is the implementer's deviation 1. It is stage A writer behaviour: `NativeExportWriter` hands buffers of `CHUNK_MAX`, and the chunked writer only splits.
- The I10 bound (≤ 8 MiB) holds. A later change to 8 MiB staging chunks, which I10 allows, would fail this assertion.
- Worth a line in the PR body, so the device timing rows read Android staging as 4 MiB calls.

## Contract checks (attack scenarios from the brief)

### Durability and hand-over: no two writers on one document

- **Slot guard across the opener.** `open_uri_with` takes `slot.guard()` at `native_export.rs:1069` and holds it through check, stale abort, staging, opener, stat and job insert (`1069-1112`). `boot` takes the same guard (`707-712`). So a boot after a rejected invoke waits and sees `open`, never `none`, while a job holds the document.
- **A panic in the opener.** It is caught inside the guard scope (`1087-1090`): the mutex is not poisoned, and the slot stays usable. Execution: `r17_an_opener_error_or_panic_answers_open_failed_kept` reopens successfully on the same slot after the panic.
  - Release profiles do not set `panic = "abort"` (`Cargo.toml:82-83` comment).
  - The plugin's `resolve_content_uri` panics through `unimplemented!()` on a null fd (`tauri-plugin-fs-2.6.0/src/android.rs:73-80`; Cargo.lock resolves 2.6.0).
- **The handle on a `notFile` refusal.** Dropped before the refusal returns (`1091-1095`). Execution: `r17_a_non_regular_handle_is_refused_kept_and_dropped_without_a_removal` uses a drop-tracking fake.
- **The handle on close.** `close` sets `*guard = None` under the lock before it answers `released` (`843-845`). Execution: `r17_close_of_an_empty_uri_job_drops_the_handle_before_it_answers_released`.
  - On the URI arm the empty check (`835-836`) needs `bytes == 0` and handle length 0.
  - A provider that ignored `t` would answer `notEmpty`. The page then aborts and fails (`backuplocal.ts:1570-1571`), which is the safe direction.
- **A stale `open` job holding the same document.** It is aborted before the new opener runs. `abort_open` → `dispose_output` takes and drops `out` (`651-657`, `615-621`).
- **The copy thread.** It drops `out` before it sets the terminal state (`run_export`, `1295-1303`).
- **Page fence (a).** The JS route runs only:
  - after `released` in the window (`backuplocal.ts:1570-1582`);
  - after a refusal, where Rust never inserted a job (`1451-1457`);
  - or after the boot paths of `settleRejectedNativeOpen` (`1388-1405`).
- **MB1.** The implementer's MB1 (in `mutants-out.txt`) is killed by T11-B (e) busy and notEmpty. T11-B (e) "close rejects" also asserts no `export_append_b64`.

### Save format

- The URI arm reuses the stage A `seal`, `keys`, `take`, `start`, `run_export` and `copy_all` unchanged: database last at `copy_all` `1217-1231`.
- Execution: `r18_a_full_uri_job_writes_the_same_bytes_as_a_path_job` compares the URI job's output byte for byte with a path job's over the same pieces, assets (including a missing one) and database.
- T1-B checks, on the page side, that the database appears once and last and that every asset is present. No persisted format changed.

### Outcome truthfulness (MC-7910)

- **Refusals before the opener answer `none`:** `target`, `exportBusy`, `busy`, `staging` (`1066-1086`). The command-level `platform` and app-data-dir refusals also come before the opener (`1380-1387`).
- **From the opener on, the answer is `kept`:** `open-failed` and `notFile` (`1089`, `1094`).
- **Disposal and copy-thread failure** now answer `Kept` with or without bytes for a non-removing arm (`618`, `1276-1278`).
- **Path arm unchanged:** `removes_on_failure` still matches `Path` only (`413-415`).
- **Executed tests:**
  - `r18_a_uri_failure_with_zero_bytes_is_kept_not_untouched` (`tooLarge`, 0 bytes, `kept`);
  - `r18_a_uri_failure_after_bytes_is_kept_and_removes_nothing`;
  - `r18_an_aborted_uri_job_is_kept_with_or_without_bytes_and_never_removes`;
  - `r18_a_terminal_uri_job_releases_with_its_recorded_kept_outcome`.
- **Fence (c).** `claimTouched` runs after the released in-window fallback (`backuplocal.ts:1578`) and after a `kept` refusal (`1453-1455`).
  - T11-B (f): the remove is attempted, the guard refuses it, and the outcome is `kept`.
  - T11-B (r): `kept` gives `kept` with a remove attempt; `none` gives `untouched` with no remove.
  - `firstWrite` stays true (`exportWriters.ts:280-282`), so the JS route's first call is `create: true`. T11-B (a) asserts `appendBox.calls[0].create === true`.
- **A `done` URI job reports `file: untouched`** (rust deviation 4). The page sets `target.known = 'kept'` before its final close (`backuplocal.ts:1553`), and `settle` prefers `known` (`nativeExport.ts:559`). So a failed final close still reads `kept`. Accepted.

### Security boundary and shipped default

- **`check_target` gates the plugin.** `open_uri_with` calls `crate::export_append::check_target(uri, own)` first (`1066`), and the opener receives only the `Url` that call returned (`1087`; the command passes it to `FilePath::Url(target)`, `1399`).
  - `own` is `app.config().identifier` (`1384`), the same source `export_append_b64` uses (`export_append.rs:125`). `tauri.conf.json:45` is `io.github.yor42.risutanium`, which equals the test `OWN`.
- **R12, executed.** All fixture refuse rows give `target`/`none` with zero opener calls and slot `none`. That includes the 7 own-provider forms (`uris.txt`) and the localhost forms, plus the export_append list, which matches `export_append.rs:193-205`. Every accept row reaches the opener once.
  - The fixture is tracked in git (`git ls-files`) and not ignored. CI runs no cargo step (`ci.yml` has no `cargo` line), so these Rust tests are evidence only from local runs like mine.
- **Non-mobile builds** refuse `platform`/`none` before anything else (`1380-1382`).
- **Plugin mode.** It is `wt`: options read false, write true, truncate true map to `"wt"` (`tauri-plugin-fs-2.6.0/src/lib.rs:378`).
- **No ACL change needed.** No app command manifest or capability lists app commands: `native_export_open_path` and `export_append_b64` appear only in `lib.rs` and the sources.
- **Shipped default.** `nativeExportEligible` (`nativeExport.ts:121-127`) needs `knob.android`.
  - `readNativeExportKnob` returns OFF when `!MEASURE` (`106-110`), and `parseNativeExportKnob` also returns OFF for `measure` false (`94-96`). The single caller reads the knob once and passes it (`backuplocal.ts:1761-1763`).
  - T2-B (7 rows) passes. The implementer's MB2a/b/b2 are killed.
  - The marker is listed (E2 covers the missing checker test).

## Tests: are they meaningful?

- **T1-B regression reproducer.** I re-ran it on base page code: `backuplocal.ts` and `nativeExport.ts` from `326f11d62` in my scratch copy, with the final test file and fake.
  - The first assertion fails: `AssertionError: every step is in the log: {"open":-1,"dbWrite":-1,"seal":-1,"keys":-1,"pieceWrite":-1,"take":-1,"start":-1}: expected false to be true`.
  - Overall: 10 failed, 10 passed. All T2-B rows pass on base, so the fake answers the JS route.
  - This closes the implementer's caveat that their red run predated the 18 MiB fixture.
- **Rust mutants:** MB3, MB4, MB6, MB9, MB10, from the implementer's logs; I did not re-run them.
  - I accept the MB4 test change (rust deviation 1): planting a node at the empty `out_path`, so a removing URI arm would pass the fence. Without it, the empty path masks removal; that is defence in depth, but it made MB4 unobservable.
- **TS mutants:** MB1, MB2a/b/b2, MB5a/b, MB7, MB8 and MT11, from `mutants-out.txt` (and its script `run-mutants.ps1`). All were killed by the named tests. I checked that the anchors in the script exist in the current source.
- **Not tested by design:**
  - the guard being held across the opener under a real interleave. There is no concurrency test; it is verified by source reading, and the plan required no test.
  - T20, which is a guard (passes before and after) for keep-alive.

## Deviations (implementer) dispositions

- **ts-result 1** (4 MiB staging chunks): ACCEPTED, see E4.
- **ts-result 2** (any unknown or empty token voids the knob): ACCEPTED. It is stricter than the plan text and consistent with "anything else is no knob".
- **ts-result 3** (refuse-open and reject-staging only on the document arm): ACCEPTED. The plan scopes both "with android", and T21 holds.
- **ts-result 4** (knob passed into eligibility): ACCEPTED.
- **ts-result 5** (reject-staging thrown at the database staging start): ACCEPTED. It comes after a real open and the encode, before any staging byte, and gives the same in-window path (`backuplocal.ts:1480-1483`, `1562`).
- **ts-result 6** (fake mirrors MC-7910): ACCEPTED.
- **rust-result 1:** ACCEPTED (above).
- **rust-result 2:** ACCEPTED; scratch only.
- **rust-result 3:** ACCEPTED (the Gate 1 E1 choice: its own `include_str!`).
- **rust-result 4:** ACCEPTED (above).
- **rust-result 5:** ACCEPTED. `app_roots` is unused on this arm.

## PLAN-B items left unmet

None found:
- The R12, R17, R18, T1-B, T2-B, T11-B (a)(e)(f)(r), T19, T20 and T21 rows exist and pass.
- The stage C JNI note is in `STAGE_B_HANDOFF.md:35`, closing the Gate 1 r2 F5 follow-up.

The N1-N7 device rows stay owed, as the plan says.

## Rebuttals from the previous round

None; this is round 1.

## Evidence (commands I executed; snapshot as in Summary)

1. `cargo test --lib native_export` in `src-tauri` with `CARGO_TARGET_DIR=…\1131b\g2\target`: `test result: ok. 65 passed; 0 failed; … 621 filtered out`. All R12/R17/R18 tests are listed ok. No warning names native_export.rs. Log: `g2\cargo-test.log`.
2. `cargo check --lib --target aarch64-linux-android`, with `CARGO_TARGET_DIR=…\g2\target-android` and NDK 30.0.16248370 clang (API 37): `Finished`, exit 0, 0 errors, 10 warnings, none naming native_export. Log: `g2\cargo-android.log`. This covers the final `native_export.rs`, modified 12:55:35; the implementer's Android check (12:51:51) predated that edit.
3. `node node_modules/vitest/vitest.mjs run` on `backuplocalExportNativeAndroid.test.ts`, `nativeExport.test.ts`, `backuplocalExportNative.test.ts` and `backuplocalExportAndroid.test.ts`: 4 files, 156 tests passed, exit 0. Log: `g2\vitest.log`.
4. svelte-check `--tsconfig ./tsconfig.json --threshold error`, with `NODE_OPTIONS=--max-old-space-size=8192`: `10669 FILES 0 ERRORS 5 WARNINGS`, exit 0. Log: `g2\svelte-check.log`.
5. Base red check in scratch copy `g2\mut`: the base page files written from `git show 326f11d62:…`, everything else from the snapshot, node_modules as a junction to the worktree's. Result as in "Tests". Log: `g2\base-red.log`.
6. Checker probe: `node util/checkReleaseDist.mjs g2\dist-probe` gives exit 1 with the marker present and exit 0 with it absent.

Source read for load-bearing claims:
- `tauri-plugin-fs-2.6.0/src/android.rs:37-81` and `src/lib.rs:376-378` (version from `src-tauri/Cargo.lock`);
- `export_append.rs:22-46, 117-166`;
- `native_export.rs:405-847, 1043-1114, 1199-1407`;
- `backuplocal.ts:1373-1584, 1755-1767`;
- `exportWriters.ts:247-382, 517-526`;
- `exportShell.ts:287-314`;
- `nativeExport.ts:73-127, 527-560`.

## Artifacts (all outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1131b\g2\`)

- `cur.diff` and `cur2.diff` (snapshot hashing), and the comparison parts `a.part`, `b.part`, `c.part`, `d.part`, `e.part`;
- `cargo-test.log`, `cargo-android.log`, `vitest.log`, `svelte-check.log`, `base-red.log`;
- `target\`, `target-android\` (cargo build dirs);
- `mut\` (scratch source copy holding the base page files; `node_modules` is a junction to the worktree's, so remove only the junction link, never recursively);
- `dist-probe\assets\index.js`;
- this report.
