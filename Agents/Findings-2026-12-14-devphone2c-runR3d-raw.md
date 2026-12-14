STATUS: PARTIAL. Setup incl. restore of dev64.bin WORKED with the R1 order (install -r first). Leg 1 stopped at the Stop-only permission boundary (Stop action not visible on the collapsed card). Legs 1 (Stop tap), 2, 3 NOT RUN. Observations only.

# R3d (Note 9 phone 2, 2ac80128013f7ece)
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2c\R3d. Guard log: adb-commands.log. Tools: tools\ (a.ps1 guard wrapper, shot.ps1, c.mjs CDP eval, chooser.mjs + skip.js unchanged copies of R1\tools, seturl.mjs, ins.mjs).
Device clock is ~5 s behind the host/mock clock (logcat 13:35:52 vs mock response 13:35:57.88 local).

## Setup (R1 order)
- net-status: `wifi_enabled=off associated=no validated=no`. `reverse --list`: empty.
- `shell pm clear io.github.yor42.risutanium`: Success. `install -r ...\apk\measure-signed.apk`: Streamed Install, Success, exit 0.
- apk-readback --expect-sha256 2a48...d6ab: `base_apk_sha256=2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab match=yes`, exit 0.
- `shell df <files dir>`: exit 1, directory did not exist yet (as R1). push dev64.bin to /sdcard/Android/data/io.github.yor42.risutanium/files/dev64.bin: 26640969 bytes pushed; `ls -l` 26640969, owner u0_a471. `reverse --list` empty. Launch `am start -n .../.MainActivity`, pid 30895; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_30895` printed 6318.
- s01.png (read): Welcome step 1/6, English, info dialog "No saved data was found...". OK by finger tap (592,1992). Skip setup by CDP DOM click ("clicked"). Finger taps: hamburger, Settings, Backup & Files (s02 menu, s03 Backup & Files list).

## Restore of dev64.bin (finger-tap confirms, unmodified chooser.mjs) - SUCCEEDED
1. `node tools\chooser.mjs "Load Backup Locally" <device path>` run 1 foreground (chooser-run1.out: click "clicked", chooserOpened null, intercept off). s04.png: confirm "Restore from a backup? All current data will be lost." YES tap (795,1995).
2. s05.png: confirm "Continue with the restore? ...". Run 2 started as background job while this confirm was up (s06.png taken, still confirm 2), YES tap (795,1995). chooser-run2.out: chooserOpened {mode selectSingle, backendNodeId 12}, setfiles "ok", intercept off "ok".
3. s07.png / s08.png (about 5 s and 8 s later): confirm 1 text "Restore from a backup?" shown AGAIN (the second script's click queued a new confirm). I answered it NO (tap 290,1995). Observation: immediately after, s09.png showed the third confirm (size/memory text "about 18 MB ... Continue?"), as in R1. I tapped YES (795,1995).
4. After 45 s: s10.png: home, "Characters (500)", persona "Synthetic User", info dialog about archiving characters at startup; dismissed with OK tap. pid unchanged (30895), CDP forward still worked. No Error alert appeared at any point in this run.
Interpretation withheld; the only difference from R3c is the `install -r` step before the push (setup order otherwise the same).

## Custom API URL and Reply notifications
- Settings > Chat Bot (s12.png): Model "Custom API"; URL field showed `http://127.0.0.1:6250/v1/chat/completions`; Key field masked ("•••• -key", not read or printed); Request Model "mock-model"; Format OpenAI Compatible. Found in under 1 minute.
- Changed URL by CDP (focus, select, Input.insertText) to `http://127.0.0.1:6317/v1/chat/completions`; read back the same value (seturl output); s13.png shows it.
- Settings > Display & Audio > Others: "Reply notifications" checkbox was off (s15.png); finger tap on it; s16.png shows it checked. No Android permission prompt appeared.
- `reverse tcp:6317 tcp:6317` printed 6317.

