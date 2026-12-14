# #1995 tail pass, PR 1: errors (E1) for de, es, vi and 16 unrecorded paths · 2026-12-14

Base `origin/main` da633acd3. Review-only by a translator per locale (proposals), integrated by one writer with exact-match edits; CRLF kept. Nothing here is native-speaker reviewed and no device check was run. Method: [flatten recipe](ui-copy-coverage-inventory-european.md). Each of the 122 `errors.*` paths was judged against English, the Korean text and the callers named in the reviewers' reports for de, es and vi (366 pairs). Per-key records: edited pairs below, every other pair is KEEP (read, kept).

## Edited pairs (E1)

| Locale | Key | Change and reason |
|---|---|---|
| de | `toomuchtoken` | named a user-set response size the caller does not know (`index.svelte.ts` throws it for the context-trim check); now follows English |
| de | `alreadyCharInGroup` | "dem selben" to "dem gleichen", sentence period |
| de | `realmUploadNoAnswer`, `emotionDecisionNoKey` | du to Sie (Sie dominant, MC-11773) |
| de | `chatAltUnreadable` | du to impersonal wording, same outcome |
| de | `coldStorageNamedRestoreFailed` | "können dauerhaft verloren sein" was ungrammatical and dropped the English "may" |
| de | `coldStorageLegacyChatDamaged` | "Ihre" read as Sie addressing the user; refers to the messages |
| de | `importAssetNotFound` | "Medium" to "Asset" (term used in the neighbouring keys) |
| de, es, vi | `requestLogRemovedDesc` | English says app; the locales said client |
| es | `coldStorageIncompleteBackupConfirm`, `coldStorageIncompleteRestoreConfirm` | "Si continúa" to "Si continúas" (tú register of the file) |
| es | `presetFileUnknown`, `presetBundleInvalid`, `presetBundleTooMany` | preajuste to preset (about 180 whole-word "preset" hits against 19 "preajust" in es.ts) |
| vi | `toomuchtoken` | "Mã thông báo" (notification) to "token" |
| vi | `presetFileUnknown`, `presetBundleInvalid`, `presetBundleTooMany` | "bộ cài đặt sẵn" to "cài đặt trước" (the preset label used in the UI: 88 "cài đặt trước" hits; 14 "bộ cài đặt sẵn" remain in the settingsShellDataScope hints and are not changed here) |
| vi | `moduleAssetsSaveFailed` | "tài nguyên" to "tài sản" (term of sibling errors) |

## Held (read, not changed)
- es: `networkFetchWeb` (English "desktop, local or another version" is ambiguous; es reads it as local desktop)
- es: `hypaV2NoSummaryModel` (settings control label not verified)
- vi: `networkFetchWeb` (same ambiguity)
- vi: `hypaV2NoSummaryModel` (reviewer proposed the order "mô hình SupaMemory"; the control label was not verified)
- es `store2RestoreUnsavedConfirm` (outside E1) uses usted ("guardó") next to tú; not part of this page.
- English defects found: `toomuchtoken`, `requiredTokensRecheck`, `hordeNoGenerations`, `restoreAssetsSkippedTooLarge` were fixed in this PR after the maintainer approved the exact English (MC-11800). Open: `networkFetchWeb` ("desktop, local or another version" is ambiguous), the `(s)` plural hack in the `en.ts` string with "asset file(s) whose names this app cannot store", and the title-cased "Wrong Password" in `wrongPassword`.

## The 16 paths with no per-pair record

Edited: `getFullDatabaseConsent` zh-Hant (the text dropped the exposure risk the English names; now "這可能會洩露敏感資訊"), `formating.memory` vi ("Supa/HypaMemory", product name whole, MC-11701), `restoreAssetsSkippedTooLarge` de and es (the "(en)/(s)" hack replaced by singular and plural branches, following the English change). Read and kept in all locales: `backupSlashCommandsConfirm`, `cardFileEntryTooLarge` (decimal MB through `limitInMegabytes`), `restoreInlaysTooLarge`, `utility.workspaces.archive.zip64`, `hanuraiMemory`, `maxSupaChunkSize`, `resetSupaMemory`, `HypaMemory`, `SuperMemory`, `ToggleHypaMemory`, `ToggleSuperMemory`, `replyNotificationsHelp`, and `chatShellJumpLatestWithNew` (ja keeps the ASCII comma; an accessible name only). `formating.memory` ko was left.

## English edits (MC-11800)

