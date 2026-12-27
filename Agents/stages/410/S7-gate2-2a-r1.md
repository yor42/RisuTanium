[EDITORIAL]

Commit read: bc86c5d25ef8e22980fd24b0808c3a12b3c76786, base 405995d4840f733c022d497883631c061f3652ce. PR #3061, Gate 2 part A.

## Summary

No path found that loses or damages saved data, leaks a password, lets an outsider act, or leaves the app stuck. Nothing is deleted or moved that was not listed and ticked. Four EDITORIAL findings: one clean-up message always names a wrong cause (E1), the "failed save" branch of Check cannot run in the app (E2), and two texts lead to a place that does not help (E3, E4). E1 and E2 should be fixed in this PR. No SUBSTANTIVE finding, no Maintainer question.

Everything below is from reading source at the commit. No test, mutant or build was run (the brief leaves them to CI). The PR's test, check and Rust jobs were still pending when I looked.

## Findings

### E1. EDITORIAL, fix-in-this-PR. `clean.record` always gives a wrong cause
- Where: `src/ts/syncFolder/texts.ts:1146`, `en.ts` `syncFolder.clean.record`; `src-tauri/src/sync_folder/clean.rs:259-262`.
- Text: "Couldn't save on this PC, so nothing more was removed. Check the free disk space."
- Rust answers `record` in one place only: when this PC's base record is missing, damaged or unreadable. No write is involved. The existing Rust test `s6_clean_a_view_that_would_not_count_offers_nothing` has exactly these rows ("record missing", "record damaged", "record unreadable"). A write that failed answers `io` (`clean.rs:263`, `stop_for_all`), which the page shows as "The folder is still changing or can't be read completely...".
- Steps: join a folder with healthy data, type the password, press Cancel at the question. The session has bound the folder, so the row is "ready" and offers "Clean up". No base record exists yet: only a push begin, a pull begin or a damaged file in the view creates one (`BaseFile::fresh` callers; `persist_view_state`). Press "Clean up": the message above. Occasional for someone who joins and wants to look first; otherwise rare.
- Loss: none. The person looks for disk space that is not the problem; the real way out is to sync first.
- Correction: a true sentence in the eight languages, for example "This PC has no readable record of its last sync, so nothing is offered. Sync first, then try again."
- Plan-level: yes (6e, row `record`). Why not SUBSTANTIVE: nothing is done, lost or blocked, and the next Sync ends the state.

### E2. EDITORIAL, fix-in-this-PR. The "failed save" end of Check cannot be reached in the app
- Where: `src/ts/syncFolder/flow.svelte.ts:740-746`; port `flush: page.savePageQuietly` (`flow.svelte.ts:969`); `src/ts/drive/sync/pageDeps.ts:82-85`; `src/ts/drive/storeRestore.ts:72-94`.
- The comment says Check "runs only after a save that succeeded", and the `catch` shows the disk text. `saveFirst` never throws for a failed save: it returns when the save loop is parked or stopped, when its 10 s bound ends, or after two requests, clean or not. So with a full disk Check goes on over the last saved state.
- The test "(a) a save that fails checks nothing" passes only because its fake `flush` throws. It proves nothing about the app's port. The test for the order (M32) is sound.
- Loss: none. Check writes only packs whose content matches the hash the folder already names, so an old saved state cannot put wrong data there. At worst the report says that this PC lacks something that is only in memory.
- Correction: after the flush, ask `isSaveClean()` through a port and end with the disk text when it is false. Or, smaller, correct the comment and drop the test and the branch.
- Plan-level: no. The plan's row S6-5 (quiet `saveFirst` before `syncCheck`) is met.

### E3. EDITORIAL, fix-in-this-PR or known-limitation. The undo sentence points to a list that is gone
- Where: `en.ts` `clean.undoMove`; `texts.ts` `cleanItemPlace`, `cleanResultLines`.
- "You can undo a move for 7 days: put the file back in the folder shown in the list." The sentence is true and the places are right (see answer 2), but the list closes with the confirm. The result names only the set-aside folder, the next list no longer has the file, and the saved list of deletes holds the name without its folder.
- Who meets it: a person who moved a file and wants it back later. Rare. Loss: none by itself; they have to guess that `.rts` belongs in `snapshots` and `.rti` in `packs/<first two characters>`.
- Correction: name the place in the result line of a move as well.
- Plan-level: no.

### E4. EDITORIAL, known-limitation. "Open Clean up to see them" can lead to a message without a list
- Where: `en.ts` `sweep.unreadable`; `texts.ts:1158-1169` `cleanListLine`; `flow.svelte.ts:676-680`.
- An unreadable sync is offered only after 7 days and one more day. Until then the reply has `stop: 'damaged-root'`, no items and `waiting.count` above 0. The page then shows "The folder has files this PC can't read, so old files stay." and neither the file nor that it must wait. Held files are likewise not shown when there is no other item.
- Reach: a damaged or half-arrived sync file, then the app's own advice followed within about 8 days. Loss: none.
- Correction: with a stop, no items and `waiting.count` above 0, add the "kept for a while" sentence.
- Plan-level: yes (6d and 6e do not cover the pair).

## Answers to the brief

