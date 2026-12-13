### MC-11380 — device batch devbatch-1212 (2026-12-12): the owed-row list is split into rounds; round 1 ran on one MEASURE build and one install, 2026-12-12

- Tag: orchestration decision of the devbatch-1212 session (no maintainer ask). Date: 2026-12-12. Related: MC-3768, MC-7895, MC-10710.

**Decision.** About 80 owed rows (inventory in `Agents/stages/devbatch-1212/row-inventory.md`) do not fit one lease window. Round 1 ran the rows that the scene, Lua and Utility state of one MEASURE install could serve (results in `Agents/Findings-2026-12-12-devbatch-rows.md`); the rest need fixtures, a bench or debug build, tooling extensions or the maintainer's hand and are listed there for later rounds. Perf bars stayed soft.

### MC-11381 — device batch devbatch-1212 (2026-12-12): a CDP request block reaches the Android asset protocol, so chunk-withheld rows can run without a special build, 2026-12-12

- Tag: observation of record, not a product decision. Date: 2026-12-12. Related: MC-10710.

**Observation.** `Network.setBlockedURLs` on the attached page blocked `WelcomeRisu-*.js` and `UtilityScreen-*.js` on the Note 9 release WebView (R37, R35). The earlier inventory had listed this as uncertain. The block lasts for the CDP session only.

### MC-11382 — device batch devbatch-1212 (2026-12-12): tooling gaps that block owed rows are reported, not patched in this session, 2026-12-12

- Tag: scope decision of the devbatch-1212 session. Date: 2026-12-12.

**Decision.** `mock-openai.mjs` has no reported-usage field (blocks #1860), no `--drop-after-bytes` (blocks #296 DV2b) and no non-ASCII header (blocks #1899). This session changes no code or tool; lane A assigns the tooling ticket. The #1867 issue text refers to "mid-body flags below" that do not exist.

### MC-11383 — device batch devbatch-1212 round 2 (2026-12-13): the #1859 persisted-absence row runs on a pre-field synthetic profile in a debug build, not on a real pre-S5 APK upgrade, 2026-12-13

- Tag: scope decision of the devbatch-1212 session (no maintainer ask; lane A decides whether it suffices). Date: 2026-12-13. Related: MC-350, MC-10635.

**Decision.** No pre-S5 APK exists to install first, so the row used an upstream-shape `.bin` restored into a debuggable build and read the one key `lastHomeMode` through `run-as`, absent before and present after a pill switch. The deviation is named in the findings and the issue comment.

### MC-11384 — device batch devbatch-1212 round 2 (2026-12-13): a copied harness must be checked for the phone 1 defaults before a run, 2026-12-13

- Tag: incident rule of the devbatch-1212 session. Date: 2026-12-13.

**Rule.** A device-runner that copies an earlier harness greps it for `29f3cde9193f7ece` and the 627x port defaults and fixes its copy before the first call. B1 broke this (10 guard calls to a phone another session held; the findings list them). Briefs for later runs carry the check.

### MC-11385 — device batch devbatch-1212 round 3 (2026-12-13): at-scale rows ran on a MEASURE build of main with synthetic regenerated fixtures; a maintainer-assisted Save needs an explicit "holding the phone" handshake, 2026-12-13

- Tag: rule of the devbatch-1212 session. Date: 2026-12-13. Related: MC-11214, MC-7895.

**Rule.** Rows with an Android Save dialog (M1, M2) ask the maintainer first and start only after the maintainer confirms they hold the phone; the runner waits up to 8 minutes per dialog and then presses Back and records NOT RUN-no-tap. The first M1 attempt ran without that handshake and no one tapped. Perf figures from the rows stay soft.

### MC-11386 — device batch devbatch-1212 round 3 (2026-12-13): the `rtbRestoreCopiedKept` notice and the `save gunzip` note were not reached, not failed, 2026-12-13

- Tag: observation of record. Date: 2026-12-13. Related: #276, #1634.

**Observation.** The DV11 kill left the old profile intact and the tmp names were swept, but no kept/skipped notice appeared in 2 of 2 attempts; the S-D import flow never emitted `save gunzip`. Lane A decides whether another route is owed.
