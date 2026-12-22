# nr5 run3 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned DEBUG APK 0E65413A...B7A9)

STATUS: PARTIAL. Legs A and B ran to completion (restore finished in both). Leg C (plain long, reload mid-copy) did NOT reach the copy phase in two attempts: the page reloaded about 17-23 s after the older-backup YES, as in run 2. The mid-copy reload row (F3 D9) is therefore NOT RUN. Invoke command names could not be recorded (see Collector).

## Setup
- Helper `start` 1st: exit 3 (install -r exit 1). Own guard call `install -r nr5-debug.apk`: exit 1, `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]`. Pinned APK SHA-256 (Get-FileHash) 0E65413AD38B6F3C47C68FE968F22CBA5C1405A1F5F7EEFC7B3A87236014B7A9. Data on the phone was run 1/2 synthetic data only.
- `uninstall io.github.yor42.risutanium` (no -k): exit 0 `Success`. Helper `start` 2nd: exit 3 ("census after the resets differs"); 3rd (coordinator-instructed, same args): `"status": "ok"`, resetDone false. Census files: census-pre.txt, census-start.txt, reset-start-evidence.md. Device base.apk read back by the helper: match=yes.
- net-status start: `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty (exit 0). No Wi-Fi window.
- Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity`, `shell pidof` -> 32045 (same pid through the whole run). `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_32045` exit 0; `/json/version` Android-Package io.github.yor42.risutanium; net-status re-read right after: off/no/no.
- Fresh install state (a01..a04): start-up notice "No saved data was found, so RisuTanium created a new empty profile..." then onboarding; I tapped OK, English, "Skip setup". Library empty ("Your first story starts here."). So, unlike run 2, no earlier restore data existed at the start of Leg A.
- Collector (collector.mjs, node, port 6271): records Runtime.consoleAPICalled, exceptionThrown, Log.entryAdded, Inspector/Target.targetCrashed, Page.frameNavigated, javascriptDialogOpening (auto-accept), performance.memory.usedJSHeapSize every 5 s. Files legA.*.log (Leg A) and legA2.*.log (from 11:22:53 on: Legs B and C; also Network.requestWillBeSent). Never stores invoke arguments.
- Collector deviations from the brief: `window.__TAURI_INTERNALS__.invoke` is non-writable and non-configurable (`__TAURI_INTERNALS__`, `.ipc`, `.postMessage` too; probe outputs), so the invoke wrapper could not be installed. A `window.fetch` wrapper and the Network domain were used instead. They only see `ipc:plugin:__TAURI_CHANNEL__|fetch` (32 calls by the fetch wrapper, 38 Network events in legA2). Ordinary `native_rtb_restore_*` command names are NOT visible by any of these routes. Names seen elsewhere: logcat `Tauri/Plugin: Tauri plugin: pluginId: X, command: Y` (plugin commands only), counts below. No `native_rtb_restore_*` name is available, so the open/unseal/plan/start/status and `put_assets_batch_b64` questions are UNANSWERED.
- The adb forward vanished after the Leg A end-of-restore page reload (`forward --remove` said `listener 'tcp:6271' not found`); re-created with the same guard form at 11:22 (collector reattached 02:22:54Z).
- Console host file: no `legA*.console.log` was ever created (0 console messages and 0 exceptions recorded in any leg); `legA2.log.log` holds 4 `[error/network] Failed to load resource: net::ERR_INTERNET_DISCONNECTED` lines (02:22:54Z x2, 02:28:09Z x2).

