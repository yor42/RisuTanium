# #707 sizing packet (prepare-gate), revision 4 refresh

Date 2026-12-02. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\707-spec`, branch `claude/707-spec` at `e7029c078` (origin/main), clean except the session's own work: the revised `docs/design/studio/PRESET_TEMPLATE_SPEC.md` and the untracked `Agents/mc/707-spec.md` (MC-6690, MC-6691) and `Agents/stages/707/`. Source read with Read/Grep only; no build, no test run. Spec under sizing: revision 4 as revised after Gate 1 rounds 1 and 2, in the repository at `docs/design/studio/PRESET_TEMPLATE_SPEC.md` (changes 13 and 14), replacing revision 3 (`ab880aeda`).

## Trigger

MC-6690: refresh revision 3 in place after #706 closed (stages c to f merged, `64baa9eb6`), #979/#980 (Studio edits wrong-typed values like classic), #1036 (producer copies), #1067 (absent keys stay absent), #148 (preset restore points), #150 (save as you type) and #149 (preset locks) changed the code the stages build on. Add an MC-4030 parity table and a fresh Gate 1. Gate 1 round 1 (`[REJECT]`, four substantive findings) is answered by spec change 13; Gate 1 round 2 (`[REJECT]`, one substantive finding N1 on the composition-gate anchor, eight editorials) by spec change 14.

## Mechanism (load-bearing evidence)

- The template is the existing `promptTemplate` key of a `botPreset` slot and of the working settings (`database.svelte.ts:2374, 2669`), normalized by `normalizePromptTemplate` at load, in `setPreset`, in the save and on import (`:3050-3082`). Studio adds one session-only history path `presetPromptTemplate` whose value is the whole list, written through the existing preset session adapter (`presetTarget.ts:586-683`, unchanged) and recorded as one `set` op per operation (MC-3974).
- The new value kind follows the `numberList` precedent (`71b761baa`): kind decisions are centralised in `fieldAccess.ts` (`valueMatchesKind`, `typeofKind`, `valuesEqual`, `cloneValue`), so `historyModel.ts` changes only its `FieldValue` union. Two helpers change behaviour: `valuesEqual` compares two non-array objects with `sameJsonValue` (today `===`, `fieldAccess.ts:126-134`), and `cloneValue` copies the list by index and sends every element that is not a string or a finite number through `toPlainJson` (a hole and a non-finite number become `null`; today it maps any such element to a bias row, `:138-143`, so `null` throws and `true` becomes `[undefined, undefined]`). Existing kinds give the same results (CG; a number list holds finite numbers only, `:81-83`).
- One value domain, plain JSON: the reader and writer copy through `cloneValue`; the writer does not run `normalizePromptTemplate`, which would rewrite a carried unknown role (`database.svelte.ts:3030-3048`) and leave the stored value unequal to the recorded `after` (`studioSetters.ts:390-402`).
- The registry row is `editWhenAbsent: false`, so `buildFieldEdit` refuses every `editField` while the preset has no template (`studioSetters.ts:394`, the only enforcement point); the enabling switch is a `sessionEdit` step, which never reads the flag (`ownerHistory.svelte.ts:991-1027`). The switch row is offered only while the stored value is not an array (`presetHasTemplate`, `presetTarget.ts:274-281`), so a stored array the codec refuses (read `{ had: false }`, `:166-181`) is never replaced by `[]`.
- The preset owner is a session kind (`sessionKinds.ts:16-262`): memory only; its steps are never parsed (the only production caller of `parseOwnerRecord` is `studioHistoryStore.ts:483`), so item validation belongs to the edit builders (per written key), not the parser.
- Structural steps run through `sessionEdit` (`ownerHistory.svelte.ts:317`, used by `modeStep.ts`), which builds on the live list in one synchronous call, never coalesces and records the restore point as `editField` does (verified at Gate 1 round 1).
- The expected-item guard (a held text write cannot land on another item after a reorder) is settled in spec 4.3 and ships in stage a. One rule for every held field: the anchor exists exactly while the field's browser composition is live; it is set at the first composing edge, replaced by the item as written after each landed write of that field, never re-captured while it exists, and cleared after the final write. One helper (`createItemAnchor` in `promptTemplateOps.ts`) holds it. LT fields drive it from `LongTextField`'s existing `oncomposing` edges (a flush keeps the controller's composition, `fieldWrite.ts:119-122`). Composition gates (`name`, `defaultText`) drive it from the card's own `compositionstart`, composing `input`, `compositionend` and `focus` handlers, not from `gate.composing`, because the gate's `flush` ends its hold while the browser composition goes on and its `end` always writes (`toggleBuilderModel.ts:241-269`; Gate 1 round 2 finding N1). The pure builders compare the live item with the anchor. `fieldWrite.ts`, `LongTextField.svelte`, `createCompositionGate` and the `LongTextWritePort` contract are not changed (`fieldWrite.ts:50-134`, `LongTextField.svelte:594-613, 683-686`). Accepted limitation: the guard compares content, so with two deep-equal items an outside reorder during a live composition can put the edit on the other copy (no data lost).
- Drag reuses `createListDrag` (`listDrag.svelte.ts:34-89`) and the drop geometry of `layoutDrop.ts`; the scroller resolver `nearestScroller` (`windowHost.svelte.ts:223`) is private today.

## Subsystems touched

| Subsystem | Files (expected) | Stage |
|---|---|---|
| Studio history core (one-build-at-a-time slot) | `fieldAccess.ts`, `fieldRegistry.ts`, `historyModel.ts` (type union; retention cap if chosen), `sessionKinds.ts`; `ownerHistory.svelte.ts` only for the cap | a only |
| Preset session adapter | `presetFields.ts` (row, value union); `presetTarget.ts` read, not changed | a |
| Persisted preset storage | none changed (no format change; `database.svelte.ts` not edited) | — |
| Studio preset form | `StudioPresetAdvancedForm.svelte` (mount, switch row condition, `SECTION_PATHS`), new `StudioPresetTemplate.svelte`, `StudioPromptItemCard.svelte` (wiring of the anchor edges), `ts/studio/edit/promptTemplateOps.ts` (builders, field check, guard, `createItemAnchor`) | a, b, c |
| Classic prompt template | `PromptDataItem.svelte` re-pointed at `ts/process/promptItemDefaults.ts` (CG); `templateCheck.ts` split (CG) | b, c |
| Shared windowing | `windowHost.svelte.ts` (export `nearestScroller`) | c |
| Token counting | Studio counter route (`tokenCount.ts`, `tokenCountApp.ts`), MC-6691 | c |
| Locales | `en.ts` + 7 locales, `localeParity.test.ts` | a, c |

## Stages

| Stage | Scope | Tier | Coder | Gate 2 | Slot | Device rows |
|---|---|---|---|---|---|---|
| a | kind, path, adapter row, builders and field check, expected-item guard with its capture rule and `createItemAnchor`, add/remove/move by buttons with the structural flush, text-carrying items and `name`, the switch, retention and keystroke measure | 2 | Opus | opus-reviewer | holds the history-core slot | R1 (with IME typing near a button reorder) |
| b | remaining per-type fields, type change, `promptItemDefaults.ts`; all writes through the stage-a builders, and the `defaultText` and `innerFormat` anchors through `createItemAnchor` unchanged | 1 | Sonnet | native Sonnet | none | R2 |
| c | warnings, totals, drag (calls the stage-a `templateMove` and guard; flush before `drag.start`), keys, focus, announcements, expand all, classic-button removal; closes #707 | 1 | Sonnet | native Sonnet | none | R3 to R6 |

Order a → b → c (b and c share files). Stages b and c are Tier 1 only while they touch none of: the stage-a kind, the edit builders, the expected-item guard or its capture rule (`createItemAnchor` and the edges of spec 4.3 included), `createCompositionGate`, `fieldWrite.ts`, `LongTextField.svelte`, the adapter, the history-core files; otherwise Tier 2. Stage c's Tier 1 rests on the guard being settled in the spec and shipped and gated in stage a (Gate 1 round 1 finding S4; the gate lifecycle completed at round 2, N1); revision 4 before that fix left the capture rule to stage c's in-session plan, which would have required Tier 2.

## Decision-critical product and error behaviour

| Item | State |
|---|---|
| Data model, whole-list `set` step, one step name | SETTLED (MC-3974, MC-5722, MC-6690) |
| Totals only, no per-item chip; chip names the active model | SETTLED (MC-5721, MC-4038) |
| One-way switch; add asks the type first | SETTLED (MC-4722, MC-4723) |
| Touch reorder through the visible handle and `createListDrag` | SETTLED (MC-5331 pattern, MC-6690) |
| Every preset, active or not; visibility from the preset's own values | SETTLED (MC-3972, MC-3979) |
| Stored values the controls do not offer (unknown enum, wrong type): first edit replaces, undo restores exactly; carried values are never normalized by Studio | SETTLED as a pattern (MC-4869, MC-5981); its application to list items is a design default |
| Token totals for an online-only tokenizer | SETTLED: MC-6691 (Studio's counter route, no remote call; labelled estimate for online-only models) |
| A held write refused by the expected-item guard: refusal line and field reset, as the LT stale-text refusal | design default (existing LT error behaviour), open to veto |
| Two deep-equal items and an outside reorder during a live composition: the edit can land on the other copy (content-based guard, items have no identity) | design default (accepted limitation, no data lost), open to veto |
| A stored array the codec refuses: note and classic button, no switch | design default (keeps the stored value), open to veto |
| Retention cap kind and number | OPEN for stage a's Gate 1 (technical, after the measure); not a product question |
| All other choices | design defaults listed in spec section 10, open to veto |

## Critical contracts changed, failure scenarios

| Contract | Failure scenario | Guard (spec) |
|---|---|---|
| Persisted preset writes (slot and working `promptTemplate`) | an active edit lands on the slot and is lost at save, an inactive edit lands on `db`, or an undo after a preset switch writes the wrong copy | routing by id; T-a2 |
| Persisted value shape | an edit writes an item the prompt builder throws on (`card.text.includes`, `convertPromptRole[card.role]`, `process/index.svelte.ts:1842, 1855`) | field check on the keys a builder writes; T-a4 |
| Persisted value preservation | a copy damages a non-object entry (`null`, `true`, an array), a non-finite number or a hole breaks replay equality, a write rewrites a value it did not touch (normalization), or the switch replaces a stored array the codec refuses | `toPlainJson` per element that is not a string or a finite number, by index; no normalizing writer; switch row only for a non-array; T-a4, T-a12 |
| Shared history value helpers (`valuesEqual`, `cloneValue`) | an existing kind's equality or copy changes (bias rows, number lists) and replays diverge; history focus misreports | CG on every existing kind; focus case; T-a5 |
| Closed `SetPath` registry, frozen facts | a stored record parses differently or accepts the new path | T-a1, frozen test |
| Template creation | an `editField` or a held write creates a template on a preset that has none | `editWhenAbsent: false`; T-a7 |
| Item addressing | a held text or name write lands on another item after a reorder, including after a gate flush that ended the gate's hold mid-composition or a `compositionend` after blur | structural flush and expected-item guard with the browser-composition anchor; T-a11 (LT and gate cases), T-b2 |
| History memory (session kind) | 100 + 100 whole-list steps of a large template exhaust phone memory; a keystroke on a large template stalls | measure and cap; keystroke timing; T-a6, R6 |
| Dirty tracking | a template write does not mark the save | T-a9 (real hook; M-a18) |
| #148 restore gate and capture | a template write lands on restored content, or no automatic point is taken | adapter-only writes; T-a10 |

No format change, no migration, no `.bin`/`.rtb` shape change; upstream reads the same `promptTemplate` (MC-175, MC-223, MC-350).
