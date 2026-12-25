# #410 S5 rulings (ticket session sync5, 2026-12-24)

Source: maintainer answers through AskUserQuestion in the sync5 session, 2026-12-24, to the open questions of the independent ambiguity list (MC-778) and the sizing packet, before the plan was written. Ticket #2585 (#410 stage S5, sync folder cases and choices). MC blocks 16030..16039 (all used) and, for PR 2, 16270..16279. Quoted text is the option the maintainer picked.

### MC-16030 — #2585: Keep mine publishes the other PC's full copy of a store that was only half written, 2026-12-24

Kind: product ruling

- Question: a sync was cut off while writing one side store, and the user chooses "Keep this PC's data and publish it"; what is published for that store.
- Ruling: "Other PC's full copy": "The folder keeps the whole version that was being applied. Everything else published is this PC's. Other PCs never receive the half-written store; this PC's own copy is still broken until it can be written."
- Rejected: leaving the store out and naming it; publishing it as it is.

### MC-16031 — #2585: a restore made while a sync is unfinished is named and asked about, 2026-12-24

Kind: product ruling

- Question: a `.rtb` or `.bin` restore ran on a PC whose sync was interrupted; what the next Sync does.
- Ruling: "Ask, naming the restore": "Says the data was restored while a sync was unfinished, then offers: finish that sync / keep the restored data and publish it / Cancel. Nothing is overwritten without an answer."
- Effect: narrows DESIGN 5.3 step 9, whose landed and not-committing branches otherwise finish or resume silently when a value equals the pre-pull value.
- Rejected: dropping the unfinished sync and asking the ordinary question; deferring it.
- Confirmed 2026-12-24, when another PC has also synced since (Gate 1 round 3, H1; the simplification gates.md asks to offer). Ruling: "Keep finish, small fix": "Finish only completes the interrupted sync. The third PC's sync stays untouched and the next Sync asks about it. The question also names every other current sync, so you see what 'Keep' would replace." Rejected: offering finish only while the interrupted sync is the only newest one and showing the full list otherwise.

### MC-16032 — #2585: restore and missing-record warnings survive a recorded choice and combine with the history question, 2026-12-24

Kind: product ruling

- Resumed choice. Question: whether an interrupted "Keep this PC's data" or "Publish" still finishes without asking after this PC's data changed. Ruling: "Yes, but ask after a restore": "Ordinary edits are included and it finishes without a question. If the data was replaced by a restore, or this PC's sync record is missing, it asks again before publishing." Amends DESIGN 5.1.1. Rejected: always finishing; asking after any change.
- Two warnings at once. Question: how Sync asks when a restore or a missing record coincides with a sync-history question. Ruling: "One question naming both": "You answer the sync-history question once, and the same dialog also says this PC's data was restored or its record is missing." Rejected: two questions in a row; the history question only.

### MC-16033 — #2585: this PC's own last sync being unreadable in the folder is its own question, not a rollback, 2026-12-24

Kind: product ruling

- Question: the root of this PC's last sync is damaged or still arriving, or every sync file in the folder is gone or unreadable.
- Ruling: "Say so and ask": "A separate message: the folder's copy of the last sync cannot be read and may still be arriving. Choices: Publish this PC's data again / Cancel (default)."
- Rejected: treating it as a rollback or as a silent first sync; stopping with no Publish.

### MC-16034 — #2585: a recorded "Use <device>'s" whose sync turns out broken is dropped and the full list is shown again, 2026-12-24

Kind: product ruling

- Question: the picked sync is missing files or damaged, and nothing on this PC has been replaced yet.
- Ruling: "Show the full list again": "The earlier pick is dropped, and you can choose the other PC's good sync, keep this PC's data, or cancel. Safe because nothing was replaced."
- Effect: amends DESIGN 5.2.3 item 18 for a recorded Theirs before the commit, where the design offered only Keep mine or Cancel and kept the record.
- Rejected: only Cancel drops the pick; keeping the design.

### MC-16035 — #2585: "Use <device>'s" is offered per sync when joining a folder with competing syncs and for competing older syncs, 2026-12-24

Kind: product ruling

