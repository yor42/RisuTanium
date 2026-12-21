STATUS: ran Step 0, Attempt 1 (leave question seen, NO answered after X ended), Attempt 2 (leave question seen while X live, YES), Control; observations only, no acceptance judgment

# Run A5 result (#2513 / #2346 D3). Phone 2 (2ac80128013f7ece), Android 10, APK rowsweep2-debug (not reinstalled), synthetic data, own ports 6320,6321. Wi-Fi off throughout (no window).
Files in runA: adb-commands.log, a5-01..a5-28.png, helpers g3.ps1 / shot3.ps1 (reused, no token in them). Lease renewed before every step group (no refusal). Token never written to a file. Reset helper start/end not run (per brief). Lease not released.
Clocks: phone = UTC + 9 h + about 5 s (phone date 22:55:36 KST at about 13:55:31 UTC). Times UTC unless marked phone. Every adb call via g3.ps1 (adbg --log --own-ports 6320,6321 --own-package) or the net-status form. Forms used: reverse --list, shell pidof, shell date, shell input keyevent/tap/text/swipe, shell am start -n .../.MainActivity, exec-out screencap -p --out. All exit 0 except `pidof` with no process at the start (exit 1, expected).

## Step 0
- `net-status`: `wifi_enabled=off associated=no validated=no` exit 0. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (own mock). `pidof`: empty (exit 1) = app not running. `am start -n io.github.yor42.risutanium/.MainActivity` exit 0 (13:55:3x).
- a5-01 (Home, Utility tab): toast-like card "Scheduled run missed / Synthetic run Y" at the bottom. Home card "Synthetic seed one Updated 12/21/2026, 10:55:44 PM" (phone) = updated at launch, not by me.
- Menu > Settings > Reminders and scheduled runs (a5-02..a5-05). Y row exact texts (a5-05): `10:38 PM`, `Synthetic run Y`, `Synthetic seed two`, `Runs with Synthetic Preset`, `Dec 21, 2026`, `Last: missed Dec 21, 2026, 10:55 PM`; buttons `Run now`, `Edit`, `Pause`, `Delete`. Y had Run now, so the run continued. Other rows: H4 `Last: failed ... 10:05 PM`, H5 `Last: done ... 10:27 PM`.
- Conversation X ("Synthetic seed one") bottom at a5-08 already contained "Synthetic run H5" / "Synthetic reply one" (not seen by A4).

