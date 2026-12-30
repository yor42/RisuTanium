# Owed phone rows of #2305 and #2555 (session phonerows, 2026-12-29 and 2026-12-30)

Source: maintainer answer through AskUserQuestion in the phonerows session. MC block 17600..17609; 17603 to 17609 unused. Quoted text is the option the maintainer picked.

### MC-17600 — #2305 DV-10: the restart with a PIN is left out on the Note 9, 2026-12-29

Kind: scope cut

- Question: the plan has a second restart with a PIN set, to see that a scheduled reply waits until the PIN is entered (DV-10). The Note 9 reports whole-disk encryption (`ro.crypto.type=block`), so by the session's reading of Android the app is not held back until the PIN is entered, and the check could not show what it is meant to show. Leave it out?
- Ruling: "Leave it out (Recommended)": "No PIN needed. I record that a Note 9 can't show this; it would need a phone with file-based encryption."
- Deferred part: DV-10 on a phone with file-based encryption. It stays listed in #2305.
- Rejected: "Do it anyway".

### MC-17601 — #2305 DV-12 and DV-16: both checks run on the Tab S9 with the separate test app, 2026-12-29

Kind: product ruling

- Question 1: whether the maintainer wants the two Tab S9 checks at all, one idle night (DV-12) and Android 16 (DV-16). Answer (free text): "I am not using the tablet for next few days, so go ahead."
- Question 2: the way of working. Only the test app "RisuTanium Measure" is used, never the maintainer's own RisuTanium. The session updates it to a new test build, opens it, taps and types in it and presses the Home key. Made-up data, no AI service, one small connection per message to the address Android's own internet check uses. The Android 16 check runs over the cable on 2026-12-29; for the night the maintainer unplugs the tablet, leaves Wi-Fi on and the screen off, and plugs it in the next morning. The test app stays on the tablet.
- Ruling: "Yes, both as described (Recommended)". It covers these two runs only; every other tablet run is still asked (MC-2776).
- Rejected: "Only today's Android 16 check"; "Yes, but remove the test app after".
- Added 2026-12-30, after the night: none of the night runs had started until the session opened the app at 07:02. Asked whether to install one more test build that shows why Android ended the app and repeat the test for about 3 hours, the answer was "Yes, look for the cause (Recommended)". Same limits as above.

### MC-17602 — #2305: the held-back alarms on the Tab S9 become their own issue, 2026-12-30

Kind: product ruling

- Question: scheduled messages stop arriving on the Tab S9 (Android 16) once the app has been hidden for a while, because the tablet delivers the alarm only when the app is opened. File an issue, only record it, or accept it as a limit of the device?
- Ruling: "Yes, file the issue (Recommended)". Filed as #3147. It first finds out whether the battery setting "Unrestricted" helps, and if so has the app point users to it. The fix is its own ticket.
