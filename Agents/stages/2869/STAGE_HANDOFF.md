# #2869 stage handoff: the chat behind an open HTML onboarding updates live

Single-stage ticket; the PR for branch `claude/onblive` closes #2869. Ruling: MC-16022. No new MC entry.

- **Decision:** a bound click or change calls `redrawGuiSoft()` (not the hard `ReloadGUIPointer` update), coalesced to 250 ms, so chat bodies re-parse without remounting. The exits keep their hard update, so a refresh dropped on close is always superseded.
- **Changed files:** `src/lib/Others/OnboardingModal.svelte`, its test, and the new `src/ts/parser/tests/cbs/onboardingRapidcbs.test.ts`.
- **Tests:** targeted files pass; the new refresh rows fail on the base source. Gate 2: APPROVE. `pnpm check` and the full suite run in PR CI.
- **Unresolved:** no test pins the pending-refresh `dispose()` calls (without them: one extra redraw after teardown). No device run.
- **Next stage:** none.
