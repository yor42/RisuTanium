STATUS: PLAN READY

# E2a (#2640) plan, revision 3: built-in Iris assistant, bundled preset, seeding, guards

## Summary
- Base: worktree `C:/Projects/RisuAI/.claude/worktrees/e2a`, origin/main 7699308c3. Authority: DESIGN.md section 6 (rev 6, Gate 1 passed), MC-14710, MC-14715, MC-15053, MC-15059, MC-13896 Q12/Q14, MC-14640, MC-15100..15102, and MC-15240, MC-15241, MC-15242 (`Kind: product ruling`, `Agents/mc/e2a.md`).
- Revision 3 answers Gate 1 round 1 ([REJECT], S1 and E1..E3) and records its ruling on the numbered-backup load. Everything else is revision 2. See "Gate 1 r1 disposition".
- S1: `readAssistants` and its pure helpers move to a new DBState-free leaf, `assistantRead.ts`, which `assistantModel.ts` re-exports. The MC-15242 helper imports that leaf, so the static graph `importTree.ts` adds never reaches `stores.svelte`. T22b moves to the node-environment `importTree.test.ts`, and T24 runs the 16 node-environment import test files on the changed tree.
- Mechanical refinements of section 6 (from revision 1): `BUILTIN_IRIS_PERSONA = irisPersonaBlock('iris')`; `irisModelId` and `utilityAvailable` move to leaves, re-exported in place; the admission adds a `taskPresets` container check.
- Boot step: one synchronous step in `bootstrap.ts:loadData` after the module-preset boot apply, before `loadedStore`, with `markBootWrite` and a queued notice.
- MC-15242: the rule runs in `applyImportOverlay`, so the import commit itself writes it. Nothing is written after the reload, DBState is not touched, and there is no boot rule. It applies to the numbered-backup load too (Gate 1 r1 ruling).
- No new root key, migration or data-part. 8 new en keys and 2 reworded ones. Critical contracts: the boot write before `saveDb` and the content of the import commit, so Gate 2 goes to opus-reviewer.

## Requirements and scope
In scope:
1. A fixed-id built-in record, seeded by the Iris toggle with reads on (MC-14710) and by boot with reads off (MC-14715), plus its bundled preset, which copies the Iris model at seed time.
2. A failed seed keeps Iris on, toasts, and retries on the next toggle or boot (MC-14715).
3. Toggle off turns only the built-in's reads off (MC-15059).
4. A one-time boot notice.
5. The built-in persona fallback and Reset use the shipped Iris voice text whatever `acc.irisPersona` says (MC-15053, MC-15241).
6. Delete guard (MC-13896 Q14). Duplicate drops the id and reads. A duplicate of a built-in with no own persona stores `BUILTIN_IRIS_PERSONA` as its own (MC-15240).
7. The `.bin` warning names the built-in and its preset with no filter (MC-15053).
8. `irisPrivacy` help reworded (MC-13896 Q12).
9. A `.bin` import, or a numbered-backup load, that leaves Iris off sets the built-in's `readsAppData` off. Record, preset, conversations and other settings stay (MC-15242, applying MC-15059). An ordinary boot never changes reads.
10. Revision 3 (technical prerequisite of 9, MC-091): the assistant-list reader is a DBState-free leaf, so the store2 import library keeps loading in node.

