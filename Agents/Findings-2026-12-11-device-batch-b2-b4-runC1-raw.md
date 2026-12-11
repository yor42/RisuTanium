# Run C1 result (ticket #1842, #289 rows C0, C1, C1b, C2, C3), Note 9 phone 1 (29f3cde9193f7ece)

Run folder: C:\Users\yor42\AppData\Local\Temp\risu-1842\runC1 . Rows run: C0, C1 (+Observation 1), C1b, C2 (attempt 2; attempt 1 superseded), C3. Not run: none of the C1 rows. Not in this run: C4-C7 (run C2).
All values below are observations; no pass/fail judgement. APK hash readback was not part of this dispatch (not run).
Page input was CDP `Input.dispatchTouchEvent` / `Input.insertText` (page pointer logic, not OS touch delivery). Guard adbg used for every adb call (adb-commands.log in the run folder). Helper scripts in runC1\tools (mk.mjs starts mock, tap.mjs/c*.mjs CDP).

## Setup / state (start)
- net-status at start: `wifi_enabled=off associated=no validated=no` (exit 0). Also read before every launch/relaunch and at end: always same line.
- `reverse --list` at start: empty. `forward --list` at start: one foreign line `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_11192` (not mine, never touched). At the end `forward --list` was empty (the foreign line was gone on its own; I never touched it).
- App pid 22875, forward `tcp:6272 -> webview_devtools_remote_<pid>` (re-forwarded after each process restart: pids 32592, 2385, 2800, 3200, 3788). `reverse tcp:6271 tcp:6271` created by me.
- Mock: `node ...\mock-openai.mjs --port 6271 --log mock-<row>.log --pid-file mock.pid [--delay-ms N]` started detached with Node spawn (tools\mk.mjs); PIDs in pids.txt; `/__ping` answered `{"ok":true,"mock":"openai"}` each time. Killed by PID file at end (pid 59884).
- Response Streaming: START value ON (checkbox read via CDP `checked:true`, screenshot of the settings page s1-s4 shows it unchecked after my toggle; start state read from DOM, `stream.mjs` output `checked:true`). Set OFF (s4.png shows unchecked; DOM readback false) before C0. END value: restored ON (end-stream-on.png shows it checked, DOM readback true).
- Reply notifications toggle: not touched, not read (not needed by C1 rows). Notification counts read only in Observation 1.
- Chat used: character C664 N30, chat "C664 N30 chat" for C0/C1/C1b/Obs1; chat "New Chat 2" (created at the start of C2 attempt 1, left in place, last used for C3). Library of "C664 N30" chat title is the character name in the header.
- Marker counting: cumulative count of `[mock-reply]` in the DOM text of `[data-part=chat-message]` nodes of the open chat (DOM holds up to ~31 messages; no scroll truncation affected the end of the chat).

## C0 Baseline (Streaming OFF, mock default)
- Command: `node cx.mjs send.mjs` with MSG "c0 baseline ping" (types in the composer, taps `[data-part=chat-send]`).
- Mock log mock-c0.log: 1 `POST /v1/chat/completions` (status 200, messages 10), plus 1 GET /__ping (my identity check). No second request.
- Chat: marker count 1 (was 0), no alert/dialog text. Screenshot c0.png (read): user message "c0 baseline ping", reply from "C664 N30" showing `[mock-reply] Hello from the mock endpoint. This reply is canned text for a device check.` once.
- Baseline per plain send: 1 chat request.

## C1 (mock `--delay-ms 20000`, reload at +3 s)
- Send at 14:42:31.7Z; `Page.reload` via CDP at 14:42:34.8Z. No beforeunload / JS dialog appeared (dialogs counter 0).
- After reload (c1-after-reload.png, read): chat C664 N30 open, my message "c1 delayed send" present, no reply yet, an in-page line "C664 N30 is still replying — the reply appears here when it finishes".
- Mock: POST logged at 14:42:51.8Z (the mock logs at response time), count for this send 1. No extra request after the reload.
- At 14:43:08Z (c1-after-reply.png, read): reply `[mock-reply] ...` present under "C664 N30", marker count 2 (c0 + c1, i.e. once for this send), no alert/dialog text, no note shown, the chat was on screen so no list dot case was tested.
- Observation 1 (hidden only, no reload), two attempts with `--delay-ms 20000`:
  - Attempt a (mock-obs1.log, first POST 14:45:21.5Z): send at 14:45:00Z, HOME (obs1-hidden.png read: launcher shown, no app), waited ~30 s, returned with `am start` (warning "Activity not started, its current task has been brought to the front", normal). On return (first read 2 s after, obs1-return.png read) marker count 4 (3 before + 1), reply present once. Notification counts: `dumpsys notification | grep -c 'pkg=io.github.yor42.risutanium'` = 11 before and 11 at +35 s (device date 1797000303 -> 1797000342); `grep -c reply_chime_v1` = 0 before and 0 after (both greps ran through the guard; grep -c exit 1 means zero matches). The "present on return" read cannot say whether it arrived while hidden (I read after return only).
  - Attempt b (obs1b, second POST 14:46:07.4Z): send 14:45:47Z, HOME, polled the page via CDP every 2.5 s while hidden: `document.visibilityState` was "hidden" throughout and CDP evaluate always responded; marker count 4 until 18 s and 5 from 20 s after sending (mock wrote at ~14:46:07, ~20 s after send), i.e. the reply was applied by the page while the app was hidden, without any reload. No screenshot taken of the hidden state in attempt b (poll output is the evidence).
  - Observation: the reply arrives live while hidden for 20 s delay on this device; no reload was needed.

