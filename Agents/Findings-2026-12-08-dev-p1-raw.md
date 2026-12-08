# Device batch P1 raw results (2026-12-08, phone 1, branch claude/dev-p1-1208)

Verbatim tester result files; scratch folder %TEMP%\risu-b715\dev-p1-1208\<run>. Screenshots and guard logs stay in scratch (not committed). No tokens or keys appear in these files.

---

## raw: d10/result.md

### D10 result (observations only, no verdict)

Phone SM-N960N (serial 29f3cde9193f7ece). net-status at start/before launch/end: `wifi_enabled=off associated=no validated=no`. `reverse --list` at start: empty. At end: own reverse 6271 removed (exit 0), `reverse --list` empty, `forward --list` empty. Rows 1-7 all ran. Command log: adb-commands.log. Mock AS log shows two GET /authorize (Samsung Internet UA at 02:55:47Z, Chrome/156 UA at 02:57:46Z).

## 1. Browser identity - DONE
- `shell cmd package resolve-activity --brief -a android.intent.action.VIEW -d http://example.invalid/` exit 0: `com.sec.android.app.sbrowser/.SBrowserLauncherActivity` (isDefault=true).
- `shell dumpsys package com.sec.android.app.sbrowser` (versionName line only): `versionName=29.0.1.12`.
- `pm list packages -3`, filtered locally for chrome|sbrowser|firefox: `package:com.sec.android.app.sbrowser` only (Chrome is not a -3 package). `pm list packages com.android.chrome` exit 0: `package:com.android.chrome`. `pm list packages org.mozilla.firefox`: no output.

## 2. Launch - DONE
- `reverse tcp:6271 tcp:6271` exit 0 (printed 6271).
- `shell am start -a android.intent.action.VIEW -d "<authorize URL with state=ST-a1B2c3_D4e5~f6.g7>"` exit 0 (no 99/89), `Starting: Intent { act=android.intent.action.VIEW dat=http://127.0.0.1:6271/... }`.

## 3. Failed page, Samsung Internet 29.0.1.12 - DONE
- s1.png: error page text `사이트에 접근할 수 없음` / `null에 접근할 수 없습니다.` / `다음을 확인하세요.` `네트워크 연결`. Address bar (not focused) shows only `127.0.0.1` (no scheme, port, path or query).
- Tapping the bar (540,127; s2.png) selects the whole text and shows it as an editable field; visible tail `...f6.g7&state=ST-a1B2c3_D4e5~f6.g7`, a copy icon at right, a Google/shortcut panel below.
- s5.png (tab list) shows the tab as title `127.0.0.1:53682/risutanium-oauth?code=SYNTH-CODE...` and URL `http://127.0.0.1:53682/risutanium-oauth?...` (http, port 53682 kept, no https upgrade; truncated by the list only).
- Address is shown in full only after tapping the bar (collapsed bar shows host only).

## 4. Copy and paste, Samsung Internet - DONE
- `input tap 540 127` then `input tap 895 127` (the copy icon, s2/s3.png): toast `클립보드에 복사했어요.`
- New tab via tab button (808,2030, s4/s5.png) then `새 탭` (776,2020): the new tab opened on `www.google.com` (s6.png). Tap address bar (540,127), `input keyevent KEYCODE_PASTE` (no Enter), s7.png shows the pasted text ending `4e5~f6.g7&state=ST-a1B2c3_D4e5~f6.g7`. Field scrolled by `KEYCODE_MOVE_HOME` + DPAD_RIGHT presses (s8, s9, s10, s11.png). Segments read: `http://127.0.0.1:53682/risutanium-oauth?` (s8) + `code=SYNTH-CODE-a1B2c3_D4e5~f6.g7&` (s10) + `state=ST-a1B2c3_D4e5~f6.g7` (s7/s11).
- Observed pasted text: `http://127.0.0.1:53682/risutanium-oauth?code=SYNTH-CODE-a1B2c3_D4e5~f6.g7&state=ST-a1B2c3_D4e5~f6.g7`. Compared by eye with expected code `SYNTH-CODE-a1B2c3_D4e5~f6.g7` and state `ST-a1B2c3_D4e5~f6.g7`: every character matched, including `_`, `~`, `.`, `-`. Starts with `http://`. No Enter/Go pressed, nothing navigated.
- Note: the pasted-text read is a visual character read of three screenshot windows, not a programmatic clipboard dump.

## 5. Chrome (com.android.chrome) - DONE
- `shell am start -a android.intent.action.VIEW -p com.android.chrome -d "<same URL>"` exit 0 (`pkg=com.android.chrome`).
- c1.png: error page `사이트에 연결할 수 없음` / `127.0.0.1에서 연결을 거부했습니다.` / `ERR_CONNECTION_REFUSED`. Address bar (not focused) shows `127.0.0.1:53682/risutani...` (no scheme, truncated by width). Tab counter showed 43.
- Tap address bar (410,197; c2.png): omnibox edit mode, empty input, a suggestion row `127.0.0.1` / `127.0.0.1:53682/risutanium-...` with share, copy, edit icons, plus a `복사한 링크` row.
- Tap copy icon (869,352; c3.png): toast `링크 복사됨`; keyboard clipboard chip showed `http://127.0.0.1...`.
- Deviation: pasted into the same (now empty) omnibox, not a separate new tab. `KEYCODE_PASTE` (c4.png), no Enter. Segments read: end `...5~f6.g7&state=ST-a1B2c3_D4e5~f6.g7` (c4), start `http://127.0.0.1:53682/risutanium-oaut...` (c5), `risutanium-oauth?code=SYNTH-CODE-a` (c6), `TH-CODE-a1B2c3_D4e5~f6.g7&state=ST` (c7).
- Observed pasted text: `http://127.0.0.1:53682/risutanium-oauth?code=SYNTH-CODE-a1B2c3_D4e5~f6.g7&state=ST-a1B2c3_D4e5~f6.g7`; compared by eye with the expected strings, every character matched; starts with `http://`. Chrome's own tap-bar view shows no scheme until the copy action.

## 6. Cleanup of browser state - DONE
- Samsung Internet: closed my two tabs through their X buttons (taps 968,1220 and 968,934; s14/s15.png), leaving the two tabs that were there before (Google, dispartner.carrotins.com...). I did not clear browser data.
- Chrome: after paste, KEYCODE_BACK x3 (c8.png then c9.png): the third Back left Chrome and the screen shows the Samsung Internet tab list (Google, dispartner...). Whether Chrome's tab was closed or only backgrounded is not confirmed by a screenshot of Chrome's tab list (tab counter earlier showed 43 with my tab included). Samsung Internet is the foreground app, in its tab list view.
- Clipboard still holds the synthetic URL.

## 7. End - DONE
- `reverse --remove tcp:6271` exit 0; `reverse --list` empty; `forward --list` empty; net-status `wifi_enabled=off associated=no validated=no`. Mock AS left running.

## Incidents
none. No tap landed in another app or on the landing page.

---

## raw: run2/result.md

STATUS: DONE (all steps ran; one control send added, see Deviation)

### Row 2 result (#1282 stage B loopback relay), Note 9 phone 1, 2026-12-08 12:12-12:27 local

## Summary
- (a) App's own request path (tauri-plugin-http, UA `tauri-plugin-http/2.8.0`) reached the relay at http://127.0.0.1:6271/v1 with a cleartext loopback URL: one POST /v1/chat/completions, status 200, 87472 ms (schema OFF control send). With JSON Schema ON, 2 sends produced a UI error and NO relay line.
- (b) response_format: with schema ON no request reached the relay (UI error before any request); the one request that was sent (schema OFF) had `rf: null`. So json_schema being sent/answered was NOT observed.
- Page-level fetch from the WebView (step 4): all 20 requests failed `TypeError: Failed to fetch`, 11-29 ms each, nothing reached the relay; console reason `net::ERR_CLEARTEXT_NOT_PERMITTED`.
- Wi-Fi off at start, after launch and end (`wifi_enabled=off associated=no`).
- Deviation: the brief said 2 sends with the toggle ON. Both failed with the same UI error and no relay line. To separate the cause I turned the same "Enable Schema" toggle OFF (one of the two settings the brief permits) and made a third send (hello3, labelled CONTROL). No other setting, URL or allow-list was touched.