## Character
- Characters (500) > search "Synthetic 1" (189 matches; the list is date sorted). Scrolled by CDP to the bottom entry "Synthetic 1" (shows "2 chats" icon count), finger tap (340,1100) from s22.png. s23.png: chat "Synthetic 1" open with an existing long bot message and an empty message box. It is an existing chat, not an empty new-chat screen (the brief's "new chat screen" wording could not be told apart from this by me).

## LEG 1 (DV5b, mock --delay-ms 60000) - partly run
- Mock: Bash run_in_background `node mock-openai.mjs --port 6317 --log R3d\mock-leg1.log --pid-file R3d\mock-leg1.pid --delay-ms 60000`; pid 53836 (R3d\pids.txt); `GET /__ping` -> `{"ok":true,"mock":"openai"}`.
- `logcat -c` through the guard: exit 0 (accepted), so later logcat lines are only from this leg.
- Typed "stop-me" (CDP insertText after finger tap in the box; s24.png shows it with keyboard). Send tapped at 13:34:56.671 (device wall time shown by host), HOME keyevent at 13:34:57.838.
- 5 s later: `shell cmd statusbar expand-notifications`, s25.png (read, shot at 13:35:06): the shade shows the RisuTanium card "Synthetic 1 / Generating a reply..." with a "00:06" timer and a chevron at the right. The card is COLLAPSED and shows no "Stop" action. Other cards in the shade: Samsung account, Silent notifications (Samsung capture, Android System USB), "Notification settings", "Clear".
- Why I stopped the leg: the approval allows tapping only the card's Stop action; to see Stop the card would have to be expanded (chevron tap or drag), which is a different target. Per the brief any other target is a stop, so I sent no tap in the shade and collapsed it (`shell cmd statusbar collapse`).
- Left to run un-stopped, at +70 s check (s26.png, 13:36:15, read): the card reads "Synthetic 1 / Replied" (time 1:35 PM). Logcat (NativeReplyNotices lines since `logcat -c`): one line, `13:35:52.796 30895 30895 I NativeReplyNotices: Reply notice posted natively`. Mock log: connect 04:34:57.880Z, POST /v1/chat/completions status 200 at 04:35:57.887Z (bodyBytes 10617, messages 4), i.e. 60 s delay, 1 POST. I did not return to the app to read the chat.
- This is the no-Stop control case for leg 1, not the Stop case. DV5b Stop behavior was NOT observed.

## Not run
LEG 1 Stop tap and its return step, LEG 2, LEG 3 (all attempts). No Stop tap and no shade tap of any kind happened.

## Cleanup / end state
- Mock killed by PID 53836 (process gone). `reverse --remove tcp:6317` and `forward --remove tcp:6318` done; `reverse --list` at end: empty. Pushed fixture removed by exact name (`rm` exit 0, follow-up `ls` says no such file).
- net-status (end): `wifi_enabled=off associated=no validated=no`.
- Notifications left in the shade (RisuTanium "Replied" card), not dismissed. App left running on the restored 500-character profile with Synthetic 1 chat holding the extra turn "stop-me" and a reply; URL setting points at 6317; Reply notifications on. Nothing hand-edited. Lease untouched.
- Guard log note: one stray call of my own at the start (wrapper called with `-x`, a typo while testing the wrapper) was refused by the guard, exit 97 "not accepted on the Note 9 profile"; no device effect.

## Evidence files
s01-s26 .png in R3d (s01 no-data dialog, s02 menu, s03 Backup & Files, s04-s06 confirms, s07/s08 repeat confirm 1, s09 size confirm, s10 post-import home, s11 settings list, s12/s13 Chat Bot URL, s14-s16 Display Others and the checked box, s17 home, s18/s19 character search, s20-s22 list, s23 chat, s24 typed message, s25 shade with Generating card, s26 shade at +78 s with Replied card), chooser-run1.out, chooser-run2.out, mock-leg1.log, pids.txt, adb-commands.log.

## Caveats
Finger taps via `adb input tap`; CDP for DOM click, URL text and typed text. No CDP touch events used. No screenshot of another app other than the notification shade (Samsung system cards visible in s25/s26).
