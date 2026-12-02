# #745 stage A handoff: row Remove for unreadable trigger rows

Date: 2026-12-02. Session: the #745 stage A session. Base: origin/main `1f184a026`. Branch `claude/745-a`. PR: the stage A PR (`Refs #745`; the issue stays open for stage B and SC-11). Plan: `PLAN.md` Stage A (r3, with r2/r1 where it says so), accepted at Gate 1 round 2.

## Completed in this stage

- `buildUnreadableRemove(index, expected)` in `src/ts/studio/edit/triggerOps.ts`. It returns a `RepairOp` (a `TriggerOp` plus `landedSpan()`); `makeOp` now returns `RepairOp` for every builder, and only the repair sets a span (others report null).
  - Strict ref: integer index in range and exact `canonicalJson` match, else `changedElsewhere`; an editor-readable row is `notAllowed`; a non-array list is `unreadable` (T1).
  - Span table on `modeOfRows(rows)` at build time: non-object rows `nonEntry` untagged; `v2` mode index ≥ 1 tagged `v2`, row 0 untagged; `v1` mode tagged `v1` at every index (a non-object row 0 reads `v1`, the F7 note); `lua`/legacy untagged (MC-6704).
  - Returns `Built` directly: no `finish`/`keepMode` (T3 exemption, MC-6702), no last-event rule (MC-6705).
- Remove button `data-part="studio-scripts-unreadable-remove"` (with `data-index`) in four places: (a) the whole-list unreadable body, (b) the interim V1 body, (c) the V2 inert event row, (d) the Lua and legacy bodies (`StudioScriptsRows` with `start={1}` and `unreadableOnly`). `StudioScriptsRows` gained `editable`, `onremove`, `unreadableOnly`. The form's `run(op, options?)` passes `{reportStep}` to `objEdit`; `StudioTriggerEvents`' `run` prop widened and gained `onrepair(op, result, row)`.
- `postRepairToast(toasts, owner, op, result, liveAfter, row)`, exported from `StudioScriptsForm.svelte`'s module script, is the one toast helper for all four places ((c) reaches it through `onrepair`). Restore iff a tagged item landed and `liveSpanOf(liveAfter) === op.landedSpan()`, else step Undo; `liveAfter` is the form's rows read after landing.
- Mode group (`data-part="studio-scripts-mode"`) got `tabindex="-1"` as the focus fallback.
- en keys `studioScriptsUnreadableRemove`, `studioScriptsUnreadableRemoveName`, `studioScriptsRowRemoved`, `studioScriptsRowRestored`, plus the 7 locales (translator). Korean values are the plan's proposals, provisional until the maintainer words them:
  - `제거`; `${n}번 항목 제거`; `"${name}" 제거함`; `트리거 복원함`.
- `SCRIPTS_SPEC.md`: 3.11, 4.3 T3 (third exempt plan, its precondition the strict ref) and the span table with the MC-6704 cells and the F7 note, E-a/E-a′, section 8 census (+1 part), sections 9 and 9.1 rows, the MC-6705 last-event note, the MC-6706 toast rule.
- Parts guard `StudioScriptsForm.parts.test.ts`: 64 → 65 names.

## Gates and tests

- Coder: the native `sonnet-coder` on Sonnet. The stage table named an Opus coder, but the workflow controller routes `sonnet-coder` to Sonnet only (Opus is reachable only through review roles with a critical contract), so the Opus review was kept at Gate 2.
- Gate 2 (fresh `opus-reviewer`, contract `persisted-read-write-gc`): [REJECT] on test coverage only (F1 drag-abort row missing, F2 two S12′/RA16 cells untested, F3/F4 wording, F5 `.bin` row). The implementation was found correct on all six contracts. `stage-a/gate2-result.md`.
- Remediation (fresh coder, tests and spec only): `stage-a/remed-result.md`. Re-check (fresh `adversarial-reviewer`): [APPROVE], no findings. `stage-a/recheck-result.md`. Reject streak: one.
- Tests: new `triggerOps.repair.test.ts`, `triggerOps.repair.svelte.test.ts`, `StudioScriptsForm.repair.svelte.test.ts`, `StudioTriggerEvents.repair.drag.svelte.test.ts`; additions to `StudioTriggerEvents.svelte.test.ts`, `StudioScriptsForm.bin.svelte.test.ts` (RA12), the parts test and two helpers. Targeted run after remediation: 8 files, 198 passed.
- RA0 (service-level compatibility guard, character and module) passes on the base: stage A needed no history-core change. The R-class rows fail on the base (`stage-a/coder-result.md`).
- Mutants MA1-MA18 killed (coder); Gate 2 mutants G1, G4, G6 killed after remediation.
- Source-scan set before push (localeParity, areaParts, StudioPresetAdvancedForm provider, fieldRegistry files, every `readFileSync` test file): 171 files, 6224 passed, 4 skipped. `pnpm check` (8 GB heap): exit 0.
- No history-core file and no `studioToasts.ts` change.

## Known limitations (PR lines)

- KL1: a row with no JSON form shows no Remove (unreachable from stored data).
- KL2: a tagged item removed from the whole-list body at index ≥ 1 while row 0 is still damaged is listed in Recently deleted, but its Restore is refused until row 0 is repaired; its toast offers Undo.
- No focus assertion in the V2 list (c): jsdom cannot lay out the windowed list (the existing `deleteEvents` focus has the same limit). Selection and checks dropped are asserted.
- RA16 has no loading-phase banner case (re-check EDITORIAL; the test name claims only the read-only copy).

## Leftovers

- O5 (`postDeleted` hard-codes `failedText` = "Couldn't restore the first message." for every caller: greetings, lore, regex, V2 events and now the repair toast): **file it** as a Tier 1 follow-up in `studioToasts.ts` (take the failed text from the caller, as `restoredText` already is). Not fixed here: `studioToasts.ts` is outside stage A.
- Korean wording of the 4 keys: the maintainer's.

## What the next stages need

- SC-11 (#708 V1 editor): its body replaces (b). Keep calling `buildUnreadableRemove(index, row)` with the live row as `expected`, through `run(op, {reportStep: true})`, and `postRepairToast(toasts, owner, op, result, rows, row)` with the rows read after landing; keep the part name `studio-scripts-unreadable-remove`, `data-index`, the `studioScriptsUnreadableRemoveName(index + 1)` accessible name and `disabled`/`aria-disabled` from `editable`. The RA15′ (b) rows and RA9/RA16 (b) rows in `StudioScriptsForm.repair.svelte.test.ts` are the guards to keep green.
- Stage B: shares `StudioScriptsForm.svelte` (Reset button, `run` already takes `{reportStep}`) and `en.ts`/locales. `RepairOp`/`landedSpan` is stage A's; `buildListReset` can return a plain `TriggerOp`. Before its coder starts, run O1 (PLAN.md Open items).
- Device rows: none.
