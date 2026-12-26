STATUS: PLAN READY

> Changed by Gate 1 E1 (a) (`gate1-r1.md`): a failed drive flush fails every key of the request, in every folder. This replaces the Summary bullet on it, step 3, A2, I5, the failure table, T3, T7 and M8 below. `impl-1.md` describes what was built.

# #2884 plan r1: one drive flush per folder and request, instead of one per file

Base `c9abd7891`, branch `claude/syncflush`, Tier 2. Contract: durability and commit order. Nothing was built or run for this plan.

## Summary

- Option D is sound **on a local NTFS volume only**. Two limits come from the sources and are not in the sizing:
  1. Microsoft lists `FLUSH_FLAGS_NO_SYNC` for NTFS, FAT and exFAT, **not ReFS**.
  2. On a network share (a redirected `%APPDATA%`), one full flush of one file is not shown to cover the other files. The share can still report the name "NTFS".
- So each file's own open handle is checked (local disk and NTFS). Everything else gets today's full flush of that file.
- The drive flush is `sync_file` (`FlushFileBuffers`) on **a regular file of the same folder**, made after every worker has ended. No directory handle is trusted for it. One such flush per folder makes a junction to another volume correct without comparing volumes.
- Every failure of the fast step falls back in one place. A failed drive flush makes every key of that folder `failed`.
- Native code only: `writeback.rs`, `durable_write.rs`, `pull.rs`. No page, wire, record, `.bin`, `.rtb` or store2 change. Linux and macOS keep one full flush per file.
- About 110 production lines and 190 test lines. No open product question.

## Requirements and scope

1. After an interrupted pull, the flush of all referenced files no longer sends one drive flush per file on Windows/NTFS.
2. A key is `flushed` only after a successful drive flush that began after that file's data was handed to the drive, and after every folder above it was flushed.
3. The set of files, the statuses, the refusals and the page's rules (N16 after W1, N21 after W2) stay as they are.

In scope: every `pull_flush` request (W1, W2, the vector tree, held sides, the resumed pull in `syncRun.ts`), because they share one function. Out: #2806, Android (#2588), progress display (#2587), other callers of `sync_file`.

## Approach and stages

One stage, one PR.

### 1. `writeback.rs`: `sync_batch` (all platforms, no OS call, testable everywhere)

```
pub(crate) fn sync_batch(
    paths: &[PathBuf],
    commit: impl Fn(&Path) -> io::Result<()> + Sync,   // file cache to drive, no drive flush
    full: impl Fn(&Path) -> io::Result<()>,            // today's full flush
) -> Vec<io::Result<()>>                               // one per path, input order
```

Order, fixed:

1. `sync_concurrently(paths, commit)`: 4 workers. It joins all of them before it returns.
2. For every path whose result is `Err`, whatever the reason: `full(path)` on the calling thread. That result replaces the first one.
3. For every distinct `path.parent()` with at least one `Ok`: `full(first Ok path of that folder)`, **once**. If it fails, every `Ok` of that folder becomes `Err`. It is not tried again with another file, because a second drive flush can succeed after a failed one has lost data.

A file made durable in step 2 also depends on step 3. That is one flush more than needed and avoids a third state.

### 2. `writeback.rs`: `commit_unsynced(path)` (`cfg(windows)`)

1. Open with `OpenOptions::new().write(true)`, as `RealOps::sync_file` does.
2. On that handle, `NtQueryVolumeInformationFile` twice: `FileFsDeviceInformation` (4) and `FileFsAttributeInformation` (5). A small pure function, `no_sync_is_covered(device_type, characteristics, fs_name) -> bool`, is true only for `FILE_DEVICE_DISK` (7), without `FILE_REMOTE_DEVICE` (0x10), named exactly `NTFS`. A failed query or `false` gives `ErrorKind::Unsupported`.
3. `NtFlushBuffersFileEx(handle, FLUSH_FLAGS_NO_SYNC = 2, null, 0, &iosb)`. Only a return of exactly 0 is `Ok`. Every other value, other success codes and `STATUS_PENDING` included, is `Err`.

Declare both functions with `#[link(name = "ntdll")]`; the repository declares its kernel32 calls the same way. No new crate.

The check runs per file, not per folder: the handle already resolves any junction, and no memo is needed. Its cost was not measured; D1 shows it.

### 3. `durable_write.rs`: `FileOps::sync_files(&self, paths: &[PathBuf]) -> Vec<io::Result<()>>`

- Default: `sync_file` for each path in order. All substitutes and all non-Windows builds keep the full flush.
- `RealOps`, `cfg(windows)` only: `sync_batch(paths, commit_unsynced, |path| self.sync_file(path))`.
- `FileOps` is not `Sync` and several substitutes hold `RefCell`, so the threads must stay inside this method and not in `pull.rs`.