## LEG A: sealed LONG restore (long-sealed.rtb, 2,089,523,064 B)
Commands: fixture-push.ps1 -AllowLarge ... (verdict=pass, device SHA-256 verified); `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity`; `shell logcat -c`; `shell input swipe 400 1580 400 1580 1200`; `input tap 750 2020` (Share); `input tap 150 1900` (RisuTanium, 11:08:58.3); keyboard taps; screenshots a05..a16_3.
Observation (screens a08..a16):
- Confirm 1 "Restore long-sealed.rtb? All current data will be replaced." (a08). YES. Password card (a09). Password `nr5-synthetic-password-2507` typed by key taps, shown with Show password (a11, matches). OK tapped 11:10:14.3.
- Older-backup confirm (a12_5, 11:10:32): "Your current data was saved at 2026. 12. 22. 11:06:48, which is later than this backup (2026. 11. 1. 9:00:00) ... Synthetic PC ...". YES at 11:11:25.0.
- Large-backup confirm appeared (a13_10, 11:11:56 or earlier): "This backup holds 200000 files. From now, importing it on this phone may take about 15 minutes, or longer ... needs about 2.8 GB of free space ... About 102.4 GB is free ...". YES at 11:12:10.7.
- Copy card (a14_2): "Restoring a backup" steps Check contents (done), Copy files (current), Load the backup; "Still working. Large files can take a while." then byte counter: 467.3 MiB / 1953.0 MiB at 11:14:06 (a15_8), 1045.1 MiB at 11:16:26 (a16_1), 1822.9 MiB at 11:19:22 (a16_2). Text "This step can't be stopped midway" (no Cancel/Stop button).
- NO page reload before the copy and none during it. Only one navigation: `Restore line ended` 11:19:53.160, `TtsHost: page start` 11:19:53.923, `KeepAliveService: Instance gone` 11:19:55.743. After it the library shows Characters (1), "Small 0", 2 chats (a16_3, 11:20).
- `logcat -d -s KeepAliveService` (legA.logcat.txt is the full dump, 12528 lines):
```
11:09:14.057 Start accepted
11:12:45.133 Restore line shown
11:19:53.160 Restore line ended
11:19:55.743 Instance gone
```
- Copy-phase duration shown to ended: 11:12:45.1 to 11:19:53.2 = 428 s (about 4.5 MiB/s for 1953 MiB).
- dumpsys power during the copy (legA.power.log, 12 samples 11:12:49..11:15:xx, full lines kept host side): `PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ... LONG (uid=10500 pid=32045 ...)` present in every sample read (e.g. ACQ=-1m47s at 11:14:32, -2m0s at 11:14:45).
- logcat keyword counts over the whole Leg A dump (not only the window): `chromium` 39, `Render process` 0, `onRenderProcessGone` 0, `lowmemorykiller` 0, `Killing` 14 (all other packages, `empty #NN`, e.g. com.sec.penup), `died` 8 (binderDied lines of other packages), `page start` 1, `Instance gone` 1. No crash event (events log: no Inspector/Target.targetCrashed).
- performance.memory.usedJSHeapSize series (legA.mem.log): 27,600,000 constant from 02:06:23Z to 02:19:46Z (every 5 s).
- Invoke command names: not observable (Collector). logcat plugin commands for Leg A: `path:getDataDir` x104, `fs:getFileDescriptor` x2.
- Last 30 console/exception lines before a reload: none exist (no reload before the end; 0 console lines).

## LEG B: sealed PILOT restore (pilot-sealed.rtb, 313,447,531 B, 30,000 files)
Commands as Leg A (My Files row at y 1945), `shell logcat -c` before the share, share tap 11:25:07.
- Confirm 1 "Restore pilot-sealed.rtb? ..." (b04); password card (b05) and the same password (b06); OK 11:26:07; older-backup confirm (b07: "current data was saved at 11:19:58"), YES 11:26:30; large-count confirm (b08): "This backup holds 30000 files. Because of the number of files, importing it on this phone may take a long time. Keep the app open until it finishes. ... about 0.9 GB of free space ... About 101.8 GB is free ..."; YES 11:26:57.7.
- Copy card: 36.0 MiB / 292.9 MiB at 11:27:10 (b09). `logcat -d -s KeepAliveService`:
```
11:25:15.112 Start accepted
11:27:16.130 Restore line shown
11:28:05.176 Restore line ended
11:28:05.687 TtsHost: page start
11:28:06.863 Instance gone
```
  Restore line shown to ended: 49.0 s.
- Restore result in the library (b11, 11:28): Characters (1), "Small 0", 2 chats, Token activity empty (appearance same as after Leg A).
- Collector frameNavigated: 02:28:05.986Z (the end-of-restore reload). No console lines, no exceptions, no crash.
- Plugin commands in logcat for Leg B: `path:getDataDir` x69, `fs:getFileDescriptor` x2. Invoke names `native_rtb_restore_*` and `put_assets_batch_b64`: NOT observable (see Collector).

Needle search for THIS file's key (pilot-needles.json; counts only; no line printed). Sources: logcat -d (all buffers the guard allows, legB.logcat.txt, taken after the restore), `dumpsys notification` read mid-copy (11:27:19, 367,912 B) and again after the restore (both files deleted after counting), console host file (none exists, 0 console lines recorded). Tool: needles.mjs (byte-level search, key 32 bytes from `payloadKey.hex` / `.base64`).

| needle | logcat -d | dumpsys notification (mid-copy) | dumpsys notification (after) | console file |
|---|---|---|---|---|
| payloadKey hex lowercase | 0 | 0 | 0 | no console lines |
| payloadKey hex uppercase | 0 | 0 | 0 | no console lines |
| payloadKey base64 standard | 0 | 0 | 0 | no console lines |
| payloadKey base64url | 0 | 0 | 0 | no console lines |
| first 16 hex chars lowercase | 0 | 0 | 0 | no console lines |
| first 16 hex chars uppercase | 0 | 0 | 0 | no console lines |
| password | 0 | 0 | 0 | no console lines |
| `sealed-auth` | 0 | 0 | 0 | no console lines |
| `The native restore refused the sealed file` | 0 | 0 | 0 | no console lines |

