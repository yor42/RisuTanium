STATUS: PLAN READY

# #708 stage SC-5 plan, version 2: V2 effect sheet framework and the Control category (Tier 2)

Worktree `C:\Projects\RisuAI\.claude\worktrees\708-sc5`, branch `claude/708-sc5`. Source was read at `6de988559` (SC-4 merged as `1e756ef8d`). Gate 1 found `origin/main` at `334c63b0c` (#1078: presetKeep, one line of `globalApi.svelte.ts`, the P-a6 allow-list; nothing SC-5 touches).

This version replaces version 1 whole. It is a standalone document: nothing in it refers back to v1 for content. It revises v1 after Gate 1 round 1 `[REJECT]` (`g1r1.md`: three substantive findings F1 to F3, editorial F4 to F9), with the maintainer's answers to Q1 to Q3 folded in. Intended repository path: `Agents/stages/708/SC5_PLAN.md`. The orchestrator copies it there, because this role's harness denies worktree writes.

## Summary

- **New files:** `StudioTriggerEffectSheet.svelte` (picker, fields, Else toggle, Save/Cancel). It is a modal layer: bottom sheet on the phone, dialog from `sm`, its own Back layer, inert background, Tab trap, and it owns the Studio history and search keys. Also `StudioTriggerField.svelte` (eight field kinds plus `ifTarget`) and `ts/studio/edit/triggerV2Specs.ts` (`V2_EFFECT_SPECS` for the 12 Control types, the category table, the picker helper, `elseBranchOf` derived from `replaceEffect`, the Save planner).
- **Edited files:**
  - `StudioTriggerEvents.svelte`: fills SC-4's `canEdit` / `onpick` seam, mounts the sheet, and keeps both detail Back layers below the sheet.
  - `StudioTriggerEffects.svelte`: `onpick` also carries the menu's open-time ref and effect copy (F4). Needs the orchestrator's nod; the fallback is in Open items.
  - `studioScreen.svelte.ts`: one doc-comment line, no behaviour change.
- **Writes:** one `buildEventEffects` step per Save, through Events' `write` and the form's `run`, so a refusal shows the form's line. No history-core file is edited.
- **Keys:** zero new keys. Maintainer answers of 2026-11-30: Q1 = A, Q2 = A, Q3 = A.
- **Parts:** the 10 of spec §8, plus `studio-scripts-field-text` (11). `areaParts.test.ts` needs no edit. `StudioScriptsForm.parts.test.ts` is amended (46 to 57).
- **Gate 1 r1:** F1 to F9 are all ADDRESSED (see Finding dispositions). No rebuttal, no open product question.

## Requirements and scope

**Authority:**
- Spec `docs/design/studio/SCRIPTS_SPEC.md`: §3.4 (rows, menus, the action table), §3.5, §3.6, §3.11, §3.12, §4.3 (one step per sheet Save), §5, §6, §8 (SC-5 parts, line 801), §9 (TS13, TS17, TS30, TS33; MS3, MS4, MS15, MS33, MS34, MS43), §10 row SC-5, §13 D2 and D9.
- Handoff `Agents/stages/708/STAGE_HANDOFF.md`, "For SC-5" and the R3 leftover (line 88).
- Decisions: MC-4030 (parity), MC-4043 (app-wide settings never written), MC-4110, MC-4117 (an Else with no matching End writes nothing), MC-5450 (strict index plus anchor), MC-5750 (inert seam until SC-5), MC-5751 (`triggerSupport.ts`), MC-3638 (theme packs), MC-058 (locales), MC-175 (upstream data round trip).

**Maintainer answers (2026-11-30, AskUserQuestion):**
- Q1 = A: the Else toggle uses classic's `triggerInputLabels.addElse` ("Add Else").
- Q2 = A: the `Dictionary` category shows the raw key, as classic does.
- Q3 = A: types of categories without a spec are listed in the picker, disabled, with `studioScriptsEffectPending`.
- Net: zero new keys, so no translator run and no `localeParity` change.

**In scope:**
- The sheet and the picker.
- Field kinds `text`, `longText`, `varName`, `operand`, `enum`, `bool`, `eventName`, `number`, plus `ifTarget` (named here, as §3.5 asks of a stage that adds a kind).
- Specs for the 12 Control types, in classic order.
- Add, Insert above and Edit through the sheet.
- The modal key, focus and Back handling (F1).
- The tests and mutants below.

**Out of scope:**
- Specs of every other category (SC-6 to SC-10); their types stay pending rows and are listed disabled in the picker.
- `v2If` (Deprecated, SC-10, although it shares the If form).
- V1 (SC-11).
- Removal of the classic link and of `studioScriptsEffectPending` (SC-12).
- Drag (D8) and history-driven focus (MC-5753).
- Any change to classic files.

## Approach and stages

Two coder dispatches (Sonnet, per §10), as Gate 1's size note suggests:
- **A:** the pure module and its node tests.
- **B:** the components, the Events and Effects edits, the UI tests and the fixtures.

Then mutants in scratch, the scans and `pnpm check`. Before stage A, the session rebases `claude/708-sc5` onto current `origin/main` (at least `334c63b0c`). No conflict is expected.

### 1. `triggerV2Specs.ts` (pure; imports `triggerV2Blocks.ts` and `triggerV2Defaults.ts` only, never the engine)

**`EFFECT_CATEGORIES`:**
- The 12 classic categories, with keys and type lists in classic order (`TriggerV2List.svelte:25-148`).
- Flattened, it equals `V2_DEFAULT_TYPES` without `v2Else`.
- `Special` equals `SPECIAL_EFFECT_TYPES` and `Low Level` equals `LOW_LEVEL_EFFECT_TYPES` (`triggerSupport.ts:8-24`). Both are pinned by test; `triggerSupport.ts` is unchanged.

**`V2_EFFECT_SPECS`:**
- A `Map` from type to `{ category, fields }`. Lookups go through `Map.get` or `Object.hasOwn`, never `in`.
- A field is `{ key, kind, labelKey, typeKey?, multiline?, options?, also?, help? }`.
  - `labelKey` is typed as a key of `languageEnglish.triggerInputLabels`, so `pnpm check` catches a missing label.
  - `also` maps an enum value to the keys it also sets (the If `≡` rule).
  - `help` names a classic `Help` key.

**`hasEffectSpec(type: string): boolean`:**
- This is the `canEdit` that Events passes.
- It never consults `checkSupported`: §3.4 keeps rejected effects editable (MS43).

**`pickerCategoriesOf(isSupported)`:**
- Returns the categories in classic order, each with its supported types. A category with no supported type is left out (classic `getAvailableCategories`, `:468-477`).
- `Deprecated` is included when it has a supported type, always last, flagged `deprecated: true` (D9). Classic's `showDeprecatedTriggerV2` gate is not read.
- Each type carries `editable: hasEffectSpec(type)` (Q3 = A).
- The predicate is injected, so this module never loads the engine.

**`elseBranchOf(effects, index): 'else' | 'none' | 'noEnd'` (F2):** derived from `replaceEffect` and never a second scan.
- A row whose `type` is not `v2If` / `v2IfAdvanced` gives `'none'`.
- Otherwise let `r = replaceEffect(effects, index, effects[index], { addElse: true })`:
  - `r === null` gives `'noEnd'`;
  - `r.length === effects.length` gives `'else'`;
  - anything else gives `'none'`.
- Why this holds (`triggerV2Blocks.ts:206-246`):
  - With `addElse: true`, `replaceEffect` returns `null` exactly when no Else exists and no matching End is found (`:228-229`).
  - It inserts exactly two rows when no Else exists and the End exists (`:230-231`).
  - It changes no length when an Else exists (neither branch runs).
  - It reads indents with its own strict `===` on raw stored values (`:214, 223, 236`), so string, absent and `NaN` indents are judged exactly as the Save path will judge them.
- `replaceEffect` copies its input (`copyRows`, `:208`), so this has no side effect.
- `triggerV2Blocks.ts` is not edited.

**`planSheetSave(open, draft, elseOn)`:** returns `effects | null`.
- Add uses `appendEffect`, insert uses `insertEffectBefore`, and edit uses `replaceEffect` on the open-time copy (the §3.4 table).
- `addElse` is `elseOn` only when `draft.type` is `v2If` / `v2IfAdvanced`; otherwise it is `false`. `appendEffect` and `insertEffectBefore` would add an Else to any closing type if asked (`:171-177, 188-195`).
- There is no "unchanged" branch (Gate 1 Simpler path). An edit whose result equals the stored list goes to the planner, which skips an equal `objSet` and returns `{ ok: false, reason: 'unchanged' }` (`objectListOps.ts:976-978, 991`). The form shows no line for it (`StudioScriptsForm.svelte:92-105, 225-230`).

**`displayText(value): string` (F3):** the text a text-like field shows for a stored value.
- A string shows itself.
- A number, boolean or bigint shows `String(value)`.
- `null` and absent show `''`.
- An object or array shows `clippedJson(value).shown` (the rows' convention, `StudioScriptsRows.svelte:15-23`).
- It is display only: nothing is written until the user types (§3 below).

### 2. The 12 Control specs

These are the classic forms. Label keys are `triggerInputLabels.*`. An operand's type select is named `operandType` filled with its label (classic `operandName`, `TriggerV2List.svelte:154`).

| Type | Fields in classic order | Classic form |
|---|---|---|
| `v2SetVar` | `var` varName (varName); `operator` enum (operator: `=` operatorSet, `+=` operatorAdd, `-=` operatorSubtract, `*=` operatorMultiply, `/=` operatorDivide, `%=` operatorModulo); `value` operand multiline (value; `valueType`) | `:2944-2961` |
| `v2DeclareLocalVar` | `var` varName (varName); `value` operand (value; `valueType`) | `:3963-3971` |
| `v2Calculate` | `expression` operand multiline (expression; `expressionType`; help `v2Calculate`); `outputVar` varName (outputVar) | `:3918-3926` |
| `v2IfAdvanced` | `source` operand (operandA; `sourceType`); `condition` enum (condition: `=` `!=` `>` `<` `>=` `<=` `≒` `∋` `∈` `∌` `∉` `≡`, with classic's labels; `≡` also sets `target: 'true'`, `targetType: 'value'`, `:2974-2981`); `target` ifTarget (operandB; `targetType`); Else toggle | `:2962-3013` |
| `v2LoopNTimes` | `value` operand (value; `valueType`) | `:3137-3143` |
| `v2Loop`, `v2BreakLoop`, `v2StopTrigger` | none: `noConfig` | `:3972-3973` |
| `v2Command` | `value` operand (cmd; `valueType`) | `:3089-3095` |
| `v2ConsoleLog` | `source` operand (value; `sourceType`) | `:3025-3031` |
| `v2RunTrigger` | `target` eventName (trigger) | `:3014-3024` |
| `v2Comment` | `value` text (value) | `:3960-3962` |

Coverage (TS33 d): for each type, the field keys plus the operand type keys equal the keys of `v2DefaultEffect(type)` (`triggerV2Defaults.ts:19-30`) minus `type`, `indent` and `endOfLoop`. This holds for all 12 (Gate 1 r1 confirmed).

### 3. Field kinds (`StudioTriggerField.svelte`)

**Markup:**
- One element per field carries `data-part="studio-scripts-field"` and `data-field="<key>"`. An operand's type select carries `data-type-field="<typeKey>"`.
- Script never sets `data-open`, `data-on`, `data-current` or `data-selected` by name; `stateAttributes.test.ts:139-176` reserves them. Use `aria-expanded` / `aria-pressed` instead.

**Writes happen on user input only:**
- A field writes its key into the draft only on `input` / `change`.
- A key the user does not touch keeps its stored value and type: absent stays absent, a number stays a number. The draft is never normalised on mount.
- Typing into a text-like field replaces the whole stored value with the typed string. That is classic's `bind:value` on a text input (MC-4030).

**`editable`:** every field takes the live `editable`.
- While it is false, inputs and selects are `disabled` and the LongTextField gets `editable={false}` (§3.11: sheets disabled, LT read-only).

**Text-like kinds:**
- `text`: a single-line input showing `displayText(value)`.
- `varName`: the same, with `autocapitalize="off"`, `autocomplete="off"` and `spellcheck="false"`.
- `number`: `inputmode="decimal"`. It writes a number only where the default holds a number. Framework only; no Control type uses it.
- `longText`: `LongTextField` with `mode="plain"`, `kind="advanced"`, `cbsAssist={false}`, a compact `fieldClass`, `part="studio-scripts-field-text"` (a plain literal: the `areaParts` scan regex stops at the first `/>`), `editable={editable}`, `busy={false}`, `onresult={() => {}}`, and a label through `labelId`. Its port is a **draft port**:
  - `read()` returns `displayText(draft[key])`;
  - `write(text)` sets `draft[key] = text` and returns `{ ok: true }`;
  - `closeStep()` does nothing.
  - The controller writes only when the shown text differs from `lf(read())` (`fieldWrite.ts:67-92`). A stored number or object is therefore shown and kept until the user types.

**`operand`:** classic order: label, then the type select (`value` / `var`, named `operandType`), then the value input (`text`, or `longText` when `multiline`).

**`enum`:** a select over `options`.
- A stored value outside the options, or absent, shows one extra option first. Absent and `''` show an empty extra option. Any other value shows `studioScriptsOtherType(clipped value)`; a non-string goes through `clippedJson`.
- Choosing the extra option writes nothing (the `OTHER_ON` precedent, `StudioTriggerEvents.svelte:54`).

**`bool`:** a checkbox. Framework only.

**`eventName`:** a select over rows 1..n of the live list, as classic lists them (`:3017-3023`).
- The current event is included.
- Rows that are not `isSeamHoldable`, or whose `comment` is not a string, are skipped.
- Each option has value `comment` and label `comment || sidebarUi.unnamedTrigger`.
- A stored `target` not among the values shows the enum's extra option, so Save keeps it.
- A default `target: ''` with no unnamed event shows the empty extra option, never "Other: ".

**`ifTarget` (new kind, named per §3.5):**
- While the draft's `condition` is `≡`: an enum over `target` (`true` boolTrue, `false` boolFalse, `null` boolNull; classic `:2999-3004`).
- Otherwise: an operand over `target` / `targetType`.

**Display safety:** all values render as text or input values. No `{@html}` (spec §5).

### 4. The sheet (`StudioTriggerEffectSheet.svelte`)

**Props:**
- `request`: add, insert i or edit i.
- `effects`: the open-time plain copy.
- `eventType`: the open-time row `type`.
- `lowLevel` and `editable`: both live.
- `readRows`: live, for `eventName`.
- `onsave(next, focus)` and `oncancel()`.

**Shell:**
- A wrapper `div` (scrim, `fixed inset-0 z-50`) holding the panel, as `StudioScriptsConfirm.svelte:42-61` builds one.
- Layout: `items-end` bottom sheet on the phone, centred from `sm`, `max-h-[85dvh]`, vertical scrolling only, `min-h-11` targets, theme tokens.
- The panel has `data-part="studio-scripts-effect-sheet"`, `role="dialog"`, `aria-modal="true"`, `tabindex="-1"`, and is labelled by `-title`.

**Modal layer (F1).** The sheet follows `LongTextFocus.svelte`, the Studio precedent for a modal layer over the screen (`:142-186`), using the `patternFocus` helpers.

On mount, one `$effect` does the following, and its teardown releases all of it on every close route and on unmount:
1. `registerShell(token)`.
2. `makeInert(backgroundOf(wrapper))`. `backgroundOf` is `LongTextFocus`'s rule: every sibling along the path from the wrapper up to `[data-part="studio"]`.
3. `watchFocus(panel, panel, () => isTopmostShell(token))`.
4. On teardown, `returnFocus(opener)`, where the opener is the Add button or the row's menu button, read at open.

`backgroundOf` is a private function in `LongTextFocus.svelte`, so the sheet keeps its own copy (about 12 lines). Moving it into a shared module would edit `LongTextFocus.svelte`; this stage does not.

Consequences:
- Pointer and Tab cannot reach the header, the event list or the detail behind the scrim. `trapTab(event, panel)` wraps Tab and Shift+Tab inside the panel.
- **Initial focus:**
  - Picker phase: the first enabled type of the open category once the support module has loaded. Until then focus is on the panel.
  - Fields phase (after a pick, or at an edit's open): the first field control. For a `noConfig` type it is `-cancel`, so a stray Enter never saves.

**The wrapper's `onkeydown`** (`isComposing` / `keyCode 229` ignored):
- Esc: `preventDefault`, `stopPropagation`, then `oncancel()`.
- Ctrl/Cmd+K (no Alt, no Shift): `preventDefault` and `stopPropagation`, as `LongTextFocus.svelte:173-177` does. The screen's search never opens under the sheet.
- Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y (no Alt): `stopPropagation` only.
  - The keys never reach the root's `onHistoryKey` (`StudioScreen.svelte:118-126, 231-235`), so no owner step replays behind the draft.
  - A text field's own browser undo still works, because no `preventDefault` is called.
  - This follows the risky-question precedent: a pending modal question owns the history keys (`StudioScreen.svelte:212-221`).
- Tab: `trapTab(event, panel)`.
- The handler sits on the wrapper, not the panel. Keys from a layer the sheet's own field opens (the LongTextField full-screen layer is rendered inside the field, `LongTextField.svelte:890`) also pass through it. That layer handles its own Esc and Ctrl+K first (`LongTextFocus.svelte:165-177`).

**History context.** The sheet calls `setContext(STUDIO_HISTORY_STEP, undefined)` (typed `StudioHistoryStep | undefined`) in its script.
- The full-screen layer that a sheet LongTextField can open reads this context (`LongTextFocus.svelte:57, 224-231`), so it shows no Undo/Redo buttons inside the sheet.
- Those buttons would otherwise replay the owner's history behind the draft, bypassing the key stop.

**Back layer:**
- `registerStudioBackLayer({ isOpen: () => !closed, close: () => { closed = true; oncancel() } })`: the Confirm pattern (`StudioScriptsConfirm.svelte:21-23`; `studioBack.svelte.ts:35-40`).
- It registers after the detail layers. §5 keeps those layers from re-registering above it while the sheet is open.
- The mouse back button is Back on the PC (`StudioScreen.svelte:257-262`), so it reaches the same layer.

**Discard routes:** Esc, a scrim tap (`event.target === event.currentTarget`), Back and Cancel each call `oncancel`. Nothing is written.

**Picker phase** (add or insert):
- `-title` is `studioScriptsAddEffect` or `studioScriptsInsertAbove`.
- One `-picker` region (`aria-label` `triggerEffectCategory`).
- Categories:
  - Each category is a header button (`-category`, `data-category`, `aria-expanded`), labelled `triggerCategories[key]`. A missing key falls back to the key itself (Q2 = A: "Dictionary").
  - Single-open accordion. `Control` opens first (classic default, `:173`); without it, the first available category.
  - Deprecated is the last header, with part `-deprecated` and `sidebarUi.deprecatedTag`, collapsed at open (D9).
- Types:
  - A type button is labelled `triggerDesc[type]` and carries `data-type`.
  - A type without a spec is a disabled button with `studioScriptsEffectPending` beside its label (Q3 = A).
- Support:
  - The predicate is `checkSupported(type, supportContextOf({ type: eventType }, lowLevel))`.
  - `triggerEffectDisplay` loads lazily, as `StudioTriggerEffects.svelte:67-79` does. Until it loads, the picker lists no types.
  - `lowLevel` is read live, so a flag change re-filters an open picker (D-SC5-4).
- Picking an enabled type sets the draft to `v2DefaultEffect(type)` and moves to the fields phase.

**Fields phase:**
- `-title` is `triggerDesc[type]`.
- `-fields` holds the spec's fields, or `noConfig`.
- For `v2If` / `v2IfAdvanced`, `-else` is a checkbox labelled `triggerInputLabels.addElse` (Q1 = A):
  - off for a new effect;
  - `elseBranchOf(open, i) === 'else'` for an edit;
  - disabled when that state is `'noEnd'` (MC-4117; D-SC5-1).
- `-save` uses `uiCommon.save` and is disabled while `!editable`. `-cancel` uses `cancel`.

**Save:**
1. Blur the active element and wait one flush, so a held LongTextField composition reaches the draft.
2. Call `planSheetSave`.
3. `null` closes the sheet and writes nothing. That is unreachable while the toggle is disabled on `'noEnd'`, because both read the same `replaceEffect`; it is kept as defence.
4. Otherwise call `onsave(effects, focus)`.

**Edit draft:**
- A `$state` proxy over a plain copy (`toPlainJson`) of the open-time copy's row i.
- Unknown keys and key order are kept; fields overlay only their own keys (MS4). Svelte 5's proxy keeps target key order (Gate 1 r1 verified).

### 5. `StudioTriggerEvents.svelte`

**Seam:** pass `canEdit={hasEffectSpec}` and `onpick={openSheet}` to `StudioTriggerEffects`.

**`openSheet(request)`:**
- Add: `ref = triggerRowRef(readRows(), selected)` and `effects = toPlainJson(row.effect)`, taken at the click.
- Insert and edit: `ref` and `effects` are the row menu's open-time snapshot, carried by `onpick` (see §6). The anchor therefore covers the window between the menu opening and the tap (F4).
- An edit opens only when `effects[index]`'s type has a spec (`hasEffectSpec`).
- The opener element is recorded for focus return.

**Mounting:** the sheet mounts while `sheet !== null`, beside the event menu and outside any row `onkeydown`.

**`onsave`:**
- Calls `write(buildEventEffects(ref, next))`.
- The sheet closes on every result: landed, unchanged or refused (§3.5: "A refused plan closes the sheet, drops the draft").
- On a landed step, focus moves to the effect row menu at `focus` after a flush. Otherwise, and on cancel, the sheet's teardown returns focus to the opener.
- `write` already drops the checks and the event menu on `changedElsewhere` (`:174-181`). The form's `run` shows `studioScriptsChangedElsewhere` (`StudioScriptsForm.svelte:94-105, 225-230`).

**Back layers (F1):**
- The detail-page layer's `isOpen` (`:113-120`) gains `&& sheet === null`. Without it, closing search, the drawer, History or the preview, or a resize from wide to narrow, re-registers that layer above the sheet (`studioBack.svelte.ts:35-39` registers from an `$effect` keyed on `isOpen`).
- The flag effect (`:108-111`) publishes `studioScreen.formDetailPageOpen = detailPageShown || sheet !== null`. The screen's own detail-to-list layer yields to that flag (`studioBack.svelte.ts:84-88`), so in the side-by-side layout, and after a narrow-to-wide resize, it stays below the sheet too.
- Nothing else reads the flag (Grep `formDetailPageOpen` in `src`: Events, `studioBack.svelte.ts`, `studioScreen.svelte.ts` and the back test only).
- When the sheet closes, exactly one of the two detail layers re-registers, as today.

**Close rule:**
- An `$effect` closes the sheet, writing nothing, when `selected` no longer equals the sheet's event index (the event is gone or unreadable; the effect-menu precedent, `StudioTriggerEffects.svelte:216-222`).
- An owner that is gone unmounts the whole form (`StudioScriptsForm.svelte:395`), so the sheet, its shell, its inert holds and its Back layer go with it (TS30).

**Editable:** `!editable` does not close the sheet. It disables Save and the fields (D-SC5-3, §3.11).

### 6. `StudioTriggerEffects.svelte` (F4; orchestrator nod required, see Open items)

- `onpick`'s request type becomes `{ kind: 'add' } | { kind: 'insert'; index; ref: TriggerRowRef; effects: triggerEffect[] } | { kind: 'edit'; index; ref: TriggerRowRef; effects: triggerEffect[] }`.
- `choose()` passes `open.ref` and `open.effects` from the menu snapshot (`:205-212, 275-288`), which it already validates.
- No other line changes.

### 7. `studioScreen.svelte.ts`

One doc-comment line only. The `formDetailPageOpen` bullet (`:60-61`) also names "or while a sheet of the form is open over its detail". No behaviour change.

### 8. Tests, mutants (scratch), scans, `pnpm check`

## Expected files

| File | Change |
|---|---|
| `src/ts/studio/edit/triggerV2Specs.ts` | new |
| `src/lib/Studio/StudioTriggerEffectSheet.svelte` | new |
| `src/lib/Studio/StudioTriggerField.svelte` | new |
| `src/lib/Studio/StudioTriggerEvents.svelte` | seam props, sheet state and mount, the `sheet === null` term, the flag publication, close rule, focus |
| `src/lib/Studio/StudioTriggerEffects.svelte` | `onpick` payload carries the menu's ref and copy (F4; nod required) |
| `src/ts/studio/studioScreen.svelte.ts` | one doc-comment line |
| `src/ts/studio/edit/tests/triggerSheetFixtures.test-helpers.ts` | new: the SC-5 crafted lists (F7), shared by the decoder file and the UI tests |
| `src/ts/studio/edit/tests/triggerV2Specs.test.ts` | new (S11, S13, TS33 d table level) |
| `src/ts/studio/edit/tests/triggerV2Specs.classic.svelte.test.ts` | new (S12, classic in jsdom, `triggerSupport.classic.svelte.test.ts` pattern) |
| `src/lib/Studio/StudioTriggerEffectSheet.svelte.test.ts` | new (TS13, TS30-S, S1 to S4, S6 to S10, S5-T) |
| `src/lib/Studio/StudioTriggerEffectSheet.control.svelte.test.ts` | new (TS33 a to f, one row per Control type) |
| `src/lib/Studio/StudioTriggerEffectSheet.back.svelte.test.ts` | new (S5-L: the `StudioTriggerEvents.back.svelte.test.ts` rig with the real `installStudioBack`) |
| `src/lib/Studio/StudioTriggerEffectSheet.screen.svelte.test.ts` | new (S5-K: the real `StudioScreen`, as `StudioScriptsForm.charjs.svelte.test.ts` mounts it) |
| `src/lib/Studio/StudioScriptsForm.picker.svelte.test.ts` | new (TS17-P, S7) |
| `src/lib/Studio/StudioScriptsForm.cardFixture.test.ts` | amended: a `FX-S5` block decodes each new crafted list once and pins it as written (F7) |
| `src/lib/Studio/StudioScriptsForm.parts.test.ts` | amended: `EffectSheet` and `Field` are added to the brace glob and to the file list; PARTS gains 11 names (46 to 57) |
| `src/lib/Studio/StudioTriggerEvents.svelte.test.ts` | amended. The add click before Paste at end now opens the sheet: close it, or use the paste button alone. In "the items per kind…", `insert-above` is enabled and `edit` appears on Control rows with a spec. The coder lists every amended cell in the PR. |
| `src/lib/Studio/StudioTriggerEffects.svelte.test.ts` | amended (F4 only): the two exact `onpick` payload assertions take `expect.objectContaining({ kind, index })` and also check that `ref` and `effects` equal the menu snapshot |

Not edited: `triggerSupport.ts`, `triggerV2Blocks.ts`, `triggerV2Defaults.ts`, `triggerOps.ts`, `triggerEffectDisplay.ts`, `studioBack.svelte.ts`, `StudioScreen.svelte`, `LongTextField.svelte`, `LongTextFocus.svelte`, `patternFocus.ts`, `areaParts.test.ts`, every classic file and every history-core file. A coder who finds that one of them must change stops and returns to the orchestrator.

## Invariants and compatibility

- **I-S1:** the draft is a plain copy. Nothing reaches `DBState` before Save. One Save is at most one `objSet effect` step labelled `{action:'edit', field:'effect', name}` (`triggerOps.ts:425-433`).
- **Changed elsewhere:**
  - Save uses a ref and effect copy taken when input started: the Add click, or the row menu's opening for Insert and Edit.
  - Any change to that event row (its anchor covers the whole row) refuses Save (MC-5450, D2). A change to another row does not.
- **One Else source:** the toggle's state and the Save path both come from `replaceEffect`. Gate 1's coercion class cannot occur (F2).
- **Modal sheet (F1):**
  - While the sheet is open, no Studio history replay starts from the keyboard or from a layer button inside it.
  - Ctrl+K opens no search.
  - Back and Esc close the newest of the sheet and its own field layer first, never a page beneath.
  - Every close route releases the shell, the inert holds and the Back layer.
- **Shown data (F3):** a text-like field shows the stored value (a number as its digits, an object as its clipped JSON). Nothing is written until the user types; typing replaces the value with a string (classic parity).
- **Unknown keys:** unknown keys, foreign value types and key order survive an edit (MS4; the MC-175 round trip of upstream data).
- **Rejected effects:** an effect `checkSupported` rejects stays editable. Only the picker filters.
- **Low Level:** Low Level types are offered exactly when `Boolean(raw)` of the live owner flag is true, as the form reads it (`StudioScriptsForm.svelte:49-52, 200`), and only where the event type's allow list admits them.
- **`showDeprecatedTriggerV2`** is never read or written by Studio (MC-4043, D9).
- **History core:** no history-core file is edited (`fieldRegistry.ts`, `historyModel.ts`, `ownerHistory.svelte.ts`, `studioSetters.ts`, `studioHistoryService.svelte.ts`, `studioStoreProtocol.ts`, `objectListOps.ts`, `objectLists.ts`). Every write goes through `buildEventEffects` and `service.objEdit`.
- **Persisted shapes:** no persisted-format change. New effects are the classic shapes `v2DefaultEffect` pins (TS10). `.bin` and `.rtb` are unaffected.
- **Classic difference (handoff R3):** classic's Edit form writes a key on mount. Studio deliberately does not (M9, S4). This is recorded as a classic difference; classic stays as it is until SC-12.
- **Theme packs (MC-3638):** ordinary `studio-*` names only. No new guard, invariant or protected part.

## Acceptance scenarios

- A1. Add effect, pick a Control type, set fields, Save: one step appends the effect as `appendEffect` does. Undo restores the bytes.
- A2. Insert above row i (any row, `v2EndIndent` included): the result equals `insertEffectBefore`, at the target's indent.
- A3. Edit an existing Control effect:
  - only the edited keys change; unknown keys and order are kept;
  - for an If, the Else toggle adds or removes the pair as `replaceEffect` does;
  - on string-indented rows, an unrelated edit never adds or drops an Else pair.
- A4. Discard and Back:
  - Cancel, Esc, the scrim, Back and the mouse back button each write nothing and leave `DBState` unmarked.
  - Back closes the sheet before the detail page or the item, in every layout, including after search was opened and closed or the layout changed while the sheet was open.
- A5. An outside change to the event while the sheet (or the menu that opened it) is open: Save writes nothing, closes the sheet and shows `studioScriptsChangedElsewhere`.
- A6. The owner is deleted while the sheet is open: the sheet and its draft go, nothing is written, and no inert hold or shell remains.
- A7. The picker:
  - shows the categories in classic order and hides those with no supported type;
  - filters by `checkSupported` (event type, flag, allow lists, Special);
  - lists Deprecated last, collapsed and tagged;
  - lists types without a spec as disabled and pending.
- A8. Rejected Control effects (`v2Loop`, `v2Command`, `v2RunTrigger` in a `display` or `request` event) stay editable.
- A9. Types of the other categories stay pending rows.
- A10. Display safety: card strings in event names and field values render as text only.
- A11. Keys inside the sheet: Ctrl+Z / Ctrl+Y replay no owner step, and a text field's own undo still works. Ctrl+K opens no search. A full-screen field layer opened from the sheet offers no history buttons.
- A12. A stored number, boolean or object in a text-like field is shown, survives Save untouched, and becomes a string only after typing.

## Required tests

**Base.** The pre-fix base is the branch base after the rebase (`origin/main`, at least `334c63b0c`; the diff from `6de988559` touches nothing below).
- On it, Add / Insert above are disabled and Edit is absent (MC-5750). A UI row therefore fails on its assertion (no sheet, no item), not on an import.
- That base failure shows the feature is absent. It does not by itself show the intended defect, so for each rule the defect-specific red is the named mutant in Mutants to kill.
- Rows that import `triggerV2Specs.ts` are also run once against a stub module (empty tables, functions returning `null`), showing the assertion failing (spec §9).
- Every R row is **DESIGNED, NOT DEMONSTRATED** until the coder records its red run.

**Rig.** UI tests mount the form through the `StudioScriptsForm.test-helpers` rig (`makeRig`, `charWith`, `mountForm`, `steps`, `getSaveMarkCount`), as `StudioTriggerEvents.svelte.test.ts` does, unless the row names another rig.

**Fixtures.** "Decoded" means the literal is listed in `triggerSheetFixtures.test-helpers.ts`, decoded once through `importCharacterProcess(cardWith(...))` in `StudioScriptsForm.cardFixture.test.ts` (`FX-S5`), and pinned there as written (`toEqual` and `JSON.stringify` equality). UI tests then use the same literal (MC-329).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| TS13 | I-S1. Open Edit on a `v2SetVar` and type into `value`: `DBState` bytes and the mark count are unchanged. Cancel leaves them unchanged. Save: one step, one mark, bytes equal `replaceEffect(open, i, edited)`. A second sheet Saved with no change: no step, no mark, no line (the planner's `unchanged`). An outside write to the live effect after open does not change the open draft's shown values. | R | base: no Edit item; the sheet query is null. Defect red: MS3 | `charWith` events from `EVENT`/`HEADER` |
| TS17-P | Picker half, `start` event (F7: `display`/`request` hide Low Level by allow list whatever the flag, `triggerEffectDisplay.ts:26-31`). Character `lowLevelAccess` `true`, `1`, `"true"`, `"false"`: the Low Level category and its 4 types are listed. `false` and absent: not listed. Module `1`: listed; absent: not. | R | base: Add effect disabled; no picker. Defect red: MS15, MS15c | character decoded (existing FX-S flag cells); module through the module import decoder |
| TS30-S | Open the sheet, then remove the character from `DBState.db.characters` (and, separately, the module from `modules`): the sheet is gone, no step, bytes as after the removal, a Back press reaches no sheet layer, `hasOpenShell()` is false, and no element under the mount keeps `inert`. | R | base: no sheet to open. Defect red: M29 | character, module |
| TS33 a | Per Control type (12 rows): pick and Save at the end, and above row k of `corpusArray('W3')`, including above a `v2EndIndent`. The result equals `appendEffect` / `insertEffectBefore(…, v2DefaultEffect(type), {addElse:false})`. For `v2IfAdvanced`, also with Else on. | R | base: Add disabled. Defect red: M12 | `v2DefaultEffect`; SC-2a corpus |
| TS33 b | Per type: each field (and each operand's type select) changed in the UI on an existing default effect, then Save: exactly that key differs; one step; undo restores the bytes. | R | base: no Edit. Defect red: MS33 | default effects in one `start` event |
| TS33 c | Per type with fields: the stored effect also holds `x_extra: {n: [1]}`, an unexpected key order, and a number in a text field the test does not touch. One field edit, then Save: `JSON.stringify` equals the original with only that key changed. | R | base: no Edit. Defect red: MS4, M9, M27 | `SC5_EXTRA` decoded |
| TS33 d | Per type: the rendered `data-field` and `data-type-field` values equal the keys of `v2DefaultEffect(type)` minus `type`, `indent` and `endOfLoop`. `noConfig` shows exactly for `v2Loop`, `v2BreakLoop` and `v2StopTrigger`. | R | base: no sheet, so the set is empty. Defect red: MS33 | `v2DefaultEffect` |
| TS33 e | Per type × event type (6) × flag (on/off): the picker lists the type exactly per a hardcoded table. It is hidden only for `v2Loop`, `v2Command` and `v2RunTrigger` in `display` and `request`. | R for listed cells (no picker on base); C for hidden cells (they pass before, vacuously) | as stated. Defect red: MS34 | real allow lists: `vi.mock` with `importOriginal`, passing `displayAllowList` / `requestAllowList` through. Not `lightTriggersMock`, whose lists are fake (`studioFixtures.test-helpers.ts:218-223`) |
| TS33 f | `v2Loop`, `v2Command` and `v2RunTrigger` in a `display` event and in a `request` event, flag off: Edit is offered, the sheet opens, and an edit saves one step. | R | base: no Edit item. Defect red: MS43 | crafted events |
| TS25-S | The sheet's `eventName` options, field values and `triggerDesc` titles holding `<img src=x onerror=…>` / `"><svg onload=…>`: no element is created from them, and the text is exact. jsdom. | C (passes vacuously before: no sheet) | Defect red: MS26-S | `SC5_HOSTILE` decoded |
| S1 | Else toggle. Shown only for `v2IfAdvanced` among Control types. New: off. Edit of an If with an Else: on, and an unrelated field edit keeps the pair. Turning it off removes the pair. An If with no matching End: the toggle is disabled, and other edits save. **S1b (F2):** with `SC5_STRING_INDENT` A1 and A4 (expected `'none'`), an unrelated field edit saves with the row count unchanged (no pair inserted); with A2 and A3 (expected `'noEnd'`), the toggle is disabled and an unrelated edit saves. | R | base: no sheet. Defect red: M4b, M5, M6, M17 | SC-2a corpus If arrays; `SC5_STRING_INDENT` decoded |
| S2 | `v2IfAdvanced`: condition `≡` sets `target` to `'true'` and `targetType` to `'value'`, and `target` becomes the true/false/null select. Leaving `≡` keeps `target` as classic does. | R | base: no sheet. Defect red: M7 | default |
| S3 | `eventName`: the options are rows 1..n in order, the current event included, `''` labelled unnamed. A non-holdable row and a row with a non-string `comment` are skipped. A stored target not among them shows `studioScriptsOtherType`, and Save without touching keeps it. A default `''` target with no unnamed event shows the empty extra option. | R | base: no sheet. Defect red: M8 | `SC5_RUNTRIGGER` decoded (three events, one `v2RunTrigger`, one non-holdable row) |
| S4 | Enum with an absent or foreign stored value: the extra option is shown, and choosing it writes nothing. An absent `valueType` stays absent after another field's edit. **S4b (F3):** `v2SetVar` with `var: 7` and `value: 5` (LongTextField) shows `7` and `5`. Save after editing `operator` keeps both as numbers. Typing `8` at the end of `var` stores the string `"78"`. A `v2Comment` with `value: {"a":1}` shows `{"a":1}` and keeps the object until typed into. | R | base: no sheet. Defect red: M9, M26, M27 | `SC5_FOREIGN` decoded |
| S5-E | Discard routes from the real focus. After open, `document.activeElement` is inside the panel (the first enabled type, the first field, or Cancel for `noConfig`). Esc sent from that element closes the sheet. Cancel and a scrim click close it; a click inside the panel does not. No step for any of them. | R | base: no sheet. Defect red: M3, M25 | narrow width |
| S5-L | Back layers, in `StudioTriggerEffectSheet.back.svelte.test.ts` (the real `installStudioBack`, unmocked `studioBack`, width faked as in `StudioTriggerEvents.back.svelte.test.ts`). (i) Narrow: open the sheet, Back: the sheet closes, the detail page stays (`formDetailPageOpen` true), a second Back returns to the list. (ii) Narrow: open the sheet, set `studioScreen.searchOpen` true then false (each flushed), Back: the sheet closes and the detail stays. (iii) Wide (side by side, `studioViaList()` true): open the sheet, toggle `searchOpen` as in (ii), Back: the sheet closes and the item stays open (`studioScreen.detailShown` true). (iv) Open narrow, switch to wide by re-firing the fake observer, Back: the sheet closes first; and the reverse. | R | base: no sheet. Defect red: M14, M19, M20 | `charWith` with three events |
| S5-K | Keys at the real screen, in `StudioTriggerEffectSheet.screen.svelte.test.ts` (the real `StudioScreen`, rig as in `StudioScriptsForm.charjs.svelte.test.ts`; if its history service does not replay, the `StudioScreen.history.svelte.test.ts` rig, named in the PR). First land one step (an event rename through the UI), then open an Edit sheet. Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y dispatched from the focused sheet select: the bytes, the mark count and the done stack are unchanged. Ctrl+Z from a focused sheet text input is not `defaultPrevented`. Ctrl+K: `studioScreen.searchOpen` stays false and the event is `defaultPrevented`. The mouse back button (`mouseup`, `button 3`) on the panel closes the sheet only. | R | base: no sheet. Defect red: M21, M22 | character with two events |
| S5-F | The full-screen layer from a sheet field. Open an Edit sheet on `v2SetVar`, open the `value` field's full-screen layer (its Maximize button): no `studio-lt-focus-undo` or `studio-lt-focus-redo` exists. Esc closes that layer only, and the sheet stays. | R | base: no sheet. Defect red: M24 | default `v2SetVar` |
| S5-T | Teardown on every route (Save landed, Save refused, Cancel, Esc, scrim, Back, close rule, form unmount). Afterwards `hasOpenShell()` is false, no element under the mount carries `inert`, and focus is on the opener (or on the effect row menu after a landed Save). While the sheet is open, the Add effect button sits under an `[inert]` ancestor, and Tab from the last panel control focuses the first. | R | base: no sheet. Defect red: M23, M29 | narrow width |
| S6 | Changed elsewhere. (i) An outside edit of the same event, then Save: refused, the sheet closes, `studioScriptsChangedElsewhere`, bytes as written outside. (ii) An outside edit of another event: Save lands. (iii) An outside insert of an event above: refused (strict index). (iv) F4: open a row's menu, make an outside edit of the same event, then choose Insert above (and, separately, Edit), pick and Save: refused, nothing inserted. | R | base: no sheet. Defect red: M1, M2, M28 | three events |
| S7 | Picker structure. Categories in classic order; a `display` event hides Chat, Low Level and the other categories with no allowed type. `Control` opens first. Deprecated is last, collapsed, with `deprecatedTag`. `DBState.db.showDeprecatedTriggerV2` false and true give the same picker, and the value is never written. `Dictionary` shows the raw key (Q2 = A). Types without a spec are disabled and show `studioScriptsEffectPending` (Q3 = A). | R | base: no picker. Defect red: M10, M11, M30 | real allow lists |
| S8 | `editable` becomes false while the sheet is open (another page holds the owner): Save and every field are disabled, the LongTextField is read-only, nothing is written, and Cancel works. | R | base: no sheet. Defect red: M18 | rig phase switch |
| S9 | The selected event is deleted by an outside write while the sheet is open: the sheet closes and nothing is written. | R | base: no sheet. Defect red: M15 | three events |
| S10 | A LongTextField composition (`compositionstart`, composing `input`, no end), then Save: the composed text is saved. | R | base: no sheet. Defect red: M16 | `v2SetVar` |
| S11 | Pure, in `triggerV2Specs.test.ts`. `planSheetSave` for add, insert and edit, Else on and off. `planSheetSave` for `v2Loop` and `v2LoopNTimes` with `elseOn = true` equals `{addElse:false}` (F6). `elseBranchOf` over every If row of the TS11 corpus plus `SC5_STRING_INDENT` A1 to A6: `replaceEffect(e, i, e[i], {addElse: state === 'else'})` deep-equals `e` whenever the state is not `'noEnd'`, and the hand-computed states hold (A1 `none`, A2 `noEnd`, A3 `noEnd`, A4 `none`, A5 `noEnd`, A6 `none`). `elseBranchOf` on a `v2Loop` row gives `'none'`. `hasEffectSpec` is false for `'constructor'`, `'__proto__'` and types without a spec. `displayText` for string, number, boolean, `null`, absent, object and a long object (cut). | R (stub run) | stub: functions return `null`; the assertions fail. Defect red: M4a, M17, M31 | SC-2a corpus; `SC5_STRING_INDENT` |
| S12 | Drift guard. Classic `TriggerV2List` in jsdom (showDeprecated on, flag on, `display` and `start` events). Category names and per-category types equal `EFFECT_CATEGORIES`. For each Control type, the extraction rule below gives equal sequences for classic's edit form and for the sheet. The coder shows that MS33 (`v2SetVar.operator` dropped) fails it. | C (classic is unchanged; it guards drift) | — | classic in jsdom |
| S13 | Engine pin (node): the hardcoded hidden set of TS33 e equals the Control types missing from the real `displayAllowList` / `requestAllowList`. `EFFECT_CATEGORIES` flattened equals `V2_DEFAULT_TYPES` minus `v2Else`; Special and Low Level equal `triggerSupport.ts`. | C | — | real `process/triggers` exports |
| FX-S5 | Each SC-5 crafted list comes out of the card decoder as written. | C (provenance; passes before and after) | — | `SC5_EXTRA`, `SC5_FOREIGN`, `SC5_RUNTRIGGER`, `SC5_HOSTILE`, `SC5_STRING_INDENT` |
| TS21 | Classic untouched: the existing `TriggerV2List.*`, `triggerSupport.classic`, `triggerV2Defaults.classic` and `triggerV2Blocks.classic.*` tests pass, and the diff names no classic file. | C | passes before and after | existing |
| TS28 | Parts: `StudioScriptsForm.parts.test.ts` (57) and `areaParts.test.ts`. | C | after the amendment | — |
| T21 | Existing `StudioTriggerEvents.back.svelte.test.ts` passes unchanged: the flag and layers without a sheet keep their values. | C | passes before and after | existing |

**S12 extraction rule (F9).** Within classic's edit form (the nodes between the `h2` title and the Save `Button`) and within the sheet's `-fields` plus `-else`, take the **accessible name of every form control in document order**:
- `input`, `textarea`, `select` and the checkbox, where the name is the text of its `aria-labelledby` targets, else its `aria-label`.
- For classic this gives the `span.block` label of a `labelId` control, the `sr-only` `operandType` span of an operand select (`SelectInput.svelte:2, 16`), and the `CheckInput` `aria-label` (`CheckInput.svelte:30-31`).
- For `v2SetVar` both give `[varName, operator, operandType(value), value]`.

**`SC5_STRING_INDENT` (F2):** each is one `start` event's `effect`. `If` is `v2IfAdvanced` from `v2DefaultEffect` with only `indent` overridden; `End` is `{type:'v2EndIndent', indent}`; `Else` is `{type:'v2Else', indent}`.
- A1 `[If 0, End 1, Else "0", End 1]`
- A2 `[If "0", End 1, Else 0, End 1]`
- A3 `[If 0, End "1", Else 0, End "1"]`
- A4 `[If 0, End "1", Else 0, End 1]`
- A5 `[If (no indent), End 1]`
- A6 `[If 0, End 1, Else (no indent), End 1]`

## Mutants to kill

Run in a scratch copy under `%TEMP%` only, with `node vitest.mjs`, not pnpm through a junction. Check `git status -- src` afterwards. Record killed and equivalent mutants in the PR.

| Mutant | Rule broken | Test that must fail |
|---|---|---|
| MS3 the draft is the live effect object (no copy) | I-S1 | TS13 |
| MS4 Save builds the effect from the spec fields only | unknown keys kept | TS33 c |
| MS15 the picker passes `lowLevel: true` always | engine reading | TS17-P |
| MS15c the form flag read as `=== true` (character `1` / `"true"` read off) | engine reading | TS17-P |
| MS33 one Control field dropped (e.g. `v2SetVar.operator`; also each operand's `typeKey`) | per-type parity | TS33 d, TS33 b, S12 |
| MS34 the support context ignores the event type (`supportContextOf({type:'start'})`) | allow lists | TS33 e, S7 |
| MS43 `canEdit` also requires `checkSupported` | rejected effects editable | TS33 f |
| MS26-S a field value or option rendered with `{@html}` | display safety | TS25-S |
| M1 add's ref taken at Save, not at the click | changed elsewhere (D2) | S6 (i) |
| M2 a refused Save keeps the sheet open, or keeps the draft | §3.5 | S6 (i) |
| M3 Cancel, Esc, scrim or Back commits the draft (one variant each) | discard | S5-E, S5-L (i) |
| M4a `planSheetSave` passes `elseOn` as `addElse` for a non-If type | classic Else rule | S11 (`v2Loop` / `v2LoopNTimes` cells) |
| M4b the toggle shown for `v2LoopNTimes` | classic Else rule | S1 |
| M5 the Else toggle starts off on edit | edit keeps Else | S1 |
| M6 the toggle enabled on `'noEnd'` | MC-4117 | S1 (disabled assertion) |
| M7 the `≡` `also` patch removed | classic If form | S2 |
| M8 `eventName` lists row 0, or leaves out the current event | classic options | S3 |
| M9 an enum or field writes its shown value on mount | untouched keys kept | S4, TS33 c |
| M10 Deprecated gated by `showDeprecatedTriggerV2`, or the picker writes it | D9, MC-4043 | S7 |
| M11 a category with no supported type still shown | classic filter | S7 |
| M12 insert ignores the index (appends) | classic insert | TS33 a |
| M14 the sheet's Back layer not registered | phone Back | S5-L (i) |
| M15 the close rule on `selected` change removed | gone event | S9 |
| M16 Save does not blur before planning | composition | S10 |
| M17 `elseBranchOf` replaced by a scan that coerces indents (`Number()` or `==`) | one Else source (F2) | S11 (A1, A2, A4), S1b |
| M18 Save or a field enabled while `!editable` | §3.11 | S8 |
| M19 the `&& sheet === null` term dropped from the detail-page layer | Back order (F1) | S5-L (ii) |
| M20 `formDetailPageOpen` published as `detailPageShown` only | Back order in the side-by-side layout (F1) | S5-L (iii), (iv) |
| M21 the history keys not stopped at the sheet | no replay behind the draft (F1) | S5-K |
| M22 Ctrl+K not stopped at the sheet | no search under the sheet (F1) | S5-K |
| M23 `makeInert` or `trapTab` not applied | modal focus (F1) | S5-T |
| M24 `STUDIO_HISTORY_STEP` not overridden in the sheet | no replay from a field layer (F1) | S5-F |
| M25 no initial focus inside the panel | Esc reaches the sheet (F1) | S5-E |
| M26 a text-like field shows `''` for a non-string | shown data (F3) | S4b |
| M27 a field normalises a non-string to `String(value)` on mount | untouched type kept (F3) | S4b, TS33 c |
| M28 insert / edit `openSheet` takes the ref at the tap, not from the menu snapshot | changed elsewhere from menu open (F4) | S6 (iv) |
| M29 one close route skips the shell or inert release | teardown | S5-T, TS30-S |
| M30 a type without a spec is pickable | Q3 = A | S7 |
| M31 `elseBranchOf` without the If-type guard | Else only on If | S11 (`v2Loop` row) |

M13 from version 1 is withdrawn. `planSheetSave` has no "unchanged" branch, so there is nothing to mutate; the planner's own skip (`objectListOps.ts:976-978`) is covered by TS13's no-change cell as a guard.

## Risks and trade-offs

- **LongTextField as a draft field.** It is built for history ports. The draft port, `busy={false}`, a no-op `onresult` and the blur-before-Save rule (S10) carry composition.
  - `registerStudioField(controller.flush)` (`LongTextField.svelte:613`) flushes into the draft only.
  - If its focus layer or token counter misbehaves without an owner port, the fallback is a plain `<textarea>` with the same part. That is a deviation from §3.5 "LT plain", so the coder stops and asks the orchestrator before switching.
- **`cbsAssist={false}`.** Classic shows CBS highlighting on these textareas; §3.5 says plain. Studio loses the highlight and no meaning.
- **A shell while the sheet is open.** `registerShell` makes `askRiskyTurnOn` answer `'blocked'` app-wide while the sheet is open (`riskyConfirm.svelte.ts:5-7, 57-59`). It also pauses toast timers and stands down the chat shell's mouse-back handler (`ChatShell.svelte:953`). This is the same as `LongTextFocus` today. No sheet path asks a risky question, and the sheet blocks the history keys that could.
- **Undo blocked inside the sheet.** A keyboard user cannot undo an owner step without first closing the sheet. This follows the risky-question precedent, and it is what keeps a draft from being destroyed by a replay behind it (F1 (b)).
- **`backgroundOf` duplicated.** About 12 lines are copied from `LongTextFocus.svelte`, so that the stage edits no LongText file. Merging them is left to a later clean-up.
- **The menu snapshot as the open-time copy (F4).**
  - A sheet opened after an outside change between the menu opening and the tap shows the snapshot and refuses at Save, after the user's input. The other menu actions refuse at once.
  - That is accepted: the refusal is visible, nothing is overwritten, and the window is short.
- **Single-line inputs and stored line breaks.** A text input drops line breaks from what it shows. Typing then replaces the value without them, as classic's `TextInput` does. No Control `text` / `varName` field is multiline in classic.
- **An extra part (`studio-scripts-field-text`).** LongTextField always renders its own `part`, and a nested duplicate `studio-scripts-field` would double-match. The §8 census becomes 11.
- **Picker before `triggerEffectDisplay` loads.** It lists no types for one tick. Tests await the load.
- **No "change type" step** in the fields phase (§8 has no part for it). Cancel and pick again.
- **Selected event gone:** the sheet closes silently, as the effect menu does (D-SC5-2). No notice key is added.
- **Size.** About 20 test rows, several of them 12 types × variants. This is why the work is split into two coder dispatches (Approach).

## Finding dispositions

| Finding | Disposition | Where |
|---|---|---|
| F1 (SUBSTANTIVE) Ctrl+K/Z and the detail Back layer escape the modal sheet | **ADDRESSED.** Source read: `StudioScreen.svelte:118-148, 210-262`; `studioBack.svelte.ts:35-40, 70-89`; `StudioTriggerEvents.svelte:105-120`; `LongTextFocus.svelte:57, 115-186, 224-231`; `patternFocus.ts:66-94, 130-218`; `riskyConfirm.svelte.ts:1-60`; `historyStepContext.ts`. Fixes: (1) initial focus inside the panel; (2) the wrapper stops Ctrl+K (with `preventDefault`) and Z / Shift+Z / Y (without); (3) the detail layer gains `&& sheet === null`; (4) beyond the reviewer's fix, the screen's own detail-to-list layer, which re-registers the same way in the side-by-side layout and on a layout change, now yields through `formDetailPageOpen`; (5) the `LongTextFocus` modal pattern (inert background, Tab trap, focus watch), so focus cannot leave the sheet for the header and keys always pass the wrapper; (6) the history context is overridden, so a field's full-screen layer offers no Undo/Redo. Tests: S5-E, S5-L, S5-K, S5-F, S5-T. Mutants: M19 to M25, M29. Gate 1's open item on F1 (b) is resolved in the reviewer's direction: undo is blocked inside the sheet, following the risky-question precedent. That is not a new product trade-off. | §4 Modal layer, §5 Back layers, §7, A4, A11 |
| F2 (SUBSTANTIVE) `elseBranchOf` not pinned on string indents | **ADDRESSED** with the preferred fix: `elseBranchOf` is derived from `replaceEffect` (`null` means `noEnd`; an unchanged length means `else`), plus the If-type guard. S11 adds the crafted arrays A1 to A6 with hand-computed states; S1b covers the UI path. M17 is rewritten as a replacement by a coercing scan, killed by S11 and S1b. | §1, S1b, S11, M17, M31 |
| F3 (SUBSTANTIVE) a stored non-string is shown as empty | **ADDRESSED.** `displayText`: number, boolean and bigint as `String`; `null` and absent as `''`; object and array as `clippedJson`. Nothing is written until the user types, and typing replaces the value with a string (classic `bind:value`, MC-4030). This settles the reviewer's "read-only or typing replaces" question by parity, so it is not an open question. Tests: S4b, TS33 c, S11. Mutants: M26, M27. | §1, §3, A12 |
| F4 (EDITORIAL) edit index taken at pick | **ADDRESSED.** The v1 sentence is withdrawn. The seam extension passes the menu's `ref` and `effects`, so insert and edit refuse on any change since the menu opened (S6 (iv), M28). It edits `StudioTriggerEffects.svelte` and needs the orchestrator's nod; the fallback known limitation is stated in Open items. | §5, §6, Open items |
| F5 (EDITORIAL) spec deviations | **ADDRESSED.** Listed for the spec owner in Open items. The §3.11 gap is closed: fields and LT follow `editable` (S8). | §3, Open items |
| F6 (EDITORIAL) mutant table | **ADDRESSED.** M4 is split (M4a killed by S11, M4b by S1). M6 is reworded. M13 is withdrawn together with the "unchanged" branch (Simpler path). | Mutants to kill |
| F7 (EDITORIAL) fixtures and conditions | **ADDRESSED.** TS17-P names the `start` event. The SC-5 crafted lists live in `triggerSheetFixtures.test-helpers.ts`, are decoded and pinned in `StudioScriptsForm.cardFixture.test.ts` (`FX-S5`), and that file is in Expected files. | Required tests, Expected files |
| F8 (EDITORIAL) small gaps | **ADDRESSED.** `data-current` / `data-selected` are reserved (§3). `''` shows as the empty extra option. Non-holdable rows and non-string comments are skipped in `eventName` (S3). R3 is dispositioned as a classic difference (Invariants). The rebase onto `origin/main` is in Approach. | §3, Invariants, Approach |
| F9 (EDITORIAL) S12 extraction rule | **ADDRESSED.** Accessible names of form controls in document order; the classic sources are named; the coder shows that MS33 fails it. | S12 extraction rule |
| Simpler path (advisory) | `elseBranchOf` derived: adopted. The "unchanged" branch: dropped. Size: split into two coder dispatches. No rewrite alternative: Gate 1 found no structural cause. | §1, Approach |

## Premises

| Premise | Status |
|---|---|
| Studio root keys: Ctrl+K opens search; Ctrl+Z/Y replay unless a text field differs from its focus value; only a pending risky question swallows them; mouse button 3 is Back; Esc closes the screen layers in a fixed order | REOPENED (`StudioScreen.svelte:100-148, 207-262`) |
| `registerStudioBackLayer` registers from an `$effect` keyed on `isOpen`, so a layer re-registers as newest when `isOpen` turns true; the screen's detail-to-list layer yields to `formDetailPageOpen` and `toggleEditorPageOpen` | REOPENED (`studioBack.svelte.ts:35-40, 70-89`) |
| Events' detail layer `isOpen` and the `formDetailPageOpen` publication; `write` drops checks on `changedElsewhere` | REOPENED (`StudioTriggerEvents.svelte:73-120, 169-181`) |
| `formDetailPageOpen` is read only by the screen's detail layer | REOPENED (Grep in `src`: Events, `studioBack.svelte.ts:85`, `studioScreen.svelte.ts:60, 90, 135`, the back test) |
| `LongTextFocus` modal pattern: shell, inert background up to the Studio root, focus watch, Tab trap; it swallows Ctrl+K and lets the undo keys bubble; history buttons come from `STUDIO_HISTORY_STEP` and are hidden when it is absent | REOPENED (`LongTextFocus.svelte:4, 53-57, 115-186, 224-231`) |
| `patternFocus` helpers: `trapTab`, `makeInert` (counted holds), `returnFocus`, `watchFocus`, `registerShell`, `hasOpenShell` | REOPENED (`patternFocus.ts:66-94, 122-218`) |
| `registerShell` makes risky asks `'blocked'` | REOPENED (`riskyConfirm.svelte.ts:5-9, 57-59`) |
| LongTextField: props `editable`, `busy`, `onresult` required; Ctrl+E opens the full-screen layer, rendered inside the field; `registerStudioField` | REOPENED (`LongTextField.svelte:34-83, 482-506, 613, 890`) |
| Field controller writes only when the shown text differs from `lf(read())` | REOPENED (`fieldWrite.ts:59-92`) |
| `replaceEffect` Else rules: strict raw indents, `null` only on a missing End, two rows inserted, unchanged length when an Else exists; inputs copied | REOPENED (`triggerV2Blocks.ts:13-66, 163-246`) |
| The planner skips an equal `objSet` and returns `unchanged`; the form shows no line for it | REOPENED (`objectListOps.ts:965-991`; `StudioScriptsForm.svelte:90-105, 223-230`) |
| Effects menu snapshot (`ref`, `effects`) taken at menu open; `choose` passes only `index`; the existing exact `onpick` assertions | REOPENED (`StudioTriggerEffects.svelte:33-39, 205-288`; `StudioTriggerEffects.svelte.test.ts:27, 93, 99, 101`) |
| Classic edit-form markup: labels, `operandName` selects, `CheckInput` `addElse`, `≡` patch, `v2RunTrigger` options, Save paths | REOPENED (`TriggerV2List.svelte:150-177, 2940-3030, 3970-4014`; `SelectInput.svelte:2, 16, 31-34`; `CheckInput.svelte:30-31`) |
| Spec §3.5, §3.11 and the §8 SC-5 part list (10 names) | REOPENED (`SCRIPTS_SPEC.md:311-335, 414-427, 801`) |
| Card decoder provenance pattern (`decode(cardWith(...))`, pinned as written) | REOPENED (`StudioScriptsForm.cardFixture.test.ts:113-172`) |
| Back-test rig (real `installStudioBack`, fake width and observer) and a real-`StudioScreen` scripts rig | REOPENED (`StudioTriggerEvents.back.svelte.test.ts:1-103`; `StudioScriptsForm.charjs.svelte.test.ts:5, 129, 178`) |
| Handoff R3 leftover | REOPENED (`STAGE_HANDOFF.md:88`) |
| Control fields, order, labels and default keys (12 types); categories and order; Special / Low Level sets; `safeSubset` exceptions | INHERITED (v1 reopened; Gate 1 r1 CONFIRMED) |
| `lowLevelOn = Boolean(raw)`; the form unmounts when the owner is gone | INHERITED (v1 reopened; Gate 1 r1 CONFIRMED) |
| `buildEventEffects` strict index plus anchor; the anchor covers the whole row; label `edit`/`effect` | INHERITED (v1 reopened; Gate 1 r1 CONFIRMED) |
| Locale keys exist: `addElse`, `operandType`, `noConfig`, `triggerEffectCategory`, `deprecatedTag`, `studioScriptsOtherType`, `studioScriptsInsertAbove`; no `triggerCategories.Dictionary` | INHERITED (v1 reopened; Gate 1 r1 CONFIRMED) |
| LongTextField is a registered forwarding component; a literal `part=` passes `areaParts`; parts-test glob and the 46-name pin | INHERITED (v1 reopened; Gate 1 r1 CONFIRMED) |
| Svelte 5.57.3 `$state` proxy keeps key order | INHERITED (Gate 1 r1 verified in `node_modules/svelte`) |
| `lightTriggersMock` allow lists are fake | INHERITED (v1 reopened) |
| `checkSupported` answers from the allow lists before the flag for `display` / `request` | INHERITED (Gate 1 r1, `triggerEffectDisplay.ts:26-31`) |
| Maintainer answers Q1 to Q3 = A | INHERITED (worktree `SC5_PLAN.md`, "Maintainer answers (2026-11-30)") |
| The `SC5_STRING_INDENT` expected states | DESIGNED (computed by hand from `replaceEffect`; the S11 stub-and-real runs demonstrate them) |

## Open items

**Orchestrator decision (not a product question):**
- **F4 seam extension.** It edits `StudioTriggerEffects.svelte` (the `onpick` type and the two `choose` calls) and amends two assertions in `StudioTriggerEffects.svelte.test.ts`. Recommended.
- **If declined:**
  - drop §6, M28 and S6 (iv);
  - `openSheet` takes ref and copy at the tap;
  - Risks records the known limitation: "an outside change, or a keyboard undo, between the menu opening and the Insert-above tap is not detected; the insertion lands above the row now at that index; an Edit opens the effect now at that index, which the sheet shows".

**Design defaults (Gate 1 may veto):**
- D-SC5-1: the Else toggle is disabled on an If with no matching End.
- D-SC5-2: when the selected event is gone, the sheet closes silently.
- D-SC5-3: a sheet that loses `editable` stays open, with Save and the fields disabled.
- D-SC5-4: the picker re-filters on a live flag change.
- D-SC5-5: `noConfig` types start with focus on Cancel.

**For the spec owner (not blocking):**
- §8: the SC-5 census goes from 10 to 11 (`studio-scripts-field-text`).
- §6 and §10: the SC-5 key count goes from 1 to 0 (Q1 = A; `studioScriptsAddElse` is not added).
- §3.5: `eventName` includes the current event (classic).
- §3.5: "taken when the sheet opened" reads as "when the action that opens it started" (the menu's opening for Insert and Edit).
- §9: the TS33 base is the rebased `origin/main`.
- TS13 and TS33 use `charWith`, as SC-3 recorded.

**Scans before pushing** (the session runs them, besides the new and amended tests and `pnpm check`):
- `src/ts/themePack/areaParts.test.ts`, `stateAttributes.test.ts`, `studioColourRoles.test.ts`;
- `src/lib/UI/GUI/focusRingSweep.test.ts`;
- `src/lib/Studio/StudioScriptsForm.parts.test.ts` and the other `StudioScriptsForm.*.test.ts` files (TS26 no-execution spies, display safety);
- `src/lib/Studio/StudioTriggerEvents.back.svelte.test.ts`, `StudioScreen.back.svelte.test.ts`, `StudioScreen.combinedBack.svelte.test.ts` (Back chain);
- `src/lib/Studio/LongTextFocus.svelte.test.ts` (shell and inert neighbours);
- `src/lib/Studio/StudioPresetAdvancedForm.provider.svelte.test.ts` (P-a6, a repo-wide `apiType` scan: new files must not name it);
- `src/lib/SideBars/Scripts/TriggerV2List.*.test.ts`, `src/ts/studio/edit/tests/trigger*.test.ts`.

**Routing:**
- Coder: Sonnet, two dispatches (§10).
- Gate 2: opus-reviewer, for the block rules through the sheet, the changed-elsewhere refusal and the modal Back/key ownership.
- No translator run (zero keys).
- Not an expensive-to-reverse plan, so no senior-advisor.

**Artifacts:** `C:\Users\yor42\AppData\Local\Temp\risu-708-sc5\SC5_PLAN_v2.md` (this file) only. No repository file was written, and no scratch probe was run.