### 4. `pull.rs`: `pull_flush` and `run_steps`

- The selection loop, `flush_plan`, `tree_steps`, `list_tree` and `run_pull_flush` are unchanged.
- `pull_flush` collects the distinct `SyncStep::File` keys of all plans, in first-met order, calls `ops.sync_files` once and keeps `key -> bool`.
- `run_steps` looks a `File` step up in that map (missing means `false`). `Dir` steps stay as today: a full `sync_dir`, once per call, with a failure kept.
- Update the doc comments of `pull_flush` and `run_steps`, and the module header of `writeback.rs`.

Resulting order of a request: all files to the drive, fallbacks, one drive flush per folder, folders with full flushes, reply.

### Which handle carries the drive flush, and why

| Candidate | Verdict |
|---|---|
| Regular file in the same folder, full flush after the join | **Chosen.** It is the call today's guarantee already rests on |
| Directory handle (`sync_dir`) | Rejected as carrier. Nothing found proves it for NTFS. Microsoft's FAT sample says "Flush a directory does nothing" for the file-system part. The folder flushes stay for their present purpose |
| Volume handle | Rejected: needs administrator rights |

Evidence that a full flush of a file with nothing left to write still reaches the drive:
- Microsoft documents flags 0 as "the underlying storage is synchronized to flush its cache", without a condition (NTFS, ReFS, FAT, exFAT).
- The sizing measured already-clean NTFS files at about 0.9 ms each with the full flush, against about 0.16 ms for open and close and about 0.14 ms with NO_SYNC. The difference is the drive command.
- Microsoft's FAT driver sample passes every flush on to the device except the DATA_ONLY and NO_SYNC kinds. It does not test whether the file was dirty.

Why it covers the other files: a drive flush covers every write the drive accepted before the flush began. Step 1 has joined all workers, so all those writes were accepted. This remains an INFERENCE from the documentation for the reviewer to judge; no power-cut test was made.

Junction to another volume: a link can redirect a folder, and links at the file key are already excluded (`symlink_metadata().is_file()`, and `file_type()` in `list_tree`). All regular files reached through one parent path are therefore on one volume. `assets`, `assets/p` and `inlays` each get their own carrier.

### Workers

4, the existing `WORKERS`. At 450,000 files the sizing measured 61.7 s with 1 thread and 18.0 to 26.1 s with 4. More than 4 was not measured for this method, and a hard disk was not measured at all, so there is no basis for a higher number.

## Expected files

| File | Change | Lines (estimate) |
|---|---|---|
| `src-tauri/src/writeback.rs` | `sync_batch`, `commit_unsynced`, `no_sync_is_covered`, tests | 85 + 110 |
| `src-tauri/src/durable_write.rs` | `sync_files` default and `RealOps` override, tests | 15 + 30 |
| `src-tauri/src/sync_folder/pull.rs` | `pull_flush`, `run_steps`, comments | 15 |
| `src-tauri/src/sync_folder/tests_pull.rs` | `FlushOps` batch mode, 2 changed logs, 2 new tests | 50 |
| `src-tauri/src/sync_folder/gc.rs`, `gc/tests_timing.rs` | already written, uncommitted | 157 |

`sync_batch` is unused in non-test builds outside Windows. Mark it as `FsCommitFd` is marked (`cfg_attr(not(windows), allow(dead_code))`).

## Invariants and compatibility

- I1. No `flushed` before a successful full flush that started after the file's own commit returned.
- I2. A drive flush vouches only for files of its own folder.
- I3. The fast step is used only when the file's own handle says local disk and NTFS. Unknown means the full flush.
- I4. An error, a panic or a worker that did not start never counts as committed.
- I5. A failed drive flush fails the whole folder and is not repeated in that call.
- I6. Files before folders; each folder once; a failed folder fails every entry under it (as today).
- Reply bytes, request caps, refusals and records are unchanged. MC-350: nothing stored changes, so no migration.

### Behavior per failure

| Failure | Result |
|---|---|
| NO_SYNC refused, other file system, network share, failed volume query | full flush of that file; its result decides |
| Fast flush fails with an I/O error | the same; `failed` if the full flush fails too |
| Worker does not start, or panics | its files get the full flush on the calling thread |
| File vanishes after the check, before the open | both opens fail: that key is `failed`, as today |
| Drive flush fails, or its file cannot be reopened | every key of that folder with a committed file is `failed`; other folders are unaffected; a tree entry with a file there is `failed` |
| Folder flush fails | every entry under it is `failed`, as today |
| Any `failed` in W1 | the page stops with `flush-failed` before N16; nothing is committed (unchanged) |

### State after a power cut

