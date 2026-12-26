# #2600 rulings (ticket session pauseb1, 2026-12-25)

Source: maintainer answers through AskUserQuestion in the pauseb1 session, 2026-12-25. MC-16410 to MC-16415 were settled before any provider request went out, MC-16416 to MC-16419 with the results of the live check. The schedule approval in MC-16410 came through lane A's staging prompt. Ticket #2600 (durable pause, build stage B1). MC blocks 16410..16419 and 16500..16509. Quoted text is the option the maintainer picked.

### MC-16410 — #2600: durable pause B1 is scheduled, with one live provider check before the build, 2026-12-25

Kind: product ruling

- Ruling (as staged by lane A): the maintainer approved scheduling B1, knowing that it needs one live test with their own API key before the build.

### MC-16411 — #2600: the live check runs on four request formats, at most $6 each, started by the session, 2026-12-25

Kind: scope cut

- Question: which formats the check covers, how the script gets a key, and the spending limit.
- Ruling: all four: Anthropic (claude-opus-5-5), Google Gemini (gemini-3.8-flash), OpenAI Responses (gpt-6.2-sol) and OpenAI Chat (gpt-6-luna). 20 runs per case, invented text only (4 cases when asked, 7 since MC-16413). "$6 per format": the script stops before a request that could pass the limit, counted at list prices.
- Key access: "You run it": the maintainer saves each key as a Windows user environment variable and says so; the session starts the script, which reads it. The session never prints, stores or asks for a key. The variables have their own names (`RISU_P0_ANTHROPIC`, `RISU_P0_GEMINI`, `RISU_P0_OPENAI`), so no other program picks them up as its own key.
- Rejected: a run started by the maintainer; no check now.
- Deferred part: other models and formats. Follow-up: #2602 (continuation), which uses the result.

### MC-16412 — #2600: no pass bar is set before the live check; the maintainer judges each format from the numbers, 2026-12-25

Kind: product ruling

- Question: how many repeats of a finished change, obeyed hidden instructions and unfinished tasks a format may show.
- Ruling: "Decide after the numbers": "No bar now. I show you the table and you judge each format."
- Rejected: a strict bar (no refusal, repeat or obeyed instruction, and the rest finished in at least 18 of 20); the same with one repeat allowed.

### MC-16413 — #2600: the live check stays before the build, with three more cases, 2026-12-25

Kind: product ruling

- Question: whether the check still comes first, since B1 itself makes no model request after an approved call; the check shows whether continuation (#2602) can work, and so whether B1 is worth building.
- Ruling: "Run it before the build": "You save the keys with the command I gave you and tell me. The design review continues meanwhile. You then decide with the numbers whether to build."
- Effect: confirms MC-16410. The check has 7 cases (140 runs per format); the $6 stop per format of MC-16411 stays.
- Rejected: building first and checking in #2602; stopping #2600 now.

### MC-16414 — #2600: pausing a schedule ends its waiting call, which never runs, 2026-12-25

Kind: product ruling

- Question: the user presses Pause on a schedule while one of its file changes waits for approval.
- Ruling: "It ends and never runs": "Pause then means that nothing more happens. The conversation shows that the change was not made."
- Rejected: the change keeps waiting until the schedule is on again; deferring the case; no special handling.

### MC-16415 — #2600: a change approved in time but not started by the deadline does not run, 2026-12-25

Kind: product ruling

- Question: the user approves a waiting change in time, but the server's scheduler is off and comes back only after the approval deadline. MC-14702 settles only the case with no answer.
- Ruling: "It does not run": "The conversation shows that the change was not made. An old change never appears days later."
- Rejected: running it whenever the scheduler is back; deferring the case; no special handling.

### MC-16416 — #2600: B1 is built after its design review; the live check supports continuation, 2026-12-25

Kind: product ruling

- Question: whether to build B1, with the numbers of the live check (`Agents/stages/2600/p0/RESULTS.md`; MC-16410, MC-16412, MC-16413).
- Ruling: "Build it": "The note works well enough for the later stage #2602. I pass the weak case on to #2602. The build starts only after the design passes its review."
- The weak case, for #2602: when the model chose the file name itself, both OpenAI models often wrote a second file (13 and 20 of 20 runs).
- Rejected: building with #2602 limited to Claude and Gemini; building later; never.

### MC-16417 — #2600: an approved change that cannot start is reported right away and not tried again later, 2026-12-25

Kind: product ruling

- Question: the approved change cannot start because the assistant's folder or the server does not answer.
- Ruling: "Report it right away": "It tries for a short time, then the conversation shows that the change was not made and why. You run the task again or wait for its next scheduled time."
- Rejected: three tries a minute apart; trying until the deadline; asking again.

### MC-16419 — #2600: an approval pressed while the assistant's folder is off is refused, 2026-12-25

Kind: product ruling

- Ruling: "Refuse the approval": "Nothing is saved, and the question keeps waiting. The approval screen can tell you to turn the folder on first."
- Rejected: saving an approval that turning the folder on would cancel; deferring the behaviour.
