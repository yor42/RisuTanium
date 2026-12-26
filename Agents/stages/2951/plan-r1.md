STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan: #2951 + #2938 (base 5d45c6e31, first plan)

## Summary
- #2951: take candidate A, made stricter. A waiting changed-files panel holds nothing. The answer first checks that every change it was asked about, and every copy it could read, is still kept. If not, it restores nothing and says so. Only a running Undo stays protected.
- The defect is worse than filed: with 50 of 50 changes held, another reply that made 50 changes kept the Undo of **1** (run on the base).
- Requirements 2 and 3 fail today when another page removes a held change. "Restore anyway" then writes an in-between version of the file and reports "Restored 1 of 1 file." Shown with two pages on a real Node server. This batch corrects it with the same check.
- Candidate B can't meet the requirements on a Node server and only delays the loss elsewhere.
- #2938: one neutral text for the model fits all platforms. The two wrong pick texts need text changes only, no native change.
- Both issues fit one gate round. They share only `en.ts` and the locales.
- A scratch prototype passes. Seven mutants were killed.
- Open: 6 product questions. Q1 to Q3 block #2951, Q4 to Q6 block the #2938 texts.

## Requirements and scope
Requirements 1 to 6 are those of the sizing packet. Also in scope:
- the texts of the seven folder tools, and the "can't be found on this computer" sentence as a separable step;
- the person's texts for the pick codes `io` and `unverifiable` on Android.

Out of scope: the limits, the eviction order, the older-changes notice, native code, the protection of a running Undo.

### Critical contract
**Yes, for #2951:** persisted read/write/GC of the Undo journal (`consent/folder-undo/`). It changes which entries the limits may delete, and when an answer may act on them.
- **Failure if the hold goes without the answer check:** a held change is evicted, the person presses "Restore anyway", and the file gets a version that is neither the current one nor the one before the reply. The current content is still copied first, so nothing is lost, but the result is not what was asked.
- **Failure if the running Undo loses its protection:** its own entries evict the copies it restores from, and that Undo can't be undone.

Gate 1 and Gate 2 for #2951 need `opus-reviewer`. #2938 changes no critical contract.

## Approach and stages

### Candidates for #2951

| Point | A: hold nothing, check on the answer (chosen) | B: hold, don't count held entries |
|---|---|---|
| R1 no content lost | Yes | Yes |
| R2 never act on what was not shown | Yes, by the check | Not on a shared journal. Needs A's check as well |
| R3 say that it can't be done | Yes, by the check | Same |
| R4 other reply keeps a full limit | Yes, count and bytes | Yes on one page. No on a shared journal: another page still counts the held entries |
| R5 running Undo protected | Yes, protected from the check to the end | Yes |
| R6 format | Unchanged | Unchanged |
| Several panels | Nothing adds up | Up to one full limit per open panel. Each reply's step list has its own panel, so there is no small bound |
| Byte limit | Kept | Up to 50 MiB more per panel, on a phone too |
| Operator's limits (#2879) | Kept | Exceeded while a panel is open |
| Other pages, scheduled runs | Same rule everywhere | They don't see the hold and evict the oldest entries, often the held ones |
| Boot trim | Another page's trim is caught by the check | Same check needed |
| Panel open for a long time | Costs nothing | Excess lasts as long as the panel |
| After Cancel or close | Nothing to do | Needs a new trim. It would remove the oldest entries first, often the reply just looked at |

- **C, a hold with a time limit:** same excess and the same check, plus a timer. A hold stored in the journal would be a format change. Rejected.
- **Why A:** B contains A's check plus a second counting rule and a trim after closing. A removes a rule instead.
- **Precedents:** the older-changes notice already holds nothing. MC-12065 has a stale Undo refuse and say why. The wiki promises "at most 50 changes and 50 MiB".
- **Cost of A:** a reply can lose its Undo while its panel waits, as it can today with no panel open. MC-9573 already turns the answer off while a reply runs in the same workspace.

