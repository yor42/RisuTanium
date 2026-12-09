# #1629 (T5 of #1619) stage handoff: boot pass trim

Date 2026-12-09. Base origin/main eaa0d42a1. Branch `claude/1629-t5`, PR "Closes #1629". The PR number, head SHA, Gate 2 verdict and device rows are in the PR body; this file holds what the next stage (T6, #1630) needs.

## Completed
- Plan: `PLAN.md` (v4). Gate 1: rounds 1-3 [REJECT], then an advisor escalation (three-reject rule), maintainer decision MC-9842, and round 4 [EDITORIAL]. The verdict reports are in the session scratch folder (`%TEMP%\risu-1629\gate1-r1..r4.md`, `advisor.md`), not in the repository. The dispositions are in PLAN.md.
- Maintainer decisions: MC-9840 (the import deferral is dropped as measured-not-worth-it), MC-9841 (MEASURE-only start-path marks), MC-9842 (no re-run of repairs for plugin-load writes). All three are in `Agents/mc/1619-t5.md`.

## What changed (architecture)
- `src/ts/storage/database.svelte.ts`: `prepareDatabase(data)` is the old `setDatabase` body without the install. It does the fill, the two marks, `changeLanguage` and `migrateConnectionsOnLoad`. `setDatabase` is now `prepareDatabase` followed by `setDatabaseLite`. `prepareDatabase` must never be given an installed (proxied) tree.
- `src/ts/storage/bootRepair.ts` (new): `repairBootDatabase(db, { ask })`. These are the data steps of the old `checkNewFormat`, moved verbatim. It returns `{ purged, questionPending }`.
- `src/ts/process/moduleLorebookRepair.ts`: `repairModuleListLorebooks(db, { ask })`. With `ask: false`, a body that would need the question is left as it is and reported as pending.
- `src/ts/bootstrap.ts`:
  - `installStore2Profile` runs, on the raw tree: `prepareDatabase`, `repairBootDatabase(ask: false)`, `checkCharOrder(tree)`, then the one `setDatabase(tree)`. It returns `{ purged, questionPending }`.
  - At the old `checkNewFormat` position, one of two paths runs:
    - Fast path: `finishBootRepairs(purged)` (the only copy of the three flag takes, the `markBootWrite` and the inlay cleanup queue).
    - Otherwise (a legacy page or a pending lorebook question): `checkNewFormat(installPurged)`, which is today's pass on the live tree.
  - New MEASURE-only marks: `bootRepair-start`/`-end`, `bootRepair-live`, `updateCheck-start`/`-end`, `fullscreen-end`, `pluginAsk-end`, `loadPlugins-end`, `storagePersist-end`.

## Seams for T6 (`previousOfTree` after Home, MC-9722)
- The first save is unchanged: `saveDb()` keeps its place after `loadedStore.set(true)`. T6's wait for `previousOfTree` attaches there, or in the save loop's start. No T5 code sits between `loadedStore.set(true)` and `saveDb()`.
- `previous` is built from the stored bytes, not from the decoded tree (`store2/previousOfTree.ts`). T5's raw-tree repairs therefore do not change the reuse baseline. T6 can move `previousOfTree` out of the boot read without reconciling with the repairs.
- `installStore2Profile` steps 1-4 must stay before the install: nothing may write the raw tree after `setDatabase`.
- Tests to keep green:
  - `src/ts/bootstrap.singlePass.svelte.test.ts` (H-A: the real `loadData`, the real write hook, a real-writer profile, an in-run oracle)
  - `src/ts/storage/tests/store2/bootRepairSinglePass.svelte.test.ts` (H-B: first-save reuse against the oracle-fed run)

  T6's A8b can reuse H-B.
- Device marks: `setDatabase-body-end` and `changeLanguage-end` now also appear inside `bootRepair-*`. Compare the total from `store2-boot-end` to `checkNewFormat-end`, not the per-span T0a values.

## Tests
- T5-1 regression reproducer: red at base eaa0d42a1, run in a detached base worktree with an empty `bootRepair.ts` stub so that the dynamic import resolves. Failure: `expected [ 'root:db', 'top:botPresets', …(54) ] to deeply equal [ 'root:db' ]`. Green on the branch.
- New tests: 10 (H-A 7, H-B 3). Mutants M1, M4, M5, M3a, Mq1, Mq2, M6 and M8 were killed in scratch (test-warrior report). M3b (one dropped take) is killed by the existing `bootstrap.characterIds`, `connectionsBootWrite` and `vertexTokenBootWrite` suites, which now run the fast path.
- Existing boot tests: mock exports and fixture moves only. One guard was retired: the `moduleListRace` null-element guard, because the store2 writer cannot carry a null module. Its coverage stays in `src/ts/process/tests/moduleLorebookRepair.test.ts`. The `packSafeOrder` OR-10a mock now reports a pending question on the install pass, so that its failing step stays after the probe.

## Unresolved / leftovers
- Device row (p0c marks n=5 on a Note 9, MEASURE build, 965-character shelf, no plugins): see the PR body for whether it ran or is owed. The row reports the home-bench paint median next to `loadedStore-set`, because part of the saved time moves into `assignIds` after `loadedStore-set` (PLAN R1).
- Known limitations (PLAN):
  - C2/MC-9842: a plugin write that races `persist()` on a hosted standalone page is not repaired.
  - E6: on the pending-question path, the diagnostic text shows formatversion 5.
- The fallback rate for plugin users is unmeasured.
- Not started: the Android `Trace` half of T0b recommendation 3 (start-path marks in `MainActivity` and the Rust setup).
