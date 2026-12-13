# UI copy key report, E4 and E5 (accessibility, tooltips, onboarding) · 2026-12-13

One row per path and locale for class E45 (497 pairs). Codes: A edited, K kept, R needs review, D no call site. The reason is the reviewer's, shortened; an edited row shows the old and the new text (shortened to 110 characters; the diff has the full text). Companion to [the slice summary](ui-copy-coverage-e45.md). Not native-reviewed; Korean awaits the maintainer.

| Key | Locale | Code | Reason | Old / new |
|---|---|---|---|---|
| `accessibility` | ko | K | Standard noun label matching en; same term used in ko.ts neighbours. |  |
| `accessibility` | ja | K | Conventional term, matches English. |  |
| `accessibility` | cn | K | Standard cn term 辅助功能 matches English noun label. |  |
| `accessibility` | zh-Hant | K | Standard zh-Hant term for accessibility, matches English noun label. |  |
| `accessibility` | de | K | Standard German term, matches English; plain navigation label. |  |
| `accessibility` | es | K | Matches English; standard term for the settings menu label. |  |
| `accessibility` | vi | K | Standard navigation noun, matches English and vi usage. |  |
| `chatShellTogglesChangedA11y` | ko | K | Matches en 'on' as screen-reader suffix after label; consistent with 켜짐 in sibling keys. |  |
| `chatShellTogglesChangedA11y` | ja | K | Matches English; short state word read after the row label. |  |
| `chatShellTogglesChangedA11y` | cn | K | 已开启 matches 'on' as screen-reader suffix after label. |  |
| `chatShellTogglesChangedA11y` | zh-Hant | K | Reads naturally as 'label, 已開啟' after the row label; matches English. |  |
| `chatShellTogglesChangedA11y` | de | K | 'an' reads correctly as 'Label, an' suffix; matches English. |  |
| `chatShellTogglesChangedA11y` | es | K | 'activado' matches 'on' and reads 'Label, activado' as a hidden suffix. |  |
| `chatShellTogglesChangedA11y` | vi | K | Reads naturally as 'Label, bật' after the row label; matches English. |  |
| `chatShellTogglesOffA11y` | ko | K | Matches en, interpolation intact, consistent with On key. |  |
| `chatShellTogglesOffA11y` | ja | K | Interpolation intact, matches English and sibling On key. |  |
| `chatShellTogglesOffA11y` | cn | K | Matches English, interpolation intact, consistent with on-state wording. |  |
| `chatShellTogglesOffA11y` | zh-Hant | K | Interpolation intact; 已關閉 matches 'off' as state announcement. |  |
| `chatShellTogglesOffA11y` | de | K | Interpolation intact; '{label} aus' matches English and fits an aria-label. |  |
| `chatShellTogglesOffA11y` | es | K | Interpolation intact; 'desactivado' matches 'off' state for aria-label/announcement. |  |
| `chatShellTogglesOffA11y` | vi | K | Matches English state announcement; interpolation intact. |  |
| `chatShellTogglesOnA11y` | ko | K | Matches en, interpolation intact, pairs with Off key. |  |
| `chatShellTogglesOnA11y` | ja | K | Interpolation intact, matches English and sibling Off key. |  |
| `chatShellTogglesOnA11y` | cn | K | Matches English, interpolation intact. |  |
| `chatShellTogglesOnA11y` | zh-Hant | K | Interpolation intact; 已開啟 matches 'on' as state announcement. |  |
| `chatShellTogglesOnA11y` | de | K | Interpolation intact; '{label} an' matches English and pairs with the off string. |  |
| `chatShellTogglesOnA11y` | es | K | Interpolation intact; 'activado' matches 'on' state. |  |
| `chatShellTogglesOnA11y` | vi | K | Matches English state announcement; interpolation intact. |  |
| `defaultVariables` | ko | K | Matches en label; 변수 term consistent across ko. |  |
| `defaultVariables` | ja | K | Matches English; デフォルト is used consistently in ja. |  |
| `defaultVariables` | cn | K | Matches English; 默认变量 consistent with help text. |  |
| `defaultVariables` | zh-Hant | K | 預設變數 matches English and the term used in help text. |  |
| `defaultVariables` | de | K | Correct noun label, consistent with help text and 'Variablen' elsewhere. |  |
| `defaultVariables` | es | K | Matches English; Title Case follows the es file convention (Plantilla de Prompt); no mass-conversion. |  |
| `defaultVariables` | vi | K | Correct term, consistent with Biến elsewhere and sentence case. |  |
| `devTool.noVariables` | ko | K | Short empty-state matching en. |  |
| `devTool.noVariables` | ja | K | Matches English empty-state text. |  |
| `devTool.noVariables` | cn | K | Matches English empty state. |  |
| `devTool.noVariables` | zh-Hant | K | Short empty-state matching English. |  |
| `devTool.noVariables` | de | K | Matches English empty-state text. |  |
| `devTool.noVariables` | es | K | Matches English empty-state text; concise and accurate. |  |
| `devTool.noVariables` | vi | K | Matches English empty-state text. |  |
| `devTool.variables` | ko | K | Conventional accordion title matching en. |  |
| `devTool.variables` | ja | K | Matches English label. |  |
| `devTool.variables` | cn | K | Matches English accordion title. |  |
| `devTool.variables` | zh-Hant | K | Matches English title and the variable term used elsewhere. |  |
| `devTool.variables` | de | K | Matches English accordion title. |  |
| `devTool.variables` | es | K | Matches English accordion title. |  |
| `devTool.variables` | vi | K | Matches English accordion title. |  |
| `help.defaultVariables` | ko | K | Faithful to en, CBS tokens and backticks intact, precedence rule preserved, register consistent with other ko help text. |  |
| `help.defaultVariables` | ja | K | CBS tokens, code spans and precedence statement preserved, matches English. |  |
| `help.defaultVariables` | cn | K | Faithful; CBS tokens, code spans and precedence rule preserved; terms consistent. |  |
| `help.defaultVariables` | zh-Hant | K | Meaning and tokens match English. Sibling zh-Hant help entries (zh-Hant.ts:1488-1494) mostly omit the final 。, so the omission is consisten... |  |
| `help.defaultVariables` | de | K | Faithful to English, CBS tokens and code spans intact, formal Sie register consistent with file. |  |
| `help.defaultVariables` | es | R | Outside this round: help.* is class E7. The key entered E4 only because defaultVariables contains "aria". Proposed for the E7 pass: es term... | proposed (not applied): Aquí puedes definir tus propias variables predeterminadas. Usa el formato '<nombre de la variable>=<valor de ... |
| `help.defaultVariables` | vi | K | Faithful to English; backtick code, CBS tokens and precedence rule preserved. |  |
| `iris.dialogueAriaLabel` | ko | K | Placeholders intact and meaning matches en. |  |
| `iris.dialogueAriaLabel` | ja | K | Placeholders intact, matches English. |  |
| `iris.dialogueAriaLabel` | cn | K | Placeholders intact, full-width colon and period suit Chinese; meaning matches. |  |
| `iris.dialogueAriaLabel` | zh-Hant | K | Placeholders intact, full-width colon and period suit zh-Hant, meaning matches. |  |
| `iris.dialogueAriaLabel` | de | K | Placeholders intact, meaning matches English, impersonal imperative needs no register. |  |
| `iris.dialogueAriaLabel` | es | K | Placeholders intact; matches English and imperative register consistent with es file. |  |
| `iris.dialogueAriaLabel` | vi | K | Placeholders intact; 'Nhấp để tiếp tục' conveys advance action. |  |
| `loadoutModal.globalVariables` | ko | K | Matches en; 글로벌 is the dominant ko prefix (글로벌 노트, 글로벌 설정), though 전역 변수 also appears in sbGlobal; maintainer term, left. |  |
| `loadoutModal.globalVariables` | ja | K | Matches English and ja terminology. |  |
| `loadoutModal.globalVariables` | cn | K | Matches English; 全局变量 is the standard term. |  |
| `loadoutModal.globalVariables` | zh-Hant | K | 全域變數 is the correct Traditional term; matches English. |  |
| `loadoutModal.globalVariables` | de | K | Matches English; consistent with 'Variablen' term. |  |
| `loadoutModal.globalVariables` | es | K | Matches English; Title Case consistent with es file convention. |  |
| `loadoutModal.globalVariables` | vi | K | Correct term 'Biến toàn cục', matches siblings. |  |
| `onboarding.allSet` | ko | K | Matches en in brand-voice welcome register (MC-5633); en slightly premature while finishing but locale faithful. |  |
| `onboarding.allSet` | ja | K | Matches English; wording equals English completion claim, no ja-specific defect. |  |
| `onboarding.allSet` | cn | K | Matches English; premature-completion issue lies in the English. |  |
| `onboarding.allSet` | zh-Hant | K | Matches English; premature-completion concern lies in English source. |  |
| `onboarding.allSet` | de | K | Matches English; shown while finishing, so slightly premature per English wording. |  |
| `onboarding.allSet` | es | K | Matches English; brand-voice welcome greeting (MC-5633). English 'All set' during finishing is slightly premature but acceptable. |  |
| `onboarding.allSet` | vi | K | Matches English; premature-completion concern lies in the English source. |  |
| `onboarding.allSetNamed` | ko | K | Matches en with name interpolation intact; polite 님 form fits welcome flow. |  |
| `onboarding.allSetNamed` | ja | K | Matches English, name interpolation intact, brand greeting voice. |  |
| `onboarding.allSetNamed` | cn | K | Matches English, ${name} intact; same shared English timing note as allSet. |  |
| `onboarding.allSetNamed` | zh-Hant | K | Interpolation intact, matches English and allSet. |  |
| `onboarding.allSetNamed` | de | K | Interpolation intact, matches English. |  |
| `onboarding.allSetNamed` | es | K | Matches English; interpolation intact; welcome brand voice. |  |
| `onboarding.allSetNamed` | vi | K | Matches English, interpolation intact; brand-voice greeting allowed (MC-5633). |  |
| `onboarding.back` | ko | K | Conventional button label matching en. |  |
| `onboarding.back` | ja | K | Conventional button label. |  |
| `onboarding.back` | cn | K | 返回 is conventional back button label. |  |
| `onboarding.back` | zh-Hant | K | 返回 is standard back-button term. |  |
| `onboarding.back` | de | K | Standard button label, matches English. |  |
| `onboarding.back` | es | K | 'Atrás' is a standard back button label. |  |
| `onboarding.back` | vi | K | Standard button label. |  |
| `onboarding.browserLanguage` | ko | K | Matches en tag marking detected default. |  |
| `onboarding.browserLanguage` | ja | A | Inconsistent term: ja uses デフォルト 57 times against 既定 5 at the base, including デフォルト変数; 既定 is the minority term. | ブラウザの既定 -> ブラウザのデフォルト |
| `onboarding.browserLanguage` | cn | K | Matches English tag next to the detected language. |  |
| `onboarding.browserLanguage` | zh-Hant | K | Tag marking the detected default; matches English. |  |
| `onboarding.browserLanguage` | de | K | Short tag matches English. |  |
| `onboarding.browserLanguage` | es | K | Matches English tag; short and clear next to the language name. |  |
| `onboarding.browserLanguage` | vi | K | Accurate tag for the detected browser default. |  |
| `onboarding.change` | ko | K | Short button label matching en; works in 'Change: label' aria composition. |  |
| `onboarding.change` | ja | K | Conventional button label; works after colon in aria-label. |  |
| `onboarding.change` | cn | K | 更改 matches English; fine as button and in 'Change: row' aria-label. |  |
| `onboarding.change` | zh-Hant | K | 變更 matches English and file usage; works in 'Change: label' aria-label. |  |
| `onboarding.change` | de | K | Matches English button label; works inside 'Change: label' aria-label. |  |
| `onboarding.change` | es | K | 'Cambiar' matches English; works in the 'Change: label' aria-label concatenation. |  |
| `onboarding.change` | vi | K | Short effective button label; works in 'Change: row' aria-label. |  |
| `onboarding.choosePicture` | ko | K | Matches en; 사진 selects an image-picker action across all three sites. |  |
| `onboarding.choosePicture` | ja | K | Matches English; 画像を選択 reads correctly as button and aria-label. |  |
| `onboarding.choosePicture` | cn | K | Matches English; works as button text and aria-label. |  |
| `onboarding.choosePicture` | zh-Hant | K | Matches English for button and aria-label. |  |
| `onboarding.choosePicture` | de | K | Matches English and fits button and aria-label uses. |  |
| `onboarding.choosePicture` | es | K | Matches English; works as button text and aria-label. |  |
| `onboarding.choosePicture` | vi | K | Matches English; 'ảnh' is the established term. |  |
| `onboarding.continue` | ko | K | Conventional label matching en. |  |
| `onboarding.continue` | ja | K | Conventional button label. |  |
| `onboarding.continue` | cn | K | 继续 is standard. |  |
| `onboarding.continue` | zh-Hant | K | Standard term matching English. |  |
| `onboarding.continue` | de | K | Standard 'Weiter' matches English. |  |
| `onboarding.continue` | es | K | Standard label matching English. |  |
| `onboarding.continue` | vi | K | Standard button label. |  |
| `onboarding.finish` | ko | K | Conventional label matching en. |  |
| `onboarding.finish` | ja | K | Conventional button label. |  |
| `onboarding.finish` | cn | K | 完成 matches English final-step button. |  |
| `onboarding.finish` | zh-Hant | K | 完成 matches English footer button. |  |
| `onboarding.finish` | de | K | 'Fertig' is the conventional finish button, matches English. |  |
| `onboarding.finish` | es | K | 'Finalizar' matches English and the action. |  |
| `onboarding.finish` | vi | K | Standard button label. |  |
| `onboarding.geminiDesc` | ko | K | Matches English; English stands. Unverifiable-claim concern is an English issue, not a ko defect. |  |
| `onboarding.geminiDesc` | ja | K | Faithful to English; the unverifiable claim originates in English. |  |
| `onboarding.geminiDesc` | cn | K | Faithful to English; unverifiable claim is an English-source matter. |  |
| `onboarding.geminiDesc` | zh-Hant | K | Faithful to English; unverifiable claim originates in English source. |  |
| `onboarding.geminiDesc` | de | K | Matches English as it stands; no German-side defect. |  |
| `onboarding.geminiDesc` | es | K | Faithful to English; any unverifiable-claim problem lies in the English source. |  |
| `onboarding.geminiDesc` | vi | K | Matches English meaning and register. Unverifiable marketing claim is an English-source issue (en.ts), not a vi defect; reported for integr... |  |
| `onboarding.hideKey` | ko | K | Matches en toggle label; pairs with 보기. |  |
| `onboarding.hideKey` | ja | K | Matches English toggle label. |  |
| `onboarding.hideKey` | cn | K | 隐藏 matches English toggle; pairs with 显示. |  |
| `onboarding.hideKey` | zh-Hant | K | 隱藏 pairs with 顯示 and reads as a button label. |  |
| `onboarding.hideKey` | de | K | Matches English; reads as 'hide key' beside the field. |  |
| `onboarding.hideKey` | es | K | 'Ocultar' reads correctly as the sole name of the toggle button. |  |
| `onboarding.hideKey` | vi | K | Matches English toggle; paired with 'Hiện'. |  |
| `onboarding.hideUnused` | ko | K | Matches en question; mode terms consistent with ko.ts. |  |
| `onboarding.hideUnused` | ja | K | Matches English question, mode names consistent with ja table. |  |
| `onboarding.hideUnused` | cn | K | Matches English; 模式 consistent with mode terms. |  |
| `onboarding.hideUnused` | zh-Hant | K | Question matches English; mode term consistent. |  |
| `onboarding.hideUnused` | de | K | Matches English question, Sie-neutral, term 'Modi' consistent with settings. |  |
| `onboarding.hideUnused` | es | K | Matches English question; mode term consistent with 'modos' usage. |  |
| `onboarding.hideUnused` | vi | K | Matches English; 'chế độ' consistent with settingsShellModes strings. |  |
| `onboarding.hideUnusedHintStories` | ko | K | Matches en; 하이브리드/유틸리티/홈 consistent with ko.ts; reversible note preserved. |  |
| `onboarding.hideUnusedHintStories` | ja | K | Matches English; mode names match settingsShellModesName*. |  |
| `onboarding.hideUnusedHintStories` | cn | K | Matches English; mode names 混合/工具 match settingsShellModesName terms. |  |
| `onboarding.hideUnusedHintStories` | zh-Hant | A | Register: file and neighbouring onboarding strings (useTitle, keyAdvisory) use 您; 你 is inconsistent. | 在首頁隱藏混合與工具模式。你可以隨時在設定中重新顯示。 -> 在首頁隱藏混合與工具模式。您可以隨時在設定中重新顯示。 |
| `onboarding.hideUnusedHintStories` | de | A | Register: du in an onboarding block that uses formal Sie throughout. | Blendet Hybrid und Werkzeug auf der Startseite aus. Du kannst sie in den Einstellungen wieder einblenden. -> Blendet Hybrid und Werkzeug auf der Startseite aus. Sie können sie in den Einstellungen wieder einblenden. |
| `onboarding.hideUnusedHintStories` | es | K | Matches English; mode names Híbrido/Utilidad match es settingsShellModesName*. |  |
| `onboarding.hideUnusedHintStories` | vi | K | Matches English; mode names match settingsShellModes terms and Trang chủ. |  |
| `onboarding.hideUnusedHintTools` | ko | K | Matches en; terms consistent. Conflict with ToolsLater originates in en. |  |
| `onboarding.hideUnusedHintTools` | ja | K | Matches English; the contradiction with hideUnusedToolsLater is in the English pair. |  |
| `onboarding.hideUnusedHintTools` | cn | K | Matches English exactly; terms 角色扮演/混合/主页 consistent with cn modes elsewhere; no unguaranteed claim. |  |
| `onboarding.hideUnusedHintTools` | zh-Hant | A | Register: dominant 您 in file and onboarding flow; change 你 to 您. English contradiction with hideUnusedToolsLater noted. | 在首頁隱藏角色扮演與混合模式。你可以隨時在設定中重新顯示。 -> 在首頁隱藏角色扮演與混合模式。您可以隨時在設定中重新顯示。 |
| `onboarding.hideUnusedHintTools` | de | A | Register: du in an onboarding block that uses formal Sie throughout. | Blendet Rollenspiel und Hybrid auf der Startseite aus. Du kannst sie in den Einstellungen wieder einblenden. -> Blendet Rollenspiel und Hybrid auf der Startseite aus. Sie können sie in den Einstellungen wieder einblenden. |
| `onboarding.hideUnusedHintTools` | es | K | Matches English; the earlier contradiction is removed by the new hideUnusedToolsLater English. Tuteo register consistent. |  |
| `onboarding.hideUnusedHintTools` | vi | K | Matches English and the code (tools keep only Utility); the contradiction is with hideUnusedToolsLater. |  |
| `onboarding.hideUnusedReview` | ko | K | Noun form '숨김' is neutral about timing, so it does not overclaim even though applied at Finish. |  |
| `onboarding.hideUnusedReview` | ja | K | Matches English 'hidden' like cn, zh-Hant and vi. Tense nuance is English-side and the row is a choice summary shown before Finish. Edit is... |  |
| `onboarding.hideUnusedReview` | cn | K | Matches English state label; the review row summarizes the choice about to be applied. Tense concern lies in English, not an edit-worthy ov... |  |
| `onboarding.hideUnusedReview` | zh-Hant | K | Matches English; pending-versus-done tense is the English source's wording, and the row summarizes the choice. No named rule. |  |
| `onboarding.hideUnusedReview` | de | K | Matches English; 'ausgeblendet' reads as a state label for the chosen setting. Tense is English-side, taste to change. |  |
| `onboarding.hideUnusedReview` | es | K | Matches English; 'ocultos' is a short state label for the choice. Tense nuance is English-side. |  |
| `onboarding.hideUnusedReview` | vi | K | Matches English 'hidden'; any fix belongs to the English source. Row summarizes the choice before Finish. |  |
| `onboarding.hideUnusedToolsLater` | ko | A | New English drops the Roleplay-stays-visible claim; ko must say only that Utility opens from its Home row. | 홈에는 롤플레이가 계속 표시돼요. 유틸리티는 홈의 유틸리티 항목에서 열 수 있어요. -> 유틸리티는 홈의 유틸리티 항목에서 열 수 있어요. |
| `onboarding.hideUnusedToolsLater` | ja | A | New English drops the Roleplay-stays-visible sentence; ja must match. Remaining sentence kept from current text. | ホームには引き続きロールプレイが表示されます。ユーティリティはホームのユーティリティの行から開けます。 -> ユーティリティはホームのユーティリティの行から開けます。 |
| `onboarding.hideUnusedToolsLater` | cn | A | English changed: false 'Home keeps showing Roleplay' removed; text must say only to open Utility from its Home row. | 主页仍会显示角色扮演。可从主页上的工具行打开工具。 -> 可从主页上的工具行打开工具。 |
| `onboarding.hideUnusedToolsLater` | zh-Hant | A | English changed: first sentence removed; locale must say only that Utility opens from its Home row. Second sentence kept as is. | 首頁仍會顯示角色扮演。可從首頁上的工具項目開啟工具。 -> 可從首頁上的工具項目開啟工具。 |
| `onboarding.hideUnusedToolsLater` | de | A | New English drops the false 'Home keeps Roleplay' claim; also du changed to Sie, matching sibling hideUnused hints. | Die Startseite zeigt weiterhin Rollenspiel. Werkzeuge öffnest du über die Werkzeug-Zeile auf der Startseite. -> Öffnen Sie Werkzeuge über die Werkzeug-Zeile auf der Startseite. |
| `onboarding.hideUnusedToolsLater` | es | A | English changed; drop the false 'Inicio sigue mostrando Rol' sentence and keep only the Utility instruction. | Inicio sigue mostrando Rol. Abre Utilidad desde su fila en Inicio. -> Abre Utilidad desde su fila en Inicio. |
| `onboarding.hideUnusedToolsLater` | vi | A | English changed: drop the false 'Home keeps showing Roleplay' sentence; keep only the Utility instruction, reusing existing vi terms. | Trang chủ vẫn hiển thị Nhập vai. Mở Tiện ích từ mục Tiện ích trên Trang chủ. -> Mở Tiện ích từ mục Tiện ích trên Trang chủ. |
| `onboarding.keyAdvisory` | ko | K | Interpolations intact, meaning matches en including proxy/gateway/newer-format caveat; no overclaim. |  |
| `onboarding.keyAdvisory` | ja | K | Interpolations intact, meaning and remedy match English, polite register consistent. |  |
| `onboarding.keyAdvisory` | cn | K | Interpolations intact, meaning and 你 register match surrounding cn onboarding strings. |  |
| `onboarding.keyAdvisory` | zh-Hant | K | Interpolations intact, uses 您 consistently, meaning matches English. |  |
| `onboarding.keyAdvisory` | de | K | Interpolations intact, Sie register, meaning matches English. |  |
| `onboarding.keyAdvisory` | es | K | Interpolations intact; matches English; 'claves' consistent; tú register matches es file. |  |
| `onboarding.keyAdvisory` | vi | K | Matches English; both interpolations preserved, advice to continue is clear. |  |
| `onboarding.keyCautionBody` | ko | K | Keeps every consequence of en (spend credits, do not share/paste into listed places). |  |
| `onboarding.keyCautionBody` | ja | K | Matches English consequence and prohibitions in full. |  |
| `onboarding.keyCautionBody` | cn | K | Keeps full warning consequence and the list of places not to paste. |  |
| `onboarding.keyCautionBody` | zh-Hant | K | Keeps full consequence (anyone can spend credits) and imperatives; matches English. |  |
| `onboarding.keyCautionBody` | de | K | Faithful, keeps full warning force; 'Er' correctly refers to Schlüssel in the title. |  |
| `onboarding.keyCautionBody` | es | K | Keeps full warning (spend credits, do not share/paste); 'la' agrees with 'clave' in the title. |  |
| `onboarding.keyCautionBody` | vi | A | 'tiêu hết tín dụng' says all credits are spent; English says only 'spend your credits' (faithfulness). | Nó hoạt động như mật khẩu cho tài khoản của bạn: ai có nó đều có thể tiêu hết tín dụng của bạn. Đừng chia sẻ ... -> Nó hoạt động như mật khẩu cho tài khoản của bạn: ai có nó đều có thể tiêu tín dụng của bạn. Đừng chia sẻ hoặc... |
| `onboarding.keyCautionTitle` | ko | K | Matches en lead-in; reads correctly before the body. |  |
| `onboarding.keyCautionTitle` | ja | K | Matches English; lead-in reads with body. |  |
| `onboarding.keyCautionTitle` | cn | K | Matches English; 请 before imperative is standard register. |  |
| `onboarding.keyCautionTitle` | zh-Hant | K | 請 before imperative is standard; matches English. |  |
| `onboarding.keyCautionTitle` | de | K | Matches English, Sie imperative. |  |
| `onboarding.keyCautionTitle` | es | K | Matches English; 'clave' consistent with body. |  |
| `onboarding.keyCautionTitle` | vi | K | Faithful, grammatical, and reads correctly before the body. |  |
| `onboarding.keyGuideClaude` | ko | K | Matches en; external UI labels and domain kept verbatim. |  |
| `onboarding.keyGuideClaude` | ja | K | Domain and external labels preserved, steps match English. |  |
| `onboarding.keyGuideClaude` | cn | K | Domains and external UI labels preserved; steps match English. |  |
| `onboarding.keyGuideClaude` | zh-Hant | K | External labels and domain preserved; steps match English. |  |
| `onboarding.keyGuideClaude` | de | K | URL and console labels preserved, Sie register, matches English. |  |
| `onboarding.keyGuideClaude` | es | K | URL and console labels (Billing, API Keys) preserved; matches English steps. |  |
| `onboarding.keyGuideClaude` | vi | K | Domain and console labels preserved; faithful steps. |  |
| `onboarding.keyGuideGemini` | ko | K | Matches en; domain and 'Get API key' label kept. |  |
| `onboarding.keyGuideGemini` | ja | K | Domain and external label preserved, steps match English. |  |
| `onboarding.keyGuideGemini` | cn | K | Domain and 'Get API key' label preserved; matches English. |  |
| `onboarding.keyGuideGemini` | zh-Hant | K | Domain and 'Get API key' label preserved; matches English. |  |
| `onboarding.keyGuideGemini` | de | K | URL and external label preserved, Sie register. |  |
| `onboarding.keyGuideGemini` | es | K | URL and 'Get API key' label preserved; matches English. |  |
| `onboarding.keyGuideGemini` | vi | K | Domain and 'Get API key' label preserved; faithful steps. |  |
| `onboarding.keyGuideOpenAI` | ko | K | Matches en; domain and 'API keys' label kept. |  |
| `onboarding.keyGuideOpenAI` | ja | K | Domain and external label preserved, steps match English. |  |
| `onboarding.keyGuideOpenAI` | cn | K | Domain and 'API keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenAI` | zh-Hant | K | Domain and 'API keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenAI` | de | K | URL and external label preserved, Sie register. |  |
| `onboarding.keyGuideOpenAI` | es | K | URL and 'API keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenAI` | vi | K | Domain and 'API keys' label preserved; faithful steps. |  |
| `onboarding.keyGuideOpenRouter` | ko | K | Matches en; domain and 'Keys' label kept. |  |
| `onboarding.keyGuideOpenRouter` | ja | K | Domain and external label preserved, steps match English. |  |
| `onboarding.keyGuideOpenRouter` | cn | K | Domain and 'Keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenRouter` | zh-Hant | K | Domain and 'Keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenRouter` | de | K | URL and external label preserved, Sie register. |  |
| `onboarding.keyGuideOpenRouter` | es | K | URL and 'Keys' label preserved; matches English. |  |
| `onboarding.keyGuideOpenRouter` | vi | K | Domain and 'Keys' label preserved; faithful steps. |  |
| `onboarding.niceToMeet` | ko | K | Welcome-flow greeting keeps friendly voice (MC-5633); interpolation intact. |  |
| `onboarding.niceToMeet` | ja | K | Matches English greeting; welcome greeting keeps friendly voice (MC-5633). |  |
| `onboarding.niceToMeet` | cn | K | Brand-voice greeting (MC-5633), ${name} intact. |  |
| `onboarding.niceToMeet` | zh-Hant | A | Register: onboarding and file dominantly use 您; 你 is inconsistent. Interpolation unchanged. | (name) => '很高興認識你，${name}。' -> (name: string) => '很高興認識您，${name}。' |
| `onboarding.niceToMeet` | de | K | Interpolation intact; Sie register; friendly greeting is allowed in welcome flow (MC-5633). |  |
| `onboarding.niceToMeet` | es | K | Interpolation intact; 'Mucho gusto' is natural; welcome brand voice (MC-5633). |  |
| `onboarding.niceToMeet` | vi | K | Friendly greeting allowed by brand voice (MC-5633); interpolation intact. |  |
| `onboarding.nicknameQuestion` | ko | K | Matches en question in the welcome 해요체 register. |  |
| `onboarding.nicknameQuestion` | ja | K | Matches English question. |  |
| `onboarding.nicknameQuestion` | cn | K | Matches English yes/no question. |  |
| `onboarding.nicknameQuestion` | zh-Hant | K | Yes/no question matching English, no pronoun. |  |
| `onboarding.nicknameQuestion` | de | K | Matches English, Sie register. |  |
| `onboarding.nicknameQuestion` | es | K | Matches English question; tú register consistent. |  |
| `onboarding.nicknameQuestion` | vi | K | Matches English question and register. |  |
| `onboarding.no` | ko | K | Standard answer label matching en. |  |
| `onboarding.no` | ja | K | Standard Yes/No label. |  |
| `onboarding.no` | cn | K | 否 pairs with 是 as radio labels for both questions. |  |
| `onboarding.no` | zh-Hant | K | 否 pairs with 是 as yes/no radio labels. |  |
| `onboarding.no` | de | K | Standard 'Nein', matches English. |  |
| `onboarding.no` | es | K | Standard answer label. |  |
| `onboarding.no` | vi | K | Correct answer word for both yes/no questions. |  |
| `onboarding.notSet` | ko | K | Matches en; same term as other ko not-set labels. Review row can show it for an unchanged chat language. |  |
| `onboarding.notSet` | ja | K | Matches English; 未設定 fits all review-row uses. |  |
| `onboarding.notSet` | cn | K | 未设置 matches English review-row value. |  |
| `onboarding.notSet` | zh-Hant | K | 未設定 matches English value text. |  |
| `onboarding.notSet` | de | K | Matches English; 'Nicht festgelegt' fits review values. |  |
| `onboarding.notSet` | es | K | 'Sin configurar' matches 'Not set' as a review value. |  |
| `onboarding.notSet` | vi | K | Matches English; short value label, fits all review rows. |  |
| `onboarding.personaLead` | ko | K | Faithful to en including optional note; 페르소나 term consistent. |  |
| `onboarding.personaLead` | ja | K | Matches English, optional note preserved. |  |
| `onboarding.personaLead` | cn | K | Matches English; optional-fields claim preserved. |  |
| `onboarding.personaLead` | zh-Hant | K | Matches English; no pronoun; optional-fields note preserved. |  |
| `onboarding.personaLead` | de | K | Matches English; no register markers conflict. |  |
| `onboarding.personaLead` | es | K | Matches English meaning, including optional fields. |  |
| `onboarding.personaLead` | vi | K | Matches English meaning; 'Nhân vật' and 'không bắt buộc' fit. |  |
| `onboarding.personaTitle` | ko | K | Matches en; 페르소나 consistent with ko.ts persona strings. |  |
| `onboarding.personaTitle` | ja | K | ペルソナ is the term used across ja persona strings. |  |
| `onboarding.personaTitle` | cn | K | 人设 is the cn term used for persona elsewhere (settingsShellPersona*). |  |
| `onboarding.personaTitle` | zh-Hant | A | Register: 您 is dominant in file and onboarding flow; 人設 term matches file usage. | 你的人設 -> 您的人設 |
| `onboarding.personaTitle` | de | K | 'Ihr Profil' consistent with the de term 'Mein Profil' for persona in the main label. |  |
| `onboarding.personaTitle` | es | K | 'Tu persona' matches English; persona is the established term. |  |
| `onboarding.personaTitle` | vi | K | 'Persona' is the established vi term in the file. |  |
| `onboarding.providerTitle` | ko | K | Matches en heading; 모델 제공자 is clear. |  |
| `onboarding.providerTitle` | ja | K | Matches English heading. |  |
| `onboarding.providerTitle` | cn | K | Matches English heading. |  |
| `onboarding.providerTitle` | zh-Hant | K | Heading matches English; 模型供應商 consistent with file. |  |
| `onboarding.providerTitle` | de | K | Matches English; 'Modellanbieter' is the correct object term. |  |
| `onboarding.providerTitle` | es | K | 'proveedor de modelos' is the correct term for model provider. |  |
| `onboarding.providerTitle` | vi | K | Uses 'mô hình' correctly for AI model. |  |
| `onboarding.ready` | ko | K | Welcome-flow brand voice (MC-5633); matches en meaning. |  |
| `onboarding.ready` | ja | K | Matches English; welcome flow friendly voice (MC-5633). |  |
| `onboarding.ready` | cn | K | Brand-voice review heading, matches English. |  |
| `onboarding.ready` | zh-Hant | K | Matches English heading; brand-voice greeting allowed (MC-5633). |  |
| `onboarding.ready` | de | K | Matches English and Sie register; 'Bereit, wenn Sie es sind' is understandable. Awkwardness is unsupported suspicion. |  |
| `onboarding.ready` | es | K | Matches English review heading; welcome brand voice. |  |
| `onboarding.ready` | vi | K | Faithful greeting-voice heading; understandable. |  |
| `onboarding.readyNamed` | ko | K | Matches en with name interpolation intact. |  |
| `onboarding.readyNamed` | ja | K | Matches English, name interpolation intact. |  |
| `onboarding.readyNamed` | cn | K | Brand-voice heading, ${name} intact. |  |
| `onboarding.readyNamed` | zh-Hant | K | Interpolation intact, matches English and ready. |  |
| `onboarding.readyNamed` | de | K | Interpolation intact, matches English. |  |
| `onboarding.readyNamed` | es | K | Interpolation intact; matches English. |  |
| `onboarding.readyNamed` | vi | K | Matches English; interpolation intact. |  |
| `onboarding.restoreBackup` | ko | K | Concise button matching en; backup/restore terms consistent. |  |
| `onboarding.restoreBackup` | ja | K | Matches English button label. |  |
| `onboarding.restoreBackup` | cn | K | 恢复备份 matches English button. |  |
| `onboarding.restoreBackup` | zh-Hant | K | 還原備份 matches English action label. |  |
| `onboarding.restoreBackup` | de | K | Matches English and the 'Backup' term used in de data screens. |  |
| `onboarding.restoreBackup` | es | K | Matches English; 'copia de seguridad' is the established term. |  |
| `onboarding.restoreBackup` | vi | K | Matches English; 'bản sao lưu' is the standard term. |  |
| `onboarding.setUpLater` | ko | K | Matches en for both the radio option and the review value. |  |
| `onboarding.setUpLater` | ja | K | Matches English; fits as option and review value. |  |
| `onboarding.setUpLater` | cn | K | Matches English; reads right as option and review value. |  |
| `onboarding.setUpLater` | zh-Hant | K | Matches English as option and review value. |  |
| `onboarding.setUpLater` | de | K | Matches English; consistent with 'Einrichtung' wording. |  |
| `onboarding.setUpLater` | es | K | Matches English option and review value. |  |
| `onboarding.setUpLater` | vi | K | Matches English option label and review value. |  |
| `onboarding.setUpNowQuestion` | ko | K | Matches en question with both subjects (memory, chat language). |  |
| `onboarding.setUpNowQuestion` | ja | K | Matches English question. |  |
| `onboarding.setUpNowQuestion` | cn | K | Matches English question; terms 记忆/聊天语言 match step names. |  |
| `onboarding.setUpNowQuestion` | zh-Hant | K | Question matches English, no pronoun. |  |
| `onboarding.setUpNowQuestion` | de | K | Matches English; 'Gedächtnis' matches stepMemory and Chatsprache matches stepChatLanguage. |  |
| `onboarding.setUpNowQuestion` | es | K | Matches English question; terms memoria and idioma del chat fit. |  |
| `onboarding.setUpNowQuestion` | vi | K | Matches English; natural question form. |  |
| `onboarding.showKey` | ko | K | Matches en; pairs with 숨기기 and the adjacent key field gives context. |  |
| `onboarding.showKey` | ja | K | Matches English; 表示 is a clear toggle label next to the key field. |  |
| `onboarding.showKey` | cn | K | 显示 reads as show key beside key field; matches English. |  |
| `onboarding.showKey` | zh-Hant | K | 顯示 reads as show action for the toggle button, pairs with 隱藏. |  |
| `onboarding.showKey` | de | K | 'Anzeigen' reads as show beside key field; pairs with Ausblenden. |  |
| `onboarding.showKey` | es | K | 'Mostrar' pairs with 'Ocultar'; adjacent key field gives context. |  |
| `onboarding.showKey` | vi | K | Short button, reads as show/hide key beside the field. |  |
| `onboarding.skip` | ko | K | Standard label matching en; discard behavior is not claimed by en either. |  |
| `onboarding.skip` | ja | K | Matches English button label. |  |
| `onboarding.skip` | cn | K | 跳过 matches English; it discards persona entries as the English does. |  |
| `onboarding.skip` | zh-Hant | K | 略過 matches English and sibling skipSetup. |  |
| `onboarding.skip` | de | K | Matches English button label. |  |
| `onboarding.skip` | es | K | 'Omitir' matches English and es skip convention. |  |
| `onboarding.skip` | vi | K | Standard label matching English. |  |
| `onboarding.skipSetup` | ko | K | Matches en button label. |  |
| `onboarding.skipSetup` | ja | K | Matches English button label. |  |
| `onboarding.skipSetup` | cn | K | 跳过设置 matches English button. |  |
| `onboarding.skipSetup` | zh-Hant | K | Matches English button label. |  |
| `onboarding.skipSetup` | de | K | Matches English; consistent with 'Einrichtung starten'. |  |
| `onboarding.skipSetup` | es | K | Matches English button label. |  |
| `onboarding.skipSetup` | vi | K | Matches English; 'thiết lập' consistent with setUpLater. |  |
| `onboarding.startSetup` | ko | K | Matches English, short button label. |  |
| `onboarding.startSetup` | ja | K | Matches English; standard button wording. |  |
| `onboarding.startSetup` | cn | K | Matches English; short primary button label. |  |
| `onboarding.startSetup` | zh-Hant | K | Matches English; button label consistent with 設定 terminology. |  |
| `onboarding.startSetup` | de | K | Matches English; clear button label. |  |
| `onboarding.startSetup` | es | K | Matches English; standard button wording. |  |
| `onboarding.startSetup` | vi | K | Matches English; button label effective and consistent with vi thiết lập terms. |  |
| `onboarding.stepChatLanguage` | ko | K | Matches English; names chat processing language, not UI language. |  |
| `onboarding.stepChatLanguage` | ja | K | Matches English and the chat-processing-language meaning. |  |
| `onboarding.stepChatLanguage` | cn | K | Matches English and the chat-processing-language meaning. |  |
| `onboarding.stepChatLanguage` | zh-Hant | K | Matches English; names the chat language step correctly. |  |
| `onboarding.stepChatLanguage` | de | K | Matches English; 'Chatsprache' is the standard compound. |  |
| `onboarding.stepChatLanguage` | es | K | Matches English and the chat-language meaning. |  |
| `onboarding.stepChatLanguage` | vi | K | Matches English; names the chat processing language, not UI language. |  |
| `onboarding.stepMemory` | ko | K | Matches English and the step label convention; effective. |  |
| `onboarding.stepMemory` | ja | K | Matches English label; conventional term, effective in rail and review row. |  |
| `onboarding.stepMemory` | cn | K | Consistent with cn option label 记忆功能 on the same step; matches English. |  |
| `onboarding.stepMemory` | zh-Hant | K | Matches English and the file's 記憶 term for memory elsewhere. |  |
| `onboarding.stepMemory` | de | K | Heading is a context-size preset; Gedächtnis matches the de memory setting term, and Speicher could read as disk storage. Not an inconsiste... |  |
| `onboarding.stepMemory` | es | K | Matches English 'Memory'; consistent with other locales and the step's label. |  |
| `onboarding.stepMemory` | vi | K | Matches English 'Memory'; 'Bộ nhớ' is the vi term used elsewhere (bộ cài đặt sẵn của bộ nhớ). |  |
| `onboarding.stepOf` | ko | K | Interpolations intact, natural Korean word order for step n of N. |  |
| `onboarding.stepOf` | ja | K | Matches English and interpolations intact; how readers speak 'n/N' is unproven, and the alternative is taste. No named rule applies. |  |
| `onboarding.stepOf` | cn | K | Interpolations intact; natural 第 N 步，共 M 步 form. |  |
| `onboarding.stepOf` | zh-Hant | K | Interpolations intact, natural 第 N 步，共 M 步 order, name appended. |  |
| `onboarding.stepOf` | de | K | Interpolations intact; 'Schritt n von N · name' matches English. |  |
| `onboarding.stepOf` | es | K | Matches English, all three interpolations kept. |  |
| `onboarding.stepOf` | vi | K | Matches English, interpolations intact; 'Bước n/N' is natural Vietnamese and the screen-reader concern is unproven. Alternative is taste. |  |
| `onboarding.stepReview` | ko | K | Matches English; step name label. |  |
| `onboarding.stepReview` | ja | K | Matches English; short rail label. |  |
| `onboarding.stepReview` | cn | K | 确认 is an acceptable step name for the review-before-finish step. |  |
| `onboarding.stepReview` | zh-Hant | K | Short step name; 確認 is acceptable for the final check-answers step. |  |
| `onboarding.stepReview` | de | K | Matches English 'Review' and is natural as a step label; noun-versus-infinitive preference is taste only, no named rule. |  |
| `onboarding.stepReview` | es | K | Matches English; fine as a step name. |  |
| `onboarding.stepReview` | vi | K | 'Xem lại' fits a review step name; no unguaranteed claim. |  |
| `onboarding.stepUse` | ko | K | Korean 사용 목적 already resolves the ambiguous English 'Use' as intended purpose; effective as step and row label. |  |
| `onboarding.stepUse` | ja | K | 用途 correctly conveys intended use, avoiding the English ambiguity. |  |
| `onboarding.stepUse` | cn | K | 用途 correctly renders intended use; clearer than bare English. |  |
| `onboarding.stepUse` | zh-Hant | K | 用途 renders the intended-use meaning; avoids the verb ambiguity noted in English. |  |
| `onboarding.stepUse` | de | K | 'Verwendung' reads as the intended-use noun, avoiding the verb ambiguity of English 'Use'. |  |
| `onboarding.stepUse` | es | K | Matches English; 'Uso' reads as a noun label. English bare 'Use' is ambiguous. |  |
| `onboarding.stepUse` | vi | K | 'Mục đích' (purpose) resolves the ambiguous English 'Use' correctly as a noun label. |  |
| `onboarding.stepWelcome` | ko | K | Matches English step title. |  |
| `onboarding.stepWelcome` | ja | K | Matches English step title. |  |
| `onboarding.stepWelcome` | cn | K | Matches English. |  |
| `onboarding.stepWelcome` | zh-Hant | K | Matches English step title. |  |
| `onboarding.stepWelcome` | de | K | Matches English step name. |  |
| `onboarding.stepWelcome` | es | K | Matches English; natural step name. |  |
| `onboarding.stepWelcome` | vi | K | Matches English step name. |  |
| `onboarding.tokenSizes` | ko | K | Interpolations intact; trailing 토큰 covers both figures, avoiding the English unit ambiguity. |  |
| `onboarding.tokenSizes` | ja | K | Both figures and unit preserved; clear in ja. |  |
| `onboarding.tokenSizes` | cn | K | Matches English, interpolations intact; token term as used elsewhere in cn. |  |
| `onboarding.tokenSizes` | zh-Hant | K | Matches English, placeholders intact, token term consistent with file; English unit gap is a source matter. |  |
| `onboarding.tokenSizes` | de | K | Matches English as it stands and keeps both interpolations; the unit and limit ambiguity is an English issue. |  |
| `onboarding.tokenSizes` | es | K | Mirrors English structure and keeps both interpolations; the unit ambiguity comes from the English source. |  |
| `onboarding.tokenSizes` | vi | K | Both interpolations kept; matches English meaning and vi 'token' usage. |  |
| `onboarding.useBoth` | ko | K | Matches English option label. |  |
| `onboarding.useBoth` | ja | K | Matches English option label. |  |
| `onboarding.useBoth` | cn | K | Matches English. |  |
| `onboarding.useBoth` | zh-Hant | K | Matches English option label. |  |
| `onboarding.useBoth` | de | K | Matches English option label. |  |
| `onboarding.useBoth` | es | K | Matches English as a radio label. |  |
| `onboarding.useBoth` | vi | K | Matches English; short radio label. |  |
| `onboarding.useStories` | ko | K | Matches English option label. |  |
| `onboarding.useStories` | ja | K | Matches English, consistent with ロールプレイ term. |  |
| `onboarding.useStories` | cn | K | Matches English. |  |
| `onboarding.useStories` | zh-Hant | K | Matches English option label. |  |
| `onboarding.useStories` | de | K | Matches English option label. |  |
| `onboarding.useStories` | es | K | Matches English; 'rol' is established Spanish for roleplay. |  |
| `onboarding.useStories` | vi | K | Matches English; 'nhập vai' is the standard roleplay term. |  |
| `onboarding.useTitle` | ko | K | Matches English question, polite register consistent with onboarding. |  |
| `onboarding.useTitle` | ja | K | Matches English question, polite register consistent with neighbours. |  |
| `onboarding.useTitle` | cn | K | Matches English; register consistent (你). |  |
| `onboarding.useTitle` | zh-Hant | K | Matches English question; 您 consistent with file's polite register. |  |
| `onboarding.useTitle` | de | K | Formal Sie, consistent with the welcome flow; matches English. |  |
| `onboarding.useTitle` | es | K | Matches English; tú register consistent with other Spanish onboarding strings. |  |
| `onboarding.useTitle` | vi | K | Matches English question; consistent 'bạn' register. |  |
| `onboarding.useTools` | ko | K | Matches English option label. |  |
| `onboarding.useTools` | ja | K | Matches English option label. |  |
| `onboarding.useTools` | cn | K | Matches English. |  |
| `onboarding.useTools` | zh-Hant | K | Matches English option label; 助理 consistent. |  |
| `onboarding.useTools` | de | K | Matches English option label. |  |
| `onboarding.useTools` | es | K | Matches English. |  |
| `onboarding.useTools` | vi | K | Matches English; 'công cụ' is the consistent term. |  |
| `onboarding.welcomeLead` | ko | K | Matches English; greeting-area friendly voice allowed (MC-5633). |  |
| `onboarding.welcomeLead` | ja | K | Faithful to English including 'any of this'; polite register matches. |  |
| `onboarding.welcomeLead` | cn | K | Faithful to English; brand-voice greeting area (MC-5633). |  |
| `onboarding.welcomeLead` | zh-Hant | K | Matches English meaning; 請 before imperative is standard register. |  |
| `onboarding.welcomeLead` | de | K | Matches English meaning and Sie register; the vagueness of 'any of this' is an English issue. |  |
| `onboarding.welcomeLead` | es | K | Faithful to English, tú register; the vague 'all this' is inherited from English (minor). |  |
| `onboarding.welcomeLead` | vi | K | Faithful to English including its scope; brand greeting voice is allowed (MC-5633). |  |
| `onboarding.welcomeTitle` | ko | K | Matches English welcome heading. |  |
| `onboarding.welcomeTitle` | ja | K | Matches English greeting (brand voice, MC-5633). |  |
| `onboarding.welcomeTitle` | cn | K | Matches English greeting. |  |
| `onboarding.welcomeTitle` | zh-Hant | K | Matches English greeting; brand voice allowed (MC-5633). |  |
| `onboarding.welcomeTitle` | de | K | Matches English; friendly greeting allowed by MC-5633. |  |
| `onboarding.welcomeTitle` | es | K | Matches English; gender-neutral greeting. |  |
| `onboarding.welcomeTitle` | vi | K | Matches English greeting; brand voice allowed. |  |
| `onboarding.whereKey` | ko | K | Matches English disclosure label. |  |
| `onboarding.whereKey` | ja | K | Matches English disclosure label. |  |
| `onboarding.whereKey` | cn | K | Matches English; 密钥 is the term used in neighbouring cn key strings. |  |
| `onboarding.whereKey` | zh-Hant | K | Matches English; 金鑰 is the file's term for key. |  |
| `onboarding.whereKey` | de | K | Matches English disclosure label; 'Schlüssel' is the term for API keys here. |  |
| `onboarding.whereKey` | es | K | Matches English; 'clave' consistent with 'clave de API' elsewhere. |  |
| `onboarding.whereKey` | vi | K | Matches English; 'khóa' is the vi term for key (khóa API) elsewhere. |  |
| `onboarding.yes` | ko | K | Matches English; context-free answer for both questions. |  |
| `onboarding.yes` | ja | K | Standard Yes label; meaning comes from the legend. |  |
| `onboarding.yes` | cn | K | Context-free radio label, matches English. |  |
| `onboarding.yes` | zh-Hant | K | Standard Yes label, works for both questions. |  |
| `onboarding.yes` | de | K | Matches English; context comes from the question legend. |  |
| `onboarding.yes` | es | K | Correct for both questions. |  |
| `onboarding.yes` | vi | K | 'Có' is the standard Yes answer for both yes/no questions. |  |
| `partialEdit.editButtonTooltip` | ko | K | Matches English; 수정 is a suitable icon tooltip. |  |
| `partialEdit.editButtonTooltip` | ja | K | Matches English; 編集 is the established term. |  |
| `partialEdit.editButtonTooltip` | cn | K | Matches English; sibling 删除 same style. |  |
| `partialEdit.editButtonTooltip` | zh-Hant | K | Matches English; 編輯 is the standard term. |  |
| `partialEdit.editButtonTooltip` | de | K | Matches English; short effective tooltip. |  |
| `partialEdit.editButtonTooltip` | es | K | Matches English; short tooltip. |  |
| `partialEdit.editButtonTooltip` | vi | K | 'Chỉnh sửa' matches English and the vi edit term. |  |
| `settingsShellHkAria` | ko | K | Matches English, interpolations intact, concise aria label. |  |
| `settingsShellHkAria` | ja | K | Matches English, interpolations intact, concise aria label. |  |
| `settingsShellHkAria` | cn | K | Interpolations intact; 快捷键 and Enter instruction match English. |  |
| `settingsShellHkAria` | zh-Hant | K | Matches English, both interpolations intact, 快速鍵 term consistent. |  |
| `settingsShellHkAria` | de | K | Matches English, interpolations intact, impersonal wording avoids du/Sie conflict. |  |
| `settingsShellHkAria` | es | K | Matches English, both interpolations kept, tú register consistent. |  |
| `settingsShellHkAria` | vi | K | Name and chord interpolations intact; matches English; 'phím tắt' standard. |  |
| `settingsShellHkAriaNone` | ko | K | Matches English, interpolation intact. |  |
| `settingsShellHkAriaNone` | ja | K | Matches English, interpolation intact. |  |
| `settingsShellHkAriaNone` | cn | K | 未设置 matches visible settingsShellHkUnbound. |  |
| `settingsShellHkAriaNone` | zh-Hant | K | Matches English, interpolation intact. |  |
| `settingsShellHkAriaNone` | de | K | Matches English, interpolation intact, consistent with the sibling key. |  |
| `settingsShellHkAriaNone` | es | K | Matches English, interpolation kept. |  |
| `settingsShellHkAriaNone` | vi | K | Name interpolation intact; matches English; 'chưa đặt' consistent with set/not set. |  |
| `setup.welcome` | ko | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | ja | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | cn | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | zh-Hant | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | de | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | es | D | no call site (MC-5632), reported not edited |  |
| `setup.welcome` | vi | D | no call site (MC-5632), reported not edited |  |
| `sidebarWelcome` | ko | K | Matches English; home greeting keeps friendly voice (MC-5633). |  |
| `sidebarWelcome` | ja | K | Matches English greeting (brand voice, MC-5633). |  |
| `sidebarWelcome` | cn | K | Matches English greeting (MC-5633 brand voice). |  |
| `sidebarWelcome` | zh-Hant | K | Matches English greeting; brand voice allowed (MC-5633). |  |
| `sidebarWelcome` | de | K | Matches English; greeting voice kept per MC-5633. |  |
| `sidebarWelcome` | es | A | Inconsistent term: masculine 'Bienvenido' vs the gender-neutral onboarding.welcomeTitle wording used for the same greeting. | ¡Bienvenido a RisuTanium! -> ¡Te damos la bienvenida a RisuTanium! |
| `sidebarWelcome` | vi | K | Matches English greeting; brand voice allowed (MC-5633). |  |
| `sidebarWelcomeHint` | ko | K | Uses 캐릭터, the UI term; English 'bot' is the inconsistent side. |  |
| `sidebarWelcomeHint` | ja | A | Inconsistent term: ja UI uses キャラクター (about 317 uses) for the object, ボット is rare, and other locales say character. | ボットを選択してチャットを開始してください -> キャラクターを選択してチャットを開始してください |
| `sidebarWelcomeHint` | cn | K | 角色 is the UI term for character; English 'bot' is the inconsistent side. |  |
| `sidebarWelcomeHint` | zh-Hant | K | Uses 角色 like the rest of the UI; consistent with English meaning. |  |
| `sidebarWelcomeHint` | de | K | Uses 'Charakter', the UI term across de; matches the intended meaning. |  |
| `sidebarWelcomeHint` | es | K | Uses 'personaje', consistent with the UI term; English 'bot' is the inconsistent side. |  |
| `sidebarWelcomeHint` | vi | K | Uses 'nhân vật', the UI term for character; English 'bot' is the inconsistent side. |  |
| `studioTgEditInStudioA11y` | ko | K | Matches English meaning; terse accessible name consistent with visible label. |  |
| `studioTgEditInStudioA11y` | ja | K | Matches English; accurate aria label for the Studio link. |  |
| `studioTgEditInStudioA11y` | cn | K | Consistent with visible label 在 Studio 中编辑; matches English. |  |
| `studioTgEditInStudioA11y` | zh-Hant | K | Matches English; 開關 consistent with toggle term. |  |
| `studioTgEditInStudioA11y` | de | K | Matches English; 'Schalter' is the de toggle term. |  |
| `studioTgEditInStudioA11y` | es | K | Matches English; 'interruptores' is the es term for toggles throughout. |  |
| `studioTgEditInStudioA11y` | vi | K | 'công tắc' is the vi term for toggle used across chat shell strings; matches English. |  |
| `uiCommon.licenseTooltip` | ko | K | Matches English, {name} preserved; claim is the app's own statement. |  |
| `uiCommon.licenseTooltip` | ja | K | Matches English, {name} preserved, claim identical to the source. |  |
| `uiCommon.licenseTooltip` | cn | K | Faithful to English, {name} preserved. |  |
| `uiCommon.licenseTooltip` | zh-Hant | K | Matches English, {name} intact, no added claim. |  |
| `uiCommon.licenseTooltip` | de | K | Matches English and keeps {name}; the claim wording is an English issue. |  |
| `uiCommon.licenseTooltip` | es | K | Matches English, {name} kept. |  |
| `uiCommon.licenseTooltip` | vi | K | {name} placeholder kept; faithful to English with no added claim. |  |
