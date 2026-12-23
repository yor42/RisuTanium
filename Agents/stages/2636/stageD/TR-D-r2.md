# TR-D-r2
Status: DONE. Only de.ts and ja.ts edited (python exact replacement, line endings kept).
## de (utility.manager.folders): Genehmigung(en) -> Freigabe(n)
savedApprovals: Gespeicherte Freigaben
removeSavedChangesFor: Gespeicherte Freigabe für Dateiänderungen entfernen: ${name}
removeSavedDeletesFor: Gespeicherte Freigabe für Dateilöschungen entfernen: ${name}
savedRemovedNotKept: Freigabe vorerst entfernt, ...
announceSavedRemoved: Gespeicherte Freigabe entfernt.
endsAlways / removeAllEndsAlways: "... gespeicherten Freigaben entfernt."
savedChanges/savedDeletes had no Genehmigung (unchanged). Old text = same with Genehmigung(en). "waitingApproval" (Wartet auf Genehmigung, line 6759) not in scope, unchanged.
## ja: toolApprovalGrantChangesNote / toolApprovalGrantDeletesNote
old: 「常に」は、削除する、フォルダーのアクセスを変更する、...
new: 「常に」は、許可を解除する、フォルダーのアクセスを変更する、...
(Deletes note's second clause 'ファイルの削除をオフにする' unchanged.) Low confidence: none significant.
## Verification
node 22 vitest run src/lang + ManagerAssistantFolders.svelte.test.ts: 18 files, 395 tests passed.
