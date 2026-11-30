# UI copy audit: src/lang/en.ts against the writing philosophy (2026-11-30)

Ticket `#1043` (MC-5574, MC-5575, MC-5576, MC-5600, MC-5601). Audit only: no string in `src/lang` is edited. The philosophy and review questions live in the `ui-copy` skill (`.claude/skills/ui-copy/SKILL.md`); process in `docs/workflow/ui-copy.md`. Baseline: `origin/main` b3420955d, clean worktree `ui-copy-audit`. Scratch inputs and the nine sample reports are in `%TEMP%\risu-uicopy\` (`inventory.json`, `sample-*.txt`, `rep-1..9.md`, `pins.json`, `patterns.json`, `batches.json`, `dead.json`); they are not repository files.

## 1. Headline

- en.ts holds **3,310 top-level entries** and **5,123 leaf strings** (counting the 43 nested objects' children; 5 deeper nested objects under `utility` are counted as one leaf each, so the true total is slightly higher). 4,444 leaves are plain strings, 673 are template functions, 1 is an array.
- The copy is **mostly effective already**. A seeded sample of 520 leaves (10.2%) gave 58 flagged strings, **about 11% (roughly 8% to 14%), so on the order of 550 strings** need any change under the six listed rule classes. The estimate is weakest for Memory (n=20), Theme (n=10) and Home/Hub/Realm (n=10).
- The strings that actually violate the philosophy cluster in a few places: legacy upstream Help/setup text (grammar, typos, assistant voice, "Please", exclamation marks), British spellings, preemptive reassurance in Studio/Chat toasts ("Nothing is saved.", "only inside the preview"), narration of internal mechanisms (Undo, asset merge, validator, price registry), and a handful of friendly or shouting confirms (backup load, partial backup, welcome lines).
- Full-population regex counts (section 4) are more reliable than the samples for objective defects: the samples reported "no British spelling", yet the whole file has about 20 such strings (plus 3 "dialogue").
- About **426 strings (8%) are critical storage/security/data-integrity copy**; the maintainer ruled they go through the same batches (MC-5601), so the reviewer check on kept distinctions is mandatory (section 8).
- **647 leaves have their literal English text asserted in a test** (section 7); renaming or removing keys is never in scope, but 647 strings need a test update when reworded.
- At least **80 leaves have no literal reference in non-test source** (section 7): likely dead or dynamically accessed. Copy passes should skip them and report them.

## 2. Method and its limits

- Inventory: a script parsed en.ts (top-level 4-space keys, plus 8-space children of nested objects) into 5,123 leaves with key path, line, kind (string/function/array) and raw source text. Areas are assigned by key prefix (12 areas below); the split is mine and approximate. "Shared/common" is upstream-inherited short labels plus `utility`, `othersUi`, `uiCommon`.
- Sampling: seeded random (LCG seed 12345) per batch of areas, sample sizes 45 to 70 per batch, nine batches, nine native Sonnet `investigator` dispatches (registered `ui-copy-1043-b1..b9`), each classifying every sampled string and checking call sites by key-name grep. I read all nine reports and judged them; their claims about tests are by key name, so section 7 uses my own literal-text scan instead. The agents' call-site reads were shallow for some labels; a flagged "R" (redundant in context) is a lead, not a verdict, until the component is read in the copy PR.
- Rule classes: D defensive or over-explanatory; I implementation-centric; P invented plain-English gloss of a standard term; F friendliness, filler or assistant voice; A not American English or a typo; R redundant in its UI context; C critical (kept). Typography (curly vs straight quotes) and Title Case vs sentence case are outside the six classes; they are reported as observations and as a question for the maintainer.
- Estimates are flagged/N from the sample only; percentages quoted as ranges are normal-approximation intervals, not guarantees.

## 3. Area table

Counts are leaves. "Pinned" = leaves whose literal text appears in a non-mock test file (section 7). "Flagged" is from the sample.

| Area | Top-level keys | Leaves | Template fns | Pinned | Sample N | Flagged | Estimated share needing work |
|---|---|---|---|---|---|---|---|
| Studio | 790 | 832 | 210 | 81 | 90 | 12 | about 13% (45 strings gave 7%, the other 45 gave 20%) |
| Settings, Help, Onboarding | 456 | 944 | 59 | 92 | 110 | 16 | about 15% (settingsShell* 15%; help/setup/usageStats 14%) |
| Backup, Import, Export, Restore, Update | 396 | 616 | 162 | 62 | 70 | 3 | about 4%, but 41% of the sample is critical (C) |
| Chat | 337 | 451 | 67 | 118 | 50 | 4 | about 8% |
| Home, Hub, Realm | 84 | 84 | 11 | 15 | 10 | 2 | about 20% (n=10, very weak) |
| Memory (lt*, chro*, hypa*, cold storage) | 178 | 291 | 30 | 34 | 20 | 5 | about 25% (n=20, weak) |
| Triggers, Patterns, CBS | 70 | 347 | 15 | 25 | 40 | 2 | about 5% |
| Theme, Visual | 110 | 194 | 36 | 29 | 10 | 2 | about 20% (n=10, weak) |
| Plugin, Module, Dev, Playground | 42 | 199 | 11 | 21 | 21 | 3 | about 14% |
| Connections, Models, Tools, Presets | 215 | 262 | 17 | 43 | 29 | 2 | about 7% |
| errors.* and alerts.* | 2 | 208 | 33 | 22 | 16 | 2 | about 12% (n=16, weak) |
| Shared, common labels | 629 | 695 | 22 | 105 | 54 | 5 | about 9% |
| **Total** | **3,310** | **5,123** | **673** | **647** | **520** | **58** | **about 11%** |

Top-level counts add to 3,309 because one entry maps to two areas in the script; the per-area totals of leaves add to 5,123.

## 4. Full-population pattern counts (regex over all 5,123 leaves)

| Pattern | Leaves | Notes |
|---|---|---|
| "Please" | 20 | Listed below; most are in `errors.*` and `alerts.*` |
| Exclamation mark | 14 | `setup.*` (6), `backupLoadConfirm`, `backupLoadConfirm2`, `partialBackup*Confirm`, `advancedSettingsWarn`, `sidebarWelcome`, `alerts.mcpModuleImported`, 2 help texts (`!` as an operator is legitimate) |
| "just", "simply", "easily" | 11 and 7 | mostly legacy Help; many are fine in context |
| "safe", "safely" | 7 | some are mechanism narration (`studioTgCarryAskOptionsLate`), some are plain |
| "don't worry", "rest assured", "oops", "sorry" | 0 | none |
| British spelling | about 20 | favourite(s) 9, colour(s) 5 (including colouring), cancelled 5, capitalise 1; plus dialogue 3 (acceptable in US English too) |
| `any more` and `anymore` | 4 and 1 | inconsistent; `studioRefusalUnknown`, `studioLoreEntryGone`, `studioTgCarryCancelled` (text: "...any more."), `cleanColdStorageConfirm`, `errors.coldStorageCleanupKeptKept` |
| Typos | 7 | `settingsPage.textSpliting`, `settingsPage.seperator`, `help.bias` ("Additionaly"), `help.backgroundHTML`, `help.openRouterProviderIgnore` ("ingored"), `pluginRisksInuserFriendlyDesc.eval` ("obsucated"), `devTool.characterPersistant` ("Persistant") |
| Assistant voice ("let me", "I will", "we") | 3 | `setup.welcome2`, `setup.setupMessageOption2`, `alerts.translationJsonDownloaded` |
| "Welcome" | 5 | `setup.welcome`, `setup.setupLaterMessage`, `onboarding.stepWelcome`, `onboarding.welcomeTitle`, `sidebarWelcome` |
| Internal terms (store2, shard, hash, manifest, schema, payload, registry) | 10 | `usageStats.priceSource`, `themePackRefuseManifest*`, `themePackRefuseNotThisKind` |
| "cold storage" | 28 | internal term, mostly in critical `errors.coldStorage*` |
| "Nothing was changed"/"left as it is"/"unchanged" | 111 | mostly the required unchanged-data distinction in critical strings |
| "cannot be undone" / "irreversible" | 20 | destructive-action copy; legitimate |
| `(s)` plural hack | 58 | `settingsShellDataLeaveOut*`, `restoreAssetsSkipped*`; stylistic, one batch decision |
| Curly quotes | 28 | the file mixes straight and curly quotes (Studio `studioTg*` use curly) |
| Em dash, `--` | 9 and 3 | `restoreNoLockWarningConfirm`, `errors.coldStorageBlockedByDuplicateChaId`, `duplicateChaIdSavePausedMessage` use `--` |

"Please" (20): `errors.coldStorageNamedRestoreUnreadable`, `errors.invalidJsonFileType`, `errors.wavespeedEnterKey`, `errors.vertexAuthIncomplete`, `errors.multiGenWithTools`, `errors.separateParamsMissing`, `errors.pluginNameChangeBlocked`, `alerts.mcpEnterModuleUrl`, `alerts.googleSearchEnterApiKey`, `alerts.googleSearchEnterEngineId`, `settingsPage.comfyCorsNotice`, `setup.allDone`, `playground.imageSelectFirst`, `hubLoadFailed`, `pluginVersionWarn`, `pluginV2Warning`, `restoreSavedReloadOrRestart`, `pluginProviderNotFound`, `partialEdit.matchFailedMessage`, `iris.unsupportedModel`. Some sit in critical strings (cold storage restore, plugin warnings); they follow MC-5601.

British (key list, current text keeps the British form): `settingsShellInputEasyContrast`, `chatShellTogglesHint`, `chatShellTogglesFavorites`, `chatShellTogglesFavRegion`, `chatShellTogglesStar`, `chatShellTogglesUnstar`, `chatShellTogglesStarred`, `chatShellTogglesUnstarred`, `chatShellFavouritesUnreadable`, `chatShellTogglesChipsHead`, `patternTaskCancelled`, `backupCancelledFileIncomplete`, `exportCancelledFileIncomplete`, `updateDownloadCancelled`, `cleanUnusedFilesCancelled`, `ltHlOff`, `ltMacroRows.trim`, `themePackColoursHeld`, `themePackShowsNothing`, `othersUi.editFolderRemoveConfirm`.

## 5. Per-area findings

Current text only; one short before/after per rule class is in section 6.

### 5.1 Studio (832 leaves; 90 sampled, 12 flagged)

Mostly effective short labels, badges and history step names. Flagged strings narrate Undo/restore mechanics or leak internals.

Worst keys:
- `studioLoreTestNothingScanned`: "No chat and no message: nothing is scanned, so only always-active and forced entries apply. Nothing is saved." (D; trailing reassurance)
- `studioScriptRevertMixed`: "This range includes an asset merge that changed trigger text, so it can't be reverted in one go. Undo steps one at a time." (I)
- `studioScriptRestoreChanged`: "The scripts changed elsewhere since, so they're left as they are. Use History to undo single steps." (D)
- `studioMembersRestoreChanged`: "The members changed elsewhere since, so they're left as they are. Use History to undo single steps." (D; same pattern as above)
- `studioHistoryAlreadyUndone`: "That step was already undone, so Undo moved past it." (D)
- `studioHistoryStepDropped`: "Undo moved past a step that can no longer be undone here." (D)
- `studioToastRestoredFmNotice`: "First message restored. This chat shows its default first message again." (D; second sentence repeats the first)
- `studioPresetSchemaMacros`: "Contains macros, so it is checked when a request is sent." (I)
- `studioRegexWhyAbleFlag`: "ableFlag is not true or false" (I; raw internal field name)
- `studioAssetPoolWarning`: "Older messages may show a different picture from this name" (P; the consequence is real, keep it)
- `studioRegexStage`: "When it runs" (P, borderline; "Stage" is the standard term; tests pin the history label)
- `studioRefusalUnknown`: "That can't be done any more." (A)

Leave alone: `studioTg*` trigger-builder (17 of 17 sampled OK), badges, kinds, `studioLoreDeco*`. Pattern: the "so ..." cause clause narrating app behavior (14 in the two Studio samples) and "Use History to undo single steps" repeated across restore refusals. Typography: `studioTgCarry*` use curly quotes, the rest straight.

### 5.2 Settings, Help, Onboarding (944 leaves; 110 sampled, 16 flagged)

Shell strings (`settingsShell*`) are short and outcome-oriented; the debt is in legacy upstream `help.*`, `setup.*`, `usageStats.*` and a few hints.

Worst keys:
- `settingsPage.webuiTunnelNotice`: "You are using web version. you must use ngrok or other tunnels to use your local webui." (A; grammar and casing, the instruction is useful)
- `settingsPage.textSpliting`: "Text Spliting" (A; typo in a visible label)
- `help.submodel`: "Auxiliary Model is a model that used in analyzing emotion images and auto suggestions and etc. gpt3.5 is recommended." (P; stale advice and grammar)
- `help.experimental`: "This is a experimental feature. It might be unstable." (D)
- `help.bias`: contains "Additionaly, if its set to -101..." (A)
- `usageStats.note`: "Counting starts with this version. Token counts the provider reported are exact; counts marked estimated come from this device's tokenizer, including replies that were stopped early. Costs use today's prices for every month." (D, I)
- `usageStats.priceSource`: "Prices come from the model data (LiteLLM and OpenRouter) while the dynamic model registry is on, or from a price you set." (I)
- `settingsShellModesBannerSub`: "You can show the others again below." (D; points at a visible control)
- `settingsShellDataMakeBackupHint`: "Saves your data to a file you can restore later." (R; confirm against the button label)
- `settingsShellInputSwipeHint`: "Swipe a reply sideways to make a new one" (P)
- `settingsShellPersonaBuilderStep2`: "Tell characters about you" (F)
- `settingsShellPersonaBuilderPersonalityHelp`: "How you act and what you care about." (P)
- `settingsPage.useCharacterDefaultImage`: "Use the character's default image." (R; sits under the option "Use Character Image")
- `setup.chooseChatType`: "Great! Now select the chat language." (F; no literal call site)
- `setup.setupMessageOption1`: "Guide me to setup" (F; no literal call site)
- `setup.welcome`: "Welcome to RisuTanium! I am Airisu, I am here to guide you through the RisuTanium setup. First, what may I call you?" (F, assistant persona; no call site: the legacy chat-style setup appears retired)
- `advancedSettingsWarn`: "Warn: If you don't know what the option does, don't change it!" (D, F)

`help.*` text is rendered through `alertMd` (Markdown) ; across the file 114 leaves contain `{{...}}` CBS examples (mostly `help.*`) and 11 contain HTML tags, so edits keep tokens verbatim. Title Case (`settingsPage.*`, 6 of 18 sampled) vs sentence case (`settingsShell*`) is mixed. 7 of the 17 sampled `help.*` keys have no static call site (reached by a `key` prop or string; unconfirmed).

### 5.3 Backup, Import, Export, Restore, Update (616 leaves; 70 sampled, 3 flagged)

41% of the sample (29 of 70) is critical (C) and left alone; only 3 strings were flagged, so a broad shortening pass would mostly touch critical copy.

Flagged:
- `updatePermissionExplain`: "To install updates, RisuTanium needs Android's \"Install unknown apps\" permission. Open the settings, allow RisuTanium, then come back to continue." (D; the OS screen already shows the steps)
- `rtbRestorePasswordUnusable`: "This password cannot be used: it is empty or contains broken characters. Type it again." (P; "broken characters")
- `internalBackupLoaded`: "The backup was loaded. Your previous data was kept as the newest internal backup. Refreshing your app." (I; no literal call site)

Borderline inside critical strings, report only (MC-5601: same batches, reviewer checks distinctions): `saveCharacterNeverSavedNotice` ("keeps trying quietly"), `store2Boot.noticeBackendUnavailable` ("the new storage on this page"), `store2ImportIncompleteConfirm` and `store2Boot.incompleteTitle` ("brought in" vs "import"), `recoveryCountsSkipped` ("You skipped the check." restates the click).

Non-critical keys with objective defects (full-population): `backupLoadConfirm` and `backupLoadConfirm2`: "Do you really want to load backup? All datas will be lost!" / "Do you really, really want to load backup? All datas will be lost!" (F, A; "datas"; both used by `settingsRestore.ts`). `partialBackupFirstConfirm` and `partialBackupSecondConfirm`: emoji-framed "WARNING"/"FINAL WARNING" with "does NOT save most other assets!" (F, D; they name the data included and left out, keep that content; both used by `backuplocal.ts`).

At least 34 leaves here have no literal reference in non-test source (e.g. `saveDamaged*`, `otherTabSaved*`, `internalBackup*`, `coldStorageCleanup*`, `persistentStorage*`): the older storage paths appear retired. They are not rewritten until a ticket confirms them live or removes them.

### 5.4 Chat (451 leaves; 50 sampled, 4 flagged)

Dominated by `chatShell*` (short, mostly effective and heavily test-pinned: 118 pinned leaves).

- `chatShellStopDeleteCannot`: "This reply cannot be deleted right now; nothing was deleted." (D; also `chatShellStopDeleteChanged`: "The reply changed before it could be deleted; nothing was deleted.")
- `sbWrites`: "This text changes 1 variable · only inside the preview" (D)
- `emotionDecisionRestore`: "A .bin export stores this setting as the submodel method, so restoring such a backup into this app switches it back." (I; upstream-compatibility mechanism; shown as help in `OtherBotSettings`)
- `chatShellToggleScopeInherit`: "A cleared text goes back to the shared value." (P)
- `keepAliveRepliesStopped`: "{count} replies stopped" has no singular form (plural logic; observation, not a rule class)
- Spelling: `chatShellTogglesFavorites`, `chatShellTogglesStar*` and 5 more use "favourite(s)"; `chatShellFavouritesUnreadable`.

### 5.5 Home, Hub, Realm (84 leaves; 10 sampled, 2 flagged; weak)

- `homeStoriesHeading`: "Continue your story" (F)
- `homeLinkWebsiteDescription`: "See the official website for the project." (R; no literal call site, also `homeLinkDiscordDescription`)
- `hubLoadFailed`: "Failed to load RisuRealm. Please check your connection and try again." (F "Please"; recoverable error otherwise fine)
- `sidebarWelcome`: "Welcome to RisuTanium!" (F; referenced by key in `Sidebar.homeLanding.svelte.test.ts`)
Needs a device look for placement of the two Home strings.

### 5.6 Memory (291 leaves; 20 sampled, 5 flagged; weak)

- `hypaV3Modal.resetConfirmSecondMessage`: "This action is irreversible. Do you really, really want to reset HypaV3 data?" (D, F; duplicates the first confirm)
- `hypaV3Modal.importFromLorebookNothing`: "Nothing new to import: this chat's lorebook has no entries with text that are not already summaries." (D)
- `hypaV3Modal.addNewTagHint`: "Add a new tag above." (R; the empty state already says there are none)
- `coldStorageCleanupReading`: "Checking which stored data is still in use..." and `coldStorageCleanupRemoving`: "Removing unused stored data (${done} / ${total})..." (I; no literal call site)
- `ltTokNoteRaw`: "Counted on the text as written, before macros are filled in · not the cost of one turn" (D; Triggers area, `lt*` editor keys)
- `cbsUnknown`: "The app doesn't know this macro" (F; assistant-style self reference)

### 5.7 Triggers, Patterns, CBS (347 leaves; 40 sampled, 2 flagged)

`triggerDesc.*`, `triggerInputLabels.*` (0 of 26 sampled flagged) are terse effect labels with `{{}}` placeholders replaced at runtime (`triggerEffectDisplay.ts`); leave alone, tokens exact. Flagged items are `ltTokNoteRaw` and `cbsUnknown` above.

### 5.8 Theme, Visual (194 leaves; 10 sampled, 2 flagged; weak)

- `themePackRefuseTooManyFiles`: "This pack holds more than ${limit} files, more than a theme pack may hold." (D; second clause repeats the first)
- `themePackSheetRefused`: "${sheet} was refused by the style check:" (I; "style check" is the validator; called by key in `themePackInstallFlow.svelte.test.ts`)
- Also British: `themePackColoursHeld`, `themePackShowsNothing`; internal term "manifest" in `themePackRefuseManifest*`.

### 5.9 Plugin, Module, Dev, Playground (199 leaves; 21 sampled, 3 flagged)

In scope under MC-5600. No key was found reaching plugin code: `language` is imported in `src/ts/plugins` only by host code (`apiV3/developMode.ts`, `apiV3/v3.svelte.ts`, `plugins.svelte.ts`, `pluginSettingsFile.ts`, `idlessCopyNotice.ts`) for host alerts, toasts and consent prompts; `idlessCopyNotice.ts` shows a host toast with the plugin name interpolated (`pluginIdlessCopyNotice`). Not traced through every plugin bridge method.
- `pluginWarn`: "Installing malicious plugins can cause problems." (D; understated for a security warning, keep the consequence)
- `pluginRisksInuserFriendlyDesc.eval`: "The plugin attempts to execute code from strings, strings can be obsucated to hide malicious code." (A; no literal call site)
- `devTool.characterPersistant`: "Character Persistant" (A)
- `pluginVersionWarn`: "This is {{plugin_version}} version of the plugin. Which is not compatible with this version of RisuTanium. Please update the plugin to {{required_version}} version." (A, F; the `{{}}` tokens are real placeholders)
- `pluginV2Warning`: "Plugin V2 and V2.1 is considered unsafe and will stop working in future versions. **Please do not use these versions of plugins.** If you are the developer of this plugin, please update to V3 as soon as possible." (A, F; Markdown bold)
- `playground.inlayEmptyDesc`: "Images, audio, and videos attached or generated in chats will appear here" (D; under an empty heading)
- `iris.unsupportedModel`: "It seems your current model doesn't support me responding... Please switch to a compatible model, like GPT, Claude, or Gemini which are not plugins." (F; assistant voice)

### 5.10 Connections, Models, Tools, Presets (262 leaves; 29 sampled, 2 flagged)

- `presetLockHelp`: "A locked group keeps its current value when you switch presets. The value each preset holds for it is left as it is." (D)
- `errors.separateParamsMissing`: typo "seperate" plus "Please" (A, F)
`connections*` (0 flagged of 10 sampled) is effective; `connectionsKeyNoUndo` and `connectionsVertexEffect` are critical (keep).

### 5.11 errors.* and alerts.* (208 leaves; 16 sampled, 2 flagged)

Plain upstream-style errors. The 20 "Please" strings (section 4) are the main defect; `alerts.mcpEnterModuleUrl`, `alerts.googleSearchEnterApiKey`, `alerts.googleSearchEnterEngineId` are prompts ("Please enter ..."). `errors.coldStorage*` (28 "cold storage" strings) are critical, with "Nothing was changed" distinctions kept. M: errors and alerts pass through `alertError`/`alertNormal` into `AlertComp`, which renders message bodies through `ParseMarkdown` and `{@html}`, so tokens, `\n`, backticks and `**` must stay. Whether a given alert string is Markdown-rendered depends on the call; the copy PR traces each one it edits.

### 5.12 Shared, common labels (695 leaves; 54 sampled, 5 flagged)

Mostly upstream short labels, effective. Flagged: `generatedByAIDisclaimer` ("This content was generated by AI and may contain inaccuracies or biases.", D, referenced by key in the `AlertComp.toolProtocol` test), `noWebGPU` ("Your Browser or OS doesn't support WebGPU. This will slow down the performance significantly.", D), `subtitlesWarning2` ("You must use model with streaming feature to use this feature.", D, grammar), `utility.workspaces.intro` ("A workspace is a set of text files that the assistant can read and change when you pick it for a conversation. Workspaces are saved on this device only.", P, D), `sidebarWelcome` (F).

## 6. Rule classes with one illustrative before/after each

Illustrations only; no string is changed in this ticket.

| Class | Before (current) | After (illustration) |
|---|---|---|
| D | "The scripts changed elsewhere since, so they're left as they are. Use History to undo single steps." (`studioScriptRestoreChanged`) | "Scripts changed elsewhere; left as they are." |
| I | "Prices come from the model data (LiteLLM and OpenRouter) while the dynamic model registry is on, or from a price you set." (`usageStats.priceSource`) | "Prices come from the model catalog or a price you set." |
| P | "How you act and what you care about." (`settingsShellPersonaBuilderPersonalityHelp`) | Use the established term or drop the gloss if the field label already says it (maintainer's call) |
| F | "Great! Now select the chat language." (`setup.chooseChatType`) | "Select the chat language." |
| A | "Cancelled" in `updateDownloadCancelled`; "Text Spliting" | "Canceled"; "Text Splitting" |
| R | "Add a new tag above." (`hypaV3Modal.addNewTagHint`) | Flag only, as the philosophy requires |

## 7. Tests, markup, template strings, unused keys

### Test-pinned keys

- Method: for each leaf, the plain string literal (8 characters or more, quotes and escapes resolved) was searched in all 3,477 test files (`*.test.ts`, `*.test.mjs`, `*.test.svelte.ts` under `src`, `server`, `scripts`). A hit counts as a pin unless the test defines the same key as its own mock (`key: '...'`). Template-function leaves and strings under 8 characters are not matched literally, so the real count is somewhat higher.
- **647 leaves are literal-pinned.** By area: Chat 118, Shared 105, Settings/Help/Onboarding 92, Studio 81, Backup 62, Connections 43, Memory 34, Theme 29, Triggers 25, errors/alerts 22, Plugin 21, Home 15. The most heavily pinning test files include `ChatShell.preSend.svelte.test.ts`, `CharConfig.ttsLabels.svelte.test.ts`, `deleteDuringTriggerRun.svelte.test.ts`, `characterCards.localizedTexts.test.ts`, `CharConfig.removeCharacter.svelte.test.ts`, `backupLoadWhileBusy.svelte.test.ts`.
- Key-name references are far wider (3,352 leaves have a key-name hit in some test) but noisy: short keys such as `user`, `input`, `start` match unrelated identifiers, and most tests use a language mock returning the key name or read `language.<key>`; those survive a text edit and break only on a key rename. The agents' per-key notes (for example the `store2Boot.*` text-pinned set in `bootText.test.ts`, `update.android.test.ts` for the update flow, `productName.test.ts` and `backuplocalEncryptedRefusal.test.ts` for `encryptedBackupRefused`, `dataLeaveOutSheet.test.ts` for `settingsShellDataLeaveOut*`) are leads, to be confirmed in each copy PR. An independent recount by the doc-verifier (own method) found 697 literal-pinned leaves against my 647 (within 8%), and showed that most per-key "pinned" notes from the sample reports are references by key (`language.<key>`), which survive a text edit; the notes above were corrected accordingly. The 647 is a count of literal English text in tests, not of keys referenced.
- A copy PR greps the old literal in tests and updates them in the same PR; `pins.json` (scratch) lists, per key, the test files with a literal pin.

### Markup, CBS, escapes

- 114 leaves contain `{{...}}` CBS examples or placeholders (mostly `help.*`, `triggerDesc.*`, `pluginVersionWarn`), 11 contain HTML tags, 212 contain `\n` escapes, 322 contain `{name}` placeholders filled by `fillLang` (single-pass; a value containing `{other}` is not rescanned), and 673 are template functions with `${}` interpolation and some plural branches (`count === 1 ? ...`).
- Rendering: `help.*` goes through `Help.svelte` into `alertMd` (Markdown). `alertNormal`, `alertConfirm` and `alertError` bodies go through `AlertComp.svelte`: `ParseMarkdown(a.msg)` then `{@html msg}`. `store2Boot.*` renders as plain text in `BootScreen.svelte`. Shell pages, labels and aria strings render as plain `{language.x}` text. Studio sampled strings use no markup.

### Likely unused or dynamically accessed keys

At least 80 leaves have no literal identifier reference in non-test source (`dead.json`, a lower bound because any use of a nested object's name counts all its children as used): Backup area 34 (`saveDamaged*`, `otherTabSaved*`, `internalBackup*`, `coldStorageCleanup*`, `persistentStorage*`, `saveReadFailed`), Memory 10, Plugin/Dev 9 (`pluginRisksInuserFriendly*`, `pluginRiskDetectedAlert`, `doNotInstall`, `continueAnyway`), Connections 8, Shared 12, Home 2 (`homeLinkWebsiteDescription`, `homeLinkDiscordDescription`), Studio 2, Settings 3 (`settingsShellModesHomeNote`, `settingsShellDataScopeBinOnly`, `settingsShellAdvAuxModel`). Some are dynamic (the `settingsShell*Names` maps, `help.*` by `key` prop). A copy pass does not touch a key until a call site is confirmed; removing dead keys is a separate ticket (keys are never removed by a copy pass).

## 8. Critical strings (leave their distinctions intact)

About 426 leaves match the critical key families: `store2Boot.*` and `store2*`, `backupFailed*`, `backupSizes*`, `backupPreset*`, `backupAlternatives*`, `backupBranches*`, `restoreAssetsSkipped*`, `restoreNoLockWarningConfirm`, `vault*` (keys written empty, MC-3074, MC-3076), `legacyPartial*`, `savingStopped*`, `saveStorageFull`, `saveCharacterNeverSavedNotice`, `saveDamaged*`, `exportFailed*`, `updateError*`, `encryptedBackupRefused`, `cardFileUnsafeLayout`, `settingsShellDataLeaveOut*` and `settingsShellDataKind*` (export omissions, MC-223, MC-774), `otherTabSaved*`, `duplicateChaId*`, `errors.coldStorage*`, `errors.secretRef*`, `connectionsKeyNoUndo`, `connectionsVertexEffect`, `pluginWarn`, `pluginRisks*`, `pluginVersionWarn`, `pluginV2Warning`, `toolApproval*`. The family match is by key name and is an estimate.

The sample reviewer found the loss/unavailable/partial/unchanged distinctions present where they apply (table in `rep-5.md`): for example `legacyPartialNotice` (unavailable, partial, disk unchanged), `store2Boot.noticeBackendUnavailable` (unavailable, "not lost", unchanged), `store2Boot.stoppedTitle` ("Nothing was changed"), `vaultExportKeysUnavailableNow` (keys written empty), `settingsShellDataLeaveOutAlternatives` (N saved as "(Branch)" chats, rest left out). Under MC-5601 these go through the ordinary batches; the review question 3 in the `ui-copy` skill (anything lost: consequence, count, distinction, remedy) is blocking for them, and I recommend a Sonnet reviewer with the maintainer's spot check on the critical subset of each batch.

## 9. Proposed batches

Counts are leaves in the key set (`batches.json`); batches overlap slightly (B1 and B2 share about 3 `studioPresetUndo*` keys) and critical keys counted in "Crit" are included inside their area batch. Risk class: low (labels, toasts), medium (strings with interpolation or plural logic, strings pinned by many tests), high (critical copy, boot/recovery text). Device look: needed when the string sits on a hard-to-reach screen or can change a layout.

| Batch | Key set | Leaves | Template fns | Test-pinned | Risk | Device look | Dependencies |
|---|---|---|---|---|---|---|---|
| B0 mechanical | typos (7), British spellings (about 20), `any more`/`anymore` (5): key list in section 4 and in `batches.json` | 38 | 5 | 4 | low | no | 4 pinned (`chatShellTogglesFavorites`, `chatShellTogglesFavRegion`, `chatShellTogglesChipsHead`, `patternTaskCancelled`); locale parity |
| B1 Studio history, undo, refusal, restore toasts | `studioHistory*`, `studioRefusal*`, `studioToast*`, `studioMembers*`, `studioPresetUndo*`, `studioScriptRestore*`, `studioScriptRevert*`, `studioRestore*`, `studioStep*` | 88 | 17 | 8 | low | no | `StudioScreen.history`, `studioToasts`, `StudioHistoryPanel`, `groupMembers.copy` tests; `studioScriptRestoreEarlierVisit` is referenced by key in `StudioRestoreSheet.loreLine.svelte.test.ts` |
| B2 Studio regex, preset, asset, lore, display notes | `studioRegex*`, `studioPreset*`, `studioAsset*`, `studioLore*`, `studioDisplay*`, `studioPortrait*`, `studioGreeting*`, `studioModAdv*`, `studioField*`, `studioEmotion*` | 438 | 126 | 46 | low | no (`studioAssetPoolWarning` toast: yes) | `regexEntry`, `fieldRegistry` and asset list tests; `studioRegexStage` pinned by history label tests |
| B3 Studio trigger builder and rest | `studioTg*` and remaining `studio*` | 309 | 67 | 27 | low | no | `studioTg*` tests assert key lists; sample found 0 flagged; likely no change |
| B4 Settings shell hints | `settingsShell*` | 472 | 47 | 61 | low | yes for `settingsShellDataMakeBackupHint` (confirm redundancy), persona builder step titles | `dataLeaveOutSheet.test.ts`, `DisplayShellPage.svelte.test.ts`, `PersonasShellPage.builder.svelte.test.ts` |
| B5 Legacy settings labels | `settingsPage.*`, `formating`, `language*`, `opt*`, `taskParam*` | 182 | 0 | 15 | low | no | locale parity; Title Case vs sentence case is a maintainer question |
| B6 Legacy help, setup, onboarding, usage | `help.*`, `setup.*`, `onboarding.*`, `usageStats.*`, `hotkeyDesc.*`, `bootstrap` | 315 | 12 | 18 | low to medium | yes for `usageStats.note`/`priceSource` (fit on the page) | Markdown/CBS tokens exact; the chat-style `setup.*` strings (`welcome`, `welcome2`, `chooseChatType`, `setupLaterMessage`) have no call site; other `setup.*` keys are used by the Welcome steps |
| B7 Chat shell and sidebar | `chatShell*`, `sb*`, `sidebarUi.*`, `partialEdit.*`, `keepAlive*`, `reply*`, `emotion*` | 451 | 67 | 118 | medium | no, except `chatShellToggleScopeInherit` | heaviest literal pinning (118 leaves); `keepAliveRepliesStopped` read by `keepAliveService.ts` (Android) |
| B8 Home, Hub, Realm | `home*`, `hub*`, `realm*` | 84 | 11 | 15 | low | yes (Home placement) | `MainMenu.*`, `HomeShell.stories` tests |
| B9 Memory | `lt*`, `chro*`, `hypa*`, `cold*` | 291 | 30 | 34 | low to medium | no | `HypaV3Modal*`, `ChroMemoryModal*`, `LongTextField*` tests; cold storage keys largely unused |
| B10 Triggers, patterns, CBS | `trigger*`, `pattern*`, `cbs*` | 347 | 15 | 25 | low | no | `{{}}` placeholders replaced at runtime; `triggerEffectDisplay.test.ts` |
| B11 Theme packs | `theme*`, `seasonal*`, `classic*`, `iris*`, `loadout*`, `promptDiff*` | 194 | 36 | 29 | low | no | `themePackInstallFlow.svelte.test.ts`, `ThemePackRow.svelte.test.ts` |
| B12 Plugin, module, dev, playground | `plugin*`, `module*`, `devTool.*`, `playground.*`, `alertComp.*` | 199 | 11 | 21 | medium (plugin and security prompts, MC-5600) | no | `DevTool.names` tests; `pluginWarn`/`pluginV2Warning`/`pluginVersionWarn` keep consequences |
| B13 Connections, models, tools | `connections*`, `nano*`, `model*`, `preset*`, `toolApproval*`, `prompt*`, `custom*` | 262 | 17 | 43 | low | no | `ConnectionsShellPage` tests; `toolApprovalDialog.svelte.test.ts` |
| B14 errors and alerts | `errors.*`, `alerts.*` | 208 | 33 | 22 | medium | no | `AlertComp` Markdown rendering; 20 "Please" and cold-storage strings |
| B15 Shared labels | everything else (upstream-inherited short labels, `utility`, `othersUi`, `uiCommon`) | 695 | 22 | 105 | low (little to change) | no | mostly leave alone; `sidebarWelcome`, `generatedByAIDisclaimer`, `noWebGPU`, `subtitlesWarning2` |
| B16 Backup, import, export, restore, update (non-critical part) | the area minus the critical families | 308 | 99 | 35 | low | yes for `updatePermissionExplain` (OS screen) | `update.android.test.ts` |
| B17 Critical copy (same batch path, MC-5601) | critical families above, 426 leaves inside their area batches | 426 | 99 | 39 | high | yes for boot and recovery text on a real Android profile | `bootText.test.ts` and many literal pins; Gate 2 reviewer checks distinctions, a lost distinction blocks |

Suggested order: B0 first (objective defects, low risk), then B14 and B12 (the "Please" and plugin prompts), B1, B2, B6, then areas by maintainer choice; B17 last, with its device look.

## 10. Open questions for the maintainer

1. Capitalization and typography are outside the six rule classes: Title Case vs sentence case (`settingsPage.*`, `sidebarUi.*`, `hypaAllocatedTokens`, `localNetworkMode`, `savePartialLocalBackup`) and straight vs curly quotes (28 curly leaves, Studio `studioTg*`). Should the copy passes normalize either, or leave them?
2. The `(s)` plural hack (58 leaves, mainly export omission lists and restore skips) and templates without a singular form (`keepAliveRepliesStopped`, `connectionsUsedByPresets`): rewrite, or leave?
3. `setup.*` (the retired "Airisu" chat setup) and the 80 unreferenced keys: confirm they are dead and decide on a removal ticket, or exclude them from the passes?
4. Should "Welcome to RisuTanium!" (`sidebarWelcome`) and "Continue your story" (`homeStoriesHeading`) keep their friendly tone as brand voice, or follow the philosophy strictly?
5. Korean: the maintainer proposes or approves each `ko` change; this audit lists no `ko` change. Batches B0 to B17 list the English keys only.

Decisions already recorded in this ticket: MC-5600 (plugin-facing strings fully in scope), MC-5601 (critical strings use the same batches), MC-5602 (the philosophy lives only in the `ui-copy` skill).

## 11. Verification

One independent `doc-verifier` check (`ui-copy-1043-v1`, own scripts, nothing reused) covered: the 3,310, 673 and 4,444 counts (its leaf total is 5,124, one higher, because it also counts the inline `rtbRestoreSideNames` object that this report drops), the pattern counts (confirmed except colour(s) 5 and cancelled 5, corrected above), the literal test pins (697 against 647, direction and size confirmed; per-key "pinned" notes corrected to "referenced by key"), the 80 unreferenced leaves (confirmed exactly; 11 of 12 spot keys unreferenced, `setup.welcome` by path rule), 12 verbatim quotes (all matched) and the rendering claims (confirmed; the plugin importer list gained `idlessCopyNotice.ts`). Not covered by the check: the area table, sample figures, batch counts, the critical-key count of 426, and the "Nothing was changed" and "just/simply" counts. Test file count is 3,471 in the verifier's glob and 3,477 in mine.
