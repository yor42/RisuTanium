[REJECT]

# Review of the wording and default answers of the sync folder dialogs (#2587, PR 1)

Snapshot: commit `beb4ca371` in the worktree `syncui`, read with `git show HEAD:<file>`. Uncommitted work of the other agent (`en.ts`, `hostState.svelte.ts`, `setup.ts`) was not judged.
Method: reading only. No test, build or type check was run, as the brief says. Every "observed" below is traced in source, not executed.

## Summary

- Cancel is first in every question and has no answer attached. No text promises that a losing side can be got back. The 16 questions are carefully built.
- 7 SUBSTANTIVE findings. All are sentences about loss that are untrue, incomplete, or point to the wrong PC. Each needs one or two sentences changed. No engine change is needed.
- S1 is the most important one, because normal use reaches it: the advice "make a backup first" does not protect the data that "Keep this PC's data" destroys.
- S2 to S4 are reached in occasional use. S5 to S7 are rare, but concern saved data.

| # | Where | Short |
|---|---|---|
| S1 | BACKUP note, 10 cases | a backup on this PC does not keep the other PC's data |
| S2 | `diverged`, "Use" | loss understated when the other sync removed data |
| S3 | result after "Up to date" | says that left-out data is on this PC; it is on the other one |
| S4 | result after a pull | says that this PC kept copies it may never have had |
| S5 | store choice beside "Use" | the pick "This PC's copy" is ignored and that copy is lost |
| S6 | unfinished pull | syncs that are replaced are called "settled", or are not named |
| S7 | unsaved changes, Cancel | the next Sync can replace the data without asking |

## Findings: SUBSTANTIVE

### S1. SUBSTANTIVE, defect, fix-in-this-PR. The backup advice protects the wrong side. plan-level: yes (6i, BACKUP)

- **Text:** `dialog.backup`: "Replaced data can't be restored from the sync folder. To keep a copy, cancel and make a backup first."
- **Contract:** the dialog says what is lost, on which PC, and whether it can be got back.
- **State:** any question with this note that offers "Keep this PC's data": `join`, `diverged`, `superseded`, `unlinked`, `rolled-back`, `competing`, `restored-pull`, `neutral`, `mixed`. Normal use.
- **Steps:** both PCs changed. The person reads the note, cancels, makes a backup on this PC, syncs again and picks "Keep this PC's data".
- **Expected:** the backup covers what is lost. **Predicted:** with "Keep", the lost data is the other PC's sync (`dialog.mine`: "What only that sync contains is lost"). The backup made here holds only this PC's data. The other PC then takes this PC's data at its next Sync, and its version is gone.
- **Evidence:** `en.ts` `backup`, `mine`; `texts.ts` `FRAMES` (one note under both choices); `syncCases.ts` `mine()` (the losers are the other tips).
- **Correct text:** "Replaced data can't be restored from the sync folder. To keep a copy of this PC's data, cancel and make a backup on this PC first. To keep another PC's data, make a backup on that PC before its next Sync."
- **Also:** in `join` without a readable sync the only choice replaces nothing (`mineNew`), so the note has no meaning there. Leave it out when `options.use` is empty.
- **Closure:** the note names a PC for each side, and T1-COPY pins it.

### S2. SUBSTANTIVE, defect, fix-in-this-PR. `diverged` understates the loss. plan-level: yes (6i, loss table, LOSS-SINCE)

- **Text:** `dialog.lossSince`: "This PC loses everything it changed since its last sync."
- **Premise of the plan:** this is the whole loss when the offered sync continues from the one this PC last had. That is not so. `relationOf` returns `above` when the lineage names the base (`syncCases.ts`). Descent says nothing about content.
- **Steps (occasional use):** both PCs are in sync. On Laptop the person restores an old backup, syncs and presses "Upload this PC's data". That root has this PC's base as its parent (`publishChoice`, `parent: standing.base?.snapId`). This PC has a small change, so it is asked `diverged`.
- **Expected:** the dialog says that data which was already synced goes too. **Predicted:** it says that only the changes since the last sync are lost. A person expects to lose today's edits and loses every character and chat that the old backup lacks. The same is true, on a smaller scale, when Laptop deleted a character, and for units that Laptop's sync left out (MC-15730).
- **Mitigation, not enough:** the list of differences shows "Only on this PC: ...", but it contradicts the sentence, is folded above three lines, and can be "The differences can't be listed."
- **Test gap:** T1-LOSS has only a `diverged` sync that adds an edit (`baseDiverged`, `advanceB('one')`), so it cannot see this.
- **Correct text:** "This PC loses everything it changed since its last sync, and everything that {D} removed since then." Without a name: "... and everything that the other PC removed since then."
- **Closure:** a T1-LOSS row where the newer sync lacks `KEPT_CHARACTER`: the character is gone, and the sentence says so.

