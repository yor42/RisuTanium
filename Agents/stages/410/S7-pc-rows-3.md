# The owed S5 rows through the pages (#2587), 2026-12-27

Desktop debug build of `ecaad367d` with its own identifier (`...syncui2rows`); between it and `bfbe592d6` only version numbers and Android Kotlin changed under `src-tauri`. The page was served from the worktree at `bfbe592d6` (main with #3061 and #3068), without any change of PR 3. Three new profiles with made-up data (A "Desktop", B "Laptop", C "Tablet PC"; 3 characters, 3 inlays) and one local folder. One app at a time.

Everything the sync asks was answered through the pages. By script: the faults (an end of the process at a held native call, a deleted pack, the folder put back to an older copy), the edits, and a read-only look at the current syncs ("tips"). "Equals" compares a hash over character names, descriptions, chats and messages, not every setting.

| Row | Observed | Result |
|---|---|---|
| D4 | Two current syncs; the question named both PCs; "Use" on one, ended at `push_begin`. Next Sync: "An interrupted sync was finished.", no question, one tip, then "Up to date". B and C were not asked and equal A | PASS |
| D4b | As D4, ended at `push_verify` with the new root file present. Next Sync: "Up to date.", no question, one tip. B and C equal A | PASS |
| D10, one | Folder put back by one sync: "The folder went back to an older sync." Cancel had the focus and changed nothing; the next Sync asked again; "Keep this PC's data" gave one tip. B was not asked and equals A | PASS |
| D10, two | Folder put back to two older syncs: "The folder went back to older syncs.", both offered with their PC. Cancel changed nothing. "Use" of Tablet PC's: its data is here, one tip. Put back again, "Keep this PC's data": data unchanged, one tip | PASS |
| D15, choice half | A pack of C's new sync deleted, A changed too. "Use" said what is missing and replaced nothing. "Keep this PC's data" uploaded, one tip. C equals A | PASS |
| D16, finish | A's pull ended at `pull_landed`, after its commit; an `.rtb` restored. The question: "A sync was interrupted, and this PC's data was restored since.", with Laptop's name. Cancel changed nothing. "Finish that sync": B's data is here, one tip, B equals A | PASS |
| D16, mine | The same, "Keep this PC's data": the backup stays, one tip, B equals A | PASS |
| D17, mine | A's pull ended inside the plugin store: 2 of 5 records written. The store was then made unwritable: first Sync "1 file couldn't be replaced. Restart the app", second the question "These items can't be replaced on this PC". Keep: B's plugin data stayed whole. After the plugin on A wrote again: the store question; "This PC's copy" uploaded A's, B equals A | PASS |
| D17, synced | The same, "Synced copy": all 5 records came back on A | PASS |
| D18, `.bin` | Nothing pending, an older `.bin` of the same library restored. The question says that the data was replaced by a restored backup. Cancel changed nothing; "Upload this PC's data": one tip, B equals A | PASS |
| D18, restore point | The same with an in-app restore point | PASS |

## Differences from the plan's steps

- D17 writes through the storage class of the plugin API (`SafeLocalPluginStorage`), not through an installed plugin. The half write was made by stopping the page at the third record, the unwritable store by a `put` that throws. The later write was made on A, the PC with the half store.
- Backups and restores were started by calling the functions behind the Settings buttons, with the real file dialogs.
- D18 restored a `.bin` made by this build, not one of an older release.

## Runs that stopped or failed, and why

None was a fault of the app.

- D10 twice: the script looked for the Cancel of the progress card and for a button "Use Tablet PC's data"; a rolled back folder labels it "Use the sync from (date)" with the PC beneath.
- D16 once: a restore restarts the whole app, and the script held on to the closed page.
- D17 once, one check: it wanted `pull_side_started` as the last native call, but reads of the staged copy follow it. The check now wants no call that reports the store done, and the half-written store itself is read after the end.

Each was run again in full after the correction.

## Installed apps

The data folder of `co.aiclient.risu` had the same file counts and newest times before and after. For the installed RisuTanium the comparison proves nothing: it was updated at 15:24 and used by its owner between 15:33 and 16:09. The test app has another identifier and a redirected user folder, and no folder of its identifier appeared in the real one.

## Not run

A real sync app (D13), other languages on screen, a screen reader.
