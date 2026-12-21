STATUS: PARTIAL. Ran D11, D4 (default voice), D14 (permanent-GAIN source only), D10 attempted (blocked in UI, OWED), D12 OWED. No audio can be heard: every speech claim is app state, dumpsys audio, logcat, screenshots.

# Run B result (rowsweep3), Note 9 phone 1 (29f3cde9193f7ece), pinned APK, Wi-Fi off

Run dir: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep3\runB. All adb through adbg (wrapper g.ps1 forwards args in the template form; no token inside). Token never written. Lease renewed before steps (status granted each time).

## Start
- Helper start with --apk/--apk-sha256: status ok, removedHelpers [] stranded []. Installed with `install -r` (data not cleared), but the app opened as a fresh empty profile ("No saved data was found" notice, s01.png), so all setup was redone.
- `net-status` -> `wifi_enabled=off associated=no validated=no`. `reverse --list` -> empty. `reverse tcp:6270 tcp:6270` -> 6270, exit 0 (served by my scratch https mock mock2.mjs, own port, no relay). `forward tcp:6271 localabstract:webview_devtools_remote_18564` exit 0.
- Setup done by CDP DOM clicks/value sets (in-app, synthetic): connection Custom endpoint https://127.0.0.1:6270/v1 key synthetic-key-0001, model Mock model, task preset Synthetic Preset, assistant Synthetic Assistant, persona text, Voices-on-device connection "Device speech conn" plus two voices (default voice; ko-KR-default). Assistant Voice = the default-voice entry, Read replies On demand.
- Disclosed input slips (own app only, no other app): my set helper wrote the text "Device voice" and later "Hello. This is how I sound." into the assistant's Language field and cleared the test-voice text; first Read aloud (07:50:01) therefore ran with Language = "Hello. This is how I sound." and showed the notice "This device has no voice data for this language..." with a "Speech settings" button; engine log then: `SamsungTTS: [IsAvailable] null-null-null is LANG_NOT_SUPPORTED` x2, no focus request, no AudioTrack (b: d4ko-logcat.txt, s05.png). I cleared Language (verified empty via CDP) and reran. That first attempt is NOT counted for D4. Also a stray "Say ko" went into a non-message input once and was cleared. The voice entries show a UUID instead of a name in the picker (names were not saved because of the same mis-indexed set; observation only).

## D11 - typeof through CDP
`node Agents\Tools\device\cdp.mjs 6271 -e "JSON.stringify({host: typeof __risuTaniumHost, tts: typeof speechSynthesis, vis: document.visibilityState})"` -> `{"host":"object","tts":"undefined","vis":"visible"}` (exit 0).

## D4 - Korean and mixed Read aloud (default voice entry "The device's default voice")
Language field empty. Mock replies set by ctl file; Hybrid conversation, Read aloud via CDP click on the button.
Korean ("안녕하세요. 이것은 합성 테스트입니다."): `shell date` 07:50:52, Read aloud at ~07:50:53. Files d4ko2-dumpsys.txt, d4ko2-logcat.txt, s06.png.
- dumpsys audio: focus stack entry pack io.github.yor42.risutanium TtsHost, `gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS`; requestAudioFocus 07:50:53:175; AudioTrack piid 503 uid 1000 started 07:50:53:269, stopped 07:50:56:707; abandon (logcat) 07:50:57.119.
- logcat (Samsung engine, pid 25501): `SamsungTTS: [Synthesize] request = ko-KR-default`; `[LoadLanguage] : kor-KOR-[f00]`; `[Synthesize] kor-KOR-f00 Speed[100] Pitch[100] ... Caller[10496-io.github.yor42.risutanium]`; generation 3.38 s. The `[Synthesize] text =` line is encoded gibberish (not readable).
Mixed ("Hello 안녕하세요 world 테스트"): `shell date` 07:51:14, Read aloud (second Read aloud button, the mixed reply; chat text read back via CDP confirms the mixed reply). Files d4mix-dumpsys.txt, d4mix-logcat.txt, s07.png.
- Same focus entry; requestAudioFocus 07:51:14.981; piid 511 started 07:51:15:023, stopped 07:51:18:005. logcat: `onGetDefaultVoiceNameFor : kor-KOR-default = ko-KR-default`, `[Synthesize] request = ko-KR-default`, `[LoadLanguage] : kor-KOR-[f00]`, generation 2.92 s.
Signals that NAME the language/voice: the engine log lines `[Synthesize] request = ko-KR-default`, `[LoadLanguage] : kor-KOR-[f00]`, `kor-KOR-f00` (Samsung SMT, the engine process, not the app). Signals that do NOT: dumpsys audio (usage SPEECH, uid 1000 track, no language), the app's TtsHost tag (only `page start` seen; no tts.speak line in logcat; the app logs no language/voice), the screenshots. Observation: for the mixed text the engine also used ko-KR-default (no English voice chosen). The voice picker selection was the default-voice entry (the UI picker, s02.png); the engine's ko-KR choice was therefore made by the default-voice resolution (engine/app), not by picking a Korean voice. Korean-voice-entry selection and English-only text were not run (time).

