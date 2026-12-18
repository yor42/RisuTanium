STATUS: COMPLETE (rep 1 and rep 2 both ran; observations only, no acceptance judgment)

# Summary
Device Note 9 phone 1 (29f3cde9193f7ece). Pinned APK stall2218-0b86f95d0-debug.apk, SHA-256 63B53DDAB49DA0D1171B4A5417C85A95398B8B23BF4F83E329417ECA22C69F45 (hash re-read on host before start: match). All adb through adbg, own ports 6271-6274, package io.github.yor42.risutanium. All paths below are under C:\Users\yor42\AppData\Local\Temp\risu-b715\stall2218\dev\ (run folder).
Local time is UTC+9. The token was passed only on command lines, never written to a file.

# Start / end
- `node workflow-device-reset.mjs start ... --apk ... --apk-sha256 63B5...F45`: status ok, resetDone false, removedHelpers [], stranded []. No INSTALL_FAILED_UPDATE_INCOMPATIBLE (no MC-3874 uninstall). Evidence: census-start.txt, reset-start-evidence.md.
- net-status start: `wifi_enabled=off associated=no validated=no` (netstatus-start.txt). reverse --list at start: empty (reverse-start.txt).
- screen_off_timeout original 600000 (timeout-orig.txt); set to 1800000 for the run; restored to 600000 and read back 600000.
- End: `reverse --remove tcp:6271` exit 0; `reverse --list` empty (reverse-end.txt); net-status `wifi_enabled=off associated=no validated=no` (netstatus-end.txt); mock PID 42540 stopped (pid from mock.pid); `workflow-device-reset.mjs end`: status ok, baseline equal, needsReset false, "released": "released" (the end helper released the lease itself; I issued no separate lease-release).

# Setup actually done (UI only, screenshots s1..s41 in the run folder)
- Mock: first attempt with Start-Process started no process (no pid file); second start via .NET ProcessStartInfo with ArgumentList worked: `node mock-openai.mjs --port 6271 --reply-bytes 300 --delay-ms 70000 --log <run>\mock.jsonl --pid-file <run>\mock.pid`, pid 42540. `reverse tcp:6271 tcp:6271` exit 0, list showed `UsbFfs tcp:6271 tcp:6271`.
- Onboarding: English, "Assistant and tools", nickname No, provider "Set up later", memory No, Finish (s2-s9).
- Settings > Connections > Add connection > Custom endpoint: URL http://127.0.0.1:6271/v1/chat/completions, key "synthetic", saved (s15-s17). The card showed "Not used anywhere" afterwards.
- Settings > Chat Bot > Model: Custom API (s20). Under it the Custom API block has its own URL and key fields: I entered the same URL (the field auto-capitalised it to "Http://127.0.0.1:6271/v1/chat/completions", left as is) and key "synthetic" and saved (s22-s27). Request Model shows claude-sonnet-4-6, Format OpenAI Compatible, Response Streaming UNCHECKED (app default here; not changed), Reply notifications not touched (default).
- Hybrid tab: "Create a persona preset" opened the task-preset editor; named a task preset "d6preset" with Model = Custom API (s32-s35). A workspace named "Workspace" was created (button New workspace, s31 shows it selected; the Quick start card later lists it). Conversation view: Task preset d6preset, Workspace "Workspace" (s40).
- Deviation from the allowed row forms: none sent beyond the allowed list. I used `shell input keyevent 93` / `92` (PAGE_DOWN / PAGE_UP) to scroll, and `keyevent 4` (BACK) to dismiss keyboards or leave pages; these fall under `shell input keyevent <code>`.
- Stray input: none outside the app. One BACK press (s39) left the conversation view instead of only hiding the keyboard; I re-opened the conversation from the Hybrid home Quick start "Workspace" card. The Chat Bot page was left with the Custom API URL/key as above.

