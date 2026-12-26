STATUS: ACCEPTED (r3, Gate 1 round 3 [EDITORIAL], see S7-gate1-r3.md). The checklist at the end overrides the text above it.

# Plan r3: #2587 (#410 stage S7), sync folder pages

Base `887e97acf` plus the uncommitted `S7-size.md`, `PLAN-S7.md` (r2), `S7-gate1-r1.md`, `S7-gate1-r2.md` and `Agents/mc/syncui.md`. Source read only. Nothing was built, run or tested. Paths are relative to the worktree; `sync/` means `src/ts/drive/sync/`, `rust/` means `src-tauri/src/sync_folder/`. Answers to the findings of Gate 1 round 1 and round 2 are in the last two sections.

## Summary

- Three PRs (MC-16930). PR 1: set-up, Sync, its 16 questions and results. PR 2: clean-up, Check and repair, password change, forget, PC name change, saved list. PR 3: removes the gate after D13 and the owed rows.
- One function, `syncFolderOffered()`, gates the row and its search entry. It is true only in a development build. A source scan pins that nothing else reaches a Sync.
- The engine gets one optional member, `deps.watch` (phase, upload progress, cancel), one stop code, `canceled`, and one fact for a wrong "incomplete" (`ownGap`). No format changes.
- After a pull, the page's `finishLanded` keeps the lock closed and returns instead of restarting. The result then stays with "Restart now".
- One **pull guard** in the page. It closes the plugins' own storage when a run starts to pull, to finish an old pull, or to write a store back. It opens again only if the run did not land. A write that waits there is not counted as work in flight.
- One rule for the app's other alerts above every sync screen, and a sync's own question for unsaved changes. Loss sentences that are true for every offered sync.
- Changed in r3: the sync that this PC is based on is always shown with its device and time, as "the sync this PC last had". After a pull another PC made it (F8). The tests pin the plugin count and the end of a run that throws (F9).
- Changed in r3: when the finish of an old pull stops after it began to write, the plugin storage stays closed and the restart screen shows. The signal is one more phase, `replace`.
- Size: about 7,200 lines, of which about 1,520 are the seven locales. No maintainer question is open.

## Requirements and scope

**What people get.** One place, Settings > Data > Sync folder. They pick a folder, name the PC, set a password, press Sync, answer a question when two PCs disagree, and see what happened.

| In | Source |
|---|---|
| Set-up, join, Sync, 16 questions, results, restart screen | PR 1; MC-16930 to 16935 |
| Clean-up, Check and repair, change password, change the PC's name, forget the folder, save the list of deletes | PR 2; MC-16930, 16931, 16935, 16936 |
| Show the row; off desktop it is disabled with a reason | PR 3; MC-16930, MC-12977 |
| No sync app is named | MC-16937 |
| Whole-state choice, Cancel is the default, no remembered password | MC-12979 |

**Out.** Android and Node sync folders; merging two sides; a Sync that runs by itself; a page that lists the deletes; any change of the folder format, `.bin`, `.rtb` or store2.

**Normal workflow and its edges.** Two or three PCs of one person, one folder, one Sync at a time per PC. The person presses Sync, may keep working during an upload, and restarts after a pull.

### Product restrictions

| Restriction | Scope | Authority | Protects | Failure it prevents | Workflow it affects | Least restrictive alternative |
|---|---|---|---|---|---|---|
| The app is covered during a pull and until the restart | desktop, one Sync | ruling MC-16932, MC-16934 | text typed after the tab hold | D11 finding F2: typed text was accepted and then lost | using the app during a pull | none without a second write path |
| A pull has no Cancel | desktop | ruling MC-16933 | a half-replaced store | a pull stopped after its commit | stopping a pull | rejected by the ruling |
| Plugin writes to their own storage wait while a run pulls, finishes an old pull or writes a store back, and until the restart when it landed or when the finish of an old pull stopped after it began to write | plugins that save on a timer or after an event | design choice | plugin data that just came in | a plugin writes its old copy over the new one, and the next Sync uploads it to every PC | a plugin's save waits for the length of the pull, download included. If the page has to restart, the save is dropped | close only from the tab hold on: shorter, but it leaves two of the three paths open (section 4) |
| Row disabled off desktop | Android, web, Node | ruling MC-12977 | nothing to protect; the feature is not there | a button that fails | none | hidden row, rejected by the ruling |

**MC-8040 weighing** ("warn rather than restrict"). The first, second and fourth are rulings. The third is mine: the user cannot act on a warning because the write comes from a timer, and the loss reaches every PC. It ends with the restart that the page asks for anyway. No other new block is added. The pick warnings (folder inside another shared folder, whole drive) stay warnings.

## Approach and stages

### 1. The gate

- New `src/ts/syncFolder/offered.ts`: `syncFolderOffered(): boolean` returns `import.meta.env.DEV`. It imports nothing.
- `dataShellSettingsData.ts` uses it as `condition` of the row `data.syncFolder` and of its item in `DATA_ACTION_ITEMS`. That is the precedent of `cleanUpOffered` (`dataShellSettingsData.ts:33`), so a hidden row is never a search hit.
- All other new modules load by dynamic import from the row or from the host. `App.svelte` imports only the small state module.
- **Callers.** Only `src/ts/syncFolder/**` and `sync/**` may import `syncRun`, `syncClean`, `syncCheck`, `initFolder`, `rewrap` or name a `sync_folder_` command. A source scan pins it (T1-CALLERS).

**A release cut between PR 1 and PR 3** contains the code, the strings and the registered Rust commands, but no row, no search hit and no caller. No user can create a folder or a `.sync-folder.json` through the app, so there is no saved user data that MC-350 could bind. MC-350 binds from the first release that contains PR 3: the record, the base record and the folder format of that build are then read by every later one.

### 2. Shared page dependencies

New `sync/pageDeps.ts`, moved out of `devSyncSandbox.ts:56` (`pageDeps`):

`syncPageDeps(own: { device: { label, tag }, writer, flush, onLowSpace, finishLanded, watch?, askUnsaved?, quietBusy? }): Promise<PullDeps>`

The function holds everything that is the same for both callers. The sandbox passes its own values, so it keeps the label `Sandbox PC`, answers `cancel` to low space, and restarts at once. It passes no `watch`, so it has no pull guard, as today.

The same file has `syncOnPage(input)`: `syncRun` with the pull guard of section 4 around it. The app calls only this.

| Value | App | Where from |
|---|---|---|
| `device.label` | the PC's name | the sync record, see below |
| `device.tag` | the install tag | `record.rs:391 device_tag`, today without a caller |
| `device.platform` | as in the sandbox | `livePlatform()` |
| `writer` | `appVer` (`database.svelte.ts:61`) | nothing was found that acts on `writer` (INHERITED) |
| `flush` | `saveFirst(…, { quiet: true })` | `storeRestore.ts:72`; no second wait dialog |
| `askUnsaved` | the sync's own question, 6i | `acquireRestoreHold` gets an optional `askUnsaved`, which it hands to `UnsavedGuard` (`storeImport.ts:238`). Without it the restore's confirm is asked, as today |
| `quietBusy` | true | the flip check then answers without `alertError(backupLoadWorkInProgress)`, a text about loading a backup (`backupWorkGuard.ts:29`). The sync shows its own `busy` text. The predicate is split out of `refuseBackupLoadWhileBusy`; restores keep today's message |

**The PC's name** is kept in `.sync-folder.json` as `folders[<folderId>].name`.

- Why there: `folders` values may be any JSON object (`record.rs:92`), so the file stays valid v1. A new top-level field would make an older build call the record unparsable (`record.rs:117-125`).
- An older build keeps the value and ignores it. A newer build reads it. "Forget" drops it (`record.rs:332`). It is not in `.bin` or `.rtb` and is not synced by itself. Each sync carries the label it was made with.
- The entry exists only after the first session bound the folder (`record.rs:364-379`). So the flow keeps the typed name in memory and saves it at the first `phase('check')`. If the app closes before that, the name is asked again.
- Name rule, in Rust and in the form: trimmed, no control characters, 1 to 64 characters.

**Rust, PR 1** (`rust/pick.rs`, `lib.rs`):
- `sync_folder_status` also answers `paired` (a folder entry exists), `name`, `hostName`, `tag`. The host name comes from `tauri_plugin_os::hostname()` inside Rust, so no new permission is needed.
- `sync_folder_set_name(name)` answers `{ saved: boolean }`; `false` when the folder is not paired yet. It goes through `SyncState::update` (`record.rs:343`).
- No reply carries a path, as today.
- `syncNative.ts` gets wrappers for pick, forget, status and set-name.

### 3. Engine changes

One optional member of `PushDeps` (`syncPush.ts:90`), so `PullDeps` has it too:

`watch?: { phase(phase: 'check' | 'upload' | 'publish' | 'pull' | 'replace' | 'store'): void | Promise<void>; upload(progress: { bytes, totalBytes }): 'cancel' | void }`

The engine awaits `phase`. What follows it starts only when the page is ready.

| Change | Exact place | Durable at that point | Why the next Sync goes on |
|---|---|---|---|
| `phase('check')` | `syncRun.ts:172`, first line of the session callback | the folder is bound | nothing was started |
| `phase('upload')` | `publishBuild`, after the low-space question and the held load, directly before `pushBegin` (`syncPush.ts:1218`) | nothing yet | the begin comes next |
| Progress and Cancel | after each `putObjects` flush (`:815`) and each `putAssets` batch (`:965`), and once more before `pushPrepare` (`:1424`). Only `publishBuild` gives the `Sealer` this callback, so a repair is never cut in the middle | the pending push and every finished pack | the next begin carries those packs, as after a crash (row D1). The open pack, at most 64 MiB, is sent again |
| `phase('publish')` | after that last look, before `pushPrepare` | all packs | from here Cancel is locked. A stop after the root is adopted by the next Sync, as today |
| `phase('pull')` | first line of `Run.pull` (`syncRun.ts:842`), before `pullRecover` (`:412`) and before `pullUseNamed` (`:500`) | see S4b | unchanged |
| `phase('replace')` | `finishFromStage` (`pullRecovery.ts:412`), directly before its `landedPhase` (`:422`), and only when `toWrite` is not empty. A first pull does not send it: there the page is marked at the commit | the landed pull in the record, with a count of failed writes per item | unchanged: the next Sync judges every item again |
| `phase('store')` | `writeBackOne` (`heldSides.ts:246`), after its `flush` and before the last look `value() !== now` (`:281`). Not sent when nothing is to be written | the entry in `heldSides` | a store that is not restored keeps its entry, and the next Sync tries again or asks |
| Stop code `canceled` | `PushStopCode` (`syncPush.ts:55`) and `STOP_CODES`; arm `unchanged` in `PUSH_STOPS` (`syncRun.ts:131`) | as above | the typed table forces the new code to be placed |
| A canceled choice is dropped | `Run.publish`: `publishAs` throws the cancel as a `PushError` (it catches only the rebuild signal, `syncPush.ts:1169`), so `Run.publish` catches it. With `plan.kind === 'choice'`: `choiceDrop`, then the stop | the push stays, its packs stay, only the choice goes (`pull.rs:333-338`) | the next Sync asks again and does not send the packs again (MC-16938) |
| `did.ownGap` | `withSweep` (`syncRun.ts:208`): when `sweep.gaps` is not empty, read the base record; true when a gap names the root of this PC's base and `did.repair` found nothing gone | the Sync is done | a fact for the text only (S6 obligation 1) |

Progress counts the bytes handed over, never more than the planned bytes (`:1200`). An object that is sent twice does not move the bar back.

The phases have no fixed order: a pull that is dropped can be followed by an upload. The flow then opens a new card.

**After `phase('upload')` a run never pulls.** `publish()` returns `done`, `declined` or a stop (`syncRun.ts:818-838`), and nothing after it calls `pull`. So "Keep going in the background" is offered from `upload` on. Only a store write-back can still follow (`syncRun.ts:177`). It sends `phase('store')`: the app is covered again for those seconds, and until the restart if the store was written. A repair before a pull (`syncRun.ts`, `tables`, arm `pull`) does not send `upload`, so it never offers the background.

**While an upload is in the background** the app saves as usual: the save loop looks at the busy entry only for its own export (`saveLoop.ts:1461`). The clean-up of old store data stays off (`autoGc.ts:100`), so what the upload reads stays. An edit made meanwhile is not in this sync; the next Sync sends it (T1-EDIT). Loading a backup is refused with today's message.

### 4. The pull guard, and the result before the restart

Today `finishLanded` restarts at once (`devSyncSandbox.ts:102`). The engine only awaits it (`pullCommit.ts:902`, `syncRun.ts:234`), and nothing that writes follows it. So the page's version keeps the lock and returns, and `syncRun` answers `done` with everything the result needs. The page is then alive for longer, so everything that could still write has to stay closed.

**The pull guard** is one object in `sync/pageDeps.ts`. It does two things while it is held: it closes the plugins' own storage, and it keeps a restore run open (`beginRestoreRun`), so `restoreInProgress()` is true. File drops, opened files, card updates, scheduled runs, imports and store maintenance already ask that.

