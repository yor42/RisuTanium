# #3051: only opening a character is no change for the sync folder

Branch `claude/synccompare`, PR #3068, Tier 2, critical contract. One PR closes the ticket; there is no next stage. Rulings: MC-17100 and MC-17101 (`Agents/mc/synccompare.md`). Sizing, plan and gate reports are beside this file; the amendments at the end of `PLAN.md` win over its text.

## How it works
- `src/ts/drive/sync/openedOnly.ts` judges whether this PC's state differs from the last sync only by openings. First the state is computed with the last sync's manifest oid: assets, inlays and sides must be unchanged. Then the last synced manifest and only the differing shards are read from the folder and compared member by member.
- May differ: `lastInteraction`, `chatPage`, a cleared `unseenReply`, and fills of a first opening that equal what the app's own opening code makes of the synced value. `creation_date` may be any date where the synced character has none.
- Every other member, an unknown one included, and everything that cannot be read is a change. The mistake this prevents is a real edit replaced by a pull without a question.
- `Standing.changed` in `syncRun.ts` carries the answer to every place that asks whether this PC changed.
- A pull without a question expects the state that was judged. An edit saved in between stops the pull.
- `src/ts/storage/characterOpenFill.ts` holds the fills. `characterFormatUpdate` and the judge both call it, so a new default needs one edit there.

## For later changes
- A member added to the shard entry or a chunk counts as a change until someone decides otherwise. `openedOnly.test.ts` has a table over the members of the manifest, the shard, the shard entry and the chat entry, and fails when one has no decided treatment. Chunks have no such table: a new chunk member still counts as a change, but no row asks for a decision.
- `readFolder` and `localFrames` in `syncDiff.ts` serve the judge too. An object they cannot vouch for must stay null.
- No format changed: folder, sync record and saved data are as before. `syncFolderOffered()` is untouched.
- PR 2 of #2587 (draft PR #3061) owns `SyncDid` and the texts. Whoever merges second merges origin/main and has the merged parts checked again.

## Changed
`openedOnly.ts` (new), `syncRun.ts`, `syncDiff.ts` (two exports, header), comments in `localState.ts` and `syncCases.ts`, `characterOpenFill.ts` and `defaultSdData.ts` (new), `database.svelte.ts` (re-export), `characters.ts` (lines moved out). Tests: `openedOnly`, `syncRunOpened`, `syncRunFirstOpening`, `characters.openFill`, and a helper in `syncNativeFake.ts`.

## Evidence
- Gate 1 round 1: EDITORIAL on f477d339b. Gate 2 round 1: EDITORIAL on 611d374d9, no behavior finding. Its three comment and label corrections and the rows it proposed are in the commit after that one; the re-check of that commit is named in the PR text.
- The Gate 2 reviewer's random edits on the final judge: 333 "only opened" verdicts, 0 wrong. Old against new `characterFormatUpdate`: 20,000 inputs, 0 differences.
- Mutants: 27 of 27 from the plan killed. Of the reviewer's 19 extra ones, 12 were killed at once and the other 7 by the added rows. All control runs green.
- With the judge switched off, 51 rows fail on the outcome.

## PC check, 2026-12-27
Two profiles of the debug app with made-up data, pages served from this branch at 611d374d9. Later commits change comments, tests and records only.

| Row | Result |
|---|---|
| Start only; first opening of a never opened character; second opening; chat switch; reply mark; group with unloaded members (classic and new layout) | Up to date, no new sync in the folder |
| Chat with 2,100 messages, classic layout | Up to date |
| The same chat, new layout | uploads once, then Up to date (known limit) |
| Open and edit one character; edit one while another is opened | uploaded |
| B only opened characters, A uploaded an edit | B pulled without a question; content and last-used times equal A's |
| Both edited, B also opened a third character | B is asked; the question names only the two edited characters; canceled, B unchanged |

Not tested: a real sync client's folder, real assets or plugins, an archived character from old-style files, a reply that really ended off screen (the mark was set by script).

## Known limits
- Upload once: first openings of odd old data (post-history instructions moved into the note, no chats, a chat without an id, an invalid open-chat number), and the long-chat hint above.
- Selecting a character with an "always on" memory preset switches its memory on, which is a change.
- What a plugin or trigger writes when a chat opens is a change.
- A second PC used only every few weeks is still asked after an opening, because the clean-up removed its last sync's files.
- When a question is asked anyway, its list can name a character that was only opened for the first time.
- An opening while a pull is being prepared stops it with "changed since". The next Sync works.

No follow-up issue is open from this ticket.
