# Rows of the 0.1.8 release (#3168), 2027-01-01

Refs #3168. Steps and expected results: [PRECHECKS.md](PRECHECKS.md), sections 5 to 7. Synthetic data only, one Windows 11 PC (x64) and one Note 9 (Android 10, serial `29f3cde9193f7ece`). The ticket session ran W1, N1 and the draft check and judged every row; device-tester runs recorded the phone steps. Times are Korean time. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel018i\` and is not committed; paths below are relative to it. "Session output" marks an observation that was printed during the run and not saved as a file.

| Check | Verdict |
|---|---|
| Private draft (section 5) | **PASS** |
| W1, Windows: 0.1.8 over the published 0.1.7 | **PASS** |
| N1, Node server: 0.1.7, 0.1.8, 0.1.7, 0.1.8 | **PASS** |
| A1, Note 9: 0.1.8 over the published 0.1.7 | **PASS** |
| Update offer on Windows, after publishing | **PASS** |
| Update offer on the Note 9, after publishing | **PASS** |
| Published server image | looked at, not started |

## Inputs

| Item | Value |
|---|---|
| Build | run 53073207188 on `f28dadcd3`, green on its first attempt |
| 0.1.7 files | the published ones, with the hashes of `PRECHECKS.md` section 6 |
| 0.1.8 installer | `RisuTanium_0.1.8_x64-setup.exe`, 65105420 bytes, SHA-256 `999ba2a00f865c778ef69818d67a46668fcb024e7eec1cafcef9e75308fb5ac9` |
| 0.1.8 APK | `RisuTanium_0.1.8_android-universal.apk`, 356562485 bytes, SHA-256 `395cb60ae7becebc8effce5aaa09555193e873560b5fd7d664e32cfdc5a1209d`, versionCode 1008 |
| Profile | the synthetic library of the 0.1.7 rows (50 characters, 2 more in Trash), plus a chat whose last reply holds a tool call and thoughts |

Models were a local imitation server. In the rows before publishing, the Windows app, the server's page in the browser and the phone had no internet. The Node server process itself was not blocked.

## Draft check

33 files of the same kinds as 0.1.7, one APK, one `rapidcbs-0.3.4-source.zip`. `latest.json` has 16 platform keys; each points to a file of this draft and carries its signature. `latest-android.json` names 0.1.8 and 1008. The notes are the approved text. APK signer and permissions equal those of 0.1.7. The seven uploaded `Cargo.lock` files equal the tracked lock, apart from line endings (the two Windows ones use CRLF). The tested installer and APK equal the draft's files.

The server files of 0.1.8 have the hash of 0.1.7 (`562a6b352cc48d0899960f02731f9eee20bce1ef610b057ef5356d8fe15652fc`, `capture.mjs`), so there is no new server pin.

## Rows before publishing

"Values" are the decoded fields of the whole saved state, compared one by one.

| Point | W1, Windows | N1, Node server | A1, Note 9 |
|---|---|---|---|
| The update keeps everything | 0 of 2876 data files changed by the installer. After the first start one value differs: a last-used time | 42839 values equal | 42862 values equal; first install time unchanged |
| No recovery or empty first-run screen | yes | yes | yes |
| A reply, with the stored key | yes | yes | yes |
| An edit survives a restart | yes; the window was closed 7 ms after Save | yes, over a server restart | yes; the app was left about 4 s after Save |
| `.rtb` export, then restore | 43404 values equal | 42910 values equal | 42931 values equal; only the encrypted form of two keys is new |
| No tool call or thoughts in the Home preview | yes; 0.1.7 showed "call_501… hidden plan…" | yes | yes, seen after the chat was opened (before that the card shows no preview); 0.1.7 showed "call_512… hidden plan…" |
| Tool sections under Advanced on the new Settings screen | yes, with Own programs | yes, with Own programs (`RISU_MCP_PROGRAMS=1`) | yes, without Own programs, as designed |

Evidence: `evidence/w0-017.json` to `w3-018.json`, `n0-017.json` to `n7-018.json`, `shots/w1-*`, `shots/n1-*`, `ph/s1b/result.md`, `ph/s2/result.md`. The preview in the chat list was looked at on Windows (`shots/w1-018-list.png`); the chat list on the phone shows names only. Session output, with no saved file: the 7 ms close, the tool sections on Windows and on the server (the saved pictures show only the top of Advanced), the time from the Stop click, the text of the restore refusal, the count of pictures in the Windows update offer and the time of its click.

