STATUS: IMPLEMENTED (tests and mutants run on this Windows PC; D1, D2 and Linux not run)

# #2884 implementation, round 1

## Summary

- The plan and Gate 1 E1(a) are implemented in the worktree. No amendment requested.
- `sync_folder` 640 passed, 0 failed, 4 ignored; `writeback` 11 passed; `durable_write` 31 passed (release, Windows).
- The reproducer fails with `pull_flush`/`run_steps` as in the base. All mutants M1 to M13, and three extra ones, are killed.
- Caveats: one judgement in item 1 (the error-kind rule), one narrower wording in item 3, non-Windows not compiled.
- Not mine: `Agents/stages/410/S6-pc-rows.md` and `STAGE_HANDOFF-S6.md` became modified in the worktree during the run (the start status did not list them). I did not write or touch them.

## Checklist

1. **Met, with one stated judgement.** A failed drive flush (step 3) turns every `Ok` of the call into `Err`; no further carrier is tried. A failed fallback `full(path)` does the same unless its error kind is `NotFound` or `PermissionDenied`, which count as "the file could not be opened" and fail it alone. This needs no added machinery, and every other kind errs towards failing all. The one gap: a drive flush that failed with access-denied or not-found on an open write handle would fail only that file. The page stops on any `failed` key. The doc comment of `sync_batch` states the rule.
2. **Met.** A2, I5, T3, T7 and M8 follow item 1. T3 expects all four keys `failed`, `inlays` included. PLAN.md itself was not edited (outside my write list).
3. **Met, with a narrower wording in `pull_flush`.** `sync_batch` states the invariant as written. `pull_flush` states it for the case "where `sync_files` shares a drive flush between files", because the default (Linux, macOS) flushes file by file and keeps other files `flushed` when one fails, as item 8 requires.
4. **Met.** The two lines no test shows, see "Lines for the Gate 2 reviewer".
5. **Met.** T2 is the reproducer; T1 is existing tests with changed expected logs.
6. **Met in source, not compiled.** `sync_batch` and `no_sync_is_covered` carry `cfg_attr(not(windows), allow(dead_code))`. No non-Windows build was run.
7. **Met.** The three `#[ignore]` in `tests_timing.rs` have reasons. Nothing it measures changed. The ignored timing tests were not run.
8. **Met.** No page code, record, wire or vector change. Only `RealOps` on Windows overrides `sync_files`.
9. **Met.** CRLF kept in the four tracked files (LF count equals CRLF count); `tests_timing.rs` was LF and stays LF.

## Changed functions

- `writeback.rs`: new `sync_batch`, `no_sync_is_covered`, `commit_unsynced` (`cfg(windows)`); module header; 6 new tests.
- `durable_write.rs`: `FileOps::sync_files` (default), `RealOps::sync_files` (`cfg(windows)`); test `Minimal` records `sync_file` calls; T10 new, T11 extends `the_batch_defaults_keep_the_per_file_flush`.
- `sync_folder/pull.rs`: `pull_flush`, `run_steps`, doc comments, `HashSet` import.
- `sync_folder/tests_pull.rs`: `FlushOps` (`batched`, `sync_files`, `sorted_log`), changed logs in the two T1 tests, T2 and T3 new.
- `sync_folder/gc/tests_timing.rs`: `#[ignore]` reasons only. `gc.rs`: unchanged by me.

## Lines for the Gate 2 reviewer (no test shows either)

- `writeback.rs`, `commit_unsynced`: `if !no_sync_is_covered(device.device_type, device.characteristics, &name) {`
- `durable_write.rs`, `RealOps::sync_files`: `crate::writeback::sync_batch(paths, crate::writeback::commit_unsynced, |path| self.sync_file(path))`

## Test commands

Build (from the worktree root): `bash C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncflush/build.sh` (exit 0; 2 warnings, both in files not touched: `saf_tree/key.rs`, `sync_folder/tests_gc.rs`).

With `TMP` and `TEMP` set to `...\syncflush\tmp`, in `src-tauri`, binary `...\syncflush\target\release\deps\alib-149367bf515e34da.exe`:

