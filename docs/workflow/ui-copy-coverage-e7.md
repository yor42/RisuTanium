# UI copy inventory, E7 (help text) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` cb99ead59. This page records the dispositions of the 134 paths of class E7 that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-e7-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2019 or named in the key reports of the E4/E5, E2, E3 and follow-up pages, and the three `pickedAssetLimit` strings that #2003 owns.
2. Sharded the rest by flow (about 45 paths each; the one path the first tracer skipped, `help.combineTranslation`, was run as its own shard). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Four adversarial lenses (meaning, overclaiming, length and accessibility, register) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit.
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged, `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and only those listed under "No call site" are unreferenced. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632).

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 134 | 36 | 90 | 0 | 8 |
| ja | 134 | 20 | 106 | 0 | 8 |
| cn | 134 | 33 | 93 | 0 | 8 |
| zh-Hant | 134 | 23 | 103 | 0 | 8 |
| de | 133 | 33 | 91 | 1 | 8 |
| es | 133 | 26 | 99 | 0 | 8 |
| vi | 134 | 34 | 92 | 0 | 8 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13)

17 English strings changed after the maintainer approved the list; the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `help.dynamicMemory` | States the assistant makes memory notes when it responds. | This setting is saved with the preset but has no effect in this app. |
| `help.dynamicMessages` | Says the assistant can send multiple messages in a row. | This setting is saved with the preset but has no effect in this app. |
| `help.dynamicOutputPrompt` | Says schema information will be included in the request. | This setting is saved with the preset but has no effect in this app. |
| `help.dynamicRequest` | Says the model is requested at random times without user input. | This setting is saved with the preset but has no effect in this app. |
| `help.dynamicResponseTiming` | Says response timing is adjusted dynamically. | This setting is saved with the preset but has no effect in this app. |
| `help.exampleMessage` | 'They don't use tokens permanently' was vague. The first fix ('They count toward the tokens of each request') was false once the chat outgrows the context, bec... | Example conversations that affect the output of the character. They are sent with each request until the chat no longer fits in the context, and are the first to be dropped then.  Example format of c... |
| `help.hypaV3MemoryTokensRatio` | '{{slot}}' after 'long-term memory block' reads as a raw token. | The fraction of the max context size allocated to the long-term memory block in the prompt. |
| `help.imggen` | '{{slot}}' shows literally in the Help dialog and the target is unexplained. | After analyzing the chat, the generated text replaces &#96;{{slot}}&#96; in the image prompt. |
| `help.promptInfoInsideChatDesc` | Stored data includes the prompt text whenever enabled | When enabled, this stores prompt preset information in the chat metadata. The stored data includes the preset name and active toggles, and the prompt text if Add prompt text to chat is also enabled. ... |
| `help.additionalText` | 'only when the AI thinks it's needed' attributes the choice to the AI. | Up to 3 paragraphs that best match the first messages of the chat are added to the Character Description, so you can put long texts here. Separate paragraphs with double newlines. |
| `help.autoTranslateCachedOnly` | 'messages you have translated previously' implies user-initiated translation. | If enabled with Auto Translation on, only messages that already have a cached translation are translated automatically. |
| `help.customCSS` | Hard-codes (Ctrl + .) and says it toggles this CSS. | Custom CSS for styling. If something goes wrong, the Toggle safe mode hotkey (Ctrl + . by default) disables it. |
| `help.embedding` | List omits Emotion Images, which also uses the embedding model. The new Emotion Images bullet names the option as the dropdown labels it, MiniLM-L6-v2 (the fir... | Embedding model is used for similarity search across multiple features:  - **Long Term Memory**: HypaV2, HypaV3, Hanurai Memory, and SupaMemory (with HypaMemory enabled) - **Additional Text**: Matchi... |
| `help.emotion` | 'There must be more than 3 images to work properly' is not enforced and its threshold is ambiguous. | The Emotion Images option shows an image depending on the character's emotion, which is analyzed from the character's response. You must enter emotion names as words *(like joy, happy, fear, etc.)*. ... |
| `help.lorebook` | AI sees an entry only when an activation key appears | A lorebook is a user-made dictionary for the AI. The AI normally sees an entry only when one of its activation keys appears in the context. |
| `help.autoAdjustSchema` | No process or request code reads this Studio Dynamic Output flag, like the five toggles above; the old text promised an automatic schema adjustment. Added afte... | This setting is saved with the preset but has no effect in this app. |
| `help.showTypingEffect` | No process, request or chat-screen code reads this Studio Dynamic Output flag; the old text promised a typing indicator. Added after the Gate 2 review, with th... | This setting is saved with the preset but has no effect in this app. |

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `help.forceProxyAsOpenAI` | English is accurate for the stored flag but unreachable. The ko 'custom model' mismatch is a locale issue, and dead-key handling belongs to #1048. No English change. |
| `help.hypaV3DoNotSummarizeUserMessage` | English is true; the adjacent label already says they are not summarized. Adding it only restates the label, so it is a wording nit. |
| `help.keepSessionAlive` | Compatibility remark is an upstream soft claim about the only non-Off option; the Android-browser note applies to browsers where the row is visible. A wording nit. |
| `help.openAIFlexProcessing` | Matches the call site. The price statement is descriptive of the service; not a defect. |
| `help.presensePenalty` | Dead key, skipped per MC-5632 (removal is #1048). Wording nit moot. |
| `help.replaceGlobalNote` | Statement is true; adding it would be new help text. |
| `help.sdProvider` | Redundant in context; skill says flag, not invent replacement. Wording is not false. |
| `help.submodel` | Dated recommendation, not false for a reachable case; removal is a maintainer choice. No edit proposed. |

## Edited pairs (205)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `help.additionalText` | ko | Gate 2 correction of the first-pass text: Term misuse: 첫 메시지 is the First Message field label; search reads early chat messages, never the greeting. Only opening phrase changed. |
| `help.additionalText` | ja | Gate 2 correction of the first-pass text: Misleading term: 最初のメッセージ is the First Message field label; search reads early chat messages, not the greeting. |
| `help.additionalText` | cn | Follows new English (similarity, up to 3 paragraphs); full-width comma matches file punctuation. |
| `help.additionalText` | zh-Hant | New English names first messages of the chat; current says current conversation and omits paragraph separator guidance. |
| `help.additionalText` | de | English changed; current says the AI decides. New text states up-to-3 paragraph selection, Sie register. |
| `help.additionalText` | es | English changed; es still says the AI decides. Rewritten to the new English meaning. |
| `help.additionalText` | vi | New English replaces the AI-decides claim with up to 3 best-matching paragraphs; text must follow it. |
| `help.autoAdjustSchema` | ko | English changed: locale must read the same sentence as ko help.dynamicMemory (line 1504). |
| `help.autoAdjustSchema` | ja | English changed; identical to ja help.dynamicMemory sentence (ja.ts:1599). |
| `help.autoAdjustSchema` | cn | English changed: setting has no effect; sentence identical to cn help.dynamicMemory. |
| `help.autoAdjustSchema` | zh-Hant | English changed: reuse exact help.dynamicMemory sentence of zh-Hant (line 1541), as digest instructs. |
| `help.autoAdjustSchema` | de | English changed to the no-effect sentence; reuses exact de help.dynamicMemory text. |
| `help.autoAdjustSchema` | es | English changed: flag is stored only; use the identical sentence of es help.dynamicMemory. |
| `help.autoAdjustSchema` | vi | English changed: identical sentence to vi help.dynamicMemory/dynamicMessages. |
| `help.autoTranslateCachedOnly` | ko | English changed: 'translated previously by user' became 'already has a cached translation'; ko must follow. |
| `help.autoTranslateCachedOnly` | ja | English changed: cached translation, not user-initiated; current ja says user translated previously. |
| `help.autoTranslateCachedOnly` | cn | Follows new English (cached translation); full-width comma matches file punctuation. |
| `help.autoTranslateCachedOnly` | de | English changed: cached translation, not user-initiated; current says the user translated earlier. |
| `help.autoTranslateCachedOnly` | es | English changed to cached translations; es still says the user translated previously. |
| `help.autoTranslateCachedOnly` | vi | New English says messages with a cached translation, not messages the user translated; bộ nhớ đệm matches the label term. |
| `help.backgroundHTML` | cn | Markdown backticks around the CBS tokens were dropped; unescaped <资源名称> can be read as an HTML tag in the popup. |
| `help.backgroundHTML` | de | Wrong object: 'Backend der Chat-Ausgabe' for chat screen background. Chatbildschirm spelling matches the de file; Sie register and tokens kept. |
| `help.backgroundHTML` | es | Sentence starts lowercase after a period ('por ejemplo'); capitalization fix only, tokens unchanged. |
| `help.backgroundHTML` | vi | Inconsistent term for assets: label and sibling help use 'tài sản', this text mixes 'nội dung'; also lowercase sentence starts. |
| `help.bias` | ko | Term inconsistency: label language.bias is 편향 but help says 바이어스; the -101 sentence also sits after the 경고 line, so it reads as part of the warning (English order). |
| `help.bias` | vi | Drops the -101 strong-ban consequence; 'thiên vị' differs from label 'Độ lệch'; 'mã thông báo' for tokenizer differs from vi 'Tokenizer'. |
| `help.charDesc` | ko | Drops 'brief' and the consequence that the description affects the character's responses (English meaning). |
| `help.charDesc` | de | 'mittelgradig' adds a degree the English lacks; also plural 'responses' and missing period. |
| `help.charDesc` | vi | Broken sentence start: lowercase 'điều' after a period; same fix as other vi help strings. |
| `help.charFirstMessage` | ko | Uses 첫 대사 instead of the maintainer's 첫 메시지 (label firstMessage) and drops the 'strongly affects responses' consequence. |
| `help.charFirstMessage` | vi | Broken sentence start: lowercase 'điều' after a period; otherwise matches English. |
| `help.charjs` | cn | Added ** bold markup and newline show literally in the Studio raw-text view; URL lost its backticks. Security and export warnings kept. |
| `help.charjs` | de | API name misspelled 'Javascript'; correct to JavaScript. URL and warning kept. |
| `help.charjs` | vi | API name written 'javascript'; JavaScript is the name. URL, warning and export omission kept. |
| `help.chatHTML` | cn | Mistranslation: 'generation information button' rendered as 生成消息按钮 (generate message). |
| `help.chatHTML` | de | 'als jeder Chat eingefügt' is wrong for 'inserted for each chat'; fix wording, tags unchanged. |
| `help.chatHTML` | es | Meaning: 'se insertará como cada chat' says the HTML becomes each chat; English says inserted for each chat. Tags and structure kept. |
| `help.chatNote` | ko | Drops the English claim that the note strongly affects model behavior and describes it only as a prompt; label is 작가의 노트. |
| `help.chatNote` | es | Acronym UJB lowercased as 'ujb'; restore the established term form used in English. |
| `help.chatNote` | vi | Lowercase sentence starts and acronym 'ujb'; term: the Author Note label is Ghi chú của tác giả, not 'lưu ý'. |
| `help.combineTranslation` | cn | cn garbles '激活此后' and renders UI as '接口' (API/interface) instead of 界面; the English's two newlines are also dropped. |
| `help.creatorQuotes` | ko | Uses 첫 번째 메시지 instead of maintainer term 첫 메시지 and has no subject; restructured to a note description matching English. |
| `help.creatorQuotes` | de | Typo 'Anmkerung', added 'Beachten Sie' and an invented consequence; label is Kommentar des Erstellers. Prompt exclusion kept. |
| `help.creatorQuotes` | vi | 'Lưu ý rằng xuất hiện' reads as an instruction, not 'a note that appears'; 'dấu nhắc' differs from the vi prompt term 'lời nhắc'. |
| `help.customCSS` | ko | English changed: names Toggle safe mode hotkey, default Ctrl + .; term matches ko hotkey label 안전 모드 켜고 끄기. |
| `help.customCSS` | ja | English changed: names the Toggle safe mode hotkey, default Ctrl + .; term matches ja hotkey label. |
| `help.customCSS` | cn | Follows new English; label matches cn toggleCSS; full-width comma, ASCII parentheses as in current text. |
| `help.customCSS` | zh-Hant | New English names the Toggle safe mode hotkey, default Ctrl + ., matching the zh-Hant hotkey label 切換安全模式. |
| `help.customCSS` | de | English changed; hotkey name matches the de toggleCSS label, shortcut marked as default. |
| `help.customCSS` | es | English changed; hotkey name matches es hotkey label 'Alternar modo seguro' and default key is no longer hard-coded. |
| `help.customCSS` | vi | New English names the Toggle safe mode hotkey with default Ctrl + .; uses the vi hotkey label term. |
| `help.dynamicAssetsEditDisplay` | de | Untranslated English 'Modify Display' where the de label is 'Anzeige bearbeiten'. The same term sits in help.combineTranslation, outside this batch. |
| `help.dynamicMemory` | ko | English changed: setting is stored only, no runtime effect; ko must say so. |
| `help.dynamicMemory` | ja | English changed: setting is stored only, no effect; current ja claims memory notes. |
| `help.dynamicMemory` | cn | Follows new English (stored only, no effect); full-width comma matches file. |
| `help.dynamicMemory` | zh-Hant | New English says setting is saved with preset but has no effect; preset term 預設集 matches locale. |
| `help.dynamicMemory` | de | English changed to no-effect notice; current claims memory notes. Voreinstellung matches de preset term. |
| `help.dynamicMemory` | es | Follows new English; es UI term is 'Preset' (key preset, 350 uses), so 'preset' not 'preajuste'. |
| `help.dynamicMemory` | vi | New English states setting is saved but has no effect; preset kept as in the vi file. |
| `help.dynamicMessages` | ko | English changed: setting is stored only, no runtime effect; ko must say so. |
| `help.dynamicMessages` | ja | English changed: setting is stored only, no effect; current ja claims multiple messages. |
| `help.dynamicMessages` | cn | Follows new English (stored only, no effect); full-width comma matches file. |
| `help.dynamicMessages` | zh-Hant | New English says setting is saved with preset but has no effect. |
| `help.dynamicMessages` | de | English changed to no-effect notice; current claims multiple messages. |
| `help.dynamicMessages` | es | Follows new English; es UI term is 'Preset', not 'preajuste'. |
| `help.dynamicMessages` | vi | New English states setting is saved but has no effect. |
| `help.dynamicOutputPrompt` | ko | English changed: setting is stored only, no runtime effect; ko must say so. |
| `help.dynamicOutputPrompt` | ja | English changed: setting is stored only, no effect; current ja claims schema included. |
| `help.dynamicOutputPrompt` | cn | Follows new English (stored only, no effect); full-width comma matches file. |
| `help.dynamicOutputPrompt` | zh-Hant | New English says setting is saved with preset but has no effect. |
| `help.dynamicOutputPrompt` | de | English changed to no-effect notice; current claims schema is sent. |
| `help.dynamicOutputPrompt` | es | Follows new English; es UI term is 'Preset', not 'preajuste'. |
| `help.dynamicOutputPrompt` | vi | New English states setting is saved but has no effect. |
| `help.dynamicRequest` | ko | English changed: setting is stored only, no runtime effect; ko must say so. |
| `help.dynamicRequest` | ja | English changed: setting is stored only, no effect; current ja claims random-time requests. |
| `help.dynamicRequest` | cn | Follows new English (stored only, no effect); full-width comma matches file. |
| `help.dynamicRequest` | zh-Hant | New English says setting is saved with preset but has no effect. |
| `help.dynamicRequest` | de | English changed to no-effect notice; current claims random-time requests. |
| `help.dynamicRequest` | es | Follows new English; es UI term is 'Preset', not 'preajuste'. |
| `help.dynamicRequest` | vi | New English states setting is saved but has no effect. |
| `help.dynamicResponseTiming` | ko | English changed: setting is stored only, no runtime effect; ko must say so. |
| `help.dynamicResponseTiming` | ja | English changed: setting is stored only, no effect; current ja claims timing adjustment. |
| `help.dynamicResponseTiming` | cn | Follows new English (stored only, no effect); full-width comma matches file. |
| `help.dynamicResponseTiming` | zh-Hant | New English says setting is saved with preset but has no effect. |
| `help.dynamicResponseTiming` | de | English changed to no-effect notice; current claims timing adjustment. |
| `help.dynamicResponseTiming` | es | Follows new English; es UI term is 'Preset', not 'preajuste'. |
| `help.dynamicResponseTiming` | vi | New English states setting is saved but has no effect. |
| `help.embedding` | ko | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet names the literal option MiniLM-L6-v2; uses ko labels 감정 이미지 and 감정 방식. Pass1 omission of bullets dropped. |
| `help.embedding` | ja | Gate 2 correction of the first-pass text: English changed: bullet names the literal MiniLM-L6-v2 option; uses ja emotionMethod label 感情判定方式 and emotionImage 感情画像. |
| `help.embedding` | cn | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name literal option MiniLM-L6-v2; uses cn labels emotionImage and emotionMethod. |
| `help.embedding` | zh-Hant | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name the literal MiniLM-L6-v2 option under 情緒處理方式 instead of nonexistent 'embedding'. |
| `help.embedding` | de | Gate 2 correction of the first-pass text: English changed: bullet must name the literal option MiniLM-L6-v2, not nonexistent 'Embedding'; uses locale labels Emotionsbilder and Emotionsmethode. |
| `help.embedding` | es | Gate 2 correction of the first-pass text: English changed: Emotion bullet names literal option MiniLM-L6-v2 and the es label Método de Emoción (emotionMethod). |
| `help.embedding` | vi | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name the MiniLM-L6-v2 option; uses vi emotionMethod label 'Phương pháp cảm xúc'. |
| `help.emotion` | ko | New English drops the unenforced 'more than 3 images' sentence; removed it, rest unchanged. |
| `help.emotion` | ja | New English drops the unenforced 3-images requirement; ja still states it, so the last sentence is removed. |
| `help.emotion` | cn | New English drops the image-count sentence; stray curly quotes wrapping the text also removed. |
| `help.emotion` | zh-Hant | English removed the unenforced minimum-image sentence; locale still states 4 images. |
| `help.emotion` | de | New English drops the image-count sentence; removed. Label term aligned to Emotionsbilder (language.emotionImage). |
| `help.emotion` | es | New English drops the unenforced minimum-images sentence; removed it, kept the tú register and the rest. |
| `help.emotion` | vi | English dropped the image-count sentence; also keep literal 'neutral', fix casing and label term. |
| `help.exampleMessage` | ko | Gate 2 correction of the first-pass text: English changed: examples are sent until context overflows, then dropped first; only the second sentence is rewritten, format block kept. |
| `help.exampleMessage` | ja | Gate 2 correction of the first-pass text: English changed: examples are sent until the chat outgrows the context, then dropped first; format block untouched. |
| `help.exampleMessage` | cn | Gate 2 correction of the first-pass text: English changed: examples are sent each request until context overflows, then dropped first. Only first sentences rewritten; format block kept. |
| `help.exampleMessage` | zh-Hant | Gate 2 correction of the first-pass text: English changed: examples are sent until context overflows, then dropped first; old token-count claim replaced, rest kept byte for byte. |
| `help.exampleMessage` | de | Gate 2 correction of the first-pass text: English changed: examples are sent per request until context overflows, then dropped first. Sie-neutral; format block unchanged. |
| `help.exampleMessage` | es | Gate 2 correction of the first-pass text: English changed: examples are sent until chat overflows context, then dropped first; only first sentence pair rewritten. |
| `help.exampleMessage` | vi | Gate 2 correction of the first-pass text: English changed: examples are sent until context is full, then dropped first; second sentence rewritten, rest unchanged. |
| `help.forceUrl` | ko | Awkward fragment and 리퀘스트 where ko elsewhere uses 요청; does not read as the English 'If not blank, requests go to this URL'. |
| `help.formatOrder` | ko | Spelling error: 있을 수록 should be 있을수록; meaning matches English otherwise. |
| `help.genTimes` | cn | First sentence is garbled and does not say it sets the number of responses generated; meaning mismatch with English. |
| `help.genTimes` | de | Unterstützungsmodellen is a wrong term for 'supported models'; use unterstützten Modellen. |
| `help.groupInnerFormat` | ko | Backticked name 그룹 내 기타 봇 역할 is outdated; the field label is 그룹 내 비화자 역할 (outdated reference to a control). |
| `help.groupInnerFormat` | ja | Backticked setting name is untranslated English; the ja label is グループ内非話者のロール, so the reference points to a control that does not exist. |
| `help.groupInnerFormat` | cn | Backticked setting name left in English; localized label is 群组内非发言者的身份 (consistent term for the named control). |
| `help.groupInnerFormat` | zh-Hant | Inconsistent term: the quoted setting name must match the displayed label 群組中非發言者角色, not 非發言角色的身分. |
| `help.groupInnerFormat` | de | Backticked setting name must match the German label groupOtherBotRole, 'Nicht-Sprecher-Rolle in Gruppe'. |
| `help.groupInnerFormat` | es | Inconsistent term: backticked setting name must match the es label groupOtherBotRole, 'Rol de No Hablante en Grupo'. |
| `help.groupInnerFormat` | vi | Backticked setting name does not match the vi label language.groupOtherBotRole (Vai trò không phải người nói trong nhóm); inconsistent term for the control. |
| `help.groupOtherBotRole` | cn | Wrong term: 角色 reads as character, but this is the message role; the label uses 身份. |
| `help.hypaV3EmbeddingMaxConcurrent` | zh-Hant | Inconsistent term: label settingsPage.embeddingMaxConcurrent uses 嵌入, help left Embedding untranslated. |
| `help.hypaV3EmbeddingRequestsPerMinute` | zh-Hant | Inconsistent term: label embeddingRequestsPerMinute uses 嵌入, help left Embedding untranslated. |
| `help.hypaV3MemoryTokensRatio` | ko | New English removes the {{slot}} token after 'long-term memory block'; ko still carries it. |
| `help.hypaV3MemoryTokensRatio` | ja | New English removes the {{slot}} token after the memory block; ja must drop it too. |
| `help.hypaV3MemoryTokensRatio` | cn | New English removes the {{slot}} token; cn still carries it. |
| `help.hypaV3MemoryTokensRatio` | zh-Hant | New English drops the {{slot}} token after the block; locale must no longer show it. |
| `help.hypaV3MemoryTokensRatio` | de | New English removes {{slot}}; German now matches. |
| `help.hypaV3MemoryTokensRatio` | es | New English removes the {{slot}} token after 'long-term memory block'; locale must drop it too. |
| `help.hypaV3MemoryTokensRatio` | vi | New English removes the {{slot}} token; locale must drop it too. |
| `help.hypaV3SummaryChunkSeparator` | ko | Drops the English purpose clause 'for similarity search'; restoring it keeps the meaning (dropped detail). |
| `help.hypaV3SummaryChunkSeparator` | zh-Hant | Inconsistent terms: 總結 and 相似性 differ from 摘要 and 相似度 used across this block; trailing 。 kept. |
| `help.hypaV3UseExperimentalImpl` | ko | Untranslated English 'Rate limit'; the labels say 분당 요청 수, so use the local term. |
| `help.imageCompression` | cn | Typo 压缩略图片 reads as thumbnail compression; should be 压缩图片 per English. |
| `help.imggen` | ko | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; ko described applying the prompt to {{slot}}. Wording avoids a particle after the token. |
| `help.imggen` | ja | New English says generated text replaces &#96;{{slot}}&#96; in the image prompt; ja still says to apply the prompt. Backticks and token kept. |
| `help.imggen` | cn | New English states generated text replaces {{slot}} in the image prompt; cn still says apply the prompt to it. |
| `help.imggen` | zh-Hant | New English says generated text replaces {{slot}} in the image prompt; locale said apply prompt to it. Token kept in backticks. |
| `help.imggen` | de | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; placeholder kept in backticks, term matches imgGenPrompt label. |
| `help.imggen` | es | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; current says apply the prompt to {{slot}}. Backticked token kept. |
| `help.imggen` | vi | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; backticks and token kept. |
| `help.irisPrivacy` | vi | Inconsistent term for the Auxiliary Model: mô hình phụ vs established Mô hình phụ trợ used in sibling help; privacy meaning unchanged. |
| `help.jailbreak` | ko | Mixed-in English fixed to ko labels 탈옥 프롬프트/탈옥 토글; restores dropped 'in character' scope (meaning rule). |
| `help.jailbreak` | vi | Restores dropped 'in character'; names controls by vi labels Lời nhắc Bẻ khóa and Chuyển đổi Bẻ khóa instead of mixed-in English. |
| `help.jsonSchema` | cn | Curly quotes break the TypeScript example and comments; 'one property per line' mistranslated as 同一内联定义. |
| `help.jsonSchema` | de | 'One property per line' is mistranslated as 'must be in one line'; 'listed below' also garbled. Faithfulness to English. |
| `help.jsonSchema` | es | Untranslated English left in the example's code comments; ko, de, ja, vi translate them. Only the comments change. |
| `help.jsonSchema` | vi | Wrong term: quotes rendered as parentheses; broken sentence before URL; 'one property per line' inverted by 'nằm trên một dòng', fixed per verifiers. |
| `help.keepSessionAlive` | zh-Hant | Inconsistent term: the option label optViaSound is 透過聲音, help said 透過音訊. |
| `help.loreActivationKey` | ko | Last sentence is garbled ('쉼표로 구분된 활성화를 구분하세요') and 'its prompt is inserted' is dropped; restore the English meaning. |
| `help.loreActivationKey` | de | Trigger-Wort is inconsistent with the label Aktivierungsschlüssel; also 'prompt' rendered as Anweisungs-Kontext. |
| `help.loreActivationKey` | vi | Garbled sentence: the comma-separation instruction attaches to the prompt rather than the keys; English has two separate sentences. |
| `help.loreName` | cn | Wrong object: 世界书 names the lorebook, but the field names a single lore entry (条目 elsewhere in cn). |
| `help.loreName` | vi | Lowercase sentence starts and misspelled 'Ai' for AI; English has proper sentences and AI. |
| `help.loreSelective` | ko | Wrong term for UI object: the checkbox (language.selective) reads 멀티플 키; 토글되면 is unclear, 켜져 있으면 matches 'is on'. |
| `help.loreSelective` | cn | Traditional character 詞 in Simplified text (次要关键詞); wrong script. |
| `help.loreSelective` | de | Typo 'auch auch'; terms Trigger-Wort/Co-Trigger-Wort inconsistent with labels Aktivierungsschlüssel/Sekundärschlüssel. |
| `help.lorebook` | ko | New English adds 'normally'; ko was also garbled (missing subject, '어디에 있을 때'). Fixed against new English. |
| `help.lorebook` | ja | Adopts fidelity revision: adds 通常 for 'normally' and restores entry subject; 発動キー matches the ja label. |
| `help.lorebook` | cn | New English adds 'normally' and speaks of entries; cn states an absolute and refers to 'it'. |
| `help.lorebook` | zh-Hant | New English adds 'normally' to soften the only-when claim; locale lacked the qualifier. |
| `help.lorebook` | de | New English adds 'normally' and refers to an entry; German softened to match, existing Trigger-Wort term kept. |
| `help.lorebook` | es | Adopts fidelity revision: adds 'Normalmente' and restores entry subject; 'claves de activación' matches the es label. |
| `help.lorebook` | vi | New English adds 'normally'; current text is also ungrammatical ('ở đâu'). |
| `help.loreorder` | ko | '잘리지 않습니다' overclaims against English 'less likely to be cut'; also use the label term 배치 순서. |
| `help.loreorder` | de | Mistranslation: 'less likely to be cut' became 'weniger stark beeinträchtigt'; Insert-Reihenfolge differs from label Einfügereihenfolge. |
| `help.loreorder` | vi | Garbled word order ('chèn Thứ tự') does not match the label Thứ tự chèn; second clause is ungrammatical. |
| `help.mainprompt` | de | Hauptanstoß is inconsistent with the label Haupt-Anweisung used for the same control. |
| `help.moduleIntergration` | ja | Inconsistent term: ja label and accordion name are モジュール統合, but the help says モジュール連携. |
| `help.moduleIntergration` | cn | Last sentence mistranslates preset as 默认敏捷, making it meaningless; cn uses 预设. |
| `help.msgSound` | ko | Spelling and spacing errors: 메세지 should be 메시지 (used elsewhere in ko), 받았을때 should be 받았을 때. *띵* markdown kept. |
| `help.namespace` | cn | Meaning error: 'presets' rendered as 默认 (default); cn uses 预设 for presets (e.g. 预设链). |
| `help.nickname` | es | Conditional 'se utilizaría' hedges English's plain statement that the nickname is used; meaning mismatch. |
| `help.openRouterProviderOnly` | es | 'si todos ... no están disponibles' is ambiguous (not all vs none); English says none is available. |
| `help.personality` | ko | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. |
| `help.presetChain` | cn | Meaning error: cn says user's message is in the preset list; English says a random preset from the list is applied per send. |
| `help.presetChain` | de | Meaning drift: German says message is sent 'in the preset list'; English picks a random preset from the list per send. |
| `help.presetChain` | es | Garbled: 'envíe un mensaje en la lista de presets' misplaces the list; English picks a random preset from the list. |
| `help.presetChain` | vi | Mistranslation: 'trong danh sách' attaches to sending a message, not the random pick; rewrite to match English meaning. |
| `help.promptInfoInsideChatDesc` | ko | New English makes prompt text conditional on the separate option; uses its ko label 채팅에 프롬프트 텍스트 정보 추가하기. |
| `help.promptInfoInsideChatDesc` | ja | New English makes prompt text conditional on 'Add prompt text to chat'; ja lists it unconditionally. Uses the ja label 「チャットにプロンプトテキストを追加」. |
| `help.promptInfoInsideChatDesc` | cn | New English makes prompt text conditional on the prompt-text option; label quoted matches cn promptTextInfoInsideChat. |
| `help.promptInfoInsideChatDesc` | zh-Hant | New English makes prompt text conditional on the separate option; label quoted matches zh-Hant promptTextInfoInsideChat. |
| `help.promptInfoInsideChatDesc` | de | New English makes prompt text conditional on the second option; label quoted exactly as de promptTextInfoInsideChat. |
| `help.promptInfoInsideChatDesc` | es | New English makes prompt text conditional on the second option; uses es label 'Agregar Texto de Prompt al Chat' (es.ts:4494). |
| `help.promptInfoInsideChatDesc` | vi | New English makes prompt text conditional on the 'Add prompt text to chat' option; use vi label 'Thêm văn bản lời nhắc vào trò chuyện'. |
| `help.scenario` | ko | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. |
| `help.sdProvider` | vi | Sentence starts in lowercase, inconsistent with every other help string; capitalize and drop redundant 'để'. |
| `help.showTypingEffect` | ko | English changed: reuse exact ko help.dynamicMemory sentence; old text claimed an indicator that is never shown. |
| `help.showTypingEffect` | ja | English changed; identical to ja help.dynamicMemory sentence (ja.ts:1599). |
| `help.showTypingEffect` | cn | English changed: setting has no effect; sentence identical to cn help.dynamicMemory. |
| `help.showTypingEffect` | zh-Hant | English changed: reuse exact help.dynamicMemory sentence of zh-Hant, as digest instructs. |
| `help.showTypingEffect` | de | English changed to the no-effect sentence; reuses exact de help.dynamicMemory text. |
| `help.showTypingEffect` | es | English changed: flag is stored only; use the identical sentence of es help.dynamicMemory. |
| `help.showTypingEffect` | vi | English changed: identical sentence to vi help.dynamicMemory. |
| `help.streamingDisplayOptimizationMode` | ko | Objective Korean spacing error (않은 대로); mode names already match labels, nothing else changes. |
| `help.streamingDisplayOptimizationMode` | ja | Wrong term for UI object: help says 「強力」 but segmented label is 「強」 (ja.ts, line 2459 at the base). |
| `help.streamingDisplayOptimizationMode` | de | Mixed-in ASCII transliterations (ae/ue/oe) instead of umlauts and sharp s; wrong spelling. Option names match labels Aus/Ausgewogen/Stark. |
| `help.submodel` | ko | Missing space before 등 is a spelling defect; meaning unchanged and English recommendation preserved. |
| `help.submodel` | de | Adds unsupported purpose clause with typo 'um die die'; says 'Emotionen' instead of emotion images; drops 'similar tasks'. Label is Hilfsmodell. |
| `help.systemContentReplacement` | zh-Hant | Drops English limit; request.ts:567 string replace swaps only the first {{slot}}, so a later one stays literal. |
| `help.tempature` | vi | Sentence starts in lowercase; capitalize first letter only, consistent with other help strings. |
| `help.triggerLLMPrompt` | es | Literal syntax tokens @@role user/system/assistant were translated and would not work; restore exact tokens. |
| `help.triggerScript` | cn | Broken markup: backticks lost; help renders via alertMd so bare <TriggerName> may be parsed as an HTML tag. |
| `help.triggerScript` | zh-Hant | CBS token {{button::Display::TriggerName}} was altered to 顯示文字; tokens must stay exact. |
| `help.unrecommended` | cn | Adds an unrequested remedy (建议关闭) not in English or guaranteed per setting; drop it. |

## Korean for maintainer review (36)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved.

| Key | Before | After |
|---|---|---|
| `help.additionalText` | AI가 필요한 경우에만 캐릭터 설명에 추가 될 텍스트입니다. 두 개의 새 줄로 구분합니다. | 채팅 앞부분의 메시지와 가장 잘 맞는 문단이 최대 3개까지 캐릭터 설명에 추가되므로 긴 텍스트를 여기에 넣을 수 있습니다. 문단은 두 개의 새 줄로 구분합니다. |
| `help.autoAdjustSchema` | 활성화하면 Dynamic Output을 위한 JSON 스키마가 자동으로 조정됩니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.autoTranslateCachedOnly` | 자동 번역 옵션이 켜진 상태에서 활성화하면, 사용자가 이전에 번역한 메시지만 자동으로 번역됩니다. | 자동 번역 옵션이 켜진 상태에서 활성화하면, 이미 캐시된 번역이 있는 메시지만 자동으로 번역됩니다. |
| `help.bias` | 바이어스는 문자열이 나타날 가능성을 수정하는 키-값 데이터로, -100에서 100까지 가능하며 값이 클수록 나타날 가능성이 높고, 값이 작을수록 나타날 가능성이 낮습니다  경고: 토크나이저가 잘못되면 제대로 작동하지 않습니다. 추가적으로, -101로... | 편향은 문자열이 나타날 가능성을 수정하는 키-값 데이터입니다. -100에서 100까지 가능하며, 값이 클수록 나타날 가능성이 높고 값이 작을수록 낮습니다. 추가로, -101로 설정하면 일부 모델에서는 '강력한 단어 밴'으로 작동합니다. 경고: 토크나... |
| `help.charDesc` | 캐릭터의 설명입니다. | 캐릭터의 간단한 설명입니다. 캐릭터의 응답에 영향을 줍니다. |
| `help.charFirstMessage` | 캐릭터의 첫 대사입니다. | 캐릭터의 첫 메시지입니다. 캐릭터의 응답에 큰 영향을 줍니다. |
| `help.chatNote` | 현재 채팅에 포함되는 메모리 또는 UJB라고도 알려진 프롬프트입니다. | 모델의 동작에 강하게 영향을 주는 노트입니다. 현재 채팅에 포함되며, 메모리 또는 UJB라고도 합니다. |
| `help.creatorQuotes` | 캐릭터에 대한 정보를 사용자에게 알리기 위해 첫 번째 메시지 위에 나타납니다. 프롬프트에 포함되지 않습니다. | 첫 메시지 위에 표시되는 노트입니다. 캐릭터에 대한 정보를 사용자에게 알리는 데 사용되며, 프롬프트에는 포함되지 않습니다. |
| `help.customCSS` | 스타일링을 위한 커스텀 CSS입니다. 문제가 발생하면 (Ctrl + .)을 눌러 비활성화/활성화할 수 있습니다. | 스타일링을 위한 커스텀 CSS입니다. 문제가 발생하면 '안전 모드 켜고 끄기' 단축키(기본값 Ctrl + .)로 비활성화할 수 있습니다. |
| `help.dynamicMemory` | 활성화하면 어시스턴트가 응답 시 메모리 노트를 작성합니다. 이 기능을 활용하려면 추가 프롬프팅이 필요합니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicMessages` | 활성화하면 어시스턴트가 한 번에 하나씩이 아닌 여러 메시지를 연속으로 보낼 수 있습니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicOutputPrompt` | 활성화하면 스키마 정보가 요청에 포함됩니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicRequest` | 활성화하면 사용자 입력을 기다리지 않고 무작위 타이밍에 모델에 요청합니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicResponseTiming` | 활성화하면 응답 타이밍이 동적으로 조정됩니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.embedding` | 임베딩 모델은 여러 기능에서 유사도 검색에 사용됩니다:  - **장기 기억**: HypaV2, HypaV3, Hanurai Memory, SupaMemory (HypaMemory 활성화 시) - **추가 텍스트**: 컨텍스트 기반 캐릭터 추가 정보 ... | 임베딩 모델은 여러 기능에서 유사도 검색에 사용됩니다:  - **장기 기억**: HypaV2, HypaV3, Hanurai Memory, SupaMemory (HypaMemory 활성화 시) - **추가 텍스트**: 컨텍스트 기반 캐릭터 추가 정보 ... |
| `help.emotion` | 감정 이미지 옵션은 캐릭터의 반응으로 분석된 캐릭터의 감정에 따라 이미지를 표시합니다. 감정 이름은 단어 *(예시: joy, happy, fear 등)* 로 입력해야 하며, **neutral** 이라는 이름의 감정이 존재하면 기본 감정이 됩니다. 제... | 감정 이미지 옵션은 캐릭터의 반응으로 분석된 캐릭터의 감정에 따라 이미지를 표시합니다. 감정 이름은 단어 *(예시: joy, happy, fear 등)* 로 입력해야 하며, **neutral** 이라는 이름의 감정이 존재하면 기본 감정이 됩니다. |
| `help.exampleMessage` | 캐릭터의 출력에 영향을 주는 예시 대화입니다. 토큰을 영구적으로 사용하지 않습니다.  대화의 예시 형식:  &#96;&#96;&#96; <START> {{user}}: 안녕 {{char}}: 안녕하세요 <START> {{user}}: 안녕 하루이: ... | 캐릭터의 출력에 영향을 주는 예시 대화입니다. 채팅이 컨텍스트에 다 들어가지 않을 때까지 매 요청과 함께 전송되며, 그때는 가장 먼저 제외됩니다.  대화의 예시 형식:  &#96;&#96;&#96; <START> {{user}}: 안녕 {{char}... |
| `help.forceUrl` | 공백이 아닐 경우. 리퀘스트가 다음 URL로 갑니다. | 비워 두지 않으면 요청이 이 URL로 전송됩니다. |
| `help.formatOrder` | 프롬프트의 배치 순서입니다. 아래쪽에 있을 수록 더 큰 영향을 줍니다. | 프롬프트의 배치 순서입니다. 아래쪽에 있을수록 더 큰 영향을 줍니다. |
| `help.groupInnerFormat` | 화자가 아닌 캐릭터를 위해 그룹 채팅에서 사용되는 포맷을 정의합니다. 비워두지 않으면 기본 포맷 대신 이 포맷을 사용합니다. &#96;그룹 내 기타 봇 역할&#96;이 &#96;assistant&#96;인 경우 화자에게도 적용됩니다. | 화자가 아닌 캐릭터를 위해 그룹 채팅에서 사용되는 포맷을 정의합니다. 비워두지 않으면 기본 포맷 대신 이 포맷을 사용합니다. &#96;그룹 내 비화자 역할&#96;이 &#96;assistant&#96;인 경우 화자에게도 적용됩니다. |
| `help.hypaV3MemoryTokensRatio` | 프롬프트의 최대 컨텍스트 크기에서 장기기억 블록 {{slot}}에 할당되는 비율입니다. | 프롬프트의 최대 컨텍스트 크기에서 장기기억 블록에 할당되는 비율입니다. |
| `help.hypaV3SummaryChunkSeparator` | 요약본을 청크 단위로 분리할 때 사용되는 구분자입니다. | 유사도 검색을 위해 요약본을 청크 단위로 분리할 때 사용되는 구분자입니다. |
| `help.hypaV3UseExperimentalImpl` | 실험적 하이파메모리 V3으로 전환합니다. Rate limit 설정이 가능해지고 쿼리 방식이 변경됩니다. | 실험적 하이파메모리 V3으로 전환합니다. 분당 요청 수 제한 설정이 가능해지고 쿼리 방식이 변경됩니다. |
| `help.imggen` | 채팅을 분석한 후 프롬프트를 {{slot}}에 적용합니다. | 채팅을 분석한 후, 생성된 텍스트가 이미지 프롬프트의 &#96;{{slot}}&#96; 자리에 들어갑니다. |
| `help.jailbreak` | jailbreak 프롬프트는 jailbreak 토글이 켜져있을 때 작동되는 프롬프트입니다. | 탈옥 프롬프트는 캐릭터에서 탈옥 토글이 켜져 있을 때 작동하는 프롬프트입니다. |
| `help.loreActivationKey` | 활성화 키 중 하나가 컨텍스트에 존재하면 해당 로어가 활성화됩니다. 쉼표로 구분된 활성화를 구분하세요. | 활성화 키 중 하나가 컨텍스트에 존재하면 해당 로어가 활성화되고 프롬프트가 삽입됩니다. 키는 쉼표로 구분하세요. |
| `help.loreSelective` | 선택 모드가 토글되면 활성화 키와 보조 키 모두 일치해야 로어가 활성화됩니다. | 멀티플 키가 켜져 있으면 활성화 키와 보조 키 모두 일치해야 로어가 활성화됩니다. |
| `help.lorebook` |  AI를 위해 사용자가 만든 사전입니다. AI는 컨텍스트에서 활성화 키가 어디에 있을 때만 이를 인식합니다. | 로어북은 사용자가 AI를 위해 만든 사전입니다. AI는 일반적으로 컨텍스트에 활성화 키가 나타날 때만 해당 항목을 인식합니다. |
| `help.loreorder` | 순서가 높을수록 모델에 더 많은 영향을 미치며, 활성화된 로어가 많을 때 잘리지 않습니다. | 배치 순서가 높을수록 모델에 더 많은 영향을 미치며, 활성화된 로어가 많을 때 잘릴 가능성이 낮아집니다. |
| `help.msgSound` | 메세지를 받았을때 *띵* 소리가 납니다. | 메시지를 받았을 때 *띵* 소리가 납니다. |
| `help.personality` | 캐릭터의 성격에 대한 간단한 설명입니다. **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 설명하십시오.** | 캐릭터의 성격에 대한 간단한 설명입니다.  **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 작성하세요.** |
| `help.promptInfoInsideChatDesc` | 활성화되면 채팅 메타데이터에 프롬프트 프리셋 정보를 저장합니다. 저장되는 정보는 프롬프트 프리셋 이름과 활성화된 토글, 그리고 프롬프트 텍스트입니다. 약간의 처리 시간과 용량을 차지할 수 있습니다. | 활성화되면 채팅 메타데이터에 프롬프트 프리셋 정보를 저장합니다. 저장되는 정보는 프롬프트 프리셋 이름과 활성화된 토글이며, '채팅에 프롬프트 텍스트 정보 추가하기'도 활성화한 경우 프롬프트 텍스트도 포함됩니다. 약간의 처리 시간과 용량을 차지할 수 ... |
| `help.scenario` | 캐릭터의 시나리오에 대한 간단한 설명입니다. **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 설명하십시오.** | 캐릭터의 시나리오에 대한 간단한 설명입니다.  **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 작성하세요.** |
| `help.showTypingEffect` | 활성화하면 어시스턴트가 응답을 생성하는 동안 타이핑 표시기가 표시됩니다. | 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.streamingDisplayOptimizationMode` | 정규식 스크립트처럼 후처리가 많은 상태에서 긴 응답을 스트리밍으로 받을 때 화면 버벅임을 줄입니다. 모바일 기기나 로우엔드 장비에서 유용할 수 있습니다.  끄기는 일반 동작을 유지하지만, 매 토큰마다 후처리가 발생해 상당한 오버헤드를 유발할 수 있습... | 정규식 스크립트처럼 후처리가 많은 상태에서 긴 응답을 스트리밍으로 받을 때 화면 버벅임을 줄입니다. 모바일 기기나 로우엔드 장비에서 유용할 수 있습니다.  끄기는 일반 동작을 유지하지만, 매 토큰마다 후처리가 발생해 상당한 오버헤드를 유발할 수 있습... |
| `help.submodel` | 보조 모델은 감정 이미지, 자동 제안등을 분석하는 데 사용되는 모델입니다. gpt3.5가 권장됩니다. | 보조 모델은 감정 이미지, 자동 제안 등을 분석하는 데 사용되는 모델입니다. gpt3.5가 권장됩니다. |

