# #148 STAGE_HANDOFF: plan stage

Completed: plan PR for CHORE-574 (this PR, `Refs #148`): `Agents/stages/148/PLAN.md` r6 and `Agents/mc/148.md` (MC-5760..5769).

Decisions: device-local store `risuPresetKeep` (MC-5760); before-edit point replaces the leave point (MC-5767); 10 per preset, 100 total, 32 MB cap on points only (MC-2075, MC-5768); 30-day Recently Deleted on the plain device clock, no import warning line (MC-5763, MC-5769); marker invariant: no transaction removes a trash marker because of what `botPresets` contains (PLAN 3.4).

Gate 1: six rounds, six `[REJECT]` then `[EDITORIAL]` at round 6 (reports in the session's temp folder, not kept in the repo); senior-advisor after round 3.

Still open for the maintainer: MC-5765 (Studio per-row "Restore points" entry) can still be vetoed.

Next stage (starts only after the maintainer is asked, MC-3621): build stage A, `presetKeep` core, IndexedDB adapter and tests, then B1, B2, C (PLAN section 8). Each stage: its own session, worktree and PR. Read PLAN.md and the repository, not this transcript. Files shared with other work (queue behind holders): `database.svelte.ts`, `presetSlotSync.svelte.ts`, `botpreset.svelte`, `presetListActions.ts`, `presetTarget.ts`, `rtbSettingsRestore.ts`, `StudioDetail.svelte`, `src/lang/*`. Device rows D1-D5 are written by each build PR.
