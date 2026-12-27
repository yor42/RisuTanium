[EDITORIAL]

Commit read: `8df0eb25200a2f2dc2e7bd6197d05f68f4c9c5ab`, base `628a8873e4cc5962a051e111c29ac12fe985e397`. Gate 2 of #2587 PR 1, part B (pages, rest of the diff, records).

## Summary

No SUBSTANTIVE finding in part B. I found no stuck state, no lost or mixed data, and no empty dialog on a path normal use reaches. Seven EDITORIAL points follow, mostly wording in the records and small page behaviour. Two should be handled before merge: the handoff names a Gate 2 report that is not in the commit (E1), and the PR body ticks CI boxes I could not confirm (E2).

Method: reading at the commit, two scratch scripts over the locale and component text, and some of the PC pictures. No test, build, type check or mutant was run (the brief forbids it), so "tests can fail" below is by reading.

## Findings

### E1. EDITORIAL, fix in this PR. The handoff points to a file that does not exist
`Agents/stages/410/STAGE_HANDOFF-S7.md`, "Evidence": "Gate 2 of PR 1: `S7-gate2-1-r1.md`". `git ls-tree` of `Agents/stages/410/` at the commit has no such file. A new session would look for it and not find it.
Correction: commit the Gate 2 report(s) under that name, or name what is actually committed (this gate has two parts).

### E2. EDITORIAL, fix before merge. Two statements of the PR body draft
- "Checks": `pnpm test`, `pnpm check` and `pnpm build` are ticked as passing in CI. The only CI log in the session scratch is older than the last source commit and shows unit shard 1 failed. Tick them after a green run on the pushed head. `GATE2_RESULT` is still a placeholder.
- "Parts already sent are kept, and the next Sync asks again." A canceled plain upload asks nothing; only a canceled choice does (the in-app text `canceledAsksAgain` is conditional for that reason).
Correction: "Parts already sent are kept. If there was a question, the next Sync asks it again."

### E3. EDITORIAL. The handoff leaves out two things PR 2 needs
The texts shipped by PR 1 already name controls that do not exist yet: "Forget this folder" (`stop.otherFolder`), "Forget the folder, then choose it again" (`folder.unreadable`), "Check and repair" (`stop.damaged`, `dialog.damagedLine`), "Clean up" (`sweep.unreadable`). In PR 1 a PC with a paired folder also has no way to choose another one: the row shows "Choose another folder" only for an unfinished or unreadable state. This follows the plan (Forget is PR 2) and PR 3 waits for PR 2, so no user reaches it.
Correction: one sentence in "PR 2": the controls carry exactly these names, and Forget is the way out of `folder-changed` and of a folder that must be replaced.

### E4. EDITORIAL (known-limitation). The row can show an old success after a failed Sync
`src/ts/syncFolder/flow.svelte.ts`, `finish()`: `hostState.lastResult` is set only for a `result` ending and never cleared.
Steps: Sync ("Up to date."), later press Sync again and get a stop such as a storage error, press OK. The row under the button still says "Up to date." The error was shown, nothing is lost.
Smallest correction: set `hostState.lastResult = null` when a press starts. The plan says "a last result is shown until the page is reloaded", so this can also stay as it is.

### E5. EDITORIAL (known-limitation). A new upload card shows "Saving" for a moment
`flow.svelte.ts`, `openCard('upload', 2)`: `setStep` is throttled (250 ms), so the card first publishes step 0 with Cancel and "Keep going in the background". The PC picture `p12-card.jpg` shows exactly this. It corrects itself; Cancel pressed then cancels the upload, as expected.
Smallest correction: none needed, or give the task an initial step.

### E6. EDITORIAL. A key that nothing reads
`syncFolder.background` ("Keep going in the background") is in all eight locales and no source under `src/ts/syncFolder`, `src/lib/SyncFolder` or the row reads it; the button uses the task card's own label. Remove it from the eight files, or leave it for PR 2 and say so.

### E7. EDITORIAL. The header of the rulings file
`Agents/mc/syncui.md` says "MC block 16930..16939" but also holds MC-16960 and MC-16961. Name the second block. I found no other use of those two numbers.

## The six questions

