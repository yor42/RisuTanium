# binbatch stage handoff (#1922, #1923, #1928, #1941, #1696)

Session: batch session binbatch, branch `claude/binbatch`, worktree `.claude/worktrees/binbatch`, base origin/main 6fbd439b9. MC block 11400..11409 (`Agents/mc/binbatch.md`). Scratch and reports: `%TEMP%\risu-binbatch\` (outside the repository).

## Audit and dedupe (2026-12-12)

- **#1696 is answered.** The spike merged dark (PR #1708, findings `Agents/Findings-2026-12-11-1696-binary-stage.md`); D2 was built under #1709 (MC-10200 "Everything in C1", MC-10283 the stage ships in release builds) as S2 (chunked writer), S3 (asset batch) and S5 (store2 batch). The S6 audit (PR #1924) traced every candidate to a staged route except picker exports (#1922) and writes under 1 MiB (#1923). Proposed: close #1696 with this evidence in the findings PR.
- **Shared mechanism, binary stage:** #1923 (the 1 MiB floor in `stageWriter.ts`), #1941 (batch commits in `stagedBatch.ts` still wait for the ack), #1922 (a new staged commit to a `content://` document). One PR per mechanism if any is built.
- **Separate mechanism:** #1928 (`unitDigest` in the synchronous store2 encoder).

## Measurement plan (zero application code)

Instrument inventory: `%TEMP%\risu-binbatch\inv1-report.md` (investigator dispatch rbb-inv1). Every question can be measured with what a MEASURE APK of origin/main already carries:

| Ticket | Instrument | Where |
|---|---|---|
| #1928 | `__risuSavePassMeter` `split.unitDigestMs`, switch `risu-measure-savepass`=on | PC first (c806-savepass, real encoder), Note 9 only if PC leaves it open |
| #1923 | `__risuStageBench.writeStaged` (no floor) against `forceBase64ForMeasure` + `writeProduction`, 64 KiB to 1 MiB; S3 inferred from the S5 store2 batch figures (same `stagedBatch.ts` route) | Note 9 |
| #1941 | `observe({beforeCommit})` hold or `holdAcks(true)`, HOME key hide, `stageStatus()` polling | Note 9 |
| #1922 | UI export of a synthetic library to a real document, `takeExportWriteStats` phase notes (`risu-measure-import`=on), `pss-sampler.ps1`, `adbg pick` for the SAF save button | Note 9 |

## Progress (2026-12-13)

- [x] Audit and dedupe
- [x] #1928 measured on PC with the real encoder; closes (MC-11401), and #1967 is filed for memo coverage
- [x] Note 9 run 1: D23 (#1923 basis) and D41 (#1941 closes, MC-11400)
- [x] #1923 built: PR #1974 (Tier 2, Gate 1 and Gate 2 [EDITORIAL], D1 and D2 pass on device, CI green), handed to lane A (MC-11402)
- [x] Note 9 runs 3 and 4: D22 export (`.bin` and `.rtb`, dd ceiling)
- [x] #1922: the maintainer chose to build it (MC-11403)
- [x] #1696: closes as answered (MC-11404)
- [x] Findings: `Agents/Findings-2026-12-13-binbatch-binary-stage.md`
- [ ] Findings PR from `claude/binbatch` (closes #1941, #1928 and #1696), then one message to lane A
- [ ] #1922 stage, in its own worktree and branch (`claude/binbatch-1922`) and its own PR

## Next stage: #1922 (staged `.rtb` export appends)

- **Mechanism.** `.rtb` export opens a `LocalWriter`; on Tauri this is `TauriWriter` (`src/ts/exportWriters.ts`). Every chunk goes as base64 through `export_append_b64` (`src-tauri/src/export_append.rs`, 4 MiB chunks) to a `content://` document. The `.bin` Android export already writes its assets through the native exporter (`nativeExportStart` in `src/ts/drive/backuplocal.ts`) and is out of scope.
- **Measure first (MC-11403).** Before the fix, split the `.rtb` time between append and encode, either with writer stats for `.rtb` or with a measure-only export bench (inv1-report Q1). Re-run D22 `.rtb` on a Note 9 with the steps that worked in run 4 (Menu, Settings, Backup & Files, Save RisuTanium Backup (.rtb), YES).
- **Gates.** Tier 2 on a critical contract (the export write path): designer plan, Gate 1 with a senior-advisor challenge, Gate 2 with opus-reviewer. One PR.
- **Device harness.** `%TEMP%\risu-binbatch\device\scripts` (`run-d22.ps1`). The library is `%TEMP%\risu-binbatch\device\run2\d22\lib.bin`; import it with `restore-inpage.mjs` on a release build.