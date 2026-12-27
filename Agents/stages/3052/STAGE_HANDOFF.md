# Stage handoff: #3052, auto-approve choice for tool calls

PR: #3060 (branch `claude/autoapprove`). One stage; nothing follows from this ticket.

## What was built

- A choice per chat and per assistant: Ask (default), Auto-approve file changes, Auto-approve everything. A chat without its own choice follows its assistant.
- `src/ts/process/mcp/autoApprove.svelte.ts` holds it in the device-local store key `consent/auto-approve.json`. It is never in the database, `.bin`, `.rtb`, a card or a synced folder. An absent, damaged or newer file means Ask.
- `decideToolCall` in `toolAuthorize.ts` reads it at each call, after every refusal, hook and saved approval and just before the question. The approval is bound to the judged arguments and compared again right before the tool runs.
- App-data questions and suggestion cards follow "everything". An automatic app-data answer holds for the reply only while the choice is still "everything"; that is checked again at the start of each app-data or Iris call.
- Scheduled runs follow the choice for folder creates and overwrites only.
- A restore or import empties the choices together with the saved tool approvals.
- The inert approval slot is gone; `approvalSlot.ts` keeps only the arguments snapshot.

## Decisions

MC-17070 to MC-17074 in `Agents/mc/autoapprove.md`. Unused: MC-17075 to MC-17079. Row L18 of `Agents/stages/limitlist/LIMITS.md` (50 changes per reply) is settled by MC-17072: no limit while auto-approve is on; the limit stays for saved and this-reply permissions.

## Hand check, 2026-12-27

Node server and headless Chrome on loopback, a mock model, a fresh test data folder, before the review fixes (commit 86d3f8b6d):

| Case | Result |
|---|---|
| Options panel: choosing file changes shows the warning; it is saved only after Auto-approve | pass |
| File changes: the model overwrites a workspace file | ran, no question, step "auto-approved" |
| File changes: the model writes to a path under a deny rule | refused, no question |
| Chip's Ask button, then the same overwrite in the same chat | the question appears; Deny leaves the file unchanged |
| New chat with an assistant set to everything | chip and "Same as the assistant" show it; a delete ran with no question |
| Page reload | the assistant's choice is still there; nothing of it in the database |
| Ordinary chat | no chip with Ask, chip with file changes |

## Review

One independent review of 86d3f8b6d: rejected with one blocking finding. One round of fixes followed:

- Blocking: with "everything", reading another character's chat always failed, because the automatic answer ended with the call that opened the character. Fixed.
- After a switch to Ask, Iris tools kept the automatic answer until the reply ended. Fixed.
- A stopped restore could forget a switch to Ask that had not been saved. Fixed.
- Four connections had no test. Added; for three single connections (applying the cards, asking for the current choice, ending the answer) a test was seen to fail with the connection removed.
- The rest is under known limits.

## Not tested by hand

The review fixes, Android, the Windows app, a real folder, a scheduled run, a restore and suggestion cards. They are covered by unit tests only.

## Known limits

- Arguments that are not plain data, or are nested more than 32 levels deep, still ask.
- A choice changed in another window counts at once, but the chip shows it only when the window gets focus.
- Choices of deleted chats and assistants stay in the file, without effect.
- An older app version ignores the file and asks.
- If a switch to Ask can't be saved, Ask holds until the app restarts; then the old choice counts again. The chip's Ask button doesn't say so.
- If the approval log can't be written, an automatic call in an open chat still runs, without its log entry.
- If applying the suggestion cards stops part-way, a script card can stay ticked.