### Stage 1: engine (#2951)
1. The pre-check protects its scope only until it returns, whatever the answer.
2. The ticket also remembers which copies the pre-check could read.
3. The answer, under the folder lock and after the consent check, runs one journal link that:
   - reads the index. Unreadable or newer: refuse as `journal-disabled`, write nothing;
   - checks that every step of the ticket's scope is still in the journal by id. If one is missing: refuse as `changes-gone`;
   - protects the scope in the same link. No await may sit between check and protection.
4. The answer reads the copies again. If one the pre-check could read is gone: refuse as `changes-gone`. This also covers another page evicting between steps 3 and 4.
5. The rest is unchanged: same plan, and each file is compared again right before its write.
6. Cancel drops the ticket only. It never touches the protection of a running answer.

**Why ids are enough.** An entry never changes its content under the same id. If another surface undid a step meanwhile, the file changed, and the existing "a file changed" stop catches it. Later changes of the same run are ignored, as today. A single-step Undo checks only its own step.

**What happens to the journal after the panel**
- Answered: the running Undo is protected to its end, then the next change trims, as today.
- Cancelled or destroyed: nothing, because nothing was held.

### Stage 2: words for the refusal (#2951)
- `changes-gone` gets its own text (Q3) in `UNDO_REFUSAL_KEY`. The grant table inherits it.
- `journal-disabled` keeps "Nothing was restored."
- The controller needs no new logic: it already shows the line, closes the panel and lists again.

### Stage 3: #2938, tool texts and pick texts
**Text for the model.** The seven descriptions go to a desktop folder, an Android folder and a Node assistant's server folder (`advertisedFor`: `folder` and `assistantFolder` use the same list; scheduled runs too). "This device" is wrong on Node, where the browser may be a phone. So no place is named. Replace "the real folder on this computer" with "the real folder you work in" in all seven:
- "List a directory of the real folder you work in. Names are exact: list first, then use the names exactly as listed."
- "Read a text file of the real folder you work in, by line range. ..."
- "Find lines containing a piece of text (plain substring, not a pattern) in the text files of the real folder you work in. ..."
- "Create a file in the real folder you work in, or replace the whole text of an existing one. ..."
- "Replace text in an existing text file of the real folder you work in. ..."
- "Move or rename a file of the real folder you work in. ..."
- "Delete a file of the real folder you work in. ..."

"..." means the rest of the sentence stays as it is. The two code comments follow.

**What an Android pick can return**

| Code | Causes | Text today | Plan |
|---|---|---|---|
| `io` | Before the picker: app folder or plugin gave no answer, saved folders could not be read. Picker: could not be opened, unknown result, no address, malformed reply. After it: list of granted folders or saved folders could not be read, internal failure. Page: consent step threw, unknown reply | "Couldn't read saved folders. Try again." | Change (Q4) |
| `unverifiable` | Pick without read and write access. Taking the permanent access failed, for any reason. Also a `security` error from opening the picker or from the list of granted folders (`tree_err_code`: Denied) | Network folder text | Change (Q5) |
| `not-saved` | Saved folder list is damaged or newer | "Folders can't be saved on this phone right now. Use Forget all folders first." | Keep |
| `store-write-failed` | Saving the link failed | "Couldn't save the folder link. Free some space and pick it again." | Keep |
| `provider-unsupported` | Another provider, no usable volume, no key | Phone text | Keep |
| `drive-root`, `overlap` | Whole storage, another workspace's folder | Phone texts | Keep |
| `floor-dir`, `app-data` | Key folder, the app's own data | Shared texts, no computer or network named | Keep |
| `invalid`, `not-found` | Malformed address, `not-found` error from a plugin call | "This folder can't be used." | Keep |
| `folder-unsupported` | The Android part did not load | "This folder can't be used." | Keep, rare |

- The Android pick code has no path to `this-pc`, `wsl-folder`, `other-share`, `profile-share`, `profile-root` or `sync-folder`.
- The sizing packet names two causes of `unverifiable`. There are two more, both the `security` errors above.
- Every cause of `io` has one common outcome, no folder was linked, so one text is right and no native split is needed.
- **Keys:** keep `folderStoreReadRetry` and change its text (one call site). Add `folderPickNoAccess` and a case for `unverifiable` in `androidPickRefusal`. The desktop table keeps the network text.

