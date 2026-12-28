# #2588 handoff after stage 3 (#3097), 2026-12-29

All three stages of the sync folder on Android are done with this PR (#3131). Nothing is planned after it. For later work read this file, `SIZING.md`, `PLAN-S4.md` (its last section overrides the text above it) and the rulings MC-17280 to MC-17282, MC-17320, MC-17321, MC-17340 to MC-17343, MC-17360 to MC-17365 and MC-17520 to MC-17525 (`Agents/mc/syncshow.md`).

**Done:** sizing; stage 1, the folder access layer (PR #3103, #3095); stage 2a, what a phone's upload contains (PR #3108, #3096); stage 2b, how a phone reaches the folder (PR #3117, #3107); stage 3, the visible row, the wording and the runs with a real sync app (PR #3131, #3097).

## What stage 3 built

- **Row:** works on desktop and Android in every build (`DataSyncFolderRow.svelte`). It stays off until the person chooses a folder. The measurement switch is gone.
- **Warning:** on a phone without a folder, `flow.svelte.ts` shows `phonePrompt()` before `pickFolder()`. Not confirmed: nothing is chosen or written.
- **Form for a new folder**, phones only: one more line (MC-17523).
- **Progress card**, phones only: `screenLine()` (MC-17524). The second sentence stands exactly when the background button does.
- **Screen:** a `sync` run holds the screen on through the hold of a backup restore (`busyActions.ts`).
- **Wording:** "this device" instead of "this PC" in 8 languages (MC-17521). `deviceWords.test.ts` guards it; "PC" stays where only a PC does something.
- No Rust, no folder format and no saved data changed.

**Gate 1:** `[EDITORIAL]` (`S4-gate1-r1.md`). **Gate 2:** `[EDITORIAL]`, no code change (`S4-gate2-r1.md`); its three translation fixes are made.

## Last look at the formats (MC-350): closed

The folder record, the permission row and the base files stay as they are; the table is in `PLAN-S4.md`. The rows below gave no reason for a change. From the first release with this row they are fixed, and a change needs a forward migration. Not looked at: a folder on a real memory card.

## Device results of stage 3

Made-up data and keys only. Builds from d851bc353: "M" release measurement build, "R" ordinary release, "P" PC build with its own identifier. The three translation fixes and the merge of main came later and were not on a device.

| Row | Where | Result |
|---|---|---|
| A1 set up, Sync, restart, Sync | Emulator, Android 17, R | Pass: the warning first, Cancel opens no picker, uploaded, after the restart "Up to date.", no "Clean up". The maintainer pressed the picker and found the texts fine |
| S1 screen, on battery, time-out 30 s | Note 9, M | Pass in the second run: on to the end of an upload of about 2 min 40 s (in the background after 16 s) and a take-over of about 9 min 30 s; off 11 to 46 s after each end. The upload was shorter than the planned 5 minutes; the take-over uses the same hold |
| L1 30,000 pictures, 887.6 MiB | Note 9, M | Pass: upload 2 to 2.4 min, take-over 13 min (9.5 min in the S1 run), same app process, 20 characters, no new file at the last Sync. Peak memory of app and sandbox: 645 MiB up, 727 MiB down |
| M2 half arrived, first contact | Note 9, M; PC, P; MEGA | Pass: 2 of 10 packs missing. "Use Test PC's data" took over nothing and said "This sync is missing files."; the folder was unchanged |
| M1 join, change on the phone, back to the PC | same | Pass: 20 characters, 43 pictures; the PC took the phone's change without a question; the made-up key is plain on the PC |
| M3 half arrived, later Sync | same | Pass: "Test PC's latest sync is missing 40 files."; phone unchanged; after MEGA finished, 83 pictures |
| M4 a PC removes old syncs and the old key file | same | Pass: gone on the phone too, new password taken, nothing came back |
| M5 a PC removes unused packs | same | Pass: 7 packs gone on both sides, 83 of 83 pictures readable, nothing came back. The waiting time was imitated by moving the times in the PC's record back |

- MEGA: a free account, so the text stays "Tested with MEGA." (MC-17525). After the links were made, it moved nothing to the phone for about 7 minutes, until its app was opened once; then it kept working behind our app.
- MEGA puts `.megaignore`, `.debris/` and `Rubbish/` into the folder. The app takes a folder with only `.megaignore` as new and ignores the rest. No conflict copy was seen.
- The plan asked for three made-up keys; the library held one. Three keys passed between phone and PC in row N2 of stage 2b.
- The half state of M2 and M3 was real: Wi-Fi was switched off while MEGA was downloading.

## Known limits of stage 3

- The list is in PR #3131. The two most visible: the first question over a half-arrived folder does not say that files are missing (the app says so after the press and takes over nothing), and a take-over of many small pictures runs for minutes without a count.
- Not run: Samsung Smart Switch, a real memory card, Android's own page for folder permissions. If Smart Switch copied the no-backup folder, two phones would share one device tag; it only names unfinished files.
- Allowing a workspace and the sync folder to overlap is #3110.

## What stage 2b built

- **Record** (`sync_folder/record.rs`): `root.kind` can be `saf`, with `canon` = `saf:<32 hex>`, the key of the permission row. On Android the file is `<no-backup folder>/.sync-folder.json`; `record_path(app)` is the one place that chooses between phone and PC. Base files, tables and the stage stay in the data folder.
- **Permission** (`saf_tree/authority.rs`, `store.rs`): a row with `use: "sync"` in the existing store, format unchanged. `pick_sync`, `forget_sync`, `forget_all_keeping`, `tree_of_key`. Order of a pick: row, record, older rows, release.
- **Overlap** (`saf_tree/refuse.rs`): refused in both directions (MC-17360, a scope cut; allowing it is #3110).
- **Opener:** `open_bound_in(app, ...)` picks the phone or the PC variant.
- **Bytes from the page:** text on Android; objects above 8 MiB in pieces (`syncNative.ts`, `folder_sink`).
- **Lost access:** the code `access-lost`, only from a phone folder, with its own text (MC-17361).
- **Page reload:** `on_page_load` ends the sync session on Android.
- **Password change:** `keepsOldSlots`; a later opening removes the old key file, at the earliest after two minutes (MC-17362).
- **Gates:** 50 of 54 commands answer on Android. PC only: `clean_list`, `clean_apply`, `removed_save` (MC-17280, MC-17363). One is a measurement self-test.
- **Android manifest and backup rules:** no change.

**Gates of stage 2b:** `S3-gate2-r1.md`, `S3-gate2-r2.md`.

## Device results of stage 2b

Made-up data and keys only. "M" is a release measurement build, "D" a debug build. Note 9 is Android 10.

| Row | Where | Result |
|---|---|---|
| E1 folder access self-test | Emulator, Android 17 | Pass: 30 of 30 steps; after 10 forced stops 150 files complete, 0 broken; missing folder reported as missing |
| E1 set up, Sync, restart, Sync | Emulator, Android 17 | Pass: uploaded, then "Up to date."; no "Clean up" or "Save the list of deletes" in the menu |
| N1, N3 record place, unreadable keys, missing file | Note 9, D | Pass: record and permission lie only in the no-backup folder; the key question and the missing-file question are right; a cancel changes nothing in the folder |
| N2 keys and a chat between phone and PC | Note 9 and PC, M | Pass both ways; see the first note |
| N4 page reload during an upload | Note 9, M | Pass: no "busy", the next Sync finished |
| N5 stop during a take-over, 2,000 files | Note 9, M | Pass, five times. In the last four the app was stopped 20 s into the writing; the next Sync said "An interrupted sync was finished." and brought all data. That Sync took 57.1 and 57.6 s |
| N6 lost folder | Note 9, M | First run failed ("couldn't read or write" instead of lost access); fixed in 3bc3224ad, then pass |
| N7 overlap with a workspace, N9 old key file, N10 stop during an upload | Note 9, M | Pass; N9: 2, 2, then 1 key file |
| N8 screen off | Note 9, M | Measured with 4 GB: 5.8 MB/s with the screen on. With the screen off and on battery the upload stood still for at least 11 of 12 minutes, was not ended, went on by itself after waking and finished; the next Sync said "Up to date." |
| N11 one attachment of 300 MB | Note 9 and PC, M | Pass: upload 55.5 s, take-over 32.6 s, the app was never ended by Android. On the PC the attachment has the same SHA-256, and the PC does not upload it again |
| P1 the same steps on a PC | PC | Pass, texts and key file handling as before |

- After a take-over, opening Settings on a PC adds one missing default (`reverseProxyOobaMode`), so the next Sync uploads that one settings object. It happens once; the Sync after it says "Up to date.". On the phone, opening a character before that Sync had the same effect (cause there not checked).
- The first N5 Sync took 71.7 s, over the 60 s of the plan, with a slower test script. The prepared change (files flushed in parallel on Android) was built and compared on the same phone: 49.2 and 58.3 s with it, 57.6 and 57.1 s without. That is far from the required quarter, so it is not in the PR.
- The fix for N6 had its own review: `S3-gate2-r2.md`, `[APPROVE]`. Two limits from it: a folder that goes away in the middle of a Sync still gives the storage text, and a folder app that dies at that moment gives it once.

## Running device rows

- The folder picker starts at the top of the storage in a normal build. No allowed route of the guard reaches a folder from there: that picker has no search. A build with the Rust feature `measure` starts it inside `/sdcard/RisuSafSelftest`. Make `adbg-synth-*` folders in there, then `pick --name`, `tap`, `pick --confirm folder`. For a debug build pass `-Config '{"build":{"features":["measure"]}}'` to `build-apk.ps1`; `-MeasureFeature` is for release builds only.
- Load a made-up backup by `push` into the app's own folder under `/sdcard/Android/data` and the guard verb `file-chooser`; `import-bin.ps1` refuses a measurement build.
- A build with another signer needs `uninstall` first (MC-3874).
- On the emulator a person presses the folder picker; the guard refuses it there.
- MEGA rows: an account needs the maintainer. Link empty folders first, open the MEGA app on the phone once, and start the watcher that cuts Wi-Fi before the PC's Sync: 150 MB arrive in about 3 seconds.

## Known limits, still true

- From stage 1: a sub folder that Android cannot open looks empty, and a listing may be short. An item that the phone then cannot upload brings the question of MC-17342. A stop between the two steps of a publish leaves `tmp/<final name>`. The provider checks a name and then renames, so another app could take the name in between. A timed out call may still finish later. No folder flush: a power cut can lose the newest files. Many small images in new shards take about 0.26 s each on a Note 9.
- From stage 2b: the list in PR #3117.
