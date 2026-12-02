STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #745 plan r2: Studio repair of unreadable trigger lists and rows (after grilling)

## Summary
- Revision of PLAN-r1.md (same folder) after the grilling round. r1 stays the reference for everything this file does not restate. MC-6700..6709 bind (worktree `Agents/mc/745-plan.md`).
- **Stage A** (not history-core): a strict-ref repair builder in `triggerOps.ts` and one Remove per inert row in four places: the whole-list body, the interim V1 body, the V2 event list and, new in r2, the damaged non-head rows of a Lua or legacy list (MC-6700 requires it, see grill 11). Object rows no span can name are removed untagged (MC-6704). The only damaged V2 event may go (MC-6705). Every repair posts one removal toast (MC-6706).
- **Stage B** (★ history-core, alone, stored-format widening): `objListSet` replaces a stored non-array list with `[]` (MC-6703). No confirm (MC-6708); it gets the same toast. New in r2: a step that the stored history walk would not keep is refused with a named message before any write (MC-6707).
- Open: **Q7** (narrow): the toast host has one action per toast, so "Undo (and Restore for a listed row)" in MC-6706 is planned as one action. It blocks only RA15's action-kind assertions.
- Base: worktree `.claude/worktrees/745-plan` at c75f83029. All files are CRLF.

## Stage table

| Stage | Tier | Coder | Gate 2 reviewer | History-core slot | Source + locale lines | Test lines | Spec lines |
|---|---|---|---|---|---|---|---|
| A | 2 | Opus (persisted list writes, deleted items) | opus-reviewer (contracts: deleted-item span, T3 exemption, strict ref) | NO | 260-360 | 600-800 | 50 |
| B ★ | 2, critical contract | Opus | opus-reviewer (contracts: stored op format, write/commit order, dirty marks, size refusal) + senior-advisor challenge before implementation | YES, alone | 520-800 | 700-1000 | 40 |

## Changes from r1
1. Builder span table: V2 row 0 and every row of a Lua or legacy-mode list become an untagged object remove (MC-6704). Q1 is closed.
2. The last-event rule is never applied to the repair (MC-6705). It stays for `buildEventDelete`, and an existing test guards it. Q3 is closed.
3. One removal toast in all views (MC-6706). There are 2 new toast keys, the toast's path to history is named, and `run` takes `{reportStep}`. Q4 is closed. The action shape is Q7.
4. Lua and legacy bodies list their damaged non-head rows with Remove (grill 11). This is scope added by MC-6700/6704 and is no longer a limitation.
5. Accessible name with the row number: 1 new key (grill 10). Disabled Remove reuses the form's existing disabled pattern (grill 12). Neither is asked.
6. Stage B: a size refusal before the write (MC-6707), with a new `ObjRefusal` kind `tooLarge`, 1 key, a cap dep, and a store helper. RB9 stays a required measurement before Gate 2.
7. Stage B: no confirm (MC-6708), a toast (MC-6708 "with its toast"), and no runtime note (MC-6709). Q2 and Q6 are closed. Q5 uses `reset` (in session).
8. Tests RA6, RA7 and RA15-RA17, plus RB10-RB11, are new or changed. Mutants MA11-MA17 and MB13-MB18 are added. MA7 is now unconditional.

## Requirements and scope
In scope:
- R1 (MC-6700). Every trigger row that is not editor-readable and has a JSON form gets one Remove. Each Remove is one undoable step with no confirm sheet, in all four places named above.
- R2 (MC-6701, MC-6704). A removed damaged plain-object row is a deleted item **only** when a span names it: `v2` at index ≥ 1 of a V2-mode list, or `v1` at any index of a V1-mode list. These are untagged and Undo/History-only:
  - a V2-mode row 0 (object);
  - any row of a Lua or legacy-mode list (object);
  - any non-object row (`nonEntry`).