### Stage 4: separable, `toolLoop.ts`
`folderMissingToolContent`: "can't be found on this computer" becomes "can't be found". The comment and the two pinned lines in `toolGateFolder.test.ts` follow. Nothing else depends on it. Wait for lane A's answer about #2600. If it can't land here, it becomes a follow-up issue.

### Stage 5: locales, late and small
Two new keys and one changed text, English plus 7 locales, by the translator. Merge `main` first.

## Expected files
- `src/ts/process/mcp/folder/folderUndo.ts`, `folderUndoUi.ts`
- comments only: `src/lib/Utility/folderUndoRun.svelte.ts`, `FolderUndoPanel.svelte` (they say Cancel releases pins)
- `src/ts/process/mcp/folderclient.ts`, `src/ts/process/mcp/folder/folderShare.ts`
- `src/lang/en.ts` and 7 locales
- Stage 4: `src/ts/process/request/toolLoop.ts`
- tests: `folderUndoEngine`, `folderUndoChain`, `folderUndoJournal`, `folderUndoShared`, `folderUndoUi`, `ToolStepListUndo.svelte`, `folderclient`, `folderTarget`, `advertisedFor`, `folderShare`, `WorkspaceFolderSection.svelte`, `toolGateFolder`
- not touched: `folderUndoPlan.ts` (limits and codec), native code, wiki

## Invariants and compatibility
- **I1** Only a pre-check in progress, a running answer and an in-flight write protect entries.
- **I2** An answer writes nothing unless all of its steps and all copies it could read are still kept.
- **I3** Check and protection happen in one journal link.
- **I4** An index this build can't read is never written (MC-350).
- **I5** No format change. The entry fields, ids and codec are not touched. The journal left by an answered Undo in the prototype was read by the released decoders of 0.1.3, 0.1.4 and 0.1.5. 0.1.4 and 0.1.5 also write it back byte for byte. MC-16312 ids stay as they are.
- **I6** Mixed versions on a Node server: a tab on an older version keeps its old behaviour. Nothing it reads or writes changes.
- **I7** The desktop pick texts and the grant tools' texts don't change.

## Acceptance scenarios
- **A1** History full, a panel open, another reply makes a full limit of changes: all of them keep their Undo. The journal holds 50.
- **A2** The same with the byte limit.
- **A3** The panel of A1 is answered: nothing is written, the text of Q3 shows, the panel closes and the lists refresh.
- **A4** Another page removed one held change, then the answer comes: as A3. No in-between version, no deleted file.
- **A5** The answer runs on a full history: its own copies stay to the end.
- **A6** One change's Undo works although other changes of the reply are gone.
- **A7** A file changed after the panel opened is still a stop.
- **A8** The history can't be read at the answer: "Nothing was restored.", nothing written.
- **A9** No folder tool text names a computer, device, phone or server, for any kind of folder.
- **A10** A phone pick with `io` or `unverifiable` shows its new text. The desktop texts are unchanged.

## Required tests
RR = regression reproducer, base 5d45c6e31. CG = compatibility guard, passes before and after. DEMONSTRATED = failed on the base at the stated assertion in a scratch copy. The #2951 rows also passed on the prototype.