## Register edits (2)

German: the file is dominantly Sie (counts are on the E4/E5 page). The maintainer approved a fixed list of du-to-Sie conversions; a help string that is du inside a block whose neighbours use Sie (`help.lorePlus`) is therefore listed under Needs review with the Sie text proposed, not applied. A string whose English changed was written in Sie. Korean: `help.personality` and `help.scenario` were the only two Korean help strings with the formal -십시오 ending (21 others use the polite -세요 form), so they moved to the polite form. Other locales: within-flow consistency only.

| Key | Locale | Reason |
|---|---|---|
| `help.personality` | ko | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. |
| `help.scenario` | ko | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. |

## Needs review (1)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

| Key | Locale | Reason |
|---|---|---|
| `help.lorePlus` | de | Register: du ('deiner') inside a help block whose neighbours use Sie. The maintainer approved only the listed du-to-Sie conversions, so the Sie text is proposed, not applied; needs the maintainer's d... |

## No call site

Not edited (MC-5632); candidates for the dead-key ticket #1048. Rechecked by hand against the aliasing patterns that make a tracer miss a key.

- `help.additionalAssets`
- `help.antiClaudeOverload`
- `help.chainOfThought`
- `help.claudeCachingExperimental`
- `help.forceProxyAsOpenAI`
- `help.frequencyPenalty`
- `help.presensePenalty`
- `help.topP`

