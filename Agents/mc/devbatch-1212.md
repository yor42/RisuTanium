### MC-11380 — device batch devbatch-1212 (2026-12-12): the owed-row list is split into rounds; round 1 ran on one MEASURE build and one install, 2026-12-12

- Tag: orchestration decision of the devbatch-1212 session (no maintainer ask). Date: 2026-12-12. Related: MC-3768, MC-7895, MC-10710.

**Decision.** About 80 owed rows (inventory in `Agents/stages/devbatch-1212/row-inventory.md`) do not fit one lease window. Round 1 ran the rows that the scene, Lua and Utility state of one MEASURE install could serve (results in `Agents/Findings-2026-12-12-devbatch-rows.md`); the rest need fixtures, a bench or debug build, tooling extensions or the maintainer's hand and are listed there for later rounds. Perf bars stayed soft.

### MC-11381 — device batch devbatch-1212 (2026-12-12): a CDP request block reaches the Android asset protocol, so chunk-withheld rows can run without a special build, 2026-12-12

- Tag: observation of record, not a product decision. Date: 2026-12-12. Related: MC-10710.

**Observation.** `Network.setBlockedURLs` on the attached page blocked `WelcomeRisu-*.js` and `UtilityScreen-*.js` on the Note 9 release WebView (R37, R35). The earlier inventory had listed this as uncertain. The block lasts for the CDP session only.

### MC-11382 — device batch devbatch-1212 (2026-12-12): tooling gaps that block owed rows are reported, not patched in this session, 2026-12-12

- Tag: scope decision of the devbatch-1212 session. Date: 2026-12-12.

**Decision.** `mock-openai.mjs` has no reported-usage field (blocks #1860), no `--drop-after-bytes` (blocks #296 DV2b) and no non-ASCII header (blocks #1899). This session changes no code or tool; lane A assigns the tooling ticket. The #1867 issue text refers to "mid-body flags below" that do not exist.
