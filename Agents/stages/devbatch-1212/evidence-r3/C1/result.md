STATUS: DONE - rows #1634 S-A/S-C restore at real size ran, arms W, M, W2 each restored to Home "Characters (500)"; verdict PASS (details below)

Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C1 (all paths below are in it). Phone: Note 9 phone 1, serial 29f3cde9193f7ece, model read back SM-N960N (guard `shell getprop ro.product.model`). Ports used: 6270 (forward) only. Guard log: adb-commands.log. No lease verb was called.

## Summary
- Install: MEASURE pinned APK sha256 05DB88C8A88DB187655E895F01D56C7E4B415ED109BA38D195723CFA3048006A verified on the host before use. The installed copy is the test-keystore resigned APK; device base.apk readback via guard `shell sha256sum` = 2e6584044becfb68f3d0dae5c28f634448a49453f5c4b92aee6ad61867f3a457, equal to the host sha256 of the resigned signed.apk recorded in install2\result.json (apkSha256 2E65...A457).
- Fixture f2like.rtb (250,907,524 B, sha256 a801be234587cd8c620d250c29fbdbe2f7f926ad40d5d0ec7c560a936c0f722a) was handed to the file input through the CDP file chooser (pick.mjs, in-page File). Nothing was pushed to the phone, so there is no fixture file to remove.
- Verdict per row: PASS for each arm by the brief's rule (restore completes, 500 characters present, app pid 10369 unchanged from after relaunch to the end, renderer pid 10423 unchanged; no OOM kill or crash seen). Timing figures are soft; no conclusion on wall time.

