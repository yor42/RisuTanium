# Rows W1 and N1 of the 0.1.6 release (#3041), 2026-12-27

Refs #3041. Steps and expected results: `PRECHECKS.md`, section 6. The ticket session ran and judged the rows itself, on one Windows 11 PC (x64), with synthetic data only. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel016i\` and is not committed; the paths below are relative to that folder. "Session output" marks an observation that was printed during the run and not saved as a file.

| Row | Verdict |
|---|---|
| W1, Windows: 0.1.6 over the published 0.1.5, steps 1 to 4 | **PASS**. Step 5 (sign-out and sign-in) was not run |
| N1, Node server | **PASS**, with the setup limits named below |
| Update offer on Windows, after publishing | **PASS** |

## Inputs

| Item | Value |
|---|---|
| 0.1.5 installer | `RisuTanium_0.1.5_x64-setup.exe`, 63259615 bytes, SHA-256 `cd1c1cc4d900d3e973ae2182ceba775212ce129903d357cbe61cfdc41ccef47d`, the published file |
| 0.1.6 installer | `RisuTanium_0.1.6_x64-setup.exe`, 63717854 bytes, SHA-256 `d1a4ad88aed16da20ff44d3bea2c10ec13352b81db8d2f4ad3c7066c995e45be`. It came from the artifacts of run 52067537689 (commit `85fd31b75`) while the macOS job had no runner; later compared with the draft: equal |
| Profile | `fx/common015.rtb`, 291007877 bytes, SHA-256 `58ed186b938c329c0a04788eaee3f07f873c491b1f6f0fd2094110e58a6817de`, made on a 0.1.5 Node server: 52 characters (2 in Trash), 9 modules, two chats with long-term memory and kept replies, Utility and Hybrid conversations, 2 workspaces, an assistant with a note, a schedule and a reminder |

The app's native requests went through a local proxy that refused everything, except in the update-offer section, where only GitHub was allowed.

## W1

| Expected | Observed | Evidence |
|---|---|---|
| The install is accepted | Silent install over 0.1.5. None of the 5432 files in the `%APPDATA%` data folder and the 4 listed in the `%LOCALAPPDATA%` one was gone, new or changed after it | `evidence/w-roaming-015.json`, `w-roaming-inst.json`, `w-local-*.json` |
| No recovery or empty first-run screen | The app started in the chat that was last open | `shots/w-016-first.png` |
| Same data | 50 characters, Trash 2, 23 of 23 home pictures, 7 saved conversations, workspaces W2914 (3 files, 147 B) and W-A1 (1 file, 47 B), Assistant A1 with 1 note and "Read app data" on, 9 modules. The picture of the CharX module, which 0.1.5 did not show, is shown | `shots/w016-*.png` |
| The sync folder is not offered | New Settings screen on: Backup & Files has no "Sync folder" section, and a search for it lists no such entry | `shots/w016-backup.png`, `w016-search.png` |
| Same device setting | "Keep running in the tray" was still on: `.desktop-shell.json` is unchanged after the install and holds `closeToTray` true | `evidence/w-local-015.json`, `w-local-inst.json` |
| Step 3: a Windows notification | A reminder set for 15:57 showed "RisuTanium / Reminder / Reminder W16" while the window was minimized. A click opened its conversation, with the window in front | `evidence/w-toast.txt`, `shots/w016-toast.png`, `w016-aftertoast.png` |
| Step 4: reroll in the memory chats | New reply and swipes showed the right texts. In the decoded stores all 231 messages and 28 memories of each memory chat are kept | `evidence/w-state0.json`, `w-state1.json` |
| Step 4: the edit is kept | Window close was sent 15 ms after the save was acknowledged. The process exited 0.16 s later, and the edit was there after a restart | `evidence/w-editclose.txt`, `shots/w016-afteredit.png` |
| Step 4: the exports | `.bin` and `.rtb` were written. The `.bin` against the 0.1.5 one: 32 differing fields, all explained by the new replies, the opened chats and new ids of the extra "(Branch)" chats; `useExperimental` is there because the test script switched "Show experimental features" on and off once | `evidence/w-bindiff.txt`, `w-exports.sha` |