### S3. SUBSTANTIVE, defect, fix-in-this-PR. "Up to date" says that data is on this PC when it is not. plan-level: yes (6h, "left out, after an upload")

- **Text:** `result.notUploaded`: "Not uploaded: 2 items. They stay on this PC." and `result.changedInUpload`: "... The next Sync sends them."
- **Cause:** `omittedLines` uses the upload texts for every action except `pulled`. For `unchanged` the engine reports the omissions of the root of the base (`ownOmitted`, `syncRun.ts`). After a pull, that root was made by the other PC.
- **Steps:** Laptop has an image or a saved conversation that can't be read, and syncs. This PC pulls, restarts and presses Sync again. Occasional use, and then the line comes at every Sync without a change.
- **Expected:** the parts are missing here, as the pull's own result said ("... and are missing here now"). **Predicted:** "Up to date. / Not uploaded: 2 items. They stay on this PC." That is the opposite. A person may then clear Laptop, which has the only copies.
- **Also:** the same lines come with `resolved` when a later run publishes the superseding root. It carries the omissions of the pulled sync.
- **Correct text**, for `unchanged` and for `resolved` with `superseding: 'published'`, with all reasons in one list: "The sync this PC last had doesn't include {list}. They are only on the PC that made it, unless this PC has its own copies." Singular: "It is only on the PC that made it, unless this PC has its own copy."
- **Closure:** a T1-RESULT row with a real pull from a sync with omissions, then a second Sync. No line says "Not uploaded" or "stay on this PC".

### S4. SUBSTANTIVE, defect, fix-in-this-PR. "This PC kept its own copies" can be false. plan-level: yes (6h, "left out, after a pull")

- **Text:** `result.notIncluded` and `notIncludedUnnamed`: "{D}'s sync didn't include {list}. This PC kept its own copies."
- **Engine:** an omitted file keeps the value this PC held when the pull decided, and that value may be none (`baseStateAfterOf`: `if (entry.oid === null ...) continue`; `PullPlanItem.preOid` may be null). `SyncDid.omitted` holds counts only, so the text cannot know.
- **Steps:** the first Sync of a new PC with a folder whose sync left out 4 files. This is how a second PC is normally added. **Predicted:** "This PC kept its own copies", although it never had any. The images are missing here, and the person is told that they are safe.
- **Correct text:** "{D}'s sync didn't include {list}. If this PC had its own copies, it kept them. Otherwise they are missing here."
- **Closure:** the sentence is true with and without a local copy.

### S5. SUBSTANTIVE, defect, fix-in-this-PR. A store pick beside "Use" is dropped, and the picked copy is lost. plan-level: yes (section 5, "Stores beside another question")

This answers question 4 of the brief. The example there ("Synced copy", then "Use") is harmless: this PC's copy goes in both cases. **The other pick is the dangerous one.**

- **Steps:** a store was only partly synced and has changed since. The other PC also changed (scene `diverged beside a half-written store`). The person picks "This PC's copy: replaces the synced one at the next upload." and presses "Use Test PC's data".
- **Expected:** this PC's Iris conversations stay, as the pick says. **Predicted:** `answerFor` sends no stores with `use` or `finish`. The pull then replaces the store with Test PC's (`classifySides`; `syncPull.ts`: "A held store the target carries is replaced also when ..."). The conversations are lost, against an explicit choice. The state is rare, but it is a loss of saved data after one failure, so it blocks.
- **Smallest fix:** one line under the store choices whenever the question also offers a "Use" or "Finish that sync":
  - all cases but `mixed`: "This choice counts only if you keep this PC's data. If you use a sync instead, it can replace this PC's copy too."
  - `mixed`: "This choice counts only if you keep this PC's versions."
