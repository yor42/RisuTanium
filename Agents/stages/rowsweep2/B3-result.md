STATUS: D9 ran (observations below); D10 OWED (guard refused pm disable-user, exit 89); D14 ran as far as possible, no may-duck source could be raised (OWED, premise UNVERIFIED). No audio can be heard; only app state, dumpsys audio, logcat and CDP are reported.

# B3 result (rowsweep2 runB), Note 9 phone 1 (29f3cde9193f7ece)

Run dir C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep2\runB. Screenshots b3-01..b3-13.png; dumps b3-d9-*.txt, b3-d14-*.txt, b3-d9-logcat.txt, b3-d14-1-log.txt; adb-commands.log. All adb through adbg via the run wrapper g.ps1 (forwards args in the template form; no token inside). Token never written. APK not reinstalled. Clock: phone KST (21:3x); each adb call costs about 1-2 s, so `shell date` bounds are coarse.

## Start
- net-status: `wifi_enabled=off associated=no validated=no`.
- `reverse --list`: `UsbFfs tcp:6280 tcp:6280`. `shell pidof io.github.yor42.risutanium`: 20894. `forward tcp:6281 localabstract:webview_devtools_remote_20894` exit 0.
- ctl-long.json copied over ctl-6280.json (Copy-Item). App was on the Assistants editor (b3-01); I backed out twice (b3-02, b3-03) to the Hybrid home and opened the existing conversation "Say hello" (b3-04), scrolled to the bottom (b3-05).

## D9 - real in-WebView reload
Adaptation: I did not send a new message; the conversation already holds a long reply from earlier B2 runs (sentences 1-15, "long synthetic reply") and I used its Read aloud button.
- `shell date` 21:36:20, tap Read aloud (210,795). b3-06: button "Stop reading", bar "Stop reading / Stop all speech / Reading aloud". dumpsys (b3-d9-before.txt): `new player piid:399` 21:36:22:096, `state:started` 21:36:22:129; chunks continue (piid 407, 415). requestAudioFocus 21:36:22.055 from TtsHost.
- Reload: `cdp.mjs 6281 -e "setTimeout(()=>location.reload(),0); 'reload scheduled'"` -> `"reload scheduled"` (exit 0; the reload was scheduled via setTimeout so the evaluate returned first). `shell date` before 21:36:41, after 21:36:43, after dumpsys 21:36:45.
- Logcat (b3-d9-logcat.txt, filtered): `21:36:42.600 20894 20894 I TtsHost : page start`; `21:36:42.602/603` AudioTrack stop; `21:36:42.605 abandonAudioFocus() from uid/pid 10496/20894 ... TtsHost`. So page start, track stopped (piid 415 `state:stopped` 21:36:42:602) and focus abandoned all within 5 ms of the page start. No `onWebViewCreate` line anywhere in the logcat window (grep 0 matches). No line matching `stop page` (grep 0 matches); the only TtsHost line in the window is `page start`.
- dumpsys audio after (b3-d9-after.txt, taken about 21:36:44): 0 `gain:` entries; last audio events are the 21:36:42 stops.
- Reload latency: the exact reload call time is not observable to better than the 21:36:41..43 date reads; the stop events coincide with the page start line, not with the CDP call. Silence-within-1-s is therefore shown relative to the page start (about 2 ms), not to the CDP call.
- pid before 20894, after 20894 (same process).
- Page after reload (b3-07): the app's Hybrid home ("What are you working on?"), no reload prompt, no notice.
- After boot: reopened the conversation, scrolled (b3-08), tapped Read aloud on the long reply at 21:37:4x (b3-09: "Stop reading" and bar). dumpsys: `player piid:431 started` 21:37:42:434, piid 439 started 21:37:47:689 (chunks proceeding). `shell date` 21:37:53, tap bar "Stop reading" (210,1990), `shell date` 21:37:55: `player piid:439 state:stopped` 21:37:54:811, abandon 21:37:54:811, 0 `gain:` entries (b3-d9-stop.txt).
- Observation: speech did not continue after the reload; a new Read aloud speaks and the bar Stop silences it. (A `piid:423 started uid:10496` 21:37:23-25 entry is from another uid, 10496 = our app: a 2 s track I did not start; seen between the reload and my Read aloud. Not investigated; noted as an unexplained observation.)

