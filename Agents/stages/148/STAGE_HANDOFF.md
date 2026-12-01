# #148 STAGE_HANDOFF: build stage B2

Completed: stage B2 PR (branch `claude/148-b2`, `Refs #148`): automatic captures. Records: `Agents/mc/148-b2.md` (MC-6290..6292; MC-6293..6299 stay unused). Plan: designer plan r3 (`%TEMP%\risu-148b2\b2-plan.md`, scratch); Gate 1 (opus-reviewer) r1 `[REJECT]` (S1 two mutants not killed, S2 cold-path clone untested, S3 switch hook outgoing id from list position), r2 `[REJECT]` (N1-N3, test design only; mechanism judged sound), r3 `[EDITORIAL]` (F1-F5, carried as the implementation checklist); Gate 2 r1 (opus-reviewer) `[EDITORIAL]` (E1 newline fixed, E2 record wording fixed, E3 and E4 known limitations).

## What B2 built

- `presetSlotSync.svelte.ts`: `setActiveSlotWriteHandler`; the first writing pass of a visit hands out its pre-write `slotPlain` and starts one non-strict capture in its own try/catch, not awaited (closes MC-6172); later passes only re-arm quiet. `activeVisitId()`. `noteActiveSlotOverwrite` sets `overwritten` only while a visit token is held (B1b Gate 2 E1).
- `presetKeep/autoCapture.ts`, `presetKeep/autoState.ts`: warm/cold store path (generation counter), Studio non-active firstChange from `presetAdapter.write` (`presetTarget.ts`, one call), one 10-minute quiet timer per preset id (pre-edit point first when the visit flag is free), switch handler (outgoing and incoming cancelled; a self-tap keeps quiet, MC-6290), cancel on delete and on a successful restore.
- `storage/presetOverwriteHook.ts`: leaf registry also holds the Studio write and `changeToPreset` switch hooks; `database.svelte.ts` calls `presetSwitching` (one call).
- `presetKeep/core.ts`, `idb.ts`, `memory.ts`, `adapter.ts`: equality skip (`skipIfSame`) for automatic entries, judged by a second read phase inside the same transaction; `beforeRestore`, `manual`, `beforeImport` never skipped. Layout and bytes unchanged.

## Unresolved, for C

- Gate 2 E3: no row pins "a failed restore leaves the quiet timer pending" (mutant MX3 survives; not data loss). Optional guard row.
- Gate 2 E4: the Studio handler's private copy runs outside `untrack`; no reactive caller exists. Optional hardening.
- MC-6291: a pending quiet point is memory-only; a kill or reload within 10 minutes of the last edit loses it (the edit is saved).
- C as before: UI callers for `restorePresetPoint` and `restoreFromTrash`, `presetRestoreFailed` copy, strings in 8 locales.

## Device rows (MC-2713)

- D2 (edit on a 1 MB-class list) is now owed by B2: debug APK with `VITE_RISU_MEASURE=1` from the B2 head and from `5b32d46c3`, same Note 9, `pm clear` between runs, synthetic 1 MB-class active preset; 20 mainPrompt edits and saves; CDP longtask count and total, per-pass slot sync ms, first-pass hand-out cost against the median later pass, `risuPresetKeep` holds exactly one firstChange. Report-only; fails only if the longtask count exceeds the base build's.
- D3, D5 still need stage C's UI.

## Instructions for C

Read PLAN.md (5, 6, 8 row C), this file, `Agents/mc/148-b2.md`. C starts only after the maintainer is asked (MC-3621).

## Earlier: stage B1b handoff

Completed: stage B1b PR (branch `claude/148-b1b`, `Refs #148`): restore points (`restorePresetPoint`), the `beforeActiveSlotOverwrite` hook, the Studio preset open-form gate and the strict `beforeImport` batch in the settings `.rtb` merge. Records: `Agents/mc/148-b1b.md` (MC-6170..6172; MC-5993..5999 stay unused). Plan: designer file plan r5 (`%TEMP%\risu-148b1b\b1b-plan.md`, scratch); Gate 1 r1 `[REJECT]` (S1 import set missed top-level working fields without a selection), r2 `[EDITORIAL]`; Gate 2 r1 (opus-reviewer) `[EDITORIAL]`, E1-E4 known limitations.

### What B1b built

- `presetKeep/adapter.ts`: `capture` takes `strict` (strict durability).
- `storage/presetSlotSync.svelte.ts`: visit flag (`visitHasChange`, `takeVisitFirstChange`, `releaseVisitFirstChange`, `noteActiveSlotOverwrite`, `rebaselineActivePreset`).
- `storage/presetOverwriteHook.ts` (leaf registry) and the call in `saveCurrentPreset`'s REPLACE branch (`database.svelte.ts`); `presetKeep/overwriteHook.ts` registers from `globalApi.svelte.ts`, skipping ids in `presetKeep/deleting.ts`'s being-deleted set.
- `presetKeep/restorePoint.ts restorePresetPoint(pid, n)`: flush after the last await (E16), one strict capture protecting point `n`, slot written after the commit and saved, `setPreset` + `rebaselineActivePreset` for the active preset. No UI caller yet (stage C).
- `studio/edit/openPresetForm.svelte.ts` plus `presetTarget.ts` gating and two `StudioDetail.svelte` effects: a restore withdraws the open preset form.
- `presetKeep/importCapture.ts` and `drive/rtbSettingsRestore.ts`: strict `beforeImport` batch; MC-5991 confirm on failure.
- `src/lang/en.ts` plus 7 locales: `presetImportPointsFailed`, `studioPresetRestored`.

### Unresolved, for B2 / C

- B2: the save-pass hand-out put (until then a writing pass takes the visit flag without a point, MC-6172); revisit the `overwritten` precision (Gate 2 E1); Studio non-active firstChange and its clear on restore; quiet timers.
- Optional test tightening from Gate 2: R8 set-only M16 variant (E2), R15 microtask-only drain (E3), R11c row name (E4).
- C: UI callers for `restorePresetPoint` and `restoreFromTrash`; `presetRestoreFailed` copy; the selection clears after a restore (confirm when C designs the UI). Korean strings of B1b are translator proposals.

### Device rows (MC-2713)

- D2 (edit cost on a 1 MB-class list): B1b adds no capture inside the save pass; the measured row belongs to B2's hand-out put.
- D3 (restore on the active preset with a locked group): needs stage C's UI to run on device.
- D5 (settings `.rtb` merge then restore its point): the merge half is B1b's; restore needs stage C.

### Instructions for B2

Read PLAN.md (3.2, row B2), this file, `Agents/mc/148-b1b.md`. Build on the visit flag exports and `capture({ strict })`. B2 starts only after the maintainer is asked (MC-3621).

### Earlier stages

Plan: PR #1070. Stage A: PR #1078 (`Agents/mc/148-stage-a.md`). B1a: `Agents/mc/148-b1.md`.
