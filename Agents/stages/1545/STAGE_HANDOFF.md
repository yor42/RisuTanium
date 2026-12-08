# #1545 stage handoff: Step 1 done (batch IPC, per-file and directory fsync kept)

Date 2026-12-08. Decision MC-9470 in [mc/1545.md](../../mc/1545.md). PR body says `Refs #1545`: the Note 9 before/after measurement is still owed.

## Step 1 (this PR)

- **Change.** A native command `put_store2_units_b64` (`src-tauri/src/store2_put_batch.rs`) writes up to 256 framed store2 units per call, one after another, each through the existing durable single-file write (temp written and fsynced, rename, directory fsync, new-directory parent fsync). Before each unit a fail-closed present check refuses to overwrite; the loop stops at the first unit that is not written and flushed and reports one outcome per unit. Whole-call refusals (body, caps, keys, repeats) happen before any disk access.
- **Page.** `ByteStore.writeUnitBatch` (Tauri files store only) and `Store2Backend.putUnits`, present only when the transport batches; decided once when the backend is created. Without it every path is today's per-unit code. The wrappers `trackFlushes` and `recordingBackend` forward it; the meter counts it.
- **Committer.** `unitUploader.ts` queues streamed puts (64 units or 1 MiB per call, a unit over 1 MiB alone through `putUnit`), copies bytes at queue time, serialises sends behind a sticky stop, and `discard` closes the chain. `commit.ts` flushes before `checkStreamedUnits`, batches the `finishBulk` tail, then puts the manifest alone and only then runs `casCommit`. Every stop maps to today's abandoned/upload-failed result with the marker cleared. A build error discards the queue first (MC-9470).
- **Callers affected.** Streamed `.bin` import, whole-path bulk (`bulk()`), `commitHeld`, `.rtb` restore. Not wired: `firstLife.ts` and `recoveryPick.ts` put loops (follow-up candidates).

## Gates

Sizing, designer plan r0, grilling (one question, MC-9470), senior-advisor PROCEED WITH CHANGES (C1-C7 folded), Gate 1 `opus-reviewer` r0 [REJECT] (byte cap checked after append; no tests for stops in the barrier batch or tail batches), r1 [EDITORIAL]. Gate 2 `opus-reviewer` [EDITORIAL] (four comment fixes, applied). Reports under `%TEMP%\risu-b715\1545\`.

## Not settled by Step 1 (for Steps 2 and 3)

- Clauses a later step would revise: the per-unit directory fsync inside `write_durable_with`; "every outcome after the first stop is skipped"; the per-unit `flushed` flag as each unit's durability report.
- Overlap option (one batch in flight while the build encodes the next): not built. It conflicts with MC-9470 as worded (an in-flight batch cannot be cancelled), so it needs its own decision.
- The replay crash harness exercises only the per-put path. Fine for Step 1 (reachable disk states are an in-order prefix, a subset of today's); not for Steps 2/3, which make non-prefix states reachable. Extend the harness first.

## Owed

- Device row (lane A): Note 9 measurement APK (`-Measure -MeasureFeature`), `m2-mix18k.bin`, knob `off` vs on, page reloaded after setting the knob. Binding: the import commits, the unit count matches, the native per-unit timing shows a file sync and a directory sync for every unit. Soft (MC-7895): "ms inside the uploader" (the successor of "ms inside putUnit") against 164,403 ms, the batch encode vs invoke split, expected about 7.5-8.5 ms per put. Release-absence check of the new measure strings as in Findings 1489.
- After the device row: the Step 2/3 decision goes to the maintainer.