The two listed upstream RisuAI folders on the same PC, `%LOCALAPPDATA%\RisuAI` (5 files, 71009542 bytes) and `%LOCALAPPDATA%\co.aiclient.risu` (739 files, 288754671 bytes), have the same counts and sizes after all runs.

Not run: step 5, the start at sign-in, because it ends every running program. It does not hold the release. The two exports were not restored on Windows.

## N1

Setup:
- 0.1.5 and 0.1.6: `server/node` of each release commit, run with Node on Windows. The web app of 0.1.6 was read out of the installed 0.1.6 desktop app, so this is not the published server image.
- One Chrome with two tabs, one server at a time on the same address and the same scratch save folder, and a local mock model. No schedule runner was paired: the test changed the server's `/api/caps` answer to `scheduleRunner: true`.

| Step and expected | Observed | Evidence |
|---|---|---|
| 1 and 2. Tabs A and B on 0.1.5, server replaced, only B reloaded | B ran 0.1.6 with the same data, A still ran 0.1.5 | `shots/n1-A0.png`, `n1-B-016.png` |
| 3. B rerolls in a memory chat, A edits another chat: A stops and overwrites nothing | A showed "Another tab saved changes to your data. Reload to see them…". The commit of the store was the same before and after the edit in A (session output) | `shots/n1-B-reroll.png`, `n1-A-stopped.png` |
| 4. Both tabs change one workspace file, and one more file each: only the shared file is asked about | Only `shared.txt` was asked about, with "Keep both" preselected. In rounds 2 to 5 every change was kept and both tabs agreed after a reload | session output |
| 5. `RISU_MCP_PROGRAMS=0` | Log: "[MCP programs] RISU_MCP_PROGRAMS is not 1, so MCP programs stay off." The server library says that program servers are hidden | `evidence/server.log`, `shots/n1-B-library.png` |

Rounds of step 4 that do not count:
- **Round 1 lost A's changes, because the test reloaded A too early.** The save after Apply took about 5 seconds. The script reloaded A before that and accepted the browser's leave-page warning by itself. The store holds the finished manifest with the right merge, which had not become the current one (`n1b/save`, read with `tools/wsof.mjs`; the times are in `evidence/n1-manifests.json`). A user sees that warning and can stay.
- Rounds 6 to 8 were repeats to explain round 1. In them the script could not open the file chooser, so they show nothing about the merge (`evidence/n1-round6.txt` to `n1-round8.txt`).

## Observations

- After A had stopped in step 3 and was edited once more, its Reload button did nothing: the 0.1.5 page wanted to load a script that the new server no longer has. The browser's own reload worked, and nothing was overwritten.
- The search of the Settings screen finds nothing for "tray" on Windows.

No issue was filed for either.

## After publishing: the app's own update offer on Windows (2026-12-27, 20:30 to 20:33)

`PRECHECKS.md` section 7 item 2, Windows half. **Verdict: PASS. The published 0.1.5 found, downloaded and installed the published 0.1.6 by itself, and no data was lost.** The data was the older, smaller synthetic profile that was on this PC before the rows (2683 files).

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | Installed 0.1.5, New version 0.1.6, "Not now" and "Install and restart". The notes equal those in the public `latest.json` | `shots/of-offer.png`, `offer/offer.json`, `offer/latest.json` |
| Download and install | Clicked at 20:32:03. The app downloaded the published installer (SHA-256 as above), started it at 20:32:12, and 0.1.6 was running at 20:32:21 | `offer/watch.txt` |
| Data | 50 characters, Trash 2, 23 of 23 home pictures. 2683 files compared: 0 gone, 0 new, 1 changed (`store2-sweep`, the clean-up marker) | `offer/files-before.json`, `files-after.json`, `shots/of-after1.png` |
| Settings | The tray switch was still on; the PC lists version 0.1.6 | session output |
| No further offer | None on the second start, although the app asked GitHub again | `evidence/proxy.log` |

Not tried: "Not now", a broken download, a wrong signature, Windows on arm64.

State left: 0.1.6 is installed and closed, with that synthetic profile. Two updater folders of the app remain in `%TEMP%`.
