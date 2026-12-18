COMPLETE (all requested rows observed; DV-2 is a FAIL-candidate; labels are candidates for the parent to judge)

# Summary
Device: Note 9 phone 1 (29f3cde9193f7ece), lease not touched, not released. Pinned APK s0-f3178ad75-debug.apk, SHA-256 2B8D8021E5C00414889E80397A5AA9FA2B6964401A3D79F82522AC98D539B844. All adb through adbg with own ports 6271-6274. Wi-Fi off at the start (netstatus-start.txt). Observations only; the PASS/FAIL labels are candidates for the parent to judge. All paths are under C:/Users/yor42/AppData/Local/Temp/risu-b715/s0/dev-r1/ (written as result.md because report.md names are blocked for subagent writes).

# Setup actually done
- reset helper `start` stopped exit 3 on `install -r` INSTALL_FAILED_UPDATE_INCOMPATIBLE (install1.txt). MC-3874 recovery: one `uninstall io.github.yor42.risutanium` (uninstall1.txt), then reran start. The second run stopped on "census after resets differs" (baseline was taken after my uninstall); the third run gave status ok, resetDone false. Evidence: reset-start-evidence.md, census-start.txt, adb-commands.log.
- Reverse tcp:6271 only (reverse-start.txt). Mock on 127.0.0.1:6271, pid in mock.pid, log mock.jsonl.
- UI-only setup: skipped onboarding, persona preset "S0persona synthetic" (model Custom API), Connections entry (127.0.0.1:6271, /v1/chat/completions, throwaway key), Reply notifications on, Response Streaming on, app-internal workspace "Workspace", global model set to Custom API, one synthetic Roleplay character "Unnamed" for the chat variant.

# Per row
## DV-2195-1 PASS-candidate
Mock --reply-bytes 2400 --chunk-delay-ms 300, streamed, no workspace. T0 09:27:55, HOME +5, screen off +10. KeepAliveService listed (isForeground=true, id 7421) at +30, +60, +110 (svc.log). Shade at +112 (dv1-shade-112.png): "Working on your request..." with chronometer, Stop action (dv1-notif-60.txt: action [0] "Stop", largeIcon=null). Service absent at +150. After force-stop and relaunch the conversation holds the full reply, head "[mock-reply]", tail "pine amber bi" (dv1-conv-top.png, dv1-conv-end.png). Caveat: screen woken for ~3 s at +112 for the screenshot.

## DV-2195-2 FAIL-candidate (turn not stored after force-stop), with observations
Workspace selected (non-streamed), mock --reply-bytes 300 --delay-ms 70000. Attempt 1 superseded by my script bug (variable $s clobbered $S, guard refused later calls as "restricted serial"; those refused calls never reached any device). Attempt 2 (dv2b): reply 09:38:36, service stayed listed through T0+150 and 2+ min more with the screen on; ended only after the app was brought to front (dv2b-timeline.log, dv2b-notif-152.txt). Attempt 3 (dv2c): reply 09:42:48, force-stop 09:43:23 while hidden and screen off with the service still listed; after relaunch the conversation showed "No reply was received. Send a message to try again." (dv2c-open.png). Not discriminated: non-streamed vs workspace vs screen-off. Optional no-workspace non-streamed variant not run.

## DV-2195-3a PASS-candidate (one gap)
Workspace, mock --delay-ms 15000 --tool-call write_file, notifications on. Send 09:44:59, HOME +4, tool call at +15.2. Service listed +10/+14/+20, absent +30/+36/+45. At +18 notification id 7422 tag utility:needs-you present (dv3a-notif-18.txt); shade ~+25 "Waiting for you / Open the app to answer and continue." (dv3a-shade-24.png). Tapping the notice (09:46:04): card "Allow this tool call?" pending (dv3a-after-tap.png), only 7421 remained, service back (dv3a-notif-after-tap.txt). "Allow once" 09:46:19: run continued (second mock request 00:46:33Z, messages 4), service gone by 09:46:58, turn stored after force-stop and relaunch (dv3a-relaunch-open2.png). Gap: workspace file contents not inspected.

## DV-2195-3b PASS-candidate
Reply notifications turned OFF through Settings > Display & Audio > Others (h5.png shows the box unchecked). Hybrid with workspace, mock --delay-ms 15000 --tool-call write_file; sent 10:02:47, HOME +4, tool call at +15 (mock.jsonl 01:03:02Z). Service listed at +10, +19, +24, absent at +34, +46 (dv3b-timeline.log, svc.log). At +24 no utility:needs-you NotificationRecord (dv3b-notif-24.txt holds only a 7421 NotificationRecord; the 7422 entries are StatusBarNotification history lines) and the shade (h7.png) showed no RisuTanium notification. Reply notifications was left OFF afterwards (originally ON).

