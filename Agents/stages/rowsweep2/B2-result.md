STATUS: ran D5, D6, D7 (HOME and POWER), D7b, D8 on Note 9 phone 1 (29f3cde9193f7ece). No audio can be heard; only app state, dumpsys audio, logcat and CDP are reported.

# B2 result (rowsweep2 runB)

Run dir: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep2\runB. Screenshots b2-01..b2-39.png, adb-commands.log, dumpsys captures b2-d5-*.txt, b2-d7-*.txt, b2-d7b-*.txt, b2-d8.txt, b2-end.txt. All adb through adbg via the run's wrapper g.ps1 (forwards args to adbg in the template form; no token inside). Build not reinstalled. Token never written. Phone clock vs PC (mock log, UTC+9) agree to about 1 s.

## Start
- `net-status` -> `wifi_enabled=off associated=no validated=no`.
- `reverse --list` -> `UsbFfs tcp:6280 tcp:6280`. `forward --list` -> one line for another serial (phone 2, tcp:6311), never used.
- `shell pidof io.github.yor42.risutanium` -> 20894. `forward tcp:6281 localabstract:webview_devtools_remote_20894` exit 0.
- ctl-long.json copied over ctl-6280.json (PowerShell Copy-Item).
- App was already in the Hybrid chat (b2-01). I went Utility > Manage presets > Assistants > the existing assistant > Voice section.

## D5 - After each reply, auto reading, bar Stop
- Read replies changed On demand -> After each reply (popup b2-09, result b2-10).
- Opened the existing Hybrid conversation "Say hello" (not a new one), typed "Say long", Send at 21:25:45 (b2-15). Mock log: `12:25:45.015Z ARRIVE`, `12:25:45.017Z status=200 DONE text`.
- 5 s later (b2-16, `shell date` 21:25:50): the new reply shows a "Stop reading" button, Send greyed, and a bar at the bottom with "Stop reading" / "Stop all speech" / "Reading aloud". Status bar shows an extra small icon. I never tapped Read aloud: reading started by itself.
- `shell dumpsys audio` (b2-d5-during.txt) while reading: `requestAudioFocus() ... callingPack=io.github.yor42.risutanium req=3 flags=0x2` at 21:25:46.291; focus stack entry `pack: io.github.yor42.risutanium ... TtsHost$$ExternalSyntheticLambda4 ... gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS -- loss: none -- notified: true -- uid: 10496 ... usage=USAGE_MEDIA content=CONTENT_TYPE_SPEECH`. AudioTrack (uid 1000, Samsung engine): new player piid:343 at 21:25:46.312, state:started 21:25:46.335; each chunk gets its own track (piid 343, 351, 359 seen by 21:26:04).
- Stop: `shell date` 21:26:03, tap on the bar's "Stop reading" (210,1990), `shell date` 21:26:04. `dumpsys audio` (b2-d5-after.txt): `player piid:359 state:stopped` 21:26:04:011 and :015; `abandonAudioFocus()` 21:26:04:012 from our TtsHost client. Focus stack: no `gain:` line, "Audio Focus stack entries (last is top of stack):" empty. The tap happened between the 21:26:03 and 21:26:04 date reads, so stop and abandon followed the tap by at most about 1.0 s (date has 1 s resolution). b2-17: button back to "Read aloud", bar gone, no notice.
- Observation: auto reading started with no tap; Stop released focus and the track.

## D6 - focus flags and no entry after
- During reading (b2-d5-during.txt, 21:25:50): `gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS` present (1 entry).
- Immediately after the bar Stop (b2-d5-after.txt, dumpsys taken the same second as abandon 21:26:04.012): 0 `gain:` entries, stack empty.
- Same absence after HOME (b2-d7-home.txt: 0 entries, abandon 21:26:30:756), after POWER (b2-d7-power2.txt: 0 entries) and at the end (b2-end.txt: 0 entries).
- Not measured: natural end of a ctl-long reading to the last chunk (I stopped every long reading). B1 D3 showed abandon 0.45 s after the AudioTrack stop on natural end for the short test text.

## D7 - HOME and POWER while speaking
Read aloud tapped on the long reply at about 21:26:21; b2-18 shows "Stop reading" and the bar; `requestAudioFocus` 21:26:21:644, new player piid:367 at 21:26:21:716, started 21:26:21:739.
- HOME: `shell date` 21:26:29, `shell input keyevent KEYCODE_HOME`, `shell date` 21:26:30. `dumpsys audio` (b2-d7-home.txt): `player piid:375 state:stopped` 21:26:30:754; `abandonAudioFocus()` 21:26:30:756; 0 `gain:` entries. So stop and abandon came between about 0.75 and 1.75 s after the key event (1 s date resolution plus adb call latency; the current chunk piid 367 -> 375 rolled over at 21:26:26:9 as normal). CDP while hidden: `document.visibilityState` = "hidden" (exit 0). b2-19: launcher wallpaper.
- Return: `shell am start -n io.github.yor42.risutanium/.MainActivity` -> "Warning: Activity not started, its current task has been brought to the front". CDP visibilityState "visible". b2-20: button reads "Read aloud", no bar, no visible notice. DOM check: one `role=status` element with class `sr-only` (1x1 px, clipped) containing "Stopped reading"; no other status/alert text visible.
- POWER: new Read aloud at about 21:27:00 (requestAudioFocus 21:27:01:080, piid:383 started 21:27:01:155; b2-21 shows reading). `shell date` 21:27:04, `shell input keyevent 26`, `shell date` 21:27:05. First dumpsys (b2-d7-power.txt, taken 21:27:05-06) still showed the focus entry and started track (no stop yet). Second dumpsys (b2-d7-power2.txt, 21:27:11): `player piid:383 state:stopped` 21:27:06:084, `abandonAudioFocus()` 21:27:06:101, 0 `gain:` entries. So stop and abandon were between about 1.1 and 2.1 s after the key event. CDP visibilityState "hidden" while the screen was off.
- KEYCODE_WAKEUP, 2 s later: CDP "visible"; b2-22 shows the app in front (no lock screen), button "Read aloud", no bar, no visible notice. No am start needed.
- Observation (kept apart from interpretation): the HOME stop is inside about 1.75 s and the POWER stop between 1.1 and 2.1 s by this clock, so the 1 s bound in the plan is neither shown nor refuted by 1 s resolution timing; the first POWER dumpsys one second after the key still listed the focus entry.

