# UI copy key report, E3 (confirmation and destructive-action text) · 2026-12-13

One row per path and locale for class E3 (3098 pairs). Codes: A edited, K kept, R needs review, D no call site. The reason is the reviewer's, shortened; an edited row shows the old and the new text (shortened to 110 characters; the diff has the full text). Companion to [the slice summary](ui-copy-coverage-e3.md). Not native-reviewed; Korean awaits the maintainer.

| Key | Locale | Code | Reason | Old / new |
|---|---|---|---|---|
| `SwipeRegenerate` | ko | K | Matches English; 리롤/스와이프 are the established ko terms used in neighbouring strings. |  |
| `SwipeRegenerate` | ja | K | Matches English and sibling settingsShellInputSwipe terms (スワイプ, 再生成). |  |
| `SwipeRegenerate` | cn | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): 使用滑动重新生成 |
| `SwipeRegenerate` | zh-Hant | K | Matches English toggle label; 滑動 and 重新產生 consistent with neighbouring accessibility checkboxes. |  |
| `SwipeRegenerate` | de | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): Wischen zum Neu-Generieren verwenden |
| `SwipeRegenerate` | es | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): Usar deslizamiento para regenerar |
| `SwipeRegenerate` | vi | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): Sử dụng Vuốt để tạo lại |
| `advancedSettingsWarn` | ko | K | Conveys the same caution at warning level; no claim beyond English. |  |
| `advancedSettingsWarn` | ja | K | Faithful to English, same warning force, register consistent. |  |
| `advancedSettingsWarn` | cn | K | Matches English, warning force kept, no unguaranteed claim. |  |
| `advancedSettingsWarn` | zh-Hant | K | Faithful static caution, no unguaranteed claim; register 您 consistent. |  |
| `advancedSettingsWarn` | de | K | Matches English, Sie register consistent, warning force kept. |  |
| `advancedSettingsWarn` | es | K | Matches English, informal tu consistent with es file. |  |
| `advancedSettingsWarn` | vi | K | Matches English meaning and register; static caution with no unguaranteed claim. |  |
| `aiGenerationWarning` | ko | K | Faithful to English, no added claim. |  |
| `aiGenerationWarning` | ja | K | Matches English meaning; static disclaimer, no unguaranteed claim. |  |
| `aiGenerationWarning` | cn | K | Matches English meaning; cn punctuation and terms effective. |  |
| `aiGenerationWarning` | zh-Hant | A | Sentence lacks final full stop that English and sibling sentences have (punctuation defect); meaning unchanged. | 內容將由 AI 生成，可能包含不準確資訊或偏見 -> 內容將由 AI 生成，可能包含不準確資訊或偏見。 |
| `aiGenerationWarning` | de | K | Matches English, no unguaranteed claim. |  |
| `aiGenerationWarning` | es | K | Faithful to English, no unguaranteed claim. |  |
| `aiGenerationWarning` | vi | K | Faithful to English; static disclaimer, terms consistent. |  |
| `alerts.mcpOAuthHelperConsent` | ko | K | All consequences and {server}/{host} placeholders preserved; register consistent. |  |
| `alerts.mcpOAuthHelperConsent` | ja | K | Keeps every disclosure (third-party host, browser redirect, code sent) and both placeholders at full multiplicity. |  |
| `alerts.mcpOAuthHelperConsent` | cn | K | Keeps every disclosure and both placeholders; matches English. |  |
| `alerts.mcpOAuthHelperConsent` | zh-Hant | K | All {server}/{host} placeholders and consequences (browser redirect, code sent) preserved; matches English. |  |
| `alerts.mcpOAuthHelperConsent` | de | K | Faithful, placeholders intact, all consequences kept, Sie register. |  |
| `alerts.mcpOAuthHelperConsent` | es | K | Keeps every disclosure and both placeholders; consent force intact. |  |
| `alerts.mcpOAuthHelperConsent` | vi | K | All consequences and both {host}/{server} placeholders preserved; matches English. |  |
| `alerts.mcpStdioConsent` | ko | K | Matches English, interpolation intact, permission-request framing correct. |  |
| `alerts.mcpStdioConsent` | ja | K | Matches English, interpolation intact, permission-request framing preserved. |  |
| `alerts.mcpStdioConsent` | cn | K | Faithful, interpolation intact, permission-request framing preserved. |  |
| `alerts.mcpStdioConsent` | zh-Hant | K | Faithful permission request; moduleName interpolation intact. |  |
| `alerts.mcpStdioConsent` | de | K | Matches English; Werkzeuge is the de term for utility/tools in this dialog. |  |
| `alerts.mcpStdioConsent` | es | K | Matches English, interpolation intact. |  |
| `alerts.mcpStdioConsent` | vi | K | Matches English, interpolation intact, consistent mô-đun/công cụ terms. |  |
| `alerts.mcpStdioConsentArgument` | ko | K | Matches English; interpolations intact. |  |
| `alerts.mcpStdioConsentArgument` | ja | K | Label and interpolations match English; 引数 is the standard term. |  |
| `alerts.mcpStdioConsentArgument` | cn | K | Faithful label; both interpolations kept. |  |
| `alerts.mcpStdioConsentArgument` | zh-Hant | K | Short label line, interpolations intact, 參數 standard. |  |
| `alerts.mcpStdioConsentArgument` | de | K | Matches English, interpolations intact. |  |
| `alerts.mcpStdioConsentArgument` | es | K | Matches English, standard term. |  |
| `alerts.mcpStdioConsentArgument` | vi | K | Short label line, faithful, interpolations intact. |  |
| `alerts.mcpStdioConsentCommand` | ko | K | Matches English; interpolation intact. |  |
| `alerts.mcpStdioConsentCommand` | ja | K | Matches English; interpolation intact. |  |
| `alerts.mcpStdioConsentCommand` | cn | K | Faithful label with interpolation kept. |  |
| `alerts.mcpStdioConsentCommand` | zh-Hant | K | Short label line; 指令 consistent with zh-Hant slash command terms. |  |
| `alerts.mcpStdioConsentCommand` | de | K | Matches English, interpolation intact. |  |
| `alerts.mcpStdioConsentCommand` | es | K | Matches English, standard term. |  |
| `alerts.mcpStdioConsentCommand` | vi | K | Short label line, faithful, interpolation intact. |  |
| `alerts.mcpStdioConsentEnvironment` | ko | K | Matches English; 환경 변수 is consistent with the secret line. |  |
| `alerts.mcpStdioConsentEnvironment` | ja | K | Matches English; 環境変数 consistent with the secret variant. |  |
| `alerts.mcpStdioConsentEnvironment` | cn | K | Faithful label; 环境变量 consistent with secret line. |  |
| `alerts.mcpStdioConsentEnvironment` | zh-Hant | K | Matches English; 環境變數 standard. |  |
| `alerts.mcpStdioConsentEnvironment` | de | K | Matches English, interpolations intact. |  |
| `alerts.mcpStdioConsentEnvironment` | es | K | Matches English, standard term. |  |
| `alerts.mcpStdioConsentEnvironment` | vi | K | Faithful, consistent 'biến môi trường' term, interpolations intact. |  |
| `alerts.mcpStdioConsentQuestion` | ko | K | Keeps the capability warning and trust condition in full. |  |
| `alerts.mcpStdioConsentQuestion` | ja | K | Keeps the trust condition and the read/change files capability warning in full. |  |
| `alerts.mcpStdioConsentQuestion` | cn | K | Keeps the capability warning (read and change files) and trust condition. |  |
| `alerts.mcpStdioConsentQuestion` | zh-Hant | K | Keeps the full capability warning (read and change files) and trust condition. |  |
| `alerts.mcpStdioConsentQuestion` | de | K | Full capability warning kept, Sie register, matches English. |  |
| `alerts.mcpStdioConsentQuestion` | es | K | Keeps trust condition and file read/change consequence in full. |  |
| `alerts.mcpStdioConsentQuestion` | vi | K | Keeps full capability warning and trust condition; matches English. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | ko | K | Matches English; (비밀) mask is understandable and consistent with 비밀 값 in backup strings. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | ja | K | シークレット matches the term used for MCP secrets elsewhere in ja.ts. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | cn | K | Masked-value marker conveyed; 机密 consistent with other cn MCP strings. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | zh-Hant | K | Matches English; (secret) mask rendered as 機密, name interpolation intact. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | de | K | Matches English; (geheim) masks value. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | es | K | Matches English; '(secreto)' mask is clear. |  |
| `alerts.mcpStdioConsentSecretEnvironment` | vi | K | Matches English; (bí mật) mask stands for withheld value. |  |
| `alerts.mcpWorkspaceStdioConsent` | ko | K | Matches English; both interpolations kept. |  |
| `alerts.mcpWorkspaceStdioConsent` | ja | K | Matches English; both interpolations present. |  |
| `alerts.mcpWorkspaceStdioConsent` | cn | K | Faithful; both interpolations kept, permission-request framing intact. |  |
| `alerts.mcpWorkspaceStdioConsent` | zh-Hant | K | Faithful to English; server and workspace interpolations intact. |  |
| `alerts.mcpWorkspaceStdioConsent` | de | A | Inconsistent term: sibling mcpStdioConsent in the same consent dialog family says MCP-Werkzeuge, this says MCP-Tools. | (server, workspace) => 'Der Server ${server} im Arbeitsbereich ${workspace} möchte auf diesem Gerät ein Progr... -> (server: string, workspace: string) => 'Der Server ${server} im Arbeitsbereich ${workspace} möchte auf diesem... |
| `alerts.mcpWorkspaceStdioConsent` | es | K | Matches English, both interpolations kept. |  |
| `alerts.mcpWorkspaceStdioConsent` | vi | K | Matches English; both interpolations present; 'không gian làm việc' used consistently. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | ko | K | Keeps capability warning and trust condition in full. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | ja | K | Keeps trust condition and file read/change warning in full. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | cn | K | Keeps capability warning and trust condition. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | zh-Hant | K | Keeps capability warning and trust condition; matches English. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | de | K | Full warning kept, matches English. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | es | K | Keeps trust condition and consequence in full. |  |
| `alerts.mcpWorkspaceStdioConsentQuestion` | vi | K | Keeps capability warning and trust condition; matches English. |  |
| `alerts.realmReportConfirm` | ko | K | Bare question matches English; nothing is sent at this step and none is claimed. |  |
| `alerts.realmReportConfirm` | ja | K | Bare question matches English; 通報 consistent with realmReport label. |  |
| `alerts.realmReportConfirm` | cn | K | Short bare question matches English; 举报 apt. |  |
| `alerts.realmReportConfirm` | zh-Hant | K | Short confirm question; 檢舉 matches realmReport label and prompt. |  |
| `alerts.realmReportConfirm` | de | K | Matches English; short confirm question. |  |
| `alerts.realmReportConfirm` | es | K | Matches English; 'denuncia' term consistent with realmReportPrompt. |  |
| `alerts.realmReportConfirm` | vi | K | Bare question matching English; no unguaranteed claim. |  |
| `backupChatDraftsConfirm` | ko | K | Counts, leave-out and device-keeps/.rtb-includes distinctions preserved; 요 register matches other ko backup strings. |  |
| `backupChatDraftsConfirm` | ja | K | Counts, device-keeps and .rtb-includes distinctions preserved; ja counter form needs no plural logic. |  |
| `backupChatDraftsConfirm` | cn | K | Keeps omission, device-keeps and .rtb-includes distinctions with exact counts; no plural form needed in Chinese. |  |
| `backupChatDraftsConfirm` | zh-Hant | K | Counts, omission and .rtb/device-keeps distinction preserved; Chinese needs no plural branch. |  |
| `backupChatDraftsConfirm` | de | K | Matches English, singular/plural logic and consequences kept, Sie register. |  |
| `backupChatDraftsConfirm` | es | K | Matches English incl. singular/plural logic and loss/kept distinction. |  |
| `backupChatDraftsConfirm` | vi | K | Keeps counts, leave-out and device-keeps/.rtb-includes distinctions; vi needs no plural branch. |  |
| `backupChroMemoryConfirm` | ko | K | Matches English, all distinctions kept. |  |
| `backupChroMemoryConfirm` | ja | K | Matches English, keeps leave-out and kept-on-device distinction. |  |
| `backupChroMemoryConfirm` | cn | K | Matches English, all three items and consequences kept. |  |
| `backupChroMemoryConfirm` | zh-Hant | K | Matches English with all consequences; terms consistent. |  |
| `backupChroMemoryConfirm` | de | K | Matches English, keeps left-out and device-keeps distinction. |  |
| `backupChroMemoryConfirm` | es | K | Matches English, keeps left-out versus kept distinction. |  |
| `backupChroMemoryConfirm` | vi | K | Matches English, all distinctions preserved. |  |
| `backupConversationsConfirm` | ko | K | Matches English with {what} intact; distinctions kept. |  |
| `backupConversationsConfirm` | ja | K | Matches English; ${what} preserved. |  |
| `backupConversationsConfirm` | cn | K | Matches English; 工具和混合对话 consistent with settingsShellDataKindConversations. |  |
| `backupConversationsConfirm` | zh-Hant | K | Matches English; 工具 for Utility consistent with chatShellUtility, {what} intact. |  |
| `backupConversationsConfirm` | de | K | Matches English; Dienstprogramm-/Hybrid-Unterhaltungen consistent with settingsShellDataKindConversations. |  |
| `backupConversationsConfirm` | es | K | Matches English; {what} placement and kept/included statements intact. |  |
| `backupConversationsConfirm` | vi | K | Matches English; Tiện ích/Kết hợp match vi.ts utility/hybrid terms; {what} intact. |  |
| `backupIrisHistoryConfirm` | ko | K | Matches English, all distinctions kept. |  |
| `backupIrisHistoryConfirm` | ja | K | Matches English, full consequence preserved. |  |
| `backupIrisHistoryConfirm` | cn | K | Matches English, consequences kept. |  |
| `backupIrisHistoryConfirm` | zh-Hant | K | Matches English; omission and retention distinctions kept. |  |
| `backupIrisHistoryConfirm` | de | K | Matches English, Sie register. |  |
| `backupIrisHistoryConfirm` | es | K | Matches English, consequence intact. |  |
| `backupIrisHistoryConfirm` | vi | K | Matches English; distinctions preserved. |  |
| `backupMcpServersConfirm` | ko | K | Matches English; name list and 'and N more' structure preserved exactly. |  |
| `backupMcpServersConfirm` | ja | K | Matches English; name list and 'more' structure preserved, シークレット consistent. |  |
| `backupMcpServersConfirm` | cn | K | Matches English; newline and name-list structure and more-count preserved. |  |
| `backupMcpServersConfirm` | zh-Hant | K | Name list, \n structure and 'N more' line preserved; matches English. |  |
| `backupMcpServersConfirm` | de | K | Matches English, name list and 'und N weitere' structure intact. |  |
| `backupMcpServersConfirm` | es | K | Matches English; name list and 'y N más' structure preserved. |  |
| `backupMcpServersConfirm` | vi | K | Matches English; name-list and 'and N more' structure and escapes intact. |  |
| `backupPresetLocksConfirm` | ko | K | Matches English; ids join expression intact. |  |
| `backupPresetLocksConfirm` | ja | K | Matches English; ids interpolation preserved. |  |
| `backupPresetLocksConfirm` | cn | K | Matches English; ids interpolation kept. |  |
| `backupPresetLocksConfirm` | zh-Hant | K | ids.join interpolation intact; 預設集 acceptable alongside 預設 elsewhere. |  |
| `backupPresetLocksConfirm` | de | A | Register fix: 'deiner' (du) in a Sie flow; sibling backup confirms use Ihre. | (ids) => 'Ein .bin-Backup hat keinen Platz für die Feldsperren deiner Voreinstellung (${ids.join(', ')}), dah... -> (ids: readonly string[]) => 'Ein .bin-Backup hat keinen Platz für die Feldsperren Ihrer Voreinstellung (${ids... |
| `backupPresetLocksConfirm` | es | K | Matches English; 'preset' term consistent with es file. |  |
| `backupPresetLocksConfirm` | vi | K | Matches English; 'cài đặt trước' is the file's preset term; ids join intact. |  |
| `backupSkillLibraryConfirm` | ko | K | Matches English; list structure preserved. |  |
| `backupSkillLibraryConfirm` | ja | K | Matches English; list structure preserved. |  |
| `backupSkillLibraryConfirm` | cn | K | Matches English; name-list structure preserved. |  |
| `backupSkillLibraryConfirm` | zh-Hant | K | Matches English; names/more structure preserved. |  |
| `backupSkillLibraryConfirm` | de | K | Matches English, list structure intact. |  |
| `backupSkillLibraryConfirm` | es | K | Matches English; skills term consistent with es file. |  |
| `backupSkillLibraryConfirm` | vi | K | Matches English; 'kỹ năng' consistent with file; list structure intact. |  |
| `backupUsageStatsConfirm` | ko | K | Matches English, all distinctions kept. |  |
| `backupUsageStatsConfirm` | ja | K | Matches English, full consequence preserved. |  |
| `backupUsageStatsConfirm` | cn | K | Matches English, consequences kept. |  |
| `backupUsageStatsConfirm` | zh-Hant | K | Matches English; omission and device-keeps distinction preserved. |  |
| `backupUsageStatsConfirm` | de | K | Matches English, Sie register, consequences kept. |  |
| `backupUsageStatsConfirm` | es | K | Matches English, consequence intact. |  |
| `backupUsageStatsConfirm` | vi | K | Matches English; uses 'mô hình' for AI model correctly. |  |
| `blockRealmCreatorConfirm` | ko | K | Matches English; {creator} intact; 제작자 term fine. |  |
| `blockRealmCreatorConfirm` | ja | K | Matches English; {creator} preserved. |  |
| `blockRealmCreatorConfirm` | cn | K | Faithful; placeholder kept; 屏蔽 is a normal term for block. |  |
| `blockRealmCreatorConfirm` | zh-Hant | K | Matches English; 封鎖 consistent with blockRealmCreator and unblock labels; {creator} intact. |  |
| `blockRealmCreatorConfirm` | de | K | Matches English, {creator} intact. |  |
| `blockRealmCreatorConfirm` | es | K | Matches English, {creator} kept. |  |
| `blockRealmCreatorConfirm` | vi | K | Matches English; {creator} intact. |  |
| `cardUpdate.greetingsWarning` | ko | K | Maintainer's term 첫 메시지 is also this sheet's sectionGreetings label, so warning and row agree; English imprecision is not a ko defect. |  |
| `cardUpdate.greetingsWarning` | ja | K | 挨拶 matches the same sheet's sectionGreetings (挨拶) and covers alternates; the edit would break label consistency. Taste only. |  |
| `cardUpdate.greetingsWarning` | cn | A | Half-width comma in Chinese sentence; cn uses full-width ，. Wording otherwise unchanged. | 问候语将会改变。现有聊天会保留其消息,但会显示文件中的第一条消息。 -> 问候语将会改变。现有聊天会保留其消息，但会显示文件中的第一条消息。 |
| `cardUpdate.greetingsWarning` | zh-Hant | A | ASCII comma inside Traditional Chinese sentence; use full-width comma. Meaning unchanged. English is mildly unclear but locale matches it. | 問候語將會改變。現有聊天會保留其訊息,但會顯示檔案中的第一則訊息。 -> 問候語將會改變。現有聊天會保留其訊息，但會顯示檔案中的第一則訊息。 |
| `cardUpdate.greetingsWarning` | de | K | Begrüßungen matches the same sheet's sectionGreetings and covers alternates; 'ersten Nachrichten' would mismatch the row label and narrow m... |  |
| `cardUpdate.greetingsWarning` | es | K | Faithful to English; Saludos matches sectionGreetings and primer mensaje matches es usage. English imprecision is minor. |  |
| `cardUpdate.greetingsWarning` | vi | K | Faithful to English; 'Lời chào' matches sectionGreetings in same screen. |  |
| `cardUpdate.willRemove` | ko | K | Matches English; Korean needs no plural branch. |  |
| `cardUpdate.willRemove` | ja | K | Matches English; Japanese needs no singular/plural branch. |  |
| `cardUpdate.willRemove` | cn | K | Count handled without plural need in Chinese; matches English. |  |
| `cardUpdate.willRemove` | zh-Hant | K | Count interpolation intact; Chinese has no singular/plural split. |  |
| `cardUpdate.willRemove` | de | K | Matches English, 1/many plural handled. |  |
| `cardUpdate.willRemove` | es | K | Correct singular/plural, matches English. |  |
| `cardUpdate.willRemove` | vi | K | Matches English; Vietnamese needs no singular/plural branch. |  |
| `charBulkExportBareConfirm` | ko | K | All kept/left-out items and the no-assets consequence preserved; 임포트 retained. |  |
| `charBulkExportBareConfirm` | ja | K | Matches English; keeps what is kept, what is left out and the import consequence. |  |
| `charBulkExportBareConfirm` | cn | K | Matches English, what is kept and left out and import consequence preserved. |  |
| `charBulkExportBareConfirm` | zh-Hant | K | All kept and omitted items and the no-assets-after-import consequence preserved; 匯入/匯出 consistent. |  |
| `charBulkExportBareConfirm` | de | K | Matches English, all consequences kept. |  |
| `charBulkExportBareConfirm` | es | K | Matches English; 'recursos' consistent with es asset term; loss stated in full. |  |
| `charBulkExportBareConfirm` | vi | K | Matches English; keeps what is kept and left out and the no-assets consequence. |  |
| `chatImportSwipesNotKept` | ko | A | English changed: count is dropped swipes, not messages. 임포트 term kept; singular and plural identical in Korean. | (count) => '메시지 ${count}개는 표시된 답변만 유지했으며, 나머지 스와이프는 임포트하지 않았습니다.' -> (count: number) => '다른 스와이프 ${count}개는 임포트되지 않았으며, 표시된 답변만 유지했습니다.' |
| `chatImportSwipesNotKept` | ja | A | English changed: count is dropped swipes, not messages; ja must say N other swipes were not imported. | (count) => count === 1 ? '1件のメッセージについて表示中の返答のみを保持し、他のスワイプはインポートされませんでした。' : '${count} 件のメッセージについて表示中の返答のみを保持し... -> (count: number) => count === 1 ? '他の1件のスワイプはインポートされず、表示中の返答のみが保持されました。' : '他の ${count} 件のスワイプはインポートされず、表示中の返答... |
| `chatImportSwipesNotKept` | cn | A | English changed: count is dropped swipes, not messages; new text states that. | (count) => count === 1 ? '有 1 条消息仅保留了当前显示的回复，其他滑动回复未导入。' : '有 ${count} 条消息仅保留了当前显示的回复，其他滑动回复未导入。' -> (count: number) => count === 1 ? '有 1 个其他滑动回复未导入；仅保留了当前显示的回复。' : '有 ${count} 个其他滑动回复未导入；仅保留了当前显示的回复。' |
| `chatImportSwipesNotKept` | zh-Hant | A | English changed: count is dropped swipes, not messages; text must follow new English. | (count) => count === 1 ? '有 1 則訊息僅保留了目前顯示的回覆，其他滑動回覆未匯入。' : '有 ${count} 則訊息僅保留了目前顯示的回覆，其他滑動回覆未匯入。' -> (count: number) => count === 1 ? '有 1 則其他滑動回覆未匯入；僅保留目前顯示的回覆。' : '有 ${count} 則其他滑動回覆未匯入；僅保留目前顯示的回覆。' |
| `chatImportSwipesNotKept` | de | A | New English counts dropped swipes, not messages; de rewritten to match, count and plural branch kept. | (count) => count === 1 ? 'Bei 1 Nachricht wurde nur die angezeigte Antwort behalten; die alternativen Antwort... -> (count: number) => count === 1 ? '1 alternative Antwort wurde nicht importiert; nur die angezeigte Antwort wu... |
| `chatImportSwipesNotKept` | es | A | New English counts dropped swipes, not messages; locale must say so. Plural forms for 1 and N kept. | (count) => count === 1 ? 'En 1 mensaje solo se conservó la respuesta mostrada; sus otras respuestas alternati... -> (count: number) => count === 1 ? 'No se importó 1 respuesta alternativa; solo se conservó la respuesta mostra... |
| `chatImportSwipesNotKept` | vi | A | Follows new English: count is dropped swipes, not messages. Vietnamese has no plural split, so a single template; bare function without key. | (count) => 'Với ${count} tin nhắn, chỉ giữ lại phản hồi đang hiển thị; các phản hồi thay thế khác không được ... -> (count: number) => '${count} phản hồi thay thế khác không được nhập; chỉ giữ lại phản hồi đang hiển thị.' |
| `chatShellDeleteArchivedChatConfirm` | ko | K | Matches English; name interpolation intact. |  |
| `chatShellDeleteArchivedChatConfirm` | ja | K | Matches English; name interpolation and quotes preserved. |  |
| `chatShellDeleteArchivedChatConfirm` | cn | K | Faithful confirm question with name interpolation. |  |
| `chatShellDeleteArchivedChatConfirm` | zh-Hant | K | Matches English; 「」 quotes and 已封存 appropriate; name interpolation intact. |  |
| `chatShellDeleteArchivedChatConfirm` | de | K | Matches English, quotes and name intact. |  |
| `chatShellDeleteArchivedChatConfirm` | es | K | Matches English, name interpolation kept. |  |
| `chatShellDeleteArchivedChatConfirm` | vi | K | Matches English; straight quotes and {name} intact; 'đã lưu trữ' for archived. |  |
| `chatShellDeleteChat` | ko | K | Short conventional label, used consistently as action label. |  |
| `chatShellDeleteChat` | ja | K | Short conventional action label; consistent with Delete folder. |  |
| `chatShellDeleteChat` | cn | K | Short action label, standard term. |  |
| `chatShellDeleteChat` | zh-Hant | K | Short action label, matches English and the 聊天 term. |  |
| `chatShellDeleteChat` | de | K | Short label, conventional term. |  |
| `chatShellDeleteChat` | es | K | Short label, standard term 'Eliminar chat'. |  |
| `chatShellDeleteChat` | vi | K | Short action label, consistent 'cuộc trò chuyện' term. |  |
| `chatShellDeleteChatConfirm` | ko | K | Matches English; name and count interpolations intact; Korean needs no plural. |  |
| `chatShellDeleteChatConfirm` | ja | K | Matches English; count and name preserved, no plural logic needed in ja. |  |
| `chatShellDeleteChatConfirm` | cn | K | Matches English, count and name kept. |  |
| `chatShellDeleteChatConfirm` | zh-Hant | K | Name and count preserved; no plural needed in Chinese. |  |
| `chatShellDeleteChatConfirm` | de | K | Matches English, singular/plural correct. |  |
| `chatShellDeleteChatConfirm` | es | K | Correct singular/plural and agreement with count; matches English. |  |
| `chatShellDeleteChatConfirm` | vi | K | Matches English with name and count; no plural form needed in Vietnamese. |  |
| `chatShellDeleteFolder` | ko | K | Conventional label matching English. |  |
| `chatShellDeleteFolder` | ja | K | Short conventional action label. |  |
| `chatShellDeleteFolder` | cn | K | Short label, standard term. |  |
| `chatShellDeleteFolder` | zh-Hant | K | Short action label matching English. |  |
| `chatShellDeleteFolder` | de | K | Short label, conventional term. |  |
| `chatShellDeleteFolder` | es | K | Short label, matches English. |  |
| `chatShellDeleteFolder` | vi | K | Short action label, correct term. |  |
| `chatShellDeleteFromHere` | ko | K | Matches English and includes tapped message sense; concise. |  |
| `chatShellDeleteFromHere` | ja | K | Matches English; includes the tapped message as English does. |  |
| `chatShellDeleteFromHere` | cn | K | Matches English; 从此处开始删除 clear for the action sheet. |  |
| `chatShellDeleteFromHere` | zh-Hant | K | Clear label matching English; includes the tapped message as English does. |  |
| `chatShellDeleteFromHere` | de | K | Matches English, concise. |  |
| `chatShellDeleteFromHere` | es | K | Matches English, includes tapped message as 'desde aquí'. |  |
| `chatShellDeleteFromHere` | vi | K | Short action label matching English. |  |
| `chatShellDeleteOnlyChat` | ko | K | Matches English reason; enforced one-chat minimum stated. |  |
| `chatShellDeleteOnlyChat` | ja | K | Matches English reason; app enforces the one-chat minimum. |  |
| `chatShellDeleteOnlyChat` | cn | K | Matches English, reason for the disabled item conveyed. |  |
| `chatShellDeleteOnlyChat` | zh-Hant | K | Matches English reason for the disabled item. |  |
| `chatShellDeleteOnlyChat` | de | K | Matches English; Figur is the term used by sibling chat-shell keys. |  |
| `chatShellDeleteOnlyChat` | es | K | Matches English; states the enforced minimum. |  |
| `chatShellDeleteOnlyChat` | vi | K | Matches English reason; terms consistent. |  |
| `chatShellDeletePendingStop` | ko | K | Conveys pending sequence without claiming outcome. |  |
| `chatShellDeletePendingStop` | ja | K | Matches English; progressive wording claims no completed delete. |  |
| `chatShellDeletePendingStop` | cn | K | Pending status, no outcome claim; matches English. |  |
| `chatShellDeletePendingStop` | zh-Hant | K | Status text matches English and does not claim completion. |  |
| `chatShellDeletePendingStop` | de | K | Matches English status text. |  |
| `chatShellDeletePendingStop` | es | K | Matches English, progress status without outcome claim. |  |
| `chatShellDeletePendingStop` | vi | K | Status line matches English; does not claim the delete finished. |  |
| `chatShellDeleteRangeButton` | ko | K | Short button, count interpolation intact. |  |
| `chatShellDeleteRangeButton` | ja | K | Short button matching English with count preserved. |  |
| `chatShellDeleteRangeButton` | cn | K | Concise button with count; 条 matches 消息 in sibling confirm. |  |
| `chatShellDeleteRangeButton` | zh-Hant | K | Count interpolation intact; 則 matches 訊息 in sibling confirm strings. |  |
| `chatShellDeleteRangeButton` | de | K | Matches English; count with löschen is effective in a button. |  |
| `chatShellDeleteRangeButton` | es | K | Short button 'Eliminar N', matches English. |  |
| `chatShellDeleteRangeButton` | vi | K | Short button matching English with count interpolation. |  |
| `chatShellRemoveAttachment` | ko | K | Matches English; 첨부 파일 standard term. |  |
| `chatShellRemoveAttachment` | ja | K | Short aria label matching English; works with appended ': filename'. |  |
| `chatShellRemoveAttachment` | cn | K | Standard label, works as aria-label and chip prefix. |  |
| `chatShellRemoveAttachment` | zh-Hant | K | Short aria label; 移除 matches English Remove. |  |
| `chatShellRemoveAttachment` | de | K | Matches English, concise label. |  |
| `chatShellRemoveAttachment` | es | K | Matches English, standard label. |  |
| `chatShellRemoveAttachment` | vi | K | Short aria label; 'Gỡ tệp đính kèm' fits a draft-only removal. |  |
| `chatShellSendWaitsForDelete` | ko | K | Matches English tooltip; 답변 consistent with neighbouring delete-confirm strings. |  |
| `chatShellSendWaitsForDelete` | ja | K | Matches English tooltip, no outcome promised. |  |
| `chatShellSendWaitsForDelete` | cn | K | Matches English; no outcome promised. |  |
| `chatShellSendWaitsForDelete` | zh-Hant | K | Tooltip matches English and states only a pending wait. |  |
| `chatShellSendWaitsForDelete` | de | K | Matches English, no unguaranteed claim. |  |
| `chatShellSendWaitsForDelete` | es | K | Matches English tooltip, no outcome promise. |  |
| `chatShellSendWaitsForDelete` | vi | K | Tooltip matches English; no outcome promised. |  |
| `chatShellStopAndDelete` | ko | K | Short label matching English. |  |
| `chatShellStopAndDelete` | ja | K | Short action label matching English. |  |
| `chatShellStopAndDelete` | cn | K | Short label matches English. |  |
| `chatShellStopAndDelete` | zh-Hant | K | Short label matching English. |  |
| `chatShellStopAndDelete` | de | K | Matches English, concise label. |  |
| `chatShellStopAndDelete` | es | K | Short label, matches English. |  |
| `chatShellStopAndDelete` | vi | K | Short action label matching English. |  |
| `chatShellToggleScopeUndo` | ko | K | 실행 취소 is the established ko undo term, matching UndoRefused. |  |
| `chatShellToggleScopeUndo` | ja | K | Standard 元に戻す for Undo. |  |
| `chatShellToggleScopeUndo` | cn | K | 撤销 consistent with other cn undo strings. |  |
| `chatShellToggleScopeUndo` | zh-Hant | K | 復原 consistent with chatShellToggleScopeUndoRefused (無法復原) in same flow. |  |
| `chatShellToggleScopeUndo` | de | K | Standard term Rückgängig used elsewhere in de. |  |
| `chatShellToggleScopeUndo` | es | K | Standard 'Deshacer' button label. |  |
| `chatShellToggleScopeUndo` | vi | K | Standard 'Hoàn tác' button label. |  |
| `chatShellTogglesDiscarded` | ko | K | Matches English; 토글 term consistent across ko toggle strings; undo is offered alongside. |  |
| `chatShellTogglesDiscarded` | ja | K | Matches English; 破棄 accurately states values were discarded. |  |
| `chatShellTogglesDiscarded` | cn | K | Matches English; 开关 consistent with toggle strings in cn. |  |
| `chatShellTogglesDiscarded` | zh-Hant | K | Matches English; 捨棄 conveys discard with undo available. |  |
| `chatShellTogglesDiscarded` | de | K | Matches English, discarded meaning kept. |  |
| `chatShellTogglesDiscarded` | es | K | Matches English; 'descartaron' states discard without extra claim. |  |
| `chatShellTogglesDiscarded` | vi | K | Matches English; 'công tắc' is the file's toggle term. |  |
| `chroMemoryLoreRemoved` | ko | K | Matches English meaning; count is always 1 or more and Korean has no plural form. |  |
| `chroMemoryLoreRemoved` | ja | K | Matches English count and meaning; function structure intact; no unguaranteed claim. |  |
| `chroMemoryLoreRemoved` | cn | K | Matches English; Chinese needs no plural branch and states only the recorded trim fact. |  |
| `chroMemoryLoreRemoved` | zh-Hant | A | Inconsistent counter: zh-Hant counts Lorebook 條目 with 個 elsewhere (chatShellLoreUsed, studioLoreImported), not 則. | (count) => '為騰出空間，已略去 ${count} 則召回的 Lorebook 條目' -> (count: number) => '為騰出空間，已略去 ${count} 個召回的 Lorebook 條目' |
| `chroMemoryLoreRemoved` | de | K | Matches English, handles count 1 and plural, term Lore-Buch consistent with the file. |  |
| `chroMemoryLoreRemoved` | es | K | Matches English, correct singular/plural, reports a recorded fact without extra claims. |  |
| `chroMemoryLoreRemoved` | vi | K | Matches English count and meaning; vi has no plural form and 'lorebook' is an established vi term here. |  |
| `cleanUnusedFilesConfirm` | ko | K | Keeps every consequence (unused, other tabs, irreversible); MiB left to #2003. |  |
| `cleanUnusedFilesConfirm` | ja | K | Keeps count, size, permanence and close-other-tabs instruction; expression intact. |  |
| `cleanUnusedFilesConfirm` | cn | K | Keeps count, size, irreversibility and close-other-tabs instruction; interpolations intact. |  |
| `cleanUnusedFilesConfirm` | zh-Hant | K | Matches English, keeps size logic, consequence and no-undo; register consistent. |  |
| `cleanUnusedFilesConfirm` | de | K | Matches English incl. permanence, other-tab warning and size; Sie register consistent. Datei(en) mirrors English. |  |
| `cleanUnusedFilesConfirm` | es | K | Matches English incl. size, consequences and permanence; tú register consistent; archivo(s) mirrors source. |  |
| `cleanUnusedFilesConfirm` | vi | K | Matches English; 'thẻ' for browser tab is used by all sibling cleanUnusedFiles notices. Changing one splits the feature's terminology; need... |  |
| `cleanUnusedFilesConfirmNode` | ko | K | Full meaning incl. later branch, Yes assertion and irreversibility; matches alertComp yes label 예. |  |
| `cleanUnusedFilesConfirmNode` | ja | K | All consequences, later-count sentence and Yes-as-assertion preserved; interpolations exact. |  |
| `cleanUnusedFilesConfirmNode` | cn | K | Preserves the later-count branch, age rule, 500 cap, Yes-as-assertion and irreversibility; matches English. |  |
| `cleanUnusedFilesConfirmNode` | zh-Hant | K | Faithful to English incl. later branch, 500 cap, Yes assertion and permanence. |  |
| `cleanUnusedFilesConfirmNode` | de | K | Matches English; 'Mit JA' agrees with alertComp.yes 'JA'; all consequences kept; Sie register. |  |
| `cleanUnusedFilesConfirmNode` | es | K | Faithful to English including later branch, age rule and Yes-assertion; no added claims. |  |
| `cleanUnusedFilesConfirmNode` | vi | K | Matches English including later branch and CÓ assertion; 'thẻ' consistent with sibling clean-up notices, so a lone change would split terms. |  |
| `clearTranslationCacheConfirm` | ko | K | Matches English; consequence and irreversibility preserved. |  |
| `clearTranslationCacheConfirm` | ja | K | Matches English, states irreversibility, polite register consistent. |  |
| `clearTranslationCacheConfirm` | cn | K | Matches English, keeps irreversibility and question. |  |
| `clearTranslationCacheConfirm` | zh-Hant | K | Matches English, states deletion and no undo. |  |
| `clearTranslationCacheConfirm` | de | K | Faithful to English, keeps permanence and question, neutral register. |  |
| `clearTranslationCacheConfirm` | es | K | Matches English meaning and permanence. |  |
| `clearTranslationCacheConfirm` | vi | K | Matches English, keeps irreversibility and confirm question. |  |
| `confirm` | ko | K | Standard term 확인 works as dialog heading; ko matches English. |  |
| `confirm` | ja | K | Standard term 確認 works as dialog heading; English lone-button issue is not a ja defect. |  |
| `confirm` | cn | K | Standard dialog heading and cn already uses 确定 for the same concept; matches English. |  |
| `confirm` | zh-Hant | K | Standard term 確認 works as dialog heading and dismiss button. |  |
| `confirm` | de | K | Standard term; works as dialog heading; matches English. |  |
| `confirm` | es | K | Standard term as dialog heading; English defect (lone informational button) does not change the translation. |  |
| `confirm` | vi | K | Standard 'Xác nhận'; matches English as heading and as dismiss button. |  |
| `confirmInstallPluginViaPlugin` | ko | K | Faithful, keeps danger warning and placeholders; register consistent. |  |
| `confirmInstallPluginViaPlugin` | ja | K | Matches English, placeholders {source} and {plugin} intact, danger warning retained. |  |
| `confirmInstallPluginViaPlugin` | cn | K | Faithful, placeholders intact, 插件 term consistent, risk sentence kept. |  |
| `confirmInstallPluginViaPlugin` | zh-Hant | K | Matches English; placeholders and trust warning intact. |  |
| `confirmInstallPluginViaPlugin` | de | K | Matches English incl. trust warning; Sie register; {source} and {plugin} intact. |  |
| `confirmInstallPluginViaPlugin` | es | K | Matches English, keeps the trust warning, tú register consistent. |  |
| `confirmInstallPluginViaPlugin` | vi | K | Matches English incl. trust warning and placeholders; register consistent with other vi plugin prompts. |  |
| `confirmInstallPluginViaUnknownPlugin` | ko | K | Faithful, keeps danger warning and {plugin}. |  |
| `confirmInstallPluginViaUnknownPlugin` | ja | K | Matches English; generic 'あるプラグイン' fits unknown caller; warning kept. |  |
| `confirmInstallPluginViaUnknownPlugin` | cn | K | Faithful, placeholder intact, generic 'a plugin' correct for unknown caller. |  |
| `confirmInstallPluginViaUnknownPlugin` | zh-Hant | K | Matches English; unknown caller wording and warning intact. |  |
| `confirmInstallPluginViaUnknownPlugin` | de | K | Matches English incl. trust warning; Sie register; {plugin} intact. |  |
| `confirmInstallPluginViaUnknownPlugin` | es | K | Matches English, keeps the trust warning. |  |
| `confirmInstallPluginViaUnknownPlugin` | vi | K | Matches English, placeholders and warning intact. |  |
| `confirmUpdatePluginSelf` | ko | K | Matches English incl. settings-kept statement and all placeholders. |  |
| `confirmUpdatePluginSelf` | ja | K | Matches English including settings-retention statement and all placeholders. |  |
| `confirmUpdatePluginSelf` | cn | K | Matches English including settings-kept sentence and all three placeholders. |  |
| `confirmUpdatePluginSelf` | zh-Hant | K | Matches English, placeholders and settings-kept sentence preserved. |  |
| `confirmUpdatePluginSelf` | de | K | Matches English, keeps settings-retention statement, placeholders intact, Sie. |  |
| `confirmUpdatePluginSelf` | es | K | Matches English incl. settings retention and placeholders. |  |
| `confirmUpdatePluginSelf` | vi | K | Matches English incl. settings-kept statement and all placeholders. |  |
| `confirmUpdatePluginViaPlugin` | ko | K | Faithful, keeps warning, settings note and placeholders. |  |
| `confirmUpdatePluginViaPlugin` | ja | K | Matches English; danger warning, retention sentence and placeholders preserved. |  |
| `confirmUpdatePluginViaPlugin` | cn | K | Matches English with risk and settings-retention sentences; placeholder multiplicity preserved. |  |
| `confirmUpdatePluginViaPlugin` | zh-Hant | K | Matches English; all five placeholders and both claims preserved. |  |
| `confirmUpdatePluginViaPlugin` | de | K | Matches English incl. danger note and settings retention; placeholders intact; Sie. |  |
| `confirmUpdatePluginViaPlugin` | es | K | Matches English incl. warning, retention and all placeholders. |  |
| `confirmUpdatePluginViaPlugin` | vi | K | Matches English, warning and placeholder multiplicity preserved. |  |
| `confirmUpdatePluginViaUnknownPlugin` | ko | K | Faithful, keeps warning, settings note and placeholders. |  |
| `confirmUpdatePluginViaUnknownPlugin` | ja | K | Matches English; all placeholders and warnings preserved. |  |
| `confirmUpdatePluginViaUnknownPlugin` | cn | K | Matches English; all placeholders and consequences preserved. |  |
| `confirmUpdatePluginViaUnknownPlugin` | zh-Hant | K | Matches English; placeholders and claims preserved. |  |
| `confirmUpdatePluginViaUnknownPlugin` | de | K | Matches English incl. danger note and settings retention; placeholders intact; Sie. |  |
| `confirmUpdatePluginViaUnknownPlugin` | es | K | Matches English incl. warning, retention and all placeholders. |  |
| `confirmUpdatePluginViaUnknownPlugin` | vi | K | Matches English, warning and placeholders preserved. |  |
| `connectionsDelete` | ko | K | Matches the screen's 지우기 term (키 지우기, 지울까요) and 요 register. |  |
| `connectionsDelete` | ja | K | Short conventional button label; 削除 consistent with locale. |  |
| `connectionsDelete` | cn | K | Short conventional label, matches English and cn connection term. |  |
| `connectionsDelete` | zh-Hant | K | Clear button label; 連線 consistent with the connections screen. |  |
| `connectionsDelete` | de | K | Short conventional label matching English; löschen consistent with connectionsDeleteQ and Deleted. |  |
| `connectionsDelete` | es | K | Matches English; Eliminar is the locale's delete term. |  |
| `connectionsDelete` | vi | K | Short conventional label, matches English and 'Xóa' delete term. |  |
| `connectionsDeleteQ` | ko | K | Matches English and neighboring 지울까요 phrasing; {name} intact. |  |
| `connectionsDeleteQ` | ja | K | Matches English, {name} intact, local bracket quoting. |  |
| `connectionsDeleteQ` | cn | K | Matches English; {name} intact; curly quotes already local style. |  |
| `connectionsDeleteQ` | zh-Hant | K | Matches English, name placeholder kept, local quote style 「」. |  |
| `connectionsDeleteQ` | de | K | Matches English, {name} intact, straight quotes kept. |  |
| `connectionsDeleteQ` | es | K | Matches English, placeholder intact. |  |
| `connectionsDeleteQ` | vi | K | Matches English, {name} preserved. |  |
| `connectionsDeleted` | ko | A | Inconsistent term/register: neighbouring keys use 지우기/지울까요 and 어요 (connectionsRestored); 삭제됨 breaks it. Meaning and {name} unchanged. Speec... | 연결 삭제됨: {name} -> 연결을 지웠어요: {name} |
| `connectionsDeleted` | ja | K | Accurate toast, {name} intact. |  |
| `connectionsDeleted` | cn | K | Matches English toast; {name} intact. |  |
| `connectionsDeleted` | zh-Hant | K | Matches English toast; name kept. |  |
| `connectionsDeleted` | de | K | Matches English past-tense toast; {name} intact. |  |
| `connectionsDeleted` | es | K | Matches English, reports the completed deletion. |  |
| `connectionsDeleted` | vi | K | Matches English toast, {name} preserved. |  |
| `connectionsKeyNoUndo` | ko | A | Drops 'changes': Korean says keys cannot be reverted, English says key changes (replace/clear) cannot be undone. | 키는 되돌릴 수 없어요 -> 키 변경은 되돌릴 수 없어요 |
| `connectionsKeyNoUndo` | ja | K | Faithful to English; covers replace and clear generally. |  |
| `connectionsKeyNoUndo` | cn | K | Matches English; 密钥 consistent with connectionsClearKey and connectionsKeyLocal. |  |
| `connectionsKeyNoUndo` | zh-Hant | K | Matches English and works both as inline note and in the clear-key dialog. |  |
| `connectionsKeyNoUndo` | de | K | Matches English and fits inline help and dialog line. |  |
| `connectionsKeyNoUndo` | es | K | Matches English; works as inline help and as clear-key warning line. |  |
| `connectionsKeyNoUndo` | vi | K | Matches English meaning: key changes cannot be undone. |  |
| `connectionsModelRemove` | ko | K | Short button label matches English; 제거 is accurate for removing a model entry. |  |
| `connectionsModelRemove` | ja | K | Concise button label; 削除 matches locale's remove term (hotkeyDesc.remove), {name} intact. |  |
| `connectionsModelRemove` | cn | K | Matches English; 移除 matches model-removal action, {name} intact. |  |
| `connectionsModelRemove` | zh-Hant | K | Short, matches English; placeholder kept. |  |
| `connectionsModelRemove` | de | K | Matches English button label; entfernen fits an immediate removal of a model entry; {name} intact. |  |
| `connectionsModelRemove` | es | K | Matches English; Quitar fits removal of a list item. |  |
| `connectionsModelRemove` | vi | K | Short button label matching English; 'Xóa' consistent with hotkey remove in vi. |  |
| `dbWriteConsent` | ko | K | Matches English, keeps scope list and {} placeholder. |  |
| `dbWriteConsent` | ja | K | Matches English scope list; single {} preserved. |  |
| `dbWriteConsent` | cn | K | Matches English scope list; {} intact; 您 is common in this file's consent text. |  |
| `dbWriteConsent` | zh-Hant | K | Matches English permission scope; {} kept once; 您 register consistent. |  |
| `dbWriteConsent` | de | K | Matches English incl. scope examples; bare {} intact; Sie register. |  |
| `dbWriteConsent` | es | K | Matches English, scope examples kept, {} intact, tú register. |  |
| `dbWriteConsent` | vi | K | Matches English, scope examples and single {} preserved. |  |
| `deleteFolder` | ko | K | Matches English; menu choice only opens the keep/trash select. |  |
| `deleteFolder` | ja | K | Matches English; follow-up select clarifies keep or trash. |  |
| `deleteFolder` | cn | K | Matches English; conventional menu label, same as cn 删除文件夹 elsewhere. |  |
| `deleteFolder` | zh-Hant | K | Matches English menu label; follow-up select clarifies keep or trash. |  |
| `deleteFolder` | de | K | Matches English; conventional menu label, opens keep/trash choice. |  |
| `deleteFolder` | es | K | Shown in the folder menu together with Renombrar Carpeta, Cambiar Color de Carpeta, Cambiar Imagen de Carpeta and Desagrupar, all in Title ... |  |
| `deleteFolder` | vi | K | Matches English menu label; sentence case. |  |
| `deleteFolderKeep` | ko | K | Matches English; clear option text beside the trash option. |  |
| `deleteFolderKeep` | ja | K | Accurate and concise option label. |  |
| `deleteFolderKeep` | cn | K | Short option label matching English. |  |
| `deleteFolderKeep` | zh-Hant | K | Matches English; short option label. |  |
| `deleteFolderKeep` | de | K | Matches English; clear option label. |  |
| `deleteFolderKeep` | es | K | Matches English; clear option label. |  |
| `deleteFolderKeep` | vi | K | Matches English option label. |  |
| `deleteFolderTrash` | ko | K | Matches English; Korean has no singular/plural split so no branch needed. |  |
| `deleteFolderTrash` | ja | K | Correct count branches and counter 体; matches English. |  |
| `deleteFolderTrash` | cn | K | Matches English; Chinese needs no singular branch; 垃圾桶 consistent with emptyTrash. |  |
| `deleteFolderTrash` | zh-Hant | K | Chinese needs no singular branch; text matches English. |  |
| `deleteFolderTrash` | de | K | Proper singular/plural branch, matches English, count preserved. |  |
| `deleteFolderTrash` | es | K | Correct plural logic for 1 and n, matches English. |  |
| `deleteFolderTrash` | vi | K | vi has no singular/plural distinction; count preserved and meaning matches. |  |
| `deleteFolderTrashConfirm` | ko | K | Keeps trash retention note and restored-outside-folder consequence; no plural needed in Korean. |  |
| `deleteFolderTrashConfirm` | ja | K | Keeps restore-outside-folder note, 30-day retention and other-version caveat; expressions intact. |  |
| `deleteFolderTrashConfirm` | cn | K | Matches English incl. restore-outside-folder and 30-day retention; interpolations intact. |  |
| `deleteFolderTrashConfirm` | zh-Hant | K | Keeps restore-outside-folder and 30-day caveat; matches English. |  |
| `deleteFolderTrashConfirm` | de | K | Matches English incl. restore note and 30-day retention caveat; plural branch and ${name} intact; Sie-neutral. |  |
| `deleteFolderTrashConfirm` | es | K | Matches English incl. 30-day retention and restore note; plural branches correct. |  |
| `deleteFolderTrashConfirm` | vi | K | Matches English incl. restore note and 30-day retention caveat; count and name preserved. |  |
| `emotionWarn` | ko | A | Claims 'for chat analysis', but the same key is also shown under Image generation in Studio; English does not state a purpose. | 채팅 분석에는 보조 모델을 사용합니다. -> 보조 모델을 사용합니다. |
| `emotionWarn` | ja | K | Matches English and is valid for both emotion and image-generation uses. |  |
| `emotionWarn` | cn | K | Matches English; accurate under both Emotion and Image generation headings. |  |
| `emotionWarn` | zh-Hant | K | Matches English; accurate under both Emotion image and Image generation headings. |  |
| `emotionWarn` | de | K | Matches English; short inline note, Hilfsmodell is the file's term. Same text serves both features. |  |
| `emotionWarn` | es | K | Matches English; terse note, no unguaranteed claim. |  |
| `emotionWarn` | vi | K | Matches English; 'mô hình phụ trợ' is correct model term and fits both emotion and image generation uses. |  |
| `emptyTrashConfirmAll` | ko | K | Permanent deletion and 모두 count preserved; Korean needs no plural branch. |  |
| `emptyTrashConfirmAll` | ja | K | Permanent deletion and count branches preserved. |  |
| `emptyTrashConfirmAll` | cn | K | Matches English, keeps permanence and count; 垃圾桶 consistent. |  |
| `emptyTrashConfirmAll` | zh-Hant | K | Matches English; permanence and counts preserved. |  |
| `emptyTrashConfirmAll` | de | K | Matches English, permanence kept, count 1/many branches correct. |  |
| `emptyTrashConfirmAll` | es | K | Matches English, permanence stated, plural correct. |  |
| `emptyTrashConfirmAll` | vi | K | Matches English incl. permanent deletion; count handled. |  |
| `emptyTrashConfirmMatching` | ko | K | Permanent deletion of matching characters preserved. |  |
| `emptyTrashConfirmMatching` | ja | K | Permanent deletion and matching scope preserved. |  |
| `emptyTrashConfirmMatching` | cn | K | Matches English, keeps permanence and matching scope; no plural needed in Chinese. |  |
| `emptyTrashConfirmMatching` | zh-Hant | K | Matches English; permanence and count preserved. |  |
| `emptyTrashConfirmMatching` | de | K | Matches English, permanence kept, count 1/many branches correct. |  |
| `emptyTrashConfirmMatching` | es | K | Matches English, permanence stated, plural correct. |  |
| `emptyTrashConfirmMatching` | vi | K | Matches English incl. permanence and count. |  |
| `fetchLogConsent` | ko | K | Matches English incl. sensitive-information warning and {} placeholder. |  |
| `fetchLogConsent` | ja | K | Matches English consent and sensitive-info warning; {} intact. |  |
| `fetchLogConsent` | cn | K | Matches English incl. sensitive-information warning; {} intact. |  |
| `fetchLogConsent` | zh-Hant | K | Matches English; 記錄 consistent with file; {} kept. |  |
| `fetchLogConsent` | de | K | Matches English incl. sensitive-info warning; bare {} intact; Sie; Protokolle is the file's term for logs. |  |
| `fetchLogConsent` | es | A | Wrong/inconsistent term: 'complemento' for plugin, while every sibling consent and plugin string in es uses 'plugin'. | El complemento {} está solicitando obtener registros, lo cual podría exponer información confidencial. ¿Desea... -> El plugin {} está solicitando obtener registros, lo cual podría exponer información confidencial. ¿Deseas per... |
| `fetchLogConsent` | vi | K | Matches English incl. sensitive-information warning and {}. |  |
| `folderRemoveConfirm` | ko | K | Matches English; subtree removal consequence kept. |  |
| `folderRemoveConfirm` | ja | K | Matches English including all-contents deletion; term ロアブック consistent. |  |
| `folderRemoveConfirm` | cn | K | Matches English; 世界书 is cn lorebook term; keeps deletion of all contents. |  |
| `folderRemoveConfirm` | zh-Hant | K | Matches English; states folder and all contents are deleted. |  |
| `folderRemoveConfirm` | de | A | Inconsistent term: adjacent loreBook label and file convention use hyphenated Lore-Buch; Lorebücher is the only such form here. Sie registe... | Dieser Ordner enthält Lorebücher. Möchten Sie ihn und alle seine Inhalte wirklich löschen? -> Dieser Ordner enthält Lore-Bücher. Möchten Sie ihn und alle seine Inhalte wirklich löschen? |
| `folderRemoveConfirm` | es | K | Matches English, consequence kept; lore term acceptable. |  |
| `folderRemoveConfirm` | vi | K | Matches English; 'sách truyền thuyết' equals the loreBook label right beside this key and the other lorebook strings here. Taste-level term... |  |
| `help.removePunctuationHypa` | ko | A | English changed to 'common punctuation characters'; also aligns 구두점 with label term 문장부호. | 활성화되면 HypaMemory를 실행하기 전에 구두점을 제거합니다. -> 활성화되면 HypaMemory를 실행하기 전에 일반적인 문장부호를 제거합니다. |
| `help.removePunctuationHypa` | ja | A | English changed to 'common punctuation characters'; ja must narrow from all 句読点. | 有効にすると、HypaMemoryの実行前に句読点を削除します。 -> 有効にすると、HypaMemoryの実行前に一般的な句読点文字を削除します。 |
| `help.removePunctuationHypa` | cn | A | English changed to 'common punctuation characters'; cn must say 常见. | 激活后，将在执行 HypaMemory 前移除标点符号。 -> 激活后，将在执行 HypaMemory 前移除常见标点符号。 |
| `help.removePunctuationHypa` | zh-Hant | A | English changed to 'common punctuation characters'; locale must narrow the claim. | 啟用後，在執行 HypaMemory 前移除標點符號 -> 啟用後，在執行 HypaMemory 前移除常見的標點符號 |
| `help.removePunctuationHypa` | de | A | New English limits removal to common punctuation characters; de must say gängige Satzzeichen. | Wenn aktiviert, werden Satzzeichen entfernt, bevor HypaMemory ausgeführt wird. -> Wenn aktiviert, werden gängige Satzzeichen entfernt, bevor HypaMemory ausgeführt wird. |
| `help.removePunctuationHypa` | es | A | New English says common punctuation characters, not all punctuation; locale must match. | Si está habilitado, eliminará la puntuación antes de ejecutar HypaMemory. -> Si está habilitado, se eliminan los signos de puntuación comunes antes de ejecutar HypaMemory. |
| `help.removePunctuationHypa` | vi | A | English changed to 'common punctuation characters'; vi must narrow the claim to match. | Nếu được bật, nó sẽ xóa dấu câu trước khi thực thi HypaMemory. -> Nếu được bật, nó sẽ xóa các dấu câu thông dụng trước khi thực thi HypaMemory. |
| `hotkeyDesc.remove` | ko | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | ja | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | cn | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | de | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | es | D | no call site (MC-5632), reported not edited |  |
| `hotkeyDesc.remove` | vi | D | no call site (MC-5632), reported not edited |  |
| `hypaV3DeleteAfter` | ko | K | Accurate aria-label matching English; follows with two confirmations. |  |
| `hypaV3DeleteAfter` | ja | K | Icon aria-label matches English; 'より後' correctly excludes the current summary. |  |
| `hypaV3DeleteAfter` | cn | A | Term inconsistency: HypaV3 modal in cn uses 总结 for summaries (noSummariesLabel, deleteAfterConfirmMessage); this label uses 摘要. | 删除此条之后的所有摘要 -> 删除此条之后的所有总结 |
| `hypaV3DeleteAfter` | zh-Hant | K | Matches English aria label; 摘要 consistent in zh-Hant. |  |
| `hypaV3DeleteAfter` | de | K | Matches English aria label; concise. |  |
| `hypaV3DeleteAfter` | es | K | Matches English; suitable as aria-label. |  |
| `hypaV3DeleteAfter` | vi | K | Accurate aria label using 'bản tóm tắt', matching the vi HypaV3 label term. |  |
| `hypaV3Modal.bulkApplyConfirm` | ko | K | Keeps count, removed count and irreversibility. |  |
| `hypaV3Modal.bulkApplyConfirm` | ja | K | Merge count, removed count and irreversibility preserved. |  |
| `hypaV3Modal.bulkApplyConfirm` | cn | K | Matches English, keeps counts and irreversibility; interpolations intact. |  |
| `hypaV3Modal.bulkApplyConfirm` | zh-Hant | A | Inconsistent counter: other HypaV3 keys (export, keepNewest, undone) count 摘要 with 份, this one uses 則. | (count, removed) => '將所選的 ${count} 則摘要合併為一則？其餘 ${removed} 則摘要將被移除。此操作無法復原。' -> (count: number, removed: number) => '將所選的 ${count} 份摘要合併為一份？其餘 ${removed} 份摘要將被移除。此操作無法復原。' |
| `hypaV3Modal.bulkApplyConfirm` | de | K | Matches English, correct singular/plural for removed, irreversibility kept. |  |
| `hypaV3Modal.bulkApplyConfirm` | es | K | Matches English, handles removed===1 and count, permanence stated. |  |
| `hypaV3Modal.bulkApplyConfirm` | vi | K | Matches English incl. removed count and irreversibility. |  |
| `hypaV3Modal.categoryDeleteConfirm` | ko | K | Keeps consequence (summaries unclassified), irreversibility and {name}. |  |
| `hypaV3Modal.categoryDeleteConfirm` | ja | K | Keeps unclassified consequence and irreversibility; {name} intact. |  |
| `hypaV3Modal.categoryDeleteConfirm` | cn | K | Matches English: summaries become unclassified, irreversible; {name} intact. |  |
| `hypaV3Modal.categoryDeleteConfirm` | zh-Hant | K | Matches English incl. unclassified consequence; {name} kept. |  |
| `hypaV3Modal.categoryDeleteConfirm` | de | K | Matches English: summaries become unkategorisiert, irreversibility kept; {name} intact. |  |
| `hypaV3Modal.categoryDeleteConfirm` | es | K | Matches English incl. summaries becoming unclassified and permanence. |  |
| `hypaV3Modal.categoryDeleteConfirm` | vi | K | Matches English; summaries become unclassified, irreversibility kept. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | ko | K | Matches English. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | ja | A | '以降' in Japanese includes the reference item, so it can imply the current summary is deleted; English and button say after this one. | この要約以降のすべての要約を削除しますか？ -> この要約より後のすべての要約を削除しますか？ |
| `hypaV3Modal.deleteAfterConfirmMessage` | cn | K | Matches English; 总结 is the modal's dominant term. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | zh-Hant | K | Matches English. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | de | K | Matches English first-step question. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | es | K | Matches English. |  |
| `hypaV3Modal.deleteAfterConfirmMessage` | vi | A | Inconsistent term: 'tóm tắt' dropped 'bản' while sibling keys and the scissors label use 'bản tóm tắt'. | Xóa tất cả các tóm tắt sau tóm tắt này? -> Xóa tất cả bản tóm tắt sau bản này? |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | ko | K | Matches English; irreversibility kept. |  |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | ja | K | Matches English: irreversibility plus final confirmation. |  |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | cn | K | Matches English second confirm, keeps irreversibility. |  |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | zh-Hant | K | Keeps no-undo warning; follow-up question is a reasonable second confirmation. |  |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | de | K | Matches English consequence plus second-step confirmation; Sie register. |  |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | es | A | Register: formal 'Está realmente seguro' in a tú flow; also adds emphasis not in English ('Continue?'). | Esta acción no se puede deshacer. ¿Está realmente seguro? -> Esta acción no se puede deshacer. ¿Continuar? |
| `hypaV3Modal.deleteAfterConfirmSecondMessage` | vi | K | Matches English second-step confirmation and irreversibility. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | ko | K | Matches English. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | ja | K | Accurate, minimal confirm. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | cn | A | Term inconsistency: 摘要 here but 总结 in neighbouring HypaV3 modal keys (deleteAfterConfirmMessage, categoryDeleteConfirm, tagRemoveConfirm). | 删除此摘要？ -> 删除此总结？ |
| `hypaV3Modal.deleteThisConfirmMessage` | zh-Hant | K | Matches English. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | de | K | Matches English; effective. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | es | K | Matches English. |  |
| `hypaV3Modal.deleteThisConfirmMessage` | vi | K | Matches English. |  |
| `hypaV3Modal.exportToLorebookConfirm` | ko | K | Keeps existing-entries-unchanged note and keyword/repeat consequence; 요약본 matches HypaV3 settings term. |  |
| `hypaV3Modal.exportToLorebookConfirm` | ja | K | Keeps new-entries-only, unchanged existing entries and keyword-repeat note; count interpolation intact. |  |
| `hypaV3Modal.exportToLorebookConfirm` | cn | K | Matches English incl. existing-entries-unchanged and keyword-repeat note; interpolation intact. |  |
| `hypaV3Modal.exportToLorebookConfirm` | zh-Hant | K | Matches English incl. unchanged existing entries and keyword note. |  |
| `hypaV3Modal.exportToLorebookConfirm` | de | K | Matches English incl. no-change and keyword-repeat note; singular/plural branches correct. |  |
| `hypaV3Modal.exportToLorebookConfirm` | es | K | Matches English, plural branches correct, keyword/duplication note kept. |  |
| `hypaV3Modal.exportToLorebookConfirm` | vi | K | Matches English incl. unchanged existing entries and keyword-repeat note. |  |
| `hypaV3Modal.importFromLorebookConfirm` | ko | K | Matches English incl. placement before existing summaries. |  |
| `hypaV3Modal.importFromLorebookConfirm` | ja | K | Matches English, including placement before existing summaries. |  |
| `hypaV3Modal.importFromLorebookConfirm` | cn | K | Matches English incl. placement before existing and unchanged existing. |  |
| `hypaV3Modal.importFromLorebookConfirm` | zh-Hant | K | Matches English incl. placement before existing and unchanged note. |  |
| `hypaV3Modal.importFromLorebookConfirm` | de | K | Matches English incl. placement before existing and unchanged existing ones; plural correct. |  |
| `hypaV3Modal.importFromLorebookConfirm` | es | K | Matches English, plural branches correct, placement before existing kept. |  |
| `hypaV3Modal.importFromLorebookConfirm` | vi | K | Matches English incl. placement before existing and unchanged existing. |  |
| `hypaV3Modal.keepNewestConfirm` | ko | K | Keeps removed/kept/starred counts and the undo note; interpolations intact. |  |
| `hypaV3Modal.keepNewestConfirm` | ja | K | Removed, kept and starred counts and undo note preserved; Japanese has no plural issue. |  |
| `hypaV3Modal.keepNewestConfirm` | cn | K | Matches English: removed, kept, starred and undo hint all preserved; Chinese has no plural issue. |  |
| `hypaV3Modal.keepNewestConfirm` | zh-Hant | K | Matches English; kept, starred and undo hint preserved; Chinese needs no plural. |  |
| `hypaV3Modal.keepNewestConfirm` | de | A | Broken plural: '${kept} bleiben' reads '1 bleiben' when kept is 1; branch to 'bleibt'. Du kept because keepNewestInvalid uses du. | (removed, kept, starred) => '${removed === 1 ? '1 ältere Zusammenfassung' : '${removed} ältere Zusammenfassun... -> (removed: number, kept: number, starred: number) => '${removed === 1 ? '1 ältere Zusammenfassung' : '${remove... |
| `hypaV3Modal.keepNewestConfirm` | es | K | Matches English incl. kept, starred and undo note; 'Se quedan 1' is acceptable. |  |
| `hypaV3Modal.keepNewestConfirm` | vi | K | Matches English counts, starred note and undo hint; vi avoids the English 'stay' grammar issue. |  |
| `hypaV3Modal.keepNewestUndone` | ko | K | Past-tense result report matches the undo outcome; English imperative is the weaker text. |  |
| `hypaV3Modal.keepNewestUndone` | ja | K | Reports a past result correctly; the English imperative phrasing is not carried over. |  |
| `hypaV3Modal.keepNewestUndone` | cn | K | cn reports result in past tense (已恢复), which is correct; matches sibling keepNewestDone. |  |
| `hypaV3Modal.keepNewestUndone` | zh-Hant | K | Past-tense result report; reads correctly. |  |
| `hypaV3Modal.keepNewestUndone` | de | A | 'zurückgelegt' is an odd literal of 'Put back'; for an undo result 'wiederhergestellt' is the clear term; keeps count branch. | (count) => count === 1 ? "1 Zusammenfassung zurückgelegt." : '${count} Zusammenfassungen zurückgelegt.' -> (count: number) => count === 1 ? "1 Zusammenfassung wiederhergestellt." : '${count} Zusammenfassungen wiederh... |
| `hypaV3Modal.keepNewestUndone` | es | K | Past-tense report with correct plural; clearer than the English imperative. |  |
| `hypaV3Modal.keepNewestUndone` | vi | K | Past-tense result 'Đã khôi phục' fits an undo toast; count preserved. |  |
| `hypaV3Modal.resetConfirmMessage` | ko | K | Matches English; irreversibility kept. |  |
| `hypaV3Modal.resetConfirmMessage` | ja | K | Matches English irreversibility and reset question. |  |
| `hypaV3Modal.resetConfirmMessage` | cn | K | Matches English, keeps irreversibility. |  |
| `hypaV3Modal.resetConfirmMessage` | zh-Hant | K | Matches English; no-undo warning kept. |  |
| `hypaV3Modal.resetConfirmMessage` | de | K | Matches English; irreversibility kept; Sie register. |  |
| `hypaV3Modal.resetConfirmMessage` | es | K | Matches English, tú register consistent. |  |
| `hypaV3Modal.resetConfirmMessage` | vi | K | Matches English incl. irreversibility. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | ko | K | Irreversibility kept; doubled 정말로 only stresses the second confirm, not a new claim. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | ja | K | Conveys irreversibility and re-asks; doubled emphasis is mild, not a rule violation. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | cn | K | Matches English second confirm, keeps irreversibility. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | zh-Hant | K | Matches English; irreversibility kept in second step. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | de | K | Matches English second-step confirm; irreversibility kept. |  |
| `hypaV3Modal.resetConfirmSecondMessage` | es | A | Register: formal 'Está realmente seguro' in a tú flow; meaning and permanence kept. | Esta acción es irreversible. ¿Está realmente seguro de querer restablecer los datos de HypaV3? -> Esta acción es irreversible. ¿De verdad quieres restablecer los datos de HypaV3? |
| `hypaV3Modal.resetConfirmSecondMessage` | vi | K | Matches English second-step confirm and irreversibility. |  |
| `hypaV3Modal.tagRemoveConfirm` | ko | K | Matches English; {name} intact. |  |
| `hypaV3Modal.tagRemoveConfirm` | ja | K | Matches English; {name} intact; scope is this summary. |  |
| `hypaV3Modal.tagRemoveConfirm` | cn | K | Matches English; {name} intact; 总结 consistent with modal. |  |
| `hypaV3Modal.tagRemoveConfirm` | zh-Hant | K | Matches English; {name} kept. |  |
| `hypaV3Modal.tagRemoveConfirm` | de | K | Matches English; {name} intact; Tag is the term used for tags. |  |
| `hypaV3Modal.tagRemoveConfirm` | es | K | Matches English, placeholder intact. |  |
| `hypaV3Modal.tagRemoveConfirm` | vi | K | Matches English; {name} preserved, 'thẻ' is the tag term. |  |
| `importLinkConfirm` | ko | K | Matches English, keeps host and trust warning, 합니다체 consistent, 임포트 preserved. |  |
| `importLinkConfirm` | ja | K | Matches English, keeps host placeholder and trust warning; register consistent. |  |
| `importLinkConfirm` | cn | K | Matches English, host placeholder intact. Neighbouring fork cn strings also use 你; register is mixed, so a switch to 您 is taste only. |  |
| `importLinkConfirm` | zh-Hant | K | Matches English, keeps {host}, consistent 您 register and 匯入 term. |  |
| `importLinkConfirm` | de | K | Matches English, keeps host and trust warning, formal Sie. |  |
| `importLinkConfirm` | es | K | Matches English, tú register, host placeholder intact, no unguaranteed claim. |  |
| `importLinkConfirm` | vi | K | Matches English; host placeholder kept, register consistent, no unguaranteed claim. |  |
| `importModuleLinkConfirm` | ko | K | Matches English; term 임포트 preserved. |  |
| `importModuleLinkConfirm` | ja | K | Matches English; terms インポート/モジュール consistent. |  |
| `importModuleLinkConfirm` | cn | K | Matches English; 模块 consistent. |  |
| `importModuleLinkConfirm` | zh-Hant | K | Matches English; 模組 and 匯入 consistent. |  |
| `importModuleLinkConfirm` | de | K | Matches English; Modul is the established term. |  |
| `importModuleLinkConfirm` | es | K | Matches English and the call site; effective. |  |
| `importModuleLinkConfirm` | vi | K | Matches English; term mô-đun and nhập consistent. |  |
| `importPresetLinkConfirm` | ko | K | Matches English; 프리셋 consistent. |  |
| `importPresetLinkConfirm` | ja | K | Matches English; no claim beyond the call site. |  |
| `importPresetLinkConfirm` | cn | K | Matches English; no claim beyond the link containing a preset. |  |
| `importPresetLinkConfirm` | zh-Hant | K | Matches English; 預設集 is the file's established preset term. |  |
| `importPresetLinkConfirm` | de | K | Matches English; Voreinstellung is the locale's preset term. |  |
| `importPresetLinkConfirm` | es | K | Matches English; 'preset' is used elsewhere in es. |  |
| `importPresetLinkConfirm` | vi | K | Matches English; 'cài đặt trước' is the vi term for preset elsewhere in the file. |  |
| `importTaskUndo` | ko | K | Sibling importTask* and importUndoRefused keys use 가져오기; consistent within the import-task card, matches English. |  |
| `importTaskUndo` | ja | K | Short conventional button label matching English. |  |
| `importTaskUndo` | cn | K | Short button label, matches English and cn 撤销 usage. |  |
| `importTaskUndo` | zh-Hant | K | Short button label, matches English; 復原 is used for undo elsewhere in the file. |  |
| `importTaskUndo` | de | K | Short button label matching English. |  |
| `importTaskUndo` | es | K | Short conventional button label matching English. |  |
| `importTaskUndo` | vi | K | Short button label matches English; Hoàn tác is used for undo elsewhere. |  |
| `importTranslationCacheConfirm` | ko | K | Faithful to English including overwrite consequence; no unguaranteed claim. |  |
| `importTranslationCacheConfirm` | ja | K | Matches English meaning and consequence (overwrite); effective. |  |
| `importTranslationCacheConfirm` | cn | K | Matches English merge and overwrite meaning. |  |
| `importTranslationCacheConfirm` | zh-Hant | K | Matches English meaning, including overwrite consequence; no unguaranteed claim. |  |
| `importTranslationCacheConfirm` | de | K | Matches English meaning and consequence; no unguaranteed claim. |  |
| `importTranslationCacheConfirm` | es | K | Matches English meaning and consequence; effective. |  |
| `importTranslationCacheConfirm` | vi | K | Matches English meaning including overwrite consequence. |  |
| `inlayPermissionConsent` | ko | K | Matches English, {} preserved with 이(가), consent force intact. |  |
| `inlayPermissionConsent` | ja | K | Matches English, {} placeholder kept, consent force retained. |  |
| `inlayPermissionConsent` | cn | K | Matches English, {} kept; 内嵌 consistent with other inlay strings in cn. |  |
| `inlayPermissionConsent` | zh-Hant | A | Inconsistent term: file uses 內嵌資源 for inlays (backupNounInlays, inlayExplorer); this string says 內嵌內容. | 外掛 {} 正在請求存取內嵌內容的權限，此操作可能允許它讀取、寫入或編輯內嵌內容。是否允許？ -> 外掛 {} 正在請求存取內嵌資源的權限，此操作可能允許它讀取、寫入或編輯內嵌資源。是否允許？ |
| `inlayPermissionConsent` | de | K | Matches English, placeholder {} kept, Sie register. |  |
| `inlayPermissionConsent` | es | K | Matches English, {} preserved, consent force intact. |  |
| `inlayPermissionConsent` | vi | K | Matches English, {} preserved, consent force intact. |  |
| `instantRemove` | ko | A | English changed to ask whether to remove following messages; also 채팅 replaced by 메시지 like sibling keys. | 삭제 시 그 이후 채팅 삭제 -> 메시지를 삭제할 때 이후 메시지도 삭제할지 묻기 |
| `instantRemove` | ja | A | English changed: setting only asks whether to remove following messages, not always removes. | メッセージ削除時に以降のメッセージも削除 -> メッセージ削除時に以降のメッセージも削除するか確認 |
| `instantRemove` | cn | A | English changed: setting only asks, never auto-removes following messages. | 删除消息时连带删除后续消息 -> 删除消息时询问是否连带删除后续消息 |
| `instantRemove` | zh-Hant | A | English changed to 'Ask whether to remove following messages'; current text implies automatic removal. | 移除訊息時一併移除後續訊息 -> 移除訊息時詢問是否一併移除後續訊息 |
| `instantRemove` | de | A | New English says the app asks before removing following messages; current de claims they are always removed. | Löschung einer Nachricht sollte alle Folgenachrichten entfernen -> Beim Entfernen einer Nachricht fragen, ob die folgenden Nachrichten ebenfalls entfernt werden sollen |
| `instantRemove` | es | A | New English says ask first; old text implied automatic removal and had odd Title Case. | Eliminar Subsecuente cuando se Elimina Mensaje -> Preguntar si se eliminan los mensajes siguientes al eliminar un mensaje |
| `instantRemove` | vi | A | English changed: toggle asks whether to remove following messages; current vi implies automatic removal and is vague. | Xóa tiếp theo khi xóa tin nhắn -> Hỏi có xóa các tin nhắn sau nó khi xóa một tin nhắn hay không |
| `iris.assistantCloseDiscardConfirm` | ko | K | Matches English and keeps the loss consequence; 해요체 consistent with the Iris keys. |  |
| `iris.assistantCloseDiscardConfirm` | ja | K | Matches English, consequence of loss kept. |  |
| `iris.assistantCloseDiscardConfirm` | cn | K | Matches English; 助手 and 放弃 consistent with the Iris strings. |  |
| `iris.assistantCloseDiscardConfirm` | zh-Hant | K | Matches English, keeps loss consequence, 您-neutral register fine. |  |
| `iris.assistantCloseDiscardConfirm` | de | A | Register: du in a dialog whose twin iris.closeDiscardConfirm uses Sie; file is dominantly Sie. | Den Assistenten schließen? Vorschläge, die du weder angewendet noch verworfen hast, gehen verloren. -> Den Assistenten schließen? Vorschläge, die Sie weder angewendet noch verworfen haben, gehen verloren. |
| `iris.assistantCloseDiscardConfirm` | es | K | Matches English, consistent tú register, loss stated. |  |
| `iris.assistantCloseDiscardConfirm` | vi | K | Matches English; consequence kept, register consistent. |  |
| `iris.assistantResetConfirm` | ko | K | Matches English incl. {name} and kept-other-conversations distinction. |  |
| `iris.assistantResetConfirm` | ja | K | Matches English, {name} kept, other conversations kept stated. |  |
| `iris.assistantResetConfirm` | cn | K | Matches English, {name} intact, other buckets kept stated. |  |
| `iris.assistantResetConfirm` | zh-Hant | K | Matches English, keeps {name} and the kept-other-conversations note. |  |
| `iris.assistantResetConfirm` | de | A | Register: 'Deine' in a confirm whose twin iris.resetConfirm uses Ihre; file is dominantly Sie. | Deine Assistenten-Unterhaltung über {name} löschen und eine neue beginnen? Unterhaltungen über andere Charakt... -> Ihre Assistenten-Unterhaltung über {name} löschen und eine neue beginnen? Unterhaltungen über andere Charakte... |
| `iris.assistantResetConfirm` | es | K | Matches English including kept-conversations distinction. |  |
| `iris.assistantResetConfirm` | vi | K | Matches English including what is kept; {name} preserved. |  |
| `iris.assistantResetConfirmGeneral` | ko | K | Matches English; scope of deletion and kept conversations preserved. |  |
| `iris.assistantResetConfirmGeneral` | ja | K | Matches English and the call site. |  |
| `iris.assistantResetConfirmGeneral` | cn | K | Matches English, consequence and kept conversations preserved. |  |
| `iris.assistantResetConfirmGeneral` | zh-Hant | K | Matches English; consequence and kept conversations preserved. |  |
| `iris.assistantResetConfirmGeneral` | de | K | Matches English; no pronoun, register-neutral. |  |
| `iris.assistantResetConfirmGeneral` | es | K | Matches English and distinction. |  |
| `iris.assistantResetConfirmGeneral` | vi | K | Matches English including kept conversations. |  |
| `iris.closeDiscardConfirm` | ko | K | Matches English; loss consequence kept. |  |
| `iris.closeDiscardConfirm` | ja | K | Matches English; consistent with assistant twin. |  |
| `iris.closeDiscardConfirm` | cn | K | Matches English; loss stated. |  |
| `iris.closeDiscardConfirm` | zh-Hant | K | Matches English, loss consequence preserved. |  |
| `iris.closeDiscardConfirm` | de | K | Matches English, keeps loss consequence, Sie register. |  |
| `iris.closeDiscardConfirm` | es | K | Matches English; loss stated. |  |
| `iris.closeDiscardConfirm` | vi | K | Matches English and its assistant twin. |  |
| `iris.codeConfirm` | ko | K | Matches English acknowledgement checkbox; the run-in-chats statement preserved. |  |
| `iris.codeConfirm` | ja | K | Matches English checkbox label. |  |
| `iris.codeConfirm` | cn | K | Matches English checkbox label. |  |
| `iris.codeConfirm` | zh-Hant | K | Matches English checkbox label; 程式碼 and 執行 consistent. |  |
| `iris.codeConfirm` | de | K | Matches English checkbox label. |  |
| `iris.codeConfirm` | es | K | Matches English checkbox label; tone consistent. |  |
| `iris.codeConfirm` | vi | K | Matches English; 'mã' used for code consistently. |  |
| `iris.codeConfirmLocked` | ko | K | Matches English hint; clear remedy. |  |
| `iris.codeConfirmLocked` | ja | K | Matches English hint and gives the remedy. |  |
| `iris.codeConfirmLocked` | cn | K | Matches English hint; 请 before imperative is standard register. |  |
| `iris.codeConfirmLocked` | zh-Hant | K | Matches English; 請 before imperative is standard register. |  |
| `iris.codeConfirmLocked` | de | K | Matches English; Sie imperative consistent with file. |  |
| `iris.codeConfirmLocked` | es | K | Matches English hint, tú imperative. |  |
| `iris.codeConfirmLocked` | vi | K | Matches English hint; the 'Hãy' imperative is standard. |  |
| `iris.codeRemoved` | ko | K | Matches English; ko 삭제됨 mirrors the English wording and is a screen-reader prefix only. |  |
| `iris.codeRemoved` | ja | K | ja 削除： is tense-neutral, so it does not claim completion; matches English. |  |
| `iris.codeRemoved` | cn | K | Matches English; 已删除 is the conventional diff-line prefix and pairs with 已添加. Proposed-vs-applied ambiguity is English-side. |  |
| `iris.codeRemoved` | zh-Hant | K | Matches English; 已刪除 is conventional diff-line wording. Proposed-vs-applied nuance is an English issue, minor. |  |
| `iris.codeRemoved` | de | K | Matches English; standard diff prefix for a removed line, mild English tense issue only. |  |
| `iris.codeRemoved` | es | K | Matches English; 'Eliminado:' as screen-reader prefix mirrors English. |  |
| `iris.codeRemoved` | vi | K | Matches English 'Removed:' and mirrors codeAdded 'Đã thêm:'; proposed-vs-applied ambiguity is an English issue, not a vi defect. |  |
| `iris.deleteAllConfirm` | ko | K | Matches English; irreversibility and unreadable-conversation scope kept. |  |
| `iris.deleteAllConfirm` | ja | K | Matches English, irreversibility and scope retained. |  |
| `iris.deleteAllConfirm` | cn | K | Matches English; scope and irreversibility preserved. |  |
| `iris.deleteAllConfirm` | zh-Hant | K | Matches English; irreversibility and scope (all characters, unreadable ones) preserved. |  |
| `iris.deleteAllConfirm` | de | K | Matches English, keeps scope and irreversibility. |  |
| `iris.deleteAllConfirm` | es | K | Matches English, keeps irreversibility. |  |
| `iris.deleteAllConfirm` | vi | K | Matches English; irreversibility and unreadable-conversation scope preserved. |  |
| `iris.listDeleteFolderNote` | ko | K | Matches English; undo location 스튜디오 > 기록 uses the locale's 스튜디오 term. |  |
| `iris.listDeleteFolderNote` | ja | K | Matches English; Studio and 履歴 match ja.ts usage. |  |
| `iris.listDeleteFolderNote` | cn | K | Matches English; 工作室 and 历史记录 consistent with cn Studio strings. |  |
| `iris.listDeleteFolderNote` | zh-Hant | K | Matches English; 工作室 and 歷程記錄 match file terms. |  |
| `iris.listDeleteFolderNote` | de | K | Matches English; term Verlauf consistent with other studio keys. |  |
| `iris.listDeleteFolderNote` | es | K | Matches English; 'Deshazlo' consistent with es tú register. |  |
| `iris.listDeleteFolderNote` | vi | K | Matches English; 'Studio > Lịch sử' matches studioHistory label. |  |
| `iris.listDeleteNote` | ko | K | Matches English; consistent with the folder variant. |  |
| `iris.listDeleteNote` | ja | K | Matches English; Studio > 履歴 consistent with other Studio strings. |  |
| `iris.listDeleteNote` | cn | K | Matches English; terms consistent with cn Studio strings. |  |
| `iris.listDeleteNote` | zh-Hant | K | Matches English; terms consistent with file. |  |
| `iris.listDeleteNote` | de | K | Matches English; term Verlauf consistent with other studio keys. |  |
| `iris.listDeleteNote` | es | K | Matches English and sibling note. |  |
| `iris.listDeleteNote` | vi | K | Matches English; Studio > Lịch sử consistent. |  |
| `iris.listOpDelete` | ko | K | Short operation word; matches English and the locale's delete term. |  |
| `iris.listOpDelete` | ja | K | Conventional short label. |  |
| `iris.listOpDelete` | cn | K | Short label, standard term. |  |
| `iris.listOpDelete` | zh-Hant | K | Short operation word, matches English. |  |
| `iris.listOpDelete` | de | K | Conventional short operation label. |  |
| `iris.listOpDelete` | es | K | Conventional operation label. |  |
| `iris.listOpDelete` | vi | K | Conventional label, matches English. |  |
| `iris.listOpDeleteFolder` | ko | K | Short operation word; matches English. |  |
| `iris.listOpDeleteFolder` | ja | K | Conventional short label. |  |
| `iris.listOpDeleteFolder` | cn | K | Short label, standard term. |  |
| `iris.listOpDeleteFolder` | zh-Hant | K | Short operation word, matches English. |  |
| `iris.listOpDeleteFolder` | de | K | Conventional short operation label. |  |
| `iris.listOpDeleteFolder` | es | K | Conventional operation label. |  |
| `iris.listOpDeleteFolder` | vi | K | Conventional label, matches English. |  |
| `iris.noteDiscarded` | ko | K | Matches English, {name} and {fields} preserved. |  |
| `iris.noteDiscarded` | ja | K | Matches English, placeholders kept. |  |
| `iris.noteDiscarded` | cn | K | Matches English, {name} and {fields} intact. |  |
| `iris.noteDiscarded` | zh-Hant | K | Matches English, placeholders {name} and {fields} intact. |  |
| `iris.noteDiscarded` | de | K | Matches English, placeholders intact. |  |
| `iris.noteDiscarded` | es | K | Matches English, placeholders intact. |  |
| `iris.noteDiscarded` | vi | K | Matches English; {name} and {fields} preserved. |  |
| `iris.proposalDiscard` | ko | K | Button label matches English; 버리기 consistent with the Iris notes. |  |
| `iris.proposalDiscard` | ja | K | Short button label matching English. |  |
| `iris.proposalDiscard` | cn | K | Short button label, consistent with 放弃 in related strings. |  |
| `iris.proposalDiscard` | zh-Hant | K | Short button label matching English; 捨棄 consistent with message edit discard. |  |
| `iris.proposalDiscard` | de | K | Standard button label. |  |
| `iris.proposalDiscard` | es | K | Conventional button label matching English. |  |
| `iris.proposalDiscard` | vi | K | Short button; 'Bỏ qua' fits the dismiss meaning used in the Iris close confirms. |  |
| `iris.resetConfirm` | ko | K | Matches English incl. {name} and kept conversations. |  |
| `iris.resetConfirm` | ja | K | Matches English, placeholder and kept-conversations statement preserved. |  |
| `iris.resetConfirm` | cn | K | Matches English, {name} intact, other characters kept stated. |  |
| `iris.resetConfirm` | zh-Hant | K | Matches English, {name} intact, kept-conversations note preserved. |  |
| `iris.resetConfirm` | de | K | Matches English, Sie register, keeps other-conversation note. |  |
| `iris.resetConfirm` | es | K | Matches English including kept conversations. |  |
| `iris.resetConfirm` | vi | K | Matches English including kept conversations. |  |
| `iris.resetConfirmGeneral` | ko | K | Matches English; scope preserved. |  |
| `iris.resetConfirmGeneral` | ja | K | Matches English and call site. |  |
| `iris.resetConfirmGeneral` | cn | K | Matches English, consequence preserved. |  |
| `iris.resetConfirmGeneral` | zh-Hant | K | Matches English; consequence and kept conversations preserved. |  |
| `iris.resetConfirmGeneral` | de | K | Matches English, Sie register. |  |
| `iris.resetConfirmGeneral` | es | K | Matches English. |  |
| `iris.resetConfirmGeneral` | vi | K | Matches English. |  |
| `iris.scriptDelete` | ko | K | Matches English; {position} and {name} preserved. |  |
| `iris.scriptDelete` | ja | K | Matches English; トリガー is the term used elsewhere in ja.ts. |  |
| `iris.scriptDelete` | cn | K | Matches English, {position} and {name} intact; 触发器 consistent. |  |
| `iris.scriptDelete` | zh-Hant | K | Matches English, placeholders intact; 觸發器 used elsewhere in the file. |  |
| `iris.scriptDelete` | de | K | Matches English; Trigger consistent with scriptEdit/scriptAdd. |  |
| `iris.scriptDelete` | es | K | Matches English; 'activador' is the established es trigger term. |  |
| `iris.scriptDelete` | vi | K | Matches English; placeholders preserved; 'trình kích hoạt' is used for trigger elsewhere. |  |
| `lowLevelAccessConfirm` | ko | A | Inconsistent term: 컨텐츠 here, but 콘텐츠 everywhere else in ko.ts. Meaning and 임포트 unchanged. | 이 컨텐츠는 저수준 접근을 사용합니다. 이는 이 컨텐츠가 AI 모델과 당신의 저장소에 직접 접근할 수 있음을 의미합니다. 이 컨텐츠를 정말로 임포트하시겠습니까? -> 이 콘텐츠는 저수준 접근을 사용합니다. 이는 이 콘텐츠가 AI 모델과 당신의 저장소에 직접 접근할 수 있음을 의미합니다. 이 콘텐츠를 정말로 임포트하시겠습니까? |
| `lowLevelAccessConfirm` | ja | K | Matches English; 低レベル consistent with ja.ts, consent force kept. |  |
| `lowLevelAccessConfirm` | cn | K | Matches English and the cn term 低层级访问; 你 is used by other fork cn strings, so the 您 change is taste. |  |
| `lowLevelAccessConfirm` | zh-Hant | K | Matches English; 低階存取 matches the file's Low Level term; consequence kept. |  |
| `lowLevelAccessConfirm` | de | K | Matches English, keeps access consequence and confirm question. |  |
| `lowLevelAccessConfirm` | es | A | Punctuation: stray period before lowercase 'lo que' breaks the sentence. Keep capitalized Acceso de Bajo Nivel, as the es file does elsewhe... | Este contenido usa Acceso de Bajo Nivel. lo que significa que este contenido puede acceder al modelo de IA y ... -> Este contenido usa Acceso de Bajo Nivel, lo que significa que este contenido puede acceder al modelo de IA y ... |
| `lowLevelAccessConfirm` | vi | K | Matches English; 'mô hình AI' correct term; consequence preserved. |  |
| `ltExDelete` | ko | K | Menu item matches English; 예시 is the locale's example term. |  |
| `ltExDelete` | ja | K | Short menu label matching English. |  |
| `ltExDelete` | cn | K | Short menu label, matches English. |  |
| `ltExDelete` | zh-Hant | K | Short menu label matching English. |  |
| `ltExDelete` | de | K | Short menu label matching English. |  |
| `ltExDelete` | es | K | Conventional menu label matching English. |  |
| `ltExDelete` | vi | K | Conventional menu label, matches English. |  |
| `ltSeverityWarning` | ko | K | Conventional severity label. |  |
| `ltSeverityWarning` | ja | K | Standard severity word. |  |
| `ltSeverityWarning` | cn | K | Standard severity label. |  |
| `ltSeverityWarning` | zh-Hant | K | Conventional severity label. |  |
| `ltSeverityWarning` | de | K | Conventional severity word. |  |
| `ltSeverityWarning` | es | K | Standard severity word. |  |
| `ltSeverityWarning` | vi | K | Conventional severity label alongside Lỗi and Lưu ý. |  |
| `mainDomAccessConsent` | ko | K | Matches English; {} preserved and risk statement kept. |  |
| `mainDomAccessConsent` | ja | K | Matches English, {} kept, risk statement retained. |  |
| `mainDomAccessConsent` | cn | K | Matches English, {} intact, risk stated. |  |
| `mainDomAccessConsent` | zh-Hant | A | Meaning rule: 'may contain' drops the 'may expose' consequence. Minimal change keeps the clearer app/DOM naming that fit and register objec... | 外掛 {} 正要求存取 RisuTanium 主介面的 DOM，其中可能包含敏感資訊。要允許嗎？ -> 外掛 {} 正要求存取 RisuTanium 主介面的 DOM，這可能會洩露敏感資訊。要允許嗎？ |
| `mainDomAccessConsent` | de | K | Matches English, placeholder {} kept, Sie register. |  |
| `mainDomAccessConsent` | es | K | Matches English, {} preserved, consent force intact. |  |
| `mainDomAccessConsent` | vi | A | Wrong term for the UI object: 'Tài liệu chính' reads as a file; ko/ja keep Document. Use 'Document chính'. | Plugin {} đang yêu cầu truy cập vào Tài liệu chính, điều này có thể làm lộ thông tin nhạy cảm. Bạn có muốn ch... -> Plugin {} đang yêu cầu truy cập vào Document chính, điều này có thể làm lộ thông tin nhạy cảm. Bạn có muốn ch... |
| `messageEditDiscard` | ko | K | Short button label matches English and the iris Discard label. |  |
| `messageEditDiscard` | ja | K | Short button label; consistent with confirm text. |  |
| `messageEditDiscard` | cn | K | Short button label consistent with 放弃. |  |
| `messageEditDiscard` | zh-Hant | K | Short button label matching English. |  |
| `messageEditDiscard` | de | K | Standard button label. |  |
| `messageEditDiscard` | es | K | Short button label; same term as the confirm. |  |
| `messageEditDiscard` | vi | K | Short button; 'Bỏ thay đổi' clearly says what is dropped. |  |
| `messageEditDiscardConfirm` | ko | K | Matches English and the unsaved-buffer-only scope. |  |
| `messageEditDiscardConfirm` | ja | K | Matches English. |  |
| `messageEditDiscardConfirm` | cn | K | Matches English, scope limited to unsaved changes. |  |
| `messageEditDiscardConfirm` | zh-Hant | K | Matches English; 捨棄 and 變更 consistent. |  |
| `messageEditDiscardConfirm` | de | K | Matches English, Sie register. |  |
| `messageEditDiscardConfirm` | es | K | Matches English; effective. |  |
| `messageEditDiscardConfirm` | vi | K | Matches English. |  |
| `modelStatus.redirectedWarning` | ko | K | Faithful to English including placeholders; English overclaim is not a ko defect. |  |
| `modelStatus.redirectedWarning` | ja | K | Matches English meaning, placeholders kept; English overclaim is mild and mirrored. |  |
| `modelStatus.redirectedWarning` | cn | K | Matches English, placeholders intact, remedy kept. |  |
| `modelStatus.redirectedWarning` | zh-Hant | K | Matches English meaning and placeholders; English overclaim is not locale-specific. |  |
| `modelStatus.redirectedWarning` | de | K | Matches English, placeholders intact; English overclaim is mild and mirrored faithfully. |  |
| `modelStatus.redirectedWarning` | es | K | Matches English meaning and placeholders. |  |
| `modelStatus.redirectedWarning` | vi | K | Matches English, uses 'mô hình', placeholders kept. English overclaim is minor. |  |
| `modelStatus.retiredWarning` | ko | K | Matches English incl. hedge 가능성이 높습니다 and remedy. |  |
| `modelStatus.retiredWarning` | ja | K | Matches English including hedge (可能性が高い) and remedy. |  |
| `modelStatus.retiredWarning` | cn | K | Matches English including 很可能 for probably, remedy kept. |  |
| `modelStatus.retiredWarning` | zh-Hant | K | Matches English including 'probably' (很可能); placeholders intact. |  |
| `modelStatus.retiredWarning` | de | K | Matches English including 'wahrscheinlich'. |  |
| `modelStatus.retiredWarning` | es | K | Matches English including 'probably' hedge. |  |
| `modelStatus.retiredWarning` | vi | K | Matches English including hedge 'có thể sẽ thất bại'; uses 'mô hình'. |  |
| `modelStatus.retiresWarning` | ko | K | Matches English; {model} and {date} preserved. |  |
| `modelStatus.retiresWarning` | ja | K | Matches English, {model} and {date} kept. |  |
| `modelStatus.retiresWarning` | cn | K | Matches English, {model} and {date} intact. |  |
| `modelStatus.retiresWarning` | zh-Hant | K | Matches English, {model} and {date} intact. |  |
| `modelStatus.retiresWarning` | de | K | Matches English, {date} kept. |  |
| `modelStatus.retiresWarning` | es | K | Matches English, {date} preserved. |  |
| `modelStatus.retiresWarning` | vi | K | Matches English; {model} and {date} preserved. |  |
| `nightlyWarning` | ko | K | Matches unchanged English including markdown and bold line; the 'connecting' and support-policy wording is an English/product issue. |  |
| `nightlyWarning` | ja | K | English unchanged; ja matches meaning and markdown. Policy and wording question belongs to English, not ja. |  |
| `nightlyWarning` | cn | A | Heading left in English while body uses 每夜构建版本; untranslated English mixed in. Markdown and bold preserved. | ## Nightly Builds  您正在连接到软件的每夜构建版本。此版本用于测试，很可能包含错误。**在此版本中，即使您遇到问题，我们也不支持直接解决它们。** -> ## 每夜构建版本  您正在连接到软件的每夜构建版本。此版本用于测试，很可能包含错误。**在此版本中，即使您遇到问题，我们也不支持直接解决它们。** |
| `nightlyWarning` | zh-Hant | K | Keeps markdown heading, bold and meaning (testing, bugs, no individual support); wording looser but not misleading. |  |
| `nightlyWarning` | de | K | de faithfully mirrors unchanged English, markdown intact, Sie register. English 'connecting to' and upstream no-support policy are English-... |  |
| `nightlyWarning` | es | A | 'no admitimos resolverlos' mistranslates 'we do not support'; wrong wording against English meaning. | ## Builds Nightly  Te estás conectando a una build nightly del software. Esta versión está destinada a prueba... -> ## Builds Nightly  Te estás conectando a una build nightly del software. Esta versión está destinada a prueba... |
| `nightlyWarning` | vi | K | Matches English; markdown heading and bold preserved. English points noted. |  |
| `nodePrivateProxyWarning` | ko | K | Matches English; RISU_PROXY_ALLOW_PRIVATE token and full warning force kept. |  |
| `nodePrivateProxyWarning` | ja | K | Matches English, env name and consequence kept. |  |
| `nodePrivateProxyWarning` | cn | K | Matches English, env name intact, consequence kept. |  |
| `nodePrivateProxyWarning` | zh-Hant | K | Matches English, env var name intact, consequence preserved. |  |
| `nodePrivateProxyWarning` | de | K | Matches English, env flag name kept, Sie register. |  |
| `nodePrivateProxyWarning` | es | K | Matches English, env flag name preserved. |  |
| `nodePrivateProxyWarning` | vi | K | Matches English; env var name preserved; consequence intact. |  |
| `notCharxWarn` | ko | K | Matches English recommendation; CharX preserved. |  |
| `notCharxWarn` | ja | K | Matches English; recommendation only, no added claim. |  |
| `notCharxWarn` | cn | K | Matches English; 资源 is the cn term for assets. |  |
| `notCharxWarn` | zh-Hant | A | Second sentence lacks the closing 。 that English and the first sentence have; punctuation consistency only, meaning unchanged. | 此角色使用多個資源。為了獲得較佳相容性，建議以 CharX 格式匯出 -> 此角色使用多個資源。為了獲得較佳相容性，建議以 CharX 格式匯出。 |
| `notCharxWarn` | de | K | Matches English; Assets term and Sie-neutral recommendation. |  |
| `notCharxWarn` | es | A | Lowercase sentence start after period and 'como un formato' are broken grammar; meaning kept, 'activos' matches es term. | Este personaje usa múltiples activos. se recomienda exportar este personaje como un formato CharX para mejor ... -> Este personaje usa múltiples activos. Se recomienda exportar este personaje en formato CharX para mejor compa... |
| `notCharxWarn` | vi | K | Matches English; 'tài sản' is the file's asset term. |  |
| `onboarding.removePicture` | ko | K | Button pairs with choosePicture 사진 선택; matches English. |  |
| `onboarding.removePicture` | ja | K | Short button label matching English. |  |
| `onboarding.removePicture` | cn | K | Matches English; 图片 consistent with choosePicture 选择图片. |  |
| `onboarding.removePicture` | zh-Hant | K | Short button label matching English. |  |
| `onboarding.removePicture` | de | K | Short button label matching English. |  |
| `onboarding.removePicture` | es | K | Matches English button label. |  |
| `onboarding.removePicture` | vi | K | Short button matching English; Xóa ảnh is consistent. |  |
| `othersUi.editFolderRemoveConfirm` | ko | K | Matches English meaning and consequence; names, 'N more' branch and interpolations intact; wording consistent with ko folder terms. |  |
| `othersUi.editFolderRemoveConfirm` | ja | K | ja matches English meaning, list branches (1, 2-3, 4+) and consequences; interpolations intact. |  |
| `othersUi.editFolderRemoveConfirm` | cn | K | Matches English; names, count and not-kept consequence preserved; '等 N 个' gives total, accurate. |  |
| `othersUi.editFolderRemoveConfirm` | zh-Hant | K | Matches English; total count after three names reads correctly; names and consequence kept. |  |
| `othersUi.editFolderRemoveConfirm` | de | K | de keeps singular/plural, list and all losses (name, color, picture); matches English meaning without extra claims. |  |
| `othersUi.editFolderRemoveConfirm` | es | K | Matches English meaning and consequence, singular/plural and 4+ branches correct, interpolations intact. |  |
| `othersUi.editFolderRemoveConfirm` | vi | K | Matches English meaning, list and count logic; 'thư mục ... không được giữ lại' covers name, color, picture. English trailing comma is not ... |  |
| `othersUi.editTrashConfirm` | ko | K | Keeps retention, empty-folder and restore-origin consequences; count interpolation correct for 1 and many. |  |
| `othersUi.editTrashConfirm` | ja | K | Faithful to English including empty-folder, restore-origin and 30-day retention caveat; count handled for 1 and many. |  |
| `othersUi.editTrashConfirm` | cn | K | Keeps empty-folder, restore-origin and 30-day retention caveats; count placeholder correct for 1 and many. |  |
| `othersUi.editTrashConfirm` | zh-Hant | K | Faithful to English including empty-folder, restore-origin and 30-day retention; terms consistent with locale. |  |
| `othersUi.editTrashConfirm` | de | K | Matches English incl. count, empty-folder, restore rule and 30-day retention; 'Gelöschte' for trashed is acceptable. |  |
| `othersUi.editTrashConfirm` | es | K | Faithful to English including retention and restore rules; count 1 and many handled. |  |
| `othersUi.editTrashConfirm` | vi | K | Keeps all consequences (empty folder removed, restore rule, 30 days); count 1 and many both read correctly with the same form. |  |
| `othersUi.libraryUndoFolderDeleted` | ko | K | Faithful to English; states folder removed and characters kept. |  |
| `othersUi.libraryUndoFolderDeleted` | ja | K | Matches English; states characters remain in list. |  |
| `othersUi.libraryUndoFolderDeleted` | cn | K | Matches English; states folder deleted and characters kept. |  |
| `othersUi.libraryUndoFolderDeleted` | zh-Hant | K | Matches English; states characters remain. |  |
| `othersUi.libraryUndoFolderDeleted` | de | K | Matches English; states folder gone and characters kept. |  |
| `othersUi.libraryUndoFolderDeleted` | es | K | Matches English, accurate outcome. |  |
| `othersUi.libraryUndoFolderDeleted` | vi | K | Matches English; states the folder was deleted and characters stay. |  |
| `othersUi.libraryUndoFolderRemoved` | ko | K | Matches English outcome; no unguaranteed cause claimed. |  |
| `othersUi.libraryUndoFolderRemoved` | ja | K | Matches English, keeps folder-removed and characters-kept distinction. |  |
| `othersUi.libraryUndoFolderRemoved` | cn | K | Matches English; folder removed, characters kept, no unguaranteed cause. |  |
| `othersUi.libraryUndoFolderRemoved` | zh-Hant | K | Matches English; no extra claim. |  |
| `othersUi.libraryUndoFolderRemoved` | de | K | Faithful to English; covers both dissolve and emptied-source causes without naming one. |  |
| `othersUi.libraryUndoFolderRemoved` | es | K | Matches English; cause not over-claimed. |  |
| `othersUi.libraryUndoFolderRemoved` | vi | K | Matches English meaning and both outcomes (folder removed, characters kept). |  |
| `othersUi.libraryUndoGrouped` | ko | K | Short, accurate, consistent with ko folder terms. |  |
| `othersUi.libraryUndoGrouped` | ja | K | Short toast matches English. |  |
| `othersUi.libraryUndoGrouped` | cn | K | Short toast, matches English. |  |
| `othersUi.libraryUndoGrouped` | zh-Hant | K | Effective short toast matching English. |  |
| `othersUi.libraryUndoGrouped` | de | K | Matches English; short effective toast. |  |
| `othersUi.libraryUndoGrouped` | es | K | Matches English, effective. |  |
| `othersUi.libraryUndoGrouped` | vi | K | Matches English; effective short toast. |  |
| `othersUi.libraryUndoMerged` | ko | K | Matches English; effective toast text. |  |
| `othersUi.libraryUndoMerged` | ja | K | Matches English. |  |
| `othersUi.libraryUndoMerged` | cn | K | Matches English. |  |
| `othersUi.libraryUndoMerged` | zh-Hant | K | Matches English. |  |
| `othersUi.libraryUndoMerged` | de | K | Matches English; accurate for merge drop. |  |
| `othersUi.libraryUndoMerged` | es | K | Matches English, effective. |  |
| `othersUi.libraryUndoMerged` | vi | K | Matches English; accurate for merge creating a new folder. |  |
| `othersUi.libraryUndoMovedIntoFolder` | ko | K | Count branches 1 and many correct; matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | ja | K | Count and singular branch preserved; wording matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | cn | K | Count interpolation correct for 1 and many; matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | zh-Hant | K | Count handling and interpolation intact; matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | de | K | Singular/plural branches correct for 1 and N; matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | es | K | Correct singular/plural forms for 1 and many, matches English. |  |
| `othersUi.libraryUndoMovedIntoFolder` | vi | K | Matches English; count interpolation and 1/many forms correct (Vietnamese has no plural). |  |
| `othersUi.libraryUndoOrderRepaired` | ko | K | Matches English; accurate result. |  |
| `othersUi.libraryUndoOrderRepaired` | ja | K | Matches English; term 順序 consistent with sibling order strings. |  |
| `othersUi.libraryUndoOrderRepaired` | cn | K | Matches English; 角色库 used for library elsewhere in cn. |  |
| `othersUi.libraryUndoOrderRepaired` | zh-Hant | K | Matches English; term 角色庫 consistent. |  |
| `othersUi.libraryUndoOrderRepaired` | de | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoOrderRepaired` | es | K | Matches English, effective. |  |
| `othersUi.libraryUndoOrderRepaired` | vi | K | Matches English; no unguaranteed claim. |  |
| `othersUi.libraryUndoOrderRestored` | ko | K | Matches English; consistent with 실행 취소 family of undo strings. |  |
| `othersUi.libraryUndoOrderRestored` | ja | K | Matches English; 元に戻しました consistent with other undo results. |  |
| `othersUi.libraryUndoOrderRestored` | cn | K | Matches English result of undo. |  |
| `othersUi.libraryUndoOrderRestored` | zh-Hant | K | Matches English. |  |
| `othersUi.libraryUndoOrderRestored` | de | K | Matches English; only order restored, stated as such. |  |
| `othersUi.libraryUndoOrderRestored` | es | K | Matches English, short and effective. |  |
| `othersUi.libraryUndoOrderRestored` | vi | K | Matches English; accurate result of order undo. |  |
| `othersUi.libraryUndoRestored` | ko | K | Count interpolation correct; matches English. |  |
| `othersUi.libraryUndoRestored` | ja | K | Matches English, counter 体 and 1/many branches correct. |  |
| `othersUi.libraryUndoRestored` | cn | K | Count correct; 还原 consistent with trash restore wording. |  |
| `othersUi.libraryUndoRestored` | zh-Hant | K | Count branches correct; 還原 matches trash restore term. |  |
| `othersUi.libraryUndoRestored` | de | K | Count forms correct; matches English result of trash undo. |  |
| `othersUi.libraryUndoRestored` | es | K | Correct plural forms and matches English. |  |
| `othersUi.libraryUndoRestored` | vi | K | Matches English; count correct for 1 and many. |  |
| `othersUi.libraryUndoTrashed` | ko | K | Count interpolation correct; matches English. |  |
| `othersUi.libraryUndoTrashed` | ja | K | Matches English with correct count branches. |  |
| `othersUi.libraryUndoTrashed` | cn | K | Count correct for 1 and many; matches English. |  |
| `othersUi.libraryUndoTrashed` | zh-Hant | K | Count branches correct; matches English. |  |
| `othersUi.libraryUndoTrashed` | de | K | Count forms correct; Papierkorb consistent with sibling strings. |  |
| `othersUi.libraryUndoTrashed` | es | K | Correct plural forms, matches English. |  |
| `othersUi.libraryUndoTrashed` | vi | K | Matches English; count forms correct. |  |
| `othersUi.libraryUndoTrashedEndNote` | ko | K | Faithful to English; uses 실행 취소 consistent with uiCommon.undo. |  |
| `othersUi.libraryUndoTrashedEndNote` | ja | K | Matches English; scope 'characters whose folder is gone' preserved. |  |
| `othersUi.libraryUndoTrashedEndNote` | cn | K | Matches English; 撤销 consistent with undo term. |  |
| `othersUi.libraryUndoTrashedEndNote` | zh-Hant | K | Matches English and the conditional it describes. |  |
| `othersUi.libraryUndoTrashedEndNote` | de | K | Matches English; scope (folder gone) preserved. |  |
| `othersUi.libraryUndoTrashedEndNote` | es | K | Matches English and the call-site condition. |  |
| `othersUi.libraryUndoTrashedEndNote` | vi | K | Matches English meaning, including the end-of-list consequence. |  |
| `othersUi.libraryUndoUngrouped` | ko | K | Matches English; accurate. |  |
| `othersUi.libraryUndoUngrouped` | ja | K | Matches English. |  |
| `othersUi.libraryUndoUngrouped` | cn | K | Matches English. |  |
| `othersUi.libraryUndoUngrouped` | zh-Hant | K | Matches English. |  |
| `othersUi.libraryUndoUngrouped` | de | K | Matches English; effective short toast. |  |
| `othersUi.libraryUndoUngrouped` | es | K | Matches English, effective. |  |
| `othersUi.libraryUndoUngrouped` | vi | K | Matches English; effective short toast. |  |
| `othersUi.sidebarItemRemoved` | ko | K | {name} placeholder intact, straight quotes, matches English. |  |
| `othersUi.sidebarItemRemoved` | ja | K | Matches English; {name} preserved in 「」 quotes. |  |
| `othersUi.sidebarItemRemoved` | cn | K | Placeholder {name} preserved; matches English. |  |
| `othersUi.sidebarItemRemoved` | zh-Hant | K | {name} preserved; local 「」 quoting; matches English. |  |
| `othersUi.sidebarItemRemoved` | de | K | {name} preserved; German quotes match locale convention. |  |
| `othersUi.sidebarItemRemoved` | es | K | Placeholder intact, matches English. |  |
| `othersUi.sidebarItemRemoved` | vi | K | Matches English; {name} preserved, straight quotes. |  |
| `parkedReplyDiscard` | ko | K | Matches body text that already uses 버리기 for discard. |  |
| `parkedReplyDiscard` | ja | K | 破棄 is the conventional discard button label and fits the permanent removal. |  |
| `parkedReplyDiscard` | cn | K | 放弃 matches parkedReplyBody ('在你放弃之前') and other discard buttons in cn. |  |
| `parkedReplyDiscard` | zh-Hant | K | 捨棄 is an effective button label for permanent discard. |  |
| `parkedReplyDiscard` | de | K | Verwerfen is the standard term and fits a button beside Later. |  |
| `parkedReplyDiscard` | es | K | Standard button term, matches English. |  |
| `parkedReplyDiscard` | vi | K | Consistent with vi parkedReplyBody 'bỏ nó'; short button label is effective. |  |
| `partialBackupFirstConfirm` | ko | A | The emojis and title are not wrong at the call site; keep. Only '최소한의'/'빠르게' (speed claim) is unguaranteed and absent from English, so repl... | ⚠️ 경고: 부분 로컬 백업 ⚠️  이 백업은 최소한의 필수 정보만 빠르게 저장하는 기능입니다.  포함되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - ... -> ⚠️ 경고: 부분 로컬 백업 ⚠️  이 백업은 필수 데이터만 저장합니다.  포함되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설정 등) - 캐릭터 프로필 아이콘 (... |
| `partialBackupFirstConfirm` | ja | K | Faithful to English; lists included and excluded items, no added warnings. |  |
| `partialBackupFirstConfirm` | cn | A | Persona icons rendered 用户信息图标; cn term for persona is 人设 (zh-Hant uses 人設頭像). Inconsistent term. | 部分本地备份  此备份仅保存必要的数据。  包含内容： - 数据库（聊天记录、角色、模块、插件、提示词、设置等） - 角色头像（主图） - 用户头像与自定义背景 - 用户信息图标 - 文件夹图片 - 机器人预设图片  ... -> 部分本地备份  此备份仅保存必要的数据。  包含内容： - 数据库（聊天记录、角色、模块、插件、提示词、设置等） - 角色头像（主图） - 用户头像与自定义背景 - 人设头像 - 文件夹图片 - 机器人预设图片  不包... |
| `partialBackupFirstConfirm` | zh-Hant | K | Complete lists and consequence preserved; matches English. |  |
| `partialBackupFirstConfirm` | de | K | Faithful to English, Sie register consistent, full included/excluded lists and consequence kept. |  |
| `partialBackupFirstConfirm` | es | K | Matches English lists and consequence; tú register consistent with file. |  |
| `partialBackupFirstConfirm` | vi | K | Faithful to English, lists and 'Tiếp tục?' preserved; terms match neighbours (tài sản). |  |
| `partialBackupSecondConfirm` | ko | A | English changed 'only character profile images' to 'only essential data'. Only that clause changed; emojis and wording preserved. | ⚠️⚠️ 최종 경고 ⚠️⚠️  이 백업은 캐릭터의 프로필 이미지만 저장하며, 나머지 대부분의 에셋은 저장하지 않습니다!  저장되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프... -> ⚠️⚠️ 최종 경고 ⚠️⚠️  이 백업은 필수 데이터만 저장하며, 나머지 대부분의 에셋은 저장하지 않습니다!  저장되는 것: - 데이터베이스 (채팅 기록, 캐릭터, 모듈, 플러그인, 프롬프트, 설... |
| `partialBackupSecondConfirm` | ja | A | English changed to 'only essential data'; reuses ja term 必要不可欠なデータ from partialBackupFirstConfirm. Lists unchanged. | 最終確認：部分バックアップ  このバックアップはキャラクターのプロフィール画像のみを保存し、他の大部分のアセットは保存されません。  保存されるもの： - データベース（チャット履歴、キャラクター、モジュール、プラグイ... -> 最終確認：部分バックアップ  このバックアップは必要不可欠なデータのみを保存し、他の大部分のアセットは保存されません。  保存されるもの： - データベース（チャット履歴、キャラクター、モジュール、プラグイン、プロンプ... |
| `partialBackupSecondConfirm` | cn | A | English changed from profile images only to essential data; also persona term 人设 per locale. | 最终确认：部分备份  此备份仅保存角色头像，不会保存大部分其他资源。  将会保存的内容： - 数据库（聊天记录、角色、模块、插件、提示词、设置等） - 角色头像（主图） - 用户头像与自定义背景 - 用户信息图标 - ... -> 最终确认：部分备份  此备份仅保存必要的数据，不会保存大部分其他资源。  将会保存的内容： - 数据库（聊天记录、角色、模块、插件、提示词、设置等） - 角色头像（主图） - 用户头像与自定义背景 - 人设头像 - 文... |
| `partialBackupSecondConfirm` | zh-Hant | A | English changed to 'only essential data'; matches 必要資料 in the first confirm. Rest unchanged. | 最後確認：部分備份  此備份只會儲存角色個人檔案頭像，不會儲存其他大部分資源。  會儲存： - 資料庫（對話紀錄、角色、模組、外掛、提示詞、設定等） - 角色頭像（主要圖片） - 使用者頭像與自訂背景 - 人設頭像 -... -> 最後確認：部分備份  此備份只會儲存必要資料，不會儲存其他大部分資源。  會儲存： - 資料庫（對話紀錄、角色、模組、外掛、提示詞、設定等） - 角色頭像（主要圖片） - 使用者頭像與自訂背景 - 人設頭像 - 資料夾... |
| `partialBackupSecondConfirm` | de | A | Follows new English 'only essential data'; partialBackupFirstConfirm in de already says 'die wichtigsten Daten', so same term used. Lists u... | Letzte Bestätigung: teilweise Sicherung  Diese Sicherung speichert nur Charakter-Profilbilder und speichert d... -> Letzte Bestätigung: teilweise Sicherung  Diese Sicherung speichert nur die wichtigsten Daten und speichert di... |
| `partialBackupSecondConfirm` | es | A | New English replaces 'only character profile images' with 'only essential data'; rest of text unchanged. | Confirmación final: copia de seguridad parcial  Esta copia de seguridad solo guarda las imágenes de perfil de... -> Confirmación final: copia de seguridad parcial  Esta copia de seguridad solo guarda los datos esenciales y no... |
| `partialBackupSecondConfirm` | vi | A | English changed: 'only character profile images' now 'only essential data'; vi opening sentence must follow, rest unchanged. | Xác nhận cuối cùng: sao lưu từng phần  Bản sao lưu này chỉ lưu hình ảnh hồ sơ nhân vật và không lưu hầu hết c... -> Xác nhận cuối cùng: sao lưu từng phần  Bản sao lưu này chỉ lưu dữ liệu thiết yếu và không lưu hầu hết các tài... |
| `partialEdit.deleteButtonTooltip` | ko | K | Conventional label matching English. |  |
| `partialEdit.deleteButtonTooltip` | ja | K | Short conventional tooltip, matches English. |  |
| `partialEdit.deleteButtonTooltip` | cn | K | Short tooltip, conventional term. |  |
| `partialEdit.deleteButtonTooltip` | zh-Hant | K | Short conventional tooltip. |  |
| `partialEdit.deleteButtonTooltip` | de | K | Conventional one-word tooltip; matches English. |  |
| `partialEdit.deleteButtonTooltip` | es | K | Short, conventional label. |  |
| `partialEdit.deleteButtonTooltip` | vi | K | Short conventional tooltip, matches English. |  |
| `partialEdit.deleteConfirmMessage` | ko | K | Accurate confirm question, polite register consistent with ko confirms. |  |
| `partialEdit.deleteConfirmMessage` | ja | K | Matches English; polite confirmation register fits. |  |
| `partialEdit.deleteConfirmMessage` | cn | K | Matches English question. |  |
| `partialEdit.deleteConfirmMessage` | zh-Hant | K | Matches English question. |  |
| `partialEdit.deleteConfirmMessage` | de | K | Matches English, Sie register consistent with neighbors. |  |
| `partialEdit.deleteConfirmMessage` | es | K | Matches English, tú register consistent. |  |
| `partialEdit.deleteConfirmMessage` | vi | K | Matches English question; nothing deleted until Yes. |  |
| `partialEdit.deleteModalTitle` | ko | K | Matches English title. |  |
| `partialEdit.deleteModalTitle` | ja | K | Matches English title. |  |
| `partialEdit.deleteModalTitle` | cn | K | Matches English title. |  |
| `partialEdit.deleteModalTitle` | zh-Hant | K | Matches English; effective title. |  |
| `partialEdit.deleteModalTitle` | de | K | Matches English; effective title. |  |
| `partialEdit.deleteModalTitle` | es | A | MC-5630 sentence case; Spanish does not title-case headings and most es titles use sentence case. Sibling titles in block are normalized by... | Confirmar Eliminación -> Confirmar eliminación |
| `partialEdit.deleteModalTitle` | vi | A | MC-5630 sentence case; mid-phrase capital 'Xóa' is inconsistent with the rest of vi titles. Meaning unchanged. | Xác nhận Xóa -> Xác nhận xóa |
| `partialEdit.deleteNo` | ko | K | Matches English 'No'; answers the question above. |  |
| `partialEdit.deleteNo` | ja | K | Matches English Yes/No pair, answers the question above. |  |
| `partialEdit.deleteNo` | cn | K | Answers the confirm question; matches English. |  |
| `partialEdit.deleteNo` | zh-Hant | K | Matches English; answers the question above it. |  |
| `partialEdit.deleteNo` | de | K | Answers the confirm question; matches English. |  |
| `partialEdit.deleteNo` | es | K | Matches English Yes/No answer to the question. |  |
| `partialEdit.deleteNo` | vi | K | Answers the question directly; matches English Yes/No pair. |  |
| `partialEdit.deleteYes` | ko | K | Matches English 'Yes'. |  |
| `partialEdit.deleteYes` | ja | K | Matches English; pairs with いいえ. |  |
| `partialEdit.deleteYes` | cn | K | Answers the confirm question; matches English. |  |
| `partialEdit.deleteYes` | zh-Hant | K | Matches English; answers the question above it. |  |
| `partialEdit.deleteYes` | de | K | Answers the confirm question; matches English. |  |
| `partialEdit.deleteYes` | es | K | Matches English; pairs with deleteNo. |  |
| `partialEdit.deleteYes` | vi | K | Matches English; pairs with the question above. |  |
| `partialEdit.selectDeleteMatch` | ko | K | Matches English heading; remedy-style 하세요 register consistent. |  |
| `partialEdit.selectDeleteMatch` | ja | K | Matches English heading; ブロック term consistent. |  |
| `partialEdit.selectDeleteMatch` | cn | K | Matches English heading; 区块 consistent with sibling selectMatch. |  |
| `partialEdit.selectDeleteMatch` | zh-Hant | K | Matches English heading. |  |
| `partialEdit.selectDeleteMatch` | de | K | Matches English; Sie register consistent with the screen. |  |
| `partialEdit.selectDeleteMatch` | es | K | Matches English and sibling selectMatch form. |  |
| `partialEdit.selectDeleteMatch` | vi | K | Matches English; 'khối' fits block term. |  |
| `patternWarningDetails` | ko | K | Short toggle label, effective and matches English. |  |
| `patternWarningDetails` | ja | K | 詳細 is the standard disclosure label. |  |
| `patternWarningDetails` | cn | K | Conventional disclosure label. |  |
| `patternWarningDetails` | zh-Hant | K | Short conventional label. |  |
| `patternWarningDetails` | de | K | Details is the established term and fits a toggle. |  |
| `patternWarningDetails` | es | K | Conventional label, matches English. |  |
| `patternWarningDetails` | vi | K | Standard label, matches English. |  |
| `patternWarningMore` | ko | K | Count interpolation intact; works as standalone toggle label in both callers. |  |
| `patternWarningMore` | ja | K | ほか{count}件 matches '{count} more'; count preserved. |  |
| `patternWarningMore` | cn | K | Count interpolation preserved; fits toggle label. |  |
| `patternWarningMore` | zh-Hant | K | Interpolation intact; works for both warning and task toggle. |  |
| `patternWarningMore` | de | K | '${count} weitere' works for any count and both callers; expression unchanged. |  |
| `patternWarningMore` | es | K | Count interpolation intact, natural Spanish. |  |
| `patternWarningMore` | vi | K | Count preserved; '{count} mục nữa' works for consequences and skipped entries. |  |
| `patternWarningNeedsAction` | ko | K | Developer-facing error text; matches English. |  |
| `patternWarningNeedsAction` | ja | K | Developer-facing error; accurate translation. |  |
| `patternWarningNeedsAction` | cn | K | Developer-facing error; matches English. |  |
| `patternWarningNeedsAction` | zh-Hant | K | Developer-facing error; matches English. |  |
| `patternWarningNeedsAction` | de | K | Developer-facing assertion text; faithful to English. |  |
| `patternWarningNeedsAction` | es | K | Developer-facing error, matches English; not worth rewording. |  |
| `patternWarningNeedsAction` | vi | K | Developer-facing error; matches English. |  |
| `patternWarningNeedsCancelAndPrimary` | ko | K | Developer-facing error; severity interpolation intact. |  |
| `patternWarningNeedsCancelAndPrimary` | ja | K | Developer-facing error; severity interpolation preserved. |  |
| `patternWarningNeedsCancelAndPrimary` | cn | K | Developer-facing error; severity interpolation preserved. |  |
| `patternWarningNeedsCancelAndPrimary` | zh-Hant | K | Developer-facing error; interpolation intact. |  |
| `patternWarningNeedsCancelAndPrimary` | de | K | Developer-facing; ${severity} preserved and meaning matches English. |  |
| `patternWarningNeedsCancelAndPrimary` | es | K | Developer-facing error, interpolation intact, matches English. |  |
| `patternWarningNeedsCancelAndPrimary` | vi | K | Developer-facing error; ${severity} interpolation preserved. |  |
| `playground.delete` | ko | K | Conventional label matching English; both call sites are delete or remove actions. |  |
| `playground.delete` | ja | K | 削除 is the conventional label; matches English. |  |
| `playground.delete` | cn | K | Short button label, conventional term. |  |
| `playground.delete` | zh-Hant | K | Conventional label; shared use with list removal is an English-side issue. |  |
| `playground.delete` | de | K | Löschen is the standard button label; matches English. |  |
| `playground.delete` | es | K | Standard label; consistent with file. |  |
| `playground.delete` | vi | K | 'Xóa' fits both permanent asset delete and list removal; short label. |  |
| `playground.inlayDeleteConfirm` | ko | K | {name} preserved, matches English question. |  |
| `playground.inlayDeleteConfirm` | ja | K | Matches English; {name} preserved in 「」. |  |
| `playground.inlayDeleteConfirm` | cn | K | Placeholder {name} preserved; matches English. |  |
| `playground.inlayDeleteConfirm` | zh-Hant | K | Matches English; {name} preserved. |  |
| `playground.inlayDeleteConfirm` | de | K | {name} preserved; matches English. |  |
| `playground.inlayDeleteConfirm` | es | K | Placeholder intact, matches English. |  |
| `playground.inlayDeleteConfirm` | vi | K | Matches English; {name} preserved. |  |
| `playground.inlayDeleteMultipleConfirm` | ko | K | {count} preserved; Korean counter needs no plural handling, so count 1 reads fine. |  |
| `playground.inlayDeleteMultipleConfirm` | ja | K | Matches English; {count} preserved and ja has no singular awkwardness. |  |
| `playground.inlayDeleteMultipleConfirm` | cn | K | {count} preserved; Chinese needs no plural form. |  |
| `playground.inlayDeleteMultipleConfirm` | zh-Hant | K | Matches English; {count} preserved; 資源 consistent in locale. |  |
| `playground.inlayDeleteMultipleConfirm` | de | K | Matches English; Ressourcen consistent with other playground inlay strings. Count 1 reads ungrammatical but call site uses plain replace. |  |
| `playground.inlayDeleteMultipleConfirm` | es | K | Matches English; call site has no plural branch so count 1 is left per MC-5631; 'recursos' consistent with sibling keys. |  |
| `playground.inlayDeleteMultipleConfirm` | vi | K | Matches English; {count} preserved and Vietnamese has no plural issue at count 1. |  |
| `playground.inlayDeleteSelected` | ko | K | Matches English button label. |  |
| `playground.inlayDeleteSelected` | ja | K | Matches English button label. |  |
| `playground.inlayDeleteSelected` | cn | K | Matches English button label. |  |
| `playground.inlayDeleteSelected` | zh-Hant | K | Effective button label. |  |
| `playground.inlayDeleteSelected` | de | K | Short effective button label matching English. |  |
| `playground.inlayDeleteSelected` | es | K | Matches English, fits button. |  |
| `playground.inlayDeleteSelected` | vi | K | Matches English; effective button label. |  |
| `pluginImportNotUndone` | ko | K | Matches English; names interpolation intact; 되돌리다 consistent with pluginImport family. |  |
| `pluginImportNotUndone` | ja | K | Matches English; names interpolation preserved. |  |
| `pluginImportNotUndone` | cn | K | Matches English; names interpolation preserved. |  |
| `pluginImportNotUndone` | zh-Hant | K | Matches English; interpolation intact. |  |
| `pluginImportNotUndone` | de | K | Matches English; states what was not undone. |  |
| `pluginImportNotUndone` | es | K | Matches English and sibling undo strings. |  |
| `pluginImportNotUndone` | vi | K | Matches English; ${names} preserved. |  |
| `pluginImportReasonDeleted` | ko | A | Follows new English 'no longer exists'; keeps the was-there-before sense and avoids 삭제됨 implying the import deleted something. Matches neig... | 삭제됨 -> 더 이상 존재하지 않음 |
| `pluginImportReasonDeleted` | ja | A | Follows new English 'no longer exists'; 既に keeps 'no longer'; ません ending matches sibling ja reasons (見つかりません). | 削除済み -> 既に存在しません |
| `pluginImportReasonDeleted` | cn | A | English changed to 'no longer exists'; avoids implying the import deleted something. | 已删除 -> 已不存在 |
| `pluginImportReasonDeleted` | zh-Hant | A | English changed to 'no longer exists'; 已刪除 can read as the import deleting something. | 已刪除 -> 已不存在 |
| `pluginImportReasonDeleted` | de | A | New English 'no longer exists' (target already gone); 'gelöscht' still reads as the import deleting something. | gelöscht -> existiert nicht mehr |
| `pluginImportReasonDeleted` | es | A | New English 'no longer exists' (target already gone); bare 'eliminado' read as the import deleting something. | eliminado -> ya no existe |
| `pluginImportReasonDeleted` | vi | A | English changed to 'no longer exists'; bare 'đã xóa' reads as the import deleting something. | đã xóa -> không còn tồn tại |
| `pluginImportSaveUnconfirmed` | ko | K | Matches English, 임포트 term preserved, session-only caveat kept. |  |
| `pluginImportSaveUnconfirmed` | ja | K | Matches English including the in-session-only caveat and remedy. |  |
| `pluginImportSaveUnconfirmed` | cn | K | Matches English; hedged session-only wording preserved. |  |
| `pluginImportSaveUnconfirmed` | zh-Hant | K | Matches English; session-only hedge and remedy kept. |  |
| `pluginImportSaveUnconfirmed` | de | K | Matches English incl. session-only caveat; du register consistent with the pluginImport block (Führe, Schalte). |  |
| `pluginImportSaveUnconfirmed` | es | K | Faithful to English, keeps the session-only distinction; tú register consistent. |  |
| `pluginImportSaveUnconfirmed` | vi | K | Matches English, keeps the 'only in this session' hedge and remedy. |  |
| `pluginImportUndoStarted` | ko | K | Matches English progress text; 임포트 term preserved. |  |
| `pluginImportUndoStarted` | ja | K | Matches English progress text. |  |
| `pluginImportUndoStarted` | cn | K | Matches English progress text. |  |
| `pluginImportUndoStarted` | zh-Hant | K | Matches English progress text. |  |
| `pluginImportUndoStarted` | de | K | Matches English progress text. |  |
| `pluginImportUndoStarted` | es | K | Matches English and sibling undo strings. |  |
| `pluginImportUndoStarted` | vi | K | Matches English; progress text with ellipsis. |  |
| `pluginImportUndone` | ko | K | Matches English; consistent with NotUndone wording. |  |
| `pluginImportUndone` | ja | K | Matches English. |  |
| `pluginImportUndone` | cn | K | Matches English. |  |
| `pluginImportUndone` | zh-Hant | K | Matches English. |  |
| `pluginImportUndone` | de | K | Matches English. |  |
| `pluginImportUndone` | es | K | Matches English, effective. |  |
| `pluginImportUndone` | vi | K | Matches English. |  |
| `pluginSettingsFile.exportWarn` | ko | K | Keeps plain-text, API key and sharing consequences with full force; matches English. |  |
| `pluginSettingsFile.exportWarn` | ja | K | Keeps plaintext, API key and sharing-risk consequences with full force. |  |
| `pluginSettingsFile.exportWarn` | cn | K | Keeps plain-text, API key and sharing warning; 你 register matches parkedReplyBody. |  |
| `pluginSettingsFile.exportWarn` | zh-Hant | K | Plaintext and API key consequences kept; 請 remedy register standard. |  |
| `pluginSettingsFile.exportWarn` | de | K | Keeps plaintext, API key and sharing warning in full; du register matches the pluginSettingsFile block (nameMismatch, pluginsPage warning). |  |
| `pluginSettingsFile.exportWarn` | es | K | Keeps plain-text, API key and sharing consequences with full force; tú register consistent. |  |
| `pluginSettingsFile.exportWarn` | vi | K | Keeps plain-text, API-key and sharing consequences and the closing question; faithful to English. |  |
| `pluginSettingsFile.replaceConfirm` | ko | K | Placeholders and newline intact; Korean counter avoids the '(s)' plural hack. |  |
| `pluginSettingsFile.replaceConfirm` | ja | K | Matches English; ja avoids the (s) plural hack, placeholders and newline kept. |  |
| `pluginSettingsFile.replaceConfirm` | cn | K | All three placeholders and newline preserved; 'value(s)' handled naturally in Chinese. |  |
| `pluginSettingsFile.replaceConfirm` | zh-Hant | K | Placeholders and newline kept; no plural hack in Chinese. |  |
| `pluginSettingsFile.replaceConfirm` | de | K | All placeholders kept; '(n) Wert(e)' mirrors English plural hack and the call site fills via fillLang. |  |
| `pluginSettingsFile.replaceConfirm` | es | K | Placeholders intact; 'valor(es)' mirrors English plural hack and call site has no plural branch (MC-5631: list in PR, leave). |  |
| `pluginSettingsFile.replaceConfirm` | vi | K | Placeholders {count}, {plugin}, {names} and newline preserved; Vietnamese needs no plural hack. |  |
| `pluginV2Warning` | ko | A | English changed to name V2 only; V2.1 removed. Rest and bold markup unchanged. | 플러그인 V2 및 V2.1은 안전하지 않은 것으로 간주되며 향후 버전에서 작동이 중단됩니다. **이 버전의 플러그인은 사용하지 마세요.** 만약 이 플러그인의 개발자라면, 가능한 한 빨리 V3로 ... -> 플러그인 V2는 안전하지 않은 것으로 간주되며 향후 버전에서 작동이 중단됩니다. **이 버전의 플러그인은 사용하지 마세요.** 만약 이 플러그인의 개발자라면, 가능한 한 빨리 V3로 업데이트해주세... |
| `pluginV2Warning` | ja | A | English changed to name only V2 and 'plugins of this version'; V2.1 removed. | プラグインV2およびV2.1は安全ではないと見なされており、将来のバージョンでは動作しなくなります。**これらのバージョンのプラグインは使用しないでください。**あなたがこのプラグインの開発者である場合は、できるだけ早... -> プラグインV2は安全ではないと見なされており、将来のバージョンでは動作しなくなります。**このバージョンのプラグインは使用しないでください。**あなたがこのプラグインの開発者である場合は、できるだけ早くV3へアップデー... |
| `pluginV2Warning` | cn | A | English changed: V2.1 dropped, 'plugins of this version'. | 插件 V2 和 V2.1 被认为是不安全的，将在未来版本中停止运作。**请勿使用这些版本的插件。**如果您是该插件的开发者，请尽快更新至 V3。 -> 插件 V2 被认为是不安全的，将在未来版本中停止运作。**请勿使用此版本的插件。**如果您是该插件的开发者，请尽快更新至 V3。 |
| `pluginV2Warning` | zh-Hant | A | English changed: V2 only, no V2.1; also adds missing closing period. | 外掛 V2 與 V2.1 被視為不安全，並會在未來版本停止運作。**請勿使用這些版本的外掛。** 若您是此外掛的開發者，請儘快升級至 V3 -> 外掛 V2 被視為不安全，並會在未來版本停止運作。**請勿使用此版本的外掛。** 若您是此外掛的開發者，請儘快升級至 V3。 |
| `pluginV2Warning` | de | A | New English names only V2 and drops V2.1; de must match. Sie register kept. | Plugin V2 und V2.1 gelten als unsicher und werden in zukünftigen Versionen nicht mehr funktionieren. **Bitte ... -> Plugin V2 gilt als unsicher und wird in zukünftigen Versionen nicht mehr funktionieren. **Bitte verwenden Sie... |
| `pluginV2Warning` | es | A | New English drops V2.1 and uses singular V2; locale must match. Markdown bold and tú register kept. | Los plugins V2 y V2.1 se consideran inseguros y dejarán de funcionar en futuras versiones. **Por favor, no us... -> El plugin V2 se considera inseguro y dejará de funcionar en futuras versiones. **Por favor, no uses plugins d... |
| `pluginV2Warning` | vi | A | English changed: V2.1 removed, bold line now 'plugins of this version'; vi must match. | Plugin V2 và V2.1 được coi là không an toàn và sẽ ngừng hoạt động trong các phiên bản tương lai. **Vui lòng k... -> Plugin V2 được coi là không an toàn và sẽ ngừng hoạt động trong các phiên bản tương lai. **Vui lòng không sử ... |
| `pluginVersionWarn` | ko | K | Matches English, interpolations intact, polite register consistent. |  |
| `pluginVersionWarn` | ja | A | Placeholder is replaced with 'API V1'/'API V2.1'/'API V3', so 'バージョン{{...}}' renders as 'バージョンAPI V1': broken composition. Drop the prefix. | このプラグインはバージョン{{plugin_version}}です。このバージョンのRisuTaniumとは互換性がありません。プラグインをバージョン{{required_version}}にアップデートしてください。 -> このプラグインは{{plugin_version}}を使用しており、このバージョンのRisuTaniumとは互換性がありません。プラグインを{{required_version}}にアップデートしてください。 |
| `pluginVersionWarn` | cn | K | Matches English, placeholders intact, remedy preserved. |  |
| `pluginVersionWarn` | zh-Hant | A | Missing closing 。 at end of final sentence; otherwise faithful with both placeholders kept. | 此外掛版本為 {{plugin_version}}，與目前 RisuTanium 版本不相容。請將外掛更新至 {{required_version}} -> 此外掛版本為 {{plugin_version}}，與目前 RisuTanium 版本不相容。請將外掛更新至 {{required_version}}。 |
| `pluginVersionWarn` | de | A | de 'Dies ist Version {{plugin_version}}' misparses values like 'API V1' and changes the sentence; restore English meaning (plugin uses X, i... | Dies ist Version {{plugin_version}} des Plugins, die nicht mit dieser Version von RisuTanium kompatibel ist. ... -> Dieses Plugin verwendet {{plugin_version}}, was nicht mit dieser Version von RisuTanium kompatibel ist. Bitte... |
| `pluginVersionWarn` | es | K | Matches English, placeholders intact, tu register consistent with neighbouring es strings. |  |
| `pluginVersionWarn` | vi | K | Placeholders intact, meaning matches English, consistent Vui lòng register. |  |
| `pluginWarn` | ko | K | Faithful to English; short static warning. |  |
| `pluginWarn` | ja | K | Matches English, natural register, no extra claim. |  |
| `pluginWarn` | cn | A | Stray leading '但' (but) has no English counterpart; it is a standalone sentence, so it mistranslates. | 但安装恶意插件可能导致问题。 -> 安装恶意插件可能导致问题。 |
| `pluginWarn` | zh-Hant | A | Adds unrequested '安全' qualifier not in English and lacks closing 。; align with 'problems'. | 安裝惡意外掛可能造成安全問題 -> 安裝惡意外掛可能造成問題。 |
| `pluginWarn` | de | A | de says 'unbekannter Herkunft' and adds harmful code clause, drifting from English 'malicious plugins can cause problems'; also lacks final... | Installieren von Plugins unbekannter Herkunft könnte Probleme verursachen oder sogar schädlichen Code enthalt... -> Das Installieren schädlicher Plugins kann Probleme verursachen. |
| `pluginWarn` | es | K | Faithful to English, no unguaranteed claim; vagueness is an English issue only. |  |
| `pluginWarn` | vi | A | Current text is garbled (plugins cause problems when installing) and does not match English meaning. | Các plugin có thể gây ra sự cố khi cài đặt các plugin độc hại. -> Cài đặt plugin độc hại có thể gây ra sự cố. |
| `pluginsPage.removeConfirm` | ko | K | Matches English meaning including the Undo caveat; haeyo register matches the Plugins shell page. |  |
| `pluginsPage.removeConfirm` | ja | K | Matches English incl. hedge about Undo; 元に戻す matches ja undo label. |  |
| `pluginsPage.removeConfirm` | cn | K | Keeps name placeholder and the Undo-may-not-restore caveat; term 移除 consistent with removed toast. |  |
| `pluginsPage.removeConfirm` | zh-Hant | K | Matches English incl. undo caveat; 復原 matches the Undo label in this locale. |  |
| `pluginsPage.removeConfirm` | de | K | matches English, keeps the Undo hedge; straight quotes consistent with sibling pluginsPage keys. |  |
| `pluginsPage.removeConfirm` | es | K | Matches English incl. Undo hedge; {name} preserved; Deshacer consistent. |  |
| `pluginsPage.removeConfirm` | vi | K | Matches English incl. the Undo hedge; Gỡ matches plugin removal wording elsewhere. |  |
| `pluginsPage.removed` | ko | K | Matches English, consistent register with neighbouring plugin page keys. |  |
| `pluginsPage.removed` | ja | K | Matches English, name interpolation intact. |  |
| `pluginsPage.removed` | cn | K | Matches English, placeholder intact. |  |
| `pluginsPage.removed` | zh-Hant | K | Matches English; 移除 consistent with plugin remove strings. |  |
| `pluginsPage.removed` | de | K | matches English, no unguaranteed claim. |  |
| `pluginsPage.removed` | es | K | Matches English; placeholder intact. |  |
| `pluginsPage.removed` | vi | K | Matches English, placeholder intact. |  |
| `pluginsPage.slowWarning` | ko | K | Matches English, keeps 'may lag' hedge and {name}. |  |
| `pluginsPage.slowWarning` | ja | K | Matches English; 'かもしれない' hedge kept as 可能性; no extra claim. |  |
| `pluginsPage.slowWarning` | cn | K | Matches English, hedged 'may' preserved, remedy kept. |  |
| `pluginsPage.slowWarning` | zh-Hant | K | Matches English, keeps hedge 'may' and remedy; register consistent with pluginsPage strings. |  |
| `pluginsPage.slowWarning` | de | R | Uses du, but every pluginsPage sibling (numberInvalid, warning, exportWarn, nameMismatch) also uses du while the file is mostly Sie. Regist... |  |
| `pluginsPage.slowWarning` | es | K | Matches English, hedged 'puede', tu register consistent, placeholder intact. |  |
| `pluginsPage.slowWarning` | vi | K | Matches English, hedge 'có thể' preserved, remedy kept. |  |
| `pluginsPage.warning` | ko | K | Matches English; separator and register match the shell page. |  |
| `pluginsPage.warning` | ja | K | Matches English and register. |  |
| `pluginsPage.warning` | cn | K | Faithful and concise; register matches neighbouring plugin strings. |  |
| `pluginsPage.warning` | zh-Hant | K | Matches English, effective and punctuated. |  |
| `pluginsPage.warning` | de | R | Uses du ('Installiere', 'vertraust'), consistent with the du pluginsPage screen but not the Sie-dominant file; not auto-changed. Meaning ma... |  |
| `pluginsPage.warning` | es | K | Matches English; effective trust warning. |  |
| `pluginsPage.warning` | vi | K | Matches English, no added claims. |  |
| `presetBundleKeysRemoved` | ko | A | English changed to a statement about exported bundles, not removal at import. 묶음 chosen for bundle; no existing ko term. | 이 프리셋에서 API 키와 엔드포인트 URL을 제거했습니다. -> 앱에서 내보낸 프리셋 묶음에는 API 키와 엔드포인트 URL이 포함되지 않습니다. |
| `presetBundleKeysRemoved` | ja | A | English changed: keys are excluded at export, not removed at import; ja past-tense 削除しました is now wrong. | これらのプリセットから API キーとエンドポイント URL を削除しました。 -> アプリがエクスポートしたプリセットバンドルには、API キーとエンドポイント URL は含まれません。 |
| `presetBundleKeysRemoved` | cn | A | English changed: keys are omitted at export, not removed at import. | 这些预设中的 API 密钥和端点 URL 已被移除。 -> 通过本应用导出的预设包不包含 API 密钥和端点 URL。 |
| `presetBundleKeysRemoved` | zh-Hant | A | English changed to a statement about exported bundles; current past-tense 'removed' no longer matches. | 這些預設集中的 API 金鑰和端點 URL 已被移除。 -> 由應用程式匯出的預設集套件不包含 API 金鑰或端點 URL。 |
| `presetBundleKeysRemoved` | de | A | New English states exported bundles never include keys or URLs; current de claims removal at import. Preset terminology kept. | API-Schlüssel und Endpunkt-URLs wurden aus diesen Presets entfernt. -> Von der App exportierte Preset-Bundles enthalten keine API-Schlüssel oder Endpunkt-URLs. |
| `presetBundleKeysRemoved` | es | A | New English states export-time exclusion, not removal at import; 'preajustes' matches dialog siblings. | Se han quitado las claves de API y las URL de punto de conexión de estos preajustes. -> Los paquetes de preajustes exportados por la app no incluyen claves de API ni URL de punto de conexión. |
| `presetBundleKeysRemoved` | vi | A | English changed: bundles exported by the app never contain keys; current past-tense 'đã bị xóa' claims removal. Keeps dialog term 'bộ cài đ... | Khóa API và URL điểm cuối đã bị xóa khỏi các bộ cài đặt sẵn này. -> Gói bộ cài đặt sẵn do ứng dụng xuất không bao gồm khóa API hoặc URL điểm cuối. |
| `presetDeleteForever` | ko | K | Standard term, matches English button label. |  |
| `presetDeleteForever` | ja | K | Short label, matches 完全に削除 used for trash deletion elsewhere in ja. |  |
| `presetDeleteForever` | cn | K | Short conventional button label, matches English. |  |
| `presetDeleteForever` | zh-Hant | K | Short button label, matches English and 預設集 trash terms. |  |
| `presetDeleteForever` | de | K | short conventional label, matches English. |  |
| `presetDeleteForever` | es | K | Clear button label matching English. |  |
| `presetDeleteForever` | vi | K | Short label, conventional term, matches English. |  |
| `presetDeleteForeverConfirm` | ko | K | Matches English, keeps permanence and irreversibility. |  |
| `presetDeleteForeverConfirm` | ja | K | Matches English; 復元ポイント consistent with ja preset keep strings. |  |
| `presetDeleteForeverConfirm` | cn | K | Keeps permanence, restore points and irreversibility. |  |
| `presetDeleteForeverConfirm` | zh-Hant | K | Matches English, keeps permanence and restore-point consequence. |  |
| `presetDeleteForeverConfirm` | de | K | matches English, keeps permanence and restore points; quoting matches sibling presetTrashGone. |  |
| `presetDeleteForeverConfirm` | es | K | Matches English, keeps irreversibility, placeholder intact. |  |
| `presetDeleteForeverConfirm` | vi | K | Matches English; permanence and restore points kept. |  |
| `presetDeleteUnrecoverable` | ko | K | Matches English; accurate when no copy will be kept. |  |
| `presetDeleteUnrecoverable` | ja | K | Matches English and keeps the permanent-loss consequence. |  |
| `presetDeleteUnrecoverable` | cn | K | Matches English; permanent-loss consequence preserved. |  |
| `presetDeleteUnrecoverable` | zh-Hant | K | Matches English; permanent-loss force kept. |  |
| `presetDeleteUnrecoverable` | de | K | matches English; accurate when no copy can be kept. |  |
| `presetDeleteUnrecoverable` | es | K | Matches English; permanent-loss statement accurate on this path. |  |
| `presetDeleteUnrecoverable` | vi | K | Matches English, keeps permanent-loss consequence. |  |
| `presetDeletedDaysAgo` | ko | K | Korean has no plural split; 0 and n forms correct, signature kept. |  |
| `presetDeletedDaysAgo` | ja | K | Day count and zero form correct; Japanese needs no 1-day plural split. |  |
| `presetDeletedDaysAgo` | cn | K | Chinese has no plural split; 0 and n forms are correct and the function is intact. |  |
| `presetDeletedDaysAgo` | zh-Hant | K | Chinese needs no plural split; 0 and n forms are correct, signature intact. |  |
| `presetDeletedDaysAgo` | de | K | correct for 0, 1 and n days; interpolation intact. |  |
| `presetDeletedDaysAgo` | es | K | Handles 0, 1, n correctly with matching meaning. |  |
| `presetDeletedDaysAgo` | vi | K | Vietnamese has no plural split; 0 and n forms are correct. |  |
| `presetRecentlyDeleted` | ko | K | Matches English toggle label. |  |
| `presetRecentlyDeleted` | ja | K | Conventional toggle label, fits the control. |  |
| `presetRecentlyDeleted` | cn | K | Conventional section label, matches English. |  |
| `presetRecentlyDeleted` | zh-Hant | K | Conventional short label, matches English. |  |
| `presetRecentlyDeleted` | de | K | matches English, effective label. |  |
| `presetRecentlyDeleted` | es | K | Matches English toggle label. |  |
| `presetRecentlyDeleted` | vi | K | Matches English, conventional label. |  |
| `presetRecentlyDeletedEmpty` | ko | K | Matches English empty state. |  |
| `presetRecentlyDeletedEmpty` | ja | K | Matches English; empty state is accurate. |  |
| `presetRecentlyDeletedEmpty` | cn | K | Matches English empty state. |  |
| `presetRecentlyDeletedEmpty` | zh-Hant | K | Matches English; 預設集 consistent with locale. |  |
| `presetRecentlyDeletedEmpty` | de | K | matches English, effective empty state. |  |
| `presetRecentlyDeletedEmpty` | es | K | Matches English empty state. |  |
| `presetRecentlyDeletedEmpty` | vi | K | Matches English, correct empty-state wording. |  |
| `presetRecentlyDeletedHint` | ko | K | Matches unchanged English; purge-on-open timing is invisible to the reader and the retention fact is accurate. |  |
| `presetRecentlyDeletedHint` | ja | K | Faithful to English; automatic-removal implication is an English source issue shared by all locales. |  |
| `presetRecentlyDeletedHint` | cn | K | cn matches English as it stands; the automatic-removal claim is an English-source issue. |  |
| `presetRecentlyDeletedHint` | zh-Hant | K | Matches English; 30-day permanent removal is effectively true, purge timing nuance is minor English-side. |  |
| `presetRecentlyDeletedHint` | de | K | de matches unchanged English and the 30-day retention. English implies timed removal though purge runs only when the list opens; English-so... |  |
| `presetRecentlyDeletedHint` | es | K | Matches unchanged English; purge-on-open nuance is an English-source matter, not a locale fault. |  |
| `presetRecentlyDeletedHint` | vi | K | Faithful to English; the automatic-removal overclaim is an English-source issue. |  |
| `presetRestorePointConfirm` | ko | K | Matches English; {name} and {time} intact. |  |
| `presetRestorePointConfirm` | ja | K | Matches English; save-as-restore-point statement holds since failure aborts restore. |  |
| `presetRestorePointConfirm` | cn | K | Matches English; placeholders and save-as-restore-point consequence kept. |  |
| `presetRestorePointConfirm` | zh-Hant | K | Matches English; restore-point consequence kept, 還原 consistent. |  |
| `presetRestorePointConfirm` | de | K | matches English; claim holds because restore aborts if capture fails. |  |
| `presetRestorePointConfirm` | es | K | Matches English; placeholders intact; sentence holds as capture failure aborts restore. |  |
| `presetRestorePointConfirm` | vi | K | Matches English, placeholders intact. |  |
| `presetRestorePointDelete` | ko | K | Short conventional button label. |  |
| `presetRestorePointDelete` | ja | K | Short button label, matches 削除 convention. |  |
| `presetRestorePointDelete` | cn | K | Short conventional button label. |  |
| `presetRestorePointDelete` | zh-Hant | K | Short button label 刪除, matches English. |  |
| `presetRestorePointDelete` | de | K | short conventional button label. |  |
| `presetRestorePointDelete` | es | K | Short button label matching English. |  |
| `presetRestorePointDelete` | vi | K | Short conventional label. |  |
| `presetRestorePointDeleteConfirm` | ko | K | Matches English, keeps irreversibility. |  |
| `presetRestorePointDeleteConfirm` | ja | K | Matches English incl. irreversibility. |  |
| `presetRestorePointDeleteConfirm` | cn | K | Matches English, irreversibility kept. |  |
| `presetRestorePointDeleteConfirm` | zh-Hant | K | Matches English incl. irreversibility. |  |
| `presetRestorePointDeleteConfirm` | de | K | matches English, states irreversibility. |  |
| `presetRestorePointDeleteConfirm` | es | K | Matches English incl. irreversibility. |  |
| `presetRestorePointDeleteConfirm` | vi | K | Matches English, irreversibility kept. |  |
| `presetTrashEmptyConfirm` | ko | K | Matches English for count 1 and n; signature and interpolation intact. |  |
| `presetTrashEmptyConfirm` | ja | K | Single template valid for all counts in Japanese; interpolation exact, consequences kept. |  |
| `presetTrashEmptyConfirm` | cn | K | Single form is correct for 1 and n in Chinese; permanence and restore points preserved. |  |
| `presetTrashEmptyConfirm` | zh-Hant | K | Chinese needs no singular branch; count interpolation kept, consequence kept. |  |
| `presetTrashEmptyConfirm` | de | K | count 1 and n branches correct; matches English with permanence stated. |  |
| `presetTrashEmptyConfirm` | es | K | Singular and plural branches match English; interpolation intact. |  |
| `presetTrashEmptyConfirm` | vi | K | No plural split needed in Vietnamese; count and consequence preserved. |  |
| `promptDiff.statusRemoved` | ko | K | Short status label next to added/modified; fine for a diff. |  |
| `promptDiff.statusRemoved` | ja | K | Parallels sibling pills 追加/変更/変更なし; compact status label. |  |
| `promptDiff.statusRemoved` | cn | K | Status pill reads clearly; 已删除 is a common diff term and matches the cn Added/Modified style. |  |
| `promptDiff.statusRemoved` | zh-Hant | K | 已移除 pairs with 已新增 and 已修改 pills. |  |
| `promptDiff.statusRemoved` | de | K | diff status pill; 'Entfernt' fits and matches English. |  |
| `promptDiff.statusRemoved` | es | K | Short status pill; 'Eliminado' parallels other es removal terms and is understood as diff status. |  |
| `promptDiff.statusRemoved` | vi | K | 'Đã xóa' is an ordinary diff status and matches siblings' style. |  |
| `providerPermissionConsent` | ko | K | Matches English risk statement with hedge; {} intact. |  |
| `providerPermissionConsent` | ja | K | Matches English; プロバイダ consistent with ja provider term; {} intact. |  |
| `providerPermissionConsent` | cn | K | Matches English, '{}' kept once, risk stated as possibility. |  |
| `providerPermissionConsent` | zh-Hant | K | Matches English risk and question; {} kept; 供應商 consistent with locale. |  |
| `providerPermissionConsent` | de | K | matches English, Sie register, {} placeholder kept once. |  |
| `providerPermissionConsent` | es | K | Matches English; {} preserved once; risk hedged with 'podría'. |  |
| `providerPermissionConsent` | vi | K | Matches English, {} preserved, risk hedged with 'có thể'. |  |
| `realmNewListingConfirm` | ko | K | Matches English, both consequences preserved. |  |
| `realmNewListingConfirm` | ja | K | Matches English and consequence; 出品 leans toward sale but is understandable, so taste-level only. |  |
| `realmNewListingConfirm` | cn | K | Matches English; new-listing consequence and alternative kept. |  |
| `realmNewListingConfirm` | zh-Hant | K | Matches English, keeps new-listing consequence and question. |  |
| `realmNewListingConfirm` | de | K | matches English, Sie register consistent. |  |
| `realmNewListingConfirm` | es | K | Matches English meaning, consequence and Continue prompt. |  |
| `realmNewListingConfirm` | vi | K | Matches English, new-listing consequence and remedy kept. |  |
| `remove` | ko | K | Generic label; 삭제 suits the many object types and matches removeConfirm wording. |  |
| `remove` | ja | K | 削除 is the consistent ja term across 40+ sites and fits all objects. |  |
| `remove` | cn | K | Generic label; 删除 suits the many objects and matches cn removeConfirm and removeCharacter. |  |
| `remove` | zh-Hant | K | 移除 is the locale's generic remove term across many controls. |  |
| `remove` | de | K | generic label shared by 40+ sites; 'Entfernen' suits all. |  |
| `remove` | es | K | Generic label 'Eliminar' suits shared uses and matches es delete/remove terminology. |  |
| `remove` | vi | A | Wrong term: 'Di dời' means relocate; generic remove elsewhere in vi is 'Xóa'. | Di dời -> Xóa |
| `removeCharacter` | ko | K | Consistent verb 삭제 with removeConfirm; matches English. |  |
| `removeCharacter` | ja | K | Short button label consistent with 削除 usage; matches English. |  |
| `removeCharacter` | cn | K | Short button label matches English and sibling removeGroup. |  |
| `removeCharacter` | zh-Hant | K | Matches English; 移除 consistent with generic remove. |  |
| `removeCharacter` | de | K | matches English button label. |  |
| `removeCharacter` | es | K | Matches English; term consistent with removeConfirm; title case left untouched (not otherwise changing). |  |
| `removeCharacter` | vi | A | Wrong term: 'ký tự' means text character; vi uses 'nhân vật' for a character. | Xóa ký tự -> Xóa nhân vật |
| `removeCharacterWhileWorking` | ko | K | Matches English advisory including 'may still finish'. |  |
| `removeCharacterWhileWorking` | ja | K | Matches English incl. may-still-finish hedge. |  |
| `removeCharacterWhileWorking` | cn | K | Preserves the stop and may-still-finish distinction. |  |
| `removeCharacterWhileWorking` | zh-Hant | K | Matches English incl. 'may still finish' hedge. |  |
| `removeCharacterWhileWorking` | de | K | matches English, keeps the already-running-step caveat. |  |
| `removeCharacterWhileWorking` | es | K | Matches English incl. caveat that a running step may finish. |  |
| `removeCharacterWhileWorking` | vi | K | Matches English, hedge about running step kept. |  |
| `removeChat` | ko | K | Matches English question. |  |
| `removeChat` | ja | K | Matches English; message is the deleted object. |  |
| `removeChat` | cn | K | Matches English; 移除 agrees with removeMessageQuestion in the same flow. |  |
| `removeChat` | zh-Hant | K | Matches English; 移除 and 訊息 consistent. |  |
| `removeChat` | de | K | matches English question. |  |
| `removeChat` | es | K | Matches English; question is about a single message. |  |
| `removeChat` | vi | K | Matches English; message object correct. |  |
| `removeChatWhileWorking` | ko | K | Matches English advisory. |  |
| `removeChatWhileWorking` | ja | K | Matches English incl. hedge. |  |
| `removeChatWhileWorking` | cn | K | Preserves the stop and may-still-finish distinction. |  |
| `removeChatWhileWorking` | zh-Hant | K | Matches English incl. hedge; 對話 fits chat object. |  |
| `removeChatWhileWorking` | de | K | matches English, keeps the already-running-step caveat. |  |
| `removeChatWhileWorking` | es | K | Matches English incl. caveat. |  |
| `removeChatWhileWorking` | vi | K | Matches English, hedge kept. |  |
| `removeConfirm` | ko | K | Ends with colon-space so appended name flows; matches English. English is generic for Trash vs permanent. |  |
| `removeConfirm` | ja | K | Name is concatenated; trailing full-width colon plus space reads cleanly before it. Matches English. |  |
| `removeConfirm` | cn | K | Prefix ends with colon so the appended name follows cleanly; matches English. |  |
| `removeConfirm` | zh-Hant | K | Prefix ends with full-width colon so name concatenates cleanly; matches English. |  |
| `removeConfirm` | de | K | works as concatenation prefix ending in colon-space; Sie register; meaning matches English. |  |
| `removeConfirm` | es | K | Prefix ends with colon and space so name concatenates cleanly; matches English. |  |
| `removeConfirm` | vi | A | Name is concatenated directly (characters.ts:1402); en and sibling locales end with a trailing space, vi lacks it. Exactly one trailing spa... | Bạn có thực sự muốn xóa: -> Bạn có thực sự muốn xóa:  |
| `removeConfirm2` | ko | K | Matches English emphasis; trailing colon-space preserved. |  |
| `removeConfirm2` | ja | K | Matches English emphasis; second confirm before permanent delete. |  |
| `removeConfirm2` | cn | A | Broken markup: ask dialog renders msg as plain text (displayAlertText), so **真的** shows literal asterisks; en and zh-Hant have none. | 你**真的**确定要删除： -> 你真的确定要删除： |
| `removeConfirm2` | zh-Hant | K | Matches English emphasis; colon prefix for name concatenation kept. |  |
| `removeConfirm2` | es | K | Escalated second confirm matching English emphasis; trailing colon and space kept. |  |
| `removeConfirm2` | vi | A | Inconsistent term 'loại bỏ' versus 'xóa', and missing trailing space before the appended name. | Bạn có THỰC SỰ muốn loại bỏ: -> Bạn có THỰC SỰ muốn xóa:  |
| `removeGroup` | ko | K | Matches English and removeCharacter wording. |  |
| `removeGroup` | ja | K | Matches removeCharacter label style. |  |
| `removeGroup` | cn | K | Short button label, matches English and removeCharacter. |  |
| `removeGroup` | zh-Hant | A | Inconsistent term: same button as removeCharacter (移除角色) but uses 刪除; align to 移除. | 刪除群組 -> 移除群組 |
| `removeGroup` | de | K | matches English button label. |  |
| `removeGroup` | es | K | Matches English and removeCharacter wording. |  |
| `removeGroup` | vi | K | Matches English, correct object term. |  |
| `removeIconsMode` | ko | K | Short aria label matching English. |  |
| `removeIconsMode` | ja | K | Accessible mode-toggle name matching English. |  |
| `removeIconsMode` | cn | K | Accessible name of a mode toggle; matches English. |  |
| `removeIconsMode` | zh-Hant | K | Matches English; 圖示 is the locale's icon term. |  |
| `removeIconsMode` | de | K | matches English toggle aria-label. |  |
| `removeIconsMode` | es | K | Matches English toggle label; 'Quitar' fits icon removal. |  |
| `removeIconsMode` | vi | K | Matches English; Gỡ fits icon removal. |  |
| `removeIncompleteResponse` | ko | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): 불완전 문장 제거 |
| `removeIncompleteResponse` | ja | K | Label matches English 'Incomplete Sentences'; accurate to punctuation trimming. |  |
| `removeIncompleteResponse` | cn | K | Matches English; 句子 is correct for the sentence-trim behavior. |  |
| `removeIncompleteResponse` | zh-Hant | K | Matches English label and the adjacent settings-shell wording. |  |
| `removeIncompleteResponse` | de | K | matches English setting label. |  |
| `removeIncompleteResponse` | es | K | Matches English setting label and sentence-level trimming. |  |
| `removeIncompleteResponse` | vi | K | Matches English setting label. |  |
| `removeMessageQuestion` | ko | K | Matches English choice question. |  |
| `removeMessageQuestion` | ja | K | Matches English and the three options. |  |
| `removeMessageQuestion` | cn | K | Matches English; both choices and scope are clear. |  |
| `removeMessageQuestion` | zh-Hant | K | Matches English question and the two option labels. |  |
| `removeMessageQuestion` | de | K | matches English question and its two options. |  |
| `removeMessageQuestion` | es | K | Matches English question and options. |  |
| `removeMessageQuestion` | vi | K | Matches English, both options clear. |  |
| `removeOnlyThisMessage` | ko | K | Matches English option. |  |
| `removeOnlyThisMessage` | ja | K | Matches English option label. |  |
| `removeOnlyThisMessage` | cn | K | Matches English option label. |  |
| `removeOnlyThisMessage` | zh-Hant | K | Short option, matches English. |  |
| `removeOnlyThisMessage` | de | K | matches English option label. |  |
| `removeOnlyThisMessage` | es | K | Matches English option label. |  |
| `removeOnlyThisMessage` | vi | K | Matches English option label. |  |
| `removePunctuationHypa` | ko | K | Matches English label; 장기기억 consistent with memory terms. |  |
| `removePunctuationHypa` | ja | K | Matches English; メモリ is the ja memory term used throughout. |  |
| `removePunctuationHypa` | cn | R | Settings label (class E6, not part of this round); it entered the class only through a letter sequence in its key. The proposed text is rec... | proposed (not applied): 移除记忆中的标点符号 |
| `removePunctuationHypa` | zh-Hant | K | Label matches English and help text uses same 移除/標點符號 terms. |  |
| `removePunctuationHypa` | de | K | matches English setting label; understandable in context. |  |
| `removePunctuationHypa` | es | K | Matches English setting label; term 'Memoria' consistent. |  |
| `removePunctuationHypa` | vi | K | Compact label understandable and consistent with help text 'bộ nhớ'; rewrite would be taste. |  |
| `removeThisAndFollowingMessages` | ko | K | Matches English option and delete-from-here label. |  |
| `removeThisAndFollowingMessages` | ja | K | Matches English option label and the MessageMeta action. |  |
| `removeThisAndFollowingMessages` | cn | K | Matches English option label and the delete-after action label. |  |
| `removeThisAndFollowingMessages` | zh-Hant | K | Matches English and sibling option wording. |  |
| `removeThisAndFollowingMessages` | de | K | matches English option label. |  |
| `removeThisAndFollowingMessages` | es | K | Matches English option label. |  |
| `removeThisAndFollowingMessages` | vi | K | Matches English option label. |  |
| `replacerPermissionConsent` | ko | K | Matches English risk statement with hedge; {} intact. |  |
| `replacerPermissionConsent` | ja | K | Matches English risk statement; {} intact. |  |
| `replacerPermissionConsent` | cn | K | Matches English, '{}' kept once, risk stated as possibility. |  |
| `replacerPermissionConsent` | zh-Hant | K | Matches English risk and question; {} kept. |  |
| `replacerPermissionConsent` | de | K | matches English, Sie register, {} placeholder kept once. |  |
| `replacerPermissionConsent` | es | K | Matches English; {} preserved once; risk hedged with 'podría'. |  |
| `replacerPermissionConsent` | vi | K | Matches English, {} preserved, risk hedged. |  |
| `resetSupaMemoryConfirm` | ko | K | Matches English, keeps irreversibility; 수파메모리 matches ko term in neighbouring keys and the button label. |  |
| `resetSupaMemoryConfirm` | ja | K | Matches English, keeps the cannot-undo consequence; register and punctuation consistent. |  |
| `resetSupaMemoryConfirm` | cn | K | Matches English, keeps irreversibility, term SupaMemory preserved, register consistent. |  |
| `resetSupaMemoryConfirm` | zh-Hant | K | Matches English, keeps irreversibility; terms consistent. |  |
| `resetSupaMemoryConfirm` | de | K | Matches English, keeps the cannot-be-undone consequence, formal register and consistent SupaMemory term. |  |
| `resetSupaMemoryConfirm` | es | K | Matches English, keeps irreversibility; SupaMemoria matches the resetSupaMemory label and SuperMemory label in es. |  |
| `resetSupaMemoryConfirm` | vi | K | Matches English and the adjacent vi labels SupaBộ Nhớ / Đặt lại dữ liệu SupaBộ Nhớ; fixing the brand split belongs to label keys outside th... |  |
| `restoreLeftOutConfirm` | ko | K | Keeps omitted-parts list and replacement consequence; matches English and call-site guarantees. |  |
| `restoreLeftOutConfirm` | ja | K | Faithful: names omitted parts, states current data is replaced, interpolation intact. |  |
| `restoreLeftOutConfirm` | cn | K | Matches English; names omitted items and replacement consequence; interpolations intact. |  |
| `restoreLeftOutConfirm` | zh-Hant | K | Faithful, keeps left-out list and replacement consequence; uses 還原 consistently. |  |
| `restoreLeftOutConfirm` | de | K | Matches English; names omitted parts and that current data is replaced; Sie register. |  |
| `restoreLeftOutConfirm` | es | K | Matches English incl. omitted list and replacement consequence; respaldo/tú register consistent. |  |
| `restoreLeftOutConfirm` | vi | K | Matches English, keeps omitted list and replacement consequence, interpolation intact. |  |
| `restoreNoLockWarningConfirm` | ko | K | Full warning force preserved, possibility not certainty; matches English. |  |
| `restoreNoLockWarningConfirm` | ja | K | Keeps possibility-not-certainty of overwrite, remedy and full consequence; matches English. |  |
| `restoreNoLockWarningConfirm` | cn | K | Full risk and remedy preserved, possibility not certainty; matches English. |  |
| `restoreNoLockWarningConfirm` | zh-Hant | K | Locale splits 復原/還原 (170/188); neighbouring restore* bin-restore keys use 復原. Term swap is taste and would split the block. |  |
| `restoreNoLockWarningConfirm` | de | K | Faithful to English, keeps the overwrite risk and remedy; Sie register. |  |
| `restoreNoLockWarningConfirm` | es | K | Faithful, keeps the possible-overwrite distinction and remedy; tú register consistent. |  |
| `restoreNoLockWarningConfirm` | vi | K | Faithful to English, preserves the possible-overwrite consequence and remedy; 'tab' used consistently. |  |
| `restoreOpenedBackupConfirm` | ko | K | Matches English; name interpolation and replace-all consequence intact. |  |
| `restoreOpenedBackupConfirm` | ja | K | Matches English, keeps all-data-replaced consequence. |  |
| `restoreOpenedBackupConfirm` | cn | K | Matches English, short and effective, interpolation intact. |  |
| `restoreOpenedBackupConfirm` | zh-Hant | K | Matches English, interpolation intact. |  |
| `restoreOpenedBackupConfirm` | de | K | Matches English including the replace-all-data consequence. |  |
| `restoreOpenedBackupConfirm` | es | K | Matches English, interpolation intact, states replacement of all current data. |  |
| `restoreOpenedBackupConfirm` | vi | K | Matches English; states replacement of all current data. |  |
| `restoreOversizedAssetsConfirm` | ko | K | Matches English; 에셋 is the established ko term; count, limit and omitted-list tail preserved. |  |
| `restoreOversizedAssetsConfirm` | ja | K | Matches English; count, names list and missing-in-character consequence preserved; no plural needed in Japanese. |  |
| `restoreOversizedAssetsConfirm` | cn | K | Matches English; count, limit, missing-asset consequence and list suffix preserved; no plural form needed in Chinese. |  |
| `restoreOversizedAssetsConfirm` | zh-Hant | K | Sits in a 復原 block (restoreWriteFailed, restoreOpenedBackupConfirm); both terms are established in the locale, so the swap is taste only. |  |
| `restoreOversizedAssetsConfirm` | de | K | Singular/plural agreement correct for count 1 and many; consequence and list suffix preserved. |  |
| `restoreOversizedAssetsConfirm` | es | K | Singular/plural branches correct for 1 and N, limit, missing-asset consequence and truncation preserved. |  |
| `restoreOversizedAssetsConfirm` | vi | K | Matches English; Vietnamese has no plural inflection, count and list truncation preserved. |  |
| `restoreOversizedInlaysConfirm` | ko | K | Matches English with 인레이 term; limit, missing-display consequence and list tail intact. |  |
| `restoreOversizedInlaysConfirm` | ja | K | Matches English; inlay kinds, limit and missing consequence preserved. |  |
| `restoreOversizedInlaysConfirm` | cn | K | Matches English; inlay term consistent with sibling keys; interpolations intact. |  |
| `restoreOversizedInlaysConfirm` | zh-Hant | K | Adjacent restore* keys use 復原; 還原 would split the block. Locale uses both terms, no wrong term for the UI object. |  |
| `restoreOversizedInlaysConfirm` | de | K | Singular/plural agreement correct; matches English and keeps the missing-item consequence. |  |
| `restoreOversizedInlaysConfirm` | es | K | Plural branches and consequence faithful; inlay term kept as in the other es strings. |  |
| `restoreOversizedInlaysConfirm` | vi | K | Matches English; count, limit and truncation intact. |  |
| `restoreOversizedWithInlaysConfirm` | ko | A | New English drops the MB number; ko must say the size limit without it. Signature, plural-free counts and lists kept. | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '이 백업에는 이 서버가 에셋 또는 인레이 하나당 받을 수 있는 ${Math.fl... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | ja | A | New English drops the MB figure (single limit not valid for both); ja must drop it too. Signature kept. | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '${assetCount}件のアセットファイルおよび${inlayCount}件のインレ... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | cn | A | English no longer states the numeric limit; locale must drop the MB figure. limitBytes stays in the signature, unused. | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '此备份中有 ${assetCount} 个资源文件和 ${inlayCount} 个内嵌... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | zh-Hant | A | New English drops the numeric limit; remove the MB figure, keep signature and all other interpolations. | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '此備份中有 ${assetCount} 個資源檔案和 ${inlayCount} 個內嵌... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | de | A | New English drops the MB figure; de must no longer state a number. Signature and all interpolations kept. | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '${assetCount === 1 ? '1 Asset-Datei' : '${as... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | es | A | New English drops the numeric limit; locale must say 'the size this server accepts'. Interpolation of limitBytes removed from text, paramet... | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => '${assetCount === 1 ? '1 archivo de recursos'... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `restoreOversizedWithInlaysConfirm` | vi | A | New English drops the MB figure (single inlay limit was wrong for assets); vi must say 'the size the server accepts'. limitBytes stays in s... | (assetCount, assetNames, inlayCount, inlayNames, limitBytes) => 'Bản sao lưu này có ${assetCount} tệp tài ngu... -> (assetCount: number, assetNames: string[], inlayCount: number, inlayNames: string[], limitBytes: number) =>  ... |
| `rtbExportConfirm` | ko | K | Matches English; format limit and .bin alternative preserved; interpolation exact. |  |
| `rtbExportConfirm` | ja | K | Matches English; ${bin} kept, the only-RisuTanium-can-restore limit and alternative preserved. |  |
| `rtbExportConfirm` | cn | K | Matches English, bin interpolation kept, curly quotes consistent with cn neighbours. |  |
| `rtbExportConfirm` | zh-Hant | K | Matches English, quotes and interpolation intact. |  |
| `rtbExportConfirm` | de | K | Matches English; formal register and ${bin} preserved. |  |
| `rtbExportConfirm` | es | K | Matches English; bin interpolation inside straight quotes intact. |  |
| `rtbExportConfirm` | vi | K | Matches English; interpolation and quotes preserved, register consistent. |  |
| `rtbExportConversationsConfirm` | ko | K | Matches English: count, names, remainder and stays-on-device outcome preserved. |  |
| `rtbExportConversationsConfirm` | ja | K | Matches English; count, names, overflow and stays-on-device outcome preserved. |  |
| `rtbExportConversationsConfirm` | cn | K | Matches English; count, list, remainder and stays-on-device outcome preserved. |  |
| `rtbExportConversationsConfirm` | zh-Hant | K | Faithful: left-out count, names and stays-on-device outcome preserved. |  |
| `rtbExportConversationsConfirm` | de | A | Broken agreement: for count 1 the shared 'konnten' stays plural after 'Unterhaltung'. Move konnte/konnten into branches, as settingsShellDa... | (count, names) => 'Dieses Backup lässt ${count === 1 ? '1 gespeicherte Dienstprogramm- oder Hybrid-Unterhaltu... -> (count: number, names: string[]) =>         'Dieses Backup lässt ${count === 1 ? '1 gespeicherte Dienstprogra... |
| `rtbExportConversationsConfirm` | es | K | Count forms correct for 1 and N, names list and stays-on-device outcome preserved. |  |
| `rtbExportConversationsConfirm` | vi | K | Matches English; tiện ích/kết hợp terms agree with settingsShellDataLeaveOutConversations strings in vi. |  |
| `rtbRestoreSettingsConfirm` | ko | A | New English: reload happens once settings are saved, not unconditionally; ko ending must say so. | (fields, presets, memoryPresets, translatorPresets, dropped) => '이 백업의 설정을 복원할까요? 설정 ${fields}개, 봇 프리셋 ${pres... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | ja | A | New English: reload happens once settings are saved; ja still says unconditional 'afterwards'. | (fields, presets, memoryPresets, translatorPresets, dropped) => 'このバックアップの設定を復元しますか？設定 ${fields} 件、ボットプリセット $... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | cn | A | New English ties reload to settings being saved; only the final sentence changes. | (fields, presets, memoryPresets, translatorPresets, dropped) => '要还原此备份中的设置吗？${fields} 项设置、${presets} 个机器人预设、... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | zh-Hant | A | New English ties reload to settings being saved; current text promises reload unconditionally. | (fields, presets, memoryPresets, translatorPresets, dropped) => '要還原此備份中的設定嗎？${fields} 項設定、${presets} 個機器人預設集... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | de | A | New English makes the reload conditional on saving the settings; de still promises an unconditional reload. | (fields, presets, memoryPresets, translatorPresets, dropped) => 'Die Einstellungen in diesem Backup wiederher... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | es | A | New English ties reload to settings being saved; current 'Después la aplicación se recarga' still promises an unconditional reload. | (fields, presets, memoryPresets, translatorPresets, dropped) => '¿Restaurar los ajustes de este respaldo? Se ... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreSettingsConfirm` | vi | A | New English: reload happens once settings are saved, not unconditionally; vi 'Sau đó ứng dụng sẽ tải lại' must follow. | (fields, presets, memoryPresets, translatorPresets, dropped) => 'Khôi phục cài đặt trong bản sao lưu này? ${f... -> (fields: number, presets: number, memoryPresets: number, translatorPresets: number, dropped: number) =>      ... |
| `rtbRestoreTargetNewerConfirm` | ko | K | Matches English; time, device and older-replaces-current consequence plus kept-versions note preserved. |  |
| `rtbRestoreTargetNewerConfirm` | ja | K | Matches English; times, device, older-replaces-current and kept-versions consequence preserved. |  |
| `rtbRestoreTargetNewerConfirm` | cn | K | Matches English; times, device and the replacement and retention consequences preserved. |  |
| `rtbRestoreTargetNewerConfirm` | zh-Hant | K | Faithful, keeps replace and kept-in-earlier-versions consequences. |  |
| `rtbRestoreTargetNewerConfirm` | de | K | Matches English, keeps replacement and restore-point retention consequences; Sie register. |  |
| `rtbRestoreTargetNewerConfirm` | es | K | Faithful, keeps older-replaces-newer consequence and the earlier-versions retention; exportedAt branch intact. |  |
| `rtbRestoreTargetNewerConfirm` | vi | K | Matches English, keeps replacement and retention consequences and optional clause. |  |
| `rtbRestoreUncreatableConfirm` | ko | K | Matches English; skipped-files consequence and list tail intact. |  |
| `rtbRestoreUncreatableConfirm` | ja | K | Matches English; count, names list, missing consequence and choice preserved. |  |
| `rtbRestoreUncreatableConfirm` | cn | K | Matches English; count, missing consequence and list suffix preserved. |  |
| `rtbRestoreUncreatableConfirm` | zh-Hant | K | Matches English; 還原 consistent. |  |
| `rtbRestoreUncreatableConfirm` | de | K | Grammatically correct for both counts and matches English; the redundant 'sie'/'sie' ternary is harmless. |  |
| `rtbRestoreUncreatableConfirm` | es | K | Plural branches correct; consequence and truncation preserved. |  |
| `rtbRestoreUncreatableConfirm` | vi | K | Matches English; count and truncation intact. |  |
| `savingStoppedUnconfirmedMessage` | ko | K | Matches English; 'may be lost' keeps uncertainty. Reason 'unconfirmed' may be unreachable now, but a call site exists. |  |
| `savingStoppedUnconfirmedMessage` | ja | K | Matches English; keeps possible-loss wording and reload remedy. Reason 'unconfirmed' may be unreachable, but a call site exists. |  |
| `savingStoppedUnconfirmedMessage` | cn | K | Matches English; keeps possible loss, remedy and uncertainty. Reason 'unconfirmed' may be unreachable now. |  |
| `savingStoppedUnconfirmedMessage` | zh-Hant | K | Matches English, keeps possible-loss hedge and remedy. |  |
| `savingStoppedUnconfirmedMessage` | de | K | Matches English; keeps 'may be lost' uncertainty and remedy. Tracer found no non-test code that sets this reason. |  |
| `savingStoppedUnconfirmedMessage` | es | K | Matches English, keeps uncertainty ('podrían perderse') and the reload remedy. |  |
| `savingStoppedUnconfirmedMessage` | vi | K | Matches English, keeps possible-loss hedge and reload remedy. Call site may be unreachable but key is referenced. |  |
| `sendChatConsent` | ko | K | Matches English; {} placeholder kept, consent consequence (triggers AI responses) preserved. |  |
| `sendChatConsent` | ja | K | Matches English; {} placeholder kept, consent question and AI-response consequence preserved. |  |
| `sendChatConsent` | cn | K | Matches English, {} placeholder kept once, consequence stated. |  |
| `sendChatConsent` | zh-Hant | K | 對話訊息 is the locale's majority term (7 vs 5) and neighbouring plugin consents use 對話; swap is taste only. |  |
| `sendChatConsent` | de | K | Matches English, {} placeholder preserved, formal consent wording. |  |
| `sendChatConsent` | es | K | Matches English, {} placeholder kept once, consent consequence retained. |  |
| `sendChatConsent` | vi | K | Matches English, {} placeholder kept, consistent register. |  |
| `settingsPage.deleteButton` | ko | K | Short conventional label 삭제, consistent with other ko Delete buttons. |  |
| `settingsPage.deleteButton` | ja | K | Standard short label, consistent with other 削除 buttons. |  |
| `settingsPage.deleteButton` | cn | K | Standard term, matches English, short button label. |  |
| `settingsPage.deleteButton` | zh-Hant | K | Standard label, matches English. |  |
| `settingsPage.deleteButton` | de | K | Conventional button label 'Löschen', consistent with other delete labels. |  |
| `settingsPage.deleteButton` | es | K | Eliminar is the es term used for Delete across the file. |  |
| `settingsPage.deleteButton` | vi | K | Conventional short label, consistent with Xóa elsewhere. |  |
| `settingsPage.oobaVersionWarning` | ko | K | Effective instruction; ko says 1.7 이상 (at least), resolving English ambiguity plausibly. |  |
| `settingsPage.oobaVersionWarning` | ja | K | Faithful to English; 以降 resolves the 'over 1.7' ambiguity inclusively, flagged for English owner. URL and quotes intact. |  |
| `settingsPage.oobaVersionWarning` | cn | K | Matches English; URL and quoted model name intact. |  |
| `settingsPage.oobaVersionWarning` | zh-Hant | K | Faithful, URL and quotes intact; 'over 1.7' ambiguity is English. |  |
| `settingsPage.oobaVersionWarning` | de | K | Faithful; 'ab Version 1.7' follows ko/ja/cn inclusive reading, Sie register, URL preserved. English 'over 1.7' is ambiguous. |  |
| `settingsPage.oobaVersionWarning` | es | K | Faithful to English including its 'over 1.7' ambiguity; URL and quotes intact. |  |
| `settingsPage.oobaVersionWarning` | vi | K | Matches English; uses 'mô hình' correctly, URL intact. |  |
| `settingsPage.warning` | ko | K | Conventional label 경고 fits aria-label and headings. |  |
| `settingsPage.warning` | ja | K | Standard label usable as heading and aria-label. |  |
| `settingsPage.warning` | cn | K | Standard label, matches English. |  |
| `settingsPage.warning` | zh-Hant | K | Standard label, matches English. |  |
| `settingsPage.warning` | de | K | Short label 'Warnung', effective as heading and aria-label. |  |
| `settingsPage.warning` | es | K | Short label; Advertencia matches the Warning term used in es. |  |
| `settingsPage.warning` | vi | K | Short conventional label fits all three uses. |  |
| `settingsShellDataEncryptWarning` | ko | K | Matches English; no-recovery consequence at full force. |  |
| `settingsShellDataEncryptWarning` | ja | K | Matches English; irrecoverability consequence at full force. |  |
| `settingsShellDataEncryptWarning` | cn | K | Matches English; irrecoverability preserved in full force. |  |
| `settingsShellDataEncryptWarning` | zh-Hant | K | Matches English, keeps no-recovery consequence. |  |
| `settingsShellDataEncryptWarning` | de | K | Matches English and keeps the no-recovery consequence; Sie register. |  |
| `settingsShellDataEncryptWarning` | es | K | Faithful, keeps the no-recovery consequence. |  |
| `settingsShellDataEncryptWarning` | vi | K | Matches English, keeps no-recovery consequence at full force. |  |
| `settingsShellHkActions.remove` | ko | K | Same string reused in conflict/swap text; 메시지 삭제 is correct for the shortcut that starts the delete flow. |  |
| `settingsShellHkActions.remove` | ja | K | Same label also quoted in conflict texts; reads correctly as a trigger name. |  |
| `settingsShellHkActions.remove` | cn | K | Same label, also quoted in conflict text; fits as a trigger name and matches English. |  |
| `settingsShellHkActions.remove` | zh-Hant | K | Same key; label reused in conflict text, still accurate. |  |
| `settingsShellHkActions.remove` | de | K | Same label for the same key; works as a quoted action name in the conflict texts. |  |
| `settingsShellHkActions.remove` | es | K | Same string; label names the trigger, matches English, reused quoted in conflict texts without conflict. |  |
| `settingsShellHkActions.remove` | vi | K | Same label reused in conflict text; trigger name, wording stays fitting. |  |
| `settingsShellHkUndone` | ko | K | Matches English; success-only toast; 해요 register consistent with other settings-shell strings. |  |
| `settingsShellHkUndone` | ja | K | Matches English; fits both hotkey and slot undo uses. |  |
| `settingsShellHkUndone` | cn | K | Matches English; 快捷键 consistent, 撤销 fits undo toast. |  |
| `settingsShellHkUndone` | zh-Hant | K | Matches English; 復原 as undo consistent with neighbors HkUndoRefused/Failed. |  |
| `settingsShellHkUndone` | de | K | Matches English; 'Tastenkürzel' is the term used for shortcuts in this locale (settingsShellPageShortcuts). |  |
| `settingsShellHkUndone` | es | K | Matches English; atajo is the es term for shortcut. |  |
| `settingsShellHkUndone` | vi | K | Matches English; phím tắt term consistent. |  |
| `settingsShellInputConfirm` | ko | K | Matches English heading; short and conventional. English heading is vague for its four rows. |  |
| `settingsShellInputConfirm` | ja | K | Matches English heading; vagueness is an English issue. |  |
| `settingsShellInputConfirm` | cn | K | Matches English heading; short and conventional. |  |
| `settingsShellInputConfirm` | zh-Hant | K | Matches English heading. |  |
| `settingsShellInputConfirm` | de | K | Faithful to English heading; vagueness is an English-source matter. |  |
| `settingsShellInputConfirm` | es | K | Matches English heading; the vagueness is in the English source. |  |
| `settingsShellInputConfirm` | vi | K | Matches English heading; vagueness originates in English. |  |
| `settingsShellInputInstantRemove` | ko | K | Accurate toggle label matching English and the choice dialog behavior. |  |
| `settingsShellInputInstantRemove` | ja | K | Accurately conveys asking the deletion scope; matches the English toggle. |  |
| `settingsShellInputInstantRemove` | cn | K | Matches English label and the toggle's behavior. |  |
| `settingsShellInputInstantRemove` | zh-Hant | K | Matches English label. |  |
| `settingsShellInputInstantRemove` | de | K | Accurate toggle label matching English. |  |
| `settingsShellInputInstantRemove` | es | K | Matches English toggle label and the hint beneath. |  |
| `settingsShellInputInstantRemove` | vi | K | Matches English label and the hint beneath; understandable. |  |
| `settingsShellInputInstantRemoveHint` | ko | K | Matches English and describes the on-state choice accurately; register consistent. |  |
| `settingsShellInputInstantRemoveHint` | ja | K | Matches English hint and the two choices; polite register consistent. |  |
| `settingsShellInputInstantRemoveHint` | cn | K | Matches English and describes the toggle accurately. |  |
| `settingsShellInputInstantRemoveHint` | zh-Hant | K | Faithful to English, both choices preserved. |  |
| `settingsShellInputInstantRemoveHint` | de | K | Matches English and the toggle behavior. |  |
| `settingsShellInputInstantRemoveHint` | es | K | Faithful to English and to the toggle behavior. |  |
| `settingsShellInputInstantRemoveHint` | vi | K | Faithful to English and accurate for the toggle. |  |
| `settingsShellInputIrisDeleteAll` | ko | K | Matches English action name; a separate confirm states irreversibility. |  |
| `settingsShellInputIrisDeleteAll` | ja | K | Matches English action label; the confirm dialog carries the consequence. |  |
| `settingsShellInputIrisDeleteAll` | cn | K | Matches English; confirm dialog carries the irreversibility. |  |
| `settingsShellInputIrisDeleteAll` | zh-Hant | K | Matches English; confirm dialog carries the consequence. |  |
| `settingsShellInputIrisDeleteAll` | de | K | Button label matches English; 'Unterhaltungen' consistent with neighboring keys. |  |
| `settingsShellInputIrisDeleteAll` | es | K | Matches English action name; conversaciones consistent. |  |
| `settingsShellInputIrisDeleteAll` | vi | K | Matches English action label; term cuộc trò chuyện consistent. |  |
| `settingsShellInputSwipe` | ko | K | Matches English label; conventional wording for the toggle, hint carries detail. |  |
| `settingsShellInputSwipe` | ja | K | Matches English label; a short label that is acceptable, nuance lives in the hint. |  |
| `settingsShellInputSwipe` | cn | K | Matches English label; any imprecision is in the English source. |  |
| `settingsShellInputSwipe` | zh-Hant | K | Faithful to English label. |  |
| `settingsShellInputSwipe` | de | K | Faithful to English label; the label is acceptable for the newest reply. |  |
| `settingsShellInputSwipe` | es | K | Short label matching English; the gesture-scope imprecision is in the English. |  |
| `settingsShellInputSwipe` | vi | K | Matches English label; shortfall about browsing alternatives is an English issue. |  |
| `settingsShellInputSwipeHint` | ko | A | New English adds browsing alternatives before making a new reply; ko only says regenerate. | 답을 옆으로 밀어 다시 만들어요 -> 답을 옆으로 밀어 다른 답을 보거나 새로 만들어요 |
| `settingsShellInputSwipeHint` | ja | A | Follows new English (browse alternatives or make new); ja omitted browsing. Adopt verifiers' 表示する since 切り替える is ungrammatical here. | 返信を横にスワイプして新しい返信を作ります -> 返信を横にスワイプして、別の返信を表示するか新しい返信を作ります |
| `settingsShellInputSwipeHint` | cn | A | New English adds browsing alternatives; locale must say both. | 将回复向两侧滑动即可生成新的回复 -> 将回复向两侧滑动即可浏览其他回复或生成新的回复 |
| `settingsShellInputSwipeHint` | zh-Hant | A | New English adds browsing alternatives; current text says only that a swipe generates a new reply. | 將回覆向側邊滑動即可生成新的回覆 -> 將回覆向側邊滑動即可瀏覽其他版本或生成新的回覆 |
| `settingsShellInputSwipeHint` | de | A | New English adds browsing alternatives; de must say it. English changed, so the string is written in Sie, the file's majority register (Gat... | Wische seitlich über eine Antwort, um eine neue zu erzeugen -> Wischen Sie seitlich über eine Antwort, um Alternativen durchzublättern oder eine neue zu erzeugen |
| `settingsShellInputSwipeHint` | es | A | New English adds browsing alternatives; current text says only 'crear otra'. Matches new meaning, tú register kept. | Desliza una respuesta hacia un lado para crear otra -> Desliza una respuesta hacia un lado para ver alternativas o crear otra |
| `settingsShellInputSwipeHint` | vi | A | New English adds browsing alternatives; vi only says it creates a new reply, so it must now say both. | Vuốt ngang một câu trả lời để tạo câu mới -> Vuốt ngang một câu trả lời để duyệt các phương án khác hoặc tạo câu mới |
| `settingsShellModesConfirmBody` | ko | K | Matches English consequences (modes shown, hide-unused off); quote escapes and interpolation intact; ko has no number agreement problem. |  |
| `settingsShellModesConfirmBody` | ja | K | Matches English; quoted setting name equals ja label settingsShellModesHide; interpolation intact. |  |
| `settingsShellModesConfirmBody` | cn | K | Matches English; both effects stated; Chinese has no singular/plural issue. |  |
| `settingsShellModesConfirmBody` | zh-Hant | K | Matches English, interpolation and quoted setting name intact. |  |
| `settingsShellModesConfirmBody` | de | A | Number agreement: singular 'wird' after a multi-name list is wrong. Adopt the verifier's revise: verb before the colon list, both effects a... | (names) => '${names} wird auf der Startseite wieder angezeigt. „Ungenutzte Modi ausblenden“ wird ebenfalls au... -> (names: string) => 'Auf der Startseite wird wieder angezeigt: ${names}. „Ungenutzte Modi ausblenden“ wird ebe... |
| `settingsShellModesConfirmBody` | es | A | The names list is joined with commas, so a singular verb after it is wrong for two or more modes; the colon form works for any count, as in... | (names) => '${names} volverá a mostrarse en Inicio. \"Ocultar modos sin usar\" también se desactiva.' -> (names: string) => 'Se volverá a mostrar en Inicio: ${names}. \"Ocultar modos sin usar\" también se desactiva... |
| `settingsShellModesConfirmBody` | vi | K | Matches English, escaped quotes and interpolation intact; Trang chủ and chế độ consistent. |  |
| `settingsShellModesConfirmDo` | ko | K | Short button label matching English; consistent with the dialog title and trigger. |  |
| `settingsShellModesConfirmDo` | ja | K | Short button matching English and title. |  |
| `settingsShellModesConfirmDo` | cn | K | Matches English button label. |  |
| `settingsShellModesConfirmDo` | zh-Hant | K | Matches English button. |  |
| `settingsShellModesConfirmDo` | de | K | Button label 'Alle anzeigen' matches English. |  |
| `settingsShellModesConfirmDo` | es | K | Matches English button and the Show all trigger. |  |
| `settingsShellModesConfirmDo` | vi | K | Short button matching the title and trigger. |  |
| `settingsShellModesConfirmTitle` | ko | K | Matches English question; register 해요체 consistent with settings-shell strings. |  |
| `settingsShellModesConfirmTitle` | ja | K | Matches English question. |  |
| `settingsShellModesConfirmTitle` | cn | K | Matches English question title. |  |
| `settingsShellModesConfirmTitle` | zh-Hant | K | Matches English. |  |
| `settingsShellModesConfirmTitle` | de | K | Matches English and the 'Modi' term used on this page. |  |
| `settingsShellModesConfirmTitle` | es | K | Matches English question title. |  |
| `settingsShellModesConfirmTitle` | vi | K | Matches English; consistent with button wording. |  |
| `settingsShellPersonaBuilderDiscard` | ko | K | Short button paired with title 지울까요 in the same dialog; matches English Delete; undo toast exists. |  |
| `settingsShellPersonaBuilderDiscard` | ja | K | Button 削除する matches English Delete and the dialog question; acceptable beside Keep button. |  |
| `settingsShellPersonaBuilderDiscard` | cn | K | Matches English 'Delete' button; same word as the persona delete dialog. |  |
| `settingsShellPersonaBuilderDiscard` | zh-Hant | K | Matches English and the Delete label elsewhere. |  |
| `settingsShellPersonaBuilderDiscard` | de | K | Button 'Löschen' matches English and the title's delete-or-keep choice. |  |
| `settingsShellPersonaBuilderDiscard` | es | K | Eliminar matches the English Delete and the Keep/Delete dialog pair. |  |
| `settingsShellPersonaBuilderDiscard` | vi | K | Button Xóa matches the dialog title and persona delete wording. |  |
| `settingsShellPersonaBuilderDiscardTitle` | ko | K | Matches English delete-or-keep question; persona term 페르소나 consistent. |  |
| `settingsShellPersonaBuilderDiscardTitle` | ja | K | Matches English; ペルソナ term consistent with other persona keys. |  |
| `settingsShellPersonaBuilderDiscardTitle` | cn | K | Matches English; 人设 is the term used for persona in this locale. |  |
| `settingsShellPersonaBuilderDiscardTitle` | zh-Hant | K | Matches English; 人設 consistent with settingsShellPersonaDelTitle. |  |
| `settingsShellPersonaBuilderDiscardTitle` | de | K | Matches English; 'Persona' term consistent. |  |
| `settingsShellPersonaBuilderDiscardTitle` | es | K | Matches English; persona is the es term used throughout. |  |
| `settingsShellPersonaBuilderDiscardTitle` | vi | K | Matches English; 'persona' kept as elsewhere in vi. |  |
| `settingsShellPersonaDelete` | ko | K | Conventional Delete button label 삭제 matching English; same word on opener and confirm. |  |
| `settingsShellPersonaDelete` | ja | K | Standard 削除 label used on opener and confirm. |  |
| `settingsShellPersonaDelete` | cn | K | Matches English; same word on opener and confirm button. |  |
| `settingsShellPersonaDelete` | zh-Hant | K | Matches English button. |  |
| `settingsShellPersonaDelete` | de | K | Conventional 'Löschen' label for opener and confirm button. |  |
| `settingsShellPersonaDelete` | es | K | Same word on opener and confirm, matches English. |  |
| `settingsShellPersonaDelete` | vi | K | Standard Xóa button label. |  |
| `settingsShellPersonaDeleted` | ko | K | Matches English result toast; removal is done in the db, with Undo available. |  |
| `settingsShellPersonaDeleted` | ja | K | Matches English; term and register consistent with settingsShellPersonaDelTitle. |  |
| `settingsShellPersonaDeleted` | cn | K | Matches English result toast; removal is done when shown. |  |
| `settingsShellPersonaDeleted` | zh-Hant | K | Matches English toast; term consistent. |  |
| `settingsShellPersonaDeleted` | de | K | Matches English 'Persona deleted'; fits the Undo toast. |  |
| `settingsShellPersonaDeleted` | es | K | Matches English result toast. |  |
| `settingsShellPersonaDeleted` | vi | K | Matches English result toast; term persona consistent. |  |
| `sidebarUi.moveWouldRemoveFolder` | ko | K | Matches English; states refusal and cause; folderName interpolation kept. |  |
| `sidebarUi.moveWouldRemoveFolder` | ja | K | Matches English; refusal and folder-removal reason preserved, folderName interpolation intact. |  |
| `sidebarUi.moveWouldRemoveFolder` | cn | K | Matches English; refusal and folder-removal consequence preserved. |  |
| `sidebarUi.moveWouldRemoveFolder` | zh-Hant | K | Faithful, interpolation intact, states refusal and reason. |  |
| `sidebarUi.moveWouldRemoveFolder` | de | K | Matches English; states refusal and the reason; folderName preserved. |  |
| `sidebarUi.moveWouldRemoveFolder` | es | K | Faithful; states refusal and reason, folderName interpolation intact. |  |
| `sidebarUi.moveWouldRemoveFolder` | vi | K | Matches English; states refusal and cause, interpolation intact. |  |
| `slashConfirmRebuild` | ko | K | Matches English as it stands. English promise of rebuild on next reply is an English-source concern, flagged for integrator. |  |
| `slashConfirmRebuild` | ja | A | Half-width '? ' is inconsistent with the file's full-width ？ (the full-width mark is the file's usual form); wording otherwise kept. | このチャットのメモリインデックスを破棄しますか? 次の返信で再び構築されます。 -> このチャットのメモリインデックスを破棄しますか？次の返信で再び構築されます。 |
| `slashConfirmRebuild` | cn | A | Half-width '?' directly after Chinese text without space is broken punctuation; cn uses full-width ？ elsewhere. English rebuild promise is ... | 丢弃此聊天的记忆索引?下一条回复会重新构建。 -> 丢弃此聊天的记忆索引？下一条回复会重新构建。 |
| `slashConfirmRebuild` | zh-Hant | A | Half-width question mark after Chinese text is inconsistent with locale's full-width punctuation. | 捨棄此聊天的記憶索引?下一則回覆會重新建立。 -> 捨棄此聊天的記憶索引？下一則回覆會重新建立。 |
| `slashConfirmRebuild` | de | K | Matches English as it stands; the unguaranteed rebuild promise is an English-source issue, not a de fault. |  |
| `slashConfirmRebuild` | es | R | es matches English; English promises a rebuild on the next reply that commandShortcuts.ts:227 does not guarantee. Fix English first. |  |
| `slashConfirmRebuild` | vi | K | Matches English as it stands. English promise of rebuild on next reply is not guaranteed at the call site; flagged as English source issue. |  |
| `slashCustomDelete` | ko | K | Short conventional Delete button label. |  |
| `slashCustomDelete` | ja | K | Standard 削除 label. |  |
| `slashCustomDelete` | cn | K | Standard button label, matches English. |  |
| `slashCustomDelete` | zh-Hant | K | Matches English button. |  |
| `slashCustomDelete` | de | K | Conventional 'Löschen' button label. |  |
| `slashCustomDelete` | es | K | Eliminar matches the English button. |  |
| `slashCustomDelete` | vi | K | Standard Xóa button label. |  |
| `slashCustomDeleteConfirm` | ko | K | Matches English question; name interpolation exact; 을(를) particle handles any name. |  |
| `slashCustomDeleteConfirm` | ja | K | Matches English question; ${name} intact. |  |
| `slashCustomDeleteConfirm` | cn | K | Matches English; interpolation kept. |  |
| `slashCustomDeleteConfirm` | zh-Hant | K | Matches English, interpolation intact. |  |
| `slashCustomDeleteConfirm` | de | K | Matches English question; interpolation preserved. |  |
| `slashCustomDeleteConfirm` | es | K | Matches English; name interpolation intact. |  |
| `slashCustomDeleteConfirm` | vi | K | Matches English question; /${name} interpolation kept. |  |
| `slashCustomDeleteConfirmUnnamed` | ko | K | Matches English; position matches the '#n' row label. |  |
| `slashCustomDeleteConfirmUnnamed` | ja | K | 番目 maps to the '#n' row position; ${position} intact. |  |
| `slashCustomDeleteConfirmUnnamed` | cn | K | Matches English; position interpolation kept, 第 N 项 fits '#n' row. |  |
| `slashCustomDeleteConfirmUnnamed` | zh-Hant | K | Matches English; position interpolation intact. |  |
| `slashCustomDeleteConfirmUnnamed` | de | K | Matches English; 'Eintrag Nr.' with the 1-based position fits the '#n' row label. |  |
| `slashCustomDeleteConfirmUnnamed` | es | K | Matches English; n.º is standard es for #, position interpolation intact. |  |
| `slashCustomDeleteConfirmUnnamed` | vi | K | Matches English position-based question. |  |
| `store2Boot.noticeFlushUnconfirmed` | ko | K | Matches English; states only that the disk write was unconfirmed, no unguaranteed cause. |  |
| `store2Boot.noticeFlushUnconfirmed` | ja | K | Matches English: write landed, disk flush unconfirmed; no extra claim. |  |
| `store2Boot.noticeFlushUnconfirmed` | cn | K | Matches English; states write landed and disk confirmation missing, no extra cause. |  |
| `store2Boot.noticeFlushUnconfirmed` | zh-Hant | K | Matches English; states write landed, disk confirmation missing, no cause claimed. |  |
| `store2Boot.noticeFlushUnconfirmed` | de | K | Matches English; states only the unconfirmed disk write, no unguaranteed cause. |  |
| `store2Boot.noticeFlushUnconfirmed` | es | K | Matches English; states only that the disk flush was unconfirmed, no unguaranteed cause. |  |
| `store2Boot.noticeFlushUnconfirmed` | vi | K | Matches English; wrote-but-disk-unconfirmed distinction kept, no extra claim. |  |
| `store2Boot.peerRecordChatDeletedHere` | ko | K | Matches English; quoted choice 상대 것 유지 equals ko peerKeepTheirs label. |  |
| `store2Boot.peerRecordChatDeletedHere` | ja | K | Quoted button name 相手のを残す equals ja peerKeepTheirs; meaning and placeholders match. |  |
| `store2Boot.peerRecordChatDeletedHere` | cn | K | Matches English; quoted button name 保留对方的 equals peerKeepTheirs. |  |
| `store2Boot.peerRecordChatDeletedHere` | zh-Hant | K | Matches English; button name 保留對方的 equals peerKeepTheirs label; term 分頁 consistent. |  |
| `store2Boot.peerRecordChatDeletedHere` | de | K | Matches English; quoted choice 'Deren behalten' equals peerKeepTheirs label. |  |
| `store2Boot.peerRecordChatDeletedHere` | es | K | Matches English; 'Conservar lo suyo' equals peerKeepTheirs label. |  |
| `store2Boot.peerRecordChatDeletedHere` | vi | K | Matches English; 'Giữ bản của họ' equals peerKeepTheirs label (vi.ts:7056). |  |
| `store2Boot.peerRecordChatDeletedThere` | ko | K | Matches English; quoted choice 내 것 유지 equals ko peerKeepMine label. |  |
| `store2Boot.peerRecordChatDeletedThere` | ja | K | Quoted 自分のを残す equals ja peerKeepMine; meaning matches. |  |
| `store2Boot.peerRecordChatDeletedThere` | cn | K | Matches English; quoted 保留我的 equals peerKeepMine. |  |
| `store2Boot.peerRecordChatDeletedThere` | zh-Hant | K | Matches English; 保留我的 equals peerKeepMine label. |  |
| `store2Boot.peerRecordChatDeletedThere` | de | K | Matches English; Sie register; 'Meine behalten' equals peerKeepMine label. |  |
| `store2Boot.peerRecordChatDeletedThere` | es | K | Matches English; 'Conservar lo mío' equals peerKeepMine label; tú register consistent. |  |
| `store2Boot.peerRecordChatDeletedThere` | vi | K | Matches English; 'Giữ bản của tôi' equals peerKeepMine label (vi.ts:7055). |  |
| `store2Boot.peerRecordDeletedHere` | ko | K | Matches English; choice name equals peerKeepTheirs label. |  |
| `store2Boot.peerRecordDeletedHere` | ja | K | Matches English and the peerKeepTheirs label. |  |
| `store2Boot.peerRecordDeletedHere` | cn | K | Matches English; quoted 保留对方的 equals peerKeepTheirs. |  |
| `store2Boot.peerRecordDeletedHere` | zh-Hant | K | Matches English; quoted choice name matches peerKeepTheirs. |  |
| `store2Boot.peerRecordDeletedHere` | de | K | Matches English; quoted label equals peerKeepTheirs. |  |
| `store2Boot.peerRecordDeletedHere` | es | K | Matches English and the choice label peerKeepTheirs. |  |
| `store2Boot.peerRecordDeletedHere` | vi | K | Matches English; quoted choice name equals peerKeepTheirs label. |  |
| `store2Boot.peerRecordDeletedThere` | ko | K | Matches English; choice name equals peerKeepMine label. |  |
| `store2Boot.peerRecordDeletedThere` | ja | K | Matches English and the peerKeepMine label. |  |
| `store2Boot.peerRecordDeletedThere` | cn | K | Matches English; quoted 保留我的 equals peerKeepMine. |  |
| `store2Boot.peerRecordDeletedThere` | zh-Hant | K | Matches English; quoted choice name matches peerKeepMine. |  |
| `store2Boot.peerRecordDeletedThere` | de | K | Matches English; quoted label equals peerKeepMine. |  |
| `store2Boot.peerRecordDeletedThere` | es | K | Matches English and the choice label peerKeepMine. |  |
| `store2Boot.peerRecordDeletedThere` | vi | K | Matches English; quoted choice name equals peerKeepMine label. |  |
| `store2ImportCountWarning` | ko | K | Faithful to English, all branches and interpolations intact; 가져오기 is the established backup-import term in neighbouring ko strings. |  |
| `store2ImportCountWarning` | ja | K | All branches, interpolations and consequences match English; polite register consistent. |  |
| `store2ImportCountWarning` | cn | K | All interpolations and branches intact; consequences (files copied first, overwrite, saved data replaced at end) preserved. |  |
| `store2ImportCountWarning` | zh-Hant | K | Faithful to English, all branches, interpolations and consequences (files copy first, overwrite same name) preserved; terms consistent. |  |
| `store2ImportCountWarning` | de | K | Matches English incl. all branches, interpolations and consequences; Sie register consistent. |  |
| `store2ImportCountWarning` | es | K | Faithful to English; all interpolations, consequences and file-overwrite warning preserved; tú register consistent. |  |
| `store2ImportCountWarning` | vi | K | Faithful to English, all interpolations and branches intact, consequences (files copy first, overwrite) preserved. |  |
| `store2ImportIncompleteConfirm` | ko | K | Matches English; keeps consequence (parts empty or missing) and kept-earlier-data claim as documented. |  |
| `store2ImportIncompleteConfirm` | ja | K | Faithful to English; the 'kept in earlier saved versions' claim is English's and unverified at the call site (grep found no restore-point c... |  |
| `store2ImportIncompleteConfirm` | cn | K | Faithful to English including empty/missing parts and kept-data statement. |  |
| `store2ImportIncompleteConfirm` | zh-Hant | K | Matches English including the kept-earlier-versions claim; items interpolation intact. |  |
| `store2ImportIncompleteConfirm` | de | K | Faithful to English incl. kept-versions claim, which is documented behavior; Sie register. |  |
| `store2ImportIncompleteConfirm` | es | K | Matches English. 'Brought in' wording 'traer' is slightly loose but understandable; English retention claim is unverified at call site. |  |
| `store2ImportIncompleteConfirm` | vi | K | Matches English including empty/missing consequence and items interpolation; claim about earlier versions is English's. |  |
| `store2ImportSizeWarning` | ko | K | Matches English including copiesFiles branch; no added or dropped consequence. |  |
| `store2ImportSizeWarning` | ja | K | Matches English including the copiesFiles branch and interpolations. |  |
| `store2ImportSizeWarning` | cn | K | Matches English; copiesFiles branch and MB figure preserved. |  |
| `store2ImportSizeWarning` | zh-Hant | K | Matches English, copiesFiles branch and memory warning preserved. |  |
| `store2ImportSizeWarning` | de | K | Matches English; copiesFiles branch and interpolations preserved. |  |
| `store2ImportSizeWarning` | es | K | Matches English; copiesFiles branch and MB units preserved. |  |
| `store2ImportSizeWarning` | vi | K | Matches English, copiesFiles branch and memory/size consequences preserved. |  |
| `store2ImportSpaceWarning` | ko | K | Matches English, database branch and consequences preserved. |  |
| `store2ImportSpaceWarning` | ja | K | Matches English; database sentence conditional preserved. |  |
| `store2ImportSpaceWarning` | cn | K | Matches English; null check on databaseMegabytes and all consequences preserved. |  |
| `store2ImportSpaceWarning` | zh-Hant | K | Matches English; null database branch and stop-on-no-space consequence preserved. |  |
| `store2ImportSpaceWarning` | de | K | Matches English; databaseMegabytes branch and consequences preserved. |  |
| `store2ImportSpaceWarning` | es | K | Matches English; consequences and conditional database sentence preserved. |  |
| `store2ImportSpaceWarning` | vi | K | Matches English; free-space, stop and replace-at-end consequences preserved, interpolations exact. |  |
| `store2ImportTimeWarning` | ko | K | Matches English; hours/minutes branch and estimate caveat preserved. |  |
| `store2ImportTimeWarning` | ja | K | Matches English, minutes/hours branch intact; ここから is slightly stiff but understandable, taste only. |  |
| `store2ImportTimeWarning` | cn | K | Matches English; minutes/hours branch and estimate caveat preserved. |  |
| `store2ImportTimeWarning` | zh-Hant | K | Matches English; minutes/hours branch, estimate caveat and file-copy consequence preserved. |  |
| `store2ImportTimeWarning` | de | K | Matches English incl. hours/minutes branch and estimate caveat. |  |
| `store2ImportTimeWarning` | es | K | Matches English; minutes/hours branch and estimate caveat preserved. |  |
| `store2ImportTimeWarning` | vi | K | Matches English; minutes/hours branch and estimate caveat preserved, expressions exact. |  |
| `store2ImportUnconfirmed` | ko | K | Matches English; keeps the unknown-outcome distinction, earlier-data-kept claim and reload remedy. |  |
| `store2ImportUnconfirmed` | ja | K | Faithful to English, including the 'kept either way' statement and reload remedy. |  |
| `store2ImportUnconfirmed` | cn | K | Matches English; preserves unknown-outcome and data-kept distinction with reload remedy. |  |
| `store2ImportUnconfirmed` | zh-Hant | K | Matches English; unknown-outcome distinction kept. 'Earlier data kept' claim comes from English, not verified here. |  |
| `store2ImportUnconfirmed` | de | K | Matches English; unknown-outcome distinction and reload remedy kept. |  |
| `store2ImportUnconfirmed` | es | K | Matches English, keeps unknown-outcome and data-kept distinction. |  |
| `store2ImportUnconfirmed` | vi | K | Matches English; unknown outcome and both-ways kept-data claim preserved. |  |
| `store2RestoreUnconfirmed` | ko | K | Matches English; unknown outcome, both versions kept and reload remedy preserved. |  |
| `store2RestoreUnconfirmed` | ja | K | Faithful to English, outcome uncertainty and reload remedy preserved. |  |
| `store2RestoreUnconfirmed` | cn | K | Matches English; unknown restore outcome and reload remedy preserved. |  |
| `store2RestoreUnconfirmed` | zh-Hant | K | Matches English; unknown restore outcome and reload remedy preserved. |  |
| `store2RestoreUnconfirmed` | de | K | Matches English; unknown-outcome and reload remedy preserved. |  |
| `store2RestoreUnconfirmed` | es | K | Matches English, keeps unknown-outcome and no-loss distinction. |  |
| `store2RestoreUnconfirmed` | vi | K | Matches English; uncertainty distinction and reload remedy preserved. |  |
| `store2RestoreUnsavedConfirm` | ko | K | Matches English; states unsaved changes will be lost and why. |  |
| `store2RestoreUnsavedConfirm` | ja | K | Loss consequence and reason preserved; matches English. |  |
| `store2RestoreUnsavedConfirm` | cn | K | Matches English; loss of unsaved edits and replacement reason preserved. |  |
| `store2RestoreUnsavedConfirm` | zh-Hant | K | Matches English; states unsaved changes will be lost on continue. |  |
| `store2RestoreUnsavedConfirm` | de | K | Matches English; states unsaved changes will be lost. |  |
| `store2RestoreUnsavedConfirm` | es | K | Matches English; states loss consequence in full. |  |
| `store2RestoreUnsavedConfirm` | vi | K | Matches English; loss consequence and confirm question intact. |  |
| `studioAssetDelete` | ko | K | Short conventional label, consistent with other ko delete buttons. |  |
| `studioAssetDelete` | ja | K | Short conventional label, matches English. |  |
| `studioAssetDelete` | cn | K | Conventional label; 删除 consistent with sibling delete labels. |  |
| `studioAssetDelete` | zh-Hant | K | Conventional short label, 刪除 matches rest of file. |  |
| `studioAssetDelete` | de | K | Standard label, consistent with other Löschen buttons. |  |
| `studioAssetDelete` | es | K | Standard label, consistent with Eliminar elsewhere. |  |
| `studioAssetDelete` | vi | K | Short conventional label; 'Xóa' consistent with other studio Delete labels. |  |
| `studioAssetDeleteFolder` | ko | K | Conventional label, matches ko 폴더 terminology. |  |
| `studioAssetDeleteFolder` | ja | K | Matches English; フォルダー spelling is consistent across all asset-block keys, though lore keys use フォルダ (file-wide mix, flag for integrator). |  |
| `studioAssetDeleteFolder` | cn | K | Short conventional label; 文件夹 consistent in cn. |  |
| `studioAssetDeleteFolder` | zh-Hant | K | Correct label; 資料夾 used consistently. |  |
| `studioAssetDeleteFolder` | de | K | Short effective label; Ordner term consistent. |  |
| `studioAssetDeleteFolder` | es | K | Short effective label. |  |
| `studioAssetDeleteFolder` | vi | K | Matches English; same term as studioPresetFolderDelete. |  |
| `studioAssetDeletedMany` | ko | K | Matches English; Korean needs no singular branch. |  |
| `studioAssetDeletedMany` | ja | K | Count placeholder preserved; ja needs no plural branch. |  |
| `studioAssetDeletedMany` | cn | K | Correct for any n; 资源 matches cn asset term; no plural needed in Chinese. |  |
| `studioAssetDeletedMany` | zh-Hant | K | Matches English; Chinese needs no plural branch, n interpolated; 資源 term consistent. |  |
| `studioAssetDeletedMany` | de | K | Correct singular/plural branches; matches English. |  |
| `studioAssetDeletedMany` | es | K | Proper singular/plural, matches English; 'recurso' consistent with asset term. |  |
| `studioAssetDeletedMany` | vi | K | Vietnamese has no plural inflection; correct for n=1 and many; 'tài nguyên' used for assets elsewhere. |  |
| `studioAssetDeletedOne` | ko | K | Matches English; particle 을(를) handled. |  |
| `studioAssetDeletedOne` | ja | K | Matches English and interpolation. |  |
| `studioAssetDeletedOne` | cn | K | Matches English and interpolation. |  |
| `studioAssetDeletedOne` | zh-Hant | K | Matches English, name interpolation intact. |  |
| `studioAssetDeletedOne` | de | K | Matches English; interpolation intact. |  |
| `studioAssetDeletedOne` | es | K | Matches English; interpolation preserved. |  |
| `studioAssetDeletedOne` | vi | K | Matches English, interpolation intact. |  |
| `studioAssetFolderDeletedToast` | ko | K | Matches English; 폴더 없음 equals ko studioAssetNoFolder label. |  |
| `studioAssetFolderDeletedToast` | ja | K | Quoted 「フォルダーなし」 equals ja studioAssetNoFolder; meaning matches. |  |
| `studioAssetFolderDeletedToast` | cn | K | Quoted 无文件夹 equals studioAssetNoFolder; meaning matches English. |  |
| `studioAssetFolderDeletedToast` | zh-Hant | K | Matches English; 「無資料夾」 equals studioAssetNoFolder. |  |
| `studioAssetFolderDeletedToast` | de | K | Matches English; 'Kein Ordner' equals studioAssetNoFolder label. |  |
| `studioAssetFolderDeletedToast` | es | K | Matches English; quoted 'Sin carpeta' equals studioAssetNoFolder. |  |
| `studioAssetFolderDeletedToast` | vi | K | Matches English; 'Không có thư mục' matches studioAssetNoFolder (vi.ts:3504). |  |
| `studioAssetMergeConfirmHit` | ko | K | Mirrors English name: n; unit gap is an English issue, ko sibling text names characters. |  |
| `studioAssetMergeConfirmHit` | ja | K | Bare name: n mirrors English; unit comes from surrounding text, as in en. |  |
| `studioAssetMergeConfirmHit` | cn | K | Faithful to English format; full-width colon matches cn punctuation. |  |
| `studioAssetMergeConfirmHit` | zh-Hant | K | Matches English format with full-width colon; unit defect is in English and surrounding text. |  |
| `studioAssetMergeConfirmHit` | de | K | Matches English structure; any unit would need an English change first. |  |
| `studioAssetMergeConfirmHit` | es | K | Mirrors English structure; unit is named by the surrounding character-count line. |  |
| `studioAssetMergeConfirmHit` | vi | K | Name: n format identical to English; unit comes from surrounding text. |  |
| `studioAssetMergeConfirmTitle` | ko | K | Matches English; 병합 consistent with studioAssetMerge and studioAssetMergeAnyway. |  |
| `studioAssetMergeConfirmTitle` | ja | K | 統合 matches ja studioAssetMerge term; matches English. |  |
| `studioAssetMergeConfirmTitle` | cn | K | Matches English and 仍然合并 button (studioAssetMergeAnyway). |  |
| `studioAssetMergeConfirmTitle` | zh-Hant | K | Matches English; 仍要合併嗎 pairs with 仍然合併 button. |  |
| `studioAssetMergeConfirmTitle` | de | K | Consistent with studioAssetMergeAnyway 'Trotzdem zusammenführen'. |  |
| `studioAssetMergeConfirmTitle` | es | K | Matches English; consistent with button 'Combinar de todos modos'. |  |
| `studioAssetMergeConfirmTitle` | vi | K | Matches English; 'gộp' consistent with studioAssetMergeAnyway 'Vẫn gộp'. |  |
| `studioAssetMergeConfirmUnfinished` | ko | K | Matches English; lower bound 최소 preserved. |  |
| `studioAssetMergeConfirmUnfinished` | ja | K | Lower-bound 以上 semantics preserved; matches English. |  |
| `studioAssetMergeConfirmUnfinished` | cn | K | Preserves lower-bound meaning (至少) and count. |  |
| `studioAssetMergeConfirmUnfinished` | zh-Hant | K | Matches English; 至少 keeps the lower bound, 角色 term consistent. |  |
| `studioAssetMergeConfirmUnfinished` | de | A | Plural form rule: n is hits.length and can be 1, giving 'mindestens 1 Charaktere'. Singular branch added; 0 and 2+ stay plural. | (n) => 'Nicht abgeschlossen; mindestens ${n} Charaktere' -> (n: number) => n === 1 ? "Nicht abgeschlossen; mindestens 1 Charakter" : 'Nicht abgeschlossen; mindestens ${n... |
| `studioAssetMergeConfirmUnfinished` | es | A | Plural form: n of 1 reads 'al menos 1 personajes'; MC-5631 proper plural branch where call site has the count. | (n) => 'Sin terminar; al menos ${n} personajes' -> (n: number) => n === 1 ? "Sin terminar; al menos 1 personaje" : 'Sin terminar; al menos ${n} personajes' |
| `studioAssetMergeConfirmUnfinished` | vi | K | Matches English; lower bound 'ít nhất' and unfinished state preserved. |  |
| `studioAssetMergeConfirmWarning` | ko | K | Matches English; fallback to closest name preserved, consistent with studioAssetMergeModuleExact. |  |
| `studioAssetMergeConfirmWarning` | ja | K | Matches English and no added claim; 近い名前 term consistent with studioAssetMergeCloseNames. |  |
| `studioAssetMergeConfirmWarning` | cn | K | Matches English meaning; no added claim. |  |
| `studioAssetMergeConfirmWarning` | zh-Hant | K | Faithful to English fallback-to-closest-name behavior; no added claim. |  |
| `studioAssetMergeConfirmWarning` | de | K | Matches English meaning; fallback outcome preserved. |  |
| `studioAssetMergeConfirmWarning` | es | K | Matches English meaning, fallback behavior preserved. |  |
| `studioAssetMergeConfirmWarning` | vi | K | Matches English meaning, fallback consequence preserved. |  |
| `studioAssetPoolWarning` | ko | K | Matches English; consequence for older messages preserved. |  |
| `studioAssetPoolWarning` | ja | K | Matches English, hedged with may. |  |
| `studioAssetPoolWarning` | cn | K | Matches English; works as second sentence fragment. |  |
| `studioAssetPoolWarning` | zh-Hant | K | Matches English meaning and tense. |  |
| `studioAssetPoolWarning` | de | K | Matches English; no added claim. |  |
| `studioAssetPoolWarning` | es | K | Matches English; effective sub-line text. |  |
| `studioAssetPoolWarning` | vi | K | Matches English; appended sub-line meaning kept. |  |
| `studioAssetRemoveExtras` | ko | K | Short label consistent with 사본 wording of survivor and removed-extras strings. |  |
| `studioAssetRemoveExtras` | ja | K | Short button label, adequate and consistent with コピー wording in the toast. |  |
| `studioAssetRemoveExtras` | cn | K | Short label; consistent with 多余副本 in the toast. |  |
| `studioAssetRemoveExtras` | zh-Hant | K | Matches English; short button label, 移除 consistent. |  |
| `studioAssetRemoveExtras` | de | K | Short effective button label matching English. |  |
| `studioAssetRemoveExtras` | es | K | Short label consistent with Quitar/sobrante family. |  |
| `studioAssetRemoveExtras` | vi | K | Short button label, consistent with the toast 'bản dư'. |  |
| `studioAssetRemovedExtras` | ko | K | Matches English; Korean count form has no plural defect (English 'copies' at n=1 is an English issue). |  |
| `studioAssetRemovedExtras` | ja | K | ja has no singular/plural issue; n 件 reads correctly for 1 and many. English 'extra copies' defect does not affect ja. |  |
| `studioAssetRemovedExtras` | cn | K | Correct for n=1 and many in Chinese; interpolations intact. |  |
| `studioAssetRemovedExtras` | zh-Hant | K | Matches English; Chinese has no plural issue at n=1. |  |
| `studioAssetRemovedExtras` | de | A | Plural logic (MC-5631): n=1 read '1 überzählige Kopien'; count is available at the call site. | (n, name) => '${n} überzählige Kopien von ${name} entfernt' -> (n: number, name: string) => n === 1 ? '1 überzählige Kopie von ${name} entfernt' : '${n} überzählige Kopien ... |
| `studioAssetRemovedExtras` | es | A | Plural form: n = 1 reads '1 copias sobrantes'; MC-5631 proper plural branch. | (n, name) => 'Se quitaron ${n} copias sobrantes de ${name}' -> (n: number, name: string) => n === 1 ? 'Se quitó 1 copia sobrante de ${name}' : 'Se quitaron ${n} copias sobr... |
| `studioAssetRemovedExtras` | vi | K | Vietnamese has no plural form, so n=1 reads correctly; matches English. |  |
| `studioAssetUndone` | ko | K | Matches English and the ko 취소됨 history tag; taste-level alternative only. |  |
| `studioAssetUndone` | ja | K | 元に戻しました matches the ja Undo term 元に戻す. |  |
| `studioAssetUndone` | cn | K | 撤销 consistent with cn Undo terms (studioToastUndo, studioHistoryUndone). |  |
| `studioAssetUndone` | zh-Hant | K | 已復原 matches studioToastUndo 復原 and studioHistoryUndone. |  |
| `studioAssetUndone` | de | K | Matches English and the Rückgängig terminology used elsewhere. |  |
| `studioAssetUndone` | es | K | Matches English and es studioHistoryUndone term. |  |
| `studioAssetUndone` | vi | K | 'Đã hoàn tác' matches Undo term 'Hoàn tác' used in this locale. |  |
| `studioBiasDeleted` | ko | K | Matches English; effective and consistent with 삭제 wording. |  |
| `studioBiasDeleted` | ja | K | Matches English and ja bias terms. |  |
| `studioBiasDeleted` | cn | K | Matches English; Token 偏置 consistent with other bias keys. |  |
| `studioBiasDeleted` | zh-Hant | K | Matches English; Token 偏置 used consistently with cn style. |  |
| `studioBiasDeleted` | de | K | Matches English 'Removed'; Token-Bias term acceptable. |  |
| `studioBiasDeleted` | es | K | Matches English 'Removed'; term 'sesgo de tokens' consistent. |  |
| `studioBiasDeleted` | vi | K | Matches English; term 'thiên lệch token' already used in locale. |  |
| `studioChipUnconfirmed` | ko | K | Matches English; conveys unknown outcome, not failure. |  |
| `studioChipUnconfirmed` | ja | K | Conveys unknown save state, not failure; distinct from 未保存 (Failed). |  |
| `studioChipUnconfirmed` | cn | K | Distinct from 未保存 (failed); conveys unknown outcome. |  |
| `studioChipUnconfirmed` | zh-Hant | K | Matches English; preserves unknown-outcome distinction from studioChipFailed 未儲存. |  |
| `studioChipUnconfirmed` | de | K | Short chip text keeping the unknown-outcome distinction. |  |
| `studioChipUnconfirmed` | es | K | Short status chip stating unknown save state, as English. |  |
| `studioChipUnconfirmed` | vi | K | Matches English; preserves unknown (not failed) save state. |  |
| `studioEmotionDeletedMany` | ko | K | Matches English; no plural branch needed in Korean. |  |
| `studioEmotionDeletedMany` | ja | K | Matches English; no plural branch needed in ja. |  |
| `studioEmotionDeletedMany` | cn | K | Correct for any n; no plural needed; 情绪图片 matches cn emotion term. |  |
| `studioEmotionDeletedMany` | zh-Hant | K | Matches English; 張 classifier suits images, n interpolated. |  |
| `studioEmotionDeletedMany` | de | K | Correct plural branches; matches English. |  |
| `studioEmotionDeletedMany` | es | K | Proper singular/plural, matches English. |  |
| `studioEmotionDeletedMany` | vi | K | No plural inflection needed in Vietnamese; matches English. |  |
| `studioFieldRemovedQuotes` | ko | K | Mirrors English label; direction ambiguity belongs to the English source. |  |
| `studioFieldRemovedQuotes` | ja | K | Matches English. English label may read as state 'hidden' though step may re-show notes; flagged as EN issue, label still direction-neutral... |  |
| `studioFieldRemovedQuotes` | cn | K | Matches unchanged English; direction ambiguity is an English-source issue (label may also cover re-shown notes), reported not changed. |  |
| `studioFieldRemovedQuotes` | zh-Hant | K | Faithful to English as it stands; English 'hidden' may be wrong when the step re-showed the notes. |  |
| `studioFieldRemovedQuotes` | de | K | Matches English; direction-neutral label wording is an English-source matter, no locale fault. |  |
| `studioFieldRemovedQuotes` | es | R | Label states 'ocultas' as a state, but history step may re-show the notes; direction-neutral English needed first. |  |
| `studioFieldRemovedQuotes` | vi | K | Matches English; 'bị ẩn' consistent with 'Creator notes hidden'. English label is direction-neutral only by accident; flagged for integrato... |  |
| `studioGreetingDelete` | ko | K | Uses maintainer term 첫 메시지; matches English. |  |
| `studioGreetingDelete` | ja | K | Matches English; 最初のメッセージ consistent with ja studioToastRestored. |  |
| `studioGreetingDelete` | cn | K | 初始消息 matches ltMakeMain term in cn. |  |
| `studioGreetingDelete` | zh-Hant | K | 開局訊息 matches ltMakeMain in zh-Hant. |  |
| `studioGreetingDelete` | de | K | Matches English 'Delete first message'; term 'Erste Nachricht' correct. |  |
| `studioGreetingDelete` | es | K | Matches English; 'primer mensaje' consistent with es first-message term. |  |
| `studioGreetingDelete` | vi | K | 'tin nhắn đầu tiên' is the locale's established first-message term (studioToastGreetingDeleted). |  |
| `studioHistoryAlreadyUndone` | ko | K | Faithful to English; ambiguity is in the English source and ko sibling studioHistoryAlreadyRedone uses the same pattern. |  |
| `studioHistoryAlreadyUndone` | ja | R | English 'Undo moved past it' is ambiguous and can overstate on the asset toast path; ja mirrors it. |  |
| `studioHistoryAlreadyUndone` | cn | K | Faithful to unchanged English; 'Undo moved past it' ambiguity in asset toast path is an English-source issue. |  |
| `studioHistoryAlreadyUndone` | zh-Hant | K | Faithful to English; 復原/「復原」 consistent with button label and studioHistoryAlreadyRedone. |  |
| `studioHistoryAlreadyUndone` | de | A | 'Rückgängig ist darüber hinausgegangen' is unidiomatic for 'Undo moved past it'; clearer wording keeps the skip meaning. The English wordin... | Dieser Schritt wurde bereits rückgängig gemacht, daher ist Rückgängig darüber hinausgegangen. -> Dieser Schritt wurde bereits rückgängig gemacht, daher hat Rückgängig ihn übersprungen. |
| `studioHistoryAlreadyUndone` | es | K | Matches English meaning; 'omitió' consistent with studioHistoryAlreadyRedone. |  |
| `studioHistoryAlreadyUndone` | vi | K | Faithful to English; 'bỏ qua' is a reasonable rendering of 'moved past'. |  |
| `studioHistoryDeleted` | ko | K | Short heading, matches English. |  |
| `studioHistoryDeleted` | ja | K | Short heading, matches English. |  |
| `studioHistoryDeleted` | cn | K | Heading matches English; 已删除的项目 consistent with studioLoreToastRestored. |  |
| `studioHistoryDeleted` | zh-Hant | K | Short heading, correct term. |  |
| `studioHistoryDeleted` | de | K | Matches English heading; Elemente consistent with sibling empty text. |  |
| `studioHistoryDeleted` | es | K | Matches English heading. |  |
| `studioHistoryDeleted` | vi | K | Short heading, matches English. |  |
| `studioHistoryDeletedEmpty` | ko | K | Matches English empty state. |  |
| `studioHistoryDeletedEmpty` | ja | K | Matches English and heading term. |  |
| `studioHistoryDeletedEmpty` | cn | K | Matches English and heading term. |  |
| `studioHistoryDeletedEmpty` | zh-Hant | K | Matches English empty state. |  |
| `studioHistoryDeletedEmpty` | de | K | Matches English; consistent term with heading. |  |
| `studioHistoryDeletedEmpty` | es | K | Matches English empty state. |  |
| `studioHistoryDeletedEmpty` | vi | K | Matches English and the heading term 'Mục đã xóa'. |  |
| `studioHistoryUndo` | ko | K | Standard Korean term 실행 취소, pairs with studioHistoryRedo 다시 실행. |  |
| `studioHistoryUndo` | ja | K | Standard 元に戻す, same as studioToastUndo; suits button and aria-label. |  |
| `studioHistoryUndo` | cn | K | Standard 撤销, pairs with 重做; works as button and aria-label. |  |
| `studioHistoryUndo` | zh-Hant | K | 復原 pairs with 重做 (studioHistoryRedo) and studioToastUndo. |  |
| `studioHistoryUndo` | de | K | Standard label; consistent with Wiederholen for Redo. |  |
| `studioHistoryUndo` | es | K | Standard label 'Deshacer', paired with 'Rehacer'. |  |
| `studioHistoryUndo` | vi | K | Standard 'Hoàn tác' label, works as button and aria-label. |  |
| `studioHistoryUndone` | ko | K | Compact state tag matching English and the ko Undo term family. |  |
| `studioHistoryUndone` | ja | K | 取り消し済み is understandable as a tag, though 元に戻す is used for Undo elsewhere; treated as taste. |  |
| `studioHistoryUndone` | cn | K | Short tag; 已撤销 consistent with undo terms. |  |
| `studioHistoryUndone` | zh-Hant | K | State tag 已復原 consistent with undo terms. |  |
| `studioHistoryUndone` | de | K | Short state tag consistent with studioAssetUndone. |  |
| `studioHistoryUndone` | es | K | Short state tag, consistent with studioAssetUndone. |  |
| `studioHistoryUndone` | vi | K | Short state tag, consistent with studioAssetUndone. |  |
| `studioLoreDelete` | ko | K | Conventional label, valid for all four callers. |  |
| `studioLoreDelete` | ja | K | Standard label, matches English. |  |
| `studioLoreDelete` | cn | K | Conventional label, consistent across four callers. |  |
| `studioLoreDelete` | zh-Hant | K | Conventional button label. |  |
| `studioLoreDelete` | de | K | Standard Löschen label across all four call sites. |  |
| `studioLoreDelete` | es | K | Standard label; fits row menu, forms and confirm button. |  |
| `studioLoreDelete` | vi | K | Short conventional label consistent with other studio Delete buttons. |  |
| `studioLoreDeleted` | ko | K | Matches English; name interpolation intact. |  |
| `studioLoreDeleted` | ja | K | Matches English and quoting style used by neighbouring ja lore keys. |  |
| `studioLoreDeleted` | cn | K | Matches English; straight quotes and interpolation preserved. |  |
| `studioLoreDeleted` | zh-Hant | K | Matches English; local 「」 quoting and name interpolation intact. |  |
| `studioLoreDeleted` | de | K | Matches English; interpolation and quotes preserved. |  |
| `studioLoreDeleted` | es | K | Matches English; quoted name preserved. |  |
| `studioLoreDeleted` | vi | K | Matches English; straight quotes and interpolation intact. |  |
| `studioLoreDeletedPreview` | ko | K | Matches English; n === 0 branch and count preserved. |  |
| `studioLoreDeletedPreview` | ja | K | ほか${n}件 correctly mirrors 'and n more' with n === 0 branch kept. |  |
| `studioLoreDeletedPreview` | cn | K | n===0 branch preserved; 等另外 n 项 reads correctly. |  |
| `studioLoreDeletedPreview` | zh-Hant | K | Matches English n===0 branch and 'and n more' meaning. |  |
| `studioLoreDeletedPreview` | de | K | Matches English branches; 'und n weitere' reads correctly. |  |
| `studioLoreDeletedPreview` | es | K | Matches English; n = 0 branch preserved. |  |
| `studioLoreDeletedPreview` | vi | K | Matches English branches; 'và n mục khác' reads correctly. |  |
| `studioLoreFolderDeleteConfirm` | ko | K | Matches English; counts, branches and undo statement preserved; undo promise is English-level. |  |
| `studioLoreFolderDeleteConfirm` | ja | K | Matches English incl. counts and undo statement; the undo promise is English's and normally true. |  |
| `studioLoreFolderDeleteConfirm` | cn | K | Matches English incl. counts and undo statement; conditional logic intact; 条目 matches 世界书条目 term. |  |
| `studioLoreFolderDeleteConfirm` | zh-Hant | K | Faithful to English; 條目 matches studioLoreEntryGone; branches and interpolations intact. |  |
| `studioLoreFolderDeleteConfirm` | de | R | Uses du ('Du kannst'); neighbouring Studio keys (studioScriptsModeAskBody, studioLoreTestScope) also use du in a Sie file; flow register is... |  |
| `studioLoreFolderDeleteConfirm` | es | K | Matches English with singular/plural handled; tú register consistent with es. |  |
| `studioLoreFolderDeleteConfirm` | vi | K | Matches English; counts, parts join and undo statement preserved, 'bạn' register consistent. |  |
| `studioLoreFolderDeleted` | ko | K | Matches English; both count branches and particle handling intact. |  |
| `studioLoreFolderDeleted` | ja | K | Counts and fallback branch preserved; matches English. |  |
| `studioLoreFolderDeleted` | cn | K | Matches English; count logic intact. |  |
| `studioLoreFolderDeleted` | zh-Hant | K | Matches English counts and branches; parts joined with 和. |  |
| `studioLoreFolderDeleted` | de | K | Matches English; dative plurals 'mit 2 Einträgen' correct for 0/1/2/n. |  |
| `studioLoreFolderDeleted` | es | K | Matches English; plural and empty-folder branches preserved. |  |
| `studioLoreFolderDeleted` | vi | K | Matches English, expression structure intact. |  |
| `studioLoreMoveBottom` | ko | K | Matches English, consistent with sibling move labels. |  |
| `studioLoreMoveBottom` | ja | K | Consistent with other ja move labels. |  |
| `studioLoreMoveBottom` | cn | K | Clear menu label, consistent with 移到顶部 and 下移. |  |
| `studioLoreMoveBottom` | zh-Hant | K | Clear menu label, paired with 移到頂端. |  |
| `studioLoreMoveBottom` | de | K | Short effective menu label matching English. |  |
| `studioLoreMoveBottom` | es | K | Clear menu label. |  |
| `studioLoreMoveBottom` | vi | K | Menu label consistent with Move top/up/down set. |  |
| `studioLoreMoveDown` | ko | K | Matches English, consistent with sibling move labels. |  |
| `studioLoreMoveDown` | ja | K | Matches English and sibling labels. |  |
| `studioLoreMoveDown` | cn | K | Short menu label; 下移 pairs with 上移. |  |
| `studioLoreMoveDown` | zh-Hant | K | Short menu label, pairs with 上移. |  |
| `studioLoreMoveDown` | de | K | Effective menu label. |  |
| `studioLoreMoveDown` | es | K | Short menu label 'Bajar', conventional. |  |
| `studioLoreMoveDown` | vi | K | Matches English, consistent with sibling items. |  |
| `studioLoreMoveOut` | ko | K | Matches English; clear menu label. |  |
| `studioLoreMoveOut` | ja | K | Matches English and sibling labels. |  |
| `studioLoreMoveOut` | cn | K | Matches English; clear. |  |
| `studioLoreMoveOut` | zh-Hant | K | Matches English. |  |
| `studioLoreMoveOut` | de | K | Matches English; clear menu label. |  |
| `studioLoreMoveOut` | es | K | Matches English. |  |
| `studioLoreMoveOut` | vi | K | Matches English; 'thư mục' consistent. |  |
| `studioLoreMoveToFolder` | ko | K | Matches English; ellipsis preserved for opening a sheet. |  |
| `studioLoreMoveToFolder` | ja | K | Ellipsis kept; usable as aria-label too. |  |
| `studioLoreMoveToFolder` | cn | K | Ellipsis preserved; also fine as sheet aria-label. |  |
| `studioLoreMoveToFolder` | zh-Hant | K | Matches English, ellipsis preserved. |  |
| `studioLoreMoveToFolder` | de | K | Matches English incl. ellipsis for further choice. |  |
| `studioLoreMoveToFolder` | es | K | Matches English, ellipsis preserved. |  |
| `studioLoreMoveToFolder` | vi | K | Matches English with ellipsis preserved for the opening sheet. |  |
| `studioLoreMoveTop` | ko | K | Matches English, consistent with sibling move labels. |  |
| `studioLoreMoveTop` | ja | K | Matches English and sibling labels. |  |
| `studioLoreMoveTop` | cn | K | Matches English; pairs with 移到底部. |  |
| `studioLoreMoveTop` | zh-Hant | K | Matches English. |  |
| `studioLoreMoveTop` | de | K | Effective menu label, pairs with Move to bottom. |  |
| `studioLoreMoveTop` | es | K | Clear menu label. |  |
| `studioLoreMoveTop` | vi | K | Matches English, consistent with sibling items. |  |
| `studioLoreMoveUp` | ko | K | Matches English, consistent with sibling move labels. |  |
| `studioLoreMoveUp` | ja | K | Matches English and sibling labels. |  |
| `studioLoreMoveUp` | cn | K | Short menu label; pairs with 下移. |  |
| `studioLoreMoveUp` | zh-Hant | K | Short menu label. |  |
| `studioLoreMoveUp` | de | K | Effective menu label. |  |
| `studioLoreMoveUp` | es | K | Short menu label 'Subir', pairs with Bajar. |  |
| `studioLoreMoveUp` | vi | K | Matches English, consistent with sibling items. |  |
| `studioLoreMoved` | ko | K | Matches English; n and total interpolations intact. |  |
| `studioLoreMoved` | ja | K | Position and total preserved; natural announcement. |  |
| `studioLoreMoved` | cn | K | Matches English and sibling studioRegexMoved; interpolations intact; ASCII parentheses are only a typographic nit. |  |
| `studioLoreMoved` | zh-Hant | K | Matches English; n and total intact. ASCII parentheses are typography only. |  |
| `studioLoreMoved` | de | K | Matches English; both interpolations kept. |  |
| `studioLoreMoved` | es | K | Matches English; interpolations preserved. |  |
| `studioLoreMoved` | vi | K | Matches English; 'vị trí n trên total' is natural and interpolations intact. |  |
| `studioLoreMovedInFolder` | ko | K | Matches English; folder, n and total interpolations intact. |  |
| `studioLoreMovedInFolder` | ja | K | Folder, position and total preserved. |  |
| `studioLoreMovedInFolder` | cn | K | Matches English; folder interpolation intact. |  |
| `studioLoreMovedInFolder` | zh-Hant | K | Matches English; folder, n, total intact. |  |
| `studioLoreMovedInFolder` | de | K | Matches English; all three interpolations kept. |  |
| `studioLoreMovedInFolder` | es | K | Matches English; folder quoted, interpolations preserved. |  |
| `studioLoreMovedInFolder` | vi | K | Matches English; folder quoted with straight quotes, interpolations exact. |  |
| `studioLoreNonEntryRemove` | ko | K | Matches English Remove; differs deliberately from Delete since the row is not an entry. |  |
| `studioLoreNonEntryRemove` | ja | K | Short row button; 削除 is the ja term used for the history step of the same removal. |  |
| `studioLoreNonEntryRemove` | cn | K | Short label; 移除 matches 'Remove'. |  |
| `studioLoreNonEntryRemove` | zh-Hant | K | Matches English 'Remove'; same term as studioLoreNonEntryRow context. |  |
| `studioLoreNonEntryRemove` | de | K | Matches English 'Remove'; consistent with Entfernen elsewhere. |  |
| `studioLoreNonEntryRemove` | es | K | Matches English 'Remove'. |  |
| `studioLoreNonEntryRemove` | vi | K | 'Gỡ bỏ' differs from 'Xóa' elsewhere but is an accurate remove-from-list label; taste only. |  |
| `studioLoreStepDelete` | ko | K | Matches English step label. |  |
| `studioLoreStepDelete` | ja | K | Matches English and sibling lore step labels. |  |
| `studioLoreStepDelete` | cn | K | Matches English; interpolation intact. |  |
| `studioLoreStepDelete` | zh-Hant | K | Matches English, quoting consistent. |  |
| `studioLoreStepDelete` | de | K | Matches English history step label. |  |
| `studioLoreStepDelete` | es | K | Matches English; quoted name preserved. |  |
| `studioLoreStepDelete` | vi | K | Matches English and studioLoreDeleted. |  |
| `studioLoreStepFolderDelete` | ko | K | Matches English; zero and n branches preserved. |  |
| `studioLoreStepFolderDelete` | ja | K | Both n branches preserved; matches English. |  |
| `studioLoreStepFolderDelete` | cn | K | Matches English; n===0 branch intact. |  |
| `studioLoreStepFolderDelete` | zh-Hant | K | Matches English n===0 and n items branches. |  |
| `studioLoreStepFolderDelete` | de | K | Matches English incl. n=0/1/many branches. |  |
| `studioLoreStepFolderDelete` | es | K | Matches English; n = 0, 1 and plural branches preserved. |  |
| `studioLoreStepFolderDelete` | vi | K | Matches English; n=0 and n>0 branches preserved, no plural needed. |  |
| `studioMembersStepRemove` | ko | K | Matches English; states removal of the member only. |  |
| `studioMembersStepRemove` | ja | K | Matches English and sibling member step labels. |  |
| `studioMembersStepRemove` | cn | K | Matches English; curly quotes match local style. |  |
| `studioMembersStepRemove` | zh-Hant | K | Matches English; 移除 for member removal, character not deleted. |  |
| `studioMembersStepRemove` | de | K | Matches English; removal from group, not character deletion. |  |
| `studioMembersStepRemove` | es | K | 'eliminado' faithfully renders 'Removed' and is ordinary Spanish for removing a list member; the edit to 'quitado' is taste only, no named ... |  |
| `studioMembersStepRemove` | vi | K | Matches English; 'thành viên' term fits group member. |  |
| `studioModAdvLowLevelAskConfirm` | ko | K | Matches English; 켜기 equals studioRiskyTurnOn and pairs with the title 켤까요. |  |
| `studioModAdvLowLevelAskConfirm` | ja | K | Equals ja studioRiskyTurnOn and the title's オンにする wording. |  |
| `studioModAdvLowLevelAskConfirm` | cn | K | 开启 matches studioRiskyTurnOn and the 开启低层级访问？ title. |  |
| `studioModAdvLowLevelAskConfirm` | zh-Hant | K | 開啟 is the established confirm term; matches Turn on. |  |
| `studioModAdvLowLevelAskConfirm` | de | K | Matches English; consistent with title 'Low-Level-Zugriff aktivieren?'. |  |
| `studioModAdvLowLevelAskConfirm` | es | K | Matches English and studioRiskyTurnOn 'Activar'. |  |
| `studioModAdvLowLevelAskConfirm` | vi | K | 'Bật' is a concise confirm label matching English 'Turn on'. |  |
| `studioModAdvRiskyWarning` | ko | K | Matches English; effective warning, register consistent with neighbours. |  |
| `studioModAdvRiskyWarning` | ja | K | Matches English; no added claims. |  |
| `studioModAdvRiskyWarning` | cn | K | Matches English; no added caveat. |  |
| `studioModAdvRiskyWarning` | zh-Hant | K | Matches English warning without added content. |  |
| `studioModAdvRiskyWarning` | de | K | Matches English; formal Sie imperative consistent. |  |
| `studioModAdvRiskyWarning` | es | K | Matches English; tú register consistent. |  |
| `studioModAdvRiskyWarning` | vi | K | Matches English; 'mô-đun' is the locale's module term. |  |
| `studioModAdvSectionRisky` | ko | K | Matches English heading. |  |
| `studioModAdvSectionRisky` | ja | K | Heading matches English. |  |
| `studioModAdvSectionRisky` | cn | K | Heading matches English meaning. |  |
| `studioModAdvSectionRisky` | zh-Hant | K | Heading matches English; 高風險設定 is idiomatic. |  |
| `studioModAdvSectionRisky` | de | K | Matches English heading. |  |
| `studioModAdvSectionRisky` | es | K | Matches English heading. |  |
| `studioModAdvSectionRisky` | vi | K | Short heading matching English. |  |
| `studioModuleListDeleted` | ko | K | Matches English; 제거 fits the Removed wording and the app verified the removal. |  |
| `studioModuleListDeleted` | ja | K | Matches English; 削除 is the ja term for removal throughout, polite register, no unguaranteed claim. |  |
| `studioModuleListDeleted` | cn | K | Matches English; straight quotes, no unguaranteed claim. |  |
| `studioModuleListDeleted` | zh-Hant | K | Matches English, quotes and function intact, 移除 fits module removal. |  |
| `studioModuleListDeleted` | de | K | Matches English; 'entfernt' fits a list-row removal, interpolation intact. |  |
| `studioModuleListDeleted` | es | K | Matches English, and 'quitó' matches the 'Removed' wording. No unguaranteed claim. |  |
| `studioModuleListDeleted` | vi | K | Matches English; 'Đã xóa' is the established removal verb in vi Studio strings. |  |
| `studioPortraitRemoved` | ko | K | Matches English 'Removed the photo'; term 사진 consistent with studioStepPortraitRemove. |  |
| `studioPortraitRemoved` | ja | K | Matches English; 写真 agrees with neighboring studioPortraitAdd and studioPortraitOthers. |  |
| `studioPortraitRemoved` | cn | K | Matches English; 照片 consistent with sibling portrait photo strings. |  |
| `studioPortraitRemoved` | zh-Hant | K | Matches English; 照片 mirrors the English 'photo' and sits with studioPortraitPromoted. |  |
| `studioPortraitRemoved` | de | K | Matches English; 'Foto' consistent with other Studio photo strings. |  |
| `studioPortraitRemoved` | es | K | Matches English; 'foto' is consistent with studioPortraitPromoted in es. |  |
| `studioPortraitRemoved` | vi | K | Matches English and 'ảnh' term used by studioPortraitAdd/Promoted neighbours. |  |
| `studioPresetFolderDelete` | ko | K | Short menu label matching English. |  |
| `studioPresetFolderDelete` | ja | K | Short menu label matching English; folder term consistent. |  |
| `studioPresetFolderDelete` | cn | K | Short menu label, matches English and sibling folder keys. |  |
| `studioPresetFolderDelete` | zh-Hant | K | Short menu label matching English; 資料夾 used consistently. |  |
| `studioPresetFolderDelete` | de | K | Short menu label, matches English. |  |
| `studioPresetFolderDelete` | es | K | Short menu label matching English; 'Eliminar' is the dominant delete verb in es. |  |
| `studioPresetFolderDelete` | vi | K | Standard label; 'thư mục' consistent across vi. |  |
| `studioPresetFolderDeleteConfirm` | ko | K | Keeps count and 'no preset deleted' consequence; sane for 0, 1 and many. Plural not needed in Korean. |  |
| `studioPresetFolderDeleteConfirm` | ja | K | Keeps count and 'no preset deleted' consequence; 「フォルダなし」 matches studioPresetNoFolder; count 0 reads fine. |  |
| `studioPresetFolderDeleteConfirm` | cn | K | Keeps move-not-delete consequence; Chinese needs no plural branch, count 0 reads sanely. |  |
| `studioPresetFolderDeleteConfirm` | zh-Hant | K | Keeps consequence and no-preset-deleted statement; 預設集 and 無資料夾 match locale labels; count 0/1/many reads fine. |  |
| `studioPresetFolderDeleteConfirm` | de | K | Keeps consequence and 'no preset deleted'; count 1/0/many handled; 'Voreinstellung' and 'Kein Ordner' match de.ts terms. |  |
| `studioPresetFolderDeleteConfirm` | es | K | Matches English, keeps singular/plural branch and the 'no preset deleted' consequence; 'preset' matches es usage. |  |
| `studioPresetFolderDeleteConfirm` | vi | K | Meaning, count and no-preset-deleted consequence preserved; 'cài đặt trước' and 'Không có thư mục' match the preset-list neighbours. Count ... |  |
| `studioPresetIconRemove` | ko | K | Short button label matching English. |  |
| `studioPresetIconRemove` | ja | K | Matches English; effective button label. |  |
| `studioPresetIconRemove` | cn | K | Matches English; 移除 consistent with sibling remove labels. |  |
| `studioPresetIconRemove` | zh-Hant | K | Matches English, standard term 圖示. |  |
| `studioPresetIconRemove` | de | K | Short button label, matches English. |  |
| `studioPresetIconRemove` | es | K | Matches English; 'Quitar' mirrors 'Remove'. |  |
| `studioPresetIconRemove` | vi | K | Matches English; short button label. |  |
| `studioPresetTemplateRemoveItem` | ko | K | Accessible name keeps ${item}; matches English. |  |
| `studioPresetTemplateRemoveItem` | ja | K | Matches English; interpolation intact; names the item for the aria label. |  |
| `studioPresetTemplateRemoveItem` | cn | K | Matches English aria-label; interpolation intact. |  |
| `studioPresetTemplateRemoveItem` | zh-Hant | K | Accessible name keeps item interpolation; 移除 matches English. |  |
| `studioPresetTemplateRemoveItem` | de | K | Accessible name keeps item interpolation; matches English. |  |
| `studioPresetTemplateRemoveItem` | es | K | Matches English aria label with interpolation intact. |  |
| `studioPresetTemplateRemoveItem` | vi | K | Matches English; interpolation intact, suits aria-label. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | ko | K | Uses 글로벌 노트, the same term as labels at the other global note keys. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | ja | K | Matches English; グローバルノート agrees with the ja table's globalNote term. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | cn | K | Matches English; 全局备注 consistent across warning siblings. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | zh-Hant | K | Matches English; 全域備註 equals the locale's globalNote label. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | de | K | Matches English; 'Globale Notiz' matches de.ts item label. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | es | K | Faithful to English; 'nota global' is consistent across the warning set. |  |
| `studioPresetTemplateWarnMultipleGlobalNote` | vi | K | 'Ghi chú chung' matches the global note item label in vi. |  |
| `studioPresetTemplateWarnMultipleMain` | ko | K | Uses 메인 프롬프트, consistent with existing labels. |  |
| `studioPresetTemplateWarnMultipleMain` | ja | K | Matches English; メインプロンプト agrees with the ja table's mainPrompt term. |  |
| `studioPresetTemplateWarnMultipleMain` | cn | K | Matches English; 主提示词 consistent with locale. |  |
| `studioPresetTemplateWarnMultipleMain` | zh-Hant | K | Matches English; 主要提示詞 equals the locale's main prompt label. |  |
| `studioPresetTemplateWarnMultipleMain` | de | K | Matches English; 'Haupt-Anweisung' matches de.ts mainPrompt term. |  |
| `studioPresetTemplateWarnMultipleMain` | es | K | Faithful to English; 'prompt principal' is consistent with the sibling warning. |  |
| `studioPresetTemplateWarnMultipleMain` | vi | K | 'Lời nhắc chính' matches the main item label in vi. |  |
| `studioPresetTemplateWarnNoChatEnd` | ko | K | Quotes 채팅 끝까지, which matches the untilChatEnd option label. |  |
| `studioPresetTemplateWarnNoChatEnd` | ja | K | Matches English; 「チャット終了まで」 equals the untilChatEnd option label. |  |
| `studioPresetTemplateWarnNoChatEnd` | cn | K | Quoted label matches untilChatEnd option text exactly; meaning matches English. |  |
| `studioPresetTemplateWarnNoChatEnd` | zh-Hant | K | 「直到對話結束」 matches the untilChatEnd option label in the locale. |  |
| `studioPresetTemplateWarnNoChatEnd` | de | K | 'Bis zum Chat-Ende' matches the untilChatEnd option label in de.ts. |  |
| `studioPresetTemplateWarnNoChatEnd` | es | K | Matches English; 'Hasta el Fin del Chat' is identical to the es untilChatEnd option label. |  |
| `studioPresetTemplateWarnNoChatEnd` | vi | K | Quoted option text equals vi untilChatEnd label exactly. |  |
| `studioPresetTemplateWarnNoDescription` | ko | K | Matches English, no unguaranteed claim. |  |
| `studioPresetTemplateWarnNoDescription` | ja | K | Matches English, advisory absence statement, consistent with sibling warnings. |  |
| `studioPresetTemplateWarnNoDescription` | cn | K | Matches English and sibling warnings. |  |
| `studioPresetTemplateWarnNoDescription` | zh-Hant | K | Matches English, no unguaranteed claim. |  |
| `studioPresetTemplateWarnNoDescription` | de | K | Matches English, no unguaranteed claim. |  |
| `studioPresetTemplateWarnNoDescription` | es | K | Matches English; clear and consistent with sibling warnings. |  |
| `studioPresetTemplateWarnNoDescription` | vi | K | Matches English, no unguaranteed claim. |  |
| `studioPresetTemplateWarnNoGlobalNote` | ko | K | Matches English; term consistent with 글로벌 노트 labels. |  |
| `studioPresetTemplateWarnNoGlobalNote` | ja | K | Matches English and the ja globalNote term. |  |
| `studioPresetTemplateWarnNoGlobalNote` | cn | K | Matches English and sibling warnings. |  |
| `studioPresetTemplateWarnNoGlobalNote` | zh-Hant | K | Matches English and the locale's 全域備註 term. |  |
| `studioPresetTemplateWarnNoGlobalNote` | de | K | Matches English; term matches 'Globale Notiz'. |  |
| `studioPresetTemplateWarnNoGlobalNote` | es | K | Matches English; term consistent with the multiple-global-note warning. |  |
| `studioPresetTemplateWarnNoGlobalNote` | vi | K | Matches English and the vi global note label. |  |
| `studioPresetTemplateWarnNoLorebook` | ko | K | Matches English; 로어북 is the established term. |  |
| `studioPresetTemplateWarnNoLorebook` | ja | K | Matches English; ロアブック is the ja term used for lorebook. |  |
| `studioPresetTemplateWarnNoLorebook` | cn | K | 世界书 is the locale's established lorebook term; matches English. |  |
| `studioPresetTemplateWarnNoLorebook` | zh-Hant | K | Lorebook is the file's dominant term for the item type label; matches English. |  |
| `studioPresetTemplateWarnNoLorebook` | de | K | Matches English; 'Lore-Buch' is the dominant de.ts term. |  |
| `studioPresetTemplateWarnNoLorebook` | es | K | Matches English; 'libro de lore' is an established es term. |  |
| `studioPresetTemplateWarnNoLorebook` | vi | K | 'Lorebook' matches the vi item label for lorebook. |  |
| `studioPresetTemplateWarnNoMain` | ko | K | Matches English; 메인 프롬프트 consistent. |  |
| `studioPresetTemplateWarnNoMain` | ja | K | Matches English and the ja mainPrompt term. |  |
| `studioPresetTemplateWarnNoMain` | cn | K | Matches English and sibling warnings. |  |
| `studioPresetTemplateWarnNoMain` | zh-Hant | K | Matches English and the locale's 主要提示詞 term. |  |
| `studioPresetTemplateWarnNoMain` | de | K | Matches English; term matches 'Haupt-Anweisung'. |  |
| `studioPresetTemplateWarnNoMain` | es | K | Matches English; consistent 'prompt principal' term. |  |
| `studioPresetTemplateWarnNoMain` | vi | K | Matches English and the vi main item label. |  |
| `studioPresetTemplateWarnUnconnected` | ko | K | Interpolation [${list}] intact; meaning matches English. |  |
| `studioPresetTemplateWarnUnconnected` | ja | K | Matches English; list interpolation kept in brackets. |  |
| `studioPresetTemplateWarnUnconnected` | cn | K | Matches English; list interpolation intact. |  |
| `studioPresetTemplateWarnUnconnected` | zh-Hant | K | Interpolation and brackets intact; full-width colon, meaning matches English. |  |
| `studioPresetTemplateWarnUnconnected` | de | K | Interpolation [${list}] intact; meaning matches English. |  |
| `studioPresetTemplateWarnUnconnected` | es | K | Matches English with list interpolation intact. |  |
| `studioPresetTemplateWarnUnconnected` | vi | K | Interpolation and brackets intact; meaning matches English. |  |
| `studioPresetUndone` | ko | K | Matches English and sibling studioPresetUndoRefused/Failed register. |  |
| `studioPresetUndone` | ja | K | Matches English; accurate since shown only after revert succeeded. |  |
| `studioPresetUndone` | cn | K | Matches English; 撤销 consistent with sibling preset undo strings. |  |
| `studioPresetUndone` | zh-Hant | K | Matches English; 復原 is the locale's undo term, as in sibling studioPresetUndoRefused. |  |
| `studioPresetUndone` | de | K | Matches English; standard 'rückgängig gemacht'. |  |
| `studioPresetUndone` | es | K | Matches English; 'deshecho' is the local undo term. |  |
| `studioPresetUndone` | vi | K | Matches English; 'hoàn tác' is the consistent undo term. |  |
| `studioRegexDelete` | ko | K | Short menu label. |  |
| `studioRegexDelete` | ja | K | Standard menu label matching English. |  |
| `studioRegexDelete` | cn | K | Standard label. |  |
| `studioRegexDelete` | zh-Hant | K | Standard menu label 刪除. |  |
| `studioRegexDelete` | de | K | Short menu label, matches English. |  |
| `studioRegexDelete` | es | K | Standard menu label matching English. |  |
| `studioRegexDelete` | vi | K | Standard menu label. |  |
| `studioRegexDeleted` | ko | K | Matches English; same pattern as sibling toast strings. |  |
| `studioRegexDeleted` | ja | K | Matches English; interpolation intact. Straight-quote style is mixed with other ja strings, taste only. |  |
| `studioRegexDeleted` | cn | K | Matches English; delete is undoable and toast offers Undo. |  |
| `studioRegexDeleted` | zh-Hant | K | Matches English; 「」 quoting is the locale's convention. |  |
| `studioRegexDeleted` | de | K | Matches English; interpolation intact; app verified the removal. |  |
| `studioRegexDeleted` | es | K | Matches English; deletion is undoable and the text claims only the delete. |  |
| `studioRegexDeleted` | vi | K | Matches English; interpolation intact, same style as sibling vi strings. |  |
| `studioRegexStepDelete` | ko | K | Past-tense history line, parallel to studioRegexStepAdd. |  |
| `studioRegexStepDelete` | ja | K | Matches English history line; interpolation intact. |  |
| `studioRegexStepDelete` | cn | K | Matches English history line. |  |
| `studioRegexStepDelete` | zh-Hant | K | History line matches English; same term and quoting as the toast. |  |
| `studioRegexStepDelete` | de | K | Matches English history wording. |  |
| `studioRegexStepDelete` | es | K | Matches English history line; interpolation intact. |  |
| `studioRegexStepDelete` | vi | K | Matches English and sibling vi regex step lines ('Đã đổi ...'). |  |
| `studioRestoreConfirm` | ko | K | Short button label, matches studioHistoryRestoreItem term. |  |
| `studioRestoreConfirm` | ja | K | Standard confirm button, 復元 matches the ja restore term. |  |
| `studioRestoreConfirm` | cn | K | 恢复 matches title/body and studioHistoryRestoreItem in this locale. |  |
| `studioRestoreConfirm` | zh-Hant | K | Button 還原 consistent with studioHistoryRestoreItem. |  |
| `studioRestoreConfirm` | de | K | Standard button label, matches English. |  |
| `studioRestoreConfirm` | es | K | Standard button label matching English and es 'Restaurar' usage. |  |
| `studioRestoreConfirm` | vi | K | 'Khôi phục' is the established restore term in vi. |  |
| `studioRiskyAnnounce` | ko | K | Matches English 'on' announcement; ${name} intact. |  |
| `studioRiskyAnnounce` | ja | K | Matches English; announces flag turned on, accurate after a successful write. |  |
| `studioRiskyAnnounce` | cn | K | Matches English; clear state announcement. |  |
| `studioRiskyAnnounce` | zh-Hant | K | Matches English, interpolation intact, state announced correctly. |  |
| `studioRiskyAnnounce` | de | K | Terse announcement mirrors English '${name} on'; effective. |  |
| `studioRiskyAnnounce` | es | K | Matches English terse announcement; interpolation intact. |  |
| `studioRiskyAnnounce` | vi | K | Matches English; short screen-reader status. |  |
| `studioRiskyAskEscape` | ko | K | Uses 출력 이스케이프, same as the escapeOutput label. |  |
| `studioRiskyAskEscape` | ja | A | Inconsistent terminal punctuation: 93 ja strings use full-width ？, only 3 use ASCII ?. Wording unchanged. | 出力エスケープをオンにしますか? -> 出力エスケープをオンにしますか？ |
| `studioRiskyAskEscape` | cn | A | Term mismatch: the flag label is 转义输出 (escapeOutput); also ASCII ? replaced by full-width ？ as in sibling dialog titles. | 开启输出转义? -> 开启转义输出？ |
| `studioRiskyAskEscape` | zh-Hant | A | Wrong term order: the locale's escapeOutput label is 跳脫輸出; also half-width ? where the file uses full-width ？. | 開啟輸出跳脫? -> 開啟跳脫輸出？ |
| `studioRiskyAskEscape` | de | A | Wrong/inconsistent term: switch label is language.escapeOutput 'Ausgabe maskieren', not 'Ausgabe-Escape'. | Ausgabe-Escape einschalten? -> "Ausgabe maskieren" einschalten? |
| `studioRiskyAskEscape` | es | K | Matches English question title; terminology consistent with explanation. |  |
| `studioRiskyAskEscape` | vi | K | 'Thoát đầu ra' matches the vi escapeOutput label. |  |
| `studioRiskyAskLow` | ko | A | Inconsistent term: 낮은 수준 접근 here, but 저수준 접근 in the lowLevelAccess label and studioModAdvLowLevelAskTitle. | 낮은 수준 접근을 켤까요? -> 저수준 접근을 켤까요? |
| `studioRiskyAskLow` | ja | A | Inconsistent punctuation: sibling studioModAdvLowLevelAskTitle uses full-width ？. Wording unchanged. | 低レベルアクセスをオンにしますか? -> 低レベルアクセスをオンにしますか？ |
| `studioRiskyAskLow` | cn | A | Inconsistent term: locale uses 低层级访问 for Low Level Access (lowLevelAccess label, studioModAdvLowLevelAskTitle); also full-width punctuation. | 开启低级访问? -> 开启低层级访问？ |
| `studioRiskyAskLow` | zh-Hant | A | Punctuation consistency with studioModAdvLowLevelAskTitle full-width ？. Term unchanged. | 開啟低階存取? -> 開啟低階存取？ |
| `studioRiskyAskLow` | de | K | 'Low-Level-Zugriff' matches the de.ts label lowLevelAccess. |  |
| `studioRiskyAskLow` | es | K | Matches English question title; 'acceso de bajo nivel' is the established term. |  |
| `studioRiskyAskLow` | vi | K | 'Truy cập cấp thấp' matches the vi lowLevelAccess label. |  |
| `studioRiskyAskUtility` | ko | K | Uses 유틸리티 봇, same as the utilityBot label. |  |
| `studioRiskyAskUtility` | ja | A | Inconsistent punctuation: ja convention is full-width ？ (93 vs 3). Wording unchanged. | ユーティリティボットをオンにしますか? -> ユーティリティボットをオンにしますか？ |
| `studioRiskyAskUtility` | cn | A | Punctuation consistency: sibling dialog title studioModAdvLowLevelAskTitle uses full-width ？. Term unchanged. | 开启工具机器人? -> 开启工具机器人？ |
| `studioRiskyAskUtility` | zh-Hant | A | Inconsistent term: the locale's utilityBot label is 工具型 Bot, not 工具機器人; half-width ? fixed to ？. | 開啟工具機器人? -> 開啟工具型 Bot？ |
| `studioRiskyAskUtility` | de | A | Inconsistent term: switch label is language.utilityBot 'Dienstbot', not 'Utility-Bot'. | Utility-Bot einschalten? -> Dienstbot einschalten? |
| `studioRiskyAskUtility` | es | K | Matches English question title. |  |
| `studioRiskyAskUtility` | vi | K | 'Bot tiện ích' matches the vi utilityBot label. |  |
| `studioRiskyEscapeExplain` | ko | K | Keeps every claim and the literal {{…}} token; matches English. |  |
| `studioRiskyEscapeExplain` | ja | K | Keeps every consequence and the literal {{…}} token; matches English. |  |
| `studioRiskyEscapeExplain` | cn | A | cn prose uses full-width commas (925 vs 29 ASCII between Hanzi). Meaning and {{…}} token unchanged. | 回复会一次性送达而不是流式传输,回复中的大括号和圆括号会保留为纯文本,因此回复无法运行 {{…}} 命令。 -> 回复会一次性送达而不是流式传输，回复中的大括号和圆括号会保留为纯文本，因此回复无法运行 {{…}} 命令。 |
| `studioRiskyEscapeExplain` | zh-Hant | A | zh-Hant prose uses full-width commas (940 vs 29 ASCII). Meaning and {{…}} token unchanged. | 回覆會一次性送達而不是串流,回覆中的大括號和圓括號會保留為純文字,因此回覆無法執行 {{…}} 指令。 -> 回覆會一次性送達而不是串流，回覆中的大括號和圓括號會保留為純文字，因此回覆無法執行 {{…}} 指令。 |
| `studioRiskyEscapeExplain` | de | K | Faithful to English, {{…}} preserved. |  |
| `studioRiskyEscapeExplain` | es | K | Faithful to English, keeps all consequences and the literal {{…}} token. |  |
| `studioRiskyEscapeExplain` | vi | K | Faithful to English, {{…}} literal preserved, no consequence lost. |  |
| `studioRiskyLowConsequence` | ko | K | Keeps the full consequence (AI model and storage direct access); wording matches studioModuleListConvertLowLevel. |  |
| `studioRiskyLowConsequence` | ja | K | Matches English; AI モデル and ストレージ agree with the ja low-level-access warning elsewhere. |  |
| `studioRiskyLowConsequence` | cn | A | Register: surrounding Studio strings (studioModAdvLowLevelAskBody, studioScriptsImportAskBody) use 您, not 你. | 此角色将能够直接访问 AI 模型和你的存储。 -> 此角色将能够直接访问 AI 模型和您的存储。 |
| `studioRiskyLowConsequence` | zh-Hant | A | Register: 你 in a consent dialog whose siblings (studioModAdvLowLevelAskBody, lowLevelAccessConfirm) and the file mostly use 您. | 此角色將能夠直接存取 AI 模型和你的儲存空間。 -> 此角色將能夠直接存取 AI 模型和您的儲存空間。 |
| `studioRiskyLowConsequence` | de | K | Character Studio keys use du (23 vs 10 Sie); module flow is a different screen. Meaning matches English. |  |
| `studioRiskyLowConsequence` | es | K | Faithful to English; keeps the full capability consequence. |  |
| `studioRiskyLowConsequence` | vi | K | Matches English and the vi lowLevelAccessConfirm wording; 'mô hình AI' used correctly. |  |
| `studioRiskyTitle` | ko | K | Short heading matching English. |  |
| `studioRiskyTitle` | ja | K | Short heading matching English. |  |
| `studioRiskyTitle` | cn | K | Matches English heading. |  |
| `studioRiskyTitle` | zh-Hant | K | Matches English, short heading. |  |
| `studioRiskyTitle` | de | K | Matches English heading. |  |
| `studioRiskyTitle` | es | K | Heading matches English. |  |
| `studioRiskyTitle` | vi | K | Matches English heading. |  |
| `studioRiskyTurnOn` | ko | K | Short confirm button matching English. |  |
| `studioRiskyTurnOn` | ja | K | Matches English; オンにする agrees with the title verbs. |  |
| `studioRiskyTurnOn` | cn | K | 开启 matches studioModAdvLowLevelAskConfirm; fine button. |  |
| `studioRiskyTurnOn` | zh-Hant | K | Matches English; 開啟 consistent with sibling studioModAdvLowLevelAskConfirm. |  |
| `studioRiskyTurnOn` | de | K | Matches English button and 'einschalten' in the titles. |  |
| `studioRiskyTurnOn` | es | K | Confirm button matches English and the 'Activar' verb in the titles. |  |
| `studioRiskyTurnOn` | vi | K | Short confirm button matching English. |  |
| `studioRiskyWarn` | ko | K | Matches English; same 요 register as neighbouring studioRisky strings. |  |
| `studioRiskyWarn` | ja | K | Matches English advice, polite register, nothing added or dropped. |  |
| `studioRiskyWarn` | cn | K | Matches English; no pronoun, register neutral. |  |
| `studioRiskyWarn` | zh-Hant | K | Matches English, no pronoun, full-width punctuation. |  |
| `studioRiskyWarn` | de | K | Same-screen Studio strings use du; matches English and makes no unguaranteed claim. |  |
| `studioRiskyWarn` | es | K | Matches English advice; tu register consistent with es file. |  |
| `studioRiskyWarn` | vi | K | Matches English advice; register consistent. |  |
| `studioScriptDeletedList` | ko | K | Count form is correct for any n; ${mode} and ${n} intact. |  |
| `studioScriptDeletedList` | ja | K | Matches English; no singular/plural split needed in Japanese; interpolations intact. |  |
| `studioScriptDeletedList` | cn | K | Matches English; Chinese needs no plural branch. |  |
| `studioScriptDeletedList` | zh-Hant | K | No plural needed in Chinese; 觸發器 consistent with sibling studio keys. |  |
| `studioScriptDeletedList` | de | K | Singular/plural handled; 'Trigger' consistent with Studio de strings. |  |
| `studioScriptDeletedList` | es | K | Matches English singular/plural logic and the es 'activador' term used across the trigger keys. |  |
| `studioScriptDeletedList` | vi | K | Vietnamese has no plural inflection; 'trigger' matches vi usage in studioScriptsRowRestored. |  |
| `studioScriptDeletedRows` | ko | K | Both branches preserved with correct interpolations. |  |
| `studioScriptDeletedRows` | ja | K | Matches English branch logic and interpolations. |  |
| `studioScriptDeletedRows` | cn | K | Branch logic and straight-quoted name preserved; matches English. |  |
| `studioScriptDeletedRows` | zh-Hant | K | Branches n<=1 and n>1 preserved; 「」 quoting and 觸發器 consistent. |  |
| `studioScriptDeletedRows` | de | K | Logic and interpolations match English. |  |
| `studioScriptDeletedRows` | es | K | Matches English branch logic; interpolations intact. |  |
| `studioScriptDeletedRows` | vi | K | Both branches match English; quoted name preserved. |  |
| `studioScriptStep.Delete` | ko | K | Both branches match English; consistent with studioRegexStepDelete. |  |
| `studioScriptStep.Delete` | ja | K | Matches English for n<=1 and n>1; interpolations intact. |  |
| `studioScriptStep.Delete` | cn | K | Matches English for one and many. |  |
| `studioScriptStep.Delete` | zh-Hant | K | Both branches match English; consistent terms. |  |
| `studioScriptStep.Delete` | de | K | Branches and interpolations match English. |  |
| `studioScriptStep.Delete` | es | K | Matches English branches with correct plural 'activadores'. |  |
| `studioScriptStep.Delete` | vi | K | Both branches match English; consistent with 'Đã xóa' siblings. |  |
| `studioScriptsEventDeleted` | ko | K | Single and count branches match English; consistent with studioScriptsEventRestored. |  |
| `studioScriptsEventDeleted` | ja | K | Matches English both branches; accurate after write succeeded. |  |
| `studioScriptsEventDeleted` | cn | K | Matches English; 事件 consistent with studioScriptsEvents. |  |
| `studioScriptsEventDeleted` | zh-Hant | K | Both branches match English with the quoted name; 事件 fine. |  |
| `studioScriptsEventDeleted` | de | K | Branches match English; 'Ereignisse' consistent with restore strings. |  |
| `studioScriptsEventDeleted` | es | K | Matches English branches; singular and plural forms correct. |  |
| `studioScriptsEventDeleted` | vi | K | Both branches match English; 'sự kiện' consistent with restore strings. |  |
| `studioScriptsImportAskConfirm` | ko | K | Maintainer term 임포트, matches the dialog title. |  |
| `studioScriptsImportAskConfirm` | ja | K | Standard button; インポート is the ja import term. |  |
| `studioScriptsImportAskConfirm` | cn | K | 导入 matches import terminology in this locale. |  |
| `studioScriptsImportAskConfirm` | zh-Hant | K | Button 匯入 is the locale's import term. |  |
| `studioScriptsImportAskConfirm` | de | K | Standard button label, matches English. |  |
| `studioScriptsImportAskConfirm` | es | K | Button label matches English; 'Importar' is standard. |  |
| `studioScriptsImportAskConfirm` | vi | K | 'Nhập' is the vi import term; short button label. |  |
| `studioScriptsModeAskConfirm` | ko | K | Button matches English 'Replace'; the body states the replacement. |  |
| `studioScriptsModeAskConfirm` | ja | K | Button 置き換える matches English Replace and the dialog's replace-triggers body. |  |
| `studioScriptsModeAskConfirm` | cn | K | 替换 matches title and body of the dialog. |  |
| `studioScriptsModeAskConfirm` | zh-Hant | K | 取代 matches the body studioScriptsModeAskBody's 將被取代 wording. |  |
| `studioScriptsModeAskConfirm` | de | K | Matches English 'Replace' and the body wording 'ersetzt'. |  |
| `studioScriptsModeAskConfirm` | es | K | Button matches English and the body's 'reemplazarán' wording. |  |
| `studioScriptsModeAskConfirm` | vi | K | 'Thay thế' matches English Replace. |  |
| `studioScriptsRowRemoved` | ko | K | Matches English 'Removed'; the same toast also uses Restore/Undo actions. |  |
| `studioScriptsRowRemoved` | ja | K | Matches English; 削除 is the consistent ja removal verb. |  |
| `studioScriptsRowRemoved` | cn | K | Matches English; 已移除 consistent with other removal toasts. |  |
| `studioScriptsRowRemoved` | zh-Hant | K | Matches English; 已移除「name」 same as sibling removal strings. |  |
| `studioScriptsRowRemoved` | de | K | Matches English; interpolation intact. |  |
| `studioScriptsRowRemoved` | es | K | Matches English 'Removed'; no overclaim. |  |
| `studioScriptsRowRemoved` | vi | K | Matches English; restore/undo siblings use the same 'Đã xóa' style. |  |
| `studioStepAssetDeleteMany` | ko | K | Count form valid for 1 and many; 에셋 is the established term. |  |
| `studioStepAssetDeleteMany` | ja | K | Matches English; terse history line, count interpolated, no plural needed in ja. |  |
| `studioStepAssetDeleteMany` | cn | K | Matches English; 资源 is the locale's asset term. |  |
| `studioStepAssetDeleteMany` | zh-Hant | K | Matches English; 資源 is the term used by sibling asset step lines. |  |
| `studioStepAssetDeleteMany` | de | A | Plural form: n=1 renders '1 Assets'; English handles singular and the count can be 1. | (n) => '${n} Assets gelöscht' -> (n: number) => n === 1 ? '1 Asset gelöscht' : '${n} Assets gelöscht' |
| `studioStepAssetDeleteMany` | es | A | Plural form: n=1 renders ungrammatical 'Se eliminaron 1 recursos'; English branches on n===1 and es sibling RemoveExtras does too. | (n) => 'Se eliminaron ${n} recursos' -> (n: number) => n === 1 ? 'Se eliminó ${n} recurso' : 'Se eliminaron ${n} recursos' |
| `studioStepAssetDeleteMany` | vi | K | 'tài nguyên' consistent with studioStepAssetMove/Add; no plural needed in vi. |  |
| `studioStepAssetDeleteOne` | ko | K | Matches English; ${name} intact. |  |
| `studioStepAssetDeleteOne` | ja | K | Matches English history line. |  |
| `studioStepAssetDeleteOne` | cn | K | Matches English. |  |
| `studioStepAssetDeleteOne` | zh-Hant | K | Matches English and sibling asset lines. |  |
| `studioStepAssetDeleteOne` | de | K | Matches English. |  |
| `studioStepAssetDeleteOne` | es | K | Matches English history line. |  |
| `studioStepAssetDeleteOne` | vi | K | Matches English; interpolation intact. |  |
| `studioStepAssetRemoveExtras` | ko | K | Matches English with ${n} and ${name} intact; no plural needed in Korean. |  |
| `studioStepAssetRemoveExtras` | ja | K | Matches English; both interpolations kept; 余分なコピー is clear. |  |
| `studioStepAssetRemoveExtras` | cn | K | Matches English; count and name interpolations intact. |  |
| `studioStepAssetRemoveExtras` | zh-Hant | K | Matches English; no plural needed; 資源/副本 consistent. |  |
| `studioStepAssetRemoveExtras` | vi | K | Matches English; 'bản dư' acceptable for extra copies, no plural inflection in vi. |  |
| `studioStepFolderDelete` | ko | K | Matches English, ${name} intact. |  |
| `studioStepFolderDelete` | ja | K | Matches English history line. |  |
| `studioStepFolderDelete` | cn | K | Matches English and sibling folder step lines. |  |
| `studioStepFolderDelete` | zh-Hant | K | Matches English; 資料夾 consistent. |  |
| `studioStepFolderDelete` | de | K | Matches English; 'Ordner' consistent. |  |
| `studioStepFolderDelete` | es | K | Matches English history line. |  |
| `studioStepFolderDelete` | vi | K | Matches English; 'thư mục' consistent with studioAssetFolderDeletedToast. |  |
| `studioStepGreetingRemove` | ko | K | Uses the maintainer term 첫 메시지; matches English. |  |
| `studioStepGreetingRemove` | ja | K | Matches English; 最初のメッセージ is consistent with the ja first-message term. |  |
| `studioStepGreetingRemove` | cn | K | 初始消息 consistent with other greeting step lines. |  |
| `studioStepGreetingRemove` | zh-Hant | K | 開局訊息 is the locale's first-message term across the file. |  |
| `studioStepGreetingRemove` | de | K | Matches English; 'Erste Nachricht' consistent with toast. |  |
| `studioStepGreetingRemove` | es | K | Matches English; 'Primer mensaje' is the local term for first message. |  |
| `studioStepGreetingRemove` | vi | K | 'tin nhắn đầu tiên' consistent with sibling greeting step lines. |  |
| `studioStepPortraitRemove` | ko | K | Korean 사진 is consistent with studioPortraitRemoved and the UI object; English term differs. |  |
| `studioStepPortraitRemove` | ja | K | ポートレート agrees with studioStepPortraitAdd and Main siblings; matches English. English term inconsistency noted. |  |
| `studioStepPortraitRemove` | cn | K | cn matches the English 'Portrait'; English term differs from 'photo' in studioPortraitRemoved, so cn mirrors the English inconsistency. |  |
| `studioStepPortraitRemove` | zh-Hant | K | Mirrors English 'Portrait' and sibling studioStepPortraitAdd/Main (肖像); English inconsistency is the cause. |  |
| `studioStepPortraitRemove` | de | K | Faithful to English 'Portrait removed'; term inconsistency originates in English (see enDefect). |  |
| `studioStepPortraitRemove` | es | K | Matches English as it stands; the portrait/photo inconsistency originates in English. |  |
| `studioStepPortraitRemove` | vi | K | vi consistently uses 'ảnh chân dung' for step lines; matches English as it stands. |  |
| `studioStepRestoreDeleted` | ko | K | Matches English history line. |  |
| `studioStepRestoreDeleted` | ja | K | Matches English history line. |  |
| `studioStepRestoreDeleted` | cn | K | Matches English history line. |  |
| `studioStepRestoreDeleted` | zh-Hant | K | Matches English; 還原 is the locale's restore term. |  |
| `studioStepRestoreDeleted` | de | K | Matches English. |  |
| `studioStepRestoreDeleted` | es | K | Matches English history line. |  |
| `studioStepRestoreDeleted` | vi | K | Matches English; consistent restore term. |  |
| `studioTgCarryOverwrite` | ko | K | Keeps the replace consequence and ${key}; 이어받기 matches sibling carry strings. |  |
| `studioTgCarryOverwrite` | ja | K | Keeps the replace-saved-values consequence; matches English. |  |
| `studioTgCarryOverwrite` | cn | K | Keeps the replace consequence; 沿用 consistent across carry keys. |  |
| `studioTgCarryOverwrite` | zh-Hant | K | Matches English and keeps the replace consequence; 沿用 consistent with sibling carry keys. |  |
| `studioTgCarryOverwrite` | de | K | Matches English; 'Übernehmen' consistent with other carry strings. |  |
| `studioTgCarryOverwrite` | es | K | Matches English; 'Conservar' agrees with the es carry button 'Conservar valores' and neighbouring keys. |  |
| `studioTgCarryOverwrite` | vi | K | Matches English; 'Giữ lại' consistent with vi studioTgCarryYes and other carry strings. |  |
| `studioTgCarryUndo` | ko | K | Matches English and the 이어받기 family. |  |
| `studioTgCarryUndo` | ja | K | Button matches English; 引き継ぎ term consistent across the carry strings. |  |
| `studioTgCarryUndo` | cn | K | Matches English; 撤销沿用 consistent. |  |
| `studioTgCarryUndo` | zh-Hant | K | Matches English; 復原沿用 consistent with studioTgCarryUndone. |  |
| `studioTgCarryUndo` | de | K | Consistent with 'Übernahme' terms in the carry banner. |  |
| `studioTgCarryUndo` | es | K | Matches English and the es carry terminology ('conservación'). |  |
| `studioTgCarryUndo` | vi | K | Consistent with the vi 'giữ lại' rendering of carry across the banner. |  |
| `studioTgCarryUndoGone` | ko | K | Matches English; states only the cause the app knows. |  |
| `studioTgCarryUndoGone` | ja | K | Matches English refusal; claims only that undo is no longer possible here. |  |
| `studioTgCarryUndoGone` | cn | K | Matches English refusal; no extra claim. |  |
| `studioTgCarryUndoGone` | zh-Hant | K | Matches English, states only the known 'gone' cause. |  |
| `studioTgCarryUndoGone` | de | K | Matches English; states only the known cause. |  |
| `studioTgCarryUndoGone` | es | K | Matches English; states only the known 'gone' cause. |  |
| `studioTgCarryUndoGone` | vi | K | Matches English; same refusal pattern as studioTgUpdateUndoGone. |  |
| `studioTgCarryUndone` | ko | K | Matches English, both sentences preserved. |  |
| `studioTgCarryUndone` | ja | K | Matches English both sentences; accurate after a successful undo. |  |
| `studioTgCarryUndone` | cn | K | Matches English. |  |
| `studioTgCarryUndone` | zh-Hant | K | Matches English including the reopened question. |  |
| `studioTgCarryUndone` | de | K | Matches English. |  |
| `studioTgCarryUndone` | es | K | Matches English; keeps the reopened-question outcome. |  |
| `studioTgCarryUndone` | vi | K | Matches English, both sentences preserved. |  |
| `studioTgDelete` | ko | K | Short button and menu label. |  |
| `studioTgDelete` | ja | K | Standard button/menu label matching English. |  |
| `studioTgDelete` | cn | K | Standard label. |  |
| `studioTgDelete` | zh-Hant | K | Standard label 刪除. |  |
| `studioTgDelete` | de | K | Short label, matches English. |  |
| `studioTgDelete` | es | K | Standard label matching English. |  |
| `studioTgDelete` | vi | K | Standard label. |  |
| `studioTgDeleted` | ko | K | Matches English with the same quote style; ${label} intact. |  |
| `studioTgDeleted` | ja | K | Matches English; interpolation intact; 「」 is ja quoting. |  |
| `studioTgDeleted` | cn | K | Matches English including single quotes. |  |
| `studioTgDeleted` | zh-Hant | K | Matches English; 「」 is the locale's quoting. |  |
| `studioTgDeleted` | de | K | Matches English; quotes follow local Studio convention. |  |
| `studioTgDeleted` | es | K | Matches English; curly quotes mirror the source and es neighbours. |  |
| `studioTgDeleted` | vi | K | Matches English; quotes style matches other studioTg strings. |  |
| `studioTgRemoveOption` | ko | K | Accessible label matching English. |  |
| `studioTgRemoveOption` | ja | K | Matches English aria label; 選択肢 is a fitting term for option. |  |
| `studioTgRemoveOption` | cn | K | Matches English aria-label; 移除 consistent. |  |
| `studioTgRemoveOption` | zh-Hant | K | Matches English as an accessible name. |  |
| `studioTgRemoveOption` | de | K | Accessible name matches English. |  |
| `studioTgRemoveOption` | es | K | Aria label matches English. |  |
| `studioTgRemoveOption` | vi | K | Matches English; suits aria-label. 'Xóa' is the vi removal verb here. |  |
| `studioTgUpdateUndo` | ko | K | Button label matching English; 실행 취소 consistent with sibling strings. |  |
| `studioTgUpdateUndo` | ja | K | Matches English button label. |  |
| `studioTgUpdateUndo` | cn | K | Matches English; 撤销 consistent with undo family. |  |
| `studioTgUpdateUndo` | zh-Hant | K | Matches English; 復原 consistent with undo terms. |  |
| `studioTgUpdateUndo` | de | K | Matches English button. |  |
| `studioTgUpdateUndo` | es | K | Button matches English; 'Deshacer' is consistent. |  |
| `studioTgUpdateUndo` | vi | K | Matches English. |  |
| `studioTgUpdateUndoGone` | ko | K | Matches English; states only the known cause. |  |
| `studioTgUpdateUndoGone` | ja | K | Matches English refusal; no unguaranteed cause claimed. |  |
| `studioTgUpdateUndoGone` | cn | K | Matches English refusal. |  |
| `studioTgUpdateUndoGone` | zh-Hant | K | Matches English, states only the 'gone' cause. |  |
| `studioTgUpdateUndoGone` | de | K | Matches English. |  |
| `studioTgUpdateUndoGone` | es | K | Matches English; states only the known cause. |  |
| `studioTgUpdateUndoGone` | vi | K | Matches English; consistent with the carry equivalent. |  |
| `studioTgUpdateUndone` | ko | K | Matches English success text. |  |
| `studioTgUpdateUndone` | ja | K | Matches English success text. |  |
| `studioTgUpdateUndone` | cn | K | Matches English. |  |
| `studioTgUpdateUndone` | zh-Hant | K | Matches English; consistent undo term. |  |
| `studioTgUpdateUndone` | de | K | Matches English. |  |
| `studioTgUpdateUndone` | es | K | Matches English success text. |  |
| `studioTgUpdateUndone` | vi | K | Matches English. |  |
| `studioToastGreetingDeleted` | ko | K | Uses the maintainer term 첫 메시지; matches English. |  |
| `studioToastGreetingDeleted` | ja | K | Matches English; consistent first-message term. |  |
| `studioToastGreetingDeleted` | cn | K | Matches English; 初始消息 consistent. |  |
| `studioToastGreetingDeleted` | zh-Hant | K | Matches English; 開局訊息 consistent. |  |
| `studioToastGreetingDeleted` | de | K | Matches English. |  |
| `studioToastGreetingDeleted` | es | K | Matches English; same term as the history line. |  |
| `studioToastGreetingDeleted` | vi | K | Matches English and studioStepGreetingRemove term. |  |
| `studioToastUndo` | ko | K | Short action label, same term as other Undo labels. |  |
| `studioToastUndo` | ja | K | Standard undo button label matching English. |  |
| `studioToastUndo` | cn | K | Standard undo button label. |  |
| `studioToastUndo` | zh-Hant | K | Standard undo button label 復原. |  |
| `studioToastUndo` | de | K | Short toast action, matches English. |  |
| `studioToastUndo` | es | K | Standard toast action matching English. |  |
| `studioToastUndo` | vi | K | 'Hoàn tác' is the consistent undo term. |  |
| `subtitlesWarning1` | ko | K | Matches English; model flags known, claim is a requirement, not a guarantee of failure. |  |
| `subtitlesWarning1` | ja | K | Matches English; no unguaranteed claim. |  |
| `subtitlesWarning1` | cn | K | Matches English; clear requirement statement. |  |
| `subtitlesWarning1` | zh-Hant | K | Matches English meaning and condition; missing final period matches this file's terse style, not a rule violation. |  |
| `subtitlesWarning1` | de | K | Matches English; formal Sie consistent, term Modell and Audio-/Videoeingabe correct. |  |
| `subtitlesWarning1` | es | K | Matches English; shown when model flags lack audio/video input, wording accurate. |  |
| `subtitlesWarning1` | vi | K | Matches English; 'mô hình' correct; flag-based requirement claim is accurate. |  |
| `subtitlesWarning2` | ko | A | New English names both requirements: streaming-capable model and streaming turned on; ko mentions only the model. | 이 기능을 사용하려면 스트리밍 기능을 지원하는 모델을 사용해야 합니다. -> 이 기능을 사용하려면 스트리밍을 지원하는 모델을 사용하고 스트리밍을 켜야 합니다. |
| `subtitlesWarning2` | ja | A | New English also requires streaming turned on; ja names only the model. | この機能を使用するには、ストリーミング機能に対応したモデルを使用する必要があります。 -> この機能を使用するには、ストリーミングに対応したモデルを使用し、ストリーミングを有効にする必要があります。 |
| `subtitlesWarning2` | cn | A | New English adds the streaming-enabled requirement; locale omitted it. | 您必须使用支持流式传输功能的模型才能使用此功能。 -> 使用此功能需要支持流式传输的模型，并且已开启流式传输。 |
| `subtitlesWarning2` | zh-Hant | A | New English adds the requirement that streaming be turned on; current text names only the model. | 使用此功能時，模型必須支援串流 -> 使用此功能時，模型必須支援串流，且須開啟串流 |
| `subtitlesWarning2` | de | A | New English names streaming being turned on as a second requirement; de only mentions the model. Keeps Sie like subtitlesWarning1. | Sie müssen ein Modell mit Streaming-Funktion verwenden, um diese Funktion zu nutzen. -> Für diese Funktion sind ein Modell mit Streaming-Funktion und aktiviertes Streaming erforderlich. |
| `subtitlesWarning2` | es | A | New English adds that streaming must be turned on; current text blames only the model. Keeps tú register and 'transmisión' term. | Debes usar un modelo con función de transmisión para usar esta función. -> Esta función requiere un modelo con transmisión y la transmisión activada. |
| `subtitlesWarning2` | vi | A | New English adds that streaming must also be turned on; vi names only the model capability. | Bạn phải sử dụng mô hình có tính năng phát trực tuyến để sử dụng tính năng này. -> Bạn phải sử dụng mô hình có tính năng phát trực tuyến và bật phát trực tuyến để sử dụng tính năng này. |
| `themePackInstalledWithWarnings` | ko | K | Matches English, interpolation intact, register consistent with theme pack strings (해요체). |  |
| `themePackInstalledWithWarnings` | ja | K | Matches English; interpolation intact. |  |
| `themePackInstalledWithWarnings` | cn | K | Matches English, correct interpolation. |  |
| `themePackInstalledWithWarnings` | zh-Hant | K | Faithful, interpolation intact, register consistent. |  |
| `themePackInstalledWithWarnings` | de | K | Matches English, interpolation intact, no unguaranteed claim. |  |
| `themePackInstalledWithWarnings` | es | K | Matches English, interpolation intact, neutral register. |  |
| `themePackInstalledWithWarnings` | vi | K | Matches English, interpolation intact, term 'gói chủ đề' consistent. |  |
| `themePackRemove` | ko | K | Short conventional button label; 삭제 is the term used across ko, and the confirm states the deletion. |  |
| `themePackRemove` | ja | K | Short conventional label; 削除 is used for removal throughout ja. |  |
| `themePackRemove` | cn | K | Short label, 移除 matches the theme pack remove wording. |  |
| `themePackRemove` | zh-Hant | K | Short button label matches English and the confirm's 移除 term. |  |
| `themePackRemove` | de | K | Short conventional button label matching English. |  |
| `themePackRemove` | es | K | Short button label matches English; 'Quitar' consistent with confirm text. |  |
| `themePackRemove` | vi | K | Short conventional button label; 'Xóa' consistent with delete labels in vi. |  |
| `themePackRemoveConfirm` | ko | K | Matches English including the deferred file deletion; interpolation and register fine. |  |
| `themePackRemoveConfirm` | ja | K | Keeps the later-cleanup consequence; matches English. |  |
| `themePackRemoveConfirm` | cn | K | Matches English including the later-cleanup consequence. |  |
| `themePackRemoveConfirm` | zh-Hant | K | Keeps name interpolation and the deferred-cleanup consequence; matches English. |  |
| `themePackRemoveConfirm` | de | K | Keeps the later-cleanup consequence; term Design-Paket consistent, Sie flow. |  |
| `themePackRemoveConfirm` | es | K | Keeps consequence about later cleanup and interpolation; matches English. |  |
| `themePackRemoveConfirm` | vi | K | Matches English including the later-cleanup consequence; interpolation and quoting equivalent. |  |
| `themePackReplaceConfirm` | ko | K | Matches English; interpolation intact. |  |
| `themePackReplaceConfirm` | ja | K | Matches English, interpolation intact. |  |
| `themePackReplaceConfirm` | cn | K | Matches English, interpolation intact. |  |
| `themePackReplaceConfirm` | zh-Hant | K | Matches English, interpolation intact. |  |
| `themePackReplaceConfirm` | de | K | Matches English, interpolation intact. |  |
| `themePackReplaceConfirm` | es | K | Matches English, interpolation intact. |  |
| `themePackReplaceConfirm` | vi | K | Matches English, name interpolation intact. |  |
| `themePackRiskConfirm` | ko | K | values-ko/strings.xml localizes the shortcut as '테마 팩 없이 시작', so the current Korean label is real. It also lists the English name for non-K... |  |
| `themePackRiskConfirm` | ja | K | Keeps all risk, recovery steps and untranslated launcher label; android branch intact. |  |
| `themePackRiskConfirm` | cn | K | Matches English; all consequences, Android branch and untranslated launcher label preserved. |  |
| `themePackRiskConfirm` | zh-Hant | A | Nonstandard term 已當住 for a frozen app; zh-Hant elsewhere uses 沒有回應 for unresponsive. Term fix only. | (android) => '主題包可能讓應用程式難以使用，甚至無法使用。\n\n${android ? '如果發生這種情況，請長按應用程式圖示並選擇「Start without theme pack」。如果應用程式已當... -> (android: boolean) => '主題包可能讓應用程式難以使用，甚至無法使用。\n\n${android ? '如果發生這種情況，請長按應用程式圖示並選擇「Start without theme pack」... |
| `themePackRiskConfirm` | de | K | All consequences, Android branch and unlocalized launcher label preserved; Sie register consistent. |  |
| `themePackRiskConfirm` | es | K | Full warning, android branch, newlines and launcher label preserved; consistent tu register. |  |
| `themePackRiskConfirm` | vi | K | Full warning, Android branch, launcher label and newlines preserved; matches English. |  |
| `tokenWarning` | ko | K | Matches English; estimate claim only, no unguaranteed cause. |  |
| `tokenWarning` | ja | K | Matches English meaning and register. |  |
| `tokenWarning` | cn | K | Matches English; concise and effective. |  |
| `tokenWarning` | zh-Hant | K | Matches English; hedged estimate claim, no overclaim. |  |
| `tokenWarning` | de | K | Matches English meaning; no unguaranteed claim. |  |
| `tokenWarning` | es | A | Broken capitalization: second sentence starts lowercase after a period. | El cálculo de tokens puede ser inexacto. se recomienda usarlo como referencia. -> El cálculo de tokens puede ser inexacto. Se recomienda usarlo como referencia. |
| `tokenWarning` | vi | K | Matches English meaning; fluent and not over-claiming. |  |
| `toolApprovalActionDeleteFile` | ko | K | Keeps path placeholder and the irreversibility consequence. |  |
| `toolApprovalActionDeleteFile` | ja | K | Keeps path and irreversibility; matches English. |  |
| `toolApprovalActionDeleteFile` | cn | K | Matches English, keeps irreversibility. |  |
| `toolApprovalActionDeleteFile` | zh-Hant | K | Matches English, keeps irreversibility and {path}. |  |
| `toolApprovalActionDeleteFile` | de | K | Keeps {path} and irreversibility; matches English. |  |
| `toolApprovalActionDeleteFile` | es | K | Matches English including the cannot-be-undone consequence and {path}. |  |
| `toolApprovalActionDeleteFile` | vi | K | Keeps path placeholder and irreversibility consequence. |  |
| `toolApprovalActionMoveOverwrite` | ko | K | Keeps if-exists hedge, {to}/{from} and irreversibility; clear in Korean. |  |
| `toolApprovalActionMoveOverwrite` | ja | K | Keeps if-exists hedge, replacement, irreversibility and both placeholders. |  |
| `toolApprovalActionMoveOverwrite` | cn | K | Keeps if-exists hedge, replacement and irreversibility; placeholders intact despite awkward order. |  |
| `toolApprovalActionMoveOverwrite` | zh-Hant | K | Keeps the if-exists hedge, both placeholders and irreversibility; awkward but faithful to English order. |  |
| `toolApprovalActionMoveOverwrite` | de | K | Keeps if-exists hedge, DELETE emphasis, irreversibility and both placeholders; clearer order than English. |  |
| `toolApprovalActionMoveOverwrite` | es | K | Keeps hedge 'si existe', irreversibility and both placeholders; matches English. |  |
| `toolApprovalActionMoveOverwrite` | vi | K | Preserves {to}/{from}, 'if it exists' hedge and irreversibility; English word order convoluted but accurate. |  |
| `toolApprovalAllowRunDeletes` | ko | K | Consistent with sibling AllowRunWrites/Server strings; scope 'this reply' preserved. |  |
| `toolApprovalAllowRunDeletes` | ja | K | Parallel to sibling toolApprovalAllowRunWrites/Server wording in ja. |  |
| `toolApprovalAllowRunDeletes` | cn | K | Matches English button meaning. |  |
| `toolApprovalAllowRunDeletes` | zh-Hant | K | Matches English scope (this reply); consistent button register. |  |
| `toolApprovalAllowRunDeletes` | de | K | Button label matches English, scoped to this reply. |  |
| `toolApprovalAllowRunDeletes` | es | K | Button label matches English, scoped to this reply. |  |
| `toolApprovalAllowRunDeletes` | vi | K | Matches English button; 'phản hồi này' consistent with reply term. |  |
| `toolApprovalDeleteFile` | ko | K | Short action line, placeholders intact. |  |
| `toolApprovalDeleteFile` | ja | K | Matches English, placeholders intact. |  |
| `toolApprovalDeleteFile` | cn | K | Matches English, placeholders intact. |  |
| `toolApprovalDeleteFile` | zh-Hant | K | Placeholders intact, concise action line. |  |
| `toolApprovalDeleteFile` | de | K | Matches English, placeholders intact. |  |
| `toolApprovalDeleteFile` | es | K | Matches English, placeholders intact. |  |
| `toolApprovalDeleteFile` | vi | K | Placeholders intact; short action line. |  |
| `toolApprovalInstructionsWarning` | ko | K | Matches English; tokens AGENTS.md/SKILL.md kept. |  |
| `toolApprovalInstructionsWarning` | ja | K | Matches English meaning, file names intact. |  |
| `toolApprovalInstructionsWarning` | cn | K | Matches English meaning and file names. |  |
| `toolApprovalInstructionsWarning` | zh-Hant | K | Faithful to English, file names and consequence kept. |  |
| `toolApprovalInstructionsWarning` | de | K | Matches English, file names intact, terms consistent. |  |
| `toolApprovalInstructionsWarning` | es | K | Faithful to English; consequence for later runs kept. |  |
| `toolApprovalInstructionsWarning` | vi | K | Matches English; file names and consequence for later runs preserved. |  |
| `toolApprovalNoUndo` | ko | K | Matches English and pairs with 실행 취소 가능; effective label. |  |
| `toolApprovalNoUndo` | ja | K | Matches English, concise for a small secondary line. |  |
| `toolApprovalNoUndo` | cn | K | Matches English; terse status line, consistent with 可撤销 sibling. |  |
| `toolApprovalNoUndo` | zh-Hant | K | Matches English; undo terms 復原 consistent with sibling keys. |  |
| `toolApprovalNoUndo` | de | K | Understandable and matches English; taste-only otherwise. |  |
| `toolApprovalNoUndo` | es | A | Current text says the file cannot be undone, not that no undo is kept; meaning differs from English. | Este archivo no se puede deshacer -> Sin opción de deshacer para este archivo |
| `toolApprovalNoUndo` | vi | K | Matches English; clear short status line. |  |
| `toolApprovalUndoAvailable` | ko | K | Matches English; 실행 취소 is the established ko undo term. |  |
| `toolApprovalUndoAvailable` | ja | K | Matches English; pairs with NoUndo. |  |
| `toolApprovalUndoAvailable` | cn | K | Matches English status line. |  |
| `toolApprovalUndoAvailable` | zh-Hant | K | Matches English and 復原 term. |  |
| `toolApprovalUndoAvailable` | de | K | Short status matching English. |  |
| `toolApprovalUndoAvailable` | es | K | Short status line matches English. |  |
| `toolApprovalUndoAvailable` | vi | K | Matches English; 'Có thể hoàn tác' consistent with uiCommon.undo. |  |
| `trashDeletePermanently` | ko | K | Short conventional label, matches English. |  |
| `trashDeletePermanently` | ja | K | Clear label matching English. |  |
| `trashDeletePermanently` | cn | K | Matches English; permanent deletion term correct. |  |
| `trashDeletePermanently` | zh-Hant | K | Matches English; short label effective. |  |
| `trashDeletePermanently` | de | K | Matches English; short label. |  |
| `trashDeletePermanently` | es | K | Matches English, keeps permanence. |  |
| `trashDeletePermanently` | vi | K | Accurate label for permanent delete. |  |
| `triggerDesc.v2DeleteDictKey` | ko | K | Matches English; 딕셔너리 consistent with the paired Desc. |  |
| `triggerDesc.v2DeleteDictKey` | ja | K | Consistent with sibling v2SetDictVar term ディクショナリ. |  |
| `triggerDesc.v2DeleteDictKey` | cn | K | Matches English; 字典 consistent with neighbouring effect names. |  |
| `triggerDesc.v2DeleteDictKey` | zh-Hant | K | Matches English and the dictionary term used in the Desc. |  |
| `triggerDesc.v2DeleteDictKey` | de | K | Effect name consistent with other trigger effects in de. |  |
| `triggerDesc.v2DeleteDictKey` | es | K | Title Case matches neighboring triggerDesc effect names in es.ts. |  |
| `triggerDesc.v2DeleteDictKey` | vi | K | Matches English; 'từ điển' used consistently in vi dictionary effects. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | ko | K | Both {{key}} and {{var}} intact; matches English. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | ja | K | Placeholders intact; term consistent with v2SetDictVarDesc. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | cn | K | Matches English, both placeholders intact. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | zh-Hant | K | Both {{key}} and {{var}} kept; accurate. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | de | K | Both {{key}} and {{var}} preserved, meaning matches. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | es | K | Placeholders intact, style matches neighbors. |  |
| `triggerDesc.v2DeleteDictKeyDesc` | vi | K | Both {{key}} and {{var}} intact; matches English. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | ko | K | Matches English; 로어북 is the ko term. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | ja | K | ロアブック is the ja term used across sibling trigger keys. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | cn | K | 世界书 is the term used in neighbouring lorebook effects. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | zh-Hant | K | Lorebook is this file's established term for the object. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | de | K | Lore-Buch is the dominant de term for lorebook. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | es | K | Term 'Libro de Lore' consistent with neighbor v2CreateLorebook. |  |
| `triggerDesc.v2DeleteLorebookByIndex` | vi | K | 'Sách truyền thuyết' matches the sibling v2 lorebook effects in vi.ts. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | ko | K | {{index}} intact; matches English. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | ja | K | Matches English, placeholder intact, consistent with sibling descs. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | cn | K | Matches English and neighbour wording (索引为 {{index}} 的世界书). |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | zh-Hant | K | Matches English, {{index}} intact, consistent term. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | de | K | Placeholder intact, term consistent. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | es | K | Matches English and neighbor Desc style. |  |
| `triggerDesc.v2DeleteLorebookByIndexDesc` | vi | K | {{index}} intact; term consistent with sibling v2 lorebook descriptions. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | ko | K | Describes removing the value at an index, consistent with the Desc and runtime behavior. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | ja | K | Matches English effect name; Desc clarifies value removal. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | cn | K | Matches English and 数组变量 term of sibling effects. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | zh-Hant | K | Effect name conveys removal by index from an array; effective, paired Desc clarifies. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | de | K | Matches English and neighboring trigger effect names. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | es | K | 'Matriz' consistent with other array effect names. |  |
| `triggerDesc.v2RemoveIndexFromArrayVar` | vi | K | Matches English; 'biến mảng' consistent. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | ko | K | Duplicate path in assignment; same string, placeholders intact, matches English. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | ja | K | Matches English; both placeholders kept. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | cn | K | Matches English, both placeholders intact. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | zh-Hant | K | Same key via second digest entry; both placeholders kept, accurate. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | de | K | Duplicate path in assignment; same text, both placeholders preserved. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | es | K | Duplicate path entry; same judgment: matches English, placeholders intact. |  |
| `triggerDesc.v2RemoveIndexFromArrayVarDesc` | vi | K | Duplicate path entry; same text, placeholders intact, matches English. |  |
| `triggerSwitchWarn` | ko | K | States the loss of current triggers and asks to continue; matches English. |  |
| `triggerSwitchWarn` | ja | K | Keeps discard consequence and confirm question. |  |
| `triggerSwitchWarn` | cn | A | Inconsistent term: 触发 used for trigger, but cn uses 触发器 everywhere else; meaning and consequence unchanged. | 更改触发类型后，现有触发将被清除。你确定要继续吗？ -> 更改触发器类型后，现有触发器将被清除。你确定要继续吗？ |
| `triggerSwitchWarn` | zh-Hant | K | Keeps discard consequence and confirm question; Trigger term consistent with file. |  |
| `triggerSwitchWarn` | de | K | Keeps loss consequence; formal Sie consistent. |  |
| `triggerSwitchWarn` | es | A | Broken capitalization: question after a period starts lowercase; consequence unchanged. | Si cambias el tipo de activador, los activadores actuales se perderán. ¿deseas continuar? -> Si cambias el tipo de activador, los activadores actuales se perderán. ¿Deseas continuar? |
| `triggerSwitchWarn` | vi | K | States the loss of current triggers and asks to continue; matches English. |  |
| `triggerV1Warning` | ko | K | Matches English; 비권장 is the established ko term for deprecated in this file. |  |
| `triggerV1Warning` | ja | K | Matches English; hedged removal preserved. |  |
| `triggerV1Warning` | cn | K | Matches English; 触发器 V1 consistent with settingsShellAdvDepTrig. |  |
| `triggerV1Warning` | zh-Hant | K | Matches English; hedged possibility preserved. |  |
| `triggerV1Warning` | de | K | Matches English; no added claim. |  |
| `triggerV1Warning` | es | A | Broken capitalization: second sentence starts lowercase after a period. | El Trigger V1 está obsoleto. podría ser eliminado en el futuro. -> El Trigger V1 está obsoleto. Podría ser eliminado en el futuro. |
| `triggerV1Warning` | vi | K | Matches English; 'lỗi thời' consistent with settingsShellAdvDepTrig. |  |
| `uiCommon.delete` | ko | K | Conventional short verb, consistent with other ko delete labels. |  |
| `uiCommon.delete` | ja | K | Standard label. |  |
| `uiCommon.delete` | cn | K | Conventional short label. |  |
| `uiCommon.delete` | zh-Hant | K | Standard verb label, consistent with other delete keys. |  |
| `uiCommon.delete` | de | K | Conventional label. |  |
| `uiCommon.delete` | es | K | Standard verb label. |  |
| `uiCommon.delete` | vi | K | Standard label; consistent across vi. |  |
| `uiCommon.undo` | ko | K | Established ko term 실행 취소; short toast action. |  |
| `uiCommon.undo` | ja | K | Standard toast action label. |  |
| `uiCommon.undo` | cn | K | Conventional short label. |  |
| `uiCommon.undo` | zh-Hant | K | 復原 is the established term in this locale. |  |
| `uiCommon.undo` | de | K | Conventional toast action label. |  |
| `uiCommon.undo` | es | K | Standard toast action 'Deshacer'. |  |
| `uiCommon.undo` | vi | K | Standard 'Hoàn tác'. |  |
| `upstreamConsentPlaceholder` | ko | K | Matches English; content gated on agreement, source named. |  |
| `upstreamConsentPlaceholder` | ja | K | Matches English, states source and consent requirement. |  |
| `upstreamConsentPlaceholder` | cn | K | Matches English; states source and consent requirement. |  |
| `upstreamConsentPlaceholder` | zh-Hant | K | Matches English; 請 before imperative is standard register. |  |
| `upstreamConsentPlaceholder` | de | K | Matches English; Sie register consistent. |  |
| `upstreamConsentPlaceholder` | es | K | Faithful to English, names the upstream-operated service and consent requirement. |  |
| `upstreamConsentPlaceholder` | vi | K | Matches English; 'thượng nguồn' used elsewhere in vi for upstream RisuAI. |  |
| `upstreamConsentShow` | ko | K | Short button matching English. |  |
| `upstreamConsentShow` | ja | K | Matches English button label. |  |
| `upstreamConsentShow` | cn | K | Matches English button. |  |
| `upstreamConsentShow` | zh-Hant | K | Matches English button label. |  |
| `upstreamConsentShow` | de | K | Matches English button label. |  |
| `upstreamConsentShow` | es | K | Matches English button. |  |
| `upstreamConsentShow` | vi | K | Matches English button. |  |
| `usageStats.clearConfirmAll` | ko | K | Keeps all consequences: what is deleted, prices kept, irreversible; register matches page. |  |
| `usageStats.clearConfirmAll` | ja | K | Keeps scope, prices kept and irreversibility. |  |
| `usageStats.clearConfirmAll` | cn | K | Matches English; keeps what is deleted, what is kept and irreversibility. |  |
| `usageStats.clearConfirmAll` | zh-Hant | K | Keeps prices-kept and irreversible consequences; matches English. |  |
| `usageStats.clearConfirmAll` | de | K | All consequences kept (prices kept, irreversible); Sie consistent. |  |
| `usageStats.clearConfirmAll` | es | K | Keeps prices-kept and irreversibility; matches English. |  |
| `usageStats.clearConfirmAll` | vi | K | Keeps scope, kept prices and irreversibility; matches English. |  |
| `usageStats.clearConfirmBefore` | ko | K | All kept/deleted distinctions and {month} multiplicity preserved. |  |
| `usageStats.clearConfirmBefore` | ja | K | All kept/deleted distinctions preserved; interpolation intact. |  |
| `usageStats.clearConfirmBefore` | cn | K | Matches English, month interpolation intact, all kept items and irreversibility present. |  |
| `usageStats.clearConfirmBefore` | zh-Hant | K | All kept/deleted distinctions and {month} interpolations preserved. |  |
| `usageStats.clearConfirmBefore` | de | K | Interpolation intact; consequences and kept items preserved. |  |
| `usageStats.clearConfirmBefore` | es | K | All kept items and irreversibility preserved, interpolation intact. |  |
| `usageStats.clearConfirmBefore` | vi | K | Month interpolations intact; all kept items and irreversibility preserved. |  |
| `usageStats.retentionConfirm` | ko | K | Count and months interpolations intact; Korean has no plural issue; consequences preserved. |  |
| `usageStats.retentionConfirm` | ja | K | Count and months interpolations intact; Japanese has no singular/plural split. |  |
| `usageStats.retentionConfirm` | cn | K | Matches English; count and months intact, Chinese needs no plural branch. |  |
| `usageStats.retentionConfirm` | zh-Hant | K | Counts and ongoing deletion preserved; Chinese measure word needs no plural branch. |  |
| `usageStats.retentionConfirm` | de | K | Plural branches for count correct for 1 and other; all consequences preserved. |  |
| `usageStats.retentionConfirm` | es | K | Singular/plural branches correct for 1 and 2+, consequences preserved. |  |
| `usageStats.retentionConfirm` | vi | K | Both interpolations intact; Vietnamese needs no plural branch; consequences preserved. |  |
| `utility.allowance.deletes` | ko | K | Fits the allowance chip word list. |  |
| `utility.allowance.deletes` | ja | K | Parallel to writes chip word ファイルの書き込み. |  |
| `utility.allowance.deletes` | cn | K | Chip word matches English and sibling list items. |  |
| `utility.allowance.deletes` | zh-Hant | K | Short word joined into chip text; matches English. |  |
| `utility.allowance.deletes` | de | K | Fits chip list, matches English. |  |
| `utility.allowance.deletes` | es | K | Lowercase chip fragment matches English and siblings. |  |
| `utility.allowance.deletes` | vi | K | Lowercase fragment fits the chip list; matches English. |  |
| `utility.deleteOldestConfirm` | ko | K | Matches English; wording slightly stiff but accurate, interpolations intact. |  |
| `utility.deleteOldestConfirm` | ja | K | Matches English, title and date interpolations intact. |  |
| `utility.deleteOldestConfirm` | cn | K | Matches English, interpolations intact. |  |
| `utility.deleteOldestConfirm` | zh-Hant | K | Matches English, both interpolations intact. |  |
| `utility.deleteOldestConfirm` | de | K | Matches English, interpolations intact. |  |
| `utility.deleteOldestConfirm` | es | K | Matches English, interpolations intact. |  |
| `utility.deleteOldestConfirm` | vi | K | Title and date interpolations intact; matches English. |  |
| `utility.deleteOldestConfirmMany` | ko | K | Count, title and date preserved; accurate. |  |
| `utility.deleteOldestConfirmMany` | ja | K | Count, title and date intact; matches English. |  |
| `utility.deleteOldestConfirmMany` | cn | K | Matches English, count/title/date intact. |  |
| `utility.deleteOldestConfirmMany` | zh-Hant | K | Count, title and date intact; faithful. |  |
| `utility.deleteOldestConfirmMany` | de | K | Matches English, count plural form correct. |  |
| `utility.deleteOldestConfirmMany` | es | K | Matches English, count and interpolations intact. |  |
| `utility.deleteOldestConfirmMany` | vi | K | count, title, date intact; matches English. |  |
| `utility.editor.delete` | ko | K | Short conventional label. |  |
| `utility.editor.delete` | ja | K | Standard label. |  |
| `utility.editor.delete` | cn | K | Conventional short label. |  |
| `utility.editor.delete` | zh-Hant | K | Standard button label. |  |
| `utility.editor.delete` | de | K | Conventional button label. |  |
| `utility.editor.delete` | es | K | Standard button label. |  |
| `utility.editor.delete` | vi | K | Standard button label. |  |
| `utility.editor.deleteConfirm` | ko | K | Matches English; {name} intact. |  |
| `utility.editor.deleteConfirm` | ja | K | Matches English, name placeholder intact. |  |
| `utility.editor.deleteConfirm` | cn | K | Matches English, {name} intact. |  |
| `utility.editor.deleteConfirm` | zh-Hant | K | Matches English, {name} intact. |  |
| `utility.editor.deleteConfirm` | de | K | Matches English, {name} intact. |  |
| `utility.editor.deleteConfirm` | es | K | Matches English, {name} intact. |  |
| `utility.editor.deleteConfirm` | vi | K | Matches English; 'cài đặt trước' is the established preset term in vi. |  |
| `utility.history.delete` | ko | K | Short conventional label. |  |
| `utility.history.delete` | ja | K | Standard label. |  |
| `utility.history.delete` | cn | K | Conventional short label. |  |
| `utility.history.delete` | zh-Hant | K | Standard button label; digest site ConversationHistory.svelte:167 confirms use. |  |
| `utility.history.delete` | de | K | Conventional button label. |  |
| `utility.history.delete` | es | K | Standard row button label. |  |
| `utility.history.delete` | vi | K | Standard button label. |  |
| `utility.history.deleteAll` | ko | K | Short conventional label; matches English. |  |
| `utility.history.deleteAll` | ja | K | Standard label. |  |
| `utility.history.deleteAll` | cn | K | Matches English button. |  |
| `utility.history.deleteAll` | zh-Hant | K | Matches English button label. |  |
| `utility.history.deleteAll` | de | K | Conventional button label. |  |
| `utility.history.deleteAll` | es | K | Matches English; feminine agrees with conversaciones. |  |
| `utility.history.deleteAll` | vi | K | Matches English button. |  |
| `utility.history.deleteAllConfirm` | ko | K | Faithful to unchanged English. Unverified older-backup-copy claim is an English-source issue for the integrator, not a ko fault. |  |
| `utility.history.deleteAllConfirm` | ja | R | English asserts older backups keep a copy, which the app does not verify; ja mirrors it. English fix needed first. |  |
| `utility.history.deleteAllConfirm` | cn | K | Matches unchanged English; backup-copy claim is an English-source concern, not a cn fault. |  |
| `utility.history.deleteAllConfirm` | zh-Hant | R | English states older backups keep a copy as fact; app does not verify a backup exists. English source issue, locale mirrors it. |  |
| `utility.history.deleteAllConfirm` | de | K | Matches English, no change to parameters; backup-copy claim is an English-source issue. |  |
| `utility.history.deleteAllConfirm` | es | R | es mirrors English, which states backup copies exist as fact; the app does not verify a backup. English must be settled first. |  |
| `utility.history.deleteAllConfirm` | vi | K | Matches English; 'older backup keep a copy' is an unverified claim in English source, flagged for integrator, not a vi fault. |  |
| `utility.history.deleteConfirm` | ko | K | Faithful to unchanged English. Unverified older-backup-copy claim is an English-source issue for the integrator, not a ko fault. |  |
| `utility.history.deleteConfirm` | ja | R | English presumes a prior backup exists, unverified by the app; ja mirrors it. English fix needed first. |  |
| `utility.history.deleteConfirm` | cn | K | Matches unchanged English; backup-copy presumption is an English-source concern, not a cn fault. |  |
| `utility.history.deleteConfirm` | zh-Hant | R | English presumes an earlier backup exists, unverified by the app; zh-Hant mirrors it. Fix English first. |  |
| `utility.history.deleteConfirm` | de | K | Matches English, interpolation intact; backup-copy presumption is an English-source issue. |  |
| `utility.history.deleteConfirm` | es | R | es mirrors English presumption that an older backup exists; app does not check. English must be settled first. |  |
| `utility.history.deleteConfirm` | vi | K | Matches English; backup-copy presumption originates in English source, flagged for integrator. |  |
| `utility.history.leaveConfirm` | ko | K | Keeps both consequences: reply stops, unsaved conversation lost. |  |
| `utility.history.leaveConfirm` | ja | K | Keeps both consequences, stopped reply and lost unsaved conversation. |  |
| `utility.history.leaveConfirm` | cn | K | Matches English; both consequences preserved. |  |
| `utility.history.leaveConfirm` | zh-Hant | K | Matches English; both consequences preserved. |  |
| `utility.history.leaveConfirm` | de | K | Both consequences (stopped reply, lost unsaved conversation) preserved. |  |
| `utility.history.leaveConfirm` | es | K | Keeps both consequences, matches English. |  |
| `utility.history.leaveConfirm` | vi | K | Keeps stop-reply and unsaved-loss consequences; matches English. |  |
| `utility.hooks.presets.no-deletes.description` | ko | K | The three preset descriptions (protect-secrets, read-only, no-deletes) are shown together in one list; changing one makes the list inconsis... |  |
| `utility.hooks.presets.no-deletes.description` | ja | K | Matches English; 拒否ルール term consistent. |  |
| `utility.hooks.presets.no-deletes.description` | cn | K | The three preset descriptions (protect-secrets, read-only, no-deletes) are shown together in one list; changing one makes the list inconsis... |  |
| `utility.hooks.presets.no-deletes.description` | zh-Hant | K | The three preset descriptions (protect-secrets, read-only, no-deletes) are shown together in one list; changing one makes the list inconsis... |  |
| `utility.hooks.presets.no-deletes.description` | de | K | Matches English, Sie register consistent with sibling preset descriptions and Sperrregeln heading. |  |
| `utility.hooks.presets.no-deletes.description` | es | K | Matches English; term 'reglas de denegación' consistent with the es Deny rules heading; no unguaranteed claim. |  |
| `utility.hooks.presets.no-deletes.description` | vi | K | Matches English; 'quy tắc chặn' agrees with the vi deny heading 'Quy tắc chặn'. |  |
| `utility.hooks.presets.no-deletes.name` | ko | K | Matches English, short preset title. |  |
| `utility.hooks.presets.no-deletes.name` | ja | K | Short label matching English. |  |
| `utility.hooks.presets.no-deletes.name` | cn | K | Short label, matches English. |  |
| `utility.hooks.presets.no-deletes.name` | zh-Hant | K | Matches English and the preset's effect. |  |
| `utility.hooks.presets.no-deletes.name` | de | K | Short preset title matching English; effective. |  |
| `utility.hooks.presets.no-deletes.name` | es | K | Short preset title, matches English. |  |
| `utility.hooks.presets.no-deletes.name` | vi | K | Short preset title, matches English. |  |
| `utility.hooks.remove` | ko | K | Matches English; 삭제 is used consistently in the hooks section (removeCorruptConfirm, removeUnreadable), maintainer term. |  |
| `utility.hooks.remove` | ja | K | Conventional button label; 削除 is the locale's remove term. |  |
| `utility.hooks.remove` | cn | K | 移除 matches English Remove and sibling remove buttons in cn. |  |
| `utility.hooks.remove` | zh-Hant | K | Standard label, consistent 移除 for hook rules; matches English. |  |
| `utility.hooks.remove` | de | K | Entfernen is the consistent term for removing a rule/reference in this area. |  |
| `utility.hooks.remove` | es | K | 'Quitar' is the es term used for removing rows and references throughout this screen. |  |
| `utility.hooks.remove` | vi | K | Standard button label; removes one rule, matches English. |  |
| `utility.hooks.removeBlockConfirm` | ko | K | Matches English, keeps unreadable/unrecoverable and deny-rules-kept consequences. |  |
| `utility.hooks.removeBlockConfirm` | ja | K | Keeps unreadable, unrestorable and deny-rules-kept consequences. |  |
| `utility.hooks.removeBlockConfirm` | cn | K | Keeps unreadable, unrestorable and deny-rules-kept consequences; terms consistent. |  |
| `utility.hooks.removeBlockConfirm` | zh-Hant | K | Keeps unreadable, irreversible and deny-rules-kept consequences; matches English. |  |
| `utility.hooks.removeBlockConfirm` | de | K | Faithful to English, keeps unreadable/not restorable and deny-rules-kept consequences. |  |
| `utility.hooks.removeBlockConfirm` | es | K | Matches English; keeps unreadable, unrecoverable and deny-rules-kept consequences. |  |
| `utility.hooks.removeBlockConfirm` | vi | K | Preserves unreadable, unrecoverable and deny-rules-kept consequences. |  |
| `utility.hooks.removeCorruptConfirm` | ko | K | Matches English and both consequences. |  |
| `utility.hooks.removeCorruptConfirm` | ja | K | Matches English, keeps loss statement. |  |
| `utility.hooks.removeCorruptConfirm` | cn | K | Matches English, keeps cannot-restore consequence. |  |
| `utility.hooks.removeCorruptConfirm` | zh-Hant | K | Matches English, keeps unreadable and not-restorable facts. |  |
| `utility.hooks.removeCorruptConfirm` | de | K | Matches English; states unreadable and not restorable. |  |
| `utility.hooks.removeCorruptConfirm` | es | K | Matches English; both consequences kept. |  |
| `utility.hooks.removeCorruptConfirm` | vi | K | Matches English, keeps unreadable and unrecoverable facts. |  |
| `utility.library.deny.remove` | ko | K | 제거 matches the deny/skills/servers button terms in ko. |  |
| `utility.library.deny.remove` | ja | K | Standard button label. |  |
| `utility.library.deny.remove` | cn | K | Short conventional button label matching English. |  |
| `utility.library.deny.remove` | zh-Hant | K | Short button label consistent with other 移除 buttons. |  |
| `utility.library.deny.remove` | de | K | Matches English and sibling Entfernen buttons. |  |
| `utility.library.deny.remove` | es | K | Matches English and the other Quitar buttons. |  |
| `utility.library.deny.remove` | vi | K | 'Gỡ' is used deliberately for reference/rule removal versus 'Xóa' for deleting; matches English. |  |
| `utility.library.page.delete` | ko | K | Matches English; 삭제 for a library delete. |  |
| `utility.library.page.delete` | ja | K | Standard label for deleting a library skill. |  |
| `utility.library.page.delete` | cn | K | 删除 matches English Delete. |  |
| `utility.library.page.delete` | zh-Hant | K | Standard delete button label. |  |
| `utility.library.page.delete` | de | K | Standard Löschen button, matches English. |  |
| `utility.library.page.delete` | es | K | 'Eliminar' correct for deleting a library skill; matches English. |  |
| `utility.library.page.delete` | vi | K | Standard delete button label. |  |
| `utility.library.page.deleteConfirm` | ko | A | Broken particle: fixed 을 after a variable name; locale convention is 을(를). Meaning, interpolations and newlines unchanged. | (name, referencing) => referencing === ''                     ? '스킬 "${name}"을 라이브러리에서 삭제할까요? 삭제하면 되돌릴 수 없습니다... -> (name: string, referencing: string) => referencing === ''                     ? '스킬 "${name}"을(를) 라이브러리에서 삭제할... |
| `utility.library.page.deleteConfirm` | ja | K | Interpolations and missing-state consequence preserved; 最終的な操作 slightly stiff but accurate. |  |
| `utility.library.page.deleteConfirm` | cn | K | Both branches, interpolations and finality preserved; wording acceptable. |  |
| `utility.library.page.deleteConfirm` | zh-Hant | K | Interpolations intact, both branches keep consequence and irreversibility; matches English. |  |
| `utility.library.page.deleteConfirm` | de | K | Faithful, keeps both branches, interpolations and finality; Sie-neutral, straight quotes match neighbors. |  |
| `utility.library.page.deleteConfirm` | es | K | Both branches match English, interpolations intact, finality and missing-reference consequence kept. |  |
| `utility.library.page.deleteConfirm` | vi | K | Interpolations intact, keeps finality and missing-in-workspaces consequence. |  |
| `utility.library.page.deleted` | ko | K | Matches English and the call site's ok outcome. |  |
| `utility.library.page.deleted` | ja | K | Matches English outcome. |  |
| `utility.library.page.deleted` | cn | K | Matches English outcome, no extra claim. |  |
| `utility.library.page.deleted` | zh-Hant | K | Matches English; result notice is accurate after ok outcome. |  |
| `utility.library.page.deleted` | de | K | Matches English; reports the result. |  |
| `utility.library.page.deleted` | es | K | Matches English; shown only after ok result. |  |
| `utility.library.page.deleted` | vi | K | Matches English; delete confirmed ok at this call. |  |
| `utility.library.page.loosenConfirm` | ko | K | Matches English, all consequences and the cancel line kept. |  |
| `utility.library.page.loosenConfirm` | ja | K | All consequences, ceilings placeholder and cancel line preserved. |  |
| `utility.library.page.loosenConfirm` | cn | K | All consequences, interpolations and cancel line preserved. |  |
| `utility.library.page.loosenConfirm` | zh-Hant | K | All consequences, interpolations and ceilings line preserved; matches English. |  |
| `utility.library.page.loosenConfirm` | de | K | Matches English, keeps all consequences, interpolations and cancel line. |  |
| `utility.library.page.loosenConfirm` | es | K | Matches English; all consequences and the cancel line kept; interpolations exact. |  |
| `utility.library.page.loosenConfirm` | vi | K | All consequences, interpolations and cancel line preserved. |  |
| `utility.library.skills.deletedName` | ko | A | New English is 'Missing library skill'; ko asserts deletion. Parallels sibling 읽을 수 없는 라이브러리 스킬. | 삭제된 라이브러리 스킬 -> 찾을 수 없는 라이브러리 스킬 |
| `utility.library.skills.deletedName` | ja | A | English now 'Missing library skill'; ja asserts deletion. 見つからない matches ja state label 見つかりません. | 削除されたライブラリスキル -> 見つからないライブラリスキル |
| `utility.library.skills.deletedName` | cn | A | New English is 'Missing library skill'; cn state label is already 缺失. | 已删除的库技能 -> 缺失的库技能 |
| `utility.library.skills.deletedName` | zh-Hant | A | New English is 'Missing library skill'; align with state label 遺失 and drop the deletion claim. | 已刪除的程式庫技能 -> 遺失的程式庫技能 |
| `utility.library.skills.deletedName` | de | A | New English says 'Missing'; de 'Gelöschter' asserts deletion. Parallels sibling 'Nicht lesbarer Bibliotheks-Skill'. | Gelöschter Bibliotheks-Skill -> Fehlender Bibliotheks-Skill |
| `utility.library.skills.deletedName` | es | A | New English 'Missing library skill'; current asserts deletion. Matches es state label 'Falta' (skills.state.missing). | Habilidad de la biblioteca eliminada -> Habilidad de la biblioteca no encontrada |
| `utility.library.skills.deletedName` | vi | A | New English 'Missing library skill' replaces asserted deletion; vi 'đã bị xóa' must match, and 'Bị thiếu' is the sibling state label. | Kỹ năng thư viện đã bị xóa -> Kỹ năng thư viện bị thiếu |
| `utility.library.skills.remove` | ko | K | Matches English; 제거 consistent with skills and deny buttons. |  |
| `utility.library.skills.remove` | ja | K | Standard button label. |  |
| `utility.library.skills.remove` | cn | K | Short label matching English and sibling remove buttons. |  |
| `utility.library.skills.remove` | zh-Hant | K | Short label; reference-only removal wording 移除 fits. |  |
| `utility.library.skills.remove` | de | K | Entfernen matches English and removes only the workspace reference. |  |
| `utility.library.skills.remove` | es | K | Matches English; only the workspace reference is removed, 'Quitar' fits. |  |
| `utility.library.skills.remove` | vi | K | 'Gỡ' distinguishes removing the workspace reference from deleting the library skill. |  |
| `utility.newConversationConfirm` | ko | K | Matches English, both consequences kept. |  |
| `utility.newConversationConfirm` | ja | K | Both consequences (run stopped, unsaved lost) preserved. |  |
| `utility.newConversationConfirm` | cn | K | Keeps stops-reply and unsaved-loss consequences. |  |
| `utility.newConversationConfirm` | zh-Hant | K | Keeps run-stopped and unsaved-loss consequences; matches English. |  |
| `utility.newConversationConfirm` | de | K | Matches English; keeps stop-reply and unsaved-loss consequences. |  |
| `utility.newConversationConfirm` | es | K | Matches English; both consequences kept. |  |
| `utility.newConversationConfirm` | vi | K | Keeps both consequences: run stopped, unsaved conversation lost. |  |
| `utility.scripts.discardConfirm` | ko | K | Matches English. |  |
| `utility.scripts.discardConfirm` | ja | K | Matches English. |  |
| `utility.scripts.discardConfirm` | cn | K | Matches English; 放弃更改 is established term. |  |
| `utility.scripts.discardConfirm` | zh-Hant | K | Matches English; 指令碼 consistent with neighbors. |  |
| `utility.scripts.discardConfirm` | de | K | Matches English, Sie consistent. |  |
| `utility.scripts.discardConfirm` | es | K | Matches English; tú register consistent with neighbors. |  |
| `utility.scripts.discardConfirm` | vi | K | Matches English; 'tập lệnh' consistent with script strings. |  |
| `utility.scripts.reapproveWarning` | ko | K | Matches English and the approval-invalidated consequence. |  |
| `utility.scripts.reapproveWarning` | ja | K | Matches English and behavior. |  |
| `utility.scripts.reapproveWarning` | cn | K | Matches English, keeps approval-invalidation consequence; 批准 term consistent. |  |
| `utility.scripts.reapproveWarning` | zh-Hant | K | Matches English; states approval removal and re-approval. |  |
| `utility.scripts.reapproveWarning` | de | K | Matches English; Freigabe is the consistent approval term. |  |
| `utility.scripts.reapproveWarning` | es | K | Matches English; approval removal consequence kept. |  |
| `utility.scripts.reapproveWarning` | vi | K | Matches English and keeps re-approval consequence. |  |
| `utility.scripts.remove` | ko | K | Matches English; 삭제 consistent with the script confirm text. |  |
| `utility.scripts.remove` | ja | K | Standard button label. |  |
| `utility.scripts.remove` | cn | K | Short label matching English. |  |
| `utility.scripts.remove` | zh-Hant | K | Standard button label. |  |
| `utility.scripts.remove` | de | K | Entfernen matches English and the removeConfirm wording. |  |
| `utility.scripts.remove` | es | K | Matches English and sibling remove buttons. |  |
| `utility.scripts.remove` | vi | K | Standard button label. |  |
| `utility.scripts.removeBlockConfirm` | ko | K | Matches English, hooks and deny rules kept. |  |
| `utility.scripts.removeBlockConfirm` | ja | K | Consequences and kept hooks/deny rules preserved. |  |
| `utility.scripts.removeBlockConfirm` | cn | K | Preserves unreadable, unrestorable and hooks/deny kept consequences. |  |
| `utility.scripts.removeBlockConfirm` | zh-Hant | K | Keeps unreadable, irreversible and hooks/deny-kept consequences. |  |
| `utility.scripts.removeBlockConfirm` | de | K | Matches English incl. hooks and deny rules kept. |  |
| `utility.scripts.removeBlockConfirm` | es | K | Matches English; hooks and deny rules kept stated. |  |
| `utility.scripts.removeBlockConfirm` | vi | K | Keeps unreadable, unrecoverable and hooks/deny-kept facts. |  |
| `utility.scripts.removeConfirm` | ko | K | Matches English; interpolation and approval branch intact, particle 을(를) correct. |  |
| `utility.scripts.removeConfirm` | ja | K | Conditional approval sentence and interpolations preserved. |  |
| `utility.scripts.removeConfirm` | cn | K | Interpolations and conditional approval sentence preserved. |  |
| `utility.scripts.removeConfirm` | zh-Hant | K | Interpolations and conditional approval sentence intact; matches English. |  |
| `utility.scripts.removeConfirm` | de | K | Matches English, conditional approval sentence and interpolations preserved. |  |
| `utility.scripts.removeConfirm` | es | K | Matches English; conditional approval sentence and name interpolation intact. |  |
| `utility.scripts.removeConfirm` | vi | K | Interpolations and conditional approval sentence preserved. |  |
| `utility.scripts.removeParam` | ko | K | Matches English, short button. |  |
| `utility.scripts.removeParam` | ja | K | Matches English; draft-only action label. |  |
| `utility.scripts.removeParam` | cn | K | Matches English button label. |  |
| `utility.scripts.removeParam` | zh-Hant | K | Matches English; clear button label. |  |
| `utility.scripts.removeParam` | de | K | Matches English button label. |  |
| `utility.scripts.removeParam` | es | K | Short button label matching English. |  |
| `utility.scripts.removeParam` | vi | K | Effective button label. |  |
| `utility.scripts.resetConfirm` | ko | K | Matches English, scripts-kept distinction preserved. |  |
| `utility.scripts.resetConfirm` | ja | K | Matches English, keeps scripts-kept distinction. |  |
| `utility.scripts.resetConfirm` | cn | K | Keeps re-approval consequence and scripts-kept distinction. |  |
| `utility.scripts.resetConfirm` | zh-Hant | K | Keeps re-approval consequence and scripts-kept note. |  |
| `utility.scripts.resetConfirm` | de | K | Matches English; keeps re-approval consequence and scripts kept. |  |
| `utility.scripts.resetConfirm` | es | K | Matches English; scripts-kept and re-approval consequences preserved. |  |
| `utility.scripts.resetConfirm` | vi | K | Keeps re-approval consequence and scripts kept. |  |
| `utility.servers.editor.removeRow` | ko | K | Matches English; 제거 consistent in servers section. |  |
| `utility.servers.editor.removeRow` | ja | K | Standard row button label. |  |
| `utility.servers.editor.removeRow` | cn | K | Short label matching English. |  |
| `utility.servers.editor.removeRow` | zh-Hant | K | Short row button label, consistent. |  |
| `utility.servers.editor.removeRow` | de | K | Matches English and sibling buttons. |  |
| `utility.servers.editor.removeRow` | es | K | Matches English and other Quitar buttons. |  |
| `utility.servers.editor.removeRow` | vi | K | Short draft-row button, matches English. |  |
| `utility.servers.lanWarning` | ko | K | Matches English, consequence (requests and secrets sent to host) kept, particles correct. |  |
| `utility.servers.lanWarning` | ja | K | Consent consequence (requests and secrets sent to host) preserved; stray space after ？ is cosmetic. |  |
| `utility.servers.lanWarning` | cn | K | Interpolations intact; keeps requests and secrets sent to host. |  |
| `utility.servers.lanWarning` | zh-Hant | K | Consent text keeps that requests and saved secrets go to host; 您 matches register. |  |
| `utility.servers.lanWarning` | de | K | Matches English; keeps that requests and saved secrets are sent; Sie consistent. |  |
| `utility.servers.lanWarning` | es | K | Matches English; consent consequence and both interpolations kept. |  |
| `utility.servers.lanWarning` | vi | K | Interpolations intact; states requests and secrets are sent to host. |  |
| `utility.servers.page.remove` | ko | K | Matches English and servers terminology. |  |
| `utility.servers.page.remove` | ja | K | Standard button label. |  |
| `utility.servers.page.remove` | cn | K | Short label matching English. |  |
| `utility.servers.page.remove` | zh-Hant | K | Standard button label. |  |
| `utility.servers.page.remove` | de | K | Entfernen matches English. |  |
| `utility.servers.page.remove` | es | K | Matches English; consistent 'Quitar'. |  |
| `utility.servers.page.remove` | vi | K | Standard button label. |  |
| `utility.servers.page.removeConfirm` | ko | K | Matches English, secrets and missing-reference consequence kept. |  |
| `utility.servers.page.removeConfirm` | ja | K | Secrets, missing-reference list and irreversibility preserved. |  |
| `utility.servers.page.removeConfirm` | cn | K | Both branches, secrets and irreversibility preserved; straight quotes unchanged. |  |
| `utility.servers.page.removeConfirm` | zh-Hant | K | Interpolations intact; saved secrets, missing-reference and irreversibility preserved. Straight quotes follow English. |  |
| `utility.servers.page.removeConfirm` | de | K | Matches English; secrets removal, missing-reference list and irreversibility kept. |  |
| `utility.servers.page.removeConfirm` | es | K | Matches English; secrets, references and irreversibility kept; interpolations exact. |  |
| `utility.servers.page.removeConfirm` | vi | K | Nested interpolation, secrets and irreversibility preserved. |  |
| `utility.servers.page.removed` | ko | K | Matches English. |  |
| `utility.servers.page.removed` | ja | K | Matches English outcome. |  |
| `utility.servers.page.removed` | cn | K | Matches English outcome. |  |
| `utility.servers.page.removed` | zh-Hant | K | Matches English result notice. |  |
| `utility.servers.page.removed` | de | K | Matches English result notice. |  |
| `utility.servers.page.removed` | es | K | Matches English; shown only after ok removal. |  |
| `utility.servers.page.removed` | vi | K | Matches English. |  |
| `utility.slash.skillChipRemove` | ko | K | Matches English; 제거 and placeholder fine for an aria-label. |  |
| `utility.slash.skillChipRemove` | ja | A | Chip only unpins the skill; 削除 claims deletion. 外す matches the locale's unbind wording (フォルダを外す). | スキル {name} を削除 -> スキル {name} を外す |
| `utility.slash.skillChipRemove` | cn | K | Accessible name keeps {name}; matches English. |  |
| `utility.slash.skillChipRemove` | zh-Hant | K | Accessible label matches English; unpin wording not needed. |  |
| `utility.slash.skillChipRemove` | de | K | Matches English aria label, {name} kept. |  |
| `utility.slash.skillChipRemove` | es | K | Slash group consistently uses 'skill' (skillChip, skillNotFound); matches English and the chip text. |  |
| `utility.slash.skillChipRemove` | vi | K | Accessible name keeps {name}; unpin sense fits 'Gỡ'. |  |
| `utility.toolAudit.clearConfirm` | ko | K | Matches English. |  |
| `utility.toolAudit.clearConfirm` | ja | K | Matches English. |  |
| `utility.toolAudit.clearConfirm` | cn | K | Matches English; scope this device preserved. |  |
| `utility.toolAudit.clearConfirm` | zh-Hant | K | Matches English. |  |
| `utility.toolAudit.clearConfirm` | de | K | Matches English; Freigabe term consistent. |  |
| `utility.toolAudit.clearConfirm` | es | K | Matches English; scope 'de este dispositivo' kept. |  |
| `utility.toolAudit.clearConfirm` | vi | K | Matches English. |  |
| `utility.toolAudit.decision.undone` | ko | K | Matches English; 실행 취소 consistent with Undo terms. |  |
| `utility.toolAudit.decision.undone` | ja | K | Correct past-tense decision word. |  |
| `utility.toolAudit.decision.undone` | cn | K | 已撤销 matches English Undone and cn undo term. |  |
| `utility.toolAudit.decision.undone` | zh-Hant | K | 已復原 matches 'Undone' and 復原 used for undo elsewhere. |  |
| `utility.toolAudit.decision.undone` | de | K | Matches English decision word. |  |
| `utility.toolAudit.decision.undone` | es | K | Short decision word matching English; 'deshacer' family consistent. |  |
| `utility.toolAudit.decision.undone` | vi | K | Matches English decision word. |  |
| `utility.toolAudit.deletedWorkspace` | ko | A | New English is 'Unknown workspace'; ko asserts deletion. Same-English toolGrants.deletedWorkspace in ko (duplicate at ko.ts ~6800) needs th... | 삭제된 워크스페이스 -> 알 수 없는 워크스페이스 |
| `utility.toolAudit.deletedWorkspace` | ja | A | English now 'Unknown workspace'; ja asserts deletion. Matches ja 不明な usage. | 削除されたワークスペース -> 不明なワークスペース |
| `utility.toolAudit.deletedWorkspace` | cn | A | New English is Unknown workspace; same wording as utility.toolGrants.deletedWorkspace, which shares the English (Gate 2). | 已删除的工作区 -> 未知工作区 |
| `utility.toolAudit.deletedWorkspace` | zh-Hant | A | New English is 'Unknown workspace'; drop the deletion claim; 未知 is used elsewhere in this locale. | 已刪除的工作區 -> 未知的工作區 |
| `utility.toolAudit.deletedWorkspace` | de | A | New English says 'Unknown workspace'; de 'Gelöschter' asserts deletion. Same English also in de.ts line 6829 (toolGrants), outside this ass... | Gelöschter Arbeitsbereich -> Unbekannter Arbeitsbereich |
| `utility.toolAudit.deletedWorkspace` | es | A | New English 'Unknown workspace'; current asserts deletion. Applies to es.ts toolAudit block (second occurrence, toolGrants is a separate ke... | Espacio de trabajo eliminado -> Espacio de trabajo desconocido |
| `utility.toolAudit.deletedWorkspace` | vi | A | New English 'Unknown workspace' replaces asserted deletion; vi 'đã xóa' must change. | Không gian làm việc đã xóa -> Không gian làm việc không xác định |
| `utility.toolAudit.source.undo` | ko | K | Matches English, short source word. |  |
| `utility.toolAudit.source.undo` | ja | K | Matches English source word. |  |
| `utility.toolAudit.source.undo` | cn | K | Matches English and the decision word term. |  |
| `utility.toolAudit.source.undo` | zh-Hant | K | Matches 'undo'; consistent with 復原. |  |
| `utility.toolAudit.source.undo` | de | K | Matches English source word. |  |
| `utility.toolAudit.source.undo` | es | K | Lowercase source word matches English. |  |
| `utility.toolAudit.source.undo` | vi | K | Matches English source word. |  |
| `utility.toolGrants.classWorkspaceDelete` | ko | K | Matches English class label; not an action. |  |
| `utility.toolGrants.classWorkspaceDelete` | ja | K | Class label matches English. |  |
| `utility.toolGrants.classWorkspaceDelete` | cn | K | Class label matches English. |  |
| `utility.toolGrants.classWorkspaceDelete` | zh-Hant | K | Class label matches English. |  |
| `utility.toolGrants.classWorkspaceDelete` | de | K | Dateilöschungen matches English class label. |  |
| `utility.toolGrants.classWorkspaceDelete` | es | K | Class label matching English. |  |
| `utility.toolGrants.classWorkspaceDelete` | vi | K | Class label; matches English. |  |
| `utility.toolGrants.deletedWorkspace` | ko | A | New English 'Unknown workspace'; old text asserted deletion the app cannot know. | 삭제된 워크스페이스 -> 알 수 없는 워크스페이스 |
| `utility.toolGrants.deletedWorkspace` | ja | A | English changed to 'Unknown workspace'; current text still asserts deletion. | 削除されたワークスペース -> 不明なワークスペース |
| `utility.toolGrants.deletedWorkspace` | cn | A | English changed to 'Unknown workspace'; current text still asserts deletion. | 已删除的工作区 -> 未知工作区 |
| `utility.toolGrants.deletedWorkspace` | zh-Hant | A | English changed to 'Unknown workspace'; current text still asserts deletion. Terminology 工作區 matches the locale. | 已刪除的工作區 -> 未知的工作區 |
| `utility.toolGrants.deletedWorkspace` | de | A | New English says Unknown workspace; current text asserts deletion (meaning mismatch). | Gelöschter Arbeitsbereich -> Unbekannter Arbeitsbereich |
| `utility.toolGrants.deletedWorkspace` | es | A | English changed to 'Unknown workspace'; es must say the same, no deletion claim. | Espacio de trabajo eliminado -> Espacio de trabajo desconocido |
| `utility.toolGrants.deletedWorkspace` | vi | A | English changed to 'Unknown workspace'; current vi still asserts deletion. | Không gian làm việc đã xóa -> Không gian làm việc không xác định |
| `utility.toolGrants.removedServer` | ko | A | Inconsistent term: ko servers section uses 제거 (서버를 제거했습니다), and English says Removed, but this says 삭제된. | 삭제된 서버 -> 제거된 서버 |
| `utility.toolGrants.removedServer` | ja | K | Matches English; server record is absent from the list. |  |
| `utility.toolGrants.removedServer` | cn | K | Matches English; server absent from list, 已移除 consistent with remove term. |  |
| `utility.toolGrants.removedServer` | zh-Hant | K | App knows the server record is absent from the readable list; matches English. |  |
| `utility.toolGrants.removedServer` | de | A | Wrong term: 'Entfernter Server' reads as 'remote server' in German, not a removed record. | Entfernter Server -> Server entfernt |
| `utility.toolGrants.removedServer` | es | K | Matches English; server record is known absent from a readable list. |  |
| `utility.toolGrants.removedServer` | vi | K | Matches English. |  |
| `utility.toolGrants.revokeAllConfirm` | ko | K | Matches English; 유틸리티 is the consistent ko name for Utility (37 uses). |  |
| `utility.toolGrants.revokeAllConfirm` | ja | K | ユーティリティ is the established ja term for the Utility feature; consequence preserved. |  |
| `utility.toolGrants.revokeAllConfirm` | cn | A | In cn the feature name Utility is 工具, the same word as tool, so a subject there misreads; the sentence is written without a subject so it d... | 撤销所有已保存的工作区工具批准？工具将针对每个工具再次询问。 -> 撤销所有已保存的工作区工具批准？将针对每个工具再次询问。 |
| `utility.toolGrants.revokeAllConfirm` | zh-Hant | A | Utility is 工具 in zh-Hant too, the same word as tool, so a subject misreads; the sentence is written without a subject so it does not say th... | 撤銷所有已儲存的工作區工具核准？工具將針對每個工具再次詢問。 -> 撤銷所有已儲存的工作區工具核准？將針對每個工具再次詢問。 |
| `utility.toolGrants.revokeAllConfirm` | de | K | Matches English; 'Das Dienstprogramm' matches the Dienstprogramm usage elsewhere in de, though the English proper-noun issue remains. |  |
| `utility.toolGrants.revokeAllConfirm` | es | K | 'Utilidad' is the es name of the feature across Home and Settings, so it reads as the proper name. |  |
| `utility.toolGrants.revokeAllConfirm` | vi | K | 'Tiện ích' is the vi name of the Utility feature elsewhere; consequence preserved. |  |
| `utility.workspaces.deleteFile` | ko | K | Matches English button. |  |
| `utility.workspaces.deleteFile` | ja | K | Standard button label. |  |
| `utility.workspaces.deleteFile` | cn | K | Matches English Delete. |  |
| `utility.workspaces.deleteFile` | zh-Hant | K | Standard button label. |  |
| `utility.workspaces.deleteFile` | de | K | Standard Löschen button, matches English. |  |
| `utility.workspaces.deleteFile` | es | K | Button label matching English. |  |
| `utility.workspaces.deleteFile` | vi | K | Standard button label. |  |
| `utility.workspaces.deleteFileConfirm` | ko | K | Faithful to English 'final and cannot be undone', path intact; sibling wording difference is taste. |  |
| `utility.workspaces.deleteFileConfirm` | ja | K | Matches English, final-deletion consequence kept. |  |
| `utility.workspaces.deleteFileConfirm` | cn | K | Mirrors English 'final' and finality; calque claim is taste, not a named rule. |  |
| `utility.workspaces.deleteFileConfirm` | zh-Hant | K | Mirrors English 'final' and finality; calque claim is taste, not a named rule. |  |
| `utility.workspaces.deleteFileConfirm` | de | K | Matches English; keeps finality; path interpolation exact. |  |
| `utility.workspaces.deleteFileConfirm` | es | K | Matches English; finality kept, path interpolation exact. |  |
| `utility.workspaces.deleteFileConfirm` | vi | A | 'Việc này là cuối cùng' is a calque of 'final'; library delete confirm uses 'vĩnh viễn'. Term consistency. | (path) => 'Xóa "${path}" khỏi không gian làm việc này? Việc này là cuối cùng và không thể hoàn tác.' -> (path: string) => 'Xóa "${path}" khỏi không gian làm việc này? Việc này là vĩnh viễn và không thể hoàn tác.' |
| `utility.workspaces.deleteWorkspace` | ko | K | Matches English button. |  |
| `utility.workspaces.deleteWorkspace` | ja | K | Standard button label. |  |
| `utility.workspaces.deleteWorkspace` | cn | K | Matches English button label. |  |
| `utility.workspaces.deleteWorkspace` | zh-Hant | K | Matches English button. |  |
| `utility.workspaces.deleteWorkspace` | de | K | Matches English button label. |  |
| `utility.workspaces.deleteWorkspace` | es | K | Button label matching English. |  |
| `utility.workspaces.deleteWorkspace` | vi | K | Standard button label. |  |
| `utility.workspaces.deleteWorkspaceConfirm` | ko | K | Counter 개 has no singular defect; matches English finality. Calque claim is taste. |  |
| `utility.workspaces.deleteWorkspaceConfirm` | ja | K | Count interpolation works for any number in ja; consequence kept. |  |
| `utility.workspaces.deleteWorkspaceConfirm` | cn | K | Counter 个 handles 0 and 1; matches English finality. Calque claim is taste. |  |
| `utility.workspaces.deleteWorkspaceConfirm` | zh-Hant | K | Counter 個 handles 0 and 1; matches English finality. Calque claim is taste. |  |
| `utility.workspaces.deleteWorkspaceConfirm` | de | A | Broken plural form: 'seine 1 Dateien' when files is 1; fix needs a plural test per MC-5631. | (name, files) => 'Den Arbeitsbereich „${name}“ und seine ${files} Dateien löschen? Das ist endgültig und läss... -> (name: string, files: number) => 'Den Arbeitsbereich „${name}“ und ${files === 1 ? 'seine 1 Datei' : 'seine $... |
| `utility.workspaces.deleteWorkspaceConfirm` | es | A | Plural form: 'sus 1 archivos' is wrong for 1. Locale-fixable with a singular branch, no English change needed. | (name, files) => '¿Eliminar el espacio de trabajo "${name}" y sus ${files} archivos? Es definitivo y no se pu... -> (name: string, files: number) => '¿Eliminar el espacio de trabajo "${name}" y ${files === 1 ? 'su archivo' : ... |
| `utility.workspaces.deleteWorkspaceConfirm` | vi | A | 'cuối cùng' calque of 'final'; use 'vĩnh viễn' like the library delete confirm. No plural issue in vi. | (name, files) => 'Xóa không gian làm việc "${name}" và ${files} tệp của nó? Việc này là cuối cùng và không th... -> (name: string, files: number) => 'Xóa không gian làm việc "${name}" và ${files} tệp của nó? Việc này là vĩnh ... |
| `utility.workspaces.exportOmitConfirm` | ko | K | Matches English; omission named before export. |  |
| `utility.workspaces.exportOmitConfirm` | ja | K | Omission list and question preserved. |  |
| `utility.workspaces.exportOmitConfirm` | cn | K | Keeps omitted-files list and export-the-rest question. |  |
| `utility.workspaces.exportOmitConfirm` | zh-Hant | K | Keeps omitted files list, interpolation and export-rest question. |  |
| `utility.workspaces.exportOmitConfirm` | de | K | Matches English; keeps damaged-files omission warning and question. |  |
| `utility.workspaces.exportOmitConfirm` | es | K | Matches English; omitted files and the choice to export the rest kept. |  |
| `utility.workspaces.exportOmitConfirm` | vi | K | Keeps omitted damaged files list and export-rest question. |  |
| `utility.workspaces.folderChangeDelete` | ko | K | Matches English; reads as a label for both approval and history rows. |  |
| `utility.workspaces.folderChangeDelete` | ja | K | Matches English; ambiguity of imperative in history is an English issue. |  |
| `utility.workspaces.folderChangeDelete` | cn | K | Matches English; imperative form fits approval line and history row alike in Chinese. |  |
| `utility.workspaces.folderChangeDelete` | zh-Hant | K | Matches English; imperative-in-history ambiguity is an English/caller issue, not a zh-Hant fault. |  |
| `utility.workspaces.folderChangeDelete` | de | K | Matches English; imperative also used for past history rows is an English issue. |  |
| `utility.workspaces.folderChangeDelete` | es | K | Matches English; infinitive label reads neutral for pending and recorded rows. Ambiguity is an English/caller matter. |  |
| `utility.workspaces.folderChangeDelete` | vi | K | No vi entry in this batch's locales; not assigned. |  |
| `utility.workspaces.folderConsentUnwritable` | ko | K | Matches English faithfully. English first sentence fits only the load case, not a non-persisted bind (EN source issue, flagged). |  |
| `utility.workspaces.folderConsentUnwritable` | ja | K | Matches English as it stands. |  |
| `utility.workspaces.folderConsentUnwritable` | cn | K | Matches unchanged English faithfully; cn register consistent (您). English load-case wording is a source issue, not a locale one. |  |
| `utility.workspaces.folderConsentUnwritable` | zh-Hant | K | Faithful to English as it stands; any load-versus-bind inaccuracy belongs to the English source. |  |
| `utility.workspaces.folderConsentUnwritable` | de | K | Matches English faithfully, Sie register; the load-versus-bind imprecision is an English source issue. |  |
| `utility.workspaces.folderConsentUnwritable` | es | K | Faithful to English as it stands; load-versus-bind mismatch is an English source issue, not a locale error. |  |
| `utility.workspaces.folderConsentUnwritable` | vi | K | Matches English faithfully; English first sentence overclaim after non-persisted bind is an English source issue. |  |
| `utility.workspaces.folderRemove` | ko | K | Matches English button. |  |
| `utility.workspaces.folderRemove` | ja | K | フォルダを外す fits unbinding and is consistent with confirm text. |  |
| `utility.workspaces.folderRemove` | cn | K | Matches English button label. |  |
| `utility.workspaces.folderRemove` | zh-Hant | K | Matches English button. |  |
| `utility.workspaces.folderRemove` | de | K | Matches English button label. |  |
| `utility.workspaces.folderRemove` | es | K | Button label matching English. |  |
| `utility.workspaces.folderRemove` | vi | K | Matches English button; 'Gỡ' fits unbinding. |  |
| `utility.workspaces.folderRemoveConfirm` | ko | K | Matches English, folder-unchanged and 30-day history kept. |  |
| `utility.workspaces.folderRemoveConfirm` | ja | K | Folder-unchanged and 30-day history facts preserved. |  |
| `utility.workspaces.folderRemoveConfirm` | cn | K | Keeps folder-unchanged and 30-day undo history statements. |  |
| `utility.workspaces.folderRemoveConfirm` | zh-Hant | K | Keeps folder unchanged and 30-day undo history facts; matches English. |  |
| `utility.workspaces.folderRemoveConfirm` | de | K | Matches English; keeps folder unchanged and 30-day undo history consequences. |  |
| `utility.workspaces.folderRemoveConfirm` | es | K | Matches English; folder unchanged, 30-day history and return on re-pick preserved. |  |
| `utility.workspaces.folderRemoveConfirm` | vi | K | Keeps folder-unchanged and 30-day undo history facts. |  |
| `utility.workspaces.folderUndo` | ko | K | Matches English button. |  |
| `utility.workspaces.folderUndo` | ja | K | Standard 元に戻す button. |  |
| `utility.workspaces.folderUndo` | cn | K | 撤销 matches English Undo. |  |
| `utility.workspaces.folderUndo` | zh-Hant | K | 復原 matches Undo, consistent across file. |  |
| `utility.workspaces.folderUndo` | de | K | Rückgängig is the established short button term. |  |
| `utility.workspaces.folderUndo` | es | K | Button label matching English; 'Deshacer' consistent. |  |
| `utility.workspaces.folderUndo` | vi | K | Standard button label. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | ko | K | Matches English, counts and stop consequence kept. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | ja | K | Counts and stop outcome preserved. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | cn | K | Counts and no-further-change statement preserved; 还原 term consistent. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | zh-Hant | K | Counts and no-further-change outcome preserved; translates English as it stands. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | de | K | Matches English, plural branch for 1 and other counts correct. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | es | K | Matches English; counts, plural branch and stop consequence kept. |  |
| `utility.workspaces.folderUndoChangedDuringUndo` | vi | K | Counts and stop consequence preserved; vi has no plural. |  |
| `utility.workspaces.folderUndoConflictBody` | ko | K | Matches English; 그래도 복원 matches the button. |  |
| `utility.workspaces.folderUndoConflictBody` | ja | K | Matches English; save-first behavior kept. |  |
| `utility.workspaces.folderUndoConflictBody` | cn | K | Matches English and button label 仍然还原. |  |
| `utility.workspaces.folderUndoConflictBody` | zh-Hant | K | Matches English, keeps save-current-content-first outcome. |  |
| `utility.workspaces.folderUndoConflictBody` | de | K | Matches English; button name matches folderUndoRestoreAnyway. |  |
| `utility.workspaces.folderUndoConflictBody` | es | K | Matches English; button name 'Restaurar de todos modos' consistent with the button. |  |
| `utility.workspaces.folderUndoConflictBody` | vi | K | Matches English; consistent with button 'Vẫn khôi phục'. |  |
| `utility.workspaces.folderUndoConflictTitle` | ko | K | Matches English title. |  |
| `utility.workspaces.folderUndoConflictTitle` | ja | K | Matches English. |  |
| `utility.workspaces.folderUndoConflictTitle` | cn | K | Matches English title. |  |
| `utility.workspaces.folderUndoConflictTitle` | zh-Hant | K | Matches English title. |  |
| `utility.workspaces.folderUndoConflictTitle` | de | K | Matches English title. |  |
| `utility.workspaces.folderUndoConflictTitle` | es | K | Matches English title. |  |
| `utility.workspaces.folderUndoConflictTitle` | vi | K | Matches English. |  |
| `utility.workspaces.folderUndoNothingRestored` | ko | K | Matches English; no unguaranteed cause claimed. |  |
| `utility.workspaces.folderUndoNothingRestored` | ja | K | Matches English; lack of cause is an English limit. |  |
| `utility.workspaces.folderUndoNothingRestored` | cn | K | Matches English; cause is not stated in either. |  |
| `utility.workspaces.folderUndoNothingRestored` | zh-Hant | K | Faithful to English; no added cause claimed. |  |
| `utility.workspaces.folderUndoNothingRestored` | de | K | Matches English; lack of cause is an English source matter. |  |
| `utility.workspaces.folderUndoNothingRestored` | es | K | Matches English and is true on every path; English gives no cause but states no false one. |  |
| `utility.workspaces.folderUndoNothingRestored` | vi | K | Matches English; cause omission is an English limitation. |  |
| `utility.workspaces.folderUndoOf` | ko | K | Matches English; placeholder kept. |  |
| `utility.workspaces.folderUndoOf` | ja | A | Inconsistent term: locale's undo is 元に戻す, and 取り消し means revoke elsewhere; row records a past undo. | {name}の取り消し -> {name}を元に戻した操作 |
| `utility.workspaces.folderUndoOf` | cn | A | Meaning: imperative '撤销 {name}' reads as the Undo command beside the Undo button; row records a past undo. | 撤销 {name} -> {name} 的撤销 |
| `utility.workspaces.folderUndoOf` | zh-Hant | A | Locale reads as imperative 'Undo {name}' on a history row; English 'Undo of {name}' names a past undo. | 復原 {name} -> {name} 的復原 |
| `utility.workspaces.folderUndoOf` | de | K | Matches English row label; {name} kept. |  |
| `utility.workspaces.folderUndoOf` | es | A | 'Deshacer {name}' reads as the Undo command, but this row records a past undo; match 'Deshecho' used in the log. | Deshacer {name} -> Deshecho: {name} |
| `utility.workspaces.folderUndoOf` | vi | A | Meaning: 'Hoàn tác {name}' reads as the Undo command beside the Undo button; row records a past undo. | Hoàn tác {name} -> Đã hoàn tác {name} |
| `utility.workspaces.folderUndoReason.inUse` | ko | K | Matches English fragment. |  |
| `utility.workspaces.folderUndoReason.inUse` | ja | K | Fits inside parentheses. |  |
| `utility.workspaces.folderUndoReason.inUse` | cn | K | Fragment matches English and fits parentheses. |  |
| `utility.workspaces.folderUndoReason.inUse` | zh-Hant | K | Fits the parenthesized fragment; matches English. |  |
| `utility.workspaces.folderUndoReason.inUse` | de | K | Matches English fragment in parentheses. |  |
| `utility.workspaces.folderUndoReason.inUse` | es | K | Fragment fits the parenthesized slot; matches English. |  |
| `utility.workspaces.folderUndoReason.inUse` | vi | K | Fragment matches English inside parentheses. |  |
| `utility.workspaces.folderUndoReason.io` | ko | A | New English 'a file error occurred'; old 쓰지 못함 was wrong when a delete failed. Fragment form kept. | 쓰지 못함 -> 파일 오류가 발생함 |
| `utility.workspaces.folderUndoReason.io` | ja | A | English now 'a file error occurred'; old text says write failed, wrong for delete. Fits the folderUndoStopped parentheses. | 書き込めませんでした -> ファイルエラーが発生しました |
| `utility.workspaces.folderUndoReason.io` | cn | A | English changed to 'a file error occurred'; current '无法写入' wrongly implies a write. | 无法写入 -> 发生文件错误 |
| `utility.workspaces.folderUndoReason.io` | zh-Hant | A | English changed to 'a file error occurred'; old text said write failure, wrong for a failed delete. | 無法寫入 -> 發生檔案錯誤 |
| `utility.workspaces.folderUndoReason.io` | de | A | New English says a file error occurred; current says could not be written (meaning mismatch). Fits 'gestoppt (reason)' fragment. | konnte nicht geschrieben werden -> ein Dateifehler ist aufgetreten |
| `utility.workspaces.folderUndoReason.io` | es | A | English changed to 'a file error occurred'; es must match, covering delete failures too. | no se pudo escribir -> se produjo un error de archivo |
| `utility.workspaces.folderUndoReason.io` | vi | A | English changed to 'a file error occurred'; current 'không thể ghi' no longer matches. | không thể ghi -> đã xảy ra lỗi tệp |
| `utility.workspaces.folderUndoReason.readOnly` | ko | K | Matches English fragment. |  |
| `utility.workspaces.folderUndoReason.readOnly` | ja | K | Standard term 読み取り専用. |  |
| `utility.workspaces.folderUndoReason.readOnly` | cn | K | 只读 is established term, matches English. |  |
| `utility.workspaces.folderUndoReason.readOnly` | zh-Hant | K | 唯讀 is the standard term and fits the fragment. |  |
| `utility.workspaces.folderUndoReason.readOnly` | de | K | schreibgeschützt matches English fragment. |  |
| `utility.workspaces.folderUndoReason.readOnly` | es | K | Matches English fragment. |  |
| `utility.workspaces.folderUndoReason.readOnly` | vi | K | Matches English fragment. |  |
| `utility.workspaces.folderUndoReason.unknown` | ko | A | New English adds that the file may or may not have changed; old text omitted this uncertainty. | 폴더가 응답하지 않음 -> 폴더가 응답하지 않았으며 파일이 변경되었을 수도, 변경되지 않았을 수도 있음 |
| `utility.workspaces.folderUndoReason.unknown` | ja | A | English now adds that the file may or may not have changed; current text omits that uncertainty. | フォルダが応答しませんでした -> フォルダが応答せず、ファイルが変更されたかどうか不明です |
| `utility.workspaces.folderUndoReason.unknown` | cn | A | English now adds that the file may or may not have changed; current text omits it. | 文件夹没有响应 -> 文件夹没有响应，文件可能已更改，也可能未更改 |
| `utility.workspaces.folderUndoReason.unknown` | zh-Hant | A | English changed; must add that the file may or may not have changed. Fits inside the parenthetical in folderUndoStopped. | 資料夾沒有回應 -> 資料夾沒有回應，檔案可能已變更，也可能未變更 |
| `utility.workspaces.folderUndoReason.unknown` | de | A | Follow new English: add the file-state uncertainty both ways; 'möglicherweise geändert' alone drops the 'may not have changed' half. Fragme... | der Ordner hat nicht geantwortet -> der Ordner hat nicht geantwortet, und es ist unklar, ob die Datei geändert wurde |
| `utility.workspaces.folderUndoReason.unknown` | es | A | English changed to add that the file may or may not have changed; es must carry the uncertainty. | la carpeta no respondió -> la carpeta no respondió y es posible que el archivo haya cambiado o no |
| `utility.workspaces.folderUndoReason.unknown` | vi | A | English changed to add that the file may or may not have changed; current text lacks it. | thư mục không phản hồi -> thư mục không phản hồi và tệp có thể đã hoặc chưa thay đổi |
| `utility.workspaces.folderUndoRestoreAnyway` | ko | K | Matches English button. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | ja | K | Short button label matching English. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | cn | K | Matches English button label. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | zh-Hant | K | Matches English button. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | de | K | Matches English button label. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | es | K | Button label matching English. |  |
| `utility.workspaces.folderUndoRestoreAnyway` | vi | K | Matches English button. |  |
| `utility.workspaces.folderUndoResult` | ko | K | Matches English; counts correct for 0, 1, 2. |  |
| `utility.workspaces.folderUndoResult` | ja | K | Counts correct for any number; no plural needed in ja. |  |
| `utility.workspaces.folderUndoResult` | cn | K | Counts and word order correct for 1 and many. |  |
| `utility.workspaces.folderUndoResult` | zh-Hant | K | Counts and interpolations correct; no plural needed in Chinese. |  |
| `utility.workspaces.folderUndoResult` | de | K | Matches English; singular and plural branch correct. |  |
| `utility.workspaces.folderUndoResult` | es | K | Matches English; plural branch correct for 1 and many. |  |
| `utility.workspaces.folderUndoResult` | vi | K | Counts preserved; no plural needed in vi. |  |
| `utility.workspaces.folderUndoSkipConflicting` | ko | K | Matches English button. |  |
| `utility.workspaces.folderUndoSkipConflicting` | ja | K | Short button label matching English. |  |
| `utility.workspaces.folderUndoSkipConflicting` | cn | K | Matches English button label. |  |
| `utility.workspaces.folderUndoSkipConflicting` | zh-Hant | K | Matches English button. |  |
| `utility.workspaces.folderUndoSkipConflicting` | de | K | Matches English button label. |  |
| `utility.workspaces.folderUndoSkipConflicting` | es | K | Button label matching English. |  |
| `utility.workspaces.folderUndoSkipConflicting` | vi | K | Matches English button. |  |
| `utility.workspaces.folderUndoSkippedChained` | ko | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedChained` | ja | K | Matches English reason. |  |
| `utility.workspaces.folderUndoSkippedChained` | cn | K | Matches English reason row. |  |
| `utility.workspaces.folderUndoSkippedChained` | zh-Hant | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedChained` | de | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedChained` | es | K | Matches English reason row. |  |
| `utility.workspaces.folderUndoSkippedChained` | vi | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | ko | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | ja | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | cn | K | Matches English; MiB unit is owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | zh-Hant | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | de | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | es | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedTooLarge` | vi | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | ko | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | ja | K | Matches English. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | cn | K | Matches English reason row. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | zh-Hant | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | de | K | Matches English row text. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | es | K | Matches English reason row. |  |
| `utility.workspaces.folderUndoSkippedUnverifiable` | vi | K | Matches English row text. |  |
| `utility.workspaces.folderUndoStopped` | ko | K | Matches English; {file} placeholder and reason interpolation intact. |  |
| `utility.workspaces.folderUndoStopped` | ja | K | {file} placeholder, ${reason} and counts preserved. |  |
| `utility.workspaces.folderUndoStopped` | cn | K | {file} placeholder and ${reason} intact; matches English. |  |
| `utility.workspaces.folderUndoStopped` | zh-Hant | K | Literal {file} placeholder and interpolations preserved; matches English. |  |
| `utility.workspaces.folderUndoStopped` | de | K | Matches English; literal {file} placeholder, interpolations and plural branch intact. |  |
| `utility.workspaces.folderUndoStopped` | es | K | Matches English; literal {file} placeholder, interpolations and plural branch intact. Unknown-reason wording tracked under reason.unknown. |  |
| `utility.workspaces.folderUndoStopped` | vi | K | {file} placeholder and reason interpolation intact; matches English. |  |
| `utility.workspaces.folderUndoThisReply` | ko | K | Matches English button. |  |
| `utility.workspaces.folderUndoThisReply` | ja | K | Matches English. |  |
| `utility.workspaces.folderUndoThisReply` | cn | K | Matches English button label. |  |
| `utility.workspaces.folderUndoThisReply` | zh-Hant | K | Matches English button. |  |
| `utility.workspaces.folderUndoThisReply` | de | K | Matches English button label. |  |
| `utility.workspaces.folderUndoThisReply` | es | K | Button label matching English. |  |
| `utility.workspaces.folderUndoThisReply` | vi | K | Matches English button. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | ko | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | ja | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | cn | K | Matches English; MiB unit is owned by #2003. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | zh-Hant | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | de | K | Matches English; MiB unit owned by #2003. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | es | K | Matches English; MiB unit owned by #2003, placeholder intact. |  |
| `utility.workspaces.folderUndoTooLargeToRestore` | vi | K | Matches English; MiB unit owned by #2003. |  |
| `v2Warning` | ko | K | Matches English and conveys the real risk (data may be missing); 주의 is an acceptable warning label. |  |
| `v2Warning` | ja | K | Faithful to English; ambiguity lies in the English source. |  |
| `v2Warning` | cn | K | Matches English meaning and keeps possible data loss; English wording issue is outside the locale. |  |
| `v2Warning` | zh-Hant | A | Sentence lacks closing 。 unlike the English and cn sibling; punctuation consistency only, meaning unchanged. | 警告：已不再支援 V2 角色卡，資料可能不完整 -> 警告：已不再支援 V2 角色卡，資料可能不完整。 |
| `v2Warning` | de | K | Matches English and keeps possible data loss; misleading 'no longer supported' is an English source issue. |  |
| `v2Warning` | es | A | Broken sentence: lowercase 'puede' after a period and capitalized 'La' after a colon; same meaning as English. | Advertencia: La tarjeta V2 ya no es compatible. puede que no contenga todos los datos. -> Advertencia: la tarjeta V2 ya no es compatible. Puede que no contenga todos los datos. |
| `v2Warning` | vi | K | Matches English; 'no longer supported' wording is an English source issue, not a vi mismatch. |  |
