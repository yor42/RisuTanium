STATUS: NOT RUN for DV-s5h UI-save half (cannot be produced; two attempts, real hides, data survived)

# B4 result (phone 2, SM-N960N 2ac80128013f7ece, own port 6314; every guard call carries --serial 2ac80128013f7ece; adb-commands.log lines naming 29f3cde9193f7ece: 0)

My own helpers (g.ps1, shot.ps1, delayhome.ps1) were written fresh with the serial and port hard-coded; the B1 common.ps1 was not used. A copied cx.mjs from B3 had its port changed to 6314 (grep for 29f3/627x in my files: none).

## Rows
| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| DV-s5h UI-save half ("UI bulk save requested by the hide") | NOT RUN | Two real page hides (KEYCODE_HOME) were made right after a UI edit, but in no case did a bulk save move BENCH.store2PutStats (calls/units/staged stayed 0/0/0), and no commit phase note appeared. So the "frames/staged counters move" expectation could not be observed. See Observations. Data survived (all UI edits read back after force-stop and relaunch). | a1-read.txt, a2-out.txt, a2-after.txt, kn-out.txt, e5-out.txt, adb-commands.log |

## Observations (no interpretation)
- Source read: the hide path is saveOnHide.flushBeforeLeaving, which calls requestSaveNow only when there are unsaved marks (or a chat in flight/draft); the store2 loop debounce is 500 ms (globalApi debounceMs: 500). The store2 put batch (writeStore2UnitBatch, counted by store2PutStats) is reached through the commit unit uploader.
- Setup: RS APK installed (see below), pm clear of my own package, restore of c664-scene.bin through the Welcome "Restore a backup" flow (restore-out3.txt: chooser reached, import done, Home with Characters (6), the store2 archive notice appeared). Stats right after the restore: 0/0/0.
- Control UI actions with no hide, polled every 25 ms for 4-20 s: home mode pill switch (ctl-out.txt), Create character on the empty profile (ctl2-out.txt), chat message edit committed by the pencil toggle (e3-out.txt 8 s, e5-out.txt 20 s): stats stayed 0/0/0 each time. The edit text did appear on the page each time.
- Attempt 1 (hide soon after the edit): CDP edit+commit, HOME through the guard; the page's visibilitychange to hidden came 636 ms after the commit click (device clock, a1-read.txt). No poll change, stats 0/0/0 while hidden.
- Attempt 2 (different timing, main thread held 5 s after the commit so the 500 ms debounce could not run before the HOME): helper process pid 47200 sent HOME on host start 1797092375075 (host clock); page recorded vis:hidden at 1797092372809, after the spin ended at 372685 (device clock); localStorage risu-measure-import=on was set so commit notes would be recorded; ring (__risuImportPhases) stayed absent (no note ever pushed), stats 0/0/0 for 3 s after the hide (a2-out.txt).
- Durability: after each attempt, force-stop and plain `am start`, the edited chat text read back "ctl1 ctl2 TAG K3 H2" on the message (a2-after.txt), so the UI edits and the hide-time saves landed, but not through a path that moved the put-batch counters or recorded a commit note in the page process.
- Not found: why the chat edit save does not show in store2PutStats on this build (the edits landed; the counter route is not the one used, or the stats are cleared). No further UI change type was tried (a one-restore data-wide change would count as a restore, not a hide-requested save).

## Disclosures
- Install: sign-install.ps1 -Kind release with the RS APK (sha256 22CAE828F2D1840DCC23AEFF74133EB5B5DB574C2F3E1D42A75BE70B6D4452FE verified before use). First attempt: verdict=fail signature-mismatch (install1\result.json). MC-3874 rule applied (phone held only synthetic data from B3's fixture restore; logged in mc3874-evidence.txt), then -AllowClear: verdict=pass, "installed, debuggable=False", signed copy apk sha256 FCAC93617E46C92DC6C2ECB394098DC3132AB16EF9821CA3EF666234A930290B (install2\result.json, install-out2.txt).
- Forms used beyond the template short list, all on 2ac8..., own port only: shell getprop, pm list packages -3, pm clear (own package), push of the c664 fixture to the app's external files dir (not removed; pm clear removed that dir earlier and I re-pushed after relaunch), shell ls (own files dir), am start/force-stop, pidof, input keyevent KEYCODE_WAKEUP? no (not used) / KEYCODE_HOME, forward/--remove/--list tcp:6314, exec-out screencap, net-status.
- Fixture c664-scene.bin remains at /sdcard/Android/data/io.github.yor42.risutanium/files/ on the phone (not deleted).
- localStorage "risu-measure-import" = on was set in the page (measurement notes switch); it persists in the app profile. No other app state was hand-edited. Profile now: c664 fixture restored, chat of C664 N30 has edited message text " ctl1 ctl2 TAG K3 H2" (synthetic).
- One helper process spawned: pid 47200 (delayhome.ps1), pids.txt; exited (no live process).
- A Page CDP evaluation held the page main thread for 5 s once (attempt 2). A superseded first control (ctl2.js created a character on the empty profile before the restore) was wiped by pm clear.

## End state
- RS app left installed (debuggable=False), force-stopped by me earlier, then running after the last launch (pid 4025), page now in the hidden-after-relaunch? (it was visible at last read).
- forward: own tcp:6314 removed and read back (remaining lines are foreign: 2ac8...:tcp:6310 and 29f3...:tcp:6270, not mine, untouched). reverse --list: empty (reverse-end.txt).
- net-status at start, before each launch and at end: wifi_enabled=off associated=no validated=no (net-end.txt).
- Census (pm list packages -3): start 27 package lines, end 27, 0 differences (census-start.txt, census-end.txt).
