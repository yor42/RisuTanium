STATUS: COMPLETE. 10 open questions (Q1 to Q7 affect the S6 plan); 12 topics already settled.

## Summary
- Most urgent (Q1): the design sweeps partial pairs AUTOMATICALLY after 7 days and 2 sightings. A partial pair can be a file that is only unreadable or half-arrived on this PC. This is not limited to the confirmed clean-up, and no ruling covers it.
- Premise check: the sentence "no cleanup may ever delete something this PC merely cannot read" is NOT in the #2586 issue body (its comments query returned nothing). I treat it as the requirement given in the dispatch brief. It is not an MC ruling I found, so Q1 and Q2 should settle it with the maintainer.
- Not run: no tests, no cargo, no builds. Everything here is read from source and texts. Items marked INFERRED are not traced.
- Coverage: the 10 questions are what the named sections and code show, not a proof that no other question exists. MC-12979 has no Kind line and was read as written.
- "D" = Agents/stages/410/DESIGN.md; rs/ = src-tauri/src/sync_folder/.

## Open questions (most consequential first)

### Q1. May the automatic sweep delete a pack or index this PC cannot read?  BLOCKS S6 PLAN
Situation: the sync client has delivered only part of another PC's files (an index without its pack, a pack without its index, a truncated file, an online-only placeholder). Seven days later this PC pushes and sweeps them. The deletion then travels to every PC.
Texts: D:465 (partial pairs deleted by T and 2 sightings, when no oid of a LONE INDEX is in R). MC-12979 item 10 (7 days; a swept PC is detected and re-uploads). D:470 (strays never deleted automatically).
Gaps seen in text and code:
- The "oid in R" guard names only a lone index. It says nothing about a truncated pack with a good index, or about a lone pack or short index, whose contents this PC cannot know.
- rs/pack.rs:244-246 returns Absent for a lone index without reading it, and rs/pack.rs:275 returns Absent for a pack of the wrong size. The entries the guard needs are not in today's view (the plan must read them).
- rs/view.rs:371-372: a short index is neither damaged nor a location, so it does not stop GC.
- D requires only the TREE objects of kept roots to be complete (D:470, I4b). A missing leaf or asset does not stop the sweep.
Options:
- A (recommended): sweep any partial pair only when every oid in R (leaves and assets included) has a complete location. Otherwise sweep none of them and name the gap. Reason: if nothing referenced is missing, a partial file cannot be the only copy of anything a present root needs; no new state is needed. A pack of another PC's unfinished push is still protected only by the 7 days (item 10).
- B: keep the design text. A half-arrived pack can be deleted everywhere; repair needs a PC that still holds the data, and a retired PC means loss.
- C: never sweep partials automatically; only list them in the confirmed clean-up. Safe, but the folder grows until the user acts, and the confirm asks the user to judge what they cannot.

### Q2. Confirmed clean-up of a damaged root or index: delete, or set aside?  BLOCKS S6 PLAN
Situation: a root or index fails to open on this PC only (truncated by the client, bad cable, failing stick), stays so for 7 days and 2 runs, and the user confirms "Clean up". Another PC may read it fine. A truncated ROOT counts as damaged, not as arriving (rs/view.rs:319-322).
Texts: D:270 and D:471 offer them for deletion after a confirm. MC-12972 ("Offer a delete button") was ruled for leftover .rtb backups; applying it to damaged files is design, not a ruling. Retention never deletes a root it cannot read (D:204), and damaged files stop GC (G-d, G-e), so some way out is required.
Protection today: only the 7 days, 2 sightings (the two can be minutes apart once 7 days have passed) and the confirm. A read ERROR ends the run instead of marking the file damaged (rs/view.rs:301-308, rs/pack.rs:252-256; that online-only files fail this way is INFERRED).
Options:
- A (recommended): for damaged roots and indexes, MOVE to a dot-folder inside the sync folder, which every reader ignores (D:237 rule for dot names). It unblocks cleanup, frees negligible space anyway, and can be undone by moving the file back. Cost: one rename operation in the sink, plus a line in the confirm.
- B: delete, with a strong confirm. A wrong "damaged" verdict destroys the good copy on every PC.
- C: never offer damaged files. GC and retention stay stopped for good (breaks P2, D section 0.2).
Confirm wording needed in either case (S7 copy, but S6 must return name, device/time if known, size): "This PC cannot read these files. Another PC might. Wait for your sync app to finish first. This changes the folder for every PC." Cancel is the default. Precedent for "wait first": MC-14746.

