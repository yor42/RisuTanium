STATUS: DONE (stage A implemented; localeParity expected red until the translator writes the 7 locales)

# Stage A coder report, #745 (worktree C:/Projects/RisuAI/.claude/worktrees/745-a, base 1f184a026)

## Summary
Strict-ref repair remove of an unreadable trigger row (`buildUnreadableRemove`), the write-port `reportStep` option used end to end, Remove buttons in four places, one `postRepairToast` helper, four en keys, SCRIPTS_SPEC amendments, tests, mutants, `pnpm check`. History core, studioToasts.ts and every save/plugin contract are untouched. The RA0 compatibility guard passes on the unchanged base, so stage A is not history-core.

## Files changed (all CRLF kept; no git writes)
- src/ts/studio/edit/triggerOps.ts: `RepairOp` (adds `landedSpan`), `Built.span`, `makeOp` returns RepairOp, header comment, `buildUnreadableRemove` (exempt from `finish`/`keepMode`, T3).
- src/lang/en.ts: `studioScriptsUnreadableRemove`, `studioScriptsUnreadableRemoveName(n)`, `studioScriptsRowRemoved(name)`, `studioScriptsRowRestored`. En only.
- src/lib/Studio/StudioScriptsRows.svelte: props `onremove`, `unreadableOnly`; Remove button on inert rows with a JSON form (`data-part=studio-scripts-unreadable-remove`, `data-index`, aria-label with row number, disabled + aria-disabled when not editable).
- src/lib/Studio/StudioScriptsForm.svelte: exported `postRepairToast` (module script), `run(op, options)`, `removeRow`, focus handling, places (a) whole-list, (b) interim V1 body, (d) Lua and legacy bodies (`unreadableOnly`, start=1), `onrepair` wiring for (c); mode group `tabindex=-1`.
- src/lib/Studio/StudioTriggerEvents.svelte: `run` takes options, `onrepair` prop, `removeInert`, Remove button on the inert event row (place (c)).
- src/lib/Studio/StudioScriptsForm.parts.test.ts: new part name; the count 64 -> 65.
- src/lib/Studio/StudioScriptsForm.test-helpers.ts: `makeRig(..., keepDb, onLanded?)`.
- src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers.ts: damaged-row fixtures, all in CARD_LISTS (decoder-checked).
- src/lib/Studio/StudioTriggerEvents.svelte.test.ts: +1 test (Remove per inert event row, selection and checks dropped).
- New: src/ts/studio/edit/tests/triggerOps.repair.test.ts (16 tests), src/ts/studio/edit/tests/triggerOps.repair.svelte.test.ts (34), src/lib/Studio/StudioScriptsForm.repair.svelte.test.ts (31).
- docs/design/studio/SCRIPTS_SPEC.md: 3.11 (Unreadable rows), T3 (three exempt plans, span table with the MC-6704 cells and the F7 note, no last-event rule MC-6705, toast rule MC-6706), E-a/E-a' (#745 stage A), the repair-deferred bullet and the section 3.2 follow-up sentence, section 8 census (+1 part, 67 -> 68; 66 -> 67 after SC-12), section 9 row TS18-R, section 9.1 row MS-R1.
- Not touched: src/ts/themePack/areaParts.ts and areaParts.test.ts needed no change (areaParts test passes).

## Call sites as found
(a) whole-list body, (b) V1 interim body, (c) V2 event list inert row, (d) Lua and legacy bodies after `extras()`. One helper `postRepairToast`: (a), (b), (d) call it from `removeRow`; (c) through the `onrepair` callback prop.

## Verification
- Targeted: parts test, areaParts test, three repair files, StudioTriggerEvents test: 6 files, 192 passed (before the last test tightening); the rest of the existing related suites: 37 files / 1220 tests passed (run-existing.txt). After the final tightening of the (d) assertions the mutant runs show the repair files passing unmutated (220 tests in the 6-file set).
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192, slot A taken and released): exit 0, 0 errors, 5 warnings, all in files not touched (StudioToggleRow.svelte, WindowedSegment.harness.test.svelte, tsconfig output-overwrite notes). Log: .../745a/check.txt.
- localeParity: will fail until the translator adds the 4 keys to the 7 locales (expected, MC-058; not run).

