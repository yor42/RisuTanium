# Stage handoff #1897 (2026-12-12)

PR: claude/1897 (single stage, Tier 1). Decision: MC-11020 in `Agents/mc/1897.md`.

Changed: `openai.ts`, `types.ts`, `request/shared.ts` (+ `tests/shared.test.ts`, upstream's), `botSettingsParamsData.ts`, `separateParamBlocks.ts`, `presetFields.ts`, tests in `separateParamBlocks.test.ts`, `presetFields.svelte.test.ts`, `presetSepParams.import.svelte.test.ts`.

Tests: those files fail on the pre-port base (7 failures) and pass after; `src/ts/model src/ts/setting src/ts/studio/edit src/lib/Others src/lib/Studio src/ts/process/request`: 607 files, 12323 tests pass. `.bin` guard: an own sep-param block with `reasoning_effort: 4` imports as 4 on a max model, exports as 4, and clamps to 3 or 2 elsewhere.

Unresolved: `addedModelsData.ts` catalog gpt-5.6 gets no Max (follow-on). Owed device rows: none needed (pure TS); if the maintainer wants one, pick GPT-5.6 in the Android model list and check the Max segment.
