STATUS: ran Setup S, D1, D2, D3, D4, D11 on Note 9 phone 1 (29f3cde9193f7ece). No audio can be heard; sound is inferred only from app state and dumpsys audio.

# B1 result (rowsweep2 runB)

Run dir: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep2\runB (screenshots b1-01..b1-74.png, adb-commands.log, dumpsys captures b1-d3-*.txt, b1-d4*.txt, g.ps1 = my wrapper that only forwards args to adbg with the template form).
Installed build: not reinstalled (as briefed). Token never written.

## Row 0 - start state
- `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0)
- `reverse --list` -> empty. `forward --list` -> one line for ANOTHER serial: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (phone 2, not mine; never used).
- `shell pidof io.github.yor42.risutanium` -> exit 1 (not running). Launch via `shell am start -n io.github.yor42.risutanium/.MainActivity` ok. Fresh empty profile (notice "No saved data was found...", then onboarding); I tapped OK and "Skip setup" (language English chosen first). Screens b1-01..b1-04.
- Sweep of front-picker not applicable (no SAF rows).

## Setup S
- `reverse tcp:6280 tcp:6280` -> exit 0 (later `reverse --list` shows `UsbFfs tcp:6280 tcp:6280`).
- Menu > Settings > Connections > Add connection > Custom endpoint; URL `https://127.0.0.1:6280/v1`, key `synthetic-key-0001` (masked in UI), saved (b1-08..b1-12). Opened the connection, Add model: name "Mock model", Model ID `mock-model`, format OpenAICompatible shown (b1-14..b1-17).
- Utility > Create a task preset: name "Synthetic Preset"; model picker > Custom models > "Mock model / Custom endpoint" (b1-25..b1-29). There is no "Set current" control in the preset editor; the preset is chosen per conversation ("Task preset" dropdown showed Synthetic Preset in the Utility conversation, b1-56).
- Observation: a "Voice" section is NOT under Settings > Display & Audio; it is in Utility > Manage presets > Assistants tab > assistant detail ("Voice" heading, b1-37/b1-38). I created an assistant (New assistant > Blank > preset Synthetic Preset > Create assistant; b1-33..b1-35).
- Voices on this device dialog (b1-39..b1-47): Add connection, Kind = Device speech (default), name "Device speech conn", Save; Add voice: name "Device voice", connection Device speech conn, voice "The device's default voice", Save. Assistant Voice select: options Not set up / Off / Device default (not set) / "Device voice · this device"; chose the last (b1-48). Read replies then showed "On demand" and Quick Chat "On demand" without my touching them (b1-49: popup lists Off / On demand / After each reply; I kept On demand).
- Read aloud button: exists only in the Hybrid conversation view (src UtilityScreen: shown when hybrid and assistant bound). A plain Utility conversation (tried first, reply "Synthetic reply one", b1-58) shows NO Read aloud button. To get Hybrid I typed persona text "A synthetic persona." into the assistant's Persona field (needed for Start Hybrid chat; UI-entered, synthetic), then Start Hybrid chat (b1-61..b1-63).
- Input slips (own app only, corrected in the UI): a tap at y=1760 hit a keyboard key and put a stray "g" in the model name field; I cleared and retyped it. An earlier tap (866,298) landed on empty area of the Connections screen. No input reached another app.

## D1 - engines
Commands (each via guard, exit 0):
- `shell cmd package query-services -a android.intent.action.TTS_SERVICE` -> "3 services found": #0 com.samsung.SMT / com.samsung.SMT.SamsungTTSService (priority 1000, enabled); #1 com.google.android.tts / ...GoogleTtsService (priority 100, enabled); #2 io.github.yor42.tbdriver / io.github.yor42.tbdriver.CaptureTts (priority 0, "tbdriver speech capture", enabled).
- `shell settings get secure tts_default_synth` -> `null`
- `shell settings get secure tts_default_locale` -> `null`
Observation: three engines installed and enabled; default synth/locale settings are unset (null).

## D2 - grouped voice list
The picker is the Voice select in the Add voice form ("Voices on this device", b1-45, b1-46; the list did not scroll further). Entries seen: "The device's default voice" (selected), then groups with entries:
- 영어(DEFAULT): en-US-default (eng-default)
- 영어(D01): en-US-SMTd01 (eng-x-lvariant-d01)
- 영어(F00): en-US-SMTf00 (eng-x-lvariant-f00)
- 한국어(DEFAULT): ko-KR-default (kor-default)
- 한국어(F00): ko-KR-SMTf00 (kor-x-lvariant-f00)
Group headings are localized by Android (Korean system locale) language + variant; the entries are indented under them. Observation only; no Google engine voices (e.g. en-us-x-*) appear, only Samsung-style names.