| Step | When | What |
|---|---|---|
| Take | `phase('pull')` or `phase('store')` | open the restore run; close the plugin storage; wait until plugin writes that already started are done. A second take changes nothing |
| Remember | `phase('replace')` | note that this run began to replace items of an old pull. Nothing else changes yet |
| Leave | `phase('upload')`, and in the `finally` of `syncOnPage`, however the run ended | (1) At the end of the run only: it **stopped or threw** after `phase('replace')` and the page is not marked yet: do what `finishLanded(null)` does (mark the page as landed, save, take the locks). (2) The page holds a landed pull (`pageHoldsLandedPull()`): end the restore run as `committed` and keep the plugin storage closed for the life of the page. (3) Otherwise: end it as `nothing-replaced` and open the plugin storage; the waiting writes run in their order. `phase('upload')` also forgets the note |

So one place decides for every end of a run. It also covers the stops after the commit that never reach `finishLanded` (`unconfirmed`, `replace-failed`, `io`): the engine marks the page before it answers them (`pullCommit.ts:619, 624`).

**An old pull whose finish stops after it began to write** (`replace-failed`, `io`, or any other stop or error from then on). Some of this PC's files and stores already hold the new data, while the plugins still hold what they read before. So the page ends as after a first pull: storage closed, restart screen.

- **Why a phase, and why it is the only signal needed.** The stop itself does not say it: it lists only the items that failed (`pullCommit.ts:863-869`), and an error after the writes arrives without any items (`pullRecovery.ts:130-138`). `finishFromStage` knows what it is about to write. The phase comes just before the first write, so it can also be sent when that first write then fails. The cost is a restart that was not needed; the data is the same.
- **Why the page is marked only when the run stops, not at the phase.** The finish can also end as a question: `mixed`, or `worn` once an item failed in two recoveries (`pullRecovery.ts:435-446`, `syncRun.ts:436`). A marked page would hide it, since `restart` wins in the flow, and would refuse its answer (`syncRun.ts:166`). The same file failing on every start would then end in the restart screen for ever. So a question opens the plugin storage, as in r2.
- **No loop, no stuck app.** No Sync starts by itself, so after each restart the app works. A file that fails again and again: the first Sync after the start counts one failure and asks for a restart; the second Sync counts two and asks `worn`. There Cancel leaves a usable app, and "Keep this PC's data" gets past the file.
- **When the failure cannot be counted**, because the sync record on this PC cannot be written or the base cannot advance, `worn` is not reached and each press of Sync ends in the restart screen. The app works between two presses. In r2 the same Sync failed each time with a message.

**What takes it, path by path**

| Path | Take | First write it protects |
|---|---|---|
| Normal pull | first line of `Run.pull` | everything from the prepare on. `pullPrepare` compares this PC with the state that was decided on (`syncPull.ts:543`), so a plugin write between the decision and the take stops the pull as `saved` and is never overwritten unseen |
| Old pull finished, "Finish that sync" | before `pullRecover`, so also before it judges the items (`pullRecovery.ts:414`); "Finish" goes through `Run.pull` | the side writes of `finishFromStage`, which has no tab hold |
| "Use the synced versions" (`mixed`) | before `pullUseNamed`, which judges the items again | the same |
| Store written back, also at the end of a background upload | in `writeBackOne`, before the last look at the store | `applySideAction`. A write that came before the take is seen by that look and the store is left alone (`changed`) |

**A write that waits**

- All write calls of both plugin storages go through one gate, a new small module `plugins/pluginStoreGate.ts`: `setItem`, `removeItem`, `clear` of `SafeLocalPluginStorage` (`pluginSafeClass.ts:53-73`), and the three calls of `safeLocalStorage` in `v3.svelte.ts:2151-2154`. `clear` is one write, not one per key. Reads never wait.
- Every such call comes through the plugin bridge, which counts it as a write in flight until it ends (`factory.ts:1756, 1810`). At the commit the pull refuses when anything is in flight (`rtbRestoreHold.ts:180`, `backupWorkGuard.ts:26`). So a waiting write gives its count back while it waits and takes it again before it runs: new `pauseChokePoint('pluginBridge')` in `busyActions.ts`.
- **Everything else still refuses the commit:** another plugin call, a write that already started, an asset or inlay write, a reply, another action. Only the count of a waiting write is given back.
- **A waiting write is dropped at the restart, on purpose.** It holds a value from before the pull. The plugin's call never answers, so the plugin was never told that it was saved.

**No path waits on itself**

| What waits | For what | Why it ends |
|---|---|---|
| Take | plugin writes that already started | they are plain storage calls. They wait for nothing of the sync |
| The run while the guard is held | the folder, the disk, the store lock, the save loop, the vector queue, a question to the user | none of them calls a plugin's storage. Side stores are written by `sideStores.ts` directly, not through the plugin classes |
| A reply that waits for a plugin's write | Leave | the run never waits for a reply. It refuses at the commit as `busy`, Leave follows, and the reply goes on. Without the guard the same pull would stop as `saved` when the reply is stored |
| The restart | nothing | `reloadAfterRestore` does not ask plugins |

**Why at the start of the pull and not at the tab hold.** The tab hold is only on the normal path, so a second and third rule would be needed for the others. The cost is that a plugin's write waits for the download too. The gain: a plugin that saves now and then no longer makes a long download end in "Your data changed".

**Not closed by the guard:** a plugin that writes a new value again and again while a question is open. An answer that discards this PC's data counts only for the state the question showed (`syncCases.ts:551-555`), and the guard starts after the answer. Closing it would mean holding plugins from the press of Sync, for every Sync and for as long as a question is open. That is not free, so it stays a known limitation with a way out: turn the plugin off, then sync.

**`finishLanded` of the page**

| Case | What it does |
|---|---|
| A pull with its hold | `hold.release(true)`: the hold ends, `dbWriteLock` and the vector hold stay closed for the page (`rtbRestoreHold.ts:101-117`) |
| `null`: an old pull finished, a store written back, or Leave (1) | mark the page as landed; quiet `saveFirst`; take `dbWriteLock` and the vector hold and keep both. The plugin storage is closed already, so the order inside no longer matters for it |

- **Marked as landed:** `pullCommit.ts:120 markLandedPage` is exported. For `null` the engine does not set the mark itself. With it, another Sync, clean-up or Check answers `restart` (`syncRun.ts:166`), and Leave keeps everything closed. It is set first, so a failure after it cannot open the plugin storage again. In Leave such a failure does not replace what the run answered.
- **Input:** a page cover makes the app inert (section 7). It starts with the press of Sync and is released only for a background upload, a finished run without a landed page, or Cancel. `phase('store')` puts it back for a background upload.
- **Any stop or error with the page landed** shows its text on the same screen, also with only "Restart now": `landedReplace` for `replace-failed`, `restart` for `restart`, `landedUnsure` for every other code and for a thrown error (6a).
- **A finish of an old pull that stops before it began to write**, or that had nothing to write, does not mark the page. The app stays usable and the plugin storage opens again. The base has not moved, and the next Sync judges every item again (`pullRecovery.ts:377-408`), so nothing of the pulled data is lost by the stop. A later "Keep this PC's data" in `worn` is another matter, see Known limitations.
- **"Restart now"** calls `markAppInitiatedReload()` and `reloadAfterRestore()`. If the app is closed there, the data is in place.
- INFERRED: a plugin's timers go on behind an inert page. P1-4 shows it.

**Alerts of the rest of the app (F3).** One rule, the one `TaskHost` has (`App.svelte:426`): while an alert that covers the page is up (`coversPage($alertStore.type)`), `SyncHost` shows nothing, whatever its screen is. The alert has the keys and the focus. When it is gone, the same screen comes back with its picks and its typed PC name, because they live in `hostState` and not in the component. A half-typed password is typed again. The run itself goes on or keeps waiting for its answer. This holds for a confirm, an error and any later alert type.

The question for unsaved changes at the hold is no longer such an alert. The sync asks it itself, in `SyncHost`, on top of the pull screen (6i, dialog 17).

**Invariants touched**

| Invariant | Effect |
|---|---|
| Landed-page rule, DESIGN 5.1.2: a page that holds a landed pull must reload before another push or pull | kept, and now also set for the two `null` cases and for a finish that stopped after it began to write |
| DESIGN 5.3 step 6: the hold stays closed after landing | kept; only the time until the restart grows |
| DESIGN "Risks": a side written outside the save loop between the re-hash and its write is not blocked | narrowed: a plugin's own storage is blocked there now. The line in DESIGN is amended |
| S4b: nothing else may be in flight at the commit | kept; a write that waits at the gate has not begun |
| S5-I9: an answer acts only on what was shown | untouched; the page sends the fingerprint back as it came |
| Resume of a recorded choice (`syncCases.ts:151`) | narrowed: a choice whose upload the user canceled is no longer there. A crash still resumes |
| S6-I6, own packs carried by the begin | untouched, used by Cancel |
| S6-I7: a sweep never changes the outcome of the Sync | untouched; `ownGap` is read after it. A failed read leaves it false |
| S6-I10 to I16 | untouched; no Rust file of the clean-up changes |

### 5. The flow

Three layers, so that the decisions can be tested without a page:

| Module | Holds |
|---|---|
| `syncFolder/screens.ts` | pure: `screenOf(outcome, context) -> Screen` |
| `syncFolder/answers.ts` | pure: `optionsFor(ask)`, `answerFor(ask, option, stores)`, `sameQuestion(previous, next)` |
| `syncFolder/texts.ts` | pure: the tables of section 6 and the dialog texts |
| `syncFolder/flow.svelte.ts` | the run: password, card, cover, calls into `sync/`, timing |
| `syncFolder/hostState.svelte.ts` | which screen is open and the promise it answers |

**Screens:** `setup`, `password` (`wrong` or not), `question`, `confirm-empty`, `low-space`, `unsaved`, `result`, `restart`, `message`. `low-space` and `unsaved` are asked in the middle of a run; the card or the pull screen comes back after them.

```
press Sync -> password -> run
run -> unlock wrong        -> password again (wrong), or message for the other NotOpened values
run -> stopped             -> restart when the page is landed, else message (canceled: result)
run -> declined            -> closed
run -> ask empty-publish   -> confirm-empty -> run with the same answer plus confirmedEmpty
run -> ask, other          -> question -> run with the answer | closed on Cancel
run -> done                -> restart when the page is landed, else result (card, or toast in the background)
```

`restart` wins over everything: the flow asks `pageHoldsLandedPull()` first, whatever the run answered or threw.

**Password.** `askPassword` returns text; the flow turns it into bytes with `passwordBytes`, as the backup does. The bytes live in the flow object, are used for each answer of the same press, and are overwritten with zeros in one `finally` when the press ends. They are in no store, no screen state and no log.

**One console line per Sync, development builds only:** the action or stop code, the sweep and retention codes and the counts. No names, no paths. D13 needs it, because the quiet codes have no text.

**How each question is answered.** Every answer carries `ask.fingerprint` unchanged.

| Case | Offered besides Cancel | Answer |
|---|---|---|
| `join`, `diverged`, `superseded`, `unlinked`, `rolled-back`, `competing` | one "Use" per entry of `options.use`; Keep mine | `use` with that `snapId`; `mine` |
| `publish`, `rollback`, `own-unreadable`, `broken-sync` | Keep mine | `mine` |
| `restored-pull`, `neutral` | "Finish" when `options.finish` is set, else one "Use" per `options.use`; Keep mine | `finish`; `use`; `mine` |
| `mixed` | "Use" from `namedUse`, also when `options.use` is empty; Keep mine | `use` with `namedUse`; `mine` |
| `worn` | Keep mine | `mine` |
| `empty-publish` | "Upload the empty data" | the first `mine` again, with `confirmedEmpty: true`, the ask's fingerprint and the same `stores` |
| `held-store` | per store: this PC's copy, or the synced copy when `synced` is true | `stores` with the chosen ones |

- **Stores beside another question.** When `ask.stores` is not empty, each store gets a radio group with "Decide later" selected. The choices go along with Keep mine only. A store left at "Decide later" is not named and stays undecided.
- **A question that comes back changed.** Normally another `ask` after an answer means that the answer did not count. The new question then opens with the first line "Something changed since you chose. Look again." Nothing is preselected and no answer is carried over. The line is left out in three cases where the answer did count: `empty-publish`, any question after a `stores` answer, and a question with `broken` set, because the chosen sync could not come in and the text says so.
- **A broken entry in `options.use`** keeps its button and says so: "This sync is missing files.", "This sync is damaged.", or for `record-full` "This sync replaces {n} files at once, too many for this PC." with `ask.broken.count`. The engine then reports it as `broken-sync` or lists it again.
- **The sync this PC last had** (`relation` `own`: the base, `syncCases.ts:43-46`) can be among the entries of `competing`, `restored-pull` and `neutral`. After a pull another PC made it (`base.rs:869-884`), and the engine does not say who did. It is offered with its own button and text, and always with its device and time from `TipChoice` (6i, USE-OWN).

### 6. Tables and texts

**Rules for all tables.** Keys live in one object `syncFolder` in `en.ts`; `localeParity.test.ts` flattens nested objects. `{D}` is a device name, `{T}` a date and time, `{n}` a count with real singular and plural branches. Every table is a `Record` over its code type, so a new code without an entry fails `pnpm check`. T1-TABLES reads the code types from the source and compares them with the table keys, so it fails too. A code that reaches the page and is in no table (a newer Rust part) shows the `error` text.

`null` in a table means "shown on purpose as nothing".

**6a. `SyncStopCode`** (`stopTexts`)

