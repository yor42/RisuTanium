# #410 stage handoff: S7 after PR 1 (sync folder pages)

For the sessions of PR 2 and PR 3 of #2587. Read this file, `PLAN-S7.md` by section (accepted at Gate 1; its last section, the checklist, overrides the text above it), and `Agents/mc/syncui.md` (rulings, final). Open `STAGE_HANDOFF-S6.md` and `DESIGN.md` where the plan points to them. No earlier transcript is needed.

## State

- PR 1 (#3039): set-up, join, Sync, its 16 questions, results, restart screen, eight languages.
- **No user can reach it.** `syncFolderOffered()` (`src/ts/syncFolder/offered.ts`) returns `import.meta.env.DEV` and gates the row and its search entry. `syncRun` always deletes unused files in the folder, so showing the row to users turns the automatic delete on.
- No format changed: folder, `.bin`, `.rtb` and store2 are as after S6. The sync record's folder entry has one new optional member, the name of this PC.

## Where things are

| Place | Holds |
|---|---|
| `src/ts/syncFolder/flow.svelte.ts` | one Sync from the press to the result; the only user of `syncRun` in the pages |
| `src/ts/syncFolder/hostState.svelte.ts` | which screen is open; the only module `App.svelte` loads at the start |
| `src/ts/syncFolder/answers.ts`, `screens.ts`, `texts.ts`, `setup.ts` | the answer each button sends; codes to screens; all sentences; set-up |
| `src/lib/SyncFolder/` | the dialogs, the pull screen, the restart screen |
| `src/lib/SettingsShell/data/DataSyncFolderRow.svelte` | the row |
| `src/ts/drive/sync/pageDeps.ts` | what the page gives the engine; `syncOnPage` with the pull guard; what happens after a landed pull |
| `src/ts/plugins/pluginStoreGate.ts` | holds back plugin writes during a pull and until the restart |
| `src/ts/drive/sync/tests/syncScenes.ts`, `syncNativeFake.ts` | the scenes of the 16 questions; the folder in memory |

## Rules a later change must keep

1. Only `src/ts/syncFolder/**` and `src/ts/drive/sync/**` import the sync entries or name a `sync_folder_` command, and the flow loads by dynamic import from the row only. `callers.test.ts` checks both.
2. Every `syncRun` of the page goes through `syncOnPage`, so the plugin gate closes before the first write of a pull and opens only when nothing landed.
3. Cancel, Escape, Back and a closed dialog are never read as a choice. A canceled choice is dropped, so the next Sync asks again (MC-16938, MC-16939).
4. The password is wiped on every way out and is never in a screen, a log or a file (MC-16935).
5. A new stop code needs an entry in every text table; `T1-TABLES` fails without it.
6. "The sync this PC last had" can be another PC's sync (relation `own` means the base). Never call it this PC's own.
7. No key in `src/lang` may be named `appData`: `advertisedForAppData.test.ts` scans for it.
8. No text names a sync app (MC-16937).

## PR 2

Scope: clean-up, Check and repair, change of the password, change of the PC's name, forgetting the folder, saving the list of deletes. Still hidden by the gate. Plan: "7. Components" (PR 2 row), "8. The list of deletes", "Expected files" (2a to 2d), tests T2-*, rows P2-1 to P2-3, and obligations S6-3 to S6-5 in "6j". `Refs #2587`, no closing keyword.

The texts of PR 1 already name these controls, so they must carry exactly these names: "Forget this folder", "Check and repair", "Clean up". Forgetting is also the only way to another folder once one is set up, and the way out of the stops that say so.

Small corrections from Gate 2 of PR 1, to make in PR 2:

- The row keeps the last good result ("Up to date.") after a later Sync failed. Clear `hostState.lastResult` when a press starts (`S7-gate2-1b-r1.md` E4).
- `syncFolder.background` is in all eight languages and nothing reads it: use it or remove it (E6).
- The result of a pull names no PC when there was no question, and can name the wrong one when another sync arrived while the question was open. `SyncDid` should carry the device and time of the pulled sync (`S7-gate2-1a-r1.md`, finding 1).

## PR 3

Scope: the row shows on every build, disabled with its reason off desktop (MC-12977), and also on the old "Backup & Files" page, `src/lib/Setting/Pages/UserSettings.svelte` (MC-16961), with the same texts and flow. `T3-SHOWN` replaces `T1-GATE`. Row P3-1. The caller scan has to allow the second place that loads the flow. The PR closes #2587.

It must not open before all of these are done:

1. PR 2 is merged.
2. #3051 is merged: only opening a character no longer counts as a change (MC-16960).
3. The owed S5 rows passed through the pages: D4, D4b, D10, D15 (choice half), D16, D17, D18. They can run as soon as PR 1 is merged. Steps: plan, "PC rows".
4. **D13 passed with MEGA and one other app of the list in MC-12979.** Sheet: plan, "Row sheet D13". Prepare the test app, the synthetic data, the damaged file and the script first, then ask the maintainer, the accounts included. Never create or sign in to an account, and never touch the maintainer's real folders.
5. If D13 shows that `io`, `vanished` and new roots during a Sync are rare, the two options of S6 obligation 2 are switched on first, in a change of their own.

From the first release with PR 3 on, every later build has to read the record and the folder format (MC-350).

## Evidence

- Gate 1: `S7-gate1-r1.md` to `-r3.md`. Texts: `S7-copy-r1.md` to `-r3.md`. Connection of the engine: `S7-conn-r1.md`. Gate 2 of PR 1, in two parts: `S7-gate2-1a-r1.md` (saved data and the data-loss dialogs), `S7-gate2-1b-r1.md` (pages, languages, records). Both EDITORIAL on `8df0eb252`; only records changed after it.
- PC rows: `S7-pc-rows.md`, all rows of PR 1 passed.
- Mutants after the connection review, all killed: `quietBusy` removed (the test fails by its 60 s limit, not by an assertion), a bare `syncRun` in the wiring, a hotkey that loads the flow, a drop guard that also keeps a pull that was committing at the start.

## Known limitations of PR 1

The list "Known limitations", PR 1, in the plan's "Risks and trade-offs", and:

- The note about data that is not in the last sync can say that a file is still here when it is not (`S7-copy-r3.md` F1).
- Finishing an interrupted pull can cut off a reply that is still running (`S7-conn-r1.md` F4).
- Another task's card can cover the card of an upload in the foreground (F5).
- One store written back and then an unexpected error at the next (F6).
- The three small corrections listed under "PR 2".
- A power cut or a forced end within seconds after a pull can bring old browser-side values back, and the next Sync uploads them (MC-15734, #2806).

## Running the rows

The kit of PR 1 is outside the repository, in `%TEMP%\risu-b715\syncui\pc`, and may be gone. If it is: build a desktop debug app with an identifier of its own, serve the page with Vite, give each profile its own data folder, and drive the page over the webview's debugging port. What cost time:

- Check before every start that the app uses the test data folder. Never open `%LOCALAPPDATA%\RisuAI` or the data of `co.aiclient.risu`.
- Only one app runs at a time: stop A before B starts.
- The new Settings screen is off by default per profile, and until PR 3 the row is only there.
- Close the window normally where the row does not need a forced end. A forced end loses the last `localStorage` writes. For a row that needs one, end the process before the debugger lets go of it.
- Restore points saved close together are merged, so use an older one.
- With hot reload off, the first load of new modules can leave a blank page. Reload once.
