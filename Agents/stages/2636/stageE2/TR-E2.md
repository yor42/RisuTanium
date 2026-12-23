STATUS: DONE (all 23 keys added to 7 locales; src/lang tests green)

LOCALES x KEYS: cn, de, es, ja, ko, vi, zh-Hant each got 23 keys: 4 toolApprovalAutoCreate*, 17 folders auto* / announceAuto*, steps.via['auto-create'], toolAudit.decision.autoCreate. Positions: after toolApprovalFileChangesLimitReached, after folders removeAllEndsAlways, after via server, after decision auto. CRLF preserved (0 LF-only lines in every file). Key quoting follows each neighbour line.

Judgement calls
- Consent wording: "asked because ..." strings say the call asks; "without asking" is permission, never "was created". Spent uses the allowance count as a limit of new files (de/es use a singular/plural ternary like en; cn/ja/ko/vi/zh-Hant have no plural).
- Terms reused: cn/zh-Hant 撤销/復原, 创建文件/建立檔案, Token 上限, 工具批准记录/工具核准記錄; de Rückgängig, Dateien erstellen, Token-Limit, Werkzeug-Freigabeprotokoll (formal Sie); es Deshacer, Crear archivos, límite de tokens, registro de aprobaciones de herramientas (impersonal); ja 元に戻す, ファイルの作成, トークン上限, ツール承認ログ; ko 실행 취소, 파일 만들기, 토큰 한도, 도구 승인 기록, 접근 권한 (matching toolApprovalGrant notes, not 액세스); vi Hoàn tác, Tạo tệp, Giới hạn token, nhật ký phê duyệt công cụ.
- "Create files" in autoLasts is quoted with escaped straight quotes in cn/de/es/vi, with 「」 in ja/zh-Hant, unquoted in ko (particle form); en leaves it unquoted.
- Korean uses 합니다 style as in the surrounding toolApproval strings.

PRE-EXISTING DIFFS: none in src/lang other than en.ts (the en.ts diff is the one assigned).
CONFLICTS: none.
EN SOURCE ISSUES: none blocking. Note autoLasts says "remove Create files" (en) while the control is a checkbox/label "Create files"; fine if callers show it as a toggle.
LOW-CONFIDENCE: es autoRaiseHint/autoOutOfRange (impersonal phrasing), de Spent (dative plural construction), ja Spent (上限N件 phrasing), vi "ô Hoàn tác" for "Undo slots".

VERIFICATION: node node_modules/vitest/vitest.mjs run src/lang -> 17 files, 356 tests passed. pnpm check not run.
