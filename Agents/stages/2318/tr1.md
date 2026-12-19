STATUS: DONE

# schedui tr1

Files: src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts. Each got the scheduledRuns group (all keys, same signatures) right after reminders, plus the two renamed values (settingsShellPageReminders, reminders.title). CRLF preserved (CR==LF counts verified).

Terms:
- ko: 예약 실행 (group), 일시중지/재개, 다시 켜기 (matches reminders.turnOnAgain), 유틸리티 대화, 프리셋, 어시스턴트. Title: 리마인더 및 예약 실행.
- cn: 定时运行; Utility = 工具 (existing chatShellUtility); 预设; 重新开启.
- zh-Hant: 排程執行; 工具; 預設集; 重新開啟.
- ja: スケジュール実行; ユーティリティ; プリセット; もう一度オンにする.
- vi: "Lượt chạy theo lịch"; Tiện ích; "cài đặt trước" (existing preset term); Bật lại.
- de: Geplante Ausführungen; Utility = "Werkzeuge" (matches chatShellUtility); Voreinstellung; Wieder einschalten; Sie-form.
- es: Ejecuciones programadas; "Utilidad"; preset; Volver a activar; tú-form.
- limitsInForce minutes plural: de and es use the same ternary as en; others have no plural.

Maintainer's eye / low confidence:
- ko: "지난 실행: {when} 완료/실패/..." for "Last: done {when}" (en fragment order is odd; ko reads naturally). runsWith "${preset}(으)로 실행" (particle hedge). "Schedule" button = 예약.
- de repeatWeeklyOn "Jeden ${days}" and es "Cada ${days}": grammatical gender/number depends on what `days` contains (flag caller; in de "Jeden Mo, Di" is acceptable but "Jeden" is masculine accusative). ja "毎週 ${days}" fine.
- de empty: "Werkzeuge-Unterhaltung" and „Planen“ quoting; es "conversación de Utilidad".
- zh/ja/ko "Last: missed" uses 已错过/見逃し/놓침 matching reminders sectionMissed.
- en source: lastRunning "Last: started" is a fragment; "Last: done {when}" word order forces English composition (flag at caller). failMaxSchedules has no singular (max is >1 presumably).
- Pre-existing locale diffs: none seen (git diff for lang limited to en.ts before my edits).

Verification: node node_modules/vitest/vitest.mjs run src/lang -> 17 files, 320 tests passed (localeParity included). pnpm check -> 0 errors, 9 warnings (pre-existing svelte/tsconfig warnings, none in lang).
