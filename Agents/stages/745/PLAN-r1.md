STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #745 plan r1: Studio repair of unreadable trigger lists and rows

## Summary
- Two stages. **Stage A** (not history-core): one new builder in `triggerOps.ts` plus one Remove button on every inert trigger row in three places. It reuses the shipped `objRemove` shapes: tagged `v1`/`v2` for an object row, untagged `nonEntry` for any other row. The stored format does not change. MC-6700..6702.
- **Stage B** (★ history-core, runs alone, stored-format widening): one new obj-family op `objListSet` replaces a stored non-array trigger list with `[]` as one undoable step that keeps the old value (MC-6703). An older build refuses the record whole and cleanly (MC-4862).
- Confirmed from the tables: stage A needs no planner, parser, writer or registry change (premises P1-P6). A compatibility guard (RA0 = U1) must pass on c75f83029. If it fails, stage A stops and becomes ★.
- Open product questions: Q1 is the span or tag of a damaged object row that no span value names (V2-mode row 0; rows of a Lua or legacy-mode list). Q2 is a runtime-behaviour note. Q3 is removal of the only V2 event. Q6 is the stage B confirm. Each has a recommendation, and only the rows that depend on it are blocked.
- Base: worktree `.claude/worktrees/745-plan` at c75f83029. All files named are CRLF (sizing packet), so edits keep CRLF.

## Requirements and scope
In scope:
- R1 (MC-6700). Each trigger row that is not editor-readable (`scriptMode.ts:31-33`) and has a JSON form gets one Remove action. It applies as one undoable step, with no confirm sheet.
- R2 (MC-6701). A removed plain-object row becomes a deleted item, restorable by `triggerRestoreRule` where the live span accepts it. A non-object row is untagged and can only be brought back by Undo or a History step.
- R3 (MC-6702). Remove is offered on a damaged row 0. The mode then follows the new row 0, and the repair is exempt from T3, both the mode half and the V2 anchor half.
- R4 (MC-6703, stage B). A stored non-array, non-null trigger list (object, string, number, boolean) gets one action, "Replace with an empty list": one undoable step, with the old value held in the step.
- R5. Locales: the translator writes the 7 non-English locales (MC-058). The spec is amended in the same PR as each stage.

Out of scope:
- Reset or convert actions (MC-6700).
- A confirm sheet for rows (MC-6700).
- Repair inside the Lua view and legacy view bodies. These bodies show no rows, only the extra-rows note (`StudioScriptsForm.svelte:440-466`), so their damaged non-head rows stay as they are. A list whose row 0 is damaged shows the unreadable body, which does offer Remove.
- Any change to classic trigger files (TS21).
- SC-11's V1 editor. SC-11 inherits the Remove button (see Ordering).
- Load-time migration. MC-6703 chose a history step instead.

## Approach and stages

### Stage A: remove one inert row from an array list (not ★)
- Tier 2. Coder: Opus, because it makes persisted list writes and deleted items (the same rule as spec SC-2b). Gate 2: opus-reviewer, with these contracts named: the deleted-item span, the T3 exemption and the strict ref.
- Holds the history-core slot: **NO**. Of the slot files (`fieldRegistry.ts`, `historyModel.ts`, `ownerHistory.svelte.ts`, `studioSetters.ts`, `objectLists.ts`, `objectListOps.ts`, `triggerRestore.ts`, `studioHistoryStore.ts`) it edits none. If the build finds it must edit one, it stops and returns to the orchestrator (spec §10 rule).
- Estimate: about 170-250 source and locale lines, about 450-600 test lines, about 40 spec lines.

Builder: `buildUnreadableRemove(index: number, expected: unknown): TriggerOp` in `src/ts/studio/edit/triggerOps.ts`.
1. `withRows` applies, so T1 refuses a non-array list as `unreadable` (`triggerOps.ts:143-146`).
2. **Strict ref, no search.** This follows the trigger builders' rule (MC-5450, `triggerOps.ts:8-9`), not lore's "else the only equal element" fallback (`loreListOps.ts:299-305`).
   - `index` must be an integer in range, else `changedElsewhere`.
   - `canonicalJson(rows[index])` must be non-null and equal `canonicalJson(expected)`, else `changedElsewhere`. The caller captures `expected` as the live row value when the button is pressed. Exact text also covers objects: a stronger check than `refAt`'s anchor, with the same effect.
   - An editor-readable row is refused `notAllowed`. This builder never deletes a readable row; R1 scope.
