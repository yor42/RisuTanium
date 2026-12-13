# UI copy inventory, E3 (confirmation and destructive-action text) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` 54f1d03e6. This page records the dispositions of the 443 paths of class E3 that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-e3-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2009, and the three `pickedAssetLimit` strings that #2003 owns.
2. Sharded the rest by flow (about 45 paths each). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Four adversarial lenses (meaning, overclaiming, length and accessibility, register) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit.
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged, `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and only those listed under "No call site" are unreferenced. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632).

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 443 | 24 | 417 | 1 | 1 |
| ja | 443 | 24 | 415 | 3 | 1 |
| cn | 443 | 32 | 408 | 2 | 1 |
| zh-Hant | 443 | 36 | 404 | 2 | 1 |
| de | 441 | 35 | 401 | 4 | 1 |
| es | 442 | 34 | 402 | 5 | 1 |
| vi | 443 | 27 | 414 | 1 | 1 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13)

16 English strings changed after the maintainer approved the list; the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `instantRemove` | Label implies following messages are always removed. | Ask whether to remove following messages when removing a message |
| `pluginImportReasonDeleted` | Bare 'deleted' in 'Skipped: deleted N' reads as if the import deleted something. | no longer exists |
| `subtitlesWarning2` | Blames only the model, but also shows when streaming setting is off. | This feature requires a model with streaming and streaming turned on. |
| `utility.workspaces.folderUndoReason.io` | 'could not be written' is wrong when the failed step was a delete. | a file error occurred |
| `chatImportSwipesNotKept` | Count is dropped swipes, not messages; English says 'for N messages'. | (count: number) => count === 1 ? '1 other swipe was not imported; only the shown reply was kept.' : '${count} other swipes were not imported; only the shown reply was kept.' |
| `help.removePunctuationHypa` | 'punctuation is removed' overstates; only a fixed ASCII set is removed. | If enabled, common punctuation characters are removed before HypaMemory runs. |
| `partialBackupSecondConfirm` | 'only character profile images' contradicts its own lists, which include the database and user, persona, folder and preset images. | Final confirmation: partial backup  This backup saves only essential data and does not save most other assets.  What will be saved: - Database (chat history, characters, modules, plugins, prompts, se... |
| `pluginV2Warning` | Names V2.1 and says it will stop working, but the alert is reachable only for V2. | Plugin V2 is considered unsafe and will stop working in future versions. **Do not use plugins of this version.** If you are the developer of this plugin, update it to V3 as soon as possible. |
| `presetBundleKeysRemoved` | 'were removed from these presets' reads as done at import; actually stripped at export, line shown for every bundle. | Preset bundles exported by the app do not include API keys or endpoint URLs. |
| `restoreOversizedWithInlaysConfirm` | Only the inlay limit is passed but stated as the limit for one asset or inlay. | restoreOversizedWithInlaysConfirm: (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>         '${assetCount === 1 ? '1 asset file' : '${assetC... |
| `rtbRestoreSettingsConfirm` | 'The app reloads afterwards' is not guaranteed. | rtbRestoreSettingsConfirm: (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>         'Restore the settings in this backup? ${fields === 1 ? '1 se... |
| `settingsShellInputSwipeHint` | Hint says a sideways swipe makes a new reply | Swipe a reply sideways to browse alternatives or make a new one |
| `utility.library.skills.deletedName` | 'Deleted library skill' asserts deletion; app only knows the id is absent. | Missing library skill |
| `utility.toolAudit.deletedWorkspace` | 'Deleted workspace' asserts deletion; app only knows no workspace matches the id. | Unknown workspace |
| `utility.toolGrants.deletedWorkspace` | 'Deleted workspace' asserts deletion; app only knows no workspace matches the id. | Unknown workspace |
| `utility.workspaces.folderUndoReason.unknown` | With folderUndoStopped, 'could not be undone (the folder did not answer)' asserts failure although the file may or may not have been written. | the folder did not answer, and the file may or may not have changed |

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `cardUpdate.greetingsWarning` | Accurate enough for the reachable case and part of the documented card-update notice (MC-6968/7355); wording nit only. |
| `cleanUnusedFilesConfirm` | Real hack, but the string is a critical-deletion confirm; rewrite is a rule-based plural cleanup, not a defect. Could branch on count===1, optional follow-up, same fix applies to Node, NoteNode and Done keys. |
| `cleanUnusedFilesConfirmNode` | MC-5631 allows a proper plural branch; wording is otherwise true. Deferred as a shared plural pass together with cleanUnusedFilesNoteNode (en.ts:5196) and cleanUnusedFilesDone (en.ts:5199), outside this batch. |
| `confirm` | Heading use is correct; fix needs a separate OK/Close key and call-site change in PartialEditController (sonnet-coder), not an English text change to this shared key. |
| `deleteFolder` | The follow-up choice states what happens to characters. Only title case differs (MC-5630 normalizes when the area is touched); not a defect. |
| `emotionWarn` | English is accurate for both and does not claim a purpose. Related locale issue for the integrator: ko says 'for chat analysis', which is wrong under Image generation. |
| `hypaV3Modal.keepNewestConfirm` | Real grammar slip for kept=1 only; meaning stays clear. MC-5631 plural rule covers it since the count is at the call site, so the fix is optional. The es text has the same slip for one kept item (Se quedan 1); it stays as it is, with the English (known limitation). |
| `hypaV3Modal.keepNewestUndone` | 'Put back' is a past-tense participle in a terse result line, true after a successful undo. Restored would only be taste. |
| `importTranslationCacheConfirm` | Standard merge wording, not misleading. The consequence (overwrite) is kept and true. |
| `iris.codeRemoved` | 'Removed' is the standard diff-line term, understood in the diff context. Not misleading; changing it would be taste. |
| `modelStatus.redirectedWarning` | The registry is the app's knowledge. Softening would add a hedge the ui-copy rules discourage, and the user-relevant outcome (answers come from the target) is right. |
| `nightlyWarning` | 'Connecting' is a wording nit. The support statement is a maintainer decision, so I propose no text; flagged for the maintainer. |
| `othersUi.editFolderRemoveConfirm` | The comma separates the list's 'and' from the action's 'and'. It is a punctuation choice, not a defect. 'its characters here' is acceptable. |
| `partialBackupFirstConfirm` | Redundancy between two sequential confirms is a design choice, not a false statement. Merging the dialogs would need a call-site change. |
| `partialEdit.deleteNo` | Yes/No answers the adjacent confirm question, which is conventional. Changing the labels to Delete/Cancel is taste and would also affect the shared key set. |
| `partialEdit.deleteYes` | It answers the question directly above it. Wording nit only. |
| `playground.delete` | 'Delete' on a list row of a picked file is a normal, accurate label. The explorer's confirm carries the permanence. A separate key would need a call-site change. |
| `playground.inlayDeleteMultipleConfirm` | A grammar nit in the rare single-item case. The MC-5631 fix is a count function plus a call-site change, which is outside this dispatch, so list it in the PR body. |
| `pluginImportSaveUnconfirmed` | 'Stays in this session' already conveys that persistence is not confirmed. Adding a restart-loss warning would be new help text that the app does not guarantee. |
| `pluginSettingsFile.replaceConfirm` | Plural hack is MC-5631 territory: the caller has count, so a proper branch needs a call-site/key-shape change (sonnet-coder). Over-count after re-plan is not a copy defect. |
| `pluginWarn` | Short static warning that is accurate. Adding named consequences would add new caveat text, which the rules forbid. Wording nit only. |
| `presetRecentlyDeletedHint` | Purge runs at boot and on opening the list; retention is 30 days. The sentence is true as a retention fact, and the reader cannot observe a difference. Rewrites would add timing detail. |
| `removeConfirm` | Pure question across many object kinds; the consequence is carried by the appended suffixes and surrounding text. Making it say Trash would be false for plugins and others. |
| `settingsPage.oobaVersionWarning` | Conventional phrasing in a static advisory; ambiguity at exactly 1.7 is a wording nit. Locales already differ inclusive vs exclusive, which the integrator may align. |
| `settingsShellInputConfirm` | Heading is partial but only a group label with no state or consequence; wording nit. Optional neutral heading 'Confirmations and notices' is a maintainer taste call. |
| `settingsShellInputInstantRemove` | Internal key name only; the visible label 'Ask what to delete' matches the behavior. |
| `settingsShellInputSwipe` | A toggle label is a short name for the gesture; the hint carries the explanation. Fix the hint instead. |
| `settingsShellModesConfirmBody` | Grammar nit in a dialog whose two stated effects are accurate; reads acceptably as a list subject. Optional: 'Show again on Home: ${names}.' |
| `slashConfirmRebuild` | The command exists to rebuild, ChroMemory is on at this point, and a new trace after discard implies a rebuild. The sentence states the existing consequence; keep. Also listed under Needs review; the reason is in that table. |
| `store2ImportIncompleteConfirm` | Same retention claim is used across the import flow as documented behavior; the confirm callsite just doesn't repeat the mechanism. Deleting reassurance is forbidden. |
| `store2ImportUnconfirmed` | The commit flips one key, so either state stands and the earlier data is retained by design. The claim is consistent with that and is the reassurance for an unknown outcome. Keep it. |
| `store2RestoreUnconfirmed` | A restore only repoints the commit key, so both versions persist whichever way the write ended. Critical storage copy, and the distinction is accurate. Keep it. |
| `studioAssetMergeConfirmHit` | This is a wording nit and the list reads as references next to the warning. Naming a unit, such as 'references', would be taste and risks miscounting what is a mixed hit count. Keep it, and flag the missing unit for the... |
| `studioAssetMergeConfirmUnfinished` | Ungrammatical at n = 1, and MC-5631 asks for a proper plural branch where the count is known. The scan result and the lower-bound meaning stay unchanged. |
| `studioAssetRemovedExtras` | A single extra is reachable, which gives '1 extra copies'. The call site has the count, so MC-5631 asks for a plural branch. The meaning and the undo are unchanged. |
| `studioFieldRemovedQuotes` | It is a field name in a history row. The reset case is covered by the creator-notes label of the same step. The remaining ambiguity is a wording nit, so keep it. Also listed under Needs review; the reason is in that table. |
| `studioHistoryAlreadyUndone` | The sentence is true: nothing is written and the history position moves past the step. It is slightly jargon but not false for any caller. Keep it. Also listed under Needs review; the reason is in that table. |
| `studioLoreFolderDeleteConfirm` | Deletion is recorded as a history step with an Undo toast, so the statement is true in the normal case. It is the only reassurance on a destructive confirm that has no title. Keep it. Also listed under Needs review; the reason is in that table. |
| `utility.history.deleteAllConfirm` | Deliberate #1266 T34 rule pinned by a guard test. 'Older backup files keep a copy' is a general statement about files, not a claim one exists. The proposal drops the recovery hint. Also listed under Needs review; the reason is in that table. |
| `utility.history.deleteConfirm` | Same deliberate T34 rule, pinned by an exact-string test. The proposed wording loses the recovery distinction and is taste-level, with churn across tests and seven locales. Also listed under Needs review; the reason is in that table. |
| `studioPresetFolderDeleteConfirm` | Not a defect: the wording is true for 0, 1 and many, and keeps the 'No preset is deleted' distinction. |
| `studioStepPortraitRemove` | Term nit only; both are true and unambiguous, and the history list and toast are different surfaces. Unifying is taste unless the maintainer picks a term. |
| `toolApprovalActionMoveOverwrite` | Convoluted order but true and keeps the irreversible-loss warning; reordering risks weakening a consent string. |
| `utility.workspaces.folderConsentUnwritable` | persisted=false equals store mode 'unwritable' (stored value unreadable, kept), so 'can't be read, none are used' holds on both paths. Proposals lose that or are vaguer. |
| `utility.toolGrants.revokeAllConfirm` | The English is correct and matches the mode name. Any collision with 'tool' is a locale terminology matter (cn, zh-Hant, de), not an English defect. |
| `utility.workspaces.deleteWorkspaceConfirm` | It is a grammar fix to match sibling keys; the ui-copy rules call for a real plural branch where the count is available. The binding note would be a new warning, so it is not added. |
| `utility.workspaces.folderChangeDelete` | It matches the sibling labels and the list's heading gives the past-tense context. A separate key would be a new key and call-site work, so it is not a wording fix. |
| `utility.workspaces.folderUndoChangedDuringUndo` | The count is accurate and the consequence is stated. Naming the file would need a new placeholder and call-site change. The English is effective. |
| `utility.workspaces.folderUndoNothingRestored` | Nothing was restored is the common outcome and is true for every mapped reason. Skip rows follow when files were skipped. Any cause would need new branches, not rewording. |
| `utility.workspaces.folderUndoSkippedTooLarge` | The text is accurate for the call site. The MiB versus MB unit is owned by #2003 and is out of scope here. |
| `utility.workspaces.folderUndoStopped` | The overclaim comes from the shared reason fragment. Fixing folderUndoReason.unknown corrects it while keeping the sentence exact for the five reasons where failure is certain, so this key needs no edit. |
| `utility.workspaces.folderUndoTooLargeToRestore` | The text is accurate. The MiB versus MB unit is owned by #2003. |
| `v2Warning` | The phrase describes the format's status, not the export action. The second sentence states the data risk and the warning is adjacent to the format description. This is a wording nit, so I propose no change. |

## Edited pairs (212)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `aiGenerationWarning` | zh-Hant | Sentence lacks final full stop that English and sibling sentences have (punctuation defect); meaning unchanged. |
| `alerts.mcpWorkspaceStdioConsent` | de | Inconsistent term: sibling mcpStdioConsent in the same consent dialog family says MCP-Werkzeuge, this says MCP-Tools. |
| `backupPresetLocksConfirm` | de | Register fix: 'deiner' (du) in a Sie flow; sibling backup confirms use Ihre. |
| `cardUpdate.greetingsWarning` | cn | Half-width comma in Chinese sentence; cn uses full-width ，. Wording otherwise unchanged. |
| `cardUpdate.greetingsWarning` | zh-Hant | ASCII comma inside Traditional Chinese sentence; use full-width comma. Meaning unchanged. English is mildly unclear but locale matches it. |
| `chatImportSwipesNotKept` | ko | English changed: count is dropped swipes, not messages. 임포트 term kept; singular and plural identical in Korean. |
| `chatImportSwipesNotKept` | ja | English changed: count is dropped swipes, not messages; ja must say N other swipes were not imported. |
| `chatImportSwipesNotKept` | cn | English changed: count is dropped swipes, not messages; new text states that. |
| `chatImportSwipesNotKept` | zh-Hant | English changed: count is dropped swipes, not messages; text must follow new English. |
| `chatImportSwipesNotKept` | de | New English counts dropped swipes, not messages; de rewritten to match, count and plural branch kept. |
| `chatImportSwipesNotKept` | es | New English counts dropped swipes, not messages; locale must say so. Plural forms for 1 and N kept. |
| `chatImportSwipesNotKept` | vi | Follows new English: count is dropped swipes, not messages. Vietnamese has no plural split, so a single template; bare function without key. |
| `chroMemoryLoreRemoved` | zh-Hant | Inconsistent counter: zh-Hant counts Lorebook 條目 with 個 elsewhere (chatShellLoreUsed, studioLoreImported), not 則. |
| `connectionsDeleted` | ko | Inconsistent term/register: neighbouring keys use 지우기/지울까요 and 어요 (connectionsRestored); 삭제됨 breaks it. Meaning and {name} unchanged. Speech level changed from a noun label to the polite form used by... |
| `connectionsKeyNoUndo` | ko | Drops 'changes': Korean says keys cannot be reverted, English says key changes (replace/clear) cannot be undone. |
| `emotionWarn` | ko | Claims 'for chat analysis', but the same key is also shown under Image generation in Studio; English does not state a purpose. |
| `fetchLogConsent` | es | Wrong/inconsistent term: 'complemento' for plugin, while every sibling consent and plugin string in es uses 'plugin'. |
| `folderRemoveConfirm` | de | Inconsistent term: adjacent loreBook label and file convention use hyphenated Lore-Buch; Lorebücher is the only such form here. Sie register kept. |
| `help.removePunctuationHypa` | ko | English changed to 'common punctuation characters'; also aligns 구두점 with label term 문장부호. |
| `help.removePunctuationHypa` | ja | English changed to 'common punctuation characters'; ja must narrow from all 句読点. |
| `help.removePunctuationHypa` | cn | English changed to 'common punctuation characters'; cn must say 常见. |
| `help.removePunctuationHypa` | zh-Hant | English changed to 'common punctuation characters'; locale must narrow the claim. |
| `help.removePunctuationHypa` | de | New English limits removal to common punctuation characters; de must say gängige Satzzeichen. |
| `help.removePunctuationHypa` | es | New English says common punctuation characters, not all punctuation; locale must match. |
| `help.removePunctuationHypa` | vi | English changed to 'common punctuation characters'; vi must narrow the claim to match. |
| `hypaV3DeleteAfter` | cn | Term inconsistency: HypaV3 modal in cn uses 总结 for summaries (noSummariesLabel, deleteAfterConfirmMessage); this label uses 摘要. |
| `hypaV3Modal.bulkApplyConfirm` | zh-Hant | Inconsistent counter: other HypaV3 keys (export, keepNewest, undone) count 摘要 with 份, this one uses 則. |
| `hypaV3Modal.deleteAfterConfirmMessage` | ja | '以降' in Japanese includes the reference item, so it can imply the current summary is deleted; English and button say after this one. |
| `hypaV3Modal.deleteAfterConfirmMessage` | vi | Inconsistent term: 'tóm tắt' dropped 'bản' while sibling keys and the scissors label use 'bản tóm tắt'. |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | es | Register: formal 'Está realmente seguro' in a tú flow; also adds emphasis not in English ('Continue?'). |
| `hypaV3Modal.deleteThisConfirmMessage` | cn | Term inconsistency: 摘要 here but 总结 in neighbouring HypaV3 modal keys (deleteAfterConfirmMessage, categoryDeleteConfirm, tagRemoveConfirm). |
| `hypaV3Modal.keepNewestConfirm` | de | Broken plural: '${kept} bleiben' reads '1 bleiben' when kept is 1; branch to 'bleibt'. Du kept because keepNewestInvalid uses du. |
| `hypaV3Modal.keepNewestUndone` | de | 'zurückgelegt' is an odd literal of 'Put back'; for an undo result 'wiederhergestellt' is the clear term; keeps count branch. |
| `hypaV3Modal.resetConfirmSecondMessage` | es | Register: formal 'Está realmente seguro' in a tú flow; meaning and permanence kept. |
| `inlayPermissionConsent` | zh-Hant | Inconsistent term: file uses 內嵌資源 for inlays (backupNounInlays, inlayExplorer); this string says 內嵌內容. |
| `instantRemove` | ko | English changed to ask whether to remove following messages; also 채팅 replaced by 메시지 like sibling keys. |
| `instantRemove` | ja | English changed: setting only asks whether to remove following messages, not always removes. |
| `instantRemove` | cn | English changed: setting only asks, never auto-removes following messages. |
| `instantRemove` | zh-Hant | English changed to 'Ask whether to remove following messages'; current text implies automatic removal. |
| `instantRemove` | de | New English says the app asks before removing following messages; current de claims they are always removed. |
| `instantRemove` | es | New English says ask first; old text implied automatic removal and had odd Title Case. |
| `instantRemove` | vi | English changed: toggle asks whether to remove following messages; current vi implies automatic removal and is vague. |
| `iris.assistantCloseDiscardConfirm` | de | Register: du in a dialog whose twin iris.closeDiscardConfirm uses Sie; file is dominantly Sie. |
| `iris.assistantResetConfirm` | de | Register: 'Deine' in a confirm whose twin iris.resetConfirm uses Ihre; file is dominantly Sie. |
| `lowLevelAccessConfirm` | ko | Inconsistent term: 컨텐츠 here, but 콘텐츠 everywhere else in ko.ts. Meaning and 임포트 unchanged. |
| `lowLevelAccessConfirm` | es | Punctuation: stray period before lowercase 'lo que' breaks the sentence. Keep capitalized Acceso de Bajo Nivel, as the es file does elsewhere. |
| `mainDomAccessConsent` | zh-Hant | Meaning rule: 'may contain' drops the 'may expose' consequence. Minimal change keeps the clearer app/DOM naming that fit and register objected to losing. |
| `mainDomAccessConsent` | vi | Wrong term for the UI object: 'Tài liệu chính' reads as a file; ko/ja keep Document. Use 'Document chính'. |
| `nightlyWarning` | cn | Heading left in English while body uses 每夜构建版本; untranslated English mixed in. Markdown and bold preserved. |
| `nightlyWarning` | es | 'no admitimos resolverlos' mistranslates 'we do not support'; wrong wording against English meaning. |
| `notCharxWarn` | zh-Hant | Second sentence lacks the closing 。 that English and the first sentence have; punctuation consistency only, meaning unchanged. |
| `notCharxWarn` | es | Lowercase sentence start after period and 'como un formato' are broken grammar; meaning kept, 'activos' matches es term. |
| `partialBackupFirstConfirm` | ko | The emojis and title are not wrong at the call site; keep. Only '최소한의'/'빠르게' (speed claim) is unguaranteed and absent from English, so replace that sentence. |
| `partialBackupFirstConfirm` | cn | Persona icons rendered 用户信息图标; cn term for persona is 人设 (zh-Hant uses 人設頭像). Inconsistent term. |
| `partialBackupSecondConfirm` | ko | English changed 'only character profile images' to 'only essential data'. Only that clause changed; emojis and wording preserved. |
| `partialBackupSecondConfirm` | ja | English changed to 'only essential data'; reuses ja term 必要不可欠なデータ from partialBackupFirstConfirm. Lists unchanged. |
| `partialBackupSecondConfirm` | cn | English changed from profile images only to essential data; also persona term 人设 per locale. |
| `partialBackupSecondConfirm` | zh-Hant | English changed to 'only essential data'; matches 必要資料 in the first confirm. Rest unchanged. |
| `partialBackupSecondConfirm` | de | Follows new English 'only essential data'; partialBackupFirstConfirm in de already says 'die wichtigsten Daten', so same term used. Lists unchanged. |
| `partialBackupSecondConfirm` | es | New English replaces 'only character profile images' with 'only essential data'; rest of text unchanged. |
| `partialBackupSecondConfirm` | vi | English changed: 'only character profile images' now 'only essential data'; vi opening sentence must follow, rest unchanged. |
| `partialEdit.deleteModalTitle` | es | MC-5630 sentence case; Spanish does not title-case headings and most es titles use sentence case. Sibling titles in block are normalized by their own records. |
| `partialEdit.deleteModalTitle` | vi | MC-5630 sentence case; mid-phrase capital 'Xóa' is inconsistent with the rest of vi titles. Meaning unchanged. |
| `pluginImportReasonDeleted` | ko | Follows new English 'no longer exists'; keeps the was-there-before sense and avoids 삭제됨 implying the import deleted something. Matches neighbouring '...없음' reasons. |
| `pluginImportReasonDeleted` | ja | Follows new English 'no longer exists'; 既に keeps 'no longer'; ません ending matches sibling ja reasons (見つかりません). |
| `pluginImportReasonDeleted` | cn | English changed to 'no longer exists'; avoids implying the import deleted something. |
| `pluginImportReasonDeleted` | zh-Hant | English changed to 'no longer exists'; 已刪除 can read as the import deleting something. |
| `pluginImportReasonDeleted` | de | New English 'no longer exists' (target already gone); 'gelöscht' still reads as the import deleting something. |
| `pluginImportReasonDeleted` | es | New English 'no longer exists' (target already gone); bare 'eliminado' read as the import deleting something. |
| `pluginImportReasonDeleted` | vi | English changed to 'no longer exists'; bare 'đã xóa' reads as the import deleting something. |
| `pluginV2Warning` | ko | English changed to name V2 only; V2.1 removed. Rest and bold markup unchanged. |
| `pluginV2Warning` | ja | English changed to name only V2 and 'plugins of this version'; V2.1 removed. |
| `pluginV2Warning` | cn | English changed: V2.1 dropped, 'plugins of this version'. |
| `pluginV2Warning` | zh-Hant | English changed: V2 only, no V2.1; also adds missing closing period. |
| `pluginV2Warning` | de | New English names only V2 and drops V2.1; de must match. Sie register kept. |
| `pluginV2Warning` | es | New English drops V2.1 and uses singular V2; locale must match. Markdown bold and tú register kept. |
| `pluginV2Warning` | vi | English changed: V2.1 removed, bold line now 'plugins of this version'; vi must match. |
| `pluginVersionWarn` | ja | Placeholder is replaced with 'API V1'/'API V2.1'/'API V3', so 'バージョン{{...}}' renders as 'バージョンAPI V1': broken composition. Drop the prefix. |
| `pluginVersionWarn` | zh-Hant | Missing closing 。 at end of final sentence; otherwise faithful with both placeholders kept. |
| `pluginVersionWarn` | de | de 'Dies ist Version {{plugin_version}}' misparses values like 'API V1' and changes the sentence; restore English meaning (plugin uses X, incompatible). |
| `pluginWarn` | cn | Stray leading '但' (but) has no English counterpart; it is a standalone sentence, so it mistranslates. |
| `pluginWarn` | zh-Hant | Adds unrequested '安全' qualifier not in English and lacks closing 。; align with 'problems'. |
| `pluginWarn` | de | de says 'unbekannter Herkunft' and adds harmful code clause, drifting from English 'malicious plugins can cause problems'; also lacks final period. |
| `pluginWarn` | vi | Current text is garbled (plugins cause problems when installing) and does not match English meaning. |
| `presetBundleKeysRemoved` | ko | English changed to a statement about exported bundles, not removal at import. 묶음 chosen for bundle; no existing ko term. |
| `presetBundleKeysRemoved` | ja | English changed: keys are excluded at export, not removed at import; ja past-tense 削除しました is now wrong. |
| `presetBundleKeysRemoved` | cn | English changed: keys are omitted at export, not removed at import. |
| `presetBundleKeysRemoved` | zh-Hant | English changed to a statement about exported bundles; current past-tense 'removed' no longer matches. |
| `presetBundleKeysRemoved` | de | New English states exported bundles never include keys or URLs; current de claims removal at import. Preset terminology kept. |
| `presetBundleKeysRemoved` | es | New English states export-time exclusion, not removal at import; 'preajustes' matches dialog siblings. |
| `presetBundleKeysRemoved` | vi | English changed: bundles exported by the app never contain keys; current past-tense 'đã bị xóa' claims removal. Keeps dialog term 'bộ cài đặt sẵn'. |
| `remove` | vi | Wrong term: 'Di dời' means relocate; generic remove elsewhere in vi is 'Xóa'. |
| `removeCharacter` | vi | Wrong term: 'ký tự' means text character; vi uses 'nhân vật' for a character. |
| `removeConfirm` | vi | Name is concatenated directly (characters.ts:1402); en and sibling locales end with a trailing space, vi lacks it. Exactly one trailing space. |
| `removeConfirm2` | cn | Broken markup: ask dialog renders msg as plain text (displayAlertText), so **真的** shows literal asterisks; en and zh-Hant have none. |
| `removeConfirm2` | vi | Inconsistent term 'loại bỏ' versus 'xóa', and missing trailing space before the appended name. |
| `removeGroup` | zh-Hant | Inconsistent term: same button as removeCharacter (移除角色) but uses 刪除; align to 移除. |
| `restoreOversizedWithInlaysConfirm` | ko | New English drops the MB number; ko must say the size limit without it. Signature, plural-free counts and lists kept. |
| `restoreOversizedWithInlaysConfirm` | ja | New English drops the MB figure (single limit not valid for both); ja must drop it too. Signature kept. |
| `restoreOversizedWithInlaysConfirm` | cn | English no longer states the numeric limit; locale must drop the MB figure. limitBytes stays in the signature, unused. |
| `restoreOversizedWithInlaysConfirm` | zh-Hant | New English drops the numeric limit; remove the MB figure, keep signature and all other interpolations. |
| `restoreOversizedWithInlaysConfirm` | de | New English drops the MB figure; de must no longer state a number. Signature and all interpolations kept. |
| `restoreOversizedWithInlaysConfirm` | es | New English drops the numeric limit; locale must say 'the size this server accepts'. Interpolation of limitBytes removed from text, parameter kept. |
| `restoreOversizedWithInlaysConfirm` | vi | New English drops the MB figure (single inlay limit was wrong for assets); vi must say 'the size the server accepts'. limitBytes stays in signature. |
| `rtbExportConversationsConfirm` | de | Broken agreement: for count 1 the shared 'konnten' stays plural after 'Unterhaltung'. Move konnte/konnten into branches, as settingsShellDataLeaveOutConversations already does. |
| `rtbRestoreSettingsConfirm` | ko | New English: reload happens once settings are saved, not unconditionally; ko ending must say so. |
| `rtbRestoreSettingsConfirm` | ja | New English: reload happens once settings are saved; ja still says unconditional 'afterwards'. |
| `rtbRestoreSettingsConfirm` | cn | New English ties reload to settings being saved; only the final sentence changes. |
| `rtbRestoreSettingsConfirm` | zh-Hant | New English ties reload to settings being saved; current text promises reload unconditionally. |
| `rtbRestoreSettingsConfirm` | de | New English makes the reload conditional on saving the settings; de still promises an unconditional reload. |
| `rtbRestoreSettingsConfirm` | es | New English ties reload to settings being saved; current 'Después la aplicación se recarga' still promises an unconditional reload. |
| `rtbRestoreSettingsConfirm` | vi | New English: reload happens once settings are saved, not unconditionally; vi 'Sau đó ứng dụng sẽ tải lại' must follow. |
| `settingsShellInputSwipeHint` | ko | New English adds browsing alternatives before making a new reply; ko only says regenerate. |
| `settingsShellInputSwipeHint` | ja | Follows new English (browse alternatives or make new); ja omitted browsing. Adopt verifiers' 表示する since 切り替える is ungrammatical here. |
| `settingsShellInputSwipeHint` | cn | New English adds browsing alternatives; locale must say both. |
| `settingsShellInputSwipeHint` | zh-Hant | New English adds browsing alternatives; current text says only that a swipe generates a new reply. |
| `settingsShellInputSwipeHint` | de | New English adds browsing alternatives; de must say it. English changed, so the string is written in Sie, the file's majority register (Gate 2). |
| `settingsShellInputSwipeHint` | es | New English adds browsing alternatives; current text says only 'crear otra'. Matches new meaning, tú register kept. |
| `settingsShellInputSwipeHint` | vi | New English adds browsing alternatives; vi only says it creates a new reply, so it must now say both. |
| `settingsShellModesConfirmBody` | de | Number agreement: singular 'wird' after a multi-name list is wrong. Adopt the verifier's revise: verb before the colon list, both effects and interpolation kept. |
| `settingsShellModesConfirmBody` | es | The names list is joined with commas, so a singular verb after it is wrong for two or more modes; the colon form works for any count, as in the German string (Gate 2). |
| `slashConfirmRebuild` | ja | Half-width '? ' is inconsistent with the file's full-width ？ (the full-width mark is the file's usual form); wording otherwise kept. |
| `slashConfirmRebuild` | cn | Half-width '?' directly after Chinese text without space is broken punctuation; cn uses full-width ？ elsewhere. English rebuild promise is also unguaranteed. |
| `slashConfirmRebuild` | zh-Hant | Half-width question mark after Chinese text is inconsistent with locale's full-width punctuation. |
| `studioAssetMergeConfirmUnfinished` | de | Plural form rule: n is hits.length and can be 1, giving 'mindestens 1 Charaktere'. Singular branch added; 0 and 2+ stay plural. |
| `studioAssetMergeConfirmUnfinished` | es | Plural form: n of 1 reads 'al menos 1 personajes'; MC-5631 proper plural branch where call site has the count. |
| `studioAssetRemovedExtras` | de | Plural logic (MC-5631): n=1 read '1 überzählige Kopien'; count is available at the call site. |
| `studioAssetRemovedExtras` | es | Plural form: n = 1 reads '1 copias sobrantes'; MC-5631 proper plural branch. |
| `studioHistoryAlreadyUndone` | de | 'Rückgängig ist darüber hinausgegangen' is unidiomatic for 'Undo moved past it'; clearer wording keeps the skip meaning. The English wording of this key is still open (the ja pair waits for it); this... |
| `studioRiskyAskEscape` | ja | Inconsistent terminal punctuation: 93 ja strings use full-width ？, only 3 use ASCII ?. Wording unchanged. |
| `studioRiskyAskEscape` | cn | Term mismatch: the flag label is 转义输出 (escapeOutput); also ASCII ? replaced by full-width ？ as in sibling dialog titles. |
| `studioRiskyAskEscape` | zh-Hant | Wrong term order: the locale's escapeOutput label is 跳脫輸出; also half-width ? where the file uses full-width ？. |
| `studioRiskyAskEscape` | de | Wrong/inconsistent term: switch label is language.escapeOutput 'Ausgabe maskieren', not 'Ausgabe-Escape'. |
| `studioRiskyAskLow` | ko | Inconsistent term: 낮은 수준 접근 here, but 저수준 접근 in the lowLevelAccess label and studioModAdvLowLevelAskTitle. |
| `studioRiskyAskLow` | ja | Inconsistent punctuation: sibling studioModAdvLowLevelAskTitle uses full-width ？. Wording unchanged. |
| `studioRiskyAskLow` | cn | Inconsistent term: locale uses 低层级访问 for Low Level Access (lowLevelAccess label, studioModAdvLowLevelAskTitle); also full-width punctuation. |
| `studioRiskyAskLow` | zh-Hant | Punctuation consistency with studioModAdvLowLevelAskTitle full-width ？. Term unchanged. |
| `studioRiskyAskUtility` | ja | Inconsistent punctuation: ja convention is full-width ？ (93 vs 3). Wording unchanged. |
| `studioRiskyAskUtility` | cn | Punctuation consistency: sibling dialog title studioModAdvLowLevelAskTitle uses full-width ？. Term unchanged. |
| `studioRiskyAskUtility` | zh-Hant | Inconsistent term: the locale's utilityBot label is 工具型 Bot, not 工具機器人; half-width ? fixed to ？. |
| `studioRiskyAskUtility` | de | Inconsistent term: switch label is language.utilityBot 'Dienstbot', not 'Utility-Bot'. |
| `studioRiskyEscapeExplain` | cn | cn prose uses full-width commas (925 vs 29 ASCII between Hanzi). Meaning and {{…}} token unchanged. |
| `studioRiskyEscapeExplain` | zh-Hant | zh-Hant prose uses full-width commas (940 vs 29 ASCII). Meaning and {{…}} token unchanged. |
| `studioRiskyLowConsequence` | cn | Register: surrounding Studio strings (studioModAdvLowLevelAskBody, studioScriptsImportAskBody) use 您, not 你. |
| `studioRiskyLowConsequence` | zh-Hant | Register: 你 in a consent dialog whose siblings (studioModAdvLowLevelAskBody, lowLevelAccessConfirm) and the file mostly use 您. |
| `studioStepAssetDeleteMany` | de | Plural form: n=1 renders '1 Assets'; English handles singular and the count can be 1. |
| `studioStepAssetDeleteMany` | es | Plural form: n=1 renders ungrammatical 'Se eliminaron 1 recursos'; English branches on n===1 and es sibling RemoveExtras does too. |
| `subtitlesWarning2` | ko | New English names both requirements: streaming-capable model and streaming turned on; ko mentions only the model. |
| `subtitlesWarning2` | ja | New English also requires streaming turned on; ja names only the model. |
| `subtitlesWarning2` | cn | New English adds the streaming-enabled requirement; locale omitted it. |
| `subtitlesWarning2` | zh-Hant | New English adds the requirement that streaming be turned on; current text names only the model. |
| `subtitlesWarning2` | de | New English names streaming being turned on as a second requirement; de only mentions the model. Keeps Sie like subtitlesWarning1. |
| `subtitlesWarning2` | es | New English adds that streaming must be turned on; current text blames only the model. Keeps tú register and 'transmisión' term. |
| `subtitlesWarning2` | vi | New English adds that streaming must also be turned on; vi names only the model capability. |
| `themePackRiskConfirm` | zh-Hant | Nonstandard term 已當住 for a frozen app; zh-Hant elsewhere uses 沒有回應 for unresponsive. Term fix only. |
| `tokenWarning` | es | Broken capitalization: second sentence starts lowercase after a period. |
| `toolApprovalNoUndo` | es | Current text says the file cannot be undone, not that no undo is kept; meaning differs from English. |
| `triggerSwitchWarn` | cn | Inconsistent term: 触发 used for trigger, but cn uses 触发器 everywhere else; meaning and consequence unchanged. |
| `triggerSwitchWarn` | es | Broken capitalization: question after a period starts lowercase; consequence unchanged. |
| `triggerV1Warning` | es | Broken capitalization: second sentence starts lowercase after a period. |
| `utility.library.page.deleteConfirm` | ko | Broken particle: fixed 을 after a variable name; locale convention is 을(를). Meaning, interpolations and newlines unchanged. |
| `utility.library.skills.deletedName` | ko | New English is 'Missing library skill'; ko asserts deletion. Parallels sibling 읽을 수 없는 라이브러리 스킬. |
| `utility.library.skills.deletedName` | ja | English now 'Missing library skill'; ja asserts deletion. 見つからない matches ja state label 見つかりません. |
| `utility.library.skills.deletedName` | cn | New English is 'Missing library skill'; cn state label is already 缺失. |
| `utility.library.skills.deletedName` | zh-Hant | New English is 'Missing library skill'; align with state label 遺失 and drop the deletion claim. |
| `utility.library.skills.deletedName` | de | New English says 'Missing'; de 'Gelöschter' asserts deletion. Parallels sibling 'Nicht lesbarer Bibliotheks-Skill'. |
| `utility.library.skills.deletedName` | es | New English 'Missing library skill'; current asserts deletion. Matches es state label 'Falta' (skills.state.missing). |
| `utility.library.skills.deletedName` | vi | New English 'Missing library skill' replaces asserted deletion; vi 'đã bị xóa' must match, and 'Bị thiếu' is the sibling state label. |
| `utility.slash.skillChipRemove` | ja | Chip only unpins the skill; 削除 claims deletion. 外す matches the locale's unbind wording (フォルダを外す). |
| `utility.toolAudit.deletedWorkspace` | ko | New English is 'Unknown workspace'; ko asserts deletion. Same-English toolGrants.deletedWorkspace in ko (duplicate at ko.ts ~6800) needs the same text. |
| `utility.toolAudit.deletedWorkspace` | ja | English now 'Unknown workspace'; ja asserts deletion. Matches ja 不明な usage. |
| `utility.toolAudit.deletedWorkspace` | cn | New English is Unknown workspace; same wording as utility.toolGrants.deletedWorkspace, which shares the English (Gate 2). |
| `utility.toolAudit.deletedWorkspace` | zh-Hant | New English is 'Unknown workspace'; drop the deletion claim; 未知 is used elsewhere in this locale. |
| `utility.toolAudit.deletedWorkspace` | de | New English says 'Unknown workspace'; de 'Gelöschter' asserts deletion. Same English also in de.ts line 6829 (toolGrants), outside this assignment. |
| `utility.toolAudit.deletedWorkspace` | es | New English 'Unknown workspace'; current asserts deletion. Applies to es.ts toolAudit block (second occurrence, toolGrants is a separate key). |
| `utility.toolAudit.deletedWorkspace` | vi | New English 'Unknown workspace' replaces asserted deletion; vi 'đã xóa' must change. |
| `utility.toolGrants.deletedWorkspace` | ko | New English 'Unknown workspace'; old text asserted deletion the app cannot know. |
| `utility.toolGrants.deletedWorkspace` | ja | English changed to 'Unknown workspace'; current text still asserts deletion. |
| `utility.toolGrants.deletedWorkspace` | cn | English changed to 'Unknown workspace'; current text still asserts deletion. |
| `utility.toolGrants.deletedWorkspace` | zh-Hant | English changed to 'Unknown workspace'; current text still asserts deletion. Terminology 工作區 matches the locale. |
| `utility.toolGrants.deletedWorkspace` | de | New English says Unknown workspace; current text asserts deletion (meaning mismatch). |
| `utility.toolGrants.deletedWorkspace` | es | English changed to 'Unknown workspace'; es must say the same, no deletion claim. |
| `utility.toolGrants.deletedWorkspace` | vi | English changed to 'Unknown workspace'; current vi still asserts deletion. |
| `utility.toolGrants.removedServer` | ko | Inconsistent term: ko servers section uses 제거 (서버를 제거했습니다), and English says Removed, but this says 삭제된. |
| `utility.toolGrants.removedServer` | de | Wrong term: 'Entfernter Server' reads as 'remote server' in German, not a removed record. |
| `utility.toolGrants.revokeAllConfirm` | cn | In cn the feature name Utility is 工具, the same word as tool, so a subject there misreads; the sentence is written without a subject so it does not say that each tool asks (Gate 2). |
| `utility.toolGrants.revokeAllConfirm` | zh-Hant | Utility is 工具 in zh-Hant too, the same word as tool, so a subject misreads; the sentence is written without a subject so it does not say that each tool asks (Gate 2). |
| `utility.workspaces.deleteFileConfirm` | vi | 'Việc này là cuối cùng' is a calque of 'final'; library delete confirm uses 'vĩnh viễn'. Term consistency. |
| `utility.workspaces.deleteWorkspaceConfirm` | de | Broken plural form: 'seine 1 Dateien' when files is 1; fix needs a plural test per MC-5631. |
| `utility.workspaces.deleteWorkspaceConfirm` | es | Plural form: 'sus 1 archivos' is wrong for 1. Locale-fixable with a singular branch, no English change needed. |
| `utility.workspaces.deleteWorkspaceConfirm` | vi | 'cuối cùng' calque of 'final'; use 'vĩnh viễn' like the library delete confirm. No plural issue in vi. |
| `utility.workspaces.folderUndoOf` | ja | Inconsistent term: locale's undo is 元に戻す, and 取り消し means revoke elsewhere; row records a past undo. |
| `utility.workspaces.folderUndoOf` | cn | Meaning: imperative '撤销 {name}' reads as the Undo command beside the Undo button; row records a past undo. |
| `utility.workspaces.folderUndoOf` | zh-Hant | Locale reads as imperative 'Undo {name}' on a history row; English 'Undo of {name}' names a past undo. |
| `utility.workspaces.folderUndoOf` | es | 'Deshacer {name}' reads as the Undo command, but this row records a past undo; match 'Deshecho' used in the log. |
| `utility.workspaces.folderUndoOf` | vi | Meaning: 'Hoàn tác {name}' reads as the Undo command beside the Undo button; row records a past undo. |
| `utility.workspaces.folderUndoReason.io` | ko | New English 'a file error occurred'; old 쓰지 못함 was wrong when a delete failed. Fragment form kept. |
| `utility.workspaces.folderUndoReason.io` | ja | English now 'a file error occurred'; old text says write failed, wrong for delete. Fits the folderUndoStopped parentheses. |
| `utility.workspaces.folderUndoReason.io` | cn | English changed to 'a file error occurred'; current '无法写入' wrongly implies a write. |
| `utility.workspaces.folderUndoReason.io` | zh-Hant | English changed to 'a file error occurred'; old text said write failure, wrong for a failed delete. |
| `utility.workspaces.folderUndoReason.io` | de | New English says a file error occurred; current says could not be written (meaning mismatch). Fits 'gestoppt (reason)' fragment. |
| `utility.workspaces.folderUndoReason.io` | es | English changed to 'a file error occurred'; es must match, covering delete failures too. |
| `utility.workspaces.folderUndoReason.io` | vi | English changed to 'a file error occurred'; current 'không thể ghi' no longer matches. |
| `utility.workspaces.folderUndoReason.unknown` | ko | New English adds that the file may or may not have changed; old text omitted this uncertainty. |
| `utility.workspaces.folderUndoReason.unknown` | ja | English now adds that the file may or may not have changed; current text omits that uncertainty. |
| `utility.workspaces.folderUndoReason.unknown` | cn | English now adds that the file may or may not have changed; current text omits it. |
| `utility.workspaces.folderUndoReason.unknown` | zh-Hant | English changed; must add that the file may or may not have changed. Fits inside the parenthetical in folderUndoStopped. |
| `utility.workspaces.folderUndoReason.unknown` | de | Follow new English: add the file-state uncertainty both ways; 'möglicherweise geändert' alone drops the 'may not have changed' half. Fragment fits folderUndoStopped parentheses. |
| `utility.workspaces.folderUndoReason.unknown` | es | English changed to add that the file may or may not have changed; es must carry the uncertainty. |
| `utility.workspaces.folderUndoReason.unknown` | vi | English changed to add that the file may or may not have changed; current text lacks it. |
| `v2Warning` | zh-Hant | Sentence lacks closing 。 unlike the English and cn sibling; punctuation consistency only, meaning unchanged. |
| `v2Warning` | es | Broken sentence: lowercase 'puede' after a period and capitalized 'La' after a colon; same meaning as English. |

## Korean for maintainer review (24)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved.

| Key | Before | After |
|---|---|---|
| `chatImportSwipesNotKept` | (count) => '메시지 ${count}개는 표시된 답변만 유지했으며, 나머지 스와이프는 임포트하지 않았습니다.' | (count) => '다른 스와이프 ${count}개는 임포트되지 않았으며, 표시된 답변만 유지했습니다.' |
| `connectionsDeleted` | 연결 삭제됨: {name} | 연결을 지웠어요: {name} |
| `connectionsKeyNoUndo` | 키는 되돌릴 수 없어요 | 키 변경은 되돌릴 수 없어요 |
| `emotionWarn` | 채팅 분석에는 보조 모델을 사용합니다. | 보조 모델을 사용합니다. |
| `help.removePunctuationHypa` | 활성화되면 HypaMemory를 실행하기 전에 구두점을 제거합니다. | 활성화되면 HypaMemory를 실행하기 전에 일반적인 문장부호를 제거합니다. |
| `instantRemove` | 삭제 시 그 이후 채팅 삭제 | 메시지를 삭제할 때 이후 메시지도 삭제할지 묻기 |
| `lowLevelAccessConfirm` | 이 컨텐츠는 저수준 접근을 사용합니다. 이는 이 컨텐츠가 AI 모델과 당신의 저장소에 직접 접근할 수 있음을 의미합니다. 이 컨텐츠를 정말로 임포트하시겠습니까? | 이 콘텐츠는 저수준 접근을 사용합니다. 이는 이 콘텐츠가 AI 모델과 당신의 저장소에 직접 접근할 수 있음을 의미합니다. 이 콘텐츠를 정말로 임포트하시겠습니까? |
| `partialBackupFirstConfirm` | ⚠️ 경고: 부분 로컬 백업 ⚠️  이 백업은 최소한의 필수 정보만 빠르게 저장하는 기능입니다.  포함되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - 캐릭터 프로필 아이콘 (메인 이미지) - 사용자 아이콘... | ⚠️ 경고: 부분 로컬 백업 ⚠️  이 백업은 필수 데이터만 저장합니다.  포함되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - 캐릭터 프로필 아이콘 (메인 이미지) - 사용자 아이콘 및 커스텀 배경 - 페... |
| `partialBackupSecondConfirm` | ⚠️⚠️ 최종 경고 ⚠️⚠️  이 백업은 캐릭터의 프로필 이미지만 저장하며, 나머지 대부분의 에셋은 저장하지 않습니다!  저장되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - 캐릭터 프로필 아이콘 (메인 이... | ⚠️⚠️ 최종 경고 ⚠️⚠️  이 백업은 필수 데이터만 저장하며, 나머지 대부분의 에셋은 저장하지 않습니다!  저장되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - 캐릭터 프로필 아이콘 (메인 이미지) - ... |
| `pluginImportReasonDeleted` | 삭제됨 | 더 이상 존재하지 않음 |
| `pluginV2Warning` | 플러그인 V2 및 V2.1은 안전하지 않은 것으로 간주되며 향후 버전에서 작동이 중단됩니다. **이 버전의 플러그인은 사용하지 마세요.** 만약 이 플러그인의 개발자라면, 가능한 한 빨리 V3로 업데이트해주세요. | 플러그인 V2는 안전하지 않은 것으로 간주되며 향후 버전에서 작동이 중단됩니다. **이 버전의 플러그인은 사용하지 마세요.** 만약 이 플러그인의 개발자라면, 가능한 한 빨리 V3로 업데이트해주세요. |
| `presetBundleKeysRemoved` | 이 프리셋에서 API 키와 엔드포인트 URL을 제거했습니다. | 앱에서 내보낸 프리셋 묶음에는 API 키와 엔드포인트 URL이 포함되지 않습니다. |
| `restoreOversizedWithInlaysConfirm` | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '이 백업에는 이 서버가 에셋 또는 인레이 하나당 받을 수 있는 ${Math.floor(limitBytes / (1024 * 1024)... | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) =>         '이 백업의 에셋 파일 ${assetCount}개와 인레이(채팅 이미지, 영상, 오디오, 서명) ${inlayCount}... |
| `rtbRestoreSettingsConfirm` | (fields, presets, memoryPresets, translatorPresets, dropped) => '이 백업의 설정을 복원할까요? 설정 ${fields}개, 봇 프리셋 ${presets}개, 메모리 프리셋 ${memoryPresets... | (fields, presets, memoryPresets, translatorPresets, dropped) =>         '이 백업의 설정을 복원할까요? 설정 ${fields}개, 봇 프리셋 ${presets}개, 메모리 프리셋 ${memor... |
| `settingsShellInputSwipeHint` | 답을 옆으로 밀어 다시 만들어요 | 답을 옆으로 밀어 다른 답을 보거나 새로 만들어요 |
| `studioRiskyAskLow` | 낮은 수준 접근을 켤까요? | 저수준 접근을 켤까요? |
| `subtitlesWarning2` | 이 기능을 사용하려면 스트리밍 기능을 지원하는 모델을 사용해야 합니다. | 이 기능을 사용하려면 스트리밍을 지원하는 모델을 사용하고 스트리밍을 켜야 합니다. |
| `utility.library.page.deleteConfirm` | (name, referencing) => referencing === ''                     ? '스킬 "${name}"을 라이브러리에서 삭제할까요? 삭제하면 되돌릴 수 없습니다.'                     : '스킬 "... | (name, referencing) => referencing === ''                     ? '스킬 "${name}"을(를) 라이브러리에서 삭제할까요? 삭제하면 되돌릴 수 없습니다.'                     : '스... |
| `utility.library.skills.deletedName` | 삭제된 라이브러리 스킬 | 찾을 수 없는 라이브러리 스킬 |
| `utility.toolAudit.deletedWorkspace` | 삭제된 워크스페이스 | 알 수 없는 워크스페이스 |
| `utility.toolGrants.deletedWorkspace` | 삭제된 워크스페이스 | 알 수 없는 워크스페이스 |
| `utility.toolGrants.removedServer` | 삭제된 서버 | 제거된 서버 |
| `utility.workspaces.folderUndoReason.io` | 쓰지 못함 | 파일 오류가 발생함 |
| `utility.workspaces.folderUndoReason.unknown` | 폴더가 응답하지 않음 | 폴더가 응답하지 않았으며 파일이 변경되었을 수도, 변경되지 않았을 수도 있음 |

## Register edits (9)

German: the file is dominantly Sie (heuristic word-marker count per line of de.ts at base 54f1d03e6: 636 lines with only Sie markers, 93 with only du markers, 8 with both; method in the Process disclosure). The maintainer approved converting the six du strings whose neighbours in the same dialog use Sie and leaving the other du areas for a dedicated ticket. Other locales: within-flow consistency only.

| Key | Locale | Reason |
|---|---|---|
| `backupPresetLocksConfirm` | de | Register fix: 'deiner' (du) in a Sie flow; sibling backup confirms use Ihre. |
| `connectionsDeleted` | ko | Inconsistent term/register: neighbouring keys use 지우기/지울까요 and 어요 (connectionsRestored); 삭제됨 breaks it. Meaning and {name} unchanged. Speech level changed from a noun label to the polite form used by... |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | es | Register: formal 'Está realmente seguro' in a tú flow; also adds emphasis not in English ('Continue?'). |
| `hypaV3Modal.resetConfirmSecondMessage` | es | Register: formal 'Está realmente seguro' in a tú flow; meaning and permanence kept. |
| `iris.assistantCloseDiscardConfirm` | de | Register: du in a dialog whose twin iris.closeDiscardConfirm uses Sie; file is dominantly Sie. |
| `iris.assistantResetConfirm` | de | Register: 'Deine' in a confirm whose twin iris.resetConfirm uses Ihre; file is dominantly Sie. |
| `settingsShellInputSwipeHint` | de | New English adds browsing alternatives; de must say it. English changed, so the string is written in Sie, the file's majority register (Gate 2). |
| `studioRiskyLowConsequence` | cn | Register: surrounding Studio strings (studioModAdvLowLevelAskBody, studioScriptsImportAskBody) use 您, not 你. |
| `studioRiskyLowConsequence` | zh-Hant | Register: 你 in a consent dialog whose siblings (studioModAdvLowLevelAskBody, lowLevelAccessConfirm) and the file mostly use 您. |

## Needs review (18)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

Follow-up (2026-12-13): after this page was written the maintainer approved some of the pending fixes; the rest stay reported only. `utility.history.deleteConfirm`, `utility.history.deleteAllConfirm`, `studioFieldRemovedQuotes`, `SwipeRegenerate`, `removePunctuationHypa`, `removeIncompleteResponse` are applied in [the follow-up page](ui-copy-coverage-b2.md). `slashConfirmRebuild`, `studioHistoryAlreadyUndone` were read against the call site there and stay as written. The rows below are the state of this page when it was written.

| Key | Locale | Reason |
|---|---|---|
| `SwipeRegenerate` | cn | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `SwipeRegenerate` | de | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `SwipeRegenerate` | es | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `SwipeRegenerate` | vi | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `pluginsPage.slowWarning` | de | Uses du, but every pluginsPage sibling (numberInvalid, warning, exportWarn, nameMismatch) also uses du while the file is mostly Sie. Register choice for the maintainer; text matches English. |
| `pluginsPage.warning` | de | Uses du ('Installiere', 'vertraust'), consistent with the du pluginsPage screen but not the Sie-dominant file; not auto-changed. Meaning matches English. |
| `removeIncompleteResponse` | ko | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `removePunctuationHypa` | cn | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `slashConfirmRebuild` | es | es matches English; English promises a rebuild on the next reply that commandShortcuts.ts:227 does not guarantee. Fix English first. |
| `studioFieldRemovedQuotes` | es | Label states 'ocultas' as a state, but history step may re-show the notes; direction-neutral English needed first. |
| `studioHistoryAlreadyUndone` | ja | English 'Undo moved past it' is ambiguous and can overstate on the asset toast path; ja mirrors it. |
| `studioLoreFolderDeleteConfirm` | de | Uses du ('Du kannst'); neighbouring Studio keys (studioScriptsModeAskBody, studioLoreTestScope) also use du in a Sie file; flow register is a product call. |
| `utility.history.deleteAllConfirm` | ja | English asserts older backups keep a copy, which the app does not verify; ja mirrors it. English fix needed first. |
| `utility.history.deleteAllConfirm` | zh-Hant | English states older backups keep a copy as fact; app does not verify a backup exists. English source issue, locale mirrors it. |
| `utility.history.deleteAllConfirm` | es | es mirrors English, which states backup copies exist as fact; the app does not verify a backup. English must be settled first. |
| `utility.history.deleteConfirm` | ja | English presumes a prior backup exists, unverified by the app; ja mirrors it. English fix needed first. |
| `utility.history.deleteConfirm` | zh-Hant | English presumes an earlier backup exists, unverified by the app; zh-Hant mirrors it. Fix English first. |
| `utility.history.deleteConfirm` | es | es mirrors English presumption that an older backup exists; app does not check. English must be settled first. |

## No call site

Not edited (MC-5632); candidates for the dead-key ticket #1048. Rechecked by hand against the aliasing patterns that make a tracer miss a key.

- `hotkeyDesc.remove`

## Scope note

The class is assigned by key name, so a key can enter it without being confirmation or destructive-action text. Settings labels that did, with no maintainer-approved English change behind them, are not edited and are listed under Needs review for the settings-label pass (class E6): `SwipeRegenerate` (cn, de, es, vi; "wipe" in "Swipe"), `removePunctuationHypa` (cn) and `removeIncompleteResponse` (ko). `instantRemove` (a setting label) and `help.removePunctuationHypa` (help text, class E7) are edited because the maintainer approved their English change; all other help text and settings labels are untouched.

No test pins any of the 16 old English strings.

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of a Workflow run, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the diff check and the test runs were scripts, not agents. The independent Gate 2 review of this PR was a registered dispatch.
- Measured subagent token use for the whole round to date (all classes, reported once per PR, not split by class): E4+E5 pilot 28 agents, 1.77M; E3 first pass 140 agents, 11.28M; E2 first pass 142 agents, 11.30M; English-defect proposals 77 agents, 3.49M; follow-up pass 105 agents, 5.47M; a targeted re-judge of 77 refusal pairs that the first passes had marked as having no call site 9 agents, 0.44M. Total 501 agents, 33.75M subagent tokens. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string: counted per line of each file at base 54f1d03e6, `de.ts` has 636 lines with only Sie markers (Sie, Ihr and its forms), 93 with only du markers (du, dein and its forms, dich, dir) and 8 with both; `cn.ts` has 229 lines containing 您 and 112 containing 你; `zh-Hant.ts` has 241 containing 您 and 82 containing 你. The maintainer approved converting six German du strings (chatShellFlipRefusedDraft, backupPresetLocksConfirm, iris.assistantCloseDiscardConfirm, iris.assistantResetConfirm, onboarding.hideUnusedHintStories, onboarding.hideUnusedHintTools), spread over the three PRs of this round; this page's "Register edits" table lists what this PR changed. The other du strings stay. Chinese 您/你 was changed only where the same flow already used one form (the edits are listed under Register edits); all other differences stay, for a dedicated ticket. Punctuation fixes (full-width colon and similar) were made in strings that were edited for another reason, or that a reviewer flagged for the punctuation alone; other strings may still carry half-width punctuation.
- A string whose English changed (maintainer-approved) was rewritten in all seven locales against the new English, in the file's majority register.


## Not covered

Classes E6 (settings and labels) and E7 (help) are not part of this round. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
