# Row A1: 0.1.5 installed over the published 0.1.4 with data (Note 9), 2026-12-25

Refs #2955. Steps and expected result: `PRECHECKS.md` section 6. Docs only; no application code changed. Device-tester subagents ran the phone and recorded; the ticket session judged and compared the state copies itself. Raw evidence stays on the PC under `%TEMP%\risu-b715\rel015a1\` (folders `s1` to `s5` below) and is not committed. All data is synthetic, the keys are throwaway, and model replies came from a mock server on the PC.

**Verdict: PASS. No data loss, no refused install, no crash.**

## Inputs

| Item | Value |
|---|---|
| Phone | Note 9 `2ac80128013f7ece`, lease `rel015a1-1`, Wi-Fi off at every reading from start to end |
| Old build | published 0.1.4, sha256 `e9b2525c64fa386a97d516ba638140db830087d71b7b05c26e703c6dc01e0a5f`; the installed file had this hash before the row began |
| New build | signed APK of run 51776566226 (commit `038304591f51e0bbe7e0d302856b61277c7170df`), 339809845 bytes, **sha256 `b85d16fc926f1fc87529c750bce9f3030ecc5a65f1cf6be389776c6c97ddb6b2`** |
| Its signer and version | certificate SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`; 0.1.5, versionCode 1005 (`apksigner`, `aapt2`) |
| Starting profile | full `.rtb` of the #2914 main profile (made by 0.1.3, sha256 `72fa0d04658dca55b45baf93869303cc8442a10c44499a8cc5a6e04a05c2d3b5`), restored into 0.1.4 and extended there |
| Exports of 0.1.4 | `.bin` 293511690 bytes, sha256 `4db47e851b227c1b649262b741399aebf3f0c4816eb4058ab18c56ec44331586`; `.rtb` 289882436 bytes, sha256 `db4a077bc2bbc811703de961dec3f652db1bb3b1cf0def00a761509660e98f29` |
| Exports of 0.1.5 | `.bin` 293447110 bytes, sha256 `07182f1e06ad481ea2e32fabbdb70f39f40580670280f629bca4f03a8a3e5be0`; `.rtb` 289887736 bytes, sha256 `8f094bc2e7a40cb9d9c8de09ab672313a66f23c8bbb12fc0f3aaa9e72427665f` |

**The APK is the run artifact, not the draft's file.** The brief asked for the APK of the finished draft. The macOS job had no runner, so lane A asked for the artifact `risutanium-android-release-all-1` of the same run. The publish job attaches that file by its SHA-256. The hash above has to be compared with the APK on the draft before publishing.

Profile on 0.1.4: 50 characters and 2 in Trash, 97 chats, 3342 messages, 8 modules, 2 bot presets, 3 personas, 1981 image files, 1 picture in a chat, 7 saved conversations (3 of them imported Iris histories), 2 workspaces, 2 assistants with 1 note, 1 schedule, 1 reminder, 1 plugin, 1 skill, 1 theme pack, 1 MCP server record.

## Expected points

| Expected | Result | What was seen | Evidence |
|---|---|---|---|
| The install is accepted | PASS | `install -r` "Success" with the app in the background; hash read back equal; 1004 to 1005; first install time unchanged | `s2/result.md` U2 |
| No recovery or empty first-run screen | PASS | the last chat (Synthetic 47 / Chat 2914) opened after about 6 s; the theme-pack banner and a schedule message cover the header at first | `s2/u3-c.png`, `s2/u3-d.png` |
| Counts and saved data | PASS | the copy before the install and the copy after the first start have 0 differences and the same manifest | `s2/before`, `s2/after1`, `tree.mjs` |
| Pictures | PASS | 1981 of 1981 image files identical; 51 of 51 list pictures load, none broken; the chat picture shows | `s2/after1`, `s2/u5-inlay.png` |
| Hybrid and Utility conversation | PASS | both open with their replies and answer a new question | `s2` U5, U6 |
| Workspace file, assistant note | PASS | the file is listed with 47 bytes and its two lines are in the saved data; the note reads as before | `s2` U5 |
| Schedule and reminder | PASS, with a limit | both listed with text, date and time; no Android alarm existed before or after | `s2/u5-rem.png` |
| Iris titles | PASS | "Iris history: Synthetic 49" and "Iris history: Synthetic 48 S1"; the texts are unchanged. The general history keeps its stored title, which is Korean because it was imported while the app was Korean | `s2/result.md` U5 (read from the page; `s2/u5-hist.png` shows only the count of 7 and the first entry) |
| Stored key | PASS | every send reached the mock server with the synthetic key, also after the `.rtb` restore | `mock.log` |
| Device switches | PASS | Iris, previews, notifications, low-power mode, theme pack and language as noted on 0.1.4 | `s2` U5 |
| Picture through the system file picker | PASS | picked in the Android picker, sent, shown at 320x240, still there after restarts | `s2/u7-sent.png`, `s4/v1-pic.png` |
| Edit, quit with Back, start again | PASS | two edits, each followed by leaving with Back (the second about 5 s after the save); both are there, also after a force-stop | `s4/v1-s47.png`, `s4/v3-edit-b2.png` |
| The last chat opens again | PASS, with a note | it opens after the update and after leaving with Home and a force-stop. After leaving with Back, Home opens, because Back closes the chat first. It opens at the end of the chat, not at the scrolled position | `s2/u3-c.png`, `s4/v2-start2.png` |
| 0.1.4 `.bin` restores (screen on) | PASS | about 38 s; all chats, messages, modules, presets, personas and 1981 images equal to the 0.1.4 profile | `s4/bin` |
| 0.1.4 `.rtb` restores (screen on, in the app) | PASS | 6 fields differ from the 0.1.4 profile: two times, a save counter, the last home tab and the re-wrapped form of two keys | `s4/rtb` |
| 0.1.4 `.rtb` restores with the screen off (first run) | PASS | restore started from the first-run screen; screen off at 135.6 of 273.1 MiB, phone in Doze at 5, 25, 60 and 120 s; the restore notification was there at 5 s and gone by 25 s. On wake after about 2 min the app was blank for about 3 s, then Home opened by itself. All chats and 1981 images equal; the same 6 fields differ as with the screen on | `s5/dark.txt`, `s5/dark-w3.png`, `s5/dark` |
| No crash | PASS, with a known message | no `FATAL EXCEPTION`, `am_crash` or `am_anr` in the saved logs. Leaving with Back writes "FORTIFY: pthread_mutex_lock called on a destroyed mutex" as the process ends: #281, ruled not a defect on 2026-11-30 | `s2/u8-logcat.txt`, `s4/v3-logcat.txt` |

## Seen, and not a failure

1. After a restore the schedule needs "Turn it on again to run it". The confirmation is by design; the text and time are kept.
2. After the `.bin` restore the Iris switch is off and the colour scheme is "ocean" while the theme pack stays active. The 0.1.4 run of #2914 recorded the same two effects.
3. At Home, twelve single Back presses about 0.7 s apart or more were needed once to leave the app; two presses in one call left it at once. 0.1.4 was not tried, so this is not shown to be new.
4. `consent/schedule-state.json` is absent after clearing the data and restoring. That file is local to the device and is in no backup, by design.

## Not checked

- **Alarms over the update.** 0.1.4 refuses a schedule whose connection is plain `http` (the mock server) and only lists reminders on Android, so there was no alarm to keep.
- **Workspace on an assistant.** 0.1.4 offers no such field; workspace and assistant were checked separately.
- **MCP server and slash command** were compared in the saved data, not opened on screen after the update.
- The 0.1.5 exports were hashed but not restored.
- One phone model with Android 10. The in-app update offer was checked after publishing, see the last section.
- The draft's own APK, `latest-android.json` and the other files of the draft.
- The schedule screen was not opened after the screen-off restore; its saved data was compared.

## Disclosures

- The first screen-off restore did not count: every image was already on the phone, so the restore took seconds and the screen was dark only before and after it. The app data was then cleared once (`pm clear`), after all copies and exports were on the PC, and the step was repeated from the first-run screen.
- Text fields were filled over WebView debugging; buttons were pressed with ordinary taps. The backup files went through the debugging file chooser; the picture went through the real Android picker.
- The first device dispatch is recorded as "failed" in the workflow state although all its items ran: the session closed it without a status.
- The runners changed the home list view, and turned on low-power mode and scheduled runs on 0.1.4 as part of the profile.
- The last runner's folder holds some unfiltered phone log dumps (`s5/*-all.tmp`, `s5/d4b-ev.tmp`). They stay in the scratch folder and are not committed.

## Cleanup

This run's four exports and its test picture were deleted from the phone after their hashes matched the PC copies; other files there were left alone. The port reverse was removed, Wi-Fi read off, the app data was cleared by the reset helper, the end census equals the baseline and lease `rel015a1-1` is released clean. The phone keeps 0.1.5 installed without data.

## After publishing: the app's own update offer (2026-12-25, 23:43 to 2026-12-26, 00:05)

`PRECHECKS.md` section 7 item 2, Android half. **Verdict: PASS. The published 0.1.4 found, downloaded and installed the published 0.1.5 by itself, and no saved data changed.**

Same phone, new lease `rel015a1-2`. The empty 0.1.5 test install was uninstalled, the published 0.1.4 (hash as above) installed, and the 0.1.4 `.rtb` export restored into it. Wi-Fi was on only from 23:50:14 to 23:58:57, in the guard's window. Raw evidence: folder `u1` of the scratch folder.

| Point | Result | What was seen | Evidence |
|---|---|---|---|
| The offer appears without help | PASS | on screen 5 s after a normal start with Wi-Fi on; none on 0.1.4 while offline | `u1/w4-5.png` |
| Text and notes | PASS | "Update available", Installed 0.1.4, New version 0.1.5, "Download size: 339.8 MB", "Not now" / "Download and install"; the notes equal those in the published `latest-android.json` | `u1/w4-dialog.png`, `u1/notes.txt` |
| Install permission | PASS | the app explains "Install unknown apps" and opens Android's page for RisuTanium; after switching it on and one Back the download starts by itself | `u1/w5-perm.png`, `u1/w5-on.png` |
| Download | PASS | 339.8 MB in about a minute, with a moving counter and Cancel | `u1/counter.txt` |
| Android's install dialog | PASS | "Do you want to install an update to this existing application? Your existing data will not be lost."; Install, about 90 s, "App installed." No Play Protect question | `u1/w6-end.png`, `u1/w7-d.png` |
| The installed file | PASS | sha256 `b85d16fc926f1fc87529c750bce9f3030ecc5a65f1cf6be389776c6c97ddb6b2`, the published APK; 0.1.5, versionCode 1005; first install time unchanged | `u1/result.md` W8 |
| First start | PASS | Home opens; no first-run or recovery screen, no crash line in the filtered log | `u1/w8-5.png`, `u1/logcat-filtered.txt` |
| Saved data | PASS | 2746 files compared before and after (database, 1981 images, chat pictures, consent, derived): 0 different | `u1/before`, `u1/after` |
| Stored key | PASS | one message on 0.1.5 reached the mock server with the synthetic key | `u1/mock.log` |
| 0.1.5 offers no update to itself | PASS | no offer on two starts with a validated connection | `u1/w8-20.png`, `u1/w8-second-20.png` |

Notes:

- The app checks the package name, signer and versionCode of the download before it opens Android's dialog (`AppUpdatePolicy.kt` at 0.1.4). Here only the good case ran: a file with a wrong signer or a broken download was not tried.
- That 0.1.5 really asked the server on those two starts was not measured; the phone was online and no offer showed.
- The store `risutanium-restored-keys` went from 2 entries to 0. This is by design: it holds the keys of a restore until the database has them, and a later start drops them.
- Not tried: "Not now" and its reminder, Cancel during the download, mobile data, other phones or Android versions. Windows is not part of this section.
- The runner tapped Install about 3.5 minutes late, because it was reading the page behind Android's dialog.
- Cleanup: the install permission was switched off again, the pushed file removed, the app data cleared, the end census equals the baseline, and lease `rel015a1-2` is released clean. The phone keeps 0.1.5 without data.