## Setup / identity
- `getprop ro.product.model` -> `SM-N960N` (exit 0).
- `apk-readback --expect-sha256 E447847D...2FB2E32` -> `package=io.github.yor42.risutanium base_apk_sha256=e447847de7b477d09920ee7f425cdadce01f1e5c1e3ea84d07f50e6347fb2e32 match=yes` (exit 0).
- Start `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` at start: empty (exit 0).
- `reverse tcp:6271 tcp:6271` -> `6271`, exit 0. `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0. `pidof` -> 10546. `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_10546` -> `6272`, exit 0. net-status after launch -> off/no.
- WebView offset used for locate-css taps: `offset --x 0 --y 64` (viewport 411x773 css, dpr 2.625; locate-css bounds matched screenshots).
- Pre-existing relay.log line at start (orchestrator's own): GET /v1/models, ua curl/8.23.0, status 200.

## Step 1/2: UI path taken (all taps through guard offset + locate-css + tap; screenshots read first)
- First screen: Korean Welcome (7 step) with dialog `No saved data was fou...` ("No saved data was found, so RisuTanium created a new empty profile...") -> tapped OK (r2-01-launch.png). Chose English (r2-02-english.png), then "Skip setup" (r2-03-skip.png) -> home "Good afternoon / Your first story starts here." (r2-04-after-skip.png). No tap on the Discord card.
- "Create character" (r2-05-create.png) opened a chat; sidebar (r2-06) -> Character tab (r2-07). Character name field: typed `cp1-char` (name shown in header, r2-09-menu.png). Incident, harmless: my first `input text cp1-char` ran while the Character tab button was focused (a CDP tag expression failed with a syntax error, so the Tap re-tapped the Character tab); nothing was typed into any field (r2-08-check.png); redone correctly after.
- Settings via left Menu -> gear (r2-10-nav, r2-11-settings) -> Chat Bot (r2-12-chatbot). Page showed "Could not download model data" under "Refresh model data" (not interacted with).
- Model button -> list (r2-13-modelpick.png) -> "Custom API" (r2-14-customapi.png). Fields used (src: BotSettings.svelte): URL (placeholder `https//...`) = `http://127.0.0.1:6271/v1` (keyboard autocapitalised first char to `Http`; fixed by MOVE_HOME, FORWARD_DEL, `h`; value read back `http://127.0.0.1:6271/v1`); "Key/Password" left empty (length 0); "Request Model" (language.proxyRequestModel, bound customProxyRequestModel) was prefilled `claude-sonnet-4-6`; cleared with 19 KEYCODE_DEL and typed `Qwen4-35B-A3B-Q4_K_M` (read back identical); "Format" shown `OpenAI Compatible`, "Tokenizer" `Tiktoken (OpenAI)` (defaults, untouched). Model button then read `Custom API`; header showed "Saved". (r2-15-urlfield, r2-16-before-model.)
- JSON Schema: Others tab -> "Prompt template" accordion -> checkboxes in order Send Chat as System, Format Group in Single, Trim 'Start New Chat' Messages, Utility Override, Enable Schema (was false), Output Image Modal, Strict Schema (was true, untouched). Tapped Enable Schema -> true; the "JSON Schema" textarea appeared with length 0 (empty default) and the Extract JSON text input empty (r2-18, r2-19, r2-20).

## Step 3: sends (schema ON)
- Send 1: typed `hello`, tapped Send at 12:18:29. After ~60 s UI showed dialog: title `Error`, text `cp1-char: Chat 1` / `Unexpected end of JSON input`, buttons `Show Error Details`, `OK` (r2-25-send1.png). Relay log: no new line. Details text: `Risu version: 0.1.0-up2026.10.295`, `OS: Android 10.0.0`, `SyntaxError: Unexpected end of JSON input at JSON.parse (<anonymous>) at xJ (database.svelte-ByctGci8.js:1742:1519) ...` (r2-26-errdetails.png). Dismissed with OK (r2-27).
- Send 2: typed `hello2`, sent 12:19:59.836; error dialog identical, visible within ~6 s (polling granularity); relay log still no new line (r2-28-send2.png).
- Observation, not verified: the error is a JSON.parse of an empty string and coincides with Enable Schema ON + empty JSON Schema field; no request left the app (no relay line, no request in the app's own path).

## CONTROL send (schema OFF; extra, not one of the 2 sends)
- Closed settings (two Close taps), sidebar closed. Reopened Settings > Chat Bot > Others > Prompt template, tapped Enable Schema -> false (checkbox states read `false,false,false,false,false,false,true`, r2-29).
- Typed `hello3`, tapped Send at 12:20:51.114. Spinner shown (r2-30-send3.png). Relay line appeared at 12:22:19Z+9 (03:22:19.615Z):
  `{"method":"POST","url":"/v1/chat/completions","bytes":4739,"ua":"tauri-plugin-http/2.8.0","auth":"present","shape":{"keys":["model","messages","max_tokens","stream","temperature","top_p","frequency_penalty","presence_penalty","repetition_penalty","min_p","top_a","top_k","thinking_tokens"],"model":"Qwen4-35B-A3B-Q4_K_M","temperature":1,"max_tokens":800,"stream":false,"rf":null,"nmsg":4},"status":200,"ms":87472}`
  Note: relay logs on response end, so ms = whole upstream generation (87.5 s); the key field was left empty in the UI but the relay saw an `authorization` header present (value not logged).
- UI after reply (r2-31-wait.png, 12:22): new message bubble from `cp1-char`, model tag `Custom-Qwen4-35B-A3B-Q4_K_M`, collapsed `Chain of Thoughts` block (not expanded); no visible reply text and no error dialog.
- Latency, UI-observed: send tap 12:20:51 to bubble visible by first check 12:22:24 (<= 93 s); relay-side 87472 ms.

## Step 4: page-level fetch probe (WebView, origin http://tauri.localhost, isSecureContext true, no CSP meta)
- Script: run2\probe.mjs (CDP Runtime.evaluate, sequential `fetch('http://127.0.0.1:6271/v1/chat/completions', POST, content-type application/json, body = each j1-20.jsonl `body`)` with 115 s abort). Raw per-request numbers: run2\page-probe.json (20 entries).
- Result: 20/20 `TypeError: Failed to fetch`; per-request ms: min 11, median 16.5, p95 25, max 29 (round trip to the failure). status/body/choices not available for any request. Relay log: no new lines (still 2 total: the pre-existing GET and the control POST).
- Extra read-only diagnostic (run2\probe-log.mjs, Log/Network domains enabled, one POST with body `{}`): Network events `NETREQ POST` and `NETREQ OPTIONS` for http://127.0.0.1:6271/v1/chat/completions, then `NETFAIL net::ERR_CLEARTEXT_NOT_PERMITTED` x2; log entries `Failed to load resource: net::ERR_CLEARTEXT_NOT_PERMITTED`. The earlier buffered Log entries also contained two `net::ERR_INTERNET_DISCONNECTED` lines (before the probe; source not identified). Output in run2\probe-log.out. The diagnostic's single probe sent no relay-visible request.

## Step 5: RAM (meminfo-snapshot.ps1, numbers in KB; app = app process, sandbox = owned WebView sandbox)
| label | app totalPss | app java | app native | app graphics | sandbox totalPss | sandbox privateOther |
|---|---|---|---|---|---|---|
| before-step2 (home page, mem-1.json) | 182689 | 6112 | 34956 | 56799 | 157717 | 81912 |
| after-step3 (mem-2.json) | 208170 | 10968 | 45744 | 57108 | 236172 | 156104 |
| after-step4 (mem-3.json) | 197353 | 4968 | 41840 | 57108 | 235858 | 155680 |
- All three `complete:true`; mtrack rows absent for the sandbox (named in `missing`), app glMtrack PSS 27975 / 28284 / 28284.
- `dumpsys meminfo io.github.yor42.risutanium` (after step 4) TOTAL lines: `TOTAL 196961 (PSS) ... TOTAL SWAP PSS: 78`.
- Note: step-3 snapshot was taken after the 87 s generation; the sandbox grew by ~78 MB between snapshots 1 and 2 across settings screens, chat and the send.

## Step 6: end
- `reverse --remove tcp:6271` exit 0; `forward --remove tcp:6272` exit 0; `reverse --list` -> empty (exit 0); `forward --list` -> one line not created by this run: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_27586` (another serial's own port, not touched, not used); `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0). App left in foreground on the chat. Relay not touched. No files pushed, nothing created in /sdcard.
- Background node probe processes (own) finished; no leftover started by me.
- Leftover app state on the phone: character `cp1-char` with chat messages hello, hello2, hello3 and one reply; Custom API URL/model set; Enable Schema now OFF (the original default). Not restored (brief says restore nothing).