| Group | Codes | English | Action |
|---|---|---|---|
| `error` | `internal`, `order`, `session-gone`, `not-fast-forward`, `needs-choice`, `pull-pending`, `base-damaged` | Sync stopped because of an error. Sync again. | OK |
| `storage` | `io` | Couldn't read or write the sync folder. Check that it is available and has free space, then sync again. | OK |
| `disk` | `flush-failed`, `unconfirmed` (page not landed), `refused` | Couldn't save on this PC. Check the free disk space, then sync again. | OK |
| `store` | `store-damaged` | Part of this PC's saved data can't be read, so nothing was uploaded. Restart the app and sync again. | OK |
| `changed` | `saved`, `changed`, `moved`, `unstable` | Your data changed during the sync. Sync again. | OK |
| `busy` | `busy` | Something else is still running, such as an import or a reply. Wait for it, then sync again. | OK |
| `newer` | `newer` | The sync folder was written by a newer version of the app. Update the app on this PC, then sync again. | OK |
| `twice` | `set-up-twice` | This folder was set up more than once, probably on two PCs at the same time. Nothing was synced. Set up a new, empty folder on one PC, then choose it on the others. | OK |
| `other` | `folder-changed` | This isn't the sync folder this PC used before. Another folder may have been chosen, or this one was set up again. To use it, choose "Forget this folder", then choose it again. | OK; Forget (PR 2) |
| `none` | `not-bound` | This PC has no sync folder. Choose one. | Choose a folder |
| `identity` | `marker-not-ok` | The file that identifies the sync folder is missing or damaged. If your sync app is still working, wait, then sync again. | OK |
| `verify` | `verify-failed` | The upload couldn't be verified. Sync again to send the missing parts. | OK |
| `arriving` | `missing` | {D}'s sync isn't complete in this folder yet. If your sync app is still working, wait, then sync again. | OK |
| `damaged` | `damaged` | Part of {D}'s sync is damaged. On {D}, open Sync folder and choose "Check and repair". | OK |
| `tooMany` | `record-full` | {D}'s sync replaces {n} files at once. That is too many for this PC. `{n}` is `stop.count` (`syncPull.ts:607`). Without a count: too many files at once for this PC. | OK |
| `declined` | `guard-declined` | Sync canceled. | OK |
| `replace` | `replace-failed` (page not landed: nothing had to be written, but a file could not be made durable) | {n} files couldn't be replaced. Sync again to finish. | OK |
| `restart` | `restart` | Restart the app, then sync again. | Restart now |
| `landedReplace` | `replace-failed` (page landed, or marked by Leave) | {n} files couldn't be replaced. Restart the app and sync again to finish. | Restart now |
| `landedUnsure` | every other code on such a page, for example `unconfirmed`, `io`, `internal`, `base-damaged`, `newer`, `flush-failed`, `session-gone`, and a thrown error | The app couldn't confirm that all of the new data was saved. Restart the app and sync again. | Restart now |
| `canceled` | `canceled` | Upload canceled. The parts already uploaded are kept for the next Sync. After any question, also: If there is still something to decide, the next Sync asks again. | OK |

The page decides first: on a landed page only the three rows with "Restart now" are used, whatever group the code is in. `landedReplace` and `landedUnsure` are true after a first pull and after the finish of an old one: in both, part of the new data is in place.

`record-full` normally ends as the question `broken-sync` (`syncRun.ts:116, 857-862`), so its row here is only the fallback.

The last sentence of `canceled` is true in every case: usually the question returns (also after a restored backup, see T1-CANCEL (c)), and where nothing is left to decide none is promised.

Without a device name, `{D}'s sync` becomes "The latest sync" and "On {D}" becomes "On the PC that made it".

**6b. `NotOpened`** (`unlockTexts`)

| Value | English | Action |
|---|---|---|
| `wrong` | Wrong password. | the password prompt again |
| `wrong` with `damagedPresent` or `extraSlots` | Wrong password, or this password's key file is damaged. | the password prompt again |
| marker `absent` | The sync folder has no sync data. If your sync app is still working, wait. Otherwise check that you chose the right folder. | OK |
| marker `absent`, `copies` | as `twice` | OK |
| marker `newer`, `newer` | as `newer` | OK |
| marker `damaged` | as `identity` | OK |
| `slotsDamaged` | The key files in the sync folder are damaged, so no password opens it. Another PC may still have good copies: let its sync app finish. Otherwise set up a new, empty folder. | OK |
| `slotsArriving` | The key files haven't arrived yet. Let your sync app finish, then try again. | OK |

**6c. Pick, status and `InitResult`** (`folderTexts`)

| Value | English |
|---|---|
| `app-data`, `profile-root` | This folder contains the app's own data or is inside it. Choose another folder. |
| `root-missing`, `unusable` | This folder can't be used. Choose another folder. |
| `busy` | as 6a `busy` |
| `io`, `not-honoured` | Couldn't save the folder choice. Try again. |
| `folder-unsupported` | Sync folder works in the desktop app only. |
| flag `driveRoot` | This is a whole drive. A folder made for syncing is safer. (Continue; Choose another) |
| flag `overlap` | The app also uses this folder for a workspace. Tools there can read and change the sync files. (Continue; Choose another) |
| flag `pageReach` | The app saves downloads in or above this folder. A separate folder is better. (Continue; Choose another) |
| status `unreadable` | This PC's sync settings can't be read. Forget the folder, then choose it again. |
| status `newer` | as 6a `newer` |
| begin or commit `leftoverData` | This folder has sync files but not the file that identifies it. If your sync app is still working, wait and try again. Otherwise choose an empty folder. |
| begin `markerOk`, commit `joinExisting` | no message: the flow goes on as a join and asks for the folder's password |
| `markerNewer`, `markerDamaged` | as `newer`, as `identity` |
| `failed`, `verify` | Couldn't set up the folder. Nothing was written. Try again. |

**6d. `SweepStop`, `RetentionStop`** (`sweepTexts`): one quiet line under the result.

| Codes | English |
|---|---|
| no stop, `retention.deleted` > 0 | {n} old syncs were deleted from the folder. |
| `newer`, `delete-rules` | Old files stay until this PC's app is updated. |
| `set-up-twice` | as `twice` |
| `clock` | {D}'s sync is dated {T}, which is in the future. Old files stay until the clocks agree. |
| `incomplete` | {D}'s sync from {T} is missing {n} files, so old files stay. Let your sync app finish, or press Sync on {D}. |
| `incomplete` with `ownGap` | Old files stay, because text in a workspace on this PC looks like a reference to a sync file. The sync is complete. |
| `damaged-root`, `damaged-index` | The folder has files this PC can't read, so old files stay. Open "Clean up" to see them. |
| `io`, `blocked`, `vanished`, `no-head`, `arriving`, `absence`, `not-verified` | `null`: the next Sync tries again |

**6e. `CleanStop`** (`cleanTexts`, PR 2). As 6d where the code is the same, and:

| Codes | English |
|---|---|
| no items, no stop, `waiting.count` = 0 | Nothing to clean up. |
| no items, `waiting.count` > 0 | Nothing to clean up yet. {n} files ({size}) aren't in use, but are kept for a while in case another PC still needs them. |
| `absence` | This PC hasn't synced for over a week. Sync first, then come back in a day. |
| `io`, `blocked`, `vanished`, `arriving`, `no-head` | The folder is still changing or can't be read completely. Let your sync app finish, sync, then try again. |
| `record` | Couldn't save on this PC, so nothing more was removed. Check the free disk space. |

`absence` promises nothing about the next day.

**6f. `RewrapResult`** (`passwordTexts`, PR 2)

| Value | English |
|---|---|
| `ok` (`done`) | Password changed. Use the new password on every PC. |
| `ok` (`skipped`, `failed`) | Password changed. The old password may still open the folder until the next change. |
| `unlock` | as 6b |
| `newer` | Another PC changed the password after this one. Type the newest password as the current one. |
| `failed`: `created-overflow`, `verify` | Couldn't change the password. The current password still works. |
| `failed`: `publish`, `readback` | Couldn't confirm the new password. Try the new one first, then the old one. |

Read in `syncKeys.ts:405-450`: at `publish` the command failed after the new slot was built, so it may be in the folder; at `readback` it was sent but not confirmed. At the two other stages nothing was written.

**6g. Check** (`checkTexts`, PR 2). The result is a list; only lines that apply are shown.

| Outcome | English |
|---|---|
| all fine | All {n} files are fine. |
| `repaired` | {n} damaged or missing files were repaired. |
| `elsewhere`, per sync | {D}'s sync from {T} has {n} missing or damaged files that this PC doesn't have. Run "Check and repair" on {D}. If you no longer have {D}, sync here and, if asked, choose "Keep this PC's data". Files that only {D} had are lost. |
| `unrepaired` | {n} damaged files couldn't be repaired. Run "Check and repair" again. |
| `unchecked` | {n} files couldn't be read now. Let your sync app finish, then check again. |
| `incomplete` | Some files in use couldn't be identified, so this check may have missed something. |
| `cancelled` | Check canceled. |

"If asked" is there because a Sync asks only when this PC is not yet on that broken sync. INFERRED from `tableT`: with this PC's base as the only tip it repairs what it can and asks nothing.

**6h. Results of a Sync** (`resultTexts`)

| Fact | English |
|---|---|
| `unchanged` | Up to date. |
| `pushed`; `resolved` | This PC's data was uploaded. |
| `pulled` | This PC now has {D}'s data from {T}. Without a name: This PC now has the folder's data. |
| `resumed` | An interrupted sync was finished. |
| notice `superseded` | {D} kept its own data over the sync this PC last had. |
| notice `unlinked` | {D}'s sync doesn't continue from the one this PC last had. |
| notice `interrupted` | An earlier sync was interrupted before it changed anything. |
| `superseding: 'pending'` | One step is left. Sync again after the restart. |
| left out, after an upload | Not uploaded: {list}. They stay on this PC. |
| left out as `changed` | {n} items changed during the upload. The next Sync sends them. |
| left out, after a pull | {D}'s sync didn't include {list}. This PC kept its own copies. |
| `omittedUnits` | {n} parts of {D}'s data couldn't be included in its sync and are missing here now. |
| `omittedUnits: null` | Some parts were left out of {D}'s sync. The list can't be read. |
| `held` `restored` | {store} was replaced with the synced copy. |
| `held` `changed`, `broken` | {store} still has to be settled. Sync again. |
| `repair.repaired` | {n} missing files were uploaded again. |
| `repair.gone` | {n} files are gone from the folder and couldn't be uploaded again. |

`SyncDid` has no device name for a plain pull. The flow takes it from the question that was answered; without a question the form without a name is used.

### 6i. Dialogs that can lose data, in full

**What is lost depends on the offered sync.** A pull replaces everything on this PC. "Everything changed since its last sync" is the whole loss only when the offered sync continues from the one this PC last had.

**Two terms, used in every text.** "Its last sync" is an event: the last time this PC synced, up or down. "The sync this PC last had" is a sync in the folder: this PC's base. It may come from any PC, so no text says or suggests that this PC made it. Where it is offered or listed, its device and time stand beside it.

| Offered sync | Cases | Loss sentence |
|---|---|---|
| Continues from the sync this PC last had | `diverged` only | LOSS-SINCE |
| This PC has no sync on record | `join` | LOSS-JOIN |
| Anything else | `superseded`, `unlinked`, `rolled-back`, `competing`, `restored-pull`, `neutral`, "Finish that sync" | LOSS-ALL |
| The sync this PC last had (`relation` `own`) | `competing`, `restored-pull`, `neutral` | USE-OWN |

**No new fact in the ask.** `diverged` is formed only for a tip that descends from this PC's base (`syncCases.ts:389`), and `superseded` only for one that replaced it (`:391`). In `competing`, `restored-pull` and `neutral`, `newer` can mean either (`:69-71`). LOSS-ALL is true for both, and the list of differences under each choice shows what is only here. So the case and `relation === 'own'` are enough, the ask does not change, and the fingerprint is the one of S5. If the finer sentence is ever wanted for `competing`: split `newer` in `SHOWN_RELATION` (one line). The fingerprint would stay valid even then, because a relation follows from the base and the ids of the tips, and both are in `key` (`syncAsk.ts:173-186`).

Parts used more than once:

- **BACKUP** = "Replaced data can't be restored from the sync folder. To keep a copy, cancel and make a backup first."
- **LOSS-SINCE** = "This PC loses everything it changed since its last sync."
- **LOSS-JOIN** = "This PC loses everything that isn't in {D}'s sync."
- **LOSS-ALL** = "This PC loses everything that isn't in {D}'s sync, even what it had already synced."
- **USE(D, T)**, button "Use {D}'s data" with "Synced {T}" = "{D}'s data replaces the characters, chats and settings on this PC." and the loss sentence of the table.
- **USE-AT(D, T)**, for `rolled-back`, button "Use the sync from {T}" with "Made by {D}" = "This older sync replaces the characters, chats and settings on this PC. This PC loses everything that isn't in it, even what it had already synced."
- **USE-OWN(D, T)**, button "Use the sync this PC last had" with "Made by {D}, synced {T}" = "This PC goes back to this sync. Everything that changed on this PC since it last had this sync is lost." It is the same text whether {D} is this PC or another one. Without a device name: "Synced {T}".
- **OTHERS(list)**, after any "Use" when the folder has another current sync = "The other syncs in the folder are replaced too: {list}." The base comes last in the list, as "{D} ({T}), the sync this PC last had". Example, for "Use Office's data": "The other syncs in the folder are replaced too: Laptop (May 4, 2:10 PM), the sync this PC last had."
- **MINE(list)**, button "Keep this PC's data" = "This PC's data replaces {D1} ({T1}) and {D2} ({T2}) in the folder. Other PCs take it at their next Sync. What only those syncs contain is lost."
- **MINE-NEW**, the same button when the list is empty = "This PC's data is uploaded as a new, complete sync. Other PCs take it at their next Sync."
- **HALF**, only when the items contain a store = "If one of these stores was only partly replaced, {D}'s complete copy of it is uploaded instead."
- **WAIT** = "If your sync app is still working, cancel, wait, and sync again."
- **OWN-GONE** = "The sync this PC last had is no longer in the folder."