# Row DV-2218-1, rep 1 (probe text d6probe)
Script: rep.ps1 (own copy, serial fixed inside h.ps1), timeline rep1-timeline.log, logcat rep1-logcat.txt, svc.log (appended, all polls).
Commands: `shell logcat -c`; `shell input tap 132 1100` (Send, located in s41); at +4 s `shell input keyevent 3`; every 5 s +10..+85 `shell dumpsys activity services io.github.yor42.risutanium`; then `shell logcat -d -t 600`, `shell pidof io.github.yor42.risutanium`, one more dumpsys, `shell am force-stop io.github.yor42.risutanium`. App stayed hidden (not brought to front) until after the force-stop.
- T0 (send) 16:56:31.8 local (07:56:31.859Z). HOME 16:56:36.3.
- mock.jsonl (two lines): `connect` 07:56:32.103Z; `request` ... "stream":false,"status":200 at 07:57:42.117Z (= T0+70.2 s). Exactly one request line.
- KeepAliveService listed at every poll +10 .. +80 (16:56:42 .. 16:57:52); NOT listed at +85 (16:57:57.5). Rule used: act at the first absent poll at or after +75; first absent poll = +85. So the service was gone between 10 s and 15 s after the answer (last listed 16:57:52.3, first absent 16:57:57.5).
- pidof at 16:57:58.6: 16726 (app process alive, hidden). Pre-force-stop dumpsys: service absent. force-stop at 16:57:59.5.
- logcat (rep1-logcat.txt, 653 lines) KeepAliveService lines: `16:57:42.595 I KeepAliveService: Page notice savePending` and `16:57:52.930 I KeepAliveService: Instance gone`. Notification id 7421 removed at 16:57:52.924.
- Page's periodic `Tauri/Plugin ... command: getDataDir` lines: roughly every 2-3 s from 16:56:32.8 to 16:57:35.075, none between 16:57:35.075 and 16:57:42.632, four lines 16:57:42.632-.848, and no further getDataDir line after 16:57:42.848 up to the capture at 16:57:58.
- Relaunch (`shell am start -n io.github.yor42.risutanium/.MainActivity`) at ~16:58:07; screenshot rep1-relaunch.png: Hybrid home shows "Recent conversations": d6probe, "Updated 2026. 12. 18. 오후 4:57:42"; Token activity "55 tokens on 1 day".
- Opened the conversation (rep1-conv.png): You "d6probe"; Assistant "[mock-reply] amber birch cedar dune elm fern glen heath iris juniper kelp larch moss nettle oak pine amber birch cedar dune elm fern glen heath iris juniper kelp larch moss nettle oak pine amber birch cedar dune elm fern glen heath iris juniper kelp larch moss nettle oak pine amber birch cedar dune" (the 300-byte reply).
- Observation: assistant reply stored after force-stop-while-hidden; Updated 16:57:42 equals the mock answer time 16:57:42 (07:57:42Z).

# Row DV-2218-1, rep 2 (probe text d6probetwo, new conversation from the Quick start "Workspace" card, same preset and workspace; the app process was a fresh one after the rep-1 force-stop)
Same commands; timeline rep2-timeline.log, logcat rep2-logcat.txt.
- T0 16:59:08.2 local (07:59:08.271Z); HOME 16:59:13.0.
- mock.jsonl: `connect` 07:59:08.596Z; `request` "stream":false,"status":200 at 08:00:18.630Z (= T0+70.4 s). Exactly one request line.
- KeepAliveService listed +10 .. +80 (last listed 17:00:28.5); absent at +85 (17:00:33.5). Gone between 10 s and 15 s after the answer.
- pidof 17:00:34.0: 19080. Pre-force-stop dumpsys: absent. force-stop 17:00:34.4 (hidden).
- logcat KeepAliveService lines: `17:00:19.091 I KeepAliveService: Page notice savePending`; `17:00:29.513 I KeepAliveService: Instance gone` (notification 7421 removed 17:00:29.455). Last getDataDir line 17:00:19.388 (first 16:59:13.261; 49 lines total in the 600-line capture).
- Relaunch screenshot rep2-relaunch.png: Recent conversations d6probetwo, "Updated 2026. 12. 18. 오후 5:00:19"; Token activity "110 tokens on 1 day". rep2-conv.png: You "d6probetwo", Assistant "[mock-reply] amber birch ... cedar dune".
- Observation: reply stored after force-stop-while-hidden; Updated 17:00:19 equals the mock answer time 17:00:18-19 (08:00:18.630Z).

# Not done / notes
- Both reps ran; all five steps of the row ran for each rep. No rows skipped.
- Streaming setting stayed at the app default (Response Streaming unchecked), which differs from the earlier #2195 run where Response Streaming was on (per DEVICE-R1.md); the earlier delay was 70000 in the failing run too. Not varied here.
- Reply notifications left at the app default (not opened).
- Left on the phone at the end: the end helper ran pm clear (per the brief) so app data is gone; Wi-Fi off throughout.
- Incidents: none (no guard refusals, no exit 89/92/95/97/99, no foreign reverse, no stray input in another app). The end helper released the lease itself as its normal path.
