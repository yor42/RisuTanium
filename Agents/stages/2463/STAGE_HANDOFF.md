# STAGE_HANDOFF: #2463 resume after a process kill (design and feasibility, docs only)

Refs #2463, #2396, #2111, #2507, #2506, #2545. Base `origin/main` `8262c0059`. Start a build stage only after the maintainer is asked (MC-3621, MC-3622).

## What this stage delivered

- `Agents/stages/2463/DESIGN.md` (r2 plus Gate 1 r2 editorials): what a kill mid-restore leaves today on the native route, rerun cost, why a durable cursor is not built, options E0..E3, and the E1 build design (sections 6-8: stages, invariants, failure scenarios, tests, mutants, device rows).
- `Agents/mc/resume-design.md`: MC-14750..MC-14758 (MC-14759 unused). Lane A folds them.
- No application code.

## Decisions

- Build E1 (#2595): a presence-only marker under `derived/` and a one-time "restore was interrupted" notice reusing `nativeImportReattachDone`; Tauri app only; waits for the F5 (#2507) P7 row to show a correct rerun after a kill (MC-14750, 14754, 14756, 14757, 14758).
- Never: persisted cursor or persisted picker grant (MC-14751); swipe-away keeps copying (MC-14752).
- Build later: confirm-dialog line #2596 (MC-14753); `.bin` import coverage #2597 (MC-14755).

## Gates

- Gate 1 r1 (`opus-reviewer`): [REJECT], 3 substantive (clear placement, boot check coverage and order, reproducers). Senior-advisor: proceed with named changes (presence-only key under `derived/`, choke-point set, owner clear before notices, Tauri-only, gate on correctness). Two maintainer answers followed (MC-14758, MC-14750 wording).
- Gate 1 r2 (fresh `opus-reviewer`): [EDITORIAL], 0 substantive; six editorials applied by the orchestrator.
- Reports (scratch): `%TEMP%\risu-b715\resume-design\g1.md`, `adv1.md`, `g1r2.md`.

## Next stage instructions (#2595)

1. Wait for #2507 P7 (kill at about 40%, relaunch, temp count, re-pick, rerun ends committed with no missing asset).
2. Designer turns sections 6-8 into a plan; Gate 1 by `opus-reviewer` (contracts persisted-read-write-gc, migration); implementation; Gate 2 `opus-reviewer` xhigh. The E1 boot rows need the real `nativeRtbRestoreAtBoot` (the existing reattach-order test mocks it).
3. Coordinate with #2545 (boot restore through native must call the same set and clear) and #2506 F4 (the marker holds no key, link or secret).

## Unresolved

- P7 rerun cost at 450k UNMEASURED; K6 (kill between the commit flip and the clear shows one redundant notice) is an accepted limitation.