`{list}` in MINE names every current sync by device and time (`ask.tips`), except the base (`relation` `own`): its data goes on in this PC's data and is not lost (`syncCases.ts:289`). When the interrupted sync (`target`) is one of them, it comes last as "and the interrupted sync from {D} ({T})", since Keep mine replaces it too. A sync that can't be read is never in the list; its fact line says that it is there. No text says that a losing side can be brought back. In a dialog without a device name, "{D}'s data" becomes "the other PC's data" and "{D}'s sync" becomes "that sync".

Lines added by facts, in any dialog:

| Fact | Line |
|---|---|
| `warnings.restored: 'yes'` in `restored-pull` | none; the title says it |
| `warnings.restored: 'yes'` elsewhere | This PC's data was replaced since its last sync, by a restored backup, a restore point or an interrupted sync. |
| `'possible'` | This PC's data may have been restored or changed by an interrupted sync. |
| `warnings.table`, `recordDamaged` | This PC's record of its last sync is damaged, so the app can't tell what changed here. |
| `warnings.ownUnreadable` | The sync this PC last had can't be read. |
| `own: 'absent'` in `competing`, `rolled-back` | OWN-GONE |
| an offered or replaced sync, not `own`, whose device name is this PC's name | "{D}" is also the name of this PC. That sync was made here, or on another PC with the same name. |
| `interrupted` | An earlier sync was interrupted before it changed anything. |
| `unreadable`, `arriving` | {n} files in the folder can't be read yet. WAIT |
| `unreadable`, not arriving | {n} syncs in the folder can't be read. |
| `target.settles` not empty | Finishing also settles: {list}. |
| answered before, question changed | Something changed since you chose. Look again. |

| Case | Title and text | Choices |
|---|---|---|
| `join` | **This folder already has data.** Choose whose data to keep. The two can't be merged. With no readable sync, instead: None of its syncs can be read on this PC. WAIT | one USE per sync, with LOSS-JOIN and OTHERS; MINE or MINE-NEW; BACKUP |
| `diverged` | **This PC and {D} both changed.** Choose whose data to keep. The two can't be merged. | USE with LOSS-SINCE; MINE; BACKUP |
| `superseded` | **{D} kept its own data over the sync this PC last had.** This PC has changes since then. | USE with LOSS-ALL; MINE; BACKUP |
| `unlinked` | **{D}'s sync doesn't continue from the one this PC last had.** The folder may have been changed or restored outside the app. | USE with LOSS-ALL; MINE; BACKUP |
| `competing` | **Choose which data to keep.** The data in the folder and on this PC can't be merged. With two or more current syncs, also: The folder has {n} current syncs. | per sync: USE with LOSS-ALL, or USE-OWN; each with OTHERS; MINE; BACKUP |
| `rolled-back` | **The folder went back to older syncs.** OWN-GONE WAIT | one USE-AT per sync, with OTHERS; MINE; BACKUP |
| `rollback` | **The folder went back to an older sync.** OWN-GONE The newest one there was made by {D} ({T}). WAIT | MINE |
| `publish` | **Upload this PC's data?** and the warning line | "Upload this PC's data": "Other PCs take this data at their next Sync. What is only in the folder's last sync is lost." The last sentence only when the folder has a sync |
| `own-unreadable` | **The sync this PC last had can't be read.** WAIT | MINE-NEW, or MINE when older syncs are listed |
| `broken-sync`, `missing` | **{D}'s latest sync is missing {n} files.** If your sync app is still working, wait and sync again. Otherwise press Sync on {D}; it uploads the missing files it still has. | MINE, plus "A PC that already has {D}'s data takes this PC's data at its next Sync." |
| `broken-sync`, `damaged` | **Part of {D}'s latest sync is damaged.** On {D}, open Sync folder and choose "Check and repair". | as above |
| `broken-sync`, `record-full` | **{D}'s latest sync replaces {n} files at once. That is too many for this PC.** Nothing on this PC was replaced. `{n}` is `ask.broken.count` (MC-16039 item 4) | as above |
| `restored-pull` | **A sync was interrupted, and this PC's data was restored since.** The interrupted sync was {D}'s ({T}). | "Finish that sync": "{D}'s data replaces the characters, chats and settings on this PC, also what was restored. This PC loses everything that isn't in {D}'s sync, even what it had already synced."; or USE with LOSS-ALL, or USE-OWN, with OTHERS; MINE; BACKUP |
| `neutral` | **A sync was interrupted.** The app can't tell whether {D}'s data was already in place. Without a name: "another PC's data". | "Finish that sync": "{D}'s data replaces the characters, chats and settings on this PC. " and LOSS-ALL; or USE with LOSS-ALL, or USE-OWN, with OTHERS; MINE; BACKUP |
| `mixed` | **A sync was interrupted, and these items changed since:** {items} | "Use the synced versions": "The {n} items above are replaced by {D}'s versions. Your changes to them are lost. Your other changes stay."; "Keep this PC's versions": MINE and HALF; BACKUP |
| `worn` | **These items can't be replaced on this PC:** {items}. The app tried twice. | "Keep this PC's data": "The rest of {D}'s data is already here. This PC's versions of these items are uploaded." HALF and MINE |
| `empty-publish` | **This PC has no characters.** The folder has {counts per sync}. If you go on, other PCs lose them at their next Sync. A count that can't be read: "an unknown number of characters". No counts at all: "The folder has syncs that this PC can't read." | "Upload the empty data" (danger); BACKUP is not shown, since this PC has nothing to keep |
| `held-store` | **{store} was only partly synced and has changed since.** | per store: "This PC's copy: replaces the synced one at the next upload."; "Synced copy: replaces this PC's, which is lost."; only the first when `synced` is false, with "The synced copy is no longer available." |
| 17, `unsaved` (no `SyncCase`): the hold found changes that are not saved (`pullCommit.ts:585`) | **Some changes on this PC aren't saved yet.** They couldn't be saved before the sync. If you continue, the synced data replaces them, and they can't be restored. If you cancel, nothing is replaced, and you can sync again. | Cancel (focus); "Discard changes" (danger). Cancel is a "no" to the guard: the run stops as `guard-declined` before the commit |

Word choices that follow from the engine:

- `competing` can be asked with a single current sync, when the base is damaged and the other one is not linked to it (`syncCases.ts:399`). The title and the first sentence are true then too; the line with {n} is left out, and the `ownUnreadable` line says what is wrong.
- Outside `restored-pull` no line says that the user restored something. An interrupted or canceled answer to `neutral` looks the same (S5), also as `'yes'`: the pull's own commit moved the store mark, and the record still holds the older one (`base.rs:893`, `syncCases.ts:106`).
- `settings` in a list of differences reads "Settings or character order", because a first join often differs only there (S5).
- The hidden `§playground` character reads "Playground", a chat or character without a name "Unnamed".
- Stores use the existing names in `rtbRestoreSideNames` (`en.ts:6099`).

**List of differences.** Per offered sync, folded when it has more than three lines. Groups: "Changed on both", "Changed on this PC", "Changed in {D}'s sync", "Different", "Only on this PC", "Only in {D}'s sync". Each line is a character with its number of chats, then the other parts by name. "and {n} more" uses `total` and `totalChats`. `unlisted === true` reads "The differences can't be listed." `mixed` and `worn` have no such list; they name their items.

**Clean-up confirm (PR 2).** Title: **Clean up the sync folder?** Lines, each only when it applies:

> {n} unused files ({size}) will be deleted.
> {n} files this PC can't read ({size}) will be moved to the folder "risutanium-set-aside". This PC cannot read these files. Another PC might. Let your sync app finish first.
> {n} syncs were written by another version of the app. Update this PC first.
> This changes the folder for every PC. You can undo a move for 7 days. Deleted files can't be restored.

Buttons: Cancel (focus), "Clean up". Items with `why: 'body'` are listed but not selected; the others are selected. Held files are listed as "Kept, because it is the only copy known here".

**Forget this folder (PR 2).** **Forget this sync folder?** "This PC stops syncing. Its data and the files in the folder stay. To sync again, choose the folder and type its password." Cancel (focus), "Forget".

**Set-up password.** "If you forget this password, the sync folder can't be opened. Nobody can recover it. The data on your PCs stays."

**Set-up hint**, one line under the chosen folder: "Keep this folder available offline in your sync app." It names no app (MC-16937). Without it, reading one file can make the app download a whole pack (DESIGN 2.4).

**Low space.** **Not enough free space.** "This sync needs about {size}. {free} is free." Cancel (focus), "Continue". For a pull {free} is this PC's disk, for an upload the drive of the folder.

### 6j. Where each obligation is met

| Obligation | Met by | Test |
|---|---|---|
| S6-1, false "incomplete" | `did.ownGap`, 6d | T1-OWNGAP |
| S6-2, automatic delete only after D13 | gate until PR 3 | T1-GATE, T1-CALLERS, D13 |
| S6-3, wording | 6d, 6e, 6g, clean-up confirm | T2-CLEAN, T2-CHECK, T1-COPY |
| S6-4, list of deletes | section 8 | T2-LIST |
| S6-5, save first, then Check | flow calls the quiet `saveFirst` before `syncCheck` | T2-CHECK (a) |
| S6-6, busy state for the walk and the save | card steps "Saving" and "Checking the folder" from the press on | T1-CARD, P1-1 |
| S5, which syncs Keep mine replaces, which are already settled | MINE list, `target.settles` line | T1-COPY |
| S5, how an offered sync stands to the one this PC last had (`relation`) | loss table, USE-OWN | T1-COPY, T1-LOSS |
| MC-16039 item 4, the number of files | 6a `tooMany`, 6i `broken-sync` `record-full`, the note on a broken entry | T1-COPY |
| DESIGN 2.4 and the S7 row, "keep offline" hint | set-up hint | T1-SETUP |
| DESIGN 5.3 step 5, the restore point each pull leaves | mention dropped on purpose, see Open items 1; the rotation is named in the PR 1 limitations | none |
| S5, base gone from the folder; forms without a name | OWN-GONE; 6a, 6i | T1-COPY |
| S5, `mixed` with `namedUse` | section 5 | T1-ANSWERS |
| S5, `empty-publish`, null and empty counts | section 5, 6i | T1-ANSWERS, T1-COPY |
| S5, `diff` narrowing, Playground, `settings` | 6i | T1-DIFF |
| S5, "restored" with care | 6i | T1-COPY |
| S5, slot codes that end as `internal` | no text of their own: none has another remedy than "Sync again" | T1-TABLES |
| S5, a write-back that wrote but reported failure does not reload | 6h `held`: "still has to be settled. Sync again." The next Sync asks | T1-RESULT |
| S5, input blocked from the hold to the restart | cover, pull guard | T1-LANDED, T1-COVER, T1-PLUGIN, D11 |

### 7. Components

| Component | Uses | Keyboard and screen reader |
|---|---|---|
| `SettingsShell/data/DataSyncFolderRow.svelte` | classes and `data-part` of `DataCleanUpRow.svelte`; status from `sync_folder_status` on mount | real buttons; disabled is `aria-disabled` with the reason as `aria-describedby`; the last result is a polite live region |
| `SyncFolder/SyncHost.svelte` | mounted in `App.svelte` inside `.overlay-host` after `TaskHost`, with the same `yielded={coversPage($alertStore.type)}`; loaded lazily while a screen is open | one dialog at a time; steps aside for an alert that covers the page and takes the focus again after it; focus returns to the row's button if it still exists |
| `SyncFolder/SyncSetupDialog.svelte` | `PatternDialog`; password twice as in `BackupChooserSheet`; `backupPasswordProblem`, `encryptionIsSlow` | labels on every field, errors with `aria-describedby`, Enter submits except during IME input |
| `SyncFolder/SyncQuestionDialog.svelte` | `PatternDialog`, `createArmGuard`, `armDelayMs`; one component for all cases, low space and unsaved changes included | Cancel is first and has the focus (`data-pattern-initial`); Escape and Back are Cancel; each choice is a button described by its consequence; stores are radio groups with a legend; the list opens with `aria-expanded` |
| Card for save, check, upload, Check | `alertTask` with `backgroundHeld` | as today |
| `SyncFolder/SyncPullScreen.svelte` | `PatternTask` with a controller of its own, so another task cannot replace it | title has the focus; no Cancel; the reason line says "This can't be canceled." |
| `SyncFolder/SyncRestartDialog.svelte` | `PatternDialog` with `cancelSafe` false | one button with the focus; Escape does nothing; the result is read out once |
| PR 2: `SyncCleanDialog.svelte`, `SyncPasswordDialog.svelte`, `SyncNameDialog.svelte` | `PatternDialog`; `PatternWarning` for forget; `askPassword` for the single password | checkboxes with labels; Cancel has the focus in both confirms |

