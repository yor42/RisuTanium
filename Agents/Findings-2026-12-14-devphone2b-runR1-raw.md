STATUS: RAN A1 (3 reps + variant), A2, A3. Observations only, no pass/fail judgment.

# R1 result (devphone2b, Note 9 phone 2, serial 2ac80128013f7ece)

## Summary
- Build: apk-readback `match=yes` (sha256 f732a2cb...455676a). Wi-Fi net-status `wifi_enabled=off associated=no validated=no` at start, before launch/relaunch, and at end.
- Start: `reverse --list` empty (no foreign reverses). Own reverse tcp:6317 and forward tcp:6318 only; both removed at end; final `reverse --list` empty.
- Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2b\R1 (tools in R1\tools, adb log R1\adb-commands.log).
- Caveat on input: all in-app taps were CDP `Input.dispatchTouchEvent` (page pointer logic, not OS touch delivery) or DOM-level reads; text typed with CDP `Input.insertText`. Not OS-level input.
- Caveat on "marker": N30/N300 carry no output scripts; their reply marker is the plain `[mock-reply]` (the "[modk-reply]"/"[mock-r3ply]" rewrite did not apply: the manifest lists markedReplyMarker `[mock-r3ply]`, and 0 such markers were seen in any run).
- Caveat on A1 reload: Page.reload sent via CDP; the lib's beforeunload handler accepts the "Reload site?" dialog automatically.

## Setup (import + settings)
- Fixture pushed by `adbg push c664-scene.bin /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin` (2579269 bytes, exit 0); removed by exact name at the end (exit 0).
- Wizard "Welcome" page (s01-start.png: first-run page with a "No saved data" notice). Import via CDP `Page.setInterceptFileChooserDialog` + `DOM.setFileInputFiles` (device path). First attempts (DOM `.click()` without activation, and taps before scrollIntoView) did not open the chooser (import-cmd1..4.txt: "done false"); import-cmd5.txt: CDP touch taps on Restore a backup, YES, YES (two confirms) -> "chooser opened", "files set". Home then listed "Characters (6)" (s04-home.png; startup notice about archiving at startup was shown and dismissed).
- Model URL changed in Settings > Chat Bot via CDP tap + insertText to `http://127.0.0.1:6317/v1/chat/completions`; read back from the field: `http://127.0.0.1:6317/v1/chat/completions` (s08-url.png). Key field never read (shown masked). 6271 not used.
- Accessibility "New chat screen (preview)": was unchecked, now `checked=true` (s10-access-before.png, s11-access-after.png).
- Display & Audio > Others "Reply notifications": was unchecked, now checked (s12, s13-reply-notif.png).
- Advanced "Archive characters and modules at startup": read `checked=true` (s14b-archive.png).
- Chat opened with the new chat screen (s16-chat-n30.png). Mock 20000 ms delay for A1/A2, 25000 ms for A3.

## A1 reconcile vs live (N30, "go", reload at +3 s, `window.__pre=1` set just before)
Method: script tools\a1.mjs / a1b.mjs. Host poll about every 250 ms of `window.__pre`, `[mock-reply]` count in body.innerText, and `__TAURI_INTERNALS__.invoke('native_reply_list')` (only key/state/outcome/parked/announced read). The probe works (returned `[]`, then one record).
- Rep 1 (a1-rep1-timeline.jsonl, a1-rep1-console.txt): send at t=1075 ms; at +3 s `__pre=1`, reload. Right after reload one poll saw `__TAURI_INTERNALS__` undefined (page loading), then `pre=undef` throughout (new context), record `live` for the whole delay, "still replying" text present (`still:true`) from t=6821 (new page ready) to 23284; `terminal/done` at 23284; marker 0->1 at 23575 (about +0.29 s); record absent at 24469 (about 1.2 s after terminal). `announced` null throughout, `parked` false. Screenshots: a1-rep1-before-reload.png, a1-rep1-after-reload.png (the "Loading RisuTanium..." screen), a1-rep1-end.png (read: one "[mock-reply] Hello from the mock endpoint..." message under "go", "New reply" button visible, no dialog).
- Rep 2 (a1-rep2-timeline.jsonl, a2-rep2-tl.json): same sequence. Poll: `live` until `terminal/done` seen at 22123, marker 1->2 at 22340, record absent at 23303. a1-rep2-mid-still-replying.png, a1-rep2-end.png exist (not individually read; end poll values above).
- Rep 3 (a1-rep3-timeline.jsonl, a2-rep3-tl.json): same. Mid screenshot a1-rep3-mid-still-replying.png READ: user message "go" with "Generate a reply" under it and a boxed italic line "C664 N30 is still replying — the reply appears here when it finishes" (the still-replying badge). a1-rep3-end.png READ: marker message "[mock-reply] Nothing here depends on the request text..." once, New reply button, no dialog or failure note.
- `__pre` was `undef` in every post-reload sample of all reps (new page context confirmed).
- Mock log: 3 POST /v1/chat/completions for the 3 reps (mock-delay20.log; later POSTs: variant 1, kill proxy 1, total 5 on the 20 s mock). No retry/duplicate requests.
- Variant (a1-var-timeline.jsonl, a1-var-console.txt): after the reload, tapped the header Back (opened a character strip/drawer, a1var-home-after-back.png READ: list of 6 grey avatar tiles + "C664 N30 chat 9:30 AM go"), then opened C664 N300 (header shows "C664 N300", a1var-n300-open.png). Reply finished while N300 was open: record `terminal/done/false` then `[]` at t=23031. Observation on the "New reply" dot: after the reply ended, the strip avatar for N30 contains only comment nodes (outerHTML read) and `document.querySelectorAll("[aria-label='New reply'],[title='New reply']")` returned 0; no dot visible in a1var-drawer-after-done.png (READ, tiles are plain grey, N300 first, N30 second). Source string `chatNewReplyDot: 'New reply'` exists in en.ts. Result: no dot observed on N30 in this setup. Reopening N30 (a1var-n30-reopened.png READ): 4 `[mock-reply]` markers = 4 sends; last one "A short canned answer follows..." once.
- Not done in A1: no Stop tapped; no parked dialog or failure note seen in any screenshot read.