**N1, Stop.** Local network mode and streaming on, a slow reply of 402 pieces, Stop pressed with a mouse click in the server's page in headless Chrome (`evidence/mock6273.log`). `PRECHECKS.md` asks for the real app window; this was a browser page:

- 0.1.7: the model server still wrote 402 of 402 pieces.
- 0.1.8: it saw its client leave after 16 of 402, about 0.3 s after the click.

**N1, back and forward.** The 0.1.7 server opened the folder of 0.1.8 with equal data, and so did 0.1.8 again.

**A1, Reply notifications.** With the switch off, a waiting tool question gave no "Waiting for you". With it on, it did, and a tap opened the chat with the question still open.

## After publishing

The maintainer published 0.1.8 at 2027-01-01 04:31:01 UTC. The tag `v0.1.8` points to `f28dadcd361592714ee1a0a730542c79ac719ceb`. The public `latest.json` and `latest-android.json` equal those of the checked draft, and so do the hashes GitHub shows for the installer and the APK.

**Server image.** Docker publish run 53088781423 is green. `ghcr.io/yor42/risutanium:v0.1.8` and `:latest` are the same image (`sha256:892fa8044ddfafa4e941f6d977cd92a585f1270576907ac3818c86d0409c306b`), built for amd64 and arm64, and its labels name this version and commit. It was not started.

### The app's own update offer on Windows (13:33 to 13:35)

The published 0.1.7 was installed with an older, smaller synthetic profile (2685 files). Native requests could reach only GitHub.

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | about 3 s after the start: Installed 0.1.7, New version 0.1.8, with the notes | `offer/offer.txt`, `shots/of-offer.png` |
| Download and install | "Install and restart" was pressed at 13:33:55. The installer with the hash above started at 13:34:00; 0.1.8 was running at 13:34:06 | `offer/watch.txt` |
| Data | 2685 files before and after, none changed. 23 pictures, none broken | `offer/before.sha`, `after.sha`, `shots/of-after.png` |
| No further offer | none on the second start, with GitHub reachable | `shots/of-second.png` |

### The app's own update offer on the Note 9 (13:33 to 13:45)

New lease `rel018i-2`. The app was uninstalled, the published 0.1.7 installed, and a `.rtb` of the profile, made on 0.1.7, restored into it. Wi-Fi was on only from 13:37:55 to 13:41:37, in the guard's window. Evidence: `ph2/u1/result.md` and the screenshots beside it.

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | on screen 5 s after a normal start: Installed 0.1.7, New version 0.1.8, "Download size: 356.6 MB" | `u5-t5.png` |
| The notes | equal the approved text | `notes.txt` |
| Install permission | the app explains "Install unknown apps" and opens Android's page for RisuTanium; after switching it on and one Back the download starts by itself | `u6-a.png`, `u6-c.png` |
| Download and install | 356.6 MB in under a minute. Android's dialog says that existing data is kept; then "App installed." No Play Protect question | `u7-4.png`, `u8-c.png` |
| The installed file | the hash of the 0.1.8 APK above, versionCode 1008, first install time unchanged | `result.md` U9 |
| First start | Home with 50 characters; no first-run or recovery screen; no crash line in the log or the crash buffer | `u9-t20.png` |
| Saved data | 2797 entries before and after, none changed | `result.md` U10, repeated by the session |
| No further offer | none on two starts with a validated connection | `u9-t20.png`, `u9-second.png` |

Clean-up: the install permission is off again, the pushed file removed, the app data cleared, and the lease released clean. The phone keeps 0.1.8 without data, and the PC keeps 0.1.8 with the synthetic profile.

## What did not go straight

- **A1, first part, was run twice.** The steps of the session left out the app's two confirm questions, which cost two counted file-chooser failures, and the tester went on after the first one. The run was closed as partial (`ph/s1`) and repeated whole from a clean app start (`ph/s1b`).
- **N1, the first Stop on 0.1.8 came too early**, after 1 piece, because the test script matched older text. It was repeated.
- **N1 refused one restore**: "scheduled runs could not be turned off first". After a server restart the schedule lock of the old process holds for 3 minutes. The data was unchanged, and the next try worked. The server code is the same in 0.1.7.
- **W1:** the app first went to the tray on close. The tray setting was switched off in the synthetic profile.

## Not tested

- Stop in the Windows app window or on the phone, and with a real model server.
- The published server image: N1 ran `server/node` of each release commit with Node on Windows.
- "Not now", a broken download and a wrong signature in the update offer.
- macOS, Linux, Windows arm64, other phones and Android versions.