## Rows
- Steps 1, 2, 3, 4, 5, 6: ran. Control send: ran (deviation above). Nothing NOT RUN.

## Files
- Screenshots: r2-01-launch, r2-02-english, r2-03-skip, r2-04-after-skip, r2-05-create, r2-06-sidebar, r2-07-chartab, r2-08-check, r2-09-menu, r2-10-nav, r2-11-settings, r2-12-chatbot, r2-13-modelpick, r2-14-customapi, r2-15-urlfield, r2-16-before-model, r2-17-prompt, r2-18-ptemplate, r2-19-enableschema, r2-20-schemaon, r2-21-afterclose, r2-22-chat, r2-23-chatready, r2-24-typed, r2-25-send1, r2-26-errdetails, r2-27-after-ok, r2-28-send2, r2-29-before-off, r2-30-send3, r2-31-wait, r2-32-end (all .png in run2).
- adb-commands.log, relay.log (orchestrator's), page-probe.json, probe-log.out, mem-1/2/3.json, h.ps1 (helper), probe.mjs, probe-log.mjs.

---

## raw: run2b/result.md

STATUS: DONE (all steps ran)

### Row 2b result (JSON Schema ON with a real schema, Note 9 phone 1, 2026-12-08 12:24-12:32 local)

## Summary
- With Enable Schema ON and the brief's schema in "JSON Schema" (value read back, 146 chars, identical), both sends reached the relay as POST /v1/chat/completions, status 200, with `rf: {"type":"json_schema","name":"format","strict":true}`.
- Send 1 "Reply with verdict approve.": relay ms=150828 (relay line t=03:30:14.790Z; sent 12:27:43.7 local, i.e. bubble/relay at ~150 s, right at the 150 s cap; no UI error). UI reply text exactly `{"verdict": "approve"}`.
- Send 2 "Reply with verdict ask.": relay ms=63230 (t=03:31:41.011Z; sent 12:30:37.6). UI reply text exactly `{"verdict": "ask"}`.
- No error dialog in either send. Wi-Fi off at start, after launch and end.

## Setup
- `shell getprop ro.product.model` -> SM-N960N (exit 0). net-status start -> `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty. `reverse tcp:6271 tcp:6271` -> 6271 (exit 0). `shell am start -n io.github.yor42.risutanium/.MainActivity` -> "Activity not started, intent has been delivered to currently running top-most instance" (app was already in front, on cp1-char chat; s-01.png). pidof 10546. `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_10546` -> 6272 (exit 0). net-status after launch: off/no.
- Helper: run2b\h.ps1 (copy of run2\h.ps1, R changed to run2b). Taps all via offset + locate-css + tap.

## Step 2 (UI path; screenshots read before taps)
- Sidebar arrow (s-02), Menu (s-03), Settings, Chat Bot, Others (s-04), Prompt template accordion; checkbox states before: `false,false,false,false,false,false,true` (Enable Schema false, Strict Schema true; s-05).
- First attempt to tap the Enable Schema checkbox input directly was refused by the guard (`locate-css ... another element covers its centre`, exit 6; `tap` exit 99; second variant "element not fully inside the viewport", exit 6/99). No tap happened. Tapped the enclosing `label` ("Enable Schema") instead (locate exit 0, tap exit 0): states became `false,false,false,false,true,false,true`.
- "JSON Schema" textarea appeared (7th textarea, empty). Tapped it (focus confirmed, s-06), set value over CDP with native value setter plus `input` and `change` events. Read back: `{"type":"object","properties":{"verdict":{"type":"string","enum":["approve","refuse","ask"]}},"required":["verdict"],"additionalProperties":false}` (matches the brief; s-07.png shows it in the field).
- Strict Schema value: true (untouched). Extract JSON left empty (not touched).
- Closed settings with two Close taps and the sidebar with "Close sidebar".

## Step 3: send 1
- Typed via `shell input text 'Reply%swith%sverdict%sapprove.'`; field read back `Reply with verdict approve.`; tapped Send (s-11, s-12: spinner shown, no dialog).
- Polled every 10 s: relay.log 0 lines and no error dialog text until 12:30:11; line appeared at 12:30:21 poll.
- Relay line (verbatim): `{"t":"2026-12-08T03:30:14.790Z","method":"POST","url":"/v1/chat/completions","bytes":5038,"ua":"tauri-plugin-http/2.8.0","auth":"present","shape":{"keys":["model","messages","max_tokens","stream","response_format","temperature","top_p","frequency_penalty","presence_penalty","repetition_penalty","min_p","top_a","top_k","thinking_tokens"],"model":"Qwen4-35B-A3B-Q4_K_M","temperature":1,"max_tokens":800,"stream":false,"rf":{"type":"json_schema","name":"format","strict":true},"nmsg":5},"status":200,"ms":150828}`
- UI (s-13.png): new `cp1-char` bubble, model tag `Custom-Qwen4-35B-A3B-Q4_K_M`, collapsed `Chain of Thoughts`, text `{"verdict": "approve"}`. No error dialog.

## Step 4: send 2
- Typed `Reply with verdict ask.` (read back), Send at 12:30:37.6.
- Relay line: `{"t":"2026-12-08T03:31:41.011Z","method":"POST","url":"/v1/chat/completions","bytes":5150,"ua":"tauri-plugin-http/2.8.0","auth":"present","shape":{"keys":[... same 14 keys incl. response_format ...],"model":"Qwen4-35B-A3B-Q4_K_M","temperature":1,"max_tokens":800,"stream":false,"rf":{"type":"json_schema","name":"format","strict":true},"nmsg":7},"status":200,"ms":63230}`
- UI (s-14.png): bubble text `{"verdict": "ask"}`, model tag same, collapsed Chain of Thoughts, no dialog.

## Step 5: RAM (KB, meminfo-snapshot.ps1, all complete:true; sandbox glMtrack/eglMtrack absent, named in `missing`)
| label | app totalPss | app java | app native | app graphics | app privOther | sandbox totalPss | sandbox privOther |
|---|---|---|---|---|---|---|---|
| before-step2 (mem-1.json; taken on chat screen after launch, before navigating) | 200252 | 4948 | 44108 | 56995 | 17444 | 234196 | 154036 |
| after send 1 (mem-2.json) | 211035 | 7636 | 48336 | 60732 | 16892 | 239614 | 159428 |
| after send 2 (mem-3.json) | 208066 | 5664 | 45204 | 62803 | 16956 | 240546 | 160360 |

## Step 6: restore and end
- Reopened Settings > Chat Bot > Others > Prompt template: states `false,false,false,false,true,false,true`; tapped the Enable Schema label: `false,false,false,false,false,false,true` (Enable Schema OFF; s-15). The JSON Schema textarea content was not cleared; Strict Schema left true. Closed settings (s-16: app on the chat with sidebar open, no dialog).
- `reverse --remove tcp:6271` exit 0; `forward --remove tcp:6272` exit 0; `reverse --list` -> empty (exit 0); `forward --list` -> one line not created by this run: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_27586` (another serial, untouched); end `net-status` -> `wifi_enabled=off associated=no validated=no`.
- relay.log (read only): 2 lines, both from this run. No files pushed; nothing in /sdcard. No lease commands run by me.

## Rows
Steps 1-6 ran. Nothing NOT RUN. Incidents: none (the two refused locate/tap attempts above were guard refusals with no input sent).

## Files
Screenshots in run2b: s-01 .. s-16.png. Also adb-commands.log, h.ps1, mem-1/2/3.json, relay.log (orchestrator's).

---

## raw: run3a2/result.md

### Run 3a2 result (observations only; no acceptance judgement)

Phone: SM-N960N, serial 29f3cde9193f7ece. Build: `apk-readback --expect-sha256 E447847D...2FB2E32` printed `base_apk_sha256=e447847de7b477d09920ee7f425cdadce01f1e5c1e3ea84d07f50e6347fb2e32 match=yes` (exit 0). `window.__risuImportPhases` = `undefined` (checked via CDP at end).
Guard log: run3a2\adb-commands.log. Helper: run3a2\h.ps1. Times are PC wall clock (phone status bar matched to the minute).
Rows: R2-a (export 1 PSS) ran with deviations (below); DV-S8-2 ran. Status words at the end.

## Start state
- net-status: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list`: empty. `forward --list`: one entry I did not create: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_27586` (different serial; never used, left in place; still present at end).
- Phone already pm-cleared, on Welcome, with the stale second confirm ("Are you sure? All current data will be lost.") open (r2a ... s0.png). I did NOT pm clear. Per run file I answered NO to the stale dialog, then restarted from Welcome.
- CDP forward used: 6272 (common.md; run.md text says 6271; 6271 unused). Offset recorded: x=0 y=63 (checked: locate of NO gave bounds [49,1937][532,2052], matching the screenshot).

## R2-a step 1: profile import
- Locate+tap NO on stale dialog (exit 0). Locate+tap "Restore a backup" (exit 0). Screenshot r2a-01-restore-tap.png: "Load this backup? All current data will be lost." Fixture pushed with fixture-push.ps1 (`-RemoteName cp1-device500.bin`): `verdict=pass reason=pushed and verified by the device SHA-256`, device sha256 8BFB3EE17A8D53B297B838850B0969944CE4CAE5E0EA1A2B404F5EEBEDA3EB8B.
- YES (first confirm), then r2a-02-confirm2.png: "Are you sure? All current data will be lost." YES. Then `dumpsys activity activities` mResumedActivity = `com.android.documentsui/.picker.PickActivity` (the guard rejects `dumpsys window` filtering for mCurrentFocus in this form; activity read used instead). Screenshot r2a-03-picker.png (picker lists other existing files in Download, not touched).
- `pick --name cp1-device500.bin`: `match bounds=[189,1119][572,1186]` exit 0; `tap` exit 0 at 12:37:12.06.
- Progress screens: r2a-04-import10s.png ("Restoring a backup": "Finish copying files" done, "Load the backup" active, "This step can't be stopped midway"); r2a-05-import40s.png (adds "Still working. Large files can take a while."). CDP poll: "Restoring a backup" text present at 12:38:55, absent at 12:39:10 (done between). r2a-06-after-import.png at 12:39:43: Home "Characters (500)", plus a notice about archiving characters at startup (OK tapped). Import wall time about 1 min 50 s to 2 min (12:37:12 to between 12:38:55 and 12:39:10).
- Fixture removed: `shell rm -f /sdcard/Download/cp1-device500.bin` exit 0; `ls` -> No such file (exit 1). `df /sdcard`: 102,695,040 KiB available.

## R2-a step 2: boots
- Boot 2: force-stop, net-status `wifi_enabled=off associated=no validated=no`, launch 12:39:58.7, idle to 12:43:03 (about 3 min; r2a-07-boot2-90s.png shows Home Characters (500)).
- Boot 3: force-stop, net-status same, launch 12:43:06.6, idle to about 12:46:20 (r2a-08-boot3-end taken; not read). The idle wait overran one tool call (the wait loop was moved to background by the harness once; no device effect).

## R2-a step 3: export 1 (.bin, "Save Backup Locally")
Navigation: Menu (button[aria-label=Menu].w-11) > Settings > "Backup & Files" > "Save Backup Locally" > confirm "Save a backup?" YES. No separate export sheet or Start button exists for the .bin route: the confirm YES is the start. The save picker's default name was `local-20261208.bin`; I did not rename it (no typing into the SAF name field was attempted), so the exported file name is NOT cp1-export1.bin. Each exported file was removed by exact name.

### Export run A (first, 12:47:22.6 YES; saved dialog by 12:47:56)
- PSS sampler job died when its shell call ended (PowerShell Start-Job does not outlive the call): pss.log holds only 7 samples before the export (app about 180,000 KiB, sandbox about 170,000 KiB). NO PSS for run A. Run A times: YES 12:47:22.646; picker (PickActivity) in front by 12:47:32 (first poll); Save tapped 12:47:45.5; at 12:47:49 text "Saving a backup | Collect data | Check sizes | Collect data | This step can't be stopped midway"; at 12:47:56 "Backup saved | ... Backup saved to the location you chose. The file reflects your data at the start of the export; changes made while it ran are not included. | OK". `ls -l` exact path: 44,618,353 bytes. Screenshots r2a-12, -13 (collect phase), -14 (savepicker), -16-saved.png. File removed (rm exit 0, ls gone).

### Export run B (sampled; this is the run with PSS)
- Sampler restarted as a hidden Start-Process (pid recorded in pids.txt; stopped via stop file pss2.log.stop; log pss2.log, 133 lines; sampler was started about 12:49 and ran across the whole of run B). 0 DROP lines.
- Times: Save tap 12:50:32.0; YES 12:50:34.68; "Saving a backup | Collect data | Check sizes | ..." at 12:50:35.0 and 12:50:38.3; PickActivity in front at 12:50:41.7; picker Save tapped (`pick --id android:id/button1`) 12:50:49.53; at 12:50:53.1 "Collect data | Check sizes"; at 12:50:55.3 phase strings "Snapshot the database | Add chat images, video, audio and stored data | Copy assets | Items 373 / 500 | ..."; at 12:50:57.45 "Backup saved | ... Backup saved to the location you chose. ...". YES-to-saved about 22.8 s; Save-tap-to-saved about 7.9 s. Collect-to-write transition not distinguishable beyond the phase strings above. Screenshots every ~10 s were not taken in run B (the progress text was polled through CDP instead; screenshot r2a-17-saved-1b.png at the end).
- Output file: `ls -l` 44,618,417 bytes (`local-20261208.bin`, 2026-12-08 12:51). Removed by exact name (rm exit 0).
- PSS (KiB), window 12:50:34.7 to 12:51:02 (22 samples, sample spacing about 1 to 5 s; window list in pss-export1b-window.txt): app max 300,156; sandbox max 426,260. Pre-window max (idle, run start): app 212,215; sandbox 176,524. Last sample before stop: app 231,011; sandbox 363,372.

## DV-S8-2 (.rtb export, target deleted mid-export)
Route: "Save RisuTanium Backup (.rtb)" > confirm "Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. To move your data to upstream RisuAI, use "Save Backup Locally" instead." (r2b-01-rtb-sheet.png) YES. No export sheet with Start. Picker default name `local-20261208.rtb`, not cp1-fail.rtb (name not changed; exact-name delete used that name).
- Attempt 1 (12:51:23 YES, Save 12:51:35.9): my progress poll regex missed the title "Saving an .rtb backup", so no delete was made; saved dialog at 12:51:49 "Backup saved | Saving an .rtb backup | ... Backup saved to the location you chose. | OK"; file `ls -l` 24,987,384 bytes; removed by exact name.
- Attempt 2 (12:52:05 YES, Save 12:52:09.5): same, no delete (trigger text not matched); phase strings observed: "Save latest changes | Add chats, characters and settings | Add other app data", then "Add chat images, video and audio" (12:52:21.77), "Add assets | Write file" (12:52:22.26), saved 12:52:22.57 "Backup saved ... Backup saved to the location you chose. | OK". File removed by exact name.
- Attempt 3 (the DV-S8-2 row): YES 12:52:38.29; picker 12:52:38.49; Save tapped 12:52:42.29. First phase strings: "Prepare file | Save latest changes", then "Save latest changes | Add chats, characters and settings | Add other app data" through 12:52:54.7. At 12:52:54.920 the text read "Saving an .rtb backup | Add chats, characters and settings | Add other app data | Add chat images, video and audio | Add other app data | This step can't be stopped midway" (assets-type phase: "Add chat images, video and audio"). `shell rm -f /sdcard/Download/local-20261208.rtb` sent right then (exit 0, finished 12:52:55.08). At 12:52:55.52 "Add chat images, video and audio"; 12:52:55.65 "Add assets | Write file"; 12:52:55.77 the dialog read, EXACTLY: title "Saving an .rtb backup", heading "Couldn't save the backup", body "Your data wasn't changed. The backup failed. The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again." with button "OK" (screenshot r2b-03-end-notice.png). No "Backup saved" text appeared.
- `ls -l /sdcard/Download/local-20261208.rtb` after the notice: exists, 6,514,924 bytes (2026-12-08 12:53). (The earlier .rtb files of attempts 1 and 2 were 24,987,384 bytes when finished.) Removed by exact name (rm exit 0), then `ls` -> No such file.
- Caveat: deletion was sent during the "Add chat images, video and audio" phase, at the point the poll first saw that text; the earlier phase "Add other app data" was also on screen in that string.

## Incident / guard notes
- Test-harness slip: a PowerShell variable `$r` (case-insensitive) overwrote my `$R` path variable once; two guard calls then tried to write the log at `C:\Projects\RisuAI\exit=0\adb-commands.log` and failed with ENOENT before any adb call was sent. `Test-Path 'C:\Projects\RisuAI\exit=0'` = False (nothing created in the repo). The same two calls were repeated successfully afterwards with the correct log.
- Two failed locates (exit 6, "2 matching elements" and "0 matching elements" for my own selector); no input was sent for them; next locate succeeded.
- Wait loop moved to background once by the harness (120 s limit); no device action in it.
- pss sampler 1 (Start-Job) died at the end of its call; run A has no PSS (see above).
- The `forward --list` entry `2ac80128013f7ece tcp:6311 ...` (not mine) is unchanged at end.

## End state
- Removed by exact name: cp1-device500.bin, local-20261208.bin (twice), local-20261208.rtb (several times). `ls` of each: No such file. No leftover file by me in /sdcard/Download (pre-existing user files not touched).
- Sampler stopped by stop file (pidfile empty; no process of pid found).
- `forward --remove tcp:6272` (exit 0) after the last use; `reverse --list`: empty; `forward --list`: only the foreign 6311 entry. Final `net-status`: `wifi_enabled=off associated=no validated=no`.
- The imported synthetic profile (500 characters) is left on the phone; app left running on Home/Settings (r2-end-home.png).

## Status per row
- R2-a: DONE with deviations (export 1 file name default `local-20261208.bin`, not cp1-export1.bin; PSS captured only for a repeated export run B, since run A's sampler died; no 10 s screenshot cadence, CDP text polling instead).
- DV-S8-2: DONE (end notice recorded; target deleted at the first poll that showed "Add chat images, video and audio").

---

## raw: run3b/result.md

STATUS: DONE (all 15 cold runs recorded; observations only, no acceptance judgement)

### Row 3b result: #349 R5 cold chat-open series (cold N10000 owed; N30 and N600 topped up to 5)

Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\dev-p1-1208\run3b. Guard log: adb-commands.log. Window 13:06 to 13:22 local (2026-12-08), about 16 min. Lease renewed by orchestrator; I never renewed or released it. Helpers: h.ps1 (guard wrappers), cold.ps1 (one cold run), driver.ps1 (runs a2..c5 in sequence), driver.log (full per-run output), t-<label>.out/.err (raw interaction-timer), log-a1.txt.

## Setup facts (observations)
- Phone: `shell getprop ro.product.model` = SM-N960N, serial 29f3cde9193f7ece. Install: normal release test APK of origin/main a3ab3a1af as stated in the run file; I did NOT re-verify the installed hash (no apk-readback run; not asked).
- net-status at start: `wifi_enabled=off associated=no validated=no` (exit 0); before every launch (15 times, in driver.log `pre:` lines, a1 in log-a1.txt): same; at end: same.
- `reverse --list` at start: empty. `forward --list` at start and end shows only `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_30983` (phone 2's forward, not ours, untouched). My forward tcp:6272 removed (exit 0). reverse never created.
- `wm size`: Physical 1440x2960, Override 1080x2220 (unchanged start vs end). `wm density`: Physical density 420 (no override, unchanged). WebView: Chrome/156.0.8078.47 (CDP userAgent). CDP viewport 411x773, dpr 2.625.
- Battery temperature before each cold run (tenths C): a1 325, a2 326, a3 326, a4 327, a5 328, b1 329, b2 329, b3 330, b4 330, b5 331, c1 331, c2 331, c3 331, c4 332, c5 331; start of run 324, end 332. Never above 34.0 C, so no cooling by screen off was done.
- df /sdcard: 102,688,800 KiB available (no push over 1 GiB).

## Step 1: pm clear, Welcome (English), Restore a backup
- `push C:\...\risu-349ps\fx\scene\c664-scene.bin /sdcard/Download/cp1-c664-scene.bin` exit 0, 2,579,269 bytes; `shell sha256sum` on device = d0527ef7be070dad56945ca8826b9d320dac96d2daa8ba890b8c030f25c828bc, equal to the host Get-FileHash of the source (D0527EF7...28BC). (A cp1-c664-scene.bin from 12월 7일 was already listed in Download before; the push replaced it.)
- `pm clear io.github.yor42.risutanium` as its own argument was refused: exit 97 (verb not in the Note 9 verb set). Not retried as a variant by form; I then used the form `shell pm clear io.github.yor42.risutanium` once: output `Success`, exit 0. (Before that I had launched the app once with `am start`; it printed "intent has been delivered to currently running top-most instance"; nothing else was touched.)
- Launch after pm clear: Welcome screen came up in Korean (shot r0-welcome.png) with an info dialog "No saved data was found, so RisuTanium created a new empty profile. ..." and OK. Dismissed via `locate-css button.pattern-button` + `tap` (exit 0 / 0). Then English radio tapped through a raw `shell input tap 535 1118` after an elementFromPoint read on CDP; page then showed "Step 1 of 6 · Welcome" (language en).
- "Restore a backup" located by `locate-css #cp1-restore` (a temporary id I set on the button via CDP after scrollIntoView; failed first locate attempts: `button.ok-btn` 0 matches, `button.border-darkborderc` not fully in viewport, both exit 6, no input lock effect on the Note 9 profile) then `tap`. Screenshot r1-after-restore-tap.png: dialog "Confirm / Load this backup? All current data will be lost." NO / YES. YES tapped through locate-css `#cp1-yes` + tap. Second dialog text: "Are you sure? All current data will be lost." NO / YES (CDP text; shot r1-confirm2.png was taken just before the tap). YES tapped the same way.
- `dumpsys activity activities`: mResumedActivity = `com.android.documentsui/.picker.PickActivity` (before any pick). Screenshot r1-picker.png: Download list, cp1-c664-scene.bin listed, 2.58MB.
- `pick --name cp1-c664-scene.bin` output `match bounds=[189,1875][599,1942]` exit 0; `tap` exit 0 (13:08:24). Screenshot 5 s later: "Restoring a backup / Finish copying files / Load the backup" (r1-after-pick.png). At about 13:08:54 (screenshot r1-after-import.png) Home was showing with "Characters (6)", cards C664 N30, N300, N600, N600 Prose, R1, N10000, and an info dialog (character data stored separately at startup) with OK; OK tapped via locate-css + tap. Import wall time from pick tap to Home visible: between 30 s and 50 s (not timed finer).
- Fixture removal: `shell 'rm -f /sdcard/Download/cp1-c664-scene.bin'` exit 0; `ls` of that exact name: "No such file or directory" (exit 1), repeated at the end with the same result.

## Step 2: boot idle after import
- Import completed about 13:08:55; the first cold run (a1) force-stopped the app at about 13:11:40, i.e. about 2 min 45 s of idle in the running process, and then the 20 s post-launch idle of the cold run. This is slightly under the 3 min asked (observation: 165 s instead of 180 s; the app was not otherwise touched).

## Step 3: cold series (method as in run file)
Per run (cold.ps1): battery read (cooling only if > 34.0 C: not needed), `forward --remove tcp:6272`, `shell am force-stop io.github.yor42.risutanium`, 2 s, net-status, `shell am start -n io.github.yor42.risutanium/.MainActivity`, 20 s idle, `shell pidof`, `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_<pid>`, Home check by CDP text "Continue your story". When the app restored the last chat at launch instead of Home (all runs except a1 and a2), Home was reached by untimed raw taps (57,125 sidebar arrow; 105,125 list icon; 105,451 home icon) and the check `.chattext table` count = 0 and Home text present was read before arming (reads `after nav: home=true chattextTables=0` in driver.log). The target card's title text node got a temporary id via CDP (scrollIntoView block center), `locate-css #cp1-card`, then `interaction-timer.mjs 6272 measure --package io.github.yor42.risutanium --selector ".chattext table" --min-count <5|15> --timeout 20000` started hidden, waited for ARMED on stderr (seen every run), then guard `tap --max-age 10` on that locate (exit 0 every run). The timer was ARMED before the tap each time. Card tap points came from the locate bounds (Home card order changes with recency; bounds are in driver.log).
Stop selectors: `.chattext table` min-count 5 for N10000, 15 for N30 and N600. All 15 runs: void=false, timedOut=false, presentAtArm=false, selectorError=false.

| chat | run | launch state | deltaMs | presentMs | eventDeltaMs | temp (tenths C) |
|---|---|---|---|---|---|---|
| N10000 | a1 | Home at launch | 1959.7 | 1881.0 | 2045.4 | 325 |
| N10000 | a2 | Home at launch | 1986.5 | 1904.1 | 2025.7 | 326 |
| N10000 | a3 | chat restored, then Home | 836.7 | 780.4 | 849.0 | 326 |
| N10000 | a4 | chat restored, then Home | 787.7 | 745.4 | 798.4 | 327 |
| N10000 | a5 | chat restored, then Home | 793.1 | 733.4 | 803.1 | 328 |
| N30 | b1 | chat restored, then Home | 597.8 | 514.9 | 608.4 | 329 |
| N30 | b2 | chat restored, then Home | 593.1 | 543.8 | 603.1 | 329 |
| N30 | b3 | chat restored, then Home | 700.5 | 539.0 | 713.7 | 330 |
| N30 | b4 | chat restored, then Home | 580.2 | 485.3 | 589.4 | 330 |
| N30 | b5 | chat restored, then Home | 587.5 | 547.0 | 596.9 | 331 |
| N600 | c1 | chat restored, then Home | 593.9 | 524.4 | 605.8 | 331 |
| N600 | c2 | chat restored, then Home | 627.8 | 595.5 | 648.0 | 331 |
| N600 | c3 | chat restored, then Home | 671.6 | 621.6 | 687.0 | 331 |
| N600 | c4 | chat restored, then Home | 582.5 | 490.5 | 602.3 | 332 |
| N600 | c5 | chat restored, then Home | 659.4 | 511.7 | 673.7 | 331 |

An attempted run labelled a2 first (before the driver) stopped before any timer because the app had restored the N10000 chat and the script then had no Home navigation; no timer was armed and no tap on a card was made; the Home navigation was then done by hand (screenshots a2-notHome.png, nav1.png, nav2.png) and a2 was re-run from a fresh force-stop. The a2 in the table is that re-run (the launch landed on Home this time, so a2 did not need navigation).

## Step 4: statistics (deltaMs, ms)
- N10000 (n=5): median 836.7, min 787.7, max 1986.5. Sorted: 787.7, 793.1, 836.7, 1959.7, 1986.5. The two slowest are the two runs where the launch was on Home (no chat restored); the three others restored the chat first. Whether that explains the difference was not tested here.
- N30 (n=5): median 593.1, min 580.2, max 700.5.
- N600 (n=5): median 627.8, min 582.5, max 671.6.
- Per-run raw numbers with sub-ms digits: t-<label>.out.
- Earlier d5 cold numbers (Findings R5, not rerun here): N30 566, 667, 672; N600 622, 567; N10000 none.

## Step 5: end
- `forward --remove tcp:6272` exit 0; `reverse --list` empty; `forward --list` only the foreign phone-2 entry; net-status `wifi_enabled=off associated=no validated=no`; cp1- fixture absent. Profile left in place (the 501-character profile was destroyed by pm clear as authorised; the app now holds the 6-character c664-scene profile with N30, N300, N600, N600 Prose, R1, N10000). Last foreground state: the N600 chat opened by c5 (app not force-stopped after the last run).
- No measurement rings used (normal release build); no sends; no mock; no secret fields read; no Settings opened.

## Rows and deviations
- Ran: step 1 (import), step 2 (idle, 165 s), step 3 (15 cold runs), step 4, step 5. Not run: nothing from the brief.
- Deviations: (1) `pm clear` as a bare arg form refused (exit 97) and the `shell pm clear` form used (exit 0); (2) idle after import 165 s instead of 180 s; (3) a2 attempt aborted and re-run as described; (4) I did not read installed APK hash; (5) raw `input tap` (Note 9 profile permits) was used for the English radio and the three Home navigation taps, each after a screenshot or DOM check, everything else through locate-css + tap or pick + tap.
- Screenshots decisive for steps: r0-welcome.png, r1-ok.png, r1-after-restore-tap.png, r1-confirm2.png, r1-picker.png, r1-after-pick.png, r1-after-import.png, r1-home.png, a2-notHome.png, nav1.png, nav2.png, plus <label>-after.png per run.

---

## raw: run3c/result.md

STATUS: DONE (Row 3c ran, 2 repetitions). Observations only, no acceptance judgement.

### Row 3c: #372 TalkBack focus after the import pick, 20 MB card

Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\dev-p1-1208\run3c. Guard log: adb-commands.log. Phone: serial 29f3cde9193f7ece, model SM-N960N (exit 0).

## Summary
- Pending card "캐릭터 가져오는 중" with a visible 취소 button WAS sampled in both reps (cancel button in DOM, with "파일 읽기", "0.0 MiB / 19.1 MiB", and "백그라운드에서 계속" beside it).
- a11y (TalkBack accessibility) focus (tb.mjs /focus `a11y`) was null at every sample in both reps: rep 1 0 of 97 samples non-null, rep 2 0 of 96. Focus did not land on 취소 at any sample.
- Input focus: Button "캐릭터 가져오기" -> TextView "캐릭터 가져오는 중" (the card heading) -> TextView "1개 항목을 가져왔습니다". DOM activeElement: H2 "캐릭터 가져오는 중" -> H3 "1개 항목을 가져왔습니다".
- 취소 was visible only about 1.2 s (rep 1) and 1.2 s (rep 2) after the tap return, even for the 19.1 MiB card.
- Caveat (per README): guard `pick` uses a UI dump (UiAutomation) before the return; done once per rep, before the pick returned.

## Preconditions
- APK: `shell sha256sum <base.apk>` = e447847de7b477d09920ee7f425cdadce01f1e5c1e3ea84d07f50e6347fb2e32 (matches the brief signed SHA-256). exit 0.
- `shell pm list packages io.github.yor42.tbdriver` -> package:io.github.yor42.tbdriver (installed). exit 0.
- net-status at start: `wifi_enabled=off associated=no validated=no`.
- reverse --list at start: empty. forward --list: foreign `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_30983` (not ours, not used).
- Settings before: enabled_accessibility_services `null`, accessibility_enabled `0`, tts_default_synth `null`.
- Fixture: fixture-push.ps1 -FixturePath ...\fx372\card-medium.png (20,002,683 B) -RemoteName cp1-medium.png: "verdict=pass reason=pushed and verified by the device SHA-256". Then `shell touch /sdcard/Download/cp1-medium.png` (exit 0), `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/cp1-medium.png` (completed, result=0), `content query ... _display_name='cp1-medium.png'` -> `_id=3550`. (First content query had a quoting error from me, re-issued once correctly.) df /sdcard showed ~98 GiB free.

## Setup
- `shell pm clear io.github.yor42.risutanium` -> Success (authorised). `am start -n .../.MainActivity`; pidof 12106; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_12106` (exit 0).
- Welcome (already rendered in Korean, browser default): over CDP (cdp.mjs, DOM click) `input[type=radio][value=ko]` click, "OK" notice dismissed, "설정 건너뛰기" clicked. Empty Home reached: text "첫 이야기를 시작해 봐요.", buttons "캐릭터 만들기", "캐릭터 가져오기".
- TalkBack: `session.ps1 -Action on` (TB_HOST_PORT=6271, own ports 6271,6272); read-back: services = TalkBackService:tbdriver DriverService, accessibility_enabled 1, tts_default_synth io.github.yor42.tbdriver, wifi_on 0, mobile_data 0. `tb.mjs ping` -> ok, service true.
- Focus path to the Import control: `tb.mjs next` x17 (rep 1), focus text "캐릭터 가져오기"; `tb.mjs activate` -> speech "다운로드", "23개 항목 중에서 1부터 10까지 표시 중"; mResumedActivity `com.android.documentsui/.picker.PickActivity` (checked before each pick).

## Rep 1
- Poller (poll.mjs, hidden Start-Process, started before the pick, 30 s, ~300 ms cadence: tbdriver /focus a11y + input, CDP document.activeElement, visible 취소 buttons, live headings). Files: rep1-poll.txt. An earlier attempt with the wrong guard syntax (`pick` after `--`, exit 2, then `tap` exit 97 not in verb set) did nothing; its poll was stopped and kept as rep1-aborted-poll.txt. No PICK-LOCK set (log shows exit 2 usage error only).
- `adbg pick --name cp1-medium.png` -> `match bounds=[189,552][544,619]` exit 0; `adbg tap` exit 0; tap returned at 1796704000516 (epoch ms).
- Transitions (ms after tap return; a11y focus null throughout):
  - -3261: input none, activeElement BUTTON "캐릭터 가져오기", no 취소.
  - 198: input Button "캐릭터 가져오기", activeElement H2 "캐릭터 가져오는 중", 취소 visible (first visible/pending sample).
  - 444: input TextView "캐릭터 가져오는 중", H2, 취소 visible.
  - 1385: 취소 gone (the last sample with 취소 was before it; 4 samples had it).
  - 3599: activeElement H3 "1개 항목을 가져왔습니다"; 3900: input TextView "1개 항목을 가져왔습니다".
- Screenshots: rep1-after-tap.png (taken right after tap return), rep1-end.png (result card "1개 항목을 가져왔습니다", "성공적으로 임포트 됨.", buttons "가져오기 되돌리기" and "확인").
- Observation: a11y focus on 취소: no (0 of 97 samples). 취소 visible in 4 samples.

## Between reps (setup bypass, not a TalkBack check)
- CDP DOM click on "가져오기 되돌리기" (declared bypass). Home empty again: "캐릭터 (0)", "모든 캐릭터가 휴지통에 있습니다." (the card sits in the trash). Then `tb.mjs next` x20 to "캐릭터 가져오기", `tb.mjs activate`, picker verified as before.

## Rep 2
- Poller rep2-poll.txt; `pick --name cp1-medium.png` match bounds=[189,552][544,619] exit 0; `tap` exit 0; tap return 1796704110279.
- Transitions (ms after tap return; a11y focus null throughout, 0 of 96 non-null):
  - -3272: activeElement BUTTON "캐릭터 가져오기".
  - 174: input TextView "캐릭터 가져오는 중", activeElement H2 "캐릭터 가져오는 중", 취소 visible (first sample).
  - 1394: 취소 gone.
  - 2989: input TextView and activeElement "1개 항목을 가져왔습니다".
- Screenshot rep2-after-tap.png: card shows "캐릭터 가져오는 중", "cp1-medium.png", step "파일 읽기" (with "내용 확인" next), "0.0 MiB / 19.1 MiB", buttons "취소" and "백그라운드에서 계속".
- Observation: a11y focus on 취소: no (0 of 96 samples).

## End
- `session.ps1 -Action off` read-back: enabled_accessibility_services `null`, accessibility_enabled `0`, tts_default_synth `null`, wifi_on 0, mobile_data 0 (equal to before). Independent guard read-back: null / 0 / null.
- `rm -f /sdcard/Download/cp1-medium.png` exit 0; `ls` of it -> "No such file or directory".
- `forward --remove tcp:6272` exit 0 (tcp:6271 removed by session off). reverse --list: empty. forward --list: only the foreign 6311 entry.
- net-status at end: `wifi_enabled=off associated=no validated=no`. mCurrentFocus: RisuTanium MainActivity.
- Own poller processes (pids 37384, 30724) ended; the first poller (58976) was stopped.

## State left on the phone
Empty Home, UI language Korean, one trashed "C322 Medium Card" (the imported synthetic card), onboarding skipped. Lease not renewed or released by me.

## Rows
Row 3c: DONE (both reps). Not run: nothing.

---

## raw: run4/result.md

STATUS: DONE (A1, A2, B1, B2 all ran; observations only, no judgement)

### Run 4 result (#1524 Android rows), phone 1 serial 29f3cde9193f7ece (SM-N960N)

## Summary
- Rows run: A1, A2, B1, B2. Rows not run: none.
- Build: apk-readback `package=io.github.yor42.risutanium base_apk_sha256=e447847de7b477d09920ee7f425cdadce01f1e5c1e3ea84d07f50e6347fb2e32 match=yes` (exit 0), equal to the pinned E447847D...2FB2E32.
- WebView (Browser.getVersion via /json/version on own forward 6272): `Chrome/156.0.8078.47`, UA `... Android 10; SM-N960N ... wv ... Chrome/156.0.8078.47`.
- Battery temperature (dumpsys battery, tenths of C): start 328, mid 325, after A2 324, end 324.
- Wi-Fi: start `wifi_enabled=off associated=no validated=no` (exit 0); end identical (exit 0). Not taken before the app launch separately (the app was already running in front at start; the launch command reported "intent has been delivered to currently running top-most instance").
- Ports: DevTools forward used 6272 (common.md); the run file said 6271 for CDP, 6271 was not used. Forward: `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_22133` exit 0. Removed at the end (`forward --remove tcp:6272` exit 0). Start `reverse --list`: empty (exit 0). `forward --list` at start: only `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_27586` (not ours, not touched). End `reverse --list` empty, end `forward --list` empty line (exit 0). (The foreign 6311 forward line was not in the end list; it was not removed by me.)
- Fixtures pushed: `/sdcard/Download/cp1-card.png` (1,002,060 B; device sha256 a26865de9e291727176813a7dcc8eb1bb9925685be8a8f213ee186cddf896c64, equals the manifest sha256 of card-set5-1.png) and `/sdcard/Download/cp1-triggers.json` (303 B). Pushed with plain guard `push`, not fixture-push.ps1 (the Note 9 profile allows push to any name, and the script would have needed a local copy under the new name). touch + MEDIA_SCANNER_SCAN_FILE broadcasts were sent; the picker listed both. Both removed by exact name at the end (`rm -f` exit 0 each); `ls` of each exits 1 "No such file or directory".
- Adaptation: the launch of the app was not needed (already in front). At start the app showed the Settings "Backup & Files" modal (leftover from an earlier run); I closed it with the modal's close button and the Settings menu close button (guarded locate-css + tap) before the rows. Offset recorded as `offset x=0 y=63` (measured by matching the close button's CSS rect to the screenshot).
- Guard log with all calls: `run4\adb-commands.log`. Non-zero exits in it: six exit 2 at the start (my wrapper dropped the `--` argument), one exit 2 for `--out` placement, two exit 99 (a locate older than 5 s; a locate already used), one exit 6 (locate-css "button" with text matched 2 elements), plus the two expected `ls` exit 1 after removal. No exit 89/92/93/95/97/98, no PICK-LOCK. Each picker `pick` ran only when `dumpsys activity activities` mResumedActivity named `com.android.documentsui/.picker.PickActivity`; each `pick` matched (first try).

## A1 (Add Character -> Import Character, pick cp1-card.png)
Before: Characters list header text "500 Character" (home button "Characters (500)").
Commands (guard prefix omitted):
- locate-css `button.rounded-full.absolute.bottom-2.right-2` exit 0 -> tap exit 0. Screenshot `a-1.png`: bottom sheet "Add Character" with "Choose from RisuRealm / Choose over 1000 characters in RisuRealm", "Import Character", "Create from Scratch", "Create Group Chat", "Cancel".
- locate-css `button` text "Import Character" exit 0 -> tap exit 0. `shell dumpsys activity activities` mResumedActivity: `com.android.documentsui/.picker.PickActivity`. Screenshot `a1-picker.png`: Korean system picker "다운로드", listing cp1-card.png (1.00MB, PNG 이미지), cp1-triggers.json (303B) and others.
- `pick --name cp1-card.png` -> `match bounds=[189,552][467,619]` exit 0; `tap` exit 0.
Observed after the tap:
- `a1-after1.png` (about 1 s): the Add Character sheet was no longer shown; bottom sheet "Importing characters", "cp1-card.png", step "Check contents", progress bar, "Assets 0 / 6", "Save assets", "This step can't be stopped midway", button "Keep going in the background".
- `a1-after4.png` (about 4 s): "Importing characters / cp1-card.png", "Imported 1 item", "Imported Character", buttons "Undo import" and "OK". Characters list header "501 Character".
- mResumedActivity after: io.github.yor42.risutanium/.MainActivity.
- Tap on "OK" (locate-css `button` text "OK", exit 0, tap exit 0): the app opened the chat of the new character; `a1-ok.png` shows title "C322 Set Card 1", first message "Hello."; character Description "Synthetic PNG card for import timing." (name equals the manifest cardName "C322 Set Card 1"). Home later showed "Characters (501)" and a "Continue your story" card "C322 Set Card 1 / Chat 1".
- Count before/after: 500 -> 501. No alert text other than the above. The Add Character dialog was closed by the time of the first screenshot after the pick.

## A2 (cancel path: Add Character -> Import Character -> picker -> Back)
- From Home: locate-css `button` text "Characters (501)" -> tap; locate-css `button.rounded-full.absolute.bottom-2.right-2` -> tap; locate-css `button` text "Import Character" -> tap (all exit 0). mResumedActivity: `com.android.documentsui/.picker.PickActivity`; screenshot `a2-picker.png` taken (same picker as A1).
- `shell input keyevent KEYCODE_BACK` exit 0 (one press); after 2.5 s mResumedActivity: io.github.yor42.risutanium/.MainActivity.
- `a2-after.png`: the "Add Character" sheet visible again with its five buttons ("Choose from RisuRealm", "Import Character", "Create from Scratch", "Create Group Chat", "Cancel"); background list header "501 Character". DOM button list: Import Character, Cancel and others present. No import alert shown.
- Dialog usable check: locate-css `button` text "Cancel" exit 0, tap exit 0; `a2-cancel.png`: sheet closed, list visible, "501 Character" (unchanged, no import occurred).

## B1 (Trigger V2 .json import)
Setup (UI only, on the just-imported synthetic character "C322 Set Card 1"): Chat sidebar button -> "Character" tab -> Scripts icon (aria "Scripts") -> "Trigger script" section showed V1 (selected, "Trigger V1 is deprecated. It might be removed in the future.", "No scripts"), V2, Lua. Tapped "V2" (`b-2.png`): web confirm "Changing the trigger type discards the current triggers. Continue?" with NO / YES; V1 held no scripts; tapped "YES" (`b-3.png`: V2 selected, "Edit" button). Tapped "Edit" -> trigger editor (`b-4.png`), whose list held one row "New Event" (DOM `.trigger-item` texts: ["New Event"]); bottom icon buttons aria-labels "Add", "Export", "Import" (class `border-t-darkborderc`).
- Count before: 1 row ("New Event").
- locate-css `button.border-t-darkborderc` text "Import" exit 0 -> tap exit 0; mResumedActivity `com.android.documentsui/.picker.PickActivity`; `b1-picker.png` shows the same Korean picker listing cp1-triggers.json.
- `pick --name cp1-triggers.json` -> `match bounds=[189,741][542,808]` exit 0; `tap` exit 0.
- After 3 s: mResumedActivity MainActivity; `b1-after.png` and DOM `.trigger-item` texts: ["New Event","cp1 trigger A","cp1 trigger B"]. Count after: 3 rows. No alert.

## B2 (cancel)
- locate-css (same selector, text "Import") -> tap exit 0; mResumedActivity `com.android.documentsui/.picker.PickActivity`.
- `shell input keyevent KEYCODE_BACK` exit 0 (one press); after 2.5 s mResumedActivity MainActivity.
- `b2-after.png`: trigger editor still open with the same three rows; DOM `.trigger-item`: ["New Event","cp1 trigger A","cp1 trigger B"] (3 before, 3 after). No alert or confirm; the editor's "Close" button present.

## State left
- The profile now holds 501 characters (the imported synthetic "C322 Set Card 1", not removed; its trigger type was switched to V2 and it holds the three trigger rows above). The 500-character synthetic profile otherwise untouched.
- The editor was closed with its "Close" button and the app left on the characters list (Home -> Characters), in front.
- Screenshots (all under run4): home-0, home-1, home-2, a-0, a-1, a1-picker, a1-after1, a1-after4, a1-ok, nav-0, nav-1, nav-2, b-0, b-1, b-2, b-3, b-4, b1-picker, b1-after, b2-after, a2-picker, a2-after, a2-cancel.
- Helper scripts in run4 (g.ps1, loc.ps1, tap.ps1, pick.ps1, shot.ps1, ev.mjs): ev.mjs is a read-only CDP `Runtime.evaluate` client on own port 6272 that read DOM text and rects (button labels, trigger-item row texts, character-count text, Browser version); it sent no input and read no settings or key fields. All input went through the guard.
- No incidents: no input landed in another app, no PICK-LOCK, no network prompt.

---

## raw: run2/page-probe.json (summary only)

## raw: run2b/relay.log
```
{"t":"2026-12-08T03:30:14.790Z","method":"POST","url":"/v1/chat/completions","bytes":5038,"ua":"tauri-plugin-http/2.8.0","auth":"present","shape":{"keys":["model","messages","max_tokens","stream","response_format","temperature","top_p","frequency_penalty","presence_penalty","repetition_penalty","min_p","top_a","top_k","thinking_tokens"],"model":"Qwen4-35B-A3B-Q4_K_M","temperature":1,"max_tokens":800,"stream":false,"rf":{"type":"json_schema","name":"format","strict":true},"nmsg":5},"status":200,"ms":150828}
{"t":"2026-12-08T03:31:41.011Z","method":"POST","url":"/v1/chat/completions","bytes":5150,"ua":"tauri-plugin-http/2.8.0","auth":"present","shape":{"keys":["model","messages","max_tokens","stream","response_format","temperature","top_p","frequency_penalty","presence_penalty","repetition_penalty","min_p","top_a","top_k","thinking_tokens"],"model":"Qwen4-35B-A3B-Q4_K_M","temperature":1,"max_tokens":800,"stream":false,"rf":{"type":"json_schema","name":"format","strict":true},"nmsg":7},"status":200,"ms":63230}
```

## raw: end net-status / reset end
wifi_enabled=off associated=no validated=no
# Reset end: not clean

serial: 29f3cde9193f7ece
request: dev-p1-phone

## Packages

## Guard calls

## Outcome
NOT CLEAN: no start baseline for this request and phone in the run folder
Released without --clean; the next holder owes a reset.
