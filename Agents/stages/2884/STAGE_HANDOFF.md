# #2884 stage handoff: the flush after an interrupted pull

For the orchestrator of S7 (#2587). PR #3029, branch `claude/syncflush`, base `c9abd7891`.

## Result

- Windows, local NTFS disk: the flush of every referenced asset (`sync_folder_pull_flush`) takes 43 to 44 s for 450,000 assets instead of 525 s, and 2.3 to 2.9 s for 30,000 instead of 36 to 73 s. Release build, 4 KiB synthetic files, one NVMe SSD, warm file cache. Tables: `SIZING.md`.
- Every referenced file is still flushed. Only the drive's cache-flush command is sent once per folder and request instead of once per file.
- DIAG-4 (obligation 6 of the S6 handoff) is measured: `recover` with its walk takes 2.9 to 4.9 s for 450,000 assets and 3 roots. Usable, no change.

## Decisions

- Not built: a list of what the interrupted run wrote. It would need a durable list and a fallback; sending one drive flush per folder keeps the full set of files and changes no record.
- `writeback.rs`: `commit_unsynced` writes a file out without a drive flush and refuses anything but a local NTFS disk. `sync_batch` gives a refused file its full flush, then makes one full flush per folder. When a drive flush fails, every file of the call counts as not flushed.
- `FileOps::sync_files` is the seam. Its default is one full flush per file; only `RealOps` on Windows overrides it.
- That one drive flush covers the earlier files rests on Microsoft's documentation of the two flags (`winnt.h`). No power-cut test was made.
- No maintainer ruling was needed, so there is no MC entry.

## Changed files

`src-tauri/src/writeback.rs`, `durable_write.rs`, `sync_folder/pull.rs`, `sync_folder/tests_pull.rs`, `sync_folder/gc.rs` (the test module declaration), `sync_folder/gc/tests_timing.rs` (new, ignored timing tests).

## For S7

- A very large library (450,000 assets) still waits about 45 s after an interrupted pull on Windows with a local NTFS NVMe disk, without a progress display, and a save during that time stops the pull. Show a busy state.
- Network shares, ReFS, FAT, exFAT, Linux and macOS keep one full flush per file; their speed was not measured.
- #2806 stays open: its design needs Android's stores, and Android's sync folder (#2588) is not built.

## Not measured

A hard disk or SATA SSD, a cold file cache after a restart, Linux and macOS, the walk over a library with many chats.

## Evidence

`PLAN.md` (r1; the rule for a failed drive flush was changed by Gate 1 E1, see `gate1-r1.md`), `ambiguity.md`, `impl-1.md` (reproducer and 16 mutants), `gate2-r1.md` (EDITORIAL on `1333974ea`; its corrections are one comment, one test case and records).

## Tests

Windows, release, on `1333974ea`: `sync_folder` 640 passed, 4 ignored; `writeback` 11; `durable_write` 31; 0 failed. The case added after Gate 2 ran with `writeback.rs` compiled on its own: 12 passed. Linux: the Rust check of PR #3029. No open issue is left by this ticket.

## Commands

Timing: `RISU_TIMING_N=450000 cargo test --release --lib sync_folder::gc::tests_timing::timing_flush -- --ignored --nocapture --test-threads=1` (a heavy job; writes about 2 GB under the temp directory).
