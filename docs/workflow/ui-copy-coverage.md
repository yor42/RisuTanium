# UI copy coverage · 2026-12-13

Read the [handoff](ui-copy-handoff.md) for scope, evidence and open decisions. Look up each path in the current raw locale files. Unlisted keys and dashes have no recorded context judgment. The search queue below is independent of these judgments.

| Code | Judgment before integration | Edited in the local pass |
|---|---|---|
| A | Proposed change | Yes, wording may have evolved in review |
| K | Keep | No |
| T | Keep | Yes, aligned with the backup flow during review |
| R | Needs review | No |
| P | Needs review | Terminology only, still open |
| C | Outside both review tables | Companion edit only |
| - | Outside both review tables | No |

## Context and companion edits

| Key | en | ko | ja | cn | zh-Hant | de | es | vi |
|---|---|---|---|---|---|---|---|---|
| `chatShellStopDeleteConfirm` | K | K | K | K | K | A | A | K |
| `chatShellStopDeleteChanged` | A | A | A | A | A | A | A | A |
| `chatShellStopDeleteCannot` | A | A | A | A | A | A | A | A |
| `chatShellDeleteRangeConfirm` | K | K | K | K | K | K | K | K |
| `chatShellNumberError` | R | R | R | R | R | R | R | R |
| `chatShellBookmarksHeading` | R | R | R | R | R | R | R | R |
| `chatShellBookmarksFirst` | R | R | R | R | R | R | R | R |
| `settingsShellModesDescHybrid` | - | - | - | - | - | - | - | A |
| `settingsShellModesDescUtility` | - | - | A | - | - | - | - | - |
| `settingsShellModesLockOff` | - | - | A | - | - | - | - | - |
| `settingsShellAdvGenTimeHint` | K | A | A | A | A | A | A | A |
| `exportStillRunning` | A | A | A | A | A | A | A | A |
| `errors.noData` | K | K | K | A | A | K | K | K |
| `errors.wrongPassword` | K | K | K | K | K | K | K | A |
| `errors.realmUploadNoAnswer` | A | A | A | A | A | A | A | A |
| `errors.chatAltUnreadable` | A | A | A | A | A | A | A | A |
| `errors.hypaV2NoSummaryModel` | R | R | R | R | R | R | R | P |
| `help.oaiapikey` | - | - | - | - | - | R | - | - |
| `help.globalNote` | K | A | K | K | K | K | K | A |
| `help.urllora` | - | - | - | - | - | - | R | - |
| `help.comfyWorkflow` | - | - | - | - | R | - | - | - |
| `triggerDesc.v2GetDictVar` | K | K | A | K | K | K | K | K |
| `triggerDesc.v2GetDictValues` | K | K | A | K | K | K | K | K |
| `triggerDesc.v2Tokenize` | A | A | A | A | K | A | A | A |
| `triggerDesc.v2TokenizeDesc` | A | A | A | A | K | A | A | A |
| `triggerDesc.v2GetLorebookByName` | K | A | A | A | A | K | A | A |
| `model` | K | K | K | K | K | K | K | A |
| `viewScreen` | - | - | - | - | A | - | - | - |
| `presetRestoreFailed` | A | A | A | A | A | A | A | A |
| `presetTrashRestoreFailed` | A | A | A | A | A | A | A | A |
| `presetKeepDeleteFailed` | A | A | A | A | A | A | A | A |
| `charMetaUnreadable` | R | R | R | R | R | R | R | R |
| `importedCharacter` | - | - | - | A | - | - | - | - |
| `updateInstallFailed` | K | K | K | K | K | K | K | K |
| `updateRelaunchFailed` | K | K | K | K | K | K | K | K |
| `updateMeteredNotice` | A | A | A | K | K | K | A | A |
| `updateDownloadCancelled` | A | A | A | A | A | A | A | A |
| `updatePermissionExplain` | K | A | K | K | K | K | K | K |
| `updatePermissionStillOff` | K | K | K | K | K | K | K | K |
| `updateErrorNetwork` | A | A | A | A | A | A | A | A |
| `updateErrorStorage` | R | R | R | R | R | R | R | R |
| `updateErrorVerification` | R | R | R | R | R | R | R | R |
| `updateErrorWrongSigner` | R | R | R | R | R | R | R | R |
| `updateNotInstalled` | A | A | A | A | A | A | A | A |
| `updateErrorOther` | A | A | A | A | A | A | A | A |
| `updateManualInstallHint` | A | A | A | K | K | A | A | A |
| `updateOpenReleases` | K | K | K | K | K | K | K | K |
| `askLoadFirstMsg` | A | A | A | A | A | A | A | A |
| `pluginSettingsFile.pluginGone` | A | A | A | A | A | A | A | A |
| `pluginsPage.undoRefused` | A | A | A | A | A | A | A | A |
| `pluginsPage.settingsUndoChanged` | A | A | A | A | A | A | A | A |
| `backupConfirm` | K | K | K | K | K | A | A | K |
| `backupLoadConfirm` | T | A | T | A | A | A | A | A |
| `backupLoadConfirm2` | A | A | T | A | A | A | A | A |
| `triggerStart` | - | - | - | - | - | - | - | A |
| `triggerInput` | A | A | A | A | A | A | A | A |
| `triggerOutput` | A | A | A | K | K | A | A | A |
| `studioMergedPartial` | - | - | - | - | - | A | A | - |
| `studioScriptRestoreChanged` | A | A | A | A | A | A | A | A |
| `studioScriptsLowLevelOn` | - | - | - | - | - | - | A | - |
| `studioScriptsExtraRows` | K | K | K | K | K | A | A | K |
| `studioScriptsExtraEffects` | - | - | C | - | - | A | A | C |
| `studioScriptsChangedElsewhere` | K | K | K | K | K | K | K | K |
| `studioScriptsImportAskBody` | - | - | - | - | - | A | A | - |
| `studioScriptsImported` | - | - | - | - | - | - | A | - |
| `studioScriptsEveryTrigger` | - | - | C | - | - | C | C | C |
| `studioScriptsHeaderEffects` | - | - | C | - | - | C | C | C |
| `studioScriptStep.TriggerOn` | - | - | - | - | - | - | C | - |
| `studioItemCount` | K | K | K | K | K | A | A | K |
| `studioTgUnreadableCount` | - | - | - | - | - | A | A | - |
| `studioTgPreviewGroupCount` | - | - | - | - | - | - | A | - |
| `studioTgPreviewHidden` | - | - | - | - | - | A | A | - |
| `studioTgUsesSkipped` | - | - | - | - | - | A | A | - |
| `studioTgUpdated` | - | - | - | - | - | A | A | - |
| `studioSearchMore` | - | - | - | - | - | A | A | - |
| `studioSearchUnloaded` | - | - | - | - | - | A | A | - |
| `studioLoreToastRestored` | - | - | - | A | A | - | - | - |
| `studioLoreToastRestoreFailed` | - | - | - | A | A | - | - | - |
| `studioLoreRestoreChanged` | A | A | A | A | A | A | A | A |
| `studioMembersRestoreChanged` | A | A | A | A | A | A | A | A |
| `studioRegexRestoreChanged` | A | A | A | A | A | A | A | A |
| `studioRefusalRiskyConfirm` | A | A | K | A | A | A | A | A |
| `studioBannerFailed` | K | K | K | K | K | K | K | K |
| `studioChipFailed` | K | K | K | K | K | K | K | K |
| `studioChipChangedElsewhere` | K | K | K | K | K | K | K | K |
| `studioToastRestoreFailed` | K | K | K | K | K | K | K | K |
| `studioRefusalLoading` | K | K | K | K | K | K | K | K |
| `studioRefusalNotSelected` | A | A | K | A | A | A | A | A |
| `studioRefusalDuplicateId` | A | A | A | A | A | A | A | A |
| `studioRefusalRestricted` | K | K | K | K | K | K | K | K |
| `studioRefusalGone` | K | K | K | K | K | K | K | K |
| `studioRefusalNoUniqueChat` | K | K | K | K | K | K | K | K |
| `studioRefusalPrecondition` | A | A | A | A | A | A | A | A |
| `studioRefusalPairSplit` | A | A | K | A | A | A | A | A |
| `studioRefusalModuleNotSelected` | A | A | K | A | A | A | A | A |
| `studioRefusalModuleGone` | K | K | K | K | K | K | K | K |
| `studioRefusalPresetGone` | K | K | K | K | K | K | K | K |
| `studioPresetOobaDoSample` | K | A | A | A | A | A | A | A |
| `studioPresetOobaAddBosToken` | K | A | A | A | A | A | A | A |
| `studioPresetOobaBanEosToken` | K | A | A | A | A | A | A | A |
| `studioPresetOobaSkipSpecialTokens` | K | A | A | A | A | A | A | A |
| `studioPresetAinRepPen` | A | A | A | A | A | A | A | A |
| `studioPresetAinRepPenRange` | A | A | A | A | A | A | A | A |
| `studioPresetAinRepPenSlope` | A | A | A | A | A | A | A | A |
| `studioRefusalConfirmLowLevel` | A | K | K | A | A | A | K | A |
| `studioAssetRefusalNoUndo` | K | A | K | K | K | A | A | K |
| `studioAssetRefusalOtherTabCharacter` | K | K | K | K | K | K | K | K |
| `studioAssetRefusalOtherTabModule` | K | K | K | K | K | K | K | K |
| `studioStepAssetMove` | - | - | - | - | - | A | A | - |
| `studioHistoryListChangedElsewhere` | A | A | K | K | K | K | K | K |
| `studioStepAssetRemoveExtras` | - | - | - | - | - | A | A | - |
| `studioStepAssetAdd` | - | - | - | - | - | A | A | - |
| `ltMacroRows.persona` | - | - | - | - | A | - | - | - |
| `sbUserFrom` | - | - | - | A | A | - | - | - |
| `imgGenInstructions` | - | - | - | A | - | - | - | - |
| `webdeeplwarn` | A | A | K | A | K | K | K | K |
| `saveBackupLocal` | K | K | K | K | K | K | K | K |
| `loadBackupLocal` | K | K | K | K | K | K | K | K |
| `chatModulesInfo` | R | R | R | R | R | R | R | R |
| `customPromptTemplateToggle` | - | - | - | - | - | - | A | - |
| `translateContent` | K | A | K | K | K | K | K | K |
| `doNotTranslate` | K | K | K | K | K | K | K | K |
| `includePersonaName` | K | K | K | K | K | K | K | K |
| `hidePersonaName` | K | K | K | K | K | K | K | K |
| `loading` | K | A | K | K | K | K | K | K |
| `staticsDisclaimer` | R | R | R | R | R | R | R | R |
| `triggerOn` | K | A | A | A | A | A | A | A |
| `hypaV3Settings.presetImportForeignError` | A | A | A | A | A | A | A | A |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | - | - | - | - | - | - | - | A |
| `hypaV3Modal.bulkApplyChangedMessage` | A | A | A | A | A | A | A | A |
| `hypaV3Modal.keepNewestChanged` | A | A | A | A | A | A | A | A |
| `savePartialLocalBackup` | K | K | K | K | K | A | A | K |
| `encryptedBackupImportStopped` | K | K | K | K | K | K | K | K |
| `backupFileUnreadable` | A | A | A | A | A | A | A | A |
| `restoreOtherTabRefused` | A | A | A | A | A | A | A | A |
| `restoreWriteFailed` | K | K | K | K | K | K | K | K |
| `backupFileChangedWhileReading` | K | K | K | K | K | K | K | K |
| `usageStats.priceInput` | - | - | - | A | A | - | - | - |
| `usageStats.priceOutput` | - | - | - | A | A | - | - | - |
| `usageStats.priceCacheRead` | - | - | - | A | A | - | - | - |
| `usageStats.priceCacheWrite` | - | - | - | A | A | - | - | - |
| `themePackRefuseZip64` | - | - | - | - | - | - | - | A |
| `rtbRestoreDamaged` | R | R | R | R | R | R | R | R |
| `rtbRestoreCopiedKept` | K | K | K | K | K | K | K | K |
| `iris.assistantLoadFailed` | A | A | A | A | A | A | A | A |
| `iris.assistantSaveFailed` | K | K | K | K | K | K | K | K |
| `iris.assistantProposalStale` | A | A | A | A | A | A | A | A |
| `iris.unsupportedModel` | A | A | A | A | A | A | A | A |
| `iris.deleteAllFailed` | K | K | K | K | K | K | K | K |
| `iris.loadFailed` | A | A | A | A | A | A | A | A |
| `iris.saveFailed` | K | K | K | K | K | K | K | K |
| `iris.proposalStale` | A | A | A | A | A | A | A | A |
| `iris.proposalWrongCharacter` | K | A | K | K | K | K | K | K |
| `iris.proposalFailed` | R | R | R | R | R | R | R | R |
| `iris.proposalPartial` | R | R | R | R | R | R | R | R |
| `iris.proposalPartialStudioOff` | R | R | R | R | R | R | R | R |
| `cardUpdate.refusal.gone` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.stub` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.group` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.trashed` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.work` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.groupWork` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.restore` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.nothingSelected` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.noChange` | A | A | A | A | A | A | A | A |
| `cardUpdate.refusal.unreadable` | A | A | A | A | A | A | A | A |
| `utility.servers.workspace.remove` | K | K | A | K | K | K | K | A |
| `utility.library.page.intro` | - | C | - | - | - | - | - | - |
| `utility.library.page.importZip` | K | A | K | K | K | K | K | K |
| `utility.library.page.entries` | - | C | - | - | - | - | - | - |
| `utility.library.page.none` | - | C | - | - | - | - | - | - |
| `utility.library.page.cancel` | - | C | - | - | - | - | - | - |
| `utility.library.page.importDone` | - | C | - | - | - | - | - | - |
| `utility.library.page.outcome.busy` | K | K | K | K | K | K | K | K |
| `utility.library.page.outcome.restoring` | K | K | K | K | K | K | K | K |
| `utility.library.page.outcome.readOnly` | K | K | K | K | K | K | K | K |
| `utility.library.page.outcome.listUnreadable` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.listChanged` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.filesDamaged` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.keptExisting` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.writeFailed` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.entries` | A | A | A | A | A | A | A | A |
| `utility.library.page.outcome.totalBytes` | A | A | A | A | A | A | A | A |
| `utility.library.page.refusal.bundled-name` | - | C | - | - | - | - | - | - |
| `utility.library.page.refusal.files-refused` | - | C | - | - | - | - | - | - |
| `utility.library.page.deleteOutcome.busy` | K | K | K | K | K | K | K | K |
| `utility.library.page.deleteOutcome.restoring` | K | K | K | K | K | K | K | K |
| `utility.library.page.deleteOutcome.readOnly` | K | K | K | K | K | K | K | K |
| `utility.library.page.deleteOutcome.listUnreadable` | A | A | A | A | A | A | A | A |
| `utility.library.page.deleteOutcome.changed` | A | A | A | A | A | A | A | A |
| `utility.library.page.limitsOver` | - | C | - | - | - | - | - | - |
| `store2Boot.peerRecordPersonas` | - | - | - | A | A | - | - | - |

## Repeated wording to inspect

The original search found 235 distinct keys. These 185 were outside the 102-key error pass. Locale codes show where the search matched before edits. Check all languages against the actual UI. `utility.library.page.refusal.files-refused` also received a Korean companion edit. A match can be a legitimate outcome, an example or an instruction such as "say nothing".

| Key | Matched locales |
|---|---|
| `settingsShellDataFormatBinHint` | cn zh-Hant es |
| `settingsShellDataLeaveOutStays` | en ko ja cn zh-Hant de es |
| `settingsShellAdvSayNothing` | en ja |
| `patternTaskNothingChanged` | en ja cn zh-Hant de es vi |
| `importTaskNothingImported` | en cn zh-Hant de es vi |
| `importUndoDone` | en de es vi |
| `errors.coldStorageNamedRestoreFailed` | en ja cn zh-Hant de es vi |
| `errors.coldStorageNamedRestoreUnreadable` | en ja cn zh-Hant de es vi |
| `errors.coldStorageNamedRestoreUnavailable` | en ja cn zh-Hant de es vi |
| `errors.coldStorageNamedRestoreDamaged` | en ja cn zh-Hant de es vi |
| `errors.coldStorageChatUnavailable` | en ja cn zh-Hant de es vi |
| `errors.coldStorageChatDamaged` | en ja cn zh-Hant de es vi |
| `slashNoticeNothingToRebuild` | en de es vi |
| `help.cjkWordStart` | cn zh-Hant |
| `help.sayNothing` | en de es |
| `help.coldstorage` | en de es vi |
| `exportLargeAssetNeedsCharx` | en ko ja cn zh-Hant de es vi |
| `realmLargeAssetRefused` | en ko ja cn zh-Hant de es vi |
| `exportCharxTooLarge` | en ko ja cn zh-Hant de es vi |
| `exportCharxTooManyEntries` | en ko ja cn zh-Hant de es vi |
| `exportCharxAssetTooLarge` | en ko ja cn zh-Hant de es vi |
| `chatImportCaiNoMatch` | en ko ja cn zh-Hant de es vi |
| `pluginSettingsFile.nothingChanged` | en de vi |
| `sayNothing` | en de es |
| `allowPrivateNetworkNativeWarning` | cn zh-Hant |
| `homeTasksOtherEmpty` | en de es |
| `studioEmptyKind` | en ko ja de es |
| `studioLoreTestScope` | en ko ja cn zh-Hant de es vi |
| `studioLoreTestScopeNoMessage` | en ko ja cn zh-Hant de es vi |
| `studioLoreTestNoChat` | en ko ja cn zh-Hant de es vi |
| `studioLoreTestNothingScanned` | en ko ja cn zh-Hant de es vi |
| `studioTgCarryAskDrop` | en de es |
| `studioTgCarryAskOptionsLate` | en ko ja cn zh-Hant de es vi |
| `studioTgCarryAskOptionsLateRenamed` | en ko ja cn zh-Hant de es vi |
| `studioTgCarryUndoRefused` | en ko ja cn zh-Hant de es vi |
| `studioTgCarryCancelled` | en de es |
| `studioTgUpdateUndoChanged` | en ko ja cn zh-Hant de es vi |
| `studioLoreCopyNone` | en cn zh-Hant de es |
| `studioLorePasteNone` | en cn zh-Hant de es |
| `studioLorePasteRestricted` | en cn zh-Hant de es |
| `studioLoreImportFromFailed` | en ko ja cn zh-Hant de es vi |
| `studioLoreReplaceUnavailable` | en cn zh-Hant de es |
| `studioLoreReplaceNone` | en |
| `studioRegexEmptyFind` | en ja cn de es vi |
| `studioPortraitStoreFail` | en ko ja cn zh-Hant de es |
| `studioHistoryNoRoom` | en ko ja cn zh-Hant de es vi |
| `studioModuleOwnIdRefused` | en ja cn zh-Hant de es vi |
| `studioAssetFileUnchecked` | en ko ja cn zh-Hant de es vi |
| `studioZipNotArchive` | en de es |
| `studioAssetPasteRefused` | en ja cn zh-Hant de es |
| `studioAssetFinishGone` | en ja cn zh-Hant de es |
| `studioAssetFinishMany` | en ja cn zh-Hant de es |
| `studioAssetFinishRefused` | en ja cn zh-Hant de es |
| `studioEmotionEmptyHint` | en ko ja cn zh-Hant de es |
| `ltPasteRule` | en de es |
| `ltPasteRuleDash` | en de es |
| `cbsStrayMacroClose` | en ko ja de es vi |
| `sbCopyNoChat` | de es vi |
| `chroMemoryNoSend` | de es |
| `chroMemoryOutcomeNothing` | en de es |
| `chroMemoryOutcomeEmpty` | en de es vi |
| `chroMemoryShadowDesc` | ko ja cn zh-Hant es |
| `chroMemoryLoreOutcomeNothingFit` | en de es |
| `hypaV3Modal.exportToLorebookNothing` | en de es vi |
| `hypaV3Modal.importFromLorebookNothing` | en de es vi |
| `settingsShellHkUndoRefused` | en de es |
| `bookmarkAskNameOrDefault` | de |
| `bookmarkAskNameOrCancel` | de |
| `encryptedBackupRefused` | en ko ja cn zh-Hant de es vi |
| `backupFileEndsEarly` | en ko ja cn zh-Hant de es vi |
| `backupFailedAssetTooLarge` | en ko ja cn zh-Hant de es vi |
| `backupOversizeConfirm` | en ko ja cn zh-Hant de es |
| `backupUpstreamOversizeConfirm` | en ko ja cn zh-Hant de es |
| `backupSizesUncheckedConfirm` | en ko ja cn zh-Hant de es |
| `backupTaskPresetsConfirm` | en ko ja cn zh-Hant de es |
| `backupWorkspacesConfirm` | en ko ja cn zh-Hant de es |
| `backupThemePacksConfirm` | en ko ja cn zh-Hant de es |
| `backupTaskParametersConfirm` | en ko ja cn zh-Hant de es |
| `presetExportTaskParametersConfirm` | en ko ja cn zh-Hant de es |
| `themePackLargeConfirm` | en ko ja cn zh-Hant de es |
| `themePackListUnreadable` | en ko ja cn zh-Hant de es |
| `themePackRemoveChanged` | en ko ja cn zh-Hant de es |
| `themePackRefuseNoArea` | en de es vi |
| `themePackShowsNothing` | en ko ja cn zh-Hant de es |
| `backupBranchesConfirm` | en ko ja cn zh-Hant de es vi |
| `backupForkChatDataConfirm` | en ko ja cn zh-Hant de es |
| `backupFailedNothingWritten` | ko ja cn zh-Hant es |
| `backupFailedModuleUnreadable` | ko ja cn zh-Hant es |
| `internalBackupListFailed` | en ko ja cn zh-Hant de es vi |
| `archiveCharactersNotice` | en ja cn zh-Hant de es vi |
| `cleanUnusedFilesNodeWait` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesNone` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesCancelled` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesOtherTab` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesNoTabCheck` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesBusy` | en ko ja cn zh-Hant de es |
| `cleanUnusedFilesRefused` | en ko ja cn zh-Hant de es |
| `staleAccountProfileNotice` | cn zh-Hant es |
| `saveReadFailed` | en ko ja cn zh-Hant de es |
| `saveDamagedNotice` | en ja cn zh-Hant de es vi |
| `saveDamagedStopped` | en ko ja cn zh-Hant de es |
| `saveDamagedChanged` | en ko ja cn zh-Hant de es vi |
| `saveSeedBlocked` | en ko ja cn zh-Hant de es |
| `saveSeedFailed` | en ko ja cn zh-Hant de es |
| `legacyPartialNotice` | en ko ja cn zh-Hant de es vi |
| `legacyBackupNotice` | en ko ja cn zh-Hant de es vi |
| `legacyPartialExportConfirm` | en ko ja cn zh-Hant de es |
| `savingStoppedConversionFailedMessage` | en ja cn zh-Hant de es vi |
| `savingStoppedStoredUnreadableMessage` | de |
| `savingStoppedInvalidDataMessage` | en ko ja cn zh-Hant de es |
| `savingHeldMessage` | en ko ja cn zh-Hant de es vi |
| `savingWaitingMessage` | en ko ja cn zh-Hant de es vi |
| `restoreRefusedArchivedId` | en ko ja cn zh-Hant de es vi |
| `restoreRefusedUnsavable` | en ko ja cn zh-Hant de es vi |
| `restoreNotHappenedNotice` | en ko ja cn zh-Hant de es vi |
| `restoreTooLargeBlock` | en ko ja cn zh-Hant de es vi |
| `store2RestoreListChanged` | en ko ja cn zh-Hant de es vi |
| `store2RestoreBulkMarker` | en ko ja cn zh-Hant de es vi |
| `store2RestoreIncomplete` | en ko ja cn zh-Hant de es vi |
| `store2ImportReadFailed` | en ko ja cn zh-Hant de es vi |
| `store2ImportRefused` | en ko ja cn zh-Hant de es vi |
| `store2ImportTooNew` | en ko ja cn zh-Hant de es vi |
| `store2ImportAbandoned` | en ko ja cn zh-Hant de es vi |
| `rtbRestoreNeedsStore2` | en ko ja cn zh-Hant de es vi |
| `rtbRestoreNotRtb` | en ko ja cn zh-Hant de es vi |
| `rtbRestoreUnlockFailed` | en ko ja cn zh-Hant de es vi |
| `rtbRestoreNewer` | en ko ja cn zh-Hant de es vi |
| `toolGrantsClearFailed` | en cn zh-Hant de es |
| `restoreFolderClearFailed` | en cn zh-Hant de es |
| `restoreScriptsClearFailed` | en cn zh-Hant de es |
| `mcpStdioApprovalsClearFailed` | en cn zh-Hant de es |
| `rtbRestoreSettingsAtStart` | en ja cn zh-Hant de es |
| `backupFileNotRecognized` | en ko ja cn zh-Hant de es vi |
| `cardFileUnsafeLayout` | en ko ja cn zh-Hant de es vi |
| `assetSaveStorageFull` | en ko ja cn zh-Hant de es vi |
| `assetSaveDeviceStorageFull` | en ko ja cn zh-Hant de es vi |
| `moduleLoadFailed` | en ja cn zh-Hant de es |
| `iris.introTip` | en ko ja cn zh-Hant de es vi |
| `iris.assistantIntroTip` | en ko ja cn zh-Hant de es vi |
| `cardUpdate.nothingNew` | en de es vi |
| `utility.capReachedPreSend` | en ko ja cn zh-Hant de es vi |
| `utility.slash.compactNothing` | en de es |
| `utility.slash.skillReadFailed` | en ko ja cn zh-Hant de es |
| `utility.servers.refusal.list-unreadable` | en ko ja cn zh-Hant de es |
| `utility.servers.sheet.listUnreadable` | en de es |
| `utility.workspaces.folderUndoNothingRestored` | en cn zh-Hant de es vi |
| `utility.workspaces.folderUndoChangedDuringUndo` | en de es |
| `utility.workspaces.folderUndoStopped` | en de es |
| `utility.workspaces.importNothing` | en cn zh-Hant de es vi |
| `utility.workspaces.changedDuringImport` | en ko ja cn zh-Hant de es vi |
| `utility.workspaces.capsRefused` | en ko ja cn zh-Hant de es vi |
| `utility.library.skills.copyChanged` | en ko ja cn zh-Hant de es vi |
| `utility.library.deny.none` | en de es vi |
| `utility.library.sheet.listUnreadable` | en ko ja cn zh-Hant de es |
| `utility.library.page.refusal.files-refused` | en ko ja cn zh-Hant de es vi |
| `utility.library.page.limitsUnreadable` | en ko ja cn zh-Hant de es vi |
| `utility.library.page.loosenConfirm` | en ko ja cn zh-Hant de es vi |
| `utility.scripts.resetRefusal.notCorrupt` | en de es |
| `store2Boot.declinedTitle` | en ko ja cn zh-Hant de es vi |
| `store2Boot.fromBackupBody` | cn zh-Hant |
| `store2Boot.flaggedBody` | en ko ja cn zh-Hant de es |
| `store2Boot.flaggedDecline` | en ko ja cn zh-Hant de es |
| `store2Boot.stoppedTitle` | en ko ja cn zh-Hant de es vi |
| `store2Boot.offerBody` | en ko ja cn zh-Hant de es |
| `store2Boot.blockedNothingChanged` | en ko ja cn zh-Hant de es vi |
| `store2Boot.blockedInstall` | en ja cn zh-Hant de es vi |
| `store2Boot.tooNewBody` | en ko ja cn zh-Hant de es |
| `store2Boot.readOnlyRefusal` | en ko ja cn zh-Hant de es vi |
| `store2Boot.noticeConvertedFromBackup` | cn zh-Hant |
| `store2Boot.noticeServerCapability` | en ko ja cn zh-Hant de es vi |
| `store2Boot.noticeBackendUnavailable` | en ko ja cn zh-Hant de es vi |
| `store2Boot.noticeRestoredFromBackup` | cn zh-Hant |
| `store2Boot.noticeRestoredFromOlderBackup` | cn zh-Hant |
| `store2Boot.recoveryRestoreBody` | cn zh-Hant |
| `store2Boot.recoveryRestoreBodyUnknown` | cn zh-Hant |
| `store2Boot.recoveryOlderBody` | cn zh-Hant |
| `store2Boot.recoveryBody` | en ko ja cn zh-Hant de es vi |
| `store2Boot.recoveryPickBody` | en ja cn zh-Hant de es vi |
| `store2Boot.recoveryUnexpected` | ko de es |
| `store2Boot.recoveryNotOfferedListing` | en ko ja cn zh-Hant de es vi |
| `store2Boot.recoveryNotOfferedFence` | en ko ja cn zh-Hant de es vi |
| `store2Boot.recoveryStepNothingWritten` | en ko ja cn zh-Hant de es vi |
| `store2Boot.peerCleanCommit` | en de es vi |
| `store2Boot.peerCleanReplaced` | en de es vi |
| `store2Boot.peerConflictTitle` | en ko ja cn zh-Hant de es vi |

