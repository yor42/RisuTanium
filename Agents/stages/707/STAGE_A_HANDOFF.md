# #707 stage a handoff: value kind, list, add/remove/move by buttons, text items, enabling switch

Date: 2026-12-02. Session: #707 stage a ticket session (lane A staging prompt `t707-a`). Branch `claude/707-a`, base origin/main `1f184a026`, rebased before push. PR: `Refs #707` (stages b and c follow; only c closes).

## Gates

- Stage Gate 1 (retention, spec 4.8 / P3), fresh opus-reviewer, contracts save-format, dirty-dependencies, persisted-read-write-gc: **[EDITORIAL]**, `gate1/gate1-a-report-1.md`. Input: the designer's measurement `RETENTION.md`.
  - Decision: **no retention cap**. `MAX_DONE`/`MAX_UNDONE` stay 100 for the preset kind; no history-core change for retention.
  - Measured (PC, i9, best-case lower bound): a 100-item, 2000-char template keeps about 2.4 to 2.8 MiB of history per preset owner at full depth, active or inactive, because Studio's copies share item strings. Mutant M-a7 (a JSON round-trip `cloneValue`) keeps about 41 MiB. T-a6 fails above 12 MiB.
- Gate 2, fresh opus-reviewer each round, same contracts:
  - round 1 **[REJECT]** (`gate2-a-report-1.md`): S1 the switch handler lacked the `presetHasTemplate` re-check and could overwrite an unreadable array with `[]`; S2 test gaps (vacuous T-a1 parse case, T-a5 not killing M-a3, mutants R-2 and R-3 surviving). Fixed, with E3 and E5.
  - round 2 **[EDITORIAL]** (`gate2-a-report-2.md`): S1 and S2 verified fixed at source, each new test red on its mutant. E1 (a test comment) fixed by the session. No substantive finding.

## Architectural decisions and changed files

- `fieldAccess.ts`: `isPromptItemList` (a list the codec can read; `CodecInputError` and `RangeError`, the stack overflow of a cyclic `$state` entry, both read as unreadable per T-F14), `valueMatchesKind`/`typeofKind` cases, `SetValue`, `valuesEqual` deep compare of non-array objects, `cloneValue` element rule.
- `fieldRegistry.ts` (`presetPromptTemplate` row, `editWhenAbsent: false`, presentation `labelKey: 'promptTemplate'`), `historyModel.ts` (`FieldValue` union), `sessionKinds.ts` (preset `setPaths`), `presetFields.ts` (row).
- New `promptTemplateOps.ts`: builders (enable, add, remove, move, retype, set fields), field check, defaults, `createItemAnchor`, `isTextEntry`.
- New `StudioPresetTemplate.svelte` and `StudioPromptItemCard.svelte`; `StudioPresetAdvancedForm.svelte` mounts them and the switch row.
- `presetTarget.ts` and `database.svelte.ts` unchanged. Two `en.ts` keys and the 7 locales.
- Tests: `promptItemListKind.test.ts`, `promptTemplateOps.test.ts`, `ownerHistory.presetTemplate.svelte.test.ts` (T-a2..T-a10 incl. T-a6 and the compatibility round trip), `StudioPresetTemplate.svelte.test.ts` (switch, add, move, remove, T-a11 guard and flush cases, T-a12), and updated registry/closure tests.

## Test results

- Targeted: 504 files, 14977 tests pass (coder run); Gate 2 round 2 reran 11 touched files and an 85-file source-scan and related set, all pass. `svelte-check`: 0 errors, 5 pre-existing warnings.
- Mutants M-a1..M-a20 run scratch-only; all killed except M-a8b (dropping the `presetWriteGated` check in `write()`), which is equivalent because `adapter.resolve` refuses a gated preset first.
- M-a2 and M-a18 memory records: both mutants are killed by value tests; the spec's expected ~20 MiB was not reproduced.

## Spec corrections proposed (spec not edited in this stage, per lane A)

