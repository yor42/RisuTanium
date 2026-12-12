# Stage handoff: coldbatch (#1732, #1734, #1761, #1813, #1792)

- PR: claude/coldbatch (docs plus maintenance-step MEASURE marks). Refs #1761; closing keywords only where the maintainer agrees (#1732 and #1734 are answered by merged findings, see the audit).
- Decisions: MC-11390, MC-11391 (`Agents/mc/coldbatch.md`).
- Changed: `src/ts/storage/store2/maintenance.ts` (five marks), `src/ts/bootMarks.build.test.ts` (site list), new `src/ts/storage/tests/store2/maintenanceMarks.test.ts`, `Agents/Findings-2026-12-12-coldbatch-audit.md`.
- Tests: maintenanceMarks (red on base, green now), maintenanceRunner (57 passed), pnpm check (see PR), build test runs in CI.
- Unresolved: the marks are not yet read on a device; #1813 needs its own session with an android-build slot; maintainer decides closures.
- Next stage: a MEASURE APK cold-start batch reading `risu:boot:maintenance-*`, only if the maintainer wants the step's wall time.