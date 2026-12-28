# #2588 handoff after stage 2b (#3107), 2026-12-28

Next is **#3097** (stage 3: the visible row, the wording, tests with a real sync app). Read this, `SIZING.md`, the last section of `PLAN-S3.md` (it overrides the text above it) and the rulings MC-17280 to MC-17282 (`Agents/mc/syncandroid.md`), MC-17320, MC-17321 (`syncsaf.md`), MC-17340 to MC-17343 (`syncsaf2.md`), MC-17360 to MC-17365 (`syncsaf3.md`). No earlier transcript is needed.

**Done:** sizing; stage 1, the folder access layer (PR #3103, #3095); stage 2a, what a phone's upload contains (PR #3108, #3096); stage 2b, how a phone reaches the folder (PR #3117, #3107). Nothing is visible to users: the row works on a phone only in a build with `VITE_RISU_MEASURE=1`.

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

**Gate 1:** rounds 1 and 2 `[REJECT]`, round 3 `[EDITORIAL]`; advisor `[PROCEED]`. **Gate 2:** round 1 `[EDITORIAL]`, passed (`S3-gate2-r1.md`), its two wording fixes are made; round 2 `[APPROVE]` for the fix of device row N6 (`S3-gate2-r2.md`).

## Device results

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

## Next: #3097

1. **Last look at the formats.** The record and the permission row are fixed from the first release that shows the row (MC-350); no release before that can write them. Look at both once more after the runs with MEGA and with Android 11 or later.
2. **The page's gate.** The row opens on a phone through the measurement switch only. #3097 replaces that condition by the real option, off by default, with one clear warning.
3. **Wording.** Many texts say "this PC" or "your PCs"; 8 languages. The warning also has to say that a sync app must keep the chosen folder up to date.
4. **Real sync app** (MC-17282, MEGA first): a folder that has only half arrived, and a delete by a PC that the sync app carries to the phone.
5. **Screen off** (MC-17365): before users see the row, a line on the progress card that says to keep the screen on and the app in front; also look at keeping the screen on during a Sync (`src/ts/android/keepScreenOn.ts`, used by a restore).
6. **Transfer apps of phone makers.** Android's documentation says that its own backup and transfer leave out the no-backup folder (`S3-android-docs.md`). Whether Samsung Smart Switch does the same is unknown. If it copies the folder, two phones could share one device tag, and that needs a maintainer question about a new tag.
7. **A test for R10** of Gate 2 (`S3-gate2-r1.md`), an idea of the reviewer, not required.
8. **Android's own folder permission page and a real memory card** were not run; see "Dropped against r1" in `PLAN-S3.md`.

## Running device rows

- The folder picker starts at the top of the storage in a normal build. No allowed route of the guard reaches a folder from there: that picker has no search. A build with the Rust feature `measure` starts it inside `/sdcard/RisuSafSelftest`. Make `adbg-synth-*` folders in there, then `pick --name`, `tap`, `pick --confirm folder`. For a debug build pass `-Config '{"build":{"features":["measure"]}}'` to `build-apk.ps1`; `-MeasureFeature` is for release builds only.
- Load a made-up backup by `push` into the app's own folder under `/sdcard/Android/data` and the guard verb `file-chooser`; `import-bin.ps1` refuses a measurement build.
- A build with another signer needs `uninstall` first (MC-3874).

## Known limits, still true

- From stage 1: a sub folder that Android cannot open looks empty, and a listing may be short. An item that the phone then cannot upload brings the question of MC-17342. A stop between the two steps of a publish leaves `tmp/<final name>`. The provider checks a name and then renames, so another app could take the name in between. A timed out call may still finish later. No folder flush: a power cut can lose the newest files. Many small images in new shards take about 0.26 s each on a Note 9.
- From stage 2b: the list in PR #3117.
