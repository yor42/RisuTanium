# Row A1 of the 0.1.6 release (#3041), 2026-12-27

Refs #3041. Steps and expected results: `PRECHECKS.md`, section 6. One Note 9 (Android 10, serial `29f3cde9193f7ece`), synthetic data only, Wi-Fi off, on lease `rel016a1-1`. Two device-tester runs recorded the steps; the ticket session judged them and compared the decoded stores itself. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel016a1\` (`s1` before, `s2` after the update) and is not committed.

**Verdict: PASS.**

## Inputs

| Item | Value |
|---|---|
| 0.1.5 APK | the published file, SHA-256 `b85d16fc926f1fc87529c750bce9f3030ecc5a65f1cf6be389776c6c97ddb6b2`, versionCode 1005 |
| 0.1.6 APK | SHA-256 `c714ca66ced0e25fdfafad278b618826a729dcb4ebcfa3b47a3f93f4c626f963`, versionCode 1006, from the artifacts of run 52067537689; later compared with the draft: equal |
| Profile | the common profile of `ROW-W1-N1.md`, restored on 0.1.5, then used there (replies, a reminder, a Hybrid message) and exported as `a15.rtb` and `a15.bin` |

## Results

| Expected | Observed | Evidence |
|---|---|---|
| The install is accepted | "Success"; the installed file has the hash above; first install time unchanged | `s2/result.md` U2 |
| No recovery or empty first-run screen | The app opened in the last chat, with the counter still at 9/9 | U3, `s2/u3-10s.png` |
| Same data | 52 entries (50 listed, 2 in Trash), 100 chats, 3805 messages, 9 modules, 2 presets, 3 personas, 7 saved conversations. The decoded data has 0 differences; 1982 images and all chat pictures are equal | U4, U5 |
| The module icon | Shown on 0.1.6, not on 0.1.5 | U5, `s2/u5-mod-end.png` |
| Reminders | The reminder set on 0.1.5 now has an alarm in Android; under 0.1.5 there was none | U5 |
| The sync folder is not offered | New Settings screen on: no section and no search entry | U6, `s2/u6-backup-1.png`, `u6-search.png` |
| The stored key works | A message reached the mock server with the synthetic key | U7 |
| A reminder with the app closed | Due 16:26, shown at 16:27 with no process of the app before. The tap opened its conversation | U8, `s2/u8-shade.png` |
| Rerolls and swipes in both memory chats | Every earlier reply text is the same; new replies were added. In the decoded stores all messages and memories from before are kept (232 messages and 29 memories per memory chat) | U9 |
| The edit is kept after Back | Saved, left with Back about 2 s later, still there after a start | U10, `s2/u10-v3.png` |
| Exports | `.rtb` and `.bin` written; the `.bin` names what it leaves out before it starts | U11 |
| Restore of the 0.1.5 `.rtb` | Identical counts, 0 character differences, replies as before; the app asks once more because the backup is older than the current data | U13 |
| Restore of the 0.1.5 `.bin` | 50 characters and all images. As before, kept replies become 4 extra "(Branch)" chats | U12 |
| No crash | No crash line. The known message when the app is left with Back (#281) appeared | U8, U10, U14 |

Effects of the `.bin` restore: the Iris switch is off, and the colours change to "ocean" although the theme pack stays selected (both seen in earlier releases too). Reminders must be turned on again.

After the update, a reminder that had itself come from a restore shows "Turn it on again to be notified." After the restart in U10, the first home card showed only the character and the time, without the chat name and preview; the chat was complete.

## Not tested

- Restoring the two 0.1.6 exports.
- Another phone or Android version. Android 13 and later ask for the notification permission; this phone does not.
- A scheduled run that is really due: the imported schedule waits to be turned on again, and that was not pressed.

## Disclosures

- The tester pressed "New reply" once too often in one memory chat, because the list had been re-sorted. It holds one more reply than the steps ask.
- Text fields were filled over WebView debugging; buttons were pressed with ordinary taps. Backup files went through the debugging file chooser.
- Two file-chooser attempts and two presses of "Previous" missed and were repeated, without effect on data.
- One state copy failed because the app removed old files while it was read; the repeat was clean.

Clean-up: the files of the run were removed, the app data was cleared, the end census equals the baseline and the lease is released.

## After publishing: the app's own update offer (2026-12-27, 20:35 to 20:55)

`PRECHECKS.md` section 7 item 2, Android half. **Verdict: PASS. The published 0.1.5 found, downloaded and installed the published 0.1.6 by itself, and no saved data changed.**

Same phone, new lease `rel016a1-2`. The published 0.1.5 was installed without data and `a15.rtb` restored into it. Wi-Fi was on only from 20:40:45 to 20:49:05, in the guard's window. Raw evidence: folder `u1` of the scratch folder.

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | On screen about 9 s after a normal start with Wi-Fi on; none while offline | `u1/w4-10s.png`, `w1-home.png` |
| Text and notes | Installed 0.1.5, New version 0.1.6, "Download size: 342.0 MB", "Not now" / "Download and install". The notes have the approved text | `u1/offer.json`, `notes.txt` |
| Install permission | The app explains "Install unknown apps" and opens Android's page for RisuTanium. After switching it on and one Back the download starts by itself | `u1/w5-perm.png`, `w5-allowed.png` |
| Download | 342.0 MB in about a minute, with a counter and Cancel | `u1/w6-counter.txt` |
| Android's install dialog | It says that existing data is kept; Install, then "App installed." No Play Protect question | `u1/w6-stall.png`, `w7-after3.png` |
| The installed file | The hash of the 0.1.6 APK above, versionCode 1006, first install time unchanged | `u1/result.md` W8 |
| First start | Home opens; no first-run or recovery screen; no crash line in the main log | `u1/w8-10s.png`, `logcat-filtered.txt` |
| Saved data | 2797 files compared by hash and size before and after (database, consent, images, chat pictures, derived data): 0 different | `u1/before`, `u1/after` |
| No further offer | None on two starts with a validated connection | `u1/w8-20s.png`, `w8-second.png` |

Notes:

- The tester tapped Install at 20:46:10. The dialog may have waited up to about 3.5 minutes before that, unseen.
- The store `risutanium-restored-keys` went from 2 entries to 0, as in the last release: it holds the keys of a restore until the database has them.
- The Android event log, which lists crashes too, was not read.
- One phone log was first saved unfiltered in scratch; it was deleted unread.
- Not tried: "Not now", Cancel during the download, mobile data, a wrong or broken file, a stored key after this update, other phones or Android versions.
- Clean-up: the install permission is off again, the pushed file removed, the app data cleared, the package list equals the one of the first lease, and the lease is released. The phone keeps 0.1.6 without data.
