# S7 PC rows of PR 2 (#2587), 2026-12-27

Desktop debug build of `ecaad367d` with its own identifier; no desktop Rust code changed after it. The page was served from the worktree at `bc86c5d25`, for P2-3 at `d4116e4d1`. Two new profiles with made-up data (A "Desktop", B "Laptop"; 4 characters, 20 images of 16 KB) and one local folder. One app of this kit at a time. The installed apps' profiles had the same file counts and newest write times before and after. Everything was done through the pages; only the ages in the test record were moved back by script.

| Row | Observed | Result |
|---|---|---|
| P2-1, clean-up | A sync file cut in half, a stray in `snapshots` and a file of a person's own in the folder's root. Before it was due nothing was offered. Then only the move of the cut sync was offered, with the deletes closed; it went to `risutanium-set-aside`. Later the stray and two unused pack pairs were offered and deleted. The person's own file was never offered. Cancel had the focus each time | PASS |
| P2-1, Check and repair | One byte of a 331 KB image pack flipped: "1 damaged or missing file was repaired.", one new pack pair, nothing deleted. The next Check: "All 89 files are fine." Cancel was offered while saving and checking, and locked before the repair | PASS |
| P2-2 | The saved list has the same 10 lines as the log. A place inside the app data was refused with its reason and nothing was written there | PASS |
| P2-3, password | On A a wrong current password was refused, the form came back with empty fields; then changed, and one key file, the new one, was in the folder. On B the old password was refused and the new one opened the folder | PASS |
| P2-3, name | "Change this PC's name" ended with "Saved." The question on B still named the older sync "Desktop", as the form says | PASS |
| P2-3, forget | Escape kept the folder. The confirm took B back to "Choose a folder"; the folder's files and B's data were unchanged. The same folder chosen again with the new password: "Up to date.", nothing changed | PASS |

## Found by the rows and corrected in this PR

1. The result of a Sync says to open "Clean up" to see the files, and the list did not mention them while they were not due. It now says that they are kept for a while (also A-E4 of the review).
2. After the only damaged sync was moved, the result still said that the folder has files this PC can't read.

## Seen on the way

- An image that no chat refers to is not uploaded. That is the rule of the portable tree, not a fault.
- With hot reload off, Vite can re-bundle its dependencies on the first visit and leave a page with two copies of Svelte ("reading 'nodes'"). Restart the app once.
- "Restart now" starts a new process: a script that keeps the old process id no longer finds the folder dialog.

## Not run

The corrected texts and the first-line position of the boxes on screen; the undo of a move by hand through the pages (S6 row D6 did it); Cancel during a long Check; a real sync app; a screen reader; the other languages on screen.
