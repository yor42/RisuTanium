[EDITORIAL]

Commit read: bc86c5d25ef8e22980fd24b0808c3a12b3c76786 (base 405995d4840f733c022d497883631c061f3652ce). Part B: pages, languages, the three corrections.

## Summary

No finding reaches saved data, a key or password, an outsider, or a stuck app, and none is a fault in normal use that would block. The five findings below are editorial. No test run, type check or mutant was run (the brief excludes test runs and builds; CI has them), so test strength is judged by reading only.

## The open judgement: AC13, silent rename and forget

Not blocking.

- AC13 names "password change, forget and the saved list". Password change and the saved list show a sentence (`rewrapText`, `SAVED_LIST_TEXTS`).
- Forget shows no sentence, but the effect is on screen. `refresh()` runs after the press; Check and repair, Clean up and More go away, the main button reads "Choose a folder", and focus moves to it (`DataSyncFolderRow.svelte`, `press`). That is the observable the plan's T2-FORGET names ("the row goes back to 'no folder'"). The confirm before it already said what would happen. I count AC13 as met.
- Rename is not named by AC13. It does show nothing at all, and the row never shows the PC name (finding E1).

## Findings

### E1. A successful rename gives no sign (EDITORIAL, known-limitation, plan-level: no)

- Where: `src/ts/syncFolder/flow.svelte.ts`, `Press.rename` (`return saved ? CLOSED : ...`).
- Steps: More, "Change this PC's name", type, Save. Every rename, which is rare.
- Lost: nothing. The dialog closes and no place on the row shows the new name. Silence means success, because both failure paths show a message.
- Smallest correction, if wanted: end with a one-line result ("Saved." already exists as `savedList.saved`).

### E2. Two sentences speak of a Sync during upkeep (EDITORIAL, known-limitation, plan-level: no)

- Check and repair with too little room on the drive opens `lowSpacePrompt(..., 'upload')`, which reads "This sync needs about {size} on the drive of the sync folder." No Sync is running. Rare (only when a repair is needed and the drive is nearly full). The amounts are right and Cancel works.
- A refused `forget` with the code `busy` or `io` goes through `folderText`, giving "... then sync again." or "Couldn't save the folder choice. Try again." `busy` needs a run held in the Rust part while the page runs none, so it is very rare.
- Smallest correction: a Check form of the low-space line; `retry.busy` for `busy` outside a Sync.

### E3. A CSS comment states something the rule does not do (EDITORIAL, fix-in-this-PR if the branch is touched, plan-level: no)

- Where: `src/lib/SyncFolder/sync-folder.css`, the last block: "a name can be long, so the box stays at the first line".
- The rules added there set only `display`, `gap` and `min-width`. The `[data-part="sync-folder-dialog"] label` rule above keeps `align-items: center`, so on a wrapped name the box sits at the middle.
- Correction: add `align-items: flex-start` to the files labels, or drop the sentence.

### E4. The "nothing happens" upkeep row test waits a fixed number of rounds (EDITORIAL, known-limitation, plan-level: no)

- Where: `DataSyncFolderRow.svelte.test.ts`, "while a press that is no Sync runs, everything is disabled and the main button keeps its name".
- After `actionOf('check')!.click()` it calls `settle()` (six rounds) and expects `page.order` to be empty. If the `unavailable` guard in `press` were removed, the order is filled only after the mocked chunk loads, which the file itself says can take longer than a fixed number of rounds. On a slow runner the test can pass with the guard gone. The `aria-expanded` check in the same test does not depend on this.
- No rewritten wait loosened an assertion.

### E5. The repeat-key guard of the clean-up confirm has no test (EDITORIAL, known-limitation, plan-level: no)

- Where: `SyncCleanDialog.svelte`, `onConfirmKeydown`. I found no test in `SyncUpkeepDialogs.svelte.test.ts` that fails without it. Cancel has the first focus, so reaching it needs a deliberate Tab to the button first.

## Answers to the brief

