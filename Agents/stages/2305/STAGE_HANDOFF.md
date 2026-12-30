# Stage handoff: device-row sweep for #2305 (and #2393, #2346, #2372, #2369), branch claude/rowsweep

PR `Refs #2305, #2393, #2346, #2372, #2369, #2150`; docs only. Findings: `Agents/Findings-2026-12-21-device-row-sweep.md`; raw runs: `Agents/stages/rowsweep/`; rulings MC-14380, MC-14381 in `Agents/mc/rowsweep.md`.

- Completed: the sweep on phone 2 with a scratch-patched debug APK `25B85233...` (source ef18e6644 plus `scratch-patch2.diff`).
- Failed rows: DV-7/DV-16 (#2512), #2346 D3 (#2513). Blocked: #2372 and #2369 speech rows (#2514).
- Owed: DV-8, DV-10, DV-12 (human or Tab S9 ask), DV-9 screen-off variant, DV-11 backup run, DV-13, DV-14 daily re-arm, DV-15, DV-16 on Android 16, #2393 DV-5 and D3, #2346 D6.
- Next: lane A decides on #2512 to #2514; re-run DV-5, DV-9, DV-13 and DV-7 on a pure-main APK after #2512.

## 2026-12-29 and 2026-12-30: the rows with a person, and the Tab S9 (session phonerows)

PR `Refs #2305, #2555, #3147`; documents only. Findings: `Agents/Findings-2026-12-29-phone-rows.md`; rulings MC-17600 to MC-17602 in `Agents/mc/phonerows.md`.

- Passed on a Note 9: DV-8 (restart and unlock), DV-15 (job-only process); from #2555 also #2514 D3, D4, D5 and D14 by ear, #2513 D3 and DR-R26.
- Passed too: DV-11 (backup and restore through the local transport; `no_backup/sched` did not come back).
- Partial: #2346 D6. The token-cap question before the send works; the question inside a running reply is still not reached (it needs a reply with tool rounds).
- Left out: DV-10 on the Note 9 (MC-17600; whole-disk encryption). It needs a phone with file-based encryption.
- Not run: DV-9 with a natural idle (over an hour, not while charging).
- Tab S9 (Android 16, MC-17601): DV-16 PARTIAL, DV-12 FAIL. Hidden runs start only while the app has been hidden for a short time (up to 12 minutes seen); after that the tablet holds the alarm until the app is opened. Issue #3147 (MC-17602).
- Still owed for #2305: DV-10 on a phone with file-based encryption; DV-9 with a natural idle on a Note 9. DV-12 and DV-16 are answered and go on in #3147.
- Next: #3147, first step: the same series with the battery setting "Unrestricted".
- For #3147: the scratch patch (background sender that answers itself, event log, exit list) and the page scripts are in `%TEMP%\risu-b715\phonerows\tab` (`diag.patch`, `page.js`, `d.sh`), as long as that folder exists. Raise "Runs per day" before a long series.
- For a later run: a hidden run starts up to three quarters of its lead time late (inexact alarm); plan the wait for it. A run with a person works best with two rehearsed scripts and one question.
