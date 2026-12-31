# Rows W1 and N1 of the 0.1.7 release (#3153), 2026-12-31 and 2027-01-01

Refs #3153. Steps and expected results: `PRECHECKS.md`, section 6. The ticket session ran and judged the rows itself, on one Windows 11 PC (x64), with synthetic data only. Times are Korean time. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel017i\` and is not committed; the paths below are relative to that folder. "Session output" marks an observation that was printed during the run and not saved as a file.

| Row | Verdict |
|---|---|
| W1, Windows: 0.1.7 over the published 0.1.6, steps 1 to 5 | **PASS** |
| N1, Node server, steps 1 to 5 | **PASS**, with the setup limits named below |
| Update offer on Windows, after publishing | **PASS** |

## Inputs

| Item | Value |
|---|---|
| 0.1.6 installer | the published file, SHA-256 `d1a4ad88aed16da20ff44d3bea2c10ec13352b81db8d2f4ad3c7066c995e45be` |
| 0.1.7 installer | `RisuTanium_0.1.7_x64-setup.exe`, 64970877 bytes, SHA-256 `c9ddad5bce83baa827d7fc6ce3e0bacfe0bb2047abc67ff7c44cfbe951cbdc2f`. It came from the artifacts of run 52977988694 (commit `e1d9747aa`) while the macOS job had no runner; later compared with the draft: equal |
| Profile | the common profile of `PRECHECKS.md` section 6, used on 0.1.6 before the update: 52 characters (2 in Trash), 10 modules, 3 personas, two chats with long-term memory and kept replies, 8 Utility and Hybrid conversations, an applied suggestion card, 2 workspaces, an assistant with a note, schedules with their own limits, and reminders |
| Its exports from 0.1.6 | `w016.rtb`, SHA-256 `582cde6fff6a8e61fab4b6e523b0b490c85f4cfc861508d6882ffeed38b5f335`; `w016.bin`, SHA-256 `b9a31e814a3850e6e8558360c7dafba4e81aa4819669d4719d563a0490431e37` |

In the rows, models were a local mock server. The app's native requests went through a local proxy; in the update-offer section it let only GitHub through.

## W1

| Step and expected | Observed | Evidence |
|---|---|---|
| 1. Set up on 0.1.6, tray on, a chat open, quit from the tray menu | Done | session output, `evidence/shell-before.json` |
| 2. The install is accepted | Silent install over 0.1.6. None of the 2853 files of the data folder was gone or changed after it, and none of the 4 of the local folder (session output) | `snap/w0-016.sha`, `evidence/w-after-install.sha` |
| No recovery or empty first-run screen; same data and settings | The app opened with the same data. The decoded data has no unexplained difference; the applied card is as before, and so are the limits and the tray setting (session output) | `shots/w1-w017-first.png`, `evidence/w0-016.json`, `w1-017.json` |
| The stored key | A message reached the mock server with the synthetic key | session output |
| 3. A Windows notification | A reminder set for 23:38 was shown at 23:38:00 with the window minimized. A click opened its conversation, with the window in front | `evidence/w-toast3.txt`, `shots/w1-aftertoast.png` |
| 4. Rerolls in both memory chats | New replies and swipes showed the right texts. All earlier messages and memories are kept | `evidence/w2-017.json` |
| 4. The edit is kept | Window close was sent 6 ms after Save was pressed, and the process exited 0.14 s after that. The edit was there after a start | `evidence/w-editclose.txt`, `shots/w1-afteredit.png` |
| 4. The exports | `.bin` and `.rtb` were written. The `.bin` against the 0.1.6 one: 28 differing fields: the new setting `attachedImageSize`, and otherwise the new replies, the opened chat, usage counters and new ids of the extra "(Branch)" chats | `evidence/w-bindiff.txt`, `w-exports.sha` |
| 5. Sync folder in a scratch folder | The first Sync wrote 282 MiB in about 6 seconds. After a restart, a Sync said "Up to date." and the folder was unchanged | `evidence/w-syA.sha`, `w-syB.sha`, `shots/w1-sync-same.png` |

Notes:

- **Step 3 took three tries.** For the first two reminders (W17, W18) the test script found no pop-up; Windows had recorded both on time. The third (W19) was seen and clicked with a better script.
- **Step 5 took two tries.** The first repeat Sync uploaded 5 small files, because the test had switched the last-used mode in between. The clean repeat gave the result above. The app asks for the folder's password at every Sync.
- The two upstream RisuAI folders on the same PC, `%LOCALAPPDATA%\RisuAI` (5 files, 71009542 bytes) and `%LOCALAPPDATA%\co.aiclient.risu` (739 files, 288754671 bytes), have the same counts and sizes after all runs (session output).

