# #3042: Note 9 rows (2026-12-27)

Build: debug APK of 4108d4516, sha256 `c343cbd2bef534cbecbc5bd3fc90eb58eb6016be2ac2c73e84fc4cad17380e86`. The later merge of main shares no changed file with this branch; no new APK was built for it.
Setup: Note 9 29f3cde9193f7ece, Android 10, Wi-Fi off, USB connected and charging, a loopback reply server, one synthetic character, Hybrid conversation A, Utility conversation B, Reply notifications on.
Sends and in-app navigation were clicks sent to the page over the debug link. Taps on notifications were real `input tap`.

| Row | What was done | Result |
|---|---|---|
| N1 | Reply finishes with the app in the background | PASS: one notice, "Hybrid / Replied", no title; the keep-alive card went away within about 4 s |
| N2 | Tap, app running | PASS: A on screen, notice gone, nothing sent |
| N3 | Reply finishes with the screen off | PASS: one notice, still there after waking |
| N4 | Return to A without a tap | PASS: notice gone at the first reading |
| N5 | Reply finishes on another screen of the app | PASS: in-app message and one notice; opening A removed the notice |
| N6 | Reply finishes with A on screen | PASS: no notice, no in-app message; the keep-alive card stayed about 11 to 15 s |
| N7 | App process killed with `am kill`, then a tap | PASS: the notice stayed, the app started on A |
| N8 | A deleted, tap, app running | PASS: nothing changed, no error, not Reminders, notice gone |
| N9 | A deleted, tap starts the app | PASS: the app started on the Hybrid home, no error, not Reminders |
| N10 | Switch off | PASS: no notice |
| N11 | Failed reply; stopped reply | PASS: no reply notice in either |
| N12 | Character chat (regression) | PASS: one notice, the tap opened that chat |
| N13 | Long replies in the background | PASS: see below |

N13, time from the end of the answer to the notice (phone clock corrected by about 2.0 s, give or take 0.5 s):

| Reply | Screen on | Screen off |
|---|---|---|
| 45 s | 0.0 s | 0.0 s |
| 75 s | 0.0 s | not run |
| 150 s | 0.1 s | 0.1 s |
| 150 s, streamed | about 0.6 s (end computed, not logged) | not run |

Notes
- N8 was repeated because its first setup path opened the conversation, which removed the notice. The first 45 s send of N13 went from the character chat by mistake and was repeated in A.
- The screen-on runs of N13 sent a wake key about every 15 s.

Not tested: deep Doze, an unplugged phone, a workspace reply, Android 12 and later, the audible sound, a real lock screen.

Cleanup: reply server stopped, port links removed, lease released with the end state equal to the start. The debug app with its synthetic data is still on the phone.
