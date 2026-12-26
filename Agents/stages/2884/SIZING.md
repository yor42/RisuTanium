# #2884 sizing: the flush after an interrupted pull (2026-12-26)

Base: `c9abd7891`. Tier 2: it changes how a pull's writes are made durable (contract: durability and commit order).
Rulings: MC-15734 (scope cut, background only), MC-16770 to MC-16773 (what may block), MC-14060.

## Trigger and mechanism

- An interrupted pull is dropped by the recovery, which sets `flushOwed` (`base.rs`, `pullRecovery.ts`). The next pull's W1 then lists every referenced asset and inlay, also those found `equal` (`pullWriteSet.ts`), and N16 waits for it (`pullCommit.ts`). `pull_advance` clears the flag.
- Native: `sync_folder_pull_flush`, `run_pull_flush` -> `pull_flush` -> `flush_plan` -> `run_steps` (`src-tauri/src/sync_folder/pull.rs`), one file after the other: `FileOps::sync_file` = open for write + `sync_all`, on Windows `FlushFileBuffers`. The page splits the keys into requests of at most 65,536 keys and 4 MiB.
- `FlushFileBuffers` sends a cache-flush command to the drive for every file, also for a file with nothing to write. That command is most of the cost (table below: opening alone is about a sixth).

## Measured (this PC, NVMe SSD, NTFS, 4 KiB synthetic files, other sessions running)

Release build of the crate, the real `run_pull_flush` (`gc/tests_timing.rs`, uncommitted):

| Assets | flush right after creation | repeated, nothing left to write |
|---|---|---|
| 5,000 | 6.4 s | 5.2 s, 5.1 s |
| 30,000 | 36.2 s | 72.6 s, 52.2 s |
| 450,000 | 525.4 s | not run (the run was stopped after the first round) |

After the change, the same test and PC (the 450,000 row is in STAGE_HANDOFF.md):

| Assets | flush right after creation | repeated |
|---|---|---|
| 5,000 | 0.55 s | 0.44 s, 0.43 s |
| 30,000 | 2.9 s | 2.4 s, 2.3 s |

Standalone program, the same per-file steps (`symlink_metadata`, open for write, flush), files with nothing left to write:

| Way | 20,000 files | 450,000 files |
|---|---|---|
| full flush of each file, 1 thread (today) | 19.3 s, 17.2 s | - |
| the same, 4 threads / 8 threads | 8.4, 8.2 s / 4.5, 4.3 s | - / 93.2 s |
| open and close only | 3.2 s, 3.4 s | - |
| `NtFlushBuffersFileEx(FLUSH_FLAGS_NO_SYNC)` per file, then one full flush, 1 thread | 2.6 s, 3.0 s | 61.7 s |
| the same, 4 threads | 1.0 s, 1.2 s | 26.1 s, 18.0 s |

Conclusion: today's flush is not fast enough for a normal large library. Not measured: a cold file cache after a restart, a hard disk or SATA SSD, Linux, macOS.

## What Windows documents (`winnt.h`, SDK 10.0.26100, comments above the flags)

- `FLUSH_FLAGS_NO_SYNC` (0x2, Windows 8 on): "will commit both the data and metadata changes for the given file from the Windows in-memory cache. This will NOT send a SYNC to the storage device to flush its cache. Not supported on volume handles."
- Flags 0 (what `FlushFileBuffers` does): the same for the file, and "Send a SYNC command to the underlying storage device to commit all written data in the devices cache to persistent storage."
- The Microsoft reference lists NO_SYNC for NTFS, FAT and exFAT, not for ReFS. The plan uses it only on a local NTFS disk; network shares keep the full flush.
- INFERENCE to be judged by the reviewer: files committed with NO_SYNC, then one successful full flush on the same volume, are as durable as a full flush of each.

## Options

| | Cost at 450,000 | Risk |
|---|---|---|
| A. Flush only what the interrupted run wrote | near zero | needs a durable list written before each write, a new record member and a fallback; the list is itself flushed during every pull |
| B. Show progress | minutes stay; a save still stops the pull | none, no gain |
| C. Accept | minutes | normal saves keep stopping the pull |
| D. Same complete set of files, one drive flush per request instead of one per file | about 20 to 60 s | rests on the Windows documentation above; no list, no record change, no migration |

Recommended: D. Every referenced file is still covered, so nothing unknown can be missed. It also makes W1 of a first pull and W2 faster.

## Bounds for the plan

- Files: `src-tauri/src/sync_folder/pull.rs`, `durable_write.rs` and/or `writeback.rs` (`sync_concurrently` exists, 4 workers), their tests. No page code, no wire change (one status byte per key), no record, `.bin`, `.rtb` or store2 change. `FileOps` has many substitutes: a new method needs a default that keeps the full flush.
- A key may be answered `flushed` only after the drive flush that covers it succeeded. A failed drive flush makes every key it covers `failed`. A file whose NO_SYNC flush fails or is not supported (another file system, a filter) falls back to the full flush of that file.
- Order: every file first, then the directories with full flushes, then the answers. Say which handle carries the drive flush, whether a directory flush is proven to send it, and what holds when `assets` is a junction to another volume.
- Linux and macOS: behavior stays unless the plan shows a gain without weakening it; the tests must run on Linux CI and on Windows.
- Name the state after a power cut at each step: during NO_SYNC flushes, before and after the drive flush, before N16.
- Out: #2806, Android (#2588), progress display (S7, #2587).

## #2806

Not now. Its design depends on how Android's stores behave, and Android's sync folder (#2588) is not built and waits for S7 (#2587). It stays open; MC-15734 stands.

## DIAG-4 (time of `recover` with 3 roots; the walk is part of it)

Release build, real packs and indexes on the disk, 4,000 small objects per pack; view already taken, warm file cache.

| Assets | Buckets of the 3 roots | Bucket bytes read | `recover` | first view / later views |
|---|---|---|---|---|
| 100,000 | shared | 13 MiB | 0.55 to 0.83 s | 0.5 s / 0.1 s |
| 100,000 | all different | 40 MiB | 1.1 to 1.3 s | 0.7 s / 0.1 s |
| 450,000 | shared | 60 MiB | 2.9 to 3.2 s | 2.0 s / 0.3 to 0.4 s |
| 450,000 | all different | 182 MiB | 4.6 to 4.9 s | 2.2 s / 0.4 s |

Usable: no change proposed. Peak working set of the test process: 392 MB, set-up included. The synthetic tree has almost no chat units, so a library with many chats adds the reading of its unit bodies; that part is not measured.