## A2 commit window timeline
- In-page poller (setInterval-style 25 ms loop via `setTimeout`, pushing [t, call duration, state list, marker count]; read back through the host, nothing but key prefix/state/outcome/parked). Files a2-rep2-tl.json (its marker column is invalid: regex escaping bug, always 0; use the host poll above for rep 2) and a2-rep3-tl.json (valid).
- Rep 3 transitions (tools\tl.cjs; 625 samples over 17.7 s): `live` from 2347; marker count 2 at 2583 (baseline, earlier replies); `terminal/done` at 17282 (marker still 2); marker 2->3 at 17573 (+291 ms); record absent at 18499 (+926 ms after marker, +1217 ms after terminal). Order: terminal listed, marker up, record gone.
- Rep 2 (host poll, 250 ms grain): terminal 22123, marker 22340, absent 23303: same order.
- Kill proxy (k.mjs; a2-kill-timeline.jsonl, a2-kill-console.txt): trigger fired at t=22161 when marker count was 5 (baseline 4) and list was `terminal/done/false`; `adbg shell am force-stop io.github.yor42.risutanium` returned at t=22456 (about 300 ms later; the window measured above is about 900 ms, but I did not independently read the list at the instant of the stop). Then: `pidof` exit 1 (stopped); `forward --remove tcp:6318`; net-status off; `am start -n .../.MainActivity` (new pid 12161); new forward. After relaunch (a2-kill-after-relaunch.png READ: the N30 chat with the 09:31 "go" followed by "[mock-reply] Hello from the mock endpoint...", 1/1, "New reply"): body markers 5, "go" lines 5, `native_reply_list` `[]`, no "could not be added/read" text, 5th POST in the log total. The app relaunched into the N30 chat (last opened).

## A3 cold restore (mock 25000 ms)
- Setting read: Advanced "Archive characters and modules at startup" checked (s14b-archive.png).
- How cold was decided (read-only): CDP `Runtime.queryObjects` on Object.prototype with a read-only function that lists, per object, only: name, whether `coldstorage` is a non-empty string (stub), and for chat-shaped objects name + `message.length` (plus role and first 12 chars of data of the last 3 messages in cold3.mjs). Tools: cold.mjs, cold2.mjs, cold3.mjs, a3.mjs.
  - Before the run, after the kill/relaunch: stubs for all 6 characters; loaded chats only N30 (40 and 39 messages, two object versions), none for N300 (a3-cold-probe-pre.txt, a3-cold-probe2-pre.txt).
  - After opening N300: loaded chats include "C664 N300 chat" with 300 messages (a3-timeline.jsonl).
- Sequence: opened N300 via the strip avatar (a3-n300-open.png), sent "go" (send at t=7402; the list showed `live//false`), pressed Back and opened N30 (head "C664 N30 / C664 N30 chat"; a3-switched-n30.png), `window.__pre=1`, Page.reload at t=14286.
- After reload (page ready): loaded chats = only "C664 N30 chat" (40); stub list = N300, N600, N600 Prose, R1, N10000, N30 (a3-timeline.jsonl; a3-after-reload.png). So N300 was a cold stub after the reload (its 300-message chat was not in the page).
- Reply finished while N30 was open; N300 opened afterwards (a3-n300-final.png READ): last original message, "go" (09:34), then "[mock-reply] Hello from the mock endpoint..." (09:35) exactly once, "1 / 1", New reply; no dialog; DOM text count of "could not be added/read" = 0; `native_reply_list` `[]`. Mock log (25 s mock): 1 POST.
- Data check: first heap probe after opening N300 showed a 301-message N300 chat (tail: ... delta reply 299, go; no mock-reply) and no 302 version at that instant (a3-final-tail-probe.txt); 5 s later the heap showed both a 301 and a 302 version (tail "user:go, char:[mock-reply]", a3-final-tail-probe-b.txt). After a further page reload (not part of the brief) only the 302 version loaded, tail "user:go, char:[mock-reply]", body shows 1 marker and 1 "go" (a3-post-reload-tail-probe.txt, a3-post-reload-n300.png).
  Interpretation left to the orchestrator; I only observed that the first probe ran before the 302 version appeared in the heap.

## Rows not run / limits
- All named rows ran. N30 only for A1/A2; N300 for A3. Nothing tested on N600, Prose, R1 or N10000 (not requested).
- Mock was restarted once between legs (kill by its own PID 52824; second mock PID 18760 killed at the end); log of the first mock: mock-delay20.log, second: mock.log.
- No `pm clear`. App data left as is (R2 reuses it): 6 characters imported, N30 chat 40 messages, N300 chat 302 messages; settings changed: model URL to 6317, New chat screen ON, Reply notifications ON.
- The notification permission prompt (if any) was not seen in the screenshots read; no OS-level screenshot was taken during A1-A3 for the notification shade (reply notification contents were not examined).
- Incidents: none. No exit 89/95/92/93, no PICK-LOCK, no input in another app. One benign: before the file-chooser worked, two CDP script attempts clicked in the wizard without the chooser opening (no state change).
