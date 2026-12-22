STATUS: DONE
Keys added to ko ja cn zh-Hant de es vi (5 each, CRLF kept): manager.folders.removeEndsUndo, removeAllEndsUndo, recentChangesFor(name); workspaces.folderUndoThisReplyIn ({name} literal), folderUndoNoGrant.
Test: node node_modules/vitest/vitest.mjs run src/lang -> 17 files, 356 tests passed.
Low confidence: ja folder spelling (フォルダー in manager section, フォルダ in workspaces section, matching siblings); vi removeEndsUndo uses "Gỡ" like sibling removeAll.
F1: ja recentChangesFor now `最近のフォルダの変更: ${name}`; localeParity 7 passed; no bare LF.