- **Why an own question dialog:** `PatternWarning` allows three actions and three visible lines. `competing` can have more, and the store choices need radio groups.
- **Why not `DataSheetHost`:** it answers `null` when the page closes. A question must survive closing Settings, or an upload in the background could lose its low-space question.
- **Cover:** `alertTask.svelte.ts` gets `holdPageCover(): () => void`, and `taskShown()` also answers true while it is held. `AlertInertScope` and all other readers of `taskShown()` then follow without a change of their own.
- **Card steps:** "Saving", "Checking the folder", "Uploading", "Finishing". Bytes show while uploading. Cancel is offered from `upload` to `publish`. Title "Syncing". The pull screen names no steps.
- **Row states:** no folder ("Choose a folder"); chosen but not finished ("Finish set-up", "Choose another folder"); ready ("Sync"; from PR 2 "Check and repair", "Clean up", "More"); running ("Syncing…", disabled); off desktop (disabled with the reason). A last result is shown until the page is reloaded. No "last synced" time, since nothing stores one.
- The row does not use `runDataAction`: a background upload would block every other data action for hours. `flow` has its own single-flight state.
- **Colors:** `--settings-*` in the row, the `--nexus-*` and `--pattern-*` variables the pattern parts already use in the dialogs. `src/styles.css` is not edited. No new theme part is protected.

### 8. The list of deletes (PR 2)

New command `sync_folder_removed_save()` in `rust/removed.rs`, desktop only. It takes nothing from the page.

1. It finds the folder id in the record. No entry, or more than one: `not-honoured`.
2. It builds the two file names with the same function that the writer uses (`removed.rs:49-52`): `sync-base-<id>-removed.log.1`, then `sync-base-<id>-removed.log`. The id already passed the 26-character check of the record. Each file is read up to 1 MiB plus one line. Neither exists: `{ empty: true }`, and no dialog opens.
3. It opens the save dialog in Rust, as `pick_dialog` does for folders. Suggested name: `sync-folder-deletes.jsonl`. Cancel: `{ cancelled: true }`.
4. A target inside the app's own data folders is refused with `app-data`, by the check that the pick uses (`canonical_with_rest`, then "inside"). This stops one mistake: overwriting the sync record.
5. It writes the older part, then the newer one, and answers `{ saved: true }`. Errors are `io`.

No reply or error carries a path. The page never sees the text. Messages: "Saved." / "Nothing has been deleted yet." / "Couldn't save the list." / the text of `app-data`.

## Expected files

One writer at a time in this worktree. The dispatches of a PR have disjoint files and run in this order.

**PR 1, about 5,450 lines**

| Dispatch | Files | Lines, source + test |
|---|---|---|
| 1a engine | `sync/syncPush.ts`, `syncRun.ts`, `heldSides.ts`, `pullRecovery.ts` (`phase('replace')`), `pullCommit.ts` (export only); `sync/tests/syncWatch.test.ts`; `syncNativeFake.ts`: `labels` in `PullWorldSpec` (see Required tests), and a hook if one is missing | 105 + 380 |
| 1b Rust | `rust/pick.rs`, `rust/record.rs`, `src-tauri/src/lib.rs`; `tests_pick.rs`, `tests_record.rs` | 110 + 140 |
| 1c page side | `sync/pageDeps.ts` (deps, pull guard, `syncOnPage`), `sync/devSyncSandbox.ts`, `sync/syncNative.ts` (wrappers), `plugins/pluginStoreGate.ts` (new), `plugins/pluginSafeClass.ts`, `plugins/apiV3/v3.svelte.ts`, `process/memory/busyActions.ts`, `drive/backupWorkGuard.ts`, `drive/rtbRestoreHold.ts`, `drive/storeImport.ts` (`UnsavedGuard`), `ts/alertTask.svelte.ts`; tests, with `sync/tests/syncLanded.test.ts` and `syncPluginHold.svelte.test.ts` | 370 + 510 |
| 1d texts and decisions | `syncFolder/offered.ts`, `screens.ts`, `answers.ts`, `texts.ts`, `lang/en.ts`; tests; the scenes of `syncRunAnswers.test.ts` move to a shared fixture file and get four new ones (base as a tip, pulled; base as a tip, made here; base replaced; `competing` with a single tip) | 880 + 670 |
| 1e flow and components | `syncFolder/flow.svelte.ts`, `hostState.svelte.ts`, the components of section 7, `DataShellPage.svelte`, `dataShellSettingsData.ts` and its test, `App.svelte`, one test harness component | 765 + 495 |
| 1f locales | the seven locale files | 1,020 |

Sum: 485 + 250 + 880 + 1,550 + 1,260 + 1,020 = 5,445, rounded to 5,450. Order: 1a, 1b, 1c, 1d, 1e, 1f. 1c needs the phases of 1a; 1e needs all before it. 1b depends on nothing and can go first.

**PR 2, about 1,650 lines:** 2a `rust/removed.rs`, `lib.rs`, `tests_*` (80 + 110). 2b `texts.ts`, `screens.ts`, `en.ts`, tests (200 + 180). 2c flow, three dialogs, row menu, tests (330 + 250). 2d locales (500).

**PR 3, about 100 lines:** `offered.ts` answers true on every build and moves the platform question to the row; its tests; evidence file of D13 and the owed rows; handoff.

Total: 5,450 + 1,650 + 100 = 7,200, of which 1,520 are locales. The estimate the maintainer saw was 4,700 to 6,700.

`DESIGN.md` gets the S7 amendments in PR 1: the pull guard, the narrowed limitation in "Risks", the landed-page rule for a stopped finish in 5.1.2, Cancel and MC-16938 in 5.1.1, and the dropped restore point mention. `src/styles.css`, `docs/branding/**` and the capabilities are not touched. Rust changes run the Rust check of the PR.

## Invariants and compatibility

- The folder format, the root, the slots, the packs, the base record, `.bin`, `.rtb` and store2 are byte for byte as before.
- `.sync-folder.json` stays v1. Only a member inside a folder entry is new.
- `watch` is optional. Without it `syncRun`, `pushSnapshot` and the sandbox behave as today.
- No Sync starts by itself. No password is stored. No path reaches the page.
- A release before PR 3 has no way to a Sync.
- Plugins: the names, arguments and results of the storage calls stay. Only the time can grow while another PC's data is taken over. Outside a Sync the gate is open and a call goes straight through.
- The `.rtb` restore, the restore points and the `.bin` import keep their confirm, their busy message and their guard. The new options of the hold are left out there.
- Upstream data and `.bin` round trips are not touched (MC-175, MC-223).

## Acceptance scenarios

| ID | Scenario | PR |
|---|---|---|
| AC1 | A release build before PR 3 shows no row and no search hit. A development build shows both. Off desktop the row is disabled with its reason | 1, 3 |
| AC2 | PC A sets up an empty folder, names itself, uploads. PC B joins, sees A's name, chooses, and gets the result | 1 |
| AC3 | During a pull the app takes no input. The result stays until "Restart now". No plugin write and no save reaches the store after a pull, a finished old pull or a store write-back landed, nor after the finish of an old pull stopped once it had begun to write. In every other case waiting plugin writes go through | 1 |
| AC3b | A plugin write that waits does not stop the pull. Other work in flight still does | 1 |
| AC3c | An alert of the app during any sync screen can be seen, focused and answered, and the sync screen comes back | 1 |
| AC4 | An upload can go to the background. An edit made then is saved and goes up with the next Sync | 1 |
| AC5 | Cancel stops an upload between packs. The next Sync does not send finished packs again | 1 |
| AC6 | After a canceled "Keep this PC's data" the next Sync asks again (MC-16938) | 1 |
| AC7 | Each of the 16 questions can be answered from the screen, and the engine accepts the answer | 1 |
| AC8 | Every dialog that can lose data names what, on which PC, and has the focus on Cancel. The loss it names is the loss that happens, for each relation of the offered sync. Every sync that is offered or replaced is shown with its device and time, the one this PC last had included | 1, 2 |
| AC9 | Every code has a text; a new code without one fails the type check and a test | 1, 2 |
| AC10 | One password per press; gone from memory afterwards | 1, 2 |
| AC11 | Clean-up shows its list first and acts only on what was chosen | 2 |
| AC12 | Check saves first, shows progress, can be canceled or sent to the background | 2 |
| AC13 | Password change, forget and the saved list work and say what they did | 2 |
| AC14 | The row is visible in a release build, after D13 and the owed rows passed | 3 |

## Required tests

Classes: **R** regression reproducer, **G** compatibility guard, **D** diagnostic. Almost all of this is new behavior, so there is no old defect to reproduce. A guard marked "new" cannot run on the base because its subject does not exist there; its proof is the mutant beside it. A missing export is not counted as a reproduction.

"Fake" is `syncNativeFake.ts` with the real push, pull and run over a real store2 profile. All data is synthetic.

**Fixture change for the device names.** Today every world of the Fake pushes under one label, `Test PC` (`pushWorld`), so a test cannot see whose sync a text names. `PullWorldSpec` gets `labels?: { a: string, b: string }`, which `pullWorld` hands to the two `pushWorld` calls as their `device.label`. Without it the label stays `Test PC`, so no existing test changes. A third PC is a root planted by `forgeRoot`, whose `change` argument already sets another `device`. The scenes below use `Desktop` for this PC, `Laptop` for B and `Office` for the planted root:

| Scene | How | The base was made by |
|---|---|---|
| base as a tip, **pulled** | `syncedWorld` with the labels, then a planted root of `Office` with no link to the base | `Laptop` |
| base as a tip, **made here** | the same, but this PC edits and pushes once before the root is planted; that root names neither the base nor its lineage | `Desktop` |

### PR 1

