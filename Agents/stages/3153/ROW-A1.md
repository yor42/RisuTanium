# Row A1 of the 0.1.7 release (#3153), 2026-12-31 and 2027-01-01

Refs #3153. Steps and expected results: `PRECHECKS.md`, section 6. One Note 9 (Android 10, serial `29f3cde9193f7ece`), synthetic data only, Wi-Fi off, on lease `rel017i-1`. Two device-tester runs recorded the steps; the ticket session judged them. Times are Korean time. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel017i\ph\` (`s1` before, `s2` after the update) and is not committed.

**Verdict: PASS.** The owed phone check of #3050 (step 5) passed too.

## Inputs

| Item | Value |
|---|---|
| 0.1.6 APK | the published file, SHA-256 `c714ca66ced0e25fdfafad278b618826a729dcb4ebcfa3b47a3f93f4c626f963`, versionCode 1006 |
| 0.1.7 APK | 356542005 bytes, SHA-256 `e3919aac997ec62a27cff97b9f78fdf54b0cca378031428aaf0e4f94a653dbd8`, versionCode 1007, from the artifacts of run 52977988694; later compared with the draft: equal |
| Profile | `w016.rtb` of `ROW-W1-N1.md`, restored on 0.1.6, then used there (schedules turned on, limits set, a reminder, replies) and exported as `a16.rtb` and `a16.bin` |

## Results

| Step and expected | Observed | Evidence |
|---|---|---|
| 1. Set up on 0.1.6, counts noted, both exports, app left | Done; the app was left with Home | `s1/result.md` P1 to P8 |
| 2. The install is accepted | "Success"; the installed file has the hash above; first install time unchanged | `s2/result.md` Q2 |
| 2. The battery question | Shown at the first start; answered with No | Q3, `s2/q3-t10.png` |
| No recovery or empty first-run screen | The app opened in the chat that was last open, with the counter still at 16/16 | Q3 |
| 3. Same data | Decoded data: 0 gone, 2 changed (the last-used mode and a last-used time), 1 new setting with its default. 50 characters, Trash 2, 10 modules, 3 personas, 8 conversations, both workspaces, assistant, note, card, schedules and limits as before, with the new "Late start" at 15. No broken picture on the screens looked at. Device switches as before: reminder notifications on, scheduled runs off | Q4, Q5 |
| 3. The stored key works | A message reached the mock server with the synthetic key | Q6 |
| 4. A reminder with the app closed | Due 00:02:00, no notification at 00:01:01, shown at 00:02:02, with no process of the app before. The tap opened its conversation | Q7, `s2/q7-shade.png` |
| 5. #3050: a tool question while the app is in the background | "Waiting for you / Open the app to answer and continue." The tap opened the chat with the question still open. This needs the switch "Reply notifications", see below | Q8b, `s2/q8b-shade.png`, `q8b-back.png` |
| 6. Rerolls and swipes in both memory chats | Right texts; counters 17/17 and 19/19. All earlier messages and memories are kept | Q9, Q11 |
| 6. The edit is kept after Back | Saved, left with Back about 2 to 4 s later, still there after a start | Q9, `s2/q9-reopen.png` |
| 7. Sync folder | The section is there. The first press shows the warning; Cancel opens no picker | Q10, `s2/q10-warning.png` |
| 8. The battery line | Shown on "Reminders and scheduled runs" | Q5, `s2/q5-rem-top.png` |
| 9. New data and exports | Monthly schedule, limit 0, card with Undo and auto-approve saved. `.rtb` and `.bin` written; the `.bin` names what it leaves out before it starts | Q11, Q12 |
| 9. Restore of the 0.1.7 `.rtb` | Same data, only the encrypted form of the two keys is new. The schedule and the card with Undo are back, auto-approve is off, and schedules and reminders must be turned on again | Q13, `s2/chk-b2.txt` |
| 9. Restore of the 0.1.6 `.bin` | 50 characters. Every shown chat text is complete; alternative replies are left out, except 4 that become "(Branch)" chats | Q14 |
| 9. Restore of the 0.1.6 `.rtb` | Same data, replies as before. The app asks once more, because the backup is older than the current data | Q15, `s2/chk-b4.txt` |
| No crash | No crash line in the log up to the exports. The app kept one process over the three restores and started normally after a forced stop | Q12 to Q16 |

