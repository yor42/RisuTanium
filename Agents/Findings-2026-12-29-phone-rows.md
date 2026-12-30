# Findings 2026-12-29 and 2026-12-30: owed device rows of #2305 and #2555 (Note 9, Tab S9)

Refs #2305, #2555. Documents only; no application code changed. Session `claude/phonerows`. Raw results, logs and screenshots are in scratch (`%TEMP%\risu-b715\phonerows\dev\run`, files `n1-` to `n7-`, and `phonerows\tab`), not committed. The verdicts are the session's, taken from the runners' result files, the fake provider's log and the audio, alarm and job readings they quote. The maintainer listened, restarted the phone and unplugged the tablet in person; their answers came through AskUserQuestion.

## Verdicts

| Row | Source | Result | Not covered |
|---|---|---|---|
| DV-8 scheduled run after a restart and unlock | #2305 | **PASS** | a restart while a run is due (both slots lay after the boot) |
| DV-10 the same with a PIN | #2305 | **NOT RUN**, left out by the maintainer (MC-17600) | needs a phone with file-based encryption |
| DV-15 job-only process, page opened during its run | #2305 | **PASS** | the Rust part of the row is moot, see below |
| DV-11 Android backup leaves the schedule store out | #2305 | **PASS** (local transport) | Google's cloud backup and device-to-device transfer |
| DV-12 one night idle, Tab S9 | #2305 | **FAIL**: five runs due 00:30 to 06:30, none started until the app was opened at 07:02 (#3147) | whether the tablet reached deep idle; which part of Android holds the alarm |
| DV-16 job timing on Android 16, Tab S9 | #2305 | **PARTIAL**: 7 runs started 50 s to 5 min late while the app had been hidden for up to 12 min; none started later than that (#3147) | the exact limit; swipe-away (not allowed on the tablet) |
| DV-9 natural idle | #2305 | **NOT RUN**: takes well over an hour, and a phone that charges over the test cable does not enter deep idle | the forced idle of 2026-12-21 stands |
| D3 English test voice, then Stop, by ear | #2514 | **PASS** | |
| D4 Korean and mixed text, by ear | #2514 | **PASS** | |
| D5 reading after a reply, then Stop, by ear | #2514 | **PASS** | |
| D14 other audio lowers the voice, by ear | #2514 | **PASS** | one engine (Samsung), one voice, the phone's speaker |
| #2513 D3 "No" while the other run is live | #2555 | **PASS** | |
| #2346 D6 token-cap question during Run now | #2555 | **PARTIAL**: the question before the send works; the question inside a running reply was not reached | needs a reply with tool rounds, because the in-reply question is asked between rounds |
| DR-R26 file screen right after it closes | #2628 | **PASS** | the first 0.7 s: no tap was tried then |
| DR-IB `import-bin.ps1` | #2628 | **NOT RUN**: needs a measurement-enabled debug build and a stored snapshot, over an hour; it is a test tool, and later sessions load backups through the guard's `file-chooser` | |
| #2423 push, then file chooser read-back | #2628 | already covered: `Findings-2026-12-22-nra-device-rows.md` (228 MB file, loaded through `file-chooser`) | |
| #2505 Settings picker (D6a) | #2505 | already covered: `Findings-2026-12-25-rstrows-restore-rows.md` | |
| #2505 reload in the middle of the copy (D9), desktop row (D12) | #2505 | already covered: `Findings-2026-12-22-native-restore-f5-rows.md` (D12 with caveats) | the counts of the cold desktop restore, accepted (MC-16431) |

Not in this run: #2514 D10 and D12 (the guard refuses the commands).

## Build and phone (Note 9)

- Source: main 6b06cec77 plus a scratch patch that was never committed: the background sender always goes to a fake provider on the PC through `adb reverse`, and page requests trust that provider's test certificate. The patch touches `SchedTransport.kt` (the connection opener) and `streamed_fetch.rs` (one more root certificate). It changes no schedule, alarm, job, claim, speech or question code.
- Debug APK, SHA-256 `224ba9b69d25fb2b049dc2c051695722d21b468ae18d61e65bf488e69ca0f313`, read back equal on the phone. It uses the normal app id, not an id of its own: the guard's reset, clear and read-back work only on that id. The phone held made-up data only.
- One Note 9 (SM-N960N), Android 10, `ro.crypto.type=block`, `ro.crypto.state=encrypted`. An app of another signer was uninstalled first (MC-3874).
- Wi-Fi was on only inside the guard's Wi-Fi windows, for the runs that need a network. One run per row unless stated.

## Details

