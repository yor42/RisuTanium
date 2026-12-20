# #2366 stage handoff: create an assistant from a character (ENGINE stage)

Engine only. The Create-from-character screen and the character-menu entry are the next stage (Opus `frontend-design` session). Refs #2366, #2373. The UI stage closes #2366.

## Result
- New `src/ts/process/utility/assistants/assistantFromCharacter.ts` (pure mapping), `assistantSnapshotCreate.ts` (atomic create) and an additive tail in `assistantStore.ts` (`AssistantDraft`, `precheckCreateAssistant`, `createAssistantRecord`). No record-format change: a snapshot is a normal v1 record `{v, id, presetId, name?, persona?, icon?, states?}` with its own uuid and no source id (MC-13871). Keep-set, dirty tracking, duplicate, delete, `.bin` and `.rtb` need no change (verified in the plan and at Gate 2).
- Rulings: MC-13870 (what maps), MC-13871 (snapshot only; failed create leaves saved files unreferenced for the sweep), MC-13872 (route).
- Tests: four new files under `assistants/tests/` (71 tests); 22 plan mutants killed plus 8 of 10 independent Gate 2 mutants (2 equivalent). Neighbouring suites (assistants, manager, drive, storage, utilityConversationNodeLoad, characterMetaRefs) green; `svelte-check` 0 errors.
- Gate 1: two [REJECT] plan-text rounds (an equivalent mutant, the per-image order) revised in `PLAN.md` R1/R2; the R2 fix (drop an equivalent mutant) had no separate fresh re-check, Gate 2 ran the real mutants instead. Gate 2 (fresh opus-reviewer): [EDITORIAL], no substantive findings; four editorial items fixed in this PR.

## What the UI session must wire
1. Source: pick a character from `DBState.db.characters`, or import a card with `importCharacterProcess({name, data, returnCharacter: true})` (`characterCards.ts`); a returned character's assets are already stored, but if the user cancels, they are unreferenced leftovers for the sweep.
2. Preview: `mapCharacterToAssistant(character)` returns `{name, persona: PersonaPart[] (five parts, description and personality on), portrait, states: ImageCandidate[]}`; macro text is literal. Let the user toggle parts, edit text, edit the name, choose a preset (an existing task preset), choose up to 16 states and edit their names (`normalizeStateName` for input; names must be unique). Persona text = `composePersona(parts)` then user edits.
3. Optional per-image status: `checkCharacterImage(key, 'icon'|'state', signal)` decodes, so call it for visible or selected images only.
4. Create: `createAssistantFromCharacter({presetId, name, persona, icon: sourceKey|null, states: [{name, key: sourceKey}]}, signal)`; the result is `{ok:true, id, skipped[]}` (show skipped images with reasons) or `{ok:false, reason}` with reasons `container|limit|preset-gone|bad-name|state-limit|bad-key|save-failed|aborted`. `assistantImagePickText` words all of them; `aborted` shows nothing. Use `precheckCreateAssistant(presetId)` to refuse early.
5. New copy needed (en.ts plus 7 locales, MC-058): skip reasons `missing`, `not-image`, `bad-key` shown as skips, labels for the persona parts, the preview and cancel actions. The engine adds no strings.
6. The create screen runs no speech request and sets no memory, workspace or voice; a later ticket adds the voice step. Do not store a source id on the record.
7. Theme parts for any new UI register in `MANAGER_PART_NAMES` and `MANAGER_REACH`.

## Leftovers
- Refresh/linked mode: not built (snapshot only); a later ticket decides what to store.
- `bad-name`/`bad-key` refusals read as "save failed" in `assistantImagePickText`; the UI can word them better.