3. **Non-object row:** one draft, `{op:'objRemove', list:'trigger', index, nonEntry:true}`. Completion records the element with `counts:{}`, untagged (`objectListOps.ts:937-945`). The planner matches it by canonical text (`:1106-1115`). Label: `{kind:'obj', list:'trigger', action:'delete', name:null, count:1}`.
4. **Object row:** one tagged draft, `removeAt(index, {deletedId:id, span})`. `deleted: true`, so `landedDeletedId()` returns the id. Label: `delete`, with `name = nameOf(row)` and count 1. The span comes from the live rows at build time:

   | `modeOfRows(rows)` (`scriptMode.ts:37-44`) | index ≥ 1 | index 0 |
   |---|---|---|
   | `v2` | `v2` (as `buildEventDelete`) | **Q1** (`v2` may never name index 0: parser `objectListOps.ts:611`, planner `:1066-1067`, item `:712`) |
   | `v1` | `v1` (as `buildV1RowDelete`) | `v1` |
   | `lua` (incl. `triggercode`) | **Q1** | **Q1** |

   - The `lua` cells occur only in the unreadable body, which a damaged Lua or legacy row 0 produces.
   - Spec 4.3 says span `v1`/`v2` "is the live mode at build time" and that no Lua builder deletes rows, so no span names a Lua list.
5. **T3 exemption (MC-6702), without weakening T3 elsewhere:**
   - The builder returns its `Built` outcome directly, as `buildModeSwitch` does (`triggerOps.ts:307`). It never calls `finish`/`keepMode` (`:193-208`).
   - `finish`, `keepMode` and `checkTriggerModeKept` stay byte-unchanged, so every other builder keeps D16 (MA10 and the existing TS38 guard this).
   - For index ≥ 1, mode and row 0's anchor are unchanged by construction: `modeOfRows` reads row 0 only, and `entryAnchor` of row 0 is untouched. For index 0, the mode follows the new row 0.
   - T3's "offered in" half is the strict ref (step 2).
   - Spec T3 (§4.3) is amended to name a third exempt plan: "the repair remove of a row that is not editor-readable".
6. **V2 last-event rule:** the repair does not apply `refs.length >= rows.length-1` (`triggerOps.ts:345`), pending **Q3**. Its result is a header-only V2 list.
7. `landed()` is null, as for a delete. The caller drops any held `TriggerRowRef` and the selection after a landed repair, per the lifetime rule at `triggerOps.ts:20-25`.

UI (`data-part="studio-scripts-unreadable-remove"`, one name for all three places; the text is a new key):
- (a) **Unreadable whole-list body, array case** (`StudioScriptsForm.svelte:425-429`).
  - `StudioScriptsRows` gets optional `editable` and `onremove(index, row)` props. The button renders only when `onremove` is given, the row is not editor-readable and `canonicalJson(row) !== null`, the same test as lore's `removable`.
  - The form calls `run(buildUnreadableRemove(index, row))`. Its refusal line is `notice` (`:225-230`), read through `scriptsRefusalText` (`:94-105`).
- (b) **Interim V1 body** (`:470-473`): the same `StudioScriptsRows` props. SC-11 later replaces this body (see Ordering).
- (c) **V2 event list inert row** (`StudioTriggerEvents.svelte:704-712`): the button is placed in that block and calls `write(op)` (`:191-198`), which clears `checked` on ok.
  - On a landed tagged repair, the list posts the event-delete toast (`toasts.postDeleted`, `:225`) with the existing keys `studioScriptsEventDeleted`/`studioScriptsEventRestored`. This is a design default (event-delete parity). An untagged repair posts no toast.
  - The selected row is cleared and focus moves as `deleteEvents` does (`:226-231`).
