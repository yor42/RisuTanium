# Manual try of #2611 + #2570, 2026-12-27

Stand: local Node server with a **production build**, a fake model on loopback (1000 tokens per request), headless Chrome, invented data, English UI. Build of 857143f11, so before the fix of Gate 2 finding F1 (a turn at the size limit, not touched by these rows). It differs from a release in two things: the model address points at the fake model, and a small hook exposes some modules and records notifications.

| # | Tried | Result |
|---|---|---|
| M1 | Three slots in one conversation, no page open; then a page is opened | Request 2 holds message and reply 1, request 3 holds 1 and 2, in order, before the run's own message. The page then imported three replies, once each, with their steps; the server's list was empty |
| M2 | Two pages in separate browser profiles plus the runner; four slots a minute apart, one of which asks before it writes a file (allowed on page one) | Every later request holds each earlier reply once, the paused run's too. Both pages show the same turns and the same token count, which equals the 28 requests made. No "changed elsewhere" question |
| M2, paused run | folder_list, folder_write (asked), folder_list | "Change made after you allowed it." once, and "Other tool steps (2)" below it |
| M3 | Closed line at 390 px width, keyboard, accessibility tree | Enter opens, Space closes, 44 px high, no sideways scrolling. Name "Other tool steps (2)" with an expanded state |
| M5 | Token cap reached by the first of three slots, no page open | Slots 2 and 3 were skipped with no model request while reply 1 was still waiting. Toast: "Scheduled run skipped: the conversation reached its token cap". Settings gives reason and remedy. After raising the cap the next slot ran |
| M4 | Server stopped 11 seconds before a slot (14:35) and started at 14:38, page closed | The slot ran once, at 14:41. The runner page needed no reload |

Seen, not caused by this PR: replies that used tools without streaming start with blank lines (#3072).

Not tried by hand: the length skip (`prompt-too-long`), an older server or an older page, the size limit of Gate 2 finding F1, a real provider, a phone, languages other than English, a real system notification.
