# Findings 2026-12-21: Note 9 device-row sweep 2 (Wi-Fi window, #2305, #2393, #2346, #2372, #2369, #2374, #2428, #2513, #2514)

Ticket session `claude/rowsweep2`. Refs #2305, #2393, #2346, #2372, #2369, #2374, #2428, #2513. Raw per-run result files are in `Agents/stages/rowsweep2/` (`A1`..`A5` on phone 2, `B1`..`B4` on phone 1; screenshots stay in scratch `%TEMP%\risu-b715\rowsweep2\run{A,B}`). Verdicts are mine, taken from the runners' observation files, the mock logs and the guard log lines they quote; a runner's handback is not evidence. I opened no screenshot of a notification shade. Runners cannot hear audio: every "speech" claim below is app state, `dumpsys audio` and logcat, not sound.

## Build identity and limits (read first)

- Source: origin/main `1d237a8b20d9019df539d38f4228e6f9cecf9a5d` (contains #2530 Wi-Fi window, #2524 E3, #2526 TTS bridge), debug APK built from the scratch tree `%TEMP%\risu-b715\rowsweep\src` (detached HEAD) through `build-apk.ps1`.
- **Dirty state:** not a pure main build. The scratch patch is the same as sweep 1 (`Agents/stages/rowsweep/scratch-patch2.diff`, sha256 `b8537dc3f8a79b3ffc604eec8629159e5f806acbe97763250d667c49264a6a91`, reproduced as `scratch-patch2-applied.diff`): it adds a test CA as an extra root and maps `mock.test` in `streamed_fetch.rs`, opens `mock.test` and `127.0.0.1` through a socket factory trusting that CA in `SchedTransport.kt`, and adds the public cert. `git status` of the build tree: `M SchedTransport.kt`, `M gradlew` (line endings only), `A rowsweep_ca.pem`, `M streamed_fetch.rs`; `git diff --ignore-cr-at-eol` is those three files, 57 insertions, 3 deletions. The patch does not touch scheduling, claim, visibility, notification, TTS or app-data code.
- **APK for every row: `rowsweep2-debug.apk`, sha256 `1EDE87ACEBDC2AD33BF56FF869F3C778F097BF8826BBC2F91DFCAD8E1036625E`**, installed by the lease helper on both phones. The endpoint was `https://127.0.0.1:<port>/v1` through `adb reverse` to a PC https mock (`Agents/stages/rowsweep2/mock2.mjs`: scripted tool calls, delay and text files; logs time, path, stream, status, advertised tool names, and the first 160 characters of a tool result).
- Phone 2 (`2ac80128013f7ece`, Android 10) ran the Wi-Fi rows; phone 1 (`29f3cde9193f7ece`, Android 10) the TTS and E3 rows, concurrently. Both leased through workflow-control; each run was one `device-tester` subagent registered with the dispatch hook; both released clean by the end helper (`needsReset=false`, no helpers, no window).
- **Signer mismatch (MC-3874):** phone 1 refused the first install with `INSTALL_FAILED_UPDATE_INCOMPATIBLE: ... signatures do not match previously installed version` (note in `Agents/stages/rowsweep2/signer-mismatch.txt`). The helper had already run `pm clear`; I then uninstalled `io.github.yor42.risutanium` (no `-k`) and installed the pinned APK. Synthetic data only; no apksigner certificate hash was taken.
- Wi-Fi: Wi-Fi windows were opened only on phone 2 through `wifi-window open` and closed with `wifi-window close`; `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end of every run and `wifi-window status` read `none` at the end. Fold 7 and Tab S9 untouched.

## Verdict table

| Row | Source | Verdict | Evidence |
|---|---|---|---|
| WA6 and Wi-Fi window smoke: status none, off/no/no, open 3 min gives on then on/yes/yes, status shows the window, close gives off/no/no and none | #2428 | PASS | `A1`: every read matched. After `open` the first `net-status` read `wifi_enabled=on associated=no validated=no`; on/yes/yes from the read at about 17 s on |
| DV-7 swipe-away, reply persisted and notified with no tap | #2305 | PASS | `A2` H1: `pidof` empty after the swipe, job `SchedJobService` started 62 s after the slot, one request, reply "Synthetic reply one" stored after H1, a `scheduled_runs_v1` notification record posted with no tap. Needs the Wi-Fi window (MC-14410); #2512 is closed as not a defect |
| DV-9 Doze delay recorded | #2305 | PASS (forced idle); natural Doze OWED | `A2` H2: `deviceidle force-idle` allowed, job stayed `RUNNABLE/WAITING` for 8 min 20 s inside `mState=IDLE`, request about 1 s after `unforce`. Only the forced variant ran (MC-14532) |
| DV-13 app opened during a native run | #2305 | **FAIL** (no duplicate: PASS) | `A3` H3 and `A4` H5, each with the app opened 16 to 22 s after the request: one request, one reply stored once; but no mirror or running line, no Stop and no turn or reply in the open view until the conversation is reopened. Issue #2553 |
| DV-14 force-stop then launch: missed, re-armed | #2305 | PASS | `A3` D1 (daily): force-stopped, nothing ran at the slot, a request started about 1 s after launch (2 min late, within the 15 min grace) with `Last: started` and `Next: Dec 22, 2026, 10:12 PM`; `A5`: a Once row two grace periods old reads `Last: missed` with Run now. The within-grace case runs at launch rather than reading "missed" |
| DV-16 job timing on Android 10 | #2305 | PASS (10) / OWED (16) | lateness behind the slot with Wi-Fi validated: H1 62 s, H3 126 s (app hidden, process alive), H5 31 s; H2 8 min 20 s under forced deep idle. No Android 16 phone |
| DV-5 notification Stop | #2393 | PASS (slot hit with the app in front) | `A3` H4: the filtered dump lists the keepalive notification with the action `Stop`; the shade card showed "Working on your request..." and a Stop button; after the tap the card read "Stopped", the job ended at once, the row read `Last: failed`, no reply. The run started with the app in front, not hidden (a scheduling slip, disclosed by the runner) |
| D3 Run now while a reply is live elsewhere: leave question | #2513, #2346 | PASS (YES path); NO path with X live not observed | `A5`: with X's reply in flight, YES on the Run now confirm showed "Leave this conversation? A reply in progress stops, and a conversation that is not saved is lost." with NO and YES, in both attempts. Attempt 2 answered YES: X ended `(stopped)`, Y sent (one request) and the row read `done by you`. In attempt 1 X's reply ended 3 s before NO was tapped, so "X stays live after NO" is unproven |
| Pencil over YES at 360 dp | #2513 | CONSISTENT with a system overlay | `A5`: the translucent pen circle sits at the right screen edge in every frame with and without the dialog and covers only the right end of YES; matches the S Pen overlay reading of `Agents/stages/2513/STAGE_HANDOFF.md`. Not toggled off in system settings |
| TTS D1 engines | #2514 | PASS (data) | `B1`: three TTS services enabled (`com.samsung.SMT`, `com.google.android.tts`, `io.github.yor42.tbdriver`); `tts_default_synth` and `tts_default_locale` are `null` |
| TTS D2 grouped voice list | #2514 | PASS | `B1`: groups 영어(DEFAULT/D01/F00), 한국어(DEFAULT/F00) with indented entries; no Google voices listed |
| TTS D3 English Test voice, Stop | #2514 | PASS on state; audibility unproven | `B1`: focus `GAIN_TRANSIENT_MAY_DUCK` with `PAUSES_ON_DUCKABLE_LOSS` while playing, a uid-1000 AudioTrack started and stopped, focus abandoned at the end and on Stop; Play/Stop flipped |
| TTS D4 Korean and mixed Read aloud | #2514 | INCONCLUSIVE | `B1`: both readings started, focus and tracks as D3, no notice. Whether the engine spoke the right language needs a listener |
| TTS D5 auto reading after a reply, bar Stop | #2514 | PASS on state | `B2`: reading began with no tap, bar "Stop reading / Stop all speech / Reading aloud"; Stop stopped the track and abandoned focus within the tap-to-date resolution (1 s) |
| TTS D6 focus flags and none afterwards | #2514 | PASS (natural end of a long reading not run) | `B2`: flags present while reading; zero focus entries after Stop, HOME, POWER and at the end |
| TTS D7 HOME and POWER while speaking | #2514 | PASS with a caveat | `B2`: HOME stop 0.75 to 1.75 s, POWER 1.1 to 2.1 s after the key, so the plan's 1 s bound is neither shown nor refuted at a 1 s clock; focus released; `visibilityState` read `hidden` then `visible`; on return the button reads "Read aloud" with no visible notice (an sr-only status says "Stopped reading") |
| TTS D7b reply finishes while hidden | #2514 | PASS | `B2` attempt 2 (the Send click through CDP while hidden, because the mock answers in milliseconds): no focus request, no AudioTrack, no `tts.speak` line before or after the return; reply stored |
| TTS D8 `is-IS` notice | #2514 | PASS | `B2`: notice "This device has no voice data for this language. Install it in your device's speech settings, or choose another voice." with a "Speech settings" button that opened the Samsung TTS settings page; no focus request, nothing audible |
| TTS D9 real in-WebView reload | #2514 | PASS | `B3`: CDP `location.reload()` with the same pid 20894; `page start`, AudioTrack stop and `abandonAudioFocus` within 5 ms; no `onWebViewCreate`; no `stop page` line exists in the logcat window; a new Read aloud spoke and the bar Stop silenced it. An unexplained 2 s AudioTrack from the app's own uid at 21:37:23 (before the new Read aloud) is recorded in #2555 |
| TTS D10 engine disable then enable | #2514 | OWED | `pm disable-user` refused, exit 89 (DZ-6); engines left enabled (MC-14531) |
| TTS D11 `__risuTaniumHost` and `speechSynthesis` | #2514 | PASS | `B1`: `"object"` and `"undefined"` |
| TTS D12 TalkBack | #2514 | OWED (optional row) | not run |
| TTS D13 Android 11+ `<queries>` | #2514 | OWED, needs the maintainer's Tab S9 | MC-14530; not touched |
| TTS D14 ducking | #2514 | OWED | no sounding may-duck source: two posted notifications were silent and raised no focus request; our focus entry stayed `loss: none` (MC-14531) |
| E3-1 open character read without a question; other character asks Yes/No | #2374 | **FAIL as specified on Android** | `B4`: no surface binds the assistant to an open character on Android (Hybrid mounts only with no character selected; Quick Chat compact starts only on desktop), so the first read of "Synthetic Alpha" also asked. The Yes/No question for another character (Beta) worked: Yes returned data, No returned `Error: that character is not in the granted scope; ask the user to open it.`. Issue #2551 |
| E3-1 private-card question | #2374 | OWED | the character editor has no private setting (only imported cards carry one); needs an imported private card |
| E3-2 Stop while a question shows: question withdrawn | #2374 | **FAIL** (cannot be run) | `B4`: the question sheet is modal and hides Stop; the Back key answered the question as No and the run continued. Issue #2552 |
| E3-3 switch off then on mid-reply refuses later reads | #2374 | PASS (off across a call); the on-again leg not reached | `B4` variant 2: with "Read app data" off, the next read returned `Error: app data is not available in this run.` with no question; the mock's script ended there, so "on again restores later reads" is not shown. Variant 1 (both toggles between two calls): later reads were not refused, as expected |

## Failures filed

- #2551 Android has no way to run an assistant over an open character, so the first app-data read always asks (E3-1).
- #2552 A reply cannot be stopped while an app-data read question shows (E3-2).
- #2553 Open conversation shows no mirror line, no Stop and no reply while a native scheduled run writes to it (DV-13).
- #2555 tracker for the rows still owed (needs the maintainer, another device, a guard form or a fixture).

## Incidents and disclosures

- Runner input slips, all inside the app and corrected: stray keyboard keys typed into the schedule and model-name fields (A2, A3, B1); taps absorbed by the modal E3 question (B4); a few tap batches without a screenshot between taps in A5. No input reached another app.
- Token handling: runner A1 wrote the lease token into a helper script `renew.ps1` once and deleted it at once, unused; the token was never printed or put in a result file (I grepped all copied result files for both tokens: none). The Write call may remain in that subagent's transcript.
- Shade and notification reads: runner A3 opened the shade once to find our card (other apps' cards were in the frame and were neither described nor opened; I opened no shade screenshot) and used `dumpsys notification --noredact` once, host-filtered to our package; runner A2 printed a `-Context` jobscheduler read that showed other packages' lines (not kept). Later reads were strictly filtered.
- `pm list packages -d` was sent once outside the brief's form list (B3, read-only; the guard passed it).
- Two synthetic notifications (`rs2duck`, `rs2duck2`) posted by `cmd notification post` remain on phone 1 (the guard has no cancel form); the end helper's `pm clear` clears app data, not these.
- Left on the devices: nothing of mine except the two notifications above. A forward `tcp:6311` for phone 2 (to `webview_devtools_remote_3197`) was present from the start of the sweep, is not mine, and was left alone; every reverse I created was removed (`reverse --list` empty on both).
- Dispatch notes: sizing of one dispatch is capped at 30 minutes (`timeouts.maximum`), so each phone ran several dispatches in one lease; a first dispatch registration failed on the device track cap until the finished dispatches were closed with `finish`.

## Not done / next

- Owed rows are in #2555.
- A pure-main APK (no scratch patch) was not built; the hidden-run rows need the patch only to reach the mock, not for any behaviour they check.
- Decisions for lane A: #2551 (does Android get an open-character surface?), #2552 (how can a user stop a reply while a question shows?), #2553 (should the open page follow a native run?).