- R3 (MC-6702). Row 0 is removable. Mode follows the new row 0, and the repair is T3-exempt.
- R4 (MC-6705). Removing the only damaged V2 event is allowed and leaves a header-only V2 list. `buildEventDelete` keeps the last-event limit.
- R5 (MC-6706). Every landed repair shows one removal toast with one action (Q7), in every place it can be pressed.
- R6 (MC-6703, MC-6707, MC-6708). Stage B adds "Replace with an empty list": one undoable step, no confirm, a toast with Undo. It is refused, with a named message and nothing changed, when the history storage would not keep the step.
- R7 (MC-6709). No user text about the runtime effect.
- R8. The translator writes the 7 locales (MC-058). The spec is amended in the same PR as each stage.

Out of scope:
- reset or convert of a row;
- confirm sheets;
- classic trigger files;
- SC-11's V1 editor (it inherits Remove; see Ordering);
- load-time migration;
- the toast host (one action per toast, see Q7);
- `postDeleted`'s hard-coded first-message `failedText`. That text is shown only when the action throws. The defect already exists and is shared with the event delete; it is recorded as a leftover, not fixed here.

Known limitations (one line each):
- KL1 (grill 9). A row with no JSON form (a cyclic or binary value) shows no Remove: `nonEntry` and the completion require a JSON form (`objectListOps.ts:937-942`). MC-6700 is not contradicted in practice, because such a row cannot come from JSON-based stored or imported data (INFERRED, sizing §5).

## Approach and stages

### Stage A
**Builder** `buildUnreadableRemove(index, expected)` in `triggerOps.ts`. Steps 1-3, 5 and 7 are as r1: strict index plus exact canonical text, else `changedElsewhere`; `notAllowed` on an editor-readable row; T1 through `withRows`; returns `Built` directly with no `finish`/`keepMode`; `landed()` null.

Step 4 changes per MC-6704. The draft depends on `modeOfRows(rows)` at build time and on the index:

| Row | Mode `v2` | Mode `v1` | Mode `lua` (incl. `triggercode`) |
|---|---|---|---|
| non-object, any index | `nonEntry` | `nonEntry` | `nonEntry` |
| object, index 0 | **untagged object remove** (MC-6704) | tagged `v1` | **untagged** (MC-6704) |
| object, index ≥ 1 | tagged `v2` | tagged `v1` | **untagged** (MC-6704) |

- An untagged object remove is the existing draft `{op:'objRemove', list:'trigger', index}` with no `deletedId` or `span`. That is the shape `buildEventMove` already emits.
- Completion records the parsed object (`objectListOps.ts:947-953`). The planner checks the object and its `entryAnchor` (`:1117-1127`).
- P3 (index 0) applies only to an op with a `noIndexZero` span (`:1066-1067`), so an untagged object remove at index 0 is accepted (REOPENED).
- Label for every cell: `delete`, `name = nameOf(row)` (or unnamed), count 1.
- `landedDeletedId()` is null for the untagged cells.

Step 6 (MC-6705): the builder never applies `refs.length >= rows.length-1` (`triggerOps.ts:345`). `buildEventDelete` and `deleteEvents` (`StudioTriggerEvents.svelte:219`) are byte-unchanged.

**Write port.** The form's `run(op)` (`StudioScriptsForm.svelte:225-230`) gains an optional second parameter, `options?: { reportStep?: boolean }`, passed to `active.objEdit(owner, op.build, options)`. `objEdit` already takes it (`ownerHistory.svelte.ts:358,1864`) and returns `stepId` when the step lands (`:1514`).
- `StudioTriggerEvents`'s `run` prop type and its `write(op)` wrapper widen to match.
- Every existing call passes no options and stays unchanged.

