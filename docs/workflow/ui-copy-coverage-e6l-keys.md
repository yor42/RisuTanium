# UI copy key report, E6L (long text) · 2026-12-13

One row per path and locale for class E6L (6867 pairs). Codes: A edited, K kept, R needs review, D no call site. The reason is the reviewer's, shortened; an edited row shows the old and the new text (a long pair is shown from its first difference on, a line break inside a text is written \n; the diff has the full text). Companion to [the slice summary](ui-copy-coverage-e6l.md). Not native-reviewed; Korean awaits the maintainer.

| Key | Locale | Code | Reason | Old / new |
|---|---|---|---|---|
| `alertComp.realmShareNotice` | ko | K | Matches English; call site appears unreachable (dead code), so no copy change. |  |
| `alertComp.realmShareNotice` | ja | K | ja matches English meaning; no added claim. English wording is questionable (see enDefect) but ja follows it. |  |
| `alertComp.realmShareNotice` | cn | R | cn matches English, but guard cardExportType2 === 'preset' appears never true (dead code) and English contradicts the offered Risupreset ex... |  |
| `alertComp.realmShareNotice` | zh-Hant | K | Matches English meaning and terms (預設集, Regex); no locale defect. |  |
| `alertComp.realmShareNotice` | de | K | Matches English meaning; register Sie consistent. English claim is the issue, not the translation. |  |
| `alertComp.realmShareNotice` | es | R | No live trigger: guard cardExportType2 === 'preset' is never true; English contradicts the offered Risupreset export. es matches English. |  |
| `alertComp.realmShareNotice` | vi | K | vi matches English meaning and terms; branch appears unreachable, English contradicts the Risupreset export offered. |  |
| `alerts.emptyPresetSlot` | ko | K | Matches English; 해요체 is also used by neighbouring alerts. |  |
| `alerts.emptyPresetSlot` | ja | K | Matches English, concise toast, {slot} intact. |  |
| `alerts.emptyPresetSlot` | cn | K | Matches English, single situation, no unguaranteed claim. |  |
| `alerts.emptyPresetSlot` | zh-Hant | K | Accurate, short toast; 插槽 and 預設集 match locale terms. |  |
| `alerts.emptyPresetSlot` | de | K | Matches English, no unguaranteed claim. |  |
| `alerts.emptyPresetSlot` | es | K | Matches English; 'preset' and 'ranura' consistent with es neighbours (changedToPreset, presetNotFound); no unguaranteed claim. |  |
| `alerts.emptyPresetSlot` | vi | K | matches English, term 'cài đặt trước' consistent with neighbouring alerts. |  |
| `alerts.mcpStdioApprovalsNotCleared` | ko | R | ko mirrors English; the claim that servers ask again is unverified when approvals were left untouched. English must be fixed first. |  |
| `alerts.mcpStdioApprovalsNotCleared` | ja | K | Faithful to English, location interpolation intact, register polite and consistent. |  |
| `alerts.mcpStdioApprovalsNotCleared` | cn | K | Faithful to English. The unreadable file is one this build cannot read, so it cannot honor it either; the ask-again claim holds. |  |
| `alerts.mcpStdioApprovalsNotCleared` | zh-Hant | K | Faithful to English; interpolation intact. English claim 'ask again' is unverified, flagged in enDefect. |  |
| `alerts.mcpStdioApprovalsNotCleared` | de | K | Faithful to English including location interpolation; Sie register consistent. |  |
| `alerts.mcpStdioApprovalsNotCleared` | es | K | Faithful to English, interpolation intact, consistent register; the 'ask again' claim is English's. |  |
| `alerts.mcpStdioApprovalsNotCleared` | vi | K | faithful to English, interpolation intact, register consistent. |  |
| `alerts.stPartsSkipped` | ko | K | Matches English and the skipped-section outcome, no unguaranteed claim. |  |
| `alerts.stPartsSkipped` | ja | K | Matches English, states preset added and sections skipped, {sections} intact. |  |
| `alerts.stPartsSkipped` | cn | K | Matches English; interpolation intact; preset was added, sections skipped. |  |
| `alerts.stPartsSkipped` | zh-Hant | K | Matches English; {sections} preserved; skipped outcome stated correctly. |  |
| `alerts.stPartsSkipped` | de | K | Matches English, states skipped parts correctly, {sections} intact. |  |
| `alerts.stPartsSkipped` | es | K | Matches English; {sections} intact; clear partial-result wording. |  |
| `alerts.stPartsSkipped` | vi | K | matches English, {sections} kept, no unguaranteed claim. |  |
| `alerts.translationJsonDownloaded` | ko | A | Mistranslation: English 'Discord DM or email' became '과' (and); use '이나' (or). | JSON 다운로드를 시작했습니다. 번역한 뒤 디스코드 DM과 이메일로 개발자에게 보내 주세요. 다음 버전에 반영하겠습니다. -> JSON 다운로드를 시작했습니다. 번역한 뒤 디스코드 DM이나 이메일로 개발자에게 보내 주세요. 다음 버전에 반영하겠습니다. |
| `alerts.translationJsonDownloaded` | ja | R | ja mirrors English. English promise 'will be added to the next version' is not guaranteed by the app; English must change first. |  |
| `alerts.translationJsonDownloaded` | cn | K | Matches English; the 'next version' promise is an English-source issue, not a locale mismatch. |  |
| `alerts.translationJsonDownloaded` | zh-Hant | K | Faithful translation; promise 'added to next version' comes from English, reported as enDefect. |  |
| `alerts.translationJsonDownloaded` | de | R | German mirrors English; 'Sie wird in die nächste Version aufgenommen' is a promise the app cannot guarantee. English must change first. |  |
| `alerts.translationJsonDownloaded` | es | K | Faithful to English, tu register consistent; the 'added to the next version' promise is English's and shared by all locales. |  |
| `alerts.translationJsonDownloaded` | vi | K | faithful to English; the promise comes from the English source. |  |
| `alerts.workspaceToolGrantNotSaved` | ko | K | Matches English and the not-persisted outcome. |  |
| `alerts.workspaceToolGrantNotSaved` | ja | K | Matches English; states unsaved grant and re-prompt, no extra claim. |  |
| `alerts.workspaceToolGrantNotSaved` | cn | K | Matches English; states grant unsaved and next ask, which the code guarantees. |  |
| `alerts.workspaceToolGrantNotSaved` | zh-Hant | K | Matches English and the call site outcome (grant not persisted, asked again). |  |
| `alerts.workspaceToolGrantNotSaved` | de | K | Matches English, Sie register consistent. |  |
| `alerts.workspaceToolGrantNotSaved` | es | K | Matches English and the guarantee (not persisted, asked again); tu register consistent. |  |
| `alerts.workspaceToolGrantNotSaved` | vi | K | matches English and the not-persisted outcome; terms effective. |  |
| `allowPrivateNetworkNativeHelp` | ko | K | Matches English; 로컬 네트워크 consistent with the label. |  |
| `allowPrivateNetworkNativeHelp` | ja | K | Matches English, uses ローカルネットワーク, off by default and per-device scope kept. |  |
| `allowPrivateNetworkNativeHelp` | cn | K | Matches English meaning, default-off and this-device-only preserved. |  |
| `allowPrivateNetworkNativeHelp` | zh-Hant | K | Matches English; neighbour terms mixed (label says 私有網路, help 本機網路) but help follows English 'local network'. |  |
| `allowPrivateNetworkNativeHelp` | de | K | Matches English; 'lokales Netzwerk' consistent with the label and not-saved text. |  |
| `allowPrivateNetworkNativeHelp` | es | K | Matches English; 'red local' and 'este dispositivo' scope preserved; tu register consistent. |  |
| `allowPrivateNetworkNativeHelp` | vi | K | matches English; uses 'mạng cục bộ' like English 'local network'. |  |
| `allowPrivateNetworkNativeNotSaved` | ko | K | Faithful to English, keeps both branches and uses 로컬 네트워크 like the label. |  |
| `allowPrivateNetworkNativeNotSaved` | ja | A | Inconsistent term: English and ja help text say local network, this string says プライベートネットワーク. Align to ローカルネットワーク. | このデバイスにプライベートネットワーク設定を保存できませんでした。保存済みの設定は変更されていません。保存された値が読み取れない場合、選択した内容はアプリを再起動するまでのみ適用され、その後オフに戻ります。それ以外の場合は設定に現在保存されている状態が表示され、プライベートネットワークへのリクエストはその状態に従います。 -> このデバイスにローカルネットワーク設定を保存できませんでした。保存済みの設定は変更されていません。保存された値が読み取れない場合、選択した内容はアプリを再起動するまでのみ適用され、その後オフに戻ります。それ以外の場合は設定に現在保存されている状態が表示され、ローカルネットワークへのリクエストはその状態に従います。 |
| `allowPrivateNetworkNativeNotSaved` | cn | A | Inconsistent term: English and cn help/warning say local network (本地网络), this text says 私有网络. Related cn label allowPrivateNetworkNative (o... | 无法在此设备上保存私有网络设置，已保存的设置保持不变。如果已保存的值无法读取，您的选择仅在应用重新启动前有效，之后会恢复为关闭；否则该设置会显示其当前已保存的状态，私有网络请求将遵循该状态。 -> 无法在此设备上保存本地网络设置，已保存的设置保持不变。如果已保存的值无法读取，您的选择仅在应用重新启动前有效，之后会恢复为关闭；否则该设置会显示其当前已保存的状态，本地网络请求将遵循该状态。 |
| `allowPrivateNetworkNativeNotSaved` | zh-Hant | K | Uses 私有網路, matching this locale's checkbox label and blocked message, so the term agrees with the control it refers to. |  |
| `allowPrivateNetworkNativeNotSaved` | de | K | Matches English and keeps both branches; uses 'lokales Netzwerk' like the label. |  |
| `allowPrivateNetworkNativeNotSaved` | es | A | Inconsistent term: English and the es help text say local network (red local), this string says 'red privada'. Align to the English object. | ...rdar el ajuste de la red privada en este dispositivo y el ajuste guardado se dejó sin cambios. Si el valor guardado no se puede leer, tu elección se aplica solo hasta qu... -> ...rdar el ajuste de la red local en este dispositivo y el ajuste guardado se dejó sin cambios. Si el valor guardado no se puede leer, tu elección se aplica solo hasta que ... |
| `allowPrivateNetworkNativeNotSaved` | vi | A | Inconsistent term: English and the adjacent help text say 'mạng cục bộ', not 'mạng riêng tư'. | ...ông thể lưu cài đặt mạng riêng tư trên thiết bị này, và cài đặt đã lưu được giữ nguyên. Nếu giá trị đã lưu không đọc được, lựa chọn của bạn chỉ có hiệu lực cho đến khi ứ... -> ...ông thể lưu cài đặt mạng cục bộ trên thiết bị này, và cài đặt đã lưu được giữ nguyên. Nếu giá trị đã lưu không đọc được, lựa chọn của bạn chỉ có hiệu lực cho đến khi ứng... |
| `alwaysScrollToNewMessage` | ko | K | Short label matches English; sibling autoScroll label uses same wording. |  |
| `alwaysScrollToNewMessage` | ja | K | Matches English label; parenthetical preserved. |  |
| `alwaysScrollToNewMessage` | cn | K | Matches English label, effective. |  |
| `alwaysScrollToNewMessage` | zh-Hant | K | Matches English label meaning; effective. |  |
| `alwaysScrollToNewMessage` | de | K | Short label matches English and is effective. |  |
| `alwaysScrollToNewMessage` | es | K | Matches English label; infinitive form fits the settings checkbox style. |  |
| `alwaysScrollToNewMessage` | vi | K | matches English, effective checkbox label. |  |
| `asPersona` | ko | K | Clear tab text naming persona; matches chatShellChoosePersona term 페르소나. |  |
| `asPersona` | ja | K | Natural ja equivalent of 'as {name}' for the persona tab; interpolation intact. |  |
| `asPersona` | cn | K | Matches English, interpolation intact, short tab text. |  |
| `asPersona` | zh-Hant | K | Short chip text matching English; interpolation intact. |  |
| `asPersona` | de | K | 'als {name}' matches English and fits the composer tab. |  |
| `asPersona` | es | K | 'como ${name}' matches English and fits the composer tab button; expression intact. |  |
| `asPersona` | vi | K | short tab text, equivalent to English 'as name'; interpolation intact. |  |
| `backupAlternativesLeftOut` | ko | K | Matches English, count form (개) is correct, consequence preserved. |  |
| `backupAlternativesLeftOut` | ja | K | Faithful, count/names expressions intact, 件 counter avoids the English chat(s) hack; terms match sibling kind label. |  |
| `backupAlternativesLeftOut` | cn | K | Matches English; names, overflow count and saved-chats distinction preserved. |  |
| `backupAlternativesLeftOut` | zh-Hant | K | Keeps all consequences (omitted from backup, chats and messages saved); expressions intact. |  |
| `backupAlternativesLeftOut` | de | A | MC-5631: call site has count, so replace the 'Chat(s)' hack with a proper plural branch. | (count, names) => &#96;${count} Chat(s) hatten alternative Antworten, d... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 Chat hatte' : &#96;${count} Chats hatten&#96;} alternative Antworten, d... |
| `backupAlternativesLeftOut` | es | A | MC-5631: call site has the count, so replace the 'chat(s)' hack with a proper plural branch (es chat plural is chats). | (count, names) => &#96;${count} chat(s) tenían respuestas alternativas ... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 chat tenía' : &#96;${count} chats tenían&#96;} respuestas alternativas ... |
| `backupAlternativesLeftOut` | vi | K | matches English; vi has no '(s)' hack, count and names logic intact. |  |
| `backupBranchesLeftOutLine` | ko | K | Matches English; term 다른 답변 consistent across backup strings. |  |
| `backupBranchesLeftOutLine` | ja | K | Matches English; consistent term 代替の返信. |  |
| `backupBranchesLeftOutLine` | cn | K | Matches English, concise list line. |  |
| `backupBranchesLeftOutLine` | zh-Hant | K | Matches English; 備選回覆 consistent with sibling keys. |  |
| `backupBranchesLeftOutLine` | de | K | Matches English, short list line. |  |
| `backupBranchesLeftOutLine` | es | K | Matches English; short list line with chat interpolation intact. |  |
| `backupBranchesLeftOutLine` | vi | K | matches English; term 'phản hồi thay thế' consistent with sibling keys. |  |
| `backupBranchesLine` | ko | K | Matches English; MiB wording belongs to #2003. |  |
| `backupBranchesLine` | ja | K | Logic and interpolations intact; ja has no plural hack. MiB left to #2003. |  |
| `backupBranchesLine` | cn | K | Logic and interpolations intact; matches English. MiB wording belongs to #2003. |  |
| `backupBranchesLine` | zh-Hant | K | Matches English logic and terms; MiB wording belongs to #2003. |  |
| `backupBranchesLine` | de | A | MC-5631: counts branchChats and leftOut are available; replace 'Chat(s)' and 'Antwort(en)' with plural branches. MiB left to #2003. | (chat, branchChats, bytes, leftOut) => {         const parts = [];         if (branchChats > 0) {             const size = bytes === null ? 'Größe unbekannt' : bytes < 0... -> (chat: string, branchChats: number, bytes: number \| null, leftOut: number) => {         const parts: string[] = []         if (branchChats > 0) {             const size... |
| `backupBranchesLine` | es | A | MC-5631: call site has branchChats and leftOut, so replace 'chat(s)' and 'respuesta(s) omitida(s)' with proper plural branches. MiB left to... | (chat, branchChats, bytes, leftOut) => {         const parts = [];         if (branchChats > 0) {             const size = bytes === null ? 'tamaño desconocido' : bytes ... -> (chat: string, branchChats: number, bytes: number \| null, leftOut: number) => {         const parts: string[] = []         if (branchChats > 0) {             const size... |
| `backupBranchesLine` | vi | K | matches English, logic and interpolations intact; MiB is #2003 scope. |  |
| `backupFinishedAfterReload` | ko | K | Matches English, no added claim. |  |
| `backupFinishedAfterReload` | ja | K | Matches English, keeps complete-file and lost-list distinction. |  |
| `backupFinishedAfterReload` | cn | K | Meaning matches English. ASCII punctuation is typographic taste with no ui-copy rule; the surrounding cn strings are mixed (cardUpdate vers... |  |
| `backupFinishedAfterReload` | zh-Hant | K | Meaning matches English; punctuation width is taste, no named rule, and the sibling backupSnapshotNote has the same ASCII style. |  |
| `backupFinishedAfterReload` | de | K | Matches English, keeps the complete-file and lost-list distinction. |  |
| `backupFinishedAfterReload` | es | K | Matches English, keeps the file-complete versus list-lost distinction; 'respaldo' matches neighbouring backup task strings. |  |
| `backupFinishedAfterReload` | vi | K | matches English including the complete-file and lost-list distinction. |  |
| `backupForkChatDataKind` | ko | K | Kind names match English; 탈옥 is the established term in the file. |  |
| `backupForkChatDataKind` | ja | K | All six kinds translated consistently, switch structure intact. |  |
| `backupForkChatDataKind` | cn | K | All six kinds match English; terms consistent. |  |
| `backupForkChatDataKind` | zh-Hant | K | All six kinds match English; 越獄 and 記憶 consistent with locale. |  |
| `backupForkChatDataKind` | de | K | All six kinds match English; terms consistent with Lore-Buch/Jailbreak usage in de. |  |
| `backupForkChatDataKind` | es | K | All six kinds match English; terms consistent with es backup strings. |  |
| `backupForkChatDataKind` | vi | K | all six kinds match English; terms consistent with sibling alternatives wording. |  |
| `backupForkChatDataLeftOut` | ko | K | Matches English; readable and keeps the saved-chats distinction. |  |
| `backupForkChatDataLeftOut` | ja | K | Faithful and clearer than English; expressions intact. |  |
| `backupForkChatDataLeftOut` | cn | K | Matches English; consequence and saved-chats distinction preserved. |  |
| `backupForkChatDataLeftOut` | zh-Hant | K | Keeps all consequences and expressions; matches English. |  |
| `backupForkChatDataLeftOut` | de | A | MC-5631: call site has count, so replace the 'Chat(s)' hack with a proper plural branch. | (count, names) => &#96;${count} Chat(s) hatten Daten, die nur diese App... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 Chat hatte' : &#96;${count} Chats hatten&#96;} Daten, die nur diese App... |
| `backupForkChatDataLeftOut` | es | A | MC-5631: call site has the count, so replace the 'chat(s)' hack with a proper plural branch. | (count, names) => &#96;${count} chat(s) tenían datos que solo usa esta ... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 chat tenía' : &#96;${count} chats tenían&#96;} datos que solo usa esta ... |
| `backupForkChatDataLeftOut` | vi | K | matches English; count, names and list logic intact. |  |
| `backupInlaysLeftOut` | ko | K | Matches English and sibling restore strings (인레이 term and parenthetical list). |  |
| `backupInlaysLeftOut` | ja | K | Matches English incl. missing-display consequence; インレイ term consistent. |  |
| `backupInlaysLeftOut` | cn | K | Matches English and uses 内嵌文件 consistently with sibling inlay strings; cn has no plural split need. |  |
| `backupInlaysLeftOut` | zh-Hant | K | Covers image/video/audio/signature, unreadable or unsupported, missing display; Chinese needs no singular/plural split. |  |
| `backupInlaysLeftOut` | de | K | Singular/plural branches and all inlay kinds preserved; matches English. |  |
| `backupInlaysLeftOut` | es | K | Matches English, singular/plural branches correct, consequence kept; 'inlay' matches es neighbours. |  |
| `backupInlaysLeftOut` | vi | K | matches English; inlay objects described fully (images, video, audio, signatures); logic intact. |  |
| `backupInlaysOldStoreUnlisted` | ko | K | Matches English; 인레이 term consistent. |  |
| `backupInlaysOldStoreUnlisted` | ja | K | Matches English meaning and term インレイ. |  |
| `backupInlaysOldStoreUnlisted` | cn | K | Matches English; term 内嵌文件 consistent. |  |
| `backupInlaysOldStoreUnlisted` | zh-Hant | K | Matches English meaning and 內嵌檔案 term. |  |
| `backupInlaysOldStoreUnlisted` | de | K | Matches English; 'Inlay-Speicher' consistent with sibling key. |  |
| `backupInlaysOldStoreUnlisted` | es | K | Matches English; 'inlays' and 'almacén antiguo' consistent with neighbouring strings. |  |
| `backupInlaysOldStoreUnlisted` | vi | K | matches English, term 'inlay' consistent with sibling. |  |
| `backupLoadWorkInProgress` | ko | K | Matches English meaning and remedy; no unguaranteed claim added. |  |
| `backupLoadWorkInProgress` | ja | K | Matches English, full cause list and remedy kept, load-not-started stated. |  |
| `backupLoadWorkInProgress` | cn | K | Matches English, refusal and remedy preserved. |  |
| `backupLoadWorkInProgress` | zh-Hant | K | Faithful to English. 對話 is established zh-Hant vocabulary for chats (過往對話; 228 uses), so 對話回覆 is not an inconsistent term. |  |
| `backupLoadWorkInProgress` | de | K | Matches English, keeps remedy and not-loaded outcome. |  |
| `backupLoadWorkInProgress` | es | K | Faithful to English: refusal, remedy and the reload remark all kept; tu register consistent. |  |
| `backupLoadWorkInProgress` | vi | K | matches English, load-not-started outcome and remedy kept. |  |
| `backupOversizeLeftOut` | ko | A | English now says a left-out entry may keep only a placeholder; ko still claims characters always do. | (items) => &#96;${items.length}개 항목이 4 GiB 이상이라 백업 파일의 항목 하나에 담을 수 있는 크기를 넘으므로 해당 내용은 백업에 들어 있지 않습니다(캐릭터에는 자리 표시자만 남습니다):\n\n${items.join('\n... -> (items: string[]) =>         &#96;${items.length}개 항목이 4 GiB 이상이라 백업 파일의 항목 하나에 담을 수 있는 크기를 넘으므로 해당 내용은 백업에 들어 있지 않습니다(제외된 항목에는 자리 표시자만 남을 수 있습니다):\n\n${items.join('\n... |
| `backupOversizeLeftOut` | ja | A | English changed: placeholder remark now applies only to a left-out entry that may keep one, not always to characters. | (items) => &#96;${items.length}件の項目が4 GiB以上あり、バックアップファイルの1エントリに収まる容量を超えているため、それらの内容はバックアップに含まれていません（キャラクターにはプレースホルダーのみが残ります）：\n\n${items.join('\n... -> (items: string[]) =>         &#96;${items.length}件の項目が4 GiB以上あり、バックアップファイルの1エントリに収まる容量を超えているため、それらの内容はバックアップに含まれていません（除外されたエントリにはプレースホルダーのみが残る場合があります）：\n\n${items.join('...... |
| `backupOversizeLeftOut` | cn | A | English changed: placeholder remark now '(a left-out entry may keep only a placeholder)'; cn still says a character keeps one. | (items) => &#96;有 ${items.length} 个项目达到或超过 4 GiB，超出了备份文件单个条目所能容纳的大小，因此它们的内容不在备份中（角色只保留一个占位符）：\n\n${items.joi... -> (items: string[]) =>         &#96;有 ${items.length} 个项目达到或超过 4 GiB，超出了备份文件单个条目所能容纳的大小，因此它们的内容不在备份中（被省略的条目可能只保留一个占位符）：\n\n${items.joi... |
| `backupOversizeLeftOut` | zh-Hant | A | English changed: placeholder remark now applies to a left-out entry and is hedged ('may keep only'), not to characters. | (items) => &#96;有 ${items.length} 個項目達到或超過 4 GiB，超出了備份檔案單一項目所能容納的大小，因此它們的內容不在備份中（角色只保留一個預留位置）：\n\n${items.jo... -> (items: string[]) =>         &#96;有 ${items.length} 個項目達到或超過 4 GiB，超出了備份檔案單一項目所能容納的大小，因此它們的內容不在備份中（被略過的項目可能只保留一個預留位置）：\n\n${items.jo... |
| `backupOversizeLeftOut` | de | A | English changed: placeholder remark now applies only to left-out entries and is hedged (may keep). Rewrite parenthetical accordingly. | (items) => &#96;${items.length === 1 ? '1 Element ist' : &#96;${items.length} Elemente sind&#96;} 4 GiB oder größer, was mehr ist, als ein einzelner Eintrag einer Backup...... -> (items: string[]) =>         &#96;${items.length === 1 ? '1 Element ist' : &#96;${items.length} Elemente sind&#96;} 4 GiB oder größer, was mehr ist, als ein einzelner Ei...... |
| `backupOversizeLeftOut` | es | A | English changed: placeholder remark now applies only to a left-out entry that may keep one, not always to a character. | (items) => &#96;${items.length === 1 ? '1 elemento ocupa' : &#96;${items.length} elementos ocupan&#96;} 4 GiB o más, que es más de lo que cabe en una sola entrada de un ...... -> (items: string[]) =>         &#96;${items.length === 1 ? '1 elemento ocupa' : &#96;${items.length} elementos ocupan&#96;} 4 GiB o más, que es más de lo que cabe en una s...... |
| `backupOversizeLeftOut` | vi | A | English changed: placeholder remark now applies to a left-out entry that may keep one, not to characters only. | (items) => &#96;${items.length} mục có dung lượng từ 4 GiB trở lên, vượt quá mức mà một mục trong tệp sao lưu có thể chứa, nên nội dung của chúng không có trong bản sao ...... -> (items: string[]) =>         &#96;${items.length} mục có dung lượng từ 4 GiB trở lên, vượt quá mức mà một mục trong tệp sao lưu có thể chứa, nên nội dung của chúng không...... |
| `backupReadyToSave` | ko | K | Matches English; OK press starts the save, no unguaranteed claim. |  |
| `backupReadyToSave` | ja | K | Matches English; accurate for the pre-write click prompt; terms consistent with neighbouring backup strings. |  |
| `backupReadyToSave` | cn | K | Matches English; 确定 for OK, 请 before imperative is standard register, no extra claim. |  |
| `backupReadyToSave` | zh-Hant | K | Matches English, no unguaranteed claim; 請按「確定」 is standard register and uses local quotes. |  |
| `backupReadyToSave` | de | K | Matches English, formal Sie, no unguaranteed claim; OK press starts saving. |  |
| `backupReadyToSave` | es | K | Matches English; tú register and OK button label consistent with es neighbours (Pulsa, ok: OK). |  |
| `backupReadyToSave` | vi | K | Matches English; OK button label and 'start saving' claim are accurate, no unguaranteed claim. |  |
| `backupSaveColdData` | ko | K | Matches English; 콜드 스토리지 is the file's established term. |  |
| `backupSaveColdData` | ja | K | Counter line, matches English, interpolations intact. |  |
| `backupSaveColdData` | cn | K | Counter line matches English; term 冷存储 acceptable. |  |
| `backupSaveColdData` | zh-Hant | K | Counter line matches English; 冷儲存 consistent with locale. |  |
| `backupSaveColdData` | de | K | Counter line matches English; 'Kaltlager' consistent with existing de usage. |  |
| `backupSaveColdData` | es | K | Matches English; 'almacenamiento frío' consistent with es cold-storage strings; counter intact. |  |
| `backupSaveColdData` | vi | K | 'bộ nhớ lạnh' is the established vi term for cold storage elsewhere in the file. |  |
| `backupSaveDownloading` | ko | K | Matches English progress line. |  |
| `backupSaveDownloading` | ja | K | Matches English progress line. |  |
| `backupSaveDownloading` | cn | K | Matches English counter line. |  |
| `backupSaveDownloading` | zh-Hant | K | Matches English progress line; interpolations intact. |  |
| `backupSaveDownloading` | de | K | Matches English progress line, interpolations intact. |  |
| `backupSaveDownloading` | es | K | Matches English progress line; counter intact. |  |
| `backupSaveDownloading` | vi | K | matches English progress line, interpolations intact. |  |
| `backupSaveInlays` | ko | A | Inconsistent term: '채팅 이미지' narrows inlays (also video, audio, signatures); file uses 인레이 for the noun (backupNounInlays). | (done, total) => &#96;로컬 백업 채팅 이미지 저장 중... (${done} / ${total})&#96; -> (done: number, total: number) => &#96;로컬 백업 인레이 저장 중... (${done} / ${total})&#96; |
| `backupSaveInlays` | ja | A | Narrows inlays to chat images; English says inlays and sibling backupInlaysLeftOut uses インレイ (video, audio, signatures too). | (done, total) => &#96;ローカルバックアップのチャット画像を保存中… (${done} / ${total})&#96; -> (done: number, total: number) => &#96;ローカルバックアップのインレイを保存中… (${done} / ${total})&#96; |
| `backupSaveInlays` | cn | A | Wrong object: 聊天图片 narrows inlays (also video, audio, signatures); cn uses 内嵌文件 for inlays in sibling backup strings. | (done, total) => &#96;正在保存本地备份的聊天图片...（${done} / ${total}）&#96; -> (done: number, total: number) => &#96;正在保存本地备份的内嵌文件...（${done} / ${total}）&#96; |
| `backupSaveInlays` | zh-Hant | A | Rule: wrong object term. 聊天圖片 narrows inlays (also video, audio, signatures); use 內嵌檔案 as in backupInlaysLeftOut. | (done, total) => &#96;正在儲存本機備份的聊天圖片...（${done} / ${total}）&#96; -> (done: number, total: number) => &#96;正在儲存本機備份的內嵌檔案...（${done} / ${total}）&#96; |
| `backupSaveInlays` | de | A | 'Chat-Bilder' narrows inlays (also video, audio, signatures); use the term 'Inlays' as in sibling backupInlaysLeftOut. | (done, total) => &#96;Chat-Bilder des lokalen Backups werd... -> (done: number, total: number) => &#96;Inlays des lokalen Backups werd... |
| `backupSaveInlays` | es | A | Wrong object: 'imágenes de chat' narrows inlays (also video, audio, signatures); es neighbours use the term 'inlays'. | (done, total) => &#96;Guardando las imágenes de chat de la copia de seguridad... -> (done: number, total: number) => &#96;Guardando los inlays de la copia de seguridad... |
| `backupSaveInlays` | vi | A | 'ảnh trong cuộc trò chuyện' narrows inlays, which include video, audio and signatures; sibling keys use 'inlay'. | (done, total) => &#96;Đang lưu ảnh trong cuộc trò chuyện của bản sao lưu cục bộ... (${done} / ${total})&#96; -> (done: number, total: number) => &#96;Đang lưu inlay của bản sao lưu cục bộ... (${done} / ${total})&#96; |
| `backupSavePartialColdData` | ko | K | Matches English; 부분 = partial backup, consistent. |  |
| `backupSavePartialColdData` | ja | K | Counter line matching English; consistent with full-backup variant. |  |
| `backupSavePartialColdData` | cn | K | Matches English counter line. |  |
| `backupSavePartialColdData` | zh-Hant | K | Matches English; 部分 correctly means selected-items backup. |  |
| `backupSavePartialColdData` | de | K | Matches English; 'teilweise' conveys a selected-items backup, same as English 'partial'. |  |
| `backupSavePartialColdData` | es | K | Matches English; 'parcial' means selected-items backup; counter intact. |  |
| `backupSavePartialColdData` | vi | K | matches English; 'một phần' correctly means partial backup; term consistent. |  |
| `backupSavePartialProgress` | ko | K | Matches English counter line. |  |
| `backupSavePartialProgress` | ja | K | Matches English counter line. |  |
| `backupSavePartialProgress` | cn | K | Matches English counter line; 部分 means selected-items backup. |  |
| `backupSavePartialProgress` | zh-Hant | K | Matches English progress counter. |  |
| `backupSavePartialProgress` | de | K | Matches English counter line. |  |
| `backupSavePartialProgress` | es | K | Matches English; counter intact. |  |
| `backupSavePartialProgress` | vi | K | matches English counter line. |  |
| `backupSaveProgress` | ko | K | Matches English counter line. |  |
| `backupSaveProgress` | ja | K | Matches English counter line. |  |
| `backupSaveProgress` | cn | K | Matches English counter line. |  |
| `backupSaveProgress` | zh-Hant | K | Matches English progress counter. |  |
| `backupSaveProgress` | de | K | Matches English counter line. |  |
| `backupSaveProgress` | es | K | Matches English; counter intact. |  |
| `backupSaveProgress` | vi | K | matches English counter line. |  |
| `backupSaveSkippedAsset` | ko | K | Natural Korean order, straight quotes, interpolations intact. |  |
| `backupSaveSkippedAsset` | ja | K | Natural item label with 「」 quotes, order flipped for grammar, expressions intact. |  |
| `backupSaveSkippedAsset` | cn | K | Matches English; local quoting kept. |  |
| `backupSaveSkippedAsset` | zh-Hant | K | Item label matches English order semantics; 「」 quoting is this locale's convention. |  |
| `backupSaveSkippedAsset` | de | K | Well-formed German quote pair, order fits inside the skipped list. |  |
| `backupSaveSkippedAsset` | es | K | Matches English item label; straight quotes fine for es and the composition inside the skipping list reads correctly. |  |
| `backupSaveSkippedAsset` | vi | K | matches English item label, interpolations intact. |  |
| `backupSaveSkipping` | ko | K | Matches English; no failure claim added. |  |
| `backupSaveSkipping` | ja | K | Matches English progress remark. |  |
| `backupSaveSkipping` | cn | K | Matches English progress sub-line. |  |
| `backupSaveSkipping` | zh-Hant | K | Matches English second progress line; items interpolation intact. |  |
| `backupSaveSkipping` | de | K | Matches English; participle phrasing acceptable in the progress parentheses. |  |
| `backupSaveSkipping` | es | K | Matches English; no cause claimed, items interpolation intact. |  |
| `backupSaveSkipping` | vi | K | matches English, parentheses and items kept. |  |
| `bootstrap.dataCorruptionDetected` | ko | K | Matches English; maintainer wording, consistent with reportErrorQuestion. |  |
| `bootstrap.dataCorruptionDetected` | ja | K | Matches English, interpolations and newlines intact, ロアブック term consistent. |  |
| `bootstrap.dataCorruptionDetected` | cn | K | Matches English, interpolations and newlines intact. |  |
| `bootstrap.dataCorruptionDetected` | zh-Hant | K | Matches English structure, name and type interpolations; Lorebook is the locale's dominant term. |  |
| `bootstrap.dataCorruptionDetected` | de | A | Mismatched quote pair (opening typographic, closing straight) around module name; use straight quotes per MC-5630. | (name, type) => &#96;Datenkorruption erkannt\n\nDas Modul „${name}" weist ein beschä... -> (name: string, type: string) => &#96;Datenkorruption erkannt\n\nDas Modul "${name}" weist ein beschä... |
| `bootstrap.dataCorruptionDetected` | es | K | Matches English meaning and interpolations; Title Case headings are not mass-converted (MC-5630); 'Libro de Lore' is the es term. |  |
| `bootstrap.dataCorruptionDetected` | vi | K | matches English; escapes and interpolations intact, term lorebook consistent with file. |  |
| `bootstrap.diagnosticInformation` | ko | K | Matches English, markdown code fence and reminder intact. |  |
| `bootstrap.diagnosticInformation` | ja | K | Matches English incl. sensitive-info reminder; markdown fence and escapes intact. |  |
| `bootstrap.diagnosticInformation` | cn | K | Matches English; sensitive-info reminder and code fence intact. |  |
| `bootstrap.diagnosticInformation` | zh-Hant | K | Keeps markdown, code fence, reportData and sensitive-info reminder; matches English. |  |
| `bootstrap.diagnosticInformation` | de | K | Matches English, keeps sensitive-information reminder and code block. |  |
| `bootstrap.diagnosticInformation` | es | K | Matches English incl. sensitive-info reminder and code fence; tu register consistent. |  |
| `bootstrap.diagnosticInformation` | vi | K | matches English including sensitive-info reminder; markdown fence intact. |  |
| `bootstrap.resetLorebookQuestion` | ko | A | Structure: English has a blank line before the No sentence; ko lacked it. Wording stays; 'Reset' matches English, which is not misleading e... | 이 손상된 모듈의 로어북 데이터만 초기화하시겠습니까?\n(다른 모듈이나 캐릭터 데이터는 영향받지 않습니다)\n"아니오"를 선택하면 데이터가 그대로 유지되지만 오류가 계속 발생할 수 있습니다. -> 이 손상된 모듈의 로어북 데이터만 초기화하시겠습니까?\n(다른 모듈이나 캐릭터 데이터는 영향받지 않습니다)\n\n"아니오"를 선택하면 데이터가 그대로 유지되지만 오류가 계속 발생할 수 있습니다. |
| `bootstrap.resetLorebookQuestion` | ja | R | ja matches English, but English never says Yes erases the module's lorebook entries; destructive loss unnamed, so English fix first. |  |
| `bootstrap.resetLorebookQuestion` | cn | K | Matches English; 重置 conveys data reset, No consequence kept. |  |
| `bootstrap.resetLorebookQuestion` | zh-Hant | A | Broken markup: **不會** shows literal asterisks because confirm alerts render plain text; English uses caps. Also add missing final 。. | 只重設此特定損毀模組中的 Lorebook 資料嗎？\n（其他模組與角色資料**不會**受到影響）\n\n選擇「否」會保留資料，但錯誤可能持續發生 -> 只重設此特定損毀模組中的 Lorebook 資料嗎？\n（其他模組與角色資料不會受到影響）\n\n選擇「否」會保留資料，但錯誤可能持續發生。 |
| `bootstrap.resetLorebookQuestion` | de | A | Mismatched quote pair around „Nein"; use straight quotes per MC-5630. Meaning kept faithful to English. | ...beeinflusst)\n\nWenn Sie „Nein" wählen, bleiben die... -> ...beeinflusst)\n\nWenn Sie "Nein" wählen, bleiben die... |
| `bootstrap.resetLorebookQuestion` | es | R | English never says Yes erases the module's lorebook entries; es is faithful, so English must be fixed first. Also 'específico' is filler. |  |
| `bootstrap.resetLorebookQuestion` | vi | K | Matches unchanged English including scope limit and No consequence; English omits that Yes erases lorebook entries (flagged as EN source is... |  |
| `byafSeveralCharacters` | ko | K | Matches English; 임포트 term preserved. |  |
| `byafSeveralCharacters` | ja | K | Matches English, states nothing imported. |  |
| `byafSeveralCharacters` | cn | K | Matches English; refusal and nothing imported preserved. |  |
| `byafSeveralCharacters` | zh-Hant | K | Matches English: refused, not imported; terms consistent. |  |
| `byafSeveralCharacters` | de | K | Matches English, states refusal and nothing imported. |  |
| `byafSeveralCharacters` | es | K | Matches English; states that nothing was imported; wording clear. |  |
| `byafSeveralCharacters` | vi | K | matches English; refusal and not-imported outcome kept. |  |
| `byafUnsupportedVersion` | ko | K | Matches English; 임포트 term preserved. |  |
| `byafUnsupportedVersion` | ja | K | Matches English, states not imported. |  |
| `byafUnsupportedVersion` | cn | K | Matches English; refusal and nothing imported preserved. |  |
| `byafUnsupportedVersion` | zh-Hant | K | Matches English: unreadable version, not imported. |  |
| `byafUnsupportedVersion` | de | K | Matches English, states refusal and nothing imported. |  |
| `byafUnsupportedVersion` | es | K | Matches English refusal with nothing imported. |  |
| `byafUnsupportedVersion` | vi | K | matches English; refusal and not-imported outcome kept. |  |
| `cardUpdate.changedCount` | ko | K | Korean has no plural distinction; short and correct. |  |
| `cardUpdate.changedCount` | ja | K | Japanese has no singular/plural split; count form correct for 0, 1, 2, 12345. |  |
| `cardUpdate.changedCount` | cn | K | Chinese needs no singular branch; matches English count. |  |
| `cardUpdate.changedCount` | zh-Hant | K | Chinese has no singular/plural split; 項變更 counts fields correctly. |  |
| `cardUpdate.changedCount` | de | K | Proper singular/plural branch, matches English. |  |
| `cardUpdate.changedCount` | es | K | Correct es plural branch (1 cambio, N cambios) and count interpolation. |  |
| `cardUpdate.changedCount` | vi | K | vi has no plural inflection; matches English count semantics. |  |
| `cardUpdate.disabledNoRisuSettings` | ko | K | Matches English. |  |
| `cardUpdate.disabledNoRisuSettings` | ja | K | Matches English reason text. |  |
| `cardUpdate.disabledNoRisuSettings` | cn | K | Matches English; short reason text. |  |
| `cardUpdate.disabledNoRisuSettings` | zh-Hant | K | Matches English; 應用程式專屬 consistent with locale. |  |
| `cardUpdate.disabledNoRisuSettings` | de | K | Matches English; 'app-spezifisch' consistent with surrounding text. |  |
| `cardUpdate.disabledNoRisuSettings` | es | K | Matches English; 'ajustes específicos de la app' is natural. |  |
| `cardUpdate.disabledNoRisuSettings` | vi | K | matches English; term consistent with sibling keys. |  |
| `cardUpdate.moduleNote` | ko | K | Matches English; 로어북 term consistent. |  |
| `cardUpdate.moduleNote` | ja | K | Matches English; module-not-installed distinction retained. |  |
| `cardUpdate.moduleNote` | cn | K | Matches English and the call site; only punctuation width differs, which is taste with no named rule. |  |
| `cardUpdate.moduleNote` | zh-Hant | K | Matches English; module-not-installed claim is true. Punctuation width is taste only. |  |
| `cardUpdate.moduleNote` | de | K | Matches English; 'Lorebook' matches the same sheet's sectionLore label, which this note points to. |  |
| `cardUpdate.moduleNote` | es | K | Matches English and the code behavior (module never installed); es terms Libro de lore/scripts/disparadores consistent. |  |
| `cardUpdate.moduleNote` | vi | K | matches English; 'Sổ tri thức' equals the sheet's own section label. |  |
| `cardUpdate.postHistoryNote` | ko | K | Matches English; no competing term for post-history in ko file. |  |
| `cardUpdate.postHistoryNote` | ja | K | Matches English; 履歴後指示 is understandable and consistent. |  |
| `cardUpdate.postHistoryNote` | cn | K | Matches English; 历史后指令 consistent with existing cn term. |  |
| `cardUpdate.postHistoryNote` | zh-Hant | K | Matches English meaning and call-site condition. |  |
| `cardUpdate.postHistoryNote` | de | K | Matches English, states instructions are not applied. |  |
| `cardUpdate.postHistoryNote` | es | K | Matches English; 'instrucciones posteriores al historial' is a clear rendering and the not-applied outcome is kept. |  |
| `cardUpdate.postHistoryNote` | vi | K | matches English, not-applied outcome kept. |  |
| `cardUpdate.restored` | ko | K | Matches English and sibling cardUpdate strings; documented card-update notice (MC-7355). |  |
| `cardUpdate.restored` | ja | K | Matches English; Trash copy retention kept (MC-7355). |  |
| `cardUpdate.restored` | cn | K | Matches English; Trash copy preserved, 回收站 consistent. |  |
| `cardUpdate.restored` | zh-Hant | K | Matches English; 垃圾桶 consistent with undoRefusal strings; documented card-update notice preserved. |  |
| `cardUpdate.restored` | de | K | Matches English, keeps Trash copy statement; du-block register matches neighbours. |  |
| `cardUpdate.restored` | es | K | Matches English; keeps the Trash-copy-remains fact required by MC-6968/MC-7355; 'papelera' consistent. |  |
| `cardUpdate.restored` | vi | K | matches English; Trash term consistent with other cardUpdate strings. |  |
| `cardUpdate.sheetIntro` | ko | K | Matches English; adjacent strings use the same 휴지통 wording. |  |
| `cardUpdate.sheetIntro` | ja | K | Matches English; Trash promise preserved per documented card-update notice. |  |
| `cardUpdate.sheetIntro` | cn | K | Matches English; Trash-first promise preserved. |  |
| `cardUpdate.sheetIntro` | zh-Hant | K | Faithful to English; promise of next step preserved. |  |
| `cardUpdate.sheetIntro` | de | R | Du-form, but whole cardUpdate block (nameMismatch, refusal strings) is du throughout; block not converted per rules, maintainer to decide. ... |  |
| `cardUpdate.sheetIntro` | es | K | Matches English; tu register consistent with es sheet strings; Trash notice preserved. |  |
| `cardUpdate.sheetIntro` | vi | K | matches English promise about Trash step. |  |
| `cardUpdate.updated` | ko | K | Matches English; count form fine in Korean, Trash note preserved. |  |
| `cardUpdate.updated` | ja | K | Matches English, interpolations intact, Trash note kept; no plural needed in ja. |  |
| `cardUpdate.updated` | cn | K | Interpolations intact, meaning matches. ASCII colon is taste and the same block uses ASCII colon in versionLine. |  |
| `cardUpdate.updated` | zh-Hant | K | Matches English, interpolations intact; Chinese needs no plural branch. Colon width is taste only. |  |
| `cardUpdate.updated` | de | K | Proper singular/plural branch, matches English; du-block register matches neighbours. |  |
| `cardUpdate.updated` | es | K | Correct singular/plural branches, name and count interpolated, Trash fact preserved; matches English. |  |
| `cardUpdate.updated` | vi | K | matches English; 'phần' needs no plural form; interpolations intact. |  |
| `cbsNotABlock` | ko | K | Matches English; name carries its own # or : prefix and the particle 은(는) handles any ending. |  |
| `cbsNotABlock` | ja | K | Matches English; name keeps its # or : prefix. |  |
| `cbsNotABlock` | cn | K | Matches English; 块 is the term used for blocks, no unguaranteed claim. |  |
| `cbsNotABlock` | zh-Hant | K | Matches English; 區塊 and 結束 terms consistent with neighbouring cbs keys. |  |
| `cbsNotABlock` | de | K | Matches English; name carries the raw head, text is a static judgement. |  |
| `cbsNotABlock` | es | K | Matches English; name carries its own prefix, wording is plain and effective. |  |
| `cbsNotABlock` | vi | K | Matches English; name interpolation intact and makes no extra claim. |  |
| `cbsStrayBlockClose` | ko | K | Matches English meaning, no unguaranteed claim. |  |
| `cbsStrayBlockClose` | ja | K | Matches English meaning; static check claim only. |  |
| `cbsStrayBlockClose` | cn | K | Faithful to English; states the checker's finding only. |  |
| `cbsStrayBlockClose` | zh-Hant | K | Faithful to English; 結束/區塊 match cbsUnclosedMacro neighbours. |  |
| `cbsStrayBlockClose` | de | K | Faithful to English, no unguaranteed claim. |  |
| `cbsStrayBlockClose` | es | K | Matches English meaning for a closer with no open block. |  |
| `cbsStrayBlockClose` | vi | K | Matches English meaning; interpolation intact. |  |
| `cbsUnclosed` | ko | K | Matches English; states the static finding only. |  |
| `cbsUnclosed` | ja | K | Matches English; accurate for long heads with arguments. |  |
| `cbsUnclosed` | cn | K | Matches English meaning; 从未闭合 is clear for a block left open. |  |
| `cbsUnclosed` | zh-Hant | K | Matches English and sibling cbsUnclosedMacro wording (從未結束). |  |
| `cbsUnclosed` | de | K | Faithful to English. |  |
| `cbsUnclosed` | es | K | Matches English; no unguaranteed claim. |  |
| `cbsUnclosed` | vi | K | Faithful to English; no overclaim. |  |
| `charBulkExportDone` | ko | K | Korean has no plural; count 0, 1 and many all read correctly. |  |
| `charBulkExportDone` | ja | K | Matches English, count 1/many handled; zero reads acceptably. |  |
| `charBulkExportDone` | cn | K | Chinese has no plural; count and meaning match English. Zero-count awkwardness is English-side only. |  |
| `charBulkExportDone` | zh-Hant | K | Matches English; no plural distinction needed in Chinese; 匯出/角色 consistent. |  |
| `charBulkExportDone` | de | K | Matches English with correct singular/plural. |  |
| `charBulkExportDone` | es | K | Proper singular/plural branch, matches English and surrounding export wording. |  |
| `charBulkExportDone` | vi | K | No singular/plural distinction in Vietnamese; count 0, 1, many all read correctly. |  |
| `charBulkSkippedHeader` | ko | K | Matches English; works for any count. |  |
| `charBulkSkippedHeader` | ja | K | Matches English; counter 件 needs no plural branch. |  |
| `charBulkSkippedHeader` | cn | K | Matches English; 项 fits mixed skipped items, colon introduces the list. |  |
| `charBulkSkippedHeader` | zh-Hant | K | Matches English; 略過 is the file's term for skipped. |  |
| `charBulkSkippedHeader` | de | K | Matches English with correct plural. |  |
| `charBulkSkippedHeader` | es | K | Plural branches correct; matches English. |  |
| `charBulkSkippedHeader` | vi | K | Matches English; Vietnamese needs no plural branch. |  |
| `charBulkSkippedLine` | ko | K | Pure name: reason format, identical to English. |  |
| `charBulkSkippedLine` | ja | K | Structure name: reason preserved; ASCII colon fine in ja. |  |
| `charBulkSkippedLine` | cn | K | Full-width colon matches cn punctuation; interpolations intact. |  |
| `charBulkSkippedLine` | zh-Hant | K | Interpolations intact; full-width colon matches zh-Hant punctuation. |  |
| `charBulkSkippedLine` | de | K | Pure name: reason pattern, matches English. |  |
| `charBulkSkippedLine` | es | K | Pure name: reason format, identical to English. |  |
| `charBulkSkippedLine` | vi | K | Name and reason interpolation unchanged; ASCII colon fine in vi. |  |
| `charDuplicateDone` | ko | K | Matches English; 복제 is the established term for duplicate. |  |
| `charDuplicateDone` | ja | K | Matches English with count branch; 複製 is the term used for duplicate. |  |
| `charDuplicateDone` | cn | K | 复制 matches charLogDup term; count form fine in Chinese. |  |
| `charDuplicateDone` | zh-Hant | K | Matches English; 已複製 consistent with charLogDup. |  |
| `charDuplicateDone` | de | K | Matches English; correct plural. |  |
| `charDuplicateDone` | es | K | Plural branches correct; matches English. |  |
| `charDuplicateDone` | vi | K | 'Nhân bản' matches the locale's duplicate term (chatShellDuplicate). |  |
| `charDuplicateName` | ko | K | Matches English; 사본 is the standard term for a copy. |  |
| `charDuplicateName` | ja | K | Matches English; full-width parentheses conventional in ja, saved name. |  |
| `charDuplicateName` | cn | K | （副本） is the standard term; matches English '(copy)'. |  |
| `charDuplicateName` | zh-Hant | K | Matches English; 副本 is the standard copy suffix. |  |
| `charDuplicateName` | de | K | Matches English; (Kopie) is the standard term. |  |
| `charDuplicateName` | es | K | Standard 'copia' suffix, matches English. |  |
| `charDuplicateName` | vi | K | '(bản sao)' is the standard copy suffix. |  |
| `charLogCount` | ko | K | Matches English; no plural issue in Korean, so the '1 items' defect does not apply. |  |
| `charLogCount` | ja | K | 件 is count-neutral so English '1 items' defect does not carry over. |  |
| `charLogCount` | cn | K | Matches English; no plural needed in Chinese. |  |
| `charLogCount` | zh-Hant | K | Matches English; Chinese has no plural so '1 items' defect does not carry over. |  |
| `charLogCount` | de | A | Plural: 'Einträge' is wrong for n=1; MC-5631 allows a plural branch where the call site has the count. | (n) => &#96;${n} Einträge&#96; -> (n: number) => n === 1 ? &#96;1 Eintrag&#96; : &#96;${n} Einträge&#96; |
| `charLogCount` | es | A | Plural rule: n=1 renders '1 elementos'; add singular branch. | (n) => &#96;${n} elementos&#96; -> (n: number) => n === 1 ? '1 elemento' : &#96;${n} elementos&#96; |
| `charLogCount` | vi | K | 'mục' has no plural issue, so English '1 items' defect does not apply. |  |
| `charLogTitle` | ko | K | Matches English heading, no unguaranteed claim. |  |
| `charLogTitle` | ja | K | Matches English heading; 変更履歴 is natural. |  |
| `charLogTitle` | cn | K | Matches English and uses 更改记录 consistent with charLogMenu and full-width colon. |  |
| `charLogTitle` | zh-Hant | K | Matches English and charLogMenu term 變更記錄. |  |
| `charLogTitle` | de | K | Matches English; Änderungsprotokoll is established. |  |
| `charLogTitle` | es | K | Matches English; 'Historial de cambios' is consistent log term. |  |
| `charLogTitle` | vi | K | Matches English heading. |  |
| `charMemoCounter` | ko | K | Language-neutral counter, identical to English. |  |
| `charMemoCounter` | ja | K | Pure numeric counter, identical expression. |  |
| `charMemoCounter` | cn | K | Numeric counter, identical to English. |  |
| `charMemoCounter` | zh-Hant | K | Pure numeric counter, identical to English. |  |
| `charMemoCounter` | de | K | Language-neutral counter. |  |
| `charMemoCounter` | es | K | Numeric counter identical to English. |  |
| `charMemoCounter` | vi | K | Language-neutral counter, identical to English. |  |
| `charMemoTitle` | ko | K | Matches English heading. |  |
| `charMemoTitle` | ja | K | Matches English heading. |  |
| `charMemoTitle` | cn | A | Inconsistent punctuation: all other cn label-plus-name titles (charLogTitle, homePersonaChip, studioOpenInNamed) use full-width colon; memo... | (name) => &#96;备注:${name}&#96; -> (name: string) => &#96;备注：${name}&#96; |
| `charMemoTitle` | zh-Hant | A | Keep rationale wrong: charLogTitle and every other zh-Hant label-plus-name title use full-width colon; memo is the sole outlier. Same fix a... | (name) => &#96;備註:${name}&#96; -> (name: string) => &#96;備註：${name}&#96; |
| `charMemoTitle` | de | K | Matches English. |  |
| `charMemoTitle` | es | K | Matches English; 'Nota' is effective. |  |
| `charMemoTitle` | vi | K | 'Ghi chú' is the right word for memo; matches English. |  |
| `chatImportChats` | ko | K | Matches English; uses the maintainer's term 임포트. Count is always 2 or more here. |  |
| `chatImportChats` | ja | K | Matches English; plural branch preserved, polite register consistent. |  |
| `chatImportChats` | cn | K | Matches English; 导入 consistent; count===1 branch is harmless. |  |
| `chatImportChats` | zh-Hant | K | Matches English; 匯入 and 個聊天 consistent; count 1 branch kept. |  |
| `chatImportChats` | de | K | Matches English with correct plural. |  |
| `chatImportChats` | es | K | Reachable only for 2+; both branches correct and match English. |  |
| `chatImportChats` | vi | K | Matches English; 'nhập' is the import term used in this locale. |  |
| `chatImportKoboldSettings` | ko | K | Faithful to English, keeps Kobold Lite UI names and the 임포트 term. |  |
| `chatImportKoboldSettings` | ja | K | Matches English including remedy steps and Kobold UI names kept in English. |  |
| `chatImportKoboldSettings` | cn | K | Matches English, keeps UI names and remedy steps; 请 is standard register. |  |
| `chatImportKoboldSettings` | zh-Hant | K | Faithful to English, remedy steps and quoted UI names preserved. |  |
| `chatImportKoboldSettings` | de | K | Faithful, keeps Kobold Lite UI names and remedy; du imperative matches other German remedy strings. |  |
| `chatImportKoboldSettings` | es | K | Matches English, keeps remedy steps and Kobold Lite UI names exact; informal tu consistent with remedies in file. |  |
| `chatImportKoboldSettings` | vi | K | Keeps remedy steps and Kobold Lite UI names exactly; matches English. |  |
| `chatImportKoboldStory` | ko | K | Faithful to English, covers both causes, keeps 임포트. |  |
| `chatImportKoboldStory` | ja | K | Matches English, both causes and the importable kinds preserved. |  |
| `chatImportKoboldStory` | cn | K | Faithful to English including both causes and the only-importable remedy. |  |
| `chatImportKoboldStory` | zh-Hant | K | Faithful to English; both causes and the importable modes preserved. |  |
| `chatImportKoboldStory` | de | K | Faithful to English, covers both causes. |  |
| `chatImportKoboldStory` | es | K | Matches English meaning, both causes and the importable kinds preserved. |  |
| `chatImportKoboldStory` | vi | K | Both causes and the supported modes preserved. |  |
| `chatImportLeftOut` | ko | K | Matches English meaning and count; correct for 1 and many. |  |
| `chatImportLeftOut` | ja | K | Matches English meaning and count branches. |  |
| `chatImportLeftOut` | cn | K | Matches English; states chats from other characters were not imported. |  |
| `chatImportLeftOut` | zh-Hant | K | Matches English consequence: those chats were not imported. |  |
| `chatImportLeftOut` | de | K | Matches English, count forms correct. |  |
| `chatImportLeftOut` | es | A | Wrong construction: 'es/son con otro personaje' is an English calque. Revision keeps meaning, both count branches and the not-imported cons... | (count) => count === 1 ? &#96;1 chat del archivo es con otro personaje y no se importó.&#96; : &#96;${count} chats del archivo son con otros personajes y no se... -> (count: number) => count === 1 ? &#96;1 chat del archivo corresponde a otro personaje y no se importó.&#96; : &#96;${count} chats del archivo corresponden a otros person...... |
| `chatImportLeftOut` | vi | K | Matches English meaning and count; slightly stiff but accurate. |  |
| `chatImportLinesSkipped` | ko | K | Matches English; skipped lines and the rest imported are both conveyed. |  |
| `chatImportLinesSkipped` | ja | K | Matches English, count branches preserved. |  |
| `chatImportLinesSkipped` | cn | K | Matches English; skipped lines and remainder imported are conveyed. |  |
| `chatImportLinesSkipped` | zh-Hant | K | Matches English; skipped lines and remainder imported implied as in English. |  |
| `chatImportLinesSkipped` | de | K | Matches English, count forms correct. |  |
| `chatImportLinesSkipped` | es | K | Plural branches correct; matches English. |  |
| `chatImportLinesSkipped` | vi | K | Matches English; no plural branch needed. |  |
| `chatImportMediaNotKept` | ko | A | New English drops 'in the chat'; multi-chat total must not claim one chat. | (count) => &#96;채팅의 그림 또는 오디오 클립 ${count}개는 임포트하지 않았습니다.&#96; -> (count: number) => &#96;그림 또는 오디오 클립 ${count}개는 임포트하지 않았습니다.&#96; |
| `chatImportMediaNotKept` | ja | A | New English drops 'in the chat' (count totals several chats); ja must drop チャット内の to match. | (count) => count === 1 ? 'チャット内の1件の画像または音声クリップはインポートされませんでした。' : &#96;チャット内の ${count} 件の画像または音声クリップはイン... -> (count: number) => count === 1 ? '1件の画像または音声クリップはインポートされませんでした。' : &#96;${count} 件の画像または音声クリップはイン... |
| `chatImportMediaNotKept` | cn | A | English changed: drops 'in the chat' scope; cn must say 1 / N pictures or audio clips were not imported. | (count) => count === 1 ? &#96;聊天中有 1 张图片或音频片段未导入。&#96; : &#96;聊天中有 ${count} 张图片或音频片段未导入。&#96; -> (count: number) => count === 1 ? &#96;有 1 张图片或音频片段未导入。&#96; : &#96;有 ${count} 张图片或音频片段未导入。&#96; |
| `chatImportMediaNotKept` | zh-Hant | A | English now drops 'in the chat'; remove 聊天中 so multi-chat totals read true. | (count) => count === 1 ? &#96;聊天中有 1 張圖片或音訊片段未匯入。&#96; : &#96;聊天中有 ${count} 張圖片或音訊片段未匯入。&#96; -> (count: number) => count === 1 ? &#96;有 1 張圖片或音訊片段未匯入。&#96; : &#96;有 ${count} 張圖片或音訊片段未匯入。&#96; |
| `chatImportMediaNotKept` | de | A | New English drops 'in the chat'; German must match, since count can total several chats. | (count) => count === 1 ? &#96;1 Bild oder Audioclip im Chat wurde nicht importiert.&#96; : &#96;${count} Bilder oder Audioclips im Chat wurden nicht importiert.... -> (count: number) => count === 1 ? &#96;1 Bild oder Audioclip wurde nicht importiert.&#96; : &#96;${count} Bilder oder Audioclips wurden nicht importiert.... |
| `chatImportMediaNotKept` | es | A | New English drops 'in the chat'; es must match. Plural branches kept. | (count) => count === 1 ? &#96;1 imagen o clip de audio del chat no se importó.&#96; : &#96;${count} imágenes o clips de audio del chat no se importaron.&#96; -> (count: number) => count === 1 ? &#96;1 imagen o clip de audio no se importó.&#96; : &#96;${count} imágenes o clips de audio no se importaron.&#96; |
| `chatImportMediaNotKept` | vi | A | English changed: 'in the chat' removed because the count totals several chats; vi must drop 'trong cuộc trò chuyện'. | (count) => &#96;${count} hình ảnh hoặc đoạn âm thanh trong cuộc trò chuyện không được nhập.&#96; -> (count: number) => &#96;${count} hình ảnh hoặc đoạn âm thanh không được nhập.&#96; |
| `chatImportMemoryNotKept` | ko | K | Matches English; chats imported, memory dropped. |  |
| `chatImportMemoryNotKept` | ja | K | Matches English; consequence (memory not imported) kept. |  |
| `chatImportMemoryNotKept` | cn | K | Matches English; 记忆 term acceptable and not-imported consequence kept. |  |
| `chatImportMemoryNotKept` | zh-Hant | K | Matches English; memory not imported stated clearly. |  |
| `chatImportMemoryNotKept` | de | K | Matches English; Speicher for memory is consistent. |  |
| `chatImportMemoryNotKept` | es | K | Matches English; both plural branches correct. |  |
| `chatImportMemoryNotKept` | vi | K | Matches English; memory dropped is stated clearly. |  |
| `chatImportSkippedLines` | ko | K | Matches English; both the import and the skipped lines are reported. |  |
| `chatImportSkippedLines` | ja | K | Matches English, import result plus skipped lines preserved. |  |
| `chatImportSkippedLines` | cn | K | Matches English; chat imported and lines skipped both stated. |  |
| `chatImportSkippedLines` | zh-Hant | K | Matches English, both sentences present. |  |
| `chatImportSkippedLines` | de | K | Matches English, count forms correct. |  |
| `chatImportSkippedLines` | es | K | Matches English, plural branches correct. |  |
| `chatImportSkippedLines` | vi | K | Matches English two-sentence result. |  |
| `chatReplyRunning` | ko | K | Faithful to English; any success implication comes from the English source. |  |
| `chatReplyRunning` | ja | A | Inconsistent term: ja chat shell uses 返信 (chatShellReplyOf, chatShellStillWriting); 応答 here. Adds まだ to keep English 'still'. | {name} は応答中です — 完了すると応答がここに表示されます -> {name} はまだ返信中です — 完了すると返信がここに表示されます |
| `chatReplyRunning` | cn | K | Faithful to English; {name} placeholder intact. Overclaim is English-side. |  |
| `chatReplyRunning` | zh-Hant | K | Matches English; interpolation {name} intact. |  |
| `chatReplyRunning` | de | K | Matches English as it stands. |  |
| `chatReplyRunning` | es | K | Matches English; faithful translation, placeholder intact. |  |
| `chatReplyRunning` | vi | K | Faithful to English; 'phản hồi' consistent with the locale's reply term. |  |
| `chatShellAttachReasonSize` | ko | K | Matches English; size is the limit in MB, as English says. |  |
| `chatShellAttachReasonSize` | ja | K | Matches English; MB with the limit number per #2003 rule. |  |
| `chatShellAttachReasonSize` | cn | K | Matches English with MB limit; number is the limit. |  |
| `chatShellAttachReasonSize` | zh-Hant | K | Matches English with MB and limit value. |  |
| `chatShellAttachReasonSize` | de | K | Matches English; MB per rules. |  |
| `chatShellAttachReasonSize` | es | K | Matches English, MB with limit number. |  |
| `chatShellAttachReasonSize` | vi | K | MB with limit number, matches English. |  |
| `chatShellAttachSkipped` | ko | K | Matches English; state-style label fits a warning toast. |  |
| `chatShellAttachSkipped` | ja | K | Matches English and reads naturally before the reason list. |  |
| `chatShellAttachSkipped` | cn | K | Matches English; 附加 consistent with chatShellAttachReasonFailed in cn. |  |
| `chatShellAttachSkipped` | zh-Hant | K | Matches English; 附加 consistent with chatShellFlipRefusedAttachment. |  |
| `chatShellAttachSkipped` | de | K | Matches English. |  |
| `chatShellAttachSkipped` | es | K | Matches English; short toast prefix effective. |  |
| `chatShellAttachSkipped` | vi | K | Matches English and list structure. |  |
| `chatShellAttachSupported` | ko | K | Matches English, no unguaranteed claim. |  |
| `chatShellAttachSupported` | ja | K | Matches English. |  |
| `chatShellAttachSupported` | cn | K | Matches English; consistent with 不支持的类型. |  |
| `chatShellAttachSupported` | zh-Hant | K | Matches English; 支援 register fits. |  |
| `chatShellAttachSupported` | de | K | Matches English. |  |
| `chatShellAttachSupported` | es | K | Matches English; 'Tipos compatibles' is standard. |  |
| `chatShellAttachSupported` | vi | K | Matches English. |  |
| `chatShellAttachingFile` | ko | K | Matches English progress text; MiB left to #2003. |  |
| `chatShellAttachingFile` | ja | K | Matches English; MiB left to #2003. |  |
| `chatShellAttachingFile` | cn | K | Matches English; 附加 term consistent in the cn attach strings. |  |
| `chatShellAttachingFile` | zh-Hant | K | Matches English; interpolations and MiB unit intact (MiB owned by #2003). |  |
| `chatShellAttachingFile` | de | K | Matches English; interpolations intact. |  |
| `chatShellAttachingFile` | es | K | Matches English progress text, MiB kept. |  |
| `chatShellAttachingFile` | vi | K | Matches English; MiB left as #2003 owns it. |  |
| `chatShellBulkPersonaArchived` | ko | K | Matches English; no plural needed in Korean. |  |
| `chatShellBulkPersonaArchived` | ja | K | Matches English; counter 件 needs no plural. |  |
| `chatShellBulkPersonaArchived` | cn | K | Matches English; 人设 and 已归档 consistent with the file. |  |
| `chatShellBulkPersonaArchived` | zh-Hant | K | Matches English: archived chats left unchanged. |  |
| `chatShellBulkPersonaArchived` | de | K | Matches English with correct singular/plural. |  |
| `chatShellBulkPersonaArchived` | es | K | Matches English, plural branches correct, 'persona' term consistent elsewhere. |  |
| `chatShellBulkPersonaArchived` | vi | K | Matches English; 'lưu trữ' is the locale's archive term. |  |
| `chatShellBulkPersonaAsk` | ko | K | Matches English; keeps the replace question and the persona. Register is formal polite. |  |
| `chatShellBulkPersonaAsk` | ja | K | Matches English question including replace consequence and persona name. |  |
| `chatShellBulkPersonaAsk` | cn | K | Matches English question and consequence; 人设 and 您/你 avoided, consistent. |  |
| `chatShellBulkPersonaAsk` | zh-Hant | K | Matches English question and replace consequence; 人設 term consistent. |  |
| `chatShellBulkPersonaAsk` | de | K | Matches English, Persona consistent with locale, plural forms correct. |  |
| `chatShellBulkPersonaAsk` | es | K | Matches English; plural agreement correct, 'persona' matches es.ts term, question keeps replace consequence. |  |
| `chatShellBulkPersonaAsk` | vi | K | Keeps count, replace question and persona; Persona term consistent. |  |
| `chatShellBulkPersonaDone` | ko | K | Matches English; count and persona kept. |  |
| `chatShellBulkPersonaDone` | ja | K | Matches English; persona term consistent. |  |
| `chatShellBulkPersonaDone` | cn | K | Matches English; result count and persona kept. |  |
| `chatShellBulkPersonaDone` | zh-Hant | K | Matches English; no plural needed. |  |
| `chatShellBulkPersonaDone` | de | K | Matches English; plural noun correct. |  |
| `chatShellBulkPersonaDone` | es | K | Matches English, plural noun branch correct. |  |
| `chatShellBulkPersonaDone` | vi | K | Matches English result. |  |
| `chatShellChatOpened` | ko | K | Matches the English announcement; an empty chat name only drops the name. |  |
| `chatShellChatOpened` | ja | K | Matches English announcement. |  |
| `chatShellChatOpened` | cn | K | Short announcement matching English. |  |
| `chatShellChatOpened` | zh-Hant | K | Matches English announcement. |  |
| `chatShellChatOpened` | de | K | Matches English; short announcement. |  |
| `chatShellChatOpened` | es | K | Matches English announcement. |  |
| `chatShellChatOpened` | vi | K | Short screen-reader announcement matching English. |  |
| `chatShellChatStats` | ko | K | Matches English structure; Korean 마지막 plus relative time reads acceptably. |  |
| `chatShellChatStats` | ja | K | 最終 plus relative time like '3分前' reads acceptably; matches English structure. |  |
| `chatShellChatStats` | cn | K | Matches English; 最近 plus relative time is understandable in Chinese. |  |
| `chatShellChatStats` | zh-Hant | K | Matches unchanged English; 最近 plus relative time is understandable. Awkward English 'last 3 minutes ago' is an English-source issue. |  |
| `chatShellChatStats` | de | K | 'zuletzt vor 3 Minuten' is grammatical with German relative time; English issue does not carry over. |  |
| `chatShellChatStats` | es | R | English 'last ${time}' with relative-time text reads ungrammatical; es 'último hace 3 minutos' inherits it. English fix needed first. |  |
| `chatShellChatStats` | vi | K | 'gần nhất' with relative time reads naturally in Vietnamese; English awkwardness does not carry over. |  |
| `chatShellEditNotSaved` | ko | A | New English drops the closed/archived cause; the app does not know the cause. | 이 채팅이 닫혔거나 보관되어 변경 사항이 저장되지 않았습니다. -> 변경 사항이 저장되지 않았습니다. |
| `chatShellEditNotSaved` | ja | A | New English states only the outcome; ja must drop the unguaranteed closed/archived cause. | このチャットは閉じられたかアーカイブされたため、変更は保存されませんでした。 -> 変更は保存されませんでした。 |
| `chatShellEditNotSaved` | cn | A | English changed: no longer names closed/archived as cause; cn must say only that the change wasn't saved. | 此聊天已关闭或已归档，因此更改未保存。 -> 更改未保存。 |
| `chatShellEditNotSaved` | zh-Hant | A | English now says only that the change wasn't saved; drop unguaranteed closed/archived cause. | 此聊天已關閉或已封存，因此變更未儲存。 -> 變更未儲存。 |
| `chatShellEditNotSaved` | de | A | New English states only the result; remove unguaranteed closed/archived cause. Sie register not needed. | Dieser Chat wurde geschlossen oder archiviert, daher wurde die Änderung nicht gespeichert. -> Die Änderung wurde nicht gespeichert. |
| `chatShellEditNotSaved` | es | A | New English states no cause; es still claims closed/archived cause the app does not know. | Este chat se cerró o se archivó, así que el cambio no se guardó. -> No se guardó el cambio. |
| `chatShellEditNotSaved` | vi | A | English changed to 'The change wasn't saved.'; current vi still names closed or archived as the cause. | Cuộc trò chuyện này đã bị đóng hoặc lưu trữ, nên thay đổi chưa được lưu. -> Thay đổi chưa được lưu. |
| `chatShellEndControl` | ko | K | Faithful to English, including the count branch and latest-continuation meaning. |  |
| `chatShellEndControl` | ja | K | Matches English meaning and count branches; accessible name conveys the restore action. |  |
| `chatShellEndControl` | cn | K | Matches English meaning for singular and plural; fits aria label. |  |
| `chatShellEndControl` | zh-Hant | K | Matches English; 擱置/後續內容 conveys the set-aside continuation faithfully. |  |
| `chatShellEndControl` | de | K | Matches English; plural handled. |  |
| `chatShellEndControl` | es | K | Matches English; plural branches correct, aria label length acceptable. |  |
| `chatShellEndControl` | vi | K | Matches English, count 1 versus many preserved. |  |
| `chatShellFindCounter` | ko | K | Language-neutral counter. |  |
| `chatShellFindCounter` | ja | K | Numeric counter, identical expression. |  |
| `chatShellFindCounter` | cn | K | Numeric counter identical to English. |  |
| `chatShellFindCounter` | zh-Hant | K | Numeric counter identical to English. |  |
| `chatShellFindCounter` | de | K | Language-neutral counter. |  |
| `chatShellFindCounter` | es | K | Numeric format identical to English. |  |
| `chatShellFindCounter` | vi | K | Language-neutral counter, identical to English. |  |
| `chatShellFindCounterPartial` | ko | K | Language-neutral counter with the + lower-bound marker. |  |
| `chatShellFindCounterPartial` | ja | K | Numeric counter with + preserved. |  |
| `chatShellFindCounterPartial` | cn | K | Numeric counter with + preserved. |  |
| `chatShellFindCounterPartial` | zh-Hant | K | Numeric counter with + lower-bound marker preserved. |  |
| `chatShellFindCounterPartial` | de | K | Language-neutral counter. |  |
| `chatShellFindCounterPartial` | es | K | Numeric format with + identical to English. |  |
| `chatShellFindCounterPartial` | vi | K | Language-neutral counter with '+', identical to English. |  |
| `chatShellFindMatchLabel` | ko | K | Matches English, reordered naturally for Korean. |  |
| `chatShellFindMatchLabel` | ja | K | Matches English; natural ja order. |  |
| `chatShellFindMatchLabel` | cn | K | Natural Chinese for 'Match i of n'; index and total kept. |  |
| `chatShellFindMatchLabel` | zh-Hant | K | Matches English announcement. |  |
| `chatShellFindMatchLabel` | de | K | Matches English; Treffer is natural. |  |
| `chatShellFindMatchLabel` | es | K | Matches English announcement. |  |
| `chatShellFindMatchLabel` | vi | K | Matches English; 'trên' for 'of' is acceptable. |  |
| `chatShellFindMatchLabelPartial` | ko | K | Keeps the 'at least' lower bound via 이상. |  |
| `chatShellFindMatchLabelPartial` | ja | K | Keeps the 'at least' lower-bound distinction (以上). |  |
| `chatShellFindMatchLabelPartial` | cn | K | Keeps the 'at least' lower-bound meaning. |  |
| `chatShellFindMatchLabelPartial` | zh-Hant | K | Keeps 'at least' lower-bound meaning (至少). |  |
| `chatShellFindMatchLabelPartial` | de | K | Matches English 'at least'. |  |
| `chatShellFindMatchLabelPartial` | es | K | Matches English 'at least' lower-bound meaning. |  |
| `chatShellFindMatchLabelPartial` | vi | K | Keeps the 'at least' lower-bound meaning. |  |
| `chatShellFirstMessageOf` | ko | K | Uses the maintainer's term 첫 메시지; matches English. |  |
| `chatShellFirstMessageOf` | ja | K | Matches English; 最初のメッセージ is the established term. |  |
| `chatShellFirstMessageOf` | cn | K | 初始消息 matches cn firstMessage term. |  |
| `chatShellFirstMessageOf` | zh-Hant | K | 開局訊息 is the file's term for first message (used in 45 strings). |  |
| `chatShellFirstMessageOf` | de | K | Matches English as an aria label. |  |
| `chatShellFirstMessageOf` | es | K | Matches English; 'Primer mensaje' consistent first-message term. |  |
| `chatShellFirstMessageOf` | vi | K | 'Tin nhắn đầu tiên' matches chatShellJumpFirst in the same locale. |  |
| `chatShellFolderMenu` | ko | K | Matches English aria-label. |  |
| `chatShellFolderMenu` | ja | K | Matches English aria label; オプション consistent with row menu. |  |
| `chatShellFolderMenu` | cn | K | Matches English; 文件夹 is the cn term. |  |
| `chatShellFolderMenu` | zh-Hant | K | Matches English; 資料夾 consistent. |  |
| `chatShellFolderMenu` | de | K | Matches English; Ordner is the established term. |  |
| `chatShellFolderMenu` | es | K | Matches English aria label. |  |
| `chatShellFolderMenu` | vi | K | Matches English; same 'Tùy chọn cho' pattern as sibling keys. |  |
| `chatShellGroupName` | ko | K | Matches English suffix. |  |
| `chatShellGroupName` | ja | K | Matches English with full-width parentheses. |  |
| `chatShellGroupName` | cn | K | （群组） matches English; full-width parentheses consistent with cn. |  |
| `chatShellGroupName` | zh-Hant | K | Matches English suffix; 群組 is the zh-Hant term. |  |
| `chatShellGroupName` | de | K | Matches English. |  |
| `chatShellGroupName` | es | K | Matches English suffix. |  |
| `chatShellGroupName` | vi | K | '(nhóm)' matches English. |  |
| `chatShellLoreUsed` | ko | K | Matches English; 로어북 is the term used in the file. |  |
| `chatShellLoreUsed` | ja | K | Matches English; ロアブック is the term used throughout ja.ts. |  |
| `chatShellLoreUsed` | cn | K | 世界书条目 consistent with chatShellLoreUsedList. |  |
| `chatShellLoreUsed` | zh-Hant | K | Uses Lorebook as in chatShellLoreUsedList and other zh-Hant UI strings. |  |
| `chatShellLoreUsed` | de | K | Lore-Buch matches the locale's term elsewhere; plural handled. |  |
| `chatShellLoreUsed` | es | K | Plural correct; 'Libro de Lore' matches term used across es.ts. |  |
| `chatShellLoreUsed` | vi | A | Inconsistent term: vi uses 'Lorebook' in 92 places versus 4 for 'sách truyền thuyết'. Sibling chatShellLoreUsedList (not in this shard) sho... | (n) => &#96;${n} mục sách truyền thuyết&#96; -> (n: number) => &#96;${n} mục Lorebook&#96; |
| `chatShellMovedTo` | ko | K | Matches English; position and total preserved. |  |
| `chatShellMovedTo` | ja | K | Matches English announcement. |  |
| `chatShellMovedTo` | cn | K | Matches English; position and total kept. |  |
| `chatShellMovedTo` | zh-Hant | K | Matches English position announcement. |  |
| `chatShellMovedTo` | de | K | Matches English. |  |
| `chatShellMovedTo` | es | K | Matches English announcement; placeholders intact. |  |
| `chatShellMovedTo` | vi | K | Matches English; position and total preserved. |  |
| `chatShellNewCount` | ko | K | Matches English; joins acceptably after the jump-to-latest label. |  |
| `chatShellNewCount` | ja | K | Matches English and joins acceptably into the jump label. |  |
| `chatShellNewCount` | cn | K | Matches English and joins acceptably after the jump-to-latest label. |  |
| `chatShellNewCount` | zh-Hant | K | Matches English; fits joined label 'Jump to latest, 3 new'. |  |
| `chatShellNewCount` | de | K | Matches English; fits 'Jump to latest, 3 neu' composition. |  |
| `chatShellNewCount` | es | K | Matches English; gender plural agreement with 'mensajes' correct in joined label. |  |
| `chatShellNewCount` | vi | K | Short fragment joined into the aria-label; matches English. |  |
| `chatShellReplyOf` | ko | K | Matches English aria-label. |  |
| `chatShellReplyOf` | ja | K | Matches English; 返信 is the shell term. |  |
| `chatShellReplyOf` | cn | K | Matches English; 回复 consistent. |  |
| `chatShellReplyOf` | zh-Hant | K | Matches English; 回覆 is the zh-Hant reply term. |  |
| `chatShellReplyOf` | de | K | Matches English. |  |
| `chatShellReplyOf` | es | K | Matches English; 'Respuesta' consistent. |  |
| `chatShellReplyOf` | vi | K | Matches English; 'Phản hồi' consistent with reply term. |  |
| `chatShellResultsCount` | ko | K | Matches English; no plural needed in Korean. |  |
| `chatShellResultsCount` | ja | K | Matches English. |  |
| `chatShellResultsCount` | cn | K | Matches English; no plural needed. |  |
| `chatShellResultsCount` | zh-Hant | K | Matches English; no plural needed. |  |
| `chatShellResultsCount` | de | K | Matches English with correct plural. |  |
| `chatShellResultsCount` | es | K | Plural branches match English. |  |
| `chatShellResultsCount` | vi | K | Matches English; no plural branch needed. |  |
| `chatShellResultsShown` | ko | K | Matches English; shown and total both kept. |  |
| `chatShellResultsShown` | ja | K | Matches English shown versus total. |  |
| `chatShellResultsShown` | cn | K | Matches English; shown and total preserved. |  |
| `chatShellResultsShown` | zh-Hant | K | Matches English shown/total semantics. |  |
| `chatShellResultsShown` | de | K | Matches English. |  |
| `chatShellResultsShown` | es | K | Matches English. |  |
| `chatShellResultsShown` | vi | K | Matches English shown versus total. |  |
| `chatShellRowMenu` | ko | K | Matches English aria-label. |  |
| `chatShellRowMenu` | ja | K | Matches English aria label. |  |
| `chatShellRowMenu` | cn | K | Matches English aria label. |  |
| `chatShellRowMenu` | zh-Hant | K | Matches English aria label; same pattern as chatShellTogglesMenu. |  |
| `chatShellRowMenu` | de | K | Matches English. |  |
| `chatShellRowMenu` | es | K | Matches English aria label. |  |
| `chatShellRowMenu` | vi | K | Matches English accessible name. |  |
| `chatShellScrubberBubble` | ko | K | Language-neutral position display. |  |
| `chatShellScrubberBubble` | ja | K | Numeric bubble, identical expression. |  |
| `chatShellScrubberBubble` | cn | K | Numeric bubble identical to English. |  |
| `chatShellScrubberBubble` | zh-Hant | K | Numeric bubble identical to English. |  |
| `chatShellScrubberBubble` | de | K | Language-neutral. |  |
| `chatShellScrubberBubble` | es | K | Numeric format identical to English. |  |
| `chatShellScrubberBubble` | vi | K | Language-neutral position counter, identical to English. |  |
| `chatShellScrubberBubbleDated` | ko | K | Language-neutral position and date display. |  |
| `chatShellScrubberBubbleDated` | ja | K | Numeric bubble with date, identical expression. |  |
| `chatShellScrubberBubbleDated` | cn | K | Numeric bubble with date, identical to English. |  |
| `chatShellScrubberBubbleDated` | zh-Hant | K | Numeric bubble with date, identical to English. |  |
| `chatShellScrubberBubbleDated` | de | K | Language-neutral. |  |
| `chatShellScrubberBubbleDated` | es | K | Numeric format identical to English. |  |
| `chatShellScrubberBubbleDated` | vi | K | Language-neutral, identical to English. |  |
| `chatShellSelectChat` | ko | K | Matches English aria-label. |  |
| `chatShellSelectChat` | ja | K | Matches English aria label. |  |
| `chatShellSelectChat` | cn | K | Short aria label matching English. |  |
| `chatShellSelectChat` | zh-Hant | K | Matches English; 選取 is a standard select term. |  |
| `chatShellSelectChat` | de | K | Matches English. |  |
| `chatShellSelectChat` | es | K | Matches English aria label. |  |
| `chatShellSelectChat` | vi | K | Matches English aria-label. |  |
| `chatShellSelectedCount` | ko | K | Matches English, correct for 0, 1 and many. |  |
| `chatShellSelectedCount` | ja | K | Matches English. |  |
| `chatShellSelectedCount` | cn | K | Matches English; no plural issue. |  |
| `chatShellSelectedCount` | zh-Hant | K | Matches English count status. |  |
| `chatShellSelectedCount` | de | K | Matches English; invariant participle works for all counts. |  |
| `chatShellSelectedCount` | es | K | Matches English; plural agreement handled. |  |
| `chatShellSelectedCount` | vi | K | 'Đã chọn n' matches English count status. |  |
| `chatShellSendWaitsForNativeReply` | ko | K | Matches English meaning and remedy. |  |
| `chatShellSendWaitsForNativeReply` | ja | K | Matches English reason and next action; 返信 consistent. |  |
| `chatShellSendWaitsForNativeReply` | cn | K | Matches English; 请 before the remedy is standard register. |  |
| `chatShellSendWaitsForNativeReply` | zh-Hant | K | Matches English; 請 before the remedy is standard register. |  |
| `chatShellSendWaitsForNativeReply` | de | K | Matches English; neighbours show no Sie dialog, du imperative consistent with file's mixed settings text. |  |
| `chatShellSendWaitsForNativeReply` | es | A | Terms/accuracy: 'el chat escribe' misattributes the action; English says a reply is being written in the chat. | Este chat sigue escribiendo una respuesta. Envía cuando termine. -> Todavía se está escribiendo una respuesta en este chat. Envía cuando termine. |
| `chatShellSendWaitsForNativeReply` | vi | K | Matches English reason and remedy; imperative 'Hãy gửi' fits the locale register. |  |
| `chatShellThinking` | ko | K | Matches English; 단어 is correct for 0, 1 and many. |  |
| `chatShellThinking` | ja | K | Matches English chip; 語 counter needs no plural. |  |
| `chatShellThinking` | cn | K | Matches English; 词 acceptable for word count. |  |
| `chatShellThinking` | zh-Hant | K | Matches English; no plural needed. |  |
| `chatShellThinking` | de | K | Matches English; plural Wort/Wörter correct. |  |
| `chatShellThinking` | es | K | Matches English; plural word branch correct. |  |
| `chatShellThinking` | vi | K | Matches English; 'từ' needs no plural. |  |
| `chatShellTogglesCountLive` | ko | K | Matches English live announcement. |  |
| `chatShellTogglesCountLive` | ja | K | Matches English; トグル is the established term in ja.ts. |  |
| `chatShellTogglesCountLive` | cn | K | 开关 consistent with the toggles strings in cn. |  |
| `chatShellTogglesCountLive` | zh-Hant | K | Matches English; 開關 consistent with chatShellToggles* strings. |  |
| `chatShellTogglesCountLive` | de | K | Correct for all counts; redundant ternary is harmless, rewriting would be taste. |  |
| `chatShellTogglesCountLive` | es | K | Matches English, plural branches correct, 'interruptor' consistent with es.ts. |  |
| `chatShellTogglesCountLive` | vi | K | 'công tắc' is the locale's toggle term; matches English. |  |
| `chatShellTogglesDupMismatch` | ko | K | Matches English badge; keeps source. |  |
| `chatShellTogglesDupMismatch` | ja | K | Matches English badge. |  |
| `chatShellTogglesDupMismatch` | cn | K | Matches English and sibling 值相同; 键/类型 terms consistent. |  |
| `chatShellTogglesDupMismatch` | zh-Hant | K | Matches English; 鍵/類型 acceptable for variable key and kind. |  |
| `chatShellTogglesDupMismatch` | de | K | Matches English; Schlüssel/Art consistent. |  |
| `chatShellTogglesDupMismatch` | es | K | Matches English badge text. |  |
| `chatShellTogglesDupMismatch` | vi | K | Matches English and sibling toggle strings. |  |
| `chatShellTogglesEditTitle` | ko | K | Matches English; 편집 is the standard term. |  |
| `chatShellTogglesEditTitle` | ja | K | Matches English title. |  |
| `chatShellTogglesEditTitle` | cn | K | Matches English; 编辑 consistent. |  |
| `chatShellTogglesEditTitle` | zh-Hant | K | Matches English; consistent with chatShellTogglesPickTitle. |  |
| `chatShellTogglesEditTitle` | de | K | Matches English. |  |
| `chatShellTogglesEditTitle` | es | K | Matches English. |  |
| `chatShellTogglesEditTitle` | vi | K | Matches English; 'Chỉnh sửa' is the locale's edit verb. |  |
| `chatShellTogglesHint` | ko | K | Matches English keyboard hint with keys and the ⋯ glyph preserved. |  |
| `chatShellTogglesHint` | ja | K | Matches English keyboard hint; key names and ⋯ preserved. |  |
| `chatShellTogglesHint` | cn | K | Matches English; key names and ⋯ preserved. |  |
| `chatShellTogglesHint` | zh-Hant | K | Matches English keyboard hint; key names and ⋯ preserved. |  |
| `chatShellTogglesHint` | de | K | Matches English; Umschalt+F10 is the German key name. |  |
| `chatShellTogglesHint` | es | K | Matches English; Spanish key names (Mayús) and ⋯ preserved. |  |
| `chatShellTogglesHint` | vi | K | Keeps the key names and the ⋯ button reference; matches English. |  |
| `chatShellTogglesMenu` | ko | K | Matches English aria-label. |  |
| `chatShellTogglesMenu` | ja | K | Matches English aria label. |  |
| `chatShellTogglesMenu` | cn | K | Matches English and chatShellRowMenu wording. |  |
| `chatShellTogglesMenu` | zh-Hant | K | Matches English aria label. |  |
| `chatShellTogglesMenu` | de | K | Matches English. |  |
| `chatShellTogglesMenu` | es | K | Matches English aria label. |  |
| `chatShellTogglesMenu` | vi | K | Matches English aria-label. |  |
| `chatShellTogglesMovedTo` | ko | K | Matches English, interpolations intact, polite plain register consistent with neighbours. |  |
| `chatShellTogglesMovedTo` | ja | K | Matches English; position and total preserved, natural announcement. |  |
| `chatShellTogglesMovedTo` | cn | K | Matches English, interpolations intact, concise screen-reader announcement. |  |
| `chatShellTogglesMovedTo` | zh-Hant | K | Matches English, interpolations intact, wording natural for a screen-reader announcement. |  |
| `chatShellTogglesMovedTo` | de | K | Matches English, correct preposition and order, no unguaranteed claim. |  |
| `chatShellTogglesMovedTo` | es | K | Matches English; position and total preserved, natural es. |  |
| `chatShellTogglesMovedTo` | vi | K | Matches English and the live announcement; 'vị trí X trên Y' is natural. |  |
| `chatShellTogglesOption` | ko | K | Matches English; short label is effective. |  |
| `chatShellTogglesOption` | ja | K | Matches English; conventional term. |  |
| `chatShellTogglesOption` | cn | K | Matches English; 选项 is the established term. |  |
| `chatShellTogglesOption` | zh-Hant | K | Matches English; short label with full-width colon consistent with locale. |  |
| `chatShellTogglesOption` | de | K | Short label matches English; 'Option' is a normal German term. |  |
| `chatShellTogglesOption` | es | K | Matches English, short search-hit note. |  |
| `chatShellTogglesOption` | vi | K | Matches English; 'Tùy chọn' consistent with neighbouring toggle strings. |  |
| `chatShellTogglesPickTitle` | ko | K | Matches English; effective aria/title label. |  |
| `chatShellTogglesPickTitle` | ja | K | Short accessible name matching English. |  |
| `chatShellTogglesPickTitle` | cn | K | Matches English, effective accessible name. |  |
| `chatShellTogglesPickTitle` | zh-Hant | K | Matches English; concise accessible name. |  |
| `chatShellTogglesPickTitle` | de | K | Concise aria label matching English. |  |
| `chatShellTogglesPickTitle` | es | K | Matches English; works as aria-label and sheet title. |  |
| `chatShellTogglesPickTitle` | vi | K | Short accessible name, matches English. |  |
| `chatShellTogglesPicked` | ko | K | Language-neutral pattern identical to English. |  |
| `chatShellTogglesPicked` | ja | K | Identical pattern to English, no wording to translate. |  |
| `chatShellTogglesPicked` | cn | K | Matches English; full-width colon is local convention. |  |
| `chatShellTogglesPicked` | zh-Hant | K | Label and value pair matches English; full-width colon consistent with zh-Hant. |  |
| `chatShellTogglesPicked` | de | K | Identical structure to English; nothing to translate. |  |
| `chatShellTogglesPicked` | es | K | Label: value format identical to English. |  |
| `chatShellTogglesPicked` | vi | K | Label and value pattern identical to English; nothing to translate. |  |
| `chatShellTogglesResetDone` | ko | A | New English says 'reset', not 'back to its default'; text toggles reset to empty. | (label) => &#96;${label} 기본값으로 되돌림&#96; -> (label: string) => &#96;${label} 초기화됨&#96; |
| `chatShellTogglesResetDone` | ja | A | New English is '{label} reset'; ja must drop the untrue 'back to default' claim for text toggles. | (label) => &#96;${label}をデフォルトに戻しました&#96; -> (label: string) => &#96;${label}をリセットしました&#96; |
| `chatShellTogglesResetDone` | cn | A | English changed to '${label} reset'; cn must drop the default-value claim. | (label) => &#96;${label} 已恢复默认值&#96; -> (label: string) => &#96;${label} 已重置&#96; |
| `chatShellTogglesResetDone` | zh-Hant | A | English now says '{label} reset'; 預設值 overclaims for text toggles that reset to empty. | (label) => &#96;${label} 已恢復預設值&#96; -> (label: string) => &#96;${label} 已重設&#96; |
| `chatShellTogglesResetDone` | de | A | New English says only 'reset'; drop 'auf Standard' which overclaims for text toggles. | (label) => &#96;${label} auf Standard zurückgesetzt&#96; -> (label: string) => &#96;${label} zurückgesetzt&#96; |
| `chatShellTogglesResetDone` | es | A | New English is '${label} reset'; 'valor predeterminado' overclaims for text toggles. Verb form avoids gender agreement with label. | (label) => &#96;${label} restablecido al valor predeterminado&#96; -> (label: string) => &#96;Se restableció ${label}&#96; |
| `chatShellTogglesResetDone` | vi | A | English changed to '${label} reset'; 'về mặc định' overclaims for text toggles, which reset to empty. | (label) => &#96;${label} đã về mặc định&#96; -> (label: string) => &#96;${label} đã được đặt lại&#96; |
| `chatShellTogglesResults` | ko | K | Matches English counts and order; interpolations intact. |  |
| `chatShellTogglesResults` | ja | K | Matches English; counts preserved. |  |
| `chatShellTogglesResults` | cn | K | Matches English; counts and separator preserved. |  |
| `chatShellTogglesResults` | zh-Hant | K | Matches English counts and separator; natural. |  |
| `chatShellTogglesResults` | de | K | Matches English, correct count semantics. |  |
| `chatShellTogglesResults` | es | K | Matches English; counts preserved. |  |
| `chatShellTogglesResults` | vi | K | Matches English counts; wording clear. |  |
| `chatShellTogglesRevertDone` | ko | K | Matches English; true after revert(). |  |
| `chatShellTogglesRevertDone` | ja | K | Matches English meaning; terms consistent. |  |
| `chatShellTogglesRevertDone` | cn | K | Matches English meaning; no unguaranteed claim. |  |
| `chatShellTogglesRevertDone` | zh-Hant | K | Matches English, states the value now in effect, no unguaranteed claim. |  |
| `chatShellTogglesRevertDone` | de | K | Matches English; 'Wert für alle Chats' is accurate. |  |
| `chatShellTogglesRevertDone` | es | K | Matches English; claim (shared value in effect) is guaranteed. |  |
| `chatShellTogglesRevertDone` | vi | K | Matches English; 'mọi cuộc trò chuyện' matches chatShellTogglesRevertShared. |  |
| `chatShellTogglesSameValue` | ko | K | Matches English meaning; short badge, interpolation intact. |  |
| `chatShellTogglesSameValue` | ja | K | Matches English badge text. |  |
| `chatShellTogglesSameValue` | cn | K | Matches English, short badge text. |  |
| `chatShellTogglesSameValue` | zh-Hant | K | Matches English; 'value same' badge wording is clear. |  |
| `chatShellTogglesSameValue` | de | K | Matches English badge, no unguaranteed claim. |  |
| `chatShellTogglesSameValue` | es | K | Matches English, short badge. |  |
| `chatShellTogglesSameValue` | vi | K | Matches English and sibling DupMismatch phrasing. |  |
| `chatShellTogglesStarred` | ko | K | Matches English; 즐겨찾기 consistent with neighbouring keys. |  |
| `chatShellTogglesStarred` | ja | K | Matches English; favorites term お気に入り is standard. |  |
| `chatShellTogglesStarred` | cn | K | Matches English; 收藏 consistent with favorites term. |  |
| `chatShellTogglesStarred` | zh-Hant | K | Matches English; 收藏 consistent for favorites. |  |
| `chatShellTogglesStarred` | de | K | Matches English; 'Favoriten' consistent. |  |
| `chatShellTogglesStarred` | es | K | Matches English; 'favoritos' consistent. |  |
| `chatShellTogglesStarred` | vi | K | Matches English; 'yêu thích' fine. |  |
| `chatShellTogglesSummary` | ko | K | Matches English; Korean needs no plural branch, counts correct. |  |
| `chatShellTogglesSummary` | ja | K | Matches English; Japanese has no plural so count form is fine. |  |
| `chatShellTogglesSummary` | cn | K | Matches English; Chinese needs no plural branch; 开关/已开启 consistent. |  |
| `chatShellTogglesSummary` | zh-Hant | K | Matches English; no plural needed in Chinese; 開關 and 已開啟 are standard. |  |
| `chatShellTogglesSummary` | de | K | Matches English; identical singular/plural branches ('Schalter') are correct, if redundant. |  |
| `chatShellTogglesSummary` | es | K | Matches English; singular/plural correct for 0, 1, 2. |  |
| `chatShellTogglesSummary` | vi | K | 'công tắc' is the term used across toggles strings; Vietnamese needs no plural branch. |  |
| `chatShellTogglesTextSaved` | ko | K | Matches English, no unguaranteed claim. |  |
| `chatShellTogglesTextSaved` | ja | K | Matches English. |  |
| `chatShellTogglesTextSaved` | cn | K | Matches English, announcement only. |  |
| `chatShellTogglesTextSaved` | zh-Hant | K | Matches English, short announcement. |  |
| `chatShellTogglesTextSaved` | de | K | Matches English, short announcement. |  |
| `chatShellTogglesTextSaved` | es | K | Matches English; gender agreement acceptable for a label. |  |
| `chatShellTogglesTextSaved` | vi | K | Matches sibling 'Đã lưu ...' strings. |  |
| `chatShellTogglesUnstarred` | ko | K | Matches English and sibling Starred wording. |  |
| `chatShellTogglesUnstarred` | ja | K | Matches English. |  |
| `chatShellTogglesUnstarred` | cn | K | Matches English; consistent with Starred sibling. |  |
| `chatShellTogglesUnstarred` | zh-Hant | K | Matches English; sibling of Starred, consistent terms. |  |
| `chatShellTogglesUnstarred` | de | K | Matches English; sibling of Starred, consistent. |  |
| `chatShellTogglesUnstarred` | es | K | Matches English. |  |
| `chatShellTogglesUnstarred` | vi | K | Matches English; 'xóa khỏi yêu thích' acceptable for favorites removal. |  |
| `chatShellWritingCode` | ko | K | Matches English; 줄 count with no plural needed. |  |
| `chatShellWritingCode` | ja | K | Matches English; counter 行 needs no plural. |  |
| `chatShellWritingCode` | cn | K | Matches English; unit 行 needs no plural. |  |
| `chatShellWritingCode` | zh-Hant | K | Matches English; live line count, no plural needed; 程式碼 is the Taiwan term. |  |
| `chatShellWritingCode` | de | K | Plural branch correct for 0, 1, 2 and large counts; matches English. |  |
| `chatShellWritingCode` | es | K | Matches English; plural branch correct. |  |
| `chatShellWritingCode` | vi | K | Matches English; 'dòng' has no plural form; 'mã' for code is fine. |  |
| `chatShellWritingCount` | ko | K | Matches English; 자 is the natural count unit. |  |
| `chatShellWritingCount` | ja | K | Matches English; 文字 counter correct for 0, 1, many. |  |
| `chatShellWritingCount` | cn | K | Matches English; 字符 correct for raw character count. |  |
| `chatShellWritingCount` | zh-Hant | K | Matches English; 字元 correct for raw character count. |  |
| `chatShellWritingCount` | de | K | 'Zeichen' is invariant, so no plural branch is needed; matches English. |  |
| `chatShellWritingCount` | es | K | Matches English; plural branch correct. |  |
| `chatShellWritingCount` | vi | K | Matches English; no plural needed in Vietnamese. |  |
| `chatStopReplyFor` | ko | K | Concise accessible name matching English; character-level scope ambiguity is an English-side nuance, not a Korean defect. |  |
| `chatStopReplyFor` | ja | K | Matches English; short accessible name. Character-level surfaces stop several replies, an English-side imprecision. |  |
| `chatStopReplyFor` | cn | K | Matches English; name may be chat or character but English has the same scope. |  |
| `chatStopReplyFor` | zh-Hant | K | Matches English as it stands; accessible name is clear for chat and character surfaces. |  |
| `chatStopReplyFor` | de | K | Effective accessible name matching English; name semantics vary by surface but wording holds. |  |
| `chatStopReplyFor` | es | K | Matches English; effective accessible name. |  |
| `chatStopReplyFor` | vi | K | Matches English and fits as an accessible name; character-level scope is an English-source nuance. |  |
| `chroMemoryDesc` | ko | K | Matches English; 해요체 consistent with surrounding ChroMemory strings. |  |
| `chroMemoryDesc` | ja | K | Matches English; no added claim. |  |
| `chroMemoryDesc` | cn | K | Matches English; 你 and 提示词 consistent with the neighbouring settings. |  |
| `chroMemoryDesc` | zh-Hant | K | Faithful to English, no added claims. |  |
| `chroMemoryDesc` | de | K | Matches English, terms consistent with neighbouring ChroMemory keys. |  |
| `chroMemoryDesc` | es | K | Matches English, consistent tú register and terms. |  |
| `chroMemoryDesc` | vi | K | Accurate to English; terms consistent. |  |
| `chroMemoryHybridDesc` | ko | K | Matches English including 1.5 s wait, {cap} and on-device storage; no loss. |  |
| `chroMemoryHybridDesc` | ja | K | Matches English; 1.5 s limit, {cap} and fallback preserved; 埋め込み term consistent with file. |  |
| `chroMemoryHybridDesc` | cn | K | Matches English; {cap} preserved, 1.5 seconds and fallback kept. |  |
| `chroMemoryHybridDesc` | zh-Hant | K | Keeps 1.5 s wait, keyword fallback, {cap} and rebuild cost; matches English. |  |
| `chroMemoryHybridDesc` | de | R | Uses du, but the whole ChroMemory block is du throughout; a block-level register decision, not a per-string fix. |  |
| `chroMemoryHybridDesc` | es | K | Matches English; {cap} and 1.5 s limit preserved. |  |
| `chroMemoryHybridDesc` | vi | K | Matches English including 1.5 s wait, {cap} and rebuild consequence; 'mô hình' used correctly. |  |
| `chroMemoryHybridEnglishOnly` | ko | K | Matches English and softens to 'may match poorly' without losing meaning. |  |
| `chroMemoryHybridEnglishOnly` | ja | K | Matches English meaning, including prediction wording. |  |
| `chroMemoryHybridEnglishOnly` | cn | K | Faithful to English including Korean example; English wording is the open question, not cn. |  |
| `chroMemoryHybridEnglishOnly` | zh-Hant | K | Matches English, including the Korean example; wording hedged ('較差') as English. |  |
| `chroMemoryHybridEnglishOnly` | de | K | Matches English meaning and claim strength. |  |
| `chroMemoryHybridEnglishOnly` | es | K | Matches English; prediction wording preserved. |  |
| `chroMemoryHybridEnglishOnly` | vi | K | Matches English meaning; unmeasured 'poorly' is an English-side prediction, not a vi defect. |  |
| `chroMemoryItemsDropped` | ko | K | Matches English; Korean has no singular/plural distinction. |  |
| `chroMemoryItemsDropped` | ja | K | Matches English; no plural in Japanese. |  |
| `chroMemoryItemsDropped` | cn | K | Matches English; no plural needed in Chinese. |  |
| `chroMemoryItemsDropped` | zh-Hant | K | Matches English; no plural in Chinese, count preserved. |  |
| `chroMemoryItemsDropped` | de | K | Singular and plural branches correct; matches English. |  |
| `chroMemoryItemsDropped` | es | K | Matches English, correct singular/plural. |  |
| `chroMemoryItemsDropped` | vi | K | Matches English; Vietnamese has no singular/plural split. |  |
| `chroMemoryLoreRecallCapDesc` | ko | K | Matches English; {tokens} preserved. |  |
| `chroMemoryLoreRecallCapDesc` | ja | K | Matches English; {tokens} preserved. |  |
| `chroMemoryLoreRecallCapDesc` | cn | K | Matches English; {tokens} intact; 世界书 term used elsewhere in cn. |  |
| `chroMemoryLoreRecallCapDesc` | zh-Hant | K | Matches English; {tokens} preserved. |  |
| `chroMemoryLoreRecallCapDesc` | de | K | Matches English; 'Lore-Buch-Einträge' matches the 92 uses in the file and the field label; no pronoun. |  |
| `chroMemoryLoreRecallCapDesc` | es | K | Matches English; 'Libro de Lore' consistent with rest of es.ts. |  |
| `chroMemoryLoreRecallCapDesc` | vi | K | Matches English, {tokens} preserved; 'lorebook' consistent. |  |
| `chroMemoryMadeRoom` | ko | K | Matches English; messages dropped from prompt, tokens shown. |  |
| `chroMemoryMadeRoom` | ja | K | Matches English; left-out messages and token count preserved. |  |
| `chroMemoryMadeRoom` | cn | K | Matches English; 省略 correctly says left out of prompt, not deleted. |  |
| `chroMemoryMadeRoom` | zh-Hant | K | Matches English; both counts preserved, 則訊息 is the right classifier here. |  |
| `chroMemoryMadeRoom` | de | K | Plural branches correct; matches English. |  |
| `chroMemoryMadeRoom` | es | K | Matches English; plurals correct; messages left out of prompt only. |  |
| `chroMemoryMadeRoom` | vi | K | Matches English; message count and token count preserved. |  |
| `chroMemoryRebuildDesc` | ko | K | Matches English; discard now, rebuild next send. |  |
| `chroMemoryRebuildDesc` | ja | K | Matches English. |  |
| `chroMemoryRebuildDesc` | cn | K | Matches English, consequence and timing preserved. |  |
| `chroMemoryRebuildDesc` | zh-Hant | K | Matches English; states immediate discard and rebuild on next send. |  |
| `chroMemoryRebuildDesc` | de | K | Matches English and the rebuilt notice; no pronoun. |  |
| `chroMemoryRebuildDesc` | es | K | Matches English. |  |
| `chroMemoryRebuildDesc` | vi | K | Matches English; states discard now, rebuild next send. |  |
| `chroMemorySearched` | ko | K | Matches English counts and units. |  |
| `chroMemorySearched` | ja | K | Matches English; counts preserved. |  |
| `chroMemorySearched` | cn | K | Matches English; 条/个 classifiers fine. |  |
| `chroMemorySearched` | zh-Hant | K | Matches English; counts exact, terms consistent. |  |
| `chroMemorySearched` | de | K | Plural forms correct for 0, 1, 2; matches English. |  |
| `chroMemorySearched` | es | K | Matches English, plurals correct. |  |
| `chroMemorySearched` | vi | K | Matches English; counts preserved. |  |
| `chroMemoryVectorsEvicted` | ko | K | Matches English, both count branches and cap preserved; chats untouched is implied. |  |
| `chroMemoryVectorsEvicted` | ja | K | Matches English; both count branches, cap and rebuild note preserved. |  |
| `chroMemoryVectorsEvicted` | cn | K | Matches English, both count branches and the rebuild note preserved. |  |
| `chroMemoryVectorsEvicted` | zh-Hant | K | Matches English, keeps removal, limit and rebuild-on-demand; singular/plural branches preserved. |  |
| `chroMemoryVectorsEvicted` | de | K | Both count forms correct; matches English including 'rebuilt when needed'. |  |
| `chroMemoryVectorsEvicted` | es | K | Matches English; singular/plural and cap preserved. |  |
| `chroMemoryVectorsEvicted` | vi | K | Matches English incl. singular/plural branches and rebuild-on-demand note. |  |
| `cleanUnusedFilesDone` | ko | K | Matches English; (s) hack avoided in Korean and kept-reason preserved. |  |
| `cleanUnusedFilesDone` | ja | K | Matches English; deleted and kept counts and combined reason preserved. |  |
| `cleanUnusedFilesDone` | cn | K | Matches English including kept-file reason; no plural hack needed in Chinese. |  |
| `cleanUnusedFilesDone` | zh-Hant | K | Matches English, keeps deleted and kept counts and the combined kept reason. |  |
| `cleanUnusedFilesDone` | de | A | MC-5631 plural hack 'Datei(en)'; call site has both counts, so add singular and plural branches. Meaning and kept-reason preserved. | (deleted, kept) => &#96;${deleted} nicht verwendete Datei(en) gelöscht.${kept > 0 ? &#96; ${kept} Datei(en) wurden behalten, weil sie wieder verwendet wurden oder nicht ... -> (deleted: number, kept: number) => &#96;${deleted === 1 ? '1 nicht verwendete Datei gelöscht' : &#96;${deleted} nicht verwendete Dateien gelöscht&#96;}.${kept > 0 ? &#96... |
| `cleanUnusedFilesDone` | es | A | MC-5631: call site has the counts, so replace the 'archivo(s)' plural hack with proper plural branches. | (deleted, kept) => &#96;Se eliminaron ${deleted} archivo(s) no utilizado(s).${kept > 0 ? &#96; Se conservaron ${kept} archivo(s) porque volvieron a usarse o no se pudier... -> (deleted: number, kept: number) => &#96;${deleted === 1 ? 'Se eliminó 1 archivo no utilizado' : &#96;Se eliminaron ${deleted} archivos no utilizados&#96;}.${kept > 0 ? &... |
| `cleanUnusedFilesDone` | vi | K | Matches English; deleted/kept counts and combined reason preserved. |  |
| `cleanUnusedFilesNoteNode` | ko | K | Matches English incl. three clean-ups, 500 limit and Yes-confirms-no-other-tab consequence. |  |
| `cleanUnusedFilesNoteNode` | ja | K | Matches English; three-clean-up rule, 500 limit and Yes consequence preserved. |  |
| `cleanUnusedFilesNoteNode` | cn | K | Matches English fully: thresholds, 500 limit, Yes assertion preserved; 请 before imperative is standard. |  |
| `cleanUnusedFilesNoteNode` | zh-Hant | K | Faithful to English, keeps all consequences, limits and the Yes assertion; 請 before imperative is standard. |  |
| `cleanUnusedFilesNoteNode` | de | K | Sie register consistent, all numbers, consequences and the Yes confirmation preserved; 'JA' matches the de alert button label. |  |
| `cleanUnusedFilesNoteNode` | es | A | MC-5631: count is known (later>0), replace 'archivo(s)' hack with plural branches; rest unchanged. | (later) => &#96;Todavía no se puede eliminar ningún archivo no utilizado. Se encontraron ${later} archivo(s) no utilizado(s). En este servidor un archivo se elimina solo...... -> (later: number) => &#96;Todavía no se puede eliminar ningún archivo no utilizado. ${later === 1 ? 'Se encontró 1 archivo no utilizado.' : &#96;Se encontraron ${later} ar...... |
| `cleanUnusedFilesNoteNode` | vi | K | Faithful to English incl. 3 clean-ups, 500 limit and Yes-confirms-no-other-tab-open consequence. |  |
| `cleanUnusedFilesStopped` | ko | A | New English drops the single stated cause; keeps stopped-early outcome and exact deleted count. | (deleted) => &#96;앱이 데이터를 사용하기 시작하여(저장, 채팅, 복원 또는 다른 탭) 정리가 중단되었습니다. 중단되기 전에 파일 ${de... -> (deleted: number) => &#96;정리가 도중에 중단되었습니다. 중단되기 전에 파일 ${de... |
| `cleanUnusedFilesStopped` | ja | A | New English says stopped early without naming one cause; keep exact deleted count and retry remedy. | (deleted) => &#96;アプリがデータを使い始めたため(保存、チャット、復元、または別のタブ)、クリーンアップを中止しました。中止するまでに ${deleted}件のフ... -> (deleted: number) => &#96;クリーンアップは途中で中止されました。中止するまでに ${deleted}件のフ... |
| `cleanUnusedFilesStopped` | cn | A | English changed: single cause removed; says clean-up stopped early, deleted count kept, try again later. cn has no plural form. | (deleted) => &#96;清理已停止，因为应用开始使用其数据（保存、聊天、还原或另一个标签页）。停止前已删除 ${deleted} 个文件。请稍后再试。&#96; -> (deleted: number) => &#96;清理提前停止。停止前已删除 ${deleted} 个文件。请稍后再试。&#96; |
| `cleanUnusedFilesStopped` | zh-Hant | A | English now says only 'stopped early' without one cause; keep deleted count, retry advice. | (deleted) => &#96;清理已停止，因為應用程式開始使用其資料（儲存、聊天、還原或另一個分頁）。停止前已刪除 ${deleted} 個檔案。請稍後再試。&#96; -> (deleted: number) => &#96;清理已提前停止。停止前已刪除 ${deleted} 個檔案。請稍後再試。&#96; |
| `cleanUnusedFilesStopped` | de | A | New English drops the single cause and adds singular/plural file wording; German must match, in Sie. | (deleted) => &#96;Die Bereinigung wurde angehalten, weil die App begonnen hat, ihre Daten zu verwenden (Speichern, ein Chat, eine Wiederherstellung oder ein anderer Tab)...... -> (deleted: number) => &#96;Die Bereinigung wurde vorzeitig angehalten. ${deleted === 1 ? '1 Datei wurde' : &#96;${deleted} Dateien wurden&#96;} vor dem Anhalten gelösch... |
| `cleanUnusedFilesStopped` | es | A | New English gives no single cause and fixes the 'file(s)' plural; es must match with proper singular/plural. | (deleted) => &#96;La limpieza se detuvo porque la aplicación empezó a usar sus datos (guardado, un chat, una restauración u otra pestaña). Se eliminaron ${deleted} archi...... -> (deleted: number) => &#96;La limpieza se detuvo antes de tiempo. ${deleted === 1 ? &#96;Se eliminó ${deleted} archivo&#96; : &#96;Se eliminaron ${deleted} archivos&#96;}...... |
| `cleanUnusedFilesStopped` | vi | A | English changed: single-cause explanation dropped ('stopped early'); count of deleted files kept, vi has no plural form. | (deleted) => &#96;Quá trình dọn dẹp đã dừng vì ứng dụng bắt đầu sử dụng dữ liệu của nó (lưu, một cuộc trò chuyện, khôi phục hoặc một thẻ khác). Đã xóa ${deleted} tệp t... -> (deleted: number) => &#96;Quá trình dọn dẹp đã dừng sớm. Đã xóa ${deleted} tệp t... |
| `connectionsKeyLocal` | ko | K | Matches English meaning and 해요 register; edge case of undecryptable keys is an English-source issue, not a ko mismatch. |  |
| `connectionsKeyLocal` | ja | K | Matches English as it stands. English 'keep them' is unconditional though Keystore-undecryptable keys export empty (MC-3074); flag to integ... |  |
| `connectionsKeyLocal` | cn | K | Matches English; English 'backups keep them' is unconditional despite Keystore-undecryptable keys exporting empty (MC-3074), flag for integ... |  |
| `connectionsKeyLocal` | zh-Hant | K | Matches English; 金鑰 term and register consistent. English overclaim (Keystore-undecryptable keys export empty, MC-3074) is an EN source iss... |  |
| `connectionsKeyLocal` | de | R | English says full backups always keep keys, but Keystore-undecryptable keys export empty (MC-3074); de mirrors it. Fix English first. |  |
| `connectionsKeyLocal` | es | K | Matches English meaning exactly; the unconditional-backup caveat is an English-source concern, not a locale mismatch. |  |
| `connectionsKeyLocal` | vi | R | English 'Full backups and restore points keep them' is unconditional, but Keystore-undecryptable keys export empty (MC-3074). vi mirrors En... |  |
| `connectionsUsedByModels` | ko | K | Matches English; count exact, no plural needed. |  |
| `connectionsUsedByModels` | ja | K | Matches English; exact count. |  |
| `connectionsUsedByModels` | cn | K | Matches English; count exact, 自定义模型 correct term. |  |
| `connectionsUsedByModels` | zh-Hant | K | Matches English; count preserved; 自訂模型 consistent. |  |
| `connectionsUsedByModels` | de | K | Singular and plural correct; 'benutzerdefiniert' matches custom model term. |  |
| `connectionsUsedByModels` | es | K | Matches English; 'Usada por' agrees with feminine conexión; plural branch correct. |  |
| `connectionsUsedByModels` | vi | K | 'mô hình tùy chỉnh' is correct term for AI model; matches English. |  |
| `connectionsUsedByPresets` | ko | K | Matches English; joins cleanly with ' · ' siblings. |  |
| `connectionsUsedByPresets` | ja | K | Matches English; exact count. |  |
| `connectionsUsedByPresets` | cn | K | Matches English; 预设 is the established term. |  |
| `connectionsUsedByPresets` | zh-Hant | K | Matches English; works when joined with the preceding 目前設定正在使用. |  |
| `connectionsUsedByPresets` | de | K | Singular and plural correct; 'Voreinstellung' is the file's preset term. |  |
| `connectionsUsedByPresets` | es | A | Inconsistent term: es.ts uses 'preset' dominantly, including the 'Modelos y presets' page label; 'ajuste preestablecido' is rare. Plural br... | (n) => n === 1 ? "Usada por 1 ajuste preestablecido" : &#96;Usada por ${n} ajustes preestablecidos&#96; -> (n: number) => n === 1 ? "Usada por 1 preset" : &#96;Usada por ${n} presets&#96; |
| `connectionsUsedByPresets` | vi | K | 'cài đặt sẵn' is the preset term used throughout vi.ts. |  |
| `duplicateChaIdSavePausedMessage` | ko | K | Matches English incl. keep rule, paused saving, permanent-delete remedy and 'two characters' fallback. |  |
| `duplicateChaIdSavePausedMessage` | ja | K | Matches English; keep rule, paused saving and remedy preserved; セーブ term consistent in file. |  |
| `duplicateChaIdSavePausedMessage` | cn | K | Matches English; keep rule, pause and permanent-delete remedy all preserved. |  |
| `duplicateChaIdSavePausedMessage` | zh-Hant | K | Faithful to English, keeps retention rule, pause and remedy; fallback phrase preserved. |  |
| `duplicateChaIdSavePausedMessage` | de | K | Sie register consistent; all consequences, fallback and remedy preserved. |  |
| `duplicateChaIdSavePausedMessage` | es | K | Matches English fully, keeps pause, keep-rule and remedy; consistent tú and 'personajes'. |  |
| `duplicateChaIdSavePausedMessage` | vi | K | Complete and faithful: retention rule, paused saving, permanent-delete remedy and fallback preserved. |  |
| `emotionDecisionConnection` | ko | K | Matches English; name interpolation intact. |  |
| `emotionDecisionConnection` | ja | K | Matches English; name interpolation intact. |  |
| `emotionDecisionConnection` | cn | K | Matches English; connection name quoted, 连接/密钥 consistent. |  |
| `emotionDecisionConnection` | zh-Hant | K | Matches English; 連線 consistent with neighbouring emotionDecisionNoKey. |  |
| `emotionDecisionConnection` | de | R | Uses du (deiner), but the whole emotionDecision block and its neighbours are du; block-level register decision, not converted per rules. |  |
| `emotionDecisionConnection` | es | K | Matches English; name interpolation intact. |  |
| `emotionDecisionConnection` | vi | K | Matches English; interpolation and quotes kept. |  |
| `emotionDecisionPrivacy` | ko | K | Keeps data sent, paid request per reply and usage-statistics consequence. |  |
| `emotionDecisionPrivacy` | ja | K | Matches English; data sent, paid request and statistics note preserved. |  |
| `emotionDecisionPrivacy` | cn | K | Matches English; paid request, key use and statistics note preserved. |  |
| `emotionDecisionPrivacy` | zh-Hant | K | Keeps what is sent, paid per request and absence from statistics. |  |
| `emotionDecisionPrivacy` | de | R | Uses du (deinem), but the whole emotionDecision block is du; block-level register decision. Meaning matches English. |  |
| `emotionDecisionPrivacy` | es | K | Matches English; cost and data sent preserved. |  |
| `emotionDecisionPrivacy` | vi | K | Keeps data sent, paid request and not-in-statistics distinctions. |  |
| `emotionDecisionRestore` | ko | K | Matches English; 서브모델 consistent with the submodel term. |  |
| `emotionDecisionRestore` | ja | K | Matches English; .bin and submodel behavior preserved. |  |
| `emotionDecisionRestore` | cn | K | Matches English; .bin and submodel behavior preserved. |  |
| `emotionDecisionRestore` | zh-Hant | K | Matches English, keeps .bin mapping and restore behavior. |  |
| `emotionDecisionRestore` | de | K | Matches English; no pronoun; .bin and submodel terms consistent. |  |
| `emotionDecisionRestore` | es | K | Matches English. |  |
| `emotionDecisionRestore` | vi | K | Matches English; 'mô hình phụ' is the submodel term used in vi.ts. |  |
| `emptyTrashMatching` | ko | K | Matches English button label; confirm follows with full wording. |  |
| `emptyTrashMatching` | ja | K | Matches English; short button label with count. |  |
| `emptyTrashMatching` | cn | K | Matches English; short destructive-button label, confirm follows separately. |  |
| `emptyTrashMatching` | zh-Hant | K | Matches English; count preserved and opens a confirm, so concise label is effective. |  |
| `emptyTrashMatching` | de | K | Short button label, 'Treffer' fits the search context; confirm spells out what is deleted. |  |
| `emptyTrashMatching` | es | K | Matches English; short button label with count, confirm follows. |  |
| `emptyTrashMatching` | vi | K | Short button label matching English; confirm follows. |  |
| `epRequirementsNotMet` | ko | K | Matches English; names the automatic adjustment. Register consistent with 합니다체 in this area. |  |
| `epRequirementsNotMet` | ja | K | Matches English; auto-adjust statement preserved. |  |
| `epRequirementsNotMet` | cn | K | Matches English; Easy Panel kept as in the easyPanel label and neighbours. |  |
| `epRequirementsNotMet` | zh-Hant | A | Sentence lacks terminal punctuation, unlike the other locales and the English; wording otherwise kept. | 目前設定不符合 Easy Panel 的需求。按下方按鈕即可自動調整相關選項，套用 Easy Panel 的建議設定 -> 目前設定不符合 Easy Panel 的需求。按下方按鈕即可自動調整相關選項，套用 Easy Panel 的建議設定。 |
| `epRequirementsNotMet` | de | K | Matches English, Sie register consistent, 'Easy Panel' consistent with file. |  |
| `epRequirementsNotMet` | es | K | Matches English; 'Panel Fácil' consistent with es.ts. |  |
| `epRequirementsNotMet` | vi | K | Matches English; 'Bảng Dễ dùng' consistent with settingsShellInputProToolsHint. |  |
| `exportCheckingAsset` | ko | K | Matches English; MiB left to #2003, interpolations intact. |  |
| `exportCheckingAsset` | ja | K | Matches English progress line; MiB left to #2003. |  |
| `exportCheckingAsset` | cn | K | Matches English; MiB left to #2003; interpolations intact. |  |
| `exportCheckingAsset` | zh-Hant | K | Matches English progress line; MiB left to #2003. |  |
| `exportCheckingAsset` | de | K | Matches English progress line; MiB left to #2003. |  |
| `exportCheckingAsset` | es | K | Matches English; progress values preserved. |  |
| `exportCheckingAsset` | vi | K | Progress line matches English; MiB left as in English (#2003). |  |
| `exportDownloadStarted` | ko | K | Matches English: download started only, browser may ask to confirm or keep. |  |
| `exportDownloadStarted` | ja | K | Matches English; download-only claim and possible browser prompt preserved. |  |
| `exportDownloadStarted` | cn | K | Matches English; 您 is dominant in cn.ts (228 vs 111), no same-flow conflict found. |  |
| `exportDownloadStarted` | zh-Hant | K | Matches English; says download started only, browser may ask to confirm or keep. Pronoun difference left. |  |
| `exportDownloadStarted` | de | K | Matches English, Sie register, preserves 'browser may ask' without claiming a saved file. |  |
| `exportDownloadStarted` | es | K | Matches English; no extra claim. |  |
| `exportDownloadStarted` | vi | K | Matches English: download started only, browser may ask to confirm or keep. |  |
| `exportHeldInMemory` | ko | K | Matches English incl. memory hold and possible failure of very large export. |  |
| `exportHeldInMemory` | ja | K | Matches English; memory hold and failure risk preserved. |  |
| `exportHeldInMemory` | cn | K | Matches English; in-memory holding and large-export failure risk preserved. |  |
| `exportHeldInMemory` | zh-Hant | K | Matches English, keeps in-memory hold and failure risk for very large exports. |  |
| `exportHeldInMemory` | de | K | Matches English including the failure risk for large exports. |  |
| `exportHeldInMemory` | es | K | Matches English; failure risk preserved. |  |
| `exportHeldInMemory` | vi | K | Matches English incl. memory hold and large-export failure risk. |  |
| `exportHelperNotResponding` | ko | K | Matches English incl. memory fallback and large-export failure risk. |  |
| `exportHelperNotResponding` | ja | K | Matches English; cause, memory fallback and failure risk preserved. |  |
| `exportHelperNotResponding` | cn | K | Matches English; cause and consequence preserved. |  |
| `exportHelperNotResponding` | zh-Hant | K | Matches English, keeps cause, fallback and failure risk. |  |
| `exportHelperNotResponding` | de | K | Matches English including memory fallback and large-export risk. |  |
| `exportHelperNotResponding` | es | K | Matches English; failure risk preserved. |  |
| `exportHelperNotResponding` | vi | K | Matches English incl. cause, memory fallback and failure risk. |  |
| `exportIdsRepairedNotice` | ko | K | Matches English parts, conditions and unchanged-page statement; interpolations and join structure intact. |  |
| `exportIdsRepairedNotice` | ja | K | Matches English; all four parts, counts and unchanged-page statement preserved; stray space after 。 is cosmetic. |  |
| `exportIdsRepairedNotice` | cn | K | Matches English; expressions, branches and unrestorable-content distinction preserved. |  |
| `exportIdsRepairedNotice` | zh-Hant | K | Matches English; all four conditional parts, interpolations and join structure preserved. |  |
| `exportIdsRepairedNotice` | de | K | Structure and interpolations preserved, singular/plural grammar correct, all consequences kept. |  |
| `exportIdsRepairedNotice` | es | K | Matches English; plural branches, unchanged-characters and unrestorable distinction preserved. |  |
| `exportIdsRepairedNotice` | vi | K | All four parts, unchanged-page statement and unrestorable consequence preserved; code structure intact. |  |
| `exportStreamingAsset` | ko | K | Matches English progress line; MiB left to #2003. |  |
| `exportStreamingAsset` | ja | K | Matches English progress line. |  |
| `exportStreamingAsset` | cn | K | Matches English; MiB left to #2003. |  |
| `exportStreamingAsset` | zh-Hant | K | Matches English progress line; MiB left to #2003. |  |
| `exportStreamingAsset` | de | K | Matches English progress line; MiB left to #2003. |  |
| `exportStreamingAsset` | es | K | Matches English; progress values preserved. |  |
| `exportStreamingAsset` | vi | K | Progress line matches English; 'Đang ghi' consistent with sibling. |  |
| `generatedByAIDisclaimer` | ko | K | Matches English, polite register consistent, no added claim. |  |
| `generatedByAIDisclaimer` | ja | K | Matches English, no unguaranteed claim. |  |
| `generatedByAIDisclaimer` | cn | K | Matches English, generic notice, punctuation and AI term consistent. |  |
| `generatedByAIDisclaimer` | zh-Hant | A | Sentence lacks the closing full stop that every neighbouring zh-Hant sentence has; meaning otherwise matches English. | 此內容由 AI 生成，可能包含不準確資訊或偏見 -> 此內容由 AI 生成，可能包含不準確資訊或偏見。 |
| `generatedByAIDisclaimer` | de | K | Matches English meaning, formal and effective; no unguaranteed claim. |  |
| `generatedByAIDisclaimer` | es | K | Matches English, no extra claims. |  |
| `generatedByAIDisclaimer` | vi | K | Matches English, standard terms. |  |
| `groupTalkLevel` | ko | K | Accessible label matches English and keeps the level interpolation. |  |
| `groupTalkLevel` | ja | K | Matches English as a label; interpolation intact. |  |
| `groupTalkLevel` | cn | K | Accurate label of level N of 6; 健谈度 fits the control. |  |
| `groupTalkLevel` | zh-Hant | K | Matches English label, interpolation intact. |  |
| `groupTalkLevel` | de | K | Matches English; 'Gesprächigkeit' is the same term as language.talkness and studioMembersStepTalk. |  |
| `groupTalkLevel` | es | K | Matches English and the es talkness label term; function intact. |  |
| `groupTalkLevel` | vi | K | Matches English, interpolation intact, works as aria-label. |  |
| `hanuraiDesc` | ko | K | Matches English; 하느라이메모리 and 장기기억 agree with hanuraiMemory label and hypaV2Desc neighbor. |  |
| `hanuraiDesc` | ja | K | Matches English; term メモリ consistent with neighbours. |  |
| `hanuraiDesc` | cn | K | Matches English; 记忆系统 consistent with sibling descriptions. |  |
| `hanuraiDesc` | zh-Hant | K | Matches English, terms consistent with hypaV2Desc. |  |
| `hanuraiDesc` | de | K | Matches English, consistent memory terminology with hypaV2Desc. |  |
| `hanuraiDesc` | es | K | Matches English; same 'búsqueda de vectores' term as HypaV2 desc. |  |
| `hanuraiDesc` | vi | K | Matches English; 'bộ nhớ' consistent with other memory strings. |  |
| `homeHybridStartEmpty` | ko | K | Matches English; 워크스페이스, 페르소나 프리셋 terms are standard in this file. |  |
| `homeHybridStartEmpty` | ja | K | Matches English empty state. |  |
| `homeHybridStartEmpty` | cn | K | Matches English; 人设 matches homePersonaChip term. |  |
| `homeHybridStartEmpty` | zh-Hant | K | Matches English; 預設集 is the locale's preset term. |  |
| `homeHybridStartEmpty` | de | K | Matches English; 'Persona-Voreinstellungen' equals homeHybridPersonaPresets in the same home block. |  |
| `homeHybridStartEmpty` | es | K | Matches English; 'presets de persona' consistent with es terms. |  |
| `homeHybridStartEmpty` | vi | K | Matches English; 'cài đặt trước' and persona match neighbouring terms. |  |
| `homeJumpCharacters` | ko | K | Short label with count, matches English. |  |
| `homeJumpCharacters` | ja | K | Matches English; interpolation intact. |  |
| `homeJumpCharacters` | cn | K | Matches English and count interpolation; full-width parentheses are acceptable CJK typography. |  |
| `homeJumpCharacters` | zh-Hant | K | Label with count, matches English. |  |
| `homeJumpCharacters` | de | K | Matches English, count interpolation intact, term 'Charaktere' is the file's term. |  |
| `homeJumpCharacters` | es | K | Short label matches English, count preserved. |  |
| `homeJumpCharacters` | vi | K | Matches English; 'Nhân vật' is the term used for characters. |  |
| `homeModeHeldToast` | ko | K | 출시 예정 conveys not-available-yet without a date claim; mode interpolation kept. |  |
| `homeModeHeldToast` | ja | K | Matches sibling label homeModeComingLater (近日公開); timing nuance versus English 'later' is minor, so leave. |  |
| `homeModeHeldToast` | cn | K | 即将推出 conveys not available yet; no firmer timing claim than English. |  |
| `homeModeHeldToast` | zh-Hant | K | Matches English, no timing claim beyond 'coming later'. |  |
| `homeModeHeldToast` | de | K | Matches English and homeModeComingLater wording; interpolation intact. |  |
| `homeModeHeldToast` | es | K | 'próximamente' conveys not available yet without a date claim. |  |
| `homeModeHeldToast` | vi | K | 'sắp ra mắt' conveys not yet available without a date; matches English. |  |
| `homePersonaChip` | ko | K | Matches English, uses file's term 페르소나. |  |
| `homePersonaChip` | ja | K | Matches English; ペルソナ term consistent. |  |
| `homePersonaChip` | cn | K | Matches English; 人设 consistent within the persona flow. |  |
| `homePersonaChip` | zh-Hant | K | Matches English, 人設 consistent. |  |
| `homePersonaChip` | de | K | 'Mein Profil' is the home block's term for persona (homePersonaChipUnnamed, homePersonaChipGo); consistent. |  |
| `homePersonaChip` | es | K | Matches English; 'persona' used elsewhere in es. |  |
| `homePersonaChip` | vi | A | Wrong term: vi uses 'Persona' for the object across settings and chat shell; 'Nhân cách' is inconsistent. Siblings Unnamed, Hint, Go need t... | (name) => &#96;Nhân cách: ${name}&#96; -> (name: string) => &#96;Persona: ${name}&#96; |
| `homeTasksCancelFor` | ko | K | Names the job the Cancel button acts on; matches English. |  |
| `homeTasksCancelFor` | ja | K | Names the job the Cancel button acts on, matches English. |  |
| `homeTasksCancelFor` | cn | K | Names the job the Cancel button acts on; concise. |  |
| `homeTasksCancelFor` | zh-Hant | K | Accessible name matches English and visible Cancel button. |  |
| `homeTasksCancelFor` | de | K | Matches English, names the job; fine as aria-label. |  |
| `homeTasksCancelFor` | es | K | Accessible name matches English and visible Cancelar. |  |
| `homeTasksCancelFor` | vi | K | Matches English; names the job; 'Hủy' fine for an aria-label. |  |
| `homeTasksCount` | ko | K | Korean needs no plural split; states current count of running replies, same as English. |  |
| `homeTasksCount` | ja | K | States current count; 0 handled by caller, no plural issue in Japanese. |  |
| `homeTasksCount` | cn | K | Chinese needs no singular branch; states count and in-progress, matching English. |  |
| `homeTasksCount` | zh-Hant | K | Chinese needs no plural branch; matches English. |  |
| `homeTasksCount` | de | K | Correct singular/plural for 1, 2, 12345; matches English. |  |
| `homeTasksCount` | es | K | Correct singular/plural branches for 1, 2, 12345. |  |
| `homeTasksCount` | vi | K | Vietnamese has no plural form; text states current count correctly for 1, 2, 12345. |  |
| `homeTasksName` | ko | K | Matches English; any understatement of count comes from the English/caller, not the Korean. |  |
| `homeTasksName` | ja | K | Faithful to English; count covers replies only, which is an English-source issue. |  |
| `homeTasksName` | cn | K | Matches English as it stands; the English defect is flagged separately. |  |
| `homeTasksName` | zh-Hant | K | Matches English as it stands; any count-vs-otherCount understatement is an English/caller issue. |  |
| `homeTasksName` | de | K | Matches English as it stands; plural branch correct. Locale pair is faithful, the English caveat is reported separately. |  |
| `homeTasksName` | es | K | Matches English and keeps ${count}; count covers replies only (HomeTasks.svelte:229), an English-source issue to flag. |  |
| `homeTasksName` | vi | K | Matches English; no plural issue. English count covers replies only (see enDefect). |  |
| `homeTasksOpenFor` | ko | K | Names target job; matches English. |  |
| `homeTasksOpenFor` | ja | K | Names the target job, matches English. |  |
| `homeTasksOpenFor` | cn | K | Names the target job; 打开 is standard. |  |
| `homeTasksOpenFor` | zh-Hant | K | Accessible name matches English; 開啟 is the locale's open term. |  |
| `homeTasksOpenFor` | de | K | Matches English, natural aria-label. |  |
| `homeTasksOpenFor` | es | K | Matches English; names target job. |  |
| `homeTasksOpenFor` | vi | K | Matches English; names target job. |  |
| `homeTasksOtherCount` | ko | K | Matches English count statement; no plural needed in Korean. |  |
| `homeTasksOtherCount` | ja | K | Matches English; current background task count. |  |
| `homeTasksOtherCount` | cn | K | Matches English including the singular branch; 后台 consistent with tab label. |  |
| `homeTasksOtherCount` | zh-Hant | K | Matches English; 背景 consistent with patternTaskBackground. |  |
| `homeTasksOtherCount` | de | K | Correct plural branches; 'Hintergrundaufgabe' matches tab term 'Hintergrund'. |  |
| `homeTasksOtherCount` | es | K | Correct plural branches, matches English. |  |
| `homeTasksOtherCount` | vi | K | Matches English; 'tác vụ nền' consistent with tab label; no plural needed. |  |
| `homeTasksStopPreviewFor` | ko | K | Names the preview row, matches English; 미리보기 consistent. |  |
| `homeTasksStopPreviewFor` | ja | K | Matches English aria label, names the row. |  |
| `homeTasksStopPreviewFor` | cn | K | Matches English; names the preview row, no outcome promised. |  |
| `homeTasksStopPreviewFor` | zh-Hant | K | Matches English, interpolation intact. |  |
| `homeTasksStopPreviewFor` | de | K | Matches English, 'Vorschau' consistent with homeTasksPreview. |  |
| `homeTasksStopPreviewFor` | es | K | Matches English and names the preview row. |  |
| `homeTasksStopPreviewFor` | vi | K | Matches English; names the preview row. |  |
| `homeTasksTabOther` | ko | K | Tab label with count, matches English. |  |
| `homeTasksTabOther` | ja | K | Short tab label matches English. |  |
| `homeTasksTabOther` | cn | K | Short tab label, 后台 is the established term. |  |
| `homeTasksTabOther` | zh-Hant | K | Short tab label, matches English and 背景 term. |  |
| `homeTasksTabOther` | de | K | Short tab label matches English; consistent with homeTasksOtherCount. |  |
| `homeTasksTabOther` | es | K | Tab label matches English; 'Segundo plano' is the standard term. |  |
| `homeTasksTabOther` | vi | K | Short tab label matches English; 'Nền' consistent with 'tác vụ nền'. |  |
| `homeTasksTabReplies` | ko | K | Tab label with count; 답변 consistent with homeTasksCount. |  |
| `homeTasksTabReplies` | ja | K | Short tab label matches English. |  |
| `homeTasksTabReplies` | cn | K | Short tab label matching English. |  |
| `homeTasksTabReplies` | zh-Hant | K | Short tab label matches English. |  |
| `homeTasksTabReplies` | de | K | Short tab label matches English; 'Antworten' consistent with homeTasksCount. |  |
| `homeTasksTabReplies` | es | K | Tab label matches English. |  |
| `homeTasksTabReplies` | vi | K | Short tab label matches English and 'phản hồi' used in homeTasksCount. |  |
| `homeUtilityStartEmpty` | ko | K | Matches English and Hybrid sibling wording. |  |
| `homeUtilityStartEmpty` | ja | K | Matches English empty state and sibling hybrid string. |  |
| `homeUtilityStartEmpty` | cn | K | Matches English; 任务预设 consistent with 人设预设 sibling. |  |
| `homeUtilityStartEmpty` | zh-Hant | K | Matches English and sibling Hybrid string. |  |
| `homeUtilityStartEmpty` | de | K | Matches English; 'Aufgaben-Voreinstellung' matches homeUtilityCreateTaskPreset in the same block. |  |
| `homeUtilityStartEmpty` | es | K | Matches English; 'presets de tarea' consistent with sibling. |  |
| `homeUtilityStartEmpty` | vi | K | Matches English; terms match Hybrid sibling and 'cài đặt trước' usage. |  |
| `hypaV2Desc` | ko | K | Matches English; 하이파메모리 matches the HypaMemory label in this file. |  |
| `hypaV2Desc` | ja | K | Matches English; both summary data and vector search kept. |  |
| `hypaV2Desc` | cn | K | Matches English; 摘要 matches supaDesc sibling. |  |
| `hypaV2Desc` | zh-Hant | K | Matches English, ends with full stop. |  |
| `hypaV2Desc` | de | K | Matches English meaning, no unguaranteed claim. |  |
| `hypaV2Desc` | es | K | Matches English, consistent term 'búsqueda de vectores'. |  |
| `hypaV2Desc` | vi | K | Matches English meaning and memory terms. |  |
| `hypaV3Modal.exportToLorebookDone` | ko | K | Matches English result count; Korean needs no plural branch. |  |
| `hypaV3Modal.exportToLorebookDone` | ja | K | Matches English; ロアブック and エントリ consistent. |  |
| `hypaV3Modal.exportToLorebookDone` | cn | K | Matches English count and object; 世界书 consistent in cn. |  |
| `hypaV3Modal.exportToLorebookDone` | zh-Hant | K | Matches English; Lorebook term consistent in locale. |  |
| `hypaV3Modal.exportToLorebookDone` | de | K | Matches English, correct singular/plural, 'Lore-Buch' consistent with the file. |  |
| `hypaV3Modal.exportToLorebookDone` | es | K | Matches English, plural forms correct, no unguaranteed claim. |  |
| `hypaV3Modal.exportToLorebookDone` | vi | K | Matches English; no plural in Vietnamese; makes no unguaranteed claim. |  |
| `hypaV3Modal.exportToLorebookNothing` | ko | K | Matches English and keeps both reasons. |  |
| `hypaV3Modal.exportToLorebookNothing` | ja | K | Matches English, keeps both reasons. |  |
| `hypaV3Modal.exportToLorebookNothing` | cn | K | Preserves both reasons from English; 总结 matches the HypaV3 modal term. |  |
| `hypaV3Modal.exportToLorebookNothing` | zh-Hant | K | Matches English, keeps both reasons. |  |
| `hypaV3Modal.exportToLorebookNothing` | de | K | Faithful to English and both causes it names. |  |
| `hypaV3Modal.exportToLorebookNothing` | es | K | Faithful to English, covers both causes. |  |
| `hypaV3Modal.exportToLorebookNothing` | vi | K | Matches English, keeps both reasons. |  |
| `hypaV3Modal.importFromLorebookDone` | ko | K | Matches English; 요약본 term consistent across the modal. |  |
| `hypaV3Modal.importFromLorebookDone` | ja | K | Matches English; count interpolation intact. |  |
| `hypaV3Modal.importFromLorebookDone` | cn | K | Matches English; 总结 and 条 consistent. |  |
| `hypaV3Modal.importFromLorebookDone` | zh-Hant | K | Matches English; 摘要 consistent. |  |
| `hypaV3Modal.importFromLorebookDone` | de | K | Correct plural branches, matches English. |  |
| `hypaV3Modal.importFromLorebookDone` | es | K | Matches English; plural correct. |  |
| `hypaV3Modal.importFromLorebookDone` | vi | K | Matches English; plural not needed. |  |
| `hypaV3Modal.importFromLorebookLabel` | ko | K | Matches English; 가져오기 is the common import verb in this file (112 uses vs 임포트 66), maintainer term not displaced. |  |
| `hypaV3Modal.importFromLorebookLabel` | ja | K | Matches English tooltip; インポート term consistent. |  |
| `hypaV3Modal.importFromLorebookLabel` | cn | K | Accurate action label for icon-only button. |  |
| `hypaV3Modal.importFromLorebookLabel` | zh-Hant | K | Icon button label matches English, 匯入 consistent. |  |
| `hypaV3Modal.importFromLorebookLabel` | de | K | Matches English, effective as tooltip and aria-label. |  |
| `hypaV3Modal.importFromLorebookLabel` | es | K | Matches English; tooltip length fine. |  |
| `hypaV3Modal.importFromLorebookLabel` | vi | K | Matches English; 'Nhập' is the locale's import term. |  |
| `hypaV3Modal.importFromLorebookNothing` | ko | K | Conveys the same nothing-importable result as English; awkward but accurate. |  |
| `hypaV3Modal.importFromLorebookNothing` | ja | K | Matches English meaning. |  |
| `hypaV3Modal.importFromLorebookNothing` | cn | K | Matches English meaning, no unguaranteed claim. |  |
| `hypaV3Modal.importFromLorebookNothing` | zh-Hant | K | Matches English meaning; no unguaranteed claim. |  |
| `hypaV3Modal.importFromLorebookNothing` | de | K | Faithful to English meaning, terms consistent. |  |
| `hypaV3Modal.importFromLorebookNothing` | es | K | Matches English meaning and nothing-written outcome. |  |
| `hypaV3Modal.importFromLorebookNothing` | vi | K | Matches English meaning, remains understandable. |  |
| `hypaV3Modal.keepNewestDone` | ko | K | Matches English 'Removed'; 삭제 fits undoable removal. |  |
| `hypaV3Modal.keepNewestDone` | ja | K | Matches English result toast with Undo. |  |
| `hypaV3Modal.keepNewestDone` | cn | K | Matches English; 删除 is used for summaries elsewhere in cn. |  |
| `hypaV3Modal.keepNewestDone` | zh-Hant | K | Matches English result and count. |  |
| `hypaV3Modal.keepNewestDone` | de | K | Correct plural branches; 'entfernt' matches keepNewestConfirm in the same block. |  |
| `hypaV3Modal.keepNewestDone` | es | K | Matches English, plural correct. |  |
| `hypaV3Modal.keepNewestDone` | vi | K | Matches English; 'Đã xóa' fits removal with undo available. |  |
| `hypaV3Modal.keepNewestPrompt` | ko | K | Matches English including starred-summaries consequence. |  |
| `hypaV3Modal.keepNewestPrompt` | ja | K | Matches English, keeps starred-stay consequence. |  |
| `hypaV3Modal.keepNewestPrompt` | cn | K | Matches English including the starred-summaries consequence. |  |
| `hypaV3Modal.keepNewestPrompt` | zh-Hant | K | Keeps both the question and the starred-always-stay consequence. |  |
| `hypaV3Modal.keepNewestPrompt` | de | K | Matches English incl. starred summaries remain; no pronoun register issue. |  |
| `hypaV3Modal.keepNewestPrompt` | es | K | Matches English including starred-always-stay consequence. |  |
| `hypaV3Modal.keepNewestPrompt` | vi | K | Matches English including starred-summaries consequence. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | ko | K | Matches English meaning; Korean needs no plural; 개 supplies the missing noun. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | ja | K | Matches English; Japanese noun 件 resolves the bare-count oddity. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | cn | K | Matches English; context makes the bare count clear. English lacks a noun. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | zh-Hant | K | Matches English, count preserved; future tense matches plan-time note. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | de | K | Faithful to English, correct 1 vs many; adds the noun for 1 but meaning is the same as the context. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | es | K | Matches English with correct singular/plural; es reads acceptably in context. |  |
| `hypaV3Modal.lorebookTransferSkippedNote` | vi | K | Matches English; 'mục' supplies the noun English lacks. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | ko | K | Matches English and reads correctly after the 'failed:' prefix. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | ja | K | Matches English; reads fine after the failed prefix. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | cn | K | Matches English as a fragment after the failure prefix; understandable. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | zh-Hant | K | Matches English meaning; awkward but understandable inside the failure prefix. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | de | K | Matches English; reads correctly after 'Re-summarize failed:' prefix. |  |
| `hypaV3Modal.reSummarizeSelectionGoneMessage` | es | K | Matches English; reads correctly after 'Re-summarize failed:'. |  |
| `hypaV3Settings.descriptionLabel` | ko | K | Matches English; Latin HypaMemory V3 is the maintainer's form within this block, only a taste difference from 하이파메모리. |  |
| `hypaV3Settings.descriptionLabel` | ja | K | Matches English description. |  |
| `hypaV3Settings.descriptionLabel` | cn | K | Matches English; 总结 is the V3 term. |  |
| `hypaV3Settings.descriptionLabel` | zh-Hant | A | Missing closing full stop, unlike sibling hypaV2Desc and hanuraiDesc in the same block. | HypaMemory V3 是同時使用摘要與向量搜尋的長期記憶系統 -> HypaMemory V3 是同時使用摘要與向量搜尋的長期記憶系統。 |
| `hypaV3Settings.descriptionLabel` | de | K | Matches English meaning; 'Zusammenfassung' singular follows English 'summarization'. |  |
| `hypaV3Settings.descriptionLabel` | es | A | Inconsistent term: 'búsqueda vectorial' vs 'búsqueda de vectores' in adjacent Hanurai/V2 descriptions. | HypaMemory V3 es un sistema de memoria a largo plazo que utiliza tanto resúmenes como búsqueda vectorial. -> HypaMemory V3 es un sistema de memoria a largo plazo que utiliza tanto resúmenes como búsqueda de vectores. |
| `hypaV3Settings.descriptionLabel` | vi | K | Matches English and memory terms. |  |
| `importFilesNotImported` | ko | K | Matches English count structure and newline; 임포트 term preserved. |  |
| `importFilesNotImported` | ja | K | Matches English, placeholders and newline intact. |  |
| `importFilesNotImported` | cn | K | Matches English counts and structure; wording slightly stiff but clear. |  |
| `importFilesNotImported` | zh-Hant | K | Matches English, interpolations and newline intact. |  |
| `importFilesNotImported` | de | K | Matches English, interpolations and \n intact. |  |
| `importFilesNotImported` | es | K | Matches English; interpolations and \n preserved. |  |
| `importFilesNotImported` | vi | K | Matches English, interpolations and newline intact; 'Nhập' term consistent. |  |
| `importPreflightHeadline` | ko | K | Matches English; short headline, count interpolation intact. |  |
| `importPreflightHeadline` | ja | K | Matches English headline. |  |
| `importPreflightHeadline` | cn | K | Matches English; 导入 is consistent. |  |
| `importPreflightHeadline` | zh-Hant | K | Matches English, 匯入 consistent. |  |
| `importPreflightHeadline` | de | K | Matches English; count is always at least 2 so plural is correct. |  |
| `importPreflightHeadline` | es | K | Count always 2 or more; plural form correct. |  |
| `importPreflightHeadline` | vi | K | Matches English; consistent import term. |  |
| `importPreflightSize` | ko | K | Matches English. |  |
| `importPreflightSize` | ja | K | Matches English consequence line. |  |
| `importPreflightSize` | cn | K | Matches English total-size line. |  |
| `importPreflightSize` | zh-Hant | K | Matches English, concise. |  |
| `importPreflightSize` | de | K | Matches English meaning, concise. |  |
| `importPreflightSize` | es | K | Matches English. |  |
| `importPreflightSize` | vi | K | Matches English. |  |
| `importTaskDuplicatesLeftOut` | ko | K | States count of duplicates left out, matches English. |  |
| `importTaskDuplicatesLeftOut` | ja | K | Matches English; states duplicates left out. |  |
| `importTaskDuplicatesLeftOut` | cn | K | Matches English; states duplicates excluded. |  |
| `importTaskDuplicatesLeftOut` | zh-Hant | K | Matches English count and meaning. |  |
| `importTaskDuplicatesLeftOut` | de | K | Matches English; 'ausgelassen' faithful, count form fine for any n. |  |
| `importTaskDuplicatesLeftOut` | es | A | Plural form: count 1 renders '1 omitidos por estar duplicados'; needs singular branch. | (count) => &#96;${count} omitidos p... -> (count: number) => count === 1 ? "1 omitido por estar duplicado" : &#96;${count} omitidos p... |
| `importTaskDuplicatesLeftOut` | vi | K | Matches English; states skipped duplicates. |  |
| `importTaskImported` | ko | K | Matches English; no plural needed in Korean; 0 reads correctly. |  |
| `importTaskImported` | ja | K | Matches English headline; count 0 reads acceptably. |  |
| `importTaskImported` | cn | K | Matches English; 项 is neutral and works for count 0 too. |  |
| `importTaskImported` | zh-Hant | K | Matches English; no plural branch needed in Chinese. |  |
| `importTaskImported` | de | K | Matches English incl. singular branch; 0 gives '0 Elemente importiert' same as English. |  |
| `importTaskImported` | es | K | Correct singular/plural, matches English. |  |
| `importTaskImported` | vi | K | Matches English; no plural needed. 0 items case is an English issue. |  |
| `inputNodePassword` | ko | A | Spacing error: 안나신다면 should be 안 나신다면; all else matches English. | 비밀번호를 입력해주세요. 기억이 안나신다면, save/__password를 지우고 서버를 재시작해주세요. -> 비밀번호를 입력해주세요. 기억이 안 나신다면, save/__password를 지우고 서버를 재시작해주세요. |
| `inputNodePassword` | ja | K | Matches English remedy; polite register consistent. |  |
| `inputNodePassword` | cn | A | Wrong term: 文档 means documents; files are 文件. Terminology rule. | 输入密码。如果忘记密码，请删除服务器文档中的 save/__password 并重启服务器。 -> 输入密码。如果忘记密码，请删除服务器文件中的 save/__password 并重启服务器。 |
| `inputNodePassword` | zh-Hant | A | Missing closing full stop; second sentence otherwise matches English remedy and path. | 輸入您的密碼。若忘記密碼，請刪除伺服器檔案中的 save/__password 後重新啟動伺服器 -> 輸入您的密碼。若忘記密碼，請刪除伺服器檔案中的 save/__password 後重新啟動伺服器。 |
| `inputNodePassword` | de | A | Mixed term and missing final period: file deletion is 'löschen', not 'entfernen'; English ends with a period. Sie register kept. | ...h nicht erinnern können, entfernen Sie save/__password in Ihren Serverdateien und starten Sie den Server neu -> ...h nicht erinnern können, löschen Sie save/__password in Ihren Serverdateien und starten Sie den Server neu. |
| `inputNodePassword` | es | A | Broken capitalization: second sentence starts lowercase 'si' after a period. | Ingresa tu contraseña. si no la recuerdas, elimin... -> Ingresa tu contraseña. Si no la recuerdas, elimin... |
| `inputNodePassword` | vi | A | Broken capitalization: sentence after period starts lowercase 'nếu'; text otherwise unchanged. | Nhập mật khẩu của bạn. nếu bạn không nhớ, hãy xóa... -> Nhập mật khẩu của bạn. Nếu bạn không nhớ, hãy xóa... |
| `internalBackupLeftOutPresets` | ko | K | Matches English including the default-preset consequence. |  |
| `internalBackupLeftOutPresets` | ja | K | Matches English list line. |  |
| `internalBackupLeftOutPresets` | cn | K | Matches English including the default-preset consequence. |  |
| `internalBackupLeftOutPresets` | zh-Hant | K | Matches English and keeps default-preset consequence. |  |
| `internalBackupLeftOutPresets` | de | K | Matches English incl. default-preset consequence; Voreinstellung is used for presets in this file. |  |
| `internalBackupLeftOutPresets` | es | K | Matches English; 'presets' consistent in es. |  |
| `internalBackupLeftOutPresets` | vi | K | Matches English; 'cài đặt trước' consistent; default preset consequence kept. |  |
| `iris.assistantIntroTip` | ko | K | Matches English, keeps 'nothing changes until Apply'; 해요 register matches neighbors. |  |
| `iris.assistantIntroTip` | ja | K | Matches English, keeps nothing-changes-until-Apply; 低レベル/適用 terms consistent. |  |
| `iris.assistantIntroTip` | cn | K | Matches English; 您 consistent with the Iris flow, keeps the nothing-changes-until-Apply consequence. |  |
| `iris.assistantIntroTip` | zh-Hant | K | Matches English incl. nothing-changes-until-Apply; 套用 and 您 consistent with sibling. |  |
| `iris.assistantIntroTip` | es | K | Matches English incl. nothing-changes-until-Apply; tú register consistent. |  |
| `iris.assistantIntroTip` | vi | K | Matches English incl. nothing changes until Apply; register consistent. |  |
| `iris.assistantProposalTitle` | ko | K | Matches English; {name} kept. |  |
| `iris.assistantProposalTitle` | ja | K | Matches English; {name} intact. |  |
| `iris.assistantProposalTitle` | cn | K | Matches English; placeholder kept. |  |
| `iris.assistantProposalTitle` | zh-Hant | K | Matches English, {name} intact. |  |
| `iris.assistantProposalTitle` | de | K | Matches English and Iris twin; {name} intact. |  |
| `iris.assistantProposalTitle` | es | K | Matches English, {name} preserved. |  |
| `iris.assistantProposalTitle` | vi | K | Matches English; {name} preserved. |  |
| `iris.codeLowLevelOn` | ko | K | Matches English; 저수준 접근 is this file's term for Low Level Access in settings and Studio. |  |
| `iris.codeLowLevelOn` | ja | K | Matches English; 低レベルアクセス matches lowLevelAccess label. |  |
| `iris.codeLowLevelOn` | cn | K | Matches English capability statement; term 低层级访问 matches codeLowLevelOff. |  |
| `iris.codeLowLevelOn` | zh-Hant | K | Matches English capability warning in full. |  |
| `iris.codeLowLevelOn` | de | K | Matches English; 'Low-Level-Zugriff' consistent with codeLowLevelOff. |  |
| `iris.codeLowLevelOn` | es | K | Matches English; 'Acceso de Bajo Nivel' consistent with es elsewhere. |  |
| `iris.codeLowLevelOn` | vi | K | Matches English; 'mô hình AI' correct term; capabilities preserved. |  |
| `iris.introTip` | ko | K | Matches English, keeps Apply consequence; 아이리스 consistent with title. |  |
| `iris.introTip` | ja | K | Matches English, keeps nothing-changes-until-Apply. |  |
| `iris.introTip` | cn | K | Matches English; consistent register and 应用 button term. |  |
| `iris.introTip` | zh-Hant | K | Matches English incl. Apply consequence. |  |
| `iris.introTip` | de | K | Matches English incl. 'nothing changes until Apply'; Sie register matches the iris block's confirms; 'Anwenden' matches button. |  |
| `iris.introTip` | es | K | Matches English incl. Apply consequence. |  |
| `iris.introTip` | vi | K | Matches English incl. nothing changes until Apply. |  |
| `iris.listOrdinal` | ko | K | Ordinal 번째 fits 'folder, nth' position line. |  |
| `iris.listOrdinal` | ja | K | Valid Japanese ordinal for position in 'folder, nth'. |  |
| `iris.listOrdinal` | cn | K | Valid ordinal in the listPlaceAt '{folder}，{nth}' composition. |  |
| `iris.listOrdinal` | zh-Hant | K | Valid ordinal for all n; used in 'folder, nth' position line. |  |
| `iris.listOrdinal` | de | K | German ordinal '{n}.' works inside '{folder}, {nth}' for all n. |  |
| `iris.listOrdinal` | es | K | 'n.º' is the proper Spanish ordinal form in 'folder, nth'. |  |
| `iris.listOrdinal` | vi | K | 'thứ N' is a valid ordinal for the position line; function intact. |  |
| `iris.proposalLinks` | ko | K | Matches English; {hosts} kept. |  |
| `iris.proposalLinks` | ja | K | Matches English; {hosts} intact. |  |
| `iris.proposalLinks` | cn | A | Past tense 添加了 claims links were already added, but the proposal is pending until Apply; English is present tense. | 添加了指向外部网站的链接：{hosts} -> 将添加指向外部网站的链接：{hosts} |
| `iris.proposalLinks` | zh-Hant | A | Past tense '新增了' claims links were added, but the proposal is pending until Apply; English is present-tense description. | 新增了指向外部網站的連結：{hosts} -> 將新增指向外部網站的連結：{hosts} |
| `iris.proposalLinks` | de | K | Matches English, {hosts} intact. |  |
| `iris.proposalLinks` | es | K | Matches English, {hosts} preserved. |  |
| `iris.proposalLinks` | vi | K | Matches English; {hosts} intact. |  |
| `iris.proposalSize` | ko | K | Matches English, all four placeholders kept. |  |
| `iris.proposalSize` | ja | K | Matches English; all four placeholders intact. |  |
| `iris.proposalSize` | cn | K | Matches English; placeholders and counts intact. |  |
| `iris.proposalSize` | zh-Hant | K | Matches English, all four placeholders intact. |  |
| `iris.proposalSize` | de | K | Matches English, all four placeholders intact. |  |
| `iris.proposalSize` | es | K | Matches English, all four placeholders preserved. |  |
| `iris.proposalSize` | vi | K | Matches English; all four placeholders intact. |  |
| `iris.proposalTitle` | ko | K | Matches English; {name} kept. |  |
| `iris.proposalTitle` | ja | K | Matches English; {name} intact. |  |
| `iris.proposalTitle` | cn | K | Matches English; placeholder kept. |  |
| `iris.proposalTitle` | zh-Hant | K | Matches English, {name} intact. |  |
| `iris.proposalTitle` | de | K | Matches English; {name} intact. |  |
| `iris.proposalTitle` | es | K | Matches English, {name} preserved. |  |
| `iris.proposalTitle` | vi | K | Matches English; {name} preserved. |  |
| `jsonDesc` | ko | K | Maintainer-owned Korean; the claim is true, harmless and generic, with no consequence or call-site guarantee affected. Sibling ccv3Desc is ... |  |
| `jsonDesc` | ja | K | Matches English meaning, no unguaranteed claim. |  |
| `jsonDesc` | cn | K | Matches English meaning; neutral descriptive note, no unguaranteed claim. |  |
| `jsonDesc` | zh-Hant | K | Matches English; sibling ccv2Desc and ccv3Desc also have no final period. |  |
| `jsonDesc` | de | K | Matches English; no unguaranteed claim. |  |
| `jsonDesc` | es | K | Matches English meaning, neutral description, no unguaranteed claim. |  |
| `jsonDesc` | vi | K | Matches English, effective generic description. |  |
| `legacyPartialCharacters` | ko | K | Matches English count and singular form; term 캐릭터 is consistent. |  |
| `legacyPartialCharacters` | ja | K | Count and singular/plural branches match English; counter 体 used consistently. |  |
| `legacyPartialCharacters` | cn | K | Count and singular/plural branches match English; term 角色 consistent. |  |
| `legacyPartialCharacters` | zh-Hant | K | Count and singular branch match English; 角色 is the locale term for character. |  |
| `legacyPartialCharacters` | de | K | Plural branch and meaning match English. |  |
| `legacyPartialCharacters` | es | K | Correct 1/many forms, matches English and the list-line context. |  |
| `legacyPartialCharacters` | vi | K | Count line matches English; 1/N forms fine in Vietnamese; term nhân vật consistent. |  |
| `libraryCharacterCount` | ko | K | Korean counter 개 needs no singular branch; count is plain and matches English. |  |
| `libraryCharacterCount` | ja | K | Japanese has no plural; single template matches English for every count. |  |
| `libraryCharacterCount` | cn | K | Plain count; Chinese has no plural, matches English. |  |
| `libraryCharacterCount` | zh-Hant | K | Chinese has no plural form, so the single template is correct for 0, 1 and 12345. |  |
| `libraryCharacterCount` | de | K | Matches English, correct 0/1/n forms. |  |
| `libraryCharacterCount` | es | K | Correct singular/plural, matches English count display. |  |
| `libraryCharacterCount` | vi | K | Vietnamese has no plural; single form is correct for 0, 1, N. |  |
| `longChatLine` | ko | K | Polite 이에요 register matches the many 해요체 shell strings in ko.ts; count preserved. |  |
| `longChatLine` | ja | K | Matches English, count interpolation intact. |  |
| `longChatLine` | cn | K | Matches English; count interpolation intact, terms consistent. |  |
| `longChatLine` | zh-Hant | K | Matches English, count kept, 則訊息 is consistent with neighbouring message strings. |  |
| `longChatLine` | de | K | Matches English, count interpolation intact. |  |
| `longChatLine` | es | K | Matches English, count interpolation intact, short transient hint. |  |
| `longChatLine` | vi | K | Matches English, count interpolation intact. |  |
| `loreStatusReadOnly` | ko | A | English changed: read-only page uses saved embeddings but cannot save new ones; current ko says another page saved them. | 이 페이지는 다른 페이지에서 저장한 임베딩을 사용합니다. -> 이 페이지는 읽기 전용이라 저장된 임베딩을 사용하지만 새 임베딩은 저장할 수 없습니다. |
| `loreStatusReadOnly` | ja | A | English changed: text must now say the page is read-only, uses saved embeddings and cannot save new ones. | このページは別のページが保存した埋め込みを使用しています。 -> このページは読み取り専用のため、保存済みの埋め込みは使用しますが、新しい埋め込みは保存できません。 |
| `loreStatusReadOnly` | cn | A | English changed: must say page is read-only, uses saved embeddings, cannot save new ones; 只读 matches cn read-only usage. | 此页面使用其他页面保存的嵌入。 -> 此页面为只读，因此会使用已保存的嵌入，但无法保存新的嵌入。 |
| `loreStatusReadOnly` | zh-Hant | A | English changed: must now say page is read-only, uses saved embeddings, cannot save new ones. | 此頁面使用其他頁面儲存的 Embedding。 -> 此頁面為唯讀，因此會使用已儲存的 Embedding，但無法儲存新的。 |
| `loreStatusReadOnly` | de | A | English changed: text must say the page is read-only, uses saved embeddings, cannot save new ones. | Diese Seite verwendet Einbettungen, die von einer anderen Seite gespeichert wurden. -> Diese Seite ist schreibgeschützt. Sie verwendet gespeicherte Einbettungen, kann aber keine neuen speichern. |
| `loreStatusReadOnly` | es | A | English changed: must state the page is read-only, uses saved embeddings and cannot save new ones. | Esta página usa embeddings guardados por otra página. -> Esta página es de solo lectura, por lo que usa los embeddings guardados, pero no puede guardar nuevos. |
| `loreStatusReadOnly` | vi | A | English changed: now says page is read-only, uses saved embeddings, cannot save new ones; current text is the old meaning. | Trang này dùng embedding do trang khác lưu. -> Trang này ở chế độ chỉ đọc nên dùng embedding đã lưu nhưng không thể lưu embedding mới. |
| `loreStatusScript` | ko | K | Faithful to English, states known cause and keyword fallback. |  |
| `loreStatusScript` | ja | K | Matches English, states keyword-only outcome and cause the app detects. |  |
| `loreStatusScript` | cn | K | Matches English; 你 matches the loreStatusAsOf flow, terms consistent. |  |
| `loreStatusScript` | zh-Hant | K | Matches English; 你 matches the neighbouring loreStatusAsOf and Embedding terminology. |  |
| `loreStatusScript` | de | R | English stands and matches. Only du string ('deiner Nachricht') but the whole loreStatus block is du; block conversion not allowed. |  |
| `loreStatusScript` | es | K | Matches English; tú register consistent with neighbouring es strings. |  |
| `loreStatusScript` | vi | K | Faithful; uses mô hình for model, consistent register. |  |
| `loreStatusSessionOnly` | ko | K | Matches English; does not claim a cause for the write failure. |  |
| `loreStatusSessionOnly` | ja | K | Matches English; no extra cause claimed. |  |
| `loreStatusSessionOnly` | cn | K | Matches English; makes no claim about cause of the failure. |  |
| `loreStatusSessionOnly` | zh-Hant | K | Matches English and claims no cause; the failure is stated as inability to save, same as English. |  |
| `loreStatusSessionOnly` | de | K | Matches English; no cause claimed. |  |
| `loreStatusSessionOnly` | es | K | Matches English, states only the known outcome without inventing a cause. |  |
| `loreStatusSessionOnly` | vi | K | Matches English; states only that saving failed and data is session-only. |  |
| `ltCardHandle` | ko | K | Short aria label with 첫 메시지 term preserved; n kept. |  |
| `ltCardHandle` | ja | K | Uses the established 最初のメッセージ term; aria label is concise and correct. |  |
| `ltCardHandle` | cn | K | Accurate aria label; 初始消息 is the established cn term for first message. |  |
| `ltCardHandle` | zh-Hant | K | Matches English; 開局訊息 is the zh-Hant term for first message throughout the file. |  |
| `ltCardHandle` | de | K | Matches English; first-message term consistent. |  |
| `ltCardHandle` | es | K | Matches English; 'primer mensaje' consistent across the Studio keys. |  |
| `ltCardHandle` | vi | K | Matches English; tin nhắn đầu tiên is the term used across vi.ts. |  |
| `ltCardMenu` | ko | K | Matches English, correct term, n kept. |  |
| `ltCardMenu` | ja | K | Matches English and term; interpolation intact. |  |
| `ltCardMenu` | cn | K | Matches English; consistent term and phrasing with sibling labels. |  |
| `ltCardMenu` | zh-Hant | K | Matches English and uses the file's 開局訊息 term; accessible name is clear. |  |
| `ltCardMenu` | de | K | Matches English. |  |
| `ltCardMenu` | es | K | Matches English, accessible name is clear. |  |
| `ltCardMenu` | vi | K | Matches English, accessible name concise and consistent with ltCardHandle. |  |
| `ltCardMoved` | ko | K | Position and total preserved and correctly ordered for Korean. |  |
| `ltCardMoved` | ja | K | Matches English; n and total post-move values placed correctly. |  |
| `ltCardMoved` | cn | K | Matches English post-move position announcement; interpolations intact. |  |
| `ltCardMoved` | zh-Hant | K | Position n of total preserved; adequate as a screen-reader announcement. |  |
| `ltCardMoved` | de | K | Matches English, n and total preserved. |  |
| `ltCardMoved` | es | K | Matches English, both interpolations kept, natural announcement. |  |
| `ltCardMoved` | vi | K | Faithful announcement with n and total preserved; wording understandable. |  |
| `ltExCard` | ko | K | Matches English title; interpolation kept. |  |
| `ltExCard` | ja | K | Short title matching English. |  |
| `ltExCard` | cn | K | Matches English; 示例 consistent across example keys. |  |
| `ltExCard` | zh-Hant | K | Matches English; 範例 is the zh-Hant term for example. |  |
| `ltExCard` | de | K | Matches English. |  |
| `ltExCard` | es | K | Matches English, consistent 'Ejemplo' term. |  |
| `ltExCard` | vi | K | Short title matches English. |  |
| `ltExCardHandle` | ko | K | Matches English; consistent with 예시 term. |  |
| `ltExCardHandle` | ja | K | Matches English and sibling terms. |  |
| `ltExCardHandle` | cn | K | Matches English; clear aria label. |  |
| `ltExCardHandle` | zh-Hant | K | Matches English and the term 範例 used in the sibling keys. |  |
| `ltExCardHandle` | de | K | Matches English. |  |
| `ltExCardHandle` | es | K | Matches English, consistent with ltExCard. |  |
| `ltExCardHandle` | vi | K | Matches English and sibling ltCardHandle. |  |
| `ltExCardMenu` | ko | K | Matches English; consistent with ltCardMenu. |  |
| `ltExCardMenu` | ja | K | Matches English and sibling terms. |  |
| `ltExCardMenu` | cn | K | Matches English; consistent with ltCardMenu pattern. |  |
| `ltExCardMenu` | zh-Hant | K | Matches English and the sibling terms. |  |
| `ltExCardMenu` | de | K | Matches English. |  |
| `ltExCardMenu` | es | K | Matches English, consistent with ltExCard. |  |
| `ltExCardMenu` | vi | K | Matches English and sibling ltCardMenu. |  |
| `ltExNotUsed` | ko | K | Awkward but accurate, singular and plural preserved; rewording would be taste only. |  |
| `ltExNotUsed` | ja | K | Faithful to English, both singular and plural branches intact. |  |
| `ltExNotUsed` | cn | K | Matches English meaning and 1/many branches; states only that text is ignored. |  |
| `ltExNotUsed` | zh-Hant | K | Both singular and plural branches match English; reads correctly after the turn count and separator. |  |
| `ltExNotUsed` | de | K | Matches English, plural branches correct. |  |
| `ltExNotUsed` | es | K | Faithful to English including its attachment ambiguity; correct plural branches. |  |
| `ltExNotUsed` | vi | K | Faithful, no plural needed in Vietnamese, both branches carry the meaning. |  |
| `ltExTurns` | ko | K | Matches English; 턴 is the established term; 0 and many handled. |  |
| `ltExTurns` | ja | K | Matches English count forms. |  |
| `ltExTurns` | cn | K | Matches English; 轮 is a conventional term for turn. |  |
| `ltExTurns` | zh-Hant | K | Matches English; 輪 is consistent with 一輪對話 in ltTokNote. |  |
| `ltExTurns` | de | K | Matches English; Runde is the dialogue-turn term, plural correct. |  |
| `ltExTurns` | es | K | Correct singular/plural, matches English. |  |
| `ltExTurns` | vi | K | lượt is the standard term for a turn; matches English. |  |
| `ltFindCapped` | ko | K | Conveys 'more than limit' correctly without claiming an exact total. |  |
| `ltFindCapped` | ja | K | States lower bound correctly, matches English. |  |
| `ltFindCapped` | cn | K | Matches English: more than limit matches, exact total unknown. |  |
| `ltFindCapped` | zh-Hant | K | Matches English; limit is kept and the wording fits the find bar. |  |
| `ltFindCapped` | de | K | Matches English. |  |
| `ltFindCapped` | es | K | Matches English, limit interpolation intact. |  |
| `ltFindCapped` | vi | K | Matches English; limit interpolation intact. |  |
| `ltFindCount` | ko | K | No-match branch and current-of-total order correct for Korean. |  |
| `ltFindCount` | ja | K | Matches English for zero and positive totals. |  |
| `ltFindCount` | cn | K | Matches English; zero and current/total branches correct. |  |
| `ltFindCount` | zh-Hant | K | Both branches match English; 符合項目 is the file's term for match. |  |
| `ltFindCount` | de | K | Matches English, 0 case handled. |  |
| `ltFindCount` | es | K | Matches English for both the no-match and current-of-total branches. |  |
| `ltFindCount` | vi | K | No-match and current/total branches match English. |  |
| `ltMacroMatches` | ko | K | Matches English counts, including 0. |  |
| `ltMacroMatches` | ja | K | Matches English count forms; sr-only text. |  |
| `ltMacroMatches` | cn | K | Matches English count with 0, 1 and many handled; 宏 consistent. |  |
| `ltMacroMatches` | zh-Hant | K | Matches English and keeps both branches; 巨集 is the standard zh-Hant term. |  |
| `ltMacroMatches` | de | K | Matches English, plural correct. |  |
| `ltMacroMatches` | es | K | Correct singular/plural for 0, 1, many; 'macro' is the loanword used. |  |
| `ltMacroMatches` | vi | K | Matches English; macro kept as loanword. |  |
| `ltPasteAdded` | ko | K | Matches English; 첫 메시지 term preserved. |  |
| `ltPasteAdded` | ja | K | Matches English; reports cards added, no overclaim. |  |
| `ltPasteAdded` | cn | K | Matches English; states only that cards were added. |  |
| `ltPasteAdded` | zh-Hant | K | Matches English, both branches present, and uses the 開局訊息 term. |  |
| `ltPasteAdded` | de | K | Matches English, plural correct. |  |
| `ltPasteAdded` | es | K | Correct gender and plural agreement, matches English announcement. |  |
| `ltPasteAdded` | vi | K | Matches English; announces cards added. |  |
| `ltPasteCount` | ko | K | Matches English; 0 yields 카드 0개. |  |
| `ltPasteCount` | ja | K | Short count with counter 枚 fits the status line beside the preview; matches English cards. |  |
| `ltPasteCount` | cn | K | Matches English count of cards; 0 handled by general branch. |  |
| `ltPasteCount` | zh-Hant | K | Matches English; 卡片 fits the card UI object in the sheet. |  |
| `ltPasteCount` | de | K | Matches English, plural correct. |  |
| `ltPasteCount` | es | K | Correct singular/plural, matches English. |  |
| `ltPasteCount` | vi | K | Matches English count of cards. |  |
| `ltPasteMore` | ko | K | Concise equivalent of 'and n more'. |  |
| `ltPasteMore` | ja | K | Matches English, count intact. |  |
| `ltPasteMore` | cn | K | Matches English; 条 fits message items in the preview list. |  |
| `ltPasteMore` | zh-Hant | K | Matches English; the 則 classifier fits messages in the preview list. |  |
| `ltPasteMore` | de | K | Matches English. |  |
| `ltPasteMore` | es | K | Matches English 'and n more', natural and short. |  |
| `ltPasteMore` | vi | K | Matches the thẻ noun of the count line; effective. |  |
| `ltPasteTitle` | ko | K | Matches English; uses maintainer's 첫 메시지. |  |
| `ltPasteTitle` | ja | K | Matches English and the 最初のメッセージ term. |  |
| `ltPasteTitle` | cn | K | Matches English; 初始消息 term consistent. |  |
| `ltPasteTitle` | zh-Hant | K | Matches English and uses the 開局訊息 term. |  |
| `ltPasteTitle` | de | K | Matches English; term consistent. |  |
| `ltPasteTitle` | es | K | Matches English and the 'primer mensaje' term. |  |
| `ltPasteTitle` | vi | K | Matches English heading and term for first message. |  |
| `ltProblemCount` | ko | K | Matches English; 문제 is adequate for the count label. |  |
| `ltProblemCount` | ja | K | Matches English count forms. |  |
| `ltProblemCount` | cn | K | Matches English count; 问题 is acceptable for the mixed severities. |  |
| `ltProblemCount` | zh-Hant | K | Matches English in both branches; 問題 is effective for the problem rows. |  |
| `ltProblemCount` | de | K | Matches English, plural correct. |  |
| `ltProblemCount` | es | K | Correct singular/plural, matches English. |  |
| `ltProblemCount` | vi | K | Matches English; vấn đề is fine for problem count. |  |
| `ltProblemFix` | ko | K | Interpolation kept; (으)로 handles unknown final sound of the replacement text. |  |
| `ltProblemFix` | ja | K | Button text matches English; text interpolated unchanged. |  |
| `ltProblemFix` | cn | K | Matches English; text interpolated as in source, fits a button. |  |
| `ltProblemFix` | zh-Hant | K | Matches English with the replacement text interpolated; 取代 is consistent with ltReplacedCount. |  |
| `ltProblemFix` | de | K | Matches English; text interpolated unquoted. |  |
| `ltProblemFix` | es | K | Matches English, text interpolation unquoted as in source. |  |
| `ltProblemFix` | vi | K | Matches English, text interpolation intact, concise button label. |  |
| `ltProblemLine` | ko | K | Correct line-number label. |  |
| `ltProblemLine` | ja | K | Standard line-number label. |  |
| `ltProblemLine` | cn | K | Matches English; idiomatic line label. |  |
| `ltProblemLine` | zh-Hant | K | Matches English; 第 n 行 is the standard form for line numbers. |  |
| `ltProblemLine` | de | K | Matches English. |  |
| `ltProblemLine` | es | K | Matches English label. |  |
| `ltProblemLine` | vi | K | Matches English. |  |
| `ltProblemsShowAll` | ko | K | Matches English; n is total rows as in English. |  |
| `ltProblemsShowAll` | ja | K | Matches English, n is total as in English. |  |
| `ltProblemsShowAll` | cn | K | Matches English; n is total, text says all n. |  |
| `ltProblemsShowAll` | zh-Hant | K | Matches English; the total is interpolated as in English. |  |
| `ltProblemsShowAll` | de | K | Matches English; n is total. |  |
| `ltProblemsShowAll` | es | K | Matches English; 'Mostrar los N' reads naturally for the total count. |  |
| `ltProblemsShowAll` | vi | K | Matches English and fits a text button. |  |
| `ltReplacedCount` | ko | K | Matches English result and counts; makes no extra claim. |  |
| `ltReplacedCount` | ja | K | Matches English; reports replacements made only. |  |
| `ltReplacedCount` | cn | K | Matches English; reports replacements made, no extra claim. |  |
| `ltReplacedCount` | zh-Hant | K | Matches English; completed-action wording is true because the announcement is set only after the edit succeeds. |  |
| `ltReplacedCount` | de | K | Matches English, plural correct. |  |
| `ltReplacedCount` | es | K | Correct singular/plural with se-passive, matches English result. |  |
| `ltReplacedCount` | vi | K | Matches English, count and result preserved. |  |
| `ltTokEstOnline` | ko | K | Faithful to English reason line; wording is plain and accurate. |  |
| `ltTokEstOnline` | ja | K | Matches English, no added claim. |  |
| `ltTokEstOnline` | cn | K | Matches English; 分词器 consistent with ltTokEstUnavailable and ltTokEstError siblings. |  |
| `ltTokEstOnline` | zh-Hant | K | Matches English; 分詞器 is consistent with ltTokEstUnavailable and ltTokEstError. |  |
| `ltTokEstOnline` | de | K | Matches English; no unguaranteed claim. |  |
| `ltTokEstOnline` | es | K | Matches English; 'tokenizador' matches the es term used elsewhere. |  |
| `ltTokEstOnline` | vi | K | Matches English; tokenizer term consistent with token chip strings. |  |
| `ltTokens` | ko | K | Matches English chip text; interpolations kept. |  |
| `ltTokens` | ja | K | Matches English, interpolations intact. |  |
| `ltTokens` | cn | K | Matches English chip text; Token term consistent with the locale. |  |
| `ltTokens` | zh-Hant | K | Matches English; lowercase token is used consistently across the lt token keys. |  |
| `ltTokens` | de | K | Matches English. |  |
| `ltTokens` | es | K | Matches English, interpolations kept. |  |
| `ltTokens` | vi | K | Matches English, interpolations intact. |  |
| `ltTokensEst` | ko | K | Keeps 'about' and 'estimate' distinction. |  |
| `ltTokensEst` | ja | K | Matches English, estimate marked. |  |
| `ltTokensEst` | cn | K | Matches English; approximate and estimate both conveyed. |  |
| `ltTokensEst` | zh-Hant | K | Matches English; 約 and 估算 convey the estimate. |  |
| `ltTokensEst` | de | K | Matches English, estimate marked. |  |
| `ltTokensEst` | es | K | Matches English; 'Unos' conveys approximation. |  |
| `ltTokensEst` | vi | K | Matches English, estimate qualifier retained. |  |
| `ltTokensVaries` | ko | K | Matches English including the approximate sign. |  |
| `ltTokensVaries` | ja | K | Matches English including the ≈ sign. |  |
| `ltTokensVaries` | cn | A | Inconsistent term: sibling chips ltTokens and ltTokensEst in cn use "个 Token" in the same slot; approximate sign and interpolations kept. | (n, model) => &#96;≈${n} 个 token · ${model}&#96; -> (n: string, model: string) => &#96;≈${n} 个 Token · ${model}&#96; |
| `ltTokensVaries` | zh-Hant | K | Matches English; the ≈ symbol is preserved and the token term is consistent. |  |
| `ltTokensVaries` | de | K | Matches English, approximate sign kept. |  |
| `ltTokensVaries` | es | K | Matches English, symbol and interpolations preserved. |  |
| `ltTokensVaries` | vi | K | Matches English; approximation sign retained. |  |
| `luaTriggerStopped` | ko | K | Matches both branches; states only the known cause. |  |
| `luaTriggerStopped` | ja | K | Matches English, both branches intact, no extra claim. |  |
| `luaTriggerStopped` | cn | K | Matches English; 触发器脚本 matches luaEngineLoadFailed; named and unnamed branches intact. |  |
| `luaTriggerStopped` | zh-Hant | K | Matches English, both branches present; Trigger 腳本 matches the neighbouring luaEngineLoadFailed. |  |
| `luaTriggerStopped` | de | K | Matches English; Auslösungsskript consistent with triggerScript and luaEngineLoadFailed. |  |
| `luaTriggerStopped` | es | K | Matches English both branches; 'activación' consistent with other es trigger strings. |  |
| `luaTriggerStopped` | vi | K | Matches English; tập lệnh kích hoạt matches luaEngineLoadFailed term. |  |
| `maxContextAboveModelMax` | ko | K | Keeps value, 'may reject or truncate' uncertainty; no overclaim. |  |
| `maxContextAboveModelMax` | ja | K | Matches English incl. may reject or truncate; provider term consistent in file. |  |
| `maxContextAboveModelMax` | cn | K | Matches English incl. may reject or truncate; 标注 reflects listed max, no overclaim. |  |
| `maxContextAboveModelMax` | zh-Hant | K | Matches English; keeps both the listed-maximum basis and the provider-may-reject consequence. |  |
| `maxContextAboveModelMax` | de | K | Matches English, keeps 'listed' and uncertainty of provider outcome. |  |
| `maxContextAboveModelMax` | es | K | Matches English, keeps 'listed' qualifier and the may-reject/truncate hedge. |  |
| `maxContextAboveModelMax` | vi | K | Faithful, keeps provider-may-reject consequence; mô hình used correctly. |  |
| `modelDataStatusUpdated` | ko | K | Matches English; time interpolation kept. |  |
| `modelDataStatusUpdated` | ja | K | Matches English, time interpolation intact. |  |
| `modelDataStatusUpdated` | cn | K | Matches English; 模型 consistent for AI model. |  |
| `modelDataStatusUpdated` | zh-Hant | K | Matches English; 模型資料 is consistent with model terms in this locale. |  |
| `modelDataStatusUpdated` | de | K | Matches English; term consistent with modelDataStatus siblings. |  |
| `modelDataStatusUpdated` | es | K | Matches English, time interpolation intact. |  |
| `modelDataStatusUpdated` | vi | K | Matches English; mô hình dữ liệu term correct. |  |
| `modelGridContext` | ko | K | Matches English label; 컨텍스트 is the established term. |  |
| `modelGridContext` | ja | K | Matches English label. |  |
| `modelGridContext` | cn | K | Matches English; short label, effective. |  |
| `modelGridContext` | zh-Hant | K | Matches English; uses the full-width colon per this locale and 上下文 is the term for context. |  |
| `modelGridContext` | de | K | Matches English. |  |
| `modelGridContext` | es | K | Matches English label. |  |
| `modelGridContext` | vi | K | Matches English label. |  |
| `modelGridNoModelsMatch` | ko | K | Matches English; query interpolation kept. |  |
| `modelGridNoModelsMatch` | ja | K | Matches English; query quoted with local brackets. |  |
| `modelGridNoModelsMatch` | cn | K | Matches English; query interpolation and straight quotes preserved. |  |
| `modelGridNoModelsMatch` | zh-Hant | K | Matches English; the query is quoted with corner brackets as is local custom. |  |
| `modelGridNoModelsMatch` | de | K | Taste only: „${x}" is an established pattern in de.ts (56 uses); meaning, placeholder and fit intact, no named rule violated. |  |
| `modelGridNoModelsMatch` | es | K | Matches English, query interpolation and straight quotes kept. |  |
| `modelGridNoModelsMatch` | vi | K | Matches English, query quoted with straight quotes. |  |
| `modelSource.cautionDataset` | ko | K | Keeps all caveats and the confirm question; {model} kept. |  |
| `modelSource.cautionDataset` | ja | K | Matches English; states listing source and uncertainty, asks confirmation. |  |
| `modelSource.cautionDataset` | cn | K | Keeps {model}, uncertainty and confirm question; 服务提供方 used 9 times in the locale. |  |
| `modelSource.cautionDataset` | zh-Hant | K | Matches English; {model} is preserved and the question and caution are intact. |  |
| `modelSource.cautionDataset` | de | K | Matches English; {model} kept, confirm question preserved. |  |
| `modelSource.cautionDataset` | es | K | Matches English confirm, keeps uncertainty without overclaiming; {model} intact. |  |
| `modelSource.cautionDataset` | vi | K | Faithful confirm text with {model}, no overclaim; mô hình term correct. |  |
| `modelSource.cautionProvider` | ko | K | Keeps all caveats and confirm question; {model} kept. |  |
| `modelSource.cautionProvider` | ja | K | Matches English; states listing source and uncertainty, asks confirmation. |  |
| `modelSource.cautionProvider` | cn | K | Matches English, keeps unconfirmed-parameters caveat and confirm question. |  |
| `modelSource.cautionProvider` | zh-Hant | K | Matches English; {model} is preserved and the source distinction is correct. |  |
| `modelSource.cautionProvider` | de | K | Matches English; {model} kept, confirm question preserved. |  |
| `modelSource.cautionProvider` | es | K | Matches English confirm; {model} intact, hedged outcome. |  |
| `modelSource.cautionProvider` | vi | K | Faithful confirm text with {model} intact. |  |
| `modelSource.grayNote` | ko | K | Matches English source facts and uncertainty. |  |
| `modelSource.grayNote` | ja | K | Matches English, source facts only. |  |
| `modelSource.grayNote` | cn | K | Matches English; source facts only, no behavior claim. |  |
| `modelSource.grayNote` | zh-Hant | K | Matches English; claims source facts only, no unguaranteed behavior. |  |
| `modelSource.grayNote` | de | K | Matches English, no added claim. |  |
| `modelSource.grayNote` | es | K | Matches English; states source facts and hedged outcome only. |  |
| `modelSource.grayNote` | vi | K | Matches English; source facts only. |  |
| `modelSource.sourceUnknownNote` | ko | K | Matches English; states only that no source confirms the model. |  |
| `modelSource.sourceUnknownNote` | ja | K | Matches English, no added claim. |  |
| `modelSource.sourceUnknownNote` | cn | K | Matches English; says unconfirmed, not broken. |  |
| `modelSource.sourceUnknownNote` | zh-Hant | K | Matches English; states that the model is unconfirmed without asserting a cause. |  |
| `modelSource.sourceUnknownNote` | de | K | Matches English, no added claim. |  |
| `modelSource.sourceUnknownNote` | es | K | Matches English; accurate about unconfirmed status. |  |
| `modelSource.sourceUnknownNote` | vi | K | Matches English; no unguaranteed claim. |  |
| `moduleDuplicateAll` | ko | K | Matches English; bare verb phrase works with the option label. |  |
| `moduleDuplicateAll` | ja | K | Matches English; label is a bare verb from moduleDuplicateReplace/Skip/AddAnyway and reads naturally. |  |
| `moduleDuplicateAll` | cn | K | Matches English; label is a bare verb phrase and 对其余所有文件+label reads naturally. |  |
| `moduleDuplicateAll` | zh-Hant | K | Matches English; bare verb phrase composes with the option labels. |  |
| `moduleDuplicateAll` | de | K | Matches English bare phrase with label interpolation; Sie-neutral. |  |
| `moduleDuplicateAll` | es | K | Bare verb label plus 'en todos los archivos restantes' matches English, no unguaranteed claim. |  |
| `moduleDuplicateAll` | vi | K | Matches English; bare verb-phrase label reads correctly after the vi option label. |  |
| `moduleDuplicatePrompt` | ko | K | Matches English meaning, polite register consistent, interpolations intact. |  |
| `moduleDuplicatePrompt` | ja | K | Matches English meaning and interpolations; polite register consistent. |  |
| `moduleDuplicatePrompt` | cn | K | Faithful to English, interpolations intact, neutral question wording. |  |
| `moduleDuplicatePrompt` | zh-Hant | K | Faithful to English, keeps name and file interpolations, consistent register. |  |
| `moduleDuplicatePrompt` | de | K | Faithful to English, no unguaranteed claim, neutral register. |  |
| `moduleDuplicatePrompt` | es | K | Matches English meaning and tú-neutral impersonal register; interpolations intact. |  |
| `moduleDuplicatePrompt` | vi | K | Matches English meaning, both interpolations kept, mô-đun term consistent. |  |
| `moduleLowLevelNamed` | ko | K | Names the module only; both branches and interpolations match English. |  |
| `moduleLowLevelNamed` | ja | K | Matches English; both branches and interpolations preserved. |  |
| `moduleLowLevelNamed` | cn | K | Matches English, curly CJK quotes consistent with locale; only names the module. |  |
| `moduleLowLevelNamed` | zh-Hant | K | Matches English and module term 模組 used across the file. |  |
| `moduleLowLevelNamed` | de | K | Label only; matches English and de term Modul. |  |
| `moduleLowLevelNamed` | es | K | Names the module with optional file; same term 'Módulo' as elsewhere. |  |
| `moduleLowLevelNamed` | vi | K | Bare name line, both branches preserved, term consistent. |  |
| `moduleReplaceNamespaceChanged` | ko | K | Faithful to English; states a fact about the replaced module. |  |
| `moduleReplaceNamespaceChanged` | ja | K | States the fact as English does; interpolations intact. |  |
| `moduleReplaceNamespaceChanged` | cn | K | Accurate statement of fact after replace; matches English and interpolations. |  |
| `moduleReplaceNamespaceChanged` | zh-Hant | K | Keeps 'Namespace' in English, consistent with studioModAdvNamespace strings in the same file. |  |
| `moduleReplaceNamespaceChanged` | de | K | States a fact after replace; matches English. |  |
| `moduleReplaceNamespaceChanged` | es | K | States the fact accurately; namespace kept as technical term. |  |
| `moduleReplaceNamespaceChanged` | vi | K | Accurate; namespace term matches vi.ts usage elsewhere. |  |
| `moduleUnsupportedFile` | ko | K | Matches English; no unguaranteed claim. |  |
| `moduleUnsupportedFile` | ja | K | Matches English; no extra claim. |  |
| `moduleUnsupportedFile` | cn | K | Matches English; refusal reason accurate for name-only check. |  |
| `moduleUnsupportedFile` | zh-Hant | K | Matches English meaning, no unguaranteed claim. |  |
| `moduleUnsupportedFile` | de | K | Matches English refusal reason. |  |
| `moduleUnsupportedFile` | es | K | Matches English; refusal reason stated without extra claim. |  |
| `moduleUnsupportedFile` | vi | K | Matches English; states reason only. |  |
| `nanoGPTCancelsAtPeriodEnd` | ko | K | Matches English; short inline status line. |  |
| `nanoGPTCancelsAtPeriodEnd` | ja | K | Matches English; server-reported state, effective in the small inline line. |  |
| `nanoGPTCancelsAtPeriodEnd` | cn | K | Matches English meaning; server-reported state, no extra claim. |  |
| `nanoGPTCancelsAtPeriodEnd` | zh-Hant | K | Accurate to English and server-reported state. |  |
| `nanoGPTCancelsAtPeriodEnd` | de | K | Matches English; server-reported state, effective. |  |
| `nanoGPTCancelsAtPeriodEnd` | es | K | Matches English; accurate server-reported state with date. |  |
| `nanoGPTCancelsAtPeriodEnd` | vi | K | Matches English, no added claim. |  |
| `nanoGPTGraceUntil` | ko | K | Reads correctly after the GRACE badge; matches English. |  |
| `nanoGPTGraceUntil` | ja | K | Reads as 'GRACE ... until date' beside the badge; matches English. |  |
| `nanoGPTGraceUntil` | cn | K | Reads as 'until date' beside GRACE badge, matches English. |  |
| `nanoGPTGraceUntil` | zh-Hant | K | Reads well beside the GRACE badge; adds only the grace-period noun implied by the badge. |  |
| `nanoGPTGraceUntil` | de | K | Short inline text beside GRACE badge; matches English. |  |
| `nanoGPTGraceUntil` | es | K | Reads correctly after the GRACE badge; matches English. |  |
| `nanoGPTGraceUntil` | vi | K | Reads as 'GRACE đến <date>' beside the badge; matches English. |  |
| `nativeImportReattachDone` | ko | A | New English drops the unverified 'data is unchanged' claim; ko must match it exactly. | 백업 복원이 중단되었습니다. 데이터는 변경되지 않았습니다. 같은 백업 파일로 다시 복원하여 마무리하세요. -> 백업 복원이 중단되었습니다. 같은 백업 파일로 다시 복원하여 마무리하세요. |
| `nativeImportReattachDone` | ja | A | English changed: drop the unverified 'data is unchanged' sentence; keep interruption and retry remedy. | バックアップの復元が中断されました。データは変更されていません。同じバックアップファイルをもう一度復元して完了してください。 -> バックアップの復元が中断されました。同じバックアップファイルをもう一度復元して完了してください。 |
| `nativeImportReattachDone` | cn | A | New English drops the unverified 'data unchanged' claim; text must match it. | 备份恢复已被中断。您的数据未被更改。请再次恢复同一个备份文件以完成。 -> 备份恢复已被中断。请再次恢复同一个备份文件以完成。 |
| `nativeImportReattachDone` | zh-Hant | A | New English drops the unverified 'data unchanged' claim; locale must match. | 備份復原已被中斷。您的資料未被變更。請再次復原同一個備份檔案以完成。 -> 備份復原已被中斷。請再次復原同一個備份檔案以完成。 |
| `nativeImportReattachDone` | de | A | English changed: unverified 'data unchanged' claim removed; Sie register kept. | ...kups wurde unterbrochen. Ihre Daten sind unverändert. Stellen Sie dieselbe Back... -> ...kups wurde unterbrochen. Stellen Sie dieselbe Back... |
| `nativeImportReattachDone` | es | A | New English drops the unverified 'data unchanged' claim; es must match. | ...eguridad se interrumpió. Tus datos no han cambiado. Vuelve a restaurar el mis... -> ...eguridad se interrumpió. Vuelve a restaurar el mis... |
| `nativeImportReattachDone` | vi | A | English dropped the unverified 'data is unchanged' claim; vi must match new English. | ...sao lưu đã bị gián đoạn. Dữ liệu của bạn không thay đổi. Hãy khôi phục lại cùng tệ... -> ...sao lưu đã bị gián đoạn. Hãy khôi phục lại cùng tệ... |
| `noWebGPU` | ko | K | Already hedged ('저하될 수 있습니다'), matching new English 'may be significantly slower'. |  |
| `noWebGPU` | ja | K | Already hedged ('可能性があります') and matches new English 'may be significantly slower'. |  |
| `noWebGPU` | cn | A | New English hedges to 'may'; also fixes non-standard 显着 to 显著. | 您的浏览器或操作系统不支持 WebGPU。这将显着降低性能。 -> 您的浏览器或操作系统不支持 WebGPU。性能可能会显著降低。 |
| `noWebGPU` | zh-Hant | A | New English says 'may'; also fixes the missing terminal full stop. | 您的瀏覽器或作業系統不支援 WebGPU，效能會明顯下降 -> 您的瀏覽器或作業系統不支援 WebGPU。效能可能會明顯下降。 |
| `noWebGPU` | de | A | English changed 'will' to 'may'; hedge the speed claim, Sie kept. | Ihr Browser oder Betriebssystem unterstützt WebGPU nicht. Dies wird die Leistung erheblich verlangsamen. -> Ihr Browser oder Betriebssystem unterstützt WebGPU nicht. Die Leistung kann erheblich geringer sein. |
| `noWebGPU` | es | A | New English hedges to 'may be'; also aligns SO/soporta with sibling noWebGpuSlower terms. | Tu navegador o SO no soporta WebGPU. Esto ralentizará el rendimiento significativamente. -> Tu navegador o sistema operativo no admite WebGPU. Es posible que el rendimiento sea significativamente más lento. |
| `noWebGPU` | vi | A | English changed 'will be' to 'may be' significantly slower; vi states certainty and must hedge. | Trình duyệt hoặc hệ điều hành của bạn không hỗ trợ WebGPU. Điều này sẽ làm chậm hiệu suất đáng kể. -> Trình duyệt hoặc hệ điều hành của bạn không hỗ trợ WebGPU. Hiệu suất có thể chậm đi đáng kể. |
| `openedBackupNotAlone` | ko | K | Matches English, keeps cause and remedy, newline structure intact. |  |
| `openedBackupNotAlone` | ja | K | Matches English, keeps remedy, names list and newline structure. |  |
| `openedBackupNotAlone` | cn | K | Matches English, keeps list/newline structure and the not-restored outcome and remedy. |  |
| `openedBackupNotAlone` | zh-Hant | K | Matches English, keeps restore terminology and name list structure. |  |
| `openedBackupNotAlone` | de | K | Matches English, keeps names list and newlines; Sie imperative consistent. |  |
| `openedBackupNotAlone` | es | K | Matches English, keeps remedy and name list; newline structure intact. |  |
| `openedBackupNotAlone` | vi | K | Matches English, newline structure and names.join kept, states not-restored outcome. |  |
| `openedBackupOneAtATime` | ko | K | Matches English, keeps cause and remedy, newline structure intact. |  |
| `openedBackupOneAtATime` | ja | K | Matches English, keeps remedy and names list structure. |  |
| `openedBackupOneAtATime` | cn | K | Matches English, outcome and remedy preserved. |  |
| `openedBackupOneAtATime` | zh-Hant | K | Matches English and keeps the name list. |  |
| `openedBackupOneAtATime` | de | K | Matches English outcome and remedy; Sie consistent. |  |
| `openedBackupOneAtATime` | es | K | Matches English, keeps remedy and name list. |  |
| `openedBackupOneAtATime` | vi | K | Matches English, structure intact, outcome and remedy preserved. |  |
| `othersUi.editMoveSkipped` | ko | K | Matches English; reasons preserved. English ambiguity about moved picks is not wrong. |  |
| `othersUi.editMoveSkipped` | ja | K | Matches English including both reasons; English ambiguity about moved count is not a ja defect. |  |
| `othersUi.editMoveSkipped` | cn | A | Half-width comma between Chinese clauses is inconsistent with the locale's full-width punctuation (editTrashConfirm neighbor). Wording unch... | (count) => &#96;已跳过 ${count} 项。文件夹不能放入文件夹,不在已保存顺序中的角色无法移动。&#96; -> (count: number) => &#96;已跳过 ${count} 项。文件夹不能放入文件夹，不在已保存顺序中的角色无法移动。&#96; |
| `othersUi.editMoveSkipped` | zh-Hant | A | ASCII comma inside Chinese prose; use full-width comma like the rest of the locale. | (count) => &#96;已略過 ${count} 項。資料夾不能放入資料夾,不在已儲存順序中的角色無法移動。&#96; -> (count: number) => &#96;已略過 ${count} 項。資料夾不能放入資料夾，不在已儲存順序中的角色無法移動。&#96; |
| `othersUi.editMoveSkipped` | de | K | Matches English; both causes preserved. |  |
| `othersUi.editMoveSkipped` | es | A | Plural form broken for count 1 ('Se omitieron 1'); English ambiguity about moved picks reported separately. | (count) => &#96;Se omitieron ${count}. Las carpetas no pueden... -> (count: number) => &#96;${count === 1 ? "Se omitió 1" : &#96;Se omitieron ${count}&#96;}. Las carpetas no pueden... |
| `othersUi.editMoveSkipped` | vi | K | Matches English; both skip reasons kept. |  |
| `othersUi.editMoved` | ko | K | Korean has no singular/plural distinction; matches English for all counts. |  |
| `othersUi.editMoved` | ja | K | Matches English; plural branch is redundant in ja but harmless and correct. |  |
| `othersUi.editMoved` | cn | K | Matches English; Chinese has no singular/plural distinction. |  |
| `othersUi.editMoved` | zh-Hant | K | Matches English; 項 needs no plural branch. |  |
| `othersUi.editMoved` | de | K | Singular/plural branches correct for 0, 1, 2, 12345. |  |
| `othersUi.editMoved` | es | K | Singular/plural handled correctly, matches English. |  |
| `othersUi.editMoved` | vi | K | vi has no singular/plural distinction, so a single form is correct. |  |
| `othersUi.editSelectedCount` | ko | K | Concise count label matching English. |  |
| `othersUi.editSelectedCount` | ja | K | Short count label, matches English for any count. |  |
| `othersUi.editSelectedCount` | cn | K | Matches English; short count label, no plural needed in Chinese. |  |
| `othersUi.editSelectedCount` | zh-Hant | K | Short, matches English, works for any count. |  |
| `othersUi.editSelectedCount` | de | K | Count phrase is invariant in German; matches English. |  |
| `othersUi.editSelectedCount` | es | K | Singular/plural handled; matches English. |  |
| `othersUi.editSelectedCount` | vi | K | Matches English; 'Đã chọn N' works as toolbar and live text. |  |
| `othersUi.orderCheckReport` | ko | K | Matches English incl. undo and repair question; logic and expressions unchanged; consistent 복구 term. |  |
| `othersUi.orderCheckReport` | ja | K | All facts, 'never changed' and undo/repair question preserved; only stray spacing after the period, which is typographic taste. |  |
| `othersUi.orderCheckReport` | cn | A | Half-width colons, commas and question mark plus a stray space after 。 clash with the locale's full-width punctuation; wording and logic un... | (facts, repairable) => {             const lines = [];             if (facts.ghosts > 0)                 lines.push(facts.ghosts === 1 ? &#96;有 1 个条目指向已不存在的角色。&#96; : &#... -> (facts: { ghosts: number, duplicates: { name: string, places: (string \| null)[] }[], sameName: { name: string, count: number }[] }, repairable: boolean) => {           ... |
| `othersUi.orderCheckReport` | zh-Hant | A | ASCII colon, comma and question mark in Chinese prose and a stray space after 。; use full-width punctuation. Content unchanged. | (facts, repairable) => {             const lines = [];             if (facts.ghosts > 0)                 lines.push(facts.ghosts === 1 ? &#96;有 1 個項目指向已不存在的角色。&#96; : &#... -> (facts: { ghosts: number, duplicates: { name: string, places: (string \| null)[] }[], sameName: { name: string, count: number }[] }, repairable: boolean) => {           ... |
| `othersUi.orderCheckReport` | de | K | All branches, undo note and repair question preserved; Charakter term consistent. |  |
| `othersUi.orderCheckReport` | es | K | Matches English line by line including never-changed and undo statements; structure intact. |  |
| `othersUi.orderCheckReport` | vi | K | Logic and facts preserved, repair consequences and undo kept; term sửa/liệt kê consistent. |  |
| `parkedReplyBody` | ko | A | New English adds 'or character' as a cause; ko named only the chat. {name} kept. | {name}의 답변이 도착했을 때 해당 채팅은 이미 삭제되었거나 휴지통으로 이동된 상태였습니다. 버리기 전까지 답변은 이 기기에 보관됩니다. -> {name}의 답변이 도착했을 때 해당 채팅이나 캐릭터는 이미 삭제되었거나 휴지통으로 이동된 상태였습니다. 버리기 전까지 답변은 이 기기에 보관됩니다. |
| `parkedReplyBody` | ja | A | English changed: cause now covers chat or character; keeps {name} and retained-until-discard consequence. | {name}の返信は、チャットが削除されるかゴミ箱に移動された後に届きました。破棄するまで、返信はこの端末に保持されます。 -> {name}の返信は、チャットまたはキャラクターが削除されるかゴミ箱に移動された後に届きました。破棄するまで、返信はこの端末に保持されます。 |
| `parkedReplyBody` | cn | A | New English adds 'or character' as a cause; current text names only the chat. | {name} 的回复送达时，其聊天已被删除或移至垃圾桶。在你放弃之前，该回复会保存在此设备上。 -> {name} 的回复送达时，其聊天或角色已被删除或移至垃圾桶。在你放弃之前，该回复会保存在此设备上。 |
| `parkedReplyBody` | zh-Hant | A | New English adds 'or character' as a cause; keeps retained-until-discard consequence and {name}. | {name} 的回覆送達時，其聊天已被刪除或移至垃圾桶。在你捨棄之前，該回覆會保存在此裝置上。 -> {name} 的回覆送達時，其聊天或角色已被刪除或移至垃圾桶。在你捨棄之前，該回覆會保存在此裝置上。 |
| `parkedReplyBody` | de | A | English now names chat or character; written in Sie (du converted), Charakter term as in locale. | ...st eingetroffen, nachdem ihr Chat gelöscht oder in den Papierkorb verschoben wurde. Sie bleibt auf diesem Gerät erhalten, bis du sie verwirfst. -> ...st eingetroffen, nachdem der Chat oder der Charakter gelöscht oder in den Papierkorb verschoben wurde. Sie bleibt auf diesem Gerät erhalten, bis Sie sie verwerfen. |
| `parkedReplyBody` | es | A | New English adds 'or character' as a cause; placeholder {name} kept, tú register kept. | ...e} llegó después de que su chat se eliminara o se moviera a la papelera. Se conserva en este dis... -> ...e} llegó después de que se eliminara o se moviera a la papelera su chat o personaje. Se conserva en este dis... |
| `parkedReplyBody` | vi | A | New English adds 'or character' as a cause; vi names only the chat. | ... sau khi cuộc trò chuyện của nó đã bị xóa hoặc chu... -> ... sau khi cuộc trò chuyện hoặc nhân vật của nó đã bị xóa hoặc chu... |
| `partialEdit.lineNumber` | ko | K | Approximate marker preserved as 약; matches English. |  |
| `partialEdit.lineNumber` | ja | K | Approximate marker preserved as 約; short row label. |  |
| `partialEdit.lineNumber` | cn | K | Approximate-line label matches English. |  |
| `partialEdit.lineNumber` | zh-Hant | K | Approximate marker preserved. |  |
| `partialEdit.lineNumber` | de | K | Matches English approximate marker. |  |
| `partialEdit.lineNumber` | es | K | Short label matches English approximate marker. |  |
| `partialEdit.lineNumber` | vi | K | Matches English approximate marker. |  |
| `partialEdit.matchFound` | ko | K | Short hint with raw method id, matches English; 매칭 is established. |  |
| `partialEdit.matchFound` | ja | K | Short hint label preceding a raw method id; matches English. |  |
| `partialEdit.matchFound` | cn | K | Matches English; method id stays untranslated by design. |  |
| `partialEdit.matchFound` | zh-Hant | K | Matches English; label before raw method id. |  |
| `partialEdit.matchFound` | de | K | Matches English; method is a raw id. |  |
| `partialEdit.matchFound` | es | K | Short label matches English; method id passed through. |  |
| `partialEdit.matchFound` | vi | K | Matches English; raw method id follows. |  |
| `patternTaskBackgrounded` | ko | K | Matches English; announcement states task still running. |  |
| `patternTaskBackgrounded` | ja | K | Matches English; title preserved, task still running. |  |
| `patternTaskBackgrounded` | cn | K | Matches English; announces task still running in background. |  |
| `patternTaskBackgrounded` | zh-Hant | K | Matches English, no extra claim. |  |
| `patternTaskBackgrounded` | de | K | Matches English announcement. |  |
| `patternTaskBackgrounded` | es | K | Matches English, natural phrasing. |  |
| `patternTaskBackgrounded` | vi | K | Matches English; natural vi phrasing. |  |
| `patternTaskBytes` | ko | K | Numbers-only format identical to English. |  |
| `patternTaskBytes` | ja | K | Numbers-only format identical across locales. |  |
| `patternTaskBytes` | cn | K | Numbers only, identical to English. |  |
| `patternTaskBytes` | zh-Hant | K | Numbers only, identical across locales. |  |
| `patternTaskBytes` | de | K | Numbers only, identical to English. |  |
| `patternTaskBytes` | es | K | Numbers only, identical in all locales. |  |
| `patternTaskBytes` | vi | K | Numeric only, identical to English. |  |
| `patternTaskCount` | ko | K | Numbers-only format identical to English, both branches intact. |  |
| `patternTaskCount` | ja | K | Numbers-only format, identical to English structure. |  |
| `patternTaskCount` | cn | K | Numbers only, identical to English. |  |
| `patternTaskCount` | zh-Hant | K | Numbers only, logic preserved. |  |
| `patternTaskCount` | de | K | Numbers only, identical to English. |  |
| `patternTaskCount` | es | K | Numbers only with optional noun; identical to English. |  |
| `patternTaskCount` | vi | K | Numeric template identical to English; no text to localize. |  |
| `patternTaskCountFound` | ko | K | Matches English; both noun and no-noun branches correct. |  |
| `patternTaskCountFound` | ja | K | Matches English saved/found-so-far meaning with and without noun. |  |
| `patternTaskCountFound` | cn | K | Matches English, optional noun branch preserved. |  |
| `patternTaskCountFound` | zh-Hant | K | Matches English; both noun branches kept. |  |
| `patternTaskCountFound` | de | K | Matches English both branches (with and without noun). |  |
| `patternTaskCountFound` | es | K | Matches English; both noun and no-noun branches preserved. |  |
| `patternTaskCountFound` | vi | K | Matches English; both noun branches preserved. |  |
| `patternTaskDataPartial` | ko | K | Matches English; no live producer, counts are bare in English too. |  |
| `patternTaskDataPartial` | ja | R | No production code sets dataState partial (tests only) and English counts lack a noun; ja matches English. |  |
| `patternTaskDataPartial` | cn | K | Matches English; no live producer. English has bare counts without nouns. |  |
| `patternTaskDataPartial` | zh-Hant | K | Matches English; no live producer, bare counts mirror English. |  |
| `patternTaskDataPartial` | de | R | No live producer (tests only) and English counts lack a noun; de mirrors English. Neighbor patternTaskDataSame is du. |  |
| `patternTaskDataPartial` | es | K | Matches English; no live producer sets partial state, so no behavior to check. |  |
| `patternTaskDataPartial` | vi | K | Matches English; no live producer, unit 'mục' is a reasonable generic. |  |
| `patternTaskFileOf` | ko | K | Natural Korean ordinal form with both interpolations; matches English. |  |
| `patternTaskFileOf` | ja | K | 'ファイル 2 / 5' is a conventional compact position label matching English. |  |
| `patternTaskFileOf` | cn | K | Natural Chinese position phrase, matches English. |  |
| `patternTaskFileOf` | zh-Hant | K | Natural position phrasing, matches English. |  |
| `patternTaskFileOf` | de | K | Matches English 'File i of n'. |  |
| `patternTaskFileOf` | es | K | Matches English position label. |  |
| `patternTaskFileOf` | vi | K | Matches English position phrase; '/' form consistent with Bước. |  |
| `patternTaskSkippedTitle` | ko | K | Matches English count label. |  |
| `patternTaskSkippedTitle` | ja | K | Matches English count of left-out items. |  |
| `patternTaskSkippedTitle` | cn | K | Matches English count of left-out items. |  |
| `patternTaskSkippedTitle` | zh-Hant | K | Matches English; 項 consistent with sibling skipped strings. |  |
| `patternTaskSkippedTitle` | de | K | Matches English; count form works for any n. |  |
| `patternTaskSkippedTitle` | es | A | Plural form broken: skipped count 1 renders '1 omitidos'. Singular branch added. | (count) => &#96;${count} omitidos&#96; -> (count: number) => count === 1 ? &#96;1 omitido&#96; : &#96;${count} omitidos&#96; |
| `patternTaskSkippedTitle` | vi | K | Matches English; consistent with pluginImportSkipped wording. |  |
| `patternTaskStepOf` | ko | K | Natural Korean step form; matches English. |  |
| `patternTaskStepOf` | ja | K | Conventional position label matching English. |  |
| `patternTaskStepOf` | cn | K | Natural Chinese step phrase, matches English. |  |
| `patternTaskStepOf` | zh-Hant | K | Matches English. |  |
| `patternTaskStepOf` | de | K | Matches English 'Step i of n'. |  |
| `patternTaskStepOf` | es | K | Matches English position label. |  |
| `patternTaskStepOf` | vi | K | Matches English; consistent with FileOf. |  |
| `patternTaskToastMore` | ko | K | Language-neutral +N, identical to English. |  |
| `patternTaskToastMore` | ja | K | Bare +N overflow label, identical in all locales. |  |
| `patternTaskToastMore` | cn | K | Symbolic +N, language-neutral. |  |
| `patternTaskToastMore` | zh-Hant | K | Symbolic +N, same in all locales. |  |
| `patternTaskToastMore` | de | K | Symbol-only +N, identical in all locales. |  |
| `patternTaskToastMore` | es | K | Bare +N overflow label, language-neutral. |  |
| `patternTaskToastMore` | vi | K | Language-neutral +N. |  |
| `patternTaskToastMoreLabel` | ko | K | Matches English aria label; task term consistent. |  |
| `patternTaskToastMoreLabel` | ja | K | Accurate aria label for expanding N hidden task toasts. |  |
| `patternTaskToastMoreLabel` | cn | K | Matches English; 任务 is the locale's term for tasks. |  |
| `patternTaskToastMoreLabel` | zh-Hant | K | Matches English; 工作 agrees with patternTaskToastsLabel in the same toast stack. |  |
| `patternTaskToastMoreLabel` | de | A | Plural form broken: count can be 1 (tested), rendering '1 weitere Aufgaben'. Singular branch added. | (count) => &#96;${count} weitere Au... -> (count: number) => count === 1 ? &#96;1 weitere Aufgabe anzeigen&#96; : &#96;${count} weitere Au... |
| `patternTaskToastMoreLabel` | es | A | Plural form broken for count 1 ('Mostrar 1 tareas más'); count is a live hidden-task count that can be 1. | (count) => &#96;Mostrar ${count} tareas más&#96; -> (count: number) => count === 1 ? &#96;Mostrar 1 tarea más&#96; : &#96;Mostrar ${count} tareas más&#96; |
| `patternTaskToastMoreLabel` | vi | K | Matches English; 'tác vụ' is the task term used in this area. |  |
| `personaListEmptyNotice` | ko | K | Matches English; states only what the app knows, 페르소나 term consistent. |  |
| `personaListEmptyNotice` | ja | K | Matches English; states only what the app knows (added and selected a persona). |  |
| `personaListEmptyNotice` | cn | K | Matches English; 人设 matches locale term, claims only what the app knows. |  |
| `personaListEmptyNotice` | zh-Hant | K | Matches English; 人設 is the file's established term. |  |
| `personaListEmptyNotice` | de | K | Matches English, claims only what the app did; Sie consistent. |  |
| `personaListEmptyNotice` | es | K | Matches English; states only what the app did; tú register consistent. |  |
| `personaListEmptyNotice` | vi | K | Matches English; states only what the app knows; persona term consistent across the three notices. |  |
| `personaSelectionMissingNotice` | ko | K | Matches English; no unguaranteed cause claim. |  |
| `personaSelectionMissingNotice` | ja | K | Matches English, lists the same sources for the added persona. |  |
| `personaSelectionMissingNotice` | cn | K | Matches English and lists the same copied fields; consistent terms. |  |
| `personaSelectionMissingNotice` | zh-Hant | K | Matches English, lists all four sources and the added-and-selected outcome. |  |
| `personaSelectionMissingNotice` | de | K | Matches English; lists the four copied fields; Sie consistent. |  |
| `personaSelectionMissingNotice` | es | K | Matches English and lists the sources used for the added persona. |  |
| `personaSelectionMissingNotice` | vi | K | Matches English; all four sources listed, no unguaranteed cause. |  |
| `personasRepairedNotice` | ko | K | Matches English incl. hedged plugin cause; Korean needs no plural branch. |  |
| `personasRepairedNotice` | ja | K | Matches English count and hedged plugin cause ('可能性があります'). |  |
| `personasRepairedNotice` | cn | K | Matches English, hedged cause preserved; Chinese needs no plural branch. |  |
| `personasRepairedNotice` | zh-Hant | K | Matches English, keeps hedged cause ('可能'). |  |
| `personasRepairedNotice` | de | K | Plural handled, hedged cause ('Möglicherweise') preserved. |  |
| `personasRepairedNotice` | es | K | Plural and gender agreement handled; hedged cause 'Puede que' preserved. |  |
| `personasRepairedNotice` | vi | K | Matches English; hedged cause preserved; vi needs no plural form. |  |
| `playground.embeddingSharedSettingsNote` | ko | A | New English names the two shared fields; labels follow ko proxyAPIKey '키/패스워드' and requestModel '요청 모델'. | 이 두 항목은 장기기억 설정입니다. 여기서 수정하면 채팅의 장기기억 설정도 함께 바뀝니다. -> 키/패스워드와 요청 모델 항목은 장기기억 설정입니다. 여기서 수정하면 채팅의 장기기억 설정도 함께 바뀝니다. |
| `playground.embeddingSharedSettingsNote` | ja | A | English changed: names the two shared fields; labels use locale proxyAPIKey and requestModel terms, メモリ設定 kept. | この2つの項目はメモリ設定です。ここで編集すると、チャットのメモリ設定も変更されます。 -> 「キー/パスワード」と「リクエストモデル」の項目はメモリ設定です。ここで編集すると、チャットのメモリ設定も変更されます。 |
| `playground.embeddingSharedSettingsNote` | cn | A | New English names the two shared fields; labels use cn 代理密钥/密码 and 请求模型. | 这两个字段是您的长期记忆设置。在此处修改也会同时更改聊天的长期记忆设置。 -> 代理密钥/密码和请求模型字段是您的长期记忆设置。在此处修改也会同时更改聊天的长期记忆设置。 |
| `playground.embeddingSharedSettingsNote` | zh-Hant | A | New English names the two shared fields; labels match proxyAPIKey and playground.requestModel in zh-Hant. | 這兩個欄位是您的長期記憶設定。在此處修改也會同時變更聊天的長期記憶設定。 -> 「金鑰／密碼」和「請求模型」欄位是您的長期記憶設定。在此處修改也會同時變更聊天的長期記憶設定。 |
| `playground.embeddingSharedSettingsNote` | de | A | English changed to name Key/Password and Request model fields; terms match de labels Schlüssel/Passwort and Anfragemodell. | Diese beiden Felder sind Ihre Einstellungen ... -> Die Felder Schlüssel/Passwort und Anfragemodell sind Ihre Einstellungen ... |
| `playground.embeddingSharedSettingsNote` | es | A | New English names the two fields; labels match es proxyAPIKey and playground.requestModel. | Estos dos campos son tu configuración de ... -> Los campos Clave/Contraseña del Proxy y Modelo de la solicitud son tu configuración de ... |
| `playground.embeddingSharedSettingsNote` | vi | A | New English names the two shared fields; labels match vi proxyAPIKey 'Khóa/Mật khẩu' and playground.requestModel 'Mô hình yêu cầu'. | Hai trường này là cài đặt bộ nhớ dài hạ... -> Các trường Khóa/Mật khẩu và Mô hình yêu cầu là cài đặt bộ nhớ dài hạ... |
| `playground.noWebGpuSlower` | ko | K | Matches English hedged claim; 변환 matches ko transcribingLocal term. |  |
| `playground.noWebGpuSlower` | ja | K | Matches English hedged 'may be slower'; no unguaranteed claim. |  |
| `playground.noWebGpuSlower` | cn | K | Matches English, hedged 'may be slower' preserved. |  |
| `playground.noWebGpuSlower` | zh-Hant | K | Matches English; hedged 'may be slower'. |  |
| `playground.noWebGpuSlower` | de | K | Hedged 'kann', matches English; Sie consistent. |  |
| `playground.noWebGpuSlower` | es | K | Matches English hedged 'may be slower'; terms 'sistema operativo' and 'admite' are the preferred ones. |  |
| `playground.noWebGpuSlower` | vi | K | Matches English; 'phiên âm' correct for transcription; hedged 'có thể'. |  |
| `playground.toolExecuted` | ko | K | Matches English; placeholders and json fence intact. |  |
| `playground.toolExecuted` | ja | K | Reports only that the call ran; markdown and placeholders preserved. |  |
| `playground.toolExecuted` | cn | K | Matches English, markdown fence and placeholders intact. |  |
| `playground.toolExecuted` | zh-Hant | K | Matches English; placeholders and code fence intact. |  |
| `playground.toolExecuted` | de | K | Matches English, placeholders and code fence intact. |  |
| `playground.toolExecuted` | es | K | Matches English, placeholders and markdown fence intact. |  |
| `playground.toolExecuted` | vi | K | Matches English; placeholders and json fence intact. |  |
| `pluginBatchMore` | ko | K | Matches English overflow line. |  |
| `pluginBatchMore` | ja | K | Matches English overflow line with exact count. |  |
| `pluginBatchMore` | cn | K | Matches English overflow line with exact count. |  |
| `pluginBatchMore` | zh-Hant | K | Matches English overflow line. |  |
| `pluginBatchMore` | de | K | Matches English overflow line. |  |
| `pluginBatchMore` | es | K | Matches English overflow line. |  |
| `pluginBatchMore` | vi | K | Matches English overflow line. |  |
| `pluginBatchReview` | ko | K | Matches English consequences (enabled install, settings kept, failed not installed); structure and newlines intact. |  |
| `pluginBatchReview` | ja | K | All consequences preserved (enabled install, settings kept, failures not installed); 「はい」 matches the confirm button label. |  |
| `pluginBatchReview` | cn | K | Matches English on install, update, kept settings and failed files; structure and escapes intact. |  |
| `pluginBatchReview` | zh-Hant | K | Keeps every consequence: enabled install, updates keep settings, failed not installed; structure intact. |  |
| `pluginBatchReview` | de | K | All consequences (enabled install, settings kept, failed not installed) and section structure preserved. |  |
| `pluginBatchReview` | es | K | Matches English incl. installs enabled, settings kept, failed files not installed; concatenation intact. |  |
| `pluginBatchReview` | vi | K | Matches English incl. enabled install, settings kept, failed not installed; sections and escapes intact. |  |
| `pluginIdlessCopyNotice` | ko | K | Matches English incl. what does not carry over and hedge; particles use (이)가 form consistently. |  |
| `pluginIdlessCopyNotice` | ja | K | Matches English including carry-over loss and hedged last sentence; structure intact. |  |
| `pluginIdlessCopyNotice` | cn | K | Faithful to English including hedge and carry-over consequences; interpolations intact. |  |
| `pluginIdlessCopyNotice` | zh-Hant | K | Faithful, keeps what is lost on copy and the hedge; interpolations intact. |  |
| `pluginIdlessCopyNotice` | de | K | Matches English, hedged last sentence and plural tail kept. |  |
| `pluginIdlessCopyNotice` | es | K | Matches English incl. what does not carry over and hedged last sentence. |  |
| `pluginIdlessCopyNotice` | vi | K | Matches English; interpolations and hedged last sentence preserved. |  |
| `pluginImportFoldersNotCreated` | ko | K | Matches English reason and count. |  |
| `pluginImportFoldersNotCreated` | ja | K | Matches English reason and count. |  |
| `pluginImportFoldersNotCreated` | cn | A | '已丢失' says assets were lost; English 'missing' and the app only know they are absent from the pool. Use 缺失. | (n) => &#96;有 ${n} 个文件夹未创建，因为其素材已在文件夹中或已丢失。&#96; -> (n: number) => &#96;有 ${n} 个文件夹未创建，因为其素材已在文件夹中或缺失。&#96; |
| `pluginImportFoldersNotCreated` | zh-Hant | A | Overclaim: app only knows assets are missing from the pool; 已遺失 says lost. Sibling pluginImportReasonAssetMissing uses 找不到素材. | (n) => &#96;有 ${n} 個資料夾未建立，因為其素材已在資料夾中或已遺失。&#96; -> (n: number) => &#96;有 ${n} 個資料夾未建立，因為其素材已在資料夾中或找不到。&#96; |
| `pluginImportFoldersNotCreated` | de | K | Singular and plural branches match English reason. |  |
| `pluginImportFoldersNotCreated` | es | A | Untranslated English 'assets'; es import and Studio strings use 'recursos' for assets. | (n) => n === 1 ? "No se creó 1 carpeta porque sus assets ya están en carpetas o no existen." : &#96;No se crearon ${n} carpetas porque sus assets ya están en carpetas o ... -> (n: number) => n === 1 ? "No se creó 1 carpeta porque sus recursos ya están en carpetas o no existen." : &#96;No se crearon ${n} carpetas porque sus recursos ya están en...... |
| `pluginImportFoldersNotCreated` | vi | K | Matches English; vi needs no plural branch; 'tài nguyên' consistent with assets term. |  |
| `pluginImportImported` | ko | K | Matches English; uses maintainer term 임포트. |  |
| `pluginImportImported` | ja | K | Matches English counts; ja needs no plural. |  |
| `pluginImportImported` | cn | K | Matches English counts and kinds; locale terms consistent. |  |
| `pluginImportImported` | zh-Hant | K | Matches English; counts of confirmed writes. |  |
| `pluginImportImported` | de | K | Counts and plural forms correct; terms match sibling keys. |  |
| `pluginImportImported` | es | K | Matches English with plural handling; verb agreement acceptable. |  |
| `pluginImportImported` | vi | K | Matches English; 'nhập' is the import term used in the plugin import strings. |  |
| `pluginImportInUse` | ko | K | Matches English meaning, terse list-line style. |  |
| `pluginImportInUse` | ja | K | Matches English; names list preserved. |  |
| `pluginImportInUse` | cn | K | Matches English, correct cause and names. |  |
| `pluginImportInUse` | zh-Hant | K | Matches English. |  |
| `pluginImportInUse` | de | K | Matches English reason and name list. |  |
| `pluginImportInUse` | es | K | Matches English; consistent with pluginImportModules wording. |  |
| `pluginImportInUse` | vi | K | Matches English; term 'tải' consistent with the Modules line. |  |
| `pluginImportKept` | ko | K | Matches English; 기존 값 conveys the kept own value. |  |
| `pluginImportKept` | ja | K | Matches English; 'items' generic as in English. |  |
| `pluginImportKept` | cn | K | Matches English, no plural needed. |  |
| `pluginImportKept` | zh-Hant | K | Matches English. |  |
| `pluginImportKept` | de | K | Matches English; plural correct. |  |
| `pluginImportKept` | es | K | Matches English with correct plural. |  |
| `pluginImportKept` | vi | K | Matches English, no unguaranteed claim. |  |
| `pluginImportModules` | ko | K | Matches English counts for unloaded and stayed loaded. |  |
| `pluginImportModules` | ja | K | Matches English unloaded and stayed-loaded counts. |  |
| `pluginImportModules` | cn | K | Matches English counts of unloaded and stayed loaded modules. |  |
| `pluginImportModules` | zh-Hant | K | Matches English counts. |  |
| `pluginImportModules` | de | K | Matches English counts. |  |
| `pluginImportModules` | es | K | Matches English counts line. |  |
| `pluginImportModules` | vi | K | Matches English counts; terms consistent with InUse. |  |
| `pluginImportMoreNames` | ko | K | Matches English tail. |  |
| `pluginImportMoreNames` | ja | K | Matches English tail appended to a comma-joined list. |  |
| `pluginImportMoreNames` | cn | K | Matches English tail with exact count; works after ', ' joiner. |  |
| `pluginImportMoreNames` | zh-Hant | K | Matches English tail. |  |
| `pluginImportMoreNames` | de | K | Matches English tail. |  |
| `pluginImportMoreNames` | es | K | Matches English tail. |  |
| `pluginImportMoreNames` | vi | K | Matches English tail; fits leading-comma join. |  |
| `pluginImportNotReached` | ko | K | Matches English; follows the stop-reason line and keeps the rerun remedy. |  |
| `pluginImportNotReached` | ja | K | Matches English, keeps the rerun remedy. |  |
| `pluginImportNotReached` | cn | K | Matches English, keeps the rerun remedy. |  |
| `pluginImportNotReached` | zh-Hant | K | Matches English, keeps rerun remedy. |  |
| `pluginImportNotReached` | de | R | Uses du ('Führe'), but the whole pluginImport block is du throughout; block-level register decision, not a single-string fix. |  |
| `pluginImportNotReached` | es | K | Matches English incl. rerun remedy; unit ambiguity is in English. |  |
| `pluginImportNotReached` | vi | K | Matches English, remedy kept. |  |
| `pluginImportOfferAssetGod` | ko | K | Matches English offer text. |  |
| `pluginImportOfferAssetGod` | ja | K | Matches English offer text; term アセット consistent. |  |
| `pluginImportOfferAssetGod` | cn | K | Matches English; AssetGod name preserved. |  |
| `pluginImportOfferAssetGod` | zh-Hant | K | Matches English. |  |
| `pluginImportOfferAssetGod` | de | K | Matches English, sibling offer string consistent. |  |
| `pluginImportOfferAssetGod` | es | A | Untranslated English 'assets'; es import and Studio strings use 'recursos'. | AssetGod tiene carpetas para estos assets. -> AssetGod tiene carpetas para estos recursos. |
| `pluginImportOfferAssetGod` | vi | K | Matches English; AssetGod name unchanged. |  |
| `pluginImportOfferDoneCmv5` | ko | K | Matches English; uses 임포트. |  |
| `pluginImportOfferDoneCmv5` | ja | K | Matches English counts of confirmed writes. |  |
| `pluginImportOfferDoneCmv5` | cn | K | Matches English counts of imported memos and thumbnails. |  |
| `pluginImportOfferDoneCmv5` | zh-Hant | K | Matches English. |  |
| `pluginImportOfferDoneCmv5` | de | K | Plural forms correct; matches English. |  |
| `pluginImportOfferDoneCmv5` | es | K | Matches English with plural handling. |  |
| `pluginImportOfferDoneCmv5` | vi | K | Matches English. |  |
| `pluginImportOfferDoneFolders` | ko | K | Matches English; 를 particle correct since both parts end in 개; expressions intact. |  |
| `pluginImportOfferDoneFolders` | ja | K | Matches English; joined list handles folder-only, thumbnail-only and both. |  |
| `pluginImportOfferDoneFolders` | cn | K | Matches English; conditional parts and joiner preserved. |  |
| `pluginImportOfferDoneFolders` | zh-Hant | K | Matches English; join logic intact. |  |
| `pluginImportOfferDoneFolders` | de | K | Joins parts correctly; 'Ordner' invariant, thumbnail plural right. |  |
| `pluginImportOfferDoneFolders` | es | K | Matches English; verb number follows total count, join logic intact. |  |
| `pluginImportOfferDoneFolders` | vi | K | Matches English; list-join logic preserved. |  |
| `pluginImportProgress` | ko | K | Matches English progress text. |  |
| `pluginImportProgress` | ja | K | Matches English done-of-total progress text. |  |
| `pluginImportProgress` | cn | K | Matches English progress text. |  |
| `pluginImportProgress` | zh-Hant | K | Matches English. |  |
| `pluginImportProgress` | de | K | Matches English progress text. |  |
| `pluginImportProgress` | es | K | Matches English progress text. |  |
| `pluginImportProgress` | vi | K | Matches English progress text. |  |
| `pluginImportShortened` | ko | K | Matches English; 2,000자 as in source. |  |
| `pluginImportShortened` | ja | K | Matches English count and 2,000 limit. |  |
| `pluginImportShortened` | cn | K | Matches English limit and outcome. |  |
| `pluginImportShortened` | zh-Hant | K | Matches English limit and outcome. |  |
| `pluginImportShortened` | de | K | Matches English; plural verb handled; German thousands separator. |  |
| `pluginImportShortened` | es | K | Matches English; plural handled; 2.000 uses es number format. |  |
| `pluginImportShortened` | vi | K | Matches English; 2.000 uses vi thousands separator. |  |
| `pluginImportSkipped` | ko | K | Matches English label. |  |
| `pluginImportSkipped` | ja | K | Short label preceding reason list; matches English. |  |
| `pluginImportSkipped` | cn | K | Matches English label for skipped list. |  |
| `pluginImportSkipped` | zh-Hant | K | Matches English. |  |
| `pluginImportSkipped` | de | K | Matches English label. |  |
| `pluginImportSkipped` | es | K | Matches English list prefix. |  |
| `pluginImportSkipped` | vi | K | Matches English; consistent with other skipped strings. |  |
| `pluginImportTryAgain` | ko | K | Matches English remedy line. |  |
| `pluginImportTryAgain` | ja | K | Matches English remedy; polite register consistent. |  |
| `pluginImportTryAgain` | cn | K | 请 before a bare remedy is standard register; matches English. |  |
| `pluginImportTryAgain` | zh-Hant | K | Matches English; 請 before imperative is standard. |  |
| `pluginImportTryAgain` | de | K | Matches English; register-neutral infinitive. |  |
| `pluginImportTryAgain` | es | K | Matches English remedy; tú register consistent. |  |
| `pluginImportTryAgain` | vi | K | Matches English; 'Hãy' remedy register consistent with other vi strings. |  |
| `pluginSettingsFile.badFile` | ko | K | Matches English; lists the three possible causes without claiming one. |  |
| `pluginSettingsFile.badFile` | ja | K | Matches English including all three causes; no unguaranteed claim. |  |
| `pluginSettingsFile.badFile` | cn | K | Matches English, covers all causes without extra claim. |  |
| `pluginSettingsFile.badFile` | zh-Hant | K | Matches English; 或是 chain covers the three causes without extra claims. |  |
| `pluginSettingsFile.badFile` | de | K | Matches English, no unguaranteed claim; register neutral. |  |
| `pluginSettingsFile.badFile` | es | K | Matches English, three causes preserved, no unguaranteed claim. |  |
| `pluginSettingsFile.badFile` | vi | K | Matches English; three causes stated as alternatives, no unguaranteed claim. |  |
| `popularityLevelDesc` | ko | A | Ko drops the 3.7 popularity ~ 1 download estimate and the downloads cause present in English (meaning mismatch). | 인기도는 이 캐릭터가 얼마나 인기 있는지를 나타냅니다. 여러가지 요소가 영향을 미칩니다. -> 인기도는 다운로드 수 등에 따라 올라갑니다. 대략 인기도 3.7은 다운로드 1회에 해당합니다. |
| `popularityLevelDesc` | ja | K | Matches English meaning and numbers; ja is correct and the English typo does not carry over. |  |
| `popularityLevelDesc` | cn | K | Matches English meaning; English 'about 1 downloads' typo does not carry into cn. |  |
| `popularityLevelDesc` | zh-Hant | A | Current text drops the 3.7 popularity ≈ 1 download estimate present in English and lacks a final period. | 人氣會隨下載次數等方式增加 -> 人氣會隨下載次數等因素增加。作為估算，3.7 人氣約等於 1 次下載。 |
| `popularityLevelDesc` | de | K | German matches meaning and is grammatical; English 'downloads' typo does not carry over. |  |
| `popularityLevelDesc` | es | K | Correct and grammatical singular 'descarga'; English typo does not carry over. |  |
| `popularityLevelDesc` | vi | A | Second sentence starts lowercase 'để'; sentence case fix only, meaning unchanged. | Mức độ phổ biến tăng theo số lượt tải xuống, v.v. để ước tính, mức độ phổ biến 3.7 là khoảng 1 lượt tải xuống. -> Mức độ phổ biến tăng theo số lượt tải xuống, v.v. Để ước tính, mức độ phổ biến 3.7 là khoảng 1 lượt tải xuống. |
| `presetBundleCount` | ko | K | Matches English; counter 개 needs no plural branch. |  |
| `presetBundleCount` | ja | K | Interpolation intact, no plural issue in ja, counts rows in file as English does. |  |
| `presetBundleCount` | cn | K | Count interpolation intact; Chinese needs no singular branch; term 预设 matches locale. |  |
| `presetBundleCount` | zh-Hant | K | Count interpolation intact; Chinese has no plural; 預設集 is the locale term. |  |
| `presetBundleCount` | de | K | Singular/plural branches match English; neutral register. |  |
| `presetBundleCount` | es | K | Singular and plural branches match English; count interpolation intact. |  |
| `presetBundleCount` | vi | K | Vietnamese has no plural; term 'bộ cài đặt sẵn' matches presetBundleTitle and neighbours. |  |
| `presetKeepLocalNote` | ko | K | Matches English, consistent register. |  |
| `presetKeepLocalNote` | ja | K | Matches English; 端末 is used in ja.ts alongside デバイス, so no term conflict. |  |
| `presetKeepLocalNote` | cn | K | Matches English; terms 还原点/预设 consistent with neighbouring preset keys. |  |
| `presetKeepLocalNote` | zh-Hant | K | Matches English; terms 還原點 and 預設集 consistent with neighbours. |  |
| `presetKeepLocalNote` | de | K | Matches English; terms Wiederherstellungspunkte and Presets consistent with neighbours. |  |
| `presetKeepLocalNote` | es | K | Matches English storage-policy statement; register tuteo consistent. |  |
| `presetKeepLocalNote` | vi | K | Matches English; 'preset' term matches neighbouring presetTrash* strings. |  |
| `presetLockHelp` | ko | K | Faithful to English; no unguaranteed claim. |  |
| `presetLockHelp` | ja | K | Faithful to English, consistent プリセット/ロック terms. |  |
| `presetLockHelp` | cn | K | Matches English; comma punctuation is no named rule and the whole lock block plus other newer cn strings use ASCII. |  |
| `presetLockHelp` | zh-Hant | A | Bare 預設 reads as 'default'; neighbouring preset strings use 預設集. Also ASCII comma replaced by full-width, as in sibling strings. | 已鎖定的群組在切換預設時會保留目前的值,各預設本身儲存的該值維持不變。 -> 已鎖定的群組在切換預設集時會保留目前的值，各預設集本身儲存的該值維持不變。 |
| `presetLockHelp` | de | K | Faithful to English, impersonal, no register issue. |  |
| `presetLockHelp` | es | K | Faithful to English, both clauses preserved. |  |
| `presetLockHelp` | vi | K | Matches English, consistent with lock labels and notes. |  |
| `presetLockKept` | ko | K | Matches English; interpolation intact. |  |
| `presetLockKept` | ja | K | Matches English; ASCII colon after CJK is common across newer ja strings (about 170 cases), so punctuation is taste only. |  |
| `presetLockKept` | cn | K | Faithful to English; the 'kept' wording is true of the locked value; ASCII colon matches many newer cn strings, taste only. |  |
| `presetLockKept` | zh-Hant | K | Punctuation-only edit; no named rule, sibling lock strings and other newer zh-Hant strings use ASCII colon. Taste. |  |
| `presetLockKept` | de | K | Matches English; locked group labels are listed, wording acceptable. |  |
| `presetLockKept` | es | K | Mirrors English and other locales; singular wording is a shared English issue, not a locale error. |  |
| `presetLockKept` | vi | K | Matches English; interpolation intact; same overclaim as source, not a vi defect. |  |
| `presetLockNoteActive` | ko | K | Matches English meaning and register. |  |
| `presetLockNoteActive` | ja | K | Matches English and behavior; ASCII colon is a widespread pattern in newer ja strings, taste only. |  |
| `presetLockNoteActive` | cn | K | Matches English and call-site guarantee; ASCII colon and comma are taste only. |  |
| `presetLockNoteActive` | zh-Hant | A | Bare 預設 ambiguous with 'default'; use 預設集 as elsewhere, and full-width punctuation. | 已鎖定:切換預設時會保留此值,在此處的修改會改變該值。 -> 已鎖定：切換預設集時會保留此值，在此處的修改會改變該值。 |
| `presetLockNoteActive` | de | K | Matches English, impersonal. |  |
| `presetLockNoteActive` | es | K | Matches English meaning, both effects preserved. |  |
| `presetLockNoteActive` | vi | K | Matches English meaning and guarantee about edits. |  |
| `presetLockNoteInactive` | ko | K | Matches English, including stored-but-unused distinction. |  |
| `presetLockNoteInactive` | ja | K | Matches English and call site; ASCII colon is taste-only, no named rule applies. |  |
| `presetLockNoteInactive` | cn | K | Matches English and call-site guarantee; ASCII punctuation is taste only. |  |
| `presetLockNoteInactive` | zh-Hant | A | Bare 預設 ambiguous with 'default'; use 預設集 as elsewhere, and full-width punctuation. | 已鎖定:此預設保留自己的值,但鎖定期間不會使用。切換至該預設時會保留目前的值。 -> 已鎖定：此預設集保留自己的值，但鎖定期間不會使用。切換至該預設集時會保留目前的值。 |
| `presetLockNoteInactive` | de | K | Matches English meaning including the unused-while-locked consequence. |  |
| `presetLockNoteInactive` | es | K | Matches English: value kept, unused while locked, switching keeps current value. |  |
| `presetLockNoteInactive` | vi | K | Matches English; stored-but-unused distinction preserved. |  |
| `presetTrashInList` | ko | K | Matches English; effective. |  |
| `presetTrashInList` | ja | K | Matches English, consistent プリセット term. |  |
| `presetTrashInList` | cn | K | Matches English; 你 consistent with neighbouring preset notices. |  |
| `presetTrashInList` | zh-Hant | K | Matches English; no 您 in this preset-keep flow, so 你 stays. |  |
| `presetTrashInList` | de | R | du (deiner) in a Sie-dominant file, but not on the maintainer-approved du-to-Sie list; the impersonal rewrite is proposed, not applied. | proposed (not applied): Dieses Preset ist bereits in der Preset-Liste. |
| `presetTrashInList` | es | K | Matches English; tuteo consistent with neighbours. |  |
| `presetTrashInList` | vi | K | Matches English, term consistent with sibling presetTrash* notices. |  |
| `realmDesc` | ko | A | Ko omits 'upstream RisuAI' and content sharing, which sibling risuMDesc/risupresetDesc state; mismatches English meaning. | RisuRealm은 다양한 캐릭터를 공유하고, 다른 사용자의 캐릭터를 사용할 수 있는 플랫폼입니다. -> RisuRealm은 업스트림 RisuAI의 콘텐츠 공유 플랫폼입니다. 내 캐릭터를 다른 사용자와 공유할 수 있습니다. |
| `realmDesc` | ja | K | Matches English; アップストリーム used consistently across ja descriptions. |  |
| `realmDesc` | cn | K | Matches English; 你 consistent with nearby cn strings. |  |
| `realmDesc` | zh-Hant | K | Matches English; 您 consistent within the export dialog notes. |  |
| `realmDesc` | de | A | English says 'your characters' (plural); German has singular 'Ihren Charakter', dropping the plural meaning. | ...t RisuAI. Sie können Ihren Charakter mit anderen Benutzern te... -> ...t RisuAI. Sie können Ihre Charaktere mit anderen Benutzern te... |
| `realmDesc` | es | A | Plural mismatch: English 'your characters', es singular; align count with English, same fix as de. | ...ream. Puedes compartir tu personaje con otros usuarios. -> ...ream. Puedes compartir tus personajes con otros usuarios. |
| `realmDesc` | vi | K | Matches English; 'thượng nguồn' for upstream consistent with sibling format descriptions. |  |
| `restoreAssetUploadStopped` | ko | K | Faithful to English, keeps the partial-write and database-unchanged distinctions. |  |
| `restoreAssetUploadStopped` | ja | K | Keeps both causes, partial-write caveat and unchanged-database distinction; matches English. |  |
| `restoreAssetUploadStopped` | cn | K | Matches English, keeps partial-write and database-unchanged distinctions; term 资源文件 consistent. |  |
| `restoreAssetUploadStopped` | zh-Hant | K | Keeps both causes, partial-write caveat and unchanged database; no unguaranteed claim. |  |
| `restoreAssetUploadStopped` | de | K | Keeps both causes, partial-write and database-unchanged distinctions; Kaltlager is the file's established term. |  |
| `restoreAssetUploadStopped` | es | K | Keeps both causes, partial-write caveat and unchanged database; matches English. |  |
| `restoreAssetUploadStopped` | vi | K | Keeps partial-completion and database-unchanged distinctions; interpolation intact. |  |
| `restoreAssetsSkipped` | ko | K | Matches English; interpolations and newlines intact. |  |
| `restoreAssetsSkipped` | ja | K | Matches English; interpolations and name-list structure preserved; scoped to named files. |  |
| `restoreAssetsSkipped` | cn | K | Matches English, interpolations and newlines intact. |  |
| `restoreAssetsSkipped` | zh-Hant | K | Matches English; count, names list and more-count interpolations intact. |  |
| `restoreAssetsSkipped` | de | K | Matches English incl. '(en)' pattern, names list and more-count; interpolations intact. |  |
| `restoreAssetsSkipped` | es | K | Matches English; count, names list and overflow tail preserved. |  |
| `restoreAssetsSkipped` | vi | K | Matches English, count and overflow interpolations exact, no plural issue in Vietnamese. |  |
| `restoreInlaysDeviceFull` | ko | K | Matches English incl. remedy and cause; interpolations intact. |  |
| `restoreInlaysDeviceFull` | ja | K | Keeps cause, missing display and retry remedy; interpolations intact; デバイス is used elsewhere in ja. |  |
| `restoreInlaysDeviceFull` | cn | K | Matches English incl. remedy; 内嵌文件 consistent across backup/restore notices. |  |
| `restoreInlaysDeviceFull` | zh-Hant | K | Matches English including cause and retry remedy; interpolations intact. |  |
| `restoreInlaysDeviceFull` | de | K | Singular/plural agreement correct; cause and remedy preserved. |  |
| `restoreInlaysDeviceFull` | es | K | Matches English including cause and retry remedy; singular/plural branches correct. |  |
| `restoreInlaysDeviceFull` | vi | K | Keeps cause, remedy and committed-restore distinction; interpolations exact. |  |
| `restoreInlaysInvalid` | ko | K | Matches English; cause preserved. |  |
| `restoreInlaysInvalid` | ja | K | Matches English meaning and structure; interpolations intact. |  |
| `restoreInlaysInvalid` | cn | K | Matches English; interpolations intact. |  |
| `restoreInlaysInvalid` | zh-Hant | K | Matches English; incomplete-or-damaged cause preserved. |  |
| `restoreInlaysInvalid` | de | K | Singular/plural agreement correct; cause preserved. |  |
| `restoreInlaysInvalid` | es | K | Matches English; 'cuya/cuyas' agrees with entrada(s) in both forms. |  |
| `restoreInlaysInvalid` | vi | K | Matches English; interpolations exact. |  |
| `restoreInlaysNotStored` | ko | K | Matches English; no extra cause claimed. |  |
| `restoreInlaysNotStored` | ja | K | Matches English; cause stated no more strongly than the app knows. |  |
| `restoreInlaysNotStored` | cn | K | Matches English; no extra cause claimed. |  |
| `restoreInlaysNotStored` | zh-Hant | K | Matches English; cause stays generic 'could not store'. |  |
| `restoreInlaysNotStored` | de | K | Matches English; plural agreement correct. |  |
| `restoreInlaysNotStored` | es | K | Matches English; unknown cause not overclaimed. |  |
| `restoreInlaysNotStored` | vi | K | Matches English; cause stated as unknown 'could not store'. |  |
| `restoreRepairedNotice` | ko | K | Faithful clause-by-clause to English; counters need no plural branch. |  |
| `restoreRepairedNotice` | ja | K | All three clauses and counts preserved with ja separator; interpolation expressions exact. |  |
| `restoreRepairedNotice` | cn | K | Matches English clauses; join('; ') expression must stay exact. |  |
| `restoreRepairedNotice` | zh-Hant | K | All three clauses and counts preserved; join separator and expressions unchanged. |  |
| `restoreRepairedNotice` | de | K | All three clauses and plural agreement preserved; interpolations exact. |  |
| `restoreRepairedNotice` | es | K | Three clauses, plural agreement and join structure match English. |  |
| `restoreRepairedNotice` | vi | K | Matches English clauses, join and counts exact. |  |
| `restoreSavedReloadOrRestart` | ko | K | Matches English; states saved and remedy. |  |
| `restoreSavedReloadOrRestart` | ja | K | Matches English; saved state and remedy both preserved. |  |
| `restoreSavedReloadOrRestart` | cn | K | Matches English; 请 before imperative is standard register. |  |
| `restoreSavedReloadOrRestart` | zh-Hant | K | Matches English; saved state and reload remedy preserved. |  |
| `restoreSavedReloadOrRestart` | de | K | Matches English; Sie register consistent; saved-but-not-reloaded distinction kept. |  |
| `restoreSavedReloadOrRestart` | es | K | Matches English: saved, reload failed, remedy given; tuteo consistent. |  |
| `restoreSavedReloadOrRestart` | vi | K | Matches English; saved-but-not-reloaded state and remedy preserved. |  |
| `risuMDesc` | ko | K | Matches English; uses 업스트림 consistently. |  |
| `risuMDesc` | ja | K | Matches English meaning, terms consistent. |  |
| `risuMDesc` | cn | K | Matches English meaning. |  |
| `risuMDesc` | zh-Hant | K | Matches English; sibling format descriptions also omit final period. |  |
| `risuMDesc` | de | K | Matches English, no unguaranteed claim. |  |
| `risuMDesc` | es | K | Matches English format description. |  |
| `risuMDesc` | vi | K | Matches English; 'mô-đun' and 'thượng nguồn' consistent. |  |
| `risupresetDesc` | ko | A | Ko says the format is for sharing formats; English says designed for upstream RisuAI presets (meaning mismatch). | Risupreset 포맷은 포맷을 공유하기 위한 업스트림 RisuAI 전용 포맷입니다. -> Risupreset 포맷은 업스트림 RisuAI 프리셋을 위해 특별히 설계된 포맷입니다. |
| `risupresetDesc` | ja | K | Matches English meaning, consistent プリセット/アップストリーム terms. |  |
| `risupresetDesc` | cn | A | Wrong term: 默认设置 means defaults, but cn uses 预设 for presets everywhere. | Risupreset 是专为上游 RisuAI 默认设置设计的格式。 -> Risupreset 是专为上游 RisuAI 预设设计的格式。 |
| `risupresetDesc` | zh-Hant | K | Matches English; 預設集 is the locale term. |  |
| `risupresetDesc` | de | K | Gate 2: reverted to the base. The visible labels use Voreinstellung (103 against 42 for Preset in the base), so the first-pass edit moved a... |  |
| `risupresetDesc` | es | K | Matches English format description. |  |
| `risupresetDesc` | vi | K | 'cài đặt trước' is the dominant preset term in the vi core and settings strings. |  |
| `rtbExportAssetsLeftOut` | ko | A | New English says 'could not be included', not 'could not be read'; ko still says 읽을 수 없어. Rest unchanged. | (count, names) => &#96;이미지 또는 파일 에셋 ${count}개를 읽을 수 없어 백업에 포함되지 않았습니다. 이 중 하나를 사용하는 캐릭터에서는 ... -> (count: number, names: string[]) =>         &#96;이미지 또는 파일 에셋 ${count}개를 포함할 수 없어 백업에서 제외되었습니다. 이 중 하나를 사용하는 캐릭터에서는 ... |
| `rtbExportAssetsLeftOut` | ja | A | English changed to 'could not be included'; ja said 'could not be read', overclaiming the cause. Rewritten to match, interpolations kept. | (count, names) => &#96;画像またはファイルのアセット ${count} 件を読み取れなかったため、バックアップに含まれていません。そ... -> (count: number, names: string[]) =>         &#96;画像またはファイルのアセット ${count} 件を含められなかったため、バックアップに含まれていません。そ... |
| `rtbExportAssetsLeftOut` | cn | A | New English says 'could not be included', not 'could not be read'; the cn cause wording must follow it. | (count, names) => &#96;有 ${count} 个图片或文件资源无法读取，因此不在备份中。使用其中任何一个的角色会将其显示... -> (count: number, names: string[]) =>         &#96;有 ${count} 个图片或文件资源无法包含在内，因此不在备份中。使用其中任何一个的角色会将其显示... |
| `rtbExportAssetsLeftOut` | zh-Hant | A | English changed from 'could not be read' to 'could not be included'; locale must follow the new cause wording. | (count, names) => &#96;有 ${count} 個圖片或檔案資源無法讀取，因此不在備份中。使用其中任何一個的角色會將其顯示... -> (count: number, names: string[]) =>         &#96;有 ${count} 個圖片或檔案資源無法納入，因此不在備份中。使用其中任何一個的角色會將其顯示... |
| `rtbExportAssetsLeftOut` | de | A | English changed: 'could not be read' becomes 'could not be included'; de must say 'aufgenommen' instead of 'gelesen'. | (count, names) => &#96;${count === 1 ? '1 Bild- oder Datei-Asset konnte nicht gelesen werden und ist' : &#96;${count} Bild- oder Datei-Assets konnten nicht gelesen werde...... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 Bild- oder Datei-Asset konnte nicht aufgenommen werden und ist' : &#96;${count} Bild- oder Datei-Asse...... |
| `rtbExportAssetsLeftOut` | es | A | English changed from 'could not be read' to 'could not be included'; only the verb pair leer to incluir changes. | (count, names) => &#96;${count === 1 ? '1 archivo de recursos de imagen o archivo no se pudo leer, así que no está' : &#96;${count} archivos de recursos de imagen o arch...... -> (count: number, names: string[]) =>         &#96;${count === 1 ? '1 archivo de recursos de imagen o archivo no se pudo incluir, así que no está' : &#96;${count} archivos...... |
| `rtbExportAssetsLeftOut` | vi | A | English changed from 'could not be read' to 'could not be included'; vi still says cannot be read, so the cause is overclaimed. | (count, names) => &#96;${count} tệp tài nguyên (asset) hình ảnh hoặc tệp không thể đọc được nên không có trong bản s... -> (count: number, names: string[]) =>         &#96;${count} tệp tài nguyên (asset) hình ảnh hoặc tệp không thể đưa vào nên không có trong bản s... |
| `rtbExportConversationsLeftOut` | ko | K | Matches English; damage claim is verified by frame check. |  |
| `rtbExportConversationsLeftOut` | ja | K | Matches English; ユーティリティ/ハイブリッド match the ja mode terms; count shown as given. |  |
| `rtbExportConversationsLeftOut` | cn | K | Matches English; count semantics preserved. |  |
| `rtbExportConversationsLeftOut` | zh-Hant | K | Matches English; count and damaged-unread cause preserved. |  |
| `rtbExportConversationsLeftOut` | de | K | Matches English and the file's 'Dienstprogramm- und Hybrid-Unterhaltungen' term. |  |
| `rtbExportConversationsLeftOut` | es | K | Matches English; singular and plural branches correct. |  |
| `rtbExportConversationsLeftOut` | vi | K | Matches English; damage claim is verified by frame check per tracer. |  |
| `rtbExportProgressAssets` | ko | K | Progress text matches English. |  |
| `rtbExportProgressAssets` | ja | K | Progress text matches English, interpolations intact. |  |
| `rtbExportProgressAssets` | cn | K | Progress text matches English. |  |
| `rtbExportProgressAssets` | zh-Hant | K | Progress text matches English; interpolations intact. |  |
| `rtbExportProgressAssets` | de | K | Matches English progress text. |  |
| `rtbExportProgressAssets` | es | K | Matches English progress text, interpolations intact. |  |
| `rtbExportProgressAssets` | vi | K | Progress text matches English; interpolations exact. |  |
| `rtbExportProgressInlays` | ko | K | Matches English progress text; terms consistent. |  |
| `rtbExportProgressInlays` | ja | K | Matches English progress text; interpolations intact. |  |
| `rtbExportProgressInlays` | cn | K | Matches English; consistent with backupStepInlays wording. |  |
| `rtbExportProgressInlays` | zh-Hant | K | Matches English progress text; interpolations intact. |  |
| `rtbExportProgressInlays` | de | K | Matches English. |  |
| `rtbExportProgressInlays` | es | K | Matches English progress text, interpolations intact. |  |
| `rtbExportProgressInlays` | vi | K | Matches English; progress only. |  |
| `rtbExportProgressUnits` | ko | K | Matches English exactly. English defect: the number counts internal units, not chats or characters; suggest English 'Saving data... (count)... |  |
| `rtbExportProgressUnits` | ja | K | Matches English; progress only. English parenthesized number is a unit count, not chats or characters. |  |
| `rtbExportProgressUnits` | cn | K | Matches English; number-meaning issue lies in English. |  |
| `rtbExportProgressUnits` | zh-Hant | K | Matches English; the count issue originates in the English source. |  |
| `rtbExportProgressUnits` | de | K | Matches English as it stands. |  |
| `rtbExportProgressUnits` | es | K | Matches English; number meaning is an English-side issue. |  |
| `rtbExportProgressUnits` | vi | K | Matches English, no unguaranteed claim in vi itself. English's parenthesized number counts internal units, not chats; flag for English owne... |  |
| `rtbExportSideLeftOut` | ko | K | Matches English; effective. |  |
| `rtbExportSideLeftOut` | ja | K | Matches English; cause 'could not be read' is what the app knows for this path. |  |
| `rtbExportSideLeftOut` | cn | K | Matches English; examples and cause preserved. |  |
| `rtbExportSideLeftOut` | zh-Hant | K | Matches English; kinds count and unreadable cause preserved. |  |
| `rtbExportSideLeftOut` | de | K | Matches English; plural agreement correct. |  |
| `rtbExportSideLeftOut` | es | K | Matches English; singular and plural agreement correct. |  |
| `rtbExportSideLeftOut` | vi | K | Matches English; count of kinds and unreadable cause preserved. |  |
| `rtbExportUnitsLeftOut` | ko | K | Matches English; 다른 답변 is the ko term used elsewhere. |  |
| `rtbExportUnitsLeftOut` | ja | K | Matches English meaning and scope (non-conversation units). |  |
| `rtbExportUnitsLeftOut` | cn | K | Matches English. |  |
| `rtbExportUnitsLeftOut` | zh-Hant | K | Matches English; count and damaged cause preserved. |  |
| `rtbExportUnitsLeftOut` | de | K | Gate 2: reverted to the base. The task preset screen and its backup confirm say Aufgaben-Voreinstellung; the first-pass edit introduced the... |  |
| `rtbExportUnitsLeftOut` | es | K | Matches English; singular and plural branches correct. |  |
| `rtbExportUnitsLeftOut` | vi | K | Matches English; 'cài đặt trước tác vụ' consistent with settingsShell strings. |  |
| `rtbExportUnsavedExcluded` | ko | K | Matches English; interpolation intact. |  |
| `rtbExportUnsavedExcluded` | ja | K | Matches English; states the saved-at state without claiming a cause. |  |
| `rtbExportUnsavedExcluded` | cn | K | Matches English; savedAt interpolation intact. |  |
| `rtbExportUnsavedExcluded` | zh-Hant | K | Matches English; savedAt interpolation intact; 您 used consistently in this flow. |  |
| `rtbExportUnsavedExcluded` | de | K | Matches English; Sie register consistent. |  |
| `rtbExportUnsavedExcluded` | es | A | savedAt is toLocaleString (date and time); 'a las' fits only a clock time, so it states a wrong time reference. | ...e lo que estaba guardado a las ${savedAt}.&#96; -> ...e lo que estaba guardado el ${savedAt}.&#96; |
| `rtbExportUnsavedExcluded` | vi | K | Matches English; states only that changes are absent and the saved time. |  |
| `rtbExportVectorsNote` | ko | A | Register: 예요 clashes with the 합니다 style of the same confirm dialog (rtbExportConfirm, settingsShellDataScopeFullRtbHint). | (chats, megabytes) => chats === 1 ? &#96;채팅 1개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB예요.&#96; : &#96;채팅 ${chats}개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB예요.&#96; -> (chats: number, megabytes: number) =>         chats === 1 ? &#96;채팅 1개에 저장된 의미 벡터가 포함되며, 최대 약 ${megabytes} MB입니다.&#96; : &#96;채팅 ${chats}개에 저장된 의미 벡터가 포함되며, 최대 약 ${megab... |
| `rtbExportVectorsNote` | ja | K | Matches English; MB with number kept; singular/plural handled by ja counter structure. |  |
| `rtbExportVectorsNote` | cn | K | Matches English; MB number kept, singular/plural branch intact. |  |
| `rtbExportVectorsNote` | zh-Hant | K | Matches English incl. singular/plural and MB; jargon concern lies in English source. |  |
| `rtbExportVectorsNote` | de | K | Matches English incl. singular/plural and MB; term is English-source-driven. |  |
| `rtbExportVectorsNote` | es | K | Matches English; plural branches correct, MB kept. |  |
| `rtbExportVectorsNote` | vi | K | Matches English; MB number matches; 'vector ý nghĩa' follows source wording. |  |
| `rtbRestoreChecking` | ko | K | Progress text matches English. |  |
| `rtbRestoreChecking` | ja | K | Progress text matches English; percent interpolation intact. |  |
| `rtbRestoreChecking` | cn | K | Matches English progress text. |  |
| `rtbRestoreChecking` | zh-Hant | K | Progress text matches English; percent interpolation intact. |  |
| `rtbRestoreChecking` | de | K | Matches English progress text. |  |
| `rtbRestoreChecking` | es | K | Matches English progress text. |  |
| `rtbRestoreChecking` | vi | K | Progress text matches English; percent interpolation exact. |  |
| `rtbRestoreCopying` | ko | K | Progress text matches English. |  |
| `rtbRestoreCopying` | ja | K | Progress text matches English; percent interpolation intact. |  |
| `rtbRestoreCopying` | cn | K | Matches English progress text. |  |
| `rtbRestoreCopying` | zh-Hant | K | Progress text matches English; percent interpolation intact. |  |
| `rtbRestoreCopying` | de | K | Matches English progress text. |  |
| `rtbRestoreCopying` | es | K | Matches English progress text. |  |
| `rtbRestoreCopying` | vi | K | Progress text matches English; percent interpolation exact. |  |
| `rtbRestoreLeftOut` | ko | K | Matches English; lines joined unchanged. |  |
| `rtbRestoreLeftOut` | ja | K | Matches English header; line join and newlines preserved. |  |
| `rtbRestoreLeftOut` | cn | K | Matches English; lines.join expression intact. |  |
| `rtbRestoreLeftOut` | zh-Hant | K | Matches English; lines join and newlines preserved. |  |
| `rtbRestoreLeftOut` | de | K | Matches English; lines interpolation intact. |  |
| `rtbRestoreLeftOut` | es | K | Matches English; lines joined by newline preserved. |  |
| `rtbRestoreLeftOut` | vi | K | Matches English; lines join and newlines exact. |  |
| `rtbRestoreLineNewerParts` | ko | K | Matches English incl. stays-only-in-file consequence. |  |
| `rtbRestoreLineNewerParts` | ja | K | Matches English; keeps not-restored and stays-in-file distinctions. |  |
| `rtbRestoreLineNewerParts` | cn | K | Matches English and keeps the stays-only-in-file consequence. |  |
| `rtbRestoreLineNewerParts` | zh-Hant | K | Matches English; not-restored and stays-only-in-file consequence kept. |  |
| `rtbRestoreLineNewerParts` | de | K | Matches English incl. not-restored and kept-in-file distinction. |  |
| `rtbRestoreLineNewerParts` | es | K | Matches English, keeps 'stay only in the backup file' distinction. |  |
| `rtbRestoreLineNewerParts` | vi | K | Keeps not-restored and still-in-file distinction; interpolation exact. |  |
| `rtbRestoreLineOmittedEntries` | ko | K | Matches English meaning clearly. |  |
| `rtbRestoreLineOmittedEntries` | ja | K | Matches English meaning and clarifies data was absent at backup time; effective as is. |  |
| `rtbRestoreLineOmittedEntries` | cn | K | Matches English; clear in context. |  |
| `rtbRestoreLineOmittedEntries` | zh-Hant | K | Clear, matches English meaning; English awkwardness does not carry over. |  |
| `rtbRestoreLineOmittedEntries` | de | K | Matches English meaning; awkward but accurate. |  |
| `rtbRestoreLineOmittedEntries` | es | K | Matches English; grammatical and clear. |  |
| `rtbRestoreLineOmittedEntries` | vi | A | Current 'mà bản sao lưu đã được tạo mà không có' is garbled and hard to parse; same meaning, clearer. | (names) => &#96;- Dữ liệu mà bản sao lưu đã được tạo mà không có: ${names.join(', ')}&#96; -> (names: string[]) => &#96;- Dữ liệu không có trong bản sao lưu khi nó được tạo: ${names.join(', ')}&#96; |
| `rtbRestoreLineOmittedUnits` | ko | A | New English drops the task-preset/chat-alternative parenthetical; ko must match, count only. | (count) => &#96;- 백업을 만들 때 제외된 손상 항목 ${count}개 (작업 프리셋 또는 채팅 대안)&#96; -> (count: number) => &#96;- 백업을 만들 때 제외된 손상 항목 ${count}개&#96; |
| `rtbRestoreLineOmittedUnits` | ja | A | English dropped the parenthetical (omitted units also include conversations); ja still lists task presets or chat alternatives, so it must ... | (count) => &#96;- バックアップの作成時に除外された破損項目 ${count} 件（タスクプリセットまたはチャットの代替）&#96; -> (count: number) => &#96;- バックアップの作成時に除外された破損項目 ${count} 件&#96; |
| `rtbRestoreLineOmittedUnits` | cn | A | New English drops the task preset/chat alternative parenthetical, which miscategorized omitted units; cn must match. | (count) => &#96;- ${count} 个已损坏的项目（任务预设或聊天备选），创建备份时已将其排除&#96; -> (count: number) => &#96;- ${count} 个已损坏的项目，创建备份时已将其排除&#96; |
| `rtbRestoreLineOmittedUnits` | zh-Hant | A | English dropped the parenthetical (task presets or chat alternatives); locale must drop it too. | (count) => &#96;- ${count} 個已損毀的項目（任務預設集或對話備選），建立備份時已將其排除&#96; -> (count: number) => &#96;- ${count} 個已損毀的項目，建立備份時已將其排除&#96; |
| `rtbRestoreLineOmittedUnits` | de | A | English changed: parenthetical about task presets or chat alternatives removed; de must drop it and keep singular/plural forms. | (count) => &#96;- ${count === 1 ? '1 beschädigtes Element (eine Aufgaben-Voreinstellung oder Chat-Alternative), ohne das' : &#96;${count} beschädigte Elemente (Aufgaben-...... -> (count: number) => &#96;- ${count === 1 ? '1 beschädigtes Element, ohne das' : &#96;${count} beschädigte Elemente, ohne die&#96;} das Back... |
| `rtbRestoreLineOmittedUnits` | es | A | English dropped the parenthetical (task presets or chat alternatives); omitted units also include conversations. Singular/plural agreement ... | (count) => &#96;- ${count === 1 ? '1 elemento dañado (un preset de tareas o una alternativa de chat) sin el que' : &#96;${count} elementos dañados (presets de tareas o a...... -> (count: number) => &#96;- ${count === 1 ? '1 elemento dañado sin el que' : &#96;${count} elementos dañados sin los que&#96;} se cre... |
| `rtbRestoreLineOmittedUnits` | vi | A | English dropped the parenthetical (task presets or chat alternatives); vi must drop it too, since omitted units include conversations. | (count) => &#96;- ${count} mục bị hỏng (cài đặt trước tác vụ hoặc phản hồi thay thế của cuộc trò chuyện) mà bản sao lưu đã được t... -> (count: number) => &#96;- ${count} mục bị hỏng mà bản sao lưu đã được t... |
| `rtbRestoreLineSideNotRestored` | ko | K | Section is left untouched on this device (decision kind 'leave'); ko mirrors English and the 'absent section' overclaim is hypothetical, no... |  |
| `rtbRestoreLineSideNotRestored` | ja | R | ja matches English, but 'kept on this device' is unguaranteed when the section is absent on the device; English source defect, fix English ... |  |
| `rtbRestoreLineSideNotRestored` | cn | K | Matches English; minor 'kept on this device' ambiguity is in English. |  |
| `rtbRestoreLineSideNotRestored` | zh-Hant | K | Matches English as it stands. English 'kept on this device' may overclaim when a section is absent on device; flag to integrator. |  |
| `rtbRestoreLineSideNotRestored` | de | K | Matches English as it stands. |  |
| `rtbRestoreLineSideNotRestored` | es | K | Matches English; locale-side claim is shared with English. |  |
| `rtbRestoreLineSideNotRestored` | vi | K | Matches English meaning and interpolation. English 'kept on this device' may overclaim when section is absent on device; flagged for Englis... |  |
| `rtbRestorePasswordChecking` | ko | K | Matches English wait text. |  |
| `rtbRestorePasswordChecking` | ja | K | Matches English; wait time and per-try duration preserved. |  |
| `rtbRestorePasswordChecking` | cn | K | Matches English. |  |
| `rtbRestorePasswordChecking` | zh-Hant | K | Matches English; wait text and per-try duration preserved. |  |
| `rtbRestorePasswordChecking` | de | K | Matches English; impersonal. |  |
| `rtbRestorePasswordChecking` | es | K | Matches English timing note. |  |
| `rtbRestorePasswordChecking` | vi | K | Matches English; wait text with duration note. |  |
| `rtbRestorePasswordUnusable` | ko | A | Wrong term: 깨진 문자 means garbled characters; English says invalid characters. | 이 비밀번호는 사용할 수 없습니다. 비어 있거나 깨진 문자가 포함되어 있습니다. 다시 입력하세요. -> 이 비밀번호는 사용할 수 없습니다. 비어 있거나 올바르지 않은 문자가 포함되어 있습니다. 다시 입력하세요. |
| `rtbRestorePasswordUnusable` | ja | K | Matches English; states known cause and remedy; works for restore and export sheet. |  |
| `rtbRestorePasswordUnusable` | cn | K | Matches English; cause known from check, remedy present. |  |
| `rtbRestorePasswordUnusable` | zh-Hant | K | Matches English; cause and remedy fit both restore and export-sheet uses. |  |
| `rtbRestorePasswordUnusable` | de | K | Matches English; Sie imperative consistent with rtbRestorePasswordPrompt. |  |
| `rtbRestorePasswordUnusable` | es | K | Matches English cause and remedy; works for restore prompt and export sheet. |  |
| `rtbRestorePasswordUnusable` | vi | K | Matches English; cause known and remedy given; works in restore prompt and export sheet. |  |
| `rtbRestorePasswordWrong` | ko | K | Matches English incl. damaged-file hedge. |  |
| `rtbRestorePasswordWrong` | ja | K | Matches English including the damaged-file hedge. |  |
| `rtbRestorePasswordWrong` | cn | K | Matches English including hedge about damaged file. |  |
| `rtbRestorePasswordWrong` | zh-Hant | K | Matches English incl. hedge about a damaged file; remedy kept. |  |
| `rtbRestorePasswordWrong` | de | K | Matches English hedge about damaged file; Sie consistent. |  |
| `rtbRestorePasswordWrong` | es | K | Matches English including damaged-file hedge. |  |
| `rtbRestorePasswordWrong` | vi | K | Matches English including the damaged-file hedge. |  |
| `rtbRestoreSettingsNotSaved` | ko | A | English changed: drops the unverified 'saved later' retry promise; text now matches new English. | 설정을 적용했지만 아직 저장하지 못했습니다. 나중에 저장되지만 인터페이스 설정은 적용되지 않았습니다. 적용하려면 백업을 다시 복원하세요. -> 설정을 적용했지만 저장하지 못했습니다. 인터페이스 설정은 적용되지 않았습니다. 적용하려면 백업을 다시 복원하세요. |
| `rtbRestoreSettingsNotSaved` | ja | A | englishChanged: new English drops the 'saved later' promise; text rewritten to match, keeping the restore-again remedy. | 設定は適用されましたが、まだ保存できていません。後で保存されますが、インターフェース設定は適用されていません。適用するには、もう一度バックアップを復元してください。 -> 設定は適用されましたが、保存できませんでした。インターフェース設定は適用されていません。適用するには、もう一度バックアップを復元してください。 |
| `rtbRestoreSettingsNotSaved` | cn | A | English changed: removes the unverified 'saved later' promise; unsaved result stated plainly. | 设置已应用，但暂时无法保存。稍后会保存，但界面偏好设置未被应用。请再次还原该备份以应用它们。 -> 设置已应用，但无法保存。界面偏好设置未被应用。请再次还原该备份以应用它们。 |
| `rtbRestoreSettingsNotSaved` | zh-Hant | A | English changed: drop the unverified 'saved later' promise and 'yet'; matches new English. | 設定已套用，但暫時無法儲存。稍後會儲存，但介面偏好設定未被套用。請再次還原該備份以套用它們。 -> 設定已套用，但無法儲存。介面偏好設定未被套用。請再次還原該備份以套用它們。 |
| `rtbRestoreSettingsNotSaved` | de | A | English changed: drops 'saved later' retry promise; also du 'Stelle' converted to Sie. | ...ngewendet, konnten aber noch nicht gespeichert werden. Sie werden später gespeichert, aber die Oberflächeneinstellungen wurden nicht angewendet. Stelle das Backup erneut...... -> ...ngewendet, konnten aber nicht gespeichert werden. Die Oberflächeneinstellungen wurden nicht angewendet. Stellen Sie das Backup erneut wiede... |
| `rtbRestoreSettingsNotSaved` | es | A | English changed: drop the 'saved later' retry promise; keeps unsaved settings, unapplied UI preferences and remedy. | ...ustes se aplicaron, pero todavía no se pudieron guardar. Se guardarán más tarde, pero las preferencias de la int... -> ...ustes se aplicaron, pero no se pudieron guardar. Las preferencias de la int... |
| `rtbRestoreSettingsNotSaved` | vi | A | English changed: drops the unverified 'saved later' retry promise; text now matches new English. | ...ặt đã được áp dụng nhưng chưa thể lưu. Chúng sẽ được lưu sau, nhưng tùy chọn giao diện chưa đư... -> ...ặt đã được áp dụng nhưng không thể lưu. Tùy chọn giao diện chưa đư... |
| `saveCharacterNeverSavedNotice` | ko | K | Matches English meaning, hedged plugin cause, loss consequence and retry; terms consistent. |  |
| `saveCharacterNeverSavedNotice` | ja | K | Matches English; keeps never-saved, loss-on-close and retry consequences. |  |
| `saveCharacterNeverSavedNotice` | cn | K | cn matches English, keeps never-saved loss, retry and hedged plugin cause; pronoun-free. |  |
| `saveCharacterNeverSavedNotice` | zh-Hant | K | Matches English, keeps never-saved loss and keeps-trying outcome; terms consistent. |  |
| `saveCharacterNeverSavedNotice` | de | K | Matches English, keeps never-saved loss, plugin hedge and retry; Sie-neutral. |  |
| `saveCharacterNeverSavedNotice` | es | K | Matches English, keeps never-saved and loss consequence, tuteo-neutral, no unguaranteed claim. |  |
| `saveCharacterNeverSavedNotice` | vi | K | Matches English, keeps never-saved, loss and retry consequences; no unguaranteed claim. |  |
| `saveCharacterUnsavedNotice` | ko | K | Matches English; keeps last-saved-copy and loss-on-reload distinctions. |  |
| `saveCharacterUnsavedNotice` | ja | K | Matches English; keeps last-copy-kept, loss and retry distinctions. |  |
| `saveCharacterUnsavedNotice` | cn | K | cn matches English; keeps last-saved-copy, loss and retry distinctions. 你 differs from 您 in other toasts but flows differ. |  |
| `saveCharacterUnsavedNotice` | zh-Hant | K | Matches English; last saved copy and in-memory loss preserved. |  |
| `saveCharacterUnsavedNotice` | de | K | Matches English; keeps last-saved-copy, loss and hedged plugin cause; Sie consistent. |  |
| `saveCharacterUnsavedNotice` | es | K | Matches English; last-copy-kept and loss consequences preserved, register consistent (tú). |  |
| `saveCharacterUnsavedNotice` | vi | K | Matches English; last-saved-copy and loss distinctions preserved. |  |
| `saveDeviceStorageFull` | ko | K | Matches English: cause, remedy and retry preserved. |  |
| `saveDeviceStorageFull` | ja | K | Matches English, includes remedy and retry; grammar acceptable. |  |
| `saveDeviceStorageFull` | cn | K | matches English, includes remedy and retry; no unguaranteed claim. |  |
| `saveDeviceStorageFull` | zh-Hant | K | Matches English, cause and retry preserved. |  |
| `saveDeviceStorageFull` | de | K | Matches English; keeps not-yet-saved and retry; Sie consistent. |  |
| `saveDeviceStorageFull` | es | K | Faithful to English, remedy and retry preserved, consistent tú register. |  |
| `saveDeviceStorageFull` | vi | K | Faithful to English, remedy and retry preserved. |  |
| `saveEscalated` | ko | K | Matches English, keeps in-tab-only consequence and backup remedy. |  |
| `saveEscalated` | ja | K | Matches English; 'still' nuance dropped is minor, consequence and remedy kept. |  |
| `saveEscalated` | cn | K | matches English; keeps in-tab-only consequence and backup remedy. |  |
| `saveEscalated` | zh-Hant | K | Matches English; loss risk and remedy kept. |  |
| `saveEscalated` | de | K | Matches English; in-tab-only consequence and backup remedy preserved. |  |
| `saveEscalated` | es | K | Faithful; keeps in-tab-only consequence and backup remedy. |  |
| `saveEscalated` | vi | K | Faithful; backup remedy and in-tab-only warning kept. |  |
| `saveItemConversationLabel` | ko | K | Noun fragment; 유틸리티/하이브리드 matches existing ko terms. |  |
| `saveItemConversationLabel` | ja | K | Fragment matches English, interpolation intact, local quotes. |  |
| `saveItemConversationLabel` | cn | K | 工具/混合对话 matches the cn Utility/Hybrid terms used in settingsShellDataKindConversations. |  |
| `saveItemConversationLabel` | zh-Hant | K | Fragment matches English; 工具 matches existing conversation-kind terms in this locale. |  |
| `saveItemConversationLabel` | de | K | Faithful accusative noun phrase; terms match neighbouring Dienstprogramm/Hybrid-Unterhaltung strings. |  |
| `saveItemConversationLabel` | es | K | Fragment matches English and es Utilidad/Híbrida terms used elsewhere in the file; article fits sentence. |  |
| `saveItemConversationLabel` | vi | K | Fragment matches English; quoted name interpolation intact. |  |
| `saveItemModuleLabel` | ko | K | Short label fragment, correct term. |  |
| `saveItemModuleLabel` | ja | K | Fragment matches English with standard term. |  |
| `saveItemModuleLabel` | cn | K | 模块 is the cn term for module throughout; fragment composes with the notice. |  |
| `saveItemModuleLabel` | zh-Hant | K | Matches English, uses 模組 consistently. |  |
| `saveItemModuleLabel` | de | K | Correct accusative fragment, standard Modul term. |  |
| `saveItemModuleLabel` | es | K | Correct term and article, matches English. |  |
| `saveItemModuleLabel` | vi | K | Matches English; 'module' is used consistently in the sibling save notices, file mixes mô-đun and module so taste only. |  |
| `saveItemNeverSavedNotice` | ko | K | Matches English; ${what} followed by 을(를) works with the label fragments. |  |
| `saveItemNeverSavedNotice` | ja | K | Matches English; consequences and interpolation intact. |  |
| `saveItemNeverSavedNotice` | cn | K | matches English and sibling character notice; no space before ${what} suits Chinese fragment composition. |  |
| `saveItemNeverSavedNotice` | zh-Hant | K | Matches English; no consequence dropped. |  |
| `saveItemNeverSavedNotice` | de | K | Matches English; neuter 'Es' after a feminine label is slightly loose but taste-only. |  |
| `saveItemNeverSavedNotice` | es | K | Matches English; ${what} placement fine with article-bearing labels. |  |
| `saveItemNeverSavedNotice` | vi | K | Matches English; generic 'nó' works with any label fragment. |  |
| `saveItemPluginDataLabel` | ko | K | Short label fragment, correct term. |  |
| `saveItemPluginDataLabel` | ja | K | Fragment matches English. |  |
| `saveItemPluginDataLabel` | cn | K | 插件数据 consistent with 插件 term; matches English. |  |
| `saveItemPluginDataLabel` | zh-Hant | K | Matches English; 外掛 is the locale term. |  |
| `saveItemPluginDataLabel` | de | K | Faithful fragment, correct plural accusative, Plugin-Daten matches locale term. |  |
| `saveItemPluginDataLabel` | es | K | Matches English; plugin term consistent with locale. |  |
| `saveItemPluginDataLabel` | vi | K | Matches English, interpolation intact. |  |
| `saveItemSettingLabel` | ko | K | Short label fragment, correct term. |  |
| `saveItemSettingLabel` | ja | K | Fragment matches English. |  |
| `saveItemSettingLabel` | cn | K | 设置 is the cn term for setting; matches English. |  |
| `saveItemSettingLabel` | zh-Hant | K | Matches English. |  |
| `saveItemSettingLabel` | de | K | Faithful accusative fragment; Einstellung is the locale term. |  |
| `saveItemSettingLabel` | es | K | 'ajuste' is the locale's term for setting; matches English. |  |
| `saveItemSettingLabel` | vi | K | Matches English, interpolation intact. |  |
| `saveItemUnsavedNotice` | ko | K | Matches English; consequences and last-saved-copy distinction preserved. |  |
| `saveItemUnsavedNotice` | ja | K | Matches English; last-copy-kept and loss distinctions preserved. |  |
| `saveItemUnsavedNotice` | cn | K | matches English; keeps last-saved copy, loss and retry meaning. |  |
| `saveItemUnsavedNotice` | zh-Hant | K | Matches English; last saved copy and loss kept. |  |
| `saveItemUnsavedNotice` | de | K | Matches English incl. last saved copy kept, loss and hedge; Sie consistent. |  |
| `saveItemUnsavedNotice` | es | K | Matches English, keeps last-copy and loss distinctions. |  |
| `saveItemUnsavedNotice` | vi | K | Matches English; keeps last-saved-copy and loss consequences. |  |
| `saveItemWorkspaceFileLabel` | ko | K | Short label fragment, correct term. |  |
| `saveItemWorkspaceFileLabel` | ja | K | Fragment matches English. |  |
| `saveItemWorkspaceFileLabel` | cn | K | 工作区文件 consistent with 工作区; matches English. |  |
| `saveItemWorkspaceFileLabel` | zh-Hant | K | Matches English; 工作區 consistent. |  |
| `saveItemWorkspaceFileLabel` | de | K | Faithful accusative fragment; Workspace-Datei consistent with Workspace term. |  |
| `saveItemWorkspaceFileLabel` | es | K | 'espacio de trabajo' matches locale's workspace term. |  |
| `saveItemWorkspaceFileLabel` | vi | K | Matches English; term 'không gian làm việc' consistent with workspace label. |  |
| `saveItemWorkspaceLabel` | ko | K | Short label fragment, correct term. |  |
| `saveItemWorkspaceLabel` | ja | K | Fragment matches English. |  |
| `saveItemWorkspaceLabel` | cn | K | 工作区 matches English term for workspace. |  |
| `saveItemWorkspaceLabel` | zh-Hant | K | Matches English. |  |
| `saveItemWorkspaceLabel` | de | K | Correct masculine accusative 'den Workspace'; faithful. |  |
| `saveItemWorkspaceLabel` | es | K | Matches English and locale terminology. |  |
| `saveItemWorkspaceLabel` | vi | K | Matches English. |  |
| `saveLoadoutsHeldNotice` | ko | K | Matches English; ko is neutral on number so a comma list of names still reads correctly. |  |
| `saveLoadoutsHeldNotice` | ja | K | Matches English; ja is number-neutral so the comma-list name issue does not arise; term ロードアウト is consistent. |  |
| `saveLoadoutsHeldNotice` | cn | K | 配置组包 is the cn loadout term used across cn.ts; meaning matches English. Plural-name issue is an English matter. |  |
| `saveLoadoutsHeldNotice` | zh-Hant | K | Matches English; 設定組合 is the locale's loadout term everywhere. |  |
| `saveLoadoutsHeldNotice` | de | K | Matches English incl. held changes and kept last loadouts; English singular defect is not de's. |  |
| `saveLoadoutsHeldNotice` | es | K | Faithful to English; loadout term matches locale. English singular with comma-list name is flagged for the integrator. |  |
| `saveLoadoutsHeldNotice` | vi | K | Faithful, all consequences kept. English singular with comma-list name is an English issue. |  |
| `saveModulesHeldNotice` | ko | K | Matches English; partial-save distinctions kept. |  |
| `saveModulesHeldNotice` | ja | K | Matches English; partial-save distinctions kept. |  |
| `saveModulesHeldNotice` | cn | K | matches English; keeps held-changes, loss and last-saved-modules distinctions. |  |
| `saveModulesHeldNotice` | zh-Hant | K | Matches English; all consequences preserved. |  |
| `saveModulesHeldNotice` | de | K | Matches English; characters/chats/settings still saved and last modules kept. |  |
| `saveModulesHeldNotice` | es | K | Matches English; all consequences and kept-copy statement preserved. |  |
| `saveModulesHeldNotice` | vi | K | Faithful; characters, chats, settings still saved and held-module consequence preserved. |  |
| `saveNotFlushed` | ko | K | Matches English; written-but-unconfirmed distinction preserved. |  |
| `saveNotFlushed` | ja | K | Matches English: written but unconfirmed, will retry. |  |
| `saveNotFlushed` | cn | K | checked cn text in shard-equivalent form earlier: not in cn dump; see below |  |
| `saveNotFlushed` | zh-Hant | K | Matches English; written-but-unconfirmed distinction kept. |  |
| `saveNotFlushed` | de | K | Matches English: written but unconfirmed, will save again. |  |
| `saveNotFlushed` | es | K | Faithful: written but unconfirmed, retry promised; no extra claims. |  |
| `saveNotFlushed` | vi | K | Matches English; written-but-unconfirmed distinction and retry kept. |  |
| `savePluginsHeldNotice` | ko | K | Matches English; ko avoids the repeated-word awkwardness. |  |
| `savePluginsHeldNotice` | ja | K | Matches English; ja number-neutral. |  |
| `savePluginsHeldNotice` | cn | K | matches English; 插件 used consistently. Repetition of plugin is an English wording issue. |  |
| `savePluginsHeldNotice` | zh-Hant | K | Matches English as it stands; consequences preserved. |  |
| `savePluginsHeldNotice` | de | K | Matches English; consequences and last-saved plugins preserved. |  |
| `savePluginsHeldNotice` | es | K | Matches English; English repetition of 'plugin' is source-side. |  |
| `savePluginsHeldNotice` | vi | K | Faithful to English including repeated 'plugin'; English issue only. |  |
| `savePresetsHeldNotice` | ko | K | Matches English including the new-preset reload sentence. |  |
| `savePresetsHeldNotice` | ja | K | Matches English including the new-preset-on-reload sentence. |  |
| `savePresetsHeldNotice` | cn | K | matches English including the new-preset sentence on reload. |  |
| `savePresetsHeldNotice` | zh-Hant | A | Wrong/inconsistent term: preset is 預設集 everywhere else in zh-Hant (and in saveUnitLabel); bare 預設 reads as 'default'. | (name) => &#96;RisuTanium 無法儲存預設 ${name}：它的資料無效，可能是外掛修改了它。其他所有內容仍會正常儲存，但在問題解決之前，對預設的變更不會被儲存，如果在此之前關閉或重新整理分頁，這些變更將遺失。最後一次儲存的預設會保留。如果頁面在此之前重新載入，你目前的設定會作為新預設保留。&#96; -> (name: string) =>         &#96;RisuTanium 無法儲存預設集 ${name}：它的資料無效，可能是外掛修改了它。其他所有內容仍會正常儲存，但在問題解決之前，對預設集的變更不會被儲存，如果在此之前關閉或重新整理分頁，這些變更將遺失。最後一次儲存的預設集會保留。如果頁面在此之前重新載入，你目前的設定會作... |
| `savePresetsHeldNotice` | de | K | Matches English incl. new-preset-on-reload sentence; 'Preset' is used widely in de alongside Voreinstellung. |  |
| `savePresetsHeldNotice` | es | K | Matches English including the new-preset consequence sentence. |  |
| `savePresetsHeldNotice` | vi | K | Faithful, including the new-preset keep sentence. |  |
| `saveRepairedEntriesNotice` | ko | K | Matches English; clause composition, counts and conditional plugin sentence intact; Korean has no plural forms to break. |  |
| `saveRepairedEntriesNotice` | ja | K | Matches English; clause composition and counts preserved; id-missing and plugin hedge kept. |  |
| `saveRepairedEntriesNotice` | cn | K | matches English; plural logic not needed in Chinese, both counts render correctly; interpolations intact. |  |
| `saveRepairedEntriesNotice` | zh-Hant | K | Matches English; both clauses and the plugin hedge kept, no plural issue in zh. |  |
| `saveRepairedEntriesNotice` | de | K | Plural branches for 1 and n correct; interpolations intact; matches English meaning. |  |
| `saveRepairedEntriesNotice` | es | K | Plural branches, clause composition and 'id' interpolations correct for 0/1/n; matches English. |  |
| `saveRepairedEntriesNotice` | vi | K | Both counts and clauses preserved; Vietnamese has no plural inflection so single branch is correct for 1 and n. |  |
| `saveStorageFull` | ko | A | English changed: no 'browser', no 'try again', adds automatic retry; mirrors ko saveDeviceStorageFull wording. | 브라우저 저장 공간이 가득 찼습니다. 공간을 확보한 뒤(오래된 채팅, 캐릭터 또는 백업 삭제) 다시 시도하세요. 가장 최근 편집 내용을 저장하지 못했습니다. -> 저장 공간이 가득 찼습니다. 공간을 확보하세요(오래된 채팅, 캐릭터 또는 백업 삭제). 가장 최근 편집 내용을 아직 저장하지 못했으며 앱이 계속 다시 시도합니다. |
| `saveStorageFull` | ja | A | englishChanged: drops 'browser' and 'try again', adds automatic retry; wording follows saveDeviceStorageFull in ja. | ブラウザストレージの容量が一杯です — 空き容量を増やして（古いチャット、キャラクター、バックアップを削除）再度お試しください。最新の編集内容は保存できませんでした。 -> ストレージの容量が一杯です — 空き容量を増やしてください（古いチャット、キャラクター、バックアップを削除）。最新の編集内容はまだ保存できておらず、アプリは再試行を続けています。 |
| `saveStorageFull` | cn | A | English changed: drops 'browser' and 'try again', adds automatic retry; matches saveDeviceStorageFull wording and 您. | 浏览器存储空间已满 — 请释放空间（删除旧聊天、角色或备份）后重试。您最新的编辑未能保存。 -> 存储空间已满 — 请释放空间（删除旧聊天、角色或备份）。您最新的编辑暂时未能保存，应用会持续重试。 |
| `saveStorageFull` | zh-Hant | A | English changed: drop 'browser' and 'try again', add automatic retry; wording follows sibling saveDeviceStorageFull. | 瀏覽器儲存空間已滿 — 請釋放空間（刪除舊聊天、角色或備份）後重試。您最新的編輯未能儲存。 -> 儲存空間已滿 — 請釋放空間（刪除舊聊天、角色或備份）。您最新的編輯尚未能儲存，應用程式會持續重試。 |
| `saveStorageFull` | de | A | English changed: no 'browser', no 'try again', adds automatic retry and 'yet'. | Der Browser-Speicher ist voll — geben Sie Speicherplatz frei (löschen Sie alte Chats, Charaktere oder Backups) und versuchen Sie es erneut. Ihre letzten Änderungen konnt... -> Ihr Speicher ist voll — geben Sie Speicherplatz frei (löschen Sie alte Chats, Charaktere oder Backups). Ihre letzten Änderungen konnten noch nicht gespeichert werden, un... |
| `saveStorageFull` | es | A | English changed: no 'browser', no 'try again'; says edits not saved yet and app keeps retrying (matches saveDeviceStorageFull wording). | El almacenamiento de tu navegador está lleno — libera espacio (elimina chats antiguos, personajes o respaldos) e inténtalo de nuevo. No se pudieron guardar tus últimas e... -> El almacenamiento está lleno — libera espacio (elimina chats antiguos, personajes o respaldos). Tus últimas ediciones aún no se pudieron guardar y la aplicación sigue re... |
| `saveStorageFull` | vi | A | English changed: drops 'browser' and 'try again', adds automatic retry; mirrors vi saveDeviceStorageFull wording. | Bộ nhớ trình duyệt của bạn đã đầy — hãy giải phóng dung lượng (xóa các cuộc trò chuyện cũ, nhân vật hoặc bản sao lưu) rồi thử lại. Các chỉnh sửa mới nhất của bạn không t... -> Bộ nhớ của bạn đã đầy — hãy giải phóng dung lượng (xóa các cuộc trò chuyện cũ, nhân vật hoặc bản sao lưu). Các chỉnh sửa mới nhất của bạn chưa thể được lưu và ứng dụng đ... |
| `saveTaskPresetsHeldNotice` | ko | A | English changed to 'task preset'; ko uses 작업 프리셋 for task presets elsewhere; signature and ${name} kept. | (name) => &#96;RisuTanium이 프리셋 ${name}을(를) 저장할 수 없습니다. 데이터가 유효하지 않으며, 플러그인이 변경했을 수 있습니다. 그 외의 모든 것은 계속 저장되지만, 문제가 해결되기 전까지 프리셋 변경 사항은 저장되지 않으며, 그 전에 탭을 닫거나 새로고침하면 사라집니다.... -> (name: string) =>         &#96;RisuTanium이 작업 프리셋 ${name}을(를) 저장할 수 없습니다. 데이터가 유효하지 않으며, 플러그인이 변경했을 수 있습니다. 그 외의 모든 것은 계속 저장되지만, 문제가 해결되기 전까지 작업 프리셋 변경 사항은 저장되지 않으며, 그 전... |
| `saveTaskPresetsHeldNotice` | ja | A | englishChanged: 'task preset' now explicit; ja uses タスクプリセット elsewhere. Interpolation and signature kept. | (name) => &#96;RisuTaniumはプリセット${name}を保存できません：データが有効ではなく、プラグインによって変更された可能性があります。他のデータはすべて引き続き保存されますが、修正されるまでプリセットの変更は保存されず、それより前にタブを閉じたり再読み込みしたりすると失われます。最後に保存されたプリセットは保... -> (name: string) =>         &#96;RisuTaniumはタスクプリセット${name}を保存できません：データが有効ではなく、プラグインによって変更された可能性があります。他のデータはすべて引き続き保存されますが、修正されるまでタスクプリセットの変更は保存されず、それより前にタブを閉じたり再読み込みしたりする... |
| `saveTaskPresetsHeldNotice` | cn | A | English changed to 'task preset'; cn uses 任务预设 for task presets elsewhere. | (name) => &#96;RisuTanium 无法保存预设 ${name}：它的数据无效，可能是插件修改了它。其他所有内容仍会正常保存，但在问题解决之前，对预设的更改不会被保存，如果在此之前关闭或刷新标签页，这些更改将丢失。最后一次保存的预设会保留。&#96; -> (name: string) =>         &#96;RisuTanium 无法保存任务预设 ${name}：它的数据无效，可能是插件修改了它。其他所有内容仍会正常保存，但在问题解决之前，对任务预设的更改不会被保存，如果在此之前关闭或刷新标签页，这些更改将丢失。最后一次保存的任务预设会保留。&#96; |
| `saveTaskPresetsHeldNotice` | zh-Hant | A | English changed to 'task preset'; zh-Hant uses 任務預設集 elsewhere (settingsShellDataKindTaskPresets). | (name) => &#96;RisuTanium 無法儲存預設 ${name}：它的資料無效，可能是外掛修改了它。其他所有內容仍會正常儲存，但在問題解決之前，對預設的變更不會被儲存，如果在此之前關閉或重新整理分頁，這些變更將遺失。最後一次儲存的預設會保留。&#96; -> (name: string) =>         &#96;RisuTanium 無法儲存任務預設集 ${name}：它的資料無效，可能是外掛修改了它。其他所有內容仍會正常儲存，但在問題解決之前，對任務預設集的變更不會被儲存，如果在此之前關閉或重新整理分頁，這些變更將遺失。最後一次儲存的任務預設集會保留。&#96; |
| `saveTaskPresetsHeldNotice` | de | A | Gate 2: the task preset editor, picker and buttons of the German UI say Aufgaben-Voreinstellung (24 occurrences) and Aufgaben-Preset occurs... | ...=> &#96;RisuTanium kann das Preset ${name} nicht speichern: Die Daten sind ungültig, und ein Plugin hat sie möglicherweise verändert. Alles andere wird weiterhin gespeic... -> ...=> &#96;RisuTanium kann die Aufgaben-Voreinstellung ${name} nicht speichern: Die Daten sind ungültig, und ein Plugin hat sie möglicherweise verändert. Alles andere wird ... |
| `saveTaskPresetsHeldNotice` | es | A | English changed to 'task preset'; es already uses 'preset de tarea' elsewhere. Interpolation and signature kept. | (name) => &#96;RisuTanium no puede guardar el preset ${name}: sus datos no son válidos y puede que un plugin los haya cambiado. Todo lo demás se sigue guardando, pero lo... -> (name: string) =>         &#96;RisuTanium no puede guardar el preset de tarea ${name}: sus datos no son válidos y puede que un plugin los haya cambiado. Todo lo demás se... |
| `saveTaskPresetsHeldNotice` | vi | A | Gate 2: the Vietnamese task preset editor, picker and buttons say "cài đặt trước tác vụ" (11 occurrences) and "preset tác vụ" occurs twice,... | ...RisuTanium không thể lưu preset ${name}: dữ liệu của nó không hợp lệ và có thể một plugin đã thay đổi nó. Mọi thứ khác vẫn được lưu, nhưng các thay đổi đối với preset sẽ...... -> ...RisuTanium không thể lưu cài đặt trước tác vụ ${name}: dữ liệu của nó không hợp lệ và có thể một plugin đã thay đổi nó. Mọi thứ khác vẫn được lưu, nhưng các thay đổi đối...... |
| `saveUnitLabel` | ko | K | Matches English labels; MiB left for #2003; terms consistent with ko (캐릭터, 로어북, 프리셋). |  |
| `saveUnitLabel` | ja | K | All 18 parts and fallback match English; MiB belongs to #2003. |  |
| `saveUnitLabel` | cn | K | all 18 part labels map to English with cn terms (世界书, 机器人预设, 配置组包); MiB owned by #2003. |  |
| `saveUnitLabel` | zh-Hant | K | Matches English; MiB printed per English (MB policy owned by #2003). |  |
| `saveUnitLabel` | de | K | All 18 parts and fallback translated with locale terms; MiB belongs to #2003. |  |
| `saveUnitLabel` | es | K | All 19 branches match English; MiB left to #2003. |  |
| `saveUnitLabel` | vi | K | All 18 branches map to English; MiB left for #2003. |  |
| `savingStoppedNodeConflictMessage` | ko | K | Matches English; permanent stop, loss of unsynced changes and remedy preserved. |  |
| `savingStoppedNodeConflictMessage` | ja | K | Matches English; permanent stop and loss of unsynced changes preserved. |  |
| `savingStoppedNodeConflictMessage` | cn | K | matches English; keeps permanent stop, discarded changes and reload remedy. |  |
| `savingStoppedNodeConflictMessage` | zh-Hant | K | Matches English; permanent stop and loss of unsynced changes kept. |  |
| `savingStoppedNodeConflictMessage` | de | K | Matches English: permanent stop, conflict, reload remedy, unsynced loss. |  |
| `savingStoppedNodeConflictMessage` | es | K | Faithful; permanence, lost-change and reload remedy preserved. |  |
| `savingStoppedNodeConflictMessage` | vi | K | Faithful; permanent stop and loss of unsynced changes preserved. |  |
| `savingStoppedReplacedMessage` | ko | K | Matches English; cause list and loss consequence preserved. |  |
| `savingStoppedReplacedMessage` | ja | K | Matches English; cause and loss kept; 端末 and デバイス both occur in ja. |  |
| `savingStoppedReplacedMessage` | cn | K | matches English; keeps cause, outdated copy and loss of unsaved changes. |  |
| `savingStoppedReplacedMessage` | zh-Hant | K | Matches English, all consequences present. |  |
| `savingStoppedReplacedMessage` | de | K | Matches English: replaced data cause, stopped saving, unsaved loss on reload. |  |
| `savingStoppedReplacedMessage` | es | K | Faithful; keeps outdated-copy and unsaved-loss consequences. |  |
| `savingStoppedReplacedMessage` | vi | K | Faithful; cause, stop and loss kept. |  |
| `savingStoppedStayMessage` | ko | K | Matches English as written. |  |
| `savingStoppedStayMessage` | ja | K | Matches English as it stands. |  |
| `savingStoppedStayMessage` | cn | K | matches English; keeps stopped-saving and loss consequences. |  |
| `savingStoppedStayMessage` | zh-Hant | K | Matches English as it stands. |  |
| `savingStoppedStayMessage` | de | K | Faithful to English including the stay choice and loss warning. |  |
| `savingStoppedStayMessage` | es | K | Matches English, no added claims; default-branch overclaim is an English/caller issue, not the locale. |  |
| `savingStoppedStayMessage` | vi | K | Faithful to English; default-branch issue is in English. |  |
| `savingStoppedTooLargeBlockMessage` | ko | K | Matches English; all interpolations, limits and loss consequence preserved. |  |
| `savingStoppedTooLargeBlockMessage` | ja | K | Matches English; limits, loss on reload and remedy preserved, interpolations intact. |  |
| `savingStoppedTooLargeBlockMessage` | cn | K | matches English; formatByteLimit interpolations and ${what} branches intact, all consequences kept. |  |
| `savingStoppedTooLargeBlockMessage` | zh-Hant | K | Matches English, interpolations and limits preserved, remedy kept. |  |
| `savingStoppedTooLargeBlockMessage` | de | K | Interpolations and limits intact; matches English incl. asset limit note and loss on reload. |  |
| `savingStoppedTooLargeBlockMessage` | es | K | Faithful, all limits, causes and loss consequence preserved; interpolations exact. |  |
| `savingStoppedTooLargeBlockMessage` | vi | K | Faithful; interpolations and both what-branches preserved. |  |
| `sbMediaHidden` | ko | K | Matches English; singular and plural branches correct. |  |
| `sbMediaHidden` | ja | K | Plural branches correct and match English. |  |
| `sbMediaHidden` | cn | K | matches English singular and plural; Chinese needs no plural change. |  |
| `sbMediaHidden` | zh-Hant | K | Matches English; zh has no plural distinction, both forms correct. |  |
| `sbMediaHidden` | de | K | Singular and plural branches correct and faithful. |  |
| `sbMediaHidden` | es | K | Plural branches correct for 1 and n; matches English. |  |
| `sbMediaHidden` | vi | K | Matches English; no plural inflection needed, 1 and n both correct. |  |
| `sbWrites` | ko | K | Matches English meaning; preview-only scope kept, branches correct. |  |
| `sbWrites` | ja | K | Counts correct; suffix restates preview-only, consistent with English 'in the preview'. |  |
| `sbWrites` | cn | K | equivalent to English 'in the preview' via 仅限预览内; counts 1 and n correct. |  |
| `sbWrites` | zh-Hant | K | Matches English; preview-only scope stated. |  |
| `sbWrites` | de | K | Singular and plural correct; preview-only qualifier kept. |  |
| `sbWrites` | es | K | Plurals correct; 'solo dentro de la vista previa' conveys preview-only, consistent with sbVaries style. |  |
| `sbWrites` | vi | K | Matches English meaning; the middle-dot clause restates preview-only scope, effective. |  |
| `seasonalGameHint` | ko | K | Matches English; 해요체 consistent with neighbouring settings hints; Esc kept. |  |
| `seasonalGameHint` | ja | K | Matches English; tap suits touch and Escape kept. |  |
| `seasonalGameHint` | cn | K | consistent with other cn seasonal keys using 圣诞帽; matches English rules. |  |
| `seasonalGameHint` | zh-Hant | K | Consistent with 聖誕帽 in sibling game keys; matches English meaning. |  |
| `seasonalGameHint` | de | K | Matches English; du register consistent with the other du strings of this game and neighbouring UI. |  |
| `seasonalGameHint` | es | K | Faithful and concise; matches game control wording. |  |
| `seasonalGameHint` | vi | K | Matches English; 'chạm' fits touch. |  |
| `settingsPage.apiKeyEnvRefNote` | ko | K | Matches English; ${NAME}, RISU_ names and web-build limit preserved. |  |
| `settingsPage.apiKeyEnvRefNote` | ja | K | Matches English; ${NAME}, variable names and rules intact. |  |
| `settingsPage.apiKeyEnvRefNote` | cn | K | matches English; ${NAME}, RISU_ names and env var tokens kept literal. |  |
| `settingsPage.apiKeyEnvRefNote` | zh-Hant | K | Matches English; ${NAME} and env names preserved. |  |
| `settingsPage.apiKeyEnvRefNote` | de | K | Accurate; ${NAME}, env names and RISU_ALLOWED_ENV preserved; Sie register. |  |
| `settingsPage.apiKeyEnvRefNote` | es | K | Faithful; ${NAME}, RISU_ names and env-var facts preserved. |  |
| `settingsPage.apiKeyEnvRefNote` | vi | K | Faithful; ${NAME}, RISU_ names and env vars intact. |  |
| `settingsPage.echoMessagePlaceholder` | ko | K | Matches English; example sentence translated, newline kept. |  |
| `settingsPage.echoMessagePlaceholder` | ja | K | Matches English with translated example. |  |
| `settingsPage.echoMessagePlaceholder` | cn | K | matches English, newline preserved, sample name Lumi kept. |  |
| `settingsPage.echoMessagePlaceholder` | zh-Hant | K | Matches English; example translated, name kept. |  |
| `settingsPage.echoMessagePlaceholder` | de | K | Faithful placeholder with Sie and example intact. |  |
| `settingsPage.echoMessagePlaceholder` | es | K | Matches English; example prose translated, newline kept. |  |
| `settingsPage.echoMessagePlaceholder` | vi | K | Matches English, newline kept, 'mô hình' not involved. |  |
| `settingsPage.imageInputNotSupported` | ko | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check; drops the 'if out of date' condition. | 이 모델은 이미지 입력을 지원하지 않습니다. 모델 상태를 갱신하려면 모델 목록을 새로고침하세요. -> 이 모델에 대해 이미지 입력이 확인되지 않습니다. 모델 목록을 새로고침해 확인하세요. |
| `settingsPage.imageInputNotSupported` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, no 'if out of date' condition. | モデルが画像入力をサポートしていません。または、モデルリストを更新してモデルの状態を反映してください。 -> このモデルには画像入力が記載されていません。モデルリストを更新して確認してください。 |
| `settingsPage.imageInputNotSupported` | cn | A | Gate 2 follow-up of the maintainer-approved English: New English drops the 'out of date' condition: refresh to check. | 该模型不支持图片输入。也可以刷新模型列表以更新模型状态。 -> 该模型未列出图片输入支持。请刷新模型列表以确认。 |
| `settingsPage.imageInputNotSupported` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check, no 'if outdated' condition. | 此模型不支援圖片輸入。也可以重新整理模型清單以更新模型狀態。 -> 此模型未列出圖片輸入支援。請重新整理模型清單以確認。 |
| `settingsPage.imageInputNotSupported` | de | A | Gate 2 follow-up of the maintainer-approved English: New English ends 'to check'; drop the conditional clause, match refresh button wording. | Das Modell unterstützt keine Bildeingabe. Oder aktualisieren Sie die Modellliste, um den Modellstatus zu aktualisieren. -> Für dieses Modell ist keine Bildeingabe aufgeführt. Aktualisieren Sie die Modellliste, um dies zu prüfen. |
| `settingsPage.imageInputNotSupported` | es | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check; drop the 'if outdated' condition. | El modelo no admite entrada de imágenes. O actualiza la lista de modelos para actualizar el estado del modelo. -> No se indica entrada de imágenes para este modelo. Actualiza la lista de modelos para comprobarlo. |
| `settingsPage.imageInputNotSupported` | vi | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, not conditional on staleness. | Mô hình không hỗ trợ đầu vào là ảnh. Hoặc làm mới danh sách mô hình để cập nhật trạng thái mô hình. -> Mô hình này không có đầu vào ảnh trong danh sách. Hãy làm mới danh sách mô hình để kiểm tra. |
| `settingsPage.loraFileSupport` | ko | K | Matches English; format tokens and service names preserved. |  |
| `settingsPage.loraFileSupport` | ja | K | Matches English; format examples intact. |  |
| `settingsPage.loraFileSupport` | cn | K | matches English; file type, owner/model-name and service names kept. |  |
| `settingsPage.loraFileSupport` | zh-Hant | K | Matches English; formats and names preserved. |  |
| `settingsPage.loraFileSupport` | de | K | Matches English; format tokens preserved, Sie consistent. |  |
| `settingsPage.loraFileSupport` | es | K | Matches English; formats and names preserved. |  |
| `settingsPage.loraFileSupport` | vi | K | Matches English; file extension and sources intact. |  |
| `settingsPage.loraNotSupported` | ko | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check; matches button label '모델 새로고침'. | 이 모델은 LoRA를 지원하지 않습니다. 모델 상태를 갱신하려면 모델 목록을 새로고침하세요. -> 이 모델에 대해 LoRA 지원이 확인되지 않습니다. 모델 목록을 새로고침해 확인하세요. |
| `settingsPage.loraNotSupported` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, no 'if out of date' condition. | モデルがLoRAをサポートしていません。または、モデルリストを更新してモデルの状態を反映してください。 -> このモデルにはLoRAのサポートが記載されていません。モデルリストを更新して確認してください。 |
| `settingsPage.loraNotSupported` | cn | A | Gate 2 follow-up of the maintainer-approved English: New English drops the 'out of date' condition: refresh to check. | 该模型不支持 LoRA。也可以刷新模型列表以更新模型状态。 -> 该模型未列出 LoRA 支持。请刷新模型列表以确认。 |
| `settingsPage.loraNotSupported` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh to check, no 'if outdated' condition. | 此模型不支援 LoRA。也可以重新整理模型清單以更新模型狀態。 -> 此模型未列出 LoRA 支援。請重新整理模型清單以確認。 |
| `settingsPage.loraNotSupported` | de | A | Gate 2 follow-up of the maintainer-approved English: New English ends 'to check'; old conditional 'falls sie nicht aktuell ist' no longer m... | Das Modell unterstützt kein LoRA. Oder aktualisieren Sie die Modellliste, um den Modellstatus zu aktualisieren. -> Für dieses Modell ist keine LoRA-Unterstützung aufgeführt. Aktualisieren Sie die Modellliste, um dies zu prüfen. |
| `settingsPage.loraNotSupported` | es | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check; drop the 'if outdated' condition. | El modelo no admite LoRA. O actualiza la lista de modelos para actualizar el estado del modelo. -> No se indica compatibilidad con LoRA para este modelo. Actualiza la lista de modelos para comprobarlo. |
| `settingsPage.loraNotSupported` | vi | A | Gate 2 follow-up of the maintainer-approved English: New English: refresh the list to check, not conditional on staleness. | Mô hình không hỗ trợ LoRA. Hoặc làm mới danh sách mô hình để cập nhật trạng thái mô hình. -> Danh sách không ghi nhận hỗ trợ LoRA cho mô hình này. Hãy làm mới danh sách mô hình để kiểm tra. |
| `settingsPage.personaPromptPlaceholder` | ko | K | Matches English; bracketed sample prompt intentionally left English. |  |
| `settingsPage.personaPromptPlaceholder` | ja | K | Matches English; bracketed prompt sample intentionally English. |  |
| `settingsPage.personaPromptPlaceholder` | cn | K | matches English; bracketed prompt sample intentionally kept English; newline kept. |  |
| `settingsPage.personaPromptPlaceholder` | zh-Hant | K | Sample prompt kept in English identically across all locales, as intended. |  |
| `settingsPage.personaPromptPlaceholder` | de | K | Sie register, sample prompt intentionally English with <user> kept. |  |
| `settingsPage.personaPromptPlaceholder` | es | K | Bracketed sample prompt intentionally stays English; rest matches. |  |
| `settingsPage.personaPromptPlaceholder` | vi | K | Sample prompt text intentionally kept English; rest matches, newline kept. |  |
| `settingsPage.webuiAgplNotice` | ko | K | Reasonable, clearer-than-English rendering of the same obligation; no meaning dropped. |  |
| `settingsPage.webuiAgplNotice` | ja | K | ja clarifies the English sensibly and keeps the license obligation. |  |
| `settingsPage.webuiAgplNotice` | cn | K | faithful rendering of the English; AGPL named and obligation kept. |  |
| `settingsPage.webuiAgplNotice` | zh-Hant | K | Faithful to English; AGPL meaning preserved. |  |
| `settingsPage.webuiAgplNotice` | de | K | Faithful and readable translation of the English; ambiguity lives in the source. |  |
| `settingsPage.webuiAgplNotice` | es | K | Faithful and clearer than English; AGPL named, register matches. |  |
| `settingsPage.webuiAgplNotice` | vi | K | Faithful to the English; ambiguity originates in the source. |  |
| `settingsShellAdvAssetAllocHint` | ko | K | Matches English; 해요체 consistent with sibling hints. |  |
| `settingsShellAdvAssetAllocHint` | ja | K | Matches English. |  |
| `settingsShellAdvAssetAllocHint` | cn | K | matches English meaning concisely. |  |
| `settingsShellAdvAssetAllocHint` | zh-Hant | K | Matches English; effective hint. |  |
| `settingsShellAdvAssetAllocHint` | de | K | Matches English; Asset term consistent with label Toleranz bei Asset-Namen. |  |
| `settingsShellAdvAssetAllocHint` | es | K | Matches English; 'activos' consistent with locale. |  |
| `settingsShellAdvAssetAllocHint` | vi | K | Matches English; 'tài sản' consistent with sibling label settingsShellAdvAssetAlloc. |  |
| `settingsShellAdvChatLoadInitialHint` | ko | K | Matches English and sibling Additional hint wording. |  |
| `settingsShellAdvChatLoadInitialHint` | ja | K | Matches English; unit clarification kept. |  |
| `settingsShellAdvChatLoadInitialHint` | cn | K | matches English; page-versus-message unit clarified. |  |
| `settingsShellAdvChatLoadInitialHint` | zh-Hant | K | Matches English; unit clarification kept. |  |
| `settingsShellAdvChatLoadInitialHint` | de | K | Matches English; same phrasing pattern as the Additional hint neighbour. |  |
| `settingsShellAdvChatLoadInitialHint` | es | K | Matches English and keeps pages-not-messages unit. |  |
| `settingsShellAdvChatLoadInitialHint` | vi | K | Matches English. |  |
| `settingsShellAdvDynAssetsEdit` | ko | K | Matches English; 다이나믹 에셋 consistent with settingsShellAdvDynAssets. |  |
| `settingsShellAdvDynAssetsEdit` | ja | K | Uses same ダイナミックアセット term as sibling labels. |  |
| `settingsShellAdvDynAssetsEdit` | cn | K | short label, 资源 consistent with asset term, matches English. |  |
| `settingsShellAdvDynAssetsEdit` | zh-Hant | K | Short label matching English; 資源 consistent. |  |
| `settingsShellAdvDynAssetsEdit` | de | K | Short faithful label; Assets term consistent. |  |
| `settingsShellAdvDynAssetsEdit` | es | K | Label matches English; 'activos dinámicos' used in the legacy help of this locale. |  |
| `settingsShellAdvDynAssetsEdit` | vi | K | Short label matches English. |  |
| `settingsShellAdvHeightModeHint` | ko | K | Matches English; 'another one' resolved naturally as 바꿔 보세요. |  |
| `settingsShellAdvHeightModeHint` | ja | K | Matches English; unit names kept. |  |
| `settingsShellAdvHeightModeHint` | cn | K | matches English; 其他选项 resolves the noun-less 'another one'; unit names kept. |  |
| `settingsShellAdvHeightModeHint` | zh-Hant | K | Matches English; 'other option' resolves the noun ambiguity. |  |
| `settingsShellAdvHeightModeHint` | de | R | du register ('Probiere'); Advanced neighbours (AdvCalm, GenTimeHint) are du/imperative, no Sie neighbours; whole-block register question, n... |  |
| `settingsShellAdvHeightModeHint` | es | K | Faithful; 'otra' (unidad) reads correctly under the select. |  |
| `settingsShellAdvHeightModeHint` | vi | K | Matches English; units kept. |  |
| `settingsShellAdvRequestInfoHint` | ko | K | Matches English. |  |
| `settingsShellAdvRequestInfoHint` | ja | K | Matches English. |  |
| `settingsShellAdvRequestInfoHint` | cn | K | matches English; Token term consistent with other cn strings. |  |
| `settingsShellAdvRequestInfoHint` | zh-Hant | K | Matches English. |  |
| `settingsShellAdvRequestInfoHint` | de | K | Matches English; Anfrage-Infos matches the row label. |  |
| `settingsShellAdvRequestInfoHint` | es | K | Matches English. |  |
| `settingsShellAdvRequestInfoHint` | vi | K | Matches English; 'mô hình' used correctly. |  |
| `settingsShellAnimationDimLowPower` | ko | K | Matches English; consistent with Low-power mode term. |  |
| `settingsShellAnimationDimLowPower` | ja | K | Matches English. |  |
| `settingsShellAnimationDimLowPower` | cn | K | matches English; 低电量模式 is the standard term. |  |
| `settingsShellAnimationDimLowPower` | zh-Hant | K | Matches English and sibling reasons. |  |
| `settingsShellAnimationDimLowPower` | de | K | Matches English; Energiesparmodus matches settingsShellLowPower label. |  |
| `settingsShellAnimationDimLowPower` | es | K | Matches English and states the known cause. |  |
| `settingsShellAnimationDimLowPower` | vi | K | Matches English; term equals settingsShellLowPower label. |  |
| `settingsShellAnimationDimReduced` | ko | K | Matches English; 움직임 줄이기 consistent across the three reasons. |  |
| `settingsShellAnimationDimReduced` | ja | K | Uses the 動きを減らす label term; matches English. |  |
| `settingsShellAnimationDimReduced` | cn | K | matches English; quoted setting name 减少动态效果 is the standard term. |  |
| `settingsShellAnimationDimReduced` | zh-Hant | K | Matches English; quoted setting name consistent with label. |  |
| `settingsShellAnimationDimReduced` | de | K | Matches English; Bewegung reduzieren matches settingsShellReducedMotion label. |  |
| `settingsShellAnimationDimReduced` | es | K | 'Reducir movimiento' matches the label in this locale. |  |
| `settingsShellAnimationDimReduced` | vi | K | Matches English. |  |
| `settingsShellAnimationDimSystem` | ko | K | Matches English meaning (OS reduced-motion preference). |  |
| `settingsShellAnimationDimSystem` | ja | K | Matches English. |  |
| `settingsShellAnimationDimSystem` | cn | K | matches English and uses the same 减少动态效果 term. |  |
| `settingsShellAnimationDimSystem` | zh-Hant | K | Matches English; OS source stated. |  |
| `settingsShellAnimationDimSystem` | de | K | Matches English: system preference read, setting unused. |  |
| `settingsShellAnimationDimSystem` | es | K | Matches English; system preference stated correctly. |  |
| `settingsShellAnimationDimSystem` | vi | K | Matches English. |  |
| `settingsShellAnimationSeconds` | ko | K | Correct unit text, interpolation intact. |  |
| `settingsShellAnimationSeconds` | ja | K | Interpolation intact, natural unit. |  |
| `settingsShellAnimationSeconds` | cn | K | unit text 秒 is correct; interpolation intact. |  |
| `settingsShellAnimationSeconds` | zh-Hant | K | Interpolation preserved, 秒 correct and matches sibling Instant label. |  |
| `settingsShellAnimationSeconds` | de | K | 's' unit with space is standard and matches Sofort (0 s). |  |
| `settingsShellAnimationSeconds` | es | K | Numeric unit display, interpolation exact. |  |
| `settingsShellAnimationSeconds` | vi | K | Numeric unit text, same as sibling 'Tức thì (0 s)'. |  |
| `settingsShellAssetRem` | ko | K | CSS unit kept as-is, interpolation intact. |  |
| `settingsShellAssetRem` | ja | K | CSS unit kept as-is. |  |
| `settingsShellAssetRem` | cn | K | CSS unit rem kept as in English; interpolation intact. |  |
| `settingsShellAssetRem` | zh-Hant | K | CSS unit kept as in English. |  |
| `settingsShellAssetRem` | de | K | CSS unit rem kept as-is. |  |
| `settingsShellAssetRem` | es | K | CSS unit kept, interpolation exact. |  |
| `settingsShellAssetRem` | vi | K | CSS unit kept. |  |
| `settingsShellBackToChat` | ko | K | Matches English; 와(과) particle handles any name. |  |
| `settingsShellBackToChat` | ja | K | Matches English; interpolation intact. |  |
| `settingsShellBackToChat` | cn | K | natural cn; ${name} interpolation kept; works as aria label. |  |
| `settingsShellBackToChat` | zh-Hant | K | Correct, name interpolated; fits button and accessible name. |  |
| `settingsShellBackToChat` | de | K | Natural, interpolation intact, fits a header back button. |  |
| `settingsShellBackToChat` | es | K | Concise back label with name; matches English. |  |
| `settingsShellBackToChat` | vi | K | Matches English, name interpolation intact. |  |
| `settingsShellCloseButtonPhone` | ko | K | Matches English; states not applied on phone. |  |
| `settingsShellCloseButtonPhone` | ja | K | Matches English. |  |
| `settingsShellCloseButtonPhone` | cn | K | matches English; states size applies to larger screens only. |  |
| `settingsShellCloseButtonPhone` | zh-Hant | K | Matches English. |  |
| `settingsShellCloseButtonPhone` | de | K | Matches English; concise note. |  |
| `settingsShellCloseButtonPhone` | es | K | Matches English meaning. |  |
| `settingsShellCloseButtonPhone` | vi | K | Matches English. |  |
| `settingsShellDataEncryptSlow` | ko | K | Matches English, including duration estimate. |  |
| `settingsShellDataEncryptSlow` | ja | K | Matches English as it stands. |  |
| `settingsShellDataEncryptSlow` | cn | K | faithful to English; no added claim. |  |
| `settingsShellDataEncryptSlow` | zh-Hant | K | Matches English as it stands. |  |
| `settingsShellDataEncryptSlow` | de | K | Faithful to English; defect is in the source wording. |  |
| `settingsShellDataEncryptSlow` | es | K | Faithful to English; no added claims. |  |
| `settingsShellDataEncryptSlow` | vi | K | Matches English, no unguaranteed claim beyond the source. |  |
| `settingsShellDataKindUsage` | ko | K | Short kind label, matches English. |  |
| `settingsShellDataKindUsage` | ja | K | Matches English. |  |
| `settingsShellDataKindUsage` | cn | K | matches English kind label; 模型价格 fine. |  |
| `settingsShellDataKindUsage` | zh-Hant | K | Matches English; kind label fits the joined list. |  |
| `settingsShellDataKindUsage` | de | K | Matches English; used as comma-joined kind label. |  |
| `settingsShellDataKindUsage` | es | K | Matches English kind label. |  |
| `settingsShellDataKindUsage` | vi | K | Matches English; 'mô hình' correct. |  |
| `settingsShellDataLeaveOutAlternatives` | ko | K | Matches English incl. branch counts and 'rest left out'; Korean needs no plural split. |  |
| `settingsShellDataLeaveOutAlternatives` | ja | K | Both branches match English; counts and the rest-left-out distinction preserved. |  |
| `settingsShellDataLeaveOutAlternatives` | cn | K | matches English for zero and positive branch counts; plural neutral in Chinese; (Branch) literal kept. |  |
| `settingsShellDataLeaveOutAlternatives` | zh-Hant | K | Matches English; all branch/left-out distinctions kept, 備選回覆 consistent with kind label. |  |
| `settingsShellDataLeaveOutAlternatives` | de | K | Matches English incl. count and branch forms and 'rest left out'; quotes and tokens intact. |  |
| `settingsShellDataLeaveOutAlternatives` | es | K | Both branches match English; count plurals correct, '(Branch)' preserved. |  |
| `settingsShellDataLeaveOutAlternatives` | vi | K | Both branches and counts preserved; no plural inflection needed. |  |
| `settingsShellDataLeaveOutAppData` | ko | K | Matches English; items interpolation intact. |  |
| `settingsShellDataLeaveOutAppData` | ja | K | Matches English; interpolation intact. |  |
| `settingsShellDataLeaveOutAppData` | cn | K | matches English; items interpolation intact. |  |
| `settingsShellDataLeaveOutAppData` | zh-Hant | K | Matches English; items interpolation preserved. |  |
| `settingsShellDataLeaveOutAppData` | de | K | Matches English; ${items} intact. |  |
| `settingsShellDataLeaveOutAppData` | es | K | Matches English; interpolation exact. |  |
| `settingsShellDataLeaveOutAppData` | vi | K | Matches English, items interpolation intact. |  |
| `settingsShellDataLeaveOutChatDrafts` | ko | K | Matches English; both parts and ' 및 ' join preserved. |  |
| `settingsShellDataLeaveOutChatDrafts` | ja | K | Both parts and 'and' join match English; separator suits ja. |  |
| `settingsShellDataLeaveOutChatDrafts` | cn | K | both parts and 和 join match English; counts correct. |  |
| `settingsShellDataLeaveOutChatDrafts` | zh-Hant | K | Matches English; both parts and joiner preserved, no plural needed in zh. |  |
| `settingsShellDataLeaveOutChatDrafts` | de | K | Singular/plural forms and 'und' join correct for 0, 1, n. |  |
| `settingsShellDataLeaveOutChatDrafts` | es | K | Plural forms for 1/n correct and join ' y ' matches 'and'. |  |
| `settingsShellDataLeaveOutChatDrafts` | vi | K | Both parts and ' và ' join preserved. |  |
| `settingsShellDataLeaveOutConversations` | ko | K | Matches English; 유틸리티/하이브리드 consistent with other ko strings; reads correctly in the confirm too. |  |
| `settingsShellDataLeaveOutConversations` | ja | K | All three fragments match English; also correct as 'what' in the confirm. |  |
| `settingsShellDataLeaveOutConversations` | cn | K | matches English three parts with 和 join; terms match settingsShellDataKindConversations. |  |
| `settingsShellDataLeaveOutConversations` | zh-Hant | K | Matches English; three parts and joiner preserved, wording consistent with kind label. |  |
| `settingsShellDataLeaveOutConversations` | de | K | Matches English; 'von dir' is consistent with du in neighbouring leave-out string (LeaveOutUsage), so no per-string change. |  |
| `settingsShellDataLeaveOutConversations` | es | K | Matches English and the confirm/kind strings in this locale; plurals correct. |  |
| `settingsShellDataLeaveOutConversations` | vi | K | All three parts and join preserved; fits the confirm sentence. |  |
| `settingsShellDataLeaveOutForkChat` | ko | K | Matches English; count and kinds interpolations intact. |  |
| `settingsShellDataLeaveOutForkChat` | ja | K | Matches English; count and kinds interpolations intact. |  |
| `settingsShellDataLeaveOutForkChat` | cn | K | matches English; count and kinds interpolations intact. |  |
| `settingsShellDataLeaveOutForkChat` | zh-Hant | K | Matches English; count and kinds interpolations kept. |  |
| `settingsShellDataLeaveOutForkChat` | de | K | Matches English; singular and plural chat forms correct. |  |
| `settingsShellDataLeaveOutForkChat` | es | K | Matches English; count plurals correct. |  |
| `settingsShellDataLeaveOutForkChat` | vi | K | Matches English; singular/plural collapse is correct in Vietnamese. |  |
| `settingsShellDataLeaveOutMcpServers` | ko | K | Matches English, including the secrets that are left out. |  |
| `settingsShellDataLeaveOutMcpServers` | ja | K | Matches English; secrets mentioned; MCP spacing varies across the file. |  |
| `settingsShellDataLeaveOutMcpServers` | cn | K | matches English; 机密值 for secrets keeps the consequence; no plural needed. |  |
| `settingsShellDataLeaveOutMcpServers` | zh-Hant | K | Matches English; zh needs no singular form. |  |
| `settingsShellDataLeaveOutMcpServers` | de | K | Singular/plural correct; secrets kept as 'geheimen Werte'. |  |
| `settingsShellDataLeaveOutMcpServers` | es | K | Matches English, plural correct, secrets mentioned. |  |
| `settingsShellDataLeaveOutMcpServers` | vi | K | Matches English; secrets consequence preserved, no singular form needed. |  |
| `settingsShellDataLeaveOutNamed` | ko | K | Matches English; 외 N개 is the standard 'and N more'. |  |
| `settingsShellDataLeaveOutNamed` | ja | K | Matches English; join and more-count preserved. |  |
| `settingsShellDataLeaveOutNamed` | cn | K | matches English; names join and more count preserved with 另有 N 项. |  |
| `settingsShellDataLeaveOutNamed` | zh-Hant | K | Matches English; names, more-count and join expression exact. |  |
| `settingsShellDataLeaveOutNamed` | de | K | Matches English; 'und N weitere' correct. |  |
| `settingsShellDataLeaveOutNamed` | es | K | Matches English; 'y N más' correct. |  |
| `settingsShellDataLeaveOutNamed` | vi | K | Matches English, interpolations intact. |  |
| `settingsShellDataLeaveOutPresetLocks` | ko | K | Matches English. |  |
| `settingsShellDataLeaveOutPresetLocks` | ja | K | Matches English. |  |
| `settingsShellDataLeaveOutPresetLocks` | cn | K | matches English; 预设字段锁定 consistent with 预设. |  |
| `settingsShellDataLeaveOutPresetLocks` | zh-Hant | K | Matches English; 預設集 consistent with kind label. |  |
| `settingsShellDataLeaveOutPresetLocks` | de | K | Matches English; Voreinstellungen consistent with settingsShellDataKindPresetLocks. |  |
| `settingsShellDataLeaveOutPresetLocks` | es | K | Plural forms correct; term 'preset' consistent. |  |
| `settingsShellDataLeaveOutPresetLocks` | vi | K | Matches English; term equals settingsShellDataKindPresetLocks label. |  |
| `settingsShellDataLeaveOutSkillLibrary` | ko | K | Matches English count/limits logic; Korean has no plural split and joins with 및 like sibling keys. |  |
| `settingsShellDataLeaveOutSkillLibrary` | ja | K | Matches English, count and limits branches intact, joined with 、. |  |
| `settingsShellDataLeaveOutSkillLibrary` | cn | K | Matches English, structure and join kept; terms match settingsShellDataKindSkillLibrary. |  |
| `settingsShellDataLeaveOutSkillLibrary` | zh-Hant | K | Matches English; terms 技能庫 and 你 consistent with neighbours. |  |
| `settingsShellDataLeaveOutSkillLibrary` | de | R | Meaning matches English; only 'von dir' is du, and the leave-out sheet block has no Sie neighbours, so block register question. |  |
| `settingsShellDataLeaveOutSkillLibrary` | es | K | Matches English, singular/plural and 'y' join preserved. |  |
| `settingsShellDataLeaveOutSkillLibrary` | vi | K | Matches English, joins entries and limits; term matches Kind label. |  |
| `settingsShellDataLeaveOutSlashCommands` | ko | K | Matches English, including unreadable-included parenthetical; term matches settingsShellDataKindSlashCommands. |  |
| `settingsShellDataLeaveOutSlashCommands` | ja | K | Matches English; unreadable parenthetical preserved as included count. |  |
| `settingsShellDataLeaveOutSlashCommands` | cn | K | Matches English; unreadable-in-count parenthetical preserved; 斜杠命令 matches other cn keys. |  |
| `settingsShellDataLeaveOutSlashCommands` | zh-Hant | K | Matches English including the unreadable parenthetical; terms effective. |  |
| `settingsShellDataLeaveOutSlashCommands` | de | K | 'N davon kann diese Version nicht lesen': subject is 'diese Version' (singular), so 'kann' is correct for every count. 'können' would be un... |  |
| `settingsShellDataLeaveOutSlashCommands` | es | K | Matches English incl. unreadable parenthetical; count is included, plural handled. |  |
| `settingsShellDataLeaveOutSlashCommands` | vi | K | Matches English, includes unreadable parenthetical; consistent with Kind label. |  |
| `settingsShellDataLeaveOutTaskParameters` | ko | A | English changed: now names the per-task parameters of N presets as the omitted item, not the presets themselves. | (count) => &#96;작업별 매개변수가 있는 프리셋 ${count}개&#96; -> (count: number) => &#96;프리셋 ${count}개의 작업별 매개변수&#96; |
| `settingsShellDataLeaveOutTaskParameters` | ja | A | English now says per-task parameters of N presets; current ja reads as the presets themselves being left out. Rewritten to match new Englis... | (count) => &#96;タスク別パラメータを持つプリセット ${count} 件&#96; -> (count: number) => &#96;${count} 件のプリセットのタスク別パラメータ&#96; |
| `settingsShellDataLeaveOutTaskParameters` | cn | A | English changed: now names the per-task parameters of N presets, not the presets; current text reads as presets being left out. | (count) => &#96;${count} 个带有各任务参数的预设&#96; -> (count: number) => &#96;${count} 个预设的各任务参数&#96; |
| `settingsShellDataLeaveOutTaskParameters` | zh-Hant | A | New English names the per-task parameters as what is left out; current text reads as presets omitted. Term 各任務參數 matches settingsShellDataK... | (count) => &#96;${count} 個帶有各任務參數的預設集&#96; -> (count: number) => &#96;${count} 個預設集的各任務參數&#96; |
| `settingsShellDataLeaveOutTaskParameters` | de | A | English changed: now names the per-task parameters of presets as the left-out item, not the presets; no du/Sie pronoun involved. | (count) => count === 1 ? '1 Voreinstellung mit Parametern pro Aufgabe' : &#96;${count} Voreinstellungen mit Parametern pro Aufgabe&#96; -> (count: number) => count === 1 ? 'Parameter pro Aufgabe von 1 Voreinstellung' : &#96;Parameter pro Aufgabe von ${count} Voreinstellungen&#96; |
| `settingsShellDataLeaveOutTaskParameters` | es | A | English changed: now names the per-task parameters as the omitted data, not the presets. Keeps 'preset' term and plural logic. | (count) => count === 1 ? '1 preset con parámetros por tarea' : &#96;${count} presets con parámetros por tarea&#96; -> (count: number) => count === 1 ? 'parámetros por tarea de 1 preset' : &#96;parámetros por tarea de ${count} presets&#96; |
| `settingsShellDataLeaveOutTaskParameters` | vi | A | English changed: item now names the per-task parameters of N presets, not the presets. Vietnamese must follow that order. | (count) => &#96;${count} cài đặt trước có tham số theo tác vụ&#96; -> (count: number) => &#96;tham số theo tác vụ của ${count} cài đặt trước&#96; |
| `settingsShellDataLeaveOutTaskPresets` | ko | K | Matches English; terms match settingsShellDataKindTaskPresets. |  |
| `settingsShellDataLeaveOutTaskPresets` | ja | K | Matches English including Hybrid persona note. |  |
| `settingsShellDataLeaveOutTaskPresets` | cn | K | Matches English; 人设 is the cn term for persona. |  |
| `settingsShellDataLeaveOutTaskPresets` | zh-Hant | K | Matches English; 人設 and 預設集 consistent with the file. |  |
| `settingsShellDataLeaveOutTaskPresets` | de | K | Matches English, singular/plural correct, term 'Aufgaben-Presets' matches kind label. |  |
| `settingsShellDataLeaveOutTaskPresets` | es | K | Matches English; plural and Hybrid persona note preserved. Preajuste vs preset mix is taste-level. |  |
| `settingsShellDataLeaveOutTaskPresets` | vi | K | Matches English; persona Kết hợp consistent with Kind label. |  |
| `settingsShellDataLeaveOutThemePacks` | ko | K | Matches English and Kind label term. |  |
| `settingsShellDataLeaveOutThemePacks` | ja | K | Matches English, standard term. |  |
| `settingsShellDataLeaveOutThemePacks` | cn | K | Matches English, no unguaranteed claim. |  |
| `settingsShellDataLeaveOutThemePacks` | zh-Hant | K | Matches English, no plural issue in Chinese. |  |
| `settingsShellDataLeaveOutThemePacks` | de | K | Matches English and the kind label 'Theme-Pakete'; plural correct. |  |
| `settingsShellDataLeaveOutThemePacks` | es | K | Matches English, plural correct. |  |
| `settingsShellDataLeaveOutThemePacks` | vi | K | Matches English and Kind label 'Gói giao diện'. |  |
| `settingsShellDataLeaveOutTitle` | ko | K | Matches English; 합니다 register matches the rest of the leave-out sheet. |  |
| `settingsShellDataLeaveOutTitle` | ja | K | Matches English meaning, no unguaranteed claim. |  |
| `settingsShellDataLeaveOutTitle` | cn | K | Matches English meaning; 省略 conveys leaves out. |  |
| `settingsShellDataLeaveOutTitle` | zh-Hant | K | Matches English meaning; 省略 and 應用程式 consistent. |  |
| `settingsShellDataLeaveOutTitle` | de | K | Matches English, neutral, no pronoun. |  |
| `settingsShellDataLeaveOutTitle` | es | K | Matches English meaning and uses 'aplicación' consistently. |  |
| `settingsShellDataLeaveOutTitle` | vi | K | Matches English meaning and register. |  |
| `settingsShellDataLeaveOutUsage` | ko | K | Matches English meaning and sibling Kind label. |  |
| `settingsShellDataLeaveOutUsage` | ja | K | Matches English. |  |
| `settingsShellDataLeaveOutUsage` | cn | K | Matches English; consistent terms. |  |
| `settingsShellDataLeaveOutUsage` | zh-Hant | K | Matches English; 你 consistent with this flow. |  |
| `settingsShellDataLeaveOutUsage` | de | R | Meaning matches; 'von dir' is du but surrounding leave-out sheet strings have no Sie neighbours, so block register question. |  |
| `settingsShellDataLeaveOutUsage` | es | K | Matches English, tú register consistent. |  |
| `settingsShellDataLeaveOutUsage` | vi | K | Matches English; 'mô hình' used correctly. |  |
| `settingsShellDataLeaveOutWorkspaces` | ko | K | Matches English and Kind label term. |  |
| `settingsShellDataLeaveOutWorkspaces` | ja | K | Matches English. |  |
| `settingsShellDataLeaveOutWorkspaces` | cn | K | Matches English; 工具工作区 consistent with utility. |  |
| `settingsShellDataLeaveOutWorkspaces` | zh-Hant | K | Matches English, count preserved. |  |
| `settingsShellDataLeaveOutWorkspaces` | de | K | Matches English and kind label 'Dienstprogramm-Arbeitsbereiche'; plural correct. |  |
| `settingsShellDataLeaveOutWorkspaces` | es | K | Matches English and the Kind label 'Espacios de trabajo de utilidad'. |  |
| `settingsShellDataLeaveOutWorkspaces` | vi | K | Matches English and Kind label. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | ko | A | Register: 있어요 sits inside a 합니다 leave-out sheet/confirm (Title, Stays, Alternatives); align to 있습니다. | (count, names, more) => &#96;이 중 ${count}개에 스킬, MCP 서버, 거부 규칙, 훅, 스크립트, 프리셋 또는 연결된 폴더가 있어요: ${names.join(', ')}${mo... -> (count: number, names: string[], more: number) => &#96;이 중 ${count}개에 스킬, MCP 서버, 거부 규칙, 훅, 스크립트, 프리셋 또는 연결된 폴더가 있습니다: ${names.join(', ')}${mo... |
| `settingsShellDataLeaveOutWorkspacesConfigured` | ja | K | Matches English; all interpolations and 'and N more' branch preserved. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | cn | K | Matches English; names.join and more>0 branch preserved. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | zh-Hant | K | Matches English, all items, count, names and 'more' branch preserved. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | de | K | Matches English incl. singular/plural verb, all listed kinds and 'und N weitere'; interpolations intact. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | es | K | Matches English; count agreement and 'y N más' preserved. |  |
| `settingsShellDataLeaveOutWorkspacesConfigured` | vi | K | Matches English; interpolations intact; Vietnamese needs no singular/plural split. |  |
| `settingsShellDataLeftOutRepeat` | ko | K | Matches English; labels are kind names. |  |
| `settingsShellDataLeftOutRepeat` | ja | K | Matches English. |  |
| `settingsShellDataLeftOutRepeat` | cn | K | Matches English, no added claim. |  |
| `settingsShellDataLeftOutRepeat` | zh-Hant | K | Matches English; interpolation intact. |  |
| `settingsShellDataLeftOutRepeat` | de | K | Matches English, no unguaranteed claim. |  |
| `settingsShellDataLeftOutRepeat` | es | K | Matches English, no unguaranteed claim. |  |
| `settingsShellDataLeftOutRepeat` | vi | K | Matches English, no unguaranteed claim. |  |
| `settingsShellDataScopePartialHint` | ko | K | Matches English list of saved and unsaved media; no loss of distinction. |  |
| `settingsShellDataScopePartialHint` | ja | K | Matches English list of saved and unsaved items. |  |
| `settingsShellDataScopePartialHint` | cn | A | Wrong term: cn uses 人设 for persona everywhere; 角色（Persona） reads as character and leaves English in. | 保存数据、头像图片、用户和角色（Persona）图标、背景，以及文件夹和预设图片。表情图片、附加资源、语音文件、聊天图片和其他媒体不会被保存。 -> 保存数据、头像图片、用户和人设图标、背景，以及文件夹和预设图片。表情图片、附加资源、语音文件、聊天图片和其他媒体不会被保存。 |
| `settingsShellDataScopePartialHint` | zh-Hant | A | Wrong term: persona is 人設 everywhere else in this locale; 角色（Persona） reads as character and leaves English mixed in. | 儲存資料、頭像圖片、使用者與角色（Persona）圖示、背景，以及資料夾與預設集圖片。表情圖片、附加資源、語音檔案、聊天圖片和其他媒體不會被儲存。 -> 儲存資料、頭像圖片、使用者與人設圖示、背景，以及資料夾與預設集圖片。表情圖片、附加資源、語音檔案、聊天圖片和其他媒體不會被儲存。 |
| `settingsShellDataScopePartialHint` | de | K | Complete and matches English, including what is not saved. |  |
| `settingsShellDataScopePartialHint` | es | K | Complete and faithful, saved/not-saved distinction kept. |  |
| `settingsShellDataScopePartialHint` | vi | K | Matches English including saved and not-saved lists; 'tài sản' is the file's asset term. |  |
| `settingsShellDataScopeSettingsHint` | ko | K | Matches English, keeps the cannot-replace-full-backup consequence. |  |
| `settingsShellDataScopeSettingsHint` | ja | K | Keeps every exclusion and the full-backup caveat from English. |  |
| `settingsShellDataScopeSettingsHint` | cn | K | Matches English including what is not saved. |  |
| `settingsShellDataScopeSettingsHint` | zh-Hant | K | Matches English, all omissions preserved. |  |
| `settingsShellDataScopeSettingsHint` | de | R | Meaning matches; 'deine' is du, and sibling Data hints (ScopeFullRtbHint) are du too, so whole du block, not converted. |  |
| `settingsShellDataScopeSettingsHint` | es | K | Faithful, keeps list of what is not saved and full-backup consequence. |  |
| `settingsShellDataScopeSettingsHint` | vi | K | Matches English and keeps the 'cannot replace full backup' consequence. |  |
| `settingsShellFirstPagesDimmed` | ko | K | Matches English; uses maintainer term 첫 메시지. |  |
| `settingsShellFirstPagesDimmed` | ja | K | Matches English; 最初のメッセージ is the file's established term. |  |
| `settingsShellFirstPagesDimmed` | cn | K | Matches English; 初始消息 and 滑动 match cn terms. |  |
| `settingsShellFirstPagesDimmed` | zh-Hant | K | Matches English; 開局訊息 consistent with the file's first-message term. |  |
| `settingsShellFirstPagesDimmed` | de | K | Matches English; 'Wischen' matches the swipe term. |  |
| `settingsShellFirstPagesDimmed` | es | K | Matches English. |  |
| `settingsShellFirstPagesDimmed` | vi | K | Matches English; swipe term matches jump link. |  |
| `settingsShellHkAlso` | ko | K | Matches English; quoting matches other Hk strings. |  |
| `settingsShellHkAlso` | ja | K | Matches English. |  |
| `settingsShellHkAlso` | cn | K | Matches English, interpolation intact. |  |
| `settingsShellHkAlso` | zh-Hant | K | Matches English; zh-Hant 「」 quoting local. |  |
| `settingsShellHkAlso` | de | K | Matches English, quotes and interpolation intact. |  |
| `settingsShellHkAlso` | es | K | Matches English, quotes straight and interpolation exact. |  |
| `settingsShellHkAlso` | vi | K | Matches English; interpolation intact. |  |
| `settingsShellHkConflict` | ko | K | Matches English; 'already assigned to' fits both key and preset-slot contexts. |  |
| `settingsShellHkConflict` | ja | K | Matches English; works for key and slot conflicts. |  |
| `settingsShellHkConflict` | cn | K | Matches English; works for key and slot callers. |  |
| `settingsShellHkConflict` | zh-Hant | K | Matches English and works for key and slot conflicts. |  |
| `settingsShellHkConflict` | de | K | Matches English; works for key and slot conflicts. |  |
| `settingsShellHkConflict` | es | K | Matches English; works for key and slot conflicts. |  |
| `settingsShellHkConflict` | vi | K | Matches English; fits both key and slot swap contexts. |  |
| `settingsShellHkDupBanner` | ko | K | Matches English count; no plural split needed in Korean. |  |
| `settingsShellHkDupBanner` | ja | K | Matches English; counter style consistent with neighbouring hotkey strings. |  |
| `settingsShellHkDupBanner` | cn | K | Matches English; no plural distinction needed in Chinese. |  |
| `settingsShellHkDupBanner` | zh-Hant | K | Matches English; no plural needed, 快速鍵 consistent. |  |
| `settingsShellHkDupBanner` | de | K | Singular/plural correct, 'Tastenkürzel' consistent. |  |
| `settingsShellHkDupBanner` | es | K | Plural correct for 1 and many. |  |
| `settingsShellHkDupBanner` | vi | K | Matches English; no plural split needed in Vietnamese. |  |
| `settingsShellHkFixed` | ko | K | Matches English and keeps chord interpolation. |  |
| `settingsShellHkFixed` | ja | K | Matches English. |  |
| `settingsShellHkFixed` | cn | K | Matches English, short and effective. |  |
| `settingsShellHkFixed` | zh-Hant | K | Matches English and the 固定按鍵 group label. |  |
| `settingsShellHkFixed` | de | K | Matches English; chord interpolation intact. |  |
| `settingsShellHkFixed` | es | K | Matches English. |  |
| `settingsShellHkFixed` | vi | K | Matches English, concise label. |  |
| `settingsShellHkMoreFor` | ko | K | Short aria-label, matches English. |  |
| `settingsShellHkMoreFor` | ja | K | Effective aria label. |  |
| `settingsShellHkMoreFor` | cn | K | Matches English aria label. |  |
| `settingsShellHkMoreFor` | zh-Hant | K | Matches English aria-label; concise. |  |
| `settingsShellHkMoreFor` | de | K | Matches English aria-label. |  |
| `settingsShellHkMoreFor` | es | K | Effective aria label, matches English. |  |
| `settingsShellHkMoreFor` | vi | K | Matches English aria label. |  |
| `settingsShellHkPresetSlot` | ko | K | Label matches English and Korean preset term. |  |
| `settingsShellHkPresetSlot` | ja | K | Matches English; fine as label and swap value. |  |
| `settingsShellHkPresetSlot` | cn | K | Matches English; 预设槽位 consistent with other cn keys. |  |
| `settingsShellHkPresetSlot` | zh-Hant | K | Matches group label 預設集插槽 and English. |  |
| `settingsShellHkPresetSlot` | de | K | Matches English and 'Voreinstellungs-Slots' group label used in the hotkey screen. |  |
| `settingsShellHkPresetSlot` | es | K | Matches English; 'preset' is the dominant es term. |  |
| `settingsShellHkPresetSlot` | vi | K | Matches English; 'cài đặt trước' is dominant preset term. |  |
| `settingsShellHkResetAllDone` | ko | K | Matches English result and count. |  |
| `settingsShellHkResetAllDone` | ja | K | Matches English; no plural issue in Japanese. |  |
| `settingsShellHkResetAllDone` | cn | K | Matches English, count preserved. |  |
| `settingsShellHkResetAllDone` | zh-Hant | K | Matches English; count preserved. |  |
| `settingsShellHkResetAllDone` | de | K | Matches English; singular/plural correct. |  |
| `settingsShellHkResetAllDone` | es | K | Matches English, plural agreement correct. |  |
| `settingsShellHkResetAllDone` | vi | K | Matches English result and count. |  |
| `settingsShellHkResetAllQ` | ko | K | Matches English confirm question and count. |  |
| `settingsShellHkResetAllQ` | ja | K | Matches English question. |  |
| `settingsShellHkResetAllQ` | cn | K | Matches English question. |  |
| `settingsShellHkResetAllQ` | zh-Hant | K | Matches English confirm question; count preserved. |  |
| `settingsShellHkResetAllQ` | de | K | Matches English question, count preserved. |  |
| `settingsShellHkResetAllQ` | es | K | Matches English, inverted question marks and plural correct. |  |
| `settingsShellHkResetAllQ` | vi | K | Matches English question and count. |  |
| `settingsShellHkSlotFor` | ko | K | Screen-reader label matches English. |  |
| `settingsShellHkSlotFor` | ja | K | Matches English screen-reader label. |  |
| `settingsShellHkSlotFor` | cn | K | Matches English label. |  |
| `settingsShellHkSlotFor` | zh-Hant | K | Matches English label and the slot terms. |  |
| `settingsShellHkSlotFor` | de | K | Matches English and hotkey screen term. |  |
| `settingsShellHkSlotFor` | es | K | Matches English; consistent with HkPresetSlot term. |  |
| `settingsShellHkSlotFor` | vi | K | Matches English; slot term matches HkPresetSlot. |  |
| `settingsShellHkSwapOutcome` | ko | A | Ko adds '키' absent in English; second argument can be a preset slot or None in the slot swap, so '키:' is wrong there. | (name, chord) => &#96;바꾸면 ‘${name}’ 키: ${chord}&#96; -> (name: string, chord: string) => &#96;바꾸면 ‘${name}’: ${chord}&#96; |
| `settingsShellHkSwapOutcome` | ja | K | Ja phrasing reads correctly whether the second argument is a chord, slot label or 'None'. |  |
| `settingsShellHkSwapOutcome` | cn | K | Faithful to English; second argument is not always a chord (English issue), cn wording 使用：x works for chord, slot or None. |  |
| `settingsShellHkSwapOutcome` | zh-Hant | K | Matches English; ambiguity of second argument is an English/caller matter, wording stays neutral. |  |
| `settingsShellHkSwapOutcome` | de | K | 'erhält' fits both chords and slot/None values; matches English. |  |
| `settingsShellHkSwapOutcome` | es | K | Matches English and reads correctly for chords and slot values. |  |
| `settingsShellHkSwapOutcome` | vi | K | Matches English; interpolations intact and wording fits chord or slot value. |  |
| `settingsShellInputIrisHint` | ko | K | Matches English data-flow disclosure; term 기타 보조 matches OtherAx label (not verified here). |  |
| `settingsShellInputIrisHint` | ja | K | Matches English data-flow disclosure; 補助モデル matches optAxModel. |  |
| `settingsShellInputIrisHint` | cn | A | Pronoun: the Input settings flow uses 你 (e.g. 你已向上滚动); only this hint uses 您. | 在新聊天界面（预览）中显示 Iris 按钮，仅适用于单个角色。向 Iris 提问时，您与 Iris 的对话，以及 Iris 读取的当前角色数据和当前聊天，会发送到其他辅助模型；其他辅助为空时，则发送到辅助模型。 -> 在新聊天界面（预览）中显示 Iris 按钮，仅适用于单个角色。向 Iris 提问时，你与 Iris 的对话，以及 Iris 读取的当前角色数据和当前聊天，会发送到其他辅助模型；其他辅助为空时，则发送到辅助模型。 |
| `settingsShellInputIrisHint` | zh-Hant | A | Register: neighbouring Input settings hints use 你; this one uses 您. Meaning and data-sent disclosure unchanged. | 在新聊天畫面（預覽）中顯示 Iris 按鈕，僅適用於單一角色。向 Iris 提問時，您與 Iris 的對話，以及 Iris 讀取的目前角色資料和目前聊天，會傳送到其他輔助模型；其他輔助為空時，則傳送到輔助模型。 -> 在新聊天畫面（預覽）中顯示 Iris 按鈕，僅適用於單一角色。向 Iris 提問時，你與 Iris 的對話，以及 Iris 讀取的目前角色資料和目前聊天，會傳送到其他輔助模型；其他輔助為空時，則傳送到輔助模型。 |
| `settingsShellInputIrisHint` | de | K | Matches English incl. data sent and OtherAx fallback; Sie matches adjacent SwipeHint. |  |
| `settingsShellInputIrisHint` | es | K | Faithful incl. data-sent consequence; 'Otros auxiliares' matches file term. |  |
| `settingsShellInputIrisHint` | vi | A | Inconsistent term: the Auxiliary Model label is 'Mô hình phụ trợ', not 'mô hình phụ' (same text in the irisPrivacy entry already uses it). | ...ác, hoặc đến mô hình phụ khi Phụ trợ khác để trống... -> ...ác, hoặc đến mô hình phụ trợ khi Phụ trợ khác để trống... |
| `settingsShellInputIrisPersonaHint` | ko | K | Matches English meaning. |  |
| `settingsShellInputIrisPersonaHint` | ja | K | Matches English, no added claims. |  |
| `settingsShellInputIrisPersonaHint` | cn | K | Matches English; no pronoun or term conflict. |  |
| `settingsShellInputIrisPersonaHint` | zh-Hant | K | Matches English; no pronoun, terms consistent. |  |
| `settingsShellInputIrisPersonaHint` | de | K | Matches English; term 'Einfacher Assistent' matches the choice label. |  |
| `settingsShellInputIrisPersonaHint` | es | K | Matches English, terms match the choice labels. |  |
| `settingsShellInputIrisPersonaHint` | vi | K | Matches English; terms match choice labels. |  |
| `settingsShellLangTranslangHint` | ko | K | Matches English; states app language unchanged. |  |
| `settingsShellLangTranslangHint` | ja | K | Matches English meaning, if slightly stiff; not a rule violation. |  |
| `settingsShellLangTranslangHint` | cn | K | Matches English; 你 consistent. |  |
| `settingsShellLangTranslangHint` | zh-Hant | K | Matches English; 你 consistent. |  |
| `settingsShellLangTranslangHint` | de | R | Meaning matches; du ('du übersetzt', 'Deine') and neighbour LangPending is du too, so du block, not converted. |  |
| `settingsShellLangTranslangHint` | es | K | Matches English. |  |
| `settingsShellLangTranslangHint` | vi | K | Matches English and keeps 'language unchanged' statement. |  |
| `settingsShellLowPowerDesc` | ko | K | Matches English list of effects. |  |
| `settingsShellLowPowerDesc` | ja | K | Matches English. |  |
| `settingsShellLowPowerDesc` | cn | K | Matches English. |  |
| `settingsShellLowPowerDesc` | zh-Hant | K | Matches English, effective. |  |
| `settingsShellLowPowerDesc` | de | K | Matches English, impersonal. |  |
| `settingsShellLowPowerDesc` | es | K | Matches English. |  |
| `settingsShellLowPowerDesc` | vi | K | Matches English effects list. |  |
| `settingsShellModesBanner` | ko | K | Matches English and sibling Modes strings. |  |
| `settingsShellModesBanner` | ja | K | Matches English; ホーム consistent with modes keys. |  |
| `settingsShellModesBanner` | cn | K | Matches English; 主页 consistent. |  |
| `settingsShellModesBanner` | zh-Hant | K | Matches English; 首頁 consistent. |  |
| `settingsShellModesBanner` | de | K | Matches English; 'Startseite' consistent with ModesNote. |  |
| `settingsShellModesBanner` | es | K | Matches English; 'Inicio' consistent with other Modes strings. |  |
| `settingsShellModesBanner` | vi | K | Matches English; interpolation intact. |  |
| `settingsShellModesDescHybrid` | ko | K | Matches English; sibling descs use same register. |  |
| `settingsShellModesDescHybrid` | ja | K | Matches English. |  |
| `settingsShellModesDescHybrid` | cn | K | Matches English; 人设 correct term. |  |
| `settingsShellModesDescHybrid` | zh-Hant | K | Matches English; 助理 and 人設 consistent with file. |  |
| `settingsShellModesDescHybrid` | de | R | Meaning matches English; 'von dir' is du, but the whole Modes block (Note, BannerSub) is du, so no register conversion. |  |
| `settingsShellModesDescHybrid` | es | A | Meaning: 'habla con la persona' reads as speaking to a person; English says speaks in a persona. 'habla como' fixes it. | Trabaja en escritura o código con un asistente que habla con la persona que tú definas -> Trabaja en escritura o código con un asistente que habla como la persona que tú definas |
| `settingsShellModesNote` | ko | K | Matches English and the enforced last-visible rule. |  |
| `settingsShellModesNote` | ja | K | Matches English and enforced rule. |  |
| `settingsShellModesNote` | cn | K | Matches English, rule preserved. |  |
| `settingsShellModesNote` | zh-Hant | K | Matches English rule that at least one mode stays visible. |  |
| `settingsShellModesNote` | de | R | Matches English; 'Wähle' is du, same du block as BannerSub with no Sie neighbours, so block conversion is for the maintainer. |  |
| `settingsShellModesNote` | es | K | Matches English and the lock text 'Uno debe seguir visible'. |  |
| `settingsShellModesNote` | vi | K | Matches English, rule enforced by lockOf; Vietnamese is natural and consistent with ModesLockLast. |  |
| `settingsShellModesStatusSome` | ko | K | Matches English counts (1 or 2 of 3). |  |
| `settingsShellModesStatusSome` | ja | K | Matches English count of 3. |  |
| `settingsShellModesStatusSome` | cn | K | Matches English, count and names preserved. |  |
| `settingsShellModesStatusSome` | zh-Hant | K | Matches English; count and names preserved. |  |
| `settingsShellModesStatusSome` | de | K | Matches English; count and names preserved. |  |
| `settingsShellModesStatusSome` | es | K | Matches English; count only 1 or 2. |  |
| `settingsShellModesStatusSome` | vi | K | Matches English count and names. |  |
| `settingsShellPersonaActions` | ko | K | Short aria-label matches English. |  |
| `settingsShellPersonaActions` | ja | K | Effective aria label. |  |
| `settingsShellPersonaActions` | cn | K | Matches English aria label. |  |
| `settingsShellPersonaActions` | zh-Hant | K | Matches English aria-label. |  |
| `settingsShellPersonaActions` | de | K | Matches English aria-label. |  |
| `settingsShellPersonaActions` | es | K | Matches English. |  |
| `settingsShellPersonaActions` | vi | K | Matches English aria label. |  |
| `settingsShellPersonaBoundNone` | ko | A | English changed to 'No linked chats found'; ko must say not found rather than none exist (rule: matches English meaning). | 연결한 채팅이 없어요 -> 연결한 채팅을 찾지 못했어요 |
| `settingsShellPersonaBoundNone` | ja | A | English changed to 'No linked chats found'; locale must say none were found, not that none exist. | リンクされたチャットはありません -> リンクされたチャットは見つかりません |
| `settingsShellPersonaBoundNone` | cn | A | New English adds 'found': claim limited to what the listing found (cold-stub characters skipped). | 没有关联的聊天 -> 未找到关联的聊天 |
| `settingsShellPersonaBoundNone` | zh-Hant | A | English now says 'found'; locale must match so it claims only what the listing found. | 沒有連結的聊天 -> 找不到連結的聊天 |
| `settingsShellPersonaBoundNone` | de | A | English changed to 'No linked chats found'; locale must say the new English. | Keine verknüpften Chats -> Keine verknüpften Chats gefunden |
| `settingsShellPersonaBoundNone` | es | A | New English adds 'found'; es must say the listing found none, not that none exist. | Sin chats vinculados -> No se encontraron chats vinculados |
| `settingsShellPersonaBoundNone` | vi | A | English changed to 'No linked chats found'; text must say found/not found, not assert none exist. | Không có cuộc trò chuyện liên kết -> Không tìm thấy cuộc trò chuyện liên kết |
| `settingsShellPersonaBoundNoneActive` | ko | A | English changed to 'No linked chats found'; ko updated to match, suffix unchanged. | 연결한 채팅이 없어요 · 지정 없는 채팅에서 써요 -> 연결한 채팅을 찾지 못했어요 · 지정 없는 채팅에서 써요 |
| `settingsShellPersonaBoundNoneActive` | ja | A | English changed to 'No linked chats found'; ja text updated to match, remainder unchanged. | リンクされたチャットはありません · ペルソナ未指定のチャットで使われます -> リンクされたチャットは見つかりません · ペルソナ未指定のチャットで使われます |
| `settingsShellPersonaBoundNoneActive` | cn | A | New English adds 'found'; also wrong term 身份 for persona, cn uses 人设 elsewhere. The siblings settingsShellPersonaChatsActive and settingsSh... | 没有关联的聊天 · 用于未指定身份的聊天 -> 未找到关联的聊天 · 用于未指定人设的聊天 |
| `settingsShellPersonaBoundNoneActive` | zh-Hant | A | English now says 'found'; 人設 is the persona term here. The siblings settingsShellPersonaChatsActive and settingsShellPersonaChatsActiveOrMo... | 沒有連結的聊天 · 用於未指定身分的聊天 -> 找不到連結的聊天 · 用於未指定人設的聊天 |
| `settingsShellPersonaBoundNoneActive` | de | A | English changed to 'No linked chats found · ...'; locale must say the new English. | Keine verknüpften Chats · wird in Chats ohne festgelegte Persona genutzt -> Keine verknüpften Chats gefunden · wird in Chats ohne festgelegte Persona genutzt |
| `settingsShellPersonaBoundNoneActive` | es | A | New English adds 'found'; es must match. Rest of the text already matches. | Sin chats vinculados · se usa en los chats sin persona asignada -> No se encontraron chats vinculados · se usa en los chats sin persona asignada |
| `settingsShellPersonaBoundNoneActive` | vi | A | English changed to 'No linked chats found'; rest of line already matches, persona term consistent in vi. | Không có cuộc trò chuyện liên kết · dùng cho cuộc trò chuyện chưa chọn persona -> Không tìm thấy cuộc trò chuyện liên kết · dùng cho cuộc trò chuyện chưa chọn persona |
| `settingsShellPersonaBoundQ` | ko | K | Matches English; ambiguity is in the English source. |  |
| `settingsShellPersonaBoundQ` | ja | K | Faithful to English including consequence; ambiguity is in the English source. |  |
| `settingsShellPersonaBoundQ` | cn | K | Matches English; interpolations intact. English next-active vs in-use ambiguity is source-side. |  |
| `settingsShellPersonaBoundQ` | zh-Hant | K | Matches English; count and name preserved. |  |
| `settingsShellPersonaBoundQ` | de | K | Faithful to English and consistent with PersonaNewActive 'aktive Persona'; plural forms correct. |  |
| `settingsShellPersonaBoundQ` | es | K | Faithful to English incl. singular/plural; ambiguity is in English. |  |
| `settingsShellPersonaBoundQ` | vi | K | Matches English meaning and consequence; ambiguity is in the English source. |  |
| `settingsShellPersonaBoundQOrMore` | ko | K | Matches English lower-bound wording; same English ambiguity as BoundQ. |  |
| `settingsShellPersonaBoundQOrMore` | ja | K | Faithful lower-bound variant of BoundQ. |  |
| `settingsShellPersonaBoundQOrMore` | cn | K | Matches English lower-bound wording; same English ambiguity as BoundQ. |  |
| `settingsShellPersonaBoundQOrMore` | zh-Hant | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaBoundQOrMore` | de | K | Faithful lower-bound wording, count 0 never reaches it. |  |
| `settingsShellPersonaBoundQOrMore` | es | K | Faithful lower-bound wording; same English ambiguity as BoundQ. |  |
| `settingsShellPersonaBoundQOrMore` | vi | K | Matches English lower-bound meaning; same English ambiguity as BoundQ. |  |
| `settingsShellPersonaBuilderOtherExample` | ko | K | Placeholder example matches English. |  |
| `settingsShellPersonaBuilderOtherExample` | ja | K | Natural example placeholder matching English. |  |
| `settingsShellPersonaBuilderOtherExample` | cn | K | Matches English example placeholder. |  |
| `settingsShellPersonaBuilderOtherExample` | zh-Hant | K | Matches English example placeholder. |  |
| `settingsShellPersonaBuilderOtherExample` | de | K | Natural example placeholder matching English. |  |
| `settingsShellPersonaBuilderOtherExample` | es | K | Natural example placeholder matching English. |  |
| `settingsShellPersonaBuilderOtherExample` | vi | K | Natural example placeholder matching English. |  |
| `settingsShellPersonaBuilderProgress` | ko | K | Matches English step format. |  |
| `settingsShellPersonaBuilderProgress` | ja | K | Matches English. |  |
| `settingsShellPersonaBuilderProgress` | cn | K | Matches English, three interpolations kept. |  |
| `settingsShellPersonaBuilderProgress` | zh-Hant | K | Matches English, interpolations intact. |  |
| `settingsShellPersonaBuilderProgress` | de | K | Matches English, interpolations intact. |  |
| `settingsShellPersonaBuilderProgress` | es | K | Matches English. |  |
| `settingsShellPersonaBuilderProgress` | vi | K | Matches English; interpolations intact. |  |
| `settingsShellPersonaChats` | ko | K | Matches English count line. |  |
| `settingsShellPersonaChats` | ja | K | Matches English. |  |
| `settingsShellPersonaChats` | cn | K | Matches English; count 0 and 1 read correctly. |  |
| `settingsShellPersonaChats` | zh-Hant | K | Matches English; no plural needed. |  |
| `settingsShellPersonaChats` | de | K | Singular/plural correct; 0 gives '0 verknüpfte Chats'. |  |
| `settingsShellPersonaChats` | es | K | Matches English, plural correct. |  |
| `settingsShellPersonaChats` | vi | K | Matches English count line. |  |
| `settingsShellPersonaChatsActive` | ko | K | Matches English including the no-persona usage note. |  |
| `settingsShellPersonaChatsActive` | ja | K | Matches English. |  |
| `settingsShellPersonaChatsActive` | cn | A | Wrong term: 身份 for persona; cn uses 人设 (homePersonaChipHint). | (count) => &#96;已关联 ${count} 个 · 未指定身份的聊天也会使用&#96; -> (count: number) => &#96;已关联 ${count} 个 · 未指定人设的聊天也会使用&#96; |
| `settingsShellPersonaChatsActive` | zh-Hant | A | Wrong term: persona is 人設 across this screen, not 身分. | (count) => &#96;已連結 ${count} 個 · 未指定身分的聊天也會使用&#96; -> (count: number) => &#96;已連結 ${count} 個 · 未指定人設的聊天也會使用&#96; |
| `settingsShellPersonaChatsActive` | de | K | Matches English, no unguaranteed claim. |  |
| `settingsShellPersonaChatsActive` | es | A | Plural form: exact count can be 1 (orMore false), giving '1 vinculados'. Singular 'vinculado' for 1. | (count) => &#96;${count} vinculados · también se usa donde n... -> (count: number) => &#96;${count} ${count === 1 ? 'vinculado' : 'vinculados'} · también se usa donde n... |
| `settingsShellPersonaChatsActive` | vi | K | Matches English, including the 'also used where no persona is set' note. |  |
| `settingsShellPersonaChatsActiveOrMore` | ko | K | Matches English lower-bound variant. |  |
| `settingsShellPersonaChatsActiveOrMore` | ja | K | Matches English lower bound. |  |
| `settingsShellPersonaChatsActiveOrMore` | cn | A | Wrong term: 身份 for persona; cn uses 人设. | (count) => &#96;已关联 ${count} 个或更多 · 未指定身份的聊天也会使用&#96; -> (count: number) => &#96;已关联 ${count} 个或更多 · 未指定人设的聊天也会使用&#96; |
| `settingsShellPersonaChatsActiveOrMore` | zh-Hant | A | Wrong term: persona is 人設 across this screen, not 身分. | (count) => &#96;已連結 ${count} 個或更多 · 未指定身分的聊天也會使用&#96; -> (count: number) => &#96;已連結 ${count} 個或更多 · 未指定人設的聊天也會使用&#96; |
| `settingsShellPersonaChatsActiveOrMore` | de | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsActiveOrMore` | es | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsActiveOrMore` | vi | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsOrMore` | ko | K | Matches English lower-bound variant. |  |
| `settingsShellPersonaChatsOrMore` | ja | K | Matches English lower bound. |  |
| `settingsShellPersonaChatsOrMore` | cn | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsOrMore` | zh-Hant | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsOrMore` | de | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaChatsOrMore` | es | K | Matches English; 0 or more works. |  |
| `settingsShellPersonaChatsOrMore` | vi | K | Matches English lower-bound wording. |  |
| `settingsShellPersonaCount` | ko | K | Matches English count. |  |
| `settingsShellPersonaCount` | ja | K | Matches English. |  |
| `settingsShellPersonaCount` | cn | K | Matches English; 个人设 consistent. |  |
| `settingsShellPersonaCount` | zh-Hant | K | Matches English; 人設 consistent. |  |
| `settingsShellPersonaCount` | de | K | Singular/plural correct. |  |
| `settingsShellPersonaCount` | es | K | Plural correct. |  |
| `settingsShellPersonaCount` | vi | K | Matches English; Vietnamese has no plural. |  |
| `settingsShellPersonaDescCount` | ko | K | Character counter matches English. |  |
| `settingsShellPersonaDescCount` | ja | K | English says 'characters' meaning text length; 文字 is correct for that. |  |
| `settingsShellPersonaDescCount` | cn | K | Matches English character count. |  |
| `settingsShellPersonaDescCount` | zh-Hant | K | Character count correctly rendered as 字元. |  |
| `settingsShellPersonaDescCount` | de | K | Matches English; 'Zeichen' correct for 0, 1, many. |  |
| `settingsShellPersonaDescCount` | es | K | Plural correct; English 'character' means glyph, es 'carácter' fits. |  |
| `settingsShellPersonaDescCount` | vi | K | Matches English character counter. |  |
| `settingsShellPersonaImportDone` | ko | K | Matches English; 가져오기 is used consistently across the persona screen. |  |
| `settingsShellPersonaImportDone` | ja | K | Matches English success toast. |  |
| `settingsShellPersonaImportDone` | cn | K | Matches English success toast. |  |
| `settingsShellPersonaImportDone` | zh-Hant | K | Matches English; 匯入 consistent. |  |
| `settingsShellPersonaImportDone` | de | K | Matches English, plural correct. |  |
| `settingsShellPersonaImportDone` | es | K | Plural and tense correct. |  |
| `settingsShellPersonaImportDone` | vi | K | Matches English result and count. |  |
| `settingsShellPersonaImportSummary` | ko | K | Ko correctly counts files, matching the call site. |  |
| `settingsShellPersonaImportSummary` | ja | K | Matches English; counts are files, same as English. |  |
| `settingsShellPersonaImportSummary` | cn | K | Matches English; file-count versus persona-count ambiguity is in the source. |  |
| `settingsShellPersonaImportSummary` | zh-Hant | K | Matches English counts; counts are files, an English-level nuance. |  |
| `settingsShellPersonaImportSummary` | de | K | Faithful to English; counts are files in the confirm, as in English. |  |
| `settingsShellPersonaImportSummary` | es | K | Matches English; counts are of files in English too. |  |
| `settingsShellPersonaImportSummary` | vi | K | Matches English counts and outcome. |  |
| `settingsShellPersonaMoved` | ko | K | Screen-reader position announcement matches English. |  |
| `settingsShellPersonaMoved` | ja | K | Matches English position announcement. |  |
| `settingsShellPersonaMoved` | cn | K | Matches English screen-reader announcement. |  |
| `settingsShellPersonaMoved` | zh-Hant | K | Matches English screen-reader status. |  |
| `settingsShellPersonaMoved` | de | K | Matches English screen-reader announcement. |  |
| `settingsShellPersonaMoved` | es | K | Matches English and Moved-related Up/Down labels. |  |
| `settingsShellPersonaMoved` | vi | K | Matches English announcement. |  |
| `settingsShellPersonaNewActive` | ko | K | Matches English consequence line. |  |
| `settingsShellPersonaNewActive` | ja | K | Matches English. |  |
| `settingsShellPersonaNewActive` | cn | K | Matches English; 人设 correct. |  |
| `settingsShellPersonaNewActive` | zh-Hant | K | Matches English. |  |
| `settingsShellPersonaNewActive` | de | K | Matches English; 'aktive Persona' consistent with BoundQ. |  |
| `settingsShellPersonaNewActive` | es | K | Matches English. |  |
| `settingsShellPersonaNewActive` | vi | K | Matches English consequence line. |  |
| `settingsShellQuotePreview` | ko | K | Sample sentence with quote marks injected; natural Korean. |  |
| `settingsShellQuotePreview` | ja | K | Sample sentence with all four mark interpolations intact. |  |
| `settingsShellQuotePreview` | cn | K | Natural sample sentence, quote placeholders preserved. |  |
| `settingsShellQuotePreview` | zh-Hant | K | Interpolations intact, natural sample sentence. |  |
| `settingsShellQuotePreview` | de | K | Sample sentence with all four quote interpolations intact. |  |
| `settingsShellQuotePreview` | es | K | Natural sample sentence, interpolations exact. |  |
| `settingsShellQuotePreview` | vi | K | Natural sample sentence with all four quote interpolations kept. |  |
| `settingsShellReduceCardEffectsDesc` | ko | K | Matches English list of effects. |  |
| `settingsShellReduceCardEffectsDesc` | ja | K | Matches English, all three effects kept. |  |
| `settingsShellReduceCardEffectsDesc` | cn | K | Matches English, all three effects kept. |  |
| `settingsShellReduceCardEffectsDesc` | zh-Hant | K | Matches English, all effects preserved. |  |
| `settingsShellReduceCardEffectsDesc` | de | K | Matches English on all three effects. |  |
| `settingsShellReduceCardEffectsDesc` | es | K | Matches English. |  |
| `settingsShellReduceCardEffectsDesc` | vi | K | Matches English effects list. |  |
| `settingsShellSearchCount` | ko | K | Matches English count announcement. |  |
| `settingsShellSearchCount` | ja | K | Matches English. |  |
| `settingsShellSearchCount` | cn | K | Matches English; no plural needed. |  |
| `settingsShellSearchCount` | zh-Hant | K | Matches English; no plural needed. |  |
| `settingsShellSearchCount` | de | K | Singular/plural correct. |  |
| `settingsShellSearchCount` | es | K | Plural correct. |  |
| `settingsShellSearchCount` | vi | K | Matches English announcement. |  |
| `settingsShellSearchNone` | ko | K | Matches English empty state with query. |  |
| `settingsShellSearchNone` | ja | K | Matches English; query interpolation preserved. |  |
| `settingsShellSearchNone` | cn | K | Matches English, query interpolation intact. |  |
| `settingsShellSearchNone` | zh-Hant | K | Matches English, query interpolated. |  |
| `settingsShellSearchNone` | de | K | Matches English, query interpolation intact. |  |
| `settingsShellSearchNone` | es | K | Matches English, straight quotes. |  |
| `settingsShellSearchNone` | vi | K | Matches English; query interpolation intact. |  |
| `settingsShellSearchShowAll` | ko | K | Matches English button text and count. |  |
| `settingsShellSearchShowAll` | ja | K | Matches English. |  |
| `settingsShellSearchShowAll` | cn | K | Matches English, count preserved. |  |
| `settingsShellSearchShowAll` | zh-Hant | K | Matches English; fullwidth parentheses are local style. |  |
| `settingsShellSearchShowAll` | de | K | Matches English, count intact. |  |
| `settingsShellSearchShowAll` | es | K | Matches English. |  |
| `settingsShellSearchShowAll` | vi | K | Matches English button text. |  |
| `setup.chooseChatTypeOption1Desc` | ko | K | Matches English meaning, polite register, no unguaranteed claim. |  |
| `setup.chooseChatTypeOption1Desc` | ja | K | Matches English meaning, polite register consistent with onboarding text. |  |
| `setup.chooseChatTypeOption1Desc` | cn | K | Matches English meaning and recommendation; order differs but nothing lost. |  |
| `setup.chooseChatTypeOption1Desc` | zh-Hant | A | Adds 'internally' (在內部) that English option 1 lacks, blurring the difference from option 2; meaning mismatch. Trailing-period style of neig... | AI 會在內部使用英文，並以英文進行輸入與輸出。推薦給英語使用者 -> AI 使用英文，輸入與輸出皆為英文。推薦給英語使用者 |
| `setup.chooseChatTypeOption1Desc` | de | K | Matches English; Sie-neutral, consistent with option 2 and surrounding onboarding text. |  |
| `setup.chooseChatTypeOption1Desc` | es | K | es matches English meaning, tú register consistent, no unguaranteed claim. |  |
| `setup.chooseChatTypeOption1Desc` | vi | K | Matches English meaning; no unguaranteed claim, terms consistent. |  |
| `setup.chooseChatTypeOption2Desc` | ko | K | Matches English including internal-English versus own-language distinction. |  |
| `setup.chooseChatTypeOption2Desc` | ja | K | Faithful to English, including the internal-English distinction. |  |
| `setup.chooseChatTypeOption2Desc` | cn | K | Matches English: internal English, input/output in user language, recommendation kept. |  |
| `setup.chooseChatTypeOption2Desc` | zh-Hant | K | Matches English; internal English vs user-language I/O preserved; period style matches neighbouring setup strings. |  |
| `setup.chooseChatTypeOption2Desc` | de | K | Matches English meaning; Sie register consistent. |  |
| `setup.chooseChatTypeOption2Desc` | es | K | es matches English, keeps the internal-English versus own-language distinction. |  |
| `setup.chooseChatTypeOption2Desc` | vi | K | Matches English, including the internal-English versus own-language distinction. |  |
| `setup.hordeProvider` | ko | A | Meaning mismatch: ko says 'model', adds unsupported 'no special setup', and drops long response time; other ko strings use 제공자. | Horde는 특별한 설정이 필요없는 무료 모델입니다. 하지만, 성능이 좋지 않습니다. -> Horde는 무료 제공자이지만 응답 시간이 길고 품질이 낮습니다. |
| `setup.hordeProvider` | ja | K | Matches English; no added claims. |  |
| `setup.hordeProvider` | cn | K | Faithful to English: free, slow, lower quality. |  |
| `setup.hordeProvider` | zh-Hant | K | Matches English meaning, no extra claim. |  |
| `setup.hordeProvider` | de | K | Faithful to English, no extra claim. |  |
| `setup.hordeProvider` | es | K | Faithful to English, effective, same terms as other provider descriptions. |  |
| `setup.hordeProvider` | vi | K | Faithful to English, effective wording. |  |
| `setup.igpPrompt` | ko | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | ja | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | cn | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | de | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | es | D | no call site (MC-5632), reported not edited |  |
| `setup.igpPrompt` | vi | D | no call site (MC-5632), reported not edited |  |
| `setup.openRouterProvider` | ko | R | ko drops 'unfiltered' and the OpenAI comparison and adds an unguaranteed free-by-default claim; English quality claim is unverifiable, so E... |  |
| `setup.openRouterProvider` | ja | K | Matches English as it stands; English quality comparison is an unqualified claim. |  |
| `setup.openRouterProvider` | cn | K | Matches English; the quality comparison to OpenAI is an English-source overclaim. |  |
| `setup.openRouterProvider` | zh-Hant | K | Faithful to English; unqualified quality comparison comes from English source. |  |
| `setup.openRouterProvider` | de | R | de mirrors English. English enDefect: 'not as good as OpenAI' is an unqualified quality opinion the app cannot know; fix English first, the... |  |
| `setup.openRouterProvider` | es | R | es mirrors English 'not as good as OpenAI', an unqualified quality claim the app cannot know; English source needs the maintainer's decisio... |  |
| `setup.openRouterProvider` | vi | R | vi mirrors English; English 'not as good as OpenAI' is an unverifiable quality claim, so pair depends on English fix. 'mô hình' term correc... |  |
| `sidebarUi.movePosition` | ko | K | Natural Korean ordinal phrasing, interpolations intact. |  |
| `sidebarUi.movePosition` | ja | K | Natural screen-reader phrasing, placeholders intact. |  |
| `sidebarUi.movePosition` | cn | K | Natural ordinal/total phrase, both interpolations kept. |  |
| `sidebarUi.movePosition` | zh-Hant | K | Natural ordinal phrasing, interpolations intact. |  |
| `sidebarUi.movePosition` | de | K | Screen-reader announcement, accurate and idiomatic. |  |
| `sidebarUi.movePosition` | es | K | Natural screen-reader phrasing, placeholders intact. |  |
| `sidebarUi.movePosition` | vi | K | Correct interpolations and natural screen-reader phrasing. |  |
| `sidebarUi.movePositionInFolder` | ko | K | Matches English, folder name and counts preserved. |  |
| `sidebarUi.movePositionInFolder` | ja | K | Natural phrasing, all three interpolations kept. |  |
| `sidebarUi.movePositionInFolder` | cn | K | Folder, position and total all present; interpolations exact. |  |
| `sidebarUi.movePositionInFolder` | zh-Hant | K | Folder, position and total preserved; interpolations intact. |  |
| `sidebarUi.movePositionInFolder` | de | K | Accurate; all three interpolations preserved. |  |
| `sidebarUi.movePositionInFolder` | es | K | Matches English, all three interpolations kept. |  |
| `sidebarUi.movePositionInFolder` | vi | K | Correct interpolations, matches English. |  |
| `sidebarUi.voicevoxHint` | ko | K | Path 설정 → 기타 봇 matches the ko otherBots label; URL intact. |  |
| `sidebarUi.voicevoxHint` | ja | K | Settings path 'その他のボット' matches the ja otherBots label; URL intact. |  |
| `sidebarUi.voicevoxHint` | cn | K | Setting path 设置 → 其他机器人 matches existing cn label; URL intact. |  |
| `sidebarUi.voicevoxHint` | zh-Hant | K | Matches English; 其他 Bot matches the otherBots label and other hints in zh-Hant; URL intact. |  |
| `sidebarUi.voicevoxHint` | de | K | Matches English; 'Hilfs-KIs' equals the German otherBots label; Sie register consistent. |  |
| `sidebarUi.voicevoxHint` | es | K | 'Configuración → Otros Bots' matches the otherBots label in es.ts; URL intact. |  |
| `sidebarUi.voicevoxHint` | vi | K | Settings path 'Bot khác' matches the otherBots label; URL intact. |  |
| `slashAskActsOn` | ko | K | Matches English; interpolation intact. |  |
| `slashAskActsOn` | ja | K | Faithful to English and its interpolation. |  |
| `slashAskActsOn` | cn | K | Matches English; chat name interpolation intact. |  |
| `slashAskActsOn` | zh-Hant | K | Matches English, interpolation intact. |  |
| `slashAskActsOn` | de | K | Matches English; sentence is Sie-neutral. |  |
| `slashAskActsOn` | es | K | Faithful to English and effective; ordering after the question is a caller/English issue. |  |
| `slashAskActsOn` | vi | K | Matches English and the interpolation is exact; the ordering after the question is an English call-site issue. |  |
| `slashAskTrigger` | ko | K | Matches English, keeps newlines and interpolations; formal register consistent. |  |
| `slashAskTrigger` | ja | K | Matches English, interpolations and newlines intact, consistent register. |  |
| `slashAskTrigger` | cn | K | Faithful permission prompt; all three interpolations and newlines kept. |  |
| `slashAskTrigger` | zh-Hant | K | Matches English, newlines and interpolations intact, question kept. |  |
| `slashAskTrigger` | de | K | Matches English; interpolations and newlines preserved, Sie-neutral. |  |
| `slashAskTrigger` | es | K | Composes correctly with slashSourceCharacter/Module, newlines and all interpolations intact. |  |
| `slashAskTrigger` | vi | K | Matches English; newlines and interpolations preserved; fits with source phrases. |  |
| `slashCommandHelp` | ko | K | Literal examples and structure preserved; terms consistent. |  |
| `slashCommandHelp` | ja | K | Structure matches English line by line, examples literal, terms consistent. |  |
| `slashCommandHelp` | cn | K | Structure, examples and literal commands preserved; terminology consistent. |  |
| `slashCommandHelp` | zh-Hant | K | Structure and literal examples preserved, terms consistent with the rest of the locale. |  |
| `slashCommandHelp` | de | A | Inconsistent term: 'Auslöser' appears only here, while the rest of de.ts uses 'Trigger' (64 uses). Use 'Trigger ausführen'. | ...er [name]\n            - Auslöser ausführen\n           ... -> ...er [name]\n            - Trigger ausführen\n           ... |
| `slashCommandHelp` | es | K | Structure, literals and examples match English; terms consistent with es dialog vocabulary. |  |
| `slashCommandHelp` | vi | K | Structure matches English, examples literal, terms consistent. |  |
| `slashCustomErrNameBuiltin` | ko | K | Matches English, clear remedy. |  |
| `slashCustomErrNameBuiltin` | ja | K | Matches English, remedy kept. |  |
| `slashCustomErrNameBuiltin` | cn | K | Matches English, remedy kept, name interpolation exact. |  |
| `slashCustomErrNameBuiltin` | zh-Hant | K | Matches English, remedy kept, 請 imperative standard. |  |
| `slashCustomErrNameBuiltin` | de | R | Matches English; 'Wähle' is du, but the whole Slash Commands error block (EmptySegment, NameFormat, Taken) is du throughout, so block-level... |  |
| `slashCustomErrNameBuiltin` | es | K | Matches English, tú imperative consistent. |  |
| `slashCustomErrNameBuiltin` | vi | K | Matches English, keeps ${name}; imperative 'Hãy chọn tên khác' fits the file's register. |  |
| `slashCustomErrNameFormat` | ko | A | '문자로 시작' is vague (a digit or symbol is also 문자); rule is lowercase a-z first (NAME_PATTERN), as English 'a letter'. | 소문자, 숫자, -, _를 1~32자로 사용하고 문자로 시작하세요. -> 소문자, 숫자, -, _를 1~32자로 사용하고 소문자로 시작하세요. |
| `slashCustomErrNameFormat` | ja | K | Matches the validation rule in English. |  |
| `slashCustomErrNameFormat` | cn | K | Matches the validation rule exactly (1-32, lowercase, digits, - _, start with letter). |  |
| `slashCustomErrNameFormat` | zh-Hant | K | Rule (1-32, lowercase, digits, - _, letter start) fully preserved. |  |
| `slashCustomErrNameFormat` | de | R | du imperative 'Verwende'; whole slashCustom* block is du throughout, no Sie neighbours; block-level register question, not converted. |  |
| `slashCustomErrNameFormat` | es | K | Rule fully preserved (1-32, lowercase, digits, - or _, start with letter). |  |
| `slashCustomErrNameFormat` | vi | K | States all format rules correctly. |  |
| `slashCustomErrNameTaken` | ko | K | Matches English and remedy. |  |
| `slashCustomErrNameTaken` | ja | K | Matches English, remedy kept. |  |
| `slashCustomErrNameTaken` | cn | K | Matches English with remedy. |  |
| `slashCustomErrNameTaken` | zh-Hant | K | Matches English with remedy. |  |
| `slashCustomErrNameTaken` | de | R | du imperative 'Wähle'; whole slashCustom* block is du throughout; block-level register question, not converted. |  |
| `slashCustomErrNameTaken` | es | K | Matches English and sibling errors. |  |
| `slashCustomErrNameTaken` | vi | K | Matches English with remedy. |  |
| `slashCustomIntro` | ko | K | Matches English, accurate syntax description. |  |
| `slashCustomIntro` | ja | K | Matches English meaning and syntax description. |  |
| `slashCustomIntro` | cn | K | Matches English; 你 is consistent with the rest of the slash block (slashDescSend etc.). |  |
| `slashCustomIntro` | zh-Hant | K | Matches English; 你 consistent within the slash flow. |  |
| `slashCustomIntro` | de | R | du ('Erstelle', 'deine'); slashCustom* block is du throughout; block-level register question, not converted. |  |
| `slashCustomIntro` | es | K | Faithful and effective. |  |
| `slashCustomIntro` | vi | K | Matches English, consistent register ('bạn'). |  |
| `slashDescUtilityHelp` | ko | K | Matches English; skills exist as a /skill feature and the term is used in ko. |  |
| `slashDescUtilityHelp` | ja | K | Faithful to English as it stands; term スキル follows English. |  |
| `slashDescUtilityHelp` | cn | K | Matches English; 技能 is consistent with slashDescSkill in cn. |  |
| `slashDescUtilityHelp` | zh-Hant | K | Faithful to English; 技能 mirrors 'skills'. |  |
| `slashDescUtilityHelp` | de | R | German mirrors English 'skills you can use'; digest says /? lists commands, so English wording may be vague. Pair depends on English decisi... |  |
| `slashDescUtilityHelp` | es | K | 'skills' is the term used throughout es.ts (helpSkills, slashDescSkill); /? help lists skills, so accurate. |  |
| `slashDescUtilityHelp` | vi | K | Matches English; 'kỹ năng' is consistent with slashDescSkill. English wording is vague. |  |
| `slashNoticeLostInside` | ko | K | Faithful to English including its list; terms match ko reroll wording. |  |
| `slashNoticeLostInside` | ja | K | Faithful to English including its list ambiguity. |  |
| `slashNoticeLostInside` | cn | K | Faithful to English including the three-item tail; ASCII colon matches neighbouring slashNotice strings. |  |
| `slashNoticeLostInside` | zh-Hant | K | Matches English meaning and interpolation. |  |
| `slashNoticeLostInside` | de | K | Faithful to English; Sie-neutral. English ambiguity noted for the integrator. |  |
| `slashNoticeLostInside` | es | K | Faithful translation of ambiguous English; interpolation intact. |  |
| `slashNoticeLostInside` | vi | K | Faithful to English including the three-item tail; ambiguity belongs to the English source. |  |
| `slashNoticeNewReused` | ko | K | Matches English; states reuse and no new chat. |  |
| `slashNoticeNewReused` | ja | K | Matches English outcome (no new chat created). |  |
| `slashNoticeNewReused` | cn | K | Matches English; no new chat created, reused chat named. |  |
| `slashNoticeNewReused` | zh-Hant | K | Matches English; states reuse and no new chat. |  |
| `slashNoticeNewReused` | de | K | Matches English; 'er' agrees with 'Chat'; no unguaranteed claim. |  |
| `slashNoticeNewReused` | es | K | Matches English; states reuse without extra claims. |  |
| `slashNoticeNewReused` | vi | K | Matches English; the name is the reused chat's. |  |
| `slashNoticeRan` | ko | K | Matches English outcome. |  |
| `slashNoticeRan` | ja | K | Matches English; rest-back-in-draft consequence kept. |  |
| `slashNoticeRan` | cn | K | Matches English: ran commands listed, only rest back in input. |  |
| `slashNoticeRan` | zh-Hant | K | Matches English, ran list and put-back preserved. |  |
| `slashNoticeRan` | de | K | Matches English, consistent with 'Nachrichtenfeld' in sibling notices. |  |
| `slashNoticeRan` | es | K | Matches English; consequence (rest returned to the box) preserved. |  |
| `slashNoticeRan` | vi | K | Matches English; states what ran and what was put back. |  |
| `slashNoticeRanInside` | ko | K | Keeps the repeat-on-resend consequence. |  |
| `slashNoticeRanInside` | ja | K | Keeps the repeat-on-resend consequence; both interpolations intact. |  |
| `slashNoticeRanInside` | cn | K | Preserves the repeat consequence on resend; both interpolations exact. |  |
| `slashNoticeRanInside` | zh-Hant | K | Repeat consequence preserved, interpolations intact. |  |
| `slashNoticeRanInside` | de | K | Matches English including the repeat consequence. |  |
| `slashNoticeRanInside` | es | K | Keeps the repeat-on-resend consequence; both interpolations present. |  |
| `slashNoticeRanInside` | vi | K | Matches English including the repeat consequence. |  |
| `slashNoticeSwitchSkipped` | ko | K | Matches English, states no cause, gives remedy. |  |
| `slashNoticeSwitchSkipped` | ja | K | Matches English; states only that the switch did not happen, with remedy. |  |
| `slashNoticeSwitchSkipped` | cn | K | Matches English; states no switch and remedy without claiming a cause. |  |
| `slashNoticeSwitchSkipped` | zh-Hant | K | Matches English, remedy kept. |  |
| `slashNoticeSwitchSkipped` | de | R | du imperative 'Öffne'; neighbouring slash notices are impersonal, but the slash block is du-leaning; register decision belongs to block-lev... |  |
| `slashNoticeSwitchSkipped` | es | K | Matches English, remedy preserved. |  |
| `slashNoticeSwitchSkipped` | vi | K | Matches English; states no cause, with remedy. |  |
| `slashSourceCharacter` | ko | K | Subject phrase works with 이(가) in slashAskTrigger. |  |
| `slashSourceCharacter` | ja | K | Short subject phrase, composes with slashAskTrigger's が. |  |
| `slashSourceCharacter` | cn | K | Correct term 角色 and works as subject before 想在. |  |
| `slashSourceCharacter` | zh-Hant | K | Subject phrase matches English; 角色 is the locale term. |  |
| `slashSourceCharacter` | de | K | Matches English; 'Charakter' is the locale's term. |  |
| `slashSourceCharacter` | es | K | Works as subject phrase before 'quiere ejecutar...'. |  |
| `slashSourceCharacter` | vi | K | Subject phrase works before 'muốn chạy lệnh này'; term 'Nhân vật' consistent. |  |
| `slashSourceModule` | ko | K | Same as character phrase; 모듈 term consistent. |  |
| `slashSourceModule` | ja | K | Short subject phrase, term モジュール consistent. |  |
| `slashSourceModule` | cn | K | Correct term 模块, consistent with cn module strings. |  |
| `slashSourceModule` | zh-Hant | K | Subject phrase matches English; 模組 is Traditional. |  |
| `slashSourceModule` | de | K | Matches English; 'Modul' is the locale's term. |  |
| `slashSourceModule` | es | K | Works as subject phrase; 'módulo' consistent with es.ts. |  |
| `slashSourceModule` | vi | K | Subject phrase works in the confirm sentence; 'Mô-đun' consistent. |  |
| `slashSuggestCount` | ko | K | Korean has no plural split; correct for all counts. |  |
| `slashSuggestCount` | ja | K | Japanese has no singular/plural split; count form is correct for every n. |  |
| `slashSuggestCount` | cn | K | Chinese has no singular/plural split; n form is correct for every count. |  |
| `slashSuggestCount` | zh-Hant | K | Count phrasing works for 0, 1, 2, 12345 without plural forms. |  |
| `slashSuggestCount` | de | K | Singular and plural branches correct; 0 and 12345 render as 'N Treffer'. |  |
| `slashSuggestCount` | es | K | Singular/plural branch matches English; 0 gives '0 coincidencias'. |  |
| `slashSuggestCount` | vi | K | Vietnamese has no plural; '${n} kết quả' is correct for 0, 1, 2 and 12345. |  |
| `staticBuildUnsupported` | ko | A | Register: 해요체 where neighbouring boot strings (saveSeedFailed etc.) use 합니다/하세요. | RisuTanium은 더 이상 일반 웹 호스트에서 실행되지 않아요. Android 앱이나 데스크톱 앱, 또는 RisuTanium Node 서버가 제공하는 페이지를 사용해 주세요. -> RisuTanium은 더 이상 일반 웹 호스트에서 실행되지 않습니다. Android 앱이나 데스크톱 앱, 또는 RisuTanium Node 서버가 제공하는 페이지를 사용하세요. |
| `staticBuildUnsupported` | ja | K | Matches English, remedy kept, polite register. |  |
| `staticBuildUnsupported` | cn | K | Matches English meaning and remedies; 您 used consistently in boot copy. |  |
| `staticBuildUnsupported` | zh-Hant | K | Matches English; names all supported alternatives. |  |
| `staticBuildUnsupported` | de | K | Matches English, Sie register, no unguaranteed claim. |  |
| `staticBuildUnsupported` | es | K | Matches English meaning and remedy; product name and Node server preserved. |  |
| `staticBuildUnsupported` | vi | K | Matches English, all three alternatives named. |  |
| `store2Boot.convertBody` | ko | K | Keeps every consequence: files kept, single tab, next-start guidance. |  |
| `store2Boot.convertBody` | ja | K | Keeps old-files-kept, one-tab and next-start instruction from English. |  |
| `store2Boot.convertBody` | cn | K | Keeps old files kept, single-tab instruction and next-start guidance. |  |
| `store2Boot.convertBody` | zh-Hant | K | All four statements preserved (kept files, copy, one tab, next-start guidance). |  |
| `store2Boot.convertBody` | de | K | Matches English incl. kept-files statement and one-tab instruction; Sie. |  |
| `store2Boot.convertBody` | es | K | Keeps files-kept, single-tab and next-start guidance; matches English. |  |
| `store2Boot.convertBody` | vi | K | Keeps all consequences: old files kept, single tab, next-start instructions. |  |
| `store2Boot.convertMemoryNote` | ko | K | Matches English meaning; 프로필 mirrors English 'profile'; register consistent with convertBody. |  |
| `store2Boot.convertMemoryNote` | ja | K | Matches English; プロファイル is the term used across the ja store2 boot and recovery strings; register consistent. |  |
| `store2Boot.convertMemoryNote` | cn | K | Matches English; 用户资料 for profile is consistent across the store2Boot strings in cn. |  |
| `store2Boot.convertMemoryNote` | zh-Hant | K | Faithful to English; 使用者資料 is a reasonable term for profile and matches convertBody's saved data meaning. |  |
| `store2Boot.convertMemoryNote` | de | K | Accurate to English, Sie imperative consistent; 'Profil' and 'Arbeitsspeicher' fine. |  |
| `store2Boot.convertMemoryNote` | es | K | Faithful to English, 'perfil' consistent with sibling store2Boot strings, tú register. |  |
| `store2Boot.convertMemoryNote` | vi | K | Matches English; 'hồ sơ' mirrors 'profile', imperative remedy fits neighbouring convert strings' register. |  |
| `store2Boot.declinedBody` | ko | K | Matches English unchanged/unopenable distinction. |  |
| `store2Boot.declinedBody` | ja | K | Matches English; unchanged-data statement preserved. |  |
| `store2Boot.declinedBody` | cn | K | Matches English: data unchanged, cannot open until converted. |  |
| `store2Boot.declinedBody` | zh-Hant | K | Matches English, unchanged-data statement kept. |  |
| `store2Boot.declinedBody` | de | K | Matches English; decline writes nothing, so claim holds. |  |
| `store2Boot.declinedBody` | es | K | Matches English, 'left as it is' holds per decline path. |  |
| `store2Boot.declinedBody` | vi | K | Matches English, unchanged-data statement guaranteed by decline. |  |
| `store2Boot.declinedBodyWithImport` | ko | K | Matches English, both ways forward kept. |  |
| `store2Boot.declinedBodyWithImport` | ja | K | Matches English; both ways forward preserved. |  |
| `store2Boot.declinedBodyWithImport` | cn | K | Matches English; 恢复备份文件 consistent with offerImport. |  |
| `store2Boot.declinedBodyWithImport` | zh-Hant | K | Matches English; 還原備份檔案 matches the restore terms. |  |
| `store2Boot.declinedBodyWithImport` | de | K | Matches English; both ways forward preserved. |  |
| `store2Boot.declinedBodyWithImport` | es | K | Both ways forward preserved; 'archivo de respaldo' consistent. |  |
| `store2Boot.declinedBodyWithImport` | vi | K | Matches English, both ways forward named. |  |
| `store2Boot.flaggedChatAltLine` | ko | K | Matches English and keeps intact claim; state word follows as in ko state keys. |  |
| `store2Boot.flaggedChatAltLine` | ja | K | Composes grammatically with ja state words (欠落/破損/破損または欠落); intact claim preserved. |  |
| `store2Boot.flaggedChatAltLine` | cn | K | State words (缺失/已损坏) fit after 备选回复; intact claim preserved from English. |  |
| `store2Boot.flaggedChatAltLine` | zh-Hant | K | Matches English; states are 缺失/已損毀 which read correctly after 其備選回覆. |  |
| `store2Boot.flaggedChatAltLine` | de | K | Matches English; state placed after 'sind' as designed; intact claim backed by flag list. |  |
| `store2Boot.flaggedChatAltLine` | es | K | Preserves alternatives-only and conversation-intact distinction; state words are singular in es.ts but read as a label after the colon. |  |
| `store2Boot.flaggedChatAltLine` | vi | K | State words (bị thiếu, bị hỏng) read correctly after the noun; intact claim preserved. |  |
| `store2Boot.flaggedChatId` | ko | K | Matches English, 채팅 term consistent. |  |
| `store2Boot.flaggedChatId` | ja | K | Matches English, id interpolation intact. |  |
| `store2Boot.flaggedChatId` | cn | K | Matches English; 聊天 is the cn chat term. |  |
| `store2Boot.flaggedChatId` | zh-Hant | K | Matches English; 對話 consistent with sibling flagged keys. |  |
| `store2Boot.flaggedChatId` | de | K | Matches English; 'Chat' consistent with sibling position label. |  |
| `store2Boot.flaggedChatId` | es | K | Matches English, lowercase fragment as in English. |  |
| `store2Boot.flaggedChatId` | vi | K | Matches English; 'cuộc trò chuyện' consistent. |  |
| `store2Boot.flaggedChatLine` | ko | K | Count branch and interpolations intact. |  |
| `store2Boot.flaggedChatLine` | ja | K | Parts branch preserved, count form fine. |  |
| `store2Boot.flaggedChatLine` | cn | K | Part-count branch preserved; fullwidth punctuation matches cn style. |  |
| `store2Boot.flaggedChatLine` | zh-Hant | K | Parts count branch preserved, interpolations intact. |  |
| `store2Boot.flaggedChatLine` | de | K | Matches English; parts branch present, 'Teile' reads correctly for counts above 1. |  |
| `store2Boot.flaggedChatLine` | es | K | Count branch correct for 1, 2 and 12345; matches English. |  |
| `store2Boot.flaggedChatLine` | vi | K | Conditional on parts preserved; Vietnamese has no plural. |  |
| `store2Boot.flaggedChatPosition` | ko | K | Matches English. |  |
| `store2Boot.flaggedChatPosition` | ja | K | Matches English, チャット consistent. |  |
| `store2Boot.flaggedChatPosition` | cn | K | Matches English; position interpolation exact. |  |
| `store2Boot.flaggedChatPosition` | zh-Hant | K | Matches English and sibling 對話 term. |  |
| `store2Boot.flaggedChatPosition` | de | K | Matches English and flaggedChatId term. |  |
| `store2Boot.flaggedChatPosition` | es | K | Matches English fragment. |  |
| `store2Boot.flaggedChatPosition` | vi | K | Matches English. |  |
| `store2Boot.flaggedPartLine` | ko | K | Identical structure to English. |  |
| `store2Boot.flaggedPartLine` | ja | K | Pure part: state template, identical to English. |  |
| `store2Boot.flaggedPartLine` | cn | K | Simple part: state line, fullwidth colon per cn style. |  |
| `store2Boot.flaggedPartLine` | zh-Hant | K | Pure part: state pattern, full-width colon matches locale. |  |
| `store2Boot.flaggedPartLine` | de | K | Pure part: state template, language-neutral. |  |
| `store2Boot.flaggedPartLine` | es | K | Pure interpolation pattern, identical to English. |  |
| `store2Boot.flaggedPartLine` | vi | K | Pure format string, identical structure. |  |
| `store2Boot.flaggedTaskPresetLine` | ko | K | Matches English; 작업 프리셋 matches flaggedTaskPresetsHeading. |  |
| `store2Boot.flaggedTaskPresetLine` | ja | K | Keeps the left-out consequence; term タスクプリセット consistent. |  |
| `store2Boot.flaggedTaskPresetLine` | cn | A | Inconsistent term: profile is 用户资料 across store2Boot, not 配置文件; 已排除 also asserts exclusion before anything is opened. | (position, state) => &#96;任务预设 ${position}：${state}；它已从打开的配置文件中排除&#96; -> (position: number, state: string) => &#96;任务预设 ${position}：${state}；它会从打开的用户资料中排除&#96; |
| `store2Boot.flaggedTaskPresetLine` | zh-Hant | A | Inconsistent term: zh-Hant store2Boot renders profile as 使用者資料, not 設定檔. 已 also asserts exclusion before anything is opened; 會 matches Engl... | (position, state) => &#96;任務預設集 ${position}：${state}；它已從開啟的設定檔中排除&#96; -> (position: number, state: string) => &#96;任務預設集 ${position}：${state}；它會從開啟的使用者資料中排除&#96; |
| `store2Boot.flaggedTaskPresetLine` | de | K | Matches English; 'Aufgaben-Voreinstellung' used elsewhere in de.ts (26 hits). |  |
| `store2Boot.flaggedTaskPresetLine` | es | K | 'preset de tarea' matches flaggedTaskPresetsHeading term; left-out consequence preserved. |  |
| `store2Boot.flaggedTaskPresetLine` | vi | A | 'bị bỏ qua khỏi' is ungrammatical; 'bị loại khỏi' states the same outcome. Term 'cài đặt trước tác vụ' already consistent. | (position, state) => &#96;cài đặt trước tác vụ ${position}: ${state}; nó bị bỏ qua khỏi hồ sơ đã mở&#96; -> (position: number, state: string) => &#96;cài đặt trước tác vụ ${position}: ${state}; nó bị loại khỏi hồ sơ đã mở&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | ko | A | New English drops the unverified restore/file-kept claims; Korean must match the shortened English. | (path, state) => &#96;${path}: ${state}; 복원하기 전까지 텍스트를 사용할 수 없으며, 저장된 파일은 그대로 유지됩니다&#96; -> (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | ja | A | New English drops the unverified restore and file-kept claims; ja must match: path and state only. | (path, state) => &#96;${path}: ${state}。復元するまでそのテキストは利用できず、保存されているファイルはそのまま保持されます&#96; -> (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | cn | A | New English drops the unverified restore and file-kept claims; cn must say only path and state. | (path, state) => &#96;${path}：${state}；在你恢复之前其文本不可用，已存储的文件保持原样&#96; -> (path: string, state: string) => &#96;${path}：${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | zh-Hant | A | English changed to path and state only; drop the unverified restore and file-kept clauses. Keeps full-width colon style. | (path, state) => &#96;${path}：${state}；在你還原之前其文字無法使用，已儲存的檔案保持原樣&#96; -> (path: string, state: string) => &#96;${path}：${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | de | A | English changed: line now states only path and state; unverified restore/kept-file claims removed. | (path, state) => &#96;${path}: ${state}; sein Text ist nicht verfügbar, bis Sie ihn wiederherstellen, und die gespeicherte Datei bleibt unverändert&#96; -> (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | es | A | Locale must follow the new English; restore and file-kept claims are unverified at bootText.ts:275. Bare typed arrow function, no key prefi... | (path, state) => &#96;${path}: ${state}; su texto no está disponible hasta que lo restaures, y el archivo almacenado se conserva tal cual&#96; -> (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.flaggedWorkspaceFileLine` | vi | A | English changed to path and state only; current vi still adds the unverified restore and kept-file claims. | (path, state) => &#96;${path}: ${state}; văn bản của nó không khả dụng cho đến khi bạn khôi phục, và tệp đã lưu được giữ nguyên&#96; -> (path: string, state: string) => &#96;${path}: ${state}&#96; |
| `store2Boot.flaggedWorkspaceHeading` | ko | K | Matches English. |  |
| `store2Boot.flaggedWorkspaceHeading` | ja | K | Matches English; quoting uses local 「」. |  |
| `store2Boot.flaggedWorkspaceHeading` | cn | K | 工作区 with quotes matches English; name interpolation exact. |  |
| `store2Boot.flaggedWorkspaceHeading` | zh-Hant | K | Matches English; 工作區 with 「」 quoting is Traditional convention. |  |
| `store2Boot.flaggedWorkspaceHeading` | de | K | Matches English; 'Arbeitsbereich' with German quotes is consistent. |  |
| `store2Boot.flaggedWorkspaceHeading` | es | K | 'Espacio de trabajo' is the established es term. |  |
| `store2Boot.flaggedWorkspaceHeading` | vi | K | 'Không gian làm việc' consistent with the rest of the locale. |  |
| `store2Boot.foreignBody` | ko | K | Keeps wait advice and never-deletes assurance from English. |  |
| `store2Boot.foreignBody` | ja | K | Wait instruction and never-deletes consequence preserved. |  |
| `store2Boot.foreignBody` | cn | K | Keeps wait advice and the never-deletes-data assurance; interpolations exact. |  |
| `store2Boot.foreignBody` | zh-Hant | K | Wait advice and never-deletes reassurance preserved, interpolations intact. |  |
| `store2Boot.foreignBody` | de | K | Matches English incl. wait instruction and no-deletion statement; Sie. |  |
| `store2Boot.foreignBody` | es | K | Keeps wait guidance and never-deletes-data assurance; interpolations intact. |  |
| `store2Boot.foreignBody` | vi | K | Matches English; wait advice and no-data-loss statement preserved. |  |
| `store2Boot.incompleteBody` | ko | K | Keeps empty-or-missing outcome and files-kept statement. |  |
| `store2Boot.incompleteBody` | ja | K | Matches English; empty-or-missing and files-kept distinctions preserved. |  |
| `store2Boot.incompleteBody` | cn | K | Preserves empty-or-missing outcome and old files kept. |  |
| `store2Boot.incompleteBody` | zh-Hant | K | Matches English; empty/missing and kept old files preserved. |  |
| `store2Boot.incompleteBody` | de | K | Matches English incl. empty-or-missing outcome and kept old files; Sie. |  |
| `store2Boot.incompleteBody` | es | K | Preserves empty-or-missing consequence and files-kept statement. |  |
| `store2Boot.incompleteBody` | vi | K | Preserves empty/missing consequence and old files kept. |  |
| `store2Boot.incompleteCharacterLine` | ko | K | Same structure as English. |  |
| `store2Boot.incompleteCharacterLine` | ja | K | Pure name: reason template, identical to English. |  |
| `store2Boot.incompleteCharacterLine` | cn | K | Name and reason both interpolated; fullwidth colon. |  |
| `store2Boot.incompleteCharacterLine` | zh-Hant | K | Pure name: reason pattern. |  |
| `store2Boot.incompleteCharacterLine` | de | K | Template only, language-neutral. |  |
| `store2Boot.incompleteCharacterLine` | es | K | Pure interpolation pattern. |  |
| `store2Boot.incompleteCharacterLine` | vi | K | Pure format string. |  |
| `store2Boot.incompleteChatLine` | ko | K | Matches English. |  |
| `store2Boot.incompleteChatLine` | ja | K | Matches English, three interpolations intact. |  |
| `store2Boot.incompleteChatLine` | cn | K | Matches English structure; 聊天 term consistent. |  |
| `store2Boot.incompleteChatLine` | zh-Hant | K | Matches English; 對話 consistent in this block. |  |
| `store2Boot.incompleteChatLine` | de | K | Matches English; 'Chat' term consistent. |  |
| `store2Boot.incompleteChatLine` | es | K | Matches English, 'chat' consistent with flagged chat strings. |  |
| `store2Boot.incompleteChatLine` | vi | K | Matches English, terms consistent. |  |
| `store2Boot.incompletePluginLine` | ko | K | Matches English. |  |
| `store2Boot.incompletePluginLine` | ja | K | Matches English; プラグイン term consistent. |  |
| `store2Boot.incompletePluginLine` | cn | K | 插件 is the cn term; slot and reason interpolated. |  |
| `store2Boot.incompletePluginLine` | zh-Hant | K | Matches English; 外掛 is the locale's plugin term. |  |
| `store2Boot.incompletePluginLine` | de | K | Matches English; 'Plugin-Daten' consistent. |  |
| `store2Boot.incompletePluginLine` | es | K | Matches English; 'plugin' as used elsewhere in es. |  |
| `store2Boot.incompletePluginLine` | vi | K | Matches English. |  |
| `store2Boot.moduleEditedTitle` | ko | K | Keeps loss consequences and both options; {name} intact. |  |
| `store2Boot.moduleEditedTitle` | ja | K | Keeps lost-on-close and reload-discards consequences; {name} intact, button naming consistent. |  |
| `store2Boot.moduleEditedTitle` | cn | K | Keeps loss of module edits, ongoing saving of characters/chats, reload consequence and choice; {name} intact. |  |
| `store2Boot.moduleEditedTitle` | zh-Hant | K | All consequences preserved ({name}, unsaved, lost on close, reload discards); no extra claims. |  |
| `store2Boot.moduleEditedTitle` | de | K | Matches English incl. loss on reload and on close; {name} preserved. |  |
| `store2Boot.moduleEditedTitle` | es | K | Keeps lost-on-close and reload-discards consequences; {name} placeholder intact. |  |
| `store2Boot.moduleEditedTitle` | vi | K | Preserves {name}, the loss on reload and the keep-working choice. |  |
| `store2Boot.moduleNotSaved` | ko | K | Both {name} kept, consequences intact. |  |
| `store2Boot.moduleNotSaved` | ja | K | Both {name} placeholders kept, consequence preserved. |  |
| `store2Boot.moduleNotSaved` | cn | K | Both {name} occurrences and loss conditions preserved. |  |
| `store2Boot.moduleNotSaved` | zh-Hant | K | Both {name} occurrences and loss consequence preserved. |  |
| `store2Boot.moduleNotSaved` | de | K | Matches English; both {name} occurrences preserved. |  |
| `store2Boot.moduleNotSaved` | es | K | Both {name} placeholders kept; consequences preserved. |  |
| `store2Boot.moduleNotSaved` | vi | K | Both {name} kept; consequences preserved. |  |
| `store2Boot.noticeSeeded` | ko | A | English changed: 'this browser's storage' becomes 'this storage'; dropped 브라우저의, rest unchanged. | ... 있을 것으로 예상하셨다면, 그 캐릭터는 이 브라우저의 저장소에 없습니다. 이전에 RisuTanium... -> ... 있을 것으로 예상하셨다면, 그 캐릭터는 이 저장소에 없습니다. 이전에 RisuTanium... |
| `store2Boot.noticeSeeded` | ja | A | English changed: 'this browser's storage' became 'this storage'; ja must match new English. | ...ることを期待されていた場合、そのキャラクターはこのブラウザのストレージにはありません。以前に使用していた環境で... -> ...ることを期待されていた場合、そのキャラクターはこのストレージにはありません。以前に使用していた環境で... |
| `store2Boot.noticeSeeded` | cn | A | English changed: drops 'browser's'; cn now says 'this storage', rest unchanged. | 没有找到已保存的数据，因此 RisuTanium 创建了一个新的空用户资料。如果您原本期望在这里看到自己的角色，说明它们不在此浏览器的存储中。请在您之前使用 RisuTanium 的地方打开它，或恢复备份文件。 -> 没有找到已保存的数据，因此 RisuTanium 创建了一个新的空用户资料。如果您原本期望在这里看到自己的角色，说明它们不在此存储中。请在您之前使用 RisuTanium 的地方打开它，或恢复备份文件。 |
| `store2Boot.noticeSeeded` | zh-Hant | A | English changed: 'this browser's storage' became 'this storage'; text now matches new English, 您 register kept. | 沒有找到已儲存的資料，因此 RisuTanium 建立了一個新的空白使用者資料。如果您原本預期在這裡看到自己的角色，表示它們不在此瀏覽器的儲存空間中。請在您之前使用 RisuTanium 的地方開啟它，或還原備份檔案。 -> 沒有找到已儲存的資料，因此 RisuTanium 建立了一個新的空白使用者資料。如果您原本預期在這裡看到自己的角色，表示它們不在此儲存空間中。請在您之前使用 RisuTanium 的地方開啟它，或還原備份檔案。 |
| `store2Boot.noticeSeeded` | de | A | English changed: 'this browser's storage' became 'this storage'; German now says 'diesem Speicher', Sie register kept. | ...befinden sie sich nicht im Speicher dieses Browsers. Öffnen Sie RisuTanium d... -> ...befinden sie sich nicht in diesem Speicher. Öffnen Sie RisuTanium d... |
| `store2Boot.noticeSeeded` | es | A | English changed: drops 'browser's'; es now says 'este almacenamiento' to match the new English. | ...personajes, no están en el almacenamiento de este navegador. Abre RisuTanium donde l... -> ...personajes, no están en este almacenamiento. Abre RisuTanium donde l... |
| `store2Boot.noticeSeeded` | vi | A | English changed: 'this browser's storage' became 'this storage'; vi must drop 'của trình duyệt'. | ...nằm trong bộ nhớ lưu trữ của trình duyệt này. Hãy mở RisuTanium ở ... -> ...nằm trong bộ nhớ lưu trữ này. Hãy mở RisuTanium ở ... |
| `store2Boot.offerRestoreNewest` | ko | K | Matches English button. |  |
| `store2Boot.offerRestoreNewest` | ja | K | Button label short and matches English; date interpolation intact. |  |
| `store2Boot.offerRestoreNewest` | cn | K | Matches English; 恢复 consistent with offerImport; date interpolated. |  |
| `store2Boot.offerRestoreNewest` | zh-Hant | K | Button text short and matches English; date intact. |  |
| `store2Boot.offerRestoreNewest` | de | K | Button text matches English; date preserved. |  |
| `store2Boot.offerRestoreNewest` | es | K | Button text matches English, date interpolated. |  |
| `store2Boot.offerRestoreNewest` | vi | K | Matches English button text. |  |
| `store2Boot.peerAutoExportNotFinished` | ko | A | English changed: final instruction sentence about the export button removed. | 자동 내보내기가 끝나지 않아 이 탭의 완전한 백업 파일이 만들어지지 않았습니다. 새로고침하기 전에 “먼저 이 탭을 내보낸 뒤 새로고침”을 사용하세요. -> 자동 내보내기가 끝나지 않아 이 탭의 완전한 백업 파일이 만들어지지 않았습니다. |
| `store2Boot.peerAutoExportNotFinished` | ja | A | English changed: final sentence naming the export button removed; ja must drop it too. | 自動エクスポートが完了しなかったため、このタブの完全なバックアップファイルは作成されていません。再読み込みする前に「先にこのタブをエクスポートしてから再読み込み」を使用してください。 -> 自動エクスポートが完了しなかったため、このタブの完全なバックアップファイルは作成されていません。 |
| `store2Boot.peerAutoExportNotFinished` | cn | A | English changed: final sentence naming the export button removed. | 自动导出未完成，因此没有生成此标签页的完整备份文件。请在重新加载之前使用“先导出此标签页，再重新加载”。 -> 自动导出未完成，因此没有生成此标签页的完整备份文件。 |
| `store2Boot.peerAutoExportNotFinished` | zh-Hant | A | English changed: the trailing 'Export this tab first' instruction was removed; locale must drop it too. | 自動匯出未完成，因此沒有產生此分頁的完整備份檔案。請在重新載入之前使用「先匯出此分頁，再重新載入」。 -> 自動匯出未完成，因此沒有產生此分頁的完整備份檔案。 |
| `store2Boot.peerAutoExportNotFinished` | de | A | English changed: final sentence naming the Export button removed; German must drop the matching sentence. | ...tei dieses Tabs erstellt. Verwenden Sie „Diesen Tab zuerst exportieren, dann neu laden“, bevor Sie neu laden. -> ...tei dieses Tabs erstellt. |
| `store2Boot.peerAutoExportNotFinished` | es | A | English changed: final sentence naming the possibly hidden export button removed; es must match. | ...completo de esta pestaña. Usa “Exportar primero esta pestaña y luego recargar” antes de recargar. -> ...completo de esta pestaña. |
| `store2Boot.peerAutoExportNotFinished` | vi | A | English changed: final sentence naming the Export button removed; vi must match. | ...nào của tab này được tạo. Hãy dùng “Xuất tab này trước, rồi tải lại” trước khi tải lại. -> ...nào của tab này được tạo. |
| `store2Boot.peerAutoExportSaved` | ko | K | Keeps partial-content and later-changes caveats; 새로고침 matches button. |  |
| `store2Boot.peerAutoExportSaved` | ja | K | Keeps partial-content, unfinished-download and later-changes-excluded distinctions; 再読み込み matches button. |  |
| `store2Boot.peerAutoExportSaved` | cn | K | Keeps partial-backup scope, unfinished download, keep prompt, verify step and later-changes caveat. |  |
| `store2Boot.peerAutoExportSaved` | zh-Hant | K | All caveats preserved (partial contents, download unfinished, keep prompt, later changes absent); 「重新載入」 matches the button. |  |
| `store2Boot.peerAutoExportSaved` | de | K | Matches English incl. partial backup, unfinished download and later-changes caveats; Sie. |  |
| `store2Boot.peerAutoExportSaved` | es | K | Keeps partial-backup, download-uncertain and later-changes-excluded distinctions; button name Recargar matches es.ts. |  |
| `store2Boot.peerAutoExportSaved` | vi | K | All caveats preserved; 'Tải lại' matches button label. |  |
| `store2Boot.peerCleanCommitDrafts` | ko | K | Matches English loss statement. |  |
| `store2Boot.peerCleanCommitDrafts` | ja | K | Matches English; draft wording consistent with peerReloadDrafts label. |  |
| `store2Boot.peerCleanCommitDrafts` | cn | K | Matches English incl. draft-loss consequence. |  |
| `store2Boot.peerCleanCommitDrafts` | zh-Hant | K | Matches English; draft loss on reload preserved. |  |
| `store2Boot.peerCleanCommitDrafts` | de | K | Matches English incl. discard on reload. |  |
| `store2Boot.peerCleanCommitDrafts` | es | K | Matches English; draft-loss consequence preserved. |  |
| `store2Boot.peerCleanCommitDrafts` | vi | K | Matches English, loss on reload stated. |  |
| `store2Boot.peerCleanReplacedDrafts` | ko | K | Matches English. |  |
| `store2Boot.peerCleanReplacedDrafts` | ja | K | Matches English; draft-loss consequence kept. |  |
| `store2Boot.peerCleanReplacedDrafts` | cn | K | Matches English incl. reload remedy and draft-loss consequence. |  |
| `store2Boot.peerCleanReplacedDrafts` | zh-Hant | K | Matches English; reload remedy and draft loss preserved. |  |
| `store2Boot.peerCleanReplacedDrafts` | de | K | Matches English incl. reload remedy and discard. |  |
| `store2Boot.peerCleanReplacedDrafts` | es | K | Matches English; remedy and draft-loss consequence kept. |  |
| `store2Boot.peerCleanReplacedDrafts` | vi | K | Matches English, remedy and loss preserved. |  |
| `store2Boot.peerCleanUnproven` | ko | K | Matches English uncertainty and two remedies. |  |
| `store2Boot.peerCleanUnproven` | ja | K | Uncertainty ('可能性があります') and both remedies preserved. |  |
| `store2Boot.peerCleanUnproven` | cn | K | Preserves uncertainty (可能不在) and both remedies; quoted terms consistent. |  |
| `store2Boot.peerCleanUnproven` | zh-Hant | K | Matches English; both remedies kept. |  |
| `store2Boot.peerCleanUnproven` | de | K | Matches English incl. uncertainty and both remedies. |  |
| `store2Boot.peerCleanUnproven` | es | K | Uncertainty ('Es posible que') and both remedies preserved. |  |
| `store2Boot.peerCleanUnproven` | vi | K | Preserves uncertainty ('có thể không có') and both remedies. |  |
| `store2Boot.peerCommitTitle` | ko | K | Matches English. |  |
| `store2Boot.peerCommitTitle` | ja | K | Matches English, short title. |  |
| `store2Boot.peerCommitTitle` | cn | K | Short title matches English; 标签页/更改 consistent with peer strings. |  |
| `store2Boot.peerCommitTitle` | zh-Hant | K | Matches English two-sentence title. |  |
| `store2Boot.peerCommitTitle` | de | K | Matches English; short and clear. |  |
| `store2Boot.peerCommitTitle` | es | K | Matches English exactly in meaning. |  |
| `store2Boot.peerCommitTitle` | vi | K | Matches English. |  |
| `store2Boot.peerExportHandedOff` | ko | K | Button name 지금 새로고침 matches peerExportReloadNow; cut-off warning kept. |  |
| `store2Boot.peerExportHandedOff` | ja | K | Quoted button 今すぐ再読み込み matches peerExportReloadNow; cut-off warning kept. |  |
| `store2Boot.peerExportHandedOff` | cn | K | Button name 立即重新加载 matches peerExportReloadNow; cut-off warning kept. |  |
| `store2Boot.peerExportHandedOff` | zh-Hant | K | Wait-then-reload instruction and cut-off risk preserved; 立即重新載入 matches the button label. |  |
| `store2Boot.peerExportHandedOff` | de | K | Matches English incl. wait warning; button label quoted as in sibling strings. |  |
| `store2Boot.peerExportHandedOff` | es | K | Keeps wait-for-download and early-reload risk; 'Recargar ahora' matches button label. |  |
| `store2Boot.peerExportHandedOff` | vi | K | 'Tải lại ngay' matches button peerExportReloadNow; warning preserved. |  |
| `store2Boot.peerKeepBothCopy` | ko | K | Faithful to English as it stands. |  |
| `store2Boot.peerKeepBothCopy` | ja | K | Faithful to English as it stands; terms consistent with 両方残す. |  |
| `store2Boot.peerKeepBothCopy` | cn | K | Matches English; scope ambiguity is an English-source issue. |  |
| `store2Boot.peerKeepBothCopy` | zh-Hant | K | Faithful to English; 聊天副本 is understandable and 聊天 is used elsewhere in the file. |  |
| `store2Boot.peerKeepBothCopy` | de | K | Faithful to unchanged English; Sie-neutral, no unguaranteed claim. Scoping to Keep both is an English issue. |  |
| `store2Boot.peerKeepBothCopy` | es | K | Faithful to English, consistent tú register and pestaña term; the scoping issue lies in the English source. |  |
| `store2Boot.peerKeepBothCopy` | vi | K | Matches English; scope-to-Keep-both ambiguity is an English issue. |  |
| `store2Boot.peerKeepBothRestorePoint` | ko | K | Faithful to English, keeps revert consequence. |  |
| `store2Boot.peerKeepBothRestorePoint` | ja | K | Faithful to English; 復元ポイント term matches the rest of ja.ts. |  |
| `store2Boot.peerKeepBothRestorePoint` | cn | K | Matches English; 还原点 consistent with restorePointTaskTitle; revert consequence kept. |  |
| `store2Boot.peerKeepBothRestorePoint` | zh-Hant | K | Faithful to English including the revert consequence. |  |
| `store2Boot.peerKeepBothRestorePoint` | de | K | Faithful to unchanged English, keeps the revert consequence; Keep-both scoping is an English issue. |  |
| `store2Boot.peerKeepBothRestorePoint` | es | K | Matches English, keeps the revert consequence; the scoping issue lies in the English source. |  |
| `store2Boot.peerKeepBothRestorePoint` | vi | K | Matches English, including the revert consequence. |  |
| `store2Boot.peerNoSaveReplaced` | ko | K | Matches English, no unguaranteed claim; register matches neighboring peer dialog strings. |  |
| `store2Boot.peerNoSaveReplaced` | ja | K | Matches English meaning and cause scope; no unguaranteed claim. |  |
| `store2Boot.peerNoSaveReplaced` | cn | K | Matches English, claims no cause beyond 'changed outside this tab'. |  |
| `store2Boot.peerNoSaveReplaced` | zh-Hant | K | Matches English; no unguaranteed cause; terms match peer dialog neighbours. |  |
| `store2Boot.peerNoSaveReplaced` | de | K | Matches English, formal Sie register consistent, no unguaranteed claim. |  |
| `store2Boot.peerNoSaveReplaced` | es | K | Matches English; subjunctive correct, tú register consistent. |  |
| `store2Boot.peerNoSaveReplaced` | vi | K | Matches English; states only what the app knows (data changed outside tab, no save over it). |  |
| `store2Boot.peerNoSaveTreeReplaced` | ko | K | Faithful to English including restore, import, install and other-device cases. |  |
| `store2Boot.peerNoSaveTreeReplaced` | ja | K | Covers restore, import, install, other tab or device, as in English. |  |
| `store2Boot.peerNoSaveTreeReplaced` | cn | K | Matches English; restore, import, install and other tab/device all preserved. |  |
| `store2Boot.peerNoSaveTreeReplaced` | zh-Hant | K | Matches English including restore/import/install and other tab or device. |  |
| `store2Boot.peerNoSaveTreeReplaced` | de | K | Matches English; restore/import/install and tab/device distinctions kept. |  |
| `store2Boot.peerNoSaveTreeReplaced` | es | K | Both 'copia de seguridad' and 'respaldo' are normal in es.ts; this dialog already mixes them. Taste-only term swap. |  |
| `store2Boot.peerNoSaveTreeReplaced` | vi | K | Faithful to English; restored/imported/installed distinction and other tab or device kept; terms consistent. |  |
| `store2Boot.peerNodeReloadDrops` | ko | K | Quoted button name matches ko peerExportFirst; keeps the .bin scope and download handoff. |  |
| `store2Boot.peerNodeReloadDrops` | ja | K | Quoted button name matches ja peerExportFirst; download-handoff and exclusions preserved. |  |
| `store2Boot.peerNodeReloadDrops` | cn | K | Faithful to English; button name quoted matches peerExportFirst concept; .bin and exclusions preserved. 内嵌图 matches peerAutoExportSaved in ... |  |
| `store2Boot.peerNodeReloadDrops` | zh-Hant | K | Keeps loss, .bin scope and browser hand-off exactly; button name matches peerExportFirst. |  |
| `store2Boot.peerNodeReloadDrops` | de | K | Faithful to English including loss, .bin scope and download handoff; button name quoted consistently. |  |
| `store2Boot.peerNodeReloadDrops` | es | K | Dialog siblings peerAutoExportSaved and peerRestoreFromBin use 'copia'; swapping one string to 'respaldo' would add inconsistency. Taste. |  |
| `store2Boot.peerNodeReloadDrops` | vi | K | Matches English; button name equals vi peerExportFirst; loss of unsaved changes and export scope preserved. |  |
| `store2Boot.peerNodeReloadDropsOnly` | ko | K | Matches English; states the loss of unsaved changes. |  |
| `store2Boot.peerNodeReloadDropsOnly` | ja | K | Matches English; loss of unsaved edits stated. |  |
| `store2Boot.peerNodeReloadDropsOnly` | cn | K | Matches English; loss consequence preserved. |  |
| `store2Boot.peerNodeReloadDropsOnly` | zh-Hant | K | Matches English; states unsaved loss only. |  |
| `store2Boot.peerNodeReloadDropsOnly` | de | K | Matches English, short and effective. |  |
| `store2Boot.peerNodeReloadDropsOnly` | es | K | Matches English, no unguaranteed claim. |  |
| `store2Boot.peerNodeReloadDropsOnly` | vi | K | Short, accurate, matches English and the peerReload label. |  |
| `store2Boot.peerReload` | ko | K | Button label matches English and the loss warning; consistent with 새로고침 used in the peer dialog. |  |
| `store2Boot.peerReload` | ja | K | Short button label with the loss consequence kept; matches English. |  |
| `store2Boot.peerReload` | cn | K | Matches English; button label keeps the loss consequence; 重新加载 consistent in the dialog. |  |
| `store2Boot.peerReload` | zh-Hant | K | Matches English and peerReload wording; keeps loss consequence. |  |
| `store2Boot.peerReload` | de | K | Button label matches English and keeps the loss consequence. |  |
| `store2Boot.peerReload` | es | K | Matches English; concise button label with loss stated. |  |
| `store2Boot.peerReload` | vi | K | Button label keeps the unsaved-loss consequence; matches English and vi 'Tải lại' usage. |  |
| `store2Boot.peerReplacedTitle` | ko | K | Matches English meaning; consistent with other peer strings. |  |
| `store2Boot.peerReplacedTitle` | ja | K | Matches English; cause and unsaved-changes state preserved, register consistent with peerClean* strings. |  |
| `store2Boot.peerReplacedTitle` | cn | K | Matches English; 您 consistent with the rest of the dialog. |  |
| `store2Boot.peerReplacedTitle` | zh-Hant | K | Matches English; 您 consistent with neighbouring peer strings. |  |
| `store2Boot.peerReplacedTitle` | de | K | Matches English, Sie register, consequence kept. |  |
| `store2Boot.peerReplacedTitle` | es | K | Matches English meaning and register. |  |
| `store2Boot.peerReplacedTitle` | vi | K | Matches English meaning; register and tab terminology consistent with neighbouring peer strings. |  |
| `store2Boot.peerRestoreFromBin` | ko | K | Keeps {page} and {button} and the replace-all-data consequence. |  |
| `store2Boot.peerRestoreFromBin` | ja | K | Placeholders intact; replace-all consequence stated; matches English. |  |
| `store2Boot.peerRestoreFromBin` | cn | A | Pronoun 你 inconsistent with 您 used in the same dialog (peerReplacedTitle and the rest of store2Boot); change to 您. | 要在重新加载后找回此标签页的更改，请打开设置，然后进入 {page}，点击 {button}，再选择导出的 .bin 文件。载入该备份会用它替换你的全部已保存数据，包括另一个标签页保存的内容。 -> 要在重新加载后找回此标签页的更改，请打开设置，然后进入 {page}，点击 {button}，再选择导出的 .bin 文件。载入该备份会用它替换您的全部已保存数据，包括另一个标签页保存的内容。 |
| `store2Boot.peerRestoreFromBin` | zh-Hant | A | Pronoun 你 inconsistent: same peer dialog flow (peerReplacedTitle, peerCleanCommit) uses 您; change to 您. | 若要在重新載入後找回此分頁的變更，請開啟設定，然後進入 {page}，按下 {button}，再選擇匯出的 .bin 檔案。載入該備份會以它取代你的全部已儲存資料，包括另一個分頁儲存的內容。 -> 若要在重新載入後找回此分頁的變更，請開啟設定，然後進入 {page}，按下 {button}，再選擇匯出的 .bin 檔案。載入該備份會以它取代您的全部已儲存資料，包括另一個分頁儲存的內容。 |
| `store2Boot.peerRestoreFromBin` | de | K | Placeholders {page} and {button} intact; replacement consequence kept; Sie register. |  |
| `store2Boot.peerRestoreFromBin` | es | K | Matches English, placeholders and replace-all consequence; 'copia' vs 'respaldo' is valid usage, no wrong term. |  |
| `store2Boot.peerRestoreFromBin` | vi | K | Matches English; placeholders kept; consequence of replacing all saved data preserved. 'Việc tải' is clear next to the 'Tải sao lưu cục bộ'... |  |
| `store2Boot.peerSaveMine` | ko | A | English changed: peer may be another tab or device; added 또는 기기. | 내 것 저장 (이 탭의 버전이 다른 탭의 변경 사항을 대체합니다) -> 내 것 저장 (이 탭의 버전이 다른 탭 또는 기기의 변경 사항을 대체합니다) |
| `store2Boot.peerSaveMine` | ja | A | English changed: peer can be another tab or device; ja must say both. | 自分の変更を保存（このタブのバージョンが別のタブの変更を上書きします） -> 自分の変更を保存（このタブのバージョンが、別のタブまたはデバイスからの変更を上書きします） |
| `store2Boot.peerSaveMine` | cn | A | English changed: peer can be another tab or device; cn must say so. | 保存我的（此标签页的版本将取代另一个标签页的更改） -> 保存我的（此标签页的版本将取代来自另一个标签页或设备的更改） |
| `store2Boot.peerSaveMine` | zh-Hant | A | English changed: peer can be another tab or device; locale now says so. | 儲存我的（此分頁的版本將取代另一個分頁的變更） -> 儲存我的（此分頁的版本將取代來自另一個分頁或裝置的變更） |
| `store2Boot.peerSaveMine` | de | A | English changed to 'other tab or device'; German adds 'oder Geräts', consistent with peerFfRevert wording. | Meine speichern (die Version dieses Tabs ersetzt die Änderung des anderen Tabs) -> Meine speichern (die Version dieses Tabs ersetzt die Änderung des anderen Tabs oder Geräts) |
| `store2Boot.peerSaveMine` | es | A | Gate 2: "la otra pestaña o dispositivo" shares a feminine determiner with a masculine noun; the sibling peerFfRevert spells out both nouns. | Guardar los míos (la versión de esta pestaña reemplaza el cambio de la otra pestaña) -> Guardar los míos (la versión de esta pestaña reemplaza el cambio de la otra pestaña o del otro dispositivo) |
| `store2Boot.peerSaveMine` | vi | A | English changed: peer is now 'other tab or device'; vi must say so. | Lưu bản của tôi (phiên bản của tab này sẽ thay thế thay đổi của tab kia) -> Lưu bản của tôi (phiên bản của tab này sẽ thay thế thay đổi từ tab hoặc thiết bị khác) |
| `store2Boot.peerWaitingSend` | ko | K | Matches English; status note with no extra claim. |  |
| `store2Boot.peerWaitingSend` | ja | K | Matches English; no extra claim. |  |
| `store2Boot.peerWaitingSend` | cn | K | Matches English; no extra claims. |  |
| `store2Boot.peerWaitingSend` | zh-Hant | K | Matches English and caller state; no extra claims. |  |
| `store2Boot.peerWaitingSend` | de | K | Matches English; status note accurate and in Sie-neutral wording. |  |
| `store2Boot.peerWaitingSend` | es | K | Matches English, no unguaranteed claim. |  |
| `store2Boot.peerWaitingSend` | vi | K | Matches English; accurate status note with no extra claims. |  |
| `store2Boot.recoveryCountsSkipped` | ko | K | Matches English, keeps the consequence that missing items show broken. |  |
| `store2Boot.recoveryCountsSkipped` | ja | K | Matches English; consequence for missing items kept. |  |
| `store2Boot.recoveryCountsSkipped` | cn | K | Matches English; 您 consistent in recovery screen. |  |
| `store2Boot.recoveryCountsSkipped` | zh-Hant | K | Matches English; 您 consistent with recovery screen strings. |  |
| `store2Boot.recoveryCountsSkipped` | de | K | Matches English, consequence kept, Sie consistent. |  |
| `store2Boot.recoveryCountsSkipped` | es | K | Matches English; "roto" is effective for "broken". |  |
| `store2Boot.recoveryCountsSkipped` | vi | K | Matches English; skipped-check state and broken-display consequence preserved; Bạn register consistent. |  |
| `store2Boot.recoveryCountsUnchecked` | ko | K | Matches English; 인레이 term consistent with ko peer strings. |  |
| `store2Boot.recoveryCountsUnchecked` | ja | K | Matches English; unchecked state and consequence kept. |  |
| `store2Boot.recoveryCountsUnchecked` | cn | K | Matches English; 内嵌资源 consistent with recoveryChecking. |  |
| `store2Boot.recoveryCountsUnchecked` | zh-Hant | K | Matches English; keeps unknown-presence and broken-display consequence. |  |
| `store2Boot.recoveryCountsUnchecked` | de | K | Matches English, consequence kept, Sie consistent. |  |
| `store2Boot.recoveryCountsUnchecked` | es | K | Matches English meaning. |  |
| `store2Boot.recoveryCountsUnchecked` | vi | K | Matches English; unknown-presence outcome and remedy preserved. |  |
| `store2Boot.recoveryFenceNotDurable` | ko | K | Matches English as it stands; the 'did not start' overclaim is an English issue. |  |
| `store2Boot.recoveryFenceNotDurable` | ja | K | Matches English as it stands; the possible overclaim is in English. |  |
| `store2Boot.recoveryFenceNotDurable` | cn | K | Matches English exactly, no added claim. English 'did not start' may overclaim (safety record was written); flagged as English issue for in... |  |
| `store2Boot.recoveryFenceNotDurable` | zh-Hant | K | Faithful to English; judged against English as it stands. |  |
| `store2Boot.recoveryFenceNotDurable` | de | K | Matches English and uses Datenträger like neighbouring recovery strings. |  |
| `store2Boot.recoveryFenceNotDurable` | es | K | Matches English as it stands. 'Did not start' may overclaim in English; flagged as an English source issue. |  |
| `store2Boot.recoveryFenceNotDurable` | vi | K | Faithful to English; the overclaim is in the English source, not the vi rendering. |  |
| `store2Boot.recoveryFreshBody` | ko | K | Matches English; keeps that saved versions stay but are unused. |  |
| `store2Boot.recoveryFreshBody` | ja | K | Matches English; saved versions stay but unused is stated. |  |
| `store2Boot.recoveryFreshBody` | cn | K | Matches English; stays-on-disk and not-used distinction preserved. |  |
| `store2Boot.recoveryFreshBody` | zh-Hant | K | Matches English; keeps consequence and confirmation question. |  |
| `store2Boot.recoveryFreshBody` | de | K | Matches English, consequence and question kept. |  |
| `store2Boot.recoveryFreshBody` | es | K | Matches English, consequence preserved. |  |
| `store2Boot.recoveryFreshBody` | vi | K | Matches English; saved versions stay but unused, preserved; 'Tiếp tục?' fits Cancel/Start empty buttons. |  |
| `store2Boot.recoveryInstallBody` | ko | K | Matches English, no change in consequence. |  |
| `store2Boot.recoveryInstallBody` | ja | K | Matches English; other versions kept until clean-up. |  |
| `store2Boot.recoveryInstallBody` | cn | K | Matches English. |  |
| `store2Boot.recoveryInstallBody` | zh-Hant | K | Matches English, keeps other versions retained until clean-up. |  |
| `store2Boot.recoveryInstallBody` | de | K | Matches English; consistent terms with recoveryFreshBody. |  |
| `store2Boot.recoveryInstallBody` | es | K | Matches English meaning. |  |
| `store2Boot.recoveryInstallBody` | vi | K | Matches English; other versions kept until clean-up preserved. |  |
| `store2Boot.recoveryMissingImages` | ko | K | Function and 0/1/N branches preserved; matches English. |  |
| `store2Boot.recoveryMissingImages` | ja | K | Function signature, 0/1/N branches and count preserved; matches English. |  |
| `store2Boot.recoveryMissingImages` | cn | K | Count forms 0, 1, N correct; no placeholder change needed. |  |
| `store2Boot.recoveryMissingImages` | zh-Hant | K | Plural branches 0/1/N correct, count interpolation intact, meaning matches. |  |
| `store2Boot.recoveryMissingImages` | de | K | Plural branches 0, 1, N correct and faithful. |  |
| `store2Boot.recoveryMissingImages` | es | K | Matches English; 0/1/N forms correct. |  |
| `store2Boot.recoveryMissingImages` | vi | K | Matches English for 0, 1 and N; interpolation and branches intact; no plural needed in Vietnamese. |  |
| `store2Boot.recoveryMissingInlays` | ko | K | Keeps the upper-bound 'at most' meaning and all branches. |  |
| `store2Boot.recoveryMissingInlays` | ja | K | Upper-bound wording (最大) kept in 1 and N branches; 0 branch matches English. |  |
| `store2Boot.recoveryMissingInlays` | cn | K | Upper-bound '最多' preserved for 1 and N; 0 form matches English. |  |
| `store2Boot.recoveryMissingInlays` | zh-Hant | K | Keeps upper-bound sense (最多) and 0/1/N branches. |  |
| `store2Boot.recoveryMissingInlays` | de | K | Keeps upper-bound 'Bis zu' meaning; plural branches correct. |  |
| `store2Boot.recoveryMissingInlays` | es | K | Matches English; upper-bound meaning kept ("Como máximo"), plural forms correct. |  |
| `store2Boot.recoveryMissingInlays` | vi | K | Keeps the 'up to' upper-bound meaning (có thể có tới); all branches and interpolation intact. |  |
| `store2Boot.recoveryOlderTitle` | ko | K | Matches English; date interpolation intact. Register mix with 할까요 titles is taste across the file. |  |
| `store2Boot.recoveryOlderTitle` | ja | K | Matches English; date interpolation intact. |  |
| `store2Boot.recoveryOlderTitle` | cn | K | Matches English; date interpolation intact. |  |
| `store2Boot.recoveryOlderTitle` | zh-Hant | K | Matches English; date interpolation intact; question form consistent. |  |
| `store2Boot.recoveryOlderTitle` | de | K | Matches English; date interpolation grammatical. |  |
| `store2Boot.recoveryOlderTitle` | es | K | Matches English; term "respaldo" consistent with recoveryOlderBody. |  |
| `store2Boot.recoveryOlderTitle` | vi | K | Matches English; date interpolation intact; question form suits Cancel/Use older backup buttons. |  |
| `store2Boot.recoveryPickTitle` | ko | R | Locale matches English, but the caller inserts '저장됨(시간 알 수 없음)' when time is unknown, giving a garbled title; fix at caller or English. |  |
| `store2Boot.recoveryPickTitle` | ja | R | English unchanged; ja matches it, but an unknown time inserts '保存（日時不明）' into '${date}に保存された', so the title reads broken. Caller or English... |  |
| `store2Boot.recoveryPickTitle` | cn | R | cn matches English, but caller passes the fallback '已保存（时间未知）' as date, giving a garbled title; caller or English fix needed. |  |
| `store2Boot.recoveryPickTitle` | zh-Hant | R | Caller passes recoverySavedUnknownTime as date, giving '要使用 已儲存（時間未知） 儲存的版本嗎？'; composition flaw at caller, English has same flaw. |  |
| `store2Boot.recoveryPickTitle` | de | R | de matches English, but caller inserts 'unknown time' fallback after 'am', giving a broken sentence; English/caller composition fix needed ... |  |
| `store2Boot.recoveryPickTitle` | es | R | Unknown-time fallback is inserted into the date slot, giving 'guardada el Guardada (hora desconocida)'; caller or English composition fix n... |  |
| `store2Boot.recoveryPickTitle` | vi | R | Vi matches English; with unknown time caller inserts 'Đã lưu (không rõ thời gian)' after 'đã lưu vào', garbling the title. Caller/English f... |  |
| `store2Boot.recoveryRestoreTitle` | ko | K | Matches English as it stands; body and the older-backup question carry the rest. |  |
| `store2Boot.recoveryRestoreTitle` | ja | K | Matches English as it stands; date interpolation intact. |  |
| `store2Boot.recoveryRestoreTitle` | cn | K | Matches English; restore of older backup is asked separately (recoveryOlderTitle). English title names the newest backup only. |  |
| `store2Boot.recoveryRestoreTitle` | zh-Hant | K | Matches English as it stands. |  |
| `store2Boot.recoveryRestoreTitle` | de | K | Matches English; term Backup consistent. |  |
| `store2Boot.recoveryRestoreTitle` | es | K | Matches English as it stands; English defect noted. |  |
| `store2Boot.recoveryRestoreTitle` | vi | K | Matches English; date interpolation intact; consistent 'bản sao lưu' term. |  |
| `store2Boot.recoverySavedLine` | ko | K | Short row label, matches English; date interpolation intact. |  |
| `store2Boot.recoverySavedLine` | ja | K | Short row label matching English; unknown-time case uses a separate key. |  |
| `store2Boot.recoverySavedLine` | cn | K | Short row label matching English. |  |
| `store2Boot.recoverySavedLine` | zh-Hant | K | Short row label matching English; date interpolation intact. |  |
| `store2Boot.recoverySavedLine` | de | K | Short row label, matches English. |  |
| `store2Boot.recoverySavedLine` | es | K | Matches English; short row label. |  |
| `store2Boot.recoverySavedLine` | vi | K | Short row label matching English; date interpolation intact. |  |
| `store2Boot.recoveryStaysInRecovery` | ko | K | Matches English; recovery-state wording consistent with recovery screen. |  |
| `store2Boot.recoveryStaysInRecovery` | ja | K | Matches English; 復旧 consistent with recovery strings in ja. |  |
| `store2Boot.recoveryStaysInRecovery` | cn | K | Matches English; 恢复状态 consistent with recovery screen terms. |  |
| `store2Boot.recoveryStaysInRecovery` | zh-Hant | K | Matches English; 復原 consistent with recovery screen. |  |
| `store2Boot.recoveryStaysInRecovery` | de | K | Matches English. |  |
| `store2Boot.recoveryStaysInRecovery` | es | K | Matches English meaning. |  |
| `store2Boot.recoveryStaysInRecovery` | vi | K | Matches English; 'khôi phục' state term consistent with recovery screen. |  |
| `store2Boot.recoveryTooNewBody` | ko | K | Matches English; gives the update-then-reload remedy. |  |
| `store2Boot.recoveryTooNewBody` | ja | K | Matches English; remedy (update, reload) kept. |  |
| `store2Boot.recoveryTooNewBody` | cn | K | Matches English; imperative remedy with 请 is standard. |  |
| `store2Boot.recoveryTooNewBody` | zh-Hant | K | Matches English; remedy 請更新 is standard register. |  |
| `store2Boot.recoveryTooNewBody` | de | K | Matches English, remedy kept, Sie imperative. |  |
| `store2Boot.recoveryTooNewBody` | es | K | Matches English, remedy preserved. |  |
| `store2Boot.recoveryTooNewBody` | vi | K | Matches English; remedy (update, then reload) preserved. |  |
| `store2Boot.recoveryUnknown` | ko | K | Matches English; keeps the unconfirmed outcome. |  |
| `store2Boot.recoveryUnknown` | ja | K | Matches English; unknown outcome and remedy kept. |  |
| `store2Boot.recoveryUnknown` | cn | K | Matches English; uncertainty about completion preserved. |  |
| `store2Boot.recoveryUnknown` | zh-Hant | K | Matches English; keeps uncertainty and remedy. |  |
| `store2Boot.recoveryUnknown` | de | K | Matches English; uncertainty preserved. |  |
| `store2Boot.recoveryUnknown` | es | K | Matches English; uncertainty preserved. |  |
| `store2Boot.recoveryUnknown` | vi | K | Matches English; unknown-outcome distinction preserved without claiming a result. |  |
| `store2Boot.recoveryUnknownLists` | ko | K | Matches English meaning and count interpolation. |  |
| `store2Boot.recoveryUnknownLists` | ja | K | Count interpolation intact; matches English meaning (neither counted as present nor missing). |  |
| `store2Boot.recoveryUnknownLists` | cn | K | Faithful to English 'either way'; function signature and count intact. English phrase is vague. |  |
| `store2Boot.recoveryUnknownLists` | zh-Hant | K | Faithful to English; count interpolation intact. |  |
| `store2Boot.recoveryUnknownLists` | de | K | Faithful to English; vague phrase 'in keiner Richtung' mirrors English 'either way'. |  |
| `store2Boot.recoveryUnknownLists` | es | K | Matches English; "en ningún sentido" is faithful to the vague English. |  |
| `store2Boot.recoveryUnknownLists` | vi | K | Faithful to English including count; vague wording originates in English. |  |
| `store2Boot.withoutBody` | ko | K | Matches English; keeps that old files are kept and listed parts are left out. |  |
| `store2Boot.withoutBody` | ja | K | Matches English; partial-loss and old-files-kept distinctions preserved. |  |
| `store2Boot.withoutBody` | cn | K | Matches English; old-files-kept and left-out distinction preserved. |  |
| `store2Boot.withoutBody` | zh-Hant | K | Keeps partial-conversion consequence and old files retained. |  |
| `store2Boot.withoutBody` | de | K | Matches English; kept-files distinction preserved. |  |
| `store2Boot.withoutBody` | es | K | Matches English; omission and kept-files distinctions preserved. |  |
| `store2Boot.withoutBody` | vi | K | Matches English; omitted parts and old files kept (not deleted) both preserved. |  |
| `store2ImportDone` | ko | K | Matches English; 가져왔습니다 consistent with import flow wording. |  |
| `store2ImportDone` | ja | K | Duplicate entry; same judgment, matches English. |  |
| `store2ImportDone` | cn | K | Duplicate assignment entry; same judgment: matches English. |  |
| `store2ImportDone` | zh-Hant | K | Matches English; keeps earlier-version retention and reload note. |  |
| `store2ImportDone` | de | K | Duplicate assignment entry; matches English. |  |
| `store2ImportDone` | es | K | Duplicate path entry; same judgment: matches English. |  |
| `store2ImportDone` | vi | K | Matches English; also shown for old numbered-backup restore, where wording remains true. |  |
| `store2ImportNotFlushed` | ko | K | Keeps the unconfirmed-write distinction and the finish-at-start remedy. |  |
| `store2ImportNotFlushed` | ja | K | Duplicate entry; same judgment, matches English. |  |
| `store2ImportNotFlushed` | cn | K | Duplicate assignment entry; same judgment: matches English. |  |
| `store2ImportNotFlushed` | zh-Hant | K | Preserves unconfirmed-write distinction and start-up completion. |  |
| `store2ImportNotFlushed` | de | A | Duplicate assignment entry; same term fix Festplatte to Datenträger for consistency with sibling strings. | ... bestätigt, dass es auf die Festplatte geschrieben wurde. Die A... -> ... bestätigt, dass es auf den Datenträger geschrieben wurde. Die A... |
| `store2ImportNotFlushed` | es | K | Duplicate path entry; same judgment: matches English. |  |
| `store2ImportNotFlushed` | vi | K | Matches English; unconfirmed write and reload behavior preserved. |  |
| `store2RestoreDone` | ko | K | Matches English; prior version kept in list. |  |
| `store2RestoreDone` | ja | K | Duplicate entry; same judgment, matches English. |  |
| `store2RestoreDone` | cn | K | Duplicate assignment entry; same judgment: matches English. |  |
| `store2RestoreDone` | zh-Hant | K | Matches English; retention of previous version kept. |  |
| `store2RestoreDone` | de | K | Duplicate assignment entry; matches English. |  |
| `store2RestoreDone` | es | K | Duplicate path entry; same judgment: matches English. |  |
| `store2RestoreDone` | vi | K | Matches English; previous version kept in list preserved. |  |
| `store2RestoreNone` | ko | K | Matches English including the 5 minute interval. |  |
| `store2RestoreNone` | ja | K | Duplicate entry; same judgment, matches English. |  |
| `store2RestoreNone` | cn | K | Duplicate assignment entry; same judgment: matches English. |  |
| `store2RestoreNone` | zh-Hant | K | Matches English; 5-minute interval kept. |  |
| `store2RestoreNone` | de | K | Duplicate assignment entry; matches English. |  |
| `store2RestoreNone` | es | K | Duplicate path entry; same judgment: matches English. |  |
| `store2RestoreNone` | vi | K | Matches English including the 5-minute interval; no extra claim. |  |
| `store2RestoreNotFlushed` | ko | K | Keeps the unconfirmed-write distinction and the finish-at-start remedy. |  |
| `store2RestoreNotFlushed` | ja | K | Matches English; unconfirmed write and start-up finish preserved. |  |
| `store2RestoreNotFlushed` | cn | K | Matches English; unconfirmed write and start-up completion preserved. |  |
| `store2RestoreNotFlushed` | zh-Hant | K | Preserves unconfirmed-write distinction and start-up completion. |  |
| `store2RestoreNotFlushed` | de | K | Matches English and uses Datenträger. |  |
| `store2RestoreNotFlushed` | es | K | Matches English; unconfirmed write stated. |  |
| `store2RestoreNotFlushed` | vi | K | Matches English; restore landed but disk write unconfirmed, preserved. |  |
| `store2RestoreOldRow` | ko | K | Short row label prefix, matches English; interpolation intact. |  |
| `store2RestoreOldRow` | ja | K | Short row prefix; interpolation intact. |  |
| `store2RestoreOldRow` | cn | K | Short row prefix, matches English; 旧版 acceptable. |  |
| `store2RestoreOldRow` | zh-Hant | K | Short row label, interpolation intact. |  |
| `store2RestoreOldRow` | de | K | Short row label 'Alt:' matches English. |  |
| `store2RestoreOldRow` | es | K | Short row label matching English. |  |
| `store2RestoreOldRow` | vi | K | Short row prefix matching English; interpolation intact. |  |
| `studioAssetBulkClash` | ko | K | All three reason branches preserved; wording matches English and 해요 register of the Studio panel. |  |
| `studioAssetBulkClash` | ja | K | All three reasons preserved; interpolations and structure intact. |  |
| `studioAssetBulkClash` | cn | K | All three reasons match English; 资源 consistent; expressions intact. |  |
| `studioAssetBulkClash` | zh-Hant | A | Inconsistent term: 資產 here, but same list's FilterEmpty, DeletedMany and cn use 資源 (89 uses); clipboard-only 素材 would be a third variant. | (from, to, reason) => reason === 'blank'         ? &#96;${from}：新名稱將為空&#96;         : reason === 'taken'             ? &#96;${from} → ${to}：該名稱已被使用&#96;             : &#... -> (from: string, to: string, reason: 'blank' \| 'taken' \| 'repeated') => reason === 'blank'         ? &#96;${from}：新名稱將為空&#96;         : reason === 'taken'             ? ... |
| `studioAssetBulkClash` | de | K | Matches English for all three reasons. |  |
| `studioAssetBulkClash` | es | K | Matches English for all three reasons; interpolations intact. |  |
| `studioAssetBulkClash` | vi | K | All three branches match English; from/to interpolations and arrows intact; terms consistent. |  |
| `studioAssetBulkFlagged` | ko | K | Matches English; interpolations intact; 'Studio' used in neighboring strings. |  |
| `studioAssetBulkFlagged` | ja | K | Matches English; paths interpolation intact. |  |
| `studioAssetBulkFlagged` | cn | K | Matches English; interpolations intact. |  |
| `studioAssetBulkFlagged` | zh-Hant | K | Matches English; interpolations intact. |  |
| `studioAssetBulkFlagged` | de | A | Agreement broken for n=1 ('1 davon sind'); count known at call site (MC-5631). | (n, paths) => &#96;${n} davon sind Ste... -> (n: number, paths: string) => n === 1 ? &#96;1 davon ist eine Stelle, die Studio nicht sicher bearbeiten kann: ${paths}&#96; : &#96;${n} davon sind Ste... |
| `studioAssetBulkFlagged` | es | A | Broken plural: n can be 1 ("1 de ellos están"). | (n, paths) => &#96;${n} de ellos están ... -> (n, paths) => n === 1 ? &#96;1 de ellos está en un lugar que Studio no puede editar con seguridad: ${paths}&#96; : &#96;${n} de ellos están ... |
| `studioAssetBulkFlagged` | vi | K | Matches English; 'Trong số đó' resolves the 'of them' reference; paths interpolation intact. |  |
| `studioAssetBulkMore` | ko | K | Short overflow label, matches English. |  |
| `studioAssetBulkMore` | ja | K | Matches English overflow line. |  |
| `studioAssetBulkMore` | cn | K | Matches English. |  |
| `studioAssetBulkMore` | zh-Hant | K | Matches English overflow line. |  |
| `studioAssetBulkMore` | de | K | 'und N weitere' works for any N>=1. |  |
| `studioAssetBulkMore` | es | K | "y ${n} más" is correct for any n. |  |
| `studioAssetBulkMore` | vi | K | Matches English overflow line; interpolation intact. |  |
| `studioAssetBulkNameLists` | ko | A | English 'N more' marks these as additional and outside the Refs count; Korean drops that distinction. | (n, paths) => &#96;${n}개는 이름 목록에 이름이 나열돼 있어요: ${paths}&#96; -> (n: number, paths: string) => &#96;그 밖에 ${n}개는 이름 목록에 이름이 나열돼 있어요: ${paths}&#96; |
| `studioAssetBulkNameLists` | ja | K | Matches English; 'さらに' conveys additional to the count. |  |
| `studioAssetBulkNameLists` | cn | K | Matches English; '另有' signals additional to count. |  |
| `studioAssetBulkNameLists` | zh-Hant | K | Matches English, 另有 conveys 'more'. |  |
| `studioAssetBulkNameLists` | de | A | Agreement broken for n=1 ('1 weitere führen'); count known at call site (MC-5631). | (n, paths) => &#96;${n} weitere führen... -> (n: number, paths: string) => n === 1 ? &#96;1 weiteres führt die Namen in einer Namensliste auf: ${paths}&#96; : &#96;${n} weitere führen... |
| `studioAssetBulkNameLists` | es | A | Broken plural: n can be 1 ("1 más enumeran"). | (n, paths) => &#96;${n} más enumeran lo... -> (n, paths) => n === 1 ? &#96;1 más enumera los nombres en una lista de nombres: ${paths}&#96; : &#96;${n} más enumeran lo... |
| `studioAssetBulkNameLists` | vi | K | Matches English; 'khác' conveys 'more' (additional to the count); paths intact. |  |
| `studioAssetBulkRefs` | ko | K | Matches English; no plural issue in Korean. English lacks a singular form. |  |
| `studioAssetBulkRefs` | ja | K | Matches English; not-changed consequence preserved. |  |
| `studioAssetBulkRefs` | cn | K | Matches English; not-changed consequence preserved. |  |
| `studioAssetBulkRefs` | zh-Hant | K | Matches English; keeps unchanged-reference consequence. |  |
| `studioAssetBulkRefs` | de | A | Broken plural: n=1 reads '1 Felder erwähnen'. Singular branch keeps plural 'die alten Namen' as English does (one field may mention several... | (n) => &#96;${n} Felder erwähne... -> (n: number) => n === 1 ? '1 Feld erwähnt die alten Namen. Es wird nicht geändert und verweist weiterhin auf die alten Namen.' : &#96;${n} Felder erwähne... |
| `studioAssetBulkRefs` | es | A | Broken plural: n can be 1 ("1 campos mencionan"). | (n) => &#96;${n} campos menciona... -> (n) => n === 1 ? &#96;1 campo menciona los nombres antiguos. No se modifica, así que seguirá apuntando a los nombres antiguos.&#96; : &#96;${n} campos menciona... |
| `studioAssetBulkRefs` | vi | K | Matches English; 'trường' consistent with studioAssetBulkNoRefs; no plural needed in Vietnamese. |  |
| `studioAssetBulkRenameTitle` | ko | K | Matches English heading with count; function intact. |  |
| `studioAssetBulkRenameTitle` | ja | K | Matches English; count interpolation intact. |  |
| `studioAssetBulkRenameTitle` | cn | K | Matches English; interpolation intact. |  |
| `studioAssetBulkRenameTitle` | zh-Hant | K | Matches English; interpolation intact. |  |
| `studioAssetBulkRenameTitle` | de | K | Heading reads correctly for 1 and N. |  |
| `studioAssetBulkRenameTitle` | es | A | Broken plural: n can be 1 ("1 seleccionados"). | (n) => &#96;Renombrar ${n} seleccionados&#96; -> (n) => n === 1 ? &#96;Renombrar 1 seleccionado&#96; : &#96;Renombrar ${n} seleccionados&#96; |
| `studioAssetBulkRenameTitle` | vi | K | Matches English; Vietnamese needs no plural; 'mục' is neutral and fits. |  |
| `studioAssetBulkRenamed` | ko | K | Matches English; Korean counter handles n=1. |  |
| `studioAssetBulkRenamed` | ja | K | Matches English undo toast. |  |
| `studioAssetBulkRenamed` | cn | K | Matches English; 资源 is the established cn term (studioKindDisplay, studioAssetDeletedMany). |  |
| `studioAssetBulkRenamed` | zh-Hant | A | Inconsistent term: 資產 versus 資源 in sibling toast DeletedMany, FilterEmpty and cn BulkRenamed; use dominant 資源. | (n) => &#96;已重新命名 ${n} 個資產&#96; -> (n: number) => &#96;已重新命名 ${n} 個資源&#96; |
| `studioAssetBulkRenamed` | de | A | Plural broken for n=1 ('1 Assets'); count known at call site (MC-5631). | (n) => &#96;${n} Assets umbenannt&#96; -> (n: number) => n === 1 ? '1 Asset umbenannt' : &#96;${n} Assets umbenannt&#96; |
| `studioAssetBulkRenamed` | es | A | Broken plural: n can be 1 ("1 recursos renombrados"). | (n) => &#96;${n} recursos renombrados&#96; -> (n) => n === 1 ? &#96;1 recurso renombrado&#96; : &#96;${n} recursos renombrados&#96; |
| `studioAssetBulkRenamed` | vi | K | Matches English; 'tài nguyên' consistent for asset in this vi file. |  |
| `studioAssetBulkWillRename` | ko | K | Matches English; Korean counter 개 handles n=1 correctly. |  |
| `studioAssetBulkWillRename` | ja | K | Matches English; no plural needed in Japanese. |  |
| `studioAssetBulkWillRename` | cn | K | Matches English; no plural needed in Chinese. |  |
| `studioAssetBulkWillRename` | zh-Hant | K | Matches English and neighbour 項 unit. |  |
| `studioAssetBulkWillRename` | de | A | Plural form broken for n=1 ('1 werden'); call site has the count (MC-5631). | (n) => &#96;${n} werden umbenannt&#96; -> (n: number) => n === 1 ? '1 wird umbenannt' : &#96;${n} werden umbenannt&#96; |
| `studioAssetBulkWillRename` | es | A | Broken plural: n can be 1 ("Se renombrarán 1"). | (n) => &#96;Se renombrarán ${n}&#96; -> (n) => n === 1 ? &#96;Se renombrará 1&#96; : &#96;Se renombrarán ${n}&#96; |
| `studioAssetBulkWillRename` | vi | K | Matches English; 'mục' makes the unit explicit; interpolation intact. |  |
| `studioAssetCheckProgress` | ko | K | Progress form 'x / y MB' is conventional and keeps both interpolations. |  |
| `studioAssetCheckProgress` | ja | K | Progress format 'x / y MB' fits the control; MB per rule. |  |
| `studioAssetCheckProgress` | cn | K | 'x / y MB' is a conventional progress format; MB kept. |  |
| `studioAssetCheckProgress` | zh-Hant | K | Progress format matches English; MB kept. |  |
| `studioAssetCheckProgress` | de | K | 'x von y MB' matches English and MB convention. |  |
| `studioAssetCheckProgress` | es | K | "${x} de ${y} MB" is correct and keeps MB. |  |
| `studioAssetCheckProgress` | vi | K | Progress format 'x / y MB' matches English; MB unit kept per rule. |  |
| `studioAssetCopied` | ko | K | Matches English; interpolations intact. |  |
| `studioAssetCopied` | ja | K | Matches English; interpolations intact. |  |
| `studioAssetCopied` | cn | K | Whole clipboard flow (Paste, Copied, CutDone, CopyRestricted, Pasted, Finish*) consistently uses 素材; partial swap to 资源 would split it. Tas... |  |
| `studioAssetCopied` | zh-Hant | K | Matches English; 素材 consistent with Studio clipboard strings. |  |
| `studioAssetCopied` | de | K | Has correct 1/N branch, matches English. |  |
| `studioAssetCopied` | es | K | Singular and plural handled; matches English. |  |
| `studioAssetCopied` | vi | K | Matches English; count and owner interpolations intact; Vietnamese needs no singular branch. |  |
| `studioAssetCutDone` | ko | K | Matches English including the finish-the-move remedy. |  |
| `studioAssetCutDone` | ja | K | Matches English including the finish-the-move remedy. |  |
| `studioAssetCutDone` | cn | K | Same clipboard cluster uses 素材 throughout; changing it to 资源 would create inconsistency, not fix one. |  |
| `studioAssetCutDone` | zh-Hant | K | Matches English incl. finish-move remedy; 請 standard register. |  |
| `studioAssetCutDone` | de | K | Correct plural and remedy sentence kept. |  |
| `studioAssetCutDone` | es | A | Plural agreement: "Pégalos" is wrong when n is 1; neutral "Pega" fits both. | ...tados&#96;} de ${from}. Pégalos en un personaje o módulo... -> ...tados&#96;} de ${from}. Pega en un personaje o módulo... |
| `studioAssetCutDone` | vi | K | Matches English including the finish-move remedy; Hãy imperative consistent with neighbours. |  |
| `studioAssetEmotionsElsewhere` | ko | K | Matches English; 개 counter covers 1 and N. |  |
| `studioAssetEmotionsElsewhere` | ja | K | Matches English; no plural needed. |  |
| `studioAssetEmotionsElsewhere` | cn | K | Matches English; count intact. |  |
| `studioAssetEmotionsElsewhere` | zh-Hant | K | Matches English; count interpolation intact. |  |
| `studioAssetEmotionsElsewhere` | de | K | Plural branches correct. |  |
| `studioAssetEmotionsElsewhere` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetEmotionsElsewhere` | vi | K | Matches English; no plural branch needed in Vietnamese. |  |
| `studioAssetEmotionsElsewhere_placeholder_unused` | vi | K | placeholder |  |
| `studioAssetFileGone` | ko | K | Matches English; states the row was not restored. |  |
| `studioAssetFileGone` | ja | K | Matches English; only this row left out is stated. |  |
| `studioAssetFileGone` | cn | K | Matches English; partial-result wording preserved. |  |
| `studioAssetFileGone` | zh-Hant | K | Matches English; 列 consistent with other Studio row strings. |  |
| `studioAssetFileGone` | de | K | Matches English; only this row not restored is preserved. |  |
| `studioAssetFileGone` | es | K | Matches English; claim limited to the one row. |  |
| `studioAssetFileGone` | vi | K | Matches English; row left out and not restored is stated accurately. |  |
| `studioAssetFilterEmpty` | ko | K | Matches English; query interpolation intact. |  |
| `studioAssetFilterEmpty` | ja | K | Matches English; query interpolation intact. |  |
| `studioAssetFilterEmpty` | cn | K | Matches English; uses established 资源. |  |
| `studioAssetFilterEmpty` | zh-Hant | K | Matches English; 資源 is the general locale term, the mix with 素材 is minor. |  |
| `studioAssetFilterEmpty` | de | K | Matches English, quotes straight. |  |
| `studioAssetFilterEmpty` | es | K | Matches English; straight quotes and interpolation intact. |  |
| `studioAssetFilterEmpty` | vi | K | Matches English; query interpolation and straight quotes intact. |  |
| `studioAssetFinishDone` | ko | K | Matches English as it stands; the n=0 reading is an English issue. |  |
| `studioAssetFinishDone` | ja | K | Matches English; the n=0 oddity originates in English/caller. |  |
| `studioAssetFinishDone` | cn | K | Move flow uses 素材 with Paste, Pasted and FinishOffer siblings; edit would split terms within one flow. |  |
| `studioAssetFinishDone` | zh-Hant | K | Matches English; 素材 consistent. |  |
| `studioAssetFinishDone` | de | K | Plural branch correct; matches English. |  |
| `studioAssetFinishDone` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetFinishDone` | vi | K | Matches English; n=0 oddity originates in English and caller. |  |
| `studioAssetFinishOffer` | ko | K | Matches English; states removal from source with count. |  |
| `studioAssetFinishOffer` | ja | K | Matches English; removal not yet done is conveyed by heading. |  |
| `studioAssetFinishOffer` | cn | K | Same clipboard and move cluster uses 素材; swapping to 资源 leaves the screen mixed. |  |
| `studioAssetFinishOffer` | zh-Hant | K | Matches English; keeps removal consequence. |  |
| `studioAssetFinishOffer` | de | K | Plural branch correct, matches English. |  |
| `studioAssetFinishOffer` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetFinishOffer` | vi | K | Matches English; heading states removal is pending; interpolations intact. |  |
| `studioAssetFinishOpen` | ko | K | Matches English; 스튜디오 and Studio are both used across ko, so no single correct term. |  |
| `studioAssetFinishOpen` | ja | K | Matches English remedy. |  |
| `studioAssetFinishOpen` | cn | K | Matches English; 请 before imperative is standard. |  |
| `studioAssetFinishOpen` | zh-Hant | K | Matches English; 請 before imperative is standard register. |  |
| `studioAssetFinishOpen` | de | K | Matches English; infinitive instruction style consistent with the sibling Studio strings. |  |
| `studioAssetFinishOpen` | es | K | Matches English; tú imperative consistent. |  |
| `studioAssetFinishOpen` | vi | K | Matches English; remedy preserved; Hãy imperative consistent. |  |
| `studioAssetFinishRefs` | ko | K | Matches English; Korean needs no plural branch. |  |
| `studioAssetFinishRefs` | ja | K | Matches English; not-changed consequence kept. |  |
| `studioAssetFinishRefs` | cn | K | Matches English; not-changed consequence preserved. |  |
| `studioAssetFinishRefs` | zh-Hant | K | Matches English; no plural issue in Chinese. |  |
| `studioAssetFinishRefs` | de | K | Singular and plural branches correct. |  |
| `studioAssetFinishRefs` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetFinishRefs` | vi | K | Matches English; 'trường' consistent; unchanged-fields guarantee preserved. |  |
| `studioAssetFinishSkipped` | ko | K | Matches English structure, comma join and closing sentence preserved. |  |
| `studioAssetFinishSkipped` | ja | K | Structure, join and trailing sentence preserved; uses Japanese comma and full stop. |  |
| `studioAssetFinishSkipped` | cn | K | Matches English; join with Chinese comma and 'stay in place' consequence preserved. |  |
| `studioAssetFinishSkipped` | zh-Hant | K | Fragments and locale comma join match English; structure preserved. |  |
| `studioAssetFinishSkipped` | de | K | Matches English structure and join; sentence reads acceptably in German. |  |
| `studioAssetFinishSkipped` | es | K | Matches English structure and join; fragments mirror terse English. |  |
| `studioAssetFinishSkipped` | vi | K | Matches English structure, join and closing sentence; interpolations and filter logic intact. |  |
| `studioAssetImportJoins` | ko | K | Matches English; interpolations intact. |  |
| `studioAssetImportJoins` | ja | K | Matches English; interpolations intact. |  |
| `studioAssetImportJoins` | cn | K | Matches English; 行 consistent with studioAssetMovesSameName and RenameJoins. |  |
| `studioAssetImportJoins` | zh-Hant | K | Matches English; 列 consistent with studioAssetRenameJoins. |  |
| `studioAssetImportJoins` | de | K | Matches English. |  |
| `studioAssetImportJoins` | es | K | Matches English meaning. |  |
| `studioAssetImportJoins` | vi | K | Matches English; 'hàng' term consistent; f and x interpolations intact. |  |
| `studioAssetMergeAlreadyShows` | ko | K | Matches English heading including unchanged. |  |
| `studioAssetMergeAlreadyShows` | ja | K | Matches English heading. |  |
| `studioAssetMergeAlreadyShows` | cn | K | Matches English, including 'unchanged'. |  |
| `studioAssetMergeAlreadyShows` | zh-Hant | K | Matches English; unchanged outcome kept. |  |
| `studioAssetMergeAlreadyShows` | de | K | Matches English. |  |
| `studioAssetMergeAlreadyShows` | es | K | Matches English; short section heading. |  |
| `studioAssetMergeAlreadyShows` | vi | K | Matches English; unchanged outcome preserved. |  |
| `studioAssetMergeArchivedCharacters` | ko | K | Matches English; keeps 'not checked'. |  |
| `studioAssetMergeArchivedCharacters` | ja | K | Matches English; 'not checked' preserved. |  |
| `studioAssetMergeArchivedCharacters` | cn | K | Matches English; not-checked distinction preserved; no plural needed. |  |
| `studioAssetMergeArchivedCharacters` | zh-Hant | K | Matches English; 'not checked' kept, no plural needed. |  |
| `studioAssetMergeArchivedCharacters` | de | K | Plural branches correct, 'not checked' preserved. |  |
| `studioAssetMergeArchivedCharacters` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetMergeArchivedCharacters` | vi | K | Matches English; not-checked distinction preserved; no plural needed in Vietnamese. |  |
| `studioAssetMergeArchivedChats` | ko | K | Matches English; keeps 'not checked'. |  |
| `studioAssetMergeArchivedChats` | ja | K | Matches English; 'not checked' preserved. |  |
| `studioAssetMergeArchivedChats` | cn | K | Matches English; not-checked distinction preserved. |  |
| `studioAssetMergeArchivedChats` | zh-Hant | K | Matches English; 對話 widely used in this locale. |  |
| `studioAssetMergeArchivedChats` | de | K | Plural branches correct, 'not checked' preserved. |  |
| `studioAssetMergeArchivedChats` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetMergeArchivedChats` | vi | K | Matches English; 'chưa được kiểm tra' keeps the unchecked state. |  |
| `studioAssetMergeAtLeast` | ko | K | Works when embedded as n in 채팅 N개 and 캐릭터 N개 ('최소 3개'). |  |
| `studioAssetMergeAtLeast` | ja | K | Reads correctly as the n argument of MergeChats and MergeCharacters ('N 以上'). |  |
| `studioAssetMergeAtLeast` | cn | K | Reads correctly inside MergeChats and MergeCharacters sentences in cn. |  |
| `studioAssetMergeAtLeast` | zh-Hant | K | Short fragment, composes correctly with MergeChats and MergeCharacters. |  |
| `studioAssetMergeAtLeast` | de | K | Matches English; used as a string argument in MergeChats/MergeCharacters. |  |
| `studioAssetMergeAtLeast` | es | K | "al menos ${n}" matches English; plural form follows since n is a string. |  |
| `studioAssetMergeAtLeast` | vi | K | Matches English 'at least n'; composes correctly into the following Vietnamese sentences. |  |
| `studioAssetMergeCharacters` | ko | K | Matches English; unchanged-text consequence kept. |  |
| `studioAssetMergeCharacters` | ja | K | Matches English; text-not-changed consequence kept. |  |
| `studioAssetMergeCharacters` | cn | K | Matches English; works with 'at least' string argument. |  |
| `studioAssetMergeCharacters` | zh-Hant | K | Matches English incl. text-unchanged statement. |  |
| `studioAssetMergeCharacters` | de | K | Plural branches correct; matches English. |  |
| `studioAssetMergeCharacters` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetMergeCharacters` | vi | K | Matches English; text-unchanged guarantee preserved; works with 'ít nhất N' argument. |  |
| `studioAssetMergeChats` | ko | K | Matches English; works with the 'at least' string argument. |  |
| `studioAssetMergeChats` | ja | K | Matches English closely enough; works with the 'N 以上' argument. |  |
| `studioAssetMergeChats` | cn | K | Matches English; works with 'at least' string argument; 聊天 consistent with cn. |  |
| `studioAssetMergeChats` | zh-Hant | K | Matches English; composes with 至少 ${n} fragment. |  |
| `studioAssetMergeChats` | de | K | Plural branches correct; matches English. |  |
| `studioAssetMergeChats` | es | K | Matches English with singular and plural forms. |  |
| `studioAssetMergeChats` | vi | K | Matches English; works with 'ít nhất N' argument; Vietnamese has no plural issue unlike English. |  |
| `studioAssetMergeFolder` | ko | K | Matches English; 폴더 consistent. |  |
| `studioAssetMergeFolder` | ja | A | Inconsistent term: every studioAsset folder string in ja uses フォルダー, and f can be フォルダーなし on the same line. | (f) => &#96;フォルダ: ${f}&#96; -> (f: string) => &#96;フォルダー: ${f}&#96; |
| `studioAssetMergeFolder` | cn | K | Matches English; 文件夹 consistent with neighbours. |  |
| `studioAssetMergeFolder` | zh-Hant | K | Matches English; short label with exact interpolation. |  |
| `studioAssetMergeFolder` | de | K | Matches English, label plus folder name. |  |
| `studioAssetMergeFolder` | es | K | Matches English; neighbours use Carpeta. |  |
| `studioAssetMergeFolder` | vi | K | Matches English; 'Thư mục' is the established term in the Studio asset strings. |  |
| `studioAssetMergeModuleExact` | ko | K | Faithful, hedged ('표시될 수 있어요'), register matches neighbouring Studio strings. |  |
| `studioAssetMergeModuleExact` | ja | K | Matches English, hedged 'may show' preserved, terms consistent. |  |
| `studioAssetMergeModuleExact` | cn | K | Matches English, hedged 'may show' preserved. |  |
| `studioAssetMergeModuleExact` | zh-Hant | K | Faithful to English, hedged 'may show' preserved, terms consistent. |  |
| `studioAssetMergeModuleExact` | de | K | Faithful to English, hedged 'möglicherweise' preserved, terms consistent. |  |
| `studioAssetMergeModuleExact` | es | K | Faithful to English, keeps hedge 'puede mostrar'. |  |
| `studioAssetMergeModuleExact` | vi | K | Faithful to English, keeps the hedge 'có thể'; interpolation intact, terms match neighbours. |  |
| `studioAssetMergePartialName` | ko | K | Matches English meaning and interpolations. |  |
| `studioAssetMergePartialName` | ja | K | Matches English meaning and interpolations. |  |
| `studioAssetMergePartialName` | cn | K | Matches English with all three interpolations. |  |
| `studioAssetMergePartialName` | zh-Hant | K | Matches English meaning and all three interpolations. |  |
| `studioAssetMergePartialName` | de | A | Plural form broken: n=1 renders '1 weitere Dateien'; call site has the count (MC-5631). | (old, n, kept) => &#96;${old} hat noch ${n... -> (old: string, n: number, kept: string) => n === 1 ? &#96;${old} hat noch 1 weitere Datei; der umgeschriebene Text zeigt ${kept}&#96; : &#96;${old} hat noch ${n... |
| `studioAssetMergePartialName` | es | A | Plural defect: n can be 1, giving '1 archivos más' (MC-5631, call site has the count). | (old, n, kept) => &#96;${old} aún tiene ${n} archivos más; el texto reescrito mues... -> (old: string, n: number, kept: string) => &#96;${old} aún tiene ${n === 1 ? "1 archivo más" : &#96;${n} archivos más&#96;}; el texto reescrito mues... |
| `studioAssetMergePartialName` | vi | K | Matches English meaning and interpolations; 'tệp khác' is clear and consistent. |  |
| `studioAssetMergeTitle` | ko | K | Natural question heading, interpolations intact. |  |
| `studioAssetMergeTitle` | ja | K | Matches English; 統合 consistent with Merge button label. |  |
| `studioAssetMergeTitle` | cn | K | Matches English question; 合并 consistent. |  |
| `studioAssetMergeTitle` | zh-Hant | K | Matches English question, interpolations intact. |  |
| `studioAssetMergeTitle` | de | K | Matches English; 'zusammenführen' used consistently in the merge flow. |  |
| `studioAssetMergeTitle` | es | K | Matches English and the Combinar terminology used across the merge keys. |  |
| `studioAssetMergeTitle` | vi | K | Natural question heading; 'Gộp' is consistent with the other merge strings. |  |
| `studioAssetModuleNowShows` | ko | K | Matches English, interpolations intact. |  |
| `studioAssetModuleNowShows` | ja | K | Matches English, no unguaranteed claim. |  |
| `studioAssetModuleNowShows` | cn | K | Matches English meaning and arguments. |  |
| `studioAssetModuleNowShows` | zh-Hant | K | Matches English; present-tense prediction preserved. |  |
| `studioAssetModuleNowShows` | de | K | Matches English, no unguaranteed claim. |  |
| `studioAssetModuleNowShows` | es | K | Matches English meaning and tense. |  |
| `studioAssetModuleNowShows` | vi | K | Matches English; no overclaim, mô-đun term consistent. |  |
| `studioAssetMovesSameName` | ko | K | Matches English and the count/name semantics. |  |
| `studioAssetMovesSameName` | ja | K | Matches English count and name. |  |
| `studioAssetMovesSameName` | cn | K | Matches English; 行 same term as sibling keys. |  |
| `studioAssetMovesSameName` | zh-Hant | K | Matches English; 列 for row consistent with RenameJoins, count and name intact. |  |
| `studioAssetMovesSameName` | de | K | Shown only when n>1, so plural is correct; matches English. |  |
| `studioAssetMovesSameName` | es | K | Only shown when n>1, so plural is correct; matches English. |  |
| `studioAssetMovesSameName` | vi | K | Matches English; 'hàng' used consistently for rows. |  |
| `studioAssetNotRestored` | ko | K | Korean needs no singular branch; meaning matches. |  |
| `studioAssetNotRestored` | ja | K | Matches English; Japanese needs no plural branch. |  |
| `studioAssetNotRestored` | cn | K | Chinese has no plural; 处 matches 'places'; partial-undo meaning preserved. |  |
| `studioAssetNotRestored` | zh-Hant | K | Chinese has no singular/plural split; text matches English for 1 and n. |  |
| `studioAssetNotRestored` | de | K | Singular and plural handled, matches English. |  |
| `studioAssetNotRestored` | es | K | Singular and plural handled; matches English. |  |
| `studioAssetNotRestored` | vi | K | Vietnamese has no plural; text covers 1 and many correctly and matches the partial-undo outcome. |  |
| `studioAssetPaste` | ko | K | Correct count handling; 에셋 consistent with locale. |  |
| `studioAssetPaste` | ja | K | Matches English, no plural needed in Japanese; アセット term consistent. |  |
| `studioAssetPaste` | cn | K | Clipboard family (Copied, CutDone, FinishOffer, FinishDone) uses 素材 throughout; a lone change splits one flow. Family-wide term change is t... |  |
| `studioAssetPaste` | zh-Hant | K | Matches English; clipboard family consistently uses 素材, so a lone 資源 change would split the flow. |  |
| `studioAssetPaste` | de | K | Singular/plural correct, 'Assets' consistent with locale. |  |
| `studioAssetPaste` | es | K | Singular/plural correct, 'recurso' matches the asset-list terminology. |  |
| `studioAssetPaste` | vi | K | Matches English button label; 'tài nguyên' agrees with the Studio asset strings; no plural needed. |  |
| `studioAssetPasted` | ko | K | Both branches match English; count semantics preserved. |  |
| `studioAssetPasted` | ja | K | Matches English both branches; 除外 fits left out. |  |
| `studioAssetPasted` | cn | K | Same clipboard family uses 素材; counts and skipped branch match the call site. Partial change would split the flow. |  |
| `studioAssetPasted` | zh-Hant | K | Both branches match English with correct counts; 素材 matches the clipboard siblings. |  |
| `studioAssetPasted` | de | K | All branches match English; counts preserved. |  |
| `studioAssetPasted` | es | A | Plural/agreement defect: skipped branch yields '1 pegados' and '1 omitidos' (MC-5631). | (n, skipped) => (skipped === 0 ? (n === 1 ? "1 recurso pegado" : &#96;${n} recursos pegados&#96;) : &#96;${n} pegados, ${skipped} omitidos&#96;) -> (n: number, skipped: number) => (skipped === 0 ? (n === 1 ? "1 recurso pegado" : &#96;${n} recursos pegados&#96;) : &#96;${n} ${n === 1 ? "pegado" : "pegados"}, ${skippe... |
| `studioAssetPasted` | vi | K | Both branches match English, including the skipped count; 'bỏ qua' is accurate. |  |
| `studioAssetPlaceAltFirstMessage` | ko | A | Inconsistent term: ko uses 추가 첫 메시지 (altGreet, studioGreetingsEmpty, RevertPairSkipped), not 대체. | (n) => &#96;대체 첫 메시지 ${n}&#96; -> (n: number) => &#96;추가 첫 메시지 ${n}&#96; |
| `studioAssetPlaceAltFirstMessage` | ja | K | Consistent with 代替の最初のメッセージ used in neighbouring history keys. |  |
| `studioAssetPlaceAltFirstMessage` | cn | A | Inconsistent term: 备用初始消息 versus 备选初始消息 in altGreet, studioGreetingsEmpty and studioRefusalPairSplit. | (n) => &#96;备用初始消息 ${n}&#96; -> (n: number) => &#96;备选初始消息 ${n}&#96; |
| `studioAssetPlaceAltFirstMessage` | zh-Hant | A | Inconsistent term: 備用 here, but 替代開局訊息 is used for alternative first message in altGreet and history keys. | (n) => &#96;備用開局訊息 ${n}&#96; -> (n: number) => &#96;替代開局訊息 ${n}&#96; |
| `studioAssetPlaceAltFirstMessage` | de | K | Label matches English and neighbour terms (alternative erste Nachricht). |  |
| `studioAssetPlaceAltFirstMessage` | es | K | Label only; uses 'primer mensaje', consistent with the revert notes. |  |
| `studioAssetPlaceAltFirstMessage` | vi | K | Matches English label and the sibling pair strings ('tin nhắn đầu tiên thay thế'). |  |
| `studioAssetPlaceNumbered` | ko | K | Label and number only, identical in all locales. |  |
| `studioAssetPlaceNumbered` | ja | K | Pure label template, identical in all locales. |  |
| `studioAssetPlaceNumbered` | cn | K | Locale-neutral label plus number, identical to English. |  |
| `studioAssetPlaceNumbered` | zh-Hant | K | Label and number only, identical to English. |  |
| `studioAssetPlaceNumbered` | de | K | Identical structure in all locales, label only. |  |
| `studioAssetPlaceNumbered` | es | K | Identical structural label in all locales. |  |
| `studioAssetPlaceNumbered` | vi | K | Language-neutral label and number; identical to English. |  |
| `studioAssetPlaceTriggerCondition` | ko | K | Plain label, terms match English. |  |
| `studioAssetPlaceTriggerCondition` | ja | K | Matches English label structure. |  |
| `studioAssetPlaceTriggerCondition` | cn | K | Matches English; 条件 and fullwidth commas fit. |  |
| `studioAssetPlaceTriggerCondition` | zh-Hant | K | Matches English structure; 條件 correct. |  |
| `studioAssetPlaceTriggerCondition` | de | K | Matches English; 'Bedingung' correct. |  |
| `studioAssetPlaceTriggerCondition` | es | K | Matches English; interpolations intact. |  |
| `studioAssetPlaceTriggerCondition` | vi | K | Matches English structure; 'điều kiện' is the correct term. |  |
| `studioAssetPlaceTriggerEffect` | ko | K | Plain label, terms match English. |  |
| `studioAssetPlaceTriggerEffect` | ja | K | Matches English label structure. |  |
| `studioAssetPlaceTriggerEffect` | cn | K | Matches English; 效果 and punctuation consistent with sibling. |  |
| `studioAssetPlaceTriggerEffect` | zh-Hant | K | Matches English structure; 效果 correct. |  |
| `studioAssetPlaceTriggerEffect` | de | K | Matches English; 'Effekt' correct. |  |
| `studioAssetPlaceTriggerEffect` | es | K | Matches English; interpolations intact. |  |
| `studioAssetPlaceTriggerEffect` | vi | K | Matches English structure; 'hiệu ứng' is the correct term. |  |
| `studioAssetRenameJoins` | ko | K | Matches English; rename already applied, wording states it. |  |
| `studioAssetRenameJoins` | ja | K | Matches English; フォルダー consistent. |  |
| `studioAssetRenameJoins` | cn | K | Matches English; state of applied rename stated correctly. |  |
| `studioAssetRenameJoins` | zh-Hant | K | Matches English; folder and name interpolations intact. |  |
| `studioAssetRenameJoins` | de | K | Matches English meaning; folder/row terms consistent. |  |
| `studioAssetRenameJoins` | es | K | Matches English meaning; 'filas' consistent with MovesSameName. |  |
| `studioAssetRenameJoins` | vi | K | Matches English; states the applied outcome without adding claims. |  |
| `studioAssetRowMenu` | ko | K | '더 보기' is the established ko term for more-actions (chatShellMoreActions). |  |
| `studioAssetRowMenu` | ja | K | Effective accessible name matching English. |  |
| `studioAssetRowMenu` | cn | K | Matches English accessible name. |  |
| `studioAssetRowMenu` | zh-Hant | K | Accessible name matches English; same as cn pattern. |  |
| `studioAssetRowMenu` | de | K | Accessible name matches English, concise. |  |
| `studioAssetRowMenu` | es | K | Accessible name matches English, concise. |  |
| `studioAssetRowMenu` | vi | K | Accurate, concise aria-label matching English. |  |
| `studioAssetSelectedCount` | ko | K | Matches English. |  |
| `studioAssetSelectedCount` | ja | K | Short status matching English. |  |
| `studioAssetSelectedCount` | cn | K | Matches English; short status text. |  |
| `studioAssetSelectedCount` | zh-Hant | K | Matches English; short status text. |  |
| `studioAssetSelectedCount` | de | K | Matches English; number-invariant form. |  |
| `studioAssetSelectedCount` | es | A | Plural defect: n=1 reads '1 seleccionados' (MC-5631, count is available). | (n) => &#96;${n} seleccionados&#96; -> (n: number) => n === 1 ? "1 seleccionado" : &#96;${n} seleccionados&#96; |
| `studioAssetSelectedCount` | vi | K | Matches English status text; 'Đã chọn n' reads naturally. |  |
| `studioAssetStillUsed` | ko | A | m counts names, not places; '곳' claims places the call site does not guarantee. | (m) => &#96;텍스트에서 ${m}곳이 아직 사용 중이에요&#96; -> (m: number) => &#96;${m}개가 텍스트에서 아직 사용 중이에요&#96; |
| `studioAssetStillUsed` | ja | K | Matches English; count of names vs 件 acceptable. |  |
| `studioAssetStillUsed` | cn | A | Wrong count unit: m counts names, but 处 means places or occurrences. Register revise adopted, since a bare 个 lacks a noun. | (m) => &#96;文本中仍有 ${m} 处在使用&#96; -> (m: number) => &#96;文本中仍有 ${m} 个名称在使用&#96; |
| `studioAssetStillUsed` | zh-Hant | A | Wrong count unit: m counts names (used.length), but 處 means places or occurrences. Same defect as cn. | (m) => &#96;文字中仍有 ${m} 處在使用&#96; -> (m: number) => &#96;文字中仍有 ${m} 個名稱在使用&#96; |
| `studioAssetStillUsed` | de | K | Mirrors English wording and count semantics. |  |
| `studioAssetStillUsed` | es | A | Plural defect: m=1 reads '1 aún se usan'; m counts names (MC-5631). | (m) => &#96;${m} aún se usan en el texto&#96; -> (m: number) => m === 1 ? "1 aún se usa en el texto" : &#96;${m} aún se usan en el texto&#96; |
| `studioAssetStillUsed` | vi | K | Matches English; count of names is not overclaimed beyond the English. |  |
| `studioAssetSurvivorFolder` | ko | K | Matches English; states outcome only. |  |
| `studioAssetSurvivorFolder` | ja | K | Matches English outcome. |  |
| `studioAssetSurvivorFolder` | cn | K | Matches English, reports a completed action. |  |
| `studioAssetSurvivorFolder` | zh-Hant | K | Matches English; states which copy stayed. |  |
| `studioAssetSurvivorFolder` | de | K | Matches English; reports what was kept. |  |
| `studioAssetSurvivorFolder` | es | A | 'copia de ${f}' reads as a copy of f; English means the copy located in folder f. Meaning accuracy. | (f) => &#96;Se conservó la copia de ${f}&#96; -> (f: string) => &#96;Se conservó la copia en ${f}&#96; |
| `studioAssetSurvivorFolder` | vi | K | Consistent with sibling SurvivorMostUsed/First ('Đã giữ bản ...'); matches English. |  |
| `studioAssetViewerPosition` | ko | K | Standard 'n / total' counter. |  |
| `studioAssetViewerPosition` | ja | K | Conventional counter, matches English. |  |
| `studioAssetViewerPosition` | cn | K | Natural counter in Chinese, interpolations intact. |  |
| `studioAssetViewerPosition` | zh-Hant | K | Matches English 'X of Y' with correct counter. |  |
| `studioAssetViewerPosition` | de | K | 'n von m' is the correct counter form. |  |
| `studioAssetViewerPosition` | es | K | 'X de Y' matches English counter. |  |
| `studioAssetViewerPosition` | vi | K | 'n / total' is a standard counter and equals the English meaning. |  |
| `studioBannerOtherTab` | ko | A | English changed: history-only scope ('New history stays in memory only'); current Korean says edits made here are kept in memory. | 다른 탭에서 이 캐릭터의 기록을 저장하고 있습니다. 여기서 한 변경은 메모리에만 유지됩니다. -> 다른 탭에서 이 캐릭터의 기록을 저장하고 있습니다. 새 기록은 메모리에만 유지됩니다. |
| `studioBannerOtherTab` | ja | A | English changed: history-only scope, 'New history stays in memory only.' Current ja still says changes made here are kept in memory. | 別のタブがこのキャラクターの履歴を保存しています。ここで行った変更はメモリ上にのみ保持されます。 -> 別のタブがこのキャラクターの履歴を保存しています。新しい履歴はメモリ上にのみ保持されます。 |
| `studioBannerOtherTab` | cn | A | English changed to 'New history stays in memory only'; cn must say history, not changes, is memory-only. | 另一个标签页正在保存此角色的历史记录。在此处所做的更改仅保存在内存中。 -> 另一个标签页正在保存此角色的历史记录。新的历史记录仅保留在内存中。 |
| `studioBannerOtherTab` | zh-Hant | A | English changed: history only is memory-only; locale must say new history stays in memory only. | 另一個分頁正在儲存此角色的歷程記錄。在此處所做的變更僅保留在記憶體中。 -> 另一個分頁正在儲存此角色的歷程記錄。新的歷程記錄僅保留在記憶體中。 |
| `studioBannerOtherTab` | de | A | English changed to 'New history stays in memory only.'; de rewritten to match, scoping memory-only to history. | ...rlauf dieses Charakters. Hier vorgenommene Änderungen werden nur im Arbeitsspeicher g... -> ...rlauf dieses Charakters. Neuer Verlauf wird nur im Arbeitsspeicher g... |
| `studioBannerOtherTab` | es | A | English changed: now says only new history stays in memory; es must match. | ...orial de este personaje. Los cambios hechos aquí solo se conservan en memoria. -> ...orial de este personaje. El historial nuevo solo se conserva en memoria. |
| `studioBannerOtherTab` | vi | A | English changed: now says new history stays in memory only; current vi still says 'changes made here'. | Một tab khác đang lưu lịch sử của nhân vật này. Các thay đổi thực hiện ở đây chỉ được giữ trong bộ nhớ. -> Một tab khác đang lưu lịch sử của nhân vật này. Lịch sử mới chỉ được giữ trong bộ nhớ. |
| `studioBannerPresetSession` | ko | K | Matches English. |  |
| `studioBannerPresetSession` | ja | K | Matches English; プリセット term consistent. |  |
| `studioBannerPresetSession` | cn | K | Matches English; history term consistent. |  |
| `studioBannerPresetSession` | zh-Hant | K | Matches English; states duration plainly. |  |
| `studioBannerPresetSession` | de | K | Matches English, neutral register. |  |
| `studioBannerPresetSession` | es | K | Matches English; accurate session-only statement. |  |
| `studioBannerPresetSession` | vi | K | Matches English; states the known by-design limit without extra claims. |  |
| `studioBannerUnwritable` | ko | K | Matches English, keeps retry and in-memory distinction. |  |
| `studioBannerUnwritable` | ja | K | Matches English, keeps memory and retry distinctions. |  |
| `studioBannerUnwritable` | cn | K | Matches English; kept-in-memory and retry consequences preserved. |  |
| `studioBannerUnwritable` | zh-Hant | K | Matches English incl. retry and in-memory distinction. |  |
| `studioBannerUnwritable` | de | K | Matches English, preserves memory-only and retry distinction. |  |
| `studioBannerUnwritable` | es | K | Matches English, keeps in-memory and retry distinction, states no unknown cause. |  |
| `studioBannerUnwritable` | vi | K | Keeps the memory-retained and retry distinctions; matches English. |  |
| `studioDeepItemMissing` | ko | K | Matches English; argument can be kind or owner name, which the English already blurs. |  |
| `studioDeepItemMissing` | ja | K | English unchanged; ja matches it and reads acceptably for a kind label or an owner name. Looseness is an English matter. |  |
| `studioDeepItemMissing` | cn | K | Matches English as it stands; ambiguity of argument reported. |  |
| `studioDeepItemMissing` | zh-Hant | K | Matches English; locale follows English as it stands. |  |
| `studioDeepItemMissing` | de | R | English argument is a kind label or, with no kind, an owner name; 'Opened ${kind}' fits both only loosely. English defect, locale mirrors i... |  |
| `studioDeepItemMissing` | es | K | Faithful to English; kind is a label or owner name, wording fits both loosely. |  |
| `studioDeepItemMissing` | vi | K | Matches English; 'Đã mở ${kind}' is faithful and acceptable for both kind and owner arguments. |  |
| `studioDeepKindFallback` | ko | K | Matches English; 최상위 conveys root. |  |
| `studioDeepKindFallback` | ja | K | Matches English; ルート acceptable. |  |
| `studioDeepKindFallback` | cn | K | Matches English; 类别 and 根目录 acceptable. |  |
| `studioDeepKindFallback` | zh-Hant | K | Matches English; root wording acceptable. |  |
| `studioDeepKindFallback` | de | K | Matches English; owner root rendered as 'oberste Ebene'. |  |
| `studioDeepKindFallback` | es | K | Matches English; 'raíz' consistent with its meaning. |  |
| `studioDeepKindFallback` | vi | K | Matches English; 'gốc' for root and the repeated owner are faithful. |  |
| `studioDisplaySegAssets` | ko | K | 에셋 matches locale term. |  |
| `studioDisplaySegAssets` | ja | K | Tab label with count, アセット consistent. |  |
| `studioDisplaySegAssets` | cn | K | Matches English; 资源 is the dominant Studio term. |  |
| `studioDisplaySegAssets` | zh-Hant | K | Short tab label matching English; 資源 matches studioAssetDeletedMany. |  |
| `studioDisplaySegAssets` | de | K | Tab label with count, 'Assets' consistent with locale. |  |
| `studioDisplaySegAssets` | es | K | 'Activos' matches the additionalAssets field label and 'Pantalla y activos' kind; asset list keys use 'recursos' (term split, flagged). |  |
| `studioDisplaySegAssets` | vi | K | 'Tài sản' matches the Display-form term (additionalAssets, studioKindDisplay) in vi. |  |
| `studioDisplaySegPhoto` | ko | K | ko uses 사진 for portrait throughout (studioPortrait*). |  |
| `studioDisplaySegPhoto` | ja | K | ポートレート matches studioPortraitMain and English Portrait. |  |
| `studioDisplaySegPhoto` | cn | K | Matches English 'Portrait'; 立绘 is the established term. |  |
| `studioDisplaySegPhoto` | zh-Hant | K | Tab label 立繪 matches English Portrait and cn counterpart. |  |
| `studioDisplaySegPhoto` | de | K | 'Porträt' matches English 'Portrait'. |  |
| `studioDisplaySegPhoto` | es | K | 'Retrato' matches English Portrait and the portrait section. |  |
| `studioDisplaySegPhoto` | vi | K | 'Chân dung' correctly renders Portrait; label plus count. |  |
| `studioEmotionFilterEmpty` | ko | K | Matches English; particle 와(과) handles any query. |  |
| `studioEmotionFilterEmpty` | ja | K | Matches English with query interpolation intact. |  |
| `studioEmotionFilterEmpty` | cn | K | Matches English; same quote style as studioAssetFilterEmpty. |  |
| `studioEmotionFilterEmpty` | zh-Hant | K | Matches English; zh-Hant corner quotes are local convention. |  |
| `studioEmotionFilterEmpty` | de | K | Matches English, query preserved. |  |
| `studioEmotionFilterEmpty` | es | K | Matches English, query interpolated unchanged. |  |
| `studioEmotionFilterEmpty` | vi | K | Matches English; query interpolation intact, 'cảm xúc' correct. |  |
| `studioGroupMembersMismatch` | ko | A | '순번 옵션' does not match the control label 순서대로 말하기 (orderByOrder); wrong term for UI object. | 이 그룹의 멤버 목록이 서로 일치하지 않아 여기서는 멤버를 편집할 수 없어요. 이름과 순번 옵션은 계속 바꿀 수 있어요. -> 이 그룹의 멤버 목록이 서로 일치하지 않아 여기서는 멤버를 편집할 수 없어요. 이름과 순서대로 말하기 옵션은 계속 바꿀 수 있어요. |
| `studioGroupMembersMismatch` | ja | K | Matches English, keeps what remains editable. |  |
| `studioGroupMembersMismatch` | cn | A | Broken punctuation: ASCII comma in a Chinese sentence. Control name aligned to the cn orderByOrder label 按顺序对话. | 此群组的成员列表彼此不一致,因此无法在此处编辑成员。名称和按顺序发言选项仍可更改。 -> 此群组的成员列表彼此不一致，因此无法在此处编辑成员。名称和按顺序对话选项仍可更改。 |
| `studioGroupMembersMismatch` | zh-Hant | A | Punctuation: ASCII comma between Chinese clauses; other zh-Hant strings use full-width comma. | 此群組的成員清單彼此不一致,因此無法在此編輯成員。名稱與依序發言選項仍可變更。 -> 此群組的成員清單彼此不一致，因此無法在此編輯成員。名稱與依序發言選項仍可變更。 |
| `studioGroupMembersMismatch` | de | K | Matches English, keeps what remains editable. |  |
| `studioGroupMembersMismatch` | es | K | Matches English, keeps what remains editable. |  |
| `studioGroupMembersMismatch` | vi | K | Matches English, keeps what remains editable; no added claims. |  |
| `studioHistoryDeviceNote` | ko | A | English changed: dropped 'in this browser'; Korean still says it is kept in this browser. | 기록은 이 기기의 이 브라우저에 보관됩니다. 동기화되거나 내보내지지 않습니다. -> 기록은 이 기기에 보관됩니다. 동기화되거나 내보내지지 않습니다. |
| `studioHistoryDeviceNote` | ja | A | English changed: 'in this browser' removed. ja must drop このブラウザ and say the history is kept on this device. | 履歴はこのデバイスのこのブラウザに保存されます。同期やエクスポートは行われません。 -> 履歴はこのデバイスに保存されます。同期やエクスポートは行われません。 |
| `studioHistoryDeviceNote` | cn | A | English changed to 'kept on this device'; drop the browser claim in cn. | 历史记录保存在此设备的此浏览器中，不会同步或导出。 -> 历史记录保存在此设备上，不会同步或导出。 |
| `studioHistoryDeviceNote` | zh-Hant | A | English changed: 'in this browser' removed; locale must say history is kept on this device. | 歷程記錄保存在此裝置的此瀏覽器中，不會同步或匯出。 -> 歷程記錄保存在此裝置上，不會同步或匯出。 |
| `studioHistoryDeviceNote` | de | A | English changed to 'kept on this device' (drops browser); de rewritten to match. | Der Verlauf wird in diesem Browser auf diesem Gerät gespeichert. Er wird nicht synchronisiert oder exportiert. -> Der Verlauf wird auf diesem Gerät gespeichert. Er wird nicht synchronisiert oder exportiert. |
| `studioHistoryDeviceNote` | es | A | English changed: 'in this browser' removed; es must match. | El historial se conserva en este navegador de este dispositivo. No se sincroniza ni se exporta. -> El historial se conserva en este dispositivo. No se sincroniza ni se exporta. |
| `studioHistoryDeviceNote` | vi | A | English changed: dropped 'in this browser'; vi must drop 'trong trình duyệt này'. | Lịch sử được lưu trong trình duyệt này trên thiết bị này. Lịch sử không được đồng bộ hoặc xuất. -> Lịch sử được lưu trên thiết bị này. Lịch sử không được đồng bộ hoặc xuất. |
| `studioHistoryListSaveUnfinished` | ko | K | Hedged correctly; 첫 메시지 preserved. |  |
| `studioHistoryListSaveUnfinished` | ja | K | Matches English hedge; 最初のメッセージ consistent. |  |
| `studioHistoryListSaveUnfinished` | cn | K | Matches English hedge; 初始消息 consistent. |  |
| `studioHistoryListSaveUnfinished` | zh-Hant | K | Matches English hedge 'may not have finished'; 開局訊息 consistent. |  |
| `studioHistoryListSaveUnfinished` | de | K | Matches English, hedged cause preserved. |  |
| `studioHistoryListSaveUnfinished` | es | K | Hedged, matches English; 'primeros mensajes' consistent. |  |
| `studioHistoryListSaveUnfinished` | vi | K | Preserves the hedged 'có thể chưa hoàn tất'; matches English. |  |
| `studioHistoryNone` | ko | K | Matches English; shared-key problem is in English. |  |
| `studioHistoryNone` | ja | R | Shared key: lore pane with no chat shows 'select one to see its history', which is wrong there. English needs a split; ja mirrors English. |  |
| `studioHistoryNone` | cn | R | cn mirrors English; shared key wrongly says 'select one' in lore pane when chat is null; English split needed. |  |
| `studioHistoryNone` | zh-Hant | R | Shared key: lore pane with no chat shows 'select one to see its history'; English needs a split, locale mirrors English. |  |
| `studioHistoryNone` | de | R | Shared key wrong in lore pane with no chat (English defect); 'Wähle' is du in a Studio block with no Sie neighbours, not converted. |  |
| `studioHistoryNone` | es | R | Shared key: in the lore pane (chat is null) 'Selecciona uno de ellos' is wrong; English needs a split. Es matches English. |  |
| `studioHistoryNone` | vi | R | Shared key: lore pane shows it for a chat owner with no chat, where 'select one to see its history' is wrong. Vi matches English. |  |
| `studioHistoryRestorePointNote` | ko | K | Matches English. |  |
| `studioHistoryRestorePointNote` | ja | K | Matches English meaning. |  |
| `studioHistoryRestorePointNote` | cn | K | Matches English meaning. |  |
| `studioHistoryRestorePointNote` | zh-Hant | K | Matches English; 您 not contradicted by a neighbouring flow. |  |
| `studioHistoryRestorePointNote` | de | R | 'deinem' is du, but neighbouring history strings are impersonal or du, no Sie neighbours; whole Studio block du, so no single-string regist... |  |
| `studioHistoryRestorePointNote` | es | K | Matches English; tú register consistent with neighbours. |  |
| `studioHistoryRestorePointNote` | vi | K | Matches English; second-person 'của bạn' fits surrounding vi UI text. |  |
| `studioHistoryRevertModeSkipped` | ko | K | Matches English, keeps the left-unchanged outcome. |  |
| `studioHistoryRevertModeSkipped` | ja | K | Matches English, keeps left-unchanged outcome and cause. |  |
| `studioHistoryRevertModeSkipped` | cn | K | Matches English; step left unchanged and cause preserved. |  |
| `studioHistoryRevertModeSkipped` | zh-Hant | K | Matches English; step left unchanged and cause preserved. |  |
| `studioHistoryRevertModeSkipped` | de | K | Matches English, partial-result distinction preserved. |  |
| `studioHistoryRevertModeSkipped` | es | K | Matches English, keeps the left-unchanged outcome and cause. |  |
| `studioHistoryRevertModeSkipped` | vi | K | Matches English and sibling notes; keeps the left-unchanged outcome and cause. |  |
| `studioHistoryRevertPairSkipped` | ko | K | Matches English; uses 추가 첫 메시지 and 첫 메시지 as required. |  |
| `studioHistoryRevertPairSkipped` | ja | K | Matches English; 最初のメッセージ terms consistent. |  |
| `studioHistoryRevertPairSkipped` | cn | K | Matches English; terms match studioRefusalPairSplit. |  |
| `studioHistoryRevertPairSkipped` | zh-Hant | K | Matches English; terms 預設/替代開局訊息 consistent with studioRefusalPairSplit. |  |
| `studioHistoryRevertPairSkipped` | de | K | Matches English and neighbour terms (erste Nachricht). |  |
| `studioHistoryRevertPairSkipped` | es | K | Matches English, keeps the left-unchanged outcome and cause. |  |
| `studioHistoryRevertPairSkipped` | vi | K | Matches English; terms for default and alternative first messages agree with neighbours. |  |
| `studioImportNotAdded` | ko | K | Matches English; no plural issue in Korean. |  |
| `studioImportNotAdded` | ja | K | Matches English; Japanese needs no plural branch. |  |
| `studioImportNotAdded` | cn | K | Matches English; Chinese needs no singular branch. |  |
| `studioImportNotAdded` | zh-Hant | K | Matches English; no plural distinction needed in Chinese, count and cause preserved. |  |
| `studioImportNotAdded` | de | K | Singular/plural correct, matches English. |  |
| `studioImportNotAdded` | es | K | Singular/plural correct, matches English. |  |
| `studioImportNotAdded` | vi | K | Matches English count and cause; Vietnamese needs no plural branch. |  |
| `studioLoreAlwaysActiveToggle` | ko | A | Accessible name should match the visible button label language.alwaysActive, which is '언제나 활성화' in ko. | (name) => &#96;항상 활성화: ${name}&#96; -> (name: string) => &#96;언제나 활성화: ${name}&#96; |
| `studioLoreAlwaysActiveToggle` | ja | K | 常時有効 matches the visible alwaysActive label. |  |
| `studioLoreAlwaysActiveToggle` | cn | K | Uses 始终激活, same as language.alwaysActive. |  |
| `studioLoreAlwaysActiveToggle` | zh-Hant | K | Accessible name matches English; 一律啟用 matches the visible label term. |  |
| `studioLoreAlwaysActiveToggle` | de | K | 'Immer aktiv' matches the alwaysActive label in de. |  |
| `studioLoreAlwaysActiveToggle` | es | K | Matches visible es label 'Siempre Activo' used elsewhere; accessible name agrees. |  |
| `studioLoreAlwaysActiveToggle` | vi | K | Matches English 'Always active: name'; vi uses 'Luôn hoạt động' for alwaysActive elsewhere, and the aria name is effective. |  |
| `studioLoreCopied` | ko | K | Matches English; 항목 consistent with studioLoreCopyNone. |  |
| `studioLoreCopied` | ja | K | Matches English; エントリ term consistent. |  |
| `studioLoreCopied` | cn | K | Matches English; no plural needed in Chinese. |  |
| `studioLoreCopied` | zh-Hant | K | Matches English; 條目 consistent with studioLoreCopyNone. |  |
| `studioLoreCopied` | de | K | Singular/plural correct, matches English. |  |
| `studioLoreCopied` | es | K | Singular and plural correct, matches English. |  |
| `studioLoreCopied` | vi | K | Matches English count toast; 'mục' for entry is consistent. |  |
| `studioLoreDecoAfterText` | ko | K | Matches English, keeps consequence. |  |
| `studioLoreDecoAfterText` | ja | K | Matches English; デコレータ consistent with sibling keys. |  |
| `studioLoreDecoAfterText` | cn | K | Matches English, including line sent as text. |  |
| `studioLoreDecoAfterText` | zh-Hant | K | Matches English; states consequence that line is sent as text. |  |
| `studioLoreDecoAfterText` | de | K | Matches English; 'Decorators' is the established technical term. |  |
| `studioLoreDecoAfterText` | es | K | Matches English; 'decoradores' consistent with sibling decorator keys. |  |
| `studioLoreDecoAfterText` | vi | K | Matches English; 'Decorator' stays consistent with sibling decorator strings. |  |
| `studioLoreDecoArgMissing` | ko | K | Matches English; overclaim originates in English. |  |
| `studioLoreDecoArgMissing` | ja | R | ja mirrors English; English overclaims that the lorebook can't be read, scope (entry vs whole lorebook) unknown. Settle English first. |  |
| `studioLoreDecoArgMissing` | cn | R | cn mirrors English, which overclaims that the whole lorebook can't be read; call site shows only that a missing arg throws. English decides. |  |
| `studioLoreDecoArgMissing` | zh-Hant | K | Matches English as it stands; interpolation intact. English overclaims whole-lorebook scope, flagged as enDefect. |  |
| `studioLoreDecoArgMissing` | de | R | English unchanged but overclaims scope (whole lorebook vs entry); German mirrors it faithfully, so the English decides. |  |
| `studioLoreDecoArgMissing` | es | K | Matches English as it stands, interpolation intact; English overclaims whole-lorebook scope, flagged for the English owner. |  |
| `studioLoreDecoArgMissing` | vi | R | vi mirrors English; English overclaims that the lorebook can't be read (whole lorebook vs this entry unknown). Suggest English: "...the ent... |  |
| `studioLoreDecoBadArg` | ko | K | Matches English. |  |
| `studioLoreDecoBadArg` | ja | K | Matches English, ignored outcome stated. |  |
| `studioLoreDecoBadArg` | cn | A | Ambiguous parse: '值应用无法读取' reads as 'value application'. Reorder so 应用 is clearly the app. | (name) => &#96;@@${name} 的值应用无法读取，将被忽略。&#96; -> (name: string) => &#96;@@${name} 的值无法被应用读取，将被忽略。&#96; |
| `studioLoreDecoBadArg` | zh-Hant | K | Matches English; ignored consequence preserved. |  |
| `studioLoreDecoBadArg` | de | K | Matches English; ignored outcome preserved. |  |
| `studioLoreDecoBadArg` | es | K | Matches English; ignored outcome kept. |  |
| `studioLoreDecoBadArg` | vi | K | Matches English and the sibling decorator-ignored wording. |  |
| `studioLoreDecoHelp.activate_only_after` | ko | K | Matches English and the scan rule; no unguaranteed claim. |  |
| `studioLoreDecoHelp.activate_only_after` | ja | K | Matches English and scan rule; no unguaranteed claim. |  |
| `studioLoreDecoHelp.activate_only_after` | cn | K | Matches English and the scan rule; terms consistent with 激活. |  |
| `studioLoreDecoHelp.activate_only_after` | zh-Hant | K | Matches English; terms 聊天/訊息/啟用 consistent with neighbours. |  |
| `studioLoreDecoHelp.activate_only_after` | de | K | Matches English and scan rule; no unguaranteed claim. |  |
| `studioLoreDecoHelp.activate_only_after` | es | K | Matches English and the scan rule; no unguaranteed claim. |  |
| `studioLoreDecoHelp.activate_only_after` | vi | K | Matches English and scan rule; no unguaranteed claim. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | ko | K | Faithful to English; ambiguity is in the English source, not the Korean. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | ja | K | Faithful to English; ambiguity is in the English source, reported in enDefect. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | cn | K | Faithful to English; ambiguity of 'it' is an English issue, translation preserves it. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | zh-Hant | K | Faithful to English; ambiguity is in the English source, not the locale. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | de | R | English is ambiguous (which prompt part, what 'it' is); German 'er' wrongly binds to System-Prompt. Depends on English fix. |  |
| `studioLoreDecoHelp.disable_ui_prompt` | es | K | Faithful to English; 'it' ambiguity is an English defect (suggest 'while this entry is active'). Feminine 'activa' fits sibling es help str... |  |
| `studioLoreDecoHelp.disable_ui_prompt` | vi | K | Faithful to English; ambiguity is in the source, not the vi text. |  |
| `studioLoreDecoHelp.is_greeting` | ko | K | Matches English; uses maintainer term 첫 메시지; 0/1+ rule preserved. |  |
| `studioLoreDecoHelp.is_greeting` | ja | K | Matches English and 0 = main, 1+ = alternatives rule. |  |
| `studioLoreDecoHelp.is_greeting` | cn | K | Matches English and code rule (0 main, 1+ alternatives); 初始消息 matches cn first-message term. |  |
| `studioLoreDecoHelp.is_greeting` | zh-Hant | K | Matches English and the 開局訊息 term used elsewhere in zh-Hant; 0/1+ rule preserved. |  |
| `studioLoreDecoHelp.is_greeting` | de | K | Matches English and code rule; 'erste Nachricht' consistent term. |  |
| `studioLoreDecoHelp.is_greeting` | es | K | Matches English and the code rule (0 main, 1+ alternatives). |  |
| `studioLoreDecoHelp.is_greeting` | vi | K | Matches English and the 0/1+ rule; uses 'tin nhắn đầu tiên' for first message. |  |
| `studioLoreDecoHelp.position` | ko | K | Matches English, values listed exactly. |  |
| `studioLoreDecoHelp.position` | ja | K | Matches English; accepted values preserved verbatim. |  |
| `studioLoreDecoHelp.position` | cn | K | Matches English; identifiers preserved. |  |
| `studioLoreDecoHelp.position` | zh-Hant | K | Matches English; identifiers kept verbatim, 提示詞 consistent. |  |
| `studioLoreDecoHelp.position` | de | K | Matches English; identifiers preserved. |  |
| `studioLoreDecoHelp.position` | es | K | Matches English; decorator names kept verbatim. |  |
| `studioLoreDecoHelp.position` | vi | K | Matches English; code tokens preserved. |  |
| `studioLoreDecoHelp.recursive` | ko | K | Matches English meaning. |  |
| `studioLoreDecoHelp.recursive` | ja | K | Matches English and scan behavior; pairs consistently with unrecursive. |  |
| `studioLoreDecoHelp.recursive` | cn | K | Matches English meaning and cn 关键词 usage. |  |
| `studioLoreDecoHelp.recursive` | zh-Hant | K | Matches English meaning; 關鍵字 consistent. |  |
| `studioLoreDecoHelp.recursive` | de | K | Matches English meaning; term Schlüsselwörter consistent. |  |
| `studioLoreDecoHelp.recursive` | es | A | Meaning rule: 'se busca para las claves' is ungrammatical; the text is scanned for keys. | Su texto se busca para las claves de otras entradas. -> Su texto se examina en busca de las claves de otras entradas. |
| `studioLoreDecoHelp.recursive` | vi | K | Matches English meaning; correct for an activated entry. |  |
| `studioLoreDecoHelp.role` | ko | K | Matches English; roles listed. |  |
| `studioLoreDecoHelp.role` | ja | K | Matches English; ロール/ユーザー/アシスタント/システム are the file's terms. |  |
| `studioLoreDecoHelp.role` | cn | K | Matches English; role names accurate. |  |
| `studioLoreDecoHelp.role` | zh-Hant | K | Matches English; 使用者/助理/系統 standard terms. |  |
| `studioLoreDecoHelp.role` | de | K | Matches English and accepted roles. |  |
| `studioLoreDecoHelp.role` | es | K | Matches English; roles named correctly. |  |
| `studioLoreDecoHelp.role` | vi | K | Matches English; role terms are standard. |  |
| `studioLoreDecoHelp.scan_depth` | ko | K | Matches English and scan rule. |  |
| `studioLoreDecoHelp.scan_depth` | ja | K | Matches English and scan rule. |  |
| `studioLoreDecoHelp.scan_depth` | cn | K | Matches English and scan behavior. |  |
| `studioLoreDecoHelp.scan_depth` | zh-Hant | K | Matches English, no unguaranteed claim. |  |
| `studioLoreDecoHelp.scan_depth` | de | K | Matches English and scan rule. |  |
| `studioLoreDecoHelp.scan_depth` | es | K | Matches English and scan rule. |  |
| `studioLoreDecoHelp.scan_depth` | vi | K | Matches English and scan behavior. |  |
| `studioLoreDecoHelp.unrecursive` | ko | K | Matches English; consistent with recursive. |  |
| `studioLoreDecoHelp.unrecursive` | ja | K | Matches English; consistent with recursive. |  |
| `studioLoreDecoHelp.unrecursive` | cn | K | Matches English; pairs correctly with recursive. |  |
| `studioLoreDecoHelp.unrecursive` | zh-Hant | K | Matches English and mirrors the recursive entry. |  |
| `studioLoreDecoHelp.unrecursive` | de | K | Matches English; pairs correctly with recursive. |  |
| `studioLoreDecoHelp.unrecursive` | es | A | Pairs with recursive: 'no se busca para' is ungrammatical; keep the two consistent. | Su texto no se busca para las claves de otras entradas. -> Su texto no se examina en busca de las claves de otras entradas. |
| `studioLoreDecoHelp.unrecursive` | vi | K | Matches English; consistent with the recursive sibling. |  |
| `studioLoreDecoIgnored` | ko | K | Matches English; interpolation intact. |  |
| `studioLoreDecoIgnored` | ja | K | Matches English, interpolation intact, consistent with neighbouring deco warnings. |  |
| `studioLoreDecoIgnored` | cn | K | Matches English, interpolation intact, 此应用 consistent with neighbours. |  |
| `studioLoreDecoIgnored` | zh-Hant | K | Matches English; interpolation intact, 應用程式 consistent. |  |
| `studioLoreDecoIgnored` | de | K | Matches English; interpolation intact. |  |
| `studioLoreDecoIgnored` | es | K | Matches English, interpolation intact. |  |
| `studioLoreDecoIgnored` | vi | K | Matches English; interpolation intact. |  |
| `studioLoreDecoMatches` | ko | K | Korean has no plural; count form correct for 0, 1, many. |  |
| `studioLoreDecoMatches` | ja | K | Counter-suffix form is correct for all n in Japanese; matches English. |  |
| `studioLoreDecoMatches` | cn | K | Chinese has no plural; count form correct. |  |
| `studioLoreDecoMatches` | zh-Hant | K | Chinese has no plural; count form correct for 0, 1, many. |  |
| `studioLoreDecoMatches` | de | K | Plural correct for 0, 1, 2, 12345; term Decorator consistent. |  |
| `studioLoreDecoMatches` | es | K | Singular and plural handled correctly. |  |
| `studioLoreDecoMatches` | vi | K | Vietnamese has no plural; single form is correct for 0, 1, 2 and many. |  |
| `studioLoreDecoPriorityNaN` | ko | K | Matches English; states unreadable value and undefined order. |  |
| `studioLoreDecoPriorityNaN` | ja | K | Matches English; consequence (unpredictable order) kept. |  |
| `studioLoreDecoPriorityNaN` | cn | K | Matches English; no added claim. |  |
| `studioLoreDecoPriorityNaN` | zh-Hant | K | Matches English consequence (order unpredictable); no added claim. |  |
| `studioLoreDecoPriorityNaN` | de | K | Matches English; no added claim. |  |
| `studioLoreDecoPriorityNaN` | es | K | Matches English; no added claim. |  |
| `studioLoreDecoPriorityNaN` | vi | K | Matches English; states unpredictable order, which the scan guarantees. |  |
| `studioLoreDecoUnknown` | ko | K | Matches English; ignored outcome preserved. |  |
| `studioLoreDecoUnknown` | ja | K | Matches English; ignored outcome kept. |  |
| `studioLoreDecoUnknown` | cn | K | Matches English; consistent with studioLoreDecoIgnored wording. |  |
| `studioLoreDecoUnknown` | zh-Hant | K | Matches English, keeps ignored outcome. |  |
| `studioLoreDecoUnknown` | de | K | Matches English; 'Er' correctly refers to Decorator. |  |
| `studioLoreDecoUnknown` | es | K | Matches English; interpolation intact. |  |
| `studioLoreDecoUnknown` | vi | K | Matches English; consistent with studioLoreDecoBadArg wording. |  |
| `studioLoreDuplicateId` | ko | K | Matches English including recall skip and link caveat. |  |
| `studioLoreDuplicateId` | ja | K | Matches English; recall skip and link consequence preserved. |  |
| `studioLoreDuplicateId` | cn | K | Keeps recall-skip and chat-link consequences from English. |  |
| `studioLoreDuplicateId` | zh-Hant | K | Matches English incl. recall skip and chat-link consequence. |  |
| `studioLoreDuplicateId` | de | K | Matches English; consequence (recall skip, chat links) preserved. |  |
| `studioLoreDuplicateId` | es | K | Matches English and the real recall-skip behavior. |  |
| `studioLoreDuplicateId` | vi | K | Matches English including recall skip and link caveat. |  |
| `studioLoreFolderAlwaysActive` | ko | K | Matches English; direct children only is preserved. |  |
| `studioLoreFolderAlwaysActive` | ja | K | Conveys direct-children-only scope as English does. |  |
| `studioLoreFolderAlwaysActive` | cn | K | Matches English; reads as help under the switch. |  |
| `studioLoreFolderAlwaysActive` | zh-Hant | K | Matches English; direct-children scope preserved. |  |
| `studioLoreFolderAlwaysActive` | de | K | Matches English; sits under the Always active switch. |  |
| `studioLoreFolderAlwaysActive` | es | K | Matches English meaning. |  |
| `studioLoreFolderAlwaysActive` | vi | K | Matches English; direct children only. |  |
| `studioLoreFolderCount` | ko | K | Count form correct for all n. |  |
| `studioLoreFolderCount` | ja | K | Counter form correct for all n. |  |
| `studioLoreFolderCount` | cn | K | Count form correct for Chinese. |  |
| `studioLoreFolderCount` | zh-Hant | K | Correct count form for all n. |  |
| `studioLoreFolderCount` | de | K | Correct plural and term. |  |
| `studioLoreFolderCount` | es | K | Correct singular and plural. |  |
| `studioLoreFolderCount` | vi | K | No plural in vi; 'mục' is the entry term used across the screen. |  |
| `studioLoreGlobalValues` | ko | K | Matches English; interpolations intact. Checkbox label says 글로벌 설정, English says app settings; minor. |  |
| `studioLoreGlobalValues` | ja | K | Matches English; interpolations intact. |  |
| `studioLoreGlobalValues` | cn | K | Matches English; 最大 Token 数 consistent with settingsShellAdvLbToken. |  |
| `studioLoreGlobalValues` | zh-Hant | K | Matches English; interpolations intact; Token term consistent with neighbours. |  |
| `studioLoreGlobalValues` | de | K | Matches English; both interpolations kept. |  |
| `studioLoreGlobalValues` | es | K | Matches English, both interpolations present. |  |
| `studioLoreGlobalValues` | vi | K | Matches English; interpolations intact; 'token' consistent. |  |
| `studioLoreImportFromCount` | ko | K | Uses maintainer term 임포트; n===0 branch intact. |  |
| `studioLoreImportFromCount` | ja | K | Matches English and ja インポート term. |  |
| `studioLoreImportFromCount` | cn | K | Button label with count; 导入 consistent, full-width parens match locale. |  |
| `studioLoreImportFromCount` | zh-Hant | K | Matches English; 匯入 consistent, fullwidth parens match the zh-Hant local style. |  |
| `studioLoreImportFromCount` | de | K | Matches English; button label with count. |  |
| `studioLoreImportFromCount` | es | K | Matches English; zero branch kept. |  |
| `studioLoreImportFromCount` | vi | K | Button label 'Nhập' matches vi import button term at the import entries. |  |
| `studioLoreImportFromPicked` | ko | K | Matches English; picked/total correct. |  |
| `studioLoreImportFromPicked` | ja | K | Matches English; natural Japanese order. |  |
| `studioLoreImportFromPicked` | cn | K | Matches English count semantics. |  |
| `studioLoreImportFromPicked` | zh-Hant | K | Matches English; interpolations preserved. |  |
| `studioLoreImportFromPicked` | de | K | Matches English. |  |
| `studioLoreImportFromPicked` | es | K | Matches English; 'seleccionadas' agrees with entradas. |  |
| `studioLoreImportFromPicked` | vi | K | Matches English; interpolations intact. |  |
| `studioLoreImportRenamed` | ko | A | English changed: imported items got new IDs because theirs were in use. Current Korean says 'changed' without saying what. | (ids, folders) => &#96;이 로어북에 이미 있어 변경됨: ${[ids > 0 ? &#96;항목 ID... -> (ids: number, folders: number) => &#96;가져온 항목에 새 ID가 지정됨(기존 ID가 이미 사용 중): ${[ids > 0 ? &#96;항목 ID... |
| `studioLoreImportRenamed` | ja | A | English changed: text must say imported items got new IDs because theirs were in use. Interpolations and signature kept. | (ids, folders) => &#96;このロアブックに既にあったため、変更しました：${[ids > 0 ? &#96;エント... -> (ids: number, folders: number) => &#96;インポートした項目は、IDが既に使われていたため新しいIDになりました：${[ids > 0 ? &#96;エント... |
| `studioLoreImportRenamed` | cn | A | English changed: imported items got new IDs because theirs were in use; old cn text did not say what changed. | (ids, folders) => &#96;此世界书中已存在，因此已更改：${[ids > 0 ? &#96;${ids}... -> (ids: number, folders: number) => &#96;导入的项目因原有 ID 已被占用而获得了新 ID：${[ids > 0 ? &#96;${ids}... |
| `studioLoreImportRenamed` | zh-Hant | A | English changed: locale must say imported items got new IDs because theirs were in use; old text said only 'changed'. | (ids, folders) => &#96;此 Lorebook 中已存在，因此已變更：${[ids > 0 ? &#96;${ids}... -> (ids: number, folders: number) => &#96;匯入的項目因原 ID 已被使用而取得新 ID：${[ids > 0 ? &#96;${ids}... |
| `studioLoreImportRenamed` | de | A | English changed: imported items got new IDs because theirs were in use; current text only says 'changed'. Sie register not needed. | (ids, folders) => &#96;Bereits in diesem Lore-Buch vorhanden, daher geändert: ${[ids > 0 ? (ids === 1... -> (ids: number, folders: number) => &#96;Importierte Elemente haben neue IDs erhalten, weil ihre bereits verwendet wurden: ${[ids > 0 ? (ids === 1... |
| `studioLoreImportRenamed` | es | A | English changed: text must say imported items got new IDs because theirs were in use. | (ids, folders) => &#96;Ya estaba en este libro de lore, por lo que se cambió: ${[ids > 0 ? (ids === 1... -> (ids: number, folders: number) => &#96;Los elementos importados recibieron nuevos ID porque los suyos ya estaban en uso: ${[ids > 0 ? (ids === 1... |
| `studioLoreImportRenamed` | vi | A | English changed: imported items got new IDs because theirs were already in use; current vi says only 'changed'. | (ids, folders) => &#96;Đã có trong Lorebook này nên đã được thay đổi: ${[ids > 0 ? &#96;${ids... -> (ids: number, folders: number) => &#96;Các mục đã nhập được cấp ID mới vì ID gốc đã được dùng: ${[ids > 0 ? &#96;${ids... |
| `studioLoreImportSkipped` | ko | A | Gate 2 follow-up of the maintainer-approved English: New English 'added' replaces 'imported' since the key also follows paste. | (n) => &#96;로어북 항목이 아닌 ${n}개 항목을 건너뜀.&#96; -> (n: number) => &#96;로어북 항목으로 추가할 수 없는 ${n}개 항목을 건너뜀.&#96; |
| `studioLoreImportSkipped` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows a paste; 'インポート' is wrong there. | (n) => &#96;ロアブックのエントリではない項目を${n}件スキップしました。&#96; -> (n: number) => &#96;ロアブックのエントリとして追加できなかった項目を${n}件スキップしました。&#96; |
| `studioLoreImportSkipped` | cn | A | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows paste, not only import. | (n) => &#96;已跳过 ${n} 个不是世界书条目的项目。&#96; -> (n: number) => &#96;已跳过 ${n} 个无法添加为世界书条目的项目。&#96; |
| `studioLoreImportSkipped` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the key also follows a paste; 匯入 is wrong there. | (n) => &#96;已略過 ${n} 個不是 Lorebook 條目的項目。&#96; -> (n: number) => &#96;已略過 ${n} 個無法新增為 Lorebook 條目的項目。&#96; |
| `studioLoreImportSkipped` | de | A | Gate 2 follow-up of the maintainer-approved English: New English says 'added' (shared by import and paste); 'importiert' wrong for paste. S... | (n) => n === 1 ? "1 Element übersprungen, das kein Lore-Buch-Eintrag ist." : &#96;${n} Elemente übersprungen, die keine Lore-Buch-Einträge sind.&#96; -> (n: number) => n === 1 ? "1 Element übersprungen, das nicht als Lore-Buch-Eintrag hinzugefügt werden konnte." : &#96;${n} Elemente übersprungen, die nicht als Lore-Buch-... |
| `studioLoreImportSkipped` | es | A | Gate 2 follow-up of the maintainer-approved English: New English says 'added', since the sub-line also follows a paste; 'importar' is wrong... | (n) => n === 1 ? "Se omitió 1 elemento que no es una entrada de libro de lore." : &#96;Se omitieron ${n} elementos que no son entradas de libro de lor... -> (n: number) => n === 1 ? "Se omitió 1 elemento que no se pudo añadir como entrada de libro de lore." : &#96;Se omitieron ${n} elementos que no se pudieron añadir como en...... |
| `studioLoreImportSkipped` | vi | A | Gate 2 follow-up of the maintainer-approved English: New English 'added' covers import and paste toasts; 'nhập' means import. Use 'thêm'; s... | (n) => &#96;Đã bỏ qua ${n} mục không phải là mục Lorebook.&#96; -> (n: number) => &#96;Đã bỏ qua ${n} mục không thể thêm thành mục Lorebook.&#96; |
| `studioLoreImported` | ko | K | Matches English; 가져옴 matches the neighbouring Step string. |  |
| `studioLoreImported` | ja | K | Matches English; counter form correct. |  |
| `studioLoreImported` | cn | K | Matches English; past-tense toast. |  |
| `studioLoreImported` | zh-Hant | K | Matches English; 匯入 consistent with import labels. |  |
| `studioLoreImported` | de | K | Correct plural and term. |  |
| `studioLoreImported` | es | K | Correct singular and plural, matches English. |  |
| `studioLoreImported` | vi | K | Matches English; 'Đã nhập' consistent with import term. |  |
| `studioLoreLegacyDiffers` | ko | K | Matches English; interpolation intact. |  |
| `studioLoreLegacyDiffers` | ja | K | Matches English; エンジン agrees with studioLoreLegacyProbability in ja. |  |
| `studioLoreLegacyDiffers` | cn | K | Matches English; 引擎 mirrors English 'engine'. |  |
| `studioLoreLegacyDiffers` | zh-Hant | K | Matches English; 引擎 matches the sibling studioLoreLegacyProbability note. |  |
| `studioLoreLegacyDiffers` | de | K | Matches English; 'Engine' matches de neighbour studioLoreLegacyProbability. |  |
| `studioLoreLegacyDiffers` | es | K | Matches English; the 'engine' term is an English-side inconsistency. |  |
| `studioLoreLegacyDiffers` | vi | K | Matches English; 'Công cụ' is consistent with neighbour studioLoreLegacyProbability 'Công cụ Lorebook'. Interpolation intact. |  |
| `studioLoreLinked` | ko | K | Matches English; quotes and interpolation intact. |  |
| `studioLoreLinked` | ja | K | Matches English; name interpolation intact. |  |
| `studioLoreLinked` | cn | K | Matches English; 关联/世界书 consistent with studioLoreLinkedMissing. |  |
| `studioLoreLinked` | zh-Hant | K | Matches English; 「」 quotes and 連結 consistent with studioLoreStepLink area. |  |
| `studioLoreLinked` | de | K | Matches English; quotes and name interpolation kept. |  |
| `studioLoreLinked` | es | K | Matches English; term 'libro de lore' consistent. |  |
| `studioLoreLinked` | vi | K | Matches English; straight quotes and interpolation intact. |  |
| `studioLoreMoreOptions` | ko | K | Matches English; both branches intact. |  |
| `studioLoreMoreOptions` | ja | K | Matches English; n===0 branch preserved. |  |
| `studioLoreMoreOptions` | cn | K | Matches English count branch. |  |
| `studioLoreMoreOptions` | zh-Hant | K | Matches English, count form correct for 0 and n. |  |
| `studioLoreMoreOptions` | de | K | Matches English; both branches correct. |  |
| `studioLoreMoreOptions` | es | A | Plural form: n=1 renders '1 establecidas'; add a singular branch. | ...=== 0 ? "Más opciones" : &#96;Más opciones (${n} e... -> ...=== 0 ? "Más opciones" : n === 1 ? "Más opciones (1 establecida)" : &#96;Más opciones (${n} e... |
| `studioLoreMoreOptions` | vi | K | Matches English; count branch intact. |  |
| `studioLoreNonEntryRow` | ko | K | Matches English; kept-unchanged outcome preserved. |  |
| `studioLoreNonEntryRow` | ja | K | Matches English; kept-unchanged outcome preserved. |  |
| `studioLoreNonEntryRow` | cn | K | Matches English; keeps 'left as is' consequence. |  |
| `studioLoreNonEntryRow` | zh-Hant | K | Matches English incl. kept-as-is outcome. |  |
| `studioLoreNonEntryRow` | de | K | Matches English; unchanged-storage statement preserved. |  |
| `studioLoreNonEntryRow` | es | K | Matches English meaning. |  |
| `studioLoreNonEntryRow` | vi | K | Matches English; states data kept unchanged. |  |
| `studioLoreOptionUnused` | ko | A | Term inconsistent with the switch label language.alwaysActive ('언제나 활성화') shown directly above in the form; match the label. | 항상 활성화가 켜져 있으면 사용되지 않습니다. -> 언제나 활성화가 켜져 있으면 사용되지 않습니다. |
| `studioLoreOptionUnused` | ja | K | Matches English and uses 常時有効 like studioLoreKeysUnused; vagueness is English. |  |
| `studioLoreOptionUnused` | cn | K | Matches English and sibling studioLoreKeysUnused; 始终激活 matches label. |  |
| `studioLoreOptionUnused` | zh-Hant | K | Matches English; 一律啟用 matches the alwaysActive label in zh-Hant. |  |
| `studioLoreOptionUnused` | de | K | Matches English; English 'This' vagueness is only flagged. |  |
| `studioLoreOptionUnused` | es | K | Matches English and es label 'Siempre Activo'; English 'This' is vague. |  |
| `studioLoreOptionUnused` | vi | A | Note follows regex and case switches (StudioLoreForm.svelte:417), so plural options; switch label language.alwaysActive is 'Luôn luôn hoạt ... | Mục này không được dùng khi Luôn hoạt động đang bật. -> Các tùy chọn này không được dùng khi Luôn luôn hoạt động đang bật. |
| `studioLorePaste` | ko | K | Matches English; n===0 branch intact. |  |
| `studioLorePaste` | ja | K | Matches English; button label consistent with インポート (n). |  |
| `studioLorePaste` | cn | K | Button label with count; 粘贴 standard. |  |
| `studioLorePaste` | zh-Hant | K | Matches English; 貼上 standard. |  |
| `studioLorePaste` | de | K | Matches English; button label with count. |  |
| `studioLorePaste` | es | K | Short button label, correct. |  |
| `studioLorePaste` | vi | K | Button label 'Dán' matches English with count. |  |
| `studioLorePasted` | ko | K | Matches English including 'at the end'. |  |
| `studioLorePasted` | ja | K | Matches English; counter form correct. |  |
| `studioLorePasted` | cn | K | Matches English including 'at the end'. |  |
| `studioLorePasted` | zh-Hant | K | Matches English incl. at the end. |  |
| `studioLorePasted` | de | K | Matches English; plural correct. |  |
| `studioLorePasted` | es | K | Correct singular and plural. |  |
| `studioLorePasted` | vi | K | Matches English; no plural needed. |  |
| `studioLoreProbabilityKept` | ko | K | Faithful to English and accurate about what clearing does. |  |
| `studioLoreProbabilityKept` | ja | K | Faithful to English incl. both reasons; wording is the English forecast. |  |
| `studioLoreProbabilityKept` | cn | K | Faithful to English, keeps both conditions; English tense is the issue. |  |
| `studioLoreProbabilityKept` | zh-Hant | K | Faithful to English; forecast-vs-result wording is an English issue. |  |
| `studioLoreProbabilityKept` | de | K | Matches English forecast meaning; tokens preserved. |  |
| `studioLoreProbabilityKept` | es | K | Faithful to English; forecast-vs-result wording is an English issue. |  |
| `studioLoreProbabilityKept` | vi | K | Matches English; 'Khi xóa' reads as a forecast, no unguaranteed claim, decorator kept as technical term. |  |
| `studioLoreRepairPending` | ko | K | Matches English; remedy preserved. |  |
| `studioLoreRepairPending` | ja | K | Matches English; remedy preserved. |  |
| `studioLoreRepairPending` | cn | K | Matches English; keeps remedy ordering. |  |
| `studioLoreRepairPending` | zh-Hant | K | Matches English; 請 before imperative is standard register. |  |
| `studioLoreRepairPending` | de | R | English stands and de matches it. Imperative 'Beantworte' is du, but the Studio block (de.ts 3019, 3020) is du throughout; whole-block regi... |  |
| `studioLoreRepairPending` | es | K | Matches English; tú register consistent with es neighbours. |  |
| `studioLoreRepairPending` | vi | K | Matches English; 'mô-đun' is the vi module term. |  |
| `studioLoreReplaceInvalid` | ko | K | Matches English; message interpolation intact. |  |
| `studioLoreReplaceInvalid` | ja | K | Matches English; punctuation variance is taste only. |  |
| `studioLoreReplaceInvalid` | cn | K | Matches English; engine message appended unchanged. |  |
| `studioLoreReplaceInvalid` | zh-Hant | K | Matches English; message interpolation intact. |  |
| `studioLoreReplaceInvalid` | de | K | Matches English; message interpolation kept. |  |
| `studioLoreReplaceInvalid` | es | K | Matches English; message interpolation intact. |  |
| `studioLoreReplaceInvalid` | vi | K | Matches English; message interpolation intact. |  |
| `studioLoreReplaceScopeSelected` | ko | K | Matches English and count. |  |
| `studioLoreReplaceScopeSelected` | ja | K | Matches English; consistent with studioLoreReplaceScopeAll. |  |
| `studioLoreReplaceScopeSelected` | cn | K | Matches English; parens style consistent. |  |
| `studioLoreReplaceScopeSelected` | zh-Hant | K | Matches English and neighbouring 所有條目 scope label. |  |
| `studioLoreReplaceScopeSelected` | de | K | Matches English. |  |
| `studioLoreReplaceScopeSelected` | es | K | Matches English. |  |
| `studioLoreReplaceScopeSelected` | vi | K | Matches English. |  |
| `studioLoreReplaceShown` | ko | K | Matches English; shown/total correct. |  |
| `studioLoreReplaceShown` | ja | K | Matches English; counts intact. |  |
| `studioLoreReplaceShown` | cn | K | Matches English; both counts preserved. |  |
| `studioLoreReplaceShown` | zh-Hant | K | Matches English; interpolations preserved. |  |
| `studioLoreReplaceShown` | de | K | Matches English; both counts kept. |  |
| `studioLoreReplaceShown` | es | K | Matches English. |  |
| `studioLoreReplaceShown` | vi | K | Matches English; counts intact. |  |
| `studioLoreReplaceSummary` | ko | K | Preview wording preserved; counts intact. |  |
| `studioLoreReplaceSummary` | ja | K | Matches English; preview wording (will change) kept. |  |
| `studioLoreReplaceSummary` | cn | K | Matches English preview wording (将更改); entry and field counts preserved. |  |
| `studioLoreReplaceSummary` | zh-Hant | K | Matches English; future-tense preview, nothing written yet. |  |
| `studioLoreReplaceSummary` | de | K | Plural agreement correct for both counts. |  |
| `studioLoreReplaceSummary` | es | K | Plural agreement handled for entries and fields. |  |
| `studioLoreReplaceSummary` | vi | K | Matches English; vi needs no plural; preview wording kept ('sẽ thay đổi'). |  |
| `studioLoreReplaced` | ko | K | Matches English. |  |
| `studioLoreReplaced` | ja | K | Matches English; counter form correct. |  |
| `studioLoreReplaced` | cn | K | Matches English result toast. |  |
| `studioLoreReplaced` | zh-Hant | K | Matches English; 變更 consistent with Before/After labels. |  |
| `studioLoreReplaced` | de | K | Correct plural. |  |
| `studioLoreReplaced` | es | K | Correct singular and plural. |  |
| `studioLoreReplaced` | vi | K | Matches English; no plural needed. |  |
| `studioLoreRestoreLine` | ko | K | Matches English; undo count intact. |  |
| `studioLoreRestoreLine` | ja | K | Matches English; ロアブック term consistent. |  |
| `studioLoreRestoreLine` | cn | K | Matches English; 世界书 consistent with siblings. |  |
| `studioLoreRestoreLine` | zh-Hant | K | Matches English; 復原 consistent with other undo wording. |  |
| `studioLoreRestoreLine` | de | K | Matches English; plural correct. |  |
| `studioLoreRestoreLine` | es | K | Matches English, plural handled. |  |
| `studioLoreRestoreLine` | vi | K | Matches English; 'hoàn tác' consistent. |  |
| `studioLoreRevertMixed` | ko | K | Matches English; refusal and stepwise remedy preserved. |  |
| `studioLoreRevertMixed` | ja | K | Matches English; refusal and stepwise remedy preserved. |  |
| `studioLoreRevertMixed` | cn | K | Matches English refusal and remedy; neighbouring cn terms agree. |  |
| `studioLoreRevertMixed` | zh-Hant | K | Matches English; refusal and one-by-one remedy preserved. |  |
| `studioLoreRevertMixed` | de | R | English stands and de matches it. Imperative 'Mache' is du, but neighbours (de.ts 3019 'kannst du', 3020 'Nutze') are du; whole Studio bloc... |  |
| `studioLoreRevertMixed` | es | K | Matches English, keeps remedy. |  |
| `studioLoreRevertMixed` | vi | K | Matches English; refusal and stepwise remedy kept. |  |
| `studioLoreRowCheck` | ko | K | Effective aria label; matches English. |  |
| `studioLoreRowCheck` | ja | K | Short accessible name matches English. |  |
| `studioLoreRowCheck` | cn | K | Short accessible name; interpolation intact. |  |
| `studioLoreRowCheck` | zh-Hant | K | Matches English; aria label concise, 「」 quotes local style. |  |
| `studioLoreRowCheck` | de | K | Matches English; natural aria label. |  |
| `studioLoreRowCheck` | es | K | Effective aria label. |  |
| `studioLoreRowCheck` | vi | K | Short accessible name matches English. |  |
| `studioLoreRowMenu` | ko | K | Effective aria label; matches English. |  |
| `studioLoreRowMenu` | ja | K | Accessible name matches English. |  |
| `studioLoreRowMenu` | cn | K | Accessible name matches English. |  |
| `studioLoreRowMenu` | zh-Hant | K | Matches English; effective aria label. |  |
| `studioLoreRowMenu` | de | K | Matches English; natural aria label. |  |
| `studioLoreRowMenu` | es | K | Effective aria label. |  |
| `studioLoreRowMenu` | vi | K | Accessible name matches English. |  |
| `studioLoreSelectedCount` | ko | K | Matches English; no plural needed in Korean. |  |
| `studioLoreSelectedCount` | ja | K | Matches English; consistent with picked count wording. |  |
| `studioLoreSelectedCount` | cn | K | Matches English count status. |  |
| `studioLoreSelectedCount` | zh-Hant | K | Matches English; count form correct. |  |
| `studioLoreSelectedCount` | de | K | Matches English. |  |
| `studioLoreSelectedCount` | es | K | Gender and plural agreement correct. |  |
| `studioLoreSelectedCount` | vi | K | Matches English; no plural needed. |  |
| `studioLoreSettingsChatNote` | ko | K | Matches English. |  |
| `studioLoreSettingsChatNote` | ja | K | Matches English; terms consistent with module note. |  |
| `studioLoreSettingsChatNote` | cn | K | Matches English; no extra claim. |  |
| `studioLoreSettingsChatNote` | zh-Hant | K | Matches English; Lorebook term consistent. |  |
| `studioLoreSettingsChatNote` | de | K | Matches English. |  |
| `studioLoreSettingsChatNote` | es | K | Matches English. |  |
| `studioLoreSettingsChatNote` | vi | K | Matches English. |  |
| `studioLoreStepAdd` | ko | K | Matches English and sibling step style. |  |
| `studioLoreStepAdd` | ja | K | Matches English history phrasing. |  |
| `studioLoreStepAdd` | cn | K | History step matches English. |  |
| `studioLoreStepAdd` | zh-Hant | K | Matches English; 新增 consistent with other add steps. |  |
| `studioLoreStepAdd` | de | K | Matches English history step. |  |
| `studioLoreStepAdd` | es | K | Matches English. |  |
| `studioLoreStepAdd` | vi | K | History step matches English. |  |
| `studioLoreStepBulkActive` | ko | K | Matches English; 항상 활성화 is used consistently across the Studio lore block (studioLoreBulkActive, toggles), so term is consistent. |  |
| `studioLoreStepBulkActive` | ja | K | Matches English; 常時有効 consistent. |  |
| `studioLoreStepBulkActive` | cn | K | Matches English; flag name 始终激活 consistent. |  |
| `studioLoreStepBulkActive` | zh-Hant | K | Matches English; 一律啟用 matches field label. |  |
| `studioLoreStepBulkActive` | de | K | Matches English; plural and dative correct. |  |
| `studioLoreStepBulkActive` | es | K | Matches English; uses es label 'Siempre Activo'. |  |
| `studioLoreStepBulkActive` | vi | K | Matches English; term follows neighbouring 'Luôn hoạt động'. |  |
| `studioLoreStepDuplicate` | ko | K | Matches English and sibling style. |  |
| `studioLoreStepDuplicate` | ja | K | Matches English. |  |
| `studioLoreStepDuplicate` | cn | K | 复制 is cn's established duplicate term (cf. 复制预设). |  |
| `studioLoreStepDuplicate` | zh-Hant | K | Matches English; 複製 acceptable for duplicate. |  |
| `studioLoreStepDuplicate` | de | K | Matches English. |  |
| `studioLoreStepDuplicate` | es | K | Matches English. |  |
| `studioLoreStepDuplicate` | vi | K | Matches English. |  |
| `studioLoreStepEdit` | ko | K | Matches English; field and name interpolations intact. |  |
| `studioLoreStepEdit` | ja | K | Matches English; field interpolation placement grammatical. |  |
| `studioLoreStepEdit` | cn | K | Field label spliced in; word order works for Chinese. |  |
| `studioLoreStepEdit` | zh-Hant | K | Matches English; field label spliced in correctly. |  |
| `studioLoreStepEdit` | de | K | Matches English; field label spliced in. |  |
| `studioLoreStepEdit` | es | K | Matches English; field spliced in. |  |
| `studioLoreStepEdit` | vi | K | Matches English; field spliced in unchanged. |  |
| `studioLoreStepFindReplace` | ko | K | Matches English; n===1 and name branches preserved. |  |
| `studioLoreStepFindReplace` | ja | K | Matches English branches; counter form correct. |  |
| `studioLoreStepFindReplace` | cn | K | Both branches preserved; Chinese needs no singular form. |  |
| `studioLoreStepFindReplace` | zh-Hant | K | Matches English; 取代 consistent with the Find and replace dialog. |  |
| `studioLoreStepFindReplace` | de | K | All three branches match English and grammar. |  |
| `studioLoreStepFindReplace` | es | K | Matches English branches. |  |
| `studioLoreStepFindReplace` | vi | K | Matches English; both branches preserved. |  |
| `studioLoreStepFolderActive` | ko | K | Matches English and keeps interpolation; 항상 활성화 consistent with neighbouring Studio keys. |  |
| `studioLoreStepFolderActive` | ja | K | Matches English. |  |
| `studioLoreStepFolderActive` | cn | K | Matches English. |  |
| `studioLoreStepFolderActive` | zh-Hant | K | Matches English; terms consistent. |  |
| `studioLoreStepFolderActive` | de | K | Matches English. |  |
| `studioLoreStepFolderActive` | es | K | Matches English. |  |
| `studioLoreStepFolderActive` | vi | K | Matches English. |  |
| `studioLoreStepFolderCreate` | ko | K | Matches English. |  |
| `studioLoreStepFolderCreate` | ja | K | Matches English. |  |
| `studioLoreStepFolderCreate` | cn | K | Matches English. |  |
| `studioLoreStepFolderCreate` | zh-Hant | K | Matches English. |  |
| `studioLoreStepFolderCreate` | de | K | Matches English. |  |
| `studioLoreStepFolderCreate` | es | K | Matches English. |  |
| `studioLoreStepFolderCreate` | vi | K | Matches English. |  |
| `studioLoreStepFolderRename` | ko | K | Matches English; particle handled with (으)로. |  |
| `studioLoreStepFolderRename` | ja | K | Matches English. |  |
| `studioLoreStepFolderRename` | cn | K | Matches English. |  |
| `studioLoreStepFolderRename` | zh-Hant | K | Matches English; new name shown. |  |
| `studioLoreStepFolderRename` | de | K | Matches English. |  |
| `studioLoreStepFolderRename` | es | K | Matches English. |  |
| `studioLoreStepFolderRename` | vi | K | Matches English. |  |
| `studioLoreStepImport` | ko | K | Matches English and the Imported toast wording. |  |
| `studioLoreStepImport` | ja | K | Matches English and the studioLoreImported toast. |  |
| `studioLoreStepImport` | cn | K | Matches English and studioLoreImported wording. |  |
| `studioLoreStepImport` | zh-Hant | K | Matches English and studioLoreImported wording. |  |
| `studioLoreStepImport` | de | K | Matches English and toast wording. |  |
| `studioLoreStepImport` | es | K | Matches English, plural handled. |  |
| `studioLoreStepImport` | vi | K | Matches English and the import toast wording. |  |
| `studioLoreStepLink` | ko | K | Matches English; pairs with studioLoreStepUnlink using the same term. Only older non-Studio labels use 언제나. |  |
| `studioLoreStepLink` | ja | K | Matches English. |  |
| `studioLoreStepLink` | cn | K | Matches English meaning (always active in this chat). |  |
| `studioLoreStepLink` | zh-Hant | K | Matches English meaning; 一律啟用 consistent. |  |
| `studioLoreStepLink` | de | K | Matches English meaning. |  |
| `studioLoreStepLink` | es | K | Matches English. |  |
| `studioLoreStepLink` | vi | K | Matches English. |  |
| `studioLoreStepMove` | ko | K | Matches English. |  |
| `studioLoreStepMove` | ja | K | Matches English. |  |
| `studioLoreStepMove` | cn | K | Matches English. |  |
| `studioLoreStepMove` | zh-Hant | K | Matches English. |  |
| `studioLoreStepMove` | de | K | Matches English. |  |
| `studioLoreStepMove` | es | K | Matches English. |  |
| `studioLoreStepMove` | vi | K | Matches English. |  |
| `studioLoreStepNewId` | ko | K | Matches English. |  |
| `studioLoreStepNewId` | ja | K | Matches English. |  |
| `studioLoreStepNewId` | cn | K | Matches English; ID term consistent with studioLoreNewId. |  |
| `studioLoreStepNewId` | zh-Hant | K | Matches English; 指派 acceptable. |  |
| `studioLoreStepNewId` | de | K | Matches English. |  |
| `studioLoreStepNewId` | es | K | Matches English. |  |
| `studioLoreStepNewId` | vi | K | Matches English; consistent with studioLoreNewId. |  |
| `studioLoreStepProbability` | ko | K | Matches English. |  |
| `studioLoreStepProbability` | ja | K | Matches English. |  |
| `studioLoreStepProbability` | cn | K | Matches English. |  |
| `studioLoreStepProbability` | zh-Hant | K | Matches English; 機率 consistent. |  |
| `studioLoreStepProbability` | de | K | Matches English. |  |
| `studioLoreStepProbability` | es | K | Matches English. |  |
| `studioLoreStepProbability` | vi | K | Matches English. |  |
| `studioLoreStepUnlink` | ko | K | Matches English; 항상 활성화 is the term used across all studioLore* strings, consistent with the Link sibling. |  |
| `studioLoreStepUnlink` | ja | K | Matches English; mirrors StepLink. |  |
| `studioLoreStepUnlink` | cn | K | Matches English; pairs with StepLink. |  |
| `studioLoreStepUnlink` | zh-Hant | K | Matches English and mirrors studioLoreStepLink. |  |
| `studioLoreStepUnlink` | de | K | Matches English meaning. |  |
| `studioLoreStepUnlink` | es | K | Matches English. |  |
| `studioLoreStepUnlink` | vi | K | Matches English meaning. |  |
| `studioLoreTestBudget` | ko | K | Matches English; used/limit intact. |  |
| `studioLoreTestBudget` | ja | K | Matches English; interpolations intact. |  |
| `studioLoreTestBudget` | cn | K | Taste only: cn.ts uses both 'Token' and 'Tokens' widely (tokens, inputTokens, studioLoreTestTokens); current text matches its sibling and t... |  |
| `studioLoreTestBudget` | zh-Hant | K | Matches English; Token term consistent. |  |
| `studioLoreTestBudget` | de | K | Matches English. |  |
| `studioLoreTestBudget` | es | K | Matches English. |  |
| `studioLoreTestBudget` | vi | K | Matches English; interpolations intact. |  |
| `studioLoreTestCaveat` | ko | K | Matches English; fixed test limits preserved. |  |
| `studioLoreTestCaveat` | ja | K | Matches English; the fixed test limits are all kept. |  |
| `studioLoreTestCaveat` | cn | K | Matches English; 您 consistent with the rest of the lore tester flow. |  |
| `studioLoreTestCaveat` | zh-Hant | K | Matches English; 您 matches the other tester strings in the same flow. |  |
| `studioLoreTestCaveat` | de | R | Du ('deiner') matches the whole Studio lore-test block, which is du throughout; block-wide register question, not converted. |  |
| `studioLoreTestCaveat` | es | K | Matches English; tú register consistent. |  |
| `studioLoreTestCaveat` | vi | K | Matches English; fixed limit of the test preserved; 'bạn' register fits vi neighbours. |  |
| `studioLoreTestChance` | ko | K | Matches English; probability stat is accurate. |  |
| `studioLoreTestChance` | ja | K | Matches English; number and meaning preserved. |  |
| `studioLoreTestChance` | cn | K | Matches English; consistent with neighboring lore-test strings. |  |
| `studioLoreTestChance` | zh-Hant | K | Matches English and neighbours; no unguaranteed claim. |  |
| `studioLoreTestChance` | de | K | Matches English; German space before % is correct. |  |
| `studioLoreTestChance` | es | K | Matches English; interpolation intact; no unguaranteed claim. |  |
| `studioLoreTestChance` | vi | K | Matches English, no unguaranteed claim. |  |
| `studioLoreTestDecorator` | ko | K | Matches English; @@d preserved. |  |
| `studioLoreTestDecorator` | ja | K | Matches English 'Blocked by'; no unguaranteed claim. |  |
| `studioLoreTestDecorator` | cn | K | Matches English; 阻止 and @@ token intact. |  |
| `studioLoreTestDecorator` | zh-Hant | K | Matches English; term 阻擋 consistent with siblings. |  |
| `studioLoreTestDecorator` | de | K | Matches English, interpolation intact. |  |
| `studioLoreTestDecorator` | es | K | Feminine agrees with 'entrada'; matches English. |  |
| `studioLoreTestDecorator` | vi | K | Matches English; interpolation intact. |  |
| `studioLoreTestExcluded` | ko | K | Matches English; key interpolation intact. |  |
| `studioLoreTestExcluded` | ja | K | Matches English; outcome and key preserved. |  |
| `studioLoreTestExcluded` | cn | K | Matches English; 关键词 term consistent with sibling strings. |  |
| `studioLoreTestExcluded` | zh-Hant | K | Matches English; 關鍵字 and quotes consistent with neighbours. |  |
| `studioLoreTestExcluded` | de | K | Matches English and claim is guaranteed by scan. |  |
| `studioLoreTestExcluded` | es | K | Matches English, consistent with sibling reasons. |  |
| `studioLoreTestExcluded` | vi | K | Matches English; khóa term consistent with sibling lore strings. |  |
| `studioLoreTestExcludedNoHit` | ko | K | Matches English, no unguaranteed claim. |  |
| `studioLoreTestExcludedNoHit` | ja | K | Matches English; names decorator only. |  |
| `studioLoreTestExcludedNoHit` | cn | K | Matches English, no unguaranteed claim. |  |
| `studioLoreTestExcludedNoHit` | zh-Hant | K | Matches English, no unguaranteed claim. |  |
| `studioLoreTestExcludedNoHit` | de | K | Matches English. |  |
| `studioLoreTestExcludedNoHit` | es | K | Matches English and sibling wording. |  |
| `studioLoreTestExcludedNoHit` | vi | K | Matches English. |  |
| `studioLoreTestForced` | ko | K | Matches English; always @@activate. |  |
| `studioLoreTestForced` | ja | K | Matches English 'Forced by'; adequate. |  |
| `studioLoreTestForced` | cn | K | Matches English; 强制激活 consistent with 始终激活 neighbors. |  |
| `studioLoreTestForced` | zh-Hant | K | Matches English; 強制啟用 matches the active-state term. |  |
| `studioLoreTestForced` | de | K | Matches English. |  |
| `studioLoreTestForced` | es | K | Matches English; 'Forzada' consistent with sibling reasons. |  |
| `studioLoreTestForced` | vi | K | Matches English; 'bị buộc kích hoạt' conveys forced activation. |  |
| `studioLoreTestInactiveGroup` | ko | K | Short toggle label matching English with count. |  |
| `studioLoreTestInactiveGroup` | ja | K | Short toggle label matching English; count preserved. |  |
| `studioLoreTestInactiveGroup` | cn | K | Matches 未激活 label used by studioLoreTestInactive; count preserved. |  |
| `studioLoreTestInactiveGroup` | zh-Hant | K | Matches English and the 未啟用 label used for inactive rows. |  |
| `studioLoreTestInactiveGroup` | de | K | Matches English; effective toggle label. |  |
| `studioLoreTestInactiveGroup` | es | K | Matches English toggle label with count; taste-only agreement nit not worth changing. |  |
| `studioLoreTestInactiveGroup` | vi | K | Matches English and count placeholder. |  |
| `studioLoreTestInvalidRegex` | ko | K | Matches English for both reason and warning slots. |  |
| `studioLoreTestInvalidRegex` | ja | K | Matches English; works as both reason and warning. |  |
| `studioLoreTestInvalidRegex` | cn | K | Matches English; term consistent. |  |
| `studioLoreTestInvalidRegex` | zh-Hant | K | Matches English; 正規表示式 and 關鍵字 consistent. |  |
| `studioLoreTestInvalidRegex` | de | K | Matches English. |  |
| `studioLoreTestInvalidRegex` | es | K | Matches English; accurate in both reason and warning slots. |  |
| `studioLoreTestInvalidRegex` | vi | K | Matches English; correct regex term. |  |
| `studioLoreTestMatchedEntry` | ko | K | Matches English; interpolations intact. |  |
| `studioLoreTestMatchedEntry` | ja | K | Matches English; interpolations intact. |  |
| `studioLoreTestMatchedEntry` | cn | K | Matches English and sibling Matched strings. |  |
| `studioLoreTestMatchedEntry` | zh-Hant | K | Matches English and sibling strings. |  |
| `studioLoreTestMatchedEntry` | de | K | Matches English. |  |
| `studioLoreTestMatchedEntry` | es | K | Matches English, interpolations intact. |  |
| `studioLoreTestMatchedEntry` | vi | K | Matches English. |  |
| `studioLoreTestMatchedMessage` | ko | K | Matches English; message number preserved. |  |
| `studioLoreTestMatchedMessage` | ja | K | Matches English; position preserved. |  |
| `studioLoreTestMatchedMessage` | cn | K | Matches English; position n preserved. |  |
| `studioLoreTestMatchedMessage` | zh-Hant | K | Matches English; placeholders intact. |  |
| `studioLoreTestMatchedMessage` | de | K | Matches English. |  |
| `studioLoreTestMatchedMessage` | es | K | Matches English, interpolations intact. |  |
| `studioLoreTestMatchedMessage` | vi | K | Matches English; tin nhắn is the local term. |  |
| `studioLoreTestMatchedTyped` | ko | K | Matches English; refers to typed message. |  |
| `studioLoreTestMatchedTyped` | ja | K | Matches English 'your message'. |  |
| `studioLoreTestMatchedTyped` | cn | K | Matches English; 您 consistent with the lore-test scope lines. |  |
| `studioLoreTestMatchedTyped` | zh-Hant | K | Matches English; 您 matches the same flow (studioLoreTestScope). |  |
| `studioLoreTestMatchedTyped` | de | R | Du ('deiner') matches neighbouring studioLoreTest* strings (du block); block-wide register question, not converted. |  |
| `studioLoreTestMatchedTyped` | es | K | Matches English; tú register consistent with es file. |  |
| `studioLoreTestMatchedTyped` | vi | K | Matches English. |  |
| `studioLoreTestMerged` | ko | K | Matches English; outcome statement. |  |
| `studioLoreTestMerged` | ja | K | Matches English; entry placeholder kept. |  |
| `studioLoreTestMerged` | cn | K | Matches English; entry interpolation intact. |  |
| `studioLoreTestMerged` | zh-Hant | K | Matches English; 合併 consistent. |  |
| `studioLoreTestMerged` | de | K | Matches English. |  |
| `studioLoreTestMerged` | es | K | Matches English. |  |
| `studioLoreTestMerged` | vi | K | Matches English; entry placeholder kept. |  |
| `studioLoreTestModulesSkipped` | ko | K | Matches English; Korean counter 개 needs no singular branch. |  |
| `studioLoreTestModulesSkipped` | ja | K | Matches English; Japanese has no singular/plural distinction, so single form is correct. |  |
| `studioLoreTestModulesSkipped` | cn | K | Matches English; 个 form needs no plural branch. English slightly undercounts which modules (minor). |  |
| `studioLoreTestModulesSkipped` | zh-Hant | K | Matches English meaning; counter-free plural in Chinese is correct. English wording slightly narrow but still holds. |  |
| `studioLoreTestModulesSkipped` | de | K | Faithful to English with correct plural; awkward but not wrong. |  |
| `studioLoreTestModulesSkipped` | es | K | Matches English count branches; stiff but accurate. English slightly under-describes counted modules (minor). |  |
| `studioLoreTestModulesSkipped` | vi | K | Matches English; Vietnamese has no plural split, n===1 needs no branch. |  |
| `studioLoreTestOrder` | ko | K | Matches English ordinal stat. |  |
| `studioLoreTestOrder` | ja | K | Matches English; n-th in prompt is natural. |  |
| `studioLoreTestOrder` | cn | K | Matches English meaning; no plural issue. |  |
| `studioLoreTestOrder` | zh-Hant | K | Matches English; 提示詞 consistent. |  |
| `studioLoreTestOrder` | de | K | Matches English. |  |
| `studioLoreTestOrder` | es | K | Matches English. |  |
| `studioLoreTestOrder` | vi | K | Matches English; lời nhắc is the local term for prompt. |  |
| `studioLoreTestTokens` | ko | K | Counter form works for all n in Korean. |  |
| `studioLoreTestTokens` | ja | K | Matches English; no plural in Japanese. |  |
| `studioLoreTestTokens` | cn | K | Matches English; Tokens consistent with studioLoreTestBudget; Chinese has no plural. |  |
| `studioLoreTestTokens` | zh-Hant | K | Chinese has no plural; Token matches neighbours (studioLoreTestBudget). |  |
| `studioLoreTestTokens` | de | K | Matches English plural logic. |  |
| `studioLoreTestTokens` | es | K | Singular/plural branches correct for 0, 1, 2, 12345. |  |
| `studioLoreTestTokens` | vi | K | Vietnamese has no plural; '${n} token' correct for 0, 1, 2, 12345. |  |
| `studioMembersRestoreLine` | ko | K | Matches English and both plurals work; maintainer-owned Korean, 되돌리기 is not plainly wrong against the call site. |  |
| `studioMembersRestoreLine` | ja | K | Matches English; whole members block uses half-width colon consistently, so width is taste, not a rule violation. |  |
| `studioMembersRestoreLine` | cn | K | Matches English; the whole members block uses half-width colon consistently, width difference is taste. |  |
| `studioMembersRestoreLine` | zh-Hant | A | Half-width colon inconsistent with sibling restore lines (腳本：, Lorebook：, 正規表達式：) which use full-width. | (n) => n === 1 ? "成員:復原 1 項變更" : &#96;成員:復原 ${n} 項變更&#96; -> (n: number) => n === 1 ? "成員：復原 1 項變更" : &#96;成員：復原 ${n} 項變更&#96; |
| `studioMembersRestoreLine` | de | K | Matches English plural. |  |
| `studioMembersRestoreLine` | es | K | Matches English; plural branches correct. |  |
| `studioMembersRestoreLine` | vi | K | Matches English, count form correct. |  |
| `studioMembersStepActive` | ko | K | Matches English; history step text. |  |
| `studioMembersStepActive` | ja | K | Matches English; does not claim new state. |  |
| `studioMembersStepActive` | cn | K | Matches English; recorded change, no state claim. |  |
| `studioMembersStepActive` | zh-Hant | K | Matches English; no extra claim. |  |
| `studioMembersStepActive` | de | K | Matches English; claims no new state. |  |
| `studioMembersStepActive` | es | K | Matches English meaning without claiming new state. |  |
| `studioMembersStepActive` | vi | K | Matches English meaning; slightly literal but effective. |  |
| `studioMembersStepAdd` | ko | K | Matches English. |  |
| `studioMembersStepAdd` | ja | K | Matches English. |  |
| `studioMembersStepAdd` | cn | K | Matches English and sibling Remove string. |  |
| `studioMembersStepAdd` | zh-Hant | K | Matches English. |  |
| `studioMembersStepAdd` | de | K | Matches English. |  |
| `studioMembersStepAdd` | es | K | Matches English. |  |
| `studioMembersStepAdd` | vi | K | Matches English. |  |
| `studioMembersStepTalk` | ko | K | Matches English; fallback-branch overclaim is a call-site issue, not wording. |  |
| `studioMembersStepTalk` | ja | K | Matches English; fallback-branch misstatement is a call-site issue, not wording. |  |
| `studioMembersStepTalk` | cn | K | Matches English. The fallback caller can claim talkativeness for other actions; call-site issue, not wording. |  |
| `studioMembersStepTalk` | zh-Hant | K | Matches English; fallback-branch misstatement is a call-site issue, not wording. |  |
| `studioMembersStepTalk` | de | K | Matches English; fallback-branch mismatch is a call-site issue. |  |
| `studioMembersStepTalk` | es | A | Wrong term: es labels talkativeness 'Hablatividad' (talkness, groupTalkLevel); 'locuacidad' is inconsistent. | (name) => &#96;Se cambió la locuacidad de "${name}"&#96; -> (name: string) => &#96;Se cambió la hablatividad de "${name}"&#96; |
| `studioMembersStepTalk` | vi | K | Matches English; fallback misstatement is a call-site issue, not wording. |  |
| `studioMergedPartial` | ko | K | Matches English meaning and consequence. |  |
| `studioMergedPartial` | ja | K | Matches English meaning; vague 'applied parts' mirrors source, no locale defect. |  |
| `studioMergedPartial` | cn | K | Matches English meaning; no plural form needed in Chinese. |  |
| `studioMergedPartial` | zh-Hant | K | Matches English; 已套用的部分 follows its wording. |  |
| `studioMergedPartial` | vi | K | Matches English meaning; no plural needed. |  |
| `studioModAdvBackgroundHint` | ko | K | Faithful to English, both sentences preserved. |  |
| `studioModAdvBackgroundHint` | ja | K | Matches English meaning and consequence. |  |
| `studioModAdvBackgroundHint` | cn | K | Matches English meaning. |  |
| `studioModAdvBackgroundHint` | zh-Hant | K | Matches English; terms 主題包 and 模組 consistent. |  |
| `studioModAdvBackgroundHint` | de | K | Matches English; Design-Paket term consistent. |  |
| `studioModAdvBackgroundHint` | es | K | Matches English; 'paquete de tema' is the established es term. |  |
| `studioModAdvBackgroundHint` | vi | K | Matches English, no added claims. |  |
| `studioModAdvLowLevelAskBody` | ko | K | Full consequence preserved; matches English. |  |
| `studioModAdvLowLevelAskBody` | ja | K | Matches English; states the capability granted. |  |
| `studioModAdvLowLevelAskBody` | cn | K | Matches English; keeps full consequence (AI models and storage), 您 consistent with the Convert and import dialogs. |  |
| `studioModAdvLowLevelAskBody` | zh-Hant | K | Keeps the capability consequence; matches English and 您 usage in the dialog. |  |
| `studioModAdvLowLevelAskBody` | de | K | Sie matches the module Risky section (RiskyWarning uses Sie); mixed file, no du neighbour in the dialog, consequence fully kept. |  |
| `studioModAdvLowLevelAskBody` | es | K | Matches English and keeps the capability consequence; consistent with studioScriptsImportAskBody. |  |
| `studioModAdvLowLevelAskBody` | vi | K | Matches English consequence; mô hình AI and bộ nhớ consistent with sibling Low Level strings. |  |
| `studioModAdvLowLevelHint` | ko | K | Matches English capability description. |  |
| `studioModAdvLowLevelHint` | ja | K | Matches English; term consistent with 低レベルアクセス label. |  |
| `studioModAdvLowLevelHint` | cn | K | Matches English; 高负载功能 consistent with studioScriptsLowLevelOn. |  |
| `studioModAdvLowLevelHint` | zh-Hant | K | Matches English; 高負載功能 consistent with studioScriptsLowLevelOn. |  |
| `studioModAdvLowLevelHint` | de | K | Matches English. |  |
| `studioModAdvLowLevelHint` | es | K | Matches English; no added claims. |  |
| `studioModAdvLowLevelHint` | vi | K | Matches English. |  |
| `studioModAdvLowLevelOn` | ko | K | Uses 저수준 접근, consistent with the ko label and ask title. |  |
| `studioModAdvLowLevelOn` | ja | K | Uses 低レベルアクセス, consistent with the control label. |  |
| `studioModAdvLowLevelOn` | cn | K | Matches English; 低层级访问 matches the title and label of the same flow. |  |
| `studioModAdvLowLevelOn` | zh-Hant | K | Uses 低階存取, the field label term; matches English. |  |
| `studioModAdvLowLevelOn` | de | K | Matches English and the label Low-Level-Zugriff. |  |
| `studioModAdvLowLevelOn` | es | K | Uses 'Acceso de Bajo Nivel', matching the es label and sibling keys. |  |
| `studioModAdvLowLevelOn` | vi | K | Uses the localized label 'Truy cập cấp thấp' like the title and lowLevelAccess label. |  |
| `studioModAdvNamespaceIntegrationOff` | ko | K | Matches English; both interpolations present. |  |
| `studioModAdvNamespaceIntegrationOff` | ja | K | Matches English; consequence preserved. |  |
| `studioModAdvNamespaceIntegrationOff` | cn | K | Matches English; both interpolations and the consequence kept. |  |
| `studioModAdvNamespaceIntegrationOff` | zh-Hant | K | Matches English; 模組整合 consistent. |  |
| `studioModAdvNamespaceIntegrationOff` | de | K | Matches English meaning. |  |
| `studioModAdvNamespaceIntegrationOff` | es | K | Matches English; 'Integración de Módulos' matches the es field label. |  |
| `studioModAdvNamespaceIntegrationOff` | vi | K | Matches English; Tích hợp mô-đun and namespace consistent with help text. |  |
| `studioModAdvNamespaceIntegrationOn` | ko | K | Matches English. |  |
| `studioModAdvNamespaceIntegrationOn` | ja | K | Matches English. |  |
| `studioModAdvNamespaceIntegrationOn` | cn | K | Matches English. |  |
| `studioModAdvNamespaceIntegrationOn` | zh-Hant | K | Matches English. |  |
| `studioModAdvNamespaceIntegrationOn` | de | K | Matches English meaning. |  |
| `studioModAdvNamespaceIntegrationOn` | es | K | Matches English and label term. |  |
| `studioModAdvNamespaceIntegrationOn` | vi | K | Matches English. |  |
| `studioModAdvNamespaceShared` | ko | K | Matches English. |  |
| `studioModAdvNamespaceShared` | ja | K | Matches English. |  |
| `studioModAdvNamespaceShared` | cn | K | Matches English; 命名空间 used consistently within cn namespace strings. |  |
| `studioModAdvNamespaceShared` | zh-Hant | K | Uses Namespace, matching the field label in this locale. |  |
| `studioModAdvNamespaceShared` | de | K | Matches English. |  |
| `studioModAdvNamespaceShared` | es | K | Uses 'namespace', matching the es field label 'Namespace'. |  |
| `studioModAdvNamespaceShared` | vi | K | Matches English; 'namespace' matches the field label. |  |
| `studioModAdvNamespaceUnmatchable` | ko | K | Matches English, cause is guaranteed by code. |  |
| `studioModAdvNamespaceUnmatchable` | ja | K | Matches English cause and effect. |  |
| `studioModAdvNamespaceUnmatchable` | cn | K | Matches English, cause is guaranteed by the code. |  |
| `studioModAdvNamespaceUnmatchable` | zh-Hant | K | Matches English; Namespace consistent with field label. |  |
| `studioModAdvNamespaceUnmatchable` | de | K | Matches English. |  |
| `studioModAdvNamespaceUnmatchable` | es | K | Matches English; consistent term 'namespace'. |  |
| `studioModAdvNamespaceUnmatchable` | vi | K | Matches English. |  |
| `studioModAdvValueForeign` | ko | K | Matches English incl. replace and undo consequence. |  |
| `studioModAdvValueForeign` | ja | K | Matches English including undo consequence. |  |
| `studioModAdvValueForeign` | cn | K | Matches English; replace and undo consequence kept. |  |
| `studioModAdvValueForeign` | zh-Hant | K | Keeps replace and undo consequences; matches English. |  |
| `studioModAdvValueForeign` | de | K | Matches English incl. undo consequence. |  |
| `studioModAdvValueForeign` | es | K | Matches English including replace and undo consequence. |  |
| `studioModAdvValueForeign` | vi | K | Matches English, keeps the replace and undo consequence. |  |
| `studioModuleListActions` | ko | K | Short aria label, matches English. |  |
| `studioModuleListActions` | ja | K | Accessible name matching English; effective. |  |
| `studioModuleListActions` | cn | K | Short aria label matching English; 更多操作 is conventional. |  |
| `studioModuleListActions` | zh-Hant | K | Effective accessible name matching English. |  |
| `studioModuleListActions` | de | K | Matches English; effective aria label. |  |
| `studioModuleListActions` | es | K | Effective aria-label naming the row; matches English. |  |
| `studioModuleListActions` | vi | K | Matches English; effective aria label. |  |
| `studioModuleListConvertLowLevel` | ko | A | Wrong/inconsistent term: UI label and same flow's ask title are 저수준 접근; remove mixed-in English. Consequence and question kept. | (name) => &#96;"${name}"에는 Low Level Access가 켜져 있으며, 새 캐릭터에도 켜집니다. AI 모델과 저장소를 직접 사용할 수 있습니다. 캐릭터를 만들까요?&#96; -> (name: string) => &#96;"${name}"에는 저수준 접근이 켜져 있으며, 새 캐릭터에도 켜집니다. AI 모델과 저장소를 직접 사용할 수 있습니다. 캐릭터를 만들까요?&#96; |
| `studioModuleListConvertLowLevel` | ja | A | Inconsistent term: the control label is 低レベルアクセス, but this string leaves 'Low Level Access' in English. | (name) => &#96;「${name}」はLow Level Accessがオンで、新しいキャラクターもオンになります。AIモデルやストレージを直接使用できます。キャラクターを作成しますか？&#96; -> (name: string) => &#96;「${name}」は低レベルアクセスがオンで、新しいキャラクターもオンになります。AIモデルやストレージを直接使用できます。キャラクターを作成しますか？&#96; |
| `studioModuleListConvertLowLevel` | cn | A | Wrong/inconsistent term: UI label and same flow's ask title are 低层级访问; remove mixed-in English. Full consequence and question kept. | (name) => &#96;"${name}"已开启 Low Level Access，新角色也会开启。它可以直接使用 AI 模型和您的存储空间。要创建角色吗？&#96; -> (name: string) => &#96;"${name}"已开启低层级访问，新角色也会开启。它可以直接使用 AI 模型和您的存储空间。要创建角色吗？&#96; |
| `studioModuleListConvertLowLevel` | zh-Hant | A | Untranslated 'Low Level Access' mixed in; the locale's label and sibling dialogs use 低階存取 (lowLevelAccess, studioModAdvLowLevelAskTitle). | (name) => &#96;「${name}」已開啟 Low Level Access，新角色也會開啟。它可以直接使用 AI 模型和您的儲存空間。要建立角色嗎？&#96; -> (name: string) => &#96;「${name}」已開啟低階存取，新角色也會開啟。它可以直接使用 AI 模型和您的儲存空間。要建立角色嗎？&#96; |
| `studioModuleListConvertLowLevel` | de | A | Wrong/inconsistent term: de label is Low-Level-Zugriff, not English. Du register stays unchanged: block-wide du (needs maintainer register ... | (name) => &#96;„${name}“ hat Low Level Access aktiviert, und der neue ... -> (name: string) => &#96;„${name}“ hat Low-Level-Zugriff aktiviert, und der neue ... |
| `studioModuleListConvertLowLevel` | es | A | Untranslated 'Low Level Access' inconsistent with es label 'Acceso de Bajo Nivel' used in neighbouring Studio strings; consequences kept. | (name) => &#96;"${name}" tiene Low Level Access activado y el nuevo pers... -> (name: string) => &#96;"${name}" tiene Acceso de Bajo Nivel activado y el nuevo pers... |
| `studioModuleListConvertLowLevel` | vi | A | Inconsistent term: UI label and sibling strings use 'Truy cập cấp thấp', this one leaves English 'Low Level Access'. | (name) => &#96;"${name}" đang bật Low Level Access và nhân vật mới cũng sẽ ... -> (name: string) => &#96;"${name}" đang bật Truy cập cấp thấp và nhân vật mới cũng sẽ ... |
| `studioModuleOwnIdHelp` | ko | K | All four English statements preserved. |  |
| `studioModuleOwnIdHelp` | ja | A | Inconsistent term: field label and namespace help use ネームスペース, not 名前空間; same fix as other locales. | ...ん。以後このコピーは、自分でオンにした場所か、その名前空間が使われている場所でのみオンになります。元のRis... -> ...ん。以後このコピーは、自分でオンにした場所か、そのネームスペースが使われている場所でのみオンになります。元のRis... |
| `studioModuleOwnIdHelp` | cn | K | Matches English; no dropped consequence. Studio vs 工作室 mixing is file-wide, not this key. |  |
| `studioModuleOwnIdHelp` | zh-Hant | A | Uses 命名空間 while the field label and module namespace strings use Namespace; align the term. | ...維持不變。此後，此副本僅在您手動開啟的位置或使用其命名空間的位置處於開啟狀態。為原版 RisuAI 匯出的備... -> ...維持不變。此後，此副本僅在您手動開啟的位置或使用其 Namespace 的位置處於開啟狀態。為原版 RisuAI 匯出的備... |
| `studioModuleOwnIdHelp` | de | R | Du ('einschaltest') matches neighbouring Studio module strings (Gib ihr, Versuche es); du block, not converted. Meaning matches English. |  |
| `studioModuleOwnIdHelp` | es | A | Inconsistent term: 'espacio de nombres' here while the field label and siblings use 'namespace'. | ...ctives o donde se use su espacio de nombres. Una copia de seguridad ... -> ...ctives o donde se use su namespace. Una copia de seguridad ... |
| `studioModuleOwnIdHelp` | vi | A | Inconsistent term: 'không gian tên' here, but namespace label and neighbouring strings use 'namespace'. | ... nơi bạn tự bật hoặc nơi không gian tên của nó được sử dụng. Bản... -> ... nơi bạn tự bật hoặc nơi namespace của nó được sử dụng. Bản... |
| `studioModuleSharedIdCopy` | ko | K | Matches English, remedy kept. |  |
| `studioModuleSharedIdCopy` | ja | K | Matches English; no extra claim. |  |
| `studioModuleSharedIdCopy` | cn | K | Matches English meaning and remedy. |  |
| `studioModuleSharedIdCopy` | zh-Hant | K | Matches English; faithful including the may-or-may-not-be-used caveat. |  |
| `studioModuleSharedIdCopy` | de | R | Du imperative ('Gib ihr') matches neighbouring Studio module strings; du block, not converted. Meaning matches English. |  |
| `studioModuleSharedIdCopy` | es | K | Matches English; tú imperative consistent. |  |
| `studioModuleSharedIdCopy` | vi | K | Matches English, no unguaranteed claim. |  |
| `studioOpenInNamed` | ko | K | Uses 스튜디오, same as studioOpenIn and studioTitle. |  |
| `studioOpenInNamed` | ja | K | Matches English; same string for label and tooltip is fine. |  |
| `studioOpenInNamed` | cn | K | Matches studioOpenIn and studioTitle term 工作室. |  |
| `studioOpenInNamed` | zh-Hant | K | Matches studioOpenIn and studioTitle (工作室). |  |
| `studioOpenInNamed` | de | K | Matches English. |  |
| `studioOpenInNamed` | es | K | Matches studioOpenIn and studioTitle 'Estudio'. |  |
| `studioOpenInNamed` | vi | K | Matches English; Studio kept as product name. |  |
| `studioOwnerOtherModules` | ko | K | Matches English group header. |  |
| `studioOwnerOtherModules` | ja | K | Matches English group header. |  |
| `studioOwnerOtherModules` | cn | K | Matches English; 模块 matches studioOwnerModules. |  |
| `studioOwnerOtherModules` | zh-Hant | K | Matches English and sibling studioOwnerModules. |  |
| `studioOwnerOtherModules` | de | K | Matches English. |  |
| `studioOwnerOtherModules` | es | K | Matches English and sibling group header. |  |
| `studioOwnerOtherModules` | vi | K | Matches English and sibling Mô-đun header. |  |
| `studioOwnerOtherPresets` | ko | K | Matches English group header. |  |
| `studioOwnerOtherPresets` | ja | K | Matches English group header. |  |
| `studioOwnerOtherPresets` | cn | K | Matches English; 预设 matches studioOwnerPresets. |  |
| `studioOwnerOtherPresets` | zh-Hant | K | Uses 預設集, matching studioOwnerPresets. |  |
| `studioOwnerOtherPresets` | de | K | Matches English; uses dominant term Voreinstellungen. |  |
| `studioOwnerOtherPresets` | es | K | 'presets' matches studioOwnerPresets. |  |
| `studioOwnerOtherPresets` | vi | K | Uses 'Cài đặt trước', matching the studioOwnerPresets label. |  |
| `studioPickBadType` | ko | K | Matches English; register mixed across ko studio strings. |  |
| `studioPickBadType` | ja | K | Matches English. |  |
| `studioPickBadType` | cn | K | Matches English; ext list preserved. |  |
| `studioPickBadType` | zh-Hant | K | Matches English; short toast sub line. |  |
| `studioPickBadType` | de | K | Matches English. |  |
| `studioPickBadType` | es | K | Matches English; 'no compatible' is the standard term. |  |
| `studioPickBadType` | vi | K | Matches English. |  |
| `studioPickResult` | ko | K | Both branches match English; 가져오다 is used across ko for import. |  |
| `studioPickResult` | ja | K | Matches English both branches; counts preserved. |  |
| `studioPickResult` | cn | K | Matches English for m=0 and m>0; no plural needed. |  |
| `studioPickResult` | zh-Hant | K | Matches English for both branches; 新增/匯入 consistent. |  |
| `studioPickResult` | de | A | Plural/grammar: m=1 gives ungrammatical '1 konnten'; a single retry failure occurs. Verb now agrees with m; meaning kept. | (n, m) => (m === 0 ? (n === 1 ? 'Eine Datei hinzugefügt' : &#96;${n} Dateien hinzugefügt&#96;) : &#96;${n} hinzugefügt, ${m} konnten nicht importiert werden&... -> (n: number, m: number) => (m === 0 ? (n === 1 ? 'Eine Datei hinzugefügt' : &#96;${n} Dateien hinzugefügt&#96;) : &#96;${n} hinzugefügt, ${m} ${m === 1 ? 'konnte' : 'konn...... |
| `studioPickResult` | es | A | Plural form: with m>0 'Se añadieron ${n}' is wrong for n=1 and the count of m ('1 no se pudieron') too; use label form. | (n, m) => (m === 0 ? (n === 1 ? 'Se añadió 1 archivo' : &#96;Se añadieron ${n} archivos&#96;) : &#96;Se añadieron ${n}, ${m} no se pudieron importar&#96;) -> (n: number, m: number) => (m === 0 ? (n === 1 ? 'Se añadió 1 archivo' : &#96;Se añadieron ${n} archivos&#96;) : &#96;Añadidos: ${n}; no se pudieron importar: ${m}&#96;) |
| `studioPickResult` | vi | K | Matches English; no plural in Vietnamese, count forms correct. |  |
| `studioPluginRetired` | ko | K | Short tag matching English. |  |
| `studioPluginRetired` | ja | K | Short chip matching English. |  |
| `studioPluginRetired` | cn | K | Short tag matching English; 已停用 acceptable for retired execution. |  |
| `studioPluginRetired` | zh-Hant | K | Short tag matching English; 已停用 acceptable for retired. |  |
| `studioPluginRetired` | de | K | Matches English; short tag. |  |
| `studioPluginRetired` | es | K | Short chip label matching English. |  |
| `studioPluginRetired` | vi | K | Matches English tag meaning. |  |
| `studioPngNote` | ko | K | Matches English; uses maintainer term 임포트. |  |
| `studioPngNote` | ja | K | Matches English; no plural needed in Japanese. |  |
| `studioPngNote` | cn | K | Matches English; imported count preserved. |  |
| `studioPngNote` | zh-Hant | K | Matches English; 匯入 consistent. |  |
| `studioPngNote` | de | K | Matches English plural. |  |
| `studioPngNote` | es | K | Matches English; singular/plural correct. |  |
| `studioPngNote` | vi | K | Matches English; nhập is the local import term. |  |
| `studioPortraitAddNote` | ko | A | English changed; the clause about the previous main photo is dropped. Keeps the existing 요 register. | 새 사진이 메인 사진이 되고, 이전 메인 사진은 다른 사진으로 남아요 -> 새 사진이 메인 사진이 돼요 |
| `studioPortraitAddNote` | ja | A | English changed: drop the previous-main clause; new text matches new English, keeps polite ます register. | 新しい写真がメインになり、これまでのメイン写真は別の写真として残ります -> 新しい写真がメインになります |
| `studioPortraitAddNote` | cn | A | English changed; drop the clause about the previous main photo to match the new English. | 新照片会成为主照片；原来的主照片会保留为其他照片 -> 新照片会成为主照片 |
| `studioPortraitAddNote` | zh-Hant | A | English changed; the text must drop the previous-main clause to match the new English. | 新照片會成為主照片；原本的主照片會保留為其他照片 -> 新照片會成為主照片 |
| `studioPortraitAddNote` | de | A | English changed: previous-main clause removed; locale must say only that the new photo becomes the main one. No pronoun, so register neutra... | Das neue Foto wird zum Hauptfoto; das bisherige Hauptfoto bleibt als weiteres Foto erhalten -> Das neue Foto wird zum Hauptfoto |
| `studioPortraitAddNote` | es | A | English changed: drop the clause about the previous main photo, which cannot apply when no main photo exists. | La nueva foto pasa a ser la principal; la principal anterior se conserva como otra foto -> La nueva foto pasa a ser la principal |
| `studioPortraitAddNote` | vi | A | English changed: new text drops the previous-main clause; vi must match the new English. | Ảnh mới sẽ trở thành ảnh chính; ảnh chính trước đó vẫn được giữ lại như một ảnh khác -> Ảnh mới sẽ trở thành ảnh chính |
| `studioPortraitFileGone` | ko | K | Matches English. |  |
| `studioPortraitFileGone` | ja | K | Matches English. |  |
| `studioPortraitFileGone` | cn | K | Matches English; step dropped outcome kept. |  |
| `studioPortraitFileGone` | zh-Hant | K | Matches English and states the dropped step. |  |
| `studioPortraitFileGone` | de | K | Matches English. |  |
| `studioPortraitFileGone` | es | K | Matches English; states dropped step. |  |
| `studioPortraitFileGone` | vi | K | Matches English. |  |
| `studioPresetAutoSuggestCleanModels` | ko | K | Matches English; product names preserved. |  |
| `studioPresetAutoSuggestCleanModels` | ja | K | Matches English condition. |  |
| `studioPresetAutoSuggestCleanModels` | cn | K | Matches English; product names untouched. |  |
| `studioPresetAutoSuggestCleanModels` | zh-Hant | K | Matches English; 預設集 and 輔助模型 consistent. |  |
| `studioPresetAutoSuggestCleanModels` | de | K | Matches English; term Voreinstellung consistent. |  |
| `studioPresetAutoSuggestCleanModels` | es | K | Matches English; terms consistent. |  |
| `studioPresetAutoSuggestCleanModels` | vi | K | Matches English; mô hình phụ is correct for auxiliary AI model. |  |
| `studioPresetDragHandle` | ko | K | Matches English aria label. |  |
| `studioPresetDragHandle` | ja | K | Accessible name matching English. |  |
| `studioPresetDragHandle` | cn | K | Matches English; fine as aria-label. |  |
| `studioPresetDragHandle` | zh-Hant | K | Effective aria-label matching English. |  |
| `studioPresetDragHandle` | de | K | Matches English; short accessible name. |  |
| `studioPresetDragHandle` | es | K | Effective aria-label, tú register consistent. |  |
| `studioPresetDragHandle` | vi | K | Matches English; effective aria label. |  |
| `studioPresetFolderMenu` | ko | K | Matches English aria label. |  |
| `studioPresetFolderMenu` | ja | K | Matches English. |  |
| `studioPresetFolderMenu` | cn | K | Matches English; 文件夹 standard. |  |
| `studioPresetFolderMenu` | zh-Hant | K | Matches English; 資料夾 consistent. |  |
| `studioPresetFolderMenu` | de | K | Matches English. |  |
| `studioPresetFolderMenu` | es | K | Effective aria-label matching English. |  |
| `studioPresetFolderMenu` | vi | K | Matches English. |  |
| `studioPresetNotInChat` | ko | K | Matches English meaning. |  |
| `studioPresetNotInChat` | ja | K | Matches English; consequence preserved. |  |
| `studioPresetNotInChat` | cn | K | Matches English; consequence kept. |  |
| `studioPresetNotInChat` | zh-Hant | K | Matches English; keeps the switch condition. |  |
| `studioPresetNotInChat` | de | R | du (wechselst) but Studio block is du throughout (studioBannerFailed 'Lade'); whole-block register decision, not converted per rules. |  |
| `studioPresetNotInChat` | es | K | Matches English; no extra claim. |  |
| `studioPresetNotInChat` | vi | K | Matches English; uses the 'cài đặt trước' label. |  |
| `studioPresetOobaForeign` | ko | K | Matches English, replace consequence kept. |  |
| `studioPresetOobaForeign` | ja | K | Matches English including overwrite consequence. |  |
| `studioPresetOobaForeign` | cn | K | Matches English; replace consequence kept. |  |
| `studioPresetOobaForeign` | zh-Hant | A | Object term 預設 shortened; the locale uses 預設集 everywhere (studioOwnerPresets, 預設集 labels). | (value) => &#96;此預設中的值為 ${value}，此控制項無法顯示。變更此設定會取代它。&#96; -> (value: string) => &#96;此預設集中的值為 ${value}，此控制項無法顯示。變更此設定會取代它。&#96; |
| `studioPresetOobaForeign` | de | A | Inconsistent term: same screen and the label use Voreinstellung (dominant in studio keys), this string says Preset. | (value) => &#96;Dieses Preset enthält ${value}, was di... -> (value: string) => &#96;Diese Voreinstellung enthält ${value}, was di... |
| `studioPresetOobaForeign` | es | K | Matches English including overwrite consequence. |  |
| `studioPresetOobaForeign` | vi | A | Inconsistent term for the preset object: label and sibling studioPresetNotSet use 'cài đặt trước', this uses 'Preset'. | (value) => &#96;Preset này chứa ${value}, điều ... -> (value: string) => &#96;Cài đặt trước này chứa ${value}, điều ... |
| `studioPresetOobaInherited` | ko | K | Matches English incl. first-edit consequence. |  |
| `studioPresetOobaInherited` | ja | K | Matches English. |  |
| `studioPresetOobaInherited` | cn | K | Matches English; save-all consequence kept. |  |
| `studioPresetOobaInherited` | zh-Hant | A | Object term 預設 shortened; locale uses 預設集 consistently. | 此預設中未設定。顯示的是目前的值；首次編輯時會將它們全部儲存到此預設。 -> 此預設集中未設定。顯示的是目前的值；首次編輯時會將它們全部儲存到此預設集。 |
| `studioPresetOobaInherited` | de | A | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. | In diesem Preset nicht gesetzt. Zeigt die aktuellen Werte; die erste Änderung speichert alle davon in diesem Preset. -> In dieser Voreinstellung nicht gesetzt. Zeigt die aktuellen Werte; die erste Änderung speichert alle davon in dieser Voreinstellung. |
| `studioPresetOobaInherited` | es | K | Matches English. |  |
| `studioPresetOobaInherited` | vi | A | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. | Chưa đặt trong preset này. Hiển thị các giá trị hiện tại; lần chỉnh sửa đầu tiên sẽ lưu tất cả vào preset này. -> Chưa đặt trong cài đặt trước này. Hiển thị các giá trị hiện tại; lần chỉnh sửa đầu tiên sẽ lưu tất cả vào cài đặt trước này. |
| `studioPresetOobaLeafNotSet` | ko | K | Matches English. |  |
| `studioPresetOobaLeafNotSet` | ja | K | Matches English. |  |
| `studioPresetOobaLeafNotSet` | cn | K | Matches English. |  |
| `studioPresetOobaLeafNotSet` | zh-Hant | A | Object term 預設 shortened; locale uses 預設集 consistently. | 此預設中未設定。切換到它會讓請求省略此設定。 -> 此預設集中未設定。切換到它會讓請求省略此設定。 |
| `studioPresetOobaLeafNotSet` | de | A | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. | In diesem Preset nicht gesetzt. Beim Wechsel dazu lässt die Anfrage diese Einstellung weg. -> In dieser Voreinstellung nicht gesetzt. Beim Wechsel dazu lässt die Anfrage diese Einstellung weg. |
| `studioPresetOobaLeafNotSet` | es | K | Matches English. |  |
| `studioPresetOobaLeafNotSet` | vi | A | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. | Chưa đặt trong preset này. Chuyển sang mục này sẽ khiến yêu cầu bỏ qua thiết lập này. -> Chưa đặt trong cài đặt trước này. Chuyển sang mục này sẽ khiến yêu cầu bỏ qua thiết lập này. |
| `studioPresetOobaUnsaved` | ko | K | Matches English. |  |
| `studioPresetOobaUnsaved` | ja | K | Matches English. |  |
| `studioPresetOobaUnsaved` | cn | K | Matches English. |  |
| `studioPresetOobaUnsaved` | zh-Hant | A | Object term 預設 shortened; locale uses 預設集 consistently. | 此預設中未儲存，因此請求會省略它。控制項顯示的是首次變更時的起始預設值。 -> 此預設集中未儲存，因此請求會省略它。控制項顯示的是首次變更時的起始預設值。 |
| `studioPresetOobaUnsaved` | de | A | Inconsistent term: Preset versus Voreinstellung used by the label and neighbors on this screen. | In diesem Preset nicht gespeichert, daher... -> In dieser Voreinstellung nicht gespeichert, daher... |
| `studioPresetOobaUnsaved` | es | K | Matches English. |  |
| `studioPresetOobaUnsaved` | vi | A | Inconsistent term: 'preset' vs the 'Cài đặt trước' label and sibling studioPresetNotSet. | Không được lưu trong preset này nên yêu cầu bỏ qua n... -> Không được lưu trong cài đặt trước này nên yêu cầu bỏ qua n... |
| `studioPresetRestored` | ko | K | Matches English. |  |
| `studioPresetRestored` | ja | K | Matches English. |  |
| `studioPresetRestored` | cn | K | Matches English; short status. |  |
| `studioPresetRestored` | zh-Hant | K | Matches English; 還原點 consistent. |  |
| `studioPresetRestored` | de | K | Matches English. |  |
| `studioPresetRestored` | es | K | Matches English; 'punto de restauración' standard. |  |
| `studioPresetRestored` | vi | K | Matches English; khôi phục and điểm khôi phục are consistent. |  |
| `studioPresetRowMenu` | ko | K | Matches English aria label. |  |
| `studioPresetRowMenu` | ja | K | Matches English accessible name. |  |
| `studioPresetRowMenu` | cn | K | Matches English; aria label. |  |
| `studioPresetRowMenu` | zh-Hant | K | Effective aria-label matching English. |  |
| `studioPresetRowMenu` | de | K | Matches English. |  |
| `studioPresetRowMenu` | es | K | Effective aria-label. |  |
| `studioPresetRowMenu` | vi | K | Matches English. |  |
| `studioPresetSchemaInvalid` | ko | K | Matches English incl. failure consequence. |  |
| `studioPresetSchemaInvalid` | ja | K | Matches English including failure consequence. |  |
| `studioPresetSchemaInvalid` | cn | K | Matches English; save-as-is and failure consequence kept. |  |
| `studioPresetSchemaInvalid` | zh-Hant | K | Keeps saved-as-is and request-failure consequences; 結構描述 matches other schema keys. |  |
| `studioPresetSchemaInvalid` | de | K | Matches English incl. consequence that requests fail. |  |
| `studioPresetSchemaInvalid` | es | K | Matches English incl. saved-as-is and failure consequence. |  |
| `studioPresetSchemaInvalid` | vi | K | Matches English, keeps saved-as-is and failure consequence. |  |
| `studioPresetSchemaMacros` | ko | K | Matches English. |  |
| `studioPresetSchemaMacros` | ja | K | Matches English. |  |
| `studioPresetSchemaMacros` | cn | K | Matches English. |  |
| `studioPresetSchemaMacros` | zh-Hant | K | Matches English. |  |
| `studioPresetSchemaMacros` | de | K | Matches English. |  |
| `studioPresetSchemaMacros` | es | K | Matches English. |  |
| `studioPresetSchemaMacros` | vi | K | Matches English. |  |
| `studioPresetTemplateItemFallback` | ko | K | Matches English. |  |
| `studioPresetTemplateItemFallback` | ja | K | Matches English. |  |
| `studioPresetTemplateItemFallback` | cn | K | Matches English; position number kept. |  |
| `studioPresetTemplateItemFallback` | zh-Hant | K | Matches English. |  |
| `studioPresetTemplateItemFallback` | de | K | Matches English. |  |
| `studioPresetTemplateItemFallback` | es | K | Short label matching English. |  |
| `studioPresetTemplateItemFallback` | vi | K | Matches English. |  |
| `studioPresetTemplateMoveDownItem` | ko | K | Matches English aria label. |  |
| `studioPresetTemplateMoveDownItem` | ja | K | Matches English accessible name. |  |
| `studioPresetTemplateMoveDownItem` | cn | K | Short aria label matching English. |  |
| `studioPresetTemplateMoveDownItem` | zh-Hant | K | Effective aria-label matching English. |  |
| `studioPresetTemplateMoveDownItem` | de | K | Matches English; clear aria label. |  |
| `studioPresetTemplateMoveDownItem` | es | K | Effective aria-label, matches English. |  |
| `studioPresetTemplateMoveDownItem` | vi | K | Matches English; effective aria label. |  |
| `studioPresetTemplateMoveUpItem` | ko | K | Matches English aria label. |  |
| `studioPresetTemplateMoveUpItem` | ja | K | Matches English accessible name. |  |
| `studioPresetTemplateMoveUpItem` | cn | K | Short aria label matching English. |  |
| `studioPresetTemplateMoveUpItem` | zh-Hant | K | Effective aria-label matching English. |  |
| `studioPresetTemplateMoveUpItem` | de | K | Matches English; clear aria label. |  |
| `studioPresetTemplateMoveUpItem` | es | K | Effective aria-label, matches English. |  |
| `studioPresetTemplateMoveUpItem` | vi | K | Matches English; effective aria label. |  |
| `studioPresetTemplateMoved` | ko | K | Matches English; position and total preserved. |  |
| `studioPresetTemplateMoved` | ja | K | Matches English announcement. |  |
| `studioPresetTemplateMoved` | cn | K | Matches English; n and total both kept. |  |
| `studioPresetTemplateMoved` | zh-Hant | K | Matches English; both placeholders kept. |  |
| `studioPresetTemplateMoved` | de | K | Matches English. |  |
| `studioPresetTemplateMoved` | es | K | Matches English; both interpolations kept. |  |
| `studioPresetTemplateMoved` | vi | K | Matches English; 'vị trí n trên total' is acceptable. |  |
| `studioPresetTemplateTokensModel` | ko | K | Matches English, short chip text, no unguaranteed claim. |  |
| `studioPresetTemplateTokensModel` | ja | K | Matches English; short chip text, no unguaranteed claim. |  |
| `studioPresetTemplateTokensModel` | cn | K | Matches English; no unguaranteed claim. |  |
| `studioPresetTemplateTokensModel` | zh-Hant | K | Matches English; short chip text, interpolation intact. |  |
| `studioPresetTemplateTokensModel` | de | K | Matches English, interpolation intact, no unguaranteed claim. |  |
| `studioPresetTemplateTokensModel` | es | K | Matches English, interpolation intact, natural Spanish. |  |
| `studioPresetTemplateTokensModel` | vi | K | Matches English; 'Được tính bằng' is natural and carries the model name. |  |
| `studioPresetTogglesRow` | ko | K | Language-neutral name and count format; identical in all locales. |  |
| `studioPresetTogglesRow` | ja | K | Language-neutral name plus count format identical to English. |  |
| `studioPresetTogglesRow` | cn | K | Language-neutral format identical to English. |  |
| `studioPresetTogglesRow` | zh-Hant | K | Format-only string identical to English; no wording to localize. |  |
| `studioPresetTogglesRow` | de | K | Language-neutral name · count format, identical to English. |  |
| `studioPresetTogglesRow` | es | K | Language-neutral name and count format identical to English. |  |
| `studioPresetTogglesRow` | vi | K | Language-neutral format identical to English; interpolations intact. |  |
| `studioPresetUnknownValue` | ko | K | Matches English; 알 수 없음 is the plain term and the raw value is kept. |  |
| `studioPresetUnknownValue` | ja | K | Matches English, uses fullwidth parentheses like neighbouring ja strings, no cause claimed. |  |
| `studioPresetUnknownValue` | cn | K | Matches English; '未知' is effective for an unrecognized stored value. |  |
| `studioPresetUnknownValue` | zh-Hant | K | Matches English; full-width parentheses consistent with other zh-Hant suffix labels. |  |
| `studioPresetUnknownValue` | de | K | Matches English; 'unbekannt' conventional, interpolation intact. |  |
| `studioPresetUnknownValue` | es | K | Matches English; 'desconocido' is accurate for an unrecognized stored value. |  |
| `studioPresetUnknownValue` | vi | K | 'không rõ' matches 'unknown'; makes no cause claim; fits option and inline spans. |  |
| `studioPresetUsesTemplate` | ko | K | Matches English; 아요 register matches neighbouring studioPreset* status lines. |  |
| `studioPresetUsesTemplate` | ja | K | Faithful to English; states the four unused fields and nothing more. |  |
| `studioPresetUsesTemplate` | cn | K | Faithful to English; terms 预设/越狱 consistent with locale. |  |
| `studioPresetUsesTemplate` | zh-Hant | K | Matches English; terms 越獄提示詞/全域備註/預設 consistent with file. |  |
| `studioPresetUsesTemplate` | de | K | Faithful to English; 'Voreinstellung' matches the Studio preset term. |  |
| `studioPresetUsesTemplate` | es | K | Matches English meaning; uses 'preset' like neighbouring Studio strings; no unguaranteed claim. |  |
| `studioPresetUsesTemplate` | vi | K | Matches English and uses 'Cài đặt trước', the term of neighbouring Studio preset strings. |  |
| `studioRegexFlagsKept` | ko | K | Matches English; interpolation intact; note states tokens are retained, as the caller guarantees. |  |
| `studioRegexFlagsKept` | ja | K | Matches English meaning; concise note, interpolation intact. |  |
| `studioRegexFlagsKept` | cn | K | Matches English; interpolation intact. |  |
| `studioRegexFlagsKept` | zh-Hant | K | Matches English; interpolation kept, no extra claim. |  |
| `studioRegexFlagsKept` | de | K | Matches English meaning, interpolation intact. |  |
| `studioRegexFlagsKept` | es | K | Matches English; accurate for tokens left in the stored flag. |  |
| `studioRegexFlagsKept` | vi | K | Faithful to English; states only that tokens remain stored. |  |
| `studioRegexImportBadEntry` | ko | K | Faithful to English; Korean needs no singular branch and the first-entry clause stays correct for n=1. |  |
| `studioRegexImportBadEntry` | ja | K | Matches English incl. first-bad-entry position; Japanese needs no singular branch. |  |
| `studioRegexImportBadEntry` | cn | K | Matches English meaning; Chinese has no plural so single branch is correct; reason clause preserved. |  |
| `studioRegexImportBadEntry` | zh-Hant | K | Matches English meaning; no plural needed in Chinese; half-width punctuation matches this Studio block's convention. Term 正規表示式 vs 正規表達式 va... |  |
| `studioRegexImportBadEntry` | de | K | Matches English, both n branches and interpolations intact. |  |
| `studioRegexImportBadEntry` | es | K | Singular and plural branches match English; interpolations intact. |  |
| `studioRegexImportBadEntry` | vi | K | Matches English singular/plural branches and all interpolations; consistent 'mục regex' term. |  |
| `studioRegexImported` | ko | K | Matches English count; 가져옴 consistent with sibling studioRegexStepImport. |  |
| `studioRegexImported` | ja | K | Matches English, same wording as the history step label. |  |
| `studioRegexImported` | cn | K | Matches English and the History sibling studioRegexStepImport; no plural needed. |  |
| `studioRegexImported` | zh-Hant | K | Matches English; no plural distinction needed in Chinese. |  |
| `studioRegexImported` | de | K | Correct singular/plural, matches English. |  |
| `studioRegexImported` | es | K | Plural logic correct for 1 and n; matches English. |  |
| `studioRegexImported` | vi | K | Matches English; plural branch present and Vietnamese 'nhập'/'tập lệnh' terms consistent with siblings. |  |
| `studioRegexInvalid` | ko | K | Matches English; engine message appended after colon as designed. |  |
| `studioRegexInvalid` | ja | A | Inconsistent punctuation: halfwidth colon after Japanese, while neighbouring studio ja strings use fullwidth. Interpolation unchanged. | (message) => &#96;このパターンは機能しません:${message}&#96; -> (message: string) => &#96;このパターンは機能しません：${message}&#96; |
| `studioRegexInvalid` | cn | K | Matches English; 此模式无效 consistent with studioRegexInvalidMarker 无效模式. |  |
| `studioRegexInvalid` | zh-Hant | K | Matches English; engine message appended unchanged. |  |
| `studioRegexInvalid` | de | K | Matches English; message appended raw as before. |  |
| `studioRegexInvalid` | es | K | Matches English; message appended raw as intended. |  |
| `studioRegexInvalid` | vi | K | Matches English meaning; engine message appended unchanged. |  |
| `studioRegexListNotEditable` | ko | A | Wrong term for UI object: the adjacent button studioOpenClassic reads 기존 편집기에서 열기, and 기존 편집기 is the dominant ko term for it. | 이 목록에는 스튜디오에서 안전하게 편집할 수 없는 값이 들어 있습니다. 클래식 편집기에서 변경하세요. -> 이 목록에는 스튜디오에서 안전하게 편집할 수 없는 값이 들어 있습니다. 기존 편집기에서 변경하세요. |
| `studioRegexListNotEditable` | ja | A | Wrong term for UI object: adjacent button studioOpenClassic reads 従来のエディタで開く; adopting the overclaim verifier's revise names the visible co... | このリストにはStudioで安全に編集できない値が含まれています。変更するにはクラシックエディタを使ってください。 -> このリストにはStudioで安全に編集できない値が含まれています。変更するには従来のエディタを使ってください。 |
| `studioRegexListNotEditable` | cn | K | Matches English; 请 before imperative remedy is standard register. |  |
| `studioRegexListNotEditable` | zh-Hant | K | Matches English, including remedy; 請 before imperative is standard register. |  |
| `studioRegexListNotEditable` | de | K | Matches English. Du imperative fits the Studio block, which is du throughout; not converted. |  |
| `studioRegexListNotEditable` | es | K | Matches English, tú register consistent with neighbours, remedy kept. |  |
| `studioRegexListNotEditable` | vi | K | Matches English; 'trình chỉnh sửa cổ điển' agrees with studioOpenClassic. |  |
| `studioRegexMoved` | ko | K | Matches English position/total meaning, natural Korean word order. |  |
| `studioRegexMoved` | ja | K | Matches English position and total; fine as an announcement. |  |
| `studioRegexMoved` | cn | K | Matches English; position count preserved for the screen-reader announcement. |  |
| `studioRegexMoved` | zh-Hant | K | Identical to the zh-Hant studioLoreMoved sibling; matches English. |  |
| `studioRegexMoved` | de | K | Matches English, n and total intact. |  |
| `studioRegexMoved` | es | K | Matches English; screen-reader phrase natural. |  |
| `studioRegexMoved` | vi | K | Matches English; 'vị trí n trên total' is idiomatic for a screen-reader announcement. |  |
| `studioRegexPresetNotInChat` | ko | K | Matches English; states only that the preset is inactive and its regex does not run. |  |
| `studioRegexPresetNotInChat` | ja | K | Matches English, claims only that the regex does not run in this chat. |  |
| `studioRegexPresetNotInChat` | cn | K | Matches English; no extra claim. |  |
| `studioRegexPresetNotInChat` | zh-Hant | K | Matches English; states only the guaranteed inactive-preset outcome. |  |
| `studioRegexPresetNotInChat` | de | A | Inconsistent term: all other Studio preset strings use 'Voreinstellung', this one uses 'Preset'. | Dieses Preset ist nicht aktiv, daher wird seine Regex in diesem Chat nicht ausgeführt. -> Diese Voreinstellung ist nicht aktiv, daher wird ihre Regex in diesem Chat nicht ausgeführt. |
| `studioRegexPresetNotInChat` | es | A | Inconsistent term: 'preajuste' here while other Studio es strings (e.g. studioPresetUsesTemplate) use 'preset'. | Este preajuste no está activo, por lo que su regex no se ejecuta en este chat. -> Este preset no está activo, por lo que su regex no se ejecuta en este chat. |
| `studioRegexPresetNotInChat` | vi | A | Inconsistent term: Studio preset strings and owner labels use 'Cài đặt trước', this one uses untranslated 'Preset'. | Preset này chưa được kích hoạt nên regex của nó không chạy trong cuộc trò chuyện này. -> Cài đặt trước này chưa được kích hoạt nên regex của nó không chạy trong cuộc trò chuyện này. |
| `studioRegexRestoreLine` | ko | K | Matches English count; 실행 취소 consistent with studioScriptRestoreLine. |  |
| `studioRegexRestoreLine` | ja | K | Matches English count and meaning; consistent with studioScriptRestoreLine. |  |
| `studioRegexRestoreLine` | cn | K | Matches English; 正则/撤销 consistent with siblings. |  |
| `studioRegexRestoreLine` | zh-Hant | K | Matches English; count form works for all n in Chinese. |  |
| `studioRegexRestoreLine` | de | K | Matches English, plural branches correct. |  |
| `studioRegexRestoreLine` | es | K | Plural branches match English; 'Regex' consistent. |  |
| `studioRegexRestoreLine` | vi | K | Vietnamese has no plural; matches English meaning; count preserved. |  |
| `studioRegexRestoreTaken` | ko | K | Faithful to English, keeps the cause and the refusal. |  |
| `studioRegexRestoreTaken` | ja | K | Faithful refusal with its cause; same cause stated as English. |  |
| `studioRegexRestoreTaken` | cn | K | Matches English refusal; 恢复 consistent with sibling restore strings. |  |
| `studioRegexRestoreTaken` | zh-Hant | K | Matches English refusal and reason; no unguaranteed claim. |  |
| `studioRegexRestoreTaken` | de | K | Faithful to English, states refusal and cause accurately. |  |
| `studioRegexRestoreTaken` | es | K | Matches English refusal and cause; no extra claim. |  |
| `studioRegexRestoreTaken` | vi | K | Faithful to English refusal; states outcome and cause the app knows. |  |
| `studioRegexRowMenu` | ko | K | Matches English aria label; name interpolated and quoted. |  |
| `studioRegexRowMenu` | ja | K | Matches English accessible name with exact interpolation. |  |
| `studioRegexRowMenu` | cn | K | Matches English aria label; same quoting as sibling step strings. |  |
| `studioRegexRowMenu` | zh-Hant | K | Matches English aria label; name interpolated in corner quotes like neighbors. |  |
| `studioRegexRowMenu` | de | K | Matches English, straight quotes and name interpolation intact. |  |
| `studioRegexRowMenu` | es | K | Matches English aria label; straight quotes and name interpolation intact. |  |
| `studioRegexRowMenu` | vi | K | Matches English aria label; name interpolation exact. |  |
| `studioRegexStageOther` | ko | K | Matches English; short option label with raw value. |  |
| `studioRegexStageOther` | ja | K | Matches English; fullwidth colon consistent with locale. |  |
| `studioRegexStageOther` | cn | K | Matches English; raw value preserved. |  |
| `studioRegexStageOther` | zh-Hant | K | Matches English; raw value shown after label. |  |
| `studioRegexStageOther` | de | K | Matches English; short label, interpolation intact. |  |
| `studioRegexStageOther` | es | K | Matches English; short label effective. |  |
| `studioRegexStageOther` | vi | K | Short label matching English; raw value interpolated. |  |
| `studioRegexStepAdd` | ko | K | Identical pattern to maintainer's studioLoreStepAdd; matches English. |  |
| `studioRegexStepAdd` | ja | K | Matches English and sibling studioLoreStepAdd wording; interpolation intact. |  |
| `studioRegexStepAdd` | cn | K | Matches English, interpolation intact, history-label wording fits sibling regex step keys. |  |
| `studioRegexStepAdd` | zh-Hant | K | Matches English, interpolation intact, consistent with sibling Delete/Move steps. |  |
| `studioRegexStepAdd` | de | K | Terse history label matches English meaning, name interpolation intact. |  |
| `studioRegexStepAdd` | es | K | Matches English and sibling studioRegexStepDelete form ('Se eliminó'); interpolation intact. |  |
| `studioRegexStepAdd` | vi | K | Matches English; 'Đã thêm' is a consistent history label, interpolation intact. |  |
| `studioRegexStepDuplicate` | ko | K | Identical pattern to studioLoreStepDuplicate; matches English. |  |
| `studioRegexStepDuplicate` | ja | K | Matches English and sibling studioLoreStepDuplicate wording; interpolation intact. |  |
| `studioRegexStepDuplicate` | cn | K | 复制 is the cn term for duplicate elsewhere (chatShellDuplicate, charDuplicateMenu); matches English. |  |
| `studioRegexStepDuplicate` | zh-Hant | K | 複製 is the usual Chinese term for duplicate and matches cn; name placement intact. |  |
| `studioRegexStepDuplicate` | de | K | Matches English; short history label, interpolation intact. |  |
| `studioRegexStepDuplicate` | es | K | Matches English and sibling history step wording; interpolation intact. |  |
| `studioRegexStepDuplicate` | vi | K | Matches English; 'nhân bản' matches existing duplicate terms in vi.ts. |  |
| `studioRegexStepEdit` | ko | K | Identical to studioLoreStepEdit; field label inserted grammatically (neutral particle usage same as sibling). |  |
| `studioRegexStepEdit` | ja | K | Matches English and studioLoreStepEdit; field label inserted before を works grammatically. |  |
| `studioRegexStepEdit` | cn | K | Matches English; field label insertion reads correctly in 的 construction; interpolations intact. |  |
| `studioRegexStepEdit` | zh-Hant | K | Matches English; field label inserted after 的 reads acceptably with Chinese field names. |  |
| `studioRegexStepEdit` | de | K | Matches English; field then name order works grammatically with localized field labels. |  |
| `studioRegexStepEdit` | es | K | Matches English; field label inserted grammatically enough ('Se cambió X de "name"'), consistent with siblings. |  |
| `studioRegexStepEdit` | vi | K | Matches English; field and name interpolations in correct grammatical order. |  |
| `studioRegexStepImport` | ko | K | Matches studioLoreStepImport style (가져옴); Korean has no plural so single form is correct for 0, 1, 2, 12345. |  |
| `studioRegexStepImport` | ja | K | Japanese has no singular/plural split; ${n}件 is correct for any count; uses the maintainer-consistent インポート term, same as studioRegexImport... |  |
| `studioRegexStepImport` | cn | K | Chinese has no singular/plural distinction; 已导入 ${n} 个脚本 is correct for 0, 1, 2 and 12345. |  |
| `studioRegexStepImport` | zh-Hant | K | Chinese has no plural; count interpolated, 腳本 and 匯入 match locale terms. |  |
| `studioRegexStepImport` | de | K | Correct singular/plural for 0, 1, 2, 12345; 'Skript' matches locale term for regex scripts. |  |
| `studioRegexStepImport` | es | K | Singular/plural branch matches English; 'script' consistent with regexScript term 'Script Regex'. Both forms drop the 'Se' verb but read as... |  |
| `studioRegexStepImport` | vi | K | Matches English; singular/plural branch preserved, 'nhập' and 'tập lệnh' consistent with vi.ts. |  |
| `studioRegexStepMove` | ko | K | Identical to studioLoreStepMove; matches English. |  |
| `studioRegexStepMove` | ja | K | Matches English and sibling studioLoreStepMove wording. |  |
| `studioRegexStepMove` | cn | K | Matches English, consistent with sibling regex step keys. |  |
| `studioRegexStepMove` | zh-Hant | K | Matches English meaning and sibling steps; no unguaranteed claim. |  |
| `studioRegexStepMove` | de | K | Matches English, interpolation intact. |  |
| `studioRegexStepMove` | es | K | Matches English and sibling step wording; interpolation intact. |  |
| `studioRegexStepMove` | vi | K | Matches English; 'Đã chuyển' is natural for moving a list item. |  |
| `studioRegexStepOther` | ko | K | Matches English 'Changed' fallback and sibling history style. |  |
| `studioRegexStepOther` | ja | K | Matches English generic changed fallback; consistent with the other regex step lines. |  |
| `studioRegexStepOther` | cn | K | Matches English generic fallback; same 已更改 verb as the Edit sibling. |  |
| `studioRegexStepOther` | zh-Hant | K | Generic changed label matches English fallback and Edit wording. |  |
| `studioRegexStepOther` | de | K | Matches English fallback label, interpolation intact. |  |
| `studioRegexStepOther` | es | K | Matches English generic changed fallback; consistent with sibling step lines. |  |
| `studioRegexStepOther` | vi | K | Matches English fallback; consistent with sibling step lines. |  |
| `studioRegexTryDirectiveNotRun` | ko | K | Matches English; lists the four directive kinds and says only matches are shown. |  |
| `studioRegexTryDirectiveNotRun` | ja | K | Matches English, including not run and only matches shown. |  |
| `studioRegexTryDirectiveNotRun` | cn | K | Matches English meaning and keeps the 'matches only shown' distinction. |  |
| `studioRegexTryDirectiveNotRun` | zh-Hant | K | Matches English meaning; no unguaranteed claim. |  |
| `studioRegexTryDirectiveNotRun` | de | K | Matches English meaning; pronoun 'Sie' correctly refers to Direktive. |  |
| `studioRegexTryDirectiveNotRun` | es | K | Matches English incl. directive types and 'only matches shown'. |  |
| `studioRegexTryDirectiveNotRun` | vi | K | Matches English, keeps 'not run, only matches shown' distinction. |  |
| `studioRegexTryMatches` | ko | K | Matches English count; Korean needs no plural branch. |  |
| `studioRegexTryMatches` | ja | K | Matches English count; Japanese has no singular form. |  |
| `studioRegexTryMatches` | cn | K | Matches English; consistent with studioRegexTryNoMatch 无匹配. |  |
| `studioRegexTryMatches` | zh-Hant | K | Count form is correct for 1, 2 and large counts in Chinese; consistent with studioRegexTryNoMatch term 符合. |  |
| `studioRegexTryMatches` | de | K | Correct singular/plural, matches English. |  |
| `studioRegexTryMatches` | es | K | Correct singular/plural for 1, 2, 12345. |  |
| `studioRegexTryMatches` | vi | K | Matches English plural branch; 'kết quả khớp' consistent. |  |
| `studioRegexTryStageNeverRuns` | ko | K | Matches English; 시험 aligns with studioRegexTryTitle 시험해 보기. |  |
| `studioRegexTryStageNeverRuns` | ja | K | Matches English meaning and remedy. |  |
| `studioRegexTryStageNeverRuns` | cn | K | Matches English; 试用 acceptable next to 试一试 title. |  |
| `studioRegexTryStageNeverRuns` | zh-Hant | K | Matches English; 請 before imperative remedy is standard. |  |
| `studioRegexTryStageNeverRuns` | de | K | Matches English; du imperative consistent with the du Studio block. |  |
| `studioRegexTryStageNeverRuns` | es | K | Matches English; remedy preserved, tú register consistent. |  |
| `studioRegexTryStageNeverRuns` | vi | K | Matches English meaning and remedy; terms consistent. |  |
| `studioRegexWhyField` | ko | K | Matches English; 이(가) acceptable since field is a localized noun of varying final sound. |  |
| `studioRegexWhyField` | ja | K | Matches English clause; fits after studioRegexUnreadable prefix. |  |
| `studioRegexWhyField` | cn | K | Matches English; clause fits the 无法读取的条目 prefix. |  |
| `studioRegexWhyField` | zh-Hant | K | Matches English; field name is prepended as localized by caller, clause composes in Chinese. |  |
| `studioRegexWhyField` | de | K | Matches English, field interpolation intact. |  |
| `studioRegexWhyField` | es | K | Matches English clause; field is a localized noun. |  |
| `studioRegexWhyField` | vi | K | Matches English; field interpolation preserved. |  |
| `studioRestoreBody` | ko | K | Faithful to English; English wording issue noted but locale pair matches current source. |  |
| `studioRestoreBody` | ja | K | Faithful to English as it stands; English wording issue noted for integrator. |  |
| `studioRestoreBody` | cn | K | Faithful to English; 您 matches other Studio restore/ask strings; 还原点 term consistent with title. |  |
| `studioRestoreBody` | zh-Hant | A | Inconsistent term: sibling title, confirm and ChatNote in the same dialog use 還原; 恢復 is the outlier. English weakness is not locale-depende... | 這些值將恢復為您上次造訪時第一次編輯之前的狀態。 -> 這些值將還原為您上次造訪時第一次編輯之前的狀態。 |
| `studioRestoreBody` | de | K | Faithful to English; the ambiguity lies in the English source, so no divergent locale edit. |  |
| `studioRestoreBody` | es | K | Faithful to English as it stands; defect is in the source. |  |
| `studioRestoreBody` | vi | K | Faithful to English as it stands; English issue reported separately. |  |
| `studioRestoreChatNote` | ko | K | Matches English; first message term 첫 메시지 preserved. |  |
| `studioRestoreChatNote` | ja | K | Faithful to English; uses 最初のメッセージ for first message. English vagueness noted. |  |
| `studioRestoreChatNote` | cn | K | Faithful to English; 初始消息 matches cn first-message term elsewhere. |  |
| `studioRestoreChatNote` | zh-Hant | K | Faithful to English; 開局訊息 matches file term for first message. |  |
| `studioRestoreChatNote` | de | K | Faithful to English; vagueness is in the English source. |  |
| `studioRestoreChatNote` | es | K | Faithful to English as it stands; defect is in the source. |  |
| `studioRestoreChatNote` | vi | K | Faithful to English as it stands; English vagueness reported separately. |  |
| `studioScriptRestoreLine` | ko | K | Matches English count; consistent with regex restore line. |  |
| `studioScriptRestoreLine` | ja | K | Matches English count and meaning; same pattern as regex line. |  |
| `studioScriptRestoreLine` | cn | K | Matches English and regex sibling; no plural needed. |  |
| `studioScriptRestoreLine` | zh-Hant | K | Matches English; parallel with studioRegexRestoreLine. |  |
| `studioScriptRestoreLine` | de | K | Matches English, plural branches correct. |  |
| `studioScriptRestoreLine` | es | K | Plural branches match English; 'Scripts' term consistent. |  |
| `studioScriptRestoreLine` | vi | K | Matches English; no plural needed; count preserved. |  |
| `studioScriptRestoreModeDiffers` | ko | K | Faithful refusal text; 스크립트 유형 matches sibling studioScriptsModeWouldChange. |  |
| `studioScriptRestoreModeDiffers` | ja | K | Matches English refusal and cause. |  |
| `studioScriptRestoreModeDiffers` | cn | K | Matches English refusal; 触发器/脚本类型 consistent. |  |
| `studioScriptRestoreModeDiffers` | zh-Hant | K | Matches English refusal and cause. |  |
| `studioScriptRestoreModeDiffers` | de | K | Matches English; refusal stated accurately. |  |
| `studioScriptRestoreModeDiffers` | es | K | Matches English refusal and cause; 'activadores' consistent with Studio es. |  |
| `studioScriptRestoreModeDiffers` | vi | K | Matches English refusal; keeps 'trigger' and 'loại tập lệnh' terms. |  |
| `studioScriptRevertMixed` | ko | K | Matches English, keeps the refusal reason and the remedy. |  |
| `studioScriptRevertMixed` | ja | K | Matches English cause and remedy; consequence kept. |  |
| `studioScriptRevertMixed` | cn | K | Matches English including the one-at-a-time remedy; 资源 matches regex sibling. |  |
| `studioScriptRevertMixed` | zh-Hant | K | Matches English, including cause and remedy. |  |
| `studioScriptRevertMixed` | de | K | Matches English incl. remedy; du imperative consistent with sibling Studio strings, not converted. |  |
| `studioScriptRevertMixed` | es | K | Matches English, keeps cause and remedy. |  |
| `studioScriptRevertMixed` | vi | K | Matches English, retains the refused-in-one-go and step-by-step remedy. |  |
| `studioScriptStep.Add` | ko | K | Matches English; same wording as studioRegexStepAdd. |  |
| `studioScriptStep.Add` | ja | K | Matches English; consistent past-tense history label. |  |
| `studioScriptStep.Add` | cn | K | Matches English; same form as regex step sibling. |  |
| `studioScriptStep.Add` | zh-Hant | K | Matches English; corner quotes consistent with siblings. |  |
| `studioScriptStep.Add` | de | K | Matches English, quotes and name intact. |  |
| `studioScriptStep.Add` | es | K | Matches English history label. |  |
| `studioScriptStep.Add` | vi | K | Matches English history label; name interpolation exact. |  |
| `studioScriptStep.Conditions` | ko | K | Matches English; 조건 is the established term. |  |
| `studioScriptStep.Conditions` | ja | K | Matches English history label. |  |
| `studioScriptStep.Conditions` | cn | K | Matches English; consistent with sibling step labels. |  |
| `studioScriptStep.Conditions` | zh-Hant | K | Matches English. |  |
| `studioScriptStep.Conditions` | de | K | Matches English, interpolation intact. |  |
| `studioScriptStep.Conditions` | es | K | Matches English history label. |  |
| `studioScriptStep.Conditions` | vi | K | Matches English history label. |  |
| `studioScriptStep.Duplicate` | ko | K | Matches current English (Pasted); English key/wording mismatch is not a ko defect. |  |
| `studioScriptStep.Duplicate` | ja | K | Matches English as it stands (Pasted); the English/key mismatch is for the integrator. |  |
| `studioScriptStep.Duplicate` | cn | K | cn faithfully matches English 'Pasted'; the key/wording mismatch is an English issue. |  |
| `studioScriptStep.Duplicate` | zh-Hant | K | Faithful to English 'Pasted'; mismatch with key is an English-source issue. |  |
| `studioScriptStep.Duplicate` | de | K | Locale matches English 'Pasted'; the key/wording mismatch is an English issue. |  |
| `studioScriptStep.Duplicate` | es | K | Faithful to English ('Pasted'); plural correct. Key/wording mismatch is in the source. |  |
| `studioScriptStep.Duplicate` | vi | K | Matches English 'Pasted'; English/key mismatch reported as enDefect. |  |
| `studioScriptStep.Effects` | ko | K | Matches English; fallback overclaim originates in the English source. |  |
| `studioScriptStep.Effects` | ja | K | Matches English as it stands; overclaim is an English-source issue. |  |
| `studioScriptStep.Effects` | cn | K | Matches English; the overclaim sits in the English source and its fallback use. |  |
| `studioScriptStep.Effects` | zh-Hant | K | Faithful to English; overclaim is in the source. |  |
| `studioScriptStep.Effects` | de | K | Matches English; overclaim on fallback is in the English source. |  |
| `studioScriptStep.Effects` | es | K | Faithful to English; overclaim is in the source fallback. |  |
| `studioScriptStep.Effects` | vi | K | Matches English; English fallback overclaim reported separately. |  |
| `studioScriptStep.Import` | ko | K | Matches English count; 가져옴 consistent with regex import step. |  |
| `studioScriptStep.Import` | ja | K | Matches English; uses locale term インポート. |  |
| `studioScriptStep.Import` | cn | K | Matches English; consistent with regex import wording. |  |
| `studioScriptStep.Import` | zh-Hant | K | Matches English; count form works for all n. |  |
| `studioScriptStep.Import` | de | K | Correct plural branches, matches English. |  |
| `studioScriptStep.Import` | es | K | Plural branches match English. |  |
| `studioScriptStep.Import` | vi | K | Matches English; Vietnamese needs no plural branch. |  |
| `studioScriptStep.Lua` | ko | K | Matches English, concise. |  |
| `studioScriptStep.Lua` | ja | K | Matches English history label. |  |
| `studioScriptStep.Lua` | cn | K | Matches English; Lua name preserved. |  |
| `studioScriptStep.Lua` | zh-Hant | K | Matches English. |  |
| `studioScriptStep.Lua` | de | K | Matches English; no interpolation. |  |
| `studioScriptStep.Lua` | es | K | Matches English; 'script Lua' consistent with studioScriptLua. |  |
| `studioScriptStep.Lua` | vi | K | Matches English history label. |  |
| `studioScriptStep.Move` | ko | K | Matches English; same wording as studioRegexStepMove. |  |
| `studioScriptStep.Move` | ja | K | Matches English history label. |  |
| `studioScriptStep.Move` | cn | K | Matches English; same form as regex step sibling. |  |
| `studioScriptStep.Move` | zh-Hant | K | Matches English. |  |
| `studioScriptStep.Move` | de | K | Matches English, interpolation intact. |  |
| `studioScriptStep.Move` | es | K | Matches English history label. |  |
| `studioScriptStep.Move` | vi | K | Matches English; same wording as regex Move sibling. |  |
| `studioScriptStep.Rename` | ko | K | Matches English; (으)로 handles any name ending. |  |
| `studioScriptStep.Rename` | ja | K | Matches English history label. |  |
| `studioScriptStep.Rename` | cn | K | Matches English; name interpolation intact. |  |
| `studioScriptStep.Rename` | zh-Hant | K | Matches English. |  |
| `studioScriptStep.Rename` | de | K | Matches English meaning, name intact. |  |
| `studioScriptStep.Rename` | es | K | Matches English history label. |  |
| `studioScriptStep.Rename` | vi | K | Matches English history label. |  |
| `studioScriptStep.Replace` | ko | K | Matches English; (으)로 handles Lua/V2/V1 mode values. |  |
| `studioScriptStep.Replace` | ja | K | Matches English; 種別 consistent with studioScriptsModeWouldChange. |  |
| `studioScriptStep.Replace` | cn | K | Matches English; mode label interpolated unchanged. |  |
| `studioScriptStep.Replace` | zh-Hant | K | Matches English; mode interpolated unchanged. |  |
| `studioScriptStep.Replace` | de | K | Matches English, mode interpolation intact. |  |
| `studioScriptStep.Replace` | es | K | Matches English; mode interpolation intact. |  |
| `studioScriptStep.Replace` | vi | K | Matches English; mode interpolation preserved. |  |
| `studioScriptStep.Reset` | ko | K | Matches English, states the replaced list and the empty result. |  |
| `studioScriptStep.Reset` | ja | K | Matches English; リスト and 置き換える consistent with studioScriptsUnreadableReset. |  |
| `studioScriptStep.Reset` | cn | K | Matches English; keeps the unreadable-to-empty distinction. |  |
| `studioScriptStep.Reset` | zh-Hant | K | Matches English, states replacement with an empty list. |  |
| `studioScriptStep.Reset` | de | K | Matches English, accurate outcome. |  |
| `studioScriptStep.Reset` | es | K | Matches English; states replacement with empty list accurately. |  |
| `studioScriptStep.Reset` | vi | K | Matches English; states what was replaced. |  |
| `studioScriptStep.TriggerOn` | ko | A | Inconsistent term: the Trigger On field is 트리거 시점 in ko (triggerOn, studioScriptsEveryTrigger), not 실행 시점. | (name) => &#96;"${name}"의 실행 시점 변경&#96; -> (name: string) => &#96;"${name}"의 트리거 시점 변경&#96; |
| `studioScriptStep.TriggerOn` | ja | K | Matches English; 実行タイミング is clear for the trigger event field. |  |
| `studioScriptStep.TriggerOn` | cn | K | Matches English; 触发时机 is an effective label for the trigger event. |  |
| `studioScriptStep.TriggerOn` | zh-Hant | K | Matches English; 觸發時機 is the term used by studioScriptsEveryTrigger. |  |
| `studioScriptStep.TriggerOn` | de | K | 'Auslösezeitpunkt' matches the triggerOn label in de.ts and English meaning. |  |
| `studioScriptStep.TriggerOn` | vi | K | Matches English; 'thời điểm kích hoạt' is a fitting rendering of Trigger On. |  |
| `studioScriptsCharjsNote` | ko | K | Matches English; no runtime executes CharacterJS, so the claim holds. |  |
| `studioScriptsCharjsNote` | ja | K | Matches English, claim confirmed by call site. |  |
| `studioScriptsCharjsNote` | cn | K | Matches English; states only what the app guarantees. |  |
| `studioScriptsCharjsNote` | zh-Hant | K | Matches English, full-width punctuation, no unguaranteed claim. |  |
| `studioScriptsCharjsNote` | de | K | Matches English; static claim confirmed (nothing executes virtualscript); du-free statement. |  |
| `studioScriptsCharjsNote` | es | K | Matches English; states only what the app guarantees (never runs it, kept unchanged). |  |
| `studioScriptsCharjsNote` | vi | K | Matches English; no extra claim. |  |
| `studioScriptsDragHandle` | ko | K | Accurate aria label; -해요 register matches the neighbouring Studio step labels. |  |
| `studioScriptsDragHandle` | ja | K | Matches English; fine as aria-label. |  |
| `studioScriptsDragHandle` | cn | K | Matches English, short aria label, interpolation intact. |  |
| `studioScriptsDragHandle` | zh-Hant | K | Short aria label matching English; name interpolated. |  |
| `studioScriptsDragHandle` | de | K | Short accessible label, matches English, interpolation intact. |  |
| `studioScriptsDragHandle` | es | K | Short accessible name, matches English, tú register consistent. |  |
| `studioScriptsDragHandle` | vi | K | Accurate aria label, matches English. |  |
| `studioScriptsEffectLegacy` | ko | K | Matches English; legacy effect is stored unchanged and not run. |  |
| `studioScriptsEffectLegacy` | ja | K | Matches English; ja mixes ASCII colon and full-width colon, so the punctuation change is taste. |  |
| `studioScriptsEffectLegacy` | cn | A | Register: ASCII colon without space inside Chinese text; cn uses full-width colons almost everywhere (482 against 30). Meaning unchanged. | 旧脚本类型:本应用不会运行它。它将保持原样。 -> 旧脚本类型：本应用不会运行它。它将保持原样。 |
| `studioScriptsEffectLegacy` | zh-Hant | A | Register: ASCII colon without space inside Chinese text; zh-Hant uses full-width colons. Meaning unchanged. | 舊腳本類型:本應用程式不會執行它。它將保持原樣。 -> 舊腳本類型：本應用程式不會執行它。它將保持原樣。 |
| `studioScriptsEffectLegacy` | de | K | Matches English; no unguaranteed claim; terms consistent with studioScriptsLegacyCode. |  |
| `studioScriptsEffectLegacy` | es | K | Matches English and the guarantee (stored unchanged, not run). |  |
| `studioScriptsEffectLegacy` | vi | K | Matches English meaning and terms. |  |
| `studioScriptsEffectLua` | ko | K | Faithful to English and uses the local term 저수준 접근; English source issue noted separately. |  |
| `studioScriptsEffectLua` | ja | K | Faithful to English and uses the label term 低レベルアクセス; colon width is taste. English defect (event vs trigger, on-state) noted. |  |
| `studioScriptsEffectLua` | cn | A | Inconsistent term: label is 低层级访问 (lowLevelAccess, studioModAdv*), not 底层访问; ASCII punctuation fixed to full-width. | Lua 脚本:此事件运行时,以该所有者的底层访问权限运行。 -> Lua 脚本：此事件运行时，以该所有者的低层级访问权限运行。 |
| `studioScriptsEffectLua` | zh-Hant | A | Register: ASCII punctuation to full-width. Term 低階存取權限 already matches the label 低階存取, so no English term is introduced. | Lua 腳本:此事件執行時,以該擁有者的低階存取權限執行。 -> Lua 腳本：此事件執行時，以該擁有者的低階存取權限執行。 |
| `studioScriptsEffectLua` | de | K | Faithful to English; Low-Level-Zugriff matches the setting label. English wording issue reported separately. |  |
| `studioScriptsEffectLua` | es | K | Matches English; bajo nivel casing difference from the label is taste only. English defect (event vs trigger, Low Level state unstated) not... |  |
| `studioScriptsEffectLua` | vi | A | Wrong term variant: the UI label is Truy cập cấp thấp (lowLevelAccess, studioRiskyAskLow), not Quyền truy cập cấp thấp. Verifier revise ado... | Tập lệnh Lua: chạy khi sự kiện này chạy, với Quyền truy cập cấp thấp của chủ sở hữu này. -> Tập lệnh Lua: chạy khi sự kiện này chạy, với Truy cập cấp thấp của chủ sở hữu này. |
| `studioScriptsEffectOtherMode` | ko | K | Matches English including the Low Level condition; interpolations intact. |  |
| `studioScriptsEffectOtherMode` | ja | K | Matches English and the label term; bare Studio is the dominant pattern in neighbouring strings. |  |
| `studioScriptsEffectOtherMode` | cn | A | Term 底层 to label 低层级访问; full-width punctuation. Studio stays bare, matching cn neighbours. | (kind, type) => &#96;一个 ${kind} 效果(${type})。它在此触发器运行时运行(底层效果仅在底层访问开启时运行);Studio 只能在 ${kind} 列表中编辑它... -> (kind: string, type: string) => &#96;一个 ${kind} 效果（${type}）。它在此触发器运行时运行（低层级效果仅在低层级访问开启时运行）；Studio 只能在 ${kind} 列表中编辑它... |
| `studioScriptsEffectOtherMode` | zh-Hant | A | Register: ASCII parentheses and semicolon to full-width. Label term 低階存取 and bare Studio kept. | (kind, type) => &#96;一個 ${kind} 效果(${type})。它在此觸發器執行時執行(低階效果僅在低階存取開啟時執行);Studio 只能在 ${kind} 清單中編輯它... -> (kind: string, type: string) => &#96;一個 ${kind} 效果（${type}）。它在此觸發器執行時執行（低階效果僅在低階存取開啟時執行）；Studio 只能在 ${kind} 清單中編輯它... |
| `studioScriptsEffectOtherMode` | de | K | Matches English, both ${kind} interpolations and the Low Level condition preserved. |  |
| `studioScriptsEffectOtherMode` | es | A | Inconsistent term: activador is the trigger term (27 vs 4 disparador). Studio kept as neighbours use it (Estudio in only 2 of 59 strings); ... | (kind, type) => &#96;Un efecto ${kind} (${type}). Se ejecuta cuando se ejecuta este disparador (un efecto de bajo n... -> (kind: string, type: string) => &#96;Un efecto ${kind} (${type}). Se ejecuta cuando se ejecuta este activador (un efecto de bajo n... |
| `studioScriptsEffectOtherMode` | vi | A | Inconsistent terms: trigger is the scripts-block term (12 vs 1); access term must match label Truy cập cấp thấp, not Quyền truy cập. Verifi... | (kind, type) => &#96;Một hiệu ứng ${kind} (${type}). Nó chạy khi trình kích hoạt này chạy (hiệu ứng cấp thấp chỉ khi Quyền truy cập cấp thấp đang bật... -> (kind: string, type: string) => &#96;Một hiệu ứng ${kind} (${type}). Nó chạy khi trigger này chạy (hiệu ứng cấp thấp chỉ khi Truy cập cấp thấp đang bật... |
| `studioScriptsEventRestored` | ko | K | Matches English; success text with correct singular/plural handling. |  |
| `studioScriptsEventRestored` | ja | K | Matches English, correct singular/plural handling. |  |
| `studioScriptsEventRestored` | cn | K | Matches English; singular/plural handled; success-only text is accurate. |  |
| `studioScriptsEventRestored` | zh-Hant | K | Matches English; 還原 consistent in locale; plural not needed in Chinese. |  |
| `studioScriptsEventRestored` | de | K | Correct singular/plural branch for n=1 and n>1, matches English. |  |
| `studioScriptsEventRestored` | es | K | Matches English, correct singular/plural, consistent with 'Se eliminó' sibling. |  |
| `studioScriptsEventRestored` | vi | K | Matches English, correct count forms. |  |
| `studioScriptsEveryTrigger` | ko | K | Matches English; 트리거 시점 equals the triggerOn label. |  |
| `studioScriptsEveryTrigger` | cn | A | Register: ASCII commas next to curly CJK quotes; neighbouring cn strings use full-width commas. Meaning unchanged. | 以脚本代码开头,因此无论“触发时机”如何设置,每次触发都会检查它。其条件仍然适用。 -> 以脚本代码开头，因此无论“触发时机”如何设置，每次触发都会检查它。其条件仍然适用。 |
| `studioScriptsEveryTrigger` | zh-Hant | A | Register: ASCII commas next to corner-bracket quotes; zh-Hant uses full-width commas. Meaning unchanged. | 以腳本程式碼開頭,因此無論「觸發時機」如何設定,每次觸發都會檢查它。其條件仍然適用。 -> 以腳本程式碼開頭，因此無論「觸發時機」如何設定，每次觸發都會檢查它。其條件仍然適用。 |
| `studioScriptsExtraEffects` | ko | K | Matches English meaning for 1 and many; Korean needs no plural branch. |  |
| `studioScriptsExtraEffects` | cn | K | Matches English meaning with count; no unguaranteed claim; punctuation consistent. |  |
| `studioScriptsExtraEffects` | zh-Hant | K | Matches English both forms, full-width punctuation, keeps still-runs and kept-as-is claims. |  |
| `studioScriptsHeaderEffects` | ko | K | Matches English; 트리거 시점 term consistent with triggerOn. |  |
| `studioScriptsHeaderEffects` | cn | A | Register: ASCII parentheses in Chinese text; full-width used elsewhere. Both n branches and interpolation kept. | (n, on) => n === 1 ? &#96;此列表的隐藏首行还包含 1 个效果。当其触发时机(${on})触发且条件满足时运行。它将保持原样。&#96; : &#96;此列表的隐藏首行还包含 ${n} 个效果。当其触发时机(${on})触发且条件满足时运行。它们将保持原样。&#96; -> (n: number, on: string) => n === 1 ? &#96;此列表的隐藏首行还包含 1 个效果。当其触发时机（${on}）触发且条件满足时运行。它将保持原样。&#96; : &#96;此列表的隐藏首行还包含 ${n} 个效果。当其触发时机（${on}）触发且条件满足时运行。它们将保持原样。&#96; |
| `studioScriptsHeaderEffects` | zh-Hant | A | Register: ASCII parentheses in Chinese text, same defect as the accepted cn edit. Both n branches and interpolation kept. | (n, on) => n === 1 ? &#96;此清單的隱藏首列還包含 1 個效果。當其觸發時機(${on})觸發且條件滿足時執行。它將保持原樣。&#96; : &#96;此清單的隱藏首列還包含 ${n} 個效果。當其觸發時機(${on})觸發且條件滿足時執行。它們將保持原樣。&#96; -> (n: number, on: string) => n === 1 ? &#96;此清單的隱藏首列還包含 1 個效果。當其觸發時機（${on}）觸發且條件滿足時執行。它將保持原樣。&#96; : &#96;此清單的隱藏首列還包含 ${n} 個效果。當其觸發時機（${on}）觸發且條件滿足時執行。它們將保持原樣。&#96; |
| `studioScriptsImportAskBody` | ko | A | Inconsistent term: ko controls use 저수준 접근 (lowLevelAccess, studioRiskyAskLow); English term left untranslated here. Sibling keys need the s... | (name, n) => &#96;"${name}"에는 Low Level Access가 켜져 있어, 임포트한 트리거 ${n}개가 AI 모델과 저장소를 직접 사용할 수 있습니다.&#96; -> (name: string, n: number) => &#96;"${name}"에는 저수준 접근이 켜져 있어, 임포트한 트리거 ${n}개가 AI 모델과 저장소를 직접 사용할 수 있습니다.&#96; |
| `studioScriptsImportAskBody` | ja | A | Inconsistent term: ja label and studioRiskyAskLow/ModAdvLowLevelAskTitle use 低レベルアクセス; body keeps English. Siblings Off, AskTitle, ConvertL... | (name, n) => &#96;「${name}」はLow Level Accessがオンのため、インポートした${n}件のトリガーはAIモデルやストレージを直接使用できます。&#96; -> (name: string, n: number) => &#96;「${name}」は低レベルアクセスがオンのため、インポートした${n}件のトリガーはAIモデルやストレージを直接使用できます。&#96; |
| `studioScriptsImportAskBody` | cn | K | Matches English, keeps function signature; Low Level Access is consistently English across cn dialog and sibling keys, so no single-key rul... |  |
| `studioScriptsImportAskBody` | zh-Hant | A | Term inconsistency: zh-Hant labels use 低階存取 (lowLevelAccessConfirm, studioRiskyAskLow); body keeps English. Siblings Off/ImportAskTitle/Con... | (name, n) => &#96;「${name}」已開啟 Low Level Access，因此匯入的 ${n} 個觸發器可以直接存取 AI 模型和您的儲存空間。&#96; -> (name: string, n: number) => &#96;「${name}」已開啟低階存取，因此匯入的 ${n} 個觸發器可以直接存取 AI 模型和您的儲存空間。&#96; |
| `studioScriptsImportAskBody` | vi | K | Matches English; 'Low Level Access' agrees with the dialog title and neighbors in this block; interpolations intact. |  |
| `studioScriptsImportAskTitle` | ko | A | Gate 2: Title and Off still said "Low Level Access" while Body and On (and the setting label) say 저수준 접근, so one sheet and one pane used tw... | Low Level Access가 켜진 상태로 임포트할까요? -> 저수준 접근이 켜진 상태로 임포트할까요? |
| `studioScriptsImportAskTitle` | ja | A | Gate 2: same as ko (the setting label is 低レベルアクセス). | Low Level Accessをオンにしたままインポートしますか？ -> 低レベルアクセスをオンにしたままインポートしますか？ |
| `studioScriptsImportAskTitle` | zh-Hant | A | Gate 2: same as ko (the setting label is 低階存取). | 要在開啟 Low Level Access 的情況下匯入嗎？ -> 要在開啟低階存取的情況下匯入嗎？ |
| `studioScriptsImported` | ko | K | Matches English; count form needs no plural in Korean. |  |
| `studioScriptsImported` | ja | K | Matches English; count correct. |  |
| `studioScriptsImported` | cn | K | Matches English; count correct for 1 and many. |  |
| `studioScriptsImported` | zh-Hant | K | Matches English; no plural distinction needed. |  |
| `studioScriptsImported` | de | K | Trigger has identical singular and plural, so no branch needed; matches English. |  |
| `studioScriptsImported` | vi | K | Correct for any n; Vietnamese has no plural; term 'trigger' matches neighbors. |  |
| `studioScriptsLegacyCode` | ko | K | Matches English meaning and remedy; 이전/예전 difference is taste only. |  |
| `studioScriptsLegacyCode` | ja | K | Matches English, remedy kept. |  |
| `studioScriptsLegacyCode` | cn | K | Matches English, includes remedy, punctuation consistent. |  |
| `studioScriptsLegacyCode` | zh-Hant | K | Matches English including remedy; full-width punctuation. |  |
| `studioScriptsLegacyCode` | de | K | Matches English; du imperative consistent with the Studio block, which is du throughout. |  |
| `studioScriptsLegacyCode` | es | K | Matches English and the stored-unchanged guarantee; remedy preserved. |  |
| `studioScriptsLegacyCode` | vi | K | Matches English and the Lua remedy. |  |
| `studioScriptsLowLevelOff` | ko | A | Gate 2: same as studioScriptsImportAskTitle (pane with studioScriptsLowLevelOn). | Low Level Access가 꺼져 있습니다. 이 기능이 필요한 효과는 유지되지만 실행되지 않습니다. -> 저수준 접근이 꺼져 있습니다. 이 기능이 필요한 효과는 유지되지만 실행되지 않습니다. |
| `studioScriptsLowLevelOff` | ja | A | Gate 2: same as ko (pane with studioScriptsLowLevelOn). | Low Level Accessがオフです。これが必要な効果は保持されますが、実行されません。 -> 低レベルアクセスがオフです。これが必要な効果は保持されますが、実行されません。 |
| `studioScriptsLowLevelOff` | zh-Hant | A | Gate 2: same as ko (pane with studioScriptsLowLevelOn). | Low Level Access 已關閉：需要它的效果會保留，但不會執行。 -> 低階存取已關閉：需要它的效果會保留，但不會執行。 |
| `studioScriptsLowLevelOn` | ko | A | Inconsistent term: ko label and other studio strings use 저수준 접근, not untranslated English; sibling keys must change together. | Low Level Access가 켜져 있습니다. 이 스크립트는 AI 모델을 호출하고 다른 무거운 기능을 사용할 수 있습니다. -> 저수준 접근이 켜져 있습니다. 이 스크립트는 AI 모델을 호출하고 다른 무거운 기능을 사용할 수 있습니다. |
| `studioScriptsLowLevelOn` | ja | A | Inconsistent term: ja label lowLevelAccess is 低レベルアクセス, as in codeLowLevelOn; this status line keeps English. Sibling Off line needs same c... | Low Level Accessがオンです。これらのスクリプトはAIモデルを呼び出したり、その他の負荷の高い機能を使用したりできます。 -> 低レベルアクセスがオンです。これらのスクリプトはAIモデルを呼び出したり、その他の負荷の高い機能を使用したりできます。 |
| `studioScriptsLowLevelOn` | cn | K | Matches English meaning; term consistent with LowLevelOff and import dialog in cn. |  |
| `studioScriptsLowLevelOn` | zh-Hant | A | Term inconsistency: 低階存取 is the established zh-Hant term for this setting; English left untranslated here. Change siblings together. | Low Level Access 已開啟：這些腳本可以呼叫 AI 模型並使用其他高負載功能。 -> 低階存取已開啟：這些腳本可以呼叫 AI 模型並使用其他高負載功能。 |
| `studioScriptsLowLevelOn` | de | R | Matches English, but 'Low Level Access' conflicts with Low-Level-Zugriff in lowLevelAccess label; term fix spans Off, ImportAsk and Convert... |  |
| `studioScriptsLowLevelOn` | vi | K | Matches English; term agrees with LowLevelOff and import title. |  |
| `studioScriptsModeAskBody` | ko | K | Matches English; states replacement and undo. |  |
| `studioScriptsModeAskBody` | ja | K | Matches English, singular and plural correct. |  |
| `studioScriptsModeAskBody` | cn | K | Matches English, 您 consistent with flow, count handled. |  |
| `studioScriptsModeAskBody` | zh-Hant | K | Matches English, keeps replace consequence and undo. |  |
| `studioScriptsModeAskBody` | de | K | Matches English incl. undo claim and count branches; du consistent with neighbouring Studio strings. |  |
| `studioScriptsModeAskBody` | es | K | Matches English; singular/plural correct; undo claim preserved. |  |
| `studioScriptsModeAskBody` | vi | K | Matches English incl. undo; counts correct. |  |
| `studioScriptsModeWouldChange` | ko | K | Matches English; refused change reported as not applied with remedy. |  |
| `studioScriptsModeWouldChange` | ja | K | Matches English; refusal outcome and remedy kept. |  |
| `studioScriptsModeWouldChange` | cn | K | Matches English; refusal outcome and remedy preserved. |  |
| `studioScriptsModeWouldChange` | zh-Hant | K | Matches English; states refusal and remedy. |  |
| `studioScriptsModeWouldChange` | de | K | Matches English; states refusal and remedy; du consistent with studio neighbours. |  |
| `studioScriptsModeWouldChange` | es | K | Matches English; refused write stated and remedy kept. |  |
| `studioScriptsModeWouldChange` | vi | K | Matches English; refusal outcome clear. |  |
| `studioScriptsOtherType` | ko | K | Short label matching English; interpolation intact. |  |
| `studioScriptsOtherType` | ja | K | Matches English; ja uses both ASCII colon plus space and full-width colon, so no rule applies. |  |
| `studioScriptsOtherType` | cn | A | Register: ASCII colon in a Chinese label; cn uses full-width colons. Interpolation unchanged. | (value) => &#96;其他:${value}&#96; -> (value: string) => &#96;其他：${value}&#96; |
| `studioScriptsOtherType` | zh-Hant | A | Register: ASCII colon in a Chinese label; zh-Hant uses full-width colons. Interpolation unchanged. | (value) => &#96;其他:${value}&#96; -> (value: string) => &#96;其他：${value}&#96; |
| `studioScriptsOtherType` | de | K | Short label matching English; interpolation intact. |  |
| `studioScriptsOtherType` | es | K | Short label, matches English, interpolation intact. |  |
| `studioScriptsOtherType` | vi | K | Short label matches English. |  |
| `studioScriptsUnknownEffect` | ko | K | Matches English; interpolation intact, particle handled with 은(는). |  |
| `studioScriptsUnknownEffect` | ja | K | Matches English, no extra claim. |  |
| `studioScriptsUnknownEffect` | cn | A | Register: ASCII comma in Chinese sentence next to curly quotes; claims and interpolation unchanged. | (type) => &#96;“${type}”不是本应用已知的效果,因此不会运行。它将保持原样。&#96; -> (type: string) => &#96;“${type}”不是本应用已知的效果，因此不会运行。它将保持原样。&#96; |
| `studioScriptsUnknownEffect` | zh-Hant | A | Register: ASCII comma in Chinese sentence; claims and interpolation unchanged. | (type) => &#96;「${type}」不是本應用程式已知的效果,因此不會執行。它將保持原樣。&#96; -> (type: string) => &#96;「${type}」不是本應用程式已知的效果，因此不會執行。它將保持原樣。&#96; |
| `studioScriptsUnknownEffect` | de | K | Matches English, quotes and ${type} preserved. |  |
| `studioScriptsUnknownEffect` | es | K | Matches English; interpolation and claims preserved. |  |
| `studioScriptsUnknownEffect` | vi | K | Matches English; interpolation intact. |  |
| `studioSearchMore` | ko | K | Matches English; count form fine without plural in Korean. |  |
| `studioSearchMore` | ja | K | Matches English; ja has no plural distinction. |  |
| `studioSearchMore` | cn | K | Matches English count meaning; no singular needed in Chinese. |  |
| `studioSearchMore` | zh-Hant | K | Matches English count meaning; no plural needed. |  |
| `studioSearchMore` | vi | K | Matches English; no singular needed in Vietnamese. |  |
| `studioSearchPlaceholder` | ko | K | Matches English; English scope overclaim (unloaded modules, private owners skipped) reported as an English source issue. |  |
| `studioSearchPlaceholder` | ja | K | Matches English as it stands; English overclaims scope. |  |
| `studioSearchPlaceholder` | cn | R | English overclaims scope (unloaded modules and private owners are skipped); cn follows English faithfully. Suggested English: "Search this ... |  |
| `studioSearchPlaceholder` | zh-Hant | K | Matches English as it stands; English overclaim reported separately. |  |
| `studioSearchPlaceholder` | de | R | German matches English, but English overclaims scope: unloaded modules and private owners are not searched. Needs English fix first. |  |
| `studioSearchPlaceholder` | es | K | Matches English as it stands; terms consistent. English overclaims scope. |  |
| `studioSearchPlaceholder` | vi | K | Faithful to English; terms consistent. English overclaims scope. |  |
| `studioSearchUnloaded` | ko | K | Matches English; exact count of unsearched modules. |  |
| `studioSearchUnloaded` | ja | K | Matches English, count exact. |  |
| `studioSearchUnloaded` | cn | K | Matches English; states exact outcome. |  |
| `studioSearchUnloaded` | zh-Hant | K | Matches English; states not searched and count. |  |
| `studioSearchUnloaded` | vi | K | Matches English; count exact. |  |
| `studioShowMore` | ko | K | Short button label; works for all four call sites. |  |
| `studioShowMore` | ja | K | Matches English; neutral count for varying nouns. |  |
| `studioShowMore` | cn | K | Short button label matching English; 项 fits varied item nouns. |  |
| `studioShowMore` | zh-Hant | K | Short button label, noun-neutral 個 fits all call sites. |  |
| `studioShowMore` | de | K | Matches English, works for any item noun and count. |  |
| `studioShowMore` | es | K | Short button label, matches English, valid for any n. |  |
| `studioShowMore` | vi | K | Short button label, works for varied nouns. |  |
| `studioStepAssetAdd` | ko | K | Matches English; register matches neighbouring step labels. |  |
| `studioStepAssetAdd` | ja | K | Matches English, count correct. |  |
| `studioStepAssetAdd` | cn | K | Matches English; history step wording consistent. |  |
| `studioStepAssetAdd` | zh-Hant | K | Matches English; 資源/新增 consistent with locale. |  |
| `studioStepAssetAdd` | vi | K | Matches English; 'tài nguyên' consistent. |  |
| `studioStepAssetMerge` | ko | K | Matches English; from may be a list but the sentence still reads correctly. |  |
| `studioStepAssetMerge` | ja | K | Matches English; from may be a list, still reads fine. |  |
| `studioStepAssetMerge` | cn | K | Matches English, interpolations intact. |  |
| `studioStepAssetMerge` | zh-Hant | K | Matches English; interpolations intact. |  |
| `studioStepAssetMerge` | de | K | Matches English; works when from is a comma list. |  |
| `studioStepAssetMerge` | es | K | Matches English and the 'Combinar' wording of the merge dialog and button. |  |
| `studioStepAssetMerge` | vi | K | Matches English. |  |
| `studioStepAssetMove` | ko | K | Matches English; interpolations intact. |  |
| `studioStepAssetMove` | ja | A | Register: sibling history labels (追加, 統合, 名前変更, 作成) are plain noun form; 移動しました is the outlier. Meaning and interpolations unchanged. | (n, folder) => &#96;アセット ${n} 件を ${folder} に移動しました&#96; -> (n: number, folder: string) => &#96;アセット ${n} 件を ${folder} に移動&#96; |
| `studioStepAssetMove` | cn | K | Matches English, interpolations intact. |  |
| `studioStepAssetMove` | zh-Hant | K | Matches English; interpolations intact. |  |
| `studioStepAssetMove` | vi | K | Matches English; interpolations intact. |  |
| `studioStepAssetRename` | ko | K | Matches English; terse history format is effective. |  |
| `studioStepAssetRename` | ja | K | Matches English. |  |
| `studioStepAssetRename` | cn | K | Matches English, interpolations intact. |  |
| `studioStepAssetRename` | zh-Hant | K | Matches English. |  |
| `studioStepAssetRename` | de | K | Matches English; consistent with folder rename wording. |  |
| `studioStepAssetRename` | es | K | Matches English; consistent with folder rename step. |  |
| `studioStepAssetRename` | vi | K | Matches English. |  |
| `studioStepFolderCreate` | ko | K | Matches English; consistent with neighbouring step labels. |  |
| `studioStepFolderCreate` | ja | K | Matches English. |  |
| `studioStepFolderCreate` | cn | K | Matches English, interpolation intact. |  |
| `studioStepFolderCreate` | zh-Hant | K | Matches English. |  |
| `studioStepFolderCreate` | de | K | Matches English, term Ordner consistent. |  |
| `studioStepFolderCreate` | es | K | Matches English; consistent with sibling step labels. |  |
| `studioStepFolderCreate` | vi | K | Matches English. |  |
| `studioStepFolderRename` | ko | K | Matches English; interpolations and particles correct. |  |
| `studioStepFolderRename` | ja | K | Duplicate assignment entry; matches English. |  |
| `studioStepFolderRename` | cn | K | Matches English, interpolations intact. |  |
| `studioStepFolderRename` | zh-Hant | K | Matches English. |  |
| `studioStepFolderRename` | de | K | Duplicate assignment entry: matches English, term Ordner consistent. |  |
| `studioStepFolderRename` | es | K | Duplicate assignment element; matches English, past-tense log line. |  |
| `studioStepFolderRename` | vi | K | Matches English. |  |
| `studioStepGreetingAddMany` | ko | K | Uses maintainer term 첫 메시지; Korean count form is correct for n=1 too. |  |
| `studioStepGreetingAddMany` | ja | K | Duplicate assignment entry; no plural in ja. |  |
| `studioStepGreetingAddMany` | cn | K | Chinese has no plural issue; 初始消息 matches firstMessage term. |  |
| `studioStepGreetingAddMany` | zh-Hant | K | Chinese has no plural form, so n=1 reads correctly. |  |
| `studioStepGreetingAddMany` | de | A | Duplicate entry: plural form broken for n=1; call site has count (MC-5631). | (n) => &#96;${n} erste Nachrich... -> (n: number) => n === 1 ? &#96;${n} erste Nachricht hinzugefügt&#96; : &#96;${n} erste Nachrich... |
| `studioStepGreetingAddMany` | es | A | Duplicate assignment element; same singular-form fix for count 1 (MC-5631). | (n) => &#96;${n} primeros mensajes añadidos&#96; -> (n: number) => n === 1 ? &#96;${n} primer mensaje añadido&#96; : &#96;${n} primeros mensajes añadidos&#96; |
| `studioStepGreetingAddMany` | vi | K | Matches English; no plural issue in Vietnamese, so count 1 reads correctly. |  |
| `studioStepGreetingSwap` | ko | K | Matches English; 추가 첫 메시지 is the established ko term (altGreet). |  |
| `studioStepGreetingSwap` | ja | K | Duplicate assignment entry; matches English. |  |
| `studioStepGreetingSwap` | cn | K | Matches English; term 初始消息 consistent. |  |
| `studioStepGreetingSwap` | zh-Hant | K | Matches English. |  |
| `studioStepGreetingSwap` | de | K | Duplicate entry: matches English; clumsy compound is taste-only. |  |
| `studioStepGreetingSwap` | es | K | Duplicate assignment element; matches English. |  |
| `studioStepGreetingSwap` | vi | K | Matches English. |  |
| `studioSwitchHelp` | ko | K | Matches English; no locale-side defect. |  |
| `studioSwitchHelp` | ja | K | Duplicate assignment entry; matches English. |  |
| `studioSwitchHelp` | cn | K | Faithful to English; describes the setting and states character settings are unchanged. Mobile GUI caveat is an English matter. |  |
| `studioSwitchHelp` | zh-Hant | K | Matches English as it stands. |  |
| `studioSwitchHelp` | de | K | Matches English; no Sie/du pronoun; English availability implication (Mobile GUI) reported by pass1 is an English-side issue. |  |
| `studioSwitchHelp` | es | K | Duplicate assignment element; matches English and states settings are not modified. |  |
| `studioSwitchHelp` | vi | A | Meaning drift: 'cài đặt trò chuyện hoặc nhân vật' reads as chat settings; English means the chat, or character settings. | Mở nhân vật trong Studio từ cài đặt trò chuyện hoặc nhân vật. Cài đặt nhân vật vẫn giữ nguyên. -> Mở nhân vật trong Studio từ cuộc trò chuyện hoặc từ cài đặt nhân vật. Cài đặt nhân vật vẫn giữ nguyên. |
| `studioTgCarryActiveKeeps` | ko | K | Matches English; key term 키 consistent, interpolations intact. |  |
| `studioTgCarryActiveKeeps` | ja | K | Matches English. |  |
| `studioTgCarryActiveKeeps` | cn | K | Matches English, interpolations intact, term 预设 consistent. |  |
| `studioTgCarryActiveKeeps` | zh-Hant | K | Matches English; 預設集 consistent. |  |
| `studioTgCarryActiveKeeps` | de | K | Matches English; Voreinstellung term consistent; interpolations intact. |  |
| `studioTgCarryActiveKeeps` | es | K | Matches English; 'preset' and 'interruptor' terms consistent with the banner. |  |
| `studioTgCarryActiveKeeps` | vi | A | Garbled: 'Cài đặt trước đang dùng “name”' reads as 'the preset currently using name'; English is the active preset named name. | (key, name) => &#96;Cài đặt trước đang dùng “${name}” vẫn sử dụng ... -> (key: string, name: string) => &#96;Cài đặt trước đang hoạt động “${name}” vẫn sử dụng ... |
| `studioTgCarryAskKey` | ko | K | Matches English including global and pinned-chat scope. |  |
| `studioTgCarryAskKey` | ja | K | Matches English, scope stated as in source. |  |
| `studioTgCarryAskKey` | cn | K | Matches English incl. global and pinned-chat reach. |  |
| `studioTgCarryAskKey` | zh-Hant | K | Matches English, keeps global and pinned-chat reach. |  |
| `studioTgCarryAskKey` | de | K | Matches English and states the app has not moved values; Schalter/Übernehmen terms consistent. |  |
| `studioTgCarryAskKey` | es | K | Matches English, keeps global/pinned reach; terms consistent. |  |
| `studioTgCarryAskKey` | vi | K | Matches English; terms consistent with CarryTitle/Reach lines. |  |
| `studioTgCarryAskKind` | ko | K | Matches English; value kept but not convertible is preserved. |  |
| `studioTgCarryAskKind` | ja | K | Matches English, keeps value-kept distinction. |  |
| `studioTgCarryAskKind` | cn | K | Matches English; kept-but-not-converted distinction preserved. |  |
| `studioTgCarryAskKind` | zh-Hant | K | Matches English; kept-but-not-convertible distinction preserved. |  |
| `studioTgCarryAskKind` | de | K | Matches English; value-kept and no-conversion distinction preserved. |  |
| `studioTgCarryAskKind` | es | K | Matches English; kept-but-unconvertible distinction preserved. |  |
| `studioTgCarryAskKind` | vi | K | Matches English. |  |
| `studioTgCarryAskOptions` | ko | K | Matches English; 이어받으면 matches the 값 이어받기 button. |  |
| `studioTgCarryAskOptions` | ja | K | Matches English including conditional wording. |  |
| `studioTgCarryAskOptions` | cn | K | Matches English, uses 沿用 consistently with buttons. |  |
| `studioTgCarryAskOptions` | zh-Hant | K | Matches English; 沿用 consistent with Overwrite line. |  |
| `studioTgCarryAskOptions` | de | K | Matches English incl. renumbering consequence; term Übernehmen consistent in the carry block. |  |
| `studioTgCarryAskOptions` | es | K | Matches English; 'Conservar' matches the button label studioTgCarryYes. |  |
| `studioTgCarryAskOptions` | vi | K | Matches English; 'Giữ lại' matches the Carry button label. |  |
| `studioTgCarryAskUnclear` | ko | K | Matches English; 이어받다 term consistent with carry button. |  |
| `studioTgCarryAskUnclear` | ja | K | Matches English; bare Studio matches the locale's neighbouring strings. |  |
| `studioTgCarryAskUnclear` | cn | K | Bare Studio as sentence subject is the dominant cn pattern in neighbouring strings (Studio 无法读取...); 工作室 change is taste. |  |
| `studioTgCarryAskUnclear` | zh-Hant | K | Matches English; bare Studio is the dominant pattern in neighbouring strings. |  |
| `studioTgCarryAskUnclear` | de | K | Matches English; consequence that values are not carried is kept. |  |
| `studioTgCarryAskUnclear` | es | K | Neighbouring Studio strings use bare Studio (Estudio in only 2 of 59); current text matches English and guarantees nothing extra. |  |
| `studioTgCarryAskUnclear` | vi | K | Matches English. |  |
| `studioTgCarryLoadouts` | ko | K | Uses established ko term 로드아웃; matches English. |  |
| `studioTgCarryLoadouts` | ja | K | Matches English. |  |
| `studioTgCarryLoadouts` | cn | K | Matches English; 配置组包 matches loadout term in cn. |  |
| `studioTgCarryLoadouts` | zh-Hant | K | 設定組合 is the locale's term for loadouts; matches English. |  |
| `studioTgCarryLoadouts` | de | K | Matches English; Loadouts term used as in the other locales. |  |
| `studioTgCarryLoadouts` | es | K | Matches English; no unguaranteed claim. |  |
| `studioTgCarryLoadouts` | vi | K | Matches English. |  |
| `studioTgCarryNotKept` | ko | K | Matches English; identical wording is the existing maintainer text. |  |
| `studioTgCarryNotKept` | ja | K | Matches English. |  |
| `studioTgCarryNotKept` | cn | K | Matches English, no added claim. |  |
| `studioTgCarryNotKept` | zh-Hant | K | Matches English. |  |
| `studioTgCarryNotKept` | de | K | Matches English and the in-memory-only fact. |  |
| `studioTgCarryNotKept` | es | K | Matches English; memory-only limitation preserved. |  |
| `studioTgCarryNotKept` | vi | K | Matches English; already identical to current table. |  |
| `studioTgCarryOldStays` | ko | K | Matches English; old-key values remain after carry. |  |
| `studioTgCarryOldStays` | ja | K | Matches English. |  |
| `studioTgCarryOldStays` | cn | K | Matches English, interpolation intact. |  |
| `studioTgCarryOldStays` | zh-Hant | K | Matches English. |  |
| `studioTgCarryOldStays` | de | K | Matches English; true before and after carry. |  |
| `studioTgCarryOldStays` | es | K | Matches English; old-key values stay, as the carry guarantees. |  |
| `studioTgCarryOldStays` | vi | K | Matches English. |  |
| `studioTgCarryReachLoaded` | ko | K | Matches English; 휴지통 and scope distinction preserved. |  |
| `studioTgCarryReachLoaded` | ja | K | Matches English, scope preserved. |  |
| `studioTgCarryReachLoaded` | cn | K | Matches English reach limits incl. trash. |  |
| `studioTgCarryReachLoaded` | zh-Hant | K | Matches English; 垃圾桶 consistent with locale. |  |
| `studioTgCarryReachLoaded` | de | K | Matches English; scope limits and trash case preserved; consistent with studioTgCarryReachOwn. |  |
| `studioTgCarryReachLoaded` | es | K | Matches English; reach limits preserved and consistent with studioTgCarryReachOwn. |  |
| `studioTgCarryReachLoaded` | vi | K | Matches English and the ReachOwn sibling. |  |
| `studioTgCarryRecheck` | ko | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not out of date. | 이 질문이 표시된 뒤로 저장된 값이 바뀌었습니다. 질문을 다시 확인하세요. -> 이 질문이 변경되었습니다. 다시 확인하세요. |
| `studioTgCarryRecheck` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not 'out of date'. | この質問が表示された後に、保存された値が変更されました。質問をもう一度確認してください。 -> この質問は変更されました。もう一度確認してください。 |
| `studioTgCarryRecheck` | cn | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. | 自显示此问题以来，已保存的值发生了变化。请重新查看该问题。 -> 此问题已更改。请重新检查。 |
| `studioTgCarryRecheck` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. | 自顯示此問題以來，已儲存的值發生了變化。請重新查看該問題。 -> 此問題已變更。請重新檢查。 |
| `studioTgCarryRecheck` | de | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not 'out of date'; Sie register. | Gespeicherte Werte haben sich geändert, seit dies angezeigt wurde. Prüfe die Frage erneut. -> Diese Frage hat sich geändert. Prüfen Sie sie erneut. |
| `studioTgCarryRecheck` | es | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not that it is out of date. | Los valores guardados cambiaron desde que se mostró esto. Vuelve a revisar la pregunta. -> Esta pregunta ha cambiado. Vuelve a revisarla. |
| `studioTgCarryRecheck` | vi | A | Gate 2 follow-up of the maintainer-approved English: New English says the question changed, not out of date. | Các giá trị đã lưu đã thay đổi kể từ khi câu hỏi này hiển thị. Hãy kiểm tra lại câu hỏi. -> Câu hỏi này đã thay đổi. Hãy kiểm tra lại câu hỏi. |
| `studioTgCarryShared` | ko | A | New English says 'can change'; ko stated a certain change, so it must soften to 바뀔 수 있습니다. | (key, sources) => &#96;“${key}”은(는) ${sources}에서도 사용됩니다. 이어받으면 그쪽 값도 바뀝니다.&#96; -> (key: string, sources: string) => &#96;“${key}”은(는) ${sources}에서도 사용됩니다. 이어받으면 그쪽 값도 바뀔 수 있습니다.&#96; |
| `studioTgCarryShared` | ja | A | New English says carrying 'can' change the value; current ja states a certain change. Hedged to 場合があります. | (key, sources) => &#96;「${key}」は${sources}でも使われています。引き継ぐと、そちらの値も変わります。&#96; -> (key: string, sources: string) => &#96;「${key}」は${sources}でも使われています。引き継ぐと、そちらの値も変わる場合があります。&#96; |
| `studioTgCarryShared` | cn | A | New English says carrying can change the value, not always; cn stated a certainty. Rewritten with 可能. | (key, sources) => &#96;“${key}”也被${sources}使用。沿用会同时更改那里的值。&#96; -> (key: string, sources: string) => &#96;“${key}”也被${sources}使用。沿用可能会同时更改那里的值。&#96; |
| `studioTgCarryShared` | zh-Hant | A | English now says carrying can change the value; locale stated a certain change. Aligned to the new English. | (key, sources) => &#96;「${key}」也被${sources}使用。沿用會同時變更那裡的值。&#96; -> (key: string, sources: string) => &#96;「${key}」也被${sources}使用。沿用可能會同時變更那裡的值。&#96; |
| `studioTgCarryShared` | de | A | English now says carrying 'can' change the value; German stated a certain change. Rewritten in Sie-neutral form. | (key, sources) => &#96;„${key}“ wird auch von ${sources} verwendet. Beim Übernehmen ändert sich sein Wert dort ebenfalls.&#96; -> (key: string, sources: string) => &#96;„${key}“ wird auch von ${sources} verwendet. Beim Übernehmen kann sich sein Wert dort ebenfalls ändern.&#96; |
| `studioTgCarryShared` | es | A | English now says 'can change'; es stated a certain change. Rewritten to match. | (key, sources) => &#96;“${key}” también lo usa ${sources}. Conservar cambia también su valor allí.&#... -> (key: string, sources: string) => &#96;“${key}” también lo usa ${sources}. Conservar puede cambiar también su valor allí.&#... |
| `studioTgCarryShared` | vi | A | New English says 'can change'; vi still states a certain change. Rewritten to match. | (key, sources) => &#96;“${key}” cũng được dùng bởi ${sources}. Giữ lại cũng sẽ thay đổi giá trị của nó ... -> (key: string, sources: string) => &#96;“${key}” cũng được dùng bởi ${sources}. Giữ lại có thể thay đổi giá trị của nó ... |
| `studioTgCombinedShared` | ko | K | Matches English; short badge with interpolation intact. |  |
| `studioTgCombinedShared` | ja | K | Matches English. |  |
| `studioTgCombinedShared` | cn | K | Matches English badge, interpolation intact. |  |
| `studioTgCombinedShared` | zh-Hant | K | Matches English; 共用 fits badge. |  |
| `studioTgCombinedShared` | de | K | Matches English; short badge, interpolation intact. |  |
| `studioTgCombinedShared` | es | K | Short badge, matches English, terms consistent. |  |
| `studioTgCombinedShared` | vi | K | Matches English. |  |
| `studioTgDefaultUpstream` | ko | K | Matches English; 업스트림 RisuAI term used consistently. |  |
| `studioTgDefaultUpstream` | ja | K | Matches English. |  |
| `studioTgDefaultUpstream` | cn | K | Matches English, consistent terms. |  |
| `studioTgDefaultUpstream` | zh-Hant | K | Matches English. |  |
| `studioTgDefaultUpstream` | de | K | Matches English; upstream clarified as 'originalen RisuAI (Upstream)'. |  |
| `studioTgDefaultUpstream` | es | K | Matches English; upstream naming consistent with studioTgFormatIntro. |  |
| `studioTgDefaultUpstream` | vi | K | Matches English; upstream explained as 'RisuAI gốc (upstream)'. |  |
| `studioTgFormatIntro` | ko | K | Matches English syntax description; tokens such as = and 1 preserved. |  |
| `studioTgFormatIntro` | ja | K | Matches English, syntax tokens preserved. |  |
| `studioTgFormatIntro` | cn | K | Matches English syntax description; code tokens preserved. |  |
| `studioTgFormatIntro` | zh-Hant | K | Matches English; syntax tokens preserved. |  |
| `studioTgFormatIntro` | de | K | Matches English syntax description; tokens like =Typ preserved. |  |
| `studioTgFormatIntro` | es | K | Matches English; syntax tokens (=tipo, =opciones) and example values preserved. |  |
| `studioTgFormatIntro` | vi | K | Matches English; syntax tokens preserved. |  |
| `studioTgKeyLocked` | ko | R | English is stale (future 'when carrying is added' though carrying exists) and path is unreachable while TOGGLE_KEY_EDITS_LIVE is true; ko m... |  |
| `studioTgKeyLocked` | ja | R | English is stale (future tense though carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; ja mirrors it. |  |
| `studioTgKeyLocked` | cn | R | English is stale (carrying already exists) and the path is unreachable while TOGGLE_KEY_EDITS_LIVE is true; cn mirrors English. |  |
| `studioTgKeyLocked` | zh-Hant | R | English is stale (carrying already exists) and the note is unreachable while the key-edit flag is true; locale mirrors it. |  |
| `studioTgKeyLocked` | de | R | English is stale (future tense, carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; de mirrors it. |  |
| `studioTgKeyLocked` | es | R | English is stale (future tense though carrying exists) and the note is unreachable (flag true); es mirrors it. |  |
| `studioTgKeyLocked` | vi | R | English is stale (future tense though carrying exists) and the note is unreachable while TOGGLE_KEY_EDITS_LIVE is true; vi mirrors it. |  |
| `studioTgLineN` | ko | K | Natural Korean ordinal; works as prefix for diagnostics. |  |
| `studioTgLineN` | ja | K | Matches English. |  |
| `studioTgLineN` | cn | K | Short prefix matching English. |  |
| `studioTgLineN` | zh-Hant | K | Matches English. |  |
| `studioTgLineN` | de | K | Short prefix matching English. |  |
| `studioTgLineN` | es | K | Short prefix, matches English. |  |
| `studioTgLineN` | vi | K | Matches English. |  |
| `studioTgMarkGroupReplaced` | ko | K | Matches English diagnostic meaning. |  |
| `studioTgMarkGroupReplaced` | ja | K | Matches English. |  |
| `studioTgMarkGroupReplaced` | cn | K | Matches English diagnostic meaning. |  |
| `studioTgMarkGroupReplaced` | zh-Hant | K | Matches English. |  |
| `studioTgMarkGroupReplaced` | de | K | Matches English diagnostic reason. |  |
| `studioTgMarkGroupReplaced` | es | K | Matches English; describes the parse only. |  |
| `studioTgMarkGroupReplaced` | vi | K | Matches English. |  |
| `studioTgMoved` | ko | K | Matches English; position announcement with interpolations intact. |  |
| `studioTgMoved` | ja | K | Matches English. |  |
| `studioTgMoved` | cn | K | Matches English, interpolations intact. |  |
| `studioTgMoved` | zh-Hant | K | Matches English; interpolations intact. |  |
| `studioTgMoved` | de | K | Matches English; German single quotes correct; position interpolation intact. |  |
| `studioTgMoved` | es | K | Matches English; interpolations and quote marks preserved. |  |
| `studioTgMoved` | vi | K | Matches English. |  |
| `studioTgOptionN` | ko | K | Short label and stored default text; matches English and ko 옵션 term. |  |
| `studioTgOptionN` | ja | K | Matches English; works as label and stored default text. |  |
| `studioTgOptionN` | cn | K | Matches English, 选项 consistent with studioTgAddOption. |  |
| `studioTgOptionN` | zh-Hant | K | 選項 matches the term used elsewhere. |  |
| `studioTgOptionN` | de | K | Matches English and the Option term in the toggle block. |  |
| `studioTgOptionN` | es | K | Matches English; works as label and as stored default option text. |  |
| `studioTgOptionN` | vi | K | Matches English; 'Tùy chọn' consistent with AddOption. |  |
| `studioTgPreviewGroupCount` | ko | K | Short count chip; correct for 0, 1 and many. |  |
| `studioTgPreviewGroupCount` | ja | K | Matches English; no plural needed in ja. |  |
| `studioTgPreviewGroupCount` | cn | K | Count chip matches English; no plural needed. |  |
| `studioTgPreviewGroupCount` | zh-Hant | K | Matches English; no plural needed. |  |
| `studioTgPreviewGroupCount` | de | K | Schalter has the same singular and plural, so 0, 1 and 2 all read correctly. |  |
| `studioTgPreviewGroupCount` | es | K | Correct singular/plural and 0 handled ('0 interruptores'). |  |
| `studioTgPreviewGroupCount` | vi | K | Matches English; no plural in Vietnamese. |  |
| `studioTgPreviewHidden` | ko | K | Matches English; omission from preview only. |  |
| `studioTgPreviewHidden` | ja | K | Matches English. |  |
| `studioTgPreviewHidden` | cn | K | Matches English; count form fine for 1 and many. |  |
| `studioTgPreviewHidden` | zh-Hant | K | Matches English; states not shown only. |  |
| `studioTgPreviewHidden` | de | K | Matches English with correct n=1 and plural branches. |  |
| `studioTgPreviewHidden` | es | K | Correct singular/plural; matches English. |  |
| `studioTgPreviewHidden` | vi | K | Matches English. |  |
| `studioTgPreviewKeyTip` | ko | K | Short tooltip matching English. |  |
| `studioTgPreviewKeyTip` | ja | K | Matches English. |  |
| `studioTgPreviewKeyTip` | cn | K | Matches English tooltip; interpolation intact. |  |
| `studioTgPreviewKeyTip` | zh-Hant | K | Matches English tooltip. |  |
| `studioTgPreviewKeyTip` | de | K | Short tooltip matching English; Schlüssel term consistent. |  |
| `studioTgPreviewKeyTip` | es | K | Short tooltip, matches English; 'Clave' consistent with studioTgKey. |  |
| `studioTgPreviewKeyTip` | vi | K | Matches English. |  |
| `studioTgPreviewNotInChat` | ko | K | Matches English meaning; no unguaranteed claim. |  |
| `studioTgPreviewNotInChat` | ja | K | Matches English. |  |
| `studioTgPreviewNotInChat` | cn | K | Matches English outcome. |  |
| `studioTgPreviewNotInChat` | zh-Hant | K | Matches English. |  |
| `studioTgPreviewNotInChat` | de | K | Matches English; Gesamtergebnis matches the scope label studioTgScopeAll. |  |
| `studioTgPreviewNotInChat` | es | K | Matches English; 'resultado combinado' matches studioTgScopeAll. |  |
| `studioTgPreviewNotInChat` | vi | K | Matches English. |  |
| `studioTgPreviewSelected` | ko | K | Matches English; concise screen-reader announcement. |  |
| `studioTgPreviewSelected` | ja | K | Matches English. |  |
| `studioTgPreviewSelected` | cn | K | Matches English announcement; interpolation intact. |  |
| `studioTgPreviewSelected` | zh-Hant | K | Matches English announcement. |  |
| `studioTgPreviewSelected` | de | K | Matches English announcement; quotes preserved. |  |
| `studioTgPreviewSelected` | es | K | Matches English; announcement is a past-tense confirmation of an actual selection. |  |
| `studioTgPreviewSelected` | vi | K | Matches English. |  |
| `studioTgRewriteLoss` | ko | A | New English adds divider or note key; ko omitted it. Uses ko's existing terms 구분선 and 메모 (studioTgTypeDivider/Caption). | 이 줄을 편집하면 다시 쓰입니다: 추가된 ‘=’ 필드, 무시되는 기본값, 알 수 없는 종류, 불필요한 옵션은 삭제됩니다 -> 이 줄을 편집하면 다시 쓰입니다: 추가된 ‘=’ 필드, 무시되는 기본값, 알 수 없는 종류, 불필요한 옵션, 구분선 또는 메모 키는 삭제됩니다 |
| `studioTgRewriteLoss` | ja | A | New English adds divider or note key as a dropped item; ja omits it. Uses existing terms 区切り線 and メモ. | この行を編集すると書き換えられます: 余分な「=」フィールド、無視されるデフォルト、不明な種類、余分な選択肢は削除されます -> この行を編集すると書き換えられます: 余分な「=」フィールド、無視されるデフォルト、不明な種類、余分な選択肢、区切り線やメモのキーは削除されます |
| `studioTgRewriteLoss` | cn | A | New English adds divider/caption key as a dropped item; cn lacks it. Terms 分隔线 and 备注 match studioTgTypeDivider/Caption. | 编辑此行会重写它：多余的‘=’字段、被忽略的默认值、未知类型或多余的选项将被丢弃 -> 编辑此行会重写它：多余的‘=’字段、被忽略的默认值、未知类型、多余的选项或分隔线、备注的键将被丢弃 |
| `studioTgRewriteLoss` | zh-Hant | A | New English adds a divider or note key as a dropped item; locale omitted it. Terms match studioTgTypeDivider and studioTgTypeCaption. | 編輯此行會重寫它：多餘的「=」欄位、被忽略的預設值、未知類型或多餘的選項將被捨棄 -> 編輯此行會重寫它：多餘的「=」欄位、被忽略的預設值、未知類型、多餘的選項，或分隔線或備註的鍵將被捨棄 |
| `studioTgRewriteLoss` | de | A | New English adds divider or note key to the dropped items; German omitted it. | ...wert, ein unbekannter Typ oder überzählige Optionen gehen verloren -> ...wert, ein unbekannter Typ, überzählige Optionen oder ein Trennlinien- oder Hinweisschlüssel gehen verloren |
| `studioTgRewriteLoss` | es | A | New English adds divider or note key to the dropped items; es omitted it. Divider/caption terms follow studioTgTypeDivider/Caption (Separad... | ...rado, un tipo desconocido u opciones sobrantes -> ...rado, un tipo desconocido, opciones sobrantes o una clave de separador o de nota |
| `studioTgRewriteLoss` | vi | A | New English adds divider or note key to the dropped items; vi omits it. Terms follow studioTgTypeDivider/Caption. | ... qua, loại không xác định hoặc tùy chọn thừa sẽ bị bỏ -> ... qua, loại không xác định, tùy chọn thừa hoặc khóa của đường phân cách hay ghi chú sẽ bị bỏ |
| `studioTgSummaryGroup` | ko | K | Short row summary matching English; works for n=0. |  |
| `studioTgSummaryGroup` | ja | K | Matches English. |  |
| `studioTgSummaryGroup` | cn | K | Short summary matching English; interpolation intact. |  |
| `studioTgSummaryGroup` | zh-Hant | K | Matches English. |  |
| `studioTgSummaryGroup` | de | K | Short summary matching English; works for 0, 1 and many. |  |
| `studioTgSummaryGroup` | es | K | Short summary, matches English, works for n of 0 or more. |  |
| `studioTgSummaryGroup` | vi | K | Matches English. |  |
| `studioTgSummarySelect` | ko | K | Short row summary matching English. |  |
| `studioTgSummarySelect` | ja | K | Matches English. |  |
| `studioTgSummarySelect` | cn | K | Idiomatic equivalent of 'One of n'; interpolation intact. |  |
| `studioTgSummarySelect` | zh-Hant | K | Matches English. |  |
| `studioTgSummarySelect` | de | K | Matches English; works for 0, 1 and many. |  |
| `studioTgSummarySelect` | es | K | Short summary, matches English; 'Una de n' fits option count. |  |
| `studioTgSummarySelect` | vi | K | Matches English. |  |
| `studioTgTextHeld` | ko | K | Matches English, states nothing saved and the later-possible remedy; register matches neighbouring studioTg* strings. |  |
| `studioTgTextHeld` | ja | K | Matches English; states nothing saved and the known cause. |  |
| `studioTgTextHeld` | cn | K | Matches English; states not saved, cause and condition without extra claims. |  |
| `studioTgTextHeld` | zh-Hant | K | Matches English, no unguaranteed claim; terms consistent. |  |
| `studioTgTextHeld` | de | K | Matches English; nothing was written, which the text states. Studio register is du-free here. |  |
| `studioTgTextHeld` | es | K | Matches English; states nothing was saved, which holds since the edit is held before writing. |  |
| `studioTgTextHeld` | vi | K | Matches English; states unsaved outcome and cause; terms consistent. |  |
| `studioTgUpdateAllPresetNote` | ko | K | Matches English scope statement; terms 프리셋, 캐릭터, 모듈 consistent. |  |
| `studioTgUpdateAllPresetNote` | ja | K | Matches English scope statement; terms consistent. |  |
| `studioTgUpdateAllPresetNote` | cn | K | Matches English scope statement; terms 预设/提示词 consistent. |  |
| `studioTgUpdateAllPresetNote` | zh-Hant | K | Matches English scope statement; 預設集 is the locale's preset term. |  |
| `studioTgUpdateAllPresetNote` | de | K | Matches English scope statement; terms Voreinstellungen and Prompts consistent with locale. |  |
| `studioTgUpdateAllPresetNote` | es | K | Matches English scope statement; preset term consistent. |  |
| `studioTgUpdateAllPresetNote` | vi | K | Matches English scope statement; 'cài đặt trước' is the file's term for presets. |  |
| `studioTgUpdateRecheck` | ko | K | Matches English meaning and remedy; no unguaranteed claim. |  |
| `studioTgUpdateRecheck` | ja | K | Matches English, register consistent, remedy kept. |  |
| `studioTgUpdateRecheck` | cn | K | Matches English; remedy preserved, 请 before imperative is standard register. |  |
| `studioTgUpdateRecheck` | zh-Hant | K | Matches English; screen-reader announcement, 請 before remedy is standard. |  |
| `studioTgUpdateRecheck` | de | K | Matches English; du imperative matches the Studio screen (studioTgCarryRecheck, studioTgCombinedHint use du throughout). |  |
| `studioTgUpdateRecheck` | es | K | Matches English; tú register consistent with neighbours. |  |
| `studioTgUpdateRecheck` | vi | K | Faithful; clear remedy and cause. |  |
| `studioTgUpdated` | ko | K | Count with unit 곳 matches 사용처 wording used in sibling keys; n=1 reads fine in Korean. |  |
| `studioTgUpdated` | ja | K | Count preserved; Japanese needs no plural branch; past tense matches landed writes. |  |
| `studioTgUpdated` | cn | K | Count preserved; Chinese has no plural, 处 matches neighbouring 使用处 term. |  |
| `studioTgUpdated` | zh-Hant | K | Matches English count; Chinese needs no plural branch. |  |
| `studioTgUpdated` | vi | K | Count preserved; Vietnamese needs no plural branch, 'nơi dùng' consistent with sibling keys. |  |
| `studioTgUsesAlsoUpdate` | ko | K | Short checkbox label, matches English, interpolation intact. |  |
| `studioTgUsesAlsoUpdate` | ja | K | Concise checkbox label, matches English, interpolation intact. |  |
| `studioTgUsesAlsoUpdate` | cn | K | Matches English, owner interpolation intact, concise for checkbox label. |  |
| `studioTgUsesAlsoUpdate` | zh-Hant | K | Matches English, short checkbox label. |  |
| `studioTgUsesAlsoUpdate` | de | K | Accurate, short checkbox label with owner interpolation intact. |  |
| `studioTgUsesAlsoUpdate` | es | K | Matches English; short checkbox label, interpolation intact. |  |
| `studioTgUsesAlsoUpdate` | vi | K | Matches English checkbox label, interpolation intact. |  |
| `studioTgUsesDuplicateCharacter` | ko | K | Matches English cause and 'not checked' outcome. |  |
| `studioTgUsesDuplicateCharacter` | ja | K | Matches English and the known cause. |  |
| `studioTgUsesDuplicateCharacter` | cn | K | Matches English meaning and states the known cause without extra claims. |  |
| `studioTgUsesDuplicateCharacter` | zh-Hant | K | Matches English cause and outcome. |  |
| `studioTgUsesDuplicateCharacter` | de | K | Matches English; states known cause and that text was not checked. |  |
| `studioTgUsesDuplicateCharacter` | es | K | Matches English; cause and not-checked outcome preserved. |  |
| `studioTgUsesDuplicateCharacter` | vi | K | Matches English; cause and not-checked outcome preserved. |  |
| `studioTgUsesMore` | ko | K | Short overflow line matching English; unit 개 is adequate for a remainder count. |  |
| `studioTgUsesMore` | ja | K | Matches English; natural counter for remaining items. |  |
| `studioTgUsesMore` | cn | K | Matches English; count preserved, 处 consistent with sibling use-count strings. |  |
| `studioTgUsesMore` | zh-Hant | K | Matches English; 處 consistent with sibling uses strings. |  |
| `studioTgUsesMore` | de | K | Correct 'und n weitere' for the remainder count; interpolation intact. |  |
| `studioTgUsesMore` | es | K | Matches English; interpolation intact and works for any n. |  |
| `studioTgUsesMore` | vi | K | Matches English; count preserved. |  |
| `studioTgUsesNotLoaded` | ko | K | Matches English; interpolation and 은(는) particle correct. |  |
| `studioTgUsesNotLoaded` | ja | K | Matches English, no unguaranteed claim. |  |
| `studioTgUsesNotLoaded` | cn | K | Matches English, no unguaranteed claim. |  |
| `studioTgUsesNotLoaded` | zh-Hant | K | Matches English, interpolation intact. |  |
| `studioTgUsesNotLoaded` | de | K | Matches English; interpolation intact. |  |
| `studioTgUsesNotLoaded` | es | K | Matches English meaning and outcome. |  |
| `studioTgUsesNotLoaded` | vi | K | Matches English; name interpolation intact. |  |
| `studioTgUsesOutside` | ko | K | Matches English list of unchecked scopes; Latin 'Studio' is used in neighbouring Studio keys. |  |
| `studioTgUsesOutside` | ja | K | Complete list matches English scope statement. |  |
| `studioTgUsesOutside` | cn | K | Matches English; 世界书 consistent with cn lorebook term. |  |
| `studioTgUsesOutside` | zh-Hant | K | Matches English list; Lorebook is the locale's established term. |  |
| `studioTgUsesOutside` | de | K | Matches English; Lore-Buch term consistent with locale, all listed exclusions kept. |  |
| `studioTgUsesOutside` | es | K | Matches English scope list; Studio/Estudio and lorebook terms are mixed across the file, so no clear inconsistency to fix. |  |
| `studioTgUsesOutside` | vi | A | Inconsistent term: Studio screens in vi use 'Lorebook' (studioKindLore, studioLoreTest*), not 'sách truyền thuyết'. | ...kiểm tra: cài đặt trước, sách truyền thuyết của cuộc trò chuyện, nhân vật khác, mô-đun đang tắt và các trường Studio không hiển thị, chẳng hạn khóa của sách truyền thuyế... -> ...kiểm tra: cài đặt trước, Lorebook của cuộc trò chuyện, nhân vật khác, mô-đun đang tắt và các trường Studio không hiển thị, chẳng hạn khóa của Lorebook. |
| `studioTgUsesRename` | ko | K | Matches English heading and both interpolations. |  |
| `studioTgUsesRename` | ja | K | Matches English; both interpolations present. |  |
| `studioTgUsesRename` | cn | K | Matches English; both interpolations kept, terms consistent. |  |
| `studioTgUsesRename` | zh-Hant | K | Matches English, interpolations intact. |  |
| `studioTgUsesRename` | de | K | Matches English; interpolations intact. |  |
| `studioTgUsesRename` | es | K | Matches English; both interpolations intact. |  |
| `studioTgUsesRename` | vi | K | Matches English; both interpolations intact. |  |
| `studioTgUsesSharedId` | ko | K | Matches English cause and outcome. |  |
| `studioTgUsesSharedId` | ja | K | Matches English and known cause. |  |
| `studioTgUsesSharedId` | cn | K | Matches English meaning and cause. |  |
| `studioTgUsesSharedId` | zh-Hant | K | Matches English cause and outcome. |  |
| `studioTgUsesSharedId` | de | K | Matches English; interpolation intact. |  |
| `studioTgUsesSharedId` | es | K | Matches English; cause and not-checked outcome preserved. |  |
| `studioTgUsesSharedId` | vi | K | Matches English; cause and not-checked outcome preserved. |  |
| `studioTgUsesSkipped` | ko | K | Matches English, n uses left unchanged; no plural split needed in Korean. |  |
| `studioTgUsesSkipped` | ja | K | Matches English; n preserved; Japanese has no plural. |  |
| `studioTgUsesSkipped` | cn | K | Matches English; n and key interpolations preserved, no plural needed in Chinese. |  |
| `studioTgUsesSkipped` | zh-Hant | K | Matches English; uses left unchanged preserved. |  |
| `studioTgUsesSkipped` | de | K | Matches English with correct singular/plural forms; unchanged-by-default meaning preserved. |  |
| `studioTgUsesSkipped` | es | K | Matches English including singular/plural branch; uses left unchanged is preserved. |  |
| `studioTgUsesSkipped` | vi | K | Matches English; count and 'left unchanged' outcome preserved, no plural needed in Vietnamese. |  |
| `studioTgUsesWhyLiteral` | ko | K | Matches English reason; terminology 매크로 is standard. |  |
| `studioTgUsesWhyLiteral` | ja | K | Matches English reason text. |  |
| `studioTgUsesWhyLiteral` | cn | K | Matches English; 宏 is the established term. |  |
| `studioTgUsesWhyLiteral` | zh-Hant | K | Matches English reason; 巨集 is standard term. |  |
| `studioTgUsesWhyLiteral` | de | K | Matches English reason fragment; accurate. |  |
| `studioTgUsesWhyLiteral` | es | K | Matches English reason fragment; 'macros' term kept. |  |
| `studioTgUsesWhyLiteral` | vi | K | Matches English reason fragment. |  |
| `studioTgUsesWillChange` | ko | K | Ko already has unit 곳 and no plural form; matches new English, future tense reads as preview. |  |
| `studioTgUsesWillChange` | ja | K | ja has counter 件 and future tense 変わります; matches the new English singular/plural meaning without a plural branch. |  |
| `studioTgUsesWillChange` | cn | K | cn already has unit 处 and future 将改为; English singular/plural has no Chinese counterpart. Matches new English. |  |
| `studioTgUsesWillChange` | zh-Hant | K | New English adds the unit noun and singular; zh-Hant already has unit 處 and preview future tense, no plural form needed. |  |
| `studioTgUsesWillChange` | de | A | New English adds the unit noun 'use' with n===1 singular branch; German lacked a unit and had wrong number agreement at 1. | (owner, n) => &#96;${owner}: ${n} werden auf den neuen Sch... -> (owner: string, n: number) => n === 1 ? &#96;${owner}: 1 Verwendung wird auf den neuen Schlüssel umgestellt&#96; : &#96;${owner}: ${n} Verwendungen werden auf den neuen ...... |
| `studioTgUsesWillChange` | es | A | New English adds unit noun and singular branch; es lacked 'usos' and had '1 cambiarán' agreement problem. | (owner, n) => &#96;${owner}: ${n} cambiarán a la clave nue... -> (owner: string, n: number) => n === 1 ? &#96;${owner}: 1 uso cambiará a la clave nueva&#96; : &#96;${owner}: ${n} usos cambiarán a la clave nue... |
| `studioTgUsesWillChange` | vi | K | vi has no singular/plural; unit noun 'nơi' and future tense match the new English preview meaning. |  |
| `studioToastRestoredFmNotice` | ko | K | Matches English and uses maintainer's term 첫 메시지. |  |
| `studioToastRestoredFmNotice` | ja | K | Matches English meaning and distinction. |  |
| `studioToastRestoredFmNotice` | cn | K | Matches English; 初始消息 consistent with sibling studioToastRestored in cn. |  |
| `studioToastRestoredFmNotice` | zh-Hant | K | Matches English; 開局訊息 is the locale's first-message term (45 uses). |  |
| `studioToastRestoredFmNotice` | de | K | Matches English; Erstnachricht is consistent and the default-first-message consequence is kept. |  |
| `studioToastRestoredFmNotice` | es | K | Matches English; 'primer mensaje' term consistent. |  |
| `studioToastRestoredFmNotice` | vi | K | Matches English; 'tin nhắn đầu tiên' is the file's first-message term. |  |
| `studioTruncated` | ko | K | Matches English, interpolation intact, compact for a note. |  |
| `studioTruncated` | ja | K | Matches English; n kept. |  |
| `studioTruncated` | cn | K | Matches English; n kept. Display-only claim preserved. |  |
| `studioTruncated` | zh-Hant | K | Matches English, display-only cut preserved. |  |
| `studioTruncated` | de | K | Matches English; n interpolation intact. |  |
| `studioTruncated` | es | K | Matches English; display-only cut stated, interpolation intact. |  |
| `studioTruncated` | vi | K | Matches English; n preserved. |  |
| `studioZipClash` | ko | K | Matches English with singular/plural branches preserved; register matches other studioZip* strings. |  |
| `studioZipClash` | ja | K | Matches English, count kept; no plural needed in Japanese. |  |
| `studioZipClash` | cn | K | Matches English, singular/plural branch retained, 素材 used for asset. |  |
| `studioZipClash` | zh-Hant | K | Matches English with singular and plural forms; 素材 consistent for asset. |  |
| `studioZipClash` | de | K | Matches English; singular and plural branches correct, Asset term consistent. |  |
| `studioZipClash` | es | K | Matches English with correct singular/plural; 'recurso' used for asset consistently. |  |
| `studioZipClash` | vi | K | Matches English singular and plural branches. |  |
| `studioZipExportPicked` | ko | K | Short button label matching English. |  |
| `studioZipExportPicked` | ja | K | Button label matches English with count. |  |
| `studioZipExportPicked` | cn | K | Matches English; n preserved, button label concise. |  |
| `studioZipExportPicked` | zh-Hant | K | Matches English button label. |  |
| `studioZipExportPicked` | de | K | Short button label matching English; n intact. |  |
| `studioZipExportPicked` | es | K | Matches English button label; n is the selected row count as in English. |  |
| `studioZipExportPicked` | vi | K | Matches English button label. |  |
| `studioZipExported` | ko | A | New English adds n===0 branch 'Nothing exported, m left out'; ko must say no file was exported. | (n, m) => (m === 0 ? (n === 1 ? "파일 1개를 내보냈어요" : &#96;파일 ${n}개를 내보냈어요&#96;) : &#96;${n}개를 내보냈고 ${m}개... -> (n: number, m: number) => (m === 0 ? (n === 1 ? "파일 1개를 내보냈어요" : &#96;파일 ${n}개를 내보냈어요&#96;) : n === 0 ? &#96;내보낸 파일이 없고 ${m}개는 제외했어요&#96; : &#96;${n}개를 내보냈고 ${m}개... |
| `studioZipExported` | ja | A | New English adds n=0 branch 'Nothing exported, m left out'; ja said exported 0 though nothing was saved. | (n, m) => (m === 0 ? (n === 1 ? "1 件のファイルをエクスポートしました" : &#96;${n} 件のファイルをエクスポートしました&#96;) : &#96;${n} 件をエクスポートしました... -> (n: number, m: number) => (m === 0 ? (n === 1 ? "1 件のファイルをエクスポートしました" : &#96;${n} 件のファイルをエクスポートしました&#96;) : n === 0 ? &#96;エクスポートされたファイルはありません(${m} 件は除外)&#96; : &#96;${n...... |
| `studioZipExported` | cn | A | New English adds n=0 branch (nothing exported); cn lacked it. Also full-width comma per cn punctuation. | (n, m) => (m === 0 ? (n === 1 ? "已导出 1 个文件" : &#96;已导出 ${n} 个文件&#96;) : &#96;已导出 ${n} 个,${m} 个被排除&#96;) -> (n: number, m: number) => (m === 0 ? (n === 1 ? "已导出 1 个文件" : &#96;已导出 ${n} 个文件&#96;) : n === 0 ? &#96;未导出任何文件，${m} 个被排除&#96; : &#96;已导出 ${n} 个，${m} 个被排除&#96;) |
| `studioZipExported` | zh-Hant | A | New English adds an n=0 branch (nothing exported); also fixes half-width comma to full-width punctuation. | (n, m) => (m === 0 ? (n === 1 ? "已匯出 1 個檔案" : &#96;已匯出 ${n} 個檔案&#96;) : &#96;已匯出 ${n} 個,${m} 個被排除&#96;) -> (n: number, m: number) => (m === 0 ? (n === 1 ? "已匯出 1 個檔案" : &#96;已匯出 ${n} 個檔案&#96;) : n === 0 ? &#96;未匯出任何檔案，${m} 個被排除&#96; : &#96;已匯出 ${n} 個，${m} 個被排除&#96;) |
| `studioZipExported` | de | A | New English adds n===0 branch 'Nothing exported'; German would say '0 exportiert' though no file was saved. | (n, m) => (m === 0 ? (n === 1 ? "1 Datei exportiert" : &#96;${n} Dateien exportiert&#96;) : &#96;${n} exportiert, ... -> (n: number, m: number) => (m === 0 ? (n === 1 ? "1 Datei exportiert" : &#96;${n} Dateien exportiert&#96;) : n === 0 ? &#96;Nichts exportiert, ${m} ausgelassen&#96; : &#9...... |
| `studioZipExported` | es | A | Gate 2: with one file left out the text said "1 omitidos" (reachable: studioImport.svelte.ts calls it with skipped.length); both branches n... | ...on ${n} archivos&#96;) : &#96;Se exportaron ${n}, ${m} omitidos&#96;) -> ...on ${n} archivos&#96;) : n === 0 ? &#96;No se exportó nada, ${m} ${m === 1 ? "omitido" : "omitidos"}&#96; : &#96;${n === 1 ? "Se exportó 1" : &#96;Se exportaron ${n}&#96... |
| `studioZipExported` | vi | A | New English adds n === 0 branch (nothing exported); vi would say 'Đã xuất 0'. Branch added, signature kept. | (n, m) => (m === 0 ? (n === 1 ? "Đã xuất 1 tệp" : &#96;Đã xuất ${n} tệp&#96;) : &#96;Đã xuất ${n}, ${m... -> (n: number, m: number) => (m === 0 ? (n === 1 ? "Đã xuất 1 tệp" : &#96;Đã xuất ${n} tệp&#96;) : n === 0 ? &#96;Không xuất tệp nào, ${m} bị loại&#96; : &#96;Đã xuất ${n},...... |
| `studioZipImported` | ko | K | Matches English branches; 추가했어요 consistent with sibling studioZip* register. |  |
| `studioZipImported` | ja | K | Matches English, counts and left-out distinction preserved. |  |
| `studioZipImported` | cn | A | Half-width comma in running Chinese text; cn punctuation elsewhere is full-width. Meaning and interpolations unchanged. | (n, m) => (m === 0 ? (n === 1 ? "已从 ZIP 添加 1 个文件" : &#96;已从 ZIP 添加 ${n} 个文件&#96;) : &#96;已从 ZIP 添加 ${n} 个,${m} 个被排除&#96;) -> (n: number, m: number) => (m === 0 ? (n === 1 ? "已从 ZIP 添加 1 个文件" : &#96;已从 ZIP 添加 ${n} 个文件&#96;) : &#96;已从 ZIP 添加 ${n} 个，${m} 个被排除&#96;) |
| `studioZipImported` | zh-Hant | A | Half-width comma between clauses; the locale uses full-width punctuation throughout (inconsistent punctuation). | (n, m) => (m === 0 ? (n === 1 ? "已從 ZIP 新增 1 個檔案" : &#96;已從 ZIP 新增 ${n} 個檔案&#96;) : &#96;已從 ZIP 新增 ${n} 個,${m} 個被排除&#96;) -> (n: number, m: number) => (m === 0 ? (n === 1 ? "已從 ZIP 新增 1 個檔案" : &#96;已從 ZIP 新增 ${n} 個檔案&#96;) : &#96;已從 ZIP 新增 ${n} 個，${m} 個被排除&#96;) |
| `studioZipImported` | de | K | Matches English with correct plural branches and both counts. |  |
| `studioZipImported` | es | K | Matches English; (n,m) branches preserved. 'Se añadieron 1 del ZIP' for n=1 with omissions mirrors English phrasing. |  |
| `studioZipImported` | vi | K | Matches English; counts and left-out count preserved. |  |
| `studioZipLarge` | ko | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; export total is a lower bound. Signature typed as in ko.t... | (mb) => &#96;이 압축 파일은 약 ${mb}MB예요. 계속할까요?&#96; -> (mb: number) => &#96;파일 크기 합계가 최소 ${mb}MB예요. 계속할까요?&#96; |
| `studioZipLarge` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least' (lower bound on export); current says 'about'. | (mb) => &#96;このアーカイブは約 ${mb} MB です。続行しますか?&#96; -> (mb: number) => &#96;ファイルの合計サイズは${mb} MB 以上です。続行しますか？&#96; |
| `studioZipLarge` | cn | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; current says 'about' (understates export). | (mb) => &#96;此压缩包约 ${mb} MB。是否继续?&#96; -> (mb: number) => &#96;这些文件共至少 ${mb} MB。是否继续？&#96; |
| `studioZipLarge` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; current 約 states an approximation, not a lower bound. | (mb) => &#96;此壓縮檔約 ${mb} MB。要繼續嗎?&#96; -> (mb: number) => &#96;檔案總計至少 ${mb} MB。要繼續嗎？&#96; |
| `studioZipLarge` | de | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least'; lower bound on export. Signature keeps (mb: number). | (mb) => &#96;Dieses Archiv ist etwa ${mb} MB groß. Fortfahren?&#96; -> (mb: number) => &#96;Die Dateien sind zusammen mindestens ${mb} MB groß. Fortfahren?&#96; |
| `studioZipLarge` | es | A | Gate 2 follow-up of the maintainer-approved English: New English says at least N MB (lower bound on export); 'unos' read as approximate. | (mb) => &#96;Este archivo pesa unos ${mb} MB. ¿Continuar?&#96; -> (mb: number) => &#96;Los archivos suman al menos ${mb} MB. ¿Continuar?&#96; |
| `studioZipLarge` | vi | A | Gate 2 follow-up of the maintainer-approved English: New English says 'at least' (lower bound on export); 'khoảng' says approximate. Signat... | (mb) => &#96;Tệp lưu trữ này khoảng ${mb} MB. Tiếp tục?&#96; -> (mb: number) => &#96;Các tệp có tổng dung lượng ít nhất ${mb} MB. Tiếp tục?&#96; |
| `studioZipSkipMore` | ko | K | Matches English overflow line. |  |
| `studioZipSkipMore` | ja | K | Matches English remaining count. |  |
| `studioZipSkipMore` | cn | K | Matches English; 项 fits mixed entry list. |  |
| `studioZipSkipMore` | zh-Hant | K | Matches English; 項 consistent with sibling skipped-entry wording. |  |
| `studioZipSkipMore` | de | K | Correct remainder wording, interpolation intact. |  |
| `studioZipSkipMore` | es | K | Matches English; interpolation intact. |  |
| `studioZipSkipMore` | vi | K | Matches English; count preserved. |  |
| `studioZipSkipReason` | ko | K | All nine reasons match English meaning, including the catch-all 손상되었거나 읽을 수 없음; switch structure intact. |  |
| `studioZipSkipReason` | ja | K | All nine reasons match English; concise phrases suit the toast list. |  |
| `studioZipSkipReason` | cn | K | All nine reasons match English, including the catch-all damaged or unreadable; terms consistent. |  |
| `studioZipSkipReason` | zh-Hant | K | All nine reasons match English meaning, Traditional characters correct. |  |
| `studioZipSkipReason` | de | K | All reasons match English, switch structure intact, default covers unclassified failures. |  |
| `studioZipSkipReason` | es | K | Each reason matches English; 'recurso' and 'archivo comprimido' terms consistent with neighbours. |  |
| `studioZipSkipReason` | vi | K | All nine reasons match English; switch structure intact. |  |
| `supaDesc` | ko | K | Matches English; 수파메모리 is the established ko term for SupaMemory across the file. |  |
| `supaDesc` | ja | K | Matches English meaning; term SupaMemory preserved. |  |
| `supaDesc` | cn | K | Matches English closely enough; 摘要数据 and 长期记忆 consistent, no consequence lost. |  |
| `supaDesc` | zh-Hant | K | Matches English meaning; slightly stiff but accurate, not a taste rewrite. |  |
| `supaDesc` | de | K | Matches English meaning; static description, product name kept. |  |
| `supaDesc` | es | K | Matches English meaning; term SupaMemory kept. |  |
| `supaDesc` | vi | K | Matches English meaning; 'mô hình' not involved. |  |
| `taskParamModes.byModelNote` | ko | K | Follows English faithfully; terms 개별 and 모델별로 매개변수 분리 match the file's own labels. |  |
| `taskParamModes.byModelNote` | ja | K | English unchanged; ja matches it including the ambiguous last sentence. English defect: 'turns this on' sets the general flag, not the by-m... |  |
| `taskParamModes.byModelNote` | cn | K | English unchanged; cn matches it faithfully, no unguaranteed claim. English ambiguity of final sentence reported separately. |  |
| `taskParamModes.byModelNote` | zh-Hant | K | English unchanged; locale matches its meaning and request behavior, no unguaranteed claim. |  |
| `taskParamModes.byModelNote` | de | R | de mirrors English faithfully; final sentence 'turns this on' is ambiguous (sets general separate-parameters flag, not the by-model switch)... |  |
| `taskParamModes.byModelNote` | es | K | Matches unchanged English; the 'turns this on' ambiguity is an English source issue, not an es fault. |  |
| `taskParamModes.byModelNote` | vi | K | Faithful, task names match vi labels (emotionImage, translator, others); all consequences preserved, uses 'mô hình'. |  |
| `themePackAttribution` | ko | K | Label matches English; 출처 표기 is an adequate established term. |  |
| `themePackAttribution` | ja | K | Label understandable with the クレジット gloss; taste-only otherwise. |  |
| `themePackAttribution` | cn | K | 署名 is the standard rendering of attribution (CC term) and is consistent across the pack details. |  |
| `themePackAttribution` | zh-Hant | K | Matches English; 署名 is acceptable for credit line. |  |
| `themePackAttribution` | de | K | Urheberhinweis is an established term for attribution; matches English. |  |
| `themePackAttribution` | es | K | Matches English; 'Atribución' is the standard term. |  |
| `themePackAttribution` | vi | K | 'Ghi công' is an established term for attribution and matches English. |  |
| `themePackBroken` | ko | A | Follow new English limiting removal to custom packs; verifiers' single-space fix adopted; 삭제 matches button label, 직접 추가 matches customMode... | (name, reason) => &#96;테마 팩 "${name}"을(를) 적용하지 않았어요: ${reason}. 팩은 그대로 보관돼 있으며, 더 필요하지 않다면 여기에서 삭제할 수 있어... -> (name: string, reason: string) => &#96;테마 팩 "${name}"을(를) 적용하지 않았어요: ${reason}. 팩은 그대로 보관돼 있으며, 직접 추가한 팩이고 더 필요하지 않다면 여기에서 삭제할 수 있어... |
| `themePackBroken` | ja | A | English changed: remove remedy now limited to custom packs; ja must say so. | (name, reason) => &#96;テーマパック「${name}」は適用されませんでした: ${reason}。パックは保持されています。不要な場合はここで削除してください。&#96; -> (name: string, reason: string) => &#96;テーマパック「${name}」は適用されませんでした: ${reason}。パックは保持されています。不要なカスタムパックの場合は、ここで削除してください。&#96; |
| `themePackBroken` | cn | A | English changed: remove remedy now limited to custom packs; current cn says remove for any pack. | (name, reason) => &#96;主题包“${name}”未被应用：${reason}。它已被保留；如果不再需要，可在此处将其移除。&#96; -> (name: string, reason: string) => &#96;主题包“${name}”未被应用：${reason}。它已被保留；如果这是不再需要的自定义主题包，可在此处将其移除。&#96; |
| `themePackBroken` | zh-Hant | A | New English limits removal to custom packs; locale must say so. | (name, reason) => &#96;主題包「${name}」未套用：${reason}。它仍被保留；若不再需要，請在此處移除。&#96; -> (name: string, reason: string) => &#96;主題包「${name}」未套用：${reason}。它仍被保留；若這是不再需要的自訂主題包，請在此處移除。&#96; |
| `themePackBroken` | de | A | English changed: remove remedy now applies only to custom packs; de must say so. Sie register, signature and interpolations kept. | (name, reason) => &#96;Das Design-Paket „${name}“ wurde nicht angewendet: ${reason}. Es bleibt gespeichert; entfernen Sie es hier, wenn Sie es nicht mehr brauchen.&#96; -> (name: string, reason: string) =>         &#96;Das Design-Paket „${name}“ wurde nicht angewendet: ${reason}. Es bleibt gespeichert; falls es ein benutzerdefiniertes Pake... |
| `themePackBroken` | es | A | English changed: remove remedy now applies only to custom packs; es must say so. | (name, reason) => &#96;El paquete de tema "${name}" no se aplicó: ${reason}. Se conserva; quítalo aquí si ya no lo necesitas.&#96; -> (name: string, reason: string) => &#96;El paquete de tema "${name}" no se aplicó: ${reason}. Se conserva; si es un paquete personalizado que ya no necesitas, quítalo aqu... |
| `themePackBroken` | vi | A | New English adds 'if it is a custom pack you no longer need'; vi still says remove for any pack. | (name, reason) => &#96;Gói chủ đề \"${name}\" chưa được áp dụng: ${reason}. Gói vẫn được giữ lại; hãy xóa nó tại đây nếu bạn không cần nữa.&#96; -> (name: string, reason: string) => &#96;Gói chủ đề \"${name}\" chưa được áp dụng: ${reason}. Gói vẫn được giữ lại; nếu đây là gói tùy chỉnh mà bạn không cần nữa, hãy xóa ... |
| `themePackBusy` | ko | K | Matches English outcome and remedy. |  |
| `themePackBusy` | ja | K | Matches English, states problem and remedy. |  |
| `themePackBusy` | cn | K | Matches English, remedy kept, 请 before imperative is standard. |  |
| `themePackBusy` | zh-Hant | K | Matches English, remedy preserved. |  |
| `themePackBusy` | de | K | Matches English; Sie register consistent with theme pack screen; remedy kept. |  |
| `themePackBusy` | es | K | Matches English; cause and remedy preserved. |  |
| `themePackBusy` | vi | K | Matches English; cause and remedy preserved. |  |
| `themePackColoursHeld` | ko | K | Matches English, file list interpolation and chat.css token intact. |  |
| `themePackColoursHeld` | ja | K | Matches English; file names and chat.css preserved. |  |
| `themePackColoursHeld` | cn | K | Matches English; files interpolation and chat.css kept, terms consistent with themePackShowsNothing. |  |
| `themePackColoursHeld` | zh-Hant | K | Matches English, chat.css token intact. |  |
| `themePackColoursHeld` | de | K | Matches English; files interpolation and chat.css intact. |  |
| `themePackColoursHeld` | es | K | Matches English; chat.css and files interpolation intact. |  |
| `themePackColoursHeld` | vi | K | Matches English; files and chat.css preserved. |  |
| `themePackDetailsFor` | ko | K | Aria label; 상세 정보 matches visible themePackDetails label. |  |
| `themePackDetailsFor` | ja | K | Short accessible name, matches English. |  |
| `themePackDetailsFor` | cn | K | Matches themePackDetails 详细信息 and English aria label. |  |
| `themePackDetailsFor` | zh-Hant | K | Short accessible label, matches English. |  |
| `themePackDetailsFor` | de | K | Effective aria label, Details matches visible themePackDetails. |  |
| `themePackDetailsFor` | es | K | Matches English aria label; short and effective. |  |
| `themePackDetailsFor` | vi | K | Matches English aria label. |  |
| `themePackFontLicense` | ko | K | Pure file: license format, identical to English structure. |  |
| `themePackFontLicense` | ja | K | Pure formatting, identical to English. |  |
| `themePackFontLicense` | cn | K | Pure formatting, full-width colon consistent with cn. |  |
| `themePackFontLicense` | zh-Hant | K | Pure formatting with full-width colon, consistent with locale. |  |
| `themePackFontLicense` | de | K | Pure file: license formatting, correct. |  |
| `themePackFontLicense` | es | K | Pure 'file: license' formatting, identical to English. |  |
| `themePackFontLicense` | vi | K | Pure file: license format, identical to English. |  |
| `themePackInstalled` | ko | K | Matches English; straight quotes and interpolation preserved. |  |
| `themePackInstalled` | ja | K | Matches English; quote marks and name intact. |  |
| `themePackInstalled` | cn | K | Matches English, name interpolation and curly-quote local style preserved. |  |
| `themePackInstalled` | zh-Hant | K | Matches English, quoting and interpolation intact. |  |
| `themePackInstalled` | de | K | Matches English with German quotation marks. |  |
| `themePackInstalled` | es | K | Matches English; straight quotes and interpolation intact. |  |
| `themePackInstalled` | vi | K | Matches English; escaped quotes render as plain quotes in the template literal. |  |
| `themePackInstalledWithNotes` | ko | K | Heading matches English; 참고 사항 is a fine term. |  |
| `themePackInstalledWithNotes` | ja | K | Matches English heading with sheet interpolation. |  |
| `themePackInstalledWithNotes` | cn | K | Matches English heading; 备注 consistent with sibling warnings heading style. |  |
| `themePackInstalledWithNotes` | zh-Hant | K | Matches English heading. |  |
| `themePackInstalledWithNotes` | de | K | Matches English heading; interpolation intact. |  |
| `themePackInstalledWithNotes` | es | K | Matches English heading; 'Notas' fine. |  |
| `themePackInstalledWithNotes` | vi | K | Matches English heading line. |  |
| `themePackLicense` | ko | K | Short detail label, matches English. |  |
| `themePackLicense` | ja | K | Standard label, matches English. |  |
| `themePackLicense` | cn | K | 许可证 consistent with themePackFonts; matches English. |  |
| `themePackLicense` | zh-Hant | K | Matches English label. |  |
| `themePackLicense` | de | K | Short label, matches English. |  |
| `themePackLicense` | es | K | Matches English label line. |  |
| `themePackLicense` | vi | K | Matches English; standard term. |  |
| `themePackLintLine` | ko | K | Pure formatting of selector, property and reason; identical to English. |  |
| `themePackLintLine` | ja | K | Pure formatting, identical to English. |  |
| `themePackLintLine` | cn | K | Pure formatting; full-width colon matches cn convention. |  |
| `themePackLintLine` | zh-Hant | K | Pure formatting, interpolations exact, full-width colon consistent. |  |
| `themePackLintLine` | de | K | Pure formatting identical in structure to English. |  |
| `themePackLintLine` | es | K | Pure formatting identical to English. |  |
| `themePackLintLine` | vi | K | Pure formatting identical to English. |  |
| `themePackRowHelp` | ko | K | Matches English incl. all four interpolations and gating conditions; 스튜디오 matches the setting label studioTitle. |  |
| `themePackRowHelp` | ja | K | Faithful to English; all four interpolations and switch conditions preserved. |  |
| `themePackRowHelp` | cn | K | Matches English; all four arguments and scope distinctions preserved, terms consistent with cn file. |  |
| `themePackRowHelp` | zh-Hant | K | Matches English, all four interpolations and scope statements preserved. |  |
| `themePackRowHelp` | de | K | Matches English, all four interpolations and switch conditions kept; Sie consistent with this screen. |  |
| `themePackRowHelp` | es | K | Matches English content and all four interpolations; page names mix Configuración/Ajustes but classic page name is an argument, not a clear... |  |
| `themePackRowHelp` | vi | K | Faithful to English; all four interpolations and the switch conditions preserved. |  |
| `themePackSize` | ko | K | Short detail label, matches English. |  |
| `themePackSize` | ja | K | Standard label, matches English. |  |
| `themePackSize` | cn | K | Matches English; 大小 is an established label. |  |
| `themePackSize` | zh-Hant | K | Matches English label. |  |
| `themePackSize` | de | K | Short label, matches English. |  |
| `themePackSize` | es | K | Matches English label line. |  |
| `themePackSize` | vi | K | Matches English. |  |
| `themePackSkippedAreas` | ko | A | Inconsistent term: studioTitle and themePackRowHelp use 스튜디오; Latin Studio names the same UI object. Only the term changes. | (files) => &#96;이 팩에는 ${files}도 들어 있어요. 이 버전은 새 채팅 화면, Studio, 새 설정 화면, 홈, 그리고 그 위에 뜨는... -> (files: string) => &#96;이 팩에는 ${files}도 들어 있어요. 이 버전은 새 채팅 화면, 스튜디오, 새 설정 화면, 홈, 그리고 그 위에 뜨는... |
| `themePackSkippedAreas` | ja | A | Inconsistent term: studioTitle and themePackRowHelp use スタジオ; Latin Studio names the same UI object. Only the term changes. | (files) => &#96;このパックには${files}も含まれています。このバージョンでは新しいチャット画面、Studio、新しい設定画面、ホーム、およびそれらの上に表示さ... -> (files: string) => &#96;このパックには${files}も含まれています。このバージョンでは新しいチャット画面、スタジオ、新しい設定画面、ホーム、およびそれらの上に表示さ... |
| `themePackSkippedAreas` | cn | A | Inconsistent term: studioTitle and themePackRowHelp use 工作室; Latin Studio names the same UI object. Only the term changes. | (files) => &#96;此包还包含 ${files}。此版本仅为新的聊天界面、Studio、新的设置界面、主页以及叠在它们上方的弹窗换肤；这些部分会随主题包一并保留。&#96; -> (files: string) => &#96;此包还包含 ${files}。此版本仅为新的聊天界面、工作室、新的设置界面、主页以及叠在它们上方的弹窗换肤；这些部分会随主题包一并保留。&#96; |
| `themePackSkippedAreas` | zh-Hant | A | Inconsistent term: studioTitle and themePackRowHelp use 工作室; Latin Studio names the same UI object. Only the term changes. | (files) => &#96;此主題包還包含 ${files}。此版本僅為新聊天畫面、Studio、新設定畫面、首頁以及疊在它們上方的彈窗套用主題；這些部分會隨主題包一併保留。&#96; -> (files: string) => &#96;此主題包還包含 ${files}。此版本僅為新聊天畫面、工作室、新設定畫面、首頁以及疊在它們上方的彈窗套用主題；這些部分會隨主題包一併保留。&#96; |
| `themePackSkippedAreas` | de | K | Matches English, including that skipped parts are kept with the pack. |  |
| `themePackSkippedAreas` | es | K | Matches English; stored-but-not-applied outcome preserved. |  |
| `themePackSkippedAreas` | vi | K | Matches English; kept-but-not-applied outcome preserved. |  |
| `themePackVersion` | ko | K | Short detail label, matches English. |  |
| `themePackVersion` | ja | K | Standard label, matches English. |  |
| `themePackVersion` | cn | K | Matches English, standard label. |  |
| `themePackVersion` | zh-Hant | K | Matches English label. |  |
| `themePackVersion` | de | K | Short label, matches English. |  |
| `themePackVersion` | es | K | Matches English label line. |  |
| `themePackVersion` | vi | K | Matches English. |  |
| `toolApprovalDiffCounts` | ko | K | Matches English counts, no plural needed in Korean, interpolations intact. |  |
| `toolApprovalDiffCounts` | ja | K | Matches English, counts correct, no plural issue in Japanese. |  |
| `toolApprovalDiffCounts` | cn | K | Matches English counts; Chinese needs no plural; no unguaranteed claim. |  |
| `toolApprovalDiffCounts` | zh-Hant | K | Matches English counts; no plural issue in zh-Hant. |  |
| `toolApprovalDiffCounts` | de | K | Matches English with correct singular/plural; no unguaranteed claim. |  |
| `toolApprovalDiffCounts` | es | A | Plural bug: removed count of 1 renders '1 eliminadas'; add singular agreement, same pattern as added. | (added, removed) => &#96;${added} ${added === 1 ? 'línea añadida' : 'líneas añadidas'}, ${removed} eliminadas&#96; -> (added: number, removed: number) => &#96;${added} ${added === 1 ? 'línea añadida' : 'líneas añadidas'}, ${removed} ${removed === 1 ? 'eliminada' : 'eliminadas'}&#96; |
| `toolApprovalDiffCounts` | vi | K | Matches English counts; Vietnamese has no plural inflection, so no singular branch needed. |  |
| `toolApprovalDiffMoreLines` | ko | K | Faithful to English; count placeholder kept. |  |
| `toolApprovalDiffMoreLines` | ja | K | Matches English meaning and interpolation. |  |
| `toolApprovalDiffMoreLines` | cn | K | Matches English meaning; count preserved. |  |
| `toolApprovalDiffMoreLines` | zh-Hant | K | Matches English; counts omitted preview lines. |  |
| `toolApprovalDiffMoreLines` | de | K | Matches English, plural handled. |  |
| `toolApprovalDiffMoreLines` | es | K | Matches English, correct singular and plural agreement. |  |
| `toolApprovalDiffMoreLines` | vi | K | Matches English; count and omitted-preview meaning preserved. |  |
| `trashDaysLeft` | ko | K | Matches English; no plural distinction in Korean. |  |
| `trashDaysLeft` | ja | K | Natural, covers 0/1/n. |  |
| `trashDaysLeft` | cn | K | Matches English; no plural needed in Chinese. |  |
| `trashDaysLeft` | zh-Hant | K | Matches English for 0, 1 and n; no plural needed. |  |
| `trashDaysLeft` | de | K | Matches English, 1 vs n handled, 0 renders 'Noch 0 Tage'. |  |
| `trashDaysLeft` | es | K | Matches English, 1 and n forms correct, 0 reads acceptably. |  |
| `trashDaysLeft` | vi | K | Correct for 0, 1 and n; no plural needed in Vietnamese. |  |
| `trashDesc` | ko | K | Keeps 30 days, other-versions caveat, restore/delete; 복구 matches trashRestore label. |  |
| `trashDesc` | ja | K | Keeps 30 days, other-versions caveat and both actions; terms consistent. |  |
| `trashDesc` | cn | K | Keeps 30 days, auto purge, other-versions caveat and restore/delete options. |  |
| `trashDesc` | zh-Hant | K | Keeps 30 days, auto purge, other-versions caveat and restore/delete options. |  |
| `trashDesc` | de | K | Matches English including the other-versions caveat; Sie register consistent. |  |
| `trashDesc` | es | K | Keeps 30 days, auto purge, other-versions caveat and both actions; tú register. |  |
| `trashDesc` | vi | K | Keeps 30 days, automatic removal, other-versions caveat and restore or delete options. |  |
| `triggerDesc.v2ExtractRegexDesc` | ko | K | All {{...}} tokens preserved, meaning matches English. |  |
| `triggerDesc.v2ExtractRegexDesc` | ja | K | All placeholders present, meaning matches English. |  |
| `triggerDesc.v2ExtractRegexDesc` | cn | K | All placeholders kept; word order adapted for grammar; terms consistent. |  |
| `triggerDesc.v2ExtractRegexDesc` | zh-Hant | K | All placeholders preserved; wording matches English effect description. |  |
| `triggerDesc.v2ExtractRegexDesc` | de | K | All placeholders preserved, meaning matches. |  |
| `triggerDesc.v2ExtractRegexDesc` | es | K | All placeholders preserved, matches English. |  |
| `triggerDesc.v2ExtractRegexDesc` | vi | K | All placeholders preserved in same multiplicity; wording matches English. |  |
| `triggerLowLevelOnly` | ko | A | Meaning mismatch: Korean says the trigger can only use low-level access; English says it requires it. | 이 트리거는 저수준 접근만 사용할 수 있습니다. 이 트리거를 활성화하려면 캐릭터나 모듈의 고급 설정에서 저수준 접근을 활성화하세요. -> 이 트리거를 사용하려면 저수준 접근이 필요합니다. 캐릭터나 모듈의 고급 설정에서 저수준 접근을 활성화하세요. |
| `triggerLowLevelOnly` | ja | K | Conveys requirement and remedy; matches English meaning. |  |
| `triggerLowLevelOnly` | cn | A | Wrong term (触发 vs 触发器, 激活 vs 开启 used elsewhere) and 'only works with' shifts the 'requires' meaning. | 此触发仅适用于低层级访问，需在角色或模块的高级设置中激活低层级访问。 -> 此触发器需要低层级访问。请在角色或模块的高级设置中开启低层级访问。 |
| `triggerLowLevelOnly` | zh-Hant | A | Broken punctuation: final sentence lacks closing full stop; meaning otherwise matches. | 此 Trigger 只能在啟用低階存取時使用。請在角色或模組的進階設定中啟用低階存取 -> 此 Trigger 只能在啟用低階存取時使用。請在角色或模組的進階設定中啟用低階存取。 |
| `triggerLowLevelOnly` | de | K | Matches English, Sie register, consistent Low-Level-Zugriff term. |  |
| `triggerLowLevelOnly` | es | A | Lowercase 'para' after a period, garbled 'en configuraciones avanzadas en el personaje'; term Acceso de Bajo Nivel kept as in neighbours. | ...on Acceso de Bajo Nivel. para habilitar este activador, habilita Acceso de Bajo Nivel en configuraciones avanzadas en el personaje o módulo. -> ...on Acceso de Bajo Nivel. Para habilitarlo, activa Acceso de Bajo Nivel en los ajustes avanzados del personaje o módulo. |
| `triggerLowLevelOnly` | vi | K | Matches English and the vi terms trigger and Truy cập cấp thấp; remedy preserved. |  |
| `uiSoundsDesc` | ko | K | Lists the same events as English in matching register. |  |
| `uiSoundsDesc` | ja | K | Lists all events, matches English. |  |
| `uiSoundsDesc` | cn | K | Lists the same six events as English; effective. |  |
| `uiSoundsDesc` | zh-Hant | K | Lists all events from English; effective. |  |
| `uiSoundsDesc` | de | K | Lists all events from English; effective. |  |
| `uiSoundsDesc` | es | K | Lists all events, matches English. |  |
| `uiSoundsDesc` | vi | K | Lists all events from English; natural register. |  |
| `updateNoReleaseNotes` | ko | K | Matches English; no unguaranteed claim. |  |
| `updateNoReleaseNotes` | ja | K | Matches English, standard term. |  |
| `updateNoReleaseNotes` | cn | K | Matches English; 更新说明 is the local term. |  |
| `updateNoReleaseNotes` | zh-Hant | K | Matches English; no failure implied. |  |
| `updateNoReleaseNotes` | de | K | Matches English, no failure implied. |  |
| `updateNoReleaseNotes` | es | K | Matches English, no unguaranteed claim. |  |
| `updateNoReleaseNotes` | vi | K | Matches English, no unguaranteed claim. |  |
| `upstreamAgreementPromptBefore` | ko | K | Consent meaning intact; trailing colon flows into the 이용약관 link and 및 between fragment. |  |
| `upstreamAgreementPromptBefore` | ja | K | Fragment flows into the link text as a particle; meaning and consent framing preserved. |  |
| `upstreamAgreementPromptBefore` | cn | K | Flows into the link fragment as English does; consent meaning intact. |  |
| `upstreamAgreementPromptBefore` | zh-Hant | K | Flows into the following link text; consent meaning preserved. |  |
| `upstreamAgreementPromptBefore` | de | K | Colon ending flows into the following link text; consent meaning preserved. |  |
| `upstreamAgreementPromptBefore` | es | K | Ends with 'sus ' to flow into the link text; meaning preserved. |  |
| `upstreamAgreementPromptBefore` | vi | K | Ends with 'đồng ý với ' so it flows into the Terms link; thượng nguồn matches other vi upstream strings. |  |
| `usageStats.activityBusiest` | ko | K | Matches English, interpolations intact, 토큰 consistent. |  |
| `usageStats.activityBusiest` | ja | K | Understandable following the summary sentence; no rule violated. |  |
| `usageStats.activityBusiest` | cn | A | Mixed-in English plural 'Tokens' after a number; term consistency with zh-Hant and the cn Token term. | (day, tokens) => &#96;用量最高的一天：${day}，${tokens} Tokens。&#96; -> (day: string, tokens: string) => &#96;用量最高的一天：${day}，${tokens} 个 Token。&#96; |
| `usageStats.activityBusiest` | zh-Hant | K | Matches English; Token term consistent with locale. |  |
| `usageStats.activityBusiest` | de | K | Matches English; interpolations intact. |  |
| `usageStats.activityBusiest` | es | K | Matches English, interpolations intact. |  |
| `usageStats.activityBusiest` | vi | K | Matches English and interpolations; token term consistent with the usage tables. |  |
| `usageStats.activityDay` | ko | K | Matches English. |  |
| `usageStats.activityDay` | ja | K | Matches English, consistent with the group. |  |
| `usageStats.activityDay` | cn | A | Mixed-in English plural 'Tokens'; align with the cn Token term. | (date, tokens) => &#96;${date}：${tokens} Tokens&#96; -> (date: string, tokens: string) => &#96;${date}：${tokens} 个 Token&#96; |
| `usageStats.activityDay` | zh-Hant | K | Matches English; interpolations intact. |  |
| `usageStats.activityDay` | de | K | Matches English. |  |
| `usageStats.activityDay` | es | K | Matches English. |  |
| `usageStats.activityDay` | vi | K | Matches English, interpolations intact. |  |
| `usageStats.activityEmpty` | ko | K | Matches English; 해요 register matches the rest of the usage page. |  |
| `usageStats.activityEmpty` | ja | K | Matches English, no unguaranteed claim. |  |
| `usageStats.activityEmpty` | cn | K | Matches English; no extra claim. |  |
| `usageStats.activityEmpty` | zh-Hant | K | Matches English; 您 consistent with surrounding usage strings. |  |
| `usageStats.activityEmpty` | de | K | Matches English, Sie register. |  |
| `usageStats.activityEmpty` | es | K | Matches English, tú register consistent. |  |
| `usageStats.activityEmpty` | vi | K | Matches English meaning and makes no cause claim. |  |
| `usageStats.activityNoDay` | ko | K | Matches English. |  |
| `usageStats.activityNoDay` | ja | K | Matches English. |  |
| `usageStats.activityNoDay` | cn | K | Matches English; 无 Token is fine. |  |
| `usageStats.activityNoDay` | zh-Hant | K | Matches English. |  |
| `usageStats.activityNoDay` | de | K | Matches English. |  |
| `usageStats.activityNoDay` | es | K | Matches English. |  |
| `usageStats.activityNoDay` | vi | K | Matches English; interpolation intact. |  |
| `usageStats.activitySummary` | ko | A | English 'on N days' counts active days; '${days}일간' reads as a consecutive span, a meaning mismatch. | (from, to, tokens, days) => &#96;${from}부터 ${to}까지 토큰 사용량: ${days}일간 ${tokens} 토큰&#96; -> (from, to, tokens, days) => &#96;${from}부터 ${to}까지 토큰 사용량: ${tokens} 토큰, 사용한 날 ${days}일&#96; |
| `usageStats.activitySummary` | ja | A | Overclaim: '日間で' reads as a consecutive span, but days counts active days (digest). Matches the English 'on N days'. | (from, to, tokens, days) => &#96;${from} から ${to} までのトークン使用量：${days} 日間で ${tokens} トークン。&#96; -> (from, to, tokens, days) => &#96;${from} から ${to} までのトークン使用量：${tokens} トークン（使用した日数 ${days} 日）。&#96; |
| `usageStats.activitySummary` | cn | A | Mixed-in English plural 'Tokens'; align with the cn Token term. | (from, to, tokens, days) => &#96;${from} 至 ${to} 的 Token 用量：${days} 天共 ${tokens} Tokens。&#96; -> (from: string, to: string, tokens: string, days: number) => &#96;${from} 至 ${to} 的 Token 用量：${days} 天共 ${tokens} 个 Token。&#96; |
| `usageStats.activitySummary` | zh-Hant | K | Matches English; no plural distinction needed in Chinese. |  |
| `usageStats.activitySummary` | de | K | Matches English; singular/plural of days handled. |  |
| `usageStats.activitySummary` | es | K | Matches English, day plural handled. |  |
| `usageStats.activitySummary` | vi | K | All four interpolations kept; days has no plural need in Vietnamese. |  |
| `usageStats.activityTotal` | ko | A | English 'on N days' counts active days; '${days}일간' reads as a consecutive span, a meaning mismatch. | (tokens, days) => &#96;${days}일간 ${tokens} 토큰&#96; -> (tokens, days) => &#96;${tokens} 토큰, 사용한 날 ${days}일&#96; |
| `usageStats.activityTotal` | ja | A | Overclaim: '日間で' implies a consecutive span; days is the active-day count over the shown window. | (tokens, days) => &#96;${days} 日間で ${tokens} トークン&#96; -> (tokens, days) => &#96;${tokens} トークン（使用した日数 ${days} 日）&#96; |
| `usageStats.activityTotal` | cn | A | Mixed-in English plural 'Tokens'; align with the cn Token term. | (tokens, days) => &#96;${days} 天共 ${tokens} Tokens&#96; -> (tokens: string, days: number) => &#96;${days} 天共 ${tokens} 个 Token&#96; |
| `usageStats.activityTotal` | zh-Hant | K | Matches English. |  |
| `usageStats.activityTotal` | de | K | Matches English; plural handled. |  |
| `usageStats.activityTotal` | es | K | Matches English, day plural handled. |  |
| `usageStats.activityTotal` | vi | K | Matches English; interpolations intact. |  |
| `usageStats.clearScopeBefore` | ko | K | Matches English; month placeholder kept. |  |
| `usageStats.clearScopeBefore` | ja | K | Matches English. |  |
| `usageStats.clearScopeBefore` | cn | K | Matches English; selection label only. |  |
| `usageStats.clearScopeBefore` | zh-Hant | K | Matches English and the clearConfirmBefore wording. |  |
| `usageStats.clearScopeBefore` | de | K | Matches English option label. |  |
| `usageStats.clearScopeBefore` | es | K | Matches English and the clearConfirmBefore wording. |  |
| `usageStats.clearScopeBefore` | vi | K | Matches English and the clearConfirmBefore wording for the same option. |  |
| `usageStats.note` | ko | K | Keeps exact vs estimated distinction, stopped replies and today's-price cost; register matches page. |  |
| `usageStats.note` | ja | K | Keeps exact vs estimated distinction and pricing note. |  |
| `usageStats.note` | cn | K | Keeps exact vs estimated distinction, early-stop replies and current prices. |  |
| `usageStats.note` | zh-Hant | K | Keeps exact vs estimated distinction and price caveat. |  |
| `usageStats.note` | de | K | Keeps exact/estimated distinction and price caveat from English. |  |
| `usageStats.note` | es | K | Keeps exact vs estimated distinction and price note. |  |
| `usageStats.note` | vi | K | Keeps exact versus estimated distinction, stopped replies and today's-price cost caveat. |  |
| `usageStats.retentionHelp` | ko | K | Keeps all triggers and exclusions; quoted row label matches ko overflow label '기록 한도 초과'. |  |
| `usageStats.retentionHelp` | ja | K | Quoted row name matches overflow label at ja.ts:4863; all conditions preserved. |  |
| `usageStats.retentionHelp` | cn | K | All triggers, this-month rule and exemptions preserved; quoted row label matches. |  |
| `usageStats.retentionHelp` | zh-Hant | K | Quoted row label matches the overflow key text; all conditions preserved. |  |
| `usageStats.retentionHelp` | de | K | Quoted row label matches de overflow label 'Über dem Datensatzlimit'; all conditions preserved. |  |
| `usageStats.retentionHelp` | es | K | Quoted row label matches es overflow label exactly; meaning preserved. |  |
| `usageStats.retentionHelp` | vi | K | Preserves triggers and exclusions; quoted row label matches the vi overflow label exactly. |  |
| `usageStats.retentionMonths` | ko | K | Matches English; no plural needed. |  |
| `usageStats.retentionMonths` | ja | K | Matches English. |  |
| `usageStats.retentionMonths` | cn | K | Matches English. |  |
| `usageStats.retentionMonths` | zh-Hant | K | Matches English. |  |
| `usageStats.retentionMonths` | de | K | Matches English. |  |
| `usageStats.retentionMonths` | es | K | Matches English; always 3 or more months. |  |
| `usageStats.retentionMonths` | vi | K | Matches English, interpolation intact. |  |
| `utility.allowance.chip` | ko | K | Matches English; class names in ko.ts (파일 쓰기, 파일 삭제, 서버 도구) fit the list. |  |
| `utility.allowance.chip` | ja | K | Matches English meaning. |  |
| `utility.allowance.chip` | cn | K | Colon width is taste only; no named rule applies, the text is effective, and ja and zh-Hant chips use the same ASCII colon. |  |
| `utility.allowance.chip` | zh-Hant | K | Matches English and one-reply scope; colon width is taste only, no named rule applies. |  |
| `utility.allowance.chip` | de | K | Matches English. |  |
| `utility.allowance.chip` | es | K | Matches English. |  |
| `utility.allowance.chip` | vi | K | Matches English and interpolation. |  |
| `utility.capHelp` | ko | K | Matches English, including 0 turns cap off. |  |
| `utility.capHelp` | ja | K | Matches English incl. 0 turns cap off. |  |
| `utility.capHelp` | cn | K | Matches English; lowercase token is only a minor case inconsistency, not edited. |  |
| `utility.capHelp` | zh-Hant | K | Matches English including 0 turns cap off. |  |
| `utility.capHelp` | de | K | Matches English including 0 turns cap off. |  |
| `utility.capHelp` | es | K | Matches English incl. 0 turns cap off. |  |
| `utility.capHelp` | vi | K | Matches English including the 0 turns off behavior. |  |
| `utility.capReachedInRun` | ko | K | Keeps used/limit and the continue-vs-stop consequence for each answer. |  |
| `utility.capReachedInRun` | ja | K | Keeps yes/no outcomes and both numbers. |  |
| `utility.capReachedInRun` | cn | K | Matches English; Yes/No outcomes kept. |  |
| `utility.capReachedInRun` | zh-Hant | K | Matches English; Yes continues, No stops. |  |
| `utility.capReachedInRun` | de | K | Matches English; Yes/No consequences preserved. |  |
| `utility.capReachedInRun` | es | K | Matches English; SÍ/NO uppercase is the file's established pairing with capReachedPreSend. |  |
| `utility.capReachedInRun` | vi | K | Both interpolations and Yes/No outcomes preserved; mô hình/term usage fine. |  |
| `utility.capReachedPreSend` | ko | K | Keeps used/limit and that No sends nothing. |  |
| `utility.capReachedPreSend` | ja | K | Keeps yes sends / no sends nothing. |  |
| `utility.capReachedPreSend` | cn | K | Matches English; sends nothing on No preserved. |  |
| `utility.capReachedPreSend` | zh-Hant | K | Matches English; nothing-sent consequence kept. |  |
| `utility.capReachedPreSend` | de | K | Matches English; sends-nothing consequence preserved. |  |
| `utility.capReachedPreSend` | es | K | Matches English, keeps nothing-sent consequence. |  |
| `utility.capReachedPreSend` | vi | K | Preserves that No sends nothing; interpolations intact. |  |
| `utility.compactNoAuto` | ko | K | Matches English; no unguaranteed claim. |  |
| `utility.compactNoAuto` | ja | K | Matches English, no extra claim. |  |
| `utility.compactNoAuto` | cn | K | Matches English; no unguaranteed claim. |  |
| `utility.compactNoAuto` | zh-Hant | K | Matches English; no unguaranteed claim. |  |
| `utility.compactNoAuto` | de | K | Matches English; 'Beiträge' consistent with slashDescCompact and other compaction strings. |  |
| `utility.compactNoAuto` | es | K | Matches English, no unguaranteed claim. |  |
| `utility.compactNoAuto` | vi | K | Matches English; uses mô hình for model. |  |
| `utility.compactionBoundary` | ko | K | Keeps the summarized-when-sent versus full-text-stays distinction; wording only slightly stiff. |  |
| `utility.compactionBoundary` | ja | K | Matches English. |  |
| `utility.compactionBoundary` | cn | K | Matches English; summary vs full text kept. |  |
| `utility.compactionBoundary` | zh-Hant | K | Matches English; summarized vs full text distinction kept. |  |
| `utility.compactionBoundary` | de | K | Matches English; consistent compaction terms. |  |
| `utility.compactionBoundary` | es | K | Matches English incl. full text kept. |  |
| `utility.compactionBoundary` | vi | K | Keeps summarized-on-send and full-text-stays distinction. |  |
| `utility.editor.deviceOnlyNote` | ko | K | Keeps device, .rtb and .bin storage distinction. |  |
| `utility.editor.deviceOnlyNote` | ja | K | Matches English storage/backup policy. |  |
| `utility.editor.deviceOnlyNote` | cn | K | Matches English storage and backup policy. |  |
| `utility.editor.deviceOnlyNote` | zh-Hant | K | Matches English storage and backup policy. |  |
| `utility.editor.deviceOnlyNote` | de | K | Matches English storage/backup policy; 'Aufgaben-Voreinstellungen' is an established term in de. |  |
| `utility.editor.deviceOnlyNote` | es | K | Matches English; storage and .bin omission preserved. Preset term varies file-wide, taste only. |  |
| `utility.editor.deviceOnlyNote` | vi | K | Keeps device, .rtb and .bin storage distinctions; matches English. |  |
| `utility.editor.globalSettingsNote` | ko | K | Matches English including the temperature override. |  |
| `utility.editor.globalSettingsNote` | ja | K | Matches English, temperature token preserved. |  |
| `utility.editor.globalSettingsNote` | cn | K | Matches English; 工具 is the cn name for Utility. |  |
| `utility.editor.globalSettingsNote` | zh-Hant | K | Matches English; temperature override kept. |  |
| `utility.editor.globalSettingsNote` | de | K | Matches English; temperature override preserved; Sie register. |  |
| `utility.editor.globalSettingsNote` | es | K | Matches English, temperature override preserved. |  |
| `utility.editor.globalSettingsNote` | vi | K | Matches English; temperature override and parameter name kept. |  |
| `utility.editor.personaCount` | ko | K | Matches English; 약 marks token estimate; no plural needed. |  |
| `utility.editor.personaCount` | ja | K | Matches English, no plural needed in Japanese. |  |
| `utility.editor.personaCount` | cn | K | Matches English; 'about' kept for estimate. |  |
| `utility.editor.personaCount` | zh-Hant | K | Matches English; about marker kept, no plural needed. |  |
| `utility.editor.personaCount` | de | K | Matches English with correct singular/plural. |  |
| `utility.editor.personaCount` | es | K | Matches English with 1 and n forms. |  |
| `utility.editor.personaCount` | vi | K | Both interpolations kept; 'khoảng' preserves the estimate. |  |
| `utility.folderNotFoundNotice` | ko | A | New English says folder isn't available, not that it can't be found; cause is unknown. | 이 워크스페이스의 폴더를 찾을 수 없어 폴더 없이 이 답변을 실행합니다. -> 이 워크스페이스의 폴더를 사용할 수 없어 폴더 없이 이 답변을 실행합니다. |
| `utility.folderNotFoundNotice` | ja | A | English changed to 'isn't available'; ja 'not found' asserts a cause the app does not know. | このワークスペースのフォルダが見つからないため、この返信はフォルダなしで実行されます。 -> このワークスペースのフォルダを利用できないため、この返信はフォルダなしで実行されます。 |
| `utility.folderNotFoundNotice` | cn | A | English changed to 'isn't available'; current cn says 找不到 (cannot be found), which asserts the folder is gone. | 找不到此工作区的文件夹，因此本次回复不使用它。 -> 此工作区的文件夹不可用，因此本次回复不使用它。 |
| `utility.folderNotFoundNotice` | zh-Hant | A | New English says folder isn't available; 找不到 overclaims. | 找不到此工作區的資料夾，因此本次回覆不使用它。 -> 此工作區的資料夾無法使用，因此本次回覆不使用它。 |
| `utility.folderNotFoundNotice` | de | A | English changed to 'isn't available'; de 'nicht gefunden' still asserts the folder is gone. Rewritten to match. | Der Ordner dieses Arbeitsbereichs wurde nicht gefunden, daher läuft diese Antwort ohne ihn. -> Der Ordner dieses Arbeitsbereichs ist nicht verfügbar, daher läuft diese Antwort ohne ihn. |
| `utility.folderNotFoundNotice` | es | A | English changed to 'isn't available'; es 'No se encuentra' asserts the folder is missing. | No se encuentra la carpeta de este espacio de trabajo, así que esta respuesta se ejecuta sin ella. -> La carpeta de este espacio de trabajo no está disponible, así que esta respuesta se ejecuta sin ella. |
| `utility.folderNotFoundNotice` | vi | A | New English says folder 'isn't available' (cause unknown); vi 'Không tìm thấy' still claims not found. | Không tìm thấy thư mục của không gian làm việc này, nên câu trả lời này chạy mà không có nó. -> Thư mục của không gian làm việc này không khả dụng, nên câu trả lời này chạy mà không có nó. |
| `utility.history.showMore` | ko | A | New English is 'Show more (N left)'; current text still says 'show N more'. | (count) => &#96;${count}개 더 보기&#96; -> (count: number) => &#96;더 보기 (${count}개 남음)&#96; |
| `utility.history.showMore` | ja | A | English changed to 'Show more (N left)'; ja must show remaining count, not a count revealed per click. | (count) => &#96;さらに ${count} 件を表示&#96; -> (count: number) => &#96;さらに表示（残り ${count} 件）&#96; |
| `utility.history.showMore` | cn | A | English changed to 'Show more (N left)'; cn must show remaining count, not claim N more are shown. | (count) => &#96;再显示 ${count} 个&#96; -> (count: number) => &#96;显示更多（剩余 ${count} 个）&#96; |
| `utility.history.showMore` | zh-Hant | A | New English: 'Show more (N left)'; locale must express remaining count, not count revealed. | (count) => &#96;再顯示 ${count} 個&#96; -> (count: number) => &#96;顯示更多（剩餘 ${count} 個）&#96; |
| `utility.history.showMore` | de | A | English changed to 'Show more (N left)'; de must show remaining count rather than amount revealed per click. | (count) => &#96;${count} weitere anzeigen&#96; -> (count: number) => &#96;Mehr anzeigen (noch ${count})&#96; |
| `utility.history.showMore` | es | A | Follow new English 'Show more (N left)'; count can be 1, so 'quedan' and 'restantes' agreement fail; invariable 'restantes: N' avoids it. | (count) => &#96;Mostrar ${count} más&#96; -> (count: number) => &#96;Mostrar más (restantes: ${count})&#96; |
| `utility.history.showMore` | vi | A | New English is 'Show more (N left)'; vi must show remaining count, not claim N more are revealed. | (count) => &#96;Hiện thêm ${count}&#96; -> (count: number) => &#96;Hiện thêm (còn ${count})&#96; |
| `utility.history.total` | ko | K | Matches English; the redundant singular branch is harmless. |  |
| `utility.history.total` | ja | K | Matches English, count form fine for Japanese. |  |
| `utility.history.total` | cn | K | Matches English; Chinese has no plural issue. |  |
| `utility.history.total` | zh-Hant | K | Matches English singular/plural; Chinese form consistent. |  |
| `utility.history.total` | de | K | Matches English with correct singular/plural. |  |
| `utility.history.total` | es | K | Matches English with singular and plural. |  |
| `utility.history.total` | vi | K | Correct singular and plural forms; matches English. |  |
| `utility.history.updated` | ko | K | formatWhen returns an absolute locale date, so '${when}에 업데이트됨' reads correctly. |  |
| `utility.history.updated` | ja | K | Matches English. |  |
| `utility.history.updated` | cn | K | Matches English. |  |
| `utility.history.updated` | zh-Hant | K | Matches English. |  |
| `utility.history.updated` | de | K | Matches English; same wording as neighboring 'Aktualisiert' strings. |  |
| `utility.history.updated` | es | K | Matches English; feminine agrees with conversación rows. |  |
| `utility.history.updated` | vi | K | Short caption with interpolation intact; reads as a label in the row context. |  |
| `utility.hooks.intro` | ko | K | Matches English; 훅 and 거부 규칙 consistent with hooks heading and deny-rules heading. |  |
| `utility.hooks.intro` | ja | K | Terms フック and 拒否ルール consistent with ja.ts:6642 and 6526. |  |
| `utility.hooks.intro` | cn | K | Matches English; 钩子 and 拒绝规则 consistent with the hooks section. |  |
| `utility.hooks.intro` | zh-Hant | K | Term 掛鉤 and 拒絕規則 consistent with hooks section. |  |
| `utility.hooks.intro` | de | K | Matches English; 'Sperrregeln' consistent with the rest of the hooks block. |  |
| `utility.hooks.intro` | es | K | Matches English; gancho and reglas de denegación match the Ganchos heading and Reglas de denegación heading. |  |
| `utility.hooks.intro` | vi | K | Matches English; hook and quy tắc chặn terms consistent with the hooks section. |  |
| `utility.hooks.literalNote` | ko | K | Matches English. |  |
| `utility.hooks.literalNote` | ja | K | Matches English. |  |
| `utility.hooks.literalNote` | cn | K | Matches English storage statement. |  |
| `utility.hooks.literalNote` | zh-Hant | K | Matches English storage statement. |  |
| `utility.hooks.literalNote` | de | K | Matches English. |  |
| `utility.hooks.literalNote` | es | K | Matches English. |  |
| `utility.hooks.literalNote` | vi | K | Matches English storage statement. |  |
| `utility.hooks.lockConfig` | ko | K | Matches English; states no unknown cause. |  |
| `utility.hooks.lockConfig` | ja | K | States only what is known: settings unreadable. |  |
| `utility.hooks.lockConfig` | cn | K | Matches English; no cause claimed. |  |
| `utility.hooks.lockConfig` | zh-Hant | K | Matches English; same wording as refusalHooksConfig. |  |
| `utility.hooks.lockConfig` | de | K | Matches English; claims only that settings cannot be read. |  |
| `utility.hooks.lockConfig` | es | K | States only that settings can't be read, no cause claimed; matches English. |  |
| `utility.hooks.lockConfig` | vi | K | Matches English; claims only that settings can't be read, no cause. |  |
| `utility.hooks.lockEffect` | ko | K | Matches English; 지금 압축 matches compactNow label. |  |
| `utility.hooks.lockEffect` | ja | K | Matches English; 今すぐ圧縮 equals compactNow label at ja.ts:6079. |  |
| `utility.hooks.lockEffect` | cn | K | Matches English; 立即压缩 matches compactNow label. |  |
| `utility.hooks.lockEffect` | zh-Hant | K | Matches English; 立即壓縮 matches compactNow label. |  |
| `utility.hooks.lockEffect` | de | K | Matches English; refused actions preserved. |  |
| `utility.hooks.lockEffect` | es | K | Matches English; Compactar ahora matches the button label. |  |
| `utility.hooks.lockEffect` | vi | K | Matches English; Nén ngay matches the compactNow label. |  |
| `utility.hooks.presetAdded` | ko | K | Matches English; interpolation and straight quotes intact. |  |
| `utility.hooks.presetAdded` | ja | K | Matches English, name interpolated. |  |
| `utility.hooks.presetAdded` | cn | K | Matches English; interpolation kept. |  |
| `utility.hooks.presetAdded` | zh-Hant | K | Matches English; uses local 「」 quoting. |  |
| `utility.hooks.presetAdded` | de | K | Matches English; interpolation intact. |  |
| `utility.hooks.presetAdded` | es | K | Matches English, name interpolation intact. |  |
| `utility.hooks.presetAdded` | vi | K | Matches English, name interpolation and straight quotes intact. |  |
| `utility.hooks.presets.protect-secrets.description` | ko | K | Matches English; 거부 규칙 matches the Deny rules heading. |  |
| `utility.hooks.presets.protect-secrets.description` | ja | K | Matches English; heading 拒否ルール matches ja.ts:6526. |  |
| `utility.hooks.presets.protect-secrets.description` | cn | K | Matches English; 你 is already used in this flow, not changed. |  |
| `utility.hooks.presets.protect-secrets.description` | zh-Hant | K | Matches English; 你 is used throughout the hooks presets block, so no register change. |  |
| `utility.hooks.presets.protect-secrets.description` | de | K | Matches English; 'Sperrregeln' matches the section heading used in the block. |  |
| `utility.hooks.presets.protect-secrets.description` | es | K | Matches English; 'Reglas de denegación' matches the section heading. |  |
| `utility.hooks.presets.protect-secrets.description` | vi | K | Matches English; 'Quy tắc chặn' equals the deny section heading in vi. |  |
| `utility.hooks.presets.read-only.description` | ko | K | Matches English; 거부 규칙 matches the Deny rules heading. |  |
| `utility.hooks.presets.read-only.description` | ja | K | Matches English; heading reference consistent. |  |
| `utility.hooks.presets.read-only.description` | cn | K | Matches English; terms consistent. |  |
| `utility.hooks.presets.read-only.description` | zh-Hant | K | Matches English; 你 consistent with the hooks presets block. |  |
| `utility.hooks.presets.read-only.description` | de | K | Matches English; terms consistent with sibling presets. |  |
| `utility.hooks.presets.read-only.description` | es | K | Matches English; section name matches the heading. |  |
| `utility.hooks.presets.read-only.description` | vi | K | Matches English; 'Quy tắc chặn' equals the deny section heading in vi. |  |
| `utility.hooks.presetsIntro` | ko | K | Matches English; 프리셋 is the established ko term. |  |
| `utility.hooks.presetsIntro` | ja | K | Matches English. |  |
| `utility.hooks.presetsIntro` | cn | K | Matches English. |  |
| `utility.hooks.presetsIntro` | zh-Hant | K | Matches English; 預設集 matches the presets heading. |  |
| `utility.hooks.presetsIntro` | de | K | 'Vorlage' matches the block's own 'Vorlagen' heading; meaning matches English. |  |
| `utility.hooks.presetsIntro` | es | K | Matches English and the 'Ajustes preestablecidos' heading in the same section. |  |
| `utility.hooks.presetsIntro` | vi | K | 'Mẫu có sẵn' matches the presetsHeading term in the same section. |  |
| `utility.hooks.ruleLimit` | ko | K | Matches unchanged English faithfully, polite register, no unguaranteed claim; awkward English flagged separately. |  |
| `utility.hooks.ruleLimit` | ja | K | ja states the limit reached clearly and is effective; only the English is awkward. |  |
| `utility.hooks.ruleLimit` | cn | K | Matches English meaning; English wording is awkward but cn reads naturally. |  |
| `utility.hooks.ruleLimit` | zh-Hant | K | Locale states limit reached plainly and is effective; only the English wording is awkward. |  |
| `utility.hooks.ruleLimit` | de | R | de mirrors awkward English ('größte Anzahl') that gives no number; enDefect: suggest 'This workspace has reached its limit of 32 rules'. Pa... |  |
| `utility.hooks.ruleLimit` | es | K | Spanish clearly says the maximum is reached; English is awkward but the locale is effective. |  |
| `utility.hooks.ruleLimit` | vi | K | Faithful to English as it stands; no unguaranteed claim. English wording is awkward and gives no number (see digest enSourceIssue). |  |
| `utility.hybridNoPresets` | ko | K | Matches English; 프리셋 and register match createPersonaPreset neighbours. |  |
| `utility.hybridNoPresets` | ja | K | Matches English; terms consistent with neighbouring ja preset strings. |  |
| `utility.hybridNoPresets` | cn | K | Matches English and sibling noPresets/createPersonaPreset terms (预设, 人设预设). |  |
| `utility.hybridNoPresets` | zh-Hant | K | Matches English; terms 任務預設集/人設預設集 consistent; no unguaranteed claim. |  |
| `utility.hybridNoPresets` | de | K | Matches English, Sie register and Voreinstellung term consistent with neighbours. |  |
| `utility.hybridNoPresets` | es | K | Matches English; register (tú) and 'preset' term consistent. |  |
| `utility.hybridNoPresets` | vi | K | Matches English; terms agree with createPersonaPreset and noPresets in vi. |  |
| `utility.library.deny.advisory` | ko | K | Faithful to English; terms 도구/스킬/워크스페이스 consistent. |  |
| `utility.library.deny.advisory` | ja | K | Faithful to English; terms スキル/ワークスペース consistent. |  |
| `utility.library.deny.advisory` | cn | K | Faithful to English; terms 工作区, 工具列表, 技能 consistent. |  |
| `utility.library.deny.advisory` | zh-Hant | K | Faithful to English; claim is the English's, not the translation's. |  |
| `utility.library.deny.advisory` | de | K | Faithful to English; terms Werkzeugliste, Bibliotheks-Skills consistent. |  |
| `utility.library.deny.advisory` | es | K | Faithful to English; terms espacio de trabajo and habilidad consistent. |  |
| `utility.library.deny.advisory` | vi | K | Faithful to English; chặn/danh sách công cụ terms consistent. |  |
| `utility.library.deny.denyAll` | ko | K | Matches English; runtime really denies all in damaged cases. |  |
| `utility.library.deny.denyAll` | ja | K | Matches English and the deny-all runtime outcome. |  |
| `utility.library.deny.denyAll` | cn | K | Matches English; damaged list denies everything is accurate. |  |
| `utility.library.deny.denyAll` | zh-Hant | K | Matches English; 損毀 covers unreadable and oversized lists as English does. |  |
| `utility.library.deny.denyAll` | de | K | Matches English; 'beschädigt' covers damaged state, no extra claim. |  |
| `utility.library.deny.denyAll` | es | K | Matches English; no unguaranteed claim. |  |
| `utility.library.deny.denyAll` | vi | K | Matches English, no added claim. |  |
| `utility.library.deny.intro` | ko | K | Matches English meaning and register. |  |
| `utility.library.deny.intro` | ja | K | Matches English meaning; no added claim. |  |
| `utility.library.deny.intro` | cn | K | Matches English meaning and register. |  |
| `utility.library.deny.intro` | zh-Hant | K | Matches English. Neighbouring WorkspaceManager strings (workspace intro, skills.intro, damagedNote) use 助手; 助理 appears in other components,... |  |
| `utility.library.deny.intro` | de | K | Matches English meaning and register. |  |
| `utility.library.deny.intro` | es | K | Matches English meaning; word order slightly marked but effective. |  |
| `utility.library.deny.intro` | vi | K | Faithful to English; reads naturally. |  |
| `utility.library.needWorkspace` | ko | K | Matches English; effective hint text. |  |
| `utility.library.needWorkspace` | ja | K | Matches English; short and effective. |  |
| `utility.library.needWorkspace` | cn | K | Matches English; terms consistent. |  |
| `utility.library.needWorkspace` | zh-Hant | K | Matches English; terms 程式庫/技能/工作區 consistent. |  |
| `utility.library.needWorkspace` | de | K | Matches English, correct terms. |  |
| `utility.library.needWorkspace` | es | K | Matches English; effective hint. |  |
| `utility.library.needWorkspace` | vi | K | Matches English meaning and terms. |  |
| `utility.library.page.ceilings` | ko | K | Matches English, interpolation and newline intact; 상한 matches ceilingsNone. |  |
| `utility.library.page.ceilings` | ja | K | Faithful, interpolation and newline intact. |  |
| `utility.library.page.ceilings` | cn | K | Matches English; 固定上界 is the term used in ceilingsNone and limitsIntro. |  |
| `utility.library.page.ceilings` | zh-Hant | K | Interpolation and newline intact; 固定上界 matches limitsIntro and English meaning. |  |
| `utility.library.page.ceilings` | de | K | Interpolation and newline intact; 'Obergrenzen' matches English. |  |
| `utility.library.page.ceilings` | es | K | Matches English; interpolation and newline intact; 'topes' consistent with limitsIntro. |  |
| `utility.library.page.ceilings` | vi | K | Interpolation and newline intact; 'cận trên' matches ceilingsNone term. |  |
| `utility.library.page.entryMeta` | ko | K | Matches English; counter 개 correct for all counts, interpolations intact. |  |
| `utility.library.page.entryMeta` | ja | K | Matches English; 提供元 for the source file name is acceptable, not a rule violation. |  |
| `utility.library.page.entryMeta` | cn | K | Matches English, interpolations intact. |  |
| `utility.library.page.entryMeta` | zh-Hant | K | Matches English, all three interpolations kept. |  |
| `utility.library.page.entryMeta` | de | K | Matches English, interpolations intact. |  |
| `utility.library.page.entryMeta` | es | K | Matches English and interpolations; singular '1 archivos' mirrors English and is unlikely. |  |
| `utility.library.page.entryMeta` | vi | K | Matches English, interpolations intact. |  |
| `utility.library.page.frontmatter.bad-description` | ko | K | Matches English and covers empty, overlong and control-character cases. |  |
| `utility.library.page.frontmatter.bad-description` | ja | K | Matches English causes; SKILL.md kept. |  |
| `utility.library.page.frontmatter.bad-description` | cn | K | Matches English; all three causes preserved. |  |
| `utility.library.page.frontmatter.bad-description` | zh-Hant | K | Matches English causes; 描述/控制字元 are standard terms. |  |
| `utility.library.page.frontmatter.bad-description` | de | K | Matches English causes exactly. |  |
| `utility.library.page.frontmatter.bad-description` | es | K | Matches English causes exactly. |  |
| `utility.library.page.frontmatter.bad-description` | vi | K | Matches English causes. |  |
| `utility.library.page.frontmatter.bad-name` | ko | K | Matches English rule (lowercase, digits, single hyphens, 40 max). |  |
| `utility.library.page.frontmatter.bad-name` | ja | K | Matches English rules and the 40 limit. |  |
| `utility.library.page.frontmatter.bad-name` | cn | K | Matches English constraints (lowercase, digits, single hyphens, 40). |  |
| `utility.library.page.frontmatter.bad-name` | zh-Hant | K | Matches English rule set (lowercase, digits, single hyphens, 40 chars). |  |
| `utility.library.page.frontmatter.bad-name` | de | K | Matches English constraints (lowercase, digits, single hyphens, 40). |  |
| `utility.library.page.frontmatter.bad-name` | es | K | Matches English; 'guiones sencillos' mirrors English 'single hyphens'. |  |
| `utility.library.page.frontmatter.bad-name` | vi | K | Matches English constraints (40 chars, lowercase, digits, single hyphens). |  |
| `utility.library.page.importDone` | ja | K | Faithful success notice; インポート consistent. |  |
| `utility.library.page.importDone` | cn | K | Matches English; interpolation intact. |  |
| `utility.library.page.importDone` | zh-Hant | K | Matches English; 匯入 consistent with locale. |  |
| `utility.library.page.importDone` | de | K | Matches English, straight quotes, interpolation intact. |  |
| `utility.library.page.importDone` | es | K | Matches English; interpolation intact. |  |
| `utility.library.page.importDone` | vi | K | Matches English; interpolation intact. |  |
| `utility.library.page.importReplaced` | ko | K | Matches English; 을(를) hack is not a count plural (MC-5631 n/a). |  |
| `utility.library.page.importReplaced` | ja | K | Faithful to English; interpolation intact. |  |
| `utility.library.page.importReplaced` | cn | K | Matches English; interpolation intact. |  |
| `utility.library.page.importReplaced` | zh-Hant | K | Matches English; 取代 already used for Replace button in this block (replace: 取代它). |  |
| `utility.library.page.importReplaced` | de | K | Matches English; ersetzt is the right outcome. |  |
| `utility.library.page.importReplaced` | es | K | Matches English; interpolation intact. |  |
| `utility.library.page.importReplaced` | vi | K | Matches English; interpolation intact. |  |
| `utility.library.page.intro` | ja | K | Keeps the .rtb/.bin consequence and the zip instruction; only minor spacing around extensions. |  |
| `utility.library.page.intro` | cn | K | Matches English including .rtb/.bin distinction. |  |
| `utility.library.page.intro` | zh-Hant | K | Matches English storage and .bin omission statements; 您 consistent in block. |  |
| `utility.library.page.intro` | de | K | Matches English incl. .rtb/.bin distinction; Sie register. |  |
| `utility.library.page.intro` | es | K | Matches English including .rtb and .bin statement. |  |
| `utility.library.page.intro` | vi | K | Matches English including .rtb/.bin distinction. |  |
| `utility.library.page.limitValue` | ko | K | Matches English; terse subtitle effective. |  |
| `utility.library.page.limitValue` | ja | K | Matches English; both values kept. |  |
| `utility.library.page.limitValue` | cn | K | Matches English; interpolations intact. |  |
| `utility.library.page.limitValue` | zh-Hant | K | Matches English, both interpolations kept; 目前/預設 standard. |  |
| `utility.library.page.limitValue` | de | K | Short subtitle matches English; 'Standard' consistent. |  |
| `utility.library.page.limitValue` | es | K | Matches English; interpolations intact. |  |
| `utility.library.page.limitValue` | vi | K | Matches English, interpolations intact. |  |
| `utility.library.page.limitsIntro` | ko | K | Matches English including the 0 turns off and fixed ceiling distinction. |  |
| `utility.library.page.limitsIntro` | ja | K | Keeps the 0-turns-off and fixed-ceiling distinction. |  |
| `utility.library.page.limitsIntro` | cn | K | Matches English, keeps 0-off and fixed-bound distinction. |  |
| `utility.library.page.limitsIntro` | zh-Hant | K | Keeps the 0-turns-off and fixed-bound-still-applies distinction. |  |
| `utility.library.page.limitsIntro` | de | K | Matches English, keeps 0-off and fixed-ceiling distinction. |  |
| `utility.library.page.limitsIntro` | es | K | Matches English meaning, including 0 turns limit off and fixed ceilings. |  |
| `utility.library.page.limitsIntro` | vi | K | Matches English; keeps the 0-turns-off and fixed-bound distinction. |  |
| `utility.library.page.limitsLoosened` | ko | K | Matches English; 완화 and consequence preserved. |  |
| `utility.library.page.limitsLoosened` | ja | K | Matches English meaning and consequence. |  |
| `utility.library.page.limitsLoosened` | cn | K | Matches English. |  |
| `utility.library.page.limitsLoosened` | zh-Hant | K | Matches English meaning and consequence. |  |
| `utility.library.page.limitsLoosened` | de | K | Matches English meaning and consequence. |  |
| `utility.library.page.limitsLoosened` | es | K | Matches English. |  |
| `utility.library.page.limitsLoosened` | vi | K | Matches English meaning. |  |
| `utility.library.page.limitsOver` | ja | K | Keeps existing-kept and imports-refused distinction. |  |
| `utility.library.page.limitsOver` | cn | K | Matches English; existing kept, further imports refused. |  |
| `utility.library.page.limitsOver` | zh-Hant | K | Keeps existing-kept and further-imports-refused distinction, as English. |  |
| `utility.library.page.limitsOver` | de | K | Matches English incl. kept-versus-refused distinction. |  |
| `utility.library.page.limitsOver` | es | K | Matches English, keeps both consequences (kept, refused). |  |
| `utility.library.page.limitsOver` | vi | K | Matches English: existing skills kept, further imports refused. |  |
| `utility.library.page.replacePrompt` | ko | K | Matches English; question suits the Replace/Keep/Cancel buttons. |  |
| `utility.library.page.replacePrompt` | ja | K | Faithful prompt for the Replace/Keep/Cancel choice. |  |
| `utility.library.page.replacePrompt` | cn | K | Matches English; interpolation intact. |  |
| `utility.library.page.replacePrompt` | zh-Hant | K | Matches English; name interpolation kept; options are separate buttons. |  |
| `utility.library.page.replacePrompt` | de | K | Matches English; interpolation intact. |  |
| `utility.library.page.replacePrompt` | es | K | Matches English; interpolation intact. |  |
| `utility.library.page.replacePrompt` | vi | K | Matches English; interpolation intact. |  |
| `utility.library.preset.intro` | ko | A | New English restricts selection to an empty conversation; ko said 새 대화. | 새 대화에서 이 워크스페이스를 고르면 이 프리셋이 선택됩니다. -> 빈 대화에서 이 워크스페이스를 고르면 이 프리셋이 선택됩니다. |
| `utility.library.preset.intro` | ja | A | English changed: preset applies only in an empty conversation; ja still says new conversation. | 新しい会話でこのワークスペースを選ぶと、このプリセットが選択されます。 -> 空の会話でこのワークスペースを選ぶと、このプリセットが選択されます。 |
| `utility.library.preset.intro` | cn | A | English changed: applies only in an empty conversation; cn says 新对话 (new conversation). | 在新对话中选择此工作区时，会选中此预设。 -> 在空对话中选择此工作区时，会选中此预设。 |
| `utility.library.preset.intro` | zh-Hant | A | New English restricts to empty conversation; locale says new conversation. | 在新對話中選擇此工作區時，會選取此預設集。 -> 在空白對話中選擇此工作區時，會選取此預設集。 |
| `utility.library.preset.intro` | de | A | English changed: preset is selected only in an empty conversation; de said 'neue Unterhaltung'. Rewritten in Sie-neutral wording. | Wenn Sie diesen Arbeitsbereich in einer neuen Unterhaltung auswählen, wird diese Voreinstellung gewählt. -> In einer leeren Unterhaltung wird beim Auswählen dieses Arbeitsbereichs diese Voreinstellung gewählt. |
| `utility.library.preset.intro` | es | A | English changed: applies only in an empty conversation, not any new one. | Al elegir este espacio de trabajo en una conversación nueva se selecciona este preset. -> En una conversación vacía, al elegir este espacio de trabajo se selecciona este preset. |
| `utility.library.preset.intro` | vi | A | New English limits selection to an empty conversation; vi still says 'cuộc trò chuyện mới'. | Chọn không gian làm việc này trong một cuộc trò chuyện mới sẽ chọn cài đặt trước này. -> Trong cuộc trò chuyện trống, chọn không gian làm việc này sẽ chọn cài đặt trước này. |
| `utility.library.preset.missing` | ko | K | Matches English; 없음 matches the select's none option. |  |
| `utility.library.preset.missing` | ja | K | Matches English and offers the same remedy; 「なし」 label consistent. |  |
| `utility.library.preset.missing` | cn | K | Matches English; 无 matches the none option wording. |  |
| `utility.library.preset.missing` | zh-Hant | K | Matches English and remedy (pick another or none). |  |
| `utility.library.preset.missing` | de | K | Matches English and offers same remedy; Sie register. |  |
| `utility.library.preset.missing` | es | K | Matches English; remedy preserved. |  |
| `utility.library.preset.missing` | vi | K | Matches English and remedy. |  |
| `utility.library.presetMissing` | ko | K | Matches English; 'kept' is true since selection is unchanged. |  |
| `utility.library.presetMissing` | ja | K | Matches English; 'kept' is true because the selection is unchanged. |  |
| `utility.library.presetMissing` | cn | K | Matches English; kept claim is true since selection is unchanged. |  |
| `utility.library.presetMissing` | zh-Hant | K | Matches English; 'kept' is true because selection is unchanged on this path. |  |
| `utility.library.presetMissing` | de | K | Matches English; 'kept' is guaranteed since selection is unchanged. |  |
| `utility.library.presetMissing` | es | K | Matches English; 'kept' is true since selection is unchanged. |  |
| `utility.library.presetMissing` | vi | K | Matches English; 'kept' is true since selection is unchanged. |  |
| `utility.library.sheet.empty` | ko | A | New English: no longer claims the library has none; drops the unguaranteed library-wide statement. | 라이브러리에 워크스페이스용 스킬이 아직 없습니다. -> 사용할 수 있는 워크스페이스용 스킬이 없습니다. |
| `utility.library.sheet.empty` | ja | A | Follows new English 'No skills ... are available'; keeps the availability qualifier so it does not claim the library is empty. | ライブラリにワークスペース用のスキルはまだありません。 -> 利用できるワークスペース用のスキルはありません。 |
| `utility.library.sheet.empty` | cn | A | English changed to 'No skills for workspaces are available.'; text now matches it, dropping the unguaranteed 'library has none' claim. | 库中还没有适用于工作区的技能。 -> 当前没有可用于工作区的技能。 |
| `utility.library.sheet.empty` | zh-Hant | A | English changed; text must say no skills are available, not that the library has none (unreadable entries possible). | 程式庫中還沒有適用於工作區的技能。 -> 沒有可用於工作區的技能。 |
| `utility.library.sheet.empty` | de | A | English changed; German must say none are available, not that the library has none (may be unreadable). | Die Bibliothek enthält noch keine Skills für Arbeitsbereiche. -> Es sind keine Skills für Arbeitsbereiche verfügbar. |
| `utility.library.sheet.empty` | es | A | English changed: locale must match new English, dropping the unguaranteed 'library has none' claim. | La biblioteca aún no tiene habilidades para espacios de trabajo. -> No hay habilidades disponibles para espacios de trabajo. |
| `utility.library.sheet.empty` | vi | A | Follows new English 'are available'; adopts the truth-lens wording, and 'khả dụng' is already the locale's term for unavailable/available. | Thư viện chưa có kỹ năng nào cho không gian làm việc. -> Không có kỹ năng nào khả dụng cho không gian làm việc. |
| `utility.library.sheet.version` | ko | K | Matches English; fragment follows tag and comma. |  |
| `utility.library.sheet.version` | ja | K | Short fragment, matches English and the preceding tag. |  |
| `utility.library.sheet.version` | cn | K | Matches English fragment. |  |
| `utility.library.sheet.version` | zh-Hant | K | Matches English, interpolation kept; 版本 standard. |  |
| `utility.library.sheet.version` | de | K | Fragment matches English. |  |
| `utility.library.sheet.version` | es | K | Matches English; fragment after tag works. |  |
| `utility.library.sheet.version` | vi | K | Matches English; 'Phiên bản' standard. |  |
| `utility.library.skills.copied` | ko | K | Matches English; count excludes kept and refused files as in English. |  |
| `utility.library.skills.copied` | ja | K | Matches English; count and name interpolations intact. |  |
| `utility.library.skills.copied` | cn | K | Matches English; count and name interpolations intact. |  |
| `utility.library.skills.copied` | zh-Hant | K | Matches English; count excludes kept and refused files as English implies. |  |
| `utility.library.skills.copied` | de | K | Matches English; count interpolation intact. |  |
| `utility.library.skills.copied` | es | K | Matches English; interpolations intact. |  |
| `utility.library.skills.copied` | vi | K | Matches English; count and name interpolations intact. |  |
| `utility.library.skills.copyKept` | ko | A | New English drops the unguaranteed 'existing files were kept' clause. | (name) => &#96;스킬 "${name}"을(를) 복사하지 않았습니다. 기존 파일을 그대로 두었습니다.&#96; -> (name: string) => &#96;스킬 "${name}"을(를) 복사하지 않았습니다.&#96; |
| `utility.library.skills.copyKept` | ja | A | New English removes the existing-files-kept claim, false when every file was refused. | (name) => &#96;スキル「${name}」はコピーされませんでした。既存のファイルはそのまま残しました。&#96; -> (name: string) => &#96;スキル「${name}」はコピーされませんでした。&#96; |
| `utility.library.skills.copyKept` | cn | A | English changed to drop 'existing files were kept'; cn must say only that the skill was not copied. | (name) => &#96;技能“${name}”未被复制：已保留现有文件。&#96; -> (name: string) => &#96;技能“${name}”未被复制。&#96; |
| `utility.library.skills.copyKept` | zh-Hant | A | English changed; drops the 'existing files kept' claim that is false when every file was refused. | (name) => &#96;技能「${name}」未被複製：已保留現有檔案。&#96; -> (name: string) => &#96;技能「${name}」未被複製。&#96; |
| `utility.library.skills.copyKept` | de | A | English changed; the 'existing files kept' claim is removed to match new English. | (name) => &#96;Der Skill "${name}" wurde nicht kopiert: Die vorhandenen Dateien wurden beibehalten.&#96; -> (name: string) => &#96;Der Skill "${name}" wurde nicht kopiert.&#96; |
| `utility.library.skills.copyKept` | es | A | English changed: remove 'existing files kept' claim, false when all files were refused. Signature and interpolation kept. | (name) => &#96;La habilidad "${name}" no se copió: se mantuvieron los archivos existentes.&#96; -> (name: string) => &#96;La habilidad "${name}" no se copió.&#96; |
| `utility.library.skills.copyKept` | vi | A | English dropped 'existing files were kept' claim, false when all files were refused. | (name) => &#96;Kỹ năng "${name}" chưa được sao chép: các tệp hiện có đã được giữ lại.&#96; -> (name: string) => &#96;Kỹ năng "${name}" chưa được sao chép.&#96; |
| `utility.library.skills.intro` | ko | K | Matches English; terms consistent. |  |
| `utility.library.skills.intro` | ja | K | Matches English; no added claim. |  |
| `utility.library.skills.intro` | cn | K | Matches English. |  |
| `utility.library.skills.intro` | zh-Hant | K | Matches English; 助手 is the term used by the same WorkspaceManager screen strings, so the register claim does not hold. |  |
| `utility.library.skills.intro` | de | K | Matches English. |  |
| `utility.library.skills.intro` | es | K | Matches English. |  |
| `utility.library.skills.intro` | vi | K | Matches English. |  |
| `utility.library.skills.shadowed` | ko | K | Matches English; duplicate refs are indeed unused. |  |
| `utility.library.skills.shadowed` | ja | K | Matches English; duplicates are indeed not used. |  |
| `utility.library.skills.shadowed` | cn | K | Matches English; duplicate-not-used is accurate. |  |
| `utility.library.skills.shadowed` | zh-Hant | K | Matches English; duplicate-not-used is guaranteed by the call site. |  |
| `utility.library.skills.shadowed` | de | K | Matches English; duplicate refs are indeed unused. |  |
| `utility.library.skills.shadowed` | es | K | Matches English; claim true for duplicate refs. |  |
| `utility.library.skills.shadowed` | vi | K | Matches English; duplicate refs are indeed unused. |  |
| `utility.library.skills.updatedNote` | ko | K | Matches English; current content is used until accepted; 업데이트 수락 matches acceptUpdate button. |  |
| `utility.library.skills.updatedNote` | ja | K | Matches English and the current-content behavior; 承認 consistent. |  |
| `utility.library.skills.updatedNote` | cn | K | Matches English and documented behavior (ref follows current content). |  |
| `utility.library.skills.updatedNote` | zh-Hant | K | Matches English; current version used until accepted, per resolveSkillRefs. |  |
| `utility.library.skills.updatedNote` | de | K | Matches English and documented behavior (follows current content). |  |
| `utility.library.skills.updatedNote` | es | K | Matches English and documented behavior (current content followed). |  |
| `utility.library.skills.updatedNote` | vi | K | Matches English; current content is used per resolveSkillRefs. |  |
| `utility.limits.outOfRange` | ko | K | Matches English, keeps min/max interpolations and the off-remedy; polite register consistent. |  |
| `utility.limits.outOfRange` | ja | K | Matches English; 上限 and オフ agree with limits heading, note and outOfRangeMin; interpolations intact. |  |
| `utility.limits.outOfRange` | cn | K | Matches English; 上限 consistent with other limit strings in cn; min and max interpolations intact. |  |
| `utility.limits.outOfRange` | zh-Hant | K | Matches English meaning, both interpolations kept, concise remedy in standard 請 register. |  |
| `utility.limits.outOfRange` | de | K | Matches English, both interpolations kept, formal Sie imperative consistent. |  |
| `utility.limits.outOfRange` | es | K | Matches English meaning and remedy, both interpolations kept, tú imperative consistent with es. |  |
| `utility.limits.outOfRange` | vi | K | Matches English; min/max interpolations exact, states the remedy, register consistent. |  |
| `utility.limits.outOfRangeMin` | ko | K | Matches English; 이상 and 끄세요 fit; limit unchanged on this path. |  |
| `utility.limits.outOfRangeMin` | ja | K | Matches English; min interpolation intact, unit comes from the label. |  |
| `utility.limits.outOfRangeMin` | cn | K | Matches English; interpolation intact, remedy kept. |  |
| `utility.limits.outOfRangeMin` | zh-Hant | K | Matches English, interpolation kept, remedy preserved. |  |
| `utility.limits.outOfRangeMin` | de | K | Matches English; interpolation intact, Sie register consistent with outOfRange. |  |
| `utility.limits.outOfRangeMin` | es | K | Matches English; interpolation intact. |  |
| `utility.limits.outOfRangeMin` | vi | K | Matches English, interpolation intact. |  |
| `utility.notSavedNote` | ko | K | Matches English; in-memory loss claim holds. |  |
| `utility.notSavedNote` | ja | K | Matches English; loss claim holds for the in-memory copy. |  |
| `utility.notSavedNote` | cn | K | Matches English; in-memory loss claim holds. |  |
| `utility.notSavedNote` | zh-Hant | K | Matches English; keeps not-saved and lost-on-close consequence. |  |
| `utility.notSavedNote` | de | K | Matches English; loss consequence kept. |  |
| `utility.notSavedNote` | es | K | Matches English; true for the in-memory copy. |  |
| `utility.notSavedNote` | vi | K | Matches English; loss claim holds for the in-memory copy. |  |
| `utility.problemNotString` | ko | K | Matches English; field is a raw property name; 은(는) is not a count plural. |  |
| `utility.problemNotString` | ja | K | Matches English; field name interpolation intact. |  |
| `utility.problemNotString` | cn | K | Matches English; field name interpolation intact. |  |
| `utility.problemNotString` | zh-Hant | K | Matches English; field name interpolation kept; 字串 standard term. |  |
| `utility.problemNotString` | de | K | Matches English; 'Zeichenkette' is established term. |  |
| `utility.problemNotString` | es | K | Matches English; field name is a raw property name, interpolation intact. |  |
| `utility.problemNotString` | vi | K | Matches English; field name stays raw property name. |  |
| `utility.problemTemperature` | ko | K | Matches English; raw field name temperature kept as in English. |  |
| `utility.problemTemperature` | ja | K | Matches English; max interpolation intact. |  |
| `utility.problemTemperature` | cn | K | Matches English; property name left as code token. |  |
| `utility.problemTemperature` | zh-Hant | K | Matches English; temperature token and max interpolation kept. |  |
| `utility.problemTemperature` | de | K | Matches English; temperature kept as raw field name. |  |
| `utility.problemTemperature` | es | K | Matches English; temperature kept as property name. |  |
| `utility.problemTemperature` | vi | K | Matches English; temperature token kept. |  |
| `utility.readOnlyNewer` | ko | A | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: '마크다운으로 복사' and '.md로 저장' (ko.ts:5872-5873). | 이 대화는 더 새로운 버전의 앱에서 저장되어 여기서는 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다. -> 이 대화는 이 버전에서 이어갈 수 없는 형식이라 여기서는 읽기 전용입니다. "마크다운으로 복사"와 ".md로 저장"은 계속 사용할 수 있습니다. |
| `utility.readOnlyNewer` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use ja labels Markdownとしてコピー and .mdとして保存. | この会話は新しいバージョンのアプリで保存されたため、ここでは読み取り専用です。コピーと.mdとして保存は引き続き使えます。 -> この会話はこのバージョンでは続行できない形式のため、ここでは読み取り専用です。「Markdownとしてコピー」と「.mdとして保存」は引き続き使えます。 |
| `utility.readOnlyNewer` | cn | A | Gate 2 follow-up of the maintainer-approved English: Name buttons as cn labels them: 复制为 Markdown and 另存为 .md. | 此对话由较新版本的应用保存，在此处为只读。复制和另存为 Markdown 仍可使用。 -> 此对话的格式在当前版本中无法继续，因此在此处为只读。复制为 Markdown 和另存为 .md 仍可使用。 |
| `utility.readOnlyNewer` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use the locale's labels 複製為 Markdown and 另存為 .md. | 此對話由較新版本的應用程式儲存，在此處為唯讀。複製和另存為 Markdown 仍可使用。 -> 此對話的格式在此版本中無法繼續，因此在此處為唯讀。複製為 Markdown 和另存為 .md 仍可使用。 |
| `utility.readOnlyNewer` | de | A | Gate 2 follow-up of the maintainer-approved English: New English names the buttons as labeled; use de labels 'Als Markdown kopieren' and 'A... | Diese Unterhaltung wurde von einer neueren Version der App gespeichert und ist hier schreibgeschützt. Kopieren und Als .md speic... -> Diese Unterhaltung hat ein Format, das diese Version nicht fortsetzen kann, und ist hier daher schreibgeschützt. Als Markdown kopieren und Als .md speic... |
| `utility.readOnlyNewer` | es | A | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: Copiar como Markdown and Guardar como .md. | Esta conversación la guardó una versión más reciente de la aplicación y aquí es de solo lectura. Copiar y Guardar como .md sigue... -> Esta conversación tiene un formato que esta versión no puede continuar, por lo que aquí es de solo lectura. Copiar como Markdown y Guardar como .md sigue... |
| `utility.readOnlyNewer` | vi | A | Gate 2 follow-up of the maintainer-approved English: Name buttons as vi labels them: 'Sao chép dưới dạng Markdown' and 'Lưu dưới dạng .md'. | Cuộc trò chuyện này được lưu bởi phiên bản ứng dụng mới hơn và chỉ có thể đọc tại đây. Sao chép và Lưu dưới dạng .md vẫn... -> Cuộc trò chuyện này có định dạng mà phiên bản này không thể tiếp tục, nên chỉ có thể đọc tại đây. Sao chép dưới dạng Markdown và Lưu dưới dạng .md vẫn... |
| `utility.readOnlyWorkspaceGone` | ko | A | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: '마크다운으로 복사' and '.md로 저장'. | 이 대화의 워크스페이스가 더 이상 없어 읽기 전용입니다. 복사와 .md로 저장은 계속 사용할 수 있습니다. -> 이 대화의 워크스페이스가 더 이상 없어 읽기 전용입니다. "마크다운으로 복사"와 ".md로 저장"은 계속 사용할 수 있습니다. |
| `utility.readOnlyWorkspaceGone` | ja | A | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use ja labels Markdownとしてコピー and .mdとして保存. | この会話のワークスペースは存在しないため、読み取り専用です。コピーと.mdとして保存は引き続き使えます。 -> この会話のワークスペースは存在しないため、読み取り専用です。「Markdownとしてコピー」と「.mdとして保存」は引き続き使えます。 |
| `utility.readOnlyWorkspaceGone` | cn | A | Gate 2 follow-up of the maintainer-approved English: Name buttons as cn labels them: 复制为 Markdown and 另存为 .md. | 此对话的工作区已不存在，因此为只读。复制和另存为 Markdown 仍可使用。 -> 此对话的工作区已不存在，因此为只读。复制为 Markdown 和另存为 .md 仍可使用。 |
| `utility.readOnlyWorkspaceGone` | zh-Hant | A | Gate 2 follow-up of the maintainer-approved English: New English names both buttons; use the locale's labels 複製為 Markdown and 另存為 .md. | 此對話的工作區已不存在，因此為唯讀。複製和另存為 Markdown 仍可使用。 -> 此對話的工作區已不存在，因此為唯讀。複製為 Markdown 和另存為 .md 仍可使用。 |
| `utility.readOnlyWorkspaceGone` | de | A | Gate 2 follow-up of the maintainer-approved English: New English names the buttons as labeled; use de labels 'Als Markdown kopieren' and 'A... | ...st sie schreibgeschützt. Kopieren und Als .md speic... -> ...st sie schreibgeschützt. Als Markdown kopieren und Als .md speic... |
| `utility.readOnlyWorkspaceGone` | es | A | Gate 2 follow-up of the maintainer-approved English: Name the buttons as labeled: Copiar como Markdown and Guardar como .md. | ... de solo lectura. Copiar y Guardar como .md siguen... -> ... de solo lectura. Copiar como Markdown y Guardar como .md siguen... |
| `utility.readOnlyWorkspaceGone` | vi | A | Gate 2 follow-up of the maintainer-approved English: Name buttons as vi labels them: 'Sao chép dưới dạng Markdown' and 'Lưu dưới dạng .md'. | ...chỉ có thể đọc. Sao chép và Lưu dưới dạng .md vẫn ... -> ...chỉ có thể đọc. Sao chép dưới dạng Markdown và Lưu dưới dạng .md vẫn ... |
| `utility.scripts.approvalsCorrupt` | ko | K | Matches English; fail-closed outcome preserved; 승인 matches ko script terms. |  |
| `utility.scripts.approvalsCorrupt` | ja | K | Matches English and the fail-closed outcome. |  |
| `utility.scripts.approvalsCorrupt` | cn | K | Matches English; fail-closed claim is accurate. |  |
| `utility.scripts.approvalsCorrupt` | zh-Hant | K | Matches English; fail-closed consequence kept; 核准/指令碼 consistent. |  |
| `utility.scripts.approvalsCorrupt` | de | K | Matches English; fail-closed consequence kept; Freigabe term consistent. |  |
| `utility.scripts.approvalsCorrupt` | es | K | Matches English; fail-closed consequence kept. |  |
| `utility.scripts.approvalsCorrupt` | vi | K | Matches English; fail-closed consequence kept. |  |
| `utility.scripts.approvalsNewer` | ko | K | Matches English and remedy; 해제 matches revoke label in ko. |  |
| `utility.scripts.approvalsNewer` | ja | K | Matches English; 取り消す consistent with ja revoke labels. |  |
| `utility.scripts.approvalsNewer` | cn | K | Matches English; newer-format status is known here. |  |
| `utility.scripts.approvalsNewer` | zh-Hant | K | Matches English and remedy (update app). |  |
| `utility.scripts.approvalsNewer` | de | K | Matches English, keeps remedy. |  |
| `utility.scripts.approvalsNewer` | es | K | Matches English; remedy kept (newer format version is known here). |  |
| `utility.scripts.approvalsNewer` | vi | K | Matches English including remedy. |  |
| `utility.scripts.capsLine` | ko | K | Matches English; MiB left to #2003. |  |
| `utility.scripts.capsLine` | ja | K | Matches English, MiB left to #2003, interpolations intact. |  |
| `utility.scripts.capsLine` | cn | K | Matches English; MiB left to #2003; interpolations intact. |  |
| `utility.scripts.capsLine` | zh-Hant | K | Matches English, three interpolations kept; MiB left to #2003. |  |
| `utility.scripts.capsLine` | de | K | Matches English; MiB left to #2003. |  |
| `utility.scripts.capsLine` | es | K | Matches English; MiB left to #2003; interpolations intact. |  |
| `utility.scripts.capsLine` | vi | K | Matches English; MiB left to #2003; interpolations intact. |  |
| `utility.scripts.crNote` | ko | K | Matches English and remedy; U+000D and list interpolation intact. |  |
| `utility.scripts.crNote` | ja | K | Matches English; U+000D and list interpolation intact. |  |
| `utility.scripts.crNote` | cn | K | Matches English; U+000D and list interpolation intact. |  |
| `utility.scripts.crNote` | zh-Hant | K | Matches English, interpolation kept; remedy preserved. |  |
| `utility.scripts.crNote` | de | K | Matches English; interpolation intact, technical term correct. |  |
| `utility.scripts.crNote` | es | K | Matches English; remedy preserved. |  |
| `utility.scripts.crNote` | vi | K | Matches English; U+000D and list interpolation intact. |  |
| `utility.scripts.dialogHeading` | ko | K | Matches English question heading; 을(를) is not a count plural. |  |
| `utility.scripts.dialogHeading` | ja | K | Matches English question; name interpolation intact. |  |
| `utility.scripts.dialogHeading` | cn | K | Matches English question; 批准 consistent with script approval terms. |  |
| `utility.scripts.dialogHeading` | zh-Hant | K | Matches English; question form and name interpolation kept. |  |
| `utility.scripts.dialogHeading` | de | K | Matches English question; freigeben consistent with Freigaben. |  |
| `utility.scripts.dialogHeading` | es | K | Matches English; interpolation intact. |  |
| `utility.scripts.dialogHeading` | vi | K | Matches English; phê duyệt consistent across scripts keys. |  |
| `utility.scripts.dialogMeaning` | ko | K | Matches English, keeps all sandbox and per-call-ask consequences. |  |
| `utility.scripts.dialogMeaning` | ja | K | Keeps all sandbox and per-call confirmation statements from the English. |  |
| `utility.scripts.dialogMeaning` | cn | K | Matches English; all three restrictions and per-call ask preserved. |  |
| `utility.scripts.dialogMeaning` | zh-Hant | K | Matches English; all three restrictions and per-call prompt preserved. |  |
| `utility.scripts.dialogMeaning` | de | K | Matches English, all three restrictions and per-call ask kept. |  |
| `utility.scripts.dialogMeaning` | es | K | Matches English; all three guarantees and per-call ask preserved. |  |
| `utility.scripts.dialogMeaning` | vi | K | Keeps all three sandbox guarantees and per-call ask from English. |  |
| `utility.scripts.hiddenChars` | ko | K | Matches English; 삭제 remedy fine. |  |
| `utility.scripts.hiddenChars` | ja | K | Matches English problem and remedy. |  |
| `utility.scripts.hiddenChars` | cn | K | Matches English; list interpolation intact. |  |
| `utility.scripts.hiddenChars` | zh-Hant | K | Matches English, interpolation kept, remedy preserved. |  |
| `utility.scripts.hiddenChars` | de | K | Matches English; interpolation intact. |  |
| `utility.scripts.hiddenChars` | es | K | Matches English; remedy preserved. |  |
| `utility.scripts.hiddenChars` | vi | K | Matches English and remedy. |  |
| `utility.scripts.intro` | ko | K | Matches English; approval requirement preserved. |  |
| `utility.scripts.intro` | ja | K | Matches English approval requirement and per-device scope. |  |
| `utility.scripts.intro` | cn | K | Matches English; 您 consistent with neighbouring script strings. |  |
| `utility.scripts.intro` | zh-Hant | K | Matches English; approval-required condition preserved. |  |
| `utility.scripts.intro` | de | K | Matches English; Sie register. |  |
| `utility.scripts.intro` | es | K | Matches English; approval condition preserved. |  |
| `utility.scripts.intro` | vi | K | Matches English, including approval requirement. |  |
| `utility.scripts.limitReached` | ko | K | Matches English meaning. |  |
| `utility.scripts.limitReached` | ja | K | Matches English; states the cap reached. |  |
| `utility.scripts.limitReached` | cn | K | Matches English. |  |
| `utility.scripts.limitReached` | zh-Hant | K | Matches English; 已達上限 states the cap. |  |
| `utility.scripts.limitReached` | de | K | Matches English meaning. |  |
| `utility.scripts.limitReached` | es | K | Matches English. |  |
| `utility.scripts.limitReached` | vi | K | Matches English. |  |
| `utility.scripts.limits` | ko | K | Matches English; counter 개 and all five interpolations intact. |  |
| `utility.scripts.limits` | ja | K | Matches English; all five interpolations kept. |  |
| `utility.scripts.limits` | cn | K | Matches English; all five interpolations intact. |  |
| `utility.scripts.limits` | zh-Hant | K | Matches English, all five interpolations kept in order. |  |
| `utility.scripts.limits` | de | K | Matches English, all five interpolations kept in order. |  |
| `utility.scripts.limits` | es | K | Matches English; all five interpolations intact. |  |
| `utility.scripts.limits` | vi | K | Matches English; five interpolations intact. |  |
| `utility.scripts.none` | ko | K | Matches English; empty-state text effective. |  |
| `utility.scripts.none` | ja | K | Matches English; short empty state. |  |
| `utility.scripts.none` | cn | K | Matches English. |  |
| `utility.scripts.none` | zh-Hant | K | Matches English; short empty-state text. |  |
| `utility.scripts.none` | de | K | Matches English. |  |
| `utility.scripts.none` | es | K | Matches English; effective empty state. |  |
| `utility.scripts.none` | vi | K | Matches English. |  |
| `utility.scripts.notice.corrupt` | ko | K | Matches English; 초기화 matches the reset button label 스크립트 승인 초기화. |  |
| `utility.scripts.notice.corrupt` | ja | K | Matches English; 「スクリプト」セクション agrees with ja section naming. |  |
| `utility.scripts.notice.corrupt` | cn | K | Matches English; 重置 and 脚本 section term consistent. |  |
| `utility.scripts.notice.corrupt` | zh-Hant | K | Matches English cause and remedy; 區段 for section. |  |
| `utility.scripts.notice.corrupt` | de | K | Matches English incl. remedy; section name Skripte consistent. |  |
| `utility.scripts.notice.corrupt` | es | K | Matches English; consequence and remedy preserved. |  |
| `utility.scripts.notice.corrupt` | vi | K | Matches English including remedy. |  |
| `utility.scripts.paramDescriptionOf` | ko | K | Matches English label used inside lists. |  |
| `utility.scripts.paramDescriptionOf` | ja | K | Label fragment matching English. |  |
| `utility.scripts.paramDescriptionOf` | cn | K | Matches English label; interpolation intact. |  |
| `utility.scripts.paramDescriptionOf` | zh-Hant | K | Matches English label, interpolation kept. |  |
| `utility.scripts.paramDescriptionOf` | de | K | Label matches English. |  |
| `utility.scripts.paramDescriptionOf` | es | K | Matches English; interpolation intact. |  |
| `utility.scripts.paramDescriptionOf` | vi | K | Matches English; label only. |  |
| `utility.scripts.problem.description` | ko | K | Matches English; 1~max range intact. |  |
| `utility.scripts.problem.description` | ja | K | Matches English range; max interpolation intact. |  |
| `utility.scripts.problem.description` | cn | K | Matches English; range and interpolation intact. |  |
| `utility.scripts.problem.description` | zh-Hant | K | Matches English range, interpolation kept. |  |
| `utility.scripts.problem.description` | de | K | Matches English, Sie imperative consistent. |  |
| `utility.scripts.problem.description` | es | K | Matches English range and remedy. |  |
| `utility.scripts.problem.description` | vi | K | Matches English range. |  |
| `utility.scripts.problem.paramDescription` | ko | K | Matches English; range intact. |  |
| `utility.scripts.problem.paramDescription` | ja | K | Matches English range; consistent パラメーター term. |  |
| `utility.scripts.problem.paramDescription` | cn | K | Matches English. |  |
| `utility.scripts.problem.paramDescription` | zh-Hant | K | Matches English range, interpolation kept. |  |
| `utility.scripts.problem.paramDescription` | de | K | Matches English. |  |
| `utility.scripts.problem.paramDescription` | es | K | Matches English. |  |
| `utility.scripts.problem.paramDescription` | vi | K | Matches English range. |  |
| `utility.scripts.problem.paramName` | ko | K | Matches English pattern rule: start, charset, 64 max. |  |
| `utility.scripts.problem.paramName` | ja | K | Matches English pattern rules and 64 limit. |  |
| `utility.scripts.problem.paramName` | cn | K | Matches English rule (letter or _, 64 chars). |  |
| `utility.scripts.problem.paramName` | zh-Hant | K | Matches English rule: letter or _ start, 64 chars max. |  |
| `utility.scripts.problem.paramName` | de | K | Matches English pattern rules. |  |
| `utility.scripts.problem.paramName` | es | K | Matches English rule. |  |
| `utility.scripts.problem.paramName` | vi | K | Matches English pattern and 64-character cap. |  |
| `utility.scripts.problem.source` | ko | K | Matches English as it stands. English is awkward for an empty source (enDefect: suggest 'Enter source, up to <max>'), but ko is faithful. |  |
| `utility.scripts.problem.source` | ja | R | English defect: 'Enter source of up to max' is wrong for empty source; suggested 'Enter source, up to <max>.' ja mirrors it faithfully. |  |
| `utility.scripts.problem.source` | cn | K | English unchanged; cn matches it, keeps ${max} and signature. Empty-source wording awkwardness is an English matter. |  |
| `utility.scripts.problem.source` | zh-Hant | R | English 'Enter source of up to <max>' is wrong for an empty source; zh-Hant mirrors it. Suggested English: 'Enter source, up to <max>.' |  |
| `utility.scripts.problem.source` | de | K | Faithful to current English, Sie register, signature kept. English wording is wrong for empty source; see enDefect note. |  |
| `utility.scripts.problem.source` | es | K | es matches English as it stands, tú register consistent; English wording is slightly off for empty source (suggest 'Enter source, up to <ma... |  |
| `utility.scripts.problem.source` | vi | K | Matches English, keeps (max) interpolation; wording also reads acceptably for empty source. Minor English imprecision noted for integrator. |  |
| `utility.scripts.problem.tooManyParams` | ko | K | Matches English; 개 counter and max intact. |  |
| `utility.scripts.problem.tooManyParams` | ja | K | Matches English limit statement. |  |
| `utility.scripts.problem.tooManyParams` | cn | K | Matches English. |  |
| `utility.scripts.problem.tooManyParams` | zh-Hant | K | Matches English, interpolation kept. |  |
| `utility.scripts.problem.tooManyParams` | de | K | Matches English. |  |
| `utility.scripts.problem.tooManyParams` | es | K | Matches English. |  |
| `utility.scripts.problem.tooManyParams` | vi | K | Matches English. |  |
| `utility.scripts.revokeAllNote` | ko | K | Matches English; 모두 해제 equals the ko revokeAll label. |  |
| `utility.scripts.revokeAllNote` | ja | K | Quoted labels match ja heading and revokeAll label; meaning preserved. |  |
| `utility.scripts.revokeAllNote` | cn | K | Matches English; 全部撤销 matches the revokeAll label in cn.ts. |  |
| `utility.scripts.revokeAllNote` | zh-Hant | K | Matches English; 全部撤銷 mirrors the referenced control label. |  |
| `utility.scripts.revokeAllNote` | de | K | Quoted labels match de 'Alle widerrufen' and 'Werkzeug-Freigaben für Arbeitsbereiche' headings. |  |
| `utility.scripts.revokeAllNote` | es | K | Matches English; quoted label and section name consistent with English. |  |
| `utility.scripts.revokeAllNote` | vi | K | Matches English; quoted label matches 'Thu hồi tất cả' term. |  |
| `utility.scripts.sourceLeft` | ko | K | Matches English counter. |  |
| `utility.scripts.sourceLeft` | ja | K | Short counter matching English. |  |
| `utility.scripts.sourceLeft` | cn | K | Matches English counter. |  |
| `utility.scripts.sourceLeft` | zh-Hant | K | Matches English counter, interpolation kept. |  |
| `utility.scripts.sourceLeft` | de | K | Matches English counter. |  |
| `utility.scripts.sourceLeft` | es | K | Matches English; short counter. |  |
| `utility.scripts.sourceLeft` | vi | K | Matches English. |  |
| `utility.scripts.sourceOver` | ko | K | Matches English; interpolations and remedy intact. |  |
| `utility.scripts.sourceOver` | ja | K | Matches English; over and max interpolations intact, remedy kept. |  |
| `utility.scripts.sourceOver` | cn | K | Understandable, mirrors English and zh-Hant order, both interpolations present. Two verifiers rejected; rewrite is taste-only with no named... |  |
| `utility.scripts.sourceOver` | zh-Hant | K | Matches English and cn, both interpolations kept; stiff order is taste only, so no edit. |  |
| `utility.scripts.sourceOver` | de | K | Matches English; both interpolations kept. |  |
| `utility.scripts.sourceOver` | es | K | Matches English; interpolations intact, remedy kept. |  |
| `utility.scripts.sourceOver` | vi | K | Matches English, interpolations intact; awkward but clear. |  |
| `utility.scripts.tooLarge` | ko | K | Matches English; refusal and remedy preserved. |  |
| `utility.scripts.tooLarge` | ja | K | Matches English refusal and remedy; interpolations intact. |  |
| `utility.scripts.tooLarge` | cn | K | Matches English; remedy and interpolations intact. |  |
| `utility.scripts.tooLarge` | zh-Hant | K | Matches English, both interpolations kept, remedy preserved. |  |
| `utility.scripts.tooLarge` | de | K | Matches English; refusal and remedy kept. |  |
| `utility.scripts.tooLarge` | es | K | Matches English; refusal and remedy preserved. |  |
| `utility.scripts.tooLarge` | vi | K | Matches English, including refusal and remedy. |  |
| `utility.servers.appOnly` | ko | K | Matches English; no unguaranteed claim; register consistent. |  |
| `utility.servers.appOnly` | ja | K | Matches English, no unguaranteed claim; terms consistent with file. |  |
| `utility.servers.appOnly` | cn | K | Matches English; states unavailability this reply, consistent with the call site. |  |
| `utility.servers.appOnly` | zh-Hant | K | Matches English; terms 應用程式/工具 consistent. |  |
| `utility.servers.appOnly` | de | K | Matches English, Sie-neutral, no unguaranteed claim. |  |
| `utility.servers.appOnly` | es | K | Matches English, tú-neutral, no unguaranteed claim. |  |
| `utility.servers.appOnly` | vi | K | Matches English; terms consistent (máy chủ, không gian làm việc); no unguaranteed claim. |  |
| `utility.servers.declinedOnPage` | ko | K | Matches English; button name 다시 묻기 equals workspace.askAgain label in ko.ts. |  |
| `utility.servers.declinedOnPage` | ja | K | Matches English; button name 「再度確認」 equals workspace.askAgain label in ja.ts. |  |
| `utility.servers.declinedOnPage` | cn | K | Matches English; "再次询问" equals the cn workspace.askAgain button label (cn.ts:6172). |  |
| `utility.servers.declinedOnPage` | zh-Hant | A | Register: rest of the utility block quotes UI labels with 「」 (41 vs 2 straight, e.g. capReached 選「是」); meaning and interpolation unchanged. | (server) => &#96;${server} 已被您拒絕，因此未啟動。如需再次詢問，請在工作區的伺服器中選擇"再次詢問"。&#96; -> (server) => &#96;${server} 已被您拒絕，因此未啟動。如需再次詢問，請在工作區的伺服器中選擇「再次詢問」。&#96; |
| `utility.servers.declinedOnPage` | de | K | Matches English; 'Erneut fragen' equals the workspace.askAgain label; Sie register. |  |
| `utility.servers.declinedOnPage` | es | K | Matches English; 'Preguntar de nuevo' equals the workspace.askAgain label in es.ts. |  |
| `utility.servers.declinedOnPage` | vi | K | Matches English; "Hỏi lại" equals the workspace.askAgain button label in vi.ts. |  |
| `utility.servers.desktopOnly` | ko | K | Matches English, short and effective. |  |
| `utility.servers.desktopOnly` | ja | K | Matches English and interpolation intact. |  |
| `utility.servers.desktopOnly` | cn | K | Matches English meaning and terms (桌面应用). |  |
| `utility.servers.desktopOnly` | zh-Hant | K | Matches English, no added claim. |  |
| `utility.servers.desktopOnly` | de | K | Matches English meaning and interpolation. |  |
| `utility.servers.desktopOnly` | es | K | Matches English and call site. |  |
| `utility.servers.desktopOnly` | vi | K | Matches English; ứng dụng máy tính is the established desktop term. |  |
| `utility.servers.editor.desktopOnlyNote` | ko | K | Matches English and the static editor help role. |  |
| `utility.servers.editor.desktopOnlyNote` | ja | K | Matches English; 'プログラム' agrees with kindStdio label. |  |
| `utility.servers.editor.desktopOnlyNote` | cn | K | Matches English; "程序" is the cn term for the stdio program kind. |  |
| `utility.servers.editor.desktopOnlyNote` | zh-Hant | K | Matches English; 程式 matches kindStdio label. |  |
| `utility.servers.editor.desktopOnlyNote` | de | K | Faithful to English; 'Programme' matches the program kind label. |  |
| `utility.servers.editor.desktopOnlyNote` | es | K | Matches English; 'programas' matches kindStdio 'Programa (stdio)'. |  |
| `utility.servers.editor.desktopOnlyNote` | vi | K | Faithful to English and to the persistent note's meaning; consistent terms. |  |
| `utility.servers.editor.signedOut` | ko | K | Matches English; 로그아웃 consistent with 로그인 terminology. |  |
| `utility.servers.editor.signedOut` | ja | K | Matches English; サインアウト consistent with other sign-in strings. |  |
| `utility.servers.editor.signedOut` | cn | K | Matches English; 退出登录 consistent with the sign-in strings using 登录. |  |
| `utility.servers.editor.signedOut` | zh-Hant | K | Matches English; 登出 consistent with 登入 elsewhere. |  |
| `utility.servers.editor.signedOut` | de | K | Matches English; sign-in terms consistent with signIn.done. |  |
| `utility.servers.editor.signedOut` | es | K | Matches English, correct interpolation. |  |
| `utility.servers.editor.signedOut` | vi | K | Matches English; đăng xuất consistent with đăng nhập elsewhere; interpolation intact. |  |
| `utility.servers.invalidAddress` | ko | K | Faithful to English; English narrowness (https only, http loopback/LAN also valid) is an en issue, not locale. |  |
| `utility.servers.invalidAddress` | ja | K | Faithful to English; the narrowness of 'https://' is an English issue. |  |
| `utility.servers.invalidAddress` | cn | K | Faithful to English; English narrowness (only https:// named) is the source issue, not the translation. |  |
| `utility.servers.invalidAddress` | zh-Hant | K | Faithful to English as it stands; English narrowness reported in enDefect. |  |
| `utility.servers.invalidAddress` | de | K | Faithful to English; Sie register; interpolation intact. |  |
| `utility.servers.invalidAddress` | es | K | Faithful to English; narrowness of 'https://' is an English issue, not a translation defect. |  |
| `utility.servers.invalidAddress` | vi | K | Mirrors English faithfully; interpolation and https:// preserved. |  |
| `utility.servers.needsLan` | ko | K | Matches English; no added claim. |  |
| `utility.servers.needsLan` | ja | K | Matches English meaning and remedy. |  |
| `utility.servers.needsLan` | cn | K | Matches English; 局域网 is consistent with publicHttp. |  |
| `utility.servers.needsLan` | zh-Hant | K | Matches English meaning and remedy. |  |
| `utility.servers.needsLan` | de | K | Matches English; no added claim. |  |
| `utility.servers.needsLan` | es | K | Matches English meaning and consequence. |  |
| `utility.servers.needsLan` | vi | K | Matches English; mạng cục bộ consistent; remedy kept. |  |
| `utility.servers.needsSecret` | ko | K | Matches English; 비밀 값 is the term already used in secretUnavailable. |  |
| `utility.servers.needsSecret` | ja | K | Matches English; no extra claim added. |  |
| `utility.servers.needsSecret` | cn | K | Matches English; no unguaranteed claim added in cn. |  |
| `utility.servers.needsSecret` | zh-Hant | K | Matches English; 金鑰值 term consistent. |  |
| `utility.servers.needsSecret` | de | K | Matches English; 'geheimer Wert' is a consistent rendering of secret. |  |
| `utility.servers.needsSecret` | es | K | Matches English; 'valor secreto' consistent with other locales. |  |
| `utility.servers.needsSecret` | vi | K | Matches English; giá trị bí mật consistent with the 'secret' term. |  |
| `utility.servers.needsSignIn` | ko | K | Matches English; 로그인 consistent with the Sign in button label. |  |
| `utility.servers.needsSignIn` | ja | K | Matches English, polite register consistent. |  |
| `utility.servers.needsSignIn` | cn | K | Matches English; 登录 and 请 imperative are standard. |  |
| `utility.servers.needsSignIn` | zh-Hant | K | Matches English. |  |
| `utility.servers.needsSignIn` | de | K | Matches English; Sie register. |  |
| `utility.servers.needsSignIn` | es | K | Matches English; 'iniciar sesión' used consistently in es. |  |
| `utility.servers.needsSignIn` | vi | K | Matches English; đăng nhập and trang của máy chủ are consistent. |  |
| `utility.servers.page.intro` | ko | K | Matches English; storage and backup distinction preserved. |  |
| `utility.servers.page.intro` | ja | K | Matches English including .rtb/.bin distinction. |  |
| `utility.servers.page.intro` | cn | K | Matches English storage and backup distinctions exactly. |  |
| `utility.servers.page.intro` | zh-Hant | K | Matches English storage and backup distinctions. |  |
| `utility.servers.page.intro` | de | K | Matches English storage and backup distinction. |  |
| `utility.servers.page.intro` | es | K | Matches English incl. .rtb/.bin distinction; terms consistent. |  |
| `utility.servers.page.intro` | vi | K | Matches English; storage and backup distinction preserved. |  |
| `utility.servers.page.starterAdded` | ko | K | Matches English; interpolation and quotes intact. |  |
| `utility.servers.page.starterAdded` | ja | K | Matches English; interpolation and quotes intact. |  |
| `utility.servers.page.starterAdded` | cn | K | Matches English; interpolation and straight quotes intact. |  |
| `utility.servers.page.starterAdded` | zh-Hant | A | Register: utility block quotes names with 「」 (e.g. failurePresetGone, deleteWorkspaceConfirm); straight quotes are outlier. Interpolation i... | (name) => &#96;已新增"${name}"。&#96; -> (name) => &#96;已新增「${name}」。&#96; |
| `utility.servers.page.starterAdded` | de | K | Matches English; quotes and interpolation preserved. |  |
| `utility.servers.page.starterAdded` | es | K | Matches English, interpolation intact. |  |
| `utility.servers.page.starterAdded` | vi | K | Matches English; straight quotes and interpolation intact. |  |
| `utility.servers.publicHttp` | ko | K | Matches English meaning and remedies. |  |
| `utility.servers.publicHttp` | ja | K | Matches English meaning and remedy. |  |
| `utility.servers.publicHttp` | cn | K | Matches English meaning, remedy and terms. |  |
| `utility.servers.publicHttp` | zh-Hant | K | Matches English meaning and remedy. |  |
| `utility.servers.publicHttp` | de | K | Faithful to English; interpolation intact. |  |
| `utility.servers.publicHttp` | es | K | Matches English meaning and remedy. |  |
| `utility.servers.publicHttp` | vi | K | Matches English meaning and remedy; interpolation intact. |  |
| `utility.servers.runCap` | ko | K | Matches English; count and branch preserved, ko has no plural distinction. |  |
| `utility.servers.runCap` | ja | K | Matches English; count branches intact, Japanese needs no plural distinction. |  |
| `utility.servers.runCap` | cn | K | Matches English; count 1 and plural branches preserved, 个 measure word correct. |  |
| `utility.servers.runCap` | zh-Hant | K | Matches English; count 1 and plural branches correct, no plural marking needed. |  |
| `utility.servers.runCap` | de | K | Singular and plural branches both correct against English. |  |
| `utility.servers.runCap` | es | K | Singular/plural branches correct for 1 and N; matches English. |  |
| `utility.servers.runCap` | vi | K | Singular/plural branches preserved; Vietnamese needs no plural change; counts correct. |  |
| `utility.servers.serverCap` | ko | K | Matches English; both count branches correct. |  |
| `utility.servers.serverCap` | ja | K | Matches English; both count branches and interpolations intact. |  |
| `utility.servers.serverCap` | cn | K | Matches English; count branches and 128/64 numbers intact. |  |
| `utility.servers.serverCap` | zh-Hant | K | Matches English; both count branches intact. |  |
| `utility.servers.serverCap` | de | K | Singular and plural branches correct; matches English. |  |
| `utility.servers.serverCap` | es | K | Plural logic and count intact; matches English. |  |
| `utility.servers.serverCap` | vi | K | Matches English; count branches and interpolations intact. |  |
| `utility.servers.serverChanged` | ko | K | Matches English including tools-unavailable consequence. |  |
| `utility.servers.serverChanged` | ja | K | Matches English including 'tools unavailable' consequence. |  |
| `utility.servers.serverChanged` | cn | K | Matches English meaning and keeps the tools-unavailable outcome; "开始时" vs "while starting" is taste. |  |
| `utility.servers.serverChanged` | zh-Hant | K | Matches English including the tools-unavailable consequence. |  |
| `utility.servers.serverChanged` | de | K | Matches English including the tools-unavailable outcome. |  |
| `utility.servers.serverChanged` | es | K | Matches English incl. consequence 'tools unavailable'. |  |
| `utility.servers.serverChanged` | vi | K | Matches English including the unavailable-in-this-reply consequence. |  |
| `utility.servers.signIn.clearText` | ko | K | Matches English; keeps unencrypted-token consequence and confirm question. |  |
| `utility.servers.signIn.clearText` | ja | K | Matches English; unencrypted-token consequence and confirm question preserved. |  |
| `utility.servers.signIn.clearText` | cn | K | Matches English; keeps the unencrypted-token consequence and Continue question. |  |
| `utility.servers.signIn.clearText` | zh-Hant | K | Matches English; keeps unencrypted-token consequence and confirmation. |  |
| `utility.servers.signIn.clearText` | de | K | Keeps the unencrypted-token consequence and the Continue question at full force. |  |
| `utility.servers.signIn.clearText` | es | K | Keeps unencrypted-token consequence and confirm question. |  |
| `utility.servers.signIn.clearText` | vi | K | Matches English, keeps the unencrypted-token consequence and the Continue question. |  |
| `utility.servers.signIn.done` | ko | K | Matches English, short confirmation. |  |
| `utility.servers.signIn.done` | ja | K | Matches English. |  |
| `utility.servers.signIn.done` | cn | K | Matches English; short routine success. |  |
| `utility.servers.signIn.done` | zh-Hant | K | Matches English. |  |
| `utility.servers.signIn.done` | de | K | Matches English. |  |
| `utility.servers.signIn.done` | es | K | Matches English; consistent with other sign-in strings. |  |
| `utility.servers.signIn.done` | vi | K | Matches English; short routine success. |  |
| `utility.servers.signIn.noRegistration` | ko | K | Matches English; no extra claim. |  |
| `utility.servers.signIn.noRegistration` | ja | K | Matches English. |  |
| `utility.servers.signIn.noRegistration` | cn | K | Matches English; no extra cause claimed. |  |
| `utility.servers.signIn.noRegistration` | zh-Hant | K | Matches English meaning. |  |
| `utility.servers.signIn.noRegistration` | de | K | Matches English; no extra claim. |  |
| `utility.servers.signIn.noRegistration` | es | K | Matches English meaning and outcome. |  |
| `utility.servers.signIn.noRegistration` | vi | K | Matches English; no extra cause claimed. |  |
| `utility.servers.signIn.notNeeded` | ko | K | Matches English; any overclaim is in the English source. |  |
| `utility.servers.signIn.notNeeded` | ja | K | Matches English; any overclaim is in the English source. |  |
| `utility.servers.signIn.notNeeded` | cn | K | Matches English; the claim comes from English, not the translation. |  |
| `utility.servers.signIn.notNeeded` | zh-Hant | K | Matches English. |  |
| `utility.servers.signIn.notNeeded` | de | K | Matches English. |  |
| `utility.servers.signIn.notNeeded` | es | K | Matches English; no extra claim added. |  |
| `utility.servers.signIn.notNeeded` | vi | K | Matches English as it stands. |  |
| `utility.servers.signIn.otherHosts` | ko | K | Matches English; hosts interpolation and confirm question kept. |  |
| `utility.servers.signIn.otherHosts` | ja | K | Matches English; hosts interpolation and confirm question intact. |  |
| `utility.servers.signIn.otherHosts` | cn | K | Matches English; hosts interpolation and confirm question preserved. |  |
| `utility.servers.signIn.otherHosts` | zh-Hant | K | Matches English; hosts interpolation and confirmation kept. |  |
| `utility.servers.signIn.otherHosts` | de | K | Matches English and keeps the Continue confirmation. |  |
| `utility.servers.signIn.otherHosts` | es | K | Matches English, hosts interpolation and confirm question intact. |  |
| `utility.servers.signIn.otherHosts` | vi | K | Matches English; hosts interpolation and Continue question preserved. |  |
| `utility.servers.signIn.ownKey` | ko | K | Matches English meaning. |  |
| `utility.servers.signIn.ownKey` | ja | K | Matches English. |  |
| `utility.servers.signIn.ownKey` | cn | K | Matches English meaning; 密钥 consistent with needsSecret. |  |
| `utility.servers.signIn.ownKey` | zh-Hant | K | Matches English. |  |
| `utility.servers.signIn.ownKey` | de | K | Matches English. |  |
| `utility.servers.signIn.ownKey` | es | K | Matches English; 'clave propia' consistent. |  |
| `utility.servers.signIn.ownKey` | vi | K | Matches English; khóa consistent with key term. |  |
| `utility.servers.signIn.pastePrompt` | ko | K | Matches English; instruction and paste action preserved. |  |
| `utility.servers.signIn.pastePrompt` | ja | K | Matches English and the designed flow. |  |
| `utility.servers.signIn.pastePrompt` | cn | K | Matches English; the flow and remedy are preserved. |  |
| `utility.servers.signIn.pastePrompt` | zh-Hant | K | Matches English flow; imperative 請 register fine. |  |
| `utility.servers.signIn.pastePrompt` | de | K | Matches English; Sie imperatives consistent with the screen. |  |
| `utility.servers.signIn.pastePrompt` | es | K | Matches English instruction and flow. |  |
| `utility.servers.signIn.pastePrompt` | vi | K | Matches English; remedy steps preserved; register consistent (Hãy ... ). |  |
| `utility.servers.signIn.wrongAddress` | ko | K | Matches English; remedy preserved. |  |
| `utility.servers.signIn.wrongAddress` | ja | K | Matches English including remedy. |  |
| `utility.servers.signIn.wrongAddress` | cn | K | Matches English; restart remedy preserved. |  |
| `utility.servers.signIn.wrongAddress` | zh-Hant | K | Matches English meaning and remedy. |  |
| `utility.servers.signIn.wrongAddress` | de | K | Matches English and keeps the restart remedy. |  |
| `utility.servers.signIn.wrongAddress` | es | K | Matches English, keeps remedy. |  |
| `utility.servers.signIn.wrongAddress` | vi | K | Matches English; restart remedy kept. |  |
| `utility.servers.skippedTools` | ko | K | Matches English; count branches and cause preserved. |  |
| `utility.servers.skippedTools` | ja | K | Matches English; count branches intact. |  |
| `utility.servers.skippedTools` | cn | K | Matches English; count branches and invalid-or-duplicate reason preserved. |  |
| `utility.servers.skippedTools` | zh-Hant | K | Matches English; count branches intact. |  |
| `utility.servers.skippedTools` | de | K | Singular and plural branches correct against English. |  |
| `utility.servers.skippedTools` | es | K | Plural branches correct; matches English. |  |
| `utility.servers.skippedTools` | vi | K | Matches English; count branches and interpolations intact. |  |
| `utility.servers.timedOut` | ko | K | Matches English; hardcoded 20 seconds and missing consequence are English-source issues. |  |
| `utility.servers.timedOut` | ja | K | Faithful to English; the literal 20 seconds is an English source matter. |  |
| `utility.servers.timedOut` | cn | K | Faithful to English; any fix belongs to the English source, which hardcodes 20 seconds. |  |
| `utility.servers.timedOut` | zh-Hant | K | Faithful to English as it stands; English defect noted. |  |
| `utility.servers.timedOut` | de | K | Matches English including the 20 seconds figure. |  |
| `utility.servers.timedOut` | es | K | Faithful to English; English defect is the source's, not the translation's. |  |
| `utility.servers.timedOut` | vi | K | Faithful to English; 20 seconds literal mirrored from source. |  |
| `utility.servers.unreachable` | ko | K | Matches English; overclaim of connection failure comes from the English source. |  |
| `utility.servers.unreachable` | ja | K | Faithful to English; overclaim of connection failure lives in the English source. |  |
| `utility.servers.unreachable` | cn | K | Faithful to English including the tools-unavailable outcome. |  |
| `utility.servers.unreachable` | zh-Hant | K | Faithful to English as it stands; English defect noted. |  |
| `utility.servers.unreachable` | de | K | Matches English. |  |
| `utility.servers.unreachable` | es | K | Faithful to English; overclaim comes from English source. |  |
| `utility.servers.unreachable` | vi | K | Matches English including the unavailable consequence. |  |
| `utility.servers.workspace.askedAgain` | ko | K | Matches English; 확인을 요청합니다 is natural for ask-before-start. |  |
| `utility.servers.workspace.askedAgain` | ja | K | Matches English. |  |
| `utility.servers.workspace.askedAgain` | cn | K | Matches English; 询问 consistent with askAgain label. |  |
| `utility.servers.workspace.askedAgain` | zh-Hant | K | Matches English. |  |
| `utility.servers.workspace.askedAgain` | de | K | Matches English. |  |
| `utility.servers.workspace.askedAgain` | es | K | Matches English; reflects the Ask again action. |  |
| `utility.servers.workspace.askedAgain` | vi | K | Matches English; short status. |  |
| `utility.servers.workspace.changedCommand` | ko | K | Matches English; interpolation intact. |  |
| `utility.servers.workspace.changedCommand` | ja | K | Matches English; interpolation intact. |  |
| `utility.servers.workspace.changedCommand` | cn | K | Matches English; command interpolation intact. |  |
| `utility.servers.workspace.changedCommand` | zh-Hant | K | Matches English; command interpolation intact. |  |
| `utility.servers.workspace.changedCommand` | de | K | Matches English; follows the changedNote line. |  |
| `utility.servers.workspace.changedCommand` | es | K | Matches English, interpolation intact. |  |
| `utility.servers.workspace.changedCommand` | vi | K | Matches English; command interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | ko | K | Matches English; interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | ja | K | Matches English; interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | cn | K | Matches English; url interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | zh-Hant | K | Matches English; url interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | de | K | Matches English. |  |
| `utility.servers.workspace.changedUrl` | es | K | Matches English, interpolation intact. |  |
| `utility.servers.workspace.changedUrl` | vi | K | Matches English; url interpolation intact. |  |
| `utility.servers.workspace.intro` | ko | K | Matches English; 워크스페이스 and 어시스턴트 terms consistent. |  |
| `utility.servers.workspace.intro` | ja | K | Matches English; ワークスペース and アシスタント consistent. |  |
| `utility.servers.workspace.intro` | cn | K | Matches English; terms 工作区, 助手 and 工具 consistent. |  |
| `utility.servers.workspace.intro` | zh-Hant | K | Matches English; 助理 consistent with other assistant strings. |  |
| `utility.servers.workspace.intro` | de | K | Matches English. |  |
| `utility.servers.workspace.intro` | es | K | Matches English; mirrors es skills.intro wording 'activadas aquí'. |  |
| `utility.servers.workspace.intro` | vi | K | Matches English; trợ lý and không gian làm việc consistent. |  |
| `utility.servers.workspace.shadowed` | ko | K | Matches English; short effective note. |  |
| `utility.servers.workspace.shadowed` | ja | K | Matches English; first-entry-wins meaning preserved. |  |
| `utility.servers.workspace.shadowed` | cn | K | Matches English; states the ignored-entry outcome. |  |
| `utility.servers.workspace.shadowed` | zh-Hant | K | Matches English. |  |
| `utility.servers.workspace.shadowed` | de | K | Matches English. |  |
| `utility.servers.workspace.shadowed` | es | K | Matches English meaning. |  |
| `utility.servers.workspace.shadowed` | vi | K | Matches English; short and accurate. |  |
| `utility.slash.skillNeedsName` | ko | K | Matches English; command tokens preserved. |  |
| `utility.slash.skillNeedsName` | ja | K | Matches English, including /skill example and /? hint. |  |
| `utility.slash.skillNeedsName` | cn | K | Matches English; 技能 term consistent, /skill and /? tokens intact. |  |
| `utility.slash.skillNeedsName` | zh-Hant | K | Matches English; command tokens intact. |  |
| `utility.slash.skillNeedsName` | de | R | du register, but whole slash block (and compactNeedsPreset) is du apart from skillReadFailed; block-level register is a maintainer decision. |  |
| `utility.slash.skillNeedsName` | es | K | Matches English; slash block, skillChip, /skill command and sources heading all use 'skill'; changing three strings would split the screen'... |  |
| `utility.slash.skillNeedsName` | vi | K | Matches English; kỹ năng consistent; slash tokens preserved. |  |
| `utility.slash.skillNoWorkspace` | ko | K | Matches English; both remedies preserved. |  |
| `utility.slash.skillNoWorkspace` | ja | K | Matches English cause and both remedies. |  |
| `utility.slash.skillNoWorkspace` | cn | K | Matches English; both remedies preserved. |  |
| `utility.slash.skillNoWorkspace` | zh-Hant | A | Inconsistent term: 新建 is Mainland-leaning and appears nowhere else; file uses 開始新對話 for starting a conversation. | 此對話沒有工作區，因此沒有技能。請為其選擇工作區，或新建帶工作區的對話。 -> 此對話沒有工作區，因此沒有技能。請為其選擇工作區，或開始一個有工作區的新對話。 |
| `utility.slash.skillNoWorkspace` | de | R | du register ('Wähle', 'starte'); neighbours in slash block are du, so not a single-string register fix. |  |
| `utility.slash.skillNoWorkspace` | es | K | Matches English and remedy; 'skills' consistent with the slash block neighbours (helpSkills, skillChip); term-only taste edit. |  |
| `utility.slash.skillNoWorkspace` | vi | K | Matches English; remedy kept. |  |
| `utility.slash.skillNotFound` | ko | K | Matches English; {name} placeholder and remedies preserved. |  |
| `utility.slash.skillNotFound` | ja | K | Matches English; {name} placeholder and remedies intact. |  |
| `utility.slash.skillNotFound` | cn | K | Matches English; {name} placeholder and straight quotes intact. |  |
| `utility.slash.skillNotFound` | zh-Hant | K | Matches English; {name} placeholder intact, 「」 is the file's dominant quoting. |  |
| `utility.slash.skillNotFound` | de | R | English stands and matches, but the string is du ('Aktiviere', 'gib ... ein'). Whole slash block is du except skillReadFailed; block not co... |  |
| `utility.slash.skillNotFound` | es | K | Matches English, {name} intact; 'skill' consistent with adjacent skillAmbiguous, skillReadNotice and /skill command; no meaning defect. |  |
| `utility.slash.skillNotFound` | vi | K | Matches English; {name} placeholder and remedy intact. |  |
| `utility.slash.skillReadNotice` | ko | K | Model-facing text; matches English with {name} and SKILL.md intact. |  |
| `utility.slash.skillReadNotice` | ja | K | Model-facing text, matches English; {name} intact. |  |
| `utility.slash.skillReadNotice` | cn | K | Model-facing text; matches English, {name} and SKILL.md intact. |  |
| `utility.slash.skillReadNotice` | zh-Hant | K | Model-facing text matching English; {name} intact. |  |
| `utility.slash.skillReadNotice` | de | K | Model-facing text addressing the AI, not a user; meaning matches English. |  |
| `utility.slash.skillReadNotice` | es | K | Model-facing text, matches English, {name} intact. |  |
| `utility.slash.skillReadNotice` | vi | K | Model-facing text; faithful to English with {name} and SKILL.md preserved. |  |
| `utility.sources.summary` | ko | K | Matches English; counts and AGENTS.md token intact. |  |
| `utility.sources.summary` | ja | K | Matches English; both counts interpolated, counter words fit. |  |
| `utility.sources.summary` | cn | K | Matches English; counts and AGENTS.md token preserved with proper measure words. |  |
| `utility.sources.summary` | zh-Hant | K | Matches English with correct measure words and interpolations. |  |
| `utility.sources.summary` | de | K | Both counts and the AGENTS.md token preserved; 'Skills' matches the de term. |  |
| `utility.sources.summary` | es | K | Counts and AGENTS.md preserved; sits beside the 'Skills' heading in the same panel, so 'skills' stays consistent there. |  |
| `utility.sources.summary` | vi | K | Matches English; counts and AGENTS.md preserved; kỹ năng consistent. |  |
| `utility.sources.truncatedNote` | ko | K | Matches English; truncation consequence preserved. |  |
| `utility.sources.truncatedNote` | ja | K | Matches English; partial-delivery consequence preserved. |  |
| `utility.sources.truncatedNote` | cn | K | Matches English; partial-omission consequence preserved. |  |
| `utility.sources.truncatedNote` | zh-Hant | K | Matches English, keeps partial-delivery consequence. |  |
| `utility.sources.truncatedNote` | de | K | Matches English; states that part of the text did not reach the AI. |  |
| `utility.sources.truncatedNote` | es | K | Matches English; states partial omission accurately. |  |
| `utility.sources.truncatedNote` | vi | K | Matches English; keeps the partial-delivery consequence. |  |
| `utility.toolAudit.help` | ko | K | Matches English meaning; local-only and not-in-backup distinctions kept; terms consistent. |  |
| `utility.toolAudit.help` | ja | K | Matches English meaning and device-local/backup distinction; register consistent. |  |
| `utility.toolAudit.help` | cn | K | Matches English meaning, local-only and not-in-backup distinction kept; terms 批准/工具调用 consistent with the panel. |  |
| `utility.toolAudit.help` | zh-Hant | K | Matches English meaning, local-only and not-in-backup claims preserved; terms consistent. |  |
| `utility.toolAudit.help` | de | K | Matches English, Sie register, consistent Freigabe/Sicherung terms. |  |
| `utility.toolAudit.help` | es | K | Matches English meaning, local-only and not-in-backup distinctions kept; register consistent. |  |
| `utility.toolAudit.help` | vi | K | Matches English, keeps local-only and not-in-backup claims, consistent terms. |  |
| `utility.toolGrants.expiresOn` | ko | K | Short row line, matches English, interpolation intact. |  |
| `utility.toolGrants.expiresOn` | ja | A | 'に期限切れ' means 'expired on', but the date can be future or past; English 'Expires' is neutral. Wrong claim of state. | (date) => &#96;${date} に期限切れ&#96; -> (date: string) => &#96;有効期限 ${date}&#96; |
| `utility.toolGrants.expiresOn` | cn | K | Short, accurate date line; matches English. |  |
| `utility.toolGrants.expiresOn` | zh-Hant | K | Short row label, matches English, interpolation intact. |  |
| `utility.toolGrants.expiresOn` | de | K | Matches English, interpolation intact. |  |
| `utility.toolGrants.expiresOn` | es | K | Short row label, matches English, interpolation intact. |  |
| `utility.toolGrants.expiresOn` | vi | K | Matches English; short row text, interpolation intact. |  |
| `utility.toolGrants.grantedOn` | ko | K | Short row line, matches English, interpolation intact. |  |
| `utility.toolGrants.grantedOn` | ja | K | Matches English; short row label, interpolation intact. |  |
| `utility.toolGrants.grantedOn` | cn | K | Short, accurate date line; matches English and sibling expiresOn. |  |
| `utility.toolGrants.grantedOn` | zh-Hant | K | Matches English; effective short label. |  |
| `utility.toolGrants.grantedOn` | de | K | Matches English, interpolation intact. |  |
| `utility.toolGrants.grantedOn` | es | K | Matches English, interpolation intact. |  |
| `utility.toolGrants.grantedOn` | vi | K | Matches English; short row text, interpolation intact. |  |
| `utility.toolGrants.help` | ko | K | Matches English; 해제 agrees with ko revoke/revokeAll labels; consequence (asked again) and local-only kept. |  |
| `utility.toolGrants.help` | ja | K | Faithful to English including re-ask consequence and device-local scope; terms consistent. |  |
| `utility.toolGrants.help` | cn | K | Matches English; 工具 for Utility is the established cn term; revoke-then-ask-again and device-local kept. |  |
| `utility.toolGrants.help` | zh-Hant | K | Matches English; 工具 is the locale's term for Utility (chatShellUtility), so wording is consistent. |  |
| `utility.toolGrants.help` | de | K | Matches English; Dienstprogramm and Arbeitsbereich agree with neighbouring de keys; 'wollten' is a slight nuance, not a defect. |  |
| `utility.toolGrants.help` | es | K | Faithful to English; consistent terms (espacio de trabajo, aprobaciones) and tú register. |  |
| `utility.toolGrants.help` | vi | K | Matches English; Tiện ích term consistent with the rest of vi.ts. |  |
| `utility.toolGrants.revokeLabel` | ko | K | Names tool and workspace; 해제 matches visible revoke button label in ko. |  |
| `utility.toolGrants.revokeLabel` | ja | K | Names tool and workspace for one row; matches English, adequate as accessible name. |  |
| `utility.toolGrants.revokeLabel` | cn | K | Names tool and workspace, interpolations intact, consistent with 撤销 used in help. |  |
| `utility.toolGrants.revokeLabel` | zh-Hant | K | Names tool and workspace for the single row; matches English, interpolations intact. |  |
| `utility.toolGrants.revokeLabel` | de | K | Names tool and workspace, interpolations intact, matches English. |  |
| `utility.toolGrants.revokeLabel` | es | K | Names tool and workspace for the single row, matches visible Revocar verb. |  |
| `utility.toolGrants.revokeLabel` | vi | K | Names tool and workspace, matches English and the Thu hồi term, interpolations intact. |  |
| `utility.unsavedWhy.declined` | ko | K | Matches English; conveys not saved and asked again; no unguaranteed claim. |  |
| `utility.unsavedWhy.declined` | ja | K | Matches English; states not saved and re-ask at next message. |  |
| `utility.unsavedWhy.declined` | cn | K | Matches English; states not saved and that the question returns at next message. |  |
| `utility.unsavedWhy.declined` | zh-Hant | K | Matches English; keeps the not-saved outcome and the repeat question. |  |
| `utility.unsavedWhy.declined` | de | K | Matches English, keeps the re-ask consequence, Sie register. |  |
| `utility.unsavedWhy.declined` | es | K | Matches English, keeps not-saved outcome and repeat question. |  |
| `utility.unsavedWhy.declined` | vi | K | Matches English; keeps the not-saved outcome and re-ask consequence. |  |
| `utility.unsavedWhy.entryFull` | ko | K | Matches English; states cause and outcome accurately. |  |
| `utility.unsavedWhy.entryFull` | ja | K | Matches English; no unguaranteed claim. |  |
| `utility.unsavedWhy.entryFull` | cn | K | Matches English; no unguaranteed claim. |  |
| `utility.unsavedWhy.entryFull` | zh-Hant | K | Matches English, states only the guaranteed cause. |  |
| `utility.unsavedWhy.entryFull` | de | K | Matches English, no unguaranteed claim. |  |
| `utility.unsavedWhy.entryFull` | es | K | Matches English; states only the size cause and not-saved outcome. |  |
| `utility.unsavedWhy.entryFull` | vi | K | Matches English, no added claim. |  |
| `utility.unsavedWhy.storageFull` | ko | K | Matches English; storage-full cause and not-saved outcome preserved. |  |
| `utility.unsavedWhy.storageFull` | ja | K | Matches English; cause and outcome preserved. |  |
| `utility.unsavedWhy.storageFull` | cn | K | Matches English; accurate for the blocked-storage path. |  |
| `utility.unsavedWhy.storageFull` | zh-Hant | K | Matches English; cause and outcome both stated correctly. |  |
| `utility.unsavedWhy.storageFull` | de | K | Matches English, correct for the storage-total case. |  |
| `utility.unsavedWhy.storageFull` | es | K | Matches English; cause and outcome exact. |  |
| `utility.unsavedWhy.storageFull` | vi | K | Matches English, no added claim. |  |
| `utility.unsavedWhy.tooManyPages` | ko | K | Matches English; no-room cause and not-saved outcome preserved. |  |
| `utility.unsavedWhy.tooManyPages` | ja | K | Matches English; also covers the shared non-entry-full write reasons as English does. |  |
| `utility.unsavedWhy.tooManyPages` | cn | K | Matches English; covers the shared causes in the same way English does. |  |
| `utility.unsavedWhy.tooManyPages` | zh-Hant | K | Matches English; no unguaranteed claim. |  |
| `utility.unsavedWhy.tooManyPages` | de | K | Matches English, effective. |  |
| `utility.unsavedWhy.tooManyPages` | es | K | Matches English; 'la lista de guardadas' is clear next to the chat context. |  |
| `utility.unsavedWhy.tooManyPages` | vi | K | Matches English, no added claim. |  |
| `utility.usageAtLeast` | ko | K | Lower-bound meaning preserved; short and idiomatic. |  |
| `utility.usageAtLeast` | ja | K | '以上' correctly expresses a lower bound; interpolation intact. |  |
| `utility.usageAtLeast` | cn | K | Correct lower-bound wording, interpolation intact. |  |
| `utility.usageAtLeast` | zh-Hant | K | Lower-bound meaning preserved; interpolation intact. |  |
| `utility.usageAtLeast` | de | K | Correct lower-bound wording, interpolation intact. |  |
| `utility.usageAtLeast` | es | K | Correct lower-bound wording, interpolation intact. |  |
| `utility.usageAtLeast` | vi | K | Lower-bound meaning preserved; interpolation intact. |  |
| `utility.usageLine` | ko | K | Matches English with natural Korean counter; both interpolations kept. |  |
| `utility.usageLine` | ja | K | Matches English, standard katakana term, interpolations intact. |  |
| `utility.usageLine` | cn | K | Matches English; token term and measure word consistent with usageLineOff. |  |
| `utility.usageLine` | zh-Hant | K | Matches English; token term and counter 個 consistent with usageLineOff. |  |
| `utility.usageLine` | de | K | Matches English; Tokens is the established term. |  |
| `utility.usageLine` | es | K | Matches English; tokens is the established term. |  |
| `utility.usageLine` | vi | K | Matches English; token kept as conventional term. |  |
| `utility.usageLineOff` | ko | K | Matches English, no-cap meaning kept, interpolation intact. |  |
| `utility.usageLineOff` | ja | K | Matches English; '上限なし' is correct for no cap. |  |
| `utility.usageLineOff` | cn | K | Matches English; no-cap meaning preserved. |  |
| `utility.usageLineOff` | zh-Hant | K | Matches English, no-cap meaning kept. |  |
| `utility.usageLineOff` | de | K | Matches English, 'kein Limit' consistent. |  |
| `utility.usageLineOff` | es | K | Matches English, no-cap distinction kept. |  |
| `utility.usageLineOff` | vi | K | Matches English; no-cap meaning preserved. |  |
| `utility.workspaces.collisionPrompt` | ko | K | Same string, same decision; Korean unaffected by English count-1 wording. |  |
| `utility.workspaces.collisionPrompt` | ja | K | Japanese has no plural problem; English '1 files' defect does not affect ja. |  |
| `utility.workspaces.collisionPrompt` | cn | K | cn avoids the English '1 files' defect naturally; wording stays correct for one or many. |  |
| `utility.workspaces.collisionPrompt` | zh-Hant | K | Chinese has no plural form, so the English count-of-1 issue does not affect zh-Hant; text is effective. |  |
| `utility.workspaces.collisionPrompt` | de | K | Same shared string as above; matches English, newlines and interpolations intact. |  |
| `utility.workspaces.collisionPrompt` | es | A | Same shared key: count 1 gives 'Ya existen 1 archivos'; add singular branch (plural test). | (count, files) => &#96;Ya existen ${count}... -> (count: number, files: string) => count === 1 ? &#96;Ya existe 1 archivo en este espacio de trabajo:\n${files}\n¿Qué debe ocurrir con él?&#96; : &#96;Ya existen ${count}... |
| `utility.workspaces.collisionPrompt` | vi | K | Locale faithful to English; Vietnamese has no plural so the English count-1 defect does not appear here. |  |
| `utility.workspaces.folderHiddenChanges` | ko | K | Matches English; Korean counter 건 needs no plural branch. |  |
| `utility.workspaces.folderHiddenChanges` | ja | K | Matches English meaning; no plural needed in Japanese. |  |
| `utility.workspaces.folderHiddenChanges` | cn | K | Accurate; Chinese needs no singular branch; interpolation intact. |  |
| `utility.workspaces.folderHiddenChanges` | zh-Hant | K | Matches English; no plural needed in Chinese. |  |
| `utility.workspaces.folderHiddenChanges` | de | K | Proper singular/plural branch, matches English. |  |
| `utility.workspaces.folderHiddenChanges` | es | K | Already has correct singular and plural branches, matches English. |  |
| `utility.workspaces.folderHiddenChanges` | vi | K | Matches English; Vietnamese needs no plural branch. |  |
| `utility.workspaces.folderInUseElsewhere` | ko | K | Matches English including nested/containing folder cases; name interpolation intact. |  |
| `utility.workspaces.folderInUseElsewhere` | ja | K | Faithful to English, covers inside/containing folder cases; quoting local style. |  |
| `utility.workspaces.folderInUseElsewhere` | cn | K | Preserves the same/inside/containing folder distinction and name quoting; slightly dense but accurate. |  |
| `utility.workspaces.folderInUseElsewhere` | zh-Hant | K | Covers same, inner and containing folder as English; quotes are standard zh-Hant corner brackets. |  |
| `utility.workspaces.folderInUseElsewhere` | de | K | Matches English, covers inside and containing folder, name interpolated. |  |
| `utility.workspaces.folderInUseElsewhere` | es | K | Matches English; keeps own/inside/containing distinction and name interpolation. |  |
| `utility.workspaces.folderInUseElsewhere` | vi | K | Matches English including nested/containing cases; name interpolation intact. |  |
| `utility.workspaces.folderNotBound` | ko | K | Matches English; register consistent with neighbouring 하세요 forms. |  |
| `utility.workspaces.folderNotBound` | ja | K | Matches English; remedy preserved. |  |
| `utility.workspaces.folderNotBound` | cn | K | Matches English; 关联/选择 consistent with folder section. |  |
| `utility.workspaces.folderNotBound` | zh-Hant | K | Matches English; clear next action. |  |
| `utility.workspaces.folderNotBound` | de | K | Matches English, Sie imperative with remedy. |  |
| `utility.workspaces.folderNotBound` | es | K | Matches English; vinculada and imperative remedy consistent. |  |
| `utility.workspaces.folderNotBound` | vi | K | Matches English and the next action. |  |
| `utility.workspaces.folderSecretNote` | ko | A | English changed to 'Files whose names look like secrets'; current ko lacks the name qualifier. Terms match folderDisclaimer. | .env 파일과 개인 키처럼 비밀로 보이는 파일은 AI 제공자에게 전송되지 않습니다. -> .env 파일과 개인 키처럼 이름이 비밀 파일로 보이는 파일은 AI 제공자에게 전송되지 않습니다. |
| `utility.workspaces.folderSecretNote` | ja | A | English changed to 'Files whose names look like secrets'; current text lacks the name-based qualifier. Rewritten to match. | .env ファイルや秘密鍵など、機密に見えるファイルが AI プロバイダに送信されることはありません。 -> .env ファイルや秘密鍵など、名前が機密情報のように見えるファイルが AI プロバイダに送信されることはありません。 |
| `utility.workspaces.folderSecretNote` | cn | A | English changed: now says file names look like secrets; current text omits the name qualifier. | 看起来像机密的文件（如 .env 文件和私钥）绝不会发送给 AI 提供商。 -> 名称看起来像机密的文件（如 .env 文件和私钥）绝不会发送给 AI 提供商。 |
| `utility.workspaces.folderSecretNote` | zh-Hant | A | English changed to 'Files whose names look like secrets'; locale must now say names look like secrets. Terms and structure kept. | 看起來像機密的檔案（如 .env 檔案和私密金鑰）絕不會傳送給 AI 供應商。 -> 名稱看起來像機密的檔案（如 .env 檔案和私密金鑰）絕不會傳送給 AI 供應商。 |
| `utility.workspaces.folderSecretNote` | de | A | English changed to 'Files whose names look like secrets'; German must say names, not files, look like secrets. Sie-neutral wording. | Dateien, die wie Geheimnisse aussehen... -> Dateien, deren Namen wie Geheimnisse aussehen... |
| `utility.workspaces.folderSecretNote` | es | A | English changed to 'Files whose names look like secrets'; es must say names, not files, look secret. | Los archivos que parecen secretos, como l... -> Los archivos cuyos nombres parecen secretos, como l... |
| `utility.workspaces.folderSecretNote` | vi | A | English changed to 'whose names look like secrets'; current vi lacks the name qualifier. Terms match folderDisclaimer. | Các tệp trông như bí mật, chẳng hạn tệp .env và khóa riêng, không bao giờ được gửi đến nhà cung cấp AI. -> Các tệp có tên trông như bí mật, chẳng hạn tệp .env và khóa riêng, không bao giờ được gửi đến nhà cung cấp AI. |
| `utility.workspaces.importDone` | ko | K | Matches English; 가져오다 consistent with importNothing/refusedHeading in same block; Korean counter needs no plural. |  |
| `utility.workspaces.importDone` | ja | K | Matches English; kept-files sentence preserved, no plural issue in ja. |  |
| `utility.workspaces.importDone` | cn | K | Matches English, counts and branch intact; Chinese has no plural issue. |  |
| `utility.workspaces.importDone` | zh-Hant | K | Matches English; Chinese needs no plural handling and 0 written reads acceptably. |  |
| `utility.workspaces.importDone` | de | K | Matches English, interpolations intact; plural gap is English's. |  |
| `utility.workspaces.importDone` | es | A | Plural form broken: written or kept equal to 1 gives 'Se importaron 1 archivos'; add singular forms (MC-5631). | (written, kept) => kept > 0                 ? &#96;Se importaron ${written} archivos. Se conservaron ${kept} archivos existentes.&#96;                 : &#96;Se importar...... -> (written: number, kept: number) => kept > 0                 ? &#96;${written === 1 ? "Se importó 1 archivo" : &#96;Se importaron ${written} archivos&#96;}. ${kept === 1 ...... |
| `utility.workspaces.importDone` | vi | K | Matches English; Vietnamese has no plural form and Đã nhập is used consistently. |  |
| `utility.workspaces.intro` | ko | K | Matches English; .rtb included and .bin excluded distinction preserved. |  |
| `utility.workspaces.intro` | ja | K | Matches English incl. .rtb versus .bin coverage; wording effective. |  |
| `utility.workspaces.intro` | cn | K | Matches English incl. .rtb versus .bin backup coverage; terms consistent. |  |
| `utility.workspaces.intro` | zh-Hant | K | Matches English including .rtb included and .bin excluded distinction. |  |
| `utility.workspaces.intro` | de | K | Matches English incl. .rtb versus .bin distinction; Backup-term consistent with neighbours. |  |
| `utility.workspaces.intro` | es | K | Matches English, keeps .rtb included and .bin excluded distinction. |  |
| `utility.workspaces.intro` | vi | K | Matches English, keeps .rtb included and .bin excluded distinction. |  |
| `utility.workspaces.pickerLocked` | ko | K | Matches English meaning and remedy. |  |
| `utility.workspaces.pickerLocked` | ja | K | Matches English with remedy preserved. |  |
| `utility.workspaces.pickerLocked` | cn | K | Matches English; remedy given with standard 请 register. |  |
| `utility.workspaces.pickerLocked` | zh-Hant | K | Matches English; states the lock and the remedy. |  |
| `utility.workspaces.pickerLocked` | de | K | Matches English, Sie imperative with remedy. |  |
| `utility.workspaces.pickerLocked` | es | K | Matches English; clear fixed-workspace outcome and remedy. |  |
| `utility.workspaces.pickerLocked` | vi | K | Matches English, with the remedy intact. |  |
| `utility.workspaces.totalUsage` | ko | K | Matches English; both interpolations intact. |  |
| `utility.workspaces.totalUsage` | ja | K | Matches English; interpolations intact. |  |
| `utility.workspaces.totalUsage` | cn | K | Matches English; interpolations intact. |  |
| `utility.workspaces.totalUsage` | zh-Hant | K | Matches English, interpolations intact. |  |
| `utility.workspaces.totalUsage` | de | K | Matches English, interpolations intact. |  |
| `utility.workspaces.totalUsage` | es | K | Matches English, interpolations intact. |  |
| `utility.workspaces.totalUsage` | vi | K | Matches English; interpolations intact. |  |
| `utility.workspaces.usage` | ko | K | Matches English, all four interpolations kept; spacing difference is taste only. |  |
| `utility.workspaces.usage` | ja | K | Matches English counts versus limits; interpolations intact. |  |
| `utility.workspaces.usage` | cn | K | Matches English; four interpolations intact. |  |
| `utility.workspaces.usage` | zh-Hant | K | Matches English; counter 個 and slash format consistent with usageLine. |  |
| `utility.workspaces.usage` | de | K | Matches English, four interpolations intact. |  |
| `utility.workspaces.usage` | es | K | Matches English; 'N de M archivos' reads naturally, interpolations intact. |  |
| `utility.workspaces.usage` | vi | K | Matches English; four interpolations intact. |  |
| `vaultExportKeysLeftOutLate` | ko | K | Preserves that backup was written with named keys empty and read-failure cause; names interpolation intact. |  |
| `vaultExportKeysLeftOutLate` | ja | K | Preserves that backup was written with keys empty and names; matches English. |  |
| `vaultExportKeysLeftOutLate` | cn | A | Half-width comma and colon in Simplified Chinese prose is inconsistent with cn's full-width punctuation elsewhere (same file); meaning unch... | (names) => &#96;写入备份时无法读取以下连接密钥,因此备份中这些密钥为空:${names}。&#96; -> (names: string) =>         &#96;写入备份时无法读取以下连接密钥，因此备份中这些密钥为空：${names}。&#96; |
| `vaultExportKeysLeftOutLate` | zh-Hant | A | Half-width comma and colon in a zh-Hant sentence; surrounding strings use full-width punctuation. Meaning unchanged. | (names) => &#96;寫入備份時無法讀取以下連線金鑰,因此備份中這些金鑰為空:${names}。&#96; -> (names: string) => &#96;寫入備份時無法讀取以下連線金鑰，因此備份中這些金鑰為空：${names}。&#96; |
| `vaultExportKeysLeftOutLate` | de | K | Keeps the key-empty consequence and names; 'enthält sie sie leer' is clumsy but accurate. |  |
| `vaultExportKeysLeftOutLate` | es | K | Keeps saved-with-empty-keys outcome and names; matches English and MC-3074 behavior. |  |
| `vaultExportKeysLeftOutLate` | vi | K | Keeps saved-with-empty-keys outcome and names; matches English. |  |
| `vaultKeepPlainNotice` | ko | K | Keeps plain-text consequence and retry behavior; matches English. |  |
| `vaultKeepPlainNotice` | ja | K | Preserves plain-text consequence and retry behavior; 端末 consistent within the vault block. |  |
| `vaultKeepPlainNotice` | cn | K | Matches English; plain-text consequence and retry kept; 你 consistent across the vault notices. |  |
| `vaultKeepPlainNotice` | zh-Hant | K | Matches English, keeps plain-text consequence and retry behavior. |  |
| `vaultKeepPlainNotice` | de | K | Keeps plain-text consequence and retry; matches English, no unguaranteed cause. |  |
| `vaultKeepPlainNotice` | es | K | Keeps plain-text consequence and retry; no unguaranteed cause added. |  |
| `vaultKeepPlainNotice` | vi | K | Keeps plain-text consequence and retry behavior; no unguaranteed cause. |  |
| `vaultMcpSecretNeedsReentryNotice` | ko | K | Keeps unreadable cause, re-entry remedy and old-value-untouched guarantee. |  |
| `vaultMcpSecretNeedsReentryNotice` | ja | K | Keeps remedy and untouched-secret guarantee; matches English. |  |
| `vaultMcpSecretNeedsReentryNotice` | cn | K | Matches English; remedy and untouched-secret guarantee kept; 你 consistent with sibling vault notice. |  |
| `vaultMcpSecretNeedsReentryNotice` | zh-Hant | K | Matches English; keeps the old secret untouched distinction and remedy. |  |
| `vaultMcpSecretNeedsReentryNotice` | de | K | Keeps remedy and untouched-secret guarantee; matches English. |  |
| `vaultMcpSecretNeedsReentryNotice` | es | K | Keeps untouched-until-re-entry distinction and names; matches English. |  |
| `vaultMcpSecretNeedsReentryNotice` | vi | K | Keeps remedy and untouched-until-re-entered distinction; matches English. |  |
| `vaultNeedsReentryNotice` | ko | K | Keeps unreadable cause, re-entry remedy and old-key-untouched guarantee. |  |
| `vaultNeedsReentryNotice` | ja | K | Keeps remedy and untouched-key guarantee; matches English. |  |
| `vaultNeedsReentryNotice` | cn | K | Matches English; remedy and untouched-key guarantee kept. |  |
| `vaultNeedsReentryNotice` | zh-Hant | K | Matches English; keeps untouched-until-re-entry distinction and remedy. |  |
| `vaultNeedsReentryNotice` | de | K | Keeps remedy and untouched-key guarantee; matches English. |  |
| `vaultNeedsReentryNotice` | es | K | Keeps untouched-until-re-entry distinction and names; matches English. |  |
| `vaultNeedsReentryNotice` | vi | K | Keeps remedy and untouched-until-re-entered distinction; matches English. |  |
