[EDITORIAL]

Commit read: `8df0eb25200a2f2dc2e7bd6197d05f68f4c9c5ab`, base `628a8873e4cc5962a051e111c29ac12fe985e397`. Issue #2587, PR 1 (PR #3039), part A: saved data and the data-loss dialogs.

Method: everything below is from reading the source and the tests at the commit. I ran no test, build or mutant (the brief forbids it). Where I say a test can fail, that is a judgement from its assertions.

## Summary

No SUBSTANTIVE finding. I found no path from the press of Sync to the restart that loses or mixes saved data or leaves the app stuck. The sentences of all 16 questions match what the engine does with the answer sent, and Cancel is the default in each. No release build reaches `syncRun`. Two EDITORIAL findings follow; neither needs a change before the merge.

## Findings

### 1. EDITORIAL, known-limitation: the result of a pull can name the wrong PC and time

- Where: `src/ts/syncFolder/screens.ts:46` (`pulledFrom`) and `:70`; used by `src/ts/syncFolder/texts.ts:377` (`actionLine`) and `:411` (`omittedLines`).
- Cause: the screen names the sync of the last answer. The engine acts on an answer only if the question still stands (`answerStands`, `src/ts/drive/sync/syncRun.ts:761`), and `SyncDid` does not say which sync was taken.
- Steps: a question lists syncs and nothing changed on this PC. While it is open, a third PC's sync arrives that settles the folder and continues from this PC's base. The person presses "Use X's data". The run now finds a plain pull of Y with no question, so the answer is void, and the result reads "This PC now has X's data from T".
- Likelihood: rare. Lost: nothing. The pull is a safe forward step; only the name and time in one line are wrong.
- Smallest correction: let `SyncDid` carry the device and time of the pulled sync. The handoff already lists this as optional for PR 2. Until then, one line in the PR body.

### 2. EDITORIAL, known-limitation: three texts name controls that come only in PR 2

- Where: `src/lang/en.ts:6160` ("Forget this folder"), `:6166`, `:6167`, `:6344`, `:6345` ("Check and repair"), `:6233` ("Clean up").
- Steps: in a dev build of PR 1, sync with a folder that was set up again. The stop tells the person to choose "Forget this folder", which PR 1 does not have.
- Likelihood: dev builds only, and planned (plan section 6a, MC-16930). Lost: nothing; the rest of the app works.
- Correction: none, as long as PR 2 merges before PR 3 shows the row in release builds.

## Answers to the six questions

### 1. Does the code do what the plan requires?

Yes, for sections 1 to 5, 6i and the checklist.

| Checklist item | Result |
|---|---|
| E13 `publishLost`, and the base named last under "Keep this PC's data" after a restore | met, also for mixed, worn and neutral |
| E14 `endStoppedReplace` locks only when the save is clean | met, with a test |
| E15 order of Leave, `pageEnding` asserted | met |
| E16 T1-FLIP (c) and the started-write case | met |
| E17 `keepLandedPage(null)` locks in `finally` | met, with a test |
| E18 engine half in `syncLanded`, screen half in the screens test | met |
| E19 the disk sentence of `landedUnsure` | met |
| E20 texts | met; the superseded sentence was changed later by the wording review |

Beyond the plan, all covered by MC-16939 or the wording review:

- The `check` phase is sent again after a dropped or broken pull, and before "Keep this PC's data" over a pull.
- A pending pull and its choice are dropped when the person cancels at the guard or at low space.
- The choice is dropped when the person cancels an upload at low space.

I found nothing missing.

### 2. Can a path lose or mix data, or leave the app stuck?

None found.

- **Cancel.** At the password, form, pick warning, question, empty-data confirm, low space and unsaved changes, a closed or replaced screen always answers `cancel` and nothing is sent. The upload's Cancel is last looked at just before the publish. The drop reads the record again and never drops a pull that is committing or has landed.
- **Thrown error.** The guard is released in `finally`. The person gets a message, or the restart screen if data has landed.
- **Second Sync.** Blocked by the running flag, by the native run lock, and by the restart stop on a page that holds landed data.
- **Backup or restore beside it.** All backup loaders refuse while the sync's busy entry exists. Cleaning and maintenance stop on busy. In the other order, the pull stops as `busy` before the commit.
- **Plugin writes.** The gate closes for the pull and the store step, waits for writes already started, releases held writes in order when nothing landed, and stays closed on a landed page. Every access to the two plugin storages that I found passes the gate.
- **Page after landing.** The write lock and the vector hold stay. `taskShown()` counts the page cover, so the inert scope, the quick chat window, previews and the start-up restore all see a covered page. If the relaunch fails, the restart screen comes back.

