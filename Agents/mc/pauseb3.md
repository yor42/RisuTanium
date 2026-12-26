# #2602 rulings (ticket session pauseb3, 2026-12-26)

Source: maintainer answers through AskUserQuestion in the pauseb3 session, 2026-12-26, before the plan. Ticket #2602 (durable pause, build stage B3). MC block 16910..16919. Quoted text is the option the maintainer picked.

### MC-16910 — #2602: a further new file with a name of the model's own needs a yes, also with "Always" on, 2026-12-26

Kind: product ruling

- Question: in the live check both OpenAI models often wrote a second file when they had chosen the file name themselves. A saved "Always" would let that second file through without a question.
- Ruling: "Ask in that case": "If the run already made a file whose name is not in your schedule's message, another new file that your message does not name needs your yes, even with "Always" on. The question lists what the run already did. Files your message names are written without asking."
- Effect: narrows MC-16783 for this case only.
- Rejected: a question for every further new file; no extra question.

### MC-16911 — #2602: after Deny the run goes on without the change, 2026-12-26

Kind: product ruling

- Ruling: "Go on without it": "The run is told that this change was not allowed, does the rest of the task and replies. If it tries the same file change again, it is refused without asking you again."
- Rejected: ending the run, now or with a follow-up.

### MC-16912 — #2602: a question nobody answers in time ends the run, 2026-12-26

Kind: product ruling

- Ruling: "End the run": "As today: the change is not made, the conversation says that the time limit passed, and there is no reply. An old task does not start working again days later with nobody there."
- Rejected: going on as after Deny, now or with a follow-up.

### MC-16913 — #2602: one scheduled run asks at most three times, 2026-12-26

Kind: product ruling

- Ruling: "Up to 3 times": "Each question gets the full time limit and its own notification. A task with many file changes can choose "Always" instead." After the third, further changes that need a yes are skipped and reported in the reply.
- Rejected: up to 8 times; only once.
