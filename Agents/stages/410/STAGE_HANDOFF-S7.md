# #410 stage handoff: S7 (sync folder pages), complete with PR 3

For whoever changes the sync folder next: #2588 (Android) and #2806 (stores reverted by a power cut) first. Read this file, `PLAN-S7.md` by section (accepted at Gate 1; its last section, the checklist, overrides the text above it), and `Agents/mc/syncui.md` (rulings, final). Open `STAGE_HANDOFF-S6.md` and `DESIGN.md` where the plan points to them. No earlier transcript is needed.

## State

- PR 1 (#3039): set-up, join, Sync, its 16 questions, results, restart screen, eight languages.
- PR 2 (#3061): clean-up, Check and repair, change of the password and of the PC's name, saving the list of deletes, forgetting the folder.
- PR #3084: two rare cases now make unused packs wait again (`PLAN-S7-AGES.md`).
- PR 3 (#3074): **every user on a desktop can reach it.** The row is on the Data page of the new Settings and on the old "Backup & Files" page. Elsewhere it is there, disabled with its reason. A Sync that uploads deletes unused files in the folder by itself.
- **From the first release with PR 3 on, every later build has to read the record and the folder format (MC-350).**
- No format changed: folder, `.bin`, `.rtb` and store2 are as after S6. The sync record's folder entry has one new optional member, the name of this PC.

## Where things are

| Place | Holds |
|---|---|
| `src/ts/syncFolder/flow.svelte.ts` | every press, from its start to its end, one at a time (`Press`, one method per kind); the only user of the engine in the pages |
| `src/ts/syncFolder/hostState.svelte.ts` | which screen is open; the only module `App.svelte` loads at the start |
| `src/ts/syncFolder/answers.ts`, `screens.ts`, `texts.ts`, `setup.ts` | the answer each button sends; codes to screens; all sentences; set-up |
| `src-tauri/src/sync_folder/removed.rs` | the list of deletes and `sync_folder_removed_save` |
| `src/lib/SyncFolder/` | the dialogs, the pull screen, the restart screen |
| `src/lib/SettingsShell/data/DataSyncFolderRow.svelte` | the row |
| `src/ts/drive/sync/pageDeps.ts` | what the page gives the engine; `syncOnPage` with the pull guard; what happens after a landed pull |
| `src/ts/plugins/pluginStoreGate.ts` | holds back plugin writes during a pull and until the restart |
| `src/ts/drive/sync/tests/syncScenes.ts`, `syncNativeFake.ts` | the scenes of the 16 questions; the folder in memory |

## Rules a later change must keep

1. Only `src/ts/syncFolder/**` and `src/ts/drive/sync/**` import the sync entries or name a `sync_folder_` command, and the flow loads by dynamic import from the row only; both settings pages show that one row. `callers.test.ts` checks both.
2. Every `syncRun` of the page goes through `syncOnPage`, so the plugin gate closes before the first write of a pull and opens only when nothing landed.
3. Cancel, Escape, Back and a closed dialog are never read as a choice. A canceled choice is dropped, so the next Sync asks again (MC-16938, MC-16939).
4. The password is wiped on every way out and is never in a screen, a log or a file (MC-16935).
5. A new stop code needs an entry in every text table; `T1-TABLES` fails without it.
6. "The sync this PC last had" can be another PC's sync (relation `own` means the base). Never call it this PC's own.
7. No key in `src/lang` may be named `appData`: `advertisedForAppData.test.ts` scans for it.
8. No text names a sync app (MC-16937).
9. A clean-up answers with the listed objects themselves, never with rebuilt ones, and one password covers its list and its apply. A file of another app version starts unticked.
10. Check asks for a save first, and Cancel is locked in the same call that reports the last step, before anything is written.
11. `forget` reads no status, because it is the way out of settings that cannot be read.

## PR 2, done

Controls: "Forget this folder", "Check and repair", "Clean up"; the texts of PR 1 name them. The three small corrections of PR 1 are made: `hostState.lastResult` is cleared when a press starts, `syncFolder.background` is gone, and `SyncDid.pulled` names the device and time of the pulled sync.

## PR 3, done

- The owed S5 rows passed through the pages: `S7-pc-rows-3.md`. P3-1 and D13 with MEGA: `S7-D13.md`.
- **The automatic delete of unused files (packs) was never tested with a real sync app (MC-17173).** It works in a local folder. What to run if it is ever needed: `S7-D13.md`.
- **Tested with MEGA only (MC-17172).** Not tested: Dropbox, Google Drive, Syncthing, network drives, files kept online only, a slow line, and macOS and Linux (every row ran on Windows). If someone reports a file that came back or a clean-up that undid itself, start with how their app carries a move.

## For #2588 (Android)

- The row asks `isDesktopTransport()` and shows a reason elsewhere. Android needs a sink, the folder pick, and that check opened; the pages, answers and texts are the same.
- The rules above hold for every platform. The run lock, the temp files and the publish step are desktop code: `sink_desktop.rs` holds them behind `SyncSink`.
- An Android build will meet folders written by desktop builds in public use, so the folder format is fixed from now on (MC-350).
- Nothing is known of how a sync app carries the delete of packs (MC-17173), so a row for it belongs in the Android rows.
- Ages and deletes need a complete listing with sizes. Where SAF gives none, the sweep has to stop, not guess.

## For #2806 (stores reverted by a power cut)

- Done in PR 3092: `Agents/stages/2806/STAGE_HANDOFF.md`.
- The page side is `pageDeps.ts` (what happens after a landed pull) and `pluginStoreGate.ts`. The mixed-state question it wants already has its screen and texts.

## Evidence

- Gate 1: `S7-gate1-r1.md` to `-r3.md`. Texts: `S7-copy-r1.md` to `-r3.md`. Connection of the engine: `S7-conn-r1.md`. Gate 2 of PR 1, in two parts: `S7-gate2-1a-r1.md` (saved data and the data-loss dialogs), `S7-gate2-1b-r1.md` (pages, languages, records). Both EDITORIAL on `8df0eb252`; only records changed after it.
- Gate 2 of PR 2, in two parts on `bc86c5d25`: `S7-gate2-2a-r1.md` (what deletes, moves, repairs or re-keys), `S7-gate2-2b-r1.md` (pages, languages, corrections). Both EDITORIAL. Re-check of the fixes on `d4116e4d1`: `S7-gate2-2-r2.md`, EDITORIAL; its R1 to R3 are corrected after it.
- PC rows: `S7-pc-rows.md` (PR 1), `S7-pc-rows-2.md` (PR 2), `S7-pc-rows-3.md` and `S7-D13.md` (PR 3). All passed, but for step 7 of D13, which showed nothing and is waived (MC-17173).
- Mutants after the connection review, all killed: `quietBusy` removed (the test fails by its 60 s limit, not by an assertion), a bare `syncRun` in the wiring, a hotkey that loads the flow, a drop guard that also keeps a pull that was committing at the start.

## Known limitations of PR 1

The list "Known limitations", PR 1, in the plan's "Risks and trade-offs", and:

- The note about data that is not in the last sync can say that a file is still here when it is not (`S7-copy-r3.md` F1).
- Finishing an interrupted pull can cut off a reply that is still running (`S7-conn-r1.md` F4).
- Another task's card can cover the card of an upload in the foreground (F5).
- One store written back and then an unexpected error at the next (F6).
- A power cut or a forced end within seconds after a pull can bring old browser-side values back, and the next Sync uploads them (MC-15734). Closed by #2806 (PR 3092); what is left is in `Agents/stages/2806/STAGE_HANDOFF.md`.

## Known limitations of PR 2

The list "Known limitations", PR 2, in the plan's "Risks and trade-offs", those in the three review reports, and:

- Check works on the last saved state when the save before it did not succeed, and does not say so.
- With too little room for a repair the question speaks of "this sync".
- A damaged file that arrived after this PC's last Sync is not mentioned by the clean-up until the next Sync.
- A move is undone by hand. A file moved a second time gets the ending `.rts.2` or `.rti.2`, which has to be removed.
- The saved list holds file names and times, at most about 2 MB.
- A new password does not lock out someone who has the old one and an old copy of the folder.

## Running the rows

The kits are outside the repository, in `%TEMP%\risu-b715\syncui\pc` (PR 1, large data) and `%TEMP%\risu-b715\syncui2\pc` (PR 2, small data), and may be gone. If it is: build a desktop debug app with an identifier of its own, serve the page with Vite, give each profile its own data folder, and drive the page over the webview's debugging port. What cost time:

- Check before every start that the app uses the test data folder. Never open `%LOCALAPPDATA%\RisuAI` or the data of `co.aiclient.risu`.
- Only one app runs at a time: stop A before B starts.
- The new Settings screen is off by default per profile; the row is on the old page too.
- Close the window normally where the row does not need a forced end. A forced end loses the last `localStorage` writes. For a row that needs one, end the process before the debugger lets go of it.
- Restore points saved close together are merged, so use an older one.
- With hot reload off, the first load of new modules can leave a blank page. Reload once.
- "Restart now" starts a new process: read the process id again before filling a folder dialog. The save dialog's name field has the control id 1001, the folder dialog's 1152.
- Ages: a damaged file is offered 7 days after it was first seen by a Sync and one more day. What worked: `folder.mjs back A 7`, a change and a Sync, `back A 1.5`, then the clean-up.