| Moment | On disk | Next start |
|---|---|---|
| During step 1, or before the drive flush | some files may be missing, old or incomplete; the record still names the pending pull; no key was answered | recovery drops the pull and sets `flushOwed`; the next pull compares again and flushes the full set |
| After one folder's drive flush, before the others | that folder's data is durable, its folder entries perhaps not; no reply was sent | the same |
| After the folder flushes, before the reply or before N16 | this request's files are durable; the record is unchanged | the same; the work is repeated, nothing is lost |
| Between two requests of one W1 | earlier requests durable, later ones not; N16 not written | the same |
| After N16 | every `pre` key was `flushed` before N16, so all additive files are durable | the pull resumes or finishes as today |
| During W2, before N21 | the record is `landed`; replaced files may not be durable | the resumed pull handles `replacing` as today; N21 is not written |
| After N21 | every `post` key was `flushed`; `flushOwed` is cleared | normal |

### Linux and macOS

Unchanged: one `sync_all` per file, one thread, through the default method. Only the order inside a request changes (all files, then folders). A faster way was not measured there. macOS probably allows the same design (`fsync` per file, one `F_FULLFSYNC`), but that needs its own evidence.

## Acceptance scenarios

- A1. Many files in one folder on NTFS: one drive flush for the folder, all keys `flushed`.
- A2. Drive flush fails: no key of that folder is `flushed`; another folder is unaffected.
- A3. The fast step is unavailable for one file or for all: each gets the full flush and is answered by it.
- A4. Two folders: each has its own drive flush.
- A5. A worker is lost: its files are still fully flushed.
- A6. Statuses, order of replies, tree, absent keys and refusals as today.
- A7. ReFS, FAT or a network share never uses the fast step.
- A8. The real path at 450,000 files is measured after the change (D1).

## Required tests

All are DESIGNED, NOT DEMONSTRATED.

`FlushOps` gets a `batched: bool`. When it is false, `sync_files` logs `f:` per file as now. When it is true, it calls `sync_batch` with a commit step that logs `c:<key>` and a full step that logs `f:<key>`. The `c:` events are sorted before comparison, because 4 workers write them.

| Id | Test | Class and OS | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | Existing `s4bd_flush_a_file_key_syncs_its_parent_...` and `s4bd_flush_an_error_at_the_parent_...` with the new logs: all `f:` first, then folders | regression reproducer for the request order; Linux CI and Windows | raw `c9abd7891`; compiles there and fails on the log comparison (`d:` events stand between `f:` events) | real files, `FlushOps` |
| T2 | Batched: 3 files in `assets`, 1 in `inlays`. Log is 4 `c:`, exactly 2 `f:`, then folders; 4 keys `flushed` | regression reproducer, the counting test; both | `c9abd7891` cannot compile it. Demonstrate on the new seam and tests with `pull_flush`/`run_steps` as in the base: fails with 4 `f:` and 0 `c:` | real files, `FlushOps` |
| T3 | Batched, first `assets` file's `f:` fails: all `assets` keys `failed`, `inlays` `flushed`, no `d:assets` in the log | guard for the new rule; both | not applicable | as T2 |
| T4 | `sync_batch`: when `full` first runs, every commit has returned (commits sleep a few ms and count) | guard; both | not applicable | closures |
| T5 | `sync_batch`: one commit fails: `full` runs for it; `Ok` if that succeeds, `Err` if it fails; the others are untouched | guard; both | not applicable | closures |
| T6 | `sync_batch`: a commit panics: every file of that worker gets `full` | guard; both. The existing `refuse_start` test covers a worker that does not start; both cases arrive as `Err` | not applicable | closures |
| T7 | `sync_batch`: paths in two folders: `full` once per folder. With one failing, only that folder fails and `full` is not called for it again | guard; both | not applicable | closures |
| T8 | `no_sync_is_covered`: local NTFS disk true; ReFS, FAT32, exFAT, empty name, remote "NTFS" and another device type false | guard; both (pure function) | not applicable | values |
| T9 | `commit_unsynced` on a real temp file is `Ok`; a missing file is `Err` | guard for the two OS calls; **Windows only**, needs `%TEMP%` on local NTFS (say so in the assertion) | not applicable | real file |
| T10 | `RealOps.sync_files` on present, missing, present gives Ok, NotFound, Ok | compatibility guard; both | new method, so no pre-fix run | real files |
| T11 | Extend `the_batch_defaults_keep_the_per_file_flush`: the default `sync_files` calls `sync_file` once per path | guard; both | not applicable | `Minimal`, with a counter in `sync_file` |

Unchanged and expected to pass before and after (compatibility guards): all other `s4bd_flush_*` rows, `TREE_LOG`, both `flush_plan` rows, `flush_replies` in `tests_vectors.rs` with its vector file, `s5n_held_entries_...`, and all page tests.