## Direct reference not found

The initial identifier search in tracked TS, JS and Svelte under src (excluding src/lang and test files) did not find the following 29 top-level names. Check computed lookups, configuration, imports and current callers before classifying them (MC-5632). This list can overlap the search queue.

- `settingsShellModesHomeNote`
- `homeLinkDiscordDescription`
- `homeLinkWebsiteDescription`
- `homeLinkUtilityTitle`
- `homeLinkUtilityDescription`
- `studioLoreDepth`
- `hideApiKeys`
- `screenTooSmall`
- `personaNote`
- `internalBackupCopyFailed`
- `cleanColdStorage`
- `cleanColdStorageConfirm`
- `coldStorageCleanupRemoving`
- `saveReadFailed`
- `saveDamagedNotice`
- `saveDamagedChoiceTitle`
- `saveDamagedStopped`
- `saveDamagedChanged`
- `saveDamagedOtherTab`
- `saveDamagedUnconfirmed`
- `saveSeedBlocked`
- `saveSeedFailed`
- `saveLeftoverNotice`
- `saveMainFileLeftNotice`
- `saveBlockLabel`
- `saveSnapshotSkippedTooLarge`
- `restoreTooLargeBlock`
- `restoreNoUndoCopyConfirm`
- `importModulesDone`