## Scope note

- 134 help paths (936 pairs) were judged against their call sites: 126 live paths and 8 with no call site. The help text is shown through `Help.svelte` (`alertMd(language.help[key])`) or inline in Studio forms. The eight help keys with no live lookup are listed under No call site: `additionalAssets`, `antiClaudeOverload`, `chainOfThought`, `claudeCachingExperimental`, `forceProxyAsOpenAI` (its settings row has `condition: () => false`), `frequencyPenalty`, `presensePenalty` and `topP`. The recheck was a source search for `helpKey`, `<Help key>` and `language.help.<key>`. `src/lib/SideBars/CharConfigPanel.svelte` contains a NUL byte, so ripgrep (and the Grep tool built on it) treats it as binary and skips it; that file holds the `<Help>` sites of `backgroundHTML`, `triggerScript` and `charjs`. A recheck of the eight keys with a NUL-tolerant scan of all 6,498 source files found no lookup that reaches them, but a future recheck with ripgrep alone would miss lookups in that file.
- Seven Studio preset toggles (`dynamicMemory`, `dynamicMessages`, `dynamicOutputPrompt`, `dynamicRequest`, `dynamicResponseTiming`, and after the Gate 2 review `autoAdjustSchema` and `showTypingEffect`) had help text that promised behavior. A source search finds only storage, backup, store2 fast-forward, the preset-keep field classes, preset copy and the Studio form touching these flags, no request, process or chat-screen code. The maintainer chose "This setting is saved with the preset but has no effect in this app." for all seven; hiding the toggles is a separate decision and is not part of this PR.
- Ten other English help texts were corrected after the maintainer approved the list: `exampleMessage`, `hypaV3MemoryTokensRatio`, `imggen`, `promptInfoInsideChatDesc`, `additionalText`, `autoTranslateCachedOnly`, `customCSS`, `embedding`, `emotion` and `lorebook`. In total 17 English strings changed. The maintainer approved the first 15 from a summary of each change, because the document with the full proposed text did not reach them. The Gate 2 review then found two of them inaccurate (`exampleMessage`, `embedding`) and the maintainer approved the corrected English with the exact text in the question (see Gate 2 below). The exact final English of all 17 is in the last section of this page and in the diff.
- One English claim was raised and the English stays: `help.combineTranslation` ("helps the translator to make the correct translation") is a mild overclaim and not clearly false.
- One German register candidate is not applied: `help.lorePlus` is du ("deiner") inside a block whose neighbours use Sie. The maintainer approved only the listed du-to-Sie conversions, so the Sie text is proposed under Needs review for a decision.
- Eight values are written in the language files as `"..." +` concatenations (`exampleMessage` in en, ja and zh-Hant, `embedding` in en, ja and zh-Hant, `keepSessionAlive` in zh-Hant, `streamingDisplayOptimizationMode` in ja). The applier replaced them leaf by leaf, keeping each file's line structure; `embedding` gains one line for the new Emotion Images bullet. No test pins any replaced help text.