| ID | Scenario and checks | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1-GATE | `DEV` false: `data.syncFolder` is not in the shown rows and not a search result; `DEV` true: both | G new | none | `vi.stubEnv('DEV', …)`, real settings data and search |
| T1-CALLERS | source scan of `src/`: only the allowed folders import the sync entries or name a `sync_folder_` command; `flow` and the components are imported dynamically only | G new; the entry part passes on the base | none | the real source files |
| T1-PLATFORM | off desktop: the button is `aria-disabled`, has the reason, a press does nothing | G new | none | component |
| T1-DEPS | the sandbox's values are as before: label, `cancel` for low space, release with the lock kept, then the restart | G | passes before and after | mocked page modules |
| T1-NAME | (Rust) set and read back; `false` when unpaired; trim, length, control characters; a record with a name parses with the rules of v1 and survives `bind`, a second pick and `update`; forget drops it; no reply has a path | G new; the parse part is G | none | the record bytes a real pick and bind write |
| T1-WATCH | phase order for: first push, unchanged, fast-forward pull, Keep mine, a dropped pull followed by an upload, a finished old pull, "Use the synced versions", a store written back (`store` after `publish`). `replace` comes once, after `pull` and before the first write of an old pull's finish; never in a first pull, when nothing is to be written, or when the items are asked about first. `pull` comes before the first read of the items and before any write. After `upload` no `pull` comes in the same run. A repair sends no `upload`. The run does not go on before `phase` resolved | G new | none | Fake; `killedSync` |
| T1-PROGRESS | bytes grow, never pass the total, end at it; a pack that hands objects back does not lower them | G new | none | Fake |
| T1-CANCEL | (a) cancel after the first batch: stop `canceled`, no root, no prepare, no sweep, base unchanged; the next Sync publishes and does not send the finished objects again. (b) cancel at the last look before the prepare. (c) after a question: no choice is left, packs stay, and the next Sync asks: `diverged` with Keep mine: `diverged`; Keep mine over a pending pull, from `mixed` and from `neutral`: the pull is gone and the next question is the one the table then gives, never an upload; `publish` after a restore: `publish` again, with the restore named. A crash at the same point still resumes without a question. (d) a second build after a rotten leaf can be canceled too | G new; the crash half of (c) is G | none | Fake; `killedSync` for the crash; the record's `mark` as a verified push writes it |
| T1-EDIT | an edit is committed between two batches: the push completes, the next Sync is `pushed` and the folder then holds the edit | G | passes before and after | Fake, `editPreset` in the put hook |
| T1-LANDED | with a `finishLanded` that returns: `syncRun` answers `done`, `pulled`, with its counts. Then: `dbWriteLock` cannot be taken, `restoreInProgress()` is true, `syncRun`, clean-up and Check answer `restart`. Same for a finished recovery and for a store written back, where the edit made before is saved first. Same, without `finishLanded`, for `unconfirmed`, `replace-failed` and `io` after the commit. The screen is `restart` for each of them, also for `internal`, which uses `landedUnsure`. After a stop before the commit and after an `ask` all of it is open again. **Thrown errors:** (t1) the read of the record that follows `phase('pull')` in `Run.pull` throws an error that is no stop code: `syncOnPage` throws it on, and everything is open again. (t2) `finishLanded` of a store write-back throws after it marked the page: the error goes on, and everything stays closed | G new; the first case is G | none | Fake with the page's `finishLanded` and `syncOnPage`; the real hold as in `pullCommitHold.svelte.test.ts`. (t1): `crashAt('before:baseRead')`, set inside `phase('pull')`. (t2): the page's save rejects. Errors inside the commit or a recovery never leave the engine; they end as `internal` (`pullCommit.ts:644`, `pullRecovery.ts:130`) |
| T1-PLUGIN | the gate alone, over both real storage classes and the three `safeLocalStorage` calls: each write call waits while closed, reads do not; closing waits for a write that already started; opening runs the waiting writes in order; `clear` is one write | G new | none | real classes over an in-memory localforage and `localStorage` |
| T1-FLIP (F1) | a plugin calls `setItem` through the real `SandboxHost` while a pull runs, with the real `acquireRestoreHold`, `rtbGuardedCommitter` and busy registry. (a) The pull lands, no `alertError`, the write never runs. `chokePointInFlight('pluginBridge')` is 0 while the write waits. (b) The pull stops before its commit: the write runs and the plugin gets its answer. The count is 0 while it waits, 1 while it runs after the release (its storage call is held open), and 0 after it succeeded and, in a second run, after it failed. (c) With a waiting write present, another plugin call, an asset write or a started plugin write is in flight at the commit: `busy`, nothing committed, no alert about a backup. The same once more in a second run on that page, after the first one released its waiting write | G new | none; the fault exists only in plan r1 | the page of `pullCommitHold.svelte.test.ts` with the host rig of `factory.bridge.test.ts`, but over the real busy registry, which that file mocks |
| T1-PLUGIN-OLD (F2) | a plugin's old value is written (a) after the side was written and before the base advances, (b) after the advance, during `saveFirst`, (c) at the result. For each of: a pull finished after a crash (`landed`), "Use the synced versions", a store written back at the end of an upload. The pulled value stays, and a new page with a new Sync uploads nothing. If the run ends as `ask`, the write goes through and the next Sync asks or finishes; it never uploads the old value over a finished one. For a finish that stops, see T1-FINISH-STOP. With an upload in the same run after a dropped pull, plugin writes run from `upload` on | G new | none as an automated test: the entry `syncOnPage` does not exist on the base. The base loss itself is shown by P1-4 (d) | Fake; `killedSync(…, 'after:pullLanded')`, `changedAfterCut`, the held-store scene of `syncHeld.test.ts`; the plugin's localforage is the Fake's `side.plugin-safe` store |
| T1-FINISH-STOP | an old pull is finished through `syncOnPage` after a crash; a plugin holds the old value of `side.plugin-safe` and writes it. (a) That store is written, then a later store fails: `replace-failed`, screen `restart` with `landedReplace`; the plugin's write never runs, an edit made before is saved, `dbWriteLock` cannot be taken, another Sync answers `restart`. (b) **The same file fails on every start:** on the next page the same Sync ends as the question `worn`; it is on screen, the page is not marked, the plugin storage is open. Cancel: the app is usable. "Keep this PC's data": `pushed`. (c) A stop before the first write: the page is open, the plugin's write goes through, a message with OK. (d) The base advance fails after the writes: `restart` with `landedUnsure` | G new | none | Fake: `killedSync(…, 'after:pullLanded')`; a failing `setItem` of a later side store, as in `syncHeld.test.ts`; (c) `failAt('stageLen', 'busy')`; (d) `failAt('pullAdvance', …)` with a code its seam lists; `restart()` and `clearLandedPageForTests()` for the next page |
| T1-COVER | the scope is inert from the press of Sync; not while the upload is in the background; again for a question, a store write-back, the pull and the restart; another `alertTask` does not lift it | G new | none | `App` scope with `TaskHost` |
| T1-ALERT (F3) | during the pull screen, a question, the password prompt and the restart screen: an `alertConfirm` and an `alertError` raised by other code are on screen, outside every inert scope, hold the focus, and each answer works (yes, no, OK). The sync screen is not in the page meanwhile, comes back after it with its picks, and takes the focus | G new | none | the real `AlertComp`, `TaskHost`, `SyncHost`, wired as in `App.svelte`, like `TaskYieldHarness.svelte` |
| T1-UNSAVED (F3) | the page stays dirty at the hold: dialog 17 is on top of the pull screen, Cancel has the focus. Cancel: stop `guard-declined`, nothing committed, the hold and the plugin gate open. "Discard changes": the pull lands. The legacy confirm is not asked. A `.rtb` restore still asks its own | G new; the restore half is G | none | the parked page of `pullCommitHold.svelte.test.ts` (`parkDirty`), real `UnsavedGuard` |
| T1-CARD | steps, Cancel only between `upload` and `publish`, background only from `upload`, never in a pull; a result in the background becomes a toast | G new | none | real `alertTask` |
| T1-ANSWERS | for each scene of all 16 cases: run, build the screen, press every choice, run with its answer. The run accepts it (no second equal question) and ends in the expected action. Includes the two scenes with the base as a tip (pulled, made here): each choice of both is pressed. Also `competing` with a single tip, a `join` whose only root is damaged, `namedUse` with an empty `options.use`, `stores` with "Decide later", and `confirmedEmpty` with the same `stores` | G new | none | the shared scenes of `syncRunAnswers.test.ts` and the four new ones; `worn` is reached over two pages, since the first stop ends the page |
| T1-CHANGED | the store or the folder changes between question and answer: the new question shows its first line, nothing is preselected, nothing was written. No such line after `stores`, or when the chosen sync turned out broken | G new | none | Fake |
| T1-TABLES | every member of the code types in the source has an entry in its table and every entry gives a non-empty text; a code in no table gives `error` | G new | none | type unions read from the source files |
| T1-COPY | over real asks of the scenes, and hand-made ones for the rest: the loss sentence of each "Use" is the one of the table in 6i for every case; the tip with relation `own` has USE-OWN and is not in MINE. In the **pulled** scene its button text names `Laptop` and its time, and "Use Office's data" lists "Laptop ({T}), the sync this PC last had"; in the **made here** scene the same texts name `Desktop`. No text of either scene calls the base this PC's own. OTHERS names every other tip; `competing` with one tip has no line with a count; an empty list gives MINE-NEW; the count in both `record-full` texts and in the note of a broken entry; the line for a sync that carries this PC's name; device and time of every replaced sync, OWN-GONE, HALF, forms without a name, null and empty counts, singular and plural. A word scan for promises to bring data back is a guard only; the evidence for that is the reviewed table 6i | G new | none | the shared scenes; hand-made asks with the shapes `askOf` returns |
| T1-LOSS (F4, F5) | the sentence is true: this PC has a character that is only in the sync it last had, and a later edit. "Use" in `diverged`: the edit is gone, the character stays. "Use" in `superseded`, `unlinked`, `rolled-back` and on a non-own tip of `competing`: both are gone. USE-OWN, in the scene where this PC made the base and in the one where it was pulled from `Laptop` (the character came with it): the edit is gone, the character stays. Beside each, the sentence the screen showed | G; the engine half passes before and after | none | Fake, the scenes above with that character |
| T1-DIFF | groups, limits, `unlisted`, Playground, unnamed chats, store names; `settings` reads "Settings or character order" | G new | none | diffs from the real `diffsOf` on the Fake |
| T1-RESULT | every fact of `SyncDid` has its line; `ownGap`; quiet codes show nothing | G new | none | results from the Fake |
| T1-OWNGAP | a sweep gap that names this PC's base root: true after a verified push and after `gone` = 0; false for another PC's root and when `gone` > 0 | G new | none | Fake with a scripted sweep reply |
| T1-PASSWORD | one prompt per press, also with three answers; wrong password asks again; the bytes are zero after done, stop, Cancel and a thrown error; they are not in any screen or log | G new | none | flow with a scripted run |
| T1-DIALOGS | first focus on Cancel; Escape and Back cancel; a choice pressed inside the arm delay is ignored; radio groups named; the restart screen ignores Escape and has one button | G new | none | component tests |
| T1-SETUP | empty folder, existing folder, leftover data, cancel after the pick and "Finish set-up", name saved at the first phase and asked again when it was not; the offline hint is shown and names no app | G new | none | Fake slots, scripted status |
| `localeParity` | all eight locales have the new keys, kinds and arities | G | existing test | real locale files |
| D11 (PC) | type during a pull at the three points of the S4b row | **R** | base `887e97acf` through the sandbox: text typed after the tab hold is accepted and lost (recorded as FAIL, finding F2 of the S4b PC rows). DESIGNED, NOT DEMONSTRATED for the new screen | synthetic profiles |

### PR 2

| ID | Scenario and checks | Class | Fixture |
|---|---|---|---|
| T2-CLEAN | list, choose, apply with the same item objects; `body` items not selected; held files not selectable; a stop beside items; "nothing yet"; one password for both steps; a changed list reports `skipped` | G new | Fake replies in the shapes Rust sends |
| T2-CHECK | (a) the save comes before `syncCheck`; (b) progress, background from the start; (c) Cancel until the last step, then locked; (d) a low-space question while in the background opens and is answered; (e) each outcome line | G new | Fake |
| T2-REWRAP | each outcome; two equal new entries; both passwords wiped | G new | Fake slots |
| T2-FORGET | confirm, Cancel keeps all, the row goes back to "no folder"; the name is gone | G new | scripted status |
| T2-LIST | (Rust) order `.1` then current; none; one; an id only from the record; a target inside the app data is refused and nothing is written; no reply has a path | G new | log files written by the real `Removed` |
| T1-TABLES, T1-COPY | extended by `CleanStop`, `RewrapResult`, Check | G new | as above |

### PR 3

| ID | Scenario and checks | Class |
|---|---|---|
| T3-SHOWN | with `DEV` false the row and its search entry are there; off desktop disabled with the reason. T1-GATE is replaced by this | G new |
| T1-CALLERS | stays: no second way to a Sync | G |

### PC rows

Two or three synthetic profiles, one local folder, desktop, as in `S6-pc-rows.md`. The personal apps' profiles are not opened.

| Row | PR | Steps and what must be seen |
|---|---|---|
| P1-1 | 1 | Set-up on A, join on B with "Use A's data". Names, counts, result, restart. Card shows "Saving" and "Checking the folder" at once |
| P1-2 | 1 | Upload of about 3 GB in the background. Send a message, edit a character. Cancel. Sync: finished packs are not sent again. The edit arrives on B |
| P1-3 | 1 | Keep mine, Cancel during the upload, Sync: the question comes again. The same with "Upload this PC's data" after a restored backup: the restore is named again |
| P1-4 | 1 | Test plugin, on both PCs: at the start of the page it reads its stored value once and then writes that same value back every second. A button in it sets another value, which it writes from then on. So the value does not change by itself. Both PCs start with `old`; on B the button sets `new`, then B syncs. So A has no change of its own and pulls without a question. **(a)** A: Sync, leave the result open for a minute, restart. Expected: `new`; Sync again: "Up to date". **(b)** A: Sync, end the process after the commit and before the plugin store is written (as in D16; the library has enough replaced images to make that time long). Start A, so the plugin reads `old` and writes it on. Sync, result, a minute, restart. Expected: `new`. **(c)** As (b), but after the start the button sets a third value on A before the Sync: the question names plugin data; "Use the synced versions". Expected: `new`. **(d)** Diagnostic: (a) and (b) once in a build of the session with the gate taken out. Expected loss: `old` on A after the restart, and after the next Sync also on B. If (d) shows no loss, the premise about timers behind an inert page is wrong and the row proves nothing |
| P1-5 | 1 | At the result: keyboard, file drop, global shortcuts do nothing. Close the window: the data is in place at the next start |
| D11 | 1 | Type during the fetch, during the hold and at the result. During the pull, let another part of the app raise an error: it can be read and closed, and the pull screen comes back |
| D4 | before 3 | A, B, C diverge. Theirs on two tips, killed between pull and publish. One Sync: one tip, no dialog |
| D4b | before 3 | As D4, killed right after the root file of the new sync appears |
| D10 | before 3 | Folder rolled back to one older sync, then to two. Texts and both answers |
| D15 | before 3 | Pack of a sync deleted by hand. Keep mine through the dialog |
| D16 | before 3 | Pull killed after its commit, `.rtb` restore, Sync: the restore is named; both answers |
| D17 | before 3 | Pull killed while a side store is written, that store not writable. Start, Sync: the restart screen. Start again, Sync: the question about items that can't be replaced. Keep mine. Sync on the second profile, write from its plugin, Sync: the store question, both answers |
| D18 | before 3 | Older `.bin` restored, Sync: the restore is named; Publish and Cancel. The same with a restore point in the app |
| P2-1 | 2 | D6 and D14 through the pages: planted stray, truncated root, flipped byte |
| P2-2 | 2 | Save the list after P2-1. Lines match what went. Save into the app data folder: refused |
| P2-3 | 2 | Change the password on A; B with the old one, then the new one. Forget on B, choose the same folder again |
| D13 | 3 | sheet below |
| P3-1 | 3 | Release build: the row is there, one Sync works |

D4 to D18 can run as soon as PR 1 is merged, through the pages. Each is a diagnostic of behavior S5 already tested in code; a failure stops PR 3.

### Row sheet D13 (maintainer)

Agents do not create, open or sign in to an account. Do this once with MEGA and once with one other app from the ruled list.

**Prepare**
1. Two Windows PCs, or one PC and a virtual machine, with the sync app signed in to the same account on both.
2. One new, empty folder in the sync app, for example `risu-test`. Nothing else goes in there.
3. The test app from this session, on both, with its own profile. It is a development build, so it shows the row and writes one line per Sync to the console (codes and counts, no names of characters or chats).
4. The synthetic data from this session: 3 characters, 40 images, one plugin. Load it on PC A only. No personal data.

**Do and note**

