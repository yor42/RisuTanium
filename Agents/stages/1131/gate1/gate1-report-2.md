[EDITORIAL]

# #1131 Gate 1 round 2 (plan r3), opus-reviewer, critical contracts

## Summary
Round 1's SUBSTANTIVE finding 1 (unfenced handover) is closed. r3 adds the page fence (a), the Rust removal guard (b) and the touched flag (c), with tests T11(e)(f), R9(b1-b3) and R16 and mutants M24-M27, MT17 and MT18. Findings 2-8 and the advisor items are dispositioned soundly, and MC-6339 is applied as decided.

r3 introduces no blocking defect. Five EDITORIAL precision points remain (findings 1-5). Each is a one-sentence plan or brief correction plus a test case. They should be carried into the stage A implementation brief as binding wording, and they do not need another Gate 1 round. No product questions.

Snapshot: worktree `.claude/worktrees/1131-rust-export` at `2a54dcbc3` (clean except untracked `Agents/mc/1131.md`). Read-only. Nothing was built or run except sed/grep/`git show`/`git diff --stat` reads. Labels: V = read in source by me, I = inferred.

## Findings

1. **EDITORIAL (non-blocking): fence (c) is applied too broadly.**
   - Plan sections: "Fallback window and handover fence" (c), "Fallback window" in-window classes, T11(f).
   - Problem: r3 calls `claimTouched()` "after an in-window fallback on the path arm", and the in-window classes include "a structured open refusal". Step 2, however, says refusal checks run before Rust creates or truncates the target. So after a pre-touch refusal the file at the path is still the user's own file, untouched.
   - What goes wrong with the claim set: if the JS route then fails before its first `put` (`TauriWriter` buffers up to 4 MiB first, exportWriters.ts:391-399, V), `discardFailedExportFile` removes that file and reports `deleted` (exportShell.ts:275-285, V). Today it reports `untouched` and leaves the file.
   - A second case: an open that failed after creating the file, where Rust already removed it under fence (b). The claim there makes `remove` fail on a missing path, which reports `kept` when nothing is there.
   - Not blocking. The user confirmed replacing the file in the dialog, and today's survival of that file is only an effect of buffering. Even so, the outcome text should be truthful.
   - Smallest correction:
     - Call `claimTouched()` only when Rust left a file it created or truncated: after `close` answered `released`, or after an open that failed post-create and whose reply says the file was `kept`.
     - The `refused` reply carries `touched: none|removed|kept`.
     - Add T11 cases: a pre-touch refusal followed by a JS failure before the first `put` gives `untouched`; a post-create failure with `removed` also gives `untouched`.

2. **EDITORIAL (non-blocking): fence (b) needs a defined meaning for `bytes_written` on a partial append.**
   - Plan sections: "Fence (b), Rust", Rust job "Finish ... removal under fence (b)", S4.
   - Problem: the guard removes only when the path length equals the job's `bytes_written`. If `bytes_written` advances only when a whole `write_all` succeeds, the common output failure breaks this. ENOSPC part-way through an append leaves the file longer than `bytes_written`, so the guard answers `kept`. The JS route answers `deleted` for the same failure (exportShell.ts:275-285, V). That breaks r1's parity rule ("the same ... file outcomes") and leaves a partial multi-GB file on a full disk.
   - Smallest correction:
     - Count `bytes_written` per successful `write` return (a loop over `write`, not `write_all`), or record the handle's `fstat` length at the failure.
     - Add an R9 case: a sink that accepts part of a chunk, then answers ENOSPC, is removed (`deleted`).
     - Add the mutant "count only on full `write_all`", killed by that case.