1. Row and dialogs. Row states match plan section 7: no folder; unfinished (Finish set-up, Choose another folder, Forget this folder); unreadable (Choose another folder, Forget this folder); ready (Sync, Check and repair, Clean up, More with four actions); running (disabled; "Syncing…" only for a Sync). The three labels are exactly "Forget this folder", "Check and repair", "Clean up". Clean-up focuses Cancel, lists first, leaves `body` items unticked, keeps held files without a box, and answers the listed objects themselves. Forget uses `PatternWarning` with an arm delay; Escape and Back cancel. The password form focuses the current-password field (it is not a confirm of a loss). Dialogs have accessible names. The long list scrolls as one dialog, is reset to the top, and names wrap (`overflow-wrap: anywhere`). The ticks live in `hostState`, so they survive an alert on top; typed passwords are dropped there, which is intended. The `yielded` path itself is unchanged from PR 1.
2. Ends of a press. `Press.run` closes the card and releases the cover in `finally`; `start` clears `running` and `upkeep` in `finally`. Every screen the new presses open is rendered by `SyncHost` and has a Cancel. Cancel at a password, list, form or confirm ends `CLOSED`. A card in the background is finished, failed or closed and the cover released. The only end that never returns is the restart screen, by design. I found no path that leaves the app covered or the row disabled.
   - Note: when a press ends on a card in the background with a message that offers an action (Forget, Choose a folder), the card shows the sentence only. The same action is on the row (More, "Forget this folder"). Same structure as PR 1.
3. Corrections of PR 1.
   - `lastResult` is set to null at the start of each press in `createSyncFlow.start`, chained presses included.
   - `syncFolder.background` is removed; I found no reader in `src/ts/syncFolder` or `src/lib/SyncFolder`, and the key sets of the eight languages match.
   - `SyncDid.pulled` is filled from the root in both places that report a pull (the direct pull and the recovered one) and `resultLines` reads it instead of the answered question. `screens.test.ts` has cases for a pull without a question, a stale answer, and a pull finished after a cut.
4. Texts. Tables are typed `Record`s over their code types; unknown codes fall back to a sentence. No sync app is named in the new strings. The upkeep stop and unlock sentences do not ask to "sync again" except where a Sync is the action (`check.elsewhere`, `clean.absence`, `clean.unsettled`) and in E2. Counted strings have singular and plural forms.
5. Languages. A script loaded all eight `syncFolder` blocks: 348 keys each, no missing or extra key, no type or argument-count difference. Quoted control names in every language equal the label of the control in that language (`tools.checkRepair`, `tools.cleanUp`, `tools.forgetFolder`, `dialog.keepThisData`, `sync`, `title`). I read the loss, limit and uncertainty strings (`noUndo`, `undoMove` with 7 days, `password.unsure`, `password.oldMayOpen`, `check.elsewhere`, `check.incomplete`, `forget.text`): none is weaker than the English. This is a reading for strength of claim, not a native-speaker review.
6. Tests. By reading, the flow tests would fail without the behaviour for: the save before Check, Cancel and background state per step, one password per clean-up, wiping of both passwords on a throw, forget only after the confirm, `lastResult` cleared for every press kind, one press at a time, and the restart screen. The dialog tests assert focus, item identity, ticks, arm delay, Escape and Back. Exceptions: E4 and E5.

## Known limitations (one line each)

- A canceled or failed upkeep press clears the previous result line on the row (intended by correction 1).
- The More section stays open after its actions until pressed again.

## Not read or not checked

- Part A's subjects (what deletes, moves, repairs or re-keys, the Rust list-of-deletes command, `rewrap` and `syncCheck` internals beyond what the pages show).
- No test, `pnpm check`, build, mutant or live screen was run. Layout on a small window, focus order in a real webview and screen-reader speech are from source only.
- The coders' reports were not used.
- `setup.ts` has no change in this diff.

## Commands and artifacts

- Read-only `git diff`, `git show`, `git grep` against the commit; `git status --short` was empty at HEAD bc86c5d25.
- One Node script that imported the eight language files from the worktree to compare keys, arities and quoted names.
- Scratch outside the repository: `%TEMP%\risu-b715\syncui2\gate2b-scratch\` (`loc.mjs`, `hooks.mjs`, `reg.mjs`, `loc.txt`). Nothing in the repository or index was changed.