Leg A key search (long-needles.json) was NOT run: no key search was requested for Leg A and the needles for the long file were not applied. (Not run.)

## LEG C: PLAIN LONG restore with reload mid-copy (long.rtb, 2,089,491,008 B)
Fixture push verdict=pass (device SHA-256 verified by the script). Collector reload trigger and a counter watcher (watch.mjs, reads only the "N MiB / 1953.0 MiB" text) were armed at 600 MiB.
Attempt 1: share tap 11:32:26.9; confirm 1 (c04); YES 11:32:43.5; older-backup confirm (c05: "current data was saved at 11:28:09"); YES 11:33:13.7. The card went to the "Loading... / Opening storage 1/7" splash (c06, 11:33:39) and the library (c07). Collector: `frameNavigated` 02:33:37.147Z (11:33:37.1). Logcat: `Start accepted` 11:32:43.713, `TtsHost: page start` 11:33:37.076, `Instance gone` 11:33:38.511; no `Restore line shown`. About 23.4 s from the YES to `page start`. No large-count confirm and no copy counter ever appeared (watcher read `none` throughout). No console lines, no exceptions, no crash event. usedJSHeapSize 76,600,000 constant 02:33:20Z to 02:33:55Z. Logcat just before the page start: `AudioTrack: stop(202): called with 426036 frames delivered`, `chromium: ASR: No room in socket buffer ... Broken pipe`, a notification id 7421 posted at 11:33:36.999 and removed 11:33:38.5. Plugin commands in that dump: `path:getDataDir` x61, `fs:getFileDescriptor` x1. Library afterwards: "Small 0", 2 chats, unchanged.
Attempt 2 (same fixture, logcat -c first): share tap 11:34:xx; YES1 11:35:04.1; older-backup confirm (c11: "current data was saved at 11:33:41"); YES2 11:35:32.4. Collector `frameNavigated` 02:35:49.788Z; logcat `Start accepted` 11:35:04.234, `TtsHost: page start` 11:35:49.711, `Instance gone` 11:35:50.715; no `Restore line shown`. 17.3 s from YES2 to page start. Screens c12_1..c12_8 (11:35:37..11:36:12), library "Small 0" 2 chats at the end (c12_8). Plugin commands: `path:getDataDir` x59, `fs:getFileDescriptor` x1. Same AudioTrack stop line (363156 frames) at 11:35:49.684.
- The in-copy Page.reload, the reattach card wording, a Cancel/Stop button on it, nativeImport lock during the reattach, and the restore completing after the reload: NOT RUN (no copy phase in either attempt).
- Difference seen between Leg A/B (copy started) and Leg C (page reload before the copy): the phone's current data at the older-backup YES was newer than the backup in all three; Leg A started from an empty profile, Legs B and C from a profile that already held a restored "Small 0". I did not test whether this is the cause (a `pm clear` run was not requested).

## End of run
- Fixtures removed: long-sealed.rtb, pilot-sealed.rtb, long.rtb (fx-remove-A/B/C result.json, verdict=pass each).
- Collector and watcher processes stopped. `forward --remove tcp:6271` exit 0; `forward --list` empty (exit 0).
- net-status end: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` end: empty (exit 0). No Wi-Fi window opened.
- Helper `end` NOT run. Lease NOT released; last renew just before the end checks: granted.
- Phone left with the debug app installed, in the foreground on the library.

## Disclosures
- No guard refusals, no stray input. Taps only on the app, My Files, the share sheet and the app's password keyboard (keys tapped by coordinates, symbols layer used for `-` and digits).
- Token never printed or written by me (host scripts read it from nr5\tok-p1.txt, existing file; the brief's text carried it in the command lines of renew and helper calls issued by me, as the brief instructs).
- A host-side `dumpsys power` sample file (legA.power.log) holds long wake-lock lines; no secrets in it.
- Files in the run folder: a01..a16_3, b01..b11, c01..c12_8 (png), timeline.log, legA.*, legA2.*, legC.watch.log, legA.logcat.txt, legB.logcat.txt, legC1.logcat.txt, legC2.logcat.txt, legB.needles.txt, collector.mjs, watch.mjs, needles.mjs, probe*.mjs, g.ps1, shot.ps1, renew.ps1, keys.json, adb-commands.log, census-*.txt, reset-start-evidence.md, fx-push-A/B/C, fx-remove-A/B/C.
