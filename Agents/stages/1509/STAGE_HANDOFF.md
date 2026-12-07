# Stage handoff: #1509 (Perf F7, send-path churn)

Tier 1 (contained logic; no persisted format, no critical contract). Branch `claude/1509-sendchurn`, PR body `Closes #1509`.

## Done
- **(c) Native `structuredClone`.** `src/ts/polyfill.ts` captures the engine's `structuredClone` when the module first runs. `src/main.ts` imports it before `core-js/actual`. Read-back (scratch bundle of `core-js/actual` in Chrome 158.0.8127.108, headless): the global after core-js is not the global before it, so core-js replaces the native clone. `safeStructuredClone` now calls the captured native function and keeps the rfdc fallback on a throw. Other direct `structuredClone` callers still read the global.
- **(b) Trigger copies.** `getLabelledModuleTriggers` (`src/ts/process/modules.ts`) builds a module's labelled copies once and reuses them while the module's trigger list, id, name, `lowLevelAccess` and each trigger's top-level fields are unchanged.
- Tests: `src/ts/polyfill.engineClone.test.ts` (fails before the fix), `src/ts/process/modules.labelledTriggers.test.ts` (RR cases fail before the fix).

## Not done
- **(a) Sanitize only the changed tail per frame.** Sanitizing a partial HTML tail changes the result (unclosed tags, `<risu-style>` decoding), and the streaming row already throttles through `streamingSafe`/`ChatBody` cadence. Left as a known limitation; no allocation number was measured for the alternatives.

## Evidence
- Related vitest folders (process tests, modules, triggers, polyfill, localeParity, areaParts, provider form, fieldRegistry): 7027 passed, 2 failed under load; the three failing files pass when run alone.
- `svelte-check`: the only errors were in the new test (type literal), fixed.

## Owed (lane A)
- Device row: Note 9 send row and pcB B2 allocation sampling for the payoff numbers (not measured here).
