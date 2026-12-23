STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

## Summary
- #2649 (Iris v2 E8, Tier 2): delete the old Iris sheet stack, keep the chat button (side chat only, hidden where `utilityVisible` is false, MC-15610), add an always-visible "Start a fresh side chat" to the side-chat header (MC-15611), switch the history import on, and remove the 38 locale keys that lose every reader.
- Snapshot: worktree `.claude/worktrees/irise8` at 80d9e0dca, clean except untracked `Agents/mc/irise8.md` and `Agents/stages/2649/`. Read-only; no repo writes.
- IrisPersona choice: keep the type as a one-line export in the kept `irisDialogue.ts` (smallest change; see step A2).
- Critical contract touched: the persisted-write trigger (the import now writes conversations from `iris_dialogues`). Route Gate 1 and Gate 2 to opus-reviewer.
- One open product question, which blocks only one optional step: the "Tool rounds per reply" control loses its only consumer (O1). Two copy items and three code-hygiene items need an orchestrator call (O2-O6).
- Two coders in sequence with disjoint files (A, then B), then the translator (C). Or one coder runs A then B.

## Requirements and scope
In: settled decisions 1-9 of the brief; MC-15610 (Kind: scope cut, follow-up #2786), MC-15611 (product ruling), MC-15612 (product ruling), MC-14719, MC-15481; DESIGN s13 (`Agents/stages/2374/DESIGN.md:425-432`) as amended by the sizing refutations (`Agents/stages/2649/sizing.md:6-7`).
Out: side chats on pages without Utility (#2786); any change to `iris_dialogues` layout, `side.iris`, leave-out kinds, the import rules (E7) or the capability rows (DESIGN I2).

## Approach and stages
Every path is relative to the worktree. Line numbers are as read at 80d9e0dca.

### Coder 1: stage A (persona move, type, client, switch). The old files still compile after it.
- A1 persona leaf.
  - New `src/ts/process/utility/assistants/builtinIrisVoice.ts`. It holds `RISUTANIUM_SITUATION` (`src/ts/iris.ts:36-55`) and exports the Iris block: the situation plus the 'iris' text (`iris.ts:69-155`), byte-identical.
  - JS normalises line terminators in template literals to LF, so the source file's line endings do not change the string. Drop the 'plain' block.
  - `builtinIris.ts:1,13`: import from the leaf.
  - New test `src/ts/process/utility/assistants/tests/builtinIrisVoice.test.ts` carries the sha guard (`irisPersona.test.ts:75-77`, pinned `05317dad…2876`) over `BUILTIN_IRIS_PERSONA`, plus "no RisuAI".
  - Edit `assistantPersona.svelte.test.ts:13`, `assistantStore.svelte.test.ts:12` and `builtinIris.svelte.test.ts:26` to compare against `BUILTIN_IRIS_PERSONA` or the leaf export.
  - `src/ts/productNameSource.test.ts:24`: replace `src/ts/iris.ts` with the leaf path.
- A2 IrisPersona type.
  - Add `export type IrisPersona = 'iris' | 'plain'` to `src/ts/iris/irisDialogue.ts` and drop its import (`:4`).
  - Re-point the type imports in `IrisProposalCard.svelte:8` and `IrisProposalCard.persona.svelte.test.ts:16`.
  - Justification: `irisDialogue.ts` is the kept runtime user (`:53,63,100`). It is a type-only import, so the graph tests ignore it (`irisListGraph.test.ts:31-38`). Behaviour and tests are unchanged.
  - The alternative (drop the prop) touches `IrisProposalCard`, `IrisTurnCards:172`, a test file and a key. `ShellFloatingButtons` loses the prop anyway in B2.
- A3 irisclient.
  - Delete `irisToolList` (`irisclient.ts:104-120`), `IRIS_READ_TOOLS` (`:18-27`, no reader left) and the read branch (`:309-326`), so `dispatch` ends with `refusal(\`Iris cannot use ${toolName}.\`)`.
  - Reword the class doc (`:171-175`) to `hybridIrisTools`. Keep `boundCopy` per decision 1 (see O3).
  - `toolCapability.ts` rows are unchanged (I2).
  - Tests:
    - `irisClient.test.ts`: delete the read-path cases (`:98-143`, `:155-207`). Keep B5 (`:144`), T6, propose, skill and every app-data case.
    - `irisTarget.test.ts`: drop the `risu-get-character-info` row (`:83`) and the "called once" asserts (`:169-171`). Keep every `not.toHaveBeenCalled`.
    - `irisGate.test.ts`: delete T-G1 (`:152`).
    - `toolCapability.test.ts:44,50` and `toolPermission.test.ts:37,46`: use `hybridIrisTools()`.
- A4 switch.
  - `irisImport.ts:26` becomes `true`. Reword its comment (`:25`) and the bootstrap comment (`bootstrap.ts:664-667`, "off until…").
  - Flip `irisImport.test.ts` T8 (`:139-154`) into E8-T1 and E8-T3, and `irisImportTrigger.svelte.test.ts:92-99` into E8-T2.

### Coder 2 (or coder 1 next): stage B (deletions, button, settings, layer)
- B1 delete.
  - Source: `src/lib/Others/IrisModal.svelte`, `IrisSheet.svelte`, `irisListPin.ts`, `src/ts/iris/irisSession.svelte.ts`, `src/ts/iris.ts`, `src/ts/iris/irisPersona.ts`.
  - `App.svelte:2` (drop `irisStore` from the import), `:151`, `:445-446` block.
  - `stores.svelte.ts:189-193` (`irisStore`).
  - `themePack/registries/popups.ts:28`: drop both files from `POPUPS_FILES`, which `popupsCriticalClosure.test.ts:78` pins, and the `IrisModal` comment mention (`:15`). Keep `modal-iris` in PARTS/REACH as a retired name (O5).
  - Optionally `docs/design/THEMING.md:69`, which names IrisModal.
- B2 chat button.
  - `ChatShell.svelte:1167`: `iris = irisEnabled === true && utilityVisible(...) ? () => { void openChatSideChat() } : null`. Keep `sideChat` as it is. Drop `irisPersona=`. Drop imports `:8` `irisStore` and `:28`.
  - `ShellFloatingButtons.svelte:8,10,11,29`: drop the `irisPersona` prop and import. The label becomes `sideChat ? language.utility.sideChatOpen : language.iris.open`.
- B3 settings. Remove `acc.irisPersona` (`accessibilitySettingsData.ts:251-267`), `acc.irisDeleteAll` (`:284-291`), the `irisPersonaOf` import (`:8`) and the layout entries (`inputShellSettingsData.ts:88,91`). Keep the `Database.assistantPersona` field, and reword its doc (`database.svelte.ts:1084-1087`) to "no reader; carried in `.rtb`, deleted from `.bin`" (`backuplocal.ts:393` unchanged).
- B4 fresh start (MC-15611).
  - In `SideChatLayer.svelte`, `startFresh` (`:197-207`) uses `openKey` instead of `offerFreshFor`. The full-row offer shows only when `sameKey(offerFreshFor, openKey)` (`:377`), so the two are equal there.
  - Add an outlined `Button` with `language.utility.sideChatStartFresh` (existing key, `en.ts:6596`; no new key) at the end of the header's assistant row (`:313-334`). It shows in both views, because the header sits outside the theme branch.
  - `data-testid="side-chat-fresh-start"`, no `data-part`: the other header controls carry none, and `SIDE_CHAT_PARTS` stays exact (`SideChatLayer.svelte.test.ts:233`).
  - `disabled={busy || openKey === null || assistantId === null}`. This follows the `pickAssistant` precedent (`:212`). The engine still asks the discard question for a running or unsaved chat (`utilityConversation.svelte.ts:2819-2821,3007`).
  - Keep the full-row button (`:380`). The earlier record is never touched (`startFreshSideChat` doc, `:2998-3002`).
- B5 test edits. Tests that only mock deleted modules are edited.
  - The 13 `src/App.*.svelte.test.ts` (sizing Q2 list): drop the `IrisModal` mock and `irisStore`.
  - `Studio.mobileGui.svelte.test.ts:54,85`, `v3MutationObserver.test.ts:76`.
  - `ChatShell.irisHandle.svelte.test.ts`:
    - Remove `irisStore` and `assistantPersona` from the store mock.
    - Delete U6 (`:127-136`) and the old-sheet click (`:138-145`).
    - Rewrite `:160-166` as E8-T4.
  - `ShellFloatingButtons.svelte.test.ts`: delete U5 (`:76-89`) and drop `irisPersona` from T20 (`:90-101`).
  - `ChatShell.layoutStacking.test.ts:288-298`: drop both T6 cases on the deleted files.
  - `layout.irisTopOverlap.test.ts:25-32`: drop the case, keep the scrubber case.
  - `OverlayBack.svelte.test.ts`: drop the Iris surface (`:28,39,94,108,117,184-187,234,368-390`).
  - `keyListenersUnderAlert.svelte.test.ts`: drop the IrisModal case.
  - `appOverlayOrder.test.ts:36-41`, `overlayColourRoles.test.ts:80` (`loadIrisModal()`), `irisChromeTokens.test.ts:35,45`.
  - `irisListGraph.test.ts:15` and `irisScriptGraph.test.ts:16,27`: drop IrisSheet. Add `src/lib/Utility/IrisTurnCards.svelte` as the entry only if it passes on base as a diagnostic, else report.
  - IrisCard type imports from `irisSession` in `IrisListChangeRows|IrisProposalCard|IrisProposalCard.persona|IrisScriptChanges .svelte.test.ts` move to `src/ts/iris/irisCardView`.
  - `irisSettingsRows.test.ts:50-109`: E8-T9.
  - `ShellSettingRow.hintDescribes.svelte.test.ts:33,41,62`: use another hinted check row (e.g. `acc.irisHigherLimits`).
  - Delete: `IrisModal.{auxModel,i18n,ime,parts,request}.svelte.test.ts`, `IrisSheet.svelte.test.ts`, `IrisSheet.persona.svelte.test.ts`, `irisListPin.test.ts`, `irisSession.svelte.test.ts`, `irisSessionTarget.svelte.test.ts`, `irisScriptSession.svelte.test.ts`, `irisPluginModel.svelte.test.ts`, `irisPluginSend.svelte.test.ts`, `irisPrompt.test.ts`, `irisPromptGolden.test.ts` (inline goldens), `irisPersona.test.ts` (its sha moves in A1), `SettingSelect.irisPersona.svelte.test.ts`.

### Stage C (en.ts by the coder, the 7 locales by the translator, MC-058)
- Remove these keys from all 8 files:
  - `iris.*` (31): assistantTyping, assistantResetConfirm, assistantResetConfirmGeneral, assistantCloseDiscardConfirm, assistantLoadFailed, assistantSaveFailed, assistantOpen, unsupportedModel, pluginModelNoTools, closeBacklog, viewBacklog, dialogueLoading, dialogueAriaLabel, typing, waitingForReply, typeMessage, advanceDialogue, modelLine, resetConfirm, resetConfirmGeneral, closeDiscardConfirm, deleteAllConfirm, deleteAllFailed, loadFailed, saveFailed, continue, proposalApplied, proposalAppliedStudioOff, proposalStale, proposalWrongCharacter, proposalPartialStudioOff.
  - Top level (5): settingsShellInputIrisPersona, …PersonaHint, …PersonaIris, …PersonaPlain, settingsShellInputIrisDeleteAll (`en.ts:329-332,340`).
  - `errors.irisLlmFailed` (`en.ts:975`) and `uiCommon.send`. Both are read only by deleted files.
- Count: 38. Method: `git grep` of `iris.<key>` (plus a quoted-key pass) over non-test `src` outside `src/lang` and outside the deleted files. A pass for `language.iris[`, `.iris as`, `= language.iris` and `uiCommon[` found no dynamic lookup in production; the only aliases are test spreads (`irisApplyTarget|irisListApply|irisListProposal` tests). COMPLETE for these queries.
- Kept: `iris.open` (the handle label), `proposalTitle`/`assistantProposalTitle` (IrisProposalCard), `introText`, `introTip`, `assistantIntroText`, `assistantIntroTip` and `assistantName` (the kept `irisDialogue.ts` still reads them, so MC-15612 removes nothing more; see O6), `novelView`, `chatView`, `limits` and `errors.toolLoopLimit`.
- Edit `src/lang/irisAssistantKeys.test.ts:13-29`: 5 iris keys remain, SLOTS drops resetConfirm and saveFailed, and the count is 5.
- The coder greps `*.test.*` for each removed key and edits each hit.

## Expected files
- Deleted (source 6, tests 19): as listed in B1 and B5.
- New: `builtinIrisVoice.ts` and its test.
- Edited (source): `builtinIris.ts`, `irisDialogue.ts`, `IrisProposalCard.svelte`, `irisclient.ts`, `irisImport.ts`, `bootstrap.ts` (comment only), `App.svelte`, `stores.svelte.ts`, `registries/popups.ts`, `ChatShell.svelte`, `ShellFloatingButtons.svelte`, `accessibilitySettingsData.ts`, `inputShellSettingsData.ts`, `database.svelte.ts` (comment), `SideChatLayer.svelte`, 8 `src/lang/*.ts`. Optional: `docs/design/THEMING.md`, and `IrisLimitsSetting.svelte` if O1(b) is chosen.
- Edited (tests): about 40, named in A1-A4 and B5.

## Invariants and compatibility
- MC-350 and I5: no code after E8 writes `iris_dialogues` except the `.rtb` side restore and sync. The pass reads with `readBucketForImport` only. Delete-all goes.
- Upstream `.bin`: unchanged. `assistantPersona`, `irisEnabled`, `irisHistoryImports` and the Iris limits are still deleted. The `irisHistory` leave-out kind still names the buckets, which stay in place after import.
- `.rtb`: `side.iris` and `assistantPersona` are carried as before (`rtbPersonaRoundTrip`, `settingsExcludesPersona`).
- MC-175/MC-223: nothing upstream-visible changes.
- I2: the capability rows are unchanged. I1: no write path is added.
- Theme packs (MC-3638): no new guard or part. One existing part name is retained (O5).
- MC-697: no rewrite. This is a deletion plus three small edits.

## Acceptance scenarios
- S1: a page with buckets boots once with the committed switch: each readable bucket becomes one Iris history and the store is unchanged. A second boot imports nothing.
- S2: the toggle with the committed switch imports with no reboot.
- S3: with Utility unavailable, nothing is read, nothing is written and nothing is imported.
- S4: Iris on and `utilityVisible` false: no chat button.
- S5: `utilityVisible` true: the button opens the side chat. Iris off: no button.
- S6: a non-full side chat offers the fresh start in the header. Using it opens an empty chat for the same key and assistant. The earlier record is unchanged and listed. After a send both exist, and the newest is the side chat.
- S7: the full-chat offer still works.
- S8: the built-in voice text is byte-identical.
- S9: Settings shows no persona row and no delete-all row.
- S10: the `.bin` leave-out still names Iris history after the import.
- S11: the full `.rtb` carries `side.iris` byte-identically.
- S12: the Iris client never reaches RisuAccess.
- S13: locale parity holds.

## Required tests
Pre-fix base for R rows: 80d9e0dca. Every R row is DESIGNED, NOT DEMONSTRATED. Coders run each new R case on the base (a scratch copy with only the test file changed) and record the assertion failure.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| E8-T1 | S1: no override; `irisImportAtBoot()` gives `{kind:'done',imported:1}` and a second call gives `imported:0`; forage calls hold no setItem/removeItem/clear; one conversation with `importedFrom` | R | `{kind:'off',imported:0}` fails `toMatchObject` | `irisImport.test.ts` forage double, `bucket()` helper |
| E8-T2 | S2: no override; `irisToggled(true)` imports both keys | R | `waitFor(importedKeys)` sees `[]` | `irisImportTrigger` buckets via `saveIrisLines` (the real producer) |
| E8-T3 | S3: no override, `h.available=false`: no forage call, DB unchanged, no notice | C, passes before and after | - | `irisImport.test.ts` |
| E8-T4 | S4: Iris on, transport not desktop: `captured.buttons.iris` is null and no `chat-iris-handle` | R | the old-sheet opener is passed and the handle renders, so `toBeNull` fails | `ChatShell.irisHandle` |
| E8-T5 | S5: the existing T20 first case plus the Iris-off half | C, passes before and after | - | same |
| E8-T6 | S6: `openSaved([pair('s1',X,'a1','hi')],'s1')`; header `side-chat-fresh-start` exists and is enabled; click; new `conversationId`, key X, assistant a1, 0 turns; `getSavedConversation('s1')` JSON unchanged and `s1` in `readableConversations()` (the History source [U: the History list reader name]); send, then both saved and `findSideChat(X,'a1')` is the new one | R | `byTestId(...,'side-chat-fresh-start')` is null, so `not.toBeNull` fails | `SideChatLayer.svelte.test.ts` helpers |
| E8-T7 | S7: T13 (`:430-451`) unchanged | C, passes before and after | - | existing |
| E8-T8 | S8: sha256 of `BUILTIN_IRIS_PERSONA` equals the pinned value; no `RisuAI` | C, passes before (old file) and after | - | none |
| E8-T9 | S9: `acc.irisPersona` and `acc.irisDeleteAll` are absent from the items and the layout; order is irisEnabled, irisLimits, irisHigherLimits | R | the rows exist | `irisSettingsRows.test.ts` |
| E8-T10 | S10: after an import pass, a `.bin` export's leave-out still lists `irisHistory` and the bucket bytes are unchanged | C, passes before (override on) and after | - | `exportIrisHistory.svelte.test.ts` harness (T-BIN-R) [U: whether to host it in `rtbIrisHistoryImports`] |
| E8-T11 | S11: a full `.rtb` of a page with two buckets and one `unreadable:` key restores the three keys byte-identically; a pass afterwards leaves them unchanged | C, passes before and after | - | the real `.rtb` writer (MC-329) as in `rtbIrisHistoryImports.test.ts` T6c/T26 |
| E8-T12 | S12a: non-app-data `callTool('risu-get-character-info', …)` refuses and the `RisuAccessClient.prototype.callTool` spy is never called | R | base reaches RisuAccess, so the spy is called | `irisClient.test.ts` registered loop |
| E8-T13 | S12b: `hybridAppDataRun.svelte.test.ts:214` and irisClient B5 | C, passes before and after | - | existing |
| E8-T14 | S13: `localeParity`, `irisAssistantKeys` | C | - | - |
| E8-T15 | `popupsCriticalClosure` pinned files; `SIDE_CHAT_PARTS` exact | C | - | - |
| E8-D1 | `pnpm check` 0 errors; `git grep -E "IrisModal\|IrisSheet\|irisSession\|irisStore\|irisPersonaOf\|irisToolList\|ts/iris'" src` shows only kept comments | D | - | - |

## Mutants to kill
Run in scratch copies outside the repo. Per the project memory, use `node vitest.mjs`, not pnpm, in junction copies.

| id | mutant | must fail |
|---|---|---|
| M1 | leave `IRIS_IMPORT_ENABLED = false` | E8-T1, E8-T2 |
| M2 | pass a no-op opener when `!utilityVisible` | E8-T4 |
| M3 | drop the `irisEnabled` test from the `iris=` expression | E8-T5 |
| M4 | render the header button only when `offerFreshFor !== null` | E8-T6 |
| M5 | header calls `openSideChat` instead of `startFreshSideChat` | E8-T6 |
| M6 | `startFresh` keeps `offerFreshFor` as its key | E8-T6 |
| M7 | `deleteConversation(previousId)` after a fresh start | E8-T6 |
| M8 | change one byte of the leaf text | E8-T8 |
| M9 | `BUILTIN_IRIS_PERSONA` without `RISUTANIUM_SITUATION` | E8-T8 |
| M10 | keep the `acc.irisDeleteAll` row with a stub | E8-T9 |
| M11 | restore the RisuAccess read branch | E8-T12 |
| M12 | `gate()` without `!utilityAvailable()` | E8-T3 and existing T15 |
| M13 | the pass writes `setItem(key, lines)` after creating | E8-T1 and existing E7 T1 |

## Suites to run
- `src/ts/iris/**` (the whole folder).
- `src/ts/process/mcp/tests/{irisClient,irisGate,toolCapability,toolPermission}.test.ts`.
- `src/ts/process/utility/tests/{hybridAppDataRun,sideChatSend,sideChatTarget}*`.
- `src/ts/process/utility/assistants/tests/**`, `src/ts/process/tests/builtinIrisPlugin.svelte.test.ts`.
- `src/lib/SideChat/tests/**`, `src/lib/Utility/tests/{sideChatEntries,UtilityScreen.sideChat}*`.
- `src/lib/ChatShell/{ChatShell.irisHandle,ShellFloatingButtons,ChatShell.layoutStacking,layout.irisTopOverlap}*`. Note: `ChatShell.headerKeyboard` times out locally on base too (UI-1 handoff `:21`).
- `src/lib/Others/{OverlayBack,IrisProposalCard*,IrisListChangeRows,IrisScriptChanges,irisChromeTokens}*`, `src/lib/{appOverlayOrder,keyListenersUnderAlert}*`, `src/lib/Studio/Studio.mobileGui*`.
- The 13 `src/App.*.svelte.test.ts`.
- `src/ts/setting/**`, `src/lib/SettingsShell/ShellSettingRow.hintDescribes*`.
- `src/ts/themePack/**`, including `managerParts`, `packEffects`, `overlayVocabulary`, `overlayColourRoles` and `popupsCriticalClosure`.
- `src/ts/drive/tests/{exportIrisHistory,binLeaveOut}*`, `src/ts/drive/tests/rtb/{rtbIrisHistoryImports,rtbPersonaRoundTrip,settingsExcludesPersona,settingsExcludesIrisHistoryImports,sideStores,rtbBuiltinIrisRestore}*`.
- `src/ts/plugins/apiV3/v3MutationObserver.test.ts`, `src/ts/productNameSource.test.ts`, `src/lang/**`.
- All 38 `src/ts/bootstrap.*.test.ts`: no boot test mocks `irisImport`, and the boot pass now runs where a test's page passes the gate (`bootstrap.ts:668-671`).
- Then `pnpm check` (8 GB heap).

## Persisted-format failure scenarios
- F1, stored history lost or overwritten: the pass reads only (E7 T1, E8-T1 without setItem). Delete-all goes (E8-T9). `clearIrisStore` keeps no production caller (O4).
- F2, a partial import: E7 T3/T12, run unchanged.
- F3, import on a page without Utility: E8-T3 plus E7 T15.
- F4, repeated import: E8-T1 second boot, E7 T4, and T26 after a restore.
- F5, a bucket that becomes unreachable: over-limit buckets wait with a notice and stay in `iris_dialogues` and `.rtb` (sizing Q6). Not a loss.
- F6, a downgrade from E8 to an older build: out of scope (MC-350 is forward only).

## Device rows
Note 9, playground rules, synthetic data, device-runner subagent. Mock provider per `docs/workflow/live-checks.md`.
- E8-N1, upgrade import:
  1. `pm clear`.
  2. Install a build from before the UI-1 merge (#2647), where the chat button still opens the old sheet. [U: exact SHA; same signing key for an in-place `adb install -r`.]
  3. Create "Test Rin" and turn Iris on. Point the OtherAx model at the mock. Open Test Rin's chat, tap the Iris button, send "hello rin" and close.
  4. Install the E8 APK in place and launch.
  5. History shows one Iris history for Test Rin. Open it: the lines are there.
  6. Force-stop and relaunch. Still exactly one.
  7. Settings: no "Assistant personality" row and no "Delete all Iris conversations" row.
- E8-N2, fresh start at 360 dp:
  1. Test Rin's chat, Iris button, side chat. Send one message.
  2. The header shows "Start a fresh side chat" with no horizontal scroll.
  3. Tap it: an empty chat opens. Send.
  4. History lists both. Open the older one: it carries the "earlier" marker.
  5. Repeat in the novel view.
- E8-P1 (PC, CDP): a hosted page from the scratch prod server (:6011) with Iris on shows no Iris button. The synthetic desktop profile shows it.
- Owed rows that can share the run:
  - UI-1: the Note 9 layer and novel view row (`Agents/stages/2647/STAGE_HANDOFF.md:25`).
  - UI-2: D1-D5 (`Agents/stages/2648/PLAN-r1.md:183-191`) and D6 (`PLAN.md:140`). Fixture: Test Rin and Test Nova.
  - UI-1 D1 desktop timing with 500 side chats is a soft bar.

## Risks and trade-offs
- The boot tests may see a real pass. They must all run.
- `toolCapability` "listed > 40" with `hybridIrisTools` [U]. RisuAccess alone lists about 30 tools.
- Two identical "Start a fresh side chat" buttons show while the chat is full (accepted; it saves a test and parts edit).
- Vitest may reject `vi.mock` of a deleted path [U]. B5 removes those lines anyway.
- The old Iris history stays inaccessible on pages without Utility until #2786.

## Rewrite alternative
Not required.

## Premises
- REOPENED: the persona text is still in `iris.ts`; `builtinIris.ts:1,13` imports it.
- REOPENED: the `IrisPersona` users (grep above).
- REOPENED: the handle expression (`ChatShell.svelte:1167`) and the `utilityVisible` definition (`utilityGate.ts:12-14`).
- REOPENED: the `startFreshSideChat` semantics (`:2998-3021`).
- REOPENED: the switch, its triggers and the T8 assert (`irisImport.ts:26-37`, `bootstrap.ts:668-671`, `builtinIrisReconcile.ts:104-110`).
- REOPENED: the irisclient wiring (`:18-27`, `:91-120`, `:309-326`).
- REOPENED: the settings rows and the layout.
- REOPENED: the popups census pin.
- REOPENED: the locale readers (counts above).
- REOPENED: `irisToolRounds` has no run reader (`maxRounds` is set only in `irisSession.svelte.ts:316` and from `readToolRounds` in `utilityConversation.svelte.ts:2072`).
- INHERITED FROM SIZING: the 13 App test list, the `assistantPersona` `.bin`/`.rtb` handling (Q3), the KEEP-list independence (Q4) and the E7 test map (Q5).

## Open items
- O1 OPEN PRODUCT QUESTION. "Tool rounds per reply" (`irisToolRounds`) controls nothing after E8. Proposed decision Kind: product ruling. Options:
  - (a) Hide that field in `IrisLimitsSetting.svelte` and reword `settingsShellInputIrisLimitsHint`. Keep the stored field. Include in this PR. Recommended.
  - (b) Built-in Iris side chats use `readIrisToolRounds`.
  - (c) Not in this ticket, build later.
  - Only step O1 waits on the answer.
- O2 Copy accuracy (privacy). `settingsShellInputIrisHint` (`en.ts:328`) and `help.irisPrivacy` (`:1457`) still describe the Iris button's chat using the OtherAx model. Recommended: reword both in this PR to "Shows an Iris button in the new chat screen (preview) that opens a side chat, and adds Iris to your assistants. Iris can read your characters, chats, modules and presets. What it reads is sent to the model of Iris's preset." The translator rewrites the 7 locales.
- O3 `boundCopy` loses its only caller (`irisclient.ts:119`). Decision 1 keeps it. Recommended: delete it as dead code; orchestrator's call.
- O4 `clearIrisStore` (`irisDialogue.ts:175`) loses its only production caller. Recommended: delete it so nothing can clear the old store (MC-14719). `irisDialogue.test.ts` is edited. Orchestrator's call.
- O5 Keep `modal-iris` in `POPUPS_PARTS`/`POPUPS_REACH` as a retired name, so an installed pack that names it still validates (`scope.ts:243`; precedent `home-tokens.css:130`). The alternative is removal plus `overlayVocabulary.test.ts:36,103` edits.
- O6 The intro/name keys stay because the kept `irisDialogue.ts` reads them. Dropping `buildIntroDialogue`/`irisSpeakerLabel` would remove 5 more keys, but it touches the `loadIrisBucket` KEEP. Not recommended.
- Routing: opus-reviewer for Gate 1 and Gate 2 (changed contract: persisted write trigger on; failure scenarios F1-F4).
- Artifacts: this file only.

## Orchestrator dispositions of the open items (2026-12-23)
- O1: maintainer ruled option (a), MC-15613 (product ruling): hide the "Tool rounds per reply" field and reword the limits hint in this PR; the stored field stays.
- O2: maintainer ruled "reword in this PR", MC-15614 (product ruling); wording per ui-copy, translator for 7 locales.
- O3: delete `boundCopy` as dead code (orchestrator call).
- O4: delete `clearIrisStore` so nothing can clear the old store (orchestrator call; MC-14719 keeps stored history).
- O5: keep `modal-iris` as a retired name in the popups registry (orchestrator call).
- O6: keep the intro/name keys and helpers read by `irisDialogue.ts` (orchestrator call).
