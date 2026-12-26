# Stage handoff: #2602, durable pause B3

This is the last build stage of the durable pause (#2600 store, #2601 question, #2602 continuation). There is no next stage; new work needs its own issue and the maintainer's choice.

## What this PR delivers

- A scheduled run on a Node server that waited for permission to change a file goes on after the answer and replies. After Deny it goes on without the change. Without an answer in time it ends.
- The model gets a short note that names what was done, not allowed or called before, with no tool output. Reads run again.
- A change that was made, or was not allowed, is refused when the model asks for it again. This does not rest on the note.
- Up to 3 questions per run, each with its own notification. The answer window says what the run did before.
- A continuing run has a Stop button. A run that ends without a reply says why, and shows the usual failure notice.
- Formats that go on: Anthropic, Google, OpenAI-compatible, OpenAI Responses. The card says so for any other type.

## Decisions

- Maintainer: MC-16910 to MC-16918 in `Agents/mc/pauseb3.md`.
- Architecture: `DESIGN.md` (r2); `CHECKLIST.md` wins where they differ.
- The recorded approval covers one call once. The approver of the continuation can only store a question or refuse.
- Order: claim, change, `continue`, request, then `again` or `finish`. A `continuing` entry met at the start of a pass always lands as cut off; it never starts a request or a change again.
- The entry stays `v: 1` with an optional `pause.run`. No token, client or transport is stored; the continued run builds its services anew.

## Older versions

- Entries and landings written by ccac28944 are read as before and do not go on.
- An older server keeps a `continuing` entry and a `paused-run` landing as unreadable and does not overwrite them; after an update they are read again (`t39-downgrade.log`).
- 0.1.4 and 0.1.5 still treat the pause choice as "Skip it and report". No `.bin` change.

## Test results

- Stage reports: `impl-*.md`, `locales.md`. Reviews: `g1-r1.md`, `g2-r1.md` (one test line, fixed), `g2-r2.md` [APPROVE]. By hand: `MANUAL.md`.

## Known limits

- When the runner page or server stops during the continued run, the reply can be lost. The change is still reported and never repeated.
- "Answered. The run is continuing." can stay until the runner's next pass after such a stop.
- A run whose record of earlier steps is over 16 KiB at question 1 does not go on; the approved change still runs.
- With "Always", a move may give a file a name the model chose without asking. Only new files are covered by MC-16910.
- Two runner pages at once: one can land the other's running continuation as cut off, and a Stop can replace the other's Stop.
- A Stop pressed about 2 seconds before a question is stored can be lost; the question can still be denied.
- After a reply, the row in Settings reads "Last: stopped to ask you" until the next slot (MC-16916).

## Before the next release

If 0.1.6 is tagged before this PR merges, compare its `schedulePauses.cjs`, `scheduleOutbox.cjs` and `pausedCall.ts` with ccac28944.