**1. Plan sections 6 and 7.** Built as described. Checked: the row states (no folder, unfinished, ready, running, unreadable, newer, off desktop with `aria-disabled` and reason, polite live region); the host after `TaskHost`, outside every inert scope, stepping aside for a covering alert with the name and store picks kept in `hostState`; set-up with labels, `aria-describedby` problems, Enter except during IME input, password cleared on answer and destroy; one question dialog with Cancel first and focused, Escape and Back as Cancel, arm delay, held-key guard, radio groups with legend, folded lists with `aria-expanded`; the pull screen with no Cancel and its reason; the restart screen with one button, Escape and Back inert, the other lines announced once; card steps and the offer of Cancel and background from upload only (apart from E5). Added beyond the plan: a Cancel button on the folder warnings, which is harmless. The "Backup" note sits under the choices and is in no `aria-describedby`; the plan does not ask for it. Narrow and zoomed: the CSS wraps buttons and lets the dialog scroll, and `look-ko-zoom2.jpg` agrees. No new missing item beyond E3 (PR 2 controls).

**2. Stuck, lost typing, wrong or empty text.** None found in normal use. A half-typed password is lost when another alert takes the page; the plan states this. Cancel at low space closes without a message, as planned. A run that only finishes a superseding step cannot give an empty result: `done()` sets `resumed`, so its line is there. The restart screen reopens after a failed or returning restart call. A card in the background ends as a finished, canceled or failed task and the cover is released.

**3. Theme.** The row uses `--settings-*`; the dialogs use `--nexus-*` and `--pattern-*`; `src/styles.css`, branding, Legal and capabilities are unchanged. The `sharedTokenConsumers.ts` additions all name `sync-folder.css`; its direct `--nexus-*`, `--font` and `--radius-field` uses are listed. The additions for `--nexus-*-rgb` follow from pattern variables, which I did not trace; the consumer test in CI decides.

**4. Languages.** Scratch script over the added block of each file: 270 keys in each of the eight, none missing or extra, same types and arity, every name, time, list and count placeholder carried, no `undefined` in any output. Values equal to English are only "Playground", "Presets" and "Plugins". `insideAppData` is renamed in all eight, in `texts.ts` and in the tests; `git grep` finds no `appData` key left. The corrections of `S7-copy-r3.md` F2 (German) and F3 (Spanish) are applied; F1 is not, and the PR body lists it as a limitation. Of `S7-conn-r1.md`, the F1 to F3 test gaps are closed in the later commit (the caller scan names the one loader, a wiring check over `appPorts`, `quietBusy` asserted); F4 to F6 are listed as limitations.

**5. Tests.** T1-GATE, T1-CALLERS, T1-PLATFORM, T1-CARD, T1-COVER, T1-ALERT, T1-UNSAVED, T1-ANSWERS, T1-CHANGED, T1-TABLES, T1-COPY, T1-DIFF, T1-RESULT, T1-PASSWORD, T1-DIALOGS and T1-SETUP exist. Read in part: gate, the Data page diff, the row, dialogs, host and the card and cover part of the flow tests. Their assertions turn on the behaviour named (both `DEV` values, inert ancestors, focus, arm delay, order of phases), so the matching mutants should fail them. The App.svelte and `appPorts` wiring checks are source-text checks; they fail on a removed or changed line and prove no more than that. `localeParity` is the existing test.

**6. Records.** The PC rows match the plan's steps and state their differences; no source under `src` changed between the served page (`7c00fb95a`) and this commit, and `src-tauri` is unchanged since `7a259f96c`. MC-16960 and MC-16961 agree with the code (`lastInteraction` is set on opening a character; the row is only in the new Settings screen). The handoff is enough to start PR 2 or PR 3 apart from E1 and E3; the files it names exist, apart from the one in E1. The PR body agrees with the code apart from E2.

## Maintainer questions

None.

## Not read or not checked

- `texts.test.ts`, `answers.test.ts`, `screens.test.ts`, `setup.svelte.test.ts`, `loss.test.ts`, `hostState.svelte.test.ts`: names and fragments only, so a weak assertion inside them would not be seen.
- The wording of the six non-English, non-Korean and the Korean locale was not re-reviewed; only structure. The seed reviews cover wording.
- No screen reader, no real window resize; the pictures looked at were `p11-a-setup`, `p11-b-question`, `p12-card`, `p12-bg`, `p12-reopen`, `look-ko-zoom2`.
- No hand-back checklist table was supplied to this part, so none was checked against the diff.
- Engine, plugin gate and the truth of the loss sentences belong to part A.

## Artifacts

This report, and two scripts (`loc.cjs`, `unused.cjs`) in the session scratch folder `scratch-g2b`. Nothing in the repository was changed.
