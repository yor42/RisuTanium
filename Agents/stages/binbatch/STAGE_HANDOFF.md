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

## Progress (2026-12-13, final)

- [x] Audit and dedupe
- [x] #1928 closed (MC-11401); memo coverage filed as #1967
- [x] #1941 closed (MC-11400)
- [x] #1923 merged as PR #1974 (MC-11402)
- [x] #1696 closed as answered (MC-11404)
- [x] Findings PR #1981 merged
- [x] #1922: the `.rtb` time split measured on a Note 9 (run 6). Closes with no change (MC-11405, superseding MC-11403). The native `.rtb` asset route is filed as #1985, measure first.

## Next stage

None in this batch. #1985 and #1967 are separate tickets, each for its own session. For #1985, the D22 harness and the IPC timer are in `%TEMP%\risu-binbatch\device\scripts` (`run-d22.ps1`, `d22-ui-body.js` and `d22-final-body.js`). The library is `%TEMP%\risu-binbatch\device\run2\d22\lib.bin`, imported with `restore-inpage.mjs` on a release build. The working `.rtb` steps are Menu, Settings, Backup & Files, Save RisuTanium Backup (.rtb), YES. These are scratch files: copy them into the ticket's own scratch folder before the container or TEMP is cleaned.