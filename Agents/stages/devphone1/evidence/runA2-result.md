# dp1-runA2 result (#1718 D-2 residue: notice screenshot and timing), Note 9 phone 1

Status: R1, R2, R3 all ran. No acceptance judgment here. Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone1\runA2

## Setup observations
- net-status at start: `wifi_enabled=off associated=no validated=no`. `reverse --list` at start: empty (no foreign reverses).
- Ports 6272 and 6273 free before use (Get-NetTCPConnection empty). Mock: `node mock-openai.mjs --port 6272 --log mock.log` (PID 50260 in pids.txt); `/__ping` returned `{"ok":true,"mock":"openai"}`.
- `adbg ... reverse tcp:6272 tcp:6272` exit 0 (printed 6272). `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0 (app already in front). `shell pidof` -> 23485. `forward tcp:6273 localabstract:webview_devtools_remote_23485` exit 0 (forward is the CDP forward the brief allows; not in the template's form list). CDP page: http://tauri.localhost/.
- Installed app untouched (no install, no pm clear). App was at first-run wizard (Korean, "No saved data was found" dialog; screenshot s0.png).
- Import. Attempt 1: CDP click on Restore + `DOM.setFileInputFiles` with the host path: the app showed an error dialog ("not a backup ... nothing restored"; a host path given to the device-side chooser is not the file). Attempt 2 (stuck state, Welcome buttons disabled, no dialog visible, s2.png): `location.reload()` over CDP (app data not edited; the wizard returned). Attempt 3: copy of the #1824 `pick.mjs` (port changed 6311 to 6273, in the run folder as pick.mjs/lib.mjs) with the in-page File route: `node pick.mjs --file ...\runaway1718.bin --click-wizard` exit 0, sha256 3f8a3acc99977555648869f9583cae8306049be5f6b06d4a2bcd5eb9e2a73e1d, size 2146, attach `{size:2146,n:1,tag:INPUT,type:file}`. Result: Characters (5): RUNAWAY_SYNC, RUNAWAY_ASYNC, RUNAWAY_CHUNK, RUNAWAY_CHUNK_SIBLING, OK_CONTROL. UI language after restore: English.
- Driver scripts (scratch, run folder): x.mjs (eval/chooser), mon.mjs (observer + poll + screencap). mon.mjs installs a `PerformanceObserver` longtask observer and a MutationObserver on document.body (records when the notice text appears/disappears, `performance.now()`), polls `document.body.innerText` every 200 ms, and on first sight runs `adbg --out <png> -- exec-out screencap -p` (n1) and again >= 1 s after first sight (n2). Message count = number of `button[aria-label="More actions"]` in DOM (4 at open of each chat).
- Navigation to chats used CDP DOM clicks on the character list (Sidebar > Menu > Character > card).

## R1 RUNAWAY_CHUNK (opened from the OK_CONTROL chat via the character list)
Open (`mon.mjs r1-open open:RUNAWAY_CHUNK 20`, r1-open.json):
- Long tasks: one, startTime 123788 ms, duration 5199 ms (host epoch 1797203172646 end). No other >= 50 ms task in the 20 s window.
- Notice appeared AT chat open: yes. MutationObserver appear at perf 128978 ms (task end 128987), gone at perf 138982 ms: displayed about 10.0 s. Host poll first saw it at t0+5297 ms (the page was blocked ~5.2 s).
- Notice text read from the page: `The trigger script was stopped because it ran too long.` (unnamed form, no character name).
- Screenshots: r1-open-n1.png (140895 bytes, taken 5.88 s after open, notice present on re-read), r1-open-n2.png (125976 bytes, 6.9 s after open, notice present on re-read). n1 read: toast at lower part of the screen over the chat, left chat-list sidebar open, text as above.
- Msgs 0 -> 4 (opened), mock request lines unchanged (2 -> 2).
Send 1 (`r1-send1`): no notice; long tasks 68, 73, 66 ms (none >= 1 s); reply `[mock-reply] ...` arrived; message buttons 4 -> 6; mock log lines +2.
Send 2 (`r1-send2`): no notice; long tasks 67, 60 ms; reply arrived; 6 -> 8; mock log lines +2.

## R2 RUNAWAY_SYNC
Open (`r2-open`): no notice, one long task 196 ms.
Send 1 (`r2-send1`, 30 s window):
- Long tasks: 5073 ms (startTime 238578) and one of 57 ms later. The send call itself returned only after 5237 ms (page blocked).
- Notice appeared: yes, MutationObserver appear perf 243627 (task end 243651), gone perf 253615: displayed about 10.0 s.
- Notice text: `RUNAWAY_SYNC's trigger script was stopped because it ran too long.` (named form).
- Screenshots: r2-send1-n1.png (207154 bytes, 5.83 s after send, notice present; read: toast in lower part, text as above, the user message `go` shown, reply row partly covered by the toast with `[mock-reply]`), r2-send1-n2.png (189233 bytes, 6.84 s, notice present on re-read). Both above the ~150 KB hint.
- Reply arrived (`[mock-reply] Nothing here depends...`); msgs 4 -> 6; mock log lines +2.
Send 2 (`r2-send2`): no notice; long tasks 80, 61 ms; reply arrived; 6 -> 8; mock +2.

## R3 OK_CONTROL
Open (`r3-open`): no notice; long tasks 179, 53 ms.
Send 1 (`r3-send1`): no notice; one long task 68 ms; reply arrived; 4 -> 6; mock +2.
Send 2 (`r3-send2`): no notice; long tasks 80, 52, 62 ms; reply arrived; 6 -> 8; mock +2.
(no long task >= 500 ms in any R3 window)

## Cleanup and end state
- `forward --remove tcp:6273` exit 0, `forward --list` empty; `reverse --remove tcp:6272` exit 0, `reverse --list` empty; net-status end `wifi_enabled=off associated=no validated=no`.
- Own PID killed: mock 50260 (pids.txt). pick.mjs ran to completion (no residual process). Ports 6272/6273 free afterwards.
- App left installed (not reinstalled, no pm clear). Lease not released, reset helper not run, no pm clear. The app still holds the imported synthetic fixture data.
- Adb commands log: adb-commands.log. Other screenshots: s0-s4.png (setup).

## Deviations and notes (observations only)
- Import attempt 1 with a host path failed as described (error dialog, nothing restored; data unchanged); required a page reload via CDP to clear a locked Welcome state before attempt 3.
- adb forms used beyond the template list: `shell pidof`, `forward tcp:6273 localabstract:webview_devtools_remote_<pid>`, `forward --remove`, `forward --list`, `shell am start` (guard accepted all, exit 0).
- The R1 open-time notice was unnamed; the R2 send notice was named (observed texts above).