## Repeated-wording group 1 result (2026-12-13, branch claude/langaudit-a)

Source trace only (no app run, no device, no native-speaker pass). Evidence: `patternTaskNothingChanged`, `importTaskNothingImported` and `importUndoDone` call sites in `PatternTask.svelte`, `importBatch.ts` and `importUndo.ts`, read by a fresh investigator against the ui-copy skill's review questions.

| Key | Disposition | Reason |
|---|---|---|
| `patternTaskNothingChanged` | Retained | States the unchanged-data outcome that "Canceled" alone would hide. Observation: after a Retry round canceled before its first write, an Undo button for the earlier round can sit beside it. |
| `importTaskNothingImported` | Retained | True for all-failed, all-refused and declined mixes; the cause is in the file list and data line. Observation: with `dataState` unknown the headline reads stronger than what the app verified ("Couldn't confirm what was saved" beside it). Caller composition, not a string defect. |
| `importUndoDone` | Retained | Covers moved, removed, could-not-be-undone and zero branches. "could not be undone" versus the other contractions is taste only. |

Not traced: whether "Nothing was changed" holds for every restore cancel (restore commit path). The remaining 182 wording leads in the table above are still open; none is an automatic deletion.

## Repeated-wording group 2 result (2026-12-13, branch claude/langaudit-a)

