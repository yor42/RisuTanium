### MC-11820 — sizing1761: 0.1.1 takes one startup fix, the active-cadence netScan on large libraries, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, answers "Build one fix for 0.1.1" and, for the netScan finding, "File for 0.1.1"; the recommended options were "No code; close all 3" and "File post-0.1.1"). Date: 2026-12-14. Related: MC-7895, MC-10715, #282, `Agents/Findings-2026-12-14-startup-sizing.md`.

**Ruling.** Of the remaining startup items, the idle-net `netScan` task that repeats about every 2 s on a large library during the first 60 s after boot and, by source, while data keeps changing is built for 0.1.1: a diagnostic first (read `scanMs` on a MEASURE build at 965 characters), then a Tier 2 fix with `opus-reviewer`, because a slower or incremental scan changes when an unmarked character change is noticed (durability timing, dirty-tracking dependencies). Perf bars stay soft; the fix ships if it measures as a win and keeps the durability contract.

### MC-11821 — sizing1761: #1287 closes as superseded by the soft-bar rule, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, answer "Close as superseded (Recommended)"). Date: 2026-12-14. Related: MC-9721, MC-7895, MC-10715, #1287, #1619.

**Ruling.** MC-9721's owed restatement of the 1 s Home cold-boot bar is answered by closing #1287: soft perf bars replace a fixed boot bar, and boot regressions are caught by measured device rows. Reference data at the time: Note 9 phone 1, intent to `loadedStore-set` 1.95 s (485 characters) and 2.05 s (965).

### MC-11822 — sizing1761: the #1761 maintenance marks are read as an optional row; no codec ticket, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, answer "Optional row, no ticket (Recommended)"). Date: 2026-12-14. Related: #1761, PR #1952.

**Ruling.** The five `risu:boot:maintenance-*` marks are read as an optional row of the next MEASURE device batch. No ticket is filed for the about 120-155 ms idle save-loop pass at about 34 s (a shard-loop yield or trusting boot-parsed shard digests, both Tier 2) unless that reading shows a problem.

### MC-11823 — sizing1761: the netScan fix gets a new issue; #282 closes, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, answer "New issue, #282 closes (Recommended)"). Date: 2026-12-14. Related: MC-11820, #282.

**Ruling.** Lane A files a new `release:0.1.1` issue for MC-11820 from the body in `Agents/Findings-2026-12-14-startup-sizing.md` section "Proposed issue". #282 closes, because every proposed child ran.

### MC-11824 — sizing1761: lane A closes #1761, #1619, #282 and #1287 by hand, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, answer "Close #1761 and #1619 (Recommended)", with MC-11821 and MC-11823). Date: 2026-12-14. Related: MC-2744 (closing an issue by hand is the maintainer's to approve).

**Ruling.** After the sizing PR merges, lane A closes #1761, #1619, #282 and #1287, each with a link to the findings file. The sizing PR itself uses `Refs` only.
