GRILL #2602 (durable pause B3). Plan: DESIGN r1. Base ccac28944. Method: reading only. 6 open points, ordered by importance. Nothing was run.

## Summary and corrections to premises

- "True when..." in the string table is not right for three strings. See "Strings that are not true in every state".
- The plan's "continued run" also covers a run after Deny. A change the maintainer was never asked about can therefore be refused or asked differently in that run (points 2 and 3).
- SC = `src/ts/process/utility/schedules`. DESIGN = `Agents/stages/2602/DESIGN.md`.

## Open points

### 1. The run used an outside server before it asked. May it call that server again?
How you get there: a schedule with a picked server that sends something (mail, chat message), then a file change that needs a yes. Occasional.
- A. It goes on. The note names the server and says not to repeat a call that sent something. Nothing in code stops a second send (the plan).
- B. It does not go on if it already called an outside server. You get the change only, no reply.
- C. An outside call with the same tool and same arguments as before is refused. A second send is stopped, but reading the same mail again is refused too.
- Recommend A. B and C break ordinary read-then-write tasks, because the run has lost what it read. Say the risk in the PR body. The question window already lists "{server} (1 call)".
- Open: DESIGN "The notes" item 3 and "Risks" (the note was not tested live); `mcp/unattended.ts` `unattendedGate` lets every tool of a picked server through. No MC entry covers repeats by outside servers.

### 2. With "Always" on and no question yet, should a run be asked before a second self-named file?
How you get there: "Always" on, one run writes two new files whose names are not in your message. Normal for the OpenAI models in the live check.
- A. No. The rule starts only after the run went on past a question (the plan).
- B. Yes, in every scheduled run. With "pause" you get a question. With "skip" the file is skipped and reported.
- Recommend A. The question you answered was about a run going on after your yes. B changes runs that work today.
- Open: MC-16910's wording ("If the run already made a file...") fits both; DESIGN open item 1. MC-16783 otherwise lets it through.

### 3. You pressed Deny. What counts as "the same file change"?
How you get there: deny a write to `diary.md`; the run then tries to edit, move or overwrite it. Occasional.
- A. Every change that touches that file is refused without a question, also with "Always" (the plan). For a denied move, both names are blocked.
- B. Only the same kind of change to that file is refused. Another kind asks you, also with "Always".
- C. Only the exact same call is refused. Anything else is handled as usual, so "Always" may write the file you just refused.
- Recommend A. Your "no" was about the file staying as it is. A wider block loses little, since you can run the task again.
- Open: MC-16911 says "the same file change"; DESIGN "The gate" and T3 read it as any change to the path.

### 4. Which models go on, and what does the card say for the others?
How you get there: choose "pause and ask me" with a Vertex Gemini, Bedrock Claude, Mistral or NanoGPT model. Normal for those users.
- A. Only the four tested formats go on. Others see today's card text: change only, no reply. No reason is given (the plan).
- B. As A, and the card adds that this model type cannot continue yet.
- C. Also the related formats (Vertex Gemini, Bedrock Claude, NanoGPT, Mistral), without a live test.
- D. Every model that can use tools goes on.
- Recommend B. It keeps to what was tested and tells you why two models behave differently.
- Note: "tested" means request format, not model. OpenRouter and custom endpoints in OpenAI Chat format would go on although one OpenAI model was tested.
- Open: MC-16411 defers "other models and formats" to #2602 (scope cut); MC-14822 speaks only of a format that fails the check; `LLMFormat` has 24 values (`src/ts/model/types.ts`); DESIGN open item 2.

### 5. How do you learn how the continued run ended?
How you get there: any run that asked. Normal.
- A. Only the conversation shows it. Settings keeps "Last: stopped to ask you", also after the reply arrived or the run failed (the plan).
- B. As A, plus the usual "Scheduled run failed" notice when it ends without a reply after your answer.
- C. B, and the Settings line changes to done or failed.
- Recommend B. A failed scheduled run is normally announced, and you may not be looking at that conversation. C needs a ledger change.
- Open: DESIGN keeps the ledger entry `failed: paused`; SC/runCopy.ts `lastLine` shows that as "stopped to ask you"; SC/runNotices.ts shows no notice for `paused`. No MC entry.

