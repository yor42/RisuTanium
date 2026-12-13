# UI copy inventory, parked English fixes and five settings strings · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` 05c139665, taken after the E2 and E3 PRs of this round merged. This page records the dispositions of the 17 paths that the [E2 page](ui-copy-coverage-e2.md), the [E3 page](ui-copy-coverage-e3.md) and the [E4/E5 page](ui-copy-coverage-e45.md) had left under Needs review: 11 keys whose English had to change first, and 5 strings of the later settings-label and help passes (four labels of class E6 and one help text of class E7), plus one string that belongs with the first of those keys, the German help line `replyNotificationsHelp` of the same switch, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-b2-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. The 17 paths are the 8 E2 keys and 3 E3 keys whose English the earlier pages reported as false or overclaiming, plus the 5 strings (four settings labels of class E6 and one help text of class E7) that the three pages had left for the later label and help passes: `SwipeRegenerate` (cn, de, es, vi), `removePunctuationHypa` (cn), `removeIncompleteResponse` (ko), `inlayErrorResponse` (cn) and `help.defaultVariables` (es). On 2026-12-13 the maintainer approved all 8 further E2 English fixes and all 3 further E3 English fixes, and approved including these 5 strings in this follow-up PR. Gate 2 then found that the first approved English of `replyNotificationsBlocked` is false (the line shows only while Android allows notifications from the app and the reply notification channel is off, and tapping the switch opens Android settings), and that the checklist of `utility.hooks.refusal.bad-entry` missed a context rule with no text. The maintainer approved a corrected English for both on 2026-12-13, and approved moving the German help line of the same switch from du to Sie so that both lines of the control use Sie. Three further keys whose English reviewers had called false were read against the call site and stay unchanged (see "English claims left unchanged").
2. A read-only Workflow run of 14 agents drafted the English proposals from the recorded claim and the real call site; the maintainer chose from them. Then one translator agent per batch and locale proposed the locale texts as data only, adversarial reviewers checked them against the English, the call site and the file register, and an arbiter settled disputes (28 agents in all); the two keys that Gate 2 sent back went through the same steps again with the corrected English (9 agents).
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged against the E3 head, `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup, and every key here has a call site that was read. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it.

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 12 | 12 | 0 | 0 | 0 |
| ja | 11 | 11 | 0 | 0 | 0 |
| cn | 14 | 14 | 0 | 0 | 0 |
| zh-Hant | 11 | 11 | 0 | 0 | 0 |
| de | 13 | 13 | 0 | 0 | 0 |
| es | 13 | 13 | 0 | 0 | 0 |
| vi | 12 | 12 | 0 | 0 | 0 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site. 86 locale edits plus 11 English edits.

## English source changes (maintainer-approved 2026-12-13)

11 English strings changed after the maintainer approved the list; the seven locales were then aligned with the new English. The five label and help strings changed only in the locales that carried the defect; their English is unchanged.

| Key | Defect | New English |
|---|---|---|
| `replyNotificationsBlocked` | The first approved English promised that tapping the switch turns the notifications on and said Android shows none from RisuTanium. Gate 2 found both false: th... | Reply notifications are turned off in Android settings. Tap the switch to open those settings. |
| `vaultKeyTemporarilyUnavailableHint` | The text promises the key will "appear once decrypted". The code does not back that. (1) The hint kind 'unavailable' is set by connectionKeyTemporarilyUnavaila... | Key temporarily unavailable. Try again in a moment. |
| `studioBiasUnreadable` | The note shows when rows === null (the strict reader cannot read the stored list). It says the list is read-only here, but the very next element is a Repair li... | This list has entries Studio can't read, so it is shown as stored. Repair list fixes it. |
| `studioTgUnreadable` | The text says the line cannot be read. The code uses it for more than that. (1) StudioToggleRow.svelte:31 gives this label to both view.type 'unreadable' and '... | Line as written |
| `utility.hooks.refusal.bad-entry` | The text implies the refusal is only about length limits. validateRuleInput (workspaceConfig.ts:874-927) also refuses an empty name, invalid list entries and a... | That rule is not allowed. Check that it has a name, that a context rule has text, that every list entry is valid, and that it stays within the length limits: a name up to 80 characters, text up to 10... |
| `utility.toolAudit.clearBlocked` | The text is shown only when !clearAllowed (ToolApprovalLog.svelte:140-141), which is set from auditClearAllowed() (toolAudit.ts:640-657). That returns false on... | The saved log cannot be read, so it is kept as it is and cannot be cleared here. |
| `store2Boot.blockedStanding` | The text is shown for all three 'standing' reasons (BLOCKED_TABLE, bootText.ts:481-483): own-marker-not-cleared, foreign-marker-unreadable and foreign-clear-fa... | An unfinished operation is still recorded in your storage. Reload to try again. If this screen comes back, close any other tabs or windows of the app and reload. |
| `playground.canvasContextFailed` | The text names an internal browser object ("canvas context"). The code (PlaygroundImageTrans.svelte:76-82) is in the manual-selection branch of imageTranslate.... | Couldn't crop the selected area of the image. |
| `utility.history.deleteConfirm` | The text says "older backup files keep a copy", which assumes a backup that contains this conversation exists. The code never checks that. remove() in Conversa... | (title: string) => 'Delete "${title}"? It is removed from this device's history. Backup files you already made are not changed.' |
| `utility.history.deleteAllConfirm` | The text states as fact that older backup files keep a copy. The code never checks whether any backup exists, or whether one contains these conversations. The ... | (count: number) => 'Delete all ${count} saved conversations? They are removed from this device's history. Backup files you made earlier are not changed.' |
| `studioFieldRemovedQuotes` | The string is a history field label (fieldRegistry.ts:508, rendered through fieldLabelText in fieldAccess.ts:195) that names the character field removedQuotes.... | Creator notes in chat |

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `othersUi.libraryUndoTrashRefused` | True in all three cases that reach the refusal (restored, deleted for good, trashed again later): the text says the characters are not in the trash from this action. The suggested shorter wording would be false for the trashed-again case. The ko, de and es pairs mirror it and stay. |
| `slashConfirmRebuild` | True: discarding the index drops the in-memory slot, the dense store and the persisted folder, and the chat's next send builds fresh. The es pair mirrors it and stays. |
| `studioHistoryAlreadyUndone` | True: the replay returns already-undone, the service moves the step to the redo side without writing, and the toast says exactly that. The de edit of the E3 page and the ja pair stay. |

## Edited pairs (86)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `SwipeRegenerate` | cn | Adds an arrow not in English; 重新产生 is inconsistent with adjacent 滑动重新生成 (settingsShellInputSwipe). Term fix. |
| `SwipeRegenerate` | de | Current text (swipe down to refresh) misstates the English meaning; the checkbox enables swipe-to-regenerate. Term matches sibling settingsShellInputSwipe 'Neu-Generieren'. Call site accessibilitySet... |
| `SwipeRegenerate` | es | Untranslated 'Swipe' and noun 'Regeneración'; es already uses 'Deslizar para regenerar' for the same gesture (settingsShellInputSwipe). |
| `SwipeRegenerate` | vi | Inconsistent term: sibling label settingsShellInputSwipe uses "tạo lại" for regenerate; "tái tạo" reads as reproduce. Meaning matches English. |
| `help.defaultVariables` | es | Mixed-in English 'template'; es uses 'plantilla de prompt' elsewhere (promptTemplate). Tokens and meaning unchanged. |
| `inlayErrorResponse` | cn | 嵌入 means embedding (vector) elsewhere in cn; inlays use 内嵌 (backupNounInlays). Wrong/inconsistent term. |
| `playground.canvasContextFailed` | ko | English changed to cropping failure; no cause claimed, canvas jargon removed. |
| `playground.canvasContextFailed` | ja | New English reports the failed crop step instead of canvas context jargon; ja names Canvasコンテキスト. |
| `playground.canvasContextFailed` | cn | English changed: reports the failed cropping step instead of the internal canvas context, claiming no cause. |
| `playground.canvasContextFailed` | zh-Hant | English changed: names failed crop step instead of canvas jargon; 圖片 matches imageSelectFirst. |
| `playground.canvasContextFailed` | de | English changed; names the failed cropping step instead of canvas jargon. |
| `playground.canvasContextFailed` | es | English changed; reports the failed cropping step instead of the canvas context jargon. |
| `playground.canvasContextFailed` | vi | English changed: names the failed cropping step instead of internal canvas context. |
| `removeIncompleteResponse` | ko | Mismatch with English: 문단 means paragraph, English says sentences; 문장 matches the term used in ko neighbors. |
| `removePunctuationHypa` | cn | 标记 means marks/tags, not punctuation; setting removes punctuation before HypaMemory runs. Wrong term for the object. |
| `replyNotificationsBlocked` | ko | English changed: names reply notifications as off in Android settings and says the tap opens those settings; the switch label 답변 알림 is used. |
| `replyNotificationsBlocked` | ja | English changed: names reply notifications as off in Android settings and says the tap opens Android settings; the switch label 返信の通知 is used. |
| `replyNotificationsBlocked` | cn | Must match new English: reply notifications off in Android settings; tap opens settings, not enables. Uses switch label 回复通知. |
| `replyNotificationsBlocked` | zh-Hant | English changed: reply notifications are off in Android settings and the tap opens those settings. 前往 (go to) is used, not 開啟, which the file also uses for turn on, so the sentence cannot read as tur... |
| `replyNotificationsBlocked` | de | English changed again after Gate 2: reply notifications are off in Android settings and the tap opens them. Written in Sie (a string rewritten for new English follows the majority register; the old t... |
| `replyNotificationsBlocked` | es | English changed: names reply notifications as off in Android settings and says the tap opens those settings; the switch label of the locale is used. |
| `replyNotificationsBlocked` | vi | English changed: names reply notifications as off in Android settings and says the tap opens those settings; the switch label Thông báo phản hồi is used. |
| `replyNotificationsHelp` | de | Register fix du to Sie to match the Sie status line under the same switch; maintainer approved, no other change. |
| `store2Boot.blockedStanding` | ko | English changed: reload first, close other tabs or windows only if screen returns; keeps 새로고침 and 저장소. |
| `store2Boot.blockedStanding` | ja | New English makes reload the first remedy and closing other tabs or windows conditional; ja has only the old close-tabs remedy. |
| `store2Boot.blockedStanding` | cn | English changed: reload first, then close other tabs or windows only if the screen returns; keeps 您 register and 请 remedy form. |
| `store2Boot.blockedStanding` | zh-Hant | English changed: reload first, close other tabs only if screen returns; keeps 您 register and 重新載入 term. |
| `store2Boot.blockedStanding` | de | English changed; reload first, close other tabs only as fallback. Keeps formal Sie. |
| `store2Boot.blockedStanding` | es | English changed; reload first, close other tabs or windows only if the screen returns. Tuteo kept. |
| `store2Boot.blockedStanding` | vi | English changed: reload first, close other tabs or windows only if the screen returns. |
| `studioBiasUnreadable` | ko | English changed: shown as stored, points to Repair list; uses existing button label 목록 복구 and local 어요 register. |
| `studioBiasUnreadable` | ja | New English says entries are unreadable, shown as stored, and points to the Repair list button (ja label リストを修復). |
| `studioBiasUnreadable` | cn | English changed: unreadable entries, shown as stored, and Repair list fixes it. Button name in cn should be checked against the Repair list button label. |
| `studioBiasUnreadable` | zh-Hant | English changed: list is shown as stored and points to Repair; 修復清單 matches studioBiasRepair label. |
| `studioBiasUnreadable` | de | English changed; points to Repair list button (de label 'Liste reparieren') and 'read' replaces 'edit'. |
| `studioBiasUnreadable` | es | English changed; points to Repair list button, whose es label is 'Reparar lista'. |
| `studioBiasUnreadable` | vi | English changed: entries unreadable, shown as stored, points to Repair; 'Sửa danh sách' matches studioBiasRepair button label. |
| `studioFieldRemovedQuotes` | ko | English changed to direction-neutral field name; current text says notes are hidden, a state. |
| `studioFieldRemovedQuotes` | ja | New English is direction-neutral "Creator notes in chat"; ja "非表示になる" states one outcome. |
| `studioFieldRemovedQuotes` | cn | New English is the direction-neutral field name "Creator notes in chat"; the current text says "hidden". |
| `studioFieldRemovedQuotes` | zh-Hant | English changed to direction-neutral 'Creator notes in chat'; '隱藏的' states one outcome and must go. |
| `studioFieldRemovedQuotes` | de | English changed to direction-neutral field label; 'ausgeblendete' states one outcome. Existing term Creator-Notizen kept. |
| `studioFieldRemovedQuotes` | es | English changed to direction-neutral field name; 'ocultas' states one outcome and no longer matches. |
| `studioFieldRemovedQuotes` | vi | New English is direction-neutral "Creator notes in chat"; current text says hidden. |
| `studioTgUnreadable` | ko | English changed to 'Line as written'; current 읽을 수 없는 줄 overclaims for blank and stray group-end lines. |
| `studioTgUnreadable` | ja | New English label "Line as written" is neutral for unreadable, stray-end and blank lines; ja 読み取れない行 overclaims. |
| `studioTgUnreadable` | cn | English changed to 'Line as written': neutral label for unreadable, stray-end and blank lines, no longer claims unreadable. |
| `studioTgUnreadable` | zh-Hant | English changed to neutral 'Line as written'; old label wrongly says unreadable for blank and stray group-end lines. |
| `studioTgUnreadable` | de | English changed to neutral 'Line as written'; label also covers blank and stray group-end lines. |
| `studioTgUnreadable` | es | English changed; neutral label also true for blank lines and stray group ends. |
| `studioTgUnreadable` | vi | English changed to neutral 'Line as written'; old label falsely said unreadable for blank and stray group-end lines. |
| `utility.history.deleteAllConfirm` | ko | English changed: drop unverified backup-copy claim; say backups made earlier are not changed. |
| `utility.history.deleteAllConfirm` | ja | New English drops the backup-copy claim; ja must say earlier backup files are unchanged. |
| `utility.history.deleteAllConfirm` | cn | New English says earlier backup files are not changed; the old text claimed a copy exists. No 您 or 你 in the text, like the other utility.history strings of this locale. |
| `utility.history.deleteAllConfirm` | zh-Hant | English changed: backups made earlier are not changed; old text asserted a backup copy exists. No 您 or 你 in the text, like the other utility.history strings of this locale. |
| `utility.history.deleteAllConfirm` | de | English changed: backup copy claim replaced by earlier backup files being unchanged; de must say the same. |
| `utility.history.deleteAllConfirm` | es | English changed: backup copy claim replaced by earlier backup files not changed; text must follow. |
| `utility.history.deleteAllConfirm` | vi | New English: backup files made earlier are unchanged; old text claims a copy exists. |
| `utility.history.deleteConfirm` | ko | English changed: drop unverified backup-copy claim; say existing backup files are not changed. |
| `utility.history.deleteConfirm` | ja | New English drops the backup-copy claim; ja must say existing backup files are unchanged. |
| `utility.history.deleteConfirm` | cn | New English says existing backup files are not changed; the old text claimed a copy exists. No 您 or 你 in the text, like the other utility.history strings of this locale. |
| `utility.history.deleteConfirm` | zh-Hant | English changed: backup claim now 'Backup files you already made are not changed'; old text asserted a copy exists. No 您 or 你 in the text, like the other utility.history strings of this locale. |
| `utility.history.deleteConfirm` | de | English changed: backup copy claim replaced by existing backup files being unchanged; de must say the same. |
| `utility.history.deleteConfirm` | es | English changed: backup copy claim replaced by existing backup files not changed; text must follow. |
| `utility.history.deleteConfirm` | vi | New English: backup files already made are unchanged; old text claims a copy exists. |
| `utility.hooks.refusal.bad-entry` | ko | New English adds context-rule-needs-text check; limits stated as applying to the rule. 컨텍스트 matches ko term for context. |
| `utility.hooks.refusal.bad-entry` | ja | newEn adds the context-rule-has-text check; also states the rule itself must stay within limits. |
| `utility.hooks.refusal.bad-entry` | cn | New English adds the check that a context rule has text; current cn omits it. |
| `utility.hooks.refusal.bad-entry` | zh-Hant | New English adds that a context rule needs text; limits now attached to the rule itself. 上下文 matches locale term. |
| `utility.hooks.refusal.bad-entry` | de | New English adds the context-rule-has-text check, missing from current text; limits stay unchanged. |
| `utility.hooks.refusal.bad-entry` | es | Current text omits the new check that a context rule has text; limits now explicitly attach to the rule. |
| `utility.hooks.refusal.bad-entry` | vi | English changed: adds the check that a context rule has text, and the length limits now read as limits of the rule itself, not of its list entries. |
| `utility.toolAudit.clearBlocked` | ko | English changed: drops 'by this version' cause the code cannot know; rest identical. |
| `utility.toolAudit.clearBlocked` | ja | New English drops the version cause ("by this version"); ja このバージョンでは names it. Kept-as-is and cannot-clear preserved. |
| `utility.toolAudit.clearBlocked` | cn | English changed: drops 'by this version' cause the code cannot establish; kept-as-is and cannot-clear distinction preserved. |
| `utility.toolAudit.clearBlocked` | zh-Hant | English changed: drops unknown 'this version' cause; remaining kept-as-is and cannot-clear claims preserved. |
| `utility.toolAudit.clearBlocked` | de | English changed; remove unbacked version cause, keep kept-as-is and cannot-clear distinction. |
| `utility.toolAudit.clearBlocked` | es | English changed; drops the unknown 'this version' cause, keeps kept-as-is and cannot-clear consequences. |
| `utility.toolAudit.clearBlocked` | vi | English changed: version cause dropped; log is unreadable, kept as is, cannot be cleared. |
| `vaultKeyTemporarilyUnavailableHint` | ko | English changed: no 'appears once decrypted' promise; matches sibling vaultKeyTemporarilyUnavailable wording. |
| `vaultKeyTemporarilyUnavailableHint` | ja | New English replaces the decrypt promise with retry advice; wording matches sibling vaultKeyTemporarilyUnavailable. |
| `vaultKeyTemporarilyUnavailableHint` | cn | English changed: removes the 'appears once decrypted' promise; now 'try again in a moment', matching the sibling key's remedy. |
| `vaultKeyTemporarilyUnavailableHint` | zh-Hant | English changed: removes unguaranteed 'appears once decrypted' promise; matches sibling retry wording. |
| `vaultKeyTemporarilyUnavailableHint` | de | English changed; wording and Sie register match sibling vaultKeyTemporarilyUnavailable. |
| `vaultKeyTemporarilyUnavailableHint` | es | English changed; drops the unbacked 'appears once decrypted' promise. Matches sibling vaultKeyTemporarilyUnavailable wording. |
| `vaultKeyTemporarilyUnavailableHint` | vi | English changed: drops unguaranteed 'once decrypted' promise; matches sibling vaultKeyTemporarilyUnavailable wording in vi. |

## Korean for maintainer review (12)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved.

| Key | Before | After |
|---|---|---|
| `playground.canvasContextFailed` | 캔버스 컨텍스트를 만들지 못했습니다 | 이미지에서 선택한 영역을 잘라내지 못했습니다. |
| `removeIncompleteResponse` | 불완전 문단 제거 | 불완전 문장 제거 |
| `replyNotificationsBlocked` | Android 설정에서 RisuTanium의 알림이 꺼져 있습니다. 스위치를 눌러 설정을 여세요. | Android 설정에서 답변 알림이 꺼져 있습니다. 스위치를 눌러 해당 설정을 여세요. |
| `store2Boot.blockedStanding` | 완료되지 않은 작업이 아직 저장소에 기록되어 있습니다. 다른 탭을 닫고 새로고침하세요. | 완료되지 않은 작업이 아직 저장소에 기록되어 있습니다. 새로고침하여 다시 시도하세요. 이 화면이 다시 나타나면 앱이 열린 다른 탭이나 창을 모두 닫고 새로고침하세요. |
| `studioBiasUnreadable` | 이 목록에는 Studio에서 편집할 수 없는 값이 있어 여기서는 읽기 전용이에요. | 이 목록에는 Studio에서 읽을 수 없는 항목이 있어 저장된 그대로 표시해요. 목록 복구로 고칠 수 있어요. |
| `studioFieldRemovedQuotes` | 채팅에서 숨겨지는 제작자 노트 | 채팅의 제작자 노트 |
| `studioTgUnreadable` | 읽을 수 없는 줄 | 작성된 그대로의 줄 |
| `utility.history.deleteAllConfirm` | (count) => '저장된 대화 ${count}개를 모두 삭제하시겠습니까? 이 기기의 기록에서는 제거되지만, 이전 백업 파일에는 사본이 남아 있습니다.' | (count) => '저장된 대화 ${count}개를 모두 삭제하시겠습니까? 이 기기의 기록에서 제거됩니다. 이전에 만든 백업 파일은 변경되지 않습니다.' |
| `utility.history.deleteConfirm` | (title) => '"${title}"을(를) 삭제하시겠습니까? 이 기기의 기록에서는 제거되지만, 이전 백업 파일에는 사본이 남아 있습니다.' | (title) => '"${title}"을(를) 삭제하시겠습니까? 이 기기의 기록에서 제거됩니다. 이미 만든 백업 파일은 변경되지 않습니다.' |
| `utility.hooks.refusal.bad-entry` | 허용되지 않는 규칙입니다. 이름은 80자, 텍스트는 1000자, 목록은 16개 항목, 메시지 텍스트는 200자까지 가능합니다. | 허용되지 않는 규칙입니다. 이름이 있는지, 컨텍스트 규칙에 텍스트가 있는지, 목록의 모든 항목이 올바른지, 규칙이 길이 제한을 지켰는지 확인하세요. 이름은 80자, 텍스트는 1000자, 목록은 16개 항목, 메시지 텍스트는 200자까지 가능합니다. |
| `utility.toolAudit.clearBlocked` | 저장된 기록을 이 버전에서 읽을 수 없어 그대로 두며, 여기서 지울 수 없습니다. | 저장된 기록을 읽을 수 없어 그대로 두며, 여기서 지울 수 없습니다. |
| `vaultKeyTemporarilyUnavailableHint` | 키를 일시적으로 사용할 수 없습니다. 복호화되면 표시됩니다. | 키를 일시적으로 사용할 수 없습니다. 잠시 후 다시 시도하세요. |

## Register edits (2)

German: the file is dominantly Sie (heuristic word-marker count per line of de.ts at base 54f1d03e6: 636 lines with only Sie markers, 93 with only du markers, 8 with both; method in the Process disclosure). A string rewritten because its English changed is written in Sie, which is why `replyNotificationsBlocked` moves from du to Sie. The six du strings the maintainer approved for conversion belong to the E2, E3 and E4/E5 pages, not to this one; on 2026-12-13 the maintainer approved one more, the help line `replyNotificationsHelp`, so that it matches the status line under the same switch. cn and zh-Hant: the two delete confirmations contain no 您 or 你, like the other `utility.history` strings of those locales, so no register changes there.

| Key | Locale | Reason |
|---|---|---|
| `replyNotificationsBlocked` | de | English changed again after Gate 2: reply notifications are off in Android settings and the tap opens them. Written in Sie (a string rewritten for new English follows the majority register; the old text used du), the same as the help line under the switch. |
| `replyNotificationsHelp` | de | Register fix du to Sie to match the Sie status line under the same switch; maintainer approved, no other change. |

## Needs review (0)

None from the 17 paths. What the E2 and E3 pages still list under Needs review stays reported only: `chatShellLoadFailed` (a caller bug), the de strings that use du inside a du block, and the dead `sidebarUi.modelsFetchError`.

## Scope note

Every key here has a call site that was read. Gate 2 found the first approved English of `replyNotificationsBlocked` false against its call site; the defect claim the maintainer approved from had the case the wrong way round, and the corrected English was approved again. The eight E2 keys and three E3 keys were parked because the English had to change first; the English changes are the maintainer-approved list above, and two tests pinned the old English of the two delete confirmations and now follow the approved English: `src/lang/conversationStrings.test.ts` and `src/lib/Utility/tests/ConversationHistory.svelte.test.ts` (the latter was missed by a first scan that matched whole sentences and found by Gate 2; the scan now splits on punctuation and finds no other pinned text). The five label and help strings were approved for this PR only; the rest of E6 and all of E7 stay untouched.

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of Workflow runs, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the diff check and the test runs were scripts, not agents. The independent Gate 2 reviews of this PR were registered dispatches: round 1 returned `[REJECT]` (a pinned test that was red, and a false English string that the maintainer had approved from a wrong defect claim; both fixed, the English chosen again by the maintainer), round 2 was a fresh opus-reviewer and returned `[EDITORIAL]` (two wording notes, both taken: five reasons reworded against the old text, one zh-Hant verb changed from 開啟 to 前往 so the sentence cannot read as turning the settings on; that one string was checked by the diff check only, not reviewed again).
- Measured subagent token use of this PR: English proposals 14 agents, 0.87M; follow-up pass 28 agents, 1.26M; rework of the two keys that Gate 2 sent back 9 agents, 0.36M; together 51 agents, 2.49M. For the whole round to date (all classes, reported once per PR, not split by class) the earlier total of 501 agents and 33.75M becomes 552 agents and 36.24M. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string: counted per line of each file at base 54f1d03e6, `de.ts` has 636 lines with only Sie markers (Sie, Ihr and its forms), 93 with only du markers (du, dein and its forms, dich, dir) and 8 with both; `cn.ts` has 229 lines containing 您 and 112 containing 你; `zh-Hant.ts` has 241 containing 您 and 82 containing 你. A string whose English changed (maintainer-approved) was rewritten in all seven locales against the new English, in the file's majority register. Chinese 您/你 was changed only where the same flow already used one form.


## Not covered

All other class E6 labels (settings and labels) and class E7 (help) are not part of this round; only the five strings above were approved. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
