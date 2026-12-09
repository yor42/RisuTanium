# #1644 (T1 of #1545 Steps 2/3) stage handoff: batch-path replay harness and step-trace fixture

Date 2026-12-09. `Closes #1644`. Base `origin/main` `2afae710e`. Branch `claude/1644-t1`. Test-only: no application code changed; one test added inside `store2_put_batch.rs`'s `#[cfg(test)]` module.

## What it adds
- `src/ts/storage/tests/store2PutBatchCases.json`: new top-level `stepTraces` (7 `perFile`, 7 `step2` entries; format in its description). `cases` unchanged.
- `.github/workflows/rust-check.yml`: the fixture path in both `paths` lists.
- Rust `r14`: the real Step 1 trace equals the `perFile` entries.
- Replay: `batchModel.ts` (disk model: per-unit data and name durability, temps, seeded `restart(drop)`, boot temp sweep), `tauriSemanticStore.ts` (`writeUnitBatch`, `restart(drop, seed?)`), `checker.ts` (I-B1: `judgeRestart`, `judgeAfterCollection`), tests `batchModel`, `batchReplay`, `batchCorpus`, `batchMutants`, runner `batchRun.ts`.
- Real producers: `commitStreamed`, a 71-unit bulk commit, `openHeldBulk` plus `commitHeld`. Crash at every step boundary; the E1 case is asserted.

## Scope limits
- Proves the page protocol and recovery only. The native step order is T2's Rust R-S2a and R-CS.
- `step2` entries are targets for T2 to confirm. Row 2.4 arms (H, Hc) are T3. `reflushTopLevel` at boot is not modelled.
- Sensitivity diagnostic is not a regression reproducer (MC-9762 item 4).

## Next stage
T2 reads this, confirms or amends the `step2` entries with its Rust trace, and keeps `batchModel.ts` in step with the fixture.

## Gate 2 (opus-reviewer, `[EDITORIAL]`, no blocking defect) leftovers for T2
- E1: the model's `perFile` branch breaks out of the created-directory loop after a failed directory sync, where Rust still syncs the parent. Stricter, not more permissive; no fixture entry. Add `perFile_fresh_dir_sync_fails` (r14 grounds it) and drop the `break`.
- E2: no test pins the directory scope of `sync_dir` coverage (mutant "sync_dir covers every directory" survives). Add a `step2` test with `store2/a` and `store2/sub/b`, crash between the two directory syncs. Needed before T2's multi-directory rows (R-S2e).
- E3: the replay crashes at every boundary but does not model batch latency; an un-awaited streamed barrier is killed by `commitPutBatch` C2/C3b/C6/C3d, not by the replay alone.
- E4: the streamed producer is `commitStreamed` with a synthetic build, not `importStream` (an oversize unit sent alone through `putUnit` is not exercised).
- E6: the fixture is cast to the entry type at the JSON boundary without a type guard.
