# S7 PC rows of PR 1 (#2587), 2026-12-27

Desktop debug build of `7a259f96c` with its own identifier; the Rust code has not changed since. The page was served from `7c00fb95a`. Two profiles with made-up data (A "Desktop", B "Laptop"; several GB of images each) and one local folder. One app ran at a time. The installed apps' profiles had the same file counts and newest write times before and after. Everything was done through the pages, not through the sandbox.

| Row | Observed | Result |
|---|---|---|
| P1-1 | A set up and uploaded. B joined with its computer name filled in; a wrong password was asked again; the question named both PCs, times and differences; "Use Desktop's data", restart. Same content hash as A, and the next Sync said "Up to date". The card showed "Saving" and "Checking the folder" at once | PASS |
| P1-2 | Upload of 3 GB in the background, a message sent and a description edited meanwhile, the card opened again and canceled: "Upload canceled. The parts already uploaded are kept for the next Sync." The next Sync left all 140 finished pack files unchanged and sent the other 2.27 GB. The edit arrived on B (same hash) | PASS |
| P1-3 | "Keep this PC's data" canceled: the next Sync asked the same question. After a restored restore point: "Upload this PC's data?" with the line about the restore; canceled, and asked again with that line | PASS |
| P1-4 (a) | The plugin wrote its old value every second at the open result. The new value stayed, the next Sync said "Up to date" | PASS |
| P1-4 (b) | App ended between the landed pull and the first store write; "An interrupted sync was finished.", the new value stayed | PASS |
| P1-4 (c) | The question named "Plugin settings"; "Use the synced versions" gave the synced value in both plugin stores | PASS |
| P1-4 (d) | Control with the plugin gate taken out of the served page: the old value beat the synced one and was uploaded. So (a) to (c) prove the gate | loss as expected |
| P1-5 | At the result Escape, Tab and several Ctrl shortcuts did nothing, and a dropped card file was refused with an alert that can be closed. Window closed there: the data was in place at the next start | PASS |
| D11 | Clicks and typing during the pull and at the result entered nothing. An alert of another part could be read and closed, and the pull screen came back. A pull of 6 GB took about 4.5 min in the debug build | PASS |

## Differences from the plan's steps

- P1-4 (a): the result stayed open for 20 s, not a minute.
- P1-4 (b): counted on the second try. In the first, the test's own way of ending the app let the pull finish and then lost the browser's last `localStorage` writes, and A uploaded the old value. That is the known limitation MC-15734 (#2806), not the case this row is about. In the repeat only the `localStorage` store was still old, not the plugin's other store.
- P1-3, restore half: the first try restored a state equal to the last sync, and "Up to date" was right. Repeated with an older restore point.
- P1-5: the system-wide shortcut of the quick chat was not pressed.

## Seen on the way

1. Opening a character counts as a change: #3051, before PR 3 (MC-16960).
2. The row is only in the new Settings screen: PR 3 adds it to the old one (MC-16961).
3. After a pull without a question the result says "This PC now has the folder's data." and names no PC or time, because the engine's result carries none.
4. The dialogs were looked at in the light and the dark theme and at 200 % zoom: readable, the dialog scrolls.

## Not run

The system-wide shortcut, a screen reader, a look at the other languages on screen, real sync apps (D13), and the owed S5 rows D4, D4b, D10, D15 (choice half), D16, D17 and D18.