| Key | Old | New |
|---|---|---|
| `errors.toomuchtoken` | Error: The minimum required token is greater than the Max Context Size. | Error: The minimum required tokens exceed the Max Context Size. |
| `errors.requiredTokensRecheck` | At token rechecking. Required Tokens: {tokens} | Required Tokens (recheck): {tokens} |
| `errors.hordeNoGenerations` | No Generations when done | No generations were returned |
| `restoreAssetsSkippedTooLarge` | "${count} asset file(s)" | "1 asset file" or "N asset files", with "it" or "one of them" |

The seven locales were updated to match (`requiredTokensRecheck` and `hordeNoGenerations` in every locale; the plural branches in de and es; ko, ja, cn, zh-Hant and vi need no plural form).

## Every other pair: KEEP

For de, es and vi, the remaining `errors.*` keys were read and kept. The keys judged are:

`toomuchtoken`, `unknownModel`, `toolLoopLimit`, `httpError`, `noData`, `onlyOneChat`, `alreadyCharInGroup`, `wrongPassword`, `networkFetch`, `networkFetchWeb`, `androidHttpBlocked`, `requestTimedOut`, `realmUploadNoAnswer`, `requestLogRemoved`, `requestLogRemovedDesc`, `secretRefUnavailable`, `allKeysLimited`, `secretRefUnsupported`, `secretRefNotForeign`, `secretRefInRequest`, `ttsAppKeyForeignHost`, `coldStorageNamedRestoreFailed`, `coldStorageNamedRestoreUnreadable`, `coldStorageAltRepliesDropped`, `chatAltUnreadable`, `coldStorageNamedRestoreUnavailable`, `coldStorageNamedRestoreDamaged`, `coldStorageGroupMembersNotLoaded`, `coldStorageDatasetExportSkipped`, `coldStorageUnknownCharacterName`, `coldStorageIncompleteBackupConfirm`, `coldStorageIncompleteRestoreConfirm`, `coldStorageChatStillLoading`, `coldStorageChatLoadFailed`, `coldStorageChatDataMissing`, `coldStorageLegacyChatRetryNotice`, `coldStorageLegacyChatRetryButton`, `coldStorageLegacyChatRetryFailed`, `coldStorageLegacyChatDataMissing`, `coldStorageChatUnavailable`, `coldStorageChatDamaged`, `coldStorageLegacyChatUnavailable`, `coldStorageLegacyChatDamaged`, `chatParseFailed`, `screenshotFailed`, `irisLlmFailed`, `invalidApiKey`, `atLeastOnePreset`, `wavespeedKeyMissing`, `wavespeedParseFailed`, `wavespeedInvalidResponse`, `fetchModelsFailed`, `invalidVibeFile`, `vibeParseFailed`, `dragEndpointNull`, `dragIndexUndefined`, `dataUriTooLarge`, `importFailed`, `invalidJsonFileType`, `invalidJsonFormat`, `invalidColorScheme`, `invalidUrl`, `mcpModuleNotFound`, `stableDiffusionNotSet`, `unexpectedResponseType`, `emotionDecisionNoKey`, `emotionDecisionFailed`, `imageGenerationTimeout`, `openaiCompatUrlNotSet`, `wavespeedEnterKey`, `wavespeedSubmitFailed`, `wavespeedTaskTimeout`, `wavespeedNoResultUrl`, `audioFetchFailed`, `ttsError`, `fileSystemAccessUnsupported`, `promptTypeConflict`, `stNothingToImport`, `stBundleAlone`, `presetFileUnknown`, `presetBundleInvalid`, `presetBundleTooMany`, `fileInvalidOrCorrupted`, `vertexAuthIncomplete`, `characterNotFound`, `requiredTokens`, `requiredTokensRecheck`, `hypaV2NoSummaryModel`, `openMemorySettings`, `stableDiffusionGroupUnsupported`, `websocketConnectFailed`, `pluginProviderError`, `cohereNeedsUserMessage`, `hordeNotPossible`, `hordeNotPossibleWith`, `hordeNoGenerations`, `vertexInvalidClientEmail`, `vertexInvalidPrivateKey`, `googleTokenRefreshFailed`, `googleNoAccessToken`, `googleEmptyResponse`, `claudeNoInput`, `bedrockKeyInvalid`, `claudeBatchNoResultsUrl`, `claudeBatchTimeout`, `claudeBatchExpired`, `multiGenWithTools`, `localStreamingBlocked`, `incompleteResponse`, `incompleteResponseReason`, `separateParamsMissing`, `ttsAutoPathFailed`, `fishSpeechModelNotSelected`, `ttsNotSetUp`, `invalidTranslatorPresetFile`, `moduleAssetsSaveFailed`, `mcpModuleConversionUnsupported`, `jsonSchemaSyntaxError`, `jsonSchemaUnsupportedType`, `pluginNameChangeBlocked`, `importAssetNotFound`, `noImageInZip`.
