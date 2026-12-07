### MC-8980 — #349 phone storage batch: Note 9 rows R1 to R7 recorded on a MEASURE build of a32986c9e, four rows left partial, 2026-12-07

- Tag: orchestrator record in the #349 phone-storage ticket session (not a maintainer decision). Related: MC-7895, MC-3874, `Agents/Findings-2026-12-07-phone-storage-349.md`.

**Ruling (record).** Rows R2, R3 and R4 ran in full; R1 (boots 0 and 1), R5, R6 and R7 ran in part. The numbers, commands and the not-run legs are in the findings file; no verdict is stated, and the soft perf bars (MC-7895) were not applied. R1 boot 2 and its 25 h wait were not run by design (the lease is not held for 25 h) and carry resume steps. R5 cold N10000, R6 second arms and hidden-page leg, R7 matched control and #205 D1-D7 stay owed device rows.

### MC-8981 — #349 phone storage batch: the CSS-heavy card fixture is a one-off, patched into a decoded .bin, 2026-12-07

- Tag: orchestrator ruling in the same session; fixture choice, not a product decision.

**Ruling.** No repository generator for a CSS-heavy card exists, so `cssheavy.bin` was made by decoding a synthetic .bin and patching the first character with a CSS block and 96 infinitely animated elements per message. It is not committed. R5's CSS-heavy numbers describe that fixture only.

### MC-8982 — #349 phone storage batch: phone 1 ended needsReset because the helper end was given the wrong run folder, 2026-12-07

- Tag: orchestrator incident record in the same session; no retry was made.

**Ruling.** The reset-helper `start` wrote its baseline in the d1 run folder, and `end` in the last dispatch was given the d8 folder, so it exited 3 and released the lease without `--clean`. Phone 1 reads `needsReset: true`. The next lease on phone 1 starts with the reset check. A multi-dispatch batch passes the first dispatch's run folder to `end`.