**UI, four places.** All use `data-part="studio-scripts-unreadable-remove"`, label `studioScriptsUnreadableRemove`, and `aria-label={studioScriptsUnreadableRemoveName(n)}`.
- (a) Whole-list body, array case (`StudioScriptsForm.svelte:428-429`). `StudioScriptsRows` gets optional `editable` and `onremove(index, row)` props.
- (b) Interim V1 body (`:473`): the same props.
- (c) V2 inert row (`StudioTriggerEvents.svelte:704-712`). The button sits inside the block and calls `write(op, {reportStep:true})`. On a landed repair it clears `selectedRaw` and moves focus as `deleteEvents` does (`:226-231`).
- (d) **New: Lua and legacy bodies** (`:459`, `:465`). Under `extras()`, render `<StudioScriptsRows {rows} start={1} unreadableOnly {editable} onremove=…/>`. The new `unreadableOnly` prop renders only rows that are not editor-readable. The count note stays as it is.
  - These rows are always untagged (mode `lua`), and index ≥ 1 never changes the mode.
- Button shown when `onremove` is given, the row is not editor-readable and `canonicalJson(row) !== null`. The button is shown in selection mode.
- Classes: `min-h-11` plus the form's `buttonClass` theme tokens.
- Row number `n` (grill 10). In the V2 list it is the event number that list already shows (`StudioTriggerEvents.svelte:684`, the stored index). In the `StudioScriptsRows` views it is the 1-based stored position (`index + 1`); those views show no number.
- Disabled (grill 12) reuses the form's existing pattern: `disabled={!editable}` plus `aria-disabled={!editable}`, as the mode chips do (`StudioScriptsForm.svelte:402-405`). The reason is the form's existing history banner (`:397-398`) and `aria-busy` on the section (`:396`). No new key.
- Focus after a landed repair in (a), (b) and (d): the next Remove in the same view, else the previous one. If none is left, focus goes to the form's mode group (`data-part="studio-scripts-mode"`). The body may have changed after a row-0 removal (S3).

**Toast (MC-6706).** There is one helper in the form, `postRepairToast(op, result, view)`, called from all four places. The V2 list gets it through its existing `toasts`, or the form passes a callback; the coder chooses, but there is one function.
- Text: `studioScriptsRowRemoved(name)` for every place. `name` is the row's `comment` or `language.sidebarUi.unnamedTrigger`.
- Action (recommended reading, **Q7**):
  - **Restore** where the item is restorable now: tagged (`op.landedDeletedId() !== null`) and pressed in (b) or (c). Those views have a readable row 0 and never remove row 0, so the item's span equals the list's live span. The call is `toasts.postDeleted(owner, deletedId, studioScriptsRowRemoved(name), studioScriptsRowRestored)`. Its action is labelled `studioToastUndo` and runs `service.restoreDeleted(owner, deletedId)` (`studioToasts.ts:292-312`), a forward restore step. A later Ctrl+Z/History restore dismisses it through `runDismissingConsumed` (`:147-164`), as today.
  - **Undo** everywhere else: every untagged repair, plus a tagged repair in (a), whose item `liveSpanOf` refuses while row 0 is damaged (accepted, grill 2). The call is `toasts.postAssetAction(owner, result.stepId, studioScriptsRowRemoved(name))`. Its action runs `service.replay(owner, {kind:'undo', expectTop: stepId})` (`studioToasts.ts:246-279`). The toast is retired as soon as another step lands on the owner (`onLanded: retireAssetToasts`, `studioHistoryService.svelte.ts:137`; `ownerHistory.svelte.ts:1612-1614`).
  - Precedent for a non-asset step: the bias list (`StudioBiasList.svelte:139-143`). `studioToasts.ts` is unchanged.
- The existing event-delete toast (`StudioTriggerEvents.svelte:225`) is unchanged for readable events.