- A disabled "Use" while a pick other than "Decide later" is set would also close it, but costs more code.
- **Closure:** the line is in the dialog of that scene and is pinned.

### S6. SUBSTANTIVE, defect, fix-in-this-PR. The questions about an unfinished pull do not say clearly which other syncs are lost. plan-level: yes (6i, `target.settles` and MINE)

**(a) "Finishing also settles: Office (T)."**
- "Settles" hides a loss. Finishing carries out the recorded choice, and its superseding root replaces those syncs (`choiceFor` `finish`, `supersedeLanded`). Everywhere else the text says "is replaced too".
- The line also stands in `mixed` and `worn`, and in `restored-pull` and `neutral` when the interrupted sync has gone. None of these has a "Finish" button (`targetOf` fills `settles` for all four cases).
- In `mixed` the choice "Use the synced versions" also replaces those syncs, and its text says only what happens to the items.
- **Correct text:** drop the line. Add to the choice "Finish that sync", and to "Use the synced versions", the sentence that every "Use" has: "The other sync in the folder is replaced too: Office (T)." / "The other syncs in the folder are replaced too: ...", with the tips in `target.settles`.

**(b) "Keep this PC's data" leaves out the sync this PC last had.**
- `mineText` drops the tip with `relation` `own`, "since its data goes on in this PC's", unless `warnings.restored` is set. In `mixed`, `worn` and `neutral` that reason is wrong: the interrupted sync's data is, or may be, already in place of it. `mixed` and `worn` are always asked with `restored: null`, and `neutral` can be.
- **Steps:** `competing` with the base as a tip. The person picks "Use Office's data", and the take-over stops at a file that can't be replaced. After the restart, `worn` is asked. "Keep this PC's data" publishes Office's data plus these items on top of the base. **Predicted:** the text names only Office's sync as lost. Laptop's sync, "the sync this PC last had", is replaced as well, and its data is no longer on this PC. When Office's root has also left the folder, the text even says "uploaded as a new, complete sync".
- **Correct text:** list the base last, as after a restore. In `mineText`, use the condition `ask.warnings.restored !== null || ask.case === 'mixed' || ask.case === 'worn' || ask.case === 'neutral'`.
- **Closure for both:** hand-made asks with `settles` not empty, and with an `own` tip, in `mixed`, `worn` and `neutral`. Every replaced sync is named beside the choice that replaces it, and no text names a button that is not there.

### S7. SUBSTANTIVE, defect, fix-in-this-PR. After Cancel at "unsaved changes" the next Sync can replace the data without asking. plan-level: yes (6i dialog 17, 6a `declined`)

- **Text:** `dialog.unsavedText`: "If you cancel, nothing is replaced, and you can sync again." and `stop.declined`: "Sync canceled."
- **Engine:** the stop `guard-declined` keeps the pending pull ("A stop before b5 keeps the pending pull and the stage", `pullCommit.ts`). While the saved state of this PC is the same, the next Sync begins the same pull again without a question (`resumeStep`, `resume`).
- **Steps:** the person picks "Use Test PC's data", sees that some changes are not saved, cancels to think again, closes the app and later presses Sync. The unsaved changes are gone with the restart, so the saved state has not moved and the guard asks nothing. All of this PC's data is replaced, although the last thing the person did was cancel. If the changes could be saved, the state differs and the question comes again; that path is fine.
- The canceled upload has the opposite behavior by ruling (MC-16938, "Ask again") and says so. This makes the silent case more surprising.
- **Correct text:**
  - `unsavedText`: "They couldn't be saved before the sync. If you continue, the synced data replaces them, and they can't be restored. If you cancel, nothing is replaced now, but the next Sync may replace this PC's data without asking again."
  - `declined`: "Sync canceled. Nothing on this PC was replaced. The next Sync may go on with it without asking again."
- Dropping the pending pull at this Cancel would also close it. That is engine work and not required.
- **Closure:** both texts say what the next Sync can do, or a test shows that the next Sync asks.

## Findings: EDITORIAL

Untrue or unclear in rare states, or matters of wording. None leads normal use to a wrong decision.

