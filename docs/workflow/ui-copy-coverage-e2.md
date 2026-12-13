# UI copy inventory, E2 (error and refusal text) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` 54f1d03e6. This page records the dispositions of the 447 paths of class E2 that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-e2-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2009, and the three `pickedAssetLimit` strings that #2003 owns.
2. Sharded the rest by flow (about 45 paths each). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Four adversarial lenses (meaning, overclaiming, length and accessibility, register) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit.
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged, `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and the one string with only an unreachable call site is reported under Needs review, not edited. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632).

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 443 | 51 | 384 | 8 | 0 |
| ja | 445 | 53 | 388 | 4 | 0 |
| cn | 444 | 65 | 377 | 2 | 0 |
| zh-Hant | 444 | 69 | 372 | 3 | 0 |
| de | 444 | 54 | 385 | 5 | 0 |
| es | 444 | 52 | 384 | 8 | 0 |
| vi | 443 | 50 | 388 | 5 | 0 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13)

49 English strings changed after the maintainer approved the list; the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `bootstrap.reportErrorQuestion` | Implies the error is sent and claims no personal data, but nothing is sent and up to 500 characters of lorebook text are shown. | Show diagnostic information to copy and report to the developer? This helps prevent the same error from happening again. (Includes only corrupted module info.) |
| `connectionsKeyWriteFailed` | 'Couldn't save the key' is also shown when Remove key fails. | Couldn't update the key. Try again. |
| `messageRenderFailed` | 'its original text is shown' is false in the first-message boundary. | This message could not be displayed properly. |
| `studioBannerUnreadable` | 'A copy was set aside and new history was started' is false when the banner shows at load (load:unreadable), before any save has set the copy aside. | Saved history for this character couldn't be read. It is set aside as a copy, and new history starts. |
| `utility.compactionFailed` | 'sent without a summary' is false for manual compaction failure. | Could not summarize earlier turns. |
| `utility.library.skills.refusal.not-updated` | Says 'skill' but the same key is shown for an MCP server's Accept update. | That entry has no update to accept. |
| `utility.scripts.writeRefusal.invalid` | Says 'can't be approved' after the user pressed Revoke. | This script's approval can't be changed. |
| `utility.servers.editor.failed` | 'Could not be saved' is shown when the LAN toggle or sign-in step fails, where no save was attempted. | The change could not be applied. |
| `utility.slash.compactUnavailable` | 'Check the task preset' is wrong for running, read-only or locked-rules reasons. | This conversation cannot be compacted right now. |
| `alerts.mcpStdioApprovalsUnreadable` | 'You will be asked again for each program' is loose: programs approved this session are not re-asked. | (location: string) =>             'The saved approvals for MCP programs could not be read, so they were left untouched and no approval will be saved until the app is restarted. Each program will be a... |
| `backupFailedFileKept` | 'could not be deleted by the app' is certain, but 'kept' also covers browser downloads (no delete attempted) and a still-writing native job. | (asset: string \| null) =>         '${asset === null ? 'The backup failed.' : 'The backup stopped because ${asset} changed or could not be read while it was being saved.'} The backup file is incomple... |
| `backupLoadRefusedLine` | 'Another backup' is imprecise: the refused item can be any opened or dropped file. | The file was not loaded: other work is still running. |
| `backupRestoreFailed` | 'The file may be corrupted' names a cause the app does not know. | Restore failed. |
| `cardUpdate.undoRefusal.groupWork` | 'busy replying' narrows the hasWorkIn check, which matches any registered work. | Can't undo: a group that lists this character is busy. |
| `cardUpdate.undoRefusal.work` | 'busy replying' overclaims: hasWorkIn matches any registration kind (reply, preview, take, tree edit, command). | Can't undo: this character is busy. |
| `chatShellFailReasonKey` | 'or was rejected' overclaims; the pre-send check never contacts the provider. | The API key is missing |
| `chatShellFlipRefusedWorking` | Names only trigger or button action; takes, tree edits and commands also block. | Work is still running in this chat. Try again when it finishes. |
| `hubLoadFailed` | 'Check your connection' presumes a connection cause. | Couldn't load RisuRealm. Try again. |
| `importTranslationCacheFailed` | 'Storage may be full' guesses a cause; any setItem exception counts as failed. | Imported {0} entries, but {1} entries failed to save. |
| `internalBackupUnreadable` | 'damaged or incomplete' states a cause not known for all reasons. | This backup could not be read, so it was not loaded. Your current data was not changed. |
| `pluginSettingsFile.reloadFailed` | 'The settings were saved' is not verified. | The settings were applied, but reloading the plugins failed: {error} |
| `presetKeepUnreadable` | States 'saved by a newer version' as fact; the app only knows the stored format is unreadable. | Restore points on this device are in a format this version cannot read, so they cannot be changed here. |
| `rtbRestoreLineSideFailed` | 'Data kept on this device' is untrue when the store was cleared or partly emptied (changed, clear-phase write-failed). | rtbRestoreLineSideFailed: (names: string[]) => '- Could not be written completely: ${names.join(', ')}', |
| `sbError` | 'from this text' blames the text, but engine-load failure and missing owner also show it. | The preview could not be made |
| `settingsShellHkUndoRefused` | 'The shortcut changed again' is inexact when a preset-slot Undo is refused because the preset was deleted or its slot changed. | This has changed since, so nothing was undone |
| `store2Boot.blockedExhausted` | States 'Another tab or an unfinished operation' as the cause, but boot only knows that classification kept changing. | Your storage kept changing while it was being opened, possibly because of another tab or an unfinished operation. |
| `studioAssetUndoFailed` | 'Couldn't undo this' asserts failure as fact, but when the undo run times out or returns an invalid outcome it may have completed. | Couldn't confirm the undo. |
| `studioRefusalUnknown` | 'anymore' implies the action once worked. | That can't be done. |
| `studioScriptsUnreadableRow` | 'This item isn't a trigger' is stronger than what is checked. | Studio can't read this item as a trigger. It is kept as it is. |
| `themePackInstallFailed` | 'could not be installed' is flat, but a throw after the record commit (for example in onActivate) can leave the pack installed. | Something went wrong while installing the theme pack. |
| `utility.editor.personaUnreadable` | 'saved by a newer version' is an unverified cause | This persona can't be read, so it can't be edited here. |
| `utility.library.page.limitRefusal.limitsUnreadable` | 'saved by a newer version of the app' is an unverified cause | The stored limits can't be read, so they can't be changed here. |
| `utility.library.page.limitsUnreadable` | 'saved by a newer version of the app' is an unverified cause | The stored limits can't be read. The defaults are enforced and nothing is changed. |
| `utility.library.page.unreadable` | States a newer app is needed, but any read failure triggers it; also used as the name in the delete confirm. | Unreadable entry |
| `utility.library.skills.configUnreadable` | Names a newer app as the cause, but wrong shape, wrong version or bad field types also trigger it. | (name) => 'The settings of the workspace "${name}" can't be read. Skills, deny rules and the preset are read-only here and are kept as they are.' |
| `utility.library.skills.refusal.config-unreadable` | Asserts a newer app saved the settings, but the gate also fires for malformed configs. | The settings of this workspace can't be read, so they can't be changed here. |
| `utility.library.skills.unreadableNote` | Says the entry needs a newer app, but bad fields, non-objects and a non-array list also make it unreadable. | This library entry can't be read. |
| `utility.refusalEntryFull` | Says the conversation has reached the largest size, but the guard predicts the next exchange will not fit. | This conversation is too large to save another exchange; start New. |
| `utility.refusalHooksCorrupt` | Shared with the evaluateBeforeSend error path, where the rules may be readable and opening Hooks need not fix anything. | Workspace rules can't be checked: open Hooks to review them. |
| `utility.scripts.approveRefusal.gone` | 'No longer in this workspace' is false when the scripts block is unreadable or newer. | That script isn't available. |
| `utility.servers.page.unreadable` | 'Needs a newer version' is asserted for any unreadable entry, including a malformed one. | Can't be read by this version of the app |
| `utility.servers.refusal.not-found` | 'No longer exists' is shown when the list or entry is unreadable, where the server may still exist. | That server isn't available. |
| `utility.servers.refusal.slot-name` | Opens with the character rule, which this refusal does not enforce; only two reserved names trigger it. | The names oauth-refresh and oauth-client-secret are reserved. |
| `utility.servers.refusal.unreadable-entry` | Asserts 'needs a newer version' though the entry may be corrupt or share an id. | This server can't be read by this version of the app, so it can't be changed here. |
| `utility.servers.secretUnavailable` | 'Try again in a moment' implies a transient cause the app does not know. | (server) => 'A secret for ${server} can't be read right now. Try again.' |
| `utility.servers.unavailableEntry` | Names only missing or newer-version; unreadable, corrupt, duplicate-id causes also reach it. | A server enabled in this workspace is missing or can't be read. |
| `utility.servers.workspace.refusal.unreadable-entry` | States newer version as fact; corrupt entries, duplicate ids and unreadable list also refuse. | That server can't be read. |
| `utility.servers.workspace.unreadableNote` | States newer version as the cause; corrupt, duplicate or unreadable-list rows also show this note. | This server can't be read by this version of the app. |
| `utility.sources.damagedHeading` | 'text is lost' implies permanent loss; the app only knows it could not read it. | Skipped because their text cannot be read |

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `cardUpdate.undoFailed` | 'Couldn't undo the update' asserts only that undo did not complete; adding a check-the-card hint would be new help text. |
| `chatShellLoadFailed` | In the renderer confirm the message rows stay empty, so 'This chat could not be loaded' is effectively true to the user and reload is the remedy. A new key plus 7 locales is not justified. Also listed under Needs review; the reason is in that table. |
| `chatShellFailDetail` | Vague label but true. Not misleading; rewording would be taste-only. |
| `chatShellFavouritesUnreadable` | While the note is visible the bytes are left or set aside, not deleted. The note does not outlive the claim. Reassurance stays; wording nit. |
| `chatShellFlipRefusedEditing` | Edge case; the instruction still applies to the common draft case and nothing else is misstated. |
| `hypaV3Modal.convertErrorChunkEmpty` | Real but a caller fix (pass i+1), not an English wording fix. Text stays true. Chunk position is developer-facing diagnostic. Flag caller to sonnet-coder; no English change. |
| `hypaV3Modal.convertErrorChunkNotArray` | Same as the empty-chunk key: caller-side offset, English still true. Not an English defect. Fix both callers together if at all. |
| `hypaV3Modal.convertErrorUnexpected` | Detail line carries the raw message; 'Unexpected error' marks an unknown cause, which is accurate. Mild redundancy only. |
| `hypaV3Modal.keepNewestUndoRefused` | A replaced holder means the summaries are no longer the post-removal ones; the message is true enough and the remedy is none. Narrow edge case. |
| `hypaV3Modal.reSummarizeRetryFailed` | Accurate and unshared; taste only. Keep. |
| `inlayErrorResponse` | Opaque, not false. Shell page already has the clear label. Flag for maintainer whether accessibility page should use the same label; no edit proposed here. Also listed under Needs review; the reason is in that table. |
| `moduleLoadFailed` | The wording stays true (module(s) not loaded, nothing done). The grammar defect needs a count or empty-name branch at the callers, and the function takes only a name. Flag for integrator, no English edit. |
| `othersUi.libraryUndoTrashRefused` | The text is true for all three causes. The reviewers' shorter 'no longer in the trash' would be false for re-trashed characters, so it is no improvement. Wording nit only. Also listed under Needs review; the reason is in that table. |
| `permissionDenied` | It states the outcome correctly. Casing is covered by MC-5630, which says not to mass-convert strings that are not otherwise changed. Adding a remedy would be new help text. |
| `playground.canvasContextFailed` | It breaks the 'outcomes, not implementation details' rule but is not false. If the maintainer wants it changed, "Couldn't prepare the image for translation." is true, but no proposal is made because the claim is minor. Also listed under Needs review; the reason is in that table. |
| `pluginImportUndoFailed` | 'Couldn't undo the import.' is true in all three states because the import is not fully undone. The partial versus unchanged distinction would need separate keys at the callers, which is beyond an English edit. Flag it. |
| `pluginsPage.resultFailed` | The English reads naturally with the name list. The '(s)' fix is banned (MC-5631), and only the locale verbs and counters need handling, which is not an English defect. A proper plural branch would be a caller change. |
| `presetKeepUnavailable` | Read errors can be transient; 'right now' is mild and the outcome (not available, nothing changed) holds for all reasons. Wording nit only. |
| `providerPermissionDenied` | A remembered denial is still the user's decision; the plugin context makes 'provider' clear enough. Wording nit. |
| `replyFailedElsewhere` | Not landing as text is a failed reply from the reader's view; the neutral alternative adds nothing actionable. |
| `replyNotificationsBlocked` | enabled=false is the OS-level notification state, so 'off in Android settings' is accurate in practice and the tap remedy is documented behavior. Also listed under Needs review; the reason is in that table. |
| `returnCSSError` | Short conventional label next to other Advanced checkboxes; the Title Case nit is not worth a mass change (MC-5630). |
| `showErrorDetails` | Casing only. MC-5630 says do not mass-convert strings you are not otherwise changing; normalize with the area batch, together with hideErrorDetails. |
| `sidebarUi.modelsFetchError` | The string makes no false claim on any reachable path. It is dead copy, and removing it belongs to ticket #1048 (MC-5632). No wording fix. Also listed under Needs review; the reason is in that table. |
| `store2Boot.blockedStanding` | The text states a fact (a marker remains) and a harmless remedy that fits all three reasons. Reload is included. It makes no false claim, and per-reason splitting would add copy. Also listed under Needs review; the reason is in that table. |
| `store2Boot.peerNoSaveBlockedCount` | An unlikely edge. The sentence stays grammatical, and a plural branch would need a new key. No change. |
| `studioBiasUnreadable` | Rows are locked when unreadable (add and row inputs disabled), so 'read-only here' is true. Preset form (StudioPresetBiasField:185) has no Repair button; naming it would be false there. Also listed under Needs review; the reason is in that table. |
| `studioTgUnreadable` | 'Unreadable' matches the engine's not-parsed sense and sibling keys (studioTgUnreadableCount, reason keys); 'Ignored' would split the cluster. Row's reason line already explains orphan and blank cases. Needs a joint fix... Also listed under Needs review; the reason is in that table. |
| `studioPresetUndoRefused` | 'The list changed since' is a terse toast fragment that still reads as complete English. The meaning is true for every path mapped to it, and all seven locales already render 'since then'. Wording nit only. |
| `themePackRefusePackTooLarge` | A file over the cap on disk would unpack to at least that size in practice. Reviewers also rated it low priority, and the refusal and remedy are the same. |
| `utility.hooks.configUnreadable` | Each panel has its own key; the hooks text only appears in the Hooks panel. Claim wrong. |
| `utility.hooks.refusal.bad-entry` | The lead sentence 'not allowed' is cause-neutral and the limits are correct reference facts. A cause-neutral rewrite needs product choice about listing rules; wording nit only. Also listed under Needs review; the reason is in that table. |
| `utility.hooks.refusal.config-unreadable` | Single caller, text is cause-neutral and true. Tracer claim was about display location, not the string. |
| `utility.hooks.refusal.list-unreadable` | Wording matches the button label and tells the person the action. Distinction rule by rule versus block is a nit. |
| `utility.hooks.refusal.too-many` | Both limits are correct and sentence is a limits statement, true for either path. A shared key giving the full limits is acceptable; low severity. |
| `utility.library.skills.refusal.bad-entry` | The shared key covers several causes with a common outcome; a specific text would be wrong for the others. Draft stays in the field. |
| `utility.scripts.refusal.not-found` | Edit is shown only for rows with row.edit; only a stale row of a removed script reaches this, where 'no longer in the list' is accurate. Rewrite is vaguer. |
| `utility.scripts.approvalsReadFailed` | Generic remedy is still true (reopening retries). Wording nit only; keep. |
| `utility.scripts.refusal.bad-entry` | Reachable only in a rare internal case. The common case does mark fields, so the remedy is useful. Keep. |
| `utility.servers.refusal.name` | Control characters are rarely typed. The message is the correct remedy for the common cases. Adding the clause would add help text. Keep. |
| `utility.servers.refusal.not-admitted` | The text is true for the common case and gives the remedy; the field already shows what is entered. Taste-level gap, no false statement. |
| `utility.toolAudit.clearBlocked` | Unwritable here means unreadable or newer, which 'cannot be read by this version' covers. No separate storage-unwritable cause is mapped. Keep. Also listed under Needs review; the reason is in that table. |
| `utility.workspaces.refusedHeading` | A grammar slip in a reachable case, no wrong claim. MC-5631 says to add a plural branch where the call site has the count, so a fix is offered. |
| `vaultExportKeysUnavailableNow` | Awkward phrasing only, with no false statement; the consent text is critical, so keep it. |
| `vaultKeyTemporarilyUnavailable` | The key is not yet decrypted, so retry is a reasonable remedy and the key name says temporarily. Keep. |
| `vaultKeyTemporarilyUnavailableHint` | The clause is conditional on decryption and the re-entry state has a separate string, so it is not a false promise. Keep. Also listed under Needs review; the reason is in that table. |

## Edited pairs (394)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `alerts.mcpStdioApprovalsUnreadable` | ko | New English says each program is asked about once until restart; ko still says asked again per program. |
| `alerts.mcpStdioApprovalsUnreadable` | ja | New English: each program asked once until restart; current ja says asked again each time. Rewritten to match. |
| `alerts.mcpStdioApprovalsUnreadable` | cn | English changed: each program is now asked about once until restart, not asked again; cn must say so. |
| `alerts.mcpStdioApprovalsUnreadable` | zh-Hant | English changed: saved approvals are lost, but each program is asked once until restart; current says asked again every time. |
| `alerts.mcpStdioApprovalsUnreadable` | de | New English says each program is asked about once until restart; old de 'erneut gefragt' is the loose wording. |
| `alerts.mcpStdioApprovalsUnreadable` | es | English now says each program is asked once until restart; locale still says asked again for each program. |
| `alerts.mcpStdioApprovalsUnreadable` | vi | English changed: 'asked again for each program' became 'asked about once until then'; vi must say the same. |
| `backupFailedFileKept` | ko | New English: app did not delete the file; delete it yourself if it exists. ko still says app could not delete. |
| `backupFailedFileKept` | ja | New English: app did not delete the file; delete it yourself if it exists. Current ja says deletion failed, lacks the conditional. |
| `backupFailedFileKept` | cn | English changed: app did not delete the file; delete it yourself if it exists. cn still says the app could not delete it. |
| `backupFailedFileKept` | zh-Hant | English changed: app did not delete the file, and user deletes it only if it exists; current claims it could not delete. |
| `backupFailedFileKept` | de | New English: app did not delete the file, and delete it only if it exists; old de says 'could not delete'. |
| `backupFailedFileKept` | es | New English: app did not delete the file, and user deletes it only if it exists. |
| `backupFailedFileKept` | vi | English changed: app 'did not delete' (not 'could not') and 'delete yourself if it exists'; current vi states the old certainty. |
| `backupLoadRefusedLine` | ko | New English says 'The file was not loaded'; ko still says 'another backup'. |
| `backupLoadRefusedLine` | ja | New English says 'The file was not loaded'; current ja says another backup. |
| `backupLoadRefusedLine` | cn | English changed from 'Another backup' to 'The file'; any opened or dropped file can be refused. |
| `backupLoadRefusedLine` | zh-Hant | English changed to 'The file was not loaded'; current says another backup. |
| `backupLoadRefusedLine` | de | New English says 'The file was not loaded'; de still says another backup. |
| `backupLoadRefusedLine` | es | New English says 'The file was not loaded'; locale says 'otro respaldo'. |
| `backupLoadRefusedLine` | vi | English changed from 'Another backup' to 'The file'; vi must match the new English. |
| `backupRestoreFailed` | ko | New English is 'Restore failed.'; ko omits the object and asks a guessed-cause question. Matches ko restore term 복원. |
| `backupRestoreFailed` | ja | New English drops the corruption guess; current ja still names a possible corrupted file. |
| `backupRestoreFailed` | cn | English is now 'Restore failed.'; cn omits the object ('失败。') and still guesses corruption as a question. |
| `backupRestoreFailed` | zh-Hant | English changed to 'Restore failed.'; current lacks the object and asks a guessed cause as a question. |
| `backupRestoreFailed` | de | New English is 'Restore failed.'; de lacks the object and drops the cause question. |
| `backupRestoreFailed` | es | New English is just 'Restore failed.'; the hedged corruption cause must go. |
| `backupRestoreFailed` | vi | English now 'Restore failed.' with no guessed cause; current vi lacks the object and asks a question. Uses vi 'khôi phục'. |
| `bootstrap.reportErrorQuestion` | ko | Keep maintainer's first two lines (already say copy info in next popup); third line must drop the 'no other info' claim per new English. |
| `bootstrap.reportErrorQuestion` | ja | New English offers diagnostic info to copy, nothing sent, no personal-data claim; current ja says report and claims no personal data. |
| `bootstrap.reportErrorQuestion` | cn | English changed: asks to show diagnostic information to copy and report, nothing is sent; 'no personal data' claim removed. |
| `bootstrap.reportErrorQuestion` | zh-Hant | English changed: asks to show diagnostic info to copy, nothing is sent, no 'no personal data' claim. |
| `bootstrap.reportErrorQuestion` | de | New English asks to show diagnostic info to copy and report; drops 'no personal data'. Sie register kept. |
| `bootstrap.reportErrorQuestion` | es | New English asks to show diagnostic information to copy and report; drops 'no personal data'. |
| `bootstrap.reportErrorQuestion` | vi | English changed to showing diagnostics to copy, no personal-data claim. Adopted verifier's form: sibling resetLorebookQuestion confirm uses 'Bạn có muốn ... không?'. Meaning and newlines kept. |
| `cardUpdate.undoRefusal.editedSince` | cn | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays: the rest of the flow (refusal.trashed, updated, restored, sheetIntro) says 回收站, and renaming it everywhere is a terminolog... |
| `cardUpdate.undoRefusal.editedSince` | zh-Hant | Inconsistent punctuation: ASCII colon where the file uses full-width ：; same fix as accepted cn edits. |
| `cardUpdate.undoRefusal.gone` | cn | Full-width colon, as the other undoRefusal strings of this block. The 你 to 您 change was dropped: no other string of this flow fixes a register, so there is no same-flow basis (Gate 2). |
| `cardUpdate.undoRefusal.gone` | zh-Hant | ASCII colon vs file's full-width pattern. Pronoun 你 left: the file mixes 你 and 您 in clusters, so not clearly wrong. |
| `cardUpdate.undoRefusal.group` | cn | ASCII colon inconsistent with the file's full-width colon in the same pattern. |
| `cardUpdate.undoRefusal.group` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.groupWork` | ko | New English says group is 'busy', not replying; ko says responding. Use 작업 진행 중, as sibling update refusal does. |
| `cardUpdate.undoRefusal.groupWork` | ja | New English says the group is busy, not replying; current ja says replying. |
| `cardUpdate.undoRefusal.groupWork` | cn | English changed to 'busy' (any registered work); cn says replying. Full-width colon, as the other eight undoRefusal strings of this block. |
| `cardUpdate.undoRefusal.groupWork` | zh-Hant | English changed to 'busy' (any registered work), not replying; matches 更新 sibling wording 正在執行工作. Full-width colon, as the other undoRefusal strings of this block. |
| `cardUpdate.undoRefusal.groupWork` | de | New English says the group is busy, not replying; any registered work blocks. |
| `cardUpdate.undoRefusal.groupWork` | es | New English says the group is busy, not replying. |
| `cardUpdate.undoRefusal.groupWork` | vi | English changed from 'busy replying' to 'busy'; vi 'đang trả lời' is now narrower than the source. |
| `cardUpdate.undoRefusal.restore` | cn | ASCII colon inconsistent with the file's full-width colon in the same pattern. |
| `cardUpdate.undoRefusal.restore` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.snapshotGone` | cn | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays, see editedSince (Gate 2). |
| `cardUpdate.undoRefusal.snapshotGone` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.stub` | cn | ASCII colon inconsistent with the file's full-width colon in the same pattern. |
| `cardUpdate.undoRefusal.stub` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.trashed` | cn | Full-width colon, as the other undoRefusal strings of this block. 回收站 stays, see editedSince (Gate 2). |
| `cardUpdate.undoRefusal.trashed` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.unreadable` | cn | ASCII colon inconsistent with the file's full-width colon in the same pattern. |
| `cardUpdate.undoRefusal.unreadable` | zh-Hant | Inconsistent punctuation: ASCII colon vs the file's full-width ：. |
| `cardUpdate.undoRefusal.work` | ko | New English says character is 'busy', not replying; ko says responding. Align with sibling update refusal wording. |
| `cardUpdate.undoRefusal.work` | ja | New English says the character is busy, not replying; current ja says replying. |
| `cardUpdate.undoRefusal.work` | cn | English changed to 'busy' (any registered work); cn says replying. Full-width colon, as the other eight undoRefusal strings of this block. |
| `cardUpdate.undoRefusal.work` | zh-Hant | English changed to 'busy' (any registered work), not replying. Full-width colon, as the other undoRefusal strings of this block. |
| `cardUpdate.undoRefusal.work` | de | New English says the character is busy, not replying; any registered work blocks. |
| `cardUpdate.undoRefusal.work` | es | New English says the character is busy, not replying. |
| `cardUpdate.undoRefusal.work` | vi | English changed from 'busy replying' to 'busy'; vi 'đang trả lời' overclaims against the new source. |
| `chatShellFailReasonKey` | ko | New English drops 'or was rejected' (pre-send check never contacts provider); ko still claims rejection. |
| `chatShellFailReasonKey` | ja | New English says only the key is missing; current ja adds rejection. |
| `chatShellFailReasonKey` | cn | English changed to 'The API key is missing'; the pre-send check never tests rejection, so drop '或被拒绝'. |
| `chatShellFailReasonKey` | zh-Hant | English changed to 'The API key is missing'; drop the unverified 'rejected' claim. |
| `chatShellFailReasonKey` | de | New English is 'The API key is missing'; drop the rejected claim. |
| `chatShellFailReasonKey` | es | New English only says the API key is missing; rejection claim removed. |
| `chatShellFailReasonKey` | vi | English changed to 'The API key is missing'; vi must drop the unguaranteed 'rejected' claim. |
| `chatShellFailRetry` | ja | Inconsistent term: same English 'Try again' is 再試行 in chatShellRetry; align button wording. |
| `chatShellFlipRefusedDraft` | de | Register: du in a Sie flow; sibling FlipRefused strings use Sie. |
| `chatShellFlipRefusedWorking` | ko | New English says generic 'Work is still running'; ko still names only trigger or button action. |
| `chatShellFlipRefusedWorking` | ja | New English says generic work is running; current ja names only triggers or button actions. |
| `chatShellFlipRefusedWorking` | cn | English changed to generic 'Work is still running'; cn still names only triggers and button actions. |
| `chatShellFlipRefusedWorking` | zh-Hant | English changed to generic 'Work is still running'; current names only trigger or button action. |
| `chatShellFlipRefusedWorking` | de | New English says generic 'Work is still running'; de names only trigger or button action. |
| `chatShellFlipRefusedWorking` | es | New English says work is still running; locale names only trigger or button action. |
| `chatShellFlipRefusedWorking` | vi | English changed from 'trigger or button action' to generic 'Work is still running'; vi named only those two kinds. |
| `connectionsKeyWriteFailed` | ko | New English says 'update' (key also fails on Remove key); ko still says 저장 (save). |
| `connectionsKeyWriteFailed` | ja | New English says 'update' (also covers Remove key); current ja says save. |
| `connectionsKeyWriteFailed` | cn | English changed from 'save' to 'update' because Remove key also shows it; cn still says save. |
| `connectionsKeyWriteFailed` | zh-Hant | English changed to 'Couldn't update the key' so it fits Remove key failure too. |
| `connectionsKeyWriteFailed` | de | English changed, so the string is rewritten in Sie, the file's majority register (Gate 2). |
| `connectionsKeyWriteFailed` | es | New English says 'update' since it also covers Remove key failure. |
| `connectionsKeyWriteFailed` | vi | English changed from 'save' to 'update' (also shown when Remove key fails); vi 'lưu' no longer matches. |
| `hubLoadFailed` | ko | English changed: connection-check clause removed; ko now matches new English. |
| `hubLoadFailed` | ja | New English drops the connection cause; ja must match the new English meaning. |
| `hubLoadFailed` | cn | English changed: drops the presumed connection cause; new text mirrors the new English. |
| `hubLoadFailed` | zh-Hant | New English drops the connection cause; locale must match it. |
| `hubLoadFailed` | de | English changed: connection cause removed; German must match new English, Sie register kept. |
| `hubLoadFailed` | es | English changed; locale must match new English and drop the presumed connection cause. |
| `hubLoadFailed` | vi | English changed: connection cause removed; Hãy matches adjacent hubOffline register. |
| `hypaV3Modal.convertErrorMessage` | ko | Spelling: dependent noun 데 must be spaced from 하는 (변환하는데 is the connective form); meaning and {0} unchanged. |
| `importTranslationCacheFailed` | ko | English changed: guessed cause 'Storage may be full' removed; placeholders kept. |
| `importTranslationCacheFailed` | ja | New English removes the guessed 'storage may be full' cause; placeholders kept. |
| `importTranslationCacheFailed` | cn | English changed: removes the guessed 'storage may be full' cause; placeholders kept. |
| `importTranslationCacheFailed` | zh-Hant | New English removes the guessed 'storage may be full' cause. |
| `importTranslationCacheFailed` | de | English changed: guessed 'storage full' cause removed; placeholders {0},{1} kept. |
| `importTranslationCacheFailed` | es | English changed; remove the guessed full-storage cause to match new English. |
| `importTranslationCacheFailed` | vi | English changed: guessed 'storage may be full' sentence removed. |
| `internalBackupLeftOutUnreadable` | ja | Caller prepends a count ('${n} text'); ja has no counter so it reads '3 このバージョン...'. Add 件の to match ko and legacyPartialUnreadable. |
| `internalBackupUnreadable` | ko | English changed from 'damaged or incomplete' to 'could not be read'; unchanged-data sentence kept. |
| `internalBackupUnreadable` | ja | New English says 'could not be read' instead of damaged or incomplete; unchanged-data statement kept. |
| `internalBackupUnreadable` | cn | English changed: 'damaged or incomplete' replaced by 'could not be read'; unchanged-data claim kept. |
| `internalBackupUnreadable` | zh-Hant | New English says 'could not be read', not 'damaged or incomplete'. |
| `internalBackupUnreadable` | de | English changed from 'damaged or incomplete' to 'could not be read'; unchanged-data sentence kept. |
| `internalBackupUnreadable` | es | English changed; drop the unknown cause 'dañada o incompleta', keep unchanged-data statement. |
| `internalBackupUnreadable` | vi | English changed: 'could not be read' replaces damaged-or-incomplete cause claim. |
| `keiImageProviderUnavailable` | zh-Hant | Inconsistent term: zh-Hant uses 供應商 for provider and 圖片 for image (sdProvider label 圖片生成供應商), not 提供商/圖像. |
| `messageRenderFailed` | ko | English changed: 'original text is shown' claim removed (false in first-message boundary). |
| `messageRenderFailed` | ja | New English drops the 'original text is shown' claim, untrue in the first-message boundary. |
| `messageRenderFailed` | cn | English changed: drops the untrue 'original text is shown' claim. |
| `messageRenderFailed` | zh-Hant | New English drops the 'original text is shown' claim. |
| `messageRenderFailed` | de | English changed: 'original text is shown' claim removed (false in first-message boundary). |
| `messageRenderFailed` | es | English changed; remove claim that original text is shown. |
| `messageRenderFailed` | vi | English changed: 'original text is shown' claim removed. |
| `partialEdit.matchFailedMessage` | zh-Hant | Sentence lacks closing punctuation, inconsistent with the file's other full sentences; meaning unchanged. |
| `partialEdit.matchFailedMessage` | es | Drops 'this text' from English, leaving no object (meaning drop). Restore only that; keep existing 'Por favor' and 'función' (used elsewhere in es, taste-only to remove). |
| `playground.canvasContextFailed` | zh-Hant | Wrong term: 'context' (canvas 2D context) rendered as 內容 (content); 上下文 is correct. English jargon itself unchanged. |
| `pluginSettingsFile.reloadFailed` | ko | English changed from 'saved' to 'applied'; {error} kept. |
| `pluginSettingsFile.reloadFailed` | ja | New English says 'applied' not 'saved' (save unverified); {error} kept. |
| `pluginSettingsFile.reloadFailed` | cn | English changed: 'saved' becomes 'applied'; {error} kept. |
| `pluginSettingsFile.reloadFailed` | zh-Hant | New English says 'applied', not 'saved'; {error} kept. |
| `pluginSettingsFile.reloadFailed` | de | English changed from 'saved' to 'applied'; {error} kept. |
| `pluginSettingsFile.reloadFailed` | es | English changed from saved to applied; locale must match, {error} kept. |
| `pluginSettingsFile.reloadFailed` | vi | English changed from saved to applied; {error} kept. |
| `pluginsPage.resultFailed` | de | Plural hack 'konnte(n)' (MC-5631); count is a number of plugins, so use a verb-free form valid for any count. |
| `pluginsPage.resultFailed` | es | Plural form: {count} is a bare number, so singular 'No se pudo comprobar 3' disregards plural; count-neutral wording avoids it. |
| `presetDeleteStoreFailed` | zh-Hant | Term consistency: preset object is 預設集 in neighbouring preset-keep strings (presetTrashInList, presetRestored); 預設 is the slash-kind word. |
| `presetKeepUnreadable` | ko | New English states only that the format is unreadable; current ko asserts 'newer version' cause. |
| `presetKeepUnreadable` | ja | English changed: cause is now unreadable format, not 'newer version'; old ja asserted newer version. |
| `presetKeepUnreadable` | cn | English changed: states unreadable format instead of unverified 'newer version' cause; cn must follow new English. |
| `presetKeepUnreadable` | zh-Hant | Locale asserts 'newer version'; new English says only that the format is unreadable. Must match new English. |
| `presetKeepUnreadable` | de | New English drops the 'newer version' claim; German must say unreadable format. |
| `presetKeepUnreadable` | es | English changed: states unreadable format, not 'newer version'; current es asserts the old cause. |
| `presetKeepUnreadable` | vi | English changed: states unreadable format, not 'newer version'; current vi asserts the dropped cause. |
| `rtbRestoreLineSideFailed` | ko | New English drops 'kept on this device'; current ko overclaims for cleared or partly emptied stores. |
| `rtbRestoreLineSideFailed` | ja | English changed: 'kept on this device' dropped; ja must not claim data was kept. |
| `rtbRestoreLineSideFailed` | cn | English changed: dropped 'kept on this device' claim; cn must drop 保留在此设备上. |
| `rtbRestoreLineSideFailed` | zh-Hant | New English drops 'Data kept on this device', which overclaims after cleared stores; interpolation and signature unchanged. |
| `rtbRestoreLineSideFailed` | de | New English drops the untrue 'kept on this device' claim; German must match the shorter text. |
| `rtbRestoreLineSideFailed` | es | English changed: drops 'kept on this device' claim; es must follow. |
| `rtbRestoreLineSideFailed` | vi | English changed: 'kept on this device' dropped; vi must not claim data was kept. Interpolation unchanged. |
| `sbError` | ko | New English drops 'from this text'; ko must stop blaming the text. |
| `sbError` | ja | English changed: 'from this text' removed; ja must no longer blame the text. |
| `sbError` | cn | English changed: 'from this text' removed; cn must not blame the text. |
| `sbError` | zh-Hant | New English drops 'from this text'; locale still blames the text. |
| `sbError` | de | New English no longer blames the text; German must drop 'Aus diesem Text'. |
| `sbError` | es | English changed: 'from this text' removed; es still blames the text. |
| `sbError` | vi | English changed: 'from this text' removed; vi must not blame the text. |
| `settingsShellHkUndoRefused` | ko | New English is generic ('changed since'); ko no longer says the shortcut changed again. |
| `settingsShellHkUndoRefused` | ja | English changed to 'This has changed since'; ja 'shortcut changed again' no longer matches. |
| `settingsShellHkUndoRefused` | cn | English changed to 'This has changed since'; cn no longer says the shortcut changed again. |
| `settingsShellHkUndoRefused` | zh-Hant | New English says 'This has changed since', not 'shortcut changed again'; must match for preset-slot refusals. |
| `settingsShellHkUndoRefused` | de | New English generalizes beyond 'shortcut changed again' (deleted preset case); German must follow. |
| `settingsShellHkUndoRefused` | es | English changed to 'This has changed since'; es still says the shortcut changed again. |
| `settingsShellHkUndoRefused` | vi | English changed: generic 'This has changed since' covers shortcut and preset-slot undo; nothing undone kept. |
| `slashFailAmbiguous` | cn | Half-width colon in Chinese text; neighbouring slash strings use full-width punctuation (inconsistent punctuation). |
| `slashFailAmbiguous` | zh-Hant | Punctuation: half-width colon after Chinese; zh-Hant is about 95% full-width, and sibling slashFailCustomLimit uses full-width. Interpolations unchanged. |
| `slashFailArchived` | cn | Half-width comma in Chinese sentence; other slash strings use full-width punctuation. |
| `slashFailArchived` | zh-Hant | Punctuation: half-width comma in Chinese sentence; locale is overwhelmingly full-width. Meaning unchanged. |
| `slashFailColdChat` | de | Wrong term: 'im Speicher' reads as memory (slashFail memory strings); the app and de use 'archiviert' for archived chats. |
| `slashFailCustomUnknown` | cn | Half-width colon in Chinese text; other slash strings use full-width punctuation. |
| `slashFailCustomUnknown` | zh-Hant | Punctuation: half-width colon after Chinese; sibling slashFailCustomLimit uses full-width. Interpolations unchanged. |
| `slashNoticeAutoDenied` | cn | Half-width commas in Chinese sentence; other slash strings use full-width punctuation. |
| `slashNoticeAutoDenied` | zh-Hant | Punctuation: half-width comma in Chinese sentence; locale is overwhelmingly full-width. Placeholder and quotes unchanged. |
| `stackTraceTranslationFailed` | zh-Hant | Missing final full stop; every other sentence in this locale and the English ends with one. Meaning otherwise matches. |
| `store2Boot.blockedExhausted` | ko | New English hedges the cause ('possibly because'); ko must say storage kept changing, cause only possible. |
| `store2Boot.blockedExhausted` | ja | English changed: cause is now only possible; ja stated it as fact. |
| `store2Boot.blockedExhausted` | cn | English changed: cause is now only possible, not asserted; cn must say 可能. |
| `store2Boot.blockedExhausted` | zh-Hant | New English states cause as possible, not fact; locale must follow. Keeps 儲存空間 and register. |
| `store2Boot.blockedExhausted` | de | New English hedges the cause as possible; German must say 'möglicherweise' instead of asserting it. |
| `store2Boot.blockedExhausted` | es | English changed: cause is now hedged ('possibly'); es states it as fact. |
| `store2Boot.blockedExhausted` | vi | English changed: cause is now hedged ('possibly'); vi must not state it as fact. |
| `studioAssetUndoFailed` | ko | New English says the undo could not be confirmed; ko says it failed, which timeouts do not guarantee. |
| `studioAssetUndoFailed` | ja | English changed to 'Couldn't confirm the undo'; ja asserted failure as fact. |
| `studioAssetUndoFailed` | cn | English changed to 'Couldn't confirm the undo'; cn asserted failure as fact. |
| `studioAssetUndoFailed` | zh-Hant | New English 'Couldn't confirm the undo' (result unknown on timeout); locale asserts failure. 復原 matches other undo strings. |
| `studioAssetUndoFailed` | de | New English says the undo could not be confirmed, not that it failed; German must match. |
| `studioAssetUndoFailed` | es | English changed to 'Couldn't confirm the undo'; es still asserts failure as fact. |
| `studioAssetUndoFailed` | vi | English changed: result unknown on timeout; vi must say undo could not be confirmed, not that it failed. |
| `studioBannerUnreadable` | ko | New English is present tense (copy and new history happen at next save); ko past tense overclaims. |
| `studioBannerUnreadable` | ja | English changed to present tense; ja past tense claimed copy already made at load. |
| `studioBannerUnreadable` | cn | English changed to present tense; cn past-tense claim of an existing copy is untrue at load. |
| `studioBannerUnreadable` | zh-Hant | New English is present tense (copy made at next save); locale claims it already happened. |
| `studioBannerUnreadable` | de | New English uses present tense (copy made at next save); German must stop claiming it already happened. |
| `studioBannerUnreadable` | es | English changed to present tense; es past tense claims copy already set aside. |
| `studioBannerUnreadable` | vi | English changed: present tense, copy not yet made at load; vi past-tense claim is now wrong. |
| `studioPresetUndoRefused` | cn | Punctuation inconsistent with cn undo siblings (settingsShellPersonaUndoRefused, studioTgCarryUndoRefused): ASCII colon inside Chinese text; use full-width colon. |
| `studioPresetUndoRefused` | zh-Hant | ASCII colon inside Chinese text is inconsistent with full-width colons used elsewhere in this locale; wording otherwise matches English. |
| `studioRefusalUnknown` | ko | New English drops 'anymore'; Korean must drop 더 이상 to match. |
| `studioRefusalUnknown` | ja | English changed (dropped 'anymore'); ja still says もう. Rewritten to match new English. |
| `studioRefusalUnknown` | cn | New English drops 'anymore'; cn 已无法 still implies it once worked. Rewrite to match. |
| `studioRefusalUnknown` | zh-Hant | English changed to 'That can't be done.'; drop 已 (anymore) so it no longer implies it once worked. |
| `studioRefusalUnknown` | de | New English drops 'anymore'; German 'nicht mehr' must go to match meaning. |
| `studioRefusalUnknown` | es | New English drops 'anymore'; es 'ya no' must go to match it. |
| `studioRefusalUnknown` | vi | English changed to "That can't be done."; drop "nữa" (anymore) so vi matches new English. |
| `studioScriptsUnreadableRow` | ko | New English says Studio can't read it as a trigger; matches sibling studioScriptsUnreadable wording. |
| `studioScriptsUnreadableRow` | ja | Follows new English ('can't read this item as a trigger'). Adjacent ja siblings (studioScriptsUnreadable, ...Blocks) write Studio unspaced before particles, so adopt the revision. |
| `studioScriptsUnreadableRow` | cn | New English says Studio can't read it as a trigger; cn asserts it is not one. Studio term matches line 2631. |
| `studioScriptsUnreadableRow` | zh-Hant | English changed to 'Studio can't read this item as a trigger'; avoids the unverified 'is not a trigger' claim. Matches sibling Studio wording. |
| `studioScriptsUnreadableRow` | de | New English says Studio can't read the item as a trigger; the old 'is no trigger' claim is gone. |
| `studioScriptsUnreadableRow` | es | New English says Studio can't read it as a trigger; current text asserts it is not one. Matches 'Studio no puede' usage. |
| `studioScriptsUnreadableRow` | vi | English changed: Studio can't read this item as a trigger; vi must say reading failed, not that it isn't one. |
| `themePackInstallFailed` | ko | New English is cause-neutral and no longer claims not installed; keeps the -요 register of themePack strings. |
| `themePackInstallFailed` | ja | English changed to 'Something went wrong while installing'; ja still claims not installed. Matches new English, term テーマパック kept. |
| `themePackInstallFailed` | cn | New English is a neutral 'something went wrong'; current cn still claims it could not be installed. |
| `themePackInstallFailed` | zh-Hant | English changed to 'Something went wrong while installing'; current text flatly claims not installed. |
| `themePackInstallFailed` | de | New English no longer claims the pack was not installed; German must drop 'nicht installiert werden'. |
| `themePackInstallFailed` | es | New English no longer claims the pack was not installed; es must follow. |
| `themePackInstallFailed` | vi | English changed to "Something went wrong while installing the theme pack."; vi must drop the flat not-installed claim. |
| `themePackRefuseNotThisKind` | de | Current de.ts has capital 'Ihre', reading as the user's own manifest; the ZIP's is meant (English 'its'). Lowercase 'ihre' fixes meaning; literal key and value untouched. |
| `themePackRefusePackTooLarge` | ko | Adds unsupported claim (typical packs much smaller) and drops English's 'the most a theme pack may hold' limit statement; restore English meaning. |
| `utility.compactionFailed` | ko | New English removes the false 'sent without a summary' claim for manual compaction. |
| `utility.compactionFailed` | ja | English changed, dropping 'sent without a summary'; ja must drop the false sent claim. |
| `utility.compactionFailed` | cn | New English drops 'sent without a summary'; cn must drop the false sent claim for manual compaction. |
| `utility.compactionFailed` | zh-Hant | English changed to 'Could not summarize earlier turns.'; remove the 'sent without summary' clause. |
| `utility.compactionFailed` | de | New English drops 'sent without a summary', false for manual compaction. |
| `utility.compactionFailed` | es | New English drops 'sent without a summary'; es must drop 'se envió sin resumen'. |
| `utility.compactionFailed` | vi | English changed: removed "sent without a summary"; vi must match new English. |
| `utility.editor.personaUnreadable` | ko | New English drops the unverified newer-version cause; Korean must say unreadable instead. |
| `utility.editor.personaUnreadable` | ja | English changed to unreadable cause; ja asserted unverified newer-version cause. |
| `utility.editor.personaUnreadable` | cn | New English removes the unverified 'newer version' cause; cn must say it can't be read. |
| `utility.editor.personaUnreadable` | zh-Hant | English changed to 'can't be read, so it can't be edited'; removes unverified newer-version cause. 人設 kept per current term. |
| `utility.editor.personaUnreadable` | de | New English states unreadable, not an unverified newer-version cause. |
| `utility.editor.personaUnreadable` | es | New English removes the unverified 'newer version' cause; es must say it can't be read. |
| `utility.editor.personaUnreadable` | vi | English changed: unverified newer-version cause removed; vi must say it can't be read, so can't be edited. |
| `utility.library.page.limitRefusal.limitsUnreadable` | ko | English changed: unverified newer-version cause removed; locale must say limits can't be read. |
| `utility.library.page.limitRefusal.limitsUnreadable` | ja | English changed: unverified newer-app cause removed; text must say limits can't be read. |
| `utility.library.page.limitRefusal.limitsUnreadable` | cn | English changed: unverified newer-app cause removed; text must match new English. |
| `utility.library.page.limitRefusal.limitsUnreadable` | zh-Hant | English changed: drops the unverified newer-version cause; text now says limits can't be read. |
| `utility.library.page.limitRefusal.limitsUnreadable` | de | English changed: unverified newer-version cause removed; text must say limits can't be read. |
| `utility.library.page.limitRefusal.limitsUnreadable` | es | English changed: drop the unverified newer-app cause; say the limits can't be read. |
| `utility.library.page.limitRefusal.limitsUnreadable` | vi | English changed: unverified newer-app cause removed; text must say limits can't be read. |
| `utility.library.page.limitsUnreadable` | ko | English changed: unverified newer-version cause removed; keep defaults-enforced and nothing-changed statements. |
| `utility.library.page.limitsUnreadable` | ja | English changed: unverified newer-app cause removed; keep defaults-enforced and nothing-changed consequences. |
| `utility.library.page.limitsUnreadable` | cn | English changed: unverified newer-app cause removed; text must match new English. |
| `utility.library.page.limitsUnreadable` | zh-Hant | English changed: unverified newer-version cause replaced by 'can't be read'; defaults sentence kept. |
| `utility.library.page.limitsUnreadable` | de | English changed: unverified newer-version cause replaced by unreadable limits. |
| `utility.library.page.limitsUnreadable` | es | English changed: unverified newer-app cause removed; keep defaults-enforced and nothing-changed outcome. |
| `utility.library.page.limitsUnreadable` | vi | English changed: drop newer-app cause; keep defaults enforced and nothing changed. |
| `utility.library.page.unreadable` | ko | English changed to 'Unreadable entry'; also serves as delete-confirm name. |
| `utility.library.page.unreadable` | ja | English changed to 'Unreadable entry'; also serves as delete-confirm name, so a noun phrase. |
| `utility.library.page.unreadable` | cn | English changed to 'Unreadable entry'; also reads correctly as the name in the delete confirmation. |
| `utility.library.page.unreadable` | zh-Hant | English changed to 'Unreadable entry'; also works as the name in the delete confirmation. |
| `utility.library.page.unreadable` | de | English changed to 'Unreadable entry'; also serves as the name in the delete confirmation. |
| `utility.library.page.unreadable` | es | English changed to 'Unreadable entry'; also serves as the name in the delete confirmation. |
| `utility.library.page.unreadable` | vi | English changed to 'Unreadable entry'; also serves as the delete-confirm name. |
| `utility.library.skills.configUnreadable` | ko | English changed: settings can't be read; newer-app cause removed. Signature and name interpolation kept. |
| `utility.library.skills.configUnreadable` | ja | English changed: newer-app cause replaced by 'can't be read'; read-only consequence kept; matches sibling hooks wording. |
| `utility.library.skills.configUnreadable` | cn | English changed: newer-app cause removed; wording follows sibling hooks/scripts configUnreadable in cn. |
| `utility.library.skills.configUnreadable` | zh-Hant | English changed: newer-version cause replaced by 'can't be read'; read-only consequence kept. |
| `utility.library.skills.configUnreadable` | de | English changed: newer-version cause removed; settings can't be read; read-only and kept claims preserved. |
| `utility.library.skills.configUnreadable` | es | English changed: replace the newer-app cause with 'can't be read'; keep read-only and kept-as-is outcome. |
| `utility.library.skills.configUnreadable` | vi | English changed: cause is unreadable settings, not a newer app; rest unchanged. |
| `utility.library.skills.refusal.config-unreadable` | ko | English changed: settings can't be read, so can't be changed; newer-app cause removed. |
| `utility.library.skills.refusal.config-unreadable` | ja | English changed: unverified newer-app cause replaced by 'can't be read'. |
| `utility.library.skills.refusal.config-unreadable` | cn | English changed: newer-app cause removed; text must match new English. |
| `utility.library.skills.refusal.config-unreadable` | zh-Hant | English changed: drops the unverified newer-app cause. |
| `utility.library.skills.refusal.config-unreadable` | de | English changed: unverified newer-version cause replaced by unreadable settings. |
| `utility.library.skills.refusal.config-unreadable` | es | English changed: unverified newer-app cause replaced by 'can't be read'. |
| `utility.library.skills.refusal.config-unreadable` | vi | English changed: settings can't be read, so can't be changed; wording matches sibling hooks key. |
| `utility.library.skills.refusal.not-updated` | ko | English changed from 'skill' to 'entry'; shared with MCP server accepts. Matches sibling script/MCP ko text. |
| `utility.library.skills.refusal.not-updated` | ja | English changed from 'skill' to 'entry' (shared with MCP servers); 承認 matches Accept update button. |
| `utility.library.skills.refusal.not-updated` | cn | English changed from 'skill' to 'entry' because the key is shared with MCP servers. |
| `utility.library.skills.refusal.not-updated` | zh-Hant | English changed from 'skill' to 'entry'; key is shared with MCP server accepts. |
| `utility.library.skills.refusal.not-updated` | de | English changed from 'skill' to 'entry'; key is shared with MCP server accept. |
| `utility.library.skills.refusal.not-updated` | es | English changed from 'skill' to 'entry': key is also shown for MCP server accepts. |
| `utility.library.skills.refusal.not-updated` | vi | English changed from 'skill' to 'entry' (shared with MCP servers); current vi says Kỹ năng. |
| `utility.library.skills.unreadableNote` | ko | English changed to 'can't be read'; newer-app requirement removed. |
| `utility.library.skills.unreadableNote` | ja | English changed: newer-app requirement removed; entry simply can't be read. |
| `utility.library.skills.unreadableNote` | cn | English changed: newer-app requirement removed; text must match new English. |
| `utility.library.skills.unreadableNote` | zh-Hant | English changed: drops the claim that a newer app is needed. |
| `utility.library.skills.unreadableNote` | de | English changed: 'needs a newer version' cause removed; entry can't be read. |
| `utility.library.skills.unreadableNote` | es | English changed: drop the 'needs a newer app' cause; entry simply can't be read. |
| `utility.library.skills.unreadableNote` | vi | English changed to 'This library entry can't be read.'; newer-app cause removed. |
| `utility.refusalEntryFull` | ko | English changed: conversation too large to save another exchange, not 'reached maximum'. |
| `utility.refusalEntryFull` | ja | English changed: predicts next exchange won't fit, not that max size was reached. |
| `utility.refusalEntryFull` | cn | English changed: guard predicts the next exchange will not fit, not that the limit is reached. |
| `utility.refusalEntryFull` | zh-Hant | English changed: guard predicts the next exchange will not fit, not that the maximum was reached. |
| `utility.refusalEntryFull` | de | English changed: guard predicts next exchange won't fit, not that maximum was reached. |
| `utility.refusalEntryFull` | es | English changed: guard predicts next exchange won't fit, not that the maximum was reached. |
| `utility.refusalEntryFull` | vi | English changed: conversation too large to save another exchange, not 'reached the largest size'. |
| `utility.refusalHookBlocked` | ja | Register/consistency: ja utility strings quote interpolated names with 「」 (configUnreadable, bundled-name); this one uses ASCII quotes with spaces. {label} preserved. |
| `utility.refusalHooksCorrupt` | ko | English changed: rules can't be checked; open Hooks to review, not fix. |
| `utility.refusalHooksCorrupt` | ja | English changed: 'can't be checked' and 'review' replace unverified 'can't be read' and 'fix'. |
| `utility.refusalHooksCorrupt` | cn | English changed: 'can't be read, fix' became 'can't be checked, review' for the shared error path. |
| `utility.refusalHooksCorrupt` | zh-Hant | English changed: 'can't be checked' and 'review' instead of read/fix, covering the evaluate-error path. |
| `utility.refusalHooksCorrupt` | de | English changed: 'can't be checked' and 'review' replace unverified unreadable cause and fix remedy. |
| `utility.refusalHooksCorrupt` | es | English changed: 'can't be checked' and 'review' fit both the unreadable and evaluation-error paths. |
| `utility.refusalHooksCorrupt` | vi | English changed: rules can't be checked, open Hooks to review; not 'read' and 'fix'. |
| `utility.scripts.approveRefusal.gone` | ko | English changed to 'isn't available'; current 'no longer in this workspace' overclaims for unreadable blocks. |
| `utility.scripts.approveRefusal.gone` | ja | English changed to "That script isn't available."; ja must follow and drops the unguaranteed "no longer in workspace" claim. |
| `utility.scripts.approveRefusal.gone` | cn | English changed to "That script isn't available."; current text still says no longer in workspace. |
| `utility.scripts.approveRefusal.gone` | zh-Hant | English changed; locale must say the script isn't available, dropping the false 'no longer in workspace' claim. |
| `utility.scripts.approveRefusal.gone` | de | English changed; locale must say the new English (script isn't available), dropping the unguaranteed 'no longer in workspace' claim. |
| `utility.scripts.approveRefusal.gone` | es | English changed; locale must say the new text, dropping the 'ya no está en este espacio' overclaim. |
| `utility.scripts.approveRefusal.gone` | vi | English changed; locale must say the new 'isn't available' meaning, dropping the unguaranteed 'no longer in workspace' claim. |
| `utility.scripts.writeRefusal.invalid` | ko | English changed to 'approval can't be changed'; old text said approve even on the revoke path. |
| `utility.scripts.writeRefusal.invalid` | ja | English changed to "approval can't be changed"; fits both Approve and Revoke paths. |
| `utility.scripts.writeRefusal.invalid` | cn | English changed to "approval can't be changed"; covers approve and revoke; uses existing term 批准. |
| `utility.scripts.writeRefusal.invalid` | zh-Hant | English changed to cover both approve and revoke; locale said 無法核准 only. |
| `utility.scripts.writeRefusal.invalid` | de | English changed to cover approve and revoke; uses existing 'Freigabe' term for approval. |
| `utility.scripts.writeRefusal.invalid` | es | English changed to cover both approve and revoke; locale must follow the new English. |
| `utility.scripts.writeRefusal.invalid` | vi | English changed to 'approval can't be changed'; covers both Approve and Revoke paths. Keeps existing 'phê duyệt' term. |
| `utility.servers.editor.failed` | ko | English changed to 'change could not be applied'; old 'server not saved' misfit LAN and sign-in failures. |
| `utility.servers.editor.failed` | ja | English changed to "The change could not be applied."; ja must follow, covering LAN toggle and sign-in failures. |
| `utility.servers.editor.failed` | cn | English changed to "The change could not be applied."; current says server could not be saved. |
| `utility.servers.editor.failed` | zh-Hant | English changed to 'change could not be applied'; old text claimed a save that LAN/sign-in paths never attempt. |
| `utility.servers.editor.failed` | de | English changed; old text claimed a failed save on LAN-toggle and sign-in paths where none was attempted. |
| `utility.servers.editor.failed` | es | English changed from save to generic change; locale must follow. |
| `utility.servers.editor.failed` | vi | English changed to 'change could not be applied'; old text claimed a save that LAN toggle and sign-in failures never attempted. |
| `utility.servers.page.unreadable` | ko | English changed to 'can't be read by this version'; old text asserted an unverified newer-version cause. |
| `utility.servers.page.unreadable` | ja | English changed to "Can't be read by this version of the app"; drops unverified newer-version cause. |
| `utility.servers.page.unreadable` | cn | English changed to "Can't be read by this version of the app"; current asserts newer version needed. |
| `utility.servers.page.unreadable` | zh-Hant | English changed to 'Can't be read by this version'; old text asserted an unverified newer-version cause. |
| `utility.servers.page.unreadable` | de | English changed; old text asserted an unverified newer-version cause for any unreadable entry. |
| `utility.servers.page.unreadable` | es | English changed from needs-newer-version to cannot-be-read; locale must follow. |
| `utility.servers.page.unreadable` | vi | English changed to 'Can't be read by this version'; drops unverified newer-version cause. Label, no final period. |
| `utility.servers.refusal.not-found` | ko | English changed to 'isn't available'; old 'no longer exists' overclaims when the list is unreadable. |
| `utility.servers.refusal.not-found` | ja | English changed to "That server isn't available."; ja drops the unguaranteed "no longer exists" claim. |
| `utility.servers.refusal.not-found` | cn | English changed to "That server isn't available."; current says it no longer exists. |
| `utility.servers.refusal.not-found` | zh-Hant | English changed to 'isn't available'; old text claimed it no longer exists, unverified when list is unreadable. |
| `utility.servers.refusal.not-found` | de | English changed; 'existiert nicht mehr' overclaimed when the list or entry is merely unreadable. |
| `utility.servers.refusal.not-found` | es | English changed to 'isn't available'; drop the 'ya no existe' overclaim. |
| `utility.servers.refusal.not-found` | vi | English changed to 'isn't available'; old 'no longer exists' overclaimed for an unreadable list or entry. |
| `utility.servers.refusal.restoring` | cn | Inconsistent term: sibling restoring keys in cn use 还原 with 正在进行; this one alone uses 正在恢复. |
| `utility.servers.refusal.slot-name` | ko | New English drops the character rule; locale must match (meaning mismatch). |
| `utility.servers.refusal.slot-name` | ja | New English drops the character rule; locale must match the new meaning. |
| `utility.servers.refusal.slot-name` | cn | English changed: character rule removed; text must say only the two names are reserved. |
| `utility.servers.refusal.slot-name` | zh-Hant | New English drops the character rule; locale must match it. |
| `utility.servers.refusal.slot-name` | de | English changed: character rule removed; text now states only the reserved names. |
| `utility.servers.refusal.slot-name` | es | English changed: character rule removed; text now matches new English. |
| `utility.servers.refusal.slot-name` | vi | New English drops the character rule; vi still states it, so it must match the new English. |
| `utility.servers.refusal.unreadable-entry` | ko | Match new English: unreadable by this version, not 'needs newer version'. |
| `utility.servers.refusal.unreadable-entry` | ja | New English states unreadable by this version, not newer version needed. |
| `utility.servers.refusal.unreadable-entry` | cn | English changed: cause is now unreadable by this version, not a newer version needed. |
| `utility.servers.refusal.unreadable-entry` | zh-Hant | New English says unreadable by this version, not newer version needed. |
| `utility.servers.refusal.unreadable-entry` | de | English changed: unreadable by this version, no longer 'needs newer version'. |
| `utility.servers.refusal.unreadable-entry` | es | English changed: cause is unreadable entry, not a newer version. |
| `utility.servers.refusal.unreadable-entry` | vi | New English says the server can't be read by this version, not that a newer version is needed. |
| `utility.servers.secretUnavailable` | ko | Match new English: drop 'in a moment' (transient cause unknown). |
| `utility.servers.secretUnavailable` | ja | New English drops 'in a moment'; remove しばらくしてから to match. |
| `utility.servers.secretUnavailable` | cn | English changed: 'in a moment' dropped, so remove 请稍后再试 transient implication. |
| `utility.servers.secretUnavailable` | zh-Hant | New English drops 'in a moment'; locale still says 稍後. |
| `utility.servers.secretUnavailable` | de | English changed: 'in a moment' removed; remedy is plain retry, Sie kept. |
| `utility.servers.secretUnavailable` | es | English changed: 'in a moment' removed; same tú register, interpolation kept. |
| `utility.servers.secretUnavailable` | vi | New English drops 'in a moment'; vi must drop the transient 'sau giây lát'. |
| `utility.servers.unavailableEntry` | ko | Match new English: missing or can't be read; newer-version cause removed. |
| `utility.servers.unavailableEntry` | ja | New English says missing or can't be read, not newer version. |
| `utility.servers.unavailableEntry` | cn | English changed: newer-version cause replaced by 'can't be read'. |
| `utility.servers.unavailableEntry` | zh-Hant | New English replaces newer-version cause with can't be read. |
| `utility.servers.unavailableEntry` | de | English changed: missing or can't be read, not newer version. |
| `utility.servers.unavailableEntry` | es | English changed: 'newer version' replaced by 'can't be read'. |
| `utility.servers.unavailableEntry` | vi | New English says missing or can't be read, not newer version. |
| `utility.servers.workspace.refusal.unreadable-entry` | ko | Match new English: 'That server can't be read.' |
| `utility.servers.workspace.refusal.unreadable-entry` | ja | New English says can't be read; drops the newer-version claim. |
| `utility.servers.workspace.refusal.unreadable-entry` | cn | English changed to 'That server can't be read.' |
| `utility.servers.workspace.refusal.unreadable-entry` | zh-Hant | New English states only that the server can't be read. |
| `utility.servers.workspace.refusal.unreadable-entry` | de | English changed: 'That server can't be read.' |
| `utility.servers.workspace.refusal.unreadable-entry` | es | English changed: 'That server can't be read.' |
| `utility.servers.workspace.refusal.unreadable-entry` | vi | New English says the server can't be read; newer-version claim removed. |
| `utility.servers.workspace.unreadableNote` | ko | Match new English: can't be read by this version, not newer-version claim. |
| `utility.servers.workspace.unreadableNote` | ja | New English says unreadable by this version, not newer version needed. |
| `utility.servers.workspace.unreadableNote` | cn | English changed: unreadable by this version, not a newer version required. |
| `utility.servers.workspace.unreadableNote` | zh-Hant | New English: can't be read by this version, no newer-version claim. |
| `utility.servers.workspace.unreadableNote` | de | English changed: unreadable by this version, not a newer-version requirement. |
| `utility.servers.workspace.unreadableNote` | es | English changed: states unreadable by this version, not a newer-version requirement. |
| `utility.servers.workspace.unreadableNote` | vi | New English says this version can't read the server, not that a newer version is needed. |
| `utility.slash.compactUnavailable` | ko | Match new English: remove wrong 'check task preset' remedy. |
| `utility.slash.compactUnavailable` | ja | New English drops the check-task-preset remedy. |
| `utility.slash.compactUnavailable` | cn | English changed: the 'check the task preset' remedy was removed. |
| `utility.slash.compactUnavailable` | zh-Hant | New English drops the check-preset remedy. |
| `utility.slash.compactUnavailable` | de | English changed: preset remedy removed; du remedy sentence dropped with it. |
| `utility.slash.compactUnavailable` | es | English changed: preset-check remedy removed. |
| `utility.slash.compactUnavailable` | vi | New English drops the check-the-preset remedy; vi must drop it too. |
| `utility.slash.skillReadFailed` | cn | ASCII comma after the quote is inconsistent with the fullwidth punctuation of the rest of the cn string; fix punctuation only. |
| `utility.slash.skillReadFailed` | zh-Hant | Mixed punctuation: ASCII comma after 」 while the rest uses full-width marks. |
| `utility.sources.damagedHeading` | ko | Match new English: 'cannot be read', not permanent loss (유실). |
| `utility.sources.damagedHeading` | ja | New English says text cannot be read, not lost. |
| `utility.sources.damagedHeading` | cn | English changed: 'lost' replaced by 'cannot be read'; avoids implying permanent loss. |
| `utility.sources.damagedHeading` | zh-Hant | New English says cannot be read, not lost. |
| `utility.sources.damagedHeading` | de | English changed: 'cannot be read' replaces 'is lost' (no permanent-loss claim). |
| `utility.sources.damagedHeading` | es | English changed: 'cannot be read' replaces 'is lost'; no permanent-loss claim. |
| `utility.sources.damagedHeading` | vi | New English says text cannot be read, not lost; removes the permanent-loss implication. |
| `utility.toolAudit.decision.refused` | ja | Wrong term: 拒否されました nearly collides with user deny 拒否 in the same log; steps.outcome.refused already uses ブロック for app refusal. |
| `utility.toolAudit.decision.refused` | cn | Wrong term: 已被拒绝 nearly collides with user deny 已拒绝 in the same list; steps.outcome.refused uses 已被阻止. |
| `utility.toolAudit.decision.refused` | zh-Hant | 已被拒絕 collides with deny 已拒絕; refused (app) vs denied (user) distinction lost; steps.outcome.refused uses 已被阻擋. |
| `utility.toolAudit.decision.refused` | vi | Term inconsistency: 'Bị từ chối' is indistinguishable from 'Đã từ chối' (deny) in the same list; steps.outcome.refused uses 'bị chặn'. |
| `utility.workspaces.refusedHeading` | de | Plural form broken: count 1 reads '1 Dateien'; add singular branch, as studioImportRefused does (MC-5631), expression ${count} kept. |
| `utility.workspaces.refusedHeading` | es | Plural form: count 1 reads 'No se importaron 1 archivos' (MC-5631, call site has count). English has the same defect. |

## Korean for maintainer review (51)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved.

| Key | Before | After |
|---|---|---|
| `alerts.mcpStdioApprovalsUnreadable` | (location) => '저장된 MCP 프로그램 승인 내역을 읽을 수 없어 그대로 두었으며, 앱을 다시 시작할 때까지 승인이 저장되지 않습니다. 프로그램마다 다시 확인을 요청합니다. 위치: ${location}' | (location) => '저장된 MCP 프로그램 승인 내역을 읽을 수 없어 그대로 두었으며, 앱을 다시 시작할 때까지 승인이 저장되지 않습니다. 그때까지 프로그램마다 한 번씩 확인을 요청합니다. 위치: ${location}' |
| `backupFailedFileKept` | (asset) => '${asset === null ? '백업에 실패했습니다.' : '${asset}이(가) 저장되는 동안 변경되었거나 읽을 수 없어 백업이 중단되었습니다.'} 백업 파일이 불완전하며 앱이 삭제하지 못했습니다. 이 파일을 사용하지 말... | (asset) =>         '${asset === null ? '백업에 실패했습니다.' : '${asset}이(가) 저장되는 동안 변경되었거나 읽을 수 없어 백업이 중단되었습니다.'} 백업 파일이 불완전하며 앱이 삭제하지 않았습니다. 이 파일... |
| `backupLoadRefusedLine` | 다른 백업을 불러오지 않았습니다: 다른 작업이 아직 실행 중입니다. | 파일을 불러오지 않았습니다: 다른 작업이 아직 실행 중입니다. |
| `backupRestoreFailed` | 실패했습니다. 파일이 손상되었나요? | 복원하지 못했습니다. |
| `bootstrap.reportErrorQuestion` | 다음 팝업 창에서 오류 정보를 복사한 후 개발자에게 보고하시겠습니까? 같은 오류가 다시 발생하는 것을 막는 것에 큰 도움이 됩니다. (오류가 난 모듈 정보만 포함되며 다른 정보는 포함되지 않습니다) | 다음 팝업 창에서 오류 정보를 복사한 후 개발자에게 보고하시겠습니까? 같은 오류가 다시 발생하는 것을 막는 것에 큰 도움이 됩니다. (오류가 난 모듈 정보만 포함됩니다) |
| `cardUpdate.undoRefusal.groupWork` | 되돌릴 수 없습니다. 이 캐릭터가 포함된 그룹이 응답하는 중입니다. | 되돌릴 수 없습니다. 이 캐릭터가 포함된 그룹에서 작업이 진행 중입니다. |
| `cardUpdate.undoRefusal.work` | 되돌릴 수 없습니다. 이 캐릭터가 응답하는 중입니다. | 되돌릴 수 없습니다. 이 캐릭터에서 작업이 진행 중입니다. |
| `chatShellFailReasonKey` | API 키가 없거나 거부되었습니다 | API 키가 없습니다 |
| `chatShellFlipRefusedWorking` | 이 채팅에서 트리거 또는 버튼 동작이 아직 실행 중입니다. 끝난 후 다시 시도하세요. | 이 채팅에서 작업이 아직 실행 중입니다. 끝난 후 다시 시도하세요. |
| `connectionsKeyWriteFailed` | 키를 저장하지 못했어요. 다시 시도해 주세요. | 키를 업데이트하지 못했어요. 다시 시도해 주세요. |
| `hubLoadFailed` | RisuRealm을 불러오지 못했습니다. 연결 상태를 확인한 후 다시 시도해 주세요. | RisuRealm을 불러오지 못했습니다. 다시 시도해 주세요. |
| `hypaV3Modal.convertErrorMessage` | HypaV2 데이터를 V3로 변환하는데 실패했습니다: {0} | HypaV2 데이터를 V3로 변환하는 데 실패했습니다: {0} |
| `importTranslationCacheFailed` | {0}개의 항목을 가져왔지만, {1}개의 항목 저장에 실패했습니다. 저장 공간이 부족할 수 있습니다. | {0}개의 항목을 가져왔지만, {1}개의 항목 저장에 실패했습니다. |
| `internalBackupUnreadable` | 이 백업이 손상되었거나 불완전하여 불러오지 않았습니다. 현재 데이터는 변경되지 않았습니다. | 이 백업을 읽을 수 없어 불러오지 않았습니다. 현재 데이터는 변경되지 않았습니다. |
| `messageRenderFailed` | 이 메시지를 제대로 표시할 수 없어 원문을 표시합니다. | 이 메시지를 제대로 표시할 수 없습니다. |
| `pluginSettingsFile.reloadFailed` | 설정은 저장했지만 플러그인을 다시 불러오지 못했습니다: {error} | 설정은 적용했지만 플러그인을 다시 불러오지 못했습니다: {error} |
| `presetKeepUnreadable` | 이 기기의 복원 지점은 더 새로운 버전의 앱에서 저장되어 여기서 변경할 수 없습니다. | 이 기기의 복원 지점은 이 버전에서 읽을 수 없는 형식이라 여기서 변경할 수 없습니다. |
| `rtbRestoreLineSideFailed` | (names) => '- 이 기기에 보관 중이며 완전히 기록하지 못한 데이터: ${names.join(', ')}' | (names) => '- 완전히 기록하지 못한 데이터: ${names.join(', ')}' |
| `sbError` | 이 텍스트로는 미리보기를 만들 수 없습니다 | 미리보기를 만들 수 없습니다 |
| `settingsShellHkUndoRefused` | 단축키가 다시 바뀌어서 되돌리지 않았어요 | 그 사이 변경되어 되돌리지 않았어요 |
| `store2Boot.blockedExhausted` | 다른 탭 또는 완료되지 않은 작업이 저장소를 계속 변경했습니다. | 열리는 동안 저장소가 계속 변경되었습니다. 다른 탭이나 완료되지 않은 작업 때문일 수 있습니다. |
| `studioAssetUndoFailed` | 실행 취소하지 못했어요. | 실행 취소를 확인하지 못했어요. |
| `studioBannerUnreadable` | 이 캐릭터의 저장된 기록을 읽을 수 없었습니다. 사본을 따로 보관하고 새 기록을 시작했습니다. | 이 캐릭터의 저장된 기록을 읽을 수 없었습니다. 사본으로 따로 보관되고 새 기록이 시작됩니다. |
| `studioRefusalUnknown` | 더 이상 할 수 없는 작업입니다. | 이 작업은 할 수 없습니다. |
| `studioScriptsUnreadableRow` | 이 항목은 트리거가 아닙니다. 그대로 유지됩니다. | Studio에서 이 항목을 트리거로 읽을 수 없습니다. 그대로 유지됩니다. |
| `themePackInstallFailed` | 예상하지 못한 오류로 테마 팩을 설치할 수 없었어요. | 테마 팩을 설치하는 중 문제가 발생했어요. |
| `themePackRefusePackTooLarge` | (limit) => '이 파일은 압축을 풀면 ${limit}를 넘어요. 일반적인 테마 팩보다 훨씬 커서 열지 않았어요.' | 이 파일은 압축을 풀면 ${limit}를 넘어요. 테마 팩이 담을 수 있는 최대 크기를 넘어서 열지 않았어요. |
| `utility.compactionFailed` | 이전 턴을 요약하지 못해 요약 없이 보냈습니다. | 이전 턴을 요약하지 못했습니다. |
| `utility.editor.personaUnreadable` | 이 페르소나는 더 최신 버전에서 저장되어 여기서 편집할 수 없습니다. | 이 페르소나를 읽을 수 없어 여기서 편집할 수 없습니다. |
| `utility.library.page.limitRefusal.limitsUnreadable` | 저장된 한도가 더 새로운 버전의 앱에서 저장되어 여기서는 바꿀 수 없습니다. | 저장된 한도를 읽을 수 없어 여기서는 바꿀 수 없습니다. |
| `utility.library.page.limitsUnreadable` | 저장된 한도가 더 새로운 버전의 앱에서 저장되었습니다. 기본값이 적용되며 아무것도 바뀌지 않습니다. | 저장된 한도를 읽을 수 없습니다. 기본값이 적용되며 아무것도 바뀌지 않습니다. |
| `utility.library.page.unreadable` | 더 새로운 버전의 앱이 필요합니다 | 읽을 수 없는 항목 |
| `utility.library.skills.configUnreadable` | (name) => '워크스페이스 "${name}"의 설정이 더 새로운 버전의 앱에서 저장되었습니다. 스킬, 거부 규칙, 프리셋은 여기서 읽기 전용이며 그대로 유지됩니다.' | (name) => '워크스페이스 "${name}"의 설정을 읽을 수 없습니다. 스킬, 거부 규칙, 프리셋은 여기서 읽기 전용이며 그대로 유지됩니다.' |
| `utility.library.skills.refusal.config-unreadable` | 이 워크스페이스의 설정이 더 새로운 버전의 앱에서 저장되어 여기서는 바꿀 수 없습니다. | 이 워크스페이스의 설정을 읽을 수 없어 여기서는 바꿀 수 없습니다. |
| `utility.library.skills.refusal.not-updated` | 그 스킬에는 수락할 업데이트가 없습니다. | 해당 항목에는 수락할 업데이트가 없습니다. |
| `utility.library.skills.unreadableNote` | 이 라이브러리 항목을 읽으려면 더 새로운 버전의 앱이 필요합니다. | 이 라이브러리 항목을 읽을 수 없습니다. |
| `utility.refusalEntryFull` | 이 대화가 앱이 저장할 수 있는 최대 크기에 도달했습니다. 새 대화를 시작하세요. | 이 대화가 너무 커서 한 차례 더 주고받은 내용을 저장할 수 없습니다. 새 대화를 시작하세요. |
| `utility.refusalHooksCorrupt` | 워크스페이스 규칙을 읽을 수 없습니다. 훅을 열어 수정하세요. | 워크스페이스 규칙을 확인할 수 없습니다. 훅을 열어 검토하세요. |
| `utility.scripts.approveRefusal.gone` | 해당 스크립트가 더 이상 이 워크스페이스에 없습니다. | 해당 스크립트를 사용할 수 없습니다. |
| `utility.scripts.writeRefusal.invalid` | 이 스크립트는 승인할 수 없습니다. | 이 스크립트의 승인 상태를 변경할 수 없습니다. |
| `utility.servers.editor.failed` | 서버를 저장하지 못했습니다. | 변경 사항을 적용하지 못했습니다. |
| `utility.servers.page.unreadable` | 더 새로운 버전의 앱이 필요합니다 | 이 버전의 앱에서는 읽을 수 없습니다 |
| `utility.servers.refusal.not-found` | 해당 서버가 더 이상 없습니다. | 해당 서버를 사용할 수 없습니다. |
| `utility.servers.refusal.slot-name` | 비밀 값 이름에는 영문자, 숫자, - 및 _를 사용합니다. oauth-refresh와 oauth-client-secret은 예약된 이름입니다. | oauth-refresh와 oauth-client-secret은 예약된 이름입니다. |
| `utility.servers.refusal.unreadable-entry` | 이 서버는 더 새로운 버전의 앱이 필요하므로 여기서 변경할 수 없습니다. | 이 서버는 이 버전의 앱에서 읽을 수 없으므로 여기서 변경할 수 없습니다. |
| `utility.servers.secretUnavailable` | (server) => '${server}의 비밀 값을 지금은 읽을 수 없습니다. 잠시 후 다시 시도하세요.' | (server) => '${server}의 비밀 값을 지금은 읽을 수 없습니다. 다시 시도하세요.' |
| `utility.servers.unavailableEntry` | 이 워크스페이스에서 켜 둔 서버 중 하나를 찾을 수 없거나, 그 서버를 쓰려면 더 새로운 버전의 앱이 필요합니다. | 이 워크스페이스에서 켜 둔 서버 중 하나를 찾을 수 없거나 읽을 수 없습니다. |
| `utility.servers.workspace.refusal.unreadable-entry` | 이 서버는 더 새로운 버전의 앱이 필요합니다. | 이 서버를 읽을 수 없습니다. |
| `utility.servers.workspace.unreadableNote` | 이 서버를 읽으려면 더 새로운 버전의 앱이 필요합니다. | 이 버전의 앱에서는 이 서버를 읽을 수 없습니다. |
| `utility.slash.compactUnavailable` | 지금은 이 대화를 압축할 수 없습니다. 작업 프리셋을 확인한 후 다시 시도하세요. | 지금은 이 대화를 압축할 수 없습니다. |
| `utility.sources.damagedHeading` | 텍스트가 유실되어 건너뜀 | 텍스트를 읽을 수 없어 건너뜀 |

## Register edits (3)

German: the file is dominantly Sie (heuristic word-marker count per line of de.ts at base 54f1d03e6: 636 lines with only Sie markers, 93 with only du markers, 8 with both; method in the Process disclosure). The maintainer approved converting the six du strings whose neighbours in the same dialog use Sie and leaving the other du areas for a dedicated ticket. Other locales: within-flow consistency only.

| Key | Locale | Reason |
|---|---|---|
| `chatShellFlipRefusedDraft` | de | Register: du in a Sie flow; sibling FlipRefused strings use Sie. |
| `connectionsKeyWriteFailed` | de | English changed, so the string is rewritten in Sie, the file's majority register (Gate 2). |
| `themePackRefuseNotThisKind` | de | Current de.ts has capital 'Ihre', reading as the user's own manifest; the ZIP's is meant (English 'its'). Lowercase 'ihre' fixes meaning; literal key and value untouched. |

## Needs review (35)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

Follow-up (2026-12-13): after this page was written the maintainer approved some of the pending fixes; the rest stay reported only. `replyNotificationsBlocked`, `vaultKeyTemporarilyUnavailableHint`, `studioBiasUnreadable`, `studioTgUnreadable`, `utility.hooks.refusal.bad-entry`, `utility.toolAudit.clearBlocked`, `store2Boot.blockedStanding`, `playground.canvasContextFailed`, `inlayErrorResponse` are applied in [the follow-up page](ui-copy-coverage-b2.md). `othersUi.libraryUndoTrashRefused` was read against the call site there and stays as written. The rows below are the state of this page when it was written.

| Key | Locale | Reason |
|---|---|---|
| `chatShellLoadFailed` | ko | Pair matches English, but shared key is wrong in the renderer-chunk confirm (SwitchFrame is correct); English or caller needs a separate key. |
| `chatShellLoadFailed` | ja | ja matches English, but shared key is wrong in the renderer-chunk confirm, where the chat is fine; English needs a split key. |
| `chatShellLoadFailed` | zh-Hant | No English change; shared key is wrong in renderer-chunk confirm where chat is fine. Locale matches English; fix needs English split first. |
| `chatShellLoadFailed` | de | English unchanged, but shared key is wrong in the renderer-chunk confirm, where the chat is fine; English needs split or neutral wording. |
| `chatShellLoadFailed` | es | Shared key: wrong in the renderer-chunk confirm (SwitchFrame vs rendererChunk) where the chat is fine; English needs a split key. |
| `chatShellLoadFailed` | vi | vi matches English, but the shared key is wrong in the renderer-chunk confirm (rendererChunk.svelte.ts:89), where the chat is fine. English needs a neutral wording or split key. |
| `inlayErrorResponse` | cn | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is recorded in the key report for the E6 pass (Gate 2). |
| `othersUi.libraryUndoTrashRefused` | ko | Ko mirrors awkward English that also covers characters deleted for good; English is the problem, so the pair depends on an English fix. |
| `othersUi.libraryUndoTrashRefused` | de | German mirrors awkward English; it also hides the deleted-for-good case. English wording must be fixed first. |
| `othersUi.libraryUndoTrashRefused` | es | es mirrors awkward English that also hides the deleted-for-good case; English should be reworded first (suggest: Can't undo: these characters are no longer in the trash). |
| `playground.canvasContextFailed` | de | German mirrors developer jargon 'canvas context' with no user outcome; English rewrite needed first. |
| `playground.canvasContextFailed` | es | es faithful, but English 'canvas context' is developer jargon with no user outcome; English rewrite needed first. |
| `pluginImportModuleBlocked` | de | Uses du (Behebe, führe), but the whole pluginImport* block (NotReached, SaveUnconfirmed, MemoryStop, TurnOff) uses du; register ruling needed. |
| `replyNotificationsBlocked` | ko | ko matches English, but English asserts an Android-settings cause the host does not report; English must change first. |
| `sidebarUi.modelsFetchError` | ko | no call site: {:catch} is unreachable because getFishSpeechModels never rejects; dead string. |
| `sidebarUi.modelsFetchError` | cn | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |
| `sidebarUi.modelsFetchError` | zh-Hant | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |
| `sidebarUi.modelsFetchError` | de | no call site: the {:catch} is unreachable because getFishSpeechModels never rejects; locale text matches English. |
| `sidebarUi.modelsFetchError` | es | no call site: {:catch} unreachable because getFishSpeechModels never rejects; dead string, text matches English. |
| `store2Boot.blockedStanding` | ko | ko matches English, but 'close other tabs' remedy is also shown for own-marker-not-cleared; English decision needed. |
| `studioBiasUnreadable` | ko | ko matches English, but 'read-only here' conflicts with the adjacent Repair list button that rewrites the value. |
| `studioTgUnreadable` | ko | Korean matches English, but the label also covers readable blank lines and stray group ends; English overclaims. |
| `studioTgUnreadable` | ja | ja matches English, but the English label also covers readable blank lines and stray group ends; English overclaims, enDefect. |
| `studioTgUnreadable` | es | English 'Unreadable line' also labels readable blank lines and stray group ends; es mirrors it. English decision needed. |
| `studioTgUnreadable` | vi | English "Unreadable line" overclaims for readable blank lines and stray group ends; vi mirrors it, so the English decides. |
| `utility.hooks.refusal.bad-entry` | ko | Korean matches English, but English lists only length limits while the refusal also fires for empty name, unknown tools, bad presets. |
| `utility.hooks.refusal.bad-entry` | ja | ja faithful, but English lists only length limits while the refusal also fires for empty names, unknown tools and unparseable presets; English is the defect. |
| `utility.hooks.refusal.bad-entry` | zh-Hant | Locale matches English, but English lists only length limits while the refusal also fires for empty name, unknown tools or unparseable presets. English must decide. |
| `utility.hooks.refusal.bad-entry` | es | English lists only length limits though the refusal also fires for empty names, unknown tools and unparsable presets; es mirrors it. |
| `utility.hooks.refusal.bad-entry` | vi | English lists only length limits though the refusal also fires for empty name, unknown tools or unparseable presets; English is the problem. |
| `utility.toolAudit.clearBlocked` | es | English presumes version cause though unwritable storage also disables Clear; es mirrors English faithfully, so English decision needed first. |
| `utility.toolAudit.clearBlocked` | vi | English presumes a version cause though unwritable storage also disables Clear; vi mirrors English, so wait for the English decision. |
| `vaultKeyTemporarilyUnavailableHint` | ja | English promises the key appears once decrypted, which the app does not guarantee; ja mirrors it. Needs English fix first. |
| `vaultKeyTemporarilyUnavailableHint` | es | English promises the key appears once decrypted, which the app does not guarantee; es mirrors it, so English decision needed first. |
| `vaultKeyTemporarilyUnavailableHint` | vi | English promises the key appears once decrypted, which the app does not guarantee; vi mirrors it, so wait for the English decision. |

## Scope note

The class is assigned by key name, so a key can enter it without being error or refusal text. One settings label did: `inlayErrorResponse` (cn), whose proposed 嵌入 to 内嵌 term fix is not applied and is listed under Needs review for the settings-label pass (class E6).

Tests: 13 test files pinned the old text of `backupRestoreFailed`, `utility.refusalHooksCorrupt` and the Korean `convertErrorMessage`; their literals were updated and every matcher and call count is unchanged.

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of a Workflow run, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the diff check and the test runs were scripts, not agents. The independent Gate 2 review of this PR was a registered dispatch.
- Measured subagent token use for the whole round to date (all classes, reported once per PR, not split by class): E4+E5 pilot 28 agents, 1.77M; E3 first pass 140 agents, 11.28M; E2 first pass 142 agents, 11.30M; English-defect proposals 77 agents, 3.49M; follow-up pass 105 agents, 5.47M; a targeted re-judge of 77 refusal pairs that the first passes had marked as having no call site 9 agents, 0.44M. Total 501 agents, 33.75M subagent tokens. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string: counted per line of each file at base 54f1d03e6, `de.ts` has 636 lines with only Sie markers (Sie, Ihr and its forms), 93 with only du markers (du, dein and its forms, dich, dir) and 8 with both; `cn.ts` has 229 lines containing 您 and 112 containing 你; `zh-Hant.ts` has 241 containing 您 and 82 containing 你. The maintainer approved converting six German du strings (chatShellFlipRefusedDraft, backupPresetLocksConfirm, iris.assistantCloseDiscardConfirm, iris.assistantResetConfirm, onboarding.hideUnusedHintStories, onboarding.hideUnusedHintTools), spread over the three PRs of this round; this page's "Register edits" table lists what this PR changed. The other du strings stay. Chinese 您/你 was changed only where the same flow already used one form (the edits are listed under Register edits); all other differences stay, for a dedicated ticket. Punctuation fixes (full-width colon and similar) were made in strings that were edited for another reason, or that a reviewer flagged for the punctuation alone; other strings may still carry half-width punctuation.
- A string whose English changed (maintainer-approved) was rewritten in all seven locales against the new English, in the file's majority register.


## Not covered

Classes E6 (settings and labels) and E7 (help) are not part of this round. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
