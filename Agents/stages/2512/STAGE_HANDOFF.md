# Stage handoff #2512 (claude/oncehidden)

**Result:** not an app defect. No application code changed (Tier 0, documentation only). Cause and ruling: `Agents/mc/oncehidden.md` MC-14410, MC-14411.

**Evidence:** the sweep's own reads (scratch `%TEMP%\risu-b715\rowsweep\runB`): `b2-jobsched-p3.txt` shows the job `Unsatisfied constraints: CONNECTIVITY`, `ConnectivityController: No available networks`, `Ready: false`; `B2-result.md` records `net-status wifi_enabled=off associated=no validated=no` at both ends. Source: `SchedPlatform.kt` (`NETWORK_TYPE_ANY`), `SchedExecutor.kt` (checks run only after Android starts the job). Prior art: #2393 D1 ran hidden with a network; #2344 `g1b-r1.md` finding 2; MC-13804.

**Changed files:** `Agents/mc/oncehidden.md`, this file, `docs/workflow/live-checks.md` (one line: rows that need a native run need a validated network).

**Not done / OWED:** device re-run of DV-7, DV-9, DV-13, DV-16 with a Wi-Fi window (guard verb #2428 unmerged; the maintainer's hand otherwise), Android 16 (no phone). #2512 had been auto-closed by #2515's keyword; this PR's `Closes #2512` stands, and its closing note should read "not a defect, device proof OWED".

**Leftover for lane A:** the sweep's DV-5, DV-9, DV-13 "blocked by #2512" rows become "OWED, needs Wi-Fi window", not blocked.