- Button state and placement:
  - Disabled when `!editable`, covering loading, another page holding the owner, and a shared module id (3.11).
  - Shown in selection mode too, because inert rows have no checkbox.
  - `min-h-11`, with `buttonClass` theme tokens.
- **Drag (#746):** inert rows have no handle (`:542-547`). A landed repair changes `total`, and the effect at `:535-539` aborts a live drag without writing. This is existing behaviour, guarded by RA11.
- **en key** (`src/lang/en.ts`, next to `studioScriptsUnreadableRow`): `studioScriptsUnreadableRemove: "Remove"`.
  - Korean proposal only: "제거" (matches `studioLoreNonEntryRemove`, `ko.ts:2765`).
  - Step text reuses `studioScriptStep.Delete` (`objListCopy.ts:175`), which reads `Deleted "unnamed trigger"` for a non-object. The restore line reuses `studioScriptRestoreLine` (`objectLists.ts:137-143`). No other key is needed.
- Refusal texts:
  - `changedElsewhere` → `studioScriptsChangedElsewhere`.
  - `unreadable` (T1) → `studioScriptsUnreadableBlocks`.
  - `notAllowed` → `refusalText('precondition')`.
  - A planner failure → `objRefusalText`.
  - A gone owner, loading or a stub → `refusalTextOf`, and nothing is written.

### Stage B: replace a non-array list with `[]` (★, alone)
- Tier 2, critical contract: stored op format, dirty tracking and writers. Coder: Opus. Gate 2: opus-reviewer. Senior-advisor challenge before implementation (Open item O3).
- Holds the history-core slot: **YES**. Estimate: 450-700 source lines, 600-900 test lines.

**Op.** Added to `ObjFamilyOp` (`objectListOps.ts:101`) and `isObjFamilyOp` (`:175-177`): `ObjListSetOp = {op:'objListSet', list:ObjListName, before:JsonValue, after:JsonValue}`.
- **Parser (`parseObjOp`)** has exactly the keys `op, list, before, after`.
  - `list` must have a restore rule; only `trigger` has one (`objectLists.ts:164-180`).
  - Exactly one side is an empty array. The other is a JSON value that is neither an array nor `null`: an object, string, finite number or boolean.
  - No `deletedId`, `span` or `created` key.
  - `isOpAllowedFor` (`historyModel.ts:529-536`) adds a case allowing it only where `holdsObjList(kind, list)` holds (character, module), never on a chat record.
- **Draft.** `{op:'objListSet', list:'trigger', after:[]}`. Completion (`completeObjOps`) handles it before `listOf`, which returns null for a non-array (`:906-909`):
  - It reads the raw stored value through a new reader method, `LiveReader.objListRaw?(list): {value: unknown} | null` (`historyModel.ts:941-962`). The live readers that build `objList` implement it.
  - It requires a non-array, non-null, non-undefined value whose `parseElement` copy is canonically equal to the raw value. A value with no JSON form, or with a lossy one, is refused `precondition`.
  - It records `before` as that plain copy.
  - The copy is the same `toPlainJson` the store2 save codec uses (`storage/store2/codec/normalize`). So `before`, as it round-trips through the record's JSON, equals what the save writes, key order included. This is INFERRED; RB3 tests it.
- **Planner (`planObjStep`) carve-out.** In `applyOne`, an `objListSet` is checked before the T1 `unreadable` test (`:1062-1074`), and only for this op:
  - Forward (non-array → `[]`): the raw live value must be canonically equal to `before`, else `{kind:'changed'}`. Then the working list is set to `[]`.
  - Inverse (`[]` → non-array): the raw live value must be exactly an own empty array (canonical `[]`, not absent and not `null`), else `changed`. Then the working list is set to `null`, so any later op on that list in the same plan is T1-refused.
  - Every other op keeps T1 (MB1).
  - An `objListSet` inside a tagged run is refused, through the existing member check (`:1178-1182`), extended.
- **Inversion (`invertObjOp`, `:420-434`).** Swaps `before` and `after`. `journalListOf` returns `op.list`.
- **Write.** A new `ObjWrite` `{op:'objListSet', list, value:JsonValue}`.
  - `writeObjInPlace` (`studioSetters.ts:774-777`) handles it before the `listOfHolder(...) === null` early return: `fields[property] = toPlainJson(value)`. The character path's `markCharacterForSave` runs after the write as it does today (`liveCharacterWrite.ts:13-24`).
  - `buildWrittenModule` (`:911-923`, `:995-1001`): a `replaced` map from property to value. `objListOf` consults it first, so an array value seeds a copy and a non-array value returns null and skips. The final loop writes the replaced value, unless a later list op re-seeded that property.
  - The slot replaces through `replaceModuleSlot` (`:1082-1089`), the existing modules mark.
  - Composite plans (revert, restore line: a replace followed by a V2 switch, and its inverse) must apply in op order (RB7).
- **Other dispatch sites** (exhaustive switches; `pnpm check` enumerates them): `historyModel.ts` `:529-536` (allowed), `:1322-1326` (invert), `:1671-1676` and `:1728-1733` (per-op loops: `failed`/`false`, as obj-family). Also `studioSetters.ts:865`, `listingEffectOf` (untagged, so ignored) and `mixedListOf` (counts as a trigger op).
- **`already` witness (design default for Gate 1).** With `tags` off, the planner refuses an `objListSet` whose required live side is `[]`. This mirrors the non-object insert rule (`:1086-1090`): "the list is empty" would pass wherever the list happens to be empty, and proves nothing. The non-array side is an exact-text witness and is accepted.
- **Module `created`.** A stored non-array is present, so `objListAbsent` is false (`studioSetters.ts:346-349`). The replace never records `created`. After it, `trigger: []` is present, so a later V2 switch records no `created`, and the undo chain ends at the old value (RB6).
- **Label.** `{kind:'obj', list:'trigger', action:'reset', name:null}`. `reset` joins `OBJ_ACTIONS` (`:136-168`), and the label parser accepts it only with `list:'trigger'`. The new step text is `studioScriptStep.Reset`. Alternative (Q5): reuse `replace` with name `v1`.
- **Builder.** `buildListReset(expected: string)` in `triggerOps.ts`. It bypasses `withRows`, reads the raw value, refuses unless it is non-array and non-null with `canonicalJson(raw) === expected`, and returns the draft. It has no T3 exemption to argue: there is no mode before.
- **UI.** In the non-array branch (`StudioScriptsForm.svelte:430-436`), a button `data-part="studio-scripts-unreadable-reset"` with `studioScriptsUnreadableReset: "Replace with an empty list"` (ko proposal "빈 목록으로 바꾸기") and step text `Reset: () => "Replaced an unreadable script list with an empty list"` (ko proposal "읽을 수 없는 스크립트 목록을 빈 목록으로 바꿈"). Confirm: none, pending Q6.
- **Older builds.** An unknown `op` makes `parseOpShape` return null (`historyModel.ts:725-727`, `:762-763`), so `parseStep` returns null (`:781-785`). The store comment says such a widening refuses "the step and the whole owner record", and the version stays 2 (`studioHistoryStore.ts:92-99`; set-aside keeps the bytes per spec 4.5, MC-1827(c), INHERITED). The stage appends a matching comment line in `studioHistoryStore.ts`.

### Ordering
- A before B. B is ★ and runs with no other history-core edit of any ticket in flight (spec §10).
- SC-11 (#708 V1 editor, not started) shares `StudioScriptsForm.svelte` and `StudioScriptsRows.svelte`:
  - SC-11 starts only after stage A merges, and its brief names `buildUnreadableRemove` and the part `studio-scripts-unreadable-remove`, so its inert V1 rows keep Remove (an acceptance row for SC-11).
  - SC-11 and stage B serialize on `StudioScriptsForm.svelte`, in either order, never concurrently.
- #707 (spec only, no code) runs in parallel freely.

## Expected files
- **Stage A:** `src/ts/studio/edit/triggerOps.ts`; `src/lib/Studio/StudioScriptsRows.svelte`; `StudioScriptsForm.svelte`; `StudioTriggerEvents.svelte`; `src/lang/en.ts` plus 7 locales (translator); `docs/design/studio/SCRIPTS_SPEC.md` (3.11, 4.3 T3 and span text, 7 E-a/E-a′, 8 census +1, 9/9.1 rows); tests: `edit/tests/triggerOps.repair.test.ts`, `triggerOps.repair.svelte.test.ts` (service, both owners), additions to `StudioScriptsForm.parts.test.ts`, `StudioTriggerEvents.svelte.test.ts`, `triggerOpsFixtures.test-helpers.ts` (new card lists), and the `areaParts` allow-list if needed (guard file, exact grant). `Agents/mc/745*.md` records are the session's own.
- **Stage B:** `objectListOps.ts`, `objectLists.ts` (only if `reset` needs a table), `historyModel.ts`, `ownerHistory.svelte.ts` (acceptance and reader, if the reader lives there), `studioSetters.ts`, `studioHistoryStore.ts` (comment), `triggerOps.ts`, `objListCopy.ts`, `StudioScriptsForm.svelte`, `en.ts` plus 7 locales, the spec (4.1 labels, 4.5, T1, D14), tests.

## Invariants and compatibility
- I1. No op names a row other than the one the user pressed (S7 R1). Non-objects are removed only through `nonEntry`. A deleted item holds objects only (parser `:623`).
- I2. T3 holds for every builder except the switch, a `list` restore and the stage A repair. `finish`/`keepMode` are unchanged.
- I3. A span is a function of the ops only (T2). The repair writes `v1`/`v2` by the table above, never `v2` at index 0 and never `list`.
- I4. T1: every op on a non-array list is refused, except stage B's `objListSet`, and only on its exact-text precondition.
- I5. Dirty tracking: stage A uses the unchanged writers. Stage B's write goes through `writeLiveCharacter` (mark after the write) or `replaceModuleSlot`. No platform bypass.
- I6. `.bin`/upstream (MC-175):
  - After a stage A repair, the trigger list is the original array minus one element. The remaining rows keep their bytes and key order (character: in-place splice; module: copied array). The fork writes upstream's own shape.
  - After stage B, `triggerscript`/`trigger` is `[]`, which upstream reads.
  - The Studio history record is fork-only store; upstream never reads it.
- I7. MC-350: no saved-data format changes in stage A. Stage B widens only the fork's own history record. The version stays 2; an older build refuses the record cleanly and never misapplies it (MC-4862). No migration.
- I8. Data retention (accepted, MC-6701 and the lore/regex trade-off): an untagged repair lives only while its step is in `done`, which holds at most 100 steps (`MAX_DONE`, `historyModel.ts:49-51`) under the byte cap. Stage B's old value has the same limit.

## Acceptance scenarios
- S1. A character list `[V1 R0, "x"]` (card decoder): the interim V1 body shows Remove on row 1. Pressing it lands one step with no item, the bytes are `[R0]`, Undo restores them, and History shows the step.
- S2. A V2 list with a damaged event at index 2 (`EFFECT_STRING`): Remove lands one tagged `v2` step. Recently deleted lists it, the toast is offered, Restore puts it back at index 2, and Undo works.
- S3. The unreadable body with `["x", V1 R1]` (row 0 non-object): Remove on row 0 leaves `[R1]` and the V1 body shows. With `[null, LUA_ROW]`, the body becomes Lua (MC-6702). Neither is refused `modeWouldChange`.
- S4. The unreadable body with a V1-mode damaged object row 0 (`NO_EFFECT` + `V1`): a tagged `v1` remove at index 0. Restore is accepted when the list is V1 or empty, and the list becomes inert again.
- S5. Q1 cells, as answered.
- S6. The only damaged V2 event: the Remove result follows Q3.
- S7. An outside insert above the row, or an outside replace of the row, between render and press: refused with `studioScriptsChangedElsewhere`, nothing written.
- S8. Not editable (loading, shared id): the buttons are disabled. A gone owner writes nothing. A non-array list shows no row Remove (stage A).
- S9. A drag in progress when a repair lands elsewhere: the drag aborts and writes nothing.
- S10 (B). A character `triggerscript: {a:1}` / `"x"` / `5` / `true`, and a module `trigger: {a:1}`: Reset lands one step. The list is `[]` and marked dirty. Undo restores the exact old bytes. Redo, revert, the restore line and `already` behave as specified.
- S11 (B). The same record read by the parser of c75f83029 is refused whole.

## Required tests

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RA0 (U1) | Hand-built `nonEntry` remove on `list:'trigger'` through the service, character and module: plans; undo/redo bytes; stored delta round-trip (`studioStoreDelta`); `already` both directions (redo witness refused per `:1088`, undo witness by text) | C (passes before and after; a failure on c75f83029 makes A ★) | c75f83029: expected PASS | `NON_OBJECT_X`, `NON_OBJECT_NULL` through `importCharacterProcess`+`cardWith`; module through the module import decoder and `applyModulePlacement` |
| RA1 | S1 in jsdom: button present, one step, no item, undo bytes | R | c75f83029: `querySelector('[data-part=studio-scripts-unreadable-remove]')` is null → assertion fails. DESIGNED, NOT DEMONSTRATED | as RA0 |
| RA2 | S2: span `v2`, item listed, toast, restore at index, undo | R | c75f83029: no button in the V2 inert row. DESIGNED, NOT DEMONSTRATED | `EFFECT_STRING` via card decoder |
| RA3 | Interim V1 body, damaged object row k≥1: span `v1`, restorable into V1 | R | as RA1 | new card list `[V1 R0, {comment:'d', type:'start', conditions:[]}]` via decoder |
| RA4 | S3, both sub-cases: mode follows new row 0, no `modeWouldChange` | R | c75f83029: no button. Stage-internal "builder calls `finish`": refused (MA1). DESIGNED, NOT DEMONSTRATED | new card lists via decoder |
| RA5 | S4: tagged `v1` at index 0; restore accepted into V1 or empty; T3 after-check passes | R | as RA1 | `NO_EFFECT`-derived list via decoder |
| RA6 | S5 per the Q1 answer | R | as RA1 | damaged V2 row 0 (header without `conditions`); damaged Lua row 0, via decoder |
| RA7 | S6 per the Q3 answer | R | as RA1 | `[HEADER, damaged event]` via decoder |
| RA8 | Builder: strict index and exact text; outside insert above or outside content change → `changedElsewhere`, bytes unchanged; readable row → `notAllowed`; non-array → `unreadable`; no-JSON-form row → no button | R | Stage-internal stub base "`buildUnreadableRemove` returns UNCHANGED" (spec §9 stub rule): assertions fail | synthetic in-memory rows only for the no-JSON-form case (the decoder cannot produce one; the row says so) |
| RA9 | Button absent on editor-readable rows in all three places; disabled when not editable; present in selection mode | R | as RA1 | as RA2 |
| RA10 | Existing TS38 (a)/(b) and `triggerOps.test.ts` pass unchanged | C (before and after) | passes on c75f83029 | existing |
| RA11 | Drag aborts when a repair lands; `checked` cleared after repair | C (abort is existing behaviour) / R (selection cleared; stub base) | abort passes before; clear fails on the stub base | `StudioTriggerEvents.drag` harness |
| RA12 | `.bin` round trip after a repair: list bytes = original minus one, key order kept | C (before and after) | — | existing `.bin` harness with the RA2 list |
| RA13 | History step text and restore line undo the repair | R | as RA1 | as RA1 |
| RA14 | `localeParity`; parts census/`areaParts` | C | — | — |
| RB1 | Parser accepts `objListSet` on character and module records; refuses it on chat, on `lore`, with both sides non-array, with neither side `[]`, with `null` as the old side, with `deletedId`/`span`/`created`, or an extra key; `reset` label refused off `trigger` | R (acceptance half) / C (refusals) | c75f83029: acceptance refused (unknown op). DESIGNED, NOT DEMONSTRATED | records written by the stage B service; refusal copies edited in exactly the named key |
| RB2 | S10 forward and undo bytes for each value kind, character and module; dirty mark asserted (`markCharacterForSave`, `replaceModuleSlot`) | R | c75f83029: planner refuses `unreadable` (no button, and no op exists) | `cardWith({a:1})` etc. through the decoder if FX1-style shows it is kept verbatim, else synthetic, and the row says so; module through the decoder |
| RB3 | Recorded `before` equals the stored value byte for byte (JSON.stringify, key order); a lossy or no-JSON value refused | R | stage-internal stub completion copying with `canonicalJson` (sorted keys): the byte assert fails | as RB2 |
| RB4 | T1 carve-out exactness: an `objInsert` on a non-array still refused `unreadable`; forward refused when the live value changed; inverse refused when live is `[x]`, absent or `null` | R/C | MB1-MB3 stage-internal | as RB2 |
| RB5 | Redo, single-step undo, revert, restore line, `already` both ways (the `[]`-side witness refused) | R | c75f83029: no op | as RB2 |
| RB6 | Module: no `created` on the replace or on a later V2 switch; the undo chain ends at the old value, property present | R | MB10 stage-internal | module via the decoder |
| RB7 | Composite: replace, then V2 switch, then restore line / revert to start: visit-start bytes, character and module | R | MB11 stage-internal | as RB2 |
| RB8 | Older-build refusal: c75f83029 parse of the new record refused whole, bytes kept | D (scratch checkout) | — | records from RB1 |
| RB9 | Size: Reset of a 2 MB non-array value against `OWNER_CAP_BYTES` (the step kept or refused before the write?) | D | — | generated |

## Mutants to kill

| Mutant | Rule it breaks | Test that must fail |
|---|---|---|
| MA1 the repair calls `finish`/`keepMode` | MC-6702 T3 exemption | RA4 |
| MA2 the repair removes an editor-readable row | R1 scope | RA8 |
| MA3 an object row removed untagged | MC-6701 | RA2, RA3, RA5 |
| MA4 span always `v1` (or the live mode ignored) | T2, restore acceptance | RA2 |
| MA5 a non-object found by search after an index shift | MC-5450 | RA8 |
| MA6 the exact-text check skipped | changed elsewhere | RA8 |
| MA7 the last-event rule applied (if Q3 = allow) | Q3 | RA7 |
| MA8 the button shown on readable rows or missing in one place | R1 | RA9, RA1-RA3 |
| MA9 the V2 repair uses `run` instead of `write` (selection kept) | ref lifetime | RA11 |
| MA10 `finish` skips `keepMode` for every builder | D16 | RA10 (TS38) |
| MB1 the T1 carve-out admits any op | T1 | RB4 |
| MB2 forward skips the live-equals-`before` check | exact replace | RB4 |
| MB3 inverse accepts a non-empty, absent or null live list | exact undo | RB4 |
| MB4 `writeObjInPlace` skips the write (early return kept) | write | RB2 |
| MB5 module write mutates the live slot or skips `replaceModuleSlot` | dirty tracking | RB2 |
| MB6 the parser accepts `objListSet` on chat or lore, or with a tag | strict format | RB1 |
| MB7 `before` copied lossily (sorted keys) | byte-exact undo | RB3 |
| MB8 `already` accepts the `[]` side witness | witness | RB5 |
| MB9 inversion does not swap | undo | RB2, RB5 |
| MB10 `created` recorded on the replace | N3 | RB6 |
| MB11 the module writer applies the replace after later list ops | composite order | RB7 |
| MB12 `reset` accepted on another list | label | RB1 |

## Risks and trade-offs
- K1. Data held in the step only (I8). This is accepted by MC-6701/MC-6703, and Undo remains possible until the caps.
- K2. Removing a row may make a previously throwing `runTrigger` run (sizing §8; the catch was not traced, U2). See Q2.
- K3. Stage B is a format widening on the Android MVP (MC-350). Older builds refuse the record whole, which is accepted (MC-4862). The risk is a misapply bug instead of a refusal; RB1 and RB8 cover it.
- K4. The `buildWrittenModule` ordering is the most error-prone part of stage B (RB7, MB11).
- K5. Strict ref vs lore's search: after a concurrent outside edit, the user presses again. Accepted (MC-5450).
- K6. An oversize stage B step (RB9 unknown).

## Premises
- P1 REOPENED: `nonEntry` draft and completion (`objectListOps.ts:764-765`, `:935-946`).
- P2 REOPENED: the planner matches a non-object remove by text (`:1106-1116`). T1 (`:1062-1064`). P3 index-0 (`:1066-1067`, parser `:611`, item `:712`).
- P3 REOPENED: the trigger rules row (`objectLists.ts:168-179`): `noIndexZero:['v2']`, `whole:'list'`.
- P4 REOPENED: `refAt`, `finish`, `keepMode` and the delete builders (`triggerOps.ts:154-208`, `:340-356`, `:444-450`). The switch skips `finish` (`:291-308`).
- P5 REOPENED: `triggerRestoreRule` span acceptance and T3 after-check (`triggerRestore.ts:57-68`). `liveSpanOf` (`scriptMode.ts:50-55`).
- P6 REOPENED: the writers skip a non-list (`studioSetters.ts:774-777`, `:911-923`, `:995-1001`). The unknown-op refusal (`historyModel.ts:725-727`, `:762-785`; `studioHistoryStore.ts:92-99`).
- P7 REOPENED: the UI placements (`StudioScriptsForm.svelte:38-47`, `:425-473`; `StudioScriptsRows.svelte:51-68`; `StudioTriggerEvents.svelte:191-231`, `:535-547`, `:655-714`). Lore precedent (`git show b279ce517`). Card fixtures (`triggerOpsFixtures.test-helpers.ts:29-55`, `triggerOps.cardFixture.test.ts:124-132`).
- P8 INHERITED FROM SIZING: dirty-mark paths (`liveCharacterWrite.ts:13-24`, `ownerHistory.svelte.ts:1475,1485`); caps (`historyModel.ts:49-51`); runtime throws (§8); classic can replace a non-array list (§3); `objListAbsent` (`studioSetters.ts:346-349`).
- P9 INHERITED (brief/spec): set-aside keeps the bytes (spec 4.5, MC-1827(c)); Studio history is fork-only.

## Open items
- **Q1 (product, blocks RA6 only).** A damaged object row that no span names: V2-mode row 0, and any object row of a Lua or legacy-mode unreadable list.
  - (a) Untagged object remove, undo-only, like a non-object. **Recommended**: no span tells the truth. `v1` on a V2 row 0 is a listed item that can never be restored (the T3 after-check always refuses a `v2Header` row at index 0), and `v1` on a Lua row would restore into V1 lists, across modes (MC-4114).
  - (b) Tag `v1`: listed under MC-6701's literal text.
  - (c) A new span value: a history-core format widening, which would move this into stage B.
- **Q2 (product).** Should a user-visible note say removal may change how chats run? **Recommend no note.** U2 (whether callers catch the throw) is untraced, so the claim cannot be stated accurately. The alternative is one hint key under the inert-rows block.
- **Q3 (product, blocks RA7 only).** May the only V2 event be removed when it is damaged? **Recommend allow** (MC-6700: every damaged row), leaving a header-only V2 list. Alternative: keep classic's last-event limit.
- **Q4 (design default, Gate 1).** The deleted toast on a tagged V2 repair.
- **Q5 (design default, Gate 1).** Stage B label `reset` vs `replace`/`v1`.
- **Q6 (product, stage B).** A confirm sheet before Reset? **Recommend none** (MC-6700 analog; Undo covers it).
- **O1.** Confirm FX1-style that the card decoder keeps a non-array `triggerscript` verbatim (U3). This decides whether RB2's fixture is producer-built.
- **O2.** RB9 (oversize step) needs a diagnostic before stage B's Gate 1 closes.
- **O3.** Stage B is expensive to reverse once a release-signed build writes it: route it to senior-advisor (AGENTS.md).
- **O4.** Device rows: none required. All the behaviour is platform-neutral Svelte/TS, covered in jsdom. An optional PC-first look (MC-2394) at 360 px of the Remove button in the inert row, synthetic data.

Artifacts: this file only. No scratch, no repository writes.
