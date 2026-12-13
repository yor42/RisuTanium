STATUS: RAN (T17 alternative, on-device manual cleanup after force-stop mid-copy). No acceptance judgment.

## Summary
Phone 1 (29f3cde9193f7ece), app MEASURE release APK (no reinstall), port 6270, Wi-Fi off start/end. Restore of assets20k.bin interrupted by force-stop ~4.5 s into the Copy-files phase; after relaunch the manual "Clean Up Unused Files" planned and deleted 7011 orphan assets; library intact afterwards. One attempt only. All scripts/screens in this folder (d*.png, s*.mjs, *.txt).

## Incidents and deviations (observations)
- An early dispatch of this run handed back a placeholder message by mistake while background work was still running; this file is the real result.
- A third confirm appeared after the two briefed confirms ("This backup holds 20027 files ... may take a long time ... needs about 0.6 GB ... 104.9 GB free ... Continue?", d6.png); I tapped YES on it (same restore, synthetic fixture).
- One net-status call failed with EPERM because my shell variable for the log path was empty (log went to C:\adb-commands.log, refused by the OS; nothing ran on the device). Re-run with the correct log: ok. adb log in adb-commands.log.
- Navigation: two of my sidebar taps hit the chat Menu popup (Continue Response/Screenshot/Post File/Auto Suggest/Modules, d8.png); I closed it by tapping Menu again; no menu item was selected. No input reached another app.
- Settings location: the cleanup row is under Settings > Backup & Files ("Clean Up Unused Files"), not a separate "Data" section.
- run-as / assets listing: no template-allowed form, skipped; no tmp-file listing recorded.

## Rows
Step 1. `localStorage.setItem('risu-measure-import','on')` over CDP; `typeof window.__risuSweepDryRun` = object (s1.mjs). Keys: run, orphans, sizeProbe.
Baseline (s2-baseline.txt, c664 library): orphans(): status done, storeKind tauri, retained 9, pins 0, listed 0, count 0, keep head/full complete, notInHead/notInAny/restorePointsOnly/pageOnly count 0. run(): assets count 0, listed 0, candidates 0, keep complete, inlays stored 0, ageRecord {state ok, ageMs 2566442, items 0, stillCandidates 0}.
Library at start: 6 characters: C664 N30, N300, N600, N600 Prose, R1, N10000 (chat C664 N300 open).

Step 2. Settings > Backup & Files > Load Backup Locally > YES (Restore from a backup? All current data will be lost.) > YES (Continue with the restore?) via ui.mjs tapt; then pick.mjs --click-text YES (third confirm above), file assets20k.bin sha256 b2306a4a74916b881bc15f3b513c0849b9bba7bf9b8c2793795272abcccb366b, 11919985 bytes, attach {size:11919985,n:1,tag:INPUT,type:file}, exit 0 (pick-out.txt).
Poll log (poll.txt, 300 ms): "Read the backup 4.0 MiB / 11.4 MiB", then "Copy files" first seen at 51.7 s, "Finish copying files 0.6 MiB / 11.4 MiB" at 52.7 s, 3.3 MiB / 11.4 MiB at 55.8 s. `adbg ... shell am force-stop io.github.yor42.risutanium` at +56.2 s (about 4.5 s into copy), exit 0.

Step 3. net-status before launch: wifi off, associated no, validated no. `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0; new pid 9868; CDP forward re-made; measure flag still on. After 60 s idle (screen d7.png: app back in the C664 N300 chat, no dialog):
- orphans() (s4-after-kill.txt): status done, listed 7011, count 7011, keep complete, notInHead 7011 (2,704,780 bytes), notInAny 0 reported? see sample: first field notInHead count 7011; samples are *.png hash names. (notInAny/restorePointsOnly counts after delete: see below; before-delete values for notInAny/restorePointsOnly were truncated in my capture.)
- run() (s5-run-counts.txt): status done, assets count 7011, listed 7011, limit 50000, keep complete, candidates 7011, inlays stored 0 / wouldDelete 0, ageRecord {state ok, ageMs 2914365, items 0, stillCandidates 0}.
Library after relaunch: same 6 characters, N300 chat renders (d7.png). Candidates > 0, so the interrupted import left 7011 files in the assets store (of 20,026 in the fixture; 11.9 MB fixture, 2.7 MB of them listed).

Step 4. Settings > Backup & Files > Clean Up Unused Files. Progress dialog "Looking for unused files. This can take a while on a large library." (d9.png), then confirm text verbatim (d10.png): "Delete 7011 unused file(s) (about 2.6 MiB)? No character, module, persona, setting or restore point uses them. Close every other tab and window of this app first. This cannot be undone." NO / YES. The dialog does not list names; count 7011 equals the dry-run candidates and the library referenced 0 assets at baseline; I tapped YES. "Deleting unused files... Still working." then after about 55 s "Deleted 7011 unused file(s)." OK (d12.png, s8-result.txt). Deleted 7011 vs candidates 7011.
After (s9-after-delete.txt): orphans() status done, listed 0, count 0, notInHead 0, notInAny 0, restorePointsOnly 0, keep head/full complete.
Library intact: sidebar shows same 6 characters; C664 N30 opened, chat "C664 N30 chat" with messages (d13.png, d14.png, DOM text "fjord reply 29 ..." and "C664 N30 Heavy 28 ...").

## End state
forward --remove tcp:6270 exit 0; reverse --list empty (exit 0); net-status end: wifi_enabled=off associated=no validated=no. Own PIDs (watch.mjs 37596, pick.mjs child 47936) had exited. App left running with measure flag set (harmless). No pm clear, no lease release, no state edits.