| Step | Do | Look at |
|---|---|---|
| 1 | A: set up in `risu-test`, Sync. Wait until the sync app is done | `roots`, `objects`, `keys` exist on B |
| 2 | B: join before the sync app is done | A clear "not complete" or "not arrived" text. In which order do files arrive: `roots` before `objects`? |
| 3 | B: join again when it is done, use A's data, restart | Same characters and images as A |
| 4 | A: change a chat, Sync. B: Sync | B takes it without a question |
| 5 | Change something on both, sync both | The question names the other PC; try "Use" once and "Keep" once |
| 6 | Pause the sync app on B. On A run "Clean up" with the damaged file the session provides. Start B's client again | Does the folder `risutanium-set-aside` arrive on B? Is the move shown as a move, or as delete plus upload? Does a deleted file come back? |
| 7 | With the client on B paused again: 3 Syncs on A with changes, with the record times moved back by the script of the session, so that A deletes old files. Start B's client, then Sync on B | B has no error. No deleted file comes back |
| 8 | 20 Syncs in turn on A and B, not waiting for the client | Count in the console lines: stops `io` and `vanished`. After each Sync, compare the file count in `roots` with the count before; note each new file that is not from this PC |
| 9 | Empty the test folder, remove it in the sync app | |

**Pass:** steps 3, 4, 5 and 7 as written, no lost or mixed data, no file missing for good. The notes of 6 and 8 go into the evidence. If `io`, `vanished` and new roots during a Sync are rare, the two options that S6 obligation 2 means (`PLAN-S6.md:805`) are switched on before PR 3, in a change of their own. "Rare" has no number in S6; proposal: at most 1 in 20 Syncs.

## Mutants to kill

All DESIGNED, NOT DEMONSTRATED.

| ID | Mutant | Test that must fail |
|---|---|---|
| M1 | the row's `condition` is removed, or the search item's | T1-GATE |
| M2 | `syncFolderOffered` answers true | T1-GATE |
| M3 | a settings file imports `syncRun` | T1-CALLERS |
| M4 | the name is stored as a new top-level field of the record | T1-NAME |
| M5 | `phase('upload')` is also sent by a repair | T1-WATCH |
| M6 | `Run.pull`, the recovery or "Use the synced versions" sends no `phase('pull')` | T1-WATCH, T1-PLUGIN-OLD |
| M7 | the last look before the prepare is missing | T1-CANCEL (b) |
| M8 | cancel throws away the pending push | T1-CANCEL (a) |
| M9 | the choice is kept on cancel | T1-CANCEL (c) |
| M10 | the choice is dropped on any stop or crash | T1-CANCEL (c), crash half |
| M11 | `finishLanded` releases with `false` | T1-LANDED |
| M12 | the page is not marked as landed for `null` | T1-LANDED |
| M13 | the restore run is ended as `committed` only in `finishLanded`, not at every landed end | T1-LANDED, the stops after the commit |
| M14 | the save before the lock is missing for `null` | T1-LANDED |
| M15 | the plugin gate covers only `setItem`, or only one of the two storages | T1-PLUGIN |
| M16 | the pull guard is not left after a run that did not land | T1-FLIP (b), T1-LANDED |
| M17 | the cover depends on the card in the slot | T1-COVER |
| M18 | the background is offered from the press on | T1-CARD |
| M19 | `mixed` uses `options.use` instead of `namedUse` | T1-ANSWERS |
| M20 | `confirmedEmpty` is sent without the `stores` | T1-ANSWERS |
| M21 | "Decide later" is sent as `mine` | T1-ANSWERS |
| M22 | after a changed question the old answer is sent again | T1-CHANGED |
| M23 | a code is taken out of a table and the type is loosened | T1-TABLES |
| M24 | MINE names only the first replaced sync | T1-COPY |
| M25 | OWN-GONE is left out | T1-COPY |
| M26 | `ownGap` compares device names | T1-OWNGAP |
| M27 | `ownGap` ignores `gone` | T1-OWNGAP |
| M28 | the password is asked for each answer; the bytes are not wiped on Cancel | T1-PASSWORD |
| M29 | the first choice has the focus | T1-DIALOGS |
| M30 | Escape closes the restart screen | T1-DIALOGS |
| M31 | a landed stop shows an "OK" message | T1-LANDED |
| M32 | Check runs before the save | T2-CHECK (a) |
| M33 | Cancel stays offered during the repair | T2-CHECK (c) |
| M34 | `body` items are selected | T2-CLEAN |
| M35 | clean-up sends rebuilt items instead of the listed ones | T2-CLEAN |
| M36 | the list is read as current, then `.1` | T2-LIST |
| M37 | the target check is missing | T2-LIST |
| M38 | the row stays hidden in a release build | T3-SHOWN |
| M39 | a waiting plugin write keeps its count at the bridge | T1-FLIP (a) |
| M40 | the flip check ignores the plugin bridge altogether | T1-FLIP (c) |
| M41 | closing the gate does not wait for a write that already started | T1-PLUGIN |
| M42 | `phase('store')` is sent after the last look at the store, or not at all | T1-PLUGIN-OLD, write-back |
| M43 | `phase('upload')` does not leave the pull guard | T1-PLUGIN-OLD, last case |
| M44 | `SyncHost` has no `yielded` rule | T1-ALERT |
| M45 | `askUnsaved` is not handed to the guard | T1-UNSAVED |
| M46 | `superseded` or `competing` uses LOSS-SINCE | T1-COPY |
| M47 | the tip with relation `own` gets the plain USE text, or MINE lists it | T1-COPY |
| M48 | the count is left out of a `record-full` text | T1-COPY |
| M49 | the sync's flip check still raises the backup alert | T1-FLIP (c) |
| M50 | the own tip is shown without its device: in the button text, or in OTHERS | T1-COPY, pulled scene |
| M51 | a write that waited does not take its count again when it goes on | T1-FLIP (b) |
| M52 | the pause sets the count to 0 instead of giving back one | T1-FLIP (c) |
| M53 | Leave comes after the `await` and not in a `finally` | T1-LANDED (t1) |
| M54 | `phase('replace')` is not sent, or Leave ignores it | T1-FINISH-STOP (a) |
| M55 | the page is marked at `phase('replace')`, or also when the run ends as a question | T1-FINISH-STOP (b) |

## Risks and trade-offs

| Risk | Weight | Answer |
|---|---|---|
| The text of a question does not match what the engine does | data loss by a wrong choice | T1-ANSWERS runs every choice through the real engine; opus-reviewer for the data-loss copy (DESIGN, stage S7) |
| A write path that stays open while the result is shown | the next Sync uploads old values | cover, lock, `pageEnding`, pull guard; T1-LANDED, T1-PLUGIN-OLD, P1-4, P1-5 |
| A plugin that awaits its write stands still for the whole pull, download included | the app is covered then anyway | accepted; it goes on when the run does not land, and starts anew after the restart |
| The gate counts a waiting write out, and a bug there hides real work from the commit | a pull lands beside a running write | only the gate calls `pauseChokePoint`; T1-FLIP (count, and other work beside a waiting write), M40, M51, M52 |
| Upload of tens of GB in the background with other work blocked (loading a backup, installing a theme pack) | today's refusal message appears for hours | accepted; Cancel is always there until the last step |
| PR 1 is large | slow review | dispatches 1a, 1b and 1c can be reviewed by their own tests; locales are mechanical |
| D13 fails or shows a move as delete plus upload | PR 3 waits | PR 1 and 2 stay hidden and harmless |
| `DEV` is the gate, so a development build deletes unused files in a real folder | a developer's own data | rows use synthetic profiles only, as in S6 |

**Trade-offs taken**

- One question component with data instead of 16 dialogs: less code, and the texts can be tested as a table.
- Cancel works between batches (64 frames, or 16 files). One very large file finishes first.
- The name is saved after the first contact with the folder, not at the form. The other way needs a second place for it.
- `ownGap` in the engine instead of a second walk in the page: the run has just verified the same root.

**Known limitations, one line each for the PR bodies**

PR 1
- Canceling an upload waits for the batch that is being written; one very large file can take a while.
- Two PCs with the same name can be told apart only by the time of their syncs.
- Text typed into a message box but not sent before Sync is gone after the restart that follows a pull.
- A plugin that keeps writing new values to its own storage makes "Use {D}'s data" come back with "Something changed since you chose". Turn the plugin off, then sync. Nothing is lost.
- Each pull rotates one local `retained` restore point.
- An interrupted pull whose file still can't be written can ask for a restart once more before Sync asks what to do. If this PC's sync record can't be written either, each Sync ends that way until there is free disk space; the app works in between.
- An interrupted pull, and a file that fails in two recoveries: if that same Sync wrote a plugin's store for the first time and the person then keeps this PC's data, the plugin can write its old value back, and it goes up as this PC's data. It needs a crash and a file that keeps failing.
- "Your other changes stay" does not hold for the one store that was being written at the crash: it is written again without being listed.
- A plugin that saved while a question about an unfinished pull was formed can make the first "Use" or "Finish" come back once with "Something changed since you chose".
- A reply that waits for a plugin's save does not end once the restart screen is up.
- After Cancel of a "Keep this PC's data" that also decided a partly synced store, that store's decision stays.
- The app closes, or the record can't be written, between Cancel and the drop of the choice: the next Sync goes on with the choice.
- A store that was partly synced earlier can ask for a restart at the end of a background upload; a reply that is still running is cut off.
- After a canceled "Keep this PC's data" over an incomplete sync, the next Sync takes that sync without a question if its files have arrived and nothing changed here.
- Exact progress is shown only for the upload, not for saving, checking or a pull.

PR 2
- The saved list holds file names and times, at most about 2 MB; older lines are gone.
- Changing the password does not lock out someone who has the old password and an old copy of the folder.

PR 3
- Sync apps other than the two tested ones are not verified.
- Clean-up, Check and Sync on two PCs at the same moment are not coordinated beyond what S6 does.

## Premises

| Premise | Status |
|---|---|
| Row and search share `condition` (`dataShellSettingsData.ts:33`, `settingsSearchSources.ts`) | REOPENED |
| `finishLanded` is awaited, is the last step that matters, and a returning one makes the run answer `done` (`pullCommit.ts:897-905`, `syncRun.ts:228-237`) | REOPENED |
| `release(true)` keeps `dbWriteLock` and the vector hold (`rtbRestoreHold.ts:101-117`) | REOPENED |
| `null` cases take no hold and do not mark the page (`pullRecovery.ts` `finishFromStage`, `syncRun.ts:234`) | REOPENED |
| Plugin storage writes pass no lock (`pluginSafeClass.ts:10-73`, `v3.svelte.ts:2091, 2150-2157`) and both stores are synced (`syncSides.ts:23-24`) | REOPENED |
| Both plugin storages are reached only through the v3 bridge, one bridge call per write (`v3.svelte.ts:2091, 2150-2157`, `plugins.svelte.ts:985`; search over `src` without tests) | REOPENED |
| The bridge counts a call until it answered (`factory.ts:1756, 1810`), and the flip refuses for any count (`busyActions.ts`, `anyChokePointInFlight`) | REOPENED |
| Side stores of a pull, a recovery and a write-back are written through `sideStores.ts`, not through the plugin classes (`pullCommit.ts:792`, `heldSides.ts:285`) | REOPENED |
| No code in the sync, the save loop or the vector queue waits for a plugin's storage call | REOPENED for `saveFirst`, `acquireRestoreHold`, `holdVectorPersist`, `withWriteLock`; the rest by reading the sync path |
| `pullPrepare` compares this PC with the decided state (`syncPull.ts:543-547`) | REOPENED |
| `finishFromStage` runs without a hold and judges the items first (`pullRecovery.ts:412-431`); a stop there leaves the pull recorded and is judged again | REOPENED |
| Every error of a recovery ends as a stop, and a stop does not say what was written (`pullRecovery.ts:130-138`, `pullCommit.ts:863-869`) | REOPENED |
| A failed write in a recovery is counted once per run, and from two on the run asks `worn` instead of stopping (`pullCommit.ts:864-868`, `pullRecovery.ts:445-446`, `syncRun.ts:436-438`; `pullRecovery.test.ts`, S4b-GS) | REOPENED |
| Relation `own` means the base, and a landed pull makes the pulled sync the base (`syncCases.ts:43-46`, `base.rs:869-884`) | REOPENED |
| `TipChoice` carries device and time of every current sync (`syncCases.ts:74-82`) | REOPENED |
| Every world of the Fake pushes as `Test PC` (`syncNativeFake.ts:2434`), and `syncedWorld` gives this PC a base that B made (`:2936`) | REOPENED |
| `UnsavedGuard` asks a legacy confirm (`storeImport.ts:249`), only from the hold in a pull (`pullCommit.ts:585`) | REOPENED |
| `relation` `newer` stands for two relations, and `optionsOf` offers the own tip (`syncCases.ts:69-71, 477-488`) | REOPENED |
| `drop_choice` hands the mark over only when the record has none (`base.rs:893-900`); a verified push and a landed pull record one | REOPENED |
| `record-full` carries the count (`syncPull.ts:607`), and a run turns it into `broken-sync` (`syncRun.ts:116`) | REOPENED |
| The search vectors need no guard in a finished old pull: they are a cache that checks itself (`vectorPersist.ts`, head comment) | REOPENED |
| Nothing pulls after `publishBuild` in a run (`syncRun.ts:818-838`, `580-690`) | REOPENED |
| Finished packs are recorded durably and carried by the next begin; the open pack is dropped at close | REOPENED in an earlier part of this session; `syncOwnPacks.test.ts` runs over pending packs |
| `choice_drop` keeps the packs of the push (`pull.rs:333`, `tests_pull.rs:2607-2620`) | REOPENED |
| After `choice_drop` the tables ask again for every case but `publish` (`syncCases.ts:364`) | REOPENED by reading; T1-CANCEL (c) proves it for `diverged` |
| Object values in `folders` keep the record valid for older builds (`record.rs:92, 117-125, 343, 364`) | REOPENED |
| Saves go on while a `sync` busy entry is open; store clean-up does not (`saveLoop.ts:1461`, `autoGc.ts:100`) | REOPENED |
| `taskShown()` drives the inert scope (`AlertInertScope.svelte:15`) | REOPENED |
| The host name needs a grant from the page but not from Rust (`tauri-plugin-os` 2.4.0, `lib.rs:103`; `Cargo.lock:4368`) | REOPENED |
| D11 failed at the base of S4b | read in the findings file, not run again |
| A plugin's timers run on behind an inert page | INFERRED; P1-4 shows it |
| `import.meta.env.DEV` is false in the release build and can be true in a built test app with `NODE_ENV=development` | first half INHERITED FROM SIZING; second half INFERRED, checked when the D13 build is made |
| Nothing acts on `writer`; the page gets no tag today; largest known library 39 GB; size of the parts | INHERITED FROM SIZING |
| Behavior of real sync apps | unknown until D13 |

