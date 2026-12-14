# Stage handoff: #2036 / #2037 (uifix)

- PR: claude/uifix (see PR for number). Closes #2036. #2037 closed by hand as intended behaviour (MC-11811).
- Decision: the classic persona tile aria-label reads the live `DBState.db.username` for the selected persona (MC-11810).
- Changed: `src/lib/Setting/Pages/PersonaSettings.svelte`, `PersonaSettings.names.svelte.test.ts` (new reproducer; fixture username aligned to the selected persona's name), `Agents/mc/uifix.md`.
- Tests: Pages/ vitest 128 files pass; reproducer fails on pre-fix base. `pnpm check` result in the PR.
- Unresolved: none. Next stage: none.
