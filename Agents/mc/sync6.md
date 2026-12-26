# #410 S6 rulings (ticket session sync6, 2026-12-25)

Source: maintainer answers through AskUserQuestion in the sync6 session, 2026-12-25, to the open questions of the independent ambiguity list (MC-778) and the sizing packet, before the plan was written. Tickets #2586 (#410 stage S6: retention, GC, clean-up, Check and repair) and #2908. MC block 16620..16629. Quoted text is the option the maintainer picked.

### MC-16620 — #2586: half files are swept automatically only while nothing referenced is missing, 2026-12-25

Kind: product ruling

- Question: a pack without its index, an index without its pack, or a cut-off file from another PC; when it may be deleted automatically.
- Ruling: "Only if nothing is missing": "After 7 days and 2 syncs, and only when every file that the kept syncs need is present and complete. If anything is missing, no half file is deleted and Sync names the gap. An unfinished upload from another PC is still protected only by the 7 days."
- Effect: amends DESIGN section 6 (partial pairs) and I4b.
- Rejected: only in the confirmed clean-up; after 7 days as designed.

### MC-16621 — #2586: the confirmed clean-up moves an unreadable sync or index aside instead of deleting it, 2026-12-25

Kind: product ruling

- Question: a root or index stays unreadable on this PC for 7 days and stops the automatic clean-up, while another PC may still read it.
- Ruling: "Move it aside": "Moves it to a hidden folder inside the sync folder that every PC ignores. Automatic clean-up works again, and moving the file back undoes it. These files are small, so almost no space is lost."
- Effect: amends DESIGN sections 2.3 and 6 (clean-up) for damaged roots and damaged indexes. MC-12972 (list, then act after a confirm) stands.
- Rejected: deleting it; never touching it.

### MC-16622 — #2908: a push does not take over a pack whose index reads damaged, 2026-12-25

Kind: product ruling

- Question: how a PC gets out when the index of a pack of its own unfinished push is damaged and every later Sync fails.
- Ruling: "Next Sync fixes itself": "Sync ignores that pack and uploads its data again. No question, no 7-day wait, and nothing is deleted by this step; the damaged index is left for the normal clean-up. This replaces the issue's row that says clean-up offers the file."
- Rejected: offering it in the clean-up at once; both.

### MC-16623 — #2586: the confirmed clean-up also offers packs that no sync uses any more, 2026-12-25

Kind: product ruling

- Question: when the folder's space is full, no Sync can publish, so the automatic deletion after a publish never runs.
- Ruling: "Yes, in this ticket": "Clean-up also lists unused packs with their total size, under the same rules as the automatic deletion: unused by any sync, seen in 2 syncs, at least 7 days old. It frees nothing if the 7 days have not passed yet."
- Rejected: a follow-up issue; never.

### MC-16624 — #2586: the set-aside folder has a visible name, and a move can be undone for 7 days, 2026-12-25

Kind: product ruling

Source: the second set of questions, asked after `Agents/stages/410/PLAN-S6.md` r1.

- Folder name. Question: some sync apps may not send a folder whose name starts with a dot (not checked; MEGA is the likely one), so a move into it would reach the other PCs as a deletion. Ruling: "Visible name": "\"risutanium-set-aside\" inside the sync folder. Sync apps treat it like any other folder, so the file should stay available on every PC. RisuTanium ignores it all the same." Amends "hidden folder" in MC-16621. Rejected: `.risutanium-set-aside`.
- How long a move can be undone. Question: after a move the automatic clean-up works again and may later delete packs that only the unreadable sync used. Ruling: "7 days, and say so": "The confirmation says that you can undo this for 7 days. After that, moving the file back may bring back a sync with missing data. The PC that wrote it can upload that data again if it still has it." Rejected: deleting no unused data while the folder holds a sync.

### MC-16625 — #2586: a delete waits for one more Sync, 2026-12-25

Kind: product ruling

Source of MC-16625 to MC-16628: the third set of questions, asked after Gate 1 round 1 (`S6-gate1-r1.md`) and the senior-advisor challenge (`S6-advisor-r1.md`).

- Question: a PC that was off for two weeks and syncs before its sync app has caught up could delete data that another PC's newer sync needs.
- Ruling: "Wait for one more Sync": "Data is deleted only if an earlier Sync, at least a day before, had already found it unused for 7 days. Deletion then comes one Sync later, also in the clean-up you confirm. This closes the gap after a long absence, unless the sync app is still behind a day later."
- Effect: stricter than the "7 days and 2 syncs" of MC-16620 and MC-16623 and than MC-12979 item 10.
- Rejected: keeping 7 days and 2 syncs.

### MC-16626 — #2586: an index that stays unreadable for 7 days no longer stops the automatic clean-up, 2026-12-25

Kind: product ruling

- Ruling: "Clean-up continues": "The unreadable index no longer blocks anything. It stays in place and is listed for the clean-up you confirm. If a kept sync may need something that only this index can locate, deletion still stops."
- Effect: amends DESIGN table G2 row G-e. A damaged root still stops retention and the clean-up of objects (MC-16621).
- Rejected: stopping until the user moves it aside.

### MC-16627 — #2586: every sync carries a number for the delete rules, 2026-12-25

Kind: product ruling

- Question: an older build on another PC would keep deleting by old rules after a later version changed them.
- Ruling: "Add it now": "One number in each sync file, about 25 lines of code. An older version still syncs normally but stops deleting when it sees a higher number, until you update it."
- Rejected: leaving it out, so that a rule change would have to stop older versions from syncing.

### MC-16628 — #2586: each PC keeps a local list of what it deleted or moved in the sync folder, 2026-12-25

Kind: product ruling

- Ruling: "Yes, in this ticket": "A size-limited file in the app's own data on that PC. File names there are random codes, so it holds no chat or character names."
- Rejected: a follow-up issue; never.
