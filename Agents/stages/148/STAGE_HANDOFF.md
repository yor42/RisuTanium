# #148 STAGE_HANDOFF: build stage B1b

Completed: stage B1b PR (branch `claude/148-b1b`, `Refs #148`): restore points (`restorePresetPoint`), the `beforeActiveSlotOverwrite` hook, the Studio preset open-form gate and the strict `beforeImport` batch in the settings `.rtb` merge. Records: `Agents/mc/148-b1b.md` (MC-6170..6172; MC-5993..5999 stay unused). Plan: designer file plan r5 (`%TEMP%\risu-148b1b\b1b-plan.md`, scratch); Gate 1 r1 `[REJECT]` (S1 import set missed top-level working fields without a selection), r2 `[EDITORIAL]`; Gate 2 r1 (opus-reviewer) `[EDITORIAL]`, E1-E4 known limitations.

## What B1b built

- `presetKeep/adapter.ts`: `capture` takes `strict` (strict durability).
- `storage/presetSlotSync.svelte.ts`: visit flag (`visitHasChange`, `takeVisitFirstChange`, `releaseVisitFirstChange`, `noteActiveSlotOverwrite`, `rebaselineActivePreset`).
- `storage/presetOverwriteHook.ts` (leaf registry) and the call in `saveCurrentPreset`'s REPLACE branch (`database.svelte.ts`); `presetKeep/overwriteHook.ts` registers from `globalApi.svelte.ts`, skipping ids in `presetKeep/deleting.ts`'s being-deleted set.
- `presetKeep/restorePoint.ts restorePresetPoint(pid, n)`: flush after the last await (E16), one strict capture protecting point `n`, slot written after the commit and saved, `setPreset` + `rebaselineActivePreset` for the active preset. No UI caller yet (stage C).
- `studio/edit/openPresetForm.svelte.ts` plus `presetTarget.ts` gating and two `StudioDetail.svelte` effects: a restore withdraws the open preset form.
- `presetKeep/importCapture.ts` and `drive/rtbSettingsRestore.ts`: strict `beforeImport` batch; MC-5991 confirm on failure.
- `src/lang/en.ts` plus 7 locales: `presetImportPointsFailed`, `studioPresetRestored`.

## Unresolved, for B2 / C

- B2: the save-pass hand-out put (until then a writing pass takes the visit flag without a point, MC-6172); revisit the `overwritten` precision (Gate 2 E1); Studio non-active firstChange and its clear on restore; quiet timers.
- Optional test tightening from Gate 2: R8 set-only M16 variant (E2), R15 microtask-only drain (E3), R11c row name (E4).
- C: UI callers for `restorePresetPoint` and `restoreFromTrash`; `presetRestoreFailed` copy; the selection clears after a restore (confirm when C designs the UI). Korean strings of B1b are translator proposals.

## Device rows (MC-2713)

- D2 (edit cost on a 1 MB-class list): B1b adds no capture inside the save pass; the measured row belongs to B2's hand-out put.
- D3 (restore on the active preset with a locked group): needs stage C's UI to run on device.
- D5 (settings `.rtb` merge then restore its point): the merge half is B1b's; restore needs stage C.

## Instructions for B2

Read PLAN.md (3.2, row B2), this file, `Agents/mc/148-b1b.md`. Build on the visit flag exports and `capture({ strict })`. B2 starts only after the maintainer is asked (MC-3621).

## Earlier stages

Plan: PR #1070. Stage A: PR #1078 (`Agents/mc/148-stage-a.md`). B1a: `Agents/mc/148-b1.md`.