- `<exe> sync_folder`: ok, 640 passed, 0 failed, 4 ignored
- `<exe> writeback`: ok, 11 passed, 0 failed
- `<exe> durable_write`: ok, 31 passed, 0 failed

The mutant build reused the same target folder and file name, so I rebuilt from the worktree afterwards and reran the three filters (same counts). The binary now there contains no `RISU_MUT` string. A copy of the mutant binary is `...\syncflush\mut\mutant.exe`.

## Reproducer (T2, `RISU_MUT=prefix`: `pull_flush`/`run_steps` as in the base, on the new seam and tests)

```
s4bd_flush_batched_files_take_one_drive_flush_per_folder_after_every_commit
assertion `left == right` failed
  left: ["f:assets/a.png", "d:assets", "d:", "f:assets/b.png", "f:assets/c.png", "f:inlays/m-1", "d:inlays"]
 right: ["c:assets/a.png", "c:assets/b.png", "c:assets/c.png", "c:inlays/m-1", "f:assets/a.png", "f:inlays/m-1", "d:assets", "d:", "d:inlays"]
```

The same value also fails T3 and both T1 tests. It was not run on a raw `c9abd7891` checkout.

## Mutants

One scratch build of a copy under `...\syncflush\mut` (script `...\syncflush\mut-make.ps1`), faults behind `RISU_MUT`. Each value ran `s4bd_flush sync_batch only_a_local_ntfs commit_unsynced the_real_sync_files the_batch_defaults` (30 tests; 30 passed with no value set).

| Mutant | Failing test(s) | Failure text |
|---|---|---|
| M1 `sync_file` per file in `pull_flush` | T2, T3 | T2 left: `f:a, f:b, f:c, f:m-1, d:...`, no `c:` |
| M2 `sync_files` per entry, files still before folders | T2, T3 (T1 passes, as Gate 1 E3 said) | T2 left: `c:a, f:a, c:b, f:b, c:c, f:c, c:m-1, f:m-1, d:...` |
| M2b `sync_files` per entry, interleaved with folders | T1 (both), T2, T3 | T1 left: `f:q/a, d:..., f:p/b, f:m-1, d:inlays` |
| M3 drive flush result ignored | T3, T7 | T3 left `[0,0,0,0]` right `[2,2,2,2]` |
| M4 drive flush before the commits | T4 (also T2, T3, T5, T6, T7) | T4 "one drive flush, after all the commits": left `[0]` right `[8]` |
| M5 fallback removed | T5, T6 | T5 left `([true,false,true], ["a/1"])` |
| M6 lost worker's files count as committed | T6 | left `["a/0"]` right `["a/1","a/5","a/9","a/0"]` |
| M7 one drive flush per request | T7, T2 | T7 left calls `["a/1"]` right `["a/1","b/3"]` |
| M8 next file of the folder tried after a failed flush | T7, T3 | T7 left calls `["a/1","a/2","b/3"]` right `["a/1"]` |
| M9 remote check removed | T8 | `a remote volume` |
| M10 any file system name | T8 | `"ReFS"` |
| M11 read-only open | T9 | `the commit answered status 0xc0000022` |
| M12 default `sync_files` returns `Ok` | T11 | left `[]` right `["one","two"]` |
| M13 fallback error becomes `Ok` | T5, T10 | T10 `called Result::unwrap_err() on an Ok value` |
| M14 (extra) failed flush fails only its folder | T3, T7 | T3 left `[2,2,2,0]` right `[2,2,2,2]` |
| M15 (extra) failed fallback flush does not fail the call | T5 | left `[true,false,true]` right `[false,false,false]` |

## Not done

- D1 (`timing_flush_of_every_asset`) and D2 (`commit_unsynced` on an SMB path): both are required before Gate 2 by the plan. D1 is yours; D2 was not in my brief and was not run.
- No Linux or macOS compile or test run. No `pnpm` command. No commit, no push.
- PLAN.md was not updated for item 2.

## Assumptions

- Gate 1 E1(a) wording and the brief's item 1 override the plan's "other folders are unaffected".
- A carrier file that vanishes before its flush fails the whole call (plan: the folder); nothing is lost, the next Sync repeats.