## Gate 2 (independent review, two slices)

- Slice A (the 15 English changes and their locales, fresh `opus-reviewer`) returned `[REJECT]` with four substantive findings, all checked against source:
  1. `help.exampleMessage`: "They count toward the tokens of each request." is false once the chat outgrows the context (the examples are the first thing trimmed), and it dropped the true consequence of the old sentence. Final English: "They are sent with each request until the chat no longer fits in the context, and are the first to be dropped then."
  2. `help.additionalText`: Korean and Japanese used the exact label of the First Message field for "the first messages of the chat", so they said the paragraphs match the greeting, which the search never reads. Only ko and ja were rewritten (to "early messages of the chat"); the English stays.
  3. `help.embedding`: the new Emotion Images bullet named an option "embedding" that does not exist; the Emotion method dropdown labels it "MiniLM-L6-v2". Final bullet: "Classifying emotion when Emotion method is set to MiniLM-L6-v2".
  4. `help.autoAdjustSchema` and `help.showTypingEffect` are two more Studio Dynamic Output toggles with no runtime consumer. The maintainer extended the ruling to them.
  The maintainer answered all four with the recommended option, with the exact English in the question text. The four English edits and 30 locale pairs (7 locales for each of four keys, ko and ja for `additionalText`) were then written by the same translator, two-lens verification and arbitration pipeline (9 agents; both lenses accepted all 30), applied by the same applier and checked again.