## D3 - English Test voice (Play then Stop)
Assistant detail, Test voice text "Hello. This is how I sound.", speaking rate 1.
Run 1 (Play, let finish):
- `shell date` 21:17:55; tap Play at 21:17:55-56. Screenshot b1-52 (during): Play greyed, Stop enabled; status bar shows an extra icon. `shell dumpsys audio` captured to b1-d3-during-dumpsys.txt. Filtered lines (during): audio focus stack entry `pack: io.github.yor42.risutanium ... TtsHost$$ExternalSyntheticLambda4 ... gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS -- loss: none -- notified: true -- uid: 10496 ... usage=USAGE_MEDIA content=CONTENT_TYPE_SPEECH`; event log `21:17:55:990 requestAudioFocus() ... callingPack=io.github.yor42.risutanium req=3 flags=0x2`.
- After (21:18:08, b1-53, b1-d3-after-dumpsys.txt): Play enabled, Stop greyed. Audio event log: `21:17:56:089 new player piid:311 uid/pid:1000/25501 AudioTrack USAGE_MEDIA CONTENT_TYPE_SPEECH`, `21:17:56:114 state:started uid:1000`, `21:17:59:171 state:stopped`, `21:17:59:177 releasing player`, `21:17:59:620 abandonAudioFocus()` from our TtsHost client; focus stack empty ("Audio Focus stack entries" with no entry).
Run 2 (Play, 1 s later Stop): 21:18:15:237 requestAudioFocus, piid 319 (uid 1000) started 21:18:15:317, tap Stop about 21:18:16.8: `state:stopped` x3 at 21:18:16:805-809, `releasing player` 21:18:16:809, `abandonAudioFocus()` 21:18:16:808 (b1-54 after: Play enabled, Stop greyed; focus stack empty).
logcat: `shell logcat -d -s TtsHost:V` -> only `21:07:44.056 I TtsHost : page start` (exit 0, guard allowed it; no tts.speak lines in that tag; `-s tts:V` empty).
What is proven: the app requested transient-may-duck focus with pause-on-duck flag, a uid-1000 (Samsung engine) AudioTrack started and stopped, focus was abandoned on end and on Stop, UI flipped Play/Stop. Not proven: audibility (no human listener; the device volume/mute state shows a muted-speaker status icon in the status bar in every screenshot).

## D4 - Korean and mixed Read aloud
- 21:20:15 copied ctl-ko.json over ctl-6280.json. Hybrid chat: sent "Say hello" (b1-64); reply Korean, 6 sentences (b1-65). Tap Read aloud (21:20:39-40): button became "Stop reading", bar appeared with "Stop reading" / "Stop all speech" / "Reading aloud" (b1-66, b1-67). dumpsys (b1-d4ko-dumpsys.txt): requestAudioFocus 21:20:40:171 (same GAIN_TRANSIENT_MAY_DUCK + PAUSES_ON_DUCKABLE_LOSS entry), AudioTrack piid 327 uid 1000 started 21:20:40:273. At ~21:20:52 I tapped "Stop all speech": stopped 21:20:52:919, abandonAudioFocus 21:20:52:922; UI back to "Read aloud" (b1-68). No notice appeared at any time (no 'language-unavailable' text seen); no "Stopped reading" text visible in my frames either.
- 21:21:00 copied ctl-mixed.json. Sent "Say mixed"; reply Korean/English mixed (b1-70). Read aloud tapped 21:21:22: button "Stop reading", bar with "Reading aloud" (b1-71, b1-72 at +10 s still reading); requestAudioFocus 21:21:23:392. At ~21:21:41 (b1-73) UI back to Read aloud without my input (read finished). No notice text seen.
Observation: no notice in either case; engine switching or language fallback inside a reading is not observable from here.

## D11 - CDP
- `forward --list` before: only phone 2's line. `forward tcp:6281 localabstract:webview_devtools_remote_20894` (pid from pidof) exit 0 (output `6281`).
- `node Agents\Tools\device\cdp.mjs 6281 -e "JSON.stringify({host: typeof __risuTaniumHost, tts: typeof speechSynthesis, vis: document.visibilityState})"` -> `{"host":"object","tts":"undefined","vis":"visible"}` exit 0.
Observation: `typeof __risuTaniumHost` = "object", `typeof speechSynthesis` = "undefined".

## End state
- `forward --remove tcp:6281` exit 0; `forward --list` -> only phone 2's pre-existing line.
- `reverse --list` -> `UsbFfs tcp:6280 tcp:6280` (left in place as briefed).
- ctl-short.json copied back over ctl-6280.json at 21:21:58.
- `net-status` -> `wifi_enabled=off associated=no validated=no`.
- App left in front (b1-74.png final frame; `dumpsys window` focus check returned nothing through the guard, so I rely on the frame).

## Rows run / not run
Ran: 0, S, D1, D2, D3, D4, D11. Not run: D5-D10, D12-D14 (not in this brief). No lease lapse, no refusals (no exit 89/92/93/95/97). Persistent test data left in app: connection, model, preset, assistant with persona, voice connection/voice, Utility and Hybrid conversations (needed by later rows).
