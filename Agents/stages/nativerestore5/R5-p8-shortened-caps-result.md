# nr5 run5 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned APK nr5-p8-debug.apk, scratch-patched: busy-token cap 3 min, native import lock timeout 90 s)

STATUS: RAN. Plain long.rtb restore via My Files > Share > RisuTanium, app in front for the first ~58 s after the final YES, then HOME, hidden to the end, screen on. Copy completed, library shows restored character. Not run: end helper and lease release (role rules: never release; the orchestrator releases). Not interpreted.

## Setup
- net-status start: `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty (none created, none found). No wifi window.
- Helper start (`workflow-device-reset.mjs start ... --apk nr5-p8-debug.apk --apk-sha256 962113AF...590C`): `"status": "ok"`; guard calls in reset-start-evidence.md: pm list packages -3, `install -r` nr5-p8-debug.apk exit 0, apk-readback exit 0. No removed helpers, no stranded.
- `shell pm clear io.github.yor42.risutanium` as its own call: `Success`, exit 0. `shell run-as io.github.yor42.risutanium ls assets`: `ls: assets: No such file or directory`, exit 1 (0 names). `ls files` and `ls ./`: no such directory / empty. So no asset of long.rtb on the phone.
- Fixture push (fixture-push.ps1 -AllowLarge): `verdict=pass reason=pushed and verified by the device SHA-256` (fx-push\result.json). Fixture 2,089,491,008 B, SHA-256 9ceec44d...a68df (manifest).
- Front-picker sweep: not run (no SAF picker route in this row).
- First launch: data-notice dialog "No saved data was found ..." OK (s01), English chosen (s02), Skip setup (s03), landing page (s04).
- Thermal gate (thermal.log, screen off, 30 s steps, 12:21:32 to 12:29:08): started battery 35.9 C / CPU 39.0 C (dumpsys battery 359). Gate met at 12:29:08: battery 33.9 C (339) / CPU 33.5 C. Then KEYCODE_WAKEUP, 10 s settle.
- Route: `am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` (Download folder), long-press long.rtb (s06), Share (s07), RisuTanium. `shell logcat -c` exit 0 just before the share tap.
- Confirm 1 (s08) 12:30:12.8 YES: "Restore long.rtb? All current data will be replaced."
- Confirm 2 (s10) 12:30:37.3 YES: current data saved at 2026. 12. 22. 12:20:46, later than the backup (2026. 11. 1. 9:00:00), device "Synthetic PC".
- Confirm 3 (s11) 12:31:13.6 YES (final): "This backup holds 200000 files ... about 15 minutes, or longer ... about 2.8 GB of free space ... About 102.5 GB is free ..."
- Card after (s12, 12:31:30): "Restoring a backup"; steps Check contents (done), Copy files (active), Load the backup; text "Still working. Large files can take a while." and "This step can't be stopped midway".

## Timeline (timeline.log; wall clock 2026-12-22)
- 12:30:04.5 share tap; 12:30:12.8 / 12:30:37.3 / 12:31:13.6 confirms.
- 12:32:11.8 `shell input keyevent KEYCODE_HOME` (app hidden; 58 s after the final YES; 27 s after Restore line shown). From then every 15 s: WAKEUP, shade swipe, screenshot (shade00..shade18), HOME. Screen stayed on throughout (mWakefulness=Awake in all 74 samples).
- 12:35:45 `shell dumpsys activity services io.github.yor42.risutanium` (guard allowed; services-min4.txt, exit 0).
- 12:36:51 copy ended; 12:37 `am start -n .../.MainActivity` (task brought to front); shade loop and sampler stopped by me (my own processes).

## F2-1 KeepAliveService log (`g.ps1 shell logcat -d -s KeepAliveService`, keepalive.txt)
```
12-22 12:30:14.037 19261 19261 I KeepAliveService: Start accepted
12-22 12:31:45.073 19261 19261 I KeepAliveService: Restore line shown
12-22 12:32:12.364 19261 19261 I KeepAliveService: Page notice working
12-22 12:36:51.081 19261 19261 I KeepAliveService: Restore line ended
12-22 12:36:55.437 19261 19261 I KeepAliveService: Instance gone
```
- Restore line shown 12:31:45.073, ended 12:36:51.081: 306.0 s. Each fired once. Start accepted 12:30:14.037 (busy-token/start moment); Page notice working 12:32:12.364 (the moment of HOME, 12:32:11.8).

## F2-2 wake lock risutanium:nativeImport (sampler-power.log, `dumpsys power` every ~6 s, 74 samples, 51 held)
- Not held in the samples before the line shown (12:30:xx to 12:31:4x). First held sample: 12:31:50.002 `PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-5s60ms LONG (uid=10500 pid=19261 ...)`. Last held sample: 12:36:50.461 `ACQ=-5m5s582ms`.
- Held in every sample from first to last: samples not held between first and last held = 0.
- Passing 1.5 min after lock start (12:33:15): samples 12:33:08 ACQ=-1m23s, 12:33:14 ACQ=-1m29s, 12:33:20 ACQ=-1m35s, 12:33:26 ACQ=-1m41s ... held, same lock, ACQ growing monotonically.
- Passing 3 min (busy-token cap measured from Start accepted 12:30:14 = 12:33:14; and from lock start 12:34:45): 12:34:44 ACQ=-2m59s258ms, 12:34:50 ACQ=-3m5s282ms, 12:34:56 -3m11s, 12:35:02 -3m17s ... still held.
- ACQ restarts: none. ACQ value increased monotonically in all 51 held samples (scripted check: "restart-like count 0"). No renewal, no lapse. No timeout text beside the lock line (the sampler also matched the word "imeout"; only unrelated mScreenOffTimeout/ mMaxAttentionApiTimeoutMillis lines appeared).
- After the end: first not-held sample 12:36:56.464; not held in all later samples (checked until 12:37:20); `dumpsys power` at 12:37 after return: no nativeImport line.
- Full logcat grep for nativeImport / wake lock timeout: no line for nativeImport (grep hits were only WindowManager screen wake locks and system lines).

## F2-3 notification card (shade screenshots, our card only, Korean OS locale text "?? ?? ?: N%"; shade-sheet.png is the crop sheet; shadeNN.png full)
Percent by time (all with the app hidden):
12:32:12 10%; :27 15%; :42 20%; :57 25%; 12:33:12 30%; :27 35%; :42 39%; :57 44%; 12:34:12 49%; :27 54%; :42 59%; :57 64%; 12:35:12 69%; :27 74%; :42 79%; :57 84%; 12:36:12 88%; :27 93%; :42 98%.
- The card stayed and its percent kept rising past 1.5 min (12:33:15: 30-35%) and past 3 min (12:34:15 onward: 49% to 98%) until the end. Rate about 5 percent per 15 s, steady across the caps. Card title row "RisuTanium" in the shade each time.
- Copy-phase rate: 1953 MiB over 306.0 s = 6.4 MiB/s (derived from the 2,089,491,008 B file; the in-app counter was not read this run).

## Services dump at minute 4 (12:35:45, services-min4.txt, 44 lines)
- `ServiceRecord{1a2baf7 u0 io.github.yor42.risutanium/.KeepAliveService}`: `isForeground=true foregroundId=7421 foregroundNoti=Notification(channel=keepalive pri=-1 ... flags=0x6a ... category=service ...)`. Also a `SandboxedProcessService0` record.

## Library and notices
- After the end (s13, 12:37): library shows "Characters (1)", one character "Small 0" (2 chats), "1 character". `run-as ... ls assets`: 200000 names.
- Notice text about a limit: none seen in the shade card (only the percent line) and none on the app screen when it came to front (s13). The in-app notice shown before HOME at 12:31:30 (s12) was "Still working. Large files can take a while." (same text family as run 1; "Page notice working" in log at 12:32:12). Nothing was read from the app screen between 12:32:12 and the return at 12:37 (app was hidden).

## End
- Fixture removed: first fixture-push.ps1 -Remove without -AllowLarge refused (`verdict=fail reason=data-ceiling`, no adb call); rerun with -AllowLarge: `verdict=pass reason=removed /sdcard/Download/long.rtb`.
- net-status end: `wifi_enabled=off associated=no validated=no`, exit 0. `reverse --list` end: empty, exit 0. Battery temperature 34.6 C at end.
- Lease: renewed by sampler every ~90 s (all exit=0) and by hand; not released; helper end not run.

## Disclosures / incidents
- Samplers (sampler.ps1, shade.ps1) were hidden pwsh processes; sampler.ps1 carried the lease token as a process argument (not written to any file); both stopped by me after the run.
- Input taps only on our app and My Files; swipes for the notification shade (from the top edge, no tile tapped). No stray input into another app. Other apps' notification cards (synthetic "DuckTest", Samsung digital wellbeing) appear in full shade screenshots, not used.
- First `fixture-push -Remove` refused for the data ceiling (corrected with -AllowLarge, see End). One `net-status` call at the start of the end block printed nothing in a combined call (re-run alone printed the line above).
- Files in run folder: s01..s13.png, shade00..shade18.png, shade-sheet.png, sampler-power.log, timeline.log, thermal.log, keepalive.txt, services-min4.txt, adb-commands.log, reset-start-evidence.md, census-start.txt, fx-push/, fx-remove/, g.ps1, shot.ps1, sampler.ps1, shade.ps1.