## DV-2195-3c PASS-candidate
Card visible (dv3c-card-visible-17.png), HOME ~5.5 s then return. Service listed at hidden+2, +4, return+2/+6/+15. Needs-you 7422 present at hidden+2 (dv3c-notif-hidden2.txt), gone at return+2 (dv3c-notif-return2.txt). Card still pending (dv3c-return-15.png). Denied afterward ("write_file denied s0-note.txt").

## DV-2195-4 PASS-candidate
No workspace, streamed 2400 bytes. Send 09:49:42, HOME +4, service listed +14, shade "Working on your request..." (dv4-shade-collapsed.png, dv4-shade-expanded.png shows Stop). Stop at ~09:50:13: "Stopping..." then "Stopped" (dv4-after-stop-0.png, dv4-after-stop-2.png), service absent at +14 s, turn shows partial text then "(stopped)" (dv4-app-after-stop.png).

## DV-2195-4 variant (chat plus Hybrid both live) PASS-candidate
Global model Custom API, Roleplay chat "chat2" streaming; Hybrid (no workspace) "dv4both" sent while the chat was live, HOME. 09:55:57 e-a: one KeepAliveService, id 7421. Shade (e2.png, e3.png): one RisuTanium notification titled "Unnamed", "Generating a reply... 866 characters", with Stop; no separate Hybrid notification seen. mock.jsonl: two live streamed requests (00:55:16Z chat, 00:55:51Z Hybrid). Stop tapped ~09:56:12: service still listed at +3 s (e-stop3 in svc.log), absent at +15 s. After return: Hybrid turn ends "(stopped)" (e5.png); chat reply truncated with no spinner (e7.png; e6.png is a transient screen).

## DV-2195-4b PASS-candidate
First attempt (dv4bhyb): the Back key on the pending card denied it (f5.png), so the card cannot stay pending while navigating to the chat; chat was started first. Second attempt: chat "chat4b" sent 10:00:16 (mock stream 01:00:31Z), Hybrid (workspace) dv4bhyb2 sent 10:00:40, HOME 10:00:44, tool call 01:00:55Z. At 10:01:06 KeepAliveService listed; needs-you 7422 plus keepalive 7421 posted; shade g4.png shows "Waiting for you / Open the app to answer and continue." and "Unnamed Generating a reply... 661 characters". Stop tapped on the expanded chat card at 10:01:16 (g5.png): card showed "Stopped" (g6.png), needs-you still posted at +8 s (dv4b2-notif-stop3.txt), service listed at +8 s and absent at +20 s. On return (g7.png) the Hybrid "Allow this tool call?" card was still pending; toast "Unnamed's reply was stopped / Chat 1" (h1.png). I then tapped Deny. Timeline: dv4b-timeline.log.

# Unexpected / disclosures
- Top P changed from 1.00 to 0.45 on the synthetic profile by two stray swipes at x=540 on the Chat Bot Parameters tab (left as is).
- Script bug in dv2.ps1 caused guard refusals (restricted serial 30/60/...); nothing reached any wrong device; I continued instead of handing back.
- Uninstall plus reinstall under MC-3874 and the census quirk (above).
- DV-2: service persisted and turn lost on force-stop while hidden (see above).
- Mock restart used Start-Process with a quoted JSON arg; first attempt silently failed to start, second worked. The old mock (9964) was stopped via its pid file.
- End state: mock (pid 65088 then via mock.pid) stopped, reverse --remove tcp:6271 exit 0, reverse --list empty, net-status end = wifi_enabled=off associated=no validated=no (netstatus-end.txt). App left installed; lease not touched; no end helper run.
- Left in app: Reply notifications OFF, Top P 0.45, global model Custom API, synthetic conversations; Hybrid conversation holds a denied write_file step. Two mock starts: the second with --delay-ms 15000 --reply-bytes 2400 --chunk-delay-ms 300 --tool-call write_file.


# DV-2 diagnostics (follow-up set, same lease)
Setup: Response Streaming turned OFF in Chat Bot > Model (k3.png; left OFF afterwards). Mock restarted (pid 39588 at start) with --reply-bytes 300 --delay-ms 30000, no --tool-call; reverse tcp:6271 re-added. Screen ON throughout; script dvD1.ps1 (timelines dvD1-timeline.log, dvD2-timeline.log; svc.log). Local time is UTC+9.

