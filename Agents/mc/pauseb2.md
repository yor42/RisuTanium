# #2601 rulings (ticket session pauseb2, 2026-12-26)

Source: maintainer answers through AskUserQuestion in the pauseb2 session, 2026-12-26, before Gate 1. Ticket #2601 (durable pause, build stage B2). MC block 16780..16789. Quoted text is the option the maintainer picked.

### MC-16780 — #2601: a page in the background keeps checking for waiting questions, 2026-12-26

Kind: product ruling

- Question: the notification of MC-14707 can only come from an open page in a computer browser, and a background tab stops checking the server.
- Ruling: "Check in background": "About once a minute, and only while a schedule uses "pause and ask me". The notification then reaches you in another tab or program, as long as a page is still open."
- Rejected: only while a page is visible, with background delivery left to web push (#2459); never.

### MC-16781 — #2601: a waiting question shows in the scheduled runs list and in a notice that stays, 2026-12-26

Kind: product ruling

- Ruling: "List and staying notice": "The scheduled runs list in Settings shows it with an Answer button. In addition, a notice with Answer stays on any screen until you answer or close it."
- Rejected: the list and a badge only; also a line in the schedule's conversation.

### MC-16782 — #2601: closing the answer window without a choice keeps the question waiting, 2026-12-26

Kind: product ruling

- Ruling: "Keep waiting": "Only the Deny button denies. You can look at the change and decide later, until the time limit."
- Effect: replaces the line "any other answer counts as deny" of `Agents/stages/2323/DESIGN.md` section E. The approval window of a chat still denies when it is closed.
- Rejected: closing denies.

### MC-16783 — #2601: the answer window offers "always" for the assistant's file changes, 2026-12-26

Kind: product ruling

- Ruling: "Offer it": "One press approves this change and turns the setting on. Later file changes by this assistant, scheduled or in chat, then run without asking, up to the existing limit for each reply."
- Effect: replaces "a folder card gets no `always`" of `Agents/stages/2323/DESIGN.md` section E. The setting is the assistant's existing one.
- Rejected: building it later; never.

### MC-16784 — #2601: choosing "pause and ask me" asks for the notification permission, 2026-12-26

Kind: product ruling

- Ruling: "Ask when chosen": "The browser's permission question appears once. If notifications are blocked or impossible there, the card says that you will see waiting questions only inside the app."
- Rejected: only the line on the card; nothing.

### MC-16785 — #2601: the notification shows the schedule's name, 2026-12-26

Kind: product ruling

- Ruling: "Show the name": ""A scheduled run is waiting for your answer", with the schedule's name below." It never shows the file or its content.
- Rejected: no name.

### MC-16786 — #2601: the time limit is one of five fixed choices, 2026-12-26

Kind: product ruling

- Ruling: "Fixed choices": "1 hour, 6 hours, 1 day, 3 days or 7 days." The default stays 24 hours (MC-14705).
- Rejected: a field for the number of hours.

### MC-16787 — #2601: the server run that never sends its message is fixed in this PR, 2026-12-26

Kind: product ruling

- Found in the manual try: on a Node server the request of a scheduled run holds the older conversation, but not the schedule's own message. It is in 0.1.4 and 0.1.5.
- Ruling: "In this PR": PR #3015 fixes it too, with its own test and review.
- Rejected: its own ticket and PR.
