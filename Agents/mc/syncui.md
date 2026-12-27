# #410 S7 rulings (ticket session syncui, 2026-12-26)

Source: maintainer answers through AskUserQuestion in the syncui session, 2026-12-26, to the open questions of the independent ambiguity list (MC-778) and the sizing packet, before the plan was written. Ticket #2587 (#410 stage S7: sync folder pages, copy and locales). MC blocks 16930..16939 and 16960..16969 (from the PC rows on, 2026-12-27). Quoted text is the option the maintainer picked. A draft of the screens was sent with the questions; its wording is not ruled.

### MC-16930 — #2587: S7 ships as three PRs and the row stays hidden until the last, 2026-12-26

Kind: product ruling

- Ruling: "3 PRs, hidden": "PR 1: set-up, Sync and its questions. PR 2: clean-up, Check and repair, password change, forget. Both show only in development builds. PR 3 shows the row, after the test with MEGA and one other real sync app and the PC tests still owed from S5 have passed."
- Effect: row D13 is a condition of PR 3, not optional as DESIGN calls it. The owed rows are D4, D4b, D10, D15 (the choice half), D16, D17 and D18.
- Rejected: PR 3 without the owed S5 rows; showing the row earlier with the automatic delete switched off.

### MC-16931 — #2587: set-up asks for this PC's name, with the computer name filled in, 2026-12-26

Kind: product ruling

- Ruling: "Ask, prefilled": "Set-up asks once and suggests the Windows computer name. You can edit it, and change it later. Older syncs keep the old name."
- Rejected: an empty field; the computer name without a question.

### MC-16932 — #2587: a Sync covers the app, and only an upload or a Check can go on in the background, 2026-12-26

Kind: product ruling

- Ruling: "Background for uploads": "A progress card covers the app. While uploading and during Check, it offers \"Keep going in the background\". Never while another PC's data is being taken over."
- Rejected: always covering the app; always offering the background.

### MC-16933 — #2587: an upload and a Check can be canceled, a pull cannot, 2026-12-26

Kind: product ruling

- Ruling: "Cancel for uploads": "Upload and Check can be canceled. Taking over another PC's data cannot. Needs new code in the upload part."
- Rejected: Cancel only for Check; Cancel also during the download of a pull.

### MC-16934 — #2587: after a pull the result stays until the user restarts the app, 2026-12-26

Kind: product ruling

- Ruling: "Result, then Restart": "The result stays on screen with one button, \"Restart now\". The app cannot be used until then. If you close it there, the data is already in place."
- Rejected: restarting first and showing the result after the start; showing it only when something was left out or replaced.

### MC-16935 — #2587: the password is typed once per press of Sync, 2026-12-26

Kind: product ruling

- Question: whether an answer to a question of the same Sync needs the password again, given "typed on every run and never stored" (MC-12979).
- Ruling: "Once per Sync press": "Kept in memory only until this Sync ends, is canceled or the app closes. Never written anywhere. The same for one clean-up: list, then confirm."
- Rejected: typing it for every answer; a time limit on an open question.

### MC-16936 — #2587: the list of deletes can be saved as a file, 2026-12-26

Kind: product ruling

- Ruling: "Save it as a file": "A menu item on the sync page saves the list where you choose. Useful for a bug report, little extra screen." Answers obligation 4 of S6.
- Rejected: a page in the app; a later ticket; never.

### MC-16937 — #2587: the text names no sync app, 2026-12-26

Kind: product ruling

- Ruling: "None, \"your sync app\"": "Makes no promise about an app and needs no update when apps change."
- Rejected: naming the tested apps; naming all the kinds of MC-12979 item 13.

### MC-16938 — #2587: after a canceled "Keep this PC's data" the next Sync asks again, 2026-12-26

Kind: product ruling

- Asked after plan r1 (its question Q1). Ruling: "Ask again": "The next Sync shows the question again, in case you took the choice back. Parts already uploaded are kept and not sent twice. Exception: if the question was only about uploading after you restored a backup, the next Sync uploads without asking again. A crash still continues without a question."
- Effect: narrows the resume of a recorded choice (DESIGN 5.1.1) for a canceled upload only.
- Rejected: continuing without asking.
- Note (derived, not a ruling): Gate 1 round 1 (E1) read that the exception probably does not occur in the usual case. The record keeps the mark of the restore, so the next Sync asks again. That is the safer behavior; the plan's test settles which one happens.

### MC-16939 — #2587: Cancel at unsaved changes asks again, and removed parts by kind and number, 2026-12-27

Kind: product ruling

1. A person chose another PC's data, the app then found changes it couldn't save, and the person pressed Cancel. Ruling: "Ask again": "Cancel drops the unfinished sync, so the next Sync asks you again from the start. This matches what you chose for a canceled \"Keep this PC's data\". Small change in the sync engine; what was already downloaded may be downloaded again."
   - Rejected: continuing without a question, with a warning in the dialog.
2. The result of a pull that removed units the other PC couldn't read. Ruling: "Kind and number": "For example: \"2 task presets, alternative replies or saved conversations couldn't be read on Laptop. They are missing here now.\" No extra engine work." Settles what "names them" in MC-15730 means for the text.
   - Rejected: real names in this PR; the number now and names in a follow-up issue.
3. Cancel at "Not enough free space." while an unfinished pull is resumed (asked 2026-12-27). Ruling: "Ask again": "Cancel drops the unfinished sync, so the next Sync starts over. This matches your answer for Cancel at \"unsaved changes\". It needs a small engine change, and parts already downloaded may be downloaded again."
   - Rejected: going on without a question, with a line that says so; leaving it for a later ticket.

### MC-16960 — #2587: only opening a character must not count as a change, in a ticket of its own before the row shows, 2026-12-27

Kind: scope cut

- Asked after the PC rows of PR 1: opening a character changes its `lastInteraction` time, and the next Sync uploads. On two PCs this leads to a question although nothing was edited.
- Ruling: "Own ticket, before the row shows": "Only opening a character no longer counts as a change. A separate ticket with its own review, because it changes how the sync engine compares data. The third PR, which shows the row, waits for it."
- Deferred part: #3051.
- Rejected: the fix in PR 1; showing the row without it and fixing it later; never.

### MC-16961 — #2587: the row shows in both Settings screens, 2026-12-27

Kind: product ruling

- Ruling: "Show it in both screens": "The third PR also adds the same row to the old \"Backup & Files\" page. Small addition, same texts and same flow."
- Rejected: only in the new Settings screen; building it later.