| Id | Scenario | Class | Failure on the base | Fixture |
|---|---|---|---|---|
| T1 | A1, A3 | RR, DEMONSTRATED | keeps 1 of 50 | Rig. 50 creates by `journaledWrite` (r1), one file changed, panel, 50 creates (r2), answer |
| T2 | A2 | RR, DEMONSTRATED | keeps 1 of 4 | 5 planted entries of 10 MiB size with real copies, then 4 edits |
| T3 | A4, chain v0 to v1 to v2 | RR, DEMONSTRATED | file is `v1`, expected `mine` | Oldest entry leaves the index, then its copy, as a caps pass does |
| T4 | A4, a create without a copy | RR, DEMONSTRATED | the created file is deleted | Same |
| T5 | A4, copy gone, entry kept | RR, DEMONSTRATED | file is `v1` | Copy deleted only |
| T6 | A4, two real pages | RR, DEMONSTRATED | file is `v1` | `folderUndoShared`: page A opens the panel, page B's write evicts the oldest step |
| T7 | A8 | RR, DEMONSTRATED | a `copy-failed` stop instead of the refusal | Index with `v: 9` |
| T8 | A cancel arrives during a running answer | RR, DEMONSTRATED (engine only, the controller never does it) | 0 of 3 own entries kept | Wire held |
| T9 | A5 | CG | none | 3 edits, 47 other entries, answer |
| T10 | A6 | CG | none | Sibling entry removed |
| T11 | A7 | CG | none | Second change after the panel |
| T12 | J2 (d), second half | RR by changed expectation | 52 entries, expected 51 with the oldest held one gone | Existing test, keep its in-flight half |
| T13 | "an entry pinned by an open Undo choice survives..." | RR by changed expectation | the held entry stays | Existing shared test, turned around and renamed |
| T14 | `changes-gone` has its own words | RR, DESIGNED, NOT DEMONSTRATED. Drive it through the engine's answer, not the table | says "Restored 1 of 1 file." | `folderUndoUi`, literal English text. Also add the code to N12's list |
| T15 | A3 on the surface | RR, DESIGNED, NOT DEMONSTRATED | file changes and the line says restored | `ToolStepListUndo`: open panel, evict a step, press "Skip changed files". Expect the text, no panel, unchanged files |
| T16 | A9 | RR, DEMONSTRATED | all 7 names listed for all three folder kinds | `advertisedFor` with an Android, a desktop and a Node assistant folder. Match `/computer|device|phone|server|\bPC\b/i` |
| T17 | A10 | RR, DEMONSTRATED (old words absent; use the exact new text in the repository) | shows "saved folders" and "network folder" | `WorkspaceFolderSection`, T-S2e rows |
| T18 | A10 table | Update | none | `folderShare.test.ts`: new case and word, 7 distinct texts, desktop guard kept |
| T19 | Pins of the tool texts | Update | none | `folderclient.test.ts` contains "real folder you work in". `folderTarget.test.ts` does not contain "real folder" |
| T20 | Stage 4 sentence | RR, DESIGNED, NOT DEMONSTRATED | "on this computer" present | `toolGateFolder.test.ts`, two lines |
| T21 | Locales | CG | none | `localeParity.test.ts` |

- Unchanged and must stay green: J34 (a) to (d), the ticket tests in `folderUndoEngine` and `folderUndoGrant`, `folderUndoSaf`, `folderUndoExhaustive`, `folderUndoHooks`.
- With the prototype, exactly three existing tests failed: T12, T13 and the code list N12 of T14. The other 282 tests in 9 folder suites passed (240 in 8 suites, 42 in `folderUndoShared`). So did 123 tests in 6 surface suites. The rest of the repository's tests were not run.
- The old decoders of I5 were a diagnostic. No repository copy is planned.

## Mutants to kill

| Mutant | Must fail | Result in scratch |
|---|---|---|
| M1 a waiting panel keeps its protection | T1, T2 | killed |
| M2 no check of the entries | T4 (and T1) | killed |
| M3 no check of the copies | T5 | killed |
| M4 the answer protects nothing | T9 | killed |
| M5 one remaining step is enough (`some` for `every`) | T4 | killed |
| M6 an unreadable index passes | T7 | killed |
| M7 Cancel removes the protection | T8 | killed |
| M8 a single-step Undo checks the whole reply | T10 | not run |
| M9 `changes-gone` uses "Nothing was restored." | T14, T15 | not run |
| M10 one tool text keeps "on this computer" or says "on this device" | T16 | not run |
| M11 no `unverifiable` case for Android | T17, T18 | not run |
| M12 the new Android text goes into the desktop table | T18 desktop guard | not run |

## Risks and trade-offs
- **The asked reply can lose its Undo while the panel waits.** Only when the history is full and it is the oldest. The person is told.
- **Extra presses after a refusal.** Undo, then perhaps the older-changes notice, then the panel again.
- **Window on a shared journal.** Between the check and the last copy read, another page may evict a change without a copy (a create). The created file is then removed as asked, with a copy kept. This lasts for the copy reads only. Accepted.
- **MC-16316 gets smaller.** One of its causes was an open panel that kept later changes. That cause ends. The PR should say so.
- **The changed tool texts** make a cached prompt start new once.

