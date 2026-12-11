# Stage handoff: #1733 cold start B (startup maintenance step in short tasks)

Single stage, one PR (branch `claude/1733`, base b5ef8d67a). Parent #282 stays open.

## What changed

The read-only scans of the startup maintenance step (`store2/maintenance.ts`) now yield to the event loop every ~8 ms through an opt-in `scanBudget` (`createYieldBudget`, skipped on a hidden Android page). Only the startup step wires a budget. The callers that pass none keep exactly the awaits and computation they had before: the dry run, the orphan measure, the gc measure and the manual clean-up.

- `gc/mark.ts`: `markLiveKeys(backend, read, budget?)`. A budgeted mark first fills the shared parse memo in a yieldable loop: `readUnit(bytes, expected.type)` under the key `${type}|${key}`, the same as `judgeTree`, with the `try` around `readUnit` alone. It then yields per plan, per closure manifest and per parent. No yield follows the last iteration, so the fence is read in the same continuation as the mark's return.
- `gc/pass.ts`, `gc/autoGc.ts`: `GcDeps.scanBudget` is passed through. `runAutoGc` sets it.
- `sweep/keepSet.ts`: `walkManifests` yields before each sink.
- `sweep/run.ts`: the candidate filter runs in chunks of `SCAN_CHUNK` (256, `sweep/params.ts`) with a yield before each chunk.
- `sweep/inlayRun.ts`: `listInlays` yields per chunk, and the keep-set gets the budget.
- `oldData/delete.ts`: `scanBudgetOf()`. `maintenance.ts` wires it into the asset and inlay sweeps.

## Architectural decisions

- Mechanism: time-budgeted yields in read-only scans only (orchestrator ruling). There is no input-recency gate, and `putBackQuiet`, the IPC batch size, `judgeTree`, `readUnit`, `decideAge` and `tauriFilesStore.collect` are unchanged.
- The manual clean-up gets no budget (possible follow-up). Node pages get the same yields.
- Critical contract (persisted-read-write-gc): "a GC/sweep decision is made from a stable snapshot, and each delete follows a checked synchronous run".
  - No await was added inside any check-then-delete run.
  - Deletion order, collector order, the read order (mark -> fence -> listing) and the deleted key set are unchanged.

## Gates

- Gate 1: round 1 `[REJECT]` (F1: the pre-fill's typed parse was unpinned). Round 2 `[EDITORIAL]`.
- Gate 2: round 1 `[EDITORIAL]` (opus-reviewer). E3 wording applied. E1 and E2 are recorded as known limitations below.

## Tests

New: `scanYield.test.ts`, `scanYieldHidden.test.ts`. Extended: `gcMark`, `sweepRun`, `sweepRunFullChain`, `inlaySweepRun`, `inlaySweepLiveFacts`.

- R1 and R2 fail on the base and pass after.
- Equivalence guards: E1-E3, `MarkResult` deep-equal over 8 fixture classes. Guards: G1 (no yield inside a protected run), H1 (hidden Android settles), W1 (wrong type refuses).
- Mutants M1-M14 and M16 are killed. M15 is output-equivalent.
- Targeted suite: 47 files, 917 tests.

## Known limitations

- E1: the mark's closure and parents yields sit inside its `catch (TypeError)`. A yield that rejected with a TypeError would read as a `malformed` refusal. That direction is safe (nothing is deleted) and practically unreachable.
- E2: on a measurement build, the gc mark phase timing is wall time, including the yields.
- The startup clean-up settles a little later, so a backup load that waits on it waits that much longer. There is no cap or watchdog.
- A hidden page on desktop or Node can leave a posted yield pending until it is shown. This is liveness only, the same as the existing `pace`.
- A hidden Android page runs its scans unsplit, as before.
- A pass whose snapshot went stale deletes nothing and runs again at a later start.
- Residual single tasks remain:
  - one `JSON.parse` of the largest unit;
  - the IPC reply parse and copy;
  - the listing tails (`collect`, `listStore2`);
  - `getUncleanablesSync`;
  - module evaluation.

## Owed

- Device row A6 (Note 9, through a lease and the device-runner): re-profile the 29-40 s window of a normal start. Count the tasks over 50 ms against the findings baseline (4-5 tasks of 50-196 ms) and record the step's total wall time. The bar is soft (MC-7895).

## Next stage

None. After merge, the parent #282 decision stays with the maintainer.
