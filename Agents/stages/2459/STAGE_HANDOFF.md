# Stage handoff: #2459, browser push from the Node server

Date 2026-12-28. Session webpush, branch `claude/webpush`, base d495346ee. Sizing: `Agents/stages/2610/SIZING.md`. Rulings: MC-17380 to MC-17386 (`Agents/mc/approvesize.md`), MC-17400 and MC-17401 (`Agents/mc/webpush.md`; 17402 to 17409 are unused).

Path keys: N = `server/node`, S = `src/ts/process/utility/schedules`, P = `src/ts/push`.

## Completed

- The server sends an encrypted push to each subscribed browser when a question of a scheduled run is stored, and when a record with a blocked step of a schedule set to "notify" is stored.
- Settings > Reminders turns push on for a browser, lists the devices, tests, renames and removes them.
- A press opens the question or the conversation. Nothing is answered without a press in the app.

## Decisions in the code

- **Encryption and token** are in N/pushCrypto.cjs, checked against the examples of RFC 8291 and RFC 8292. No package.
- **`save/__push.json`** holds the private key and the devices. Each operation reads the file and writes it in one synchronous turn; an unreadable file is kept and nothing is sent. Unknown members survive every rewrite. The public key is derived, never stored.
- **`PUSH_POLICY`** in N/push.cjs is fixed: public https only, no redirect, whatever `RISU_PROXY_ALLOW_PRIVATE` says. The module checks for https itself, because `gateProxyUrl` lets http through.
- **Hooks**: `onStored` in N/schedulePauses.cjs (`create`, `again`) and N/scheduleOutbox.cjs (`appendOnce`). They run after the write, catch every error and only queue the work.
- **Tab and push** (MC-17400): an open page with push on posts through the worker's registration, with the tag of the push, so that the later notice replaces the earlier one. Without push the page's notices are as before.
- **The mark** `localStorage['risu-push']` (P/pushMark.ts) says that push is on in this browser. No page start registers a worker or asks for the permission.
- A browser whose subscription ended, or that was removed elsewhere, turns push off and says so once. Only a press turns it on again.

## For #2986 (reminders by push)

The maintainer decides first whether it is built: SIZING.md section 5 puts it at 900 to 1,300 lines, about twice what they were told, and the reminder switch per device needs a ruling. What is there to use:

- `dispatch(notice)` in N/push.cjs sends one notice to every device of a signed-in browser. A notice is `{kind, body, tag, open, endsAt, urgency}`. `kind` picks the title from the device's stored `texts` (`waiting`, `blocked`), so a reminder needs a third text there: old entries lack it until the browser is opened again, and `isStoredDevice` must go on accepting them.
- `body` is cut to one line of 60 characters by the callers (`noticeName`). A reminder's text of up to 500 characters needs its own cut; one push holds 4,096 bytes.
- The service worker passes `open` on unread. `openTarget` in P/pushNotices.ts ignores kinds it does not know, so a new kind such as `remind:` is added there only.
- `showThroughWorker` posts a page's notice that a push with the same tag replaces. The reminder timer (S/reminderTimer.ts) does not use it, and `canNotify()` must stay as it is, because it also decides whether the assistant offers reminders.
- Waiting pushes live in memory and end with the server. A reminder that must survive a restart needs its own stored state (`save/__push-reminders.json` in the sizing).
- Refresh of a device at each page start: `checkPush` in P/pushClient.ts. The upload of confirmed reminders can follow its answer `on`.

## Tests

T/nodePushFake.cjs (T = `src/ts/storage/tests`) is the fake push service, loaded only by a test's command line. It runs the server's real address check first. No request to a real push service was made by a test.

Checked by hand on 2026-12-28 through Google's push service, with made-up data and the web build of b8374dc39: Chrome 159 on Windows and on a Note 9 with Android 10. Pushes arrived with the page open and closed, and on the phone also after Chrome was swiped away. A press on the phone opened the question. Chrome on Android covered 2 of 5 notices with its own warning that they may be spam; "show" and then a press worked. Why it chose those two is not known, and a server on a real https address was not tried. A reminder's push can meet the same warning.

## Unresolved

See the known limitations in the PR body.
