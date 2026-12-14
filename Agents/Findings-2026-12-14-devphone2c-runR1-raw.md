STATUS: COMPLETE (rows A and B ran; observations only, orchestrator judges)

# R1 result (device-tester, Note 9 phone 2, serial 2ac80128013f7ece)
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2c\R1. Guard log: R1\adb-commands.log. Helper scripts: R1\tools\*.mjs / *.js (own CDP clients; ws from repo node_modules).
Wall time about 15 min (12:44 to 12:59 device clock).

## Setup
- `net-status` (start): `wifi_enabled=off associated=no validated=no`. `reverse --list` at start: empty (no foreign reverse).
- `shell pm clear io.github.yor42.risutanium`: Success. `install -r measure-signed.apk`: Success.
- `apk-readback --expect-sha256 2a48...d6ab`: `base_apk_sha256=2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab match=yes`.
- `shell df` on the app files dir failed before the push (directory did not exist yet: "No such file or directory"). `df /sdcard` showed 100,640,980 KB available. Push of dev64.bin then succeeded (26640969 bytes), `ls -l` confirmed size.
- Launch via `am start -n io.github.yor42.risutanium/.MainActivity`; pid 4451; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_4451` printed 6318. No mock endpoint was started (rows did not need one) and no reverse was created.
- First launch showed the "no saved data" info dialog (screenshot s1.png) then the 6-step welcome wizard (s2.png). I dismissed the dialog by tap (OK), clicked "Skip setup" via a CDP DOM click (not a finger tap), landing on the home page (s3.png). Then hamburger > Settings > Backup & Files by finger taps (s4, s5, s6).

## Row A
### A1 (before import) - command `window.__risuStageBench.store2PutStats()` via CDP Runtime.evaluate (tools\a1.js)
Observed: `typeof __risuStageBench` = object; visibilityState=visible; `store2PutStats()` = {calls:0,units:0,staged:0,encodeMs:0,invokeMs:0}; `typeof __risuCommitMeter` = object; `__risuCommitMeter.last()` = {kind:"ordinary",outcome:"committed",units:6,unitBytes:21485,manifestBytes:2484,commitKeyBytes:498,totalBytes:24467,ms:179.7,overlapped:false}; `typeof __risuImportPhases` = undefined (so no phase ring was read, on any later read either).

### A2 import of dev64.bin (page visible throughout, visibilityState=visible at every sample)
Method: CDP `Page.setInterceptFileChooserDialog` + `DOM.setFileInputFiles` with /sdcard/Android/data/io.github.yor42.risutanium/files/dev64.bin (tools\chooser.mjs), DOM click of "Load Backup Locally" with userGesture. Confirms, in order, all answered YES by finger tap (screenshots s7, s8, s9):
1. "Restore from a backup? All current data will be lost." (s7.png)
2. "Continue with the restore? All current data will be lost." (s8.png)
3. After the chooser accepted the file: "The saved data in this backup, not counting images and other files, is about 18 MB. Reading it needs several times that much memory, so a phone or another small device may run out of memory and stop. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue?" (s9.png)
Note: the first chooser attempt (no confirm yet answered) opened no chooser; the click only produced confirm 1 (chooserOpened null, recorded; harmless). The chooser opened only after confirm 2 was answered YES.

Polling (every ~1.5 s, full log R1\poll1.txt) started right after the YES on confirm 3:
- t=0 to 10.6 s: stats all 0 (commitMeter.last unchanged: ordinary, units 3, totalBytes 29666).
- t=12.1 s: {calls:9,units:567,staged:9}; 13.7: {20,1260,20}; 15.2: {28,1772}; 16.7: {37,2348}; 18.2: {45,2860}; 19.9: {54,3436}; 21.4: {61,3852}; 22.9: {66,4172}; 25.8: {66,4172}; 27.3: {77,4350}; 28.8: {calls:91,units:4526,staged:91,encodeMs:75.3,invokeMs:8826.1} (last value seen before the page went away).
- t=30.4 s: evaluate error "Cannot read properties of undefined (reading 'store2PutStats')" (page mid-reload). t=32.1: stats 0/0/0/0/0, commitMeter.last null. From t=33.6 onward through t=99 s (all samples): stats {calls:0,units:0,staged:0,encodeMs:0,invokeMs:0}; commitMeter.last = {kind:"ordinary",outcome:"committed",units:6,unitBytes:40665,manifestBytes:4445,commitKeyBytes:635,totalBytes:45745,ms:107.4}. So at "right after the import completes", after 5 s and after 15 s the counters read 0/0/0 on the reloaded page; the commitMeter never showed kind bulk in any sample, during or after the import.
- Observation: the import ended in a page reload (the counters live in the page and restarted at 0). The in-import peak I could read was 91 calls / 4526 units / 91 staged, with 1.5 s sampling, so the final pre-reload value may be higher.
- After import: home screenshot s10.png shows "Characters (500)" and an info dialog about archiving characters at startup (stored separately and loaded on open; can be turned off in Settings > Advanced). Dismissed with OK (finger tap). Persona shown "Synthetic User".

### A3 one UI message edit
- The greeting message (idx -1) has no edit control (source: edit button only for idx > -1), and the character's chat had only the greeting. To get an editable message I opened "Synthetic 496" (s12.png), typed "synthetic hello one" (CDP Input.insertText into the message box, s14.png) and tapped Send (finger tap). This send is an extra commit that is not the edit. Observed after send (s15.png): an Error dialog "Synthetic 496: Chat 1 Error: error in request: ... client error (Connect): tcp connect error: Connection refused (os error 111)" (a local refusal; Wi-Fi off; nothing reached a mock because none was running). Dismissed with OK. Stats after the send: calls 0, units 0; commitMeter.last = ordinary, units 3, unitBytes 16777, totalBytes 21842, ms 123.7.
- The edit: tapped the pencil on the user message (finger tap, s17.png editor open), tapped into the editor, appended " edited" via CDP insertText (s18.png), tapped the pencil again to save. Waited 3 s. (R1\a3-after-edit.json): store2PutStats = {0,0,0,0,0}; commitMeter.last = {kind:"ordinary",outcome:"committed",units:3,unitBytes:16784,manifestBytes:4443,commitKeyBytes:715,totalBytes:21942,ms:112,overlapped:false}. s19.png shows the message reading "synthetic hello one edited". Observed: kind ordinary and counters unchanged (0), as the brief expected; commitMeter.last changed from the send commit (totalBytes 21842) to the edit commit (21942).
- App was never hidden in this run (visibilityState visible whenever read).

## Row B rtb export (no encryption)
Path: Settings > Backup & Files > "Save RisuTanium Backup (.rtb)" (finger tap, s24.png). Confirm text: "Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. To move your data to upstream RisuAI, use "Save Backup Locally" instead. A full backup includes your saved Utility and Hybrid conversations, including any file text quoted in them." Answered YES (finger tap). There was no encryption prompt; the Android Save sheet appeared at once (s25.png: folder "Downloads", proposed name `local-20261214.rtb`; the listing already showed older files including a `local-20261214.rtb` 3.82 MB 9:45 AM from an earlier run). Then:
- `adbg pick --state R1\guard-state.json --id android:id/button1` printed `match bounds=[812,1963][1043,2089]`, exit 0.
- `adbg tap --state R1\guard-state.json` exit 0.
- Progress dialog "Saving an .rtb backup" (steps Save latest changes, Add chats characters and settings, Add other app data; s26.png), later "Backup saved / Backup saved to the location you chose." (s27.png). Dismissed with OK.
- `shell ls -l /sdcard/Download/local-20261214.rtb`: `-rw-rw---- 1 root sdcard_rw 31170807 2026-12-14 12:59`. Observation: the Save sheet's proposed name matched a pre-existing file and the file now carries my export's size/time (31,170,807 B, 12:59), so the earlier 3.82 MB file of the same name appears to have been replaced, not renamed. (I did not probe a "(1)" name: the single quote/paren form was refused by the device shell parser, exit 1, no guard refusal.)
- `pull` to R1\export.rtb: 31170807 bytes pulled, local size 31170807. First 4 bytes 50 4B 03 04 ("PK"). sha256 = 351E28F1F051C072551DC51F9E081E095F4E0F8B6971F93E81FE3977D13A788C.
- Device copy removed: `shell rm /sdcard/Download/local-20261214.rtb` (exit 0).

## Cleanup / end state
- `shell rm /sdcard/Android/data/io.github.yor42.risutanium/files/dev64.bin` exit 0; follow-up `ls` says no such file.
- `forward --remove tcp:6318` exit 0. `reverse --list` at end: empty (I created none). `forward --list` shows only an entry for a different serial (29f3cde9193f7ece, tcp:6271); not mine, not touched.
- `net-status` (end): `wifi_enabled=off associated=no validated=no`.
- The app is left on the measure-feature build (sha above), on a 500-character synthetic profile with one extra user message "synthetic hello one edited" in Synthetic 496 / Chat 1, in the Backup & Files view.

## Caveats
- Taps were finger taps via `adb input tap` (allowed for the playground phone); the "Skip setup" click, the Load Backup click and text entry (Input.insertText) were CDP. File chooser by CDP intercept (MC-10710), not the system picker.
- Phone CDP did not use touch events. No screenshot of another app was taken; s25.png/s26.png show the Android Save sheet (system UI belonging to the app's own save flow).
- Rows that did not run: none. Not read: `__risuImportPhases` (undefined).

## Evidence files
s1 to s27 .png in R1 (s1 no-data dialog, s2 wizard, s3 home, s4 menu, s5 settings list, s6 Backup & Files, s7/s8/s9 restore confirms, s10 post-import home, s11 list, s12 chat, s14 typed, s15 error, s16 messages, s17 editor, s18 edited text, s19 saved edit, s20-s23 navigation, s24 rtb confirm, s25 Save sheet, s26 progress, s27 saved). poll1.txt, a3-after-edit.json, export.rtb, adb-commands.log.
