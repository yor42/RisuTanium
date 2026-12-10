# #1634 stage handoff: measurement PR (docs only)

Date 2026-12-11. Base origin/main 79672b44d. Branch `claude/1634`, PR "Refs #1634". No application code changed.

## Completed in this stage
- Sizing of the .bin/.rtb import/export CPU stages and a phone benchmark bundle (not in the repo), run on Note 9 phone 2 and on the host.
- Result: phone/host ratio 1.5-6x for these stages, not the 8-10x the sizing inferred. Largest freeze: `encodeRisuSaveStreamed`, one synchronous 2,629 ms call (gzip 2,352 ms) for 34.9 MiB msgpack. Numbers and limits: `Agents/Findings-2026-12-11-1634-stage-bench.md`.
- Decisions: MC-10230 to MC-10233 in `Agents/mc/1634.md` (S-B next; scope S-B, S-C, S-E, S-A, S-D).

## Changed files
- `Agents/Findings-2026-12-11-1634-stage-bench.md`, `Agents/mc/1634.md`, `Agents/stages/1634/STAGE_HANDOFF.md` (all new).

## Test results
None: docs only. CI skips `Agents/**`, so no CI-covered file imports these.

## Unresolved
- Phone rows owed for the real pipelines: .bin export of a 500-character profile with marks around `encodeRisuSaveStreamed`; .rtb export/restore block timing; noble over a LAN-HTTP page.
- The bench lives only in `%TEMP%\risu-b715\1634\bench\` scratch. It is not durable. A later stage that wants to re-measure must rebuild an equivalent bench (the scratch `bench/build.mjs` builds it; if the folder is gone, write a new one around the production functions).
- Closing: "Closes #1634" only on the PR that completes the last of S-B, S-C, S-E, S-A, S-D. The order after S-B is not decided; the next session asks the maintainer.

## Next stage: S-B (.bin export gzip worker)
- Route: Tier 2. Designer plan, `opus-reviewer` Gate 1 (touches export bytes), coder, tests with mutants, Gate 2.
- Files: `src/ts/storage/risuSave.ts` (`createRisuSaveGzipSink`, `encodeRisuSaveStreamed`); `src/ts/drive/backuplocal.ts` (the single call site); a new worker and client modeled on `stubPackClient.ts` and `stubPackWorker.ts`.
- Invariants:
  - Byte-identical .bin output: same fflate Gzip level, `mtime` 0 and push boundaries; pin with a byte-compare test.
  - Msgpack encode stays synchronous, because `backuplocal.ts` documents the synchrony as a consistency contract.
  - Main-thread fallback with identical output (I-5).
  - MEASURE marks only under `VITE_RISU_MEASURE`.
- Risk: the fallback holds the raw pieces in memory until the worker answers. If the design needs that RAM, put the question to the maintainer.
- Scope gap: `backuplocal.ts` uses `encodeRisuSaveStreamed` only when the database has no upstream SaveKV blocks; otherwise `writeRisuSaveV0` (`risuSave.ts`) gzips the whole buffer with one synchronous `compressSync`. That is a second main-thread gzip path, not benchmarked. The S-B plan covers it or names it out of scope.
- Device row: MEASURE build on phone 2, export freeze before and after.
- Siblings: #1709 owns `chunk_stage.rs`, `StageBridge.kt`, `stageFrame.ts`; #1651 owns the Lua host. `backuplocal.ts` is a hot file for other tickets: check conflicts before starting.