## D7b - reply finishes while hidden
Read replies still After each reply, ctl-long.json.
- Attempt 1 (plain order): typed "Say hidden", `shell date` 21:27:38, tap Send, immediately `KEYCODE_HOME`. Mock log `12:27:37.758Z ARRIVE ... DONE`. The reply arrived and auto reading began BEFORE the app was hidden: `requestAudioFocus` 21:27:38:954, piid:391 started 21:27:38:996, then stopped 21:27:39:658, `abandonAudioFocus` 21:27:39:659 (hide stopped it, 0.7 s after start). So this attempt does not test "finishes while hidden" because the mock answers within milliseconds. Return (b2-24): "Read aloud", no notice.
- Attempt 2 (adaptation, named): typed "Say hidden two" into the textarea, `KEYCODE_HOME`, CDP showed `{"vis":"hidden","ta":"Say hidden two"}`, then the Send button was clicked through CDP (`b.click()` on the button whose text is "Send", result "clicked", 21:28:10) while the page was hidden. This is a CDP click, not a finger tap.
  - Mock log `12:28:09.908Z ARRIVE`, `12:28:09.921Z status=200 DONE text`.
  - 5 s later, still hidden (b2-d7b-hidden2.txt, 21:28:24): no `requestAudioFocus`, no `new player`, no `state:started` with a 21:28 time stamp, 0 `gain:` entries. `logcat -d -s TtsHost:V` shows only the old `21:07:44.056 page start`. CDP text tail shows "Stopped reading" (the sr-only status). The last audio event in the log remains the 21:27:39 stop from attempt 1.
  - Return (`am start` same warning as before), b2-25 and b2-d7b-return.txt: button "Read aloud", no bar, no visible notice, token count 40 (reply stored), 0 `gain:` entries, no new AudioTrack after the return. Filtered logcat (`logcat -d`, grep TtsHost / tts.speak / TextToSpeech): no `tts.speak` or TtsHost line after the hide; the only matches were pre-existing `MediaFocusControl` lines of attempt 1 (request 21:27:38.954, abandon 21:27:39.659) and two `ContextImpl` warnings from the Samsung engine at 21:27:38.962 and 21:27:39.658 (attempt 1).
- Observation: with the reply arriving while hidden, nothing spoke, before or after the return.

## D8 - is-IS notice
- Restored Read replies to On demand first (b2-28/29), then Language field typed `is-IS` (b2-29, committed on blur; re-opened later, still is-IS, b2-36).
- ctl-short.json copied over ctl-6280.json. In the Hybrid chat sent "Say short"; reply "Synthetic reply one". `shell date` 21:30:10, tapped Read aloud, 2 s later (b2-33): button still "Read aloud" (no Stop, no bar) and, under it, the notice "This device has no voice data for this language. Install it in your device's speech settings, or choose another voice." with a button "Speech settings".
- `dumpsys audio` (b2-d8.txt) 2 s after: no `requestAudioFocus`, no `new player` with a 21:30 time stamp, 0 `gain:` entries.
- Tapped "Speech settings" (b2-34): the system page titled "글자 읽어주기" (Samsung Text-to-speech settings: default engine "삼성 TTS 엔진" with a gear, language "시스템 언어 사용", speed and pitch sliders, 재생 and 초기화 buttons). It is a TTS settings page, not a forbidden Settings area; I touched nothing on it and pressed `KEYCODE_BACK` once (b2-35: back in the app, same notice still shown; CDP visible).
- Restored Language to empty (tap field, KEYCODE_DEL x6, blur; b2-37). Reopened the assistant (b2-38/39): Language empty, Read replies On demand.

## End state
- ctl-6280.json equals ctl-short.json (hash compared: True).
- Assistant: Read replies On demand, Language empty. Quick Chat untouched (On demand). Voice unchanged ("Device voice · this device"). The Name field of the assistant reads empty in the editor (seen from b2-06 on, before my edits to anything; not touched by me).
- `forward --remove tcp:6281` exit 0; `forward --list` -> only phone 2's line. `reverse --list` -> `UsbFfs tcp:6280 tcp:6280` (kept). `net-status` -> `wifi_enabled=off associated=no validated=no`.
- App in front on the Assistants editor (b2-39).
- Residual conversation data: the Hybrid conversation now has extra synthetic messages ("Say long", "Say hidden", "Say hidden two", "Say short" and mock replies). Not removed.

## Rows run / not run
Ran: D5, D6 (stop path, HOME, POWER, end), D7 (HOME and POWER), D7b (two attempts, second via CDP Send click), D8. Not run: natural end of a long reading for D6; D9-D14 (not in this brief).
No lease lapse, no guard refusals (no exit 89/92/93/95/97), no input in another app, no Wi-Fi/Settings areas opened other than the TTS settings page reached through the app's button.
Input slips: none outside our app. One extra tap on the assistant list item while navigating back (harmless, re-selected the same assistant).
