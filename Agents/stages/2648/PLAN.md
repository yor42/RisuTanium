STATUS: PLAN READY

# #2648 Iris v2 UI-2: create and delete cards, trash Undo toast, limit rows. Plan revision 2 (designer)

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\iriui2`, branch `claude/iriui2` at origin/main 3f69536fc (read only). Tier 2. Inputs: `Agents/stages/2648/PLAN.md` (revision 1, with the maintainer answers) and `Agents/stages/2648/gate/g1-r1.md` (Gate 1 round 1, [REJECT]). Rulings: MC-15570 (product ruling: create Undo moves to the trash), MC-15571 (A2 known limitation, no code), MC-15572 (product ruling: create Undo trashes even while open or busy), MC-15573 (scope cut: no R8 busy line; follow-up #2766), MC-15450, MC-15451 (scope cut, now built), MC-13894, MC-14711, MC-14718, MC-14191, MC-14640.

## Summary
- Create Undo (MC-15570, MC-15572): after an applied create, post a trash Undo toast. Undo finds the created `chaId` when it runs and trashes it through `characters.ts:trashCharacterBySlot(slot, () => true)`, so `trashSlotsNow` writes, stops work and deselects. It refuses nothing for an open or busy subject. No permanent delete, no conversation write, no format change.
- E5 R2: a decided lifecycle row and its `[Note]` read the live trash state of the subject ("then restored it" / "then moved it to the trash") without a reload. Deep tracking is checked by a new reactive-`DBState` harness (UI2-T6).
- Delete card: draculared destructive frame, "Move to trash". Create card: labelled fields that collapse past 400 characters, "Create character". Both are `role="group"` with a labelled title and pass names and proposed text through `escapeForApproval` (fixes the I10 parity defect).
- R3: a stub's delete row shows its title. Stub counts stay leftover L1. R8: deferred (MC-15573, #2766).
- Limit rows: two labels reworded; refusals tied to inputs. I9 unchanged.
- No open product question.

## Requirements and scope
In: (1) visual design of `IrisLifecycleCard.svelte` across its three hosts (`UtilityScreen.svelte`, `SideChatLayer.svelte`, `SideChatNovel.svelte`, the last in a `max-h-40` box); (2) delete toast reuses `libraryUndo.ts:postTrashUndo` unchanged, plus R2; (3) create Undo per MC-15570 and MC-15572; (4) limit-row copy and accessibility; (5) R3 title fold.
Out: R7; R8 busy line (MC-15573, #2766); stub counts; any toast-host change; grant choice (E9); A2 code (MC-15571, PR-body known limitation); "gone" wording (L3).

## Approach and stages (one PR: one coder pass, then the translator)
**Stage 1: engine**
1. New pure leaf `src/ts/iris/irisLifecycleState.ts`: `lifecycleSubjectState(item: DecidedIrisItem, characters: readonly ({chaId?: string, trashTime?: number} | null | undefined)[]): 'listed'|'trashed'|'gone'|null`.
   - Null unless `item.tool` is `IRIS_CREATE_TOOL` or `IRIS_DELETE_TOOL` (keyed on the two names, not on `IRIS_LIFECYCLE_TOOLS`, which E6 #2645 may widen) and `item.outcome === 'applied'`.
   - Subject: `parts.created` (create), `target.id` (delete). Slots are read with `slot?.chaId` (null slots tolerated).
   - `listed`: some slot with that chaId has no `trashTime`; `trashed`: slots exist, all trashed; `gone`: none.
   - Imports from `irisCards.ts`: the two tool constants as values, plus types. Nothing else.
2. `irisCardNote.ts:lifecycleOutcomeText`, `applied` case only: delete + `listed` → `noteDeleteRestored{name}`; create + `trashed` → `noteCreateTrashed{name}`; other states keep today's text. `irisCardNoteLine` follows. Stored item unchanged (I5).
3. `libraryUndo.ts` gains `createdUndoAction(chaId): UndoAction` and `postCreatedUndo(chaId)`, closing over the chaId string only.
   - `id: 'iris-create:' + chaId` (non-blank, as `toastHost.svelte.ts:postUndo` requires; distinct from `library-trash:`).
   - `run()`: first slot in `DBState.db.characters` with that chaId and no `trashTime`; none → `{ok:false, text: iris.createUndoGone}`, no write. Else `trashCharacterBySlot(slot, () => true)` with no `report` (no second toast): `'trashed'` → `{ok:true, text: iris.createUndone}`; `'not-trashable'` → `{ok:false, text: iris.createUndoFailed}`.
   - MC-15572: `run()` makes **no** check of selection (`selectedCharID`, `selIdState`) or work (`hasWorkIn`, `isBusyIn`). `trashSlotsNow` does `stopWorkIn({chaId})` and `selectedCharID.set(-1)` (`characters.ts:trashSlotsNow`). Do not mirror the delete Apply's `!holder.selected` refusal (`irisCardApply.ts:applyLifecycle`). Pinned by UI2-T3g/h, M20, M21.
   - `failedText: iris.createUndoFailed`. Toast `{text: iris.createUndoToast, actionLabel: uiCommon.undo}`.
4. `irisCardApply.ts`: `LifecycleOps` gains `postCreatedUndo`; `loadLifecycleOps` maps it from the dynamically loaded `libraryUndo` (I7). In the create branch, once `created !== null`, call `ops.postCreatedUndo(created)` in its own try/catch (`console.error`). Order: outcome write, library push, toast. Nothing posted when `createCharacterFrom` returned null. The two `LifecycleOps` fakes add the member (`irisLifecycleApply.svelte.test.ts` `realOps`, `hybridAppDataRun.svelte.test.ts`).

**Stage 2: UI**
5. `IrisLifecycleCard.svelte` (theme tokens only, no new `data-part`):
   - Frame (`role="group" aria-labelledby` via `$props.id()`), header icon tile, delete facts block with `id=restoreId`, and both primary buttons (labels `iris.hybridCardDeleteApply` with `aria-describedby={restoreId}`, `iris.hybridCardCreateApply`; `data-part="utility-iris-card-apply"`, `min-h-11`, `aria-busy` kept; Discard unchanged): exactly as revision 1 step 5.
   - Names `escapeForApproval({singleLine:true})`, description and greeting `{singleLine:false}`; Svelte text interpolation only (I10).
   - Create field labels: `language.description` and `language.firstMessage` directly. These are the strings `irisFieldLabel('desc', undefined)` and `('firstMessageFix', undefined)` return (`fieldRegistry.ts` FIELD_PRESENTATION `labelKey`, no qualifier), without importing `irisProposal.ts` and its Studio graph into the side-chat and Utility chunks (E6). Text over `IRIS_CARD_COLLAPSE_OVER` (400) is cut with "…" with a Show more / Show less toggle (`othersUi.showMore`/`showLess`, `aria-expanded`, `aria-controls`). Lore count line stays.
6. `IrisTurnCards.svelte`:
   - (a) In the first `$effect`, before `Promise.all`, for each `decided` shape call `lifecycleSubjectState(shape.item, DBState.db.characters ?? [])` synchronously (`void` pattern, as `version`). The effect then depends on each slot's `chaId`/`trashTime` and the list. `lifecycleSubjectState` is imported statically (pure leaf).
   - (b) R3 title fold: the `pending` Row gains `tool: string` (from `shape.item.tool`); `not-resident` carries neither tool nor name. When `row.tool === IRIS_DELETE_TOOL` and `row.read.kind === 'not-resident'`, show `fillLang(hybridCardDeleteTitle, {name})` above the not-resident line. `name` is the stub slot's `name`, read from `DBState.db.characters` by `row.chaId` (`slot?.chaId`) and escaped `{singleLine:true}`. Open and Discard unchanged.
7. `IrisLimitsSetting.svelte`: refusal span ids; inputs get `aria-describedby` (only while refused) and `aria-invalid`; `w-40` → `w-24 tabular-nums`. Labels, ids, testids, setters, I9 unchanged.

**Stage 3: locales.** Translator writes 7 non-English locales for 8 new keys and 2 rewordings (I8, MC-058).

## Expected files
- Edited: `src/lib/Utility/IrisLifecycleCard.svelte`, `src/lib/Utility/IrisTurnCards.svelte`, `src/lib/Setting/Pages/IrisLimitsSetting.svelte`, `src/ts/iris/irisCardApply.ts`, `src/ts/libraryUndo.ts`, `src/ts/process/utility/conversations/irisCardNote.ts`, `src/lang/*` (8).
- New: `src/ts/iris/irisLifecycleState.ts`.
- Tests: extend `src/ts/iris/tests/irisLifecycleApply.svelte.test.ts`, `src/lib/Utility/IrisTurnCards.svelte.test.ts`, `src/lib/Setting/Pages/IrisLimitsSetting.svelte.test.ts`; edit the `LifecycleOps` literal in `src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts`; new `src/ts/libraryUndo.created.svelte.test.ts` (mock set of `libraryUndo.trash.svelte.test.ts`: `$state` DBState, `selectedCharID: writable(-1)`, real `chatOrigin`), new `src/ts/iris/tests/irisLifecycleState.test.ts`, new `src/lib/Utility/IrisTurnCards.liveState.svelte.test.ts` (S2 harness).
- Unchanged by design: `characters.ts`, `chatOrigin.ts`, `toastHost.svelte.ts`, `ToastHost.svelte`, `irisCards.ts`, `irisCardLive.ts`, `irisProposal.ts`, `conversationStore.ts`, `UtilityScreen.svelte`, `SideChat*`, `areaParts.ts`, `styles.css`, every I9 site.
- Parallel E6 (#2645): probable additive overlap in `irisCardApply.ts`, `irisCardNote.ts` (`applied` case), `IrisTurnCards.svelte` (effect, Row type, one branch), `src/lang/*`. The later PR rebases.

## Invariants and compatibility
- **Changed contract:** the library trash path gets a new caller, the create Undo, which calls `trashCharacterBySlot` → `trashSlotsNow` (writes `trashTime`, `trashOrigins`, `characterOrder`, save marks, `logChanges('trash')`, stop of work, deselect). The contract itself is unchanged. Create Undo is one synchronous stretch, no conversation write. Create Apply order unchanged (outcome, library), toast after both. Gate 2 route: opus-reviewer.
- MC-15572: no selection or work refusal in the create Undo.
- I1: the only new write runs from a person's Undo tap. I2, I3: no tool change. I4, MC-14640: no refusal added.
- I5, MC-350: no persisted member or format change; live state is display only.
- I6: trash marks come from `trashSlotsNow`. I7: `libraryUndo` and `characters` load only dynamically from `irisCardApply` (`irisCardApplyLoad.test.ts`, `irisLifecycleNodeLoad.test.ts`). `irisProposal.ts` is not imported by the card (E6).
- I8: 8 new keys, 2 rewordings, all 8 locale files. I9 unchanged. I10: `escapeForApproval` and Svelte text, never `{@html}`.
- MC-175: created or trashed characters keep upstream's shape.
- Theme packs (MC-3638): no new `data-part`, guard or protected part.

## Acceptance scenarios
- **A1:** Apply a create card: one toast "Created a new character" with Undo, above the side-chat layer and novel view (`ToastHost` outside the inert chain, `App.svelte`). Undo trashes the new character (restorable, origin recorded, marked for save); the toast says "Moved the new character to the trash"; the decided row reads "Created X, then moved it to the trash" without a reload.
- **A2:** Undo after the character was trashed or permanently deleted: `createUndoGone`, nothing written; a second run, the same.
- **A3:** Undo after an edit, or after the slot was replaced with the same chaId, trashes the live slot (importUndo precedent, MC-2571).
- **A4:** No toast when the outcome write is refused or the character push threw (R1).
- **A5:** Undo of a delete restores the character; the row and `[Note]` read "Moved X to the trash, then restored it" without a reload.
- **A6:** Cards render bidi and invisible code points as `\uXXXX`; `<img onerror>` stays text.
- **A7:** Delete card visibly destructive, "Move to trash"; create card labels fields and collapses long text; both are named groups.
- **A8:** A stub's delete row names the trash suggestion.
- **A9:** A limit refusal is announced and tied to its input; values, ceilings, I9 unchanged.
- **A10 (MC-15572):** Undo while the created character is open, or while a reply is being written into it: the work is stopped, the character is deselected and moved to the trash, with no prompt; the toast reports success.

Failure scenarios:
- F1 double tap: the host's `pending` guard, then `gone` on a second run.
- F2 reload: toast is in memory only; the trash list is the path.
- F3 second page: Undo acts on this page's list only. A peer page's write is not merged; this page parks or asks for a reload as for any library write (`globalApi.svelte.ts:saveDbStore2` sets `peerHeard`; `saveLoop.ts:settlePark`).
- F4 already in the trash: `gone`.
- F5 open or busy: A10 (MC-15572).
- F6 group member: trashed like the library's manual trash; groups untouched.
- F7 twin chaId: `not-trashable` → `createUndoFailed`, nothing written.
- F8 toast post throws: caught; card stays `applied` with no Undo.
- F9 an Iris run is live: Undo is library-only and allowed; the next `[Note]` reads the live state.
- F10 restore in progress: no guard (parity with `trashUndoAction`); a stale chaId reads `gone`.

## Required tests
"DESIGNED" = DESIGNED, NOT DEMONSTRATED: the coder runs the row on 3f69536fc and records the failing assertion. "mutant-only" = export or key absent on base, so the named mutant is the red evidence (an import failure on base does not count).

| id | scenario | class | pre-fix base and expected failure | fixture / file | mutants |
|---|---|---|---|---|---|
| UI2-T1 | A1: create Apply posts exactly one `postUndoToast` (`text=createUndoToast`, `actionLabel=uiCommon.undo`, `action.id === 'iris-create:'+chaId`). `run()` sets `trashTime`, keeps the slot, records the origin, marks it for save, logs `trash`, removes it from `characterOrder`, posts no second toast. `restoreCharacterFromTrash` brings it back. | R | DESIGNED: base calls `postUndoToast` 0 times; `toHaveBeenCalledTimes(1)` fails | `irisLifecycleApply.svelte.test.ts` (real `characters.ts`, toast double) | M1, M3, M15 |
| UI2-T2 | A4: no toast for a read-only record (E5-T18a) or a null `createCharacterFrom`; double tap (T18c/d) gives one character and one toast; a throwing `postCreatedUndo` still decides `applied` | C (a) / R (throw row) | (a) passes on base, red under M2. Throw row mutant-only via `deps.lifecycle.load` | same | M2, M8b |
| UI2-T3 | `createdUndoAction`: (a) already trashed: `trashTime` unchanged, gone text; (b) no slot: gone; (c) slot swapped, same chaId: live one trashed; (d) edited name: trashed; (e) twin: nothing trashed, failed text; (f) second run: gone | R | mutant-only | new `src/ts/libraryUndo.created.svelte.test.ts` | M4, M5, M6, M7 |
| UI2-T3g | A10: `selectedCharID.set(i)` on the created slot's index, then `run()`: `{ok:true, text: createUndone}`, `trashTime` set, `get(selectedCharID) === -1` | R | mutant-only (export absent); M20 turns it red | same file (`selectedCharID: writable(-1)`, as `libraryUndo.trash.svelte.test.ts` sets and reads it) | M20 |
| UI2-T3h | A10: `registerWork({chaId}, stop)` from the real `chatOrigin` (as `chatOrigin.registry.svelte.test.ts` does), then `run()`: `stop` called once, `trashTime` set, `{ok:true}` | R | mutant-only; M21 turns it red | same file (real `chatOrigin`; registry reset between rows, as the registry test does) | M21 |
| UI2-T4 | `lifecycleSubjectState`: listed, trashed, gone, twin with one untrashed slot (listed), non-applied (null), field card (null), a `null` slot in the list (no throw) | R | mutant-only | new `src/ts/iris/tests/irisLifecycleState.test.ts` (items built with `irisCards.ts:decidedItem`, the real producer) | M9, M22 |
| UI2-T5 | A1/A5 `[Note]`: after an applied create whose character is trashed by `trashCharacterBySlot(slot, () => true)`, `irisCardNoteLine` is not `[Note] Created X` and names X; after an applied delete and a restore, not `Moved X to the trash` | R | DESIGNED: base returns the unchanged text; `not.toBe` fails | `irisLifecycleApply.svelte.test.ts` (E5-T11 request capture) | M9, M10 |
| UI2-T6 | A1/A5 row, **reactive `DBState`**: mount a turn holding a decided `applied` create (subject N1, listed) and a decided `applied` delete (subject R1, trashed); assert the base texts render first (positive control: the fixture reaches the decided rows under the `$state` mock). Then, with no `refreshKey`, `version` or `selIdState` change, write `DBState.db.characters[N1].trashTime = 1` and `delete DBState.db.characters[R1].trashTime` through the proxy; settle. Assert each text is `not.toBe` its base text and contains the name | R | DESIGNED: on base the effect does not re-run and `lifecycleOutcomeText` has no state, so both texts stay and `not.toBe` fails. M11 keeps the note logic but drops the effect read, so it fails the same way: this isolates the deep-tracking premise | new `src/lib/Utility/IrisTurnCards.liveState.svelte.test.ts`: the mock set of `IrisTurnCards.svelte.test.ts` with `DBState: $state({ db: { characters: [], modules: [] } })` built inside the `vi.mock` factory (as `irisLifecycleApply.svelte.test.ts` does). Decided items via `irisCards.ts:decidedItem(pending, 'applied', at, {created})`, turn via `conversationFixtures` and codec `roundTrip` (MC-329) | M11 |
| UI2-T7 | A6: create card with U+202E in name and description shows literal `\u202E`; delete title for a name with U+200B escaped; `<img onerror>` makes no element (E5-T17 kept) | R / C | DESIGNED for bidi: base renders raw U+202E. Markup row passes on base (C) | jsdom `IrisTurnCards.svelte.test.ts` | M12, M14 |
| UI2-T8 | A7: delete Apply text `hybridCardDeleteApply` with `aria-describedby` = restore id; create Apply `hybridCardCreateApply`; each card `role=group` whose `aria-labelledby` resolves to the title; field labels equal `irisFieldLabel('desc', undefined)` and `('firstMessageFix', undefined)` (test-only import); Show more toggles `aria-expanded` and reveals the full escaped text | R | mutant-only (keys absent) | same | M13, M16 |
| UI2-T9 | A8: stub delete row shows `fillLang(hybridCardDeleteTitle,{name})` with the stub's escaped name, plus the not-resident line, Open, Discard, no counts; a stub field-card row shows no delete title | R | DESIGNED: base shows only the not-resident line | same (`coldStubFixture.ts`, as the existing stub delete row) | M17 |
| UI2-T10 | A9: a refused input has `aria-invalid="true"` and `aria-describedby` = its refusal span id, for all four rows; cleared after a valid value | R | DESIGNED: base input has no `aria-describedby` | jsdom `IrisLimitsSetting.svelte.test.ts` | M18 |
| G1 | Existing E5 rows unedited except the `LifecycleOps` literal: T1, T4, T12, T15, T17, T18, T20; `IrisLimitsSetting` T12; every existing row of `IrisTurnCards.svelte.test.ts` (its plain `DBState` mock is unchanged) | C | pass before and after | existing | - |
| G2 | `libraryUndo.trash/order/dirtyTracking`, `characters.trashUndo`, `characters.metaLog`, `chatOrigin.registry` | C | pass before and after | existing | - |
| G3 | I7 load guards `irisCardApplyLoad.test.ts`, `irisLifecycleNodeLoad.test.ts`; `utilityEagerGraph.test.ts` | C | pass before and after | existing | M19 |
| L | `localeParity`; `src/lang` run | C | passes after the translator | existing | - |
| TP | themePack targeted run (stateAttributes, overlayVocabulary, escape census, as E5) | C | passes before and after | existing | - |

UI2-T6 setup rule: if the positive control fails (the fixture does not reach the decided rows under the `$state` mock), that is a setup failure, not the base red. The coder stops and reports to the orchestrator and does not loosen the row (no `refreshKey` or `version` bump).

Pre-report run: every row file above; `SideChatLayer.svelte.test.ts`, `SideChatNovel.svelte.test.ts`, `App.sideChat.svelte.test.ts`, `UtilityScreen.deleteOpen.svelte.test.ts`; `irisCardApply.svelte.test.ts`, `hybridAppDataRun.svelte.test.ts`; the `GridCatalog.*` 5, `CharConfig.removeCharacter`, `folderMenu`, `SidebarRail.folderActions` (importers of `libraryUndo`); `StudioSwitchToggle.svelte.test.ts`, `irisSettingsRows.test.ts`; `pnpm check`.

## Mutants to kill
- M1: no `postCreatedUndo` call (T1).
- M2: post before or regardless of `createCharacterFrom`'s result (T2).
- M3: Undo splices the slot instead of trashing (T1).
- M4: Undo captures the slot reference at post time (T3c).
- M5: Undo ignores `trashTime` (T3a).
- M6: `ok:true` when nothing was trashed (T3e).
- M7: trash through `trashImportedCharacters` or every matching slot (T3e twin).
- M8b: toast post not caught (T2 throw row).
- M9: `lifecycleSubjectState` reads `listed` for an all-trashed subject (T4, T5).
- M10: note keeps the old text when restored (T5).
- M11: drop the synchronous `lifecycleSubjectState` read in the effect (T6, reactive harness).
- M12: drop `escapeForApproval` on a name or proposed text (T7).
- M13: Apply label back to `proposalApply` (T8).
- M14: `{@html}` for the description (T7, E5-T17).
- M15: pass a `report` that posts `postTrashUndo` from the created Undo (T1: second toast).
- M16: drop `aria-labelledby` (T8).
- M17: stub row without the title, or the title on every stub row regardless of `tool` (T9).
- M18: drop `aria-describedby` (T10).
- M19: static `import` of `libraryUndo` in `irisCardApply.ts` (G3).
- M20 (MC-15572): in `run()`, return `{ok:false, text: createUndoFailed}` when the slot is selected (`get(selectedCharID)` or `selIdState.selId` points at it) (T3g).
- M21 (MC-15572): in `run()`, refuse when `hasWorkIn({chaId})` (T3h).
- M22: `slot.chaId` without optional chaining in `lifecycleSubjectState` (T4 null-slot row).

## Device rows owed (Note 9, synthetic data, playground rules; device-runner subagent)
D1-D5 and their fixture: unchanged from revision 1 (`Agents/stages/2648/PLAN.md`, "Device rows owed").
- D6 (A10, MC-15572): Apply a create, open Test Nova within the 6 s window, tap Undo: Test Nova deselected and in the trash, success toast. Record what the side-chat layer shows (observation).

## Risks and trade-offs
- Live decided text changes the `[Note]` after any trash or restore, Undo or manual (intended, state-based).
- E5 R1 crash state (E3): a delete decided `applied` whose character was never trashed (throw in `trashSlotsNow` after the commit, or a slot carried in a save pass) now reads "Moved X to the trash, then restored it". Base's "Moved X to the trash" was also false; not a regression. Folded into leftover L3.
- The effect also re-runs on library writes while a decided lifecycle row is mounted; one scan of `characters` per re-run.
- The novel view's 160 px box needs a scroll for Apply on a long create card; the collapse limits it.
- Undo window 6 s (`undoMs`), as delete.
- No restore-in-progress guard (F10).
- Theme packs (advisory, MC-3638): `utility-iris-card-apply` becomes a draculared outline on the delete card; a pack styling that part may override it. No guard.
- The collapse cuts escaped text by UTF-16 units, as `IrisProposalCard.svelte` does (existing parity).

## Round 1 disposition
| finding | disposition | change |
|---|---|---|
| S1 MC-15572 untested | ADDRESSED | A10; F5 → A10; step 3 MC-15572 bullet; UI2-T3g (selected) and T3h (registered work, real `chatOrigin`), class R; M20, M21; D6. Every PQ-A-open line removed (status line, Summary, step 3, F5, Open items). |
| S2 T6 on a plain mock | ADDRESSED | T6 moved to new `IrisTurnCards.liveState.svelte.test.ts` with `$state` DBState in the `vi.mock` factory; positive control before the write; proxy writes with no version or key bump; M11 isolated. The existing file keeps its plain mock, so the existing rows are not disturbed (G1). |
| E1 toast id | ADDRESSED | `id: 'iris-create:' + chaId` (step 3); asserted in T1. |
| E2 state leaf details | ADDRESSED | (a) value import of the two tool constants allowed; (b) keyed on the two names; (c) null slots tolerated, T4 row, M22. |
| E3 R1 crash wording | ADDRESSED | Risks entry; folded into L3. |
| E4 F3 premise | ADDRESSED | F3 restated: no merge; peer write parks or reloads this page. |
| E5 Row field for R3 | ADDRESSED | Step 6(b): `pending` Row gains `tool`; name read by `chaId` from `DBState.db.characters`, escaped single-line; T9 adds the field-card stub row; M17 widened. |
| E6 Studio graph | ADDRESSED | `language.description` / `language.firstMessage` used directly (same strings, `labelKey` with no qualifier); no `irisProposal.ts` import; T8 compares them to `irisFieldLabel(…, undefined)` in the test only. |
| E7 stale PQ-A lines | ADDRESSED | Status `PLAN READY`; Summary and Open items name MC-15572, MC-15573 (#2766). |
| Adv. "Created {name}" toast | NOT ADOPTED, to Gate 2 copy review | The name is model text and would need `escapeForApproval` inside `libraryUndo.ts`, which library screens (`GridCatalog.*`, `folderMenu`, `SidebarRail`) import; that graph cost is unmeasured. |
| Adv. long limit label | Kept, to Gate 2 copy review | D4 checks the wrap at 360 dp. |
| Adv. surrogate split | No change | Existing parity with `IrisProposalCard.svelte`; listed in Risks. |
| Adv. theme-pack note | Recorded | Risks entry; no guard (MC-3638). |

## Premises
- REOPENED this round:
  - `characters.ts:1728-1759` (`trashSlotsNow`: `stopWorkIn({chaId})` per slot, `selectedCharID.set(-1)` when the selected slot is trashed); `:1783-1796` (`trashCharacterBySlot` checks, then `commit`).
  - `chatOrigin.ts:851` (`registerWork(origin, stop)`), `:1072` (`hasWorkIn`), `:1192` (`stopWorkIn`); `chatOrigin.registry.svelte.test.ts:174-189` (stop called once).
  - `libraryUndo.trash.svelte.test.ts:48-52,460-462` (`$state` DBState in the factory; `selectedCharID` writable, set and read back as -1); no `chatOrigin` mock.
  - `IrisTurnCards.svelte.test.ts:16-25` (plain `DBState` mock: S2 confirmed); `irisLifecycleApply.svelte.test.ts:41-45` (`$state` in factory).
  - `IrisTurnCards.svelte:24-27` (Row type, no tool), `:46-83` (effect tracks `version`, `refreshKey`, `selIdState.selId`; `loadStored` reads only conversations; decided text after an `await`).
  - `irisCardLive.ts:25,191,235` (`not-resident` carries nothing), `:14,17` (`irisProposal` type-only import).
  - `irisProposal.ts:8-10,176-179` (Studio imports; `irisFieldLabel` = `fieldLabelText`); `fieldRegistry.ts:452,745` (`desc` → `description`, `firstMessageFix` → `firstMessage`, no qualifier).
  - `irisCards.ts:35-38,242` (tool constants; `decidedItem`); `toastHost.svelte.ts:641-654` (`postUndo` refuses blank `action.id`); `libraryUndo.ts:24` (`library-trash:` id); `coldStubFixture.ts:61` (stubs keep `name`); `writeApproval.ts:91` (`escapeForApproval`).
- INHERITED FROM REVISION 1 (reopened there; see its Premises): `libraryUndo.ts`, `characters.ts:createCharacterFrom`, `irisCardApply.ts`, `irisCardNote.ts`, `IrisLifecycleCard.svelte`, `toastHost.svelte.ts` (`undoMs`, `pending`), `App.svelte`, `SideChatNovel.svelte`, `hiddenCharacters.ts`, `importUndo.ts`, `IrisLimitsSetting.svelte`, `irisCardClip.ts`, `en.ts`, svelte 5.61.1.
- INHERITED FROM E5 PLAN and STAGE_HANDOFF (no sizing packet named): R1 crash states, outcome-first commit, `trashSlotsNow` dirty marks.
- INHERITED FROM g1-r1 (reviewer-traced, not reopened): F3 no-merge (`saveDbStore2`, `settlePark`); the patched proxy `get` trap creates a source for an absent property, so a `trashTime` write or `delete` re-runs a tracking effect. UI2-T6 is the executed check; until it runs, [U].

## Open items
- No open product question. MC-15572 (PQ-A, product ruling) and MC-15573 (R8, scope cut, #2766) are applied above.
- Leftovers, filed as issues by the session: L1 R3 stub counts (`coldChatCount`; stub asset count [U]); L2 R7; L3 "Created Unnamed" or "Moved Unnamed ..." after a permanent delete, and the R1 crash-state wording (E3).
- Copy for Gate 2 copy review: the 8 new English keys and 2 rewordings are unchanged from revision 1 ("Open items"; `iris.hybridCardDeleteApply`, `hybridCardCreateApply`, `noteDeleteRestored`, `noteCreateTrashed`, `createUndoToast`, `createUndone`, `createUndoGone`, `createUndoFailed`; `settingsShellInputIrisDeleteLimit`, `settingsShellInputIrisCreateLimit`).
- MC-15571: the PR body records A2 as a known limitation.
- No new decision proposed. No location survey needed.
- Artifacts: this file only; no scratch written.

## Gate 1 round 2 editorial corrections (orchestrator, binding on the implementation)
- E1: revision 1 is kept verbatim at `Agents/stages/2648/PLAN-r1.md`. Every "as revision 1" reference in this plan means that file: step 5 bullets 1, 2, 4 and 6 (frame, header icon tile, facts block and destructive button classes; not the `irisFieldLabel` label instruction that E6 replaced), "Device rows owed" D1-D5 and their fixture, the 8 new English keys and 2 rewordings in its "Open items", and its Premises.
- E2: M20 splits into M20a (refusal keyed on `get(selectedCharID)`) and M20b (keyed on `selIdState.selId`). UI2-T3g sets both `selectedCharID.set(i)` and `selIdState.selId = i`, mirroring the production sync in `stores.svelte.ts`, and kills both mutants.
- E3: UI2-T3h registers work with `registerWork({ chaId, chatId: 'chat-x' }, stop)` (the `chatOrigin.ts` `Origin` requires `chatId`); it copies the registry test's own reset helper (`open()` handles plus `afterEach`), since no reset is exported.
- E4: E6 #2645 widens `IrisCardTarget` (`{k:'settings'}`, `{k:'persona', id}`). Step 1's `lifecycleSubjectState` narrows `item.target.k === 'character'` before reading `target.id` on a delete; a check keyed only on the tool name is not enough. Expected rebase hunks with E6 (replacing "probable additive overlap"): `irisCardApply.ts` (`HybridCardDeps` right after `LifecycleOps`; UI2-T4 step 4 adds a member there), `IrisTurnCards.svelte` (E6's `live-owned` branch before the not-resident branch R3 edits, and the `{#each}` key), `irisCardNote.ts` (E6's owned branch after `lifecycleOutcomeText`, separate from the `applied` edit).