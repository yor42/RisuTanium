# #1726 stage handoff: stage F, the commit waits in Rust for its frame

Branch `claude/1726`, code commit `f00665021` on base `ca78ab809`. One PR, `Closes #1726`. MC-11230 (build now, against the issue's "when to build" condition) and MC-11231 (fault rule) are in `Agents/mc/1726.md`.

## Completed

- `chunk_stage.rs`: `Stage` gains a `Condvar`. `put_with` notifies; `take_wait(id, offset, deadline)` takes the frame, waits for it, or misses at the deadline. `clear` and `drop_id` cancel matching waiters, and at most 12 can wait. `lib.rs`: `stage_commit_chunk` takes an optional `wait_ms`, clamped to 10 s; absent or 0 behaves as on base. `native_measure.rs`: `measure_stage_status` reports `waiters`, `waited` and `waitTimeouts`.
- `tauriByteTransport.ts`: the page commits inline without awaiting the ack, after the previous commit settled. Slots are released at a non-zero ack or at commit settlement; at cleanup only frames acked 0 before `abort_chunked` was sent are released. MC-11231: a streamed ack timeout never faults; the commit's missing-frame answer is the first fault.
- The batch routes (`stagedBatch.ts`, `stage_commit_assets_batch`, `stage_commit_store2_units`) are unchanged.

## Gates and evidence

- Gate 1, senior-advisor: r1 was a substantive [REJECT] (slot release at cleanup, the detached commit chain, the ack-timeout rule, no binding device row for A1). r2 was [EDITORIAL], and its 7 items were folded.
- Gate 2, opus-reviewer: [EDITORIAL]. Findings 1 to 4 were fixed before the commit. Finding 5 is a known limitation stated in the PR body. Finding 6 is the fake's fidelity limit.
- The F-R1 reproducer fails on `ca78ab809` (0 commit invokes) and passes after the change.
- Results: `cargo test --lib` 974 pass (also 8 repeat runs with 64 threads); vitest 430 (implementation) and 375 (remediation) pass; `pnpm check` 0 errors; every runnable mutant killed (MF13 is not reachable from unit tests).
- Two failures seen once under load are the existing `app_fs` cutoff tests, not this change.
- The reports are under `%TEMP%\risu-1726\` (plan-r2, gate1-r1/r2, gate2-r1, impl-r1) and stay out of the repository.

## Device rows (Note 9 phone 1, synthetic data, lease r1726-n9)

- APKs from `f00665021`, built in the detached worktree `.claude/worktrees/1726-build` with an explicit `-RepoRoot`. RS (`-Kind release -Measure -MeasureFeature`): sha256 `9EF3F306...BBF24`, reproduced byte-identically. PR (`-Kind release`): `DC7BDBB8...21724`.
- Run 1 (`%TEMP%\risu-1726\dev-run1`):
  - DV-f1 rs PASS: 8, 16 and 64 MiB written byte-exact after a restart, release-absence OK, waited 0.
  - DV-f2 PASS: the commit waited for a frame staged 520 ms later.
  - DV-f3 and f3z INCOMPLETE (diagnostic): no frame was in flight at the sleep; the data was exact.
  - DV-f4a: a harness miss, classed FAIL. A PowerShell scope bug meant no kill was sent; the safety fields all held. The harness was fixed (r2).
- Run 2 (`%TEMP%\risu-1726\dev-run2`, lease r1726-n9b):
  - DV-f4a PASS, 2 of 2 hits: kill while the commit waits; new key absent, old target exact, no tmp, stage empty.
  - DV-f4b PASS, 2 of 2: reload while waiting; waiters 0 within 1 s, same safety fields.
  - DV-f5 PASS, the binding row for A1: acks held, 64 MiB byte-exact after a restart, 16 held equal 16 posted, not latched, all 12 checks true. "Page budget 0" is shown only by proxy, because `stageSlotStats` is not on the bench handle; exact slot release is unit-tested (F-3, F-7).
  - DV-f1 pr PASS: in-page restore of a 44.7 MB synthetic backup, 226 of 226 units exact after a restart, release-absence OK. Commits NOT OBSERVED (invoke is not wrappable on a release page).
  - DV-f4c INCOMPLETE: a harness read-back error ("list is not iterable"), no data wrong. Its property, an answered commit surviving a kill, uses the unchanged write path that DV-f1 shows byte-exact after a force-stop. Not rerun.

## Unresolved

- DV-f4c is not demonstrated on the device (see above).
- Optional closeout question O-2 for the maintainer: a follow-up issue for the same wait on the batch commits. The recommendation is no.
- The first APK attempts resolved `-RepoRoot` to the main checkout because the script was started from Git Bash. That left line-ending churn in the main checkout's `AndroidManifest.xml` and rebuilt `dist/` there. Lane A is told; this session did not touch main.

## Next

1. Lane A merges on green CI and removes the worktrees `1726` and `1726-build`.
