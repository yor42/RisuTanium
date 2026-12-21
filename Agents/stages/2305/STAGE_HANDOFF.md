# Stage handoff: device-row sweep for #2305 (and #2393, #2346, #2372, #2369), branch claude/rowsweep

PR `Refs #2305, #2393, #2346, #2372, #2369, #2150`; docs only. Findings: `Agents/Findings-2026-12-21-device-row-sweep.md`; raw runs: `Agents/stages/rowsweep/`; rulings MC-14380, MC-14381 in `Agents/mc/rowsweep.md`.

- Completed: the sweep on phone 2 with a scratch-patched debug APK `25B85233...` (source ef18e6644 plus `scratch-patch2.diff`).
- Failed rows: DV-7/DV-16 (#2512), #2346 D3 (#2513). Blocked: #2372 and #2369 speech rows (#2514).
- Owed: DV-8, DV-10, DV-12 (human or Tab S9 ask), DV-9 screen-off variant, DV-11 backup run, DV-13, DV-14 daily re-arm, DV-15, DV-16 on Android 16, #2393 DV-5 and D3, #2346 D6.
- Next: lane A decides on #2512 to #2514; re-run DV-5, DV-9, DV-13 and DV-7 on a pure-main APK after #2512.