| # | Text | Problem | Correct sentence |
|---|---|---|---|
| E1 | title and notice of `superseded`, "{D} chose other data over ..." | A root inherits what its parent replaced (`rootSupersedes`). If Office chose and Laptop synced after it, the text blames Laptop. | "Other data was chosen over the sync this PC last had. The folder now has {D}'s sync." |
| E2 | `own-unreadable`, title "... can't be read." | Also asked when the folder has no sync left (`tips.length === 0`, `own` `absent`). | With `own: 'absent'`: "The sync this PC last had is no longer in the folder." |
| E3 | `join` with a damaged record and no sync in the folder | "This folder already has data. None of its syncs can be read" is false; there are none. | Title: "The folder has no syncs." Line: `recordDamaged`, then WAIT |
| E4 | `emptyLose`: "other PCs lose them" | Names characters only. After "syncs that this PC can't read", "them" means the syncs. | "If you go on, other PCs lose their characters, chats and settings at their next Sync." |
| E5 | `emptyTitle`: "This PC has no characters." | `holdsNothing` also answers true when this PC's data can't be read. | "No characters were found on this PC." |
| E6 | `entryBase` inside MINE | Reads "... and Tablet (T), the sync this PC last had in the folder." The meaning changes. | Entry: "the sync this PC last had ({D}, {T})" |
| E7 | `restoredPossible` | Reads as "restored by an interrupted sync". | "This PC's data may have been restored from a backup, or changed by an interrupted sync." |
| E8 | `storeUnsettled` for `broken` | There is nothing to settle; the store is incomplete here. "Settle" is unclear. | `broken`: "{store} is still incomplete on this PC. Sync again." `changed`: "You still have to choose which copy of {store} to keep. Sync again." |
| E9 | `oneStepLeftNow` under "Up to date." | The two lines contradict each other. | "The folder isn't up to date yet. Sync again." |
| E10 | `gone` | No next step. | "{n} files are gone from the folder, and this PC doesn't have them. Sync on the PCs that may still have them." |
| E11 | result of a pull without a question over a replaced sync | Says that other data was chosen, not what that means here. | Add: "What only the earlier sync had is no longer on this PC." |
| E12 | `missingParts` | "Parts" says nothing. They are task presets, alternative replies or saved conversations. See the maintainer question. | "{n} task presets, alternative replies or saved conversations couldn't be read on {D}. They are missing here now." |
| E13 | `lowSpace` | Does not say which drive is full. | Pull: "This sync needs about {size} on this PC. {free} is free." Upload: "... on the drive of the sync folder ..." |
| E14 | status `newer` | The state is about this PC's own sync settings (`pick.rs`, `RecordState::Newer`), not the folder. | "This PC's sync settings were written by a newer version of the app. Update the app." |
| E15 | `markerNewer`, `markerDamaged` in set-up | "Then sync again", but nothing was synced yet. | "..., then try again." |
| E16 | `damaged` with `detail` `key` | The sync is not damaged: this PC can't store some of its file names. "Check and repair" does not help. | "This PC can't store some file names in {D}'s sync." |
| E17 | lines of `mixed` and `worn` | Show raw keys such as "assets/custom-one". | "Image or file: {name}", "Chat media: {name}" |

**Accepted limitation, no finding:** "Your other changes stay" in `mixed` is false for the one store that was being written at the crash. PLAN-S7, "Known limitations", PR 1, names exactly this. I checked `judgeItems`: the record still fits it, and nothing more is affected.

## 1. The questions, one by one

| Question | True in every state? |
|---|---|
| `join` | Yes, but S1, and E3 in one rare state |
| `diverged` | No: S2. Also S1, S5 |
| `superseded` | Loss is right (LOSS-ALL). S1; E1 |
| `unlinked` | Yes, but S1 |
| `rollback` | Yes |
| `rolled-back` | Yes, but S1. Every other sync is named |
| `own-unreadable` | Loss is right. E2 |
| `competing` | Yes, but S1. USE-OWN is right for a base from any PC |
| `broken-sync` | Yes for `missing` and `record-full`. E16 for one kind of `damaged` |
| `publish` | Yes. The base is named after a restore |
| `restored-pull` | No: S6 (a). S1 |
| `neutral` | No: S6 (a), (b). S1 |
| `mixed` | No: S6 (a), (b). S1. One accepted limitation |
| `worn` | No: S6 (a), (b) |
| `empty-publish` | Loss is there but narrow: E4, E5 |
| `held-store` | Yes |
| unsaved changes | No: S7 |
| low space | Yes. E13 |

