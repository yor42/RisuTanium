# Stage handoff: #2219 Home run card for Hybrid runs

- PR: see the PR for `claude/homecard` (Closes #2219). Tier 1, UI only, no new strings.
- Decision: MC-13270 (`Agents/mc/homecard.md`): `HomeRunCard` takes a `mode` prop; HomeHybrid mounts it with `hybrid`.
- Changed: `src/lib/UI/Home/HomeRunCard.svelte`, `HomeHybrid.svelte`, `HomeUtility.svelte`, `HomeShell.runCard.svelte.test.ts`, `Agents/mc/homecard.md`.
- Tests: `src/lib/UI/Home` 50 files / 799 tests pass; RC8/RC9 new. Mutants: mode check fixed to `utility` fails RC8, RC9; check removed fails RC6, RC8. `pnpm check` 0 errors.
- Unresolved: no device row run (optional). Hybrid questions over Home (MC-10639 extension) not done.
- Next stage: none; lane A merges.
- Ruling 2026-12-18 (MC-13335, `Agents/mc/n5rulings.md`): Hybrid waiting questions (token cap, tool approval) also appear over Home, as Utility's do under MC-10639. Follow-up ticket #2263.
