[EDITORIAL]

Commit read: `7a259f96c5319842a8bc7093a882a70a82512def`, against base `160e51bcbf5eb7051ff8739137187fb47480ddd5`.

By reading only. No test, build or mutant was run, so "survives" and "holds" below are conclusions from source, not results.

## Summary

No SUBSTANTIVE finding. I found no path to `syncRun` in a release build, no way for Cancel, Escape, a closed dialog or an error to be sent as a choice, no way out of a run that leaves a lock taken by mistake, and no cancel that leaves a half published root. Six EDITORIAL points follow: three gaps in the tests (F1 to F3) and three rare behaviors (F4 to F6).

## Findings

### F1. EDITORIAL. The caller scan lets any file load the flow lazily
`src/ts/syncFolder/tests/callers.test.ts:36` (`isLazyModule`), the rule in `violationsOf`, and the allowed example "a lazy load of the flow".
- The scan forbids only a static import of `ts/syncFolder/flow.svelte` outside the feature. A shortcut or a startup task that does `(await import('.../syncFolder/flow.svelte')).pressSync()` passes it. `pressSync` (`flow.svelte.ts:661`) and `start` do not ask `syncFolderOffered()` themselves; only the settings section, row and search item do.
- No such caller exists today. The only loader of the flow is `src/lib/SettingsShell/data/DataSyncFolderRow.svelte`.
- Smallest correction: let the scan allow the dynamic import of the flow only from that one file, or return at once from `start` when `syncFolderOffered()` is false.

### F2. EDITORIAL. The real wiring of the flow has no test that runs it
`src/ts/syncFolder/flow.svelte.ts:618-647` (`appPorts`).
- `flow.svelte.test.ts` injects its own ports. `syncLanded.test.ts` and `syncPluginHold.svelte.test.ts` call `syncOnPage` with `keepLandedPage` directly. A search of the tests found none that runs `appPorts`.
- `run: page.syncOnPage` replaced by a bare `syncRun` type-checks and survives, and would drop the whole pull guard. A wrong `finishLanded` or `landed` survives too. The wiring at this commit is correct.
- Smallest correction: a test that builds `appPorts` over mocked modules and compares the members with the exports of `pageDeps` and `pullCommit`. A source check on those lines would also do.

### F3. EDITORIAL. `quietBusy: true` of the flow is not pinned
`src/ts/syncFolder/flow.svelte.ts:454`.
- The rig of `flow.svelte.test.ts` does not pass `quietBusy` on, so removing the line survives. `pageDeps.test.ts` and `rtbRestoreHold.svelte.test.ts` prove only that the option works once it is set.
- Effect of the mutant: a refused pull would also show the backup-load message. No data is at stake.
- Smallest correction: assert `own.quietBusy === true` in the `deps` port of the rig.

### F4. EDITORIAL (known-limitation). A finished old pull can cut off a running reply
`src/ts/drive/sync/pullRecovery.ts:412-424` (`finishFromStage`).
- Steps: a pull crashes after its commit; the app starts again; the person starts a chat reply and presses Sync while it runs. The finish does not pass the busy check that a new pull meets at its commit. The page is then locked, and the restart ends the reply.
- Likelihood: rare, as it needs a crash in a short window and then a running reply. Loss: the unsaved rest of that reply. Earlier edits are saved first.
- `PLAN-S7.md:826` accepts the same loss only for the store written back after an upload.
- Smallest correction: one line in the PR body.

### F5. EDITORIAL (known-limitation). Another task card can hide the card of a foreground upload
`src/ts/alertTask.svelte.ts`, `alertTask` (a new card resolves the old one as `replaced`), and `src/ts/syncFolder/flow.svelte.ts:182-186`.
- Steps: an upload runs in the foreground, and other work that is already running opens its own task card. The Sync card is replaced. The page stays covered, with no Cancel, until the upload ends.
- Likelihood: rare, because the cover keeps the person from starting other work. Loss: none. The cover goes when the run ends, so the app is not stuck for good.
- Smallest correction: one line in the PR body.

### F6. EDITORIAL (known-limitation). One store restored, then an unexpected error at the next
`src/ts/drive/sync/heldSides.ts:302-328` and `src/ts/drive/sync/syncRun.ts:253-262`.
- Steps: the record names two half written stores. The first is written back, then the second throws an error that is not a `SyncNativeError`. `writeBackHeld` throws, so `finishLanded(null)` is never reached, the page is not marked, and the plugin storage opens again. A plugin could then write its old value over the restored store.
- Likelihood: very rare. It needs an earlier failure that left two stores half written, and then a second, unrelated one. That is below the bar of gates.md "What may block a change".
- Smallest correction, optional: when a store was restored before the throw, call `finishLanded(null)` and then rethrow.

