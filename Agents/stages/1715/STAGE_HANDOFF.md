# #1715 stage handoff: TL-1 hook (2026-12-11)

## Completed
- `window.__risuLuaMem` (MEASURE builds only): `linearBytes()` and `release()`; `maxMs` per `lua` ring record; marker `__risuLuaMem` in `util/checkReleaseDist.mjs`. Files: `src/ts/process/scriptings.ts`, `src/ts/process/chatPhaseRing.ts`, `util/checkReleaseDist.mjs`, tests `scriptings.luaMemory.test.ts` and `chatPhaseRing.test.ts`.
- PR uses `Refs #1715`; the issue stays open for the maintainer.

## Gates
Tier 1. Gate 2: fresh Sonnet adversarial-reviewer, `[EDITORIAL]` (release() must be called while no Lua run is in flight; documented in the code comment). Report: `%TEMP%\risu-b715\reports\1715-gate2.md`.

## Tests
Targeted: scriptings*, chatPhaseRing, luaMemory (130 tests); themePack, Studio, locale sweeps (9592 passed); localeParity, fieldRegistry, areaParts, StudioPresetAdvancedForm.provider (412 passed); `pnpm check`: 0 errors.

## Device rows L0-L3
Maintainer ruling (MC-10311): fixture import by an adb-staged file plus the app's own deep link, this run and the synthetic fixture only. Rows are owed unless the device-track section of the PR says otherwise. Fixture: heavy1462 (seed 1462, #1462 generator) and an allocation card (triggerlua onInput building ~64 MiB of Lua strings). Instruments and row definitions: `Agents/stages/1651/PLAN.md` Q11. Findings go to a Findings file; the issue stays open.
