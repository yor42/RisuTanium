# #2461 part 5, paused runs on a server: rows in the running app

2026-12-29, Windows 11, code of `9abfa10e0`. `server/node/server.cjs` on 127.0.0.1 with an empty save folder of its own, the Vite dev server in front of it, headless Chrome with separate contexts: the user's page, a second window and a paired hidden browser. Model: a fake on 127.0.0.1. All data is made up.

| Row | Result |
|---|---|
| L1, suggest, ask, server restarted while the question waits, Allow, no page open at the end, then a visit | Nothing had changed before the visit. After it the persona and the description had the new text, both cards said "Applied" |
| L2, the same with Deny, then a reply | The change was made. The page was open |
| L3, Allow, then a second suggestion | Both changes were made. The note to the model named the earlier suggestion |
| L4, server restart while waiting | L1 to L3 all had one; no call, reply or card was lost |
| L5, the switch turned off while the question waits | Nothing changed, the card stayed. Apply by hand worked, then Undo put the old text back |
| L6, the question expired | "Not changed. The time limit passed first." above the card, nothing changed, Discard worked |
| L7, two windows open | Each change was made once, the new character exists once, no "both changed" question |
| L8, two runs change the same persona text, answered in reverse order, no page open | The text of the run that asked later was in place (MC-17610). The other card said "a later run changed this too"; Apply on it put its text in |

After L8 the persona card of L1 said "Changed since, so it can't be undone here", as it should.

How some steps were done: a question was answered through the app's own command, L6 by editing the time limit in the made-up entry file, and chats were opened through the app's command instead of a tap.

Seen on the way, not caused by this change: after the server was killed and started again, answers were refused for about three minutes, until the killed server's schedule lock went stale (180 s). The answers worked afterwards.

Not covered here: a restore, a second record that can't be stored, an older version's page, a lost connection (automated tests cover the first, second and fourth), a built app, a container, Linux, a real provider, a second real device.
