# Raw device-run results: #349 phone import batch, 2026-12-07

Verbatim copies of each runner's result file (hand-back files; observations only). Screenshots are not committed (they show the phone's file picker).

---

<!-- run1 -->
# Run 1 result (349i-d1): install, DV-S13-2, DV-S13-4. Phone 2ac80128013f7ece, getprop ro.product.model = SM-N960N.
Guard prefix omitted below; every guard call exit 0 unless stated. Log: run1\adb-commands.log. Elapsed about 8 min.
Helper: run1\h.ps1 (wrappers), run1\ev.mjs (read-only CDP eval, copy of an earlier helper). Own forward 6312 only; locate-css/tap through the guard, offset x=0 y=63 (checked: innerHeight 773 x dpr 2.625 + 63 fits 2220 high screen with the nav bar).

## Step 0 install
- net-status start: wifi_enabled=off associated=no validated=no. reverse --list: empty. forward --list: one line for serial 29f3cde9193f7ece (another phone, not mine, not used).
- `install -r ...\apk\signed.apk` -> Success, exit 0. `apk-readback --expect-sha256 F174781E...618C` -> `package=io.github.yor42.risutanium base_apk_sha256=f174781e...618c match=yes`, exit 0.
- Launch `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0. OBSERVATION: install -r kept the app data, so no Welcome screen: the app opened on an existing synthetic chat "C664 R1" (screenshot s0-launch.png), not Home. Deviation from step 0 ("reach Home"): I did not navigate to Home; the open-with tests ran with that chat in front. Status DONE (with this deviation).
- CDP: pidof 24702, `forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_24702` exit 0; page url http://tauri.localhost/.

## DV-S13-2 (open-with .rtb) status DONE
- Pushed c349imp-F1s.rtb (4671978 B) and c349imp-B.bin (4389173 B), MEDIA_SCANNER_SCAN_FILE broadcasts. Quoting note: `content query ... --where "_display_name=\"<name>\""` as one shell string worked; two earlier forms failed with SQL syntax errors (nothing else changed). _id: F1s.rtb 6073, B.bin 6074, mime_type application/octet-stream both.
- VIEW `am start -a android.intent.action.VIEW -d content://media/external/file/6073 -t application/octet-stream --grant-read-uri-permission -n io.github.yor42.risutanium/.MainActivity` exit 0; output "Warning: Activity not started, intent has been delivered to currently running top-most instance."
- Observed confirm (v1-a.png): title "Confirm", text "Restore c349imp-F1s.rtb? All current data will be replaced.", buttons NO / YES.
- Leg NO: locate-css `button` text `NO` -> bounds=[49,1937][532,2052], tap exit 0. After: page text still the C664 R1 chat (v1-b-afterNO.png), no dialog buttons NO/YES left (count 0 read after the 2nd decline).
- Second open-with after the decline, file 6074 (c349imp-B.bin): confirm shown again, text "Restore c349imp-B.bin? All current data will be replaced." with NO/YES (v1-c-B.png). Declined with NO; buttons count 0 afterwards.
- Leg YES: VIEW 6073 again, same confirm text "Restore c349imp-F1s.rtb? All current data will be replaced."; locate `button` text `YES` bounds=[553,1937][1036,2052], tap exit 0. Page text did not change for 49 s; screenshot v1-d-yes.png shows a second confirm: "Your current data was saved at 12/7/2026, 9:04:07 PM, which is later than this backup (11/21/2026, 12:22:11 AM). The backup came from the device "Browser". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" (NO/YES). Accepted with YES (same locate/tap).
- Progress read via CDP body text: 1 s "Restoring a backup ... Check contents / Copy files / Load the backup ... 0.7 MiB / 3.8 MiB", 2 s "3.5 MiB / 3.8 MiB", 4 s "Load the backup", 10 s "Restore other settings", 11 s "Loading... Loading RisuTanium...", 12 s page reloaded to the landing/Home text. Total about 12 s.
- After reload (v1-e-after.png): Home with "Characters (19)", Continue-your-story list starting "Synthetic 3 16 days ago", "Synthetic Group 0", "Synthetic 18" ...; localStorage risutanium.grid.sort = "name", risuChatShell.enabled = "0".

## DV-S13-4 (extension vs content) status DONE
- F7: pushed c349imp-backup.bin (F1 bytes, 4671978 B) _id 6075; VIEW as above. Confirm: "Restore c349imp-backup.bin? All current data will be replaced." (v2-a-bin.png). YES; then older-backup confirm: "Your current data was saved at 12/7/2026, 9:43:49 PM, which is later than this backup (11/21/2026, 12:22:11 AM). The backup came from the device "Browser". Restoring it ... Continue?" (v2-b-older.png); YES. Progress "Restoring a backup" ... 8 s "Loading... Loading RisuTanium...", 9 s reloaded. Result: Home, 19 characters, "Continue your story" starts "Synthetic 3 16 days ago", "Synthetic Group 0" (same as the F1 result); risutanium.grid.sort = "name". No separate post-restore notice text was seen in the body text (v2-c-after.png not opened by me). Observed: F1-profile markers present.
- F8: pushed c349imp-backup.rtb (B.bin bytes, 4389173 B) _id 6076; VIEW. Confirm: "Restore c349imp-backup.rtb? All current data will be replaced." (v3-a-rtbname.png). YES: NO older-backup confirm appeared this time (the screen went directly to "Restoring a backup"; v3-b.png). After the restore a notice appeared (v3-c-after.png), text: "To keep memory use low, this app now stores each character's full data separately at startup and loads it only when you open that character. Nothing is deleted, and your characters look and work as before. You can turn this off in Settings > Backup & Files > Archive characters and modules at startup. Turning it off archives nothing new, and characters that are already archived still open normally." with OK; dismissed with OK (locate button text OK, tap exit 0; v3-d-dismissed.png).
- How the profile was checked: Home text and localStorage keys (risutanium.grid.sort, risuChatShell.enabled, risuChatShell.chatSort, risutanium.character.last chaId only). After F8: Home "Characters (19)", "Continue your story" list starts "Synthetic Group 0 Nov 15, 2023, Synthetic 18, Synthetic 17" (the "Synthetic 3 16 days ago" entry that was first after F1 is absent). OBSERVATION that differs from the expectation in the brief: localStorage risutanium.grid.sort still read "name" after the B.bin-bytes restore (the F1 ui-pref marker was NOT absent; risuChatShell.chatSort "recent", risutanium.character.last chaId cc67d933-2c9e-4e8e-81be-b34f1d6ccbda). I did not check whether those localStorage keys are part of any backup; only report they were present.

## Cleanup
- `forward --remove tcp:6312` exit 0. No reverse was created. Final `reverse --list` empty; `forward --list` shows only the other phone's line (29f3cde9193f7ece tcp:6271 ... webview_devtools_remote_22250), not mine.
- rm -f exit 0 and `ls` exit 1 "No such file or directory" for each of /sdcard/Download/c349imp-F1s.rtb, c349imp-B.bin, c349imp-backup.bin, c349imp-backup.rtb.
- final net-status: wifi_enabled=off associated=no validated=no.
- Final app state: app installed (test-signed APK of origin/main), last restored profile = the B.bin-bytes profile (via c349imp-backup.rtb), Home shown, 19 characters.

## Rows
Ran: install, DV-S13-2 (both legs), DV-S13-4 (F7 and F8). NOT RUN: none. Incidents: none (no refusals, no input in another app). Deviation: no Welcome/Home reached at start (existing data retained on install -r).

---

<!-- run2 -->
STATUS: DONE (DV-7 and DV-8 intent approximations ran; true SEND_MULTIPLE NOT RUN)

# Run 2 result (dispatch 349i-dev2), phone 2ac80128013f7ece (SM-N960N)

## Summary
- Start: model SM-N960N; net-status `wifi_enabled=off associated=no validated=no`; `reverse --list` empty; apk-readback `base_apk_sha256=f174781e...618c match=yes`; app already running (pid 24702); forward tcp:6312 made by me.
- Baseline: "Characters (19)" (base-home.png). `shell wm density` was run once read-only by mistake (output `Physical density: 420`, not changed; not an allowed form but accepted by the guard).
- WebView offset: the `offset` verb only records values I give. I recorded `--x 0 --y 63` (status bar height measured from the screenshot: header starts at y=63, OK button bounds [630,1937] in screenshot = locate bounds 1874 + 63). All taps used locate-css then tap (exit 0). One locate-css (selector mismatch, 0 matches) failed twice (exit 2 style message), the following tap exit 99, no input sent; a later successful locate cleared it.
- Fixtures (make.mjs, synthetic): c349imp-card.png (v2 card named c471-png), c349imp-card.json (card), c349imp-photo.png (69 bytes plain image), c349imp-B.bin (4389173 bytes). Media _ids 6077, 6078, 6079, 6074 (name-matched with `--where _display_name=\"...\"`; unescaped quotes first failed with SQL error, same call corrected).
- Notices were read over CDP (read-only Runtime.evaluate, 150 ms poll, text of fixed/absolute high-z elements) into `notices-*.txt` files in this folder (timestamps UTC).
- Not run: true multi-file SEND_MULTIPLE share. SEND_MULTIPLE not built (no adb route).