Source trace only (no app run, device or native-speaker pass). Keys: the six `errors.coldStorage*Restore*`/`Chat*` strings, `help.coldstorage`, `slashNoticeNothingToRebuild`.

| Key | Disposition | Reason |
|---|---|---|
| `errors.coldStorageNamedRestoreUnavailable`, `errors.coldStorageChatUnavailable` | Edited in 8 locales | The "for example on a plain-HTTP address" clause named a cause the app does not know (the reason is classified by error name only). Outcome, "can't be opened/loaded on this page" and "nothing was changed" stay. |
| `errors.coldStorageNamedRestoreFailed`, `...Unreadable`, `...Damaged`, `errors.coldStorageChatDamaged` | Retained | Each carries a distinct cause class, retry value or loss claim. |
| `help.coldstorage`, `slashNoticeNothingToRebuild` | Retained | Outcome statements; the toast names both possible conditions because one boolean cannot tell them apart. |

Observations for follow-up (not fixable by wording): the Failed string also covers the ambiguous case (several characters share the chaId) with a stronger "may be permanently lost" than the app knows; five hardcoded `'unreadable'` catch sites (`GridCatalog.svelte`, `homeStudio.svelte.ts`, `characterPick.ts`, `playgroundChat.ts`) show "Nothing was changed" for an unverified thrown error.

