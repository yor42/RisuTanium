STATUS: RAN S1-S4 (audible sequence done on schedule); audibility itself not heard by me, a person must confirm. Earlier attempt: result-attempt1-superseded.md.

# Run E result (rowsweep3), Note 9 phone 1 (29f3cde9193f7ece), pinned debug APK, Wi-Fi off

Run dir: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep3\runE. All adb through adbg (wrapper g.ps1 forwards args in the template form, no token inside). Token never written. Lease renewed before every step. PC clock and phone clock agree within about 1 s (phone `date` 08:28:29 vs PC 08:28:28).

## Start / reset
- First action 08:18:47. Lease-renew: granted.
- Helper `start --apk --apk-sha256` (first call this run): exit 3, "install -r returned exit 1" (same as attempt 1).
- Pinned APK sha256 read back on the PC: 37745AB8B0AA0B1F74A2EA90BFFB30DDFBF593E3D56000197397779CBF160D5C (matches brief).
- My own guard call `install -r <pinned apk>` (install1-output.txt): `adb.exe: failed to install ...rowsweep3-debug.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]`, exit 1. No signer detail beyond that text. apksigner not run (not in the allowed forms).
- MC-3874 path: `uninstall io.github.yor42.risutanium` -> `Success`, exit 0 (uninstall-output.txt). `install -r <pinned apk>` -> `Performing Streamed Install` / `Success`, exit 0 (install2-output.txt). Synthetic data only (confirmed by the PR session).
- Device base.apk hash read-back: NOT done by me (no allowed guard form pulls base.apk); the install reported Success for the pinned file whose hash is above.
- Helper `start` again: status ok, removedHelpers [], stranded [] (census-start.txt, reset-start-evidence.md). It printed `"resetDone": false` in its JSON but status ok; lease-status then showed needsReset false for the phone, and `device` claims were not part of this run.
- `net-status` start: `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty. `reverse tcp:6276 tcp:6276` -> 6276, exit 0 (served only by my scratch https mock mock2.mjs, pid 52320, own port, no relay). `forward tcp:6277 localabstract:webview_devtools_remote_7403` -> 6277, exit 0.
- Fresh profile after the uninstall (notice "No saved data was found", e01.png). Onboarding: language English chosen, "Skip setup" (e02, e03).

## Setup (all via CDP DOM clicks and value sets inside the app, synthetic; screenshots e04-e19)
- Connection "Mock conn" Custom endpoint https://127.0.0.1:6276/v1, key synthetic-key-0001, model "Mock model" (id mock-model) (e04-e06). Task preset "Synthetic Preset" with Mock model (e08). Assistant "Synthetic Assistant", persona "A synthetic persona." (needed for Start Hybrid chat).
- Voices on this device: Device-speech connection and one voice entry "The device's default voice". Their names show as UUIDs (my name field index was wrong, the name was not saved; observation only; e12, e14).
- Assistant Voice = that voice entry, Read replies On demand, Quick Chat On demand, Language field EMPTY (checked in e15, e18, e20 before and after), speaking rate 1, Test voice text changed by me to: "Hello. This is a synthetic test of the default voice. It should sound like a clear English speaker, reading one sentence after another at a normal pace, for about ten seconds." (e19).
- Input slips (own app only, corrected): first connection form fill put URL into the Name field and the key into the URL field (3 inputs, I assumed 2; e04); I re-set all three fields (e05) before Save. No input reached another app. No text went into the Language field.
- Hybrid chat: sent "Say kor" with mock reply "안녕하세요. 이것은 합성 테스트입니다." and "Say mix" with reply "Hello 안녕하세요 world 테스트" (S2-pre.png shows both, each with a Read aloud button). Mock log shows both ARRIVE/DONE at 23:27:58Z and about 23:28:1xZ.
- Media volume baseline (base-dumpsys.txt STREAM_MUSIC): Muted false, speaker 6 of 15. Not touched by me. Ringer shows mute icon (unchanged, not touched).

## Schedule marks (PC clock; full text in marks.txt)
- Planned S1 08:41:00 written up front (dispatch: not before 08:40). Gaps were 60 s from the end of the previous speech (focus abandon) to the next start.

| Step | Start (click) | Speech (AudioTrack started -> stopped) | Focus abandon | Ended by |
|---|---|---|---|---|
| S1 Test voice Play then Stop | 08:41:00.015 | 08:41:01.589 -> 08:41:08.318 | 08:41:08.319 | Stop click 08:41:07.067 |
| S2 Read aloud, Korean | 08:42:10.061 | 08:42:11.524 -> 08:42:14.985 | 08:42:15.404 | natural end |
| S3 Read aloud, mixed | 08:43:16.037 | 08:43:17.482 -> 08:43:20.478 | 08:43:20.884 | natural end |
| S4 After each reply, bar Stop | 08:44:22.010 (Send) | 08:44:23.577 -> 08:44:27.324 | 08:44:27.327 | bar Stop click 08:44:26.054 |

Gaps: S1 end 08:41:08.3 -> S2 08:42:10.1 (about 62 s); S2 end 08:42:15.4 -> S3 08:43:16.0 (about 61 s); S3 end 08:43:20.9 -> S4 08:44:22.0 (about 61 s). Silent prep during gaps: navigation, and before S4 the Read replies change to After each reply plus ctl-auto and typing "Say auto" (no send).

## Signals per step (state signals only; I cannot hear)
Files per step: S<n>-during.png, S<n>-late.png or S<n>-afterstop.png, S<n>-dumpsys / -signals.txt, S<n>-logcat.txt (filtered; S4-logcat.txt holds the whole span, S4-logcat-full.txt is the raw `logcat -d`).
- S1 (during, 08:41:02): Play greyed, Stop enabled (S1-buttons-during.txt, S1-during.png). dumpsys audio: focus stack entry pack io.github.yor42.risutanium TtsHost, `gain: GAIN_TRANSIENT_MAY_DUCK -- flags: PAUSES_ON_DUCKABLE_LOSS`, usage MEDIA, content SPEECH; requestAudioFocus 08:41:01:461; AudioTrack piid 559 uid 1000 started 08:41:01:589. After Stop (S1-afterstop-signals.txt): track state stopped 08:41:08:318, releasing player 08:41:08:325, abandonAudioFocus 08:41:08:319, focus stack empty. The tap on Stop was at 08:41:07.067 (before the click call) so stop and abandon followed it by about 1.25 s (includes the node call start-up, not separately measured).
- S2: button state during: message button "Stop reading" plus bar "Stop reading"/"Stop all speech" (S2-buttons-during.txt). requestAudioFocus 08:42:11:474, track piid 567 started 08:42:11:524, stopped 08:42:14:985, abandon 08:42:15:404 (natural end after about 3.5 s). Same GAIN_TRANSIENT_MAY_DUCK entry during.
- S3: same pattern: focus 08:43:17:431, track piid 575 08:43:17:482 -> 08:43:20:478, abandon 08:43:20:884 (about 3.0 s). 
- S4: reading began with no tap on Read aloud after the Send click: Send 08:44:22.010, mock ARRIVE 23:44:22.280Z, requestAudioFocus 08:44:23:537 (about 1.5 s after the click), track piid 583 started 08:44:23:577. S4-during.png: reply text shown, message button "Stop reading", bottom bar "Stop reading" / "Stop all speech" / "Reading aloud". Bar "Stop reading" clicked (CDP click on the last "Stop reading" button, which is the bar one) 08:44:26.054; track stopped 08:44:27:324, abandon 08:44:27:327, about 1.27 s after the logged click time. S4-afterstop.png: button back to "Read aloud", no bar, no visible notice.
- Language/voice signals from logcat (Samsung SMT engine process pid 25501, not the app): for EVERY step the engine log shows `onGetDefaultVoiceNameFor : kor-KOR-default = ko-KR-default`, `[Synthesize] request = ko-KR-default`, `[LoadLanguage] : kor-KOR-[f00]`, `[Synthesize] kor-KOR-f00 Speed[100] Pitch[100] ... Caller[10498-io.github.yor42.risutanium]` (S1 08:41:01.4-.5, S2 08:42:11.4-.5, S3 08:43:17.4, S4 08:44:23.5). This includes S1 and S4, whose text is English: the engine was asked for the Korean default voice (ko-KR-default) for English text too, the device default language being Korean (system UI is Korean; tts_default_synth and tts_default_locale were null on 12-21). The `[Synthesize] text =` lines are encoded and unreadable. No logcat line from the app itself (TtsHost shows only `page start`). I do not know what the listener heard; the PR session asks the maintainer. This was only read from the first lines of each step's log window, later chunk requests were not compared.

## Rows ran / not run
Ran: S1, S2, S3, S4 (all four started on schedule, each captured). Not run: nothing else was briefed. No Language-field text typed by me (checked empty in e15/e18/e20). The mock was used only to create the Korean and mixed messages (silent, On demand) and for the S4 reply.

## Deviations / disclosures
- Brief section 2 lists no `forward`, `shell input`, `dumpsys audio` or `logcat` forms; I used `forward tcp:6277 ...`, `shell dumpsys audio`, `shell logcat -d` and `shell date` through the guard (all exit 0, no refusal), as earlier B runs did. No `shell input` was used at all: every tap was a CDP DOM click (Play, Stop, Read aloud, Send, bar Stop), not a finger tap.
- Test voice text was lengthened by me (see Setup) so S1 lasts about 7 s before Stop.
- S2/S3 texts are single short sentences (about 3 to 3.5 s of speech), shorter than the 10-15 s the brief estimated.
- Original `install -r` failed with the signer mismatch above, uninstall plus install per MC-3874 as the dispatch directed.
- No Wi-Fi window opened. No lease lapse, no guard refusal (no exit 89/92/93/95/97 in adb-commands.log). No input in another app.

## End
- `forward --remove tcp:6277` exit 0; `reverse --remove tcp:6276` exit 0; `reverse --list` -> empty. `forward --list` shows only phone 2 lines (2ac80128013f7ece, tcp:6311 and tcp:6313), not mine, never used.
- Mock pid 52320 stopped (my own).
- `net-status` end: `wifi_enabled=off associated=no validated=no`.
- Helper `end`: status ok, released, needsReset false, baseline equal (census-end.txt).
- Residual in the app (synthetic): connection, model, preset, assistant, voice/connection, Hybrid conversation with "Say kor", "Say mix", "Say auto" and mock replies. Read replies is left at After each reply. App left in front on the Hybrid chat.