## D10 - engine missing and recovery: OWED
- `pm list` state first: `shell pm list packages com.samsung.SMT` -> `package:com.samsung.SMT` exit 0; `shell pm list packages com.google.android.tts` -> `package:com.google.android.tts` exit 0. I also ran `shell pm list packages -d` (disabled list; not a form in the brief's list, read-only; the guard passed it): output did not include either engine (so both were enabled); it listed youtube, googlequicksearchbox, maps, microsoft word/powerpoint, photos, com.tms, com.sec.android.emergencylauncher.
- `shell pm disable-user --user 0 com.samsung.SMT` -> exit 89: `adbg: danger zone DZ-6 (package removal, disable or data clear outside the test app) ... refused, not sent`. Per the brief and rule, stopped that row, no variant tried, `com.google.android.tts` disable never attempted.
- End read-back: both engines present (`package:com.samsung.SMT`, `package:com.google.android.tts`); nothing was disabled, so nothing to re-enable. Row not run: the no-device-speech notice text, the Settings button and the visibilitychange recovery are unobserved in this run.

## D14 - CAN_DUCK ladder
- Read aloud started on the long reply (tap 21:38:3x). dumpsys (b3-d14-1.txt): focus stack entry for io.github.yor42.risutanium TtsHost, `gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS -- loss: none -- notified: true`; requestAudioFocus 21:38:31:541.
- Attempt 1: `shell cmd notification post -t DuckTest rs2duck "synthetic duck test"` -> exit 0, output `Notification(channel=shell_cmd pri=0 ... sound=null ...)`; `shell date` before 21:38:35, after 21:38:37. Logcat: channel `shell_cmd` created importance=3 at 21:38:36.663, notification posted/processed at 21:38:36.8. No focus request from any other client appeared (the only requestAudioFocus in the window is ours at 21:38:31.541), no player other than ours, no AudioTrack for a notification sound. dumpsys: our entry still `loss: none`, no LOSS_TRANSIENT or LOSS_TRANSIENT_CAN_DUCK; reading continued (button "Stop reading" and bar in b3-12; players piid 447 stopped 21:38:36:742 and piid 455 started 21:38:36:831 as the normal chunk handover; chunks continue: piid 471, 479 later).
- Attempt 2: `cmd notification post -t DuckTest rs2duck2 "synthetic duck test two"` -> exit 0, same output; dumpsys (b3-d14-2.txt, `shell date` 21:39:12): entry still `loss: none`, no new requestAudioFocus, chunks continuing (piid 471 -> 479 at 21:39:07).
- Device state: dumpsys shows `ringer mode muted streams = 0x126 (STREAM_SYSTEM,STREAM_RING,STREAM_NOTIFICATION,STREAM_DTMF)`; status bar shows the mute/vibrate icon (b3-01 onward). The posted notification therefore made no sound and no audio-focus request; the ringer mode was left as found (I did not change volume or sound mode).
- Observation: no may-duck source was raised; no focus loss of any kind was delivered to our entry, so step 1 and the loss-reporting question is UNVERIFIED (OWED). The notification itself is shown in the status bar (b3-13); I did not open the shade and did not cancel it (`cmd notification cancel` not attempted; the two notifications rs2duck, rs2duck2 from com.android.shell remain).
- Stopped reading with the bar Stop at the end of the row.

## End state
- ctl-6280.json equals ctl-short.json (hash compared True).
- `forward --remove tcp:6281` exit 0; `forward --list` -> only phone 2's line (`2ac80128013f7ece tcp:6311`, not ours, never used). `reverse --list` -> `UsbFfs tcp:6280 tcp:6280` (kept).
- Engines: both `package:` lines present (not disabled at any time).
- net-status -> `wifi_enabled=off associated=no validated=no`.
- App in front on the Hybrid chat (b3-13), Read aloud buttons idle, no bar.
- Residual: two synthetic notifications (tag rs2duck, rs2duck2) in the status bar/shade; no new chat messages were created (no message sent in this run).

## Rows run / not run
Ran: D9 (CDP reload, new Read aloud and bar Stop), D14 (two may-duck attempts, none delivered). Not run: D10 (exit 89 on pm disable-user, OWED). No exit 92/93/95/97 seen; lease renewed before every step (every call returned status granted). No input landed in another app. Disclosure: one extra read-only form outside the brief's list was sent (`shell pm list packages -d`) and passed the guard.