## Repeated-wording groups 3 and 4 result (2026-12-13, branch claude/langaudit-a)

Source trace only (no app run, device or native-speaker pass). 26 keys: group 3 (data-format hint, leave-out, "say nothing" settings, charx and Realm size limits, CAI import, plugin settings file) and group 4 (private-network warning, home and Studio empty states, lore tester, toggle carry).

| Key | Disposition | Reason |
|---|---|---|
| `pluginSettingsFile.nothingChanged` | Edited in 8 locales | "Already has the values" is not known: skipped keys (undeclared, hidden, wrong type, blank over an existing value) and keys that changed while the dialog was open also end here. Now states the common outcome. |
| `studioTgCarryAskOptionsLate`, `studioTgCarryAskOptionsLateRenamed` | Edited in 8 locales | "Nothing is changed" read as the outcome of the whole question while Yes still carries the other lines. Now scoped to this key's saved values. |
| The other 21 keys of groups 3 and 4 | Retained | Each carries a distinct reachable case, unchanged-data statement or security fact. |

Open, not edited: `studioEmptyKind` ("Nothing here yet") is one key for a tree detail, a kind paragraph and an unnamed script's item name; "Empty" would fit all three (maintainer call). `help.sayNothing` repeats its label. `exportLargeAssetNeedsCharx` tells a module export to "Export as CharX", which the module list does not offer (needs a caller branch or new key, outside a copy pass). The rollback branch of `studioTgCarryUndoRefused` was not verified.

