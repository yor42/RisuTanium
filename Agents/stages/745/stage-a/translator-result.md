STATUS: DONE

LOCALES x KEYS: 4 keys (Remove, RemoveName, RowRemoved, RowRestored) inserted after studioScriptsUnreadableRow in cn, zh-Hant, ja, vi, de, es, ko. Each file +4 lines; all files CRLF (preserved). ja uses bare keys, others quoted.

Strings (Remove / RemoveName / RowRemoved / RowRestored):
- cn: 移除 / 移除第 ${n} 项 / 已移除“${name}” / 触发器已恢复
- zh-Hant: 移除 / 移除第 ${n} 項 / 已移除「${name}」 / 觸發器已還原
- ja: 削除 / 項目${n}を削除 / 「${name}」を削除しました / トリガーを復元しました
- vi: Xóa / Xóa mục ${n} / Đã xóa "${name}" / Đã khôi phục trigger
- de: Entfernen / Eintrag ${n} entfernen / „${name}“ entfernt / Trigger wiederhergestellt
- es: Quitar / Quitar elemento ${n} / Se quitó "${name}" / Activador restaurado
- ko: exactly the proposals (제거 / `${n}번 항목 제거` / `"${name}" 제거함` / 트리거 복원함)

PRE-EXISTING DIFFS: none seen in locale files before edit. CONFLICTS: none.
EN SOURCE ISSUES: none. Korean: nearby ko uses 트리거 and 항목, consistent with proposals.
LOW-CONFIDENCE: es "Quitar" vs "Eliminar" (matches nearby "activador" term); ja/vi short button labels.
VERIFICATION: node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts: 1 file, 7 tests passed. pnpm check not run (not requested).
