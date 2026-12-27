[EDITORIAL]

# Third check of the sync texts, and of Cancel at low space (#2587, PR 1)

Commit read: `7a259f96c5319842a8bc7093a882a70a82512def`, with `git show`, `git diff` and `git grep` only.
Method: reading. No test, build, type check or mutant was run, as the brief says. One small read-only script compared keys and placeholders of the seven locales.

## Summary

- **No SUBSTANTIVE finding.** R1 is closed, and so are R2, R3, R5, R6 and R7. R4 is closed except for one rare state (F1).
- **Cancel at low space is safe in all four cases.** No crash point loses data, publishes, or pulls something the person didn't choose. A pull that is committing or landed is never dropped.
- **The seven translations keep every loss, its PC and whether it can be got back.** No choice is turned into its opposite. Two sentences are ambiguous and should be made clear (F2, F3).
- No maintainer question.

## Findings

### F1. EDITORIAL, known-limitation. `notInLastSync` can say that a file is still here when it is not (rest of R4)

- **Text:** "The sync this PC last had doesn't include 1 file. If that sync was made here, it is still on this PC. Otherwise it may be only on the PC that made it."
- **Steps (rare, two conditions together):**
  1. Laptop's sync left a file out (unreadable or too large).
  2. The folder has two competing syncs. On this PC the person chooses "Use Laptop's data".
  3. This PC then publishes the closing sync. `publishSuperseding` copies Laptop's root, with its list of omissions, and puts this PC's name on it.
  4. The next Sync without a change says the text above. The run that only finishes this step (`resolved`, `published`) says it too.
- **Expected:** the text doesn't promise the file. **Observed by reading:** the sync was made here, so the text says the file is still here. It is here only if this PC had its own copy.
- **Loss:** none by itself. The result of the pull said it correctly ("Otherwise it is missing here"). Someone who wipes Laptop because of the later sentence would lose the file.
- **Correct sentence, one:** "The sync this PC last had doesn't include {list}. This PC still has it only if it had its own copy. Otherwise it may be only on the PC the data came from."
- **Correct sentence, many:** "The sync this PC last had doesn't include {list}. This PC still has them only if it had its own copies. Otherwise they may be only on the PC the data came from."
- It is true in every state, also after this PC's own upload. If it is taken, the seven translations and `texts.test.ts` follow.

### F2. EDITORIAL, fix in this PR if the file is touched. German `dialog.mine` can be read both ways

- **Text:** "Im Ordner ersetzen die Daten dieses PCs: Laptop (…), Tablet (…)."
- In German this can also mean "the following replace this PC's data". The button ("Daten dieses PCs behalten") and the next two sentences make the meaning clear, so it doesn't lead to a wrong choice.
- **Correct sentence:** "Die Daten dieses PCs ersetzen im Ordner Folgendes: ${list}." The rest stays.

### F3. EDITORIAL. Spanish `unsavedText` doesn't say clearly what can't be restored

- **Text:** "Si continúas, los datos sincronizados los reemplazan y no se pueden restaurar."
- By grammar, "no se pueden restaurar" belongs to the synced data, not to the unsaved changes. The title and the button "Descartar cambios" still show the loss.
- **Correct sentence:** "Si continúas, los datos sincronizados reemplazan esos cambios, y los cambios no se pueden restaurar."

### F4. EDITORIAL. DESIGN 5.1.1 has one exception it doesn't name

- **Text:** "... so Cancel at low space there writes nothing and the pull stays as it was."
- **Exception (very rare):** a data part fails while it is being packed, so the upload is built a second time and asks again. The first attempt has already replaced the pull by then. Cancel drops the choice, and the pull is gone. The next Sync asks, as after a canceled upload. No data is lost.
- **Correct addition:** "If a first attempt of that upload had already begun, the pull is gone, and only the choice is dropped, as after a canceled upload."

## 1. Round 2 items

| Id | Closed? | Checked |
|---|---|---|
| R1 | Yes | `lossSince` is used only for `diverged`, where the other sync continues from this PC's last one. "Everything that is no longer in {D}'s sync" covers removals by any PC and parts {D} couldn't read. The first half covers this PC's own changes, also after a restore. Both forms are pinned, and a scene with a third PC exists |
| R2 | Yes | Every way to an upload now sends `check` or `upload` after a `pull`: broken pull, dropped pull, "Keep" over an unfinished pull. Every pull sends `pull` before its question. The drive named is the drive measured |
| R3 | Yes | "Nothing was replaced on this PC this time." is shown only for `guard-declined`. That question comes before the commit, and no earlier step of the same run replaces data here |
| R4 | Except F1 | True after this PC's own upload and after an ordinary pull |
| R5 | Yes | The upload line is left out only for `resolved` with `published`. A run that then also uploads its own changes is `pushed` and still says so. No loss line was removed |
| R6 | Yes | "What only the earlier sync had ..." is conditional, so it is also true when nothing was lost |
| R7 | Yes | Both names match their assertions |

No loss is missing in a changed sentence.

## 2. Cancel at "Not enough free space."

| Case | Written at Cancel | Next Sync |
|---|---|---|
| Resumed pull | one record write (`pullDrop`): no pull, its choice gone, base unchanged, `flushOwed` set, held stores kept; then the stage folder is removed | starts over: asks again after "Use" or "Finish that sync"; a pull that never needed a question starts again |
| "Finish that sync" or "Use" over a pull that is committing or landed | nothing | the same question |
| Resumed upload with a choice | one record write (`choiceDrop`): the choice goes, the push and its packs stay; the record takes the restore mark if it had none | asks again; sent parts are not sent twice |
| Upload without a choice | nothing | goes on without a question, rightly: there was none |
| "Keep this PC's data" over an unfinished pull | nothing for the choice or the pull (exception: F4) | the same question. A `worn` pull is first tried again; see below |

