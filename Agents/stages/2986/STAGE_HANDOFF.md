# Stage handoff: #2986, reminders by browser push from the Node server

Date 2026-12-28. Session remindpush, branch `claude/remindpush`, base e7ae66ded, with main merged up to f4396f9ff. Sizing: `Agents/stages/2610/SIZING.md` section 5. Rulings: MC-17382 to MC-17386 (`Agents/mc/approvesize.md`), MC-17440 to MC-17444 (`Agents/mc/remindpush.md`; 17445 to 17449 are unused). Push itself: `Agents/stages/2459/STAGE_HANDOFF.md`.

Path keys: N = `server/node`, S = `src/ts/process/utility/schedules`, P = `src/ts/push`.

## Completed

- The Node server stores the reminders a person confirmed and sends each one, when it is due, to every device with push on whose reminder switch is on. No page needs to be open.
- Every page of the server, phones and plain http included, can confirm, edit and delete a reminder and shows its real state.
- The assistant offers reminders on every page once a device would really get them.

## Decisions in the code

- **`save/__push-reminders.json`** (N/pushReminders.cjs) holds id, version (`rev` = the item's `updatedAt`), definition hash, baseline stamp, due time, text and state: waiting, sent, missed or gone. The text goes once the state isn't waiting. An unreadable file is kept; only a restore moves it aside.
- **Writes need no lock, sending does.** A write reads the file's bytes again right before its rename. Only the holder of the schedule lock sends. The lock starts at server start when the file exists; a server that never had push stays without it.
- **"Sent" is stored after a push service accepted the push**, not before the first try, so that a server without internet loses nothing. After a crash in between, the same tag replaces the notice.
- **No device with push on:** the reminder waits up to 24 hours after its due time. **All switches off:** missed at once.
- **`gone` is final** for 30 days: no page with an old list brings a deleted reminder back.
- **`epoch` and `base`:** a restore empties the list under a new `epoch`, and a page from before it is refused. `base` is the store's baseline stamp, so an entry of replaced data never counts.
- **The page puts the server's answer before its own guess** (`serverStanding` in S/remindServer.ts, `deriveRemindState` in S/remindDue.ts). A read answers within 5 seconds. A failed read never records a miss.
- **"Confirmed"** for a press means that this browser holds it, or the server holds it as waiting, sent or missed under the same `base`. An Edit judges that at Save, on a new answer. The start pass uses the narrow meaning: it uploads only what this browser confirmed.
- **Deletes without the server** are asked about, then kept as `localStorage` entries `risutanium.remind.gone.v1:<id>` and told later (`tellLater` in S/remindServerSync.ts).
- **The restore step** (S/scheduleRestoreClear.ts) empties the allowed plugins first and the server's reminders after them. Once the plugins are sealed, every failure calls `releaseAll()`.
- **An open page keeps posting** its own notice with the tag of the push through the worker, as MC-17400 does for questions.
- `risutanium.remind.v1` keeps its format, and `canNotify()` in S/pageCanNotify.ts is unchanged.

## For later work

- A new kind of push from the server needs a title in the device's `texts`, which older entries lack until the browser is opened again; `isStoredDevice` in N/push.cjs must go on accepting them.
- N/privateJsonFile.cjs is the one place that writes a private JSON file of the server (temp, fsync, optional check, rename).
- `remind()` in N/push.cjs reports how a send ended; `dispatch()` for questions and blocked steps still reports nothing.

## Tests

`src/ts/storage/tests/pushReminders.test.ts` (rules, timer, two processes) and `nodePushReminders.test.ts` (real server, fake push service). Page side: the tests beside S. No request to a real push service was made by a test. By hand, with real pushes through Google's service and the build of 01b0f2477 (2026-12-28): Chrome on Windows with the page open and closed, late after a server stop, delete and edit with the server off, a plain http page; Chrome on a Note 9 with the page closed, swiped away and open, the switch for one device, an edit, a press on the notice.

## Unresolved

See the known limitations in the PR body.