No text says or suggests that a losing side can be got back. S1 comes closest, because it suggests a rescue that does not work for one side.

## 2. Default answers

- **Cancel first:** yes, everywhere. `AskOptions.choices` has the type `[CancelOption, ...]`, `optionsFor` puts it first, `answerFor` returns null for it, and `unsavedPrompt` and `lowSpacePrompt` carry it as a separate field.
- **Cancel as the default:** not provable at this commit. Focus, Enter and Escape belong to the components, which do not exist yet. `DialogText` has no field for the default; the component must take the first choice. This stays a check for 1e (T1-DIALOGS).
- **Store choices:** "Decide later" is preselected beside another question, and nothing is preselected in `held-store`. Both are safe. "Continue" without a pick sends nothing (`answerFor` returns null), so 1e should disable the button until a pick is made; otherwise it looks like a dead button.
- **Marked as destructive:** only "Upload the empty data" and "Discard changes". Every "Use", "Finish that sync" and "Keep" also destroys something, but says so beside the button. With two or three equal choices, marking all of them would say nothing. I agree with the plan here.

## 3. Deviations from the plan

| Deviation | True and better? |
|---|---|
| "The synced copy of {store} replaced this PC's copy." | Yes, clearer about direction |
| "You still have to settle {store}." | Grammar yes, meaning no: E8 |
| "Only part of {store} was synced, and there are changes since." | Yes |
| one other sync in the singular | Yes |
| sweep `set-up-twice` with "Old files stay." | Yes. "Nothing was synced" would be false there |
| "One step is left. Sync again." without a restart | True, but see E9 |
| singular and uncounted "files couldn't be replaced" | Yes |
| `record-full` without a count | Yes |
| WAIT not repeated | Yes |
| `mixed` in the singular | Yes. The title still says "these items" for one item; acceptable |
| left-out list by kind and count | True for an upload. S3 and S4 come from where it is used |
| "Continue" in `held-store` | Acceptable. "Keep the selected copy" says more |
| forms without a name or a time | Yes. No text shows an empty name or 0 |
| `empty-publish` without chats | Less good. The count of chats is in `SyncCount`, and chats are what people miss most. E4 names them at least |

## 5. Results and stop texts

- **Good:** `store`, `verify`, `canceled`, `twice`, `landedReplace` and `landedUnsure` say what happened and what to do. On a landed page only restart texts can appear.
- **"Nothing" claims:** "Nothing was written" at set-up is true: `initFolder` fails at `verify` before its only write. "Nothing on this PC was replaced" is true: a pull that breaks may have added files, but has replaced none. "Nothing was uploaded" (`store`) and "Nothing was synced" (`twice`) hold for a stop before the publish.
- **Wrong or silent:** S3, S4, S7; E8 to E11.
- **Rare:** the name in "This PC now has {D}'s data from {T}" comes from the last answer, not from the engine. If the folder changed after the answer and the run took another sync, the name is wrong. `SyncDid` does not say which sync came in. Known limitation, one line.

## 6. Plain language and translation

**Words a person without technical knowledge will not know:** "store" (HALF: "one of these stores"), "settle", "current syncs", "device data", "doesn't continue from", "record of its last sync". Suggestions:
- HALF: "If an item in this list was only partly replaced, {D}'s complete copy of it is uploaded instead."
- `competingCount`: "The folder has {n} syncs that don't build on each other."
- `deviceData`: "{n} kinds of other app data".
- `recordDamaged`: "This PC's sync history is damaged, so the app can't tell what changed here."

**One word for two things:** "sync" is the action, a stored version in the folder, and with a capital the button. "Its last sync" (event) and "the sync this PC last had" (version) stand close together. The plan chose this on purpose, and the device and time beside it help. I would keep it.

**Sentences that need a second reading:** OWN-GONE, `unlinked`, and the end of `broken-sync` ("A PC that already has Test PC's data takes this PC's data at its next Sync.").