## Answers to the questions

**1. The gate holds.** `syncFolderOffered()` (`offered.ts:5`) is `import.meta.env.DEV`. It gates the section, the row and the search item (`dataShellSettingsData.ts:59, 107, 108`). `pressSync` and `chooseAnotherFolder` are called only from the row. `App.svelte` loads the screens only when `hostState.screen` is set, and only the flow sets it. No file in `src` imports `devSyncSandbox`. V3 plugins run in a sandboxed frame and cannot import app modules. The automatic delete is reached only through `syncRun`. The limit of the test is F1.

**2. Answers hold.**
- Each button carries the same option object that `answerFor` turns into `use`, `finish`, `mine`, `stores` or `confirmedEmpty`, with the fingerprint of the question unchanged.
- "Later", Cancel, Escape, Back and a replaced screen all end as cancel, and nothing is sent. An error ends the run and is never read as a choice.
- If the question changed meanwhile, the engine compares the fingerprint and asks again. The screen says that something changed, and nothing is preselected.
- The arm guard and the block on key repeat keep a leftover press from answering a new screen.

**3. Locks and order hold.**
- `pullCommit.ts:565-566` saves and then takes the hold. The hold is released on every end before the commit and on a definite refusal. It stays when the commit landed or could not be confirmed, and there the page is marked before anything else (`pullCommit.ts:620, 625`).
- `syncOnPage` closes the plugin storage and opens the restore run at `pull` and at `store`, before the page's own watch is asked. It gives both back in `finally`, except on a landed page.
- `keepLandedPage(null)` marks, saves, then locks, also when the save fails. After a stopped finish the lock is taken only when the page is clean, so unsaved edits can still be saved.
- Old page over a landed pull: autosave is stopped by the write lock, a plugin by the closed storage, and a memory job or a reply by the busy check at the commit (F4 is the exception, and there the page is locked too). A window close is bounded by the quit watchdog.

**4. Cancel of an upload holds.** The last look is `meter.report()` at `syncPush.ts:1483`, right before `phase('publish')` and before `pushPrepare` and `pushPublishRoot`. A cancel therefore leaves no root and no prepared record. The pending push and its packs stay; only a recorded choice is dropped. A repair and a superseding publish have no Cancel.

**5. Work at the same time holds.** `hostState.running` and the run lock on the Rust side stop a second Sync. A restore, import or install refuses while Sync runs. In the other order, an upload only reads, and a pull refuses at its commit as `busy` while the other work runs.

**6. The Rust part holds (MC-350).** The name is a member of `folders[<id>]`, and the record stays v1. An older build accepts any object there, reads the record and keeps the name. A record without a name reads as no name, and the flow asks only for the name. `tests_record.rs` covers both the empty entry of a build without names and a name surviving bind, pick and update. A stored name that breaks the rule counts as no name, and the record stays usable.

**7. Tests.** The engine and page tests can fail on the main mistakes: a missing drop or a wrong drop after Cancel, no lock after a landed pull, an opened plugin storage, a wrong order of phases. These mutants survive, as far as reading shows:

| Mutant | Question | Finding |
|---|---|---|
| A shortcut or startup task lazily loads the flow and calls `pressSync` | 1 | F1 |
| `appPorts().run` = bare `syncRun` | 3 | F2 |
| `appPorts().finishLanded` or `landed` wrong | 3 | F2 |
| `quietBusy: true` removed in the flow | 5 | F3 |

## Maintainer questions

None.

## Non-blocking improvements

- F1 to F3: three small test changes. F2 is worth the most, because it guards the one line that connects all the locks.
- F4 and F5: one line each in the PR body. F6: optional.

## Evidence and limits

- Method: `git show`, `git grep` and `git diff` at the commit only.
- Read: the sync engine and page modules named above, the flow and its screens, the plugin storage gate, the restore hold, `src-tauri/src/sync_folder/{pick,record,base}.rs`, the close and quit part of `desktop_shell.rs`, `PLAN-S7.md` and the syncui decisions.
- Test bodies read: `callers`, `gate`, `syncLanded`, `pageDeps`, the T1-NAME row of `tests_record.rs`, and `flow.svelte`.
- Read by test names or in part only: `syncWatch`, `syncPluginHold`, `pluginStoreGate`, `answers`, `loss`, `screens`, `setup`, `SyncHost`, `SyncDialogs`, `tests_pick.rs`. A weak assertion inside those would not have been seen.
- Artifacts: this report, and one scratch copy of part of `syncRun.ts` in the shell's temp folder. The repository was not changed.
