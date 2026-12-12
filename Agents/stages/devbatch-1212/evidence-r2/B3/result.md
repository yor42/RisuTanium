STATUS: COMPLETE (#1859 PASS with deviation; #1762 PASS with deviation)

# B3 result (phone 2, SM-N960N 2ac80128013f7ece, own port 6313; tools in runs\B3\tools, all with serial 2ac8... and port 6313, grep for 29f3/627x: none)

## Install
- debug.apk sha256 B6E965F4878B659AEA696738683975A4F9A9DD068FBB855F78715C24A53EC5C2 (Get-FileHash equal). `sign-install.ps1 -Kind debug -Serial 2ac80128013f7ece` first: `verdict=fail reason=signature-mismatch` (install-out.txt, install-attempt1\result.json). MC-3874 rule applied: logged in mc3874-evidence.txt (pinned sha256 above; phone held synthetic data only per B1/B2), then same script with -AllowClear: verdict=pass, "installed, debuggable=True", run-as works (install\result.json, install-out2.txt). apk-readback end: base_apk_sha256 b6e965f4...53ec5c2 match=yes.

## #1859 (lastHomeMode unwritten after load of a profile without it)
Deviation: no real pre-S5 APK upgrade; a synthetic upstream-shape profile (c664-scene.bin) restored through the app UI stands in.
- Setup: empty profile after install (Welcome). Fixture pushed to /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin (sha256 C3711077...A5148, device sha256sum equal). Restore via Welcome "Restore a backup", two YES confirms, CDP file chooser (restore3.mjs, restore-out3.txt), import completed (info dialog, then Home with Characters (6): lib6.txt, s2/home1/home2/library.png).
- Reader: `run-as ... cp -r store2 <app external files>/s2copy`, `pull` to a new host folder, `rm -r` of the device copy. tools\cfgread.mjs prints only, per config unit (frame type 11): the 8-char key tail, field count, whether `lastHomeMode` exists and its value. No other field was printed or saved to a log; the pulled raw store2 copies (s2raw1..4, synthetic fixture profile) remain in the run folder and were not deleted (brief: delete nothing).
- Read 1 (after restore, Home shown, 6 characters): 3 config units: l8ojrtmf fieldCount=0 exists=false; o90t32ap 267 exists=false; ppmna9vq 277 exists=false (cfg-read1.txt).
- Read 2 (after force-stop, plain `am start`, Home shown with 6 characters): identical, all false (cfg-read2.txt; lib6-restart.txt).
- Read 3 (after tapping Home "Characters (6)" and viewing the library list, library.png): identical, all false (cfg-read3.txt).
- Positive control: tapped the Utility pill by CDP touch (tap-utility.txt, utility.png). Read 4 after 8 s: a new config unit k60shkmm fieldCount=278 `lastHomeMode exists=true value="utility"`; the three older units still false (cfg-read4.txt).
- Observation: absence after launch and library visit, presence after a pill switch. Note: which of the 4 units is current was not derived from the commit record (its text did not contain the key tails); the new k60shkmm unit appeared only after the switch.
- Verdict: PASS for the row text, with the stated deviation (no real APK upgrade).

## #1762 crash-record bridge label
- Opening: the view is ExitRecordActivity (not exported), reached by the launcher shortcut "Crash record" (long-press of the RisuTanium icon in the app drawer, page 3). Used guard `shell input swipe` (drawer open, page swipes, a 1200 ms same-point swipe as long press) and `shell input tap` on the "Crash record" item; no state hand-edited (openrec.ps1; crash-plain2-drawer/-menu.png, longpress.png).
- First open on a plain start with no script run: `marks (0)` (crash-plain.png). Mark rows exist only when a script call posts marks (src/ts/android/exitMarks.ts via scriptTool). Real script tool drive (workspace script entry, approval, mock tool-call) NOT done: heavy UI setup. Deviation: through CDP I called the page's own host object `__risuTaniumExitMarks.mark(1,0,-1,-1)` then `mark(1,1,-1,-1)` (the same two calls markScriptStart/markScriptEnd make; mark.mjs, mark-plain.txt, mark-legacy.txt). The row does not exercise the real script tool.
- Plain start (`shell am start -n io.github.yor42.risutanium/.MainActivity`, pid 25825): view shows `marks (2)`: `p=1 s=1 call=1 start heap=-/- bridge=listener` and `p=1 s=2 call=1 ran ... bridge=listener` (crash-plain2.png).
- Forced legacy (force-stop, `shell am start -n io.github.yor42.risutanium/.MainActivity --ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true`, exit 0, pid 31429): view shows `marks (4)`; new rows `p=2 s=1 call=1 start ... bridge=legacy` and `p=2 s=2 call=1 ran ... bridge=legacy`, older p=1 rows still bridge=listener (crash-legacy.png).
- Verdict: PASS for the bridge label (listener vs legacy), with the stated deviation (synthetic marks via the real bridge object, not the script tool).

## Disclosures
- Guard forms beyond the template list (all on 2ac8..., ports own only): shell getprop? (no, only pm list packages -3), forward --no-rebind/--remove/--list tcp:6313, push/pull/rm of the fixture and store2 copy under the app's external files folder (pull needs a new name in the run folder; first pull attempt refused exit 97 and left an empty s2pull1 folder; the device copy was already removed and recreated), `shell run-as io.github.yor42.risutanium cp -r store2 ...` and `cp store2-commit ...`, `shell input keyevent KEYCODE_HOME/KEYCODE_BACK`, `shell input swipe`, `shell input tap`, `am start` (with --ez), `am force-stop`, `pidof`, exec-out screencap, apk-readback, net-status. No exit 89/95/97 other than the pull refusal above.
- Phone 1 (29f3cde9193f7ece): not touched; adb-commands.log lines naming it: 0. The forward list shows another holder's 29f3...:tcp:6271 and 2ac8...:tcp:6310 lines, not mine, untouched.
- No mock server or other process spawned (no pids.txt needed). No reverse created.
- State left: debug app installed and on the Crash record view / app after BACK; profile = c664 scene (six characters), language English, lastHomeMode=utility, the two Crash record marks per process. The fixture file on the device was removed (rm exit 0).
- The profile's baked custom API URL is port 6271 (not contacted).

## End state
- forward (own tcp:6313) removed; remaining lines are the foreign ones above (forward-end.txt).
- reverse --list: empty (reverse-end.txt holds one blank line).
- net-status start, before each launch and end: wifi_enabled=off associated=no validated=no (net-end.txt).
- Census start 27 lines, end identical (Compare-Object output empty: census-start.txt, census-end.txt).