**Translation:**
- Good: whole sentences, real functions with counts, a separate form without a name, `andList` for each locale.
- Sentences are glued with a space in code: `joined()`, `canceled` + `canceledAsksAgain`, `unreadableArriving` + `wait`. Japanese and Chinese use no space there. Let the locale give the joiner.
- Lists go into the middle of a sentence ("replaces {list} in the folder", "The folder has {list}"). Korean needs a particle after the list, so the translator must phrase around it. `entryUnnamed` and `entryInterrupted` are parts with an article; German must check the case in each sentence that uses them. E6 makes this easier.
- `capitalized()` changes the first letter in code. That is harmless in the seven languages.

## 7. Mutants that would survive

Found by reading the tests at this commit; none was run.

| Mutant | Why it survives |
|---|---|
| MINE names the base only for `restored === 'yes'`, not for `'possible'` | no test uses `'possible'` with an `own` tip. **Loss text; close it** |
| `mixed` and `worn` leave out the base (S6 b) | no scene has an `own` tip there |
| the wording of `lossSince` in S2 | the only `diverged` loss row removes nothing |
| the code `io`, `store-damaged`, `verify-failed`, `folder-changed`, `marker-not-ok`, `missing` or `damaged` moved to another stop group | T1-TABLES checks the keys and that the text is not empty |
| most stop sentences changed in `en.ts`, such as "so nothing was uploaded" dropped | the tests compare with `language.syncFolder...`, not with the sentence |
| `slotsDamaged` and `slotsArriving` swapped; `overlap` and `pageReach` swapped; the set-up texts mixed up | only "not empty" is checked |
| `lossJoinUnnamed`, `finishRestoredUnnamed`, `mixedConsequenceUnnamed`, `wornConsequenceUnnamed`, `publishLostUnnamed`, `entryInterruptedUnnamed`, `useAtUnknown`, `heldTitleMany`, the unnamed titles of `broken-sync` | never asserted |
| `publish` with more than one tip shows no loss | that branch has no test |
| a promise such as "The folder keeps it for 30 days" in a text that is not pinned | the word scan does not know the phrase |

The order of the choices is well guarded: the whole-dialog tests compare arrays, and Cancel is checked for every scene.

**Smallest useful addition:** one table with code, expected sentence and action for all stop codes, written out in English; and the two loss rows named in S2 and S6.

## Maintainer questions

1. MC-15730 (product ruling) says that the result **names** the units which a pull removed. The built text gives only a count ("2 parts of Laptop's data ..."). The engine passes storage keys, not names (`OmittedUnitItem.ref`), so real names are not available without engine work. Is the kind plus a count enough (E12), or are names wanted?

## Non-blocking improvements

- Drop the pending pull when the person cancels at "unsaved changes". Benefit: Cancel then means the same everywhere, as in MC-16938. Cost: a small engine change with its own review.
- Add the chat count to `empty-publish`. Benefit: a clearer warning. Cost: one more plural form in each language.

## Evidence and artifacts

- Read at `HEAD`: `en.ts` (`syncFolder`, `rtbRestoreSideNames`); `syncFolder/{texts,screens,answers}.ts` and the tests `texts`, `screens`, `loss`, `answers`; `sync/` `syncCases`, `syncAsk`, `syncRun`, `syncSupersede`, `heldSides`, `pullRecovery`, `tips`, `syncDiff`; parts of `pullCommit`, `syncPull`, `syncPush`, `syncKeys`, `syncSides`, `pullClasses`, `portable`, `snapshotRoot`, `syncScenes` and `syncLanded.test`; `pick.rs` (status only).
- Also read: `copy-1d2.md`, `impl-1d2.md`, PLAN-S7 sections 5, 6a to 6d, 6h, 6i, the known limitations and the checklist, `Agents/mc/syncui.md`, MC-15730, MC-15735, MC-16039, the ui-copy skill, and gates.md "What may block a change".
- Not read: the Rust sweep and retention code beyond a search, and the set-up flow of the other agent.
- Not executed: every finding rests on reading. S2, S3, S5 and S6 (b) can each be shown with one test on the existing fake.
- Artifacts: this file only. Two copies of source files were written to the shell's `/tmp` for reading (`pull.ts`, `commit.ts`). Nothing in the repository was changed.
