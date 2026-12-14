# Stage handoff: #2032 boot requests (investigation)

- Completed: docs-only PR on `claude/bootreq` (findings, MC-11790, this file). Refs #2032, no closing keyword.
- Decision (MC-11791): option C chosen by the maintainer: default off, on after first-run provider choice. The finding is in `Agents/Findings-2026-12-14-boot-requests.md`: both requests are the Dynamic Model Registry (`dynamicModelRegistry ??= true`, `database.svelte.ts:771`) refreshing missing model data via `registerModelDynamic` (`bootstrap.ts:501`).
- Changed files: the findings file, `Agents/mc/bootreq.md`, this file. No application code.
- Tests: existing model-data tests pass (75, 2 files); no new tests.
- Unresolved: the maintainer's choice among options A to D (findings). Wire headers and an Android run are unverified.
- Next stage: if B or C is chosen, a Tier 1 fix ticket: flip the default in `prepareDatabase` (and, for C, set it true in `firstRunChoices.ts` when a provider is chosen), update `docs/wiki/Settings-Advanced.md:52`, the model-data tests and, for C, first-run copy with all 7 locales and the localeParity test. Start only after the maintainer is asked (MC-3621).

## Addendum: implementation (claude/modelreg)

Option C implemented per MC-11830: `prepareDatabase` defaults `dynamicModelRegistry ??= didFirstSetup === true`; `applyFirstRunChoices` sets it true for any provider but `later`. Tests: `firstRunChoices.test.ts` (model-data downloads), `database.modelRegistryDefault.test.ts`; the existing modellistAdded test (G) covers no fetch with the option off. Not done: starting the download at the moment of choice (next boot or Refresh).
