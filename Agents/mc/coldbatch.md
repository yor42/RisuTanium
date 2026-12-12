### MC-11390 — coldbatch: maintenance-step marks are MEASURE-only boot marks in `maintenance.ts`; save-loop marks are a separate ticket, 2026-12-12

- Tag: orchestrator ruling in the coldbatch ticket session (not a maintainer decision), implementing #1761 part 2. Date: 2026-12-12. Related: MC-7895, `Agents/Findings-2026-12-12-coldbatch-audit.md`.

**Ruling.** The startup maintenance step records five `risu:boot:maintenance-*` marks, always written `if (MEASURE) bootMark(...)` so a normal build carries none. Marks inside the save-loop pass (tick kind, `finishTree`) are not added here: that file is a critical contract with its own instrumentation, and the maintenance marks come first.

### MC-11391 — coldbatch: #1813 and #1792 not run in this batch, 2026-12-12

- Tag: orchestrator ruling in the coldbatch ticket session (not a maintainer decision). Date: 2026-12-12. Related: MC-7895.

**Ruling.** #1813 needs a purpose-built Android test harness and a build slot that another session held; #1792 is optional and its old probe is retired. Both stay with the maintainer for a recommendation (see the findings); no device was used by this session.