Notes:

- In step 1 the tester stopped once after the restore, because the last-used page and time of one character differed from the baseline. The session accepted this as normal use.
- At the first start and after the tap on the reminder, the app said for each of the two schedules that are on: "This connection can't be used for scheduled runs". 0.1.6 says the same when they are saved. The likely cause is the local mock address.
- **Step 5 failed at first, and that is by design.** With "Reply notifications" off, which is the state of this profile, only "Generating a reply…" was shown. PR #3076 names this limit. The release notes say "if notifications are allowed" and do not name the switch; the maintainer was told before publishing (session statement).
- After the `.bin` restore the Iris switch is off and the colours change to "ocean", as in earlier releases.
- The limit of 0 stayed after all restores: limits belong to the device, not to the backup.
- After the start in step 6, the first home card showed only the character and the time, as on 0.1.6.
- After a tool reply, the previews of that chat on Home and in the chat list show the internal text of the tool call ("call_507…"). The chat itself is right. No issue was filed.
- When the app is left with Back, Android logs the known message of #281.

## Not tested

- A scheduled run that is really due on the phone.
- Restoring the 0.1.7 exports in 0.1.6 on the phone, and restoring the 0.1.7 `.bin` in this row.
- Pressing Undo on the card.
- Another phone or Android version. Android 13 and later ask for the notification permission; this phone does not.

## Disclosures

- A helper command of the tester switched "Read app data" of Assistant A1 off. It was switched on again in under a minute.
- The tester typed `monkey` once, and later a wrong form of `net-status`; the guard refused both and nothing was sent. The ticket session read the network state itself: off.
- The tester cleared the phone log before filtering it, so there is no log for the three restores, only the unchanged process.
- The first state copy after the update had read errors, because the app was still tidying its files; the repeat was clean.
- Text fields were filled over WebView debugging, and some buttons were pressed that way. Backup files went through the debugging file chooser.

Clean-up: the files of the run were removed, the end census equals the baseline, and the lease is released.

## After publishing: the app's own update offer (2027-01-01, 06:58 to 07:12)

`PRECHECKS.md` section 7 item 2, Android half. **Verdict: PASS. The published 0.1.6 found, downloaded and installed the published 0.1.7 by itself, and no saved data was lost.**

Same phone, new lease `rel017i-2`. The app was uninstalled, the published 0.1.6 installed, and `a16.rtb` restored into it. Wi-Fi was on only from 07:04:18 to 07:08:26, in the guard's window. Raw evidence: folder `ph2\u1` of `%TEMP%\risu-b715\rel017i\`.

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | On screen about 6 s after a normal start with Wi-Fi on | `u5-t5.png` |
| Text and notes | Installed 0.1.6, New version 0.1.7, "Download size: 356.5 MB", "Not now" / "Download and install". The notes equal the approved text | `notes.txt`, `result.md` U5 |
| Install permission | The app explains "Install unknown apps" and opens Android's page for RisuTanium. After switching it on and one Back the download starts by itself | `u6-a.png`, `u6-c.png` |
| Download | 356.5 MB in under a minute, with a counter and Cancel | `result.md` U7 |
| Android's install dialog | It says that existing data is kept; Install, then "App installed." No Play Protect question | `u7-4.png`, `u8-c.png` |
| The installed file | The hash of the 0.1.7 APK above, versionCode 1007, first install time unchanged | `result.md` U9 |
| First start | Home opens; no first-run or recovery screen; no crash line in the log or the crash buffer | `u9-t10.png` |
| Saved data | 2794 files before, 2796 after: 0 gone, 1 changed (`store2-commit`), 2 new in `store2`. Decoded, the only new content is the setting `attachedImageSize` with its default | `before`, `after`, `u10-pathdiff.txt` |
| No further offer | None on two starts with a validated connection | `u9-t20.png`, `u9-second.png` |

Notes:

- The store `risutanium-restored-keys` went from 2 entries to 0, as in the last releases: it holds the keys of a restore until the database has them.
- Not tried: "Not now", Cancel during the download, mobile data, a wrong or broken file, a stored key after this update, other phones or Android versions.
- Clean-up: the install permission is off again, the pushed file removed, the app data cleared, and the lease is released. The phone keeps 0.1.7 without data.