**Keys (stage A, en; translator writes 7 locales; ko proposals only):**
- `studioScriptsUnreadableRemove: "Remove"` ("제거")
- `studioScriptsUnreadableRemoveName: (n: number) => \`Remove item ${n}\`` ("${n}번 항목 제거")
- `studioScriptsRowRemoved: (name: string) => \`Removed "${name}"\`` ("\"${name}\" 제거함")
- `studioScriptsRowRestored: "Trigger restored"` ("트리거 복원함")
- Step text and restore line are reused as in r1. Refusal mapping is as in r1, through `scriptsRefusalText` (`StudioScriptsForm.svelte:94-105`).

### Stage B ★
The op, parser, completion, planner carve-out, inversion, writers, dispatch sites, `already` witness, module `created`, label `reset` (Q5 decided in session), builder, older-build refusal and comment line are all as r1. The changes:

**Size refusal (MC-6707).** These rules decide where the check sits and what it refuses.
- **Which landings it covers:** every landing whose executed ops (`planned.objExecuted`) include an emptying `objListSet` (`after` canonical `[]`). That covers the new Reset step, a redo of it, a revert or restore line that re-empties, and a composite.
- **What it never covers:**
  - The undo direction (`after` = the old value). Writing the old value back never loses it.
  - A `noWrite` landing, which cannot carry an emptying op: the `already` witness refuses the `[]` live side, as r1 specified.
- **Where it sits:** in `applyStudioWrite` (`ownerHistory.svelte.ts:1351-1515`). It runs immediately after `const next = planned.land(...)` (`:1457`) and before `getMarkCount()` and any `writeLiveModule`/`writeLiveCharacter` (`:1470-1486`). It also runs before `slot.record = next.record` (`:1490`) and before any save request.
  - `next.record` is the record as it would be committed: `commitStep` appends the step and clears `undone` (`historyModel.ts:3588-3597`). A redo moves the step to the top of `done`.
  - `planned.land` assigns nothing to the slot. The slot is assigned only at `:1490`, and the `noWrite` branch follows the same pattern (`:1418-1420`). Purity is INFERRED from this structure; Gate 1 checks it.
  - Order: plan, land (computed only), **size check**, write, record commit, journal, save. Nothing is written, marked, recorded or saved before the step is known to be kept.
- **The check:** a new exported pure function in `studioHistoryStore.ts`, `keepsNewestStep(record, ownerKey, cap): boolean`.
  - It walks exactly as `walkOwner` does (`:621-698`): `deleted`, then `undone`, newest first, then the top of `done`. It uses the same `serializeEntry`/`entrySize` and the same `OWNER_OVERHEAD`, against `ownerCapFor(cap)`.
  - It returns true if and only if that top `done` entry is taken before the walk stops. It stops after that entry.
  - The coder factors `take` so both walks share it. There is one measurement, not a re-derived formula (MB15).
- **The cap:** a new optional `OwnerHistoryDeps.historyCapBytes`, default `CAP_BYTES` (`studioHistoryStore.ts:17`), the cap the production store proxy uses. `studioHistoryService.svelte.ts` passes nothing. Tests inject a small cap.
- **All phases:** the check applies in every phase, `memoryOnly` included. This is a design default: deterministic, and MC-6707 is about what History can keep.
- **The refusal:** `{ok:false, reason:'precondition', obj:{list:'trigger', kind:'tooLarge'}}`.
  - `ObjRefusal.kind` gains `tooLarge` (`historyModel.ts:1061-1064`).
  - The trigger restore rule's message table (`objectLists.ts`) gains `tooLarge: 'studioScriptsResetTooLarge'`.
  - `objRefusalText` gains the case (`objListCopy.ts:38-57`, an exhaustive switch).
  - The form already reads `result.obj` first (`StudioScriptsForm.svelte:96`).
- **Key:** `studioScriptsResetTooLarge: "This list is too large to keep in History, so it was not replaced. Nothing was changed."`
- **RB9 diagnostic, required before Gate 2:** at the real cap, record the largest old-value size that lands with 0 and with 50 typical deleted items, and the wall time of `keepsNewestStep` for a 2 MB value on the dev PC (hardware named; best-case numbers). The results go in the PR.

