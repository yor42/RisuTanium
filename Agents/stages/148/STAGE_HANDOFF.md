# #148 STAGE_HANDOFF: build stage B1a

Completed: stage B1a PR (branch `claude/148-stage-b1`, `Refs #148`): deleting a preset keeps it in Recently Deleted (device store) on both delete paths, and `restoreFromTrash` brings it back. The maintainer split B1 into B1a and B1b (MC-5990). Records: `Agents/mc/148-b1.md` (MC-5990..5992; MC-5993..5999 unused, kept for B1b). Plan: designer file plan r3 (`%TEMP%\risu-148b1\b1-plan.md`, scratch; its B1b section is the starting point for B1b and must be re-read against the repository, not trusted).

## What B1a built

- `presetKeep/adapter.ts`, `idb.ts`, `memory.ts`: `KeepBackend.run` takes `{ durability }`; `trash` runs strict; `stampRestore` is `async`. Layout unchanged (golden passes).
- `presetKeep/deleteFlow.ts`: `KEEP_OPEN_TIMEOUT_MS` (2000), `keepStoreWithin`, `deleteConfirmText`, `resolveKeepTarget`, `keepThenDelete` (snapshot thunk called synchronously right before `trash`; remove runs under `withDeleteSkip` after the commit or after the permanent-loss confirm).
- `presetKeep/deleting.ts`: `withDeleteSkip` / the being-deleted id set B1b's overwrite hook reads.
- `presetKeep/trashRestore.ts`: `restoreFromTrash(pid)` (PLAN 3.4 L4); no UI caller yet (stage C).
- `lib/Setting/botpreset.svelte` and `studio/presetListActions.ts` `deletePresetById`: both delete paths go through `keepThenDelete`; only the id crosses an await.
- `src/lang/en.ts` plus 7 locales: `presetDeleteUnrecoverable`, `presetDeleteStoreFailed`.

## Test results

- Targeted: `src/ts/storage/presetKeep`, `src/lib/Setting/botpreset*`, `src/ts/studio/presetListActions*`: 20 files, 210 tests pass.
- Repo-wide scan, G3 and locale set (themePack, src/lang incl. localeParity, StudioPresetAdvancedForm.provider, fieldRegistry, settingLabelKeys, serviceKeyScan, focusRingSweep, androidBoundary.producers, drive rtb and bin goldens, savePassCompat and others): 190 files, 7850 tests pass, 2 skipped.
- `pnpm check` (8 GB heap): 0 errors, 5 warnings that main already has.
- Mutants (scratch only): 15 of 15 B1a mutants killed; Gate 2 reviewer mutants killed.
- Gate 1: r1 `[REJECT]` (S1 withdraw vs form flush, B1b; S2 post-await re-resolution untested), r2 `[REJECT]` (S3 delete snapshot from the tap-time object), r3 `[EDITORIAL]`. Gate 2 (opus-reviewer) round 1 `[EDITORIAL]`: E1 test name fixed; E2 known limitation.

## Device rows (MC-2713)

- D1 (delete in classic and in Studio, force-stop, relaunch; the marker survives): the delete half is B1a's; restore needs stage C's UI, so the full row runs after C.
- D4 (IndexedDB unavailable shows "cannot be recovered"): B1a's; runnable now.
- D2, D3, D5: B1b / B2.

## Unresolved, for B1b

- Gate 1 round 3 E16: restore's entry flush comes before the store waits, so held Studio text typed during those waits is in no point; fix the wording or move the flush.
- Overlap: `presetTarget.ts`, `StudioDetail.svelte` and `src/lang/*` with #706 stage e; compare with its branch before coding.
- Durability: B1b's `beforeRestore` and `beforeImport` captures run strict (`capture` gains the option); MC-5991 governs the import failure confirm.

## Instructions for B1b

Read PLAN.md (3.2, 3.3, 3.6, row B1), this file, `Agents/mc/148-b1.md` and the B1b section of the designer plan (regenerate it if the scratch file is gone). Build on `keepStoreWithin`, `withDeleteSkip`/the being-deleted set and the strict option. B1b starts only after the maintainer is asked (MC-3621). B2 and C follow as in PLAN section 8.

## Earlier stages

Plan: PR #1070. Stage A: PR #1078 (`Agents/mc/148-stage-a.md`).
