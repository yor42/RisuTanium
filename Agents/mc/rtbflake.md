# MC entries from rtbflake (#2337)

Block MC-13660..MC-13669 (lane A). Lane A folds these into Maintainer-Context.

### MC-13660 — The rtbBootRestore rig parks on a signal, not a 30 ms timer, 2026-12-19

**Finding (not a maintainer ruling).** `rig().run()` in `src/ts/drive/tests/rtbBootRestore.test.ts` raced the restore against a 30 ms wall-clock timer standing for "never settles". When the restore ran slower than the timer (cold first test in isolation), PENDING won with a truncated log and the 'first life' order assertion failed. The race was in the rig; production code parks correctly (`rtbBootRestore.ts` ends in a never-resolving promise right after `reload`, or after the restart text when `release(true)` rejects). The rig now resolves PENDING when `reload` returns or throws, or when the restart text is shown; no assertion changed.

**Evidence.** Pre-fix base, `node node_modules/vitest/vitest.mjs run src/ts/drive/tests/rtbBootRestore.test.ts -t "first life: the hold"` looped 10 times: 6 pass, 4 fail. After the fix, 50 looped runs: 50 pass; the full file: 70 of 70 pass.
