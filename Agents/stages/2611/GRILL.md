GRILL #2611 + #2570. Plan: Agents/stages/2611/DESIGN.md (d7fd7a563). Application code 160e51bcb. Method: reading only, nothing run. 5 open points, ordered by importance.

SC = `src/ts/process/utility/schedules`. Searched Maintainer-Context.md and Agents/mc for each topic. None of the points below has a ruling that settles it.

## Summary

- The plan's two questions are real. Both recommendations hold, but Question 1 gives the maintainer an incomplete picture and lacks an option.
- One of the two English strings can be untrue ("More steps not kept" with no steps listed). The other can mislead on a paused reply (point 4).

## Open points

### 1. (Plan question 1) The conversation plus waiting replies is too long for the model
Steps: a repeating schedule in one conversation, no page open (or no message sent by hand) for a long time. Normal over weeks, since the runner never shortens a conversation.
- A. Leave out the oldest waiting replies and run (plan).
- B. Skip the run.
- C. (missing) Leave out the oldest messages of the request, saved ones first, and keep the newest replies. The save is unchanged. The newest context stays whole.
- D. (add-on to A or C) The run, or its reply, says that earlier replies were left out. Under A nothing tells the user.
- Recommend A, or C if the maintainer wants no gap. But the question must add: once a page opens and imports the replies, all of them are saved turns, so `staticReason` skips the next run as `prompt-too-long` (scheduledRun.ts:1356) until someone sends a message there or presses Compact now. So under A the schedule runs while no page is open and can stop after the user opens the app.
- Wording to fix: "with 'skip' the schedule would stand still until a page opens". Opening a page alone does not shorten anything. "Today such a run goes ahead" is true.
- Open: DESIGN B5 and "Open items". MC-7205 covers only an unknown window and attended auto-compaction.

### 2. (Plan question 2) Do waiting replies count toward the conversation's token limit?
Steps: a schedule, no page open, usage near 500,000 (or a lower limit the user set). Occasional.
- A. Yes (plan). B. No.
- Recommend A. MC-7203 caps tokens per conversation, and these tokens belong to it. It only leaves open when an unimported reply counts.
- Wording is true. "Raise the limit" is true (a cap field on the Utility screen, or Yes on the ask at the next send). No option missing.
- Tell the maintainer: the skip does not say why (point 3), and "Run now" is not offered for this reason (settled, so not asked).

### 3. A run is skipped for length or token limit: does the notice say why?
Steps: points 1B or 2A, then the user opens the app or looks at the notice. Occasional.
- A. Keep today's "Scheduled run skipped", no reason (plan changes nothing).
- B. Add a reason line for `conversation-cap` and `prompt-too-long`, as plugin-model, full-outbox and tools skips have (runCopy.ts `outcomeHeadlineFor`).
- Recommend B if 2A is chosen: the schedule can now stop on tokens the user has not yet seen, and the remedy (raise the limit, or compact) is not guessable from "skipped". Costs 2 strings in 8 locales. A is acceptable, since these skips read this way today.
- Open: DESIGN B6; "New English strings" lists none for this.

### 4. A reply from a run that asked you first: what does the closed line count and say?
Steps: "pause and ask me", answer, the run uses more tools, open the conversation. Occasional.
- A. Asked calls stay listed openly, a line "Tool steps (3)" holds only the others (plan).
- B. As A, but the line reads "Other tool steps (3)" on such a reply.
- C. The closed line holds every step, the asked ones too (they also stay listed openly).
- Recommend B. Under A the reply shows 2 calls and then "Tool steps (3)", which reads as 3 in total although the run made 5. C shows calls twice.
- Open: DESIGN A6, A7. MC-16982 says every saved reply shows its steps under a closed line, not how this mixed case counts.

### 5. Do the side panel and the quick chat window show the closed line?
Steps: have an assistant use a tool in a side chat or quick chat, look at the saved reply there. Occasional.
- A. Utility screen only (plan, for the side panel; quick chat is not mentioned).
- B. Also the side panel. C. Also both.
- Recommend A: neither view shows any step list today, and the same conversation shows the line on the Utility screen. But the ruling reads "every saved reply that has steps", so the maintainer should confirm the narrower reading.
- Open: DESIGN "Out" and Known limitations; SideChatLayer.svelte, QuickChatCompact.svelte (no step list in either); MC-16982.

## The two English strings

- `savedHeading` "Tool steps (n)": true for n = shown + omitted on an ordinary reply. On a paused reply it counts only part of the run (point 4).
- `savedMore` "More steps not kept: n": "More" is false when no step is listed. A4 to A5 allow that: `fitTurnSteps` (and `boundAssistantTurn` for chat replies) can drop every step and leave only `stepsOmitted`. Use "Steps not kept: {count}", true in both states. Otherwise it follows ui-copy.
- Related: the plan should say whether a turn with `stepsOmitted` above 0 and no `steps` shows the line at all. It should (MC-16982, and the count is true).
- A withSteps case where not one step fits sends no `omitted` count, so that reply shows no line. Rare.

## Plan statements that look false (for Gate 1, not a verdict)

- I6 ("after a page has imported everything, the next request is the same as the one built from the waiting records") does not hold when `fitWaiting` left replies out: after import the same conversation is skipped `prompt-too-long` (B5 table, scheduledRun.ts:1356). T15 as written would not meet this case.
- Question 1's rationale about skip "until a page opens": see point 1.
- Checked and found as stated: server.cjs outbox and pause route checks; the three `promptMessages` uses and `schedLast`; `importScheduledPair` checks only the page guards; a reload clears the live step list, so A7's "same steps" holds.
- Not checked: the other premises (withCurrentTree over Node, 0.1.4/0.1.5 readers, size arithmetic of A2/A3).

## Left out as rare or recoverable

No clear server answer: wait and possibly read `missed` versus run without the replies (B7; keep wait, Run now covers missed); tree never proven current while a page saves without pause (same remedy); older server during an update; more than 1 MiB or 45 s of waiting text; two page versions importing at once; a turn deleted by hand during a run; calls refused after a question not listed; "refused" without its reason.