## D10 - engine disable then enable: OWED (stopped at the UI)
- `shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:com.samsung.SMT` -> exit 0; screenshot s08.png: page "애플리케이션 정보" for 삼성 TTS 엔진 (Samsung TTS engine). The Disable button (사용 중지) is greyed out; only 강제 중지 (Force stop) is active. I tapped nothing.
- Row stopped: the engine cannot be disabled from the UI. Engine never disabled; read-back `shell pm list packages com.samsung.SMT` -> `package:com.samsung.SMT`. Returned to the app with `am start -n ...MainActivity`. No disabled-state notice or voice list observed. OWED.

## D12 - TalkBack: OWED
The only recipe found (Agents/device-briefs/dq-r6-android-system.md) needs `settings put secure enabled_accessibility_services` / `accessibility_enabled` forms, which are not in this brief's allowed guard forms. No safe recipe inside the brief; not attempted. TalkBack was never turned on (settings untouched).

## D14 - ducking: OWED for the may-duck premise; permanent-GAIN observation recorded
- Source: 40 s 440 Hz wav made on the PC, pushed with fixture-push.ps1 -Serial 29f3cde9193f7ece (pass), played via `shell am start -a android.intent.action.VIEW -t audio/wav -d file:///sdcard/Download/rs3tone.wav` (guard passed, exit 0), opened the phone's own Samsung sound picker/player (s09.png: overlay "rs3tone.wav" over the app). Volume and ringer untouched (status bar shows mute icon; ringer muted as in B3).
- Before (d14-1-reading.txt, ~07:52:10): our entry GAIN_TRANSIENT_MAY_DUCK / PAUSES_ON_DUCKABLE_LOSS, loss none, reading in progress (piid 519 started 07:52:07:362).
- Player: pack com.samsung.android.app.soundpicker, `gain: GAIN` (permanent, not may-duck), uid 10239, started 07:52:11:101. logcat: 07:52:11.099 its requestAudioFocus; 07:52:11.100 `AudioManager: dispatching onAudioFocusChange(-1) to ...TtsHost...` (AUDIOFOCUS_LOSS); our track piid 519 stopped 07:52:11:102; our abandonAudioFocus 07:52:11.105 (6 ms after the loss). CDP at that time: visibilityState `hidden` (the player overlay took the foreground).
- After: Back once and `am start` MainActivity; player piid 527 paused/stopped 07:52:32-33; dumpsys d14-3-after.txt: 0 `gain:` lines (focus stack empty); app visible.
- Observation: a permanent GAIN request stopped our reading and released our focus within ~6 ms of the loss callback; no duck/pause (resume) behaviour for a may-duck source was observed, because no may-duck source could be produced with the guard-allowed forms (the built-in player requests GAIN). May-duck premise: UNVERIFIED/OWED. Pushed wav removed by name (`fixture-push.ps1 ... -Remove`, pass).

## End
- `forward --remove tcp:6271` exit 0; `reverse --remove tcp:6270` exit 0; `reverse --list` empty; `forward --list` empty; scratch mock (pid 54236, started by me) stopped.
- `net-status` -> `wifi_enabled=off associated=no validated=no`.
- Engines: `package:com.samsung.SMT` present, nothing disabled. TalkBack never on.
- Residual in app: synthetic connection/preset/assistant/voices, Utility conversation "Say ko", Hybrid conversations with ko/mixed/long messages.

## Rows run / not run
Ran: D11 (pass-observation), D4 (default-voice leg), D14 (permanent-GAIN only). Not run: D10 (OWED, Disable greyed), D12 (OWED, no safe recipe). No exit 89/92/93/95/97 seen. No input in another app.