### Q3. #2908: damaged index of a pack that this PC published for its own unfinished push  BLOCKS S6 PLAN
Situation: every later push fails verify (rs/push.rs:1548-1557: a Damaged pending pack sets ok=false), and with a recorded Keep mine the run ends before any question.
Texts: D:151 (G-t: way out is S6's confirmed clean-up). Issue #2908 asks for an acceptance row (offered, confirmed, next Sync publishes), and says that if this does not hold, a begin should not take the pack over. G-e and D:270 would make the offer wait 7 days and 2 sightings. Whether that wait applies to this PC's own pack is written nowhere.
Options:
- A (recommended): begin does not carry over a pack whose index reads damaged. No wait, no confirm, nothing deleted; the data is uploaded again and the next Sync publishes. The damaged index stays for the ordinary clean-up (Q2). It does change a live push command, which this stage's Gate 1 can review.
- B: offer it in clean-up immediately (no 7-day wait, since this PC wrote it), with the confirm. Meets the issue's row, but the user must find and run clean-up to make Sync work again.
- C: apply the 7-day wait. Sync is stuck for a week while a recorded choice stands. Not acceptable.
If the maintainer wants the issue's row exactly as written, choose B; A needs the row reworded.

### Q4. A full folder cannot be emptied from inside the app  BLOCKS S6 PLAN
Situation: a small cloud quota or USB stick fills up. The push fails, so no verified push happens, so retention and GC never run (D:324), so no space is freed. Clean-up lists strays, damaged files, extra slots and old partials, not dead packs (D:471).
Texts: MC-12973 warns before a run; D:61 carries it over. Neither covers reclaiming space.
Options:
- A (recommended): "Clean up" also offers dead packs that ALREADY meet the sweep conditions (7 days, 2 sightings, not in R of any present root, not pending), listed with their total size. Same safety rules, no new authority to delete.
- B: leave it; the user deletes in the sync app or picks a new folder. Hand-deleting packs is how live data gets destroyed.
- C: run GC at the start of a push when space is low. Changes the "verified push first" rule; more risk.
Note: a PC that has not had two sightings yet frees nothing even with A. Say so in the result.

### Q5. Clean-up while a question, an unfinished pull or a recorded choice stands  BLOCKS S6 PLAN
Texts: D:151 needs clean-up to work while a push with a recorded choice is pending. MC-16037 and MC-16039 item 3 finish a half-applied pull from the local stage even after its sync left the folder. MC-16033 covers this PC's own last sync being unreadable. None says whether clean-up is allowed or what it must skip.
Options:
- A (recommended): allow it in all these states (under the run lock), but never delete or move the root this PC's pending pull or recorded choice names, this PC's base root, or a pack in pending (except per Q3). It never answers or drops the pending question.
- B: refuse while anything is pending. Creates the G-t deadlock again.
- C: allow with no exclusions. It can remove the sync that the open question offers, so an answer turns into "moved" or a different list.
Newer files still stop every delete (I12, D:470).

### Q6. Strays and conflict copies that may be the only good copy  BLOCKS S6 PLAN (the list rule)
Situation: the sync app renames a file to "<name> (1).rtp" or "(conflicted copy)", while the file under the right name is missing or damaged. It is then a stray (D:237, D:251) and clean-up offers to delete it.
Texts: MC-12972 (list and delete after confirm); D:237 (strays ignored by reads, deleted only through confirmed clean-up).
Options:
- A (recommended): do not offer a stray whose name begins with the id of a file that is missing, short or damaged, or with any id at all while some referenced oid has no location. Name it instead: "may be a copy of a missing file". Cheap, name-only.
- B: list every stray with name and size and rely on the confirm. A user cannot tell which is the good copy.
- C: also read such strays to recover data. Better recovery, but new code (not S6 scope).
Extra strays can also be the user's own files put in these folders; the confirm should show full names. Marker copies (rs/sink.rs:297) mean "set up twice" (G-b) and should never be listed (not stated in D:471; recommended as part of A).

### Q7. Check and repair: cancel, and running while something is pending  BLOCKS S6 PLAN (cancel and states only)
Texts: D section 6.1 (user-started, duration warning, reads the whole folder, uploads new packs, no root change, no retention or GC). Cancel, progress and pending states are not mentioned.
Options:
- A (recommended): cancellable at any file boundary; packs already uploaded stay (they only add); the report says "stopped after N of M, repaired K". Allowed while a question, unfinished pull or choice stands, because it only adds locations and `bad` entries and never answers a question. MC-12973 low-space warning applies to what it uploads.
- B: refuse while pending. Removes a repair route exactly when a pull is broken (D G-i).
- C: no cancel. A run over about 39 GB (more over a cloud client) can only be ended by closing the app.

### Q8. A delete that fails partway  S6 plan error behaviour, low risk
Situation: file locked, folder unplugged, size changed (rs/sink_desktop.rs:380-392 distinguishes SizeChanged, Absent, Io).
Texts: D:461 (roots in the delete set are excluded even if the unlink failed); `.rti` before `.rtp` (D section 6); late-arriving or restored old roots are named and deleted again (D section 2.3). What the user is told is not stated.
Options:
- A (recommended): automatic retention/GC failures never fail a Sync that already published; retry next run; at most one quiet line. A confirmed clean-up reports "deleted N, could not delete M" with names.
- B: show a failed Sync. The user thinks their data did not sync, which is false.
- C: fully silent for clean-up too. The user believes files are gone when they are not.

### Q9. Check and repair when no PC holds a file  can wait for S7 (S6 returns the classes)
Texts: D section 6.1 says "run Check and repair on <device>". It has no wording for a retired device, or for a file already tried there.
Recommendation: keep the sentence and add "If that PC is gone, Sync and choose Keep this PC's data and publish it" (MC-12979 item 18 is the ruled way out for a broken latest sync). Promising repair otherwise is false (D I20). Alternative "say nothing more" leaves a dead end; "offer delete" adds an unruled path.

### Q10. Telling the user that old syncs were deleted  can wait for S7 (S6 returns counts)
Situation: from about the fourth publish on, Sync deletes older syncs, including ones another PC wrote, and a losing side right after the winner verifies (D section 6 retention, rule (b)).
Texts: MC-12979 item 6 (ruled: keep newest 3 plus unmerged tips, delete later), item 9 ("The losing side stays in its snapshot until clean-up"). No ruling on notice.
Recommendation: deletion itself needs no confirm (ruled); the result card gives one line with the count, no special first-time dialog. S7 copy must NOT promise that a losing side can be got back: the app offers no way to open an old sync (the export-any-snapshot follow-up, D:931, is not filed). Silent is acceptable but hides a change to a shared folder; a confirm would contradict item 6 and block manual Sync.

## Settled already (do not ask again)
1. What retention keeps: newest 3 of the shared history plus unmerged tips, whoever wrote them: MC-12979 item 6. So a PC that chose nothing, or a retired PC with an unmerged sync, keeps that tip until a choice supersedes it (items 9, 17; MC-16035).
2. PC offline longer than 7 days: detected, never silent, repaired by re-uploading: item 10; own-tip closure check every run (D section 4 step 13).
3. Left-out data never blocks cleanup, and is named on each result card: item 19.
4. GC does not run on a pull-only or unchanged run: retention and GC follow a verified push only (D section 4 step 11; D section 6). Own-tip repair does run on such runs. This is design, consistent with items 6 and 10.
5. No deletes after a failed verify, under a newer file, or under an unknown marker: D:470.
6. Damaged or still-arriving root stops retention and GC; damaged index stops GC: D section 2.3, G-d, G-e.
7. Delete order, T = 7 days plus 2 sightings, clock guard: item 10 and D section 6.
8. Low space: warn with Continue/Cancel, never refuse: MC-12973 (D:61), for a pull MC-15340.
9. Slot files beyond 8: clean-up lists the oldest extras (D section 3, G-o). Every reader tries only the newest 8, so an extra cannot be the slot anyone unlocks with (INFERRED from that rule; which password it holds is unknowable and need not be). One password per folder and pruning: MC-14742, MC-14745, MC-14747.
10. Check and repair is user-started, warns about duration, changes no root, runs no retention or GC, never reports a repair it has not decrypted: D section 6.1, I20.
11. Dot-files and unknown top-level folders are never listed: D:237.
12. Half-applied pull whose sync left the folder: MC-16037, MC-16039 items 2 and 3. Unreadable own last sync: MC-16033. Clean-up is desktop only, shown disabled elsewhere: MC-12977.

## Files read
- Agents/stages/410/DESIGN.md
- Agents/Maintainer-Context.md (MC-12970 to 12979, 14742 to 14747, 15340)
- Agents/mc/sync5.md
- src-tauri/src/sync_folder/{view.rs, pack.rs, push.rs, sink.rs, sink_desktop.rs} (parts)
- src/ts/drive/sync/{syncRun.ts, syncPush.ts} (parts)
- Issues #2586 and #2908 on yor42/RisuTanium
