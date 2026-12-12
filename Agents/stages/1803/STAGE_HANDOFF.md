# #1803 stage handoff (2026-12-12)

- Change: `src/ts/process/chatPhaseRing.ts` gains `timeline()` (Lua calls plus `longtask` entries on the `performance.now()` clock, 4,000 newest, MEASURE only); tests in `src/ts/process/tests/chatPhaseRing.test.ts` (4 new). Decision: MC-11280 (`Agents/mc/1803.md`).
- Audit: #1808 (lazy engine) is covered by the `engine:create` entry; #1824 and #1802 add no Lua boundary call needing a stamp.
- Results: chatPhaseRing tests 25 pass; svelte-check 0 errors. Gate 2: see PR.
- Open: one Note 9 device row under a lease (acquire, send heavy reply, read `timeline()`) is the ticket's measurement and is not run here; the next session or the maintainer decides when.