## Install (commands and outputs)
1. `sign-install.ps1 -OutDir install -Kind release -Apk ...measure3-unsigned.apk -Serial 29f3cde9193f7ece` -> exit 1, `verdict=fail reason=signature-mismatch`, installOutput `INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version` (install-attempt1-result.json). Resign key (test keystore) cert sha256 69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf. Installed app was from an earlier run on this phone (not inspected; data assumed synthetic, phone is the playground Note 9).
2. MC-3874 applied: same script with `-AllowClear` (uninstalls via the script's own guard calls, then installs) -> `verdict=pass reason=installed, debuggable=False` (install2\result.json).
3. Extra, my own: guard `shell pm clear io.github.yor42.risutanium` (exit 0 Success) on the fresh install before first launch (unneeded, harmless).
4. App launched with `shell am start -n io.github.yor42.risutanium/.MainActivity`; first run wizard: chose English, "Skip setup" (empty profile, no characters), enabled (Settings > Accessibility page) the toggle `New Settings screen (preview)` (settoggle.mjs) so Settings shows the B1 layout "Backup & Files > Restore from a backup file"; set localStorage `risu-measure-import=on`.

## Method (same as B1 recipe)
Menu > Settings > Backup & Files > "Restore from a backup file" > YES (first confirm) > YES + CDP file chooser (pick.mjs) at the second confirm > "older backup" confirm (YES) > memory confirm (YES). Taps by CDP touch with element-at-point check. No adb input except one `input keyevent KEYCODE_WAKEUP` (see disclosures). Poller armpoll2.mjs (80 ms; stepper, dialogs, ring history appended, long tasks) and a PSS sampler were started BEFORE the first YES of every arm and ran through the reload; a PerformanceObserver (obs.js) for long tasks and the ring reset were installed before each arm. Cool gate read before each arm with guard `shell dumpsys battery` and `shell dumpsys thermalservice` (both readable): arm W battery 31.7 C, TYPE_CPU 34.2; arm M 32.2 / 33.7 (a first reading of CPU 38.0 was waited out); arm W2 32.4 / 33.8 (a first reading of 37.6 was waited out). All at or below 34.0 / 36.0.

## Per-arm data (one sample per arm; epochs from w-poll.log, m-poll.log, w2-poll.log; computed by analyze.mjs -> analysis.txt, pss.mjs)
Memory-YES epoch: W 1797126679203 (autoyes tap, dialog closed); M 1797127231084 and W2 1797127418362 (tapbtn, logged before the tap).

| Arm | Block ring note | Copy files | Load the backup | Restore other settings to Home | memory-YES to Home | PSS app (KB) min / max in restore window | PSS renderer (KB) min / max in restore window | commit note |
|---|---|---|---|---|---|---|---|---|
| W | `restore rtb blocks worker=38 main=13` (twice) | 17.6 s | 8.3 s | 2.2 s | 28.4 s | 222849 / 267973 (whole sampled period 192656 / 267973, n=23) | not sampled (sampler read the app process only; see disclosure) | `put split, 13 puts ... batch 103 calls (103 staged) 4742 units, encode 97.9 ms, invoke 6424.1 ms` |
| M (knob main) | `restore rtb blocks worker=0 main=35 reason=disabled` (twice) | 12.5 s | 6.4 s | 2.2 s | 21.9 s | 224346 / 274842 (whole 202453 / 274842, n=107) | 190484 / 372870 (whole 179113 / 1212991) | `batch 103 calls (103 staged) 4742 units, encode 76.7 ms, invoke 4793.1 ms` |
| W2 (knob removed) | `restore rtb blocks worker=38 main=13` (twice) | 11.6 s | 7.3 s | 2.0 s | 21.7 s | 241363 / 272968 (whole 203814 / 272968, n=32) | 1073744 / 1308462 (whole 213582 / 1308462) | `batch 103 calls (103 staged) 4742 units, encode 85.4 ms, invoke 5497.8 ms` |

Phase times from "first seen" epochs of the stepper "now" step (80 ms poll granularity): W Copy files 298 ms to 17935 ms after the YES, Load 17935 to 26269, Restore other settings 26269 to Home 28432; M 809 / 13259 / 19647 / 21850; W2 847 / 12452 / 19744 / 21736. The Copy files figure in W (17.6 s) and in M (12.5 s) include my phase offset: the interval is Load-first minus Copy-first; read as arithmetic from those numbers.

Ring notes verbatim (page ms in front; all from the poller's ring history, files w-ringhist.log, m-ringhist.log, w2-ringhist.log; the tail was captured for all three arms this time):
- W: 105091 `restore rtb blocks worker=38 main=13`; 125256 same; 125706 `commit: tail units start, 4754 units plus manifest 4482 B`; 133737 `tail units done, final write next`; 133741 `commit: put split, 13 puts, has 127.5 ms (max 23.1), write 791.9 ms (max 150.9), batch 103 calls (103 staged) 4742 units, encode 97.9 ms, invoke 6424.1 ms, native n/a`; 133744 `final write start, round 0`; 133771 `final write end, written`.
- M: 176238 and 538329 `restore rtb blocks worker=0 main=35 reason=disabled`; 538764 tail units start (4754 units plus manifest 4481 B); 544818 tail units done; 544822 put split (has 77.7 ms (max 15.9), write 579.6 ms (max 109.9), batch 103 calls (103 staged) 4742 units, encode 76.7 ms, invoke 4793.1 ms); 544824 final write start; 544849 final write end, written.
- W2: 161042 and 179621 `restore rtb blocks worker=38 main=13`; 180084 tail units start (manifest 4483 B); 187008 tail units done; 187012 put split (has 105.9 ms (max 30.6), write 691.8 ms (max 147.7), batch 103 calls (103 staged) 4742 units, encode 85.4 ms, invoke 5497.8 ms); 187013 final write start; 187051 final write end, written.
- The same knob change did show: M logs `worker=0 main=35 reason=disabled`, W and W2 `worker=38 main=13`.

Longest main-thread long tasks in the restore window (page ms start, duration ms; window = memory-YES to Home mapped to page time by the ring tail, plus or minus the 80 ms poll lag; files w-lt.json, m-lt.json, w2-lt.json):
- W: 2 entries in the window: [125519,187], [107435,135]. (The whole-page list has 22 entries.)
- M: 24 entries in the window; top five [538559,205] [535740,149] [536338,146] [534885,145] [533599,143].
- W2: 2 entries in the window: [179917,166], [167812,136].

Commit/restore result and post state: all three arms ended with the page reload and Home text `Characters (500)` (w/m/w2 poll logs last line `"ch":"Characters (500)"`). The "The backup was imported" and `rtbRestoreCopiedKept` texts were not seen by the poller in any arm (kept=null, done=null at every poll), as in B1.
Post-restore state once: `node q.mjs` text match `Characters (500)`; screenshot post-restore-home.png.

PIDs: app pid 10369 from the relaunch to the end (guard `pidof` after arm W, after arm M, at the end; all 10369); renderer pid 10423 in every PSS sample of M and W2 (no change).

Confirm texts seen (English): "Load this backup? All current data will be lost." then "Are you sure? All current data will be lost."; older-backup confirm "Your current data was saved at 2026. 12. 13. ..., which is later than this backup (2026. 11. 21. ...). The backup came from the device "Browser". Restoring it replaces your current data with the older backup. ..."; memory confirm "The saved data in this backup, not counting images and other files, is about 77 MB. Reading it needs several times that much memory..." (full text in poll logs). Date format in the older-backup confirm is the phone's Korean date style.

## Disclosures (deviations, incidents, forms outside the template list)
- Guard forms used beyond the template list, all on the playground-profile serial and accepted by the guard with exit 0: `shell getprop ro.product.model`, `shell dumpsys battery`, `shell dumpsys thermalservice`, `shell dumpsys meminfo [--package] io.github.yor42.risutanium`, `shell dumpsys power`, `shell pidof io.github.yor42.risutanium`, `shell am start -n .../.MainActivity`, `shell am force-stop io.github.yor42.risutanium`, `forward tcp:6270 localabstract:webview_devtools_remote_<pid>` and `forward --remove`, `forward --list`, `shell sha256sum <base.apk path>`, `shell settings get system screen_off_timeout` (600000), `shell input keyevent KEYCODE_WAKEUP`, `exec-out screencap -p` (white frame; the screen was off), `shell pm clear`. The brief's CDP policy and B1's recipe use the forward/am forms; the others are read-only.
- Screen-off incident: after the first launch the display was Dozing (state=OFF) and CDP touch calls hung (tapbtn.mjs OK hung, killed by me, PID 54748). One `KEYCODE_WAKEUP` brought it back; it stayed awake for the rest of the run (screen_off_timeout 600000).
- Setup retries before the measured arms (all superseded, nothing measured from them): (a) first Restore attempt: pick.mjs got the chooser event but `DOM.resolveNode: No node with given id found`; the Restore button stayed unresponsive afterwards, so I force-stopped and relaunched the app (relaunch.ps1: guard `am force-stop`, `am start`, forward) and its poll/ring/lt/mem files were renamed `superseded-a0-*`. No restore ran. (b) The failed first pick left a stuck in-app state; the relaunch cleared it.
- Pids: first launch app pid 7125, second launch pid 10369.
- Arm W PSS was the app process only (the old per-process `dumpsys meminfo <pkg>` first TOTAL line, file mem-w.log); I changed the sampler to `dumpsys meminfo --package <pkg>` (app plus the owned sandboxed renderer, mem2-*.log) before arm M. No renderer figure exists for arm W. I did not add a repeat arm. The renderer PSS varies widely and is large (W2 renderer 1.07-1.31 GB in the window versus 0.19-0.37 GB in M); the renderer process was not restarted between arms, so these figures are not independent per arm.
- Autoyes tap misses: in arm M autoyes reported "tapped YES older" and "tapped YES mem" but the dialogs stayed open (known miss from B1); I tapped YES again with tapbtn (older at about epoch 1797127044; the memory confirm re-tapped at 1797127231084, which is the YES epoch used for arm M). The wait before it is my tap miss.
- The timing data for W are against a YES at 1797126679203 (autoyes tap, dialog gone).
- The phone's UI language began as Korean (browser default); I selected English in the wizard.
- State left behind: new Settings screen preview toggle ON, localStorage risu-measure-import `on`, `risu-measure-rtb-block` removed (null). Profile restored from f2like.rtb (500 characters). The profile before the restores was an empty one created by the wizard (Skip setup), not an earlier synthetic library.
- Wall-time figures differ from B1 (arm W Copy files 17.6 s here versus 11.7 s there; all three arms' memory-YES to Home 21.7-28.4 s versus 27-33 s); the run order, build and starting profile differ (this phone, the main-8acea431a MEASURE build, `103 staged` commit wording), so no comparison claim is made.

## End state
- `forward --remove tcp:6270` exit 0; `forward --list` shows only the other phone's forward (2ac80128013f7ece tcp:6310, not mine, untouched). `reverse --list` empty (I created no reverses).
- net-status at start and end: `wifi_enabled=off associated=no validated=no`.
- Census at end (census-end.txt, 23 `pm list packages -3` lines): same 23 packages as at the start (vendor/preinstalled plus io.github.yor42.risutanium and io.github.yor42.tbdriver); nothing extra, nothing stranded, nothing uninstalled except the old risutanium during MC-3874.
- No fixture files were pushed, so none to remove. Own host processes: pollers/samplers all exited (stop files); PIDs in pids.txt.
- App left installed and in front on Home with 500 characters, ready for the #1740 run.

## Evidence index
install-attempt1-result.json, install2\result.json, adb-commands.log, w-poll.log, w-ringhist.log, w-lt.json, mem-w.log, m-poll.log, m-ringhist.log, m-lt.json, mem2-m.log, w2-poll.log, w2-ringhist.log, w2-lt.json, mem2-w2.log, analysis.txt, analyze.mjs, pss.mjs, post-restore-home.png, s1.png (white frame while the display was off), superseded-a0-* (attempt before the relaunch).
