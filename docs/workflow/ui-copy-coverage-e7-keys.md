# UI copy key report, E7 (help text) · 2026-12-13

One row per path and locale for class E7 (936 pairs). Codes: A edited, K kept, R needs review, D no call site. The reason is the reviewer's, shortened; an edited row shows the old and the new text (shortened to 110 characters; the diff has the full text). Companion to [the slice summary](ui-copy-coverage-e7.md). Not native-reviewed; Korean awaits the maintainer.

| Key | Locale | Code | Reason | Old / new |
|---|---|---|---|---|
| `help.additionalAssets` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | de | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | es | D | no call site (MC-5632), reported not edited |  |
| `help.additionalAssets` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.additionalParams` | ko | K | Matches English; tokens header::, json::, {{none}} intact; register consistent. |  |
| `help.additionalParams` | ja | K | matches English, tokens and syntax intact, register consistent |  |
| `help.additionalParams` | cn | K | Matches English, tokens intact, terms consistent with request body/header wording. |  |
| `help.additionalParams` | zh-Hant | K | matches English, tokens and syntax preserved; Request Body/Header terms are understandable technical terms. |  |
| `help.additionalParams` | de | K | Matches English, tokens intact, Sie register consistent. |  |
| `help.additionalParams` | es | K | matches English, tokens intact, consistent tú register |  |
| `help.additionalParams` | vi | K | Matches English, keeps all tokens; terms (phần thân, tiêu đề) are clear. |  |
| `help.additionalPrompt` | ko | K | Matches English; 프롬프트 선보정 matches the promptPreprocess label; default quote preserved. |  |
| `help.additionalPrompt` | ja | K | matches English, default text and CBS tokens preserved, terms match 前処理 label |  |
| `help.additionalPrompt` | cn | K | Matches English; default quote and CBS tokens intact. |  |
| `help.additionalPrompt` | zh-Hant | K | matches English; default text and {{char}}/{{user}} preserved; the English Prompt Preprocess term matches the label's parenthetical. |  |
| `help.additionalPrompt` | de | K | Matches English, uses established Anweisung terms. |  |
| `help.additionalPrompt` | es | K | matches English, default quote preserved |  |
| `help.additionalPrompt` | vi | K | Matches English and the vi labels (Lời nhắc chính, Tiền xử lý lời nhắc); tokens intact. |  |
| `help.additionalText` | ko | A | Gate 2 correction of the first-pass text: Term misuse: 첫 메시지 is the First Message field label; search reads early chat messages, never the ... | AI가 필요한 경우에만 캐릭터 설명에 추가 될 텍스트입니다. 두 개의 새 줄로 구분합니다. -> 채팅 앞부분의 메시지와 가장 잘 맞는 문단이 최대 3개까지 캐릭터 설명에 추가되므로 긴 텍스트를 여기에 넣을 수 있습니다. 문단은 두 개의 새 줄로 구분합니다. |
| `help.additionalText` | ja | A | Gate 2 correction of the first-pass text: Misleading term: 最初のメッセージ is the First Message field label; search reads early chat messages, not... | AIが必要と判断した場合にのみキャラクター説明に追加されるテキストです。長文をここに配置できます。2つの改行で区切ります。 -> チャットの冒頭のメッセージに最も近い段落が最大3つ、キャラクター説明に追加されるため、ここに長文を配置できます。段落は2つの改行で区切ります。 |
| `help.additionalText` | cn | A | Follows new English (similarity, up to 3 paragraphs); full-width comma matches file punctuation. | 只有当 AI 认为有必要时，才会将该段文本添加到角色描述中。你可以在此处放置较长的文本。使用双换行进内联容分隔。 -> 系统会将最多 3 个与聊天开头消息最匹配的段落添加到角色描述中，因此你可以在此处放置较长的文本。段落之间使用双换行分隔。 |
| `help.additionalText` | zh-Hant | A | New English names first messages of the chat; current says current conversation and omits paragraph separator guidance. | 系統會將內容依兩個換行分段，並根據目前對話進行相似度搜尋，選出最多 3 個最相關的段落加入角色描述。可在此放置較長內容 -> 最多 3 個與對話開頭訊息最相符的段落會加入角色描述，因此可在此放置較長內容。段落之間請以兩個換行分隔 |
| `help.additionalText` | de | A | English changed; current says the AI decides. New text states up-to-3 paragraph selection, Sie register. | Der Text, der nur dann zur Charakterbeschreibung hinzugefügt wird, wenn die KI dies für erforderlich hält. Si... -> Bis zu 3 Absätze, die am besten zu den ersten Nachrichten des Chats passen, werden zur Charakterbeschreibung ... |
| `help.additionalText` | es | A | English changed; es still says the AI decides. Rewritten to the new English meaning. | El texto que se agregará a la Descripción del Personaje solo cuando la IA crea que es necesario, por lo que p... -> Se agregan a la Descripción del Personaje hasta 3 párrafos, los que mejor coinciden con los primeros mensajes... |
| `help.additionalText` | vi | A | New English replaces the AI-decides claim with up to 3 best-matching paragraphs; text must follow it. | Văn bản sẽ được thêm vào Mô tả nhân vật chỉ khi AI cho rằng cần thiết, vì vậy bạn có thể đặt văn bản dài ở đâ... -> Tối đa 3 đoạn khớp nhất với các tin nhắn đầu tiên của cuộc trò chuyện sẽ được thêm vào Mô tả nhân vật, vì vậy... |
| `help.antiClaudeOverload` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | de | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | es | D | no call site (MC-5632), reported not edited |  |
| `help.antiClaudeOverload` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.autoAdjustSchema` | ko | A | English changed: locale must read the same sentence as ko help.dynamicMemory (line 1504). | 활성화하면 Dynamic Output을 위한 JSON 스키마가 자동으로 조정됩니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.autoAdjustSchema` | ja | A | English changed; identical to ja help.dynamicMemory sentence (ja.ts:1599). | 有効にすると、動的出力用のJSONスキーマが自動的に調整されます。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.autoAdjustSchema` | cn | A | English changed: setting has no effect; sentence identical to cn help.dynamicMemory. | 启用后，将自动调整动态输出的 JSON 模式。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.autoAdjustSchema` | zh-Hant | A | English changed: reuse exact help.dynamicMemory sentence of zh-Hant (line 1541), as digest instructs. | 啟用後，會自動調整 Dynamic Output 使用的 JSON Schema -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.autoAdjustSchema` | de | A | English changed to the no-effect sentence; reuses exact de help.dynamicMemory text. | Wenn aktiviert, wird das JSON-Schema für die dynamische Ausgabe automatisch angepasst. -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.autoAdjustSchema` | es | A | English changed: flag is stored only; use the identical sentence of es help.dynamicMemory. | Cuando está habilitado, ajustará automáticamente el esquema JSON para la Salida Dinámica. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.autoAdjustSchema` | vi | A | English changed: identical sentence to vi help.dynamicMemory/dynamicMessages. | Khi được bật, nó sẽ tự động điều chỉnh JSON schema cho Đầu ra Động. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.autoContinueChat` | ko | K | Matches English meaning and behavior; instruction to avoid punctuation-less languages retained. |  |
| `help.autoContinueChat` | ja | K | matches English meaning, warning retained, consistent register |  |
| `help.autoContinueChat` | cn | K | Matches English including the punctuation-language warning. |  |
| `help.autoContinueChat` | zh-Hant | K | matches English and the auto-continue behavior; warning preserved with full force. |  |
| `help.autoContinueChat` | de | K | Matches English including the all-caps warning; consequence kept. |  |
| `help.autoContinueChat` | es | K | matches English including all-caps warning; behavior consistent |  |
| `help.autoContinueChat` | vi | K | Matches English including the all-caps warning and its force. |  |
| `help.autoFillRequestURL` | ko | K | Matches English; 요청 URL consistent with other ko strings. |  |
| `help.autoFillRequestURL` | ja | K | matches English, effective |  |
| `help.autoFillRequestURL` | cn | K | Matches English, no unguaranteed claim. |  |
| `help.autoFillRequestURL` | zh-Hant | K | matches English, no unguaranteed claim. |  |
| `help.autoFillRequestURL` | de | K | Matches English, effective. |  |
| `help.autoFillRequestURL` | es | K | matches English |  |
| `help.autoFillRequestURL` | vi | K | Matches English; lowercase 'url' is cosmetic only. |  |
| `help.autoSuggest` | ko | K | Matches English; effective for the Prompt settings and Studio contexts. |  |
| `help.autoSuggest` | ja | K | matches English, term 自動提案 consistent with labels |  |
| `help.autoSuggest` | cn | K | Matches English; terms consistent. |  |
| `help.autoSuggest` | zh-Hant | K | matches English; 提示詞 is the local term for prompt. |  |
| `help.autoSuggest` | de | K | Awkward but faithful to English and understandable; taste-only rewrite forbidden. |  |
| `help.autoSuggest` | es | K | matches English; 'Prompts' is consistent with es usage of prompt |  |
| `help.autoSuggest` | vi | K | Matches English; Lời nhắc consistent with the vi prompt term. |  |
| `help.autoTranslateCachedOnly` | ko | A | English changed: 'translated previously by user' became 'already has a cached translation'; ko must follow. | 자동 번역 옵션이 켜진 상태에서 활성화하면, 사용자가 이전에 번역한 메시지만 자동으로 번역됩니다. -> 자동 번역 옵션이 켜진 상태에서 활성화하면, 이미 캐시된 번역이 있는 메시지만 자동으로 번역됩니다. |
| `help.autoTranslateCachedOnly` | ja | A | English changed: cached translation, not user-initiated; current ja says user translated previously. | 自動翻訳オプションがオンの状態で有効にすると、ユーザーが以前に翻訳したメッセージのみを自動的に翻訳します。 -> 自動翻訳オプションがオンの状態で有効にすると、すでに翻訳がキャッシュされているメッセージのみ自動的に翻訳されます。 |
| `help.autoTranslateCachedOnly` | cn | A | Follows new English (cached translation); full-width comma matches file punctuation. | 如果在启用自动翻译的情况下启用，则仅会自动翻译用户之前已翻译过的消息。 -> 如果在启用自动翻译的情况下启用，则仅会自动翻译已有翻译缓存的消息。 |
| `help.autoTranslateCachedOnly` | zh-Hant | K | Already says only messages with a cached translation are auto-translated; matches new English. |  |
| `help.autoTranslateCachedOnly` | de | A | English changed: cached translation, not user-initiated; current says the user translated earlier. | Wenn zusammen mit der Option 'Automatische Übersetzung' aktiviert, werden automatisch nur die Nachrichten übe... -> Wenn zusammen mit der Option 'Automatische Übersetzung' aktiviert, werden automatisch nur Nachrichten überset... |
| `help.autoTranslateCachedOnly` | es | A | English changed to cached translations; es still says the user translated previously. | Si está habilitado con la opción de Traducción Automática activada, traducirá automáticamente solo los mensaj... -> Si está habilitado con la opción de Traducción Automática activada, solo se traducen automáticamente los mens... |
| `help.autoTranslateCachedOnly` | vi | A | New English says messages with a cached translation, not messages the user translated; bộ nhớ đệm matches the label term. | Nếu được bật cùng với tùy chọn Tự động dịch, nó sẽ tự động dịch chỉ những tin nhắn mà người dùng đã dịch trướ... -> Nếu được bật cùng với tùy chọn Tự động dịch, chỉ những tin nhắn đã có bản dịch lưu trong bộ nhớ đệm mới được ... |
| `help.automaticCachePoint` | ko | K | Matches English; no added claim. |  |
| `help.automaticCachePoint` | ja | K | matches English, effective |  |
| `help.automaticCachePoint` | cn | K | Matches English meaning. |  |
| `help.automaticCachePoint` | zh-Hant | K | matches English, no unguaranteed claim. |  |
| `help.automaticCachePoint` | de | K | Matches English, effective. |  |
| `help.automaticCachePoint` | es | K | matches English |  |
| `help.automaticCachePoint` | vi | K | Matches English and the label 'Điểm lưu trữ tự động'. |  |
| `help.backgroundHTML` | ko | K | Matches English; CBS tokens and markdown intact; only a minor spacing slip (삽입 될), not a rule-based edit. |  |
| `help.backgroundHTML` | ja | K | matches English, CBS tokens intact; English placeholder inside token is acceptable |  |
| `help.backgroundHTML` | cn | A | Markdown backticks around the CBS tokens were dropped; unescaped <资源名称> can be read as an HTML tag in the popup. | 将 Markdown/HTML 注入到聊天画面的背景中。  你也可以使用额外资源。例如，你可以使用 {{audio::<资源名称>}} 作为背景音乐。  此外，你还可以与额外资源搭配使用以下格式：  - {{bg::<... -> 将 Markdown/HTML 注入到聊天画面的背景中。  你也可以使用额外资源。例如，你可以使用 &#96;{{audio::<资源名称>}}&#96; 作为背景音乐。  此外，你还可以与额外资源搭配使用以下格式： ... |
| `help.backgroundHTML` | zh-Hant | K | matches English, CBS tokens and structure preserved. |  |
| `help.backgroundHTML` | de | A | Wrong object: 'Backend der Chat-Ausgabe' for chat screen background. Chatbildschirm spelling matches the de file; Sie register and tokens k... | Ein Markdown/HTML-Datenblock, der im Backend der Chat-Ausgabe hinzugefügt wird.   Sie können auch zusätzliche... -> Markdown/HTML-Daten, die in den Hintergrund des Chatbildschirms eingefügt werden.   Sie können auch zusätzlic... |
| `help.backgroundHTML` | es | A | Sentence starts lowercase after a period ('por ejemplo'); capitalization fix only, tokens unchanged. | Datos de Markdown/HTML que se inyectarán en el fondo de la pantalla de chat.   También puedes usar activos ad... -> Datos de Markdown/HTML que se inyectarán en el fondo de la pantalla de chat.   También puedes usar activos ad... |
| `help.backgroundHTML` | vi | A | Inconsistent term for assets: label and sibling help use 'tài sản', this text mixes 'nội dung'; also lowercase sentence starts. | Dữ liệu Markdown/HTML sẽ được đưa vào nền màn hình trò chuyện.   bạn cũng có thể sử dụng tài sản bổ sung. ví ... -> Dữ liệu Markdown/HTML sẽ được đưa vào nền màn hình trò chuyện.   Bạn cũng có thể sử dụng tài sản bổ sung. Ví ... |
| `help.bias` | ko | A | Term inconsistency: label language.bias is 편향 but help says 바이어스; the -101 sentence also sits after the 경고 line, so it reads as part of the... | 바이어스는 문자열이 나타날 가능성을 수정하는 키-값 데이터로, -100에서 100까지 가능하며 값이 클수록 나타날 가능성이 높고, 값이 작을수록 나타날 가능성이 낮습니다  경고: 토크나이저가 잘못... -> 편향은 문자열이 나타날 가능성을 수정하는 키-값 데이터입니다. -100에서 100까지 가능하며, 값이 클수록 나타날 가능성이 높고 값이 작을수록 낮습니다. 추가로, -101로 설정하면 일부 모델에... |
| `help.bias` | ja | K | matches English including -101 and tokenizer warning |  |
| `help.bias` | cn | K | Matches English including -101 caveat and tokenizer warning. |  |
| `help.bias` | zh-Hant | K | matches English; range, -101 qualifier and tokenizer warning preserved. |  |
| `help.bias` | de | K | Matches English including -101 and tokenizer warning. |  |
| `help.bias` | es | K | matches English, -101 and warning preserved |  |
| `help.bias` | vi | A | Drops the -101 strong-ban consequence; 'thiên vị' differs from label 'Độ lệch'; 'mã thông báo' for tokenizer differs from vi 'Tokenizer'. | thiên vị là dữ liệu khóa-giá trị sửa đổi khả năng xuất hiện của chuỗi. nó có thể là -100 đến 100, các giá trị... -> Độ lệch là dữ liệu khóa-giá trị sửa đổi khả năng xuất hiện của một chuỗi. Giá trị từ -100 đến 100. Giá trị ca... |
| `help.caseSensitiveLorebook` | ko | K | Matches English; regex form kept. |  |
| `help.caseSensitiveLorebook` | ja | K | matches English, regex note preserved |  |
| `help.caseSensitiveLorebook` | cn | K | Matches English, regex flag note intact. |  |
| `help.caseSensitiveLorebook` | zh-Hant | K | matches English, regex syntax preserved. |  |
| `help.caseSensitiveLorebook` | de | K | Matches English, effective. |  |
| `help.caseSensitiveLorebook` | es | K | matches English |  |
| `help.caseSensitiveLorebook` | vi | K | Matches English, keeps regex pattern token. |  |
| `help.chainOfThought` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | de | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | es | D | no call site (MC-5632), reported not edited |  |
| `help.chainOfThought` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.charDesc` | ko | A | Drops 'brief' and the consequence that the description affects the character's responses (English meaning). | 캐릭터의 설명입니다. -> 캐릭터의 간단한 설명입니다. 캐릭터의 응답에 영향을 줍니다. |
| `help.charDesc` | ja | K | matches English, effective |  |
| `help.charDesc` | cn | K | Matches English meaning. |  |
| `help.charDesc` | zh-Hant | K | matches English, no unguaranteed claim. |  |
| `help.charDesc` | de | A | 'mittelgradig' adds a degree the English lacks; also plural 'responses' and missing period. | Kurzbeschreibung des Charakters. Dies beeinflusst mittelgradig die Antwort des Charakters -> Kurzbeschreibung des Charakters. Dies beeinflusst die Antworten des Charakters. |
| `help.charDesc` | es | K | matches English |  |
| `help.charDesc` | vi | A | Broken sentence start: lowercase 'điều' after a period; same fix as other vi help strings. | Mô tả ngắn gọn về nhân vật. điều này ảnh hưởng đến phản ứng của nhân vật. -> Mô tả ngắn gọn về nhân vật. Điều này ảnh hưởng đến phản ứng của nhân vật. |
| `help.charFirstMessage` | ko | A | Uses 첫 대사 instead of the maintainer's 첫 메시지 (label firstMessage) and drops the 'strongly affects responses' consequence. | 캐릭터의 첫 대사입니다. -> 캐릭터의 첫 메시지입니다. 캐릭터의 응답에 큰 영향을 줍니다. |
| `help.charFirstMessage` | ja | K | matches English, uses メッセージ consistently |  |
| `help.charFirstMessage` | cn | K | Matches English; 初始消息 is the cn label for first message. |  |
| `help.charFirstMessage` | zh-Hant | K | matches English; 開局訊息 agrees with the firstMessage label. |  |
| `help.charFirstMessage` | de | K | Matches English, uses Erste Nachricht like the label. |  |
| `help.charFirstMessage` | es | K | matches English |  |
| `help.charFirstMessage` | vi | A | Broken sentence start: lowercase 'điều' after a period; otherwise matches English. | Tin nhắn đầu tiên của nhân vật. điều này ảnh hưởng lớn đến phản ứng của nhân vật. -> Tin nhắn đầu tiên của nhân vật. Điều này ảnh hưởng lớn đến phản ứng của nhân vật. |
| `help.charjs` | ko | K | Matches English; URL, security warning and export omission preserved. |  |
| `help.charjs` | ja | K | matches English, URL intact, security and export omission kept |  |
| `help.charjs` | cn | A | Added ** bold markup and newline show literally in the Studio raw-text view; URL lost its backticks. Security and export warnings kept. | 这是一段会与角色一同运行的 JavaScript。详情请查看：https://github.com/yor42/RisuTanium/blob/2f8904e56736a904d3d7b3585a8b8402a61a1... -> 这是一段会与角色一同运行的 JavaScript。例如，可以查看 &#96;https://github.com/yor42/RisuTanium/blob/2f8904e56736a904d3d7b3585a8b84... |
| `help.charjs` | zh-Hant | K | matches English; URL, security and export-omission statements preserved. |  |
| `help.charjs` | de | A | API name misspelled 'Javascript'; correct to JavaScript. URL and warning kept. | Ein Javascript-Code, der mit dem Charakter ausgeführt wird. Sie können zum Beispiel &#96;https://github.com/y... -> Ein JavaScript-Code, der mit dem Charakter ausgeführt wird. Sie können zum Beispiel &#96;https://github.com/y... |
| `help.charjs` | es | K | matches English, URL and export omission preserved |  |
| `help.charjs` | vi | A | API name written 'javascript'; JavaScript is the name. URL, warning and export omission kept. | Mã javascript sẽ chạy cùng với nhân vật. Ví dụ, bạn có thể kiểm tra &#96;https://github.com/yor42/RisuTanium/... -> Mã JavaScript sẽ chạy cùng với nhân vật. Ví dụ, bạn có thể kiểm tra &#96;https://github.com/yor42/RisuTanium/... |
| `help.chatHTML` | ko | K | Matches English; tags and CBS preserved. |  |
| `help.chatHTML` | ja | K | matches English, tags and CBS intact |  |
| `help.chatHTML` | cn | A | Mistranslation: 'generation information button' rendered as 生成消息按钮 (generate message). | 每个聊天插入的 HTML。  可以使用CBS和特殊标签。 - &#96;<risutextbox>&#96;：用于呈现文字的文本框 - &#96;<risuicon>&#96;：用于显示用户或助理的头像 - &#96;... -> 每个聊天插入的 HTML。  可以使用CBS和特殊标签。 - &#96;<risutextbox>&#96;：用于呈现文字的文本框 - &#96;<risuicon>&#96;：用于显示用户或助理的头像 - &#96;... |
| `help.chatHTML` | zh-Hant | K | matches English; tags and CBS preserved. |  |
| `help.chatHTML` | de | A | 'als jeder Chat eingefügt' is wrong for 'inserted for each chat'; fix wording, tags unchanged. | Ein HTML, das als jeder Chat eingefügt wird.  Sie können CBS und spezielle Tags verwenden. - &#96;<risutextbo... -> HTML, das für jeden Chat eingefügt wird.  Sie können CBS und spezielle Tags verwenden. - &#96;<risutextbox>&#... |
| `help.chatHTML` | es | A | Meaning: 'se insertará como cada chat' says the HTML becomes each chat; English says inserted for each chat. Tags and structure kept. | Un HTML que se insertará como cada chat.  Puedes usar CBS y etiquetas especiales. - &#96;<risutextbox>&#96;: ... -> Un HTML que se insertará para cada chat.  Puedes usar CBS y etiquetas especiales. - &#96;<risutextbox>&#96;: ... |
| `help.chatHTML` | vi | K | Matches English; tags and CBS intact. |  |
| `help.chatLoadAdditionalPages` | ko | K | Matches English including the load trade-off. |  |
| `help.chatLoadAdditionalPages` | ja | K | matches English, trade-off preserved |  |
| `help.chatLoadAdditionalPages` | cn | K | Matches English including the load trade-off. |  |
| `help.chatLoadAdditionalPages` | zh-Hant | K | matches English including the load-weight trade-off. |  |
| `help.chatLoadAdditionalPages` | de | K | Matches English, trade-off kept. |  |
| `help.chatLoadAdditionalPages` | es | K | matches English |  |
| `help.chatLoadAdditionalPages` | vi | K | Matches English including the trade-off. |  |
| `help.chatLoadInitialPages` | ko | K | Matches English including the load trade-off. |  |
| `help.chatLoadInitialPages` | ja | K | matches English, trade-off preserved |  |
| `help.chatLoadInitialPages` | cn | K | Matches English including the trade-off. |  |
| `help.chatLoadInitialPages` | zh-Hant | K | matches English including the load-weight trade-off. |  |
| `help.chatLoadInitialPages` | de | K | Matches English, trade-off kept. |  |
| `help.chatLoadInitialPages` | es | K | matches English |  |
| `help.chatLoadInitialPages` | vi | K | Matches English including the trade-off; informal 'chat' is tolerable. |  |
| `help.chatNote` | ko | A | Drops the English claim that the note strongly affects model behavior and describes it only as a prompt; label is 작가의 노트. | 현재 채팅에 포함되는 메모리 또는 UJB라고도 알려진 프롬프트입니다. -> 모델의 동작에 강하게 영향을 주는 노트입니다. 현재 채팅에 포함되며, 메모리 또는 UJB라고도 합니다. |
| `help.chatNote` | ja | K | matches English, effective |  |
| `help.chatNote` | cn | K | Matches English; memory/UJB alias preserved. |  |
| `help.chatNote` | zh-Hant | K | matches English; 備註 agrees with the 作者備註 label. |  |
| `help.chatNote` | de | K | Matches English meaning; KI for model is acceptable in de. |  |
| `help.chatNote` | es | A | Acronym UJB lowercased as 'ujb'; restore the established term form used in English. | Una nota que afecta fuertemente el comportamiento del modelo. Embebida en el chat actual. También conocida co... -> Una nota que afecta fuertemente el comportamiento del modelo. Embebida en el chat actual. También conocida co... |
| `help.chatNote` | vi | A | Lowercase sentence starts and acronym 'ujb'; term: the Author Note label is Ghi chú của tác giả, not 'lưu ý'. | một lưu ý có ảnh hưởng mạnh mẽ đến hành vi của mô hình. được nhúng vào cuộc trò chuyện hiện tại. còn được gọi... -> Ghi chú có ảnh hưởng mạnh mẽ đến hành vi của mô hình. Được nhúng vào cuộc trò chuyện hiện tại. Còn được gọi l... |
| `help.claudeCachingExperimental` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | de | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | es | D | no call site (MC-5632), reported not edited |  |
| `help.claudeCachingExperimental` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.combineTranslation` | ko | K | Faithful to English, no added claim; '디스플레이 수정' matches the editDisplay label and register matches neighbouring help strings. |  |
| `help.combineTranslation` | ja | K | Matches English meaning and structure; 表示を変更 matches the editDisplay label; polite register consistent with neighbors; English overclaim is... |  |
| `help.combineTranslation` | cn | A | cn garbles '激活此后' and renders UI as '接口' (API/interface) instead of 界面; the English's two newlines are also dropped. | 激活后，将把被 HTML 标签分隔但属于同一句的文本合并后进行翻译，并在翻译结果上重新套用“修改显示”（Modify Display）。这有助于提高翻译的准确性。若激活此后接口出现异常，关闭此选项并回报问题。 -> 激活后，将把被 HTML 标签分隔但属于同一句的文本合并后进行翻译，并在翻译结果上重新套用“修改显示”（Modify Display）。 这有助于提高翻译的准确性。 若激活此选项后界面出现异常，关闭此选项并回报问题。 |
| `help.combineTranslation` | zh-Hant | K | Matches English meaning and terms; omitted final period matches neighbouring zh-Hant help strings (autoConinueChat, triggerScript). No ungu... |  |
| `help.combineTranslation` | de | K | German matches English meaning, newlines and Sie register; no added claim. English overclaim is faithfully carried, so reported as enDefect... |  |
| `help.combineTranslation` | es | K | Faithful to English; tú register matches neighbours; label term 'Traducción' consistent; no unguaranteed claim added beyond the English. |  |
| `help.combineTranslation` | vi | K | vi matches English meaning, keeps all three sentences and the report remedy, uses consistent terms and register; the overclaim is in Englis... |  |
| `help.creatorQuotes` | ko | A | Uses 첫 번째 메시지 instead of maintainer term 첫 메시지 and has no subject; restructured to a note description matching English. | 캐릭터에 대한 정보를 사용자에게 알리기 위해 첫 번째 메시지 위에 나타납니다. 프롬프트에 포함되지 않습니다. -> 첫 메시지 위에 표시되는 노트입니다. 캐릭터에 대한 정보를 사용자에게 알리는 데 사용되며, 프롬프트에는 포함되지 않습니다. |
| `help.creatorQuotes` | ja | K | matches English; accurate about not entering prompt |  |
| `help.creatorQuotes` | cn | K | Matches English; states notes do not enter the prompt. |  |
| `help.creatorQuotes` | zh-Hant | K | matches English and the creatorNotes label; the not-in-prompt consequence is kept. |  |
| `help.creatorQuotes` | de | A | Typo 'Anmkerung', added 'Beachten Sie' and an invented consequence; label is Kommentar des Erstellers. Prompt exclusion kept. | Beachten Sie, dass diese Anmkerung oberhalb der ersten Nachricht angezeigt wird. Sie wird verwendet, um den B... -> Ein Kommentar, der oberhalb der ersten Nachricht angezeigt wird. Er dient dazu, Benutzer über diesen Charakte... |
| `help.creatorQuotes` | es | K | matches English, no-prompt statement preserved |  |
| `help.creatorQuotes` | vi | A | 'Lưu ý rằng xuất hiện' reads as an instruction, not 'a note that appears'; 'dấu nhắc' differs from the vi prompt term 'lời nhắc'. | Lưu ý rằng xuất hiện trên đầu tin nhắn đầu tiên. Được sử dụng để thông báo cho người dùng về nhân vật này. Nó... -> Ghi chú hiển thị phía trên tin nhắn đầu tiên. Dùng để thông báo cho người dùng về nhân vật này. Ghi chú này k... |
| `help.customCSS` | ko | A | English changed: names Toggle safe mode hotkey, default Ctrl + .; term matches ko hotkey label 안전 모드 켜고 끄기. | 스타일링을 위한 커스텀 CSS입니다. 문제가 발생하면 (Ctrl + .)을 눌러 비활성화/활성화할 수 있습니다. -> 스타일링을 위한 커스텀 CSS입니다. 문제가 발생하면 '안전 모드 켜고 끄기' 단축키(기본값 Ctrl + .)로 비활성화할 수 있습니다. |
| `help.customCSS` | ja | A | English changed: names the Toggle safe mode hotkey, default Ctrl + .; term matches ja hotkey label. | スタイリング用のカスタムCSSです。問題が発生した場合は、(Ctrl + .) を押して無効化／有効化を切り替えることもできます。 -> スタイリング用のカスタムCSSです。問題が発生した場合は、「セーフモードの切り替え」ホットキー（デフォルトは Ctrl + .）で無効にできます。 |
| `help.customCSS` | cn | A | Follows new English; label matches cn toggleCSS; full-width comma, ASCII parentheses as in current text. | 自定义 CSS 样式。若出现问题，可使用 (Ctrl + .) 激活或禁用。 -> 自定义 CSS 样式。若出现问题，“切换安全模式”快捷键(默认为 Ctrl + .)可将其停用。 |
| `help.customCSS` | zh-Hant | A | New English names the Toggle safe mode hotkey, default Ctrl + ., matching the zh-Hant hotkey label 切換安全模式. | 自訂 CSS 樣式。若設定造成問題，也可按 Ctrl + . 快速停用／啟用 -> 自訂 CSS 樣式。若發生問題，可使用「切換安全模式」快速鍵（預設為 Ctrl + .）停用 |
| `help.customCSS` | de | A | English changed; hotkey name matches the de toggleCSS label, shortcut marked as default. | Benutzerdefiniertes CSS für das Styling. Sie können es auch deaktivieren/aktivieren, indem Sie (Strg + .) drü... -> Benutzerdefiniertes CSS für das Styling. Wenn etwas schief läuft, deaktiviert der Hotkey 'Abgesicherten Modus... |
| `help.customCSS` | es | A | English changed; hotkey name matches es hotkey label 'Alternar modo seguro' and default key is no longer hard-coded. | CSS personalizado para estilos. También puedes desactivarlo/activarlo presionando (Ctrl + .) si algo sale mal. -> CSS personalizado para estilos. Si algo sale mal, el atajo Alternar modo seguro (Ctrl + . por defecto) lo des... |
| `help.customCSS` | vi | A | New English names the Toggle safe mode hotkey with default Ctrl + .; uses the vi hotkey label term. | CSS tùy chỉnh để tạo kiểu. Bạn cũng có thể tắt/bật nó bằng cách nhấn (Ctrl + .) nếu có sự cố. -> CSS tùy chỉnh để tạo kiểu. Nếu có sự cố, phím tắt Bật/tắt chế độ an toàn (mặc định là Ctrl + .) sẽ tắt nó. |
| `help.customChainOfThought` | ko | K | Matches English; shared by two toggles but wording fits both. |  |
| `help.customChainOfThought` | ja | K | matches English, recommendation conveyed |  |
| `help.customChainOfThought` | cn | K | Matches English; recommendation and remedy kept. |  |
| `help.customChainOfThought` | zh-Hant | K | matches English; Chain of Thought term matches the customChainOfThought label. |  |
| `help.customChainOfThought` | de | K | Matches English, shared text valid for both toggles. |  |
| `help.customChainOfThought` | es | K | matches English recommendation |  |
| `help.customChainOfThought` | vi | K | Matches English; remedy preserved. |  |
| `help.customFont` | ko | K | Matches English; 폰트 consistent with other ko strings. |  |
| `help.customFont` | ja | K | matches English, effective |  |
| `help.customFont` | cn | K | Matches English meaning. |  |
| `help.customFont` | zh-Hant | K | matches English, no unguaranteed claim. |  |
| `help.customFont` | de | K | Matches English, Sie register consistent. |  |
| `help.customFont` | es | K | matches English |  |
| `help.customFont` | vi | K | Matches English; 'phông chữ' used consistently. |  |
| `help.customPromptTemplateToggle` | ko | K | Matches English; all syntax tokens and the upstream note preserved. |  |
| `help.customPromptTemplateToggle` | ja | K | matches English, all syntax and tokens intact |  |
| `help.customPromptTemplateToggle` | cn | K | Matches English; all tokens, formats and the upstream-ignores note preserved. |  |
| `help.customPromptTemplateToggle` | zh-Hant | K | matches English; syntax, CBS tokens and the upstream-default note preserved. |  |
| `help.customPromptTemplateToggle` | de | K | Matches English incl. upstream-default note; tokens and examples intact. |  |
| `help.customPromptTemplateToggle` | es | K | matches English, syntax tokens and upstream note preserved |  |
| `help.customPromptTemplateToggle` | vi | K | Matches English incl. upstream-ignore note; example 'cot=Bật/tắt COT' vs later 'Toggle COT' is minor, placeholders localized like other loc... |  |
| `help.dynamicAssets` | ko | K | Matches English; 에셋 and 벡터 검색 consistent. |  |
| `help.dynamicAssets` | ja | K | matches English meaning |  |
| `help.dynamicAssets` | cn | K | Matches English; 动态资源 matches the label. |  |
| `help.dynamicAssets` | zh-Hant | K | matches English, no unguaranteed claim beyond it. |  |
| `help.dynamicAssets` | de | K | Matches English, effective. |  |
| `help.dynamicAssets` | es | K | matches English; wordy but effective |  |
| `help.dynamicAssets` | vi | K | Matches English and the label 'Tài sản động'; repetition is wording only. |  |
| `help.dynamicAssetsEditDisplay` | ko | K | Matches English; 디스플레이 수정 matches the editDisplay label. |  |
| `help.dynamicAssetsEditDisplay` | ja | K | matches English, performance note kept |  |
| `help.dynamicAssetsEditDisplay` | cn | K | Matches English; 修改显示 matches the label. |  |
| `help.dynamicAssetsEditDisplay` | zh-Hant | K | matches English including the performance warning; 「修改顯示」 is used consistently. |  |
| `help.dynamicAssetsEditDisplay` | de | A | Untranslated English 'Modify Display' where the de label is 'Anzeige bearbeiten'. The same term sits in help.combineTranslation, outside th... | Wenn aktiviert, werden dynamische Assets auch auf die Phase 'Modify Display' angewendet. Dies kann jedoch zu ... -> Wenn aktiviert, werden dynamische Assets auch auf die Phase 'Anzeige bearbeiten' angewendet. Dies kann jedoch... |
| `help.dynamicAssetsEditDisplay` | es | K | matches English; 'Modificar Visualización' matches es editDisplay label |  |
| `help.dynamicAssetsEditDisplay` | vi | K | Matches English; 'Sửa đổi hiển thị' consistent with vi term. |  |
| `help.dynamicMemory` | ko | A | English changed: setting is stored only, no runtime effect; ko must say so. | 활성화하면 어시스턴트가 응답 시 메모리 노트를 작성합니다. 이 기능을 활용하려면 추가 프롬프팅이 필요합니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicMemory` | ja | A | English changed: setting is stored only, no effect; current ja claims memory notes. | 有効にすると、アシスタントが応答時にメモリノートを作成します。この機能を活用するには追加のプロンプティングが必要です。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.dynamicMemory` | cn | A | Follows new English (stored only, no effect); full-width comma matches file. | 启用后，助手将对响应时间进行记忆记录。需要额外的提示才能利用此功能。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.dynamicMemory` | zh-Hant | A | New English says setting is saved with preset but has no effect; preset term 預設集 matches locale. | 啟用後，AI 會在產生回應時建立記憶筆記。要實際使用此功能，仍需搭配額外提示詞 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.dynamicMemory` | de | A | English changed to no-effect notice; current claims memory notes. Voreinstellung matches de preset term. | Wenn aktiviert, macht der Assistent Gedächtnisnotizen zur Antwortzeit. Um diese Funktion nutzen zu können, is... -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.dynamicMemory` | es | A | Follows new English; es UI term is 'Preset' (key preset, 350 uses), so 'preset' not 'preajuste'. | Cuando está habilitado, el asistente tomará notas de memoria en el tiempo de respuesta. Se requiere prompting... -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.dynamicMemory` | vi | A | New English states setting is saved but has no effect; preset kept as in the vi file. | Khi được bật, trợ lý sẽ ghi chú bộ nhớ vào thời gian phản hồi. Cần có thêm lời nhắc để sử dụng tính năng này. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.dynamicMessages` | ko | A | English changed: setting is stored only, no runtime effect; ko must say so. | 활성화하면 어시스턴트가 한 번에 하나씩이 아닌 여러 메시지를 연속으로 보낼 수 있습니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicMessages` | ja | A | English changed: setting is stored only, no effect; current ja claims multiple messages. | 有効にすると、アシスタントが1回に1つずつではなく、連続して複数のメッセージを送信できるようになります。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.dynamicMessages` | cn | A | Follows new English (stored only, no effect); full-width comma matches file. | 启用后，将允许助手连续发送多条消息，而不是一次发送一条。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.dynamicMessages` | zh-Hant | A | New English says setting is saved with preset but has no effect. | 啟用後，AI 可以連續送出多則訊息，而非一次只送一則 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.dynamicMessages` | de | A | English changed to no-effect notice; current claims multiple messages. | Wenn aktiviert, kann der Assistent mehrere Nachrichten hintereinander senden, anstatt nur eine nach der ander... -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.dynamicMessages` | es | A | Follows new English; es UI term is 'Preset', not 'preajuste'. | Cuando está habilitado, permitirá al asistente enviar múltiples mensajes seguidos, en lugar de uno a la vez. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.dynamicMessages` | vi | A | New English states setting is saved but has no effect. | Khi được bật, nó sẽ cho phép trợ lý gửi nhiều tin nhắn liên tiếp, thay vì từng tin nhắn một. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.dynamicModelRegistry` | ko | K | Matches English; quoted labels 비권장 설정 보이기 and 모델 데이터 새로고침 match the ko labels. |  |
| `help.dynamicModelRegistry` | ja | K | matches English, quoted UI labels consistent, privacy and off behavior kept |  |
| `help.dynamicModelRegistry` | cn | K | Matches English; labels quoted match cn labels. 您 here vs 你 elsewhere left, not in the same flow. |  |
| `help.dynamicModelRegistry` | zh-Hant | K | matches English; quoted labels agree with showUnrecommended and modelDataRefresh in zh-Hant. |  |
| `help.dynamicModelRegistry` | de | K | Matches English; quoted labels equal the de labels 'Nicht empfohlene Einstellungen anzeigen' and Modelldaten aktualisieren. |  |
| `help.dynamicModelRegistry` | es | K | matches English; quoted labels match es showUnrecommended and modelDataRefresh |  |
| `help.dynamicModelRegistry` | vi | K | Matches English; quoted labels equal the vi labels; consequences and no-key statement preserved. |  |
| `help.dynamicOutputPrompt` | ko | A | English changed: setting is stored only, no runtime effect; ko must say so. | 활성화하면 스키마 정보가 요청에 포함됩니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicOutputPrompt` | ja | A | English changed: setting is stored only, no effect; current ja claims schema included. | 有効にすると、リクエストにスキーマ情報が含まれます。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.dynamicOutputPrompt` | cn | A | Follows new English (stored only, no effect); full-width comma matches file. | 启用后，架构信息将包含在请求中。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.dynamicOutputPrompt` | zh-Hant | A | New English says setting is saved with preset but has no effect. | 啟用後，請求中會包含 Schema 資訊 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.dynamicOutputPrompt` | de | A | English changed to no-effect notice; current claims schema is sent. | Wenn aktiviert, werden die Schema-Informationen in die Anfrage aufgenommen. -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.dynamicOutputPrompt` | es | A | Follows new English; es UI term is 'Preset', not 'preajuste'. | Cuando está habilitado, la información del esquema se incluirá en la solicitud. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.dynamicOutputPrompt` | vi | A | New English states setting is saved but has no effect. | Khi được bật, thông tin lược đồ sẽ được bao gồm trong yêu cầu. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.dynamicRequest` | ko | A | English changed: setting is stored only, no runtime effect; ko must say so. | 활성화하면 사용자 입력을 기다리지 않고 무작위 타이밍에 모델에 요청합니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicRequest` | ja | A | English changed: setting is stored only, no effect; current ja claims random-time requests. | 有効にすると、ユーザーの入力を待たずにランダムなタイミングでモデルにリクエストを送信します。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.dynamicRequest` | cn | A | Follows new English (stored only, no effect); full-width comma matches file. | 启用后，将在随机时间请求模型，而无需等待用户输入。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.dynamicRequest` | zh-Hant | A | New English says setting is saved with preset but has no effect. | 啟用後，RisuTanium 會在隨機時間向模型送出請求，不必等待使用者輸入 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.dynamicRequest` | de | A | English changed to no-effect notice; current claims random-time requests. | Wenn aktiviert, wird das Modell zu einem zufälligen Zeitpunkt angefordert, ohne auf eine Benutzereingabe zu w... -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.dynamicRequest` | es | A | Follows new English; es UI term is 'Preset', not 'preajuste'. | Cuando está habilitado, solicitará al modelo en un momento aleatorio sin esperar la entrada del usuario. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.dynamicRequest` | vi | A | New English states setting is saved but has no effect. | Khi được bật, nó sẽ yêu cầu mô hình vào thời điểm ngẫu nhiên mà không cần chờ người dùng nhập liệu. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.dynamicResponseTiming` | ko | A | English changed: setting is stored only, no runtime effect; ko must say so. | 활성화하면 응답 타이밍이 동적으로 조정됩니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.dynamicResponseTiming` | ja | A | English changed: setting is stored only, no effect; current ja claims timing adjustment. | 有効にすると、応答のタイミングが動的に調整されます。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.dynamicResponseTiming` | cn | A | Follows new English (stored only, no effect); full-width comma matches file. | 启用后，将动态调整响应时间。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.dynamicResponseTiming` | zh-Hant | A | New English says setting is saved with preset but has no effect. | 啟用後，會動態調整回應時機 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.dynamicResponseTiming` | de | A | English changed to no-effect notice; current claims timing adjustment. | Wenn aktiviert, wird das Antwort-Timing dynamisch angepasst. -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.dynamicResponseTiming` | es | A | Follows new English; es UI term is 'Preset', not 'preajuste'. | Cuando está habilitado, ajustará el tiempo de respuesta dinámicamente. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.dynamicResponseTiming` | vi | A | New English states setting is saved but has no effect. | Khi được bật, nó sẽ điều chỉnh thời gian phản hồi một cách linh hoạt. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.embedding` | ko | A | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet names the literal option MiniLM-L6-v2; uses ko labels 감정 이... | 임베딩 모델은 여러 기능에서 유사도 검색에 사용됩니다:  - **장기 기억**: HypaV2, HypaV3, Hanurai Memory, SupaMemory (HypaMemory 활성화 시) - ... -> 임베딩 모델은 여러 기능에서 유사도 검색에 사용됩니다:  - **장기 기억**: HypaV2, HypaV3, Hanurai Memory, SupaMemory (HypaMemory 활성화 시) - ... |
| `help.embedding` | ja | A | Gate 2 correction of the first-pass text: English changed: bullet names the literal MiniLM-L6-v2 option; uses ja emotionMethod label 感情判定方式... | 埋め込みモデルは、複数の機能における類似度検索に使用されます:  - **長期メモリ**: HypaV2、HypaV3、Hanurai Memory、SupaMemory（HypaMemory有効時） - **追加テキ... -> 埋め込みモデルは、複数の機能における類似度検索に使用されます:  - **長期メモリ**: HypaV2、HypaV3、Hanurai Memory、SupaMemory（HypaMemory有効時） - **追加テキ... |
| `help.embedding` | cn | A | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name literal option MiniLM-L6-v2; uses cn labels emot... | 嵌入模型用于多个功能中的相似度搜索：  - **长期记忆**: HypaV2, HypaV3, Hanurai Memory 和 SupaMemory (启用 HypaMemory 时) - **附加文本**: 基于上... -> 嵌入模型用于多个功能中的相似度搜索：  - **长期记忆**: HypaV2, HypaV3, Hanurai Memory 和 SupaMemory (启用 HypaMemory 时) - **附加文本**: 基于上... |
| `help.embedding` | zh-Hant | A | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name the literal MiniLM-L6-v2 option under 情緒處理方式 ins... | Embedding 模型會用於多項功能的相似度搜尋：  - **長期記憶**：HypaMemory V2、HypaMemory V3、HanuraiMemory，以及啟用 HypaMemory 的 SupaMemory... -> Embedding 模型會用於多項功能的相似度搜尋：  - **長期記憶**：HypaMemory V2、HypaMemory V3、HanuraiMemory，以及啟用 HypaMemory 的 SupaMemory... |
| `help.embedding` | de | A | Gate 2 correction of the first-pass text: English changed: bullet must name the literal option MiniLM-L6-v2, not nonexistent 'Embedding'; u... | Das Embedding-Modell wird für die Ähnlichkeitssuche in mehreren Funktionen verwendet:  - **Langzeitgedächtnis... -> Das Embedding-Modell wird für die Ähnlichkeitssuche in mehreren Funktionen verwendet:  - **Langzeitgedächtnis... |
| `help.embedding` | es | A | Gate 2 correction of the first-pass text: English changed: Emotion bullet names literal option MiniLM-L6-v2 and the es label Método de Emoc... | El modelo de incrustación (embedding) se utiliza para la búsqueda de similitud en múltiples características: ... -> El modelo de incrustación (embedding) se utiliza para la búsqueda de similitud en múltiples características: ... |
| `help.embedding` | vi | A | Gate 2 correction of the first-pass text: English changed: Emotion Images bullet must name the MiniLM-L6-v2 option; uses vi emotionMethod l... | Mô hình nhúng được sử dụng cho tìm kiếm tương đồng trên nhiều tính năng:  - **Bộ nhớ dài hạn**: HypaV2, HypaV... -> Mô hình nhúng được sử dụng cho tìm kiếm tương đồng trên nhiều tính năng:  - **Bộ nhớ dài hạn**: HypaV2, HypaV... |
| `help.emotion` | ko | A | New English drops the unenforced 'more than 3 images' sentence; removed it, rest unchanged. | 감정 이미지 옵션은 캐릭터의 반응으로 분석된 캐릭터의 감정에 따라 이미지를 표시합니다. 감정 이름은 단어 *(예시: joy, happy, fear 등)* 로 입력해야 하며, **neutral** ... -> 감정 이미지 옵션은 캐릭터의 반응으로 분석된 캐릭터의 감정에 따라 이미지를 표시합니다. 감정 이름은 단어 *(예시: joy, happy, fear 등)* 로 입력해야 하며, **neutral** ... |
| `help.emotion` | ja | A | New English drops the unenforced 3-images requirement; ja still states it, so the last sentence is removed. | 感情画像オプションは、キャラクターの応答から分析されたキャラクターの感情に応じた画像を表示します。感情名は単語*（joy、happy、fearなど）*として入力する必要があります。**neutral**という名前の感情... -> 感情画像オプションは、キャラクターの応答から分析されたキャラクターの感情に応じた画像を表示します。感情名は単語*（joy、happy、fearなど）*として入力する必要があります。**neutral**という名前の感情... |
| `help.emotion` | cn | A | New English drops the image-count sentence; stray curly quotes wrapping the text also removed. | “表情立绘会根据角色情绪显示对应的图片。具体的情绪由角色的回应进行分析。你必须输入情绪名称作为词汇*（如：joy, happy, fear 等）*。若存在名为 **neutral** 的情绪，将作为默认情绪。至少需要三... -> 表情立绘会根据角色情绪显示对应的图片。具体的情绪由角色的回应进行分析。你必须输入情绪名称作为词汇*（如：joy, happy, fear 等）*。若存在名为 **neutral** 的情绪，将作为默认情绪。 |
| `help.emotion` | zh-Hant | A | English removed the unenforced minimum-image sentence; locale still states 4 images. | 情緒立繪會依角色回應中分析出的情緒顯示對應圖片。情緒名稱必須使用文字關鍵字*（如 joy、happy、fear 等）*。若存在名為 **neutral** 的情緒，會作為預設情緒。至少需要 4 張圖片才能正常運作 -> 情緒立繪會依角色回應中分析出的情緒顯示對應圖片。情緒名稱必須使用文字關鍵字*（如 joy、happy、fear 等）*。若存在名為 **neutral** 的情緒，會作為預設情緒。 |
| `help.emotion` | de | A | New English drops the image-count sentence; removed. Label term aligned to Emotionsbilder (language.emotionImage). | Die Option 'Emotion Images' zeigt ein Bild abhängig von der aktuellen Emotion des Charakters, die anhand sein... -> Die Option 'Emotionsbilder' zeigt ein Bild abhängig von der aktuellen Emotion des Charakters, die anhand sein... |
| `help.emotion` | es | A | New English drops the unenforced minimum-images sentence; removed it, kept the tú register and the rest. | La opción de Imágenes de Emoción muestra imágenes según la emoción del personaje, que se analiza a partir de ... -> La opción de Imágenes de Emoción muestra imágenes según la emoción del personaje, que se analiza a partir de ... |
| `help.emotion` | vi | A | English dropped the image-count sentence; also keep literal 'neutral', fix casing and label term. | Tùy chọn Hình ảnh Cảm xúc hiển thị hình ảnh tùy theo cảm xúc của nhân vật và được phân tích theo phản ứng của... -> Tùy chọn Hình ảnh cảm xúc hiển thị hình ảnh tùy theo cảm xúc của nhân vật, được phân tích từ phản hồi của nhâ... |
| `help.emotionPrompt` | ko | K | Matches English; wordy but effective; 감정 프롬프트 matches label. |  |
| `help.emotionPrompt` | ja | K | matches English, effective |  |
| `help.emotionPrompt` | cn | K | Matches English, fallback to default stated. |  |
| `help.emotionPrompt` | zh-Hant | K | matches English, no unguaranteed claim. |  |
| `help.emotionPrompt` | de | K | Matches English, effective. |  |
| `help.emotionPrompt` | es | K | matches English |  |
| `help.emotionPrompt` | vi | K | Matches English; fallback to default preserved. |  |
| `help.enableScrollToActiveChar` | ko | K | Matches English including automatic folder opening. |  |
| `help.enableScrollToActiveChar` | ja | K | matches English including folder opening |  |
| `help.enableScrollToActiveChar` | cn | K | Matches English including auto-open of folders. |  |
| `help.enableScrollToActiveChar` | zh-Hant | K | matches English including the folder auto-open behavior. |  |
| `help.enableScrollToActiveChar` | de | K | Matches English, effective. |  |
| `help.enableScrollToActiveChar` | es | K | matches English |  |
| `help.enableScrollToActiveChar` | vi | K | Matches English incl. auto-open folders; matches label term. |  |
| `help.exampleMessage` | ko | A | Gate 2 correction of the first-pass text: English changed: examples are sent until context overflows, then dropped first; only the second s... | 캐릭터의 출력에 영향을 주는 예시 대화입니다. 토큰을 영구적으로 사용하지 않습니다.  대화의 예시 형식:  &#96;&#96;&#96; <START> {{user}}: 안녕 {{char}}: 안녕... -> 캐릭터의 출력에 영향을 주는 예시 대화입니다. 채팅이 컨텍스트에 다 들어가지 않을 때까지 매 요청과 함께 전송되며, 그때는 가장 먼저 제외됩니다.  대화의 예시 형식:  &#96;&#96;&#96... |
| `help.exampleMessage` | ja | A | Gate 2 correction of the first-pass text: English changed: examples are sent until the chat outgrows the context, then dropped first; forma... | キャラクターの出力に影響を与える会話例です。トークンを永続的に消費することはありません。  会話例のフォーマット：  &#96;&#96;&#96; <START> {{user}}: hi {{char}}: hel... -> キャラクターの出力に影響を与える会話例です。チャットがコンテキストに収まらなくなるまで各リクエストとともに送信され、収まらなくなると最初に除外されます。  会話例のフォーマット：  &#96;&#96;&#96; <S... |
| `help.exampleMessage` | cn | A | Gate 2 correction of the first-pass text: English changed: examples are sent each request until context overflows, then dropped first. Only... | 示范对话会影响角色的回应，但不会永久占用 Token。  对话格式示例：  &#96;&#96;&#96; <START> {{user}}: hi {{char}}: hello <START> {{user}}: ... -> 示范对话会影响角色的回应。每次请求都会发送它们，直到聊天内容超出上下文，此时它们最先被舍弃。  对话格式示例：  &#96;&#96;&#96; <START> {{user}}: hi {{char}}: hello... |
| `help.exampleMessage` | zh-Hant | A | Gate 2 correction of the first-pass text: English changed: examples are sent until context overflows, then dropped first; old token-count c... | 示範對話會影響角色輸出，但不會永久佔用 Token。  對話格式範例：  &#96;&#96;&#96; <START> {{user}}: hi {{char}}: hello <START> {{user}}: h... -> 示範對話會影響角色輸出。每次請求都會傳送這些對話，直到聊天內容超出上下文長度，屆時會最先被捨棄。  對話格式範例：  &#96;&#96;&#96; <START> {{user}}: hi {{char}}: hel... |
| `help.exampleMessage` | de | A | Gate 2 correction of the first-pass text: English changed: examples are sent per request until context overflows, then dropped first. Sie-n... | Beispielgespräche, die die Ausgabe des Charakters beeinflussen. Es werden keine Tokens dauerhaft verwendet.  ... -> Beispielgespräche, die die Ausgabe des Charakters beeinflussen. Sie werden mit jeder Anfrage gesendet, bis de... |
| `help.exampleMessage` | es | A | Gate 2 correction of the first-pass text: English changed: examples are sent until chat overflows context, then dropped first; only first s... | Conversaciones de ejemplo que afectan la respuesta del personaje. No usa tokens permanentemente.  Formato de ... -> Conversaciones de ejemplo que afectan la respuesta del personaje. Se envían con cada solicitud hasta que el c... |
| `help.exampleMessage` | vi | A | Gate 2 correction of the first-pass text: English changed: examples are sent until context is full, then dropped first; second sentence rew... | Các cuộc hội thoại ví dụ ảnh hưởng đến đầu ra của nhân vật. nó không sử dụng mã thông báo vĩnh viễn.  Định dạ... -> Các cuộc hội thoại ví dụ ảnh hưởng đến đầu ra của nhân vật. Chúng được gửi kèm mỗi yêu cầu cho đến khi cuộc t... |
| `help.experimental` | ko | K | Matches English; short warning intact. |  |
| `help.experimental` | ja | K | matches English, effective |  |
| `help.experimental` | cn | K | Matches English warning. |  |
| `help.experimental` | zh-Hant | K | matches English, short and effective. |  |
| `help.experimental` | de | K | Matches English; missing final period is taste-only. |  |
| `help.experimental` | es | K | matches English |  |
| `help.experimental` | vi | K | Matches English; short and effective. |  |
| `help.extractJson` | ko | K | Matches English; example path and JSON preserved. |  |
| `help.extractJson` | ja | K | matches English, code samples intact |  |
| `help.extractJson` | cn | K | Matches English; example paths intact. |  |
| `help.extractJson` | zh-Hant | K | matches English, code examples preserved. |  |
| `help.extractJson` | de | K | Matches English, path example intact. |  |
| `help.extractJson` | es | K | matches English, example tokens intact |  |
| `help.extractJson` | vi | K | Matches English; code samples intact. |  |
| `help.forceProxyAsOpenAI` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | de | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | es | D | no call site (MC-5632), reported not edited |  |
| `help.forceProxyAsOpenAI` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.forceUrl` | ko | A | Awkward fragment and 리퀘스트 where ko elsewhere uses 요청; does not read as the English 'If not blank, requests go to this URL'. | 공백이 아닐 경우. 리퀘스트가 다음 URL로 갑니다. -> 비워 두지 않으면 요청이 이 URL로 전송됩니다. |
| `help.forceUrl` | ja | K | matches English, effective |  |
| `help.forceUrl` | cn | K | Matches English meaning. |  |
| `help.forceUrl` | zh-Hant | K | matches English; 您 agrees with the surrounding zh-Hant strings. |  |
| `help.forceUrl` | de | K | Matches English, effective. |  |
| `help.forceUrl` | es | K | matches English |  |
| `help.forceUrl` | vi | K | Matches English; lowercase start and 'url' are cosmetic. |  |
| `help.formatOrder` | ko | A | Spelling error: 있을 수록 should be 있을수록; meaning matches English otherwise. | 프롬프트의 배치 순서입니다. 아래쪽에 있을 수록 더 큰 영향을 줍니다. -> 프롬프트의 배치 순서입니다. 아래쪽에 있을수록 더 큰 영향을 줍니다. |
| `help.formatOrder` | ja | K | matches English, effective |  |
| `help.formatOrder` | cn | K | Matches English meaning. |  |
| `help.formatOrder` | zh-Hant | K | matches English, no added claim. |  |
| `help.formatOrder` | de | K | Matches English, effective. |  |
| `help.formatOrder` | es | K | matches English |  |
| `help.formatOrder` | vi | K | Matches English and the label 'Thứ tự hình thành' (formatingOrder); changing the help alone would split the term. |  |
| `help.frequencyPenalty` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | de | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | es | D | no call site (MC-5632), reported not edited |  |
| `help.frequencyPenalty` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.fullWordAsciiBoundary` | ko | K | Matches English; 단어 단위 매칭 matches the label; no unguaranteed claim. |  |
| `help.fullWordAsciiBoundary` | ja | K | Matches English; term 完全単語一致 matches the ja fullWordMatching label. |  |
| `help.fullWordAsciiBoundary` | cn | K | Matches English; terms match fullWordMatching label and ASCII boundary behavior. |  |
| `help.fullWordAsciiBoundary` | zh-Hant | K | matches English; terms match the 完整單字比對 label; no unguaranteed claim. |  |
| `help.fullWordAsciiBoundary` | de | K | Matches English, label term Vollständige Wortübereinstimmung consistent, no unguaranteed claim. |  |
| `help.fullWordAsciiBoundary` | es | K | Matches English; term Coincidencia Completa de Palabras equals the es label fullWordMatching. |  |
| `help.fullWordAsciiBoundary` | vi | K | Matches English; term So khớp từ đầy đủ equals the fullWordMatching label. |  |
| `help.genTimes` | ko | K | Faithful to English, including the cost caveat; register matches the neighbouring help strings. |  |
| `help.genTimes` | ja | K | Matches English meaning and cost caveat; 再生成 matches reroll label. |  |
| `help.genTimes` | cn | A | First sentence is garbled and does not say it sets the number of responses generated; meaning mismatch with English. | 此设置支持模型上的重滚（reroll）回应数量。除第一则回应外，其他回应将作为缓存使用，以降低成本。但若未多次重滚回应，可能增加成本。 -> 设置在支持的模型上一次生成的回应数量。除第一条回应外，其他回应将作为缓存的重滚（reroll）使用，这可以降低模型成本；但如果不进行重滚，反而可能增加成本。 |
| `help.genTimes` | zh-Hant | K | matches English meaning, including the cost distinction; 重新產生 is the local term. |  |
| `help.genTimes` | de | A | Unterstützungsmodellen is a wrong term for 'supported models'; use unterstützten Modellen. | Diese Option wird verwendet, um die Anzahl der Antworten festzulegen, die auf Unterstützungsmodellen generier... -> Diese Option wird verwendet, um die Anzahl der Antworten festzulegen, die auf unterstützten Modellen generier... |
| `help.genTimes` | es | K | Matches English meaning and cost caveat; register (tú) consistent with neighbours. |  |
| `help.genTimes` | vi | K | Faithful to English, consistent terms (mô hình, reroll). |  |
| `help.gptVisionQuality` | ko | K | Matches English meaning and the 비전 품질 label; no added claims. |  |
| `help.gptVisionQuality` | ja | K | Matches English; term ビジョン品質 context fine. |  |
| `help.gptVisionQuality` | cn | K | Matches English, no unguaranteed claim. |  |
| `help.gptVisionQuality` | zh-Hant | K | matches English; 辨識 and Token terms consistent. |  |
| `help.gptVisionQuality` | de | K | Matches English meaning and consequence, Sie register consistent. |  |
| `help.gptVisionQuality` | es | K | Matches English, no unguaranteed claim. |  |
| `help.gptVisionQuality` | vi | K | Matches English meaning and uses mô hình correctly. |  |
| `help.groupInnerFormat` | ko | A | Backticked name 그룹 내 기타 봇 역할 is outdated; the field label is 그룹 내 비화자 역할 (outdated reference to a control). | 화자가 아닌 캐릭터를 위해 그룹 채팅에서 사용되는 포맷을 정의합니다. 비워두지 않으면 기본 포맷 대신 이 포맷을 사용합니다. &#96;그룹 내 기타 봇 역할&#96;이 &#96;assistant&... -> 화자가 아닌 캐릭터를 위해 그룹 채팅에서 사용되는 포맷을 정의합니다. 비워두지 않으면 기본 포맷 대신 이 포맷을 사용합니다. &#96;그룹 내 비화자 역할&#96;이 &#96;assistant&#... |
| `help.groupInnerFormat` | ja | A | Backticked setting name is untranslated English; the ja label is グループ内非話者のロール, so the reference points to a control that does not exist. | グループチャットにおいて、発言者以外のキャラクターに使用されるフォーマットを定義します。空欄でない場合、デフォルトのフォーマットの代わりにこのフォーマットが使用されます。&#96;Group Other Bot Rol... -> グループチャットにおいて、発言者以外のキャラクターに使用されるフォーマットを定義します。空欄でない場合、デフォルトのフォーマットの代わりにこのフォーマットが使用されます。&#96;グループ内非話者のロール&#96; が... |
| `help.groupInnerFormat` | cn | A | Backticked setting name left in English; localized label is 群组内非发言者的身份 (consistent term for the named control). | 用于定义群组聊天中非发言者角色的格式。此字段不为空时，将使用此格式替代默认格式。若 &#96;Group Other Bot Role&#96; 设置为 &#96;assistant&#96;，该格式也将应用于发言者。 -> 用于定义群组聊天中非发言者角色的格式。此字段不为空时，将使用此格式替代默认格式。若 &#96;群组内非发言者的身份&#96; 设置为 &#96;assistant&#96;，该格式也将应用于发言者。 |
| `help.groupInnerFormat` | zh-Hant | A | Inconsistent term: the quoted setting name must match the displayed label 群組中非發言者角色, not 非發言角色的身分. | 設定群組對話中非發言角色使用的格式。若不為空，會使用此格式取代預設格式；若「群組中非發言角色的身分」為 &#96;assistant&#96;，也會套用至正在發言的角色 -> 設定群組對話中非發言角色使用的格式。若不為空，會使用此格式取代預設格式；若「群組中非發言者角色」為 &#96;assistant&#96;，也會套用至正在發言的角色 |
| `help.groupInnerFormat` | de | A | Backticked setting name must match the German label groupOtherBotRole, 'Nicht-Sprecher-Rolle in Gruppe'. | Dies definiert ein Format, das im Gruppenchat für Charaktere verwendet wird, die nicht Sprecher sind. Wenn es... -> Dies definiert ein Format, das im Gruppenchat für Charaktere verwendet wird, die nicht Sprecher sind. Wenn es... |
| `help.groupInnerFormat` | es | A | Inconsistent term: backticked setting name must match the es label groupOtherBotRole, 'Rol de No Hablante en Grupo'. | Esto define un formato que se usa en el chat grupal para personajes que no son el hablante. Si no está en bla... -> Esto define un formato que se usa en el chat grupal para personajes que no son el hablante. Si no está en bla... |
| `help.groupInnerFormat` | vi | A | Backticked setting name does not match the vi label language.groupOtherBotRole (Vai trò không phải người nói trong nhóm); inconsistent term... | Điều này xác định định dạng được sử dụng trong trò chuyện nhóm cho các nhân vật không phải là người nói. Nếu ... -> Điều này xác định định dạng được sử dụng trong trò chuyện nhóm cho các nhân vật không phải là người nói. Nếu ... |
| `help.groupOtherBotRole` | ko | K | Matches English; 역할 is the chat message role, consistent with the 그룹 내 비화자 역할 label. |  |
| `help.groupOtherBotRole` | ja | K | Matches English; ロール consistent with the label. |  |
| `help.groupOtherBotRole` | cn | A | Wrong term: 角色 reads as character, but this is the message role; the label uses 身份. | 用于定义群组聊天中非发言者的角色。 -> 用于定义群组聊天中非发言者所使用的身份。 |
| `help.groupOtherBotRole` | zh-Hant | K | matches English; 身分 correctly conveys the chat message role. |  |
| `help.groupOtherBotRole` | de | K | Matches English, no unguaranteed claim. |  |
| `help.groupOtherBotRole` | es | K | Matches English; 'rol' is the right object. |  |
| `help.groupOtherBotRole` | vi | K | Matches English; vai trò is the established term. |  |
| `help.hideAllImagesDesc` | ko | K | Matches English; lists the same three hidden items. |  |
| `help.hideAllImagesDesc` | ja | K | Matches English, no unguaranteed claim. |  |
| `help.hideAllImagesDesc` | cn | K | Matches English; 机器人 is the locale's established bot term. |  |
| `help.hideAllImagesDesc` | zh-Hant | K | matches English; 角色 is this locale's term for bot. |  |
| `help.hideAllImagesDesc` | de | K | Matches English listing of hidden items. |  |
| `help.hideAllImagesDesc` | es | K | Matches English, correct terms. |  |
| `help.hideAllImagesDesc` | vi | K | Matches English, no unguaranteed claim. |  |
| `help.hypaV3AlwaysToggleOn` | ko | K | Matches English; 하이파메모리 is the term used across the HypaV3 block. |  |
| `help.hypaV3AlwaysToggleOn` | ja | K | Matches English; effective. |  |
| `help.hypaV3AlwaysToggleOn` | cn | K | Matches English and label. |  |
| `help.hypaV3AlwaysToggleOn` | zh-Hant | K | matches English meaning; consistent with label 永遠開啟. |  |
| `help.hypaV3AlwaysToggleOn` | de | K | Matches English, effective. |  |
| `help.hypaV3AlwaysToggleOn` | es | K | Matches English. |  |
| `help.hypaV3AlwaysToggleOn` | vi | K | Matches English and the label Luôn bật. |  |
| `help.hypaV3DoNotSummarizeUserMessage` | ko | K | Korean matches the code (hypav3.ts skips user messages when summarizing); English understates it, so keep Korean. |  |
| `help.hypaV3DoNotSummarizeUserMessage` | ja | K | Matches English exactly (count exclusion only). |  |
| `help.hypaV3DoNotSummarizeUserMessage` | cn | K | Matches English (excluded from count) and label. |  |
| `help.hypaV3DoNotSummarizeUserMessage` | zh-Hant | K | Adds that user messages are skipped in summaries; consistent with the label 不摘要使用者訊息 and hypav3.test.ts behavior. |  |
| `help.hypaV3DoNotSummarizeUserMessage` | de | K | Matches English meaning (excluded from max count). |  |
| `help.hypaV3DoNotSummarizeUserMessage` | es | K | Faithful to English; no added claim. |  |
| `help.hypaV3DoNotSummarizeUserMessage` | vi | K | Matches English exactly; no added claim. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | ko | K | Matches English; terms match the 임베딩 최대 동시 실행 수 label. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | ja | K | Matches English. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | cn | K | Matches English; terms consistent with label. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | zh-Hant | A | Inconsistent term: label settingsPage.embeddingMaxConcurrent uses 嵌入, help left Embedding untranslated. | 相似度搜尋可同時進行的 Embedding 模型請求上限 -> 相似度搜尋可同時進行的嵌入模型請求上限 |
| `help.hypaV3EmbeddingMaxConcurrent` | de | K | Matches English, effective. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | es | K | Matches English. |  |
| `help.hypaV3EmbeddingMaxConcurrent` | vi | K | Matches English; mô hình nhúng is a consistent term. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | ko | K | Matches English and the 분당 임베딩 요청 수 label. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | ja | K | Matches English. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | cn | K | Matches English. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | zh-Hant | A | Inconsistent term: label embeddingRequestsPerMinute uses 嵌入, help left Embedding untranslated. | 相似度搜尋每分鐘最多可送出的 Embedding 模型請求數 -> 相似度搜尋每分鐘最多可送出的嵌入模型請求數 |
| `help.hypaV3EmbeddingRequestsPerMinute` | de | K | Matches English, effective. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | es | K | Matches English. |  |
| `help.hypaV3EmbeddingRequestsPerMinute` | vi | K | Matches English, consistent with the sibling key. |  |
| `help.hypaV3EnableSimilarityCorrection` | ko | K | Matches English meaning; the not-with-experimental note is consistent with the checkbox showing only when experimental is off. |  |
| `help.hypaV3EnableSimilarityCorrection` | ja | K | Matches English including the experimental-V3 limitation. |  |
| `help.hypaV3EnableSimilarityCorrection` | cn | K | Matches English including the experimental-V3 limitation. |  |
| `help.hypaV3EnableSimilarityCorrection` | zh-Hant | K | matches English, including the experimental V3 limit. |  |
| `help.hypaV3EnableSimilarityCorrection` | de | K | Matches English and the checkbox visibility condition. |  |
| `help.hypaV3EnableSimilarityCorrection` | es | K | Matches English; consistent with the experimental toggle hiding this checkbox. |  |
| `help.hypaV3EnableSimilarityCorrection` | vi | K | Matches English, including the experimental V3 limitation. |  |
| `help.hypaV3ExtraSummarizationRatio` | ko | K | Faithful to English, including the 0 and higher-value behavior. |  |
| `help.hypaV3ExtraSummarizationRatio` | ja | K | Matches English meaning, including the 0 case. |  |
| `help.hypaV3ExtraSummarizationRatio` | cn | K | Matches English, 总结 consistent with label. |  |
| `help.hypaV3ExtraSummarizationRatio` | zh-Hant | K | conveys the same stop-threshold behavior as English; terms match labels. |  |
| `help.hypaV3ExtraSummarizationRatio` | de | K | Matches English threshold explanation. |  |
| `help.hypaV3ExtraSummarizationRatio` | es | K | Matches English. |  |
| `help.hypaV3ExtraSummarizationRatio` | vi | K | Faithful to English threshold explanation, including the 0 case. |  |
| `help.hypaV3MaxChatsPerSummary` | ko | K | Matches English; 요약본 term consistent with the block. |  |
| `help.hypaV3MaxChatsPerSummary` | ja | K | Matches English. |  |
| `help.hypaV3MaxChatsPerSummary` | cn | K | Matches English. |  |
| `help.hypaV3MaxChatsPerSummary` | zh-Hant | K | matches English and label 每份摘要最大訊息數. |  |
| `help.hypaV3MaxChatsPerSummary` | de | K | Matches English, effective. |  |
| `help.hypaV3MaxChatsPerSummary` | es | K | Matches English. |  |
| `help.hypaV3MaxChatsPerSummary` | vi | K | Matches English. |  |
| `help.hypaV3MemoryTokensRatio` | ko | A | New English removes the {{slot}} token after 'long-term memory block'; ko still carries it. | 프롬프트의 최대 컨텍스트 크기에서 장기기억 블록 {{slot}}에 할당되는 비율입니다. -> 프롬프트의 최대 컨텍스트 크기에서 장기기억 블록에 할당되는 비율입니다. |
| `help.hypaV3MemoryTokensRatio` | ja | A | New English removes the {{slot}} token after the memory block; ja must drop it too. | プロンプト内の長期メモリブロック {{slot}} に割り当てられる、最大コンテキストサイズの割合です。 -> プロンプト内の長期メモリブロックに割り当てられる、最大コンテキストサイズの割合です。 |
| `help.hypaV3MemoryTokensRatio` | cn | A | New English removes the {{slot}} token; cn still carries it. | 分配给提示词中长期记忆区块 {{slot}} 的最大上下文大小比例。 -> 分配给提示词中长期记忆区块的最大上下文大小比例。 |
| `help.hypaV3MemoryTokensRatio` | zh-Hant | A | New English drops the {{slot}} token after the block; locale must no longer show it. | 提示詞中分配給長期記憶區塊 {{slot}} 的 Token 額度，占最大上下文長度的比例 -> 提示詞中分配給長期記憶區塊的 Token 額度，占最大上下文長度的比例 |
| `help.hypaV3MemoryTokensRatio` | de | A | New English removes {{slot}}; German now matches. | Der Anteil der maximalen Kontextgröße, der dem Langzeitgedächtnis-Block {{slot}} in der Anweisung zugewiesen ... -> Der Anteil der maximalen Kontextgröße, der dem Langzeitgedächtnis-Block in der Anweisung zugewiesen wird. |
| `help.hypaV3MemoryTokensRatio` | es | A | New English removes the {{slot}} token after 'long-term memory block'; locale must drop it too. | La fracción del tamaño máximo de contexto asignada al bloque de memoria a largo plazo {{slot}} en el prompt. -> La fracción del tamaño máximo de contexto asignada al bloque de memoria a largo plazo en el prompt. |
| `help.hypaV3MemoryTokensRatio` | vi | A | New English removes the {{slot}} token; locale must drop it too. | Tỷ lệ của kích thước ngữ cảnh tối đa được phân bổ cho khối bộ nhớ dài hạn {{slot}} trong lời nhắc. -> Tỷ lệ của kích thước ngữ cảnh tối đa được phân bổ cho khối bộ nhớ dài hạn trong lời nhắc. |
| `help.hypaV3PreserveOrphanedMemory` | ko | K | Matches English, with both enabled and disabled outcomes preserved. |  |
| `help.hypaV3PreserveOrphanedMemory` | ja | K | Matches English both branches. |  |
| `help.hypaV3PreserveOrphanedMemory` | cn | K | Matches English, both branches kept. |  |
| `help.hypaV3PreserveOrphanedMemory` | zh-Hant | K | matches English both branches; consistent with the label. |  |
| `help.hypaV3PreserveOrphanedMemory` | de | K | Matches English both branches. |  |
| `help.hypaV3PreserveOrphanedMemory` | es | K | Matches English. |  |
| `help.hypaV3PreserveOrphanedMemory` | vi | K | Matches English on both enabled and disabled outcomes. |  |
| `help.hypaV3ProcessRegexScript` | ko | K | Matches English; consistent with the 재생성 시 정규식 스크립트 적용 label. |  |
| `help.hypaV3ProcessRegexScript` | ja | K | Matches English. |  |
| `help.hypaV3ProcessRegexScript` | cn | K | Matches English. |  |
| `help.hypaV3ProcessRegexScript` | zh-Hant | K | matches English; Regex 腳本 consistent with label. |  |
| `help.hypaV3ProcessRegexScript` | de | K | Matches English, effective. |  |
| `help.hypaV3ProcessRegexScript` | es | K | Matches English. |  |
| `help.hypaV3ProcessRegexScript` | vi | K | Matches English; terms are consistent. |  |
| `help.hypaV3QueryChatCount` | ko | K | Matches English meaning and label terms. |  |
| `help.hypaV3QueryChatCount` | ja | K | Matches English. |  |
| `help.hypaV3QueryChatCount` | cn | K | Matches English. |  |
| `help.hypaV3QueryChatCount` | zh-Hant | K | matches English meaning. |  |
| `help.hypaV3QueryChatCount` | de | K | Matches English, effective. |  |
| `help.hypaV3QueryChatCount` | es | K | Matches English. |  |
| `help.hypaV3QueryChatCount` | vi | K | Matches English. |  |
| `help.hypaV3RandomMemoryRatio` | ko | K | Matches English; 무작위 메모리 matches the label. |  |
| `help.hypaV3RandomMemoryRatio` | ja | K | Matches English. |  |
| `help.hypaV3RandomMemoryRatio` | cn | K | Matches English. |  |
| `help.hypaV3RandomMemoryRatio` | zh-Hant | K | matches English; terms match label. |  |
| `help.hypaV3RandomMemoryRatio` | de | K | Matches English, effective. |  |
| `help.hypaV3RandomMemoryRatio` | es | K | Matches English; 'Memoria Aleatoria' matches label. |  |
| `help.hypaV3RandomMemoryRatio` | vi | K | Matches English. |  |
| `help.hypaV3RecencyHalfLifeDays` | ko | K | Faithful to English; 유사/무작위 메모리 match the labels. |  |
| `help.hypaV3RecencyHalfLifeDays` | ja | K | Matches English halving explanation. |  |
| `help.hypaV3RecencyHalfLifeDays` | cn | K | Matches English, terms match label. |  |
| `help.hypaV3RecencyHalfLifeDays` | zh-Hant | K | matches English including repeated halving. |  |
| `help.hypaV3RecencyHalfLifeDays` | de | K | Matches English halving explanation. |  |
| `help.hypaV3RecencyHalfLifeDays` | es | K | Matches English. |  |
| `help.hypaV3RecencyHalfLifeDays` | vi | K | Matches English, including the repeated halving. |  |
| `help.hypaV3RecencyWeighting` | ko | K | Faithful to the long English, with every origin case and the ordering rule preserved. |  |
| `help.hypaV3RecencyWeighting` | ja | K | Matches English in all clauses; terms consistent. |  |
| `help.hypaV3RecencyWeighting` | cn | K | Matches English in full, including undated-summary distinctions. |  |
| `help.hypaV3RecencyWeighting` | zh-Hant | K | matches English, all origin cases and ordering preserved. |  |
| `help.hypaV3RecencyWeighting` | de | K | Matches English including all conditions and exceptions. |  |
| `help.hypaV3RecencyWeighting` | es | K | Faithful to English, all conditions preserved. |  |
| `help.hypaV3RecencyWeighting` | vi | K | Faithful to the long English text; no consequence lost. |  |
| `help.hypaV3RecentMemoryRatio` | ko | K | Matches English; 최근 메모리 matches the label. |  |
| `help.hypaV3RecentMemoryRatio` | ja | K | Matches English. |  |
| `help.hypaV3RecentMemoryRatio` | cn | K | Matches English; 最近记忆 matches label. |  |
| `help.hypaV3RecentMemoryRatio` | zh-Hant | K | matches English; 近期記憶 consistent with label. |  |
| `help.hypaV3RecentMemoryRatio` | de | K | Matches English; term Gedächtnis is consistent within the HypaV3 help block. |  |
| `help.hypaV3RecentMemoryRatio` | es | K | Matches English; 'memoria reciente' matches label. |  |
| `help.hypaV3RecentMemoryRatio` | vi | K | Matches English; bộ nhớ gần đây is consistent with RecencyWeighting. |  |
| `help.hypaV3SimilarMemoryRatio` | ko | K | Matches English; 유사 메모리 matches the label. |  |
| `help.hypaV3SimilarMemoryRatio` | ja | K | Matches English. |  |
| `help.hypaV3SimilarMemoryRatio` | cn | K | Matches English. |  |
| `help.hypaV3SimilarMemoryRatio` | zh-Hant | K | matches English; terms consistent with label. |  |
| `help.hypaV3SimilarMemoryRatio` | de | K | Matches English, effective. |  |
| `help.hypaV3SimilarMemoryRatio` | es | K | Matches English; 'memoria similar' matches label. |  |
| `help.hypaV3SimilarMemoryRatio` | vi | K | Matches English. |  |
| `help.hypaV3SummarizationMaxConcurrent` | ko | K | Matches English; 수파메모리 and 보조 모델 terms are used consistently elsewhere in ko. |  |
| `help.hypaV3SummarizationMaxConcurrent` | ja | K | Matches English; 補助モデル matches the Auxiliary Model label. |  |
| `help.hypaV3SummarizationMaxConcurrent` | cn | K | Matches English, including Auxiliary Model condition. |  |
| `help.hypaV3SummarizationMaxConcurrent` | zh-Hant | K | matches English including the 輔助模型 condition. |  |
| `help.hypaV3SummarizationMaxConcurrent` | de | K | Matches English; Hilfsmodell matches the submodel label. |  |
| `help.hypaV3SummarizationMaxConcurrent` | es | K | Matches English; Modelo Auxiliar is the option name. |  |
| `help.hypaV3SummarizationMaxConcurrent` | vi | K | Matches English; Mô hình phụ trợ is the established term. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | ko | K | Matches English and the 분당 요약 요청 수 label. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | ja | K | Matches English; 補助モデル consistent. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | cn | K | Matches English, including Auxiliary Model condition. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | zh-Hant | K | matches English including the 輔助模型 condition. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | de | K | Matches English; Hilfsmodell consistent. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | es | K | Matches English. |  |
| `help.hypaV3SummarizationRequestsPerMinute` | vi | K | Matches English and the limit condition. |  |
| `help.hypaV3SummaryChunkSeparator` | ko | A | Drops the English purpose clause 'for similarity search'; restoring it keeps the meaning (dropped detail). | 요약본을 청크 단위로 분리할 때 사용되는 구분자입니다. -> 유사도 검색을 위해 요약본을 청크 단위로 분리할 때 사용되는 구분자입니다. |
| `help.hypaV3SummaryChunkSeparator` | ja | K | Matches English. |  |
| `help.hypaV3SummaryChunkSeparator` | cn | K | Matches English. |  |
| `help.hypaV3SummaryChunkSeparator` | zh-Hant | A | Inconsistent terms: 總結 and 相似性 differ from 摘要 and 相似度 used across this block; trailing 。 kept. | 用於將總結拆分成區塊以進行相似性搜尋的分隔符號。 -> 用於將摘要拆分成區塊以進行相似度搜尋的分隔符號。 |
| `help.hypaV3SummaryChunkSeparator` | de | K | Matches English, effective. |  |
| `help.hypaV3SummaryChunkSeparator` | es | K | Matches English. |  |
| `help.hypaV3SummaryChunkSeparator` | vi | K | Matches English. |  |
| `help.hypaV3UseExperimentalImpl` | ko | A | Untranslated English 'Rate limit'; the labels say 분당 요청 수, so use the local term. | 실험적 하이파메모리 V3으로 전환합니다. Rate limit 설정이 가능해지고 쿼리 방식이 변경됩니다. -> 실험적 하이파메모리 V3으로 전환합니다. 분당 요청 수 제한 설정이 가능해지고 쿼리 방식이 변경됩니다. |
| `help.hypaV3UseExperimentalImpl` | ja | K | Matches English. |  |
| `help.hypaV3UseExperimentalImpl` | cn | K | Matches English. |  |
| `help.hypaV3UseExperimentalImpl` | zh-Hant | K | matches English; adds only 相似度 clarifying the query method. |  |
| `help.hypaV3UseExperimentalImpl` | de | K | Matches English, effective. |  |
| `help.hypaV3UseExperimentalImpl` | es | K | Matches English. |  |
| `help.hypaV3UseExperimentalImpl` | vi | K | Matches English. |  |
| `help.imageCompression` | ko | K | Matches English; both the export-time scope and the animated-image remedy are kept. |  |
| `help.imageCompression` | ja | K | Matches English. |  |
| `help.imageCompression` | cn | A | Typo 压缩略图片 reads as thumbnail compression; should be 压缩图片 per English. | 激活后，在导出角色时会压缩略图片。如果动画图片无法显示，请尝试关闭此选项。 -> 激活后，在导出角色时会压缩图片。如果动画图片无法显示，请尝试关闭此选项。 |
| `help.imageCompression` | zh-Hant | K | matches English including the animated-image remedy. |  |
| `help.imageCompression` | de | K | Matches English; Sie register consistent. |  |
| `help.imageCompression` | es | K | Matches English. |  |
| `help.imageCompression` | vi | K | Matches English including the animated image remedy. |  |
| `help.imggen` | ko | A | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; ko described applying the prompt to {{slot}}. Wording avoids a... | 채팅을 분석한 후 프롬프트를 {{slot}}에 적용합니다. -> 채팅을 분석한 후, 생성된 텍스트가 이미지 프롬프트의 &#96;{{slot}}&#96; 자리에 들어갑니다. |
| `help.imggen` | ja | A | New English says generated text replaces &#96;{{slot}}&#96; in the image prompt; ja still says to apply the prompt. Backticks and token kep... | チャットを分析した後、{{slot}}にプロンプトを適用します。 -> チャットを分析した後、生成されたテキストが画像プロンプト内の &#96;{{slot}}&#96; を置き換えます。 |
| `help.imggen` | cn | A | New English states generated text replaces {{slot}} in the image prompt; cn still says apply the prompt to it. | 分析聊天内容后，将提示套用至 {{slot}}。 -> 分析聊天内容后，生成的文本会替换图像提示词中的 &#96;{{slot}}&#96;。 |
| `help.imggen` | zh-Hant | A | New English says generated text replaces {{slot}} in the image prompt; locale said apply prompt to it. Token kept in backticks. | 分析對話後，將提示詞套用至 {{slot}} -> 分析對話後，產生的文字會取代圖片提示詞中的 &#96;{{slot}}&#96; |
| `help.imggen` | de | A | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; placeholder kept in backticks, term matches imgGenPrompt label. | Wenden Sie nach der Analyse des Chats die Anweisung auf {{slot}} an. -> Nach der Analyse des Chats ersetzt der generierte Text &#96;{{slot}}&#96; in der Bildgenerierungsanweisung. |
| `help.imggen` | es | A | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; current says apply the prompt to {{slot}}. Backticked token ke... | Después de analizar el chat, aplica el prompt a {{slot}}. -> Después de analizar el chat, el texto generado reemplaza &#96;{{slot}}&#96; en el prompt de imagen. |
| `help.imggen` | vi | A | New English: generated text replaces &#96;{{slot}}&#96; in the image prompt; backticks and token kept. | Sau khi phân tích cuộc trò chuyện, áp dụng lời nhắc vào {{slot}}. -> Sau khi phân tích cuộc trò chuyện, văn bản được tạo sẽ thay thế &#96;{{slot}}&#96; trong lời nhắc hình ảnh. |
| `help.irisPrivacy` | ko | K | Identical to settingsShellInputIrisHint; 해요 register matches the Iris block and keeps every data-flow and routing consequence. |  |
| `help.irisPrivacy` | ja | K | Matches English data-flow disclosure; OtherAx and 補助モデル match labels. |  |
| `help.irisPrivacy` | cn | K | Matches English; data flow and OtherAx/Auxiliary fallback preserved, terms match otherAx label. |  |
| `help.irisPrivacy` | zh-Hant | K | privacy disclosure complete: data sent, target model and fallback; matches English and the label string. |  |
| `help.irisPrivacy` | de | K | Matches English and the otherAx label term; every disclosure kept. |  |
| `help.irisPrivacy` | es | K | Matches English; preserves the data-sent disclosure; 'Otros auxiliares' matches the otherAx label. |  |
| `help.irisPrivacy` | vi | A | Inconsistent term for the Auxiliary Model: mô hình phụ vs established Mô hình phụ trợ used in sibling help; privacy meaning unchanged. | Hiện nút Iris trên màn hình trò chuyện mới (xem trước), cho một nhân vật duy nhất. Khi bạn hỏi Iris điều gì đ... -> Hiện nút Iris trên màn hình trò chuyện mới (xem trước), cho một nhân vật duy nhất. Khi bạn hỏi Iris điều gì đ... |
| `help.jailbreak` | ko | A | Mixed-in English fixed to ko labels 탈옥 프롬프트/탈옥 토글; restores dropped 'in character' scope (meaning rule). | jailbreak 프롬프트는 jailbreak 토글이 켜져있을 때 작동되는 프롬프트입니다. -> 탈옥 프롬프트는 캐릭터에서 탈옥 토글이 켜져 있을 때 작동하는 프롬프트입니다. |
| `help.jailbreak` | ja | K | Matches English; terms match jailbreakToggle label. |  |
| `help.jailbreak` | cn | K | Matches English. |  |
| `help.jailbreak` | zh-Hant | K | matches English meaning; 越獄 consistent with label 越獄提示詞. |  |
| `help.jailbreak` | de | K | Matches English; terms match jailbreak label. |  |
| `help.jailbreak` | es | K | Matches English. |  |
| `help.jailbreak` | vi | A | Restores dropped 'in character'; names controls by vi labels Lời nhắc Bẻ khóa and Chuyển đổi Bẻ khóa instead of mixed-in English. | Tùy chọn lời nhắc jailbreak kích hoạt khi nút chuyển đổi jailbreak được bật. -> Tùy chọn Lời nhắc Bẻ khóa được kích hoạt khi Chuyển đổi Bẻ khóa được bật trong nhân vật. |
| `help.jsonSchema` | ko | K | Structure, code blocks, details tag and URL match English; only minor grammar slips in the sample comments, not worth a rewrite. |  |
| `help.jsonSchema` | ja | K | Matches English, code blocks and markup intact. |  |
| `help.jsonSchema` | cn | A | Curly quotes break the TypeScript example and comments; 'one property per line' mistranslated as 同一内联定义. | JSON Schema 将在 AI 模型支持时发送给模型。  然而，由于 JSON Schema 学习难度较高，在 RisuTanium 中，你可以使用 TypeScript 接口的子集来代替 JSON Schema。... -> JSON Schema 将在 AI 模型支持时发送给模型。  然而，由于 JSON Schema 学习难度较高，在 RisuTanium 中，你可以使用 TypeScript 接口的子集来代替 JSON Schema。... |
| `help.jsonSchema` | zh-Hant | K | code blocks, URL, details markup intact and content matches English; 輸出 reads as the model's output but is faithful in intent. |  |
| `help.jsonSchema` | de | A | 'One property per line' is mistranslated as 'must be in one line'; 'listed below' also garbled. Faithfulness to English. | Dies ist ein JSON-Schema, das an das KI-Modell gesendet wird, wenn das KI-Modell JSON-Schema unterstützt.  Da... -> Dies ist ein JSON-Schema, das an das KI-Modell gesendet wird, wenn das KI-Modell JSON-Schema unterstützt.  Da... |
| `help.jsonSchema` | es | A | Untranslated English left in the example's code comments; ko, de, ja, vi translate them. Only the comments change. | Este es un esquema JSON que se enviará al modelo de IA si el modelo admite JSON Schema.  Sin embargo, dado qu... -> Este es un esquema JSON que se enviará al modelo de IA si el modelo admite JSON Schema.  Sin embargo, dado qu... |
| `help.jsonSchema` | vi | A | Wrong term: quotes rendered as parentheses; broken sentence before URL; 'one property per line' inverted by 'nằm trên một dòng', fixed per ... | Đây là JSON Schema sẽ được gửi đến mô hình AI nếu mô hình AI hỗ trợ JSON Schema.  Tuy nhiên, vì JSON Schema k... -> Đây là JSON Schema sẽ được gửi đến mô hình AI nếu mô hình AI hỗ trợ JSON Schema.  Tuy nhiên, vì JSON Schema k... |
| `help.keepSessionAlive` | ko | K | Matches English; **소리로 유지** equals the optViaSound option label; Android notification caveat preserved. |  |
| `help.keepSessionAlive` | ja | K | Matches English; markup and trailing newline intact. |  |
| `help.keepSessionAlive` | cn | K | Matches English; option name 通过声音 matches select label; Android browser note preserved. |  |
| `help.keepSessionAlive` | zh-Hant | A | Inconsistent term: the option label optViaSound is 透過聲音, help said 透過音訊. | 維持分頁活動狀態，避免工作階段因閒置而失效。可能需要重新整理才會生效。  - **透過音訊**：循環播放人耳聽不到的低頻音以維持工作階段。此方式在大多數瀏覽器中相容性最佳，也通常最有效。在 Android 瀏覽器上啟用... -> 維持分頁活動狀態，避免工作階段因閒置而失效。可能需要重新整理才會生效。  - **透過聲音**：循環播放人耳聽不到的低頻音以維持工作階段。此方式在大多數瀏覽器中相容性最佳，也通常最有效。在 Android 瀏覽器上啟用... |
| `help.keepSessionAlive` | de | K | Matches English including Android notification and music pause note. |  |
| `help.keepSessionAlive` | es | K | Matches English; the 'Por Sonido' option name is consistent with the select option. |  |
| `help.keepSessionAlive` | vi | K | Matches English including the Android notification consequence. |  |
| `help.legacyMediaFindings` | ko | K | Matches English and the 레거시 미디어 검색 label. |  |
| `help.legacyMediaFindings` | ja | K | Matches English. |  |
| `help.legacyMediaFindings` | cn | K | Matches English. |  |
| `help.legacyMediaFindings` | zh-Hant | K | matches English; consistent terms. |  |
| `help.legacyMediaFindings` | de | K | Matches English, effective. |  |
| `help.legacyMediaFindings` | es | K | Matches English. |  |
| `help.legacyMediaFindings` | vi | K | Matches English; tài sản is the term used for assets throughout vi. |  |
| `help.legacyTranslation` | ko | K | Matches English; pre/post-processing distinction kept. |  |
| `help.legacyTranslation` | ja | K | Matches English. |  |
| `help.legacyTranslation` | cn | K | Matches English. |  |
| `help.legacyTranslation` | zh-Hant | K | matches English preprocess versus postprocess distinction. |  |
| `help.legacyTranslation` | de | K | Matches English, effective. |  |
| `help.legacyTranslation` | es | K | Matches English. |  |
| `help.legacyTranslation` | vi | K | Matches English. |  |
| `help.localNetworkModeDesc` | ko | K | Markdown, paths, code tokens and constraints all match English. |  |
| `help.localNetworkModeDesc` | ja | K | Matches English; code tokens, markdown and URLs intact. |  |
| `help.localNetworkModeDesc` | cn | K | Matches English; code tokens, paths and markdown intact. |  |
| `help.localNetworkModeDesc` | zh-Hant | K | Visible Advanced row uses shell relabel 區域網路模式 (advancedShellSettingsData), so help's 區域網路模式 matches the control; the edit would break that. |  |
| `help.localNetworkModeDesc` | de | K | Matches English; code tokens, paths and structure preserved. |  |
| `help.localNetworkModeDesc` | es | K | Matches English; technical tokens and markdown preserved. |  |
| `help.localNetworkModeDesc` | vi | K | Faithful to English; markdown, code tokens and paths preserved. |  |
| `help.loreActivationKey` | ko | A | Last sentence is garbled ('쉼표로 구분된 활성화를 구분하세요') and 'its prompt is inserted' is dropped; restore the English meaning. | 활성화 키 중 하나가 컨텍스트에 존재하면 해당 로어가 활성화됩니다. 쉼표로 구분된 활성화를 구분하세요. -> 활성화 키 중 하나가 컨텍스트에 존재하면 해당 로어가 활성화되고 프롬프트가 삽입됩니다. 키는 쉼표로 구분하세요. |
| `help.loreActivationKey` | ja | K | Matches English; 発動キー matches label. |  |
| `help.loreActivationKey` | cn | K | Matches English meaning; comma instruction preserved. |  |
| `help.loreActivationKey` | zh-Hant | K | matches English; 啟用關鍵字 matches label. |  |
| `help.loreActivationKey` | de | A | Trigger-Wort is inconsistent with the label Aktivierungsschlüssel; also 'prompt' rendered as Anweisungs-Kontext. | Wenn eines der Trigger-Wörter im Kontext vorkommt, wird das Lore aktiviert und der entsprechende Anweisungs-K... -> Wenn einer der Aktivierungsschlüssel im Kontext vorkommt, wird das Lore aktiviert und seine Anweisung eingefü... |
| `help.loreActivationKey` | es | K | Matches English; 'Claves de Activación' matches label. |  |
| `help.loreActivationKey` | vi | A | Garbled sentence: the comma-separation instruction attaches to the prompt rather than the keys; English has two separate sentences. | Nếu một trong các khóa kích hoạt tồn tại trong ngữ cảnh, truyền thuyết sẽ được kích hoạt và lời nhắc sẽ xuất ... -> Nếu một trong các khóa kích hoạt xuất hiện trong ngữ cảnh, truyền thuyết sẽ được kích hoạt và lời nhắc của nó... |
| `help.loreName` | ko | K | Matches English; 로어 term consistent with the lore help block. |  |
| `help.loreName` | ja | K | Matches English. |  |
| `help.loreName` | cn | A | Wrong object: 世界书 names the lorebook, but the field names a single lore entry (条目 elsewhere in cn). | 世界书的名称，不影响 AI。 -> 该条目的名称，不影响 AI。 |
| `help.loreName` | zh-Hant | K | matches English meaning; awkward 本身 but not wrong. |  |
| `help.loreName` | de | K | Matches English meaning. |  |
| `help.loreName` | es | K | Matches English. |  |
| `help.loreName` | vi | A | Lowercase sentence starts and misspelled 'Ai' for AI; English has proper sentences and AI. | tên của truyền thuyết. nó không ảnh hưởng đến Ai. -> Tên của truyền thuyết. Nó không ảnh hưởng đến AI. |
| `help.lorePlus` | ko | K | Matches English, including the budget limit and any-memory-engine clause; 해요 register is the recent maintainer-edited style. |  |
| `help.lorePlus` | ja | K | Matches English. |  |
| `help.lorePlus` | cn | K | Matches English; budget and selection distinctions preserved. |  |
| `help.lorePlus` | zh-Hant | K | matches English including leftover budget and any-engine scope. |  |
| `help.lorePlus` | de | R | Register: du ('deiner') inside a help block whose neighbours use Sie. The maintainer approved only the listed du-to-Sie conversions, so the... | proposed (not applied): Fügt jeder gesendeten Nachricht so viele Lore-Buch-Einträge hinzu, wie unten festgelegt. Sie werden aus Eintr... |
| `help.lorePlus` | es | K | Matches English; Libro de Lore term matches the es label. |  |
| `help.lorePlus` | vi | K | Matches English with all conditions; Lorebook term is used in the label family. |  |
| `help.loreSelective` | ko | A | Wrong term for UI object: the checkbox (language.selective) reads 멀티플 키; 토글되면 is unclear, 켜져 있으면 matches 'is on'. | 선택 모드가 토글되면 활성화 키와 보조 키 모두 일치해야 로어가 활성화됩니다. -> 멀티플 키가 켜져 있으면 활성화 키와 보조 키 모두 일치해야 로어가 활성화됩니다. |
| `help.loreSelective` | ja | K | Matches English; セカンダリキー and 選択式 match labels. |  |
| `help.loreSelective` | cn | A | Traditional character 詞 in Simplified text (次要关键詞); wrong script. | 激活选择性模式后，需同时匹配关键词与次要关键詞，方可激活该条目。 -> 激活选择性模式后，需同时匹配关键词与次要关键词，方可激活该条目。 |
| `help.loreSelective` | zh-Hant | K | matches English; 啟用關鍵字 and 次要關鍵字 match labels. |  |
| `help.loreSelective` | de | A | Typo 'auch auch'; terms Trigger-Wort/Co-Trigger-Wort inconsistent with labels Aktivierungsschlüssel/Sekundärschlüssel. | Wenn der selektive Modus aktiviert ist, müssen sowohl Trigger-Wort als auch auch das Co-Trigger-Wort übereins... -> Wenn der selektive Modus aktiviert ist, müssen sowohl der Aktivierungsschlüssel als auch der Sekundärschlüsse... |
| `help.loreSelective` | es | K | Matches English. |  |
| `help.loreSelective` | vi | K | Matches English; Khóa kích hoạt and Khóa phụ match the entry labels. |  |
| `help.lorebook` | ko | A | New English adds 'normally'; ko was also garbled (missing subject, '어디에 있을 때'). Fixed against new English. |  AI를 위해 사용자가 만든 사전입니다. AI는 컨텍스트에서 활성화 키가 어디에 있을 때만 이를 인식합니다. -> 로어북은 사용자가 AI를 위해 만든 사전입니다. AI는 일반적으로 컨텍스트에 활성화 키가 나타날 때만 해당 항목을 인식합니다. |
| `help.lorebook` | ja | A | Adopts fidelity revision: adds 通常 for 'normally' and restores entry subject; 発動キー matches the ja label. | ロアブックはユーザー作成のAI向け辞書です。コンテキスト内に発動キーが存在する場合にのみAIに参照されます。 -> ロアブックはユーザー作成のAI向け辞書です。通常、AIは、コンテキスト内にいずれかの発動キーが存在する場合にのみ、その項目を参照します。 |
| `help.lorebook` | cn | A | New English adds 'normally' and speaks of entries; cn states an absolute and refers to 'it'. | 世界书（Lorebook）是由用户创建的 AI 辞典，只有当上下文中包含关键词时 AI 才能看到它。 -> 世界书（Lorebook）是由用户创建的 AI 辞典，通常只有当上下文中出现某条目的激活关键词时，AI 才能看到该条目。 |
| `help.lorebook` | zh-Hant | A | New English adds 'normally' to soften the only-when claim; locale lacked the qualifier. | Lorebook 是由使用者建立的條目資料庫。當上下文符合條目的啟用條件時，該條目的內容才會加入送給模型的提示詞 -> Lorebook 是由使用者建立的條目資料庫。當上下文符合條目的啟用條件時，該條目的內容通常才會加入送給模型的提示詞 |
| `help.lorebook` | de | A | New English adds 'normally' and refers to an entry; German softened to match, existing Trigger-Wort term kept. | Ein Lore-Buch ist ein vom Benutzer erstelltes Wörterbuch für die KI. Die KI sieht es nur, wenn ein entspreche... -> Ein Lore-Buch ist ein vom Benutzer erstelltes Wörterbuch für die KI. Die KI sieht einen Eintrag normalerweise... |
| `help.lorebook` | es | A | Adopts fidelity revision: adds 'Normalmente' and restores entry subject; 'claves de activación' matches the es label. | El Libro de Lore es un diccionario creado por el usuario para la IA. La IA solo lo ve cuando hay una clave de... -> El Libro de Lore es un diccionario creado por el usuario para la IA. Normalmente, la IA solo ve una entrada c... |
| `help.lorebook` | vi | A | New English adds 'normally'; current text is also ungrammatical ('ở đâu'). | Lorebook là một từ điển do người dùng tạo ra cho AI. AI chỉ nhìn thấy nó khi khóa kích hoạt ở đâu trong ngữ c... -> Lorebook là một từ điển do người dùng tạo ra cho AI. AI thường chỉ nhìn thấy một mục khi một trong các khóa k... |
| `help.loreorder` | ko | A | '잘리지 않습니다' overclaims against English 'less likely to be cut'; also use the label term 배치 순서. | 순서가 높을수록 모델에 더 많은 영향을 미치며, 활성화된 로어가 많을 때 잘리지 않습니다. -> 배치 순서가 높을수록 모델에 더 많은 영향을 미치며, 활성화된 로어가 많을 때 잘릴 가능성이 낮아집니다. |
| `help.loreorder` | ja | K | Matches English. |  |
| `help.loreorder` | cn | K | Matches English. |  |
| `help.loreorder` | zh-Hant | K | matches English; 插入順序 matches label. |  |
| `help.loreorder` | de | A | Mistranslation: 'less likely to be cut' became 'weniger stark beeinträchtigt'; Insert-Reihenfolge differs from label Einfügereihenfolge. | Wenn die Insert-Reihenfolge höher ist, wirkt sie sich stärker auf das Modell aus und wird weniger stark beein... -> Wenn die Einfügereihenfolge höher ist, wirkt sich das Lore stärker auf das Modell aus und wird seltener abges... |
| `help.loreorder` | es | K | Matches English; 'Orden de Inserción' matches label. |  |
| `help.loreorder` | vi | A | Garbled word order ('chèn Thứ tự') does not match the label Thứ tự chèn; second clause is ungrammatical. | Nếu chèn Thứ tự cao hơn, nó sẽ ảnh hưởng đến mô hình nhiều hơn và nó sẽ ít bị cắt hơn khi truyền thuyết được ... -> Nếu Thứ tự chèn cao hơn, truyền thuyết sẽ ảnh hưởng đến mô hình nhiều hơn và ít bị cắt hơn khi có nhiều truyề... |
| `help.lowLevelAccess` | ko | K | Keeps both capabilities and the full-force advice not to enable unless needed. |  |
| `help.lowLevelAccess` | ja | K | Matches English warning with full force. |  |
| `help.lowLevelAccess` | cn | K | Matches English; warning and its force preserved. |  |
| `help.lowLevelAccess` | zh-Hant | K | risk warning kept in full force; narrows triggers to Trigger V2 or Lua, unverified here but not contradicting English. |  |
| `help.lowLevelAccess` | de | K | Matches English warning in full force, Sie register. |  |
| `help.lowLevelAccess` | es | K | Matches English; warning force preserved. |  |
| `help.lowLevelAccess` | vi | K | Matches English, warning force preserved. |  |
| `help.mainprompt` | ko | K | Matches English meaning and the 메인 프롬프트 label. |  |
| `help.mainprompt` | ja | K | Matches English. |  |
| `help.mainprompt` | cn | K | Matches English. |  |
| `help.mainprompt` | zh-Hant | K | matches English; 主要提示詞 consistent. |  |
| `help.mainprompt` | de | A | Hauptanstoß is inconsistent with the label Haupt-Anweisung used for the same control. | Die Option für den Hauptanstoß legt das Standardverhalten des Modells fest -> Die Option für die Haupt-Anweisung legt das Standardverhalten des Modells fest |
| `help.mainprompt` | es | K | Matches English. |  |
| `help.mainprompt` | vi | K | Matches English; lời nhắc and mô hình are correct. |  |
| `help.model` | ko | K | Short, matches English meaning for the Model label. |  |
| `help.model` | ja | K | Matches English. |  |
| `help.model` | cn | K | Matches English; 主控模型 is unusual but understandable, taste only. |  |
| `help.model` | zh-Hant | K | matches English meaning. |  |
| `help.model` | de | K | Conveys the English meaning concisely, label term Modell consistent. |  |
| `help.model` | es | K | Matches English. |  |
| `help.model` | vi | K | Matches English; mô hình used correctly. |  |
| `help.moduleIntergration` | ko | K | Matches English, with the example string intact; 모듈 통합 matches the accordion label. |  |
| `help.moduleIntergration` | ja | A | Inconsistent term: ja label and accordion name are モジュール統合, but the help says モジュール連携. | モジュール連携セクションにモジュールのネームスペースを入力することで、モジュールを有効化できます。複数のモジュールを有効化したい場合は、カンマで区切ることができます（例: &#96;module1,module2,mo... -> モジュール統合セクションにモジュールのネームスペースを入力することで、モジュールを有効化できます。複数のモジュールを有効化したい場合は、カンマで区切ることができます（例: &#96;module1,module2,mo... |
| `help.moduleIntergration` | cn | A | Last sentence mistranslates preset as 默认敏捷, making it meaningless; cn uses 预设. | 可在模块集成区域中输入模块的命名空间（Namespace）来激活模块。若要激活多个模块，可用逗号分隔，例如：&#96;module1,module2,module3&#96;。此功能便于高级用户通过默认敏捷运用模块。 -> 可在模块集成区域中输入模块的命名空间（Namespace）来激活模块。若要激活多个模块，可用逗号分隔，例如：&#96;module1,module2,module3&#96;。此功能适用于希望按预设变化使用模块的高级用... |
| `help.moduleIntergration` | zh-Hant | K | matches English including comma example; 預設集 is the local preset term. |  |
| `help.moduleIntergration` | de | K | Matches English, module namespace example preserved, Sie register. |  |
| `help.moduleIntergration` | es | K | Matches English; example module names localized but harmless. |  |
| `help.moduleIntergration` | vi | K | Matches English; cài đặt trước is the vi term for preset. |  |
| `help.msgSound` | ko | A | Spelling and spacing errors: 메세지 should be 메시지 (used elsewhere in ko), 받았을때 should be 받았을 때. *띵* markdown kept. | 메세지를 받았을때 *띵* 소리가 납니다. -> 메시지를 받았을 때 *띵* 소리가 납니다. |
| `help.msgSound` | ja | K | Matches English; italic markdown preserved. |  |
| `help.msgSound` | cn | K | Matches English; *叮* italics markdown preserved. |  |
| `help.msgSound` | zh-Hant | K | matches English; the 叮 sound is conveyed. |  |
| `help.msgSound` | de | K | Matches English meaning; dropping the *ding* detail loses no consequence. |  |
| `help.msgSound` | es | K | Matches English; *ding* markdown preserved. |  |
| `help.msgSound` | vi | K | Matches English; *ding* markdown preserved. |  |
| `help.namespace` | ko | K | Matches English, register consistent, no unguaranteed claim. |  |
| `help.namespace` | ja | K | Matches English; polite register consistent with surrounding help strings. |  |
| `help.namespace` | cn | A | Meaning error: 'presets' rendered as 默认 (default); cn uses 预设 for presets (e.g. 预设链). | 命名空间（Namespace）是模块的唯一标识符，用于防止模块冲突，并与默认和其他模块等进行交互。若不确定如何填写，建议留空。 -> 命名空间（Namespace）是模块的唯一标识符，用于防止模块冲突，并与预设和其他模块等进行交互。若不确定如何填写，建议留空。 |
| `help.namespace` | zh-Hant | K | Matches English; term Namespace kept; missing final stop matches neighbouring zh-Hant help strings. |  |
| `help.namespace` | de | K | Matches English; Sie register and terms consistent; no unguaranteed claim. |  |
| `help.namespace` | es | K | Matches English, tú register consistent, Namespace kept as technical term. |  |
| `help.namespace` | vi | K | Matches English; terms mô-đun and cài đặt trước consistent with moduleIntergration. |  |
| `help.nickname` | ko | K | Conveys English meaning with tokens intact; understandable as is. |  |
| `help.nickname` | ja | K | Accurate to English meaning; no unguaranteed claim. |  |
| `help.nickname` | cn | K | Matches English, tokens intact. |  |
| `help.nickname` | zh-Hant | K | Matches English; {{char}} and <char> tokens intact. |  |
| `help.nickname` | de | K | Matches English, tokens {{char}} and <char> intact. |  |
| `help.nickname` | es | A | Conditional 'se utilizaría' hedges English's plain statement that the nickname is used; meaning mismatch. | El apodo se utilizaría en {{char}} o <char> en el chat en lugar del nombre del personaje si está configurado. -> Si está configurado, el apodo se usa en {{char}} o <char> en el chat en lugar del nombre del personaje. |
| `help.nickname` | vi | K | Matches English and keeps {{char}} and <char> exactly. |  |
| `help.openAIFlexProcessing` | ko | K | Matches English, scope limit to official Chat Completions kept. |  |
| `help.openAIFlexProcessing` | ja | K | Matches English, API names kept. |  |
| `help.openAIFlexProcessing` | cn | K | Matches English, no unguaranteed claim added. |  |
| `help.openAIFlexProcessing` | zh-Hant | K | Matches English meaning including official Chat Completions scope; no added claim. |  |
| `help.openAIFlexProcessing` | de | K | Faithful to English including official Chat Completions limit. |  |
| `help.openAIFlexProcessing` | es | K | Matches English, no unguaranteed claim, API names preserved. |  |
| `help.openAIFlexProcessing` | vi | K | Matches English, no added claim; official-only scope preserved. |  |
| `help.openRouterProviderIgnore` | ko | K | Matches English including failure consequence and URL. |  |
| `help.openRouterProviderIgnore` | ja | K | Matches English, URL intact. |  |
| `help.openRouterProviderIgnore` | cn | K | Matches English, URL intact. |  |
| `help.openRouterProviderIgnore` | zh-Hant | K | Matches English, URL intact. |  |
| `help.openRouterProviderIgnore` | de | K | Faithful; URL intact, consequence (request fails) kept. |  |
| `help.openRouterProviderIgnore` | es | K | Meaning matches English including failure consequence; comma splice is taste only. |  |
| `help.openRouterProviderIgnore` | vi | K | Meaning matches English, URL intact; comma splice is taste only. |  |
| `help.openRouterProviderOnly` | ko | K | Matches English including failure consequence and URL. |  |
| `help.openRouterProviderOnly` | ja | K | Matches English, URL intact. |  |
| `help.openRouterProviderOnly` | cn | K | Matches English, URL intact. |  |
| `help.openRouterProviderOnly` | zh-Hant | K | Matches English, URL intact. |  |
| `help.openRouterProviderOnly` | de | K | Faithful; failure consequence and URL intact. |  |
| `help.openRouterProviderOnly` | es | A | 'si todos ... no están disponibles' is ambiguous (not all vs none); English says none is available. | Solo usar los proveedores en esta lista, si todos los proveedores no están disponibles, la solicitud fallará.... -> Usar solo los proveedores de esta lista. Si ninguno está disponible, la solicitud fallará. Ver detalles en ht... |
| `help.openRouterProviderOnly` | vi | K | Meaning and failure consequence match English, URL intact. |  |
| `help.openRouterProviderOrder` | ko | K | Matches English fallback order and URL. |  |
| `help.openRouterProviderOrder` | ja | K | Matches English, URL intact. |  |
| `help.openRouterProviderOrder` | cn | K | Matches English, URL intact. |  |
| `help.openRouterProviderOrder` | zh-Hant | K | Matches English, URL intact. |  |
| `help.openRouterProviderOrder` | de | K | Faithful; fallback order and URL intact. |  |
| `help.openRouterProviderOrder` | es | K | Matches English meaning, order and fallback preserved, URL intact. |  |
| `help.openRouterProviderOrder` | vi | K | Order and fallback behavior match English, URL intact. |  |
| `help.personality` | ko | A | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. | 캐릭터의 성격에 대한 간단한 설명입니다. **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 설명하십시오.** -> 캐릭터의 성격에 대한 간단한 설명입니다.  **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 작성하세요.** |
| `help.personality` | ja | K | Matches English, markdown and newlines preserved. |  |
| `help.personality` | cn | K | Matches English, markdown and newlines intact; 性格 matches cn term. |  |
| `help.personality` | zh-Hant | K | Matches English; markdown bold and newlines preserved. |  |
| `help.personality` | de | K | Matches English, markdown and newlines intact, Sie register. |  |
| `help.personality` | es | K | Matches English, markdown preserved, register consistent. |  |
| `help.personality` | vi | K | Matches English, markdown bold and blank line preserved. |  |
| `help.presensePenalty` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | de | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | es | D | no call site (MC-5632), reported not edited |  |
| `help.presensePenalty` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.presetChain` | ko | K | Matches English meaning, example and register. |  |
| `help.presetChain` | ja | K | Matches English, example preserved. |  |
| `help.presetChain` | cn | A | Meaning error: cn says user's message is in the preset list; English says a random preset from the list is applied per send. | 如果不为空，每次用户在此输入框预设列表中的消息时，预设将会更改并随机应用。预设列表应以逗号分隔，例如 &#96;preset1,preset2&#96;。 -> 如果不为空，每次发送消息时，都会从此输入框的预设列表中随机选取一个预设并应用。预设列表应以逗号分隔，例如 &#96;preset1,preset2&#96;。 |
| `help.presetChain` | zh-Hant | K | Matches English; random selection and comma example intact. |  |
| `help.presetChain` | de | A | Meaning drift: German says message is sent 'in the preset list'; English picks a random preset from the list per send. | Wenn es nicht leer ist, wird die Voreinstellung geändert und jedes Mal zufällig angewendet, wenn der Benutzer... -> Wenn nicht leer, wird bei jedem Senden einer Nachricht zufällig eine Voreinstellung aus der Liste in diesem F... |
| `help.presetChain` | es | A | Garbled: 'envíe un mensaje en la lista de presets' misplaces the list; English picks a random preset from the list. | Si no está en blanco, el preset cambiará y se aplicará aleatoriamente cada vez que el usuario envíe un mensaj... -> Si no está en blanco, el preset cambia a uno aleatorio de la lista de este campo cada vez que envías un mensa... |
| `help.presetChain` | vi | A | Mistranslation: 'trong danh sách' attaches to sending a message, not the random pick; rewrite to match English meaning. | Nếu không trống, cài đặt trước sẽ được thay đổi và áp dụng ngẫu nhiên mỗi khi người dùng gửi tin nhắn trong d... -> Nếu không trống, cài đặt trước sẽ được đổi sang một cài đặt trước ngẫu nhiên trong danh sách ở ô nhập này mỗi... |
| `help.promptInfoInsideChatDesc` | ko | A | New English makes prompt text conditional on the separate option; uses its ko label 채팅에 프롬프트 텍스트 정보 추가하기. | 활성화되면 채팅 메타데이터에 프롬프트 프리셋 정보를 저장합니다. 저장되는 정보는 프롬프트 프리셋 이름과 활성화된 토글, 그리고 프롬프트 텍스트입니다. 약간의 처리 시간과 용량을 차지할 수 있습니다. -> 활성화되면 채팅 메타데이터에 프롬프트 프리셋 정보를 저장합니다. 저장되는 정보는 프롬프트 프리셋 이름과 활성화된 토글이며, '채팅에 프롬프트 텍스트 정보 추가하기'도 활성화한 경우 프롬프트 텍스트... |
| `help.promptInfoInsideChatDesc` | ja | A | New English makes prompt text conditional on 'Add prompt text to chat'; ja lists it unconditionally. Uses the ja label 「チャットにプロンプトテキストを追加」. | 有効にすると、チャットのメタデータにプロンプトプリセット情報を保存します。保存されるデータには、プリセット名、有効なトグル、プロンプトのテキストが含まれます。これにより、処理時間とストレージ使用量がわずかに増加する場合... -> 有効にすると、チャットのメタデータにプロンプトプリセット情報を保存します。保存されるデータには、プリセット名と有効なトグルが含まれ、「チャットにプロンプトテキストを追加」も有効な場合はプロンプトのテキストも含まれます。... |
| `help.promptInfoInsideChatDesc` | cn | A | New English makes prompt text conditional on the prompt-text option; label quoted matches cn promptTextInfoInsideChat. | 启用后，这会将提示预设信息存储在聊天元数据中。存储的数据包括预设名称、活动切换和提示文本。这可能会略微增加处理时间和存储使用量。 -> 启用后，这会将提示预设信息存储在聊天元数据中。存储的数据包括预设名称和活动切换；如果同时启用“添加提示文本到聊天”，还包括提示文本。这可能会略微增加处理时间和存储使用量。 |
| `help.promptInfoInsideChatDesc` | zh-Hant | A | New English makes prompt text conditional on the separate option; label quoted matches zh-Hant promptTextInfoInsideChat. | 啟用後會將提示詞預設集資訊存入對話中繼資料，包括預設集名稱、啟用中的開關與提示詞文字。可能略微增加處理時間與儲存空間用量 -> 啟用後會將提示詞預設集資訊存入對話中繼資料，包括預設集名稱與啟用中的開關；若同時啟用「將提示詞文字儲存至對話」，也會包含提示詞文字。可能略微增加處理時間與儲存空間用量 |
| `help.promptInfoInsideChatDesc` | de | A | New English makes prompt text conditional on the second option; label quoted exactly as de promptTextInfoInsideChat. | Wenn aktiviert, werden Informationen zur Anweisungsvoreinstellung in den Chat-Metadaten gespeichert. Die gesp... -> Wenn aktiviert, werden Informationen zur Anweisungsvoreinstellung in den Chat-Metadaten gespeichert. Die gesp... |
| `help.promptInfoInsideChatDesc` | es | A | New English makes prompt text conditional on the second option; uses es label 'Agregar Texto de Prompt al Chat' (es.ts:4494). | Cuando está habilitado, almacena información del preset de prompt en los metadatos del chat. Los datos almace... -> Cuando está habilitado, almacena información del preset de prompt en los metadatos del chat. Los datos almace... |
| `help.promptInfoInsideChatDesc` | vi | A | New English makes prompt text conditional on the 'Add prompt text to chat' option; use vi label 'Thêm văn bản lời nhắc vào trò chuyện'. | Khi được bật, tính năng này lưu trữ thông tin cài đặt trước lời nhắc trong siêu dữ liệu trò chuyện. Dữ liệu đ... -> Khi được bật, tính năng này lưu trữ thông tin cài đặt trước lời nhắc trong siêu dữ liệu trò chuyện. Dữ liệu đ... |
| `help.reSummarizationPrompt` | ko | K | Matches English, fallback to default kept. |  |
| `help.reSummarizationPrompt` | ja | K | Matches English. |  |
| `help.reSummarizationPrompt` | cn | K | 总结 is the cn term for the summary items in the bulk-edit modal (重新总结); change would mismatch it. Taste-only. |  |
| `help.reSummarizationPrompt` | zh-Hant | K | Matches English including blank-uses-default. |  |
| `help.reSummarizationPrompt` | de | K | Matches English; terms consistent (Anweisung, Sammelbearbeitung). |  |
| `help.reSummarizationPrompt` | es | K | Matches English, terms consistent with summarization prompt. |  |
| `help.reSummarizationPrompt` | vi | K | Matches English; lời nhắc and chỉnh sửa hàng loạt consistent. |  |
| `help.realmDirectOpen` | ko | K | Matches English, effective. |  |
| `help.realmDirectOpen` | ja | K | Matches English. |  |
| `help.realmDirectOpen` | cn | K | Matches English. |  |
| `help.realmDirectOpen` | zh-Hant | K | Matches English; term RisuRealm kept. |  |
| `help.realmDirectOpen` | de | K | Matches English. |  |
| `help.realmDirectOpen` | es | K | Matches English, no added claim. |  |
| `help.realmDirectOpen` | vi | K | Matches English, no unguaranteed claim. |  |
| `help.replaceGlobalNote` | ko | K | Matches English, effective. |  |
| `help.replaceGlobalNote` | ja | K | Matches English; no added claim. |  |
| `help.replaceGlobalNote` | cn | K | Matches English; wording acceptable. |  |
| `help.replaceGlobalNote` | zh-Hant | K | Matches English; term 全域備註 consistent. |  |
| `help.replaceGlobalNote` | de | K | Matches English; missing final period is minor taste. |  |
| `help.replaceGlobalNote` | es | K | Matches English; omission of {{original}} is English-side and not misleading. |  |
| `help.replaceGlobalNote` | vi | K | Matches English meaning; wording slightly stiff but effective. |  |
| `help.requestretrys` | ko | K | Matches English meaning, polite register consistent. |  |
| `help.requestretrys` | ja | K | Matches English. |  |
| `help.requestretrys` | cn | K | Matches English. |  |
| `help.requestretrys` | zh-Hant | K | Matches English, short and effective. |  |
| `help.requestretrys` | de | K | Matches English meaning. |  |
| `help.requestretrys` | es | K | Matches English, effective. |  |
| `help.requestretrys` | vi | K | Matches English; clear. |  |
| `help.scenario` | ko | A | Restores paragraph break before the bold markdown and fixes register: 하세요 matches neighbours, 설명에 설명 repetition removed. | 캐릭터의 시나리오에 대한 간단한 설명입니다. **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 설명하십시오.** -> 캐릭터의 시나리오에 대한 간단한 설명입니다.  **이 옵션을 사용하는 것은 권장되지 않습니다. 대신 캐릭터 설명에 작성하세요.** |
| `help.scenario` | ja | K | Matches English, markdown preserved. |  |
| `help.scenario` | cn | K | Matches English; 情境 vs cn token 场景 is a taste difference, not an error. |  |
| `help.scenario` | zh-Hant | K | Matches English; markdown preserved. |  |
| `help.scenario` | de | K | Matches English, markdown and newlines intact. |  |
| `help.scenario` | es | K | Matches English, markdown preserved. |  |
| `help.scenario` | vi | K | Matches English, markdown preserved. |  |
| `help.sdProvider` | ko | K | Matches English; redundant with adjacent label but that is an English issue, no replacement invented. |  |
| `help.sdProvider` | ja | K | Matches English; English nearly repeats the adjacent label, so redundancy is flagged for the integrator. |  |
| `help.sdProvider` | cn | K | Matches English; cn uses 提供者 for provider label too. English nearly repeats the label. |  |
| `help.sdProvider` | zh-Hant | K | Matches English; English nearly repeats the adjacent label (redundant in context), flagged not rewritten. |  |
| `help.sdProvider` | de | K | Matches English; text nearly repeats the adjacent label, flagged not rewritten. |  |
| `help.sdProvider` | es | K | Matches English; redundancy with adjacent label is an English-source matter, no replacement invented. |  |
| `help.sdProvider` | vi | A | Sentence starts in lowercase, inconsistent with every other help string; capitalize and drop redundant 'để'. | nhà cung cấp để tạo hình ảnh. -> Nhà cung cấp tạo hình ảnh. |
| `help.settingsCloseButtonSize` | ko | K | Matches English including default value 24. |  |
| `help.settingsCloseButtonSize` | ja | K | Matches English including default 24. |  |
| `help.settingsCloseButtonSize` | cn | K | Matches English. |  |
| `help.settingsCloseButtonSize` | zh-Hant | K | Matches English including default 24. |  |
| `help.settingsCloseButtonSize` | de | K | Matches English, default 24 kept. |  |
| `help.settingsCloseButtonSize` | es | K | Matches English, default 24 preserved. |  |
| `help.settingsCloseButtonSize` | vi | K | Matches English including default 24. |  |
| `help.showTypingEffect` | ko | A | English changed: reuse exact ko help.dynamicMemory sentence; old text claimed an indicator that is never shown. | 활성화하면 어시스턴트가 응답을 생성하는 동안 타이핑 표시기가 표시됩니다. -> 이 설정은 프리셋과 함께 저장되지만 이 앱에서는 아무 효과가 없습니다. |
| `help.showTypingEffect` | ja | A | English changed; identical to ja help.dynamicMemory sentence (ja.ts:1599). | 有効にすると、アシスタントが応答を生成している間にタイピングインジケーターが表示されます。 -> この設定はプリセットとともに保存されますが、このアプリでは効果がありません。 |
| `help.showTypingEffect` | cn | A | English changed: setting has no effect; sentence identical to cn help.dynamicMemory. | 启用后，将在助手生成响应时显示打字指示器。 -> 此设置会随预设一起保存，但在本应用中不起作用。 |
| `help.showTypingEffect` | zh-Hant | A | English changed: reuse exact help.dynamicMemory sentence of zh-Hant, as digest instructs. | 啟用後，AI 產生回應期間會顯示「正在輸入」指示器 -> 此設定會隨預設集儲存，但在本應用程式中不會產生任何作用 |
| `help.showTypingEffect` | de | A | English changed to the no-effect sentence; reuses exact de help.dynamicMemory text. | Wenn aktiviert, wird während der Generierung einer Antwort durch den Assistenten eine Tippanzeige angezeigt. -> Diese Einstellung wird mit der Voreinstellung gespeichert, hat in dieser App aber keine Wirkung. |
| `help.showTypingEffect` | es | A | English changed: flag is stored only; use the identical sentence of es help.dynamicMemory. | Cuando está habilitado, mostrará un indicador de escritura mientras el asistente está generando una respuesta. -> Este ajuste se guarda con el preset, pero no tiene efecto en esta aplicación. |
| `help.showTypingEffect` | vi | A | English changed: identical sentence to vi help.dynamicMemory. | Khi được bật, nó sẽ hiển thị chỉ báo đang nhập trong khi trợ lý đang tạo phản hồi. -> Cài đặt này được lưu cùng với preset nhưng không có tác dụng trong ứng dụng này. |
| `help.showUnrecommended` | ko | K | Matches English warning and force. |  |
| `help.showUnrecommended` | ja | K | 非推奨 covers both unrecommended and deprecated; warning force retained. |  |
| `help.showUnrecommended` | cn | K | Matches English, warning force kept. |  |
| `help.showUnrecommended` | zh-Hant | K | Matches English warning; bold emphasis equals the capitalized NOT RECOMMENDED. |  |
| `help.showUnrecommended` | de | K | Matches English including emphasis on not recommended. |  |
| `help.showUnrecommended` | es | K | Matches English including NOT RECOMMENDED emphasis. |  |
| `help.showUnrecommended` | vi | K | Matches English warning and force. |  |
| `help.streamingDisplayOptimizationMode` | ko | A | Objective Korean spacing error (않은 대로); mode names already match labels, nothing else changes. | 정규식 스크립트처럼 후처리가 많은 상태에서 긴 응답을 스트리밍으로 받을 때 화면 버벅임을 줄입니다. 모바일 기기나 로우엔드 장비에서 유용할 수 있습니다.  끄기는 일반 동작을 유지하지만, 매 토큰... -> 정규식 스크립트처럼 후처리가 많은 상태에서 긴 응답을 스트리밍으로 받을 때 화면 버벅임을 줄입니다. 모바일 기기나 로우엔드 장비에서 유용할 수 있습니다.  끄기는 일반 동작을 유지하지만, 매 토큰... |
| `help.streamingDisplayOptimizationMode` | ja | A | Wrong term for UI object: help says 「強力」 but segmented label is 「強」 (ja.ts, line 2459 at the base). | 正規表現スクリプトなどの負荷の高い後処理を伴う長文の応答がストリーミングされる際に、表示のラグを軽減します。モバイル端末や低スペック端末で効果的です。  「オフ」は通常の動作を維持しますが、すべてのトークンに対して後処... -> 正規表現スクリプトなどの負荷の高い後処理を伴う長文の応答がストリーミングされる際に、表示のラグを軽減します。モバイル端末や低スペック端末で効果的です。  「オフ」は通常の動作を維持しますが、すべてのトークンに対して後処... |
| `help.streamingDisplayOptimizationMode` | cn | K | Matches English; option names 关闭/均衡/强 match segmented labels. |  |
| `help.streamingDisplayOptimizationMode` | zh-Hant | K | Matches English for Off, Balanced, Strong, 0.125 s and experimental note. |  |
| `help.streamingDisplayOptimizationMode` | de | A | Mixed-in ASCII transliterations (ae/ue/oe) instead of umlauts and sharp s; wrong spelling. Option names match labels Aus/Ausgewogen/Stark. | Verringert Anzeigeruckeln, wenn lange Antworten mit viel Nachbearbeitung gestreamt werden, zum Beispiel durch... -> Verringert Anzeigeruckeln, wenn lange Antworten mit viel Nachbearbeitung gestreamt werden, zum Beispiel durch... |
| `help.streamingDisplayOptimizationMode` | es | K | Matches English; option names Desactivado/Equilibrado/Fuerte match the segmented labels in es.ts. |  |
| `help.streamingDisplayOptimizationMode` | vi | K | Matches English; option names Tắt, Cân bằng, Mạnh consistent with the control, 0,125 correct decimal for vi. |  |
| `help.strictJsonSchema` | ko | K | Matches English, no unguaranteed claim. |  |
| `help.strictJsonSchema` | ja | K | Matches English. |  |
| `help.strictJsonSchema` | cn | K | Matches English. |  |
| `help.strictJsonSchema` | zh-Hant | K | Matches English; no unguaranteed claim added. |  |
| `help.strictJsonSchema` | de | K | Matches English; enabled/disabled distinction kept. |  |
| `help.strictJsonSchema` | es | K | Matches English, no unguaranteed claim. |  |
| `help.strictJsonSchema` | vi | K | Matches English meaning and caveat. |  |
| `help.submodel` | ko | A | Missing space before 등 is a spelling defect; meaning unchanged and English recommendation preserved. | 보조 모델은 감정 이미지, 자동 제안등을 분석하는 데 사용되는 모델입니다. gpt3.5가 권장됩니다. -> 보조 모델은 감정 이미지, 자동 제안 등을 분석하는 데 사용되는 모델입니다. gpt3.5가 권장됩니다. |
| `help.submodel` | ja | K | Matches English and 補助モデル matches optAxModel label; English dated gpt3.5 advice flagged. |  |
| `help.submodel` | cn | K | Faithful to English; 辅助模型 matches label. |  |
| `help.submodel` | zh-Hant | K | Omitting dated gpt3.5 advice avoids an unverifiable claim; 等功能 covers similar tasks. English defect noted, pair does not depend on it. |  |
| `help.submodel` | de | A | Adds unsupported purpose clause with typo 'um die die'; says 'Emotionen' instead of emotion images; drops 'similar tasks'. Label is Hilfsmo... | Ein Hilfsmodell ist ein Modell, das zur Analyse von Emotionen und automatischen Vorschlägen usw. verwendet wi... -> Das Hilfsmodell wird zur Analyse von Emotionsbildern, für automatische Vorschläge und ähnliche Aufgaben verwe... |
| `help.submodel` | es | K | Matches English including recommendation; dated advice is an English-source issue. |  |
| `help.submodel` | vi | K | Matches English; mô hình phụ trợ matches label at vi.ts:2227. English dated advice reported separately. |  |
| `help.summarizationPrompt` | ko | K | Matches English, {{slot}} intact. |  |
| `help.summarizationPrompt` | ja | K | Matches English, {{slot}} preserved. |  |
| `help.summarizationPrompt` | cn | K | Matches English, {{slot}} intact; shortened 默认提示 is taste only. |  |
| `help.summarizationPrompt` | zh-Hant | K | Matches English; {{slot}} intact. |  |
| `help.summarizationPrompt` | de | K | Matches English; {{slot}} intact. |  |
| `help.summarizationPrompt` | es | K | Matches English, {{slot}} preserved. |  |
| `help.summarizationPrompt` | vi | K | Matches English; {{slot}} preserved. |  |
| `help.systemContentReplacement` | ko | K | Matches English, first-occurrence limit and token kept. |  |
| `help.systemContentReplacement` | ja | K | Matches English, token and first-occurrence limit preserved. |  |
| `help.systemContentReplacement` | cn | K | Matches English, token and first-occurrence limit kept. |  |
| `help.systemContentReplacement` | zh-Hant | A | Drops English limit; request.ts:567 string replace swaps only the first {{slot}}, so a later one stays literal. | 模型不支援 system 身分時，會先用此格式改寫原本 system 訊息的內容，再以「system 身分替代值」指定的身分送出；&#96;{{slot}}&#96; 代表原始內容 -> 模型不支援 system 身分時，會先用此格式改寫原本 system 訊息的內容，再以「system 身分替代值」指定的身分送出；&#96;{{slot}}&#96; 代表原始內容（僅取代第一次出現的位置） |
| `help.systemContentReplacement` | de | K | Matches English; {{slot}} and first-occurrence limit kept. |  |
| `help.systemContentReplacement` | es | K | Matches English, &#96;{{slot}}&#96; and first-occurrence limit preserved. |  |
| `help.systemContentReplacement` | vi | K | Matches English including first-occurrence limit and backticked token. |  |
| `help.systemPrompt` | ko | K | Matches English, effective. |  |
| `help.systemPrompt` | ja | K | Matches English. |  |
| `help.systemPrompt` | cn | K | Matches English. |  |
| `help.systemPrompt` | zh-Hant | K | Matches English; 主要提示詞 consistent. |  |
| `help.systemPrompt` | de | K | Matches English and label System-Anweisung terms. |  |
| `help.systemPrompt` | es | K | Matches English, effective. |  |
| `help.systemPrompt` | vi | K | Matches English. |  |
| `help.systemRoleReplacement` | ko | K | Matches English, effective. |  |
| `help.systemRoleReplacement` | ja | K | Matches English. |  |
| `help.systemRoleReplacement` | cn | K | Matches English. |  |
| `help.systemRoleReplacement` | zh-Hant | K | Matches English meaning; term consistent with label. |  |
| `help.systemRoleReplacement` | de | K | Matches English. |  |
| `help.systemRoleReplacement` | es | K | Matches English, terms consistent with sibling key. |  |
| `help.systemRoleReplacement` | vi | K | Matches English. |  |
| `help.tempature` | ko | K | Matches English, newline structure kept. |  |
| `help.tempature` | ja | K | Matches English, newline preserved. |  |
| `help.tempature` | cn | K | Matches English, newline kept. |  |
| `help.tempature` | zh-Hant | K | Matches English, newline preserved. |  |
| `help.tempature` | de | K | Matches English, newline structure kept. |  |
| `help.tempature` | es | K | Matches English, newline preserved. |  |
| `help.tempature` | vi | A | Sentence starts in lowercase; capitalize first letter only, consistent with other help strings. | giá trị thấp hơn làm cho nhân vật tuân theo lời nhắc một cách chặt chẽ, nhưng nó sẽ có nhiều khả năng phản hồ... -> Giá trị thấp hơn làm cho nhân vật tuân theo lời nhắc một cách chặt chẽ, nhưng nó sẽ có nhiều khả năng phản hồ... |
| `help.topP` | ko | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | ja | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | cn | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | de | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | es | D | no call site (MC-5632), reported not edited |  |
| `help.topP` | vi | D | no call site (MC-5632), reported not edited |  |
| `help.translateBeforeHTMLFormatting` | ko | K | Matches English possibilities, no added claim. |  |
| `help.translateBeforeHTMLFormatting` | ja | K | Matches English. |  |
| `help.translateBeforeHTMLFormatting` | cn | K | Matches English. |  |
| `help.translateBeforeHTMLFormatting` | zh-Hant | K | Matches English including both possibilities. |  |
| `help.translateBeforeHTMLFormatting` | de | K | Matches English; possibilities kept as possibilities. |  |
| `help.translateBeforeHTMLFormatting` | es | K | Matches English, hedged claims preserved. |  |
| `help.translateBeforeHTMLFormatting` | vi | K | Matches English, hedged claims preserved. |  |
| `help.translatorNote` | ko | K | Double space collapses in rendered markdown; no visible defect, taste-only whitespace change, maintainer's text. |  |
| `help.translatorNote` | ja | K | Matches English; ja clarifies Ax model consistently with existing 補助モデル terms; token intact. |  |
| `help.translatorNote` | cn | K | Matches English, tnote token intact, group-chat limit kept. |  |
| `help.translatorNote` | zh-Hant | K | Matches English; token and group-chat limit preserved. |  |
| `help.translatorNote` | de | K | Matches English; {{slot::tnote}} and group-chat limit kept. |  |
| `help.translatorNote` | es | K | Matches English, &#96;{{slot::tnote}}&#96; and group chat limit preserved. |  |
| `help.translatorNote` | vi | K | Matches English; token and group-chat limit preserved. |  |
| `help.translatorPrompt` | ko | K | Matches English, all slot tokens intact. |  |
| `help.translatorPrompt` | ja | K | Matches English, all slot tokens preserved. |  |
| `help.translatorPrompt` | cn | K | Matches English, all three slot tokens intact. |  |
| `help.translatorPrompt` | zh-Hant | K | Matches English; all three slot tokens intact. |  |
| `help.translatorPrompt` | de | K | Matches English; all slot tokens intact. |  |
| `help.translatorPrompt` | es | K | Matches English, all slot tokens preserved. |  |
| `help.translatorPrompt` | vi | K | Matches English; all three slot tokens preserved. |  |
| `help.triggerLLMPrompt` | ko | K | Matches English, code example and @@role tokens literal. |  |
| `help.triggerLLMPrompt` | ja | K | Matches English; code example and tokens exact. |  |
| `help.triggerLLMPrompt` | cn | K | Matches English, code example intact. |  |
| `help.triggerLLMPrompt` | zh-Hant | K | Matches English; code example and @@role tokens literal. |  |
| `help.triggerLLMPrompt` | de | K | Code example and @@role tokens intact; text matches English. |  |
| `help.triggerLLMPrompt` | es | A | Literal syntax tokens @@role user/system/assistant were translated and would not work; restore exact tokens. | Un prompt que se enviará al modelo. Puedes usar múltiples turnos y roles usando &#96;@@role usuario&#96;, &#9... -> Un prompt que se enviará al modelo. Puedes usar múltiples turnos y roles usando &#96;@@role user&#96;, &#96;@... |
| `help.triggerLLMPrompt` | vi | K | Matches English; code example and @@role tokens literal. |  |
| `help.triggerScript` | ko | K | Matches English, button syntax and attribute intact. |  |
| `help.triggerScript` | ja | K | Matches English; button syntax and attribute exact. |  |
| `help.triggerScript` | cn | A | Broken markup: backticks lost; help renders via alertMd so bare <TriggerName> may be parsed as an HTML tag. | 触发器（Trigger）是一个自定义脚本，在符合条件时执行。可用于修改聊天数据、执行命令、更改变量等。类型取决于触发时的情况，也可由按钮触发，如 {{button::Display::TriggerName}} 或带有... -> 触发器（Trigger）是一个自定义脚本，在符合条件时执行。可用于修改聊天数据、执行命令、更改变量等。类型取决于触发时的情况，也可由按钮触发，如 {{button::Display::TriggerName}} 或带有... |
| `help.triggerScript` | zh-Hant | A | CBS token {{button::Display::TriggerName}} was altered to 顯示文字; tokens must stay exact. | Trigger 腳本是在符合條件時執行的自訂腳本，可修改對話資料、執行指令、變更變數等；可用功能依觸發時機而異。也可透過 {{button::顯示文字::TriggerName}} 按鈕執行，或在 HTML 按鈕加入 ... -> Trigger 腳本是在符合條件時執行的自訂腳本，可修改對話資料、執行指令、變更變數等；可用功能依觸發時機而異。也可透過 {{button::Display::TriggerName}} 按鈕執行，或在 HTML 按鈕... |
| `help.triggerScript` | de | K | Matches English; button syntax and attribute intact. |  |
| `help.triggerScript` | es | K | Matches English, button syntax and risu-trigger attribute exact. |  |
| `help.triggerScript` | vi | K | Matches English; button syntax and attribute preserved. |  |
| `help.unrecommended` | ko | K | Meaning matches English; two sentences are repetitive but not misleading, taste-only to change. |  |
| `help.unrecommended` | ja | K | Matches English; generic text fits all rows. |  |
| `help.unrecommended` | cn | A | Adds an unrequested remedy (建议关闭) not in English or guaranteed per setting; drop it. | 这是一个不建议使用的设置。建议关闭。 -> 这是一个不建议使用的设置。 |
| `help.unrecommended` | zh-Hant | K | Matches English, generic and short. |  |
| `help.unrecommended` | vi | K | Matches English; generic text effective. |  |
| `help.useExperimental` | ko | K | Matches English, effective. |  |
| `help.useExperimental` | ja | K | Matches English. |  |
| `help.useExperimental` | cn | K | Matches English. |  |
| `help.useExperimental` | zh-Hant | K | Matches English. |  |
| `help.useExperimental` | de | K | Matches English. |  |
| `help.useExperimental` | es | K | Matches English, effective. |  |
| `help.useExperimental` | vi | K | Matches English. |  |
| `help.useRegexLorebook` | ko | K | Matches English, /regex/flags literal kept. |  |
| `help.useRegexLorebook` | ja | K | Matches English; ロアブック consistent with locale. |  |
| `help.useRegexLorebook` | cn | K | Matches English, /regex/flags literal kept. |  |
| `help.useRegexLorebook` | zh-Hant | K | Matches English; /regex/flags literal. |  |
| `help.useRegexLorebook` | de | K | Matches English; /regex/flags intact. |  |
| `help.useRegexLorebook` | es | K | Matches English, /regex/flags literal preserved. |  |
| `help.useRegexLorebook` | vi | K | Matches English; /regex/flags literal. |  |
| `help.utilityBot` | ko | K | Matches English; jailbreak left in Latin script consistently with ko line for the jailbreak help. |  |
| `help.utilityBot` | ja | K | Matches English; consequence retained. |  |
| `help.utilityBot` | cn | K | Matches English. |  |
| `help.utilityBot` | zh-Hant | K | Matches English effect; Bot term consistent. |  |
| `help.utilityBot` | de | K | Matches English; terms consistent with label Dienstbot and Anweisung. |  |
| `help.utilityBot` | es | K | Matches English, effect of flag preserved. |  |
| `help.utilityBot` | vi | K | Matches English; bẻ khóa is the vi term for jailbreak in labels (vi.ts:859, 1975). |  |
| `help.v2Calculate` | ko | K | Matches English; $변수명 is a placeholder, not a fixed token. Hangul hint is mild, maintainer's text, not plainly wrong. |  |
| `help.v2Calculate` | ja | K | Matches English; operators and $variableName exact. |  |
| `help.v2Calculate` | cn | K | Matches English, operators and $variableName intact. |  |
| `help.v2Calculate` | zh-Hant | K | Matches English; operators and $variableName literal, default 0 preserved. |  |
| `help.v2Calculate` | de | K | $VariablenName is a placeholder name (evaluator regex takes any ASCII name); not a CBS token or fixed syntax. Taste-only. |  |
| `help.v2Calculate` | es | K | $nombreVariable is a placeholder, not fixed syntax; 'predeterminado a 0' is understandable. Taste-only. |  |
| `help.v2Calculate` | vi | K | Matches English; operators and $variableName intact; 'Đánh giá' acceptable for evaluate. |  |
| `help.v2GetAlertSelect` | ko | K | Matches English, pipe character literal. |  |
| `help.v2GetAlertSelect` | ja | K | Matches English; pipe literal kept. |  |
| `help.v2GetAlertSelect` | cn | K | Matches English. |  |
| `help.v2GetAlertSelect` | zh-Hant | K | Matches English; pipe character literal. |  |
| `help.v2GetAlertSelect` | de | K | Matches English; pipe character kept. |  |
| `help.v2GetAlertSelect` | es | K | Matches English, \| literal preserved. |  |
| `help.v2GetAlertSelect` | vi | K | Matches English; \| literal. |  |
| `help.v2RegexTest` | ko | K | Matches English, 1 and 0 results kept. |  |
| `help.v2RegexTest` | ja | K | Matches English; 1 and 0 values kept. |  |
| `help.v2RegexTest` | cn | K | Matches English. |  |
| `help.v2RegexTest` | zh-Hant | K | Matches English; 1 and 0 outcomes preserved. |  |
| `help.v2RegexTest` | de | K | Matches English; 1 and 0 kept. |  |
| `help.v2RegexTest` | es | K | Matches English, 1/0 values preserved. |  |
| `help.v2RegexTest` | vi | K | Matches English; values 1 and 0 preserved. |  |
