# #3058 part 2 plan: scheduled replies use remembered notes and the checklist (L47)

Date 2026-12-28, base d495346ee. Rulings: MC-17085, MC-17410 to MC-17412, core rule MC-17060.

Path keys: S = `src/ts/process/utility/schedules`, U = `src/ts/process/utility`.

## Size tier and split

Tier 1: this plan, one Gate 2, one round of fixes. The change reads notes, past chats and the checklist and adds them to a request. It writes nothing new to saved data; a reply stored by the page may carry `usedMemory`, the member that every normal reply has had since before 0.1.4.

L48 (summarise a chat that is too long) is not in this PR. It writes to the saved conversation at a new time, which is Tier 2. The Node runner never writes the saved data, so there a summary needs a new kind of outbox record, with server files that another ticket owns today. On Android in the background no page is there to make a summary. `STAGE_HANDOFF.md` holds what was found.

## What a normal send does (both modes)

- Checklist: a system message after the summary, before the turns. It counts in the check for a chat that is too long.
- Notes: `recallMemory` ranks the assistant's notes and past chats (or, without an assistant, past chats without one) by words, on the device. No embedding, no model call. It runs after the length check. A block that would push the prompt over the model's window is left out. A failure sends the request without notes.
- `revalidate` drops, in the same step as the request, what was deleted, changed or switched off since.

## What a scheduled run does after this PR

| Where | Notes and checklist |
|---|---|
| Desktop app; Android with the page open | Read when the run starts, checked again for every try |
| Node runner | The same, from the saved data as the runner page holds it. A reply that still waits for a page is part of the request, not a source for other chats |
| Android in the background | Chosen when the request is prepared: while the app is open, after every change, and when it is hidden. If the app is killed before that, the older choice is sent. Until the app is opened again, every run sends the same choice |
| A run that goes on after an answer | Read again when it goes on |

- The recall query is the schedule's message, with up to two earlier user messages. The message itself is not counted as an earlier one, also where it is already stored.
- Cost: the notes are part of the prompt, so they count in the usage and in the day's tokens. On Android they are in the estimate that is charged for a reply without a usage report. The search itself makes no request. One exception, as for a typed message: with "Google Cloud Tokenization" on, a Google main model and a preset without a pinned connection, the found text goes to Google to be counted. That count can't be stopped, so it can delay the end of a stopped run.
- The checklist is only read. Its introduction says so, because the normal one names a tool that a scheduled run does not offer. The gate for unattended tool calls stays as it is.
- The length check counts the checklist and never the notes, as in a normal send.
- Choosing the notes costs about 100 ms per 1,000 messages and schedule on a PC (measured, made-up text), and on Android the preparer runs for every schedule after saved changes. It keeps its choice while the conversations, notes, assistants, workspaces and the schedule's text are unchanged, so saves in character chats cost nothing. A kept choice is still checked against the live data before each preparation.
- The confirmation (arm) does not change: schedules already on use notes at once (MC-17412).

## Texts

The schedule card says, where memory is on, that matching notes and messages go to the provider; on Android, that background runs use the choice from when the app was last open; and, with a ticked server or program, that hidden instructions could make the run pass them on.

## Known limitations

- Replies delivered from the server or from Android in the background, and replies of a run that paused, do not show which notes they used. Their records have no field for it.
- On Android in the background a note deleted just before the app is killed can still be sent.

## Tests

One builder for both request paths (S/scheduledRun.ts, S/schedulePrepare.ts), compared with a normal send. Runs with and without memory, both modes, retries, a note removed during the run, a failing recall, a block over the window, Stop during the recall, Node and paused runs, and the prepared Android entry (content, token, estimate).