**1. Clean-up: only what was seen and selected.** Yes.
- `SyncCleanDialog` filters `screen.items`, which is raw state, and answers those objects. The flow passes them on unchanged. Ticks start as `why !== 'body'`.
- Rust uses only kind, name and size, builds the list anew, and acts on an item only if it is there exactly once (`clean.rs:334-354`). Two files with the same three values are skipped. So an old list, a Sync before, or another PC's change ends as "changed since the list".
- Held files never become items. With a stop beside items `open` is false for packs, halves, temps and strays, so only moves are listed.
- A damaged root or index is read again directly before its move.
- Two presses: `hostState.running` is set before the first `await` and holds until the press ends, a background Check or upload included. A second row uses the same state. A wrong password at the apply asks again and keeps the same items.

**2. Confirm and result.** True for the selection, except E1.
- Counts and sizes follow the ticks. Root and index are moved, the rest is deleted, as `CLEAN_MOVED` says. `snapshots/<name>` and `packs/<two characters>/<name>` match `ObjName::components`.
- The 7 days hold. While a root is unreadable the walk is `unknown`, and `take` drops the age of every whole pack. So a pack that only the moved sync needs starts its age after the move. The `.rtp` of a moved index becomes a half file with a new age.
- A pack pair counts as "1 file" although it is two. Harmless.
- A stop for everything counts all chosen items as skipped; the page does not call them changed.

**3. Check and repair.**
- The save is requested before the Check, with the limit in E2.
- Check changes no root, choice, pending or base. Repair writes new packs under content hashes. An edit, a plugin write or a backup load during it can make an object "not here", never wrong. A backup load is refused while the busy entry is open. The short time between the save and that entry is not covered, but only folder packs are written then too.
- A closed app leaves an unfinished temporary file or an unused pack, which later clean-up removes. This PC's data is not touched.
- Cancel: the last progress report either returns `cancel` or locks Cancel in the same synchronous call. There is no gap between them.
- Low space from the background: the page is covered, the question opens, the cover goes back to its state before. In the foreground the card returns without Cancel and with the background button.

**4. Password change.**
- All ends of `rewrap` have a text. Nothing is written before `publish`; `publish` and `readback` say to try the new password first, then the old one. The old slot is pruned only after the new one was read back byte for byte. A throw can come only before the publish.
- An app closed in the middle leaves the old slot, or both, or (after the read-back) only the new one, whose password the person typed twice.
- Both arrays are wiped after each attempt and again at the end of the press. The typed text goes through the answer only, not through `hostState`. Console lines carry codes. The form comes back empty after a failed attempt.
- `newer` means a key file in a newer format, not simply a newer password. No build writes one today. Typing the newest password then leads to "Update the app", so nobody is stranded.

**5. Forget.**
- Gone: the root and the folder entry with the PC's name. Kept: the device tag (a new one if the record could not be read), the base record, the list of deletes, the folder and this PC's data. The text is true.
- Rust refuses it during a run. It reads no status, so it works on an unreadable record. A page with a landed pull shows the restart screen first.
- The same folder again: the base record is found by the folder id, so an unfinished pull, a recorded choice or a half-synced store goes on where it was. The clean-up's ages are guarded by the 8-day gap rule. See the limitation for a different folder.

**6. Save the list.**
- The target's parent is made canonical and checked against both app data directories, by path and by identity. The write is a temporary file plus rename, so a link or hard link at the chosen name is replaced, not followed, and a failure leaves the old file. Replies are `saved`, `empty`, `cancelled` or a static code, without a path.

**7. Release builds.** `syncFolderOffered()` still gates the row and its search entry. The flow is loaded only by the row, and `callers.test.ts` now also names `rewrap` and `syncCleanList`. The new Rust command is registered in every build, as its neighbours are, but writes only where a person picks in the native dialog. All six entries go through `start()` and `toEnding()`, which ask `pageHoldsLandedPull()` first and again at the end.

**8. Tests and mutants, by reading.**

| Row | There | Can it fail |
|---|---|---|
| T2-CLEAN, M34, M35 | yes | yes: `toBe` on the items in the flow and in the dialog; exact ticks |
| T2-CHECK, M32, M33 | yes | yes: call order; `cancelOffered` false at the last step. The failed-save case proves nothing, see E2 |
| T2-REWRAP | yes, wrong and right password over the real `rewrap` | yes. `created-overflow` only in the text test |
| T2-FORGET | yes | confirm and Cancel yes. "The name is gone" reads the fake's own state; the real proof is the existing Rust row T1-NAME |
| T2-LIST, M36, M37 | yes, with files from the real `Removed` | yes. The command with its dialog has no test |

## Known limitations

- Forgetting a folder whose pull is unfinished and then choosing a different folder uploads or compares this PC's data as it stands, partly replaced, without a mention. Needs a crash in a pull first.
- Check can tell a person to run it "on" this same PC, when the damaged sync is this PC's own and the file has since been deleted here.
- Two PCs that change the password at the same time, with one clock ahead, can end with only one of the two new passwords.
- A key file in a newer format with an unchanged password would bring the password form back each time; Cancel ends it. No build writes such a file.
- A chosen place reached through a network path to this same PC is checked by path only, not by identity.
- A line that could not be added to the list of deletes (`logged: false`) is not reported.

## Not read or not checked

- The seven other languages, focus, layout and the row's states (part B). I did not open part B's report.
- No test, mutant, type check, build or live run. The coders' reports were used only to see what they claim about the failed save.
- The walk, the retention rules and the pull recovery were read only as far as the answers above need; they are unchanged here.
- How real sync apps carry a move is row D13 of PR 3.

## Artifacts

This report only. No repository file, index or branch was changed.
