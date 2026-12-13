### MC-11760 — #1833/#1854 PC batch, 2026-12-14: re-run narrowly on 8ca3aeb8b because src-tauri changed after the deskbatch pass

The staged brief predated PR #1973, which had already run every PC-runnable #1833 row and the #1854 capture on 753a78887; the MIME decision had shipped in #1850. Because #1985 (native `.rtb` export route) and later changes touched `src-tauri` afterwards, a narrow re-run of the affected rows was chosen. Asked by the pcbatch session; maintainer answer "Narrow re-run (Recommended)". Owed hardware and the signed-release legs are unchanged and ride on #515.

### MC-11761 — #1833/#1854 PC batch, 2026-12-14: native-dialog rows ran under "Away: run now"

The maintainer answered "Away: run now" to the question about pressing buttons in the app's own native Open/Save dialogs through window messages for this run only. Scope used: window messages to the app's own dialogs; no UIA dump, no folder listing; the page driven through CDP.
