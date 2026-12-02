STATUS: ACCEPTED (Gate 1 round 2: Stage A [APPROVE]; Stage B [EDITORIAL], amendments A1-A5 at the end bind)

Record note: this is plan r3. The gate files it names (sizing.md, grill.md, advisor-1.md, gate1-report-1.md) are in `gate1/` next to this file; PLAN-r1.md and PLAN-r2.md, which r3 cites as its base, are kept here.

# #745 plan r3: Studio repair of unreadable trigger lists and rows (after Gate 1 round 1 [REJECT] and senior-advisor PROCEED WITH CHANGES)

## Summary
- Revision of PLAN-r2.md (same folder), which stays the reference for everything this file does not restate. r1 is still the reference wherever r2 says "as r1". MC-6700..6709 bind, including the clarifications under MC-6703, MC-6706 and MC-6707 (worktree `Agents/mc/745-plan.md`).
- The document has two parts, **Stage A** and **Stage B**, so Gate 1 can close each one separately. Shared sections come first and last: Changes from r2, Finding dispositions, Premises and Open items.
- **Stage A** (not history-core) is unchanged except for the toast action. The action is decided after landing, from the live list: Restore when a tagged item landed and `liveSpanOf(live)` equals the span the builder stamped, else Undo of the step (MC-6706 clarification; this closes Q7). RA15 and RA17 are tightened.
- **Stage B** (★ history-core) changes:
  - The stored op and the `reset` label are accepted for every object list the owner kind holds (MC-6703 clarification). The button and texts stay trigger-only.
  - The keep check names the step the landing carried, by id, and reads the real save planner instead of a second walk.
  - Where History stores nothing, the replace is refused, through `removalRefusal`'s phase branches and their messages (MC-6707 clarification). An emptying landing saves at once.
- No open product question remains. O1 is a check to run before stage B; if it finds that every producer normalises the list away, the maintainer is told.
- Base: worktree `.claude/worktrees/745-plan` at c75f83029. All files are CRLF.

## Changes from r2
1. (Gate 1 F1, advisor change 8)
   - The size check now targets the step this landing carried, by id: the top of `done` for a new step, a redo, a revert or a restore line, and the top of `undone` for an undo.
   - An undo is checked only when its executed ops empty a list. The undo of the Reset itself stays unchecked.
   - The check is answered by `planFull(...).baseline.parts.has(stepPart(id))`, the pattern `storedSizeOf` already uses. `walkOwner` is not refactored.
   - A new guard pins the service's default cap to `CAP_BYTES`.
   - I10, S14 and MB16 are rewritten. RB10 gains both undo-of-revert rows. RB12 is new.
2. (F2) The toast action is decided after landing from the live list. RA15 gains the whole-list row-0 tagged case (Restore). MA14 and K9 are rewritten.
3. (F3-F8)
   - F3: Q7 is closed by the MC-6706 clarification, and the status line drops "OPEN PRODUCT QUESTIONS".
   - F4: the refusal takes `list` from the emptying op, and the text is list-independent. The surface table is new. `StudioScreen.svelte` routes `obj`. `studioToasts.ts` stays unchanged, with a stated reason.
   - F5: K10 states that the keep guarantee holds at landing only.
   - F6: grill item 2 becomes PR known limitation KL2.
   - F7: the span table gains a note on a non-object row 0.
   - F8: RA17 asserts that the Remove part is absent before and present after.
4. (MC-6703 clarification, advisor changes 1 and 2)
   - The parser and the label accept the op on every list where `holdsObjList` and `objLabelAllowedFor` hold. The planner carve-out and completion key on the op.
   - `loreStepText` gets its forced case. `applyChatWrites` names the new write.
   - RB2b (lore and regex service rows) is new. RB1 and MB12 change to "refused on a list the owner kind does not hold".
5. (MC-6707 clarification, advisor changes 6, 7 and 9)
   - A phase refusal, using `removalRefusal`'s predicate and messages, runs before the session branch.
   - An emptying landing saves at once (narrowing only).
   - The key is renamed to `studioHistoryNoRoom` and worded by its real condition.
   - RB10 gains the phase and save rows.
6. (Advisor changes 3, 4, 5 and 10)
   - The planner rule is stated on the per-list working state (MB25 → RB7).
   - The third T1 site, `unreadableTableListOf`, gets a carve-out (MB26 → RB4).
   - A site table covers all 66 `'objSet'`/`'propSet'` literal lines.
   - I7 and K3 say what "clean" covers. RB8 splits into a store-level guard (RB8a) and a scratch run (RB8b).
7. (RA0, advisor next investigation 4)
   - Gate 1 ran RA0 at the pure level: PASS, 9/9, `g1scratch\u1-run.txt`. RA0 stays required as the service-level row.
   - O1 is kept as a check to run before stage B, and its consequence is stated.

---

# Stage A (not history-core)

## Requirements and scope (Stage A)
R1-R5, R7 and R8 as r2. R5 now reads: every landed repair shows one toast with one action, which is Restore where Restore can apply, else Undo of the step (MC-6706 clarification). Out of scope as r2.

Known limitations (PR lines):
- KL1 as r2 (a row with no JSON form shows no Remove).
- **KL2 (grill item 2, F6).** A tagged item removed from the whole-list body (a) at index ≥ 1 while row 0 is still damaged is listed in Recently deleted. Its Restore is refused (`modeDiffers`: `liveSpanOf` is null while row 0 is unreadable, `triggerRestore.ts:57-58`) until row 0 is repaired. Its toast offers Undo of the step instead. This is recorded as a PR known-limitation line, not as an MC entry.

## Approach and stages (Stage A)
Builder, write port, the four UI places, keys and ordering as r2. Changes:

**Span table note (F7).** The table keys on `modeOfRows(rows)` at build time:
- A list whose row 0 is not an object reads `v1` (`scriptMode.ts:37-44`).
- So a damaged object row at index ≥ 1 of `["x", LUA_ROW, {damaged}]` is tagged `v1` by the "Mode `v1`" column. It is **not** an MC-6704 cell, even though the list looks like Lua. This follows spec 4.3 ("the live mode at build time").
- The spec's span table states it, and RA6 gains this case as a control row (tagged, listed).

**Toast action (F2, MC-6706 clarification).** `postRepairToast(op, result, liveAfter)` is the one helper, called from all four places after `run` returns a landed result with `stepId`.
- `liveAfter` is the owner's live trigger rows read after landing, through the form's list accessor. It is not the view's rows from before the press, and it is not a per-view flag.
- **Restore** when `op.landedDeletedId() !== null` and `liveSpanOf(liveAfter) === op.landedSpan()`. `landedSpan()` is a new accessor on the repair op, returning the span the builder stamped, or null.
  - Call: `toasts.postDeleted(owner, deletedId, studioScriptsRowRemoved(name), studioScriptsRowRestored)`.
- **Undo** otherwise: every untagged cell, and a tagged item whose span the live list no longer offers. That covers (a) at index ≥ 1 with row 0 still damaged, and (a) row 0 when the new row 0 is Lua, V2 or damaged.
  - Call: `toasts.postAssetAction(owner, result.stepId, studioScriptsRowRemoved(name))`.
- Why the span match is enough (INFERRED from `triggerRestore.ts:57-68` and `scriptMode.ts:37-55`): `triggerRestoreRule` accepts a `v1`/`v2` item exactly when the span matches and the re-insert keeps the mode.
  - A `v1` item stamped at index 0 had a row 0 that read V1 at build time, so re-inserting it at index 0 keeps V1.
  - A `v2` item is never stamped at index 0, and `liveSpanOf([])` is `v1`, so an emptied V2 list never offers Restore to a `v2` item.
  - RA15 asserts that every Restore row's action actually lands.
- (b) and (c) keep their r2 outcome (always Restore for a tagged item). That now comes out of the rule instead of the view.
- `studioToasts.ts` is unchanged.

## Expected files (Stage A)
As r2. `triggerOps.ts` also gains `landedSpan()` on the repair op. No `studioToasts.ts` change.

## Invariants and compatibility (Stage A)
I1-I3′, I9 and I11 as r2. I11′: the action is Restore iff a tagged item landed and `liveSpanOf(liveAfter)` equals its stamped span; else step Undo. `.bin`/MC-175/MC-350 as r2: stage A stores only shapes c75f83029 already parses (Gate 1 executed this at the pure level).

## Acceptance scenarios (Stage A)
S1-S11 and S13 as r2. S12′ (MC-6706 clarification): after each repair in (a)-(d), exactly one toast.
- Its action is Restore when the landed item is tagged and the live list's span equals the stamped span:
  - (b) and (c) tagged;
  - (a) row 0 tagged `v1` when the new row 0 is readable V1 or the list is now empty.
- Its action is Undo of the step otherwise:
  - every untagged cell;
  - (a) index ≥ 1 with row 0 still damaged;
  - (a) row 0 when the new row 0 is Lua, V2 or damaged.
- A Restore action puts the row back at its index. An Undo action restores the bytes while the step is on top, and the toast is retired when another step lands.