**Toast (MC-6708).**
- The Reset button calls `run(buildListReset(expected), {reportStep:true})`.
- On landing it posts `toasts.postAssetAction(owner, stepId, studioScriptsListReplaced)` with the step-Undo action.
- Key: `studioScriptsListReplaced: "Replaced the script list with an empty list"`.
- No confirm.

Stage B keys:
- `studioScriptsUnreadableReset`
- `studioScriptStep.Reset`
- `studioScriptsListReplaced`
- `studioScriptsResetTooLarge`

### Ordering
As r1:
- A goes before B.
- B is ★ and alone.
- SC-11 starts after A merges. Its brief names `buildUnreadableRemove`, `studio-scripts-unreadable-remove` and `postRepairToast`.
- SC-11 and B serialize on `StudioScriptsForm.svelte`.
- #707 is free to run in parallel.

## Expected files
- **A:**
  - `triggerOps.ts`, `StudioScriptsRows.svelte` (props `editable`, `onremove`, `unreadableOnly`), `StudioScriptsForm.svelte` (run options, (a), (b), (d), toast helper), `StudioTriggerEvents.svelte` ((c), `run` prop type).
  - `en.ts` + 7 locales (4 keys).
  - `SCRIPTS_SPEC.md`: 3.11, 4.3 T3 + span table with the MC-6704 cells, 7 E-a/E-a′, 8 census +1 part, 9/9.1 rows, the last-event note (MC-6705), the toast (MC-6706).
  - Tests: `edit/tests/triggerOps.repair.test.ts`, `triggerOps.repair.svelte.test.ts`, `StudioScriptsForm.repair.svelte.test.ts` (new: toast, Lua/legacy), additions to `StudioScriptsForm.parts.test.ts`, `StudioTriggerEvents.svelte.test.ts`, `triggerOpsFixtures.test-helpers.ts`, and `areaParts` if needed (exact grant).
  - No `studioToasts.ts` change.
- **B:** as r1, plus:
  - `studioHistoryStore.ts` (`keepsNewestStep` + the shared `take`; comment);
  - `ownerHistory.svelte.ts` (dep, check);
  - `historyModel.ts` (`ObjRefusal.kind`);
  - `objectLists.ts` (message table);
  - `objListCopy.ts` (case + step text);
  - `en.ts` + 7 locales (4 keys);
  - tests `ownerHistory.listReset.svelte.test.ts` and `studioHistoryStore.keepsNewestStep.test.ts`.

## Invariants and compatibility
I1-I8 as r1, with these changes:
- I3′ (T2, MC-6704). The repair writes `v1`/`v2` only by the table above. There is never a `v2` span at index 0, never a span on a Lua or legacy-mode list, and never `list`.
- I9 (MC-6705). The last-event limit is lifted for the repair only. `buildEventDelete` is unchanged.
- I10 (MC-6707). An emptying `objListSet` lands only when `keepsNewestStep(next.record)` is true. The check precedes every write, mark, record assignment and save. The undo direction is never size-refused.
- I11 (MC-6706). Every landed repair posts exactly one toast. A refused repair posts none.
- `.bin`/MC-175/MC-350 as r1 I6/I7. The toast and the size check are memory-only behaviour and store nothing new.

## Acceptance scenarios
S1-S4 and S7-S11 as r1. Changed or new:
- S5 (MC-6704). A V2 list whose row 0 is a damaged object, a damaged Lua row 0, and a readable Lua list with a damaged object row 2. Each Remove lands one **untagged** step, Recently deleted gains nothing, and Undo restores the bytes. A legacy list behaves the same.
- S6 (MC-6705). `[HEADER, damaged event]`: Remove lands and leaves `[HEADER]`. A readable sole event still cannot be deleted.
- S12 (MC-6706). After each repair in (a)-(d), exactly one toast:
  - (b)/(c) tagged: the action restores the item at its index.
  - Untagged, or (a) tagged: the action undoes the step while it is on top, and is retired once another step lands.