3. **EDITORIAL (non-blocking): a page reload during the database write leaves the plaintext temp until the next open or process start.**
   - Plan sections: "Clearing", Risks 3, S8, R13.
   - Problem: r2 (binding through "as r2") has `native_export_boot` clear staging only on `none` (PLAN-r2.md:57). The page's boot follow then aborts a stale `open` job (r3 "Outcome, reload, card"), and abort removes only `<job>-*` files (PLAN-r2.md:33). A partial database temp `risu-write-<id>.tmp` from the dead page has a random id, so it is not a job file. It survives a reload in a living process (common on Android: renderer reload) until the next export `open` or the process-start temp sweep.
   - MC-6339 says such a leftover is "deleted at the next app start". A reload runs bootstrap but not the process-start sweep, so the decision's intent is met only on a cold start.
   - Smallest correction: when a stale `open` job is aborted (boot follow or `open`), clear every regular file in `derived/export-staging/` in the same step. No other job can exist, because there is one slot. Extend R13 with "reload while the db temp exists, then boot follow: temp gone".

4. **EDITORIAL (non-blocking): test and mutant table gaps.**
   - MT22 is killed by "T11 (a) variant at seal", but T11's case list has no seal case. Add (g): `seal` answers an I/O refusal with zero output bytes, so the export falls back, the db name is gone and no notice shows.
   - R9(b2)/(b3) and M25/M26: CI runs no `cargo test` (`.github/workflows/ci.yml`, ubuntu jobs only, V). Rust evidence is therefore local, which on this PC means Windows. There a symlink needs privileges, and `file_id` is (size, creation, last-write) (native_import.rs:621-625, V); NTFS tunneling can carry the creation time over to a same-name file within about 15 s.
   - State that R9 runs through an injected fake file system (the `PathFs`/`FakeFs` pattern, native_import.rs:607-613 and 2783-2810, V), so (b1)-(b3) and M24-M26 are killed on every host. Keep Risk 5, adding the tunneling note.
   - Name that `take` holds the job for its whole append, and that the page never pipelines a piece's staging with the previous take. `close` then sees either zero bytes or `notEmpty`, never a half-started take (I5).

5. **EDITORIAL (non-blocking): wording of the boot reply.**
   - Step 2 routes a rejected open invoke on a boot reply of `open` "through fence (a)". The page has no token in that case, because the `{job}` reply was lost, and r3 says "A boot that finds an `open` job aborts it".
   - Read with r2 ("boot returns the current status or `none`", PLAN-r2.md:57), the design is consistent: boot reports and the page aborts.
   - State it outright: the boot reply carries the token, boot itself never aborts, and the page-start follow and the step-2 rule each act on that token. T2's second case already assumes this.

