# Manual try of #2601, 2026-12-26, commit b89965d37

Stand: local Node server, Vite dev server, fake model, one headless Chrome (app tab, and the runner page in its own context), invented data, English UI. `Notification` was a recording stand-in, because headless Chrome does not grant the permission: a real system notification and the browser's real permission question were NOT seen. The app page was a dev build, not a production build.

- S1 passed. File operations off: the choice is disabled with its reason. Picked twice: one permission request. 6 hours saved as `pause` / 6. The limits line changes with the choice.
- S2 passed, app tab hidden behind another tab: run due 18:01:00, question stored 18:01:01, one notification at 18:02:20 with the schedule's name only. None after a reload.
- S3 passed. The closed notice stayed closed; after a reload it came back; the list shows "Waiting for your answer until ..." and Answer.
- S4 passed. Escape kept the question waiting (`waiting`, no answer, no file). Allow once: "Allowed. Waiting ...", file written, row gone after 19 s, conversation line "Change made after you allowed it." with Undo.
- S5 passed. Deny: "Denied. ...", then "Not changed. You denied it.", no file change. The notice counted 3, then 2.
- S6 passed. Always: the file-changes setting is on, the change is made, the next run changed a file without asking. In a first try the file had been replaced by another allowed question: "Not changed. The file, or the way to undo the change, is no longer as it was ...", which is right.
- S7 passed. Workspace off: the reason line, no Allow once, no Always. Turned on and opened again: Allow once worked.
- Undo was pressed on an ordinary scheduled reply ("Restored 1 of 1 file"), not on a paused landing.
- Not tried: an expired question, a restore, two tabs with the same question, a production build.

Found, not caused by this change: on a Node server the request of a scheduled run does not hold the schedule's message. `scheduledRun.ts`: the runner page appends no user turn, and `produce` builds the request with `promptMessages(copy, saved, null)`. Seen in every run of this stand and in the log of the stand of #2600. The code is in 0.1.4 and 0.1.5 (since a9ef6fc6f, 2026-12-22).