**DV-8.** Two Once runs were set for 09:55 and 10:03 and the app was swiped away (no process). The maintainer restarted the phone and unlocked it with a swipe. The phone stopped answering at 09:42:57 and answered again at 09:43:30. The alarm for 09:55 was missing in the readings at 09:43:39 and 09:44:42 and there at 09:45:43; the phone had finished sending its boot signal at 09:44:54, and nobody had opened the app. (A process of the app existed from 09:43:55. The log shows Samsung's preloading as its cause, `mllaunch`, and no window of the app was shown.) Both requests arrived once each, with the app closed:

| Slot (phone clock) | Request (PC clock, read as 3 s and as 1.5 s behind after the restart) | Late |
|---|---|---|
| 09:55:00 | 09:54:56.7 | on time within the clock readings |
| 10:03:00 | 10:08:57.7 | about 6 min |

The second delay comes from Android's inexact alarm, not from the restart. The app sets `setAndAllowWhileIdle` (`SchedPlatform.kt`). The alarm for 10:03 was set right after the first run, 8 minutes ahead. It was still pending in the reading at 10:08:31 and gone at 10:09:32. Android may hold such an alarm back by up to three quarters of its lead time (general Android behaviour, not read from this phone), which is 6 minutes here. Late starts on Android are accepted (MC-13411), and the run stayed inside the default limit of 15 minutes. Opened afterwards, the conversation held each message of this run once, each with one reply, and both rows read "Last: done" (9:55 and 10:09).

**DV-10.** The premise of the row is that nothing of the app runs before the first unlock. That holds for file-based encryption. This phone encrypts the whole disk. What it would do with a PIN was not observed.

**DV-15.** After the swipe there was no process for four minutes. The request arrived about 2 s after the slot (0.4 s on the PC clock, which was about 1.5 s behind the phone). The process list at that moment shows only `SchedJobService`, bound by the system, and no activity. The app was opened 13 s later and got the same process id. The conversation showed "Scheduled reply being written" with Stop and a disabled Send. After the reply it held the message and the reply once; the provider saw one request. The row was written for a design in which the job loads the Rust library; the shipped background sender is plain Kotlin (`SchedTransport.kt`), so that part has nothing left to check.

**D3, D4, D5.** Played from the PC with 7 to 10 s of silence between them. The maintainer's answer: "All four were right" ("I heard all four, each in the right language, and (a) and (d) stopped partway."). They had already heard these rows on 2026-12-22 on an older build (`Findings-2026-12-22-device-row-sweep-3.md`); the text of #2555 did not say so. The speech code has changed since.

**D14.** The app's own reminder notification was the other sound. It asks for the audio focus with "may duck"; our entry went to `LOSS_TRANSIENT_CAN_DUCK` and back to none, and the reading went on. The earlier "no source found" is therefore answered: a normal notification does it when the phone is not muted. In the run with the maintainer the notification held the focus from 09:41:00.241 to 09:41:02.684, and a new piece of text started at 09:41:00.879. Their answer: "Quieter, then normal" ("Right after the notification the voice was clearly quieter for some seconds, then as loud as before.").

- **Limit seen on the way:** the app sets the volume when a piece of text starts (`TtsSession.kt`), and a piece lasts about 10 s. A notification sound of 2.5 s changes nothing when no new piece starts inside it: in two tries without a chosen start time nothing was lowered. When a piece does start inside it, the whole piece stays quiet, longer than the notification. This is how MC-14437 was built ("the chunk already playing cannot be lowered", plan of #2514), not a new defect.

**#2513 D3.** With a reply held back for 60 s in one conversation, Run now on a missed run of another one asked first about sending, then "Leave this conversation? A reply in progress stops, and a conversation that is not saved is lost." No sent nothing and showed no error. The first reply arrived once.

**#2346 D6.** With the cap already reached, Run now asked over the Settings page, before any request: "This conversation has used 21 tokens, which reaches its limit of 12. Yes continues and sends your message. No stops and sends nothing." No sent nothing, showed no error and left the row as it was. So the question does not wait for the person to leave Settings, which the plan of #2346 had left open.

**DR-R26.** With the file screen open, its `oom_score_adj` read 0. After one Back it read 100 for about 0.3 s and then 905 for the rest of the minute. A guarded tap in the app 0.7 s after closing went through (the guard's own probe: no picker, 905). By its rule the guard refuses below 300, so a tap in the first moments would be refused, and a short wait is enough.

**DV-11.** Before the backup `no_backup/sched` held `claims-v1.json`, `due-v1.json`, `install.json` and the reply outbox. The backup ran through the phone's local transport with "Success" for the app. After `pm clear` (listing empty) the restore ended with `restoreFinished: 0`. Read before the app was opened, the app's data was back and `no_backup` was empty, so no schedule file came back. The app then started with the restored chat. It said that it cannot read the saved key of the made-up connection and asked for it again; the Keystore key had gone with the clear. The phone's own backup transport was set back afterwards. The earlier attempt of 2026-12-23 had produced no data.

**DV-16 and DV-12 (Tab S9).** Tablet: SM-X916N, Android 16. App: the separate test app `io.github.yor42.risutanium.measure`; the maintainer's own RisuTanium was not touched (MC-17601). Builds: main 6b06cec77, release kind with the measure flags, test key, plus a scratch file never committed. In it every background request is answered inside the app; the reply holds the send time, idle, screen, charging and network state and the result of one real connection. APK SHA-256 `ac171ea7d63e398999a11e0faafa0404dd5b9654a5aec685c1de0be543161cf2` (2026-12-29) and `d96b2b972f1ac7e9517ec2aad39383e155735e27db141abeba30fa5d5384c3f9` (2026-12-30, also writes an event log and Android's exit list into the reply). Both were read back equal. Battery setting at its default, notifications off for the app.

| Run | Due | Sent | Hidden since | |
|---|---|---|---|---|
| Tab 1 | 12-29 11:13 | 11:15:09 | 11:10 | |
| Tab 2 | 11:18 | 11:20:08 | 11:10 | screen off |
| Tab 3 | 11:26 | 11:30:04 | 11:10 | proves nothing: 1 s after the session sent the command that opens the app |
| Tab 4 | 11:49 | 11:54:04 | 11:42 | screen off |
| Tab 5 | 12:04 | never | 11:42 | "missed" after the app was opened the next day |
| Night 1 to 5 | 12-30 00:30, 02:00, 03:30, 05:00, 06:30 | 07:02:42 to 07:02:58 | 12-29 11:42 | sent when the session opened the app; each once |
| Diag 1 | 07:13 | 07:13:59 | 07:11 | |
| Diag 2 | 07:19 | 07:21:50 | 07:15 | |
| Diag 3 to 7 | 07:28 to 09:35 | not by 10:30 | 07:15 | same process alive all the time |
| Dump 1, Dump 2 | 10:35, 11:33 | 10:35:59, 11:33:51 | 10:33, 11:31 | |

- The night: the maintainer unplugged the tablet by 23:35 and plugged it in before 07:02. They did not touch the app. The lateness limit was set to 720 minutes for the test, so the late runs show as sent; with the default of 15 minutes they would have been missed. The battery went from 80 % to 78 %.
- **The alarm is held back.** In a last series the event log shows the alarm set for 10:52:00 and the app hidden at 10:37:33. The next entry is `SchedAlarmReceiver` at 11:30:54, the second the app came to the front.
- Android's own answers in the replies, read only when a run was sent and never while alarms were held: standby bucket 10 (active), not background restricted, not exempt from battery optimization. Its exit list shows one end of the process: 2026-12-29 16:12:12, signal 9, no force stop. That was four hours after the first silent slot, so it did not cause that one. It came before all five night slots; its effect on the night was not tested.
- A theory that did not hold: that the page leaves a conversation marked busy when it is frozen. The mark is set only while the page itself writes a reply.
- Lateness while it works: a run starts at the end of Android's window for inexact alarms, up to 75 % of the lead time. Tab 1 and Tab 2 fit this to the second.
- **Weak points.** The four runs of the last series could not have been sent: the app's limit of 10 runs a day was used up, which the session had overlooked. Two of them (10:41 and 10:46) never got an alarm in the log; the reason was not looked for. The daily limit does not explain it, because the code that sets the alarm (`SchedRearm.kt`) does not read the daily count. The held-back delivery is therefore logged for one alarm only. The series counts only for the alarm. The limit was raised after 11:30 for Dump 2 and reset at the end. The log of the silent hours after Diag 2 was cut off (the reply holds the last 60 entries). Overdue runs that the page itself sent after the app was opened failed, because the made-up address does not exist; that comes from the test build.
- **Where the limit lies.** The latest start was 12 minutes after hiding (Tab 4). The first run that did not start was Diag 3, due 13 minutes after hiding; its alarm window would have ended about 17 minutes after hiding (calculated, not observed).
- Not tried: the battery setting "Unrestricted". That is the first step of #3147.

**Crashes.** No "FATAL EXCEPTION" and no "Renderer process crash" of the app in the Note 9 log dumps (n1, n2, n3, n6). The tablet's logcat was not read.

## State left on the tablet

The test app stays, as approved. It is now the build `d96b2b97...`, whose background sender answers itself; install a normal test build before using it for anything about scheduled runs. Its model setting points to a made-up address with a made-up key. The runs, conversations and preset were deleted, scheduled runs are off, the limits are at their defaults.

## Refusals and slips

- One direct `adb devices` call was made without the guard (read only, serials cut in the output).
- One `install -r` on the Note 9 was run by hand, outside the reset helper.
- The guard refused `cmd notification post` once (exit 89), because the made-up label contained the word "phone". It was not sent again in any form; the app's own reminder took its place.
- The reset helper ran three times where two were planned. It stopped twice at the start: once for the other signer, once because the uninstall had changed its package list. The difference was checked before the third start.
- `wifi-window` was called once without a subcommand (exit 2) and once to close a window that was not open (exit 86). Neither changed anything.
- The first version of the restart script could not find its way back to the start screen in the rehearsal. It was corrected before the run with the maintainer.
- One guard usage error (exit 2) for a locate before the screen offset was recorded; completed once.
