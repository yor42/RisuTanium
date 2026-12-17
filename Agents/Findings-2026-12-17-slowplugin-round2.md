# Findings 2026-12-17: #2139 round 2, slow-plugin warning after returning from the background

Branch `claude/slowfix2`, fix commit `2eec92ed8`. Mechanism, fix and rows are in `Agents/mc/2139c.md` (MC-12470, MC-12471). Gate 2: accepted by a fresh independent reviewer, including a run of the new reproducer on the parent commit (10 of 17 tests red, exactly the phases where the ping reaches the guest before its first post-resume timer tick).

| Row | Build | n | Result |
|---|---|---|---|
| DV-2139b-1 return from a 300 s background, idle plugin | fixed `2eec92ed8` | 3 | PASS: no toast in about 26 s after the return read |
| DV-2139b-2 same row | base `8b8d9a7c2` | 3 | reproduces: one toast per rep, +6.38, +5.48, +6.14 s |
| DV-2139b-3 busy-loop control | fixed | 1 | PASS: still warns |

Event order on every return: `visibilitychange` hidden, `freeze` 60 s later, `visibilitychange` visible, `resume` 2 to 20 ms after; pid and page unchanged. Disclosed: both runs exceeded their 30 minute dispatch budget; the fixed run's recorder window was 26 s, the base run's 35 s; the plugin loaded through an app restart. The device rows ran under phone lease `slowfix2-phone` and ended clean (baseline census equal).