## DV-7 A: card.png then photo.png (VIEW, second VIEW sent 3 s after first, summary still up)
Commands: `shell am start -a android.intent.action.VIEW -d content://media/external/file/6077 -t image/png --grant-read-uri-permission -n io.github.yor42.risutanium/.MainActivity` (exit 0, "delivered to currently running top-most instance"); then same with 6079.
Observation (notices-7A.txt, notices-7A-after-ok.txt, screenshots 7A-1-afterCard.png, 7A-2-afterPhoto.png, 7A-3-afterOK.png, 7A-4-photoNotice.png):
- Card: `Read file / Importing files / c349imp-card.png / ... Check contents` then `Imported 1 item / Importing files / c349imp-card.png / Imported 1 item / Imported Character / Undo import / OK`.
- While that summary stayed up the photo VIEW produced no visible change (screenshot after photo VIEW identical to the card summary).
- After tapping OK on the card summary: `Read file / Importing files / c349imp-photo.png ...` then `Couldn't import c349imp-photo.png ... Your data wasn't changed. This is not a character card file. / OK`. So the photo ran as a separate second batch after the first was dismissed; it was not named inside the card's summary.
- Dismissed with OK.
Status: DONE.

## DV-7 B: photo.png then card.json (0.4 s apart)
Observation (notices-7B.txt, notices-7B-after-ok.txt, 7B-1-after.png, 7B-2-afterOK.png):
- `Couldn't import c349imp-photo.png ... Your data wasn't changed. This is not a character card file. / OK` shown first; card.json VIEW queued with no visible change.
- After OK: `Imported 1 item / Importing files / c349imp-card.json / Imported 1 item / Imported Character / Undo import / OK`. Dismissed with OK.
- Character count after both: "Characters (21)" (19 -> 21; 7-final-home.png). The two names (c471-png, and the json card name) were not visible in the first-page page text (search for the strings "c471" in body text returned 0; list shows only recent items) so names were not read; the count rose by 2.
Status: DONE.

## DV-8 A: B.bin then photo.png (0.4 s apart), count before 21
Observation (notices-8A.txt, 8A-1-after.png, 8A-2-afterOK.png, 8A-3-confirmAgain.png, 8A-4-afterNO.png):
- t=21:53:15: `Confirm / Restore c349imp-B.bin? All current data will be replaced. / NO / YES`.
- 0.64 s later (after the photo VIEW): `Error / Something is still running (a chat reply, an import or export, an image or asset being added, a clean-up, or a plugin request), so the backup was not loaded. Wait for it to finish or stop it, then try again. Reloading the page also ends all work. / OK`.
- After OK on that error (selector `#c20-live-body > button.pattern-button`): the confirm `Restore c349imp-B.bin? ...` came back. I tapped NO (`#c20-held-body button:first-child`, tap exit 0); the confirm closed. No photo notice appeared at any point in this order (no "not a card" text seen in notices-8A*.txt).
- Count after: "Characters (21)".
Status: DONE. Note: the wording "the photo is not a card" was NOT observed in this order; the .bin was not restored (confirm declined; one error "backup was not loaded").

## DV-8 B: photo.png then B.bin (0.4 s apart)
Observation (notices-8B.txt, notices-8B-after-ok.txt, 8B-1..4 png):
- First `Couldn't import c349imp-photo.png ... This is not a character card file. / OK`; .bin VIEW queued with no visible change.
- After OK: `Confirm / Restore c349imp-B.bin? All current data will be replaced. / NO / YES`.
- No "not alone" or refusal wording appeared; a restore confirm was shown for the .bin. I declined it (NO). Nothing restored. First NO attempt failed (selector `#c20-held-body` no longer matched; dialog id was `#c23-held-body`; locate failed, tap exit 99, no input) and I had already removed the forward and the files at that point, so the confirm stayed up while I re-forwarded (6312 re-created) and declined it with `#c23-held-body button:first-child` (tap exit 0). Count after: "Characters (21)".
Status: DONE.

## Literal-wording coverage
- True multi-file SEND_MULTIPLE share: NOT RUN.
- Observed: batches from separate VIEW intents queue and run one at a time; a photo is reported separately as "not a character card file"; a .bin queued behind a photo is offered a restore confirm (no "not alone" refusal text seen); a .bin first followed by a photo while the confirm was up produced the "Something is still running ... backup was not loaded" error, then the confirm again.

## Cleanup
- Removed by exact name `shell rm -f /sdcard/Download/c349imp-{card.png,card.json,photo.png,B.bin}` (exit 0 each), `shell ls` each then returned "No such file or directory" (exit 1, expected).
- `forward --remove tcp:6312` (exit 0, done twice; the second forward was created for the NO tap). Final `reverse --list`: empty. Final `forward --list`: one line for serial 29f3cde9193f7ece tcp:6271 (not mine, another phone, not touched). Final net-status `wifi_enabled=off associated=no validated=no`.
- Imported synthetic cards (2) remain in the phone profile (count 21; start 19); Undo import not used.
- Helper files in this folder: a.ps1, poll.mjs, ev.mjs, state.json, fx\ (fixtures), adb-commands.log.

---

<!-- run3 -->
STATUS: PARTIAL - stopped at PICK-LOCK in step 0 (fixture restore). Rows M2, M4, M5, M6 label capture: NOT RUN. Clipboard read: NOT RUN. Paste half: NOT RUN-no-route.

## Summary
Run 3 (349i-dev3), Note 9 phone 2 (2ac80128013f7ece). Window 2026-12-07 21:57 to 22:01 (+09:00). The fixture could not be loaded, so no Copy-as-card label was observed. The phone is clean: file removed, forward removed, Wi-Fi off, app in front on Backup & Files.

