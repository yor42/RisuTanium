STATUS: IMPLEMENTED, local verification green except localeParity (expected, awaits translator)

# #2648 implementation 1 (sonnet-coder) on claude/iriui2 @ 3f69536fc + working tree

## Summary
Plan revision 2 plus its round-2 editorial corrections E1-E4 are implemented. `pnpm check`: 0 errors. 67 of 68 suite files pass; the one failure is `localeParity` (7 rows), which is expected until the translator writes the 7 locales. No git writes, no other locale file touched.

## Changed files (all CRLF, matching the tree; new files converted to CRLF)
- New `src/ts/iris/irisLifecycleState.ts`: pure leaf `lifecycleSubjectState(item, characters)`. Imports only the two tool constants and the type from `irisCards.ts`. Keyed on the two tool names; narrows `item.target.k === 'character'` before reading `target.id` (E4); `slot?.chaId`.
- `src/ts/libraryUndo.ts`: `createdUndoAction(chaId)` and `postCreatedUndo(chaId)` (id `'iris-create:'+chaId`; run finds the first untrashed slot; `trashCharacterBySlot(slot, () => true)` with no report; no selection or work check, MC-15572). Import list gains `trashCharacterBySlot`.
- `src/ts/iris/irisCardApply.ts`: `LifecycleOps.postCreatedUndo`, `loadLifecycleOps` maps it, create branch calls it after `created !== null` in its own try/catch.
- `src/ts/process/utility/conversations/irisCardNote.ts`: `applied` case of `lifecycleOutcomeText` reads `lifecycleSubjectState`; import added.
- `src/lib/Utility/IrisLifecycleCard.svelte`: rewritten per revision 1 step 5 (group role and `aria-labelledby` via `$props.id()`, icon tile, facts block with `restoreId`, destructive Apply with `aria-describedby`, create labels `language.description` / `language.firstMessage`, collapse past `IRIS_CARD_COLLAPSE_OVER` with Show more/less, `aria-expanded`, `aria-controls`; all names and text through `escapeForApproval`, text interpolation only, no `{@html}`).
- `src/lib/Utility/IrisTurnCards.svelte`: synchronous `lifecycleSubjectState` read per decided shape in the first effect (before `Promise.all`); `pending` Row gains `tool`; stub delete row shows `fillLang(hybridCardDeleteTitle, {name})` with the stub name read by `chaId` from `DBState.db.characters` and escaped single-line; small `stubName` helper.
- `src/lib/Setting/Pages/IrisLimitsSetting.svelte`: refusal span ids, `aria-invalid`, `aria-describedby` (only while refused), `w-24 tabular-nums`.
- `src/lang/en.ts` only (see keys below).
- Tests: extended `irisLifecycleApply.svelte.test.ts` (LifecycleOps literal, T1, T2, T5), `IrisTurnCards.svelte.test.ts` (T7, T8, T9), `IrisLimitsSetting.svelte.test.ts` (T10), `hybridAppDataRun.svelte.test.ts` (literal only); new `libraryUndo.created.svelte.test.ts` (T3, T3g, T3h), `irisLifecycleState.test.ts` (T4), `IrisTurnCards.liveState.svelte.test.ts` (T6).

## Deviations from the plan, with reasons
1. Icons imported per file (`@lucide/svelte/icons/trash-2`, `.../user-plus`), as `ActionSheet.svelte` does, to keep the side-chat and Utility chunks small. Plan said `@lucide/svelte` names only.
2. `lifecycleSubjectState` returns null for a create item that has no `parts.created` string (plan did not say). The note text then keeps today's wording.
3. Bidi/ZWSP characters in tests are built with `String.fromCodePoint` (a literal `\u202E` in a `.svelte.test.ts` triggers a Svelte bidi-character compile warning).
4. UI2-T6: the first mount loads the note module dynamically, so the harness waits up to 30 s for the positive control instead of a fixed spin count. The positive control passed on the implementation and on base (base reaches both decided rows), so it is not a setup failure.
5. T3h uses `registerWork({ chaId, chatId: 'chat-x' }, stop)` and an own `openHandles` + `afterEach` reset (E3). T3g sets both `selectedCharID` and `selIdState.selId` (E2).
6. The T2 "throw row" uses an own `realOpsForUndo()` helper in the apply test (the existing `realOps` is scoped inside another describe), so there is a small duplicate of its body.
7. No `console.error` noise assertion in the throw row; it spies and restores it.
8. The mutant driver was started as a hidden `Start-Process` pwsh (not the background-run flag); I polled its result file until `ALL DONE`.

## New en.ts keys (final English) and rewordings
Under `iris`: 
- `noteDeleteRestored`: "Moved {name} to the trash, then restored it"
- `noteCreateTrashed`: "Created {name}, then moved it to the trash"
- `createUndoToast`: "Created a new character"
- `createUndone`: "Moved the new character to the trash"
- `createUndoGone`: "Can't undo: the new character is already in the trash or was deleted."
- `createUndoFailed`: "Couldn't move the new character to the trash."
- `hybridCardDeleteApply`: "Move to trash"
- `hybridCardCreateApply`: "Create character"
Rewordings (top level): `settingsShellInputIrisDeleteLimit` "Suggested moves to the trash waiting at once" (was "Trash suggestions waiting at once"); `settingsShellInputIrisCreateLimit` "Suggested new characters waiting at once" (was "New characters waiting at once").
The translator needs the 8 keys (placed right after `noteCreateDiscarded` in `iris`) in 7 locales and the 2 rewordings.