- S13 (grill 10/12). Each Remove's accessible name carries its row number. When not editable, every Remove is disabled with `aria-disabled` and the form shows its banner.
- S14 (MC-6707). With an injected cap, a Reset whose step would not be kept is refused with `studioScriptsResetTooLarge`. The live value is the same object with the same bytes, the mark count is unchanged, the record is unchanged and no save is requested. Just under the cap it lands. Deleted items near the cap count. A redo that would no longer be kept is refused the same way. The undo is never refused.
- S15 (MC-6708). Reset lands with no confirm, and its toast's Undo restores the exact old bytes.

## Required tests

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RA0 (U1) | As r1, **plus** an untagged object remove at index 0 of a V2-mode list and at index 2 of a Lua list (plan, undo/redo bytes, delta round trip, `already`) | C (expected PASS on c75f83029; a failure makes A ★) | c75f83029: PASS expected | as r1 + `[V2 row0 lacking conditions, EVENT]`, `[LUA_ROW, R, {comment:'d'}]` via the card decoder |
| RA1-RA5 | as r1 | R | as r1. DESIGNED, NOT DEMONSTRATED | as r1 |
| RA6 | S5: untagged in all three MC-6704 cells; no item; Undo bytes | R | c75f83029: no Remove (`querySelector` null). Stage-internal base "MC-6704 cells tagged `v1`": an item is listed, assertion fails. DESIGNED, NOT DEMONSTRATED | decoder-built lists above; legacy via `triggercode` row 0 |
| RA7 | S6: `[HEADER, damaged]` Remove lands, header-only | R | c75f83029: no button. Stage-internal base "repair applies the last-event rule": refused `notAllowed`. DESIGNED, NOT DEMONSTRATED | `[HEADER, damaged event]` via decoder |
| RA8 | as r1 (strict ref, readable → `notAllowed`, non-array → `unreadable`, no-JSON row → no button; KL1) | R | as r1 | as r1 |
| RA9 | as r1, four places | R | as r1 | as r1 |
| RA10 | Existing TS38 (a)/(b), `triggerOps.test.ts` including "a delete that would leave no event is notAllowed" | C (before and after) | passes on c75f83029 | existing |
| RA11-RA14 | as r1 | as r1 | as r1 | as r1 |
| RA15 | S12 in jsdom with a fake toast host: one toast per repair in (a)-(d); text `studioScriptsRowRemoved`; (b)/(c) tagged → the action calls `restoreDeleted` and the row returns at its index; untagged and (a)-tagged → the action replays undo with `expectTop` and the bytes return; another landed step retires it; a refused repair posts none | R | Stage-internal base "repair without toast": no toast, assertion fails. c75f83029: no button. DESIGNED, NOT DEMONSTRATED | as RA1/RA2/RA5/RA17 |
| RA16 | S13: accessible names include `n` (V2: stored index; rows views: index+1); disabled + `aria-disabled` when loading or a read-only copy; banner shown | R | c75f83029: no button | as RA2 |
| RA17 | (d) Lua and legacy bodies: only damaged non-head rows listed, each with Remove; readable extra rows not listed; the count note unchanged; Remove lands untagged | R | c75f83029: `[data-part=studio-scripts-unreadable-row]` absent in the Lua body, assertion fails. DESIGNED, NOT DEMONSTRATED | `[LUA_ROW, R, "x", {comment:'d'}]`, `[LEGACY_ROW, "x"]` via decoder |
| RB1-RB8 | as r1 | as r1 | as r1 | as r1 |
| RB9 | Real-cap threshold and check time (see stage B) | D, **required before Gate 2** | — | generated strings and objects |
| RB10 | S14 with an injected `historyCapBytes`: refusal text; live value identity and bytes; `getMarkCount` unchanged; record and `done` unchanged; no save requested; lands just under; deleted items count; redo refused; undo never refused; `keepsNewestStep` unit agrees with `walkOwner`'s kept set over random records | R | Stage-internal base "stage B without the size check": the too-large Reset lands and writes `[]`, assertion fails. DESIGNED, NOT DEMONSTRATED | decoder-built `cardWith(big object)` if O1 confirms verbatim, else synthetic, and the row says so; module via decoder |
| RB11 | S15: no confirm sheet opens; one toast; Undo restores exact bytes | R | c75f83029: no Reset button | as RB2 |