### 6. The schedule ran again while the old question waited. Should the old run still go on?
How you get there: daily schedule, time limit of 3 or 7 days, you answer late. Occasional.
- A. It goes on as usual. Its message and reply land after the newer ones (the plan). The window does not say the question is old. With "Always", it may overwrite a file the newer run wrote (Undo exists).
- B. Allow makes the change only, with no reply.
- C. It goes on, and the question window says "This schedule has run again since".
- Recommend C. The window is the only moment you can choose to Deny, and today it shows no date (SC/pauseAnswer.ts `buildView`).
- Open: MC-14706 lets later runs run and MC-14709 fixes where the pair lands. Neither says whether an outdated task should continue. DESIGN table "Conversation got new turns".

## Strings that are not true in every state
These need new wording, not a ruling. The maintainer may want to see the card text.
- `toolApprovalAssistantChangesNote` (shown with "Always for this assistant"): "Allowed changes run without asking, up to N per reply". Not true for a further new self-named file (MC-16910). This holds on question 1, and on question 2 or 3 if the button is shown. The same string serves the chat window (`ToolApprovalPrompt.svelte`), so the scheduled window needs its own wording.
- `cardPauseNote` new text: "After you answer, it continues and replies." Not true when the allowed change cannot be made (MC-16417) or the continued run fails. It also does not say that no answer in time gives no reply (MC-16912), or that "Always" still asks in one case (MC-16910).
- `pauseBefore`: "Already done in this run: {list}". Not true when the list holds only "(not allowed)" rows. A neutral heading such as "Earlier in this run" fits all rows.
- Minor: `pauseThenInterrupted` says "may have changed other files" also when no request was sent (state row 6). "May" makes it acceptable.

## Settled by existing rulings
- The run goes on after Allow, running the recorded call: MC-14701, MC-14708.
- After Deny it goes on and replies; the same change is not asked again: MC-16911 (breadth: point 3).
- No answer in time ends the run, no reply, for question 1, 2 or 3: MC-16912.
- At most three questions, each with the full time limit and its own notification; then skip and report: MC-16913. The total wait can so be up to three limits.
- "Always" on question 2 or 3 turns on the assistant's setting (MC-16783). A further self-named new file still needs a yes (MC-16910). No button is shown when the setting is already on (SC/pauseAnswer.ts `buildView`).
- The question lists what the run already did: MC-16910.
- Allow not started by the deadline does not run: MC-16415.
- A change made but then no reply: the plan shows the step plus one reason line. A change refused, failed or stopped ends the run as before: MC-16417. No ruling asks for a retry.
- Both halves land together at the end of the conversation: MC-14709.
- Without continuation (old entry, format that does not go on), the change step lands with no text: MC-14822.
- Pausing the schedule ends a waiting call: MC-16414. A restore discards it: MC-14702.
- Later runs of the same schedule run normally: MC-14706.
- Closing the window keeps the question waiting: MC-16782.

## Left out (lower, or rare)
- Deny pressed just before the deadline, seen by the server after it: the plan gives "You denied it" and no reply, although MC-16911 says the run goes on. It is rare, unless the server's runner is off. Suggest one known-limitation line in the PR body. Going on anyway would be the other option (MC-16415 covers only Allow).
- Stop button for a continuing run (DESIGN open item 4): the plan adds it, like other runs. No real choice.
- A file name written without its extension in your message counts as "not named", so you are asked (MC-16910 "Files your message names").

## Checked
Read: DESIGN, SIZING, mc/pauseb1-3, the named MC entries, `lib/Setting/Pages/ScheduledRunsSection.svelte`, SC/pauseAnswer.ts, SC/runCopy.ts, SC/runNotices.ts, `mcp/unattended.ts`, the pause strings in `src/lang/en.ts`. Not read: the runner code the plan changes, except where DESIGN quotes it.
