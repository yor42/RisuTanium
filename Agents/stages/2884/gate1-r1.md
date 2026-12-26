[EDITORIAL]

# Gate 1, round 1: #2884 plan r1

## Summary

- The design holds. I found no path, normal or rare, in which N16 or N21 is written for a file that this design leaves less durable than a full flush of each file would, short of a drive that reports a failed flush.
- 0 SUBSTANTIVE and 4 EDITORIAL findings, no Maintainer question.
- E1 matters most. The plan says a failed drive flush leaves other folders "unaffected". That is not true for folders on the same volume. It loses nothing today, because the page stops on any `failed` key. The fix is small and makes the code simpler.
- Checked by reading source, documentation and SDK headers. No build, test or timing run was made. The plan's tests are not demonstrated.

## Findings

### E1. EDITORIAL, known-limitation: a failed drive flush is not limited to its folder

- **Plan text:** step 3 of `sync_batch`, A2, I5, the failure table ("other folders are unaffected"), T3 (`inlays` expected `flushed`) and T7.
- **Why it is wrong:** a drive flush covers the whole volume. The plan relies on this for its success case. Step 1 has already handed the files of all folders to the drive. If the flush for `assets` fails, the drive may also have lost writes of `inlays`. The next flush, for `inlays`, can succeed, and its keys are answered `flushed`. The plan gives this same reason for not retrying inside one folder. SIZING.md asks that every key a failed flush covers becomes `failed`.
- **Same gap in step 2:** a fallback `full(path)` can fail at the drive, and step 3 can then succeed for the other files.
- **Steps:** a pull with files in two folders; the drive refuses one flush and accepts the next.
- **Likelihood:** rare, it needs a failing drive.
- **Loss:** none from the wrong answer. I traced all three callers, and each stops on any `failed` key:
  - W1 returns `flush-failed` before N16 (`pullCommit.ts`, `pullCommitRun`).
  - W2 returns `replace-failed` before `pullAdvance` (`landedPhase`).
  - `keepMineOverPull` stops (`syncRun.ts`).
  - `syncNative.pullFlush` joins the answers of all requests first, so a split into requests does not hide a failure.
- **What remains:** the next Sync flushes files Windows believes are clean and may succeed. Today's code has the same exposure for data Windows had already written out. This needs a failing drive, so it is a limitation.
- **Correction, either one:**
  - (a) Preferred: if any step 3 flush fails, every `Ok` of the call becomes `Err`. Keep one flush per folder, which is still needed for junctions. Change A2, I5, the failure table, T3, T7 and M8 to match.
  - (b) Keep the behavior. Say that other folders on the same volume may be answered `flushed` wrongly, and that this is safe only because every caller stops on any `failed` key. Put that in the doc comment of `pull_flush` too.

### E2. EDITORIAL: two faults that no listed test catches

- **The gate's answer is ignored in `commit_unsynced`.** T8 tests only the pure function and T9 passes. Only the manual check D2 shows it.
- **`RealOps` passes `commit_unsynced` as the `full` argument too.** No test, D1 or D2 shows this, and it is exactly the failure of the changed contract: `flushed` with no drive flush from the file steps.
- **Correction:** add both to the paragraph "No test can tell flag 2 from flag 1", as lines the Gate 2 reviewer must read in the source. No new test is needed. For the first, name D2 as the check.

### E3. EDITORIAL: labels in the test tables

- **T1** is called a regression reproducer. The old order (`f:`, `d:`, `f:`) is not the defect. T1 is an existing test with a changed expectation. T2 is the reproducer.
- **M2** is listed as failing T1 and T2. If the mutant still flushes all files before the folders, T1's log does not change. T2 catches it in every form, so the mutant is covered.
- **T2** proves the `pull.rs` half and the count at the `FileOps` seam. It does not prove that `RealOps` uses the fast way on Windows: if the override is missing, T10 still passes. D1 is that evidence. The PR body should say so.

### E4. EDITORIAL: premises to update

- **Information classes, `FILE_REMOTE_DEVICE`:** values are confirmed (brief). That SMB sets the flag is still for D2.
- **D2's fallback "checks against `wdm.h`":** not possible here. A search of the installed SDK headers finds no definition of `FILE_REMOTE_DEVICE`. Name the windows-sys source instead.
- **`sync_all` calls `FlushFileBuffers`:** the name is present in the installed std library (1.98.1). This supports the premise; the std source was not read.

## Answers to the five questions

### 1. NO_SYNC per file, then one full flush: accepted

