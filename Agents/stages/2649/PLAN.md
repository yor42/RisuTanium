STATUS: PLAN READY

# #2649 Iris v2 E8 plan, revision 2 (after Gate 1 round 1 [REJECT])

## Summary
- Revision 2 of `Agents/stages/2649/PLAN.md` (rev 1). Steps that do not change are cited by reference as "rev1 <step>". Every path is relative to the worktree `.claude/worktrees/irise8` at 80d9e0dca. Read-only; no repo writes.
- Changes from rev 1: popups census edits with `modal-iris` removed (F1). New stage D for MC-15613/MC-15614: the rounds field and its key go, and five strings are reworded (F2). The header fresh-start button is hidden while the full-chat offer shows (F3). E1-E4 are fixed. Four advisories are applied: the button is disabled only while preparing or when the assistant cannot start, the handle prop is simplified, `iris.open` is removed, and E8-N1 gets a step that tells persisted from re-imported.
- Locale keys removed: 40 (rev 1's 38, plus `settingsShellInputIrisToolRounds` and `iris.open`). Reworded: 5.
- Critical contract: the persisted-write trigger (the import switch goes on). Gate 2 goes to opus-reviewer, which also answers the ui-copy review questions for the 5 reworded strings.
- Writers, in order: coder (stages A, B, D-en, E), then the translator (stage C/D locales, MC-058). There are no open product questions.

## Requirements and scope
In scope: rev 1 scope (rev1 "Requirements and scope"), plus:
- MC-15613 (product ruling): remove the rounds field, reword the limits hint, keep the stored `irisToolRounds`.
- MC-15614 (product ruling): reword `settingsShellInputIrisHint` and `help.irisPrivacy`.
- Orchestrator rulings on g1-r1 F1-F3 and E1-E4.
- Shared-cause corrections under MC-15613 (MC-091): `settingsShellInputIrisHigherLimitsHint` and `help.irisHigherLimits` both say "more than 25 tool rounds", which E8 makes untrue (`src/lang/en.ts:339,1456`). The `'rounds'` search keywords on `acc.irisLimits` and `acc.irisHigherLimits` (`accessibilitySettingsData.ts:273,282`) go for the same reason.

Out of scope: unchanged from rev 1. Side chats on pages without Utility (#2786, MC-15610, scope cut). `iris_dialogues` layout, `side.iris`, leave-out kinds, the E7 import rules and the capability rows.

## Approach and stages
### Stage A (coder): persona move, type, client, switch
- A1, A2, A4: rev1 A1, A2, A4, unchanged.
- A3: rev1 A3, with one change (E1/O3): delete `boundCopy` (`irisclient.ts:91-...`) together with `irisToolList`.
  - Keep `ID_DESCRIPTION` (`:33`). It is still read by two tool schemas (`:53`, `:65`), so it is not dead.

### Stage B (coder): deletions, button, settings, layer
- B1: rev1 B1, with these changes for F1, option (a):
  - `themePack/registries/popups.ts`:
    - Drop `IrisModal.svelte` and `IrisSheet.svelte` from `POPUPS_FILES` (`:28`).
    - Drop "IrisModal" from the header comment (`:15`).
    - Drop `'modal-iris'` from `POPUPS_PARTS` (`:38`) and from `POPUPS_REACH` (`:91`).
    - Take the exact lists from the census `regenerate:` messages, not by hand (`popups.ts:2-3`).
  - `popupsCriticalClosure.test.ts:24`: drop both paths from `OVERLAY_FILES`.
  - `overlayVocabulary.test.ts`: drop `'modal-iris': 'reach'` (`:36`), the `modal-iris` accept row (`:79`) and `'modal-iris'` from the hide-refusal `it.each` (`:103`). The W3-4 history comment (`:12-13`) stays; it records what that stage added.
  - `docs/design/THEMING.md:69`: drop "IrisModal" from the overlay list. This is required now, no longer optional (CI-covered path).
  - Known limitation, recorded in the PR body and the stage handoff: an installed pack whose popups rule names `[data-part="modal-iris"]` fails its popups judgement at the next apply (`apply.ts:1-10`, `isPopupsPart` = `POPUPS_PART_SET.has`, `popups.ts:142`). No bundled pack names it. This is a theme-pack limitation, not a guard (MC-3638).
  - `IrisModal.svelte` and `IrisSheet.svelte` carry no critical marker (grep `critical` = 0), so `POPUPS_CRITICAL_CLOSURE` should not change. The census test proves it.
- B2: rev1 B2, simplified (advisory 3):
  - `ChatShell.svelte:1167`: `iris={DBState.db.irisEnabled === true && utilityVisible($pageStorageModeStore) ? () => { void openChatSideChat() } : null}`. Drop both `sideChat=` and `irisPersona=`.
  - `ShellFloatingButtons.svelte:8,10,11,29`: drop the `sideChat` and `irisPersona` props and the `IrisPersona` import. The label is always `language.utility.sideChatOpen`, because a non-null `iris` now implies a side chat.
  - `iris.open` then has no reader. Its only other reader, `IrisSheet.svelte:77`, is deleted (grep `iris\.open\b` over `src` without `src/lang`: production hits are only those two lines; the `h.iris.open` hits are store mocks in deleted tests). It is removed in stage C.
- B3: rev1 B3, plus:
  - Drop `'rounds'` from the keywords of `acc.irisLimits` (`:273`) and `acc.irisHigherLimits` (`:282`).
  - The `database.svelte.ts` comment edit also covers `irisToolRounds` (`:1001-1002`): kept and carried; no run reads it after E8 (MC-15613).
- B4: fresh start (MC-15611), revised for F3, E4 and advisories 1-2:
  - In `SideChatLayer.svelte`, add `const fullOffered = $derived(offerFreshFor !== null && sameKey(offerFreshFor, openKey))`. The full row uses it (`:377`) and the header uses `{#if !fullOffered}`. This gives one control at a time and no duplicate.
  - `startFresh` (`:197-207`) uses `openKey` as its key. While the full offer shows, the two are equal, so the full-row path is unchanged.
  - The header button sits at the end of the assistant row (`:313-334`), after `SideChatReadingChip`:
    - `<Button className="min-h-11" styled="outlined" ...>{language.utility.sideChatStartFresh}</Button>`, with `data-testid="side-chat-fresh-start"` and no `data-part`.
    - `disabled={utilityConversation.preparing || openKey === null || assistantId === null || !canStartHybrid(assistantId)}`. `canStartHybrid` is already imported (`:15`).
    - Rationale: MC-15611 says "at any time". `startFreshSideChat` asks the discard question for a live run or an unsaved chat, then stops the run (`utilityConversation.svelte.ts:2819-2821,3007,3014`), and refuses silently only on `preparing` or `!canStartHybrid` (`:3004,3011`). Those two cases are disabled, so there is no silent no-op.
  - The full-row button (`:380`) is unchanged.
- B5: rev1 B5, with these corrections:
  - Deleted test files: 17 (rev 1 said 19; the actual `git ls-files` count is 17): `src/lib/Others/IrisModal.{auxModel,i18n,ime,parts,request}.svelte.test.ts`, `IrisSheet.svelte.test.ts`, `IrisSheet.persona.svelte.test.ts`, `src/lib/Others/irisListPin.test.ts`, `src/lib/Setting/Wrappers/SettingSelect.irisPersona.svelte.test.ts`, and `src/ts/iris/tests/{irisPersona,irisPluginModel,irisPluginSend,irisPrompt,irisPromptGolden,irisScriptSession,irisSession,irisSessionTarget}*`.
  - `ShellSettingRow.hintDescribes.svelte.test.ts` (E1):
    - Drop the `irisSession` mock (`:27`) and its mention in the header (`:7`).
    - The test queries a `<select>` (`:63`), so a check row cannot replace `acc.irisPersona`.
    - Use the select `acc.newMessageButtonStyle` (`accessibilitySettingsData.ts:190-206`) with `DBState.db = { autoScrollToNewMessage: true }` and an existing hint key such as `settingsShellInputAlwaysScrollHint`, on both `:33` and `:41`.
    - C row: passes before and after. [U: the coder confirms `ShellSettingRow` renders it with that context.]
  - `src/ts/iris/tests/irisDialogue.test.ts` (E1/O4): drop `clearIrisStore` from the import (`:45`). Rewrite T-DEL2 (`:281-287`) as "an empty store probes false", with no clear call.
  - `ChatShell.irisHandle.svelte.test.ts` and `ShellFloatingButtons.svelte.test.ts`: also drop `sideChat` from the props and the captured-prop assertions (T20 `:93`). T20 asserts the label is `language.utility.sideChatOpen`.
  - `irisSettingsRows.test.ts`: rewritten as E8-T9, E8-T17 and E8-T18 (below). Also:
    - Drop the `irisSession` mock (`:9-11`), the delete-all test (`:32-37`) and the persona test T1 (`:92-110`).
    - Order becomes `['acc.irisEnabled','acc.irisLimits','acc.irisHigherLimits']` and `all` has length 3.
    - Drop `settingsShellInputIrisToolRounds` from the key loop (`:87`).
    - Update the header doc (`:3-5`).

### Stage D (coder, then the translator): MC-15613 and MC-15614
- D1 component, `src/lib/Setting/Pages/IrisLimitsSetting.svelte`:
  - Delete the rounds row (`:87-105`). This leaves no dead markup.
  - Delete `rounds` (`:23`), `roundsRefusal` (`:28`), `changeRounds` (`:46-54`), and the imports `IRIS_TOOL_ROUNDS_DEFAULT/MAX/MIN`, `readIrisToolRounds` and `setIrisToolRounds` (`:10-12,17,19`).
  - Keep `readIrisToolRounds`/`setIrisToolRounds` in `irisLimits.ts`/`irisLimitsSet.ts`: the stored field stays (MC-15613), and `irisLimitsPersist`/`rtbSettingsIrisLimits` tests use them. See Risks.
- D2 tests, `IrisLimitsSetting.svelte.test.ts`: re-home every rounds case onto the card input so no refusal path loses coverage:
  - Drop the `rounds`/`roundsRefusal` helpers (`:44,46`).
  - "shows 25 and 3" (`:73`) and "saved 100 and 7" (`:79`): card only. Keep `stored().irisToolRounds === 100` in the second.
  - "switch on" (`:88`): card only.
  - "valid value" (`:104`): card only, `saveNow` once.
  - "above default" (`:116`): card only, and move the `role="alert"` assert to `cardsRefusal`.
  - Delete the rounds range `test.each` (`:132-143`). Move its "contains the range" check onto the cards `test.each` (`:145`) as `toContain('from 1 to 10')`.
  - "later valid value clears" (`:157`): cards `'0'` then `'2'`; stored 2.
  - "restore in progress" (`:168`): cards `'2'` gives `language.iris.limits.restoring`, the card limit stays unset and no save is made.
  - "read-only" (`:179`): already on cards.
  - UI2-T10 (`:232-264`): drop the rounds row; the title says "all three rows".
  - Header doc (`:4`): "number inputs".
  - Add E8-T16.
- D3 English copy, `src/lang/en.ts`, written by the coder per `docs/workflow/ui-copy.md` "A copy PR" and the ui-copy skill checklist:
  - Remove `settingsShellInputIrisToolRounds` (`:333`). It loses its only reader (`IrisLimitsSetting.svelte:88`).
  - `settingsShellInputIrisHint` (`:328`) and `help.irisPrivacy` (`:1457`), kept identical (pinned by `irisSettingsRows.test.ts:29`): "Shows an Iris button in the new chat screen (preview) that opens a side chat, and adds Iris to your assistants. Iris can read your characters, chats, modules and presets. What it reads is sent to the model of Iris's preset."
    - Decision (ui-copy call, not a product question): no "only where side chats are available" qualifier.
    - Reasons: the skill adds no caveat unless one is essential to describe existing behavior; MC-15610 is a scope cut whose follow-up #2786 brings side chats to those pages; and on such pages the assistants surface is absent too.
    - Gate 2 copy question 10 re-checks this.
  - `settingsShellInputIrisLimitsHint` (`:337`): "The most suggestions, moves to the trash and new characters that can wait for your decision at once in one side chat or assistant chat. The defaults are 3, 1 and 1."
    - The coder checks that "side chat or assistant chat" matches the `propose` scope that reads these limits (`utilityConversation.svelte.ts:2190-2196`).
  - `settingsShellInputIrisHigherLimitsHint` (`:339`) and `help.irisHigherLimits` (`:1456`), kept identical (pinned `:76`): "Allows more than 3 waiting suggestions, or 1 waiting move to the trash or new character. Replies can take longer and send more requests to your model, which costs more. Turning this off returns to the defaults and keeps the numbers you saved."
    - This is the smallest change: only the false "25 tool rounds, " clause goes. The cost sentence stays, because more waiting suggestions still allow more proposal rounds within the Utility tool rounds.
- D4 translator (MC-058, all 7: `cn, de, es, ja, ko, vi, zh-Hant`):
  - Rewrite the 5 keys from the new English, keeping each locale's hint/help pair identical, as now (for example `ja.ts:327/1451`, `:338/1450`).
  - Remove the 40 stage-C keys.
  - Preserve the maintainer's Korean edits, the line endings and the interpolations (none in these 5).
  - Pass `localeParity.test.ts`.
- D5 Gate 2 copy checks: the Gate 2 reviewer answers ui-copy review questions 1-10 for each of the 5 strings in en plus the 7 locales, with `accessibilitySettingsData.ts`, `inputShellSettingsData.ts`, `IrisLimitsSetting.svelte` and the `utilityConversation.svelte.ts` `propose` block open. Specific checks:
  - Q3: no lost cost or default-count statement.
  - Q4/Q10: the hint is still true next to the remaining rows.
  - Q7: `irisSettingsRows.test.ts` is updated.

### Stage C (coder for en.ts, translator for the 7 locales): key removal
- rev1 stage C: 38 keys, plus `settingsShellInputIrisToolRounds` (D3) and `iris.open` (B2) = **40** in all 8 files.
- `iris.open` is not in `irisAssistantKeys.test.ts`, so that edit is unchanged from rev 1 (5 iris keys remain).
- The coder greps `*.test.*` for each removed key, as in rev 1.

### Stage E (coder): user documentation (E3)
`docs/wiki/Iris.md`: describe the side chat. Every claim keeps a source comment or a "(not verified: ...)" note, as the page does now (outside CI; checked at Gate 2).
- Intro (`:3-7`): delete the two-voices paragraph and the `irisPersona.ts` source comment. Iris is the built-in assistant, opened as a side chat.
- Turn Iris on (`:9-20`):
  - The button opens a side chat and shows only where side chats are available (MC-15610, #2786). Its name is `utility.sideChatOpen`.
  - Delete the persona and delete-all rows.
  - The setting text follows D3.
- Which model answers (`:22-30`): the model of Iris's preset (MC-15614). Delete the OtherAx, unsupported-model and `Model:` line text.
- Privacy (`:32-36`): quote the new D3 hint.
- What Iris can read (`:38-48`): the side chat reads through the app-data tools of the built-in Iris assistant. Source: `hybridIrisTools` and the capability rows (I2). Write no claim without a source.
- Suggest, apply and outcomes (`:50-79`): keep what still holds for the cards in side chats (`IrisProposalCard`, `irisApply`). Delete the sheet wording.
- Conversations and limits (`:81-90`):
  - Side chats are kept in History.
  - Start a fresh side chat leaves the earlier chat in History (MC-15611).
  - Old Iris conversations are imported once as Iris history (E7/E8).
  - The waiting-suggestion limits.
  - Delete Reset, the 200-line, tool-round and sheet-close lines.
- Known issues (`:92-99`): delete the persona and intro lines. Keep the stored-format line if it is still true.

## Expected files
- Deleted: the 6 source files of rev1 B1 and the 17 test files of B5.
- New: `src/ts/process/utility/assistants/builtinIrisVoice.ts` and `.../tests/builtinIrisVoice.test.ts`.
- Edited source: the rev 1 list (rev1 "Expected files"), plus:
  - `src/lib/Setting/Pages/IrisLimitsSetting.svelte` (D1);
  - `docs/design/THEMING.md` (required);
  - `docs/wiki/Iris.md` (E3);
  - all 8 `src/lang/*.ts` (C and D).
- Edited tests: the rev 1 set, plus:
  - `src/lib/Setting/Pages/IrisLimitsSetting.svelte.test.ts`;
  - `src/ts/themePack/popupsCriticalClosure.test.ts` and `overlayVocabulary.test.ts`;
  - `src/ts/iris/tests/irisDialogue.test.ts`;
  - `src/ts/setting/irisSettingsRows.test.ts`;
  - `src/lib/SettingsShell/ShellSettingRow.hintDescribes.svelte.test.ts`;
  - `src/lib/SideChat/tests/SideChatLayer.svelte.test.ts`.
- Unedited but run: `StudioSwitchToggle.svelte.test.ts` (it mocks `IrisLimitsSetting`, `:20`).

## Invariants and compatibility
- Unchanged from rev 1: MC-350/I5 read-only import; `.bin`/`.rtb` handling; MC-175/MC-223; I1/I2.
- `irisToolRounds` stays in the Database type, the `.rtb` settings fields (`settingsFields.ts:97,198`), the `.bin` leave-out (`binLeaveOut.ts:32`, `backuplocal.ts:1372`) and the store import (`storeImport.ts:811-812`). No code writes it after D1. The guards are E8-T16 and the existing `irisLimitsPersist`/`rtbSettingsIrisLimits`/`binExportIrisLimits` tests.
- Theme packs (MC-3638): no new guard, invariant or protected part. One reach part name is removed with its file (F1(a)), and its pack consequence is a recorded limitation. The header button carries no `data-part`, so `SIDE_CHAT_PARTS` stays exact.
- Removing an imported Iris history writes its marker to `irisHistoryImports` (`irisImport.ts:17-20,76-83`), so the history is never re-imported. This is what E8-N1 step 7 relies on.
- MC-697: no rewrite.

## Acceptance scenarios
S1-S13 are as in rev 1. S6 and S7 are refined, and S14-S16 are added:
- S6: a non-full side chat shows the header fresh start (≥44 px target). It also works while a reply runs, after the discard ask. It is disabled while a send is preparing or when the assistant cannot start Hybrid. The earlier record is unchanged and listed.
- S7: while full, only the full-row offer shows, and it works.
- S14: the Iris limits row has no rounds input. A saved `irisToolRounds` is unchanged by mount and by other limit changes. Every refusal kind (range, opt-in, restoring, read-only) still shows on a kept input.
- S15: the Iris hint/help describe the side chat and the preset model, and name no OtherAx/Auxiliary Model.
- S16: no Iris limits text mentions tool rounds. The higher-limits text keeps its cost and default-count statements.

## Required tests
Pre-fix base for R rows: 80d9e0dca. **Every R row is DESIGNED, NOT DEMONSTRATED.** The coder runs each new R case on a scratch copy of the base with only the test file changed, and records the assertion failure.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| E8-T1..T5, T7..T14 | as rev 1 | as rev 1 | as rev 1 | as rev 1 |
| E8-T6 | S6: rev 1 content, plus the header button's class contains `min-h-11` | R | `byTestId(...,'side-chat-fresh-start')` null, `not.toBeNull` fails | `SideChatLayer.svelte.test.ts` `openSaved`/`pair` |
| E8-T6b | S7: in T13's setup, once `side-chat-full` shows, `side-chat-fresh-start` is null | C, passes before (no header button) and after; kills M14 | - | T13 setup (`:432-441`) |
| E8-T6c | S6: while a send is held (as T25 `:560-591`) the header button is enabled; click, `h.confirm` called once, new empty conversation with key X and the same assistant, `runId` null. With `utilityConversation.preparing = true` it is disabled | R | button absent, `not.toBeNull` fails | T25 hold helper; `h.confirm` |
| E8-T6d | S6: open `pair('s1',X,'a1')`, then remove a1's task preset from `db().taskPresets`; header button disabled | R | button absent, `not.toBeNull` fails | [U: the coder confirms the preset removal makes `canStartHybrid('a1')` false] |
| E8-T7 | S7: T13 unchanged; with the header hidden while full, `buttonWithText` reaches the full-row button | C, passes before and after; kills M15 | - | existing |
| E8-T9 | S9 in `irisSettingsRows.test.ts`: order and length 3; persona and delete-all ids absent | R | base order has `acc.irisPersona` | real item list |
| E8-T15 | popups census: `POPUPS_FILES`/`PARTS`/`REACH`/`CRITICAL_CLOSURE` equal the census without the Iris files; `overlayVocabulary` W1-T4 table equality without `modal-iris`; `SIDE_CHAT_PARTS` exact | C (passes after; on base with only the registry edited it fails, so it is the census guard) | - | real census over files |
| E8-T16 | S14: `DBState.db = { irisToolRounds: 100, irisHigherLimits: true }`; mount: no `[data-testid="iris-tool-rounds-input"]`, no `#iris-tool-rounds`, text lacks `'Tool rounds per reply'`; `stored().irisToolRounds === 100`; enter cards `'5'`: `irisCardLimit` 5, `irisToolRounds` still 100, `saveNow` once | R (the absence half); the stays-100 half is C | the rounds input exists, `toBeNull` fails | `IrisLimitsSetting.svelte.test.ts` `open`/`enter` |
| E8-T16b | S14: re-homed refusal cases (D2) | C, passes before and after (on the card input) | - | same |
| E8-T17 | S15: `help.irisPrivacy === settingsShellInputIrisHint`; contains `side chat` and `Iris's preset`; contains neither `OtherAx` nor `Auxiliary Model` | R | base text contains `OtherAx`, `not.toContain` fails | `languageEnglish` |
| E8-T18 | S16: `help.irisHigherLimits === settingsShellInputIrisHigherLimitsHint`; contains `take longer`, `requests`, `costs more`, `3 waiting suggestions`, `1 waiting move to the trash`; neither it nor `settingsShellInputIrisLimitsHint` contains `tool rounds`; the limits hint contains `3, 1 and 1` | R | base contains `25 tool rounds`, `not.toContain` fails | `languageEnglish` |
| E8-T14 | `localeParity` (40 keys removed, 5 reworded in 8 files), `irisAssistantKeys` | C | - | - |
| E8-D1 | `pnpm check` 0 errors. `git grep -E "IrisModal\|IrisSheet\|irisSession\|irisStore\|irisPersonaOf\|irisToolList\|boundCopy\|clearIrisStore\|modal-iris\|iris-tool-rounds\|ts/iris'" src docs/design` shows only kept history comments (`overlayVocabulary.test.ts:12-13`) | D | - | - |

## Mutants to kill
Run them in scratch copies outside the repo with `node vitest.mjs` (no pnpm through junctions).
- M1-M13: as rev 1. M4 now reads "render the header button only when `offerFreshFor !== null`" and is still killed by E8-T6.

| id | mutant | must fail |
|---|---|---|
| M14 | render the header button also while `fullOffered` | E8-T6b |
| M15 | the full-row button has no `onclick` | E8-T7 (T13) |
| M16 | header `disabled={busy \|\| ...}` (disabled while running) | E8-T6c |
| M17 | drop `!canStartHybrid(assistantId)` from `disabled` | E8-T6d |
| M18 | keep the rounds row markup | E8-T16 |
| M19 | `changeCards` also calls `setIrisToolRounds(IRIS_TOOL_ROUNDS_DEFAULT)` | E8-T16 (stays 100) |
| M20 | keep `'modal-iris'` in `POPUPS_PARTS`/`POPUPS_REACH` | `popupsCriticalClosure` "POPUPS_PARTS equals the census" and `overlayVocabulary` W1-T4 table equality |
| M21 | keep the old `help.irisPrivacy` and change only the hint | E8-T17 (equality) |
| M22 | keep "25 tool rounds, " in `help.irisHigherLimits` and the hint | E8-T18 |

## Suites to run
- Rev 1 list ("Suites to run"), with "All 38" corrected to **all 33** `src/ts/bootstrap.*.test.ts` (E2).
- Plus:
  - `src/lib/Setting/Pages/IrisLimitsSetting*`;
  - `src/lib/Setting/**/StudioSwitchToggle*`;
  - `src/ts/storage/tests/irisLimitsPersist*`;
  - `src/ts/drive/tests/{rtbSettingsIrisLimits,binExportIrisLimits,binImportIrisLimits}*`;
  - `src/ts/iris/tests/irisLimits*`;
  - `src/ts/iris/tests/irisDialogue*`.
- Already covered by rev 1 globs: `src/ts/setting/**`, `src/ts/themePack/**`, `src/lang/**` and `src/lib/SideChat/tests/**`.
- Then `pnpm check` (8 GB heap).

## Persisted-format failure scenarios
- F1-F6: as rev 1.
- F1 now also cites the deletion of `clearIrisStore` (O4) and of the `irisDialogue.test.ts` T-DEL2 clear path.
- `irisToolRounds` is never written after E8 (E8-T16, M19).

## Device rows
Rev 1 rows E8-N1, E8-N2 and E8-P1 and the owed rows, with these changes:
- E8-N1 (advisory 4): after step 6, add:
  - 7. Delete the imported Iris history in History. Force-stop and relaunch. It does not return, because the root marker keeps it imported.
  - 8. Settings shows no "Tool rounds per reply" field. The Iris hint mentions a side chat.
- E8-N2:
  - Step 2 adds: the fresh-start control is at least 44 px tall.
  - Add: make a chat full (mock provider with a long reply under a low `conversationBytes`). Only the full-row offer shows, and it opens a fresh chat.

## Risks and trade-offs
- The boot tests may see a real pass; run all 33.
- `readIrisToolRounds` and `setIrisToolRounds` keep no production caller after D1. They are kept because MC-15613 keeps the stored field, and persistence and restore tests use them. Deleting them is a later cleanup, not this ticket.
- The header button is enabled while a reply runs. A tap asks the discard question and stops the run (engine behaviour). This matches MC-15611 "at any time".
- The copy has no availability qualifier (D3 decision). On pages without Utility, the hint describes a button that does not show until #2786.
- Pack limitation from F1(a), recorded above.
- `toolCapability` "listed > 40" with `hybridIrisTools` [U]; and `vi.mock` of deleted paths [U]. Both as rev 1.

## Rewrite alternative
Not required. g1-r1 "Simpler path" found no structural cause.

## Finding dispositions (Round 1 disposition)
- F1: ADDRESSED. Option (a): B1 registry, census-test and `overlayVocabulary` edits; THEMING.md; known limitation; E8-T15 updated; M20. O5 is reversed.
- F2: ADDRESSED. Stage D:
  - D1 component (no dead markup); D2 re-homed T12 and UI2-T10.
  - E8-T16 with M18/M19; the key is removed (40 total).
  - The higher-limits and limits copy as a shared-cause correction (MC-091 under MC-15613); MC-15614 keys and draft.
  - The no-qualifier decision; translator D4; Gate 2 copy checks D5; E8-T17/T18 with M21/M22.
  - Expected files and suites updated.
- F3: ADDRESSED. The header is hidden while `fullOffered`. T13 is unchanged and now reaches the full-row button (E8-T7, M15). E8-T6b "absent while full" with M14.
- E1: ADDRESSED. `boundCopy` is deleted and `ID_DESCRIPTION` kept (still read at `irisclient.ts:53,65`). `irisDialogue.test.ts:45,281-287` edits. The `hintDescribes` `irisSession` mock (`:27`) is dropped, and the test is re-targeted to a select row.
- E2: ADDRESSED. 33 bootstrap tests. The deleted-test count is also corrected, 19 to 17.
- E3: ADDRESSED. Stage E edits `docs/wiki/Iris.md`.
- E4: ADDRESSED. `className="min-h-11"`; E8-T6 asserts it; E8-N2 checks it.
- Advisories applied:
  - (1) disabled only while preparing (E8-T6c, M16);
  - (2) `!canStartHybrid` (E8-T6d, M17);
  - (3) `sideChat` prop and `iris.open` dropped;
  - (4) E8-N1 step 7.
- Advisories skipped:
  - The multi-device sync open item: E7's design surface, not changed by E8, and g1-r1 marks it "not raised".

## Premises
- REOPENED this round:
  - `IrisLimitsSetting.svelte` (whole) and its test (whole);
  - `en.ts:328-340,1456-1457`;
  - `irisSettingsRows.test.ts` (whole);
  - `ShellSettingRow.hintDescribes.svelte.test.ts:1-77`;
  - `popupsCriticalClosure.test.ts:15-30,74-122`, `overlayVocabulary.test.ts:8-154` and `registries/popups.ts:1-30` plus the `modal-iris` grep;
  - `SideChatLayer.svelte:190-219,284-383` (`busy` `:75`, `offerFreshFor` `:51,168`);
  - `utilityConversation.svelte.ts:2190-2196,2815-2821,2995-3021`;
  - `canStartHybrid` (`hybridPersona.ts`);
  - `irisclient.ts:33,53,65,91,95`;
  - `irisDialogue.test.ts:274-296`;
  - `ShellFloatingButtons.svelte:1-40` and the `iris.open` readers;
  - `irisImport.ts:17-20,76-83`;
  - the readers of the rounds and limit functions (grep);
  - `accessibilitySettingsData.ts:185-292`;
  - `docs/wiki/Iris.md` (whole);
  - `docs/workflow/ui-copy.md` and the ui-copy skill `:8-91`;
  - the locale file list;
  - the bootstrap test count (33).
- INHERITED (rev 1, spot-checked by g1-r1 "Verified"): every other rev 1 premise.
- INHERITED FROM SIZING: the 13 App test list, Q3 to Q5.

## Open items
- None blocking. The Orchestrator confirms two items: the Gate 2 route (opus-reviewer including the copy questions), and whether Stage E (wiki) goes to the coder or to a `doc-verifier`-checked doc writer.
- Artifact: this file only.
