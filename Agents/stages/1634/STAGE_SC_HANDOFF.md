# #1634 stage handoff: S-C (.rtb block deflate/inflate in a worker)

Date 2026-12-11. Base origin/main 7e0535e23 (rebased before push). Branch `claude/1634-sc`, PR "Refs #1634" (the issue stays open for S-E, S-A, S-D, MC-10233).

## Completed in this stage
- Export: every method-8 .rtb entry body held whole (up to the 16 MiB buffer limit) and at least 256 KiB is deflated in a module Web Worker with `deflateSync` at the writer's level, so the bytes equal today's. The CRC is still taken over the raw data on the main thread, the writer keeps one entry at a time, and emits never overlap (the sealed `EncryptingSink` poisons itself on overlap). Wired into `writeRtb` (store2 blocks; also side sections and other bodies above the threshold) through `rtbExport`, and into the character bulk export's chats payload (MC-10402). Settings-only .rtb is not wired.
- Restore: the inflate of store2 blocks in the check pass (`rtbVerify` `readUnits`) and the install pass (`rereadUnits`, also from the boot restore) runs in the same worker (MC-10401) through `readEntryOffMain`. Main sends each compressed read with an explicit `final` flag computed with `readEntry`'s own expression (stream completeness, I10), keeps the size and CRC checks, and on any other end redoes the whole entry with unchanged `readEntry`, so every damaged-file finding is produced by the same code as before. A worker failure is silent (MC-10251) and latches the rest of that call to the main thread.
- Cancel: a cancelled export terminates the worker and never deflates on the main thread afterwards.
- Decisions: MC-10400 to MC-10403 in `Agents/mc/1634-sc.md`.

## Architectural decisions
- `src/ts/drive/rtbBlockWorker.ts`: fflate-only worker with an `op` switch (`deflate`, `inflate` sessions with 16 KiB slices, output capped at the declared size).
- `src/ts/drive/rtbBlockClient.ts`: shared client core (lazy spawn per call, id-matched replies, size-scaled timeout, Android hidden-page fallback, failure latch, `terminate` in every caller's `finally`), `createBlockDeflater`, `createBlockInflater`, `liveBlockDeflater`, `liveBlockInflater`. MEASURE notes only under `VITE_RISU_MEASURE`, none in the worker.
- `Zip64Writer` gained an optional `deflate` seam used only by the local (buffered) form; the descriptor form is unchanged (MC-10403).
- `readEntry` and its other callers (theme packs, restore copy/finish, classify, side sections) are unchanged.

## Changed files
- New: `src/ts/drive/rtbBlockWorker.ts`, `src/ts/drive/rtbBlockClient.ts`, `src/ts/drive/tests/fakeBlockWorker.ts`, `src/ts/drive/tests/rtbBlockClient.test.ts`, `src/ts/drive/tests/rtb/zip64OffMain.test.ts`, `src/ts/drive/tests/rtbBlockInflateWiring.svelte.test.ts`.
- Edited: `src/ts/drive/rtb/zip64Writer.ts`, `src/ts/drive/rtb/zip64Reader.ts`, `src/ts/drive/rtb/rtbWriter.ts`, `src/ts/drive/rtb/rtbVerify.ts`, `src/ts/drive/rtbExport.ts`, `src/ts/drive/rtbRestorePlan.ts`, `src/ts/drive/rtbRestoreInstall.ts`, `src/ts/drive/rtbBootRestore.ts`, `src/ts/characterBulk.ts`, tests `src/ts/drive/tests/rtb/rtbExport.test.ts`, `src/ts/drive/tests/rtb/rtbRestoreFixtures.ts`, `src/ts/characterBulk.export.svelte.test.ts`.
- Records: `Agents/mc/1634-sc.md`, this file.

## Test results
- See the PR body for the final counts (targeted drive/characterBulk/themePack intake run, repo-wide source-scan set, svelte-check 0 errors, reproducers red on the 7e0535e23 base, mutants).

## Unresolved
- Device row (owed, batched by lane A with S-B's A10): MEASURE build on Note 9 phone 2; longest main-thread block during a 485-character .rtb export and restore, before and after; and the module worker loaded from the real bundle under the app CSP (the same unobserved load path as S-B).
- Bodies over the 16 MiB buffer limit keep main-thread streaming deflate (MC-10403): follow-up issue filed from the PR.
- Known limitations (PR body): restore cancel waits up to one worker timeout if the worker goes silent; a large, highly compressible block can briefly hold one read's inflated output on top of the block buffer; the deflate output's identity with `deflateSync` is pinned by tests, not checked at run time; a damaged file latches the rest of that pass to the main thread (verdict unchanged).

## Next stage
The order of S-E (noble AEAD worker), S-A (CRC-32 slicing-by-8) and S-D (.bin import gunzip worker) is not decided: the next session asks the maintainer. `rtbBlockClient.ts`/`fakeBlockWorker.ts` are the newest worker/client/fake model. Note for S-E: on the plain-HTTP LAN page the noble seal/open of each block runs on main after this stage too.