## Repeated-wording groups 5 and 6 result (2026-12-13, branch claude/langaudit-a)

Source trace only (no app run, device or native-speaker pass). 26 keys: group 5 (Studio lore copy/paste/replace, portrait, history, module own ID, asset file and paste) and group 6 (asset finish, emotion hint, lorebook paste rules, CBS stray macro, ChroMemory outcomes).

| Key | Disposition | Reason |
|---|---|---|
| `studioLorePasteNone` | Edited in 8 locales | One key serves paste and import-from-character; "pasted" was wrong after an import where every item was skipped. |
| `studioModuleOwnIdRefused` | Edited in 8 locales | Covered two causes (module code failed to load, list changed) but named only the second and its remedy. Now states the common outcome and "Try again". |
| `chroMemoryLoreOutcomeNothingFit` | Edited in 8 locales | "Nothing fit the limit" also shows when candidates were excluded (duplicate, linked, empty text); now says none could be added. |
| The other 23 keys | Retained | Distinct reachable cases or unchanged-data statements. |

Open, not edited: `studioAssetFileUnchecked` keeps "so nothing was changed" (dropping it would lose the unchanged-data statement) and its `targetChanged` branch is shown as a file-check failure by callers other than the undo toast (caller change, outside a copy pass); `studioAssetPasteRefused` fallback reachability unconfirmed; optional shorter forms for `studioLoreReplaceUnavailable`, `studioPortraitStoreFail`, `studioLoreCopyNone`, `studioLoreReplaceNone`; `chroMemoryOutcomeNothing` is one key for chat and lore and can mean "found but did not fit" (needs a separate key or branch); `chroMemoryOutcomeEmpty` flagged; `studioLorePasteRestricted` still says "Nothing was pasted." for the private-character case, which is a paste and stays correct; lore 'no-candidates' ("No unmatched lorebook entries to search") can show when candidates existed but none matched (lead for a later pass).
