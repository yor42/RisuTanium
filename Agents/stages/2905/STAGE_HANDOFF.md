# #2905 stage handoff (2026-12-25)

One stage, one PR (branch `claude/classicjump`). Tier 1. No maintainer decision was needed, so there is no `Agents/mc/` file; the block MC-16420 to MC-16429 is unused.

## Cause
The classic list keys a row by a hash that includes the message text. A changed text removes the row and mounts a new one, whose body is almost empty until its parse ends. Isolated in desktop Chrome on the unfixed page: the list fell from 4209 to 740 px and the position was cut to 0. Keeping only the row's height fixed it; releasing only the focus did not.

## Design
- The row key is unchanged, so everything that a text change resets on purpose still resets.
- `keepRowHeight` in `legacyRowVisibility.ts` gives a replacing row the old row's height until its body reports its first rendered markup, or the row is removed. There is no time limit, because a translation can take long.
- `Chats.svelte` uses it only for a row at an index that already had one in the same chat. It is matched by index, because a script that writes the whole chat drops the changed message's id. Comment rows and the streaming reply are left out: a comment row never reports, and a raw streaming body reports only after the stream.
- Focus inside a row that is about to go is released while the list is whole. Without this the chat jumped to its top when a layout was forced on focus loss, which is what #2897 recorded for the Note 9.
- `rowBodySettle.ts`: a row can now belong to several waits. Older rows are in the layout hold's wait and in their own height wait.
- After the redraw the chat keeps its distance from the top, as MC-16230 rules.

## Changed application files
`src/lib/ChatScreens/Chats.svelte`, `src/ts/gui/legacyRowVisibility.ts`, `src/ts/gui/rowBodySettle.ts`. Tests: `Chats.rowHold.svelte.test.ts`, `legacyRowVisibility.test.ts`.

## Results
Measured numbers, tests, gate results and known limitations: see the PR.

## Next
No later stage. Lane A merges on green CI and removes the worktree.