### Phone checks
- **On a Note 9, synthetic data (MC-1666), no personal device:**
  - P1 smoke: answer a changed-files panel in a synthetic folder and see the restored file. It must use only the guarded picker routes.
  - P2 `io` text: needs a picker that can't open, for example with the system file app turned off. That changes a system app, so ask first, or use an emulator.
- **Owed row:** P2 if it is not run. Recommend P1 as an owed row too, because the engine is the same code on every platform.
- **Not reproducible on a phone:** `unverifiable`. I know of no normal way to make Android's picker give less than read and write access. The existing Rust tests cover both main causes, T17 covers the text.
- Nothing here needs the Tab S9 or the Fold 7.

## Premises
- REOPENED in source: protection and ticket life in `folderUndo.ts`; `selectCaps`, `selectWorkspaceCaps`, `selectTrim`; the running-Undo path; `removeOwnedEntries`; boot; controller and panel; refusal words; the whole Android pick path (`SafTreePlugin.kt`, `SafTreePolicy.kt`, `plugin.rs`, `authority.rs`, `refuse.rs`, `wire.rs`, `tree_io.rs`); `pickRefusal`; `advertisedFor`.
- REOPENED by running: the loss for the other reply; the answer after an eviction (sizing: "not executed").
- CORRECTED: `unverifiable` has four causes, not two. The answer after an eviction does more than skip: it writes an in-between version.
- INHERITED FROM SIZING: `toolLoop.ts` is being edited by #2600; other sessions edit `src/lang`.
- `origin/main` has since changed only `en.ts` among the watched paths (folder code, `folderclient.ts`, `toolLoop.ts`, `en.ts`, `src/lib/Utility`).
- MC entries read beyond the brief, single entries only: MC-9572, MC-9573, MC-12065, MC-12925, MC-15032.

### Scratch artifacts
All under `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\design\`:
- `base\`, `fix\`: source copies. **Each has a `node_modules` junction to the main checkout. Remove the junction first, never recursively.**
- `ff2951.test.ts`, `ff2951b.test.ts`, `ff2938.test.ts`, `proto.py`, `mutants.py`, `plan-v0.1.*.ts`
- logs: `base-run`, `fix-run`, `base-shared`, `fix-shared`, `fix-suite`, `fix-sharedfull`, `fix-lib`, `fix-format`, `base-2938`

## Open items
Product questions. Each answer would be recorded as `Kind: product ruling`.

- **Q1. While the changed-files panel waits, may newer changes push that reply's changes out of the history?**
  - Yes, the panel reserves nothing (recommended). The answer then says it can't be done.
  - No, keep them and let the history go over its limits while a panel is open. This needs a new plan and still can't hold on a Node server.
- **Q2. What happens when the answer comes too late?**
  - Restore nothing and say so. The person presses Undo again for what is left (recommended, as in MC-12065).
  - Check again at once and show a new panel for what is left.
- **Q3. The words for that.**
  - "Nothing was restored. Changes this Undo needs are no longer kept." (recommended). It fits one change, a reply and a scheduled run, and also when nothing is left.
  - "Nothing was restored."
- **Q4. The phone text for `io`.**
  - "Couldn't link a folder. Try again." (recommended). True before and after choosing.
  - "Couldn't open the folder picker. Try again." Wrong for some causes.
- **Q5. The phone text when access was not given.**
  - "Couldn't get read and write access to the folder. Choose it again or choose a different folder." (recommended)
  - "This folder can't be used."
- **Q6. The model's words for the folder.**
  - "the real folder you work in" (recommended), true on every platform.
  - "the real folder on this device", as the issue suggests. Wrong for a server folder.

For the orchestrator:
- **Stage 4** waits for lane A (#2600).
- **Leftover, existing behaviour:** a running Undo protects its copies and its own new entries, so on a full history an Undo of many files can evict other replies' changes. J34 (a) shows this for one file. Requirement 5 keeps this protection. Suggest a follow-up issue or an accepted limitation, `Kind: scope cut`.
