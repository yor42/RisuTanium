# #148 STAGE_HANDOFF: build stage C (last stage)

Completed: stage C PR (branch `claude/148-c`, `Closes #148`, MC-6434): the UI for restore points and Recently deleted. Records: `Agents/mc/148-c.md` (MC-6430..6434; MC-6435..6439 stay unused). Plan: designer plan r2 (`%TEMP%\risu-148c\c-plan.md`, scratch); grill (`grill-1.md`); Gate 1 (opus-reviewer) r1 `[REJECT]` (S1 confirm and cancel rows for Delete point, Delete permanently and Empty; S2 the pinned classic part outline), r2 `[EDITORIAL]` (F1-F6, carried as the implementation checklist); Gate 2 (opus-reviewer) r1 `[REJECT]` (S1 "Delete permanently" removes only the chosen preset, unguarded; S2 the reorder test kept P1 at its index; both test-only, no app-code defect), remediated test-only, then re-checked (see the PR).

## What C built

- `presetKeep/view.ts`: pure view model (point rows newest first, kind labels with a generic label for an unknown kind, trash rows with "Deleted N days ago" clamped at 0, failure-reason to notice tables).
- `presetKeep/listActions.ts`: point list read, manual capture (`manual`, strict, always stored, MC-6432; on the active preset it takes the visit's first change first and frees it on failure), restore and delete point with confirms (MC-6430), list-open purge only after load (L1), Delete permanently and Empty (L5: confirm, then the listed set recomputed synchronously, one `deleteMarkers`).
- `presetKeep/adapter.ts`: read-only `readMarkerNames` (index rows hold no names); no layout, key or transaction change.
- `src/lib/UI/PresetKeep/PresetRestorePointsSheet.svelte`, `PresetTrashSection.svelte`; hosts `botpreset.svelte` (Restore points on the active row only, MC-6431; the section in list mode only) and `StudioPresetListSheet.svelte`/`StudioPresetRow.svelte` (per-row Restore points for every preset, MC-5765 kept; a Recently deleted section). The device-only note is one line per list (MC-6433).
- B2 carries: E3 guard row (a failed restore keeps the quiet timer pending) and E4 (`studioHandler` copy inside `untrack`).
- 33 `en.ts` keys plus 7 locales (translator; Korean are proposals, see the PR body).

## Known limitations

- Restore points are also removed by capture eviction, `deleteMarkers` and purge, not only by Delete point (Gate 1 F1).
- A re-mount resets the per-surface `busy` flag; a double action then only repeats a harmless outcome (F6).
- A marker value this build cannot read is listed as "Unnamed preset"; its Restore answers the newer-version notice; deleting it follows L5 (plan risk 7).
- The restore-points sheet does not follow automatic points taken while it is open; every action re-reads.
- A section closed by Back keeps its old status line until the next read lands (Gate 2 E5, cosmetic).

## Device rows (MC-2713), owed after merge (MC-6434: a failing row opens a follow-up issue)

- D1 delete in classic and Studio, force-stop, relaunch, restore from Recently deleted; restore, then force-stop before a save and relaunch (the entry is listed again).
- D2 as written in the B2 section below (owed by B2).
- D3 restore a point on the active preset with a locked group: the slot takes the locked values, the working copy keeps its locked groups (#149).
- D4 IndexedDB unavailable: the delete confirm shows the "cannot be recovered" line and the lists show the unavailable notice.
- D5 settings `.rtb` merge with a same-id preset, then restore its `Before import` point from the Restore points sheet.

## Instructions after C

None: #148 is complete when this PR merges. Lane A queues D1-D5.

## Earlier: stage B2 handoff

Completed: stage B2 PR (branch `claude/148-b2`, `Refs #148`): automatic captures. Records: `Agents/mc/148-b2.md` (MC-6290..6292; MC-6293..6299 stay unused). Plan: designer plan r3 (`%TEMP%\risu-148b2\b2-plan.md`, scratch); Gate 1 (opus-reviewer) r1 `[REJECT]` (S1 two mutants not killed, S2 cold-path clone untested, S3 switch hook outgoing id from list position), r2 `[REJECT]` (N1-N3, test design only; mechanism judged sound), r3 `[EDITORIAL]` (F1-F5, carried as the implementation checklist); Gate 2 r1 (opus-reviewer) `[EDITORIAL]` (E1 newline fixed, E2 record wording fixed, E3 and E4 known limitations).

### What B2 built

- `presetSlotSync.svelte.ts`: `setActiveSlotWriteHandler`; the first writing pass of a visit hands out its pre-write `slotPlain` and starts one non-strict capture in its own try/catch, not awaited (closes MC-6172); later passes only re-arm quiet. `activeVisitId()`. `noteActiveSlotOverwrite` sets `overwritten` only while a visit token is held (B1b Gate 2 E1).
- `presetKeep/autoCapture.ts`, `presetKeep/autoState.ts`: warm/cold store path (generation counter), Studio non-active firstChange from `presetAdapter.write` (`presetTarget.ts`, one call), one 10-minute quiet timer per preset id (pre-edit point first when the visit flag is free), switch handler (outgoing and incoming cancelled; a self-tap keeps quiet, MC-6290), cancel on delete and on a successful restore.
- `storage/presetOverwriteHook.ts`: leaf registry also holds the Studio write and `changeToPreset` switch hooks; `database.svelte.ts` calls `presetSwitching` (one call).
- `presetKeep/core.ts`, `idb.ts`, `memory.ts`, `adapter.ts`: equality skip (`skipIfSame`) for automatic entries, judged by a second read phase inside the same transaction; `beforeRestore`, `manual`, `beforeImport` never skipped. Layout and bytes unchanged.

### Unresolved, for C

- Gate 2 E3: no row pins "a failed restore leaves the quiet timer pending" (mutant MX3 survives; not data loss). Optional guard row.
- Gate 2 E4: the Studio handler's private copy runs outside `untrack`; no reactive caller exists. Optional hardening.
- MC-6291: a pending quiet point is memory-only; a kill or reload within 10 minutes of the last edit loses it (the edit is saved).
- C as before: UI callers for `restorePresetPoint` and `restoreFromTrash`, `presetRestoreFailed` copy, strings in 8 locales.

### Device rows (MC-2713)

- D2 (edit on a 1 MB-class list) is now owed by B2: debug APK with `VITE_RISU_MEASURE=1` from the B2 head and from `5b32d46c3`, same Note 9, `pm clear` between runs, synthetic 1 MB-class active preset; 20 mainPrompt edits and saves; CDP longtask count and total, per-pass slot sync ms, first-pass hand-out cost against the median later pass, `risuPresetKeep` holds exactly one firstChange. Report-only; fails only if the longtask count exceeds the base build's.
- D3, D5 still need stage C's UI.

### Instructions for C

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
