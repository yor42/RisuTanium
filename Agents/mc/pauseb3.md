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

MC-16914 to MC-16917 answer the open points of the grilling step (`Agents/stages/2602/GRILL.md`), asked before Gate 1.

### MC-16914 — #2602: a run that goes on may call an outside server again, with a warning in its note, 2026-12-26

Kind: product ruling

- Question: the run used an outside server, then asked about a file change. The live check did not test this case.
- Ruling: "Yes, with a warning": "The run is told which server it already used and not to repeat a call that sent something. It can read again and finish the task. Nothing in the app stops a second send if the model ignores this."
- Rejected: refusing equal calls; no continuation for such a run.

### MC-16915 — #2602: the schedule card says why a run of another model type gives no reply, 2026-12-26

Kind: product ruling

- Context given with the question: only the four request formats of the live check go on (Claude, Gemini, OpenAI Chat, OpenAI Responses, including other services that use the OpenAI Chat format).
- Ruling: "Say why": "The card says that this model type can't continue after your answer yet, so only the change is made and there is no reply."
- Rejected: stating only the effect; letting Vertex Gemini, Claude on Bedrock, Mistral and NanoGPT go on without a live check.

### MC-16916 — #2602: a run that ends without a reply after an allowed change shows the usual failure notice, 2026-12-26

Kind: product ruling

- Ruling: "Show a notice": "You see the usual "Scheduled run failed" notice in the app, as for other scheduled runs. The line in Settings still says that the run stopped to ask you."
- Rejected: also changing the line in Settings; the conversation only.

### MC-16917 — #2602: an old question may still be allowed after a newer run, and its window says so, 2026-12-26

Kind: product ruling

- Ruling: "Go on, but tell me": "The answer window says "This schedule has run again since", so you can choose Deny. If you allow it, the old run goes on and its reply comes after the newer one."
- Rejected: making only the change; no hint.

### MC-16918 — #2602: a run that goes on can be stopped with the Stop button, 2026-12-26

Kind: product ruling

- Ruling: "In this ticket": "You can stop such a run like any other. It adds a small change to how the server stores a stop request, with its own tests."
- Rejected: building it later; not wanted.

### Derived by the session, no ruling

- MC-16910 starts only once a run has gone on after an answer. A run that never asked behaves as before under "Always".
- MC-16911, "the same file change": every change that touches the denied file, and for a denied move both of its names.