Out of scope: E7 import pass (its call goes in `reconcileBuiltinIris`'s success branch); E9 grant ending (extends the toggle-off use of `setAssistantReadsAppData`); E3b files; side-chat selection (E2b); Iris sheet changes.

## Approach and stages
One PR, one coder, in this order; each step testable alone.

1. **Leaves.**
   - New `src/ts/process/utility/assistants/builtinIris.ts`:
     - `BUILTIN_IRIS_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'` and `BUILTIN_IRIS_PRESET_ID = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'`: fixed literals that are persisted identity and never change.
     - `BUILTIN_IRIS_NAME = 'Iris'`.
     - `BUILTIN_IRIS_PERSONA = irisPersonaBlock('iris')`. `iris.ts` has only type imports, and the sha golden still pins the text.
     - `isBuiltinIris(id)`: exact id compare.
     - Its only runtime import is `src/ts/iris.ts`.
   - `src/ts/iris/irisModel.ts:irisModelId()` (the body of `irisSession.svelte.ts:irisModelId`, which re-exports it).
   - `src/ts/process/utility/utilityAvailable.ts:utilityAvailable()` (moved from `utilityConversation.svelte.ts`, which re-exports it).
   - Revision 3 (S1): new `src/ts/process/utility/assistants/assistantRead.ts`, the DBState-free reader.
     - It receives, moved unchanged from `assistantModel.ts`: `AssistantView`, `readAssistants`, `isAssistantStateName`, `isAssistantImageKey`, and the private `isObject`, `nonEmptyString`, `readIcon`, `readStates`, `STATE_NAME_MAX_UNITS` and `RESERVED_STATE_NAMES`.
     - Its only import is `CHAR_META_ASSET_PATH` from `src/ts/characterMetaRefs.ts`, which imports nothing.
     - `assistantModel.ts` imports what it uses from the leaf and re-exports `readAssistants`, `isAssistantStateName`, `isAssistantImageKey` and `type AssistantView`. No importer is edited. `assistantModel.ts` keeps its own private `isObject`/`nonEmptyString` for `assistantsLeftOut`.
     - The leaf's doc comment states the invariant: it imports no page store, so the storage library can read the format in node. The readability rule (`v`, `id`, `presetId`, the duplicate-id `seen`) exists once, in the leaf.
2. **Store.** `assistantStore.ts`:
   - A private `buildRecord(draft, id)` factored out of `createAssistantRecord`. It takes named fields only and never `memory`.
   - `seedBuiltinIris({ readsAppData }) → { ok: true, id } | { ok: false, reason: 'container'|'limit'|'preset-gone'|'present' }`:
     1. `createGate(BUILTIN_IRIS_PRESET_ID)`.
     2. Refuse `present` when any entry `carriesId(entry, BUILTIN_IRIS_ID)`, readable or not.
     3. Otherwise build the record named 'Iris', set `readsAppData` explicitly, and write it with one `assign`.
   - `AssistantRefusal` is not widened.
3. **Preset.** `presetActions.ts`:
   - `taskPresetCarriesId(id)`: true for any stored object entry with that id, readable or not.
   - `addSeededPreset(id, model): boolean`:
     - Returns false and writes nothing when `taskPresets` is defined and not an array.
     - Otherwise creates the list if absent and pushes `{ id, name: 'Iris', instructions: '', model }`, with no persona. The pushed object passes `validateTaskPreset`.
4. **Reconcile.** New `builtinIrisReconcile.ts`.
   - Static imports only from: the leaves, `assistantStore`, `assistantModel`, `presetActions`, `restoreInProgress`, `pageStorageMode`, `alert`, `alertPrompts`, `bootWindow` and `src/lang`.
   - `reconcileBuiltinIris(source)` runs in one synchronous stretch:
     1. `irisEnabled !== true` → `off`.
     2. `!utilityAvailable()` or a read-only page → `unavailable`.
     3. `restoreInProgress()` → `restoring`.
     4. The list is not an array → refused `container`.
     5. The built-in is present, meaning any entry `carriesId(entry, BUILTIN_IRIS_ID)`, readable or not (revision 3, E1):
        - `repaired` when that entry is readable, points at the bundled preset, that preset is gone and `taskPresets` is usable: push the preset with `irisModelId()`.
        - Otherwise `present`, which covers an unreadable entry carrying the id. Neither branch touches `readsAppData` or pushes a preset.
     6. `taskPresets` is not an array → refused `presets-unreadable`.
     7. `precheckCreateAssistant` (`preset-gone` passes) → refused `container` or `limit`.
     8. `addSeededPreset(..., irisModelId())` when the preset is absent.
     9. `seedBuiltinIris({ readsAppData: source === 'toggle' })` → `seeded`.
   - `irisToggled(on)`:
     - On: reconcile `'toggle'`. A refusal toasts `language.iris.builtinSeedFailed(reasonText)`.
     - Off: `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)` when a readable built-in exists. A refusal is silent.
   - `builtinIrisAtBoot()`: reconcile `'boot'`.
     - `seeded`: `markBootWrite()`, then `queueNotice`.
     - `repaired`: `markBootWrite()` only.
     - `refused`: the same toast as the toggle path.
     - Every other result, including `off`, writes nothing (MC-15242 lives only in step 11).
5. **Settings row.** `acc.irisEnabled` keeps `bindKey` and gains a `setValue` that sets the flag and dynamically imports the reconcile to call `irisToggled` (the `acc.irisDeleteAll` pattern). `inputShellSettingsData.ts` uses the same object through `plain(...)` and needs no edit.
6. **Boot.** In `bootstrap.ts:loadData`, after the module-preset boot apply and before `const db = getDatabase()`, add `try { builtinIrisAtBoot() } catch (error) { console.error(error) }`. This point:
   - is reached by both boot branches;
   - comes after `postStore2Notices`, and before `loadedStore` and `saveDb`;
   - uses `markBootWrite` like `runBootModulePreset`;
   - adds no await between `settlePackDecision` and the module-preset apply.
7. **Persona.** `hybridPersona.ts:sendPersonaOf`: when the view is the built-in and has no non-blank string persona, return `BUILTIN_IRIS_PERSONA` before `personaOf(preset)`. MC-15241: always the constant, never `irisPersonaBlock(irisPersonaOf(db))`.
8. **Guards.**
   - `deleteAssistant`: the first statement returns `{ ok: false, reason: 'builtin' }` for the built-in, before `findAssistant` and the confirm. `AssistantDeleteResult` gains `'builtin'`, and `deleteFromManager` maps it to `deleteBuiltin` (exhaustive switch).
   - MC-15240: in `assistantStore.ts:duplicateAssistant`, after the existing string-persona copy, when `isBuiltinIris(id)` and the copy has no non-blank string persona (the same test as step 7), set `copy.persona = BUILTIN_IRIS_PERSONA`.
     - A built-in with its own persona is copied as today. Non-built-ins are unchanged.
     - The copy still gets a new uuid and no `readsAppData`.
     - The doc comment names the rule.
9. **UI** (`ManagerAssistantDetail.svelte` only):
   - "Built-in" badge (`manager-badge`).
   - Built-in persona help (same part as the existing help).
   - Outlined Reset, shown only for a built-in with an own non-blank persona: `alertConfirm(assistantPersonaResetConfirm)`, then `report(setAssistantPersona(id, ''))`.
   - Delete stays enabled and shows `deleteBuiltin` through the existing notice.
   - Only existing data-parts are used; `areaParts.ts` and `styles.css` are untouched.
10. **Locales** (I8, MC-058): the coder writes `en.ts`; the translator writes the 7 others, keeping the maintainer's ko edits; `localeParity` passes.
11. **MC-15242: reads off after a `.bin` import or a numbered-backup load.**
    - Traced path (REOPENED in revision 2):
      1. `LoadLocalBackup` calls `commitStore2Import` (`storeImport.ts:933`).
      2. That takes the page's assistants verbatim (`pageAssistants` :847-849, :957).
      3. They reach `applyImportOverlay` on both paths:
         - whole: `importLegacyTree` → `prepareImport` (`importTree.ts:521`);
         - streamed: `resolveRoot`, used by the dry pass and the commit (`importStream.ts:184-190`).
      4. The overlay drops the file's keys and sets the page's (`importTree.ts:359-367`).
      5. The overlaid root is planned and committed (`force: true`, label `import`).
      6. `announceStore2Import` reloads, and the boot reads the committed tree.
    - Where `irisEnabled` comes from: `resolveLegacyRoot` copies the file's root (`resolve.ts:492`), and no import step touches the key. Only the export deletes it (`backuplocal.ts:391`). A fork export and an upstream file never carry it, so Iris is off afterwards.
    - **Change:** in `applyImportOverlay`, right after the page's `utilityAssistants` is set, add `if (database.irisEnabled !== true) { database.utilityAssistants = builtinReadsOffAfterImport(database.utilityAssistants) }`.
    - New pure `builtinReadsOffAfterImport(stored)` in new `src/ts/process/utility/assistants/builtinIrisImport.ts`.
      - Revision 3 (S1): it imports `readAssistants` from `assistantRead.ts` and `BUILTIN_IRIS_ID` from `builtinIris.ts`, nothing else. It never imports `assistantModel.ts`. The graph `importTree.ts` gains is therefore `builtinIrisImport` → {`assistantRead` → `characterMetaRefs`; `builtinIris` → `iris.ts` (type-only imports)}, with no `stores.svelte`.
      - It returns `stored` unchanged unless it is an array holding a readable view (the leaf's v1 and duplicate-id `seen` rules) with `id === BUILTIN_IRIS_ID` and `readsAppData === true`.
      - In that case it returns a new array in which only that entry is replaced by `{ ...raw, readsAppData: false }`.
      - Unreadable entries, a second entry with the same id, other assistants and a non-array container are never rewritten (I5).
    - Why the overlay and not a post-import step:
      - It is the one point that sees both the page's assistants and the imported tree's `irisEnabled`. `commitStore2Import` never sees the tree on the streamed path.
      - It is shared by both paths and both streamed passes, so the dry pass and the commit encode the same value.
      - The import commit writes the value. There is no write after the reload, no DBState mutation, no dirty-tracking dependency and no `markBootWrite` (I6).
      - A declined, refused or failed import changes nothing.
      - A boot rule could not tell an import from a user who turned Iris off and then turned the built-in's reads on by hand, and would override that choice.
    - Other overlay callers (REOPENED in revision 2):
      - The start-up `.bin` import passes no page carry (`bootImport.ts:204-236`), so the rule finds nothing to change.
      - The numbered-backup load (`storeRestore.ts:478`) also goes through `commitStore2Import`. The rule applies there unchanged: a restored tree that leaves Iris off turns the built-in's reads off; one with `irisEnabled: true` keeps them. Gate 1 r1 ruled this (keep, do not narrow to `.bin`): it is MC-15059 applied to the same step through MC-15242, not a new product trade-off (MC-091).
      - `.rtb` restores never call the overlay.
    - The overlay's doc comment names the rule.

## Expected files
- New:
  - Under `src/ts/process/utility/assistants/`: `builtinIris.ts`, `builtinIrisReconcile.ts`, `builtinIrisImport.ts` and (revision 3) `assistantRead.ts`.
  - `src/ts/iris/irisModel.ts` and `src/ts/process/utility/utilityAvailable.ts`.
- Changed:
  - `assistantStore.ts` (seed; the duplicate rule), `assistantLifecycle.ts`, `hybridPersona.ts`
  - Revision 3: `assistantModel.ts` (the reader moves to the leaf; re-exports only, no behaviour change)
  - `src/ts/manager/presetActions.ts`, `src/ts/manager/assistantActions.ts`
  - `src/ts/setting/accessibilitySettingsData.ts`
  - `irisSession.svelte.ts` and `utilityConversation.svelte.ts` (re-exports only)
  - `src/ts/bootstrap.ts`
  - `src/ts/storage/store2/legacy/importTree.ts`
  - `src/lib/Manager/ManagerAssistantDetail.svelte`
  - `src/lang/{en,ko,cn,zh-Hant,ja,vi,de,es}.ts`
- Not changed: `inputShellSettingsData.ts`, `areaParts.ts`, `backuplocal.ts`, `storeImport.ts`, `importStream.ts`, `bootImport.ts`, `storeRestore.ts`, `settingsFields.ts`, `styles.css`, `characterMetaRefs.ts`, `iris.ts`.

## Invariants and compatibility
- **I5 / MC-350.**
  - The record is an ordinary v1 record and the preset an ordinary `TaskPreset`. There is no `builtin` key; the id is the only authority.
  - An older fork build reads both as ordinary data. If it deletes them, the next E2a boot re-seeds with reads off.
  - Unreadable entries are never rewritten by the seed, the admission or the import rule. A non-array container is refused or kept verbatim.
  - Revision 3: the reader moves unchanged, so every readability decision stays the same (the existing `assistantModel.test.ts` `readAssistants` suite guards it).
- **I6.** DBState writes go through the existing writers, and a boot write adds `markBootWrite`. The import rule writes no DBState: it changes the tree the import commit encodes.
- **I9.** No new root key.
- **Node loadability (revision 3).** The store2 import library (`importTree.ts`, `importStream.ts`) never statically reaches `stores.svelte`; its node-environment tests load it without a `stores.svelte` mock.
- **`.bin` (MC-175, MC-223, MC-774, MC-15053).**
  - Fork → upstream: the export already deletes `taskPresets`, `irisEnabled`, `utilityAssistants` and the default id, and names the presets and assistants with no filter. Upstream data is unchanged.
  - Upstream → fork: the page's presets and assistants are kept, so the built-in and its preset survive. With MC-15242 their reads go off when Iris ends off. The file's upstream data is untouched.
- **`.rtb`.**
  - A full `.rtb` carries `irisEnabled` and the reads.
  - A pre-E2a `.rtb` with Iris on and no record re-seeds with reads off at the reload boot (DESIGN §18).
  - A settings-only `.rtb` carries none of these keys.
- **MC-14640.** A `pluginmodel:::` model is never refused by the seed (E2-T13).
- **I8** as step 10. I1-I4, I7 and I10 are untouched.

## Acceptance scenarios
- A1: Turning Iris on (either placement) seeds the record with reads on, and the preset with the Iris model, exactly once.
- A2: A boot with Iris on and no record seeds the record with reads off and queues the notice once. Later boots and toggles add nothing.
- A3: A failed seed writes nothing, toasts and keeps Iris on. A later boot or toggle seeds once there is room.
- A4: Toggle off sets only the built-in's reads off. Toggle on again leaves them off.
- A5: The built-in's persona falls back to the shipped Iris text ahead of any preset, also with the "Plain assistant" voice (MC-15241). Reset removes the own persona.
- A6: Delete of the built-in is refused with no confirm. Duplicate gives an ordinary assistant: with no own persona, the copy holds `BUILTIN_IRIS_PERSONA`; an own persona is copied as is (MC-15240).
- A7: The `.bin` export names 'Iris' in both lists. A `.bin` import keeps the record and the preset. A boot after a `.rtb` restore with no record re-seeds.
- A8: Hosted web, Node, read-only pages and a restore in progress never seed.
- A9: The Manager shows the badge, the built-in help, and Reset only for a built-in with its own persona.
- A10: after a `.bin` import (whole or streamed), or a numbered-backup load, that leaves Iris off:
  - the built-in's reads are off;
  - its other keys, its conversations, the default id, the preset list and other assistants' reads are unchanged;
  - the page reloads once.
  A tree with `irisEnabled: true` keeps the reads. An ordinary boot with Iris off and the built-in's reads on leaves them on. The numbered-backup load is covered through the shared overlay (T22b); a separate `loadStoreRestorePoint` row is not required (Gate 1 r1).
- A11 (revision 3): the store2 import library and its node-environment tests load in node with no `stores.svelte` mock.

## Required tests
Classes: R = regression reproducer, C = compatibility guard, D = diagnostic. Every R is DESIGNED, NOT DEMONSTRATED until the coder shows it failing on 7699308c3. "Mutant-only" rows need a new export: a run on the base is a setup failure, which does not qualify, so their evidence is the mutants they kill. Base-runnable rows import existing modules and use the id literals. A C row that needs a new export as its producer cannot run on the base (revision 3, E2): it pins existing behaviour and its evidence is the named mutants or the existing equivalent row.

New test files:
- `src/ts/process/utility/assistants/tests/builtinIris.svelte.test.ts`, called BI below
- `src/ts/setting/accessibilitySettingsData.irisEnabled.test.ts`, called AS below
- `src/ts/bootstrap.builtinIris.test.ts`, modelled on `bootstrap.folderGrants.test.ts`
- `src/lib/Manager/ManagerAssistantDetail.builtin.svelte.test.ts`, run in jsdom

| id | scenario | class | pre-fix base 7699308c3 / expected failure | fixture / file |
|---|---|---|---|---|
| E2-T1 | A1 through the real row and `setSettingValue(item,true,ctx)`; `vi.waitFor` | R, demonstrable | flag set, no literal-id entry; "record exists" fails | real `acc.irisEnabled`; desktop transport mock, `setPageStorageMode('store2')`; AS |
| E2-T2 | unreadable `{id:BUILTIN_IRIS_ID}` (no `v`) blocks the seed through each of `reconcileBuiltinIris('toggle')`, `reconcileBuiltinIris('boot')` and `seedBuiltinIris`; result `present`/refused, the entry kept verbatim, preset count 0 (revision 3, E1) | R mutant-only | - | raw entry; BI |
| E2-T3 | boot seed writes reads false; present record with reads off stays off on a toggle reconcile | R mutant-only | - | BI |
| E2-T4 | `deleteAssistant(literal, confirm)` → `builtin`, confirm not called, record kept; a non-built-in named 'Iris' deletable | R, demonstrable | confirm called, record deleted | literal-id record; `src/ts/process/utility/tests/assistantDelete.svelte.test.ts` |
| E2-T4b | Manager Delete on the built-in shows `deleteBuiltin` | R mutant-only | - | Manager test |
| E2-T5 | duplicate of the seeded built-in: new id, no `readsAppData` | C: pins existing behaviour; new-export producer, so no base run; evidence is the "copy `readsAppData`" mutant | - | `seedBuiltinIris`; `src/ts/process/utility/assistants/tests/assistantStore.svelte.test.ts` |
| E2-T5b | MC-15240: duplicate of a built-in with no own persona → copy `persona === irisPersonaBlock('iris')`; with own 'own' → 'own'; a non-built-in without persona → no `persona` key | R, demonstrable (first assertion) | copy has no `persona`; first assertion fails | base run: literal-id record shaped as `seedBuiltinIris` writes it (`{v:1,id,presetId:BUILTIN_IRIS_PRESET_ID,name:'Iris',readsAppData:true}`), stated substitution; after the fix also from `seedBuiltinIris`; `src/ts/process/utility/assistants/tests/assistantStore.svelte.test.ts` |
| E2-T6 | `.bin` export warning lists 'Iris' among assistants and presets | C: pins existing behaviour; new-export producer, so no base run; evidence is the "built-in filtered" mutant | - | `reconcileBuiltinIris('toggle')`; extend `binExportAssistants.svelte.test.ts` |
| E2-T6b | `.bin` import keeps the built-in record and preset | C: pins existing behaviour; new-export producer, so no base run; the existing equivalent is `binImportAssistants.svelte.test.ts`'s page-keep rows | - | same producer; extend `binImportAssistants.svelte.test.ts` |
| E2-T7 | full `.rtb` of a pre-E2a db (Iris on, no record) by the real writer, restored; `builtinIrisAtBoot()` seeds preset then record, reads off | R mutant-only | - | lead `rtb/rtbPersonaRoundTrip.test.ts`, `rtbRestoreFixtures.ts` (unverified); new `rtb/rtbBuiltinIrisRestore.test.ts` |
| E2-T8 | boot seed: `queueNotice` and `markBootWrite` once; toggle seed: neither; second boot: neither; repair: `markBootWrite` only | R mutant-only | - | spies; BI |
| E2-T8b | `loadData` calls `builtinIrisAtBoot` once before `loadedStore`, on the install and `checkNewFormat` paths; a throw does not break boot | R mutant-only | - | `bootstrap.builtinIris.test.ts` |
| E2-T9 | built-in on another preset with a persona: `sendPersonaOf` → `irisPersonaBlock('iris')`, also with `assistantPersona: 'plain'` (MC-15241); own persona → own | R, demonstrable (first two) | returns the other preset's persona | literal-id record, two presets; extend `src/ts/process/utility/assistants/tests/assistantPersona.svelte.test.ts` |
| E2-T10 | preset deleted while the built-in points elsewhere: not re-created; while it points at it: re-created once | R mutant-only | - | BI |
| E2-T11 | seed leaves the default id, Quick Chat default and other ids' lookups unchanged | C: pins existing behaviour; new-export producer, so no base run; evidence is the "seed sets the default" mutant | - | BI |
| E2-T12 | no seed when `utilityAvailable()` is false (web, Node, read-only) or `restoreInProgress()` | R mutant-only | - | transport mock, `beginRestoreRun()`; BI |
| E2-T13 | Iris slot `pluginmodel:::x` with a registered provider: preset copies it, `utilityRefusal` null, `canStartHybrid` true, send reaches the provider with no tools | C | runnable after H-P3 | real `addProvider` as `pluginProviderRuns.svelte.test.ts`; new `builtinIrisPlugin.svelte.test.ts` |
| E2-T14 | two boots at 100 entries: nothing written, toast each; after one delete a third boot seeds 1 record, 1 preset | R mutant-only | - | 100 records from `createAssistant`; BI |
| E2-T15 | unreadable preset `{id:BUILTIN_IRIS_PRESET_ID, name:5}` blocks a second push | R mutant-only | - | BI |
| E2-T16 | seeded (reads on); toggle off via the row: reads false, everything else unchanged (incl. a bound conversation, a second assistant with reads on); toggle on: still false, no second record or preset | R mutant-only | - | real row; `newConversationRecord`; AS |
| E2-T17 | Iris off at boot: nothing seeded, no notice | R mutant-only | - | BI |
| E2-T18 | preset `model` = otherAx slot when set, else `subModel`; `validateTaskPreset` `[]`; no `persona` | R mutant-only | - | BI |
| E2-T19 | `taskPresets` not an array: refused `presets-unreadable`, nothing written | R mutant-only | - | BI |
| E2-T20 | Manager: badge only on the built-in; built-in help; Reset only with own persona; Reset after confirm removes it | R mutant-only | - | jsdom, `mount` as `ManagerAssistantImages.svelte.test.ts` |
| E2-T21 | `irisPersonaBlock('iris')` sha golden still `05317dad…` | C | passes before and after | existing `irisPersona.test.ts` |
| E2-T22 | MC-15242: page holds `irisEnabled: true`, the built-in (literal id, `name:'Iris'`, bundled `presetId`, `persona:'own'`, reads true) as default, a second assistant with reads true, a conversation bound to the built-in; a `.bin` loaded through the real `LoadLocalBackup`, both arms. Stored: `irisEnabled` absent; built-in reads `false`, every other key equal; second assistant true; default id, presets and conversation unchanged; one reload | R, demonstrable, both arms | built-in reads stay `true` (verbatim carry); `toBe(false)` fails in both arms | extend `src/ts/drive/tests/binImportAssistants.svelte.test.ts` inside its `whole`/`stream` loop; page state via `pageHolds`; file via `binWith(page, {})`, a block-format save of a db without `irisEnabled`, as the fork export and upstream produce it (MC-329). The file's arm-agreement test covers the rows |
| E2-T22b | MC-15242 library level via `prepareImport`, in node (revision 3, S1): (a) tree `irisEnabled: true` keeps reads; (b) `irisEnabled: 'yes'` turns them off; (c) unreadable built-in (no `v`, reads true) kept verbatim; (d) readable built-in plus a second same-id entry: only the first changes; (e) non-array container verbatim; (f) no carry: key absent | R, demonstrable for (b), (d); C for (a), (c), (e), (f), passing before and after | (b), (d): reads stay `true` | extend `src/ts/storage/tests/store2/importTree.test.ts` (`@vitest-environment node`, its existing mock set, no `stores.svelte` mock). Helper as `binImportAssistants.svelte.test.ts`'s `buildConfig`: `prepareImport({ source: { tree }, reader: readerOver(new Map()), lists: fakeLists, env: seededEnv(5), ...request })`, then `buildImport(...).build({ mint: createKeyMint(seededEnv(6), null).mint, ... })`, then the config unit's field table via `readUnit(..., UNIT_TYPE.configRoot)`. All of these except `prepareImport` are already imported by the file. Tree: `dbWithCharacters` (`codecFixtures`) plus the `irisEnabled` value under test; carry: `utilityAssistants` with the literal id |
| E2-T23 | ordinary-boot guard: store2 tree with `irisEnabled` absent and the built-in reads true boots through `loadData`; reads stay true, no seed, no notice, no `markBootWrite` from the step | C | passes before and after; kills the "rule at every boot" mutants | `bootstrap.builtinIris.test.ts`, the T8b harness |
| E2-T24 | revision 3, S1: node loadability. Run on the changed tree the 16 node-environment files that name the import modules (query below); all pass, none mocks `stores.svelte` | C | passes before and after; kills the "reader reaches `stores.svelte`" mutants (a pre-fix red is impossible: the base does not have the defect) | `node node_modules/vitest/vitest.mjs run <the 16 paths>` from the worktree; list below |

T24's file list. Query: in the worktree `src`, `*.test.ts` files matching `legacy/importTree|/importTree'|importStream'|legacy/importStream` (46 raw), then those containing `@vitest-environment node`: 16 found, 16 listed, COMPLETE for this query (a file naming the modules by another spelling would be missed; the coder reruns the query on the changed tree and reports its count). None of the 16 contains `stores.svelte`.
- `src/ts/drive/tests/storeImportStream.svelte.test.ts`
- under `src/ts/storage/tests/store2/`: `baseContentIndex`, `bootDispatch`, `bootImport`, `charMetaCarry`, `chatDraftsImportToken`, `gcImportDedup`, `importStreamSeams`, `importTree`, `importTreeOnPhase`, `moduleBucketsCommit`, `modulePresetsBinCarry`, `personaModuleSetsBinCarry`, `pluginEntriesBinCarry`, `recoveryController`, `skillLibraryKind` (each `.test.ts`).

## Mutants to kill
Each mutant breaks one rule; the named test must fail.
- **Seed and preset.**
  - Drop `carriesId` → T2.
  - Revision 3 (E1): reconcile step 5 checks only readable entries for the id → T2 (preset count 0 fails through both reconcile sources).
  - Boot seed with reads on → T3.
  - Toggle seed with reads off → T1.
  - Record before the preset, or no preset → T7, T14.
  - Preset pushed before the admission check → T14.
  - Only readable presets checked for the id → T15.
  - Preset re-created every boot → T10.
  - Never repair → T10.
  - `subModel` ahead of otherAx → T18.
  - Preset given a persona → T18.
  - Non-array `taskPresets` replaced → T19.
  - Seed sets the default → T11.
- **Boot.**
  - Reconcile skipped → T8b.
  - Only one branch → T8b.
  - No `markBootWrite` on seed → T8.
  - Notice on toggle seed or on repair → T8.
- **Gates.**
  - No `utilityAvailable` gate → T12.
  - No restore gate → T12.
  - `irisEnabled` ignored → T17.
- **Guards.**
  - Keyed on the name → T4.
  - After the confirm → T4.
  - `builtin` mapped to no text → T4b.
- **Duplicate (MC-15240).**
  - Never fill the persona → T5b.
  - Fill it for every assistant → T5b.
  - Overwrite the built-in's own persona → T5b.
  - Copy `readsAppData` → T5.
- **Persona (MC-15241).**
  - Preset first → T9.
  - Own persona ignored → T9.
  - Fallback follows the voice setting → T9 (`'plain'`).
  - Reset shown for every assistant → T20.
- **`.bin` export.** Built-in filtered from the names → T6.
- **Toggle.**
  - Toggle off writes only the flag → T16.
  - Toggle off turns reads off on every assistant → T16.
  - Toggle-on reconcile writes reads on → T16, T3.
- **`.bin` import (MC-15242).**
  - Rule skipped → T22 (both arms), T22b (b, d).
  - Rule placed in `prepareImport` after the overlay call instead of inside the overlay → T22 stream arm.
  - Rule ignores the tree's `irisEnabled` → T22b (a).
  - `=== false` instead of `!== true` → T22, T22b (b).
  - Rewrites unreadable or every same-id entry → T22b (c, d).
  - Turns off every assistant's reads → T22.
  - Rebuilds the entry from named fields → T22 (`persona` lost).
  - Rule applied at every boot (in the `off` branch or in `loadData`) → T23.
- **Node loadability (revision 3, S1).**
  - `builtinIrisImport.ts` imports `readAssistants` from `assistantModel` instead of the leaf → T24 (`importTree.test.ts` fails at load with `localStorage is not defined`), and with it T22b.
  - The leaf `assistantRead.ts` imports `DBState` from `stores.svelte` → T24, T22b.
  - The leaf's readability rule diverges (for example `seen` dropped in the move) → existing `assistantModel.test.ts` `readAssistants` suite, T22b (d).

## Risks and trade-offs
- **Boot write before `saveDb`.** It relies on the `markBootWrite` contract shared with module presets. opus-reviewer checks it (durability).
- **Import commit content.** Persisted write. Failure scenarios: the streamed dry pass and the commit disagree, or an unreadable record is rewritten. Both passes call one overlay, T22 runs both arms, and the arm-agreement test compares them. opus-reviewer checks it.
- **The numbered-backup load shares the overlay.** Ruled by Gate 1 r1: keep the rule there. A restored tree with Iris off turns the reads off; one with Iris on keeps them. No request-flag plumbing.
- **Reader move (revision 3).** A pure code move with re-exports; the risk is a drifted copy. The readability rule exists only in the leaf, and the existing `readAssistants` suite plus T22b (d) guard it. The happy-dom suite never showed the node failure, so T24 is in the coder's targeted run.
- **Asynchronous toggle** (dynamic import). The reconcile re-reads the live flag, and tests await.
- **Toasts every boot** while a seed keeps failing (MC-14715).
- **Restore in progress.** A toggle during a restore seeds nothing; the reload boot seeds with reads off. Known limitation.
- **Corrupt preset entries.** A `null` entry makes `presetExists` throw; the boot try/catch contains it (MC-011).
- **Two windows** seeding at once: store2 peer handling applies; a duplicate id stays unreadable and is never dropped. Low risk.
- **Duplicate persona is a snapshot** (MC-15240). A later build's changed Iris text does not reach existing copies. This is intended: a copy is the user's own.
- **Delete restriction** (gates.md "Before Gate 1"):
  - Scope: the built-in id only. Authority: MC-13896 Q14, MC-14710, MC-14715.
  - Asset: the identity its conversations, E7 history and the E2b default bind to.
  - Failure prevented: a re-seed after a delete would re-bind conversations and bring a deleted assistant back on every boot.
  - Workflow affected: a user can only turn Iris off.
  - Alternative rejected: delete plus a "do not re-seed" flag needs a new root key and contradicts Q14.

## Simpler path
- Seeding on the toggle only contradicts MC-14715. Reusing an existing preset contradicts section 6 C5.
- For MC-15242, a post-reload boot rule is simpler to write, but it cannot tell an import from the user's own reads choice. The overlay needs one condition and one pure function.
- S1's cause is where the pure reader lived, not the subsystem's structure (Gate 1 r1 "Simpler path"); the leaf fixes it for every storage-library consumer of the format.
- No rewrite alternative is warranted.

## Amendment checklist (coder hand-back, MC-329)
1. The id literals are used verbatim, and base-runnable rows hardcode them.
2. `BUILTIN_IRIS_PERSONA` is `irisPersonaBlock('iris')` and the golden is unchanged. `sendPersonaOf` and the duplicate rule use the constant, never the voice setting.
3. The re-exports keep the old exports, with no importer edits (including `assistantModel.ts`'s re-exports of the leaf's names).
4. Static import graphs (revision 3, S1), shown by the import lines of each file:
   - `builtinIrisReconcile.ts`: no `utilityConversation.svelte`, `irisSession.svelte` or `request`.
   - `builtinIrisImport.ts`: `assistantRead.ts` and `builtinIris.ts` only; never `assistantModel.ts`.
   - `assistantRead.ts`: `characterMetaRefs.ts` only.
   - `builtinIris.ts`: `iris.ts` only.
   - `importTree.ts`'s one new import is `builtinIrisImport.ts`.
5. The reconcile is synchronous from the list read to the assign, and step 5 uses `carriesId` over all entries.
6. The boot step's location is inside the try/catch. T8b passes on both branches, and the `off` branch writes nothing (T23).
7. `setValue` keeps the `bindKey` reads and the dynamic import, and `inputShellSettingsData.ts` is unchanged.
8. `AssistantRefusal` is unwidened, and the `deleteFromManager` switch is exhaustive.
9. Only existing data-parts are used; `areaParts.ts` and `styles.css` are untouched.
10. Red on 7699308c3 is shown, with command and failing assert, for T1, T4, T5b (first assertion), T9 (built-in assertions), T22 (both arms) and T22b (b, d) in `importTree.test.ts`. Mutant table with results.
11. Producer-built fixtures:
    - T5, T6, T6b and T16 from `seedBuiltinIris`/`reconcileBuiltinIris`.
    - T7 from the real `.rtb` writer.
    - T22 through the real `LoadLocalBackup` with a file without `irisEnabled`.
    - T5b's base run uses the stated literal record.
    - Any other substitution is stated.
12. MC-15242:
    - The rule is in `applyImportOverlay` only, and applies to the numbered-backup load unchanged.
    - `storeImport.ts`, `importStream.ts`, `bootImport.ts` and `storeRestore.ts` are unchanged.
    - When nothing applies, the same reference is returned.
    - The doc comment names the rule.
13. MC-15240: the duplicate rule uses step 7's "no own persona" test, and the doc comment names the rule.
14. `en.ts` keys, the 7 locales by the translator, `localeParity` passing, and the reworded keys listed.
15. `pnpm check` passes, and the targeted runs list their paths.
16. Revision 3: T24's node run on the changed tree, with the command, the rerun query's count and the pass result of every listed file (at least `importTree.test.ts`, `importTreeOnPhase.test.ts` and `importStreamSeams.test.ts`), and the existing `assistantModel.test.ts` passing.

## Locale keys (en.ts; proposed copy per ui-copy; unchanged from revision 1)
- `utility.manager.assistantBuiltinMark`: "Built-in"
- `utility.manager.assistantPersonaHelpBuiltin`: "Used only in Hybrid. Leave it empty to use Iris's built-in persona. Sent exactly as written: {{user}}, {{char}} and other macros are not replaced."
- `utility.manager.assistantPersonaReset`: "Reset to built-in persona"
- `utility.manager.assistantPersonaResetConfirm`: "Replace this persona with Iris's built-in persona? Your text will be removed."
- `utility.manager.deleteBuiltin`: "Iris is built in and can't be deleted. To hide its button, turn off Iris in Settings."
- `iris.builtinSeedFailed(reason)`: `Couldn't add Iris to your assistants. ${reason}`. The reason is a full sentence; the fragment composition is flagged for the translator.
- `iris.builtinSeedPresetsUnreadable`: "The saved presets have a format this version can't read."
- `iris.builtinSeededNotice`: "Iris is now one of your assistants. Read app data is off for it; you can turn it on in Iris's settings under Assistants."
- Reworded together: `help.irisPrivacy` and `settingsShellInputIrisHint`: "Shows an Iris button in the new chat screen (preview) and adds Iris to your assistants. Iris can read your characters, chats, modules and presets. What it reads is sent to its model: in the Iris button's chat, the OtherAx model (or the Auxiliary Model when OtherAx is empty); in assistant chats, the model of Iris's preset." This is a privacy string and goes to the Opus copy check at Gate 2.
- MC-15242 adds no key: no notice was ruled for it.

## Premises
- INHERITED FROM revision 1, which reopened them on 7699308c3:
  - `carriesId`, `createGate`/`precheckCreateAssistant`, `readAssistants` `seen`.
  - `addPreset`, `validateTaskPreset`, `irisModelId`.
  - `sendPersonaOf`/`canStartHybrid`, `setAssistantPersona` blank removal.
  - The `deleteAssistant` order, `utilityAvailable`, `restoreInProgress`, `queueNotice`.
  - The `acc.irisEnabled` row and `setSettingValue`, the `.bin` export lines, and the boot location (`bootstrap.ts:464-540`).
- INHERITED FROM revision 2 (reopened there; Gate 1 r1 re-verified them):
  - `setAssistantReadsAppData` (`assistantStore.ts:335-346`); `duplicateAssistant` and its only caller.
  - `irisPersonaOf` (`iris/irisPersona.ts:12-14`).
  - `applyImportOverlay` (`importTree.ts:298-412`, :359-367) and its callers; `resolveLegacyRoot` (`resolve.ts:492-499`); the 8 non-test `irisEnabled` matches; the `commitStore2Import` callers; the import harness lines.
- REOPENED for revision 3 (worktree at 7699308c3, `git status --short` shows only `?? Agents/mc/e2a.md`):
  - `assistantModel.ts` imports `DBState` from `stores.svelte` (:29) and `CHAR_META_ASSET_PATH` from `characterMetaRefs` (:30), nothing else. `readAssistants` (:141-167) uses only `isObject`, `nonEmptyString`, `readIcon`, `readStates`, `isAssistantImageKey`, `isAssistantStateName` and their constants (:56-122); none touches `DBState`. The DBState users are `liveAssistants`, `findAssistant`, `defaultAssistant` and `assistantLabel`.
  - `characterMetaRefs.ts` has no import statement (Grep `import`: only comment lines 1 and 4; its header says "A leaf: it imports nothing").
  - `iris.ts` has two imports, both `import type` (:1-2); `irisPersonaBlock` is at :58.
  - S1's failure itself: Gate 1 r1's executed diagnostic (`assistantModel` fails to load under `importTree.test.ts`'s mocks with `localStorage is not defined`; `importTree` and `iris` load). Not re-run here.
  - `importTree.test.ts` is `@vitest-environment node`, mocks `localforage`, `globalApi.svelte`, `appStore`, `database.svelte`, `platform` and `@tauri-apps/plugin-fs` (:11-29), not `stores.svelte`, and already imports `buildImport`, `createKeyMint`, `readUnit`, `UNIT_TYPE`, `dbWithCharacters`, `fakeLists`, `seededEnv` and `readerOver` (:31-55). Its `Rig.request` accepts `Partial<ImportRequest>` extras (:79, :92-101).
  - `prepareImport` takes the carry fields and calls `applyImportOverlay` (`importTree.ts:502-521`). `binImportAssistants.svelte.test.ts:436-452` is the `buildConfig` pattern T22b copies.
  - The vitest default environment is happy-dom (`vitest.config.ts:39`); node is opt-in per file, which is why the happy-dom rows never saw S1.
  - The only `vi.mock` of `assistantModel` (`UtilityScreen.bind.svelte.test.ts:44-52`) spreads `importOriginal`, so the re-exports keep it working. No `spyOn` targets `readAssistants`.
  - T24's 16-file list (query and counts above).
- INHERITED FROM the HP3 handoff: the H-P3 interfaces (the plugin branch of `utilityRefusal` reopened).
- LEAD, not verified: the T7 `.rtb` harness. The coder confirms it or reports a substitute.

## Gate 1 r1 disposition
Verdict `GATE1_r1.md` ([REJECT], round 1). Every finding:
- **S1 (SUBSTANTIVE): ADDRESSED.**
  - New DBState-free leaf `assistantRead.ts` holding the reader (step 1); `assistantModel.ts` re-exports it.
  - `builtinIrisImport.ts` imports the leaf and `builtinIris.ts` only (step 11); module graph named and verified from import lines (Premises).
  - Checklist item 4 names every new file's graph; item 16 requires the node run.
  - T22b moves to the node-environment `importTree.test.ts`, so (b) and (d) run over `prepareImport` under node. New T24 runs the 16 node-environment import files. Three new mutants name the tests that must fail.
- **E1 (EDITORIAL): ADDRESSED.** Step 5 says presence is `carriesId` over all entries, readable or not. T2 runs through `reconcileBuiltinIris('toggle')`, `('boot')` and `seedBuiltinIris`. Mutant "reconcile presence check readable-only → T2" added.
- **E2 (EDITORIAL): ADDRESSED.** T5, T6, T6b and T11 now read "C: pins existing behaviour; new-export producer, so no base run", with the evidence named. The class preamble states the rule.
- **E3 (EDITORIAL): ADDRESSED.** T4, T5, T5b and T9 cite full paths. The premise for `builtinIrisImport.ts` names the modules its imports load, down to the leaves.
- **Open item (numbered-backup load): ruled by Gate 1 r1, recorded.** The rule is kept there (step 11, requirement 9, A10, Risks, checklist 12). Not a maintainer question: it applies MC-15059 through MC-15242 (MC-091). The Open item is closed.
- **Advisory items (non-blocking):** not adopted, so revision 3 stays to the findings. The reworded-key listing is already checklist item 14. The synchronous toggle-off and the E9 note are left for the Orchestrator to carry forward if wanted.

## Finding dispositions
Revision 2's answers to revision 1's maintainer questions stand: Q1 by MC-15240 (step 8 rule, T5b, four mutants); Q2 by MC-15241 (T9 `'plain'` assertion, one mutant); Q3 by MC-15242 (step 11, A10, T22, T22b, T23, eight mutants). Revision 3's findings are in "Gate 1 r1 disposition".

## Open items
- None for the maintainer. No new product decision is proposed.
- Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\PLAN.md`, revised in place) and the scratch list `%TEMP%\e2a-nodefiles.txt` (T24 query output). No repository writes.