- `winnt.h` (10.0.26100): NO_SYNC commits "both the data and metadata changes for the given file" and sends no SYNC. Flags 0 sends a SYNC "to commit all written data in the devices cache". The second text is about the device's cache, not about one file.
- Microsoft Learn (fetched for this review) says the same, sets no condition that the file be dirty, and lists NO_SYNC for NTFS, FAT and exFAT, not ReFS. The plan quotes it correctly.
- **Carrier with nothing left to write:** the sizing measured clean files at about 0.9 ms with the full flush, and about 0.14 ms with NO_SYNC on the same kind of files. The only documented difference between the two calls is the SYNC. So it is sent for a clean file on this PC's NTFS.
- **Independent precedent, not in the plan:** Git's `core.fsyncMethod=batch` on Windows calls `NtFlushBuffersFileEx` without a sync for each file, then makes one full flush of a dummy file. Git documents it as expected to be as safe as `fsync` on NTFS. Git uses flag 1 (data only); the plan's flag 2 commits more. Worth citing in the plan.
- **Flag 2 is required.** Very small files can live inside NTFS metadata, which flag 1 does not commit.
- **Order:** `sync_concurrently` joins every worker before it returns (read in `writeback.rs`), so the carrier flush starts after every commit has ended.
- **Not proven:** no power-cut test exists. The existing full flush has none either. I do not ask for one.

### 2. Gate and fallbacks: accepted

- The check uses the handle that is flushed, so a junction cannot mislead it.
- ReFS, FAT, exFAT, network shares, other device types and a failed query all get today's full flush.
- BitLocker, Storage Spaces, spanned volumes and virtual disks sit below NTFS. The carrier uses the same call and path as today's flush, so a layer that ignores it already breaks today's guarantee. This is reasoning, not a test.
- A third-party per-file encryption filter with its own cache could behave differently. A normal user does not reach that; no action.
- `ntdll.lib` of the SDK contains both function names, so the planned link should resolve.

### 3. One failed drive flush

See E1. Inside the folder the rule is right: every committed file of it becomes `failed`, with no second try.

### 4. Tests and mutants

By reading, not by running:

| Mutant | Result |
|---|---|
| M1, M3 to M13 | the named test fails for each |
| M2 | T2 fails; T1 only in one form (E3) |
| the drive flush left out entirely (not listed) | T2 and T7 fail |

- T2 is a real reproducer for the `pull.rs` half: the base logic on the new seam gives 4 `f:` and no `c:`.
- T4 is deterministic, because the mutant runs the flush at a count of 0.
- T6 holds in release builds: `Cargo.toml` forbids `panic = "abort"`.
- The two existing logs the plan names are the only ones that change. The other `FlushOps` rows have one file or a tree, whose order already is files, then folders. `flush_replies` compares statuses only.

### 5. Premises from memory

See E4. The rest that I reopened matches the source: `pull_flush`, `run_steps`, `flush_plan`, `list_tree`, `FileOps`, `RealOps`, `sync_concurrently`, W1, W2.

## Power cut, the scenario of the brief

A key answered `flushed` with its bytes only in the Windows cache or the drive's cache:

- **Windows cache only:** needs a commit that did not return 0. That path goes to the full flush, whose result decides.
- **Drive cache only:** needs a missing or failed carrier flush. Missing is excluded by step 3; failed gives `failed` for that folder. The one gap is E1, and it does not reach N16 or N21.
- **App crash between commit and carrier flush:** no reply was sent, and the next pull flushes the full set again.

## Simpler path (advisory)

None found that removes a failure class. E1 (a) is slightly simpler than the plan: one failure rule for the call. The volume check must stay, because ReFS and network shares are not covered by the documentation.

## Non-blocking improvements

- Mark `no_sync_is_covered` for non-Windows builds as well as `sync_batch`; outside tests it is unused there too.

## Maintainer questions

None.

## Evidence and artifacts

- **Snapshot:** worktree `syncflush` at `c9abd7891`, with the uncommitted `gc.rs`, `gc/tests_timing.rs` and `Agents/stages/2884/`.
- **Read:** PLAN.md, SIZING.md, ambiguity.md; `pull.rs` (flush section and command), `durable_write.rs` (trait, `RealOps`, defaults test), `writeback.rs`, `tests_pull.rs` (flush rows), `tests_vectors.rs` (`flush_replies`), `tests_timing.rs`, `pullWriteSet.ts`, `pullCommit.ts` (W1, W2), `syncRun.ts` (`keepMineOverPull`), `syncNative.ts` (`pullFlush`); `winnt.h`; gates.md.
- **Fetched:** Microsoft Learn `NtFlushBuffersFileEx`, git-scm `git-config`, Git's `compat/win32/flush.c`.
- **Accepted, not repeated:** the sizing's timings; the constants confirmed in the brief.
- **Files left:** `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncflush/gate1/ex.html` and `gc.html`.