## Red on base (scratch .../745a/base: git archive 1f184a026 + new tests + helpers)
RA0 (6 tests, untagged remove through the service) PASS on base: compatibility guard. The negative UI guards (readable row has no button, non-array has none, readable-only (d)) pass on base too (9 passed total). Everything else, 56 tests (builder RA6-RA8, service RA1-RA8/RA13, UI RA9/RA11/RA15'/RA16/RA17', focus), fails on base (missing `buildUnreadableRemove` / no button / no toast). Caveat: the builder-level failures on base are import-level (the export does not exist); the behavioural proof is the mutant table below.

## Mutants (scratch .../745a/mut, overlay of worktree files; runner .../745a/runmut.mjs; results mutants-pass1.txt, mutants-pass2.txt)
Test set: three repair files, StudioTriggerEvents test, triggerOps.test.ts, triggerOps.service.svelte.test.ts.
| Mutant | Result | Killed by |
|---|---|---|
| MA1 repair calls keepMode | KILLED (8) | RA6 V2/Lua cells, T3 exemption, RA4 |
| MA2 removes editor-readable row | KILLED (3) | RA8 notAllowed |
| MA3 object row untagged | KILLED (17) | RA6, RA7, RA2/RA3/RA5 |
| MA4 span always v1 | KILLED (8) | RA6, RA7, RA2 |
| MA5 found by search | KILLED (6) | RA8 strict reference |
| MA6 exact-text check skipped | KILLED (5) | RA8 |
| MA7 last-event rule applied | KILLED (3) | RA7 |
| MA8 button missing in (b) | KILLED (8) | RA9 / RA15' (b) |
| MA9 V2 repair via run, not write | KILLED (2) | RA11, StudioTriggerEvents test |
| MA10 finish skips keepMode | KILLED (25) | TS38b (first pass survived because that file was not in my set; rerun with it) |
| MA11 MC-6704 cells tagged v1 | KILLED (4) | RA6 |
| MA12 limit of buildEventDelete removed | KILLED (2) | triggerOps.test.ts last-event test |
| MA13a no toast in (c) | KILLED (3) | RA15' |
| MA13b no toast in removeRow | KILLED (12) | RA15' |
| MA14a Undo always | KILLED (4) | RA15' (a) row-0 Restore rows |
| MA14b Restore ignoring live span | KILLED (2) | RA15' index-2 / row-0-with-Lua cases |
| MA15 reportStep not passed | KILLED (12) | RA15' |
| MA16 name without row number | KILLED (3) | RA16 |
| MA17 unreadableOnly ignored | KILLED (2) | first pass SURVIVED; tightened the (d) tests to count listed items (readable extra row not listed); now killed |
| MA18 liveAfter read before landing | KILLED (2) | RA15' (a) row 0 one-row list |
Worktree status after mutants: only the intended files (see Files changed).

## Deviations and notes
1. Parts test count 64 -> 65 (new part name).
2. `onrepair` callback prop on StudioTriggerEvents instead of the list using toasts directly (avoids a circular import); `postRepairToast` is exported from the form's module script (confirmed by the coordinator).
3. `makeRig` gained an optional `onLanded` parameter.
4. jsdom cannot focus into the windowed event list (the existing `deleteEvents` focus fails equally on base), so place (c) has no focus assertion; (a), (b), (d) do.
5. Undo of a non-object row (untagged `nonEntry`) cannot be detected as "already undone" (the undo re-inserts); the nonEntry test asserts a refused redo on an already-removed row instead.
6. Mode group got `tabindex=-1` as the focus fallback.
7. RA12 (.bin round trip) not written as a separate test: the service test asserts the list after a repair is the original array minus one element in the original key order and the stored-record round trip (RA0/RA13). Raise it if you want a .bin-level test.
8. The repair builder returns `Built` directly (T3 exempt, MC-6702); no last-event rule (MC-6705).

## Open items
- KL1: a row with no JSON form (cyclic; the decoder cannot produce one) gets no Remove.
- KL2 / O5: `postDeleted` has a hard-coded `failedText`; not changed (studioToasts.ts out of scope).
- Translator: the 4 keys x 7 locales; localeParity red until then.
- Amendment requests: none.