## Red before green (base = HEAD versions of the 6 source files, new leaf removed, en.ts keys kept, all new tests present; scratch-impl copy, run output `C:\Users\yor42\AppData\Local\Temp\risu-b715\iriui2\base-run.txt`)
| row | base result | failing assertion on base |
|---|---|---|
| UI2-T1 | RED | `expected "vi.fn()" to be called 1 times, but got 0 times` (postUndoToast) |
| UI2-T2 double tap | RED (same cause; plan listed (a) as a guard) | toast `toHaveBeenCalledTimes(1)` got 0 |
| UI2-T2 read-only record | passes on base (guard, as planned); T2 throw row passes on base (no call to throw): mutant-only M8b | - |
| UI2-T5 create | RED | `expected '[Note] Created Mira' not to be '[Note] Created Mira'` |
| UI2-T5 delete | RED | `expected '[Note] Moved Name C to the trash' not to be '[Note] Moved Name C to the trash'` |
| UI2-T6 | RED, positive control passed first | `expected 'Created Mira' not to be 'Created Mira'` (effect did not re-run) |
| UI2-T7 bidi (create) | RED | base text contains the raw U+202E, not `\u202e` |
| UI2-T7 ZWSP (delete title) | RED | base shows the raw U+200B |
| UI2-T7 markup row | passes on base (C, as planned) | - |
| UI2-T8 delete group/describedby | RED | `expected null to be 'group'` |
| UI2-T8 create group/labels | RED | `expected null to be 'group'` |
| UI2-T8 Show more | RED | `Cannot read properties of null (reading 'getAttribute')` (no toggle) |
| UI2-T9 stub delete | RED | `expected 'Open the character to see this sugges...' to contain 'Move Al\u200bice to the trash'` |
| UI2-T9 stub field card | passes on base (no title), killed by M17b |
| UI2-T10 | RED | `iris-tool-rounds: expected '' not to be ''` (refusal span had no id) |
| UI2-T3, T3g, T3h, T4 | mutant-only (exports absent; import fails on base, not counted) | see mutants |
Base run total: 12 failed | 60 passed in the 4 existing/extended files.

## Mutants (scratch copy `...\iriui2\mutants\tree`, results `...\mutants\results.txt`; script `...\iriui2\run-mutants.ps1`; none in the worktree)
All 23 mutants KILLED, none survived, none failed to apply. Killing test files and failed-test counts (the log decoding lost test names; counts are the "N failed" of each run):
| mutant | killed by (file) | failed |
|---|---|---|
| M1 no post | irisLifecycleApply | 2 |
| M2 post regardless of created | irisLifecycleApply | 4 |
| M3 splice not trash | irisLifecycleApply + created | 7 |
| M4 slot captured at post | libraryUndo.created | 3 |
| M5 ignore trashTime | created | 2 |
| M6 ok:true when nothing trashed | created | 1 |
| M7 trashImportedCharacters | created | 1 |
| M8b post not caught | irisLifecycleApply | 1 |
| M9 listed for all-trashed | state + apply + liveState | 7 |
| M10 note keeps old text | apply + liveState | 2 |
| M11 drop sync read in effect | liveState (T6) | 1 |
| M12 drop escapeForApproval | IrisTurnCards | 2 |
| M13 Apply label proposalApply | IrisTurnCards | 2 |
| M14 `{@html}` description | IrisTurnCards | 1 |
| M15 report posts postTrashUndo | irisLifecycleApply | 1 |
| M16 drop aria-labelledby | IrisTurnCards | 2 |
| M17a no stub title | IrisTurnCards | 1 |
| M17b title on every stub row | IrisTurnCards | 1 |
| M18 drop aria-describedby | IrisLimitsSetting | 1 |
| M19 static import of libraryUndo | irisCardApplyLoad / irisLifecycleNodeLoad / utilityEagerGraph | 1 |
| M20a refuse when selectedCharID | created (T3g) | 1 |
| M20b refuse when selIdState.selId | created (T3g) | 1 |
| M21 refuse when hasWorkIn | created (T3h) | 1 |
| M22 slot.chaId without `?.` | state (T4) | 1 |

## Commands and results (worktree, `node node_modules/vitest/vitest.mjs run <files>`)
- 64-file list (`...\iriui2\suite-list.txt`, plus localeParity and 3 themePack tests = 68 files; `suites-run.txt`): 67 passed, 1 failed (`src/lang/localeParity.test.ts`, 7 rows, key `iris.createUndoFailed` etc. missing in 7 locales: expected). 1177 tests passed, 7 failed (those 7).
- The list covers every changed-module importer I found: libraryUndo (GridCatalog.* 5+ files in the glob, CharConfig.removeCharacter, folderMenu, SidebarRail.folderActions, libraryUndo.trash/order/dirtyTracking, characters.trashUndo/metaLog), irisCardApply (irisCardApply, hybridAppDataRun, UtilityScreen.deleteOpen, SideChatLayer/Novel, App.sideChat), irisSettingsRows, StudioSwitchToggle, chatOrigin.registry, the I7 load guards, and the themePack stateAttributes, overlayVocabulary, escapeCensus tests.
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: exit 0, `COMPLETED 12947 FILES 0 ERRORS 9 WARNINGS` (warnings are pre-existing: WindowedSegment harnesses, Hold*.svelte fixtures, tsconfig overwrite notices; none in changed files). A first run found one type error in my own new test (`run()` returns a union with a Promise); fixed, rerun clean.
- After the fix, `libraryUndo.created.svelte.test.ts`: 11 passed.

## Omissions and notes
- Device rows D1-D6 not run (owed per plan, device-runner).
- Mutant failing-test names were not captured (console encoding), only counts and killing files; rerun a single mutant on request.
- Not run: the full suite (CI is the full run).
- Pre-existing untracked `Agents/mc/iriui2.md` and `Agents/stages/2648/` untouched.
- L1/L2/L3 leftovers and the MC-15571 PR-body limitation are for the session, not code.
- Amendment requests: none.