- Slice B (the 90 first-pass locale edits, the dead keys and these pages, fresh `opus-reviewer`) returned `[EDITORIAL]`: every one of the 90 edits matched its pack and a named rule, the eight dead keys held, and the eight wording defects in these pages are corrected here (backticks shown as `&#96;` in tables, the Korean register edits listed, "104 of 105 pairs", "126 live paths", test results in the stage handoff, the NUL-byte caveat above, a base line number, the token sum).
- Round 2 (a fresh `opus-reviewer` over the four corrected English texts, the 30 rewritten pairs and the regenerated pages) returned `[EDITORIAL]`: it traced the four English texts to the source itself, found no substantive finding, and named three doc-wording points (how many English texts Gate 2 found inaccurate, reasons that described the first-pass text rather than the base, "no test names" instead of "no test pins") and the vi residual below. All are corrected or recorded here.
- Reviewer notes that were not changed (EDITORIAL, low confidence, taste-only): zh-Hant `help.emotion` keeps a final full-width period where neighbouring zh-Hant help strings omit it; zh-Hant `help.lorebook` places the adverb "normally" next to the result clause rather than the condition; German `help.customCSS` ends "(standardmaessig Strg + .) es." and would read better as "deaktiviert es der Hotkey ...".
- Known limitations: `help.customCSS` names the default hotkey as "Ctrl + ." in every locale; on Apple platforms the same chord is Cmd (the old text had the same flaw). The vi `help.additionalText` still contains its `firstMessage` phrase ("tin nhan dau tien", here with the plural marker "cac"), which the round 2 reviewer named as the same class as the ko and ja defect at lower risk; the maintainer ruled to fix ko and ja only. The Emotion method option labelled "MiniLM-L6-v2" actually uses the Embedding model chosen on the same page (default Multilingual E5 Small); the option label is outside this copy PR and is left for the maintainer.

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of Workflow runs, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the diff check and the test runs were scripts, not agents. The independent Gate 2 reviews of this PR were registered dispatches.
- Measured subagent token use of this PR: first pass 42 agents, 4.00M; the one path the first tracer skipped (`help.combineTranslation`) 13 agents, 0.45M; English-defect proposals 11 agents, 0.56M; follow-up pass 20 agents, 1.05M; the Gate 2 correction pass 9 agents, 0.40M; together 95 agents, about 6.46M (the sum of the rounded parts). For the whole round to date, counting only merged work and this PR, the earlier total of 552 agents and 36.24M becomes 647 agents and 42.70M (the E6 passes are reported in their own PRs). Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string (counts are on the E4/E5 page). A string whose English changed (maintainer-approved) was rewritten in the locales that did not already match the new English, in the file's majority register (zh-Hant `help.autoTranslateCachedOnly` already said what the new English says and was kept). Chinese 您/你 was changed only where the same flow already used one form.


