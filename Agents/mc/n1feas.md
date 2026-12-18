# MC entries from n1feas (#2258, Android unattended scheduled-run host feasibility)

Block MC-13280..MC-13289 (lane A). Lane A folds these into Maintainer-Context. Findings: `Agents/stages/2258/FEASIBILITY.md`.

### MC-13280 — Tab S9 probe run for N1 approved, 2026-12-18

- Tag: **maintainer approval (device use, MC-2776)**. Related: #2258, `docs/workflow/live-checks.md` (Tab S9 row), device-guard README (restricted serials, scope files).

**Question (n1feas session, AskUserQuestion).** May the session run probe rows on the Tab S9 Ultra (Android 16): install a throwaway debug app "N1 Probe", arm alarms and workers for a few minutes each, swipe it away or kill it, read only its own log, no reboot, then uninstall it?

**Answer.** "Yes, Tab S9 probe (Recommended)": install the probe on the Tab S9, about 30 to 60 minutes of timed rows, no reboot, uninstall at the end.

**Effect.** One run on serial `R54WA00L3WH` with a guard scope file opening `install` and `am-start` only (`am start -n` of the probe's own components, no extras), adb reverse of own ports, and the probe's own log sent to a PC-side server over that reverse. The probe package is a `dev.risu.*` test package with no access to other apps' data. The guard's restricted mode has no uninstall class, so removal at the end is done by the maintainer by hand (or by a later approved scope). No other Tab S9 use is approved by this entry.

### MC-13281 — E1 is the final Android behavior for tool-free scheduled runs, 2026-12-18

- Tag: **maintainer product decision**. Related: #2258, MC-13202, MC-13207, Agents/stages/2258/FEASIBILITY.md (Q-N1, executor E1).

**Question (n1feas session, AskUserQuestion).** For tool-free scheduled runs on Android, the recommended executor E1 runs the request unattended in a background job, stores the reply on the device and notifies at once; the reply enters the conversation the next time the app opens, and the prompt context is as of the last time the app was open. Final requirement or milestone?

**Answer.** "Final for tool-free (Recommended)".

**Effect.** E1 satisfies MC-13202 for tool-free scheduled runs on Android. A headless page (E2) or a Tauri patch (E3) is considered only if tool runs or FR-3 need them later; neither is required for the tool-free stage.
