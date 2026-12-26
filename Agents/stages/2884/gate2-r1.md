[EDITORIAL]

# Gate 2, round 1: #2884, PR #3029, diff c9abd7891..1333974ea

## Summary

- The code keeps the contract. I found no path in which a key is answered `flushed` while its bytes, or a folder above it, are only in the Windows cache or the drive's cache.
- 0 SUBSTANTIVE, 3 EDITORIAL, 1 test improvement I recommend, no Maintainer question, no new-risk hold.
- The approval depends on green CI for `1333974ea`. When I looked, the Linux Rust job, the build/type check and the Node smoke test had passed. The six unit test shards and the Linux bundle were still pending.
- D1 at 450,000 files finished during this review: 43.0, 44.1 and 43.3 s (before: 525.4 s). This is under the plan's stop line of 62 s.
- No power-cut test exists. That one drive flush covers earlier writes still rests on Microsoft's documentation.

## Findings

### E1. EDITORIAL, known-limitation: a file locked by another program fails the whole request

- **What happens:** the brief (item 1) says a file that cannot be opened fails alone. The code decides by error kind, and Windows reports a locked file (error 32) as `Uncategorized`. So it counts as a failed drive flush and turns every `Ok` of the request into `Err`. I ran this: with the first of 4 files locked, all 4 results were errors. A read-only file and a missing file do fail alone.
- **Steps:** another program (virus scanner, backup) holds an asset open without write sharing while the pull flushes it, during both the fast try and the full flush.
- **Likelihood:** rare.
- **Loss:** none. W1, W2, the held side and `keepMineOverPull` stop on one failed key as they do on many, and the next Sync repeats. The difference is the message: `count` is the whole request instead of 1, and `refs` (the first 8 keys) may not name the locked file. In W2 every replaced item with files gets a failure counted, but the `keep-mine` offer needs only one such item, so it appears at the same time as before.
- **Correction, either one:** one line in the PR body, or treat raw OS errors 32 and 33 as "could not be opened". `impl-1.md` item 1 does not name this case.

### E2. EDITORIAL: "none is tried again" is not exact

- The doc comment of `sync_batch` says that after a failed drive flush "none is tried again". This holds for the folder flushes. The fallback loop has no early exit, so after one failed fallback it still runs `full` for every other file whose fast step failed.
- The answers are right in both cases. On a volume that always takes the fallback, the old code also flushed every file.
- **Correction:** say that no folder flush follows a failed one.

### E3. EDITORIAL: records that do not match the tree

- `SIZING.md` says the 450,000 row "is in STAGE_HANDOFF.md". `Agents/stages/2884/` has no such file at this commit. Add the row (43.0 s; 44.1 s, 43.3 s) to `SIZING.md`, or add the handoff.
- `PLAN.md` still states the replaced rule: a failed drive flush leaves other folders unaffected (step 3, A2, I5, failure table, T3, T7, M8). The list that overrides it exists only in `%TEMP%`. Add one line at the top of the plan pointing to E1 (a) of `gate1-r1.md` and to `impl-1.md`. `ambiguity.md` ("fails every key of that folder") has the same old rule.
- `SIZING.md` calls `gc/tests_timing.rs` "uncommitted"; it is now committed.

## Recommended, non-blocking

- **One mutant of mine survives on the changed contract.** Swapping the two conditions in the folder loop (`folders.insert(path.parent()) && result.is_ok()`) lets a folder whose first file failed alone get no drive flush. Its other files would still be `Ok`. All 11 `writeback` tests pass with that fault.
- The present order is correct, so nothing is wrong today. T5 fails `a/2`, never the first file, and so cannot see it.
- **Cheap fix:** one more case in T5 where `a/1` does not open. Expect `[false, true, true]` and a `full` call for `a/2`.

## Answers to the questions

### 1. `commit_unsynced` and `RealOps::sync_files`: correct

