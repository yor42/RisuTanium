# #1818 STAGE_HANDOFF (2026-12-11)

**Completed:** measurement PR (`Closes #1818`): a MEASURE-only counter for the per-row `editDisplay` Lua listener (`src/ts/process/editDisplayMeasure.ts`, hooks in `scriptings.ts` and `scripts.ts`, unit test), `Agents/Findings-2026-12-11-1818-editdisplay-counter.md`, `Agents/mc/1818.md` (MC-10700, MC-10701), this file.

**Learned (nothing decided):** on the 400-message fixture an open mounts 30 rows (370-399) plus one index-less pass; each pass is 4 listener calls, none short-circuit. Cold: 31 passes, 124 calls, 337 ms of wasm listener time (8 % of TaskDuration). Warm: 68 passes (2-3 per row), 272 calls, 739 ms (22 %). The slowest 1-2 calls (145-220 ms warm) are on the last rows in warm opens. Deferring the Lua of rows outside the bottom ten is worth at most about 163 ms cold / 235 ms warm: not worth a critical-contract proposal. Better lead: why warm opens run each row's pass 2-3 times (cause not established).

**Changed files:** the counter module, its test, hooks in `scriptings.ts` (+31/-1) and `scripts.ts` (+4), and the three documents. Release build proven free of the counter (no marker string in a normal `vite build`).

**Tests:** `editDisplayMeasure.test.ts`, `scriptings.luaMeasure`, `scriptsMeasure` pass; `svelte-check` 0 errors; Gate 2 EDITORIAL (applied). CI covers the application files.

**Device:** phone 2 lease `r1818-n9` released clean by `end`; build lease `r1818-build` released. APK SHA-256 `BF781708...4C7` (scratch, `%TEMP%\risu-b715\1818\measure-signed.apk`). No device rows owed.

**Proposed follow-ups (the maintainer decides):** (1) investigator: why warm opens run 2-3 passes per row; (2) close the Lua-deferral branch of #1715; P2 stays in the #1773 warm-open ticket.

**Next stage:** none scheduled; starts only after the maintainer is asked.