## Mutants to kill
MA1-MA6 and MA8-MA10 as r1. MA7 (the last-event rule applied to the repair) → RA7, now unconditional. MB1-MB12 as r1.

| Mutant | Rule it breaks | Test that must fail |
|---|---|---|
| MA11 MC-6704 cells tagged `v1` (V2 row 0, Lua rows) | MC-6704 | RA6 |
| MA12 the repair's last-event exemption also removes the limit in `buildEventDelete` | MC-6705 (limit kept) | RA10 (`triggerOps.test.ts` last-event test) |
| MA13 no toast in one place (each of (a)-(d) once) | MC-6706 | RA15 |
| MA14 untagged repair posts `postDeleted` (or (a)-tagged posts Restore) | Q7 reading | RA15 |
| MA15 `reportStep` not passed (no `stepId`, no toast) | MC-6706 | RA15 |
| MA16 accessible name without the row number | grill 10 | RA16 |
| MA17 `unreadableOnly` ignored (readable extra rows listed) or (d) has no Remove | MC-6700 (d) | RA17 |
| MB13 size check after the write | MC-6707 order | RB10 |
| MB14 size check removed | MC-6707 | RB10 |
| MB15 check counts the step alone (ignores deleted/undone) | MC-6707, walk parity | RB10 |
| MB16 check also refuses the undo direction | old value restorable | RB10 |
| MB17 check limited to `intent.kind === 'obj'` (redo/revert skip it) | MC-6707 | RB10 |
| MB18 `tooLarge` mapped to the generic precondition text | named message | RB10 |

## Risks and trade-offs
K1-K5 as r1. K2 now has no user text (MC-6709).
- K6′: an oversize step is now refused by rule. The open part is the threshold (RB9). A stored list that is too large stays unrepairable in Studio; the existing T1 refusal text still shows.
- K7: the size check serializes up to 50 deleted items and the step on each emptying landing, a few MB at worst, once per Reset. RB9 measures it.
- K8: the four-place toast relies on one helper. Drifting to per-place code is what MA13/MA14 catch.
- K9: the (a)-tagged step-Undo toast is a design choice inside Q7.

## Finding dispositions
| Grill item | Disposition |
|---|---|
| 1 (Q1) | ADDRESSED by MC-6704: builder table, RA6, MA11 |
| 2 (listed but not restorable) | ADDRESSED: accepted refusal text (folded into MC-6704); the toast uses Undo there (Q7 reading) |
| 3 (Q3) | ADDRESSED by MC-6705: step 6, RA7, MA7, MA12 |
| 4 (toast) | ADDRESSED by MC-6706: keys, helper, toast path, RA15, MA13-MA15; action shape is OPEN PRODUCT QUESTION Q7 |
| 5 (Q2) | ADDRESSED by MC-6709: no note |
| 6 (Q6) | ADDRESSED by MC-6708: no confirm, toast, RB11 |
| 7 (oversize) | ADDRESSED by MC-6707: size refusal, RB10, MB13-MB18; RB9 required |
| 8 (Q5) | ADDRESSED in session: `reset` |
| 9 (no JSON form) | ADDRESSED as KL1 (MC-6700 not contradicted: unreachable from stored data) |
| 10 (accessible name) | ADDRESSED in session: key, RA16, MA16 |
| 11 (Lua/legacy non-head) | ADDRESSED as scope, not a limitation: MC-6700 "each trigger row" and MC-6704 name these rows as removable; place (d), RA17, MA17 |
| 12 (disabled reason) | ADDRESSED in session: the chips' pattern + banner, RA16 |
| 13 (Korean) | ADDRESSED: proposals only, translator-owned |
| 14 (devices) | ADDRESSED: none; optional PC-first 360 px look (r1 O4) |