**Crash points**
- **While the question is open, or before the drop is written:** the old record stays and resumes without a question. That is ruled (MC-16938). It is the person's own earlier choice.
- **During the write:** Rust makes one durable record write, so the record is either the old or the new one.
- **After `pullDrop`, before the stage is removed:** an unused stage folder stays until the next run cleans it.
- **A drop that fails:** the run ends in that error, not as "canceled", and the record is unchanged.

**Committing or landed:** `dropUncommittedPull` reads the record again after the question and refuses both marks. `pullPrepare` asks before its `pullBegin`, so at this question the record still names the earlier pull with its true phase. Rust refuses a committing one as well. A commit that never ran is first undone (`uncommit`) and may then be dropped; nothing of it had replaced data.

**Can the next Sync do something not chosen?** I looked for it in these states and found none:
- "Keep" recorded before the base exists, over competing syncs, or after the folder went back: the same table row asks again, since base and syncs are unchanged.
- A choice that is held back for its restore or table warning, answered again and then canceled: the older choice is dropped too. The warning still stands, so the next Sync asks.
- `worn`, "Keep this PC's versions", Cancel: the next Sync tries the replacement once more. If it now works, the other PC's versions of those items come in without a question. That is what the first pull had been started for. Items changed since then are asked about (`mixed`). Cancel at the `worn` question itself already does the same.
- A publish after a restored backup on a record without a restore mark: the drop hands over the mark, so the next Sync may upload without asking. This is the exception MC-16938 names. With a mark, it asks again (tested).

The row 6 change that `fix3.md` describes is not in the commit: `syncPush.ts` has no such change, and the code writes nothing there.

## 3. The seven translations

- **Structure:** 243 keys in each locale, none missing. Device, time, list, store and size placeholders match English in every key.
- **Read in full in all seven:** the dialog block (losses, "Use", "Keep", "Finish that sync", restored, mixed, worn, empty data, held stores, unsaved changes, low space), the result lines, and the stops that speak of canceled, kept or replaced data.

| Point | Result |
|---|---|
| What is lost: `lossSince`, `lossJoin`, `lossAll`, `useAt`, `useOwn`, `finishRestored`, `mine`, `publishLost`, `emptyLose` | complete in all seven, both halves of `lossSince` included |
| On which PC | right in all seven |
| Whether it can be got back: `backup`, `unsavedText`, `earlierOnlyGone`, `missingParts`, `notIncluded` | kept in all seven; Spanish `unsavedText` is ambiguous (F3) |
| Buttons: Use, Keep, Finish, Discard, Upload the empty data, Decide later | none is reversed; German `mine` beside "Keep" is ambiguous (F2) |
| `storeMine`, `storeSynced`, `storeChoiceCounts` | direction and condition right in all seven |

F1 applies to all seven, since they translate the English sentence correctly.

## 4. Mutants of the two drops

By reading; none was run.

| Mutant | Result |
|---|---|
| no drop; drop without the two marks; only one of the marks; the record read before the question; packs dropped with the push; drop at a plain push; drop only for a resumed choice; drop of the pull at "Keep" | killed by T1-LOWSPACE |
| **a guard that is too strong: also keep the pull when it was committing at the start of the run** | **survives, the one worth knowing.** No test resumes a pull whose commit was undone in the same run and then cancels at low space. The code is right. With the mutant the next Sync would take the other PC's data without a question. One row would close it: cut at `committing`, no edit, no room, Cancel, then expect no pending pull |
| the choice also dropped when a resumed "Keep" stops with `moved` or `unstable` | probably survives. The stop rows I found for "keeps the choice" use an error during the upload, not these two answers. It would only ask once more |
| the `plan.kind === 'choice'` condition removed at `declined` | equivalent: a plain upload runs only when no choice is recorded |

Neither survivor blocks: the behavior is right by reading, and the first needs a crash inside the commit step and a full drive.

## Maintainer questions

None.

## Known limitations, one line each

- A crash between Cancel and the record write: the next Sync goes on without a question (MC-16938).
- F1 and F4, if they are not corrected.

## Evidence and artifacts

- Read at the commit: `syncRun.ts` (whole), `pullRecovery.ts` (most), `syncSupersede.ts`; parts of `syncPull.ts`, `syncPush.ts`, `syncCases.ts`, `syncSession.ts`; `texts.ts` (results, dialogs), `flow.svelte.ts` (parts); Rust `base.rs` (`begin_pull_over`, `drop_choice`, `drop_pull`) and `pull.rs` (`pull_drop`, `choice_drop`); the test diffs, T1-CANCEL, T1-DECLINE and T1-LOWSPACE; the `syncFolder` block of `en.ts` and of the seven locales; DESIGN 5.1.1; `S7-copy-r2.md`; `Agents/mc/syncui.md`; gates.md "What may block a change"; `ui-copy.md`.
- Read as claims: `fix2.md`, `fix3.md`.
- Not reviewed: the components in `src/lib/SyncFolder` and `gate.test.ts`. I only saw that `SyncQuestionDialog` shows `storesNote`.
- Not executed: everything except the key and placeholder comparison.
- Artifacts: this file. Copies of the locale blocks and the comparison script are in the shell's temporary folder. Nothing in the repository was changed.
