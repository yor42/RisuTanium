STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2648 Iris v2 UI-2: create and delete cards, trash Undo toast, limit rows. Plan revision 1 (designer)

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\iriui2`, branch `claude/iriui2` at origin/main 3f69536fc (read only). Tier 2. Rulings: MC-15570 (product ruling: create Undo moves to the trash), MC-15571 (A2 is a known limitation, no code), MC-15450, MC-15451 (scope cut, now built), MC-13894, MC-14711, MC-14718, MC-14191, MC-14640.

## Summary
- Create Undo (MC-15570): after an applied create, post a trash Undo toast. Undo looks up the created `chaId` when it runs and trashes it through the existing `characters.ts:trashCharacterBySlot` (so `trashSlotsNow` does the writes), with a `commit` that always returns true. It never deletes permanently, writes no conversation and changes no persisted format.
- E5 R2: a decided lifecycle row (and its `[Note]`) reads the live trash state of its character, so after either Undo it says "then restored it" or "then moved it to the trash". The text updates without a reload.
- Delete card: draculared destructive frame and a "Move to trash" button. Create card: labelled fields that collapse past 400 characters and a "Create character" button. Both get `role="group"` with a labelled title and pass proposed or live text through `escapeForApproval`. Today the lifecycle card skips that call, which is an I10 parity defect: bidi code points are shown raw.
- R3: a stub's delete row now shows its title. The counts stay a leftover. R8: leftover, see Open items.
- Limit rows: two labels reworded so "Trash ..." no longer reads as an imperative; refusals are tied to their inputs (`aria-describedby`, `aria-invalid`). I9 is unchanged.
- One question is open, PQ-A: what Undo does while the created character is open or has a reply running. Only that branch is blocked.

## Requirements and scope
In:
1. Visual design of `IrisLifecycleCard.svelte`. It covers all three hosts, because `IrisTurnCards` is mounted by `UtilityScreen.svelte:771`, `SideChatLayer.svelte:359` and `SideChatNovel.svelte:77`, the last inside a `max-h-40` scroll box at :75.
2. The delete toast reuses `libraryUndo.ts:postTrashUndo` unchanged. It is a shared host pattern, so restyling it is out of scope and would be sensitive to theme packs. The plan also fixes R2.
3. The create Undo, as described in the Summary.
4. Finished copy and accessibility for the limit rows.
5. R3 title fold, plus the R3 counts and R8 dispositions.

Out:
- R7 (silent Apply in a read-only conversation).
- R8 busy warning (see Open items).
- Stub counts.
- Any toast-host change.
- Grant choice (E9).
- A2 code (MC-15571; the PR body lists it as a known limitation).
- A "gone" wording for a permanently deleted subject (leftover L3).

## Approach and stages (one PR: one coder pass, then the translator)
**Stage 1: engine (small hunks)**
1. New pure leaf `src/ts/iris/irisLifecycleState.ts`, with `lifecycleSubjectState(item: DecidedIrisItem, characters: readonly {chaId?, trashTime?}[]): 'listed'|'trashed'|'gone'|null`.
   - It returns null unless the tool is a lifecycle tool and the outcome is `applied`.
   - The subject is `parts.created` for a create and `target.id` for a delete.
   - `listed`: some slot with that chaId has no `trashTime`. `trashed`: slots exist and all are trashed. `gone`: no slot.
   - It imports only types from `irisCards.ts`.
2. `irisCardNote.ts:lifecycleOutcomeText`, `applied` case:
   - delete + `listed`: `noteDeleteRestored{name}`;
   - create + `trashed`: `noteCreateTrashed{name}`;
   - every other state keeps today's text.
   Because `irisCardNoteLine` uses the same text, the model's `[Note]` is also accurate. The stored item is unchanged (irisv2-P2, I5).
3. `libraryUndo.ts` gains `createdUndoAction(chaId): UndoAction` and `postCreatedUndo(chaId)`. The action closes over the chaId string only, like `trashUndoAction`. `run()` works as follows:
   - It takes the first slot in `DBState.db.characters` with that chaId and no `trashTime`. If there is none, it returns `{ok:false, text: iris.createUndoGone}` and writes nothing.
   - Otherwise it calls `trashCharacterBySlot(slot, () => true)` with **no** `report`, so no second Undo toast appears.
   - `'trashed'` returns `{ok:true, text: iris.createUndone}`.
   - `'not-trashable'` (a twin, or a slot that is hidden or a group) returns `{ok:false, text: iris.createUndoFailed}`.
   - `failedText` is `iris.createUndoFailed`. The toast is `{text: iris.createUndoToast, actionLabel: uiCommon.undo}`.
   - The PQ-A branch (open or busy subject) follows the maintainer's answer. With the recommended answer it needs no extra code, because `trashSlotsNow` stops the work and deselects.
4. `irisCardApply.ts`:
   - `LifecycleOps` gains `postCreatedUndo`.
   - `loadLifecycleOps` maps `undo.postCreatedUndo`. `libraryUndo` is already loaded dynamically (I7).
   - In the create branch, once `created !== null`, call `ops.postCreatedUndo(created)` inside its own try/catch (`console.error`). A throw then cannot turn a decided `applied` into `ignored`.
   - Commit order: outcome write, then library push, then toast. Nothing is posted when `createCharacterFrom` returned null.
   - The two test fakes of `LifecycleOps` add the member: `irisLifecycleApply.svelte.test.ts` `realOps` and `hybridAppDataRun.svelte.test.ts`.

**Stage 2: UI**
5. `IrisLifecycleCard.svelte`, using theme tokens only and no new `data-part`:
   - Frame: `role="group" aria-labelledby={titleId}`, with `titleId` from `$props.id()` (Svelte 5.61.1). Delete uses `border-draculared/60`; create uses `border-borderc`; both use `bg-darkbg rounded-xl p-3`.
   - Header: a 32 px icon tile, `aria-hidden`, from `@lucide/svelte`. Delete: `Trash2Icon`, `bg-draculared/15 text-draculared`. Create: `UserPlusIcon`, `bg-selected/20`. The title stays `font-semibold break-words`.
   - Every name and every proposed text goes through `escapeForApproval`: names `{singleLine:true}`, description and greeting `{singleLine:false}`. It is rendered by Svelte text interpolation only (I10).
   - Delete facts sit in one `rounded-md bg-bgcolor px-2 py-1.5` block: the counts line, then the restore line (`id=restoreId`).
   - Create fields: a label (`irisProposal.ts:irisFieldLabel('desc')` and `('firstMessageFix')`, so both card kinds name a field alike) above each text. The greeting keeps today's quote style. Text over `IRIS_CARD_COLLAPSE_OVER` (400) is cut with "…" and gets a Show more / Show less toggle (`othersUi.showMore`/`showLess`, `aria-expanded`, `aria-controls`). The lore count line stays.
   - Delete primary button: `border-draculared bg-draculared/15 text-draculared hover:bg-draculared/25`, label `iris.hybridCardDeleteApply`, `aria-describedby={restoreId}`. Create primary: today's `bg-selected risu-on-selected`, label `iris.hybridCardCreateApply`. Both keep `data-part="utility-iris-card-apply"`, `min-h-11` and `aria-busy={busy}`. Discard is unchanged.
6. `IrisTurnCards.svelte`:
   - (a) In the `$effect`, before `Promise.all`, read `lifecycleSubjectState(shape.item, DBState.db.characters ?? [])` synchronously for each decided lifecycle shape (the same `void` pattern as `version`). The effect then re-runs when the subject's `trashTime` or the list changes. This assumes deep `$state` tracking, which is [U] and checked by UI2-T6.
   - (b) For a pending item with `tool === IRIS_DELETE_TOOL` whose read is `not-resident`, show the title above the existing not-resident line: `fillLang(hybridCardDeleteTitle, {name})`, with the stub's `name` escaped. The Open and Discard buttons stay as they are (R3 title fold).
7. `IrisLimitsSetting.svelte`:
   - Each refusal span gets an id. Its input gets `aria-describedby` (only while refused) and `aria-invalid`.
   - Inputs go from `w-40` to `w-24 tabular-nums`. Labels, ids, testids, setters and I9 are unchanged.

**Stage 3: locales.** The translator writes the 7 non-English locales for the 8 new keys and the 2 rewordings (I8, MC-058).

## Expected files
- Edited:
  - `src/lib/Utility/IrisLifecycleCard.svelte`
  - `src/lib/Utility/IrisTurnCards.svelte`
  - `src/lib/Setting/Pages/IrisLimitsSetting.svelte`
  - `src/ts/iris/irisCardApply.ts`
  - `src/ts/libraryUndo.ts`
  - `src/ts/process/utility/conversations/irisCardNote.ts`
  - `src/lang/*` (8 files)
- New: `src/ts/iris/irisLifecycleState.ts`.
- Tests:
  - extend `src/ts/iris/tests/irisLifecycleApply.svelte.test.ts`, `src/lib/Utility/IrisTurnCards.svelte.test.ts`, `src/lib/Setting/Pages/IrisLimitsSetting.svelte.test.ts`;
  - edit the literal in `src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts`;
  - new `src/ts/libraryUndo.created.svelte.test.ts` (mock set of `libraryUndo.trash.svelte.test.ts`) and `src/ts/iris/tests/irisLifecycleState.test.ts`.
- Unchanged by design:
  - `characters.ts` (no new export);
  - `toastHost.svelte.ts`, `ToastHost.svelte`;
  - `irisCards.ts`, `irisCardLive.ts`, `conversationStore.ts`;
  - `UtilityScreen.svelte`, `SideChat*`, `areaParts.ts`, `styles.css`;
  - every I9 site.
- Parallel E6 (#2645): probable overlap in `irisCardApply.ts` (an interface member, a load line and one call), `irisCardNote.ts` (the `applied` case of `lifecycleOutcomeText`), `IrisTurnCards.svelte` (the effect and one row branch) and `src/lang/*`. Hunks are additive and nothing is restructured. The later PR rebases.

## Invariants and compatibility
- **Changed contract:** the library trash path gets a new caller. A toast Undo calls `trashCharacterBySlot` and therefore `trashSlotsNow`, which writes `trashTime`, `trashOrigins`, `characterOrder`, the save marks, `logChanges('trash')` and the deselect. The contract itself is unchanged.
  - Commit order of the create Undo: one synchronous stretch, with no conversation write.
  - Commit order of the create Apply: unchanged (outcome, then library); the toast comes after both.
  - Gate 2 route: opus-reviewer recommended (lifecycle write trigger).
- I1: the only new write runs from a person's Undo tap. I2 and I3: no tool change. I4 and MC-14640: no refusal is added.
- I5 and MC-350: no persisted member or format change. Decided items are not rewritten, and the live state is display only.
- I6: the trash marks come from `trashSlotsNow`. I7: `libraryUndo` and `characters` still load only dynamically from `irisCardApply` (`irisCardApplyLoad.test.ts`, `irisLifecycleNodeLoad.test.ts`).
- I8: 8 new keys and 2 rewordings, in all 8 locale files.
- I9: limit keys, fields, export and import are unchanged. I10: all text goes through `escapeForApproval` and Svelte text, never `{@html}`.
- MC-175: a created or trashed character keeps upstream's shape (E5-T7 is unaffected).
- Theme packs (MC-3638): no new `data-part`, guard or protected part.

## Acceptance scenarios
- **A1:** Apply a create card. One toast appears, "Created a new character" with Undo, above the side-chat layer and the novel view (z 61 over 60; `ToastHost` sits outside the inert chain, `App.svelte:239,456`). Undo moves the new character to the trash: restorable, its origin recorded, marked for save. The toast then says "Moved the new character to the trash", and the decided row reads "Created X, then moved it to the trash" without a reload.
- **A2:** Undo after the character was already trashed or permanently deleted: refused with `createUndoGone`, nothing written. A second Undo run gives the same refusal.
- **A3:** Undo after the character was edited trashes the edited character (the importUndo precedent, MC-2571). A slot replaced with the same chaId is found when Undo runs.
- **A4:** No toast when the outcome write is refused (read-only record) or the character push threw (R1).
- **A5:** Undo of a delete restores the character, and the decided row reads "Moved X to the trash, then restored it" without a reload. The `[Note]` agrees.
- **A6:** Cards render bidi and invisible code points as `\uXXXX`. `<img onerror>` stays text.
- **A7:** The delete card is visibly destructive and its button reads "Move to trash". The create card labels its fields and collapses long text. Both are announced as a named group.
- **A8:** A stub's delete row names the trash suggestion.
- **A9:** A limit refusal is announced and tied to its input. Values, ceilings and I9 behaviour are unchanged.

Failure scenarios:
- F1, double tap on Undo: the host's `pending` guard drops the action after its outcome (`toastHost.svelte.ts:971,955-960`), and a second run gives `gone`.
- F2, reload: the toast is in memory only, so there is no Undo after a reload. The trash list is the path, as for delete.
- F3, cross-page: Undo looks up the chaId on this page. A trash made by a peer and merged in reads `gone`.
- F4, already in the trash: `gone`.
- F5, open or busy: PQ-A.
- F6, group member: trashed like the library's manual trash. `trashSlotsNow` leaves groups untouched.
- F7, twin chaId: `not-trashable`, then `createUndoFailed`, nothing written.
- F8, toast post throws: caught, the card stays `applied` and offers no Undo.
- F9, a run is live: Undo is library-only and allowed. The next `[Note]` reads the live state.
- F10, restore in progress: no guard, the same as `trashUndoAction`. A restore replaces the database, so a stale chaId reads `gone`.

## Required tests
"DESIGNED" means the row is designed but not demonstrated: the failure on base is a claim until the coder runs it on 3f69536fc and records the failing assertion. "mutant-only" means the export or key is absent on base, so the named mutant is the red evidence.

| id | scenario | class | pre-fix base and expected failure | fixture / file | mutants |
|---|---|---|---|---|---|
| UI2-T1 | Create Apply posts exactly one `postUndoToast` (`text=createUndoToast`, `actionLabel=uiCommon.undo`). `action.run()` sets `trashTime`, leaves the slot in the list, records the origin, marks it for save, logs `trash`, removes its id from `characterOrder` and posts no second toast. `restoreCharacterFromTrash` brings it back. | R | DESIGNED, NOT DEMONSTRATED: base calls `postUndoToast` 0 times; `toHaveBeenCalledTimes(1)` fails | `irisLifecycleApply.svelte.test.ts` (real `characters.ts`; toast double already at :230) | M1, M3, M15 |
| UI2-T2 | No toast for a read-only record (E5-T18a) or for `createCharacterFrom` returning null. Double tap (T18c/d) gives one character and one toast. A throwing `postCreatedUndo` still gives `decided applied`. | R / C | (a) C: passes on base (no toast at all); the post-before-check mutant turns it red. Throw row mutant-only | same | M2, M8b |
| UI2-T3 | `createdUndoAction` outcomes: already trashed (`trashTime` unchanged, gone text); no slot (gone); a slot swapped with the same chaId (the live one is trashed); edited name (trashed); twin (nothing trashed, failed text); second run (gone) | R | mutant-only (export absent) | + `src/ts/libraryUndo.created.svelte.test.ts` (mock set of `libraryUndo.trash.svelte.test.ts`) | M4, M5, M6, M7 |
| UI2-T4 | `lifecycleSubjectState`: listed, trashed, gone, twin with one untrashed slot (listed), non-applied (null), field card (null) | R | mutant-only | + `src/ts/iris/tests/irisLifecycleState.test.ts` | M9 |
| UI2-T5 | After an applied create whose character is trashed by `trashCharacterBySlot(slot, () => true)` (on base too), `irisCardNoteLine` is not `[Note] Created X` and names X. After an applied delete and a restore, the text is not `Moved X to the trash`. | R | DESIGNED: base returns the unchanged text; `not.toBe` fails | `irisLifecycleApply.svelte.test.ts` (E5-T11 request capture) | M9, M10 |
| UI2-T6 | Mounted row: an applied create with the subject then trashed shows the changed text **without** a `refreshKey` or version bump. Same for a delete then a restore. | R | DESIGNED: base keeps "Created X" (async text, effect not tracking the state) | jsdom `IrisTurnCards.svelte.test.ts` | M11 |
| UI2-T7 | Create card with U+202E in the name and description: `textContent` has the literal `\u202E` and not the raw code point. Delete title for a live name with U+200B: escaped. `<img onerror>` makes no element (E5-T17 kept). | R / C | DESIGNED for bidi: base renders the raw U+202E. C: the markup row passes on base. | jsdom `IrisTurnCards.svelte.test.ts` | M12, M14 |
| UI2-T8 | Delete Apply text is `hybridCardDeleteApply` and carries `aria-describedby` = restore id. Create Apply is `hybridCardCreateApply`. Each card is `role=group` and its `aria-labelledby` resolves to the title. Show more toggles `aria-expanded` and reveals the full escaped text. | R | mutant-only (keys absent) | same | M13, M16 |
| UI2-T9 | Stub delete row shows `fillLang(hybridCardDeleteTitle,{name})` plus the not-resident line, Open and Discard, and no counts | R | DESIGNED: base shows only the not-resident line | same (`coldStubFixture.ts` as the existing stub row at :290) | M17 |
| UI2-T10 | A refused input has `aria-invalid="true"` and `aria-describedby` = its refusal span id for all four rows. Cleared after a valid value. | R | DESIGNED: base input has no `aria-describedby` | jsdom `IrisLimitsSetting.svelte.test.ts` | M18 |
| G1 | Existing E5 rows unedited except the `LifecycleOps` literal: T1 (delete Undo), T4, T12, T15, T17, T18, T20; `IrisLimitsSetting` T12 and E5-T17 | C | pass before and after | existing | - |
| G2 | `libraryUndo.trash/order/dirtyTracking`, `characters.trashUndo`, `characters.metaLog`: `postTrashUndo` and trash writers unchanged | C | pass before and after | existing | - |
| G3 | I7 load guards `irisCardApplyLoad.test.ts`, `irisLifecycleNodeLoad.test.ts`; `utilityEagerGraph.test.ts` | C | pass before and after | existing | M19 |
| L | `localeParity`; `src/lang` run | C | passes after the translator | existing | - |
| TP | themePack targeted run (stateAttributes, overlayVocabulary, escape census, as E5) | C | passes before and after | existing | - |

**Pre-report run (must include):**
- every row file above;
- `SideChatLayer.svelte.test.ts`, `SideChatNovel.svelte.test.ts`, `App.sideChat.svelte.test.ts`, `UtilityScreen.deleteOpen.svelte.test.ts`;
- `irisCardApply.svelte.test.ts`, `hybridAppDataRun.svelte.test.ts`;
- the `GridCatalog.*` 5, `CharConfig.removeCharacter`, `folderMenu`, `SidebarRail.folderActions` (importers of `libraryUndo`);
- `StudioSwitchToggle.svelte.test.ts`, `irisSettingsRows.test.ts`;
- `pnpm check`.

## Mutants to kill
- M1: no `postCreatedUndo` call (T1).
- M2: post before or regardless of `createCharacterFrom`'s result (T2).
- M3: Undo splices the slot instead of trashing it (T1).
- M4: Undo captures the slot reference at post time (T3 swap).
- M5: Undo ignores `trashTime` (re-stamps a trashed slot) (T3).
- M6: Undo returns `ok:true` when nothing was trashed (T3).
- M7: Undo trashes through `trashImportedCharacters`, or every matching slot, which skips the sole-holder check (T3 twin).
- M8b: the toast post is not caught (T2 throw row).
- M9: `lifecycleSubjectState` reads `listed` for an all-trashed subject (T4, T5).
- M10: the note keeps the old text when the subject is restored (T5).
- M11: drop the synchronous state read in the effect (T6).
- M12: drop `escapeForApproval` on a name or proposed text (T7).
- M13: Apply label back to `proposalApply` (T8).
- M14: `{@html}` for the description (T7, E5-T17).
- M15: pass `{onTrashed: postTrashUndo}` from the created Undo (T1: second toast).
- M16: drop `aria-labelledby` (T8).
- M17: stub row without the title (T9).
- M18: drop `aria-describedby` (T10).
- M19: static `import` of `libraryUndo` in `irisCardApply.ts` (G3: `irisCardApplyLoad` counter).

## Device rows owed (Note 9, synthetic data, playground rules; device-runner subagent)
Fixture: a synthetic character "Test Rin" and a side chat holding one pending create card ("Test Nova", description over 400 characters, a greeting) and one delete card for Test Rin. Both are produced by a run against the live-checks plain-fetch mock provider (`docs/workflow/live-checks.md`).
- D1, layer chat view at 360 dp:
  1. Cards render; no horizontal scroll; Show more works.
  2. Apply on create puts "Test Nova" at the library end. The toast with Undo shows above the layer.
  3. Undo within 6 s: toast success, the decided row changes, Test Nova is in the trash. Restore from the trash works.
- D2, novel view: both cards are reachable inside the 160 px box by scrolling. The toast is visible and Undo works.
- D3, delete card for the open Test Rin: draculared frame, "Move to trash". Apply deselects. Undo restores, and the row reads "... then restored it". Record what the layer shows after the deselect (observation only).
- D4, Settings, Iris limits: labels wrap at 360 dp; enter 2 with the switch off and see the refusal. Optional: TalkBack via tbdriver announces it.
- D5: screenshots of the default dark and light themes for card contrast.

## Risks and trade-offs
- The live decided text changes the `[Note]` the model sees after an Undo (intended, and more accurate). It is also state-based: a manual restore or trash shows the same wording as an Undo.
- The effect also re-runs on library pushes while a decided lifecycle row is mounted. The cost is one scan of `characters` per re-run; the rows are few.
- The novel view's 160 px box needs a scroll to reach Apply on a long create card, and the collapse limits it. The UI-1 box is unchanged.
- The Undo window is 6 s (`undoMs`), the same as delete (MC-15570 "same toast").
- No restore-in-progress guard, for parity with `trashUndoAction` (F10).

## Finding dispositions
None (revision 1).

## Premises
- REOPENED:
  - `libraryUndo.ts:20-72` (trash Undo, `postTrashUndo`).
  - `characters.ts:60-75` (`createCharacterFrom` order); `:1728-1759` (`trashSlotsNow` writes, no group edit); `:1783-1796` (`trashCharacterBySlot` checks, then `commit`).
  - `irisCardApply.ts:27-34,90-100,120-128,145-150`.
  - `irisCardNote.ts:79-93` (live name, no state).
  - `IrisTurnCards.svelte:46-83` (tracks `version`/`refreshKey`/`selId` only; decided text async) and `:190-207` (stub row).
  - `IrisLifecycleCard.svelte:29-41` (no `escapeForApproval`) against `IrisProposalCard.svelte:56-58`.
  - `toastHost.svelte.ts:42` (`undoMs` 6000), `:955-960`, `:971` (`pending` guard); `ToastHost.svelte` has 0 `@html`.
  - `pattern-tokens.css:42-43`, `SideChatLayer.svelte:257`, `App.svelte:239,456`.
  - `SideChatNovel.svelte:75-77`.
  - `chatOrigin.ts:1072-1074` (`hasWorkIn`: a plain scan, not reactive).
  - `hiddenCharacters.ts:15-17` (hidden by chaId, so a created uuid is never hidden).
  - `importUndo.ts:85-136` (a create's Undo is a trash).
  - `IrisLimitsSetting.svelte:86-155`; `irisCardClip.ts:6` (400); `en.ts:335-336,6252-6260,6354-6355,6391-6395`; svelte 5.61.1.
- INHERITED FROM E5 PLAN and STAGE_HANDOFF (no sizing packet was named in the brief): R1 crash states; the outcome-first commit; `trashSlotsNow` dirty marks. INHERITED [U]: deep `$state` tracking of `DBState.db.characters[i].trashTime` inside an effect (UI2-T6 is the check).

## Open items
- **PQ-A (OPEN PRODUCT QUESTION, error behaviour; blocks only the open/busy branch of `createdUndoAction`):** Undo runs while the created character is open, or a reply is being written into it, within the 6 s window. MC-15570 does not say; manual trash confirms with `removeCharacterWhileWorking`.
  - (a) Recommended: trash it like the library's trash. The work stops and the character is deselected, with no prompt; the Undo tap is the confirmation.
  - (b) Refuse with a text and leave it in place.
  - Proposed record: `Kind: product ruling`.
- **R8 (scope; offer before "build later" per the fold rule):** a busy line on the delete card needs a reactive work signal, because `hasWorkIn` is a plain scan. Options: "Include in this PR" (adds a reactive registry read; Tier 2 growth), "Not in this ticket, build later" (recommended; follow-up issue), or "Never". Proposed record: `Kind: scope cut` if deferred.
- Leftovers, filed as issues by the session:
  - L1: R3 stub counts (`coldChatCount`; stub asset count [U]).
  - L2: R7.
  - L3: "Created Unnamed" or "Moved Unnamed ..." after a permanent delete, or after the R1 crash state.
- Copy for Gate 2 copy review (new; English):
  - `iris.hybridCardDeleteApply` "Move to trash"
  - `iris.hybridCardCreateApply` "Create character"
  - `iris.noteDeleteRestored` "Moved {name} to the trash, then restored it"
  - `iris.noteCreateTrashed` "Created {name}, then moved it to the trash"
  - `iris.createUndoToast` "Created a new character"
  - `iris.createUndone` "Moved the new character to the trash"
  - `iris.createUndoGone` "Can't undo: the new character is already in the trash or was deleted."
  - `iris.createUndoFailed` "Couldn't move the new character to the trash."
  - Reworded (all 8 locales): `settingsShellInputIrisDeleteLimit` "Suggested moves to the trash waiting at once"; `settingsShellInputIrisCreateLimit` "Suggested new characters waiting at once". The old text "Trash suggestions waiting at once" reads as an imperative (ui-copy review question 10).
- MC-15571: the PR body records A2 as a known limitation.
- No location survey needed. Artifacts: this file only; no scratch.