## Premises
P1-P9 as r1 (REOPENED/INHERITED as marked there). New, all REOPENED at c75f83029:
- P10: an untagged object remove is accepted at index 0 (`objectListOps.ts:762-765`, `:947-953`, `:1066-1067`, `:1117-1127`).
- P11: the toast host has exactly one action per toast (`toastHost.svelte.ts:75-80`). `postDeleted` runs `restoreDeleted` under the Undo label; `postAssetAction` replays undo with `expectTop` (`studioToasts.ts:234-313`). Retirement on landing: `studioHistoryService.svelte.ts:137`, `ownerHistory.svelte.ts:1612-1614`. Bias precedent: `StudioBiasList.svelte:139-143`.
- P12: `objEdit` takes `reportStep` and returns `stepId` (`ownerHistory.svelte.ts:358,1514,1864`). The form's `run` passes none today (`StudioScriptsForm.svelte:225-230`).
- P13: write and commit order in `applyStudioWrite` (`ownerHistory.svelte.ts:1383-1514`). `commitStep` appends the step and clears `undone` (`historyModel.ts:3548-3599`).
- P14: the stored keep walk and its order (`studioHistoryStore.ts:621-698`); the caps (`:17-25`); the save trims and evicts and never refuses (`:850-891`).
- P15: `ObjRefusal` (`historyModel.ts:1058-1064`). `objRefusalText` is exhaustive (`objListCopy.ts:38-57`). The form reads `obj` first (`StudioScriptsForm.svelte:94-105`).
- P16: the Lua and legacy bodies show only counts (`StudioScriptsForm.svelte:382-393,440-466`). `StudioScriptsRows` has `start` and no filter (`StudioScriptsRows.svelte:38-68`).
- P17: the V2 row number is the stored index (`StudioTriggerEvents.svelte:684`). The disabled pattern and the banner are at `StudioScriptsForm.svelte:396-405`.
- P18: the last-event guard test exists (`triggerOps.test.ts:151`).
- INFERRED: `planned.land` is pure (P13 structure). KL1 is unreachable (sizing §5).

## Open items
- **Q7 (product, blocks only RA15's action-kind rows and MA14).** MC-6706 says "an Undo action (and Restore for a row listed in Recently deleted)". The toast host has one action per toast (P11).
  - (a) **Recommended.** One action. Restore where it applies now (tagged, in the V2 list or the interim V1 body), else Undo of the step (untagged, or tagged in the whole-list body while row 0 is damaged). This matches the shipped event-delete toast and never offers an action that is certain to be refused.
  - (b) Undo of the step everywhere; Restore stays in History.
  - (c) Two buttons. This changes the shared toast host, which is outside #745.
- O1 (FX1, decoder keeps a non-array verbatim) as r1. It now also decides RB10's fixture.
- O2 is closed into RB9 (required before Gate 2) and MC-6707.
- O3: stage B goes to senior-advisor (expensive to reverse) as r1. The size check is part of what it challenges.
- O4: devices none; the optional 360 px PC look now also covers the toast and the (d) rows.
- O5: leftover, not scope. `postDeleted`'s `failedText` is the first-message text for every caller, the event delete included. Record it as a follow-up in the PR.

Artifacts: this file only. No scratch files, no repository writes. Sources read: the inputs named in the brief, plus the worktree sources cited in P10-P18.