- Join with two or more newest syncs. Ruling: "One choice per sync": "'Use <device>'s' for each newest sync, Publish this PC's data, or Cancel. Picking one also settles the competition for the other PCs, as it does on a PC that already syncs." Rejected: Publish or Cancel only; refusing to join.
- Folder gone back to two or more competing syncs, all older than this PC's last sync. Ruling: "Offer them, labelled as older": "'Use <device>'s' for each, clearly marked older than this PC's last sync, plus keep this PC's data and Cancel (default). You can go back on purpose, never by accident." Item 16 of MC-12979 (a single older sync is never pulled; Publish / Cancel) is unchanged. Rejected: Publish or Cancel only.

### MC-16036 — #2585: publishing from an empty PC that joins asks a second time with counts, 2026-12-24

Kind: product ruling

- Question: a PC with no characters and no chats joins and chooses "Publish this PC's data".
- Ruling: "Second confirm with counts": "When this PC has no characters and no chats, Publish asks once more and states how many characters and chats the folder's sync holds."
- Rejected: not offering Publish on an empty PC; no extra guard.

### MC-16037 — #2585: the two ways out of a half-applied sync, 2026-12-24

Kind: product ruling

- Keep mine while this PC's disk keeps refusing to save the replaced files. Ruling: "Stop and name the disk": "Nothing is published. The message says this PC's disk cannot save safely. There is no way out inside the app except forgetting the folder; the folder and the other PCs stay correct." Answers obligation O-S5-2 of S4b. Rejected: publishing after a warning; publishing and re-checking at every Sync.
- "Use <device>'s" after that sync has left the folder. Ruling: "Finish from the local copy": "Only the named items are overwritten with that device's versions; chats you edited since are kept. The next Sync then picks up the folder's newer data in the normal way." Rejected: pulling the folder's newest sync instead; offering only Keep mine or Cancel.

### MC-16038 — #2585: S5 ships as two PRs, the native half first, 2026-12-24

Kind: scope cut

- Question: how to ship S5, sized at about 7,000 to 10,000 lines with tests against the design's 1,500 to 1,950.
- Ruling: "Two PRs, safe half first": PR 1 holds the new record commands in Rust with their tests and has no caller; PR 2 holds the cases, choices and questions and closes #2585. One plan and one Gate 1 for both, a Gate 2 for each; S6 waits for PR 2.
- Deferred part: none beyond the split; both PRs belong to #2585.
- Rejected: one PR with several commits; moving the diff list and set-up-twice detection to a follow-up issue.

### MC-16039 — #2585: four answers to the open questions of plan r1, 2026-12-24

Kind: product ruling

Source: the second set of questions, asked after `Agents/stages/410/PLAN-S5.md` r1. One entry because the session's block ends here; lane A may split it at fold.

1. A half-written store that changed since (a restore, or a plugin wrote to it), so the app cannot tell whether it is whole. Ruling: "Ask which copy to keep": "Names the store and offers 'this PC's copy' (it gets published) or 'the synced copy' (it gets published and written back here). Added to a question already on screen when there is one." Completes MC-16030 for this case. Rejected: always the synced copy; always this PC's copy.
2. "Finish that sync" when clean-up removed it from the folder and this PC does not hold its chats. Ruling: "Use the newest sync instead": "Offers 'Use <device>'s' for each newest sync now in the folder, next to keep this PC's data and Cancel (default)." Completes MC-16031. Rejected: only Keep mine or Cancel.
3. "Use <device>'s" on a half-applied sync that is still in the folder. Ruling: "Named items only, always": "Same result whether or not the sync is still in the folder: only the named items are overwritten, your later chat edits stay and go up with the next Sync." Extends MC-16037 and amends DESIGN 5.3 step 9 ("Use <device>'s re-runs the pull"). Rejected: running the whole sync again.
4. A sync that would replace more items than the recovery record can hold (very roughly 38,000). Ruling: "Stop early, offer Keep mine": "Stops before writing anything, gives the number of files, and offers 'Keep this PC's data and publish it' or Cancel." Rejected: a follow-up issue; raising the limit now.

### MC-16270 — #2585: the restore of a manifest with shared unit keys is fixed in PR 2, 2026-12-25

Kind: product ruling

- Question: an in-app restore point made by a sync pull cannot be restored; `checkTree` in the save storage reads a unit key twice when the manifest names it twice (`Agents/stages/410/S5-inv-restore.md`). Nothing is written, and no public release is affected. Where does the fix go.
- Ruling: "Include in this PR": "Goes into PR 2 of #2585 as its own small commit with a test that fails today, reviewed together with 2b."
- Rejected: an own ticket before S7; an issue without a deadline.