## Rebuttals from the previous round
- F2 (stub-only premise): adopted. Restore checked: `writeStubPayloadsAndRelease` replaces the Map and shifts the given array only (backuplocal.ts:144-158, V). ACCEPTED.
- F3 (early seal): adopted under MC-6339. ACCEPTED, with finding 3 as a precision.
- F4 (buffering): adopted and extended. "Never reuse a handed buffer" matches `write` holding `pending = data.subarray(...)` until its next call (tauriByteTransport.ts:398-406, V). ACCEPTED.
- F5, F6, F8: ACCEPTED.
- F7, adopted-modified (I1 restated; counting the asset `missing` declined for missing-list parity): round 1 offered either option. ACCEPTED.
- Advisor Q1 trim declined (keep the out-stream parser): the parser is the only enforcement of the restated I1 in the page stream, and it is small. ACCEPTED.
- Advisor Q3 adopted-modified (B depends on #1140 slice 1 only on the M2 branch): ACCEPTED. M2's "under 200 MiB **and** under 5 %" is stricter than the advisor's "or", which is fine.

## Finding 1 (round 1) closure check
- (a) The JS route runs only on `released`; anything else means abort plus failure, and an abort that rejects gives `kept`. Killed by T11(e), MT17; MB1 on the URI arm. CLOSED.
- (b) Removal checks `symlink_metadata` regular file, `file_id` equality and length, otherwise `kept`, on every path-arm removal including a failed open and a stale abort. Tests R9(b1-b3) and M24-M26. CLOSED, with precisions in findings 2 and 4.
- (c) The touched flag after a fallback (exportWriters.ts:254, 270-273, 340, V; `firstWrite` stays true, so the first `writeFile` truncates, 341-349, V). T11(f), MT18. CLOSED, with a scope precision in finding 1.
- Close releases only with handle length 0 and `bytes_written` 0 (R16, M27). It cannot release after a take.
- The token is scoped: stale token gives `noJob` (PLAN-r1.md:45), so an abort from an old page cannot hit a newer job.

## Load-bearing premises checked (this round)
- Older upstream loader decodes the db on its entry and relaunches: `git show 4f58a12b4:src/ts/drive/backuplocal.ts` 133-175. CONFIRMED again. Database-last is required.
- `createChunkedWriter` (tauriByteTransport.ts:286-434):
  - default chunk is `CHUNK_MAX` on desktop and 1 MiB on Android (41-44, 295);
  - one pending view is held across calls (398-406);
  - a failure removes the temp before it rethrows (`flushPending` → `removeTemp`, 343-358);
  - `finish` sends the pending piece as the last chunk (409-423).
  
  CONFIRMED. T16's "all but the last chunk are `CHUNK_MAX`" holds if NativeExportWriter hands only full buffers.
- Temps sit in the target's directory (`risu-write-<id>.tmp`, chunked_io.rs:41; `create_dir_all` at 139), and `derived` is in `STORE_DIRECTORIES` (store_keys.rs:10-11). CONFIRMED.
- Slot pattern `native_import::slot()` (native_import.rs:285-304); `file_id`/`meta_of` are private (616-643) and `guarded_asset_path` is private (asset_batch.rs:140), so the visibility edits are needed as listed; async plus `spawn_blocking` (lib.rs:101-112); handler list (lib.rs:735-742); boot follow before maintenance (bootstrap.ts:476, 483). CONFIRMED.
- The encode reads `cold.stubEntries` and the stub release is the only consumer (backuplocal.ts:105-158); the JS route re-encodes after the cold loop (1442). Fallback re-encode CONFIRMED by reasoning over source.
- MEASURE: `takeExportWriteStats()` at 1439-1442 starts the counts after the cold loop. CONFIRMED (M2's adaptation is correctly named).
- `git diff --stat 84305ee89 2a54dcbc3` over the export-side files: only lib.rs (+1), native_import.rs (+804) and backuplocal.ts (23 lines). CONFIRMED.
- MC-3074/3076: the empty-key rule lives inside the unchanged encode, and keys are settled before the writer opens (backuplocal.ts:1313-1320). CONFIRMED unchanged.
- MC-6339 decision 1: early seal, unlink and hold, cleared at start. Plan I11, R13, M18. Matches, with finding 3.
- MC-6339 decision 2: M1/M2 rows and branches before A. Matches. The "held `wt` fails and rate under 3x" case falls under the under-3x branch, so the maintainer rules.

## Product questions
None. Finding 1's touched rule is a parity correction, not a product choice. The M1/M2 branches already route their rulings to the maintainer (MC-6339, MC-6332 re-ask).

## Simpler path (MC-777, advisory)
The remaining complexity is structural: snapshot-first (MC-6330) against database-last for older readers forces the db staging, and the desktop removal of a silently aborted file (MC-6334) forces fence (b). No bounded rewrite removes either.

One simplification is available. Findings 1 and 3 both come from treating "fallback" and "stale abort" as one class. If the plan defines a single Rust helper, "release or abort the `open` job, clear staging, report `touched`", that helper serves boot follow, `open`, `close` and the failed open alike.

Otherwise: none found.

## Evidence and artifacts
- Commands: `git log -1` (2a54dcbc3), `git status --short`, `git diff --stat 84305ee89 2a54dcbc3 -- <export files>`, `git show 4f58a12b4:src/ts/drive/backuplocal.ts`, sed/grep reads of the files cited, grep of PLAN-r1/r2 for token, boot and clearing rules, grep of ci.yml.
- No tests, builds or mutants were run (Gate 1).
- Scratch artifacts: none. Repository writes: none. Only this file was written.
