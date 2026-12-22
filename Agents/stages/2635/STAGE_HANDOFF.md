# Stage handoff: #2635 (keycache)

- Change: `ModelGridPicker` gates on `source.keyUnavailable()` (`slotKeyTemporarilyUnavailable`). While a wrapped key is unreadable it reads and fills no list cache, starts no list request, shows `vaultKeyTemporarilyUnavailableHint`, and starts one key retry (`retrySlotKey`, untracked, errors dropped) per effect run. The list loads at once when the key becomes readable.
- Decisions: MC-14935, MC-14936 in `Agents/mc/keycache.md`. Plan: `PLAN.md`, `PLAN-r2.md` here (Gate 1: round 1 REJECT F1/F2, round 2 EDITORIAL).
- Files: modelGrid.ts, modelGridSources.ts, slotEditor.ts, ModelGridPicker.svelte, plus tests (picker unit, new vaultKey integration, sources, new slotEditor.retry).
- Evidence: red on origin/main for T1-T4, T9 hint and T10; mutants M1-M5, M7-M10 die (M6 not run; M11 dropped); targeted suites green (34 files, 374 tests); svelte-check 0 errors. Gate 2: fresh opus-reviewer [APPROVE] with 3 editorial notes (MC-14936 kind fixed, plan stale lines fixed, integration-test header overstates which modules are replaced: left as is).
- Unresolved: none. No device rows (no UI layout change beyond one hint line). Next stage: none.