## Exact English after this PR

The 17 changed English help texts as they stand in `en.ts`, unabridged (the table above shows backticks as &#96;).

### `help.additionalText`

~~~~
Up to 3 paragraphs that best match the first messages of the chat are added to the Character Description, so you can put long texts here. Separate paragraphs with double newlines.
~~~~

### `help.autoAdjustSchema`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.autoTranslateCachedOnly`

~~~~
If enabled with Auto Translation on, only messages that already have a cached translation are translated automatically.
~~~~

### `help.customCSS`

~~~~
Custom CSS for styling. If something goes wrong, the Toggle safe mode hotkey (Ctrl + . by default) disables it.
~~~~

### `help.dynamicMemory`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.dynamicMessages`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.dynamicOutputPrompt`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.dynamicRequest`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.dynamicResponseTiming`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

### `help.embedding`

~~~~
Embedding model is used for similarity search across multiple features:

- **Long Term Memory**: HypaV2, HypaV3, Hanurai Memory, and SupaMemory (with HypaMemory enabled)
- **Additional Text**: Matching character additional info based on context
- **Dynamic Assets**: Finding similar asset names when exact match is not found
- **Emotion Images**: Classifying emotion when Emotion method is set to MiniLM-L6-v2
- **Trigger Scripts**: Similarity conditions in trigger scripts
- **File Attachments**: Searching within PDF/TXT/XML attachments
- **Playground**: Embedding testing in Playground
~~~~

### `help.emotion`

~~~~
The Emotion Images option shows an image depending on the character's emotion, which is analyzed from the character's response. You must enter emotion names as words *(like joy, happy, fear, etc.)*. The emotion named **neutral** is the default emotion if it exists.
~~~~

### `help.exampleMessage`

~~~~
Example conversations that affect the output of the character. They are sent with each request until the chat no longer fits in the context, and are the first to be dropped then.

Example format of conversations:

```
<START>
{{user}}: hi
{{char}}: hello
<START>
{{user}}: hi
Haruhi: hello
```

```<START>``` Marks the beginning of a new conversation.
~~~~

### `help.hypaV3MemoryTokensRatio`

~~~~
The fraction of the max context size allocated to the long-term memory block in the prompt.
~~~~

### `help.imggen`

~~~~
After analyzing the chat, the generated text replaces `{{slot}}` in the image prompt.
~~~~

### `help.lorebook`

~~~~
A lorebook is a user-made dictionary for the AI. The AI normally sees an entry only when one of its activation keys appears in the context.
~~~~

### `help.promptInfoInsideChatDesc`

~~~~
When enabled, this stores prompt preset information in the chat metadata. The stored data includes the preset name and active toggles, and the prompt text if Add prompt text to chat is also enabled. This may slightly increase processing time and storage usage.
~~~~

### `help.showTypingEffect`

~~~~
This setting is saved with the preset but has no effect in this app.
~~~~

## Not covered

Class E6 (settings labels and every other key outside E1 to E5 and E7) is covered by its own pages. The eight help keys with no call site are reported, not edited. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