## Open items

### Maintainer questions

None. Q1 of r1 is answered: ask again (MC-16938).

For information: the exception in MC-16938 (after a restored backup the next Sync uploads without asking) does not occur in the usual case. The record keeps the mark of the last sync, so the next Sync names the restore and asks again. It could occur only on a PC that never finished a sync. T1-CANCEL (c) fixes the usual case, and the text after Cancel is true in both. No new ruling is needed.

### For the orchestrator

1. **Restore point mention (DESIGN 5.3 step 5): propose to drop it.** The DESIGN line asks for the mention where restore points are shown, not in a sync dialog. That list already shows the restore point a pull leaves, with its date, like every other one. A sentence about sync there would explain where one entry comes from and help with no decision, and it would sit on a page this ticket does not otherwise change. Effect: the DESIGN line is amended in PR 1; the PR 1 limitations carry DESIGN's own line "Each pull rotates one local `retained` restore point"; no issue. If the maintainer wants the mention in the list, that is a separate small change: `Kind: scope cut` with its issue.
2. **Design choices of this plan, not rulings:** the name is kept in the sync record; plugin writes wait from the start of a pull, a finish or a write-back until the end of the run or the restart; the finish of an old pull that stopped after it began to write asks for a restart; a waiting write is dropped at the restart; some sweep codes show nothing; changing the PC's name comes in PR 2; the line for a sync that carries this PC's own name.
3. **A plugin that keeps writing new values** stays a known limitation, as decided. The guard does not close it without cost (section 4).
4. **D13:** the maintainer picks the second app and does all account steps. The plan's "rare" (at most 1 in 20 Syncs) is a proposal.
5. **Order:** D4 to D18 should run right after PR 1 is merged, so that a finding can still go into PR 2.
6. **Not checked here:** whether a test app built with `NODE_ENV=development` starts with its own profile; the exact arm delay on a dialog with many choices; how the PC rows catch the moment after the commit (P1-4 (b), D16 and D17 need the same method).
7. **Session evidence:** nothing was run, so every guard, reproducer and mutant above is a design claim.

## Answers to Gate 1 round 1

Every finding was checked against the source first. None is rebutted.

| Finding | Answer | Where |
|---|---|---|
| F1, a waiting plugin write makes the pull refuse itself | ADDRESSED (FIXED). Confirmed: `factory.ts:1756` counts the call until it answered, and `rtbRestoreHold.ts:180` asks for any count. A write that waits at the gate gives its count back; all other work still refuses. The sync's check also no longer raises the alert about a backup | section 4 "A write that waits", "No path waits on itself"; section 2 `quietBusy`; T1-FLIP, M39, M40, M49 |
| F2, no plugin hold while an old pull is finished or a store is written back | ADDRESSED (FIXED), with the reviewer's simpler path: one pull guard. It is taken before `pullRecover`, before `pullUseNamed`, at the start of `Run.pull`, and in `writeBackOne` before the last look at the store. One change to the proposed rule: it is also released at `phase('upload')`, because a dropped old pull can be followed by hours of upload in the background. The known limitation is removed | section 3 phases; section 4; T1-PLUGIN-OLD, T1-LANDED, M6, M41 to M43; P1-4 (b), (c) |
| F3, the unsaved changes question can be hidden | ADDRESSED (FIXED). One rule for all alerts: `SyncHost` follows `yielded` as `TaskHost` does. The question itself is now the sync's own dialog 17, with its own text and Cancel first | section 4 "Alerts of the rest of the app"; 6i row 17; section 7; T1-ALERT, T1-UNSAVED, M44, M45; D11 |
| F4, USE understates the loss | ADDRESSED (FIXED). LOSS-SINCE only in `diverged`; LOSS-ALL or LOSS-JOIN elsewhere, "Finish that sync" included. No engine change: LOSS-ALL is true for both meanings of `newer`. The fingerprint is untouched | 6i loss table; T1-COPY, T1-LOSS, M46 |
| F5, this PC's own sync worded as another PC's | Wording corrected in r3, see F8. In r2: ADDRESSED (FIXED). USE-OWN for `relation` `own` in `competing`, `restored-pull` and `neutral`; MINE leaves it out. Also covered: older or rejoined syncs that carry this PC's name (USE-AT and one fact line) | section 5; 6i; T1-ANSWERS, T1-COPY, T1-LOSS, M47 |
| F6, no number of files for `record-full` | ADDRESSED (FIXED). `stop.count` in 6a, `ask.broken.count` in 6i and in the note of a broken entry. The code path has the count | 6a, 6i; T1-COPY, M48 |
| F7, P1-4 cannot run | ADDRESSED (FIXED). The plugin writes back the value it read. Parts (b) and (c) cover the crash; (d) shows the loss without the gate | PC rows, P1-4 |
| E1, exception in MC-16938 | ADDRESSED (FIXED). Confirmed at `base.rs:893-900` and `syncCases.ts:106-110`. The wrong limitation is gone; the text after Cancel is true in both cases | 6a `canceled`; T1-CANCEL (c); P1-3; Maintainer questions |
| E2, two S7 items of DESIGN without a disposition | ADDRESSED. The offline hint is built as one line at set-up. The restore point mention is proposed as dropped; the reason is corrected in r3, see E12 | 6i set-up hint; T1-SETUP; For the orchestrator 1 |
| E3, "This PC's versions are uploaded" for a half-written store | ADDRESSED (FIXED). HALF in `worn` and `mixed`, only when a store is among the items | 6i |
| E4, `ask.tips` can be empty | ADDRESSED (FIXED). MINE-NEW, and a `join` text without a readable sync | 6i; T1-ANSWERS, T1-COPY |
| E5, `folder-changed` | ADDRESSED (FIXED). The text names both causes | 6a |
| E6, T1-CANCEL (c) covers `diverged` only | ADDRESSED (FIXED). Keep mine over a pending pull is added. Found with it: after such a Cancel from `neutral` the next question can carry `restored: 'yes'` though nobody restored anything, so that line no longer says so | T1-CANCEL (c); 6i fact lines |
| E7, the word scan is no proof | ADDRESSED (FIXED). It is called a guard; the reviewed table is the evidence | T1-COPY |
| E8, no owner for the end of the restore run after a stop past the commit | ADDRESSED (FIXED). The owner is the pull guard, in the `finally` of `syncOnPage`, for every end | section 4 "Leave"; T1-LANDED, M13 |
| Maintainer question 1, a plugin that keeps writing new values | Known limitation with its way out, as the orchestrator decided. The guard would close it only by holding plugins from the press of Sync, which is not free | section 4; known limitations PR 1 |

Also changed: OTHERS now appears in every "Use" when the folder has another current sync (r1 had it only in `competing`; a `join` or `rolled-back` with several syncs replaces the others too, `syncCases.ts:270-278`). A finish of an old pull that stops without a landed page has its own text (6a `replace`). Sizes and the dispatch table were recounted and agree.

## Answers to Gate 1 round 2

Every finding was checked against the source first. None is rebutted. The mechanism stays; no rewrite alternative is given, since the reviewer found no structural cause.

| Finding | Answer | Where |
|---|---|---|
| F8, the "own" texts present another PC's sync as this PC's | ADDRESSED (FIXED). Confirmed: `own` is the base (`syncCases.ts:43-46`), and a landed pull makes the pulled sync the base (`base.rs:869-884`). The engine does not say who made it, so one text is true in both cases and always shows device and time. T1-COPY, T1-ANSWERS and T1-LOSS have a pulled base and one made here, with different names | section 5; 6i; fixture change; M47, M50 |
| F9, count after a wait and release after a throw untested | ADDRESSED (FIXED). All assertions of the closure condition are in. For the throw after landing the scene is a store write-back: an error inside a commit or a recovery never leaves the engine as a throw | T1-FLIP (a) to (c), T1-LANDED (t1), (t2); M51 to M53 |
| E9, other codes on a landed page | ADDRESSED (FIXED). `landedUnsure` takes every other code and a thrown error. It now says "all of the new data", which is true for each of them | 6a; section 4; T1-LANDED |
| E10, `competing` with a single tip | ADDRESSED (FIXED). New title and first sentence; the count is a line of its own for two or more syncs | 6i; T1-COPY, T1-ANSWERS |
| E11, "nothing is lost" too wide | ADDRESSED (FIXED). The sentence is limited to the stop and names the exception | section 4, last bullets; known limitations |
| E12, reason for the dropped mention | ADDRESSED (FIXED). New reason; DESIGN's own line is in the PR 1 limitations | Open items 1 |
| Improvement: a stopped finish keeps the plugin storage closed | TAKEN. One signal, `phase('replace')`, just before the first write. The page is marked only when the run then stops or throws, never at a question, so a file that fails on every start still reaches `worn` at the second Sync. Checked for a loop: no Sync starts by itself, and the app works after every restart. The first known limitation of the reviewer becomes smaller but does not go away: a store first written in the same run that asks `worn` | section 3; section 4; 6a; T1-FINISH-STOP, T1-PLUGIN-OLD; M54, M55; D17 |

**Every place changed for F8**

| Place | r2 | r3 |
|---|---|---|
| USE-OWN, button and text | "Use this PC's last sync", "its own last sync", time only | "Use the sync this PC last had", "Made by {D}, synced {T}", "goes back to this sync" |
| OTHERS | "this PC's last sync ({T})" | "{D} ({T}), the sync this PC last had" |
| OWN-GONE, `ownUnreadable` line, title of `own-unreadable` | "this PC's (own) last sync" | "the sync this PC last had" |
| Titles of `superseded` and `unlinked`, and both notices in 6h | "this PC's last sync", "this PC's last one" | "the sync this PC last had", "the one this PC last had" |
| 6h `repair.gone` | "files of this PC's last sync" | "files are gone from the folder" |
| 6d `ownGap` | "Your sync is complete" | "The sync is complete" |
| Loss table, MINE rule, section 3 `ownGap`, section 5, 6g note, 6j, T1-ANSWERS, T1-COPY, T1-LOSS, M47 | "this PC's own" sync, tip or base | "the sync this PC last had" or "the base" |

**Looked at and left:** LOSS-SINCE ("since its last sync"), the line about restored data and the line about a damaged record. They speak of the last time this PC synced, which is right after a pull too. The clean-up, forget and Check texts name a sync by its own device and time or name none. The line for a sync that carries this PC's name already says that it may come from another PC.

Also changed: D17 goes through the restart screen once before its question. Sizes were recounted: about 7,200 lines (r2: 7,050).

## Implementation checklist from Gate 1 round 3 (orchestrator, all taken)

| Finding | What is built | Dispatch |
|---|---|---|
| E13 | `publish`: "What is only in {D}'s sync from {T} is lost." MINE names the base too, last, as in OTHERS, when `warnings.restored` is set. T1-COPY has both | 1d |
| E14 | Leave (1) takes `dbWriteLock` only when the page is clean after its save. If the save failed, the save loop goes on trying. The page is still marked, and the plugin storage stays closed. T1-FINISH-STOP has both cases | 1c |
| E15 | Leave (1) is followed by (2), it does not replace it. T1-FINISH-STOP (a) also asserts `restoreInProgress()` after the end of the run | 1c |
| E16 | T1-FLIP (c): the other plugin call is counted before the waiting write pauses, and it is a call that is not a storage write. A started storage write is a case of its own: the run waits for it | 1c |
| E17 | `finishLanded(null)` takes `dbWriteLock` and the vector hold in a `finally` after its save, so T1-LANDED (t2) holds as written. Leave (1) follows E14 instead | 1c |
| E18 | T1-LANDED and T1-FINISH-STOP: engine and page half in 1c, screen half in 1d | 1c, 1d |
| E19 | `landedUnsure` ends with "If this happens again, check the free disk space on this PC." | 1d |
| E20 | `superseded`, title and notice: "{D} chose other data over the sync this PC last had." List entries without a device name: "a sync from {T}", "the interrupted sync from {T}" | 1d |
