# TR-D
Status: DONE. 17 new keys + deleteSwitchLabel + folderPhoneNote in ko, cn, zh-Hant, vi, de, es, ja (script: scratchpad/folderD/data.py holds every string per locale; also see git diff -- src/lang/<locale>.ts).
Anchors: top keys after toolApprovalFileDeletesNote; folder keys after announceRemovedAll. Key quoting, LF, interpolations (limit, name) kept.
Remove words: ko 제거, cn/zh-Hant 移除, vi Gỡ, de entfernen, es Quitar, ja 削除 (match each locale's existing removeFor).
Low confidence: ja "削除する" for remove in notes (ja uses 削除 for both remove and delete); vi "phê duyệt" for approval; de "Freigabe" in notes vs "Genehmigung" in labels.
Tests: vitest src/lang 17 files/356 tests pass (incl localeParity). pnpm check: 0 errors, 9 warnings (pre-existing, unrelated).
