# #1838 stage 2 handoff (device rows)

- PR: Refs #1838 (branch claude/1838-dv from origin/main d5d523069; findings, sampler tool and MC entry only, no app code).
- Decisions: plain release build plus CDP-injected sampler instead of a measure build; chat shell enabled through the app's own `risuChatShell.enabled` key.
- Changed files: `Agents/Findings-2026-12-12-1838-device-addendum.md`, `Agents/Tools/chatshell-cdp/scroll-sampler-1838/*`, `Agents/mc/1838.md` (MC-10951), this file.
- Tests: none (documentation and a measurement tool); device evidence in `%TEMP%\risu-1838\runA\`.
- Unresolved: the 2026-12-07 pull-back is not reproduced; DV-1838-3 not run.
- Next stage: maintainer chooses close, DV-1838-3, or Option B (Tier 1). Starts only after the maintainer is asked.
