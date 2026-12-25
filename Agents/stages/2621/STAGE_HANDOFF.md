# Stage handoff: #2621 (sizing of the remaining Node readiness rows), 2026-12-26

- **Completed:** the sizing, [SIZING.md](SIZING.md). Documents only; branch `claude/nodesize`, base `18d2b3955`.
- **Result:** 8 of 12 rows work, 2 do not apply, 2 work partly (voice; reminders and notices).
- **Decisions:** MC-16670 to MC-16672 (`Agents/mc/nodesize.md`).
- **Tests:** 15 existing files, 415 tests, passed. No live server run.
- **Unresolved:** the questions listed in each issue; they are asked in that ticket.
- **Next:**
  - #2984 (voices, Tier 2): can start; not beside #2923 or #2924.
  - #2985 (notices, Tier 1): can start; after PR #2975, which changes two of its files.
  - #2986 (reminders by web push, Tier 2): only after #2459.