1. 4.8: "100 + 100 steps would be tens of MB" is wrong. Done plus undone is at most 100 per owner, and steps share strings. Record the no-cap decision and the numbers above; P3 becomes MEASURED.
2. T-a6 row: "CG on memory, mutant-backed by M-a7", with the active-preset case through the real slot sync (Gate 1). M-a7 is redefined as the JSON round-trip `cloneValue`.
3. Gate 1 finding 1: a preset switch does not produce fresh strings (`safeStructuredClone` falls back to rfdc on a proxy). The one whole-list `structuredClone` per save pass is the active slot sync, which Studio history never reads for the active preset.
4. Section 3 / 4.4: `LongTextField` has no chip-only switch; the card uses `cbsAssist={false}` (no `{ }` button, macro picker or CBS checker on item text).
5. T-F14 / reader: a cyclic entry on the `$state` DB overflows the stack (`RangeError`), now read as unreadable.
6. T-a7: the bare-`editField` case is not the sole killer of M-a12 (frozen F-b also kills it). M-a8 as written has no equivalent in this design; M-a8a covers the restore-point part.
7. 4.3 (Gate 2 E2): a refused gate write resets the field at once, also during a mid-composition flush, matching the S4 form's `commitLine`; the spec defers it to `compositionend`/`blur`. Data-safe.
8. 4.3 (Gate 2 E6, N3): the anchor is begun and renewed from the displayed item, and the text port's `read` never returns `null`. Both give an extra refusal, never a wrong write.
9. Line 247: move-after-flush needs the live-item rule of the structural flush.

## Known limitations and leftovers

- Add picker is a native `<select>` (plain first), not the sheet/menu of MC-4723 / 4.1: no reusable Studio picker exists. R1 judges it on the phone.
- Stage-b items shipped early (Gate 2 E4): the type select with `templateRetype`, and authornote `defaultText` through a `LongTextField`. Stage b must replace `defaultText` with the single-line composition-gate field and may add the S4 `onDestroy` gate flush to the card (Gate 2 N1).
- Performance (Gate 2 E7, jsdom on the PC): one name keystroke plus render 10.8 to 17.4 ms and mount 5.1 s for 100 items of 2000 chars, since every card re-renders on each keystroke. The service edit alone is about 2.3 ms. R1 and R6 judge the phone.
- Page bound (Gate 1 finding 6): session owners are never evicted, so a page keeps about 2.4 to 2.8 MiB per edited preset with an extreme template.
- The form still shows the classic note and button next to the list (stage c).
- Korean strings are provisional spec proposals, the maintainer's to change: `studioPresetTemplateAddTitle` `항목 추가`, `studioPresetTemplateItemFallback` `항목 ${n}`.
- Process note: the coder made two repository edits through shell commands instead of Write/Edit (five history-core files early on, one unused import later), all inside the granted scope and read by Gate 2.

## Device row owed (R1; not run, lane A queues it)

Note 9 through the device-runner, synthetic data, phone layout:
1. On a synthetic preset with no template, the switch row turns on a template (one tap creates an empty list; undo returns the switch row; the classic fields are untouched).
2. Open the add picker: every type reachable, plain first, cancel writes nothing (native select in this stage). Add one plain item, edit its text, undo three times: each undo is one step; the form returns to the switch row.
3. IME path with GBoard (Korean): with two items, type in card 1's text with the soft keyboard up, then move or remove card 2 by its button: one structural step, and the text stays on card 1. Repeat with card 1's name field.
4. A 100-item synthetic template: scroll, type one character in a name and a text field; judge keystroke delay and the time to open the form.
Targets 44 px. Every typed write under GBoard is a held write.

## Next stage instructions

Stage b (Tier 1, Sonnet, no history-core slot) starts from merged main: remaining per-type fields, type change tests, defaults extraction (`promptItemDefaults.ts`; stage a keeps defaults in `promptTemplateOps.ts`), and the `defaultText` gate above. Read this file, the spec, and the corrections list. Changing `createItemAnchor`, the composition gate, the stage-a builders or a history-core file returns stage b to Tier 2 (spec 7).
