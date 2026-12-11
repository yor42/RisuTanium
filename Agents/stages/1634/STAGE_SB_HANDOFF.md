# #1634 stage handoff: S-B (.bin export gzip in a worker)

Date 2026-12-11. Base origin/main c0c77eb21 (rebased before push). Branch `claude/1634-sb`, PR "Refs #1634" (the issue stays open for S-C, S-E, S-A, S-D, MC-10233).

## Completed in this stage
- The gzip of the .bin export's `database.risudat` (streamed form) runs in a module Web Worker. The msgpack encode stays one synchronous loop on the main thread; each piece is copied into exactly sized batches that go to the worker, and the page keeps its own copy until the worker answers (MC-10250). Any failure after the spawn re-gzips the kept copies on the main thread with the same sink; with no worker the pieces are gzipped inline. Output bytes are identical on every path and identical to today's `encodeRisuSaveStreamed`.
- The wait for the worker sits after the late cold-storage collection, so the gzip overlaps it. While the job is still pending, the full route shows the existing `backupSaveDatabase` text and the partial route `backupSavePartialDatabase` (MC-10254); native route unchanged.
- Decisions: MC-10250 to MC-10254 in `Agents/mc/1634-sb.md`.

## Architectural decisions
- `src/ts/storage/risuSaveGzipSink.ts` holds the sink (moved verbatim from `risuSave.ts`, which re-exports it) plus `pushBatch`, so the worker and every fallback run literally the same function. It imports only fflate.
- `src/ts/drive/exportGzipClient.ts` (`startDatabaseGzip`): synchronous start, `result()`, `abort()`, `pending()`, `heldBytes()`. Silent fallback on missing Worker, throwing constructor, error/messageerror, malformed or error reply, failed post (the `end` post included), size-scaled timeout (30 s + 250 ms per MiB, armed at the end of the encode) and an Android page hidden mid-export. A fallback throw rejects `result()` after cleanup. Lazy spawn per export, terminated on every exit.
- `src/ts/drive/exportGzipWorker.ts`: imports only the sink module; no measurement code.
- `backuplocal.ts` `encodeDatabaseWithLateColdStorage` takes the cancel token and an `onPendingWait` callback; one try/catch from right after the start through the await aborts the job on any throw; cancel aborts it. MEASURE note fields only under `VITE_RISU_MEASURE`.
- Peak transient RAM during the gzip: about 2R + C (bounded by 2R + C + 2 MiB), against C today (R raw msgpack, C compressed).

## Changed files
- New: `src/ts/storage/risuSaveGzipSink.ts`, `src/ts/drive/exportGzipWorker.ts`, `src/ts/drive/exportGzipClient.ts`, `src/ts/drive/tests/fakeGzipWorker.ts`, `src/ts/drive/tests/exportGzipWorker.test.ts`, `src/ts/drive/tests/exportGzipClient.test.ts`.
- Edited: `src/ts/storage/risuSave.ts`, `src/ts/drive/backuplocal.ts`, `src/ts/drive/tests/exportStreamedEntry.test.ts`.
- Records: `Agents/mc/1634-sb.md`, this file.

## Test results
- Targeted: exportStreamedEntry, exportGzipClient, exportGzipWorker, backuplocalCharacterIdsExport, exportModules, exportForeignStubs, risuSave.streamedGzip and partsEncode tests green. T4 (regression reproducer) red on the stage-1 tree (main-thread gzip pushes, 0 spawns), green after wiring.
- Repo-wide source-scan set (localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, every readFileSync-scanning test): 205 files, 6,862 passed, 3 skipped.
- svelte-check (8 GB heap): 0 errors.
- Mutants (scratch): Stage 1 and Stage 2 coders' named mutants killed; Gate 2 ran 47, 44 killed, 3 survivors by design or listed (count arguments when n = 0; second pieces array not observable without GC tooling; the export-level freeze adapter, E5).
- Phone (Note 9 phone 2, WebView Chrome 156, 485-character synthetic fixture, 34.9 MiB msgpack, bench bundle of the production client and worker over CDP): longest main-thread block 2,572 ms today vs 353 ms with the worker; wall time 2.57 s vs 3.13 s; worker ran 3/3 with no fallback; bytes equal.

## Unresolved
- Device row as the plan wrote it (A10): an in-app MEASURE-build export with the module worker loaded from the real bundle under the app's CSP, and PSS. The phone bench used a Blob-URL classic-worker shim, so the production `new Worker(new URL(...), { type: 'module' })` load path on Android is not yet observed on a device. Owed at the next MEASURE APK batch.
- `writeRisuSaveV0` (databases carrying upstream SaveKV blocks) still gzips on the main thread with one `compressSync` (MC-10252): follow-up issue filed from the PR.
- E5: the export-level freeze adapter (`frozen` = Android transport and page hidden) is pinned only at client level; a regression would change timing, not bytes. Device-row territory.

## Next stage
The order after S-B is not decided (MC-10233): the next session asks the maintainer which of S-C (.rtb block deflate/inflate worker), S-E (noble AEAD worker), S-A (CRC-32 slicing-by-8) or S-D (.bin import gunzip worker) comes next. The worker/client/fake pattern of S-B (`exportGzipClient.ts`, `fakeGzipWorker.ts`) and of the stub-pack worker is the model; the phone bench recipe is in `%TEMP%\risu-b715\1634-sb\bench\` (scratch, not durable; `build.mjs` rebuilds it).