## Attempt 1 (answer No)
- Typed "Synthetic X1" in X, Send tapped at 13:56:57.97 UTC (phone date 22:57:02). Mock: `13:56:58.135Z /v1 stream=false ARRIVE` (X1). a5-10: User "Synthetic X1", Assistant "Waiting for a reply...", red Stop button.
- Back arrow (conversation header) at 13:57:0x: went straight to Home, NO question asked there; a5-11 (13:57:08): Home with a "Synthetic seed one / Reply in progress / Stop" card (X live, still in flight).
- Menu > Settings > Reminders (tap batch, screenshots not read between those taps, see Deviations) and scroll; a5-12 (13:57:28): Y row `Last: missed ... 10:55 PM`, Run now visible, name "Synthetic run Y" / "Synthetic seed two" in the same frame. Run now tapped 13:57:33.7. a5-13 (13:57:34.3): Confirm sheet animating in: "Send this run's message to "Synthetic seed two" now with Synthetic Preset? It's sent like a message you type, with the usual tools." NO / YES.
- YES tapped 13:57:40.1 (X ARRIVE + 42 s; X's reply due to end 13:57:43). a5-14 (13:57:40.7): second sheet "Confirm" with exact text `Leave this conversation? A reply in progress stops, and a conversation that is not saved is lost.` Buttons `NO` and `YES`. So a leave question DID appear, X's reply was still in flight when it was shown (3 s before DONE).
- I answered NO at 13:57:46.2 (a5-15 at 13:57:46.8): sheet gone, still in the Settings Reminders panel, Y row unchanged (`Last: missed ... 10:55 PM`, Run now still present). Mock: X1 `13:57:43.146Z status=200 DONE text` happened BEFORE my NO tap (3 s), so at the NO tap X's reply had already ended; "X stays live after NO" was therefore not observable. No ARRIVE for Y in the mock (only the X1 pair).
- After closing the panels (a5-16, 13:58): Home, X card "Synthetic seed one Updated 10:57:48 PM" (phone), no "Reply in progress" card. X conversation (a5-27): "Synthetic X1" followed by an Assistant turn "Synthetic reply one" (X1 completed normally). Y row not consumed.

## Attempt 2 (answer Yes)
- Typed "Synthetic X2" in X (a5-17), Send tapped 13:58:32.3 UTC (mock `13:58:32.442Z ARRIVE`, X2). Then, in one tap batch without intermediate reads: back arrow, menu, Settings, Reminders, two swipes; a5-18 taken at 13:58:44.3 (not read before the next tap, see Deviations); Run now tapped 13:58:44.9 (12.6 s after send). a5-19 (13:58:46.6): Confirm sheet with the same "Send this run's message to "Synthetic seed two" now with Synthetic Preset? ..." text, NO / YES, pen shortcut circle at the right edge near the YES button's right end.
- YES tapped at 13:58:51.1 (18.8 s after send, inside 20 s). a5-20 (13:58:52.8): `Leave this conversation? A reply in progress stops, and a conversation that is not saved is lost.` NO / YES. X2 was live (due to end 13:59:17).
- Answered YES at 13:58:58.1. Mock: `13:58:58.128Z /v1 stream=false ARRIVE` (Y, 0.04 s after the YES tap). a5-21 (13:58:59.6): still in the Reminders panel, Y row buttons dimmed (Run now / Edit / Pause / Delete greyed). a5-22 (13:59:10.9): same.
- Landing: closing the two panels (a5-23, 13:59:23): Home with a card "Synthetic seed two / Reply in progress / Stop" and the recent list "Synthetic seed two Updated 10:59:02 PM" above "Synthetic seed one". I.e. after YES the app opened Y's conversation view behind the Settings panel and I saw it on Home after closing the panels; I did not observe the screen between YES and the panel close except the Reminders panel.
- Mock for X2: `13:59:17.453Z status=200 DONE text` (mock completes it regardless). X conversation afterwards (a5-26): "Synthetic X2" with Assistant `(stopped)`; no reply text. For Y: `13:59:43.140Z status=200 DONE text` (ARRIVE + 45.0 s). One ARRIVE for Y.
- a5-24 (13:59:56): Home, "Synthetic seed two Updated 10:59:47 PM" (phone), no Reply-in-progress card. Y conversation (a5-28): last turns You "Synthetic run Y" / Assistant "Synthetic reply one"; 16 / 500,000 tokens.

## Control
- Y row after Attempt 2 (a5-25, about 14:00:2x): `Last: done by you Dec 21, 2026, 10:59 PM`, buttons `Edit`, `Pause`, `Delete` only (no Run now): consumed by the Run now. After Attempt 1 (NO) the row was unchanged and Run now remained.
- After everything: mock log 22 lines; last request pair for Y `13:58:58.128Z ARRIVE` / `13:59:43.140Z DONE`; no in-flight request (all ARRIVE have a DONE). Requests this run: X1, X2, Y (3 ARRIVE).

## Overlay note
- The translucent pen shortcut circle sits at the right edge (about x 995-1080, y 1980-2080 in a 1080x2220 frame) in every frame, also in a5-14 and a5-20, where it overlaps only the right end of the YES button (YES tapped at x 790, no effect on the tap). It does not cover NO or the central part of YES.

## End state
- `net-status`: `wifi_enabled=off associated=no validated=no` exit 0. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (kept). `pidof`: 9113 (app running, in front, Utility conversation view). Mock ctl `{"delayMs":45000,"text":"Synthetic reply one","tickMs":20}` unchanged. No wifi window opened. No forward made. No reset helper, no pm clear, no hand edits, lease not released.

## Rows
- Ran: Step 0, Attempt 1, Attempt 2, Control.
- Not run: none.
- Deviations: (1) Attempt 1 and 2 used tap batches (menu, Settings, Reminders, swipes) without reading a screenshot between taps, because the 45 s window was too short for read-per-step; layouts had been read in Step 0 and every batch ended with a screenshot (a5-12 read before Run now in Attempt 1). In Attempt 2 a5-18 was taken but I tapped Run now before reading it (a5-19 then showed the correct row's sheet naming "Synthetic seed two"; name check in a5-12 / a5-05 earlier, not in an a5-18 read). (2) Attempt 1's NO answer came 3 s after X's reply ended, and the Run now YES came 42 s after the send (not within about 10 s) because of the tap path length; Attempt 2's YES came at 18.8 s. (3) The first YES in each attempt was tapped blind-timed on a sheet seen once in a5-13/a5-19 (in Attempt 1 the tap at 13:57:40.1 was made after a5-13 showed the sheet mid-animation); the following screenshot showed the leave sheet, consistent with the tap having hit the Confirm YES. (4) No input landed in another app; phone Settings never opened; no --noredact.
