# UI copy inventory, E6S (short labels) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` 990781443. This page records the dispositions of the 4130 paths of class E6S (the short labels of class E6) that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-key codes and the detail of every pair that is not Kept are in [the key report](ui-copy-coverage-e6s-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md); the long-text part of class E6 is on [its own page](ui-copy-coverage-e6l.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2022 or named in the key reports of the earlier classes (E4/E5, E2, E3, E6L and E7), and the three `pickedAssetLimit` strings that #2003 owns. Class E6S is every key of class E6 whose English is a short label, tooltip or message.
2. Sharded the rest by flow (about 110 paths each, 37 shards). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Two merged adversarial lenses (call-site truth and meaning; length, accessibility, register and terminology) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit, and the locales were then aligned with the new English and the Needs review pairs re-judged against the English as it stands by a follow-up pass (translator, two lenses, arbiter).
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged (lists the translators had returned untyped were restored from the base by a script), `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and only those listed under "No call site" have no reference at all (a key that the code names but no screen shows stays under Needs review with the reason "Not rendered"). Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632). The key report lists a Kept pair by its code only; the reviewers' one-line reasons for Kept pairs (nearly always "matches the English") are not reproduced.

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 4117 | 96 | 3971 | 16 | 34 |
| ja | 4118 | 84 | 3977 | 23 | 34 |
| cn | 4120 | 162 | 3901 | 23 | 34 |
| zh-Hant | 4115 | 113 | 3948 | 20 | 34 |
| de | 4122 | 112 | 3871 | 105 | 34 |
| es | 4115 | 115 | 3941 | 25 | 34 |
| vi | 4120 | 176 | 3878 | 32 | 34 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13 and 2026-12-14)

59 English strings changed after the maintainer approved the list (56 in three dialogs; after Gate 2 found that three of them were not true on every screen or were ambiguous, and that one more label did not name its stage, a fourth dialog approved replacement English for the three and the two additional strings; after Gate 2 round 2 a fifth dialog on 2026-12-14 replaced four and added one more, and after round 3 a sixth replaced one of them again, each with its exact English in the question); the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `autoContinueMinTokens` | 'Target Tokens' reads as a goal; it is a minimum reply length. | Minimum Reply Tokens (Auto Continue) |
| `fixedChatTextarea` | Parenthetical says unchecking changes Shift+Enter to send | Fixed at the bottom of the chat window |
| `loreStatusRemoteOff` | 'Lore Plus' named the wrong feature (it is LoreBook+). The text still says online embedding models are 'not supported yet'; that state is not reachable from th... | Keywords only: online embedding models aren't supported by LoreBook+ yet. |
| `modelGridCouldNotLoad` | 'Check your API key' asserts a cause the app does not know | Could not load model list. |
| `nanoGPTRenewsLabel` | 'Renews:' precedes currentPeriodEnd even when cancelAtPeriodEnd is set. | Current period ends: |
| `pluginImportNothing` | Says there is no plugin data, but the offers also show it after a failed read or unusable thumbnail. | Nothing was imported. |
| `sbRaw` | Toggle keeps 'Show parsed text' in both states; 'Raw text' (first approval) could be read as the unparsed source, but the pressed state shows the evaluated out... | Plain text |
| `settingsShellInputLongPressEditHint` | 'a long press on a message' misdescribes the trigger. | On touch devices, a long press in a text field opens the editor window |
| `store2Boot.recoveryResultTitle` | 'This step did not finish' conflicts with bodies saying the step did not start. | This step could not be completed |
| `studioHistoryStepDropped` | 'Undo moved past' is wrong when Redo reaches the branch. | That step can no longer be replayed here and was removed from history. |
| `studioLoreImportNone` | With skipped>0 it says the file has no entries beside a sub-line saying items were skipped. | No lorebook entries were added. |
| `successExport` | 'Download directory' is false for exports where the user picks the save location. | Exported and saved |
| `triggerDesc.v2SpliceArrayVarDesc` | 'as {{start}} value' reads as an ordinal; start is an index. | Add {{value}} to array variable {{var}} at index {{start}} |
| `usageStats.priceSource` | The footnote said the catalog prices apply only while automatic model list updates are on; saved or refreshed catalog data prices usage whatever that setting s... | Prices come from the downloaded model data (LiteLLM and OpenRouter), or from a price you set. |
| `utility.history.needsNewer` | States newer app needed though readOnlyReason also trips on malformed records | Can't be resumed in this version of the app |
| `utility.library.page.frontmatter.frontmatter-field-type` | Also fires when name or description is missing | The name or description in the header of SKILL.md is missing or isn't text. |
| `utility.library.sheet.needsNewer` | Claims newer app needed for every unreadable entry | This library entry can't be read. |
| `utility.servers.editor.lanNotSaved` | 'Allowed until the app restarts' is false after turning local network access off. | The change applies until the app restarts. The setting could not be saved. |
| `alertComp.bytes` | Unit 'Bytes' for a JSON string length | characters |
| `chatShellReplyFinished` | 'finished' implies a completed reply; also announced after Stop or error. | Reply ended |
| `chatShellReplyInProgress` | Tooltip 'Writing the reply' misstates the reason for non-streaming disabled states. | Unavailable while a reply is in progress |
| `chatShellTogglesChangedState` | Filter shows only toggles that are on. | Show only toggles that are on or changed for this chat |
| `chroMemoryItems` | 'Recalled' with a count includes shadow-mode items not added to the prompt; 'Items found' (first approval) counts only the picked items, so it contradicts 'N f... | Items picked |
| `chroMemoryLastBuild` | Label contradicts value 'None on the last send'. | Full build cause |
| `connectionsNameDuplicate` | Note does not say the name was applied. | Name saved. Another connection already has this name. |
| `importNotCardFile` | Asserts 'not a character card' on size-limit path where only size was checked | This file can't be imported as a character card. |
| `ltMacroRows.random` | 'Pick randomly' fits only the with-argument form | Random number or pick |
| `nativeReplyInterrupted` | 'when the app closed' asserts a cause the record does not prove. | {name}'s reply was cut off |
| `noWaitForTranslate` | Ungrammatical; omits DeepLX-only scope and that it skips the pacing delay. | Don't wait between DeepLX translation requests |
| `outputImageModal` | 'Output Image Modal' is jargon and does not say what it does. | Image output |
| `patternTaskToastsLabel` | 'Running tasks' is inexact; the region also holds finished or failed task toasts. | Tasks |
| `playground.videoNoDuration` | Says the video has no duration; code only knows duration was NaN. | Couldn't read this video's duration |
| `pluginProviderNotFound` | 'Unknown plugin' asserts a cause; the provider may be disabled or not loaded. | Plugin not available. Change the model or enable the corresponding plugin. |
| `pluginsPage.accessIpc` | 'talks with N plugins' states activity; the app only knows N are permitted. | + can talk with {count} other plugin(s) |
| `pluginsPage.resultAllCurrent` | 'All up to date' covers plugins that are not checked (no update URL). | No updates found |
| `promptInfoEmptyToggle` | 'currently active' implies present state; data is a snapshot. | No custom toggles were active for this message. |
| `settingsShellDataRestoreFileHint` | 'replaces the data in this app' overclaims for settings-only .rtb | A .bin or .rtb file. It replaces the matching data in this app. |
| `settingsShellDataScopeFull` | 'Everything' overclaims for .bin | Full backup |
| `settingsShellHkActions.persona` | 'Change persona' overclaims | Persona list |
| `settingsShellHkActions.toggleLog` | 'Toggle log' vague; key opens request log | Request log |
| `settingsShellInputMenuHypaHint` | Says it adds an item, but the item appears only while a memory system is on. | Adds an item that opens the memory summary window when a memory system is on |
| `settingsShellPersonaImportBad` | Singular 'This file' is shown when several files were picked and none held persona data. | No persona data found |
| `studioBannerNoLocks` | States a cause (not a secure connection) the code does not know. | History can't be saved on this page. |
| `studioFormLoading` | Says 'history' but also shown while forms and the asset list load. | Loading… |
| `studioPresetNotUsed` | 'yet' implies planned support | Not used by this version. |
| `studioStepRestorePoint` | Reads as the point itself being restored; the step restores some fields from it | Restored from a restore point |
| `triggerDesc.v2GetLorebookByIndex` | 'Get lorebook' does not say it fetches by index and duplicates the deprecated label. | Get lorebook by index |
| `triggerDesc.v2Impersonate` | 'Send chat' overclaims; effect only appends a message | Add chat message |
| `triggerDesc.v2ImpersonateDesc` | 'Send chat as role' overclaims | Add chat message as {{role}} with {{value}} |
| `trimStartNewChat` | 'Trim' implies cutting existing messages | Omit the "Start a new chat" marker from the prompt |
| `usageStats.priceInvalid` | 'a number of 0 or more' looser than the validator | Enter a decimal number of 0 or more, with at most 12 digits before and after the decimal point. |
| `utility.history.workspaceGone` | 'was deleted' asserts a cause | Its workspace no longer exists, so it can only be opened to read. |
| `utility.hooks.presets.no-key-send.description` | 'contains' overstates heuristic detection | Blocks a message that looks like it contains an API key or a private key. |
| `utility.hooks.presets.read-only.name` | 'Read-only workspace' implies a guarantee; the preset denies only the workspace file tools, not linked-folder or internal file tools, so the name keeps the wor... | Block workspace file changes |
| `utility.interruptedMarker` | States 'interrupted' as cause | No reply was received. Send a message to try again. |
| `utility.servers.sheet.needsNewer` | Shown for any non-duplicate unreadable entry, so 'newer version' asserts an unknown cause. | Can't be read by this version of the app |
| `utility.hooks.presets.read-only.description` | The description gave no scope, then said linked-folder files are not covered at all; the instruction-write deny also blocks instruction files such as AGENTS.md... | Adds deny rules for tools that write, delete or overwrite workspace files, and a rule that tells the assistant. In a linked folder, only instruction files such as AGENTS.md are covered. You can remov... |
| `dynamicAssetsEditDisplay` | The setting applies dynamic assets to the Modify Display stage only (help text and code); the label said 'Display' (Gate 2) | Use Dynamic Assets in Modify Display |
| `triggerEffImperson` | 'Send chat' implies something is sent to the model; the effect only adds a message to the chat, as the V2 effect it mirrors (v2Impersonate, renamed 'Add chat m... | Add chat message |

A cell is shortened with "..." where it is long. The full English of every row is in the last section.

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `SuperMemory` | Key name only; displayed product name is correct and used consistently across tests. No user-visible defect. |
| `TriggerDivToVar` | Ambiguous but follows the sibling '<op> ... Variable' pattern (Subtract from Variable also means var -= value). Changing one option breaks parity; wording nit, not false. Also listed under Needs review; the reason is in that table. |
| `activationProbability` | Short field label; context (lorebook entry, next to activation controls) supplies the meaning. Effective as is. |
| `active` | The string 'Active' is correct for the other callers; the positional rule is a caller behavior, not an English defect. Flag AlertComp.svelte:1017 to the integrator, not a key change. |
| `alerts.toolAuditUnwritable` | Text is true for the case the app knows (a write failed). Adding later-entry or remedy text would be new, unverified caveats; keep. Also listed under Needs review; the reason is in that table. |
| `alerts.wavespeedModelsLoaded` | Plural defect (MC-5631): call site has the count, so a plural branch at the caller is the proper fix. English-only stopgap: count-neutral wording, true for 0, 1 and many. |
| `askReRollAutoSuggestions` | Confirm body should be a question, in sentence case (MC-5630) and with the same verb as the button ('Regenerate'). Wording issue only; no consequence is lost. Also listed under Needs review; the reason is in that table. |
| `askRemoval` | Terse and title-case. Verb 'remove' matches the confirm text. Optional wording fix; checkbox label stays short. |
| `assetMaxDifference` | Label is vague and reads as a size difference. 'Asset name match tolerance' names the real behavior in sentence case. Also listed under Needs review; the reason is in that table. |
| `backupTaskParametersReplacedBlock` | 'Preset / task / replaced block' already reads as the task's block being replaced; proposal is clumsy, pinned by three tests and seven locales, so taste-level churn. |
| `authorNote` | Case difference between a label and a help string is not a defect. Normalizing falls under MC-5630 only when the area is otherwise edited. |
| `autoTranslateCachedOnly` | The adjacent help text covers the meaning. The LLM condition is a precondition, not a label requirement. Wording nit. |
| `axModelsDef` | Terminology nit on an accordion title with the selectors visible beneath it. No false statement or lost consequence. |
| `backupNounInlays` | Established app term next to a descriptive step label; effective. |
| `banCharacterset` | One-word typo of 'character set' in a title with its controls beneath. Wording nit, no false claim. |
| `botSettingAtStart` | Grammar nit. The meaning (open the bot menu at launch) is recoverable and nothing false is stated. |
| `bulkEnabling` | A settings toggle label naming the feature is conventional. The button's own label states its action. Adding explanation would be new help text. |
| `cardUpdate.disabledFormat` | Reader sees it under the section name; the antecedent is the adjacent label. Also pairs with disabledNoRisuSettings, which is similarly self-contained there. |
| `cardUpdate.flagNote` | Terse but placed beside the section checkbox; adding 'which the update replaces' would add a consequence wording the app does not state elsewhere. Wording nit. Also listed under Needs review; the reason is in that table. |
| `cbsDeprecated` | Short problem label in a checker list; the app has no replacement data to name. Terse, consistent with neighbors. |
| `charBulkSkipFolder` | Under a 'Skipped' header the category noun reads as the reason. Terse but true and unambiguous. |
| `charBulkSkipGroup` | Same shared category-noun pattern as folder/restricted; true for every path, wording nit. |
| `charBulkSkipRestricted` | 'restricted' is accurate for a private-license card; a more specific word would claim the creator's intent. Nit. |
| `charLogDup` | Parallel with Imported and Created, which describe how this card came to exist. Reads correctly in context. |
| `charLogEmpty` | Edge case only; the app cannot distinguish the cases. 'No changes recorded.' would be equally unprovable. Wording nit. |
| `chatShellNoSavedReplies` | The hint appears only when pulling past the last alternative, so 'No more saved replies' is true. Gesture traced. Also listed under Needs review; the reason is in that table. |
| `chatShellSearchThisCharacterChats` | Claim is false: chat hits are the selected character's chats, so the heading is accurate. Characters group is separate (chatShellSearchCharacters). |
| `claudeCachingRetrival` | Label is not false, only vague and a long-standing upstream name; the misspelled key is internal. Rewording needs a two-key sync and the maintainer's call; the intent is inferred, not documented. Also listed under Needs review; the reason is in that table. |
| `connectionsAllAdded` | One key, two meanings. The list note is correct; the save error should say 'This service already has a connection.' Needs a new key plus caller change at :69; the existing key stays as is. Also listed under Needs review; the reason is in that table. |
| `connectionsChangeKey` | Heading wording nit: the input is labeled by the action that opened it; the Save button makes the effect clear. Would need a separate key for a neutral heading; not worth it. |
| `connectionsNotUsed` | The app knows every reference to these connection kinds, so 'not used anywhere' is true in practice. 'Used by 1 preset / custom model' neighbors are already specific; no change. Also listed under Needs review; the reason is in that table. |
| `connectionsTestOk` | Call site has the count, so MC-5631 applies: n=1 reads '1 models found'. Needs the key to become a function and the caller to change; connectionsTestOkPlain is unaffected. |
| `devTool.nonTextIncluded` | Wording nit under MC-5631. A proper plural branch needs a function-valued key, which is an en.ts and call-site change, so it is not a text fix. Leave it and list it in the PR body. |
| `devTool.thoughtsIncluded` | Same as nonTextIncluded: MC-5631 nit, and a plural branch requires a function-valued key. Leave it and list it in the PR body. |
| `disableAbove` | The direction is implicit, but the scissors icon and the 'Disable Message' sibling give context. Code does not show whether the chosen message itself is included, so 'this and earlier' would be an unverified claim. Product call; no edit. Also listed under Needs review; the reason is in that table. |
| `disableMessage` | A toggle with a static label is conventional. A state-aware label needs call-site changes, which are sonnet-coder scope. No English text fix. |
| `draftRevert` | 'Revert' is the established term and the banner next to it gives the context. The text is effective. KEEP. |
| `duplicatePluginFoundUpdateIt` | 'Duplicate plugin' versus 'update the existing plugin' implies a newer version replaces the old one. The text is adequate. The saved-values carry-over is not stated, and adding it would be new help text. KEEP. |
| `emotion` | The shared-key claim is wrong: the model label uses a different key. 'Emotion name' fits the character-config field. KEEP. |
| `emotionDecisionNoKey` | Both are true in their own context: the inline one states the remedy and the consequence, and the thrown one states the cause. The wording difference is not misleading. KEEP. Also listed under Needs review; the reason is in that table. |
| `enableBlockPartialEdit` | Unverified: I did not read the touch behavior of block editing. The label is inherited upstream text. A rewording would be speculation without it. KEEP and flag for the maintainer. |
| `flags` | English 'Flags' is true for both. A split is a locale-key design choice, not an English defect; proposing no English change. |
| `formatGroupInSingle` | The label is terse jargon but literally accurate: the group message format is applied in single chats. The suggested 'add character name' under-describes it, and the zh-Hant text overclaims. Also listed under Needs review; the reason is in that table. |
| `formating.globalNote` | Separate rows with distinct objects. The formating row already follows sentence case (MC-5630). The title-case top-level key is normalized when its own area is touched. |
| `groupPreviewNoSpeaker` | The preview runs the real member selection, so 'would reply' is a fair summary of this run. 'Right now' is mild; no false statement. Also listed under Needs review; the reason is in that table. |
| `homeLibraryAllTrashed` | In the home variant the line is only reachable when every listed character is trashed, so the message is true. The zero-character case shows the hero instead. Also listed under Needs review; the reason is in that table. |
| `hypaV3Modal.connectedMessageRoleLabel` | Every locale shows the English identifiers 'user' or 'char'. The fix is a role-name lookup at the caller, not an English string change; the possessive form is fine in English. Also listed under Needs review; the reason is in that table. |
| `hypaV3Modal.emptySelectedFirstMessageLabel` | A wording nit: the red styling already signals a warning. The tag costs nothing and removing it changes nothing the user needs to decide. |
| `hypaV3Modal.nextSummarizationNoMessagesFoundLabel` | Same as the sibling key: a style nit. The message ('No messages found') is true; the red inline text carries the severity. |
| `hypaV3Settings.queryChatCountLabel` | Terse, but the help icon next to it explains the meaning. A rewrite such as 'Messages used as search query' is a taste change. Also listed under Needs review; the reason is in that table. |
| `icon` | English 'Icon' fits each object. The key labels the bot preset icon only (the accordion in the bot settings and the Studio history label of the preset image); no avatar site reads it. cn now says 图标 there (the edit is in the table below). No English fault. |
| `importFromRealmDesc` | The count is a descriptive scale hint, not a call-site guarantee. Removing it is taste and needs edits in seven locales. Current text is effective. |
| `iris.proposalAppliedStudioOff` | Neutral text drops the Settings > Accessibility remedy for the common switch-off case, which studioOffPath.test and irisSession tests pin. Real fix is a caller split, not a copy edit. Also listed under Needs review; the reason is in that table. |
| `iconSize` | Slider sits in Display settings; 'Icon size' is the conventional term and avatar-only wording would be a taste change. Not misleading. Minor title-case nit only. |
| `importedCharacter` | Short label-style notice beside counters is effective and states the outcome. Only title-case nit; do not rewrite strings that are already effective. |
| `iris.codeUnchanged` | '1 unchanged lines' is a grammar nit in a diff gap marker. MC-5631 wants a plural branch, which needs a caller change; a count-after label works without one. |
| `languageNameMalaysian` | Language label should be Malay; a factual term fix, harmless. Key name stays. Recommended even though minor. |
| `languageNameUkranian` | Plain spelling typo in a visible label. Key name must stay unchanged; fix the value only. |
| `largePortrait` | A single zh-Hant claim. 'Portrait' as a persona display switch is understandable beside the portrait preview; ambiguity not shown. Leave. |
| `legacyMediaFindings` | Check has help text explaining the mode, and the name matches the db setting. Term is vague but the control is explained; wording nit only. |
| `lorePlus` | The label is the product name and is itself fine. The inconsistency lives in loreStatusRemoteOff, handled there. Tests only say 'Lore Plus' in descriptions. |
| `ltMacroRows.pick` | Wording is unclear but not false; the macro name and sheet detail carry the meaning. Wording nit only. Also listed under Needs review; the reason is in that table. |
| `ltOpeningNote` | Shown directly beneath the title, so the referent is clear in context. Already effective. |
| `max` | Segment next to Low/Medium/High reads as the top level. Short conventional label, already effective. |
| `messageReplyRunning` | A status note shown only while running; on failure the state changes and the note is no longer shown. The promise is conditional on finishing, so not false. |
| `metaData` | Spelling nit; 'Metadata' is the usual term but the label is understood. Tests mention 'Meta Data' only in descriptions. |
| `modelDataStatusPartial` | Partial means a successful refresh with some failures, so previous data is the reasonable fallback. Sibling status lines have no final period either. |
| `newOAIHandle` | Vague but a one-line label cannot state three effects without misstating one; an advanced toggle with a legacy name. Flag, do not rewrite. |
| `noMessage` | Branch order excludes comments. The instruction applies to the empty chat slot; text is accurate there. Also listed under Needs review; the reason is in that table. |
| `openRouterSearchModel` | Only the key name is provider-specific, not user-visible. Rename belongs to a dead/naming ticket, not copy. |
| `openRouterSortAsc` | Conventional short sort-direction labels in a compact button row; understood in context. |
| `openRouterSortDesc` | Same as Asc; conventional compact label, pair must stay consistent. |
| `optAxModel` | Abbreviation is inconsistent but understandable beside siblings. If maintainer wants consistency, 'Auxiliary model' would fit, updating the 1580 hint and the duplicate literal. |
| `otherBots` | Legacy upstream name; page also holds TTS and image settings, so 'Auxiliary models' would be narrower and break cross-references. Not a defect worth changing. |
| `parkedReplySaveTxt` | Failure text names the action, not the failure. Not fixable in the string: the button needs the label. Caller needs a new failure key (for example parkedReplySaveFailed: "Couldn't save the file") in all locales. |
| `partialEdit.matchesFound` | Real structural limit but the one-match case is probably unreachable and locales read acceptably. Fix needs a call-site change to a count function; no string-only fix. |
| `patternTaskCancelling` | Cancel can still end as done, so a non-committal 'Wrapping up' is accurate, and the disabled Cancel button shows the request. 'Canceling' would overclaim for that path. |
| `playMessage` | Adjacent help clarifies it. Title case is only a nit under MC-5630, not worth a change on its own. |
| `playground.cbsDocsTitle` | Beta is a product-status choice for the maintainer. A heading reading as a name is acceptable. Not a defect to correct. |
| `playground.inlayTotalAssets` | Grammar nit in a developer playground page. Proper fix (MC-5631) needs a call-site plural branch; a string-only alternative is 'Assets in total: {count}'. |
| `pluginDevelopMode` | Dead key under MC-5632; copy passes skip it and removal belongs to ticket #1048. Also listed under Needs review; the reason is in that table. |
| `pluginSettingsFile.result` | Values were written, so 'Updated' is true; the reload failure is reported by its own message. The '(s)' hack cannot be a plural branch in a string key (MC-5631: list in PR body). Also listed under Needs review; the reason is in that table. |
| `pluginsPage.bootLoadAskMany` | From the user's view the app did close without finishing the load; the cause (crash, kill) is not claimed. Hedging adds caveat text. |
| `pluginsPage.bootLoadAskOne` | Same reasoning as the Many variant; wording is effective and not a defect. |
| `pluginsPage.resultUpdates` | A string key cannot branch; MC-5631 says list it in the PR body and leave it unless the key becomes a function (source change belongs to the coder). |
| `postEndInnerFormat` | Terse label of an advanced prompt field that matches the established 'Post' naming of neighboring prompt fields; a rename is taste without a verified misdirection. Also listed under Needs review; the reason is in that table. |
| `postFile` | The action posts the file's content as chat entries, not merely attaching, so 'Attach file' would be less accurate. Label is effective. Also listed under Needs review; the reason is in that table. |
| `presetTrashEmpty` | Key name only; the label is accurate and the confirm states the consequence. Keep. |
| `promptDiff.linesAboveHidden` | MC-5631 applies since the caller has the count, but this needs a caller change with new singular keys (sonnet-coder), not an English-text edit. List in PR body or add keys. Also listed under Needs review; the reason is in that table. |
| `promptDiff.linesBelowHidden` | Same as linesAboveHidden: grammar nit, fix is a caller plural branch with new keys. Also listed under Needs review; the reason is in that table. |
| `promptDiff.linesSkipped` | Grammar only; needs caller plural branch with new keys, not a text edit. Also listed under Needs review; the reason is in that table. |
| `sendWithEnter` | Standard convention, and the label is effective; adding it would be new help text. Locale divergence is a maintainer decision, not a defect to patch. Flag to integrator. |
| `settingsPage.blockingProviderUrl` | 'Blocking' vs stream is the established textgen term and pairs with the stream row; taste only. Keep. |
| `settingsPage.otherAx` | Readability and consistency nit, no false claim. If changed, the Iris hints must change in lockstep. Optional. Also listed under Needs review; the reason is in that table. |
| `settingsPage.textSpliting` | English text is correct; only the key identifier is misspelled, and keys must not change. |
| `settingsShellAdvForceProxy` | Dead in practice: skip copy pass per MC-5632; removal belongs to #1048. No defect to fix. Also listed under Needs review; the reason is in that table. |
| `settingsShellAdvGates` | Awkward but heading is adjacent to self-explanatory toggles. Optional wording: 'Hidden settings'. Taste-level; keep unless maintainer wants it. Also listed under Needs review; the reason is in that table. |
| `settingsShellHkActions.enter` | Enter-confirms is a standard convention; row context supplies the object. Effective as is. |
| `settingsShellHkBrowser` | Shown as the recording-line refusal, so it reads as a status, but siblings state the outcome. Consistency nit; optional. |
| `settingsShellHkEdit` | Same consistency nit as HkBrowser; optional. |
| `settingsShellHkResetAllBody` | commit() always posts an Undo toast after a confirmed reset; the hint is a true remedy, and a refusal is an edge case the toast reports itself. Removal drops the remedy. Also listed under Needs review; the reason is in that table. |
| `settingsShellHkResetNone` | The text is true and short; the ambiguity is a wording nit, not a false statement. |
| `settingsShellHkSlotNone` | One short key serves a select option, a name and a menu item. Neighbouring slot items give context. A longer text would break the select and swap uses. |
| `settingsShellHkSuper` | Platform naming nit. The app does not state the platform here, and Windows key is the common term; no false claim on the main platform. |
| `settingsShellInputEasyContrastHint` | Short form still identifies the page; wording nit. |
| `settingsShellInputEasyInputHint` | Same shorthand as the sibling hints. Fix them together if the maintainer wants it. |
| `settingsShellInputEasySizeHint` | Same shorthand as the sibling hints. |
| `settingsShellInputLongPressEdit` | The defect is in the hint key, not the label; the label stays correct. |
| `settingsShellInputMenuHypa` | Generic term is consistent with its hint; item visibility condition is documented behavior, not a false claim. |
| `settingsShellNotificationGranted` | It is one of four permission-state lines and consistent with them. Switch state is shown separately. Wording nit only. |
| `settingsShellPersonaBuilderCreate` | Create is the conventional wizard finish label, paired with Cancel. The live draft is an implementation detail and the digest found no false user-visible claim. |
| `setup.claudeDesc` | It is the stated reason for the recommendation, not a statement about app behavior. Rewording is editorial, so leave it for a maintainer ruling. Also listed under Needs review; the reason is in that table. |
| `setup.openAIDesc` | 'Filtered' is an established term for content filtering and the line gives the recommendation context. Editorial, not a defect the app contradicts. Also listed under Needs review; the reason is in that table. |
| `showMenuHypaMemoryModal` | The term is inconsistent with the shell label, but 'ChroMemory Modal' follows the same convention and the label is a settings name. Wording nit, flag for the maintainer. Also listed under Needs review; the reason is in that table. |
| `sidebarUi.flagInCbsParsing` | Terse flag labels beside sibling flags are conventional. Locales already say 'run' where useful. |
| `sidebarUi.flagMoveBottom` | Flag labels mirror the flag names and sit as checkboxes in a flag list. Wording nit. |
| `sidebarUi.flagMoveTop` | Same as Move bottom: conventional flag label. A test pins the literal, so rewording has a cost for no gain. |
| `sidebarUi.notAllowed` | Taste-only: reads as a private-item tag, matches all locale pairs. 'Can't open' narrows the claim; the three sites block view and edit, not just opening. Also listed under Needs review; the reason is in that table. |
| `sidebarUi.flagNoNewlineSubfix` | Typo-level nit in a flag label; meaning stays clear next to the other flags. If fixed, 'No newline suffix' or 'No trailing newline' matches <no_end_nl>. |
| `sidebarUi.flagRepeatBack` | Flag name mirrors the established technical token, and help text explains it. Locale renderings diverge (ko, ja), so 'Reuse previous match' is an optional clearer label if approved. Also listed under Needs review; the reason is in that table. |
| `sidebarUi.webSpeechAutoHint` | Pronoun refers to the select directly above; conditional wording is accurate as a warning. Wording nit only. |
| `simplifiedToolUse` | Label is vague but is a named setting with no help text; an optional clearer label would be 'Omit text in tool-call turns'. Not false. |
| `slashCustomBadgeUtility` | A classification badge on the row; the kind distinction is the app's, and the badge needs no run guarantee. Wording nit. |
| `slashCustomErrSlotInName` | Placement under the expansion field makes the reference clear enough. Optional: 'can't be part of a command name in the expansion.' Also listed under Needs review; the reason is in that table. |
| `slashDescEcho` | The commands behave identically, so the identical description is true. Distinguishing them would invent a difference. |
| `slashDescPopup` | Same behavior, same description; accurate. |
| `slashReasonBusy` | Both shown causes are a reply in progress, so the text is true. Cancel paths pass silent: true and show nothing. Also listed under Needs review; the reason is in that table. |
| `start` | Paired with End in a cut-chat effect; short label is conventional and effective. |
| `store2RestoreDateUnknown` | Capitalization nit only; one string serves both standalone and wrapped uses. |
| `studioAssetShow` | Both callers reveal 'where used/places' next to a message that supplies context; the claimed bulk toggle is a different key. |
| `studioBiasZeroed` | Wording covers only one of two causes, but the outcome (value 0) is stated truthfully and the note is a short field hint. |
| `studioHistoryAlreadyRedone` | Current text states the cause and the outcome (step moved); wording is slightly jargon but not false. |
| `studioLoreSelectNone` | The adjacent Select all makes the object clear, and it is a conventional pair. Only the selection changes. |
| `studioPresetListActive` | The badge mirrors the action label, so it is consistent. 'Active' alone would lose that link. Also listed under Needs review; the reason is in that table. |
| `studioPresetProviderSettings` | This is a capitalization nit that does not mislead. Sentence case is the rule, but the string is not otherwise being changed. |
| `studioRegexTryTranslationEngine` | 'Replace' reads as shorthand for the field and is not misleading. This is a wording nit. |
| `studioRestoreTitle` | It is awkward but not false. The body states what is restored, and 'restore point' is the app's term for the action. Also listed under Needs review; the reason is in that table. |
| `studioTgCantMove` | The announcement follows the user's own move action, so 'it' is the row they moved. This is a nit and the sentence is true. |
| `studioTgCopySnippet` | The button sits beside the key it copies, and 'Copy' is a conventional label. Adding a noun is a taste change. |
| `studioTgHintGroup` | The wording is slightly odd but understandable, and it is not false. This is a wording nit. |
| `studioTgUsesWhyCode` | The code flag covers all flagOnly text, including regex-type conditions (referenceTargets.ts:242) and unknown-mode fields. 'script or trigger code' would lose the pattern case. |
| `triggerDesc.v2GetArrayVar` | Label pairs with 'Set array variable', which also writes one element. The Desc row states the index, so the label is effective and a one-sided rename would break the pairing. |
| `studioTgUsesRestricted` | 'Can't be read here and was not checked' is true for each mapped case; only 'character' is loose for a group. Dropping the cause would lose nothing known but is a nit. Also listed under Needs review; the reason is in that table. |
| `triggerDesc.v2CutChat` | A short effect name next to start/end fields is effective; the field labels carry the meaning. Taste only. |
| `triggerDesc.v2CutChatDesc` | Summary row of configured operands, accurate and not misleading. Adding 'message' would assert index semantics for operands that may be variables. |
| `triggerDesc.v2GetAlertInput` | Matches the established trigger effect name and its Desc; vague but not false. Taste only. |
| `triggerDesc.v2GetAlertSelect` | Established effect name, sibling of 'Get alert input', and the Desc and field help clarify. Wording nit, no false statement. |
| `triggerDesc.v2GetLorebook` | Duplicate label only matters in edit titles; in the picker the two sit in different groups and this one carries the Deprecated tag. Fixing ByIndex removes the clash. |
| `triggerDesc.v2GetLorebookCount` | Same behavior, different groups, deprecated tag shown. Duplicate names are not false and no remedy applies. |
| `triggerDesc.v2GetLorebookCountNew` | Label is accurate; the group heading disambiguates. |
| `triggerDesc.v2If` | 'If' is the conventional name and the Deprecated tag distinguishes the variants. |
| `triggerDesc.v2ModifyLorebook` | Identical labels in separate groups with a Deprecated tag. A distinguishing suffix would be taste only. |
| `triggerDesc.v2ModifyLorebookByIndex` | Label is true; the group and the Desc carry the index. Nit only. |
| `triggerDesc.v2PopArrayVar` | Awkward fragment, but meaning is recoverable beside the output field, so it is a wording nit. If the maintainer wants it, change this and the Shift label together. |
| `triggerDesc.v2QuickSearchChatDesc` | A configuration summary with parameters in conventional order; each slot stays identifiable. Rewording is taste. |
| `triggerDesc.v2ReplaceStringDesc` | Meaning is recoverable and nothing is false. The change is word order only. |
| `triggerDesc.v2RunLLMDesc` | Slightly odd preposition, but value is the request body, so 'request ... from value' is not false. Tolerable; optional wording nit only. Also listed under Needs review; the reason is in that table. |
| `triggerDesc.v2SetLorebookActivationDesc` | Awkward but understandable and clearly about a lorebook. Deprecated effect. Wording nit; the test also depends on the possessive span. Also listed under Needs review; the reason is in that table. |
| `triggerDesc.v2SetPersonaDesc` | English matches the UI field label ('Persona prompt'), so it is consistent. The key name 'Desc' is irrelevant to users; other locales' 'user description' is a locale matter. |
| `triggerDesc.v2SetPersonaDescDesc` | Matches the field label and the Get sibling; not a defect. |
| `triggerDesc.v2SetReplaceGlobalNote` | The field is the 'replace global note' setting; label with 'Set' is a clear name-the-field label. Wording nit; Get/Desc pair would also need changing. |
| `triggerDesc.v2SetVarDesc` | 'Set variable x += 1' is correct and compact; raw symbols are the established convention. Reviewer for zh-Hant calls it acceptable. Also listed under Needs review; the reason is in that table. |
| `triggerDesc.v2ShiftArrayVar` | Truncated phrase but understood from the picker context and output-variable field. Fix belongs with v2PopArrayVar (outside this batch) for consistency, e.g. '... and get it'. |
| `triggerDesc.v2SpliceArrayVar` | Terse but accurate label for an insert at an index. Wording nit. |
| `triggerDesc.v2SystemPromptDesc` | Real, but the cause is the caller printing the raw option code, not the English text; 'at start' reads fine, 'at historyend' does not. Needs a caller change; English alone cannot fix it. |
| `triggerDesc.v2UpdateChatAt` | Both describe a redraw of that chat entry; the verbs differ but neither is false. Wording nit, no rule violated. |
| `triggerDesc.v2UpdateChatAtDesc` | Summary is the more precise of the two. Keep; at most a minor verb mismatch with the label. |
| `triggerDesc.v2WaitDesc` | Variable case is visibly distinguishable and the effect does wait that many seconds. Wording nit. |
| `triggerEffectSendAI` | Same effect, two names across trigger versions; a terminology nit. Not false for any case, and V1 may be a legacy label. |
| `triggerInputLabels.conditionTruthy` | Established programming term in a scripting UI, symbol disambiguates. Keep. cn/zh-Hant inconsistency is a locale matter. |
| `triggerInputLabels.modelSub` | Term inconsistency for the same object; understandable next to 'Main model'. A rewrite to 'Auxiliary model' would be consistent but is a term nit, not a false statement. |
| `updateInstall` | The app does relaunch after install on this path, and a relaunch failure has its own message. The claim is not true for this caller. |
| `usageStats.purposeEmotion` | Label is the feature name users know; requests serve that feature. Not a defect. |
| `utility.history.modeOther` | Sentence-case wording nit (MC-5630) on a badge; harmless but trivial. Optional capitalization. |
| `utility.problemMaxTokens` | Under the heading it reads as the requirement that was violated. Wording preference only; field name helps whoever edits the preset. |
| `utility.problemNotObject` | Terse but true and understood from the heading; no false or overclaimed statement. Wording nit. Also listed under Needs review; the reason is in that table. |
| `utility.scripts.problem.schemaTooLarge` | Remedy is valid and usually sufficient; omission of other contributors is a nit and extra remedy text is new help. |
| `utility.servers.page.signedIn` | A stored refresh key is what signed in means for such a server; expiry is handled on use. Short conventional label, claim is not false. |
| `utility.servers.workspace.state.ok` | Enabled in this workspace is accurate, and the run line directly below states the blocker. Layout reading, not a false statement. |
| `utility.toolAudit.decision.restore` | In the approvals log the object is clear from context and the pair is consistent. Wording nit. |
| `utility.toolAudit.why.auditUnwritable` | After 'Refused' it reads as the reason and is true. Wording preference. |
| `utility.toolAudit.why.floor` | A vague but true reason; no false claim. If the maintainer wants parity, 'safety rule' (parallel to 'workspace rule') is the minimal option. |
| `varableName` | Only the key identifier is misspelled; users never see it. Rename is a code matter outside copy scope. Display text is correct, so no English change. |
| `settingsPage.positiveNodeField` | Not put to the maintainer: the key labels both the positive and the negative node row, so the right fix is a new key and a call-site change, not a copy edit. Reported for a ticket. Also listed under Needs review; the reason is in that table. |

## Edited pairs (858)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `SecondaryKeys` | vi | Wrong term: 'Phím' means keyboard key; the lore key fields of vi say 'khóa' (Khóa phụ in the Studio notes, Khóa kích hoạt in the help). Gate 2 round 2: aligned to those instead of a third term. |
| `SpacedView` | de | Ungrammatical: plural 'Mehrere' on singular noun; sibling options are Einzelansicht style compounds. Fix as compound. |
| `SpacedView` | vi | Wrong term: 'ký tự' means text character; the UI object is a character, 'nhân vật' elsewhere. |
| `Speech` | de | Term conflict: 'Sprache' is also the language label; this is the TTS tab and voice field name. |
| `Speech` | es | Wrong term: 'Habla' is the speech faculty; es uses 'Voz' for TTS (ttsVoice, autoSpeech 'Voz automática') in the TTS tab. |
| `Speech` | vi | 'Lời nói' is awkward for a TTS tab/field; 'giọng nói' is the established term for voice output. |
| `ToggleHypaMemory` | cn | English says Toggle; 激活 (activate) misstates a two-state switch name; 切换 is used for toggle elsewhere in cn. |
| `ToggleSuperMemory` | cn | English says Toggle; 激活 misstates a two-state switch name (and is the fallback label); 切换 matches cn toggle usage. |
| `TriggerAddToVar` | cn | 增加为变量 reads as 'increase into variable'; wrong operation wording versus Add to Variable and its sibling options. |
| `TriggerSetToVar` | vi | Inconsistent capitalization versus sibling options in the same select. |
| `UiLanguage` | cn | 介面 is the Traditional form; cn uses 界面 (25 uses) and must not carry Traditional characters. |
| `activationKeys` | vi | Wrong term: 'Phím' is a keyboard key; the lore key fields of vi say 'khóa' (Khóa kích hoạt in the lorebook help and in the V2 trigger label, Khóa phụ in the Studio notes). Gate 2 round 2: aligned to ... |
| `active` | cn | Inconsistent term: 活跃 (busy) is paired in the HypaV2 dialog with 未启用; state label should be 已启用. |
| `active` | vi | 'Tích cực' means positive; pairs with 'Không hoạt động' (alertComp.inactive) and vi 'hoạt động' usage. |
| `add` | cn | 追加 is non-standard for generic add; every other cn add button uses 添加. |
| `add` | zh-Hant | Inconsistent term: zh-Hant add buttons and 'add' labels use 新增 (about 162 uses, add under mcp/lists); 加入 means join/put into. |
| `addCharacter` | zh-Hant | Inconsistent term: dialog title and button should use 新增 like the file's Add labels and cn 新增角色; 加入 means join. |
| `additionalText` | cn | English is Additional Description; 提示 is the wrong object, cn uses 描述 for description and its help says character description. |
| `advanced` | vi | 'Trình độ cao' is wrong wording; vi uses 'Nâng cao' for Advanced elsewhere. |
| `alertComp.bytes` | ko | English changed to 'characters' (JSON string length); '바이트' no longer matches. '글자' is the standard unit after a number. |
| `alertComp.bytes` | ja | English changed to 'characters'; value is JSON string length, so unit must be 文字, not バイト. |
| `alertComp.bytes` | cn | English changed to 'characters'; 字节 no longer matches. 字符 is the standard Simplified term for a string-length unit. |
| `alertComp.bytes` | zh-Hant | New English says characters; 位元組 is now wrong. 字元 matches existing zh-Hant usage (e.g. keepAliveCharacters). |
| `alertComp.bytes` | de | English changed to 'characters'; the size is JSON string length, so 'Bytes' no longer matches the new English. |
| `alertComp.bytes` | es | English changed to 'characters'; the value is JSON string length, so the unit must read 'caracteres'. |
| `alertComp.bytes` | vi | English changed to 'characters'; vi 'Byte' names the wrong unit for a JSON string length. |
| `alertComp.inactive` | ja | Inconsistent term: paired active label is 有効, so inactive should be 無効, not 非アクティブ. |
| `alertComp.loading` | de | Wrong form: 'Laden' reads as noun/infinitive; value shows pending state, matching 'Wird geladen' used elsewhere. |
| `alertComp.timing` | cn | Row shows stage durations in seconds; 时机 means opportunity or moment, wrong meaning for the displayed values. |
| `alertComp.timing` | zh-Hant | 時機 means 'opportunity/moment'; the row shows stage durations summed in seconds, so 耗時 is the right term for generation timing. |
| `alertComp.timing` | de | Wrong term: 'Zeitpunkt' means a point in time, but the row shows summed stage durations in seconds. |
| `alertComp.timing` | es | Wrong term: row shows stage durations summed to a total, not a moment; Momento misleads. |
| `alertComp.timing` | vi | 'Thời điểm' means a point in time; the row shows stage durations in seconds and clashes with the time row. |
| `alertWaitSlowHint` | es | 'Sigue trabajando' reads as an instruction to the user; English means the task is still in progress. |
| `alerts.mcpModuleImported` | ko | Gate 2: moduleImportMcp, the button of the same action, now says 임포트 (the maintainer's term for import); the result message must use the same word. |
| `alerts.wavespeedModelsLoaded` | es | Count may be 1; 'Se cargaron 1 modelos' is ungrammatical. Count-first phrasing is correct for every count, placeholder kept. |
| `alwaysActive` | vi | Inconsistent term: same toggle shown as 'Luôn hoạt động' in alwaysActiveInChat and Studio lore toggle strings; align label. |
| `animationSpeed` | ko | Misspelling: 에니메이션 is wrong; standard term is 애니메이션. |
| `apiKey` | vi | Inconsistent term: 'Khóa API' used in all other vi strings, 'Mã API' only here. |
| `applyAdditionalParamsToAll` | ko | Inconsistent term for same object: additionalParams label and help use 파라미터, this uses 매개변수. |
| `applyAdditionalParamsToAll` | cn | Inconsistent term: additionalParams label uses 额外参数, this uses 附加参数 for the same setting. |
| `askReRollAutoSuggestions` | cn | Wrong meaning: '自动滚动建议' (auto-scroll suggestions) for re-roll; cn uses 重新生成 for reroll elsewhere. |
| `askReRollAutoSuggestions` | vi | Wrong term: 'cuộn lại' means scroll again; reroll is 'tạo lại' elsewhere in vi (settingsShellInputMenuReroll). |
| `askRemoval` | cn | Wrong term: 请求删除 means 'request deletion'; flag confirms before deleting. Reuse cn sibling settingsShellInputAskRemoval wording. |
| `askRemoval` | vi | Yêu cầu xóa mistranslates 'Ask'; flag confirms before deleting. Reuse vi sibling settingsShellInputAskRemoval, so no needs-review. |
| `assetWidth` | ko | Drops 'Images' and 'Max' from English; 너비 matches settingsShellAssetMaxWidth term in ko. |
| `assetWidth` | cn | Adds '额外' (extra) not in English; it is the max width of asset images, matching English and zh-Hant. |
| `assetWidth` | vi | Inconsistent term: 'nội dung' for assets; settings use 'tài sản' (settingsShellAdvAssetAlloc, dynamicAssets). |
| `autoContinueChat` | de | Gate 2: 'Anti-Unvollständige Antwort' is not well-formed German (an adjective capitalised after a prefix). |
| `autoContinueMinTokens` | ko | English changed to 'Minimum Reply Tokens'; ko '타겟 토큰' reads as a goal. Keeps maintainer's 컨티뉴 term. |
| `autoContinueMinTokens` | ja | English now says Minimum Reply Tokens; adjacent autoContinueChat (line 4103) and maxTokens use 応答, so adopt the 応答 revision, not 返信. |
| `autoContinueMinTokens` | cn | English changed to 'Minimum Reply Tokens'; old 目标 reads as a goal. Keeps Tokens spelling and 自动继续 as before. |
| `autoContinueMinTokens` | zh-Hant | English changed to minimum reply tokens; 目標 reads as a goal. Keeps file's Token term and full-width parentheses. |
| `autoContinueMinTokens` | de | English changed to minimum reply tokens; current 'Ziel-Tokens' says target. Sie-neutral label. |
| `autoContinueMinTokens` | es | New English says minimum reply tokens; current 'Objetivo' (target) no longer matches. Keeps file's title-case style. |
| `autoContinueMinTokens` | vi | English changed to Minimum Reply Tokens; vi must say minimum, not target. Keeps Token/phản hồi/Tự động tiếp tục terms. |
| `autoTranslateInput` | cn | '自动输入翻译' reads as automatic input of translation; word order should follow English 'Auto Translate Input' (translated-input textarea label). |
| `backupAssetsMissingSkipped` | vi | Inconsistent term: backup/export steps in vi use 'tài nguyên' for assets (exportStepAssets, importStepAssets). |
| `backupSnapshotNote` | cn | ASCII semicolon amid Chinese text; use full-width punctuation as in the rest of cn. Meaning unchanged. |
| `basicInfo` | cn | Wrong term: 'Info' rendered as 数据 (data); 信息 is the established word. |
| `botSettingAtStart` | cn | '激活时' (on activation) is wrong for Launch; neighbor setting uses 启动时. |
| `branch` | vi | Wrong term: 'Chi nhánh' means a business branch office; vi uses 'nhánh' / 'Tạo nhánh từ đây' for chat branching. |
| `cardUpdate.nothingNew` | cn | ASCII comma amid Chinese text; use full-width punctuation like the rest of cn. Meaning unchanged. |
| `cardUpdate.sectionRegex` | zh-Hant | Inconsistent term: zh-Hant regex labels use 'Regex 腳本' (8 uses); 正規表示式腳本 survives only in two Studio import messages (studioRegexImportNotRegex, studioRegexImportEmpty). |
| `cardUpdate.versionLine` | cn | ASCII colon amid Chinese text; use full-width punctuation. Placeholders {old} and {new} unchanged. |
| `changeFolderColor` | cn | Inconsistent term: 数据夹 (Taiwan usage) in cn; sibling changeFolderImage and the rest of cn use 文件夹. |
| `changeFolderName` | ko | Drops English 'blank to cancel' outcome; handler cancels on blank input. |
| `changeFolderName` | cn | Inconsistent term: 数据夹 in cn; 文件夹 is used elsewhere. Blank-cancels behavior preserved. |
| `character` | vi | Wrong term: 'Tính cách' means personality; the object is a character, and other vi strings use 'nhân vật'. |
| `characterDisplay` | cn | 演示 means presentation/demo, wrong term for Display tab; 显示 is the standard UI term and matches zh-Hant. |
| `characterDisplay` | vi | Wrong term: 'ký tự' means text glyph, not a character (persona); vi uses 'nhân vật' elsewhere. |
| `charjs` | cn | Feature name should stay untranslated; cn studioScriptsCharjsNote already uses CharacterJS and zh-Hant matches. |
| `chatHTML` | cn | 介面 is the Traditional-script form; cn uses 界面, as this PR's edits of theme and UiLanguage already apply. |
| `chatShellLoreUsedList` | vi | Gate 2 round 2: the toggle that opens this list says 'mục Lorebook' (chatShellLoreUsed, changed in the E6L PR), so the list must use the same term. |
| `chatShellReplyFinished` | ko | englishChanged: new English 'Reply ended' replaces 'finished'; announcement also fires after Stop or error, so 완료 would overclaim. |
| `chatShellReplyFinished` | ja | New English 'Reply ended' no longer implies completion; current 完了 text does not match it. |
| `chatShellReplyFinished` | cn | English changed to 'Reply ended'; 已完成 overclaims completion after Stop or error. Parallels 回复已开始. |
| `chatShellReplyFinished` | zh-Hant | New English 'Reply ended' no longer implies completion; 已完成 overclaims after Stop or error. |
| `chatShellReplyFinished` | de | English now says 'Reply ended'; 'abgeschlossen' implies completion, 'beendet' states only that it stopped. |
| `chatShellReplyFinished` | es | New English 'Reply ended' no longer implies completion; 'finalizada' reads as finished, 'terminada' as ended. |
| `chatShellReplyFinished` | vi | English changed to 'Reply ended'; 'hoàn tất' implies completion, so rewrite to match new English. |
| `chatShellReplyInProgress` | ko | englishChanged: new English 'Unavailable while a reply is in progress'; old 답변 작성 중 misstated the reason. Fragment style matches tooltips. |
| `chatShellReplyInProgress` | ja | Must follow new English (unavailable while reply in progress). 作成中 narrows the cause; tooltip also shows for stop-pending delete and busy steps. Adopt neutral 処理中. |
| `chatShellReplyInProgress` | cn | English changed to 'Unavailable while a reply is in progress'; old text only named writing, not unavailability. |
| `chatShellReplyInProgress` | zh-Hant | New English states the tooltip means unavailable during a reply; old text only said writing. |
| `chatShellReplyInProgress` | de | New English: 'Unavailable while a reply is in progress'; old text misstates the reason. |
| `chatShellReplyInProgress` | es | Must say the new English: unavailable while a reply is in progress (disabled-item tooltip). |
| `chatShellReplyInProgress` | vi | Follows new English; both verifiers agree 'đang có phản hồi' loses the in-progress sense. 'đang diễn ra' conveys ongoing reply, consistent with locale's phản hồi term. |
| `chatShellTogglesChangedState` | ko | New English adds 'or changed for this chat'; current ko text covers only the on state. |
| `chatShellTogglesChangedState` | ja | English changed; locale must now include toggles changed for this chat. Keeps トグル term used in the chip. |
| `chatShellTogglesChangedState` | cn | English changed; text must now state on-or-changed-for-this-chat. Terms 开关/已开启 kept. |
| `chatShellTogglesChangedState` | zh-Hant | English changed; text must add 'or changed for this chat'. Uses 開關 and 聊天 as elsewhere in locale. |
| `chatShellTogglesChangedState` | de | Locale must match new English (on or changed for this chat); current text drops the changed case. Neighbours use Chat. |
| `chatShellTogglesChangedState` | es | English changed; locale must also cover toggles changed for this chat. |
| `chatShellTogglesChangedState` | vi | English changed: filter now covers toggles on or changed for this chat; current text omits the changed part. |
| `chroMemoryItems` | ko | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | ja | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | cn | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | zh-Hant | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | de | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | es | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryItems` | vi | Gate 2 round 2: follows the English 'Items picked': the tile counts the items selected for the prompt, whether or not they were added (shadow mode), not the items found. |
| `chroMemoryLastBuild` | ko | New English 'Full build cause' now fits values such as '마지막 전송에는 없음' and '첫 빌드'. |
| `chroMemoryLastBuild` | ja | English changed to 'Full build cause'; label now fits cause values like 初回ビルド and 前回の送信ではなし. |
| `chroMemoryLastBuild` | cn | English changed to 'Full build cause'; value is a cause (chroMemoryBuild*), so label must name the cause. |
| `chroMemoryLastBuild` | zh-Hant | English now 'Full build cause'; reads correctly beside values like 首次建置 and 上次傳送時沒有. Keeps 建置 term. |
| `chroMemoryLastBuild` | de | New English is 'Full build cause'; 'Aufbau' matches chroMemoryBuild* values in de. |
| `chroMemoryLastBuild` | es | English changed to 'Full build cause'; keeps 'reconstrucción completa' wording and reads correctly with 'Ninguna en el último envío'. |
| `chroMemoryLastBuild` | vi | English changed to 'Full build cause'; old 'last build' label contradicted the value 'Không có ở lần gửi gần nhất'. |
| `chroMemoryLoreFromModule` | vi | Inconsistent term: vi.ts uses Mô-đun for module (chatShellLoreSourceModule, settingsShellViewModules); Module is untranslated English. |
| `chroMemoryModal` | cn | Inconsistent term: neighbouring hypaMemoryV2/V3Modal use 模态框, not 弹窗. |
| `chroMemoryModal` | zh-Hant | Inconsistent term: sibling hypaMemoryV2Modal/V3Modal in zh-Hant use 視窗 for the same modal, this uses 彈窗. |
| `classicRisu` | zh-Hant | Untranslated English 'Classic'; cn uses 经典 Risu, mixed-in English rule. |
| `claudeBatching` | zh-Hant | Untranslated English; sibling settingsShellAdvClaudeBatch in this locale already uses 批次處理. |
| `claudeCachingExperimental` | ko | Inconsistent term: every other ko string writes Claude in Latin, this one uses 클로드. |
| `claudeCachingRetrival` | ja | Inconsistent term: 再取得 adds 'again' absent from English; same control uses 取得 in settingsShellAdvClaudeRet. |
| `cleanUnusedFiles` | vi | Inconsistent capitalization ('Tệp Không sử dụng'); sentence case per MC-5630, matches other cleanUnusedFiles* strings. |
| `combineTranslation` | zh-Hant | 合併後翻譯 reads as 'translation after merging', adding a meaning absent from English; cn uses 合并翻译. |
| `connectionsNameDuplicate` | ko | English changed: must now say the name was saved, then the duplicate note. Matches neighbouring 해요체. |
| `connectionsNameDuplicate` | ja | English changed: text must now state the name was saved, then the duplicate note; matches ja register and terminology. |
| `connectionsNameDuplicate` | cn | English changed: must now say the name was saved, then the duplicate note; two sentences, straight register matching cn neighbors. |
| `connectionsNameDuplicate` | zh-Hant | English changed: locale must now say the name was saved, then the duplicate note. |
| `connectionsNameDuplicate` | de | English changed to 'Name saved. Another connection already has this name.'; German must say the name was saved, written in Sie-neutral wording. |
| `connectionsNameDuplicate` | es | English changed: must now say the name was saved, then the duplicate note. |
| `connectionsNameDuplicate` | vi | New English adds that the name was saved; current vi omits it. Rewritten to match. |
| `connectionsServiceGlobalEffect` | cn | Half-width comma inside a Chinese sentence; inconsistent with the locale's full-width punctuation. |
| `connectionsServiceGlobalEffect` | zh-Hant | Punctuation inconsistent: full-width comma used by sibling connectionsGlobalEffect and locale; current ASCII comma. Adopted verifier revise; interpolation unchanged. |
| `connectionsServiceUses` | cn | Half-width colon in Chinese text; locale uses full-width punctuation. |
| `connectionsServiceUses` | zh-Hant | Punctuation inconsistent: locale uses full-width colon before placeholders (60 vs 2); ASCII colon is a defect. Placeholder intact. |
| `convertToModule` | vi | Wrong or inconsistent term: vi uses 'mô-đun' for module (79 uses) versus one 'Module' here. |
| `convertionStep1` | vi | Inconsistent term: vi uses 'tệp' for file (287 uses) versus 'tập tin' here. |
| `cot` | de | Gate 2: customChainOfThought was changed to the established term Chain of Thought in this PR; the neighbouring label must use the same form. |
| `createfromScratch` | ko | Shared with persona add list; 'new character' is wrong object there and adds meaning beyond English 'Create from Scratch'. |
| `customChainOfThought` | de | Wrong term: the established term is 'Chain of Thought' (as in neighbouring strings), not 'Chain of Thoughts'. |
| `customQuotes` | de | Wrong term: 'Zitate' means citations, but the setting is quotation marks; file uses 'Anführungszeichen' elsewhere. |
| `customQuotes` | es | Wrong term: English means quotation marks; 'Citas' means citations. Also sentence case. |
| `deeplXToken` | ko | Untranslated English 'Token' mixed in; 토큰 is the established term in this locale. |
| `depthPrompt` | cn | Wrong term order: 提示词深度 reads 'prompt depth', English 'Depth Prompt' is a prompt, adjacent to depth field. |
| `description` | ja | Shared generic label for persona, module and welcome steps; 'キャラクター説明' wrongly narrows it to characters. |
| `description` | vi | Inconsistent term: 'Sự miêu tả' vs 'Mô tả' used for description everywhere else in vi. |
| `descriptionPrefix` | ko | Untranslated 'Prefix' mixed in; 접두사 is the term used for other prefix labels in ko. |
| `devTool.key` | cn | Wrong term: 密钥 means API/secret key, but this column is a lorebook match keyword; cn uses 关键词 for activationKeys. |
| `devTool.key` | zh-Hant | Column holds lore match keywords; 金鑰 means cryptographic key. Wrong term; locale uses 關鍵字 for lore keys (loreActivationKey). |
| `devTool.tokenCount` | es | Inconsistent casing: 'Tokens' capitalized mid-phrase while estimateNote and English use lowercase; sentence case. |
| `disableSeperateParameterChangeOnPresetChange` | vi | Inconsistent term: 'Cấu hình sẵn' vs established 'cài đặt trước' for preset; sentence case (MC-5630). |
| `disabled` | vi | Wrong term: 'Tàn tật' means physically disabled; state label should be 'Đã tắt'. |
| `doYouWantToUnbindCurrentPersona` | cn | Inconsistent term: 对话 used for chat while the paired bind confirm and the rest of the flow use 聊天. |
| `duplicatePluginFoundUpdateIt` | zh-Hant | Match is by name only; 相同外掛 implies identical plugin, an unguaranteed claim. |
| `dynamicAssetsEditDisplay` | ja | Follows the English changed at Gate 2 ('Modify Display' named in the label); 表示を変更 is the ja name of that stage (editDisplay). |
| `dynamicAssetsEditDisplay` | cn | Follows the English changed at Gate 2 ('Modify Display' named in the label); 修改显示 is the cn name of that stage (editDisplay). The old 在接口上 ('on the API') named the wrong object. |
| `dynamicAssetsEditDisplay` | zh-Hant | Follows the English changed at Gate 2 ('Modify Display' named in the label); 修改顯示 is the zh-Hant name of that stage (editDisplay). |
| `dynamicAssetsEditDisplay` | de | Follows the English changed at Gate 2 ('Modify Display' named in the label); Anzeige bearbeiten is the de name of that stage (editDisplay). Gate 2 round 2: straight quotes (MC-5630). |
| `dynamicAssetsEditDisplay` | es | Follows the English changed at Gate 2 ('Modify Display' named in the label); Modificar Visualización is the es name of that stage (editDisplay). |
| `dynamicAssetsEditDisplay` | vi | Follows the English changed at Gate 2 ('Modify Display' named in the label); Sửa đổi hiển thị is the vi name of that stage (editDisplay). |
| `emotionPrompt` | vi | Inconsistent term: 'Nhắc nhở' (reminder) vs established 'Lời nhắc' for prompt. |
| `export` | vi | Wrong term: 'Xuất khẩu' means exporting goods; every other vi export string uses 'Xuất'. |
| `exportCharacter` | ja | Missing object particle; sibling strings use 'キャラクターをエクスポート中' and '翻訳キャッシュをエクスポート' (term/form consistency). |
| `exportCharacter` | vi | Wrong term for the object: 'ký tự' is a text glyph; the character is 'nhân vật' elsewhere in vi. |
| `firstMessage` | vi | Field label wrongly lowercase; sibling labels (Tin nhắn mẫu) are capitalized. |
| `fixedChatTextarea` | ja | English changed; drop the Shift+Enter parenthetical, which the layout-only flag does not control. Matches new English. |
| `fixedChatTextarea` | zh-Hant | English changed: parenthetical removed (flag only affects layout); locale must match new English. |
| `flags` | cn | Shared key (regex flags, model capability flags): 修饰符 fits only regex; 标志 fits both and is the cn term at lines 1870, 5454. |
| `formating.lastChat` | cn | '前一次' reads as the previous one; English means the most recent chat. Meaning mismatch. |
| `formating.postEverything` | cn | '系统提示词结束' does not match 'End-injected prompts'; it names a different item. |
| `formating.postEverything` | de | Mixed-in untranslated English ('End-Injected Prompts'); neighbours use 'Anweisung'. |
| `formatingOrder` | vi | Mistranslation: 'hình thành' means formation; 'Formatting' is 'định dạng', matching the format key. |
| `globalLoreInfo` | de | Wrong compound spelling 'Charakter spezifisches'; meaning otherwise matches English. |
| `goCharacterOnImport` | ko | Drops 'Realm' from English; call site applies to Realm import only (inaccurate scope claim). |
| `goCharacterOnImport` | cn | English and call site limit this to Realm import; cn drops 'Realm' and implies any import. |
| `googleCloudTokenization` | cn | Untranslated English left in; same locale already uses 'Google Cloud 分词' (settingsShellAdvGoogleToken). |
| `googleCloudTokenization` | zh-Hant | Mixed-in untranslated English 'Tokenization'; sibling settingsShellAdvGoogleToken in the same locale uses 分詞. |
| `googleCloudTokenization` | vi | Mixed-in untranslated 'Tokenization'; sibling settingsShellAdvGoogleToken in vi uses 'Tách token bằng Google Cloud'. |
| `groupLoreInfo` | de | Inconsistent term: 'Lorebuch' vs the file's 'Lore-Buch' used in the sibling globalLoreInfo and labels. |
| `groupTalkLevel` | es | Gate 2: the control's column header (talkness) is now Locuacidad, so the names of its segment buttons must use the same word; the key is function-valued, so the class that owns it did not list it. |
| `help.formatOrder` | vi | Gate 2 round 2: the tooltip of formatingOrder, whose label now says 'Thứ tự định dạng'; 'hình thành' means formation. |
| `help.promptInfoInsideChatDesc` | cn | The help quotes the label of the neighbouring check; the label changes from 添加提示文本到聊天 to 添加提示词文本到聊天 (the shell labels already say 提示词), so the quote follows it. The help key belongs to class E7. |
| `homeLinkGithubTitle` | zh-Hant | English says 'and'; '&' is inconsistent with homeCommunityHeading '社群與原始碼' in the same screen. |
| `homePersonaChipGo` | de | References a settings page 'Mein Profil'; the page is titled 'Personas' (settingsShellPagePersonas, English 'Personas'). |
| `homePersonaChipGo` | vi | Inconsistent term: rest of vi uses 'Persona' (settingsShellPagePersonas), not 'Nhân cách', so the path text misnames the page. |
| `homePersonaChipHint` | vi | Inconsistent term: vi uses 'persona' throughout, not 'nhân cách'. |
| `homePersonaChipUnnamed` | vi | Inconsistent term: vi uses 'persona' throughout, not 'nhân cách'. |
| `hubDescription` | ja | Keeps the invitation of the base text (the English is an imperative) and uses 閲覧, the term of the heading button (hubBrowseMore). |
| `hypaV3Modal.convertLabel` | es | Register: 'puede' is usted, while the locale and neighbouring Hypa strings use tú. |
| `hypaV3Modal.searchPlaceholder` | es | Register: 'Ingrese' is usted; neighbouring Hypa strings (keepNewestInvalid 'Introduce') use tú. |
| `hypaV3Modal.summarizationConditionLabel` | cn | Inconsistent term: 标记 for tokens and 摘要处理 versus 总结 and Token used elsewhere in cn and in sibling hypaV3 strings. |
| `hypaV3Settings.maxMemoryTokensRatioError` | cn | Gate 2: its labels maxMemoryTokensRatioLabel and memoryTokensRatioLabel were changed from 令牌 to Token in this PR; the error of the same field must use the same word. The key is a long text, so it is ... |
| `hypaV3Settings.maxMemoryTokensRatioLabel` | cn | Inconsistent term: this screen's help text and the rest of cn use 'Token', not 令牌 (103 vs 13 uses). |
| `hypaV3Settings.maxMemoryTokensRatioLabel` | de | Orthography: adjective in parentheses wrongly capitalized; meaning unchanged. |
| `hypaV3Settings.memoryTokensRatioLabel` | cn | Inconsistent term: help hypaV3RecentMemoryRatio and most of cn use 'Token' rather than 令牌. |
| `hypaV3ShowMetrics` | cn | Inconsistent term: the HypaV3 modal and settings use 总结 for summaries, this key uses 摘要. |
| `icon` | cn | Gate 2: the key labels the bot preset icon accordion (BotSettings, and the Studio preset history label); its button chooseIconImage and the image alt iconAlt already say 图标, so 头像 named one object tw... |
| `import` | vi | 'Nhập khẩu' (customs import) is the wrong term; file uses 'Nhập' for import everywhere else (importPreflightStart, importTranslationCache). |
| `importCharacter` | vi | Wrong term: 'ký tự' is a text character; the file uses 'nhân vật' for characters (consistent-term rule). |
| `importDeclinedLowLevel` | ja | '未完了' implies partial completion; English says not imported. Use 'not imported' wording (partial/unchanged distinction). |
| `importNotCardFile` | ko | English changed; text must say the file can't be imported as a character card. Matches neighbor importUnsupportedFile phrasing and 임포트 term. |
| `importNotCardFile` | ja | English changed; text must now say the file can't be imported as a character card. Matches importUnsupportedFile's インポートできません wording. |
| `importNotCardFile` | cn | New English says the file can't be imported as a character card; current text asserts it is not a card. Wording follows importUnsupportedFile. |
| `importNotCardFile` | zh-Hant | New English says the file can't be imported as a character card; current text still asserts 'not a card'. Terms 匯入/角色卡 match locale. |
| `importNotCardFile` | de | English changed; de must say the file can't be imported as a character card. Sie not needed (impersonal). |
| `importNotCardFile` | es | English changed; current text asserts 'not a card' and no longer matches the new meaning. Written in the file's tú register. |
| `importNotCardFile` | vi | Englishchanged: new English says the file can't be imported as a card; matches sibling importUnsupportedFile wording 'Không thể nhập'. |
| `importedCharacter` | vi | 'Ký tự' means text character, wrong object; file term for a character is 'nhân vật'. |
| `internalBackupLeftOutLoadouts` | vi | Inconsistent term: sibling left-out lines and allLoadouts use unmarked 'Tất cả Loadout'; English plural 's' is not Vietnamese. |
| `keepAliveRepliesWriting` | zh-Hant | Inconsistent term: sibling keepAlive strings and keepAliveFailed use 產生, this one uses 生成. |
| `keepAliveSpeaking` | vi | Drops 'aloud'; vi uses 'Đọc to' for read aloud (chatShellReadAloud), so 'đọc' alone reads as silent reading. |
| `key` | cn | Wrong term: 密钥 implies a secret key; the additional-parameters help in cn uses 键 for key beside 值. |
| `key` | zh-Hant | Wrong term for object: this is an additional-parameter key beside 值, not a cryptographic key (金鑰). |
| `key` | vi | Wrong term for a key/value key: 'Chìa khóa' is a physical key; vi file uses 'khóa' for keys (khóa API, khóa trường). |
| `leadingDoubleQuote` | es | Gate 2: this PR changed trailingSingleQuote and trailingDoubleQuote to Comilla; the leading pair of the same four rows must use the same term. |
| `leadingSingleQuote` | es | Gate 2: this PR changed trailingSingleQuote and trailingDoubleQuote to Comilla; the leading pair of the same four rows must use the same term. |
| `leadingSingleQuote` | vi | Wrong term: 'ngoặc đơn' means parentheses (vi.ts uses it so); the same file uses 'dấu nháy đơn' for single quotes. |
| `less` | vi | Inconsistent term: 'Ít hơn' is quantity wording; sibling operators use 'Lớn hơn' and 'Nhỏ hơn hoặc bằng'. |
| `localLoreInfo` | de | Inconsistent compound: de.ts uses hyphenated Chat-Lore-Bücher and Charakter-Lore-Buch; keep no-period style of siblings. |
| `localToggles` | vi | Inconsistent term: 'Chuyển đổi' reads as a verb; vi uses 'Công tắc' for toggles (chatShellTogglesTitle). |
| `loreBook` | vi | Inconsistent term: vi labels, help and errors use 'Lorebook' (settingsShellAdvLorebook, localLoreInfo); 'Sách truyền thuyết' is a stray variant. |
| `loreBookDepth` | de | Inconsistent term: Lorebuch vs dominant Lore-Buch (cf. settingsShellAdvLbDepth). |
| `loreBookToken` | de | Inconsistent term and ungrammatical word order; matches settingsShellAdvLbToken. |
| `lorePlus` | vi | Inconsistent term: sibling loreStatusRemoteOff uses 'Lorebook+' and Lorebook is the file's term, not 'Sách truyền thuyết'. |
| `lorePrivacyProvider` | cn | Mixed untranslated English: 'Lorebook' where cn uses 世界书 everywhere; placeholder unchanged. |
| `lorePrivacyProvider` | de | Inconsistent term: Lorebook-Einträge vs dominant Lore-Buch-Einträge; placeholder unchanged. |
| `ltMacroRows.random` | ko | English changed: label must cover both the bare random number and the pick with arguments. |
| `ltMacroRows.random` | ja | English changed to 'Random number or pick'; ja covered only the pick form, so it now names both. |
| `ltMacroRows.random` | cn | New English adds the bare-macro number case; current text covers only picking. Meaning must match new English. |
| `ltMacroRows.random` | zh-Hant | English changed to 'Random number or pick'; old text says only pick. Adds the number form. |
| `ltMacroRows.random` | de | English changed to 'Random number or pick'; German must say both the number and the pick. |
| `ltMacroRows.random` | es | English changed to 'Random number or pick'; es 'Elegir al azar' covers only the pick form. |
| `ltMacroRows.random` | vi | English changed to 'Random number or pick'; current text covers only the pick form. |
| `ltTokNote` | de | Inconsistent term: 'Durchgangs' here but sibling ltTokNoteRaw says 'Zugs' for the same 'one turn'. |
| `ltTokNoteRaw` | es | Inconsistent term: 'coste' here vs 'costo' in ltTokNote and elsewhere in es. |
| `mainModel` | vi | Inconsistent capitalization within vi: neighbours mainPrompt 'Lời nhắc chính' and 'Mô hình phụ trợ' use sentence case (MC-5630). |
| `max` | ko | Segment sits beside 낮음/보통/높음 and means top effort level; 최대값 reads as a numeric maximum. |
| `max` | ja | Wrong term: 最大値 reads as a numeric maximum; here it is the top effort level beside 低/中/高. |
| `max` | cn | Wrong term for UI object: effort-level segment beside 低/中/高 is the top level, and 最大值 reads as a numeric maximum; two lenses agree. |
| `max` | zh-Hant | Wrong term for UI object: effort-level segment beside 低/中/高 is the top level, and 最大值 reads as a numeric maximum; two lenses agree. |
| `mcpAccessPrompt` | es | Sentence starts lowercase after a period; neighboring es confirm prompts use '¿Deseas' capitalized. |
| `metaData` | cn | Mixed-in untranslated English; cn already uses 元数据 for metadatas, and sibling tabs 记录 and 提示词 are translated. |
| `metaData` | es | Untranslated English 'Meta Data'; es already uses 'Metadatos' elsewhere (jinjaData section). |
| `modelGridCouldNotLoad` | ko | English dropped the unknown-cause remedy 'Check your API key'; locale must match. |
| `modelGridCouldNotLoad` | ja | English dropped 'Check your API key' (unknown cause); remove the API key sentence. |
| `modelGridCouldNotLoad` | cn | New English drops the API-key cause claim; remove the key-check sentence so the text matches. |
| `modelGridCouldNotLoad` | zh-Hant | English dropped the API-key cause the app does not know; remove the claim. |
| `modelGridCouldNotLoad` | de | English dropped 'Check your API key'; German must drop the unknown-cause remedy sentence. |
| `modelGridCouldNotLoad` | es | English dropped 'Check your API key'; es must drop the usted remedy sentence too. |
| `modelGridCouldNotLoad` | vi | English dropped the API key cause the app does not know; locale must match new English. |
| `moduleImportMcp` | ko | Wrong term: ko import label is 임포트 (language.import); 가져오기 inconsistent with maintainer term. |
| `moduleOnByIntegration` | vi | Mid-sentence capital 'Tích hợp' is inconsistent with the same term in moduleIntergration and English lowercase 'module integration'. |
| `nanoGPTDailyImagesLabel` | de | Drops 'included' from English, losing the plan-quota distinction. |
| `nanoGPTDailyImagesLabel` | vi | Drops 'included' from English, so the heading reads as total daily images rather than the included allowance. |
| `nanoGPTDailyTokensLabel` | de | Drops 'included' from English, losing the plan-quota distinction. |
| `nanoGPTDailyTokensLabel` | vi | Drops 'included' from English; the bar shows the included allowance. |
| `nanoGPTManualModelSelect` | cn | Wrong term: 模式 means mode; the AI model is 模型, as elsewhere in cn. |
| `nanoGPTRenewsLabel` | ko | English changed to 'Current period ends:'; 갱신일 claims renewal. Matches ko 기간 종료 wording in nanoGPTCancelsAtPeriodEnd. |
| `nanoGPTRenewsLabel` | ja | English changed to 'Current period ends:'; ja 更新 no longer matches and implies renewal. |
| `nanoGPTRenewsLabel` | cn | English changed to 'Current period ends:'; 续订 now overclaims. ASCII colon kept, matching 余额:. |
| `nanoGPTRenewsLabel` | zh-Hant | English changed to 'Current period ends:'; 續訂 claimed renewal. Matches new English and neighbouring 本期結束 wording. |
| `nanoGPTRenewsLabel` | de | English changed to 'Current period ends:'; the German label must no longer claim a renewal. |
| `nanoGPTRenewsLabel` | es | New English says 'Current period ends:'; 'Renovación:' no longer matches. 'período' agrees with nanoGPTCancelsAtPeriodEnd. |
| `nanoGPTRenewsLabel` | vi | English changed to 'Current period ends:'; vi must say the same, not a renewal claim. |
| `nanoGPTResetsLabel` | de | 'Zurücksetzen' reads as a button command; English 'Resets' labels a quota reset time. |
| `nanoGPTWeeklyTokensLabel` | de | Drops 'included' from English, losing the plan-quota distinction. |
| `nanoGPTWeeklyTokensLabel` | vi | Drops 'included' from English; heading names the included weekly allowance. |
| `nativeReplyInterrupted` | ko | English dropped the 'when the app closed' cause; Korean must not assert it. Placeholder kept. |
| `nativeReplyInterrupted` | ja | English dropped the 'when the app closed' cause; ja 終了したため asserts it. Placeholder kept. |
| `nativeReplyInterrupted` | cn | New English drops the app-closed cause; text must not assert it. {name} kept. |
| `nativeReplyInterrupted` | zh-Hant | New English drops the 'when the app closed' cause; locale must not assert it. Placeholder kept. |
| `nativeReplyInterrupted` | de | English changed to '{name}'s reply was cut off'; the app-closed cause is removed. |
| `nativeReplyInterrupted` | es | New English drops the unproven app-closed cause; es still asserts it. |
| `nativeReplyInterrupted` | vi | English dropped the 'when the app closed' cause; vi must drop it too. {name} kept. |
| `negPrompt` | ko | Inconsistent term: other ko negPrompt entries use 네거티브 프롬프트, this one uses 부정. |
| `newMessageButtonBottomLeft` | vi | Phrasing 'Phía dưới' differs from sibling options 'Dưới cùng ...' in the same dropdown; align terms. |
| `newMessageButtonRightCenter` | vi | 'Trung tâm bên phải' is a calque; 'Giữa bên phải' matches the sibling position phrasing. |
| `noEffect` | vi | Wrong term: 'hiệu lực' means validity; the file uses 'hiệu ứng' for trigger effects. Also lowercase against sibling empty states. |
| `noWaitForTranslate` | ko | English changed to name DeepLX scope and request pacing; current text lacks both. |
| `noWaitForTranslate` | ja | English changed to name DeepLX scope and the delay between requests; current ja omits both. |
| `noWaitForTranslate` | cn | English changed to add DeepLX scope and between-requests delay; current text lacks both. |
| `noWaitForTranslate` | zh-Hant | New English adds DeepLX scope and that the delay between requests is skipped; current text omits both. DeepLX spelling matches deeplXUrl. |
| `noWaitForTranslate` | de | Follows new English; call site translator.ts:235 skips the pacing delay only for deeplX. Both verifiers' shorter wording keeps scope and meaning for a checkbox. |
| `noWaitForTranslate` | es | New English adds DeepLX scope and the between-requests delay; current Title Case text lacks both. |
| `noWaitForTranslate` | vi | English changed to say DeepLX-only and between requests; current vi omits both. |
| `note` | cn | Inconsistent term: cn uses 备注 for notes (settingsShellPersonaNote, chatNote); 说明 means description. |
| `openRouterMiddleOut` | cn | Wrong term: 中间输出 means 'intermediate output', but Middle Out is an OpenRouter API feature name; zh-Hant, de, es, vi keep it untranslated. |
| `openRouterSortByProvider` | ko | Wrong term: 회사 (company) for provider; every other ko provider label uses 제공자. |
| `openRouterSortByProvider` | cn | Inconsistent term: sibling OpenRouter provider labels use 提供商, this uses 厂商. |
| `operator` | vi | Wrong term: 'Nhà điều hành' means a human operator; vi.ts already uses 'Toán tử' for trigger operator (line 1854). |
| `others` | vi | Wrong meaning: 'Người khác' means other people, but this is a section label; vi.ts line 1632 already uses 'Khác'. |
| `othersUi.noDescription` | zh-Hant | Term inconsistency: description field is 描述/角色描述 elsewhere in zh-Hant, not 說明. |
| `outputImageModal` | ko | English changed to 'Image output'; remove jargon 모달 to match. |
| `outputImageModal` | ja | English changed to 'Image output'; ja 'モーダル' jargon no longer matches the new meaning. |
| `outputImageModal` | cn | English changed to 'Image output'; 模态框 jargon no longer matches. 图像 matches existing cn term. |
| `outputImageModal` | zh-Hant | New English is 'Image output', replacing jargon 'Modal'; 視窗 no longer matches. |
| `outputImageModal` | de | English changed to 'Image output'; drops the 'Modal' jargon. |
| `outputImageModal` | es | New English is 'Image output'; 'Modal' jargon removed. Sentence case per MC-5630. |
| `outputImageModal` | vi | English changed to 'Image output'; drop the jargon 'Modal' to match. |
| `patternTaskSlowHint` | es | Gate 2: the sibling alertWaitSlowHint (same English opening 'Still working.') was changed from the imperative-sounding Sigue trabajando to Sigue en curso; the two must match. |
| `patternTaskToastsLabel` | ko | English changed to 'Tasks'; the region also holds finished or failed toasts, so drop 실행 중인. |
| `patternTaskToastsLabel` | ja | English changed to 'Tasks'; 実行中 would still claim running-only toasts. |
| `patternTaskToastsLabel` | cn | English changed to 'Tasks'; the region also holds finished or failed toasts, so drop 正在运行的. |
| `patternTaskToastsLabel` | zh-Hant | New English is 'Tasks'; drop the 'running' qualifier. 工作 matches term in patternTaskToastMoreLabel. |
| `patternTaskToastsLabel` | de | English changed to 'Tasks'; locale must follow the new English. |
| `patternTaskToastsLabel` | es | English changed to 'Tasks'; the region also holds finished or failed task toasts, so 'en curso' is now wrong. |
| `patternTaskToastsLabel` | vi | English changed to 'Tasks'; the region also holds finished tasks, so drop 'đang chạy'. |
| `persona` | vi | Gate 2: the Settings page title (settingsShellPagePersonas) and about 220 other vi strings say Persona; the chip text homePersonaChip is changed to match by the E6L PR. |
| `personaBindedSuccess` | ko | Drops 'to this chat' (scope of the binding) and adds filler; the English names the chat. Restores meaning, keeps 바인드 and the confirm's formal register. |
| `personaBindedSuccess` | ja | Drops 'to this chat', which the English names and the other locale edits restore. Binding is per chat, so scope matters. |
| `personaBindedSuccess` | cn | Drops 'to this chat', the object the persona is bound to; restore scope from English. |
| `personaBindedSuccess` | zh-Hant | Drops 'to this chat' and the final period; align with confirm text 綁定至此對話 and 使用者人設. |
| `personaBindedSuccess` | de | Drops 'to this chat' from English; 'erfolgreich' is added filler. |
| `personaBindedSuccess` | es | Drops the object 'to this chat' from English; 'exitosamente' is filler. |
| `personaBindedSuccess` | vi | Drops 'to this chat' object from English; 'thành công' filler removed. |
| `personaUnbindedSuccess` | ko | Drops 'from this chat'; the English names the chat. Restores the scope, keeps 언바인드 and the formal register. |
| `personaUnbindedSuccess` | ja | Drops 'from this chat', which the English names. Restores the scope of the unbind. |
| `personaUnbindedSuccess` | cn | Drops 'from this chat'; restore scope from English. |
| `personaUnbindedSuccess` | zh-Hant | Drops 'from this chat' and the final period; align with confirm text 此對話綁定的使用者人設. |
| `personaUnbindedSuccess` | de | Drops 'from this chat' from English; 'erfolgreich' is added filler. |
| `personaUnbindedSuccess` | es | Drops the object 'from this chat' from English; 'exitosamente' is filler. |
| `personaUnbindedSuccess` | vi | Drops 'from this chat' object from English; 'thành công' filler removed. |
| `personality` | vi | Wrong/colliding term: 'Nhân cách' is the persona term; vi.ts uses 'Tính cách' for personality (lines 546, 3782). |
| `playground.embeddingSharedSettingsNote` | cn | Gate 2 round 2: the note quotes the field label proxyAPIKey, which this PR shortened in cn; the quote must match the label. |
| `playground.embeddingSharedSettingsNote` | es | Gate 2 round 2: the note quotes the field label proxyAPIKey, which this PR shortened in es; the quote must match the label. |
| `playground.inlayEmpty` | cn | Inconsistent term: cn uses 内嵌 for inlay across backup and UI strings, here 内联. |
| `playground.inlayEmpty` | vi | Inconsistent term: 'nội tuyến' vs 'Inlay' used across vi.ts for inlay (lines 838, 1919, 3885, 4224). |
| `playground.inlayExplorer` | cn | Inconsistent term: 内联 should be 内嵌 as used for inlay elsewhere in cn. |
| `playground.inlayTotalAssets` | de | Plural logic: count 1 yields 'Insgesamt 1 Ressourcen'; this form is number-neutral, {count} kept once. |
| `playground.inlayTotalAssets` | es | Plural rule: 'Total 1 recursos' is ungrammatical for one and the string has no plural form. A count-neutral wording is correct for 0, 1 and 12345. |
| `playground.videoNoDuration` | ko | New English says duration could not be read, not that none exists; keeps 비디오/재생 시간 terms. |
| `playground.videoNoDuration` | ja | English now says duration could not be read, not that none exists; matches app knowledge. |
| `playground.videoNoDuration` | cn | English changed to 'Couldn't read this video's duration'; old text claimed no duration exists. |
| `playground.videoNoDuration` | zh-Hant | New English says duration could not be read, not that none exists; the old text overclaims. |
| `playground.videoNoDuration` | de | English changed to 'Couldn't read this video's duration'; current text claims no duration exists. |
| `playground.videoNoDuration` | es | English changed to "Couldn't read this video's duration"; matches es 'No se pudo' error style and 'video' spelling. |
| `playground.videoNoDuration` | vi | New English says duration could not be read, not that none exists. |
| `plugin` | vi | 'Cắm vào' means 'plug in' (verb), wrong for the noun heading; other strings use 'plugin'. |
| `pluginImportNothing` | ko | New English says 'Nothing was imported.'; old text claimed no plugin data, wrong after read or thumbnail failure. Keeps 임포트. |
| `pluginImportNothing` | ja | English now says nothing was imported; current text claims there is no data, wrong after read failures. |
| `pluginImportNothing` | cn | English changed to 'Nothing was imported.'; old text claimed no data, wrong after read or thumbnail failure in the offers. |
| `pluginImportNothing` | zh-Hant | New English is 'Nothing was imported.'; old text claims no data exists, wrong after read failures in offers. |
| `pluginImportNothing` | de | English changed to 'Nothing was imported.'; current text claims no data exists, wrong after read failure. |
| `pluginImportNothing` | es | English changed to 'Nothing was imported.'; old text claimed no data, which is wrong after read or thumbnail failures. |
| `pluginImportNothing` | vi | New English 'Nothing was imported.' is outcome-only; old text claimed there was no plugin data. |
| `pluginProviderNotFound` | ko | New English says 'Plugin not available'; current claims '알 수 없는/감지되었습니다', an unguaranteed cause. Politeness ending kept. |
| `pluginProviderNotFound` | ja | English changed to 'Plugin not available'; current text claims detection of an unknown plugin. Keeps existing ください remedy form. |
| `pluginProviderNotFound` | cn | New English says Plugin not available; current asserts detection of an unknown plugin, which the call site does not guarantee. |
| `pluginProviderNotFound` | zh-Hant | New English says 'Plugin not available'; current claims detection of an unknown plugin and lacks the final period. |
| `pluginProviderNotFound` | de | New English says Plugin not available; current text claims unknown plugin and detection. Rewritten in Sie, dropping Bitte and erkannt. |
| `pluginProviderNotFound` | es | English changed to 'Plugin not available'; current claims detection of an unknown plugin and adds 'Por favor'. Tú register kept. |
| `pluginProviderNotFound` | vi | English changed to 'Plugin not available'; drops detection claim and 'Vui lòng' absent from English; mô hình kept. |
| `pluginsPage.accessIpc` | ko | New English 'can talk with' states permission only; current 통신해요 asserts activity. 해요체 and {count} kept. |
| `pluginsPage.accessIpc` | ja | English changed to 'can talk with'; current text states activity, not permission. {count} kept. |
| `pluginsPage.accessIpc` | de | English changed to 'can talk with'; current states activity ('kommuniziert'). Rewritten to permission wording, keeping {count} and Plugin(s). |
| `pluginsPage.accessIpc` | es | English changed to 'can talk with'; current states ongoing communication where only permission is known. Placeholder and (s) structure kept. |
| `pluginsPage.accessIpc` | vi | English changed to 'can talk with'; permission, not activity. Placeholder {count} kept. |
| `pluginsPage.add` | ko | Does not match English "Add plugin"; "+" duplicates the PlusIcon and is read in the aria-label. |
| `pluginsPage.bootLoadAskOne` | vi | Inconsistent term: capital 'Plugin' mid-sentence while every other string uses lowercase 'plugin'. |
| `pluginsPage.resultAllCurrent` | ko | Follows the approved English 'No updates found': the previous text dropped 'found', which kept the line claiming that plugins without an update URL are up to date. |
| `pluginsPage.resultAllCurrent` | ja | English changed to 'No updates found'; current text claims all are up to date. Wording matches neighbor 'アップデート' in resultUpdates. |
| `pluginsPage.resultAllCurrent` | cn | English changed to 'No updates found'; current text still claims all are up to date. Matches neighbors' terms (更新). |
| `pluginsPage.resultAllCurrent` | zh-Hant | English changed to 'No updates found'; current text still says all are up to date. Matches resultUpdates term 更新. |
| `pluginsPage.resultAllCurrent` | de | Locale must follow the new English 'No updates found'; current text still claims everything is up to date. |
| `pluginsPage.resultAllCurrent` | es | English changed to 'No updates found'; 'Todo está al día' overclaims for unchecked plugins and no longer matches. |
| `pluginsPage.resultAllCurrent` | vi | English changed to 'No updates found'; current text says all are latest. Rewritten to match new English. |
| `postFile` | es | 'Publicar' means publish to the web; control attaches a file. Wrong term for UI object; es uses 'Adjuntar/adjunto' elsewhere. |
| `postFile` | vi | 'Đăng tập tin' means publish a file online; the control attaches a file to the message. 'tệp' is the dominant term. |
| `presetLockTitle` | zh-Hant | Gate 2 round 2: the panel's help and both notes say 預設集 on the current base (the E6L PR changed them), so the heading is the only 預設 left; 預設 alone reads as 'default'. |
| `presets` | cn | Wrong term: 默认设置 means default settings; cn uses 预设 for presets everywhere else. |
| `presets` | vi | Lowercase heading label; every other vi label for this term (preset: "Cài đặt trước") is capitalized, and English is "Presets". |
| `promptInfoEmptyMessage` | cn | Inconsistent term: 提示信息 reads as a notice; locale uses 提示词 for prompt. |
| `promptInfoEmptyText` | cn | Inconsistent term: 提示文本 versus 提示词 used for prompt elsewhere. |
| `promptInfoEmptyToggle` | ko | New English is past tense, per message; current present-tense text no longer matches it. |
| `promptInfoEmptyToggle` | ja | New English says toggles were inactive for this message (snapshot); current 現在有効 states present state. Meaning mismatch. |
| `promptInfoEmptyToggle` | cn | New English says no toggles were active for this message (snapshot); current 当前 implies present state. |
| `promptInfoEmptyToggle` | zh-Hant | English changed to a snapshot statement; 目前 implies present state. Rewritten to match new English; sibling toggle term 開關 kept. |
| `promptInfoEmptyToggle` | de | English changed to snapshot wording; 'Derzeit' implied present state. Sie-neutral, matches neighbouring promptInfoEmptyMessage. |
| `promptInfoEmptyToggle` | es | English changed to a snapshot for this message; current text says 'actualmente'. Keeps the existing term interruptores. |
| `promptInfoEmptyToggle` | vi | English changed to snapshot wording for this message; also fixes term to 'công tắc' matching the Toggles label. |
| `promptInfoInsideChat` | cn | Inconsistent term: 提示信息 versus 提示词 for prompt. |
| `promptPreprocess` | vi | "nhanh chóng" means 'quickly', mistranslating 'prompt'; use the locale's term lời nhắc. |
| `promptTemplate` | vi | "nhắc nhở" is inconsistent with the locale's "lời nhắc" for prompt. Related: usePromptTemplate (vi.ts ~2568) has the same term. |
| `promptTextInfoInsideChat` | cn | Inconsistent term: 提示文本 versus 提示词 for prompt. |
| `provider` | cn | Inconsistent term: cn uses 提供商 for providers across settings and errors; 提供者 is the outlier. |
| `provider` | vi | "Các nhà cung cấp" is plural for a single-value field label; English is singular. |
| `providerURL` | de | Term inconsistent: other de strings (settingsShellAdvAutoFill, autoFillRequestURL) use Anfrage-URL; Anfragen- is plural. |
| `proxyAPIKey` | cn | Adds 代理 not in English; field is also used for custom embedding and custom model keys. |
| `proxyAPIKey` | es | Adds 'del Proxy' absent from English; label also appears in custom model and embedding settings where it is not a proxy. |
| `proxyRequestModel` | de | Term inconsistent: de uses Anfrage for request everywhere; Anforderung is a different word. |
| `proxyRequestModel` | vi | Adds 'proxy' absent from English; field also appears in custom-model settings where it is not a proxy. Uses correct mô hình. |
| `quickPreset` | cn | Wrong term: 默认 for preset makes the shortcut hint misleading; use 预设. |
| `quickPreset` | vi | "Chỉ mục cài sẵn" is inconsistent with "cài đặt trước" used in the same sentence. |
| `rangeStart` | vi | Inconsistent with sibling rangeEnd "Cuối phạm vi"; "Phạm vi bắt đầu" breaks the pair. |
| `regexScript` | cn | Drops 'Script'; identical to regex key, while cn uses 正则脚本 for regex scripts elsewhere. |
| `rememberToolUsage` | zh-Hant | Current text says 'tool permissions' but the setting keeps tool call records in later requests; wrong object, English says usage. |
| `renameFolder` | cn | Wrong term: 数据夹 is Traditional usage; cn uses 文件夹 (chatShellRenameFolder). |
| `replaceGlobalNote` | de | Term inconsistent: de elsewhere uses Globale Notiz (globalNote); Globalnote is a nonstandard compound. |
| `replaceGlobalNote` | vi | The same locale's help text for this field uses "ghi chú chung"; "toàn cầu" is an inconsistent term. |
| `replyNoticePublicTitle` | ja | Inconsistent term: sibling reply strings use 返信, this one uses 応答 for the same reply. |
| `replyNoticeText` | ja | Inconsistent term: sibling reply strings use 返信, this one uses 応答; English is just 'Replied'. |
| `requestretrys` | de | Term inconsistent: Anforderung vs Anfrage used elsewhere for request. |
| `reroll` | vi | "tái sinh" (rebirth) is wrong and lowercase; other vi strings use "Tạo lại" for regenerate. |
| `restoreCheckingOtherTabs` | zh-Hant | Inconsistent term: sibling restore step and title keys use 還原, this one uses 復原 (which also means undo). |
| `sbRaw` | ko | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | ja | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | cn | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | zh-Hant | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | de | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | es | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `sbRaw` | vi | Follows the English changed at Gate 2 ('Plain text'; the pressed state shows the evaluated output, not the source). |
| `seasonalGameTimeUp` | cn | ASCII comma inside Chinese text; cn file uses fullwidth punctuation. |
| `seasonalGameTimeUp` | zh-Hant | Inconsistent punctuation: ASCII comma in zh-Hant, where the file uses fullwidth punctuation. |
| `seasonalLogoHelp` | cn | ASCII comma mixed with fullwidth period; use fullwidth comma. |
| `seasonalLogoHelp` | zh-Hant | Punctuation inconsistency: file uses fullwidth comma (944 vs 25 ASCII). 頂欄 stays; 頂端列 labels a different UI object, so that change is taste. |
| `seasonalSantaHat` | cn | ASCII comma inside Chinese text; use fullwidth comma. |
| `seasonalSantaHat` | zh-Hant | Inconsistent punctuation: ASCII comma in zh-Hant, where the file uses fullwidth punctuation. |
| `selectFile` | vi | Inconsistent term: vi uses "tệp" for file (287 uses) versus "tập tin" (3). |
| `selective` | vi | Label starts lowercase; other vi strings name this option "Chọn lọc" capitalized. |
| `sendWithEnter` | cn | Mistranslated parenthetical ('取消检查', 'Enter更改为消息传送') adds help text absent from English; match English like zh-Hant. |
| `sendWithEnter` | de | Locale appends a garbled Shift+Enter note ("beim Entpacken") absent from English; matches English meaning only after removal. |
| `sendWithEnter` | es | Locale adds a garbled parenthetical (Shift+Enter, 'Transmisión de Mensajes') absent from English and missing a space; match English. |
| `sendWithEnter` | vi | Adds an unguaranteed, garbled parenthetical not in English and lacks a space; label must match English. |
| `setNodePassword` | ja | Adds a cause ("for security") that English does not state; prompt only asks to set a password. |
| `setNodePassword` | cn | Adds a purpose ('提升安全性') not in English 'Set a password'; prompt only asks for a password. |
| `setNodePassword` | zh-Hant | Adds unguaranteed purpose claim ('to improve security') absent from English 'Set a password'. |
| `setNodePassword` | de | English is "Set a password"; locale adds "für die Sicherheit" and "Ihr" not in English (stale wording). |
| `setNodePassword` | es | Adds 'para la seguridad' and a possessive that English lacks; prompt asks to set a new password. Match English. |
| `setNodePassword` | vi | Adds "to secure" purpose not in English; prompt should match "Set a password". |
| `settingsExported` | zh-Hant | Inconsistent term: mixed-in English 'Bug' vs file's 錯誤回報; missing final period matching English. |
| `settingsPage.botPrefix` | es | Gate 2: its siblings in the same Ooba prefix list (userPrefix, systemPrefix, systemMessage, startMessage) were capitalised in this PR. |
| `settingsPage.comfyCorsNotice` | ko | Stray literal quote marks wrap the Korean string; English has none. Remove them, keep the flag exact. |
| `settingsPage.imageReference` | cn | Term fix 图像 to 图片: the select this label sits in offers 上传图片 and 使用角色图片, and zh-Hant says 圖片參考; the rest of the image-generation area of cn says 图像, so this is a choice that follows the select's own ... |
| `settingsPage.nodeIdExample` | es | Spanish does not combine 'p. ej.' with 'etc.' (redundant); matches English example. |
| `settingsPage.proxyKeyPlaceholder` | de | Inconsistent capitalization: sibling leaveBlank placeholders and English start capitalized; text starts lowercase. |
| `settingsPage.proxyKeyPlaceholder` | es | Lowercase start inconsistent with sibling placeholders (sentence case, MC-5630). |
| `settingsPage.proxyKeyPlaceholder` | vi | Inconsistent capitalization: English and sibling leaveBlankDefault placeholders start with a capital. |
| `settingsPage.startMessage` | es | Rendered as a row label; lowercase breaks sentence case (MC-5630) used by other es labels. |
| `settingsPage.startMessage` | vi | Visible row label starts lowercase; studioPresetOobaStartMessage and other vi labels are capitalized. Consistency within locale. |
| `settingsPage.systemMessage` | es | Rendered as a row label; lowercase breaks sentence case (MC-5630). |
| `settingsPage.systemMessage` | vi | Visible row label starts lowercase; studioPresetOobaSystemMessage is capitalized. Consistency within locale. |
| `settingsPage.systemPrefix` | es | Rendered as a row label; lowercase breaks sentence case (MC-5630). |
| `settingsPage.systemPrefix` | vi | Visible row label starts lowercase; studioPresetOobaSystemPrefix is capitalized. botPrefix (other shard) needs the same fix. |
| `settingsPage.uploadingImage` | ko | Typo: two dots instead of the three-dot ellipsis in English; inconsistent with other ellipsis strings. |
| `settingsPage.userPrefix` | es | Rendered as a row label; lowercase breaks sentence case (MC-5630). |
| `settingsPage.userPrefix` | vi | Visible row label starts lowercase; studioPresetOobaUserPrefix is capitalized. botPrefix (other shard) needs the same fix. |
| `settingsPage.webuiTunnelNotice` | ko | English advises a tunnel (reworded from 'must'); locale 해야 합니다 adds a requirement the call site does not guarantee. |
| `settingsPage.webuiTunnelNotice` | ja | English advises a tunnel; 使用する必要があります adds an unguaranteed requirement. Same modality fix as all locales. |
| `settingsPage.webuiTunnelNotice` | cn | English advises a tunnel; 必须…才能 states a hard requirement the app does not guarantee. Fidelity to current English. |
| `settingsPage.webuiTunnelNotice` | zh-Hant | English advises a tunnel; 必須…才能 overclaims. Matches cn fix, Traditional characters kept. |
| `settingsPage.webuiTunnelNotice` | de | 'Sie müssen' adds a requirement English only advises; Sie register kept. |
| `settingsPage.webuiTunnelNotice` | es | 'Debes usar' adds a requirement English only advises; tú register of the locale kept. |
| `settingsPage.webuiTunnelNotice` | vi | 'Bạn phải dùng' adds a requirement English only advises; imperative matches English. |
| `settingsShellAdvGates` | zh-Hant | 解鎖功能 implies locked or paid features; the toggles only show hidden sections, matching English 'Revealing' and cn 顯示. |
| `settingsShellAdvMaybeDead` | ko | Adds an unguaranteed claim ('app maker is checking') absent from English and the call site; ui-copy: no cause the app does not know. |
| `settingsShellDataRestoreFileHint` | ko | English changed to 'matching data'; Korean must say only matching data is replaced (restricts overclaim for settings-only .rtb). |
| `settingsShellDataRestoreFileHint` | ja | English changed to 'matching data'; ja must say only matching data is replaced. |
| `settingsShellDataRestoreFileHint` | cn | English changed to 'matching data'; cn lacked the qualifier, so it overclaims for settings-only .rtb. |
| `settingsShellDataRestoreFileHint` | zh-Hant | English changed to 'matching data'; locale must say it replaces only the matching data. |
| `settingsShellDataRestoreFileHint` | de | English changed to 'matching data'; German must say it replaces only the matching data. No pronoun, register unaffected. |
| `settingsShellDataRestoreFileHint` | es | English changed to 'matching data'; locale must say only matching data is replaced. |
| `settingsShellDataRestoreFileHint` | vi | Follows the new English ('matching'); keeps the opening 'Một tệp' (A ... file) of the English and of the base text. |
| `settingsShellDataScopeFull` | ko | English changed to 'Full backup'; '전체 백업' matches and agrees with ScopeFullRtbHint and ScopeSettingsHint wording. |
| `settingsShellDataScopeFull` | ja | English changed to 'Full backup'; matches ja term フルバックアップ used in ScopeFullRtbHint. |
| `settingsShellDataScopeFull` | cn | English changed from 'Everything' to 'Full backup'; matches 完整备份 already used in settingsShellDataScopeFullRtbHint. |
| `settingsShellDataScopeFull` | zh-Hant | English changed to 'Full backup'; '完整備份' matches the existing term in ScopeFullRtbHint. |
| `settingsShellDataScopeFull` | de | English changed to 'Full backup'; 'Alles' overclaims. Matches 'vollständiges Backup' in ScopeFullRtbHint and 'Backup' term used in the block. |
| `settingsShellDataScopeFull` | es | Follows the new English 'Full backup'; the rest of the backup chooser says respaldo (settingsShellDataBackup, settingsShellDataScopeSettingsHint, settingsShellDataScopeRtbOnly and the Full hint edite... |
| `settingsShellDataScopeFull` | vi | English changed to 'Full backup'; matches vi 'bản sao lưu đầy đủ' used in neighbouring scope strings. |
| `settingsShellDataScopeFullRtbHint` | es | Inconsistent term: 'copia de seguridad' while the sheet and file use 'respaldo' (settingsShellDataScopeSettingsHint, DataScopeRtbOnly). |
| `settingsShellHkActions.persona` | ko | English changed to 'Persona list'; current text says change persona, which the key does not do. Matches ko '페르소나 목록' term. |
| `settingsShellHkActions.persona` | ja | English changed to 'Persona list'; ja must match, using ペルソナリスト as in personaListEmptyNotice. |
| `settingsShellHkActions.persona` | cn | English changed to 'Persona list'; cn must name the list, using file term 人设 (settingsShellPagePersonas). |
| `settingsShellHkActions.persona` | zh-Hant | English changed to 'Persona list'; 人設清單 matches the existing zh-Hant term in personaListEmptyNotice. |
| `settingsShellHkActions.persona` | de | English changed to 'Persona list'; locale must now name the list, not claim a change (matches existing 'Persona-Liste'). |
| `settingsShellHkActions.persona` | es | New English is 'Persona list'; current 'Cambiar de persona' overclaims. 'Personas' matches es page label settingsShellPagePersonas. |
| `settingsShellHkActions.persona` | vi | English changed to 'Persona list'; 'Đổi persona' no longer matches. Keeps persona term used in vi. |
| `settingsShellHkActions.toggleLog` | ko | English changed to 'Request log'; key opens request log. Uses existing ko term '요청 로그'. |
| `settingsShellHkActions.toggleLog` | ja | English changed to 'Request log'; ja uses リクエストログ elsewhere (ShowLog, requestLog). |
| `settingsShellHkActions.toggleLog` | cn | English changed to 'Request log'; 请求日志 is the existing cn term (requestLog, noRequestLogs). |
| `settingsShellHkActions.toggleLog` | zh-Hant | English changed to 'Request log'; 請求記錄 is the established zh-Hant term (ShowLog, requestLog). |
| `settingsShellHkActions.toggleLog` | de | English changed to 'Request log'; use existing de term 'Anfrageprotokoll' (de.ts requestLog) instead of vague 'umschalten'. |
| `settingsShellHkActions.toggleLog` | es | New English is 'Request log'; 'Solicitudes' is the es term for requests (settingsShellAdvRequest); 'Alternar registro' is vague. |
| `settingsShellHkActions.toggleLog` | vi | English changed to 'Request log'; uses vi term 'Nhật ký yêu cầu' as elsewhere in file. |
| `settingsShellInputLongPressEditHint` | ko | English changed: trigger is a long press in a text field, not on a message. Keeps -요 register. |
| `settingsShellInputLongPressEditHint` | ja | English changed: trigger is a long press in a text field, not on a message; 入力欄 matches file terminology. |
| `settingsShellInputLongPressEditHint` | cn | English changed: trigger is a text field, not a message; cn uses 输入框 elsewhere. |
| `settingsShellInputLongPressEditHint` | zh-Hant | Follows new English (text field, not message); adopts 輸入框, the locale's consistent term for the input field. Traditional characters only. |
| `settingsShellInputLongPressEditHint` | de | English changed: trigger is a text field, not a message. Rewritten against new English, Sie-neutral. |
| `settingsShellInputLongPressEditHint` | es | English changed: trigger is a text field, not a message; current text still says message. |
| `settingsShellInputLongPressEditHint` | vi | English changed: trigger is a long press in a text field, not a message; vi said tin nhắn. Uses established term ô nhập. |
| `settingsShellInputMenuHypaHint` | ko | English changed: item is added only while a memory system is on; current text drops that condition. |
| `settingsShellInputMenuHypaHint` | ja | Follows new English condition; adopts verifier's メモリシステム, matching hypaV2Desc, supaDesc and hanuraiDesc. 記憶要約 kept to match the sibling label. |
| `settingsShellInputMenuHypaHint` | cn | English changed: item appears only while a memory system is on; 记忆系统 matches cn terminology. |
| `settingsShellInputMenuHypaHint` | zh-Hant | New English adds the condition that a memory system is on; current text omits it. |
| `settingsShellInputMenuHypaHint` | de | English changed: item appears only when a memory system is on. Added condition; term Gedächtnis matches neighbours. |
| `settingsShellInputMenuHypaHint` | es | English changed: item appears only while a memory system is on; current text omits that condition. |
| `settingsShellInputMenuHypaHint` | vi | English changed: item appears only while a memory system is on; vi lacked the condition. Uses file's term hệ thống bộ nhớ. |
| `settingsShellPersonaImportBad` | ko | English changed to 'No persona data found'; current text says 'a file', no longer matching and wrong for several files. Keeps 요 register. |
| `settingsShellPersonaImportBad` | ja | English changed to 'No persona data found'; singular 'このファイル' no longer matches, and wording follows ja 'メッセージが見つかりません' pattern. |
| `settingsShellPersonaImportBad` | cn | English changed to 'No persona data found'; current singular '此文件' no longer matches and misleads when several files were picked. |
| `settingsShellPersonaImportBad` | zh-Hant | English changed to 'No persona data found'; current text still says singular 'this file', which is wrong when several files were picked. |
| `settingsShellPersonaImportBad` | de | English changed to 'No persona data found'; current text still says 'Diese Datei', wrong for several picked files. |
| `settingsShellPersonaImportBad` | es | English changed to 'No persona data found'; current text still says singular 'Este archivo'. Rewritten to match, valid for one or several files. |
| `settingsShellPersonaImportBad` | vi | English changed to 'No persona data found'; current text is singular 'Tệp này', which is wrong when several files were picked. |
| `setup.chooseChatTypeOption1` | es | Spanish does not capitalize language names; sentence case for labels (MC-5630). |
| `setup.chooseChatTypeOption2` | es | Language name must be lowercase in Spanish; sentence case (MC-5630). |
| `setup.chooseChatTypeOption3` | es | Gate 2: options 1 and 2 of the same step now write language names in lower case; the Title Case of option 3 split the step. |
| `setup.chooseCheapOrMemoryOption2` | ko | Wrong term: 가격 means price, not Cheap. 저렴함 is the natural noun-form label. |
| `setup.chooseCheapOrMemoryOption3Desc` | ko | Cited option names must match the shown labels (consistent term): 저렴함 and 기억력. |
| `setup.chooseCheapOrMemoryOption3Desc` | ja | Wrong term: cites 記憶重視 but the sibling option label is 記憶力 (inconsistent reference to the shown control). |
| `setup.chooseCheapOrMemoryOption3Desc` | es | Cited option names must match the capitalized labels Económico and Memoria shown on the same step. |
| `showFirstMessagePages` | ko | Maintainer term is 첫 메시지, not 퍼스트 메시지; consistent with rest of file. |
| `showTranslationLoading` | de | 'Übersetzungsladen' reads as 'translation shop'; wrong term for loading indicator. |
| `sideMenuRerollButton` | cn | Wrong term: reroll button regenerates a reply, not reloads; matches cn settingsShellInputMenuReroll and reroll term 重新生成. |
| `sidebarUi.apiKeyEmptyPlaceholder` | ko | Inconsistent term: file uses 'API 키' everywhere else, not 'API Key'. |
| `sidebarUi.apiKeyEmptyPlaceholder` | ja | Mixed-in English 'API key'; ja uses APIキー 19 times elsewhere (consistent term). |
| `sidebarUi.apiKeyEmptyPlaceholder` | cn | Mixed-in English 'API Key'; cn uses 'API 密钥' 24 times elsewhere. |
| `sidebarUi.apiKeyEmptyPlaceholder` | zh-Hant | Mixed-in English 'API Key'; zh-Hant uses 'API 金鑰' 24 times elsewhere. |
| `sidebarUi.apiKeyEmptyPlaceholder` | de | Inconsistent term: de uses 'API-Schlüssel' everywhere else, not 'API Key'. |
| `sidebarUi.apiKeyEmptyPlaceholder` | es | Mixed-in English 'API Key'; es uses 'clave de API' (8 uses) elsewhere. |
| `sidebarUi.apiKeyEmptyPlaceholder` | vi | Mixed-in English 'API Key'; vi uses 'khóa API' 14 times elsewhere. |
| `sidebarUi.apiKeyOverridesGlobal` | ko | Inconsistent term: file uses 'API 키' everywhere else, not 'API Key'. |
| `sidebarUi.apiKeyOverridesGlobal` | ja | Mixed-in English 'API Key'; ja uses APIキー elsewhere (consistent term). |
| `sidebarUi.apiKeyOverridesGlobal` | cn | Mixed-in English 'API Key'; cn uses 'API 密钥' 24 times elsewhere. |
| `sidebarUi.apiKeyOverridesGlobal` | zh-Hant | Mixed-in English 'API Key'; zh-Hant uses 'API 金鑰' elsewhere. |
| `sidebarUi.apiKeyOverridesGlobal` | de | Inconsistent term: de uses 'API-Schlüssel' everywhere else, not 'API Key'. |
| `sidebarUi.apiKeyOverridesGlobal` | es | Mixed-in English 'API Key'; es uses 'clave de API' elsewhere. |
| `sidebarUi.apiKeyOverridesGlobal` | vi | Mixed-in English 'API Key'; vi uses 'khóa API' elsewhere. |
| `sidebarUi.customFlag` | de | Grammar: de text uses 'das Flag' (neuter) elsewhere; 'Benutzerdefinierte Flag' is wrong gender. |
| `sidebarUi.customFlag` | es | Gender disagreement: 'Flag Personalizada' vs masculine Flag in customFlags; keep title case like sibling normalFlag. |
| `sidebarUi.nSelected` | es | Plural agreement: '{count} seleccionados' is wrong for 1; count-first form works for every count with {count} kept. |
| `sidebarUi.nTriggersSelected` | es | Plural agreement: '{count} triggers seleccionados' is wrong for 1; this form works for every count. |
| `sidebarUi.normalFlag` | de | Grammar: de text uses 'das Flag' (neuter) elsewhere; 'Normale Flag' is wrong gender. |
| `sidebarUi.regexIn` | de | 'EIN:' reads as on/off; de help text names the fields IN and OUT, so keep IN. |
| `sidebarUi.regexOut` | de | 'AUS:' reads as on/off; de help text names the fields IN and OUT, so keep OUT. |
| `sidebarUi.ttsCut0` | ja | Inconsistent with sibling Cut 1-5 options that use full-width parentheses in the same select. |
| `slashDescTestLorebook` | zh-Hant | Inconsistent term: this locale writes Lorebook in Latin everywhere else (chatShellLoreUsed, settings), not 世界書. |
| `slashDescTestLorebook` | vi | Inconsistent term: vi UI uses 'Lorebook' for this object; 'sổ tri thức' survives only in the cardUpdate sheet, which keeps one term inside its own screen. |
| `slashReasonBusy` | es | Misspelled imperative: 'deténla' carries a wrong accent; correct form is 'detenla'. |
| `store2Boot.peerRecordPresets` | zh-Hant | Inconsistent term: 預設 alone reads as 'default'; the file uses 預設集 for presets, incl. skippedPresets. |
| `store2Boot.recoveryResultTitle` | ko | English changed to 'could not be completed'; ko must say the step could not be completed, not that it did not end. Keeps 습니다 register of recovery block. |
| `store2Boot.recoveryResultTitle` | ja | New English says the step could not be completed; current text says it did not complete, which is the old wording. |
| `store2Boot.recoveryResultTitle` | cn | English changed to 'could not be completed'; current text says 'not finished', so rewrite to match. |
| `store2Boot.recoveryResultTitle` | zh-Hant | English changed to 'could not be completed'; current '此步驟未完成' does not match it exactly. |
| `store2Boot.recoveryResultTitle` | de | English changed; German must now say the step could not be completed. |
| `store2Boot.recoveryResultTitle` | es | English changed; text now matches 'could not be completed' and fits bodies saying the step did not start. |
| `store2Boot.recoveryResultTitle` | vi | English changed to 'could not be completed'; current 'chưa hoàn tất' means 'not yet completed' and no longer matches. |
| `streaming` | cn | Inconsistent term: cn.ts uses 流式传输 elsewhere; 串流 is a Taiwan term and the string is wordy. |
| `studioBadgePersona` | zh-Hant | Inconsistent term: persona is 人設 across zh-Hant (e.g. chatShellChoosePersona), not 使用者角色. |
| `studioBannerNoLocks` | ko | English dropped the unverified 'not a secure connection' cause; ko must drop 보안 연결 아님 too (unguaranteed cause rule). |
| `studioBannerNoLocks` | ja | New English drops the unverified secure-connection cause; the Japanese must drop the parenthetical too. |
| `studioBannerNoLocks` | cn | English dropped the unverified 'not a secure connection' cause; remove the parenthetical. |
| `studioBannerNoLocks` | zh-Hant | English dropped the unverified cause '(not a secure connection)'; remove the parenthetical. |
| `studioBannerNoLocks` | de | English dropped the unverified secure-connection cause; German must drop it too. |
| `studioBannerNoLocks` | es | English changed; unverified cause (conexión no segura) removed. |
| `studioBannerNoLocks` | vi | English changed: unverified cause '(not a secure connection)' removed; locale must drop it too. |
| `studioBannerTrimmed` | ko | Ko says only some history is stored (capacity exceeded); English says oldest history was trimmed to fit the limit. Mismatch of outcome. |
| `studioBiasZeroed` | cn | ASCII comma in Chinese sentence; cn text uses full-width punctuation, so fix inconsistent punctuation. |
| `studioBiasZeroed` | zh-Hant | ASCII comma mixed into Chinese text; use full-width comma like surrounding strings. |
| `studioFormLoading` | ko | English now 'Loading…' because key also shows for forms and asset list; drop 기록 (history). |
| `studioFormLoading` | ja | New English is a generic 'Loading…' since the key also shows for forms and the asset list. |
| `studioFormLoading` | cn | English now generic 'Loading…'; key is shared by forms, history panel and asset list. |
| `studioFormLoading` | zh-Hant | English changed to generic 'Loading…'; key is shared by forms, history panel and asset list. |
| `studioFormLoading` | de | English changed to generic 'Loading…'; shared by forms, history and asset list. |
| `studioFormLoading` | es | English changed to generic 'Loading…'; key is shared by forms, history panel and asset list. |
| `studioFormLoading` | vi | English changed to 'Loading…'; 'lịch sử' is wrong where forms and the asset list load. |
| `studioHistoryStepDropped` | ko | English changed: step can't be replayed and was removed from history; drops Undo-only wording. Keeps 요 register of adjacent history notes. |
| `studioHistoryStepDropped` | ja | New English no longer mentions Undo and says the step was removed from history; current text is the old Undo wording. |
| `studioHistoryStepDropped` | cn | New English says step cannot be replayed and was removed; direction-neutral, covers Undo and Redo. |
| `studioHistoryStepDropped` | zh-Hant | English changed: step can no longer be replayed and was removed from history; direction-neutral, matches 歷程記錄 and 該步驟 wording. |
| `studioHistoryStepDropped` | de | English changed to replay/removed; direction-neutral. Adopt verifier's 'erneut angewendet' over media-like 'wiedergegeben'; no pronoun, so Sie unaffected. Site StudioScreen.svelte:202 serves undo and... |
| `studioHistoryStepDropped` | es | English changed to replay/removed, direction-neutral for undo and redo. Adopt 'volver a aplicar' instead of media-playback 'reproducir'; matches Deshacer/Rehacer neighbours' register. |
| `studioHistoryStepDropped` | vi | English changed to replay/removed, direction-neutral. Adopt verifier's 'áp dụng lại' with clear subject; 'phát lại' is playback wording and stilted. |
| `studioKindBasic` | cn | Gate 2 round 2: the same object as basicInfo (English 'Basic info'), which this PR changed from 基本数据 to 基本信息; 数据 renders 'Info' as data. |
| `studioLoreDecoHelp.additional_keys` | ja | Wording 「1つも…必要」 reads ambiguously (as 'not even one'); English requires one of the keys to match. |
| `studioLoreDecoHelp.ignore_on_max_context` | cn | Inconsistent term: same lore panel uses Token for the budget (studioLoreTestCut, studioLoreGlobalValues, settingsShellAdvLbToken); 令牌 is used only for auth tokens. |
| `studioLoreDecoHelp.ignore_on_max_context` | zh-Hant | Inconsistent term: studioLoreTestCut, loreorder and lorePlus use Token for the budget; 權杖 appears only for access tokens. |
| `studioLoreDecoHelp.priority` | cn | Inconsistent term: same lore panel and the loreBookToken budget label use Token; 令牌 is the auth-token term. |
| `studioLoreDecoHelp.priority` | zh-Hant | Inconsistent term: the lore budget is Token across zh-Hant (studioLoreTestCut, loreBookToken); 權杖 is the auth-token term. |
| `studioLoreDuplicate` | cn | Identical to Copy (studioLoreCopy) though the action differs; 复制一份 matches studioTgDuplicate term. |
| `studioLoreDuplicate` | zh-Hant | Wrong/inconsistent term: identical to studioLoreCopy (複製) in the same list, though Duplicate makes a copy in place. |
| `studioLoreImportFromNoEntries` | de | Inconsistent term: Lorebook here, Lore-Buch in the same dialog family and studio lore strings. |
| `studioLoreImportFromRestricted` | de | Inconsistent term: Lorebook versus Lore-Buch used across studio lore strings. |
| `studioLoreImportNone` | ko | English changed to "No lorebook entries were added."; current ko says the file has none, which contradicts the skipped sub-line. |
| `studioLoreImportNone` | ja | English changed to 'No lorebook entries were added.'; current text says the file has none, contradicting skipped sub-line. Uses ロアブック/エントリ as elsewhere in ja. |
| `studioLoreImportNone` | cn | English changed: now says no entries were added; current text says file has none. Term 世界书 matches studioLoreImportSkipped. |
| `studioLoreImportNone` | zh-Hant | English changed to 'No lorebook entries were added.'; the current text claims the file has none. Term Lorebook matches neighbors. |
| `studioLoreImportNone` | de | English changed to 'No lorebook entries were added.'; de must say this, keeping the Lore-Buch term used in studioLoreImportSkipped. |
| `studioLoreImportNone` | es | English changed to 'No lorebook entries were added.'; current es says the file has none, contradicting the skipped sub-line. Term kept from studioLoreImportSkipped. |
| `studioLoreImportNone` | vi | English changed to 'No lorebook entries were added.'; vi must say nothing was added. Keeps 'mục Lorebook' term from neighbors. |
| `studioLoreOptionUnused` | vi | Gate 2 round 2: quotes the label of the toggle above it (alwaysActive), now 'Luôn hoạt động'. |
| `studioLoreRestoreEarlierVisit` | zh-Hant | Inconsistent term: the History control (studioHistory) and sibling studioLoreRestoreChanged use 歷程記錄, this says 歷史記錄. |
| `studioLoreSettingsModuleNote` | cn | Register: neighbouring Studio lore strings (studioLoreTestScope, studioLoreTestNoChat) use 您; pronoun change only. |
| `studioLoreSettingsModuleNote` | zh-Hant | Pronoun inconsistent: the same Studio lore flow uses 您 (studioLoreTestScope, TestNoChat). |
| `studioLoreTestNoAttribution` | es | Grammar: passive 'se' verb must agree with plural subject 'las entradas' (pudieron). |
| `studioMembersRestoreEarlierVisit` | zh-Hant | Gate 2 round 2: the control these strings name is the History button, whose label is 歷程記錄 (studioHistory); the sibling studioLoreRestoreEarlierVisit was already fixed, so the other three panes must a... |
| `studioMembersStepTalk` | es | Gate 2 round 2: the history step of the group talk-level edit, whose control is now 'Locuacidad' (talkness, groupTalkLevel); 'hablatividad' is not a Spanish word. |
| `studioModuleListCreatePrompt` | vi | Inconsistent term case: mid-sentence module is lowercase mô-đun elsewhere (studioModuleSharedIdCopy, McpOnly). |
| `studioModuleListNameNeeded` | vi | Inconsistent term case: mid-sentence module is lowercase mô-đun elsewhere in vi. |
| `studioPresetAuxEmotion` | cn | Inconsistent term: cn labels use 情绪 for emotion (emotion, emotionPrompt, Fallback sibling); 情感 mismatches. |
| `studioPresetAuxEmotion` | zh-Hant | Inconsistent term: this locale uses 情緒 for emotion (emotion labels, sibling FallbackListEmotion), not 情感. |
| `studioPresetBiasDuplicate` | ko | Current text drops 'more than once'; it no longer says the token is duplicated. |
| `studioPresetEditTemplateItems` | ko | Inconsistent term: 클래식 편집기 here, but 기존 편집기 is used for the same editor across Studio strings. |
| `studioPresetEditTemplateItems` | ja | Inconsistent term: every other ja string says 従来のエディタ for the classic editor, this one says クラシックエディター. |
| `studioPresetFallbackListEmotion` | cn | Half-width colon differs from Aux siblings; keep dominant term 情绪, adopting both verifier revisions. |
| `studioPresetFallbackListEmotion` | zh-Hant | Half-width colon inconsistent with full-width Aux siblings on the same form; matches cn fix. |
| `studioPresetFallbackListMain` | cn | Half-width colon inconsistent with sibling Aux labels (full-width). |
| `studioPresetFallbackListMain` | zh-Hant | Half-width colon inconsistent with full-width Aux siblings on the same form. |
| `studioPresetFallbackListMemory` | cn | Half-width colon inconsistent with sibling Aux labels (full-width). |
| `studioPresetFallbackListMemory` | zh-Hant | Half-width colon inconsistent with full-width Aux siblings on the same form. |
| `studioPresetFallbackListOtherAx` | cn | Half-width colon inconsistent with sibling Aux labels (full-width). |
| `studioPresetFallbackListOtherAx` | zh-Hant | Half-width colon inconsistent with full-width Aux siblings on the same form. |
| `studioPresetFallbackListTranslate` | cn | Half-width colon inconsistent with sibling Aux labels (full-width). |
| `studioPresetFallbackListTranslate` | zh-Hant | Half-width colon inconsistent with full-width Aux siblings on the same form. |
| `studioPresetNaiFrequencyPenalty` | ko | Untranslated English while classic frequencyPenalty is 빈도 패널티 and sibling 반복 페널티 is localized (inconsistent term, mixed-in English). |
| `studioPresetNaiFrequencyPenalty` | ja | Inconsistent term: ja already uses 頻度ペナルティ for frequency penalty and localizes sibling penalty labels. |
| `studioPresetNaiFrequencyPenalty` | cn | Untranslated English while classic is 频率惩罚 and sibling 重复惩罚 is localized. |
| `studioPresetNaiFrequencyPenalty` | es | Untranslated English while classic is Penalización por Frecuencia and sibling Penalización por repetición is localized; sentence case matches siblings. |
| `studioPresetNaiFrequencyPenalty` | vi | Same term in vi classic label frequencyPenalty is 'Hình phạt tần số'; this one is left in English. |
| `studioPresetNaiPresencePenalty` | ko | Untranslated English; classic presensePenalty uses the maintainer's term 프리센스 패널티, sibling Nai labels localized. |
| `studioPresetNaiPresencePenalty` | ja | Inconsistent term: ja already uses 存在ペナルティ for presence penalty and localizes sibling penalty labels. |
| `studioPresetNaiPresencePenalty` | cn | Untranslated English while classic is 存在惩罚 and sibling 重复惩罚 is localized. |
| `studioPresetNaiPresencePenalty` | es | Untranslated English while classic is Penalización por Presencia; sentence case matches sibling Nai labels. |
| `studioPresetNaiPresencePenalty` | vi | Same term in vi classic label presensePenalty is 'Hình phạt có mặt'; this one is left in English. |
| `studioPresetNotUsed` | ko | English changed: 'yet' removed; ko drops '아직', keeps polite register. |
| `studioPresetNotUsed` | ja | New English drops 'yet'; removing まだ matches it exactly and avoids implying planned support. |
| `studioPresetNotUsed` | cn | English changed: 'yet' removed; drop 尚 so text states only that this version does not use it. |
| `studioPresetNotUsed` | zh-Hant | English changed: 'yet' dropped; 尚未 implied planned support, so state plain non-use. |
| `studioPresetNotUsed` | de | English changed to 'Not used by this version.'; drop 'noch' so the text no longer implies planned support. |
| `studioPresetNotUsed` | es | English changed: 'yet' removed; Spanish 'aún' must go. |
| `studioPresetNotUsed` | vi | English changed: 'yet' removed; vi 'chưa' implied planned support, so drop it to match new English. |
| `studioPresetOobaNoRepeatNgramSize` | ko | Untranslated English left in a label whose sibling sampler labels (길이 페널티, 반복 페널티) are Korean; mixed-in English rule. |
| `studioPresetOobaNoRepeatNgramSize` | ja | Mixed-in untranslated English: descriptive phrase, unlike Top K/Typical P names; ja siblings 繰り返しペナルティ and 長さペナルティ are translated. Spacing matches 'BOS トークン'. |
| `studioPresetOobaNoRepeatNgramSize` | cn | Untranslated English left in label while sibling Ooba labels are translated (mixed-in untranslated English). |
| `studioPresetOobaNoRepeatNgramSize` | zh-Hant | Untranslated English left in zh-Hant while sibling Ooba labels are translated; keep n-gram technical term. |
| `studioPresetOobaNoRepeatNgramSize` | de | Untranslated English left in a label whose sibling labels (Längenstrafe, Wiederholungsstrafe) are German: mixed-in English. |
| `studioPresetOobaNoRepeatNgramSize` | es | Mixed-in untranslated English: descriptive phrase, while es sibling Penalización por longitud is Spanish. Raw name no_repeat_ngram_size stays in its own key. |
| `studioPresetOobaNoRepeatNgramSize` | vi | Untranslated English left in vi while sibling Ooba labels are translated; mixed-in untranslated English. |
| `studioPresetSlotMenu` | cn | Inconsistent term: hotkey is 快捷键 throughout cn (settingsShellHk*); 单键 means single key. |
| `studioRegexRestoreEarlierVisit` | zh-Hant | Gate 2 round 2: the control these strings name is the History button, whose label is 歷程記錄 (studioHistory); the sibling studioLoreRestoreEarlierVisit was already fixed, so the other three panes must a... |
| `studioRegexTryCbsNotRun` | cn | ASCII colon inconsistent with full-width colons used in the surrounding cn strings (punctuation consistency). |
| `studioRegexTryTranslationEngine` | ko | Inconsistent term: refers to the Replace field as 바꾸기, but its label (studioRegexReplace) is 바꿀 내용. $n kept literal. |
| `studioRegexTryTranslationEngine` | cn | ASCII colon inconsistent with full-width colons in surrounding cn strings; $n literal preserved. |
| `studioRegexTryTranslationEngine` | vi | Names the field 'Thay thế' but the control label studioRegexReplace is 'Thay bằng'; inconsistent term for the UI object. |
| `studioScriptRestoreEarlierVisit` | zh-Hant | Gate 2 round 2: the control these strings name is the History button, whose label is 歷程記錄 (studioHistory); the sibling studioLoreRestoreEarlierVisit was already fixed, so the other three panes must a... |
| `studioScriptsLowLevelChange` | ja | Gate 2: the button opens the Studio node labelled studioKindAdvanced (詳細設定); 高度 named a section that does not exist under that name. |
| `studioScriptsLowLevelChange` | vi | Gate 2: the button opens the Studio node labelled studioKindAdvanced (Nâng cao), which the base text 'Trình độ cao' did not match. |
| `studioStepRestorePoint` | ko | English now 'Restored from a restore point'; '에서' states the source, '으로' reads as restoring to or using. |
| `studioStepRestorePoint` | ja | New English 'Restored from a restore point'; current text reads as the point itself being restored. |
| `studioStepRestorePoint` | cn | New English means restored from a restore point; current 已恢复到还原点 says restored 'to' it. |
| `studioStepRestorePoint` | zh-Hant | New English says restored from a restore point; current 還原到 means restored to the point, wrong direction. |
| `studioStepRestorePoint` | de | English changed to 'Restored from a restore point'; current German says the point itself was restored. |
| `studioStepRestorePoint` | es | English changed to 'Restored from a restore point'; Spanish must say restored from the point. |
| `studioStepRestorePoint` | vi | English changed to 'Restored from a restore point'; current vi says the point itself was restored. |
| `studioTgMarkGroupOpen` | cn | Inconsistent term: sibling studioTgCombinedUnclosed uses 闭合 for the same English 'never closed'. |
| `studioTgTypeSelect` | es | Inconsistent term: type name 'Opción' collides with 'Opciones' heading and option rows; studioTgFewOptions already calls the type 'opción múltiple'. |
| `successExport` | ko | New English is 'Exported and saved'; drop the false download-path claim, keeping the file's period style. |
| `successExport` | ja | English changed to 'Exported and saved'; drops the false download-folder claim. |
| `successExport` | cn | New English drops the fixed download-folder claim; cn still says download folder (and uses outlier 数据夹). |
| `successExport` | zh-Hant | English changed to 'Exported and saved'; drop the false download-folder claim. |
| `successExport` | de | English changed to 'Exported and saved'; current text still claims download directory. |
| `successExport` | es | New English is 'Exported and saved'; the current text still claims a download directory. |
| `successExport` | vi | English changed to 'Exported and saved'; current text still claims download directory. |
| `talkness` | es | Wrong term: 'Hablatividad' is not a Spanish word; use established 'Locuacidad' for talkativeness. |
| `talkness` | vi | Label starts lowercase; sibling groupTalkLevel uses 'Tính nói nhiều', inconsistent register/casing. |
| `taskParamModes.byModelNote` | vi | Gate 2 round 2: names the task rows by their labels; translator is now 'Trình dịch' and others is now 'Khác'. |
| `text` | vi | 'Chữ' is inconsistent with 'Văn bản' used for text across vi.ts (e.g. normalText). |
| `textBorder` | vi | 'Đề cương' means document outline, wrong term for text outlines; sibling uses 'Viền'. |
| `textColor` | vi | Word order reversed ('Văn bản màu' reads as colored text); wrong noun phrase. |
| `theme` | cn | 介面 is a Traditional form; cn uses 界面 elsewhere (界面语言 aside). Mixed-script term fix. |
| `theme` | vi | Label starts lowercase, inconsistent with other vi labels and headings. |
| `thinkingType` | vi | Stray capital 'Suy nghĩ' mid-label is inconsistent with vi casing of sibling labels. |
| `tokens` | vi | 'Mã thông báo' is inconsistent with 'Token' used in labels like thinkingTokens and bulkPreviousTokens. |
| `trailingDoubleQuote` | es | Wrong term: cita is a quotation, es uses comillas elsewhere. leadingDoubleQuote (shard E6S-10) must change to Comilla Doble Inicial to keep the pair. |
| `trailingSingleQuote` | es | Wrong term: cita is a quotation, es uses comillas elsewhere. leadingSingleQuote (shard E6S-10) must change to Comilla Simple Inicial to keep the pair. |
| `trailingSingleQuote` | vi | Gate 2: leadingSingleQuote was changed to Dấu nháy đơn (single quote); Dấu ngoặc đơn means parentheses, so the trailing row named the wrong mark and split from its leading pair. |
| `translate` | ko | Meaning mismatch ('translate code address') fixed; plain 번역 matches the other ko translate buttons at nested keys, so 번역하기 would be inconsistent. |
| `translate` | cn | Text '翻译代码地址' does not match English 'Translate' or any call site; wrong meaning. |
| `translate` | de | Text 'Code-Adresse übersetzen' does not match English 'Translate' or any call site; wrong meaning. |
| `translate` | es | Text does not match English or any call site ('código dirección' mistranslation); plain verb 'Translate'. |
| `translate` | vi | Text says 'translate code address', which matches no call site; English is plain 'Translate'. |
| `translateBeforeHTMLFormatting` | cn | Traditional character 於 mixed into Simplified cn; use 在. |
| `translator` | vi | 'Người phiên dịch' means a human; vi.ts uses 'trình dịch' for the tool (invalidTranslatorPresetFile). |
| `translatorType` | vi | 'dịch giả' means a human translator; it names the translation engine, align with 'trình dịch'. |
| `triggerCondVar` | vi | Meaning mismatch: 'Nếu có thể thay đổi' means 'if changeable'; English is 'If variable' and vi uses 'biến' for variable. |
| `triggerDesc.v2GetDisplayStateDesc` | ko | Typo '테이터' for '데이터'; inconsistent with the label of the same effect. |
| `triggerDesc.v2GetLorebookByIndex` | ko | New English adds 'by index'; current text omits it. Distinct from v2GetLorebookEntry (인덱스에서 ...) wording. |
| `triggerDesc.v2GetLorebookByIndex` | ja | English changed to 'Get lorebook by index'; current text duplicates deprecated v2GetLorebook label. |
| `triggerDesc.v2GetLorebookByIndex` | cn | New English adds 'by index'; cn lacks it and duplicates deprecated v2GetLorebook label; matches sibling 按名称 wording. |
| `triggerDesc.v2GetLorebookByIndex` | zh-Hant | English changed to 'Get lorebook by index'. Adopt verifier revision: 依索引取得 Lorebook already labels sibling v2GetLorebookEntry, so a distinct preposition avoids identical picker rows. |
| `triggerDesc.v2GetLorebookByIndex` | de | English changed to 'Get lorebook by index'; current duplicates the deprecated label. Mirrors sibling v2GetLorebookEntry wording. |
| `triggerDesc.v2GetLorebookByIndex` | es | New English adds 'by index'; keeps the file's capitalized 'Libro de Lore' term. |
| `triggerDesc.v2GetLorebookByIndex` | vi | New English adds 'by index'; current text omits it. Uses vi's existing 'chỉ số' term. |
| `triggerDesc.v2Impersonate` | ko | New English 'Add chat message'; current '대화 보내기' overclaims sending. |
| `triggerDesc.v2Impersonate` | ja | English changed to 'Add chat message'; 送信 overclaims since the effect only appends a message to the chat. |
| `triggerDesc.v2Impersonate` | cn | New English says add chat message; current 发送聊天 still claims sending. |
| `triggerDesc.v2Impersonate` | zh-Hant | New English is 'Add chat message'; 送出 overclaims. Uses file's 對話/訊息 terms. |
| `triggerDesc.v2Impersonate` | de | English changed to 'Add chat message'; the German 'Chat senden' overclaims and no longer matches. |
| `triggerDesc.v2Impersonate` | es | englishChanged: must say "Add chat message"; current "Enviar Chat" keeps the overclaim. |
| `triggerDesc.v2Impersonate` | vi | English changed to 'Add chat message'; current vi still says 'send'. Matches new English. |
| `triggerDesc.v2ImpersonateDesc` | ko | New English 'Add chat message as {{role}} with {{value}}'; placeholders kept once each. |
| `triggerDesc.v2ImpersonateDesc` | ja | English changed to 'Add chat message as {{role}} with {{value}}'; 送信 replaced by 追加, placeholders kept. |
| `triggerDesc.v2ImpersonateDesc` | cn | New English says add chat message as role; current says send content. Placeholders kept. |
| `triggerDesc.v2ImpersonateDesc` | zh-Hant | New English is 'Add chat message as role'; replaces 送出, placeholders kept. |
| `triggerDesc.v2ImpersonateDesc` | de | English changed to 'Add chat message as {{role}} with {{value}}'; German must drop 'senden'. Placeholders kept. |
| `triggerDesc.v2ImpersonateDesc` | es | englishChanged: must say "Add chat message as {{role}} with {{value}}"; placeholders kept. |
| `triggerDesc.v2ImpersonateDesc` | vi | English changed to 'Add chat message as {{role}}...'; vi still says 'send'. Interpolations kept. |
| `triggerDesc.v2SpliceArrayVarDesc` | ko | New English says 'at index {{start}}'; current omits 'index'. Adds only the word 인덱스. |
| `triggerDesc.v2SpliceArrayVarDesc` | cn | New English names index {{start}} explicitly; current text omits 索引. Placeholders kept. |
| `triggerDesc.v2SpliceArrayVarDesc` | de | English changed to index wording; German '{{start}}-ten Wert' reads as ordinal. Matches 'bei Index' used in sibling keys. |
| `triggerDesc.v2SpliceArrayVarDesc` | es | englishChanged: start is an index; current text reads it as an ordinal value. Placeholders kept. |
| `triggerDesc.v2SpliceArrayVarDesc` | vi | English now says index; vi 'làm giá trị {{start}}' reads as ordinal. Matches sibling label 'tại chỉ số'. |
| `triggerEffImperson` | ko | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | ja | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | cn | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | zh-Hant | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | de | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | es | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffImperson` | vi | Gate 2 round 2: follows the English 'Add chat message', and uses the same wording as this locale's label of the V2 effect (v2Impersonate), which the PR renamed first. |
| `triggerEffRunLLM` | cn | Inconsistent term: 主控模型 here vs 主模型 in triggerInputLabels.modelMain; sibling option uses 运行 not 执行. |
| `triggerEffSysPrompt` | de | Inconsistent term and extra article versus v2SystemPrompt 'Systemanweisung hinzufügen'; English has no article. |
| `triggerInputLabels.conditionGreaterEqual` | de | Spelling: 'gleich' after 'oder' is lowercase in German orthography. |
| `triggerInputLabels.conditionLessEqual` | de | Spelling: 'gleich' after 'oder' is lowercase in German orthography. |
| `triggerInputLabels.conditionTruthy` | de | Wrong term: 'Wahrhaftig' means truthful (of a person), not the programming concept. Keeps the English jargon like es and zh-Hant; the V1 operator label truthy gets the same fix in this PR. |
| `triggerInputLabels.conditionTruthy` | es | Wrong or inconsistent term: 'Verdadero' collides with boolTrue in the target select and loses truthy vs true; es language.truthy keeps 'Truthy'. |
| `triggerInputLabels.conditionTruthy` | vi | Inconsistent term: 'Đúng' collides with boolTrue 'Đúng' in the target select and loses truthy vs true; the verifier's double-parenthesis text is clunky, so use the English term. |
| `triggerInputLabels.flags` | es | Inconsistent term: 'Banderas' here, but v2RegexTestDesc and regex help text in es.ts use 'flags'/'Flags'. |
| `triggerInputLabels.role` | cn | Label 角色 equals its option roleChar 角色 (Character); cn already uses 身份 for role elsewhere, so this removes the term collision. |
| `triggerInputLabels.roleChar` | ko | Untranslated raw value 'char' shown as option text; English is 'Character'. |
| `triggerInputLabels.roleChar` | zh-Hant | Untranslated English 'char' shown as option; file uses 角色 for character (triggerOutput 角色回應時). |
| `triggerInputLabels.roleUser` | ko | Untranslated raw value 'user' shown as option text; ko uses 유저 for the user role (language.user). |
| `triggerInputLabels.roleUser` | zh-Hant | Untranslated English 'user' shown as option; file's user term is 使用者 (user key). |
| `triggerInputLabels.source` | ko | Wrong term: 대상 means target and ko already has 타겟. The field is the source text operand; 출처 (provenance) is used for lorebook sources, 소스 fits here. |
| `triggerInputLabels.sysHistoryEnd` | vi | Current word order reads 'the system ends history'; the English is a noun phrase naming an insert position (wrong meaning). |
| `triggerInputLabels.sysPromptEnd` | vi | Current word order reads as a clause ('system ends prompt'); English names a position in the system prompt. |
| `triggerInputLabels.sysStart` | vi | 'Hệ thống bắt đầu' reads as a clause; English is a position option, aligned with the two sibling fixes. |
| `triggerMatchLoose` | es | 'Sin Restricciones' is the wrong term for 'loosely'; adverb parallels sibling 'Coincidir Estrictamente' and its Title Case. |
| `triggerMatchLoose` | vi | 'Trận đấu' (sports match) is the wrong term; 'khớp' matches sibling 'Chế độ khớp'. Keep existing adjective 'lỏng lẻo'. |
| `triggerMatchRegex` | vi | 'Phù hợp với' is inconsistent with 'Chế độ khớp' and the sibling options; use the same verb. |
| `triggerMatchStrict` | vi | 'Trận đấu' means a sports match; wrong term for matching. |
| `triggerScript` | cn | Drops 'script' from 'Trigger script'; collides with trigger label; 触发器脚本 is used elsewhere in cn. |
| `trimStartNewChat` | ko | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | ja | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | cn | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | zh-Hant | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | de | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | es | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `trimStartNewChat` | vi | Follows the English, which names the marker by its text. Gate 2 round 2: the marker the app puts in the prompt is the English text [Start a new chat] in every locale, so the quote keeps that text ins... |
| `truthy` | de | Gate 2 round 2: the V2 label conditionTruthy was changed to 'Truthy' because 'Wahrhaftig' means truthful (of a person); this V1 operator label had the same fault. |
| `ttsElevenLabsKeyHint` | ko | Path end must match the control label (nameApiKeyLower renders 'ElevenLabs API 키'); remove untranslated 'key'. |
| `ttsElevenLabsKeyHint` | ja | Gate 2: the path must end with the control's label (nameApiKeyLower renders 'ElevenLabs APIキー'); ko, cn, zh-Hant, es and vi were fixed the same way in this PR. |
| `ttsElevenLabsKeyHint` | cn | Path end must match the control label 'ElevenLabs API 密钥' (nameApiKeyLower); untranslated 'key' removed. |
| `ttsElevenLabsKeyHint` | zh-Hant | Path end must match the control label 'ElevenLabs API 金鑰' (nameApiKeyLower); untranslated 'key' removed. |
| `ttsElevenLabsKeyHint` | es | Path end must match the control label 'Clave API de ElevenLabs'; untranslated 'API key' removed. |
| `ttsElevenLabsKeyHint` | vi | Path end must match the control label 'Khóa API ElevenLabs' (nameApiKeyLower); untranslated 'API key' removed. |
| `ttsReadOnlyQuoted` | de | Gate 2 round 2: same term fix as customQuotes and unformatQuotes: the switch reads text in quotation marks, not citations. |
| `ttsReadOnlyQuoted` | es | 'Citas' means citations, wrong term for quoted dialogue; comillas is the es term. Title Case kept like neighbours. |
| `unformatQuotes` | de | Gate 2 round 2: customQuotes now says 'Anführungszeichen' (Zitat means citation), and this switch sits two rows away in the same Display group. |
| `unformatQuotes` | es | 'Citas' is the wrong term for quote marks; comillas used in es quote-style strings. Title Case kept. |
| `usageStats.priceInvalid` | ko | English changed: must state decimal and 12-digit limit; current text only says number of 0 or more. |
| `usageStats.priceInvalid` | ja | English changed: must state decimal, at least 0, at most 12 digits before and after the decimal point. |
| `usageStats.priceInvalid` | cn | English changed: must state decimal number, at most 12 digits before and after the decimal point; current text omits both limits. |
| `usageStats.priceInvalid` | zh-Hant | English changed: now states decimal form and 12-digit limit before and after the point. |
| `usageStats.priceInvalid` | de | English changed: now requires decimal with at most 12 digits before and after the point; Sie register. |
| `usageStats.priceInvalid` | es | English changed: must state decimal number and 12-digit limits before and after the point; tú register kept. |
| `usageStats.priceInvalid` | vi | English changed: must state decimal number and the 12-digit limit before and after the decimal point. |
| `usageStats.priceSource` | ko | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | ja | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | cn | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | zh-Hant | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | de | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | es | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.priceSource` | vi | Gate 2 round 2: follows the English, which no longer names a condition or a label for the catalog prices (the prices apply whatever the update setting says). |
| `usageStats.purposeUtility` | cn | Inconsistent term: cn names Utility mode 工具 (chatShellUtility, utility.title, history.modeUtility); 实用工具 differs. |
| `usageStats.purposeUtility` | zh-Hant | Term inconsistency: Utility mode is 工具 in utility.history.modeUtility and hooks.mode.utility, while this row used 公用程式. |
| `usageStats.purposeUtility` | de | Inconsistent term: de names Utility mode 'Dienstprogramm' everywhere else (modeUtility, markdownTitle, homeLinkUtilityTitle), not 'Hilfsfunktionen'. |
| `useExperimental` | vi | Current text means 'can perform experimental features'; wrong meaning against English 'Enable Experimental Features'. |
| `useInstructPrompt` | zh-Hant | Mixed-in untranslated English; zh-Hant renders prompt as 提示詞 (usePromptTemplate) and uses 指令 for instruct/command. |
| `useLegacyGUI` | cn | Wrong term for UI object: 接口 means API; cn uses 界面 for the chat/UI elsewhere (e.g. 聊天界面, 更新界面). |
| `usePromptTemplate` | de | Nominalized 'Verwenden einer ...' breaks the 'X verwenden' pattern of all sibling use* toggles; term Anweisungs-Vorlage kept. |
| `usePromptTemplate` | vi | Gate 2 round 2: the accordion it sits in is now 'Mẫu lời nhắc' (promptTemplate), and 'nhắc nhở' was the term the edit of that label removed. |
| `utilOverride` | cn | Inconsistent term: cn uses 工具 for Utility and 工具机器人 for utilityBot; 实用程序 differs. |
| `utility.compactNeedsPreset` | zh-Hant | Inconsistent term: task preset is 任務預設集 in all sibling utility.editor keys; this used 任務預設. |
| `utility.compactNeedsPreset` | vi | Inconsistent term: same screen uses 'cài đặt trước tác vụ', this string mixes in 'preset tác vụ'. |
| `utility.history.needsNewer` | ko | English changed: no longer claims a newer version is needed; says it cannot be resumed here. 이어하기 matches the Resume button. |
| `utility.history.needsNewer` | ja | English changed: no longer claims a newer version is needed; says it can't be resumed in this version. |
| `utility.history.needsNewer` | cn | English changed to 'Can't be resumed in this version of the app'; no newer-version claim. Uses 继续 as in resume button. |
| `utility.history.needsNewer` | zh-Hant | English changed: no longer claims a newer version is needed; says it can't be resumed here. |
| `utility.history.needsNewer` | de | English changed: no longer claims a newer version is needed; says it cannot be resumed in this version. |
| `utility.history.needsNewer` | es | English changed: no longer claims a newer version is needed; says it cannot be resumed here. Reanudar matches the resume button. |
| `utility.history.needsNewer` | vi | English changed: no longer claims a newer app version is needed; says it cannot be resumed in this version. |
| `utility.history.workspaceGone` | ko | English changed: 'no longer exists' replaces unproven 'was deleted'; also 작업 공간 becomes 워크스페이스, the term used elsewhere in ko. |
| `utility.history.workspaceGone` | ja | English changed: 'was deleted' becomes 'no longer exists'; ja asserted deletion, an unknown cause. |
| `utility.history.workspaceGone` | cn | English changed from 'was deleted' to 'no longer exists'; 已被删除 asserts a cause. Matches sibling wording 已不存在 at same file. |
| `utility.history.workspaceGone` | zh-Hant | English changed: 'no longer exists' replaces the unverified 'was deleted' cause. |
| `utility.history.workspaceGone` | de | English changed: 'was deleted' became 'no longer exists'; de must not assert deletion. Term Arbeitsbereich kept. |
| `utility.history.workspaceGone` | es | English changed: workspace no longer exists, no asserted deletion cause. |
| `utility.history.workspaceGone` | vi | English changed: 'was deleted' becomes 'no longer exists'; cause no longer asserted. |
| `utility.hooks.detectorsLabel` | ja | Drops English 'looks like' heuristic nuance: 'message type' asserts a classification the app only guesses by pattern. |
| `utility.hooks.mode.utility` | cn | Inconsistent term: cn names Utility mode 工具 elsewhere (history.modeUtility, utility.title); 实用 differs, and it sits beside 混合. |
| `utility.hooks.mode.utility` | de | Untranslated English 'Utility'; de uses 'Dienstprogramm' for this mode (modeUtility, markdownTitle). |
| `utility.hooks.presets.no-key-send.description` | ko | English changed to 'looks like it contains'; ko must carry the heuristic hedge. |
| `utility.hooks.presets.no-key-send.description` | ja | English changed to 'looks like it contains'; ja must hedge, matching denyNote's 含まれているようです. |
| `utility.hooks.presets.no-key-send.description` | cn | English now says 'looks like it contains'; cn must carry the heuristic hedge. |
| `utility.hooks.presets.no-key-send.description` | zh-Hant | English changed to 'looks like it contains'; locale must carry the heuristic hedge. |
| `utility.hooks.presets.no-key-send.description` | de | English now hedges (looks like it contains); German must match; Sie register unaffected. |
| `utility.hooks.presets.no-key-send.description` | es | English changed to 'looks like it contains'; locale must say it seems to contain a key. |
| `utility.hooks.presets.no-key-send.description` | vi | English changed to 'looks like it contains'; text must say it appears to contain a key. |
| `utility.hooks.presets.read-only.description` | ko | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | ja | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | cn | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | zh-Hant | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | de | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | es | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.description` | vi | Gate 2 round 2: follows the English, which now says that in a linked folder only instruction files such as AGENTS.md are covered. |
| `utility.hooks.presets.read-only.name` | ko | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | ja | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | cn | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | zh-Hant | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | de | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | es | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.hooks.presets.read-only.name` | vi | Follows the English changed at Gate 2 ('Block workspace file changes': the preset covers workspace files only). |
| `utility.interruptedMarker` | ko | English changed to 'No reply was received'; interruption cause removed, remedy kept. |
| `utility.interruptedMarker` | ja | English changed to 'No reply was received'; remove the unknown cause 'interrupted'. |
| `utility.interruptedMarker` | cn | New English states only that no reply was received, not an interruption cause. |
| `utility.interruptedMarker` | zh-Hant | New English says no reply was received; drop the unknown 'interrupted' cause. |
| `utility.interruptedMarker` | de | New English states only that no reply was received; drops the unknown interruption cause. |
| `utility.interruptedMarker` | es | English changed to 'No reply was received'; drops unknown interruption cause. Keeps file's tú register. |
| `utility.interruptedMarker` | vi | English changed to 'No reply was received'; drops the unknown 'interrupted' cause, keeps remedy. |
| `utility.library.page.ceilingsNone` | ja | Wording 'この上限には…上限' uses 上限 for both limit and ceiling, reads circular; ceilings line and limitsIntro call the row 項目. |
| `utility.library.page.frontmatter.frontmatter-field-type` | ko | Follow new English (missing or not text); sibling ko bad-name and bad-description use 이름/설명, so adopt revision. |
| `utility.library.page.frontmatter.frontmatter-field-type` | ja | English changed: name or description missing or not text; old text said only wrong type. |
| `utility.library.page.frontmatter.frontmatter-field-type` | cn | New English covers missing name or description, not only wrong type. |
| `utility.library.page.frontmatter.frontmatter-field-type` | zh-Hant | New English covers missing or non-text name/description; terms 名稱/描述 match sibling bad-name/bad-description keys. |
| `utility.library.page.frontmatter.frontmatter-field-type` | de | New English covers missing or non-text name/description; current says wrong type only. |
| `utility.library.page.frontmatter.frontmatter-field-type` | es | English changed: name or description missing or not text; old text said wrong type only. |
| `utility.library.page.frontmatter.frontmatter-field-type` | vi | English changed: name or description missing or not text; keeps existing 'phần đầu' term. |
| `utility.library.sheet.needsNewer` | ko | English changed to 'can't be read'; matches existing ko unreadableNote wording at line 6334. |
| `utility.library.sheet.needsNewer` | ja | English changed to 'can't be read'; old text wrongly claimed a newer app is needed. |
| `utility.library.sheet.needsNewer` | cn | Matches new English 'library entry' and the identical English sibling unreadableNote, which cn renders 无法读取此库条目; 技能 is unneeded. |
| `utility.library.sheet.needsNewer` | zh-Hant | New English: entry can't be read; 程式庫 is the locale's library term. |
| `utility.library.sheet.needsNewer` | de | New English drops the newer-app claim; any unreadable entry lands here. |
| `utility.library.sheet.needsNewer` | es | English changed to 'can't be read'; old text wrongly claimed a newer app is needed. |
| `utility.library.sheet.needsNewer` | vi | English changed to 'This library entry can't be read'; no newer-app claim. |
| `utility.savedCopyShortened` | ko | Wrong meaning: 복사본이 줄어들었습니다 reads as a shrinking clipboard copy, not the cut saved copy; matches English and call site. |
| `utility.servers.editor.lanNotSaved` | ko | English changed: text must say the change applies until restart, for both on and off. |
| `utility.servers.editor.lanNotSaved` | ja | English changed: 'allowed' dropped; the change applies until restart for both on and off. |
| `utility.servers.editor.lanNotSaved` | cn | English changed; cn must say the change applies until restart, not 'allowed' (also shown after turning access off). |
| `utility.servers.editor.lanNotSaved` | zh-Hant | New English says the change applies until restart, valid for both on and off; old text said 'allowed'. |
| `utility.servers.editor.lanNotSaved` | de | English changed: 'Allowed until restart' replaced by 'The change applies until the app restarts'; text now written in Sie-neutral register. |
| `utility.servers.editor.lanNotSaved` | es | English changed: change applies until restart, covers both turning access on and off. |
| `utility.servers.editor.lanNotSaved` | vi | English changed: text must say the change applies until restart, valid for both on and off. |
| `utility.servers.sheet.needsNewer` | ko | English changed: no longer asserts a newer version; must say this version cannot read the entry. |
| `utility.servers.sheet.needsNewer` | ja | English changed: entry cannot be read by this version; no longer asserts a newer version is needed. |
| `utility.servers.sheet.needsNewer` | cn | English changed to 'Can't be read by this version of the app'; cn still says a newer version is needed. |
| `utility.servers.sheet.needsNewer` | zh-Hant | New English: can't be read by this version; current text asserts a newer version is needed. |
| `utility.servers.sheet.needsNewer` | de | English changed to 'Can't be read by this version of the app'; German no longer asserts a newer version is needed. |
| `utility.servers.sheet.needsNewer` | es | English changed: no longer asserts a newer version; says this version cannot read the entry. |
| `utility.servers.sheet.needsNewer` | vi | English changed to 'Can't be read by this version of the app'; current vi still asserts a newer version. |
| `utility.steps.via.grant` | de | Inconsistent term: same screen family uses Freigabe (toolAudit.source.grant, expired, headings), not Genehmigung. |
| `utility.toolAudit.why.noFolder` | ja | Inconsistent term: same screen uses フォルダ (folderMissing, folderHeading), not フォルダー. |
| `utility.workspaces.folderBindRestoring` | cn | Inconsistent term: identical English sentence uses 正在进行还原 in nine sibling utility strings; current text also drops 'a restore is running'. Consistency outweighs 恢复 elsewhere. |
| `waifuWidth2` | vi | Wrong term for the object: 'ký tự' means glyph; the character is 'nhân vật', as in viewScreen. |

## Korean for maintainer review (96)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved. A long row is shown from its first difference on, with about 25 characters of context on each side; "..." marks text left out. A line break inside a text is written \n.

| Key | Before | After |
|---|---|---|
| `alertComp.bytes` | 바이트 | 글자 |
| `alerts.mcpModuleImported` | MCP 모듈을 가져왔습니다!\n이름: {name} | MCP 모듈을 임포트했습니다.\n이름: {name} |
| `animationSpeed` | 에니메이션 속도 | 애니메이션 속도 |
| `applyAdditionalParamsToAll` | 모든 모델에 추가 매개변수 적용 | 모든 모델에 추가 파라미터 적용 |
| `assetWidth` | 에셋 넓이 | 에셋 이미지 최대 너비 |
| `autoContinueMinTokens` | 타겟 토큰 (자동 컨티뉴) | 최소 응답 토큰 (자동 컨티뉴) |
| `changeFolderName` | 변경할 폴더 이름을 입력해주세요. | 변경할 폴더 이름을 입력해주세요. (비워 두면 취소됩니다) |
| `chatShellReplyFinished` | 답변 완료됨 | 답변 종료됨 |
| `chatShellReplyInProgress` | 답변 작성 중 | 답변 진행 중에는 사용할 수 없음 |
| `chatShellTogglesChangedState` | 켜져 있는 토글만 표시 | 켜져 있거나 이 채팅에서 변경된 토글만 표시 |
| `chroMemoryItems` | 불러온 항목 | 고른 항목 |
| `chroMemoryLastBuild` | 마지막 전체 빌드 | 전체 빌드 원인 |
| `claudeCachingExperimental` | 클로드 캐싱 | Claude 캐싱 |
| `connectionsNameDuplicate` | 이미 같은 이름의 연결이 있어요 | 이름을 저장했어요. 이미 같은 이름의 연결이 있어요. |
| `createfromScratch` | 새 캐릭터 생성 | 처음부터 만들기 |
| `deeplXToken` | deepLX Token | deepLX 토큰 |
| `descriptionPrefix` | 캐릭터 설명 Prefix | 캐릭터 설명 접두사 |
| `goCharacterOnImport` | 임포트 시 캐릭터로 이동 | Realm 임포트 시 캐릭터로 이동 |
| `importNotCardFile` | 캐릭터 카드 파일이 아닙니다. | 이 파일은 캐릭터 카드로 임포트할 수 없습니다. |
| `ltMacroRows.random` | 무작위 선택 | 무작위 숫자 또는 선택 |
| `max` | 최대값 | 최대 |
| `modelGridCouldNotLoad` | 모델 목록을 불러올 수 없습니다. API 키를 확인해 주세요. | 모델 목록을 불러올 수 없습니다. |
| `moduleImportMcp` | MCP 모듈 가져오기 | MCP 모듈 임포트 |
| `nanoGPTRenewsLabel` | 갱신일: | 현재 기간 종료일: |
| `nativeReplyInterrupted` | 앱이 종료되면서 {name}의 답변이 중단되었습니다 | {name}의 답변이 중단되었습니다 |
| `negPrompt` | 부정 프롬프트 | 네거티브 프롬프트 |
| `noWaitForTranslate` | 번역 기다리지 않기 | DeepLX 번역 요청 사이에 대기하지 않기 |
| `openRouterSortByProvider` | 회사 순 | 제공자 순 |
| `outputImageModal` | 출력 이미지 모달 | 이미지 출력 |
| `patternTaskToastsLabel` | 실행 중인 작업 | 작업 |
| `personaBindedSuccess` | 페르소나가 성공적으로 바인드되었습니다. | 페르소나를 이 채팅에 바인드했습니다. |
| `personaUnbindedSuccess` | 페르소나가 성공적으로 언바인드되었습니다. | 페르소나를 이 채팅에서 언바인드했습니다. |
| `playground.videoNoDuration` | 이 비디오에는 재생 시간 정보가 없습니다 | 이 비디오의 재생 시간을 읽을 수 없습니다 |
| `pluginImportNothing` | 임포트할 플러그인 데이터가 없습니다. | 임포트된 항목이 없습니다. |
| `pluginProviderNotFound` | 알 수 없는 플러그인이 감지되었습니다. 모델을 변경하거나 해당하는 플러그인을 활성화해주세요. | 플러그인을 사용할 수 없습니다. 모델을 변경하거나 해당하는 플러그인을 활성화해주세요. |
| `pluginsPage.accessIpc` | + 다른 플러그인 {count}개와 통신해요 | + 다른 플러그인 {count}개와 통신할 수 있어요 |
| `pluginsPage.add` | + 플러그인 | 플러그인 추가 |
| `pluginsPage.resultAllCurrent` | 모두 최신이에요 | 찾은 업데이트가 없어요 |
| `promptInfoEmptyToggle` | 활성화된 커스텀 토글이 없습니다. | 이 메시지에는 활성화된 커스텀 토글이 없었습니다. |
| `sbRaw` | 분석된 텍스트 보기 | 일반 텍스트 |
| `settingsPage.comfyCorsNotice` | "ComfyUI를 --enable-cors-header 옵션과 함께 실행해 주세요." | ComfyUI를 --enable-cors-header 옵션과 함께 실행해 주세요. |
| `settingsPage.uploadingImage` | 이미지 업로드 중.. | 이미지 업로드 중... |
| `settingsPage.webuiTunnelNotice` | 웹 버전을 사용 중입니다. 로컬 WebUI를 사용하려면 ngrok 등의 터널링 서비스를 사용해야 합니다. | 웹 버전을 사용 중입니다. 로컬 WebUI를 사용하려면 ngrok 등의 터널링 서비스를 사용하세요. |
| `settingsShellAdvMaybeDead` | 이미 쓰지 않는 항목일 수 있어요. 앱을 만든 쪽에서 확인 중이에요. | 이제 아무 효과가 없을 수 있어요. |
| `settingsShellDataRestoreFileHint` | .bin 또는 .rtb 파일입니다. 이 앱의 데이터를 대체합니다. | .bin 또는 .rtb 파일입니다. 이 앱의 해당 데이터를 대체합니다. |
| `settingsShellDataScopeFull` | 전체 | 전체 백업 |
| `settingsShellHkActions.persona` | 페르소나 바꾸기 | 페르소나 목록 |
| `settingsShellHkActions.toggleLog` | 로그 켜고 끄기 | 요청 로그 |
| `settingsShellInputLongPressEditHint` | 터치 기기에서 메시지를 길게 누르면 편집 창이 열려요 | 터치 기기에서 입력란을 길게 누르면 편집 창이 열려요 |
| `settingsShellInputMenuHypaHint` | 입력창 메뉴에 기억 요약 창을 여는 항목을 넣어요 | 기억 시스템이 켜져 있으면 입력창 메뉴에 기억 요약 창을 여는 항목을 넣어요 |
| `settingsShellPersonaImportBad` | 페르소나 정보가 없는 파일이에요 | 페르소나 정보를 찾지 못했어요 |
| `setup.chooseCheapOrMemoryOption2` | 가격 | 저렴함 |
| `setup.chooseCheapOrMemoryOption3Desc` | AI가 가격보다는 더 많이 기억하지만, 기억보다는 적게 기억합니다. | AI가 저렴함보다는 더 많이 기억하지만, 기억력보다는 적게 기억합니다. |
| `showFirstMessagePages` | 퍼스트 메시지 페이지 보이기 | 첫 메시지 페이지 보이기 |
| `sidebarUi.apiKeyEmptyPlaceholder` | 비워 두면 전역 OpenAI API Key를 사용합니다 | 비워 두면 전역 OpenAI API 키를 사용합니다 |
| `sidebarUi.apiKeyOverridesGlobal` | API Key (전역 설정 덮어쓰기) | API 키 (전역 설정 덮어쓰기) |
| `store2Boot.recoveryResultTitle` | 이 단계가 끝나지 않았습니다 | 이 단계를 완료하지 못했습니다 |
| `studioBannerNoLocks` | 이 페이지에서는 기록을 저장할 수 없습니다 (보안 연결 아님) | 이 페이지에서는 기록을 저장할 수 없습니다. |
| `studioBannerTrimmed` | 이 기기에는 기록 일부만 저장됩니다 (용량 초과) | 가장 오래된 기록이 이 기기의 제한에 맞춰 삭제되었습니다. |
| `studioFormLoading` | 기록을 불러오는 중… | 불러오는 중… |
| `studioHistoryStepDropped` | 여기서는 더 이상 실행 취소할 수 없는 단계를 실행 취소가 건너뛰었어요. | 해당 단계는 여기서 더 이상 다시 적용할 수 없어 기록에서 제거되었어요. |
| `studioLoreImportNone` | 이 파일에는 로어북 항목이 없습니다. | 로어북 항목이 추가되지 않았습니다. |
| `studioPresetBiasDuplicate` | 같은 토큰이 있어요 | 같은 토큰이 두 번 이상 있어요 |
| `studioPresetEditTemplateItems` | 클래식 편집기에서 템플릿 항목 편집 | 기존 편집기에서 템플릿 항목 편집 |
| `studioPresetNaiFrequencyPenalty` | Frequency Penalty | 빈도 패널티 |
| `studioPresetNaiPresencePenalty` | Presence Penalty | 프리센스 패널티 |
| `studioPresetNotUsed` | 이 버전에서는 아직 사용되지 않아요. | 이 버전에서는 사용되지 않아요. |
| `studioPresetOobaNoRepeatNgramSize` | No Repeat n-gram Size | 반복 금지 n-gram 크기 |
| `studioRegexTryTranslationEngine` | 번역 단계와 같은 방식으로 실행됩니다: 바꾸기의 $n만 다시 쓰입니다. | 번역 단계와 같은 방식으로 실행됩니다: 바꿀 내용의 $n만 다시 쓰입니다. |
| `studioStepRestorePoint` | 복원 지점으로 복원함 | 복원 지점에서 복원함 |
| `successExport` | 성공적으로 내보내어 다운로드 경로에 다운로드했습니다. | 내보내어 저장했습니다. |
| `translate` | 코드 주소 번역하기 | 번역 |
| `triggerDesc.v2GetDisplayStateDesc` | 현재 디스플레이 테이터 가져오기 => {{outputVar}} | 현재 디스플레이 데이터 가져오기 => {{outputVar}} |
| `triggerDesc.v2GetLorebookByIndex` | 로어북 가져오기 | 인덱스로 로어북 가져오기 |
| `triggerDesc.v2Impersonate` | 대화 보내기 | 채팅 메시지 추가 |
| `triggerDesc.v2ImpersonateDesc` | {{role}} 대화 {{value}} 보내기 | {{role}} 역할로 채팅 메시지 {{value}} 추가 |
| `triggerDesc.v2SpliceArrayVarDesc` | 배열 변수 {{var}} 의 {{start}}에 {{value}} 추가 | 배열 변수 {{var}} 의 인덱스 {{start}}에 {{value}} 추가 |
| `triggerEffImperson` | 채팅 보내기 | 채팅 메시지 추가 |
| `triggerInputLabels.roleChar` | char | 캐릭터 |
| `triggerInputLabels.roleUser` | user | 유저 |
| `triggerInputLabels.source` | 대상 | 소스 |
| `trimStartNewChat` | '새 채팅 시작' 메시지 잘라내기 | 프롬프트에서 "Start a new chat" 마커 제외 |
| `ttsElevenLabsKeyHint` | 설정 → 기타 봇 → TTS → ElevenLabs API key에서 ElevenLabs API 키를 설정하세요. | 설정 → 기타 봇 → TTS → ElevenLabs API 키에서 ElevenLabs API 키를 설정하세요. |
| `usageStats.priceInvalid` | 0 이상의 숫자를 입력하세요. | 소수점 앞뒤로 각각 12자리 이하인 0 이상의 십진수를 입력하세요. |
| `usageStats.priceSource` | 가격은 동적 모델 레지스트리가 켜져 있으면 모델 데이터(LiteLLM, OpenRouter)에서, 아니면 직접 설정한 가격에서 가져와요. | 가격은 내려받은 모델 데이터(LiteLLM, OpenRouter)에서, 아니면 직접 설정한 가격에서 가져와요. |
| `utility.history.needsNewer` | 더 새로운 버전의 앱이 필요합니다 | 이 버전의 앱에서는 이어할 수 없습니다 |
| `utility.history.workspaceGone` | 작업 공간이 삭제되어 읽기 전용으로만 열 수 있습니다. | 워크스페이스가 더 이상 없어 읽기 전용으로만 열 수 있습니다. |
| `utility.hooks.presets.no-key-send.description` | API 키나 개인 키가 포함된 메시지를 차단합니다. | API 키나 개인 키가 포함된 것으로 보이는 메시지를 차단합니다. |
| `utility.hooks.presets.read-only.description` | 파일을 쓰거나 삭제하거나 덮어쓰는 도구에 대한 거부 규칙과 어시스턴트에게 알리는 규칙을 추가합니다. 거부 규칙은 거부 규칙에서 삭제할 수 있습니다. | 워크스페이스 파일을 쓰거나 삭제하거나 덮어쓰는 도구에 대한 거부 규칙과 어시스턴트에게 알리는 규칙을 추가합니다. 연결된 폴더에서는 AGENTS.md 같은 지침 파일만 포함됩니다. 거부 규칙은 거부 규칙에서 삭제할 수 있습니다. |
| `utility.hooks.presets.read-only.name` | 읽기 전용 워크스페이스 | 워크스페이스 파일 변경 차단 |
| `utility.interruptedMarker` | 이 응답은 중단되어 끝나지 않았습니다. 메시지를 보내 다시 시도하세요. | 응답을 받지 못했습니다. 메시지를 보내 다시 시도하세요. |
| `utility.library.page.frontmatter.frontmatter-field-type` | SKILL.md 헤더의 필드 중 형식이 잘못된 것이 있습니다. | SKILL.md 헤더의 이름 또는 설명이 없거나 텍스트가 아닙니다. |
| `utility.library.sheet.needsNewer` | 더 새로운 버전의 앱이 필요합니다 | 이 라이브러리 항목을 읽을 수 없습니다. |
| `utility.savedCopyShortened` | 복사본이 줄어들었습니다 | 저장된 사본이 잘렸습니다 |
| `utility.servers.editor.lanNotSaved` | 앱을 다시 시작할 때까지 허용됩니다. 설정을 저장하지 못했습니다. | 변경 사항은 앱을 다시 시작할 때까지만 적용됩니다. 설정을 저장하지 못했습니다. |
| `utility.servers.sheet.needsNewer` | 더 새로운 버전의 앱이 필요합니다 | 이 버전의 앱에서는 읽을 수 없습니다 |

## Register edits (4)

German: the file is dominantly Sie (counts are on the E4/E5 page). The maintainer approved a fixed list of du-to-Sie conversions; a string that is du inside a whole du block (a screen or page that is du throughout) is therefore listed under Needs review, not converted. A string whose English changed was written in Sie. Other locales: within-flow consistency only (Chinese 您/你, Korean polite or formal ending).

| Key | Locale | Reason |
|---|---|---|
| `hypaV3Modal.convertLabel` | es | Register: 'puede' is usted, while the locale and neighbouring Hypa strings use tú. |
| `hypaV3Modal.searchPlaceholder` | es | Register: 'Ingrese' is usted; neighbouring Hypa strings (keepNewestInvalid 'Introduce') use tú. |
| `studioLoreSettingsModuleNote` | cn | Register: neighbouring Studio lore strings (studioLoreTestScope, studioLoreTestNoChat) use 您; pronoun change only. |
| `studioLoreSettingsModuleNote` | zh-Hant | Pronoun inconsistent: the same Studio lore flow uses 您 (studioLoreTestScope, TestNoChat). |

## Needs review (244)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

| Key | Locale | Reason |
|---|---|---|
| `TriggerDivToVar` | de | English 'Divide from Variable' is ambiguous (code does var /= value); de mirrors it. Fix English first, then align de. |
| `TriggerDivToVar` | es | English 'Divide from Variable' is ambiguous (code does var /= value); es mirrors it. Fix English first. |
| `TriggerDivToVar` | vi | English 'Divide from Variable' is ambiguous (code does var /= value); vi 'Chia từ biến' mirrors it. Suggested EN: 'Divide Variable By'. Decide English first. |
| `alerts.toolAuditUnwritable` | es | English gives no cause or remedy and omits possible dropped entries; es mirrors it. English decides. |
| `allowPrivateNetworkNative` | ja | The label and the one string that quotes it verbatim (nativePrivateNetworkBlocked) say プライベートネットワーク while the Help and Warning of the same setting say ローカルネットワーク, as the English does (allowPrivateNet... |
| `allowPrivateNetworkNative` | cn | The label and the one string that quotes it verbatim (nativePrivateNetworkBlocked) say 私有网络 while the Help and Warning of the same setting say 本地网络, as the English does (allowPrivateNetworkNativeNotS... |
| `allowPrivateNetworkNative` | zh-Hant | The label and the one string that quotes it verbatim (nativePrivateNetworkBlocked) say 私有網路 while the Help and Warning of the same setting say 本機網路, as the English does, and allowPrivateNetworkNative... |
| `allowPrivateNetworkNative` | es | The label and the one string that quotes it verbatim (nativePrivateNetworkBlocked) say red privada while the Help and Warning of the same setting say red local, as the English does (allowPrivateNetwo... |
| `allowPrivateNetworkNative` | vi | The label and the one string that quotes it verbatim (nativePrivateNetworkBlocked) say mạng riêng tư while the Help and Warning of the same setting say mạng cục bộ, as the English does (allowPrivateN... |
| `askReRollAutoSuggestions` | es | es matches English, a bare label used as confirm body; question form depends on English fix. |
| `assetMaxDifference` | es | es mirrors English, which hides that it is a name-matching tolerance; es already uses 'Tolerancia del nombre de activos' elsewhere. English drives fix. |
| `assetMaxDifference` | vi | Mirrors English, which hides that it is a name-matching tolerance; vi settings shell uses 'Độ khoan dung tên tài sản'. English drives the fix. |
| `cardUpdate.flagNote` | de | Uses du ('deine'), but whole cardUpdate block is du throughout (Stelle, Versuche, Prüfe); block conversion is a maintainer decision. |
| `cardUpdate.nameMismatch` | de | Du imperative 'Prüfe', but whole cardUpdate block is du; block conversion is a maintainer decision, not a single-string fix. |
| `charMemoHelp` | de | A du string inside a whole du block (the Studio screens, the character memo); the page's German rule lists such strings under Needs review and does not convert them. Not applied (MC-11620). |
| `chatShellNoSavedReplies` | cn | English shown for any un-armed pull (ShellMessage.svelte:920); whether saved replies are exhausted is not guaranteed. English wording is the problem. |
| `chatShellNoSavedReplies` | zh-Hant | Faithful to English, but hint shows on any un-armed pull, so 'no more saved replies' may be untrue; English is the problem. |
| `chatShellNoSavedReplies` | vi | English shows for any un-armed pull (ShellMessage.svelte:920); 'no more saved replies' may overclaim. Locale mirrors English; fix English first. |
| `classicChatEmptyHint` | de | du imperative 'Sende', but classicChatUnavailable beside it is du too; whole classic-chat block is du, so block conversion is a maintainer call. |
| `claudeCachingRetrival` | cn | Matches English, but English 'retrieval' hides the cache keep-alive purpose; also shared wording with settingsShellAdvClaudeRet. English decision needed first. |
| `claudeCachingRetrival` | zh-Hant | zh-Hant 延長 (extend) drifts from English 'retrieval'; sibling settingsShellAdvClaudeRet says 快取擷取. English is vague about keep-alive intent; product wording decision. |
| `claudeCachingRetrival` | de | de matches English, but English 'retrieval' hides the cache keep-alive intent; pair depends on English decision. Same text in settingsShellAdvClaudeRet. |
| `connectionsAllAdded` | ko | Ko mirrors English; as 'taken' save error for one service, 'every service' overclaims. English defect: needs separate message or wording. |
| `connectionsAllAdded` | ja | English overclaims as the save error for one taken service; ja mirrors it. Needs English fix or separate key for the taken case. |
| `connectionsAllAdded` | cn | cn mirrors English, but as save error for one taken service '每个服务都已有连接' overclaims; English split needed. |
| `connectionsAllAdded` | zh-Hant | Translation faithful, but English 'Every service already has a connection' overclaims when shown as the save error for one taken service (reason 'taken'). |
| `connectionsAllAdded` | de | English 'Every service' overclaims as the save error for one taken service; also du 'kannst' in a du block. Depends on English fix. |
| `connectionsAllAdded` | es | Spanish mirrors English, which overclaims 'all services' when shown as the save error for one taken service (ConnectionAddFlow.svelte:85). Needs English split first. |
| `connectionsAllAdded` | vi | English 'Every service already has a connection' overclaims as the save error for one taken service (shared use); fix English first, vi mirrors it. |
| `connectionsEmpty` | de | Du imperatives (Wähle, füge) in a Connections block that is du throughout; block-wide register conversion is a maintainer decision. Meaning matches English. |
| `connectionsNameEmpty` | de | Du imperative (Gib) in a du-throughout Connections block; block conversion is a maintainer decision. Shared by rename-rejected and add-flow paths, meaning fits both. |
| `connectionsNotUsed` | ko | English 'Not used anywhere' overclaims (only presets/models checked); ko mirrors it. Pair depends on an English fix. |
| `connectionsNotUsed` | ja | English 'Not used anywhere' overclaims: only presets and models are checked. ja mirrors it; suggested English: 'Not used by any preset or model'. |
| `connectionsNotUsed` | cn | cn matches English, but English 'Not used anywhere' overclaims: card checks only presets and models. Fix depends on English; suggest 'No presets use this' style wording. |
| `connectionsNotUsed` | zh-Hant | Faithful to English, but English 'Not used anywhere' overclaims: only presets/models are checked. Suggested English: 'Not used by any preset or model'. |
| `connectionsNotUsed` | de | English 'Not used anywhere' overclaims: card checks only presets and models. German 'Nirgends verwendet' mirrors it; pair depends on the English fix. enDefect: suggest 'Not used by any preset or mode... |
| `connectionsNotUsed` | vi | English 'Not used anywhere' overclaims; card checks only presets and models. vi mirrors it, so the pair depends on the English fix. |
| `connectionsRenameNoticeBody` | de | Du imperative (Tippe) in a du-throughout Connections block; block conversion is a maintainer decision. Content matches English. |
| `connectionsRenameNoticeTitle` | de | Du imperative (Benenne deine) in a du-throughout Connections block; block conversion is a maintainer decision. Meaning matches English. |
| `connectionsRestored` | de | Du imperative (Gib) but the Connections block is du-throughout (Wähle, Benenne, Tippe); block conversion is a maintainer decision. Meaning matches English. |
| `disableAbove` | zh-Hant | English 'Cut Messages for AI' omits that messages above are cut; 從此處截斷 leaves direction ambiguous. Depends on English fix. |
| `emotionDecisionNoKey` | de | Du imperative (Füge) in a du-throughout emotion block (deiner, deinem); block conversion is a maintainer decision. Meaning matches English. |
| `formatGroupInSingle` | ja | ja mirrors opaque English; the flag sendName adds the speaker name in single chats, which only zh-Hant states. Fix depends on English. |
| `formatGroupInSingle` | cn | English label is opaque; sendName adds the speaker name in non-group chats. cn mirrors English; zh-Hant already states it. Fix English first. |
| `formatGroupInSingle` | es | es mirrors English literally, but English label hides that sendName prefixes the speaker name in single chats; fix depends on English. |
| `formatGroupInSingle` | vi | English label hides that sendName prefixes the speaker name in single chats; vi mirrors it literally. Fix depends on revised English (zh-Hant already says it). |
| `groupPreviewNoSpeaker` | ja | ja mirrors English 'would reply right now', a prediction the preview does not guarantee. English needs fixing first (suggest: No group member was selected to reply). |
| `groupPreviewNoSpeaker` | cn | English predicts 'would reply right now'; preview only found no speaker this run. cn mirrors it, so pair depends on English fix. |
| `homeEmptyBody` | de | du register in Home block (homeEmptyHeading, homeHybridHeading, homeJumpLabel also du); MC-5633 brand-voice Home strings; whole-block register choice is maintainer's. Meaning matches English. |
| `homeEmptyHeading` | de | 'Deine' du in Home greeting-style heading (MC-5633 friendly voice); not converted piecemeal. Meaning matches English. |
| `homeHybridHeading` | de | du 'arbeitest du' in Home greeting-style heading (MC-5633); whole-block register decision needed, not converted. Meaning matches English. |
| `homeJumpLabel` | de | du imperative 'Springe zu' as aria-label; neighbors in Home block are mostly pronoun-free, so register fix ('Springen Sie zu') is a block-level decision. |
| `homeLibraryAllTrashed` | ko | English overclaims: line also shows for empty or hidden-only library. Ko matches English; fix English first (suggest 'No characters.' style). |
| `homeLibraryAllTrashed` | ja | enDefect: English claims all characters are in Trash, but libraryEmpty is also true with zero or hidden ones. ja mirrors it; fix English first. Suggest 'No characters.' |
| `homeLibraryAllTrashed` | cn | English overclaims: line shows whenever no live character exists, including a new or empty library. cn mirrors it; fix English first. Suggested English: "No characters in the library." |
| `homeLibraryAllTrashed` | zh-Hant | Mirrors English claim all characters are in Trash; libraryEmpty is also true with none or hidden ones. English defect: suggest 'No characters.' |
| `homeLibraryAllTrashed` | de | English overclaims: line also shows for an empty library or only hidden characters; de copies the Trash claim. English must change first. |
| `homeLibraryAllTrashed` | es | es matches English, but English overclaims: line also shows for an empty library. Suggest English 'No characters to show.' (en defect). |
| `homeLibraryAllTrashed` | vi | English overclaims: libraryEmpty is also true with zero or hidden characters. Suggest English 'No characters.' first; vi matches current English. |
| `homePersonaChipUnnamed` | de | du imperative, but the whole Home block (de.ts 2434-2493) is du throughout; whole-block register is not converted per rule. |
| `homeStoriesHeading` | de | du 'Deine'; surrounding Home strings (homeEmptyHeading, homeEmptyBody) are du throughout, so a whole-block register decision is needed. |
| `hypaV3Modal.connectedMessageRoleLabel` | zh-Hant | English fills {0} with raw role id (user/char); possessive misleads. Fix English/caller first; locale mirrors English. |
| `hypaV3Modal.keepNewestInvalid` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `hypaV3Settings.queryChatCountLabel` | es | English 'Query chat count' is jargon; es mirrors it as 'Chats' though control counts recent messages (help text says mensajes). Fix English first. |
| `iris.assistantIntroText` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `iris.proposalAppliedStudioOff` | ko | Ko matches English, but English names one remedy for a null Studio state that also occurs with mobile GUI or no eligible character; English must be fixed first. |
| `iris.proposalAppliedStudioOff` | ja | ja matches English, but English gives one remedy (enable Studio) for a null state with other causes (mobile GUI, no character). Suggested English: drop the remedy. |
| `iris.proposalAppliedStudioOff` | cn | cn matches English, but English names one remedy (enable Studio) though studioVisitKind null has other causes (mobile GUI, no eligible character). English must change first. |
| `iris.proposalAppliedStudioOff` | zh-Hant | Matches English, but English names one remedy (enable Studio) though studioVisitKind null also occurs with mobile GUI or no eligible character; English must change first. |
| `iris.proposalAppliedStudioOff` | de | English names one remedy (enable Studio) though null studioVisitKind has other causes; pair depends on English fix. de itself matches English. |
| `iris.proposalAppliedStudioOff` | es | es matches English, but English names one remedy (enable Studio) though studioVisitKind null also occurs with mobile GUI or no eligible character; English fix needed. |
| `iris.proposalAppliedStudioOff` | vi | Vi matches English, but English names one remedy (turn on Studio) for a null state with other causes; pair depends on English fix. |
| `libraryNoMatch` | de | du ('deiner'); adjacent homeEmpty* strings are du too, so this is a du block, not converted. Register decision needed. |
| `loreStatusAsOf` | de | du ('deiner'); the whole loreStatus* block uses du (loreStatusScript, NoSend), so not converted. Register decision needed. |
| `loreStatusNoSend` | de | du ('deiner'); lore status block is du throughout, not converted. Register decision needed. |
| `ltMacroRows.pick` | de | English 'steadily' is vague; German 'gleichbleibend' mirrors it. English wording must be fixed first (choice fixed per message position and chat). |
| `moveInsteadOfCopyOnCMPConvert` | ko | Not rendered: setting entry hidden (condition false, dead id), flag never read. |
| `moveInsteadOfCopyOnCMPConvert` | ja | Not rendered (the key is referenced but nothing shows it) |
| `moveInsteadOfCopyOnCMPConvert` | cn | Not rendered (the key is referenced but nothing shows it) |
| `moveInsteadOfCopyOnCMPConvert` | zh-Hant | Not rendered (the key is referenced but nothing shows it) |
| `moveInsteadOfCopyOnCMPConvert` | de | Not rendered (the key is referenced but nothing shows it) |
| `moveInsteadOfCopyOnCMPConvert` | es | Not rendered (the key is referenced but nothing shows it) |
| `moveInsteadOfCopyOnCMPConvert` | vi | Not rendered (the key is referenced but nothing shows it) |
| `noMessage` | vi | vi matches English, but the instruction also shows for comment messages; English wording is the issue. |
| `patternTaskDataSame` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `patternTaskDataUnknown` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `pluginDevelopMode` | ko | Not rendered: row hidden by condition false. |
| `pluginDevelopMode` | de | Not rendered: row hidden by condition false and key is chat-row inert; not edited. |
| `pluginDevelopMode` | vi | Not rendered: row hidden by condition () => false and listed as inert; not edited. |
| `pluginImportMemoryStop` | de | Uses du (Führe), but the whole pluginImport block is du throughout; block conversion is not approved. |
| `pluginImportTurnOff` | de | Du imperative (Schalte), but the whole plugin import and settings block is du throughout; block conversion is not approved. English stands. |
| `pluginSettingsFile.nameMismatch` | de | Uses du (importierst); the whole pluginSettingsFile dialog block is du (exportWarn, result), so no single-string conversion. English stands. |
| `pluginSettingsFile.result` | de | Du (deiner Entscheidung) inside a du block, so not converted. Wert(e) mirrors English (s) hack; count exists at call site. |
| `pluginsPage.numberInvalid` | de | Du imperative (Gib), but the whole pluginsPage block is du (warning, slowWarning); no block conversion. English stands. |
| `postEndInnerFormat` | vi | 'Đăng' means publish online, misleading for 'Post End' (text after the post-everything block); English label is ambiguous, so source needs clarifying first. |
| `postFile` | de | 'Datei senden' mirrors English 'Post File', but the control attaches a file to the message; the English wording is the problem. |
| `promptDiff.linesAboveHidden` | de | Count 1 renders '1 Zeilen'; needs a plural branch at the caller (MC-5631), which is not a locale-only fix. |
| `promptDiff.linesBelowHidden` | de | Count 1 renders '1 Zeilen'; needs a plural branch at the caller (MC-5631), which is not a locale-only fix. |
| `promptDiff.linesSkipped` | de | Count 1 renders '1 Zeilen'; needs a plural branch at the caller (MC-5631), which is not a locale-only fix. |
| `sbSampleUser` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `sbUserFrom` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `seasonalLogoHelp` | de | A du string (tippe) outside the maintainer's approved du-to-Sie list (MC-11620); the pass-1 reason that called it approved was wrong. The proposed Sie text is kept for a decision and not applied. |
| `settingsPage.otherAx` | ja | English 'OtherAx' is an identifier-like label; ja Iris hints (settingsShellInputIrisHint, irisPrivacy) quote it by name, so English and hints need fixing together. |
| `settingsPage.positiveNodeField` | ko | Same key labels the negative field-name row (OtherBotSettings.svelte:819), so 긍정 is wrong there; English needs a separate key or neutral label. |
| `settingsPage.positiveNodeField` | ja | Shared key also labels the negative node field row (OtherBotSettings.svelte:819), where ポジティブ is wrong; English needs a separate key or neutral label. |
| `settingsPage.positiveNodeField` | cn | Same key also labels the negative field-name row (OtherBotSettings.svelte:819), so 正向 is wrong there; English or caller must split the key. |
| `settingsPage.positiveNodeField` | zh-Hant | Same key labels the negative field-name row; 正向 is wrong there. English or caller needs a separate negative key. |
| `settingsPage.positiveNodeField` | de | Shared key also labels the negative field-name row (OtherBotSettings.svelte:819); 'Positiver' is wrong there. English needs a separate negative key or neutral label. |
| `settingsPage.positiveNodeField` | es | Same key labels the negative field-name row (OtherBotSettings.svelte:819), where 'positivo' is wrong; English needs a separate key. es matches English. |
| `settingsPage.positiveNodeField` | vi | Shared key also labels the negative row; 'tích cực' wrong there. English or caller must split the key. |
| `settingsShellAdvCalm` | de | Uses du, but the whole Advanced settings page is du throughout; block-level register decision, not converted per rule. |
| `settingsShellAdvForceProxy` | ko | Not rendered: legacy row has condition () => false, label never rendered; Korean matches English. |
| `settingsShellAdvForceProxy` | ja | Not rendered: legacy row has condition () => false, label never rendered |
| `settingsShellAdvForceProxy` | zh-Hant | Not rendered: legacy row has condition () => false, label never rendered. Translation matches English. |
| `settingsShellAdvForceProxy` | es | Not rendered: legacy row has condition () => false, label never rendered. |
| `settingsShellAdvForceProxy` | vi | Not rendered: legacy row has condition () => false, label never rendered; text matches English. |
| `settingsShellAdvGates` | ko | Korean '기능 공개' mirrors vague English 'Revealing features' and reads as publishing features; wording depends on an English fix (toggles revealing hidden settings). |
| `settingsShellDataMakeBackupHint` | de | Uses du ('deine', 'du'); the Data page block is du throughout, only EncryptWarning uses Sie. Block decision, not converted. |
| `settingsShellDataScopeFullRtbHint` | de | Content matches English, but du ('deine') sits in a chooser block that is du throughout; whole block not converted automatically. |
| `settingsShellHkBare` | de | Text matches English; du imperative 'drücke' in a Shortcuts block that is du/impersonal throughout, not an isolated Sie fix. |
| `settingsShellHkPhone` | de | Text matches English; du imperative 'Schließe' in a Shortcuts block with no Sie neighbours, so no automatic conversion. |
| `settingsShellHkResetAllBody` | ko | Ko mirrors English 'You can undo it', which Undo does not guarantee (refused after later changes, toast expiry). English must be decided first. |
| `settingsShellHkResetAllBody` | ja | English 'You can undo it' is not guaranteed (Undo refused after later changes or toast expiry); ja mirrors it, so English must be decided first. |
| `settingsShellHkResetAllBody` | cn | English 'You can undo it' is not guaranteed (Undo refused after later row changes or toast expiry); cn mirrors it. English must be fixed first. |
| `settingsShellHkResetAllBody` | zh-Hant | English 'You can undo it' is not guaranteed (Undo refused after later changes or toast expiry); locale mirrors it, so the English must be decided first. |
| `settingsShellHkResetAllBody` | de | English 'You can undo it' is not guaranteed (Undo refused after later changes or expiry); also du 'Du kannst'. Decide English first. |
| `settingsShellHkResetAllBody` | es | English 'You can undo it' is not guaranteed (Undo refused after later row changes or toast expiry); es mirrors it. Decide English first. |
| `settingsShellHkResetAllBody` | vi | English 'You can undo it' is not guaranteed (Undo refused after later row changes or toast expiry); vi mirrors it. Fix English first. |
| `settingsShellHkShiftOnly` | de | Meaning matches English, but 'drücke' is du; the whole Shortcuts block is du, so no neighbour Sie to convert to. |
| `settingsShellInputAlwaysScrollHint` | de | Meaning matches English, but 'du' appears; Input settings block is du throughout, so whole-block register question, not auto-converted. |
| `settingsShellInputNewMsgButtonHint` | de | Meaning matches English, but 'du' appears; Input settings block is du throughout, so whole-block register question. |
| `settingsShellLangPending` | de | Meaning matches English, but 'du' appears; neighbouring Language hints are du, so whole-block register question, not auto-converted. |
| `settingsShellModesBannerSub` | de | du ('kannst'), but the whole Modes group is du (Wähle, von dir). The block is not converted per rule; needs a register decision. |
| `settingsShellPersonaBuilderBackgroundHelp` | de | du ('du kommst'); the whole persona builder block is du (Erzähl, Wer bist du). The block is not converted per rule. |
| `settingsShellPersonaBuilderOtherHelp` | de | du ('du sprichst'); the whole persona builder block is du. The block is not converted per rule. |
| `settingsShellPersonaBuilderPersonalityHelp` | de | du ('du dich'); the whole persona builder block is du. The block is not converted per rule. |
| `settingsShellPersonaBuilderReplaceTitle` | de | du ('Deine'); the whole persona builder block is du, including UseHint 'tippe'. The block is not converted per rule. |
| `settingsShellPersonaBuilderStep1` | de | du ('Wer bist du?'); sibling Step2 'Erzähl' is du too. The block is not converted per rule. |
| `settingsShellPersonaBuilderStep2` | de | du imperative in a whole du builder block (Step1, help texts); block not converted per rule. Maintainer decides register. |
| `settingsShellPersonaBuilderUseHint` | de | du 'tippe' in a whole du builder block; quoted 'Verwenden' matches PersonaUse. Block register left to maintainer. |
| `setup.claudeDesc` | vi | Vi mirrors English faithfully; English makes an unverifiable comparative claim against GPT, so the fix belongs in English first. |
| `setup.openAIDesc` | vi | Vi mirrors English; 'filtered' is vague and 'weak in other languages' is unverified, so English must be settled first. |
| `showMenuHypaMemoryModal` | de | de mirrors English jargon 'Hypa Modal'; sibling setting uses 'Menü der Gedächtniszusammenfassung'. Pair depends on an English fix first. |
| `sidebarUi.flagRepeatBack` | ja | English 'Repeat back' is ambiguous; ja '末尾に繰り返す' (repeat at end) claims a meaning the English and the <repeat_back> help (carry over previous match) do not support. |
| `sidebarUi.flagRepeatBack` | cn | English 'Repeat back' is ambiguous about what is repeated; cn 向后重复 is a literal rendering, so meaning needs product input. |
| `sidebarUi.flagRepeatBack` | de | English 'Repeat back' does not say what is repeated; German literal mirrors it. Fix English first, then align de. |
| `sidebarUi.notAllowed` | vi | English 'You are not allowed' is an incomplete sentence; vi mirrors it. Suggest English 'You don't have permission'; other locales already say 'no permission'. |
| `slashCustomChanged` | de | Meaning matches English, but whole slash-commands de block uses du; conversion of a du block is not approved. |
| `slashCustomErrDescriptionLong` | de | Meaning and limit correct; slash block (de.ts 1158-1182) is du throughout, not converted per rules. |
| `slashCustomErrEmptySegment` | de | Meaning correct; du imperative throughout slash block, whole-block register decision for maintainer. |
| `slashCustomErrExpansionEmpty` | de | Meaning correct; du imperative throughout slash block, whole-block register decision for maintainer. |
| `slashCustomErrExpansionLong` | de | Meaning and 2.000 format correct, but whole slash settings screen is du throughout; block-wide register conversion is a maintainer decision. |
| `slashCustomErrSlotInName` | de | Du block throughout the screen. English 'command name' is ambiguous under the expansion field; locale mirrors it faithfully. |
| `slashCustomLimitReached` | de | Count 100 and remedy correct; du text inside a screen that is du throughout, so block-wide register decision needed. |
| `slashCustomSlotsHint` | de | Tokens {{arg}}, {{arg1}}, {{arg9}} intact, meaning correct; du imperative like every neighbor on this screen, block-wide decision. |
| `slashDescCustom` | de | Meaning correct; 'Dein' matches the du slash block (slashCustom* all du), so register is a block-wide decision. |
| `slashHelpCustomHeading` | de | Meaning correct; 'Deine' matches the du slash block (slashCustomListUnreadable also 'Deine Befehle'); block-wide register decision. |
| `slashReasonBusy` | de | Matches English; du imperative, but the whole slashFail block is du (not converted). Shared with silent-cancel uses. |
| `studioLoreDecoHelp.end` | ko | Not rendered: picker skips deprecated decorators, label never renders; text matches English anyway. |
| `studioLoreDecoHelp.end` | ja | Not rendered: picker skips deprecated decorators, so this label never renders; text matches English anyway. |
| `studioLoreDecoHelp.end` | cn | Not rendered: picker skips deprecated decorators, so label never renders. |
| `studioLoreDecoHelp.end` | zh-Hant | Not rendered: picker skips deprecated decorators, label never renders. |
| `studioLoreDecoHelp.end` | de | Not rendered: picker skips deprecated decorators, label never renders. |
| `studioLoreDecoHelp.end` | es | Not rendered: picker skips deprecated decorators, label never renders; text matches English. |
| `studioLoreDecoHelp.end` | vi | Not rendered: picker skips deprecated decorators, label never renders; vi text matches English anyway. |
| `studioLoreDecoHelp.instruct_depth` | ko | Not rendered: inert decorators are skipped by decoratorPicks, so the label never renders. |
| `studioLoreDecoHelp.instruct_depth` | ja | Not rendered: inert decorators are skipped by decoratorPicks, label never renders. |
| `studioLoreDecoHelp.instruct_depth` | cn | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_depth` | zh-Hant | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_depth` | de | Not rendered: inert decorators are skipped by decoratorPicks, label never renders. |
| `studioLoreDecoHelp.instruct_depth` | es | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_depth` | vi | Not rendered: inert decorators are skipped by decoratorPicks, so the label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | ko | Not rendered: inert decorators are skipped by decoratorPicks, so the label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | ja | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | cn | Not rendered: inert decorator skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | zh-Hant | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | de | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | es | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.instruct_scan_depth` | vi | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | ko | Not rendered: inert decorators are skipped by decoratorPicks, so the label never renders. |
| `studioLoreDecoHelp.is_user_icon` | ja | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | cn | Not rendered: inert decorator skipped by the picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | zh-Hant | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | de | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | es | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.is_user_icon` | vi | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | ko | Not rendered: inert decorators are skipped by decoratorPicks, so the label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | ja | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | cn | Not rendered: inert decorator skipped by the picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | zh-Hant | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | de | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | es | Not rendered: inert decorators are skipped by the picker, label never renders. |
| `studioLoreDecoHelp.reverse_instruct_depth` | vi | Not rendered: inert decorator skipped by picker, label never renders. |
| `studioLoreSettingsModuleNote` | de | A du string inside a whole du block (the Studio screens, the character memo); the page's German rule lists such strings under Needs review and does not convert them. Not applied (MC-11620). |
| `studioMembersRestoreEarlierVisit` | de | Du ('Verwende') matches neighbor studioMembersRestoreChanged ('kannst du'); Studio restore block is du throughout, so whole-block register question, not converted. |
| `studioMembersRevertMixed` | de | Du imperative 'Mache' matches the du-throughout Studio block (e.g. studioRestoreBody 'deinem'); whole-block register question, not converted. |
| `studioModuleListNameNeeded` | de | Du imperative 'Gib' matches the du-throughout Studio block; whole-block register question, not converted. |
| `studioPresetListActive` | ko | English 'In chats' suggests per-chat use but the badge marks the single active preset; ko mirrors it. Fix English first. |
| `studioPresetListActive` | cn | English 'In chats' implies per-chat use but code marks the single active preset; cn follows English. Suggest English fix first. |
| `studioPresetListActive` | de | English 'In chats' suggests per-chat use but code marks the single active preset; fix English first, German mirrors it. |
| `studioPresetListActive` | es | English 'In chats' suggests per-chat use but the flag marks the single active preset; Spanish mirrors it. Depends on English fix. |
| `studioRestoreTitle` | ja | English 'Restore the restore point?' is tautological; ja mirrors it faithfully. Fix depends on English source change. |
| `studioRestoreTitle` | de | English title repeats the noun ('Restore the restore point?'); German mirrors it. Body says values revert, so English should name the previous values. |
| `studioRestoreTitle` | es | English 'Restore the restore point?' is tautological; Spanish mirrors it faithfully. Fix English first, then this pair follows. |
| `studioRestoreTitle` | vi | English 'Restore the restore point?' is tautological; vi mirrors it faithfully. Fix English title first (the values are what get restored), then vi follows. |
| `studioScreenFilled` | de | A du string inside a whole du block (the Studio screens, the character memo); the page's German rule lists such strings under Needs review and does not convert them. Not applied (MC-11620). |
| `studioScriptsImportAskTitle` | vi | The pass-1 edit (Truy cập cấp thấp) would make the vi import sheet use two terms for Low Level Access, because its body (studioScriptsImportAskBody) and the pane's On line (studioScriptsLowLevelOn) k... |
| `studioScriptsLowLevelOff` | vi | The pass-1 edit (Truy cập cấp thấp) would make the vi pane use two terms for Low Level Access, because the On line (studioScriptsLowLevelOn) and the import sheet body keep the English term and belong... |
| `studioTgCarried` | es | 'Conservados' means kept, not carried to the new key; term is shared by the whole Carry family, so it needs one area-wide choice (e.g. 'trasladados'). |
| `studioTgCarried` | vi | Meaning gap is real, but 'giữ lại' is the quoted Carry term across Undo, Undone, UndoGone, Overwrite, Shared and AskOptions; a two-key edit breaks consistency. Needs a family-wide term decision. |
| `studioTgCarryYes` | es | 'Conservar valores' reads as keep, blurring the contrast with 'Dejarlos'; shared 'conserv-' family needs one area-wide decision (e.g. 'Trasladar valores'). |
| `studioTgCarryYes` | vi | Button label 'Giữ lại' is quoted by studioTgCarryOverwrite and studioTgCarryShared (vi.ts 2854-2855); renaming it alone orphans those references. Family-wide term decision needed. |
| `studioTgCombinedHint` | de | Du imperative 'Öffne'; the whole studioTg block is du (Prüfe, Ändere, Nutze), so no single-string conversion. Needs block-wide register decision. |
| `studioTgCrLine` | de | Du imperative 'Bearbeite'; studioTg block is du throughout, so not converted per register rule. Meaning matches English. |
| `studioTgEmptyGroup` | de | Du imperative 'Fülle oder lösche'; studioTg block is du throughout, not converted. Meaning matches English. |
| `studioTgStructure` | de | Du imperative 'Nutze'; studioTg block is du throughout, not converted. Meaning matches English (wording 'ändern' repeated, acceptable). |
| `studioTgUsesRestricted` | zh-Hant | Locale matches English, but English names one cause (unreadable text); real cases include group targets and unread owner models. English wording issue. |
| `studioTgUsesRestricted` | de | de matches English, but English overclaims unreadable text; also covers group targets and unread owner models. Fix English first. |
| `studioTgUsesRestricted` | vi | vi matches English, but English 'can't be read' is narrower than real cases (group targets, unread owner models); fix English first. |
| `triggerDesc.v2EndIndent` | ja | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2EndIndent` | cn | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2EndIndent` | de | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2Header` | ja | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2Header` | cn | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2Header` | de | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2RegexTestDesc` | de | The row uses a du imperative while its neighbouring effect rows use the neutral infinitive. Changing the verb form is a register change outside the maintainer's approved du-to-Sie list (MC-11620), so... |
| `triggerDesc.v2RunLLMDesc` | de | English 'from {{value}}' misleads (value is the prompt); German mirrors it. Suggested English: 'Send {{value}} to model => {{outputVar}}'. |
| `triggerDesc.v2SetCharAtDesc` | de | The row uses a du imperative while its neighbouring effect rows use the neutral infinitive. Changing the verb form is a register change outside the maintainer's approved du-to-Sie list (MC-11620), so... |
| `triggerDesc.v2SetLorebookActivationDesc` | de | The row uses a du imperative while its neighbouring effect rows use the neutral infinitive. Changing the verb form is a register change outside the maintainer's approved du-to-Sie list (MC-11620), so... |
| `triggerDesc.v2SetVarDesc` | de | The row uses a du imperative while its neighbouring effect rows use the neutral infinitive. Changing the verb form is a register change outside the maintainer's approved du-to-Sie list (MC-11620), so... |
| `triggerDesc.v2UnsupportedTrigger` | ja | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2UnsupportedTrigger` | cn | Not rendered (the key is referenced but nothing shows it) |
| `triggerDesc.v2UnsupportedTrigger` | de | Not rendered: no effect menu entry uses this name key; only the Desc key is live. |
| `triggerDesc.v2UnsupportedTrigger` | es | Not rendered: no effect menu entry uses this name key; only the Desc key is live. |
| `triggerDesc.v2UnsupportedTrigger` | vi | Not rendered: no effect menu entry uses this name key; only the Desc key is live. |
| `ttsElevenLabsKeyHint` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `utility.compactNeedsPreset` | de | A du string outside the maintainer's approved du-to-Sie list (MC-11620). The proposed Sie text is kept for a decision and not applied; only the seven listed strings and strings whose English changed ... |
| `utility.problemNotObject` | ja | ja mirrors English, but English states a rule instead of the problem under the damaged-preset alert; suggested English: 'The stored preset is not an object.' |
| `utility.problemNotObject` | cn | cn mirrors English, which states a rule, not the problem. Suggest EN 'The stored preset is not an object.' then cn 存储的预设不是对象。 |
| `utility.problemNotObject` | zh-Hant | zh-Hant mirrors English, which states a rule instead of the problem under a damaged-preset alert; English must be fixed first. |
| `utility.problemNotObject` | de | German mirrors English, which states a rule rather than the problem found; English fix needed first. Suggested English: 'The stored preset is not an object.' |
| `utility.problemNotObject` | es | English states a rule, not the problem (stored preset is not an object); es mirrors it. Suggested English: 'A task preset must be an object.' or name the fault. |
| `utility.problemNotObject` | vi | English states a rule, not the problem under the damaged-preset alert; vi mirrors it. Fix English first. |
| `utility.slash.skillAmbiguous` | de | Du imperative (Gib), but neighbours skillNeedsName, skillNotFound, compactNeedsPreset are all du; whole-block register decision, not converted. |

## No call site

Not edited (MC-5632); candidates for the dead-key ticket #1048. Rechecked by hand against the aliasing patterns that make a tracer miss a key.

- `alerts.screenshotMerging`
- `alerts.screenshotTaking`
- `hotkeyDesc.copy`
- `hotkeyDesc.edit`
- `hotkeyDesc.export`
- `hotkeyDesc.import`
- `hotkeyDesc.send`
- `hotkeyDesc.settings`
- `hotkeyDesc.translate`
- `setup.finally`
- `setup.theme`
- `unrecommended`
- `alerts.downloading`
- `hotkeyDesc.focusInput`
- `hotkeyDesc.home`
- `hotkeyDesc.modelSelect`
- `hotkeyDesc.nextChar`
- `hotkeyDesc.persona`
- `hotkeyDesc.popupEditor`
- `hotkeyDesc.presets`
- `hotkeyDesc.prevChar`
- `hotkeyDesc.previewRequest`
- `hotkeyDesc.quickMenu`
- `hotkeyDesc.quickSettings`
- `hotkeyDesc.reroll`
- `hotkeyDesc.scrollToActiveChar`
- `hotkeyDesc.toggleCSS`
- `hotkeyDesc.toggleLog`
- `hotkeyDesc.toggleVoice`
- `hotkeyDesc.unreroll`
- `hotkeyDesc.webcam`
- `auxModelUnderModelSettings`
- `createFolderOnBranch`
- `license`

## Scope and decisions

- Class E6S is the short-label part of class E6 (every key outside E1 to E5, E6L and E7): 4,130 paths (28,827 pairs) that no earlier pass had judged (33 of those paths carry fewer than seven pairs: they are out of class in the other locales and are in this report only for a follow-up edit or a quoted-label fix). The six pairs of `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff` in ko, ja and zh-Hant were edited in the E6L PR and are not counted here; the other four locales of those two keys are, and the two Vietnamese edits are held (see Carry-forward). `settingsShellPersonaBoundNone` was changed in the E6L PR and is not part of this class.
- 59 English strings changed. The maintainer approved 56 of 57 proposals in three dialogs on 2026-12-13, each item with its exact current and proposed English in the question text; every answer was "Approve all" for its group of five or six. The 57th proposal, `settingsPage.positiveNodeField`, was not put to the maintainer: the key labels both the positive and the negative node row, so the right fix is a new key and a call-site change, not a copy edit (see Carry-forward). Gate 2 then found that three of the approved strings were not true on every screen or were ambiguous (`usageStats.priceSource` quoted a label that exists only on the opt-in Settings shell, `utility.hooks.presets.read-only.name` claimed a block the preset does not enforce, `sbRaw` could be read as the unparsed source) and that `dynamicAssetsEditDisplay` did not name its stage; a fourth dialog on the same day put the exact current and proposed English of each of the four (and the new description of the read-only preset) to the maintainer, who approved all of them. Gate 2 round 2 then found four more English problems, and a fifth dialog on 2026-12-14 put the exact current and proposed English of each to the maintainer, who approved all four: `usageStats.priceSource` (replaced a second time: the footnote names no condition and no label, because the catalog prices apply whatever the update setting says), the description of the read-only preset (in a linked folder only instruction files such as AGENTS.md are covered), `chroMemoryItems` ("Items used", replacing the approved "Items found"; round 3 then found "Items used" false in shadow mode, where the items are selected but not added, and a sixth question approved "Items picked") and `triggerEffImperson` ("Add chat message", as the V2 effect). The same dialog approved the matching two quotes in the bundled assistant skill `src/ts/skills/bundled/app-howto/SKILL.md` ("Full backup", "replaces the matching data"), and a Korean question was settled (`setup.chooseCheapOrMemoryOption4Desc` reverted to the base). So 59 = the 56 approved proposals (some with English replaced after Gate 2) plus three new strings (`dynamicAssetsEditDisplay`, `utility.hooks.presets.read-only.description` and `triggerEffImperson`). The exact final English of all 59 is in the last section of this page.
- 858 locale edits (ko 96, ja 84, cn 162, zh-Hant 113, de 112, es 115, vi 176). 396 follow the new English; the other 462 have unchanged English and rest on a named rule (419 first pass, 2 follow-up, 41 Gate 2). The 28,000 or so Kept pairs were read against the English and the call site; they are listed by code only.
- 244 pairs on 127 paths are Needs review and not applied (105 of them German). Of the German pairs, 16 are du strings or du imperatives that sit outside the maintainer's approved du-to-Sie list (MC-11620): for the first 13 the first pass had proposed a Sie text (a neutral infinitive for four trigger rows), which is kept in the key report for a decision and was not applied; the others are strings of whole du blocks (the Studio screens, the character memo) that Gate 2 found coded Kept and that have no proposal. About 60 further German pairs wait on a whole-block register decision (the connections, slash, persona-builder and studioTg blocks), 12 are "Not rendered", and the rest wait on an English or caller decision that was not part of the approval.
- 34 keys have no call site (238 pairs; reported, not edited, MC-5632, removal belongs to #1048): 12 found by the tracers, 19 more that the follow-up pass reported and that were then checked by hand over `src` (no reference outside `src/lang` and tests): `alerts.downloading` and 18 `hotkeyDesc.*` keys (the only code that reads the `hotkeyDesc` group is `hotkeyDesc.loadout`), and 3 that Gate 2 found: `auxModelUnderModelSettings`, `createFolderOnBranch` and, in round 2, `license` (their names occur only as database, settings or theme-pack field names, nothing reads them as language keys; the cn edit of `license` was reverted). A key that the code names but no screen shows (a row behind a false condition, a retired flag) stays under Needs review with the reason "Not rendered".
- Tests: `src/lib/Others/AlertComp.toolLabels.svelte.test.ts` kept the English text of `alertComp.bytes` as the literal that must not render once a sentinel replaces the label; it now holds the new English ("characters"), and its title and header comment no longer say "Bytes". The title of a test in `src/lib/SettingsShell/DataShellPage.svelte.test.ts` names the new label of `settingsShellDataScopeFull` ("Full backup"); the title of one test in `src/lib/Utility/tests/McpServerSheet.svelte.test.ts` and a comment in `src/ts/setting/settingsSearch.test.ts` no longer name English text that changed (neither assertion changed). A search of `src` for the old text of every changed English string found no other test that pins it (chat-shell tests that stub their own language object with `Reply finished` or `Writing the reply` do not read `en.ts`). Round 2 also corrected the header comment of `src/lib/ChatShell/ChatShell.announce.svelte.test.ts` (it named the retired text "Reply finished"; the test stubs its own language object, so no assertion changed) and the comment in `src/ts/process/modules.ts` that still quoted the removed "download directory" text, and moved `docs/workflow/live-checks.md` from the old to the new label of the V2 effect. The golden hash and length of the changed skill in `src/ts/skills/tests/registry.golden.test.ts` were updated with the skill line.
- The follow-up pass returned no judgment for five pairs (`alerts.downloading` in ko, ja and cn, `createFolderOnBranch` in cn, `sidebarUi.flagRepeatBack` in cn); they keep their first-pass judgment (Needs review, or the dead-key code).

## Gate 2 (independent review, registered `opus-reviewer` dispatches)

Gate 2 ran in three rounds, each as fresh registered `opus-reviewer` dispatches (read-only, no repository writes).

**Round 1** (seven reviewers on the first tree, base 640f37778): A (the English changes), B1 (ko, ja), B2 (cn, zh-Hant), B3 (de, es), B4 (vi), C (Needs review, No call site, docs, mechanical checks) and K (a seeded sample of 488 Kept pairs). Reported token use: A 39,508, B1 201,651, B2 216,655, B3 206,700, B4 190,915, C 220,449, K 169,344. All seven returned `[REJECT]`. The mechanics were clean in every slice (no key added or removed, no placeholder or typed parameter list changed, CRLF kept, `git diff --check` clean). The substantive findings and what became of them:

- **Label-equality test (B2, B3, B4, red CI).** `settingsShellPageData` had been edited in cn, zh-Hant, es and vi, but `src/ts/settingsShell/settingsPages.test.ts` requires it to equal `backupAndFiles` in every locale (four failures). Reverted in all four locales; the pairs are Kept, with the test named as the reason. My first test selection had missed this file because it was chosen by key name; the final run is the whole suite.
- **English false at its call site (A).** `usageStats.priceSource` quoted "Update the model list automatically", a label that only the opt-in Settings shell shows (the default Settings screen says "Dynamic Model Registry"). `utility.hooks.presets.read-only.name` "Block file changes" claimed more than the preset does (it denies only the workspace file tools; writes to a linked folder stay possible). Both were put to the maintainer again with the exact new English and approved. The same fourth dialog covered `utility.hooks.presets.read-only.description` (new, because the name now says what the preset does and the description must agree), `sbRaw` (its approved English "Show parsed text" was replaced by "Plain text") and `dynamicAssetsEditDisplay` (new, found by K: the label now says "Modify Display", the stage its help text names, and the cn text said "interface"). That makes 58 English strings in all.
- **Quoted labels that no longer matched (B2, B4, B3).** zh-Hant `optViaSound`, `cardUpdate.sectionLore` and `presetLockTitle`, cn `ltExAdd` and `ltExSplit`, vi `cardUpdate.sectionLore`, `loreStatusRemoteOff` and `chatShellLoreUsedList` were reverted to the base, because a sibling string on the same screen quotes or names the old label. cn `promptTextInfoInsideChat` keeps its edit and the help text that quotes it was changed with it (`help.promptInfoInsideChatDesc`, cn).
- **Term splits introduced by the first pass (B1, B2, B3, B4).** ko `pluginsPage.resultAllCurrent` regained the qualifier "found" (찾은 업데이트가 없어요) and ko `alerts.mcpModuleImported` now uses 임포트 like the flow's button; es `leadingSingleQuote` and `leadingDoubleQuote` follow the trailing pair (Comilla), es `settingsShellDataScopeFull` reads "Respaldo completo" like its hint, es `botPrefix` is capitalised like its four siblings, es `groupTalkLevel` follows `talkness`; vi `persona` is "Persona" like the Settings page title, vi `settingsShellDataRestoreFileHint` regained "Một tệp", vi `trimStartNewChat` and `trailingSingleQuote` were aligned, vi and ja `studioScriptsLowLevelChange` now name the destination ("Đổi trong Nâng cao", "詳細設定で変更"), ja `ttsElevenLabsKeyHint` follows the control label (APIキー), ja `hubDescription` was aligned and es `patternTaskSlowHint` and `chooseChatTypeOption3` were corrected.
- **Kept pairs that should have been edited (K, own scans).** cn `icon` and cn `dynamicAssetsEditDisplay` (cn said "interface"/"icon" where the UI object is something else), de `cot` and de `autoContinueChat`; my own neighbour-term and quote scans on the fixed state found cn `imageReference`, cn `chatHTML`, cn `hypaV3Settings.maxMemoryTokensRatioError` and vi `trailingSingleQuote`, all fixed.
- **Records (C).** Two Needs review keys without a reader (`auxModelUnderModelSettings`, `createFolderOnBranch`) moved to No call site (33 keys now); `triggerDesc.v2Else` has a call site and became Kept in de, ja, cn and zh-Hant; the Register edits table lists the zh-Hant edit; the German scope note and the "-" legend were corrected; the Low Level Access carry-forward names the fact that decides it.
- **Editorial notes** (stale test comments and titles in four test files, one doc row, English that gives less information than before) were fixed or recorded; the remaining ones are in the carry-forward list below.

The reviewers' sample estimate of the miss rate among Kept pairs is one required edit in 360 non-Korean pairs (0.28%, a very wide interval: n is 1).

**Round 2** (seven fresh reviewers on the tree rebuilt on origin/main 990781443 after the E6L PR #2025 merged; slices A the English changes, C Needs review, No call site and the documents, D1 the ko, ja, cn and zh-Hant delta of the remediation, D2 the de, es and vi delta, K a fresh seeded sample of 480 Kept pairs and the 13 reverted pairs, Q1 and Q2 relationship sweeps over the edits of the four East Asian and of the three European locales). All seven returned `[REJECT]`. The mechanics were clean again (placeholders, typed parameter lists, CRLF, key sets). The substantive findings and what became of them:

- **English that was not true (A).** `usageStats.priceSource` (catalog prices apply whatever the update setting says), the read-only preset description (the instruction-write deny also covers instruction files such as AGENTS.md in a linked folder), `chroMemoryItems` ("Items found" counts only the packed items, next to "N found items did not fit") and `triggerEffImperson` (V1 "Send chat" against the renamed V2 effect). The maintainer approved a replacement for each with the exact English (fifth dialog, 2026-12-14); the locales follow. The bundled assistant skill `app-howto/SKILL.md` still quoted two replaced texts ("Everything", the old restore hint); updated with the maintainer's approval. The false "no further case" sentence of the quote-scan record was rewritten.
- **Round 1 reverts that the rebase made wrong (C, D1, D2, K, Q1, Q2).** zh-Hant `presetLockTitle` and vi `chatShellLoreUsedList` had been reverted because their siblings said the old term; the E6L PR (merged in the new base) had changed those siblings. Both edits were re-applied. The other eleven reverts were checked and stand. The same rebase made es `truthy` and es `triggerInputLabels.conditionTruthy` swap terms (each reason cited the other's base text); `truthy` is back at the base "Truthy" and de `truthy` follows de `conditionTruthy`.
- **Quoted labels and neighbours (Q1, Q2, D2).** Fixed: vi `taskParamModes.byModelNote`, `studioLoreOptionUnused`, `usePromptTemplate` and `help.formatOrder`; the es and cn `playground.embeddingSharedSettingsNote`; es `studioMembersStepTalk`; the three zh-Hant restore notices (歷程記錄, the History button's label); cn `studioKindBasic`; de `unformatQuotes` and `ttsReadOnlyQuoted` (Zitat means citation); vi `activationKeys` and `SecondaryKeys` (aligned to "khóa", the term of the other lore-key strings); de `dynamicAssetsEditDisplay` (straight quotes, MC-5630); `trimStartNewChat` in all seven locales (the marker is the English text [Start a new chat] in the prompt, so the quote keeps it). cn `license` has no call site: its edit was reverted and the key moved to No call site.
- **Korean (Q1).** The sibling cards of `setup.chooseCheapOrMemoryOption4Desc` keep a hedge, so one de-hedged card differed from them. The maintainer chose to revert the Option4Desc edit (2026-12-14).
- **Records (C, D1, D2, K, Q1, Q2).** The Register edits table lists the zh-Hant edit; the German scope sentence, the `allowPrivateNetworkNative` hold reasons (the E6L PR had changed `allowPrivateNetworkNativeNotSaved`), the class statement and the reasons of cn `icon`, cn `imageReference`, vi `slashDescTestLorebook`, vi `studioScriptsLowLevelChange` and zh-Hant `cardUpdate.sectionRegex` were corrected (the thirteenth round 1 revert was the Korean style edit of `setup.openAIDesc`); three German du strings coded Kept (`studioLoreSettingsModuleNote`, `studioScreenFilled`, `charMemoHelp`) are now Needs review; MC-11690 no longer gives a wrong example; two stale code and test comments were fixed.
- **Recorded, not changed (known limitations):** the run-start context line of the read-only preset, "matching data" in the restore hint, the toggles chip against `chatShellTogglesChangedState`, the help `promptInfoInsideChatDesc` that names the classic label, the cn `provider` against its help text, ja `hubDescription` and cn `imageReference` (low-confidence taste), es Title Case in rewritten labels, the same English-defect reason coded differently in different locales, and the term splits listed under Carry-forward. One diagnostic: `src/App.studioMount.svelte.test.ts` "Settings wins when both flags are set" is a timing flake (it failed twice under load and passed alone and on the main checkout; it names no edited key).

**Round 3** (three fresh reviewers on the committed PR #2027, base 990781443 merged with 63025d4e5: A the English, tests and the bundled skill, D the 61 pairs of the second remediation and their relationships, C the records). Reported token use: A 198,585, C 170,130, D 196,196. A and D returned `[REJECT]`, C `[EDITORIAL]`. The findings and what became of them:

- **My own edit error (A, D).** The cn and zh-Hant `usageStats.priceSource` edit inserted the new phrase instead of replacing the old one ("model data downloaded model data"). Fixed. A scan of the 61 pairs for old wording quoted by other strings found only incidental matches.
- **English false in shadow mode (A).** The approved "Items used" (`chroMemoryItems`) is false when ChroMemory runs in shadow mode (items are selected, the same tab says "Found, not added"). The maintainer approved "Items picked" (sixth dialog, 2026-12-14); the locales follow. The other three English strings changed in round 2 were re-traced as true.
- **Wiki (A).** `docs/wiki` quoted five replaced labels on three pages (Target Tokens, No Wait for Translate with a description that disagreed with the code, Use Dynamic Assets in Display, Trim 'Start New Chat' Messages, Output Image Modal); updated.
- **Records (C, D).** The stage handoff lines for `allowPrivateNetworkNative` and the German pairs, the English section's count and dates, the lorebook counts (31 against 74), two typos, the missing 13th round 1 revert (the Korean style edit of `setup.openAIDesc`, reverted) and the MC test-file list were corrected; the es `truthy` reason no longer names a select that only the V2 editor has. Recorded: `app-howto/SKILL.md` line 22 ("replaces the matching data") and line 24 ("all current data is lost") disagree for a settings-only .rtb, as `backupLoadConfirm` does.

Round 3 does not claim that no case is left: the fixes after it were checked by the author only (a scripted diff, the locale and skill tests, svelte-check).

## Carry-forward and known limitations

- `settingsPage.positiveNodeField` (English "Positive text node: input field name") is also the label of the negative node row, so the negative row reads "Positive". The fix needs a second key and a change at the call site: a ticket candidate, not edited here.
- `allowPrivateNetworkNative` in ja, cn, zh-Hant, es and vi (5 pairs, held): the label and `nativePrivateNetworkBlocked`, which quotes it verbatim, say "private network" while the Help and Warning of the same setting say "local network", as the English does everywhere (since the E6L PR, `allowPrivateNetworkNativeNotSaved` says local network in ja, cn, es and vi; only zh-Hant still says 私有網路 there). A fix has to change the label and that one quote together (the quote must match exactly) in five locales: one coordinated edit across two classes, held for a decision.
- `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff` in vi (2 pairs, held): the first-pass edit "Truy cập cấp thấp" would split the Vietnamese import sheet and pane between two terms, because `studioScriptsImportAskBody` and `studioScriptsLowLevelOn` keep the English "Low Level Access" (cn, de, es and vi keep it in all four; ko, ja and zh-Hant use their locale label in all four since the E6L PR). The destination toggle itself (`lowLevelAccess`, on the Studio Advanced node) is localized in every locale (vi "Truy cập cấp thấp", cn 低层级访问, de Low-Level-Zugriff, es Acceso de Bajo Nivel), so the pane strings of cn, de, es and vi, including the kept cn, de and es ones, name the setting differently from its own label. The E6L PR followed the toggle label in ko, ja and zh-Hant; the pending decision is effectively "follow the toggle label in the other four locales", one decision for the four keys.
- German du strings outside the approved list (16 pairs, held; 105 German pairs in all are Needs review): see the key report for the proposed Sie text. `utility.compactNeedsPreset` also uses "Aufgaben-Preset" where the screen says "Aufgaben-Voreinstellung" (the task preset term of de and vi is a whole-locale decision, see the E6L page).
- Keys that other keys quote (a label that a sentence names in quotes) must change together. Gate 2 found several that the first pass had missed in round 1 and eleven more in round 2 (vi `taskParamModes.byModelNote`, vi `studioLoreOptionUnused`, the es and cn `playground.embeddingSharedSettingsNote`, es `studioMembersStepTalk`, the three zh-Hant restore notices, vi `usePromptTemplate` and `help.formatOrder`, de `unformatQuotes` and `ttsReadOnlyQuoted`); they are fixed in this PR. Two round-1 reverts (zh-Hant `presetLockTitle`, vi `chatShellLoreUsedList`) rested on sibling text that the E6L PR had changed on the new base, and were re-applied. The author scans did not find these cases, so no scan of this kind is exhaustive: round 3 re-swept the fixed tree (its result is in the Gate 2 section); no sweep is exhaustive. The one open case is `allowPrivateNetworkNative` above.
- Korean: the maintainer reviews the strings listed under "Korean for maintainer review". Korean maintainer terms (첫 메시지, 임포트, 컨티뉴) were preserved.
- English leads found at Gate 2 and not changed here (call-site or product decisions; ticket candidates): `connectionsTestOk` ("{n} models found" reads "1 models" for one model, so it needs a count-aware function), `partialEdit.matchesFound` (the caller renders "{n} {text}", which forces English word order and "1 matches found"), `askReRollAutoSuggestions` (the body of a confirm is a title-case label, not a question), `iconSize` ("Icon Size" sets the chat avatar size, so "Avatar size" would be accurate), `fixedChatTextarea` ("Fixed at the bottom of the chat window" does not name the message input box that the checkbox pins; the shell relabel says "Pin the input box to the bottom of the screen"), `utility.readOnlyNewer`, `utility.servers.sheet.needsNewer` and `ltMacroRows.pick` (the unproven "newer version" cause or the no-argument number case that sibling strings lost, left as they are), `triggerDesc.v2GetLorebookByIndex` (now almost the same as the Deprecated `v2GetLorebookEntry`), `settingsShellInputLongPressEditHint` ("in a text field" is wider than the code: the composer and multi-line fields), `loreStatusRemoteOff` (its English still says "not supported yet"; the build keeps remote dense search on, so the line cannot be reached from the settings pages), and `backupLoadConfirm` ("All current data will be lost" is asked before a settings-only .rtb is chosen, while the restore hint now says "replaces the matching data"), the run-start context line "This workspace is read-only." that the read-only preset injects (the model reads it; like the description it overstates linked folders), the help `promptInfoInsideChatDesc` (it names the classic label of the check, which the Settings shell relabels), "matching data" in the restore hint (it may understate a full .bin restore; low confidence), the toggles chip "On only" against the wording of `chatShellTogglesChangedState`, `settingsShellInputEasySizeHint` (names a Display page that is labelled "Display & reading"), `chatShellFirstReply` and `chatShellNextReply` (the greeting pager tooltip calls first messages "replies") and `settingsPage.allowAdult` ("Allow adult" for an option that allows adults only). `successExport` ("Exported and saved") is true on every path but no longer says where the file is on desktop Tauri, where the file goes to the Downloads folder without a picker; a complete fix needs a second key per path.
- Locale term splits recorded, not changed (each spans keys of other classes or a whole block, so one decision each): de "Figur" in the seven chat-shell sidebar strings against "Charakter" in the rest of the app (kept the same way in E3); vi "Sách truyền thuyết" in the trigger-editor strings (the cardUpdate sheet keeps the older term so that screen stays consistent; `chatShellLoreUsed` and its list now say Lorebook); zh-Hant 知識書 on the cardUpdate sheet against "Lorebook" elsewhere; vi "tài sản" against "tài nguyên" for assets (each edit agrees with its own screen); de "Zeitraum" against "Periode" in the NanoGPT dashboard, "Anforderung" against "Anfrage" in `ShowLog` and `noRequestLogs`, and "Profil" on the Home persona chip against "Personas" on the page; ja `usageStats.priceInvalid` "小数" can read as "must have a fractional part" (the English says "decimal number" and the rule also accepts integers); ko `setup.chooseCheapOrMemoryOption1Desc`, `Option2Desc` and `Option4Desc` keep a hedge ("수 있습니다") that the English does not have (the maintainer kept all three as they were, 2026-12-14); ko `descriptionPrefix` (캐릭터 설명 접두사) and its shell relabel (앞머리) use different words; ko and ja `studioRegexListNotEditable` still say 클래식 편집기 and クラシックエディタ (a long text of class E6L); cn `chatHTML` and `setup.theme` carry the Traditional-script 介面 (the first is fixed here, `setup.theme` has no call site); cn "示范消息" in `ltExEmpty` against "示例" on the cards; de "Lorebook" in six strings (`bulkEnabling`, `slashDescTestLorebook`, `help.useRegexLorebook`, `cardUpdate.sectionLore`, `cardUpdate.moduleNote`, `store2Boot.peerRecordLore`) against "Lore-Buch" in about 97; vi "sách truyền thuyết" in 31 strings against "Lorebook" in 74, and `errors.toomuchtoken` "Mã thông báo" for LLM tokens; vi `unformatQuotes` "trích dẫn" against `customQuotes` "ngoặc kép"; es `sidebarUi.regexIn` and `regexOut` "ENTRADA/SALIDA" against "IN ... OUT" in `help.regexScript`; cn `provider` 提供商 against 图像生成提供者 in `help.sdProvider` and 图像提供者 in `keiImageProviderUnavailable`; es rewritten labels (`dynamicAssetsEditDisplay`, `leadingSingleQuote`, `leadingDoubleQuote`) keep the English Title Case; ja `hubDescription` was edited on a weak reason (the base was acceptable); the same English-defect reason carries different codes in different locales (for example `chatShellNoSavedReplies`: K K R R K K R); the cn help `promptInfoInsideChatDesc` quotes 提示词文本 and then says 提示文本.
- The Kept pairs were read, not re-judged one by one at Gate 2: a seeded sample of 488 Kept pairs (418 outside Korean, which only the maintainer reviews) held two that should have been edited (cn `dynamicAssetsEditDisplay` and cn `icon`, both fixed here), and a random 360 of the 23,500 or so non-Korean first-pass Kept pairs held one (about 0.28%; with one hit the interval is wide, roughly 0.01% to 1.5%). Round 2 drew a fresh seeded sample of 480 non-Korean Kept pairs: 0 required edits (rule-of-three upper bound about 0.6%), and 3 German du strings that had been coded Kept and are now Needs review (`studioLoreSettingsModuleNote`, `studioScreenFilled`, `charMemoHelp`). The two relationship sweeps found nine Kept pairs that carried the defect of an edited neighbour; they are edited. So some tens of Kept pairs may still deserve an edit; a later pass could sample again.

## Process disclosure

- The tracer, translator, verification, arbitration and follow-up agents ran as subagents of Workflow runs, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the signature restore, the diff check and the test runs were scripts. The independent Gate 2 reviews of this PR were registered dispatches.
- Measured subagent token use of this PR: main run 393 agents, 32.83M; the one path the tracer skipped (`settingsShellQuoteStyle`, kept) 10 agents, 0.33M; English-defect proposals 79 agents, 3.81M; follow-up pass 324 agents, 13.00M (24 agent results came back empty; the merge found exactly five pairs without a judgment, named above, both verifiers answered in all 35 batches and no arbiter result was missing); together 806 agents, 49.97M. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the Gate 2 section. For the whole round, the earlier total of 1,196 agents and 77.95M (the E6L and E7 PRs included) and this PR make 2,002 agents and 127.92M. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string. A string whose English changed (maintainer-approved) was rewritten in the locales that did not already match it, in the file's majority register (German: Sie). Chinese 您/你 and Spanish tú/usted were changed only where the same flow already used one form (cn and zh-Hant `studioLoreSettingsModuleNote`; es `hypaV3Modal.convertLabel` and `hypaV3Modal.searchPlaceholder`). German du-to-Sie conversions outside the approved list were not applied.


## Exact English after this PR

The 59 changed English strings as they stand in `en.ts`, unabridged (the table above shows backticks as &#96;). Function-valued strings are shown as the function source without its parameter types.

### `alertComp.bytes`

~~~~
characters
~~~~

### `autoContinueMinTokens`

~~~~
Minimum Reply Tokens (Auto Continue)
~~~~

### `chatShellReplyFinished`

~~~~
Reply ended
~~~~

### `chatShellReplyInProgress`

~~~~
Unavailable while a reply is in progress
~~~~

### `chatShellTogglesChangedState`

~~~~
Show only toggles that are on or changed for this chat
~~~~

### `chroMemoryItems`

~~~~
Items picked
~~~~

### `chroMemoryLastBuild`

~~~~
Full build cause
~~~~

### `connectionsNameDuplicate`

~~~~
Name saved. Another connection already has this name.
~~~~

### `dynamicAssetsEditDisplay`

~~~~
Use Dynamic Assets in Modify Display
~~~~

### `fixedChatTextarea`

~~~~
Fixed at the bottom of the chat window
~~~~

### `importNotCardFile`

~~~~
This file can't be imported as a character card.
~~~~

### `loreStatusRemoteOff`

~~~~
Keywords only: online embedding models aren't supported by LoreBook+ yet.
~~~~

### `ltMacroRows.random`

~~~~
Random number or pick
~~~~

### `modelGridCouldNotLoad`

~~~~
Could not load model list.
~~~~

### `nanoGPTRenewsLabel`

~~~~
Current period ends:
~~~~

### `nativeReplyInterrupted`

~~~~
{name}'s reply was cut off
~~~~

### `noWaitForTranslate`

~~~~
Don't wait between DeepLX translation requests
~~~~

### `outputImageModal`

~~~~
Image output
~~~~

### `patternTaskToastsLabel`

~~~~
Tasks
~~~~

### `playground.videoNoDuration`

~~~~
Couldn't read this video's duration
~~~~

### `pluginImportNothing`

~~~~
Nothing was imported.
~~~~

### `pluginProviderNotFound`

~~~~
Plugin not available. Change the model or enable the corresponding plugin.
~~~~

### `pluginsPage.accessIpc`

~~~~
+ can talk with {count} other plugin(s)
~~~~

### `pluginsPage.resultAllCurrent`

~~~~
No updates found
~~~~

### `promptInfoEmptyToggle`

~~~~
No custom toggles were active for this message.
~~~~

### `sbRaw`

~~~~
Plain text
~~~~

### `settingsShellDataRestoreFileHint`

~~~~
A .bin or .rtb file. It replaces the matching data in this app.
~~~~

### `settingsShellDataScopeFull`

~~~~
Full backup
~~~~

### `settingsShellHkActions.persona`

~~~~
Persona list
~~~~

### `settingsShellHkActions.toggleLog`

~~~~
Request log
~~~~

### `settingsShellInputLongPressEditHint`

~~~~
On touch devices, a long press in a text field opens the editor window
~~~~

### `settingsShellInputMenuHypaHint`

~~~~
Adds an item that opens the memory summary window when a memory system is on
~~~~

### `settingsShellPersonaImportBad`

~~~~
No persona data found
~~~~

### `store2Boot.recoveryResultTitle`

~~~~
This step could not be completed
~~~~

### `studioBannerNoLocks`

~~~~
History can't be saved on this page.
~~~~

### `studioFormLoading`

~~~~
Loading…
~~~~

### `studioHistoryStepDropped`

~~~~
That step can no longer be replayed here and was removed from history.
~~~~

### `studioLoreImportNone`

~~~~
No lorebook entries were added.
~~~~

### `studioPresetNotUsed`

~~~~
Not used by this version.
~~~~

### `studioStepRestorePoint`

~~~~
Restored from a restore point
~~~~

### `successExport`

~~~~
Exported and saved
~~~~

### `triggerDesc.v2GetLorebookByIndex`

~~~~
Get lorebook by index
~~~~

### `triggerDesc.v2Impersonate`

~~~~
Add chat message
~~~~

### `triggerDesc.v2ImpersonateDesc`

~~~~
Add chat message as {{role}} with {{value}}
~~~~

### `triggerDesc.v2SpliceArrayVarDesc`

~~~~
Add {{value}} to array variable {{var}} at index {{start}}
~~~~

### `triggerEffImperson`

~~~~
Add chat message
~~~~

### `trimStartNewChat`

~~~~
Omit the "Start a new chat" marker from the prompt
~~~~

### `usageStats.priceInvalid`

~~~~
Enter a decimal number of 0 or more, with at most 12 digits before and after the decimal point.
~~~~

### `usageStats.priceSource`

~~~~
Prices come from the downloaded model data (LiteLLM and OpenRouter), or from a price you set.
~~~~

### `utility.history.needsNewer`

~~~~
Can't be resumed in this version of the app
~~~~

### `utility.history.workspaceGone`

~~~~
Its workspace no longer exists, so it can only be opened to read.
~~~~

### `utility.hooks.presets.no-key-send.description`

~~~~
Blocks a message that looks like it contains an API key or a private key.
~~~~

### `utility.hooks.presets.read-only.description`

~~~~
Adds deny rules for tools that write, delete or overwrite workspace files, and a rule that tells the assistant. In a linked folder, only instruction files such as AGENTS.md are covered. You can remove the deny rules under Deny rules.
~~~~

### `utility.hooks.presets.read-only.name`

~~~~
Block workspace file changes
~~~~

### `utility.interruptedMarker`

~~~~
No reply was received. Send a message to try again.
~~~~

### `utility.library.page.frontmatter.frontmatter-field-type`

~~~~
The name or description in the header of SKILL.md is missing or isn't text.
~~~~

### `utility.library.sheet.needsNewer`

~~~~
This library entry can't be read.
~~~~

### `utility.servers.editor.lanNotSaved`

~~~~
The change applies until the app restarts. The setting could not be saved.
~~~~

### `utility.servers.sheet.needsNewer`

~~~~
Can't be read by this version of the app
~~~~

## Not covered

The earlier classes and the long-text and help parts are covered by their own pages. The keys with no call site are reported, not edited. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