## C1b (mock `--delay-ms 20000`, same send + reload at +3 s, then force-stop right after the reply appears)
- Send 14:43:44.3Z, reload 14:43:47.4Z, reply detected in the page by an 80 ms poll at 14:44:05.56Z (marker 3), `am force-stop io.github.yor42.risutanium` (guard, exit 0) issued 224 ms after detection (mock log POST at 14:44:05.2Z). Best-effort race: the save commit may already have been done before the kill; this does not prove a kill inside the commit window.
- Relaunch (am start, net-status off first): chat C664 N30 reopened, c1b-relaunch.png (read): "c1b delayed send" and its reply present once. DOM: marker count 3 (c0, c1, c1b), alerts empty. Mock request count for this send: 1.

## C2 (parked dialog; mock `--delay-ms 25000`)
- Attempt 1 (superseded, raw files kept: mock-c2.log, c2-list.png, c2-menu.png, c2-del.png): new chat "New Chat 2" created, send at 14:47:09.8Z, reload at +2 s, then delete via sidebar took more than 25 s (screenshots between steps), so the reply had already arrived (confirm dialog text in c2-del.png, read: `Delete "New Chat 2" and its 2 messages?`, chat row showed the reply). Cancelled, chat left in place. Not a valid leg (reply arrived before deletion).
- Attempt 2 (all taps scripted, no screenshots between): new chat "New Chat 3" (header line read in same call: `C664 N30 | New Chat 3`), sent "c2b delete send" 14:48:24.4Z, reload at 14:48:26.4Z, sidebar Back at 14:48:31.5Z, row menu "Options for New Chat 3" (row names read in same call), "Delete chat", confirm dialog read via screenshot c2b-confirm.png: `Delete "New Chat 3" and its 1 message?`; confirmed at ~14:48:35Z (c2b-deleted.png read: chat list shows only "New Chat 2" and "C664 N30 chat"). Mock POST logged at 14:48:50.2Z (status 200, messages 4).
- At 14:49:08Z: sequence executed: HOME at ~14:49:01Z (c2b-hidden.png taken, not read for content; launcher), `am start` return. I did NOT capture the screen state between the reply (14:48:50Z) and the HOME press, so it is unknown whether the dialog was already visible before HOME; it was visible on return.
- Dialog observed (c2b-return.png, read): title "Reply could not be added", body "C664 N30's reply arrived after its chat was deleted or moved to Trash. It is kept on this device until you discard it.", reply text box `[mock-reply] Hello from the mock endpoint. This reply is canned text for a device check.`, buttons "Copy", "Save as .txt", "Discard", "Later". DOM: `[data-parked-reply]` present (text matches); `[data-parked-reply-status]` empty.
- Copy tapped (CDP touch): status line "Copied" (DOM and c2b-copy.png, read). "Save as .txt" not tapped (NOT RUN by design).
- System Back via `shell input keyevent KEYCODE_BACK` (guard exit 0): dialog gone (DOM `parked: []`, c2b-back.png read, sidebar still open).
- force-stop + relaunch 1 (net-status off): dialog returned (c2b-relaunch1.png read), one dialog.
- My first "Discard" tap attempt used a selector that matched nothing (`miss`, no input sent); then force-stop + relaunch 2 (pid 2800): dialog returned again once (c2b-relaunch2.png read; shown once per launch).
- "Discard" tapped (CDP touch, `tapped Discard`): dialog gone immediately (c2b-discard2.png read: chat New Chat 2 view, no dialog). force-stop + relaunch 3 (pid 3200, net-status off): no dialog (DOM `parked: []`, c2b-relaunch3.png read), after 4 s wait.
- Mock request count attempt 2: 1.

## C3 (cut-off; mock `--delay-ms 60000`)
- Chat: "New Chat 2". Send "c3 cutoff send" at 14:51:52.2Z, 4.5 s later `am force-stop` (guard exit 0, 14:51:57Z), net-status off, `am start` at ~14:51:58Z, CDP re-forward, waited until 14:52:15.5Z (~17 s after launch).
- Observation (c3-note.png, read, DOM and screenshot): a notice dialog "C664 N30's reply was cut off when the app closed" with an "OK" button, shown once (one notice node in DOM). The chat shows the user message "c3 cutoff send" with a "Generate a reply" control and no reply message appended; DOM marker count unchanged (1 = the earlier c2 reply in this chat).
- OK tapped: notice gone (DOM alerts all empty).
- Mock: connect at 14:51:53Z; the POST was logged at 14:52:53.2Z (after the 60 s delay, status 200 written to a connection whose client was already dead): 1 chat request for the send. No second request by the app after the relaunch.

## End of run
- Response Streaming restored to ON (start value) via Settings > Chat Bot (end-stream-on.png read).
- Mock killed by PID file (pid 59884, 6271 no longer listening). `reverse --remove tcp:6271`, `forward --remove tcp:6272` done; `reverse --list` empty, `forward --list` empty (the foreign 6311 line from the start was gone without my action). net-status end: `wifi_enabled=off associated=no validated=no`.
- Residual synthetic data left in the profile: chats "New Chat 2" (with the c2 reply and c3 user message) in character C664 N30; chat "C664 N30 chat" extended with c0, c1, c1b, obs1, obs1b exchanges. New Chat 3 deleted by the row. The app is left open in Settings > Chat Bot (settings sidebar page).
- No pm clear, no notification shade screenshot, no direct adb.exe, no repo writes.

## Interpretation-free caveats
- C1: reply arrived live after the reload (the page showed the "still replying" line), so the row's launch-reconcile path was not distinguishable from a live re-attach.
- Observation 1 a: no screenshot while hidden for attempt b; notification counts were only read in attempt a.
- C2 attempt 1 superseded as described; C2 reply-before-HOME state unknown.