Accepted limitations I met and do not report as findings: F4, F5 and F6 of the engine report, the question that opens plugin storage in the worn and mixed cases, and the power cut (MC-15734).

### 3. Is each dialog true for the answer it sends?

Yes. I compared each sentence with `choiceFor`, `overOf` and the options of the ask: join, diverged, superseded, unlinked, competing, rolled-back, rollback, publish, own-unreadable, broken-sync, restored-pull, neutral, mixed, worn, empty-publish and held-store.

- "Finish that sync" names only the syncs it settles. Others stay and are asked about later.
- Store choices are sent only with "Keep this PC's data", and the note beside "Use" and "Finish" says so.
- The empty-data confirm sends the first answer's store choices again.
- Cancel is the first choice, has initial focus, and equals Escape and Back. The other buttons have the arm delay and ignore a held key. Low space and unsaved changes also start on Cancel. The restart screen has only "Restart now".
- T1-LOSS and T1-ANSWERS press the choices through the real engine. T1-COPY pins the whole dialog of each case.

### 4. Can a release build reach `syncRun`?

No path found. Only the folder row loads the flow. The section, the row and the search item are behind `syncFolderOffered()`, which is the dev flag. `App.svelte` loads the sync screens only after the flow sets a screen. No shipped file imports the dev sandbox. The older settings page does not have the row.

### 5. Rust

- The name is stored under the folder's entry in the version 1 record. An older entry without a name reads as paired with no name. A damaged name reads as no name and the record stays usable. The name survives binding, picking and updating; forgetting the folder drops it.
- `set_name` trims, accepts 1 to 64 characters, refuses control characters, and saves nothing when no folder is paired.
- Replies carry the folder's own name, flags, names, a tag or a bare code. None carries a path, and the tests assert that.

### 6. Tests and the corrections of the engine report

The PR 1 tests required for this scope exist. The ones I read in body have assertions that would fail on the named faults.

- F1, correct: the scan reports a dynamic import of the flow by any file other than the row, with samples both ways.
- F2, correct as the accepted alternative: a check of source lines, not of behaviour.
- F3, correct: the test rig asserts `quietBusy`. When it is removed, the tests fail through waiting rather than through a direct assertion, as the handoff says.
- Wording review: the German and Spanish corrections are as proposed. The guard mutant that survived now has a test ("a resumed pull whose commit had not run").

## Maintainer questions

None.

## Non-blocking improvements

- The F2 check breaks on reformatting. A small behaviour test of the wiring would be sturdier. Optional.

## Evidence and limits

**Read in full or in the relevant part:** the `src/ts/drive`, `src/ts/plugins`, `src/ts/process` and `alertTask` changes with the engine code around them; `flow.svelte.ts`, `answers.ts`, `screens.ts`, `setup.ts`, `offered.ts`, `texts.ts`; the English strings of the feature; the sync dialogs, the host and the row; the `App.svelte` change; the Rust changes; the PC rows.

**Test bodies read:** syncLanded, syncPluginHold, loss, answers, gate; most of callers; large parts of the flow, syncWatch and texts tests; the Rust test changes.

**Tests seen by name only, so I do not vouch for their assertions:** the rest of syncWatch (parts of T1-DECLINE, T1-LOWSPACE, T1-EDIT, T1-OWNGAP), pageDeps, syncNative, pluginStoreGate, busyActions.pause, hostState, screens, setup, SyncHost, SyncDialogs, alertTask.cover, the row's test, and the additions to backupWorkGuard and rtbRestoreHold.

**Not read:** DESIGN.md, the three Gate 1 reports, the sizing report, the first two wording reports, the plan's "Expected files" list, the implementers' hand-backs (I checked the plan's checklist against the source instead), the CSS, and the locales apart from the German and Spanish corrections.

**Not checked by me:**

- Mutant results in the handoff are the session's claims.
- The CI log I saw did not name its commit. Shards 3 and 4 were still pending in it and shard 1 was not in the part I saw. Confirm that CI is green on this commit before the merge.
- The PC rows were run on a debug build of `7a259f96c`, not on this commit. All PR 1 rows say PASS there, and the Rust code has not changed since.

## Artifacts

This report only. Nothing in the repository was changed.