CI builds and tests Rust on Linux, so T9 and the Windows override need a local Windows run. The PR body states that run.

Diagnostics (no assertion on time):
- D1. `timing_flush_of_every_asset`, release build, 5,000 / 30,000 / 450,000 files, after the change. **Required before Gate 2.** It is the evidence for A8 and shows the cost of the volume check. If 450,000 files take longer than about 62 s (the 1-thread figure), stop and look at the volume check.
- D2. Call `commit_unsynced` once on an SMB path (for example `\\localhost\C$\...`, where the account allows it): it must answer `Unsupported`. **Required before Gate 2**, because the value and the meaning of `FILE_REMOTE_DEVICE` are from memory. If no share is reachable, the reviewer checks both against `wdm.h`.

### tests_timing.rs

Commit it. It is the only measurement on the real `run_pull_flush`, D1 needs it, it is `#[ignore]`d, and the repository already has ignored measuring tests (`tests_pull.rs`, `reply_store.rs`). Its DIAG-4 half belongs to the numbers in SIZING.md. Add a reason to each `#[ignore]`, as the one in `tests_pull.rs` has.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| M1. `pull_flush` calls `sync_file` per file instead of `sync_files` | T2 |
| M2. `pull_flush` calls `sync_files` once per entry | T1 and T2 |
| M3. `sync_batch` ignores the result of the drive flush | T3 |
| M4. the drive flush runs before the commits are joined | T4 |
| M5. step 2 (fallback) removed | T5 |
| M6. a panicked or unstarted worker's files count as committed | T6 |
| M7. one drive flush per request instead of per folder | T7 |
| M8. after a failed drive flush, the next file of the folder is tried | T7 |
| M9. the remote check removed | T8 |
| M10. any file system name accepted | T8 |
| M11. the file opened read-only in `commit_unsynced` | T9 |
| M12. the default `sync_files` returns `Ok` without flushing | T11 |
| M13. a missing file's error dropped (fallback error becomes `Ok`) | T5 and T10 |

No test can tell flag 2 from flag 1 (data only, no metadata): both succeed. The reviewer checks the constant against `winnt.h` (`FLUSH_FLAGS_NO_SYNC 0x00000002`, read for this plan).

## Risks and trade-offs

- The main risk is the inference that one drive flush covers the earlier writes of the same volume. It is the documented purpose of the two flags, but was not tested by cutting power.
- Known limitation: ReFS, FAT, exFAT, network shares, Linux and macOS keep today's speed. On Windows the fallback also opens each file twice.
- Known limitation: if the carrier file is deleted between its commit and the drive flush, the whole folder is `failed`, not one key. The pull stops and the next Sync repeats it; nothing is lost.
- Known limitation: a full flush that succeeds after a failed fast flush is trusted. Today's code has the same exposure when Windows' own background write failed earlier. Loss needs a failing drive and a power cut.
- Not measured: cold file cache after a restart, hard disk, SATA SSD.
- The page's test double (`syncNativeFake.ts`) still logs file, then folders, per entry. Its statuses match; only the internal order differs. Not changed.
- MC-8040: no new restriction for the user.

## Premises

REOPENED (read for this plan):
- `pull_flush`, `run_steps`, `flush_plan`, `list_tree` and the command, which runs under `spawn_blocking` (`pull.rs`).
- `FileOps`, `RealOps::sync_file` and `sync_dir` (`durable_write.rs`); `sync_concurrently` joins all workers and maps a lost worker to `Err` (`writeback.rs`).
- `pullWriteSet.ts` and `pullCommit.ts`: N16 waits for `pre`, N21 for `post`; any answer other than `flushed` stops.
- `winnt.h` 10.0.26100, the flag comments and values.
- Microsoft Learn, `NtFlushBuffersFileEx`: supported file systems per flag, write or append access needed, minimum Windows 8.
- Microsoft's `fastfat` sample, `flush.c`: which flushes go to the device; directory flush.

INHERITED FROM SIZING: all timings; `FlushFileBuffers` equals flags 0; the recovery sets `flushOwed`.

FROM MEMORY, to be confirmed: `FILE_REMOTE_DEVICE` = 0x10 and that SMB sets it (D2); information classes 4 and 5 (T9 fails if they are wrong); that std's `sync_all` calls `FlushFileBuffers` (std source is not installed here).

## Open items

- Product questions: none. No new decision is proposed.
- For the orchestrator: run D1 and D2 before Gate 2. SIZING.md should gain one line: NO_SYNC is not documented for ReFS, and network shares are excluded.
- Artifact of this run: `%TEMP%\risu-b715\syncflush\fastfat_flush.c` (downloaded source, read only).
