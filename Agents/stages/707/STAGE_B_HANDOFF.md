# #707 stage b handoff: remaining per-type fields, type change, defaultText gate

Date: 2026-12-02. Session: #707 stage b ticket session (lane A staging prompt `t707-b`). Branch `claude/707-b`, base origin/main `9a0353e16`. PR: `Refs #707` (stage c closes). Tier 1, native Sonnet; no history-core file touched, no new `en.ts` key (so no locale change and no Korean proposal is owed).

## Delivered

- `StudioPromptItemCard.svelte`: every per-type field of spec section 3.
  - plain/jailbreak/cot: `type2` and `role` selects (with the existing text field).
  - cache: `depth` (integer), `role` (`all`/`user`/`assistant`/`system`).
  - chat: the advanced switch (`0`/`'end'` on, `-1000`/`'end'` off), `rangeStart`, `rangeEnd` with the "until chat end" switch (`'end'` and `0`, a disabled `0` shown while `'end'`), `chatAsOriginalOnSystem` only while the preset's own `sendChatAsSystem` is on.
  - authornote: `defaultText` is now a single-line composition-gate field with its own `createItemAnchor` (replacing the stage-a `LongTextField`).
  - persona/description/authornote/memory: the custom inner format switch (`"{{slot}}"` on, `null` off; any string, `''` included, reads on), an `innerFormat` long-text field with its own anchor, and `role2` (shown as `system` when absent).
  - A stored select value outside the options is shown as an extra "(unknown)" option; a wrong-typed stored value shows `studioPresetOobaForeign`; the first edit replaces it and undo restores it. A refused write puts the control back to the stored value.
  - Selects, switches and numbers are discrete steps (`editField` with `coalesceKey: null`); typing coalesces as before.
- `StudioPresetTemplate.svelte`: `onedit` carries `discrete`; `sendChatAsSystem` is read from the preset's own `presetSendChatAsSystem`.
- `ts/process/promptItemDefaults.ts` (new): `promptItemDefaults(type)` (Studio's add and type change use it through `templateDefaultItem`) and `applyClassicTypeChange(item)` (classic's type change, moved out of `PromptDataItem.svelte` unchanged in behaviour). `promptTemplateOps.ts` exports the option lists.
- Data-part names are lowercase kebab and literal (`studio-preset-template-range-start`, `...-default-text`, `...-inner-format`, `...-inner-switch`, `...-chat-as-original-on-system`); the select, number and switch controls sit inside a wrapper `div` carrying the part, because the themePack `areaParts` scan accepts only literal `data-part`.

## Tests

- New `StudioPresetTemplate.fields.svelte.test.ts` (15): T-b1 (chat), T-b2 (cache, plain `type2`/`role`, `role2`, inner format switch and text, `defaultText` gate, foreign values with undo, the held-field reorder refusals), T-b3 (type change), T-b4 (visibility from an inactive preset's own values). New `promptItemDefaults.test.ts` (5): classic type change guard (T-b5, passes before and after), defaults parity, no-op round trip (a write of the stored value is `unchanged`, an edit keeps every other key, MC-175/MC-350).
- Mutants (scratch copy under `%TEMP%\b707-scratch`, outside the tree), all killed: M-b1 (type change keeps stale keys; T-b3), M-b2 (chatAsOriginalOnSystem always shown / never shown; T-b1), M-b3 (switch writes `''`; T-b2), M-b4 (`defaultText` gate passes the displayed item; T-b2), M-b5 (`innerFormat` port passes the displayed item; T-b2).
- Source-scan set before the push (178 files incl. every `readFileSync` test, areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, PromptDataItem, PromptSettings, StudioPresetTemplate): 176 files, 5955 tests pass, 3 skipped. `svelte-check` (8 GB heap): 0 errors, 5 pre-existing warnings.

## Known limits and leftovers

- Cards are always expanded and there is no drag, token total, warning box or per-item button names (stage c).
- The add picker is still the native select of stage a (R1 judges it).
- Gate 2 (fresh native Sonnet adversarial-reviewer, `%TEMP%\risu-b715\gate2-707-b.md`): **[EDITORIAL]**, no substantive finding. Leftovers, all known limitations: E1 the refused-write reset of selects, switches and the gate input is untested (only the integer reset is); E2 classic's `PromptDataItem` call site of `applyClassicTypeChange` is not mounted in a test (one line, read by the reviewer); E3 a wrong-typed `name` shows empty with no foreign note (the first edit replaces it).

## Device row owed (R2; not run, lane A queues it)

Note 9 through the device-runner, synthetic data, phone layout, targets 44 px:
1. On a synthetic preset with a template, add one item of each type through the picker (plain, jailbreak, chat, persona, description, authornote, lorebook, memory, postEverything, chatML, cache; cot only with the preset's chain-of-thought on): each add is one step and the card shows exactly that type's fields.
2. Change a plain item with text to a chat item and undo: the plain item and its text return; the name stays through the change.
3. Chat item: turn on advanced, set a range, toggle "until chat end", turn `chatAsOriginalOnSystem` on a preset whose send-chat-as-system is on; each is one undoable step.
4. Authornote `defaultText` and an inner format typed with GBoard (Korean), soft keyboard up: text lands on its own card; then move another card by its button: one structural step and the text stays.

## Next stage

Stage c (Tier 1): warnings, token totals, drag, keys, open state, expand all, per-item names; closes #707. Reads this file, the spec and the stage-a handoff.