- **Constants and layouts** match `windows-sys` 0.101.0 and `winnt.h` 10.0.26100: classes 4 and 5, `FILE_DEVICE_DISK` 7, `FILE_REMOTE_DEVICE` 0x10, NO_SYNC 2. The status block is two pointer-sized fields. The name starts at offset 12.
- **Buffer:** room for 32 name characters. A longer name gives a status that is not 0, so the full flush runs. The name length is bounds-checked.
- **Handle:** opened for write, synchronous, open for the whole call. The check and the flush use the same handle.
- **Status:** only 0 is `Ok`, for all three calls.
- **Line no test shows, 1:** `if !no_sync_is_covered(...) { return Err(...) }` stands before the flush call. Read in the source. My mutant that ignores it passes all tests, so D2 is its evidence, and D2 gave the right answer for both share paths.
- **Line no test shows, 2:** `sync_batch(paths, commit_unsynced, |path| self.sync_file(path))`. Read in the source: the fast step is first, the full flush second.
- **Also untested:** flag 1 instead of 2, and an ignored commit status. Both are right in the source.

### 2. `sync_batch`: correct

- All workers are joined before the first `full`. Every folder with an `Ok` file gets a full flush after that, also when a fallback ran.
- **Error-kind rule:** safe. A flush on a write handle that failed with one of the two kinds would fail only its own file at first. The folder flush of the same call then decides the rest, and every caller stops on the one failed key anyway. The device-loss codes I mapped (no such device, not ready, removed, I/O error, dismounted) are none of the two kinds. See E1 for the opposite case.

### 3. `pull_flush` and `run_steps`: same files, same statuses

- The selection loop, `flush_plan`, `tree_steps` and `list_tree` are unchanged. File paths are built by the same `key_path`.
- A key named twice, or named alone and also inside the tree, is flushed once and answers every entry.
- A missing result counts as failed.
- **Folders after files, checked by measurement.** The new order puts all folder flushes last, so no later file flush covers them. This matters if a folder flush sends no drive command, which the plan left open. On this PC it does send one:

| Clean entry, 300 each, median of two rounds | Time |
|---|---|
| folder, open and close | 34 and 44 us |
| folder, flush without the drive command | 32 and 36 us |
| folder, full flush (`sync_dir`) | 764 and 739 us |
| file, full flush | 745 and 737 us |

So the order is not weaker than before. This is timing evidence on one NVMe drive, not a trace of the drive commands.

### 4. Tests and mutants: credible

- I ran the release binary: `writeback` 11, `durable_write` 31, `sync_folder` 640 passed (4 ignored), as reported.
- I ran the mutant binary for no fault, `prefix`, M2b, M3, M4, M7, M8, M11 and M13. Without a fault 30 of 30 pass. Each fault fails the tests the table names.
- T2 is a real reproducer: it fails with the old `pull_flush`/`run_steps` logic on the new seam.
- 12 mutants of my own on `writeback.rs`: 8 killed. 4 survive: the gate, the flag and the ignored status (above), and the folder order (recommendation).
- No test proves that `RealOps` uses the fast way. D1 does. The PR body should say so.

### 5. Non-Windows builds: behavior kept

- With the Windows parts switched off, the compiler gives no unused warning for `sync_batch` or `no_sync_is_covered`. The Linux Rust job passed on this commit.
- Linux and macOS still make one full flush per file. Only the order inside a request changes.

### 6. Records against the raw numbers: match

- DIAG-4: all rows of `SIZING.md` and both S6 records match the output file, including the 392 MB peak in `mem.log`.
- Flush, 30,000 and 450,000 files before the change: match the raw files. The 5,000-file row (before) and the 5,000 and 30,000 rows after the change match the numbers in my brief; I did not open their raw output.

## Accepted limitations checked

- The limitations in `PLAN.md` still hold: ReFS, FAT, network shares, Linux and macOS keep the old speed; a carrier file that cannot be reopened fails the request; a full flush after a failed fast flush is trusted.
- Name in the PR body: these, E1, and that about 43 s remain at 450,000 assets.

## Evidence and artifacts

- **Snapshot:** worktree `syncflush` at `1333974ea8f6dad390749f60950393eba9db7606`, clean before and after. Line endings kept (CRLF in the five changed Rust files).
- **Binary:** `timing.exe` is byte-identical to the built test binary and holds no mutant switch.
- **Executed:** the tests, mutants and probe above, on this PC's local NTFS. D1 was running during part of it, so my timings are rough.
- **Accepted, not repeated:** D2 (I read its program, not its output) and Gate 1's reading of Microsoft's pages.
- **Read only:** the W1, W2, held-side and `keepMineOverPull` callers.
- **Files left** in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncflush/gate2`: `probe.rs`, `probe.exe`, `mut.py`, `uuid.rs`, `libuuid.rlib`, `nt.rs`, `libnonwin_main.rmeta`.