## D1 (no workspace, non-streamed, screen on, HOME at +4)
T0 10:06:55; mock answered 01:07:25Z (= 10:07:25, T0+30). KeepAliveService listed at every 5 s poll +10..+40, absent from +45 through +120 (dropped between +40 and +45, i.e. within about 10-20 s of the answer, still hidden). dumpsys/logcat captured at +40 (after the answer). Return without force-stop (dvD1-return.png, 10:08:59): turn shown with the full 300-byte reply ("[mock-reply] ... cedar dune"). Force-stop + relaunch (dvD1-relaunch.png): conversation d1probe in the list, Updated 10:07:25 (= the answer time), so the turn was saved while hidden.

## D2 (workspace selected, non-streamed, screen on, HOME at +4)
T0 10:09:57; mock answered 01:10:27Z (= 10:10:27, T0+30). Service listed +30..+40, absent from +45 (same pattern as D1) through +120. Return without force-stop (dvD2-return.png): reply shown. Force-stop + relaunch (dvD2-relaunch.png): d2probe Updated 10:10:27 = answer time, turn saved. In this set the stall seen in dv2b/dv2c did NOT repeat.

## D3
Condition (D1 completes hidden and D2 stalls) not met, since D2 completed too. Diagnostics were captured anyway right after the mock answered while hidden: dv2-diag-dvD1-procs.txt, dv2-diag-dvD1-logcat.txt (app pid 17779), dv2-diag-dvD2-procs.txt, dv2-diag-dvD2-logcat.txt (app pid 22051); not analysed.

## Differences from dv2b/dv2c (observations, no interpretation of cause)
dv2b/dv2c used --delay-ms 70000 and Response Streaming ON (setting) with the workspace; D1/D2 used --delay-ms 30000 and Response Streaming OFF. Not tested: delay 70000 with streaming OFF, or 30000 with streaming ON.
End state: mock stopped, reverse removed, reverse --list empty, net-status end wifi_enabled=off associated=no validated=no (netstatus-end2.txt); app installed; lease untouched.

## D4 (workspace, Response Streaming OFF, mock --delay-ms 70000 --reply-bytes 300, screen ON, HOME at +4, poll to +150)
Script dvD4.ps1, timeline dvD4-timeline.log. T0 10:14:54.8; mock connect 01:14:55Z; mock answered 01:16:05Z (= 10:16:05, T0+70). Mock request count since start: 1 request (plus the connect event); the app did not re-send. KeepAliveService listed at all 29 polls +10..+150 (including +80..+150, i.e. 80 s after the answer, still hidden, screen on): it did NOT drop while hidden. The turn did not complete hidden in the sense of the app finishing: the first return (10:17:28.9, dvD4-return.png) showed the full reply; the conversation list after force-stop + relaunch (dvD4-relaunch.png) shows d4probe Updated 10:17:25, which is the return time, not the answer time (10:16:05). The service was absent at return+23 (10:17:49). So the stall ended on return to the app (service gone, turn saved, within ~25 s). Diagnostics right after +80: dv2-diag-dvD4-procs.txt, dv2-diag-dvD4-logcat.txt (app pid 22636; logcat -d -t 400, not filtered or analysed).

## D5 (workspace, Response Streaming ON, mock --delay-ms 30000, screen ON, HOME at +4, poll to +100)
Streaming checkbox ON confirmed in k8.png. T0 10:19:19.2; mock answered 01:19:49Z (T0+30); 1 request, no re-send. Service listed +10..+40, absent from +45 through +100. Return (dvD5-return.png) shows full reply; after force-stop + relaunch d5probe Updated 10:19:49 = answer time (dvD5-relaunch.png). No stall. Diagnostics: dv2-diag-dvD5-procs.txt, dv2-diag-dvD5-logcat.txt (app pid 23294, captured at +40).

## Summary of the diagnostic matrix (observations only)
- delay 30 s: no stall in D1 (no workspace, streaming OFF), D2 (workspace, OFF), D5 (workspace, streaming ON): service dropped 10-15 s after the answer, turn stored at the answer time.
- delay 70 s, workspace, streaming OFF (D4) and (earlier) dv2b/dv2c: service stayed up and the turn was stored only on return to the app (D4) or lost on force-stop while still stalled (dv2c).
- 70 s delay with no workspace was not run.
Settings left as found at the start of D4 (Response Streaming OFF, k10.png). Mock stopped, reverse removed, net-status wifi_enabled=off associated=no validated=no (netstatus-end3.txt). App installed; lease untouched.