## Evidence (observations)
- `shell getprop ro.product.model` -> SM-N960N, exit 0. net-status (start): `wifi_enabled=off associated=no validated=no`. `reverse --list` at start: empty (no reverses).
- `apk-readback --expect-sha256 F174...618C` -> `package=io.github.yor42.risutanium base_apk_sha256=f174781e...618c match=yes`, exit 0.
- `shell df /sdcard` -> 100694144 KB available. `push c68-fixture.bin /sdcard/Download/c349imp-c68.bin` -> 41161146 bytes pushed, exit 0; `ls` showed the file.
- App was already running (am start: "intent has been delivered to currently running top-most instance"), pid 24702. `forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_24702` exit 0. `forward --list` also showed another serial (29f3cde9193f7ece, tcp:6271): not mine, not used.
- `offset --x 0 --y 64` (calibrated from the Menu button: css 16,12 w44 at DPR 2.625). locate-css + tap: `header button[aria-label="Menu"]` -> drawer with Home/Character/Playground/Settings (s1-menu.png). `button` text `Settings` -> Settings list (s2-settings.png). `button` text `Backup & Files` -> page with "Restore from a backup file" (label of the "load backup" route; s3-backup.png).
- file-chooser attempt 1 (`--selector button --text "Restore from a backup file" --file /sdcard/Download/c349imp-c68.bin --timeout-s 20`): exit 7 `the chooser did not open (no Page.fileChooserOpened)`. Screen (s4-after-chooser.png) showed Confirm dialog, exact text: "Load this backup? All current data will be lost." buttons NO / YES.
- file-chooser attempt 2 (same verb, `--text YES`, timeout 25): exit 7, same message. Screen (s5-after-yes.png) showed second Confirm, exact text: "Are you sure? All current data will be lost." buttons NO / YES. (Two counted failures: the verb's cap is now reached for state.json; I did not use a fresh state to get around it.)
- Normal locate-css + tap on `button` text `YES` (exit 0 / 0): the Android system file picker "Downloads" opened (s6-after-yes2.png). The screenshot lists other Downloads file names (screen content, not logged by me); the c349imp-c68.bin entry was not among the visible rows.
- `pick --name c349imp-c68.bin` -> `no-match`, exit 3. This is the first no-match = PICK-LOCK. Run stopped per common.md.
- `input keyevent KEYCODE_BACK` (once) exit 0; s7-after-back.png shows the app on Backup & Files, no dialog, no picker.
- Note: `ls -l` of the pushed file showed mtime 2026-11-18 16:34 (push keeps source mtime), size 41161146. The picker did not list it among the first visible rows (date-ordered view in the picker is unconfirmed; not investigated).

## Cleanup
- `rm -f /sdcard/Download/c349imp-c68.bin` exit 0; `ls` afterwards: No such file (exit 1).
- `forward --remove tcp:6312` exit 0; `reverse --list` empty; `forward --list` empty (exit 0).
- Final net-status: `wifi_enabled=off associated=no validated=no`.
- Backup restore never ran: app data unchanged by this run (still the earlier synthetic profile, 21 characters on the home screen).

## Rows
- Step 0 (restore fixture): INCIDENT-free but BLOCKED at PICK-LOCK (see above). Confirm texts recorded.
- Step 1 M2 / M4 / M5 / M6 label capture: NOT RUN (no fixture).
- Step 2 clipboard read: NOT RUN (no fixture).
- Step 3 paste half: NOT RUN-no-route.
- Step 4 cleanup: DONE.

## Open items for the orchestrator
- The restore flow has two confirms before the chooser, so `file-chooser` pointed at the Restore button or at the first YES fails (the chooser only opens after the second YES); the verb's tap would have to land on the second confirm's YES with selector `button` text `YES` while that dialog is up. I did that only for the first YES (wrong dialog). A rerun needs a fresh --state (cap) and: tap Restore (normal tap), tap first YES (normal tap), then file-chooser with `--text YES` on the second dialog.
- Cap/lock state: PICK-LOCK is recorded in run3\state.json and the log.

---

<!-- run3b -->
# Run 3b result (dispatch 349i-dev31): #274 copy as card labels. Serial 2ac80128013f7ece (SM-N960N)

Overall: BLOCKED at step 0 (fixture load). Rows M2/M4/M5/M6 and clipboard read NOT RUN. Fresh state file run3b\state.json. Log run3b\adb-commands.log.

## Step 0
- net-status start: `wifi_enabled=off associated=no validated=no` (exit 0). getprop model: SM-N960N. `reverse --list`: empty.
- `apk-readback --expect-sha256 F174...618C`: `base_apk_sha256=f174781e...618c match=yes` exit 0.
- `shell df /sdcard`: 100854332 KB available.
- `push c68-fixture.bin /sdcard/Download/c349imp-c68.bin`: 41161146 bytes, exit 0. net-status before launch: off/no.
- `am start -n io.github.yor42.risutanium/.MainActivity`: "intent has been delivered to currently running top-most instance"; pid 24702.
- `forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_24702` exit 0; `offset --x 0 --y 64` exit 0.
- App was already on Backup & Files (s0-start.png). Tap-css `button` text "Restore from a backup file" (exit 0/0), screenshot t1-confirm1.png (confirm 1; text per run3: "Load this backup? All current data will be lost.", not re-read). Tap-css `button` text YES (exit 0/0). t2-confirm2.png: Confirm, exact text "Are you sure? All current data will be lost." NO / YES.
- `file-chooser --selector button --text YES --file /sdcard/Download/c349imp-c68.bin --timeout-s 25 --port 6312`: exit 7, message: "file-chooser: read-back rejected by the page (NotReadableError: The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.)". (The chooser opened this time; the failure is the page's read-back of the file.)
- Screen after (t3-after.png): Error dialog, exact text "The file could not be read. Nothing was imported." button OK. I tapped OK (locate-css + tap, exit 0/0). App data unchanged (restore did not run).
- Stopped per stop-at-first-unexpected-state. Status: INCIDENT-free, BLOCKED.
- Observation only: the page cannot read /sdcard/Download/c349imp-c68.bin (NotReadableError); the same verb's size/permission check on the device side passed (no exit 4). Cause not investigated; no workaround tried.

## Rows
- Step 1 (M2, M4, M5, M6 labels): NOT RUN.
- Step 2 (clipboard read): NOT RUN.
- Step 3 (paste half): NOT RUN-no-route.
- Step 4 cleanup: DONE.

## Cleanup
- `shell rm -f /sdcard/Download/c349imp-c68.bin` exit 0; `ls` afterwards: "No such file or directory" exit 1.
- `forward --remove tcp:6312` exit 0. `reverse --list`: empty. `forward --list`: one line for another serial 29f3cde9193f7ece tcp:6271 (not mine, untouched); none for mine.
- Final net-status: `wifi_enabled=off associated=no validated=no`.
- Screenshots: s0-start, t1-confirm1, t2-confirm2, t3-after (.png). Lease not touched.

---

<!-- run3c -->
STATUS: PARTIAL (restore done; Copy-as-card action not offered in the app UI; rows M2/M4/M5/M6 NOT RUN)

## Summary
Fixture restored; chat of "C68 Card" opened; the per-message "More actions" menu (legacy Chat.svelte popup) lists only "Remove", "Branch", "Disable Message", "Cut Messages for AI". No "Copy as card" item or `.button-icon-copy-card` element exists (count 0). Per source, Chat.svelte copyAsCardShown() requires DBState.db.useChatCopy truthy plus ClipboardItem (typeof ClipboardItem = function, navigator.clipboard.write = function were observed). So useChatCopy is probably off in the fixture profile (not verified; reading the setting was not done). Stopped at the unexpected state, cleaned up. Enabling the setting is a settings change the brief does not authorize.

## Steps (all through adbg; log adb-commands.log)
- model SM-N960N; net-status wifi_enabled=off associated=no; reverse --list empty; df ok.
- push fixture to /sdcard/Android/data/io.github.yor42.risutanium/files/c349imp-c68.bin, exit 0, sha256 21fe9e23...19e9 equals manifest.
- apk-readback match=yes.
- app already running pid 24702; forward tcp:6312 ok.
- tapped "Restore from a backup file"; confirm 1 tapped YES (text not captured by me; brief quotes "Load this backup? All current data will be lost."); confirm 2 observed text: "Are you sure? All current data will be lost." (NO/YES; screenshot r-confirm2.png, taken at that state).
- file-chooser --selector button --text YES --file <above>: "file-chooser ok name=c349imp-c68.bin size=41161146 head=65536 mode=selectSingle", exit 0.
- After reload: "Characters (1)", C68 Card; an info dialog about archiving characters at startup appeared (r-after-restore.png), dismissed with OK. One locate-css failure (exit 6, text mismatch, then centre covered by that dialog) set an input lock that a later successful locate cleared; no input went elsewhere.
- Opened C68 Card chat; messages M6..M2 and M1 present. Tagged one "More actions" button with a data-c349 attribute via Runtime.evaluate (page DOM attribute only) to make it uniquely locatable; tapped it; menu in m2-menu.png.

## Rows
- Step 1 labels M2, M4, M5, M6: NOT RUN (no Copy-as-card action available).
- Step 2 clipboard evidence: NOT RUN (no copy performed).
- Step 3 paste half: NOT RUN-no-route.
- Step 4 cleanup: DONE. File removed (ls: No such file), forward 6312 removed, reverse --list and forward --list empty, final net-status wifi_enabled=off associated=no.

## Open
The More-actions popup is still open on the phone, and the app holds the restored synthetic C68 profile. Next run needs useChatCopy enabled (Settings chat copy button toggle, with a decision on who sets it) before Copy-as-card exists.

---

<!-- run3d -->
STATUS: DONE for the copy-as-card label rows M2, M4, M5, M6; clipboard read NOT RUN (permission denied); paste half NOT RUN-no-route.

## Summary
Setting "Use Chat Message Copy" was OFF (checked=false) and was turned ON by one tap (authorised this run). The message "More actions" popup then offered "Copy as card" (class button-icon-copy-card). Copy as card was used on M2, M4, M5, M6 with a 150 ms CDP poll. Observations only. Run time about 8 minutes (22:09-22:17 local).

## Common
- model SM-N960N; net-status start wifi_enabled=off associated=no validated=no; reverse --list empty at start; apk-readback match=yes (base_apk_sha256=f174781e...618c); app pid 24702; forward tcp:6312 own; no push/restore (profile from run 3c).
- WebView offset recorded as x=0 y=62 (derived from the screenshot: a tapped button's centre was 62 px lower than the CSS-computed centre at offset 0; the earlier tap at offset 0 did not open the menu). All taps were locate-css then tap through the guard. Tags were data-c349 attributes on page DOM only (page state, not stored data).
- KEYCODE_BACK once (closed the More-actions popup left open by run 3c; popup gone, app in front).
- Exit codes: all guard calls exit 0 except these non-zero ones, no input went elsewhere: locate-css exit 6 x2 ("2 matching elements", "another element covers its centre"), tap exit 99 x3 (no locate / locate older than 5 s / locate already used).
- Polling script poll.mjs (Runtime.evaluate every 150 ms, logs changes of leaf text starting Copied / Copy failed / Copying / Copy as card); logs poll-M2.txt, poll-M4.txt, poll-M5.txt, poll-M6.txt in this folder. Times UTC.

## Setting row
Navigation: sidebar button -> left rail "Settings" (gear) -> "Display & reading" page -> section "Chat display" -> checkbox label "Use Chat Message Copy".
- Before: checked=false (uc-before.png was taken after scrolling, before the tap; DOM read `input.checked` = false).
- Tap on the label (locate-css bounds [42,1167][616,1236]); after: `input.checked` = true (uc-after.png shows "Use Chat Message Copy" ticked). No other setting changed. Left ON on the phone (the synthetic profile keeps it).
- Then settings header arrow back twice to the chat.

## Message menu DOM text (before/after)
- Before enabling (run 3c): "Remove | Branch | Disable Message | Cut Messages for AI". After enabling: "Copy | Remove | Branch | Disable Message | Cut Messages for AI | Copy as card" (screenshots M2 via m-menu.png, M4-menu.png, M5-menu.png, M6-menu.png). M6's menu shows "Branch" greyed.

## Rows: Copy as card, label at 150 ms poll
Command per row: locate-css --selector .button-icon-copy-card, tap (exit 0), screenshot after the tap.
- M2 (inlay 10 MiB): poll-M2.txt: 13:15:26.981 "Copy as card"; 13:15:28.967 ""; 13:15:29.467 "Copied"; 13:15:32.578 "". Label seen: "Copied" (about 3.1 s). Screenshot M2-after.png. Status DONE.
- M4 (asset 9 MiB): 13:16:20.390 "Copy as card"; 13:16:21.931 ""; 13:16:22.689 "Copied"; 13:16:25.683 "". Label: "Copied" (about 3.0 s). Screenshot M4-after.png. DONE.
- M5 (two small): 13:16:46.070 "Copy as card"; 13:16:47.624 ""; 13:16:48.074 "Copied"; 13:16:51.037 "". Label: "Copied" (about 3.0 s). Screenshot M5-after.png. DONE.
- M6 (text only, context): 13:17:12.282 "Copy as card"; 13:17:13.860 ""; 13:17:13.982 "Copied"; 13:17:16.958 "". Label: "Copied". Screenshot M6-after.png. DONE.
- "Copied (simple card)", "Copied as text", "Copy failed" were not seen in any poll.
Note: the poll shows the sequence "Copy as card" (menu item) then "" then "Copied"; the 150 ms poll between 13:15:28.967 and 29.467 saw no status text for about 0.5 s.
Which message each popup belonged to was read from the screenshot (popup anchored at that message's header; M2 and M4/M5 screenshots show the message text under the header), not from a DOM link.

## Step 2: clipboard evidence
- M2 only, right after copy: `navigator.clipboard.read()` over CDP Runtime.evaluate with userGesture:true returned "ERR NotAllowedError: Failed to execute 'read' on 'Clipboard': Read permission denied." Not retried for M4/M5/M6 (same page, same permission). NOT RUN (error text above). M1 and M3 not exercised this run (not asked).

## Step 3: paste half
NOT RUN-no-route (no app that keeps data: images was opened; no other app touched).

## Step 4: cleanup
- forward --remove tcp:6312 exit 0. No reverse created; reverse --list empty. forward --list shows one line not created by me: `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_28930` (a different serial; not used, not touched). No files pushed, none to remove.
- Final net-status: wifi_enabled=off associated=no validated=no.
- Left on the phone: app in chat of "C68 Card"; setting "Use Chat Message Copy" ON; clipboard holds the M6 copy.
- Files in this folder: adb-commands.log, state.json, a.ps1, open.ps1, copy.ps1, poll.mjs, ev.mjs, start.txt, poll-*.txt, screenshots s0..s4, uc-before, uc-after, m-menu, M2-after, M4/M5/M6 -menu and -after PNGs.

---

<!-- run4 -->
STATUS: PARTIAL - the restore ran to completion uninterrupted; the force-stop during the asset copy was NOT done (window missed). Steps 2, 3, 4 (kill, relaunch, resume re-run) NOT RUN.

## Summary
Run 4 (349i-dev4), Note 9 phone 2 (2ac80128013f7ece), 2026-12-07 22:18 to 22:27 (+09:00). I did not see the copy phase before it ended, so no force-stop happened and no "copied assets kept/skipped" notice was observed. Phone cleaned up.

## Evidence (observations)
Step 0
- getprop ro.product.model -> SM-N960N (exit 0). net-status start: wifi_enabled=off associated=no validated=no. reverse --list: empty. forward --list: empty at start (at the end it shows one entry of another serial, 29f3cde9193f7ece tcp:6271, not mine, not used).
- apk-readback --expect-sha256 F174...618C -> match=yes (exit 0).
- shell df /sdcard -> 100774540 KB available.
- push F2.rtb to /sdcard/Android/data/io.github.yor42.risutanium/files/c349imp-F2.rtb: exit 0, 250907524 bytes in 11.1 s. Device sha256 = a801be234587cd8c620d250c29fbdbe2f7f926ad40d5d0ec7c560a936c0f722a; host (node crypto) = identical.
- App already running (pid 24702); forward tcp:6312 -> webview_devtools_remote_24702 exit 0.
- OLD profile marker (page read): the character rail had 1 character, "C68 Card" (one chat "C68 chat"; messages "M6 text only", "M5 two small", "M4 asset 9 MiB", "M3 inlay 18 MiB", "M2 inlay 10 MiB", "Hello."). Only 1 name exists, not 3. Screens: 0-start.png, 1-sidebar.png, 1-menu2.png.
- Some locate-css selectors matched 2 elements (exit 6; Menu, Sidebar), then a narrower selector (with .h-8 / .h-11) matched. Those failed locates were followed by successful locates before any tap.

Step 1 (restore flow, exact UI text)
- Settings > "Backup & Files" > "Restore from a backup file" (plain locate-css + tap). Confirm 1: "Load this backup? All current data will be lost." (plain YES tap). Confirm 2: "Are you sure? All current data will be lost." The first file-chooser call exited 2 ("needs a recorded screen offset in --state"); after `offset --x 0 --y 64` into the same fresh state, file-chooser --selector button --text YES --file <path> --timeout-s 20 -> "file-chooser ok name=c349imp-F2.rtb size=250907524 head=65536 mode=selectSingle", exit 0 (epoch ms 1796649691548).
- A third confirm appeared (not in the brief): "Your current data was saved at 12/7/2026, 10:14:24 PM, which is later than this backup (11/21/2026, 8:37:59 AM). The backup came from the device "Browser". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" NO/YES. I tapped YES (plain), epoch ~1796649787921.
- A fourth (memory) confirm: "The saved data in this backup, not counting images and other files, is about 77 MB. Reading it needs several times that much memory, ..." I tapped YES (plain) at epoch 1796649832765.
- poll.log (80 ms CDP poll, run4\poll.log): my regex only matched the dialog texts above and the empty state; it never matched the progress dialog. The progress dialog's wording differs from the code strings I searched: title "Restoring a backup", steps "Copy files" / "Load the backup" / "Restore other settings", a 5-segment bar, "Still working. Large files can take a while.", "This step can't be stopped midway". "Restoring the backup... (N%)" was not seen in the page text.
- Screenshot 6-copy.png at 22:24:47 (epoch ~1796649887, 54 s after the memory YES): "Copy files" already ticked, "Load the backup" active, bar 4 of 5 segments filled. So the copy phase was over by then; I had polled for the wrong text and did not catch it. The window for step 2 (force-stop during "Copy files", >= 20 s after start) was missed. I did NOT force-stop (the active step was "Load the backup" - "This step can't be stopped midway", not the asset copy).
- Restore finished by ~22:26:30 (page back at home, text "Version 0.1.0-up2026.10.295"). Screenshot 7-after.png: home shows "Characters (500)", "Continue your story": Synthetic 3, Synthetic 499, Synthetic 498, Synthetic 497, Synthetic 496. DOM count of rail/character cards read = 23 (page-section cards, not the library count). No "Some images or chat media ..." notice appeared in the poll or the final page text (the restore was not interrupted).

## Rows
- Step 0: DONE.
- Step 1: DONE up to the restore start; restore ran uninterrupted to completion.
- Step 2 (force-stop during asset copy, assets-dir listing): NOT RUN (window missed; assets dir not listed).
- Step 3 (relaunch after kill, old profile opens): NOT RUN.
- Step 4 (re-run, skip hash-named assets, "kept/skipped" notice): NOT RUN. The profile is now the new one (500 characters), so a rerun of the kill would need the old profile restored first (assets are already on the device, so the copy phase would be much shorter than 55 s).
- Step 5 cleanup: DONE.

## Cleanup
- shell rm -f <file> exit 0; ls of the exact path exit 1 "No such file or directory".
- forward --remove tcp:6312 exit 0. reverse --list empty. forward --list: only the other serial's entry (29f3cde9193f7ece tcp:6271). My poll process killed. net-status at end: wifi_enabled=off associated=no validated=no.

## Open items for the orchestrator
- A future kill run must poll the stepper text ("Copy files" active, step list in the "Restoring a backup" dialog), not "Restoring the backup... (N%)"; the copy ended about 20-50 s after the memory confirm, so the kill should be triggered by the stepper text plus >= 10 s, with the force-stop command ready in the same call.
- Device state changed: the phone now holds the F2 profile (500 characters) instead of the C68 profile.

---

<!-- run4b -->
STATUS: DONE (all steps ran; observations only, no judgement)

## Summary
Run 4b, Note 9 phone 2 (2ac80128013f7ece, SM-N960N), 2026-12-07 22:27 to 22:36 (+09:00). The F2 restore was force-stopped during the "Copy files" step (8.0 s after it became active). After relaunch the old F1s profile (19 characters) opened normally. A re-run of F2 completed with 500 characters. No "copied/kept" notice text was seen anywhere. Guard log: <run>\adb-commands.log.

## Step 0
- getprop ro.product.model -> SM-N960N. net-status: wifi_enabled=off associated=no validated=no. reverse --list: empty. forward --list: only another serial's entry (29f3cde9193f7ece tcp:6271), not mine, not used.
- apk-readback --expect-sha256 F174...618C -> match=yes (exit 0).
- df /sdcard: 100463632 KB available. Push F1s (4671978 B, exit 0) and F2 (250907524 B, 7.2 s, exit 0) to /sdcard/Android/data/io.github.yor42.risutanium/files/c349imp-F1s.rtb and c349imp-F2.rtb. Device sha256 equals host: F1s 0d4e5b8c...0721, F2 a801be23...722a.
- forward tcp:6312 -> webview_devtools_remote_24702. Starting profile (before F1s): 500 characters (F2 from run 4). Screenshot 0-start.png.

## F1s restore (to make the OLD profile)
- Settings path used: Menu (h-11) > Settings (the only-child button in the menu) > "Backup & Files" > "Restore from a backup file" > YES ("Load this backup? All current data will be lost.") > "Are you sure? All current data will be lost." via guard `file-chooser --selector button --text YES --file .../c349imp-F1s.rtb` with a fresh --state and `offset --x 0 --y 64` (exit 0, "file-chooser ok name=c349imp-F1s.rtb size=4671978") > "Your current data was saved at ... later than this backup (11/21/2026, 12:22:11 AM) ..." YES. No memory confirm appeared for F1s. The restore took about 7 s after that YES.
- Before the first offset record I had recorded `offset` x=0 y=0 (a mistake; later locates used the corrected `--x 0 --y 64`). A few locate-css calls exited 6 (0 or 4 matches); each was followed by a successful locate before any tap.
- OLD profile marker (page read, 2-F1s-done.png): "Characters (19)", first names: "Synthetic 3", "Synthetic Group 0", "Synthetic 18".

## Step 2: F2 restore, kill during the copy phase
- Dialog markup (observed): title "Restoring a backup"; ol of `li[data-part=pattern-task-step]` with data-step-state done/now/next and aria-current=step on the active one; labels "Save your current data first", "Check contents", "Copy files", "Load the backup", "Restore other settings". Poller poll3.mjs (80 ms CDP Runtime.evaluate reads of the active step label) logged to poll-f2.log and issued the force-stop itself.
- Confirms: Restore button, YES, file-chooser YES (exit 0, size=250907524), "Your current data was saved at 12/7/2026, 10:29:56 PM, which is later than this backup (11/21/2026, 8:37:59 AM) ..." YES, memory confirm "The saved data in this backup, not counting images and other files, is about 77 MB ..." YES.
- poll-f2.log: 1796650280486 ACTIVE=Copy files states=ddnnn (COPY-ACTIVE-FIRST-SEEN); 1796650288503 KILL-ISSUE last-poll=ACTIVE=Copy files states=ddnnn; adbg `shell am force-stop io.github.yor42.risutanium` exit 0 (log 13:31:28.541Z to .692Z). Gap first-seen to kill: 8017 ms. Progress dialog "Load the backup" had not been reached.
- Assets dir listing for `risu-write-*.tmp`: NOT CHECKED (assets location not established and no allowed exact-file form; `shell run-as` not allowed).

## Step 3: relaunch
- `shell pidof` after kill: exit 1 (no process). `am start -n io.github.yor42.risutanium/.MainActivity` exit 0 at epoch 1796650300937. New pid 6040; forward re-made.
- What opened (3-relaunch.png): the normal home page ("RisuTanium", Roleplay, "Still up?", "Characters (19)", "Continue your story": Synthetic 3, Synthetic Group 0, Synthetic 18, Synthetic 17, Synthetic 16). No recovery or offer screen, no notice text. Count 19; names Synthetic 3, Synthetic Group 0, Synthetic 18 (same as the old marker).

## Step 4: re-run F2 to the end
- Same steps; poll-f2b.log (no kill): 1796650350641 Copy files first seen as active; 1796650375882 Load the backup active (Copy files lasted 25.2 s); 1796650494342 Restore other settings active; 1796650494901 dialog gone. Restore start (file-chooser) 1796650332201 to end 1796650494901 = about 162.7 s total.
- Final page (4-F2-done.png): home, "Characters (500)", "Continue your story": Synthetic 3, Synthetic 499, Synthetic 498, Synthetic 497, Synthetic 496. A page-text search for /already|skips|kept|added or replaced/ returned null; the poll regex for restored/copied/kept/skipp/already matched nothing in either log. Code string for reference (src/lang/en.ts rtbRestoreCopiedKept): "Some images or chat media from the backup may already have been added or replaced. They stay on this device, and restoring the same backup again skips the ones already there." It was never displayed in the observations.
- Copy-phase duration comparison (observation only): first (killed) run Copy files seen active 8.0 s before the kill; the re-run Copy files lasted 25.2 s.

## Step 5: cleanup
- `shell rm -f` both c349imp-F1s.rtb and c349imp-F2.rtb exit 0; `shell ls` of each: "No such file or directory" exit 1. forward --remove tcp:6312 exit 0. reverse --list empty. forward --list: only the other serial's entry (29f3cde9193f7ece tcp:6271). My poll process stopped. net-status at end: wifi_enabled=off associated=no validated=no. Phone final state: F2 profile, 500 characters.

## Rows
- Step 0: DONE. F1s restore (old profile): DONE. Step 2 kill during Copy files: DONE (assets-dir listing NOT CHECKED). Step 3 relaunch: DONE. Step 4 rerun: DONE. Step 5: DONE.

## Incidents
None. Lease not renewed or released by me.

---

<!-- run5 -->
STATUS: DONE (restore finished; row text observed)

# Run 5 (349i-dev5) DV3: open F6.rtb (2,715,082,950 B) via open-with. Observations only.
Phone SM-N960N serial 2ac80128013f7ece. Host timestamps below are phone-epoch ms from poll.log; t0 = open-with start.

## Step 0
- getprop ro.product.model -> SM-N960N. net-status -> wifi_enabled=off associated=no validated=no. reverse --list -> empty. df /sdcard -> 100,410,952 KB available.
- apk-readback --expect-sha256 F174781E... -> package=io.github.yor42.risutanium base_apk_sha256=f174781e...618c match=yes
- am start -n .../.MainActivity -> already running (pid 6040). forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_6040 exit 0.
- Old profile marker: "Characters (500)", names on home "Synthetic 3", "Synthetic 499", "Synthetic 498". Screenshot s0-before.png.

## Step 1
- push F6.rtb -> /sdcard/Download/c349imp-F6.rtb: "1 file pushed ... 35.3 MB/s (2715082950 bytes in 73.287s)".
- host sha256 (node streaming) c8ad93745470217cc354fe548ced79993d02bd0229a1e1e2d7134925f6457cb3; device sha256sum identical (exit 0). Equal.
- MEDIA_SCANNER_SCAN_FILE broadcast exit 0. First two content query quoting forms failed (SQL error / no result), the working form is --where "_display_name=\"c349imp-F6.rtb\"" -> Row: 0 _id=6080, _display_name=c349imp-F6.rtb.

## Step 2-3 (open-with)
- am start -a android.intent.action.VIEW -d content://media/external/file/6080 -t application/octet-stream --grant-read-uri-permission -n io.github.yor42.risutanium/.MainActivity exit 0 ("delivered to currently running top-most instance").
- Confirm 1 (alertdialog, buttons NO / YES): "Confirm Restore c349imp-F6.rtb? All current data will be replaced." Accepted: locate-css '[role=alertdialog] button:last-of-type' bounds=[553,1874][1036,1989], tap exit 0.
- Confirm 2: "Confirm Your current data was saved at 12/7/2026, 10:34:53 PM, which is later than this backup (11/21/2026, 9:10:15 AM). The backup came from the device "Browser". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" Accepted (same locate + tap).
- Confirm 3: "Confirm This backup holds 8 files. From now, importing it on this phone may take about 20 minutes, or longer. ... The import needs about 3.5 GB of free space on this phone. About 100.1 GB is free. The saved data in this backup, not counting images and other files, is about 77 MB, and reading it needs several times that much memory, so a phone may run out of memory and stop. ... Continue?" Accepted (same).
- Progress dialog "Restoring a backup"; steps Save your current data first / Check contents / Copy files / Load the backup / Restore other settings. Intermediate text "Still working. Large files can take a while." seen in Check contents and Load the backup. Copy files counter reached "2560.0 MiB / 2560.0 MiB".

Phase times (first poll occurrence, seconds after open-with confirm 1 shown at 1796650808139):
- Confirm 1 shown: 0 s
- "Save your current data first" now: 17.5 s
- "Check contents" now: 18.8 s
- Confirm 2 (older backup): 26.9 s
- Confirm 3 (8 files / memory): 129.4 s (accepted ~ 10:42:27 host)
- "Copy files" now: 139.4 s
- "Load the backup" now: 439.6 s (Copy files ~300 s)
- "Restore other settings" now: 561.4 s (Load the backup ~122 s)
- "The backup was imported ... Refreshing your app.": 561.7 s
- Total from confirm 1 shown to import notice: 561.7 s (9 min 22 s); from the tap on confirm 1 (~17.3 s) about 544 s. Confirm 2 and 3 waited for my tap (~100 s idle at confirm 2 before accepted).
- Peak PSS (TOTAL PSS from dumpsys meminfo every ~1 s, 633 samples, pss.csv): 339,953 KB.
- Final notice: "The backup was imported. The data you had before is kept in the list of earlier saved versions, where it ages out like any other. Refreshing your app." No "could not read" seen.

## Step 4
- After reload: body text shows Characters (500), "Synthetic 3", "Synthetic 499", "Synthetic 498", identical to the old marker. Screenshot s4-after.png. (Observation: the same text before and after; the backup likely holds the same synthetic set, so the page text alone does not show a change.)
- Cleanup: rm -f /sdcard/Download/c349imp-F6.rtb exit 0; ls of that exact path -> "No such file or directory" (exit 1). forward --remove tcp:6312 exit 0. reverse --list empty. forward --list shows only a forward I did not create: "29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_18233" (other phone, not used). net-status: wifi_enabled=off associated=no validated=no.
- Sampler and poller stopped through stop.flag.

## Files in run folder
s0-before.png, s4-after.png, pss.csv, poll.log, adb-commands.log, adb-commands-pss.log, cdp.mjs, pss.cjs, poll.cjs, hosthash.txt.

## Rows
DV3: DONE. Nothing NOT RUN. No incidents. Lease not touched.

---

<!-- run6 -->
# Run 6 result (dispatch 349i-dev6), DV-S8-2 step 2. Observations only.

## Summary
Row ran with a DEVIATION: the target was deleted during the "Add other app data" step, not the "Add assets" step (my first watcher script was set to fire on "Add other app data"; I replaced it, but it had already fired). Final notice was a failure notice, not "Backup saved". Wi-Fi off start and end.

## Step 0
- getprop ro.product.model -> SM-N960N, exit 0. net-status -> `wifi_enabled=off associated=no validated=no`. reverse --list -> empty. forward --list showed one line for serial 29f3cde9193f7ece tcp:6271 (not ours, never used).
- apk-readback --expect-sha256 F174...618C -> match=yes, exit 0.
- App already running; forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_6040, exit 0.
- Characters: button text "Characters (500)" (500 characters, the F6 profile). Export took well over 10 s, so the big profile was used.
- WebView offset recorded as x=0 y=63 (page description screenY 63); first two taps ran with y=0 before that (one landed on Plugin page, harmless, closed again).

## Step 1 (UI path, live labels)
Menu -> Settings -> "Backup & Files" -> "Save RisuTanium Backup (.rtb)" -> confirm text: `Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. To move your data to upstream RisuAI, use "Save Backup Locally" instead.` buttons NO / YES -> YES. Android save dialog appeared (r6-05.png). Default name local-20261207.rtb.
- `pick --name local-20261207.rtb` -> match, `tap` exit 0, `shell input text c349imp-fail` exit 0 -> field showed "c349imp-fail" (r6-06.png; extension dropped).
- `pick --name c349imp-fail` -> match, `tap`, `shell input text .rtb` exit 0 -> field "c349imp-fail.rtb" (r6-07.png).
- `pick --id android:id/button1` -> match bounds=[812,1122][1043,1248], `tap` exit 0, at epoch ms 1796651986699 (Save pressed).

## Step 2
Progress steps polled every 150 ms (poll.log; steps: Prepare file, Save latest changes, Add chats characters and settings, Add other app data, Add chat images video and audio, Add assets, Write file).
- Deletion: `shell rm -f /sdcard/Download/c349imp-fail.rtb` exit 0, start_ms=1796652000504 end_ms=1796652000670, issued by the watcher right after it saw "Add other app data" as current step (poll saw it at 1796652000449). Last progress line before rm: step 4 "Add other app data" now, earlier ones done. NOT the assets phase as specified.
- The progress then stayed on "Add chat images, video and audio" (now) from about 1796652009407 until at least 1796652103888 (poll log end); "Add assets" never became current in the polled window. The progress card was gone at 23:05:50.

## Step 3
- Final notice (r6-08.png, DOM text): title `Saving an .rtb backup`, heading `Couldn't save the backup`, body `Your data wasn't changed. The backup failed. The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again.` Button OK. "Backup saved" was not observed.
- `shell ls -l /sdcard/Download/c349imp-fail.rtb` after: `-rw-rw---- 1 root sdcard_rw 2692622049 2026-12-07 23:05 /sdcard/Download/c349imp-fail.rtb`, exit 0 (the file existed again, 2692622049 bytes, i.e. the app kept writing to the path after the delete).

## Step 4 cleanup
- `shell rm -f /sdcard/Download/c349imp-fail.rtb` exit 0; `ls -l` -> No such file or directory, exit 1.
- `forward --remove tcp:6312` exit 0; reverse --list empty; forward --list only the other phone's entry (29f3cde9193f7ece tcp:6271); net-status `wifi_enabled=off associated=no validated=no`.
- The failure dialog (OK button) was left open on the phone; app in front.

## Status
Step 0, 1, 3, 4: DONE. Step 2: DONE with deviation (deleted at "Add other app data", not "Add assets"). No lease renew run. No incidents with guard (all exit 0 except the expected ls exit 1 and the first failed locate for a 2-match selector).
Files: adb-commands.log, poll.log, watch.out, r6-00..r6-08.png (r6-04 not read).

---

<!-- run7 -->
STATUS: PARTIAL (D3 leg 1 DONE; D3 second part NOT RUN after self-caused PICK-LOCK; D10 NOT RUN)

# Run 7 result (observations only)
Command log: run7\adb-commands.log. Helper scripts (read-only CDP): run7\cdp.mjs, run7\poll.mjs. Poll files: poll1.tsv, poll2.tsv (epoch ms TAB state; state = disabled flags of Start setup/Restore a backup/Skip setup (1=disabled) | other button labels).

## Step 0 (setup)
- shell getprop ro.product.model -> exit 0, SM-N960N
- net-status -> `wifi_enabled=off associated=no validated=no` (exit 0)
- reverse --list -> exit 0, empty. forward --list -> exit 0, one entry not mine: `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_24581` (phone 1, untouched)
- apk-readback --expect-sha256 F174...618C -> match=yes, exit 0
- shell pm clear io.github.yor42.risutanium -> Success, exit 0
- net-status again -> off/no. am start -n io.github.yor42.risutanium/.MainActivity -> exit 0. pidof -> 20028
- forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_20028 -> exit 0
- Screenshot 0-welcome.png: Welcome step 1 of 6 with a notice "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this browser's storage. Open RisuTanium where you used it before, or restore a backup file." and an OK button.
- Welcome buttons (CDP read): "Start setup", "Restore a backup", "Skip setup".

## Step 1
- shell df /sdcard -> 100910192 KB available. push F1s.rtb -> /sdcard/Download/c349imp-F1s.rtb, exit 0, 4671978 bytes.

## Step 2 (leg 1)
- offset --x 0 --y 64 (fresh state.json) exit 0. locate-css `button.pattern-button` (OK notice) -> bounds [149,1938][1036,2053]; tap exit 0; notice gone.
- First locate-css on the "Restore a backup" button (`button.min-h-11.border-darkborderc`) exit 6 (not fully inside viewport). I then ran a CDP `scrollIntoView({block:'center'})` on that button (a page scroll, not an adb or app-state change), relocated -> [53,1791][1015,1906], exit 0; tap exit 0.
- Observation: tapping Restore does not open the picker at once. Two web confirms appear first: "Load this backup? All current data will be lost." (NO / YES), then "Are you sure? All current data will be lost." (NO / YES). Screenshot 2-picker.png shows the second one. During the confirms the three Welcome buttons read disabled=true (poll).
- After tapping YES twice (locate-css `button.pattern-button:last-of-type`, exit 0 each, taps exit 0), dumpsys window mCurrentFocus = `Window{2741a1c u0 com.android.documentsui/com.android.documentsui.picker.PickActivity}` (DocumentsUI focused).
- Poller started (poll1.tsv, 250 ms), then `shell input keyevent KEYCODE_BACK` once: command started at epoch 1796652515889, returned 1796652516450, exit 0.
- Poll: samples `111|` up to 1796652515496 (and later samples until the flip); first sample `000|` at 1796652516516. i.e. Welcome buttons enabled within about 0.07 s of the Back command returning (about 0.6 s after it started), not about 2 s. Sampling granularity 250 ms.
- After Back dumpsys mCurrentFocus = `Window{57a37fa u0 io.github.yor42.risutanium/io.github.yor42.risutanium.MainActivity}` (app in front). Screenshot 2-afterback.png.
- Row status: DONE (observed: unlock about 0.07 s after the Back returned; the row text said about 2 s).

## Step 3 (second part)
- Scrolled/located Restore again (exit 0), tap exit 0; text "Load this backup? All current data will be lost." observed. Poller poll2.tsv (150 s) started.
- My first YES tap came 6.6 s after its locate -> guard exit 99 "locate record 6 is 6.6 s old (max 5 s)"; no tap sent. I then relocated and tapped (exit 0), which answered the FIRST confirm. Then immediately ran `pick --name c349imp-F1s.rtb` while the app was still in front on the SECOND confirm ("Are you sure? All current data will be lost.") with no picker open: output `no-match`, exit 3. This wrote PICK-LOCK (runner sequencing error, not a picker fault).
- Per the brief: `shell input keyevent KEYCODE_BACK` once -> exit 0 (screenshot before: 3-nomatch.png). Run stopped here.
- poll2.tsv transitions: 1796652542559 `111|NO/YES` (confirm showing, Welcome disabled); 1796652557654 `000|` (Welcome enabled, no confirm) - after the Back.
- Final CDP read: Start setup:false, Restore a backup:false, Skip setup:false (screenshot 4-end.png).
- Row status: NOT RUN (pick with the real picker, locking through the restore not observed). Needs a rerun: wait for the picker (mCurrentFocus PickActivity) before `pick`, and refresh the locate within 5 s of each tap.

## Step 4 (D10 wording)
- Welcome button label in en UI: "Restore a backup" (no "(.bin or .rtb)" text on Welcome). The picker-dismissed boot offer screen was not reachable. D10: NOT RUN.

## Step 5 (cleanup)
- shell rm -f /sdcard/Download/c349imp-F1s.rtb exit 0; ls -> exit 1 "No such file or directory".
- forward --remove tcp:6312 exit 0; reverse --list empty; forward --list only the phone-1 entry; net-status `wifi_enabled=off associated=no validated=no`.
- App left on the Welcome screen of an empty profile (no restore was performed). My poller processes were stopped.
- Lease: not renewed or released by me. Elapsed about 8 minutes.

---

<!-- run7b -->
STATUS: PARTIAL (rows through picker open DONE; pick NOT RUN effect: PICK-LOCK no-match with DocumentsUI in front)
# Run 7b result (observations only). Log: adb-commands.log, helpers h.ps1/cdp.mjs/poll.mjs, poll.tsv (epoch ms, disabled flags Start/Restore/Skip).
- Step 0: model SM-N960N (exit 0); net-status wifi_enabled=off associated=no validated=no; reverse --list empty; forward --list one entry not mine (29f3cde9193f7ece tcp:6271, untouched); apk-readback match=yes (exit 0); pid 20028; forward --no-rebind tcp:6312 exit 0 (printed 6312); push fixture exit 0 (4671978 bytes, /sdcard/Download/c349imp-F1s.rtb).
- Runner slips (no device effect): first offset call lacked --state (exit 2); first `tap` was typed as a guard-global form (exit 97, nothing sent); poller started once early and restarted before Restore.
- Step 2: offset 0,64 ok; Restore located [53,1791][1015,1906], tap exit 0 at 1796652664579; text "Load this backup? All current data will be lost."; YES locate/tap exit 0 at 1796652670260; text "Are you sure? All current data will be lost."; second YES tap at 1796652675615 (exit 0). Focus poll at 1796652676876: mCurrentFocus = com.android.documentsui/com.android.documentsui.picker.PickActivity.
- `pick --name c349imp-F1s.rtb` (t=1796652680391, about 4.8 s after the second YES, picker in front): output `no-match`, exit 3 -> PICK-LOCK. Following `tap` exit 99 (locate already used), nothing sent. Screenshot 3-nomatch.png (shows what the picker displayed; I did not interpret it). Focus still PickActivity.
- Per rule: KEYCODE_BACK once, exit 0 (t=1796652687296); focus after: io.github.yor42.risutanium MainActivity. Run stopped. Step 3 (later confirms, restore, reload) NOT RUN.
- poll.tsv: 195 samples; last samples `000|` (Welcome enabled after Back). Welcome disabled during confirms/picker not re-derived here; read poll.tsv.
- Cleanup: rm -f fixture exit 0; ls exit 1 No such file; forward --remove tcp:6312 exit 0; reverse --list empty; forward --list only phone-1 entry; net-status off/no. Poller stopped. App left on Welcome of the empty profile; no restore performed. Lease untouched.

---

<!-- run7c -->
STATUS: DONE (S14a D3 second part observed end to end; observations only)

# Run 7c result
Log: adb-commands.log; helpers h.ps1, cdp.mjs, poll.mjs; poll.tsv (epoch ms, TAB, flags Start setup/Restore a backup/Skip setup, 1=disabled, then other button labels). Screenshots: 3-picker.png, 4-progress.png, 5-end.png.

## Step 0
- getprop ro.product.model -> SM-N960N (exit 0)
- net-status -> wifi_enabled=off associated=no validated=no
- reverse --list -> empty (exit 0). forward --list -> only `29f3cde9193f7ece tcp:6271 ...` (phone 1, not mine, untouched)
- apk-readback --expect-sha256 F174...618C -> match=yes (exit 0)
- pidof -> 20028; df /sdcard -> 100910164 KB avail
- forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_20028 -> exit 0
- push F1s.rtb -> /sdcard/Download/c349imp-F1s.rtb, 4671978 bytes, exit 0
- CORRECTION steps: shell touch exit 0; MEDIA_SCANNER_SCAN_FILE broadcast completed result=0 exit 0; content query -> `Row: 0 _id=6073` exit 0 (row present)

## Step 1-2
- Poller poll.tsv 250 ms started (epoch 1796652753308 first sample `000|`).
- offset 0,64 exit 0. CDP scrollIntoView on Restore; locate-css exit 0 bounds [53,1791][1015,1906]. A first `tap` typed as a guard-global form: exit 97, nothing sent (runner slip). Relocated + `tap` exit 0 (t=1796652757513).
- Text "Load this backup? All current data will be lost." (NO/YES); locate+tap YES exit 0 (t=1796652762859); text "Are you sure? All current data will be lost."; locate+tap YES exit 0 (t=1796652764268).
- Focus polled at 500 ms: PickActivity (com.android.documentsui) at t=1796652768156. Screenshot 3-picker.png taken with picker open: Downloads list, "c349imp-F1s.rtb 11:12 PM 4.67 MB" visible.
- `pick --name c349imp-F1s.rtb` -> `match bounds=[189,740][569,810]` exit 0 (t=1796652772229); `tap` exit 0 (t=1796652774272). Focus back to the app (MainActivity) by 1796652775674.

## Step 3
- No "later than this backup" confirm and no memory confirm appeared; I answered none (my 2 s CDP text poll showed no confirm text/NO-YES buttons between 1796652775 and 1796652837).
- First progress: poll shows `Cancel` button at 1796652775154 (111|Cancel); text "Restoring a backup" with steps "Save your current data first / Check contents / Copy files ..." ; "Check contents" current, then "Still working. Large files can take a while." (1796652791242).
- 1796652793362: step "Copy files", "0.3 MiB / 3.8 MiB" ... "3.8 MiB / 3.8 MiB" at 1796652814390, "This step can't be stopped midway" (Cancel gone).
- 1796652820694: step "Load the backup"; 1796652831237: "Restore other settings".
- Welcome buttons flags: `000|` until 1796652753308..757 region; `111|NO/YES` at 1796652757960 (confirms); `111|` 1796652764726; `111|Cancel` 1796652775154; `111|` 1796652791648 (to 837177). Disabled (111) in every poll sample from 1796652757960 until the Welcome page was gone. 
- Reload/app boot: first sample with no Welcome buttons `|` at 1796652837178; main UI (Characters (19), Synthetic ... entries, Persona: Synthetic User) at 1796652838813. Screenshot 5-end.png; focus = MainActivity.
- Observed: Welcome buttons stayed disabled through the confirms, picker, progress and restore until reload.

## Step 4 cleanup
- rm -f exact fixture exit 0; ls exit 1 "No such file or directory"
- forward --remove tcp:6312 exit 0; reverse --list empty; forward --list only phone-1 entry; net-status off/no/no.
- Poller process stopped. Profile left restored (no pm clear). Lease untouched by me. Rows run: all steps 0-4. Rows not run: none.

---

<!-- run8 -->
# Run 8 (349i-dev8) result: #372 TalkBack focus after import pick

Status: STOPPED at step 2 (precondition absent). Steps 0 done; 1-5 NOT RUN; 6 done (no TalkBack session was ever started).
No "focus landed on 취소" observation exists (neither yes nor no).

## Row step 0: setup (DONE)
- `shell getprop ro.product.model` -> SM-N960N, exit 0.
- `net-status` -> `wifi_enabled=off associated=no validated=no`, exit 0 (start).
- `reverse --list` -> empty, exit 0. `forward --list` -> one entry not mine: `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_24581` (other serial; not used).
- Settings before: `tts_default_synth`=null, `enabled_accessibility_services`=null, `accessibility_enabled`=0.
- `apk-readback --expect-sha256 F174781E...618C` -> `base_apk_sha256=f174781e8b92d835f65d1a31e03507803b75e7510cf165386c37ee0e4267618c match=yes`, exit 0.
- Fixture: make.mjs -> c471-card.png (519 B); pushed as /sdcard/Download/c349imp-card.png and c349imp-card2.png, each touched, MEDIA_SCANNER_SCAN_FILE broadcast (result=0), `ls` ok. The `content query` check was attempted twice (quoting of --where lost, then a second form printed usage, exit 2); not completed, no picker was opened so it did not matter.
- Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity`; mCurrentFocus = io.github.yor42.risutanium/...MainActivity. Forward 6312 -> webview_devtools_remote_20028.
- Screenshot Home: `0-home-en.png`.

## Observation that stopped the run
- Home (English UI, F1 profile, 19 characters): header buttons Menu, Add Character, Menu, Tasks, Persona; mode chips Roleplay/Hybrid/Utility; "Characters (19)", "RisuRealm"; "Continue your story" list.
- CDP read-only: `document.querySelector('[data-part=home-empty-hero]')` -> absent (`hero:false`), html lang `en`. No Home "Import character" button exists on screen.
- Source read (observation only): HomeEmptyHero.svelte (which holds the Import button with aria-disabled and the post-pick refocus under test) is rendered by HomeShell.svelte / GridCatalog.svelte only when the library has no live character (`libraryEmpty` / `homeEmpties`). With 19 characters the control the brief names is not reachable.
- Making it appear would need deleting or emptying the 19 characters (hand-editing app state, forbidden), so the run stopped per "stop at the first unexpected state". The app UI language was not changed (still English, the starting value). No TalkBack, tbdriver, `pick`, `tap` or `input` was used.
- Not used: the header "Add Character" button (a different import path, outside this brief; whether it shares the refocus code is not read).

## Steps 1-5: NOT RUN
No session.ps1 on, no tb.mjs calls, no picker, no reps, no focus logs.

## Step 6: teardown (DONE)
- `session.ps1 -Action off` not needed (session never on). Read-back instead: tts_default_synth=null, enabled_accessibility_services=null, accessibility_enabled=0 (all equal to before).
- `forward --remove tcp:6312` exit 0. No 6311 reverse/forward was created.
- `rm -f` both pushed files; `ls` -> "No such file or directory" for both (exit 1, expected).
- Final `reverse --list` empty; `forward --list` only the foreign 6271 entry (unchanged). Final `net-status` -> `wifi_enabled=off associated=no validated=no`.
- The app was left running in the foreground on Home.

## Files
adb-commands.log, 0-home-en.png, cdp.mjs (read-only evaluate helper), gen\ (synthetic fixtures), c349imp-card*.png (host copies).

---

<!-- run8b -->
# Run 8b (349i-dev83) result: #372 TalkBack focus after import pick (Note 9 phone 2, 2ac80128013f7ece)

Folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\349-phone-import\run8b. Guard log: adb-commands.log. Wrapper scripts g.ps1 (adbg call), lt.ps1 (offset + locate-css + tap), poll.ps1 (focus poll), cdp2.mjs (read-only Runtime.evaluate). Commands below omit the common adbg guard prefix.
Rows run: step 0, 1, 2, 3, 4 (rep 1), 5 (rep 2), 6 (teardown, except the UI-language revert). Nothing NOT RUN except the language revert (see step 6).

## Headline observations (no verdict)
- Rep 1: focus landed on 취소: NO (the import had already finished before my poll started, so the 취소 button was never in the observed window; see caveat).
- Rep 2: focus landed on 취소: NO. The task card went from "캐릭터 가져오는 중" to "1개 항목을 가져왔습니다" within 711 ms of the picker return; a11y focus was null at every poll (t+301 ms to t+8852 ms); DOM activeElement was an H3 "1개 항목을 가져왔습니다" at ~1.4 s and ~8.9 s; no 취소 label appears in the captured events or speech of either rep.
- The import completes in under ~1 s, so the pending state with a 취소 button was at most briefly present in this synthetic card (519 B PNG).

## Step 0: setup (DONE)
- `shell getprop ro.product.model` -> SM-N960N, exit 0 (earlier call in the same run).
- `net-status` -> `wifi_enabled=off associated=no validated=no` (start and before launch).
- `reverse --list` -> empty. `forward --list` -> one foreign entry `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_24581` (other serial, untouched, not used).
- Settings before: tts_default_synth=null, enabled_accessibility_services=null, accessibility_enabled=0.
- `apk-readback --expect-sha256 F174781E...618C` -> `base_apk_sha256=f174781e8b92d835f65d1a31e03507803b75e7510cf165386c37ee0e4267618c match=yes`, exit 0.
- Fixture: copy of run8's c471-card.png (519 B). `push` to /sdcard/Download/c349imp-card.png and c349imp-card2.png (exit 0 each), `shell touch`, `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/<name>` (result=0). The `content query` check was not run; the picker listed both names (rep1-picker.png, rep2-picker.png).
- `shell pm clear io.github.yor42.risutanium` -> Success (CORRECTION 2, once). `am start -n .../.MainActivity`; forward 6312 -> webview_devtools_remote_29272.
- s0-launch.png: Welcome step 1 of 6 in English with the notice "No saved data was found, so RisuTanium created a new empty profile...". Tapped OK (lt.ps1 `button.pattern-button` text OK; offset exit 0, locate bounds [149,1938][1036,2053], tap exit 0).
- Language: Welcome offers radios; tapped `input[type=radio][value=ko]` (locate bounds [86,1266][128,1308], tap exit 0); html lang -> `ko`. Starting language: English (radio "English", "Browser default").
- "설정 건너뛰기" (Skip setup): first locate exit 6 (not fully in the viewport; input lock recorded by the guard), CDP scrollIntoView, second locate exit 0 bounds [53,1927][1015,2042], tap exit 0.
- s0-home-ko.png: empty-library Home with hero; buttons "캐릭터 만들기", "캐릭터 가져오기" (aria-disabled "false"). 

## Step 1: TalkBack + tbdriver (DONE)
- `pm list packages io.github.yor42.tbdriver` -> package present (not reinstalled).
- `session.ps1 -Action on` (TB_SERIAL=2ac80128013f7ece, TB_OWN_PORTS=6311,6312, TB_HOST_PORT=6311): enabled_accessibility_services = com.samsung.accessibility/com.samsung.android.app.talkback.TalkBackService:io.github.yor... , accessibility_enabled 1, tts_default_synth io.github.yor42.tbdriver (session-on.txt). `tb.mjs ping` -> ok true, service true.
- `am start -n io.github.yor42.risutanium/.MainActivity` (tbg.ps1) -> "intent has been delivered to currently running top-most instance". No uiautomator dump and no adbg `pick` before the pick in step 3 of this process.

## Step 2 rep 1: find and activate Import (DONE)
- `tb.mjs next` x17 (nav-rep1.log). Node sequence (class | text/desc | bounds): Button desc 메뉴 [42,91,160,210]; TextView RisuTanium; Button 작업 [784,91,903,210]; Button "페르소나 설정하기 지정 없는 채팅에 써요 설정 › 페르소나에서 관리"; View 모드; RadioButton 롤플레이; TextView 롤플레이; Button 하이브리드; RadioButton 유틸리티 (disabled); TextView 유틸리티; TextView 출시 예정; TextView 롤플레이; TextView "아직 안 주무세요?" (heading 1); TextView "첫 이야기를 시작해 봐요." (heading 2); TextView "캐릭터를 만들거나, 갖고 있는 캐릭터를 가져오세요."; Button 캐릭터 만들기 [157,976,501,1094]; Button text "캐릭터 가져오기" [519,976,910,1094] (the Import control; speech "캐릭터 가져오기, Button").
- `tb.mjs activate` -> speech "Downloads", "Showing items 1 to 11 of 57"; `dumpsys window` mCurrentFocus=Window{e6a894d u0 com.android.documentsui/com.android.documentsui.picker.PickActivity}. Screenshot rep1-picker.png: picker "Downloads" shows c349imp-card2.png and c349imp-card.png (other older c349imp-* files from earlier runs are listed too, not mine, untouched).

## Step 3 rep 1: pick (DONE)
- `pick --name c349imp-card.png` -> `match bounds=[189,929][608,999]` exit 0; `tap` exit 0; tap epoch ms 1796653285589. Caveat: pick used a UI dump while TalkBack was on (the README's known interference: services unbind about 1.1-1.4 s, a11y focus reset to the window top); the dump happened before the return, so not during the polled window. TalkBack speech log shows "Voice Assistant off ... Voice Assistant on" around it.

## Step 4 rep 1: focus after return (DONE, late start)
- LATE START CAVEAT: my poll began 11,349 ms after the tap (tool-turn gap), not at 0. Hence the 1 s/8 s instants below are relative to the poll start, and the early window (0-11 s after return) was not sampled.
- focus-rep1.log (every ~450 ms for 8.5 s, `tb.mjs focus`): a11y (a11yFocused node) = none (empty) at every sample; input focus = android.widget.TextView text "1개 항목을 가져왔습니다". DOM activeElement at poll+1.4 s and +9.0 s: `H3|1개 항목을 가져왔습니다|` (tag|text|aria-label).
- Screenshots rep1-1s.png, rep1-8s.png (a task card "캐릭터 가져오는 중 / c349imp-card.png", heading "1개 항목을 가져왔습니다", "성공적으로 임포트 됨.", buttons "가져오기 되돌리기" and "확인"; the library behind shows 캐릭터 (1), item c471-png). No 취소 button visible. Seen: the import had already completed.
- events-rep1.txt (4000 items), speech-rep1.txt: speech tail "파일 읽기, status", "Service, 작업 중…", "에셋 저장, status", "1개 항목을 가져왔습니다, status", "RisuTanium". The string 취소 occurs 0 times in events-rep1.txt. The last a11y-focus event before the pick was on the Button "캐릭터 가져오기".
- Focus landed on 취소: NO (not observed in the polled window; the pending state was over before it).

## Step 5: rep 2 (DONE)
- Reset the library: tapped "가져오기 되돌리기" (lt.ps1 `button.pattern-button` text "가져오기 되돌리기", locate [44,1938][634,2053], tap exit 0; a raw tap with TalkBack on = setup bypass). Result (rep1-after-undo.png): toast "1개를 휴지통으로 이동", "캐릭터 (0)", hero visible again, "모든 캐릭터가 휴지통에 있습니다." (the imported card sits in the trash, not deleted).
- `tb.mjs next` x20 (nav-rep2.log): same sequence as rep 1 with "캐릭터 (0)" and "RisuRealm" inserted; step 20 = Button "캐릭터 가져오기" [519,1113,910,1231]. `tb.mjs activate` -> speech "Downloads", "Showing items 1 to 11 of 57"; mCurrentFocus=Window{aa85a08 u0 com.android.documentsui/com.android.documentsui.picker.PickActivity}; rep2-picker.png shows c349imp-card2.png.
- `pick --name c349imp-card2.png` -> `match bounds=[189,740][637,810]` exit 0; `tap` exit 0; return epoch ms 1796653381507; the poll started at once (T0 = tap return).
- focus-rep2.log: t+301 ms input-focus TextView "캐릭터 가져오는 중"; from t+711 ms to t+8852 ms input-focus TextView "1개 항목을 가져왔습니다"; a11y focus empty at all 19 samples. DOM activeElement at ~1.4 s and ~8.9 s: `H3|1개 항목을 가져왔습니다|`. Screenshots rep2-1s.png (card "캐릭터 가져오는 중 / c349imp-card2.png" with "1개 항목을 가져왔습니다 / 성공적으로 임포트 됨." and buttons "가져오기 되돌리기", "확인"; no 취소) and rep2-8s.png. events-rep2.txt: 취소 occurs 0 times; last a11y-focus events in it are before the pick (Button "캐릭터 만들기", then "캐릭터 가져오기", then TYPE_VIEW_FOCUSED on 캐릭터 가져오기). Speech tail: "에셋 저장, status", "1개 항목을 가져왔습니다, status", "RisuTanium".
- Focus landed on 취소: NO. Final a11y focus: none reported by `tb.mjs focus` ("a11y": null equivalent); input focus on the result TextView; DOM H3 result heading.
- Caveats for both reps: pick/tap used a UI dump with TalkBack on; tbdriver (a second accessibility service, typeAllMask) was present; the 취소 button was never on screen in any sample because the import finished in <1 s; the rep 2 first sample (t+301 ms) is the nearest to the return.

## Step 6: teardown
- `session.ps1 -Action off` -> read-back: enabled_accessibility_services null, accessibility_enabled 0, tts_default_synth null, wifi_on 0, mobile_data 0 (session-off.txt), exit 0. Independent read-back through the guard: all three equal the values before the run. Clean.
- After teardown, one more setup tap: "확인" on the task card (opened the imported character's chat "c471-png"), then the sidebar arrow (sidebar open, s9-sidebar.png). The app is left on that sidebar.
- `forward --remove tcp:6312` exit 0. No 6311 reverse/forward remains (session off removed it). `reverse --list` empty; `forward --list` only the foreign 29f3cde9193f7ece tcp:6271 entry (unchanged).
- `shell "rm -f /sdcard/Download/c349imp-card.png"` and card2 exit 0; `shell ls` on each -> "No such file or directory" (exit 1, expected). (A first `ls` form was refused exit 97 by the guard; not retried in that form.)
- Final `net-status` -> `wifi_enabled=off associated=no validated=no`.
- UI language NOT reverted: the app is still in Korean (starting value: English, browser default). Not attempted past the sidebar; the profile was reset by `pm clear` in this run in any case.
- Other: the earlier F1 synthetic profile (19 characters) was destroyed by the authorised `pm clear`.

## Incidents
None (no input landed in another app; one expected locate exit 6 for "설정 건너뛰기" was cleared by a scrollIntoView and a later successful locate; the `pm clear` was the authorised one).