Not run: an applied card in a Hybrid conversation (the card was in a Utility one), the start at sign-in, a sync folder with a real sync app on the release build, restoring the two exports on Windows, Windows on arm64.

## N1

Setup: `server/node` of each release commit, run with Node on Windows, one server at a time on the same address and the same save folder, with the real schedule runner of each version. It is not the published server image. One Chrome with two tabs, and the local mock model. The data was the profile of W1, but the schedule limits on the server were the defaults.

| Step and expected | Observed | Evidence |
|---|---|---|
| 1 and 2. Tabs A and B on 0.1.6; server and runner replaced; only B reloaded | B ran 0.1.7 with the same data, A still ran 0.1.6 | `evidence/server-016.log`, `server-cand.log`, `runner-*.log` |
| 3. B rerolls in a memory chat, A edits another chat: A stops and overwrites nothing | A stopped with its message as soon as B had saved, before the edit in A (session output). The store stayed unchanged except for the lock file of the schedules | `snap/n1-B.sha`, `n1-afterA.sha` |
| 4. Reload A: both tabs show the same data | Yes, with the browser's reload | `shots/n1-same-A.png`, `n1-same-B.png`, `evidence/n2-017.json` |
| 5. Made on 0.1.7: an own program, a monthly schedule, a limit of 0, a card with Undo, an auto-approve choice | All saved | `shots/n1-n5a.png` (auto-approve), `snap/n2-017.sha` and `evidence/n2-017.json` (program, schedule, card); the limit: session output |
| 5. Then the 0.1.6 server on the same folder | It opens the data. It shows the monthly schedule as "made by a newer version" and the limit of 0 as 1 (both session output). No run fell due. `__mcp-own-programs.json`, `__schedule-state.json`, `__password` and `__schedule-runner.json` are unchanged | `snap/n2-017.sha`, `n3-016.sha`, `evidence/n3-016.json` |

Notes:

- The Reload button in A's message only raised an error: the 0.1.6 page wanted a script that the new server no longer has (`shots/n1-A-stopped.png`). The browser's own reload worked. The 0.1.6 row saw the same.
- The own program was added on the normal Settings screen. The preview Settings screen of 0.1.7 lacks that section: #3161, fixed on main by #3163.
- The 0.1.6 server was started right after the other one. At first it said that another server process holds the scheduled runs (`shots/n1-n5-016.png`), a known wait of about 3 minutes.
- One tab hung on a leave-page question that the test had not answered. The test's Chrome was restarted; the server and its data were not touched.

## After publishing

**Public files.** The tag `v0.1.7` points to `e1d9747aaa1d9cc3d353740da7e71fb622f6f0ff`. The public `latest.json` and `latest-android.json` equal those of the checked draft.

**Server image.** Docker publish run 53043637870 is green. `ghcr.io/yor42/risutanium:v0.1.7` and `:latest` are the same image (`sha256:88bf0e8a19dc37e3402e8c8ff32ecae2c6df24dcde5a24641d1f03cf1def59e8`), built for amd64 and arm64. The image was not started.

### The app's own update offer on Windows (2027-01-01, 06:50 to 06:52)

`PRECHECKS.md` section 7 item 2, Windows half. **Verdict: PASS. The published 0.1.6 found, downloaded and installed the published 0.1.7 by itself, and no data was lost.** The data was an older, smaller synthetic profile (2683 files).

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | Installed 0.1.6, New version 0.1.7, with the whole notes text | `offer/offer.txt`, `shots/of-offer.png` |
| Download and install | "Install and restart" was pressed at 06:50:56. The app downloaded the installer with the hash above and started it at 06:51:02; 0.1.7 was running at 06:51:10 | `offer/watch.txt` |
| Data | 23 pictures, none broken. 2683 files before, 2685 after: 0 gone, 2 changed (`store2-commit`, `store2-sweep`), 2 new in `store2`. This is one normal save at the first start | `offer/before.sha`, `after.sha`, `shots/of-after.png` |
| No further offer | None on the second start | session output |

- The tray setting survived the update. Afterwards a helper script of the test, called without its argument, switched it off; it was switched on again.
- Not tried: "Not now", a broken download, a wrong signature.
- State left: 0.1.7 is installed and closed, with that synthetic profile.
