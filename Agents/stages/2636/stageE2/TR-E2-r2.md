STATUS: DONE

key: utility.manager.folders.autoRow (src/lang/ko.ts)
old: `묻지 않는 답변당 새 파일 수: ${count}`
new: `묻지 않고 추가하는 답변당 새 파일 수: ${count}`

Neighbours autoToggle "묻지 않고 새 파일 추가" and autoCountLabel "답변당 새 파일 수" unchanged; new text is consistent with them.
Placeholder unchanged. CRLF intact (LF=8287, CRLF=8287).
Test: node node_modules/vitest/vitest.mjs run src/lang -> 17 files, 356 tests passed.
