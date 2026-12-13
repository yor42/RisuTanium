# UI copy inventory, E6L (long text) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` c17506905. This page records the dispositions of the 988 paths of class E6L that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-e6l-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2019 or named in the key reports of the E4/E5, E2, E3 and follow-up pages, and the three `pickedAssetLimit` strings that #2003 owns.
2. Sharded the rest by flow (about 45 paths each, 21 shards; the nine paths the tracers dropped from the long-text shards were run as a 22nd shard). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Four adversarial lenses (meaning, overclaiming, length and accessibility, register) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit.
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged (19 lists the translators had returned untyped were restored from the base by a script), `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and only those listed under "No call site" are unreferenced. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632).

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 984 | 73 | 906 | 4 | 1 |
| ja | 984 | 59 | 915 | 9 | 1 |
| cn | 985 | 79 | 899 | 6 | 1 |
| zh-Hant | 987 | 97 | 885 | 4 | 1 |
| de | 974 | 71 | 857 | 45 | 1 |
| es | 972 | 93 | 871 | 7 | 1 |
| vi | 981 | 65 | 909 | 6 | 1 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13)

44 English strings changed after the maintainer approved the list; the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `chatShellEditNotSaved` | Names 'closed or archived' as the cause for every refused edit. | The change wasn't saved. |
| `cleanUnusedFilesStopped` | States one cause (the app started using its data) for every stop reason. | (deleted: number) => &#96;The clean-up stopped early. ${deleted} ${deleted === 1 ? 'file was' : 'files were'} deleted before it stopped. Try again later.&#96; |
| `playground.embeddingSharedSettingsNote` | 'These two fields' is ambiguous among URL, proxy key, request model | The Key/Password and Request model fields are your memory settings. Editing them here changes chat memory too. |
| `rtbExportAssetsLeftOut` | 'could not be read' is wrong for assets omitted because their name cannot be stored | (count, names) => &#96;${count === 1 ? '1 image or file asset' : &#96;${count} image or file assets&#96;} could not be included, so ${count === 1 ? 'it is' : 'they are'} not in the backup. A characte... |
| `saveStorageFull` | 'browser storage' and 'try again' are wrong: the app retries automatically and the key shows on any quota error | Your storage is full — free up space (delete old chats, characters, or backups). Your latest edits could not be saved yet and the app keeps retrying. |
| `saveTaskPresetsHeldNotice` | 'the preset' for task presets uses the same word as bot presets | (name) => &#96;RisuTanium cannot save the task preset ${name}: its data is not valid, and a plugin may have changed it. Everything else is still saved, but changes to task presets are not saved until... |
| `settingsShellDataLeaveOutTaskParameters` | 'N presets with per-task parameters' under 'leaves out' reads as if the presets are omitted. | (count) => count === 1 ? 'per-task parameters of 1 preset' : &#96;per-task parameters of ${count} presets&#96; |
| `store2Boot.noticeSeeded` | 'not in this browser's storage' is wrong on Android, desktop and Node-server builds. | No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup f... |
| `store2Boot.peerAutoExportNotFinished` | Names the 'Export this tab first' button when it can be hidden. | The automatic export did not finish, so no complete backup file of this tab was made. |
| `studioHistoryDeviceNote` | 'kept in this browser' is false in the Tauri app | History is kept on this device. It is not synced or exported. |
| `studioLoreImportRenamed` | 'Already in this lorebook, so changed' does not say what changed | (ids: number, folders: number) => &#96;Imported items got new IDs because theirs were already in use: ${[ids > 0 ? (ids === 1 ? "1 entry ID" : &#96;${ids} entry IDs&#96;) : "", folders > 0 ? (folders... |
| `studioPortraitAddNote` | The note says the previous main stays as another photo, but it is shown only when there is no main photo. | The new photo becomes the main one |
| `studioZipExported` | With n=0 the warning toast reads 'Exported 0, m left out' though no file was saved. | (n: number, m: number) => (m === 0 ? (n === 1 ? "Exported 1 file" : &#96;Exported ${n} files&#96;) : n === 0 ? &#96;Nothing exported, ${m} left out&#96; : &#96;Exported ${n}, ${m} left out&#96;) |
| `utility.library.skills.copyKept` | 'The existing files were kept' is false when every file was refused. | (name: string) => &#96;The skill "${name}" was not copied.&#96; |
| `utility.readOnlyNewer` | States a newer app version saved the conversation, a cause the app does not know. Gate 2 then found the approved text still inexact or inconsistent; the mainta... | This conversation has a format this version can't continue, so it is read-only here. Copy as Markdown and Save as .md still work. |
| `backupOversizeLeftOut` | '(a character keeps only a placeholder)' is stated for all items. | (items: string[]) =>         &#96;${items.length === 1 ? '1 item is' : &#96;${items.length} items are&#96;} 4 GiB or more, which is more than one entry of a backup file can hold, so ${items.length ==... |
| `chatImportMediaNotKept` | 'in the chat' is wrong when the count totals several chats. | (count: number) => count === 1 ? '1 picture or audio clip was not imported.' : &#96;${count} pictures or audio clips were not imported.&#96; |
| `chatShellTogglesResetDone` | 'back to its default' is untrue for text toggles. | (label: string) => &#96;${label} reset&#96; |
| `loreStatusReadOnly` | States the embeddings were saved by another page, which the app does not know. | This page is read-only, so it uses saved embeddings but can't save new ones. |
| `nativeImportReattachDone` | 'Your data is unchanged' is not verified; only the staging copy was followed. | The backup restore was interrupted. Restore the same backup file again to finish. |
| `noWebGPU` | 'Performance will be significantly slower' is certain, but only navigator.gpu absence is checked. | WebGPU is not supported by this browser or OS. Performance may be significantly slower. |
| `parkedReplyBody` | Names only the chat; the caller also covers a missing character or one in Trash. | {name}'s reply arrived after its chat or character was deleted or moved to Trash. It is kept on this device until you discard it. |
| `rtbRestoreLineOmittedUnits` | Parenthetical names only task presets or chat alternatives, but omitted units also include saved Utility conversations | (count) => &#96;- ${count === 1 ? '1 damaged item' : &#96;${count} damaged items&#96;} that the backup was made without&#96; |
| `rtbRestoreSettingsNotSaved` | 'They are saved later' promises a retry that this site does not verify | The settings were applied but could not be saved. The interface preferences were not applied. Restore the backup again to apply them. |
| `settingsPage.imageInputNotSupported` | States non-support as fact though also shown when the model list is not loaded or the model is missing. Gate 2 then found the approved text still inexact or in... | No image input listed for this model. Refresh the model list to check. |
| `settingsPage.loraNotSupported` | Asserts no LoRA support even when the list is unloaded or the model missing. Gate 2 then found the approved text still inexact or inconsistent; the maintainer ... | No LoRA support listed for this model. Refresh the model list to check. |
| `settingsShellPersonaBoundNoneActive` | 'No linked chats' overclaims because listBoundChats skips cold-stub characters | No linked chats found · used in chats with no persona set |
| `store2Boot.flaggedWorkspaceFileLine` | 'its text is unavailable until you restore it, and the stored file is kept as it is' is not verified by the call site. | (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.peerSaveMine` | 'the other tab's change' omits that the peer can be another device. | Save mine (this tab's version replaces the change from the other tab or device) |
| `studioBannerOtherTab` | 'Changes made here are kept in memory only' reads as if the edits are unsaved | Another tab is saving this character's history. New history stays in memory only. |
| `studioLoreImportSkipped` | Also counts entries that failed migration, not only non-lorebook items. Gate 2 then found the approved text still inexact or inconsistent; the maintainer appro... | (n: number) => n === 1 ? "Skipped 1 item that couldn't be added as a lorebook entry." : &#96;Skipped ${n} items that couldn't be added as lorebook entries.&#96; |
| `studioTgCarryRecheck` | 'Saved values changed' is likely but not certain; signature also covers the notice. Gate 2 then found the approved text still inexact or inconsistent; the main... | This question changed. Check it again. |
| `studioTgCarryShared` | 'Carrying changes its value there too' states a certain change. | (key: string, sources: string) => &#96;“${key}” is also used by ${sources}. Carrying can change its value there too.&#96; |
| `studioTgRewriteLoss` | List of dropped items omits the structural-key case that hasLoss also shows. Gate 2 then found the approved text still inexact or inconsistent; the maintainer ... | Editing this line rewrites it: extra ‘=’ fields, an ignored default, an unknown type, stray options or a divider or note key are dropped |
| `studioTgUsesWillChange` | Count n has no unit noun, and 'will change to the new key' is vague about the pending action. | (owner: string, n: number) => n === 1 ? &#96;${owner}: 1 use will change to the new key&#96; : &#96;${owner}: ${n} uses will change to the new key&#96; |
| `studioZipLarge` | 'This archive is about N MB' is inexact for import and export. Gate 2 then found the approved text still inexact or inconsistent; the maintainer approved the c... | (mb: number) => &#96;The files total at least ${mb} MB. Continue?&#96; |
| `themePackBroken` | 'remove it here' is shown for a broken built-in pack that has no Remove button. | (name: string, reason: string) => &#96;The theme pack "${name}" was not applied: ${reason}. It is kept; if it is a custom pack you no longer need, remove it here.&#96; |
| `utility.folderNotFoundNotice` | 'can't be found' asserts the folder is gone, but the missing state also covers a failed root check. | This workspace's folder isn't available, so this reply runs without it. |
| `utility.history.showMore` | 'Show 120 more' states the total hidden count but one click reveals at most 50. | (count: number) => &#96;Show more (${count} left)&#96; |
| `utility.library.preset.intro` | Says picking the workspace in a new conversation selects the preset. | In an empty conversation, picking this workspace selects this preset. |
| `utility.library.sheet.empty` | 'The library has no skills' can be untrue when entries are unreadable. | No skills for workspaces are available. |
| `utility.workspaces.folderSecretNote` | 'never sent' is absolute while secrets are recognized by name only | Files whose names look like secrets, such as .env files and private keys, are never sent to the AI provider. |
| `settingsShellPersonaBoundNone` | Sibling of settingsShellPersonaBoundNoneActive: 'No linked chats' overclaims because listBoundChats skips cold-stub characters. | No linked chats found |
| `utility.readOnlyWorkspaceGone` | Names the two buttons that still work as "Copy and Save as Markdown", but the buttons read "Copy as Markdown" and "Save as .md" (found with utility.readOnlyNew... | The workspace of this conversation no longer exists, so it is read-only. Copy as Markdown and Save as .md still work. |

A cell is shortened with "..." where it is long. The full English of every row is in the last section, and the approval basis of the corrected texts is in the scope note and in the Gate 2 section.

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `alertComp.realmShareNotice` | Dead branch, no live call site: not an English wording defect. Report as dead key for #1048 (MC-5632); do not reword. Also listed under Needs review; the reason is in that table. |
| `alerts.mcpStdioApprovalsNotCleared` | The sentence is true for the running app: unreadable approvals are not honored. The kept file is the cause of the notice, and the location is shown. Keep. Also listed under Needs review; the reason is in that table. |
| `allowPrivateNetworkNative` | English is fine; this is a locale terminology drift, not an English defect. Flag to the integrator: align cn, zh-Hant, ja, es, vi label, NotSaved and sibling keys to the local-network term, or the maintainer decides. |
| `allowPrivateNetworkNativeNotSaved` | For a disable, 'reverts to off' is still true (session value was off). Two causes share one alert and the text distinguishes them. Long but each clause carries a real state; keep. |
| `backupAlternativesLeftOut` | MC-5631 requires a count branch where the count exists. Keep the 'found while the backup ran' distinction and the saved-chats reassurance; only fix grammar. |
| `backupBranchesLine` | MC-5631: proper plural branches. Leave MiB wording untouched (#2003). Keep every part and the size estimate. |
| `backupForkChatDataLeftOut` | MC-5631 count branch is due; splitting the stacked clause is grammar only. Keeps late-found distinction, kinds note and saved-chats reassurance. |
| `backupLoadWorkInProgress` | It is a factual escape route, not an instruction to reload, and states a consequence (work ends). Keep; shared by seven callers, so wording must stay generic. |
| `bootstrap.resetLorebookQuestion` | The lorebook is already corrupted and unusable, so 'Reset' is an effective word. The No consequence is stated. 'Erase' is taste, and it would force seven locale rewrites. Also listed under Needs review; the reason is in that table. |
| `bootstrap.dataCorruptionDetected` | A non-list lorebook is invalid data; 'corrupted' matches the sibling reset question and is not misleading. |
| `cardUpdate.disabledNoRisuSettings` | Narrow edge case; the card does lack the app-specific data that section would take. Sentence stays acceptable. |
| `cardUpdate.sheetIntro` | User keeps the chats on the live card; the Trash detail is not a decision input and adding it is new help text. Also listed under Needs review; the reason is in that table. |
| `charBulkExportDone` | Accurate; the skipped list follows and explains it. |
| `charLogCount` | Reachable only for foreign or older rows, but MC-5631 requires a plural branch where the call site has the count. |
| `chatReplyRunning` | Wording is a status about an in-progress reply; failure is handled by other surfaces. Suggested alternatives are no more accurate. |
| `chatShellBulkPersonaArchived` | Narrow race; the outcome (binding not written) is the same and a precise sentence would need a new branch. |
| `chatShellChatStats` | Ungrammatical on every render with a time. Minor in severity, but a naming fix is small and true for all outputs. Also listed under Needs review; the reason is in that table. |
| `chatShellEndControl` | Accurate and consistent with the surrounding feature vocabulary. No rule applies, so this would be a taste-only rewrite. |
| `chatStopReplyFor` | The label still names the object, and the stop is requested for it. A wording nit, and a fix would need a separate key. |
| `chroMemoryHybridEnglishOnly` | The model is known to be English-only, so the warning is true and useful. The Korean example matches the maintainer's audience. |
| `cleanUnusedFilesDone` | Wording only; the mandated plural fix is optional here. If applied, the proposal is below, and every locale needs a branch check. |
| `cleanUnusedFilesNoteNode` | Wording only, under MC-5631. The remaining confirm text must not be shortened. Proposal below, if applied. |
| `connectionsKeyLocal` | The text states documented default behavior and is accurate for normal keys. A caveat on a rare, separately warned edge would add a new warning. The overlap with connectionsKeyNoUndo is a taste matter. Also listed under Needs review; the reason is in that table. |
| `emotionDecisionPrivacy` | Accurate, complete and proportionate. No rule applies. Also listed under Needs review; the reason is in that table. |
| `homeTasksName` | Label matches the visible badge; background count is only known when open. Naming replies would need a plural branch in 8 locales (MC-5631) for a small gain. |
| `hypaV3Modal.lorebookTransferSkippedNote` | One key serves two object types, so any noun would be wrong for one; the preceding confirm line supplies the object. Wording nit only. |
| `importFilesNotImported` | The count of listed files is accurate and the total is the files picked. A skipped file is not 'imported', so nothing false is stated. |
| `importTaskImported` | 'Imported 0 items' is true and the summary line explains the duplicates. A zero branch would be new copy across 8 locales for a rare case. |
| `inputNodePassword` | Removing protection is implied by deleting the password file. Adding a consequence would be a new warning, which the rules forbid. |
| `othersUi.editMoveSkipped` | The text states the skip count and both reasons, which is true on both paths. No moved-count toast exists, so adding one would be new behavior. |
| `patternTaskDataPartial` | No live producer, so the unit cannot be named reliably. Leave it. Also listed under Needs review; the reason is in that table. |
| `playground.toolExecuted` | The tool did run and the response is shown verbatim. Mild wording, no false claim. |
| `pluginImportNotReached` | Context makes the unit clear, and the mixed memo and folder units have no single noun. Keep. Also listed under Needs review; the reason is in that table. |
| `popularityLevelDesc` | Real typo, but a grammar nit that does not mislead. The fix is trivial and needs no behavior change. |
| `presetLockKept` | 'Kept' is still true: the locked groups were not overwritten. The plural is a nit. 'Locked:' would drop the outcome. |
| `rtbExportProgressInlays` | Progress text is a short summary, and signatures are a minor subset. Not misleading. |
| `rtbExportProgressUnits` | The number is a cumulative unit count, not a count of the listed things. A running number is still useful progress. Make it neutral by dropping the 'units' implication only if the maintainer approves. |
| `rtbExportVectorsNote` | The term is unexplained and inconsistent with the code, but it is not false. 'Search vectors' is just as technical, so this is a taste-level edit. The maintainer can decide. |
| `rtbRestoreLineOmittedEntries` | Awkward but true and understandable; taste-level rewording only. |
| `rtbRestoreLineSideNotRestored` | Edge case only; the line mainly conveys that the device's data was not touched. Rewording would drop reassurance. Also listed under Needs review; the reason is in that table. |
| `saveLoadoutsHeldNotice` | A quoted list still reads acceptably; the rest of the message is true for one or many. |
| `savePluginsHeldNotice` | Slightly confusing but accurate: the cause hedge is about plugin code altering plugin data. Wording nit. |
| `saveRepairedEntriesNotice` | 'Left out' of the character list is accurate in context and the title says the list was repaired; no false claim. |
| `saveUnitLabel` | Out of scope here; owned by #2003. 'a part of a chat' is an acceptable noun phrase. |
| `savingStoppedStayMessage` | Default is unreachable for live reasons. Neutral text would lose the stay message. Flag the dead default branch to the code owner. Do not change English. |
| `savingStoppedTooLargeBlockMessage` | Style-only complaint. Message is accurate, keeps the limit, proxy caveat, asset distinction, loss consequence and remedy. Critical storage string, not to be shortened without the maintainer. |
| `seasonalGameHint` | Context makes 'the hat' unambiguous; 'hit' is ordinary game wording. Taste only. |
| `settingsPage.webuiAgplNotice` | Awkward but a static compliance notice; intended licence terms are not known from code. A rewrite would risk changing legal meaning. Maintainer decides wording. |
| `settingsShellAdvHeightModeHint` | The select above and the following sentence supply the referent. Wording nit only. Also listed under Needs review; the reason is in that table. |
| `settingsShellDataEncryptSlow` | An insecure connection is the actual cause, so 'connection' is true; naming Web Crypto would be implementation detail. Duration is hedged. |
| `settingsShellDataLeaveOutSkillLibrary` | Accurate for every combination. Keep. Also listed under Needs review; the reason is in that table. |
| `setup.openRouterProvider` | Comparative opinion in same register as hordeProvider, claudeDesc and openAIDesc siblings. It is not a claim about app state, so no named rule applies; rewrite is taste. Also listed under Needs review; the reason is in that table. |
| `settingsShellHkSwapOutcome` | Reads as 'gives X: value' in every caller; value is what the other holder receives. Parameter name is internal. No false statement. |
| `settingsShellPersonaBoundQ` | The name is the persona in use after deletion in both cases, so 'follow the persona in use' is true. Unbound chats use the active persona. |
| `settingsShellPersonaBoundQOrMore` | Same as BoundQ: name is the persona in use after deletion. Count 0 never reaches this line (bound > 0). |
| `settingsShellPersonaImportSummary` | Each readable file yields one persona, so the counts match the later success toast. Missing noun is a wording nit inside a dialog headed with the import title. |
| `slashAskActsOn` | Composition issue in the caller and slashAskTrigger, not in this string. Text itself is accurate; fixing it needs a caller change by sonnet-coder. |
| `slashDescUtilityHelp` | The /? help in the utility surface does list skills, so the description is accurate. The commands-only claim came from the chat '?' path, which is a different surface. Also listed under Needs review; the reason is in that table. |
| `slashNoticeLostInside` | The caller does not pass which item was pending, so the string cannot name it. 'a reroll, continue or message box text' reads as the kinds possible; naming one needs caller data. |
| `store2Boot.convertBody` | Boot screens exist for an unfinished copy, so the sentence is supported. The suggested replacement would remove the remedy pointer. |
| `store2Boot.recoveryPickTitle` | Known-date wording is correct; the doubling occurs only for an unparseable key (bootText.ts:610). Every English-only fix degrades the common case; a caller passing a no-date title is the right fix. Also listed under Needs review; the reason is in that table. |
| `store2Boot.peerKeepBothCopy` | Placement beside the radio group makes the scope clear enough; only 'here' is loose. A 'Keep both:' prefix is a cheap scope fix but taste-level. Optional. |
| `store2Boot.peerKeepBothRestorePoint` | Reads as the Keep both outcome under the radios; every consequence is stated. Optional prefix only. |
| `store2Boot.recoveryFenceNotDurable` | The sentence says the step did not start, which is true; the record's existence is not asserted. Adding that it may exist would be a new caveat. |
| `store2Boot.recoveryRestoreTitle` | The title is true for the offer and the follow-up question names the older backup before anything is used. |
| `store2Boot.recoveryUnknownLists` | Idiom is understandable in context; clearer phrasing is optional wording, not a falsehood. |
| `studioAssetBulkFlagged` | Grammar only, but call site has the count, so MC-5631 asks for a plural branch. Maintainer may decline as minor. |
| `studioAssetBulkNameLists` | Grammar only; MC-5631 plural branch applies since count is known at the call site. |
| `studioAssetBulkRefs` | Reachable singular; MC-5631 plural branch. Consequence sentence kept in both forms. |
| `studioAssetBulkRenamed` | Grammar only; MC-5631 plural branch. |
| `studioAssetBulkWillRename` | Unit is clear from context and the number-agnostic wording is correct for any n. |
| `studioAssetCutDone` | Standard clipboard term, and the remedy sentence clarifies. Singular already handled. |
| `studioAssetFinishDone` | Accurate: 0 moved, and the appended sentence explains why. Singular handled. |
| `studioAssetFinishSkipped` | Reads fine in sequence; both counts and which asset list are kept. Rewriting is taste only. |
| `studioAssetMergeAtLeast` | Not fixable in the AtLeast string; needs a caller or signature change, a sonnet-coder item. Plural wording stays acceptable and the lower-bound meaning is true. |
| `studioAssetMergeChats` | Same shared cause as MergeAtLeast (also MergeCharacters); caller fix, no English-only correction. Also 'at least 0' is possible. |
| `studioAssetMergePartialName` | Real plural grammar slip, but meaning is clear. MC-5631 plural rule applies because the call site has the count; integrator may add a singular branch (also in 7 locales). Not proposed here. |
| `studioAssetSelectedCount` | No English defect; verifier itself says none. |
| `studioDeepItemMissing` | 'Opened <name>' is true in both branches (the thing opened is named). Wording is loose, not false. Also listed under Needs review; the reason is in that table. |
| `studioHistoryNone` | No single string is true for both: the panel needs the select prompt, the lore pane needs 'no chat'. Needs a separate key for the lore pane (coder), e.g. 'No chat is open.'; leave this key as is. Also listed under Needs review; the reason is in that table. |
| `studioLoreDecoArgMissing` | The throw is not scoped to the entry; it aborts the whole lorebook scan. The English is accurate. Also listed under Needs review; the reason is in that table. |
| `studioLoreDecoHelp.disable_ui_prompt` | Both options are named and the usage line shows the argument choice. Wording is acceptable; a nit only. Also listed under Needs review; the reason is in that table. |
| `studioLoreLegacyDiffers` | The statement is true. It is only a term nit, and the engine is the scan that applies the line. |
| `studioLoreOptionUnused` | The note sits right under both disabled switches, so 'This' is readable in context. It is a wording nit, not a false statement. |
| `studioLoreProbabilityKept` | A present-tense general statement about what Clear does is a normal way to describe behavior. It is not false, and it keeps every distinction. |
| `studioLoreTestModulesSkipped` | Modules that would bring entries if turned on are off, so 'off or not loaded' covers them. The 'weren't tested' claim is accurate. |
| `studioMembersStepTalk` | The English is right for the edit case. The default branch overclaims for any other action, so the fix belongs at the call site: a neutral key such as 'Changed member "name"' for default. No English change to this key. |
| `studioMergedPartial` | The effect (rows missing, numbering stops) is stated correctly. 'Applied parts' is loose but not misleading, and the app has no better user-facing term here. |
| `studioModuleListConvertLowLevel` | The English is accurate and complete. The Spanish term consistency issue is a related-keys matter for the integrator: studioScriptsLowLevelOn, studioScriptsLowLevelOff, studioScriptsImportAskTitle, studioScriptsImportAs... |
| `studioRestoreBody` | 'These values' points at the fields listed below, and the keep checkbox is visible beside each. 'Last visit's first edit' is awkward but understandable. Not misleading in context. |
| `studioRestoreChatNote` | The note sits under the character's field list. The next sentence names the first-message exception, so the reading is clear in context. |
| `studioScriptStep.Effects` | 'Effects' is exact for the common effect edits (triggerOps 442/493); only the rare whole-row replace (525) hits the fallback. A neutral string loses that. Fixing needs a new key and call-site change. |
| `studioScriptStep.Duplicate` | Only paste produces this action, so 'Pasted' is accurate; key name is a naming nit, not user-facing. |
| `studioScriptsEffectLua` | 'event' is wrong in V1 rows. Low Level need is not confirmed from code for Lua here, so do not add a condition. Neutral subject fixes the term. |
| `studioScriptsHeaderEffects` | English is accurate and plural-correct. Term inconsistency is a locale-level decision for ko/cn/zh-Hant, not an English fault. |
| `studioScriptsImportAskBody` | Capability statement is the consent text for this decision; accurate and proportionate. |
| `studioScriptsLowLevelOn` | Describes capability, not a specific script; effective. Also listed under Needs review; the reason is in that table. |
| `studioSearchPlaceholder` | A placeholder is a scope hint; skipped cases are surfaced elsewhere. Narrowing wording would add caveats or lose the true common case. Also listed under Needs review; the reason is in that table. |
| `studioStepGreetingAddMany` | Grammar error at n=1; MC-5631 says add a plural branch where the call site has the count. Matches ltPasteAdded wording. |
| `studioSwitchHelp` | Help describes the setting's effect; adding a Mobile GUI condition would add a new caveat. Edge case, not a false statement for the normal path. |
| `studioTgKeyLocked` | Dead path, never rendered. Copy passes skip dead keys (MC-5632); removal belongs to #1048. No rewrite. Also listed under Needs review; the reason is in that table. |
| `taskParamModes.byModelNote` | Real ambiguity but the sentence is true as the note's own statement of the Separate Parameters flag; naming it is a small clarification. Also listed under Needs review; the reason is in that table. |
| `utility.hooks.ruleLimit` | Accurate and unambiguous; the only issue is style. Hard-coding 32 would add a duplicated constant. Also listed under Needs review; the reason is in that table. |
| `utility.scripts.problem.source` | The sentence reads as an instruction to supply source within a limit, and it is true in both branches. Only a style preference remains. Also listed under Needs review; the reason is in that table. |
| `utility.servers.invalidAddress` | The remedy always works for these reasons. Narrow, not false. The userinfo case is not named, but https:// URL entry still fixes it. |
| `utility.servers.needsLan` | Tracer itself says not misleading. Adding a location would be new help text. |
| `utility.servers.needsSecret` | The wording is slightly narrow but the remedy is right for every mapped reason. Not worth a retranslation of seven locales. |
| `utility.servers.publicHttp` | Text matches the code. The remedy names the accepted options. |
| `utility.servers.unreachable` | 'Could not connect' is accurate for the common network failure and acceptable for stdio start or handshake failures; 'use' is vaguer and loses the hint. Taste-level. |
| `utility.servers.serverCap` | Count is exactly the excess over 64, so 'more than 64; N left out' is true. Tracer's own note says correct. |
| `utility.servers.serverChanged` | Most paths are real edits/closes. Only the null-client branch is uncertain; that is a caller choice (could use unreachable), not a wording fix. Rewording would lose the 'changed' distinction. |
| `utility.servers.signIn.notNeeded` | Server answered without credentials; tool listing would still raise needsSignIn if wrong. The notice answers the user's Sign in press; softening adds little. |
| `utility.servers.timedOut` | Production budget is 20 s, so text is true; seams.budgetMs is test-only. Missing tools sentence is a consistency nit, since the notice sits among tool-unavailable notices. |
| `utility.workspaces.collisionPrompt` | Grammar nit, but call site has the count, so MC-5631 requires a proper plural branch. Buttons say 'Replace them'/'Keep the existing files' and stay as shared siblings. |
| `utility.workspaces.importDone` | Grammar nit; call site has both counts, so MC-5631 asks for plural branches. 'Imported 0 files. N kept' is true and informative, so keep that structure. |
| `alerts.translationJsonDownloaded` | The maintainer declined this proposal (2026-12-13) and kept the sentence. Also listed under Needs review; the reason is in that table. |

## Edited pairs (537)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `alerts.translationJsonDownloaded` | ko | Mistranslation: English 'Discord DM or email' became '과' (and); use '이나' (or). |
| `allowPrivateNetworkNativeNotSaved` | ja | Inconsistent term: English and ja help text say local network, this string says プライベートネットワーク. Align to ローカルネットワーク. |
| `allowPrivateNetworkNativeNotSaved` | cn | Inconsistent term: English and cn help/warning say local network (本地网络), this text says 私有网络. Related cn label allowPrivateNetworkNative (outside assignment) also says 私有网络. |
| `allowPrivateNetworkNativeNotSaved` | es | Inconsistent term: English and the es help text say local network (red local), this string says 'red privada'. Align to the English object. |
| `allowPrivateNetworkNativeNotSaved` | vi | Inconsistent term: English and the adjacent help text say 'mạng cục bộ', not 'mạng riêng tư'. |
| `backupAlternativesLeftOut` | de | MC-5631: call site has count, so replace the 'Chat(s)' hack with a proper plural branch. |
| `backupAlternativesLeftOut` | es | MC-5631: call site has the count, so replace the 'chat(s)' hack with a proper plural branch (es chat plural is chats). |
| `backupBranchesLine` | de | MC-5631: counts branchChats and leftOut are available; replace 'Chat(s)' and 'Antwort(en)' with plural branches. MiB left to #2003. |
| `backupBranchesLine` | es | MC-5631: call site has branchChats and leftOut, so replace 'chat(s)' and 'respuesta(s) omitida(s)' with proper plural branches. MiB left to #2003. |
| `backupForkChatDataLeftOut` | de | MC-5631: call site has count, so replace the 'Chat(s)' hack with a proper plural branch. |
| `backupForkChatDataLeftOut` | es | MC-5631: call site has the count, so replace the 'chat(s)' hack with a proper plural branch. |
| `backupOversizeLeftOut` | ko | English now says a left-out entry may keep only a placeholder; ko still claims characters always do. |
| `backupOversizeLeftOut` | ja | English changed: placeholder remark now applies only to a left-out entry that may keep one, not always to characters. |
| `backupOversizeLeftOut` | cn | English changed: placeholder remark now '(a left-out entry may keep only a placeholder)'; cn still says a character keeps one. |
| `backupOversizeLeftOut` | zh-Hant | English changed: placeholder remark now applies to a left-out entry and is hedged ('may keep only'), not to characters. |
| `backupOversizeLeftOut` | de | English changed: placeholder remark now applies only to left-out entries and is hedged (may keep). Rewrite parenthetical accordingly. |
| `backupOversizeLeftOut` | es | English changed: placeholder remark now applies only to a left-out entry that may keep one, not always to a character. |
| `backupOversizeLeftOut` | vi | English changed: placeholder remark now applies to a left-out entry that may keep one, not to characters only. |
| `backupSaveInlays` | ko | Inconsistent term: '채팅 이미지' narrows inlays (also video, audio, signatures); file uses 인레이 for the noun (backupNounInlays). |
| `backupSaveInlays` | ja | Narrows inlays to chat images; English says inlays and sibling backupInlaysLeftOut uses インレイ (video, audio, signatures too). |
| `backupSaveInlays` | cn | Wrong object: 聊天图片 narrows inlays (also video, audio, signatures); cn uses 内嵌文件 for inlays in sibling backup strings. |
| `backupSaveInlays` | zh-Hant | Rule: wrong object term. 聊天圖片 narrows inlays (also video, audio, signatures); use 內嵌檔案 as in backupInlaysLeftOut. |
| `backupSaveInlays` | de | 'Chat-Bilder' narrows inlays (also video, audio, signatures); use the term 'Inlays' as in sibling backupInlaysLeftOut. |
| `backupSaveInlays` | es | Wrong object: 'imágenes de chat' narrows inlays (also video, audio, signatures); es neighbours use the term 'inlays'. |
| `backupSaveInlays` | vi | 'ảnh trong cuộc trò chuyện' narrows inlays, which include video, audio and signatures; sibling keys use 'inlay'. |
| `bootstrap.dataCorruptionDetected` | de | Mismatched quote pair (opening typographic, closing straight) around module name; use straight quotes per MC-5630. |
| `bootstrap.resetLorebookQuestion` | ko | Structure: English has a blank line before the No sentence; ko lacked it. Wording stays; 'Reset' matches English, which is not misleading enough to block. |
| `bootstrap.resetLorebookQuestion` | zh-Hant | Broken markup: **不會** shows literal asterisks because confirm alerts render plain text; English uses caps. Also add missing final 。. |
| `bootstrap.resetLorebookQuestion` | de | Mismatched quote pair around „Nein"; use straight quotes per MC-5630. Meaning kept faithful to English. |
| `charLogCount` | de | Plural: 'Einträge' is wrong for n=1; MC-5631 allows a plural branch where the call site has the count. |
| `charLogCount` | es | Plural rule: n=1 renders '1 elementos'; add singular branch. |
| `charMemoTitle` | cn | Inconsistent punctuation: all other cn label-plus-name titles (charLogTitle, homePersonaChip, studioOpenInNamed) use full-width colon; memo is the only outlier. |
| `charMemoTitle` | zh-Hant | Keep rationale wrong: charLogTitle and every other zh-Hant label-plus-name title use full-width colon; memo is the sole outlier. Same fix as cn. |
| `chatImportLeftOut` | es | Wrong construction: 'es/son con otro personaje' is an English calque. Revision keeps meaning, both count branches and the not-imported consequence. |
| `chatImportMediaNotKept` | ko | New English drops 'in the chat'; multi-chat total must not claim one chat. |
| `chatImportMediaNotKept` | ja | New English drops 'in the chat' (count totals several chats); ja must drop チャット内の to match. |
| `chatImportMediaNotKept` | cn | English changed: drops 'in the chat' scope; cn must say 1 / N pictures or audio clips were not imported. |
| `chatImportMediaNotKept` | zh-Hant | English now drops 'in the chat'; remove 聊天中 so multi-chat totals read true. |
| `chatImportMediaNotKept` | de | New English drops 'in the chat'; German must match, since count can total several chats. |
| `chatImportMediaNotKept` | es | New English drops 'in the chat'; es must match. Plural branches kept. |
| `chatImportMediaNotKept` | vi | English changed: 'in the chat' removed because the count totals several chats; vi must drop 'trong cuộc trò chuyện'. |
| `chatReplyRunning` | ja | Inconsistent term: ja chat shell uses 返信 (chatShellReplyOf, chatShellStillWriting); 応答 here. Adds まだ to keep English 'still'. |
| `chatShellEditNotSaved` | ko | New English drops the closed/archived cause; the app does not know the cause. |
| `chatShellEditNotSaved` | ja | New English states only the outcome; ja must drop the unguaranteed closed/archived cause. |
| `chatShellEditNotSaved` | cn | English changed: no longer names closed/archived as cause; cn must say only that the change wasn't saved. |
| `chatShellEditNotSaved` | zh-Hant | English now says only that the change wasn't saved; drop unguaranteed closed/archived cause. |
| `chatShellEditNotSaved` | de | New English states only the result; remove unguaranteed closed/archived cause. Sie register not needed. |
| `chatShellEditNotSaved` | es | New English states no cause; es still claims closed/archived cause the app does not know. |
| `chatShellEditNotSaved` | vi | English changed to 'The change wasn't saved.'; current vi still names closed or archived as the cause. |
| `chatShellLoreUsed` | vi | Inconsistent term: vi uses 'Lorebook' in 92 places versus 4 for 'sách truyền thuyết'. Sibling chatShellLoreUsedList (not in this shard) should follow. |
| `chatShellSendWaitsForNativeReply` | es | Terms/accuracy: 'el chat escribe' misattributes the action; English says a reply is being written in the chat. |
| `chatShellTogglesResetDone` | ko | New English says 'reset', not 'back to its default'; text toggles reset to empty. |
| `chatShellTogglesResetDone` | ja | New English is '{label} reset'; ja must drop the untrue 'back to default' claim for text toggles. |
| `chatShellTogglesResetDone` | cn | English changed to '${label} reset'; cn must drop the default-value claim. |
| `chatShellTogglesResetDone` | zh-Hant | English now says '{label} reset'; 預設值 overclaims for text toggles that reset to empty. |
| `chatShellTogglesResetDone` | de | New English says only 'reset'; drop 'auf Standard' which overclaims for text toggles. |
| `chatShellTogglesResetDone` | es | New English is '${label} reset'; 'valor predeterminado' overclaims for text toggles. Verb form avoids gender agreement with label. |
| `chatShellTogglesResetDone` | vi | English changed to '${label} reset'; 'về mặc định' overclaims for text toggles, which reset to empty. |
| `cleanUnusedFilesDone` | de | MC-5631 plural hack 'Datei(en)'; call site has both counts, so add singular and plural branches. Meaning and kept-reason preserved. |
| `cleanUnusedFilesDone` | es | MC-5631: call site has the counts, so replace the 'archivo(s)' plural hack with proper plural branches. |
| `cleanUnusedFilesNoteNode` | es | MC-5631: count is known (later>0), replace 'archivo(s)' hack with plural branches; rest unchanged. |
| `cleanUnusedFilesStopped` | ko | New English drops the single stated cause; keeps stopped-early outcome and exact deleted count. |
| `cleanUnusedFilesStopped` | ja | New English says stopped early without naming one cause; keep exact deleted count and retry remedy. |
| `cleanUnusedFilesStopped` | cn | English changed: single cause removed; says clean-up stopped early, deleted count kept, try again later. cn has no plural form. |
| `cleanUnusedFilesStopped` | zh-Hant | English now says only 'stopped early' without one cause; keep deleted count, retry advice. |
| `cleanUnusedFilesStopped` | de | New English drops the single cause and adds singular/plural file wording; German must match, in Sie. |
| `cleanUnusedFilesStopped` | es | New English gives no single cause and fixes the 'file(s)' plural; es must match with proper singular/plural. |
| `cleanUnusedFilesStopped` | vi | English changed: single-cause explanation dropped ('stopped early'); count of deleted files kept, vi has no plural form. |
| `connectionsUsedByPresets` | es | Inconsistent term: es.ts uses 'preset' dominantly, including the 'Modelos y presets' page label; 'ajuste preestablecido' is rare. Plural branches kept. |
| `epRequirementsNotMet` | zh-Hant | Sentence lacks terminal punctuation, unlike the other locales and the English; wording otherwise kept. |
| `generatedByAIDisclaimer` | zh-Hant | Sentence lacks the closing full stop that every neighbouring zh-Hant sentence has; meaning otherwise matches English. |
| `homePersonaChip` | vi | Wrong term: vi uses 'Persona' for the object across settings and chat shell; 'Nhân cách' is inconsistent. Siblings Unnamed, Hint, Go need the same fix. |
| `hypaV3Settings.descriptionLabel` | zh-Hant | Missing closing full stop, unlike sibling hypaV2Desc and hanuraiDesc in the same block. |
| `hypaV3Settings.descriptionLabel` | es | Inconsistent term: 'búsqueda vectorial' vs 'búsqueda de vectores' in adjacent Hanurai/V2 descriptions. |
| `importTaskDuplicatesLeftOut` | es | Plural form: count 1 renders '1 omitidos por estar duplicados'; needs singular branch. |
| `inputNodePassword` | ko | Spacing error: 안나신다면 should be 안 나신다면; all else matches English. |
| `inputNodePassword` | cn | Wrong term: 文档 means documents; files are 文件. Terminology rule. |
| `inputNodePassword` | zh-Hant | Missing closing full stop; second sentence otherwise matches English remedy and path. |
| `inputNodePassword` | de | Mixed term and missing final period: file deletion is 'löschen', not 'entfernen'; English ends with a period. Sie register kept. |
| `inputNodePassword` | es | Broken capitalization: second sentence starts lowercase 'si' after a period. |
| `inputNodePassword` | vi | Broken capitalization: sentence after period starts lowercase 'nếu'; text otherwise unchanged. |
| `iris.proposalLinks` | cn | Past tense 添加了 claims links were already added, but the proposal is pending until Apply; English is present tense. |
| `iris.proposalLinks` | zh-Hant | Past tense '新增了' claims links were added, but the proposal is pending until Apply; English is present-tense description. |
| `loreStatusReadOnly` | ko | English changed: read-only page uses saved embeddings but cannot save new ones; current ko says another page saved them. |
| `loreStatusReadOnly` | ja | English changed: text must now say the page is read-only, uses saved embeddings and cannot save new ones. |
| `loreStatusReadOnly` | cn | English changed: must say page is read-only, uses saved embeddings, cannot save new ones; 只读 matches cn read-only usage. |
| `loreStatusReadOnly` | zh-Hant | English changed: must now say page is read-only, uses saved embeddings, cannot save new ones. |
| `loreStatusReadOnly` | de | English changed: text must say the page is read-only, uses saved embeddings, cannot save new ones. |
| `loreStatusReadOnly` | es | English changed: must state the page is read-only, uses saved embeddings and cannot save new ones. |
| `loreStatusReadOnly` | vi | English changed: now says page is read-only, uses saved embeddings, cannot save new ones; current text is the old meaning. |
| `ltTokensVaries` | cn | Inconsistent term: sibling chips ltTokens and ltTokensEst in cn use "个 Token" in the same slot; approximate sign and interpolations kept. |
| `nativeImportReattachDone` | ko | New English drops the unverified 'data is unchanged' claim; ko must match it exactly. |
| `nativeImportReattachDone` | ja | English changed: drop the unverified 'data is unchanged' sentence; keep interruption and retry remedy. |
| `nativeImportReattachDone` | cn | New English drops the unverified 'data unchanged' claim; text must match it. |
| `nativeImportReattachDone` | zh-Hant | New English drops the unverified 'data unchanged' claim; locale must match. |
| `nativeImportReattachDone` | de | English changed: unverified 'data unchanged' claim removed; Sie register kept. |
| `nativeImportReattachDone` | es | New English drops the unverified 'data unchanged' claim; es must match. |
| `nativeImportReattachDone` | vi | English dropped the unverified 'data is unchanged' claim; vi must match new English. |
| `noWebGPU` | cn | New English hedges to 'may'; also fixes non-standard 显着 to 显著. |
| `noWebGPU` | zh-Hant | New English says 'may'; also fixes the missing terminal full stop. |
| `noWebGPU` | de | English changed 'will' to 'may'; hedge the speed claim, Sie kept. |
| `noWebGPU` | es | New English hedges to 'may be'; also aligns SO/soporta with sibling noWebGpuSlower terms. |
| `noWebGPU` | vi | English changed 'will be' to 'may be' significantly slower; vi states certainty and must hedge. |
| `othersUi.editMoveSkipped` | cn | Half-width comma between Chinese clauses is inconsistent with the locale's full-width punctuation (editTrashConfirm neighbor). Wording unchanged. |
| `othersUi.editMoveSkipped` | zh-Hant | ASCII comma inside Chinese prose; use full-width comma like the rest of the locale. |
| `othersUi.editMoveSkipped` | es | Plural form broken for count 1 ('Se omitieron 1'); English ambiguity about moved picks reported separately. |
| `othersUi.orderCheckReport` | cn | Half-width colons, commas and question mark plus a stray space after 。 clash with the locale's full-width punctuation; wording and logic unchanged. |
| `othersUi.orderCheckReport` | zh-Hant | ASCII colon, comma and question mark in Chinese prose and a stray space after 。; use full-width punctuation. Content unchanged. |
| `parkedReplyBody` | ko | New English adds 'or character' as a cause; ko named only the chat. {name} kept. |
| `parkedReplyBody` | ja | English changed: cause now covers chat or character; keeps {name} and retained-until-discard consequence. |
| `parkedReplyBody` | cn | New English adds 'or character' as a cause; current text names only the chat. |
| `parkedReplyBody` | zh-Hant | New English adds 'or character' as a cause; keeps retained-until-discard consequence and {name}. |
| `parkedReplyBody` | de | English now names chat or character; written in Sie (du converted), Charakter term as in locale. |
| `parkedReplyBody` | es | New English adds 'or character' as a cause; placeholder {name} kept, tú register kept. |
| `parkedReplyBody` | vi | New English adds 'or character' as a cause; vi names only the chat. |
| `patternTaskSkippedTitle` | es | Plural form broken: skipped count 1 renders '1 omitidos'. Singular branch added. |
| `patternTaskToastMoreLabel` | de | Plural form broken: count can be 1 (tested), rendering '1 weitere Aufgaben'. Singular branch added. |
| `patternTaskToastMoreLabel` | es | Plural form broken for count 1 ('Mostrar 1 tareas más'); count is a live hidden-task count that can be 1. |
| `playground.embeddingSharedSettingsNote` | ko | New English names the two shared fields; labels follow ko proxyAPIKey '키/패스워드' and requestModel '요청 모델'. |
| `playground.embeddingSharedSettingsNote` | ja | English changed: names the two shared fields; labels use locale proxyAPIKey and requestModel terms, メモリ設定 kept. |
| `playground.embeddingSharedSettingsNote` | cn | New English names the two shared fields; labels use cn 代理密钥/密码 and 请求模型. |
| `playground.embeddingSharedSettingsNote` | zh-Hant | New English names the two shared fields; labels match proxyAPIKey and playground.requestModel in zh-Hant. |
| `playground.embeddingSharedSettingsNote` | de | English changed to name Key/Password and Request model fields; terms match de labels Schlüssel/Passwort and Anfragemodell. |
| `playground.embeddingSharedSettingsNote` | es | New English names the two fields; labels match es proxyAPIKey and playground.requestModel. |
| `playground.embeddingSharedSettingsNote` | vi | New English names the two shared fields; labels match vi proxyAPIKey 'Khóa/Mật khẩu' and playground.requestModel 'Mô hình yêu cầu'. |
| `pluginImportFoldersNotCreated` | cn | '已丢失' says assets were lost; English 'missing' and the app only know they are absent from the pool. Use 缺失. |
| `pluginImportFoldersNotCreated` | zh-Hant | Overclaim: app only knows assets are missing from the pool; 已遺失 says lost. Sibling pluginImportReasonAssetMissing uses 找不到素材. |
| `pluginImportFoldersNotCreated` | es | Untranslated English 'assets'; es import and Studio strings use 'recursos' for assets. |
| `pluginImportOfferAssetGod` | es | Untranslated English 'assets'; es import and Studio strings use 'recursos'. |
| `popularityLevelDesc` | ko | Ko drops the 3.7 popularity ~ 1 download estimate and the downloads cause present in English (meaning mismatch). |
| `popularityLevelDesc` | zh-Hant | Current text drops the 3.7 popularity ≈ 1 download estimate present in English and lacks a final period. |
| `popularityLevelDesc` | vi | Second sentence starts lowercase 'để'; sentence case fix only, meaning unchanged. |
| `presetLockHelp` | zh-Hant | Bare 預設 reads as 'default'; neighbouring preset strings use 預設集. Also ASCII comma replaced by full-width, as in sibling strings. |
| `presetLockNoteActive` | zh-Hant | Bare 預設 ambiguous with 'default'; use 預設集 as elsewhere, and full-width punctuation. |
| `presetLockNoteInactive` | zh-Hant | Bare 預設 ambiguous with 'default'; use 預設集 as elsewhere, and full-width punctuation. |
| `realmDesc` | ko | Ko omits 'upstream RisuAI' and content sharing, which sibling risuMDesc/risupresetDesc state; mismatches English meaning. |
| `realmDesc` | de | English says 'your characters' (plural); German has singular 'Ihren Charakter', dropping the plural meaning. |
| `realmDesc` | es | Plural mismatch: English 'your characters', es singular; align count with English, same fix as de. |
| `risupresetDesc` | ko | Ko says the format is for sharing formats; English says designed for upstream RisuAI presets (meaning mismatch). |
| `risupresetDesc` | cn | Wrong term: 默认设置 means defaults, but cn uses 预设 for presets everywhere. |
| `rtbExportAssetsLeftOut` | ko | New English says 'could not be included', not 'could not be read'; ko still says 읽을 수 없어. Rest unchanged. |
| `rtbExportAssetsLeftOut` | ja | English changed to 'could not be included'; ja said 'could not be read', overclaiming the cause. Rewritten to match, interpolations kept. |
| `rtbExportAssetsLeftOut` | cn | New English says 'could not be included', not 'could not be read'; the cn cause wording must follow it. |
| `rtbExportAssetsLeftOut` | zh-Hant | English changed from 'could not be read' to 'could not be included'; locale must follow the new cause wording. |
| `rtbExportAssetsLeftOut` | de | English changed: 'could not be read' becomes 'could not be included'; de must say 'aufgenommen' instead of 'gelesen'. |
| `rtbExportAssetsLeftOut` | es | English changed from 'could not be read' to 'could not be included'; only the verb pair leer to incluir changes. |
| `rtbExportAssetsLeftOut` | vi | English changed from 'could not be read' to 'could not be included'; vi still says cannot be read, so the cause is overclaimed. |
| `rtbExportUnsavedExcluded` | es | savedAt is toLocaleString (date and time); 'a las' fits only a clock time, so it states a wrong time reference. |
| `rtbExportVectorsNote` | ko | Register: 예요 clashes with the 합니다 style of the same confirm dialog (rtbExportConfirm, settingsShellDataScopeFullRtbHint). |
| `rtbRestoreLineOmittedEntries` | vi | Current 'mà bản sao lưu đã được tạo mà không có' is garbled and hard to parse; same meaning, clearer. |
| `rtbRestoreLineOmittedUnits` | ko | New English drops the task-preset/chat-alternative parenthetical; ko must match, count only. |
| `rtbRestoreLineOmittedUnits` | ja | English dropped the parenthetical (omitted units also include conversations); ja still lists task presets or chat alternatives, so it must match the new English. |
| `rtbRestoreLineOmittedUnits` | cn | New English drops the task preset/chat alternative parenthetical, which miscategorized omitted units; cn must match. |
| `rtbRestoreLineOmittedUnits` | zh-Hant | English dropped the parenthetical (task presets or chat alternatives); locale must drop it too. |
| `rtbRestoreLineOmittedUnits` | de | English changed: parenthetical about task presets or chat alternatives removed; de must drop it and keep singular/plural forms. |
| `rtbRestoreLineOmittedUnits` | es | English dropped the parenthetical (task presets or chat alternatives); omitted units also include conversations. Singular/plural agreement kept. |
| `rtbRestoreLineOmittedUnits` | vi | English dropped the parenthetical (task presets or chat alternatives); vi must drop it too, since omitted units include conversations. |
| `rtbRestorePasswordUnusable` | ko | Wrong term: 깨진 문자 means garbled characters; English says invalid characters. |
| `rtbRestoreSettingsNotSaved` | ko | English changed: drops the unverified 'saved later' retry promise; text now matches new English. |
| `rtbRestoreSettingsNotSaved` | ja | englishChanged: new English drops the 'saved later' promise; text rewritten to match, keeping the restore-again remedy. |
| `rtbRestoreSettingsNotSaved` | cn | English changed: removes the unverified 'saved later' promise; unsaved result stated plainly. |
| `rtbRestoreSettingsNotSaved` | zh-Hant | English changed: drop the unverified 'saved later' promise and 'yet'; matches new English. |
| `rtbRestoreSettingsNotSaved` | de | English changed: drops 'saved later' retry promise; also du 'Stelle' converted to Sie. |
| `rtbRestoreSettingsNotSaved` | es | English changed: drop the 'saved later' retry promise; keeps unsaved settings, unapplied UI preferences and remedy. |
| `rtbRestoreSettingsNotSaved` | vi | English changed: drops the unverified 'saved later' retry promise; text now matches new English. |
| `savePresetsHeldNotice` | zh-Hant | Wrong/inconsistent term: preset is 預設集 everywhere else in zh-Hant (and in saveUnitLabel); bare 預設 reads as 'default'. |
| `saveStorageFull` | ko | English changed: no 'browser', no 'try again', adds automatic retry; mirrors ko saveDeviceStorageFull wording. |
| `saveStorageFull` | ja | englishChanged: drops 'browser' and 'try again', adds automatic retry; wording follows saveDeviceStorageFull in ja. |
| `saveStorageFull` | cn | English changed: drops 'browser' and 'try again', adds automatic retry; matches saveDeviceStorageFull wording and 您. |
| `saveStorageFull` | zh-Hant | English changed: drop 'browser' and 'try again', add automatic retry; wording follows sibling saveDeviceStorageFull. |
| `saveStorageFull` | de | English changed: no 'browser', no 'try again', adds automatic retry and 'yet'. |
| `saveStorageFull` | es | English changed: no 'browser', no 'try again'; says edits not saved yet and app keeps retrying (matches saveDeviceStorageFull wording). |
| `saveStorageFull` | vi | English changed: drops 'browser' and 'try again', adds automatic retry; mirrors vi saveDeviceStorageFull wording. |
| `saveTaskPresetsHeldNotice` | ko | English changed to 'task preset'; ko uses 작업 프리셋 for task presets elsewhere; signature and ${name} kept. |
| `saveTaskPresetsHeldNotice` | ja | englishChanged: 'task preset' now explicit; ja uses タスクプリセット elsewhere. Interpolation and signature kept. |
| `saveTaskPresetsHeldNotice` | cn | English changed to 'task preset'; cn uses 任务预设 for task presets elsewhere. |
| `saveTaskPresetsHeldNotice` | zh-Hant | English changed to 'task preset'; zh-Hant uses 任務預設集 elsewhere (settingsShellDataKindTaskPresets). |
| `saveTaskPresetsHeldNotice` | de | Gate 2: the task preset editor, picker and buttons of the German UI say Aufgaben-Voreinstellung (24 occurrences) and Aufgaben-Preset occurs 5 times, so the notice names the object as the screen where... |
| `saveTaskPresetsHeldNotice` | es | English changed to 'task preset'; es already uses 'preset de tarea' elsewhere. Interpolation and signature kept. |
| `saveTaskPresetsHeldNotice` | vi | Gate 2: the Vietnamese task preset editor, picker and buttons say "cài đặt trước tác vụ" (11 occurrences) and "preset tác vụ" occurs twice, so the notice uses the screen label. |
| `settingsPage.imageInputNotSupported` | ko | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check; drops the 'if out of date' condition. |
| `settingsPage.imageInputNotSupported` | ja | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, no 'if out of date' condition. |
| `settingsPage.imageInputNotSupported` | cn | Gate 2 follow-up of the maintainer-approved English: New English drops the 'out of date' condition: refresh to check. |
| `settingsPage.imageInputNotSupported` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check, no 'if outdated' condition. |
| `settingsPage.imageInputNotSupported` | de | Gate 2 follow-up of the maintainer-approved English: New English ends 'to check'; drop the conditional clause, match refresh button wording. |
| `settingsPage.imageInputNotSupported` | es | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check; drop the 'if outdated' condition. |
| `settingsPage.imageInputNotSupported` | vi | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, not conditional on staleness. |
| `settingsPage.loraNotSupported` | ko | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check; matches button label '모델 새로고침'. |
| `settingsPage.loraNotSupported` | ja | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, no 'if out of date' condition. |
| `settingsPage.loraNotSupported` | cn | Gate 2 follow-up of the maintainer-approved English: New English drops the 'out of date' condition: refresh to check. |
| `settingsPage.loraNotSupported` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check, no 'if outdated' condition. |
| `settingsPage.loraNotSupported` | de | Gate 2 follow-up of the maintainer-approved English: New English ends 'to check'; old conditional 'falls sie nicht aktuell ist' no longer matches. Button label is 'Modelle aktualisieren'. |
| `settingsPage.loraNotSupported` | es | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check; drop the 'if outdated' condition. |
| `settingsPage.loraNotSupported` | vi | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, not conditional on staleness. |
| `settingsShellDataLeaveOutTaskParameters` | ko | English changed: now names the per-task parameters of N presets as the omitted item, not the presets themselves. |
| `settingsShellDataLeaveOutTaskParameters` | ja | English now says per-task parameters of N presets; current ja reads as the presets themselves being left out. Rewritten to match new English. |
| `settingsShellDataLeaveOutTaskParameters` | cn | English changed: now names the per-task parameters of N presets, not the presets; current text reads as presets being left out. |
| `settingsShellDataLeaveOutTaskParameters` | zh-Hant | New English names the per-task parameters as what is left out; current text reads as presets omitted. Term 各任務參數 matches settingsShellDataKindTaskParameters. |
| `settingsShellDataLeaveOutTaskParameters` | de | English changed: now names the per-task parameters of presets as the left-out item, not the presets; no du/Sie pronoun involved. |
| `settingsShellDataLeaveOutTaskParameters` | es | English changed: now names the per-task parameters as the omitted data, not the presets. Keeps 'preset' term and plural logic. |
| `settingsShellDataLeaveOutTaskParameters` | vi | English changed: item now names the per-task parameters of N presets, not the presets. Vietnamese must follow that order. |
| `settingsShellDataLeaveOutWorkspacesConfigured` | ko | Register: 있어요 sits inside a 합니다 leave-out sheet/confirm (Title, Stays, Alternatives); align to 있습니다. |
| `settingsShellDataScopePartialHint` | cn | Wrong term: cn uses 人设 for persona everywhere; 角色（Persona） reads as character and leaves English in. |
| `settingsShellDataScopePartialHint` | zh-Hant | Wrong term: persona is 人設 everywhere else in this locale; 角色（Persona） reads as character and leaves English mixed in. |
| `settingsShellHkSwapOutcome` | ko | Ko adds '키' absent in English; second argument can be a preset slot or None in the slot swap, so '키:' is wrong there. |
| `settingsShellInputIrisHint` | cn | Pronoun: the Input settings flow uses 你 (e.g. 你已向上滚动); only this hint uses 您. |
| `settingsShellInputIrisHint` | zh-Hant | Register: neighbouring Input settings hints use 你; this one uses 您. Meaning and data-sent disclosure unchanged. |
| `settingsShellInputIrisHint` | vi | Inconsistent term: the Auxiliary Model label is 'Mô hình phụ trợ', not 'mô hình phụ' (same text in the irisPrivacy entry already uses it). |
| `settingsShellModesDescHybrid` | es | Meaning: 'habla con la persona' reads as speaking to a person; English says speaks in a persona. 'habla como' fixes it. |
| `settingsShellPersonaBoundNone` | ko | English changed to 'No linked chats found'; ko must say not found rather than none exist (rule: matches English meaning). |
| `settingsShellPersonaBoundNone` | ja | English changed to 'No linked chats found'; locale must say none were found, not that none exist. |
| `settingsShellPersonaBoundNone` | cn | New English adds 'found': claim limited to what the listing found (cold-stub characters skipped). |
| `settingsShellPersonaBoundNone` | zh-Hant | English now says 'found'; locale must match so it claims only what the listing found. |
| `settingsShellPersonaBoundNone` | de | English changed to 'No linked chats found'; locale must say the new English. |
| `settingsShellPersonaBoundNone` | es | New English adds 'found'; es must say the listing found none, not that none exist. |
| `settingsShellPersonaBoundNone` | vi | English changed to 'No linked chats found'; text must say found/not found, not assert none exist. |
| `settingsShellPersonaBoundNoneActive` | ko | English changed to 'No linked chats found'; ko updated to match, suffix unchanged. |
| `settingsShellPersonaBoundNoneActive` | ja | English changed to 'No linked chats found'; ja text updated to match, remainder unchanged. |
| `settingsShellPersonaBoundNoneActive` | cn | New English adds 'found'; also wrong term 身份 for persona, cn uses 人设 elsewhere. The siblings settingsShellPersonaChatsActive and settingsShellPersonaChatsActiveOrMore are changed to 人设 in this PR as ... |
| `settingsShellPersonaBoundNoneActive` | zh-Hant | English now says 'found'; 人設 is the persona term here. The siblings settingsShellPersonaChatsActive and settingsShellPersonaChatsActiveOrMore are changed from 身分 to 人設 in this PR as well. |
| `settingsShellPersonaBoundNoneActive` | de | English changed to 'No linked chats found · ...'; locale must say the new English. |
| `settingsShellPersonaBoundNoneActive` | es | New English adds 'found'; es must match. Rest of the text already matches. |
| `settingsShellPersonaBoundNoneActive` | vi | English changed to 'No linked chats found'; rest of line already matches, persona term consistent in vi. |
| `settingsShellPersonaChatsActive` | cn | Wrong term: 身份 for persona; cn uses 人设 (homePersonaChipHint). |
| `settingsShellPersonaChatsActive` | zh-Hant | Wrong term: persona is 人設 across this screen, not 身分. |
| `settingsShellPersonaChatsActive` | es | Plural form: exact count can be 1 (orMore false), giving '1 vinculados'. Singular 'vinculado' for 1. |
| `settingsShellPersonaChatsActiveOrMore` | cn | Wrong term: 身份 for persona; cn uses 人设. |
| `settingsShellPersonaChatsActiveOrMore` | zh-Hant | Wrong term: persona is 人設 across this screen, not 身分. |
| `setup.chooseChatTypeOption1Desc` | zh-Hant | Adds 'internally' (在內部) that English option 1 lacks, blurring the difference from option 2; meaning mismatch. Trailing-period style of neighbours kept. |
| `setup.hordeProvider` | ko | Meaning mismatch: ko says 'model', adds unsupported 'no special setup', and drops long response time; other ko strings use 제공자. |
| `slashCommandHelp` | de | Inconsistent term: 'Auslöser' appears only here, while the rest of de.ts uses 'Trigger' (64 uses). Use 'Trigger ausführen'. |
| `slashCustomErrNameFormat` | ko | '문자로 시작' is vague (a digit or symbol is also 문자); rule is lowercase a-z first (NAME_PATTERN), as English 'a letter'. |
| `staticBuildUnsupported` | ko | Register: 해요체 where neighbouring boot strings (saveSeedFailed etc.) use 합니다/하세요. |
| `store2Boot.flaggedTaskPresetLine` | cn | Inconsistent term: profile is 用户资料 across store2Boot, not 配置文件; 已排除 also asserts exclusion before anything is opened. |
| `store2Boot.flaggedTaskPresetLine` | zh-Hant | Inconsistent term: zh-Hant store2Boot renders profile as 使用者資料, not 設定檔. 已 also asserts exclusion before anything is opened; 會 matches English. |
| `store2Boot.flaggedTaskPresetLine` | vi | 'bị bỏ qua khỏi' is ungrammatical; 'bị loại khỏi' states the same outcome. Term 'cài đặt trước tác vụ' already consistent. |
| `store2Boot.flaggedWorkspaceFileLine` | ko | New English drops the unverified restore/file-kept claims; Korean must match the shortened English. |
| `store2Boot.flaggedWorkspaceFileLine` | ja | New English drops the unverified restore and file-kept claims; ja must match: path and state only. |
| `store2Boot.flaggedWorkspaceFileLine` | cn | New English drops the unverified restore and file-kept claims; cn must say only path and state. |
| `store2Boot.flaggedWorkspaceFileLine` | zh-Hant | English changed to path and state only; drop the unverified restore and file-kept clauses. Keeps full-width colon style. |
| `store2Boot.flaggedWorkspaceFileLine` | de | English changed: line now states only path and state; unverified restore/kept-file claims removed. |
| `store2Boot.flaggedWorkspaceFileLine` | es | Locale must follow the new English; restore and file-kept claims are unverified at bootText.ts:275. Bare typed arrow function, no key prefix. |
| `store2Boot.flaggedWorkspaceFileLine` | vi | English changed to path and state only; current vi still adds the unverified restore and kept-file claims. |
| `store2Boot.noticeSeeded` | ko | English changed: 'this browser's storage' becomes 'this storage'; dropped 브라우저의, rest unchanged. |
| `store2Boot.noticeSeeded` | ja | English changed: 'this browser's storage' became 'this storage'; ja must match new English. |
| `store2Boot.noticeSeeded` | cn | English changed: drops 'browser's'; cn now says 'this storage', rest unchanged. |
| `store2Boot.noticeSeeded` | zh-Hant | English changed: 'this browser's storage' became 'this storage'; text now matches new English, 您 register kept. |
| `store2Boot.noticeSeeded` | de | English changed: 'this browser's storage' became 'this storage'; German now says 'diesem Speicher', Sie register kept. |
| `store2Boot.noticeSeeded` | es | English changed: drops 'browser's'; es now says 'este almacenamiento' to match the new English. |
| `store2Boot.noticeSeeded` | vi | English changed: 'this browser's storage' became 'this storage'; vi must drop 'của trình duyệt'. |
| `store2Boot.peerAutoExportNotFinished` | ko | English changed: final instruction sentence about the export button removed. |
| `store2Boot.peerAutoExportNotFinished` | ja | English changed: final sentence naming the export button removed; ja must drop it too. |
| `store2Boot.peerAutoExportNotFinished` | cn | English changed: final sentence naming the export button removed. |
| `store2Boot.peerAutoExportNotFinished` | zh-Hant | English changed: the trailing 'Export this tab first' instruction was removed; locale must drop it too. |
| `store2Boot.peerAutoExportNotFinished` | de | English changed: final sentence naming the Export button removed; German must drop the matching sentence. |
| `store2Boot.peerAutoExportNotFinished` | es | English changed: final sentence naming the possibly hidden export button removed; es must match. |
| `store2Boot.peerAutoExportNotFinished` | vi | English changed: final sentence naming the Export button removed; vi must match. |
| `store2Boot.peerRestoreFromBin` | cn | Pronoun 你 inconsistent with 您 used in the same dialog (peerReplacedTitle and the rest of store2Boot); change to 您. |
| `store2Boot.peerRestoreFromBin` | zh-Hant | Pronoun 你 inconsistent: same peer dialog flow (peerReplacedTitle, peerCleanCommit) uses 您; change to 您. |
| `store2Boot.peerSaveMine` | ko | English changed: peer may be another tab or device; added 또는 기기. |
| `store2Boot.peerSaveMine` | ja | English changed: peer can be another tab or device; ja must say both. |
| `store2Boot.peerSaveMine` | cn | English changed: peer can be another tab or device; cn must say so. |
| `store2Boot.peerSaveMine` | zh-Hant | English changed: peer can be another tab or device; locale now says so. |
| `store2Boot.peerSaveMine` | de | English changed to 'other tab or device'; German adds 'oder Geräts', consistent with peerFfRevert wording. |
| `store2Boot.peerSaveMine` | es | Gate 2: "la otra pestaña o dispositivo" shares a feminine determiner with a masculine noun; the sibling peerFfRevert spells out both nouns. |
| `store2Boot.peerSaveMine` | vi | English changed: peer is now 'other tab or device'; vi must say so. |
| `store2ImportNotFlushed` | de | Duplicate assignment entry; same term fix Festplatte to Datenträger for consistency with sibling strings. |
| `studioAssetBulkClash` | zh-Hant | Inconsistent term: 資產 here, but same list's FilterEmpty, DeletedMany and cn use 資源 (89 uses); clipboard-only 素材 would be a third variant. |
| `studioAssetBulkFlagged` | de | Agreement broken for n=1 ('1 davon sind'); count known at call site (MC-5631). |
| `studioAssetBulkFlagged` | es | Broken plural: n can be 1 ("1 de ellos están"). |
| `studioAssetBulkNameLists` | ko | English 'N more' marks these as additional and outside the Refs count; Korean drops that distinction. |
| `studioAssetBulkNameLists` | de | Agreement broken for n=1 ('1 weitere führen'); count known at call site (MC-5631). |
| `studioAssetBulkNameLists` | es | Broken plural: n can be 1 ("1 más enumeran"). |
| `studioAssetBulkRefs` | de | Broken plural: n=1 reads '1 Felder erwähnen'. Singular branch keeps plural 'die alten Namen' as English does (one field may mention several). |
| `studioAssetBulkRefs` | es | Broken plural: n can be 1 ("1 campos mencionan"). |
| `studioAssetBulkRenameTitle` | es | Broken plural: n can be 1 ("1 seleccionados"). |
| `studioAssetBulkRenamed` | zh-Hant | Inconsistent term: 資產 versus 資源 in sibling toast DeletedMany, FilterEmpty and cn BulkRenamed; use dominant 資源. |
| `studioAssetBulkRenamed` | de | Plural broken for n=1 ('1 Assets'); count known at call site (MC-5631). |
| `studioAssetBulkRenamed` | es | Broken plural: n can be 1 ("1 recursos renombrados"). |
| `studioAssetBulkWillRename` | de | Plural form broken for n=1 ('1 werden'); call site has the count (MC-5631). |
| `studioAssetBulkWillRename` | es | Broken plural: n can be 1 ("Se renombrarán 1"). |
| `studioAssetCutDone` | es | Plural agreement: "Pégalos" is wrong when n is 1; neutral "Pega" fits both. |
| `studioAssetMergeFolder` | ja | Inconsistent term: every studioAsset folder string in ja uses フォルダー, and f can be フォルダーなし on the same line. |
| `studioAssetMergePartialName` | de | Plural form broken: n=1 renders '1 weitere Dateien'; call site has the count (MC-5631). |
| `studioAssetMergePartialName` | es | Plural defect: n can be 1, giving '1 archivos más' (MC-5631, call site has the count). |
| `studioAssetPasted` | es | Plural/agreement defect: skipped branch yields '1 pegados' and '1 omitidos' (MC-5631). |
| `studioAssetPlaceAltFirstMessage` | ko | Inconsistent term: ko uses 추가 첫 메시지 (altGreet, studioGreetingsEmpty, RevertPairSkipped), not 대체. |
| `studioAssetPlaceAltFirstMessage` | cn | Inconsistent term: 备用初始消息 versus 备选初始消息 in altGreet, studioGreetingsEmpty and studioRefusalPairSplit. |
| `studioAssetPlaceAltFirstMessage` | zh-Hant | Inconsistent term: 備用 here, but 替代開局訊息 is used for alternative first message in altGreet and history keys. |
| `studioAssetSelectedCount` | es | Plural defect: n=1 reads '1 seleccionados' (MC-5631, count is available). |
| `studioAssetStillUsed` | ko | m counts names, not places; '곳' claims places the call site does not guarantee. |
| `studioAssetStillUsed` | cn | Wrong count unit: m counts names, but 处 means places or occurrences. Register revise adopted, since a bare 个 lacks a noun. |
| `studioAssetStillUsed` | zh-Hant | Wrong count unit: m counts names (used.length), but 處 means places or occurrences. Same defect as cn. |
| `studioAssetStillUsed` | es | Plural defect: m=1 reads '1 aún se usan'; m counts names (MC-5631). |
| `studioAssetSurvivorFolder` | es | 'copia de ${f}' reads as a copy of f; English means the copy located in folder f. Meaning accuracy. |
| `studioBannerOtherTab` | ko | English changed: history-only scope ('New history stays in memory only'); current Korean says edits made here are kept in memory. |
| `studioBannerOtherTab` | ja | English changed: history-only scope, 'New history stays in memory only.' Current ja still says changes made here are kept in memory. |
| `studioBannerOtherTab` | cn | English changed to 'New history stays in memory only'; cn must say history, not changes, is memory-only. |
| `studioBannerOtherTab` | zh-Hant | English changed: history only is memory-only; locale must say new history stays in memory only. |
| `studioBannerOtherTab` | de | English changed to 'New history stays in memory only.'; de rewritten to match, scoping memory-only to history. |
| `studioBannerOtherTab` | es | English changed: now says only new history stays in memory; es must match. |
| `studioBannerOtherTab` | vi | English changed: now says new history stays in memory only; current vi still says 'changes made here'. |
| `studioGroupMembersMismatch` | ko | '순번 옵션' does not match the control label 순서대로 말하기 (orderByOrder); wrong term for UI object. |
| `studioGroupMembersMismatch` | cn | Broken punctuation: ASCII comma in a Chinese sentence. Control name aligned to the cn orderByOrder label 按顺序对话. |
| `studioGroupMembersMismatch` | zh-Hant | Punctuation: ASCII comma between Chinese clauses; other zh-Hant strings use full-width comma. |
| `studioHistoryDeviceNote` | ko | English changed: dropped 'in this browser'; Korean still says it is kept in this browser. |
| `studioHistoryDeviceNote` | ja | English changed: 'in this browser' removed. ja must drop このブラウザ and say the history is kept on this device. |
| `studioHistoryDeviceNote` | cn | English changed to 'kept on this device'; drop the browser claim in cn. |
| `studioHistoryDeviceNote` | zh-Hant | English changed: 'in this browser' removed; locale must say history is kept on this device. |
| `studioHistoryDeviceNote` | de | English changed to 'kept on this device' (drops browser); de rewritten to match. |
| `studioHistoryDeviceNote` | es | English changed: 'in this browser' removed; es must match. |
| `studioHistoryDeviceNote` | vi | English changed: dropped 'in this browser'; vi must drop 'trong trình duyệt này'. |
| `studioLoreAlwaysActiveToggle` | ko | Accessible name should match the visible button label language.alwaysActive, which is '언제나 활성화' in ko. |
| `studioLoreDecoBadArg` | cn | Ambiguous parse: '值应用无法读取' reads as 'value application'. Reorder so 应用 is clearly the app. |
| `studioLoreDecoHelp.recursive` | es | Meaning rule: 'se busca para las claves' is ungrammatical; the text is scanned for keys. |
| `studioLoreDecoHelp.unrecursive` | es | Pairs with recursive: 'no se busca para' is ungrammatical; keep the two consistent. |
| `studioLoreImportRenamed` | ko | English changed: imported items got new IDs because theirs were in use. Current Korean says 'changed' without saying what. |
| `studioLoreImportRenamed` | ja | English changed: text must say imported items got new IDs because theirs were in use. Interpolations and signature kept. |
| `studioLoreImportRenamed` | cn | English changed: imported items got new IDs because theirs were in use; old cn text did not say what changed. |
| `studioLoreImportRenamed` | zh-Hant | English changed: locale must say imported items got new IDs because theirs were in use; old text said only 'changed'. |
| `studioLoreImportRenamed` | de | English changed: imported items got new IDs because theirs were in use; current text only says 'changed'. Sie register not needed. |
| `studioLoreImportRenamed` | es | English changed: text must say imported items got new IDs because theirs were in use. |
| `studioLoreImportRenamed` | vi | English changed: imported items got new IDs because theirs were already in use; current vi says only 'changed'. |
| `studioLoreImportSkipped` | ko | Gate 2 follow-up of the maintainer-approved English: New English 'added' replaces 'imported' since the key also follows paste. |
| `studioLoreImportSkipped` | ja | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows a paste; 'インポート' is wrong there. |
| `studioLoreImportSkipped` | cn | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows paste, not only import. |
| `studioLoreImportSkipped` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows a paste; 匯入 is wrong there. |
| `studioLoreImportSkipped` | de | Gate 2 follow-up of the maintainer-approved English: New English says 'added' (shared by import and paste); 'importiert' wrong for paste. Signature gets typed parameter. |
| `studioLoreImportSkipped` | es | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the sub-line also follows a paste; 'importar' is wrong there. |
| `studioLoreImportSkipped` | vi | Gate 2 follow-up of the maintainer-approved English: New English 'added' covers import and paste toasts; 'nhập' means import. Use 'thêm'; signature and interpolation kept; function only. |
| `studioLoreMoreOptions` | es | Plural form: n=1 renders '1 establecidas'; add a singular branch. |
| `studioLoreOptionUnused` | ko | Term inconsistent with the switch label language.alwaysActive ('언제나 활성화') shown directly above in the form; match the label. |
| `studioLoreOptionUnused` | vi | Note follows regex and case switches (StudioLoreForm.svelte:417), so plural options; switch label language.alwaysActive is 'Luôn luôn hoạt động' (vi.ts:2163). Verifier revision adopted. |
| `studioMembersRestoreLine` | zh-Hant | Half-width colon inconsistent with sibling restore lines (腳本：, Lorebook：, 正規表達式：) which use full-width. |
| `studioMembersStepTalk` | es | Wrong term: es labels talkativeness 'Hablatividad' (talkness, groupTalkLevel); 'locuacidad' is inconsistent. |
| `studioModuleListConvertLowLevel` | ko | Wrong/inconsistent term: UI label and same flow's ask title are 저수준 접근; remove mixed-in English. Consequence and question kept. |
| `studioModuleListConvertLowLevel` | ja | Inconsistent term: the control label is 低レベルアクセス, but this string leaves 'Low Level Access' in English. |
| `studioModuleListConvertLowLevel` | cn | Wrong/inconsistent term: UI label and same flow's ask title are 低层级访问; remove mixed-in English. Full consequence and question kept. |
| `studioModuleListConvertLowLevel` | zh-Hant | Untranslated 'Low Level Access' mixed in; the locale's label and sibling dialogs use 低階存取 (lowLevelAccess, studioModAdvLowLevelAskTitle). |
| `studioModuleListConvertLowLevel` | de | Wrong/inconsistent term: de label is Low-Level-Zugriff, not English. Du register stays unchanged: block-wide du (needs maintainer register decision), not converted here. |
| `studioModuleListConvertLowLevel` | es | Untranslated 'Low Level Access' inconsistent with es label 'Acceso de Bajo Nivel' used in neighbouring Studio strings; consequences kept. |
| `studioModuleListConvertLowLevel` | vi | Inconsistent term: UI label and sibling strings use 'Truy cập cấp thấp', this one leaves English 'Low Level Access'. |
| `studioModuleOwnIdHelp` | ja | Inconsistent term: field label and namespace help use ネームスペース, not 名前空間; same fix as other locales. |
| `studioModuleOwnIdHelp` | zh-Hant | Uses 命名空間 while the field label and module namespace strings use Namespace; align the term. |
| `studioModuleOwnIdHelp` | es | Inconsistent term: 'espacio de nombres' here while the field label and siblings use 'namespace'. |
| `studioModuleOwnIdHelp` | vi | Inconsistent term: 'không gian tên' here, but namespace label and neighbouring strings use 'namespace'. |
| `studioPickResult` | de | Plural/grammar: m=1 gives ungrammatical '1 konnten'; a single retry failure occurs. Verb now agrees with m; meaning kept. |
| `studioPickResult` | es | Plural form: with m>0 'Se añadieron ${n}' is wrong for n=1 and the count of m ('1 no se pudieron') too; use label form. |
| `studioPortraitAddNote` | ko | English changed; the clause about the previous main photo is dropped. Keeps the existing 요 register. |
| `studioPortraitAddNote` | ja | English changed: drop the previous-main clause; new text matches new English, keeps polite ます register. |
| `studioPortraitAddNote` | cn | English changed; drop the clause about the previous main photo to match the new English. |
| `studioPortraitAddNote` | zh-Hant | English changed; the text must drop the previous-main clause to match the new English. |
| `studioPortraitAddNote` | de | English changed: previous-main clause removed; locale must say only that the new photo becomes the main one. No pronoun, so register neutral. |
| `studioPortraitAddNote` | es | English changed: drop the clause about the previous main photo, which cannot apply when no main photo exists. |
| `studioPortraitAddNote` | vi | English changed: new text drops the previous-main clause; vi must match the new English. |
| `studioPresetOobaForeign` | zh-Hant | Object term 預設 shortened; the locale uses 預設集 everywhere (studioOwnerPresets, 預設集 labels). |
| `studioPresetOobaForeign` | de | Inconsistent term: same screen and the label use Voreinstellung (dominant in studio keys), this string says Preset. |
| `studioPresetOobaForeign` | vi | Inconsistent term for the preset object: label and sibling studioPresetNotSet use 'cài đặt trước', this uses 'Preset'. |
| `studioPresetOobaInherited` | zh-Hant | Object term 預設 shortened; locale uses 預設集 consistently. |
| `studioPresetOobaInherited` | de | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. |
| `studioPresetOobaInherited` | vi | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. |
| `studioPresetOobaLeafNotSet` | zh-Hant | Object term 預設 shortened; locale uses 預設集 consistently. |
| `studioPresetOobaLeafNotSet` | de | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. |
| `studioPresetOobaLeafNotSet` | vi | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. |
| `studioPresetOobaUnsaved` | zh-Hant | Object term 預設 shortened; locale uses 預設集 consistently. |
| `studioPresetOobaUnsaved` | de | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. |
| `studioPresetOobaUnsaved` | vi | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. |
| `studioRegexInvalid` | ja | Inconsistent punctuation: halfwidth colon after Japanese, while neighbouring studio ja strings use fullwidth. Interpolation unchanged. |
| `studioRegexListNotEditable` | ko | Wrong term for UI object: the adjacent button studioOpenClassic reads 기존 편집기에서 열기, and 기존 편집기 is the dominant ko term for it. |
| `studioRegexListNotEditable` | ja | Wrong term for UI object: adjacent button studioOpenClassic reads 従来のエディタで開く; adopting the overclaim verifier's revise names the visible control. |
| `studioRegexPresetNotInChat` | de | Inconsistent term: all other Studio preset strings use 'Voreinstellung', this one uses 'Preset'. |
| `studioRegexPresetNotInChat` | es | Inconsistent term: 'preajuste' here while other Studio es strings (e.g. studioPresetUsesTemplate) use 'preset'. |
| `studioRegexPresetNotInChat` | vi | Inconsistent term: Studio preset strings and owner labels use 'Cài đặt trước', this one uses untranslated 'Preset'. |
| `studioRestoreBody` | zh-Hant | Inconsistent term: sibling title, confirm and ChatNote in the same dialog use 還原; 恢復 is the outlier. English weakness is not locale-dependent. |
| `studioScriptStep.TriggerOn` | ko | Inconsistent term: the Trigger On field is 트리거 시점 in ko (triggerOn, studioScriptsEveryTrigger), not 실행 시점. |
| `studioScriptsEffectLegacy` | cn | Register: ASCII colon without space inside Chinese text; cn uses full-width colons almost everywhere (482 against 30). Meaning unchanged. |
| `studioScriptsEffectLegacy` | zh-Hant | Register: ASCII colon without space inside Chinese text; zh-Hant uses full-width colons. Meaning unchanged. |
| `studioScriptsEffectLua` | cn | Inconsistent term: label is 低层级访问 (lowLevelAccess, studioModAdv*), not 底层访问; ASCII punctuation fixed to full-width. |
| `studioScriptsEffectLua` | zh-Hant | Register: ASCII punctuation to full-width. Term 低階存取權限 already matches the label 低階存取, so no English term is introduced. |
| `studioScriptsEffectLua` | vi | Wrong term variant: the UI label is Truy cập cấp thấp (lowLevelAccess, studioRiskyAskLow), not Quyền truy cập cấp thấp. Verifier revise adopted over English term. |
| `studioScriptsEffectOtherMode` | cn | Term 底层 to label 低层级访问; full-width punctuation. Studio stays bare, matching cn neighbours. |
| `studioScriptsEffectOtherMode` | zh-Hant | Register: ASCII parentheses and semicolon to full-width. Label term 低階存取 and bare Studio kept. |
| `studioScriptsEffectOtherMode` | es | Inconsistent term: activador is the trigger term (27 vs 4 disparador). Studio kept as neighbours use it (Estudio in only 2 of 59 strings); casing is taste. |
| `studioScriptsEffectOtherMode` | vi | Inconsistent terms: trigger is the scripts-block term (12 vs 1); access term must match label Truy cập cấp thấp, not Quyền truy cập. Verifier revise adopted. |
| `studioScriptsEveryTrigger` | cn | Register: ASCII commas next to curly CJK quotes; neighbouring cn strings use full-width commas. Meaning unchanged. |
| `studioScriptsEveryTrigger` | zh-Hant | Register: ASCII commas next to corner-bracket quotes; zh-Hant uses full-width commas. Meaning unchanged. |
| `studioScriptsHeaderEffects` | cn | Register: ASCII parentheses in Chinese text; full-width used elsewhere. Both n branches and interpolation kept. |
| `studioScriptsHeaderEffects` | zh-Hant | Register: ASCII parentheses in Chinese text, same defect as the accepted cn edit. Both n branches and interpolation kept. |
| `studioScriptsImportAskBody` | ko | Inconsistent term: ko controls use 저수준 접근 (lowLevelAccess, studioRiskyAskLow); English term left untranslated here. Sibling keys need the same change. |
| `studioScriptsImportAskBody` | ja | Inconsistent term: ja label and studioRiskyAskLow/ModAdvLowLevelAskTitle use 低レベルアクセス; body keeps English. Siblings Off, AskTitle, ConvertLowLevel need same change. |
| `studioScriptsImportAskBody` | zh-Hant | Term inconsistency: zh-Hant labels use 低階存取 (lowLevelAccessConfirm, studioRiskyAskLow); body keeps English. Siblings Off/ImportAskTitle/ConvertLowLevel need the same change. |
| `studioScriptsImportAskTitle` | ko | Gate 2: Title and Off still said "Low Level Access" while Body and On (and the setting label) say 저수준 접근, so one sheet and one pane used two terms. |
| `studioScriptsImportAskTitle` | ja | Gate 2: same as ko (the setting label is 低レベルアクセス). |
| `studioScriptsImportAskTitle` | zh-Hant | Gate 2: same as ko (the setting label is 低階存取). |
| `studioScriptsLowLevelOff` | ko | Gate 2: same as studioScriptsImportAskTitle (pane with studioScriptsLowLevelOn). |
| `studioScriptsLowLevelOff` | ja | Gate 2: same as ko (pane with studioScriptsLowLevelOn). |
| `studioScriptsLowLevelOff` | zh-Hant | Gate 2: same as ko (pane with studioScriptsLowLevelOn). |
| `studioScriptsLowLevelOn` | ko | Inconsistent term: ko label and other studio strings use 저수준 접근, not untranslated English; sibling keys must change together. |
| `studioScriptsLowLevelOn` | ja | Inconsistent term: ja label lowLevelAccess is 低レベルアクセス, as in codeLowLevelOn; this status line keeps English. Sibling Off line needs same change. |
| `studioScriptsLowLevelOn` | zh-Hant | Term inconsistency: 低階存取 is the established zh-Hant term for this setting; English left untranslated here. Change siblings together. |
| `studioScriptsOtherType` | cn | Register: ASCII colon in a Chinese label; cn uses full-width colons. Interpolation unchanged. |
| `studioScriptsOtherType` | zh-Hant | Register: ASCII colon in a Chinese label; zh-Hant uses full-width colons. Interpolation unchanged. |
| `studioScriptsUnknownEffect` | cn | Register: ASCII comma in Chinese sentence next to curly quotes; claims and interpolation unchanged. |
| `studioScriptsUnknownEffect` | zh-Hant | Register: ASCII comma in Chinese sentence; claims and interpolation unchanged. |
| `studioStepAssetMove` | ja | Register: sibling history labels (追加, 統合, 名前変更, 作成) are plain noun form; 移動しました is the outlier. Meaning and interpolations unchanged. |
| `studioStepGreetingAddMany` | de | Duplicate entry: plural form broken for n=1; call site has count (MC-5631). |
| `studioStepGreetingAddMany` | es | Duplicate assignment element; same singular-form fix for count 1 (MC-5631). |
| `studioSwitchHelp` | vi | Meaning drift: 'cài đặt trò chuyện hoặc nhân vật' reads as chat settings; English means the chat, or character settings. |
| `studioTgCarryActiveKeeps` | vi | Garbled: 'Cài đặt trước đang dùng “name”' reads as 'the preset currently using name'; English is the active preset named name. |
| `studioTgCarryRecheck` | ko | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not out of date. |
| `studioTgCarryRecheck` | ja | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not 'out of date'. |
| `studioTgCarryRecheck` | cn | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. |
| `studioTgCarryRecheck` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. |
| `studioTgCarryRecheck` | de | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not 'out of date'; Sie register. |
| `studioTgCarryRecheck` | es | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. |
| `studioTgCarryRecheck` | vi | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not out of date. |
| `studioTgCarryShared` | ko | New English says 'can change'; ko stated a certain change, so it must soften to 바뀔 수 있습니다. |
| `studioTgCarryShared` | ja | New English says carrying 'can' change the value; current ja states a certain change. Hedged to 場合があります. |
| `studioTgCarryShared` | cn | New English says carrying can change the value, not always; cn stated a certainty. Rewritten with 可能. |
| `studioTgCarryShared` | zh-Hant | English now says carrying can change the value; locale stated a certain change. Aligned to the new English. |
| `studioTgCarryShared` | de | English now says carrying 'can' change the value; German stated a certain change. Rewritten in Sie-neutral form. |
| `studioTgCarryShared` | es | English now says 'can change'; es stated a certain change. Rewritten to match. |
| `studioTgCarryShared` | vi | New English says 'can change'; vi still states a certain change. Rewritten to match. |
| `studioTgRewriteLoss` | ko | New English adds divider or note key; ko omitted it. Uses ko's existing terms 구분선 and 메모 (studioTgTypeDivider/Caption). |
| `studioTgRewriteLoss` | ja | New English adds divider or note key as a dropped item; ja omits it. Uses existing terms 区切り線 and メモ. |
| `studioTgRewriteLoss` | cn | New English adds divider/caption key as a dropped item; cn lacks it. Terms 分隔线 and 备注 match studioTgTypeDivider/Caption. |
| `studioTgRewriteLoss` | zh-Hant | New English adds a divider or note key as a dropped item; locale omitted it. Terms match studioTgTypeDivider and studioTgTypeCaption. |
| `studioTgRewriteLoss` | de | New English adds divider or note key to the dropped items; German omitted it. |
| `studioTgRewriteLoss` | es | New English adds divider or note key to the dropped items; es omitted it. Divider/caption terms follow studioTgTypeDivider/Caption (Separador, Nota). |
| `studioTgRewriteLoss` | vi | New English adds divider or note key to the dropped items; vi omits it. Terms follow studioTgTypeDivider/Caption. |
| `studioTgUsesOutside` | vi | Inconsistent term: Studio screens in vi use 'Lorebook' (studioKindLore, studioLoreTest*), not 'sách truyền thuyết'. |
| `studioTgUsesWillChange` | de | New English adds the unit noun 'use' with n===1 singular branch; German lacked a unit and had wrong number agreement at 1. |
| `studioTgUsesWillChange` | es | New English adds unit noun and singular branch; es lacked 'usos' and had '1 cambiarán' agreement problem. |
| `studioZipExported` | ko | New English adds n===0 branch 'Nothing exported, m left out'; ko must say no file was exported. |
| `studioZipExported` | ja | New English adds n=0 branch 'Nothing exported, m left out'; ja said exported 0 though nothing was saved. |
| `studioZipExported` | cn | New English adds n=0 branch (nothing exported); cn lacked it. Also full-width comma per cn punctuation. |
| `studioZipExported` | zh-Hant | New English adds an n=0 branch (nothing exported); also fixes half-width comma to full-width punctuation. |
| `studioZipExported` | de | New English adds n===0 branch 'Nothing exported'; German would say '0 exportiert' though no file was saved. |
| `studioZipExported` | es | Gate 2: with one file left out the text said "1 omitidos" (reachable: studioImport.svelte.ts calls it with skipped.length); both branches now agree in number, and so does the adjacent "Se exportaron ... |
| `studioZipExported` | vi | New English adds n === 0 branch (nothing exported); vi would say 'Đã xuất 0'. Branch added, signature kept. |
| `studioZipImported` | cn | Half-width comma in running Chinese text; cn punctuation elsewhere is full-width. Meaning and interpolations unchanged. |
| `studioZipImported` | zh-Hant | Half-width comma between clauses; the locale uses full-width punctuation throughout (inconsistent punctuation). |
| `studioZipLarge` | ko | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; export total is a lower bound. Signature typed as in ko.ts. |
| `studioZipLarge` | ja | Gate 2 follow-up of the maintainer-approved English: New English says 'at least' (lower bound on export); current says 'about'. |
| `studioZipLarge` | cn | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; current says 'about' (understates export). |
| `studioZipLarge` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; current 約 states an approximation, not a lower bound. |
| `studioZipLarge` | de | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; lower bound on export. Signature keeps (mb: number). |
| `studioZipLarge` | es | Gate 2 follow-up of the maintainer-approved English: New English says at least N MB (lower bound on export); 'unos' read as approximate. |
| `studioZipLarge` | vi | Gate 2 follow-up of the maintainer-approved English: New English says 'at least' (lower bound on export); 'khoảng' says approximate. Signature, interpolation kept; function only, no key or comma. |
| `themePackBroken` | ko | Follow new English limiting removal to custom packs; verifiers' single-space fix adopted; 삭제 matches button label, 직접 추가 matches customModelTag. |
| `themePackBroken` | ja | English changed: remove remedy now limited to custom packs; ja must say so. |
| `themePackBroken` | cn | English changed: remove remedy now limited to custom packs; current cn says remove for any pack. |
| `themePackBroken` | zh-Hant | New English limits removal to custom packs; locale must say so. |
| `themePackBroken` | de | English changed: remove remedy now applies only to custom packs; de must say so. Sie register, signature and interpolations kept. |
| `themePackBroken` | es | English changed: remove remedy now applies only to custom packs; es must say so. |
| `themePackBroken` | vi | New English adds 'if it is a custom pack you no longer need'; vi still says remove for any pack. |
| `themePackSkippedAreas` | ko | Inconsistent term: studioTitle and themePackRowHelp use 스튜디오; Latin Studio names the same UI object. Only the term changes. |
| `themePackSkippedAreas` | ja | Inconsistent term: studioTitle and themePackRowHelp use スタジオ; Latin Studio names the same UI object. Only the term changes. |
| `themePackSkippedAreas` | cn | Inconsistent term: studioTitle and themePackRowHelp use 工作室; Latin Studio names the same UI object. Only the term changes. |
| `themePackSkippedAreas` | zh-Hant | Inconsistent term: studioTitle and themePackRowHelp use 工作室; Latin Studio names the same UI object. Only the term changes. |
| `toolApprovalDiffCounts` | es | Plural bug: removed count of 1 renders '1 eliminadas'; add singular agreement, same pattern as added. |
| `triggerLowLevelOnly` | ko | Meaning mismatch: Korean says the trigger can only use low-level access; English says it requires it. |
| `triggerLowLevelOnly` | cn | Wrong term (触发 vs 触发器, 激活 vs 开启 used elsewhere) and 'only works with' shifts the 'requires' meaning. |
| `triggerLowLevelOnly` | zh-Hant | Broken punctuation: final sentence lacks closing full stop; meaning otherwise matches. |
| `triggerLowLevelOnly` | es | Lowercase 'para' after a period, garbled 'en configuraciones avanzadas en el personaje'; term Acceso de Bajo Nivel kept as in neighbours. |
| `usageStats.activityBusiest` | cn | Mixed-in English plural 'Tokens' after a number; term consistency with zh-Hant and the cn Token term. |
| `usageStats.activityDay` | cn | Mixed-in English plural 'Tokens'; align with the cn Token term. |
| `usageStats.activitySummary` | ko | English 'on N days' counts active days; '${days}일간' reads as a consecutive span, a meaning mismatch. |
| `usageStats.activitySummary` | ja | Overclaim: '日間で' reads as a consecutive span, but days counts active days (digest). Matches the English 'on N days'. |
| `usageStats.activitySummary` | cn | Mixed-in English plural 'Tokens'; align with the cn Token term. |
| `usageStats.activityTotal` | ko | English 'on N days' counts active days; '${days}일간' reads as a consecutive span, a meaning mismatch. |
| `usageStats.activityTotal` | ja | Overclaim: '日間で' implies a consecutive span; days is the active-day count over the shown window. |
| `usageStats.activityTotal` | cn | Mixed-in English plural 'Tokens'; align with the cn Token term. |
| `utility.folderNotFoundNotice` | ko | New English says folder isn't available, not that it can't be found; cause is unknown. |
| `utility.folderNotFoundNotice` | ja | English changed to 'isn't available'; ja 'not found' asserts a cause the app does not know. |
| `utility.folderNotFoundNotice` | cn | English changed to 'isn't available'; current cn says 找不到 (cannot be found), which asserts the folder is gone. |
| `utility.folderNotFoundNotice` | zh-Hant | New English says folder isn't available; 找不到 overclaims. |
| `utility.folderNotFoundNotice` | de | English changed to 'isn't available'; de 'nicht gefunden' still asserts the folder is gone. Rewritten to match. |
| `utility.folderNotFoundNotice` | es | English changed to 'isn't available'; es 'No se encuentra' asserts the folder is missing. |
| `utility.folderNotFoundNotice` | vi | New English says folder 'isn't available' (cause unknown); vi 'Không tìm thấy' still claims not found. |
| `utility.history.showMore` | ko | New English is 'Show more (N left)'; current text still says 'show N more'. |
| `utility.history.showMore` | ja | English changed to 'Show more (N left)'; ja must show remaining count, not a count revealed per click. |
| `utility.history.showMore` | cn | English changed to 'Show more (N left)'; cn must show remaining count, not claim N more are shown. |
| `utility.history.showMore` | zh-Hant | New English: 'Show more (N left)'; locale must express remaining count, not count revealed. |
| `utility.history.showMore` | de | English changed to 'Show more (N left)'; de must show remaining count rather than amount revealed per click. |
| `utility.history.showMore` | es | Follow new English 'Show more (N left)'; count can be 1, so 'quedan' and 'restantes' agreement fail; invariable 'restantes: N' avoids it. |
| `utility.history.showMore` | vi | New English is 'Show more (N left)'; vi must show remaining count, not claim N more are revealed. |
| `utility.library.preset.intro` | ko | New English restricts selection to an empty conversation; ko said 새 대화. |
| `utility.library.preset.intro` | ja | English changed: preset applies only in an empty conversation; ja still says new conversation. |
| `utility.library.preset.intro` | cn | English changed: applies only in an empty conversation; cn says 新对话 (new conversation). |
| `utility.library.preset.intro` | zh-Hant | New English restricts to empty conversation; locale says new conversation. |
| `utility.library.preset.intro` | de | English changed: preset is selected only in an empty conversation; de said 'neue Unterhaltung'. Rewritten in Sie-neutral wording. |
| `utility.library.preset.intro` | es | English changed: applies only in an empty conversation, not any new one. |
| `utility.library.preset.intro` | vi | New English limits selection to an empty conversation; vi still says 'cuộc trò chuyện mới'. |
| `utility.library.sheet.empty` | ko | New English: no longer claims the library has none; drops the unguaranteed library-wide statement. |
| `utility.library.sheet.empty` | ja | Follows new English 'No skills ... are available'; keeps the availability qualifier so it does not claim the library is empty. |
| `utility.library.sheet.empty` | cn | English changed to 'No skills for workspaces are available.'; text now matches it, dropping the unguaranteed 'library has none' claim. |
| `utility.library.sheet.empty` | zh-Hant | English changed; text must say no skills are available, not that the library has none (unreadable entries possible). |
| `utility.library.sheet.empty` | de | English changed; German must say none are available, not that the library has none (may be unreadable). |
| `utility.library.sheet.empty` | es | English changed: locale must match new English, dropping the unguaranteed 'library has none' claim. |
| `utility.library.sheet.empty` | vi | Follows new English 'are available'; adopts the truth-lens wording, and 'khả dụng' is already the locale's term for unavailable/available. |
| `utility.library.skills.copyKept` | ko | New English drops the unguaranteed 'existing files were kept' clause. |
| `utility.library.skills.copyKept` | ja | New English removes the existing-files-kept claim, false when every file was refused. |
| `utility.library.skills.copyKept` | cn | English changed to drop 'existing files were kept'; cn must say only that the skill was not copied. |
| `utility.library.skills.copyKept` | zh-Hant | English changed; drops the 'existing files kept' claim that is false when every file was refused. |
| `utility.library.skills.copyKept` | de | English changed; the 'existing files kept' claim is removed to match new English. |
| `utility.library.skills.copyKept` | es | English changed: remove 'existing files kept' claim, false when all files were refused. Signature and interpolation kept. |
| `utility.library.skills.copyKept` | vi | English dropped 'existing files were kept' claim, false when all files were refused. |
| `utility.readOnlyNewer` | ko | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: '마크다운으로 복사' and '.md로 저장' (ko.ts:5872-5873). |
| `utility.readOnlyNewer` | ja | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use ja labels Markdownとしてコピー and .mdとして保存. |
| `utility.readOnlyNewer` | cn | Gate 2 follow-up of the maintainer-approved English: Name buttons as cn labels them: 复制为 Markdown and 另存为 .md. |
| `utility.readOnlyNewer` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use the locale's labels 複製為 Markdown and 另存為 .md. |
| `utility.readOnlyNewer` | de | Gate 2 follow-up of the maintainer-approved English: New English names the buttons as labeled; use de labels 'Als Markdown kopieren' and 'Als .md speichern'. |
| `utility.readOnlyNewer` | es | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: Copiar como Markdown and Guardar como .md. |
| `utility.readOnlyNewer` | vi | Gate 2 follow-up of the maintainer-approved English: Name buttons as vi labels them: 'Sao chép dưới dạng Markdown' and 'Lưu dưới dạng .md'. |
| `utility.readOnlyWorkspaceGone` | ko | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: '마크다운으로 복사' and '.md로 저장'. |
| `utility.readOnlyWorkspaceGone` | ja | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use ja labels Markdownとしてコピー and .mdとして保存. |
| `utility.readOnlyWorkspaceGone` | cn | Gate 2 follow-up of the maintainer-approved English: Name buttons as cn labels them: 复制为 Markdown and 另存为 .md. |
| `utility.readOnlyWorkspaceGone` | zh-Hant | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use the locale's labels 複製為 Markdown and 另存為 .md. |
| `utility.readOnlyWorkspaceGone` | de | Gate 2 follow-up of the maintainer-approved English: New English names the buttons as labeled; use de labels 'Als Markdown kopieren' and 'Als .md speichern'. |
| `utility.readOnlyWorkspaceGone` | es | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: Copiar como Markdown and Guardar como .md. |
| `utility.readOnlyWorkspaceGone` | vi | Gate 2 follow-up of the maintainer-approved English: Name buttons as vi labels them: 'Sao chép dưới dạng Markdown' and 'Lưu dưới dạng .md'. |
| `utility.servers.declinedOnPage` | zh-Hant | Register: rest of the utility block quotes UI labels with 「」 (41 vs 2 straight, e.g. capReached 選「是」); meaning and interpolation unchanged. |
| `utility.servers.page.starterAdded` | zh-Hant | Register: utility block quotes names with 「」 (e.g. failurePresetGone, deleteWorkspaceConfirm); straight quotes are outlier. Interpolation intact. |
| `utility.slash.skillNoWorkspace` | zh-Hant | Inconsistent term: 新建 is Mainland-leaning and appears nowhere else; file uses 開始新對話 for starting a conversation. |
| `utility.toolGrants.expiresOn` | ja | 'に期限切れ' means 'expired on', but the date can be future or past; English 'Expires' is neutral. Wrong claim of state. |
| `utility.workspaces.collisionPrompt` | es | Same shared key: count 1 gives 'Ya existen 1 archivos'; add singular branch (plural test). |
| `utility.workspaces.folderSecretNote` | ko | English changed to 'Files whose names look like secrets'; current ko lacks the name qualifier. Terms match folderDisclaimer. |
| `utility.workspaces.folderSecretNote` | ja | English changed to 'Files whose names look like secrets'; current text lacks the name-based qualifier. Rewritten to match. |
| `utility.workspaces.folderSecretNote` | cn | English changed: now says file names look like secrets; current text omits the name qualifier. |
| `utility.workspaces.folderSecretNote` | zh-Hant | English changed to 'Files whose names look like secrets'; locale must now say names look like secrets. Terms and structure kept. |
| `utility.workspaces.folderSecretNote` | de | English changed to 'Files whose names look like secrets'; German must say names, not files, look like secrets. Sie-neutral wording. |
| `utility.workspaces.folderSecretNote` | es | English changed to 'Files whose names look like secrets'; es must say names, not files, look secret. |
| `utility.workspaces.folderSecretNote` | vi | English changed to 'whose names look like secrets'; current vi lacks the name qualifier. Terms match folderDisclaimer. |
| `utility.workspaces.importDone` | es | Plural form broken: written or kept equal to 1 gives 'Se importaron 1 archivos'; add singular forms (MC-5631). |
| `vaultExportKeysLeftOutLate` | cn | Half-width comma and colon in Simplified Chinese prose is inconsistent with cn's full-width punctuation elsewhere (same file); meaning unchanged. |
| `vaultExportKeysLeftOutLate` | zh-Hant | Half-width comma and colon in a zh-Hant sentence; surrounding strings use full-width punctuation. Meaning unchanged. |

## Korean for maintainer review (73)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved. A long row is shown from its first difference on, with about 25 characters of context on each side; "..." marks text left out. A line break inside a text is written \n.

| Key | Before | After |
|---|---|---|
| `alerts.translationJsonDownloaded` | JSON 다운로드를 시작했습니다. 번역한 뒤 디스코드 DM과 이메일로 개발자에게 보내 주세요. 다음 버전에 반영하겠습니다. | JSON 다운로드를 시작했습니다. 번역한 뒤 디스코드 DM이나 이메일로 개발자에게 보내 주세요. 다음 버전에 반영하겠습니다. |
| `backupOversizeLeftOut` | (items) => &#96;${items.length}개 항목이 4 GiB 이상이라 백업 파일의 항목 하나에 담을 수 있는 크기를 넘으므로 해당 내용은 백업에 들어 있지 않습니다(캐릭터에는 자리 표시자만 남습니다):\n\n${items.join('\n... | (items) =>         &#96;${items.length}개 항목이 4 GiB 이상이라 백업 파일의 항목 하나에 담을 수 있는 크기를 넘으므로 해당 내용은 백업에 들어 있지 않습니다(제외된 항목에는 자리 표시자만 남을 수 있습니다):\n\n${items.join('\n... |
| `backupSaveInlays` | (done, total) => &#96;로컬 백업 채팅 이미지 저장 중... (${done} / ${total})&#96; | (done, total) => &#96;로컬 백업 인레이 저장 중... (${done} / ${total})&#96; |
| `bootstrap.resetLorebookQuestion` | 이 손상된 모듈의 로어북 데이터만 초기화하시겠습니까?\n(다른 모듈이나 캐릭터 데이터는 영향받지 않습니다)\n"아니오"를 선택하면 데이터가 그대로 유지되지만 오류가 계속 발생할 수 있습니다. | 이 손상된 모듈의 로어북 데이터만 초기화하시겠습니까?\n(다른 모듈이나 캐릭터 데이터는 영향받지 않습니다)\n\n"아니오"를 선택하면 데이터가 그대로 유지되지만 오류가 계속 발생할 수 있습니다. |
| `chatImportMediaNotKept` | (count) => &#96;채팅의 그림 또는 오디오 클립 ${count}개는 임포트하지 않았습니다.&#96; | (count) => &#96;그림 또는 오디오 클립 ${count}개는 임포트하지 않았습니다.&#96; |
| `chatShellEditNotSaved` | 이 채팅이 닫혔거나 보관되어 변경 사항이 저장되지 않았습니다. | 변경 사항이 저장되지 않았습니다. |
| `chatShellTogglesResetDone` | (label) => &#96;${label} 기본값으로 되돌림&#96; | (label) => &#96;${label} 초기화됨&#96; |
| `cleanUnusedFilesStopped` | (deleted) => &#96;앱이 데이터를 사용하기 시작하여(저장, 채팅, 복원 또는 다른 탭) 정리가 중단되었습니다. 중단되기 전에 파일 ${deleted}개를 삭제했습니다. 나중에 다시 시도하세요.&#96; | (deleted) => &#96;정리가 도중에 중단되었습니다. 중단되기 전에 파일 ${deleted}개를 삭제했습니다. 나중에 다시 시도하세요.&#96; |
| `inputNodePassword` | 비밀번호를 입력해주세요. 기억이 안나신다면, save/__password를 지우고 서버를 재시작해주세요. | 비밀번호를 입력해주세요. 기억이 안 나신다면, save/__password를 지우고 서버를 재시작해주세요. |
| `loreStatusReadOnly` | 이 페이지는 다른 페이지에서 저장한 임베딩을 사용합니다. | 이 페이지는 읽기 전용이라 저장된 임베딩을 사용하지만 새 임베딩은 저장할 수 없습니다. |
| `nativeImportReattachDone` | 백업 복원이 중단되었습니다. 데이터는 변경되지 않았습니다. 같은 백업 파일로 다시 복원하여 마무리하세요. | 백업 복원이 중단되었습니다. 같은 백업 파일로 다시 복원하여 마무리하세요. |
| `parkedReplyBody` | {name}의 답변이 도착했을 때 해당 채팅은 이미 삭제되었거나 휴지통으로 이동된 상태였습니다. 버리기 전까지 답변은 이 기기에 보관됩니다. | {name}의 답변이 도착했을 때 해당 채팅이나 캐릭터는 이미 삭제되었거나 휴지통으로 이동된 상태였습니다. 버리기 전까지 답변은 이 기기에 보관됩니다. |
| `playground.embeddingSharedSettingsNote` | 이 두 항목은 장기기억 설정입니다. 여기서 수정하면 채팅의 장기기억 설정도 함께 바뀝니다. | 키/패스워드와 요청 모델 항목은 장기기억 설정입니다. 여기서 수정하면 채팅의 장기기억 설정도 함께 바뀝니다. |
| `popularityLevelDesc` | 인기도는 이 캐릭터가 얼마나 인기 있는지를 나타냅니다. 여러가지 요소가 영향을 미칩니다. | 인기도는 다운로드 수 등에 따라 올라갑니다. 대략 인기도 3.7은 다운로드 1회에 해당합니다. |
| `realmDesc` | RisuRealm은 다양한 캐릭터를 공유하고, 다른 사용자의 캐릭터를 사용할 수 있는 플랫폼입니다. | RisuRealm은 업스트림 RisuAI의 콘텐츠 공유 플랫폼입니다. 내 캐릭터를 다른 사용자와 공유할 수 있습니다. |
| `risupresetDesc` | Risupreset 포맷은 포맷을 공유하기 위한 업스트림 RisuAI 전용 포맷입니다. | Risupreset 포맷은 업스트림 RisuAI 프리셋을 위해 특별히 설계된 포맷입니다. |
| `rtbExportAssetsLeftOut` | (count, names) => &#96;이미지 또는 파일 에셋 ${count}개를 읽을 수 없어 백업에 포함되지 않았습니다. 이 중 하나를 사용하는 캐릭터에서는 ... | (count, names) =>         &#96;이미지 또는 파일 에셋 ${count}개를 포함할 수 없어 백업에서 제외되었습니다. 이 중 하나를 사용하는 캐릭터에서는 ... |
| `rtbExportVectorsNote` | (chats, megabytes) => chats === 1 ? &#96;채팅 1개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB예요.&#96; : &#96;채팅 ${chats}개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB예요.&#96; | (chats, megabytes) =>         chats === 1 ? &#96;채팅 1개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB입니다.&#96; : &#96;채팅 ${chats}개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB입니다.&#96; |
| `rtbRestoreLineOmittedUnits` | (count) => &#96;- 백업을 만들 때 제외된 손상 항목 ${count}개 (작업 프리셋 또는 채팅 대안)&#96; | (count) => &#96;- 백업을 만들 때 제외된 손상 항목 ${count}개&#96; |
| `rtbRestorePasswordUnusable` | 이 비밀번호는 사용할 수 없습니다. 비어 있거나 깨진 문자가 포함되어 있습니다. 다시 입력하세요. | 이 비밀번호는 사용할 수 없습니다. 비어 있거나 올바르지 않은 문자가 포함되어 있습니다. 다시 입력하세요. |
| `rtbRestoreSettingsNotSaved` | 설정을 적용했지만 아직 저장하지 못했습니다. 나중에 저장되지만 인터페이스 설정은 적용되지 않았습니다. 적용하려면 백업을 다시 복원하세요. | 설정을 적용했지만 저장하지 못했습니다. 인터페이스 설정은 적용되지 않았습니다. 적용하려면 백업을 다시 복원하세요. |
| `saveStorageFull` | 브라우저 저장 공간이 가득 찼습니다. 공간을 확보한 뒤(오래된 채팅, 캐릭터 또는 백업 삭제) 다시 시도하세요. 가장 최근 편집 내용을 저장하지 못했습니다. | 저장 공간이 가득 찼습니다. 공간을 확보하세요(오래된 채팅, 캐릭터 또는 백업 삭제). 가장 최근 편집 내용을 아직 저장하지 못했으며 앱이 계속 다시 시도합니다. |
| `saveTaskPresetsHeldNotice` | (name) => &#96;RisuTanium이 프리셋 ${name}을(를) 저장할 수 없습니다. 데이터가 유효하지 않으며, 플러그인이 변경했을 수 있습니다. 그 외의 모든 것은 계속 저장되지만, 문제가 해결되기 전까지 프리셋 변경 사항은 저장되지 않으며, 그 전에 탭을 닫거나 새로고침하면 사라집니다. 마지막으로 저장된 프리셋은 유지됩니다.&#96; | (name) =>         &#96;RisuTanium이 작업 프리셋 ${name}을(를) 저장할 수 없습니다. 데이터가 유효하지 않으며, 플러그인이 변경했을 수 있습니다. 그 외의 모든 것은 계속 저장되지만, 문제가 해결되기 전까지 작업 프리셋 변경 사항은 저장되지 않으며, 그 전에 탭을 닫거나 새로고침하면 사라집니다. 마지막으로 저장된 작업 프리... |
| `settingsPage.imageInputNotSupported` | 이 모델은 이미지 입력을 지원하지 않습니다. 모델 상태를 갱신하려면 모델 목록을 새로고침하세요. | 이 모델에 대해 이미지 입력이 확인되지 않습니다. 모델 목록을 새로고침해 확인하세요. |
| `settingsPage.loraNotSupported` | 이 모델은 LoRA를 지원하지 않습니다. 모델 상태를 갱신하려면 모델 목록을 새로고침하세요. | 이 모델에 대해 LoRA 지원이 확인되지 않습니다. 모델 목록을 새로고침해 확인하세요. |
| `settingsShellDataLeaveOutTaskParameters` | (count) => &#96;작업별 매개변수가 있는 프리셋 ${count}개&#96; | (count) => &#96;프리셋 ${count}개의 작업별 매개변수&#96; |
| `settingsShellDataLeaveOutWorkspacesConfigured` | ...훅, 스크립트, 프리셋 또는 연결된 폴더가 있어요: ${names.join(', ')}${mo... | ...훅, 스크립트, 프리셋 또는 연결된 폴더가 있습니다: ${names.join(', ')}${mo... |
| `settingsShellHkSwapOutcome` | (name, chord) => &#96;바꾸면 ‘${name}’ 키: ${chord}&#96; | (name, chord) => &#96;바꾸면 ‘${name}’: ${chord}&#96; |
| `settingsShellPersonaBoundNone` | 연결한 채팅이 없어요 | 연결한 채팅을 찾지 못했어요 |
| `settingsShellPersonaBoundNoneActive` | 연결한 채팅이 없어요 · 지정 없는 채팅에서 써요 | 연결한 채팅을 찾지 못했어요 · 지정 없는 채팅에서 써요 |
| `setup.hordeProvider` | Horde는 특별한 설정이 필요없는 무료 모델입니다. 하지만, 성능이 좋지 않습니다. | Horde는 무료 제공자이지만 응답 시간이 길고 품질이 낮습니다. |
| `slashCustomErrNameFormat` | 소문자, 숫자, -, _를 1~32자로 사용하고 문자로 시작하세요. | 소문자, 숫자, -, _를 1~32자로 사용하고 소문자로 시작하세요. |
| `staticBuildUnsupported` | RisuTanium은 더 이상 일반 웹 호스트에서 실행되지 않아요. Android 앱이나 데스크톱 앱, 또는 RisuTanium Node 서버가 제공하는 페이지를 사용해 주세요. | RisuTanium은 더 이상 일반 웹 호스트에서 실행되지 않습니다. Android 앱이나 데스크톱 앱, 또는 RisuTanium Node 서버가 제공하는 페이지를 사용하세요. |
| `store2Boot.flaggedWorkspaceFileLine` | (path, state) => &#96;${path}: ${state}; 복원하기 전까지 텍스트를 사용할 수 없으며, 저장된 파일은 그대로 유지됩니다&#96; | (path, state) => &#96;${path}: ${state}&#96; |
| `store2Boot.noticeSeeded` | ... 있을 것으로 예상하셨다면, 그 캐릭터는 이 브라우저의 저장소에 없습니다. 이전에 RisuTanium... | ... 있을 것으로 예상하셨다면, 그 캐릭터는 이 저장소에 없습니다. 이전에 RisuTanium... |
| `store2Boot.peerAutoExportNotFinished` | 자동 내보내기가 끝나지 않아 이 탭의 완전한 백업 파일이 만들어지지 않았습니다. 새로고침하기 전에 “먼저 이 탭을 내보낸 뒤 새로고침”을 사용하세요. | 자동 내보내기가 끝나지 않아 이 탭의 완전한 백업 파일이 만들어지지 않았습니다. |
| `store2Boot.peerSaveMine` | 내 것 저장 (이 탭의 버전이 다른 탭의 변경 사항을 대체합니다) | 내 것 저장 (이 탭의 버전이 다른 탭 또는 기기의 변경 사항을 대체합니다) |
| `studioAssetBulkNameLists` | (n, paths) => &#96;${n}개는 이름 목록에 이름이 나열돼 있어요: ${paths}&#96; | (n, paths) => &#96;그 밖에 ${n}개는 이름 목록에 이름이 나열돼 있어요: ${paths}&#96; |
| `studioAssetPlaceAltFirstMessage` | (n) => &#96;대체 첫 메시지 ${n}&#96; | (n) => &#96;추가 첫 메시지 ${n}&#96; |
| `studioAssetStillUsed` | (m) => &#96;텍스트에서 ${m}곳이 아직 사용 중이에요&#96; | (m) => &#96;${m}개가 텍스트에서 아직 사용 중이에요&#96; |
| `studioBannerOtherTab` | 다른 탭에서 이 캐릭터의 기록을 저장하고 있습니다. 여기서 한 변경은 메모리에만 유지됩니다. | 다른 탭에서 이 캐릭터의 기록을 저장하고 있습니다. 새 기록은 메모리에만 유지됩니다. |
| `studioGroupMembersMismatch` | 이 그룹의 멤버 목록이 서로 일치하지 않아 여기서는 멤버를 편집할 수 없어요. 이름과 순번 옵션은 계속 바꿀 수 있어요. | 이 그룹의 멤버 목록이 서로 일치하지 않아 여기서는 멤버를 편집할 수 없어요. 이름과 순서대로 말하기 옵션은 계속 바꿀 수 있어요. |
| `studioHistoryDeviceNote` | 기록은 이 기기의 이 브라우저에 보관됩니다. 동기화되거나 내보내지지 않습니다. | 기록은 이 기기에 보관됩니다. 동기화되거나 내보내지지 않습니다. |
| `studioLoreAlwaysActiveToggle` | (name) => &#96;항상 활성화: ${name}&#96; | (name) => &#96;언제나 활성화: ${name}&#96; |
| `studioLoreImportRenamed` | (ids, folders) => &#96;이 로어북에 이미 있어 변경됨: ${[ids > 0 ? &#96;항목 ID... | (ids, folders) => &#96;가져온 항목에 새 ID가 지정됨(기존 ID가 이미 사용 중): ${[ids > 0 ? &#96;항목 ID... |
| `studioLoreImportSkipped` | (n) => &#96;로어북 항목이 아닌 ${n}개 항목을 건너뜀.&#96; | (n) => &#96;로어북 항목으로 추가할 수 없는 ${n}개 항목을 건너뜀.&#96; |
| `studioLoreOptionUnused` | 항상 활성화가 켜져 있으면 사용되지 않습니다. | 언제나 활성화가 켜져 있으면 사용되지 않습니다. |
| `studioModuleListConvertLowLevel` | (name) => &#96;"${name}"에는 Low Level Access가 켜져 있으며, 새 캐릭터에도 켜집니다. AI 모델과 저장소를 직접 사용할 수 있습니다. 캐릭터를 만들까요?&#96; | (name) => &#96;"${name}"에는 저수준 접근이 켜져 있으며, 새 캐릭터에도 켜집니다. AI 모델과 저장소를 직접 사용할 수 있습니다. 캐릭터를 만들까요?&#96; |
| `studioPortraitAddNote` | 새 사진이 메인 사진이 되고, 이전 메인 사진은 다른 사진으로 남아요 | 새 사진이 메인 사진이 돼요 |
| `studioRegexListNotEditable` | 이 목록에는 스튜디오에서 안전하게 편집할 수 없는 값이 들어 있습니다. 클래식 편집기에서 변경하세요. | 이 목록에는 스튜디오에서 안전하게 편집할 수 없는 값이 들어 있습니다. 기존 편집기에서 변경하세요. |
| `studioScriptStep.TriggerOn` | (name) => &#96;"${name}"의 실행 시점 변경&#96; | (name) => &#96;"${name}"의 트리거 시점 변경&#96; |
| `studioScriptsImportAskBody` | (name, n) => &#96;"${name}"에는 Low Level Access가 켜져 있어, 임포트한 트리거 ${n}개가 AI 모델과 저장소를 직접 사용할 수 있습니다.&#96; | (name, n) => &#96;"${name}"에는 저수준 접근이 켜져 있어, 임포트한 트리거 ${n}개가 AI 모델과 저장소를 직접 사용할 수 있습니다.&#96; |
| `studioScriptsImportAskTitle` | Low Level Access가 켜진 상태로 임포트할까요? | 저수준 접근이 켜진 상태로 임포트할까요? |
| `studioScriptsLowLevelOff` | Low Level Access가 꺼져 있습니다. 이 기능이 필요한 효과는 유지되지만 실행되지 않습니다. | 저수준 접근이 꺼져 있습니다. 이 기능이 필요한 효과는 유지되지만 실행되지 않습니다. |
| `studioScriptsLowLevelOn` | Low Level Access가 켜져 있습니다. 이 스크립트는 AI 모델을 호출하고 다른 무거운 기능을 사용할 수 있습니다. | 저수준 접근이 켜져 있습니다. 이 스크립트는 AI 모델을 호출하고 다른 무거운 기능을 사용할 수 있습니다. |
| `studioTgCarryRecheck` | 이 질문이 표시된 뒤로 저장된 값이 바뀌었습니다. 질문을 다시 확인하세요. | 이 질문이 변경되었습니다. 다시 확인하세요. |
| `studioTgCarryShared` | (key, sources) => &#96;“${key}”은(는) ${sources}에서도 사용됩니다. 이어받으면 그쪽 값도 바뀝니다.&#96; | (key, sources) => &#96;“${key}”은(는) ${sources}에서도 사용됩니다. 이어받으면 그쪽 값도 바뀔 수 있습니다.&#96; |
| `studioTgRewriteLoss` | 이 줄을 편집하면 다시 쓰입니다: 추가된 ‘=’ 필드, 무시되는 기본값, 알 수 없는 종류, 불필요한 옵션은 삭제됩니다 | 이 줄을 편집하면 다시 쓰입니다: 추가된 ‘=’ 필드, 무시되는 기본값, 알 수 없는 종류, 불필요한 옵션, 구분선 또는 메모 키는 삭제됩니다 |
| `studioZipExported` | ...;파일 ${n}개를 내보냈어요&#96;) : &#96;${n}개를 내보냈고 ${m}개는 제... | ...;파일 ${n}개를 내보냈어요&#96;) : n === 0 ? &#96;내보낸 파일이 없고 ${m}개는 제외했어요&#96; : &#96;${n}개를 내보냈고 ${m}개는 제... |
| `studioZipLarge` | (mb) => &#96;이 압축 파일은 약 ${mb}MB예요. 계속할까요?&#96; | (mb) => &#96;파일 크기 합계가 최소 ${mb}MB예요. 계속할까요?&#96; |
| `themePackBroken` | (name, reason) => &#96;테마 팩 "${name}"을(를) 적용하지 않았어요: ${reason}. 팩은 그대로 보관돼 있으며, 더 필요하지 않다면 여기에서 삭제할 수 있어요.&#96; | (name, reason) => &#96;테마 팩 "${name}"을(를) 적용하지 않았어요: ${reason}. 팩은 그대로 보관돼 있으며, 직접 추가한 팩이고 더 필요하지 않다면 여기에서 삭제할 수 있어요.&#96; |
| `themePackSkippedAreas` | (files) => &#96;이 팩에는 ${files}도 들어 있어요. 이 버전은 새 채팅 화면, Studio, 새 설정 화면, 홈, 그리고 그 위에 뜨는 팝업만 꾸밀 수 있어서, 해당 부분은 팩과 함께 보관만 해요.&#96; | (files) => &#96;이 팩에는 ${files}도 들어 있어요. 이 버전은 새 채팅 화면, 스튜디오, 새 설정 화면, 홈, 그리고 그 위에 뜨는 팝업만 꾸밀 수 있어서, 해당 부분은 팩과 함께 보관만 해요.&#96; |
| `triggerLowLevelOnly` | 이 트리거는 저수준 접근만 사용할 수 있습니다. 이 트리거를 활성화하려면 캐릭터나 모듈의 고급 설정에서 저수준 접근을 활성화하세요. | 이 트리거를 사용하려면 저수준 접근이 필요합니다. 캐릭터나 모듈의 고급 설정에서 저수준 접근을 활성화하세요. |
| `usageStats.activitySummary` | (from, to, tokens, days) => &#96;${from}부터 ${to}까지 토큰 사용량: ${days}일간 ${tokens} 토큰&#96; | (from, to, tokens, days) => &#96;${from}부터 ${to}까지 토큰 사용량: ${tokens} 토큰, 사용한 날 ${days}일&#96; |
| `usageStats.activityTotal` | (tokens, days) => &#96;${days}일간 ${tokens} 토큰&#96; | (tokens, days) => &#96;${tokens} 토큰, 사용한 날 ${days}일&#96; |
| `utility.folderNotFoundNotice` | 이 워크스페이스의 폴더를 찾을 수 없어 폴더 없이 이 답변을 실행합니다. | 이 워크스페이스의 폴더를 사용할 수 없어 폴더 없이 이 답변을 실행합니다. |
| `utility.history.showMore` | (count) => &#96;${count}개 더 보기&#96; | (count) => &#96;더 보기 (${count}개 남음)&#96; |
| `utility.library.preset.intro` | 새 대화에서 이 워크스페이스를 고르면 이 프리셋이 선택됩니다. | 빈 대화에서 이 워크스페이스를 고르면 이 프리셋이 선택됩니다. |
| `utility.library.sheet.empty` | 라이브러리에 워크스페이스용 스킬이 아직 없습니다. | 사용할 수 있는 워크스페이스용 스킬이 없습니다. |
| `utility.library.skills.copyKept` | (name) => &#96;스킬 "${name}"을(를) 복사하지 않았습니다. 기존 파일을 그대로 두었습니다.&#96; | (name) => &#96;스킬 "${name}"을(를) 복사하지 않았습니다.&#96; |
| `utility.readOnlyNewer` | 이 대화는 더 새로운 버전의 앱에서 저장되어 여기서는 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다. | 이 대화는 이 버전에서 이어갈 수 없는 형식이라 여기서는 읽기 전용입니다. "마크다운으로 복사"와 ".md로 저장"은 계속 사용할 수 있습니다. |
| `utility.readOnlyWorkspaceGone` | 이 대화의 워크스페이스가 더 이상 없어 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다. | 이 대화의 워크스페이스가 더 이상 없어 읽기 전용입니다. "마크다운으로 복사"와 ".md로 저장"은 계속 사용할 수 있습니다. |
| `utility.workspaces.folderSecretNote` | .env 파일과 개인 키처럼 비밀로 보이는 파일은 AI 제공자에게 전송되지 않습니다. | .env 파일과 개인 키처럼 이름이 비밀 파일로 보이는 파일은 AI 제공자에게 전송되지 않습니다. |

## Register edits (9)

German: the file is dominantly Sie (counts are on the E4/E5 page). The maintainer approved a fixed list of du-to-Sie conversions; a string that is du inside a whole du block (a screen or page that is du throughout, such as the ChroMemory, slash command, Studio lore test and leave-out sheet strings) is therefore listed under Needs review, not converted. A string whose English changed was written in Sie. Other locales: within-flow consistency only (Chinese 您/你, Korean polite or formal ending).

| Key | Locale | Reason |
|---|---|---|
| `parkedReplyBody` | de | English now names chat or character; written in Sie (du converted), Charakter term as in locale. |
| `rtbExportVectorsNote` | ko | Register: 예요 clashes with the 합니다 style of the same confirm dialog (rtbExportConfirm, settingsShellDataScopeFullRtbHint). |
| `rtbRestoreSettingsNotSaved` | de | English changed: drops 'saved later' retry promise; also du 'Stelle' converted to Sie. |
| `settingsShellDataLeaveOutWorkspacesConfigured` | ko | Register: 있어요 sits inside a 합니다 leave-out sheet/confirm (Title, Stays, Alternatives); align to 있습니다. |
| `settingsShellInputIrisHint` | cn | Pronoun: the Input settings flow uses 你 (e.g. 你已向上滚动); only this hint uses 您. |
| `settingsShellInputIrisHint` | zh-Hant | Register: neighbouring Input settings hints use 你; this one uses 您. Meaning and data-sent disclosure unchanged. |
| `staticBuildUnsupported` | ko | Register: 해요체 where neighbouring boot strings (saveSeedFailed etc.) use 합니다/하세요. |
| `store2Boot.peerRestoreFromBin` | cn | Pronoun 你 inconsistent with 您 used in the same dialog (peerReplacedTitle and the rest of store2Boot); change to 您. |
| `store2Boot.peerRestoreFromBin` | zh-Hant | Pronoun 你 inconsistent: same peer dialog flow (peerReplacedTitle, peerCleanCommit) uses 您; change to 您. |

## Needs review (81)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

| Key | Locale | Reason |
|---|---|---|
| `alertComp.realmShareNotice` | cn | cn matches English, but guard cardExportType2 === 'preset' appears never true (dead code) and English contradicts the offered Risupreset export. |
| `alertComp.realmShareNotice` | es | No live trigger: guard cardExportType2 === 'preset' is never true; English contradicts the offered Risupreset export. es matches English. |
| `alerts.mcpStdioApprovalsNotCleared` | ko | ko mirrors English; the claim that servers ask again is unverified when approvals were left untouched. English must be fixed first. |
| `alerts.translationJsonDownloaded` | ja | ja mirrors English. English promise 'will be added to the next version' is not guaranteed by the app; English must change first. |
| `alerts.translationJsonDownloaded` | de | German mirrors English; 'Sie wird in die nächste Version aufgenommen' is a promise the app cannot guarantee. English must change first. |
| `bootstrap.resetLorebookQuestion` | ja | ja matches English, but English never says Yes erases the module's lorebook entries; destructive loss unnamed, so English fix first. |
| `bootstrap.resetLorebookQuestion` | es | English never says Yes erases the module's lorebook entries; es is faithful, so English must be fixed first. Also 'específico' is filler. |
| `cardUpdate.sheetIntro` | de | Du-form, but whole cardUpdate block (nameMismatch, refusal strings) is du throughout; block not converted per rules, maintainer to decide. Meaning matches English. |
| `chatShellChatStats` | es | English 'last ${time}' with relative-time text reads ungrammatical; es 'último hace 3 minutos' inherits it. English fix needed first. |
| `chroMemoryHybridDesc` | de | Uses du, but the whole ChroMemory block is du throughout; a block-level register decision, not a per-string fix. |
| `connectionsKeyLocal` | de | English says full backups always keep keys, but Keystore-undecryptable keys export empty (MC-3074); de mirrors it. Fix English first. |
| `connectionsKeyLocal` | vi | English 'Full backups and restore points keep them' is unconditional, but Keystore-undecryptable keys export empty (MC-3074). vi mirrors English; fix English first. |
| `emotionDecisionConnection` | de | Uses du (deiner), but the whole emotionDecision block and its neighbours are du; block-level register decision, not converted per rules. |
| `emotionDecisionPrivacy` | de | Uses du (deinem), but the whole emotionDecision block is du; block-level register decision. Meaning matches English. |
| `loreStatusScript` | de | English stands and matches. Only du string ('deiner Nachricht') but the whole loreStatus block is du; block conversion not allowed. |
| `patternTaskDataPartial` | ja | No production code sets dataState partial (tests only) and English counts lack a noun; ja matches English. |
| `patternTaskDataPartial` | de | No live producer (tests only) and English counts lack a noun; de mirrors English. Neighbor patternTaskDataSame is du. |
| `pluginImportNotReached` | de | Uses du ('Führe'), but the whole pluginImport block is du throughout; block-level register decision, not a single-string fix. |
| `presetTrashInList` | de | du (deiner) in a Sie-dominant file, but not on the maintainer-approved du-to-Sie list; the impersonal rewrite is proposed, not applied. |
| `rtbRestoreLineSideNotRestored` | ja | ja matches English, but 'kept on this device' is unguaranteed when the section is absent on the device; English source defect, fix English first. |
| `settingsShellAdvHeightModeHint` | de | du register ('Probiere'); Advanced neighbours (AdvCalm, GenTimeHint) are du/imperative, no Sie neighbours; whole-block register question, not converted. |
| `settingsShellDataLeaveOutSkillLibrary` | de | Meaning matches English; only 'von dir' is du, and the leave-out sheet block has no Sie neighbours, so block register question. |
| `settingsShellDataLeaveOutUsage` | de | Meaning matches; 'von dir' is du but surrounding leave-out sheet strings have no Sie neighbours, so block register question. |
| `settingsShellDataScopeSettingsHint` | de | Meaning matches; 'deine' is du, and sibling Data hints (ScopeFullRtbHint) are du too, so whole du block, not converted. |
| `settingsShellLangTranslangHint` | de | Meaning matches; du ('du übersetzt', 'Deine') and neighbour LangPending is du too, so du block, not converted. |
| `settingsShellModesDescHybrid` | de | Meaning matches English; 'von dir' is du, but the whole Modes block (Note, BannerSub) is du, so no register conversion. |
| `settingsShellModesNote` | de | Matches English; 'Wähle' is du, same du block as BannerSub with no Sie neighbours, so block conversion is for the maintainer. |
| `setup.openRouterProvider` | ko | ko drops 'unfiltered' and the OpenAI comparison and adds an unguaranteed free-by-default claim; English quality claim is unverifiable, so English must be settled first. |
| `setup.openRouterProvider` | de | de mirrors English. English enDefect: 'not as good as OpenAI' is an unqualified quality opinion the app cannot know; fix English first, then de. |
| `setup.openRouterProvider` | es | es mirrors English 'not as good as OpenAI', an unqualified quality claim the app cannot know; English source needs the maintainer's decision first. |
| `setup.openRouterProvider` | vi | vi mirrors English; English 'not as good as OpenAI' is an unverifiable quality claim, so pair depends on English fix. 'mô hình' term correct. |
| `slashCustomErrNameBuiltin` | de | Matches English; 'Wähle' is du, but the whole Slash Commands error block (EmptySegment, NameFormat, Taken) is du throughout, so block-level decision. |
| `slashCustomErrNameFormat` | de | du imperative 'Verwende'; whole slashCustom* block is du throughout, no Sie neighbours; block-level register question, not converted. |
| `slashCustomErrNameTaken` | de | du imperative 'Wähle'; whole slashCustom* block is du throughout; block-level register question, not converted. |
| `slashCustomIntro` | de | du ('Erstelle', 'deine'); slashCustom* block is du throughout; block-level register question, not converted. |
| `slashDescUtilityHelp` | de | German mirrors English 'skills you can use'; digest says /? lists commands, so English wording may be vague. Pair depends on English decision. |
| `slashNoticeSwitchSkipped` | de | du imperative 'Öffne'; neighbouring slash notices are impersonal, but the slash block is du-leaning; register decision belongs to block-level ruling. |
| `store2Boot.recoveryPickTitle` | ko | Locale matches English, but the caller inserts '저장됨(시간 알 수 없음)' when time is unknown, giving a garbled title; fix at caller or English. |
| `store2Boot.recoveryPickTitle` | ja | English unchanged; ja matches it, but an unknown time inserts '保存（日時不明）' into '${date}に保存された', so the title reads broken. Caller or English fix needed. |
| `store2Boot.recoveryPickTitle` | cn | cn matches English, but caller passes the fallback '已保存（时间未知）' as date, giving a garbled title; caller or English fix needed. |
| `store2Boot.recoveryPickTitle` | zh-Hant | Caller passes recoverySavedUnknownTime as date, giving '要使用 已儲存（時間未知） 儲存的版本嗎？'; composition flaw at caller, English has same flaw. |
| `store2Boot.recoveryPickTitle` | de | de matches English, but caller inserts 'unknown time' fallback after 'am', giving a broken sentence; English/caller composition fix needed (en defect). |
| `store2Boot.recoveryPickTitle` | es | Unknown-time fallback is inserted into the date slot, giving 'guardada el Guardada (hora desconocida)'; caller or English composition fix needed. |
| `store2Boot.recoveryPickTitle` | vi | Vi matches English; with unknown time caller inserts 'Đã lưu (không rõ thời gian)' after 'đã lưu vào', garbling the title. Caller/English fix needed. |
| `studioDeepItemMissing` | de | English argument is a kind label or, with no kind, an owner name; 'Opened ${kind}' fits both only loosely. English defect, locale mirrors it. |
| `studioHistoryNone` | ja | Shared key: lore pane with no chat shows 'select one to see its history', which is wrong there. English needs a split; ja mirrors English. |
| `studioHistoryNone` | cn | cn mirrors English; shared key wrongly says 'select one' in lore pane when chat is null; English split needed. |
| `studioHistoryNone` | zh-Hant | Shared key: lore pane with no chat shows 'select one to see its history'; English needs a split, locale mirrors English. |
| `studioHistoryNone` | de | Shared key wrong in lore pane with no chat (English defect); 'Wähle' is du in a Studio block with no Sie neighbours, not converted. |
| `studioHistoryNone` | es | Shared key: in the lore pane (chat is null) 'Selecciona uno de ellos' is wrong; English needs a split. Es matches English. |
| `studioHistoryNone` | vi | Shared key: lore pane shows it for a chat owner with no chat, where 'select one to see its history' is wrong. Vi matches English. |
| `studioHistoryRestorePointNote` | de | 'deinem' is du, but neighbouring history strings are impersonal or du, no Sie neighbours; whole Studio block du, so no single-string register fix. |
| `studioLoreDecoArgMissing` | ja | ja mirrors English; English overclaims that the lorebook can't be read, scope (entry vs whole lorebook) unknown. Settle English first. |
| `studioLoreDecoArgMissing` | cn | cn mirrors English, which overclaims that the whole lorebook can't be read; call site shows only that a missing arg throws. English decides. |
| `studioLoreDecoArgMissing` | de | English unchanged but overclaims scope (whole lorebook vs entry); German mirrors it faithfully, so the English decides. |
| `studioLoreDecoArgMissing` | vi | vi mirrors English; English overclaims that the lorebook can't be read (whole lorebook vs this entry unknown). Suggest English: "...the entry can't be read..." Settle English first. |
| `studioLoreDecoHelp.disable_ui_prompt` | de | English is ambiguous (which prompt part, what 'it' is); German 'er' wrongly binds to System-Prompt. Depends on English fix. |
| `studioLoreRepairPending` | de | English stands and de matches it. Imperative 'Beantworte' is du, but the Studio block (de.ts 3019, 3020) is du throughout; whole-block register question, not converted. |
| `studioLoreRevertMixed` | de | English stands and de matches it. Imperative 'Mache' is du, but neighbours (de.ts 3019 'kannst du', 3020 'Nutze') are du; whole Studio block, not converted. |
| `studioLoreTestCaveat` | de | Du ('deiner') matches the whole Studio lore-test block, which is du throughout; block-wide register question, not converted. |
| `studioLoreTestMatchedTyped` | de | Du ('deiner') matches neighbouring studioLoreTest* strings (du block); block-wide register question, not converted. |
| `studioModuleOwnIdHelp` | de | Du ('einschaltest') matches neighbouring Studio module strings (Gib ihr, Versuche es); du block, not converted. Meaning matches English. |
| `studioModuleSharedIdCopy` | de | Du imperative ('Gib ihr') matches neighbouring Studio module strings; du block, not converted. Meaning matches English. |
| `studioPresetNotInChat` | de | du (wechselst) but Studio block is du throughout (studioBannerFailed 'Lade'); whole-block register decision, not converted per rules. |
| `studioScriptsLowLevelOn` | de | Matches English, but 'Low Level Access' conflicts with Low-Level-Zugriff in lowLevelAccess label; term fix spans Off, ImportAsk and ConvertLowLevel keys. |
| `studioSearchPlaceholder` | cn | English overclaims scope (unloaded modules and private owners are skipped); cn follows English faithfully. Suggested English: "Search this character, its loaded modules, presets and this chat". |
| `studioSearchPlaceholder` | de | German matches English, but English overclaims scope: unloaded modules and private owners are not searched. Needs English fix first. |
| `studioTgKeyLocked` | ko | English is stale (future 'when carrying is added' though carrying exists) and path is unreachable while TOGGLE_KEY_EDITS_LIVE is true; ko mirrors it. |
| `studioTgKeyLocked` | ja | English is stale (future tense though carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; ja mirrors it. |
| `studioTgKeyLocked` | cn | English is stale (carrying already exists) and the path is unreachable while TOGGLE_KEY_EDITS_LIVE is true; cn mirrors English. |
| `studioTgKeyLocked` | zh-Hant | English is stale (carrying already exists) and the note is unreachable while the key-edit flag is true; locale mirrors it. |
| `studioTgKeyLocked` | de | English is stale (future tense, carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; de mirrors it. |
| `studioTgKeyLocked` | es | English is stale (future tense though carrying exists) and the note is unreachable (flag true); es mirrors it. |
| `studioTgKeyLocked` | vi | English is stale (future tense though carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; vi mirrors it. |
| `taskParamModes.byModelNote` | de | de mirrors English faithfully; final sentence 'turns this on' is ambiguous (sets general separate-parameters flag, not the by-model switch). enDefect: fix English first. |
| `utility.hooks.ruleLimit` | de | de mirrors awkward English ('größte Anzahl') that gives no number; enDefect: suggest 'This workspace has reached its limit of 32 rules'. Pair depends on English fix. |
| `utility.scripts.problem.source` | ja | English defect: 'Enter source of up to max' is wrong for empty source; suggested 'Enter source, up to <max>.' ja mirrors it faithfully. |
| `utility.scripts.problem.source` | zh-Hant | English 'Enter source of up to <max>' is wrong for an empty source; zh-Hant mirrors it. Suggested English: 'Enter source, up to <max>.' |
| `utility.slash.skillNeedsName` | de | du register, but whole slash block (and compactNeedsPreset) is du apart from skillReadFailed; block-level register is a maintainer decision. |
| `utility.slash.skillNoWorkspace` | de | du register ('Wähle', 'starte'); neighbours in slash block are du, so not a single-string register fix. |
| `utility.slash.skillNotFound` | de | English stands and matches, but the string is du ('Aktiviere', 'gib ... ein'). Whole slash block is du except skillReadFailed; block not converted. |

## No call site

Not edited (MC-5632); candidates for the dead-key ticket #1048. Rechecked by hand against the aliasing patterns that make a tracer miss a key.

- `setup.igpPrompt`

## Scope note

- Class E6L is the part of class E6 (every key outside E1 to E5 and E7) whose English is a function or has six or more words. 986 paths (6,861 pairs) had no earlier judgment. Two more paths of the short-label class E6S are on this page: `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff` (6 pairs in ko, ja and zh-Hant), edited here because Gate 2 found the sheet and the pane that show them split between two terms for Low Level Access once their siblings `studioScriptsImportAskBody` and `studioScriptsLowLevelOn` had been edited; the E6S pass leaves these 6 pairs out. The other short labels (E6S) follow in their own PR. `setup.igpPrompt` has no call site: the only code that uses the name reads the database field of the same name, no language lookup reaches it; it is listed under No call site and not edited (MC-5632, removal belongs to #1048).
- 44 English strings changed. The maintainer first approved 42 of the 43 proposals, plus `settingsShellPersonaBoundNone`, the short sibling of `settingsShellPersonaBoundNoneActive` that was approved in the same answer ("No linked chats found"; the E6S pass leaves it out). Each proposal was approved with its exact current and proposed English in the question text. The maintainer kept one sentence: `alerts.translationJsonDownloaded` still ends "It will be added to the next version." After the Gate 2 review the maintainer approved corrected English for seven of the approved strings (`studioZipLarge`, `settingsPage.loraNotSupported`, `settingsPage.imageInputNotSupported`, `studioTgRewriteLoss`, `studioTgCarryRecheck`, `studioLoreImportSkipped`, `utility.readOnlyNewer`) and the same ending change for `utility.readOnlyWorkspaceGone`, again with the exact English in the question (see Gate 2 below). The exact final English of all 44 is in the last section of this page.
- Two tests pinned replaced English and were updated. `src/ts/storage/tests/store2/reportFailure.test.ts` pinned the old `saveStorageFull` sentence ("Your browser storage is full", "Your latest edits could not be saved."); it now asserts "Your storage is full", "Your latest edits could not be saved yet" and "the app keeps retrying". `src/ts/characters.importChat.test.ts` (test MED2) pinned "1 picture or audio clip in the chat was not imported."; the literal now reads "Imported the chat. 1 picture or audio clip was not imported." and still pins the singular branch. My first search for pinned text missed MED2 because it looked up the keys and not the old sentence; Gate 2 found it; its own search over fragments of every replaced text, and a repeat for the eight texts replaced after the review, found no other pin. `command.help.test.ts` and `dataLine.test.ts` contain fragments of changed locale strings but compare against their own literals.
- 301 of the 537 edits rewrite the seven locales against the new English (a locale that already said the same, 7 pairs in two keys, was kept). The other 236 edits (220 first pass, 9 follow-up, 7 Gate 2) have English unchanged and rest on a named rule.
- Needs review: 81 pairs on 51 paths, none applied. 32 German pairs are du strings inside whole du blocks (ChroMemory, slash commands, Studio lore test and module strings, the data leave-out sheet, cardUpdate and others); only the maintainer-approved du-to-Sie list may be converted, and a string whose English changed was written in Sie. `presetTrashInList` (de, "deiner" in a Sie-dominant file with impersonal neighbours) is held there too, with the impersonal text proposed. 49 pairs on 21 paths wait on an English or caller decision that was not part of the approval: for example `studioHistoryNone` (shared by two screens), `store2Boot.recoveryPickTitle` (the caller inserts text when the time is unknown), `studioTgKeyLocked` (stale future tense, path unreachable while the edit flag is set), `connectionsKeyLocal` (keys the Keystore cannot decrypt export empty), `utility.hooks.ruleLimit`, `utility.scripts.problem.source`, `chatShellChatStats`, `alertComp.realmShareNotice` (guard never true, dead code for #1048) and `bootstrap.resetLorebookQuestion`. `patternTaskDataPartial` has no production code that sets the state.
- 116 English claims were raised and the English stays; each reason is in the table "English claims left unchanged".
- Function-valued edits keep the typed parameter list of the base: the translators returned 19 lists untyped in the first pass and 4 more in the Gate 2 fixes, and a script restored them from the base (the signature scan reports 0 differences). The applier gained one more layout for values written as `"..." +` concatenations with one line per leaf (`de` `slashCommandHelp`), so its 61 lines stay 61 lines.
- Two layout notes for reviewers: a few multi-line function values were kept on their two lines after an edit, and two multi-line definitions in `en.ts` are folded onto one line by the applier (the diff shows 46 removed and 44 added lines there). `alertComp.realmShareNotice` is Kept in ko, ja, zh-Hant, de and vi (first pass) and listed under Needs review in cn and es (the follow-up pass judged those two): all seven carry the same finding, that the guard is never true and the key is dead code for #1048, and no locale was edited, so the difference changes no behavior. zh-Hant keeps 「」 quotes around UI names: that is the locale's convention, and the straight-quote rule of MC-5630 applies to written English.

## Gate 2 (independent review, registered `opus-reviewer` dispatches)

Round 1 ran as four fresh reviewers (A: the English truth of the changed strings at their call sites; B1: ko, ja, cn and zh-Hant pairs of the changed English; B2: de, es and vi pairs; C: the locale edits with unchanged English, Needs review, No call site, the docs and the mechanical checks). Three returned `[REJECT]`, one `[EDITORIAL]`. Every finding was checked against the files before it was acted on.

- **A `[REJECT]`**: (1) the MED2 test pinned the old English (fixed, see the scope note); (2) `studioZipLarge` was still inexact on export, because the number is the size of the files read so far; (3) the LoRA and image-input notes made the Refresh step conditional ("if it is out of date") although the model list is empty on every visit until Refresh models is pressed; (4) `studioTgRewriteLoss` said "caption" where the screen says "Note". The maintainer approved the corrected English with the exact text in the question: "The files total at least ${mb} MB. Continue?", "... Refresh the model list to check." and "... a divider or note key are dropped". Three editorial points were put to the maintainer as optional changes and all three were approved: `studioTgCarryRecheck` ("This question changed. Check it again."), `studioLoreImportSkipped` ("added" instead of "imported", because the same sub-line follows a paste) and the two read-only banners (the buttons are "Copy as Markdown" and "Save as .md"). The seven locales were then aligned by the same translator, two-lens verification and arbitration pipeline (10 agents; both lenses accepted 47 of 49 pairs and the arbiter settled the other 2), applied by the same applier and checked again. Not changed, recorded: `utility.library.preset.intro` still overclaims in the Hybrid mode, where applying a preset with a persona leaves the selection unchanged (a new sentence would be new help text); `studioTgCarryShared` and `studioTgRewriteLoss` keep their curly quotes, like their 20 `studioTg*` siblings (MC-5630 applies when a whole area is normalized); the design prototype data and spec tables under `docs/design` (`fAddPhotoNote`, `perBoundNone`) still carry the old English and are not compared with `en.ts` by any test.
- **B1 `[EDITORIAL]`**: every pair of ko, ja, cn and zh-Hant carries the new English; the one note is the term for "import" in two Korean strings (가져오다 where the maintainer's term is 임포트): neither string replaced an 임포트, and `studioLoreImportSkipped` ko no longer says it after the English change (`studioLoreImportRenamed` ko still says 가져온 항목, next to the headline `studioLoreImported`, 항목 N개 가져옴, which already used it). It is listed for the maintainer's Korean review. The reason texts for cn and zh-Hant `settingsShellPersonaBoundNoneActive` called the persona siblings unfixed although this PR fixes them; corrected.
- **B2 `[REJECT]`**: (1) de and vi `saveTaskPresetsHeldNotice` used a minority term for task preset (de "Aufgaben-Preset" against "Aufgaben-Voreinstellung" on the screen, 24 against 5; vi "preset tác vụ" against "cài đặt trước tác vụ", 11 against 2); (2) es `studioZipExported` said "1 omitidos" when one file is left out, and the adjacent branch said "Se exportaron 1"; (3) es `store2Boot.peerSaveMine` shared a feminine determiner with a masculine noun. All fixed.
- **C `[REJECT]`**: (1) ko, ja and zh-Hant still said "Low Level Access" in `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff` while their siblings, edited here, say the locale's own label (저수준 접근, 低レベルアクセス, 低階存取), so one confirm sheet and one pane used two terms: the two keys are localized in the three locales (6 pairs, see the scope note); (2) two German edits (`risupresetDesc`, `rtbExportUnitsLeftOut`) moved "Voreinstellung" to "Preset" on a frequency reason the source contradicts (103 against 42 in the base, and the visible labels use Voreinstellung): both are reverted to the base; (3) the MED2 test. Editorial: the register table lacked three edits (cn `settingsShellInputIrisHint`, ko `rtbExportVectorsNote`, ko `settingsShellDataLeaveOutWorkspacesConfigured`), the Korean list cut long rows silently, and the MC entry counted the approvals loosely: corrected. Recorded without a change: no new test covers the count branches added for MC-5631 (the parity tests guard keys and parameters, not branch output), and the sibling keys listed under Carry-forward below.

Round 2 reviewed the remediation (the eight English changes, the 61 changed locale pairs, the two German reverts, the two tests and the regenerated pages) as two fresh reviewers: A (English truth at the call sites, tests, docs, mechanical checks) returned `[EDITORIAL]` and B (the 61 locale pairs) returned `[APPROVE]`. A executed the English of all eight changed strings and traced each at its call site (all true), re-ran both changed test files (279 tests) and `src/lang` (320 tests), found no pin of any replaced text, and compared the docs with the diff in both directions (0 missing, 0 extra; 44 "Exact English" sections equal `en.ts`). B compared all 61 pack texts with the repository (0 mismatches), checked that the two German reverts equal the base byte for byte, ran the function pairs for counts 0, 1, 2 and 12345 (no `undefined`, `NaN` or leftover `${`) and checked every new text against the locale's own button and setting labels. No substantive finding. A's four editorial findings are fixed: the Korean list now writes a line break inside a text as `\n`, so `bootstrap.resetLorebookQuestion` (which adds a blank line) no longer shows two identical rows; the scope note counts eight texts replaced after the review; the six `studioTgRewriteLoss` reasons say "note key"; the English table says its cells are shortened; the MC entry names `utility.readOnlyWorkspaceGone` as the 44th English edit; and the `allowPrivateNetworkNative` carry-forward names zh-Hant. B's four pre-existing leads are recorded under Carry-forward (the Advanced-section name in ja and vi `studioScriptsLowLevelChange`, the es `studioZipImported` agreement, the de du string `studioScriptsImportAskBody`; the cn, de, es and vi term for Low Level Access was already recorded). B also noted that the cn `studioTgCarryRecheck` second sentence moved from 请重新查看 to 请重新检查 together with the English change, matching the sibling `studioTgUpdateRecheck`.

## Carry-forward and known limitations

- For the E6S pass (judged there, not here): vi `homePersonaChip` now says "Persona: ...", while `homePersonaChipUnnamed`, `homePersonaChipHint` and `homePersonaChipGo` of the same chip still say "nhân cách", and `homePersonaChipGo` names a page "Nhân cách" that the vi page title (`settingsShellPagePersonas`, "Persona") does not use; vi `chatShellLoreUsed` now says "Lorebook" while the aria-label `chatShellLoreUsedList` of the same control says "sách truyền thuyết"; `allowPrivateNetworkNative` still says "private network" in ja, cn, es and vi, while its NotSaved and Help strings say local network; zh-Hant has the same split (label and NotSaved say private network, 私有網路, Help says local network, 本機網路).
- cn, de, es and vi keep the English term "Low Level Access" in all four `studioScripts*` strings (consistent within each locale), while their setting label is localized (cn 低层级访问, de Low-Level-Zugriff). Not changed here.
- Task preset term, unchanged English: `compactNeedsPreset` (de, vi) and `settingsShellDataKindTaskPresets` (de "Aufgaben-Presets", vi "Bộ cài đặt sẵn cho tác vụ") use the minority term; the German and Vietnamese terms for the object are a translator decision for the whole locale.
- Pre-existing, unchanged by this PR (found in Gate 2, round 2): `studioScriptsLowLevelChange` (the button of the scripts pane) names the Advanced section ja "高度で変更" and vi "Đổi trong Trình độ cao", while the section label (`studioKindAdvanced`) is ja "詳細設定" and vi "Nâng cao"; es `studioZipImported` has the same number agreement slip that was fixed here in `studioZipExported` ("Se añadieron 1 del ZIP, 1 omitidos"); de `studioScriptsImportAskBody` says "deinen Speicher" (du, one of the du strings that only the approved list may convert).
- Korean: the maintainer's term for "import" (임포트) is not used in `studioLoreImportRenamed` (see Gate 2, B1).

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of Workflow runs, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the signature restore, the diff check and the test runs were scripts, not agents. The independent Gate 2 reviews of this PR were registered dispatches.
- Measured subagent token use of this PR: first pass 294 agents, 24.25M; the nine paths the first tracers dropped 13 agents, 0.57M; English-defect proposals 56 agents, 2.71M; follow-up pass 176 agents, 7.30M; the Gate 2 follow-up of the corrected English 10 agents, 0.42M; together 549 agents, 35.25M. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. For the whole round, the earlier total of 552 agents and 36.24M, this PR (549, 35.25M) and the E7 PR (95, 6.46M) together make 1,196 agents and 77.95M (the E6S pass is reported in its own PR). The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string (counts are on the E4/E5 page). A string whose English changed (maintainer-approved) was rewritten in the locales that did not already match it, in the file's majority register. Chinese 您/你 was changed only where the same flow already used one form (cn and zh-Hant `store2Boot.peerRestoreFromBin`, cn and zh-Hant `settingsShellInputIrisHint`); the Korean `staticBuildUnsupported`, `rtbExportVectorsNote` and `settingsShellDataLeaveOutWorkspacesConfigured` moved from the casual to the polite or formal ending their neighbouring strings use.


## Exact English after this PR

The 44 changed English strings as they stand in `en.ts`, unabridged (the table above shows backticks as &#96;). Function-valued strings are shown as the function source without its parameter types.

### `backupOversizeLeftOut`

~~~~
(items) => `${items.length === 1 ? '1 item is' : `${items.length} items are`} 4 GiB or more, which is more than one entry of a backup file can hold, so ${items.length === 1 ? 'its' : 'their'} content is not in the backup (a left-out entry may keep only a placeholder):\n\n${items.join('\n')}`
~~~~

### `chatImportMediaNotKept`

~~~~
(count) => count === 1 ? '1 picture or audio clip was not imported.' : `${count} pictures or audio clips were not imported.`
~~~~

### `chatShellEditNotSaved`

~~~~
The change wasn't saved.
~~~~

### `chatShellTogglesResetDone`

~~~~
(label) => `${label} reset`
~~~~

### `cleanUnusedFilesStopped`

~~~~
(deleted) => `The clean-up stopped early. ${deleted} ${deleted === 1 ? 'file was' : 'files were'} deleted before it stopped. Try again later.`
~~~~

### `loreStatusReadOnly`

~~~~
This page is read-only, so it uses saved embeddings but can't save new ones.
~~~~

### `nativeImportReattachDone`

~~~~
The backup restore was interrupted. Restore the same backup file again to finish.
~~~~

### `noWebGPU`

~~~~
WebGPU is not supported by this browser or OS. Performance may be significantly slower.
~~~~

### `parkedReplyBody`

~~~~
{name}'s reply arrived after its chat or character was deleted or moved to Trash. It is kept on this device until you discard it.
~~~~

### `playground.embeddingSharedSettingsNote`

~~~~
The Key/Password and Request model fields are your memory settings. Editing them here changes chat memory too.
~~~~

### `rtbExportAssetsLeftOut`

~~~~
(count, names) => `${count === 1 ? '1 image or file asset' : `${count} image or file assets`} could not be included, so ${count === 1 ? 'it is' : 'they are'} not in the backup. A character that uses ${count === 1 ? 'it' : 'one of them'} will show it as missing. Left out:\n\n${names.join('\n')}${count > names.length ? `\n...and ${count - names.length} more` : ''}`
~~~~

### `rtbRestoreLineOmittedUnits`

~~~~
(count) => `- ${count === 1 ? '1 damaged item' : `${count} damaged items`} that the backup was made without`
~~~~

### `rtbRestoreSettingsNotSaved`

~~~~
The settings were applied but could not be saved. The interface preferences were not applied. Restore the backup again to apply them.
~~~~

### `saveStorageFull`

~~~~
Your storage is full — free up space (delete old chats, characters, or backups). Your latest edits could not be saved yet and the app keeps retrying.
~~~~

### `saveTaskPresetsHeldNotice`

~~~~
(name) => `RisuTanium cannot save the task preset ${name}: its data is not valid, and a plugin may have changed it. Everything else is still saved, but changes to task presets are not saved until it is fixed, and they will be lost if the tab closes or reloads before then. The last saved task presets are kept.`
~~~~

### `settingsPage.imageInputNotSupported`

~~~~
No image input listed for this model. Refresh the model list to check.
~~~~

### `settingsPage.loraNotSupported`

~~~~
No LoRA support listed for this model. Refresh the model list to check.
~~~~

### `settingsShellDataLeaveOutTaskParameters`

~~~~
(count) => count === 1 ? 'per-task parameters of 1 preset' : `per-task parameters of ${count} presets`
~~~~

### `settingsShellPersonaBoundNone`

~~~~
No linked chats found
~~~~

### `settingsShellPersonaBoundNoneActive`

~~~~
No linked chats found · used in chats with no persona set
~~~~

### `store2Boot.flaggedWorkspaceFileLine`

~~~~
(path, state) => `${path}: ${state}`
~~~~

### `store2Boot.noticeSeeded`

~~~~
No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup file.
~~~~

### `store2Boot.peerAutoExportNotFinished`

~~~~
The automatic export did not finish, so no complete backup file of this tab was made.
~~~~

### `store2Boot.peerSaveMine`

~~~~
Save mine (this tab's version replaces the change from the other tab or device)
~~~~

### `studioBannerOtherTab`

~~~~
Another tab is saving this character's history. New history stays in memory only.
~~~~

### `studioHistoryDeviceNote`

~~~~
History is kept on this device. It is not synced or exported.
~~~~

### `studioLoreImportRenamed`

~~~~
(ids, folders) => `Imported items got new IDs because theirs were already in use: ${[ids > 0 ? (ids === 1 ? "1 entry ID" : `${ids} entry IDs`) : "", folders > 0 ? (folders === 1 ? "1 folder" : `${folders} folders`) : ""].filter((part) => part !== "").join(", ")}.`
~~~~

### `studioLoreImportSkipped`

~~~~
(n) => n === 1 ? "Skipped 1 item that couldn't be added as a lorebook entry." : `Skipped ${n} items that couldn't be added as lorebook entries.`
~~~~

### `studioPortraitAddNote`

~~~~
The new photo becomes the main one
~~~~

### `studioTgCarryRecheck`

~~~~
This question changed. Check it again.
~~~~

### `studioTgCarryShared`

~~~~
(key, sources) => `“${key}” is also used by ${sources}. Carrying can change its value there too.`
~~~~

### `studioTgRewriteLoss`

~~~~
Editing this line rewrites it: extra ‘=’ fields, an ignored default, an unknown type, stray options or a divider or note key are dropped
~~~~

### `studioTgUsesWillChange`

~~~~
(owner, n) => n === 1 ? `${owner}: 1 use will change to the new key` : `${owner}: ${n} uses will change to the new key`
~~~~

### `studioZipExported`

~~~~
(n, m) => (m === 0 ? (n === 1 ? "Exported 1 file" : `Exported ${n} files`) : n === 0 ? `Nothing exported, ${m} left out` : `Exported ${n}, ${m} left out`)
~~~~

### `studioZipLarge`

~~~~
(mb) => `The files total at least ${mb} MB. Continue?`
~~~~

### `themePackBroken`

~~~~
(name, reason) => `The theme pack "${name}" was not applied: ${reason}. It is kept; if it is a custom pack you no longer need, remove it here.`
~~~~

### `utility.folderNotFoundNotice`

~~~~
This workspace's folder isn't available, so this reply runs without it.
~~~~

### `utility.history.showMore`

~~~~
(count) => `Show more (${count} left)`
~~~~

### `utility.library.preset.intro`

~~~~
In an empty conversation, picking this workspace selects this preset.
~~~~

### `utility.library.sheet.empty`

~~~~
No skills for workspaces are available.
~~~~

### `utility.library.skills.copyKept`

~~~~
(name) => `The skill "${name}" was not copied.`
~~~~

### `utility.readOnlyNewer`

~~~~
This conversation has a format this version can't continue, so it is read-only here. Copy as Markdown and Save as .md still work.
~~~~

### `utility.readOnlyWorkspaceGone`

~~~~
The workspace of this conversation no longer exists, so it is read-only. Copy as Markdown and Save as .md still work.
~~~~

### `utility.workspaces.folderSecretNote`

~~~~
Files whose names look like secrets, such as .env files and private keys, are never sent to the AI provider.
~~~~

## Not covered

Class E6S (short labels) is covered by its own pages. The key with no call site is reported, not edited. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
