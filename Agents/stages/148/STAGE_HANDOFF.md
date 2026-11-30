# #148 STAGE_HANDOFF: build stage A

Completed: stage A PR (branch `claude/148-stage-a`, `Refs #148`): the `presetKeep` device-local store under `src/ts/storage/presetKeep/` and the launch purge hook. Records: `Agents/mc/148-stage-a.md` (MC-5860..5863; MC-5864..5869 unused).

## What stage A built

- `layout.ts`: the frozen layout of PLAN 3.1. IndexedDB database `risuPresetKeep` version 1, store `records`, keys `v1/hdr`, `v1/idx`, `v1/pt/<encodeURIComponent(pid)>/<n>`, `v1/del/<encodeURIComponent(pid)>`, JSON string values. The golden test `tests/layout.golden.test.ts` pins keys and bytes. No name clash with any other IndexedDB or localforage database in `src`; the removed OPFS/IndexedDB byte store (#509, #542) is neither read nor touched.
- `fieldClass.ts`: a `satisfies Record<keyof botPreset, ...>` table (`pnpm check` fails on an unclassified field); `blankPresetSecrets` = `stripShareSecrets(clone, 'botPreset')`; `snapshotPreset` clones, then blanks.
- `core.ts`: pure planners (capture with eviction and a protected-point list, trash, restore stamp, delete markers, purge, delete point) and pure reads (`listedMarkers`, `pointsOf`, `deletedDaysAgo`, `liveIdSet`).
- `adapter.ts`: `createPresetKeepStore(backend)`. Each op is one readwrite transaction; snapshots are cloned, blanked and serialized at op entry (MC-5860).
- `idb.ts`: IndexedDB backend; `getPresetKeepStore()` answers `null`, never throws, when IndexedDB is absent, refused, a higher version or evicted (the D4 degrade path).
- `memory.ts`: memory double with FIFO runs and a hold hook (holds a run before its reads, for B1's R4c).
- `bootPurge.ts` and one line in `src/ts/globalApi.svelte.ts` after the `$effect.root` holding `watchActivePreset()`: a `setTimeout` that imports `bootPurge`, which waits for a frame and a timer, checks L1 and purges. It is non-throwing by construction and silent when the store is absent (MC-5863).

## Decisions (records in `Agents/mc/148-stage-a.md`)

MC-5860 snapshot at op entry; MC-5861 registry walker for secrets; MC-5862 unreadable header/index refuses writes, unknown rows carried, v>1 values never overwritten but removable by policy; MC-5863 absent store silent at launch. MC-5765 (Studio per-row Restore points entry) was kept by the maintainer on 2026-11-30 (stage C).

## Changed files

New: `src/ts/storage/presetKeep/{layout,fieldClass,core,adapter,idb,memory,bootPurge}.ts`, `src/ts/storage/presetKeep/tests/{layout.golden,fieldClass,core,idb,bootPurge}.test.ts`, `Agents/mc/148-stage-a.md`. Edited: `src/ts/globalApi.svelte.ts` (one line), this file.

## Test results

- `src/ts/storage/presetKeep` suite: 5 files, 68 tests pass (vitest 4.1.12, fake-indexeddb, memory double).
- Targeted save-loop suites `src/ts/storage/tests/store2/savePassCompat.test.ts` and `saveLoopNetYield.test.ts`: 56 tests pass with the boot hook in place.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 5 warnings that main already has.
- Mutants, run in a scratch worktree only: 19 of 19 killed (M1, M3, M13, M14, M17, M19, M20, M22 of PLAN section 7, plus A1-A11 of the file plan); Gate 2 reviewer mutants R1-R5 and R11 killed after remediation.
- Gate 1: round 1 `[REJECT]` (S1 snapshot timing, S2 registry blanking), round 2 `[EDITORIAL]`. Gate 2 (opus-reviewer): round 1 `[REJECT]` (F1, F2: test gaps; code correct), round 2 `[EDITORIAL]`.
- No local full run (CI covers it).

## Device rows (MC-2713)

- D4 (IndexedDB unavailable shows "cannot be recovered"): owed by B1, which adds the visible line. Stage A's part, `getPresetKeepStore()` answering `null` without a throw and a launch that still saves, is covered by `idb.test.ts` and `bootPurge.test.ts`; no device run in stage A (no UI).
- D1, D2, D3, D5: not stage A's (B1, B2).

## Unresolved, for B1

- Durability (Gate 2 F7, UNCERTAIN): transactions use the default durability; recent Chromium may default to relaxed, firing `complete` before an fsync. B1 decides whether `trash` (L2: commit, then splice) needs `{ durability: 'strict' }`; `KeepBackend.run` can take it as an option.
- An `open` that never fires an event stays pending: B1's delete confirm races `getPresetKeepStore()` against its own timeout (Gate 1 E3).
- Restore keeps current secret values by registry path (the `stripShareSecrets` paths), not by field class (Gate 1 N3).
- B2's equality skip reads outside the transaction (`readIndex` + `readPoint` of the newest point); a race can only yield a duplicate, never a loss (Gate 1 E2).
- Gate 2 round 2 N1 (known limitation): `stampRestore` is not `async`, so a preset id that `encodeURIComponent` refuses (a lone surrogate, possible only from a crafted import) throws at the call instead of rejecting; `trash` and `capture` reject for such an id, so no marker for it can exist. B1 treats any `trash` rejection as "not recoverable, do not splice" and may mark `stampRestore` `async` when it touches the adapter.
- G3 (`.bin`/`.rtb` unchanged) is owed by B1, which touches the settings merge.

## Instructions for B1

Read PLAN.md (3.2-3.4, 3.6, section 8 row B1) and this file; build on `getPresetKeepStore()`, `capture(entries, {now, liveIds, protect})`, `trash`, `stampRestore`, `deleteMarkers`, `readPoint`, `readIndex` without changing the frozen layout (any layout change is a format change under MC-350). Use `memory.ts` for the R4c hold tests. Files still shared with other work: `database.svelte.ts`, `presetSlotSync.svelte.ts`, `botpreset.svelte`, `presetListActions.ts`, `presetTarget.ts`, `rtbSettingsRestore.ts`, `StudioDetail.svelte`, `src/lang/*`. B1 starts only after the maintainer is asked (MC-3621).

## Earlier stage

Plan stage: PR #1070 merged (PLAN.md r6, `Agents/mc/148.md` MC-5760..5769).