## Required tests (Stage A)
RA0-RA14 and RA16 as r2, except where a row below replaces them. RA0's pure level was executed by Gate 1: PASS, 9/9, `g1scratch\u1-run.txt`, against c75f83029 source in scratch. RA0 stays a required service-level row (ownerHistory with the delta store).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RA0 (U1) | As r2, at the **service** level: plan, undo/redo bytes, delta-store round trip, `already` | C (expected PASS on c75f83029; a failure makes A ★) | c75f83029: PASS expected. The pure level has already passed (Gate 1) | as r2 |
| RA6′ | S5 as r2, plus the F7 control: `["x", LUA_ROW, {comment:'d'}]` removing row 2 is **tagged `v1`** and listed | R (the MC-6704 cells) / C (the F7 control) | as r2. The F7 control is a compatibility guard on stage A's own table and passes before and after the table is final. DESIGNED, NOT DEMONSTRATED | decoder-built lists as r2 |
| RA15′ | S12′ in jsdom with a fake toast host. One toast per repair in (a)-(d), with text `studioScriptsRowRemoved`. Restore rows: (b) tagged, (c) tagged, (a) row-0 tagged `v1` with a readable V1 row 1, and (a) row-0 tagged `v1` on a one-row list; the action calls `restoreDeleted` and the row returns at its index. Undo rows: untagged in each of (a)-(d), (a) index-2 tagged with row 0 damaged, and (a) row 0 tagged `v1` with a Lua row 1; the action replays undo with `expectTop` and the bytes return. Another landed step retires the toast. A refused repair posts none | R | Stage-internal base "repair without toast": no toast, assertion fails. Stage-internal base "action from the view" (r2's rule): the (a) row-0 Restore rows get Undo, and the assertion fails. c75f83029: no button. DESIGNED, NOT DEMONSTRATED | as r2, plus `[{comment:'d', effect:[{type:'x'}]}, READABLE_V1]` and `[{comment:'d'}]` via the decoder |
| RA17′ | (d) as r2, **plus** (F8): `[data-part=studio-scripts-unreadable-remove]` is absent in the Lua and legacy bodies on c75f83029 and present, once per damaged non-head row, after the change | R | c75f83029: the remove part is absent (count 0 where 1 is expected). DESIGNED, NOT DEMONSTRATED | as r2 |

## Mutants to kill (Stage A)
MA1-MA13 and MA15-MA17 as r2.

| Mutant | Rule it breaks | Test that must fail |
|---|---|---|
| MA14a: action decided by view ((a) always Undo) | MC-6706 clarification | RA15′ (a) row-0 Restore rows |
| MA14b: Restore whenever tagged, ignoring the live span | MC-6706 clarification (Restore only where it can apply) | RA15′ (a) index-2 with damaged row 0, and (a) row 0 with a Lua row 1 |
| MA18: `liveAfter` read before landing (the pre-press rows) | F2 (decided after landing) | RA15′ (a) row 0 on a one-row list. The pre-press rows have an unreadable row 0, so `liveSpanOf` is null and the toast posts Undo; the test expects Restore |

## Risks and trade-offs (Stage A)
K1, K2, K5 and K8 as r2.
- K9′: the toast action is a pure function of the landed op and the live list. KL2 is the one listed-but-not-restorable case, and its toast offers Undo.

---

# Stage B ★ (history-core, alone, stored-format widening)

## Requirements and scope (Stage B)
- R6′ (MC-6703 and its clarification, MC-6708).
  - The stored op `objListSet` is accepted for every object list the owner kind holds (`holdsObjList`, `historyModel.ts:129-131`). That covers lore on character, chat and module records, regex on character, module and preset records, members on group records, and trigger on character and module records.
  - Only the trigger list gets the "Replace with an empty list" button, builder and texts. It is one undoable step, with no confirm and with a toast.
- R6b (MC-6707 and its clarification). An emptying landing is refused, with a named message and nothing changed, in two cases:
  - History stores nothing: phase `memoryOnly` with any reason, `session` included, or `ready` with reason `unwritable`. The refusal uses `removalRefusal`'s rule and messages.
  - The step the landing carried would not be in the stored record.
- R7 and R8 as r2.
- Out of scope:
  - lore, regex and member builders, buttons and texts;
  - a headroom rule;
  - recovery of set-aside records (MC-011);
  - a size refusal for any other step (advisor DO NOT).

## Approach and stages (Stage B)
Op shape, parser key set, draft, completion copy, inversion, module `created`, `already` witness, builder and UI as r1. The changes:

**Acceptance (MC-6703 clarification).**
- `parseObjOp` accepts `objListSet` with any `ObjListName`; r1's "must have a restore rule" is dropped.
- `isOpAllowedFor` (`historyModel.ts:529-537`) gets `case 'objListSet': return holdsObjList(kind, op.list)`.
- The label action `reset` joins `OBJ_ACTIONS` (`objectListOps.ts:136-168`) with no per-list rule. Acceptance of the label goes through `objLabelAllowedFor` (`historyModel.ts:148-150`).
- Step texts:
  - `triggerStepText` gains `case 'reset'` → `studioScriptStep.Reset`.
  - `loreStepText` is an exhaustive switch (`objListCopy.ts:77-100`), so it gets `case 'reset'`, returning the existing `replace` text (`studioLoreStepEdit(fieldText(label.field), name)`). There is no new lore key, because MC-6703 keeps texts trigger-only.
  - Regex and member texts fall to their `default`.

**Completion and the three T1 sites, keyed on the op.**
1. `unreadableTableListOf` (`objectListOps.ts:820-830`, called at `ownerHistory.svelte.ts:1090`) skips an `objListSet` draft. Every other draft on that list is still named `unreadable` (MB26).
2. `completeObjOps` handles an `objListSet` draft before `listOf` (`:906-909`). It reads the raw value through `LiveReader.objListRaw?(list)`.
   - The character, chat and module readers implement `objListRaw`. Session readers do not, and need not (see the phase refusal).
   - A reader without it refuses the draft with `precondition`.
3. The planner's `applyOne` carve-out (`:1062-1074`), by the working-state rule below.

**Planner rule on the working state (advisor change 3).**
- `planObjStep` keeps one working state per list, seeded by one read: rows (`unknown[]`) or a non-array value (`{raw: JsonValue}`), plus whether the property was present at seeding.
- `listOf` returns rows, or null for a non-array state, so T1 is unchanged for every other op.
- Forward (`before` non-array → `[]`): the working state must be a non-array value canonically equal to `before`, else `changed`. Then the working state becomes `[]`.
- Inverse (`[]` → non-array): the working **rows** must be empty and the property present, else `changed`. Then the working state becomes the non-array `after`.
  - The raw live value is never consulted for this test. In a revert or a restore line, the earlier removes in the same plan have emptied the working rows while the live list still holds them (MB25 → RB7).
- A planner meeting an `objListSet` on a list whose reader has no `objListRaw` refuses `changed`. A record that names a list the reader cannot read raw therefore never plans a write.

**Writers.** These are if-chains, not compiler-enumerated (advisor change 5):
- `writeObjInPlace` handles the op before the `listOfHolder` early return.
- `applyCharacterWrites` adds the case.
- `buildWrittenModule` uses r1's `replaced` map, generic per property, so module lore, regex and trigger all go through it.
- `applyChatWrites` (`studioSetters.ts:1092-1100`) adds `objListSet` to its obj condition, which is what reaches chat lore.

**Site table**: every non-test line with an `'objSet'` or `'propSet'` literal. Raw 66 lines in 10 files, listed 66, COMPLETE (command under Premises P29).

| File: lines | Disposition |
|---|---|
| `objectListOps.ts`: 91, 100, 107-108 (op and write types) | handles: add `ObjListSetOp` and the `ObjWrite` variant |
| `objectListOps.ts`: 176 (`isObjFamilyOp`) | handles: add |
| `objectListOps.ts`: 421-433 (`invertObjOp`) | handles: swap `before`/`after` |
| `objectListOps.ts`: 439 (`journalListOf`) | handles: falls to `op.list` (not `propSet`) |
| `objectListOps.ts`: 640-674 (`parseObjOp`) | handles: new case, keys as r1, any `ObjListName` |
| `objectListOps.ts`: 766-767 (`ObjDraft`) | handles: draft `{op:'objListSet', list, after: []}` |
| `objectListOps.ts`: 822 (`unreadableTableListOf`) | handles: skips `objListSet` |
| `objectListOps.ts`: 887-900 (completion, `propSet` branch) | handles: an `objListSet` branch is added beside it, before `listOf` |
| `objectListOps.ts`: 965-986 (completion `objSet` case) | ignores: other cases are unaffected, because `objListSet` returns earlier |
| `objectListOps.ts`: 1069 (`applyOne` T1) | handles: the working-state carve-out |
| `objectListOps.ts`: 1129-1150 (`applyOne` cases) | handles: new case emitting the write |
| `objectListOps.ts`: 1180 (tagged-run member check) | handles: an `objListSet` member is refused (r1) |
| `objectListOps.ts`: 1302-1317 (`journalAppend` merge) | ignores: it merges only same-op `objSet`/`propSet` pairs, so an `objListSet` appends as its own entry |
| `historyModel.ts`: 533, 535 (`isOpAllowedFor`) | handles: `holdsObjList` |
| `historyModel.ts`: 1324-1325 (`invertOp`) | handles: delegates to `invertObjOp` |
| `historyModel.ts`: 1673-1674 (per-op apply) | handles: joins the obj-family `failed` group |
| `historyModel.ts`: 1730-1731 (per-op holds) | handles: joins the obj-family `false` group |
| `historyModel.ts`: 3511-3526 (open-step merge) | ignores: it returns null for any other pair, and the Reset label's coalesce key is null |
| `studioSetters.ts`: 760, 864-865, 937, 1096 | handles: the four writers above |
| `triggerOps.ts`: 178 (draft simulation in `finish`) | ignores: `buildListReset` returns its draft without `finish` |
| `triggerOps.ts`: 229; `loreListOps.ts`: 132; `regexListOps.ts`: 64; `groupMembers.ts`: 87; `loreSettingsOps.ts` ×6 | ignores: builders that emit only `objSet`/`propSet` |
| `groupTarget.ts`: 114, 117, 154, 186; `presetTarget.ts`: 327, 330 | ignores: session adapters. Their write types narrow to `Exclude<ObjWrite, {op:'propSet'\|'objListSet'}>`. They are unreachable because the phase refusal precedes the session branch (session owners are `memoryOnly('session')`) |

The coder applies the same disposition to sites that name only `'objInsert'`/`'objRemove'` (r1: `listingEffectOf`, `mixedListOf`, `hasInsertOrRemove`/`listRestoreWrite`) and adds them to this table in the PR.

**Emptying-landing gate in `applyStudioWrite` (MC-6707 and its clarification).** "Emptying" means `planned.objExecuted` contains an `objListSet` whose `after` is canonical `[]`. Everything below is decided before any write, mark, record assignment or save.
1. **Phase refusal**, placed after the risky-flag gate and **before** the session branch (`ownerHistory.svelte.ts:1396`).
   - It calls `removalRefusal(phase, undefined, isModuleTarget(target))` (`:1618-1633`). With `undefined` (an absent retained key) only the phase branches can answer.
   - It refuses with that function's `AssetRefusal` and the existing texts: `studioAssetRefusalNoUndo`, `…OtherTabCharacter` and `…OtherTabModule` (`studioToasts.ts:25-27`).
   - This covers `memoryOnly` with every reason (`session` included) and `ready`/`unwritable`.
2. A `noWrite` landing cannot carry an emptying op: the `already` witness refuses the live `[]` side (r1, Gate 1 verified).
3. **Keep check**, placed right after `const next = planned.land(...)` (`:1457`) and before `getMarkCount()` (`:1470`).
   - Carried id: on a replay with `direction === 'undo'` it is `next.record.undone.at(-1).id`; otherwise `next.record.done.at(-1).id`. A replay moves exactly one step (`historyModel.ts:3613-3633`). A revert and a restore line commit a new step.
   - Kept: `planFull({ ...next.record, ownerKey: owner }, 'probe', ownerCapFor(capBytes), new WeakMap()).baseline.parts.has(stepPart(carriedId))`. `owner` is a `StoredOwnerKey` here, because session targets returned earlier; the coder narrows with `isStoredOwnerKey`.
   - This is the store's own measurement by construction: no new walk and no `take` refactor. `studioHistoryStore.ts` changes only by its comment line.
   - Not kept → `{ok:false, reason:'precondition', obj:{list: emptyingOp.list, kind:'tooLarge'}}` (F4: the list comes from the op).
4. **Save at once** (advisor change 7). In `ready`, a landed emptying write calls `fireSave(slot)` instead of `requestSave` (`:1493-1499`), as a removal-type asset write does. This narrows the window in which only page memory holds the old value. It does not guarantee the save lands.

What the check never covers:
- An undo or redo of a step whose executed ops do not empty, such as the Reset's own undo (`[] → X`).
- Any landing without an `objListSet`.

**Cap.**
- `OwnerHistoryDeps.historyCapBytes?: number`, used as `deps.historyCapBytes ?? CAP_BYTES`, with `CAP_BYTES` imported from `studioHistoryStore.ts`. The service passes nothing; production builds the store with the same default (`studioStoreWorker.ts:13` → `studioStoreIdb.ts:81`).
- RB12 pins the default. Tests that inject a cap also build the memory store double with the same `capBytes` (`tests/studioStoreDoubles.ts:118`).

**Refusal text (F4, advisor change 9).**
- `ObjRefusal.kind` gains `tooLarge` (`historyModel.ts:1061-1064`).
- `objRefusalText` gains `case 'tooLarge': return language.studioHistoryNoRoom`, the same for every list. There is no `objectLists.ts` table entry, because lore and regex have no restore rule and the text is not list-specific.
- Key `studioHistoryNoRoom`: "History has no room to keep this change, so nothing was changed." (ko proposal "기록에 이 변경을 보관할 공간이 없어 아무것도 바꾸지 않았습니다.", translator-owned).

Surfaces that can receive an emptying-landing refusal:

| Surface | Reads `obj` today | r3 |
|---|---|---|
| Reset button, `StudioScriptsForm.svelte` (`scriptsRefusalText`, `:96`) | yes | unchanged |
| `StudioHistoryPanel.svelte:183` (undo, redo, revert) | yes | unchanged |
| `StudioRestoreSheet.svelte:169` (restore line, restore point) | yes | unchanged |
| Ctrl+Z/Ctrl+Y notice, `StudioScreen.svelte:196` | **no** (`refusalTextOf`). It would show "The value has changed since" (`en.ts:3124`), which is false here | **changed** to `objRefusalText(result) ?? refusalTextOf(result)`, as the panel does. Other obj kinds on Ctrl+Z now show the panel's text too (RB13; the existing `StudioScreen.history` rows assert notice equals panel and stay green) |
| Toast Undo (`studioToasts.ts:264`, `refusalTextOf`) | no | **unchanged**. It can never receive this refusal: the only toasts on steps that carry an `objListSet` are the Reset's, and their Undo executes `[] → X`, which never empties. The callers of `postAssetAction` and `postUndoAction` include no revert or restore step (P27). `postDeleted` already reads `obj` (`:304`) and only inserts |

The phase refusal's `AssetRefusal` texts reach every surface through `refusalText` already.

## Expected files (Stage B)
- As r1/r2, minus the `objectLists.ts` message-table entry. Changed files:
  - `objectListOps.ts`: op, parser, draft, the three T1 sites, the working state, writes, invert;
  - `historyModel.ts`: `isOpAllowedFor`, `ObjRefusal.kind`;
  - `ownerHistory.svelte.ts`: dep, phase refusal, keep check, save at once, `objListRaw` readers if they live there;
  - `studioSetters.ts`: four writers, `objListRaw` on the readers;
  - `studioHistoryStore.ts`: comment line only;
  - `groupTarget.ts`, `presetTarget.ts`: type narrowing only;
  - `objListCopy.ts`: `tooLarge` case, trigger and lore `reset` cases;
  - `triggerOps.ts`: `buildListReset`;
  - `StudioScriptsForm.svelte`: button and toast;
  - **`StudioScreen.svelte`**: one line;
  - `en.ts` plus 7 locales, 4 keys: `studioScriptsUnreadableReset`, `studioScriptStep.Reset`, `studioScriptsListReplaced`, `studioHistoryNoRoom`;
  - spec: 4.1 labels, 4.5, T1, D14, the op's every-list acceptance, MC-6707's rule.
- Tests:
  - `ownerHistory.listReset.svelte.test.ts` (RB2, RB2b, RB4-RB7, RB10, RB12);
  - `historyModel`/`objectListOps` parser rows (RB1);
  - `studioHistoryStore` set-aside row (RB8a);
  - `StudioScreen.history.svelte.test.ts` addition (RB13);
  - form rows (RB11).

## Invariants and compatibility (Stage B)
- I1-I6 as r1.
- I7′ (MC-350, advisor change 10). What "an older build refuses cleanly" covers, read at c75f83029 (INHERITED FROM the advisor's reading, not reopened):
  - an unknown op returns null, which refuses the step, the record and the owner read;
  - the load classifies the record as foreign;
  - the next save copies the header to `xh:` and writes a fresh generation without deleting the newer one.
  - Limits:
    - (a) `xh:` is keep-in-place only. Nothing reads it back, so after an older build writes its own record, no build can Undo the replace.
    - (b) Eviction works from headers and deletes whole records of owners the build never loaded, the newer record included.
- I8′ as r1 I8, plus K10.
- I10′ (MC-6707, F1). An emptying landing lands only when the step it carried (top of `done`, or top of `undone` for an undo) is a kept part of `planFull` on the record as it would be committed. The check precedes every write, mark, record assignment and save. A landing whose executed ops do not empty, including the Reset's own undo, is never checked.
- I12 (MC-6707 clarification). An emptying landing in `memoryOnly` (any reason) or `ready`/`unwritable` is refused before the session branch, with `removalRefusal`'s answer.
- I13. The op is accepted exactly where `holdsObjList(kind, list)` holds. A reader without `objListRaw` never plans it.

## Acceptance scenarios (Stage B)
S10, S11 and S15 as r1/r2. S14′:
- With an injected cap, a Reset whose step would not be kept is refused with `studioHistoryNoRoom`. The live value is the same object with the same bytes, the mark count, record, journal and open step are unchanged, and no save is requested.
- Just under the cap it lands. Deleted items count, so a small list is refused when Recently deleted fills the share.
- A redo that would no longer be kept is refused.
- The undo of a revert of a Reset lands when the moved step fits, even if the top of `done` does not. It is refused when the moved step does not fit.
- The Reset's own undo lands even where the Reset step would no longer be kept.

New scenarios:
- S16 (MC-6707 clarification). In `memoryOnly` (`noLocks`, `otherTab`), in `ready`/`unwritable` and on a session owner, an emptying landing is refused with `removalRefusal`'s text and nothing changes.
- S17. In `ready`, an emptying landing saves without waiting for the debounce.
- S18 (MC-6703 clarification). Reset, undo and redo of lore on character, chat and module, and of regex on character and module, built from a test draft, give exact bytes and mark the owner.
- S19. A Ctrl+Z redo refused for size shows `studioHistoryNoRoom` in the Studio notice.

## Required tests (Stage B)
RB3, RB5, RB6, RB9 and RB11 as r2.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RB1′ | Parser and kind acceptance: `objListSet` accepted on lore (character, chat, module), regex (character, module, preset), members (group) and trigger (character, module). Refused on a list the kind does not hold (trigger on chat; lore on group), with both sides non-array, with neither side `[]`, with `null` as the old side, with a tag or `created`, or with an extra key. The `reset` label is accepted on every held list and refused on a list the kind does not hold | R (acceptance) / C (refusals) | c75f83029: acceptance refused (unknown op). DESIGNED, NOT DEMONSTRATED | records written by the stage B service; refusal copies edited in exactly the named key |
| RB2b | S18: service-level reset, undo and redo for lore on character, chat and module, and regex on character and module, via a test draft; bytes and dirty mark per holder (`applyChatWrites` for chat) | R | c75f83029: completion refuses (`listOf` null), so the asserted `[]` is not written. DESIGNED, NOT DEMONSTRATED | decoder- or save-codec-built holders if O1 confirms verbatim, else synthetic, and the row says so |
| RB4′ | As r1, plus: an `objInsert` draft on a non-array trigger list is still refused naming `unreadable` (`unreadableTableListOf`), while the reset draft passes it | R/C | c75f83029: the reset draft is named unreadable (the expected landing fails) | as RB2 |
| RB7′ | As r1 (composite: replace, V2 switch, then restore line or revert to start: visit-start bytes, character and module), now explicitly the working-state rule | R | MB25 stage-internal: the revert is refused `changed` | as RB2 |
| RB8a | Store level, current build: a record whose step names an op this build does not know (the current serializer, with one op renamed) loads as foreign/unreadable. The first save leaves every key of that generation and adds `xh:`. An eviction plan over headers names an unloaded owner whole (limit b, documented) | C (passes before and after; stands for "an older build") | c75f83029: PASS expected | built by `serializeEntry`/`serializeIndex`/`serializeHeader` |
| RB8b | c75f83029 scratch checkout reads a real stage B record: refused whole, bytes kept | D | — | records from RB1′ |
| RB10′ | S14′ and S16-S17 with an injected `historyCapBytes` and a matching store double. Rows: (1) too large → `studioHistoryNoRoom`; live identity and bytes, `getMarkCount`, record, journal and no save unchanged; (2) just under lands; (3) deleted items fill the share → refused; (4) redo refused; (5) **F1-i**: `done=[Reset(X), Revert(X)]`, 2X > owner cap ≥ X, undo of the revert lands; (6) **F1-ii**: Reset, a large step B, revert to before the Reset (the revert holds X+B > cap), undo of the revert refused and nothing changed; (7) the Reset's own undo lands after deleted items fill the share; (8) lore test draft too large → `obj.list === 'lore'`; (9) `memoryOnly` `noLocks` → `asset-no-undo`; `otherTab` → `asset-other-tab-character` / `-module`; `ready`/`unwritable` → `asset-no-undo`; preset regex test draft → `asset-no-undo`; (10) `ready`: an emptying landing reaches the store before the debounce elapses (fake clock); a non-emptying obj edit does not | R | Stage-internal base "stage B without the gate": rows 1, 4, 6, 8 and 9 land and write `[]`, and the assertions fail. DESIGNED, NOT DEMONSTRATED | `cardWith(big object)` via the decoder if O1 confirms verbatim, else synthetic (the row says so); module via the decoder |
| RB12 | Default cap guard: with no `historyCapBytes`, a Reset whose step exceeds `ownerCapFor(CAP_BYTES)` by a few bytes is refused, and one under it lands | C (stage-internal; guards the pin) | passes on the finished stage; fails under MB24 | generated string value sized from `ownerCapFor(CAP_BYTES)` |
| RB13 | S19: Ctrl+Z/Ctrl+Y notice shows `objRefusalText` (`tooLarge` → `studioHistoryNoRoom`); existing `StudioScreen.history` rows stay green | R (new row) / C (existing rows) | Stage-internal base "stage B without the `StudioScreen` line": the notice shows `studioRefusalPrecondition`. DESIGNED, NOT DEMONSTRATED | service with an injected cap, as RB10′ |

**RB9 (D, required before Gate 2).** As r2, measuring the `planFull`-based check: the largest old value that lands with 0 and with 50 typical deleted items at the real cap, and the check's wall time for a 2 MB value on the dev PC (hardware named; best-case numbers). Do not optimise before measuring (advisor next investigation 5).

## Mutants to kill (Stage B)
MB1-MB5, MB7-MB11, MB13, MB14, MB17 and MB18 as r2. MB15 (a re-derived formula) cannot arise by construction and is replaced.

| Mutant | Rule it breaks | Test that must fail |
|---|---|---|
| MB6′: parser accepts `objListSet` on a list the kind does not hold, or refuses a held one | MC-6703 clarification | RB1′ |
| MB12′: `reset` label accepted on a list the kind does not hold | label acceptance | RB1′ |
| MB15′: check uses the store cap without `ownerCapFor` | owner share | RB10′ row 1 |
| MB16′: check targets the top of `done` on an undo landing | F1 | RB10′ row 5 |
| MB16b: undo landings exempt from the check | F1, MC-350 | RB10′ row 6 |
| MB16c: check triggers on any `objListSet` (the Reset's undo checked) | F1 | RB10′ row 7 |
| MB20: refusal `list` hard-coded `'trigger'` | F4 | RB10′ row 8 |
| MB21: phase refusal omitted | MC-6707 clarification | RB10′ row 9 |
| MB22: phase refusal placed after the session branch | MC-6707 clarification | RB10′ row 9 (preset) |
| MB23: `requestSave` instead of `fireSave` after an emptying landing | advisor change 7 | RB10′ row 10 |
| MB24: service default cap differs from `CAP_BYTES` | cap pin | RB12 |
| MB25: inverse checks the raw live value instead of the working rows | advisor change 3 | RB7′ |
| MB26: `unreadableTableListOf` skips every draft on a non-array list | T1 | RB4′ |
| MB27: Ctrl+Z notice ignores `obj` | F4 | RB13 |
| MB28: `applyChatWrites` ignores `objListSet` | MC-6703 clarification | RB2b chat row |

## Risks and trade-offs (Stage B)
- K1 and K4 as r1.
- K3′: the format widening (MC-4862), with I7′'s two limits. RB1′, RB8a and RB8b cover the refusal.
- K6′ as r2: a stored list too large for History stays unrepairable in Studio. The refusal text says so.
- K7′: the check serializes the kept record once per emptying landing, bounded by the owner share plus one entry (RB9).
- **K10 (F5, MC-6707 consequence).** The keep guarantee holds at landing only. The old value can still leave History later:
  - after 100 newer steps;
  - when newer steps or deleted items fill the owner's share;
  - when edits to other owners push the store past 4 MiB, which evicts the least recently touched owner whole.
  - History lives in IndexedDB only, so it is in no backup and on no other device.
- K11: under MC-6707's chosen "same message", the other-tab refusal reads "Open this character in one tab to remove assets", even though the action is a list replace. That wording is the maintainer's choice and is recorded, not reopened.
- K12: the repair is unavailable wherever the owner is `memoryOnly`, including a hosted build over plain HTTP without Web Locks (MC-6707 clarification states this). Tauri and Android are unaffected.

---

## Finding dispositions
| Finding | Disposition |
|---|---|
| G1 F1 (blocks-merge) | ADDRESSED: carried step by id, undo checked only when emptying, the Reset's undo unchecked, real planner; I10′, S14′, MB16′/MB16b/MB16c, RB10′ rows 5-7, RB12 |
| G1 F2 | ADDRESSED: decided after landing from the live list; S12′, RA15′, MA14a/MA14b/MA18, K9′ |
| G1 F3 | ADDRESSED: Q7 closed by the MC-6706 clarification; status line |
| G1 F4 | ADDRESSED: list from the op, list-independent text, surface table, `StudioScreen.svelte` routes `obj` (RB13, MB27). REBUTTED in part, with source: the toast Undo cannot receive this refusal, because its steps' undo never empties (`studioToasts.ts:234-313`; `postAssetAction`/`postUndoAction` callers, P27); `studioToasts.ts` therefore stays unchanged. The reviewer answers ACCEPTED or NOT ACCEPTED |
| G1 F5 | ADDRESSED: K10 |
| G1 F6 | ADDRESSED: KL2, a PR known-limitation line |
| G1 F7 | ADDRESSED: span-table note, RA6′ control |
| G1 F8 | ADDRESSED: RA17′ |
| Advisor 1 | ADDRESSED: maintainer chose every list (MC-6703 clarification); acceptance, RB1′, RB2b |
| Advisor 2 | ADDRESSED: label on every held list, lore text case, RB1′, MB12′ |
| Advisor 3 | ADDRESSED: working-state rule, MB25 → RB7′ |
| Advisor 4 | ADDRESSED: `unreadableTableListOf` carve-out, MB26 → RB4′ |
| Advisor 5 | ADDRESSED: site table (66/66) plus the `objInsert`-only follow-through |
| Advisor 6 | ADDRESSED: maintainer chose refuse (MC-6707 clarification); phase refusal, RB10′ row 9, K12 |
| Advisor 7 | ADDRESSED: `fireSave`, stated as narrowing; MB23 |
| Advisor 8 | ADDRESSED: `planFull` probe, cap pin RB12/MB24 |
| Advisor 9 | ADDRESSED: `studioHistoryNoRoom` |
| Advisor 10 | ADDRESSED: I7′ limits, RB8a/RB8b |
| Advisor MC-6707 consequence | ADDRESSED: K10 |
| Advisor next investigation 3 (RA0) | ADDRESSED: pure level executed by Gate 1 (PASS 9/9); service row kept |
| Advisor next investigation 4 (O1) | ADDRESSED: kept as a check before stage B, with its consequence (Open items) |
| Grill items 1-14 | as r2, with item 2 now KL2 and item 4's action shape closed by the MC-6706 clarification |

## Premises
P1-P18 as r1/r2 (REOPENED or INHERITED as marked there). New, all REOPENED at c75f83029 this round:
- P19: `CAP_BYTES`/`ownerCapFor` (`studioHistoryStore.ts:17-25`); `stepPart` (`:128`); the walk and its stop rule (`:621-698`); `planFull` returns a baseline whose `parts` are exactly the kept parts (`:708-759`); `storedSizeOf` pattern (`:782-784`).
- P20: production cap: `studioStoreWorker.ts:13` calls `createStudioStoreIdb()`, and `capBytes = options.capBytes ?? CAP_BYTES` (`studioStoreIdb.ts:81`). Double: `tests/studioStoreDoubles.ts:118`.
- P21: `applyStudioWrite` order (`ownerHistory.svelte.ts:1383-1514`): session branch `:1396-1398`, `noWrite` `:1408-1426`, land `:1457`, marks `:1470`, writes `:1472-1486`, commit `:1490`, `fireSave`/`requestSave` `:1493-1499`, `stepId` = top of `done` `:1514`.
- P22: `removalRefusal` (`:1616-1633`); `AssetRefusal` (`:151`); texts (`studioToasts.ts:25-27`, `en.ts:3320-3322`).
- P23: session owners are `memoryOnly('session')` (`ownerPhase.ts:101,146`). Preset holds regex, group holds members (`sessionKinds.ts:257,261`, folded by `objHolderKinds`, `historyModel.ts:108-131`).
- P24: a replay moves exactly one step (`historyModel.ts:3604-3633`; `replayTargetIds`, `ownerHistory.svelte.ts:1642-1651`). A replay's planned result carries `objExecuted` except on `already`/drop (`:1216`). The obj intent carries it at `:1119`.
- P25: `liveSpanOf`/`modeOfRows` (`scriptMode.ts:37-55`); `triggerRestoreRule` span and mode checks (`triggerRestore.ts:57-68`).
- P26: refusal surfaces. `StudioScreen.svelte:196` uses `refusalTextOf` only. `StudioHistoryPanel.svelte:183`, `StudioRestoreSheet.svelte:169` and `StudioScriptsForm.svelte:96` read `obj` first. `studioToasts.ts:264` (`refusalTextOf`) and `:304` (`obj` first). `objRefusalText` (`objListCopy.ts:38-57`). `studioRefusalPrecondition` (`en.ts:3124`).
- P27: `postAssetAction`/`postUndoAction` callers: the asset lists, emotion list, merge preview, bias list, portrait section and toggle builder/uses. None posts for a revert or restore step (grep of non-test `src`, 14 call lines).
- P28: `unreadableTableListOf` (`objectListOps.ts:817-830`), called at `ownerHistory.svelte.ts:1088-1093`. Planner working map and T1 (`objectListOps.ts:1043-1074`).
- P29: site inventory. Command (Git Bash, worktree): `grep -rn "'objSet'\|'propSet'" src/ts src/lib --include=*.ts --include=*.svelte | grep -v "\.test\.\|test-helpers\|/tests/"`. Result: 66 lines in 10 files, matching the advisor's per-file counts. Per-line dispositions above, COMPLETE.
- P30: `loreStepText` is exhaustive with no default (`objListCopy.ts:77-100`). Member text has a default (`:105-113`); regex and trigger texts have defaults.
- P31: `holdsObjList`, `objLabelAllowedFor` and `isOpAllowedFor` (`historyModel.ts:129-150`, `:529-537`); `ObjRefusal` (`:1058-1064`).
- P32: writers (`studioSetters.ts:757-777`, `:862-867`, `:937`, `:1092-1100`); session adapter types (`groupTarget.ts:114-117`, `presetTarget.ts:327-330`).
- P33: `StudioScreen.history.svelte.test.ts:386-493` asserts that the notice equals the panel's `studioRefusalPrecondition`.
- INFERRED:
  - a span match implies Restore accepts the cells this repair stamps (P25);
  - the toast Undo never carries an emptying op (P27 plus the builders);
  - `planned.land` is pure (Gate 1 confirmed by reading).
- INHERITED FROM the advisor (not reopened): `xh:` is only tested for existence; eviction works from headers; Web Locks is absent on plain HTTP.

## Open items
- **O1 (check before stage B, advisor next investigation 4).** Confirm with the producer itself whether the card decoder and the store2 save codec keep a non-array `triggerscript`/`trigger` (and the lore and regex properties) verbatim.
  - Kept verbatim: the RB2/RB2b/RB10′ fixtures are producer-built.
  - Normalised away by every producer: the non-array state can come only from data written outside those producers. The orchestrator then tells the maintainer before stage B is built, because MC-6703 was chosen over deferring "until the state is seen". Stage A is unaffected either way.
- O3: the senior-advisor challenge is done (PROCEED WITH CHANGES). Its changes are applied above, and stage B returns to Gate 1.
- O4: no device rows. The optional 360 px PC look as r2.
- O5: leftover, as r2 (`postDeleted`'s hard-coded `failedText`).
- O6 (note, not a product question): preset regex and group members are accepted by the parser (`holdsObjList`), but every emptying landing there is refused by the phase rule (`memoryOnly('session')`), and their adapters never receive the write. A later session builder would need a stored History first.
- No location survey is needed.

Artifacts: this file. Scratch: `/tmp/sites745.txt` (Git Bash temp, outside every repository; the site grep output). No repository writes, and no git or index operations. Sources read: the four inputs the brief names, PLAN-r1.md stage B (by r2's reference), Gate 1's `g1scratch\u1-run.txt`, and the worktree sources cited in P19-P33.

## Amendments from Gate 1 round 2 (binding, stage B; `gate1/gate1-report-2.md` B1-B5)

Gate 1 round 2 gave stage A [APPROVE] with no findings and stage B [EDITORIAL]. These amendments are carried into the stage B implementation brief as a numbered checklist (MC-329); the plan text above is not rewritten.

- **A1 (B1).** A session owner (preset regex, group members) is refused at completion with `precondition`, because its reader has no `objListRaw`; the phase refusal never runs for it. RB10′ row 9's preset sub-row moves to C, expecting `precondition`, the live value unchanged and no adapter write. Replace MB22 with "phase refusal placed after the write", killed by row 9's `memoryOnly` rows. Reword I12 and O6 that way: the phase refusal covers stored owners in `memoryOnly` and in `ready` with reason `unwritable`. Add row 3 to the rows that land on the stage-internal base without the gate.
- **A2 (B2).** RB10′ row 7 (kills MB16c) starts from a seeded record: the store double loads `done=[…, Reset(X)]` with `deleted` already filling the owner share. A Reset landed through the service cannot reach that state. The test names this fixture.
- **A3 (B3).** RB10′ row 1's step is sized between `ownerCapFor(cap)` and `cap`, so that it kills MB15′ (the check uses the store cap without `ownerCapFor`).
- **A4 (B4).** K10 (the keep guarantee holds at landing only) also lists two later-loss paths: a new edit after an undo of a revert of a Reset clears `undone`, which held the only stored copy (RB10′ row 5); and a save that answers `kept`, `notLoaded` or `unwritable` after the landing leaves the old value in page memory only. Both are PR known-limitation lines.
- **A5 (B5).** Expected files: `historyModel.ts` also gains `objListRaw?` on `LiveReader`; the readers live in `studioSetters.ts`, not `ownerHistory.svelte.ts`. Stage B's shared files with SC-11 are `StudioScriptsForm.svelte` and `StudioScreen.svelte`; the staging prompt names both.
